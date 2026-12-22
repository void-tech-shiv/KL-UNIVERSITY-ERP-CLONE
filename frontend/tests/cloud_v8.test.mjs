import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import {
  DEFAULT_FEATURE_FLAGS,
  filterAdsForContext,
  sanitizeCloudSettings,
  validateAdDestinationUrl,
  validateAdImageBytes,
} from '../lib/cloud_v8_core.mjs';
import {
  InMemoryMongoRepository,
  InMemoryR2Bucket,
  setCloudBindingsForTest,
  setMongoRepoForTest,
} from '../lib/server/mongodb_backend.mjs';
import {
  createAdminNotification,
  createAdvertisement,
  deleteStudentCloudSettings,
  deriveOpaqueUserId,
  flushAnalyticsIfDue,
  getAdminOverviewSnapshot,
  getEffectiveFeatureFlags,
  getStudentCloudSettings,
  listAdminAuditLogs,
  listPublicAds,
  listStudentNotificationsWithReads,
  markAllStudentNotificationsRead,
  markStudentNotificationRead,
  patchStudentCloudSettings,
  queueAnalyticsDelta,
  registerStudentDevice,
  resetCloudV8CachesForTest,
  unregisterStudentDevice,
  updateAdminNotification,
  updateAdvertisement,
  updateFeatureFlag,
  uploadAdImageToR2,
} from '../lib/server/cloud_v8.mjs';
import {
  computeTotpCode,
  hashAdminPassword,
  resetAdminAuthGuardsForTest,
  verifyAdminPassword,
  verifyTotpCode,
} from '../lib/server/admin_auth_core.mjs';
import { dispatchAnnouncementPushIfConfigured } from '../lib/server/fcm.mjs';

const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function setupMockCloud() {
  const repo = new InMemoryMongoRepository(true);
  const r2 = new InMemoryR2Bucket();
  resetCloudV8CachesForTest();
  resetAdminAuthGuardsForTest();
  setMongoRepoForTest(repo);
  setCloudBindingsForTest({
    ADS_R2: r2,
    APP_ENV: 'staging',
    ERP_SESSION_SECRET: TEST_SECRET,
    ADMIN_SESSION_SECRET: TEST_SECRET,
  });
  return { repo, r2 };
}

test('Wrangler configs use R2 only (D1 removed) and V8 MongoDB schema matches collections', () => {
  const stagingCfg = readFileSync(new URL('../wrangler.staging.jsonc', import.meta.url), 'utf8');
  const prodCfg = readFileSync(new URL('../wrangler.production.jsonc', import.meta.url), 'utf8');
  assert.doesNotMatch(stagingCfg, /d1_databases/);
  assert.doesNotMatch(prodCfg, /d1_databases/);
  assert.match(stagingCfg, /ADS_R2/);
  assert.match(prodCfg, /ADS_R2/);

  const schemaPy = readFileSync(new URL('../../backend/app/mongo_schema.py', import.meta.url), 'utf8');
  for (const col of [
    'users',
    'student_settings',
    'advertisements',
    'notifications',
    'notification_reads',
    'devices',
    'feature_flags',
    'daily_analytics',
    'admin_audit_logs',
  ]) {
    assert.match(schemaPy, new RegExp(`"${col}"`));
  }
  assert.match(schemaPy, /\("hostel_outpass", False,/);
  assert.match(schemaPy, /\("attendance_register", True,/);
  assert.match(schemaPy, /\("internal_marks_beta", True,/);
  assert.match(schemaPy, /\("course_handouts", True,/);
  assert.match(schemaPy, /\("advertisements", False,/);
});

test('Cloud settings sync enforces account isolation, versioned conflict resolution, reset, and deletion', async () => {
  const { repo } = setupMockCloud();

  // Derived user identifier never contains plaintext student ID
  const opaqueA = await deriveOpaqueUserId('2400030199');
  const opaqueB = await deriveOpaqueUserId('2400030200');
  assert.notEqual(opaqueA, opaqueB);
  assert.equal(opaqueA.includes('2400030199'), false);

  // Student A saves preferences (v1)
  const first = await patchStudentCloudSettings('2400030199', {
    nickname: 'Alex',
    theme: 'dark',
    attendanceTarget: 85,
    showCgpa: false,
  });
  assert.equal(first.ok, true);
  if (first.ok) {
    assert.equal(first.settings.settingsVersion, 1);
    assert.equal(first.settings.nickname, 'Alex');
  }

  // Newer device B updates Student A to v2
  const updated = await patchStudentCloudSettings('2400030199', {
    nickname: 'Alex K.',
    attendanceTarget: 90,
    baseVersion: 1,
  });
  assert.equal(updated.ok, true);
  if (updated.ok) {
    assert.equal(updated.settings.settingsVersion, 2);
  }

  // Stale offline device still on baseVersion 1 triggers 409 conflict without silent overwrite
  const stale = await patchStudentCloudSettings('2400030199', {
    nickname: 'Old Offline Name',
    baseVersion: 1,
  });
  assert.equal(stale.ok, false);
  if (!stale.ok) {
    assert.equal(stale.conflict, true);
    assert.equal(stale.serverSettings.settingsVersion, 2);
    assert.equal(stale.serverSettings.nickname, 'Alex K.');
  }

  // Student B has isolated settings and cannot see Student A
  const bRead = await getStudentCloudSettings('2400030200');
  assert.equal(bRead.exists, false);
  assert.equal(bRead.settings.nickname, '');

  // Reset & Delete cloud settings cleanly
  const resetRes = await patchStudentCloudSettings('2400030199', {
    resetToDefault: true,
    force: true,
  });
  assert.equal(resetRes.ok, true);
  if (resetRes.ok) {
    assert.equal(resetRes.settings.nickname, '');
    assert.equal(resetRes.settings.attendanceTarget, 75);
  }

  const delRes = await deleteStudentCloudSettings('2400030199');
  assert.equal(delRes.deleted, true);
  const afterDel = await getStudentCloudSettings('2400030199');
  assert.equal(afterDel.exists, false);

  // Check MongoDB users collection stored zero plaintext IDs
  const usersRows = repo.collections.users || [];
  assert.equal(JSON.stringify(usersRows).includes('2400030199'), false);
  setMongoRepoForTest(null);
  setCloudBindingsForTest(null);
});

test('Advertisements enforce HTTPS URLs, R2 magic-byte image checks, scheduling windows, and remote flag gating', async () => {
  const { r2 } = setupMockCloud();
  const now = Date.now();

  assert.equal(validateAdDestinationUrl('javascript:alert(1)').ok, false);
  assert.equal(validateAdDestinationUrl('http://insecure.example').ok, false);
  assert.equal(validateAdDestinationUrl('https://127.0.0.1/test').ok, false);
  assert.equal(validateAdDestinationUrl('https://events.kluniversity.in/fest').ok, true);

  // Valid PNG magic header upload to R2
  const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const badExe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(validateAdImageBytes(badExe).ok, false);

  const upload = await uploadAdImageToR2(fakePng, 'admin-1');
  assert.equal(upload.ok, true);
  if (upload.ok) {
    assert.match(upload.url, /^\/api\/ads\/media\/ad-/);
    assert.equal(r2.objects.size, 1);
  }

  // Script injection rejected
  const xssAttempt = await createAdvertisement(
    {
      title: '<script>alert(1)</script>',
      description: 'Unsafe',
      destinationUrl: 'https://klattendly.codedev.co.in',
      placement: 'overview_banner',
      platform: 'all',
      status: 'active',
    },
    'admin-1',
  );
  assert.equal(xssAttempt.ok, false);

  const activeAd = await createAdvertisement(
    {
      title: 'Tech Fest 2026',
      description: 'Campus hackathon registrations open.',
      imageUrl: upload.ok ? upload.url : '',
      destinationUrl: 'https://events.kluniversity.in/fest',
      placement: 'overview_banner',
      platform: 'all',
      priority: 50,
      startAt: now - 60_000,
      endAt: now + 3_600_000,
      status: 'active',
    },
    'admin-1',
  );
  assert.equal(activeAd.ok, true);

  const expiredAd = await createAdvertisement(
    {
      title: 'Expired Promo',
      description: 'Already ended.',
      destinationUrl: 'https://events.kluniversity.in/old',
      placement: 'overview_banner',
      platform: 'all',
      startAt: now - 7_200_000,
      endAt: now - 3_600_000,
      status: 'active',
    },
    'admin-1',
  );
  assert.equal(expiredAd.ok, true);

  // When advertisements flag is false (default), listPublicAds returns disabled & []
  const offAds = await listPublicAds({ platform: 'web' });
  assert.equal(offAds.enabled, false);
  assert.equal(offAds.ads.length, 0);

  // Enable advertisements via remote feature flag -> only active non-expired ad returns
  await updateFeatureFlag({ key: 'advertisements', enabled: true, adminId: 'admin-1' });
  const onAds = await listPublicAds({ platform: 'web', placement: 'overview_banner' });
  assert.equal(onAds.enabled, true);
  assert.equal(onAds.ads.length, 1);
  assert.equal(onAds.ads[0].title, 'Tech Fest 2026');

  // Pausing hides ad cleanly and writes audit log
  if (activeAd.ok) {
    await updateAdvertisement(activeAd.ad.id, { status: 'paused' }, 'admin-1');
  }
  const afterPause = await listPublicAds({ platform: 'web' });
  assert.equal(afterPause.ads.length, 0);

  // Confirm filter helper isolates Android vs Web
  const filteredAndroid = filterAdsForContext(
    [{ status: 'active', platform: 'web', placement: 'web_sidebar', startAt: now - 10, endAt: now + 10_000 }],
    { platform: 'android', nowMs: now },
  );
  assert.equal(filteredAndroid.length, 0);

  setCloudBindingsForTest(null);
});

test('Centralized announcements, cross-device read sync, device push isolation, TOTP MFA, and audit logs work securely', async () => {
  setupMockCloud();
  const now = Date.now();

  // Password hashing + RFC 6238 TOTP MFA verification + replay guard
  const pwHash = hashAdminPassword('Str0ngAdminPass!99');
  assert.equal(verifyAdminPassword('Str0ngAdminPass!99', pwHash), true);
  assert.equal(verifyAdminPassword('wrong-password', pwHash), false);

  const totpSecret = 'JBSWY3DPEHPK3PXP';
  const code = computeTotpCode(totpSecret, now);
  assert.equal(verifyTotpCode('admin-1', totpSecret, code, now), true);
  assert.equal(verifyTotpCode('admin-1', totpSecret, code, now), false); // Replay rejected

  // Admin publishes announcement & schedules future one
  const pub = await createAdminNotification(
    {
      title: 'Beta 1.2.0 Rollout',
      message: 'Cloud settings sync is now active across Web and Android.',
      category: 'feature_announcement',
      priority: 'high',
      targetPlatform: 'all',
      scheduledAt: now - 1000,
      expiresAt: now + 86_400_000,
      status: 'published',
    },
    'admin-1',
  );
  assert.equal(pub.ok, true);

  const draft = await createAdminNotification(
    {
      title: 'Internal Draft Notice',
      message: 'Not visible to students yet.',
      category: 'general_information',
      targetPlatform: 'all',
      status: 'draft',
    },
    'admin-1',
  );
  assert.equal(draft.ok, true);

  // Student reads & marks read across sessions
  const beforeRead = await listStudentNotificationsWithReads('2400030199', 'android');
  assert.equal(beforeRead.notifications.length, 1);
  assert.equal(beforeRead.notifications[0].read, false);

  if (pub.ok) {
    await markStudentNotificationRead('2400030199', pub.notification.id);
    const afterRead = await listStudentNotificationsWithReads('2400030199', 'android');
    assert.equal(afterRead.notifications[0].read, true);

    // Other student still sees unread
    const otherStudent = await listStudentNotificationsWithReads('2400030222', 'web');
    assert.equal(otherStudent.notifications[0].read, false);
    await markAllStudentNotificationsRead('2400030222', 'web');
    const otherAfter = await listStudentNotificationsWithReads('2400030222', 'web');
    assert.equal(otherAfter.notifications[0].read, true);

    // Cancel removes notification cleanly
    await updateAdminNotification(pub.notification.id, { status: 'cancelled' }, 'admin-1');
    const afterCancel = await listStudentNotificationsWithReads('2400030199', 'web');
    assert.equal(afterCancel.notifications.length, 0);
  }

  // Device token registration isolates accounts & cleans up on logout
  const dev1 = await registerStudentDevice('2400030199', {
    deviceId: 'dev_pixel_1',
    platform: 'android',
    appVersion: '1.2.0-beta',
    pushConsent: true,
    pushToken: 'fcm-tok-abc-123',
  });
  assert.equal(dev1.hasToken, true);

  // Switching to Student B reclaims token cleanly
  await registerStudentDevice('2400030200', {
    deviceId: 'dev_pixel_2',
    platform: 'android',
    appVersion: '1.2.0-beta',
    pushConsent: true,
    pushToken: 'fcm-tok-abc-123',
  });

  // FCM gracefully reports pending_configuration when credentials are not configured
  const push = await dispatchAnnouncementPushIfConfigured({
    notificationId: 'ntf_1',
    title: 'Test',
    message: 'Body',
    category: 'service_announcement',
    targetPlatform: 'android',
  });
  assert.equal(push.configured, false);
  assert.equal(push.deliveryStatus, 'pending_configuration');

  // Logout removes device registration cleanly
  const unreg = await unregisterStudentDevice('2400030200', 'dev_pixel_2');
  assert.equal(unreg.removed, true);

  // Audit logs recorded admin operations
  const audit = await listAdminAuditLogs(1, 50);
  assert.ok(audit.logs.length >= 3);

  setMongoRepoForTest(null);
  setCloudBindingsForTest(null);
});

test('Safe feature flag defaults hold when MongoDB is unavailable and staging benchmark measures throughput cleanly', async () => {
  // Without MongoDB backend configured, safe local defaults preserve hostel_outpass = false & advertisements = false
  setMongoRepoForTest(null);
  setCloudBindingsForTest({ APP_ENV: 'staging' });
  resetCloudV8CachesForTest();
  const unconfiguredFlags = await getEffectiveFeatureFlags({ forceRefresh: true });
  assert.equal(unconfiguredFlags.configured, false);
  assert.deepEqual(unconfiguredFlags.flags, DEFAULT_FEATURE_FLAGS);
  assert.equal(unconfiguredFlags.flags.hostel_outpass, false);

  // Controlled staging benchmark with 3,000 simulated read/write operations against mocked MongoDB repo
  const { repo } = setupMockCloud();
  await updateFeatureFlag({ key: 'advertisements', enabled: true, adminId: 'bench-admin' });
  await createAdvertisement(
    {
      title: 'Staging Bench Ad',
      description: 'Cached ad slot benchmark.',
      destinationUrl: 'https://klattendly.codedev.co.in',
      placement: 'overview_banner',
      platform: 'all',
      status: 'active',
    },
    'bench-admin',
  );

  let dbQueries = 0;
  const origFlags = repo.getFeatureFlags.bind(repo);
  const origAds = repo.listPublicAds.bind(repo);
  repo.getFeatureFlags = async () => {
    dbQueries += 1;
    return origFlags();
  };
  repo.listPublicAds = async (opts) => {
    dbQueries += 1;
    return origAds(opts);
  };

  const samples = [];
  const totalRequests = 3000;
  const startAll = performance.now();
  for (let i = 0; i < totalRequests; i += 1) {
    const t0 = performance.now();
    if (i % 10 === 0) {
      queueAnalyticsDelta('web', { impressions: 1 });
    } else if (i % 2 === 0) {
      await getEffectiveFeatureFlags();
    } else {
      await listPublicAds({ platform: 'web', placement: 'overview_banner' });
    }
    samples.push(performance.now() - t0);
  }
  await flushAnalyticsIfDue(true);
  const elapsedMs = performance.now() - startAll;

  samples.sort((a, b) => a - b);
  const p50 = samples[Math.floor(samples.length * 0.5)];
  const p95 = samples[Math.floor(samples.length * 0.95)];
  const p99 = samples[Math.floor(samples.length * 0.99)];
  const rps = Math.round((totalRequests / elapsedMs) * 1000);
  const overview = await getAdminOverviewSnapshot();

  console.log(
    `[v8.1-edge-bench] reqs=${totalRequests} elapsedMs=${elapsedMs.toFixed(2)} rps=${rps} p50=${p50.toFixed(4)}ms p95=${p95.toFixed(4)}ms p99=${p99.toFixed(4)}ms dbQueries=${dbQueries}`,
  );

  assert.ok(dbQueries < 30, `Expected aggressive cache reuse (<30 Mongo queries for 3000 reqs), saw ${dbQueries}`);
  assert.ok(p95 < 5, `Expected sub-5ms cached p95 latency, saw ${p95.toFixed(3)}ms`);
  assert.equal(overview.analytics[0].advertisementImpressions, 300);

  // Confirm UI components enforce Sponsored badge & never inject raw HTML
  const adCompSrc = readFileSync(new URL('../components/SponsoredAdSlot.tsx', import.meta.url), 'utf8');
  assert.match(adCompSrc, />Sponsored</);
  assert.doesNotMatch(adCompSrc, /dangerouslySetInnerHTML/);
  assert.ok(elapsedMs > 0);

  // Confirm sanitizer defaults stay safe even with invalid payloads
  const safeSettings = sanitizeCloudSettings({ attendanceTarget: 999, theme: 'invalid' });
  assert.equal(safeSettings.attendanceTarget, 99);
  assert.equal(safeSettings.theme, 'system');

  setMongoRepoForTest(null);
  setCloudBindingsForTest(null);
});
