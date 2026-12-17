/**
 * Bounded, strictly in-memory per-account session cache & in-flight request deduplicator.
 * Never persists sensitive ERP data (grades, payments, discipline, profile) to disk or Web Storage.
 */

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

const MAX_CACHE_ENTRIES = 24;

const cacheStore = new Map<string, CacheRecord>();
const inflightStore = new Map<string, InflightRecord>();

let activeOwnerId = '';
let cacheGeneration = 0;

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
  isStale: boolean;
} | null {
  const entry = cacheStore.get(key);
  if (!entry) return null;
  const age = Date.now() - entry.cachedAt;
  if (age > entry.maxAgeMs) {
    cacheStore.delete(key);
    return null;
  }
  // Refresh LRU order.
  cacheStore.delete(key);
  cacheStore.set(key, entry);
  return {
    data: entry.value as T,
    isStale: age >= staleTimeMs,
  };
}

export function setCachedMemoryValue<T>(key: string, value: T, maxAgeMs = 10 * 60_000): void {
  if (!activeOwnerId) return;
  if (cacheStore.has(key)) {
    cacheStore.delete(key);
  } else if (cacheStore.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cacheStore.keys().next().value;
    if (oldestKey !== undefined) cacheStore.delete(oldestKey);
  }
  cacheStore.set(key, {
    value,
    cachedAt: Date.now(),
    maxAgeMs,
  });
}

export function invalidateErpMemoryPrefix(prefix: string): void {
  for (const key of [...cacheStore.keys()]) {
    if (key.startsWith(prefix)) cacheStore.delete(key);
  }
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
  } = {},
): Promise<T> {
  const {
    forceRefresh = false,
    staleTimeMs = 120_000,
    maxAgeMs = 10 * 60_000,
    signal,
  } = options;

  if (signal?.aborted) {
    throw createAbortError();
  }

  if (!forceRefresh) {
    const hit = getCachedMemoryValue<T>(key, staleTimeMs);
    if (hit && !hit.isStale) {
      return hit.data;
    }
  }

  const startGen = cacheGeneration;
  let record = !forceRefresh ? inflightStore.get(key) : undefined;

  if (!record || record.generation !== startGen) {
    const controller = new AbortController();
    const promise = (async () => {
      try {
        const result = await fetcher(controller.signal);
        if (cacheGeneration === startGen && !controller.signal.aborted) {
          setCachedMemoryValue(key, result, maxAgeMs);
        }
        return result;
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
