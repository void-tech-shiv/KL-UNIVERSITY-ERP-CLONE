import { NextRequest, NextResponse } from 'next/server';
import {
  CloudConfigUnavailableError,
  markAllStudentNotificationsRead,
} from '../../../../lib/server/cloud_v8.mjs';
import {
  authorizeStudentCloudRequest,
  PRIVATE_V8_HEADERS,
} from '../../../../lib/server/cloud_student_auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const auth = await authorizeStudentCloudRequest(request, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as { platform?: unknown } | null;
  const platform = body?.platform === 'android' ? 'android' : 'web';

  try {
    const res = await markAllStudentNotificationsRead(auth.studentId, platform);
    return NextResponse.json({ ok: true, ...res }, { status: 200, headers: PRIVATE_V8_HEADERS });
  } catch (err) {
    if (err instanceof CloudConfigUnavailableError) {
      return NextResponse.json({ ok: false, configured: false }, { status: 503, headers: PRIVATE_V8_HEADERS });
    }
    return NextResponse.json({ error: 'Unable to mark notifications read.' }, { status: 500, headers: PRIVATE_V8_HEADERS });
  }
}
