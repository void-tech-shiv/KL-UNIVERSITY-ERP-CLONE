import {
  BookOpen,
  CalendarDays,
  Clock3,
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

export type WorkspaceNavItem = {
  id: MainWorkspaceTabId;
  label: string;
  hint: string;
  icon: typeof LayoutDashboard;
};

const NAV_METADATA: Record<
  MainWorkspaceTabId,
  { label: string; hint: string; icon: typeof LayoutDashboard }
> = {
  overview: {
    label: 'Overview',
    hint: 'Dashboard summary & today',
    icon: LayoutDashboard,
  },
  attendance: {
    label: 'Attendance',
    hint: 'LTPS counts & target planner',
    icon: BookOpen,
  },
  cgpa: {
    label: 'CGPA',
    hint: 'Grades & credit progress',
    icon: GraduationCap,
  },
  seating: {
    label: 'Exam Seating',
    hint: 'Exam dates, slots & rooms',
    icon: CalendarDays,
  },
  timetable: {
    label: 'Timetable',
    hint: 'Weekly schedule & rooms',
    icon: Clock3,
  },
  profile: {
    label: 'Profile',
    hint: 'Student details, discipline & courses',
    icon: UserRound,
  },
  payments: {
    label: 'Fee Payments',
    hint: 'Fee orders, status & receipts',
    icon: Wallet,
  },
  settings: {
    label: 'Settings',
    hint: 'Profile, semester & theme',
    icon: Settings2,
  },
};

export const WORKSPACE_NAV_ITEMS: readonly WorkspaceNavItem[] = MAIN_WORKSPACE_TABS.map(
  (id) => ({
    id,
    ...NAV_METADATA[id],
  }),
);
