import { NextRequest, NextResponse } from 'next/server';
import { clearERPState, setERPState, upstream, UpstreamResilienceError } from '../../../../lib/server/erp';
import { withObservedRequest } from '../../../../lib/server/observability';
import {
  fetchAllPaymentPages,
  PAYMENTS_PATH,
  PaymentsUpstreamError,
  resolveMaxPaymentPages,
} from '../../../../lib/server/erp_payments';
import {
  authorizePaymentsSession,
  handleUpstreamHttpStatus,
  logSafePaymentDiagnostic,
  PAYMENT_RESPONSE_HEADERS,
  paymentErrorResponse,
} from '../../../../lib/server/erp_payments_auth';
import { isAllowedProfileContentType, normalizeSafeContentType } from '../../../../lib/server/erp_profile';
import { classifyERPTransportError } from '../../../../lib/server/erp_transport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Authenticated student's Fee Orders across dynamic ERP pages (up to MAX_PAYMENT_PAGES).
 * Never stores, caches publicly, logs financial values, or returns another student's data.
 */
export async function GET(request: NextRequest) {
  return withObservedRequest(async () => {
  const auth = await authorizePaymentsSession(request);
  if (!auth.ok) return auth.response;
  const { state } = auth;

  const preferredYear = (request.nextUrl.searchParams.get('preferredYear') || '').slice(0, 40);
  const maxPages = resolveMaxPaymentPages();
  let lastHttpStatus = 0;
  let lastContentType = 'unknown';
  let lastBodyLength = 0;

  try {
    const result = await fetchAllPaymentPages({
      authenticatedStudentId: state.studentId,
      maxPages,
      preferredYear,
      fetchPage: async (_pageNumber, pagePath) => {
        const path = pagePath && pagePath.startsWith('/index.php?r=') ? pagePath : PAYMENTS_PATH;
        const response = await upstream(path, state);
        lastHttpStatus = response.status;
        lastContentType = normalizeSafeContentType(response.headers.get('content-type'));
        const rawLen = Number(response.headers.get('content-length') || '0');
        lastBodyLength = Number.isFinite(rawLen) && rawLen > 0 ? Math.floor(rawLen) : 0;

        if (response.status !== 200) {
          await handleUpstreamHttpStatus(response, state, 'orders');
        }
        if (!isAllowedProfileContentType(lastContentType)) {
          throw new PaymentsUpstreamError(
            'Unable to load payment history. Please try again.',
            'UPSTREAM_INVALID',
            'PAY_UNEXPECTED_CONTENT_TYPE',
            'UNEXPECTED_CONTENT_TYPE',
          );
        }
        const html = await response.text();
        lastBodyLength = html.length;
        return html;
      },
    });

    await setERPState(state);
    return NextResponse.json(result, {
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
    if (err instanceof PaymentsUpstreamError) {
      if (err.code === 'UPSTREAM_LOGIN') {
        logSafePaymentDiagnostic({
          stage: 'orders',
          httpStatus: lastHttpStatus,
          contentType: lastContentType,
          responseSize: lastBodyLength,
          validationFailureReason: err.validationReason,
          code: err.diagnosticCode,
        });
        await clearERPState();
        return paymentErrorResponse(
          'Your ERP session has expired. Please sign in again.',
          'UPSTREAM_LOGIN',
          401,
        );
      }
      if (err.code === 'UPSTREAM_ACCOUNT_MISMATCH') {
        logSafePaymentDiagnostic({
          stage: 'orders',
          httpStatus: lastHttpStatus,
          contentType: lastContentType,
          responseSize: lastBodyLength,
          validationFailureReason: 'ACCOUNT_MISMATCH',
          code: 'UPSTREAM_ACCOUNT_MISMATCH',
        });
        await clearERPState();
        return paymentErrorResponse(
          'Payment records belonged to another ERP account.',
          'UPSTREAM_ACCOUNT_MISMATCH',
          502,
        );
      }
      await setERPState(state);
      logSafePaymentDiagnostic({
        stage: 'orders',
        httpStatus: lastHttpStatus,
        contentType: lastContentType,
        responseSize: lastBodyLength,
        validationFailureReason: err.validationReason,
        code: err.diagnosticCode,
      });
      return paymentErrorResponse(
        'Unable to load payment history. Please try again.',
        err.diagnosticCode,
        502,
      );
    }

    await setERPState(state);
    const kind = classifyERPTransportError(err);
    const code = kind === 'timeout' ? 'PAY_TIMEOUT' : 'PAY_UPSTREAM_ERROR';
    logSafePaymentDiagnostic({
      stage: 'orders',
      httpStatus: lastHttpStatus,
      contentType: lastContentType,
      responseSize: lastBodyLength,
      validationFailureReason: kind === 'timeout' ? 'REQUEST_TIMEOUT' : 'TRANSPORT_ERROR',
      code,
    });
    return paymentErrorResponse(
      'Unable to load payment history. Please try again.',
      code,
      502,
    );
  }
  });
}
