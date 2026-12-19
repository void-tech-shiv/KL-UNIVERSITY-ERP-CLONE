import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import {
  ANDROID_CHANNEL_CONFIG,
  buildClassReminderTriggers,
  buildDailyBriefingNotification,
  buildExamReminderTriggers,
  CLASS_REMINDER_INTERVALS,
  DEFAULT_NOTIFICATION_PREFS,
  detectAcademicSyncChanges,
  evaluateAppUpdateManifest,
  evaluateAttendanceThresholdAlerts,
  groupNotificationsByDay,
  hashAccountScope,
  isWithinQuietHours,
  MAX_STORED_NOTIFICATIONS,
  mergeNotifications,
  NOTIFICATION_CATEGORIES,
  parseReleaseVersionCode,
  resolveLockScreenPayload,
  sanitizeNotificationPrefs,
} from '../lib/notifications_core.mjs';

test('defines all 7 exact Android notification channels and safe defaults', () => {
  assert.deepEqual(
    ANDROID_CHANNEL_CONFIG.map((c) => c.name),
    [
      'Class Reminders',
      'Exam Alerts',
      'Attendance Alerts',
      'Academic Updates',
      'Fee Reminders',
      'Hostel Outpass',
      'App Updates',
    ],
  );
  assert.deepEqual(CLASS_REMINDER_INTERVALS, [5, 10, 15, 30]);
  assert.equal(DEFAULT_NOTIFICATION_PREFS.lockScreenPrivacy, true);
  assert.equal(DEFAULT_NOTIFICATION_PREFS.classReminderMinutes, 10);
  assert.equal(DEFAULT_NOTIFICATION_PREFS.dailyBriefingTime, '07:30');
  assert.equal(sanitizeNotificationPrefs({ classReminderMinutes: 99 }).classReminderMinutes, 10);
});

test('class reminders fire in Asia/Kolkata lead window and skip cancelled, holiday, or completed classes', () => {
  // Friday 2026-12-18 07:02 AM IST (01:32 UTC): Period 1 is 7:10 AM - 8:00 AM (8 mins remaining!)
  const fri0702Ist = Date.UTC(2026, 11, 18, 1, 32, 0);
  const courseNames = new Map([['24CS3101', 'Machine Learning']]);
  const sessions = [
    { day: 'Fri', startPeriod: 1, endPeriod: 1, courseCode: '24CS3101', component: 'L', room: 'C305', raw: '24CS3101-L' },
    { day: 'Fri', startPeriod: 2, endPeriod: 2, courseCode: '24CS3102', component: 'P', room: 'L102', raw: '24CS3102-P', cancelled: true },
    { day: 'Fri', startPeriod: 3, endPeriod: 3, courseCode: '24CS3103', component: 'T', room: 'C401', raw: '24CS3103-T' },
  ];

  const active = buildClassReminderTriggers({
    sessions,
    courseNames,
    periodsInferred: false,
    reminderMinutes: 10,
    nowMs: fri0702Ist,
  });
  assert.equal(active.fireNow.length, 1);
  assert.equal(active.fireNow[0].title, 'Upcoming Class');
  assert.match(active.fireNow[0].body, /Machine Learning - Lecture/);
  assert.match(active.fireNow[0].body, /Room C305/);
  // Cancelled Period 2 is excluded; Period 3 is scheduled in future upcomingSchedule
  assert.equal(active.upcomingSchedule.length, 1);
  assert.match(active.upcomingSchedule[0].body, /24CS3103 - Tutorial/);

  // On verified holiday -> zero reminders!
  const holidayRes = buildClassReminderTriggers({
    sessions,
    courseNames,
    nowMs: fri0702Ist,
    holidays: ['2026-12-18'],
  });
  assert.equal(holidayRes.fireNow.length, 0);
  assert.equal(holidayRes.upcomingSchedule.length, 0);

  // Completed session (08:15 AM IST after 8:00 AM Period 1 end) never reminds for Period 1
  const fri0815Ist = Date.UTC(2026, 11, 18, 2, 45, 0);
  const afterRes = buildClassReminderTriggers({ sessions: [sessions[0]], nowMs: fri0815Ist });
  assert.equal(afterRes.fireNow.length, 0);
  assert.equal(afterRes.upcomingSchedule.length, 0);
});

test('exam reminders preserve date classification and never fabricate AM/PM exact timings', () => {
  // 2026-12-18 19:00 IST (13:30 UTC)
  const dec18EveningIst = Date.UTC(2026, 11, 18, 13, 30, 0);
  const seating = [
    { refId: '1', examDate: '2026-12-18', examType: 'End Sem', examSlot: 'am', courseCode: '24CS3101', roomNo: 'E007' },
    { refId: '2', examDate: '2026-12-19', examType: 'End Sem', examSlot: 'pm', courseCode: '24CS3102', roomNo: 'C302' },
    { refId: '3', examDate: '2026-12-18', examType: 'Lab', examSlot: 'pm', courseCode: '24CS3103', roomNo: 'L201', startTime: '08:00 PM', endTime: '09:30 PM' },
  ];
  const res = buildExamReminderTriggers({ seating, nowMs: dec18EveningIst });
  // Today morning (E007 & L201) + Tomorrow eve (C302) -> never invents timed reminder for bare 'am'
  assert.ok(res.fireNow.some((n) => n.id === 'exam:today:2026-12-18:1' && n.title === "Today's Exam"));
  assert.ok(res.fireNow.some((n) => n.id === 'exam:prevday:2026-12-19:2' && n.title === "Tomorrow's Exam"));
  assert.equal(res.upcomingSchedule.some((n) => n.id === 'exam:timed:2026-12-18:1'), false);
  // Verified explicit startTime exam schedules exact timed alert cleanly
  assert.equal(res.upcomingSchedule.some((n) => n.id === 'exam:timed:2026-12-18:3'), true);
});

test('attendance alerts fire on threshold crossing and recovery without repeating warnings', () => {
  const safeCourses = [{ code: '24CS3101', name: 'DSA', components: { L: { attended: 16, conducted: 20 } } }]; // 80%
  const firstSync = evaluateAttendanceThresholdAlerts({ courses: safeCourses, target: 75, previousSnapshot: null });
  // Baseline sync establishes snapshot cleanly without firing spam
  assert.equal(firstSync.notifications.length, 0);

  // Stay safe -> 0 notifications
  const stillSafe = evaluateAttendanceThresholdAlerts({
    courses: [{ code: '24CS3101', name: 'DSA', components: { L: { attended: 17, conducted: 21 } } }],
    target: 75,
    previousSnapshot: firstSync.nextSnapshot,
  });
  assert.equal(stillSafe.notifications.length, 0);

  // Drop below 75% (17 / 23 = 73.91%) -> fires below-target alert linking to bunk-planner
  const dropped = evaluateAttendanceThresholdAlerts({
    courses: [{ code: '24CS3101', name: 'DSA', components: { L: { attended: 17, conducted: 23 } } }],
    target: 75,
    previousSnapshot: stillSafe.nextSnapshot,
  });
  assert.equal(dropped.notifications.length, 1);
  assert.equal(dropped.notifications[0].targetView, 'bunk-planner');
  assert.match(dropped.notifications[0].body, /below your 75% target/);

  // Re-sync while still below -> does NOT repeat below-target warning
  const stillBelow = evaluateAttendanceThresholdAlerts({
    courses: [{ code: '24CS3101', name: 'DSA', components: { L: { attended: 17, conducted: 23 } } }],
    target: 75,
    previousSnapshot: dropped.nextSnapshot,
  });
  assert.equal(stillBelow.notifications.length, 0);

  // Recover above 75% (19 / 25 = 76%) -> fires recovery alert
  const recovered = evaluateAttendanceThresholdAlerts({
    courses: [{ code: '24CS3101', name: 'DSA', components: { L: { attended: 19, conducted: 25 } } }],
    target: 75,
    previousSnapshot: stillBelow.nextSnapshot,
  });
  assert.equal(recovered.notifications.length, 1);
  assert.equal(recovered.notifications[0].title, 'Attendance Recovered');
});

test('sync diff detector is silent on first baseline sync and alerts cleanly on subsequent updates', () => {
  const baselineCgpa = detectAcademicSyncChanges({
    domain: 'cgpa',
    payloadSummary: { fingerprint: '8.90:5' },
    previousBaselines: {},
  });
  assert.equal(baselineCgpa.notifications.length, 0);

  const updatedCgpa = detectAcademicSyncChanges({
    domain: 'cgpa',
    payloadSummary: { fingerprint: '9.05:6' },
    previousBaselines: baselineCgpa.nextBaselines,
  });
  assert.equal(updatedCgpa.notifications.length, 1);
  // Lock-screen masked text NEVER reveals CGPA digits!
  const masked = resolveLockScreenPayload(updatedCgpa.notifications[0], true);
  assert.doesNotMatch(masked.body, /9\.05|8\.90/);
});

test('daily briefing, quiet hours, grouping, deduplication, and account isolation', () => {
  const fri0745Ist = Date.UTC(2026, 11, 18, 2, 15, 0); // 07:45 AM IST
  const br = buildDailyBriefingNotification({
    greetingName: 'Shiv',
    dailyClasses: [{ day: 'Fri', startPeriod: 3, endPeriod: 3, courseCode: '24CS3101', room: 'C305' }],
    courseNames: new Map([['24CS3101', 'Machine Learning']]),
    seating: [{ refId: '1', examDate: '2026-12-18', examSlot: 'am', courseCode: '24CS3101', roomNo: 'E007' }],
    courses: [{ code: '24CS3101', name: 'ML', components: { L: { attended: 10, conducted: 20 } } }],
    target: 75,
    briefingTime: '07:30',
    lastSyncedAtMs: 0, // stale -> adds outdated warning note
    nowMs: fri0745Ist,
  });
  assert.ok(br.dueNow);
  assert.match(br.dueNow.title, /Good morning, Shiv/);
  assert.match(br.dueNow.body, /1 class and 1 examination today/);
  assert.match(br.dueNow.body, /may be outdated/);

  // Quiet hours wrap-around (22:30 - 07:00 IST)
  const prefsQuiet = sanitizeNotificationPrefs({
    quietHoursEnabled: true,
    quietHoursStart: '22:30',
    quietHoursEnd: '07:00',
  });
  assert.equal(isWithinQuietHours(prefsQuiet, Date.UTC(2026, 11, 18, 17, 45, 0)), true); // 23:15 IST
  assert.equal(isWithinQuietHours(prefsQuiet, Date.UTC(2026, 11, 18, 2, 15, 0)), false); // 07:45 IST

  // Deduplication & bounded store
  const bulk = Array.from({ length: 100 }, (_, i) => ({
    id: `n:${i}`,
    category: NOTIFICATION_CATEGORIES.CLASS_REMINDERS,
    title: 'Class',
    body: 'Body',
    createdAtMs: fri0745Ist + i * 1000,
  }));
  const firstMerge = mergeNotifications([], bulk);
  assert.equal(firstMerge.merged.length, MAX_STORED_NOTIFICATIONS);
  const dupMerge = mergeNotifications(firstMerge.merged, [bulk[99]]);
  assert.equal(dupMerge.newlyAdded.length, 0);

  // Day grouping Today / Yesterday / Earlier
  const groups = groupNotificationsByDay([
    { id: 't', category: 'class_reminders', title: 'T', body: 'B', read: false, createdAtMs: fri0745Ist },
    { id: 'y', category: 'exam_alerts', title: 'Y', body: 'B', read: false, createdAtMs: fri0745Ist - 86_400_000 },
    { id: 'e', category: 'fee_reminders', title: 'E', body: 'B', read: true, createdAtMs: fri0745Ist - 3 * 86_400_000 },
  ], fri0745Ist);
  assert.equal(groups.Today.length, 1);
  assert.equal(groups.Yesterday.length, 1);
  assert.equal(groups.Earlier.length, 1);

  // Non-PII account scope hashing differs per user without exposing IDs
  assert.notEqual(hashAccountScope('2400030001'), hashAccountScope('2400030002'));
  assert.doesNotMatch(hashAccountScope('2400030001'), /2400030001/);
  assert.equal(parseReleaseVersionCode('attendly-debug-12'), 12);

  // Privacy & logout checks in source
  const workspaceSrc = readFileSync(new URL('../screens/AttendanceWorkspace.tsx', import.meta.url), 'utf8');
  assert.match(workspaceSrc, /clearAccountNotificationState\(studentId\)/);
  const hookSrc = readFileSync(new URL('../lib/client/use_notifications.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(hookSrc, /setInterval\(/);
  assert.doesNotMatch(hookSrc, /BUNDLED_APK_VERSION|api\.github\.com/);
  assert.match(hookSrc, /\/update\.json/);
});

test('APK update manifest checker validates versionCode, HTTPS URL, sha256, and handles missing releases cleanly', () => {
  // Missing / 404 / no_release returns clean state without throwing
  const noRel = evaluateAppUpdateManifest({
    manifest: { status: 'no_release', versionName: null, versionCode: null, downloadUrl: null },
    installedVersionCode: 9,
    installedVersionName: '0.7.1',
  });
  assert.equal(noRel.state, 'no_release');
  assert.equal(noRel.statusText, 'No published release available.');
  assert.equal(noRel.updateAvailable, false);

  // Older installed APK build sees newer verified manifest (production domain + GitHub Releases)
  const manifestV10 = {
    status: 'available',
    versionName: '0.7.2',
    versionCode: 10,
    downloadUrl: 'https://klattendly.codedev.co.in/downloads/KLAttendly.apk',
    releaseDate: '2026-12-18',
    releaseNotes: 'Restored Android dock and V6 notifications.',
    sha256: 'a'.repeat(64),
    signingIdentity: 'SHA-256: 4fbc9b4beae736124143e43af5a3ec0809050724523cf7a838429fb2ac8768db',
  };
  const updAvail = evaluateAppUpdateManifest({
    manifest: manifestV10,
    installedVersionCode: 9,
    installedVersionName: '0.7.1',
  });
  assert.equal(updAvail.state, 'available');
  assert.equal(updAvail.statusText, 'New update available.');
  assert.equal(updAvail.updateAvailable, true);
  assert.equal(updAvail.availableVersionName, '0.7.2');

  // Matching or newer build shows latest
  const updLatest = evaluateAppUpdateManifest({
    manifest: manifestV10,
    installedVersionCode: 10,
    installedVersionName: '0.7.2',
  });
  assert.equal(updLatest.state, 'latest');
  assert.equal(updLatest.statusText, 'You are using the latest version.');
  assert.equal(updLatest.updateAvailable, false);

  // Rejects insecure http URL or malformed sha256
  const badUrl = evaluateAppUpdateManifest({
    manifest: { ...manifestV10, downloadUrl: 'http://evil.example/app.apk' },
    installedVersionCode: 9,
    installedVersionName: '0.7.1',
  });
  assert.equal(badUrl.state, 'no_release');

  const badSha = evaluateAppUpdateManifest({
    manifest: { ...manifestV10, sha256: 'not-valid-hex' },
    installedVersionCode: 9,
    installedVersionName: '0.7.1',
  });
  assert.equal(badSha.state, 'no_release');
});

test('Public stable & beta APK manifests and UI download links stay synchronized and unauthenticated-accessible', () => {
  const stableManifest = JSON.parse(
    readFileSync(new URL('../public/update.json', import.meta.url), 'utf8'),
  );
  assert.equal(stableManifest.versionName, '0.7.2');
  assert.equal(stableManifest.versionCode, 10);
  assert.equal(stableManifest.downloadUrl, 'https://klattendly.codedev.co.in/downloads/KLAttendly.apk');

  const stableApkBuf = readFileSync(new URL('../public/downloads/KLAttendly.apk', import.meta.url));
  assert.equal(
    createHash('sha256').update(stableApkBuf).digest('hex'),
    stableManifest.sha256,
  );

  const betaManifest = JSON.parse(
    readFileSync(new URL('../public/update-beta.json', import.meta.url), 'utf8'),
  );
  assert.equal(betaManifest.releaseChannel, 'beta');
  assert.match(betaManifest.versionName, /^\d+\.\d+\.\d+/);
  assert.ok(betaManifest.buildNumber >= 14);
  assert.equal(betaManifest.downloadUrl, 'https://klattendly.codedev.co.in/downloads/beta/KLAttendly-beta.apk');
  assert.ok(!JSON.stringify(betaManifest).includes('github.com/'), 'Public manifest must not expose private GitHub release URLs');

  const betaArm64Url = new URL('../public/downloads/beta/KLAttendly-beta.apk', import.meta.url);
  const betaArm64Buf = readFileSync(betaArm64Url);
  assert.equal(statSync(betaArm64Url).size, betaManifest.sizeBytes);
  assert.equal(createHash('sha256').update(betaArm64Buf).digest('hex'), betaManifest.sha256);

  const betaArmv7Url = new URL('../public/downloads/beta/KLAttendly-armeabi-v7a-beta.apk', import.meta.url);
  const betaArmv7Buf = readFileSync(betaArmv7Url);
  const armv7Art = betaManifest.artifacts.find((a) => a.abi === 'armeabi-v7a');
  assert.ok(armv7Art);
  assert.equal(statSync(betaArmv7Url).size, armv7Art.sizeBytes);
  assert.equal(createHash('sha256').update(betaArmv7Buf).digest('hex'), armv7Art.sha256);

  // Manifest evaluation checks cleanly against older builds
  const evalBeta = evaluateAppUpdateManifest({
    manifest: betaManifest,
    installedVersionCode: 13,
    installedVersionName: '1.0.2',
  });
  assert.equal(evalBeta.updateAvailable, true);
  assert.equal(evalBeta.availableVersionName, betaManifest.versionName);

  // Unauthenticated homepage + sidebar both expose stable and beta buttons cleanly
  const pageSrc = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  const workspaceSrc = readFileSync(new URL('../screens/AttendanceWorkspace.tsx', import.meta.url), 'utf8');
  for (const src of [pageSrc, workspaceSrc]) {
    assert.match(src, /href="\/downloads\/KLAttendly\.apk"/);
    assert.match(src, /Download Android App/);
    assert.match(src, /href="\/downloads\/beta\/KLAttendly-beta\.apk"/);
    assert.match(src, /Download Latest Beta/);
  }
});
