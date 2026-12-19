import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getERPState, validateCSRF, validOrigin } from '../../../lib/server/erp';
import { getResilienceState } from '../../../lib/server/erp_resilience';
import {
  getObservabilitySnapshot,
  recordClientCacheTelemetry,
} from '../../../lib/server/observability';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PRIVATE_NO_STORE = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie, Authorization',
} as const;

function hasValidMetricsBearerToken(request: NextRequest): boolean {
  const configured = (process.env.METRICS_BEARER_TOKEN || '').trim();
  if (configured.length < 16) return false;
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return false;
  const supplied = authHeader.slice('Bearer '.length).trim();
  if (!supplied || supplied.length !== configured.length) return false;
  try {
    return timingSafeEqual(Buffer.from(supplied, 'utf8'), Buffer.from(configured, 'utf8'));
  } catch {
    return false;
  }
}

/**
 * Privacy-preserving observability endpoint (latency percentiles, throughput, cache hit ratio,
 * upstream availability, circuit breaker state, isolate resource counters).
 * Strictly requires either a valid METRICS_BEARER_TOKEN or an authenticated ERP session.
 * Never exposes student IDs, cookies, marks, credentials, or financial values.
 */
export async function GET(request: NextRequest) {
  if (!hasValidMetricsBearerToken(request)) {
    const state = await getERPState();
    if (!state || state.phase !== 'authenticated') {
      return NextResponse.json(
        { error: 'Authentication required' },
        { status: 401, headers: PRIVATE_NO_STORE },
      );
    }
  }
  return NextResponse.json(
    {
      metrics: getObservabilitySnapshot(),
      resilience: getResilienceState(),
    },
    { status: 200, headers: PRIVATE_NO_STORE },
  );
}

/** Accept privacy-safe aggregate cache hit/miss counters from authenticated sessions (zero PII). */
export async function POST(request: NextRequest) {
  if (!(await validOrigin())) {
    return NextResponse.json({ ok: false }, { status: 403, headers: PRIVATE_NO_STORE });
  }
  const state = await getERPState();
  if (
    !state ||
    state.phase !== 'authenticated' ||
    !validateCSRF(request.headers.get('x-attendly-csrf') || '', state.csrf)
  ) {
    return NextResponse.json({ ok: false }, { status: 401, headers: PRIVATE_NO_STORE });
  }
  const body = (await request.json().catch(() => null)) as { hits?: unknown; misses?: unknown } | null;
  if (body && typeof body === 'object') {
    const hits = typeof body.hits === 'number' ? body.hits : 0;
    const misses = typeof body.misses === 'number' ? body.misses : 0;
    recordClientCacheTelemetry(hits, misses);
  }
  return NextResponse.json({ ok: true }, { status: 200, headers: PRIVATE_NO_STORE });
}
