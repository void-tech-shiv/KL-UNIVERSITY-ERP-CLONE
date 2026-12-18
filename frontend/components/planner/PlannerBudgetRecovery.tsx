'use client';

import { memo } from 'react';
import { Calculator, Info } from 'lucide-react';
import {
  LTPS_PARTS,
  type ComponentBudgetScenario,
  type MultiDaySimulationResult,
  type SubjectSimulationRow,
} from '../../lib/bunk_planner';
import { fmt } from '../../lib/calculator';

function BudgetGrid({
  budgets,
  title,
  subtitle,
  onlyEnrolled = false,
}: {
  budgets: Record<'L' | 'T' | 'P' | 'S', ComponentBudgetScenario>;
  title: string;
  subtitle: string;
  onlyEnrolled?: boolean;
}) {
  return (
    <div className="at-planner-budget-block">
      <div className="at-planner-budget-head">
        <h3>{title}</h3>
        <p>{subtitle}</p>
      </div>
      <div className="at-planner-budget-grid">
        {LTPS_PARTS.map((part) => {
          const item = budgets[part];
          if (!item) return null;
          if (onlyEnrolled && !item.enrolled) return null;
          return (
            <div
              key={part}
              className={'at-planner-budget-tile ' + (item.canMiss === 0 && (item.mustAttend ?? 0) > 0 ? 'is-recover' : '')}>
              <div className="at-planner-budget-tile-top">
                <span className={'at-ltps-pill at-ltps-pill--' + part.toLowerCase()}>
                  {item.part} · {item.name}
                </span>
                <small>{Math.round(item.weight * 100)}% wt</small>
              </div>
              {item.mustAttend !== null && item.mustAttend > 0 ? (
                <div className="at-planner-budget-val is-recover">
                  <strong>Attend {item.mustAttend}</strong>
                  <span>units needed to recover</span>
                </div>
              ) : (
                <div className="at-planner-budget-val is-safe">
                  <strong>Can miss {item.canMiss}</strong>
                  <span>{item.mustAttend === 0 ? 'additional units safely' : 'data unavailable'}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export const PlannerBudgetRecovery = memo(function PlannerBudgetRecovery({
  summary,
  subjects,
  selectedSubjectCode,
  onSelectSubject,
  target,
}: {
  summary: MultiDaySimulationResult['summary'];
  subjects: readonly SubjectSimulationRow[];
  selectedSubjectCode: string;
  onSelectSubject: (code: string) => void;
  target: number;
}) {
  const activeSubject =
    subjects.find((s) => s.courseCode === selectedSubjectCode) || subjects[0] || null;

  return (
    <section className="at-panel at-planner-budget-panel">
      <div className="at-panel-head">
        <div>
          <h2>Bunk Budget &amp; Recovery Planner</h2>
          <p>
            Predicted safety margin and recovery units needed to reach or hold{' '}
            <strong>{target}%</strong> using actual LTPS weights.
          </p>
        </div>
        <Calculator size={19} />
      </div>

      <div className="at-planner-disclaimer">
        <Info size={16} aria-hidden="true" />
        <span>
          <strong>Alternative scenarios (not additive):</strong> Each LTPS component budget shows how
          many sessions of <em>only that component</em> can be skipped (or must be attended) while
          keeping other components unchanged. These calculations do not represent official university
          permission to miss classes.
        </span>
      </div>

      <BudgetGrid
        budgets={summary.overallBudgets}
        title="Overall Semester Budget (Post-Simulation)"
        subtitle={`Predicted overall weighted attendance: ${fmt(summary.overallPredictedPct)} (${summary.overallPredictedA.toFixed(2)} / ${summary.overallPredictedT.toFixed(2)} units)`}
      />

      {activeSubject && (
        <div className="at-planner-subject-budget-wrap">
          <div className="at-planner-subject-picker">
            <label>
              <span>Inspect subject budget</span>
              <select
                value={activeSubject.courseCode}
                onChange={(e) => onSelectSubject(e.target.value)}>
                {subjects.map((s) => (
                  <option key={s.courseCode} value={s.courseCode}>
                    {s.courseCode} — {s.courseName} ({fmt(s.predictedPercentage)})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <BudgetGrid
            budgets={activeSubject.budgets}
            title={`${activeSubject.courseName} (${activeSubject.courseCode})`}
            subtitle={`Predicted: ${fmt(activeSubject.predictedPercentage)} (${activeSubject.predictedAttendedWeighted.toFixed(2)} / ${activeSubject.predictedConductedWeighted.toFixed(2)} weighted units)`}
            onlyEnrolled
          />
        </div>
      )}
    </section>
  );
});
