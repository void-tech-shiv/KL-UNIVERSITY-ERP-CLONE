import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_RESPONSE_HEADERS,
  requireAdminSession,
} from '../../../../lib/server/admin_auth';
import { getEffectiveFeatureFlags } from '../../../../lib/server/cloud_v8.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requireAdminSession(request, { requireCsrf: false });
  if (!auth.ok) return auth.response;

  const data = await getEffectiveFeatureFlags({ forceRefresh: true });
  return NextResponse.json(data, { status: 200, headers: ADMIN_RESPONSE_HEADERS });
}
