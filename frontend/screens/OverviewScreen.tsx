'use client';

import { CACHE_FRESHNESS_MS, CACHE_RETENTION_MS } from '../lib/client/cache_policy';
import { dashboardJsonFetch } from '../lib/client/sessionExpiry';
import { fetchWithErpCache, getCacheSyncMeta } from '../lib/client/erp_memory_cache';
import { useVisibleMinuteClock } from '../lib/client/use_visible_clock';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildCourseNames } from '../lib/course_catalog';


import {
  ArrowRight, BookOpen, CalendarDays, Clock3, Eye, EyeOff,
  GraduationCap, RefreshCw, ShieldCheck, Target, Ticket,
} from 'lucide-react';
import { fmt, PARTS, projection, totals, type Course, type Part } from '../lib/calculator';
import {
  DAY_NAMES, groupTimetableSessions, REFERENCE_SLOT_TIMES,
  sessionReferenceTime, type ClassSession, type TimetableSlot,
} from '../lib/timetable_display';
import { AttendanceDonut } from '../components/AttendanceDonut';
import { EmptyState } from '../components/EmptyState';
import type { ExamSeatItem } from '../components/ExamCard';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { StatCard } from '../components/StatCard';
import { SubjectProgressCard } from '../components/SubjectProgressCard';
import { TimetableCard, type ClassLiveStatus } from '../components/TimetableCard';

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
type View = 'attendance' | 'cgpa' | 'seating' | 'timetable' | 'settings';
type Props = {
  studentId: string;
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
  onRefreshAttendance: () => Promise<void>;
  onNavigate: (view: View) => void;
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

const todayKey = (value: Date) =>
  ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][value.getDay()];

function localTodayIso(now: Date): string {
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
}

function parseClockMinutes(label: string): number {
  const match = label.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return -1;
  let hours = Number(match[1]);
  const mins = Number(match[2]);
  const period = match[3].toUpperCase();
  if (period === 'PM' && hours !== 12) hours += 12;
  if (period === 'AM' && hours === 12) hours = 0;
  return hours * 60 + mins;
}

function classifySessionStatus(
  session: ClassSession,
  now: Date | null,
  periodsInferred: boolean,
  nextTargetPeriod: number | null,
): ClassLiveStatus {
  if (!now || periodsInferred) return null;
  const startRef = REFERENCE_SLOT_TIMES.find((x) => x.slot === session.startPeriod);
  const endRef = REFERENCE_SLOT_TIMES.find((x) => x.slot === session.endPeriod);
  if (!startRef || !endRef) return null;
  const startMins = parseClockMinutes(startRef.start);
  const endMins = parseClockMinutes(endRef.end);
  const currentMins = now.getHours() * 60 + now.getMinutes();
  if (currentMins >= startMins && currentMins <= endMins) return 'ongoing';
  if (currentMins > endMins) return 'completed';
  if (nextTargetPeriod !== null && session.startPeriod === nextTargetPeriod) return 'next';
  return 'upcoming';
}

export default memo(function OverviewScreen({
  studentId,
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
  onRefreshAttendance,
  onNavigate,
}: Props) {
  const now = useVisibleMinuteClock(studentId);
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

  const localDay=now?todayKey(now):null;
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

  const nextClass = useMemo(() => {
    if (!now || !liveTimetable || liveTimetable.periodsInferred || !todaySessions.length)
      return null;
    const currentMins = now.getHours() * 60 + now.getMinutes();
    for (const s of todaySessions) {
      const ref = REFERENCE_SLOT_TIMES.find((x) => x.slot === s.startPeriod);
      if (!ref) continue;
      const mins = parseClockMinutes(ref.start);
      if (mins >= currentMins) {
        return { session: s, timeLabel: sessionReferenceTime(s, false) || ref.start };
      }
    }
    return null;
  }, [now, liveTimetable, todaySessions]);

  const upcomingExams = useMemo(() => {
    const list = seating || [];
    const todayIso = now ? localTodayIso(now) : '';
    const future = todayIso ? list.filter((e) => e.examDate >= todayIso) : list;
    return [...future].sort((a, b) => a.examDate.localeCompare(b.examDate));
  }, [seating, now]);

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

  const awaitingTerms = attendanceBusy && !terms;

  useEffect(() => {
    if(!cgpaVisible||!readyForCGPA)return;
    if (awaitingTerms) return;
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
  }, [cgpaVisible, readyForCGPA, studentId, awaitingTerms]);

  const onSeatingLoadedRef = useRef(onSeatingLoaded);
  onSeatingLoadedRef.current = onSeatingLoaded;

  useEffect(() => {
    if (!readyForCGPA || cgpaLoading || seatingLoaded) return;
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
  }, [readyForCGPA, cgpaLoading, seatingLoaded]);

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
        ? 'On track'
        : attendancePct >= localTarget - 10
          ? 'Borderline'
          : 'Needs focus';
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
    plannerPart,
  );

  const handleTargetSlider = (val: number) => {
    setLocalTarget(val);
    onTargetChange?.(val);
  };

  return (
    <div className="at-ov-container">
      <div className="at-ov-shell">
        <div className="at-ov-shell-head">
          <div>
            <div className="at-section-label">
              <span className="at-label-dot" />
              {now ? greeting(now.getHours()) : 'Welcome back'}, {nickname || studentName || 'Student'}
            </div>
            <h1>Over View</h1>
          </div>
          <div className="at-ov-shell-head-actions">
            <span className="at-session-badge">
              <ShieldCheck size={14} /> Secure ERP session
            </span>
            <button
              type="button"
              className="at-btn at-btn-primary"
              disabled={!canSync||overviewBusy}
              onClick={()=>void refreshOverview()}>
              <RefreshCw size={15} className={overviewBusy ? 'at-spin-icon' : ''} />
              {overviewBusy ? 'Refreshing…' : 'Refresh overview'}
            </button>
          </div>
        </div>

        {/* ROW 1: Four compact statistic cards */}
        <div className="at-ov-stat-grid">
          <StatCard
            tone="mint"
            extraClass="at-home-stat--attendance"
            icon={<BookOpen size={20} />}
            value={attendanceTotals ? fmt(attendanceTotals.percent) : '—'}
            label="Overall Attendance"
            alertBorder={attendanceStatusTone === 'danger'}
            meta={
              <>
                <span className={'at-pill at-pill--' + attendanceStatusTone}>
                  {attendanceStatusLabel}
                </span>
                <span>
                  {shownAttendance?shownAttendance.cached?'Saved snapshot':'Live ERP':'Awaiting sync'}
                </span>
              </>
            }
            action={
              <button
                type="button"
                className="at-stat-link"
                onClick={() => onNavigate('attendance')}>
                Attendance details <ArrowRight size={14} />
              </button>
            }>
            <div className="at-home-attendance-track">
              <div
                style={{
                  width: Math.min(100, Math.max(0, attendanceTotals?.percent || 0)) + '%',
                }}
              />
            </div>
          </StatCard>

          <StatCard
            tone="lavender"
            icon={<GraduationCap size={20} />}
            value={
              <span aria-live="polite">
                {!cgpaVisible?'••••':cgpaLoading?'…':cgpa!==null?cgpa.toFixed(2):'—'}
              </span>
            }
            label="Current CGPA"
            meta={
              <>
                <span>
                  {!cgpaVisible
                    ? 'Hidden for privacy'
                    : cgpaLoading || !readyForCGPA
                      ? 'Fetching from ERP…'
                      : cgpa !== null
                        ? 'Out of 10.00'
                        : cgpaError
                          ? 'Unavailable'
                          : 'No CGPA listed'}
                </span>
                {cgpaVisible && cgpaError && (
                  <small role="alert" className="at-home-inline-error">
                    {cgpaError}
                  </small>
                )}
              </>
            }
            action={
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', justifyContent: 'space-between' }}>
                <button
                  type="button"
                  className="at-home-visibility"
                  aria-label={cgpaVisible?'Hide CGPA':'Show CGPA'}
                  disabled={!cgpaVisible && overviewBusy}
                  aria-pressed={cgpaVisible}
                  onClick={toggleCGPA}>
                  {cgpaVisible ? (
                    <>
                      <EyeOff size={14} /> Hide
                    </>
                  ) : (
                    <>
                      <Eye size={14} /> Show
                    </>
                  )}
                </button>
                {cgpaVisible && (
                  <button
                    type="button"
                    className="at-stat-link"
                    onClick={() => onNavigate('cgpa')}>
                    Details <ArrowRight size={14} />
                  </button>
                )}
              </div>
            }
          />

          <StatCard
            tone="sky"
            icon={<Clock3 size={20} />}
            value={liveTimetable && localDay ? todaySessions.length : '—'}
            label="Today's Classes"
            meta={
              <span>
                {nextClass
                  ? `Next: ${nextClass.timeLabel}`
                  : liveTimetable
                    ? localDay
                      ? `${DAY_NAMES[localDay]} schedule`
                      : 'Today'
                    : loadingTimetable
                      ? 'Loading timetable…'
                      : 'Current semester'}
              </span>
            }
            action={
              <button
                type="button"
                className="at-stat-link"
                onClick={() => onNavigate('timetable')}>
                Full timetable <ArrowRight size={14} />
              </button>
            }
          />

          <StatCard
            tone="peach"
            icon={<Ticket size={20} />}
            value={seating !== null ? upcomingExams.length : '—'}
            label="Upcoming Exams"
            alertBorder={upcomingExams.length > 0}
            meta={
              <span>
                {upcomingExams[0]
                  ? `Next: ${upcomingExams[0].examDate}`
                  : seating !== null
                    ? 'No upcoming exams'
                    : 'Loading seating…'}
              </span>
            }
            action={
              <button
                type="button"
                className="at-stat-link"
                onClick={() => onNavigate('seating')}>
                Exam seating <ArrowRight size={14} />
              </button>
            }
          />
        </div>
      </div>

      {/* ROW 2: Academic session, Interactive Donut, Subject Progress */}
      <div className="at-ov-row2">
        <section className="at-panel at-session-card" aria-label="Current academic session">
          <div className="at-panel-head">
            <div>
              <div className="at-section-label">CURRENT SEMESTER</div>
              <h2>Academic session</h2>
              <p>Your saved semester from Settings</p>
            </div>
            <button
              type="button"
              className="at-stat-link"
              onClick={() => onNavigate('settings')}>
              Edit Settings <ArrowRight size={14} />
            </button>
          </div>
          <div className="at-home-session-fields">
            <div className="at-home-session-value">
              <span>Academic year</span>
              <strong>{year||'Not configured'}</strong>
            </div>
            <div className="at-home-session-value">
              <span>Current semester</span>
              <strong>{semester||'Not configured'}</strong>
            </div>
          </div>
          {!canSync && (
            <p className="at-home-help">
              Choose your current year and semester in Settings to preload attendance and timetable.
            </p>
          )}
          {autoLoadCurrentSession && loadingTimetable && (
            <p className="at-home-help" role="status">
              Syncing current-semester data from ERP…
            </p>
          )}
        </section>

        <section className="at-panel">
          <div className="at-panel-head">
            <div>
              <h2>Attendance Breakdown</h2>
              <p>Weighted attended vs missed units</p>
            </div>
          </div>
          <AttendanceDonut
            attended={attendanceTotals?.attended || 0}
            conducted={attendanceTotals?.conducted || 0}
            target={localTarget}
          />
        </section>

        <section className="at-panel">
          <div className="at-panel-head">
            <div>
              <h2>Subject-wise Attendance</h2>
              <p>Sorted lowest percentage first</p>
            </div>
            <button
              type="button"
              className="at-stat-link"
              onClick={() => onNavigate('attendance')}>
              Open Analytics <ArrowRight size={14} />
            </button>
          </div>
          {attendanceBusy && !sortedCourses.length ? (
            <LoadingSkeleton rows={3} label="Loading subject attendance" />
          ) : sortedCourses.length > 0 ? (
            <div className="at-subj-list">
              {sortedCourses.map((course) => (
                <SubjectProgressCard key={course.code} course={course} target={localTarget} />
              ))}
            </div>
          ) : (
            <EmptyState
              compact
              icon={<BookOpen size={20} />}
              title="No subjects synced"
              description="Sync your current semester attendance to view subject progress."
            />
          )}
        </section>
      </div>

      {/* ROW 3: Today's Timetable & Goal Planner */}
      <div className="at-ov-row3">
        <section className="at-panel">
          <div className="at-panel-head">
            <div>
              <div className="at-section-label">TODAY&apos;S TIMETABLE</div>
              <h2>{localDay ? DAY_NAMES[localDay] : 'Today'}&apos;s classes</h2>
              <p>
                {liveTimetable
                  ? `${year} · ${semester} · ${todaySessions.length} class sessions`
                  : 'Real classes and rooms from your authenticated ERP timetable.'}
              </p>
            </div>
            <button
              type="button"
              className="at-stat-link"
              onClick={() => onNavigate('timetable')}>
              Full week <ArrowRight size={14} />
            </button>
          </div>

          {timetableError && (
            <div className="at-message at-message-error" role="alert">
              Timetable: {timetableError}
            </div>
          )}
          {attendanceError && (
            <div className="at-message at-message-error" role="alert">
              Attendance: {attendanceError}
            </div>
          )}

          {loadingTimetable ? (
            <LoadingSkeleton rows={3} label="Loading today's timetable" />
          ) : liveTimetable && todaySessions.length > 0 ? (
            <div className="at-ov-timeline">
              {todaySessions.map((item) => {
                const name = item.courseCode
                  ? courseNames.get(item.courseCode.trim().toUpperCase())
                  : undefined;
                const status = classifySessionStatus(
                  item,
                  now,
                  liveTimetable.periodsInferred,
                  nextClass?.session.startPeriod ?? null,
                );
                return (
                    <TimetableCard
                    key={item.day + '-' + item.startPeriod + '-' + item.endPeriod + '-' + item.raw}
                    session={item}
                    subjectName={name}
                    periodsInferred={liveTimetable.periodsInferred}
                    referenceLabel={sessionReferenceTime(item,liveTimetable.periodsInferred)}
                    liveStatus={status}
                  />
                );
              })}
            </div>
          ) : liveTimetable ? (
            <EmptyState
              compact
              icon={<CalendarDays size={20} />}
              title="No classes today"
              description="No classes are listed for today in this timetable."
            />
          ) : (
            <EmptyState
              compact
              icon={<Clock3 size={20} />}
              title="Today's timetable not loaded"
              description={
                canSync
                  ? timetableError
                    ? 'Could not load today’s classes. Use Refresh overview to retry.'
                    : 'Your current-semester timetable will load automatically.'
                  : 'Set your current semester in Settings to see today’s classes.'
              }
            />
          )}

          {liveTimetable?.periodsInferred && (
            <p className="at-home-timing-note" style={{ marginTop: 10, fontSize: 12 }}>
              ERP did not provide readable period headers. Slot positions are inferred and time
              ranges are not verified.
            </p>
          )}
        </section>

        <section className="at-panel at-goal-planner">
          <div className="at-panel-head">
            <div>
              <div className="at-section-label">PLANNER</div>
              <h2>Attendance Goal Planner</h2>
              <p>Based on real weighted attended &amp; conducted units</p>
            </div>
            <Target size={19} />
          </div>

          <div className="at-goal-controls">
            <div className="at-goal-slider-wrap">
              <div className="at-goal-row">
                <span>Target percentage</span>
                <strong>{localTarget}%</strong>
              </div>
              <input
                type="range"
                min="50"
                max="95"
                value={localTarget}
                aria-label="Overview attendance target"
                onChange={(e) => handleTargetSlider(Number(e.target.value))}
              />
            </div>

            <div className="at-goal-part-pills" role="group" aria-label="Future class type">
              {PARTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={plannerPart === p ? 'active' : ''}
                  onClick={() => setPlannerPart(p)}>
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div className="at-goal-tiles">
            <div className="at-goal-tile">
              <span>Can safely miss</span>
              <strong>{shownAttendance ? plan.canMiss : '—'}</strong>
            </div>
            <div className="at-goal-tile">
              <span>Must attend</span>
              <strong>{shownAttendance ? (plan.mustAttend ?? 0) : '—'}</strong>
            </div>
            <div className="at-goal-tile">
              <span>Below {localTarget}%</span>
              <strong>{shownAttendance ? coursesBelowTarget.length : '—'}</strong>
            </div>
          </div>

          {coursesBelowTarget.length > 0 && (
            <div className="at-goal-attention-list">
              {coursesBelowTarget.slice(0, 4).map((course) => (
                <div key={course.code} className="at-goal-attention-item">
                  <strong>{course.name}</strong>
                  <span>{fmt(totals(course).percentage)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
});
