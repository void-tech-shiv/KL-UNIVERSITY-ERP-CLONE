'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Download,
  Eye,
  EyeOff,
  Receipt,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  fetchPaymentDetails,
  fetchPaymentLiveStatus,
  fetchPaymentReceipt,
  PaymentsApiError,
} from '../lib/client/payments_api';
import { computePaymentStats, filterAndSortPayments, maskSensitiveIdentifier } from '../lib/payments_helpers';
import type {
  PaymentDetailsResponse,
  PaymentFilterState,
  PaymentLiveStatusResponse,
  PaymentsResponse,
  PaymentTransaction,
} from '../lib/payments_types';
import { EmptyState } from '../components/EmptyState';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { PaymentFilters } from '../components/payments/PaymentFilters';
import { PaymentStatusBadge } from '../components/payments/PaymentStatusBadge';
import { PaymentSummary } from '../components/payments/PaymentSummary';
import { TransactionHistory } from '../components/payments/TransactionHistory';

const DEFAULT_FILTERS: PaymentFilterState = {
  search: '',
  academicYear: 'all',
  semester: 'all',
  status: 'all',
  gateway: 'all',
  dateFrom: '',
  dateTo: '',
  sortBy: 'newest',
};

type ActiveModalState =
  | { kind: 'details'; loading: boolean; error: string; orderNumber: string; data?: PaymentDetailsResponse }
  | { kind: 'status'; loading: boolean; error: string; orderNumber: string; data?: PaymentLiveStatusResponse }
  | {
      kind: 'receipt';
      loading: boolean;
      error: string;
      orderNumber: string;
      contentType?: string;
      objectUrl?: string;
      filename?: string;
      htmlContent?: string;
    }
  | null;

export default memo(function FeePaymentsScreen({
  preferredYear = '',
  data,
  loading,
  error,
  errorCode,
  onRefresh,
}: {
  preferredYear?: string;
  data: PaymentsResponse | null;
  loading: boolean;
  error: string;
  errorCode?: string;
  onRefresh: () => void;
}) {
  const [filters, setFilters] = useState<PaymentFilterState>(DEFAULT_FILTERS);
  const [amountsHidden, setAmountsHidden] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState('');
  const [modal, setModal] = useState<ActiveModalState>(null);
  const actionAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      actionAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (modal?.kind === 'receipt' && modal.objectUrl) {
        URL.revokeObjectURL(modal.objectUrl);
      }
    };
  }, [modal]);

  useEffect(() => {
    if (!modal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modal]);

  function closeModal() {
    actionAbortRef.current?.abort();
    setBusyOrderId(null);
    setModal(null);
  }

  function startActionAbort(): AbortController {
    actionAbortRef.current?.abort();
    const ctrl = new AbortController();
    actionAbortRef.current = ctrl;
    return ctrl;
  }

  const effectiveSummary = useMemo(() => {
    if (!data) return null;
    if (preferredYear && data.records.length) {
      return computePaymentStats(data.records, preferredYear, data.complete);
    }
    return data.summary;
  }, [data, preferredYear]);

  const filteredTransactions = useMemo(() => {
    if (!data) return [];
    return filterAndSortPayments(data.records, filters);
  }, [data, filters]);

  const hasActiveFilters =
    filters.search.trim() !== '' ||
    filters.academicYear !== 'all' ||
    filters.semester !== 'all' ||
    filters.status !== 'all' ||
    filters.gateway !== 'all' ||
    filters.dateFrom !== '' ||
    filters.dateTo !== '' ||
    filters.sortBy !== 'newest';

  async function handleViewDetails(tx: PaymentTransaction) {
    if (!tx.actions.detailsToken) return;
    const ctrl = startActionAbort();
    setBusyOrderId(tx.id);
    setActionBanner('');
    setModal({ kind: 'details', loading: true, error: '', orderNumber: tx.orderNumber });
    try {
      const details = await fetchPaymentDetails(tx.actions.detailsToken, ctrl.signal);
      if (!ctrl.signal.aborted) {
        setModal({
          kind: 'details',
          loading: false,
          error: '',
          orderNumber: tx.orderNumber,
          data: details,
        });
      }
    } catch (e) {
      if (!ctrl.signal.aborted) {
        setModal({
          kind: 'details',
          loading: false,
          error: e instanceof Error ? e.message : 'Transaction details are currently unavailable.',
          orderNumber: tx.orderNumber,
        });
      }
    } finally {
      if (!ctrl.signal.aborted) setBusyOrderId(null);
    }
  }

  async function handleCheckStatus(tx: PaymentTransaction) {
    if (!tx.actions.statusToken) return;
    const ctrl = startActionAbort();
    setBusyOrderId(tx.id);
    setActionBanner('');
    setModal({ kind: 'status', loading: true, error: '', orderNumber: tx.orderNumber });
    try {
      const res = await fetchPaymentLiveStatus(tx.actions.statusToken, ctrl.signal);
      if (!ctrl.signal.aborted) {
        setModal({
          kind: 'status',
          loading: false,
          error: '',
          orderNumber: tx.orderNumber,
          data: res,
        });
      }
    } catch (e) {
      if (!ctrl.signal.aborted) {
        setModal({
          kind: 'status',
          loading: false,
          error: e instanceof Error ? e.message : 'Live payment status could not be retrieved.',
          orderNumber: tx.orderNumber,
        });
      }
    } finally {
      if (!ctrl.signal.aborted) setBusyOrderId(null);
    }
  }

  async function handleViewReceipt(tx: PaymentTransaction) {
    if (!tx.actions.receiptToken) return;
    const ctrl = startActionAbort();
    setBusyOrderId(tx.id);
    setActionBanner('');
    setModal({ kind: 'receipt', loading: true, error: '', orderNumber: tx.orderNumber });
    try {
      const res = await fetchPaymentReceipt(tx.actions.receiptToken, false, ctrl.signal);
      if (ctrl.signal.aborted) return;
      const objectUrl = URL.createObjectURL(res.blob);
      setModal({
        kind: 'receipt',
        loading: false,
        error: '',
        orderNumber: tx.orderNumber,
        contentType: res.contentType,
        objectUrl,
        filename: res.filename,
        htmlContent: res.textPreview,
      });
    } catch (e) {
      if (!ctrl.signal.aborted) {
        setModal({
          kind: 'receipt',
          loading: false,
          error: e instanceof Error ? e.message : 'Original fee receipt is currently unavailable.',
          orderNumber: tx.orderNumber,
        });
      }
    } finally {
      if (!ctrl.signal.aborted) setBusyOrderId(null);
    }
  }

  async function handleDownloadReceipt(tx: PaymentTransaction) {
    if (!tx.actions.receiptToken) return;
    const ctrl = startActionAbort();
    setBusyOrderId(tx.id);
    setActionBanner('');
    try {
      const res = await fetchPaymentReceipt(tx.actions.receiptToken, true, ctrl.signal);
      if (ctrl.signal.aborted) return;
      const url = URL.createObjectURL(res.blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = res.filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (e) {
      if (!ctrl.signal.aborted) {
        const msg =
          e instanceof PaymentsApiError || e instanceof Error
            ? e.message
            : 'Original fee receipt is currently unavailable.';
        setActionBanner(msg);
      }
    } finally {
      if (!ctrl.signal.aborted) setBusyOrderId(null);
    }
  }

  return (
    <div className="at-pay-page">
      <div className="at-page-intro">
        <div>
          <div className="at-section-label">
            <span className="at-label-dot" /> UNIVERSITY FEE LEDGER
          </div>
          <h1>My Fee Payments</h1>
          <p>
            Track your university fee transactions, payment status and receipts in one place.
          </p>
        </div>
        <div className="at-pay-header-actions">
          <button
            type="button"
            className="at-btn at-btn-ghost at-btn-sm"
            aria-pressed={amountsHidden}
            onClick={() => setAmountsHidden((h) => !h)}>
            {amountsHidden ? <Eye size={15} /> : <EyeOff size={15} />}
            {amountsHidden ? 'Show amounts' : 'Hide amounts'}
          </button>
          <button
            type="button"
            className="at-btn at-btn-primary at-btn-sm"
            disabled={loading}
            onClick={onRefresh}>
            <RefreshCw size={15} className={loading ? 'at-spin-icon' : ''} />
            {loading ? 'Refreshing…' : 'Refresh Payments'}
          </button>
        </div>
      </div>

      {actionBanner && (
        <div className="at-message at-message-error" role="alert">
          {actionBanner}
        </div>
      )}

      {loading && !data && (
        <div className="at-profile-stack">
          <LoadingSkeleton rows={5} variant="cards" label="Loading payment summary" />
          <LoadingSkeleton rows={4} variant="list" label="Loading transaction history" />
        </div>
      )}

      {error && !data && (
        <EmptyState
          icon={<AlertCircle size={22} />}
          tag={errorCode === 'UPSTREAM_LOGIN' ? 'Session Expired' : 'Payments Unavailable'}
          title="Unable to load payment history. Please try again."
          description={
            error !== 'Unable to load payment history. Please try again.'
              ? error
              : 'Could not retrieve verified fee payment records from KL ERP for this session.'
          }
          action={
            <button type="button" className="at-btn at-btn-primary at-btn-sm" onClick={onRefresh}>
              <RefreshCw size={15} /> Retry
            </button>
          }
        />
      )}

      {data && !data.complete && (
        <div className="at-profile-warn" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>
            <strong>Some transactions could not be loaded.</strong>{' '}
            {data.pagination.exceededMaxPages
              ? `Retrieved ${data.pagination.pagesFetched} of ${data.pagination.totalSourcePages} pages (limit ${data.pagination.maxPages}). Financial totals are marked incomplete until all pages finish loading.`
              : `Loaded ${data.records.length} of ${data.pagination.totalSourceItems} source records. Paid totals are withheld as incomplete.`}
          </span>
          <button type="button" className="at-btn at-btn-ghost at-btn-sm" onClick={onRefresh}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      )}

      {error && data && (
        <div className="at-message at-message-error" role="alert">
          Unable to load payment history. Please try again.
        </div>
      )}

      {data &&
      data.upstreamVerified &&
      data.confirmedNoRecords &&
      data.records.length === 0 ? (
        <EmptyState
          icon={<Receipt size={22} />}
          tag="Verified Ledger"
          title="No payment history found."
          description="Your KL ERP fee orders table currently confirms zero recorded payment orders."
          action={
            <button type="button" className="at-btn at-btn-ghost at-btn-sm" onClick={onRefresh}>
              <RefreshCw size={15} /> Refresh Payments
            </button>
          }
        />
      ) : (
        data && (
          <>
            {effectiveSummary && (
              <PaymentSummary summary={effectiveSummary} amountsHidden={amountsHidden} />
            )}

            <div className="at-pay-privacy-note">
              <ShieldCheck size={15} aria-hidden="true" />
              <span>
                Read-only ledger held in memory for this session only ({data.pagination.pagesFetched}{' '}
                source {data.pagination.pagesFetched === 1 ? 'page' : 'pages'} ·{' '}
                {data.records.length} unique{' '}
                {data.records.length === 1 ? 'order' : 'orders'}). Paid totals include confirmed
                successful transactions only; outstanding dues are not inferred.
              </span>
            </div>

            <PaymentFilters
              filters={filters}
              availableYears={data.availableYears}
              availableSemesters={data.availableSemesters}
              availableGateways={data.availableGateways}
              totalCount={data.records.length}
              filteredCount={filteredTransactions.length}
              onChange={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
              onReset={() => setFilters(DEFAULT_FILTERS)}
            />

            <TransactionHistory
              transactions={filteredTransactions}
              amountsHidden={amountsHidden}
              busyOrderId={busyOrderId}
              hasActiveFilters={hasActiveFilters}
              onResetFilters={() => setFilters(DEFAULT_FILTERS)}
              onViewDetails={(tx) => void handleViewDetails(tx)}
              onCheckStatus={(tx) => void handleCheckStatus(tx)}
              onViewReceipt={(tx) => void handleViewReceipt(tx)}
              onDownloadReceipt={(tx) => void handleDownloadReceipt(tx)}
            />
          </>
        )
      )}

      {modal && (
        <div
          className="at-pay-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Transaction ${modal.kind} for order ${maskSensitiveIdentifier(modal.orderNumber)}`}
          onClick={closeModal}>
          <div
            className="at-card at-pay-modal"
            data-receipt-viewer={modal.kind === 'receipt' ? 'true' : undefined}
            onClick={(e) => e.stopPropagation()}>
            <div className="at-pay-modal-head">
              <div>
                <strong>
                  {modal.kind === 'details'
                    ? 'Order Details'
                    : modal.kind === 'status'
                      ? 'Live Status of Order'
                      : 'Official Fee Receipt'}
                </strong>
                <small className="at-pay-mono">
                  Order {maskSensitiveIdentifier(modal.orderNumber)}
                </small>
              </div>
              <button
                type="button"
                className="at-top-icon-btn"
                aria-label="Close modal"
                onClick={closeModal}>
                <X size={16} />
              </button>
            </div>

            {modal.loading && (
              <div className="at-pay-modal-body">
                <LoadingSkeleton rows={3} variant="list" label="Loading verified ERP data" />
              </div>
            )}

            {!modal.loading && modal.error && (
              <div className="at-pay-modal-body">
                <div className="at-message at-message-error" role="alert">
                  {modal.error}
                </div>
              </div>
            )}

            {!modal.loading && !modal.error && modal.kind === 'details' && modal.data && (
              <div className="at-pay-modal-body">
                <div className="at-pay-modal-kv">
                  {modal.data.entries.map((entry, idx) => (
                    <div key={`${entry.label}-${idx}`} className="at-pay-modal-kv-row">
                      <span>{entry.label}</span>
                      <strong>{entry.value}</strong>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!modal.loading && !modal.error && modal.kind === 'status' && modal.data && (
              <div className="at-pay-modal-body">
                <div className="at-pay-modal-status-row">
                  <span>Verified ERP Status</span>
                  <PaymentStatusBadge
                    category={modal.data.statusCategory}
                    rawStatus={modal.data.rawStatus}
                    label={modal.data.statusLabel}
                  />
                </div>
                <div className="at-pay-modal-kv">
                  {modal.data.entries.map((entry, idx) => (
                    <div key={`${entry.label}-${idx}`} className="at-pay-modal-kv-row">
                      <span>{entry.label}</span>
                      <strong>{entry.value}</strong>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!modal.loading && !modal.error && modal.kind === 'receipt' && (
              <div className="at-pay-modal-body">
                {modal.objectUrl && (
                  <div className="at-pay-modal-receipt-actions">
                    <a
                      className="at-btn at-btn-primary at-btn-sm"
                      href={modal.objectUrl}
                      download={modal.filename || 'fee-receipt'}>
                      <Download size={14} /> Download Original Receipt
                    </a>
                  </div>
                )}
                {modal.htmlContent ? (
                  <iframe
                    title="Original ERP Fee Receipt"
                    className="at-pay-receipt-frame"
                    sandbox=""
                    srcDoc={modal.htmlContent}
                  />
                ) : modal.contentType?.includes('application/pdf') && modal.objectUrl ? (
                  <object
                    data={modal.objectUrl}
                    type="application/pdf"
                    className="at-pay-receipt-frame"
                    aria-label="Original ERP PDF Fee Receipt">
                    <p>
                      PDF preview is unavailable in this embedded viewer. Use Download Original
                      Receipt above.
                    </p>
                  </object>
                ) : modal.objectUrl ? (
                  <img
                    src={modal.objectUrl}
                    alt="Original ERP Fee Receipt"
                    className="at-pay-receipt-image"
                  />
                ) : null}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
