'use client';

import { memo, useState } from 'react';
import { ChevronDown, ChevronRight, ShieldAlert, ShieldCheck } from 'lucide-react';
import { fmt, PARTS, projection, totals, WEIGHTS, type Course, type Part } from '../lib/calculator';

const PART_NAMES: Record<Part, string> = {
  L: 'Lecture',
  T: 'Tutorial',
  P: 'Practical',
  S: 'Skill',
};

export function attendanceTone(percent: number | null, target: number) {
  if (percent === null) return 'neutral';
  if (percent >= target) return 'success';
  if (percent >= target - 10) return 'warning';
  return 'danger';
}

export const SubjectProgressCard = memo(function SubjectProgressCard({
  course,
  target = 75,
  expandable = false,
  plannerPart = 'L',
  defaultExpanded = false,
  onInspectComponent,
}: {
  course: Course;
  target?: number;
  expandable?: boolean;
  plannerPart?: Part;
  defaultExpanded?: boolean;
  onInspectComponent?: (
    course: Course,
    part: Part,
    section?: string,
    registerToken?: string,
  ) => void;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const summary = totals(course);
  const tone = attendanceTone(summary.percentage, target);
  const activeParts = PARTS.filter((part) => Boolean(course.components[part]));
  const availablePart = course.components[plannerPart] ? plannerPart : activeParts[0] || 'L';
  const plan = projection(summary.a, summary.t, target, availablePart);

  const statusText =
    summary.percentage === null
      ? 'No classes'
      : tone === 'success'
        ? 'Safe'
        : tone === 'warning'
          ? 'Borderline'
          : 'Below target';

  if (!expandable) {
    return (
      <article className="at-subj-row">
        <div className="at-subj-row-head">
          <div className="at-subj-row-title">
            <strong>{course.name}</strong>
            <span>
              {course.code} · {activeParts.join(' / ')}
            </span>
          </div>
          <div className="at-subj-row-score">
            <strong className={'at-text-' + tone}>{fmt(summary.percentage)}</strong>
            <small className={'at-pill at-pill--' + tone}>{statusText}</small>
          </div>
        </div>
        <span
          className="at-progress"
          role="progressbar"
          aria-label={`${course.name} attendance percentage`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(summary.percentage || 0)}>
          <span
            className={'at-progress-fill at-fill-' + tone}
            style={{ width: `${Math.min(100, Math.max(0, summary.percentage || 0))}%` }}
          />
        </span>
      </article>
    );
  }

  return (
    <article className={'at-subj-card ' + (expanded ? 'is-expanded' : '')}>
      <button
        type="button"
        className="at-subj-card-trigger"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}>
        <div className={'at-subj-avatar at-subj-avatar--' + tone}>
          {course.name.charAt(0).toUpperCase()}
        </div>
        <div className="at-subj-card-info">
          <div className="at-subj-card-title-row">
            <strong>{course.name}</strong>
            <span className={'at-pill at-pill--' + tone}>{statusText}</span>
          </div>
          <span className="at-subj-card-meta">
            {course.code} · {activeParts.join(' · ')}
          </span>
          <span
            className="at-progress"
            role="progressbar"
            aria-label="Attendance percentage"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(summary.percentage || 0)}>
            <span
              className={'at-progress-fill at-fill-' + tone}
              style={{ width: `${Math.min(100, Math.max(0, summary.percentage || 0))}%` }}
            />
          </span>
        </div>
        <div className="at-subj-card-right">
          <strong className={'at-text-' + tone}>{fmt(summary.percentage)}</strong>
          <ChevronDown
            size={17}
            className={'at-subj-chevron ' + (expanded ? 'is-open' : '')}
            aria-hidden="true"
          />
        </div>
      </button>

      {expanded && (
        <div className="at-subj-expand">
          <div className="at-component-grid">
            {activeParts.map((part) => {
              const c = course.components[part]!;
              const sections = course.registerDetails?.[part];
              if (onInspectComponent && sections && sections.length > 1) {
                return sections.map((sec, sIdx) => {
                  const sPct = sec.conducted > 0 ? (100 * sec.attended) / sec.conducted : null;
                  const sTone = attendanceTone(sPct, target);
                  return (
                    <button
                      key={`${part}-${sec.section || sIdx}`}
                      type="button"
                      className="at-comp-chip is-interactive"
                      onClick={() =>
                        onInspectComponent(course, part, sec.section || undefined, sec.registerToken)
                      }
                      aria-label={`View ${PART_NAMES[part]} (${sec.section}) detailed attendance register`}>
                      <span className={'at-part-mark at-part-mark--' + part}>{part}</span>
                      <div>
                        <strong>
                          {PART_NAMES[part]} ({Math.round(WEIGHTS[part] * 100)}%)
                          {sec.section ? ` · ${sec.section}` : ''}
                        </strong>
                        <small>
                          {sec.attended}/{sec.conducted} classes
                        </small>
                      </div>
                      <span className="at-comp-chip-right">
                        <strong className={'at-text-' + sTone}>{fmt(sPct)}</strong>
                        <ChevronRight size={15} className="at-comp-chev" aria-hidden="true" />
                      </span>
                    </button>
                  );
                });
              }

              const singleSec = sections?.[0];
              const pct = c.conducted > 0 ? (100 * c.attended) / c.conducted : null;
              const pTone = attendanceTone(pct, target);

              if (onInspectComponent) {
                return (
                  <button
                    key={part}
                    type="button"
                    className="at-comp-chip is-interactive"
                    onClick={() =>
                      onInspectComponent(
                        course,
                        part,
                        singleSec?.section || undefined,
                        singleSec?.registerToken,
                      )
                    }
                    aria-label={`View ${PART_NAMES[part]} detailed attendance register`}>
                    <span className={'at-part-mark at-part-mark--' + part}>{part}</span>
                    <div>
                      <strong>
                        {PART_NAMES[part]} ({Math.round(WEIGHTS[part] * 100)}%)
                        {singleSec?.section ? ` · ${singleSec.section}` : ''}
                      </strong>
                      <small>
                        {c.attended}/{c.conducted} classes
                      </small>
                    </div>
                    <span className="at-comp-chip-right">
                      <strong className={'at-text-' + pTone}>{fmt(pct)}</strong>
                      <ChevronRight size={15} className="at-comp-chev" aria-hidden="true" />
                    </span>
                  </button>
                );
              }

              return (
                <div key={part} className="at-comp-chip">
                  <span className={'at-part-mark at-part-mark--' + part}>{part}</span>
                  <div>
                    <strong>
                      {PART_NAMES[part]} ({Math.round(WEIGHTS[part] * 100)}%)
                    </strong>
                    <small>
                      {c.attended}/{c.conducted} classes
                    </small>
                  </div>
                  <strong className={'at-text-' + pTone}>{fmt(pct)}</strong>
                </div>
              );
            })}
          </div>
          <div className="at-subj-plan-note">
            {tone === 'success' ? (
              <>
                <ShieldCheck size={15} aria-hidden="true" />
                <span>
                  Can safely miss <strong>{plan.canMiss}</strong> {PART_NAMES[availablePart]} class
                  {plan.canMiss === 1 ? '' : 'es'} while staying at {target}%.
                </span>
              </>
            ) : (
              <>
                <ShieldAlert size={15} aria-hidden="true" />
                <span>
                  Attend <strong>{plan.mustAttend ?? 0}</strong> upcoming{' '}
                  {PART_NAMES[availablePart]} class{plan.mustAttend === 1 ? '' : 'es'} to reach{' '}
                  {target}%.
                </span>
              </>
            )}
          </div>
        </div>
      )}
    </article>
  );
});
