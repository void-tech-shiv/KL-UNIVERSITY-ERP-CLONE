import { NextRequest, NextResponse } from 'next/server';
import { fail, getERPState, setERPState, testingEnabled, upstream, UpstreamResilienceError } from '../../../../lib/server/erp';
import { isFeatureFlagEnabled } from '../../../../lib/server/cloud_v8.mjs';
import {
  INTERNAL_MARKS_PATH,
  INTERNAL_MARKS_ROUTE,
  InternalMarksUpstreamError,
  parseInternalMarksHtml,
  parseInternalMarksTermsHtml,
} from '../../../../lib/server/erp_internal_marks';
import { classifyERPTransportError } from '../../../../lib/server/erp_transport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PRIVATE_HEADERS = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
} as const;

const FORBIDDEN_ID_PARAMS = ['studentId', 'universityId', 'id', 'userId'];

/**
 * Authenticated, read-only retrieval of student Course Internals from the verified
 * KL University ERP page (`studentinfo/studentendexamresult/getstudentinternalmarks`).
 */
export async function GET(request: NextRequest) {
  if (!testingEnabled) {
    return fail('Private ERP testing is unavailable', 503);
  }
  if (!(await isFeatureFlagEnabled('internal_marks_beta'))) {
    return NextResponse.json(
      { error: 'Internal Marks is currently disabled.', code: 'INTERNAL_MARKS_DISABLED' },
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
    // Always fetch the verified Course Internals document first within the student's ERP cookie jar.
    const initialResponse = await upstream(INTERNAL_MARKS_PATH, state);
    if (initialResponse.status >= 300 && initialResponse.status < 400) {
      const loc = (initialResponse.headers.get('location') || '').toLowerCase();
      if (/site\/login|site%2flogin|\/login\b/.test(loc)) {
        return NextResponse.json(
          { error: 'ERP session expired. Please sign in again.', code: 'UPSTREAM_LOGIN' },
          { status: 401, headers: PRIVATE_HEADERS },
        );
      }
      return NextResponse.json(
        { error: 'Course Internals redirected unexpectedly from ERP.', code: 'IM_REDIRECT' },
        { status: 502, headers: PRIVATE_HEADERS },
      );
    }
    if (initialResponse.status === 401) {
      return NextResponse.json(
        { error: 'ERP session expired. Please sign in again.', code: 'UPSTREAM_LOGIN' },
        { status: 401, headers: PRIVATE_HEADERS },
      );
    }
    if (initialResponse.status !== 200) {
      return NextResponse.json(
        { error: 'Course Internals page is temporarily unavailable from ERP.', code: 'IM_HTTP_ERROR' },
        { status: 502, headers: PRIVATE_HEADERS },
      );
    }

    const initialHtml = await initialResponse.text();
    let resultHtml = initialHtml;
    let resolvedYearLabel = '';
    let resolvedSemLabel = '';

    // Inspect selectable terms on the verified page when specific year/semester values are requested.
    if (requestedYear || requestedSemester) {
      const form = parseInternalMarksTermsHtml(initialHtml);
      const matchedYear = requestedYear
        ? form.years.find((y) => y.value === requestedYear || y.label === requestedYear)
        : form.years[0];
      const matchedSem = requestedSemester
        ? form.semesters.find(
            (s) => s.value === requestedSemester || s.label.toLowerCase() === requestedSemester.toLowerCase(),
          )
        : form.semesters[0];

      if (!matchedYear || !matchedSem) {
        return NextResponse.json(
          { error: 'Selected academic year or semester is not available in Course Internals.', code: 'IM_INVALID_TERM' },
          { status: 400, headers: PRIVATE_HEADERS },
        );
      }

      resolvedYearLabel = matchedYear.label;
      resolvedSemLabel = matchedSem.label;

      if (form.yearFieldName && form.semesterFieldName) {
        if (form.method === 'post' && form.csrfToken) {
          const body = new URLSearchParams({
            _csrf: form.csrfToken,
            [form.yearFieldName]: matchedYear.value,
            [form.semesterFieldName]: matchedSem.value,
          });
          const postRes = await upstream(INTERNAL_MARKS_PATH, state, 'POST', body, {
            erpCsrfToken: form.csrfToken,
          });
          if (postRes.status >= 300 && postRes.status < 400) {
            return NextResponse.json(
              { error: 'ERP session expired. Please sign in again.', code: 'UPSTREAM_LOGIN' },
              { status: 401, headers: PRIVATE_HEADERS },
            );
          }
          if (postRes.status !== 200) {
            return NextResponse.json(
              { error: 'Could not query selected Course Internals term from ERP.', code: 'IM_HTTP_ERROR' },
              { status: 502, headers: PRIVATE_HEADERS },
            );
          }
          resultHtml = await postRes.text();
        } else {
          const params = new URLSearchParams({
            r: INTERNAL_MARKS_ROUTE,
            [form.yearFieldName]: matchedYear.value,
            [form.semesterFieldName]: matchedSem.value,
          });
          const getRes = await upstream('/index.php?' + params.toString(), state);
          if (getRes.status >= 300 && getRes.status < 400) {
            return NextResponse.json(
              { error: 'ERP session expired. Please sign in again.', code: 'UPSTREAM_LOGIN' },
              { status: 401, headers: PRIVATE_HEADERS },
            );
          }
          if (getRes.status !== 200) {
            return NextResponse.json(
              { error: 'Could not query selected Course Internals term from ERP.', code: 'IM_HTTP_ERROR' },
              { status: 502, headers: PRIVATE_HEADERS },
            );
          }
          resultHtml = await getRes.text();
        }
      }
    }

    const report = parseInternalMarksHtml(resultHtml, state.studentId, {
      academicYear: resolvedYearLabel || undefined,
      semester: resolvedSemLabel || undefined,
    });
    if (process.env.NODE_ENV !== 'production' && report.diagnostics?.semesterMismatch) {
      if (!report.diagnostics.reasonCodes.includes('IM_SEMESTER_MISMATCH')) {
        report.diagnostics.reasonCodes.push('IM_SEMESTER_MISMATCH');
      }
    }
    await setERPState(state);

    return NextResponse.json(report, { headers: PRIVATE_HEADERS });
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
    if (error instanceof InternalMarksUpstreamError) {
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
            ? 'University ERP took too long to load Course Internals.'
            : 'Unable to retrieve internal marks from ERP.',
        code: transport === 'timeout' ? 'IM_TIMEOUT' : 'IM_UPSTREAM_ERROR',
      },
      { status: transport === 'timeout' ? 504 : 502, headers: PRIVATE_HEADERS },
    );
  }
}
