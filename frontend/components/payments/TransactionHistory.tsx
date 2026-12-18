'use client';

import { Fragment, memo, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ReceiptText } from 'lucide-react';
import { formatMinorCurrency, maskSensitiveIdentifier } from '../../lib/payments_helpers';
import type { PaymentTransaction } from '../../lib/payments_types';
import { EmptyState } from '../EmptyState';
import { PaymentStatusBadge } from './PaymentStatusBadge';
import { TransactionDetails } from './TransactionDetails';

export const TransactionHistory = memo(function TransactionHistory({
  transactions,
  amountsHidden,
  busyOrderId,
  hasActiveFilters,
  onResetFilters,
  onViewDetails,
  onCheckStatus,
  onViewReceipt,
  onDownloadReceipt,
}: {
  transactions: readonly PaymentTransaction[];
  amountsHidden: boolean;
  busyOrderId: string | null;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  onViewDetails: (tx: PaymentTransaction) => void;
  onCheckStatus: (tx: PaymentTransaction) => void;
  onViewReceipt: (tx: PaymentTransaction) => void;
  onDownloadReceipt: (tx: PaymentTransaction) => void;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [pageSize, setPageSize] = useState<number>(20);
  const [windowStart, setWindowStart] = useState(0);
  const desktopWrapRef = useRef<HTMLDivElement | null>(null);
  const VIRTUAL_THRESHOLD = 45;
  const VIRTUAL_WINDOW = 30;
  const EST_ROW_HEIGHT = 60;

  const visibleTransactions = useMemo(() => transactions.slice(0, pageSize), [transactions, pageSize]);
  const virtualized = visibleTransactions.length > VIRTUAL_THRESHOLD;
  const safeStart = virtualized ? Math.min(windowStart, Math.max(0, visibleTransactions.length - VIRTUAL_WINDOW)) : 0;
  const renderedTransactions = virtualized
    ? visibleTransactions.slice(safeStart, safeStart + VIRTUAL_WINDOW)
    : visibleTransactions;
  const topSpacerHeight = virtualized ? safeStart * EST_ROW_HEIGHT : 0;
  const bottomSpacerHeight = virtualized
    ? Math.max(0, (visibleTransactions.length - (safeStart + renderedTransactions.length)) * EST_ROW_HEIGHT)
    : 0;

  if (!transactions.length) {
    return (
      <EmptyState
        compact
        icon={<ReceiptText size={22} />}
        title="No matching transactions"
        description={
          hasActiveFilters
            ? 'No recorded transactions match your current search or filter criteria.'
            : 'No payment transactions are listed for display.'
        }
        action={
          hasActiveFilters ? (
            <button type="button" className="at-btn at-btn-ghost at-btn-sm" onClick={onResetFilters}>
              Clear all filters
            </button>
          ) : undefined
        }
      />
    );
  }

  const toggleExpand = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderAmount = (tx: PaymentTransaction) => {
    if (amountsHidden) return '••••••';
    return tx.amountMinor !== null
      ? formatMinorCurrency(tx.amountMinor, tx.currency)
      : tx.amountRaw;
  };

  return (
    <div className="at-pay-history-wrap">
      {/* Desktop Table (windowed virtualization automatically activates above 45 visible rows) */}
      <div
        ref={desktopWrapRef}
        className={'at-card at-pay-table-wrap ' + (virtualized ? 'is-virtualized' : '')}
        onScroll={
          virtualized
            ? (e) => {
                const top = e.currentTarget.scrollTop;
                const next = Math.max(0, Math.floor(top / EST_ROW_HEIGHT) - 6);
                if (Math.abs(next - windowStart) >= 4) setWindowStart(next);
              }
            : undefined
        }>
        <table className="at-pay-table">
          <thead>
            <tr>
              <th>Fee Category</th>
              <th>Order Number</th>
              <th>Term</th>
              <th>Gateway</th>
              <th>Order Date</th>
              <th>Amount</th>
              <th>Pay Status</th>
              <th aria-label="Details" />
            </tr>
          </thead>
          <tbody>
            {topSpacerHeight > 0 && (
              <tr aria-hidden="true">
                <td colSpan={8} style={{ height: topSpacerHeight, padding: 0, border: 0 }} />
              </tr>
            )}
            {renderedTransactions.map((tx) => {
              const isOpen = Boolean(expanded[tx.id]);
              return (
                <Fragment key={tx.id}>
                  <tr
                    className={'at-pay-row ' + (isOpen ? 'is-expanded' : '')}
                    onClick={() => toggleExpand(tx.id)}>
                    <td>
                      <div className="at-pay-head-cell">
                        <strong>{tx.head}</strong>
                        <small>{tx.subHead}</small>
                      </div>
                    </td>
                    <td>
                      <span className="at-pay-mono">{maskSensitiveIdentifier(tx.orderNumber)}</span>
                    </td>
                    <td>
                      <div className="at-pay-term-cell">
                        <strong>{tx.academicYear}</strong>
                        <small>{tx.semester}</small>
                      </div>
                    </td>
                    <td>{tx.gatewayName}</td>
                    <td>{tx.orderDate}</td>
                    <td>
                      <strong className="at-pay-amount-cell">{renderAmount(tx)}</strong>
                    </td>
                    <td>
                      <PaymentStatusBadge
                        category={tx.statusCategory}
                        rawStatus={tx.rawStatus}
                        label={tx.statusLabel}
                      />
                    </td>
                    <td className="at-pay-expand-cell">
                      <button
                        type="button"
                        className="at-pay-expand-btn"
                        aria-expanded={isOpen}
                        aria-label={`${isOpen ? 'Hide' : 'Show'} details for order ${maskSensitiveIdentifier(tx.orderNumber)}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleExpand(tx.id);
                        }}>
                        {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      </button>
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="at-pay-detail-row">
                      <td colSpan={8}>
                        <TransactionDetails
                          tx={tx}
                          amountsHidden={amountsHidden}
                          busyOrderId={busyOrderId}
                          onViewDetails={onViewDetails}
                          onCheckStatus={onCheckStatus}
                          onViewReceipt={onViewReceipt}
                          onDownloadReceipt={onDownloadReceipt}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {bottomSpacerHeight > 0 && (
              <tr aria-hidden="true">
                <td colSpan={8} style={{ height: bottomSpacerHeight, padding: 0, border: 0 }} />
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="at-pay-mobile-list">
        {visibleTransactions.map((tx) => {
          const isOpen = Boolean(expanded[tx.id]);
          return (
            <article key={tx.id} className="at-card at-pay-mobile-card">
              <button
                type="button"
                className="at-pay-mobile-head"
                aria-expanded={isOpen}
                onClick={() => toggleExpand(tx.id)}>
                <div className="at-pay-mobile-top">
                  <div className="at-pay-mobile-title">
                    <strong>{tx.head}</strong>
                    <small>{tx.subHead}</small>
                  </div>
                  <div className="at-pay-mobile-right">
                    <strong className="at-pay-amount-cell">{renderAmount(tx)}</strong>
                    <PaymentStatusBadge
                      category={tx.statusCategory}
                      rawStatus={tx.rawStatus}
                      label={tx.statusLabel}
                    />
                  </div>
                </div>
                <div className="at-pay-mobile-meta">
                  <span>{tx.orderDate}</span>
                  <span>·</span>
                  <span>{tx.academicYear}</span>
                  <span>·</span>
                  <span>{tx.semester}</span>
                  <span>·</span>
                  <span className="at-pay-mono">{maskSensitiveIdentifier(tx.orderNumber)}</span>
                  <span className="at-pay-mobile-chevron">
                    {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  </span>
                </div>
              </button>

              {isOpen && (
                <div className="at-pay-mobile-body">
                  <TransactionDetails
                    tx={tx}
                    amountsHidden={amountsHidden}
                    busyOrderId={busyOrderId}
                    onViewDetails={onViewDetails}
                    onCheckStatus={onCheckStatus}
                    onViewReceipt={onViewReceipt}
                    onDownloadReceipt={onDownloadReceipt}
                  />
                </div>
              )}
            </article>
          );
        })}
      </div>

      {transactions.length > visibleTransactions.length && (
        <div className="at-pay-show-more">
          <button
            type="button"
            className="at-btn at-btn-ghost at-btn-sm"
            onClick={() => setPageSize((n) => n + 20)}>
            Show more ({transactions.length - visibleTransactions.length} remaining)
          </button>
          <button
            type="button"
            className="at-btn at-btn-ghost at-btn-sm"
            onClick={() => setPageSize(transactions.length)}>
            Show all ({transactions.length})
          </button>
        </div>
      )}
    </div>
  );
});
