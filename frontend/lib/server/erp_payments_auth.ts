import { NextRequest, NextResponse } from 'next/server';
import { clearERPState, fail, setERPState, upstream, type ERPState } from './erp';
import {
  buildSafePaymentDiagnostic,
  openPaymentActionToken,
  PaymentsUpstreamError,
  type PaymentActionType,
  type PaymentFailureReason,
} from './erp_payments';
import { normalizeSafeContentType } from './erp_profile';
import { authorizeProfileRequest } from './erp_profile_auth';
import { classifyERPTransportError } from './erp_transport';

export const PAYMENT_RESPONSE_HEADERS = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
} as const;

export function paymentErrorResponse(
  message: string,
  code: string,
  status = 502,
) {
  return NextResponse.json(
    {
      error: message,
      code,
      upstreamVerified: false,
    },
    { status, headers: PAYMENT_RESPONSE_HEADERS },
  );
}

export function logSafePaymentDiagnostic(input: {
  stage: 'orders' | 'details' | 'status' | 'receipt';
  httpStatus: number;
  contentType: string;
  responseSize: number;
  validationFailureReason: PaymentFailureReason;
  code: string;
}) {
  const diag = buildSafePaymentDiagnostic(input);
  console.warn(`[erp/payments/${input.stage}]`, JSON.stringify(diag));
}

export async function authorizePaymentsSession(
  request: NextRequest,
): Promise<{ ok: true; state: ERPState & { studentId: string } } | { ok: false; response: Response }> {
  const auth = await authorizeProfileRequest(request);
  if (!auth.ok) {
    // Re-wrap 503 preview-disabled or other auth gate responses with explicit code & private no-store header.
    const status = auth.response.status;
    if (status === 503) {
      return {
        ok: false,
        response: paymentErrorResponse(
          'Unable to load payment history. Please try again.',
          'ERP_PRIVATE_DISABLED',
          503,
        ),
      };
    }
    return auth;
  }
  return auth;
}

export async function handleUpstreamHttpStatus(
  response: Response,
  state: ERPState & { studentId: string },
  stage: 'orders' | 'details' | 'status' | 'receipt',
): Promise<never> {
  const ct = normalizeSafeContentType(response.headers.get('content-type'));
  const len = Number(response.headers.get('content-length') || '0');
  const size = Number.isFinite(len) && len > 0 ? Math.floor(len) : 0;

  if (response.status >= 300 && response.status < 400) {
    const location = (response.headers.get('location') || '').toLowerCase();
    if (location.includes('site/login') || location.includes('login')) {
      throw new PaymentsUpstreamError(
        'Your ERP session has expired. Please sign in again.',
        'UPSTREAM_LOGIN',
        'PAY_LOGIN_PAGE',
        'HTTP_REDIRECT_TO_LOGIN',
      );
    }
    logSafePaymentDiagnostic({
      stage,
      httpStatus: response.status,
      contentType: ct,
      responseSize: size,
      validationFailureReason: 'HTTP_REDIRECT',
      code: 'PAY_REDIRECT',
    });
    await setERPState(state);
    throw new PaymentsUpstreamError(
      'Unable to load payment history. Please try again.',
      'UPSTREAM_TAB_UNVERIFIED',
      'PAY_REDIRECT',
      'HTTP_REDIRECT',
    );
  }
  if (response.status === 401) {
    throw new PaymentsUpstreamError(
      'Your ERP session has expired. Please sign in again.',
      'UPSTREAM_LOGIN',
      'PAY_HTTP_401',
      'HTTP_401',
    );
  }
  const code = `PAY_HTTP_${response.status}`;
  const reason: PaymentFailureReason = response.status === 403 ? 'HTTP_403' : 'HTTP_STATUS_ERROR';
  logSafePaymentDiagnostic({
    stage,
    httpStatus: response.status,
    contentType: ct,
    responseSize: size,
    validationFailureReason: reason,
    code,
  });
  await setERPState(state);
  throw new PaymentsUpstreamError(
    stage === 'receipt'
      ? 'Original fee receipt is currently unavailable.'
      : 'Unable to load payment history. Please try again.',
    'UPSTREAM_TAB_UNVERIFIED',
    code,
    reason,
  );
}

/**
 * Shared fail-closed handler for verified single-order sub-actions
 * (Details, Live Status of Order, and Fee Receipt) bound strictly via sealed token.
 */
export async function executeVerifiedPaymentAction<T>({
  request,
  action,
  unavailableMessage,
  onResponse,
}: {
  request: NextRequest;
  action: PaymentActionType;
  unavailableMessage: string;
  onResponse: (ctx: {
    response: Response;
    studentId: string;
    orderNumber: string;
  }) => Promise<T>;
}): Promise<{ ok: true; result: T; state: ERPState & { studentId: string } } | { ok: false; response: Response }> {
  const auth = await authorizePaymentsSession(request);
  if (!auth.ok) return auth;
  const { state } = auth;

  const rawToken = request.nextUrl.searchParams.get('token');
  const resolved = openPaymentActionToken(rawToken, state.studentId, action);
  if (!resolved) {
    logSafePaymentDiagnostic({
      stage: action,
      httpStatus: 400,
      contentType: 'application/json',
      responseSize: 0,
      validationFailureReason: 'INVALID_ACTION_TOKEN',
      code: 'PAY_INVALID_ACTION_TOKEN',
    });
    return {
      ok: false,
      response: fail('This transaction action is unavailable for the current session.', 403),
    };
  }

  let httpStatus = 0;
  let contentType = 'unknown';
  let responseSize = 0;

  try {
    const response = await upstream(resolved.path, state);
    httpStatus = response.status;
    contentType = normalizeSafeContentType(response.headers.get('content-type'));
    const len = Number(response.headers.get('content-length') || '0');
    responseSize = Number.isFinite(len) && len > 0 ? Math.floor(len) : 0;

    if (response.status !== 200) {
      await handleUpstreamHttpStatus(response, state, action);
    }

    const result = await onResponse({
      response,
      studentId: state.studentId,
      orderNumber: resolved.orderNumber,
    });
    await setERPState(state);
    return { ok: true, result, state };
  } catch (err) {
    if (err instanceof PaymentsUpstreamError) {
      if (err.code === 'UPSTREAM_LOGIN') {
        logSafePaymentDiagnostic({
          stage: action,
          httpStatus,
          contentType,
          responseSize,
          validationFailureReason: err.validationReason,
          code: err.diagnosticCode,
        });
        await clearERPState();
        return {
          ok: false,
          response: paymentErrorResponse(
            'Your ERP session has expired. Please sign in again.',
            'UPSTREAM_LOGIN',
            401,
          ),
        };
      }
      if (err.code === 'UPSTREAM_ACCOUNT_MISMATCH') {
        logSafePaymentDiagnostic({
          stage: action,
          httpStatus,
          contentType,
          responseSize,
          validationFailureReason: 'ACCOUNT_MISMATCH',
          code: 'UPSTREAM_ACCOUNT_MISMATCH',
        });
        await clearERPState();
        return {
          ok: false,
          response: paymentErrorResponse(
            'Transaction record belonged to another ERP account.',
            'UPSTREAM_ACCOUNT_MISMATCH',
            502,
          ),
        };
      }
      await setERPState(state);
      logSafePaymentDiagnostic({
        stage: action,
        httpStatus,
        contentType,
        responseSize,
        validationFailureReason: err.validationReason,
        code: err.diagnosticCode,
      });
      return {
        ok: false,
        response: paymentErrorResponse(err.message || unavailableMessage, err.diagnosticCode, 502),
      };
    }

    await setERPState(state);
    const kind = classifyERPTransportError(err);
    const code = kind === 'timeout' ? 'PAY_TIMEOUT' : 'PAY_UPSTREAM_ERROR';
    logSafePaymentDiagnostic({
      stage: action,
      httpStatus,
      contentType,
      responseSize,
      validationFailureReason: kind === 'timeout' ? 'REQUEST_TIMEOUT' : 'TRANSPORT_ERROR',
      code,
    });
    return {
      ok: false,
      response: paymentErrorResponse(unavailableMessage, code, 502),
    };
  }
}
