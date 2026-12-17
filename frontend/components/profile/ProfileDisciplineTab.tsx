'use client';

import { AlertCircle, CalendarRange, Gavel, RefreshCw, ShieldCheck } from 'lucide-react';
import type { DisciplineResponse } from '../../lib/profile_types';
import { EmptyState } from '../EmptyState';
import { LoadingSkeleton } from '../LoadingSkeleton';

export function ProfileDisciplineTab({
  data,
  loading,
  error,
  errorCode,
  onRetry,
}: {
  data: DisciplineResponse | null;
  loading: boolean;
  error: string;
  errorCode?: string;
  onRetry: () => void;
}) {
  if (loading && !data) {
    return <LoadingSkeleton rows={2} variant="list" label="Loading disciplinary status" />;
  }

  if (error) {
    return (
      <section className="at-card at-discipline-error-card" role="alert" data-error-code={errorCode || undefined}>
        <div className="at-discipline-status-icon is-error" aria-hidden="true">
          <AlertCircle size={24} />
        </div>
        <div className="at-discipline-status-copy">
          <h3>Unable to load disciplinary records.</h3>
          <p>{error}</p>
        </div>
        <button type="button" className="at-btn at-btn-primary at-btn-sm" onClick={onRetry}>
          <RefreshCw size={15} /> Retry
        </button>
      </section>
    );
  }

  if (!data) {
    return null;
  }

  // Strictly require authenticated, verified ERP source confirmation before showing clean standing.
  if (data.upstreamVerified && data.confirmedNoRecords && data.records.length === 0) {
    return (
      <section className="at-card at-discipline-empty-card">
        <div className="at-discipline-clean-badge" aria-hidden="true">
          <ShieldCheck size={28} strokeWidth={2.1} />
        </div>
        <h2>No Discipline Issues Found</h2>
        <p>Your ERP currently shows no disciplinary records.</p>
      </section>
    );
  }

  if (!data.upstreamVerified || (!data.confirmedNoRecords && data.records.length === 0)) {
    return (
      <EmptyState
        icon={<AlertCircle size={22} />}
        tag="Verification Needed"
        title="Unable to load disciplinary records."
        description="The ERP disciplinary section could not be confirmed for this session. Retry once upstream verification is available."
        action={
          <button type="button" className="at-btn at-btn-primary at-btn-sm" onClick={onRetry}>
            <RefreshCw size={15} /> Retry
          </button>
        }
      />
    );
  }

  return (
    <div className="at-profile-stack">
      <div className="at-card at-discipline-summary-bar">
        <div className="at-discipline-summary-left">
          <span className="at-stat-icon at-stat-icon--peach">
            <Gavel size={19} aria-hidden="true" />
          </span>
          <div>
            <strong>{data.records.length} Discipline Record{data.records.length === 1 ? '' : 's'}</strong>
            <span>Displayed from authenticated session memory only</span>
          </div>
        </div>
      </div>

      <div className="at-discipline-list">
        {data.records.map((record) => (
          <article key={record.id} className="at-card at-discipline-record-card">
            <div className="at-discipline-record-head">
              <span className="at-pill at-pill--warning">{record.academicYear || 'Academic Year N/A'}</span>
              <span className="at-discipline-dates">
                <CalendarRange size={14} aria-hidden="true" />{' '}
                {record.suspensionStartDate || record.suspensionEndDate
                  ? `Suspension: ${record.suspensionStartDate || '—'} to ${record.suspensionEndDate || '—'}`
                  : 'No suspension period listed'}
              </span>
            </div>
            <h3>{record.incidentDescription}</h3>
            <div className="at-discipline-detail-grid">
              <div>
                <span>Punishment Description</span>
                <strong>{record.punishmentDescription}</strong>
              </div>
              <div>
                <span>Suspension Start Date</span>
                <strong>{record.suspensionStartDate || 'Not applicable'}</strong>
              </div>
              <div>
                <span>Suspension End Date</span>
                <strong>{record.suspensionEndDate || 'Not applicable'}</strong>
              </div>
              <div>
                <span>Academic Year</span>
                <strong>{record.academicYear || 'Not provided'}</strong>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
