import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_RESPONSE_HEADERS,
  requireAdminSession,
} from '../../../../lib/server/admin_auth';
import {
  CloudConfigUnavailableError,
  listAdminAuditLogs,
} from '../../../../lib/server/cloud_v8.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requireAdminSession(request, { requireCsrf: false });
  if (!auth.ok) return auth.response;

  const page = Number(request.nextUrl.searchParams.get('page') || '1');
  const limit = Number(request.nextUrl.searchParams.get('limit') || '50');
  try {
    const data = await listAdminAuditLogs(page, limit);
    return NextResponse.json(data, { status: 200, headers: ADMIN_RESPONSE_HEADERS });
  } catch (err) {
    if (err instanceof CloudConfigUnavailableError) {
      return NextResponse.json({ logs: [], total: 0, configured: false }, { status: 200, headers: ADMIN_RESPONSE_HEADERS });
    }
    return NextResponse.json({ error: 'Unable to load audit logs.' }, { status: 500, headers: ADMIN_RESPONSE_HEADERS });
  }
}
