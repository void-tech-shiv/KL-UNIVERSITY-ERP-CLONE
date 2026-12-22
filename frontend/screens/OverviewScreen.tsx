'use client';

import { CACHE_FRESHNESS_MS, CACHE_RETENTION_MS } from '../lib/client/cache_policy';
import { dashboardJsonFetch } from '../lib/client/sessionExpiry';
import {
  fetchWithErpCache,
  findCachedMemoryEntriesByPrefix,
  getCacheSyncMeta,
} from '../lib/client/erp_memory_cache';
import { formatCourseTitle, formatGreetingName } from '../lib/text_format';
import type { InternalMarksResponse } from '../lib/internal_marks_types';
import { useVisibleMinuteClock } from '../lib/client/use_visible_clock';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildCourseNames } from '../lib/course_catalog';


import {
  ArrowRight, BookOpen, CalendarDays, ChevronDown, ChevronUp, ClipboardList,
  Clock3, Eye, EyeOff, GraduationCap, Target, Ticket,
} from 'lucide-react';
import { fmt, PARTS, projection, totals, type Course, type Part } from '../lib/calculator';
import {
  DAY_NAMES, groupTimetableSessions, REFERENCE_SLOT_TIMES,
  sessionReferenceTime, type ClassSession, type TimetableSlot,
} from '../lib/timetable_display';
import {
  computeNextScheduleBoundaryMs,
  evaluateDailyClasses,
  evaluateExamSeatingByDate,
  getAcademicDateParts,
} from '../lib/schedule_engine';
import { EmptyState } from '../components/EmptyState';
import type { ExamSeatItem } from '../components/ExamCard';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { SponsoredAdSlot } from '../components/SponsoredAdSlot';
import { StatusBadge } from '../components/ui/StatusBadge';
import type { PublicAdItem } from '../lib/client/cloud_sync';
import { attendanceTone } from '../components/SubjectProgressCard';
import {
  mapScheduleStatusToClassLiveStatus,
  TimetableCard,
} from '../components/TimetableCard';

type Terms = { years: string[]; semesters: string[] };
type Snapshot = {
  academicYear: string;
  semester: string;
  courses: Course[];
  savedAt: string;
  cached: boolean;
};
export type TimetablePayload = {
  source: 'erp';
  academicYear: string;
  semester: string;
  periods: number[];
  days: string[];
  classes: TimetableSlot[];
  periodsInferred: boolean;
};
export type OverviewTimetableCache = { key: string; value: TimetablePayload; loadedAt: number };
type TimetableOptions = {
  years: { value: string; label: string }[];
  semesters: { value: string; label: string }[];
};
type View = 'attendance' | 'bunk-planner' | 'internals' | 'cgpa' | 'seating' | 'timetable' | 'settings';
type Props = {
  studentId: string;
  sessionOnline?: boolean;
  nickname: string;
  studentName?: string;
  showCgpa: boolean;
  onCgpaVisibilityChange: (value: boolean) => void;
  terms: Terms | null;
  year: string;
  semester: string;
  target?: number;
  onTargetChange?: (next: number) => void;
  autoLoadCurrentSession: boolean;
  cachedTimetable: OverviewTimetableCache | null;
  onTimetableLoaded: (next: OverviewTimetableCache) => void;
  cachedSeating?: ExamSeatItem[] | null;
  onSeatingLoaded?: (records: ExamSeatItem[]) => void;
  attendance: Snapshot | null;
  attendanceBusy: boolean;
  attendanceError: string;
  refreshSignal?: number;
  onRefreshAttendance: () => Promise<void>;
  onInspectSubject?: (courseCode: string) => void;
  onNavigate: (view: View) => void;
  ads?: readonly PublicAdItem[];
};

async function getJson(path: string, signal?: AbortSignal): Promise<unknown> {
  return dashboardJsonFetch<unknown>(path, { signal }, 'ERP request failed.');
}

function isOptions(v: unknown): v is TimetableOptions {
  if (!v || typeof v !== 'object') return false;
  const o = v as Partial<TimetableOptions>;
  return [o.years, o.semesters].every(
    (list) =>
      Array.isArray(list) &&
      list.length > 0 &&
      list.length <= 60 &&
      list.every(
        (item) =>
          item &&
          typeof item.value === 'string' &&
          /^\d{1,3}$/.test(item.value) &&
          typeof item.label === 'string' &&
          item.label.length <= 60,
      ),
  );
}

function isTimetable(v: unknown, year: string, semester: string): v is TimetablePayload {
  if (!v || typeof v !== 'object') return false;
  const t = v as Partial<TimetablePayload>;
  return (
    t.source === 'erp' &&
    t.academicYear === year &&
    t.semester === semester &&
    Array.isArray(t.days) &&
    t.days.length <= 7 &&
    t.days.every((d) => typeof d === 'string' && Object.hasOwn(DAY_NAMES, d)) &&
    Array.isArray(t.periods) &&
    t.periods.length >= 3 &&
    t.periods.length <= 32 &&
    t.periods.every((p) => Number.isSafeInteger(p) && p >= 1 && p <= 32) &&
    typeof t.periodsInferred === 'boolean' &&
    Array.isArray(t.classes) &&
    t.classes.length <= 220 &&
    t.classes.every(
      (slot) =>
        slot &&
        typeof slot.day === 'string' &&
        t.days!.includes(slot.day) &&
        Number.isSafeInteger(slot.period) &&
        t.periods!.includes(slot.period) &&
        typeof slot.raw === 'string' &&
        slot.raw.length <= 280,
    )
  );
}

function isSeatingRecords(v: unknown): v is { source: 'erp'; records: ExamSeatItem[] } {
  if (!v || typeof v !== 'object') return false;
  const r = v as { source?: unknown; records?: unknown };
  if (r.source !== 'erp' || !Array.isArray(r.records) || r.records.length > 300) return false;
  return r.records.every((item: unknown) => {
    if (!item || typeof item !== 'object') return false;
    const s = item as Record<string, unknown>;
    return (
      ['refId', 'examDate', 'examType', 'examSlot', 'courseCode', 'roomNo'].every(
        (k) => typeof s[k] === 'string' && Boolean(s[k]) && (s[k] as string).length <= 100,
      ) && /^\d{4}-\d{2}-\d{2}$/.test(s.examDate as string)
    );
  });
}

function greeting(hour: number): string {
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

function resolveSubjectName(
  code: string | null | undefined,
  fallbackRaw: string,
  courseNames: ReadonlyMap<string, string>,
): string {
  if (!code) return fallbackRaw;
  return courseNames.get(code.trim().toUpperCase()) || code;
}

export default memo(function OverviewScreen({
  studentId,
  sessionOnline = true,
  terms,
  year,
  semester,
  nickname,
  studentName = '',
  showCgpa,
  onCgpaVisibilityChange,
  target = 75,
  onTargetChange,
  autoLoadCurrentSession,
  cachedTimetable,
  onTimetableLoaded,
  cachedSeating = null,
  onSeatingLoaded,
  attendance,
  attendanceBusy,
  attendanceError,
  refreshSignal = 0,
  onRefreshAttendance,
  onInspectSubject,
  onNavigate,
  ads = [],
}: Props) {
  const [showCompletedClasses, setShowCompletedClasses] = useState(false);
  const [nextBoundaryMs, setNextBoundaryMs] = useState<number | null>(null);
  const now = useVisibleMinuteClock(studentId, nextBoundaryMs);
  const [timetable, setTimetable] = useState<{ key: string; value: TimetablePayload } | null>(null);
  const [loadingTimetable, setLoadingTimetable] = useState(false);
  const [timetableError, setTimetableError] = useState('');
  const [autoCompleteKey, setAutoCompleteKey] = useState('');
  const autoStarted = useRef(new Set<string>());
  const refreshInFlight = useRef(false);
  const cgpaVisible=showCgpa;
  const [cgpa, setCgpa] = useState<number | null>(null);
  const [cgpaLoading, setCgpaLoading] = useState(false);
  const [cgpaError, setCgpaError] = useState('');
  const [seating, setSeating] = useState<ExamSeatItem[] | null>(cachedSeating);
  const [seatingLoaded, setSeatingLoaded] = useState(Boolean(cachedSeating));
  const [plannerPart, setPlannerPart] = useState<Part>('L');
  const [localTarget, setLocalTarget] = useState(target);

  useEffect(() => {
    setLocalTarget(target);
  }, [target]);

  const currentKey = year + '|' + semester;
  const shownAttendance=attendance&&attendance.academicYear===year&&
    attendance.semester===semester?attendance:null;

  const courseTotalsList = useMemo(() => {
    if (!shownAttendance) return [];
    return shownAttendance.courses.map((course) => ({ course, summary: totals(course) }));
  }, [shownAttendance]);

  const attendanceTotals = useMemo(() => {
    if (!shownAttendance) return null;
    const attended = courseTotalsList.reduce((sum, item) => sum + item.summary.a, 0);
    const conducted = courseTotalsList.reduce((sum, item) => sum + item.summary.t, 0);
    return {
      percent: conducted ? (attended / conducted) * 100 : null,
      subjects: courseTotalsList.length,
      attended,
      conducted,
    };
  }, [shownAttendance, courseTotalsList]);

  const sortedCourses = useMemo(() => {
    if (!courseTotalsList.length) return [];
    return [...courseTotalsList]
      .sort((a, b) => (a.summary.percentage ?? -1) - (b.summary.percentage ?? -1))
      .map((item) => item.course);
  }, [courseTotalsList]);

  const coursesBelowTarget = useMemo(
    () =>
      courseTotalsList
        .filter((item) => item.summary.percentage !== null && item.summary.percentage < localTarget)
        .sort((a, b) => (a.summary.percentage ?? -1) - (b.summary.percentage ?? -1))
        .map((item) => item.course),
    [courseTotalsList, localTarget],
  );

  const courseNames = useMemo(
    () => buildCourseNames(shownAttendance?.courses || []),
    [shownAttendance],
  );

  const nowMs = now ? now.getTime() : Date.now();
  const academicClock = useMemo(() => getAcademicDateParts(nowMs), [nowMs]);
  const localDay = now ? academicClock.weekday : null;
  const liveTimetable =
    timetable?.key === currentKey
      ? timetable.value
      : cachedTimetable?.key === currentKey
        ? cachedTimetable.value
        : null;
  const todaySessions = useMemo(
    () => (localDay && liveTimetable ? groupTimetableSessions(liveTimetable.classes,localDay) : []),
    [localDay, liveTimetable],
  );

  const classEvaluation = useMemo(
    () =>
      evaluateDailyClasses({
        sessions: todaySessions,
        referenceSlots: REFERENCE_SLOT_TIMES,
        periodsInferred: Boolean(liveTimetable?.periodsInferred),
        nowMs,
      }),
    [todaySessions, liveTimetable?.periodsInferred, nowMs],
  );

  const currentClass = classEvaluation.currentClass;
  const nextClassItem = classEvaluation.nextClass;
  const remainingClassCount = classEvaluation.remainingClasses.length;

  const examEvaluation = useMemo(
    () => evaluateExamSeatingByDate(seating || [], nowMs),
    [seating, nowMs],
  );
  const todayExamItem = examEvaluation.todayExams[0] || null;
  const nextUpcomingExam = examEvaluation.nextUpcomingExam;

  useEffect(() => {
    const boundary = computeNextScheduleBoundaryMs({
      classes: classEvaluation.classes,
      nowMs,
    });
    setNextBoundaryMs(boundary);
  }, [classEvaluation.classes, nowMs]);

  const classEvalByKey = useMemo(() => {
    const m = new Map<string, (typeof classEvaluation.classes)[number]>();
    for (const c of classEvaluation.classes) m.set(c.sessionKey, c);
    return m;
  }, [classEvaluation.classes]);

  const canSync=Boolean(year&&semester&&terms?.years.includes(year)&&
    terms?.semesters.includes(semester));
  const overviewBusy = attendanceBusy || loadingTimetable || cgpaLoading;
  const readyForCGPA=!autoLoadCurrentSession||!canSync||autoCompleteKey===currentKey;

  const refreshOverview = useCallback(async () => {
    if (!canSync || refreshInFlight.current || attendanceBusy) return;
    refreshInFlight.current = true;
    const requestedKey = currentKey;
    setTimetableError('');
    setLoadingTimetable(true);
    try {
      // Sequential requests avoid concurrent upstream ERP session/cookie rotations.
      // A failed attendance request does not prevent the timetable being loaded.
      await onRefreshAttendance();
      const rawOptions = await fetchWithErpCache<unknown>(
        'timetable:terms',
        (innerSignal) => getJson('/api/erp/timetable/terms', innerSignal),
        {
          staleTimeMs: CACHE_FRESHNESS_MS.timetableTerms,
          maxAgeMs: CACHE_RETENTION_MS.timetableTerms,
        },
      );
      if (!isOptions(rawOptions)) throw new Error('ERP returned invalid timetable session options.');
      const y = rawOptions.years.find((x) => x.label === year);
      const s = rawOptions.semesters.find((x) => x.label === semester);
      if (!y || !s) throw new Error('This academic session is not available in ERP timetable.');
      const params = new URLSearchParams({ year: y.value, semester: s.value });
      const result = await fetchWithErpCache<unknown>(
        `timetable:grid:${y.value}:${s.value}`,
        (innerSignal) => getJson('/api/erp/timetable?' + params.toString(), innerSignal),
        {
          staleTimeMs: CACHE_FRESHNESS_MS.timetable,
          maxAgeMs: CACHE_RETENTION_MS.timetable,
        },
      );
      if (!isTimetable(result, year, semester))
        throw new Error('ERP returned an invalid timetable for the selected semester.');
      const meta = getCacheSyncMeta(`timetable:grid:${y.value}:${s.value}`, CACHE_FRESHNESS_MS.timetable);
      const nextCache = { key: requestedKey, value: result, loadedAt: meta?.cachedAt || Date.now() };
      setTimetable(nextCache);
      onTimetableLoaded(nextCache);
    } catch (error) {
      setTimetableError(error instanceof Error ? error.message : 'Unable to retrieve timetable.');
    } finally {
      refreshInFlight.current = false;
      setAutoCompleteKey(requestedKey);
      setLoadingTimetable(false);
    }
  }, [canSync, attendanceBusy, currentKey, year, semester, onRefreshAttendance, onTimetableLoaded]);

  useEffect(() => {
    if(!autoLoadCurrentSession||!canSync||attendanceBusy||
      refreshInFlight.current||autoStarted.current.has(currentKey))return;
    autoStarted.current.add(currentKey);
    const freshTimetable=cachedTimetable?.key===currentKey&&
      Date.now()-cachedTimetable.loadedAt<CACHE_FRESHNESS_MS.timetable;
    const freshAttendance=shownAttendance&&!shownAttendance.cached&&
      Date.now()-new Date(shownAttendance.savedAt).getTime()<CACHE_FRESHNESS_MS.attendance;
    if (freshTimetable && freshAttendance) {
      setAutoCompleteKey(currentKey);
      return;
    }
    void refreshOverview();
  }, [
    autoLoadCurrentSession,
    canSync,
    attendanceBusy,
    currentKey,
    cachedTimetable,
    shownAttendance,
    refreshOverview,
  ]);

  const lastHandledRefreshSignal = useRef(refreshSignal);
  useEffect(() => {
    if (refreshSignal > 0 && refreshSignal !== lastHandledRefreshSignal.current) {
      lastHandledRefreshSignal.current = refreshSignal;
      void refreshOverview();
    }
  }, [refreshSignal, refreshOverview]);

  const awaitingTerms = attendanceBusy && !terms;

  useEffect(() => {
    if(!cgpaVisible||!readyForCGPA)return;
    if (!sessionOnline || awaitingTerms) return;
    const controller = new AbortController();
    async function fetchCGPA() {
      setCgpa(null);
      setCgpaError('');
      setCgpaLoading(true);
      try {
        const raw = await fetchWithErpCache<unknown>(
          'erp:cgpa',
          (innerSignal) => getJson('/api/erp/cgpa', innerSignal),
          {
            staleTimeMs: CACHE_FRESHNESS_MS.cgpa,
            maxAgeMs: CACHE_RETENTION_MS.cgpa,
            signal: controller.signal,
          },
        );
        const v =
          raw && typeof raw === 'object' && 'source' in raw && 'cgpa' in raw
            ? (raw as { source: unknown; cgpa: unknown })
            : null;
        if (
          v?.source !== 'erp' ||
          typeof v.cgpa !== 'number' ||
          !Number.isFinite(v.cgpa) ||
          v.cgpa < 0 ||
          v.cgpa > 10
        )
          throw new Error('ERP returned an invalid CGPA.');
        if (!controller.signal.aborted) setCgpa(v.cgpa);
      } catch (error) {
        if (!controller.signal.aborted)
          setCgpaError(error instanceof Error ? error.message : 'Unable to load CGPA.');
      } finally {
        if (!controller.signal.aborted) setCgpaLoading(false);
      }
    }
    void fetchCGPA();
    return () => controller.abort();
  }, [cgpaVisible, readyForCGPA, studentId, awaitingTerms, sessionOnline]);

  const onSeatingLoadedRef = useRef(onSeatingLoaded);
  onSeatingLoadedRef.current = onSeatingLoaded;

  useEffect(() => {
    if (!sessionOnline || !readyForCGPA || cgpaLoading || seatingLoaded) return;
    const controller = new AbortController();
    void fetchWithErpCache<unknown>(
      'erp:seating',
      (innerSignal) => getJson('/api/erp/seating', innerSignal),
      {
        staleTimeMs: CACHE_FRESHNESS_MS.seating,
        maxAgeMs: CACHE_RETENTION_MS.seating,
        signal: controller.signal,
      },
    )
      .then((raw) => {
        if (controller.signal.aborted) return;
        if (isSeatingRecords(raw)) {
          setSeating(raw.records);
          setSeatingLoaded(true);
          onSeatingLoadedRef.current?.(raw.records);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setSeatingLoaded(true);
      });
    return () => controller.abort();
  }, [sessionOnline, readyForCGPA, cgpaLoading, seatingLoaded]);

  function toggleCGPA() {
    if (cgpaVisible) {
      setCgpa(null);
      setCgpaError('');
      setCgpaLoading(false);
    }
    onCgpaVisibilityChange(!cgpaVisible);
  }

  const attendancePct = attendanceTotals?.percent ?? null;
  const attendanceStatusLabel =
    attendancePct === null
      ? 'Not synced'
      : attendancePct >= localTarget
        ? 'Above target'
        : attendancePct >= localTarget - 10
          ? 'Borderline'
          : 'Needs attention';
  const attendanceStatusTone =
    attendancePct === null
      ? 'neutral'
      : attendancePct >= localTarget
        ? 'success'
        : attendancePct >= localTarget - 10
          ? 'warning'
          : 'danger';

  const plan = projection(
    attendanceTotals?.attended || 0,
    attendanceTotals?.conducted || 0,
    localTarget,
    'L',
  );

  const deltaPoints =
    attendancePct !== null ? Math.abs(attendancePct - localTarget).toFixed(2) : null;
  const formattedDateLine = now
    ? new Intl.DateTimeFormat('en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
      }).format(now)
    : 'Academic Workspace';

  const hasBelowTarget = coursesBelowTarget.length > 0;
  const attentionRows = (hasBelowTarget ? coursesBelowTarget : sortedCourses).slice(0, 5);
  const measuredCourseCount = sortedCourses.filter(
    (c) => totals(c).percentage !== null,
  ).length;
  const missingAttendanceCount = sortedCourses.length - measuredCourseCount;

  const cachedMarksSummary = useMemo(() => {
    const entries = findCachedMemoryEntriesByPrefix<InternalMarksResponse>('internal-marks:report:');
    if (!entries.length) return null;
    const latest = entries[entries.length - 1]?.data;
    if (!latest || !Array.isArray(latest.courses)) return null;
    let totalComponents = 0;
    let publishedComponents = 0;
    for (const c of latest.courses) {
      for (const comp of c.evaluationComponents || []) {
        totalComponents += 1;
        if (comp.obtainedMarks !== null && comp.obtainedMarks !== undefined) {
          publishedComponents += 1;
        }
      }
    }
    return {
      subjects: latest.courses.length,
      totalComponents,
      publishedComponents,
    };
  }, [year, semester, attendanceBusy]);

  const evaluatedToday = useMemo(() => {
    return todaySessions.map((item) => {
      const sessionKey = `${item.day}:${item.startPeriod}:${item.endPeriod}:${item.courseCode || item.raw}`;
      const evalItem = classEvalByKey.get(sessionKey);
      return { item, sessionKey, evalItem };
    });
  }, [todaySessions, classEvalByKey]);

  const activeOrUnresolvedClasses = useMemo(
    () => evaluatedToday.filter((entry) => entry.evalItem?.status !== 'COMPLETED'),
    [evaluatedToday],
  );
  const completedClasses = useMemo(
    () => evaluatedToday.filter((entry) => entry.evalItem?.status === 'COMPLETED'),
    [evaluatedToday],
  );
  const visibleScheduleRows = useMemo(() => {
    if (showCompletedClasses || activeOrUnresolvedClasses.length === 0) {
      return (showCompletedClasses ? [...activeOrUnresolvedClasses, ...completedClasses] : activeOrUnresolvedClasses).slice(0, 6);
    }
    return activeOrUnresolvedClasses.slice(0, 5);
  }, [showCompletedClasses, activeOrUnresolvedClasses, completedClasses]);

  const displayGreetingName = formatGreetingName(nickname, studentName);

  const recentUpdates: Array<{
    id: string;
    title: string;
    detail: string;
    targetTab: 'attendance' | 'seating' | 'timetable' | 'internals';
  }> = [];
  if (todayExamItem) {
    recentUpdates.push({
      id: 'exam-today',
      title: `Exam today: ${formatCourseTitle(resolveSubjectName(todayExamItem.exam.courseCode, todayExamItem.exam.courseCode, courseNames))}`,
      detail: `${todayExamItem.exam.examSlot.toUpperCase()} · Room ${todayExamItem.exam.roomNo}`,
      targetTab: 'seating',
    });
  } else if (nextUpcomingExam) {
    recentUpdates.push({
      id: 'exam-upcoming',
      title: `Upcoming exam: ${formatCourseTitle(resolveSubjectName(nextUpcomingExam.exam.courseCode, nextUpcomingExam.exam.courseCode, courseNames))}`,
      detail: `${nextUpcomingExam.dateFormatted} · Room ${nextUpcomingExam.exam.roomNo}`,
      targetTab: 'seating',
    });
  }
  if (coursesBelowTarget.length > 0) {
    const lowest = coursesBelowTarget[0];
    recentUpdates.push({
      id: 'att-alert',
      title: `${coursesBelowTarget.length} ${coursesBelowTarget.length === 1 ? 'subject requires' : 'subjects require'} attendance focus`,
      detail: `${formatCourseTitle(lowest.name)} is currently at ${fmt(totals(lowest).percentage)}.`,
      targetTab: 'attendance',
    });
  }
  if (currentClass) {
    recentUpdates.push({
      id: 'class-live',
      title: `In progress: ${formatCourseTitle(resolveSubjectName(currentClass.session.courseCode, currentClass.session.raw, courseNames))}`,
      detail: `${currentClass.timeRangeLabel || 'Live session'}${currentClass.session.room ? ` · Room ${currentClass.session.room}` : ''}`,
      targetTab: 'timetable',
    });
  } else if (nextClassItem) {
    recentUpdates.push({
      id: 'class-next',
      title: `Next up: ${formatCourseTitle(resolveSubjectName(nextClassItem.session.courseCode, nextClassItem.session.raw, courseNames))}`,
      detail: `${nextClassItem.countdown}${nextClassItem.session.room ? ` · Room ${nextClassItem.session.room}` : ''}`,
      targetTab: 'timetable',
    });
  }

  return (
    <div className="at-ov-v10">
      {/* SECTION A — Compact Personalized Header */}
      <header className="at-ov-v10-header">
        <div>
          <h1>
            {now ? greeting(now.getHours()) : 'Welcome back'}, {displayGreetingName}.
          </h1>
          <p>{formattedDateLine}</p>
        </div>
        {shownAttendance?.cached && (
          <span className="at-v10-badge at-v10-badge--neutral">Saved snapshot</span>
        )}
      </header>

      {attendanceError && (
        <div className="at-message at-message-error" role="alert">
          Attendance: {attendanceError}
        </div>
      )}
      {timetableError && (
        <div className="at-message at-message-error" role="alert">
          Timetable: {timetableError}
        </div>
      )}

      {/* SECTION B — Independent 58% / 42% Two-Column Dashboard */}
      <div className="at-ov-v10-grid">
        {/* LEFT COLUMN (~58%) — Overall Attendance, Academic Summary, Subject-wise Attendance */}
        <div className="at-ov-v10-col-main">
          <section className="at-panel at-ov-v10-hero" aria-label="Attendance Overview">
            <div className="at-ov-v10-hero-top">
              <div>
                <span className="at-v10-eyebrow">Overall Attendance</span>
                <div className="at-ov-v10-pct-row">
                  <strong className="at-ov-v10-pct">
                    {attendanceTotals ? fmt(attendanceTotals.percent) : '—'}
                  </strong>
                  <StatusBadge
                    tone={attendanceStatusTone === 'danger' ? 'danger' : attendanceStatusTone === 'warning' ? 'warning' : attendanceStatusTone === 'success' ? 'success' : 'neutral'}
                    dot>
                    {attendanceStatusLabel}
                  </StatusBadge>
                </div>
              </div>
              <span className="at-v10-badge at-v10-badge--neutral">
                Target {localTarget}%
              </span>
            </div>

            <div>
              <div
                className="at-ov-v10-target-wrap"
                role="progressbar"
                aria-label="Overall attendance vs target"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(attendancePct || 0)}>
                <div
                  className={`at-ov-v10-target-fill at-fill-${attendanceStatusTone}`}
                  style={{ width: `${Math.min(100, Math.max(0, attendancePct || 0))}%` }}
                />
                <span
                  className="at-ov-v10-target-marker"
                  style={{ left: `${localTarget}%` }}
                  title={`${localTarget}% target`}
                />
              </div>
              <div className="at-ov-v10-units-row">
                <span>
                  {attendanceTotals
                    ? `${attendanceTotals.attended.toFixed(1)} / ${attendanceTotals.conducted.toFixed(1)} weighted units`
                    : 'Sync your current semester to calculate attendance'}
                </span>
              </div>
            </div>

            <div className="at-ov-v10-insights">
              {attendancePct !== null && deltaPoints !== null ? (
                <>
                  <p>
                    <strong>{deltaPoints} percentage points</strong>{' '}
                    {attendancePct >= localTarget ? 'above' : 'below'} your target.
                  </p>
                  <p>
                    {attendancePct >= localTarget
                      ? plan.canMiss > 0
                        ? `${plan.canMiss} lecture ${plan.canMiss === 1 ? 'class' : 'classes'} available overall.`
                        : 'Overall margin above target is tight.'
                      : plan.mustAttend
                        ? `${plan.mustAttend} consecutive lecture ${plan.mustAttend === 1 ? 'class' : 'classes'} needed to reach target.`
                        : null}{' '}
                    <span className="at-ov-v10-insight-note">
                      Overall estimate only; subject limits vary.
                    </span>
                  </p>
                </>
              ) : (
                <p>
                  {canSync
                    ? 'Sync attendance for your active semester to see target margin and insights.'
                    : (
                      <>
                        Select your current academic year and semester in{' '}
                        <button
                          type="button"
                          className="at-text-button"
                          style={{ display: 'inline', padding: 0 }}
                          onClick={() => onNavigate('settings')}>
                          Settings
                        </button>{' '}
                        to start tracking.
                      </>
                    )}
                </p>
              )}
            </div>

            <div className="at-ov-v10-actions">
              <button
                type="button"
                className="at-btn at-btn-primary at-btn-sm"
                onClick={() => onNavigate('bunk-planner')}>
                <Target size={15} /> Bunk Planner
              </button>
              <button
                type="button"
                className="at-btn at-btn-outline at-btn-sm"
                onClick={() => onNavigate('attendance')}>
                View attendance <ArrowRight size={14} />
              </button>
            </div>
          </section>

          {/* Compact 3-Item Academic Summary */}
          <section className="at-ov-v10-summary-row" aria-label="Academic Summary">
            <div className="at-ov-v10-mini">
              <div className="at-ov-v10-mini-head">
                <span>Current CGPA</span>
                <GraduationCap size={15} />
              </div>
              <strong className="at-ov-v10-mini-val" aria-live="polite">
                {!cgpaVisible?'••••':cgpaLoading?'…':cgpa!==null?cgpa.toFixed(2):'—'}
              </strong>
              <div className="at-ov-v10-mini-foot">
                <button
                  type="button"
                  className="at-text-button"
                  aria-label={cgpaVisible?'Hide CGPA':'Show CGPA'}
                  disabled={!cgpaVisible && overviewBusy}
                  aria-pressed={cgpaVisible}
                  onClick={toggleCGPA}>
                  {cgpaVisible ? <><EyeOff size={13} /> Hide</> : <><Eye size={13} /> Show</>}
                </button>
                {cgpaVisible && (
                  <button
                    type="button"
                    className="at-text-button"
                    onClick={() => onNavigate('cgpa')}>
                    Details <ArrowRight size={13} />
                  </button>
                )}
              </div>
              {cgpaVisible && cgpaError && (
                <small role="alert" className="at-home-inline-error">{cgpaError}</small>
              )}
            </div>

            <div className="at-ov-v10-mini">
              <div className="at-ov-v10-mini-head">
                <span>Internal Marks</span>
                <ClipboardList size={15} />
              </div>
              <strong className="at-ov-v10-mini-val">
                {cachedMarksSummary
                  ? cachedMarksSummary.publishedComponents > 0
                    ? `${cachedMarksSummary.publishedComponents} results`
                    : `${cachedMarksSummary.totalComponents} items`
                  : 'View'}
              </strong>
              <div className="at-ov-v10-mini-foot">
                <span className="at-ov-v10-mini-sub">
                  {cachedMarksSummary
                    ? `${cachedMarksSummary.subjects} subjects cached`
                    : 'Scores'}
                </span>
                <button
                  type="button"
                  className="at-text-button"
                  onClick={() => onNavigate('internals')}>
                  Open <ArrowRight size={13} />
                </button>
              </div>
            </div>

            <div className="at-ov-v10-mini">
              <div className="at-ov-v10-mini-head">
                <span>{todayExamItem ? "Today's Exam" : 'Upcoming Exams'}</span>
                <Ticket size={15} />
              </div>
              <strong className="at-ov-v10-mini-val">
                {seating !== null
                  ? todayExamItem
                    ? `${examEvaluation.summary.todayCount} today`
                    : examEvaluation.summary.upcomingCount > 0
                      ? `${examEvaluation.summary.upcomingCount} upcoming`
                      : 'None'
                  : '—'}
              </strong>
              <div className="at-ov-v10-mini-foot">
                <span className="at-ov-v10-mini-sub">
                  {todayExamItem
                    ? `${todayExamItem.exam.examSlot.toUpperCase()} · Room ${todayExamItem.exam.roomNo}`
                    : nextUpcomingExam
                      ? `${nextUpcomingExam.dateFormatted} · ${nextUpcomingExam.exam.roomNo}`
                      : seating !== null
                        ? 'None scheduled'
                        : 'Checking seating…'}
                </span>
                <button
                  type="button"
                  className="at-text-button"
                  onClick={() => onNavigate('seating')}>
                  Seating <ArrowRight size={13} />
                </button>
              </div>
            </div>
          </section>

          {ads.length > 0 && (
            <div className="at-ov-ads-row">
              <SponsoredAdSlot ads={ads} placement="overview_banner" />
              <SponsoredAdSlot ads={ads} placement="sponsored_announcement" compact />
            </div>
          )}

          {/* Subject-wise Attendance / Subjects Requiring Attention */}
          <section
            className="at-panel"
            aria-label={hasBelowTarget ? 'Subjects requiring attention' : 'Subject-wise attendance'}>
            <div className="at-panel-head">
              <div>
                <h2>
                  {hasBelowTarget
                    ? 'Subjects requiring attention'
                    : 'Subject-wise attendance'}
                </h2>
                <p>
                  {hasBelowTarget
                    ? `${coursesBelowTarget.length} ${coursesBelowTarget.length === 1 ? 'subject' : 'subjects'} below ${localTarget}% · Sorted by lowest first`
                    : measuredCourseCount > 0
                      ? `All ${measuredCourseCount} measured subjects meet your ${localTarget}% target`
                      : 'Lowest attendance subjects first'}
                  {missingAttendanceCount > 0
                    ? ` · ${missingAttendanceCount} unrecorded`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                className="at-text-button"
                onClick={() => onNavigate('attendance')}>
                View all subjects <ArrowRight size={14} />
              </button>
            </div>

            {attendanceBusy && !attentionRows.length ? (
              <LoadingSkeleton rows={4} label="Loading subjects" />
            ) : attentionRows.length > 0 ? (
              <div className="at-ov-v10-attn-list">
                {attentionRows.map((course) => {
                  const s = totals(course);
                  const tone = attendanceTone(s.percentage, localTarget);
                  const activeParts = PARTS.filter((p) => Boolean(course.components[p]));
                  const title = formatCourseTitle(course.name);
                  return (
                    <div key={course.code} className="at-ov-v10-attn-row">
                      <div className="at-ov-v10-attn-name">
                        <strong>{title}</strong>
                        <small>
                          {course.code} · {activeParts.join('/')}
                        </small>
                      </div>
                      <span
                        className="at-progress"
                        role="progressbar"
                        aria-label={`${title} attendance`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(s.percentage || 0)}>
                        <span
                          className={`at-progress-fill at-fill-${tone}`}
                          style={{ width: `${Math.min(100, Math.max(0, s.percentage || 0))}%` }}
                        />
                      </span>
                      <strong className={`at-text-${tone} at-v10-tabular`} style={{ fontSize: 14 }}>
                        {fmt(s.percentage)}
                      </strong>
                      <button
                        type="button"
                        className="at-text-button"
                        onClick={() =>
                          onInspectSubject
                            ? onInspectSubject(course.code)
                            : onNavigate('attendance')
                        }>
                        View details
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <EmptyState
                compact
                icon={<BookOpen size={18} />}
                title="No subjects synced yet"
                description="Sync attendance in your current semester to inspect subject-wise progress."
              />
            )}
          </section>
        </div>

        {/* RIGHT COLUMN (~42%) — Today's Schedule & Recent Updates */}
        <div className="at-ov-v10-col-side">
          <section className="at-panel at-ov-v10-schedule" aria-label="Today's Schedule">
            <div className="at-panel-head" style={{ marginBottom: 4 }}>
              <div>
                <h2>Today&apos;s schedule</h2>
                <p>
                  {liveTimetable
                    ? `${localDay ? DAY_NAMES[localDay] || localDay : 'Today'} · ${todaySessions.length} ${todaySessions.length === 1 ? 'class' : 'classes'}`
                    : 'Classes scheduled for today'}
                </p>
              </div>
              <button
                type="button"
                className="at-text-button"
                onClick={() => onNavigate('timetable')}>
                View full timetable <ArrowRight size={14} />
              </button>
            </div>

            {loadingTimetable ? (
              <LoadingSkeleton rows={3} label="Loading today's schedule" />
            ) : liveTimetable && todaySessions.length > 0 ? (
              <>
                {classEvaluation.allCompleted && activeOrUnresolvedClasses.length === 0 && (
                  <p style={{ fontSize: 13, fontWeight: 500, color: 'var(--success)' }}>
                    All classes completed for today.
                  </p>
                )}

                {visibleScheduleRows.length > 0 && (
                  <div className="at-ov-timeline at-ov-timeline--divided">
                    {visibleScheduleRows.map(({ item, sessionKey, evalItem }) => {
                      const name = item.courseCode
                        ? courseNames.get(item.courseCode.trim().toUpperCase())
                        : undefined;
                      const status = evalItem
                        ? mapScheduleStatusToClassLiveStatus(
                            evalItem.status,
                            nextClassItem?.sessionKey === sessionKey,
                          )
                        : null;
                      return (
                        <TimetableCard
                          key={item.day + '-' + item.startPeriod + '-' + item.endPeriod + '-' + item.raw}
                          variant="timeline"
                          session={item}
                          subjectName={name}
                          periodsInferred={liveTimetable.periodsInferred}
                          referenceLabel={sessionReferenceTime(item,liveTimetable.periodsInferred)}
                          liveStatus={status}
                          countdown={evalItem?.countdown}
                          isOverlapping={evalItem?.isOverlapping}
                        />
                      );
                    })}
                  </div>
                )}

                {completedClasses.length > 0 && activeOrUnresolvedClasses.length > 0 && (
                  <button
                    type="button"
                    className="at-text-button"
                    style={{ alignSelf: 'flex-start', paddingLeft: 0 }}
                    onClick={() => setShowCompletedClasses((prev) => !prev)}>
                    {showCompletedClasses ? (
                      <>
                        <ChevronUp size={14} /> Hide completed ({completedClasses.length})
                      </>
                    ) : (
                      <>
                        <ChevronDown size={14} /> Show completed ({completedClasses.length})
                      </>
                    )}
                  </button>
                )}
              </>
            ) : liveTimetable ? (
              <EmptyState
                compact
                icon={<CalendarDays size={18} />}
                title="No classes scheduled today."
                description="Enjoy your day off or review upcoming sessions in your weekly timetable."
              />
            ) : (
              <EmptyState
                compact
                icon={<Clock3 size={18} />}
                title="Schedule not loaded yet"
                description={
                  canSync
                    ? timetableError
                      ? 'Unable to load today’s classes right now.'
                      : 'Loading your current-semester timetable…'
                    : 'Choose your active semester in Settings to view today’s classes.'
                }
              />
            )}

            {liveTimetable?.periodsInferred && (
              <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Period column times were inferred from slot order.
              </p>
            )}
          </section>

          {recentUpdates.length > 0 && (
            <section className="at-panel" aria-label="Recent Updates">
              <div className="at-panel-head" style={{ marginBottom: 10 }}>
                <div>
                  <h2>Recent updates</h2>
                </div>
              </div>
              <div className="at-ov-v10-updates">
                {recentUpdates.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="at-ov-v10-update-item"
                    onClick={() => onNavigate(item.targetTab)}>
                    <strong>{item.title}</strong>
                    <span>{item.detail}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
});
