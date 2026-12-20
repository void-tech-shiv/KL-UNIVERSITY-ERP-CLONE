import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_RESPONSE_HEADERS,
  requireAdminSession,
} from '../../../../lib/server/admin_auth';
import { getAdminOverviewSnapshot, getEffectiveFeatureFlags } from '../../../../lib/server/cloud_v8.mjs';
import { getCloudBindings } from '../../../../lib/server/mongodb_backend.mjs';
import { isFcmConfigured } from '../../../../lib/server/fcm.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requireAdminSession(request, { requireCsrf: false });
  if (!auth.ok) return auth.response;

  const [overview, flagsRes, fcmConfigured, bindings] = await Promise.all([
    getAdminOverviewSnapshot(),
    getEffectiveFeatureFlags({ forceRefresh: true }),
    isFcmConfigured(),
    getCloudBindings(),
  ]);

  return NextResponse.json(
    {
      ...overview,
      databaseEngine: 'mongodb',
      databaseStatus: overview.configured ? 'connected' : String(bindings.MONGODB_URI || '').trim() ? 'unavailable' : !String(bindings.API_BACKEND_URL || '').trim() ? 'missing_mongodb_uri' : String(bindings.BACKEND_INTERNAL_SECRET || '').trim().length < 16 ? 'missing_service_secret' : 'unavailable',
      featureFlags: flagsRes.flags,
      fcmConfigured,
      pushDeliveryStatus: fcmConfigured ? 'ready' : 'pending_configuration',
    },
    { status: 200, headers: ADMIN_RESPONSE_HEADERS },
  );
}
