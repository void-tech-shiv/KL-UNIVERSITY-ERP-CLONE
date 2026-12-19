import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_RESPONSE_HEADERS,
  requireAdminSession,
} from '../../../../lib/server/admin_auth';
import {
  CloudConfigUnavailableError,
  createAdminNotification,
  listAdminNotifications,
} from '../../../../lib/server/cloud_v8.mjs';
import { dispatchAnnouncementPushIfConfigured } from '../../../../lib/server/fcm.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requireAdminSession(request, { requireCsrf: false });
  if (!auth.ok) return auth.response;

  const page = Number(request.nextUrl.searchParams.get('page') || '1');
  const limit = Number(request.nextUrl.searchParams.get('limit') || '25');
  try {
    const data = await listAdminNotifications(page, limit);
    return NextResponse.json(data, { status: 200, headers: ADMIN_RESPONSE_HEADERS });
  } catch (err) {
    if (err instanceof CloudConfigUnavailableError) {
      return NextResponse.json({ notifications: [], total: 0, configured: false }, { status: 200, headers: ADMIN_RESPONSE_HEADERS });
    }
    return NextResponse.json({ error: 'Unable to load notifications.' }, { status: 500, headers: ADMIN_RESPONSE_HEADERS });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminSession(request, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid announcement payload.' }, { status: 400, headers: ADMIN_RESPONSE_HEADERS });
  }

  try {
    const res = await createAdminNotification(body, auth.session.adminId);
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: 400, headers: ADMIN_RESPONSE_HEADERS });
    }

    let pushResult = null;
    if (res.notification.status === 'published' && body.sendPush === true) {
      pushResult = await dispatchAnnouncementPushIfConfigured({
        notificationId: res.notification.id,
        title: res.notification.title,
        message: res.notification.message,
        category: res.notification.category,
        targetPlatform: res.notification.targetPlatform,
      });
    }

    return NextResponse.json(
      { ok: true, notification: res.notification, push: pushResult },
      { status: 201, headers: ADMIN_RESPONSE_HEADERS },
    );
  } catch (err) {
    if (err instanceof CloudConfigUnavailableError) {
      return NextResponse.json({ error: err.message }, { status: 503, headers: ADMIN_RESPONSE_HEADERS });
    }
    return NextResponse.json({ error: 'Unable to save announcement.' }, { status: 500, headers: ADMIN_RESPONSE_HEADERS });
  }
}
