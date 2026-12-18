'use client';

import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ReceiptText } from 'lucide-react';
import { useIsMobileViewport } from '../../lib/client/dynamic_retry';
import { formatMinorCurrency, maskSensitiveIdentifier } from '../../lib/payments_helpers';
import type { PaymentTransaction } from '../../lib/payments_types';
import { EmptyState } from '../EmptyState';
import { PaymentStatusBadge } from './PaymentStatusBadge';
import { TransactionDetails } from './TransactionDetails';

const VIRTUAL_THRESHOLD = 28;
const VIRTUAL_WINDOW = 20;
const EST_DESKTOP_ROW_HEIGHT = 60;
const EST_MOBILE_CARD_HEIGHT = 96;
const ALLOWED_PAGE_SIZES = [20, 50, 100] as const;

function renderTxAmount(tx: PaymentTransaction, amountsHidden: boolean): string {
  if (amountsHidden) return '••••••';
  return tx.amountMinor !== null ? formatMinorCurrency(tx.amountMinor, tx.currency) : tx.amountRaw;
}

const DesktopTransactionRow = memo(function DesktopTransactionRow({
  tx,
  isOpen,
  amountsHidden,
  busyOrderId,
  onToggle,
  onViewDetails,
  onCheckStatus,
  onViewReceipt,
  onDownloadReceipt,
}: {
  tx: PaymentTransaction;
  isOpen: boolean;
  amountsHidden: boolean;
  busyOrderId: string | null;
  onToggle: (id: string) => void;
  onViewDetails: (tx: PaymentTransaction) => void;
  onCheckStatus: (tx: PaymentTransaction) => void;
  onViewReceipt: (tx: PaymentTransaction) => void;
  onDownloadReceipt: (tx: PaymentTransaction) => void;
}) {
  const maskedOrder = maskSensitiveIdentifier(tx.orderNumber);
  return (
    <Fragment>
      <tr className={'at-pay-row ' + (isOpen ? 'is-expanded' : '')} onClick={() => onToggle(tx.id)}>
        <td>
          <div className="at-pay-head-cell">
            <strong>{tx.head}</strong>
            <small>{tx.subHead}</small>
          </div>
        </td>
        <td>
          <span className="at-pay-mono">{maskedOrder}</span>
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
          <strong className="at-pay-amount-cell">{renderTxAmount(tx, amountsHidden)}</strong>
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
            aria-label={`${isOpen ? 'Hide' : 'Show'} details for order ${maskedOrder}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggle(tx.id);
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
});

const MobileTransactionCard = memo(function MobileTransactionCard({
  tx,
  isOpen,
  amountsHidden,
  busyOrderId,
  onToggle,
  onViewDetails,
  onCheckStatus,
  onViewReceipt,
  onDownloadReceipt,
}: {
  tx: PaymentTransaction;
  isOpen: boolean;
  amountsHidden: boolean;
  busyOrderId: string | null;
  onToggle: (id: string) => void;
  onViewDetails: (tx: PaymentTransaction) => void;
  onCheckStatus: (tx: PaymentTransaction) => void;
  onViewReceipt: (tx: PaymentTransaction) => void;
  onDownloadReceipt: (tx: PaymentTransaction) => void;
}) {
  return (
    <article className="at-card at-pay-mobile-card">
      <button
        type="button"
        className="at-pay-mobile-head"
        aria-expanded={isOpen}
        onClick={() => onToggle(tx.id)}>
        <div className="at-pay-mobile-top">
          <div className="at-pay-mobile-title">
            <strong>{tx.head}</strong>
            <small>{tx.subHead}</small>
          </div>
          <div className="at-pay-mobile-right">
            <strong className="at-pay-amount-cell">{renderTxAmount(tx, amountsHidden)}</strong>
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
});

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
  const isMobile = useIsMobileViewport(720);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [pageSize, setPageSize] = useState<number>(20);
  const [page, setPage] = useState<number>(1);
  const [windowStart, setWindowStart] = useState(0);
  const desktopWrapRef = useRef<HTMLDivElement | null>(null);
  const mobileWrapRef = useRef<HTMLDivElement | null>(null);

  const totalPages = Math.max(1, Math.ceil(transactions.length / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
    setWindowStart(0);
    setExpanded({});
  }, [transactions, pageSize]);

  useEffect(() => {
    return () => {
      setExpanded({});
    };
  }, []);

  const pageSlice = useMemo(() => {
    const startIdx = (safePage - 1) * pageSize;
    return transactions.slice(startIdx, startIdx + pageSize);
  }, [transactions, safePage, pageSize]);

  const virtualized = pageSlice.length > VIRTUAL_THRESHOLD;
  const safeStart = virtualized
    ? Math.min(windowStart, Math.max(0, pageSlice.length - VIRTUAL_WINDOW))
    : 0;
  const renderedTransactions = virtualized
    ? pageSlice.slice(safeStart, safeStart + VIRTUAL_WINDOW)
    : pageSlice;

  const estHeight = isMobile ? EST_MOBILE_CARD_HEIGHT : EST_DESKTOP_ROW_HEIGHT;
  const topSpacerHeight = virtualized ? safeStart * estHeight : 0;
  const bottomSpacerHeight = virtualized
    ? Math.max(0, (pageSlice.length - (safeStart + renderedTransactions.length)) * estHeight)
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

  const rangeStart = (safePage - 1) * pageSize + 1;
  const rangeEnd = Math.min(transactions.length, safePage * pageSize);

  return (
    <div className="at-pay-history-wrap">
      {!isMobile ? (
        <div
          ref={desktopWrapRef}
          className={'at-card at-pay-table-wrap ' + (virtualized ? 'is-virtualized' : '')}
          onScroll={
            virtualized
              ? (e) => {
                  const top = e.currentTarget.scrollTop;
                  const next = Math.max(0, Math.floor(top / EST_DESKTOP_ROW_HEIGHT) - 5);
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
              {renderedTransactions.map((tx) => (
                <DesktopTransactionRow
                  key={tx.id}
                  tx={tx}
                  isOpen={Boolean(expanded[tx.id])}
                  amountsHidden={amountsHidden}
                  busyOrderId={busyOrderId}
                  onToggle={toggleExpand}
                  onViewDetails={onViewDetails}
                  onCheckStatus={onCheckStatus}
                  onViewReceipt={onViewReceipt}
                  onDownloadReceipt={onDownloadReceipt}
                />
              ))}
              {bottomSpacerHeight > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={8} style={{ height: bottomSpacerHeight, padding: 0, border: 0 }} />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          ref={mobileWrapRef}
          className={'at-pay-mobile-list ' + (virtualized ? 'is-virtualized' : '')}
          onScroll={
            virtualized
              ? (e) => {
                  const top = e.currentTarget.scrollTop;
                  const next = Math.max(0, Math.floor(top / EST_MOBILE_CARD_HEIGHT) - 5);
                  if (Math.abs(next - windowStart) >= 4) setWindowStart(next);
                }
              : undefined
          }>
          {topSpacerHeight > 0 && <div aria-hidden="true" style={{ height: topSpacerHeight, flex: 'none' }} />}
          {renderedTransactions.map((tx) => (
            <MobileTransactionCard
              key={tx.id}
              tx={tx}
              isOpen={Boolean(expanded[tx.id])}
              amountsHidden={amountsHidden}
              busyOrderId={busyOrderId}
              onToggle={toggleExpand}
              onViewDetails={onViewDetails}
              onCheckStatus={onCheckStatus}
              onViewReceipt={onViewReceipt}
              onDownloadReceipt={onDownloadReceipt}
            />
          ))}
          {bottomSpacerHeight > 0 && (
            <div aria-hidden="true" style={{ height: bottomSpacerHeight, flex: 'none' }} />
          )}
        </div>
      )}

      {transactions.length > 20 && (
        <div className="at-card at-pay-pagination" role="navigation" aria-label="Transactions pagination">
          <div className="at-pay-pagination-info">
            Showing <strong>{rangeStart}–{rangeEnd}</strong> of <strong>{transactions.length}</strong> orders
          </div>
          <div className="at-pay-pagination-controls">
            <label className="at-pay-pagesize">
              <span>Per page</span>
              <select
                aria-label="Transactions per page"
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}>
                {ALLOWED_PAGE_SIZES.map((sz) => (
                  <option key={sz} value={sz}>
                    {sz}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="at-btn at-btn-ghost at-btn-sm"
              disabled={safePage <= 1}
              onClick={() => {
                setPage((p) => Math.max(1, p - 1));
                setWindowStart(0);
              }}>
              <ChevronLeft size={14} /> Prev
            </button>
            <span className="at-pay-page-num">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              className="at-btn at-btn-ghost at-btn-sm"
              disabled={safePage >= totalPages}
              onClick={() => {
                setPage((p) => Math.min(totalPages, p + 1));
                setWindowStart(0);
              }}>
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
});
