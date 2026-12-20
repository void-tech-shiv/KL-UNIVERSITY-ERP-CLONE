import type {
  AdPlacement,
  AdminNotificationCategory,
  AdminNotificationPriority,
  AdminNotificationStatus,
  AdStatus,
  CloudStudentSettings,
  FeatureFlagConfigsMap,
  FeatureFlagKey,
  FeatureFlagsMap,
  TargetPlatform,
} from '../cloud_v8_core.mjs';
import type { MongoV8RepositoryLike } from './mongodb_backend.mjs';

export declare class CloudConfigUnavailableError extends Error {
  status: number;
  code: string;
  constructor(message?: string);
}

export type AdRecord = {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  destinationUrl: string;
  placement: AdPlacement;
  platform: TargetPlatform;
  priority: number;
  startAt: number;
  endAt: number;
  status: AdStatus;
  createdAt: number;
  updatedAt: number;
};

export type AnnouncementRecord = {
  id: string;
  title: string;
  message: string;
  category: AdminNotificationCategory;
  priority: AdminNotificationPriority;
  targetPlatform: TargetPlatform;
  scheduledAt: number;
  expiresAt: number;
  status: AdminNotificationStatus;
  createdAt: number;
  read?: boolean;
  readAt?: number | null;
};

export type DailyAnalyticsRow = {
  date: string;
  platform: 'web' | 'android';
  activeUserEstimate: number;
  advertisementImpressions: number;
  advertisementClicks: number;
};

export type AuditLogRecord = {
  id: string;
  adminId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  createdAt: number;
};

export declare function resetCloudV8CachesForTest(): void;
export declare function deriveOpaqueUserId(studentId: string): Promise<string>;
export declare function getEffectiveFeatureFlags(options?: { forceRefresh?: boolean }): Promise<{
  flags: FeatureFlagsMap;
  configs: FeatureFlagConfigsMap;
  configured: boolean;
}>;
export declare function isFeatureFlagEnabled(key: FeatureFlagKey): Promise<boolean>;
export declare function updateFeatureFlag(input: {
  key: FeatureFlagKey;
  enabled: boolean;
  configuration?: Record<string, unknown>;
  adminId: string;
}): Promise<{
  flags: FeatureFlagsMap;
  configs: FeatureFlagConfigsMap;
  configured: boolean;
}>;
export declare function getStudentCloudSettings(studentId: string): Promise<{
  exists: boolean;
  settings: CloudStudentSettings;
}>;
export declare function patchStudentCloudSettings(
  studentId: string,
  payload: Record<string, unknown>,
): Promise<
  | { ok: true; settings: CloudStudentSettings }
  | { ok: false; conflict: true; serverSettings: CloudStudentSettings }
>;
export declare function deleteStudentCloudSettings(studentId: string): Promise<{ deleted: boolean }>;
export declare function listPublicAds(options?: {
  platform?: 'web' | 'android';
  placement?: AdPlacement | null;
  limit?: number;
}): Promise<{ enabled: boolean; ads: AdRecord[] }>;
export declare function listAdminAds(
  page?: number,
  limit?: number,
): Promise<{ ads: AdRecord[]; total: number }>;
export declare function createAdvertisement(
  input: Record<string, unknown>,
  adminId: string,
): Promise<{ ok: true; ad: AdRecord } | { ok: false; error: string }>;
export declare function updateAdvertisement(
  id: string,
  patch: Record<string, unknown>,
  adminId: string,
): Promise<{ ok: true; ad: AdRecord } | { ok: false; error: string; status?: number }>;
export declare function uploadAdImageToR2(
  bytes: Uint8Array,
  adminId: string,
): Promise<{ ok: true; key: string; url: string; mimeType: string } | { ok: false; error: string }>;
export declare function listActiveAnnouncements(
  platform?: 'web' | 'android',
): Promise<{ enabled: boolean; announcements: AnnouncementRecord[] }>;
export declare function listStudentNotificationsWithReads(
  studentId: string,
  platform?: 'web' | 'android',
): Promise<{ enabled: boolean; notifications: AnnouncementRecord[] }>;
export declare function markStudentNotificationRead(
  studentId: string,
  notificationId: string,
): Promise<{ marked: boolean }>;
export declare function markAllStudentNotificationsRead(
  studentId: string,
  platform?: 'web' | 'android',
): Promise<{ markedCount: number }>;
export declare function listAdminNotifications(
  page?: number,
  limit?: number,
): Promise<{ notifications: AnnouncementRecord[]; total: number }>;
export declare function createAdminNotification(
  input: Record<string, unknown>,
  adminId: string,
): Promise<{ ok: true; notification: AnnouncementRecord } | { ok: false; error: string }>;
export declare function updateAdminNotification(
  id: string,
  patch: Record<string, unknown>,
  adminId: string,
): Promise<{ ok: true; notification: AnnouncementRecord } | { ok: false; error: string; status?: number }>;
export declare function registerStudentDevice(
  studentId: string,
  input: {
    deviceId?: string;
    platform: 'android' | 'web';
    appVersion?: string;
    pushToken?: string;
    pushConsent: boolean;
  },
): Promise<{
  registered: boolean;
  deviceId: string;
  platform: 'android' | 'web';
  pushConsent: boolean;
  hasToken: boolean;
}>;
export declare function unregisterStudentDevice(
  studentId: string,
  deviceId?: string,
): Promise<{ removed: boolean; deviceId: string }>;
export declare function queueAnalyticsDelta(
  platform: 'web' | 'android',
  delta: { active?: number; impressions?: number; clicks?: number },
): void;
export declare function flushAnalyticsIfDue(force?: boolean): Promise<void>;
export declare function writeAdminAuditLog(
  entry: { adminId: string; action: string; resourceType: string; resourceId: string },
): Promise<void>;
export declare function writeAdminAuditLog(
  repo: MongoV8RepositoryLike,
  entry: { adminId: string; action: string; resourceType: string; resourceId: string },
): Promise<void>;
export declare function getAdminOverviewSnapshot(): Promise<{
  configured: boolean;
  usersCount: number;
  syncedSettingsCount: number;
  activeAdsCount: number;
  registeredPushDevicesCount: number;
  analytics: DailyAnalyticsRow[];
}>;
export declare function listUsersForAdmin(limit?: number): Promise<
  Array<{
    id: string;
    opaqueIdentifierPrefix: string;
    createdAt: number;
    lastActiveAt: number;
    accountStatus: string;
  }>
>;
export declare function updateUserStatusForAdmin(
  userId: string,
  status: 'active' | 'suspended' | 'deleted',
  adminId: string,
): Promise<{ ok: true } | { ok: false; error: string }>;
export declare function listAdminAuditLogs(
  page?: number,
  limit?: number,
): Promise<{ logs: AuditLogRecord[]; total: number }>;
