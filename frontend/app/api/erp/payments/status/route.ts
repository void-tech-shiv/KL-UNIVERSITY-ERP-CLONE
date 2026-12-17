import { NextRequest, NextResponse } from 'next/server';
import { parsePaymentLiveStatusResponse } from '../../../../../lib/server/erp_payments';
import {
  executeVerifiedPaymentAction,
  PAYMENT_RESPONSE_HEADERS,
} from '../../../../../lib/server/erp_payments_auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const outcome = await executeVerifiedPaymentAction({
    request,
    action: 'status',
    unavailableMessage: 'Live payment status could not be retrieved.',
    onResponse: async ({ response, studentId, orderNumber }) => {
      const bodyText = await response.text();
      const contentType = response.headers.get('content-type') || 'text/html';
      const parsed = parsePaymentLiveStatusResponse(bodyText, contentType, studentId, orderNumber);
      return {
        source: 'erp' as const,
        upstreamVerified: true as const,
        ...parsed,
        checkedAt: new Date().toISOString(),
      };
    },
  });

  if (!outcome.ok) return outcome.response;
  return NextResponse.json(outcome.result, { status: 200, headers: PAYMENT_RESPONSE_HEADERS });
}
