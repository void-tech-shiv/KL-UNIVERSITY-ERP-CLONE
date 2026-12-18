'use client';

import { memo } from 'react';
import { BookOpen, CalendarDays, Clock3, MapPin } from 'lucide-react';
import {
  classifyExamDateOnly,
  formatAcademicDateShortParts,
  type DateEvaluatedExamItem,
} from '../lib/schedule_engine';

export type ExamSeatItem = {
  refId: string;
  examDate: string;
  examType: string;
  examSlot: string;
  courseCode: string;
  roomNo: string;
};

export function formatExamDateParts(date: string) {
  return formatAcademicDateShortParts(date);
}

export const ExamCard = memo(function ExamCard({
  seat,
  courseName,
  evaluated,
}: {
  seat: ExamSeatItem;
  courseName?: string;
  evaluated?: DateEvaluatedExamItem<ExamSeatItem>;
}) {
  const info = evaluated || classifyExamDateOnly(seat);
  const dateParts = formatAcademicDateShortParts(seat.examDate);
  const displayName = courseName || seat.courseCode;

  return (
    <article className={'at-exam-card is-' + info.tone}>
      <div className="at-exam-card-date">
        <CalendarDays size={15} aria-hidden="true" />
        <strong>{dateParts.day}</strong>
        <span>{dateParts.monthYear || dateParts.full}</span>
        <small className={'at-exam-badge at-exam-badge--' + info.tone}>{info.label}</small>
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
