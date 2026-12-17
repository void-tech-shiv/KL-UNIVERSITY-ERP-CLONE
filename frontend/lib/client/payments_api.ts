import { dashboardFetch } from './sessionExpiry';
import { fetchWithErpCache } from './erp_memory_cache';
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

async function fetchPaymentJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await dashboardFetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
  });
  const payload: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
    const code = typeof obj.code === 'string' ? obj.code : undefined;
    if (response.status === 401) {
      throw new PaymentsApiError(
        'Your ERP session has expired. Please sign in again.',
        401,
        code || 'UPSTREAM_LOGIN',
      );
    }
    const msg =
      typeof obj.error === 'string' && obj.error
        ? obj.error
        : 'Unable to load payment history. Please try again.';
    throw new PaymentsApiError(msg, response.status, code);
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
    { forceRefresh, staleTimeMs: 2 * 60_000, maxAgeMs: 10 * 60_000, signal },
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
  const response = await dashboardFetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
  });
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
