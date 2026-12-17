import { NextRequest } from 'next/server';
import { validatePaymentReceiptPayload } from '../../../../../lib/server/erp_payments';
import { executeVerifiedPaymentAction } from '../../../../../lib/server/erp_payments_auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const download = request.nextUrl.searchParams.get('download') === '1';

  const outcome = await executeVerifiedPaymentAction({
    request,
    action: 'receipt',
    unavailableMessage: 'Original fee receipt is currently unavailable.',
    onResponse: async ({ response, studentId, orderNumber }) => {
      const bytes = new Uint8Array(await response.arrayBuffer());
      const contentType = response.headers.get('content-type') || '';
      const validated = validatePaymentReceiptPayload({
        contentType,
        bytes,
        authenticatedStudentId: studentId,
      });
      const safeOrder = orderNumber.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'receipt';
      const filename = `fee-receipt-${safeOrder}.${validated.extension}`;
      return {
        validated,
        filename,
      };
    },
  });

  if (!outcome.ok) return outcome.response;
  const { validated, filename } = outcome.result;
  const disposition = download ? `attachment; filename="${filename}"` : `inline; filename="${filename}"`;
  const responseBody = new Uint8Array(validated.body);

  return new Response(responseBody, {
    status: 200,
    headers: {
      'Content-Type': validated.contentType,
      'Content-Disposition': disposition,
      'Cache-Control': 'private, no-store',
      Vary: 'Cookie',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
