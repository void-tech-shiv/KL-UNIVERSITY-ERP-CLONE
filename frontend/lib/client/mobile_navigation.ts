import {
  BookOpen,
  BookText,
  CalendarDays,
  CalendarRange,
  ClipboardList,
  Clock3,
  DoorOpen,
  GraduationCap,
  LayoutDashboard,
  Settings2,
  UserRound,
  Wallet,
} from 'lucide-react';
import {
  MAIN_WORKSPACE_TABS,
  type MainWorkspaceTabId,
} from './mobile_navigation_core.mjs';

export {
  ANDROID_EDGE_GUARD_PX,
  DOUBLE_BACK_EXIT_WINDOW_MS,
  MAIN_WORKSPACE_TABS,
  NESTED_SUBTABS,
  SWIPE_FLICK_MIN_DISTANCE_PX,
  SWIPE_FLICK_VELOCITY_PX_MS,
  SWIPE_MIN_DISTANCE_PX,
  createInitialNavHistory,
  evaluateSwipeGesture,
  isWithinSystemEdgeZone,
  navEntriesEqual,
  nextDoubleBackState,
  normalizeNavEntry,
  popNavHistory,
  pushNavHistory,
  resolveAdjacentSwipeTarget,
  type MainWorkspaceTabId,
  type NavHistoryEntry,
  type ProfileSubTabId,
} from './mobile_navigation_core.mjs';

export type WorkspaceNavGroupId = 'MAIN' | 'FINANCIAL' | 'HOSTEL SERVICES' | 'ACCOUNT';

export type WorkspaceNavItem = {
  id: MainWorkspaceTabId;
  label: string;
  hint: string;
  group: WorkspaceNavGroupId;
  icon: typeof LayoutDashboard;
  badge?: string;
};

const NAV_METADATA: Record<
  MainWorkspaceTabId,
  { label: string; hint: string; group: WorkspaceNavGroupId; icon: typeof LayoutDashboard; badge?: string }
> = {
  overview: {
    label: 'Overview',
    hint: 'Dashboard summary & today',
    group: 'MAIN',
    icon: LayoutDashboard,
  },
  timetable: {
    label: 'Timetable',
    hint: 'Weekly schedule & rooms',
    group: 'MAIN',
    icon: Clock3,
  },
  attendance: {
    label: 'Attendance',
    hint: 'LTPS counts & target planner',
    group: 'MAIN',
    icon: BookOpen,
  },
  'bunk-planner': {
    label: 'Bunk Planner',
    hint: 'Multi-day attendance simulator',
    group: 'MAIN',
    icon: CalendarRange,
  },
  internals: {
    label: 'Internal Marks',
    hint: 'Course internals & components',
    group: 'MAIN',
    icon: ClipboardList,
    badge: 'BETA',
  },
  handouts: {
    label: 'Course Handouts',
    hint: 'Syllabus, COs, plan & faculty',
    group: 'MAIN',
    icon: BookText,
  },
  cgpa: {
    label: 'CGPA',
    hint: 'Grades & credit progress',
    group: 'MAIN',
    icon: GraduationCap,
  },
  seating: {
    label: 'Exam Seating',
    hint: 'Exam dates, slots & rooms',
    group: 'MAIN',
    icon: CalendarDays,
  },
  payments: {
    label: 'Fee Payments',
    hint: 'Fee orders, status & receipts',
    group: 'FINANCIAL',
    icon: Wallet,
  },
  outpass: {
    label: 'Hostel Outpass',
    hint: 'Hourly & multi-day outpasses, approvals',
    group: 'HOSTEL SERVICES',
    icon: DoorOpen,
  },
  profile: {
    label: 'Profile',
    hint: 'Student details, discipline & courses',
    group: 'ACCOUNT',
    icon: UserRound,
  },
  settings: {
    label: 'Settings',
    hint: 'Profile, semester & theme',
    group: 'ACCOUNT',
    icon: Settings2,
  },
};

export const WORKSPACE_NAV_ITEMS: readonly WorkspaceNavItem[] = MAIN_WORKSPACE_TABS.map(
  (id) => ({
    id,
    ...NAV_METADATA[id],
  }),
);

export const WORKSPACE_NAV_GROUPS: ReadonlyArray<{
  group: WorkspaceNavGroupId;
  items: readonly WorkspaceNavItem[];
}> = (['MAIN', 'FINANCIAL', 'HOSTEL SERVICES', 'ACCOUNT'] as const)
  .map((group) => ({
    group,
    items: WORKSPACE_NAV_ITEMS.filter((item) => item.group === group),
  }))
  .filter((entry) => entry.items.length > 0);
