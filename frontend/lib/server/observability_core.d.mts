export type CircuitStateSnapshot = 'closed' | 'open' | 'half-open';
export type ErrorBucket =
  | 'auth401'
  | 'forbidden403'
  | 'rateLimited429'
  | 'serviceBusy503'
  | 'timeout504'
  | 'upstream5xx'
  | 'other4xx';

export type LatencyPercentileSummary = {
  samples: number;
  avg: number;
  p50: number;
  p95: number;
  p99: number;
};

export function resetObservabilityForTest(): void;
export function touchActiveSession(ephemeralKey: string, nowMs?: number): void;
export function removeActiveSession(ephemeralKey: string): void;
export function beginObservedRequest(): () => void;
export function recordRequestLatency(durationMs: number): void;
export function recordUpstreamLatency(durationMs: number): void;
export function recordErrorStatus(
  status: number,
  reason?: 'rate_limit' | 'backpressure' | 'timeout',
): void;
export function recordUpstreamOutcome(ok: boolean): void;
export function recordUpstreamRetry(): void;
export function recordCircuitTransition(nextState: CircuitStateSnapshot): void;
export function recordClientCacheTelemetry(hitsDelta: number, missesDelta: number): void;
export function getObservabilitySnapshot(): {
  uptimeMs: number;
  sessions: {
    active: number;
    peakActive: number;
    estimationWindowSec: number;
    isEstimate: boolean;
    scope: 'per-isolate';
  };
  requests: {
    total: number;
    active: number;
    peakActive: number;
    rps: number;
    rateLimited: number;
    backpressureRejected: number;
    retries: number;
  };
  latencyMs: LatencyPercentileSummary;
  upstreamLatencyMs: LatencyPercentileSummary;
  errors: Record<ErrorBucket, number> & { serverErrorRatePct: number };
  upstream: {
    total: number;
    failures: number;
    availabilityPct: number;
    circuitState: CircuitStateSnapshot;
    circuitTrips: number;
  };
  cache: {
    clientReportSamples: number;
    hits: number;
    misses: number;
    hitRatioPct: number | null;
  };
  runtime: {
    rssMb?: number;
    heapUsedMb?: number;
    cpuUserMs?: number;
    cpuSystemMs?: number;
  };
};
