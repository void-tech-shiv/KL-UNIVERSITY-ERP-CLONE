import { NextRequest, NextResponse } from 'next/server';
import {
  CloudConfigUnavailableError,
  listStudentNotificationsWithReads,
} from '../../../lib/server/cloud_v8.mjs';
import {
  authorizeStudentCloudRequest,
  PRIVATE_V8_HEADERS,
} from '../../../lib/server/cloud_student_auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await authorizeStudentCloudRequest(request, { requireCsrf: false });
  if (!auth.ok) return auth.response;

  const platform = request.nextUrl.searchParams.get('platform') === 'android' ? 'android' : 'web';
  try {
    const res = await listStudentNotificationsWithReads(auth.studentId, platform);
    return NextResponse.json(res, { status: 200, headers: PRIVATE_V8_HEADERS });
  } catch (err) {
    if (err instanceof CloudConfigUnavailableError) {
      return NextResponse.json(
        { enabled: true, notifications: [], configured: false },
        { status: 200, headers: PRIVATE_V8_HEADERS },
      );
    }
    return NextResponse.json(
      { error: 'Unable to load notifications.' },
      { status: 500, headers: PRIVATE_V8_HEADERS },
    );
  }
}
