import { CACHE_FRESHNESS_MS, CACHE_RETENTION_MS } from './cache_policy';
import { fetchPublicFeatureFlags } from './cloud_sync';
import { fetchWithErpCache, invalidateErpMemoryPrefix } from './erp_memory_cache';
import { dashboardFetch } from './sessionExpiry';
import { mergeOutpassPages } from '../outpass_helpers_core.mjs';
import type {
  OutpassEligibilityApiResponse,
  OutpassHistoryPageResponse,
  OutpassRequest,
  OutpassSubmissionRequest,
  OutpassSubmissionResult,
} from '../outpass_types';

export class OutpassApiError extends Error {
  status: number;
  code?: string;
  uncertain?: boolean;
  fallbackUrl?: string;
  constructor(
    message: string,
    status: number,
    code?: string,
    extra: { uncertain?: boolean; fallbackUrl?: string } = {},
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.uncertain = extra.uncertain;
    this.fallbackUrl = extra.fallbackUrl;
  }
}

export function classifyOutpassClientError(
  err: unknown,
  callerAborted: boolean,
): OutpassApiError | null {
  if (callerAborted) return null;
  if (err instanceof OutpassApiError) return err;
  if (err instanceof DOMException && err.name === 'AbortError') {
    return new OutpassApiError(
      'Request timed out while contacting University ERP. Please retry.',
      504,
      'OUTPASS_TIMEOUT',
    );
  }
  if (err instanceof Error) {
    if (err.name === 'AbortError') {
      return new OutpassApiError(
        'Request timed out while contacting University ERP. Please retry.',
        504,
        'OUTPASS_TIMEOUT',
      );
    }
    if (
      err.name === 'TypeError' ||
      /failed to fetch|load failed|networkerror|network request failed/i.test(err.message)
    ) {
      return new OutpassApiError(
        'Network connection failed while loading hostel outpass data. Check your internet connection and retry.',
        0,
        'NETWORK_ERROR',
      );
    }
  }
  return new OutpassApiError(
    'Unable to reach the server right now. Please try again.',
    0,
    'NETWORK_ERROR',
  );
}

// Check before returning a cached result too. The API independently enforces the flag.
async function requireOutpass() {
  const { flags } = await fetchPublicFeatureFlags();
  if (flags.hostel_outpass !== true) {
    throw new OutpassApiError('Hostel Outpass is temporarily disabled.', 503, 'HOSTEL_OUTPASS_DISABLED');
  }
}

async function fetchOutpassJson<T>(path: string, signal?: AbortSignal): Promise<T> {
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
    const classified = classifyOutpassClientError(err, Boolean(signal?.aborted));
    if (!classified) throw err;
    throw classified;
  }

  const payload: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
    const code = typeof obj.code === 'string' ? obj.code : undefined;
    const serverMsg = typeof obj.error === 'string' && obj.error ? obj.error : '';

    if (response.status === 401) {
      throw new OutpassApiError(
        serverMsg || 'Your ERP session has expired. Please sign in again.',
        401,
        code || 'UPSTREAM_LOGIN',
      );
    }
    if (response.status === 403) {
      throw new OutpassApiError(
        serverMsg || 'Access to hostel outpass records was denied by University ERP.',
        403,
        code || 'OUTPASS_FORBIDDEN',
      );
    }
    if (response.status === 429) {
      throw new OutpassApiError(
        serverMsg || 'Too many outpass requests right now. Please wait a moment and retry.',
        429,
        code || 'RATE_LIMITED',
      );
    }
    if (response.status === 504) {
      throw new OutpassApiError(
        serverMsg || 'University ERP took too long to respond. Please retry.',
        504,
        code || 'OUTPASS_TIMEOUT',
      );
    }
    throw new OutpassApiError(
      serverMsg || `Unable to load outpass data (HTTP ${response.status}).`,
      response.status,
      code,
    );
  }
  return payload as T;
}

export async function fetchOutpassHistoryPage(
  page = 1,
  options: { signal?: AbortSignal; forceRefresh?: boolean } = {},
): Promise<OutpassHistoryPageResponse> {
  await requireOutpass();
  const cacheKey = `erp:outpass:page:${page}`;
  if (options.forceRefresh) {
    invalidateErpMemoryPrefix('erp:outpass:page:');
  }
  return fetchWithErpCache<OutpassHistoryPageResponse>(
    cacheKey,
    (cacheSignal) =>
      fetchOutpassJson<OutpassHistoryPageResponse>(
        `/api/erp/outpass?page=${encodeURIComponent(String(page))}`,
        cacheSignal,
      ),
    {
      staleTimeMs: CACHE_FRESHNESS_MS.outpass,
      maxAgeMs: CACHE_RETENTION_MS.outpass,
      forceRefresh: options.forceRefresh,
      signal: options.signal,
    },
  );
}

export type OutpassAllPagesProgress = {
  records: OutpassRequest[];
  currentPage: number;
  totalPages: number;
  totalItems: number;
  exceededMaxPages: boolean;
  partialError: string | null;
  done: boolean;
};

/**
 * Automatically fetches all available outpass history pages (up to configured maxPages)
 * using bounded concurrency (2 concurrent page requests) and session-scoped caching.
 * Preserves already-verified pages if any background page fails.
 */
export async function fetchAllOutpassHistoryPages(options: {
  signal?: AbortSignal;
  forceRefresh?: boolean;
  concurrency?: number;
  onProgress?: (progress: OutpassAllPagesProgress) => void;
} = {}): Promise<OutpassAllPagesProgress> {
  const page1 = await fetchOutpassHistoryPage(1, {
    signal: options.signal,
    forceRefresh: options.forceRefresh,
  });
  let mergedRecords = mergeOutpassPages([], page1.records).records;
  const maxTargetPages = Math.max(1, Math.min(page1.totalPages || 1, page1.maxPages || 10));
  const initialProgress: OutpassAllPagesProgress = {
    records: mergedRecords,
    currentPage: page1.currentPage,
    totalPages: page1.totalPages,
    totalItems: page1.totalItems,
    exceededMaxPages: page1.exceededMaxPages,
    partialError: null,
    done: maxTargetPages <= 1 && !page1.hasNextPage,
  };
  options.onProgress?.(initialProgress);

  if (options.signal?.aborted || initialProgress.done) {
    return initialProgress;
  }

  const remainingPages: number[] = [];
  for (let p = 2; p <= maxTargetPages; p += 1) {
    remainingPages.push(p);
  }
  const concurrency = Math.max(1, Math.min(2, options.concurrency ?? 2));
  let lastPage = page1.currentPage;
  let partialError: string | null = null;
  let failedCount = 0;

  for (let i = 0; i < remainingPages.length; i += concurrency) {
    if (options.signal?.aborted) break;
    const batch = remainingPages.slice(i, i + concurrency);
    const settled = await Promise.allSettled(
      batch.map((p) => fetchOutpassHistoryPage(p, { signal: options.signal })),
    );
    if (options.signal?.aborted) break;

    for (const res of settled) {
      if (res.status === 'fulfilled') {
        mergedRecords = mergeOutpassPages(mergedRecords, res.value.records).records;
        lastPage = Math.max(lastPage, res.value.currentPage);
      } else {
        failedCount += 1;
        partialError =
          res.reason instanceof Error
            ? res.reason.message
            : 'Some outpass history pages could not be refreshed.';
      }
    }

    const doneNow = i + concurrency >= remainingPages.length;
    options.onProgress?.({
      records: mergedRecords,
      currentPage: lastPage,
      totalPages: page1.totalPages,
      totalItems: page1.totalItems,
      exceededMaxPages: page1.exceededMaxPages,
      partialError: failedCount > 0 ? partialError : null,
      done: doneNow,
    });
  }

  return {
    records: mergedRecords,
    currentPage: lastPage,
    totalPages: page1.totalPages,
    totalItems: page1.totalItems,
    exceededMaxPages: page1.exceededMaxPages,
    partialError: failedCount > 0 ? partialError : null,
    done: true,
  };
}

export async function fetchOutpassEligibility(
  dateIso: string,
  options: { signal?: AbortSignal; forceRefresh?: boolean } = {},
): Promise<OutpassEligibilityApiResponse> {
  await requireOutpass();
  const cacheKey = `erp:outpass:elig:${dateIso}`;
  if (options.forceRefresh) {
    invalidateErpMemoryPrefix('erp:outpass:elig:');
  }
  return fetchWithErpCache<OutpassEligibilityApiResponse>(
    cacheKey,
    (cacheSignal) =>
      fetchOutpassJson<OutpassEligibilityApiResponse>(
        `/api/erp/outpass/eligibility?date=${encodeURIComponent(dateIso)}`,
        cacheSignal,
      ),
    {
      staleTimeMs: 60_000, // Keep eligibility tight (1 min)
      maxAgeMs: CACHE_RETENTION_MS.outpass,
      forceRefresh: options.forceRefresh,
      signal: options.signal,
    },
  );
}

/**
 * Submit a local or home outing request once with session + CSRF verification.
 * Never automatically retries uncertain POST failures to avoid duplicate submissions.
 */
export async function submitHourlyOutpassRequest(
  payload: OutpassSubmissionRequest,
  csrfToken: string,
  signal?: AbortSignal,
): Promise<OutpassSubmissionResult> {
  await requireOutpass();
  let response: Response;
  try {
    response = await dashboardFetch(
      '/api/erp/outpass/submit',
      {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          'X-Attendly-CSRF': csrfToken,
        },
        body: JSON.stringify(payload),
        signal,
      },
      { confirmSessionOn401: true },
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new OutpassApiError(
        'Submission timed out while contacting University ERP. Check Request History before submitting again.',
        504,
        'OUTPASS_SUBMIT_TIMEOUT',
        { uncertain: true },
      );
    }
    throw new OutpassApiError(
      'Network error during submission. Check Request History before submitting again.',
      0,
      'NETWORK_ERROR',
      { uncertain: true },
    );
  }

  const data: unknown = await response.json().catch(() => ({}));
  const obj = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  const code = typeof obj.code === 'string' ? obj.code : undefined;
  const serverMsg = typeof obj.error === 'string' ? obj.error : '';
  const uncertain = obj.uncertain === true || (response.status >= 500 && !code);
  const fallbackUrl = typeof obj.fallbackUrl === 'string' ? obj.fallbackUrl : undefined;

  if (!response.ok) {
    throw new OutpassApiError(
      serverMsg || `Unable to submit outpass request (HTTP ${response.status}).`,
      response.status,
      code,
      { uncertain, fallbackUrl },
    );
  }

  invalidateErpMemoryPrefix('erp:outpass:');
  if (obj.submitted !== true || obj.upstreamVerified !== true || obj.source !== 'erp') {
    throw new OutpassApiError('Check Request History before sending another request.', 502,
      'OUTPASS_CONFIRMATION_INCOMPLETE', { uncertain: true });
  }
  return data as OutpassSubmissionResult;
}
