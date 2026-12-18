'use client';

import { memo } from 'react';
import { BookOpen } from 'lucide-react';
import type { AttendanceRiskStatus, SubjectSimulationRow } from '../../lib/bunk_planner';
import { fmt } from '../../lib/calculator';

function riskClass(status: AttendanceRiskStatus): string {
  if (status === 'WITHIN TARGET') return 'at-planner-risk at-planner-risk--safe';
  if (status === 'RISKY') return 'at-planner-risk at-planner-risk--risky';
  if (status === 'BELOW TARGET') return 'at-planner-risk at-planner-risk--danger';
  return 'at-planner-risk at-planner-risk--unknown';
}

function formatChange(delta: number | null): string {
  if (delta === null || !Number.isFinite(delta)) return '—';
  const sign = delta > 0.004 ? '+' : '';
  return `${sign}${delta.toFixed(2)} pp`;
}

export const PlannerComparisonTable = memo(function PlannerComparisonTable({
  subjects,
  selectedSubjectCode,
  onSelectSubject,
}: {
  subjects: readonly SubjectSimulationRow[];
  selectedSubjectCode: string;
  onSelectSubject: (code: string) => void;
}) {
  if (!subjects.length) return null;

  return (
    <section className="at-panel at-planner-table-panel">
      <div className="at-panel-head">
        <div>
          <h2>Subject-wise Cumulative Comparison</h2>
          <p>
            Accumulated weighted LTPS attendance across the full selected date range. Tap any
            course to view its component bunk budget.
          </p>
        </div>
      </div>

      <div className="at-planner-table-wrap">
        <table className="at-planner-table">
          <thead>
            <tr>
              <th>Course</th>
              <th>Current Attendance</th>
              <th>Predicted Attendance</th>
              <th>Percentage-Point Change</th>
              <th>Target Attendance</th>
              <th>Risk Status</th>
            </tr>
          </thead>
          <tbody>
            {subjects.map((sub) => {
              const isSelected = selectedSubjectCode === sub.courseCode;
              const currW = sub.currentPercentage !== null ? Math.min(100, Math.max(0, sub.currentPercentage)) : 0;
              const predW = sub.predictedPercentage !== null ? Math.min(100, Math.max(0, sub.predictedPercentage)) : 0;
              const barTone =
                sub.riskStatus === 'BELOW TARGET'
                  ? 'is-danger'
                  : sub.riskStatus === 'RISKY'
                    ? 'is-risky'
                    : 'is-safe';

              return (
                <tr
                  key={sub.courseCode}
                  className={isSelected ? 'is-selected' : ''}
                  onClick={() => onSelectSubject(sub.courseCode)}>
                  <td>
                    <div className="at-planner-tbl-course">
                      <BookOpen size={15} aria-hidden="true" />
                      <div>
                        <strong>{sub.courseName}</strong>
                        <small>{sub.courseCode}</small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="at-planner-tbl-bar">
                      <span>{fmt(sub.currentPercentage)}</span>
                      <div className="at-planner-mini-track" aria-hidden="true">
                        <div className="at-planner-mini-fill is-current" style={{ width: `${currW}%` }} />
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="at-planner-tbl-bar">
                      <strong>{fmt(sub.predictedPercentage)}</strong>
                      <div className="at-planner-mini-track" aria-hidden="true">
                        <div className={`at-planner-mini-fill ${barTone}`} style={{ width: `${predW}%` }} />
                      </div>
                    </div>
                  </td>
                  <td>
                    <span
                      className={
                        'at-planner-pp-badge ' +
                        (sub.percentagePointChange !== null && sub.percentagePointChange < -0.005
                          ? 'is-neg'
                          : sub.percentagePointChange !== null && sub.percentagePointChange > 0.005
                            ? 'is-pos'
                            : '')
                      }>
                      {formatChange(sub.percentagePointChange)}
                    </span>
                  </td>
                  <td>{sub.target}%</td>
                  <td>
                    <span className={riskClass(sub.riskStatus)}>{sub.riskStatus}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="at-planner-mobile-cards">
        {subjects.map((sub) => (
          <article
            key={sub.courseCode + '-mob'}
            className={
              'at-planner-mobile-subcard ' + (selectedSubjectCode === sub.courseCode ? 'is-selected' : '')
            }
            onClick={() => onSelectSubject(sub.courseCode)}>
            <div className="at-planner-mobile-subhead">
              <div>
                <strong>{sub.courseName}</strong>
                <small>{sub.courseCode}</small>
              </div>
              <span className={riskClass(sub.riskStatus)}>{sub.riskStatus}</span>
            </div>
            <div className="at-planner-mobile-substats">
              <div>
                <span>Current</span>
                <strong>{fmt(sub.currentPercentage)}</strong>
              </div>
              <div>
                <span>Predicted</span>
                <strong>{fmt(sub.predictedPercentage)}</strong>
              </div>
              <div>
                <span>Change</span>
                <strong>{formatChange(sub.percentagePointChange)}</strong>
              </div>
              <div>
                <span>Target</span>
                <strong>{sub.target}%</strong>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
});
