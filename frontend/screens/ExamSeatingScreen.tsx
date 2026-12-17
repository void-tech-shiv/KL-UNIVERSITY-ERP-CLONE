'use client';

import { dashboardFetch } from '../lib/client/sessionExpiry';
import { fetchWithErpCache } from '../lib/client/erp_memory_cache';
import { memo, useEffect, useMemo, useState } from 'react';
import {
  BookOpen, CalendarCheck, CalendarDays, Clock3, MapPin, RefreshCw, ShieldCheck, Ticket,
} from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { ExamCard, type ExamSeatItem } from '../components/ExamCard';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { StatCard } from '../components/StatCard';

type ExamSeat = ExamSeatItem;
type SeatingResponse = { source: 'erp'; records: ExamSeat[]; count: number };
type Filter = 'all' | 'upcoming' | 'past';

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

function prettyDate(date: string) {
  const value = new Date(date + 'T12:00:00');
  return Number.isNaN(value.getTime())
    ? date
    : value.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function localToday() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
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
  const [filter, setFilter] = useState<Filter>('all');

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      try {
        const json = await fetchWithErpCache<unknown>(
          'erp:seating',
          async (innerSignal) => {
            const response = await dashboardFetch('/api/erp/seating', {
              credentials: 'same-origin',
              cache: 'no-store',
              signal: innerSignal,
            });
            if (!response.ok) {
              throw new Error(
                response.status === 401
                  ? 'Your ERP session has expired. Please sign in again.'
                  : 'Could not fetch exam seating from ERP. Please retry.',
              );
            }
            return response.json();
          },
          { forceRefresh: refresh > 0, staleTimeMs: 3 * 60_000, maxAgeMs: 12 * 60_000, signal: controller.signal },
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

  const today = localToday();
  const upcoming = useMemo(
    () =>
      (records?.filter((r) => r.examDate >= today) || []).sort((a, b) =>
        a.examDate.localeCompare(b.examDate),
      ),
    [records, today],
  );
  const past = useMemo(() => records?.filter((r) => r.examDate < today) || [], [records, today]);
  const nearestExam = upcoming[0] || null;

  const shown = useMemo(() => {
    const list = filter === 'upcoming' ? upcoming : filter === 'past' ? past : records || [];
    return [...list].sort((a, b) =>
      filter === 'upcoming' ? a.examDate.localeCompare(b.examDate) : b.examDate.localeCompare(a.examDate),
    );
  }, [filter, upcoming, past, records]);

  return (
    <div className="at-seating">
      <div className="at-seating-heading">
        <div>
          <div className="at-section-label">
            <span className="at-label-dot" /> EXAM DETAILS
          </div>
          <h1>Exam Seating Plan</h1>
          <p>Dates, exam slots and allotted rooms from your KL ERP account.</p>
        </div>
        <button
          className="at-btn at-btn-primary"
          type="button"
          disabled={loading}
          onClick={() => setRefresh((n) => n + 1)}>
          <RefreshCw size={16} className={loading ? 'at-spin-icon' : ''} />
          {loading ? 'Loading…' : 'Refresh seating'}
        </button>
      </div>

      {error && (
        <div className="at-message at-message-error" role="alert">
          {error}
        </div>
      )}

      {loading && !records && <LoadingSkeleton variant="cards" rows={3} label="Loading seating plan" />}

      {records && (
        <>
          <div className="at-seating-stats">
            <StatCard
              tone="peach"
              icon={<Ticket size={20} />}
              value={upcoming.length}
              label="Upcoming Exams"
              alertBorder={upcoming.length > 0}
              meta="Today and upcoming dates"
            />
            <StatCard
              tone="mint"
              icon={<CalendarCheck size={20} />}
              value={past.length}
              label="Completed Exams"
              meta="Before today"
            />
            <StatCard
              tone="sky"
              icon={<CalendarDays size={20} />}
              value={records.length}
              label="Total Entries"
              meta="All ERP seating pages"
            />
            <StatCard
              tone="lavender"
              icon={<MapPin size={20} />}
              value={nearestExam ? nearestExam.roomNo : '—'}
              label="Nearest Exam Room"
              meta={
                nearestExam
                  ? `${prettyDate(nearestExam.examDate)} · ${nearestExam.courseCode}`
                  : 'No upcoming exam'
              }
            />
          </div>

          <section className="at-panel at-seating-panel">
            <div className="at-panel-head at-seating-panel-head">
              <div>
                <h2>Room allotments</h2>
                <p>Select a filter to review upcoming or completed examinations.</p>
              </div>
              <div className="at-seating-filters" role="group" aria-label="Exam date filter">
                {(
                  [
                    ['all', 'All'],
                    ['upcoming', 'Upcoming'],
                    ['past', 'Past'],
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
                    filter === 'upcoming'
                      ? 'No upcoming exams listed'
                      : filter === 'past'
                        ? 'No past exams listed'
                        : 'No exam allotments found'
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
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((seat) => {
                        const resolvedCourse = courseNames?.get(
                          seat.courseCode.trim().toUpperCase(),
                        );
                        return (
                          <tr key={seat.refId}>
                            <td>
                              <div className="at-seating-date">
                                <CalendarDays size={15} />
                                <strong>{prettyDate(seat.examDate)}</strong>
                              </div>
                              <small>
                                {seat.examDate >= today ? 'Upcoming / today' : 'Past date'}
                              </small>
                            </td>
                            <td>
                              <span className="at-seating-course">
                                <BookOpen size={15} />
                                {resolvedCourse || seat.courseCode}
                              </span>
                              {resolvedCourse &&
                                resolvedCourse.toUpperCase() !== seat.courseCode.toUpperCase() && (
                                  <small
                                    style={{
                                      display: 'block',
                                      color: 'var(--text-secondary)',
                                      fontSize: 11.5,
                                    }}>
                                    {seat.courseCode}
                                  </small>
                                )}
                            </td>
                            <td>{seat.examType}</td>
                            <td>
                              <span className="at-seating-slot">
                                <Clock3 size={13} />
                                {seat.examSlot.toUpperCase()}
                              </span>
                            </td>
                            <td>
                              <span className="at-seating-room">
                                <MapPin size={14} />
                                {seat.roomNo}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="at-seating-mobile-list">
                  {shown.map((seat) => (
                    <ExamCard
                      key={seat.refId + '-card'}
                      seat={seat}
                      courseName={courseNames?.get(seat.courseCode.trim().toUpperCase())}
                      isUpcoming={seat.examDate >= today}
                    />
                  ))}
                </div>
              </>
            )}
          </section>

          <div className="at-seating-notice">
            <ShieldCheck size={17} />
            <p>
              Exam dates, slots and rooms are displayed exactly as provided by the university ERP.
              Verify your official hall ticket and portal notices before every exam.
            </p>
          </div>
        </>
      )}
    </div>
  );
});
