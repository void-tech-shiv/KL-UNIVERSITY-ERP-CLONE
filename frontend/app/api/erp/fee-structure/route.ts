import { NextRequest, NextResponse } from 'next/server';
import { clearERPState, setERPState, upstream, UpstreamResilienceError } from '../../../../lib/server/erp';
import { withObservedRequest } from '../../../../lib/server/observability';
import type { FeeStructureFailureCode } from '../../../../lib/server/erp_fee_structure';
import {
  FeeStructureUpstreamError,
  fetchFeeStructureFromERP,
} from '../../../../lib/server/erp_fee_structure';
import type { PaymentFailureReason } from '../../../../lib/server/erp_payments';
import {
  authorizePaymentsSession,
  logSafePaymentDiagnostic,
  PAYMENT_RESPONSE_HEADERS,
  paymentErrorResponse,
} from '../../../../lib/server/erp_payments_auth';
import { isAllowedProfileContentType, normalizeSafeContentType } from '../../../../lib/server/erp_profile';
import { classifyERPTransportError } from '../../../../lib/server/erp_transport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FORBIDDEN_PARAMS = ['studentId', 'universityId', 'id', 'userId', 'url', 'href', 'path', 'r'];

/**
 * Authenticated, read-only retrieval of the student's "My SEM Fee Structure" report.
 * Only follows verified portal links discovered in the student's own authenticated ERP menu;
 * never guesses endpoints, never exposes report identifiers, never logs financial values.
 * Non-auth upstream failures preserve the session and return non-401 typed errors.
 */
export async function GET(request: NextRequest) {
  return withObservedRequest(async () => {
  const auth = await authorizePaymentsSession(request);
  if (!auth.ok) return auth.response;
  const { state } = auth;

  for (const param of FORBIDDEN_PARAMS) {
    if (request.nextUrl.searchParams.has(param)) {
      return paymentErrorResponse(
        'Arbitrary identifiers or upstream targets are not permitted.',
        'UPSTREAM_INVALID',
        400,
      );
    }
  }

  let lastHttpStatus = 0;
  let lastContentType = 'unknown';
  let lastBodyLength = 0;

  try {
    const parsed = await fetchFeeStructureFromERP({
      authenticatedStudentId: state.studentId,
      isAllowedContentType: isAllowedProfileContentType,
      fetchPage: async (path) => {
        const res = await upstream(path, state);
        lastHttpStatus = res.status;
        lastContentType = normalizeSafeContentType(res.headers.get('content-type'));
        const location = res.headers.get('location');
        if (res.status !== 200 || !isAllowedProfileContentType(lastContentType)) {
          lastBodyLength = 0;
          return { status: res.status, contentType: lastContentType, location };
        }
        const html = await res.text();
        lastBodyLength = html.length;
        return { status: res.status, contentType: lastContentType, location, html };
      },
    });

    await setERPState(state);
    return NextResponse.json(parsed, {
      status: 200,
      headers: PAYMENT_RESPONSE_HEADERS,
    });
  } catch (err) {
    if (err instanceof UpstreamResilienceError) {
      await setERPState(state).catch(() => {});
      return NextResponse.json(
        { error: err.message, code: err.code, upstreamVerified: false },
        {
          status: err.status,
          headers: { ...PAYMENT_RESPONSE_HEADERS, 'Retry-After': String(err.retryAfterSec) },
        },
      );
    }
    if (err instanceof FeeStructureUpstreamError) {
      const reasonMap: Record<FeeStructureFailureCode, PaymentFailureReason> = {
        UPSTREAM_LOGIN: 'HTTP_401',
        UPSTREAM_ACCOUNT_MISMATCH: 'HTTP_403',
        FEE_FORBIDDEN: 'HTTP_403',
        FEE_RATE_LIMITED: 'HTTP_STATUS_ERROR',
        FEE_UPSTREAM_5XX: 'HTTP_STATUS_ERROR',
        FEE_TIMEOUT: 'HTTP_STATUS_ERROR',
        UPSTREAM_NETWORK: 'HTTP_STATUS_ERROR',
        FEE_STRUCTURE_INTEGRATION_UNVERIFIED: 'HTTP_STATUS_ERROR',
        FEE_STRUCTURE_TABLE_MISSING: 'HTTP_STATUS_ERROR',
        UPSTREAM_INVALID: 'HTTP_STATUS_ERROR',
      };
      logSafePaymentDiagnostic({
        stage: 'orders',
        httpStatus: lastHttpStatus || err.status,
        contentType: lastContentType,
        responseSize: lastBodyLength,
        validationFailureReason: reasonMap[err.code],
        code: err.code,
      });
      if (err.code === 'UPSTREAM_LOGIN') {
        await clearERPState();
        return paymentErrorResponse(err.message, err.code, 401);
      }
      await setERPState(state).catch(() => {});
      return paymentErrorResponse(err.message, err.code, err.status);
    }

    const transport = classifyERPTransportError(err);
    await setERPState(state).catch(() => {});
    logSafePaymentDiagnostic({
      stage: 'orders',
      httpStatus: lastHttpStatus,
      contentType: lastContentType,
      responseSize: lastBodyLength,
      validationFailureReason: 'HTTP_STATUS_ERROR',
      code: transport === 'timeout' ? 'FEE_TIMEOUT' : 'UPSTREAM_NETWORK',
    });
    if (transport === 'timeout') {
      return paymentErrorResponse(
        'University ERP took too long to respond while loading your fee structure. Please retry.',
        'FEE_TIMEOUT',
        504,
      );
    }
    return paymentErrorResponse(
      'Unable to connect to University ERP for fee structure details. Please retry.',
      'UPSTREAM_NETWORK',
      502,
    );
  }
  });
}
