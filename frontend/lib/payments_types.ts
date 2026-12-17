export type PaymentStatusCategory =
  | 'success'
  | 'pending'
  | 'failed'
  | 'abort'
  | 'refunded'
  | 'unknown';

export type PaymentActionAvailability = {
  hasDetailsLabel: boolean;
  detailsToken?: string;
  hasStatusLabel: boolean;
  statusToken?: string;
  hasReceiptLabel: boolean;
  receiptToken?: string;
};

export type PaymentTransaction = {
  id: string;
  serialNo: string;
  orderNumber: string;
  academicYear: string;
  semester: string;
  studyYear: string;
  head: string;
  subHead: string;
  gatewayName: string;
  currency: string;
  amountRaw: string;
  amountMinor: number | null;
  orderDate: string;
  orderDateIso: string | null;
  orderTimestamp: number | null;
  rawStatus: string;
  statusCategory: PaymentStatusCategory;
  statusLabel: string;
  gatewayRefNo: string;
  actions: PaymentActionAvailability;
};

export type CurrencyPaymentSummary = {
  currency: string;
  totalPaidMinor: number;
  currentAcademicYearPaidMinor: number;
  refundedMinor: number;
  successfulCount: number;
  refundedCount: number;
};

export type PaymentSummaryStats = {
  isComplete: boolean;
  primaryCurrency: string;
  hasMultipleCurrencies: boolean;
  currencies: CurrencyPaymentSummary[];
  totalPaidMinor: number;
  currentAcademicYearPaidMinor: number;
  refundedMinor: number;
  currentAcademicYearLabel: string;
  totalTransactions: number;
  successfulCount: number;
  pendingCount: number;
  failedCount: number;
  abortedCount: number;
  failedOrAbortedCount: number;
  refundedCount: number;
  unknownCount: number;
};

export type PaymentPaginationMeta = {
  pagesFetched: number;
  totalSourcePages: number;
  maxPages: number;
  totalSourceItems: number;
  duplicateOrdersRemoved: number;
  exceededMaxPages: boolean;
  incomplete: boolean;
  failedPage?: number;
};

export type PaymentsResponse = {
  source: 'erp';
  upstreamVerified: true;
  complete: boolean;
  confirmedNoRecords: boolean;
  partialError?: string;
  currentAcademicYear: string;
  availableYears: string[];
  availableSemesters: string[];
  availableStatuses: PaymentStatusCategory[];
  availableGateways: string[];
  actionCapabilities: {
    detailsVerified: boolean;
    statusVerified: boolean;
    receiptVerified: boolean;
  };
  summary: PaymentSummaryStats | null;
  pagination: PaymentPaginationMeta;
  records: PaymentTransaction[];
};

export type PaymentSortOption = 'newest' | 'oldest' | 'highest' | 'lowest';

export type PaymentFilterState = {
  search: string;
  academicYear: string;
  semester: string;
  status: 'all' | PaymentStatusCategory;
  gateway: string;
  dateFrom: string;
  dateTo: string;
  sortBy: PaymentSortOption;
};

export type PaymentActionDetailEntry = {
  label: string;
  value: string;
};

export type PaymentDetailsResponse = {
  source: 'erp';
  upstreamVerified: true;
  orderNumber: string;
  title: string;
  entries: PaymentActionDetailEntry[];
};

export type PaymentLiveStatusResponse = {
  source: 'erp';
  upstreamVerified: true;
  orderNumber: string;
  rawStatus: string;
  statusCategory: PaymentStatusCategory;
  statusLabel: string;
  entries: PaymentActionDetailEntry[];
  checkedAt: string;
};

export type PaymentWorkspaceState = {
  studentId: string;
  data: PaymentsResponse | null;
  loading: boolean;
  error: string;
  errorCode: string;
  nonce: number;
};
