import { NextResponse } from 'next/server';
import {
  ADMIN_RESPONSE_HEADERS,
  getAdminSession,
  isAdminAuthConfigured,
} from '../../../../../lib/server/admin_auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const configured = await isAdminAuthConfigured();
  if (!configured) {
    return NextResponse.json(
      { authenticated: false, phase: 'unconfigured', configured: false },
      { status: 200, headers: ADMIN_RESPONSE_HEADERS },
    );
  }
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { authenticated: false, phase: 'unauthenticated', configured: true },
      { status: 200, headers: ADMIN_RESPONSE_HEADERS },
    );
  }
  if (session.phase === 'mfa_pending') {
    return NextResponse.json(
      { authenticated: false, phase: 'mfa_pending', email: session.email, configured: true },
      { status: 200, headers: ADMIN_RESPONSE_HEADERS },
    );
  }
  return NextResponse.json(
    {
      authenticated: true,
      phase: 'authenticated',
      adminId: session.adminId,
      email: session.email,
      csrfToken: session.csrf,
      configured: true,
    },
    { status: 200, headers: ADMIN_RESPONSE_HEADERS },
  );
}
