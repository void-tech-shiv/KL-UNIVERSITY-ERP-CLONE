import { dashboardFetch } from './sessionExpiry';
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
      throw new InternalMarksApiError(
        'Your ERP session has expired. Please sign in again.',
        401,
        code || 'UPSTREAM_LOGIN',
      );
    }
    const msg =
      typeof obj.error === 'string' && obj.error
        ? obj.error
        : 'Unable to retrieve internal marks from ERP.';
    throw new InternalMarksApiError(msg, response.status, code);
  }
  return payload as T;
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
    { forceRefresh, staleTimeMs: 5 * 60_000, maxAgeMs: 15 * 60_000, signal },
  );
}

function isValidAssessmentDetailPayload(v: unknown): v is AssessmentDetailView {
  if (!v || typeof v !== 'object') return false;
  const o = v as Partial<AssessmentDetailView>;
  return (
    (o.source === 'erp' || o.source === 'imported-report') &&
    typeof o.upstreamVerified === 'boolean' &&
    (o.detailState === 'available' || o.detailState === 'not_published' || o.detailState === 'unavailable') &&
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
    { forceRefresh, staleTimeMs: 5 * 60_000, maxAgeMs: 15 * 60_000, signal },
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
    { forceRefresh, staleTimeMs: 2 * 60_000, maxAgeMs: 10 * 60_000, signal },
  );
}
