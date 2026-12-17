'use client';

import { memo } from 'react';
import { BookOpen, CalendarDays, Clock3, MapPin } from 'lucide-react';

export type ExamSeatItem = {
  refId: string;
  examDate: string;
  examType: string;
  examSlot: string;
  courseCode: string;
  roomNo: string;
};

export function formatExamDateParts(date: string) {
  const parsed = new Date(date + 'T12:00:00');
  if (Number.isNaN(parsed.getTime())) {
    return { day: date, monthYear: '', full: date };
  }
  return {
    day: parsed.toLocaleDateString('en-IN', { day: '2-digit' }),
    monthYear: parsed.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }),
    full: parsed.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
  };
}

export const ExamCard = memo(function ExamCard({
  seat,
  courseName,
  isUpcoming,
}: {
  seat: ExamSeatItem;
  courseName?: string;
  isUpcoming: boolean;
}) {
  const dateParts = formatExamDateParts(seat.examDate);
  const displayName = courseName || seat.courseCode;

  return (
    <article className={'at-exam-card ' + (isUpcoming ? 'is-upcoming' : 'is-past')}>
      <div className="at-exam-card-date">
        <CalendarDays size={15} aria-hidden="true" />
        <strong>{dateParts.day}</strong>
        <span>{dateParts.monthYear || dateParts.full}</span>
        <small>{isUpcoming ? 'Upcoming' : 'Past'}</small>
      </div>

      <div className="at-exam-card-info">
        <div className="at-exam-card-course">
          <BookOpen size={14} aria-hidden="true" />
          <strong>{displayName}</strong>
        </div>
        {courseName && courseName.toUpperCase() !== seat.courseCode.toUpperCase() && (
          <span className="at-exam-card-code">{seat.courseCode}</span>
        )}
        <div className="at-exam-card-tags">
          <span className="at-exam-type-pill">{seat.examType}</span>
          <span className="at-seating-slot">
            <Clock3 size={12} aria-hidden="true" />
            {seat.examSlot.toUpperCase()}
          </span>
        </div>
        <div className="at-exam-card-room-row">
          <span className="at-seating-room">
            <MapPin size={14} aria-hidden="true" />
            Room {seat.roomNo}
          </span>
        </div>
      </div>
    </article>
  );
});
