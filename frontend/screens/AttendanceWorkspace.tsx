'use client';

import dynamic from 'next/dynamic';
import { CACHE_FRESHNESS_MS, CACHE_RETENTION_MS } from '../lib/client/cache_policy';
import {
  dashboardJsonFetch,
  registerReauthHandler,
  resetReauthCooldown,
  type ReauthResult,
} from '../lib/client/sessionExpiry';
import {
  clearErpMemoryCache,
  fetchWithErpCache,
  formatSyncedAgo,
  pruneErpMemoryCache,
  setErpMemoryCacheOwner,
} from '../lib/client/erp_memory_cache';
import { getLatestModuleSyncAt } from '../lib/client/offline_vault';
import { QuickVerificationModal } from '../components/QuickVerificationModal';
import { triggerLightHaptic } from '../lib/client/performance_mode';
import { useDebouncedValue } from '../lib/client/use_debounced_value';
import { buildCourseNames } from '../lib/course_catalog';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen, CalendarDays, ChartNoAxesCombined, Clock3, Download,
  GraduationCap, LayoutDashboard, RefreshCw, Search, Settings2, ShieldCheck, Target, UserRound, Wallet,
} from 'lucide-react';
import { fmt, PARTS, projection, totals, type Course, type Part } from '../lib/calculator';
import { readERP, writeERP } from '../lib/client/erp_cache';
import { OutpassEnabledContext } from '../lib/client/outpass_context';
import {
  DEFAULT_FEATURE_FLAGS,
  sanitizeCloudNotificationPrefs,
  type FeatureFlagsMap,
} from '../lib/cloud_v8_core.mjs';
import {
  deleteCloudPreferences,
  fetchCloudPreferences,
  fetchPublicFeatureFlags,
  fetchPublicWebAds,
  registerWebDeviceSession,
  saveCloudPreferences,
  type PublicAdItem,
} from '../lib/client/cloud_sync';
import { SponsoredAdSlot } from '../components/SponsoredAdSlot';
import { normalizeProfileFieldValue } from '../lib/profile_helpers';
import { fetchPaymentsHistory, PaymentsApiError } from '../lib/client/payments_api';
import { fetchProfileOverview, ProfileApiError } from '../lib/client/profile_api';
import {
  ALL_MAIN_WORKSPACE_TABS,
  WORKSPACE_NAV_GROUPS,
  WORKSPACE_NAV_ITEMS,
  createInitialNavHistory,
  popNavHistory,
  pushNavHistory,
  resolveAdjacentSwipeTarget,
  type NavHistoryEntry,
  type ProfileSubTabId,
} from '../lib/client/mobile_navigation';
import { useHorizontalSwipeNavigation } from '../lib/client/use_swipe_navigation';
import type { PaymentsResponse } from '../lib/payments_types';
import type { ProfileResponse } from '../lib/profile_types';
import type { OutpassSubView } from '../lib/outpass_types';
import { AppSidebarFooter, AppSidebarHeader } from '../components/AppSidebar';
import { AttendanceRegisterModal } from '../components/AttendanceRegisterModal';
import {
  clearAttendanceRegisterClientCache,
  fetchAttendanceRegisterDetail,
  type AttendanceRegisterDetail,
} from '../lib/client/attendance_register_api';
import { EmptyState } from '../components/EmptyState';
import type { ExamSeatItem } from '../components/ExamCard';
import { FeatureErrorBoundary } from '../components/FeatureErrorBoundary';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { retryDynamicImport } from '../lib/client/dynamic_retry';
import { MobileBottomNavigation } from '../components/MobileBottomNavigation';
import { clearDecodedAvatarCache } from '../components/profile/ProfileAvatar';
import { StatCard } from '../components/StatCard';
import { attendanceTone, SubjectProgressCard } from '../components/SubjectProgressCard';
import { useTheme } from '../components/ThemeProvider';
import { TopNavbar, type WorkspaceTab } from '../components/TopNavbar';
import {
  clearAccountNotificationState,
  useSmartNotifications,
} from '../lib/client/use_notifications';
import OverviewScreen, { type OverviewTimetableCache } from './OverviewScreen';

const CGPAScreen = dynamic(() => retryDynamicImport(() => import('./CGPAScreen')), {
  loading: () => <LoadingSkeleton rows={4} label="Loading CGPA analytics" />,
});
const BunkPlannerScreen = dynamic(() => retryDynamicImport(() => import('./BunkPlannerScreen')), {
  loading: () => <LoadingSkeleton rows={4} label="Loading smart bunk planner" />,
});
const InternalMarksScreen = dynamic(() => retryDynamicImport(() => import('./InternalMarksScreen')), {
  loading: () => <LoadingSkeleton rows={4} label="Loading internal marks" />,
});
const HandoutsScreen = dynamic(() => retryDynamicImport(() => import('./HandoutsScreen')), {
  loading: () => <LoadingSkeleton rows={4} label="Loading course handouts" />,
});
const ExamSeatingScreen = dynamic(() => retryDynamicImport(() => import('./ExamSeatingScreen')), {
  loading: () => <LoadingSkeleton rows={4} label="Loading exam seating" />,
});
const FeePaymentsScreen = dynamic(
  () => retryDynamicImport(() => import('./FeePaymentsScreen')),
  {
    loading: () => <LoadingSkeleton rows={4} label="Loading fee payments" />,
  },
);
const OutpassScreen = dynamic(
  () => retryDynamicImport(() => import('./OutpassScreen')),
  {
    loading: () => <LoadingSkeleton rows={4} label="Loading hostel outpass" />,
  },
);
const ProfileScreen = dynamic(() => retryDynamicImport(() => import('./ProfileScreen')), {
  loading: () => <LoadingSkeleton rows={4} label="Loading student profile" />,
});
const TimetableScreen = dynamic(() => retryDynamicImport(() => import('./TimetableScreen')), {
  loading: () => <LoadingSkeleton rows={4} label="Loading timetable" />,
});
const SettingsScreen = dynamic(() => retryDynamicImport(() => import('./SettingsScreen')), {
  loading: () => <LoadingSkeleton rows={4} label="Loading settings" />,
});
import {
  DEFAULT_STUDENT_PREFERENCES, readStudentPreferences, writeStudentPreferences,
  sanitizeStudentPreferences, type StudentPreferences,
} from '../lib/client/student_preferences';

type Terms = { years: string[]; semesters: string[] };
type AttendanceResult = {
  source: 'erp';
  student: { id: string };
  academicYear: string;
  semester: string;
  courses: Course[];
};
type DisplayData = {
  academicYear: string;
  semester: string;
  courses: Course[];
  savedAt: string;
  cached: boolean;
};
type Loading = 'idle' | 'terms' | 'attendance';
type SubjectFilter = 'all' | 'below' | 'safe';
type SubjectSort = 'lowest' | 'highest' | 'name';

const TARGET_STORAGE_PREFIX = 'attendly:target:v1:';

function readTarget(studentId: string): number {
  if (!studentId) return 75;
  try {
    const raw = window.localStorage.getItem(TARGET_STORAGE_PREFIX + studentId);
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 50 && parsed <= 95) return parsed;
  } catch {
    /* Storage may be unavailable. */
  }
  return 75;
}

function writeTarget(studentId: string, value: number) {
  if (!studentId) return;
  const clamped = Math.min(95, Math.max(50, Math.round(value)));
  try {
    window.localStorage.setItem(TARGET_STORAGE_PREFIX + studentId, String(clamped));
  } catch {
    /* Storage may be unavailable. */
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  return dashboardJsonFetch<T>(path, init, 'Could not connect to ERP.');
}

function isCount(x: unknown): x is { attended: number; conducted: number } {
  if (!x || typeof x !== 'object') return false;
  const c = x as { attended?: unknown; conducted?: unknown };
  return (
    typeof c.attended === 'number' &&
    typeof c.conducted === 'number' &&
    Number.isSafeInteger(c.attended) &&
    Number.isSafeInteger(c.conducted) &&
    c.attended >= 0 &&
    c.conducted >= c.attended
  );
}

function validateAttendance(
  raw: AttendanceResult,
  id: string,
  year: string,
  sem: string,
): Course[] {
  if (
    !raw ||
    raw.source !== 'erp' ||
    raw.student?.id !== id ||
    raw.academicYear !== year ||
    raw.semester !== sem ||
    !Array.isArray(raw.courses) ||
    raw.courses.length > 100
  ) {
    throw new Error('ERP returned unexpected attendance data.');
  }
  const codes = new Set<string>();
  for (const course of raw.courses) {
    if (
      !course ||
      typeof course.code !== 'string' ||
      !course.code ||
      typeof course.name !== 'string' ||
      !course.name ||
      codes.has(course.code) ||
      !course.components ||
      typeof course.components !== 'object' ||
      !PARTS.some((part) => isCount(course.components[part]))
    ) {
      throw new Error('ERP returned an invalid course record.');
    }
    for (const p of PARTS)
      if (course.components[p] && !isCount(course.components[p]))
        throw new Error('ERP returned invalid LTPS counts.');
    codes.add(course.code);
  }
  return raw.courses;
}

function greetingForHour(hour: number): string {
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

const ROUTE_PATH_TO_OUTPASS: Record<string, OutpassSubView> = {
  '/outpass': 'dashboard',
  '/outpass/apply-hours': 'apply-hours',
  '/outpass/apply-days': 'apply-days',
  '/outpass/history': 'history',
  '/outpass/details': 'details',
};

function resolveInitialWorkspaceRoute(
  fallbackView: WorkspaceTab,
  fallbackSubView: OutpassSubView,
): { view: WorkspaceTab; subView: OutpassSubView } {
  if (typeof window !== 'undefined') {
    const cleanPath = window.location.pathname.replace(/\/+$/, '') || '/';
    const matched = ROUTE_PATH_TO_OUTPASS[cleanPath];
    if (matched) {
      return { view: 'outpass', subView: matched };
    }
  }
  return { view: fallbackView, subView: fallbackSubView };
}

export default function AttendanceWorkspace({
  studentId,
  csrfToken,
  initialConnectivity = 'online',
  hasSavedPassword = false,
  onSessionRecovered,
  onSwitchAccount,
  onLogout,
  loggingOut,
  logoutError,
  initialView = 'overview',
  initialOutpassSubView = 'dashboard',
}: {
  studentId: string;
  csrfToken: string;
  initialConnectivity?: 'online' | 'offline' | 'reauth';
  hasSavedPassword?: boolean;
  onSessionRecovered?: (next: { studentId: string; csrfToken: string }) => void;
  onSwitchAccount?: () => void;
  onLogout: () => void;
  loggingOut: boolean;
  logoutError?: string;
  initialView?: WorkspaceTab;
  initialOutpassSubView?: OutpassSubView;
}) {
  const [connectivityMode, setConnectivityMode] = useState<'online' | 'offline' | 'reauth'>(
    initialConnectivity,
  );
  const [reauthOpen, setReauthOpen] = useState(initialConnectivity === 'reauth');
  const [latestSyncAt, setLatestSyncAt] = useState<number | null>(null);
  const reauthWaitersRef = useRef<Array<(result: ReauthResult) => void>>([]);
  const connectivityRef = useRef(connectivityMode);
  connectivityRef.current = connectivityMode;
  const [showAppDownload, setShowAppDownload] = useState(false);
  useEffect(() => {
    setShowAppDownload(
      !/AttendlyAndroid|\bwv\b/i.test(navigator.userAgent) && !('__attendlyMobileDrawer' in window),
    );
  }, []);

  const { mode, setMode, perfMode } = useTheme();
  const maxKeepAliveViews = perfMode === 'battery' ? 3 : perfMode === 'high' ? 6 : 5;

  const [flagsReady, setFlagsReady] = useState(false);
  const [cloudFlags, setCloudFlags] = useState<FeatureFlagsMap>(() => ({ ...DEFAULT_FEATURE_FLAGS }));
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [publicAds, setPublicAds] = useState<PublicAdItem[]>([]);
  const [cloudVersion, setCloudVersion] = useState(1);
  const [cloudSyncStatus, setCloudSyncStatus] = useState('Local only');
  const [cloudConflictMessage, setCloudConflictMessage] = useState('');
  const [cloudNotifOverride, setCloudNotifOverride] = useState<Record<string, unknown> | null>(null);
  const cloudVersionRef = useRef(1);
  const cloudReadyRef = useRef(false);
  const cloudDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [view, setView] = useState<WorkspaceTab>('overview');
  const [outpassRouteSubView, setOutpassRouteSubView] = useState<OutpassSubView>('dashboard');
  const [internalMarksNonce, setInternalMarksNonce] = useState(0);
  const [overviewRefreshNonce, setOverviewRefreshNonce] = useState(0);
  const [handoutsNonce, setHandoutsNonce] = useState(0);
  const [outpassNonce, setOutpassNonce] = useState(0);
  const [profileSubTab, setProfileSubTab] = useState<ProfileSubTabId>('overview');
  const [keptViewsOrder, setKeptViewsOrder] = useState<WorkspaceTab[]>(() => ['overview']);
  const visitedViews = useMemo(() => new Set(keptViewsOrder), [keptViewsOrder]);
  const historyStackRef = useRef<NavHistoryEntry[]>(createInitialNavHistory());
  const preservedSubTabsRef = useRef<Partial<Record<WorkspaceTab, ProfileSubTabId>>>({ profile: 'overview' });
  const scrollPositionsRef = useRef<Record<string, number>>({});
  const workspaceRef = useRef<HTMLElement | null>(null);
  const swipeStageRef = useRef<HTMLDivElement | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return typeof window !== 'undefined' &&
        window.localStorage.getItem('klattendly.sidebar.collapsed.v1') === '1';
    } catch {
      return false;
    }
  });
  const [terms, setTerms] = useState<Terms | null>(null);
  const [year, setYear] = useState('');
  const [semester, setSemester] = useState('');
  const [loading, setLoading] = useState<Loading>(initialConnectivity === 'online' ? 'terms' : 'idle');
  const [error, setError] = useState('');
  const [display, setDisplay] = useState<DisplayData | null>(null);
  const [overviewTimetable, setOverviewTimetable] = useState<
    (OverviewTimetableCache & {studentId:string}) | null
  >(null);
  const [seatingSnapshot, setSeatingSnapshot] = useState<
    { studentId: string; records: ExamSeatItem[] } | null
  >(null);
  const [target, setTarget] = useState(75);
  const [plannerPart, setPlannerPart] = useState<Part>('L');
  const [subjectSearch, setSubjectSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState<SubjectFilter>('all');
  const [subjectSort, setSubjectSort] = useState<SubjectSort>('lowest');
  const [preferences, setPreferences] = useState<StudentPreferences>(DEFAULT_STUDENT_PREFERENCES);
  const [preferencesForStudent, setPreferencesForStudent] = useState('');
  const [profileData, setProfileData] = useState<ProfileResponse | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [profileErrorCode, setProfileErrorCode] = useState('');
  const [profileNonce, setProfileNonce] = useState(0);

  const [paymentsData, setPaymentsData] = useState<PaymentsResponse | null>(null);
  const [paymentsOwnerId, setPaymentsOwnerId] = useState('');
  const [paymentsTab, setPaymentsTab] = useState<'history' | 'structure'>('history');
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [paymentsError, setPaymentsError] = useState('');
  const [paymentsErrorCode, setPaymentsErrorCode] = useState('');
  const [paymentsNonce, setPaymentsNonce] = useState(0);
  const paymentsLoadedKeyRef = useRef('');

  const [registerModal, setRegisterModal] = useState<{
    open: boolean;
    academicYear: string;
    semester: string;
    courseCode: string;
    courseName: string;
    component: Part;
    section: string;
    registerToken?: string;
    loading: boolean;
    refreshing: boolean;
    error: string;
    data: AttendanceRegisterDetail | null;
  } | null>(null);
  const registerAbortRef = useRef<AbortController | null>(null);

  const activePreferences =
    preferencesForStudent === studentId ? preferences : DEFAULT_STUDENT_PREFERENCES;
  const preferredYearRef = useRef(activePreferences.currentYear);
  preferredYearRef.current = activePreferences.currentYear;

  useEffect(() => {
    setErpMemoryCacheOwner(studentId);
    clearDecodedAvatarCache();
    const resolved = resolveInitialWorkspaceRoute(initialView, initialOutpassSubView);
    setView(resolved.view);
    setOutpassRouteSubView(resolved.subView);
    setProfileSubTab('overview');
    if (resolved.view === 'overview') {
      setKeptViewsOrder(['overview']);
      historyStackRef.current = createInitialNavHistory();
    } else {
      setKeptViewsOrder(['overview', resolved.view]);
      historyStackRef.current = [{ view: 'overview' }, { view: resolved.view }];
    }
    preservedSubTabsRef.current = { profile: 'overview' };
    scrollPositionsRef.current = {};
    let restored: StudentPreferences = DEFAULT_STUDENT_PREFERENCES;
    try {
      restored=readStudentPreferences(window.localStorage,studentId);
    } catch {
      /* Defaults work even when local storage is unavailable. */
    }
    setPreferences(restored);
    setPreferencesForStudent(studentId);
    setYear(restored.currentYear);
    setSemester(restored.currentSemester);
    setTarget(readTarget(studentId));
    setInternalMarksNonce(0);
    setOutpassNonce(0);
    setProfileData(null);
    setProfileError('');
    setProfileErrorCode('');
    setProfileNonce(0);
    paymentsLoadedKeyRef.current = '';
    setPaymentsTab('history');
    setPaymentsData(null);
    setPaymentsOwnerId('');
    setPaymentsLoading(false);
    setPaymentsError('');
    setPaymentsErrorCode('');
    setPaymentsNonce(0);
    return () => {
      clearErpMemoryCache();
      clearDecodedAvatarCache();
      clearAttendanceRegisterClientCache();
      registerAbortRef.current?.abort();
    };
  }, [studentId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onTrimMemory = () => {
      pruneErpMemoryCache(8);
      setKeptViewsOrder((prev) => (prev.includes(view) ? [view] : [view]));
    };
    window.addEventListener('attendly:trim-memory', onTrimMemory);
    return () => window.removeEventListener('attendly:trim-memory', onTrimMemory);
  }, [view]);

  useEffect(() => {
    setKeptViewsOrder((prev) => {
      if (prev.length <= maxKeepAliveViews) return prev;
      const keep = prev.filter((item) => item === view || item === 'overview');
      for (let i = prev.length - 1; i >= 0 && keep.length < maxKeepAliveViews; i -= 1) {
        if (!keep.includes(prev[i])) keep.push(prev[i]);
      }
      return keep;
    });
  }, [maxKeepAliveViews, view]);

  useEffect(() => {
    if (!studentId || connectivityMode !== 'online') return;
    const controller = new AbortController();
    setProfileLoading(true);
    setProfileError('');
    setProfileErrorCode('');
    void fetchProfileOverview(controller.signal, profileNonce > 0)
      .then((res) => {
        if (!controller.signal.aborted) setProfileData(res);
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setProfileError(
            e instanceof Error ? e.message : 'Unable to load personal information.',
          );
          setProfileErrorCode(
            e instanceof ProfileApiError ? e.code || String(e.status) : '',
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setProfileLoading(false);
      });
    return () => controller.abort();
  }, [studentId, profileNonce, connectivityMode]);

  const refreshProfile = useCallback(() => {
    setProfileNonce((n) => n + 1);
  }, []);

  const refreshPayments = useCallback(() => {
    paymentsLoadedKeyRef.current = '';
    setPaymentsNonce((n) => n + 1);
  }, []);

  const readCurrentScrollOffset = useCallback((): number => {
    const el = workspaceRef.current;
    if (el && el.scrollHeight > el.clientHeight + 2) {
      return el.scrollTop;
    }
    return typeof window !== 'undefined' ? window.scrollY || 0 : 0;
  }, []);

  const restoreScrollOffset = useCallback((top: number) => {
    if (typeof window === 'undefined') return;
    requestAnimationFrame(() => {
      const el = workspaceRef.current;
      if (el && el.scrollHeight > el.clientHeight + 2) {
        el.scrollTop = top;
      } else {
        window.scrollTo(0, top);
      }
    });
  }, []);

  const applyViewTransition = useCallback(
    (nextView: WorkspaceTab, nextSubTab?: ProfileSubTabId) => {
      const currentKey = view === 'profile' ? `profile:${profileSubTab}` : view;
      scrollPositionsRef.current[currentKey] = readCurrentScrollOffset();

      const resolvedSub =
        nextView === 'profile'
          ? nextSubTab || preservedSubTabsRef.current.profile || 'overview'
          : undefined;
      if (resolvedSub) {
        preservedSubTabsRef.current.profile = resolvedSub;
        setProfileSubTab(resolvedSub);
      }

      setKeptViewsOrder((prev) => {
        const filtered = prev.filter((item) => item !== nextView);
        const nextOrder = [...filtered, nextView];
        if (nextOrder.length <= maxKeepAliveViews) return nextOrder;
        // Evict the oldest inactive non-Overview screen to keep memory bounded cleanly.
        const evictIndex = nextOrder.findIndex((item) => item !== 'overview' && item !== nextView);
        if (evictIndex >= 0) {
          nextOrder.splice(evictIndex, 1);
        } else {
          nextOrder.shift();
        }
        return nextOrder;
      });
      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      setView(nextView);

      const nextKey = nextView === 'profile' ? `profile:${resolvedSub || 'overview'}` : nextView;
      restoreScrollOffset(scrollPositionsRef.current[nextKey] ?? 0);

      (window as unknown as { __attendlyNativeHost?: { resetExitTimer?: () => void } })
        .__attendlyNativeHost?.resetExitTimer?.();
    },
    [view, profileSubTab, maxKeepAliveViews, readCurrentScrollOffset, restoreScrollOffset],
  );

  const outpassEnabled = cloudFlags.hostel_outpass === true;
  useEffect(() => {
    if (!flagsReady || outpassEnabled || view !== 'outpass') return;
    if (window.location.pathname.startsWith('/outpass')) window.history.replaceState(null, '', '/');
    historyStackRef.current = createInitialNavHistory();
    applyViewTransition('overview');
  }, [flagsReady, view, outpassEnabled, applyViewTransition]);

  const hiddenWorkspaceTabs = useMemo<WorkspaceTab[]>(() => {
    const hidden: WorkspaceTab[] = [];
    if (!outpassEnabled) hidden.push('outpass');
    if (!cloudFlags.course_handouts) hidden.push('handouts');
    if (!cloudFlags.internal_marks_beta) hidden.push('internals');
    return hidden;
  }, [outpassEnabled, cloudFlags.course_handouts, cloudFlags.internal_marks_beta]);

  const enabledWorkspaceTabs = useMemo(
    () => ALL_MAIN_WORKSPACE_TABS.filter((id) => !hiddenWorkspaceTabs.includes(id)),
    [hiddenWorkspaceTabs],
  );

  const navigateTo = useCallback(
    (nextView: WorkspaceTab, nextSubTab?: ProfileSubTabId) => {
      const resolvedView: WorkspaceTab =
        hiddenWorkspaceTabs.includes(nextView) ? 'overview' : nextView;
      const targetSub =
        resolvedView === 'profile'
          ? nextSubTab || preservedSubTabsRef.current.profile || 'overview'
          : undefined;
      historyStackRef.current = pushNavHistory(historyStackRef.current, {
        view: resolvedView,
        ...(targetSub ? { subTab: targetSub } : {}),
      });
      if (resolvedView !== view || (targetSub && targetSub !== profileSubTab)) {
        triggerLightHaptic(perfMode);
      }
      applyViewTransition(resolvedView, targetSub);
    },
    [applyViewTransition, hiddenWorkspaceTabs, view, profileSubTab, perfMode],
  );

  const handleAdjacentSwipe = useCallback(
    (direction: 'next' | 'prev'): boolean => {
      const target = resolveAdjacentSwipeTarget({
        currentView: view,
        currentSubTab: profileSubTab,
        direction,
        enabledTabs: enabledWorkspaceTabs,
        preservedSubTabs: preservedSubTabsRef.current,
      });
      if (!target) return false;
      navigateTo(target.view, target.subTab);
      return true;
    },
    [view, profileSubTab, enabledWorkspaceTabs, navigateTo],
  );

  const canSwipeDirection = useCallback(
    (direction: 'next' | 'prev'): boolean =>
      Boolean(
        resolveAdjacentSwipeTarget({
          currentView: view,
          currentSubTab: profileSubTab,
          direction,
          enabledTabs: enabledWorkspaceTabs,
          preservedSubTabs: preservedSubTabsRef.current,
        }),
      ),
    [view, profileSubTab],
  );

  useHorizontalSwipeNavigation({
    stageRef: swipeStageRef,
    listenRef: workspaceRef,
    enabled: Boolean(studentId),
    perfMode,
    canNavigateDirection: canSwipeDirection,
    onNavigateDirection: handleAdjacentSwipe,
  });

  useEffect(() => {
    const w = window as unknown as { __attendlyHandleBack?: () => 'HANDLED' | 'ROOT_EXIT' };
    const handleBack = (): 'HANDLED' | 'ROOT_EXIT' => {
      // Priority 2: Close open dropdowns / search popovers
      const openDropdown = document.querySelector('.at-quick-search[data-dropdown-open="true"]');
      if (openDropdown) {
        window.dispatchEvent(new CustomEvent('attendly:close-dropdown'));
        return 'HANDLED';
      }
      // Priority 3 & 6: Close open modal, popup, or receipt/document viewer
      const receiptModalClose = document.querySelector<HTMLButtonElement>(
        '.at-pay-modal[data-receipt-viewer="true"] button[aria-label="Close modal"]',
      );
      if (receiptModalClose && !receiptModalClose.disabled) {
        receiptModalClose.click();
        return 'HANDLED';
      }
      const genericModalClose = document.querySelector<HTMLButtonElement>(
        '.at-pay-modal-backdrop button[aria-label="Close modal"], .at-captcha-modal-close, [aria-modal="true"] button[aria-label*="Close"]',
      );
      if (genericModalClose && !genericModalClose.disabled) {
        genericModalClose.click();
        return 'HANDLED';
      }
      // Priority 4: Close open bottom sheet
      const sheetClose = document.querySelector<HTMLButtonElement>(
        '[data-bottom-sheet="true"][data-open="true"] [data-sheet-close="true"]',
      );
      if (sheetClose && !sheetClose.disabled) {
        sheetClose.click();
        return 'HANDLED';
      }
      // Priority 5: Close open sidebar/drawer if expanded on overlay
      const openDrawer = document.querySelector<HTMLButtonElement>(
        '.at-sidebar-drawer.is-open [data-drawer-close="true"]',
      );
      if (openDrawer && !openDrawer.disabled) {
        openDrawer.click();
        return 'HANDLED';
      }
      // Priority 7 & 8: Chronological history pop (never pushes), falling back to Overview
      const popped = popNavHistory(historyStackRef.current);
      if (!popped.atRoot) {
        historyStackRef.current = popped.nextStack;
        applyViewTransition(popped.entry.view, popped.entry.subTab);
        return 'HANDLED';
      }
      // Priority 9: At Overview with no earlier history -> exit workflow
      return 'ROOT_EXIT';
    };
    w.__attendlyHandleBack = handleBack;
    return () => {
      if (w.__attendlyHandleBack === handleBack) delete w.__attendlyHandleBack;
    };
  }, [applyViewTransition]);

  // Load fee payments lazily only when the user opens Fee Payments (Payment History tab); cancel if navigating away mid-flight.
  useEffect(() => {
    if (!studentId || view !== 'payments') return;
    if (paymentsTab !== 'history') return;
    const requestKey = `${studentId}:${paymentsNonce}`;
    if (paymentsLoadedKeyRef.current === requestKey) return;

    const controller = new AbortController();
    setPaymentsLoading(true);
    setPaymentsError('');
    setPaymentsErrorCode('');
    void fetchPaymentsHistory(preferredYearRef.current, controller.signal, paymentsNonce > 0)
      .then((res) => {
        if (!controller.signal.aborted) {
          paymentsLoadedKeyRef.current = requestKey;
          setPaymentsData(res);
          setPaymentsOwnerId(studentId);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          paymentsLoadedKeyRef.current = requestKey;
          setPaymentsError(
            e instanceof Error ? e.message : 'Unable to load payment history. Please try again.',
          );
          setPaymentsErrorCode(
            e instanceof PaymentsApiError ? e.code || String(e.status) : '',
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setPaymentsLoading(false);
      });
    return () => controller.abort();
  }, [studentId, view, paymentsTab, paymentsNonce]);

  useEffect(() => {
    if (!studentId) return;
    let cancelled = false;
    cloudReadyRef.current = false;

    void fetchPublicFeatureFlags().then((res) => {
      if (cancelled) return;
      setCloudFlags(res.flags);
      setFlagsReady(true);
      setMaintenanceMessage(res.maintenanceMessage);
      if (res.flags.advertisements) {
        void fetchPublicWebAds().then((ads) => {
          if (!cancelled) setPublicAds(ads);
        });
      } else {
        setPublicAds([]);
      }
      if (res.flags.cloud_settings_sync && connectivityMode === 'online' && Boolean(csrfToken)) {
        void fetchCloudPreferences().then((prefRes) => {
          if (cancelled || prefRes.disabled) return;
          if (prefRes.exists && prefRes.settings) {
            const s = prefRes.settings;
            cloudVersionRef.current = s.settingsVersion;
            setCloudVersion(s.settingsVersion);
            setCloudSyncStatus('Synced with cloud');
            const syncedLocal = sanitizeStudentPreferences({
              nickname: s.nickname,
              currentYear: s.selectedAcademicYear,
              currentSemester: s.selectedSemester,
              showCgpa: s.showCgpa,
            });
            setPreferences(syncedLocal);
            setPreferencesForStudent(studentId);
            if (syncedLocal.currentYear && syncedLocal.currentSemester) {
              setYear(syncedLocal.currentYear);
              setSemester(syncedLocal.currentSemester);
            }
            setTarget(s.attendanceTarget);
            writeTarget(studentId, s.attendanceTarget);
            if (s.theme === 'light' || s.theme === 'dark' || s.theme === 'system') {
              setMode(s.theme);
            }
            if (s.notificationPreferences) {
              setCloudNotifOverride(s.notificationPreferences as unknown as Record<string, unknown>);
            }
            try {
              writeStudentPreferences(window.localStorage, studentId, syncedLocal);
            } catch {
              /* Ignore storage error */
            }
          } else {
            setCloudSyncStatus('Ready to sync');
          }
          cloudReadyRef.current = true;
        });
      } else {
        setCloudSyncStatus('Disabled remotely');
        cloudReadyRef.current = true;
      }
    });

    if (connectivityMode === 'online' && csrfToken) {
      void registerWebDeviceSession(csrfToken);
    }

    return () => {
      cancelled = true;
      if (cloudDebounceRef.current) clearTimeout(cloudDebounceRef.current);
    };
  }, [studentId, csrfToken, connectivityMode, setMode]);

  const queueCloudSync = useCallback(
    (overrides?: {
      prefs?: StudentPreferences;
      nextTarget?: number;
      nextTheme?: 'system' | 'light' | 'dark';
      nextNotifPrefs?: Record<string, unknown>;
    }) => {
      if (!cloudFlags.cloud_settings_sync || !csrfToken || !cloudReadyRef.current) return;
      if (cloudDebounceRef.current) clearTimeout(cloudDebounceRef.current);
      cloudDebounceRef.current = setTimeout(() => {
        const effPrefs = overrides?.prefs || activePreferences;
        const effTarget = overrides?.nextTarget ?? target;
        const effTheme = overrides?.nextTheme ?? mode;
        const payload = {
          nickname: effPrefs.nickname,
          theme: effTheme,
          attendanceTarget: effTarget,
          academicSessionMode:
            effPrefs.currentYear && effPrefs.currentSemester ? ('manual' as const) : ('auto' as const),
          selectedAcademicYear: effPrefs.currentYear,
          selectedSemester: effPrefs.currentSemester,
          showCgpa: effPrefs.showCgpa,
          ...(overrides?.nextNotifPrefs
            ? { notificationPreferences: sanitizeCloudNotificationPrefs(overrides.nextNotifPrefs) }
            : {}),
          baseVersion: cloudVersionRef.current,
        };
        setCloudSyncStatus('Syncing…');
        void saveCloudPreferences(csrfToken, payload).then((res) => {
          if (res.ok) {
            cloudVersionRef.current = res.settings.settingsVersion;
            setCloudVersion(res.settings.settingsVersion);
            setCloudSyncStatus('Synced with cloud');
            setCloudConflictMessage('');
          } else if (res.conflict) {
            cloudVersionRef.current = res.serverSettings.settingsVersion;
            setCloudVersion(res.serverSettings.settingsVersion);
            setCloudSyncStatus('Resolved conflict from newer cloud copy');
            setCloudConflictMessage(
              `Adopted newer settings saved on another device (v${res.serverSettings.settingsVersion}).`,
            );
          } else {
            setCloudSyncStatus('Saved locally (offline / sync deferred)');
          }
        });
      }, 700);
    },
    [cloudFlags.cloud_settings_sync, csrfToken, activePreferences, target, mode],
  );

  const handleResetCloudSettings = useCallback(() => {
    const clean = { ...DEFAULT_STUDENT_PREFERENCES };
    setPreferences(clean);
    setPreferencesForStudent(studentId);
    setTarget(75);
    writeTarget(studentId, 75);
    setMode('system');
    try {
      writeStudentPreferences(window.localStorage, studentId, clean);
    } catch {
      /* Ignore */
    }
    if (cloudFlags.cloud_settings_sync && csrfToken) {
      void saveCloudPreferences(csrfToken, { resetToDefault: true, force: true }).then((res) => {
        if (res.ok) {
          cloudVersionRef.current = res.settings.settingsVersion;
          setCloudVersion(res.settings.settingsVersion);
          setCloudSyncStatus('Reset & synced');
        }
      });
    }
  }, [studentId, setMode, cloudFlags.cloud_settings_sync, csrfToken]);

  const handleDeleteCloudSettings = useCallback(() => {
    if (!csrfToken) return;
    void deleteCloudPreferences(csrfToken).then((deleted) => {
      if (deleted) {
        cloudVersionRef.current = 1;
        setCloudVersion(1);
        setCloudSyncStatus('Cloud copy deleted');
        setCloudConflictMessage('Synchronized cloud settings were deleted for this account.');
      }
    });
  }, [csrfToken]);

  const updateTarget = useCallback((next: number) => {
    const clamped = Math.min(95, Math.max(50, Math.round(next)));
    setTarget(clamped);
    writeTarget(studentId, clamped);
    queueCloudSync({ nextTarget: clamped });
  }, [studentId, queueCloudSync]);

  const activePreferencesYearRef = useRef(activePreferences.currentYear);
  const activePreferencesSemesterRef = useRef(activePreferences.currentSemester);
  activePreferencesYearRef.current = activePreferences.currentYear;
  activePreferencesSemesterRef.current = activePreferences.currentSemester;

  const savePreferences = useCallback((next: StudentPreferences) => {
    const clean = sanitizeStudentPreferences(next);
    const termChanged =
      clean.currentYear !== activePreferencesYearRef.current ||
      clean.currentSemester !== activePreferencesSemesterRef.current;
    if (
      termChanged &&
      terms &&
      clean.currentYear &&
      clean.currentSemester &&
      (!terms.years.includes(clean.currentYear) || !terms.semesters.includes(clean.currentSemester))
    )
      return;
    setPreferences(clean);
    setPreferencesForStudent(studentId);
    if (termChanged) {
      setYear(clean.currentYear);
      setSemester(clean.currentSemester);
    }
    try {
      writeStudentPreferences(window.localStorage, studentId, clean);
    } catch {
      /* Preferences are still applied during this session. */
    }
    queueCloudSync({ prefs: clean });
  }, [studentId, terms, queueCloudSync]);

  const handleToggleCollapse = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('klattendly.sidebar.collapsed.v1', next ? '1' : '0');
      } catch {
        /* Ignore storage errors. */
      }
      return next;
    });
  }, []);
  const handleSelectCourse = useCallback(
    (code: string) => {
      setSubjectSearch(code);
      setSubjectFilter('all');
      navigateTo('attendance');
    },
    [navigateTo],
  );
  const handleProfileTabChange = useCallback(
    (nextSub: ProfileSubTabId) => navigateTo('profile', nextSub),
    [navigateTo],
  );
  const handleTimetableLoaded = useCallback(
    (next: OverviewTimetableCache) => {
      setOverviewTimetable({ ...next, studentId });
      const fingerprint = `${next.key}:${next.value.classes.length}:${next.value.classes
        .map((c) => `${c.day}:${c.period}:${c.courseCode || ''}:${c.component || ''}`)
        .join('|')}`;
      recordSyncSnapshotRef.current?.('timetable', { fingerprint });
    },
    [studentId],
  );
  const handleSeatingLoaded = useCallback(
    (records: ExamSeatItem[]) => {
      setSeatingSnapshot({ studentId, records });
      recordSyncSnapshotRef.current?.('seating', {
        refIds: records.map((r) => r.refId),
        records: records.map((r) => ({
          refId: r.refId,
          courseCode: r.courseCode,
          examDate: r.examDate,
          examSlot: r.examSlot,
          roomNo: r.roomNo,
        })),
      });
    },
    [studentId],
  );
  const activePrefsRef = useRef(activePreferences);
  activePrefsRef.current = activePreferences;
  const handleCgpaVisibilityChange = useCallback(
    (showCgpa: boolean) => savePreferences({ ...activePrefsRef.current, showCgpa }),
    [savePreferences],
  );

  useEffect(() => {
    let active = true;
    setDisplay(null);
    setOverviewTimetable(null);
    setSeatingSnapshot(null);
    void readERP(studentId)
      .then((cached) => {
        if (active && cached && Array.isArray(cached.courses)) {
          setDisplay((previous) =>
            previous && !previous.cached ? previous : { ...cached, cached: true },
          );
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [studentId]);

  const busy = loading !== 'idle';
  // Never present an old cached semester as the currently selected semester.
  const selectedDisplay=display&&display.academicYear===year&&display.semester===semester ? display : null;
  // Exact course codes from the authenticated ERP response; never infer names.
  const courseNames = useMemo(
    () => buildCourseNames(selectedDisplay?.courses || []),
    [selectedDisplay],
  );
  const summary = useMemo(() => {
    const courses = selectedDisplay?.courses || [];
    const rows = courses.map(totals);
    const attended = rows.reduce((sum, row) => sum + row.a, 0);
    const conducted = rows.reduce((sum, row) => sum + row.t, 0);
    const safeCount = rows.filter((row) => row.percentage !== null && row.percentage >= target).length;
    const belowCount = rows.filter((row) => row.percentage !== null && row.percentage < target).length;
    return {
      attended,
      conducted,
      percent: conducted ? (100 * attended) / conducted : null,
      totalSubjects: courses.length,
      safeCount,
      belowCount,
      plan: projection(attended, conducted, target, plannerPart),
    };
  }, [selectedDisplay, target, plannerPart]);

  // Load authorized ERP term options after login; a saved current semester
  // preloads attendance on Overview, while other sessions require explicit sync.
  const loadTerms = useCallback(async (signal?: AbortSignal, forceRefresh = false) => {
    if (signal?.aborted) return;
    if (!forceRefresh && connectivityRef.current !== 'online') {
      setLoading('idle');
      return;
    }
    setLoading('terms');
    setError('');
    try {
      const result = await fetchWithErpCache<Terms>(
        'erp:terms',
        (innerSignal) => api<Terms>('/api/erp/terms', { signal: innerSignal }),
        {
          forceRefresh,
          staleTimeMs: CACHE_FRESHNESS_MS.terms,
          maxAgeMs: CACHE_RETENTION_MS.terms,
          signal,
        },
      );
      if (signal?.aborted) return;
      const years = Array.isArray(result.years)
        ? result.years.filter((v) => typeof v === 'string' && v.length <= 40)
        : [];
      const semesters = Array.isArray(result.semesters)
        ? result.semesters.filter((v) => typeof v === 'string' && v.length <= 40)
        : [];
      if (!years.length || !semesters.length)
        throw new Error('No academic sessions were returned. Please try again.');
      setTerms({ years, semesters });
      setYear((previous) => (years.includes(previous) ? previous : ''));
      setSemester((previous) => (semesters.includes(previous) ? previous : ''));
    } catch (e) {
      if (!signal?.aborted)
        setError(e instanceof Error ? e.message : 'Could not load academic sessions.');
    } finally {
      if (!signal?.aborted) setLoading('idle');
    }
  }, []);

  useEffect(() => {
    setErpMemoryCacheOwner(studentId);
  }, [studentId]);

  useEffect(() => {
    setConnectivityMode(initialConnectivity);
    if (initialConnectivity === 'reauth') {
      setReauthOpen(true);
    }
  }, [initialConnectivity]);

  useEffect(() => {
    let active = true;
    void getLatestModuleSyncAt(studentId).then((ts) => {
      if (active && ts) setLatestSyncAt(ts);
    });
    return () => {
      active = false;
    };
  }, [studentId, display, profileData, paymentsData]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOffline = () => setConnectivityMode('offline');
    const onOnline = async () => {
      try {
        const res = await fetch('/api/erp/session', {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const body = (await res.json().catch(() => null)) as
          | { active?: boolean; studentId?: string; csrfToken?: string }
          | null;
        if (body?.active && body.csrfToken) {
          setConnectivityMode('online');
          onSessionRecovered?.({
            studentId: body.studentId || studentId,
            csrfToken: body.csrfToken,
          });
        } else {
          setConnectivityMode('reauth');
          setReauthOpen(true);
        }
      } catch {
        setConnectivityMode('offline');
      }
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [studentId, onSessionRecovered]);

  useEffect(() => {
    return registerReauthHandler(async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setConnectivityMode('offline');
        return { ok: false, dismissed: true, reason: 'offline' };
      }
      setConnectivityMode('reauth');
      setReauthOpen(true);
      return new Promise<ReauthResult>((resolve) => {
        reauthWaitersRef.current.push(resolve);
      });
    });
  }, []);

  const handleQuickVerificationComplete = useCallback(
    (res: { ok: true; studentId: string; csrfToken: string } | { ok: false; dismissed?: boolean; switchAccount?: boolean; reason?: string }) => {
      const waiters = reauthWaitersRef.current.splice(0);
      if (res.ok) {
        resetReauthCooldown();
        setReauthOpen(false);
        setConnectivityMode('online');
        onSessionRecovered?.({ studentId: res.studentId, csrfToken: res.csrfToken });
        for (const resolve of waiters) {
          resolve({ ok: true, csrfToken: res.csrfToken });
        }
        setProfileNonce((n) => n + 1);
      } else if (res.switchAccount) {
        setReauthOpen(false);
        for (const resolve of waiters) {
          resolve({ ok: false, switchAccount: true, reason: res.reason });
        }
        clearAccountNotificationState(studentId);
        (onSwitchAccount || onLogout)();
      } else {
        setReauthOpen(false);
        setConnectivityMode(
          typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'reauth',
        );
        for (const resolve of waiters) {
          resolve({ ok: false, dismissed: true, reason: res.reason });
        }
      }
    },
    [onSessionRecovered, onSwitchAccount, onLogout, studentId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadTerms(controller.signal);
    return () => controller.abort();
  }, [studentId,loadTerms]);

  useEffect(() => {
    if (connectivityMode !== 'online' || terms) return;
    const controller = new AbortController();
    void loadTerms(controller.signal);
    return () => controller.abort();
  }, [connectivityMode, terms, loadTerms]);

  const syncAttendance = useCallback(async (forceRefresh = true) => {
    if (!terms || !terms.years.includes(year) || !terms.semesters.includes(semester)) {
      setError('Choose an academic year and semester.');
      return;
    }
    setLoading('attendance');
    setError('');
    try {
      const raw = await fetchWithErpCache<AttendanceResult>(
        `erp:attendance:${year}:${semester}`,
        (innerSignal) =>
          api<AttendanceResult>('/api/erp/attendance', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Attendly-CSRF': csrfToken },
            body: JSON.stringify({ academicYear: year, semester }),
            signal: innerSignal,
          }),
        {
          forceRefresh,
          staleTimeMs: CACHE_FRESHNESS_MS.attendance,
          maxAgeMs: CACHE_RETENTION_MS.attendance,
        },
      );
      const courses = validateAttendance(raw, studentId, year, semester);
      const savedAt = new Date().toISOString();
      setDisplay({ academicYear: year, semester, courses, savedAt, cached: false });
      try {
        await writeERP({studentId,academicYear:year,semester,courses,savedAt});
      } catch {
        /* IndexedDB can be unavailable in a private window. */
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Attendance could not be loaded.');
    } finally {
      setLoading('idle');
    }
  }, [terms, year, semester, csrfToken, studentId]);

  const debouncedSubjectSearch = useDebouncedValue(subjectSearch, 150);

  const filteredCourses = useMemo(() => {
    const courses = selectedDisplay?.courses || [];
    const term = debouncedSubjectSearch.trim().toLowerCase();
    const withSummary = courses
      .map((course) => ({ course, total: totals(course) }))
      .filter(({ course, total }) => {
        if (
          term &&
          !course.name.toLowerCase().includes(term) &&
          !course.code.toLowerCase().includes(term)
        ) {
          return false;
        }
        const pct = total.percentage;
        if (subjectFilter === 'below') return pct !== null && pct < target;
        if (subjectFilter === 'safe') return pct !== null && pct >= target;
        return true;
      });
    return withSummary
      .sort((a, b) => {
        if (subjectSort === 'name') return a.course.name.localeCompare(b.course.name);
        const pa = a.total.percentage ?? -1;
        const pb = b.total.percentage ?? -1;
        return subjectSort === 'lowest' ? pa - pb : pb - pa;
      })
      .map((item) => item.course);
  }, [selectedDisplay, debouncedSubjectSearch, subjectFilter, subjectSort, target]);

  const loadRegisterModalData = useCallback(
    async (
      targetParams: {
        academicYear: string;
        semester: string;
        courseCode: string;
        courseName: string;
        component: Part;
        section: string;
        registerToken?: string;
      },
      forceRefresh = false,
    ) => {
      registerAbortRef.current?.abort();
      const ctrl = new AbortController();
      registerAbortRef.current = ctrl;

      setRegisterModal((prev) => ({
        open: true,
        academicYear: targetParams.academicYear,
        semester: targetParams.semester,
        courseCode: targetParams.courseCode,
        courseName: targetParams.courseName,
        component: targetParams.component,
        section: targetParams.section,
        registerToken: targetParams.registerToken,
        loading: !forceRefresh && prev?.courseCode === targetParams.courseCode ? prev.loading : !forceRefresh,
        refreshing: forceRefresh,
        error: '',
        data:
          prev?.courseCode === targetParams.courseCode &&
          prev.component === targetParams.component &&
          prev.section === targetParams.section
            ? prev.data
            : null,
      }));

      try {
        const detail = await fetchAttendanceRegisterDetail({
          studentId,
          csrfToken,
          academicYear: targetParams.academicYear,
          semester: targetParams.semester,
          courseCode: targetParams.courseCode,
          component: targetParams.component,
          section: targetParams.section,
          registerToken: targetParams.registerToken,
          forceRefresh,
          signal: ctrl.signal,
        });
        if (ctrl.signal.aborted) return;
        setRegisterModal((prev) =>
          prev
            ? {
                ...prev,
                loading: false,
                refreshing: false,
                error: '',
                data: detail,
              }
            : prev,
        );
      } catch (err) {
        if (ctrl.signal.aborted) return;
        setRegisterModal((prev) =>
          prev
            ? {
                ...prev,
                loading: false,
                refreshing: false,
                error:
                  err instanceof Error
                    ? err.message
                    : 'Unable to retrieve detailed attendance register.',
              }
            : prev,
        );
      }
    },
    [studentId, csrfToken],
  );

  const handleInspectComponent = useCallback(
    (course: Course, component: Part, section?: string, registerToken?: string) => {
      if (!cloudFlags.attendance_register) return;
      const targetYear = selectedDisplay?.academicYear || year;
      const targetSem = selectedDisplay?.semester || semester;
      if (!targetYear || !targetSem) return;
      void loadRegisterModalData(
        {
          academicYear: targetYear,
          semester: targetSem,
          courseCode: course.code,
          courseName: course.name,
          component,
          section: section || '',
          registerToken,
        },
        false,
      );
    },
    [cloudFlags.attendance_register, selectedDisplay, year, semester, loadRegisterModalData],
  );

  const handleCloseRegisterModal = useCallback(() => {
    registerAbortRef.current?.abort();
    setRegisterModal(null);
  }, []);

  const filteredCourseListNode = !filteredCourses.length ? (
    <EmptyState
      compact
      icon={<BookOpen size={20} />}
      title="No matching subjects"
      description={
        subjectSearch || subjectFilter !== 'all'
          ? 'Try clearing your subject search or filter.'
          : 'No subjects are available for this academic session.'
      }
    />
  ) : (
    <div className="at-course-list">
      {filteredCourses.map((course) => (
        <SubjectProgressCard
          key={course.code}
          course={course}
          target={target}
          expandable
          plannerPart={plannerPart}
          onInspectComponent={cloudFlags.attendance_register ? handleInspectComponent : undefined}
        />
      ))}
    </div>
  );

  const savedAtMs = selectedDisplay ? new Date(selectedDisplay.savedAt).getTime() : 0;
  const isAttendanceStale =
    Boolean(selectedDisplay) &&
    (selectedDisplay!.cached || Date.now() - savedAtMs >= CACHE_FRESHNESS_MS.attendance);
  const dateLabel = selectedDisplay
    ? `${formatSyncedAgo(savedAtMs)} (${new Date(selectedDisplay.savedAt).toLocaleString('en-IN')})`
    : 'Not synced yet';
  const erpProfile =
    profileData?.profile.universityId === studentId ? profileData.profile : null;
  const profileFullName = normalizeProfileFieldValue(erpProfile?.fullName);
  const profilePhotoUrl = erpProfile?.photoUrl || null;
  const sidebarDisplayName = activePreferences.nickname || profileFullName || 'Student';
  const greetingName = activePreferences.nickname || profileFullName || 'Student';
  const smartNotifs = useSmartNotifications({
    outpassEnabled,
    studentId,
    greetingName: greetingName === 'Student' ? '' : greetingName,
    target,
    courses: selectedDisplay?.courses || [],
    courseNames,
    timetable: overviewTimetable?.studentId === studentId ? overviewTimetable.value : null,
    timetableLoadedAtMs: overviewTimetable?.studentId === studentId ? overviewTimetable.loadedAt : 0,
    seating: seatingSnapshot?.studentId === studentId ? seatingSnapshot.records : null,
    csrfToken,
    adminAnnouncementsEnabled: cloudFlags.admin_announcements,
    externalPrefs: cloudNotifOverride,
    onNavigate: navigateTo,
  });
  const recordSyncSnapshotRef = useRef(smartNotifs.recordSyncSnapshot);
  recordSyncSnapshotRef.current = smartNotifs.recordSyncSnapshot;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onSyncSnapshot = (evt: Event) => {
      const detail = (evt as CustomEvent<{
        domain?: 'cgpa' | 'seating' | 'timetable' | 'internals' | 'fees' | 'outpass';
        summary?: Record<string, unknown>;
      }>).detail;
      if (detail?.domain && detail.summary) {
        recordSyncSnapshotRef.current?.(detail.domain, detail.summary);
      }
    };
    window.addEventListener('attendly:sync-snapshot', onSyncSnapshot);
    return () => window.removeEventListener('attendly:sync-snapshot', onSyncSnapshot);
  }, []);
  const termBadge =
    activePreferences.currentYear && activePreferences.currentSemester
      ? `${activePreferences.currentYear} · ${activePreferences.currentSemester}`
      : year && semester
        ? `${year} · ${semester}`
        : 'Select term';

  const handleGlobalRefresh = useCallback(() => {
    if (connectivityRef.current === 'reauth') {
      setReauthOpen(true);
      return;
    }
    refreshProfile();
    if (view === 'profile') {
      return;
    }
    if (view === 'internals') {
      setInternalMarksNonce((n) => n + 1);
      return;
    }
    if (view === 'handouts') {
      setHandoutsNonce((n) => n + 1);
      return;
    }
    if (view === 'payments') {
      refreshPayments();
      return;
    }
    if (outpassEnabled && view === 'outpass') {
      setOutpassNonce((n) => n + 1);
      return;
    }
    if (view === 'overview') {
      setOverviewRefreshNonce((n) => n + 1);
      return;
    }
    if (view === 'attendance' && terms && year && semester) {
      void syncAttendance();
    } else {
      void loadTerms(undefined, true);
    }
  }, [refreshProfile, refreshPayments, outpassEnabled, view, terms, year, semester, syncAttendance, loadTerms]);

  const handleRefreshTerms = useCallback(() => {
    void loadTerms(undefined, true);
  }, [loadTerms]);

  return (
    <OutpassEnabledContext.Provider value={outpassEnabled}>
    <div className="at-app">
      <div className={'at-sidebar-shell ' + (sidebarCollapsed ? 'is-collapsed' : '')}>
        <aside className="at-sidebar">
          <AppSidebarHeader
            collapsed={sidebarCollapsed}
            onToggleCollapse={handleToggleCollapse}
            displayName={sidebarDisplayName}
            photoUrl={profilePhotoUrl}
            studentId={studentId}
            termLabel={termBadge}
          />
          <nav className="at-side-nav" aria-label="Main navigation">
            {WORKSPACE_NAV_GROUPS.map(({ group, items }) => {
              if (group === 'ACCOUNT') return null;
              const visibleItems = items.filter((item) => !hiddenWorkspaceTabs.includes(item.id));
              if (visibleItems.length === 0) return null;
              return (
              <div key={group} className="at-nav-group">
                {!sidebarCollapsed && <span className="at-nav-group-label">{group}</span>}
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = view === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={'at-nav-item ' + (isActive ? 'active' : '')}
                      aria-current={isActive ? 'page' : undefined}
                      title={item.label}
                      onClick={() => navigateTo(item.id)}>
                      <Icon size={17} />
                      <span>{item.label}</span>
                      {item.badge && !sidebarCollapsed && (
                        <span className="at-beta-badge">{item.badge}</span>
                      )}
                    </button>
                  );
                })}
              </div>
              );
            })}
            {!sidebarCollapsed && cloudFlags.advertisements && publicAds.length > 0 && (
              <div style={{ marginTop: 10 }}>
                <SponsoredAdSlot ads={publicAds} placement="web_sidebar" compact />
              </div>
            )}
          </nav>
          {showAppDownload && (
            <a
              className="at-sidebar-download-pill"
              style={{ marginTop: 8 }}
              data-attendly-download="beta"
              href="/downloads/beta/KLAttendly-beta.apk"
              download="KLAttendly-beta.apk"
              title="Download Latest Beta Android APK">
              <span className="at-sidebar-download-left">
                <Download size={15} aria-hidden="true" />
                {!sidebarCollapsed && <span>Download App</span>}
              </span>
              {!sidebarCollapsed && <span className="at-beta-badge">BETA</span>}
            </a>
          )}
          <AppSidebarFooter
            collapsed={sidebarCollapsed}
            displayName={sidebarDisplayName}
            photoUrl={profilePhotoUrl}
            studentId={studentId}
            settingsActive={view === 'settings'}
            profileActive={view === 'profile'}
            onOpenSettings={() => navigateTo('settings')}
            onOpenProfile={() => navigateTo('profile')}
            loggingOut={loggingOut}
            onLogout={() => {
              clearAccountNotificationState(studentId);
              onLogout();
            }}
          />
        </aside>
      </div>

      <div className="at-app-main">
        <TopNavbar
          activeTitle={WORKSPACE_NAV_ITEMS.find((item) => item.id === view)?.label || 'Overview'}
          breadcrumb={
            view === 'profile'
              ? profileSubTab === 'overview'
                ? 'Overview'
                : profileSubTab === 'discipline'
                  ? 'Discipline'
                  : 'Courses'
              : view === 'payments' && paymentsTab === 'structure'
                ? 'Fee Structure'
                : undefined
          }
          sessionLabel={termBadge}
          lastUpdatedLabel={latestSyncAt ? formatSyncedAgo(latestSyncAt) : undefined}
          displayName={sidebarDisplayName}
          photoUrl={profilePhotoUrl}
          studentId={studentId}
          courses={selectedDisplay?.courses || []}
          hiddenTabs={hiddenWorkspaceTabs}
          busy={busy || (view === 'profile' && profileLoading) || (view === 'payments' && paymentsLoading)}
          onNavigate={navigateTo}
          onRefresh={handleGlobalRefresh}
          onSelectCourse={handleSelectCourse}
          notifications={smartNotifs.notifications}
          unreadNotifications={smartNotifs.unreadCount}
          notificationsEnabled={smartNotifs.prefs.masterEnabled}
          onMarkNotificationRead={smartNotifs.markAsRead}
          onMarkAllNotificationsRead={smartNotifs.markAllAsRead}
          onDeleteNotification={smartNotifs.deleteNotification}
          onClearNotifications={smartNotifs.clearHistory}
        />

        <main className="at-workspace" ref={workspaceRef}>
          {connectivityMode !== 'online' && (
            <div
              className={
                'at-connection-banner ' +
                (connectivityMode === 'offline' ? 'is-offline' : 'is-reauth')
              }
              role="status">
              <div className="at-connection-banner-copy">
                <strong>
                  {connectivityMode === 'offline'
                    ? 'Offline · Viewing saved device data'
                    : 'Session paused · Quick Verification required to sync'}
                </strong>
                {latestSyncAt && <small>{formatSyncedAgo(latestSyncAt)}</small>}
              </div>
              <button
                type="button"
                className="at-btn at-btn-outline at-btn-sm"
                onClick={() => {
                  resetReauthCooldown();
                  setReauthOpen(true);
                }}>
                {connectivityMode === 'offline' ? 'Reconnect' : 'Verify'}
              </button>
            </div>
          )}
          {cloudFlags.maintenance_mode && maintenanceMessage && (
            <div className="at-maintenance-banner" role="status">
              <strong>Scheduled Maintenance Notice:</strong> {maintenanceMessage}
            </div>
          )}
          {logoutError && (
            <div className="at-message at-message-error" role="alert">
              {logoutError}
            </div>
          )}

          <div ref={swipeStageRef} className="at-swipe-stage">
            {visitedViews.has('settings') && (
              <div className="at-view-pane" hidden={view !== 'settings'} aria-hidden={view !== 'settings'}>
                <SettingsScreen
                  key={studentId}
                  preferences={activePreferences}
                  terms={terms}
                  busy={busy}
                  target={target}
                  photoUrl={profilePhotoUrl}
                  displayName={sidebarDisplayName}
                  studentId={studentId}
                  onTargetChange={updateTarget}
                  onRefreshTerms={handleRefreshTerms}
                  onLogout={() => {
                    clearAccountNotificationState(studentId);
                    onLogout();
                  }}
                  loggingOut={loggingOut}
                  onSave={savePreferences}
                  notificationPrefs={smartNotifs.prefs}
                  nativeNotificationCaps={smartNotifs.nativeCaps}
                  webNotificationPermission={smartNotifs.webPermission}
                  appUpdateInfo={smartNotifs.appUpdate}
                  onUpdateNotificationPrefs={(updater) => {
                    smartNotifs.updatePrefs((prev) => {
                      const next = updater(prev);
                      queueCloudSync({ nextNotifPrefs: next as unknown as Record<string, unknown> });
                      return next;
                    });
                  }}
                  onRequestNotificationPermission={() => void smartNotifs.requestPermission()}
                  onOpenNativeNotificationSettings={smartNotifs.openNativeNotificationSettings}
                  onSendTestNotification={smartNotifs.sendTestNotification}
                  onCheckAppUpdate={() => void smartNotifs.checkAppUpdate()}
                  cloudSyncEnabled={cloudFlags.cloud_settings_sync}
                  cloudSyncStatus={cloudSyncStatus}
                  cloudSyncVersion={cloudVersion}
                  cloudConflictMessage={cloudConflictMessage}
                  onResetCloudSettings={handleResetCloudSettings}
                  onDeleteCloudSettings={handleDeleteCloudSettings}
                />
              </div>
            )}

            {visitedViews.has('overview') && (
              <div className="at-view-pane" hidden={view !== 'overview'} aria-hidden={view !== 'overview'}>
                <FeatureErrorBoundary featureName="Overview" resetKey={studentId} onRetry={handleGlobalRefresh}>
                  <OverviewScreen
                    key={studentId}
                    studentId={studentId}
                    sessionOnline={connectivityMode === 'online'}
                    terms={terms}
                    year={year}
                    semester={semester}
                    target={target}
                    onTargetChange={updateTarget}
                    autoLoadCurrentSession={Boolean(
                      activePreferences.currentYear&&activePreferences.currentSemester&&
                      activePreferences.currentYear===year&&activePreferences.currentSemester===semester
                    )}
                    cachedTimetable={overviewTimetable?.studentId===studentId?overviewTimetable:null}
                    onTimetableLoaded={handleTimetableLoaded}
                    cachedSeating={seatingSnapshot?.studentId===studentId?seatingSnapshot.records:null}
                    onSeatingLoaded={handleSeatingLoaded}
                    nickname={activePreferences.nickname}
                    studentName={profileFullName}
                    showCgpa={activePreferences.showCgpa}
                    onCgpaVisibilityChange={handleCgpaVisibilityChange}
                    attendance={display}
                    attendanceBusy={busy}
                    attendanceError={error}
                    refreshSignal={overviewRefreshNonce}
                    onRefreshAttendance={syncAttendance}
                    onInspectSubject={(code) => {
                      setSubjectSearch(code);
                      setSubjectFilter('all');
                      navigateTo('attendance');
                    }}
                    onNavigate={navigateTo}
                    ads={cloudFlags.advertisements ? publicAds : []}
                  />
                </FeatureErrorBoundary>
              </div>
            )}

            {visitedViews.has('cgpa') && (
              <div className="at-view-pane" hidden={view !== 'cgpa'} aria-hidden={view !== 'cgpa'}>
                <FeatureErrorBoundary featureName="CGPA Analytics" resetKey={studentId}>
                  <CGPAScreen key={studentId}/>
                </FeatureErrorBoundary>
              </div>
            )}

            {visitedViews.has('bunk-planner') && (
              <div
                className="at-view-pane"
                hidden={view !== 'bunk-planner'}
                aria-hidden={view !== 'bunk-planner'}>
                <FeatureErrorBoundary featureName="Smart Bunk Planner" resetKey={studentId}>
                  <BunkPlannerScreen
                    key={studentId}
                    studentId={studentId}
                    year={year}
                    semester={semester}
                    terms={terms}
                    attendance={selectedDisplay || display}
                    attendanceBusy={busy}
                    attendanceError={error}
                    target={target}
                    cachedTimetable={overviewTimetable?.studentId === studentId ? overviewTimetable : null}
                    onTimetableLoaded={handleTimetableLoaded}
                    onRefreshAttendance={syncAttendance}
                    onNavigate={navigateTo}
                  />
                </FeatureErrorBoundary>
              </div>
            )}

            {cloudFlags.internal_marks_beta && visitedViews.has('internals') && (
              <div className="at-view-pane" hidden={view !== 'internals'} aria-hidden={view !== 'internals'}>
                <FeatureErrorBoundary
                  featureName="Internal Marks"
                  resetKey={`${studentId}:${internalMarksNonce}`}
                  onRetry={() => setInternalMarksNonce((n) => n + 1)}>
                  <InternalMarksScreen
                    key={studentId}
                    studentId={studentId}
                    preferredYear={activePreferences.currentYear || year}
                    preferredSemester={activePreferences.currentSemester || semester}
                    refreshTrigger={internalMarksNonce}
                  />
                </FeatureErrorBoundary>
              </div>
            )}

            {cloudFlags.course_handouts && visitedViews.has('handouts') && (
              <div className="at-view-pane" hidden={view !== 'handouts'} aria-hidden={view !== 'handouts'}>
                <FeatureErrorBoundary
                  featureName="Course Handouts"
                  resetKey={`${studentId}:${handoutsNonce}`}
                  onRetry={() => setHandoutsNonce((n) => n + 1)}>
                  <HandoutsScreen
                    key={studentId}
                    studentId={studentId}
                    preferredYear={activePreferences.currentYear}
                    preferredSemester={activePreferences.currentSemester}
                    refreshTrigger={handoutsNonce}
                  />
                </FeatureErrorBoundary>
              </div>
            )}

            {visitedViews.has('seating') && (
              <div className="at-view-pane" hidden={view !== 'seating'} aria-hidden={view !== 'seating'}>
                <FeatureErrorBoundary featureName="Exam Seating" resetKey={studentId}>
                  <ExamSeatingScreen key={studentId} courseNames={courseNames}/>
                </FeatureErrorBoundary>
              </div>
            )}

            {visitedViews.has('timetable') && (
              <div className="at-view-pane" hidden={view !== 'timetable'} aria-hidden={view !== 'timetable'}>
                <FeatureErrorBoundary featureName="Class Timetable" resetKey={studentId}>
                  <TimetableScreen
                    key={studentId}
                    courseNames={courseNames}
                    currentYear={activePreferences.currentYear}
                    currentSemester={activePreferences.currentSemester}
                  />
                </FeatureErrorBoundary>
              </div>
            )}

            {visitedViews.has('profile') && (
              <div className="at-view-pane" hidden={view !== 'profile'} aria-hidden={view !== 'profile'}>
                <FeatureErrorBoundary featureName="Student Profile" resetKey={studentId} onRetry={refreshProfile}>
                  <ProfileScreen
                    key={studentId}
                    studentId={studentId}
                    preferredYear={activePreferences.currentYear}
                    preferredSemester={activePreferences.currentSemester}
                    activeTab={profileSubTab}
                    onTabChange={handleProfileTabChange}
                    sharedOverview={profileData}
                    sharedOverviewLoading={profileLoading}
                    sharedOverviewError={profileError}
                    sharedOverviewErrorCode={profileErrorCode}
                    onRefreshOverview={refreshProfile}
                  />
                </FeatureErrorBoundary>
              </div>
            )}

            {visitedViews.has('payments') && (
              <div className="at-view-pane" hidden={view !== 'payments'} aria-hidden={view !== 'payments'}>
                <FeatureErrorBoundary
                  featureName="Fee Payments"
                  resetKey={`${studentId}:${paymentsNonce}`}
                  onRetry={refreshPayments}>
                  <FeePaymentsScreen
                    key={studentId}
                    studentId={studentId}
                    preferredYear={activePreferences.currentYear}
                    activeTab={paymentsTab}
                    onActiveTabChange={setPaymentsTab}
                    data={paymentsOwnerId === studentId ? paymentsData : null}
                    loading={paymentsLoading}
                    error={paymentsError}
                    errorCode={paymentsErrorCode}
                    onRefresh={refreshPayments}
                  />
                </FeatureErrorBoundary>
              </div>
            )}

            {outpassEnabled && visitedViews.has('outpass') && (
              <div className="at-view-pane" hidden={view !== 'outpass'} aria-hidden={view !== 'outpass'}>
                <FeatureErrorBoundary
                  featureName="Hostel Outpass"
                  resetKey={`${studentId}:${outpassNonce}`}>
                  <OutpassScreen
                    key={studentId}
                    online={connectivityMode === 'online'}
                    studentId={studentId}
                    csrfToken={csrfToken}
                    refreshNonce={outpassNonce}
                    initialSubView={outpassRouteSubView}
                  />
                </FeatureErrorBoundary>
              </div>
            )}

            {visitedViews.has('attendance') && (
              <div className="at-view-pane" hidden={view !== 'attendance'} aria-hidden={view !== 'attendance'}>
                <>
              <PageHeader
                title="Attendance"
                subtitle="Subject-wise weighted LTPS breakdown, attendance register, and target calculator."
              />

              {cloudFlags.advertisements && publicAds.length > 0 && (
                <div style={{ marginBottom: 14 }}>
                  <SponsoredAdSlot ads={publicAds} placement="attendance_card" />
                </div>
              )}

              <section className="at-term-card">
                <div className="at-term-card-heading">
                  <div className="at-term-icon">
                    <CalendarDays size={19} />
                  </div>
                  <div>
                    <strong>Academic session</strong>
                    <p>Choose the year and semester to inspect attendance</p>
                  </div>
                </div>
                <div className="at-term-controls">
                  <label>
                    Academic year
                    <select
                      value={year}
                      onChange={(e) => setYear(e.target.value)}
                      disabled={busy || !terms}
                      aria-label="Academic year">
                      <option value="">
                        {loading === 'terms' ? 'Loading years…' : 'Select year'}
                      </option>
                      {terms?.years.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Semester
                    <select
                      value={semester}
                      onChange={(e) => setSemester(e.target.value)}
                      disabled={busy || !terms}
                      aria-label="Semester">
                      <option value="">
                        {loading === 'terms' ? 'Loading semesters…' : 'Select semester'}
                      </option>
                      {terms?.semesters.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="at-btn at-btn-primary"
                    type="button"
                    onClick={()=>void syncAttendance()}
                    disabled={busy||!terms||!year||!semester}>
                    {loading === 'attendance' ? (
                      <>
                        <span className="at-spinner at-spinner-white" /> Syncing…
                      </>
                    ) : (
                      <>
                        <RefreshCw size={16} /> Sync attendance
                      </>
                    )}
                  </button>
                  <button
                    className="at-icon-button at-terms-reload"
                    type="button"
                    disabled={busy}
                    onClick={handleRefreshTerms}
                    title="Reload academic sessions"
                    aria-label="Reload academic sessions">
                    <RefreshCw size={17} />
                  </button>
                </div>
                {error && (
                  <div className="at-message at-message-error" role="alert">
                    {error}
                  </div>
                )}
              </section>

              {loading === 'attendance' && !selectedDisplay && (
                <LoadingSkeleton rows={4} label="Syncing attendance from ERP" />
              )}

              {!selectedDisplay && loading !== 'attendance' && (
                <EmptyState
                  icon={<ChartNoAxesCombined size={26} />}
                  tag="READY TO SYNC"
                  title="Select a semester to load attendance"
                  description="Choose your academic year and semester above, then click Sync attendance to view live LTPS analytics."
                />
              )}

              {selectedDisplay && (
                <>
                  <div className="at-data-meta">
                    <div>
                      <span className="at-data-source">
                        <span className="at-online-dot" />
                        {selectedDisplay.cached ? 'Saved on this device' : 'ERP attendance'}
                      </span>
                      <span>
                        {selectedDisplay.academicYear} · {selectedDisplay.semester}
                      </span>
                    </div>
                    <span>
                      <Clock3 size={14} />
                      {dateLabel}
                      {isAttendanceStale && (
                        <span className="at-sync-chip is-stale" style={{ marginLeft: 8 }}>
                          Stale
                        </span>
                      )}
                    </span>
                  </div>
                  {selectedDisplay.cached && (
                    <div className="at-cache-notice">
                      <ShieldCheck size={16} />
                      You&apos;re viewing a saved snapshot. Use Sync attendance for the latest ERP
                      counts.
                    </div>
                  )}

                  <div className="at-att-summary-grid">
                    <StatCard
                      tone="sky"
                      icon={<BookOpen size={20} />}
                      value={summary.totalSubjects}
                      label="Total Subjects"
                      meta="Synced for selected semester"
                    />
                    <StatCard
                      tone="mint"
                      icon={<ShieldCheck size={20} />}
                      value={summary.safeCount}
                      label={`Safe (>= ${target}%)`}
                      meta="Meeting your attendance target"
                    />
                    <StatCard
                      tone="peach"
                      icon={<Target size={20} />}
                      value={summary.belowCount}
                      label="Below Target"
                      alertBorder={summary.belowCount > 0}
                      meta={
                        summary.belowCount > 0
                          ? 'Requires upcoming attendance'
                          : 'All subjects above target'
                      }
                    />
                  </div>

                  <div className="at-att-layout">
                    <section className="at-panel">
                      <div className="at-panel-head">
                        <div>
                          <h2>Subject attendance</h2>
                          <p>Tap any subject to expand LTPS weights and class projections</p>
                        </div>
                      </div>

                      <div className="at-att-toolbar">
                        <div className="at-search-box">
                          <Search size={15} aria-hidden="true" />
                          <input
                            type="search"
                            value={subjectSearch}
                            placeholder="Filter by course code or name..."
                            aria-label="Filter subjects"
                            onChange={(e) => setSubjectSearch(e.target.value)}
                          />
                        </div>
                        <div className="at-att-filters">
                          <div className="at-att-filter-pills" role="group" aria-label="Status filter">
                            {(
                              [
                                ['all', 'All'],
                                ['below', 'Below target'],
                                ['safe', 'Safe'],
                              ] as const
                            ).map(([key, label]) => (
                              <button
                                key={key}
                                type="button"
                                className={subjectFilter === key ? 'active' : ''}
                                aria-pressed={subjectFilter === key}
                                onClick={() => setSubjectFilter(key)}>
                                {label}
                              </button>
                            ))}
                          </div>
                          <select
                            className="at-att-sort"
                            aria-label="Sort subjects"
                            value={subjectSort}
                            onChange={(e) => setSubjectSort(e.target.value as SubjectSort)}>
                            <option value="lowest">Lowest % first</option>
                            <option value="highest">Highest % first</option>
                            <option value="name">Name A–Z</option>
                          </select>
                        </div>
                      </div>

                      {filteredCourseListNode}
                    </section>

                    <div className="at-att-sidebar-col">
                      <section className="at-panel at-goal-panel">
                        <div className="at-panel-head">
                          <div>
                            <h2>Target simulator</h2>
                            <p>
                              {summary.attended.toFixed(1)} attended · {Math.max(0, summary.conducted - summary.attended).toFixed(1)} missed units
                            </p>
                          </div>
                          <Target size={18} />
                        </div>
                        <div
                          className="at-goal-ring"
                          style={
                            {
                              '--progress': Math.min(100, Math.max(0, summary.percent || 0)) + '%',
                            } as React.CSSProperties
                          }>
                          <div>
                            <strong
                              className={'at-text-' + attendanceTone(summary.percent, target)}>
                              {fmt(summary.percent)}
                            </strong>
                            <span>of {target}% goal</span>
                          </div>
                        </div>
                        <div className="at-goal-row">
                          <span>Target percentage</span>
                          <strong>{target}%</strong>
                        </div>
                        <input
                          type="range"
                          min="50"
                          max="95"
                          value={target}
                          aria-label="Attendance target"
                          onChange={(e) => updateTarget(Number(e.target.value))}
                        />
                        <div className="at-slider-ends">
                          <span>50%</span>
                          <span>95%</span>
                        </div>

                        <div className="at-goal-controls" style={{ marginTop: 12 }}>
                          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
                            Project component
                          </span>
                          <div className="at-goal-part-pills" role="group" aria-label="Projection component">
                            {PARTS.map((p) => (
                              <button
                                key={p}
                                type="button"
                                className={plannerPart === p ? 'active' : ''}
                                onClick={() => setPlannerPart(p)}>
                                {p}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="at-goal-tiles" style={{ marginTop: 12 }}>
                          <div className="at-goal-tile">
                            <span>Can safely miss</span>
                            <strong>{summary.plan.canMiss}</strong>
                          </div>
                          <div className="at-goal-tile">
                            <span>Must attend</span>
                            <strong>{summary.plan.mustAttend ?? '—'}</strong>
                          </div>
                          <div className="at-goal-tile">
                            <span>Need attention</span>
                            <strong>{summary.belowCount}</strong>
                          </div>
                        </div>
                      </section>

                      <section className="at-help-card">
                        <div className="at-help-icon">
                          <ShieldCheck size={18} />
                        </div>
                        <div>
                          <strong>LTPS weights active</strong>
                          <p>
                            Lecture 100% · Tutorial 50% · Practical 50% · Skill 25%. Only attendance
                            counts are cached on this device.
                          </p>
                        </div>
                      </section>
                    </div>
                  </div>
                </>
              )}
                </>
              </div>
            )}
          </div>

          <footer className="at-dashboard-footer">
            <span>© {new Date().getFullYear()} KLAttendly</span>
            <span>Academic Workspace</span>
          </footer>
        </main>
      </div>

      <MobileBottomNavigation
        active={view}
        onChange={navigateTo}
        hiddenTabs={hiddenWorkspaceTabs}
        showAppDownload={showAppDownload}
      />

      <QuickVerificationModal
        open={reauthOpen}
        studentId={studentId}
        displayName={sidebarDisplayName}
        photoUrl={profilePhotoUrl}
        hasSavedPassword={hasSavedPassword}
        onComplete={handleQuickVerificationComplete}
      />

      {registerModal && (
        <AttendanceRegisterModal
          open={registerModal.open}
          courseCode={registerModal.courseCode}
          courseName={registerModal.courseName}
          component={registerModal.component}
          section={registerModal.section}
          target={target}
          loading={registerModal.loading}
          refreshing={registerModal.refreshing}
          error={registerModal.error}
          data={registerModal.data}
          onClose={handleCloseRegisterModal}
          onRefresh={() =>
            void loadRegisterModalData(
              {
                academicYear: registerModal.academicYear,
                semester: registerModal.semester,
                courseCode: registerModal.courseCode,
                courseName: registerModal.courseName,
                component: registerModal.component,
                section: registerModal.section,
                registerToken: registerModal.registerToken,
              },
              true,
            )
          }
        />
      )}
    </div>
    </OutpassEnabledContext.Provider>
  );
}
