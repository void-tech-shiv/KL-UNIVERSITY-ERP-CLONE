'use client';

import { memo } from 'react';
import {
  Ban,
  BookOpen,
  Calendar,
  CalendarCheck,
  CalendarX,
  CheckCircle2,
  Clock3,
  Info,
  MapPin,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import {
  LTPS_NAMES,
  LTPS_WEIGHTS,
  PLAN_ACTION,
  type DayImpactSnapshot,
  type PlanAction,
  type PlannedDayGroup,
  type SessionSimulationPreview,
} from '../../lib/bunk_planner';
import { fmt } from '../../lib/calculator';

function formatImpactPp(delta: number | null): string {
  if (delta === null || !Number.isFinite(delta)) return '—';
  const sign = delta > 0.004 ? '+' : '';
  return `${sign}${delta.toFixed(2)} pp`;
}

function actionClass(selected: PlanAction, targetAction: PlanAction): string {
  if (selected !== targetAction) return 'at-planner-act-btn';
  if (targetAction === PLAN_ACTION.ATTEND) return 'at-planner-act-btn is-attend';
  if (targetAction === PLAN_ACTION.BUNK) return 'at-planner-act-btn is-bunk';
  return 'at-planner-act-btn is-unplanned';
}

export const PlannerDailyCards = memo(function PlannerDailyCards({
  days,
  dayImpactsByDate,
  sessionResultsById,
  selections,
  onSetAction,
  onBulkDayAction,
  onToggleHoliday,
  onToggleRecorded,
  onSetSessionUnits,
}: {
  days: readonly PlannedDayGroup[];
  dayImpactsByDate: ReadonlyMap<string, DayImpactSnapshot>;
  sessionResultsById: Readonly<Record<string, SessionSimulationPreview>>;
  selections: Readonly<Record<string, PlanAction>>;
  onSetAction: (instanceId: string, action: PlanAction) => void;
  onBulkDayAction: (day: PlannedDayGroup, action: PlanAction) => void;
  onToggleHoliday: (dateIso: string) => void;
  onToggleRecorded: (instanceId: string) => void;
  onSetSessionUnits: (instanceId: string, units: number) => void;
}) {
  return (
    <div className="at-planner-days-stack">
      {days.map((day) => {
        const dayImpact = dayImpactsByDate.get(day.dateIso);
        const actionableSessions = day.sessions.filter((s) => s.actionable);

        return (
          <section key={day.dateIso} className="at-panel at-planner-day-card">
            <header className="at-planner-day-head">
              <div className="at-planner-day-title">
                <div className="at-planner-day-badges">
                  <Calendar size={16} aria-hidden="true" />
                  <h3>
                    {day.dateFormatted} · {day.weekdayFull}
                  </h3>
                  {day.isToday && <span className="at-exam-badge at-exam-badge--today">Today (IST)</span>}
                  {day.isHoliday && <span className="at-planner-tag is-holiday">Holiday</span>}
                  {day.outsideSemester && (
                    <span className="at-planner-tag is-warning">Outside Semester</span>
                  )}
                  {day.scheduleSource === 'recurring_weekly' && day.sessions.length > 0 && !day.isHoliday && (
                    <span
                      className="at-planner-tag"
                      title="Projected from your recurring weekly ERP timetable">
                      Weekly Timetable
                    </span>
                  )}
                  {day.scheduleSource === 'special' && (
                    <span className="at-planner-tag is-special">Special Schedule</span>
                  )}
                </div>
                {dayImpact && day.sessions.length > 0 && !day.isHoliday && !day.outsideSemester && (
                  <p className="at-planner-day-impact-line">
                    End-of-day cumulative overall:{' '}
                    <strong>{fmt(dayImpact.overallPredictedPct)}</strong>{' '}
                    <span
                      className={
                        dayImpact.overallDeltaPp !== null && dayImpact.overallDeltaPp < -0.005
                          ? 'at-planner-delta is-neg'
                          : 'at-planner-delta is-pos'
                      }>
                      ({formatImpactPp(dayImpact.overallDeltaPp)})
                    </span>
                  </p>
                )}
              </div>

              <div className="at-planner-day-actions">
                <button
                  type="button"
                  className={'at-planner-chip-btn ' + (day.isHoliday ? 'is-active' : '')}
                  aria-pressed={day.isHoliday}
                  onClick={() => onToggleHoliday(day.dateIso)}>
                  <Ban size={13} />
                  {day.isHoliday ? 'Holiday Marked' : 'Mark Holiday'}
                </button>
                {actionableSessions.length > 0 && (
                  <>
                    <button
                      type="button"
                      className="at-planner-chip-btn is-attend"
                      onClick={() => onBulkDayAction(day, PLAN_ACTION.ATTEND)}>
                      <CalendarCheck size={13} />
                      Attend All
                    </button>
                    <button
                      type="button"
                      className="at-planner-chip-btn is-bunk"
                      onClick={() => onBulkDayAction(day, PLAN_ACTION.BUNK)}>
                      <CalendarX size={13} />
                      Bunk Entire Day
                    </button>
                    <button
                      type="button"
                      className="at-planner-chip-btn"
                      onClick={() => onBulkDayAction(day, PLAN_ACTION.UNPLANNED)}>
                      <RotateCcw size={13} />
                      Reset Day
                    </button>
                  </>
                )}
              </div>
            </header>

            {day.outsideSemester ? (
              <div className="at-planner-day-empty">
                <Info size={16} /> Date falls outside verified semester boundaries. No classes simulated.
              </div>
            ) : day.isHoliday ? (
              <div className="at-planner-day-empty">
                <Ban size={16} /> Marked as holiday — scheduled sessions on {day.dateFormatted} are excluded from attendance calculations.
              </div>
            ) : day.sessions.length === 0 ? (
              <div className="at-planner-day-empty">
                <Calendar size={16} />{' '}
                {day.isWeekend
                  ? `No classes scheduled on ${day.weekdayFull} (weekend).`
                  : `No classes listed in your ERP timetable on ${day.weekdayFull}.`}
              </div>
            ) : (
              <div className="at-planner-session-list">
                {day.sessions.map((session) => {
                  const preview = sessionResultsById[session.instanceId];
                  const selected = selections[session.instanceId] || PLAN_ACTION.UNPLANNED;
                  const weight = session.component ? LTPS_WEIGHTS[session.component] : 0;
                  const compName = session.component ? LTPS_NAMES[session.component] : 'Unknown';

                  return (
                    <article
                      key={session.instanceId}
                      className={
                        'at-planner-session-card ' +
                        (!session.actionable
                          ? 'is-disabled'
                          : selected === PLAN_ACTION.ATTEND
                            ? 'is-attend'
                            : selected === PLAN_ACTION.BUNK
                              ? 'is-bunk'
                              : '')
                      }>
                      <div className="at-planner-session-top">
                        <div className="at-planner-session-meta">
                          <span className="at-seating-slot">
                            <Clock3 size={12} /> {session.timingLabel}
                          </span>
                          <span className="at-exam-type-pill">{session.periodLabel}</span>
                          {session.component && (
                            <span className={'at-ltps-pill at-ltps-pill--' + session.component.toLowerCase()}>
                              {session.component} · {compName} ({Math.round(weight * 100)}%)
                            </span>
                          )}
                          {session.room && (
                            <span className="at-planner-room-tag">
                              <MapPin size={12} /> {session.room}
                            </span>
                          )}
                          {session.section && (
                            <span className="at-planner-section-tag">{session.section}</span>
                          )}
                        </div>

                        <div className="at-planner-session-flags">
                          {session.isCancelled && (
                            <span className="at-planner-tag is-danger">Cancelled</span>
                          )}
                          {session.isRecorded && (
                            <span className="at-planner-tag is-recorded">Already Recorded</span>
                          )}
                          {!session.attendanceMatched && !session.isCancelled && (
                            <span className="at-planner-tag is-warning">
                              <ShieldAlert size={12} /> Unmatched ERP Code/Session
                            </span>
                          )}
                          {session.actionable && (
                            <label
                              className="at-planner-unit-control"
                              title="Attendance counting units for this session">
                              <span>Units</span>
                              <select
                                aria-label={`Units for ${session.courseCode || session.raw}`}
                                value={session.units}
                                onChange={(e) =>
                                  onSetSessionUnits(session.instanceId, Number(e.target.value))
                                }>
                                {[1, 2, 3, 4].map((u) => (
                                  <option key={u} value={u}>
                                    {u}u{u === session.periodCount && u > 1 ? ' (periods)' : ''}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                          {!session.isCancelled && session.attendanceMatched && (
                            <button
                              type="button"
                              className={'at-planner-chip-btn ' + (session.isRecorded ? 'is-active' : '')}
                              aria-pressed={session.isRecorded}
                              title="Prevent double-counting classes already recorded in ERP attendance"
                              onClick={() => onToggleRecorded(session.instanceId)}>
                              <CheckCircle2 size={12} />
                              {session.isRecorded ? 'Recorded' : 'Already recorded?'}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="at-planner-session-body">
                        <div className="at-planner-subject-col">
                          <div className="at-planner-subject-name">
                            <BookOpen size={15} aria-hidden="true" />
                            <strong>{session.courseName || session.courseCode || session.raw}</strong>
                          </div>
                          {session.courseCode && (
                            <small className="at-planner-code-line">
                              Code: {session.courseCode}
                              {session.periodCount > 1 && ` · ${session.periodCount} periods`}
                            </small>
                          )}
                        </div>

                        <div className="at-planner-metrics-row">
                          <div className="at-planner-metric">
                            <span>Current</span>
                            <strong>{fmt(preview?.currentSubjectPct ?? null)}</strong>
                          </div>
                          <div className="at-planner-metric is-attend">
                            <span>If Attended</span>
                            <strong>{fmt(preview?.ifAttendPct ?? null)}</strong>
                          </div>
                          <div className="at-planner-metric is-bunk">
                            <span>If Skipped</span>
                            <strong>{fmt(preview?.ifBunkPct ?? null)}</strong>
                          </div>
                          <div className="at-planner-metric">
                            <span>Bunk Impact</span>
                            <strong
                              className={
                                preview?.percentagePointImpact !== null &&
                                preview?.percentagePointImpact !== undefined &&
                                preview.percentagePointImpact < -0.005
                                  ? 'is-neg'
                                  : ''
                              }>
                              {formatImpactPp(preview?.percentagePointImpact ?? null)}
                            </strong>
                          </div>
                        </div>

                        <div
                          className="at-planner-actions-group"
                          role="group"
                          aria-label={`Simulation choice for ${session.courseCode || session.raw}`}>
                          <button
                            type="button"
                            disabled={!session.actionable}
                            aria-pressed={selected === PLAN_ACTION.ATTEND}
                            className={actionClass(selected, PLAN_ACTION.ATTEND)}
                            onClick={() => onSetAction(session.instanceId, PLAN_ACTION.ATTEND)}>
                            Attend
                          </button>
                          <button
                            type="button"
                            disabled={!session.actionable}
                            aria-pressed={selected === PLAN_ACTION.BUNK}
                            className={actionClass(selected, PLAN_ACTION.BUNK)}
                            onClick={() => onSetAction(session.instanceId, PLAN_ACTION.BUNK)}>
                            Bunk
                          </button>
                          <button
                            type="button"
                            disabled={!session.actionable}
                            aria-pressed={selected === PLAN_ACTION.UNPLANNED}
                            className={actionClass(selected, PLAN_ACTION.UNPLANNED)}
                            onClick={() => onSetAction(session.instanceId, PLAN_ACTION.UNPLANNED)}>
                            Unplanned
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {dayImpact && dayImpact.actionableCount > 0 && (
              <footer className="at-planner-day-footer">
                <span>
                  Day summary: {dayImpact.attendingCount} attending · {dayImpact.bunkingCount} bunking ·{' '}
                  {dayImpact.unplannedCount} unplanned
                </span>
                <div className="at-planner-day-subj-pills">
                  {dayImpact.subjects
                    .filter((s) =>
                      day.sessions.some((sess) => sess.courseCode === s.courseCode && sess.actionable),
                    )
                    .map((s) => (
                      <span key={s.courseCode} className="at-planner-mini-pill">
                        {s.courseCode}: <strong>{fmt(s.predictedPct)}</strong> (
                        {formatImpactPp(s.deltaFromBasePp)})
                      </span>
                    ))}
                </div>
              </footer>
            )}
          </section>
        );
      })}
    </div>
  );
});
