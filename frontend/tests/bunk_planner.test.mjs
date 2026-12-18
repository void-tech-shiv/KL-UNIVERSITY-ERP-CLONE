import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  classifyAttendanceRisk,
  computeComponentBudgets,
  generatePlannedSchedule,
  PLAN_ACTION,
  resolvePlannerDateRange,
  RISK_STATUS,
  simulateMultiDayAttendance,
} from '../lib/bunk_planner_core.mjs';
import {
  popNavHistory,
  pushNavHistory,
  resolveAdjacentSwipeTarget,
} from '../lib/client/mobile_navigation_core.mjs';

const FRIDAY_NOON_IST_MS = Date.UTC(2026, 11, 18, 6, 30, 0); // 2026-12-18 12:00 IST (Fri)

const BASE_ATTENDANCE = {
  academicYear: '2026-2027',
  semester: 'Odd Sem',
  courses: [
    {
      code: '24CS3101',
      name: 'Cloud Infrastructure',
      components: {
        L: { attended: 16, conducted: 20 }, // 16 / 20
        T: { attended: 4, conducted: 5 },   // +2 / 2.5
        P: { attended: 8, conducted: 10 },  // +4 / 5
        S: { attended: 4, conducted: 4 },   // +1 / 1  => Total weighted: 23 / 28.5 = 80.70175%
      },
    },
    {
      code: '24CS3102',
      name: 'Compiler Design',
      components: {
        L: { attended: 15, conducted: 20 }, // exact 75.00%
      },
    },
  ],
};

const BASE_TIMETABLE = {
  academicYear: '2026-2027',
  semester: 'Odd Sem',
  days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  periodsInferred: false,
  classes: [
    // Friday: 1 Lecture + 2-period Practical for 24CS3101 + 1 Lecture for 24CS3102
    { day: 'Fri', period: 1, courseCode: '24CS3101', component: 'L', section: 'S1', room: 'C101', raw: '24CS3101-L' },
    { day: 'Fri', period: 2, courseCode: '24CS3101', component: 'P', section: 'S1', room: 'L201', raw: '24CS3101-P' },
    { day: 'Fri', period: 3, courseCode: '24CS3101', component: 'P', section: 'S1', room: 'L201', raw: '24CS3101-P' },
    { day: 'Fri', period: 4, courseCode: '24CS3102', component: 'L', section: 'S1', room: 'C102', raw: '24CS3102-L' },
    // Saturday: Skill + Tutorial for 24CS3101
    { day: 'Sat', period: 1, courseCode: '24CS3101', component: 'S', section: 'S1', room: 'S301', raw: '24CS3101-S' },
    { day: 'Sat', period: 2, courseCode: '24CS3101', component: 'T', section: 'S1', room: 'T101', raw: '24CS3101-T' },
    // Monday: Lecture + Tutorial for 24CS3102
    { day: 'Mon', period: 1, courseCode: '24CS3102', component: 'L', section: 'S1', room: 'C102', raw: '24CS3102-L' },
    // Unmatched subject (display name only would fail; must NOT falsely match!)
    { day: 'Mon', period: 2, courseCode: '99XX9999', component: 'L', section: 'S1', room: 'C999', raw: 'Cloud Infrastructure' },
  ],
};

test('single lecture, skill, tutorial, and multi-period practical bunks compute exact LTPS weighted math', () => {
  const range = resolvePlannerDateRange({ preset: 'next2', nowMs: FRIDAY_NOON_IST_MS });
  const plan = generatePlannedSchedule({
    range,
    timetable: BASE_TIMETABLE,
    attendance: BASE_ATTENDANCE,
    nowMs: FRIDAY_NOON_IST_MS,
  });

  // Verify two-hour practical defaults to 2 period units, NOT falsely assumed to be 1!
  const friPractical = plan.days[0].sessions.find((s) => s.courseCode === '24CS3101' && s.component === 'P');
  assert.equal(friPractical.periodCount, 2);
  assert.equal(friPractical.units, 2);

  // 1) Single lecture bunk (1 * 1.00 = +1 conducted): 23 / 29.5
  const friLec = plan.days[0].sessions.find((s) => s.courseCode === '24CS3101' && s.component === 'L');
  const simLecBunk = simulateMultiDayAttendance({
    plan,
    attendance: BASE_ATTENDANCE,
    selections: { [friLec.instanceId]: PLAN_ACTION.BUNK },
  });
  const cs3101Lec = simLecBunk.subjects.find((s) => s.courseCode === '24CS3101');
  assert.ok(Math.abs(cs3101Lec.predictedPercentage - (23 / 29.5) * 100) < 1e-6);

  // 2) Single skill bunk (1 * 0.25 = +0.25 conducted): 23 / 28.75
  const satSkill = plan.days[1].sessions.find((s) => s.courseCode === '24CS3101' && s.component === 'S');
  const simSkillBunk = simulateMultiDayAttendance({
    plan,
    attendance: BASE_ATTENDANCE,
    selections: { [satSkill.instanceId]: PLAN_ACTION.BUNK },
  });
  const cs3101Skill = simSkillBunk.subjects.find((s) => s.courseCode === '24CS3101');
  assert.ok(Math.abs(cs3101Skill.predictedPercentage - (23 / 28.75) * 100) < 1e-6);

  // 3) Practical with 2 units (2 * 0.50 = +1.00 conducted): 23 / 29.5
  const simPracBunk = simulateMultiDayAttendance({
    plan,
    attendance: BASE_ATTENDANCE,
    selections: { [friPractical.instanceId]: PLAN_ACTION.BUNK },
  });
  const cs3101Prac = simPracBunk.subjects.find((s) => s.courseCode === '24CS3101');
  assert.ok(Math.abs(cs3101Prac.predictedPercentage - (23 / 29.5) * 100) < 1e-6);

  // 4) Tutorial bunk (1 * 0.50 = +0.50 conducted): 23 / 29.0
  const satTut = plan.days[1].sessions.find((s) => s.courseCode === '24CS3101' && s.component === 'T');
  const simTutBunk = simulateMultiDayAttendance({
    plan,
    attendance: BASE_ATTENDANCE,
    selections: { [satTut.instanceId]: PLAN_ACTION.BUNK },
  });
  const cs3101Tut = simTutBunk.subjects.find((s) => s.courseCode === '24CS3101');
  assert.ok(Math.abs(cs3101Tut.predictedPercentage - (23 / 29.0) * 100) < 1e-6);
});

test('cumulative multi-day simulation across L/T/P/S accumulates weighted units rather than adding percentage drops', () => {
  const range = resolvePlannerDateRange({ preset: 'next2', nowMs: FRIDAY_NOON_IST_MS });
  const plan = generatePlannedSchedule({
    range,
    timetable: BASE_TIMETABLE,
    attendance: BASE_ATTENDANCE,
    nowMs: FRIDAY_NOON_IST_MS,
  });

  // Bunk ALL 24CS3101 sessions across Friday (L:1 + P:2) & Saturday (S:0.25 + T:0.50) => total +2.75 conducted weighted!
  const selections = {};
  for (const day of plan.days) {
    for (const s of day.sessions) {
      if (s.courseCode === '24CS3101') selections[s.instanceId] = PLAN_ACTION.BUNK;
    }
  }
  const sim = simulateMultiDayAttendance({
    plan,
    attendance: BASE_ATTENDANCE,
    target: 75,
    selections,
  });
  const sub = sim.subjects.find((s) => s.courseCode === '24CS3101');
  const expectedPct = (23 / (28.5 + 2.75)) * 100; // 73.60% (NOT sum of drops!)
  assert.ok(Math.abs(sub.predictedPercentage - expectedPct) < 1e-6);
  assert.equal(sub.riskStatus, RISK_STATUS.BELOW_TARGET);
  // Check Day 1 snapshot accumulated Day 1 only (23 / 30.5 = 75.4098% -> RISKY)
  const day1Snap = sim.dayImpacts[0].subjects.find((s) => s.courseCode === '24CS3101');
  assert.ok(Math.abs(day1Snap.predictedPct - (23 / 30.5) * 100) < 1e-6);
  assert.equal(day1Snap.riskStatus, RISK_STATUS.RISKY);
});

test('seven-day simulation handles weekends, holidays, already-recorded prevention, and duplicate slots', () => {
  // Duplicate slot inside classes must NOT count twice
  const dupTimetable = {
    ...BASE_TIMETABLE,
    classes: [...BASE_TIMETABLE.classes, { ...BASE_TIMETABLE.classes[0] }],
  };
  const range7 = resolvePlannerDateRange({ preset: 'next7', nowMs: FRIDAY_NOON_IST_MS });
  assert.equal(range7.dayCount, 7);

  // Mark Saturday (2026-12-19) as holiday, and mark Friday Period 1 (24CS3101-L) as already recorded!
  const friLecId = '2026-12-18|Fri:1:1:24CS3101:L';
  const plan = generatePlannedSchedule({
    range: range7,
    timetable: dupTimetable,
    attendance: BASE_ATTENDANCE,
    holidays: ['2026-12-19'],
    recordedSessionKeys: [friLecId],
    nowMs: FRIDAY_NOON_IST_MS,
  });

  // Sunday (index 2 -> 2026-12-20) is empty weekend; Saturday (index 1) is holiday with 0 actionable sessions
  assert.equal(plan.days[1].isHoliday, true);
  assert.equal(plan.days[1].sessions.length, 0);
  assert.equal(plan.days[2].isWeekend, true);
  assert.equal(plan.days[2].sessions.length, 0);

  // Unmatched course code on Monday must NOT falsely match by display name
  const monDay = plan.days[3]; // 2026-12-21 Monday
  const unmatched = monDay.sessions.find((s) => s.courseCode === '99XX9999');
  assert.equal(unmatched.attendanceMatched, false);
  assert.equal(unmatched.actionable, false);

  // Attempt to pass 'bunk' for already-recorded session -> MUST be ignored cleanly
  const sim = simulateMultiDayAttendance({
    plan,
    attendance: BASE_ATTENDANCE,
    selections: { [friLecId]: PLAN_ACTION.BUNK },
  });
  assert.equal(sim.summary.classesBunking, 0);
  // Every session defaults to unplanned and unplanned does NOT count as attended!
  assert.equal(sim.summary.classesAttending, 0);
  assert.equal(sim.subjects.find((s) => s.courseCode === '24CS3101').predictedPercentage, (23 / 28.5) * 100);
});

test('missing/mismatched session returns UNKNOWN and exact unrounded thresholds apply', () => {
  assert.equal(classifyAttendanceRisk(74.9999, 75), RISK_STATUS.BELOW_TARGET);
  assert.equal(classifyAttendanceRisk(75.0, 75), RISK_STATUS.RISKY);
  assert.equal(classifyAttendanceRisk(77.99, 75), RISK_STATUS.RISKY);
  assert.equal(classifyAttendanceRisk(78.0, 75), RISK_STATUS.WITHIN_TARGET);
  assert.equal(classifyAttendanceRisk(null, 75), RISK_STATUS.UNKNOWN);

  // Mismatched semester blocks attendance matching -> sessionAligned: false
  const range = resolvePlannerDateRange({ preset: 'today', nowMs: FRIDAY_NOON_IST_MS });
  const mismatchedPlan = generatePlannedSchedule({
    range,
    timetable: { ...BASE_TIMETABLE, semester: 'Even Sem' },
    attendance: BASE_ATTENDANCE,
    nowMs: FRIDAY_NOON_IST_MS,
  });
  assert.equal(mismatchedPlan.sessionAligned, false);
  const simMismatch = simulateMultiDayAttendance({
    plan: mismatchedPlan,
    attendance: BASE_ATTENDANCE,
  });
  assert.equal(simMismatch.summary.overallRiskStatus, RISK_STATUS.UNKNOWN);
});

test('separate component bunk budgets and recovery units avoid impossible 100% NaN', () => {
  const budgets = computeComponentBudgets(14, 20, 75, { L: true, P: true });
  // 14 / 20 = 70% < 75%; recovery to 75%: ceil((15 - 14) / (w * 0.25)) = ceil(4 / w)
  // L (1.00) -> 4; T (0.50) -> 8; P (0.50) -> 8; S (0.25) -> 16
  assert.equal(budgets.L.mustAttend, 4);
  assert.equal(budgets.T.mustAttend, 8);
  assert.equal(budgets.P.mustAttend, 8);
  assert.equal(budgets.S.mustAttend, 16);

  const safeBudgets = computeComponentBudgets(18, 20, 75, { L: true });
  // 18 / 0.75 - 20 = 24 - 20 = 4 => L=4, T=8, P=8, S=16
  assert.equal(safeBudgets.L.canMiss, 4);
  assert.equal(safeBudgets.T.canMiss, 8);
  assert.equal(safeBudgets.P.canMiss, 8);
  assert.equal(safeBudgets.S.canMiss, 16);

  // Target 100% handles zero denominator safely
  const hundred = computeComponentBudgets(14, 20, 100, { L: true });
  assert.equal(hundred.L.mustAttend, null);
});

test('navigation integration, APK order, zero storage, and zero simulation network requests', () => {
  assert.deepEqual(
    resolveAdjacentSwipeTarget({ currentView: 'attendance', direction: 'next' }),
    { view: 'bunk-planner', isInternalTransition: false },
  );
  assert.deepEqual(
    resolveAdjacentSwipeTarget({ currentView: 'bunk-planner', direction: 'prev' }),
    { view: 'attendance', isInternalTransition: false },
  );

  let stack = pushNavHistory([], { view: 'bunk-planner' });
  stack = pushNavHistory(stack, { view: 'settings' });
  const back = popNavHistory(stack);
  assert.deepEqual(back.entry, { view: 'bunk-planner' });

  const screenSrc = readFileSync(new URL('../screens/BunkPlannerScreen.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(screenSrc, /localStorage|sessionStorage|indexedDB|writeERP\(/);
  assert.doesNotMatch(screenSrc, /api\/erp\/bunk|api\/bunk/);
});
