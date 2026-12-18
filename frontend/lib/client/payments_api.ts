import { CACHE_FRESHNESS_MS, CACHE_RETENTION_MS } from './cache_policy';
import { dashboardFetch } from './sessionExpiry';
import { fetchWithErpCache } from './erp_memory_cache';
import type { FeeStructureReport } from '../fee_structure_types';
import type {
  PaymentDetailsResponse,
  PaymentLiveStatusResponse,
  PaymentsResponse,
} from '../payments_types';

export class PaymentsApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function classifyClientFetchError(
  err: unknown,
  callerAborted: boolean,
): PaymentsApiError | null {
  if (callerAborted) return null;
  if (err instanceof PaymentsApiError) return err;
  if (err instanceof DOMException && err.name === 'AbortError') {
    return new PaymentsApiError(
      'Request timed out while loading fee details. Please retry.',
      504,
      'FEE_TIMEOUT',
    );
  }
  if (err instanceof Error) {
    if (err.name === 'AbortError') {
      return new PaymentsApiError(
        'Request timed out while loading fee details. Please retry.',
        504,
        'FEE_TIMEOUT',
      );
    }
    if (
      err.name === 'TypeError' ||
      /failed to fetch|load failed|networkerror|network request failed/i.test(err.message)
    ) {
      return new PaymentsApiError(
        'Network connection failed while loading fee data. Check your internet connection and retry.',
        0,
        'NETWORK_ERROR',
      );
    }
  }
  return new PaymentsApiError(
    'Unable to reach the server right now. Please try again.',
    0,
    'NETWORK_ERROR',
  );
}

async function fetchPaymentJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await dashboardFetch(
      path,
      {
        credentials: 'same-origin',
        cache: 'no-store',
        signal,
      },
      { confirmSessionOn401: true },
    );
  } catch (err) {
    const classified = classifyClientFetchError(err, Boolean(signal?.aborted));
    if (!classified) throw err;
    throw classified;
  }

  const payload: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
    const code = typeof obj.code === 'string' ? obj.code : undefined;
    const serverMsg = typeof obj.error === 'string' && obj.error ? obj.error : '';

    if (response.status === 401) {
      if (code === 'UPSTREAM_LOGIN') {
        throw new PaymentsApiError(
          serverMsg || 'Your ERP session has expired. Please sign in again.',
          401,
          'UPSTREAM_LOGIN',
        );
      }
      throw new PaymentsApiError(
        serverMsg || 'Could not authorize this fee request right now. Please retry.',
        401,
        code || 'FEE_AUTH_UNCONFIRMED',
      );
    }
    if (response.status === 403) {
      throw new PaymentsApiError(
        serverMsg || 'Access to this fee information was denied by University ERP.',
        403,
        code || 'FEE_FORBIDDEN',
      );
    }
    if (response.status === 429) {
      throw new PaymentsApiError(
        serverMsg || 'Too many requests to University ERP right now. Please wait and retry.',
        429,
        code || 'FEE_RATE_LIMITED',
      );
    }
    if (response.status === 504) {
      throw new PaymentsApiError(
        serverMsg || 'University ERP took too long to respond. Please retry.',
        504,
        code || 'FEE_TIMEOUT',
      );
    }
    if (response.status >= 500) {
      throw new PaymentsApiError(
        serverMsg || `University ERP service is temporarily unavailable (HTTP ${response.status}).`,
        response.status,
        code || 'FEE_UPSTREAM_5XX',
      );
    }
    throw new PaymentsApiError(
      serverMsg || 'Unable to load payment information. Please try again.',
      response.status,
      code,
    );
  }
  return payload as T;
}

function isValidPaymentsPayload(v: unknown): v is PaymentsResponse {
  if (!v || typeof v !== 'object') return false;
  const o = v as Partial<PaymentsResponse>;
  return (
    o.source === 'erp' &&
    o.upstreamVerified === true &&
    typeof o.complete === 'boolean' &&
    typeof o.confirmedNoRecords === 'boolean' &&
    Array.isArray(o.availableYears) &&
    Array.isArray(o.availableSemesters) &&
    Array.isArray(o.availableGateways) &&
    Boolean(o.pagination && typeof o.pagination.pagesFetched === 'number') &&
    Array.isArray(o.records)
  );
}

export async function fetchPaymentsHistory(
  preferredYear = '',
  signal?: AbortSignal,
  forceRefresh = false,
): Promise<PaymentsResponse> {
  const normalizedYear = preferredYear.trim();
  const qs = normalizedYear ? `?preferredYear=${encodeURIComponent(normalizedYear)}` : '';
  return fetchWithErpCache<PaymentsResponse>(
    `payments:history:${normalizedYear}`,
    async (internalSignal) => {
      const data = await fetchPaymentJson<unknown>(`/api/erp/payments${qs}`, internalSignal);
      if (!isValidPaymentsPayload(data)) {
        throw new PaymentsApiError('Unable to load payment history. Please try again.', 502);
      }
      return data;
    },
    {
      forceRefresh,
      staleTimeMs: CACHE_FRESHNESS_MS.feePayments,
      maxAgeMs: CACHE_RETENTION_MS.feePayments,
      signal,
    },
  );
}

export async function fetchPaymentDetails(
  token: string,
  signal?: AbortSignal,
): Promise<PaymentDetailsResponse> {
  const data = await fetchPaymentJson<PaymentDetailsResponse>(
    `/api/erp/payments/details?token=${encodeURIComponent(token)}`,
    signal,
  );
  if (!data || data.source !== 'erp' || data.upstreamVerified !== true || !Array.isArray(data.entries)) {
    throw new PaymentsApiError('Transaction details could not be verified.', 502);
  }
  return data;
}

export async function fetchPaymentLiveStatus(
  token: string,
  signal?: AbortSignal,
): Promise<PaymentLiveStatusResponse> {
  const data = await fetchPaymentJson<PaymentLiveStatusResponse>(
    `/api/erp/payments/status?token=${encodeURIComponent(token)}`,
    signal,
  );
  if (!data || data.source !== 'erp' || data.upstreamVerified !== true || typeof data.statusCategory !== 'string') {
    throw new PaymentsApiError('Live payment status could not be verified.', 502);
  }
  return data;
}

export async function fetchPaymentReceipt(
  token: string,
  download = false,
  signal?: AbortSignal,
): Promise<{ blob: Blob; contentType: string; filename: string; textPreview?: string }> {
  const url = `/api/erp/payments/receipt?token=${encodeURIComponent(token)}${download ? '&download=1' : ''}`;
  let response: Response;
  try {
    response = await dashboardFetch(
      url,
      {
        credentials: 'same-origin',
        cache: 'no-store',
        signal,
      },
      { confirmSessionOn401: true },
    );
  } catch (err) {
    const classified = classifyClientFetchError(err, Boolean(signal?.aborted));
    if (!classified) throw err;
    throw classified;
  }
  if (!response.ok) {
    const errPayload: unknown = await response.json().catch(() => ({}));
    const obj =
      errPayload && typeof errPayload === 'object' ? (errPayload as Record<string, unknown>) : {};
    if (response.status === 401) {
      throw new PaymentsApiError('Your ERP session has expired. Please sign in again.', 401);
    }
    throw new PaymentsApiError(
      typeof obj.error === 'string' && obj.error
        ? obj.error
        : 'Original fee receipt is currently unavailable.',
      response.status,
      typeof obj.code === 'string' ? obj.code : undefined,
    );
  }
  const contentType = (response.headers.get('content-type') || 'application/octet-stream').toLowerCase();
  const disposition = response.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/i);
  const filename = match ? match[1] : 'fee-receipt';
  const blob = await response.blob();
  const textPreview = contentType.includes('text/html') ? await blob.text() : undefined;
  return { blob, contentType, filename, textPreview };
}

function isValidFeeStructurePayload(v: unknown): v is FeeStructureReport {
  if (!v || typeof v !== 'object') return false;
  const o = v as Partial<FeeStructureReport>;
  return (
    (o.source === 'erp' || o.source === 'imported-report') &&
    typeof o.upstreamVerified === 'boolean' &&
    Array.isArray(o.overallDues) &&
    Array.isArray(o.semesterFees) &&
    Array.isArray(o.hostelFees) &&
    Array.isArray(o.transportFees) &&
    Array.isArray(o.fines) &&
    Boolean(o.summary)
  );
}

export async function fetchFeeStructure(
  signal?: AbortSignal,
  forceRefresh = false,
): Promise<FeeStructureReport> {
  return fetchWithErpCache<FeeStructureReport>(
    'payments:fee-structure',
    async (internalSignal) => {
      const data = await fetchPaymentJson<unknown>('/api/erp/fee-structure', internalSignal);
      if (!isValidFeeStructurePayload(data)) {
        throw new PaymentsApiError('Unable to verify fee structure report from ERP.', 502);
      }
      return data;
    },
    {
      forceRefresh,
      staleTimeMs: CACHE_FRESHNESS_MS.feeStructure,
      maxAgeMs: CACHE_RETENTION_MS.feeStructure,
      signal,
    },
  );
}
