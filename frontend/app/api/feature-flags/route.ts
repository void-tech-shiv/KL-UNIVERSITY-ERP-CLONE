import { NextResponse } from 'next/server';
import { getEffectiveFeatureFlags } from '../../../lib/server/cloud_v8.mjs';
import { PUBLIC_CONFIG_HEADERS } from '../../../lib/server/cloud_student_auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const { flags, configs, configured } = await getEffectiveFeatureFlags();
  return NextResponse.json(
    {
      flags,
      maintenanceMessage:
        flags.maintenance_mode && typeof configs.maintenance_mode?.message === 'string'
          ? configs.maintenance_mode.message
          : '',
      internalMarksBadge:
        typeof configs.internal_marks_beta?.badge === 'string'
          ? configs.internal_marks_beta.badge
          : 'BETA',
      configured,
    },
    { status: 200, headers: PUBLIC_CONFIG_HEADERS },
  );
}
