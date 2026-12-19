import { createHmac, randomUUID } from 'node:crypto';
import {
  ADMIN_NOTIFICATION_CATEGORIES,
  ADMIN_NOTIFICATION_PRIORITIES,
  ADMIN_NOTIFICATION_STATUSES,
  AD_PLACEMENTS,
  AD_STATUSES,
  containsDisallowedMarkup,
  DEFAULT_CLOUD_SETTINGS,
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_FEATURE_FLAG_CONFIGS,
  FEATURE_FLAG_KEYS,
  filterAdsForContext,
  isAnnouncementActiveAt,
  resolveVersionConflict,
  sanitizeCloudSettings,
  sanitizeFeatureFlagMap,
  sanitizePlainText,
  TARGET_PLATFORMS,
  validateAdDestinationUrl,
  validateAdImageBytes,
  validateAdImageUrl,
} from '../cloud_v8_core.mjs';
import { getAcademicDateParts } from '../scheduling_engine.mjs';
import { getAdsBucket, getCloudBindings, getCloudDb } from './cloudflare_db.mjs';

export class CloudConfigUnavailableError extends Error {
  constructor(message = 'Cloud database is not configured in this environment.') {
    super(message);
    this.status = 503;
    this.code = 'CLOUD_DB_UNAVAILABLE';
  }
}

let cachedFlags = null;
let flagsInFlight = null;
let cachedAds = null;
let cachedAnnouncements = null;
const analyticsBuffer = new Map();
let analyticsLastFlushMs = 0;

export function resetCloudV8CachesForTest() {
  cachedFlags = null;
  flagsInFlight = null;
  cachedAds = null;
  cachedAnnouncements = null;
  analyticsBuffer.clear();
  analyticsLastFlushMs = 0;
}

export async function deriveOpaqueUserId(studentId) {
  const bindings = await getCloudBindings();
  const key =
    bindings.ERP_SESSION_SECRET ||
    process.env.ERP_SESSION_SECRET ||
    bindings.ADMIN_SESSION_SECRET ||
    process.env.ADMIN_SESSION_SECRET ||
    '';
  if (key.length < 16) {
    throw new CloudConfigUnavailableError('Account derivation key is not configured.');
  }
  return createHmac('sha256', key)
    .update(`v8-opaque-user:${String(studentId).trim()}`)
    .digest('hex');
}

export async function ensureUserRecord(db, studentId) {
  const opaque = await deriveOpaqueUserId(studentId);
  const now = Date.now();
  const existing = await db
    .prepare('SELECT id, opaque_account_identifier, created_at, last_active_at, account_status FROM users WHERE opaque_account_identifier = ?')
    .bind(opaque)
    .first();
  if (existing) {
    await db
      .prepare('INSERT INTO users (id, opaque_account_identifier, created_at, last_active_at, account_status) VALUES (?, ?, ?, ?, ?)')
      .bind(existing.id, opaque, now, now, existing.account_status)
      .run();
    return { userId: existing.id, accountStatus: existing.account_status };
  }
  const id = `usr_${opaque.slice(0, 24)}`;
  await db
    .prepare('INSERT INTO users (id, opaque_account_identifier, created_at, last_active_at, account_status) VALUES (?, ?, ?, ?, ?)')
    .bind(id, opaque, now, now, 'active')
    .run();
  return { userId: id, accountStatus: 'active' };
}

export async function getEffectiveFeatureFlags(options = {}) {
  const now = Date.now();
  if (!options.forceRefresh && cachedFlags && cachedFlags.expiresAt > now) {
    return {
      flags: cachedFlags.flags,
      configs: cachedFlags.configs,
      configured: cachedFlags.configured,
    };
  }
  if (!options.forceRefresh && flagsInFlight) return flagsInFlight;

  flagsInFlight = (async () => {
    try {
      const db = await getCloudDb();
      if (!db) {
        const fallback = {
          flags: { ...DEFAULT_FEATURE_FLAGS },
          configs: structuredClone(DEFAULT_FEATURE_FLAG_CONFIGS),
          configured: false,
        };
        cachedFlags = { ...fallback, expiresAt: Date.now() + 15_000 };
        return fallback;
      }
      const res = await db
        .prepare('SELECT feature_key, enabled, configuration, updated_at FROM feature_flags')
        .all();
      const sanitized = sanitizeFeatureFlagMap(res.results);
      const result = {
        flags: sanitized.flags,
        configs: sanitized.configs,
        configured: true,
      };
      cachedFlags = { ...result, expiresAt: Date.now() + 30_000 };
      return result;
    } catch {
      return {
        flags: { ...DEFAULT_FEATURE_FLAGS },
        configs: structuredClone(DEFAULT_FEATURE_FLAG_CONFIGS),
        configured: false,
      };
    } finally {
      flagsInFlight = null;
    }
  })();

  return flagsInFlight;
}

export async function isFeatureFlagEnabled(key) {
  const { flags } = await getEffectiveFeatureFlags();
  return flags[key] === true;
}

export async function updateFeatureFlag(input) {
  if (!FEATURE_FLAG_KEYS.includes(input.key)) throw new Error('Unknown feature flag key.');
  const db = await getCloudDb();
  if (!db) throw new CloudConfigUnavailableError();

  const now = Date.now();
  const cfg =
    input.configuration && typeof input.configuration === 'object'
      ? JSON.stringify(input.configuration)
      : JSON.stringify(DEFAULT_FEATURE_FLAG_CONFIGS[input.key] || {});
  await db
    .prepare('INSERT INTO feature_flags (feature_key, enabled, configuration, updated_at) VALUES (?, ?, ?, ?)')
    .bind(input.key, input.enabled ? 1 : 0, cfg, now)
    .run();

  await writeAdminAuditLog(db, {
    adminId: input.adminId,
    action: input.enabled ? 'ENABLE_FEATURE' : 'DISABLE_FEATURE',
    resourceType: 'feature_flag',
    resourceId: input.key,
  });

  cachedFlags = null;
  return getEffectiveFeatureFlags({ forceRefresh: true });
}

function rowToSettings(row) {
  let notifParsed = {};
  if (typeof row.notification_preferences === 'string') {
    try {
      notifParsed = JSON.parse(row.notification_preferences);
    } catch {
      notifParsed = {};
    }
  }
  return sanitizeCloudSettings({
    nickname: row.nickname,
    theme: row.theme,
    attendanceTarget: row.attendance_target,
    academicSessionMode: row.academic_session_mode,
    selectedAcademicYear: row.selected_academic_year,
    selectedSemester: row.selected_semester,
    programmePreference: row.programme_preference,
    showCgpa: Number(row.show_cgpa) === 1 || row.show_cgpa === true,
    notificationPreferences: notifParsed,
    settingsVersion: row.settings_version,
    updatedAt: row.updated_at,
  });
}

export async function getStudentCloudSettings(studentId) {
  const db = await getCloudDb();
  if (!db) throw new CloudConfigUnavailableError();
  const { userId, accountStatus } = await ensureUserRecord(db, studentId);
  if (accountStatus === 'suspended') throw new Error('Account is suspended.');
  const row = await db
    .prepare('SELECT * FROM student_settings WHERE user_id = ?')
    .bind(userId)
    .first();
  if (!row) {
    return { exists: false, settings: sanitizeCloudSettings(DEFAULT_CLOUD_SETTINGS) };
  }
  return { exists: true, settings: rowToSettings(row) };
}

export async function patchStudentCloudSettings(studentId, payload) {
  const db = await getCloudDb();
  if (!db) throw new CloudConfigUnavailableError();

  const { userId, accountStatus } = await ensureUserRecord(db, studentId);
  if (accountStatus === 'suspended') throw new Error('Account is suspended.');

  const existingRow = await db
    .prepare('SELECT * FROM student_settings WHERE user_id = ?')
    .bind(userId)
    .first();
  const now = Date.now();

  if (!existingRow) {
    const sanitized = sanitizeCloudSettings(payload.resetToDefault ? DEFAULT_CLOUD_SETTINGS : payload);
    const initial = { ...sanitized, settingsVersion: 1, updatedAt: now };
    await db
      .prepare(
        'INSERT INTO student_settings (user_id, nickname, theme, attendance_target, academic_session_mode, selected_academic_year, selected_semester, programme_preference, show_cgpa, notification_preferences, settings_version, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        userId,
        initial.nickname,
        initial.theme,
        initial.attendanceTarget,
        initial.academicSessionMode,
        initial.selectedAcademicYear,
        initial.selectedSemester,
        initial.programmePreference,
        initial.showCgpa ? 1 : 0,
        JSON.stringify(initial.notificationPreferences),
        initial.settingsVersion,
        initial.updatedAt,
      )
      .run();
    return { ok: true, settings: initial };
  }

  const serverSettings = rowToSettings(existingRow);
  const baseVersion = payload.baseVersion !== undefined ? payload.baseVersion : payload.settingsVersion;
  const force = payload.force === true;
  const verCheck = resolveVersionConflict(serverSettings.settingsVersion, baseVersion, force);
  if (verCheck.conflict) {
    return { ok: false, conflict: true, serverSettings };
  }

  const merged = payload.resetToDefault
    ? sanitizeCloudSettings(DEFAULT_CLOUD_SETTINGS)
    : sanitizeCloudSettings(payload, serverSettings);
  const saved = { ...merged, settingsVersion: verCheck.nextVersion, updatedAt: now };

  await db
    .prepare(
      'INSERT INTO student_settings (user_id, nickname, theme, attendance_target, academic_session_mode, selected_academic_year, selected_semester, programme_preference, show_cgpa, notification_preferences, settings_version, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      userId,
      saved.nickname,
      saved.theme,
      saved.attendanceTarget,
      saved.academicSessionMode,
      saved.selectedAcademicYear,
      saved.selectedSemester,
      saved.programmePreference,
      saved.showCgpa ? 1 : 0,
      JSON.stringify(saved.notificationPreferences),
      saved.settingsVersion,
      saved.updatedAt,
    )
    .run();

  return { ok: true, settings: saved };
}

export async function deleteStudentCloudSettings(studentId) {
  const db = await getCloudDb();
  if (!db) throw new CloudConfigUnavailableError();
  const { userId } = await ensureUserRecord(db, studentId);
  const res = await db.prepare('DELETE FROM student_settings WHERE user_id = ?').bind(userId).run();
  return { deleted: (res.meta?.changes ?? 0) > 0 };
}

function rowToAd(row) {
  return {
    id: String(row.id),
    title: String(row.title),
    description: String(row.description),
    imageUrl: String(row.image_url || ''),
    destinationUrl: String(row.destination_url),
    placement: row.placement,
    platform: row.platform,
    priority: Number(row.priority || 0),
    startAt: Number(row.start_at || 0),
    endAt: Number(row.end_at || 0),
    status: row.status,
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

export async function listPublicAds(options = {}) {
  const adsEnabled = await isFeatureFlagEnabled('advertisements');
  if (!adsEnabled) return { enabled: false, ads: [] };

  const db = await getCloudDb();
  if (!db) return { enabled: true, ads: [] };

  const now = Date.now();
  if (!cachedAds || cachedAds.expiresAt <= now) {
    const res = await db
      .prepare("SELECT * FROM advertisements WHERE status = 'active' AND start_at <= ? AND end_at > ?")
      .bind(now, now)
      .all();
    cachedAds = { rows: res.results.map(rowToAd), expiresAt: now + 60_000 };
  }

  return {
    enabled: true,
    ads: filterAdsForContext(cachedAds.rows, {
      platform: options.platform === 'android' ? 'android' : 'web',
      placement: options.placement ?? null,
      nowMs: now,
      limit: options.limit ?? 5,
    }),
  };
}

export async function listAdminAds(page = 1, limit = 25) {
  const db = await getCloudDb();
  if (!db) throw new CloudConfigUnavailableError();
  const safeLimit = Math.min(100, Math.max(1, limit));
  const offset = (Math.max(1, page) - 1) * safeLimit;
  const rowsRes = await db
    .prepare('SELECT * FROM advertisements ORDER BY updated_at DESC LIMIT ? OFFSET ?')
    .bind(safeLimit, offset)
    .all();
  const countRow = await db.prepare('SELECT COUNT(*) AS cnt FROM advertisements').first();
  return {
    ads: rowsRes.results.map(rowToAd),
    total: Number(countRow?.cnt || rowsRes.results.length),
  };
}

export async function createAdvertisement(input, adminId) {
  const db = await getCloudDb();
  if (!db) throw new CloudConfigUnavailableError();

  if (containsDisallowedMarkup(input.title) || containsDisallowedMarkup(input.description)) {
    return { ok: false, error: 'HTML/script markup is not permitted in advertisement content.' };
  }
  const title = sanitizePlainText(input.title, 80);
  const description = sanitizePlainText(input.description, 220);
  if (!title || !description) return { ok: false, error: 'Title and description are required.' };

  const dest = validateAdDestinationUrl(input.destinationUrl);
  if (!dest.ok) return { ok: false, error: dest.error };
  const img = validateAdImageUrl(input.imageUrl);
  if (!img.ok) return { ok: false, error: img.error };

  const placement = String(input.placement || '');
  if (!AD_PLACEMENTS.includes(placement)) return { ok: false, error: 'Invalid advertisement placement.' };
  const platform = String(input.platform || 'all');
  if (!TARGET_PLATFORMS.includes(platform)) return { ok: false, error: 'Invalid target platform.' };
  const status = String(input.status || 'draft');
  if (!AD_STATUSES.includes(status)) return { ok: false, error: 'Invalid advertisement status.' };

  const now = Date.now();
  const startAt = Number(input.startAt ?? now);
  const endAt = Number(input.endAt ?? now + 7 * 86_400_000);
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt < startAt) {
    return { ok: false, error: 'End time must be after start time.' };
  }
  const priority = Number.isFinite(Number(input.priority))
    ? Math.max(0, Math.min(100, Math.round(Number(input.priority))))
    : 0;

  const id = `ad_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  await db
    .prepare(
      'INSERT INTO advertisements (id, title, description, image_url, destination_url, placement, platform, priority, start_at, end_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(id, title, description, img.url, dest.url, placement, platform, priority, startAt, endAt, status, now, now)
    .run();

  await writeAdminAuditLog(db, {
    adminId,
    action: 'CREATE_ADVERTISEMENT',
    resourceType: 'advertisement',
    resourceId: id,
  });

  cachedAds = null;
  return {
    ok: true,
    ad: {
      id,
      title,
      description,
      imageUrl: img.url,
      destinationUrl: dest.url,
      placement,
      platform,
      priority,
      startAt,
      endAt,
      status,
      createdAt: now,
      updatedAt: now,
    },
  };
}

export async function updateAdvertisement(id, patch, adminId) {
  const db = await getCloudDb();
  if (!db) throw new CloudConfigUnavailableError();

  const existingRow = await db.prepare('SELECT * FROM advertisements WHERE id = ?').bind(id).first();
  if (!existingRow) return { ok: false, error: 'Advertisement not found.', status: 404 };
  const existing = rowToAd(existingRow);

  if (
    (patch.title !== undefined && containsDisallowedMarkup(patch.title)) ||
    (patch.description !== undefined && containsDisallowedMarkup(patch.description))
  ) {
    return { ok: false, error: 'HTML/script markup is not permitted in advertisement content.' };
  }

  const title = patch.title !== undefined ? sanitizePlainText(patch.title, 80) : existing.title;
  const description = patch.description !== undefined ? sanitizePlainText(patch.description, 220) : existing.description;
  if (!title || !description) return { ok: false, error: 'Title and description are required.' };

  const dest = patch.destinationUrl !== undefined ? validateAdDestinationUrl(patch.destinationUrl) : { ok: true, url: existing.destinationUrl };
  if (!dest.ok) return { ok: false, error: dest.error };
  const img = patch.imageUrl !== undefined ? validateAdImageUrl(patch.imageUrl) : { ok: true, url: existing.imageUrl };
  if (!img.ok) return { ok: false, error: img.error };

  const placement = patch.placement !== undefined ? String(patch.placement) : existing.placement;
  if (!AD_PLACEMENTS.includes(placement)) return { ok: false, error: 'Invalid placement.' };
  const platform = patch.platform !== undefined ? String(patch.platform) : existing.platform;
  if (!TARGET_PLATFORMS.includes(platform)) return { ok: false, error: 'Invalid platform.' };
  const status = patch.status !== undefined ? String(patch.status) : existing.status;
  if (!AD_STATUSES.includes(status)) return { ok: false, error: 'Invalid status.' };

  const priority =
    patch.priority !== undefined ? Math.max(0, Math.min(100, Math.round(Number(patch.priority)))) : existing.priority;
  const startAt = patch.startAt !== undefined ? Number(patch.startAt) : existing.startAt;
  const endAt = patch.endAt !== undefined ? Number(patch.endAt) : existing.endAt;
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt < startAt) {
    return { ok: false, error: 'End time must be after start time.' };
  }

  const now = Date.now();
  await db
    .prepare(
      'UPDATE advertisements SET title = ?, description = ?, image_url = ?, destination_url = ?, placement = ?, platform = ?, priority = ?, start_at = ?, end_at = ?, status = ?, updated_at = ? WHERE id = ?',
    )
    .bind(title, description, img.url, dest.url, placement, platform, priority, startAt, endAt, status, now, id)
    .run();

  await writeAdminAuditLog(db, {
    adminId,
    action: patch.status && patch.status !== existing.status ? `AD_STATUS_${status.toUpperCase()}` : 'UPDATE_ADVERTISEMENT',
    resourceType: 'advertisement',
    resourceId: id,
  });

  cachedAds = null;
  return {
    ok: true,
    ad: {
      id,
      title,
      description,
      imageUrl: img.url,
      destinationUrl: dest.url,
      placement,
      platform,
      priority,
      startAt,
      endAt,
      status,
      createdAt: existing.createdAt,
      updatedAt: now,
    },
  };
}

export async function uploadAdImageToR2(bytes, adminId) {
  const valid = validateAdImageBytes(bytes);
  if (!valid.ok) return { ok: false, error: valid.error };

  const bucket = await getAdsBucket();
  if (!bucket) return { ok: false, error: 'Cloudflare R2 ADS_R2 bucket is not bound in this environment.' };
  const db = await getCloudDb();
  const key = `ad-${Date.now()}-${randomUUID().slice(0, 8)}.${valid.ext}`;
  await bucket.put(key, bytes, { httpMetadata: { contentType: valid.mimeType } });
  if (db) {
    await writeAdminAuditLog(db, {
      adminId,
      action: 'UPLOAD_AD_IMAGE',
      resourceType: 'ad_asset',
      resourceId: key,
    });
  }
  return { ok: true, key, url: `/api/ads/media/${key}`, mimeType: valid.mimeType };
}

function rowToAnnouncement(row) {
  return {
    id: String(row.id),
    title: String(row.title),
    message: String(row.message),
    category: row.category,
    priority: row.priority,
    targetPlatform: row.target_platform,
    scheduledAt: Number(row.scheduled_at || 0),
    expiresAt: Number(row.expires_at || 0),
    status: row.status,
    createdAt: Number(row.created_at || 0),
  };
}

export async function listActiveAnnouncements(platform = 'web') {
  const enabled = await isFeatureFlagEnabled('admin_announcements');
  if (!enabled) return { enabled: false, announcements: [] };

  const db = await getCloudDb();
  if (!db) return { enabled: true, announcements: [] };

  const now = Date.now();
  if (!cachedAnnouncements || cachedAnnouncements.expiresAt <= now) {
    await db.prepare('DELETE FROM notifications WHERE expires_at < ?').bind(now - 7 * 86_400_000).run().catch(() => {});
    const res = await db
      .prepare("SELECT * FROM notifications WHERE status IN ('published', 'scheduled') AND scheduled_at <= ? AND expires_at > ?")
      .bind(now, now)
      .all();
    cachedAnnouncements = { rows: res.results.map(rowToAnnouncement), expiresAt: now + 30_000 };
  }

  const safePlat = platform === 'android' ? 'android' : 'web';
  const filtered = cachedAnnouncements.rows.filter(
    (item) =>
      isAnnouncementActiveAt(item, now) &&
      (item.targetPlatform === 'all' || item.targetPlatform === safePlat),
  );
  return { enabled: true, announcements: filtered };
}

export async function listStudentNotificationsWithReads(studentId, platform = 'web') {
  const { enabled, announcements } = await listActiveAnnouncements(platform);
  if (!enabled || announcements.length === 0) return { enabled, notifications: [] };
  const db = await getCloudDb();
  if (!db) return { enabled, notifications: announcements.map((a) => ({ ...a, read: false, readAt: null })) };
  const { userId } = await ensureUserRecord(db, studentId);
  const reads = await db
    .prepare('SELECT notification_id, read_at FROM notification_reads WHERE user_id = ?')
    .bind(userId)
    .all();
  const readMap = new Map();
  for (const r of reads.results) {
    readMap.set(r.notification_id, Number(r.read_at));
  }
  return {
    enabled: true,
    notifications: announcements.map((a) => {
      const readAt = readMap.get(a.id) ?? null;
      return { ...a, read: readAt !== null, readAt };
    }),
  };
}

export async function markStudentNotificationRead(studentId, notificationId) {
  const db = await getCloudDb();
  if (!db) throw new CloudConfigUnavailableError();
  const { userId } = await ensureUserRecord(db, studentId);
  const res = await db
    .prepare('INSERT OR IGNORE INTO notification_reads (user_id, notification_id, read_at) VALUES (?, ?, ?)')
    .bind(userId, String(notificationId), Date.now())
    .run();
  return { marked: (res.meta?.changes ?? 0) > 0 };
}

export async function markAllStudentNotificationsRead(studentId, platform = 'web') {
  const db = await getCloudDb();
  if (!db) throw new CloudConfigUnavailableError();
  const { notifications } = await listStudentNotificationsWithReads(studentId, platform);
  const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);
  if (!unreadIds.length) return { markedCount: 0 };
  const { userId } = await ensureUserRecord(db, studentId);
  const now = Date.now();
  await db.batch(
    unreadIds.map((id) =>
      db.prepare('INSERT OR IGNORE INTO notification_reads (user_id, notification_id, read_at) VALUES (?, ?, ?)').bind(userId, id, now),
    ),
  );
  return { markedCount: unreadIds.length };
}

export async function listAdminNotifications(page = 1, limit = 25) {
  const db = await getCloudDb();
  if (!db) throw new CloudConfigUnavailableError();
  const safeLimit = Math.min(100, Math.max(1, limit));
  const offset = (Math.max(1, page) - 1) * safeLimit;
  const rows = await db
    .prepare('SELECT * FROM notifications ORDER BY scheduled_at DESC LIMIT ? OFFSET ?')
    .bind(safeLimit, offset)
    .all();
  return { notifications: rows.results.map(rowToAnnouncement), total: rows.results.length };
}

export async function createAdminNotification(input, adminId) {
  const db = await getCloudDb();
  if (!db) throw new CloudConfigUnavailableError();

  if (containsDisallowedMarkup(input.title) || containsDisallowedMarkup(input.message)) {
    return { ok: false, error: 'HTML/script markup is not allowed in announcements.' };
  }
  const title = sanitizePlainText(input.title, 100);
  const message = sanitizePlainText(input.message, 500);
  if (!title || !message) return { ok: false, error: 'Title and message are required.' };

  const category = String(input.category || 'general_information');
  if (!ADMIN_NOTIFICATION_CATEGORIES.includes(category)) return { ok: false, error: 'Invalid announcement category.' };
  const priority = String(input.priority || 'normal');
  if (!ADMIN_NOTIFICATION_PRIORITIES.includes(priority)) return { ok: false, error: 'Invalid priority.' };
  const targetPlatform = String(input.targetPlatform || 'all');
  if (!TARGET_PLATFORMS.includes(targetPlatform)) return { ok: false, error: 'Invalid target platform.' };
  const status = String(input.status || 'draft');
  if (!ADMIN_NOTIFICATION_STATUSES.includes(status)) return { ok: false, error: 'Invalid notification status.' };

  const now = Date.now();
  const scheduledAt = status === 'published' ? now : Number(input.scheduledAt ?? now);
  const expiresAt = Number(input.expiresAt ?? scheduledAt + 7 * 86_400_000);
  if (!Number.isFinite(scheduledAt) || !Number.isFinite(expiresAt) || expiresAt < scheduledAt) {
    return { ok: false, error: 'Expiration date must be after schedule date.' };
  }

  const id = `ntf_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  await db
    .prepare(
      'INSERT INTO notifications (id, title, message, category, priority, target_platform, scheduled_at, expires_at, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(id, title, message, category, priority, targetPlatform, scheduledAt, expiresAt, status, now)
    .run();

  await writeAdminAuditLog(db, {
    adminId,
    action: `NOTIFICATION_${status.toUpperCase()}`,
    resourceType: 'notification',
    resourceId: id,
  });

  cachedAnnouncements = null;
  return {
    ok: true,
    notification: { id, title, message, category, priority, targetPlatform, scheduledAt, expiresAt, status, createdAt: now },
  };
}

export async function updateAdminNotification(id, patch, adminId) {
  const db = await getCloudDb();
  if (!db) throw new CloudConfigUnavailableError();

  const existingRow = await db.prepare('SELECT * FROM notifications WHERE id = ?').bind(id).first();
  if (!existingRow) return { ok: false, error: 'Notification not found.', status: 404 };
  const existing = rowToAnnouncement(existingRow);

  if (
    (patch.title !== undefined && containsDisallowedMarkup(patch.title)) ||
    (patch.message !== undefined && containsDisallowedMarkup(patch.message))
  ) {
    return { ok: false, error: 'HTML/script markup is not permitted.' };
  }

  const title = patch.title !== undefined ? sanitizePlainText(patch.title, 100) : existing.title;
  const message = patch.message !== undefined ? sanitizePlainText(patch.message, 500) : existing.message;
  if (!title || !message) return { ok: false, error: 'Title and message are required.' };

  const category = patch.category !== undefined ? String(patch.category) : existing.category;
  if (!ADMIN_NOTIFICATION_CATEGORIES.includes(category)) return { ok: false, error: 'Invalid category.' };
  const priority = patch.priority !== undefined ? String(patch.priority) : existing.priority;
  if (!ADMIN_NOTIFICATION_PRIORITIES.includes(priority)) return { ok: false, error: 'Invalid priority.' };
  const targetPlatform = patch.targetPlatform !== undefined ? String(patch.targetPlatform) : existing.targetPlatform;
  if (!TARGET_PLATFORMS.includes(targetPlatform)) return { ok: false, error: 'Invalid target platform.' };
  const status = patch.status !== undefined ? String(patch.status) : existing.status;
  if (!ADMIN_NOTIFICATION_STATUSES.includes(status)) return { ok: false, error: 'Invalid status.' };

  const now = Date.now();
  const scheduledAt =
    patch.status === 'published' && patch.scheduledAt === undefined
      ? now
      : patch.scheduledAt !== undefined
        ? Number(patch.scheduledAt)
        : existing.scheduledAt;
  const expiresAt = patch.expiresAt !== undefined ? Number(patch.expiresAt) : existing.expiresAt;
  if (!Number.isFinite(scheduledAt) || !Number.isFinite(expiresAt) || expiresAt < scheduledAt) {
    return { ok: false, error: 'Expiration date must be after schedule date.' };
  }

  await db
    .prepare(
      'UPDATE notifications SET title = ?, message = ?, category = ?, priority = ?, target_platform = ?, scheduled_at = ?, expires_at = ?, status = ? WHERE id = ?',
    )
    .bind(title, message, category, priority, targetPlatform, scheduledAt, expiresAt, status, id)
    .run();

  await writeAdminAuditLog(db, {
    adminId,
    action: `NOTIFICATION_${status.toUpperCase()}`,
    resourceType: 'notification',
    resourceId: id,
  });

  cachedAnnouncements = null;
  return {
    ok: true,
    notification: { id, title, message, category, priority, targetPlatform, scheduledAt, expiresAt, status, createdAt: existing.createdAt },
  };
}

export async function registerStudentDevice(studentId, input) {
  const db = await getCloudDb();
  if (!db) throw new CloudConfigUnavailableError();

  const { userId } = await ensureUserRecord(db, studentId);
  const platform = input.platform === 'android' ? 'android' : 'web';
  const appVersion = sanitizePlainText(input.appVersion || '', 40);
  const pushToken =
    input.pushConsent && typeof input.pushToken === 'string'
      ? input.pushToken.trim().slice(0, 512)
      : '';
  const deviceId =
    typeof input.deviceId === 'string' && /^[a-zA-Z0-9_-]{6,64}$/.test(input.deviceId.trim())
      ? input.deviceId.trim()
      : `dev_${userId.slice(4, 16)}_${platform}`;

  if (pushToken) {
    await db
      .prepare('DELETE FROM devices WHERE platform = ? AND push_token = ? AND user_id <> ?')
      .bind(platform, pushToken, userId)
      .run();
  }

  await db
    .prepare(
      'INSERT INTO devices (id, user_id, platform, app_version, push_token, push_consent, last_active_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(deviceId, userId, platform, appVersion, pushToken, input.pushConsent ? 1 : 0, Date.now())
    .run();

  return { registered: true, deviceId, platform, pushConsent: input.pushConsent, hasToken: Boolean(pushToken) };
}

export async function unregisterStudentDevice(studentId, deviceId) {
  const db = await getCloudDb();
  if (!db) throw new CloudConfigUnavailableError();
  const { userId } = await ensureUserRecord(db, studentId);
  const targetId =
    typeof deviceId === 'string' && /^[a-zA-Z0-9_-]{6,64}$/.test(deviceId.trim())
      ? deviceId.trim()
      : `dev_${userId.slice(4, 16)}_android`;

  const res = await db.prepare('DELETE FROM devices WHERE id = ? AND user_id = ?').bind(targetId, userId).run();
  return { removed: (res.meta?.changes ?? 0) > 0, deviceId: targetId };
}

export function queueAnalyticsDelta(platform, delta) {
  const date = getAcademicDateParts(Date.now()).dateIso;
  const key = `${date}|${platform}`;
  const prev = analyticsBuffer.get(key) || { active: 0, impressions: 0, clicks: 0 };
  prev.active += Math.max(0, Math.floor(delta.active || 0));
  prev.impressions += Math.max(0, Math.floor(delta.impressions || 0));
  prev.clicks += Math.max(0, Math.floor(delta.clicks || 0));
  analyticsBuffer.set(key, prev);
}

export async function flushAnalyticsIfDue(force = false) {
  if (analyticsBuffer.size === 0) return;
  const now = Date.now();
  if (!force && now - analyticsLastFlushMs < 10_000) return;
  analyticsLastFlushMs = now;

  const db = await getCloudDb();
  if (!db) return;

  const snapshot = Array.from(analyticsBuffer.entries());
  analyticsBuffer.clear();

  const stmts = snapshot.map(([key, d]) => {
    const [date, platform] = key.split('|');
    return db
      .prepare(
        'INSERT INTO daily_analytics (date, platform, active_user_estimate, advertisement_impressions, advertisement_clicks) VALUES (?, ?, ?, ?, ?)',
      )
      .bind(date, platform, d.active, d.impressions, d.clicks);
  });
  await db.batch(stmts).catch(() => {
    if (analyticsBuffer.size < 32) {
      for (const [k, d] of snapshot) {
        const cur = analyticsBuffer.get(k) || { active: 0, impressions: 0, clicks: 0 };
        analyticsBuffer.set(k, {
          active: cur.active + d.active,
          impressions: cur.impressions + d.impressions,
          clicks: cur.clicks + d.clicks,
        });
      }
    }
  });
}

export async function writeAdminAuditLog(db, entry) {
  const id = `aud_${randomUUID().replace(/-/g, '').slice(0, 18)}`;
  await db
    .prepare('INSERT INTO admin_audit_logs (id, admin_id, action, resource_type, resource_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, entry.adminId, entry.action, entry.resourceType, entry.resourceId, Date.now())
    .run();
}

export async function getAdminOverviewSnapshot() {
  const db = await getCloudDb();
  if (!db) {
    return {
      configured: false,
      usersCount: 0,
      syncedSettingsCount: 0,
      activeAdsCount: 0,
      registeredPushDevicesCount: 0,
      analytics: [],
    };
  }
  await flushAnalyticsIfDue(true);
  const [usersRow, settingsRow, adsRow, devicesRow, analyticsRes] = await Promise.all([
    db.prepare('SELECT COUNT(*) AS cnt FROM users').first(),
    db.prepare('SELECT COUNT(*) AS cnt FROM student_settings').first(),
    db.prepare("SELECT COUNT(*) AS cnt FROM advertisements WHERE status = 'active'").first(),
    db.prepare("SELECT COUNT(*) AS cnt FROM devices WHERE push_consent = 1 AND push_token <> ''").first(),
    db
      .prepare('SELECT date, platform, active_user_estimate, advertisement_impressions, advertisement_clicks FROM daily_analytics ORDER BY date DESC LIMIT ?')
      .bind(14)
      .all(),
  ]);

  return {
    configured: true,
    usersCount: Number(usersRow?.cnt || 0),
    syncedSettingsCount: Number(settingsRow?.cnt || 0),
    activeAdsCount: Number(adsRow?.cnt || 0),
    registeredPushDevicesCount: Number(devicesRow?.cnt || 0),
    analytics: analyticsRes.results.map((r) => ({
      date: String(r.date),
      platform: r.platform === 'android' ? 'android' : 'web',
      activeUserEstimate: Number(r.active_user_estimate || 0),
      advertisementImpressions: Number(r.advertisement_impressions || 0),
      advertisementClicks: Number(r.advertisement_clicks || 0),
    })),
  };
}

export async function listUsersForAdmin(limit = 50) {
  const db = await getCloudDb();
  if (!db) throw new CloudConfigUnavailableError();
  const res = await db
    .prepare('SELECT id, opaque_account_identifier, created_at, last_active_at, account_status FROM users ORDER BY last_active_at DESC LIMIT ?')
    .bind(Math.min(100, Math.max(1, limit)))
    .all();
  return res.results.map((r) => ({
    id: String(r.id),
    opaqueIdentifierPrefix: String(r.opaque_account_identifier).slice(0, 12) + '…',
    createdAt: Number(r.created_at),
    lastActiveAt: Number(r.last_active_at),
    accountStatus: String(r.account_status),
  }));
}

export async function updateUserStatusForAdmin(userId, status, adminId) {
  const db = await getCloudDb();
  if (!db) throw new CloudConfigUnavailableError();
  const res = await db.prepare('UPDATE users SET account_status = ? WHERE id = ?').bind(status, userId).run();
  if ((res.meta?.changes ?? 0) === 0) return { ok: false, error: 'User not found.' };
  await writeAdminAuditLog(db, {
    adminId,
    action: `USER_STATUS_${status.toUpperCase()}`,
    resourceType: 'user',
    resourceId: userId,
  });
  return { ok: true };
}

export async function listAdminAuditLogs(page = 1, limit = 50) {
  const db = await getCloudDb();
  if (!db) throw new CloudConfigUnavailableError();
  const safeLimit = Math.min(100, Math.max(1, limit));
  const offset = (Math.max(1, page) - 1) * safeLimit;
  const rows = await db
    .prepare('SELECT id, admin_id, action, resource_type, resource_id, created_at FROM admin_audit_logs ORDER BY created_at DESC LIMIT ? OFFSET ?')
    .bind(safeLimit, offset)
    .all();
  const countRow = await db.prepare('SELECT COUNT(*) AS cnt FROM admin_audit_logs').first();
  return {
    logs: rows.results.map((r) => ({
      id: String(r.id),
      adminId: String(r.admin_id),
      action: String(r.action),
      resourceType: String(r.resource_type),
      resourceId: String(r.resource_id),
      createdAt: Number(r.created_at),
    })),
    total: Number(countRow?.cnt || rows.results.length),
  };
}
