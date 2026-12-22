import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { HOSTEL_OUTPASS_ENABLED } from '../lib/feature_flags.mjs';
import {
  ALL_MAIN_WORKSPACE_TABS,
  ANDROID_EDGE_GUARD_PX,
  createInitialNavHistory,
  DOUBLE_BACK_EXIT_WINDOW_MS,
  evaluateSwipeGesture,
  isWithinSystemEdgeZone,
  MAIN_WORKSPACE_TABS,
  nextDoubleBackState,
  popNavHistory,
  pushNavHistory,
  resolveAdjacentSwipeTarget,
} from '../lib/client/mobile_navigation_core.mjs';

test('single source of truth main navigation tabs match exact 12-tab grouped order', () => {
  const expectedAll = [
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
  assert.deepEqual(ALL_MAIN_WORKSPACE_TABS, expectedAll);
  assert.deepEqual(
    MAIN_WORKSPACE_TABS,
    HOSTEL_OUTPASS_ENABLED ? expectedAll : expectedAll.filter((id) => id !== 'outpass'),
  );
  assert.equal(MAIN_WORKSPACE_TABS.includes('outpass'), HOSTEL_OUTPASS_ENABLED);
});

test('horizontal swipe thresholds prioritize vertical scroll and support distance or fast flick', () => {
  // Insufficient slow distance snaps back
  assert.equal(evaluateSwipeGesture({ dx: -40, dy: 2, elapsedMs: 300 }), null);
  // Minimum 60px dominant horizontal left swipe advances forward ('next')
  assert.equal(evaluateSwipeGesture({ dx: -65, dy: 10, elapsedMs: 250 }), 'next');
  // Minimum 60px dominant horizontal right swipe goes backward ('prev')
  assert.equal(evaluateSwipeGesture({ dx: 65, dy: -8, elapsedMs: 250 }), 'prev');
  // Fast flick (>= 28px and high velocity) triggers navigation
  assert.equal(evaluateSwipeGesture({ dx: -34, dy: 4, elapsedMs: 40 }), 'next');
  // Vertical scroll or near-diagonal vertical gesture must never switch pages
  assert.equal(evaluateSwipeGesture({ dx: -65, dy: 80, elapsedMs: 120 }), null);
  assert.equal(evaluateSwipeGesture({ dx: 50, dy: -45, elapsedMs: 120 }), null);

  // Android system edge-back reserved zones ignore touches within 24px of edges
  assert.equal(ANDROID_EDGE_GUARD_PX, 24);
  assert.equal(isWithinSystemEdgeZone(12, 393), true);
  assert.equal(isWithinSystemEdgeZone(382, 393), true);
  assert.equal(isWithinSystemEdgeZone(180, 393), false);
});

test('adjacent swipe steps through nested Profile sub-tabs cleanly and never wraps ends', () => {
  // Root boundary never loops backward past Overview
  assert.equal(
    resolveAdjacentSwipeTarget({ currentView: 'overview', direction: 'prev' }),
    null,
  );
  // Last tab never loops forward past Settings
  assert.equal(
    resolveAdjacentSwipeTarget({ currentView: 'settings', direction: 'next' }),
    null,
  );

  // Forward inside Profile moves Overview -> Discipline -> Courses -> Settings cleanly
  assert.deepEqual(
    resolveAdjacentSwipeTarget({ currentView: 'profile', currentSubTab: 'overview', direction: 'next' }),
    { view: 'profile', subTab: 'discipline', isInternalTransition: true },
  );
  assert.deepEqual(
    resolveAdjacentSwipeTarget({ currentView: 'profile', currentSubTab: 'discipline', direction: 'next' }),
    { view: 'profile', subTab: 'courses', isInternalTransition: true },
  );
  assert.deepEqual(
    resolveAdjacentSwipeTarget({ currentView: 'profile', currentSubTab: 'courses', direction: 'next' }),
    { view: 'settings', isInternalTransition: false },
  );

  // Backward inside Profile moves Courses -> Discipline -> Overview -> Fee Payments cleanly
  assert.deepEqual(
    resolveAdjacentSwipeTarget({ currentView: 'profile', currentSubTab: 'courses', direction: 'prev' }),
    { view: 'profile', subTab: 'discipline', isInternalTransition: true },
  );
  assert.deepEqual(
    resolveAdjacentSwipeTarget({ currentView: 'profile', currentSubTab: 'overview', direction: 'prev' }),
    { view: HOSTEL_OUTPASS_ENABLED ? 'outpass' : 'payments', isInternalTransition: false },
  );

  // Dynamic enabled tab list excludes unavailable tabs without hardcoding
  assert.deepEqual(
    resolveAdjacentSwipeTarget({
      currentView: 'attendance',
      direction: 'next',
      enabledTabs: ['overview', 'attendance', 'settings'],
    }),
    { view: 'settings', isInternalTransition: false },
  );
});

test('chronological navigation stack tracks exact visit order, deduplicates, and pops without pushing', () => {
  let stack = createInitialNavHistory();
  stack = pushNavHistory(stack, { view: 'overview' }); // duplicate ignored
  assert.equal(stack.length, 1);

  stack = pushNavHistory(stack, { view: 'attendance' });
  stack = pushNavHistory(stack, { view: 'profile', subTab: 'overview' });
  stack = pushNavHistory(stack, { view: 'profile', subTab: 'courses' });
  stack = pushNavHistory(stack, { view: 'profile', subTab: 'courses' }); // duplicate ignored
  assert.equal(stack.length, 4);

  const p1 = popNavHistory(stack);
  assert.equal(p1.atRoot, false);
  assert.deepEqual(p1.entry, { view: 'profile', subTab: 'overview' });
  assert.equal(p1.nextStack.length, 3);

  const p2 = popNavHistory(p1.nextStack);
  assert.equal(p2.atRoot, false);
  assert.deepEqual(p2.entry, { view: 'attendance' });

  const p3 = popNavHistory(p2.nextStack);
  assert.equal(p3.atRoot, false);
  assert.deepEqual(p3.entry, { view: 'overview' });

  const pRoot = popNavHistory(p3.nextStack);
  assert.equal(pRoot.atRoot, true);
  assert.deepEqual(pRoot.entry, { view: 'overview' });

  // Non-root single-item stack returns to Overview rather than exiting immediately
  const direct = popNavHistory([{ view: 'settings' }]);
  assert.equal(direct.atRoot, false);
  assert.deepEqual(direct.entry, { view: 'overview' });
});

test('double back to exit enforces 2-second window and resets properly', () => {
  assert.equal(DOUBLE_BACK_EXIT_WINDOW_MS, 2000);
  const first = nextDoubleBackState(0, 10_000);
  assert.deepEqual(first, { shouldExit: false, showToast: true, nextLastBackMs: 10_000 });

  const secondQuick = nextDoubleBackState(first.nextLastBackMs, 11_500);
  assert.deepEqual(secondQuick, { shouldExit: true, showToast: false, nextLastBackMs: 0 });

  const secondLate = nextDoubleBackState(first.nextLastBackMs, 12_500);
  assert.deepEqual(secondLate, { shouldExit: false, showToast: true, nextLastBackMs: 12_500 });
});

test('workspace, swipe hook, and styles preserve screen state, exclude horizontal conflicts, and reset on logout', () => {
  const workspace = readFileSync(new URL('../screens/AttendanceWorkspace.tsx', import.meta.url), 'utf8');
  const swipeHook = readFileSync(new URL('../lib/client/use_swipe_navigation.ts', import.meta.url), 'utf8');
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');

  assert.match(workspace, /useHorizontalSwipeNavigation/);
  assert.match(workspace, /__attendlyHandleBack/);
  assert.match(workspace, /scrollPositionsRef/);
  assert.match(workspace, /visitedViews\.has\('profile'\)/);
  assert.match(workspace, /visitedViews\.has\('payments'\)/);
  assert.match(workspace, /setKeptViewsOrder\(\['overview'\]\)/);
  assert.match(workspace, /historyStackRef\.current = createInitialNavHistory\(\)/);
  assert.match(page, /__attendlyNativeHost\?\.onSessionCleared/);

  assert.match(swipeHook, /\.at-time-matrix-wrap/);
  assert.match(swipeHook, /\.at-pay-table-wrap/);
  assert.match(swipeHook, /\.at-profile-tabs/);
  assert.match(swipeHook, /scrollWidth > cursor\.clientWidth/);
  assert.match(swipeHook, /prefersReducedMotion/);
  assert.match(css, /\.at-swipe-stage/);
  assert.match(css, /\.at-view-pane\[hidden\]/);
});
