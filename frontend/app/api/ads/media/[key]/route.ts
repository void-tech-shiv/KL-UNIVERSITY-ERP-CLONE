import { NextRequest, NextResponse } from 'next/server';
import { getAdsBucket } from '../../../../../lib/server/mongodb_backend.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ key: string }> },
) {
  const { key } = await context.params;
  if (!key || !/^[a-zA-Z0-9._-]{3,120}$/.test(key)) {
    return NextResponse.json({ error: 'Invalid media key.' }, { status: 400 });
  }

  const bucket = await getAdsBucket();
  if (!bucket) {
    return NextResponse.json({ error: 'Media storage is unavailable.' }, { status: 404 });
  }

  const obj = await bucket.get(key);
  if (!obj) {
    return NextResponse.json({ error: 'Asset not found.' }, { status: 404 });
  }

  const bytes = new Uint8Array(await obj.arrayBuffer());
  const contentType = obj.httpMetadata?.contentType || 'application/octet-stream';
  return new NextResponse(bytes, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
