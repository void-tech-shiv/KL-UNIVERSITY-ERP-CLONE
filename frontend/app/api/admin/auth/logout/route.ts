import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_RESPONSE_HEADERS,
  clearAdminSessionCookie,
  requireAdminSession,
} from '../../../../../lib/server/admin_auth';
import { getMongoRepository } from '../../../../../lib/server/mongodb_backend.mjs';
import { writeAdminAuditLog } from '../../../../../lib/server/cloud_v8.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const auth = await requireAdminSession(request, { requireCsrf: true });
  if (auth.ok) {
    const repo = await getMongoRepository();
    if (repo) {
      await writeAdminAuditLog(repo, {
        adminId: auth.session.adminId,
        action: 'ADMIN_LOGOUT',
        resourceType: 'admin_session',
        resourceId: auth.session.adminId,
      }).catch(() => {});
    }
  }
  await clearAdminSessionCookie();
  return NextResponse.json({ ok: true }, { status: 200, headers: ADMIN_RESPONSE_HEADERS });
}
