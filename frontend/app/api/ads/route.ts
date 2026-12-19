import { NextRequest, NextResponse } from 'next/server';
import { AD_PLACEMENTS, type AdPlacement } from '../../../lib/cloud_v8_core.mjs';
import { listPublicAds } from '../../../lib/server/cloud_v8.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const platRaw = request.nextUrl.searchParams.get('platform');
  const platform = platRaw === 'android' ? 'android' : 'web';
  const placementRaw = request.nextUrl.searchParams.get('placement');
  const placement =
    placementRaw && (AD_PLACEMENTS as readonly string[]).includes(placementRaw)
      ? (placementRaw as AdPlacement)
      : null;

  const { enabled, ads } = await listPublicAds({ platform, placement, limit: 8 });
  return NextResponse.json(
    { enabled, ads },
    {
      status: 200,
      headers: {
        'Cache-Control': 'public, max-age=60, stale-while-revalidate=120',
      },
    },
  );
}
