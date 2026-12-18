'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Course } from '../calculator';
import type { MainWorkspaceTabId } from './mobile_navigation';
import {
  buildClassReminderTriggers,
  buildDailyBriefingNotification,
  buildExamReminderTriggers,
  DEFAULT_NOTIFICATION_PREFS,
  detectAcademicSyncChanges,
  evaluateAttendanceThresholdAlerts,
  hashAccountScope,
  isCategoryEnabled,
  isWithinQuietHours,
  MAX_STORED_NOTIFICATIONS,
  mergeNotifications,
  NOTIFICATION_CATEGORIES,
  parseReleaseVersionCode,
  resolveLockScreenPayload,
  sanitizeNotificationPrefs,
  type AppNotificationItem,
  type NotificationPreferences,
} from '../notifications';
import { useVisibleMinuteClock } from './use_visible_clock';

const PREFS_KEY_PREFIX = 'attendly:notif:prefs:v1:';
const ITEMS_KEY_PREFIX = 'attendly:notif:items:v1:';
const META_KEY_PREFIX = 'attendly:notif:meta:v1:';

export const BUNDLED_APK_VERSION_CODE = 9;
export const BUNDLED_APK_VERSION_NAME = '0.7.1';
export const APPROVED_RELEASES_API =
  'https://api.github.com/repos/void-tech-shiv/ERP/releases?per_page=3';
export const APPROVED_RELEASES_PAGE =
  'https://github.com/void-tech-shiv/ERP/releases';

export type NativeNotificationCapabilities = {
  isAndroidApk: boolean;
  sdkInt: number;
  granted: boolean;
  batteryOptimized: boolean;
  canScheduleExactAlarms: boolean;
  versionCode: number;
  versionName: string;
};

export type AppUpdateInfo = {
  checked: boolean;
  checking: boolean;
  currentVersionCode: number;
  currentVersionName: string;
  availableVersionCode: number | null;
  availableVersionName: string | null;
  releaseNotes: string;
  downloadUrl: string;
  updateAvailable: boolean;
  error: string;
};

type AccountMeta = {
  attSnapshot?: Record<string, { pct: number | null; band: string; conducted: number }>;
  baselines?: Record<string, unknown>;
};

type NativeHostBridge = {
  getNotificationCapabilitiesJson?: () => string;
  requestNotificationPermission?: () => void;
  showNativeNotification?: (payloadJson: string) => void;
  syncScheduledReminders?: (payloadJson: string) => void;
  cancelAllNotifications?: () => void;
  openAppNotificationSettings?: () => void;
};

function getNativeHost(): NativeHostBridge | null {
  if (typeof window === 'undefined') return null;
  const raw = (window as unknown as { __attendlyNativeHost?: NativeHostBridge }).__attendlyNativeHost;
  return raw && typeof raw === 'object' ? raw : null;
}

export { hashAccountScope };

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Storage quota or private mode may disable writes safely. */
  }
}

export function clearAccountNotificationState(studentId: string): void {
  const nativeHost = getNativeHost();
  try {
    nativeHost?.cancelAllNotifications?.();
  } catch {
    /* Ignore bridge errors during teardown. */
  }
  if (typeof window === 'undefined') return;
  try {
    const scope = hashAccountScope(studentId);
    window.localStorage.removeItem(ITEMS_KEY_PREFIX + scope);
    window.localStorage.removeItem(META_KEY_PREFIX + scope);
  } catch {
    /* Ignore disabled storage. */
  }
}

export function useSmartNotifications({
  studentId,
  greetingName,
  target = 75,
  courses,
  courseNames,
  timetable,
  timetableLoadedAtMs = 0,
  seating,
  onNavigate,
}: {
  studentId: string;
  greetingName: string;
  target: number;
  courses: readonly Course[];
  courseNames: ReadonlyMap<string, string>;
  timetable: {
    days: string[];
    classes: Array<{
      day: string;
      period: number;
      raw: string;
      courseCode: string | null;
      component: 'L' | 'T' | 'P' | 'S' | null;
      section: string | null;
      room: string | null;
      startTime?: string;
      endTime?: string;
      cancelled?: boolean;
    }>;
    periodsInferred: boolean;
  } | null;
  timetableLoadedAtMs?: number;
  seating: ReadonlyArray<Record<string, unknown>> | null;
  onNavigate: (tab: MainWorkspaceTabId) => void;
}) {
  const scope = useMemo(() => hashAccountScope(studentId), [studentId]);
  const clock = useVisibleMinuteClock(`${studentId}:notif`);
  const nowMs = clock ? clock.getTime() : Date.now();

  const [prefs, setPrefs] = useState<NotificationPreferences>(() =>
    sanitizeNotificationPrefs(safeReadJson(PREFS_KEY_PREFIX + scope, DEFAULT_NOTIFICATION_PREFS)),
  );
  const [notifications, setNotifications] = useState<AppNotificationItem[]>(() => {
    const saved = safeReadJson<AppNotificationItem[]>(ITEMS_KEY_PREFIX + scope, []);
    return Array.isArray(saved) ? saved.slice(0, MAX_STORED_NOTIFICATIONS) : [];
  });
  const [meta, setMeta] = useState<AccountMeta>(() =>
    safeReadJson<AccountMeta>(META_KEY_PREFIX + scope, {}),
  );

  const [nativeCaps, setNativeCaps] = useState<NativeNotificationCapabilities | null>(null);
  const [webPermission, setWebPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return window.Notification.permission;
  });

  const [appUpdate, setAppUpdate] = useState<AppUpdateInfo>({
    checked: false,
    checking: false,
    currentVersionCode: BUNDLED_APK_VERSION_CODE,
    currentVersionName: BUNDLED_APK_VERSION_NAME,
    availableVersionCode: null,
    availableVersionName: null,
    releaseNotes: '',
    downloadUrl: APPROVED_RELEASES_PAGE,
    updateAvailable: false,
    error: '',
  });

  // Reload per-account state cleanly on account switch
  useEffect(() => {
    setPrefs(sanitizeNotificationPrefs(safeReadJson(PREFS_KEY_PREFIX + scope, DEFAULT_NOTIFICATION_PREFS)));
    const saved = safeReadJson<AppNotificationItem[]>(ITEMS_KEY_PREFIX + scope, []);
    setNotifications(Array.isArray(saved) ? saved.slice(0, MAX_STORED_NOTIFICATIONS) : []);
    setMeta(safeReadJson<AccountMeta>(META_KEY_PREFIX + scope, {}));
  }, [scope]);

  // Keep local storage synchronized for this authenticated account only
  useEffect(() => {
    safeWriteJson(PREFS_KEY_PREFIX + scope, prefs);
  }, [scope, prefs]);

  useEffect(() => {
    safeWriteJson(ITEMS_KEY_PREFIX + scope, notifications.slice(0, MAX_STORED_NOTIFICATIONS));
  }, [scope, notifications]);

  useEffect(() => {
    safeWriteJson(META_KEY_PREFIX + scope, meta);
  }, [scope, meta]);

  // Read native APK capabilities & register notification deep link handler
  const refreshCapabilities = useCallback(() => {
    const host = getNativeHost();
    if (host?.getNotificationCapabilitiesJson) {
      try {
        const parsed = JSON.parse(host.getNotificationCapabilitiesJson()) as NativeNotificationCapabilities;
        if (parsed && parsed.isAndroidApk) {
          setNativeCaps(parsed);
          setAppUpdate((prev) => ({
            ...prev,
            currentVersionCode: parsed.versionCode || prev.currentVersionCode,
            currentVersionName: parsed.versionName || prev.currentVersionName,
          }));
          return;
        }
      } catch {
        /* Fallback to web capabilities if JSON parse fails. */
      }
    }
    setNativeCaps(null);
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setWebPermission(window.Notification.permission);
    }
  }, []);

  useEffect(() => {
    refreshCapabilities();
    const onNativePerm = (evt: Event) => {
      const detail = (evt as CustomEvent<{ granted?: boolean }>).detail;
      setNativeCaps((prev) => (prev ? { ...prev, granted: Boolean(detail?.granted) } : prev));
      refreshCapabilities();
    };
    window.addEventListener('attendly:native-permission', onNativePerm);
    (
      window as unknown as { __attendlyOpenNotificationTarget?: (view: string) => void }
    ).__attendlyOpenNotificationTarget = (targetView: string) => {
      if (targetView) onNavigate(targetView as MainWorkspaceTabId);
    };
    return () => {
      window.removeEventListener('attendly:native-permission', onNativePerm);
      delete (
        window as unknown as { __attendlyOpenNotificationTarget?: (view: string) => void }
      ).__attendlyOpenNotificationTarget;
    };
  }, [refreshCapabilities, onNavigate]);

  const deliverSystemBanner = useCallback(
    (item: AppNotificationItem) => {
      if (!prefs.masterEnabled || !isCategoryEnabled(prefs, item.category)) return;
      if (isWithinQuietHours(prefs)) return;
      const safe = resolveLockScreenPayload(item, prefs.lockScreenPrivacy);

      const host = getNativeHost();
      if (host?.showNativeNotification && nativeCaps?.granted) {
        try {
          host.showNativeNotification(
            JSON.stringify({
              id: item.id,
              category: item.category,
              title: item.title,
              body: item.body,
              publicTitle: safe.title,
              publicBody: safe.body,
              targetView: item.targetView || 'overview',
              lockScreenPrivacy: prefs.lockScreenPrivacy,
              sound: prefs.sound,
              vibration: prefs.vibration,
            }),
          );
        } catch {
          /* Native bridge failure never disrupts UI. */
        }
        return;
      }

      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        window.Notification.permission === 'granted'
      ) {
        try {
          const n = new window.Notification(safe.title, {
            body: safe.body,
            tag: item.id,
            silent: !prefs.sound,
          });
          n.onclick = () => {
            try {
              window.focus();
            } catch {
              /* Ignore focus restrictions. */
            }
            if (item.targetView) onNavigate(item.targetView);
            n.close();
          };
        } catch {
          /* Safari/WebView Notification constructor may be unavailable. */
        }
      }
    },
    [prefs, nativeCaps, onNavigate],
  );

  const enqueueNotifications = useCallback(
    (incoming: AppNotificationItem[]) => {
      if (!incoming.length) return;
      const filtered = incoming.filter((item) => isCategoryEnabled(prefs, item.category));
      if (!filtered.length) return;
      let addedItems: AppNotificationItem[] = [];
      setNotifications((prev) => {
        const res = mergeNotifications(prev, filtered, MAX_STORED_NOTIFICATIONS);
        addedItems = res.newlyAdded;
        return res.merged;
      });
      for (const item of addedItems) {
        deliverSystemBanner(item);
      }
    },
    [prefs, deliverSystemBanner],
  );

  // Sync baselines + attendance threshold alerts cleanly whenever authorized attendance updates
  const lastCoursesRef = useRef<readonly Course[]>([]);
  useEffect(() => {
    if (!courses.length || courses === lastCoursesRef.current) return;
    lastCoursesRef.current = courses;
    const { notifications: attAlerts, nextSnapshot } = evaluateAttendanceThresholdAlerts({
      courses,
      target,
      previousSnapshot: meta.attSnapshot || null,
      nowMs,
    });
    setMeta((prev) => ({ ...prev, attSnapshot: nextSnapshot }));
    if (attAlerts.length) {
      enqueueNotifications(attAlerts);
    }
  }, [courses, target, meta.attSnapshot, nowMs, enqueueNotifications]);

  // Evaluate Class Reminders, Exam Reminders, Daily Briefing & Android AlarmManager schedule
  const lastScheduleSignatureRef = useRef('');
  useEffect(() => {
    if (!prefs.masterEnabled) {
      if (lastScheduleSignatureRef.current !== 'disabled') {
        lastScheduleSignatureRef.current = 'disabled';
        getNativeHost()?.cancelAllNotifications?.();
      }
      return;
    }

    const sessions = (timetable?.classes || []).map((c) => ({
      day: c.day,
      startPeriod: c.period,
      endPeriod: c.period,
      courseCode: c.courseCode,
      component: c.component,
      room: c.room,
      raw: c.raw,
      startTime: c.startTime,
      endTime: c.endTime,
      cancelled: c.cancelled,
    }));

    const dueItems: AppNotificationItem[] = [];
    const scheduledItems: AppNotificationItem[] = [];

    if (prefs.classReminders && sessions.length > 0) {
      const clsRes = buildClassReminderTriggers({
        sessions,
        courseNames,
        periodsInferred: Boolean(timetable?.periodsInferred),
        reminderMinutes: prefs.classReminderMinutes,
        nowMs,
      });
      dueItems.push(...clsRes.fireNow);
      scheduledItems.push(...clsRes.upcomingSchedule);
    }

    if (prefs.examReminders && seating && seating.length > 0) {
      const exRes = buildExamReminderTriggers({ seating, courseNames, nowMs });
      dueItems.push(...exRes.fireNow);
      scheduledItems.push(...exRes.upcomingSchedule);
    }

    if (prefs.dailyBriefing && timetable !== null) {
      const br = buildDailyBriefingNotification({
        greetingName,
        dailyClasses: sessions,
        courseNames,
        seating: seating || [],
        courses,
        target,
        briefingTime: prefs.dailyBriefingTime,
        lastSyncedAtMs: timetableLoadedAtMs,
        periodsInferred: Boolean(timetable?.periodsInferred),
        nowMs,
      });
      if (br.dueNow) dueItems.push(br.dueNow);
      if (br.scheduled) scheduledItems.push(br.scheduled);
    }

    if (dueItems.length) {
      enqueueNotifications(dueItems);
    }

    // Push updated alarm schedule to native Android AlarmManager only when the schedule changes
    const host = getNativeHost();
    if (host?.syncScheduledReminders) {
      const payload = {
        ownerHash: scope,
        reminders: scheduledItems.map((r) => {
          const safe = resolveLockScreenPayload(r, prefs.lockScreenPrivacy);
          return {
            id: r.id,
            category: r.category,
            title: r.title,
            body: r.body,
            publicTitle: safe.title,
            publicBody: safe.body,
            targetView: r.targetView || 'overview',
            triggerAtMs: r.triggerAtMs,
            lockScreenPrivacy: prefs.lockScreenPrivacy,
            sound: prefs.sound,
            vibration: prefs.vibration,
          };
        }),
      };
      const sig = JSON.stringify(payload);
      if (sig !== lastScheduleSignatureRef.current) {
        lastScheduleSignatureRef.current = sig;
        try {
          host.syncScheduledReminders(sig);
        } catch {
          /* Ignore schedule sync bridge failure. */
        }
      }
    }
  }, [
    prefs,
    timetable,
    seating,
    courses,
    courseNames,
    greetingName,
    target,
    timetableLoadedAtMs,
    nowMs,
    scope,
    enqueueNotifications,
  ]);

  const recordSyncSnapshot = useCallback(
    (domain: 'cgpa' | 'seating' | 'timetable' | 'internals' | 'fees', payloadSummary: Record<string, unknown>) => {
      const { notifications: diffAlerts, nextBaselines } = detectAcademicSyncChanges({
        domain,
        payloadSummary,
        previousBaselines: meta.baselines || {},
        nowMs: Date.now(),
      });
      setMeta((prev) => ({ ...prev, baselines: nextBaselines }));
      if (diffAlerts.length) {
        enqueueNotifications(diffAlerts);
      }
    },
    [meta.baselines, enqueueNotifications],
  );

  const checkAppUpdate = useCallback(async () => {
    setAppUpdate((prev) => ({ ...prev, checking: true, error: '' }));
    try {
      const res = await fetch(APPROVED_RELEASES_API, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!res.ok) throw new Error(`Release check returned HTTP ${res.status}`);
      const list = (await res.json()) as Array<{
        tag_name?: string;
        name?: string;
        body?: string;
        html_url?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      }>;
      const latest = Array.isArray(list) ? list[0] : null;
      if (!latest?.tag_name) throw new Error('No published APK release metadata found.');
      const availCode = parseReleaseVersionCode(latest.tag_name);
      const currCode = nativeCaps?.versionCode || BUNDLED_APK_VERSION_CODE;
      const apkAsset = latest.assets?.find((a) => String(a.name || '').endsWith('.apk'));
      const dlUrl = apkAsset?.browser_download_url || latest.html_url || APPROVED_RELEASES_PAGE;
      const availName = latest.name || latest.tag_name;
      const notes = String(latest.body || '').trim().slice(0, 400);
      const isNewer = availCode > currCode;

      setAppUpdate({
        checked: true,
        checking: false,
        currentVersionCode: currCode,
        currentVersionName: nativeCaps?.versionName || BUNDLED_APK_VERSION_NAME,
        availableVersionCode: availCode,
        availableVersionName: availName,
        releaseNotes: notes,
        downloadUrl: dlUrl,
        updateAvailable: isNewer,
        error: '',
      });

      if (isNewer && prefs.appUpdateAlerts) {
        enqueueNotifications([
          {
            id: `app:update:${availCode}`,
            category: NOTIFICATION_CATEGORIES.APP_UPDATES,
            title: 'Android App Update Available',
            body: `${availName} is available (installed build ${currCode}). Tap to review & download.`,
            publicTitle: 'App Update Available',
            publicBody: 'A newer KLAttendly Android release is available.',
            createdAtMs: Date.now(),
            read: false,
            targetView: 'settings',
            releaseUrl: dlUrl,
          },
        ]);
      }
    } catch (e) {
      setAppUpdate((prev) => ({
        ...prev,
        checked: true,
        checking: false,
        error: e instanceof Error ? e.message : 'Unable to check GitHub releases right now.',
      }));
    }
  }, [nativeCaps, prefs.appUpdateAlerts, enqueueNotifications]);

  // Passive once-per-session check for APK users only when alerts enabled
  const updateCheckedRef = useRef(false);
  useEffect(() => {
    if (nativeCaps?.isAndroidApk && prefs.masterEnabled && prefs.appUpdateAlerts && !updateCheckedRef.current) {
      updateCheckedRef.current = true;
      void checkAppUpdate();
    }
  }, [nativeCaps, prefs.masterEnabled, prefs.appUpdateAlerts, checkAppUpdate]);

  const requestPermission = useCallback(async () => {
    const host = getNativeHost();
    if (host?.requestNotificationPermission) {
      host.requestNotificationPermission();
      return;
    }
    if (typeof window !== 'undefined' && 'Notification' in window) {
      try {
        const perm = await window.Notification.requestPermission();
        setWebPermission(perm);
      } catch {
        /* Ignore browser permission errors. */
      }
    }
  }, []);

  const openNativeNotificationSettings = useCallback(() => {
    getNativeHost()?.openAppNotificationSettings?.();
  }, []);

  const sendTestNotification = useCallback(() => {
    const testItem: AppNotificationItem = {
      id: `test:${Date.now()}`,
      category: NOTIFICATION_CATEGORIES.ACADEMIC_UPDATES,
      title: 'Test Academic Reminder',
      body: 'KLAttendly notifications are active. Sensitive grades, amounts, and IDs stay hidden on lock screens when privacy mode is on.',
      publicTitle: 'KLAttendly Test Notification',
      publicBody: 'Lock-screen privacy is enabled — sensitive values are hidden.',
      createdAtMs: Date.now(),
      read: false,
      targetView: 'settings',
    };
    setNotifications((prev) => mergeNotifications(prev, [testItem], MAX_STORED_NOTIFICATIONS).merged);
    deliverSystemBanner(testItem);
  }, [deliverSystemBanner]);

  const updatePrefs = useCallback((updater: (prev: NotificationPreferences) => NotificationPreferences) => {
    setPrefs((prev) => sanitizeNotificationPrefs(updater(prev)));
  }, []);

  const markAsRead = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  const markAllAsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const deleteNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const clearHistory = useCallback(() => {
    setNotifications([]);
  }, []);

  const unreadCount = useMemo(
    () => notifications.reduce((acc, n) => acc + (n.read ? 0 : 1), 0),
    [notifications],
  );

  return {
    prefs,
    updatePrefs,
    notifications,
    unreadCount,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    clearHistory,
    nativeCaps,
    webPermission,
    requestPermission,
    openNativeNotificationSettings,
    sendTestNotification,
    recordSyncSnapshot,
    appUpdate,
    checkAppUpdate,
  };
}
