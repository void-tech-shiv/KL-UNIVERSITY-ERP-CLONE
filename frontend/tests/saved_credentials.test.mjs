import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  clearSavedCredentials, readRememberedStudentId, readSavedCredentials,
  REMEMBERED_ID_KEY, SAVED_CREDENTIALS_KEY, writeSavedCredentials,
} from '../lib/client/saved_credentials.ts';

function mockStorage() {
  const map = new Map();
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
    map,
  };
}

test('writeSavedCredentials validates inputs and persists studentId and password', () => {
  const storage = mockStorage();
  assert.equal(writeSavedCredentials('abc', 'secret', storage), null);
  assert.equal(writeSavedCredentials('2500012345', '', storage), null);
  assert.equal(writeSavedCredentials('2500012345', 'x'.repeat(257), storage), null);

  const saved = writeSavedCredentials(' 2500012345 ', 'pass@123', storage);
  assert.deepEqual(saved, { studentId: '2500012345', password: 'pass@123' });
  assert.deepEqual(readSavedCredentials(storage), { studentId: '2500012345', password: 'pass@123' });
  assert.equal(readRememberedStudentId(storage), '2500012345');
  assert.equal(storage.map.has(SAVED_CREDENTIALS_KEY), true);
  assert.equal(storage.map.has(REMEMBERED_ID_KEY), true);
});

test('readSavedCredentials fails closed on malformed or invalid records', () => {
  const storage = mockStorage();
  storage.setItem(SAVED_CREDENTIALS_KEY, '{not-json');
  assert.equal(readSavedCredentials(storage), null);
  storage.setItem(SAVED_CREDENTIALS_KEY, JSON.stringify({ studentId: 'bad', password: 'pw' }));
  assert.equal(readSavedCredentials(storage), null);
  storage.setItem(SAVED_CREDENTIALS_KEY, JSON.stringify({ studentId: '2500012345', password: '' }));
  assert.equal(readSavedCredentials(storage), null);

  const blocked = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
    removeItem() { throw new Error('blocked'); },
  };
  assert.equal(readSavedCredentials(blocked), null);
  assert.equal(readRememberedStudentId(blocked), '');
});

test('clearSavedCredentials can wipe password while keeping studentId or clear both', () => {
  const storage = mockStorage();
  writeSavedCredentials('2500012345', 'pass@123', storage);

  clearSavedCredentials({ keepStudentId: true }, storage);
  assert.equal(readSavedCredentials(storage), null);
  assert.equal(readRememberedStudentId(storage), '2500012345');

  writeSavedCredentials('2500012345', 'pass@123', storage);
  clearSavedCredentials({}, storage);
  assert.equal(readSavedCredentials(storage), null);
  assert.equal(readRememberedStudentId(storage), '');
});

test('login page opens CAPTCHA-only modal for saved credentials and resets only when rejected or forgotten', () => {
  const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /readSavedCredentials\(\)/);
  assert.match(page, /const showCaptchaPopup = stage === 'challenge' && savedCreds !== null && !forceCredentialForm;/);
  assert.match(page, /role="dialog"\s+aria-modal="true"/);
  assert.match(page, /err\.code === 'CREDENTIALS_REJECTED'/);
  assert.match(page, /clearSavedCredentials\(\{ keepStudentId: Boolean\(submittedId\) \}\)/);
  assert.match(page, /setForceCredentialForm\(true\)/);
  assert.match(page, /writeSavedCredentials\(result\.studentId, password\)/);
  assert.match(page, /await clearERP\(\)/);
  assert.doesNotMatch(page, /clearSavedCredentials\([^)]*\)[\s\S]{0,120}setCsrf\(''\)/);
});

test('never persists plaintext ERP passwords into window.localStorage', () => {
  const localMock = mockStorage();
  const sessionMock = mockStorage();
  const originalWindow = globalThis.window;
  globalThis.window = { localStorage: localMock, sessionStorage: sessionMock };
  try {
    // Seed a legacy plaintext password entry in localStorage and verify it is purged on read/write.
    localMock.setItem(SAVED_CREDENTIALS_KEY, JSON.stringify({ studentId: '2500012345', password: 'old-secret' }));
    assert.equal(readSavedCredentials(), null);
    assert.equal(localMock.map.has(SAVED_CREDENTIALS_KEY), false);

    writeSavedCredentials('2500012345', 'new-secret');
    assert.equal(localMock.map.has(SAVED_CREDENTIALS_KEY), false);
    assert.equal(localMock.getItem(REMEMBERED_ID_KEY), '2500012345');
    assert.equal(sessionMock.map.has(SAVED_CREDENTIALS_KEY), true);
  } finally {
    globalThis.window = originalWindow;
  }
});
