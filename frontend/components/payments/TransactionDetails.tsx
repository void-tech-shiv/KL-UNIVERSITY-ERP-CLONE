'use client';

import { useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  ReceiptText,
} from 'lucide-react';
import { formatMinorCurrency, maskSensitiveIdentifier } from '../../lib/payments_helpers';
import type { PaymentTransaction } from '../../lib/payments_types';
import { PaymentStatusBadge } from './PaymentStatusBadge';

function SensitiveIdCell({
  label,
  value,
  copyAriaLabel,
}: {
  label: string;
  value: string;
  copyAriaLabel: string;
}) {
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const hasRealValue =
    Boolean(value) && value !== 'Not provided' && value !== '—' && value !== '-';

  async function handleCopy() {
    if (!hasRealValue) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* Clipboard access may be restricted. */
    }
  }

  return (
    <div className="at-pay-detail-field">
      <span className="at-pay-detail-label">{label}</span>
      <div className="at-pay-sensitive-val">
        <strong className="at-pay-mono">
          {!hasRealValue ? 'Not provided' : revealed ? value : maskSensitiveIdentifier(value)}
        </strong>
        {hasRealValue && (
          <div className="at-pay-id-actions">
            <button
              type="button"
              className="at-pay-mini-btn"
              aria-label={revealed ? `Hide ${label}` : `Reveal ${label}`}
              title={revealed ? `Hide ${label}` : `Reveal ${label}`}
              onClick={() => setRevealed((r) => !r)}>
              {revealed ? <EyeOff size={13} /> : <Eye size={13} />}
            </button>
            <button
              type="button"
              className="at-pay-mini-btn"
              aria-label={copyAriaLabel}
              title={copied ? 'Copied' : `Copy ${label}`}
              onClick={() => void handleCopy()}>
              {copied ? <Check size={13} /> : <Copy size={13} />}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function TransactionDetails({
  tx,
  amountsHidden,
  busyOrderId,
  onViewDetails,
  onCheckStatus,
  onViewReceipt,
  onDownloadReceipt,
}: {
  tx: PaymentTransaction;
  amountsHidden: boolean;
  busyOrderId: string | null;
  onViewDetails: (tx: PaymentTransaction) => void;
  onCheckStatus: (tx: PaymentTransaction) => void;
  onViewReceipt: (tx: PaymentTransaction) => void;
  onDownloadReceipt: (tx: PaymentTransaction) => void;
}) {
  const formattedAmount = amountsHidden
    ? '••••••'
    : tx.amountMinor !== null
      ? formatMinorCurrency(tx.amountMinor, tx.currency)
      : tx.amountRaw;

  const isActionBusy = busyOrderId === tx.id;
  const hasDetailsAction = Boolean(tx.actions.detailsToken);
  const hasStatusAction = Boolean(tx.actions.statusToken);
  const hasReceiptAction = Boolean(tx.actions.receiptToken);
  const anyVerifiedAction = hasDetailsAction || hasStatusAction || hasReceiptAction;

  return (
    <div className="at-pay-details-drawer">
      <div className="at-pay-details-grid">
        <SensitiveIdCell
          label="Complete Order Number"
          value={tx.orderNumber}
          copyAriaLabel="Copy complete order number"
        />
        <SensitiveIdCell
          label="Gateway Reference No"
          value={tx.gatewayRefNo}
          copyAriaLabel="Copy gateway reference number"
        />
        <div className="at-pay-detail-field">
          <span className="at-pay-detail-label">Academic Year</span>
          <strong>{tx.academicYear}</strong>
        </div>
        <div className="at-pay-detail-field">
          <span className="at-pay-detail-label">Semester</span>
          <strong>{tx.semester}</strong>
        </div>
        <div className="at-pay-detail-field">
          <span className="at-pay-detail-label">Study Year</span>
          <strong>{tx.studyYear}</strong>
        </div>
        <div className="at-pay-detail-field">
          <span className="at-pay-detail-label">Head</span>
          <strong>{tx.head}</strong>
        </div>
        <div className="at-pay-detail-field">
          <span className="at-pay-detail-label">Sub Head</span>
          <strong>{tx.subHead}</strong>
        </div>
        <div className="at-pay-detail-field">
          <span className="at-pay-detail-label">Currency & Amount</span>
          <strong>
            {tx.currency} · {formattedAmount}
          </strong>
        </div>
        <div className="at-pay-detail-field">
          <span className="at-pay-detail-label">Gateway Name</span>
          <strong>{tx.gatewayName}</strong>
        </div>
        <div className="at-pay-detail-field">
          <span className="at-pay-detail-label">Order Date</span>
          <strong>{tx.orderDate}</strong>
        </div>
        <div className="at-pay-detail-field">
          <span className="at-pay-detail-label">Payment Status</span>
          <div>
            <PaymentStatusBadge
              category={tx.statusCategory}
              rawStatus={tx.rawStatus}
              label={tx.statusLabel}
            />
          </div>
        </div>
      </div>

      {anyVerifiedAction && (
        <div className="at-pay-action-bar">
          {hasDetailsAction && (
            <button
              type="button"
              className="at-btn at-btn-ghost at-btn-sm"
              disabled={isActionBusy}
              onClick={() => onViewDetails(tx)}>
              <FileText size={14} /> Details
            </button>
          )}
          {hasStatusAction && (
            <button
              type="button"
              className="at-btn at-btn-ghost at-btn-sm"
              disabled={isActionBusy}
              onClick={() => onCheckStatus(tx)}>
              <Activity size={14} /> Live Status of Order
            </button>
          )}
          {hasReceiptAction && (
            <>
              <button
                type="button"
                className="at-btn at-btn-primary at-btn-sm"
                disabled={isActionBusy}
                onClick={() => onViewReceipt(tx)}>
                <ReceiptText size={14} /> View Fee receipt
              </button>
              <button
                type="button"
                className="at-btn at-btn-ghost at-btn-sm"
                disabled={isActionBusy}
                onClick={() => onDownloadReceipt(tx)}>
                <Download size={14} /> Download receipt
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
