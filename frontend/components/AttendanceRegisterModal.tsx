'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, CheckCircle2, Clock3, HelpCircle, RefreshCw, X, XCircle } from 'lucide-react';
import type { Part } from '../lib/calculator';
import type { AttendanceRegisterDetail } from '../lib/client/attendance_register_api';

const PART_LABELS: Record<Part, string> = {
  L: 'Lecture (L)',
  T: 'Tutorial (T)',
  P: 'Practical (P)',
  S: 'Skill (S)',
};

export type RegisterFilter = 'all' | 'present' | 'absent';

function formatIsoDateLabel(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function AttendanceRegisterModal({
  open,
  courseCode,
  courseName,
  component,
  section,
  target = 75,
  loading,
  refreshing,
  error,
  data,
  onClose,
  onRefresh,
}: {
  open: boolean;
  courseCode: string;
  courseName: string;
  component: Part;
  section?: string;
  target?: number;
  loading: boolean;
  refreshing: boolean;
  error: string;
  data: AttendanceRegisterDetail | null;
  onClose: () => void;
  onRefresh: () => void;
}) {
  const [filter, setFilter] = useState<RegisterFilter>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setFilter('all');
    setFromDate('');
    setToDate('');
    const handleKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') {
        evt.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    const id = window.setTimeout(() => closeBtnRef.current?.focus(), 20);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.clearTimeout(id);
    };
  }, [open, onClose]);

  const dateFilteredRecords = useMemo(() => {
    const records = data?.records || [];
    if (!fromDate && !toDate) return records;
    return records.filter((r) => {
      if (fromDate && r.date < fromDate) return false;
      if (toDate && r.date > toDate) return false;
      return true;
    });
  }, [data, fromDate, toDate]);

  const counts = useMemo(() => {
    const present = dateFilteredRecords.filter((r) => r.status === 'present').length;
    const absent = dateFilteredRecords.filter((r) => r.status === 'absent').length;
    const unknown = dateFilteredRecords.filter((r) => r.status === 'unknown').length;
    return { all: dateFilteredRecords.length, present, absent, unknown };
  }, [dateFilteredRecords]);

  const filteredRecords = useMemo(() => {
    if (filter === 'present') return dateFilteredRecords.filter((r) => r.status === 'present');
    if (filter === 'absent') return dateFilteredRecords.filter((r) => r.status === 'absent');
    return dateFilteredRecords;
  }, [dateFilteredRecords, filter]);

  if (!open) return null;

  const displayName = data?.courseName || courseName;
  const displayCode = data?.courseCode || courseCode;
  const displaySection = data?.section || section || '';
  const conducted = data?.conducted ?? 0;
  const present = data?.present ?? 0;
  const absent = data?.absent ?? 0;
  const percentage = data?.percentage ?? 0;
  const isSafe = percentage >= target;

  return (
    <div
      className="at-reg-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}>
      <div
        className="at-reg-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="at-reg-modal-title">
        <header className="at-reg-modal-head">
          <div className="at-reg-head-title">
            <div className="at-reg-head-badges">
              <span className="at-reg-code-pill">{displayCode}</span>
              <span className="at-reg-comp-pill">{PART_LABELS[component]}</span>
              {displaySection && <span className="at-reg-sec-pill">{displaySection}</span>}
            </div>
            <h2 id="at-reg-modal-title">{displayName}</h2>
          </div>
          <div className="at-reg-head-actions">
            <button
              type="button"
              className="at-icon-button"
              onClick={onRefresh}
              disabled={loading || refreshing}
              title="Refresh register"
              aria-label="Refresh attendance register">
              <RefreshCw size={16} className={refreshing ? 'at-spin' : ''} />
            </button>
            <button
              ref={closeBtnRef}
              type="button"
              className="at-icon-button"
              onClick={onClose}
              title="Close"
              aria-label="Close attendance register modal">
              <X size={17} />
            </button>
          </div>
        </header>

        {loading && !data ? (
          <div className="at-reg-skeleton" aria-busy="true" aria-label="Loading attendance register">
            <div className="at-reg-skel-summary" />
            <div className="at-reg-skel-list">
              <div className="at-reg-skel-row" />
              <div className="at-reg-skel-row" />
              <div className="at-reg-skel-row" />
              <div className="at-reg-skel-row" />
              <div className="at-reg-skel-row" />
            </div>
          </div>
        ) : error && !data ? (
          <div className="at-reg-error" role="alert">
            <XCircle size={24} />
            <strong>Unable to load register details</strong>
            <p>{error}</p>
            <button type="button" className="at-btn at-btn-primary" onClick={onRefresh}>
              <RefreshCw size={15} /> Retry
            </button>
          </div>
        ) : (
          <>
            {error && (
              <div className="at-message at-message-error" role="alert">
                {error}
              </div>
            )}

            <section className="at-reg-summary-card">
              <div className="at-reg-metrics-row">
                <div className="at-reg-metric">
                  <span>Conducted</span>
                  <strong>{conducted}</strong>
                </div>
                <div className="at-reg-metric is-present">
                  <span>Present</span>
                  <strong>{present}</strong>
                </div>
                <div className="at-reg-metric is-absent">
                  <span>Absent</span>
                  <strong>{absent}</strong>
                </div>
                <div className="at-reg-metric">
                  <span>Percentage</span>
                  <strong className={isSafe ? 'at-text-success' : 'at-text-danger'}>
                    {percentage}%
                  </strong>
                </div>
              </div>
              <div className="at-reg-progress-wrap">
                <span
                  className="at-progress"
                  role="progressbar"
                  aria-label="Component attendance percentage"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(percentage)}>
                  <span
                    className={'at-progress-fill ' + (isSafe ? 'at-fill-success' : 'at-fill-danger')}
                    style={{ width: `${Math.min(100, Math.max(0, percentage))}%` }}
                  />
                </span>
              </div>
            </section>

            <div className="at-reg-filter-bar" role="group" aria-label="Filter register records">
              {(
                [
                  ['all', `All (${counts.all})`],
                  ['present', `Present (${counts.present})`],
                  ['absent', `Absent (${counts.absent})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={'at-reg-filter-pill ' + (filter === key ? 'is-active' : '')}
                  aria-pressed={filter === key}
                  onClick={() => setFilter(key)}>
                  {label}
                </button>
              ))}
            </div>

            {(data?.records.length ?? 0) > 0 && (
              <div className="at-reg-date-filters" aria-label="Filter by date range">
                <label className="at-reg-date-input-wrap">
                  <span>From</span>
                  <input
                    type="date"
                    aria-label="Filter register from date"
                    value={fromDate}
                    max={toDate || undefined}
                    onChange={(e) => setFromDate(e.target.value)}
                  />
                </label>
                <label className="at-reg-date-input-wrap">
                  <span>To</span>
                  <input
                    type="date"
                    aria-label="Filter register to date"
                    value={toDate}
                    min={fromDate || undefined}
                    onChange={(e) => setToDate(e.target.value)}
                  />
                </label>
                {(fromDate || toDate) && (
                  <button
                    type="button"
                    className="at-reg-filter-pill"
                    onClick={() => {
                      setFromDate('');
                      setToDate('');
                    }}>
                    Clear dates
                  </button>
                )}
              </div>
            )}

            <div className="at-reg-scroll" tabIndex={0} aria-label="Date and hour attendance records">
              {filteredRecords.length === 0 ? (
                <div className="at-reg-empty">
                  <CalendarDays size={22} />
                  <strong>No records to display</strong>
                  <p>
                    {(data?.records.length ?? 0) === 0
                      ? 'The university ERP has not recorded date-wise sessions for this component yet.'
                      : 'No sessions match the selected attendance or date range filter.'}
                  </p>
                </div>
              ) : (
                <ul className="at-reg-list">
                  {filteredRecords.map((rec) => {
                    const statusLabel =
                      rec.status === 'present'
                        ? 'Present'
                        : rec.status === 'absent'
                          ? 'Absent'
                          : rec.rawStatus || 'Other';
                    const toneClass =
                      rec.status === 'present'
                        ? 'is-present'
                        : rec.status === 'absent'
                          ? 'is-absent'
                          : 'is-unknown';
                    const StatusIcon =
                      rec.status === 'present'
                        ? CheckCircle2
                        : rec.status === 'absent'
                          ? XCircle
                          : HelpCircle;

                    return (
                      <li key={`${rec.date}-${rec.hour}`} className="at-reg-row">
                        <div className="at-reg-row-left">
                          <span className="at-reg-date">
                            <CalendarDays size={14} aria-hidden="true" />
                            <strong>{formatIsoDateLabel(rec.date)}</strong>
                            <small>({rec.date})</small>
                          </span>
                          <span className="at-reg-hour">
                            <Clock3 size={13} aria-hidden="true" /> Hour {rec.hour}
                          </span>
                        </div>
                        <span className={`at-reg-status-badge ${toneClass}`}>
                          <StatusIcon size={14} aria-hidden="true" />
                          <span>{statusLabel}</span>
                          {rec.rawStatus && (
                            <small aria-hidden="true">· {rec.rawStatus}</small>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
