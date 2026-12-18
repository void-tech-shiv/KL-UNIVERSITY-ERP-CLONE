import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  clearErpMemoryCache,
  fetchWithErpCache,
  getCachedMemoryValue,
  pruneErpMemoryCache,
  setErpMemoryCacheOwner,
} from '../lib/client/erp_memory_cache.ts';
import {
  normalizePerformanceMode,
  PERFORMANCE_STORAGE_KEY,
} from '../lib/client/performance_mode.ts';

test('fetchWithErpCache deduplicates concurrent requests and preserves second waiter when first aborts', async () => {
  clearErpMemoryCache();
  setErpMemoryCacheOwner('2400030001');

  let calls = 0;
  let upstreamAborted = false;
  let release;
  const gate = new Promise((res) => { release = res; });

  const c1 = new AbortController();
  const c2 = new AbortController();

  const p1 = fetchWithErpCache('erp:cgpa', async (sig) => {
    calls += 1;
    sig.addEventListener('abort', () => { upstreamAborted = true; });
    await gate;
    return { cgpa: 9.2 };
  }, { signal: c1.signal });

  const p2 = fetchWithErpCache('erp:cgpa', async () => {
    calls += 1;
    return { cgpa: 9.2 };
  }, { signal: c2.signal });

  c1.abort();
  await assert.rejects(p1, { name: 'AbortError' });
  assert.equal(upstreamAborted, false);
  release();
  const secondResult = await p2;
  assert.deepEqual(secondResult, { cgpa: 9.2 });
  assert.equal(calls, 1);
});

test('fetchWithErpCache aborts upstream when all waiters abort and isolates cache by student account', async () => {
  clearErpMemoryCache();
  setErpMemoryCacheOwner('2400030001');

  let aborted = false;
  const c = new AbortController();
  const inflight = fetchWithErpCache('erp:seating', (sig) => new Promise((_, rej) => {
    sig.addEventListener('abort', () => {
      aborted = true;
      rej(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    });
  }), { signal: c.signal });

  c.abort();
  await assert.rejects(inflight, { name: 'AbortError' });
  assert.equal(aborted, true);

  await fetchWithErpCache('erp:seating', async () => ({ count: 3 }));
  assert.equal(getCachedMemoryValue('erp:seating')?.data?.count, 3);

  setErpMemoryCacheOwner('2400039999');
  assert.equal(getCachedMemoryValue('erp:seating'), null);
});

test('clearErpMemoryCache rejects stale in-flight resolution across logout and prune caps memory', async () => {
  clearErpMemoryCache();
  setErpMemoryCacheOwner('2400030001');

  let finishSlow;
  const slow = fetchWithErpCache('profile:overview', () => new Promise((res) => {
    finishSlow = res;
  }));

  clearErpMemoryCache();
  finishSlow({ fullName: 'Stale Student' });
  await assert.rejects(slow, { name: 'AbortError' });
  assert.equal(getCachedMemoryValue('profile:overview'), null);

  setErpMemoryCacheOwner('2400030001');
  for (let i = 0; i < 30; i += 1) {
    await fetchWithErpCache(`k:${i}`, async () => i);
  }
  assert.equal(getCachedMemoryValue('k:0'), null);
  assert.equal(getCachedMemoryValue('k:29')?.data, 29);

  pruneErpMemoryCache(3);
  assert.equal(getCachedMemoryValue('k:20'), null);
  assert.equal(getCachedMemoryValue('k:29')?.data, 29);
});

test('performance mode normalization defaults safely and stores non-sensitive UI config only', () => {
  assert.equal(normalizePerformanceMode('high'), 'high');
  assert.equal(normalizePerformanceMode('battery'), 'battery');
  assert.equal(normalizePerformanceMode('auto'), 'auto');
  assert.equal(normalizePerformanceMode('bogus'), 'auto');
  assert.equal(PERFORMANCE_STORAGE_KEY, 'klattendly.performance.v1');
});

test('lazy code-splitting, privacy constraints, and performance settings UI remain properly wired', () => {
  const memCacheSrc = readFileSync(new URL('../lib/client/erp_memory_cache.ts', import.meta.url), 'utf8');
  const workspaceSrc = readFileSync(new URL('../screens/AttendanceWorkspace.tsx', import.meta.url), 'utf8');
  const pageSrc = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  const settingsSrc = readFileSync(new URL('../screens/SettingsScreen.tsx', import.meta.url), 'utf8');
  const swipeSrc = readFileSync(new URL('../lib/client/use_swipe_navigation.ts', import.meta.url), 'utf8');

  assert.doesNotMatch(memCacheSrc, /localStorage|sessionStorage|indexedDB/);
  assert.match(pageSrc, /dynamic\(\(\) => import\('\.\.\/screens\/AttendanceWorkspace'\)/);
  assert.match(workspaceSrc, /dynamic\(\(\) => retryDynamicImport\(\(\) => import\('\.\/CGPAScreen'\)/);
  assert.match(workspaceSrc, /attendly:trim-memory/);
  assert.match(settingsSrc, /Appearance &amp; Performance|Appearance & Performance/);
  assert.match(settingsSrc, /High Performance/);
  assert.match(settingsSrc, /Battery Saver/);
  assert.match(swipeSrc, /readActiveTranslateX/);
});
