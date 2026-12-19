import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_RESPONSE_HEADERS,
  requireAdminSession,
} from '../../../../lib/server/admin_auth';
import {
  CloudConfigUnavailableError,
  listUsersForAdmin,
  updateUserStatusForAdmin,
} from '../../../../lib/server/cloud_v8.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requireAdminSession(request, { requireCsrf: false });
  if (!auth.ok) return auth.response;

  try {
    const users = await listUsersForAdmin(50);
    return NextResponse.json({ users }, { status: 200, headers: ADMIN_RESPONSE_HEADERS });
  } catch (err) {
    if (err instanceof CloudConfigUnavailableError) {
      return NextResponse.json({ users: [], configured: false }, { status: 200, headers: ADMIN_RESPONSE_HEADERS });
    }
    return NextResponse.json({ error: 'Unable to load users.' }, { status: 500, headers: ADMIN_RESPONSE_HEADERS });
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAdminSession(request, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as {
    userId?: unknown;
    accountStatus?: unknown;
  } | null;
  const userId = typeof body?.userId === 'string' ? body.userId.trim() : '';
  const status = body?.accountStatus;
  if (
    !userId ||
    (status !== 'active' && status !== 'suspended' && status !== 'deleted')
  ) {
    return NextResponse.json({ error: 'Invalid user status update.' }, { status: 400, headers: ADMIN_RESPONSE_HEADERS });
  }

  try {
    const res = await updateUserStatusForAdmin(userId, status, auth.session.adminId);
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: 404, headers: ADMIN_RESPONSE_HEADERS });
    }
    return NextResponse.json({ ok: true }, { status: 200, headers: ADMIN_RESPONSE_HEADERS });
  } catch (err) {
    if (err instanceof CloudConfigUnavailableError) {
      return NextResponse.json({ error: err.message }, { status: 503, headers: ADMIN_RESPONSE_HEADERS });
    }
    return NextResponse.json({ error: 'Unable to update user status.' }, { status: 500, headers: ADMIN_RESPONSE_HEADERS });
  }
}
