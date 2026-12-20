import type {
  AdPlacement,
  CloudStudentSettings,
  FeatureFlagConfigsMap,
  FeatureFlagKey,
  FeatureFlagsMap,
} from '../cloud_v8_core.mjs';

export interface R2ObjectBodyLike {
  body: ReadableStream<Uint8Array> | Uint8Array;
  httpMetadata?: { contentType?: string };
  size?: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2BucketLike {
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBodyLike | null>;
  delete(key: string): Promise<void>;
}

export interface CloudEnvBindings {
  ADS_R2?: R2BucketLike;
  MONGODB_URI?: string;
  MONGODB_DATABASE?: string;
  APP_ENV?: string;
  API_BACKEND_URL?: string;
  BACKEND_INTERNAL_SECRET?: string;
  ADMIN_ACCOUNTS_JSON?: string;
  ADMIN_SESSION_SECRET?: string;
  ERP_SESSION_SECRET?: string;
  FCM_SERVICE_ACCOUNT_JSON?: string;
}

export interface MongoV8RepositoryLike {
  health(): Promise<Record<string, unknown>>;
  getFeatureFlags(): Promise<{ flags: FeatureFlagsMap; configs: FeatureFlagConfigsMap; configured: boolean }>;
  updateFeatureFlag(input: {
    key: FeatureFlagKey;
    enabled: boolean;
    configuration?: Record<string, unknown>;
    adminId: string;
  }): Promise<{ flags: FeatureFlagsMap; configs: FeatureFlagConfigsMap; configured: boolean }>;
  getStudentSettings(opaqueId: string): Promise<{ exists: boolean; settings: CloudStudentSettings }>;
  patchStudentSettings(
    opaqueId: string,
    payload: Record<string, unknown>,
  ): Promise<{ ok: true; settings: CloudStudentSettings } | { ok: false; conflict: true; serverSettings: CloudStudentSettings }>;
  deleteStudentSettings(opaqueId: string): Promise<{ deleted: boolean }>;
  listPublicAds(options?: {
    platform?: 'web' | 'android';
    placement?: AdPlacement | null;
    limit?: number;
  }): Promise<{ enabled: boolean; ads: Array<Record<string, unknown>> }>;
  listAdminAds(page?: number, limit?: number): Promise<{ ads: Array<Record<string, unknown>>; total: number }>;
  createAd(input: Record<string, unknown>, adminId: string): Promise<Record<string, unknown>>;
  updateAd(id: string, patch: Record<string, unknown>, adminId: string): Promise<Record<string, unknown>>;
  listActiveAnnouncements(platform?: 'web' | 'android'): Promise<{ enabled: boolean; announcements: Array<Record<string, unknown>> }>;
  listStudentNotificationsWithReads(
    opaqueId: string,
    platform?: 'web' | 'android',
  ): Promise<{ enabled: boolean; notifications: Array<Record<string, unknown>> }>;
  markNotificationRead(opaqueId: string, notificationId: string): Promise<{ marked: boolean }>;
  markAllNotificationsRead(opaqueId: string, platform?: 'web' | 'android'): Promise<{ markedCount: number }>;
  listAdminNotifications(page?: number, limit?: number): Promise<{ notifications: Array<Record<string, unknown>>; total: number }>;
  createAdminNotification(input: Record<string, unknown>, adminId: string): Promise<Record<string, unknown>>;
  updateAdminNotification(id: string, patch: Record<string, unknown>, adminId: string): Promise<Record<string, unknown>>;
  registerDevice(opaqueId: string, input: Record<string, unknown>): Promise<Record<string, unknown>>;
  unregisterDevice(opaqueId: string, deviceId?: string): Promise<Record<string, unknown>>;
  listAndroidPushTokens(): Promise<string[]>;
  flushAnalyticsBatch(entries: Array<Record<string, unknown>>): Promise<{ updated: number }>;
  writeAuditLog(entry: { adminId: string; action: string; resourceType: string; resourceId: string }): Promise<void>;
  getAdminOverview(): Promise<Record<string, unknown>>;
  listUsersForAdmin(limit?: number, page?: number): Promise<Array<Record<string, unknown>>>;
  updateUserStatus(userId: string, status: 'active' | 'suspended' | 'deleted', adminId: string): Promise<{ ok: true } | { ok: false; error: string }>;
  listAdminAuditLogs(page?: number, limit?: number): Promise<{ logs: Array<Record<string, unknown>>; total: number }>;
}

export declare class CloudConfigUnavailableError extends Error {
  status: number;
  code: string;
  constructor(message?: string);
}

export declare class InMemoryR2Bucket implements R2BucketLike {
  readonly objects: Map<string, { bytes: Uint8Array; contentType: string }>;
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBodyLike | null>;
  delete(key: string): Promise<void>;
}

export declare class InMemoryMongoRepository implements MongoV8RepositoryLike {
  readonly collections: Record<string, Array<Record<string, unknown>>>;
  constructor(seedDefaultFlags?: boolean);
  health(): Promise<Record<string, unknown>>;
  getFeatureFlags(): Promise<{ flags: FeatureFlagsMap; configs: FeatureFlagConfigsMap; configured: boolean }>;
  updateFeatureFlag(input: {
    key: FeatureFlagKey;
    enabled: boolean;
    configuration?: Record<string, unknown>;
    adminId: string;
  }): Promise<{ flags: FeatureFlagsMap; configs: FeatureFlagConfigsMap; configured: boolean }>;
  getStudentSettings(opaqueId: string): Promise<{ exists: boolean; settings: CloudStudentSettings }>;
  patchStudentSettings(
    opaqueId: string,
    payload: Record<string, unknown>,
  ): Promise<{ ok: true; settings: CloudStudentSettings } | { ok: false; conflict: true; serverSettings: CloudStudentSettings }>;
  deleteStudentSettings(opaqueId: string): Promise<{ deleted: boolean }>;
  listPublicAds(options?: {
    platform?: 'web' | 'android';
    placement?: AdPlacement | null;
    limit?: number;
  }): Promise<{ enabled: boolean; ads: Array<Record<string, unknown>> }>;
  listAdminAds(page?: number, limit?: number): Promise<{ ads: Array<Record<string, unknown>>; total: number }>;
  createAd(input: Record<string, unknown>, adminId: string): Promise<Record<string, unknown>>;
  updateAd(id: string, patch: Record<string, unknown>, adminId: string): Promise<Record<string, unknown>>;
  listActiveAnnouncements(platform?: 'web' | 'android'): Promise<{ enabled: boolean; announcements: Array<Record<string, unknown>> }>;
  listStudentNotificationsWithReads(
    opaqueId: string,
    platform?: 'web' | 'android',
  ): Promise<{ enabled: boolean; notifications: Array<Record<string, unknown>> }>;
  markNotificationRead(opaqueId: string, notificationId: string): Promise<{ marked: boolean }>;
  markAllNotificationsRead(opaqueId: string, platform?: 'web' | 'android'): Promise<{ markedCount: number }>;
  listAdminNotifications(page?: number, limit?: number): Promise<{ notifications: Array<Record<string, unknown>>; total: number }>;
  createAdminNotification(input: Record<string, unknown>, adminId: string): Promise<Record<string, unknown>>;
  updateAdminNotification(id: string, patch: Record<string, unknown>, adminId: string): Promise<Record<string, unknown>>;
  registerDevice(opaqueId: string, input: Record<string, unknown>): Promise<Record<string, unknown>>;
  unregisterDevice(opaqueId: string, deviceId?: string): Promise<Record<string, unknown>>;
  listAndroidPushTokens(): Promise<string[]>;
  flushAnalyticsBatch(entries: Array<Record<string, unknown>>): Promise<{ updated: number }>;
  writeAuditLog(entry: { adminId: string; action: string; resourceType: string; resourceId: string }): Promise<void>;
  getAdminOverview(): Promise<Record<string, unknown>>;
  listUsersForAdmin(limit?: number, page?: number): Promise<Array<Record<string, unknown>>>;
  updateUserStatus(userId: string, status: 'active' | 'suspended' | 'deleted', adminId: string): Promise<{ ok: true } | { ok: false; error: string }>;
  listAdminAuditLogs(page?: number, limit?: number): Promise<{ logs: Array<Record<string, unknown>>; total: number }>;
}

export declare function setCloudBindingsForTest(bindings: CloudEnvBindings | null): void;
export declare function setMongoRepoForTest(repo: MongoV8RepositoryLike | null): void;
export declare function getCloudBindings(): Promise<CloudEnvBindings>;
export declare function getAdsBucket(): Promise<R2BucketLike | null>;
export declare function getMongoRepository(): Promise<MongoV8RepositoryLike | null>;

