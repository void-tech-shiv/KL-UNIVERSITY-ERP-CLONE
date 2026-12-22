import { HOSTEL_OUTPASS_ENABLED } from '../feature_flags.mjs';

export const ALL_MAIN_WORKSPACE_TABS = [
  'overview',
  'timetable',
  'attendance',
  'bunk-planner',
  'internals',
  'handouts',
  'cgpa',
  'seating',
  'payments',
  'outpass',
  'profile',
  'settings',
];

export const MAIN_WORKSPACE_TABS = HOSTEL_OUTPASS_ENABLED
  ? ALL_MAIN_WORKSPACE_TABS
  : ALL_MAIN_WORKSPACE_TABS.filter((id) => id !== 'outpass');

export const NESTED_SUBTABS = {
  profile: ['overview', 'discipline', 'courses'],
};

export const SWIPE_MIN_DISTANCE_PX = 60;
export const SWIPE_FLICK_MIN_DISTANCE_PX = 28;
export const SWIPE_FLICK_VELOCITY_PX_MS = 0.45;
export const ANDROID_EDGE_GUARD_PX = 24;
export const DOUBLE_BACK_EXIT_WINDOW_MS = 2000;

export function normalizeNavEntry(entry) {
  const view = ALL_MAIN_WORKSPACE_TABS.includes(entry?.view) ? entry.view : 'overview';
  if (view === 'profile') {
    const allowed = NESTED_SUBTABS.profile;
    const subTab = allowed.includes(entry?.subTab) ? entry.subTab : allowed[0];
    return { view, subTab };
  }
  return { view };
}

export function navEntriesEqual(a, b) {
  const na = normalizeNavEntry(a);
  const nb = normalizeNavEntry(b);
  return na.view === nb.view && (na.subTab || '') === (nb.subTab || '');
}

export function createInitialNavHistory() {
  return [{ view: 'overview' }];
}

/**
 * Push a screen transition onto the chronological history stack.
 * Prevents consecutive duplicate entries and preserves Overview at stack bottom if trimmed.
 */
export function pushNavHistory(stack, nextEntry, maxEntries = 60) {
  const normalizedNext = normalizeNavEntry(nextEntry);
  const currentStack = Array.isArray(stack) && stack.length > 0 ? stack : createInitialNavHistory();
  const top = currentStack[currentStack.length - 1];
  if (navEntriesEqual(top, normalizedNext)) {
    return currentStack;
  }
  const updated = [...currentStack, normalizedNext];
  if (updated.length > maxEntries) {
    return [updated[0], ...updated.slice(updated.length - (maxEntries - 1))];
  }
  return updated;
}

/**
 * Pop one chronological step backwards without pushing a new entry.
 * Returns `atRoot: true` only when already at Overview with no prior history.
 */
export function popNavHistory(stack) {
  const currentStack = Array.isArray(stack) && stack.length > 0 ? stack : createInitialNavHistory();
  if (currentStack.length > 1) {
    const nextStack = currentStack.slice(0, -1);
    return {
      nextStack,
      entry: nextStack[nextStack.length - 1],
      atRoot: false,
    };
  }
  const only = normalizeNavEntry(currentStack[0]);
  if (only.view !== 'overview' || (only.subTab && only.subTab !== 'overview')) {
    const root = createInitialNavHistory();
    return {
      nextStack: root,
      entry: root[0],
      atRoot: false,
    };
  }
  return {
    nextStack: currentStack,
    entry: only,
    atRoot: true,
  };
}

/**
 * Resolve adjacent forward ('next', swipe left) or backward ('prev', swipe right) destination
 * dynamically from the active main tabs and nested sub-tab sequence without wrapping past bounds.
 */
export function resolveAdjacentSwipeTarget({
  currentView,
  currentSubTab = 'overview',
  direction,
  enabledTabs = MAIN_WORKSPACE_TABS,
  preservedSubTabs = {},
}) {
  const tabs = Array.isArray(enabledTabs) && enabledTabs.length > 0 ? enabledTabs : MAIN_WORKSPACE_TABS;
  const idx = tabs.indexOf(currentView);
  if (idx < 0) return null;

  const subTabs = NESTED_SUBTABS[currentView];
  if (Array.isArray(subTabs) && subTabs.length > 0) {
    const subIdx = Math.max(0, subTabs.indexOf(currentSubTab));
    if (direction === 'next' && subIdx < subTabs.length - 1) {
      return { view: currentView, subTab: subTabs[subIdx + 1], isInternalTransition: true };
    }
    if (direction === 'prev' && subIdx > 0) {
      return { view: currentView, subTab: subTabs[subIdx - 1], isInternalTransition: true };
    }
  }

  const nextIdx = direction === 'next' ? idx + 1 : idx - 1;
  if (nextIdx < 0 || nextIdx >= tabs.length) {
    return null;
  }
  const targetView = tabs[nextIdx];
  const targetSubTabs = NESTED_SUBTABS[targetView];
  if (Array.isArray(targetSubTabs) && targetSubTabs.length > 0) {
    const candidateSub = preservedSubTabs[targetView];
    const subTab = targetSubTabs.includes(candidateSub) ? candidateSub : targetSubTabs[0];
    return { view: targetView, subTab, isInternalTransition: false };
  }
  return { view: targetView, isInternalTransition: false };
}

export function isWithinSystemEdgeZone(clientX, viewportWidth, edgePx = ANDROID_EDGE_GUARD_PX) {
  if (!Number.isFinite(clientX) || !Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return false;
  }
  return clientX <= edgePx || clientX >= viewportWidth - edgePx;
}

/**
 * Evaluate horizontal swipe gesture against vertical displacement, minimum distance (60px),
 * and fast-flick velocity thresholds. Never navigates if vertical movement dominates.
 */
export function evaluateSwipeGesture({
  dx,
  dy,
  elapsedMs,
  minDistance = SWIPE_MIN_DISTANCE_PX,
  flickDistance = SWIPE_FLICK_MIN_DISTANCE_PX,
  flickVelocity = SWIPE_FLICK_VELOCITY_PX_MS,
}) {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < flickDistance) return null;
  // Require horizontal movement to clearly dominate vertical scroll movement.
  if (absX <= absY * 1.25) return null;

  const velocity = elapsedMs > 0 ? absX / elapsedMs : 0;
  const committed = absX >= minDistance || (absX >= flickDistance && velocity >= flickVelocity);
  if (!committed) return null;

  return dx < 0 ? 'next' : 'prev';
}

export function nextDoubleBackState(lastBackMs, nowMs, windowMs = DOUBLE_BACK_EXIT_WINDOW_MS) {
  if (lastBackMs > 0 && nowMs - lastBackMs <= windowMs) {
    return { shouldExit: true, showToast: false, nextLastBackMs: 0 };
  }
  return { shouldExit: false, showToast: true, nextLastBackMs: nowMs };
}
