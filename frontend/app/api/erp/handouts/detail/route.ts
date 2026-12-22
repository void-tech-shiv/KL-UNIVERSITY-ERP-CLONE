import { NextRequest, NextResponse } from 'next/server';
import {
  clearERPState,
  fail,
  getERPState,
  setERPState,
  testingEnabled,
  upstream,
  UpstreamResilienceError,
} from '../../../../../lib/server/erp';
import { isFeatureFlagEnabled } from '../../../../../lib/server/cloud_v8.mjs';
import {
  HandoutsUpstreamError,
  openHandoutToken,
  parseHandoutDetailHtml,
} from '../../../../../lib/server/erp_handouts';
import { classifyERPTransportError } from '../../../../../lib/server/erp_transport';
import { withObservedRequest } from '../../../../../lib/server/observability';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PRIVATE_HEADERS = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
} as const;

const FORBIDDEN_PARAMS = ['studentId', 'universityId', 'id', 'userId', 'url', 'href', 'path', 'r'];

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
    const verified = openHandoutToken(token, state.studentId);
    if (!verified) {
      return NextResponse.json(
        {
          error: 'Handout link expired or invalid. Refresh Course Handouts to retry.',
          code: 'HANDOUT_TOKEN_INVALID',
        },
        { status: 400, headers: PRIVATE_HEADERS },
      );
    }

    try {
      const res = await upstream(verified.path, state);
      if (res.status >= 300 && res.status < 400) {
        const loc = (res.headers.get('location') || '').toLowerCase();
        if (/site\/login|site%2flogin|\/login\b/.test(loc)) {
          await clearERPState();
          return NextResponse.json(
            { error: 'ERP session expired. Please sign in again.', code: 'UPSTREAM_LOGIN' },
            { status: 401, headers: PRIVATE_HEADERS },
          );
        }
        return NextResponse.json(
          {
            error: 'Handout link expired. Refresh Course Handouts to retry.',
            code: 'HANDOUT_TOKEN_EXPIRED',
          },
          { status: 409, headers: PRIVATE_HEADERS },
        );
      }
      if (res.status === 404) {
        return NextResponse.json(
          {
            error: 'Handout link expired. Refresh Course Handouts to retry.',
            code: 'HANDOUT_TOKEN_EXPIRED',
          },
          { status: 404, headers: PRIVATE_HEADERS },
        );
      }
      if (res.status !== 200) {
        return NextResponse.json(
          { error: 'Course Handout view is temporarily unavailable from ERP.', code: 'HANDOUT_HTTP_ERROR' },
          { status: 502, headers: PRIVATE_HEADERS },
        );
      }

      const html = await res.text();
      const detail = parseHandoutDetailHtml(html, state.studentId, {
        courseCode: verified.courseCode,
        courseName: verified.courseName,
        academicYear: verified.academicYear,
        semester: verified.semester,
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
              ? 'University ERP took too long to load the Course Handout.'
              : 'Unable to retrieve Course Handout details from ERP.',
          code: transport === 'timeout' ? 'HANDOUT_TIMEOUT' : 'HANDOUT_UPSTREAM_ERROR',
        },
        { status: transport === 'timeout' ? 504 : 502, headers: PRIVATE_HEADERS },
      );
    }
  });
}
