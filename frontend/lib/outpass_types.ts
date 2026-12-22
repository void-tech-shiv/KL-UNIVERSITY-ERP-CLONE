export type OutpassApprovalStatus = 'approved' | 'pending' | 'rejected' | 'cancelled' | 'unknown';
export type OutpassScheduleStatus = 'upcoming' | 'currently_valid' | 'past' | 'unavailable';
export type OutpassCategory = 'hourly' | 'multiday' | 'unknown';
export type MealPreferenceValue = 'required' | 'not_required';

export type OutpassMealPreferences = {
  breakfast: MealPreferenceValue;
  lunch: MealPreferenceValue;
  snack: MealPreferenceValue;
  dinner: MealPreferenceValue;
};

export type OutpassRequest = {
  requestId: string;
  studentId: string | null;
  outingDate: string;
  outingDateIso: string | null;
  outTime: string | null;
  inTime: string | null;
  outDateTime: string | null;
  inDateTime: string | null;
  outDateIso: string | null;
  inDateIso: string | null;
  outTimestampMs: number | null;
  inTimestampMs: number | null;
  reason: string;
  assignedProfile: string | null;
  wardenId: string | null;
  wardenName: string | null;
  approvalStatus: OutpassApprovalStatus;
  approvalLabel: string;
  rawApprovalStatus: string | null;
  approvedBy: string | null;
  cancellationStatus: string | null;
  cancelledAt: string | null;
  outingCategory: OutpassCategory;
  durationMinutes: number | null;
  durationLabel: string | null;
  hasViewDetailsAction: boolean;
  meals?: Partial<OutpassMealPreferences> | null;
};

export type OutpassSummary = {
  totalLoaded: number;
  totalKnown: number;
  isPartial: boolean;
  approved: number;
  pending: number;
  rejected: number;
  cancelled: number;
  unknown: number;
};

export type OutpassCapabilities = {
  applyHoursUrl: string;
  applyDaysPortalUrl: string;
  directSubmissionVerified: boolean;
  departureTimes?: string[];
  returnTimes?: string[];
  directMultiDaySubmissionVerified: boolean;
  directCancellationVerified: boolean;
  directDetailsEndpointVerified: boolean;
};

export type OutpassHistoryPageResponse = {
  source: 'erp';
  upstreamVerified: true;
  confirmedNoRecords: boolean;
  studentIdMasked: string;
  currentPage: number;
  totalPages: number;
  totalItems: number;
  perPage: number;
  hasNextPage: boolean;
  nextPage: number | null;
  maxPages: number;
  exceededMaxPages: boolean;
  duplicatesRemoved: number;
  records: OutpassRequest[];
  capabilities: OutpassCapabilities;
};

export type OutpassEligibilityApiResponse = {
  source: 'erp';
  upstreamVerified: true;
  checkedAtMs: number;
  targetDateIso: string;
  upstreamFormAvailable: boolean;
  ineligibleHostel: boolean;
  upstreamMessage: string | null;
  recentRecords: OutpassRequest[];
  paginationTotalItems: number;
  capabilities?: OutpassCapabilities;
};

export type OutpassSubmissionRequest = {
  appliedDateIso: string;
  outTime: string;
  inTime: string;
  reason: string;
  submissionKey: string;
} & (
  | { category: 'hourly'; meals: OutpassMealPreferences }
  | { category: 'multiday'; returnDateIso: string }
);

export type OutpassSubmissionResult = {
  submitted: boolean;
  source: 'erp';
  upstreamVerified: boolean;
  requestId: string | null;
  approvalStatus: OutpassApprovalStatus;
  approvalLabel: string;
  message: string;
  appliedDateIso: string;
  outTime: string;
  inTime: string;
  durationLabel: string | null;
  createdRequest?: OutpassRequest | null;
};

export type OutpassDailyEligibility = {
  status: 'eligible' | 'blocked_existing' | 'blocked_upstream' | 'ineligible' | 'error';
  canApply: boolean;
  targetDateIso: string | null;
  targetEndDateIso: string | null;
  message: string;
  blockingRequest: OutpassRequest | null;
};

export type HourlyOutpassDraft = {
  appliedDateIso: string;
  outTime: string;
  inTime: string;
  reason: string;
  meals: OutpassMealPreferences;
};

export type MultiDayOutpassDraft = {
  departureDateIso: string;
  departureTime: string;
  returnDateIso: string;
  returnTime: string;
  reason: string;
  meals: OutpassMealPreferences;
};

export type OutpassSubView = 'dashboard' | 'apply-hours' | 'apply-days' | 'history' | 'details';
