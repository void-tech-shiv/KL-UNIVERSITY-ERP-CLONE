import { NextRequest, NextResponse } from 'next/server';
import {
  CloudConfigUnavailableError,
  unregisterStudentDevice,
} from '../../../../lib/server/cloud_v8.mjs';
import {
  authorizeStudentCloudRequest,
  PRIVATE_V8_HEADERS,
} from '../../../../lib/server/cloud_student_auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function DELETE(request: NextRequest) {
  const auth = await authorizeStudentCloudRequest(request, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const deviceId = request.nextUrl.searchParams.get('deviceId') || undefined;
  try {
    const res = await unregisterStudentDevice(auth.studentId, deviceId);
    return NextResponse.json({ ok: true, ...res }, { status: 200, headers: PRIVATE_V8_HEADERS });
  } catch (err) {
    if (err instanceof CloudConfigUnavailableError) {
      return NextResponse.json({ ok: false, configured: false }, { status: 200, headers: PRIVATE_V8_HEADERS });
    }
    return NextResponse.json(
      { error: 'Unable to remove device registration.' },
      { status: 500, headers: PRIVATE_V8_HEADERS },
    );
  }
}
