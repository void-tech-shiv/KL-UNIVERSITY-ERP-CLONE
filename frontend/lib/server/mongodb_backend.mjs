import { randomUUID } from 'node:crypto';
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
  sanitizePlainText,
  TARGET_PLATFORMS,
  validateAdDestinationUrl,
  validateAdImageUrl,
} from '../cloud_v8_core.mjs';
import { getAcademicDateParts } from '../scheduling_engine.mjs';

export class CloudConfigUnavailableError extends Error {
  constructor(message = 'MongoDB backend service is not configured or unavailable.') {
    super(message);
    this.status = 503;
    this.code = 'CLOUD_DB_UNAVAILABLE';
  }
}

export class InMemoryR2Bucket {
  constructor() {
    this.objects = new Map();
  }

  async put(key, value, options = {}) {
    const bytes = value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(value);
    const contentType = options?.httpMetadata?.contentType || 'application/octet-stream';
    this.objects.set(key, { bytes, contentType });
    return { key };
  }

  async get(key) {
    const found = this.objects.get(key);
    if (!found) return null;
    return {
      size: found.bytes.byteLength,
      httpMetadata: { contentType: found.contentType },
      body: found.bytes,
      async arrayBuffer() {
        return found.bytes.buffer.slice(
          found.bytes.byteOffset,
          found.bytes.byteOffset + found.bytes.byteLength,
        );
      },
    };
  }

  async delete(key) {
    this.objects.delete(key);
  }
}

export class InMemoryMongoRepository {
  constructor(seedDefaultFlags = true) {
    this.collections = {
      users: [],
      student_settings: [],
      advertisements: [],
      notifications: [],
      notification_reads: [],
      devices: [],
      feature_flags: [],
      daily_analytics: [],
      admin_audit_logs: [],
    };
    if (seedDefaultFlags) {
      const now = Date.now();
      for (const key of FEATURE_FLAG_KEYS) {
        this.collections.feature_flags.push({
          feature_key: key,
          enabled: Boolean(DEFAULT_FEATURE_FLAGS[key]),
          configuration: { ...(DEFAULT_FEATURE_FLAG_CONFIGS[key] || {}) },
          updated_at: now,
        });
      }
    }
  }

  _ensureUser(opaqueId) {
    const now = Date.now();
    const existing = this.collections.users.find((u) => u.opaque_account_identifier === opaqueId);
    if (existing) {
      existing.last_active_at = now;
      return { userId: existing.id, accountStatus: existing.account_status };
    }
    const id = `usr_${String(opaqueId).slice(0, 24)}`;
    this.collections.users.push({
      id,
      opaque_account_identifier: opaqueId,
      created_at: now,
      last_active_at: now,
      account_status: 'active',
    });
    return { userId: id, accountStatus: 'active' };
  }

  async health() {
    return { engine: 'mongodb', configured: true, connected: true, mode: 'memory-test', database: 'test', latencyMs: 0.1 };
  }

  async getFeatureFlags() {
    const flags = { ...DEFAULT_FEATURE_FLAGS };
    const configs = structuredClone(DEFAULT_FEATURE_FLAG_CONFIGS);
    for (const doc of this.collections.feature_flags) {
      if (FEATURE_FLAG_KEYS.includes(doc.feature_key)) {
        flags[doc.feature_key] = Boolean(doc.enabled);
        if (doc.configuration && typeof doc.configuration === 'object') {
          configs[doc.feature_key] = { ...doc.configuration };
        }
      }
    }
    return { flags, configs, configured: true };
  }

  async updateFeatureFlag({ key, enabled, configuration, adminId }) {
    if (!FEATURE_FLAG_KEYS.includes(key)) throw new Error('Unknown feature flag key.');
    const now = Date.now();
    const cfg =
      configuration && typeof configuration === 'object'
        ? { ...configuration }
        : { ...(DEFAULT_FEATURE_FLAG_CONFIGS[key] || {}) };
    const idx = this.collections.feature_flags.findIndex((f) => f.feature_key === key);
    const doc = { feature_key: key, enabled: Boolean(enabled), configuration: cfg, updated_at: now };
    if (idx >= 0) this.collections.feature_flags[idx] = doc;
    else this.collections.feature_flags.push(doc);

    await this.writeAuditLog({
      adminId,
      action: enabled ? 'ENABLE_FEATURE' : 'DISABLE_FEATURE',
      resourceType: 'feature_flag',
      resourceId: key,
    });
    return this.getFeatureFlags();
  }

  async getStudentSettings(opaqueId) {
    const user = this._ensureUser(opaqueId);
    if (user.accountStatus === 'suspended') throw new Error('Account is suspended.');
    const doc = this.collections.student_settings.find((s) => s.user_id === user.userId);
    if (!doc) return { exists: false, settings: sanitizeCloudSettings(DEFAULT_CLOUD_SETTINGS) };
    return { exists: true, settings: sanitizeCloudSettings(doc.settings) };
  }

  async patchStudentSettings(opaqueId, payload) {
    const user = this._ensureUser(opaqueId);
    if (user.accountStatus === 'suspended') throw new Error('Account is suspended.');
    const idx = this.collections.student_settings.findIndex((s) => s.user_id === user.userId);
    const now = Date.now();

    if (idx < 0) {
      const sanitized = sanitizeCloudSettings(payload.resetToDefault ? DEFAULT_CLOUD_SETTINGS : payload);
      const initial = { ...sanitized, settingsVersion: 1, updatedAt: now };
      this.collections.student_settings.push({ user_id: user.userId, settings: initial });
      return { ok: true, settings: initial };
    }

    const serverSettings = sanitizeCloudSettings(this.collections.student_settings[idx].settings);
    const baseVersion = payload.baseVersion !== undefined ? payload.baseVersion : payload.settingsVersion;
    const verCheck = resolveVersionConflict(serverSettings.settingsVersion, baseVersion, payload.force === true);
    if (verCheck.conflict) return { ok: false, conflict: true, serverSettings };

    const merged = payload.resetToDefault
      ? sanitizeCloudSettings(DEFAULT_CLOUD_SETTINGS)
      : sanitizeCloudSettings(payload, serverSettings);
    const saved = { ...merged, settingsVersion: verCheck.nextVersion, updatedAt: now };
    this.collections.student_settings[idx] = { user_id: user.userId, settings: saved };
    return { ok: true, settings: saved };
  }

  async deleteStudentSettings(opaqueId) {
    const user = this._ensureUser(opaqueId);
    const before = this.collections.student_settings.length;
    this.collections.student_settings = this.collections.student_settings.filter((s) => s.user_id !== user.userId);
    return { deleted: this.collections.student_settings.length < before };
  }

  async listPublicAds({ platform = 'web', placement = null, limit = 5 } = {}) {
    const { flags } = await this.getFeatureFlags();
    if (!flags.advertisements) return { enabled: false, ads: [] };
    const now = Date.now();
    return {
      enabled: true,
      ads: filterAdsForContext(this.collections.advertisements, { platform, placement, nowMs: now, limit }),
    };
  }

  async listAdminAds(page = 1, limit = 25) {
    const safeLimit = Math.min(100, Math.max(1, limit));
    const sorted = [...this.collections.advertisements].sort((a, b) => b.updatedAt - a.updatedAt);
    const offset = (Math.max(1, page) - 1) * safeLimit;
    return { ads: sorted.slice(offset, offset + safeLimit), total: sorted.length };
  }

  async createAd(input, adminId) {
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

    const ad = {
      id: `ad_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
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
    };
    this.collections.advertisements.push(ad);
    await this.writeAuditLog({ adminId, action: 'CREATE_ADVERTISEMENT', resourceType: 'advertisement', resourceId: ad.id });
    return { ok: true, ad };
  }

  async updateAd(id, patch, adminId) {
    const idx = this.collections.advertisements.findIndex((a) => a.id === id);
    if (idx < 0) return { ok: false, error: 'Advertisement not found.', status: 404 };
    const existing = this.collections.advertisements[idx];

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

    const updated = {
      ...existing,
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
      updatedAt: Date.now(),
    };
    this.collections.advertisements[idx] = updated;
    await this.writeAuditLog({
      adminId,
      action: patch.status && patch.status !== existing.status ? `AD_STATUS_${status.toUpperCase()}` : 'UPDATE_ADVERTISEMENT',
      resourceType: 'advertisement',
      resourceId: id,
    });
    return { ok: true, ad: updated };
  }

  async listActiveAnnouncements(platform = 'web') {
    const { flags } = await this.getFeatureFlags();
    if (!flags.admin_announcements) return { enabled: false, announcements: [] };
    const now = Date.now();
    this.collections.notifications = this.collections.notifications.filter((n) => n.expiresAt >= now - 7 * 86_400_000);
    const safePlat = platform === 'android' ? 'android' : 'web';
    return {
      enabled: true,
      announcements: this.collections.notifications
        .filter((item) => isAnnouncementActiveAt(item, now) && (item.targetPlatform === 'all' || item.targetPlatform === safePlat))
        .sort((a, b) => b.scheduledAt - a.scheduledAt),
    };
  }

  async listStudentNotificationsWithReads(opaqueId, platform = 'web') {
    const { enabled, announcements } = await this.listActiveAnnouncements(platform);
    if (!enabled || announcements.length === 0) return { enabled, notifications: [] };
    const user = this._ensureUser(opaqueId);
    const readMap = new Map();
    for (const r of this.collections.notification_reads) {
      if (r.user_id === user.userId) readMap.set(r.notification_id, r.read_at);
    }
    return {
      enabled: true,
      notifications: announcements.map((a) => {
        const readAt = readMap.get(a.id) ?? null;
        return { ...a, read: readAt !== null, readAt };
      }),
    };
  }

  async markNotificationRead(opaqueId, notificationId) {
    const user = this._ensureUser(opaqueId);
    const exists = this.collections.notification_reads.some(
      (r) => r.user_id === user.userId && r.notification_id === String(notificationId),
    );
    if (exists) return { marked: false };
    this.collections.notification_reads.push({
      user_id: user.userId,
      notification_id: String(notificationId),
      read_at: Date.now(),
    });
    return { marked: true };
  }

  async markAllNotificationsRead(opaqueId, platform = 'web') {
    const { notifications } = await this.listStudentNotificationsWithReads(opaqueId, platform);
    const unread = notifications.filter((n) => !n.read);
    if (!unread.length) return { markedCount: 0 };
    const user = this._ensureUser(opaqueId);
    const now = Date.now();
    for (const n of unread) {
      const exists = this.collections.notification_reads.some(
        (r) => r.user_id === user.userId && r.notification_id === n.id,
      );
      if (!exists) {
        this.collections.notification_reads.push({
          user_id: user.userId,
          notification_id: n.id,
          read_at: now,
        });
      }
    }
    return { markedCount: unread.length };
  }

  async listAdminNotifications(page = 1, limit = 25) {
    const safeLimit = Math.min(100, Math.max(1, limit));
    const sorted = [...this.collections.notifications].sort((a, b) => b.scheduledAt - a.scheduledAt);
    const offset = (Math.max(1, page) - 1) * safeLimit;
    return { notifications: sorted.slice(offset, offset + safeLimit), total: sorted.length };
  }

  async createAdminNotification(input, adminId) {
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

    const notification = {
      id: `ntf_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
      title,
      message,
      category,
      priority,
      targetPlatform,
      scheduledAt,
      expiresAt,
      status,
      createdAt: now,
    };
    this.collections.notifications.push(notification);
    await this.writeAuditLog({
      adminId,
      action: `NOTIFICATION_${status.toUpperCase()}`,
      resourceType: 'notification',
      resourceId: notification.id,
    });
    return { ok: true, notification };
  }

  async updateAdminNotification(id, patch, adminId) {
    const idx = this.collections.notifications.findIndex((n) => n.id === id);
    if (idx < 0) return { ok: false, error: 'Notification not found.', status: 404 };
    const existing = this.collections.notifications[idx];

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

    const updated = { ...existing, title, message, category, priority, targetPlatform, scheduledAt, expiresAt, status };
    this.collections.notifications[idx] = updated;
    await this.writeAuditLog({
      adminId,
      action: `NOTIFICATION_${status.toUpperCase()}`,
      resourceType: 'notification',
      resourceId: id,
    });
    return { ok: true, notification: updated };
  }

  async registerDevice(opaqueId, input) {
    const user = this._ensureUser(opaqueId);
    const platform = input.platform === 'android' ? 'android' : 'web';
    const appVersion = sanitizePlainText(input.appVersion || '', 40);
    const pushToken = input.pushConsent && typeof input.pushToken === 'string' ? input.pushToken.trim().slice(0, 512) : '';
    const deviceId =
      typeof input.deviceId === 'string' && /^[a-zA-Z0-9_-]{6,64}$/.test(input.deviceId.trim())
        ? input.deviceId.trim()
        : `dev_${user.userId.slice(4, 16)}_${platform}`;

    if (pushToken) {
      this.collections.devices = this.collections.devices.filter(
        (d) => !(d.platform === platform && d.push_token === pushToken && d.user_id !== user.userId),
      );
    }

    const row = {
      id: deviceId,
      user_id: user.userId,
      platform,
      app_version: appVersion,
      push_token: pushToken,
      push_consent: Boolean(input.pushConsent),
      last_active_at: Date.now(),
    };
    const idx = this.collections.devices.findIndex((d) => d.id === deviceId);
    if (idx >= 0) this.collections.devices[idx] = row;
    else this.collections.devices.push(row);

    return { registered: true, deviceId, platform, pushConsent: Boolean(input.pushConsent), hasToken: Boolean(pushToken) };
  }

  async unregisterDevice(opaqueId, deviceId) {
    const user = this._ensureUser(opaqueId);
    const targetId =
      typeof deviceId === 'string' && /^[a-zA-Z0-9_-]{6,64}$/.test(deviceId.trim())
        ? deviceId.trim()
        : `dev_${user.userId.slice(4, 16)}_android`;
    const before = this.collections.devices.length;
    this.collections.devices = this.collections.devices.filter((d) => !(d.id === targetId && d.user_id === user.userId));
    return { removed: this.collections.devices.length < before, deviceId: targetId };
  }

  async listAndroidPushTokens() {
    return Array.from(
      new Set(
        this.collections.devices
          .filter((d) => d.platform === 'android' && d.push_consent && d.push_token)
          .map((d) => d.push_token),
      ),
    );
  }

  async flushAnalyticsBatch(entries) {
    for (const e of entries) {
      const date = String(e.date || getAcademicDateParts(Date.now()).dateIso).slice(0, 10);
      const platform = e.platform === 'android' ? 'android' : 'web';
      const existing = this.collections.daily_analytics.find((r) => r.date === date && r.platform === platform);
      if (existing) {
        existing.activeUserEstimate += Math.max(0, Math.floor(e.active || 0));
        existing.advertisementImpressions += Math.max(0, Math.floor(e.impressions || 0));
        existing.advertisementClicks += Math.max(0, Math.floor(e.clicks || 0));
      } else {
        this.collections.daily_analytics.push({
          date,
          platform,
          activeUserEstimate: Math.max(0, Math.floor(e.active || 0)),
          advertisementImpressions: Math.max(0, Math.floor(e.impressions || 0)),
          advertisementClicks: Math.max(0, Math.floor(e.clicks || 0)),
        });
      }
    }
    return { updated: entries.length };
  }

  async writeAuditLog(entry) {
    this.collections.admin_audit_logs.push({
      id: `aud_${randomUUID().replace(/-/g, '').slice(0, 18)}`,
      adminId: entry.adminId,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      createdAt: Date.now(),
    });
  }

  async getAdminOverview() {
    const analytics = [...this.collections.daily_analytics].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14);
    return {
      configured: true,
      usersCount: this.collections.users.length,
      syncedSettingsCount: this.collections.student_settings.length,
      activeAdsCount: this.collections.advertisements.filter((a) => a.status === 'active').length,
      registeredPushDevicesCount: this.collections.devices.filter((d) => d.push_consent && d.push_token).length,
      analytics,
    };
  }

  async listUsersForAdmin(limit = 50, page = 1) {
    const safeLimit = Math.min(100, Math.max(1, limit));
    const offset = (Math.max(1, page) - 1) * safeLimit;
    return [...this.collections.users]
      .sort((a, b) => b.last_active_at - a.last_active_at)
      .slice(offset, offset + safeLimit)
      .map((r) => ({
        id: r.id,
        opaqueIdentifierPrefix: `${String(r.opaque_account_identifier).slice(0, 12)}…`,
        createdAt: r.created_at,
        lastActiveAt: r.last_active_at,
        accountStatus: r.account_status,
      }));
  }

  async updateUserStatus(userId, status, adminId) {
    const u = this.collections.users.find((x) => x.id === userId);
    if (!u) return { ok: false, error: 'User not found.' };
    u.account_status = status;
    await this.writeAuditLog({ adminId, action: `USER_STATUS_${status.toUpperCase()}`, resourceType: 'user', resourceId: userId });
    return { ok: true };
  }

  async listAdminAuditLogs(page = 1, limit = 50) {
    const safeLimit = Math.min(100, Math.max(1, limit));
    const sorted = [...this.collections.admin_audit_logs].sort((a, b) => b.createdAt - a.createdAt);
    const offset = (Math.max(1, page) - 1) * safeLimit;
    return { logs: sorted.slice(offset, offset + safeLimit), total: sorted.length };
  }
}

class HttpMongoBackendRepository {
  constructor(baseUrl, serviceToken) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.serviceToken = serviceToken;
  }

  async _request(path, options = {}) {
    const method = options.method || 'GET';
    const headers = {
      'X-Attendly-Service-Token': this.serviceToken,
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    };
    let res;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        cache: 'no-store',
        signal: AbortSignal.timeout(4500),
      });
    } catch {
      throw new CloudConfigUnavailableError('MongoDB backend service is temporarily unreachable.');
    }

    const payload = await res.json().catch(() => null);
    if (res.status === 503) {
      throw new CloudConfigUnavailableError(payload?.detail || 'MongoDB service unavailable.');
    }
    return { status: res.status, ok: res.ok, payload };
  }

  async health() {
    const res = await this._request('/internal/v8/health');
    return res.payload || { engine: 'mongodb', configured: true, connected: false };
  }

  async getFeatureFlags() {
    const res = await this._request('/internal/v8/feature-flags');
    if (!res.ok || !res.payload) throw new CloudConfigUnavailableError();
    return res.payload;
  }

  async updateFeatureFlag({ key, enabled, configuration, adminId }) {
    const res = await this._request(`/internal/v8/feature-flags/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: { enabled, configuration, adminId },
    });
    if (!res.ok || !res.payload) throw new Error(res.payload?.detail || 'Unable to update feature flag.');
    return res.payload;
  }

  async getStudentSettings(opaqueId) {
    const res = await this._request(`/internal/v8/users/${encodeURIComponent(opaqueId)}/preferences`);
    if (!res.ok || !res.payload) throw new Error(res.payload?.detail || 'Unable to load settings.');
    return res.payload;
  }

  async patchStudentSettings(opaqueId, payload) {
    const res = await this._request(`/internal/v8/users/${encodeURIComponent(opaqueId)}/preferences`, {
      method: 'PATCH',
      body: payload,
    });
    if (res.status === 409 && res.payload?.serverSettings) {
      return { ok: false, conflict: true, serverSettings: res.payload.serverSettings };
    }
    if (!res.ok || !res.payload) throw new Error(res.payload?.detail || 'Unable to save settings.');
    return { ok: true, settings: res.payload.settings };
  }

  async deleteStudentSettings(opaqueId) {
    const res = await this._request(`/internal/v8/users/${encodeURIComponent(opaqueId)}/preferences`, {
      method: 'DELETE',
    });
    if (!res.ok || !res.payload) throw new Error(res.payload?.detail || 'Unable to delete settings.');
    return res.payload;
  }

  async listPublicAds({ platform = 'web', placement = null, limit = 5 } = {}) {
    const qs = new URLSearchParams({ platform, limit: String(limit) });
    if (placement) qs.set('placement', placement);
    const res = await this._request(`/internal/v8/ads?${qs.toString()}`);
    if (!res.ok || !res.payload) return { enabled: true, ads: [] };
    return res.payload;
  }

  async listAdminAds(page = 1, limit = 25) {
    const res = await this._request(`/internal/v8/admin/ads?page=${page}&limit=${limit}`);
    if (!res.ok || !res.payload) throw new Error(res.payload?.detail || 'Unable to load advertisements.');
    return res.payload;
  }

  async createAd(data, adminId) {
    const res = await this._request('/internal/v8/admin/ads', {
      method: 'POST',
      body: { adminId, data },
    });
    if (!res.ok) return { ok: false, error: res.payload?.detail || 'Unable to create advertisement.' };
    return res.payload;
  }

  async updateAd(id, data, adminId) {
    const res = await this._request(`/internal/v8/admin/ads/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { adminId, data },
    });
    if (!res.ok) {
      return { ok: false, error: res.payload?.detail || 'Unable to update advertisement.', status: res.status };
    }
    return res.payload;
  }

  async listActiveAnnouncements(platform = 'web') {
    const res = await this._request(`/internal/v8/announcements?platform=${encodeURIComponent(platform)}`);
    if (!res.ok || !res.payload) return { enabled: true, announcements: [] };
    return res.payload;
  }

  async listStudentNotificationsWithReads(opaqueId, platform = 'web') {
    const res = await this._request(
      `/internal/v8/users/${encodeURIComponent(opaqueId)}/notifications?platform=${encodeURIComponent(platform)}`,
    );
    if (!res.ok || !res.payload) throw new Error(res.payload?.detail || 'Unable to load notifications.');
    return res.payload;
  }

  async markNotificationRead(opaqueId, notificationId) {
    const res = await this._request(`/internal/v8/users/${encodeURIComponent(opaqueId)}/notifications/read`, {
      method: 'POST',
      body: { notificationId },
    });
    if (!res.ok || !res.payload) throw new Error(res.payload?.detail || 'Unable to mark notification read.');
    return res.payload;
  }

  async markAllNotificationsRead(opaqueId, platform = 'web') {
    const res = await this._request(
      `/internal/v8/users/${encodeURIComponent(opaqueId)}/notifications/read-all?platform=${encodeURIComponent(platform)}`,
      { method: 'POST', body: {} },
    );
    if (!res.ok || !res.payload) throw new Error(res.payload?.detail || 'Unable to mark notifications read.');
    return res.payload;
  }

  async listAdminNotifications(page = 1, limit = 25) {
    const res = await this._request(`/internal/v8/admin/notifications?page=${page}&limit=${limit}`);
    if (!res.ok || !res.payload) throw new Error(res.payload?.detail || 'Unable to load notifications.');
    return res.payload;
  }

  async createAdminNotification(data, adminId) {
    const res = await this._request('/internal/v8/admin/notifications', {
      method: 'POST',
      body: { adminId, data },
    });
    if (!res.ok) return { ok: false, error: res.payload?.detail || 'Unable to create announcement.' };
    return res.payload;
  }

  async updateAdminNotification(id, data, adminId) {
    const res = await this._request(`/internal/v8/admin/notifications/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { adminId, data },
    });
    if (!res.ok) {
      return { ok: false, error: res.payload?.detail || 'Unable to update announcement.', status: res.status };
    }
    return res.payload;
  }

  async registerDevice(opaqueId, data) {
    const res = await this._request(`/internal/v8/users/${encodeURIComponent(opaqueId)}/devices`, {
      method: 'POST',
      body: data,
    });
    if (!res.ok || !res.payload) throw new Error(res.payload?.detail || 'Unable to register device.');
    return res.payload;
  }

  async unregisterDevice(opaqueId, deviceId) {
    const res = await this._request(
      `/internal/v8/users/${encodeURIComponent(opaqueId)}/devices/${encodeURIComponent(deviceId)}`,
      { method: 'DELETE' },
    );
    if (!res.ok || !res.payload) throw new Error(res.payload?.detail || 'Unable to remove device.');
    return res.payload;
  }

  async listAndroidPushTokens() {
    const res = await this._request('/internal/v8/devices/android-tokens');
    if (!res.ok || !res.payload) return [];
    return Array.isArray(res.payload.tokens) ? res.payload.tokens : [];
  }

  async flushAnalyticsBatch(entries) {
    const res = await this._request('/internal/v8/analytics/batch', {
      method: 'POST',
      body: { entries },
    });
    if (!res.ok || !res.payload) throw new CloudConfigUnavailableError();
    return res.payload;
  }

  async writeAuditLog(entry) {
    await this._request('/internal/v8/admin/audit-logs', { method: 'POST', body: entry });
  }

  async getAdminOverview() {
    const res = await this._request('/internal/v8/admin/overview');
    if (!res.ok || !res.payload) throw new CloudConfigUnavailableError();
    return res.payload;
  }

  async listUsersForAdmin(limit = 50, page = 1) {
    const res = await this._request(`/internal/v8/admin/users?limit=${limit}&page=${page}`);
    if (!res.ok || !res.payload) throw new Error(res.payload?.detail || 'Unable to list users.');
    return res.payload.users || [];
  }

  async updateUserStatus(userId, status, adminId) {
    const res = await this._request(`/internal/v8/admin/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: { adminId, status },
    });
    if (!res.ok) return { ok: false, error: res.payload?.detail || 'User not found.' };
    return { ok: true };
  }

  async listAdminAuditLogs(page = 1, limit = 50) {
    const res = await this._request(`/internal/v8/admin/audit-logs?page=${page}&limit=${limit}`);
    if (!res.ok || !res.payload) throw new Error(res.payload?.detail || 'Unable to list audit logs.');
    return res.payload;
  }
}

let testBindingsOverride = null;
let testRepoOverride = null;
let cachedHttpRepo = null;
let cachedHttpKey = '';

export function setCloudBindingsForTest(bindings) {
  testBindingsOverride = bindings;
}

export function setMongoRepoForTest(repo) {
  testRepoOverride = repo;
}

async function resolveCloudflareWorkerEnv() {
  try {
    const spec = 'cloudflare:workers';
    const mod = await import(/* @vite-ignore */ spec);
    return mod?.env || {};
  } catch {
    return {};
  }
}

export async function getCloudBindings() {
  if (testBindingsOverride) return testBindingsOverride;
  const cfEnv = await resolveCloudflareWorkerEnv();
  return {
    ADS_R2: cfEnv.ADS_R2,
    MONGODB_URI: cfEnv.MONGODB_URI || process.env.MONGODB_URI,
    MONGODB_DATABASE: cfEnv.MONGODB_DATABASE || process.env.MONGODB_DATABASE,
    APP_ENV: cfEnv.APP_ENV || process.env.APP_ENV,
    API_BACKEND_URL: cfEnv.API_BACKEND_URL || cfEnv.BACKEND_SERVICE_URL || process.env.API_BACKEND_URL || process.env.BACKEND_SERVICE_URL,
    BACKEND_INTERNAL_SECRET: cfEnv.BACKEND_INTERNAL_SECRET || process.env.BACKEND_INTERNAL_SECRET,
    ADMIN_ACCOUNTS_JSON: cfEnv.ADMIN_ACCOUNTS_JSON || process.env.ADMIN_ACCOUNTS_JSON,
    ADMIN_SESSION_SECRET: cfEnv.ADMIN_SESSION_SECRET || process.env.ADMIN_SESSION_SECRET,
    ERP_SESSION_SECRET: cfEnv.ERP_SESSION_SECRET || process.env.ERP_SESSION_SECRET,
    FCM_SERVICE_ACCOUNT_JSON: cfEnv.FCM_SERVICE_ACCOUNT_JSON || process.env.FCM_SERVICE_ACCOUNT_JSON,
  };
}

export async function getAdsBucket() {
  const b = await getCloudBindings();
  return b.ADS_R2 || null;
}

export async function getMongoRepository() {
  if (testRepoOverride) return testRepoOverride;
  const b = await getCloudBindings();
  const uri = String(b.MONGODB_URI || '').trim();
  if (uri) {
    try {
      const { createAtlasRepository } = await import('./mongo_atlas_repository.mjs');
      return createAtlasRepository(uri, String(b.MONGODB_DATABASE || 'klattendly').trim(), InMemoryMongoRepository, CloudConfigUnavailableError);
    } catch {
      return null; // Fail closed; never fall back to a different database when URI is configured.
    }
  }
  const url = String(b.API_BACKEND_URL || '').trim();
  const token = String(b.BACKEND_INTERNAL_SECRET || '').trim();
  if (!url || token.length < 16) return null;
  const cacheKey = `${url}|${token}`;
  if (!cachedHttpRepo || cachedHttpKey !== cacheKey) {
    cachedHttpRepo = new HttpMongoBackendRepository(url, token);
    cachedHttpKey = cacheKey;
  }
  return cachedHttpRepo;
}

