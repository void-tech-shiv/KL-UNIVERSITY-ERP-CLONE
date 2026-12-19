import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_RESPONSE_HEADERS,
  authenticateAdminPassword,
} from '../../../../../lib/server/admin_auth';
import { validOrigin } from '../../../../../lib/server/erp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  if (!(await validOrigin())) {
    return NextResponse.json(
      { error: 'Origin rejected.', code: 'ADMIN_ORIGIN_REJECTED' },
      { status: 403, headers: ADMIN_RESPONSE_HEADERS },
    );
  }

  const body = (await request.json().catch(() => null)) as {
    email?: unknown;
    password?: unknown;
  } | null;
  if (
    !body ||
    typeof body.email !== 'string' ||
    typeof body.password !== 'string' ||
    !body.email.trim() ||
    !body.password
  ) {
    return NextResponse.json(
      { error: 'Administrator email and password are required.' },
      { status: 400, headers: ADMIN_RESPONSE_HEADERS },
    );
  }

  const res = await authenticateAdminPassword(body.email, body.password);
  if (!res.ok) {
    return NextResponse.json(
      { error: res.error, code: res.code },
      { status: res.status, headers: ADMIN_RESPONSE_HEADERS },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      phase: res.session.phase,
      email: res.session.email,
    },
    { status: 200, headers: ADMIN_RESPONSE_HEADERS },
  );
}
