import { NextRequest, NextResponse } from 'next/server';
import {
  CloudConfigUnavailableError,
  deleteStudentCloudSettings,
  getStudentCloudSettings,
  isFeatureFlagEnabled,
  patchStudentCloudSettings,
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

  if (!(await isFeatureFlagEnabled('cloud_settings_sync'))) {
    return NextResponse.json(
      { disabled: true, code: 'CLOUD_SYNC_DISABLED' },
      { status: 200, headers: PRIVATE_V8_HEADERS },
    );
  }

  try {
    const res = await getStudentCloudSettings(auth.studentId);
    return NextResponse.json(
      { disabled: false, exists: res.exists, settings: res.settings },
      { status: 200, headers: PRIVATE_V8_HEADERS },
    );
  } catch (err) {
    if (err instanceof CloudConfigUnavailableError) {
      return NextResponse.json(
        { disabled: true, code: err.code, error: err.message },
        { status: 503, headers: PRIVATE_V8_HEADERS },
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to load cloud preferences.' },
      { status: 500, headers: PRIVATE_V8_HEADERS },
    );
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await authorizeStudentCloudRequest(request, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  if (!(await isFeatureFlagEnabled('cloud_settings_sync'))) {
    return NextResponse.json(
      { error: 'Cloud settings sync is currently disabled.', code: 'CLOUD_SYNC_DISABLED' },
      { status: 503, headers: PRIVATE_V8_HEADERS },
    );
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json(
      { error: 'Invalid settings payload.' },
      { status: 400, headers: PRIVATE_V8_HEADERS },
    );
  }

  try {
    const res = await patchStudentCloudSettings(auth.studentId, body);
    if (!res.ok) {
      return NextResponse.json(
        {
          conflict: true,
          code: 'SETTINGS_VERSION_CONFLICT',
          error: 'Newer cloud settings already exist from another device.',
          serverSettings: res.serverSettings,
        },
        { status: 409, headers: PRIVATE_V8_HEADERS },
      );
    }
    return NextResponse.json(
      { ok: true, settings: res.settings },
      { status: 200, headers: PRIVATE_V8_HEADERS },
    );
  } catch (err) {
    if (err instanceof CloudConfigUnavailableError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: 503, headers: PRIVATE_V8_HEADERS },
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to save cloud preferences.' },
      { status: 500, headers: PRIVATE_V8_HEADERS },
    );
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await authorizeStudentCloudRequest(request, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  try {
    const res = await deleteStudentCloudSettings(auth.studentId);
    return NextResponse.json(
      { ok: true, deleted: res.deleted },
      { status: 200, headers: PRIVATE_V8_HEADERS },
    );
  } catch (err) {
    if (err instanceof CloudConfigUnavailableError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: 503, headers: PRIVATE_V8_HEADERS },
      );
    }
    return NextResponse.json(
      { error: 'Unable to delete synchronized settings.' },
      { status: 500, headers: PRIVATE_V8_HEADERS },
    );
  }
}
