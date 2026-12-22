import type {
  HourlyOutpassDraft,
  MultiDayOutpassDraft,
  OutpassApprovalStatus,
  OutpassCapabilities,
  OutpassCategory,
  OutpassDailyEligibility,
  OutpassMealPreferences,
  OutpassRequest,
  OutpassScheduleStatus,
  OutpassSubmissionRequest,
  OutpassSubmissionResult,
  OutpassSummary,
} from './outpass_types';

export declare const DEFAULT_MAX_OUTPASS_PAGES: number;
export declare const ERP_OUTPASS_HOURLY_URL: string;
export declare const ERP_OUTPASS_LIST_URL: string;
export declare const DAILY_OUTPASS_LIMIT_MESSAGE: string;
export declare const NO_VALID_RETURN_TIME_MESSAGE: string;
export declare const OUTPASS_SUBMIT_CONFIRM_PROMPT: string;
export declare const OUTPASS_SUBMIT_SUCCESS_MESSAGE: string;

export declare function cleanOutpassText(value: unknown): string;
export declare function cleanNullableOutpassText(value: unknown): string | null;
export declare function resolveMaxOutpassPages(rawValue?: unknown): number;
export declare function parseOutpassDateIso(raw: unknown): string | null;
export declare function formatMinutes12h(totalMinutes: number): string;
export declare function formatMinutes24h(totalMinutes: number): string;
export declare function formatOutpassTime24h(raw: unknown): string;
export declare function formatOutpassDateTime24h(raw: unknown): string;
export declare function formatOutpassDateDisplay(isoDate: string): string;
export declare function parseOutpassDateTimeMs(
  dateOrDateTimeRaw: unknown,
  timeRaw?: string | null,
): number | null;
export declare function generateThirtyMinuteSlots(
  startHour?: number,
  endHour?: number,
  endMinute?: number,
): Array<{ minutes: number; label: string; value24: string }>;
export declare function getAvailableDepartureSlots(
  selectedDateIso?: string,
  nowMs?: number,
): Array<{ minutes: number; label: string; value24: string }>;
export declare function getAvailableReturnSlots(
  outMinutes: number,
): Array<{ minutes: number; label: string; value24: string }>;
export declare function resolveReturnTimeAfterOutChange(
  newOutTime: string,
  currentInTime: string,
): string;
export declare function formatDurationMinutes(totalMinutes: number): string | null;
export declare function normalizeOutpassApprovalStatus(
  rawApprovalStatus: unknown,
  rawCancellationStatus?: unknown,
): { status: OutpassApprovalStatus; label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' };
export declare function classifyOutpassSchedule(
  request: Partial<OutpassRequest>,
  nowMs?: number,
): { status: OutpassScheduleStatus; label: string };
export declare function findCurrentlyValidApprovedOutpass(
  requests: readonly OutpassRequest[],
  nowMs?: number,
): OutpassRequest | null;
export declare function validateHourlyOutpassDraft(
  draft: Partial<HourlyOutpassDraft>,
  nowMs?: number,
): {
  valid: boolean;
  errors: Partial<Record<'appliedDateIso' | 'outTime' | 'inTime' | 'reason', string>>;
  durationMinutes: number | null;
  durationLabel: string | null;
};
export declare function validateMultiDayOutpassDraft(
  draft: Partial<MultiDayOutpassDraft>,
  nowMs?: number,
): {
  valid: boolean;
  errors: Partial<
    Record<'departureDateIso' | 'departureTime' | 'returnDateIso' | 'returnTime' | 'reason', string>
  >;
  durationMinutes: number | null;
  durationLabel: string | null;
};
export declare function evaluateDailyOutpassEligibility(input: {
  targetDateIso?: string | null;
  targetEndDateIso?: string | null;
  historyRecords?: readonly OutpassRequest[];
  eligibilityVerified: boolean;
  ineligibleHostel?: boolean;
  upstreamBlockedMessage?: string | null;
}): OutpassDailyEligibility;
export declare function computeOutpassSummary(
  records: readonly OutpassRequest[],
  totalSourceItems?: number | null,
): OutpassSummary;
export declare function mergeOutpassPages(
  existingRecords: readonly OutpassRequest[],
  incomingRecords: readonly OutpassRequest[],
  maxStored?: number,
): { records: OutpassRequest[]; duplicatesRemoved: number };
export declare function filterAndSortOutpassRequests(
  records: readonly OutpassRequest[],
  filters?: {
    status?: OutpassApprovalStatus | 'all';
    category?: OutpassCategory | 'all';
    search?: string;
    dateFrom?: string;
    dateTo?: string;
    sortBy?: 'newest' | 'oldest';
  },
): OutpassRequest[];
export declare function createOutpassSubmissionKey(): string;
export declare function buildHourlyOutpassSubmissionPayload(
  input: unknown,
  nowMs?: number,
):
  | { ok: true; payload: OutpassSubmissionRequest; durationMinutes: number; durationLabel: string | null }
  | { ok: false; message: string; errors: Record<string, string> };
export declare function buildOutpassSubmissionPayload(
  input: unknown,
  nowMs?: number,
):
  | { ok: true; payload: OutpassSubmissionRequest; durationMinutes: number; durationLabel: string | null }
  | { ok: false; message: string; errors: Record<string, string> };

export type OutpassOverviewStatus = {
  kind: 'active' | 'upcoming' | 'pending' | 'none' | 'unavailable';
  title: string;
  subtitle: string;
  request: OutpassRequest | null;
  timingSummary: string | null;
  validityLabel: string | null;
  eligibilityBadge: { tone: 'success' | 'warning' | 'neutral'; label: string } | null;
};

export declare function evaluateOutpassOverviewStatus(input?: {
  requests?: readonly OutpassRequest[];
  historyAvailable?: boolean;
  eligibility?: OutpassDailyEligibility | null;
  nowMs?: number;
}): OutpassOverviewStatus;

export declare function getRecentOutpassRequests(
  requests: readonly OutpassRequest[],
  limit?: number,
): OutpassRequest[];
