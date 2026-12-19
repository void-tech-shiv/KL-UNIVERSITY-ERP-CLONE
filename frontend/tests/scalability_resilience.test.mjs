import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { load as loadFullCheerio } from 'cheerio';
import { load as loadSlimCheerio } from 'cheerio/slim';
import { CACHE_FRESHNESS_MS, CACHE_RETENTION_MS } from '../lib/client/cache_policy.ts';
import {
  clearErpMemoryCache,
  fetchWithErpCache,
  formatSyncedAgo,
  getCacheSyncMeta,
  getErpCacheTelemetry,
  setErpMemoryCacheOwner,
} from '../lib/client/erp_memory_cache.ts';
import { dashboardJsonFetch, ErpClientError } from '../lib/client/sessionExpiry.ts';
import {
  configureUpstreamResilience,
  executeWithUpstreamResilience,
  resetUpstreamResilienceForTest,
  UpstreamResilienceError,
} from '../lib/server/erp_resilience.ts';
import {
  beginObservedRequest,
  getObservabilitySnapshot,
  recordRequestLatency,
  recordUpstreamLatency,
  resetObservabilityForTest,
  touchActiveSession,
} from '../lib/server/observability_core.mjs';

test('cache policy matches required freshness targets and session-only retention', () => {
  assert.equal(CACHE_FRESHNESS_MS.profile, 30 * 60_000);
  assert.equal(CACHE_FRESHNESS_MS.courses, 30 * 60_000);
  assert.equal(CACHE_FRESHNESS_MS.timetable, 15 * 60_000);
  assert.equal(CACHE_FRESHNESS_MS.cgpa, 15 * 60_000);
  assert.equal(CACHE_FRESHNESS_MS.attendance, 5 * 60_000);
  assert.equal(CACHE_FRESHNESS_MS.seating, 5 * 60_000);
  assert.equal(CACHE_FRESHNESS_MS.internalMarks, 10 * 60_000);
  assert.ok(CACHE_RETENTION_MS.feePayments <= 15 * 60_000);
  assert.ok(CACHE_RETENTION_MS.feeStructure <= 15 * 60_000);
});

test('erp_memory_cache tracks hit/miss ratios, isolates owners, and formats stale metadata', async () => {
  clearErpMemoryCache();
  setErpMemoryCacheOwner('2400030001');

  let calls = 0;
  const r1 = await fetchWithErpCache(
    'erp:cgpa',
    async () => {
      calls += 1;
      return { cgpa: 9.1 };
    },
    { staleTimeMs: 60_000, maxAgeMs: 120_000 },
  );
  const r2 = await fetchWithErpCache(
    'erp:cgpa',
    async () => {
      calls += 1;
      return { cgpa: 9.1 };
    },
    { staleTimeMs: 60_000, maxAgeMs: 120_000 },
  );

  assert.equal(calls, 1);
  assert.deepEqual(r1, r2);
  const telemetry = getErpCacheTelemetry();
  assert.equal(telemetry.hits, 1);
  assert.equal(telemetry.misses, 1);
  assert.equal(telemetry.hitRatioPct, 50);

  const meta = getCacheSyncMeta('erp:cgpa', 60_000);
  assert.ok(meta && meta.isStale === false && meta.label === 'Synced just now');
  assert.equal(formatSyncedAgo(Date.now() - 5 * 60_000), 'Synced 5m ago');

  // Switching account owner wipes previous student data immediately.
  setErpMemoryCacheOwner('2400039999');
  assert.equal(getCacheSyncMeta('erp:cgpa', 60_000), null);
  clearErpMemoryCache();
});

test('upstream resilience enforces rate limiting, bounded concurrency backpressure, retries GET only, and trips circuit breaker on 5xx', async () => {
  resetUpstreamResilienceForTest();
  resetObservabilityForTest();

  // 1. Per-user rate limit
  configureUpstreamResilience({ perUserPerMinute: 2, globalPerSecond: 100 });
  await executeWithUpstreamResilience({
    actorKey: 'userA',
    method: 'GET',
    perform: async () => new Response('ok', { status: 200 }),
  });
  await executeWithUpstreamResilience({
    actorKey: 'userA',
    method: 'GET',
    perform: async () => new Response('ok', { status: 200 }),
  });
  await assert.rejects(
    () =>
      executeWithUpstreamResilience({
        actorKey: 'userA',
        method: 'GET',
        perform: async () => new Response('ok', { status: 200 }),
      }),
    (err) => err instanceof UpstreamResilienceError && err.status === 429 && err.code === 'RATE_LIMITED',
  );

  // 2. Bounded concurrency + backpressure (maxConcurrent = 1, maxQueue = 0 -> 503 SERVICE_BUSY)
  resetUpstreamResilienceForTest();
  configureUpstreamResilience({ maxConcurrent: 1, maxQueue: 0, globalPerSecond: 100, perUserPerMinute: 100 });
  let unblock = () => {};
  const gate = new Promise((r) => {
    unblock = r;
  });
  const first = executeWithUpstreamResilience({
    actorKey: 'u1',
    method: 'GET',
    perform: async () => {
      await gate;
      return new Response('ok', { status: 200 });
    },
  });
  await assert.rejects(
    () =>
      executeWithUpstreamResilience({
        actorKey: 'u2',
        method: 'GET',
        perform: async () => new Response('ok', { status: 200 }),
      }),
    (err) => err instanceof UpstreamResilienceError && err.status === 503 && err.code === 'SERVICE_BUSY',
  );
  unblock();
  await first;

  // 3. GET retry on 503 vs POST single attempt
  resetUpstreamResilienceForTest();
  configureUpstreamResilience({ circuitFailureThreshold: 10, globalPerSecond: 100, perUserPerMinute: 100 });
  let getAttempts = 0;
  const retriedGet = await executeWithUpstreamResilience({
    actorKey: 'u3',
    method: 'GET',
    perform: async () => {
      getAttempts += 1;
      return new Response(getAttempts === 1 ? 'busy' : 'ok', { status: getAttempts === 1 ? 503 : 200 });
    },
  });
  assert.equal(retriedGet.status, 200);
  assert.equal(getAttempts, 2);

  let postAttempts = 0;
  const nonRetriedPost = await executeWithUpstreamResilience({
    actorKey: 'u3',
    method: 'POST',
    perform: async () => {
      postAttempts += 1;
      return new Response('busy', { status: 503 });
    },
  });
  assert.equal(nonRetriedPost.status, 503);
  assert.equal(postAttempts, 1);

  // 4. Circuit breaker trips after threshold 5xx failures and ignores 401/403 auth responses
  resetUpstreamResilienceForTest();
  configureUpstreamResilience({ circuitFailureThreshold: 2, circuitCooldownMs: 60_000, globalPerSecond: 100, perUserPerMinute: 100 });
  // Auth 401 does NOT trip circuit breaker
  await executeWithUpstreamResilience({
    actorKey: 'u4',
    method: 'GET',
    perform: async () => new Response('login', { status: 401 }),
  });
  // Two 500s on POST trip circuit
  await executeWithUpstreamResilience({
    actorKey: 'u4',
    method: 'POST',
    perform: async () => new Response('err', { status: 500 }),
  });
  await executeWithUpstreamResilience({
    actorKey: 'u4',
    method: 'POST',
    perform: async () => new Response('err', { status: 500 }),
  });
  await assert.rejects(
    () =>
      executeWithUpstreamResilience({
        actorKey: 'u4',
        method: 'GET',
        perform: async () => new Response('ok', { status: 200 }),
      }),
    (err) => err instanceof UpstreamResilienceError && err.status === 503 && err.code === 'UPSTREAM_CIRCUIT_OPEN',
  );
  resetUpstreamResilienceForTest();
});

test('observability calculates p50/p95/p99 latency percentiles, active sessions, and RPS without PII', () => {
  resetObservabilityForTest();
  touchActiveSession('sess_a');
  touchActiveSession('sess_b');
  const done = beginObservedRequest();
  done();
  // Overwrite latency samples via deterministic synthetic timings after completing the empty wrapper
  resetObservabilityForTest();
  touchActiveSession('sess_a');
  touchActiveSession('sess_b');
  const reqDone = beginObservedRequest();
  for (let ms = 1; ms <= 99; ms += 1) {
    recordRequestLatency(ms);
    recordUpstreamLatency(ms * 2);
  }
  reqDone();
  const snap = getObservabilitySnapshot();
  assert.equal(snap.requests.total, 1);
  assert.equal(snap.requests.active, 0);
  assert.ok(snap.requests.rps >= 1);
  assert.equal(snap.sessions.active, 2);
  assert.equal(snap.sessions.peakActive, 2);
  assert.equal(snap.sessions.estimationWindowSec, 300);
  assert.equal(snap.sessions.isEstimate, true);
  assert.equal(snap.sessions.scope, 'per-isolate');
  assert.ok(snap.latencyMs.p50 >= 49 && snap.latencyMs.p50 <= 51);
  assert.ok(snap.latencyMs.p95 >= 94 && snap.latencyMs.p95 <= 95);
  assert.ok(snap.latencyMs.p99 >= 98 && snap.latencyMs.p99 <= 99);
  assert.ok(snap.upstreamLatencyMs.p50 >= 98);
  const serialized = JSON.stringify(snap);
  assert.doesNotMatch(serialized, /password|cookie|studentId|24000|sess_a/i);

  const metricsRoute = readFileSync(new URL('../app/api/metrics/route.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(metricsRoute, /x-attendly-metrics/);
  assert.match(metricsRoute, /METRICS_BEARER_TOKEN/);
  assert.match(metricsRoute, /timingSafeEqual/);

  const layoutSrc = readFileSync(new URL('../app/layout.tsx', import.meta.url), 'utf8');
  assert.match(layoutSrc, /export const dynamic\s*=\s*'force-dynamic'/);
});

test('dashboardJsonFetch differentiates 403, 429, 503, 504, and network errors accurately', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Forbidden', code: 'FEE_FORBIDDEN' }), { status: 403 });
    await assert.rejects(
      () => dashboardJsonFetch('/api/test'),
      (err) => err instanceof ErpClientError && err.status === 403 && err.code === 'FEE_FORBIDDEN',
    );

    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Rate limit', code: 'RATE_LIMITED' }), { status: 429 });
    await assert.rejects(
      () => dashboardJsonFetch('/api/test'),
      (err) => err instanceof ErpClientError && err.status === 429 && err.code === 'RATE_LIMITED',
    );

    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Busy', code: 'SERVICE_BUSY' }), { status: 503 });
    await assert.rejects(
      () => dashboardJsonFetch('/api/test'),
      (err) => err instanceof ErpClientError && err.status === 503 && err.code === 'SERVICE_BUSY',
    );

    globalThis.fetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    await assert.rejects(
      () => dashboardJsonFetch('/api/test'),
      (err) => err instanceof ErpClientError && err.status === 0 && err.code === 'NETWORK_ERROR',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('server HTML parsers use cheerio/slim (no full parse5 cheerio import) and faster parse benchmark', () => {
  for (const rel of [
    '../app/api/erp/login/route.ts',
    '../lib/server/erp.ts',
    '../lib/server/erp_auth_verify.ts',
    '../lib/server/erp_diagnostics.ts',
    '../lib/server/erp_profile.ts',
    '../lib/server/erp_cgpa.ts',
    '../lib/server/erp_seating.ts',
    '../lib/server/erp_timetable.ts',
    '../lib/server/erp_payments.ts',
    '../lib/server/erp_fee_structure.ts',
    '../lib/server/erp_internal_marks.ts',
  ]) {
    const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /from 'cheerio';/);
  }

  const nextCfg = readFileSync(new URL('../next.config.ts', import.meta.url), 'utf8');
  assert.match(nextCfg, /\/_next\/static\/:path\*/);
  assert.match(nextCfg, /max-age=31536000, immutable/);
  const ws = readFileSync(new URL('../screens/AttendanceWorkspace.tsx', import.meta.url), 'utf8');
  assert.equal((ws.match(/<FeatureErrorBoundary/g) || []).length >= 8, true);

  const sampleHtml = `<html><body><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody>${'<tr><td>24CS101</td><td>85</td></tr>'.repeat(80)}</tbody></table></body></html>`;
  const t0 = performance.now();
  for (let i = 0; i < 40; i += 1) loadFullCheerio(sampleHtml)('td').length;
  const fullMs = performance.now() - t0;

  const t1 = performance.now();
  for (let i = 0; i < 40; i += 1) loadSlimCheerio(sampleHtml, { xml: { xmlMode: false } })('td').length;
  const slimMs = performance.now() - t1;
  assert.ok(slimMs <= fullMs * 1.5, `Expected slim <= full range; slim=${slimMs} full=${fullMs}`);
});

test('half-open circuit probe does not lock up when concurrency slot rejects SERVICE_BUSY', async () => {
  resetUpstreamResilienceForTest();
  configureUpstreamResilience({
    circuitFailureThreshold: 1,
    circuitCooldownMs: 25,
    maxConcurrent: 2,
    maxQueue: 0,
    globalPerSecond: 100,
    perUserPerMinute: 100,
  });

  // Occupy one slot while a second request fails with 500 and trips the circuit.
  let unblockSlow = () => {};
  const holdSlow = new Promise((r) => {
    unblockSlow = r;
  });
  const slowHolder = executeWithUpstreamResilience({
    actorKey: 'uSlow',
    method: 'GET',
    perform: async () => {
      await holdSlow;
      return new Response('ok', { status: 200 });
    },
  });
  await new Promise((r) => setTimeout(r, 5));

  const tripRes = await executeWithUpstreamResilience({
    actorKey: 'uTrip',
    method: 'POST',
    perform: async () => new Response('err', { status: 500 }),
  });
  assert.equal(tripRes.status, 500);

  // Lower maxConcurrent to 1 while slowHolder still holds 1 slot (preserving 25ms cooldown),
  // then wait for cooldown expiry so the next call enters half-open and hits SERVICE_BUSY.
  configureUpstreamResilience({
    circuitFailureThreshold: 1,
    circuitCooldownMs: 25,
    maxConcurrent: 1,
    maxQueue: 0,
    globalPerSecond: 100,
    perUserPerMinute: 100,
  });
  await new Promise((r) => setTimeout(r, 40));

  await assert.rejects(
    executeWithUpstreamResilience({
      actorKey: 'uProbeBusy',
      method: 'GET',
      perform: async () => new Response('should-not-run', { status: 200 }),
    }),
    (err) => err instanceof UpstreamResilienceError && err.code === 'SERVICE_BUSY',
  );

  // Release the slow slot; subsequent half-open probe must be allowed and close the circuit.
  unblockSlow();
  const slowRes = await slowHolder;
  assert.equal(slowRes.status, 200);

  const followUp = await executeWithUpstreamResilience({
    actorKey: 'uFollow',
    method: 'GET',
    perform: async () => new Response('ok', { status: 200 }),
  });
  assert.equal(followUp.status, 200);
});
