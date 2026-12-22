import { NextRequest, NextResponse } from 'next/server';
import { fail, getERPState, setERPState, testingEnabled, upstream, UpstreamResilienceError } from '../../../../../lib/server/erp';
import { isFeatureFlagEnabled } from '../../../../../lib/server/cloud_v8.mjs';
import {
  INTERNAL_MARKS_PATH,
  InternalMarksUpstreamError,
  parseInternalMarksTermsHtml,
} from '../../../../../lib/server/erp_internal_marks';
import { classifyERPTransportError } from '../../../../../lib/server/erp_transport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PRIVATE_HEADERS = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
} as const;

const FORBIDDEN_ID_PARAMS = ['studentId', 'universityId', 'id', 'userId'];

/**
 * Authenticated, read-only lookup of selectable Academic Year & Semester options
 * from the verified Course Internals ERP page.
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

  try {
    const response = await upstream(INTERNAL_MARKS_PATH, state);
    if (response.status >= 300 && response.status < 400) {
      return NextResponse.json(
        { error: 'ERP redirected Course Internals request. Session may have expired.', code: 'UPSTREAM_LOGIN' },
        { status: 401, headers: PRIVATE_HEADERS },
      );
    }
    if (response.status !== 200) {
      return NextResponse.json(
        { error: 'University Course Internals page is currently unavailable.', code: 'IM_HTTP_ERROR' },
        { status: 502, headers: PRIVATE_HEADERS },
      );
    }

    const html = await response.text();
    const form = parseInternalMarksTermsHtml(html);
    await setERPState(state);

    return NextResponse.json(
      {
        source: 'erp',
        upstreamVerified: true,
        years: form.years,
        semesters: form.semesters,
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
            ? 'University ERP took too long to load Course Internals terms.'
            : 'Could not load academic terms for Course Internals.',
        code: transport === 'timeout' ? 'IM_TIMEOUT' : 'IM_UPSTREAM_ERROR',
      },
      { status: transport === 'timeout' ? 504 : 502, headers: PRIVATE_HEADERS },
    );
  }
}
