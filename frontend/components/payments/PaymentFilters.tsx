'use client';

import { RotateCcw, Search } from 'lucide-react';
import type {
  PaymentFilterState,
  PaymentSortOption,
  PaymentStatusCategory,
} from '../../lib/payments_types';

const STATUS_OPTIONS: Array<{ value: 'all' | PaymentStatusCategory; label: string }> = [
  { value: 'all', label: 'All Transactions' },
  { value: 'success', label: 'Success' },
  { value: 'pending', label: 'Pending' },
  { value: 'failed', label: 'Failed' },
  { value: 'abort', label: 'Abort' },
  { value: 'refunded', label: 'Refunded' },
  { value: 'unknown', label: 'Other / Unknown' },
];

export function PaymentFilters({
  filters,
  availableYears,
  availableSemesters,
  availableGateways,
  totalCount,
  filteredCount,
  onChange,
  onReset,
}: {
  filters: PaymentFilterState;
  availableYears: readonly string[];
  availableSemesters: readonly string[];
  availableGateways: readonly string[];
  totalCount: number;
  filteredCount: number;
  onChange: (patch: Partial<PaymentFilterState>) => void;
  onReset: () => void;
}) {
  const hasActiveFilters =
    filters.search.trim() !== '' ||
    filters.academicYear !== 'all' ||
    filters.semester !== 'all' ||
    filters.status !== 'all' ||
    filters.gateway !== 'all' ||
    filters.dateFrom !== '' ||
    filters.dateTo !== '' ||
    filters.sortBy !== 'newest';

  return (
    <section className="at-card at-pay-filters-card" aria-label="Payment filters">
      <div className="at-pay-filters-head">
        <div>
          <h2>Transaction History</h2>
          <p>
            Showing <strong>{filteredCount}</strong> of <strong>{totalCount}</strong> recorded
            {totalCount === 1 ? ' order' : ' orders'}
          </p>
        </div>
        <div className="at-pay-filters-head-actions">
          <button
            type="button"
            className={'at-btn at-btn-sm ' + (!hasActiveFilters ? 'at-btn-primary' : 'at-btn-ghost')}
            onClick={onReset}>
            All Transactions
          </button>
          {hasActiveFilters && (
            <button type="button" className="at-btn at-btn-ghost at-btn-sm" onClick={onReset}>
              <RotateCcw size={14} /> Clear all filters
            </button>
          )}
        </div>
      </div>

      <div className="at-pay-filter-grid">
        <label className="at-pay-search-box">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            value={filters.search}
            placeholder="Search by order number or fee category..."
            aria-label="Search payments by order number or fee category"
            onChange={(e) => onChange({ search: e.target.value })}
          />
        </label>

        <select
          value={filters.academicYear}
          aria-label="Filter by academic year"
          onChange={(e) => onChange({ academicYear: e.target.value })}>
          <option value="all">All Academic Years</option>
          {availableYears.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>

        <select
          value={filters.semester}
          aria-label="Filter by semester"
          onChange={(e) => onChange({ semester: e.target.value })}>
          <option value="all">All Semesters</option>
          {availableSemesters.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          value={filters.status}
          aria-label="Filter by payment status"
          onChange={(e) =>
            onChange({ status: e.target.value as 'all' | PaymentStatusCategory })
          }>
          {STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          value={filters.gateway}
          aria-label="Filter by payment gateway"
          onChange={(e) => onChange({ gateway: e.target.value })}>
          <option value="all">All Gateways</option>
          {availableGateways.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>

        <select
          value={filters.sortBy}
          aria-label="Sort transactions"
          onChange={(e) => onChange({ sortBy: e.target.value as PaymentSortOption })}>
          <option value="newest">Sort: Newest first</option>
          <option value="oldest">Sort: Oldest first</option>
          <option value="highest">Sort: Highest amount</option>
          <option value="lowest">Sort: Lowest amount</option>
        </select>
      </div>

      <div className="at-pay-date-row">
        <label className="at-pay-date-field">
          <span>From date</span>
          <input
            type="date"
            value={filters.dateFrom}
            aria-label="Filter from date"
            onChange={(e) => onChange({ dateFrom: e.target.value })}
          />
        </label>
        <label className="at-pay-date-field">
          <span>To date</span>
          <input
            type="date"
            value={filters.dateTo}
            aria-label="Filter to date"
            onChange={(e) => onChange({ dateTo: e.target.value })}
          />
        </label>
      </div>
    </section>
  );
}
