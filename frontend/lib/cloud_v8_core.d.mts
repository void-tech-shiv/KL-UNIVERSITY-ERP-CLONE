export type FeatureFlagKey =
  | 'hostel_outpass'
  | 'attendance_register'
  | 'internal_marks_beta'
  | 'course_handouts'
  | 'advertisements'
  | 'admin_announcements'
  | 'cloud_settings_sync'
  | 'maintenance_mode';

export type FeatureFlagsMap = Record<FeatureFlagKey, boolean>;
export type FeatureFlagConfigsMap = Record<FeatureFlagKey, Record<string, unknown>>;

export type AdPlacement =
  | 'overview_banner'
  | 'attendance_card'
  | 'web_sidebar'
  | 'mobile_dashboard'
  | 'sponsored_announcement';

export type TargetPlatform = 'web' | 'android' | 'all';
export type AdStatus = 'draft' | 'active' | 'paused' | 'archived';

export type AdminNotificationCategory =
  | 'app_update'
  | 'maintenance'
  | 'service_announcement'
  | 'feature_announcement'
  | 'general_information';

export type AdminNotificationPriority = 'low' | 'normal' | 'high' | 'urgent';
export type AdminNotificationStatus = 'draft' | 'scheduled' | 'published' | 'cancelled';

export type CloudNotificationPreferences = {
  masterEnabled: boolean;
  classReminders: boolean;
  examReminders: boolean;
  attendanceAlerts: boolean;
  academicUpdates: boolean;
  feeReminders: boolean;
  hostelOutpass: boolean;
  dailyBriefing: boolean;
  appUpdateAlerts: boolean;
  adminAnnouncements: boolean;
  sound: boolean;
  vibration: boolean;
  lockScreenPrivacy: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  classReminderMinutes: 5 | 10 | 15 | 30;
  dailyBriefingTime: string;
};

export type CloudStudentSettings = {
  nickname: string;
  theme: 'system' | 'light' | 'dark';
  attendanceTarget: number;
  academicSessionMode: 'auto' | 'manual';
  selectedAcademicYear: string;
  selectedSemester: string;
  programmePreference: string;
  showCgpa: boolean;
  notificationPreferences: CloudNotificationPreferences;
  settingsVersion: number;
  updatedAt: number;
};

export declare const V8_VERSION: string;
export declare const FEATURE_FLAG_KEYS: readonly FeatureFlagKey[];
export declare const DEFAULT_FEATURE_FLAGS: FeatureFlagsMap;
export declare const DEFAULT_FEATURE_FLAG_CONFIGS: FeatureFlagConfigsMap;
export declare const AD_PLACEMENTS: readonly AdPlacement[];
export declare const TARGET_PLATFORMS: readonly TargetPlatform[];
export declare const AD_STATUSES: readonly AdStatus[];
export declare const ADMIN_NOTIFICATION_CATEGORIES: readonly AdminNotificationCategory[];
export declare const ADMIN_NOTIFICATION_PRIORITIES: readonly AdminNotificationPriority[];
export declare const ADMIN_NOTIFICATION_STATUSES: readonly AdminNotificationStatus[];
export declare const DEFAULT_CLOUD_NOTIFICATION_PREFS: CloudNotificationPreferences;
export declare const DEFAULT_CLOUD_SETTINGS: CloudStudentSettings;

export declare function sanitizeCloudNotificationPrefs(input: unknown): CloudNotificationPreferences;
export declare function sanitizeCloudSettings(
  input: unknown,
  fallback?: Partial<CloudStudentSettings>,
): CloudStudentSettings;
export declare function isPrivateOrLocalHostname(hostname: string): boolean;
export declare function validateAdDestinationUrl(
  rawUrl: unknown,
): { ok: true; url: string } | { ok: false; error: string };
export declare function validateAdImageUrl(
  rawUrl: unknown,
): { ok: true; url: string } | { ok: false; error: string };
export declare function containsDisallowedMarkup(text: unknown): boolean;
export declare function sanitizePlainText(input: unknown, maxLength?: number): string;
export declare function validateAdImageBytes(
  bytes: Uint8Array,
): { ok: true; mimeType: string; ext: string } | { ok: false; error: string };
export declare function isAdActiveAt(ad: Record<string, unknown>, nowMs?: number): boolean;
export declare function filterAdsForContext<T extends Record<string, unknown>>(
  ads: readonly T[],
  options?: { platform?: 'web' | 'android'; placement?: AdPlacement | null; nowMs?: number; limit?: number },
): T[];
export declare function isAnnouncementActiveAt(item: Record<string, unknown>, nowMs?: number): boolean;
export declare function resolveVersionConflict(
  existingVersion: number,
  baseVersion?: number | null,
  force?: boolean,
): { conflict: false; nextVersion: number } | { conflict: true; serverVersion: number };
export declare function sanitizeFeatureFlagMap(rows: readonly Record<string, unknown>[]): {
  flags: FeatureFlagsMap;
  configs: FeatureFlagConfigsMap;
};
