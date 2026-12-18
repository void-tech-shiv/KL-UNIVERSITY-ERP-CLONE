import type { Course, Part } from './calculator';
import type { TimetableClass } from './server/erp_timetable';

export type PlannerDatePreset = 'today' | 'tomorrow' | 'next2' | 'next3' | 'next7' | 'custom';
export type PlanAction = 'attend' | 'bunk' | 'unplanned';
export type AttendanceRiskStatus = 'WITHIN TARGET' | 'RISKY' | 'BELOW TARGET' | 'UNKNOWN';

export type PlannerDateRange = {
  preset: PlannerDatePreset;
  todayIso: string;
  startDate: string;
  endDate: string;
  dates: string[];
  dayCount: number;
  capped: boolean;
};

export type PlannedSessionItem = {
  instanceId: string;
  baseKey: string;
  dateIso: string;
  weekday: string;
  weekdayFull: string;
  startPeriod: number;
  endPeriod: number;
  periodLabel: string;
  timingLabel: string;
  periodCount: number;
  units: number;
  unitsSource: 'override' | 'erp' | 'periods';
  courseCode: string | null;
  courseName: string | null;
  component: Part | null;
  hasComponentInAttendance: boolean;
  attendanceMatched: boolean;
  section: string | null;
  room: string | null;
  raw: string;
  isCancelled: boolean;
  isRecorded: boolean;
  actionable: boolean;
};

export type PlannedDayGroup = {
  dateIso: string;
  weekday: string;
  weekdayFull: string;
  dateFormatted: string;
  isToday: boolean;
  isPastDate: boolean;
  isWeekend: boolean;
  isHoliday: boolean;
  outsideSemester: boolean;
  scheduleSource: 'special' | 'recurring_weekly' | 'holiday' | 'outside_semester' | 'empty';
  sessions: PlannedSessionItem[];
};

export type PlannedScheduleResult = {
  todayIso: string;
  sessionAligned: boolean;
  days: PlannedDayGroup[];
  hasRecurringOnlyNotice: boolean;
};

export type ComponentBudgetScenario = {
  part: Part;
  name: string;
  weight: number;
  enrolled: boolean;
  canMiss: number;
  mustAttend: number | null;
};

export type SessionSimulationPreview = {
  action: PlanAction;
  currentSubjectPct: number | null;
  beforeSessionPct: number | null;
  ifAttendPct: number | null;
  ifBunkPct: number | null;
  afterSessionPct: number | null;
  percentagePointImpact: number | null;
};

export type SubjectSimulationRow = {
  courseCode: string;
  courseName: string;
  components: Partial<Record<Part, { attended: number; conducted: number }>>;
  currentAttendedWeighted: number;
  currentConductedWeighted: number;
  currentPercentage: number | null;
  predictedAttendedWeighted: number;
  predictedConductedWeighted: number;
  predictedPercentage: number | null;
  percentagePointChange: number | null;
  target: number;
  riskStatus: AttendanceRiskStatus;
  attendingSessions: number;
  bunkingSessions: number;
  unplannedSessions: number;
  budgets: Record<Part, ComponentBudgetScenario>;
};

export type DayImpactSnapshot = {
  dateIso: string;
  dateFormatted: string;
  weekdayFull: string;
  isHoliday: boolean;
  isWeekend: boolean;
  outsideSemester: boolean;
  actionableCount: number;
  attendingCount: number;
  bunkingCount: number;
  unplannedCount: number;
  overallPredictedPct: number | null;
  overallDeltaPp: number | null;
  subjects: Array<{
    courseCode: string;
    courseName: string;
    predictedPct: number | null;
    deltaFromBasePp: number | null;
    riskStatus: AttendanceRiskStatus;
  }>;
};

export type MultiDaySimulationResult = {
  summary: {
    plannedClasses: number;
    classesAttending: number;
    classesBunking: number;
    subjectsBelowTarget: number;
    subjectsRisky: number;
    subjectsWithinTarget: number;
    unplannedClasses: number;
    overallCurrentPct: number | null;
    overallPredictedPct: number | null;
    overallDeltaPp: number | null;
    overallCurrentA: number;
    overallCurrentT: number;
    overallPredictedA: number;
    overallPredictedT: number;
    overallRiskStatus: AttendanceRiskStatus;
    overallBudgets: Record<Part, ComponentBudgetScenario>;
  };
  sessionResultsById: Record<string, SessionSimulationPreview>;
  dayImpacts: DayImpactSnapshot[];
  subjects: SubjectSimulationRow[];
};

export declare const LTPS_PARTS: readonly Part[];
export declare const LTPS_WEIGHTS: Record<Part, number>;
export declare const LTPS_NAMES: Record<Part, string>;
export declare const TARGET_PRESETS: readonly number[];
export declare const RISKY_BUFFER_PP: number;
export declare const MAX_PLANNER_RANGE_DAYS: number;

export declare const RISK_STATUS: {
  WITHIN_TARGET: 'WITHIN TARGET';
  RISKY: 'RISKY';
  BELOW_TARGET: 'BELOW TARGET';
  UNKNOWN: 'UNKNOWN';
};

export declare const PLAN_ACTION: {
  ATTEND: 'attend';
  BUNK: 'bunk';
  UNPLANNED: 'unplanned';
};

export declare function addDaysToIsoDate(dateIso: string, offsetDays: number): string;
export declare function diffIsoDaysInclusive(startIso: string, endIso: string): number;
export declare function getWeekdayForIsoDate(dateIso: string): string;
export declare function resolvePlannerDateRange(input?: {
  preset?: PlannerDatePreset;
  customStart?: string;
  customEnd?: string;
  nowMs?: number;
}): PlannerDateRange;

export declare function computeCourseWeightedTotals(course: Course): {
  attendedWeighted: number;
  conductedWeighted: number;
  percentage: number | null;
};

export declare function classifyAttendanceRisk(
  percentage: number | null,
  target?: number,
  dataUnavailable?: boolean,
): AttendanceRiskStatus;

export declare function computeComponentBudgets(
  attendedWeighted: number,
  conductedWeighted: number,
  target?: number,
  activeComponents?: Partial<Record<Part, unknown>>,
): Record<Part, ComponentBudgetScenario>;

export declare function generatePlannedSchedule(input: {
  range: PlannerDateRange;
  timetable: {
    academicYear?: string;
    semester?: string;
    days: readonly string[];
    classes: readonly (TimetableClass & { attendanceUnits?: number; startTime?: string; endTime?: string; cancelled?: boolean })[];
    periodsInferred: boolean;
  } | null;
  attendance: {
    academicYear?: string;
    semester?: string;
    courses: readonly Course[];
  } | null;
  holidays?: readonly string[] | ReadonlySet<string>;
  cancelledSessionKeys?: readonly string[] | ReadonlySet<string>;
  recordedSessionKeys?: readonly string[] | ReadonlySet<string>;
  specialSchedulesByDate?: Readonly<Record<string, readonly Record<string, unknown>[]>>;
  semesterBounds?: { startDate?: string; endDate?: string };
  unitOverrides?: Readonly<Record<string, number>>;
  nowMs?: number;
}): PlannedScheduleResult;

export declare function simulateMultiDayAttendance(input: {
  plan: PlannedScheduleResult;
  attendance: { academicYear?: string; semester?: string; courses: readonly Course[] } | null;
  target?: number;
  selections?: Readonly<Record<string, PlanAction>>;
}): MultiDaySimulationResult;
