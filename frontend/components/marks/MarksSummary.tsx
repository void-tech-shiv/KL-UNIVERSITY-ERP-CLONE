'use client';

import { memo } from 'react';
import { BookOpen, CheckCircle2, ClipboardList, Percent } from 'lucide-react';
import type { InternalMarksSummary } from '../../lib/internal_marks_types';
import { StatCard } from '../StatCard';

export const MarksSummary = memo(function MarksSummary({
  summary,
  marksHidden,
}: {
  summary: InternalMarksSummary;
  marksHidden: boolean;
}) {
  const mask = '••••';
  const hasOverallPct = summary.overallPercentage !== null;

  const overallValue = marksHidden
    ? mask
    : hasOverallPct
      ? `${summary.overallPercentage!.toFixed(1)}%`
      : '—';

  const overallMeta = marksHidden
    ? 'Marks visibility hidden'
    : hasOverallPct && summary.obtainedTotal !== null && summary.maximumTotal !== null
      ? `${summary.obtainedTotal} / ${summary.maximumTotal} across ${summary.calculableSubjectsCount} subject${summary.calculableSubjectsCount === 1 ? '' : 's'}`
      : summary.scoredComponentsCount > 0 && summary.hasMissingMaxMarks
        ? 'Some assessments omit maximum marks'
        : 'Calculated when marks & max totals publish';

  return (
    <div className="at-marks-summary-grid">
      <StatCard
        tone="sky"
        icon={<BookOpen size={20} />}
        value={summary.totalSubjects}
        label="Total Subjects"
        meta="Matched in selected report"
      />
      <StatCard
        tone="lavender"
        icon={<ClipboardList size={20} />}
        value={summary.totalComponents}
        label="Evaluation Components"
        meta="Dynamic assessment categories"
      />
      <StatCard
        tone="mint"
        icon={<CheckCircle2 size={20} />}
        value={summary.publishedAssessments}
        label="Published Assessments"
        meta={
          summary.unpublishedAssessments > 0 && (summary.unavailableAssessments ?? 0) > 0
            ? `${summary.unpublishedAssessments} not published · ${summary.unavailableAssessments} unavailable`
            : summary.unpublishedAssessments > 0
              ? `${summary.unpublishedAssessments} not published`
              : (summary.unavailableAssessments ?? 0) > 0
                ? `${summary.unavailableAssessments} marks unavailable`
                : summary.totalComponents > 0
                  ? 'All assessments have marks'
                  : 'No assessments listed'
        }
      />
      <StatCard
        tone="peach"
        icon={<Percent size={20} />}
        value={overallValue}
        label="Overall Percentage"
        meta={overallMeta}
      />
    </div>
  );
});
