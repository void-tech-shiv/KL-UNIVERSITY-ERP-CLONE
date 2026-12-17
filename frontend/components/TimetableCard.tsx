'use client';

import { memo } from 'react';
import { Clock3, MapPin } from 'lucide-react';
import {
  LTPS_LABELS, sessionReferenceTime, sessionSlotLabel, type ClassSession,
} from '../lib/timetable_display';

export type ClassLiveStatus = 'ongoing' | 'next' | 'upcoming' | 'completed' | null;

export const TimetableCard = memo(function TimetableCard({
  session,
  subjectName,
  periodsInferred,
  referenceLabel,
  liveStatus = null,
}: {
  session: ClassSession;
  subjectName?: string;
  periodsInferred: boolean;
  referenceLabel?: string | null;
  liveStatus?: ClassLiveStatus;
}) {
  const reference =
    referenceLabel !== undefined ? referenceLabel : sessionReferenceTime(session, periodsInferred);
  const kind = session.component || 'unknown';
  const title = subjectName || session.courseCode || session.raw;

  return (
    <article
      className={
        'at-tt-card at-tt-card--' +
        kind +
        (liveStatus === 'ongoing'
          ? ' is-ongoing'
          : liveStatus === 'next'
            ? ' is-next'
            : liveStatus === 'completed'
              ? ' is-done'
              : '')
      }>
      <div className="at-tt-card-time">
        <span className="at-tt-slot">{sessionSlotLabel(session)}</span>
        <span className="at-tt-range">
          <Clock3 size={12} aria-hidden="true" />
          {reference || (periodsInferred ? 'Position only' : 'Time unlisted')}
        </span>
      </div>

      <div className="at-tt-card-body">
        <div className="at-tt-card-head">
          <strong>{title}</strong>
          {liveStatus === 'ongoing' && <span className="at-live-tag at-live-tag--now">Ongoing</span>}
          {liveStatus === 'next' && <span className="at-live-tag at-live-tag--next">Next</span>}
        </div>

        <div className="at-tt-card-meta">
          {subjectName && session.courseCode && subjectName.toUpperCase() !== session.courseCode.toUpperCase() && (
            <span>{session.courseCode}</span>
          )}
          {session.component && (
            <span className={'at-comp-pill at-comp-pill--' + session.component}>
              {session.component} · {LTPS_LABELS[session.component].name}
            </span>
          )}
          {session.section && <span className="at-tt-sec">{session.section}</span>}
        </div>
      </div>

      <div className="at-tt-card-room">
        <MapPin size={14} aria-hidden="true" />
        <span>{session.room || 'Room not listed'}</span>
      </div>
    </article>
  );
});
