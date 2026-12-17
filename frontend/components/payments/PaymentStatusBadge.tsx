'use client';

import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  HelpCircle,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type { PaymentStatusCategory } from '../../lib/payments_types';

export function PaymentStatusBadge({
  category,
  rawStatus,
  label,
}: {
  category: PaymentStatusCategory;
  rawStatus: string;
  label?: string;
}) {
  const display = category === 'unknown' ? rawStatus || 'Unknown' : label || rawStatus;

  switch (category) {
    case 'success':
      return (
        <span className="at-pay-badge at-pay-badge--success">
          <CheckCircle2 size={13} aria-hidden="true" />
          <span>{display}</span>
        </span>
      );
    case 'pending':
      return (
        <span className="at-pay-badge at-pay-badge--pending">
          <Clock3 size={13} aria-hidden="true" />
          <span>{display}</span>
        </span>
      );
    case 'failed':
      return (
        <span className="at-pay-badge at-pay-badge--failed">
          <AlertCircle size={13} aria-hidden="true" />
          <span>{display}</span>
        </span>
      );
    case 'abort':
      return (
        <span className="at-pay-badge at-pay-badge--abort">
          <XCircle size={13} aria-hidden="true" />
          <span>{display}</span>
        </span>
      );
    case 'refunded':
      return (
        <span className="at-pay-badge at-pay-badge--refunded">
          <RotateCcw size={13} aria-hidden="true" />
          <span>{display}</span>
        </span>
      );
    default:
      return (
        <span className="at-pay-badge at-pay-badge--unknown" title={`ERP status: ${rawStatus}`}>
          <HelpCircle size={13} aria-hidden="true" />
          <span>{display}</span>
        </span>
      );
  }
}
