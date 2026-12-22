export type MainWorkspaceTabId =
  | 'overview'
  | 'timetable'
  | 'attendance'
  | 'bunk-planner'
  | 'internals'
  | 'handouts'
  | 'cgpa'
  | 'seating'
  | 'payments'
  | 'outpass'
  | 'profile'
  | 'settings';

export type ProfileSubTabId = 'overview' | 'discipline' | 'courses';

export type NavHistoryEntry = {
  view: MainWorkspaceTabId;
  subTab?: ProfileSubTabId;
};

export declare const ALL_MAIN_WORKSPACE_TABS: readonly MainWorkspaceTabId[];
export declare const MAIN_WORKSPACE_TABS: readonly MainWorkspaceTabId[];
export declare const NESTED_SUBTABS: {
  readonly profile: readonly ProfileSubTabId[];
};
export declare const SWIPE_MIN_DISTANCE_PX: number;
export declare const SWIPE_FLICK_MIN_DISTANCE_PX: number;
export declare const SWIPE_FLICK_VELOCITY_PX_MS: number;
export declare const ANDROID_EDGE_GUARD_PX: number;
export declare const DOUBLE_BACK_EXIT_WINDOW_MS: number;

export declare function normalizeNavEntry(entry?: Partial<NavHistoryEntry>): NavHistoryEntry;
export declare function navEntriesEqual(a: Partial<NavHistoryEntry>, b: Partial<NavHistoryEntry>): boolean;
export declare function createInitialNavHistory(): NavHistoryEntry[];
export declare function pushNavHistory(
  stack: readonly NavHistoryEntry[],
  nextEntry: NavHistoryEntry,
  maxEntries?: number,
): NavHistoryEntry[];
export declare function popNavHistory(stack: readonly NavHistoryEntry[]): {
  nextStack: NavHistoryEntry[];
  entry: NavHistoryEntry;
  atRoot: boolean;
};
export declare function resolveAdjacentSwipeTarget(input: {
  currentView: MainWorkspaceTabId;
  currentSubTab?: ProfileSubTabId;
  direction: 'next' | 'prev';
  enabledTabs?: readonly MainWorkspaceTabId[];
  preservedSubTabs?: Partial<Record<MainWorkspaceTabId, ProfileSubTabId>>;
}): { view: MainWorkspaceTabId; subTab?: ProfileSubTabId; isInternalTransition: boolean } | null;
export declare function isWithinSystemEdgeZone(
  clientX: number,
  viewportWidth: number,
  edgePx?: number,
): boolean;
export declare function evaluateSwipeGesture(input: {
  dx: number;
  dy: number;
  elapsedMs: number;
  minDistance?: number;
  flickDistance?: number;
  flickVelocity?: number;
}): 'next' | 'prev' | null;
export declare function nextDoubleBackState(
  lastBackMs: number,
  nowMs: number,
  windowMs?: number,
): { shouldExit: boolean; showToast: boolean; nextLastBackMs: number };
