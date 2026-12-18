'use client';

import { memo } from 'react';
import {
  AlertTriangle,
  CalendarCheck2,
  CalendarDays,
  CalendarX2,
  HelpCircle,
} from 'lucide-react';
import type { MultiDaySimulationResult } from '../../lib/bunk_planner';
import { fmt } from '../../lib/calculator';
import { StatCard } from '../StatCard';

function riskPillClass(status: MultiDaySimulationResult['summary']['overallRiskStatus']) {
  if (status === 'WITHIN TARGET') return 'at-planner-risk at-planner-risk--safe';
  if (status === 'RISKY') return 'at-planner-risk at-planner-risk--risky';
  if (status === 'BELOW TARGET') return 'at-planner-risk at-planner-risk--danger';
  return 'at-planner-risk at-planner-risk--unknown';
}

function formatDeltaPp(delta: number | null): string {
  if (delta === null || !Number.isFinite(delta)) return '—';
  const sign = delta > 0.004 ? '+' : '';
  return `${sign}${delta.toFixed(2)} pp`;
}

export const PlannerSummary = memo(function PlannerSummary({
  summary,
  target,
}: {
  summary: MultiDaySimulationResult['summary'];
  target: number;
}) {
  const currentPct = summary.overallCurrentPct;
  const predictedPct = summary.overallPredictedPct;
  const barWidthCurr = currentPct !== null ? Math.min(100, Math.max(0, currentPct)) : 0;
  const barWidthPred = predictedPct !== null ? Math.min(100, Math.max(0, predictedPct)) : 0;

  return (
    <>
      <div className="at-planner-stats">
        <StatCard
          tone="sky"
          icon={<CalendarDays size={20} />}
          value={summary.plannedClasses}
          label="Planned Classes"
          meta="Scheduled sessions in selected range"
        />
        <StatCard
          tone="mint"
          icon={<CalendarCheck2 size={20} />}
          value={summary.classesAttending}
          label="Classes Attending"
          meta="Simulated as attended"
        />
        <StatCard
          tone="peach"
          icon={<CalendarX2 size={20} />}
          value={summary.classesBunking}
          label="Classes Bunking"
          alertBorder={summary.classesBunking > 0 && summary.subjectsBelowTarget > 0}
          meta="Simulated as skipped"
        />
        <StatCard
          tone="peach"
          icon={<AlertTriangle size={20} />}
          value={summary.subjectsBelowTarget}
          label="Subjects Below Target"
          alertBorder={summary.subjectsBelowTarget > 0}
          meta={
            summary.subjectsRisky > 0
              ? `${summary.subjectsRisky} risky · Target ${target}%`
              : `Target ${target}% (unrounded)`
          }
        />
        <StatCard
          tone="lavender"
          icon={<HelpCircle size={20} />}
          value={summary.unplannedClasses}
          label="Unplanned Classes"
          meta="Not counted as attended"
        />
      </div>

      <section className="at-panel at-planner-overall-card" aria-label="Overall weighted projection">
        <div className="at-planner-overall-head">
          <div>
            <h2>Overall Weighted Projection</h2>
            <p>
              Weighted LTPS formula ({fmt(currentPct)} current → {fmt(predictedPct)} predicted ·{' '}
              <strong>{formatDeltaPp(summary.overallDeltaPp)}</strong>)
            </p>
          </div>
          <span className={riskPillClass(summary.overallRiskStatus)}>
            {summary.overallRiskStatus}
          </span>
        </div>

        <div className="at-planner-compare-bars">
          <div className="at-planner-bar-row">
            <span>Current</span>
            <div className="at-planner-track" aria-hidden="true">
              <div
                className="at-planner-fill is-current"
                style={{ width: `${barWidthCurr.toFixed(1)}%` }}
              />
              <span
                className="at-planner-target-line"
                style={{ left: `${Math.min(100, Math.max(0, target))}%` }}
                title={`Target ${target}%`}
              />
            </div>
            <strong>{fmt(currentPct)}</strong>
          </div>
          <div className="at-planner-bar-row">
            <span>Predicted</span>
            <div className="at-planner-track" aria-hidden="true">
              <div
                className={
                  'at-planner-fill ' +
                  (summary.overallRiskStatus === 'BELOW TARGET'
                    ? 'is-danger'
                    : summary.overallRiskStatus === 'RISKY'
                      ? 'is-risky'
                      : 'is-safe')
                }
                style={{ width: `${barWidthPred.toFixed(1)}%` }}
              />
              <span
                className="at-planner-target-line"
                style={{ left: `${Math.min(100, Math.max(0, target))}%` }}
                title={`Target ${target}%`}
              />
            </div>
            <strong>{fmt(predictedPct)}</strong>
          </div>
        </div>
      </section>
    </>
  );
});
