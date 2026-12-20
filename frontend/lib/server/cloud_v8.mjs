import { createHmac, randomUUID } from 'node:crypto';
import {
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_FEATURE_FLAG_CONFIGS,
  FEATURE_FLAG_KEYS,
  filterAdsForContext,
  isAnnouncementActiveAt,
  validateAdImageBytes,
} from '../cloud_v8_core.mjs';
import { getAcademicDateParts } from '../scheduling_engine.mjs';
import {
  CloudConfigUnavailableError,
  getAdsBucket,
  getCloudBindings,
  getMongoRepository,
} from './mongodb_backend.mjs';

export { CloudConfigUnavailableError };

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
      const repo = await getMongoRepository();
      if (!repo) {
        const fallback = {
          flags: { ...DEFAULT_FEATURE_FLAGS },
          configs: structuredClone(DEFAULT_FEATURE_FLAG_CONFIGS),
          configured: false,
        };
        cachedFlags = { ...fallback, expiresAt: Date.now() + 15_000 };
        return fallback;
      }
      const res = await repo.getFeatureFlags();
      const result = {
        flags: res.flags || { ...DEFAULT_FEATURE_FLAGS },
        configs: res.configs || structuredClone(DEFAULT_FEATURE_FLAG_CONFIGS),
        configured: Boolean(res.configured),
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
  const repo = await getMongoRepository();
  if (!repo) throw new CloudConfigUnavailableError();

  const updated = await repo.updateFeatureFlag(input);
  cachedFlags = {
    flags: updated.flags,
    configs: updated.configs,
    configured: updated.configured,
    expiresAt: Date.now() + 30_000,
  };
  return updated;
}

export async function getStudentCloudSettings(studentId) {
  const repo = await getMongoRepository();
  if (!repo) throw new CloudConfigUnavailableError();
  const opaqueId = await deriveOpaqueUserId(studentId);
  return repo.getStudentSettings(opaqueId);
}

export async function patchStudentCloudSettings(studentId, payload) {
  const repo = await getMongoRepository();
  if (!repo) throw new CloudConfigUnavailableError();
  const opaqueId = await deriveOpaqueUserId(studentId);
  return repo.patchStudentSettings(opaqueId, payload);
}

export async function deleteStudentCloudSettings(studentId) {
  const repo = await getMongoRepository();
  if (!repo) throw new CloudConfigUnavailableError();
  const opaqueId = await deriveOpaqueUserId(studentId);
  return repo.deleteStudentSettings(opaqueId);
}

export async function listPublicAds(options = {}) {
  const adsEnabled = await isFeatureFlagEnabled('advertisements');
  if (!adsEnabled) return { enabled: false, ads: [] };

  const repo = await getMongoRepository();
  if (!repo) return { enabled: true, ads: [] };

  const now = Date.now();
  if (!cachedAds || cachedAds.expiresAt <= now) {
    try {
      const res = await repo.listPublicAds({ platform: 'web', limit: 10 });
      const webAds = Array.isArray(res.ads) ? res.ads : [];
      const resAnd = await repo.listPublicAds({ platform: 'android', limit: 10 });
      const mergedMap = new Map();
      for (const ad of [...webAds, ...(Array.isArray(resAnd.ads) ? resAnd.ads : [])]) {
        mergedMap.set(ad.id, ad);
      }
      cachedAds = { rows: Array.from(mergedMap.values()), expiresAt: now + 60_000 };
    } catch {
      return { enabled: true, ads: [] };
    }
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
  const repo = await getMongoRepository();
  if (!repo) throw new CloudConfigUnavailableError();
  return repo.listAdminAds(page, limit);
}

export async function createAdvertisement(input, adminId) {
  const repo = await getMongoRepository();
  if (!repo) throw new CloudConfigUnavailableError();
  const res = await repo.createAd(input, adminId);
  if (res.ok) cachedAds = null;
  return res;
}

export async function updateAdvertisement(id, patch, adminId) {
  const repo = await getMongoRepository();
  if (!repo) throw new CloudConfigUnavailableError();
  const res = await repo.updateAd(id, patch, adminId);
  if (res.ok) cachedAds = null;
  return res;
}

export async function uploadAdImageToR2(bytes, adminId) {
  const valid = validateAdImageBytes(bytes);
  if (!valid.ok) return { ok: false, error: valid.error };

  const bucket = await getAdsBucket();
  if (!bucket) return { ok: false, error: 'Cloudflare R2 ADS_R2 bucket is not bound in this environment.' };
  const key = `ad-${Date.now()}-${randomUUID().slice(0, 8)}.${valid.ext}`;
  await bucket.put(key, bytes, { httpMetadata: { contentType: valid.mimeType } });

  const repo = await getMongoRepository();
  if (repo) {
    await repo
      .writeAuditLog({
        adminId,
        action: 'UPLOAD_AD_IMAGE',
        resourceType: 'ad_asset',
        resourceId: key,
      })
      .catch(() => {});
  }
  return { ok: true, key, url: `/api/ads/media/${key}`, mimeType: valid.mimeType };
}

export async function listActiveAnnouncements(platform = 'web') {
  const enabled = await isFeatureFlagEnabled('admin_announcements');
  if (!enabled) return { enabled: false, announcements: [] };

  const repo = await getMongoRepository();
  if (!repo) return { enabled: true, announcements: [] };

  const now = Date.now();
  if (!cachedAnnouncements || cachedAnnouncements.expiresAt <= now) {
    try {
      const [webRes, andRes] = await Promise.all([
        repo.listActiveAnnouncements('web'),
        repo.listActiveAnnouncements('android'),
      ]);
      const merged = new Map();
      for (const a of [...(webRes.announcements || []), ...(andRes.announcements || [])]) {
        merged.set(a.id, a);
      }
      cachedAnnouncements = { rows: Array.from(merged.values()), expiresAt: now + 30_000 };
    } catch {
      return { enabled: true, announcements: [] };
    }
  }

  const safePlat = platform === 'android' ? 'android' : 'web';
  const filtered = cachedAnnouncements.rows.filter(
    (item) => isAnnouncementActiveAt(item, now) && (item.targetPlatform === 'all' || item.targetPlatform === safePlat),
  );
  return { enabled: true, announcements: filtered };
}

export async function listStudentNotificationsWithReads(studentId, platform = 'web') {
  const { enabled, announcements } = await listActiveAnnouncements(platform);
  if (!enabled || announcements.length === 0) return { enabled, notifications: [] };

  const repo = await getMongoRepository();
  if (!repo) {
    return { enabled, notifications: announcements.map((a) => ({ ...a, read: false, readAt: null })) };
  }
  const opaqueId = await deriveOpaqueUserId(studentId);
  return repo.listStudentNotificationsWithReads(opaqueId, platform);
}

export async function markStudentNotificationRead(studentId, notificationId) {
  const repo = await getMongoRepository();
  if (!repo) throw new CloudConfigUnavailableError();
  const opaqueId = await deriveOpaqueUserId(studentId);
  return repo.markNotificationRead(opaqueId, notificationId);
}

export async function markAllStudentNotificationsRead(studentId, platform = 'web') {
  const repo = await getMongoRepository();
  if (!repo) throw new CloudConfigUnavailableError();
  const opaqueId = await deriveOpaqueUserId(studentId);
  return repo.markAllNotificationsRead(opaqueId, platform);
}

export async function listAdminNotifications(page = 1, limit = 25) {
  const repo = await getMongoRepository();
  if (!repo) throw new CloudConfigUnavailableError();
  return repo.listAdminNotifications(page, limit);
}

export async function createAdminNotification(input, adminId) {
  const repo = await getMongoRepository();
  if (!repo) throw new CloudConfigUnavailableError();
  const res = await repo.createAdminNotification(input, adminId);
  if (res.ok) cachedAnnouncements = null;
  return res;
}

export async function updateAdminNotification(id, patch, adminId) {
  const repo = await getMongoRepository();
  if (!repo) throw new CloudConfigUnavailableError();
  const res = await repo.updateAdminNotification(id, patch, adminId);
  if (res.ok) cachedAnnouncements = null;
  return res;
}

export async function registerStudentDevice(studentId, input) {
  const repo = await getMongoRepository();
  if (!repo) throw new CloudConfigUnavailableError();
  const opaqueId = await deriveOpaqueUserId(studentId);
  return repo.registerDevice(opaqueId, input);
}

export async function unregisterStudentDevice(studentId, deviceId) {
  const repo = await getMongoRepository();
  if (!repo) throw new CloudConfigUnavailableError();
  const opaqueId = await deriveOpaqueUserId(studentId);
  return repo.unregisterDevice(opaqueId, deviceId);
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

  const repo = await getMongoRepository();
  if (!repo) return;

  const snapshot = Array.from(analyticsBuffer.entries());
  analyticsBuffer.clear();

  const entries = snapshot.map(([key, d]) => {
    const [date, platform] = key.split('|');
    return {
      date,
      platform: platform === 'android' ? 'android' : 'web',
      active: d.active,
      impressions: d.impressions,
      clicks: d.clicks,
    };
  });

  await repo.flushAnalyticsBatch(entries).catch(() => {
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

export async function writeAdminAuditLog(repoOrEntry, maybeEntry) {
  const entry = maybeEntry ?? repoOrEntry;
  const repo = maybeEntry ? repoOrEntry : await getMongoRepository();
  if (!repo || !entry) return;
  await repo.writeAuditLog(entry);
}

export async function getAdminOverviewSnapshot() {
  const repo = await getMongoRepository();
  if (!repo) {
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
  try {
    return await repo.getAdminOverview();
  } catch {
    return {
      configured: false,
      usersCount: 0,
      syncedSettingsCount: 0,
      activeAdsCount: 0,
      registeredPushDevicesCount: 0,
      analytics: [],
    };
  }
}

export async function listUsersForAdmin(limit = 50) {
  const repo = await getMongoRepository();
  if (!repo) throw new CloudConfigUnavailableError();
  return repo.listUsersForAdmin(limit, 1);
}

export async function updateUserStatusForAdmin(userId, status, adminId) {
  const repo = await getMongoRepository();
  if (!repo) throw new CloudConfigUnavailableError();
  return repo.updateUserStatus(userId, status, adminId);
}

export async function listAdminAuditLogs(page = 1, limit = 50) {
  const repo = await getMongoRepository();
  if (!repo) throw new CloudConfigUnavailableError();
  return repo.listAdminAuditLogs(page, limit);
}
