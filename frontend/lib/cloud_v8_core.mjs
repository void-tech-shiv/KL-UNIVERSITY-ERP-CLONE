import { HOSTEL_OUTPASS_ENABLED } from './feature_flags.mjs';

export const V8_VERSION = '1.2.0-beta';

export const FEATURE_FLAG_KEYS = [
  'hostel_outpass',
  'attendance_register',
  'internal_marks_beta',
  'course_handouts',
  'advertisements',
  'admin_announcements',
  'cloud_settings_sync',
  'maintenance_mode',
];

export const DEFAULT_FEATURE_FLAGS = {
  hostel_outpass: HOSTEL_OUTPASS_ENABLED,
  attendance_register: true,
  internal_marks_beta: true,
  course_handouts: true,
  advertisements: false,
  admin_announcements: true,
  cloud_settings_sync: true,
  maintenance_mode: false,
};

export const DEFAULT_FEATURE_FLAG_CONFIGS = {
  hostel_outpass: { reason: 'Temporarily disabled' },
  attendance_register: {},
  internal_marks_beta: { badge: 'BETA' },
  course_handouts: {},
  advertisements: { maxPerPlacement: 1 },
  admin_announcements: {},
  cloud_settings_sync: { debounceMs: 700 },
  maintenance_mode: {
    message:
      'Scheduled maintenance is in progress. Academic ERP features remain available.',
  },
};

export const AD_PLACEMENTS = [
  'overview_banner',
  'attendance_card',
  'web_sidebar',
  'mobile_dashboard',
  'sponsored_announcement',
];

export const TARGET_PLATFORMS = ['web', 'android', 'all'];
export const AD_STATUSES = ['draft', 'active', 'paused', 'archived'];

export const ADMIN_NOTIFICATION_CATEGORIES = [
  'app_update',
  'maintenance',
  'service_announcement',
  'feature_announcement',
  'general_information',
];

export const ADMIN_NOTIFICATION_PRIORITIES = ['low', 'normal', 'high', 'urgent'];
export const ADMIN_NOTIFICATION_STATUSES = ['draft', 'scheduled', 'published', 'cancelled'];

export const DEFAULT_CLOUD_NOTIFICATION_PREFS = {
  masterEnabled: true,
  classReminders: true,
  examReminders: true,
  attendanceAlerts: true,
  academicUpdates: true,
  feeReminders: true,
  hostelOutpass: true,
  dailyBriefing: true,
  appUpdateAlerts: true,
  adminAnnouncements: true,
  sound: true,
  vibration: true,
  lockScreenPrivacy: true,
  quietHoursEnabled: false,
  quietHoursStart: '22:30',
  quietHoursEnd: '07:00',
  classReminderMinutes: 10,
  dailyBriefingTime: '07:30',
};

export const DEFAULT_CLOUD_SETTINGS = {
  nickname: '',
  theme: 'system',
  attendanceTarget: 75,
  academicSessionMode: 'auto',
  selectedAcademicYear: '',
  selectedSemester: '',
  programmePreference: '',
  showCgpa: false,
  notificationPreferences: { ...DEFAULT_CLOUD_NOTIFICATION_PREFS },
  settingsVersion: 1,
  updatedAt: 0,
};

function normalizeClock(val, fallback) {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  const m = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return fallback;
  }
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function sanitizeCloudNotificationPrefs(input) {
  const src = input && typeof input === 'object' ? input : {};
  const intervalRaw = Number(src.classReminderMinutes);
  const classReminderMinutes = [5, 10, 15, 30].includes(intervalRaw) ? intervalRaw : 10;
  return {
    masterEnabled: src.masterEnabled !== false,
    classReminders: src.classReminders !== false,
    examReminders: src.examReminders !== false,
    attendanceAlerts: src.attendanceAlerts !== false,
    academicUpdates: src.academicUpdates !== false,
    feeReminders: src.feeReminders !== false,
    hostelOutpass: src.hostelOutpass !== false,
    dailyBriefing: src.dailyBriefing !== false,
    appUpdateAlerts: src.appUpdateAlerts !== false,
    adminAnnouncements: src.adminAnnouncements !== false,
    sound: src.sound !== false,
    vibration: src.vibration !== false,
    lockScreenPrivacy: src.lockScreenPrivacy !== false,
    quietHoursEnabled: src.quietHoursEnabled === true,
    quietHoursStart: normalizeClock(src.quietHoursStart, '22:30'),
    quietHoursEnd: normalizeClock(src.quietHoursEnd, '07:00'),
    classReminderMinutes,
    dailyBriefingTime: normalizeClock(src.dailyBriefingTime, '07:30'),
  };
}

export function sanitizeCloudSettings(input, fallback = DEFAULT_CLOUD_SETTINGS) {
  const src = input && typeof input === 'object' ? input : {};
  const base = fallback && typeof fallback === 'object' ? fallback : DEFAULT_CLOUD_SETTINGS;

  const nicknameRaw =
    typeof src.nickname === 'string'
      ? src.nickname
      : typeof base.nickname === 'string'
        ? base.nickname
        : '';
  const nickname = nicknameRaw.trim().replace(/\s+/g, ' ').slice(0, 32);

  const themeCandidate = src.theme ?? base.theme;
  const theme =
    themeCandidate === 'light' || themeCandidate === 'dark' || themeCandidate === 'system'
      ? themeCandidate
      : 'system';

  const targetNum = Number(src.attendanceTarget ?? base.attendanceTarget ?? 75);
  const attendanceTarget = Number.isFinite(targetNum)
    ? Math.min(99, Math.max(50, Math.round(targetNum)))
    : 75;

  const modeCandidate = src.academicSessionMode ?? base.academicSessionMode;
  const academicSessionMode = modeCandidate === 'manual' ? 'manual' : 'auto';

  const yearRaw = String(src.selectedAcademicYear ?? base.selectedAcademicYear ?? '').trim();
  const selectedAcademicYear = /^\d{4}-\d{4}$/.test(yearRaw) ? yearRaw : '';

  const semRaw = String(src.selectedSemester ?? base.selectedSemester ?? '').trim();
  const selectedSemester = /^(Odd Sem|Even Sem|Term3|Summer Term)$/.test(semRaw) ? semRaw : '';

  const progRaw = String(src.programmePreference ?? base.programmePreference ?? '').trim();
  const programmePreference = /^[a-zA-Z0-9_.:-]{0,64}$/.test(progRaw) ? progRaw : '';

  const showCgpa =
    typeof src.showCgpa === 'boolean' ? src.showCgpa : Boolean(base.showCgpa);

  const notificationPreferences = sanitizeCloudNotificationPrefs(
    src.notificationPreferences && typeof src.notificationPreferences === 'object'
      ? { ...(base.notificationPreferences || {}), ...src.notificationPreferences }
      : base.notificationPreferences,
  );

  const verRaw = Number(src.settingsVersion ?? base.settingsVersion ?? 1);
  const settingsVersion =
    Number.isSafeInteger(verRaw) && verRaw >= 1 ? verRaw : 1;

  const updatedRaw = Number(src.updatedAt ?? base.updatedAt ?? 0);
  const updatedAt = Number.isFinite(updatedRaw) && updatedRaw >= 0 ? Math.floor(updatedRaw) : 0;

  return {
    nickname,
    theme,
    attendanceTarget,
    academicSessionMode,
    selectedAcademicYear,
    selectedSemester,
    programmePreference,
    showCgpa,
    notificationPreferences,
    settingsVersion,
    updatedAt,
  };
}

export function isPrivateOrLocalHostname(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === '::1' ||
    h.startsWith('fe80:') ||
    h.startsWith('fc') ||
    h.startsWith('fd')
  ) {
    return true;
  }
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

export function validateAdDestinationUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return { ok: false, error: 'Destination URL is required.' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) {
    return { ok: false, error: 'Destination URL must be between 1 and 512 characters.' };
  }
  if (/[\s<>'"`\\]/.test(trimmed)) {
    return { ok: false, error: 'Destination URL contains disallowed characters.' };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid destination URL format.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS destination URLs are permitted.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Credentials inside destination URLs are not allowed.' };
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    return { ok: false, error: 'Private or local network destination hosts are not allowed.' };
  }
  return { ok: true, url: parsed.toString() };
}

export function validateAdImageUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return { ok: true, url: '' };
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: true, url: '' };
  if (trimmed.length > 512 || /[\s<>'"`\\]/.test(trimmed)) {
    return { ok: false, error: 'Invalid image URL.' };
  }
  if (trimmed.startsWith('/api/ads/media/')) {
    if (!/^\/api\/ads\/media\/[a-zA-Z0-9._-]{3,120}$/.test(trimmed)) {
      return { ok: false, error: 'Invalid hosted R2 media path.' };
    }
    return { ok: true, url: trimmed };
  }
  const ext = validateAdDestinationUrl(trimmed);
  if (!ext.ok) return { ok: false, error: 'Ad image URL must be HTTPS or an uploaded R2 asset.' };
  return { ok: true, url: ext.url };
}

export function containsDisallowedMarkup(text) {
  return /<\s*\/?\s*(script|iframe|object|embed|svg|style|link|meta|base|form|img)\b|javascript\s*:|on\w+\s*=/i.test(
    String(text || ''),
  );
}

export function sanitizePlainText(input, maxLength = 240) {
  const cleaned = String(input || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, maxLength);
}

export function validateAdImageBytes(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 12) {
    return { ok: false, error: 'Uploaded image file is empty or unreadable.' };
  }
  if (bytes.byteLength > 2 * 1024 * 1024) {
    return { ok: false, error: 'Ad image exceeds the 2 MB size limit.' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { ok: true, mimeType: 'image/png', ext: 'png' };
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ok: true, mimeType: 'image/jpeg', ext: 'jpg' };
  }
  // WEBP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { ok: true, mimeType: 'image/webp', ext: 'webp' };
  }
  return { ok: false, error: 'Only PNG, JPEG, and WEBP image uploads are supported.' };
}

export function isAdActiveAt(ad, nowMs = Date.now()) {
  if (!ad || ad.status !== 'active') return false;
  const start = Number(ad.startAt ?? ad.start_at ?? 0);
  const end = Number(ad.endAt ?? ad.end_at ?? 0);
  return Number.isFinite(start) && Number.isFinite(end) && start <= nowMs && nowMs < end;
}

export function filterAdsForContext(
  ads,
  { platform = 'web', placement = null, nowMs = Date.now(), limit = 5 } = {},
) {
  const safePlatform = platform === 'android' ? 'android' : 'web';
  return (Array.isArray(ads) ? ads : [])
    .filter((ad) => {
      if (!isAdActiveAt(ad, nowMs)) return false;
      const adPlatform = ad.platform || 'all';
      if (adPlatform !== 'all' && adPlatform !== safePlatform) return false;
      if (placement && ad.placement !== placement) return false;
      return true;
    })
    .sort((a, b) => Number(b.priority || 0) - Number(a.priority || 0) || Number(b.updatedAt || b.updated_at || 0) - Number(a.updatedAt || a.updated_at || 0))
    .slice(0, Math.max(1, limit));
}

export function isAnnouncementActiveAt(item, nowMs = Date.now()) {
  if (!item) return false;
  if (item.status !== 'published' && item.status !== 'scheduled') return false;
  const scheduled = Number(item.scheduledAt ?? item.scheduled_at ?? 0);
  const expires = Number(item.expiresAt ?? item.expires_at ?? 0);
  if (!Number.isFinite(scheduled) || !Number.isFinite(expires)) return false;
  return scheduled <= nowMs && nowMs < expires;
}

export function resolveVersionConflict(existingVersion, baseVersion, force = false) {
  const currentVer = Number.isSafeInteger(existingVersion) && existingVersion >= 1 ? existingVersion : 1;
  if (force || baseVersion === undefined || baseVersion === null) {
    return { conflict: false, nextVersion: currentVer + 1 };
  }
  const clientBase = Number(baseVersion);
  if (!Number.isSafeInteger(clientBase) || clientBase < currentVer) {
    return { conflict: true, serverVersion: currentVer };
  }
  return { conflict: false, nextVersion: currentVer + 1 };
}

export function sanitizeFeatureFlagMap(rows) {
  const flags = { ...DEFAULT_FEATURE_FLAGS };
  const configs = structuredClone(DEFAULT_FEATURE_FLAG_CONFIGS);
  for (const row of Array.isArray(rows) ? rows : []) {
    const key = String(row?.feature_key || row?.key || '');
    if (!FEATURE_FLAG_KEYS.includes(key)) continue;
    flags[key] = Boolean(Number(row.enabled) === 1 || row.enabled === true);
    if (typeof row.configuration === 'string' && row.configuration.trim()) {
      try {
        const parsed = JSON.parse(row.configuration);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          configs[key] = parsed;
        }
      } catch {
        /* Ignore malformed JSON config */
      }
    } else if (row.configuration && typeof row.configuration === 'object') {
      configs[key] = row.configuration;
    }
  }
  return { flags, configs };
}
