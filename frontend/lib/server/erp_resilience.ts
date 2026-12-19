import {
  recordCircuitTransition,
  recordErrorStatus,
  recordUpstreamOutcome,
  recordUpstreamRetry,
} from './observability_core.mjs';

export type ResilienceErrorCode =
  | 'RATE_LIMITED'
  | 'SERVICE_BUSY'
  | 'UPSTREAM_CIRCUIT_OPEN'
  | 'UPSTREAM_TIMEOUT';

export class UpstreamResilienceError extends Error {
  status: number;
  code: ResilienceErrorCode;
  retryAfterSec: number;

  constructor(message: string, status: number, code: ResilienceErrorCode, retryAfterSec = 2) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

export interface ResilienceConfig {
  maxConcurrent: number;
  maxQueue: number;
  perUserPerMinute: number;
  globalPerSecond: number;
  circuitFailureThreshold: number;
  circuitCooldownMs: number;
}

const DEFAULT_CONFIG: ResilienceConfig = {
  maxConcurrent: 64,
  maxQueue: 256,
  perUserPerMinute: 90,
  globalPerSecond: 350,
  circuitFailureThreshold: 8,
  circuitCooldownMs: 15_000,
};

let activeConfig: ResilienceConfig = { ...DEFAULT_CONFIG };
let inFlight = 0;
const waitQueue: Array<{ resolve: () => void; reject: (err: Error) => void }> = [];

// Sliding-window rate limit buckets (bounded to avoid memory growth).
const MAX_RATE_KEYS = 4096;
const userWindows = new Map<string, { windowStartMs: number; count: number }>();
let globalWindowStartMs = 0;
let globalWindowCount = 0;

// Circuit breaker state (trips only on 5xx / timeout / network errors, never 401/403).
let consecutiveFailures = 0;
let circuitState: 'closed' | 'open' | 'half-open' = 'closed';
let circuitOpenedAtMs = 0;
let halfOpenProbeInFlight = false;

export function configureUpstreamResilience(partial: Partial<ResilienceConfig>): void {
  activeConfig = { ...DEFAULT_CONFIG, ...partial };
}

export function resetUpstreamResilienceForTest(): void {
  activeConfig = { ...DEFAULT_CONFIG };
  inFlight = 0;
  while (waitQueue.length > 0) {
    const waiter = waitQueue.shift();
    waiter?.reject(new Error('Resilience reset'));
  }
  userWindows.clear();
  globalWindowStartMs = 0;
  globalWindowCount = 0;
  consecutiveFailures = 0;
  circuitState = 'closed';
  circuitOpenedAtMs = 0;
  halfOpenProbeInFlight = false;
  recordCircuitTransition('closed');
}

export function getResilienceState() {
  return {
    scope: 'per-isolate' as const,
    inFlight,
    queued: waitQueue.length,
    circuitState,
    consecutiveFailures,
    rateKeysTracked: userWindows.size,
  };
}

function enforceRateLimits(actorKey: string, now: number): void {
  // Global 1-second burst cap
  if (now - globalWindowStartMs >= 1000) {
    globalWindowStartMs = now;
    globalWindowCount = 1;
  } else {
    globalWindowCount += 1;
    if (globalWindowCount > activeConfig.globalPerSecond) {
      recordErrorStatus(429, 'rate_limit');
      throw new UpstreamResilienceError(
        'Server is handling peak request volume right now. Please retry shortly.',
        429,
        'RATE_LIMITED',
        2,
      );
    }
  }

  // Per-session 60-second sliding cap (never stores raw IDs/cookies)
  if (actorKey) {
    if (userWindows.size >= MAX_RATE_KEYS) {
      for (const [k, entry] of userWindows.entries()) {
        if (now - entry.windowStartMs >= 60_000) {
          userWindows.delete(k);
        }
        if (userWindows.size < MAX_RATE_KEYS * 0.75) break;
      }
      if (userWindows.size >= MAX_RATE_KEYS) {
        const oldest = userWindows.keys().next().value;
        if (oldest !== undefined) userWindows.delete(oldest);
      }
    }

    const bucket = userWindows.get(actorKey);
    if (!bucket || now - bucket.windowStartMs >= 60_000) {
      userWindows.set(actorKey, { windowStartMs: now, count: 1 });
    } else {
      bucket.count += 1;
      if (bucket.count > activeConfig.perUserPerMinute) {
        const waitSec = Math.max(1, Math.ceil((60_000 - (now - bucket.windowStartMs)) / 1000));
        recordErrorStatus(429, 'rate_limit');
        throw new UpstreamResilienceError(
          'Too many ERP requests in a short window. Please pause a moment and retry.',
          429,
          'RATE_LIMITED',
          waitSec,
        );
      }
    }
  }
}

function checkCircuitBeforeCall(now: number): boolean {
  if (circuitState === 'open') {
    if (now - circuitOpenedAtMs < activeConfig.circuitCooldownMs) {
      const remaining = Math.max(
        1,
        Math.ceil((activeConfig.circuitCooldownMs - (now - circuitOpenedAtMs)) / 1000),
      );
      recordErrorStatus(503, 'backpressure');
      throw new UpstreamResilienceError(
        'University ERP is temporarily unresponsive. Cooling down before retrying.',
        503,
        'UPSTREAM_CIRCUIT_OPEN',
        remaining,
      );
    }
    circuitState = 'half-open';
    recordCircuitTransition('half-open');
  }
  if (circuitState === 'half-open') {
    if (halfOpenProbeInFlight) {
      recordErrorStatus(503, 'backpressure');
      throw new UpstreamResilienceError(
        'Verifying University ERP recovery. Please retry in a second.',
        503,
        'UPSTREAM_CIRCUIT_OPEN',
        2,
      );
    }
    halfOpenProbeInFlight = true;
    return true;
  }
  return false;
}

function onUpstreamSuccess(isHalfOpenProbe: boolean): void {
  consecutiveFailures = 0;
  if (isHalfOpenProbe) halfOpenProbeInFlight = false;
  if (circuitState !== 'closed') {
    circuitState = 'closed';
    recordCircuitTransition('closed');
  }
  recordUpstreamOutcome(true);
}

function onUpstreamFailure(isHalfOpenProbe: boolean, countTowardBreaker: boolean, now: number): void {
  if (isHalfOpenProbe) halfOpenProbeInFlight = false;
  recordUpstreamOutcome(false);
  if (!countTowardBreaker) return;

  consecutiveFailures += 1;
  if (circuitState === 'half-open' || consecutiveFailures >= activeConfig.circuitFailureThreshold) {
    circuitState = 'open';
    circuitOpenedAtMs = now;
    recordCircuitTransition('open');
  }
}

async function acquireConcurrencySlot(signal?: AbortSignal): Promise<() => void> {
  if (signal?.aborted) {
    const abortErr = new Error('The operation was aborted.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }
  if (inFlight < activeConfig.maxConcurrent) {
    inFlight += 1;
  } else if (waitQueue.length >= activeConfig.maxQueue) {
    recordErrorStatus(503, 'backpressure');
    throw new UpstreamResilienceError(
      'KLAttendly server is currently at capacity. Please retry in a few seconds.',
      503,
      'SERVICE_BUSY',
      2,
    );
  } else {
    await new Promise<void>((resolve, reject) => {
      const entry = {
        resolve: () => {
          signal?.removeEventListener('abort', onAbort);
          inFlight += 1;
          resolve();
        },
        reject: (err: Error) => {
          signal?.removeEventListener('abort', onAbort);
          reject(err);
        },
      };
      const onAbort = () => {
        const idx = waitQueue.indexOf(entry);
        if (idx >= 0) waitQueue.splice(idx, 1);
        const abortErr = new Error('The operation was aborted.');
        abortErr.name = 'AbortError';
        entry.reject(abortErr);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      waitQueue.push(entry);
    });
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    inFlight = Math.max(0, inFlight - 1);
    const next = waitQueue.shift();
    if (next) next.resolve();
  };
}

function jitteredDelayMs(attemptIndex: number): number {
  const base = 75 * 2 ** attemptIndex; // 75ms -> 150ms
  return Math.round(Math.random() * Math.min(350, base));
}

async function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('The operation was aborted.');
      err.name = 'AbortError';
      reject(err);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

/**
 * Execute an upstream ERP fetch protected by rate limits, circuit breaker, bounded concurrency,
 * and jittered exponential backoff for idempotent GET requests.
 */
export async function executeWithUpstreamResilience(params: {
  actorKey: string;
  method: string;
  signal?: AbortSignal;
  perform: () => Promise<Response>;
}): Promise<Response> {
  const { actorKey, method, signal, perform } = params;
  const now = Date.now();
  enforceRateLimits(actorKey, now);
  const isHalfOpenProbe = checkCircuitBeforeCall(now);

  let release: () => void;
  try {
    release = await acquireConcurrencySlot(signal);
  } catch (err) {
    if (isHalfOpenProbe) halfOpenProbeInFlight = false;
    throw err;
  }
  const maxAttempts = method.toUpperCase() === 'GET' && !isHalfOpenProbe ? 2 : 1;

  try {
    let lastError: unknown;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (signal?.aborted) {
        const abortErr = new Error('The operation was aborted.');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      if (attempt > 0) {
        recordUpstreamRetry();
        await sleepWithAbort(jitteredDelayMs(attempt - 1), signal);
      }

      try {
        const response = await perform();
        if (response.status >= 500 || response.status === 429) {
          if (isRetryableStatus(response.status) && attempt + 1 < maxAttempts) {
            continue;
          }
          onUpstreamFailure(isHalfOpenProbe, response.status >= 500, Date.now());
          return response;
        }
        onUpstreamSuccess(isHalfOpenProbe);
        return response;
      } catch (err) {
        lastError = err;
        const isTimeout =
          err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
        if (!signal?.aborted && !isTimeout && attempt + 1 < maxAttempts) {
          continue;
        }
        onUpstreamFailure(isHalfOpenProbe, !signal?.aborted || isTimeout, Date.now());
        throw err;
      }
    }
    throw lastError;
  } finally {
    release();
  }
}
