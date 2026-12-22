/**
 * Bounded per-account session cache, in-flight request deduplicator, and encrypted
 * persistent device vault bridge (via offline_vault.ts).
 */
import {
  hasWebVaultSupport,
  readEncryptedModule,
  writeEncryptedModule,
} from './offline_vault_core.mjs';

type CacheRecord = {
  value: unknown;
  cachedAt: number;
  maxAgeMs: number;
};

type InflightRecord = {
  generation: number;
  controller: AbortController;
  waiters: number;
  promise: Promise<unknown>;
};

export type CacheSyncMeta = {
  cachedAt: number;
  isStale: boolean;
  label: string;
};

const MAX_CACHE_ENTRIES = 28;

const cacheStore = new Map<string, CacheRecord>();
const inflightStore = new Map<string, InflightRecord>();

let activeOwnerId = '';
let cacheGeneration = 0;
let hitCount = 0;
let missCount = 0;
let pendingTelemetryHits = 0;
let pendingTelemetryMisses = 0;
let telemetryTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleTelemetryFlush(): void {
  if (typeof window === 'undefined' || telemetryTimer !== null) return;
  telemetryTimer = setTimeout(() => {
    telemetryTimer = null;
    if (pendingTelemetryHits === 0 && pendingTelemetryMisses === 0) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const hits = pendingTelemetryHits;
    const misses = pendingTelemetryMisses;
    pendingTelemetryHits = 0;
    pendingTelemetryMisses = 0;
    void fetch('/api/metrics', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hits, misses }),
      keepalive: true,
    }).catch(() => {});
  }, 4000);
}

export function getErpCacheTelemetry() {
  const total = hitCount + missCount;
  return {
    hits: hitCount,
    misses: missCount,
    entries: cacheStore.size,
    maxEntries: MAX_CACHE_ENTRIES,
    hitRatioPct: total > 0 ? Math.round((hitCount / total) * 10_000) / 100 : 0,
  };
}

export function formatSyncedAgo(timestampMs: number, nowMs = Date.now()): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return 'Not synced yet';
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 45) return 'Synced just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Synced ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `Synced ${diffHr}h ago`;
}

export function getCacheSyncMeta(key: string, staleTimeMs = 120_000): CacheSyncMeta | null {
  const entry = cacheStore.get(key);
  if (!entry) return null;
  const age = Date.now() - entry.cachedAt;
  if (age > entry.maxAgeMs) return null;
  return {
    cachedAt: entry.cachedAt,
    isStale: age >= staleTimeMs,
    label: formatSyncedAgo(entry.cachedAt),
  };
}

function abortAllInflight() {
  for (const record of inflightStore.values()) {
    try {
      record.controller.abort();
    } catch {
      /* Ignore abort errors. */
    }
  }
  inflightStore.clear();
}

export function clearErpMemoryCache(): void {
  cacheGeneration += 1;
  cacheStore.clear();
  abortAllInflight();
  hitCount = 0;
  missCount = 0;
  pendingTelemetryHits = 0;
  pendingTelemetryMisses = 0;
  if (telemetryTimer !== null) {
    clearTimeout(telemetryTimer);
    telemetryTimer = null;
  }
}

export function setErpMemoryCacheOwner(ownerId: string): void {
  const normalized = ownerId.trim();
  if (normalized === activeOwnerId) return;
  const previousOwner = activeOwnerId;
  activeOwnerId = normalized;
  if (previousOwner) {
    clearErpMemoryCache();
  }
}

export function getErpMemoryCacheOwner(): string {
  return activeOwnerId;
}

export function getCachedMemoryValue<T>(key: string, staleTimeMs = 120_000): {
  data: T;
  cachedAt: number;
  isStale: boolean;
} | null {
  const entry = cacheStore.get(key);
  if (!entry) return null;
  const age = Date.now() - entry.cachedAt;
  if (age > entry.maxAgeMs) {
    return null;
  }
  // Refresh LRU order.
  cacheStore.delete(key);
  cacheStore.set(key, entry);
  return {
    data: entry.value as T,
    cachedAt: entry.cachedAt,
    isStale: age >= staleTimeMs,
  };
}

function getStaleAnyMemoryValue<T>(key: string): {
  data: T;
  cachedAt: number;
} | null {
  const entry = cacheStore.get(key);
  if (!entry) return null;
  return {
    data: entry.value as T,
    cachedAt: entry.cachedAt,
  };
}

export function setCachedMemoryValue<T>(
  key: string,
  value: T,
  maxAgeMs = 10 * 60_000,
  cachedAt = Date.now(),
): void {
  if (!activeOwnerId) return;
  if (cacheStore.has(key)) {
    cacheStore.delete(key);
  } else if (cacheStore.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cacheStore.keys().next().value;
    if (oldestKey !== undefined) cacheStore.delete(oldestKey);
  }
  cacheStore.set(key, {
    value,
    cachedAt,
    maxAgeMs,
  });
}

export function invalidateErpMemoryPrefix(prefix: string): void {
  for (const key of [...cacheStore.keys()]) {
    if (key.startsWith(prefix)) cacheStore.delete(key);
  }
}

export function findCachedMemoryEntriesByPrefix<T>(prefix: string): Array<{
  key: string;
  data: T;
  cachedAt: number;
}> {
  const now = Date.now();
  const out: Array<{ key: string; data: T; cachedAt: number }> = [];
  for (const [key, entry] of cacheStore.entries()) {
    if (!key.startsWith(prefix)) continue;
    if (now - entry.cachedAt > entry.maxAgeMs) continue;
    out.push({ key, data: entry.value as T, cachedAt: entry.cachedAt });
  }
  return out;
}

export function pruneErpMemoryCache(keepEntries = 10): void {
  while (cacheStore.size > Math.max(0, keepEntries)) {
    const oldestKey = cacheStore.keys().next().value;
    if (oldestKey === undefined) break;
    cacheStore.delete(oldestKey);
  }
}

function createAbortError(): Error {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

/**
 * Deduplicate simultaneous identical ERP requests across tabs (e.g. Overview + CGPA/Seating/Timetable)
 * while safely scoping abort signals per subscriber and dropping stale generations on logout/switch.
 */
export async function fetchWithErpCache<T>(
  key: string,
  fetcher: (signal: AbortSignal) => Promise<T>,
  options: {
    forceRefresh?: boolean;
    staleTimeMs?: number;
    maxAgeMs?: number;
    signal?: AbortSignal;
    persist?: boolean;
    allowStaleOnError?: boolean;
  } = {},
): Promise<T> {
  const {
    forceRefresh = false,
    staleTimeMs = 120_000,
    maxAgeMs = 10 * 60_000,
    signal,
    persist = true,
    allowStaleOnError = true,
  } = options;

  if (signal?.aborted) {
    throw createAbortError();
  }

  const ownerAtStart = activeOwnerId;
  const vaultEnabled = Boolean(persist && ownerAtStart && hasWebVaultSupport());
  const isOffline =
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' && !navigator.onLine;

  if (!forceRefresh) {
    const hit = getCachedMemoryValue<T>(key, staleTimeMs);
    if (hit && (!hit.isStale || isOffline)) {
      hitCount += 1;
      pendingTelemetryHits += 1;
      scheduleTelemetryFlush();
      return hit.data;
    }
  }

  if (isOffline) {
    const fallbackMem = getStaleAnyMemoryValue<T>(key);
    if (fallbackMem) return fallbackMem.data;
  }

  missCount += 1;
  pendingTelemetryMisses += 1;
  scheduleTelemetryFlush();

  const startGen = cacheGeneration;
  let record = !forceRefresh ? inflightStore.get(key) : undefined;

  if (!record || record.generation !== startGen) {
    const controller = new AbortController();
    const promise = (async () => {
      try {
        let persistedFallback: { payload: T; syncedAt: number } | null = null;
        if (!forceRefresh && vaultEnabled) {
          persistedFallback = await readEncryptedModule<T>(ownerAtStart, key);
          if (controller.signal.aborted || cacheGeneration !== startGen) {
            throw createAbortError();
          }
          if (persistedFallback) {
            setCachedMemoryValue(
              key,
              persistedFallback.payload,
              maxAgeMs,
              persistedFallback.syncedAt,
            );
            const age = Date.now() - persistedFallback.syncedAt;
            if (age < staleTimeMs || isOffline) {
              return persistedFallback.payload;
            }
          }
        }

        const result = await fetcher(controller.signal);
        if (cacheGeneration === startGen && !controller.signal.aborted) {
          const syncedAt = Date.now();
          setCachedMemoryValue(key, result, maxAgeMs, syncedAt);
          if (vaultEnabled && activeOwnerId === ownerAtStart) {
            void writeEncryptedModule(ownerAtStart, key, result, syncedAt);
          }
        }
        return result;
      } catch (err) {
        if (allowStaleOnError && cacheGeneration === startGen && !controller.signal.aborted) {
          const fallbackMem = getStaleAnyMemoryValue<T>(key);
          if (fallbackMem) {
            return fallbackMem.data;
          }
          if (vaultEnabled && activeOwnerId === ownerAtStart) {
            const persisted = await readEncryptedModule<T>(ownerAtStart, key);
            if (persisted) {
              setCachedMemoryValue(key, persisted.payload, maxAgeMs, persisted.syncedAt);
              return persisted.payload;
            }
          }
        }
        throw err;
      } finally {
        const current = inflightStore.get(key);
        if (current?.controller === controller) {
          inflightStore.delete(key);
        }
      }
    })();

    record = {
      generation: startGen,
      controller,
      waiters: 0,
      promise,
    };
    inflightStore.set(key, record);
  }

  const activeRecord = record;
  activeRecord.waiters += 1;

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      activeRecord.waiters = Math.max(0, activeRecord.waiters - 1);
      if (activeRecord.waiters === 0) {
        try {
          activeRecord.controller.abort();
        } catch {
          /* Ignore abort error. */
        }
        if (inflightStore.get(key) === activeRecord) {
          inflightStore.delete(key);
        }
      }
      reject(createAbortError());
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    activeRecord.promise.then(
      (value) => {
        if (signal) signal.removeEventListener('abort', onAbort);
        if (settled) return;
        settled = true;
        activeRecord.waiters = Math.max(0, activeRecord.waiters - 1);
        if (cacheGeneration !== startGen) {
          reject(createAbortError());
          return;
        }
        resolve(value as T);
      },
      (err) => {
        if (signal) signal.removeEventListener('abort', onAbort);
        if (settled) return;
        settled = true;
        activeRecord.waiters = Math.max(0, activeRecord.waiters - 1);
        reject(err);
      },
    );
  });
}
