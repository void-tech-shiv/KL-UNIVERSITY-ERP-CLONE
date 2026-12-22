'use client';

import { memo } from 'react';
import { Clock3, MapPin } from 'lucide-react';
import {
  LTPS_LABELS, sessionReferenceTime, sessionSlotLabel, type ClassSession,
} from '../lib/timetable_display';
import { formatCourseTitle } from '../lib/text_format';
import type { ScheduleStatus } from '../lib/schedule_engine';

export type ClassLiveStatus =
  | 'ongoing'
  | 'starting-soon'
  | 'next'
  | 'today'
  | 'upcoming'
  | 'completed'
  | 'cancelled'
  | 'unavailable'
  | null;

export function mapScheduleStatusToClassLiveStatus(status: ScheduleStatus | null, isNext = false): ClassLiveStatus {
  switch (status) {
    case 'ONGOING':
      return 'ongoing';
    case 'STARTING_SOON':
      return 'starting-soon';
    case 'COMPLETED':
      return 'completed';
    case 'CANCELLED':
      return 'cancelled';
    case 'TIME_UNAVAILABLE':
      return 'unavailable';
    case 'TODAY':
      return isNext ? 'next' : 'today';
    case 'UPCOMING':
      return isNext ? 'next' : 'upcoming';
    default:
      return null;
  }
}

export const TimetableCard = memo(function TimetableCard({
  session,
  subjectName,
  periodsInferred,
  referenceLabel,
  liveStatus = null,
  countdown,
  isOverlapping = false,
  variant = 'card',
}: {
  session: ClassSession;
  subjectName?: string;
  periodsInferred: boolean;
  referenceLabel?: string | null;
  liveStatus?: ClassLiveStatus;
  countdown?: string;
  isOverlapping?: boolean;
  variant?: 'card' | 'timeline';
}) {
  const reference =
    referenceLabel !== undefined ? referenceLabel : sessionReferenceTime(session, periodsInferred);
  const kind = session.component || 'unknown';
  const rawTitle = subjectName || session.courseCode || session.raw;
  const title = formatCourseTitle(rawTitle);
  const timeDisplay = reference || 'Time unavailable';
  const isTimeUnavailable = !reference || liveStatus === 'unavailable';

  const modifier =
    liveStatus === 'ongoing'
      ? ' is-ongoing'
      : liveStatus === 'starting-soon'
        ? ' is-starting-soon'
        : liveStatus === 'next'
          ? ' is-next'
          : liveStatus === 'completed'
            ? ' is-done'
            : liveStatus === 'cancelled'
              ? ' is-cancelled'
              : liveStatus === 'unavailable'
                ? ' is-unavailable'
                : '';

  return (
    <article
      className={
        'at-tt-card at-tt-card--' +
        kind +
        modifier +
        (variant === 'timeline' ? ' at-tt-card--timeline' : '')
      }>
      <div className="at-tt-card-time">
        <span className="at-tt-slot">{sessionSlotLabel(session)}</span>
        <span className="at-tt-range">
          <Clock3 size={12} aria-hidden="true" />
          {timeDisplay}
        </span>
      </div>

      <div className="at-tt-card-body">
        <div className="at-tt-card-head">
          <strong>{title}</strong>
          {liveStatus === 'ongoing' && <span className="at-live-tag at-live-tag--now">Ongoing</span>}
          {liveStatus === 'starting-soon' && (
            <span className="at-live-tag at-live-tag--soon">Starting Soon</span>
          )}
          {liveStatus === 'next' && <span className="at-live-tag at-live-tag--next">Next</span>}
          {liveStatus === 'completed' && (
            <span className="at-live-tag at-live-tag--done">Completed</span>
          )}
          {liveStatus === 'cancelled' && (
            <span className="at-live-tag at-live-tag--cancelled">Cancelled</span>
          )}
          {isOverlapping && <span className="at-live-tag at-live-tag--overlap">Overlap</span>}
        </div>

        <div className="at-tt-card-meta">
          {subjectName &&
            session.courseCode &&
            subjectName.toUpperCase() !== session.courseCode.toUpperCase() && (
              <span>{session.courseCode}</span>
            )}
          {session.component && (
            <span className={'at-comp-pill at-comp-pill--' + session.component}>
              {session.component} · {LTPS_LABELS[session.component].name}
            </span>
          )}
          {session.section && <span className="at-tt-sec">{session.section}</span>}
          {countdown && liveStatus !== 'completed' && !isTimeUnavailable && (
            <span className={'at-tt-countdown at-tt-countdown--' + (liveStatus || 'upcoming')}>
              {countdown}
            </span>
          )}
        </div>
      </div>

      <div className="at-tt-card-room">
        <MapPin size={14} aria-hidden="true" />
        <span>{session.room || 'Room not listed'}</span>
      </div>
    </article>
  );
});
