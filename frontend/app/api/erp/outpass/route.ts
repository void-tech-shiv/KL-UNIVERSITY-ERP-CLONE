import { NextRequest, NextResponse } from 'next/server';
import { clearERPState, failFromCatch, setERPState, upstream } from '../../../../lib/server/erp';
import {
  buildOutpassHistoryApiResponse,
  buildOutpassPagePath,
  OutpassUpstreamError,
  parseOutpassHistoryPageHtml,
} from '../../../../lib/server/erp_outpass';
import { authorizeProfileRequest } from '../../../../lib/server/erp_profile_auth';
import { resolveMaxOutpassPages } from '../../../../lib/outpass_helpers_core.mjs';
import { HOSTEL_OUTPASS_ENABLED } from '../../../../lib/feature_flags.mjs';
import { isFeatureFlagEnabled } from '../../../../lib/server/cloud_v8.mjs';
import { classifyERPTransportError } from '../../../../lib/server/erp_transport';

const FORBIDDEN_ROUTE_PARAMS = ['url', 'href', 'path', 'r'];

const OUTPASS_HEADERS = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
} as const;

function outpassError(message: string, code: string, status = 502) {
  return NextResponse.json(
    {
      error: message,
      code,
      upstreamVerified: false,
    },
    { status, headers: OUTPASS_HEADERS },
  );
}

export async function GET(request: NextRequest) {
  if (!HOSTEL_OUTPASS_ENABLED && !(await isFeatureFlagEnabled('hostel_outpass'))) {
    return outpassError('Hostel Outpass is temporarily disabled.', 'HOSTEL_OUTPASS_DISABLED', 503);
  }
  for (const param of FORBIDDEN_ROUTE_PARAMS) {
    if (request.nextUrl.searchParams.has(param)) {
      return outpassError('Custom ERP route parameters are not permitted.', 'OUTPASS_FORBIDDEN_PARAM', 400);
    }
  }

  const auth = await authorizeProfileRequest(request);
  if (!auth.ok) return auth.response;

  const pageRaw = request.nextUrl.searchParams.get('page') || '1';
  const page = Number(pageRaw);
  const maxPages = resolveMaxOutpassPages();
  if (!Number.isSafeInteger(page) || page < 1 || page > 200) {
    return outpassError('Invalid page number requested.', 'OUTPASS_INVALID_PAGE', 400);
  }
  if (page > maxPages) {
    return outpassError(
      `Requested page exceeds configured page limit (${maxPages}).`,
      'OUTPASS_MAX_PAGES_EXCEEDED',
      400,
    );
  }

  const { state } = auth;
  try {
    const res = await upstream(buildOutpassPagePath(page), state);
    if (res.status >= 300 && res.status < 400) {
      const location = (res.headers.get('location') || '').toLowerCase();
      if (location.includes('site/login') || location.includes('login')) {
        await clearERPState();
        return outpassError('Your ERP session has expired. Please sign in again.', 'UPSTREAM_LOGIN', 401);
      }
      await setERPState(state);
      return outpassError('Unable to load hostel outpass history. Please try again.', 'OUTPASS_REDIRECT', 502);
    }
    if (res.status === 401) {
      await clearERPState();
      return outpassError('Your ERP session has expired. Please sign in again.', 'UPSTREAM_LOGIN', 401);
    }
    if (!res.ok) {
      await setERPState(state);
      const code = `OUTPASS_HTTP_${res.status}`;
      return outpassError(
        res.status === 403
          ? 'Access to hostel outpass history was denied by University ERP.'
          : 'Unable to load hostel outpass history. Please try again.',
        code,
        res.status === 403 ? 403 : 502,
      );
    }

    const html = await res.text();
    const parsed = parseOutpassHistoryPageHtml(html, state.studentId, page);
    await setERPState(state);

    return NextResponse.json(
      buildOutpassHistoryApiResponse({
        parsed,
        currentPage: page,
        authenticatedStudentId: state.studentId,
        maxPages,
      }),
      { status: 200, headers: OUTPASS_HEADERS },
    );
  } catch (err) {
    if (err instanceof OutpassUpstreamError) {
      console.warn('[erp/outpass]', JSON.stringify({ code: err.diagnosticCode, reason: err.reason }));
      if (err.code === 'UPSTREAM_LOGIN') {
        await clearERPState();
        return outpassError(err.message, err.diagnosticCode, 401);
      }
      if (err.code === 'UPSTREAM_ACCOUNT_MISMATCH') {
        await clearERPState();
        return outpassError(err.message, err.diagnosticCode, 502);
      }
      await setERPState(state);
      return outpassError(err.message, err.diagnosticCode, 502);
    }

    const transport = classifyERPTransportError(err);
    if (transport === 'timeout') {
      await setERPState(state);
      return outpassError('University ERP took too long to respond. Please retry.', 'OUTPASS_TIMEOUT', 504);
    }

    return failFromCatch(err, 'Unable to load hostel outpass history right now.');
  }
}
