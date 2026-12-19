import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_RESPONSE_HEADERS,
  requireAdminSession,
} from '../../../../../lib/server/admin_auth';
import { uploadAdImageToR2 } from '../../../../../lib/server/cloud_v8.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const auth = await requireAdminSession(request, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof Blob)) {
    return NextResponse.json(
      { error: 'Image file field ("file") is required.' },
      { status: 400, headers: ADMIN_RESPONSE_HEADERS },
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const uploaded = await uploadAdImageToR2(bytes, auth.session.adminId);
  if (!uploaded.ok) {
    return NextResponse.json(
      { error: uploaded.error },
      { status: 400, headers: ADMIN_RESPONSE_HEADERS },
    );
  }

  return NextResponse.json(uploaded, { status: 201, headers: ADMIN_RESPONSE_HEADERS });
}
