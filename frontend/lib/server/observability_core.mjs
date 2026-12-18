/**
 * Privacy-safe in-memory observability metrics for KLAttendly API workers.
 * NEVER records student IDs, credentials, cookies, tokens, marks, or financial values.
 */

const LATENCY_WINDOW = 512;
const latencies = new Float64Array(LATENCY_WINDOW);
let latencyCount = 0;
let latencyCursor = 0;

const upstreamLatencies = new Float64Array(LATENCY_WINDOW);
let upstreamLatencyCount = 0;
let upstreamLatencyCursor = 0;

const RPS_WINDOW_SEC = 60;
const rpsBuckets = new Uint32Array(RPS_WINDOW_SEC);
const rpsEpochSec = new Int32Array(RPS_WINDOW_SEC);

const SESSION_TTL_MS = 5 * 60_000;
const MAX_TRACKED_SESSIONS = 8192;
const activeSessions = new Map();
let peakActiveSessions = 0;

let startedAtMs = Date.now();
let totalRequests = 0;
let activeRequests = 0;
let peakActiveRequests = 0;
let upstreamTotal = 0;
let upstreamFailures = 0;
let retryCount = 0;
let rateLimitedCount = 0;
let backpressureRejectedCount = 0;
let circuitTrips = 0;
let currentCircuitState = 'closed';

const errorsByBucket = {
  auth401: 0,
  forbidden403: 0,
  rateLimited429: 0,
  serviceBusy503: 0,
  timeout504: 0,
  upstream5xx: 0,
  other4xx: 0,
};

let clientReportSamples = 0;
let clientCacheHits = 0;
let clientCacheMisses = 0;

export function resetObservabilityForTest() {
  startedAtMs = Date.now();
  totalRequests = 0;
  activeRequests = 0;
  peakActiveRequests = 0;
  upstreamTotal = 0;
  upstreamFailures = 0;
  retryCount = 0;
  rateLimitedCount = 0;
  backpressureRejectedCount = 0;
  circuitTrips = 0;
  currentCircuitState = 'closed';
  latencyCount = 0;
  latencyCursor = 0;
  latencies.fill(0);
  upstreamLatencyCount = 0;
  upstreamLatencyCursor = 0;
  upstreamLatencies.fill(0);
  rpsBuckets.fill(0);
  rpsEpochSec.fill(0);
  activeSessions.clear();
  peakActiveSessions = 0;
  for (const key of Object.keys(errorsByBucket)) {
    errorsByBucket[key] = 0;
  }
  clientReportSamples = 0;
  clientCacheHits = 0;
  clientCacheMisses = 0;
}

function recordRpsTick(nowMs = Date.now()) {
  const sec = Math.floor(nowMs / 1000);
  const slot = sec % RPS_WINDOW_SEC;
  if (rpsEpochSec[slot] !== sec) {
    rpsEpochSec[slot] = sec;
    rpsBuckets[slot] = 1;
  } else {
    rpsBuckets[slot] += 1;
  }
}

function computeRecentRps(nowMs = Date.now()) {
  const nowSec = Math.floor(nowMs / 1000);
  let sum = 0;
  let activeSlots = 0;
  for (let i = 0; i < RPS_WINDOW_SEC; i += 1) {
    if (rpsEpochSec[i] > nowSec - RPS_WINDOW_SEC && rpsEpochSec[i] <= nowSec) {
      sum += rpsBuckets[i];
      activeSlots += 1;
    }
  }
  const denom = Math.max(1, activeSlots);
  return Math.round((sum / denom) * 100) / 100;
}

/**
 * Record privacy-safe concurrent active session presence using an opaque non-identifying key.
 */
export function touchActiveSession(ephemeralKey, nowMs = Date.now()) {
  if (!ephemeralKey || typeof ephemeralKey !== 'string') return;
  const key = ephemeralKey.slice(0, 16);
  if (activeSessions.has(key)) {
    activeSessions.delete(key);
  } else if (activeSessions.size >= MAX_TRACKED_SESSIONS) {
    const cutoff = nowMs - SESSION_TTL_MS;
    for (const [k, ts] of activeSessions.entries()) {
      if (ts < cutoff) activeSessions.delete(k);
      if (activeSessions.size < MAX_TRACKED_SESSIONS * 0.75) break;
    }
    if (activeSessions.size >= MAX_TRACKED_SESSIONS) {
      const oldest = activeSessions.keys().next().value;
      if (oldest !== undefined) activeSessions.delete(oldest);
    }
  }
  activeSessions.set(key, nowMs);
  if (activeSessions.size > peakActiveSessions) {
    peakActiveSessions = activeSessions.size;
  }
}

function countActiveSessions(nowMs = Date.now()) {
  const cutoff = nowMs - SESSION_TTL_MS;
  for (const [k, ts] of activeSessions.entries()) {
    if (ts < cutoff) activeSessions.delete(k);
  }
  return activeSessions.size;
}

export function removeActiveSession(ephemeralKey) {
  if (!ephemeralKey || typeof ephemeralKey !== 'string') return;
  activeSessions.delete(ephemeralKey.slice(0, 16));
}

export function beginObservedRequest() {
  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  totalRequests += 1;
  activeRequests += 1;
  if (activeRequests > peakActiveRequests) {
    peakActiveRequests = activeRequests;
  }
  recordRpsTick();
  let finished = false;
  return () => {
    if (finished) return;
    finished = true;
    activeRequests = Math.max(0, activeRequests - 1);
    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs;
    recordRequestLatency(elapsed);
  };
}

export function recordRequestLatency(durationMs) {
  if (!Number.isFinite(durationMs) || durationMs < 0) return;
  latencies[latencyCursor] = durationMs;
  latencyCursor = (latencyCursor + 1) % LATENCY_WINDOW;
  if (latencyCount < LATENCY_WINDOW) latencyCount += 1;
}

export function recordUpstreamLatency(durationMs) {
  if (!Number.isFinite(durationMs) || durationMs < 0) return;
  upstreamLatencies[upstreamLatencyCursor] = durationMs;
  upstreamLatencyCursor = (upstreamLatencyCursor + 1) % LATENCY_WINDOW;
  if (upstreamLatencyCount < LATENCY_WINDOW) upstreamLatencyCount += 1;
}

export function recordErrorStatus(status, reason) {
  if (reason === 'rate_limit' || status === 429) {
    rateLimitedCount += 1;
    errorsByBucket.rateLimited429 += 1;
    return;
  }
  if (reason === 'backpressure' || status === 503) {
    if (reason === 'backpressure') backpressureRejectedCount += 1;
    errorsByBucket.serviceBusy503 += 1;
    return;
  }
  if (reason === 'timeout' || status === 504) {
    errorsByBucket.timeout504 += 1;
    return;
  }
  if (status === 401) errorsByBucket.auth401 += 1;
  else if (status === 403) errorsByBucket.forbidden403 += 1;
  else if (status >= 500) errorsByBucket.upstream5xx += 1;
  else if (status >= 400) errorsByBucket.other4xx += 1;
}

export function recordUpstreamOutcome(ok) {
  upstreamTotal += 1;
  if (!ok) upstreamFailures += 1;
}

export function recordUpstreamRetry() {
  retryCount += 1;
}

export function recordCircuitTransition(nextState) {
  if (nextState === 'open' && currentCircuitState !== 'open') {
    circuitTrips += 1;
  }
  currentCircuitState = nextState;
}

export function recordClientCacheTelemetry(hitsDelta, missesDelta) {
  if (Number.isFinite(hitsDelta) && hitsDelta > 0) {
    clientCacheHits += Math.min(1000, Math.floor(hitsDelta));
  }
  if (Number.isFinite(missesDelta) && missesDelta > 0) {
    clientCacheMisses += Math.min(1000, Math.floor(missesDelta));
  }
  clientReportSamples += 1;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] * 100) / 100;
}

function summarizeLatencies(buf, count) {
  const sampleSlice = [];
  for (let i = 0; i < count; i += 1) {
    sampleSlice.push(buf[i]);
  }
  sampleSlice.sort((a, b) => a - b);
  const avg = sampleSlice.length
    ? Math.round((sampleSlice.reduce((s, v) => s + v, 0) / sampleSlice.length) * 100) / 100
    : 0;
  return {
    samples: sampleSlice.length,
    avg,
    p50: percentile(sampleSlice, 50),
    p95: percentile(sampleSlice, 95),
    p99: percentile(sampleSlice, 99),
  };
}

export function getObservabilitySnapshot() {
  const nowMs = Date.now();
  const latencySummary = summarizeLatencies(latencies, latencyCount);
  const upstreamLatencySummary = summarizeLatencies(upstreamLatencies, upstreamLatencyCount);

  const totalErrorResponses =
    errorsByBucket.upstream5xx +
    errorsByBucket.serviceBusy503 +
    errorsByBucket.timeout504 +
    errorsByBucket.rateLimited429;

  const upstreamAvailabilityPct =
    upstreamTotal > 0
      ? Math.round(((upstreamTotal - upstreamFailures) / upstreamTotal) * 10_000) / 100
      : 100;

  const cacheTotal = clientCacheHits + clientCacheMisses;
  const cacheHitRatio = cacheTotal > 0 ? Math.round((clientCacheHits / cacheTotal) * 10_000) / 100 : null;

  const runtimeUsage = {};
  try {
    if (typeof process !== 'undefined' && typeof process.memoryUsage === 'function') {
      const mem = process.memoryUsage();
      runtimeUsage.rssMb = Math.round((mem.rss / 1_048_576) * 10) / 10;
      runtimeUsage.heapUsedMb = Math.round((mem.heapUsed / 1_048_576) * 10) / 10;
    }
    if (typeof process !== 'undefined' && typeof process.cpuUsage === 'function') {
      const cpu = process.cpuUsage();
      runtimeUsage.cpuUserMs = Math.round(cpu.user / 1000);
      runtimeUsage.cpuSystemMs = Math.round(cpu.system / 1000);
    }
  } catch {
    /* Workers/Edge runtime may omit Node process stats cleanly. */
  }

  return {
    uptimeMs: Math.max(0, nowMs - startedAtMs),
    sessions: {
      active: countActiveSessions(nowMs),
      peakActive: peakActiveSessions,
      estimationWindowSec: Math.round(SESSION_TTL_MS / 1000),
      isEstimate: true,
      scope: 'per-isolate',
    },
    requests: {
      total: totalRequests,
      active: activeRequests,
      peakActive: peakActiveRequests,
      rps: computeRecentRps(nowMs),
      rateLimited: rateLimitedCount,
      backpressureRejected: backpressureRejectedCount,
      retries: retryCount,
    },
    latencyMs: latencySummary,
    upstreamLatencyMs: upstreamLatencySummary,
    errors: {
      ...errorsByBucket,
      serverErrorRatePct:
        totalRequests > 0 ? Math.round((totalErrorResponses / totalRequests) * 10_000) / 100 : 0,
    },
    upstream: {
      total: upstreamTotal,
      failures: upstreamFailures,
      availabilityPct: upstreamAvailabilityPct,
      circuitState: currentCircuitState,
      circuitTrips,
    },
    cache: {
      clientReportSamples,
      hits: clientCacheHits,
      misses: clientCacheMisses,
      hitRatioPct: cacheHitRatio,
    },
    runtime: runtimeUsage,
  };
}
