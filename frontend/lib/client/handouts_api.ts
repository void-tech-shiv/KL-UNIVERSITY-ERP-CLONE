'use client';

import { CACHE_FRESHNESS_MS, CACHE_RETENTION_MS } from './cache_policy';
import { fetchWithErpCache } from './erp_memory_cache';
import { dashboardJsonFetch, ErpClientError } from './sessionExpiry';
import type { HandoutDetail, HandoutsListResponse } from '../handouts_helpers_core.mjs';

export class HandoutsApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function fetchHandoutJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  try {
    return await dashboardJsonFetch<T>(
      path,
      { signal },
      'Unable to retrieve course handouts from ERP.',
    );
  } catch (err) {
    if (err instanceof ErpClientError) {
      throw new HandoutsApiError(err.message, err.status, err.code);
    }
    throw err;
  }
}

function isValidHandoutsListPayload(v: unknown): v is HandoutsListResponse {
  if (!v || typeof v !== 'object') return false;
  const o = v as Partial<HandoutsListResponse>;
  return (
    o.source === 'erp' &&
    typeof o.upstreamVerified === 'boolean' &&
    Array.isArray(o.years) &&
    Array.isArray(o.semesters) &&
    Array.isArray(o.courses)
  );
}

function isValidHandoutDetailPayload(v: unknown): v is HandoutDetail {
  if (!v || typeof v !== 'object') return false;
  const o = v as Partial<HandoutDetail>;
  return (
    o.source === 'erp' &&
    typeof o.upstreamVerified === 'boolean' &&
    typeof o.courseCode === 'string' &&
    Array.isArray(o.overviewRows)
  );
}

export async function fetchHandoutsList(
  query: { year?: string; semester?: string } = {},
  signal?: AbortSignal,
  forceRefresh = false,
): Promise<HandoutsListResponse> {
  const params = new URLSearchParams();
  if (query.year?.trim()) params.set('year', query.year.trim());
  if (query.semester?.trim()) params.set('semester', query.semester.trim());
  const qs = params.toString();

  return fetchWithErpCache<HandoutsListResponse>(
    `handouts:list:${qs}`,
    async (innerSignal) => {
      const data = await fetchHandoutJson<unknown>(
        '/api/erp/handouts' + (qs ? `?${qs}` : ''),
        innerSignal,
      );
      if (!isValidHandoutsListPayload(data)) {
        throw new HandoutsApiError('Course Handouts response format could not be verified.', 502);
      }
      return data;
    },
    {
      forceRefresh,
      staleTimeMs: CACHE_FRESHNESS_MS.handouts,
      maxAgeMs: CACHE_RETENTION_MS.handouts,
      signal,
    },
  );
}

export async function fetchHandoutDetail(
  detailToken: string,
  signal?: AbortSignal,
  forceRefresh = false,
): Promise<HandoutDetail> {
  const token = detailToken.trim();
  if (!token) {
    throw new HandoutsApiError('Handout detail token is missing.', 400, 'HANDOUT_TOKEN_INVALID');
  }
  const cacheKey = `handouts:detail:${token.slice(0, 48)}:${token.length}`;
  return fetchWithErpCache<HandoutDetail>(
    cacheKey,
    async (innerSignal) => {
      const qs = new URLSearchParams({ token }).toString();
      const data = await fetchHandoutJson<unknown>(`/api/erp/handouts/detail?${qs}`, innerSignal);
      if (!isValidHandoutDetailPayload(data)) {
        throw new HandoutsApiError('Course Handout detail response could not be verified.', 502);
      }
      return data;
    },
    {
      forceRefresh,
      staleTimeMs: CACHE_FRESHNESS_MS.handoutDetail,
      maxAgeMs: CACHE_RETENTION_MS.handoutDetail,
      signal,
    },
  );
}
