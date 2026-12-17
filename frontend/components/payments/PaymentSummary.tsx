'use client';

import {
  CalendarCheck,
  CheckCircle2,
  Clock3,
  RotateCcw,
  Wallet,
  XCircle,
} from 'lucide-react';
import { formatMinorCurrency } from '../../lib/payments_helpers';
import type { PaymentSummaryStats } from '../../lib/payments_types';
import { StatCard } from '../StatCard';

export function PaymentSummary({
  summary,
  amountsHidden,
}: {
  summary: PaymentSummaryStats;
  amountsHidden: boolean;
}) {
  const maskText = '••••••';
  const complete = summary.isComplete;

  const formatMetric = (minor: number, currency: string) => {
    if (!complete) return 'Incomplete';
    if (amountsHidden) return maskText;
    return formatMinorCurrency(minor, currency);
  };

  const totalPaidValue = summary.hasMultipleCurrencies
    ? !complete
      ? 'Incomplete'
      : amountsHidden
        ? maskText
        : `${summary.currencies.length} currencies`
    : formatMetric(summary.totalPaidMinor, summary.primaryCurrency);

  const totalPaidMeta = !complete
    ? 'Total withheld until all pages load'
    : summary.hasMultipleCurrencies
      ? summary.currencies
          .filter((c) => c.successfulCount > 0 || c.totalPaidMinor > 0)
          .map((c) =>
            amountsHidden ? `${c.currency} ${maskText}` : formatMinorCurrency(c.totalPaidMinor, c.currency),
          )
          .join(' · ') || 'No successful transactions'
      : `Confirmed successful payments only`;

  const currentYearValue = summary.hasMultipleCurrencies
    ? !complete
      ? 'Incomplete'
      : amountsHidden
        ? maskText
        : summary.currencies
            .map((c) => formatMinorCurrency(c.currentAcademicYearPaidMinor, c.currency))
            .join(' · ')
    : formatMetric(summary.currentAcademicYearPaidMinor, summary.primaryCurrency);

  const currentYearMeta = !complete
    ? 'Incomplete retrieval'
    : summary.currentAcademicYearLabel
      ? `${summary.currentAcademicYearLabel} confirmed total`
      : 'Latest academic year recorded';

  return (
    <div className="at-pay-summary-wrap">
      <div className="at-pay-stats-grid">
        <StatCard
          tone="mint"
          icon={<Wallet size={20} />}
          value={totalPaidValue}
          label="Total Amount Paid"
          meta={totalPaidMeta}
        />
        <StatCard
          tone="lavender"
          icon={<CalendarCheck size={20} />}
          value={currentYearValue}
          label="Current Academic Year Paid"
          meta={currentYearMeta}
        />
        <StatCard
          tone="sky"
          icon={<CheckCircle2 size={20} />}
          value={summary.successfulCount}
          label="Successful Transactions"
          meta={`${summary.totalTransactions} total loaded orders`}
        />
        <StatCard
          tone="peach"
          icon={<Clock3 size={20} />}
          value={summary.pendingCount}
          label="Pending Transactions"
          meta={summary.pendingCount > 0 ? 'Awaiting confirmation' : 'No pending orders'}
        />
        <StatCard
          tone="peach"
          icon={<XCircle size={20} />}
          value={summary.failedOrAbortedCount}
          label="Failed / Aborted Transactions"
          alertBorder={summary.failedOrAbortedCount > 0}
          meta={`${summary.failedCount} failed · ${summary.abortedCount} aborted`}
        />
      </div>

      {summary.refundedCount > 0 && (
        <div className="at-pay-refund-strip" role="status">
          <RotateCcw size={15} aria-hidden="true" />
          <span>
            <strong>{summary.refundedCount}</strong> refunded transaction
            {summary.refundedCount === 1 ? '' : 's'} tracked separately (
            {complete
              ? amountsHidden
                ? maskText
                : summary.currencies
                    .filter((c) => c.refundedCount > 0)
                    .map((c) => formatMinorCurrency(c.refundedMinor, c.currency))
                    .join(' · ')
              : 'Incomplete'}
            ) — excluded from paid totals.
          </span>
        </div>
      )}
    </div>
  );
}
