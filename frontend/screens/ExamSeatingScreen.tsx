'use client';

import { memo, useEffect, useMemo, useState } from 'react';
import {
  BookOpen, CalendarCheck, CalendarClock, CalendarDays, Clock3, Layers, MapPin,
  RefreshCw, ShieldCheck,
} from 'lucide-react';
import { CACHE_FRESHNESS_MS, CACHE_RETENTION_MS } from '../lib/client/cache_policy';
import { fetchWithErpCache } from '../lib/client/erp_memory_cache';
import { dashboardJsonFetch } from '../lib/client/sessionExpiry';
import { useVisibleMinuteClock } from '../lib/client/use_visible_clock';
import {
  evaluateExamSeatingByDate,
  filterExamSeatingByDate,
  getAcademicDateParts,
  type ExamDateFilter,
} from '../lib/schedule_engine';
import { EmptyState } from '../components/EmptyState';
import { ExamCard, type ExamSeatItem } from '../components/ExamCard';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { StatCard } from '../components/StatCard';

type ExamSeat = ExamSeatItem;
type SeatingResponse = { source: 'erp'; records: ExamSeat[]; count: number };

function isSeating(value: unknown): value is SeatingResponse {
  if (!value || typeof value !== 'object') return false;
  const result = value as Partial<SeatingResponse>;
  return (
    result.source === 'erp' &&
    Array.isArray(result.records) &&
    result.records.length <= 300 &&
    result.count === result.records.length &&
    result.records.every((record: unknown) => {
      if (!record || typeof record !== 'object') return false;
      const s = record as Record<string, unknown>;
      return (
        ['refId', 'examDate', 'examType', 'examSlot', 'courseCode', 'roomNo'].every(
          (k) => typeof s[k] === 'string' && Boolean(s[k]) && (s[k] as string).length <= 100,
        ) && /^\d{4}-\d{2}-\d{2}$/.test(s.examDate as string)
      );
    })
  );
}

export default memo(function ExamSeatingScreen({
  courseNames,
}: {
  courseNames?: ReadonlyMap<string, string>;
} = {}) {
  const [records, setRecords] = useState<ExamSeat[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState<ExamDateFilter>('all');
  const [nextMidnightMs, setNextMidnightMs] = useState<number | null>(null);

  const now = useVisibleMinuteClock('seating', nextMidnightMs);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      try {
        const json = await fetchWithErpCache<unknown>(
          'erp:seating',
          (innerSignal) =>
            dashboardJsonFetch<unknown>(
              '/api/erp/seating',
              { signal: innerSignal },
              'Could not fetch exam seating from ERP. Please retry.',
            ),
          {
            forceRefresh: refresh > 0,
            staleTimeMs: CACHE_FRESHNESS_MS.seating,
            maxAgeMs: CACHE_RETENTION_MS.seating,
            signal: controller.signal,
          },
        );
        if (!isSeating(json)) throw new Error('ERP returned an unexpected seating plan format.');
        if (!controller.signal.aborted) setRecords(json.records);
      } catch (e) {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : 'Failed to fetch exam seating.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [refresh]);

  const nowMs = now ? now.getTime() : Date.now();
  const academicClock = useMemo(() => getAcademicDateParts(nowMs), [nowMs]);

  useEffect(() => {
    setNextMidnightMs(academicClock.nextMidnightMs);
  }, [academicClock.nextMidnightMs]);

  const evaluation = useMemo(
    () => evaluateExamSeatingByDate(records || [], nowMs),
    [records, nowMs],
  );

  const shown = useMemo(
    () => filterExamSeatingByDate(evaluation, filter),
    [evaluation, filter],
  );

  const nearestUpcoming = evaluation.nextUpcomingExam;
  const nearestExam = evaluation.todayExams[0] || nearestUpcoming || null;

  return (
    <div className="at-seating">
      <div className="at-v10-page-header">
        <div className="at-v10-page-header-copy">
          <h1>Exam Seating Plan</h1>
          <p>Dates, assigned exam slots, and room allocations.</p>
        </div>
        <div className="at-v10-page-actions">
          <button
            className="at-btn at-btn-primary at-btn-sm"
            type="button"
            disabled={loading}
            onClick={() => setRefresh((n) => n + 1)}>
            <RefreshCw size={15} className={loading ? 'at-spin-icon' : ''} />
            {loading ? 'Loading…' : 'Refresh seating'}
          </button>
        </div>
      </div>

      {error && (
        <div className="at-message at-message-error" role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span>{error}</span>
          <button type="button" className="at-btn at-btn-outline at-btn-sm" onClick={() => setRefresh((n) => n + 1)}>
            Retry
          </button>
        </div>
      )}

      {loading && !records && <LoadingSkeleton variant="table" rows={4} label="Loading seating plan" />}

      {records && (
        <>
          <div className="at-seating-stats at-seating-stats--5">
            <StatCard
              tone="mint"
              icon={<CalendarDays size={20} />}
              value={evaluation.summary.todayCount}
              label="Today's Exams"
              alertBorder={evaluation.summary.todayCount > 0}
              meta={
                evaluation.todayExams[0]
                  ? `${evaluation.todayExams[0].exam.courseCode} · Room ${evaluation.todayExams[0].exam.roomNo}`
                  : `${evaluation.todayIso} (IST)`
              }
            />
            <StatCard
              tone="sky"
              icon={<CalendarClock size={20} />}
              value={evaluation.summary.upcomingCount}
              label="Upcoming Exams"
              alertBorder={evaluation.summary.upcomingCount > 0}
              meta={
                nearestUpcoming
                  ? `Next: ${nearestUpcoming.dateFormatted} · Room ${nearestUpcoming.exam.roomNo}`
                  : 'No upcoming exams.'
              }
            />
            <StatCard
              tone="peach"
              icon={<CalendarCheck size={20} />}
              value={evaluation.summary.pastCount}
              label="Past Exams"
              meta="Before today (IST)"
            />
            <StatCard
              tone="lavender"
              icon={<Layers size={20} />}
              value={evaluation.summary.total}
              label="Total Exams"
              meta="All ERP seating entries"
            />
            <StatCard
              tone="mint"
              icon={<MapPin size={20} />}
              value={nearestExam ? nearestExam.exam.roomNo : '—'}
              label="Nearest Exam Room"
              alertBorder={Boolean(nearestExam)}
              meta={
                evaluation.todayExams[0]
                  ? `${evaluation.todayExams[0].exam.courseCode} · Today (${evaluation.todayExams[0].exam.examSlot.toUpperCase()})`
                  : nearestUpcoming
                    ? `${nearestUpcoming.exam.courseCode} · ${nearestUpcoming.dateFormatted}`
                    : 'No upcoming exams.'
              }
            />
          </div>

          <section className="at-panel at-seating-panel">
            <div className="at-panel-head at-seating-panel-head">
              <div>
                <h2>Room allotments</h2>
                <p>Select a filter to review today&apos;s, upcoming, or past examinations.</p>
              </div>
              <div className="at-seating-filters" role="group" aria-label="Exam date filter">
                {(
                  [
                    ['all', `All (${evaluation.summary.total})`],
                    ['today', `Today (${evaluation.summary.todayCount})`],
                    ['upcoming', `Upcoming (${evaluation.summary.upcomingCount})`],
                    ['past', `Past (${evaluation.summary.pastCount})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    className={filter === key ? 'active' : ''}
                    aria-pressed={filter === key}>
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {!shown.length && (
              <div style={{ padding: 16 }}>
                <EmptyState
                  compact
                  icon={<CalendarDays size={22} />}
                  title={
                    filter === 'today'
                      ? 'No exams scheduled today.'
                      : filter === 'upcoming'
                        ? 'No upcoming exams.'
                        : filter === 'past'
                          ? 'No past exams found.'
                          : 'No exam allotments found.'
                  }
                  description="Only entries returned by the ERP are displayed. Check the official portal for updates."
                />
              </div>
            )}

            {shown.length > 0 && (
              <>
                <div className="at-seating-table-wrap">
                  <table className="at-seating-table">
                    <thead>
                      <tr>
                        <th>Exam date</th>
                        <th>Course</th>
                        <th>Exam type</th>
                        <th>Slot</th>
                        <th>Allotted room</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((item) => {
                        const { exam } = item;
                        const resolvedCourse = courseNames?.get(
                          exam.courseCode.trim().toUpperCase(),
                        );
                        return (
                          <tr key={exam.refId}>
                            <td>
                              <div className="at-seating-date">
                                <CalendarDays size={15} />
                                <strong>{item.dateFormatted}</strong>
                              </div>
                              <small>{item.label}</small>
                            </td>
                            <td>
                              <span className="at-seating-course">
                                <BookOpen size={15} />
                                {resolvedCourse || exam.courseCode}
                              </span>
                              {resolvedCourse &&
                                resolvedCourse.toUpperCase() !== exam.courseCode.toUpperCase() && (
                                  <small className="at-seating-subcode">{exam.courseCode}</small>
                                )}
                            </td>
                            <td>
                              <span className="at-exam-type-pill">{exam.examType}</span>
                            </td>
                            <td>
                              <span className="at-seating-slot">
                                <Clock3 size={13} />
                                {exam.examSlot.toUpperCase()}
                              </span>
                            </td>
                            <td>
                              <span className="at-seating-room">
                                <MapPin size={14} />
                                {exam.roomNo}
                              </span>
                            </td>
                            <td>
                              <span className={'at-exam-badge at-exam-badge--' + item.tone}>
                                {item.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="at-seating-mobile-list">
                  {shown.map((item) => (
                    <ExamCard
                      key={item.exam.refId + '-card'}
                      seat={item.exam}
                      evaluated={item}
                      courseName={courseNames?.get(item.exam.courseCode.trim().toUpperCase())}
                    />
                  ))}
                </div>
              </>
            )}
          </section>

          <div className="at-seating-notice">
            <ShieldCheck size={17} />
            <p>
              Exam dates, AM/PM slots, and rooms are displayed exactly as provided by the
              university ERP in Asia/Kolkata (IST). Verify your official hall ticket and portal
              notices before every exam.
            </p>
          </div>
        </>
      )}
    </div>
  );
});
