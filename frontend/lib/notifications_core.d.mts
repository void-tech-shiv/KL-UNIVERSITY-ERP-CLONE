import type { Course } from './calculator';
import type { MainWorkspaceTabId } from './client/mobile_navigation';

export type NotificationCategory =
  | 'class_reminders'
  | 'exam_alerts'
  | 'attendance_alerts'
  | 'academic_updates'
  | 'fee_reminders'
  | 'hostel_outpass'
  | 'app_updates'
  | 'admin_announcement';

export type NotificationPreferences = {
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
  classReminderMinutes: number;
  dailyBriefingTime: string;
};

export type AppNotificationItem = {
  id: string;
  category: NotificationCategory;
  title: string;
  body: string;
  publicTitle?: string;
  publicBody?: string;
  createdAtMs: number;
  read: boolean;
  targetView?: MainWorkspaceTabId;
  subTab?: string;
  triggerAtMs?: number;
  releaseUrl?: string;
  sourceType?: 'erp' | 'admin';
  announcementCategory?: string;
};

export type ScheduledReminderItem = AppNotificationItem & {
  triggerAtMs: number;
};

export declare const NOTIFICATION_CATEGORIES: {
  CLASS_REMINDERS: 'class_reminders';
  EXAM_ALERTS: 'exam_alerts';
  ATTENDANCE_ALERTS: 'attendance_alerts';
  ACADEMIC_UPDATES: 'academic_updates';
  FEE_REMINDERS: 'fee_reminders';
  HOSTEL_OUTPASS: 'hostel_outpass';
  APP_UPDATES: 'app_updates';
  ADMIN_ANNOUNCEMENT: 'admin_announcement';
};

export declare const ANDROID_CHANNEL_CONFIG: ReadonlyArray<{
  id: NotificationCategory;
  name: string;
  description: string;
  importance: 'high' | 'default' | 'low';
}>;

export declare const CLASS_REMINDER_INTERVALS: readonly number[];
export declare const MAX_STORED_NOTIFICATIONS: number;
export declare const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences;

export declare function sanitizeNotificationPrefs(input: unknown): NotificationPreferences;
export declare function isCategoryEnabled(
  prefs: NotificationPreferences,
  category: NotificationCategory,
): boolean;
export declare function isWithinQuietHours(prefs: NotificationPreferences, nowMs?: number): boolean;
export declare function resolveLockScreenPayload(
  item: Pick<AppNotificationItem, 'category' | 'title' | 'body' | 'publicTitle' | 'publicBody'>,
  lockScreenPrivacy?: boolean,
): { title: string; body: string };

export declare function buildClassReminderTriggers(input: {
  sessions: readonly Record<string, unknown>[];
  courseNames?: ReadonlyMap<string, string> | null;
  periodsInferred?: boolean;
  reminderMinutes?: number;
  nowMs?: number;
  holidays?: readonly string[] | ReadonlySet<string> | null;
  cancelledKeys?: readonly string[] | ReadonlySet<string> | null;
}): {
  fireNow: AppNotificationItem[];
  upcomingSchedule: ScheduledReminderItem[];
};

export declare function buildExamReminderTriggers(input: {
  seating: readonly Record<string, unknown>[];
  courseNames?: ReadonlyMap<string, string> | null;
  nowMs?: number;
}): {
  fireNow: AppNotificationItem[];
  upcomingSchedule: ScheduledReminderItem[];
};

export declare function evaluateAttendanceThresholdAlerts(input: {
  courses: readonly Course[];
  target?: number;
  previousSnapshot?: Record<string, { pct: number | null; band: string; conducted: number }> | null;
  nowMs?: number;
}): {
  notifications: AppNotificationItem[];
  nextSnapshot: Record<string, { pct: number | null; band: string; conducted: number }>;
};

export declare function buildDailyBriefingNotification(input: {
  greetingName?: string;
  dailyClasses?: readonly Record<string, unknown>[];
  courseNames?: ReadonlyMap<string, string> | null;
  seating?: readonly Record<string, unknown>[];
  courses?: readonly Course[];
  target?: number;
  briefingTime?: string;
  lastSyncedAtMs?: number;
  periodsInferred?: boolean;
  nowMs?: number;
}): {
  dueNow: ScheduledReminderItem | null;
  scheduled: ScheduledReminderItem | null;
};

export declare function detectAcademicSyncChanges(input: {
  domain: 'cgpa' | 'seating' | 'timetable' | 'internals' | 'fees';
  payloadSummary: Record<string, unknown>;
  previousBaselines?: Record<string, unknown>;
  nowMs?: number;
}): {
  notifications: AppNotificationItem[];
  nextBaselines: Record<string, unknown>;
};

export declare function mergeNotifications(
  existing?: readonly AppNotificationItem[],
  incoming?: readonly Omit<AppNotificationItem, 'read'>[],
  maxItems?: number,
): { merged: AppNotificationItem[]; newlyAdded: AppNotificationItem[] };

export declare function groupNotificationsByDay(
  items?: readonly AppNotificationItem[],
  nowMs?: number,
): {
  Today: AppNotificationItem[];
  Yesterday: AppNotificationItem[];
  Earlier: AppNotificationItem[];
};

export declare function formatRelativeNotificationTime(
  createdAtMs: number,
  nowMs?: number,
): string;

export declare function parseReleaseVersionCode(tagName: string): number;
export declare function evaluateAppUpdateManifest(input: {
  manifest: Record<string, unknown> | null;
  installedVersionCode?: number | null;
  installedVersionName?: string | null;
}): {
  state: 'no_release' | 'latest' | 'available';
  statusText: string;
  installedVersionCode: number | null;
  installedVersionName: string | null;
  availableVersionCode: number | null;
  availableVersionName: string | null;
  releaseDate: string | null;
  releaseNotes: string;
  downloadUrl: string | null;
  sha256: string | null;
  signingIdentity: string;
  updateAvailable: boolean;
};
export declare function hashAccountScope(studentId: string): string;
export declare function evaluateOutpassAlerts(input: {
  requests?: readonly Record<string, unknown>[];
  previousSnapshot?: Record<string, { approvalStatus: string; cancellationStatus: string }> | null;
  nowMs?: number;
}): {
  notifications: AppNotificationItem[];
  scheduled: ScheduledReminderItem[];
  nextSnapshot: Record<string, { approvalStatus: string; cancellationStatus: string }>;
};
