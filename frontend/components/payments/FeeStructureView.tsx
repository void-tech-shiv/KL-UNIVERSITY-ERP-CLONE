'use client';

import { memo, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Bus,
  CheckCircle2,
  ChevronDown,
  FileUp,
  GraduationCap,
  Layers,
  Percent,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { useIsMobileViewport } from '../../lib/client/dynamic_retry';
import {
  computeFeeStructureSummary,
  filterFeeStructureReport,
  formatMinorCurrency,
  groupFeeRecordsByTerm,
} from '../../lib/fee_structure_helpers';
import type {
  FeeStructureFilterState,
  FeeStructureReport,
  FeeStructureSection,
} from '../../lib/fee_structure_types';
import { EmptyState } from '../EmptyState';
import { LoadingSkeleton } from '../LoadingSkeleton';
import { StatCard } from '../StatCard';

const SECTION_TABS: Array<{ id: FeeStructureSection; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'semester', label: 'Semester Fees' },
  { id: 'hostel', label: 'Hostel Fees' },
  { id: 'transport', label: 'Transport Fees' },
  { id: 'fines', label: 'Fines' },
];

function money(minor: number | null | undefined, currency: string, hidden: boolean): string {
  if (hidden) return '••••••';
  return formatMinorCurrency(minor, currency);
}

export const FeeStructureView = memo(function FeeStructureView({
  report,
  loading,
  error,
  errorCode,
  amountsHidden,
  importError,
  filters,
  onFilterChange,
  onResetFilters,
  onRefresh,
  onImportReport,
}: {
  report: FeeStructureReport | null;
  loading: boolean;
  error: string;
  errorCode: string;
  amountsHidden: boolean;
  importError: string;
  filters: FeeStructureFilterState;
  onFilterChange: (patch: Partial<FeeStructureFilterState>) => void;
  onResetFilters: () => void;
  onRefresh: () => void;
  onImportReport: () => void;
}) {
  const isMobile = useIsMobileViewport(720);
  const [section, setSection] = useState<FeeStructureSection>('overview');
  const [expandedSemesters, setExpandedSemesters] = useState<Record<string, boolean>>({});

  const filtered = useMemo(
    () => (report ? filterFeeStructureReport(report, filters) : null),
    [report, filters],
  );

  const summary = useMemo(
    () => (report ? computeFeeStructureSummary(report, filters) : null),
    [report, filters],
  );

  const semesterGroups = useMemo(
    () => (report ? groupFeeRecordsByTerm(report, filters) : []),
    [report, filters],
  );

  const hasActiveFilter = filters.academicYear !== 'all' || filters.semester !== 'all';
  const currency = summary?.currency || report?.primaryCurrency || 'INR';

  const toggleSemester = (key: string, currentExpanded: boolean) => {
    setExpandedSemesters((prev) => ({
      ...prev,
      [key]: !currentExpanded,
    }));
  };

  if (loading && !report) {
    return (
      <div className="at-profile-stack">
        <LoadingSkeleton rows={4} variant="cards" label="Loading fee structure summary" />
        <LoadingSkeleton rows={4} variant="list" label="Loading semester and category dues" />
      </div>
    );
  }

  if (error && !report) {
    const errorTag =
      errorCode === 'UPSTREAM_LOGIN'
        ? 'Session Expired'
        : errorCode === 'NETWORK_ERROR'
          ? 'Network Error'
          : errorCode === 'FEE_TIMEOUT'
            ? 'Request Timed Out'
            : errorCode === 'FEE_FORBIDDEN' || errorCode === '403'
              ? 'Access Denied'
              : errorCode === 'FEE_RATE_LIMITED' || errorCode === '429'
                ? 'Rate Limited'
                : errorCode === 'FEE_UPSTREAM_5XX' || errorCode === '503'
                  ? 'ERP Service Busy'
                  : errorCode === 'FEE_STRUCTURE_INTEGRATION_UNVERIFIED'
                    ? 'Manual Report Supported'
                    : 'Fee Structure Unavailable';

    return (
      <EmptyState
        icon={<AlertCircle size={22} />}
        tag={errorTag}
        title="Unable to load fee structure from ERP."
        description={error}
        action={
          <div className="at-marks-state-actions">
            <button type="button" className="at-btn at-btn-primary at-btn-sm" onClick={onRefresh}>
              <RefreshCw size={15} /> Retry
            </button>
            <button type="button" className="at-btn at-btn-outline at-btn-sm" onClick={onImportReport}>
              <FileUp size={15} /> Import Official Fee Report
            </button>
          </div>
        }
      />
    );
  }

  if (!report || !filtered || !summary) return null;

  return (
    <div className="at-fee-structure-wrap">
      {importError && (
        <div className="at-message at-message-error" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{importError}</span>
        </div>
      )}

      {report.source === 'imported-report' && (
        <div className="at-profile-notice" role="status">
          <Layers size={16} aria-hidden="true" />
          <span>
            Viewing student-imported official Fee Structure report in memory only. Cleared automatically on logout or account switch.
          </span>
        </div>
      )}

      {report.hasMultipleCurrencies && (
        <div className="at-profile-warn" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>Multiple currencies detected; combined totals are withheld to avoid mixing currencies.</span>
        </div>
      )}

      <div className="at-pay-subtabs-bar" data-no-swipe="true">
        <div className="at-pay-subtabs" role="tablist" aria-label="Fee structure sections" data-no-swipe="true">
          {SECTION_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={section === t.id}
              className={'at-pay-subtab ' + (section === t.id ? 'is-active' : '')}
              onClick={() => setSection(t.id)}>
              {t.label}
            </button>
          ))}
        </div>

        <div className="at-fee-filter-controls">
          <select
            className="at-marks-select"
            aria-label="Filter fee structure by academic year"
            value={filters.academicYear}
            onChange={(e) => onFilterChange({ academicYear: e.target.value })}>
            <option value="all">All Academic Years</option>
            {report.availableYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <select
            className="at-marks-select"
            aria-label="Filter fee structure by semester"
            value={filters.semester}
            onChange={(e) => onFilterChange({ semester: e.target.value })}>
            <option value="all">All Semesters</option>
            {report.availableSemesters.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          {hasActiveFilter && (
            <button type="button" className="at-btn at-btn-ghost at-btn-sm" onClick={onResetFilters}>
              Clear filters
            </button>
          )}

          <button type="button" className="at-btn at-btn-outline at-btn-sm" onClick={onImportReport}>
            <FileUp size={14} /> Import report
          </button>
        </div>
      </div>

      {/* Summary Dashboard Cards */}
      <div className="at-fee-summary-grid">
        <StatCard
          tone="sky"
          icon={<Wallet size={20} />}
          value={money(summary.totalPayableMinor, currency, amountsHidden)}
          label="Total Payable"
          meta="Verified To Pay across categories"
        />
        <StatCard
          tone="mint"
          icon={<CheckCircle2 size={20} />}
          value={money(summary.totalPaidMinor, currency, amountsHidden)}
          label="Total Paid"
          meta="Verified official paid amounts"
        />
        <StatCard
          tone="peach"
          icon={<AlertTriangle size={20} />}
          value={money(summary.totalOutstandingMinor, currency, amountsHidden)}
          label="Total Outstanding"
          meta={
            summary.outstandingSource === 'overall-dues'
              ? 'From official Overall Dues summary'
              : summary.outstandingSource === 'detail-tables'
                ? 'From filtered category dues'
                : 'No verified dues reported'
          }
        />
        <StatCard
          tone="lavender"
          icon={<Percent size={20} />}
          value={money(summary.totalConcessionMinor, currency, amountsHidden)}
          label="Total Concession / Waiver"
          meta="Semester concessions & fee waivers"
        />
      </div>

      {report.confirmedEmpty ? (
        <EmptyState
          icon={<Receipt size={22} />}
          tag="Fee Structure"
          title="No fee structure records found."
          description="Your official ERP fee structure report currently shows zero fee items."
        />
      ) : (
        <>
          {section === 'overview' && (
            <div className="at-fee-section-stack">
              {/* 8 Independent Overall Dues Categories */}
              <section className="at-panel" aria-label="Overall pending dues breakdown">
                <div className="at-panel-head">
                  <div>
                    <h2>Overall Dues</h2>
                    <p>Official category-wise due status across all 8 university heads.</p>
                  </div>
                  <Layers size={19} />
                </div>

                <div className="at-fee-dues-grid">
                  {report.overallDues.map((due) => {
                    const isCleared = due.dueMinor === 0;
                    const hasDue = typeof due.dueMinor === 'number' && due.dueMinor > 0;
                    const tone = isCleared ? 'is-zero' : hasDue ? 'is-due' : 'is-na';
                    return (
                      <div key={due.key} className={'at-fee-due-item ' + tone}>
                        <span className="at-fee-due-label">{due.label}</span>
                        <strong className="at-fee-due-val">
                          {amountsHidden
                            ? '••••'
                            : due.dueMinor !== null
                              ? formatMinorCurrency(due.dueMinor, due.currency)
                              : 'Not listed'}
                        </strong>
                        <small className="at-fee-due-status">
                          {isCleared ? 'Zero due' : hasDue ? 'Pending due' : 'No record'}
                        </small>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Semester-wise Expandable Cards & Progress */}
              <section className="at-panel" aria-label="Semester-wise fee breakdown">
                <div className="at-panel-head">
                  <div>
                    <h2>Semester-wise Fee Progress</h2>
                    <p>Net payable, verified payments, concessions and remaining dues per term.</p>
                  </div>
                  <GraduationCap size={19} />
                </div>

                {semesterGroups.length === 0 ? (
                  <p className="at-marks-empty-comp">No semester fee records match the selected filter.</p>
                ) : (
                  <div className="at-fee-sem-list">
                    {semesterGroups.map((grp, idx) => {
                      const isExpanded =
                        expandedSemesters[grp.key] !== undefined
                          ? expandedSemesters[grp.key]
                          : idx < 2;
                      return (
                        <div key={grp.key} className="at-fee-sem-card">
                          <button
                            type="button"
                            className="at-fee-sem-head"
                            aria-expanded={isExpanded}
                            onClick={() => toggleSemester(grp.key, isExpanded)}>
                            <div className="at-fee-sem-title">
                              <div className="at-marks-course-badges">
                                <span className="at-course-code-pill">{grp.academicYear}</span>
                                <span className="at-term-chip">{grp.semester}</span>
                                {grp.yearOfStudy && (
                                  <span className="at-term-chip">Year {grp.yearOfStudy}</span>
                                )}
                              </div>
                              <div className="at-fee-sem-submetrics">
                                <span>To Pay: {money(grp.toPayMinor, currency, amountsHidden)}</span>
                                <span>Paid: {money(grp.paidMinor, currency, amountsHidden)}</span>
                                <span>Due: {money(grp.dueMinor, currency, amountsHidden)}</span>
                              </div>
                            </div>

                            <div className="at-fee-sem-right">
                              {grp.progressPercent !== null && (
                                <strong className="at-fee-sem-pct">
                                  {amountsHidden ? '••%' : `${grp.progressPercent.toFixed(1)}%`}
                                </strong>
                              )}
                              <span className={'at-subj-chevron ' + (isExpanded ? 'is-open' : '')}>
                                <ChevronDown size={17} />
                              </span>
                            </div>
                          </button>

                          {grp.progressPercent !== null && (
                            <div className="at-marks-course-progress" aria-hidden="true">
                              <span
                                className={
                                  'at-progress-fill ' +
                                  (grp.dueMinor === 0 ? 'at-fill-success' : 'at-fill-warning')
                                }
                                style={{
                                  width: amountsHidden ? '0%' : `${grp.progressPercent}%`,
                                }}
                              />
                            </div>
                          )}

                          {isExpanded && (
                            <div className="at-fee-sem-body">
                              {grp.semesterFees.map((sf) => (
                                <div key={sf.id} className="at-fee-line-item">
                                  <div>
                                    <strong>Semester Fee</strong>
                                    <small>
                                      Without Concession: {money(sf.totalWithoutConcessionMinor, sf.currency, amountsHidden)} · Concession:{' '}
                                      {money(sf.totalConcessionMinor, sf.currency, amountsHidden)} · Receipt: {sf.receiptDetails}
                                    </small>
                                  </div>
                                  <div className="at-fee-line-right">
                                    <strong>To Pay: {money(sf.toPayMinor, sf.currency, amountsHidden)}</strong>
                                    <small>
                                      Paid {money(sf.paidMinor, sf.currency, amountsHidden)} · Due{' '}
                                      {money(sf.dueMinor, sf.currency, amountsHidden)}
                                    </small>
                                  </div>
                                </div>
                              ))}
                              {grp.hostelFees.map((hf) => (
                                <div key={hf.id} className="at-fee-line-item">
                                  <div>
                                    <strong>
                                      Hostel Fee ({hf.campusName} · {hf.roomType})
                                    </strong>
                                    <small>
                                      Waiver: {money(hf.feeWaiverMinor, hf.currency, amountsHidden)} · Receipt:{' '}
                                      {hf.receiptDetails}
                                    </small>
                                  </div>
                                  <div className="at-fee-line-right">
                                    <strong>To Pay: {money(hf.toPayMinor, hf.currency, amountsHidden)}</strong>
                                    <small>
                                      Paid {money(hf.paidMinor, hf.currency, amountsHidden)} · Due{' '}
                                      {money(hf.dueMinor, hf.currency, amountsHidden)}
                                    </small>
                                  </div>
                                </div>
                              ))}
                              {grp.transportFees.map((tf) => (
                                <div key={tf.id} className="at-fee-line-item">
                                  <div>
                                    <strong>Transport Fee</strong>
                                    <small>
                                      Waiver: {money(tf.feeWaiverMinor, tf.currency, amountsHidden)} · Receipt:{' '}
                                      {tf.receiptDetails}
                                    </small>
                                  </div>
                                  <div className="at-fee-line-right">
                                    <strong>To Pay: {money(tf.toPayMinor, tf.currency, amountsHidden)}</strong>
                                    <small>
                                      Paid {money(tf.paidMinor, tf.currency, amountsHidden)} · Due{' '}
                                      {money(tf.dueMinor, tf.currency, amountsHidden)}
                                    </small>
                                  </div>
                                </div>
                              ))}
                              {grp.fines.map((fn) => (
                                <div key={fn.id} className="at-fee-line-item">
                                  <div>
                                    <strong>Fines</strong>
                                    <small>
                                      To Pay List: {fn.toPayList} · Receipt: {fn.receiptDetails}
                                    </small>
                                  </div>
                                  <div className="at-fee-line-right">
                                    <strong>Paid: {money(fn.paidMinor, fn.currency, amountsHidden)}</strong>
                                    <small>Due {money(fn.dueMinor, fn.currency, amountsHidden)}</small>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {section === 'semester' && (
            <section className="at-panel">
              <div className="at-panel-head">
                <div>
                  <h2>Semester Fee Structure</h2>
                  <p>Official tuition &amp; semester fees with concessions and payment progress.</p>
                </div>
                <GraduationCap size={19} />
              </div>
              {filtered.semesterFees.length === 0 ? (
                <EmptyState compact icon={<GraduationCap size={20} />} title="No semester fee records" description="No Semester Fee Structure rows matched the current filter." />
              ) : !isMobile ? (
                  <div className="at-pay-table-wrap at-fee-desktop-table">
                    <table className="at-pay-table">
                      <thead>
                        <tr>
                          <th>Academic Year</th>
                          <th>Year Of Study</th>
                          <th>Semester</th>
                          <th>Without Concession</th>
                          <th>Concession</th>
                          <th>To Pay</th>
                          <th>Paid</th>
                          <th>Due Payment</th>
                          <th>Receipt Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.semesterFees.map((r) => (
                          <tr key={r.id}>
                            <td>{r.academicYear || '—'}</td>
                            <td>{r.yearOfStudy || '—'}</td>
                            <td>{r.semester || '—'}</td>
                            <td>{money(r.totalWithoutConcessionMinor, r.currency, amountsHidden)}</td>
                            <td>{money(r.totalConcessionMinor, r.currency, amountsHidden)}</td>
                            <td><strong>{money(r.toPayMinor, r.currency, amountsHidden)}</strong></td>
                            <td>{money(r.paidMinor, r.currency, amountsHidden)}</td>
                            <td><strong>{money(r.dueMinor, r.currency, amountsHidden)}</strong></td>
                            <td>{r.receiptDetails}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
              ) : (
                  <div className="at-fee-mobile-list">
                    {filtered.semesterFees.map((r) => (
                      <div key={r.id} className="at-fee-mobile-card">
                        <div className="at-fee-mobile-card-head">
                          <strong>{r.academicYear} · {r.semester}</strong>
                          <span>Year {r.yearOfStudy || '—'}</span>
                        </div>
                        <div className="at-fee-mobile-kv">
                          <span>Without Concession</span><strong>{money(r.totalWithoutConcessionMinor, r.currency, amountsHidden)}</strong>
                          <span>Concession</span><strong>{money(r.totalConcessionMinor, r.currency, amountsHidden)}</strong>
                          <span>To Pay</span><strong>{money(r.toPayMinor, r.currency, amountsHidden)}</strong>
                          <span>Paid</span><strong>{money(r.paidMinor, r.currency, amountsHidden)}</strong>
                          <span>Due Payment</span><strong>{money(r.dueMinor, r.currency, amountsHidden)}</strong>
                          <span>Receipt Details</span><strong>{r.receiptDetails}</strong>
                        </div>
                      </div>
                    ))}
                  </div>
              )}
            </section>
          )}

          {section === 'hostel' && (
            <section className="at-panel">
              <div className="at-panel-head">
                <div>
                  <h2>Hostel Fee Structure</h2>
                  <p>Campus allocation, room charges, deposits, mess fees, waivers and dues.</p>
                </div>
                <Building2 size={19} />
              </div>
              {filtered.hostelFees.length === 0 ? (
                <EmptyState compact icon={<Building2 size={20} />} title="No hostel fee records" description="No Hostel Fee Structure entries are present for the selected filter." />
              ) : !isMobile ? (
                  <div className="at-pay-table-wrap at-fee-desktop-table">
                    <table className="at-pay-table">
                      <thead>
                        <tr>
                          <th>Academic Year</th>
                          <th>Year Of Study</th>
                          <th>Semester</th>
                          <th>Campus Name</th>
                          <th>Room Type</th>
                          <th>Room Rent</th>
                          <th>Reg. Fee</th>
                          <th>Electricity Deposit</th>
                          <th>Mess Fee</th>
                          <th>Fee Waiver</th>
                          <th>To Pay</th>
                          <th>Paid</th>
                          <th>Due Payment</th>
                          <th>Receipt Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.hostelFees.map((r) => (
                          <tr key={r.id}>
                            <td>{r.academicYear || '—'}</td>
                            <td>{r.yearOfStudy || '—'}</td>
                            <td>{r.semester || '—'}</td>
                            <td>{r.campusName}</td>
                            <td>{r.roomType}</td>
                            <td>{money(r.roomRentMinor, r.currency, amountsHidden)}</td>
                            <td>{money(r.roomRegistrationFeeMinor, r.currency, amountsHidden)}</td>
                            <td>{money(r.electricityDepositMinor, r.currency, amountsHidden)}</td>
                            <td>{money(r.messFeeMinor, r.currency, amountsHidden)}</td>
                            <td>{money(r.feeWaiverMinor, r.currency, amountsHidden)}</td>
                            <td><strong>{money(r.toPayMinor, r.currency, amountsHidden)}</strong></td>
                            <td>{money(r.paidMinor, r.currency, amountsHidden)}</td>
                            <td><strong>{money(r.dueMinor, r.currency, amountsHidden)}</strong></td>
                            <td>{r.receiptDetails}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
              ) : (
                  <div className="at-fee-mobile-list">
                    {filtered.hostelFees.map((r) => (
                      <div key={r.id} className="at-fee-mobile-card">
                        <div className="at-fee-mobile-card-head">
                          <strong>{r.campusName} · {r.roomType}</strong>
                          <span>{r.academicYear} · {r.semester}</span>
                        </div>
                        <div className="at-fee-mobile-kv">
                          <span>Year Of Study</span><strong>{r.yearOfStudy || '—'}</strong>
                          <span>Room Rent</span><strong>{money(r.roomRentMinor, r.currency, amountsHidden)}</strong>
                          <span>Registration Fee</span><strong>{money(r.roomRegistrationFeeMinor, r.currency, amountsHidden)}</strong>
                          <span>Electricity Deposit</span><strong>{money(r.electricityDepositMinor, r.currency, amountsHidden)}</strong>
                          <span>Mess Fee</span><strong>{money(r.messFeeMinor, r.currency, amountsHidden)}</strong>
                          <span>Fee Waiver</span><strong>{money(r.feeWaiverMinor, r.currency, amountsHidden)}</strong>
                          <span>To Pay</span><strong>{money(r.toPayMinor, r.currency, amountsHidden)}</strong>
                          <span>Paid</span><strong>{money(r.paidMinor, r.currency, amountsHidden)}</strong>
                          <span>Due Payment</span><strong>{money(r.dueMinor, r.currency, amountsHidden)}</strong>
                          <span>Receipt Details</span><strong>{r.receiptDetails}</strong>
                        </div>
                      </div>
                    ))}
                  </div>
              )}
            </section>
          )}

          {section === 'transport' && (
            <section className="at-panel">
              <div className="at-panel-head">
                <div>
                  <h2>Transport Fee Structure</h2>
                  <p>Semester transport payables, waivers, payments and receipt details.</p>
                </div>
                <Bus size={19} />
              </div>
              {filtered.transportFees.length === 0 ? (
                <EmptyState compact icon={<Bus size={20} />} title="No transport fee records" description="No Transport Fee Structure entries matched the current filter." />
              ) : !isMobile ? (
                  <div className="at-pay-table-wrap at-fee-desktop-table">
                    <table className="at-pay-table">
                      <thead>
                        <tr>
                          <th>Academic Year</th>
                          <th>Year Of Study</th>
                          <th>Semester</th>
                          <th>Fee Waiver</th>
                          <th>To Pay</th>
                          <th>Paid</th>
                          <th>Due Payment</th>
                          <th>Receipt Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.transportFees.map((r) => (
                          <tr key={r.id}>
                            <td>{r.academicYear || '—'}</td>
                            <td>{r.yearOfStudy || '—'}</td>
                            <td>{r.semester || '—'}</td>
                            <td>{money(r.feeWaiverMinor, r.currency, amountsHidden)}</td>
                            <td><strong>{money(r.toPayMinor, r.currency, amountsHidden)}</strong></td>
                            <td>{money(r.paidMinor, r.currency, amountsHidden)}</td>
                            <td><strong>{money(r.dueMinor, r.currency, amountsHidden)}</strong></td>
                            <td>{r.receiptDetails}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
              ) : (
                  <div className="at-fee-mobile-list">
                    {filtered.transportFees.map((r) => (
                      <div key={r.id} className="at-fee-mobile-card">
                        <div className="at-fee-mobile-card-head">
                          <strong>{r.academicYear} · {r.semester}</strong>
                          <span>Year {r.yearOfStudy || '—'}</span>
                        </div>
                        <div className="at-fee-mobile-kv">
                          <span>Fee Waiver</span><strong>{money(r.feeWaiverMinor, r.currency, amountsHidden)}</strong>
                          <span>To Pay</span><strong>{money(r.toPayMinor, r.currency, amountsHidden)}</strong>
                          <span>Paid</span><strong>{money(r.paidMinor, r.currency, amountsHidden)}</strong>
                          <span>Due Payment</span><strong>{money(r.dueMinor, r.currency, amountsHidden)}</strong>
                          <span>Receipt Details</span><strong>{r.receiptDetails}</strong>
                        </div>
                      </div>
                    ))}
                  </div>
              )}
            </section>
          )}

          {section === 'fines' && (
            <section className="at-panel">
              <div className="at-panel-head">
                <div>
                  <h2>Fine Fee Structure</h2>
                  <p>Penalty assessments, itemized To Pay List, paid amounts and pending fine dues.</p>
                </div>
                <AlertTriangle size={19} />
              </div>
              {filtered.fines.length === 0 ? (
                <EmptyState compact icon={<AlertTriangle size={20} />} title="No fine records" description="Zero fine entries appear for the current academic year and semester filter." />
              ) : !isMobile ? (
                  <div className="at-pay-table-wrap at-fee-desktop-table">
                    <table className="at-pay-table">
                      <thead>
                        <tr>
                          <th>Academic Year</th>
                          <th>Year Of Study</th>
                          <th>Semester</th>
                          <th>To Pay List</th>
                          <th>Paid</th>
                          <th>Due Payment</th>
                          <th>Receipt Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.fines.map((r) => (
                          <tr key={r.id}>
                            <td>{r.academicYear || '—'}</td>
                            <td>{r.yearOfStudy || '—'}</td>
                            <td>{r.semester || '—'}</td>
                            <td>{amountsHidden && r.toPayMinor !== null ? '••••••' : r.toPayList}</td>
                            <td>{money(r.paidMinor, r.currency, amountsHidden)}</td>
                            <td><strong>{money(r.dueMinor, r.currency, amountsHidden)}</strong></td>
                            <td>{r.receiptDetails}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
              ) : (
                  <div className="at-fee-mobile-list">
                    {filtered.fines.map((r) => (
                      <div key={r.id} className="at-fee-mobile-card">
                        <div className="at-fee-mobile-card-head">
                          <strong>{r.academicYear} · {r.semester}</strong>
                          <span>Year {r.yearOfStudy || '—'}</span>
                        </div>
                        <div className="at-fee-mobile-kv">
                          <span>To Pay List</span><strong>{amountsHidden && r.toPayMinor !== null ? '••••••' : r.toPayList}</strong>
                          <span>Paid</span><strong>{money(r.paidMinor, r.currency, amountsHidden)}</strong>
                          <span>Due Payment</span><strong>{money(r.dueMinor, r.currency, amountsHidden)}</strong>
                          <span>Receipt Details</span><strong>{r.receiptDetails}</strong>
                        </div>
                      </div>
                    ))}
                  </div>
              )}
            </section>
          )}
        </>
      )}

      <div className="at-pay-privacy-note">
        <ShieldCheck size={15} aria-hidden="true" />
        <span>
          Read-only fee structure held strictly in memory for your authenticated student session. Private data clears automatically when signing out or switching accounts.
        </span>
      </div>
    </div>
  );
});
