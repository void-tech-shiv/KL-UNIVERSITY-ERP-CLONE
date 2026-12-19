import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_RESPONSE_HEADERS,
  requireAdminSession,
} from '../../../../lib/server/admin_auth';
import { getAdminOverviewSnapshot, getEffectiveFeatureFlags } from '../../../../lib/server/cloud_v8.mjs';
import { isFcmConfigured } from '../../../../lib/server/fcm.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requireAdminSession(request, { requireCsrf: false });
  if (!auth.ok) return auth.response;

  const [overview, flagsRes, fcmConfigured] = await Promise.all([
    getAdminOverviewSnapshot(),
    getEffectiveFeatureFlags({ forceRefresh: true }),
    isFcmConfigured(),
  ]);

  return NextResponse.json(
    {
      ...overview,
      featureFlags: flagsRes.flags,
      fcmConfigured,
      pushDeliveryStatus: fcmConfigured ? 'ready' : 'pending_configuration',
    },
    { status: 200, headers: ADMIN_RESPONSE_HEADERS },
  );
}
