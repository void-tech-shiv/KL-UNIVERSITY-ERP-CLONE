'use client';

import { memo, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Download,
  Printer,
  RefreshCw,
  Search,
} from 'lucide-react';
import type { HandoutDetail } from '../../lib/handouts_helpers_core.mjs';
import { EmptyState } from '../EmptyState';
import { LoadingSkeleton } from '../LoadingSkeleton';

export type HandoutTabId =
  | 'overview'
  | 'syllabus'
  | 'outcomes'
  | 'plan'
  | 'evaluation'
  | 'faculty';

const HANDOUT_TABS: Array<{ id: HandoutTabId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'syllabus', label: 'Syllabus' },
  { id: 'outcomes', label: 'Outcomes' },
  { id: 'plan', label: 'Delivery Plan' },
  { id: 'evaluation', label: 'Evaluation' },
  { id: 'faculty', label: 'Faculty' },
];

export const HandoutDetailView = memo(function HandoutDetailView({
  courseCode,
  courseName,
  detail,
  loading,
  error,
  onBack,
  onRefresh,
}: {
  courseCode: string;
  courseName: string;
  detail: HandoutDetail | null;
  loading: boolean;
  error: string;
  onBack: () => void;
  onRefresh: () => void;
}) {
  const [activeTab, setActiveTab] = useState<HandoutTabId>('overview');
  const [sectionSearch, setSectionSearch] = useState('');
  const [planKind, setPlanKind] = useState('');
  const [expandedUnits, setExpandedUnits] = useState<Record<string, boolean>>({});
  const [allExpanded, setAllExpanded] = useState(true);
  const [copied, setCopied] = useState(false);

  const q = sectionSearch.trim().toLowerCase();
  const matches = (txt: string) => !q || txt.toLowerCase().includes(q);

  const availablePlans = detail?.deliveryPlans || [];
  const activePlan = useMemo(() => {
    if (!availablePlans.length) return null;
    return availablePlans.find((p) => p.kind === planKind) || availablePlans[0];
  }, [availablePlans, planKind]);

  const toggleAllUnits = () => {
    const next = !allExpanded;
    setAllExpanded(next);
    setExpandedUnits({});
  };

  const isUnitOpen = (key: string) =>
    expandedUnits[key] !== undefined ? expandedUnits[key] : allExpanded;

  const toggleUnit = (key: string) => {
    setExpandedUnits((prev) => ({
      ...prev,
      [key]: !(prev[key] !== undefined ? prev[key] : allExpanded),
    }));
  };

  const buildCopyText = (): string => {
    if (!detail) return '';
    if (activeTab === 'overview') {
      return detail.overviewRows.map((r) => `${r.label}: ${r.value}`).join('\n');
    }
    if (activeTab === 'syllabus') {
      return detail.syllabusRaw || detail.referenceRows.map((r) => `${r.label}: ${r.value}`).join('\n');
    }
    if (activeTab === 'outcomes') {
      return detail.outcomes
        .map((o) => `${o.co}${o.btl ? ` (BTL ${o.btl})` : ''}: ${o.outcome}${o.po ? ` [${o.po}]` : ''}`)
        .join('\n');
    }
    if (activeTab === 'plan' && activePlan) {
      return activePlan.rows.map((r) => r.join(' | ')).join('\n');
    }
    if (activeTab === 'evaluation') {
      return detail.evaluation
        .map((e) => `${e.type} - ${e.component}: ${e.weightage}% (${e.maxMarks} marks)`)
        .join('\n');
    }
    return detail.faculty
      .map((f) => `${f.name} | ${f.component} | ${f.sections} | ${f.consultationDays} ${f.consultationTimings} ${f.roomNo}`)
      .join('\n');
  };

  const handleCopy = async () => {
    const text = buildCopyText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* Clipboard API optional in restricted contexts */
    }
  };

  return (
    <div className="at-handout-detail-wrap at-handout-print-area">
      <div className="at-panel at-handout-detail-head">
        <div className="at-handout-detail-top">
          <button type="button" className="at-btn at-btn-outline at-btn-sm at-no-print" onClick={onBack}>
            <ArrowLeft size={15} /> Back to courses
          </button>

          <div className="at-handout-detail-actions at-no-print">
            {detail?.officialPdfPath && (
              <a
                className="at-btn at-btn-outline at-btn-sm"
                href={`https://newerp.kluniversity.in${detail.officialPdfPath}`}
                target="_blank"
                rel="noopener noreferrer">
                <Download size={14} /> Official PDF
              </a>
            )}
            <button
              type="button"
              className="at-btn at-btn-outline at-btn-sm"
              disabled={!detail}
              onClick={() => void handleCopy()}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Copied' : 'Copy section'}
            </button>
            <button
              type="button"
              className="at-btn at-btn-outline at-btn-sm"
              disabled={!detail}
              onClick={() => window.print()}>
              <Printer size={14} /> Print
            </button>
            <button
              type="button"
              className="at-btn at-btn-primary at-btn-sm"
              disabled={loading}
              onClick={onRefresh}>
              <RefreshCw size={14} className={loading ? 'at-spin-icon' : ''} />
              Refresh
            </button>
          </div>
        </div>

        <div className="at-handout-title-block">
          <div className="at-marks-course-badges">
            <span className="at-course-code-pill">{detail?.courseCode || courseCode}</span>
            {detail?.ltps && <span className="at-term-chip">LTPS: {detail.ltps}</span>}
            {detail?.credits && <span className="at-term-chip">Credits: {detail.credits}</span>}
          </div>
          <h2>{detail?.courseName || courseName}</h2>
          {detail?.department && <p className="at-handout-dept">{detail.department}</p>}
        </div>

        {detail && (
          <div className="at-handout-tools-row at-no-print">
            <div className="at-handout-tabs" role="tablist" aria-label="Course Handout Sections">
              {HANDOUT_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === t.id}
                  className={'at-reg-filter-pill ' + (activeTab === t.id ? 'is-active' : '')}
                  onClick={() => setActiveTab(t.id)}>
                  {t.label}
                </button>
              ))}
            </div>

            <div className="at-handout-inline-tools">
              <div className="at-search-box at-handout-search">
                <Search size={14} aria-hidden="true" />
                <input
                  type="search"
                  value={sectionSearch}
                  placeholder="Search within handout..."
                  aria-label="Search within handout"
                  onChange={(e) => setSectionSearch(e.target.value)}
                />
              </div>

              {(activeTab === 'syllabus' || activeTab === 'plan') && (
                <button
                  type="button"
                  className="at-btn at-btn-outline at-btn-sm"
                  onClick={toggleAllUnits}>
                  {allExpanded ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />}
                  {allExpanded ? 'Collapse all' : 'Expand all'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {loading && !detail && (
        <LoadingSkeleton variant="cards" rows={3} label="Loading course handout" />
      )}

      {error && !detail && (
        <EmptyState
          icon={<RefreshCw size={22} />}
          title="Unable to load course handout"
          description={error}
          action={
            <button type="button" className="at-btn at-btn-primary at-btn-sm" onClick={onRefresh}>
              <RefreshCw size={14} /> Retry
            </button>
          }
        />
      )}

      {detail && (
        <div className="at-panel at-handout-body">
          {activeTab === 'overview' && (
            <div className="at-handout-kv-list">
              {detail.overviewRows
                .filter((r) => matches(`${r.label} ${r.value}`))
                .map((row) => (
                  <div key={row.label} className="at-handout-kv-row">
                    <span>{row.label}</span>
                    <strong>{row.value}</strong>
                  </div>
                ))}
            </div>
          )}

          {activeTab === 'syllabus' && (
            <div className="at-handout-syllabus">
              {detail.syllabusBlocks.map((block, bIdx) => {
                const blockKey = `syl-${bIdx}`;
                const blockText = [
                  block.title,
                  block.text,
                  ...block.items,
                  ...block.units.flatMap((u) => [u.title, u.text, ...u.items]),
                ].join(' ');
                if (!matches(blockText)) return null;
                const open = isUnitOpen(blockKey);
                return (
                  <section key={blockKey} className="at-handout-unit-card">
                    <button
                      type="button"
                      className="at-handout-unit-head"
                      aria-expanded={open}
                      onClick={() => toggleUnit(blockKey)}>
                      <strong>{block.title}</strong>
                      <span>{open ? 'Hide' : 'Show'}</span>
                    </button>
                    {open && (
                      <div className="at-handout-unit-body">
                        {block.items.length > 0 && (
                          <ul>
                            {block.items.map((item, i) => (
                              <li key={i}>{item}</li>
                            ))}
                          </ul>
                        )}
                        {block.text && <p>{block.text}</p>}
                        {block.units.map((u, ui) => (
                          <div key={ui} className="at-handout-subunit">
                            {u.title && <h4>{u.title}</h4>}
                            {u.items.length > 0 ? (
                              <ul>
                                {u.items.map((it, ii) => (
                                  <li key={ii}>{it}</li>
                                ))}
                              </ul>
                            ) : (
                              u.text && <p>{u.text}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                );
              })}

              {detail.referenceRows
                .filter((r) => matches(`${r.label} ${r.value}`))
                .map((row) => (
                  <div key={row.label} className="at-handout-ref-block">
                    <h4>{row.label}</h4>
                    <p>{row.value}</p>
                  </div>
                ))}
            </div>
          )}

          {activeTab === 'outcomes' && (
            <div className="at-handout-outcomes">
              {detail.outcomes
                .filter((o) => matches(`${o.co} ${o.outcome} ${o.po} ${o.btl}`))
                .map((o) => (
                  <div key={o.co} className="at-handout-co-card">
                    <div className="at-handout-co-head">
                      <strong>{o.co}</strong>
                      {o.btl && <span className="at-term-chip">BTL {o.btl}</span>}
                    </div>
                    <p>{o.outcome}</p>
                    {o.po && (
                      <div className="at-handout-po-tags">
                        {o.po.split(',').map((tag) => (
                          <span key={tag.trim()} className="at-course-code-pill">
                            {tag.trim()}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}

              {detail.programOutcomes.length > 0 && (
                <div className="at-handout-ref-block">
                  <h4>Program Outcomes (POs / PSOs)</h4>
                  <div className="at-handout-kv-list">
                    {detail.programOutcomes
                      .filter((p) => matches(`${p.po} ${p.description}`))
                      .map((p) => (
                        <div key={p.po} className="at-handout-kv-row">
                          <span>{p.po}</span>
                          <strong>{p.description}</strong>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'plan' && (
            <div className="at-handout-plan">
              {availablePlans.length > 1 && (
                <div className="at-handout-plan-pills" role="group" aria-label="Delivery Plan Component">
                  {availablePlans.map((p) => (
                    <button
                      key={p.kind}
                      type="button"
                      className={
                        'at-reg-filter-pill ' + (activePlan?.kind === p.kind ? 'is-active' : '')
                      }
                      onClick={() => setPlanKind(p.kind)}>
                      {p.kind}
                    </button>
                  ))}
                </div>
              )}

              {!activePlan ? (
                <p>No delivery plan data available for this course.</p>
              ) : !activePlan.available ? (
                <p className="at-handout-empty-note">
                  {activePlan.emptyMessage || 'No delivery plan exists for this component.'}
                </p>
              ) : (
                <>
                  <div className="at-pay-table-wrap">
                    <table className="at-pay-table">
                      <thead>
                        <tr>
                          {activePlan.columns.map((col, idx) => (
                            <th key={idx}>{col}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {activePlan.rows
                          .filter((r) => matches(r.join(' ')))
                          .map((r, rIdx) => (
                            <tr key={rIdx}>
                              {r.map((cell, cIdx) => (
                                <td key={cIdx}>{cell || '—'}</td>
                              ))}
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>

                  {activePlan.sessionDetails.map((sd, sIdx) => {
                    const sdKey = `plan-${activePlan.kind}-${sIdx}`;
                    const sdText = `${sd.sessionOutcome} ${sd.rows.map((r) => r.topic).join(' ')}`;
                    if (!matches(sdText)) return null;
                    const open = isUnitOpen(sdKey);
                    return (
                      <section key={sdKey} className="at-handout-unit-card">
                        <button
                          type="button"
                          className="at-handout-unit-head"
                          aria-expanded={open}
                          onClick={() => toggleUnit(sdKey)}>
                          <strong>{sd.sessionOutcome || `Session Plan #${sIdx + 1}`}</strong>
                          <span>{open ? 'Hide' : 'Show'}</span>
                        </button>
                        {open && (
                          <div className="at-handout-unit-body">
                            {sd.rows.map((sr, ri) => (
                              <div key={ri} className="at-handout-session-row">
                                <strong>{sr.topic || 'Topic'}</strong>
                                <small>
                                  {[
                                    sr.timeMin && `${sr.timeMin} min`,
                                    sr.btl && `BTL ${sr.btl}`,
                                    sr.teachingMethod,
                                    sr.activeLearningMethod,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </small>
                              </div>
                            ))}
                          </div>
                        )}
                      </section>
                    );
                  })}
                </>
              )}
            </div>
          )}

          {activeTab === 'evaluation' && (
            <div className="at-handout-evaluation">
              {detail.evaluation.length === 0 ? (
                <p>No evaluation plan table returned by ERP.</p>
              ) : (
                <div className="at-handout-kv-list">
                  {detail.evaluation
                    .filter((e) => matches(`${e.type} ${e.component} ${e.coMapping}`))
                    .map((e, i) => (
                      <div key={i} className="at-handout-kv-row">
                        <span>
                          <strong>{e.component}</strong>
                          <small className="at-handout-sub">
                            {[e.type, e.date, e.duration && `${e.duration} min`, e.coMapping]
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                        </span>
                        <strong>
                          {[
                            e.weightage && `${e.weightage}%`,
                            e.maxMarks && `${e.maxMarks} marks`,
                          ]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </strong>
                      </div>
                    ))}
                </div>
              )}

              {detail.policies
                .filter((p) => matches(`${p.title} ${p.text}`))
                .map((p) => (
                  <div key={p.title} className="at-handout-ref-block">
                    <h4>{p.title}</h4>
                    <p>{p.text}</p>
                  </div>
                ))}
            </div>
          )}

          {activeTab === 'faculty' && (
            <div className="at-handout-kv-list">
              {detail.faculty.length === 0 ? (
                <p>No faculty consultation details returned by ERP.</p>
              ) : (
                detail.faculty
                  .filter((f) =>
                    matches(`${f.name} ${f.component} ${f.sections} ${f.roomNo} ${f.consultationDays}`),
                  )
                  .map((f, i) => (
                    <div key={`${f.name}-${i}`} className="at-handout-kv-row">
                      <span>
                        <strong>{f.name}</strong>
                        <small className="at-handout-sub">
                          {[
                            f.component && `Component: ${f.component}`,
                            f.consultationDays,
                            f.consultationTimings,
                            f.roomNo && `Room ${f.roomNo}`,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </small>
                      </span>
                      <strong>{f.sections || '—'}</strong>
                    </div>
                  ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});
