import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  __resetVaultHandlesForTest,
  clearEncryptedAccountData,
  countEncryptedModules,
  readEncryptedModule,
  readVaultCredentials,
  sanitizeCachePayloadForPersistence,
  writeEncryptedModule,
  writeVaultCredentials,
} from '../lib/client/offline_vault_core.mjs';
import {
  dashboardFetch,
  isNonReplayableWritePath,
  registerReauthHandler,
  resetReauthCooldown,
} from '../lib/client/sessionExpiry.ts';

function createMemoryIndexedDB() {
  const dbs = new Map();
  return {
    open(name) {
      let stores = dbs.get(name);
      const isNew = !stores;
      if (!stores) {
        stores = new Map();
        dbs.set(name, stores);
      }
      const req = {
        result: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };
      const dbObj = {
        objectStoreNames: {
          contains: (s) => stores.has(s),
        },
        createObjectStore: (s) => {
          stores.set(s, new Map());
        },
        close: () => {},
        onversionchange: null,
        transaction: (storeName) => {
          const map = stores.get(storeName) || new Map();
          const tx = {
            oncomplete: null,
            onerror: null,
            onabort: null,
            objectStore: () => ({
              get: (key) => {
                const getReq = { result: map.get(key), onsuccess: null, onerror: null };
                queueMicrotask(() => getReq.onsuccess?.());
                return getReq;
              },
              getAllKeys: () => {
                const keysReq = { result: [...map.keys()], onsuccess: null, onerror: null };
                queueMicrotask(() => keysReq.onsuccess?.());
                return keysReq;
              },
              put: (value, key) => {
                map.set(key, value);
                queueMicrotask(() => tx.oncomplete?.());
              },
              delete: (key) => {
                map.delete(key);
                queueMicrotask(() => tx.oncomplete?.());
              },
            }),
          };
          return tx;
        },
      };
      req.result = dbObj;
      queueMicrotask(() => {
        if (isNew) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
    _dump(name, store) {
      return dbs.get(name)?.get(store);
    },
  };
}

test('offline_vault_core encrypts credentials & module caches with non-extractable Web Crypto AES-GCM and isolates accounts', async () => {
  const prevIdb = globalThis.indexedDB;
  const mockIdb = createMemoryIndexedDB();
  globalThis.indexedDB = mockIdb;
  __resetVaultHandlesForTest();

  try {
    const savedCred = await writeVaultCredentials('2400030199', 'MySecret@123', true);
    assert.equal(savedCred, true);

    const savedFee = await writeEncryptedModule('2400030199', 'payments:history:', {
      source: 'erp',
      records: [
        {
          id: 'ord-1',
          orderNumber: 'ORD999',
          amount: 45000,
          status: 'success',
          actions: {
            hasDetails: true,
            detailsToken: 'secret-details-tok',
            statusToken: 'secret-status-tok',
            receiptToken: 'secret-receipt-tok',
            receiptHref: 'https://newerp.kluniversity.in/secret-receipt',
          },
        },
      ],
      csrfToken: 'csrf-leak-check',
    });
    assert.equal(savedFee, true);
    assert.equal(await countEncryptedModules('2400030199'), 1);

    // Raw ciphertext in IndexedDB stores must not contain plaintext password, CSRF, or tokens, and key is non-extractable
    const keyStore = mockIdb._dump('attendly-v93-vault-v1', 'keys');
    const vaultStore = mockIdb._dump('attendly-v93-vault-v1', 'vault');
    const storedKey = keyStore.get('device-aes-gcm-v1');
    assert.equal(storedKey.extractable, false);
    const serializedVault = JSON.stringify([...vaultStore.entries()]);
    assert.equal(serializedVault.includes('MySecret@123'), false);
    assert.equal(serializedVault.includes('secret-receipt-tok'), false);
    assert.equal(serializedVault.includes('csrf-leak-check'), false);

    // Reset memory handle to simulate browser restart & verify decryption restores sanitized fee data + credentials
    __resetVaultHandlesForTest();
    const creds = await readVaultCredentials();
    assert.equal(creds?.studentId, '2400030199');
    assert.equal(creds?.password, 'MySecret@123');

    const feeEntry = await readEncryptedModule('2400030199', 'payments:history:');
    assert.equal(feeEntry?.payload.records[0].orderNumber, 'ORD999');
    assert.equal(feeEntry?.payload.records[0].actions.detailsToken, undefined);
    assert.equal(feeEntry?.payload.records[0].actions.receiptHref, undefined);
    assert.equal(feeEntry?.payload.csrfToken, undefined);

    // Cross-account isolation
    assert.equal(await readEncryptedModule('2400039999', 'payments:history:'), null);

    // Full logout wipes encrypted data & rotates device key
    await clearEncryptedAccountData('2400030199', { rotateDeviceKey: true });
    assert.equal(await countEncryptedModules('2400030199'), 0);
    assert.equal(await readVaultCredentials(), null);
    assert.equal(keyStore.has('device-aes-gcm-v1'), false);
  } finally {
    __resetVaultHandlesForTest();
    globalThis.indexedDB = prevIdb;
  }
});

test('sanitizeCachePayloadForPersistence strips temporary tokens & URLs while keeping safe summary data', () => {
  const dirty = {
    courseCode: '25CS2103',
    registerToken: 'reg-tok',
    detailToken: 'det-tok',
    detailsHref: 'https://newerp.kluniversity.in/x',
    liveStatusHref: 'https://newerp.kluniversity.in/y',
    gatewayUrl: 'https://pg.example/pay',
    captchaCode: '1234',
    summary: { totalPaid: 45000, currency: 'INR' },
  };
  const clean = sanitizeCachePayloadForPersistence(dirty);
  assert.equal(clean.courseCode, '25CS2103');
  assert.equal(clean.summary.totalPaid, 45000);
  assert.equal('registerToken' in clean, false);
  assert.equal('detailToken' in clean, false);
  assert.equal('detailsHref' in clean, false);
  assert.equal('liveStatusHref' in clean, false);
  assert.equal('gatewayUrl' in clean, false);
  assert.equal('captchaCode' in clean, false);
});

test('shared reauth coalesces concurrent 401s into ONE Quick Verification popup and never replays payment writes', async () => {
  const origFetch = globalThis.fetch;
  let reauthPrompts = 0;
  let apiCalls = 0;
  let paymentPosts = 0;

  resetReauthCooldown();
  const unregister = registerReauthHandler(async () => {
    reauthPrompts += 1;
    await new Promise((r) => setTimeout(r, 15));
    return { ok: true, csrfToken: 'refreshed-csrf-99' };
  });

  globalThis.fetch = async (url, init = {}) => {
    const path = String(url);
    if (path === '/api/erp/session') {
      return new Response(JSON.stringify({ active: false }), { status: 200 });
    }
    const headers = new Headers(init.headers || {});
    if (path.includes('/api/erp/payments/submit')) {
      paymentPosts += 1;
      return new Response(JSON.stringify({ error: 'Expired' }), { status: 401 });
    }
    apiCalls += 1;
    if (headers.get('X-Attendly-CSRF') === 'refreshed-csrf-99') {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: 'Expired' }), { status: 401 });
  };

  try {
    const [r1, r2, r3] = await Promise.all([
      dashboardFetch('/api/erp/cgpa', { headers: { 'X-Attendly-CSRF': 'stale' } }),
      dashboardFetch('/api/erp/seating', { headers: { 'X-Attendly-CSRF': 'stale' } }),
      dashboardFetch('/api/erp/payments/submit', {
        method: 'POST',
        headers: { 'X-Attendly-CSRF': 'stale' },
      }),
    ]);

    assert.equal(reauthPrompts, 1);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    // Payment write was NOT replayed automatically!
    assert.equal(r3.status, 401);
    assert.equal(paymentPosts, 1);
    assert.equal(apiCalls, 4);
    assert.equal(isNonReplayableWritePath('/api/erp/payments/submit', 'POST'), true);
    assert.equal(isNonReplayableWritePath('/api/erp/outpass/submit', 'POST'), true);
    assert.equal(isNonReplayableWritePath('/api/erp/cgpa', 'GET'), false);
  } finally {
    unregister();
    globalThis.fetch = origFetch;
  }
});

test('QuickVerificationModal, smart startup, and BETA removal are cleanly wired', () => {
  const modalSrc = readFileSync(new URL('../components/QuickVerificationModal.tsx', import.meta.url), 'utf8');
  const pageSrc = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  const workspaceSrc = readFileSync(new URL('../screens/AttendanceWorkspace.tsx', import.meta.url), 'utf8');
  const navSrc = readFileSync(new URL('../lib/client/mobile_navigation.ts', import.meta.url), 'utf8');
  const marksSrc = readFileSync(new URL('../screens/InternalMarksScreen.tsx', import.meta.url), 'utf8');

  assert.match(modalSrc, /Quick Verification/);
  assert.match(modalSrc, /Enter the CAPTCHA to refresh your academic data\./);
  assert.match(modalSrc, /Continue/);
  assert.match(modalSrc, /Later/);
  assert.match(modalSrc, /Switch Account/);
  assert.match(pageSrc, /cached_reauth/);
  assert.match(pageSrc, /cached_offline/);
  assert.match(workspaceSrc, /<QuickVerificationModal/);
  assert.match(workspaceSrc, /Offline · Viewing saved device data/);
  assert.doesNotMatch(marksSrc, /at-beta-badge|at-marks-beta-notice/);
  assert.doesNotMatch(navSrc, /label:\s*'Internal Marks'[\s\S]{0,120}badge:\s*'BETA'/);
});
