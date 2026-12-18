export type ScheduleStatus =
  | 'UPCOMING'
  | 'TODAY'
  | 'STARTING_SOON'
  | 'ONGOING'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'TIME_UNAVAILABLE';

export type ScheduleTone =
  | 'upcoming'
  | 'today'
  | 'starting-soon'
  | 'ongoing'
  | 'completed'
  | 'cancelled'
  | 'unavailable';

export const ACADEMIC_TIMEZONE: 'Asia/Kolkata';
export const IST_OFFSET_MS: number;
export const STARTING_SOON_WINDOW_MS: number;

export const SCHEDULE_STATUS: {
  readonly UPCOMING: 'UPCOMING';
  readonly TODAY: 'TODAY';
  readonly STARTING_SOON: 'STARTING_SOON';
  readonly ONGOING: 'ONGOING';
  readonly COMPLETED: 'COMPLETED';
  readonly CANCELLED: 'CANCELLED';
  readonly TIME_UNAVAILABLE: 'TIME_UNAVAILABLE';
};

export interface AcademicDateParts {
  year: number;
  month: number;
  day: number;
  hour24: number;
  minute: number;
  second: number;
  weekday: string;
  dateIso: string;
  totalMinutes: number;
  nextMidnightMs: number;
}

export interface VerifiedExamSlotMapping {
  slot: string;
  startTime: string;
  endTime: string;
  examType?: string;
  semester?: string;
  academicYear?: string;
}

export interface ExamSchedulableInput {
  refId: string;
  examDate: string;
  examType: string;
  examSlot: string;
  courseCode: string;
  roomNo: string;
  startTime?: string | null;
  endTime?: string | null;
  cancelled?: boolean;
  semester?: string;
  academicYear?: string;
}

export interface EvaluatedExamItem<T extends ExamSchedulableInput = ExamSchedulableInput> {
  exam: T;
  startMs: number | null;
  endMs: number | null;
  startTime: string | null;
  endTime: string | null;
  durationMinutes: number | null;
  durationLabel: string | null;
  timeRangeLabel: string;
  dateFormatted: string;
  status: ScheduleStatus;
  label: string;
  countdown: string;
  tone: ScheduleTone;
}

export interface ExamScheduleEvaluation<T extends ExamSchedulableInput = ExamSchedulableInput> {
  todayIso: string;
  items: EvaluatedExamItem<T>[];
  todayExams: EvaluatedExamItem<T>[];
  ongoingExams: EvaluatedExamItem<T>[];
  upcomingExams: EvaluatedExamItem<T>[];
  completedExams: EvaluatedExamItem<T>[];
  currentExam: EvaluatedExamItem<T> | null;
  nextExam: EvaluatedExamItem<T> | null;
  summary: {
    total: number;
    upcomingCount: number;
    todayCount: number;
    ongoingCount: number;
    completedCount: number;
    cancelledCount: number;
    timeUnavailableTodayCount: number;
  };
}

export type ExamSmartFilter = 'all' | 'today' | 'upcoming' | 'ongoing' | 'completed';

export interface ClassSchedulableInput {
  day: string;
  startPeriod: number;
  endPeriod: number;
  periodCount: number;
  courseCode: string | null;
  component: 'L' | 'T' | 'P' | 'S' | null;
  section: string | null;
  room: string | null;
  raw: string;
  startTime?: string | null;
  endTime?: string | null;
  cancelled?: boolean;
}

export interface EvaluatedClassItem<T extends ClassSchedulableInput = ClassSchedulableInput> {
  session: T;
  sessionKey: string;
  startMs: number | null;
  endMs: number | null;
  startTime: string | null;
  endTime: string | null;
  timeRangeLabel: string | null;
  durationMinutes: number | null;
  status: ScheduleStatus;
  label: string;
  countdown: string;
  tone: ScheduleTone;
  isOverlapping: boolean;
}

export interface DailyClassEvaluation<T extends ClassSchedulableInput = ClassSchedulableInput> {
  todayIso: string;
  todayWeekday: string;
  classes: EvaluatedClassItem<T>[];
  currentClass: EvaluatedClassItem<T> | null;
  currentClasses: EvaluatedClassItem<T>[];
  nextClass: EvaluatedClassItem<T> | null;
  remainingClasses: EvaluatedClassItem<T>[];
  completedClasses: EvaluatedClassItem<T>[];
  allCompleted: boolean;
  noClassesToday: boolean;
}

export function getAcademicDateParts(nowMs?: number): AcademicDateParts;
export function parseIsoDate(dateIso: string): { year: number; month: number; day: number } | null;
export function parseClockTimeMinutes(clockStr: string): number | null;
export function formatMinutes12h(totalMinutes: number): string;
export function parseTimeRangeText(text: string): {
  startMinutes: number;
  endMinutes: number;
  startTime: string;
  endTime: string;
  durationMinutes: number;
} | null;
export function academicDateAndMinutesToMs(dateIso: string, minutesFromMidnight: number): number | null;
export function resolveAcademicEventBoundsMs(
  dateIso: string,
  startClockStr: string,
  endClockStr: string,
): {
  startMs: number;
  endMs: number;
  durationMinutes: number;
  startTime: string;
  endTime: string;
} | null;
export function formatAcademicDateFull(dateIso: string): string;
export function formatAcademicDateShortParts(dateIso: string): {
  day: string;
  monthYear: string;
  full: string;
};
export function formatDurationLabel(minutes: number): string;
export function classifyScheduleInterval(input: {
  dateIso: string;
  startMs?: number | null;
  endMs?: number | null;
  nowMs?: number;
  cancelled?: boolean;
  startingSoonWindowMs?: number;
}): {
  status: ScheduleStatus;
  label: string;
  countdown: string;
  tone: ScheduleTone;
};
export function normalizeExamSlotKey(slot: string): string;
export function resolveVerifiedExamTiming(
  exam: ExamSchedulableInput,
  verifiedMappings?: readonly VerifiedExamSlotMapping[],
): {
  startMs: number;
  endMs: number;
  durationMinutes: number;
  startTime: string;
  endTime: string;
} | null;
export function classifyExamItem<T extends ExamSchedulableInput>(
  exam: T,
  nowMs?: number,
  verifiedMappings?: readonly VerifiedExamSlotMapping[],
): EvaluatedExamItem<T>;
export function evaluateExamSchedule<T extends ExamSchedulableInput>(
  exams?: readonly T[],
  nowMs?: number,
  verifiedMappings?: readonly VerifiedExamSlotMapping[],
): ExamScheduleEvaluation<T>;
export function filterAndSortExams<T extends ExamSchedulableInput>(
  evaluation: ExamScheduleEvaluation<T>,
  filterKey?: ExamSmartFilter,
): EvaluatedExamItem<T>[];
export function evaluateDailyClasses<T extends ClassSchedulableInput>(input: {
  sessions?: readonly T[];
  referenceSlots?: readonly { readonly slot: number; readonly start: string; readonly end: string }[];
  periodsInferred?: boolean;
  nowMs?: number;
  cancelledKeys?: ReadonlySet<string> | null;
}): DailyClassEvaluation<T>;
export type ExamDateStatus = 'TODAY' | 'UPCOMING' | 'PAST';
export type ExamDateFilter = 'all' | 'today' | 'upcoming' | 'past';

export interface DateEvaluatedExamItem<T extends ExamSchedulableInput = ExamSchedulableInput> {
  exam: T;
  status: ExamDateStatus;
  label: 'Today' | 'Upcoming' | 'Past';
  tone: 'today' | 'upcoming' | 'past';
  dateFormatted: string;
}

export interface ExamDateEvaluation<T extends ExamSchedulableInput = ExamSchedulableInput> {
  todayIso: string;
  items: DateEvaluatedExamItem<T>[];
  todayExams: DateEvaluatedExamItem<T>[];
  upcomingExams: DateEvaluatedExamItem<T>[];
  pastExams: DateEvaluatedExamItem<T>[];
  nextUpcomingExam: DateEvaluatedExamItem<T> | null;
  summary: {
    todayCount: number;
    upcomingCount: number;
    pastCount: number;
    total: number;
  };
}

export function classifyExamDateOnly(
  exam: ExamSchedulableInput,
  nowMs?: number,
): {
  status: ExamDateStatus;
  label: 'Today' | 'Upcoming' | 'Past';
  tone: 'today' | 'upcoming' | 'past';
  dateFormatted: string;
};
export function evaluateExamSeatingByDate<T extends ExamSchedulableInput>(
  exams?: readonly T[],
  nowMs?: number,
): ExamDateEvaluation<T>;
export function filterExamSeatingByDate<T extends ExamSchedulableInput>(
  evaluation: ExamDateEvaluation<T>,
  filterKey?: ExamDateFilter,
): DateEvaluatedExamItem<T>[];

export function computeNextScheduleBoundaryMs(input: {
  exams?: readonly { startMs: number | null; endMs: number | null }[];
  classes?: readonly { startMs: number | null; endMs: number | null }[];
  nowMs?: number;
}): number;
