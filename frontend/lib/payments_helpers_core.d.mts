import type {
  PaymentFilterState,
  PaymentStatusCategory,
  PaymentSummaryStats,
  PaymentTransaction,
} from './payments_types';

export declare const DEFAULT_MAX_PAYMENT_PAGES: number;

export declare function resolveMaxPaymentPages(rawValue?: string | number): number;

export declare function cleanPaymentText(value: unknown): string;

export declare function normalizeSafeMediaType(raw: string | null | undefined): string;

export declare function hasValidReceiptImageMagic(
  canonicalMime: string,
  bytes: Uint8Array,
): boolean;

export declare function normalizePaymentStatus(rawStatus: unknown): {
  category: PaymentStatusCategory;
  label: string;
  rawStatus: string;
};

export declare function normalizeCurrencyCode(rawCurrency: unknown): string;

export declare function parseMoneyMinorUnits(rawAmount: unknown): number | null;

export declare function formatMinorCurrency(
  minorUnits: number | null | undefined,
  currency?: string,
): string;

export declare function parseOrderDate(rawDate: unknown): {
  orderDateIso: string | null;
  orderTimestamp: number | null;
};

export declare function maskSensitiveIdentifier(value: unknown): string;

export declare function listPaymentFilterOptions(records: readonly PaymentTransaction[]): {
  availableYears: string[];
  availableSemesters: string[];
  availableGateways: string[];
  availableStatuses: PaymentStatusCategory[];
};

export declare function deduplicatePaymentTransactions(
  records: readonly PaymentTransaction[],
): {
  records: PaymentTransaction[];
  duplicateOrdersRemoved: number;
};

export declare function computePaymentStats(
  records: readonly PaymentTransaction[],
  preferredYear?: string,
  isComplete?: boolean,
): PaymentSummaryStats;

export declare function filterAndSortPayments(
  records: readonly PaymentTransaction[],
  filters?: Partial<PaymentFilterState>,
): PaymentTransaction[];
