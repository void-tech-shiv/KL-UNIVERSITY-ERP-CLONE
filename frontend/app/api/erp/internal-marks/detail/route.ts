import { NextRequest, NextResponse } from 'next/server';
import { fail, getERPState, setERPState, testingEnabled, upstream, UpstreamResilienceError } from '../../../../../lib/server/erp';
import { isFeatureFlagEnabled } from '../../../../../lib/server/cloud_v8.mjs';
import {
  InternalMarksUpstreamError,
  openInternalMarksDetailToken,
  parseAssessmentDetailHtml,
} from '../../../../../lib/server/erp_internal_marks';
import { classifyERPTransportError } from '../../../../../lib/server/erp_transport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PRIVATE_HEADERS = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
} as const;

const FORBIDDEN_PARAMS = ['studentId', 'universityId', 'id', 'userId', 'url', 'href', 'path', 'r'];

/**
 * Authenticated, on-demand retrieval of an individual assessment component's detail view
 * (e.g., Mid-Term question-wise marks, Total Marks, Max Marks, Weight, Remarks).
 * Only follows first-party paths sealed inside an encrypted per-student detail token discovered
 * on the official Course Internals page; never accepts client-supplied URLs or student IDs.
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
  for (const param of FORBIDDEN_PARAMS) {
    if (request.nextUrl.searchParams.has(param)) {
      return fail('Arbitrary identifiers or upstream targets are not permitted', 400);
    }
  }

  const state = await getERPState();
  if (!state || state.phase !== 'authenticated' || !state.studentId) {
    return fail('ERP session expired', 401);
  }

  const token = (request.nextUrl.searchParams.get('token') || '').trim();
  const verified = openInternalMarksDetailToken(token, state.studentId);
  if (!verified) {
    return NextResponse.json(
      {
        error: 'Assessment detail link expired or unavailable. Refresh Course Internals to retry.',
        code: 'IM_DETAIL_TOKEN_INVALID',
      },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  try {
    const res = await upstream(verified.path, state);
    if (res.status >= 300 && res.status < 400) {
      const loc = (res.headers.get('location') || '').toLowerCase();
      if (/site\/login|site%2flogin|\/login\b/.test(loc)) {
        return NextResponse.json(
          { error: 'ERP session expired. Please sign in again.', code: 'UPSTREAM_LOGIN' },
          { status: 401, headers: PRIVATE_HEADERS },
        );
      }
      return NextResponse.json(
        {
          error: 'Assessment detail link expired or redirected. Refreshing course internals may resolve it.',
          code: 'IM_DETAIL_TOKEN_EXPIRED',
        },
        { status: 409, headers: PRIVATE_HEADERS },
      );
    }
    if (res.status === 404) {
      return NextResponse.json(
        {
          error: 'Assessment detail link expired. Refresh Course Internals to retry.',
          code: 'IM_DETAIL_TOKEN_EXPIRED',
        },
        { status: 404, headers: PRIVATE_HEADERS },
      );
    }
    if (res.status !== 200) {
      return NextResponse.json(
        {
          error: 'Assessment detail popup is temporarily unavailable from ERP.',
          code: 'IM_DETAIL_HTTP_ERROR',
        },
        { status: 502, headers: PRIVATE_HEADERS },
      );
    }

    const html = await res.text();
    const detail = parseAssessmentDetailHtml(html, state.studentId, {
      courseCode: verified.courseCode,
      courseName: verified.courseName,
      componentName: verified.componentName,
      academicYear: verified.academicYear || undefined,
      semester: verified.semester || undefined,
    });

    await setERPState(state);
    return NextResponse.json(detail, { headers: PRIVATE_HEADERS });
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
            ? 'University ERP took too long to load the assessment detail popup.'
            : 'Unable to retrieve assessment details from ERP.',
        code: transport === 'timeout' ? 'IM_DETAIL_TIMEOUT' : 'IM_DETAIL_UPSTREAM_ERROR',
      },
      { status: transport === 'timeout' ? 504 : 502, headers: PRIVATE_HEADERS },
    );
  }
}
