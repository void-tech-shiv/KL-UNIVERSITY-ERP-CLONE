import { NextRequest, NextResponse } from 'next/server';
import {
  clearERPState,
  setERPState,
  testingEnabled,
  upstream,
} from '../../../../lib/server/erp';
import { classifyERPTransportError } from '../../../../lib/server/erp_transport';
import {
  computeProfileCourseStats,
  filterAndPaginateProfileCourses,
  listTermOptions,
  normalizeLtps,
  resolveCurrentTerm,
} from '../../../../lib/profile_helpers_core.mjs';
import {
  COURSES_PATH,
  courseStructureFingerprint,
  fetchAllCoursePages,
  ProfileUpstreamError,
  resolveMaxCoursePages,
} from '../../../../lib/server/erp_profile';
import {
  authorizeProfileRequest,
  PROFILE_RESPONSE_HEADERS,
} from '../../../../lib/server/erp_profile_auth';
import type { ProfileCoursesQuery } from '../../../../lib/profile_types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function parseCoursesQuery(request: NextRequest): {
  query: ProfileCoursesQuery;
  hasExplicitFilters: boolean;
} {
  const sp = request.nextUrl.searchParams;
  const search = (sp.get('search') || '').slice(0, 80);
  const rawYear = sp.get('academicYear');
  const rawSem = sp.get('semester');
  const rawLtps = (sp.get('ltps') || 'ALL').toUpperCase();
  const ltps = rawLtps === 'ALL' ? 'ALL' : normalizeLtps(rawLtps) ?? 'ALL';
  const page = Number(sp.get('page') || '1');
  const pageSize = Number(sp.get('pageSize') || '6');
  const hasExplicitFilters =
    sp.has('search') ||
    sp.has('academicYear') ||
    sp.has('semester') ||
    sp.has('ltps') ||
    sp.has('page') ||
    sp.has('pageSize');
  return {
    hasExplicitFilters,
    query: {
      search,
      academicYear: rawYear !== null ? rawYear.slice(0, 40) : undefined,
      semester: rawSem !== null ? rawSem.slice(0, 40) : undefined,
      ltps,
      page: Number.isInteger(page) && page >= 1 && page <= 100 ? page : 1,
      pageSize: Number.isInteger(pageSize) && pageSize >= 1 && pageSize <= 200 ? pageSize : 6,
    },
  };
}

/**
 * Authenticated student's complete aggregated courses across dynamic ERP pages (up to maxPages).
 * Rejects partial failures cleanly and computes statistics from the complete dataset.
 */
export async function GET(request: NextRequest) {
  const auth = await authorizeProfileRequest(request);
  if (!auth.ok) return auth.response;
  const { state } = auth;

  const { query, hasExplicitFilters } = parseCoursesQuery(request);
  const maxPages = resolveMaxCoursePages();
  let lastFetchedHtml = '';
  let lastUpstreamStatus = 0;

  try {
    const aggregated = await fetchAllCoursePages({
      authenticatedStudentId: state.studentId,
      maxPages,
      fetchPage: async (pageNumber: number, pagePath?: string) => {
        const path =
          pagePath && pagePath.startsWith('/index.php?r=')
            ? pagePath
            : COURSES_PATH + (pageNumber > 1 ? `&page=${pageNumber}` : '');
        const response = await upstream(path, state);
        lastUpstreamStatus = response.status;
        if (response.status >= 300 && response.status < 400) {
          const location = (response.headers.get('location') || '').toLowerCase();
          if (location.includes('site/login') || location.includes('login')) {
            throw new ProfileUpstreamError(
              'Your ERP session has expired. Please sign in again.',
              'UPSTREAM_LOGIN',
            );
          }
          throw new ProfileUpstreamError(
            `ERP redirected course page ${pageNumber} unexpectedly.`,
            pageNumber > 1 ? 'COURSES_PARTIAL_FAILURE' : 'UPSTREAM_TAB_UNVERIFIED',
          );
        }
        if (response.status === 401) {
          throw new ProfileUpstreamError(
            'Your ERP session has expired. Please sign in again.',
            'UPSTREAM_LOGIN',
          );
        }
        if (response.status === 403) {
          throw new ProfileUpstreamError(
            `Access to ERP courses page ${pageNumber} was denied (HTTP 403).`,
            pageNumber > 1 ? 'COURSES_PARTIAL_FAILURE' : 'UPSTREAM_TAB_UNVERIFIED',
            'CRS_FORBIDDEN',
          );
        }
        if (response.status !== 200) {
          throw new ProfileUpstreamError(
            `ERP course page ${pageNumber} returned HTTP ${response.status}.`,
            pageNumber > 1 ? 'COURSES_PARTIAL_FAILURE' : 'UPSTREAM_TAB_UNVERIFIED',
          );
        }
        const html = await response.text();
        lastFetchedHtml = html;
        return html;
      },
    });

    const allCourses = aggregated.records;
    const terms = listTermOptions(allCourses);
    const { currentAcademicYear, currentSemester } = resolveCurrentTerm(
      allCourses,
      query.academicYear,
      query.semester,
    );
    const stats = computeProfileCourseStats(allCourses, currentAcademicYear, currentSemester);
    const effectiveQuery: ProfileCoursesQuery = hasExplicitFilters
      ? {
          ...query,
          academicYear: query.academicYear ?? currentAcademicYear,
          semester: query.semester ?? currentSemester,
        }
      : {
          academicYear: 'all',
          semester: 'all',
          ltps: 'ALL',
          search: '',
          page: 1,
          pageSize: Math.max(allCourses.length, 50),
        };
    const paged = filterAndPaginateProfileCourses(allCourses, effectiveQuery);

    await setERPState(state);
    return NextResponse.json(
      {
        source: 'erp',
        upstreamVerified: true,
        currentAcademicYear,
        currentSemester,
        availableYears: terms.availableYears,
        availableSemesters: terms.availableSemesters,
        availableStudyYears: terms.availableStudyYears,
        stats,
        pagination: aggregated.pagination,
        ...paged,
      },
      { headers: PROFILE_RESPONSE_HEADERS },
    );
  } catch (err) {
    if (err instanceof ProfileUpstreamError) {
      if (err.code === 'UPSTREAM_LOGIN') {
        await clearERPState();
        return NextResponse.json(
          {
            error: 'ERP session expired. Please sign in again.',
            code: 'UPSTREAM_LOGIN',
            upstreamVerified: false,
          },
          { status: 401, headers: PROFILE_RESPONSE_HEADERS },
        );
      }
      if (err.code === 'UPSTREAM_ACCOUNT_MISMATCH') {
        await clearERPState();
        return NextResponse.json(
          {
            error: 'Course response belongs to another ERP account.',
            code: 'UPSTREAM_ACCOUNT_MISMATCH',
            upstreamVerified: false,
          },
          { status: 502, headers: PROFILE_RESPONSE_HEADERS },
        );
      }
      await setERPState(state);
      if (err.code === 'COURSES_PARTIAL_FAILURE') {
        return NextResponse.json(
          {
            error: err.message,
            code: 'COURSES_PARTIAL_FAILURE',
            upstreamVerified: false,
          },
          { status: 502, headers: PROFILE_RESPONSE_HEADERS },
        );
      }
      const code =
        err.diagnosticCode ||
        (lastUpstreamStatus === 403
          ? 'CRS_HTTP_403'
          : lastUpstreamStatus >= 300 && lastUpstreamStatus < 400
            ? 'CRS_REDIRECT'
            : err.code);
      if (testingEnabled && process.env.NODE_ENV !== 'production' && lastFetchedHtml) {
        console.warn('[profile/courses]', code, courseStructureFingerprint(lastFetchedHtml));
      }
      return NextResponse.json(
        {
          error: err.message,
          code,
          upstreamVerified: false,
        },
        { status: 502, headers: PROFILE_RESPONSE_HEADERS },
      );
    }

    await setERPState(state);
    const kind = classifyERPTransportError(err);
    const error =
      kind === 'timeout'
        ? 'KL ERP courses request timed out. Please try again.'
        : 'Could not reach KL ERP to load registered courses.';
    return NextResponse.json(
      {
        error,
        code: kind === 'timeout' ? 'CRS_TIMEOUT' : 'CRS_UPSTREAM_ERROR',
        upstreamVerified: false,
      },
      { status: 502, headers: PROFILE_RESPONSE_HEADERS },
    );
  }
}
