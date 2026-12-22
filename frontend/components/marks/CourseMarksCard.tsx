'use client';

import { memo } from 'react';
import { CheckCircle2, Clock3, ChevronDown, HelpCircle, RefreshCw } from 'lucide-react';
import { computeCourseMarksMetrics } from '../../lib/internal_marks_helpers';
import type {
  EvaluationComponent,
  InternalMarksCourse,
} from '../../lib/internal_marks_types';

function formatMarkNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, '');
}

function ComponentRow({
  component,
  courseId,
  marksHidden,
  detailLoading,
  onRetryComponent,
}: {
  component: EvaluationComponent;
  courseId: string;
  marksHidden: boolean;
  detailLoading: boolean;
  onRetryComponent?: (courseId: string, component: EvaluationComponent) => void;
}) {
  const hasObtained = component.obtainedMarks !== null;
  const hasMax = component.maximumMarks !== null && component.maximumMarks > 0;
  const pct =
    hasObtained && hasMax
      ? Math.min(100, Math.max(0, (component.obtainedMarks! / component.maximumMarks!) * 100))
      : null;

  const isPublished = component.publicationStatus === 'published' || hasObtained;
  const isExplicitUnpublished =
    !isPublished &&
    (component.publicationStatus === 'unpublished' || component.publicationStatus === 'pending');

  const toneClass = isPublished
    ? pct === null
      ? 'is-published'
      : pct >= 75
        ? 'is-good'
        : pct >= 50
          ? 'is-mid'
          : 'is-low'
    : isExplicitUnpublished
      ? 'is-unpublished'
      : 'is-unavailable';

  const statusText = isPublished
    ? component.rawStatus || 'Published'
    : isExplicitUnpublished
      ? component.publicationStatus === 'pending'
        ? 'Pending'
        : component.rawStatus || 'Not published'
      : 'Marks unavailable';

  return (
    <div className="at-marks-comp-row at-marks-comp-wrap">
      <div className="at-marks-comp-main">
        <div className="at-marks-comp-title-row">
          <strong>{component.componentName}</strong>
        </div>
        {component.assessmentName &&
          component.assessmentName.toLowerCase() !== component.componentName.toLowerCase() && (
            <small className="at-marks-comp-sub">{component.assessmentName}</small>
          )}
        {pct !== null && (
          <div className="at-marks-comp-bar" aria-hidden="true">
            <span
              className={'at-marks-comp-bar-fill ' + toneClass}
              style={{ width: marksHidden ? '0%' : `${pct}%` }}
            />
          </div>
        )}
      </div>

      <div className="at-marks-comp-score">
        {detailLoading && !hasObtained ? (
          <span className="at-marks-status-pill is-unavailable">
            <RefreshCw size={12} className="at-spin-icon" aria-hidden="true" />
            Loading marks…
          </span>
        ) : hasObtained ? (
          <>
            <strong className="at-marks-num">
              {marksHidden ? '••' : formatMarkNumber(component.obtainedMarks!)}
              {hasMax && (
                <span className="at-marks-max">
                  {' / '}
                  {marksHidden ? '••' : formatMarkNumber(component.maximumMarks!)}
                </span>
              )}
            </strong>
            <span className={'at-marks-status-pill ' + toneClass}>
              <CheckCircle2 size={12} aria-hidden="true" />
              {statusText}
            </span>
          </>
        ) : (
          <div className="at-marks-status-actions">
            <span className={'at-marks-status-pill ' + toneClass}>
              {isExplicitUnpublished ? (
                <Clock3 size={12} aria-hidden="true" />
              ) : (
                <HelpCircle size={12} aria-hidden="true" />
              )}
              {statusText}
            </span>
            {!isExplicitUnpublished &&
              onRetryComponent &&
              (component.hasDetailLink || component.detailStatus === 'unavailable') && (
                <button
                  type="button"
                  className="at-marks-retry-btn"
                  aria-label={`Retry ${component.componentName}`}
                  onClick={() => onRetryComponent(courseId, component)}>
                  <RefreshCw size={11} aria-hidden="true" />
                  Retry
                </button>
              )}
          </div>
        )}
      </div>
    </div>
  );
}

export const CourseMarksCard = memo(function CourseMarksCard({
  course,
  expanded,
  marksHidden,
  loadingDetailIds,
  onToggle,
  onRetryComponent,
}: {
  course: InternalMarksCourse;
  expanded: boolean;
  marksHidden: boolean;
  loadingDetailIds?: Record<string, boolean>;
  onToggle: (courseId: string) => void;
  onRetryComponent?: (courseId: string, component: EvaluationComponent) => void;
}) {
  const metrics = computeCourseMarksMetrics(course);
  const pctLabel =
    metrics.percentage !== null
      ? marksHidden
        ? '••••'
        : `${metrics.percentage.toFixed(1)}%`
      : null;

  const progressTone =
    metrics.percentage === null
      ? 'neutral'
      : metrics.percentage >= 75
        ? 'success'
        : metrics.percentage >= 50
          ? 'warning'
          : 'danger';

  const headerStatusText =
    metrics.publishedCount > 0
      ? `${metrics.publishedCount}/${metrics.totalComponents} available`
      : metrics.totalComponents === 0
        ? 'No components'
        : metrics.unpublishedCount > 0 && (metrics.unavailableCount ?? 0) === 0
          ? `${metrics.totalComponents} component${metrics.totalComponents === 1 ? '' : 's'} · Not published`
          : `${metrics.totalComponents} component${metrics.totalComponents === 1 ? '' : 's'} · Marks unavailable`;

  return (
    <article className={'at-panel at-marks-course-card ' + (expanded ? 'is-expanded' : '')}>
      <button
        type="button"
        className="at-marks-course-head"
        aria-expanded={expanded}
        onClick={() => onToggle(course.id)}>
        <div className="at-marks-course-title">
          <div className="at-marks-course-badges">
            <span className="at-course-code-pill">{course.courseCode}</span>
            {course.academicYear && (
              <span className="at-term-chip">{course.academicYear}</span>
            )}
            {course.semester && <span className="at-term-chip">{course.semester}</span>}
          </div>
          <h3>{course.courseName}</h3>
        </div>

        <div className="at-marks-course-right">
          <div className="at-marks-course-metrics">
            {pctLabel !== null ? (
              <strong className={'at-marks-pct at-text-' + progressTone}>
                {pctLabel}
              </strong>
            ) : (
              <span className="at-marks-status-summary">{headerStatusText}</span>
            )}
            <small>
              {metrics.obtainedTotal !== null && metrics.maximumTotal !== null
                ? marksHidden
                  ? '•• / ••'
                  : `${formatMarkNumber(metrics.obtainedTotal)} / ${formatMarkNumber(metrics.maximumTotal)} total`
                : `${metrics.publishedCount}/${metrics.totalComponents} available`}
            </small>
          </div>
          <span className={'at-subj-chevron ' + (expanded ? 'is-open' : '')} aria-hidden="true">
            <ChevronDown size={17} />
          </span>
        </div>
      </button>

      {metrics.percentage !== null && (
        <div className="at-marks-course-progress" aria-hidden="true">
          <span
            className={'at-progress-fill at-fill-' + progressTone}
            style={{ width: marksHidden ? '0%' : `${Math.min(100, metrics.percentage)}%` }}
          />
        </div>
      )}

      {expanded && (
        <div className="at-marks-course-body">
          {course.evaluationComponents.length === 0 ? (
            <p className="at-marks-empty-comp">
              No evaluation components have been listed for this course yet.
            </p>
          ) : (
            <div className="at-marks-comp-list">
              {course.evaluationComponents.map((comp) => (
                <ComponentRow
                  key={comp.id}
                  courseId={course.id}
                  component={comp}
                  marksHidden={marksHidden}
                  detailLoading={Boolean(loadingDetailIds?.[comp.id])}
                  onRetryComponent={onRetryComponent}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  );
});
