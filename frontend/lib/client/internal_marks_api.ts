import { CACHE_FRESHNESS_MS, CACHE_RETENTION_MS } from './cache_policy';
import { dashboardJsonFetch, ErpClientError } from './sessionExpiry';
import { fetchWithErpCache } from './erp_memory_cache';
import type {
  AssessmentDetailView,
  InternalMarksResponse,
  InternalMarksTermsResponse,
} from '../internal_marks_types';

export class InternalMarksApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function fetchMarksJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  try {
    return await dashboardJsonFetch<T>(
      path,
      { signal },
      'Unable to retrieve internal marks from ERP.',
    );
  } catch (err) {
    if (err instanceof ErpClientError) {
      throw new InternalMarksApiError(err.message, err.status, err.code);
    }
    throw err;
  }
}

function isValidTermsPayload(v: unknown): v is InternalMarksTermsResponse {
  if (!v || typeof v !== 'object') return false;
  const o = v as Partial<InternalMarksTermsResponse>;
  return (
    o.source === 'erp' &&
    typeof o.upstreamVerified === 'boolean' &&
    Array.isArray(o.years) &&
    Array.isArray(o.semesters)
  );
}

function isValidInternalMarksPayload(v: unknown): v is InternalMarksResponse {
  if (!v || typeof v !== 'object') return false;
  const o = v as Partial<InternalMarksResponse>;
  return (
    (o.source === 'erp' || o.source === 'imported-report') &&
    typeof o.upstreamVerified === 'boolean' &&
    typeof o.reportState === 'string' &&
    Array.isArray(o.courses) &&
    Boolean(o.summary && typeof o.summary.totalSubjects === 'number')
  );
}

export async function fetchInternalMarksTerms(
  signal?: AbortSignal,
  forceRefresh = false,
): Promise<InternalMarksTermsResponse> {
  return fetchWithErpCache<InternalMarksTermsResponse>(
    'internal-marks:terms',
    async (innerSignal) => {
      const data = await fetchMarksJson<unknown>('/api/erp/internal-marks/terms', innerSignal);
      if (!isValidTermsPayload(data)) {
        throw new InternalMarksApiError('Course Internals academic terms could not be verified.', 502);
      }
      return data;
    },
    {
      forceRefresh,
      staleTimeMs: CACHE_FRESHNESS_MS.timetableTerms,
      maxAgeMs: CACHE_RETENTION_MS.timetableTerms,
      signal,
    },
  );
}

function isValidAssessmentDetailPayload(v: unknown): v is AssessmentDetailView {
  if (!v || typeof v !== 'object') return false;
  const o = v as Partial<AssessmentDetailView>;
  return (
    (o.source === 'erp' || o.source === 'imported-report') &&
    typeof o.upstreamVerified === 'boolean' &&
    (o.detailState === 'available' ||
      o.detailState === 'pending' ||
      o.detailState === 'not_published' ||
      o.detailState === 'unavailable') &&
    typeof o.courseCode === 'string' &&
    Array.isArray(o.questions)
  );
}

export async function fetchInternalMarksComponentDetail(
  detailToken: string,
  signal?: AbortSignal,
  forceRefresh = false,
): Promise<AssessmentDetailView> {
  const token = detailToken.trim();
  if (!token) {
    throw new InternalMarksApiError('Assessment detail token is missing.', 400, 'IM_DETAIL_TOKEN_INVALID');
  }
  const cacheKey = `internal-marks:detail:${token.slice(0, 48)}:${token.length}`;
  return fetchWithErpCache<AssessmentDetailView>(
    cacheKey,
    async (innerSignal) => {
      const qs = new URLSearchParams({ token }).toString();
      const data = await fetchMarksJson<unknown>(`/api/erp/internal-marks/detail?${qs}`, innerSignal);
      if (!isValidAssessmentDetailPayload(data)) {
        throw new InternalMarksApiError('Assessment detail response could not be verified.', 502);
      }
      return data;
    },
    {
      forceRefresh,
      staleTimeMs: CACHE_FRESHNESS_MS.internalMarks,
      maxAgeMs: CACHE_RETENTION_MS.internalMarks,
      signal,
    },
  );
}

export async function fetchInternalMarksReport(
  query: { year?: string; semester?: string } = {},
  signal?: AbortSignal,
  forceRefresh = false,
): Promise<InternalMarksResponse> {
  const params = new URLSearchParams();
  if (query.year?.trim()) params.set('year', query.year.trim());
  if (query.semester?.trim()) params.set('semester', query.semester.trim());
  const qs = params.toString();
  return fetchWithErpCache<InternalMarksResponse>(
    `internal-marks:report:${qs}`,
    async (innerSignal) => {
      const data = await fetchMarksJson<unknown>(
        '/api/erp/internal-marks' + (qs ? '?' + qs : ''),
        innerSignal,
      );
      if (!isValidInternalMarksPayload(data)) {
        throw new InternalMarksApiError('Course Internals response format could not be verified.', 502);
      }
      return data;
    },
    {
      forceRefresh,
      staleTimeMs: CACHE_FRESHNESS_MS.internalMarks,
      maxAgeMs: CACHE_RETENTION_MS.internalMarks,
      signal,
    },
  );
}
