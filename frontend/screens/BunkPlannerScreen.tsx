'use client';

import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarRange,
  Info,
  RefreshCw,
  RotateCcw,
  Settings2,
} from 'lucide-react';
import { CACHE_FRESHNESS_MS, CACHE_RETENTION_MS } from '../lib/client/cache_policy';
import { fetchWithErpCache } from '../lib/client/erp_memory_cache';
import { dashboardJsonFetch } from '../lib/client/sessionExpiry';
import { useVisibleMinuteClock } from '../lib/client/use_visible_clock';
import type { Course } from '../lib/calculator';
import {
  generatePlannedSchedule,
  PLAN_ACTION,
  resolvePlannerDateRange,
  simulateMultiDayAttendance,
  TARGET_PRESETS,
  type DayImpactSnapshot,
  type PlanAction,
  type PlannedDayGroup,
  type PlannerDatePreset,
} from '../lib/bunk_planner';
import { getAcademicDateParts } from '../lib/schedule_engine';
import type { TimetableClass } from '../lib/server/erp_timetable';
import { PlannerBudgetRecovery } from '../components/planner/PlannerBudgetRecovery';
import { PlannerComparisonTable } from '../components/planner/PlannerComparisonTable';
import { PlannerDailyCards } from '../components/planner/PlannerDailyCards';
import { PlannerSummary } from '../components/planner/PlannerSummary';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import type { OverviewTimetableCache } from './OverviewScreen';
import type { WorkspaceTab } from '../components/TopNavbar';

type AttendanceSnapshot = {
  academicYear: string;
  semester: string;
  courses: Course[];
  savedAt?: string;
  cached?: boolean;
};

type TimetableTerms = {
  years: Array<{ value: string; label: string }>;
  semesters: Array<{ value: string; label: string }>;
};

type TimetableApiPayload = {
  source: 'erp';
  academicYear: string;
  semester: string;
  days: string[];
  periods: number[];
  classes: TimetableClass[];
  periodsInferred: boolean;
};

function isTerms(raw: unknown): raw is TimetableTerms {
  if (!raw || typeof raw !== 'object') return false;
  const v = raw as Partial<TimetableTerms>;
  return (
    Array.isArray(v.years) &&
    Array.isArray(v.semesters) &&
    v.years.length > 0 &&
    v.semesters.length > 0 &&
    v.years.every((x) => x && typeof x.value === 'string' && typeof x.label === 'string') &&
    v.semesters.every((x) => x && typeof x.value === 'string' && typeof x.label === 'string')
  );
}

function isTimetable(raw: unknown, year: string, semester: string): raw is TimetableApiPayload {
  if (!raw || typeof raw !== 'object') return false;
  const v = raw as Partial<TimetableApiPayload>;
  return (
    v.source === 'erp' &&
    v.academicYear === year &&
    v.semester === semester &&
    Array.isArray(v.days) &&
    Array.isArray(v.periods) &&
    Array.isArray(v.classes) &&
    typeof v.periodsInferred === 'boolean'
  );
}

const DATE_PRESETS: ReadonlyArray<{ key: PlannerDatePreset; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'tomorrow', label: 'Tomorrow' },
  { key: 'next2', label: 'Next 2 Days' },
  { key: 'next3', label: 'Next 3 Days' },
  { key: 'next7', label: 'Next 7 Days' },
  { key: 'custom', label: 'Custom Date Range' },
];

export default memo(function BunkPlannerScreen({
  studentId,
  year,
  semester,
  terms,
  attendance,
  attendanceBusy,
  attendanceError,
  target = 75,
  cachedTimetable,
  onTimetableLoaded,
  onRefreshAttendance,
  onNavigate,
}: {
  studentId: string;
  year: string;
  semester: string;
  terms: { years: string[]; semesters: string[] } | null;
  attendance: AttendanceSnapshot | null;
  attendanceBusy: boolean;
  attendanceError?: string;
  target?: number;
  cachedTimetable: OverviewTimetableCache | null;
  onTimetableLoaded: (cache: OverviewTimetableCache) => void;
  onRefreshAttendance: () => Promise<void>;
  onNavigate: (tab: WorkspaceTab) => void;
}) {
  const [nextMidnightMs, setNextMidnightMs] = useState<number | null>(null);
  const now = useVisibleMinuteClock(`${studentId}:planner`, nextMidnightMs);
  const nowMs = now ? now.getTime() : Date.now();
  const academicClock = useMemo(() => getAcademicDateParts(nowMs), [nowMs]);

  useEffect(() => {
    setNextMidnightMs(academicClock.nextMidnightMs);
  }, [academicClock.nextMidnightMs]);

  // Session-only simulation state (never written to web storage)
  const [datePreset, setDatePreset] = useState<PlannerDatePreset>('next3');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [simTarget, setSimTarget] = useState<number>(target || 75);
  const [customTargetMode, setCustomTargetMode] = useState<boolean>(
    !TARGET_PRESETS.includes(target || 75),
  );
  const [customTargetInput, setCustomTargetInput] = useState<string>(String(target || 75));
  const [selections, setSelections] = useState<Record<string, PlanAction>>({});
  const [holidays, setHolidays] = useState<string[]>([]);
  const [recordedKeys, setRecordedKeys] = useState<string[]>([]);
  const [unitOverrides, setUnitOverrides] = useState<Record<string, number>>({});
  const [selectedSubjectCode, setSelectedSubjectCode] = useState('');

  const [timetableLoading, setTimetableLoading] = useState(false);
  const [timetableError, setTimetableError] = useState('');

  const currentKey = `${year}|${semester}`;
  const activeTimetable =
    cachedTimetable && cachedTimetable.key === currentKey ? cachedTimetable.value : null;
  const activeAttendance =
    attendance && attendance.academicYear === year && attendance.semester === semester
      ? attendance
      : null;
  const canSyncSession = Boolean(
    year && semester && terms?.years.includes(year) && terms?.semesters.includes(semester),
  );

  // Sync from global Settings target if user didn't pick a custom planner target yet
  useEffect(() => {
    if (TARGET_PRESETS.includes(target)) {
      setSimTarget(target);
      setCustomTargetMode(false);
      setCustomTargetInput(String(target));
    }
  }, [target]);

  const fetchTimetableOnce = useCallback(
    async (forceRefresh = false) => {
      if (!canSyncSession) return;
      setTimetableLoading(true);
      setTimetableError('');
      try {
        const rawOpts = await fetchWithErpCache<unknown>(
          'timetable:terms',
          (signal) =>
            dashboardJsonFetch<unknown>(
              '/api/erp/timetable/terms',
              { signal },
              'Could not load timetable session options.',
            ),
          {
            forceRefresh,
            staleTimeMs: CACHE_FRESHNESS_MS.timetableTerms,
            maxAgeMs: CACHE_RETENTION_MS.timetableTerms,
          },
        );
        if (!isTerms(rawOpts)) throw new Error('Invalid timetable session options from ERP.');
        const y = rawOpts.years.find((item) => item.label === year);
        const s = rawOpts.semesters.find((item) => item.label === semester);
        if (!y || !s) throw new Error('Selected academic session is unavailable in ERP timetable.');

        const params = new URLSearchParams({ year: y.value, semester: s.value });
        const result = await fetchWithErpCache<unknown>(
          `timetable:grid:${y.value}:${s.value}`,
          (signal) =>
            dashboardJsonFetch<unknown>(
              '/api/erp/timetable?' + params.toString(),
              { signal },
              'Could not load timetable from ERP.',
            ),
          {
            forceRefresh,
            staleTimeMs: CACHE_FRESHNESS_MS.timetable,
            maxAgeMs: CACHE_RETENTION_MS.timetable,
          },
        );
        if (!isTimetable(result, year, semester)) {
          throw new Error('ERP returned an unexpected timetable layout.');
        }
        onTimetableLoaded({ key: currentKey, value: result, loadedAt: Date.now() });
      } catch (e) {
        setTimetableError(e instanceof Error ? e.message : 'Unable to retrieve timetable.');
      } finally {
        setTimetableLoading(false);
      }
    },
    [canSyncSession, year, semester, currentKey, onTimetableLoaded],
  );

  // One-time lazy load of timetable if user arrives directly on Bunk Planner without loading timetable yet.
  useEffect(() => {
    if (!canSyncSession || activeTimetable || timetableLoading || timetableError) return;
    void fetchTimetableOnce(false);
  }, [canSyncSession, activeTimetable, timetableLoading, timetableError, fetchTimetableOnce]);

  async function handleRefreshErpData() {
    if (!canSyncSession) return;
    await onRefreshAttendance();
    await fetchTimetableOnce(true);
  }

  const range = useMemo(
    () =>
      resolvePlannerDateRange({
        preset: datePreset,
        customStart: customStart || academicClock.dateIso,
        customEnd: customEnd || customStart || academicClock.dateIso,
        nowMs,
      }),
    [datePreset, customStart, customEnd, academicClock.dateIso, nowMs],
  );

  const plan = useMemo(
    () =>
      generatePlannedSchedule({
        range,
        timetable: activeTimetable,
        attendance: activeAttendance,
        holidays,
        recordedSessionKeys: recordedKeys,
        unitOverrides,
        nowMs,
      }),
    [range, activeTimetable, activeAttendance, holidays, recordedKeys, unitOverrides, nowMs],
  );

  const simulation = useMemo(
    () =>
      simulateMultiDayAttendance({
        plan,
        attendance: activeAttendance,
        target: simTarget,
        selections,
      }),
    [plan, activeAttendance, simTarget, selections],
  );

  const dayImpactsByDate = useMemo(() => {
    const map = new Map<string, DayImpactSnapshot>();
    for (const d of simulation.dayImpacts) map.set(d.dateIso, d);
    return map;
  }, [simulation.dayImpacts]);

  const handleSetAction = useCallback((instanceId: string, action: PlanAction) => {
    setSelections((prev) => ({ ...prev, [instanceId]: action }));
  }, []);

  const handleBulkDayAction = useCallback((day: PlannedDayGroup, action: PlanAction) => {
    setSelections((prev) => {
      const next = { ...prev };
      for (const s of day.sessions) {
        if (!s.actionable) continue;
        if (action === PLAN_ACTION.UNPLANNED) delete next[s.instanceId];
        else next[s.instanceId] = action;
      }
      return next;
    });
  }, []);

  const handleToggleHoliday = useCallback((dateIso: string) => {
    setHolidays((prev) =>
      prev.includes(dateIso) ? prev.filter((d) => d !== dateIso) : [...prev, dateIso],
    );
  }, []);

  const handleToggleRecorded = useCallback((instanceId: string) => {
    setRecordedKeys((prev) =>
      prev.includes(instanceId) ? prev.filter((id) => id !== instanceId) : [...prev, instanceId],
    );
  }, []);

  const handleSetSessionUnits = useCallback((instanceId: string, units: number) => {
    setUnitOverrides((prev) => ({ ...prev, [instanceId]: units }));
  }, []);

  function handleResetAll() {
    setSelections({});
    setHolidays([]);
    setRecordedKeys([]);
    setUnitOverrides({});
  }

  function handleSelectPresetTarget(preset: number) {
    setCustomTargetMode(false);
    setSimTarget(preset);
    setCustomTargetInput(String(preset));
  }

  function handleCustomTargetChange(raw: string) {
    setCustomTargetInput(raw);
    const num = Number(raw);
    if (Number.isFinite(num) && num >= 1 && num <= 99.9) {
      setSimTarget(num);
    }
  }

  const busyRefreshing = attendanceBusy || timetableLoading;
  const readyForSimulation = Boolean(activeAttendance && activeTimetable);

  return (
    <div className="at-planner">
      <div className="at-planner-heading">
        <div>
          <div className="at-section-label">
            <span className="at-label-dot" /> TIMETABLE SIMULATOR
          </div>
          <h1>Smart Bunk Planner</h1>
          <p>
            Simulate multi-day attend/bunk choices against your verified LTPS attendance and weekly
            ERP schedule without altering live records.
          </p>
        </div>

        <div className="at-planner-head-actions">
          <button
            type="button"
            className="at-btn at-btn-ghost"
            onClick={handleResetAll}
            disabled={
              Object.keys(selections).length === 0 &&
              holidays.length === 0 &&
              recordedKeys.length === 0 &&
              Object.keys(unitOverrides).length === 0
            }>
            <RotateCcw size={15} />
            Reset All
          </button>
          <button
            type="button"
            className="at-btn at-btn-primary"
            disabled={!canSyncSession || busyRefreshing}
            onClick={() => void handleRefreshErpData()}>
            <RefreshCw size={15} className={busyRefreshing ? 'at-spin-icon' : ''} />
            {busyRefreshing ? 'Syncing…' : 'Refresh ERP Data'}
          </button>
        </div>
      </div>

      {/* Session & Target Controls Bar */}
      <section className="at-panel at-planner-controls" aria-label="Simulation controls">
        <div className="at-planner-control-row">
          <div className="at-planner-control-group">
            <span className="at-planner-ctrl-label">Date Range (Asia/Kolkata)</span>
            <div className="at-planner-pill-group" role="group" aria-label="Date range presets">
              {DATE_PRESETS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={datePreset === item.key ? 'active' : ''}
                  aria-pressed={datePreset === item.key}
                  onClick={() => {
                    setDatePreset(item.key);
                    if (item.key === 'custom' && !customStart) {
                      setCustomStart(academicClock.dateIso);
                      setCustomEnd(academicClock.dateIso);
                    }
                  }}>
                  {item.label}
                </button>
              ))}
            </div>
            {datePreset === 'custom' && (
              <div className="at-planner-custom-dates">
                <label>
                  <span>From</span>
                  <input
                    type="date"
                    aria-label="Custom range start date"
                    value={customStart || range.startDate}
                    onChange={(e) => setCustomStart(e.target.value)}
                  />
                </label>
                <label>
                  <span>To</span>
                  <input
                    type="date"
                    aria-label="Custom range end date"
                    value={customEnd || range.endDate}
                    onChange={(e) => setCustomEnd(e.target.value)}
                  />
                </label>
                {range.capped && (
                  <small className="at-planner-cap-note">Range capped at 45 days for clarity.</small>
                )}
              </div>
            )}
          </div>

          <div className="at-planner-control-group">
            <span className="at-planner-ctrl-label">Target Attendance</span>
            <div className="at-planner-pill-group" role="group" aria-label="Target percentage presets">
              {TARGET_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={!customTargetMode && simTarget === preset ? 'active' : ''}
                  aria-pressed={!customTargetMode && simTarget === preset}
                  onClick={() => handleSelectPresetTarget(preset)}>
                  {preset}%
                </button>
              ))}
              <button
                type="button"
                className={customTargetMode ? 'active' : ''}
                aria-pressed={customTargetMode}
                onClick={() => setCustomTargetMode(true)}>
                Custom
              </button>
            </div>
            {customTargetMode && (
              <label className="at-planner-custom-target">
                <span>Target %</span>
                <input
                  type="number"
                  min={1}
                  max={99.9}
                  step={0.5}
                  aria-label="Custom target percentage"
                  value={customTargetInput}
                  onChange={(e) => handleCustomTargetChange(e.target.value)}
                />
              </label>
            )}
          </div>
        </div>

        <div className="at-planner-session-strip">
          <span>
            Active session:{' '}
            <strong>{year && semester ? `${year} · ${semester}` : 'Not selected'}</strong> · Window:{' '}
            <strong>
              {range.startDate === range.endDate
                ? range.startDate
                : `${range.startDate} → ${range.endDate}`}
            </strong>{' '}
            ({range.dayCount} {range.dayCount === 1 ? 'day' : 'days'})
          </span>
          {plan.hasRecurringOnlyNotice && readyForSimulation && (
            <span className="at-planner-recurring-note">
              <Info size={13} /> Projections use your recurring weekly ERP timetable — mark holidays
              or already-recorded classes manually if applicable.
            </span>
          )}
        </div>
      </section>

      {(attendanceError || timetableError) && (
        <div className="at-message at-message-error" role="alert">
          {attendanceError || timetableError}
        </div>
      )}

      {!readyForSimulation ? (
        busyRefreshing ? (
          <LoadingSkeleton variant="cards" rows={3} label="Loading attendance and timetable" />
        ) : (
          <section className="at-panel at-planner-missing-panel">
            <CalendarRange size={28} />
            <h2>Attendance &amp; Timetable Required</h2>
            <p>
              {!year || !semester
                ? 'Choose your active Academic Year and Semester in Attendance or Settings first.'
                : !activeAttendance && !activeTimetable
                  ? `Load your Attendance and Timetable for ${year} (${semester}) to run multi-day simulations.`
                  : !activeAttendance
                    ? `Load Attendance for ${year} (${semester}) so course LTPS counts are available.`
                    : `Load your Timetable for ${year} (${semester}) to map scheduled classes.`}
            </p>
            <div className="at-planner-missing-actions">
              {canSyncSession && (
                <button
                  type="button"
                  className="at-btn at-btn-primary"
                  onClick={() => void handleRefreshErpData()}>
                  <RefreshCw size={15} />
                  Load Attendance &amp; Timetable
                </button>
              )}
              <button
                type="button"
                className="at-btn at-btn-ghost"
                onClick={() => onNavigate(year && semester ? 'attendance' : 'settings')}>
                <Settings2 size={15} />
                {year && semester ? 'Open Attendance' : 'Open Settings'}
              </button>
            </div>
          </section>
        )
      ) : (
        <>
          <PlannerSummary summary={simulation.summary} target={simTarget} />

          <PlannerDailyCards
            days={plan.days}
            dayImpactsByDate={dayImpactsByDate}
            sessionResultsById={simulation.sessionResultsById}
            selections={selections}
            onSetAction={handleSetAction}
            onBulkDayAction={handleBulkDayAction}
            onToggleHoliday={handleToggleHoliday}
            onToggleRecorded={handleToggleRecorded}
            onSetSessionUnits={handleSetSessionUnits}
          />

          <PlannerComparisonTable
            subjects={simulation.subjects}
            selectedSubjectCode={selectedSubjectCode || simulation.subjects[0]?.courseCode || ''}
            onSelectSubject={setSelectedSubjectCode}
          />

          <PlannerBudgetRecovery
            summary={simulation.summary}
            subjects={simulation.subjects}
            selectedSubjectCode={selectedSubjectCode || simulation.subjects[0]?.courseCode || ''}
            onSelectSubject={setSelectedSubjectCode}
            target={simTarget}
          />
        </>
      )}
    </div>
  );
});
