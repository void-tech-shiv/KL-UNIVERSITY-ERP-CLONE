'use client';

import { CACHE_FRESHNESS_MS, CACHE_RETENTION_MS } from '../lib/client/cache_policy';
import { dashboardJsonFetch } from '../lib/client/sessionExpiry';
import { fetchWithErpCache, getCachedMemoryValue } from '../lib/client/erp_memory_cache';
import { useVisibleMinuteClock } from '../lib/client/use_visible_clock';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, Clock3, MapPin, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  DAY_NAMES, groupTimetableSessions, LTPS_LABELS, REFERENCE_SLOT_TIMES,
  sessionReferenceTime, type TimetableSlot,
} from '../lib/timetable_display';
import { EmptyState } from '../components/EmptyState';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { TimetableCard, type ClassLiveStatus } from '../components/TimetableCard';

type Option = { value: string; label: string };
type Terms = { years: Option[]; semesters: Option[] };
type ClassSlot = TimetableSlot;
type Timetable = {
  source: 'erp';
  academicYear: string;
  semester: string;
  days: string[];
  periods: number[];
  classes: ClassSlot[];
  periodsInferred: boolean;
};

function isTerms(raw: unknown): raw is Terms {
  if (!raw || typeof raw !== 'object') return false;
  const value = raw as Partial<Terms>;
  return [value.years, value.semesters].every(
    (list) =>
      Array.isArray(list) &&
      list.length > 0 &&
      list.length <= 60 &&
      list.every(
        (o) =>
          o &&
          typeof o.value === 'string' &&
          /^\d{1,3}$/.test(o.value) &&
          typeof o.label === 'string' &&
          o.label.length <= 60,
      ),
  );
}

function isTimetable(raw: unknown): raw is Timetable {
  if (!raw || typeof raw !== 'object') return false;
  const value = raw as Partial<Timetable>;
  return (
    value.source === 'erp' &&
    typeof value.academicYear === 'string' &&
    typeof value.semester === 'string' &&
    Array.isArray(value.days) &&
    value.days.length > 0 &&
    value.days.length <= 7 &&
    value.days.every((d) => typeof d === 'string' && /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/.test(d)) &&
    Array.isArray(value.periods) &&
    value.periods.length >= 3 &&
    value.periods.length <= 32 &&
    value.periods.every((p) => Number.isSafeInteger(p) && p >= 1 && p <= 32) &&
    typeof value.periodsInferred === 'boolean' &&
    Array.isArray(value.classes) &&
    value.classes.length <= 220 &&
    value.classes.every(
      (s) =>
        s &&
        typeof s.day === 'string' &&
        value.days!.includes(s.day) &&
        value.periods!.includes(s.period) &&
        typeof s.raw === 'string' &&
        s.raw.length <= 280,
    )
  );
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  return dashboardJsonFetch<T>(path, { signal }, 'Could not load timetable from ERP.');
}

function parseMinutes(label: string): number {
  const match = label.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return -1;
  let hours = Number(match[1]);
  const mins = Number(match[2]);
  const ampm = match[3].toUpperCase();
  if (ampm === 'PM' && hours !== 12) hours += 12;
  if (ampm === 'AM' && hours === 12) hours = 0;
  return hours * 60 + mins;
}

export default memo(function TimetableScreen({
  currentYear='',
  currentSemester='',
  courseNames,
}: {
  currentYear?: string;
  currentSemester?: string;
  courseNames?: ReadonlyMap<string, string>;
}) {
  const [terms, setTerms] = useState<Terms | null>(null);
  const [year, setYear] = useState('');
  const [semester, setSemester] = useState('');
  const [timetable, setTimetable] = useState<Timetable | null>(null);
  const [loading, setLoading] = useState<'terms' | 'timetable' | 'idle'>('terms');
  const [error, setError] = useState('');
  const [activeDay, setActiveDay] = useState('all');
  const [desktopMode, setDesktopMode] = useState<'grid' | 'cards'>('grid');
  const now = useVisibleMinuteClock();

  const loadTerms = useCallback(
    async (signal?: AbortSignal, forceRefresh = false) => {
      setLoading('terms');
      setError('');
      try {
        const data = await fetchWithErpCache<unknown>(
          'timetable:terms',
          (innerSignal) => get<unknown>('/api/erp/timetable/terms', innerSignal),
          {
            forceRefresh,
            staleTimeMs: CACHE_FRESHNESS_MS.timetableTerms,
            maxAgeMs: CACHE_RETENTION_MS.timetableTerms,
            signal,
          },
        );
        if (!isTerms(data)) throw new Error('Invalid timetable session options from ERP.');
        if (signal?.aborted) return;
        setTerms(data);
        setYear((old) =>
          data.years.some((x) => x.value === old)
            ? old
            : data.years.find(x=>x.label===currentYear)?.value || '',
        );
        setSemester((old) =>
          data.semesters.some((x) => x.value === old)
            ? old
            : data.semesters.find((x) => x.label === currentSemester)?.value || '',
        );
      } catch (e) {
        if (!signal?.aborted)
          setError(e instanceof Error ? e.message : 'Failed to load academic sessions.');
      } finally {
        if (!signal?.aborted) setLoading('idle');
      }
    },
    [currentYear, currentSemester],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadTerms(controller.signal);
    return () => controller.abort();
  }, [loadTerms]);

  async function sync(forceRefresh = true) {
    if (!year || !semester || loading !== 'idle') return;
    setLoading('timetable');
    setError('');
    setTimetable(null);
    setActiveDay('all');
    try {
      const params = new URLSearchParams({ year, semester });
      const data = await fetchWithErpCache<unknown>(
        `timetable:grid:${year}:${semester}`,
        (innerSignal) => get<unknown>('/api/erp/timetable?' + params.toString(), innerSignal),
        {
          forceRefresh,
          staleTimeMs: CACHE_FRESHNESS_MS.timetable,
          maxAgeMs: CACHE_RETENTION_MS.timetable,
        },
      );
      if (!isTimetable(data)) throw new Error('ERP returned an unexpected timetable layout.');
      if (
        data.academicYear !== terms?.years.find((x) => x.value === year)?.label ||
        data.semester !== terms?.semesters.find((x) => x.value === semester)?.label
      )
        throw new Error('Timetable academic session did not match your selection.');
      setTimetable(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to fetch timetable.');
    } finally {
      setLoading('idle');
    }
  }

  useEffect(() => {
    if (!year || !semester) return;
    const hit = getCachedMemoryValue<unknown>(
      `timetable:grid:${year}:${semester}`,
      CACHE_FRESHNESS_MS.timetable,
    );
    if (hit && isTimetable(hit.data)) {
      setTimetable(hit.data);
    }
  }, [year, semester]);

  const todayCode = now ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][now.getDay()] : null;

  const sessionsByDay = useMemo(() => {
    const map = new Map<string, ReturnType<typeof groupTimetableSessions>>();
    for (const day of timetable?.days || []) {
      map.set(day, groupTimetableSessions(timetable?.classes||[],day));
    }
    return map;
  }, [timetable]);

  const daysToShow = useMemo(
    () => timetable?.days.filter((day) => activeDay==='all'||activeDay===day) || [],
    [timetable, activeDay],
  );

  const visiblePeriods = useMemo(() => {
    if (!timetable) return [];
    const used = new Set(timetable.classes.map((c) => c.period));
    return timetable.periods.filter((p) => p <= 11 || used.has(p));
  }, [timetable]);

  const classByDayPeriod = useMemo(() => {
    const map = new Map<string, ClassSlot>();
    for (const slot of timetable?.classes || []) {
      map.set(`${slot.day}:${slot.period}`, slot);
    }
    return map;
  }, [timetable]);

  const busy = loading !== 'idle';

  const getLiveStatus = (day: string, startPeriod: number, endPeriod: number): ClassLiveStatus => {
    if (!now || !timetable || timetable.periodsInferred || day !== todayCode) return null;
    const startRef = REFERENCE_SLOT_TIMES.find((x) => x.slot === startPeriod);
    const endRef = REFERENCE_SLOT_TIMES.find((x) => x.slot === endPeriod);
    if (!startRef || !endRef) return null;
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const sMins = parseMinutes(startRef.start);
    const eMins = parseMinutes(endRef.end);
    if (nowMins >= sMins && nowMins <= eMins) return 'ongoing';
    if (nowMins > eMins) return 'completed';
    const daySessions = sessionsByDay.get(day) || [];
    const upcoming = daySessions.find((sess) => {
      const r = REFERENCE_SLOT_TIMES.find((x) => x.slot === sess.startPeriod);
      return r ? parseMinutes(r.start) > nowMins : false;
    });
    if (upcoming && upcoming.startPeriod === startPeriod) return 'next';
    return 'upcoming';
  };

  return (
    <div className="at-timetable at-time-redesign">
      <div className="at-time-heading">
        <div>
          <div className="at-section-label">
            <span className="at-label-dot" /> MY WEEKLY SCHEDULE
          </div>
          <h1>Class Timetable</h1>
          <p>Registered courses, LTPS components, sections and rooms from ERP.</p>
        </div>

        {timetable && (
          <div className="at-time-view-toggle" role="group" aria-label="Timetable view mode">
            <button
              type="button"
              className={desktopMode === 'grid' ? 'active' : ''}
              onClick={() => setDesktopMode('grid')}>
              Weekly Grid
            </button>
            <button
              type="button"
              className={desktopMode === 'cards' ? 'active' : ''}
              onClick={() => setDesktopMode('cards')}>
              Day Cards
            </button>
          </div>
        )}
      </div>

      <section className="at-term-card at-time-session">
        <div className="at-term-card-heading">
          <div className="at-term-icon">
            <CalendarDays size={19} />
          </div>
          <div>
            <strong>Academic session</strong>
            <p>Select the year and semester to load your weekly classes.</p>
          </div>
        </div>
        <div className="at-term-controls">
          <label>
            Academic year
            <select
              value={year}
              onChange={(event) => {
                setYear(event.target.value);
                setTimetable(null);
                setActiveDay('all');
              }}
              disabled={busy || !terms}>
              <option value="">{loading === 'terms' ? 'Loading years…' : 'Select year'}</option>
              {terms?.years.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Semester
            <select
              value={semester}
              onChange={(event) => {
                setSemester(event.target.value);
                setTimetable(null);
                setActiveDay('all');
              }}
              disabled={busy || !terms}>
              <option value="">
                {loading === 'terms' ? 'Loading semesters…' : 'Select semester'}
              </option>
              {terms?.semesters.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <button
            className="at-btn at-btn-primary"
            type="button"
            disabled={busy || !year || !semester}
            onClick={() => void sync()}>
            <RefreshCw size={16} className={loading === 'timetable' ? 'at-spin-icon' : ''} />
            {loading === 'timetable' ? 'Syncing…' : 'Sync timetable'}
          </button>
          <button
            type="button"
            className="at-icon-button at-terms-reload"
            aria-label="Reload timetable terms"
            title="Reload timetable terms"
            disabled={busy}
            onClick={() => void loadTerms(undefined, true)}>
            <RefreshCw size={17} />
          </button>
        </div>
      </section>

      {error && (
        <div role="alert" className="at-message at-message-error">
          {error}
        </div>
      )}

      {loading === 'timetable' && <LoadingSkeleton rows={4} label="Loading timetable" />}

      {timetable && (
        <>
          <section className="at-time-meta-panel" aria-label="Class legend and reference timings">
            <div className="at-time-meta-top">
              <div className="at-time-weights">
                <span className="at-time-meta-caption">LTPS weights</span>
                {(['L', 'T', 'P', 'S'] as const).map((part) => (
                  <span key={part} className={'at-time-weight at-time-weight--' + part}>
                    <strong>{part}</strong> {LTPS_LABELS[part].name} · {LTPS_LABELS[part].weight}%
                  </span>
                ))}
              </div>
              <span className="at-time-reference-note">
                <Clock3 size={14} /> {timetable.academicYear} · {timetable.semester}
              </span>
            </div>
            <div className="at-time-slots-scroll">
              <div className="at-time-slots-legend">
                {REFERENCE_SLOT_TIMES.map((slot) => (
                  <div className="at-time-slot-marker" key={slot.slot}>
                    <strong>S{slot.slot}</strong>
                    <span>
                      {slot.start} – {slot.end}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            {timetable.periodsInferred && (
              <p className="at-time-position-warning">
                ERP response had no readable period headers. Class slot numbers below are
                positions inferred from its columns; reference times above may not match those
                positions.
              </p>
            )}
          </section>

          {desktopMode === 'grid' && (
            <section className="at-panel at-time-grid-panel at-desktop-only-grid">
              <div className="at-time-grid-scroll">
                <table className="at-time-grid">
                  <thead>
                    <tr>
                      <th className="at-time-sticky">Period</th>
                      {timetable.days.map((day) => (
                        <th key={day} className={day === todayCode ? 'is-today-col' : ''}>
                          {DAY_NAMES[day] || day}
                          {day === todayCode ? ' (Today)' : ''}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visiblePeriods.map((period) => {
                      const ref = !timetable.periodsInferred
                        ? REFERENCE_SLOT_TIMES.find((x) => x.slot === period)
                        : undefined;
                      return (
                        <tr key={period}>
                          <th className="at-time-sticky">
                            S{period}
                            {ref && (
                              <span>
                                {ref.start} – {ref.end}
                              </span>
                            )}
                          </th>
                          {timetable.days.map((day) => {
                            const slot = classByDayPeriod.get(`${day}:${period}`);
                            const subj = slot?.courseCode
                              ? courseNames?.get(slot.courseCode.trim().toUpperCase())
                              : undefined;
                            return (
                              <td
                                key={`${day}:${period}`}
                                className={day === todayCode ? 'is-today-col' : ''}>
                                {slot && (
                                  <div
                                    className={
                                      'at-time-grid-cell at-time-grid-cell--' +
                                      (slot.component || 'unknown')
                                    }>
                                    <strong>{subj || slot.courseCode || slot.raw}</strong>
                                    <small>
                                      {slot.component || 'Class'}
                                      {slot.section ? ` · ${slot.section}` : ''}
                                    </small>
                                    {slot.room && (
                                      <small>
                                        <MapPin size={11} /> {slot.room}
                                      </small>
                                    )}
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <div className={desktopMode === 'cards' ? '' : 'at-mobile-only-cards'}>
              <nav className="at-time-day-tabs" aria-label="Timetable day filter">
                <button
                  type="button"
                  className={activeDay === 'all' ? 'active' : ''}
                  aria-pressed={activeDay === 'all'}
                  onClick={() => setActiveDay('all')}>
                  Full week
                </button>
                {timetable.days.map(day=>(
                  <button
                    type="button"
                    key={day}
                    className={activeDay === day ? 'active' : ''}
                    aria-pressed={activeDay === day}
                    onClick={() => setActiveDay(day)}>
                    {DAY_NAMES[day] || day}
                  </button>
                ))}
              </nav>

              <div
                className={
                  'at-time-day-grid ' + (activeDay !== 'all' ? 'at-time-day-grid--single' : '')
                }>
                {daysToShow.map((day) => {
                  const sessions = sessionsByDay.get(day) || [];
                  const number = timetable.days.indexOf(day) + 1;
                  return (
                    <section
                      className={'at-time-day-card ' + (day === todayCode ? 'is-today' : '')}
                      key={day}
                      aria-label={(DAY_NAMES[day] || day) + ' classes'}>
                      <header className="at-time-day-head">
                        <span className="at-time-day-number">
                          {String(number).padStart(2, '0')}
                        </span>
                        <div>
                          <h3>
                            {DAY_NAMES[day] || day}
                            {day === todayCode ? ' · Today' : ''}
                          </h3>
                          <p>{sessions.length ? 'Scheduled classes' : 'No classes listed'}</p>
                        </div>
                        <span className="at-time-day-count">
                          {sessions.length} {sessions.length === 1 ? 'class' : 'classes'}
                        </span>
                      </header>
                      <div className="at-time-day-lessons">
                        {sessions.map((session) => {
                          const subjectName = session.courseCode
                            ? courseNames?.get(session.courseCode.trim().toUpperCase())
                            : undefined;
                          const referenceTime = sessionReferenceTime(session,timetable.periodsInferred);
                          return (
                            <TimetableCard
                              key={
                                day +
                                '-' +
                                session.startPeriod +
                                '-' +
                                session.endPeriod +
                                '-' +
                                (session.courseCode || session.raw)
                              }
                              session={session}
                              subjectName={subjectName}
                              periodsInferred={timetable.periodsInferred}
                              referenceLabel={referenceTime}
                              liveStatus={getLiveStatus(
                                day,
                                session.startPeriod,
                                session.endPeriod,
                              )}
                            />
                          );
                        })}
                        {!sessions.length && (
                          <div className="at-time-no-lessons">
                            No classes scheduled for this day.
                          </div>
                        )}
                      </div>
                    </section>
                  );
                })}
              </div>
          </div>

          <p className="at-time-note">
            <ShieldCheck size={16} />
            Only class details returned by your authenticated university ERP session are shown. S1–S11
            slot times are reference times unless explicitly confirmed by ERP.
          </p>
        </>
      )}

      {!timetable && loading === 'idle' && !error && (
        <EmptyState
          icon={<CalendarDays size={24} />}
          title="Your weekly timetable will appear here"
          description="Select an academic year and semester above, then click Sync timetable."
        />
      )}
    </div>
  );
});
