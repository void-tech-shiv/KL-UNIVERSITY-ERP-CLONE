import { NextRequest, NextResponse } from 'next/server';
import { listActiveAnnouncements } from '../../../lib/server/cloud_v8.mjs';
import { PUBLIC_CONFIG_HEADERS } from '../../../lib/server/cloud_student_auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const plat = request.nextUrl.searchParams.get('platform') === 'android' ? 'android' : 'web';
  const res = await listActiveAnnouncements(plat);
  return NextResponse.json(res, { status: 200, headers: PUBLIC_CONFIG_HEADERS });
}
