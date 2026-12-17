import { NextRequest, NextResponse } from 'next/server';
import { parsePaymentDetailsHtml } from '../../../../../lib/server/erp_payments';
import {
  executeVerifiedPaymentAction,
  PAYMENT_RESPONSE_HEADERS,
} from '../../../../../lib/server/erp_payments_auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const outcome = await executeVerifiedPaymentAction({
    request,
    action: 'details',
    unavailableMessage: 'Transaction details are currently unavailable.',
    onResponse: async ({ response, studentId, orderNumber }) => {
      const html = await response.text();
      const details = parsePaymentDetailsHtml(html, studentId, orderNumber);
      return {
        source: 'erp' as const,
        upstreamVerified: true as const,
        orderNumber,
        title: details.title,
        entries: details.entries,
      };
    },
  });

  if (!outcome.ok) return outcome.response;
  return NextResponse.json(outcome.result, { status: 200, headers: PAYMENT_RESPONSE_HEADERS });
}
