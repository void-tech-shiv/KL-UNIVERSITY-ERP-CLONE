/**
 * Privacy-safe in-memory observability metrics for KLAttendly API workers.
 * NEVER records student IDs, credentials, cookies, tokens, marks, or financial values.
 */

const LATENCY_WINDOW = 512;
const latencies = new Float64Array(LATENCY_WINDOW);
let latencyCount = 0;
let latencyCursor = 0;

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
  for (const key of Object.keys(errorsByBucket)) {
    errorsByBucket[key] = 0;
  }
  clientReportSamples = 0;
  clientCacheHits = 0;
  clientCacheMisses = 0;
}

export function beginObservedRequest() {
  totalRequests += 1;
  activeRequests += 1;
  if (activeRequests > peakActiveRequests) {
    peakActiveRequests = activeRequests;
  }
  let finished = false;
  return () => {
    if (finished) return;
    finished = true;
    activeRequests = Math.max(0, activeRequests - 1);
  };
}

export function recordRequestLatency(durationMs) {
  if (!Number.isFinite(durationMs) || durationMs < 0) return;
  latencies[latencyCursor] = durationMs;
  latencyCursor = (latencyCursor + 1) % LATENCY_WINDOW;
  if (latencyCount < LATENCY_WINDOW) latencyCount += 1;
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

export function getObservabilitySnapshot() {
  const sampleSlice = [];
  for (let i = 0; i < latencyCount; i += 1) {
    sampleSlice.push(latencies[i]);
  }
  sampleSlice.sort((a, b) => a - b);

  const avgMs = sampleSlice.length
    ? Math.round((sampleSlice.reduce((s, v) => s + v, 0) / sampleSlice.length) * 100) / 100
    : 0;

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
    uptimeMs: Math.max(0, Date.now() - startedAtMs),
    requests: {
      total: totalRequests,
      active: activeRequests,
      peakActive: peakActiveRequests,
      rateLimited: rateLimitedCount,
      backpressureRejected: backpressureRejectedCount,
      retries: retryCount,
    },
    latencyMs: {
      samples: sampleSlice.length,
      avg: avgMs,
      p50: percentile(sampleSlice, 50),
      p95: percentile(sampleSlice, 95),
      p99: percentile(sampleSlice, 99),
    },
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
