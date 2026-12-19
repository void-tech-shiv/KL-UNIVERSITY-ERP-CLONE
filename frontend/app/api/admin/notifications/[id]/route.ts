import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_RESPONSE_HEADERS,
  requireAdminSession,
} from '../../../../../lib/server/admin_auth';
import {
  CloudConfigUnavailableError,
  updateAdminNotification,
} from '../../../../../lib/server/cloud_v8.mjs';
import { dispatchAnnouncementPushIfConfigured } from '../../../../../lib/server/fcm.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminSession(request, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!id || !/^[a-zA-Z0-9_-]{4,64}$/.test(id)) {
    return NextResponse.json({ error: 'Invalid notification id.' }, { status: 400, headers: ADMIN_RESPONSE_HEADERS });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid update payload.' }, { status: 400, headers: ADMIN_RESPONSE_HEADERS });
  }

  try {
    const res = await updateAdminNotification(id, body, auth.session.adminId);
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status || 400, headers: ADMIN_RESPONSE_HEADERS });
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
      { status: 200, headers: ADMIN_RESPONSE_HEADERS },
    );
  } catch (err) {
    if (err instanceof CloudConfigUnavailableError) {
      return NextResponse.json({ error: err.message }, { status: 503, headers: ADMIN_RESPONSE_HEADERS });
    }
    return NextResponse.json({ error: 'Unable to update announcement.' }, { status: 500, headers: ADMIN_RESPONSE_HEADERS });
  }
}
