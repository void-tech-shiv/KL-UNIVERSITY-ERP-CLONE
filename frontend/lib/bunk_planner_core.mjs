import {
  formatAcademicDateFull,
  getAcademicDateParts,
  parseIsoDate,
} from './scheduling_engine.mjs';

export const LTPS_PARTS = ['L', 'T', 'P', 'S'];
export const LTPS_WEIGHTS = { L: 1, T: 0.5, P: 0.5, S: 0.25 };
export const LTPS_NAMES = {
  L: 'Lecture',
  T: 'Tutorial',
  P: 'Practical',
  S: 'Skill',
};

export const TARGET_PRESETS = [75, 80, 85, 90];
export const RISKY_BUFFER_PP = 3;
export const MAX_PLANNER_RANGE_DAYS = 45;

export const RISK_STATUS = {
  WITHIN_TARGET: 'WITHIN TARGET',
  RISKY: 'RISKY',
  BELOW_TARGET: 'BELOW TARGET',
  UNKNOWN: 'UNKNOWN',
};

export const PLAN_ACTION = {
  ATTEND: 'attend',
  BUNK: 'bunk',
  UNPLANNED: 'unplanned',
};

const REFERENCE_SLOT_MAP = new Map([
  [1, { start: '7:10 AM', end: '8:00 AM' }],
  [2, { start: '8:00 AM', end: '8:50 AM' }],
  [3, { start: '9:20 AM', end: '10:10 AM' }],
  [4, { start: '10:10 AM', end: '11:00 AM' }],
  [5, { start: '11:10 AM', end: '12:00 PM' }],
  [6, { start: '12:00 PM', end: '12:50 PM' }],
  [7, { start: '1:00 PM', end: '1:50 PM' }],
  [8, { start: '1:50 PM', end: '2:40 PM' }],
  [9, { start: '2:40 PM', end: '3:30 PM' }],
  [10, { start: '3:40 PM', end: '4:20 PM' }],
  [11, { start: '4:20 PM', end: '5:30 PM' }],
]);

const WEEKDAY_NAMES_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_NAMES_FULL = {
  Mon: 'Monday',
  Tue: 'Tuesday',
  Wed: 'Wednesday',
  Thu: 'Thursday',
  Fri: 'Friday',
  Sat: 'Saturday',
  Sun: 'Sunday',
};

function pad2(n) {
  return String(Math.floor(Math.abs(n))).padStart(2, '0');
}

function normCode(value) {
  return String(value || '').trim().toUpperCase();
}

function normText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

/** Add signed days to an ISO date string ('YYYY-MM-DD') cleanly in calendar space. */
export function addDaysToIsoDate(dateIso, offsetDays) {
  const parsed = parseIsoDate(dateIso);
  if (!parsed) return dateIso;
  const dt = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + offsetDays));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/** Inclusive day count between two ISO dates ('YYYY-MM-DD'). */
export function diffIsoDaysInclusive(startIso, endIso) {
  const s = parseIsoDate(startIso);
  const e = parseIsoDate(endIso);
  if (!s || !e) return 0;
  const sMs = Date.UTC(s.year, s.month - 1, s.day);
  const eMs = Date.UTC(e.year, e.month - 1, e.day);
  return Math.floor((eMs - sMs) / 86_400_000) + 1;
}

/** Weekday short string ('Mon'..'Sun') for any validated 'YYYY-MM-DD'. */
export function getWeekdayForIsoDate(dateIso) {
  const parsed = parseIsoDate(dateIso);
  if (!parsed) return 'Mon';
  const dt = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  return WEEKDAY_NAMES_SHORT[dt.getUTCDay()];
}

/**
 * Resolve date-range preset or custom ISO range using Asia/Kolkata current date.
 */
export function resolvePlannerDateRange({
  preset = 'today',
  customStart = '',
  customEnd = '',
  nowMs = Date.now(),
} = {}) {
  const todayIso = getAcademicDateParts(nowMs).dateIso;

  let startDate = todayIso;
  let endDate = todayIso;
  let capped = false;

  if (preset === 'tomorrow') {
    startDate = addDaysToIsoDate(todayIso, 1);
    endDate = startDate;
  } else if (preset === 'next2') {
    startDate = todayIso;
    endDate = addDaysToIsoDate(todayIso, 1);
  } else if (preset === 'next3') {
    startDate = todayIso;
    endDate = addDaysToIsoDate(todayIso, 2);
  } else if (preset === 'next7') {
    startDate = todayIso;
    endDate = addDaysToIsoDate(todayIso, 6);
  } else if (preset === 'custom') {
    const s = parseIsoDate(customStart) ? customStart : todayIso;
    const e = parseIsoDate(customEnd) ? customEnd : s;
    if (s <= e) {
      startDate = s;
      endDate = e;
    } else {
      startDate = e;
      endDate = s;
    }
    const span = diffIsoDaysInclusive(startDate, endDate);
    if (span > MAX_PLANNER_RANGE_DAYS) {
      endDate = addDaysToIsoDate(startDate, MAX_PLANNER_RANGE_DAYS - 1);
      capped = true;
    }
  }

  const dates = [];
  const totalDays = Math.max(1, Math.min(MAX_PLANNER_RANGE_DAYS, diffIsoDaysInclusive(startDate, endDate)));
  for (let i = 0; i < totalDays; i += 1) {
    dates.push(addDaysToIsoDate(startDate, i));
  }

  return {
    preset,
    todayIso,
    startDate,
    endDate,
    dates,
    dayCount: dates.length,
    capped,
  };
}

/**
 * Group raw timetable slots for one weekday into chronological sessions (matching timetable_display).
 */
export function groupRawSlotsForDay(classes = [], day) {
  const sameNorm = (v) => normText(v).toLowerCase();
  const forDay = (Array.isArray(classes) ? classes : [])
    .filter((s) => s && s.day === day && Number.isSafeInteger(s.period) && s.period >= 1)
    .sort((a, b) => a.period - b.period);

  const sessions = [];
  for (const slot of forDay) {
    const last = sessions[sessions.length - 1];
    const canMerge =
      last &&
      slot.period === last.endPeriod + 1 &&
      sameNorm(last.courseCode) === sameNorm(slot.courseCode) &&
      last.component === (slot.component || null) &&
      sameNorm(last.section) === sameNorm(slot.section) &&
      sameNorm(last.room) === sameNorm(slot.room) &&
      sameNorm(last.raw) === sameNorm(slot.raw);
    if (canMerge) {
      last.endPeriod = slot.period;
      last.periodCount += 1;
      if (Number.isFinite(slot.attendanceUnits) && slot.attendanceUnits > 0) {
        last.explicitUnits = (last.explicitUnits || 0) + Number(slot.attendanceUnits);
      }
    } else {
      const explicitUnits =
        Number.isFinite(slot.attendanceUnits) && slot.attendanceUnits > 0
          ? Number(slot.attendanceUnits)
          : null;
      sessions.push({
        day: slot.day,
        startPeriod: slot.period,
        endPeriod: slot.period,
        periodCount: 1,
        explicitUnits,
        courseCode: slot.courseCode ? normCode(slot.courseCode) : null,
        component: LTPS_PARTS.includes(slot.component) ? slot.component : null,
        section: slot.section || null,
        room: slot.room || null,
        raw: String(slot.raw || ''),
        startTime: slot.startTime || null,
        endTime: slot.endTime || null,
        cancelled: Boolean(slot.cancelled),
      });
    }
  }
  return sessions;
}

/** Compute weighted totals directly from a course object without rounding. */
export function computeCourseWeightedTotals(course) {
  let attendedWeighted = 0;
  let conductedWeighted = 0;
  for (const part of LTPS_PARTS) {
    const comp = course?.components?.[part];
    if (!comp) continue;
    const w = LTPS_WEIGHTS[part];
    attendedWeighted += (Number(comp.attended) || 0) * w;
    conductedWeighted += (Number(comp.conducted) || 0) * w;
  }
  return {
    attendedWeighted,
    conductedWeighted,
    percentage: conductedWeighted > 0 ? (attendedWeighted / conductedWeighted) * 100 : null,
  };
}

/** Compute risk classification using unrounded percentage against target. */
export function classifyAttendanceRisk(percentage, target = 75, dataUnavailable = false) {
  if (dataUnavailable || percentage === null || !Number.isFinite(percentage)) {
    return RISK_STATUS.UNKNOWN;
  }
  const t = Number(target);
  if (!Number.isFinite(t) || t <= 0 || t > 100) return RISK_STATUS.UNKNOWN;
  if (percentage < t - 1e-9) return RISK_STATUS.BELOW_TARGET;
  if (percentage < t + RISKY_BUFFER_PP - 1e-9) return RISK_STATUS.RISKY;
  return RISK_STATUS.WITHIN_TARGET;
}

/**
 * Compute separate bunk budgets and recovery units per LTPS component.
 * Explicitly represents alternative single-component scenarios (not additive allowances).
 */
export function computeComponentBudgets(attendedWeighted, conductedWeighted, target = 75, activeComponents = {}) {
  const safeTarget = Math.min(100, Math.max(1, Number(target) || 75));
  const p = safeTarget / 100;
  const scenarios = {};

  for (const part of LTPS_PARTS) {
    const w = LTPS_WEIGHTS[part];
    const enrolled = Boolean(activeComponents && activeComponents[part]);
    if (conductedWeighted <= 0) {
      scenarios[part] = {
        part,
        name: LTPS_NAMES[part],
        weight: w,
        enrolled,
        canMiss: 0,
        mustAttend: null,
      };
      continue;
    }

    const canMiss = Math.max(0, Math.floor((attendedWeighted / p - conductedWeighted) / w + 1e-9));
    let mustAttend = 0;
    if (attendedWeighted / conductedWeighted < p - 1e-12) {
      if (p >= 1) {
        mustAttend = attendedWeighted >= conductedWeighted ? 0 : null;
      } else {
        mustAttend = Math.max(
          0,
          Math.ceil((p * conductedWeighted - attendedWeighted) / (w * (1 - p)) - 1e-9),
        );
      }
    }

    scenarios[part] = {
      part,
      name: LTPS_NAMES[part],
      weight: w,
      enrolled,
      canMiss,
      mustAttend,
    };
  }

  return scenarios;
}

/** Resolve timing display string and verified units for one session. */
function resolveTimingAndUnits(session, periodsInferred, instanceId, unitOverrides) {
  const periodLabel =
    session.startPeriod === session.endPeriod
      ? `S${session.startPeriod}`
      : `S${session.startPeriod}–S${session.endPeriod}`;

  let timingLabel = periodLabel;
  if (session.startTime && session.endTime) {
    timingLabel = `${session.startTime} – ${session.endTime}`;
  } else if (!periodsInferred) {
    const sRef = REFERENCE_SLOT_MAP.get(session.startPeriod);
    const eRef = REFERENCE_SLOT_MAP.get(session.endPeriod);
    if (sRef && eRef) {
      timingLabel = `${sRef.start} – ${eRef.end}`;
    }
  }

  const periodCount = Math.max(1, Number(session.periodCount) || 1);
  const overrideRaw = unitOverrides && unitOverrides[instanceId];
  let units = periodCount;
  let unitsSource = 'periods';

  if (Number.isSafeInteger(overrideRaw) && overrideRaw >= 1 && overrideRaw <= 10) {
    units = overrideRaw;
    unitsSource = 'override';
  } else if (Number.isFinite(session.explicitUnits) && session.explicitUnits > 0) {
    units = Number(session.explicitUnits);
    unitsSource = 'erp';
  } else if (Number.isFinite(session.attendanceUnits) && session.attendanceUnits > 0) {
    units = Number(session.attendanceUnits);
    unitsSource = 'erp';
  }

  return { timingLabel, periodLabel, periodCount, units, unitsSource };
}

function toSet(input) {
  if (!input) return new Set();
  if (input instanceof Set) return input;
  return new Set(Array.isArray(input) ? input : []);
}

/**
 * Generate date-grouped schedule rows across a resolved date range using strictly verified
 * course code + academic session + LTPS component matching.
 */
export function generatePlannedSchedule({
  range,
  timetable,
  attendance,
  holidays,
  cancelledSessionKeys,
  recordedSessionKeys,
  specialSchedulesByDate,
  semesterBounds,
  unitOverrides,
  nowMs = Date.now(),
}) {
  const holidaySet = toSet(holidays);
  const cancelledSet = toSet(cancelledSessionKeys);
  const recordedSet = toSet(recordedSessionKeys);
  const todayIso = range?.todayIso || getAcademicDateParts(nowMs).dateIso;

  const attCourses = Array.isArray(attendance?.courses) ? attendance.courses : [];
  const coursesByCode = new Map();
  for (const course of attCourses) {
    const code = normCode(course?.code);
    if (code) coursesByCode.set(code, course);
  }

  const sessionAligned =
    Boolean(attendance && timetable) &&
    (!attendance.academicYear ||
      !timetable.academicYear ||
      attendance.academicYear === timetable.academicYear) &&
    (!attendance.semester ||
      !timetable.semester ||
      attendance.semester === timetable.semester);

  const groupedWeekdaySessions = new Map();
  for (const dayName of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) {
    groupedWeekdaySessions.set(dayName, groupRawSlotsForDay(timetable?.classes || [], dayName));
  }

  const seenSessionKeys = new Set();
  const daysOut = [];

  for (const dateIso of range?.dates || []) {
    const weekday = getWeekdayForIsoDate(dateIso);
    const weekdayFull = DAY_NAMES_FULL[weekday] || weekday;
    const isToday = dateIso === todayIso;
    const isPastDate = dateIso < todayIso;
    const isHoliday = holidaySet.has(dateIso);
    const outsideSemester = Boolean(
      (semesterBounds?.startDate && dateIso < semesterBounds.startDate) ||
        (semesterBounds?.endDate && dateIso > semesterBounds.endDate),
    );

    const specialList =
      specialSchedulesByDate && Array.isArray(specialSchedulesByDate[dateIso])
        ? specialSchedulesByDate[dateIso]
        : null;

    let rawSessions = [];
    let scheduleSource = 'recurring_weekly';
    if (outsideSemester) {
      scheduleSource = 'outside_semester';
    } else if (isHoliday) {
      scheduleSource = 'holiday';
    } else if (specialList) {
      scheduleSource = 'special';
      rawSessions = specialList.map((s) => ({
        day: weekday,
        startPeriod: Number(s.startPeriod || s.period || 1),
        endPeriod: Number(s.endPeriod || s.period || 1),
        periodCount: Number(s.periodCount || 1),
        explicitUnits: Number.isFinite(s.attendanceUnits) ? Number(s.attendanceUnits) : null,
        courseCode: s.courseCode ? normCode(s.courseCode) : null,
        component: LTPS_PARTS.includes(s.component) ? s.component : null,
        section: s.section || null,
        room: s.room || null,
        raw: String(s.raw || ''),
        startTime: s.startTime || null,
        endTime: s.endTime || null,
        cancelled: Boolean(s.cancelled),
      }));
    } else {
      rawSessions = groupedWeekdaySessions.get(weekday) || [];
    }

    const sessions = [];
    for (const s of rawSessions) {
      const code = normCode(s.courseCode);
      const part = LTPS_PARTS.includes(s.component) ? s.component : null;
      const baseKey = `${s.day}:${s.startPeriod}:${s.endPeriod}:${code || s.raw}:${part || 'X'}`;
      const instanceId = `${dateIso}|${baseKey}`;

      // Never count the exact same scheduled session instance twice.
      if (seenSessionKeys.has(instanceId)) continue;
      seenSessionKeys.add(instanceId);

      const { timingLabel, periodLabel, periodCount, units, unitsSource } =
        resolveTimingAndUnits(s, Boolean(timetable?.periodsInferred), instanceId, unitOverrides);

      const matchedCourse = code ? coursesByCode.get(code) || null : null;
      const hasComponent = Boolean(matchedCourse && part && matchedCourse.components?.[part]);
      const attendanceMatched = Boolean(sessionAligned && matchedCourse && part);

      const isCancelled = Boolean(
        s.cancelled || cancelledSet.has(instanceId) || cancelledSet.has(baseKey),
      );
      const isRecorded = Boolean(recordedSet.has(instanceId) || recordedSet.has(baseKey));

      sessions.push({
        instanceId,
        baseKey,
        dateIso,
        weekday,
        weekdayFull,
        startPeriod: s.startPeriod,
        endPeriod: s.endPeriod,
        periodLabel,
        timingLabel,
        periodCount,
        units,
        unitsSource,
        courseCode: code || null,
        courseName: matchedCourse?.name || null,
        component: part,
        hasComponentInAttendance: hasComponent,
        attendanceMatched,
        section: s.section || null,
        room: s.room || null,
        raw: s.raw || '',
        isCancelled,
        isRecorded,
        actionable: Boolean(attendanceMatched && !isCancelled && !isRecorded && !isHoliday && !outsideSemester),
      });
    }

    sessions.sort((a, b) => a.startPeriod - b.startPeriod || (a.courseCode || '').localeCompare(b.courseCode || ''));
    const isWeekend = weekday === 'Sun' || (weekday === 'Sat' && sessions.length === 0);

    daysOut.push({
      dateIso,
      weekday,
      weekdayFull,
      dateFormatted: formatAcademicDateFull(dateIso),
      isToday,
      isPastDate,
      isWeekend,
      isHoliday,
      outsideSemester,
      scheduleSource,
      sessions,
    });
  }

  return {
    todayIso,
    sessionAligned,
    days: daysOut,
    hasRecurringOnlyNotice: Boolean(timetable && daysOut.some((d) => d.scheduleSource === 'recurring_weekly')),
  };
}

/**
 * Execute chronological multi-day LTPS attendance simulation without modifying base ERP records.
 */
export function simulateMultiDayAttendance({
  plan,
  attendance,
  target = 75,
  selections = {},
}) {
  const safeTarget = Number(target) || 75;
  const attCourses = Array.isArray(attendance?.courses) ? attendance.courses : [];
  const sessionAligned = plan?.sessionAligned !== false;

  // Initialize chronological state per normalized course code
  const subjectStates = new Map();
  let overallBaseA = 0;
  let overallBaseT = 0;

  for (const course of attCourses) {
    const code = normCode(course?.code);
    if (!code) continue;
    const base = computeCourseWeightedTotals(course);
    overallBaseA += base.attendedWeighted;
    overallBaseT += base.conductedWeighted;

    const componentsCopy = {};
    for (const part of LTPS_PARTS) {
      if (course.components?.[part]) {
        componentsCopy[part] = {
          attended: Number(course.components[part].attended) || 0,
          conducted: Number(course.components[part].conducted) || 0,
        };
      }
    }

    subjectStates.set(code, {
      courseCode: code,
      courseName: course.name || code,
      components: componentsCopy,
      baseA: base.attendedWeighted,
      baseT: base.conductedWeighted,
      basePercentage: base.percentage,
      currA: base.attendedWeighted,
      currT: base.conductedWeighted,
      attendingSessions: 0,
      bunkingSessions: 0,
      unplannedSessions: 0,
      deltaAttendedUnits: 0,
      deltaConductedUnits: 0,
    });
  }

  let plannedClasses = 0;
  let classesAttending = 0;
  let classesBunking = 0;
  let unplannedClasses = 0;

  const sessionResultsById = {};
  const dayImpacts = [];

  for (const day of plan?.days || []) {
    let dayActionable = 0;
    let dayAttending = 0;
    let dayBunking = 0;
    let dayUnplanned = 0;

    for (const session of day.sessions) {
      const code = session.courseCode;
      const part = session.component;
      const state = code ? subjectStates.get(code) : null;
      const rawAction = selections[session.instanceId];
      const action =
        rawAction === PLAN_ACTION.ATTEND || rawAction === PLAN_ACTION.BUNK
          ? rawAction
          : PLAN_ACTION.UNPLANNED;

      const beforePct = state && state.currT > 0 ? (state.currA / state.currT) * 100 : null;
      const weight = part ? LTPS_WEIGHTS[part] : 0;
      const weightedDelta = session.units * weight;

      let ifAttendPct = beforePct;
      let ifBunkPct = beforePct;
      let percentagePointImpact = null;

      if (state && weight > 0) {
        ifAttendPct =
          state.currT + weightedDelta > 0
            ? ((state.currA + weightedDelta) / (state.currT + weightedDelta)) * 100
            : null;
        ifBunkPct =
          state.currT + weightedDelta > 0
            ? (state.currA / (state.currT + weightedDelta)) * 100
            : null;
        if (beforePct !== null && ifBunkPct !== null) {
          percentagePointImpact = ifBunkPct - beforePct;
        }
      }

      if (session.actionable && state && weight > 0) {
        plannedClasses += 1;
        dayActionable += 1;

        if (action === PLAN_ACTION.ATTEND) {
          classesAttending += 1;
          dayAttending += 1;
          state.attendingSessions += 1;
          state.currA += weightedDelta;
          state.currT += weightedDelta;
          state.deltaAttendedUnits += session.units;
          state.deltaConductedUnits += session.units;
        } else if (action === PLAN_ACTION.BUNK) {
          classesBunking += 1;
          dayBunking += 1;
          state.bunkingSessions += 1;
          state.currT += weightedDelta;
          state.deltaConductedUnits += session.units;
        } else {
          unplannedClasses += 1;
          dayUnplanned += 1;
          state.unplannedSessions += 1;
        }
      }

      const afterPct = state && state.currT > 0 ? (state.currA / state.currT) * 100 : null;

      sessionResultsById[session.instanceId] = {
        action,
        currentSubjectPct: state ? state.basePercentage : null,
        beforeSessionPct: beforePct,
        ifAttendPct,
        ifBunkPct,
        afterSessionPct: afterPct,
        percentagePointImpact,
      };
    }

    // Snapshot end-of-day cumulative weighted attendance across all enrolled courses
    let dayTotalA = 0;
    let dayTotalT = 0;
    const subjectSnapshots = [];

    for (const state of subjectStates.values()) {
      dayTotalA += state.currA;
      dayTotalT += state.currT;
      const predPct = state.currT > 0 ? (state.currA / state.currT) * 100 : null;
      const deltaFromBase =
        predPct !== null && state.basePercentage !== null ? predPct - state.basePercentage : null;
      subjectSnapshots.push({
        courseCode: state.courseCode,
        courseName: state.courseName,
        predictedPct: predPct,
        deltaFromBasePp: deltaFromBase,
        riskStatus: classifyAttendanceRisk(predPct, safeTarget, !sessionAligned),
      });
    }

    const overallDayPct = dayTotalT > 0 ? (dayTotalA / dayTotalT) * 100 : null;
    const overallBasePct = overallBaseT > 0 ? (overallBaseA / overallBaseT) * 100 : null;
    dayImpacts.push({
      dateIso: day.dateIso,
      dateFormatted: day.dateFormatted,
      weekdayFull: day.weekdayFull,
      isHoliday: day.isHoliday,
      isWeekend: day.isWeekend,
      outsideSemester: day.outsideSemester,
      actionableCount: dayActionable,
      attendingCount: dayAttending,
      bunkingCount: dayBunking,
      unplannedCount: dayUnplanned,
      overallPredictedPct: overallDayPct,
      overallDeltaPp:
        overallDayPct !== null && overallBasePct !== null ? overallDayPct - overallBasePct : null,
      subjects: subjectSnapshots,
    });
  }

  let overallPredA = 0;
  let overallPredT = 0;
  let subjectsBelowTarget = 0;
  let subjectsRisky = 0;
  let subjectsWithinTarget = 0;
  const subjects = [];

  for (const state of subjectStates.values()) {
    overallPredA += state.currA;
    overallPredT += state.currT;
    const predictedPercentage = state.currT > 0 ? (state.currA / state.currT) * 100 : null;
    const changePp =
      predictedPercentage !== null && state.basePercentage !== null
        ? predictedPercentage - state.basePercentage
        : null;
    const riskStatus = classifyAttendanceRisk(predictedPercentage, safeTarget, !sessionAligned);

    if (riskStatus === RISK_STATUS.BELOW_TARGET) subjectsBelowTarget += 1;
    else if (riskStatus === RISK_STATUS.RISKY) subjectsRisky += 1;
    else if (riskStatus === RISK_STATUS.WITHIN_TARGET) subjectsWithinTarget += 1;

    const budgets = computeComponentBudgets(
      state.currA,
      state.currT,
      safeTarget,
      state.components,
    );

    subjects.push({
      courseCode: state.courseCode,
      courseName: state.courseName,
      components: state.components,
      currentAttendedWeighted: state.baseA,
      currentConductedWeighted: state.baseT,
      currentPercentage: state.basePercentage,
      predictedAttendedWeighted: state.currA,
      predictedConductedWeighted: state.currT,
      predictedPercentage,
      percentagePointChange: changePp,
      target: safeTarget,
      riskStatus,
      attendingSessions: state.attendingSessions,
      bunkingSessions: state.bunkingSessions,
      unplannedSessions: state.unplannedSessions,
      budgets,
    });
  }

  // Sort subjects showing below-target / risky / largest drop first
  subjects.sort((a, b) => {
    const rank = {
      [RISK_STATUS.BELOW_TARGET]: 0,
      [RISK_STATUS.RISKY]: 1,
      [RISK_STATUS.WITHIN_TARGET]: 2,
      [RISK_STATUS.UNKNOWN]: 3,
    };
    const rDiff = (rank[a.riskStatus] ?? 9) - (rank[b.riskStatus] ?? 9);
    if (rDiff !== 0) return rDiff;
    return (a.predictedPercentage ?? 999) - (b.predictedPercentage ?? 999);
  });

  const overallCurrentPct = overallBaseT > 0 ? (overallBaseA / overallBaseT) * 100 : null;
  const overallPredictedPct = overallPredT > 0 ? (overallPredA / overallPredT) * 100 : null;
  const overallDeltaPp =
    overallPredictedPct !== null && overallCurrentPct !== null
      ? overallPredictedPct - overallCurrentPct
      : null;

  return {
    summary: {
      plannedClasses,
      classesAttending,
      classesBunking,
      subjectsBelowTarget,
      subjectsRisky,
      subjectsWithinTarget,
      unplannedClasses,
      overallCurrentPct,
      overallPredictedPct,
      overallDeltaPp,
      overallCurrentA: overallBaseA,
      overallCurrentT: overallBaseT,
      overallPredictedA: overallPredA,
      overallPredictedT: overallPredT,
      overallRiskStatus: classifyAttendanceRisk(overallPredictedPct, safeTarget, !sessionAligned),
      overallBudgets: computeComponentBudgets(overallPredA, overallPredT, safeTarget, {
        L: true,
        T: true,
        P: true,
        S: true,
      }),
    },
    sessionResultsById,
    dayImpacts,
    subjects,
  };
}
