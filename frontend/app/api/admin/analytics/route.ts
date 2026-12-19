import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_RESPONSE_HEADERS,
  requireAdminSession,
} from '../../../../lib/server/admin_auth';
import { getAdminOverviewSnapshot } from '../../../../lib/server/cloud_v8.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requireAdminSession(request, { requireCsrf: false });
  if (!auth.ok) return auth.response;

  const snap = await getAdminOverviewSnapshot();
  return NextResponse.json(
    {
      configured: snap.configured,
      analytics: snap.analytics,
      summary: {
        usersCount: snap.usersCount,
        syncedSettingsCount: snap.syncedSettingsCount,
        activeAdsCount: snap.activeAdsCount,
        registeredPushDevicesCount: snap.registeredPushDevicesCount,
      },
    },
    { status: 200, headers: ADMIN_RESPONSE_HEADERS },
  );
}
