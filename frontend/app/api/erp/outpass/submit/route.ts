import { NextRequest, NextResponse } from 'next/server';
import {
  clearERPState,
  failFromCatch,
  setERPState,
  upstream,
  validateCSRF,
  validOrigin,
} from '../../../../../lib/server/erp';
import { authorizeProfileRequest } from '../../../../../lib/server/erp_profile_auth';
import { submitHourlyOutpassRequest } from '../../../../../lib/server/erp_outpass';
import { classifyERPTransportError } from '../../../../../lib/server/erp_transport';
import { ERP_OUTPASS_HOURLY_URL } from '../../../../../lib/outpass_helpers_core.mjs';
import { HOSTEL_OUTPASS_ENABLED } from '../../../../../lib/feature_flags.mjs';
import { isFeatureFlagEnabled } from '../../../../../lib/server/cloud_v8.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const OUTPASS_HEADERS = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
} as const;

function submitError(
  message: string,
  code: string,
  status: number,
  extra: Record<string, unknown> = {},
) {
  return NextResponse.json(
    {
      submitted: false,
      error: message,
      code,
      upstreamVerified: false,
      ...extra,
    },
    { status, headers: OUTPASS_HEADERS },
  );
}

export async function POST(request: NextRequest) {
  if (!HOSTEL_OUTPASS_ENABLED && !(await isFeatureFlagEnabled('hostel_outpass'))) {
    return submitError('Hostel Outpass is temporarily disabled.', 'HOSTEL_OUTPASS_DISABLED', 503);
  }
  if (!(await validOrigin())) {
    return submitError('Origin rejected.', 'OUTPASS_ORIGIN_REJECTED', 403);
  }

  const auth = await authorizeProfileRequest(request);
  if (!auth.ok) return auth.response;

  const { state } = auth;
  if (!validateCSRF(state.csrf, request.headers.get('x-attendly-csrf'))) {
    return submitError('Invalid or missing security token. Refresh and try again.', 'OUTPASS_CSRF_INVALID', 403);
  }

  if (Number(request.headers.get('content-length') || '0') > 4096) {
    return submitError('Outpass request payload is too large.', 'OUTPASS_PAYLOAD_TOO_LARGE', 400);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return submitError('Invalid outpass submission JSON payload.', 'OUTPASS_INVALID_JSON', 400);
  }

  try {
    const outcome = await submitHourlyOutpassRequest({
      authenticatedStudentId: state.studentId,
      rawBody: body,
      fetchGet: (path) => upstream(path, state, 'GET'),
      fetchPost: (path, formBody) => upstream(path, state, 'POST', formBody),
      submitContract: null, // Retained as fail-closed fallback until official write contract is verified
    });

    if (outcome.ok) {
      await setERPState(state);
      return NextResponse.json(outcome.result, { status: 200, headers: OUTPASS_HEADERS });
    }

    if (outcome.clearSession) {
      await clearERPState();
    } else {
      await setERPState(state);
    }

    return submitError(outcome.error, outcome.code, outcome.status, {
      ...(outcome.fallbackUrl ? { fallbackUrl: outcome.fallbackUrl } : {}),
      ...(outcome.uncertain ? { uncertain: true } : {}),
    });
  } catch (err) {
    const transport = classifyERPTransportError(err);
    if (transport === 'timeout') {
      await setERPState(state);
      return submitError(
        'Connection timed out while contacting University ERP. Check Request History before submitting again.',
        'OUTPASS_SUBMIT_TIMEOUT',
        504,
        { uncertain: true, fallbackUrl: ERP_OUTPASS_HOURLY_URL },
      );
    }
    return failFromCatch(err, 'Unable to submit outpass request right now.');
  }
}
