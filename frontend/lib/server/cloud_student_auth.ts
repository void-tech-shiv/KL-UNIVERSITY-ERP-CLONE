import { NextRequest, NextResponse } from 'next/server';
import { getERPState, validateCSRF, validOrigin } from './erp';

export const PRIVATE_V8_HEADERS = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
} as const;

export const PUBLIC_CONFIG_HEADERS = {
  'Cache-Control': 'public, max-age=30, stale-while-revalidate=60',
} as const;

export async function authorizeStudentCloudRequest(
  request: NextRequest,
  options: { requireCsrf?: boolean } = {},
): Promise<{ ok: true; studentId: string; csrf: string } | { ok: false; response: NextResponse }> {
  const requireCsrf = options.requireCsrf ?? request.method !== 'GET';
  if (requireCsrf && !(await validOrigin())) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Origin rejected.', code: 'ORIGIN_REJECTED' },
        { status: 403, headers: PRIVATE_V8_HEADERS },
      ),
    };
  }

  const state = await getERPState();
  if (!state || state.phase !== 'authenticated' || !state.studentId) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Student ERP session expired or inactive.', code: 'SESSION_EXPIRED' },
        { status: 401, headers: PRIVATE_V8_HEADERS },
      ),
    };
  }

  if (requireCsrf && !validateCSRF(state.csrf, request.headers.get('x-attendly-csrf'))) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Invalid or missing security token.', code: 'CSRF_INVALID' },
        { status: 403, headers: PRIVATE_V8_HEADERS },
      ),
    };
  }

  return {
    ok: true,
    studentId: state.studentId,
    csrf: state.csrf,
  };
}
