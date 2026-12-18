import { CACHE_FRESHNESS_MS, CACHE_RETENTION_MS } from './cache_policy';
import { dashboardJsonFetch, ErpClientError } from './sessionExpiry';
import { clearErpMemoryCache, fetchWithErpCache } from './erp_memory_cache';
import type {
  DisciplineResponse,
  ProfileCoursesQuery,
  ProfileCoursesResponse,
  ProfileResponse,
} from '../profile_types';

export class ProfileApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function fetchProfileJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  try {
    return await dashboardJsonFetch<T>(path, { signal }, 'Could not load profile data.');
  } catch (err) {
    if (err instanceof ErpClientError) {
      throw new ProfileApiError(err.message, err.status, err.code);
    }
    throw err;
  }
}

function isValidProfilePayload(v: unknown): v is ProfileResponse {
  if (!v || typeof v !== 'object') return false;
  const o = v as Partial<ProfileResponse>;
  if ((o.source !== 'erp' && o.source !== 'dev-mock') || typeof o.upstreamVerified !== 'boolean') {
    return false;
  }
  const p = o.profile as Partial<ProfileResponse['profile']> | undefined;
  return Boolean(
    p &&
      typeof p === 'object' &&
      typeof p.universityId === 'string' &&
      p.universityId.length > 0 &&
      (p.photoUrl === null || typeof p.photoUrl === 'string') &&
      (p.fullName === null || typeof p.fullName === 'string') &&
      (p.email === null || typeof p.email === 'string') &&
      (p.dateOfBirth === null || typeof p.dateOfBirth === 'string') &&
      (p.admissionDate === null || typeof p.admissionDate === 'string'),
  );
}

function isValidDisciplinePayload(v: unknown): v is DisciplineResponse {
  if (!v || typeof v !== 'object') return false;
  const o = v as Partial<DisciplineResponse>;
  return (
    (o.source === 'erp' || o.source === 'dev-mock') &&
    typeof o.upstreamVerified === 'boolean' &&
    typeof o.confirmedNoRecords === 'boolean' &&
    Array.isArray(o.records) &&
    o.records.every(
      (r) =>
        r &&
        typeof r === 'object' &&
        typeof r.id === 'string' &&
        typeof r.incidentDescription === 'string' &&
        typeof r.academicYear === 'string' &&
        typeof r.punishmentDescription === 'string' &&
        (r.suspensionStartDate === null || typeof r.suspensionStartDate === 'string') &&
        (r.suspensionEndDate === null || typeof r.suspensionEndDate === 'string'),
    )
  );
}

function isValidCoursesPayload(v: unknown): v is ProfileCoursesResponse {
  if (!v || typeof v !== 'object') return false;
  const o = v as Partial<ProfileCoursesResponse>;
  return (
    (o.source === 'erp' || o.source === 'dev-mock') &&
    typeof o.upstreamVerified === 'boolean' &&
    typeof o.currentAcademicYear === 'string' &&
    typeof o.currentSemester === 'string' &&
    Array.isArray(o.availableYears) &&
    Array.isArray(o.availableSemesters) &&
    Boolean(o.stats && typeof o.stats.totalUniqueCourses === 'number') &&
    Boolean(o.pagination && typeof o.pagination.pagesFetched === 'number') &&
    Array.isArray(o.courses) &&
    Array.isArray(o.groups) &&
    typeof o.page === 'number' &&
    typeof o.totalPages === 'number'
  );
}

export async function fetchProfileOverview(
  signal?: AbortSignal,
  forceRefresh = false,
): Promise<ProfileResponse> {
  return fetchWithErpCache<ProfileResponse>(
    'profile:overview',
    async (internalSignal) => {
      const data = await fetchProfileJson<unknown>('/api/profile', internalSignal);
      if (!isValidProfilePayload(data)) {
        throw new ProfileApiError('Unexpected profile response format.', 502);
      }
      return data;
    },
    {
      forceRefresh,
      staleTimeMs: CACHE_FRESHNESS_MS.profile,
      maxAgeMs: CACHE_RETENTION_MS.profile,
      signal,
    },
  );
}

export async function fetchProfileDiscipline(
  signal?: AbortSignal,
  forceRefresh = false,
): Promise<DisciplineResponse> {
  return fetchWithErpCache<DisciplineResponse>(
    'profile:discipline',
    async (internalSignal) => {
      const data = await fetchProfileJson<unknown>('/api/profile/discipline', internalSignal);
      if (!isValidDisciplinePayload(data)) {
        throw new ProfileApiError('Unexpected discipline response format.', 502);
      }
      return data;
    },
    {
      forceRefresh,
      staleTimeMs: CACHE_FRESHNESS_MS.discipline,
      maxAgeMs: CACHE_RETENTION_MS.discipline,
      signal,
    },
  );
}

export async function fetchProfileCourses(
  query: ProfileCoursesQuery = {},
  signal?: AbortSignal,
  forceRefresh = false,
): Promise<ProfileCoursesResponse> {
  const params = new URLSearchParams();
  if (query.search?.trim()) params.set('search', query.search.trim());
  if (query.academicYear) params.set('academicYear', query.academicYear);
  if (query.semester) params.set('semester', query.semester);
  if (query.ltps && query.ltps !== 'ALL') params.set('ltps', query.ltps);
  if (query.page && query.page >= 1) params.set('page', String(query.page));
  if (query.pageSize && query.pageSize >= 1) params.set('pageSize', String(query.pageSize));
  const qs = params.toString();
  return fetchWithErpCache<ProfileCoursesResponse>(
    `profile:courses:${qs}`,
    async (internalSignal) => {
      const data = await fetchProfileJson<unknown>(
        '/api/profile/courses' + (qs ? '?' + qs : ''),
        internalSignal,
      );
      if (!isValidCoursesPayload(data)) {
        throw new ProfileApiError('Unexpected profile courses response format.', 502);
      }
      return data;
    },
    {
      forceRefresh,
      staleTimeMs: CACHE_FRESHNESS_MS.courses,
      maxAgeMs: CACHE_RETENTION_MS.courses,
      signal,
    },
  );
}

export function clearProfileSessionMemory() {
  // Profile, discipline and registered course state lives strictly in memory
  // and is wiped immediately on logout, session expiration, or account switching.
  clearErpMemoryCache();
}
