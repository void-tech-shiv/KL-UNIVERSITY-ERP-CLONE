import { NextRequest, NextResponse } from 'next/server';
import {
  clearERPState,
  fail,
  getERPState,
  setERPState,
  testingEnabled,
  upstream,
  UpstreamResilienceError,
} from '../../../../lib/server/erp';
import { isFeatureFlagEnabled } from '../../../../lib/server/cloud_v8.mjs';
import {
  HANDOUTS_LIST_POST_PATH,
  HANDOUTS_PATH,
  HandoutsUpstreamError,
  parseHandoutsFormHtml,
  parseHandoutsListHtml,
} from '../../../../lib/server/erp_handouts';
import { classifyERPTransportError } from '../../../../lib/server/erp_transport';
import { withObservedRequest } from '../../../../lib/server/observability';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PRIVATE_HEADERS = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
} as const;

const FORBIDDEN_ID_PARAMS = ['studentId', 'universityId', 'id', 'userId'];

export async function GET(request: NextRequest) {
  return withObservedRequest(async () => {
    if (!testingEnabled) {
      return fail('Private ERP testing is unavailable', 503);
    }
    if (!(await isFeatureFlagEnabled('course_handouts'))) {
      return NextResponse.json(
        { error: 'Course Handouts module is temporarily disabled.', code: 'COURSE_HANDOUTS_DISABLED' },
        { status: 503, headers: PRIVATE_HEADERS },
      );
    }
    for (const param of FORBIDDEN_ID_PARAMS) {
      if (request.nextUrl.searchParams.has(param)) {
        return fail('Arbitrary student identifiers are not permitted', 400);
      }
    }

    const state = await getERPState();
    if (!state || state.phase !== 'authenticated' || !state.studentId) {
      return fail('ERP session expired', 401);
    }

    const requestedYear = (request.nextUrl.searchParams.get('year') || '').trim();
    const requestedSemester = (request.nextUrl.searchParams.get('semester') || '').trim();
    if (requestedYear.length > 40 || requestedSemester.length > 40) {
      return fail('Invalid academic term parameters', 400);
    }

    try {
      const formRes = await upstream(HANDOUTS_PATH, state);
      if (formRes.status >= 300 && formRes.status < 400) {
        const loc = (formRes.headers.get('location') || '').toLowerCase();
        if (/site\/login|site%2flogin|\/login\b/.test(loc)) {
          await clearERPState();
          return NextResponse.json(
            { error: 'ERP session expired. Please sign in again.', code: 'UPSTREAM_LOGIN' },
            { status: 401, headers: PRIVATE_HEADERS },
          );
        }
        return NextResponse.json(
          { error: 'Course Handouts redirected unexpectedly from ERP.', code: 'HANDOUTS_REDIRECT' },
          { status: 502, headers: PRIVATE_HEADERS },
        );
      }
      if (formRes.status === 401) {
        await clearERPState();
        return NextResponse.json(
          { error: 'ERP session expired. Please sign in again.', code: 'UPSTREAM_LOGIN' },
          { status: 401, headers: PRIVATE_HEADERS },
        );
      }
      if (formRes.status !== 200) {
        return NextResponse.json(
          { error: 'Course Handouts page is temporarily unavailable from ERP.', code: 'HANDOUTS_HTTP_ERROR' },
          { status: 502, headers: PRIVATE_HEADERS },
        );
      }

      const formHtml = await formRes.text();
      const form = parseHandoutsFormHtml(formHtml);

      const defaultYear =
        form.years.find((y) => y.selected) || form.years[0];
      const defaultSem =
        form.semesters.find((s) => s.selected) || form.semesters[0];

      const matchedYear = requestedYear
        ? form.years.find((y) => y.value === requestedYear || y.label === requestedYear)
        : defaultYear;
      const matchedSem = requestedSemester
        ? form.semesters.find(
            (s) =>
              s.value === requestedSemester ||
              s.label.toLowerCase() === requestedSemester.toLowerCase(),
          )
        : defaultSem;

      if (!matchedYear || !matchedSem) {
        return NextResponse.json(
          { error: 'Selected academic year or semester is not available in Course Handouts.', code: 'HANDOUTS_INVALID_TERM' },
          { status: 400, headers: PRIVATE_HEADERS },
        );
      }

      const body = new URLSearchParams({
        ...(form.csrfToken ? { _csrf: form.csrfToken } : {}),
        [form.yearFieldName]: matchedYear.value,
        [form.semesterFieldName]: matchedSem.value,
      });

      const listRes = await upstream(HANDOUTS_LIST_POST_PATH, state, 'POST', body, {
        erpCsrfToken: form.csrfToken || undefined,
      });

      if (listRes.status >= 300 && listRes.status < 400) {
        const loc = (listRes.headers.get('location') || '').toLowerCase();
        if (/site\/login|site%2flogin|\/login\b/.test(loc)) {
          await clearERPState();
          return NextResponse.json(
            { error: 'ERP session expired. Please sign in again.', code: 'UPSTREAM_LOGIN' },
            { status: 401, headers: PRIVATE_HEADERS },
          );
        }
        return NextResponse.json(
          { error: 'Course Handouts list redirected unexpectedly from ERP.', code: 'HANDOUTS_REDIRECT' },
          { status: 502, headers: PRIVATE_HEADERS },
        );
      }
      if (listRes.status !== 200) {
        return NextResponse.json(
          { error: 'Could not retrieve Course Handouts list from ERP.', code: 'HANDOUTS_HTTP_ERROR' },
          { status: 502, headers: PRIVATE_HEADERS },
        );
      }

      const listHtml = await listRes.text();
      const courses = parseHandoutsListHtml(listHtml, state.studentId, {
        academicYear: matchedYear.label,
        semester: matchedSem.label,
      });

      await setERPState(state);
      return NextResponse.json(
        {
          source: 'erp',
          upstreamVerified: true,
          academicYear: matchedYear.label,
          semester: matchedSem.label,
          years: form.years.map(({ value, label }) => ({ value, label })),
          semesters: form.semesters.map(({ value, label }) => ({ value, label })),
          courses,
        },
        { headers: PRIVATE_HEADERS },
      );
    } catch (error) {
      if (error instanceof UpstreamResilienceError) {
        return NextResponse.json(
          { error: error.message, code: error.code },
          {
            status: error.status,
            headers: { ...PRIVATE_HEADERS, 'Retry-After': String(error.retryAfterSec) },
          },
        );
      }
      if (error instanceof HandoutsUpstreamError) {
        return NextResponse.json(
          { error: error.message, code: error.code },
          { status: error.status, headers: PRIVATE_HEADERS },
        );
      }
      const transport = classifyERPTransportError(error);
      return NextResponse.json(
        {
          error:
            transport === 'timeout'
              ? 'University ERP took too long to load Course Handouts.'
              : 'Unable to retrieve Course Handouts from ERP.',
          code: transport === 'timeout' ? 'HANDOUTS_TIMEOUT' : 'HANDOUTS_UPSTREAM_ERROR',
        },
        { status: transport === 'timeout' ? 504 : 502, headers: PRIVATE_HEADERS },
      );
    }
  });
}
