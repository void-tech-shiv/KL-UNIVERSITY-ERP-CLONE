import { NextRequest, NextResponse } from 'next/server';
import { getERPState, testingEnabled } from '../../../lib/server/erp';
import { getResilienceState } from '../../../lib/server/erp_resilience';
import {
  getObservabilitySnapshot,
  recordClientCacheTelemetry,
} from '../../../lib/server/observability';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PRIVATE_NO_STORE = {
  'Cache-Control': 'private, no-store',
} as const;

/**
 * Privacy-preserving observability endpoint (latency percentiles, throughput, cache hit ratio,
 * upstream availability, circuit breaker state, isolate resource counters).
 * Never exposes student IDs, cookies, marks, credentials, or financial values.
 */
export async function GET(request: NextRequest) {
  if (!testingEnabled && request.headers.get('x-attendly-metrics') !== '1') {
    const state = await getERPState();
    if (!state || state.phase !== 'authenticated') {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401, headers: PRIVATE_NO_STORE });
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

/** Accept privacy-safe aggregate cache hit/miss counters from client sessions (zero PII). */
export async function POST(request: NextRequest) {
  const state = await getERPState();
  if (!state || state.phase !== 'authenticated') {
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
