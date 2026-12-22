/**
 * V9.3 Offline-First Encrypted Client Vault Core (Web Crypto AES-GCM + IndexedDB).
 *
 * Security properties:
 * - AES-GCM 256-bit key generated with `extractable: false` and persisted only as
 *   an opaque CryptoKey object inside IndexedDB (`keys` store). Plaintext key bytes
 *   never leave Web Crypto / IndexedDB and are never stored in localStorage/sessionStorage.
 * - All persisted credentials and ERP module payloads are encrypted with unique 96-bit
 *   random IVs and AAD binding (`studentId` / record key) so records cannot be swapped
 *   across accounts.
 * - Temporary upstream tokens, CSRF tokens, CAPTCHAs, password fields, cookies, and
 *   payment/receipt action URLs are stripped before persistence.
 */

const DB_NAME = 'attendly-v93-vault-v1';
const DB_VERSION = 1;
const STORE_KEYS = 'keys';
const STORE_VAULT = 'vault';
const DEVICE_KEY_ID = 'device-aes-gcm-v1';
const CREDENTIALS_KEY = 'credentials:active';
const LAST_STUDENT_KEY = 'meta:lastStudent';
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

const FORBIDDEN_SECRET_KEYS = new Set([
  'password',
  'passwd',
  'pass',
  'captcha',
  'captchacode',
  'captchatoken',
  'csrf',
  'csrftoken',
  'cookie',
  'cookies',
  'sessioncookie',
  'registertoken',
  'detailtoken',
  'detailstoken',
  'statustoken',
  'receipttoken',
  'actiontoken',
  'detailshref',
  'livestatushref',
  'receipthref',
  'gatewayurl',
  'paymenturl',
  'actionurl',
]);

/** @type {Promise<IDBDatabase | null> | null} */
let openDbPromise = null;
/** @type {CryptoKey | null} */
let cachedCryptoKey = null;

export function hasWebVaultSupport() {
  const g = /** @type {any} */ (globalThis);
  return (
    typeof g.indexedDB !== 'undefined' &&
    typeof g.crypto !== 'undefined' &&
    typeof g.crypto.subtle !== 'undefined' &&
    typeof g.crypto.getRandomValues === 'function'
  );
}

/**
 * Strip temporary action tokens, CSRF/CAPTCHA values, cookies, and payment/receipt URLs
 * before storing module snapshots on disk.
 * @template T
 * @param {T} value
 * @param {number} [depth]
 * @returns {T}
 */
export function sanitizeCachePayloadForPersistence(value, depth = 0) {
  if (depth > 16 || value == null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return /** @type {T} */ (value.map((item) => sanitizeCachePayloadForPersistence(item, depth + 1)));
  }
  const source = /** @type {Record<string, unknown>} */ (value);
  /** @type {Record<string, unknown>} */
  const cleaned = {};
  for (const [rawKey, entryValue] of Object.entries(source)) {
    const normalized = rawKey.toLowerCase();
    if (
      FORBIDDEN_SECRET_KEYS.has(normalized) ||
      (normalized.endsWith('href') && normalized !== 'hreflabel') ||
      (normalized.endsWith('token') && normalized !== 'tokenstatus')
    ) {
      continue;
    }
    cleaned[rawKey] = sanitizeCachePayloadForPersistence(entryValue, depth + 1);
  }
  return /** @type {T} */ (cleaned);
}

function openVaultDb() {
  if (!hasWebVaultSupport()) return Promise.resolve(null);
  if (openDbPromise) return openDbPromise;

  openDbPromise = new Promise((resolve) => {
    try {
      const request = globalThis.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_KEYS)) {
          db.createObjectStore(STORE_KEYS);
        }
        if (!db.objectStoreNames.contains(STORE_VAULT)) {
          db.createObjectStore(STORE_VAULT);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          openDbPromise = null;
          cachedCryptoKey = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        openDbPromise = null;
        resolve(null);
      };
      request.onblocked = () => {
        resolve(null);
      };
    } catch {
      openDbPromise = null;
      resolve(null);
    }
  });

  return openDbPromise;
}

/**
 * @param {IDBDatabase} db
 * @param {string} storeName
 * @param {string} key
 */
function idbGet(db, storeName, key) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * @param {IDBDatabase} db
 * @param {string} storeName
 * @param {string} key
 * @param {unknown} value
 */
function idbPut(db, storeName, key, value) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/**
 * @param {IDBDatabase} db
 * @param {string} storeName
 * @param {string} key
 */
function idbDelete(db, storeName, key) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/**
 * @param {IDBDatabase} db
 * @param {string} storeName
 * @returns {Promise<string[]>}
 */
function idbGetAllKeys(db, storeName) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAllKeys();
      req.onsuccess = () => {
        const raw = Array.isArray(req.result) ? req.result : [];
        resolve(raw.filter((k) => typeof k === 'string'));
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

/**
 * @param {boolean} createIfMissing
 */
async function getOrCreateDeviceKey(createIfMissing) {
  if (!hasWebVaultSupport()) return null;
  if (cachedCryptoKey) return cachedCryptoKey;

  const db = await openVaultDb();
  if (!db) return null;

  const existing = await idbGet(db, STORE_KEYS, DEVICE_KEY_ID);
  if (existing) {
    cachedCryptoKey = existing;
    return existing;
  }

  if (!createIfMissing) return null;

  try {
    const generated = await globalThis.crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false, // non-extractable
      ['encrypt', 'decrypt'],
    );
    const saved = await idbPut(db, STORE_KEYS, DEVICE_KEY_ID, generated);
    if (!saved) return null;
    cachedCryptoKey = generated;
    return generated;
  } catch {
    return null;
  }
}

/**
 * @param {string} recordKey
 * @param {string} aad
 * @param {unknown} payload
 */
async function writeEncryptedRecord(recordKey, aad, payload) {
  const db = await openVaultDb();
  const key = await getOrCreateDeviceKey(true);
  if (!db || !key) return false;

  try {
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const encoded = TEXT_ENCODER.encode(JSON.stringify(payload));
    const ciphertextBuffer = await globalThis.crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: TEXT_ENCODER.encode(aad),
      },
      key,
      encoded,
    );
    const record = {
      iv: Array.from(iv),
      ciphertext: Array.from(new Uint8Array(ciphertextBuffer)),
      aad,
      updatedAt: Date.now(),
    };
    return await idbPut(db, STORE_VAULT, recordKey, record);
  } catch {
    return false;
  }
}

/**
 * @param {string} recordKey
 * @param {string} expectedAad
 */
async function readEncryptedRecord(recordKey, expectedAad) {
  const db = await openVaultDb();
  const key = await getOrCreateDeviceKey(false);
  if (!db || !key) return null;

  const record = await idbGet(db, STORE_VAULT, recordKey);
  if (
    !record ||
    !Array.isArray(record.iv) ||
    !Array.isArray(record.ciphertext) ||
    record.aad !== expectedAad
  ) {
    return null;
  }

  try {
    const plaintextBuffer = await globalThis.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: new Uint8Array(record.iv),
        additionalData: TEXT_ENCODER.encode(expectedAad),
      },
      key,
      new Uint8Array(record.ciphertext),
    );
    return JSON.parse(TEXT_DECODER.decode(plaintextBuffer));
  } catch {
    return null;
  }
}

/**
 * @param {string} studentId
 * @param {string} moduleKey
 */
function moduleRecordKey(studentId, moduleKey) {
  return `module:${studentId.trim()}:${moduleKey.trim()}`;
}

/**
 * @param {string} studentId
 * @param {string} password
 * @param {boolean} [rememberDevice]
 */
export async function writeVaultCredentials(studentId, password, rememberDevice = true) {
  const cleanId = studentId.trim();
  if (!cleanId || !password) return false;
  const payload = {
    studentId: cleanId,
    password,
    rememberDevice: Boolean(rememberDevice),
    updatedAt: Date.now(),
  };
  const ok = await writeEncryptedRecord(CREDENTIALS_KEY, CREDENTIALS_KEY, payload);
  if (ok) {
    await writeLastOfflineStudentId(cleanId);
  }
  return ok;
}

export async function readVaultCredentials() {
  const parsed = await readEncryptedRecord(CREDENTIALS_KEY, CREDENTIALS_KEY);
  if (!parsed || !parsed.studentId || !parsed.password) return null;
  return parsed;
}

export async function deleteVaultCredentials(clearLastStudent = true) {
  const db = await openVaultDb();
  if (!db) return;
  await idbDelete(db, STORE_VAULT, CREDENTIALS_KEY);
  if (clearLastStudent) {
    await idbDelete(db, STORE_VAULT, LAST_STUDENT_KEY);
  }
}

/**
 * @param {string} studentId
 */
export async function writeLastOfflineStudentId(studentId) {
  const clean = studentId.trim();
  if (!clean) return false;
  return await writeEncryptedRecord(LAST_STUDENT_KEY, LAST_STUDENT_KEY, {
    studentId: clean,
    updatedAt: Date.now(),
  });
}

export async function readLastOfflineStudentId() {
  const parsed = await readEncryptedRecord(LAST_STUDENT_KEY, LAST_STUDENT_KEY);
  return typeof parsed?.studentId === 'string' ? parsed.studentId.trim() : '';
}

/**
 * @template T
 * @param {string} studentId
 * @param {string} moduleKey
 * @param {T} payload
 * @param {number} [syncedAt]
 */
export async function writeEncryptedModule(studentId, moduleKey, payload, syncedAt = Date.now()) {
  const cleanId = studentId.trim();
  const cleanKey = moduleKey.trim();
  if (!cleanId || !cleanKey) return false;

  const sanitized = sanitizeCachePayloadForPersistence(payload);
  const envelope = {
    payload: sanitized,
    syncedAt,
    moduleKey: cleanKey,
    studentId: cleanId,
  };
  const key = moduleRecordKey(cleanId, cleanKey);
  const ok = await writeEncryptedRecord(key, `account:${cleanId}`, envelope);
  if (ok) {
    await writeLastOfflineStudentId(cleanId);
  }
  return ok;
}

/**
 * @template T
 * @param {string} studentId
 * @param {string} moduleKey
 * @returns {Promise<{ payload: T; syncedAt: number } | null>}
 */
export async function readEncryptedModule(studentId, moduleKey) {
  const cleanId = studentId.trim();
  const cleanKey = moduleKey.trim();
  if (!cleanId || !cleanKey) return null;

  const key = moduleRecordKey(cleanId, cleanKey);
  const envelope = await readEncryptedRecord(key, `account:${cleanId}`);
  if (
    !envelope ||
    envelope.studentId !== cleanId ||
    envelope.moduleKey !== cleanKey ||
    typeof envelope.syncedAt !== 'number'
  ) {
    return null;
  }
  return {
    payload: /** @type {T} */ (envelope.payload),
    syncedAt: envelope.syncedAt,
  };
}

/**
 * @param {string} studentId
 */
export async function listEncryptedModuleKeys(studentId) {
  const cleanId = studentId.trim();
  if (!cleanId) return [];
  const db = await openVaultDb();
  if (!db) return [];
  const prefix = `module:${cleanId}:`;
  const all = await idbGetAllKeys(db, STORE_VAULT);
  return all.filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
}

/**
 * @param {string} studentId
 */
export async function countEncryptedModules(studentId) {
  return (await listEncryptedModuleKeys(studentId)).length;
}

/**
 * @param {string} studentId
 */
export async function getLatestModuleSyncAt(studentId) {
  const keys = await listEncryptedModuleKeys(studentId);
  if (keys.length === 0) return null;
  let latest = 0;
  for (const modKey of keys) {
    const entry = await readEncryptedModule(studentId, modKey);
    if (entry && entry.syncedAt > latest) {
      latest = entry.syncedAt;
    }
  }
  return latest > 0 ? latest : null;
}

/**
 * @param {string} [studentId]
 * @param {{ rotateDeviceKey?: boolean }} [options]
 */
export async function clearEncryptedAccountData(studentId, options) {
  const db = await openVaultDb();
  if (!db) return;

  const cleanId = studentId?.trim() || '';
  const allKeys = await idbGetAllKeys(db, STORE_VAULT);

  for (const key of allKeys) {
    if (!cleanId || key.startsWith(`module:${cleanId}:`)) {
      await idbDelete(db, STORE_VAULT, key);
    }
  }

  if (!cleanId) {
    await idbDelete(db, STORE_VAULT, CREDENTIALS_KEY);
    await idbDelete(db, STORE_VAULT, LAST_STUDENT_KEY);
  } else {
    const creds = await readVaultCredentials().catch(() => null);
    if (!creds || creds.studentId === cleanId) {
      await idbDelete(db, STORE_VAULT, CREDENTIALS_KEY);
    }
    const lastId = await readLastOfflineStudentId().catch(() => '');
    if (!lastId || lastId === cleanId) {
      await idbDelete(db, STORE_VAULT, LAST_STUDENT_KEY);
    }
  }

  if (options?.rotateDeviceKey || !cleanId) {
    await idbDelete(db, STORE_KEYS, DEVICE_KEY_ID);
    cachedCryptoKey = null;
  }
}

export function __resetVaultHandlesForTest() {
  openDbPromise = null;
  cachedCryptoKey = null;
}
