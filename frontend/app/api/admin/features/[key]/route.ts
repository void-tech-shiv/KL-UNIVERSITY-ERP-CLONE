import { NextRequest, NextResponse } from 'next/server';
import { FEATURE_FLAG_KEYS, type FeatureFlagKey } from '../../../../../lib/cloud_v8_core.mjs';
import {
  ADMIN_RESPONSE_HEADERS,
  requireAdminSession,
} from '../../../../../lib/server/admin_auth';
import {
  CloudConfigUnavailableError,
  updateFeatureFlag,
} from '../../../../../lib/server/cloud_v8.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ key: string }> },
) {
  const auth = await requireAdminSession(request, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const { key } = await context.params;
  if (!(FEATURE_FLAG_KEYS as readonly string[]).includes(key)) {
    return NextResponse.json({ error: 'Unknown feature flag key.' }, { status: 400, headers: ADMIN_RESPONSE_HEADERS });
  }

  const body = (await request.json().catch(() => null)) as {
    enabled?: unknown;
    configuration?: unknown;
  } | null;
  if (!body || typeof body.enabled !== 'boolean') {
    return NextResponse.json({ error: 'Boolean "enabled" value is required.' }, { status: 400, headers: ADMIN_RESPONSE_HEADERS });
  }

  try {
    const updated = await updateFeatureFlag({
      key: key as FeatureFlagKey,
      enabled: body.enabled,
      configuration:
        body.configuration && typeof body.configuration === 'object' && !Array.isArray(body.configuration)
          ? (body.configuration as Record<string, unknown>)
          : undefined,
      adminId: auth.session.adminId,
    });
    return NextResponse.json({ ok: true, ...updated }, { status: 200, headers: ADMIN_RESPONSE_HEADERS });
  } catch (err) {
    if (err instanceof CloudConfigUnavailableError) {
      return NextResponse.json({ error: err.message }, { status: 503, headers: ADMIN_RESPONSE_HEADERS });
    }
    return NextResponse.json({ error: 'Unable to update feature flag.' }, { status: 500, headers: ADMIN_RESPONSE_HEADERS });
  }
}
