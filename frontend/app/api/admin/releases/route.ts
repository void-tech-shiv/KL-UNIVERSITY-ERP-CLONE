import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_RESPONSE_HEADERS,
  requireAdminSession,
} from '../../../../lib/server/admin_auth';
import stableManifest from '../../../../public/update.json';
import betaManifest from '../../../../public/update-beta.json';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requireAdminSession(request, { requireCsrf: false });
  if (!auth.ok) return auth.response;

  return NextResponse.json(
    {
      stable: stableManifest,
      beta: betaManifest,
      policy: {
        stablePromotionRequiresPermanentSigningKey: true,
        stablePromotionRequiresPhysicalAndroidSignoff: true,
      },
    },
    { status: 200, headers: ADMIN_RESPONSE_HEADERS },
  );
}
