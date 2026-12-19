import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_RESPONSE_HEADERS,
  verifyAdminMfaStep,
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

  const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
  const code = body && typeof body.code === 'string' ? body.code.trim() : '';
  if (!/^\d{6}$/.test(code)) {
    return NextResponse.json(
      { error: 'Enter the 6-digit authenticator verification code.' },
      { status: 400, headers: ADMIN_RESPONSE_HEADERS },
    );
  }

  const res = await verifyAdminMfaStep(code);
  if (!res.ok) {
    return NextResponse.json(
      { error: res.error, code: res.code },
      { status: res.status, headers: ADMIN_RESPONSE_HEADERS },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      phase: 'authenticated',
      adminId: res.session.adminId,
      email: res.session.email,
      csrfToken: res.session.csrf,
    },
    { status: 200, headers: ADMIN_RESPONSE_HEADERS },
  );
}
