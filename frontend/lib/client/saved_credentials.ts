/**
 * Device-local student identifier storage & encrypted persistent credentials (V9.3).
 *
 * Security hardening:
 * - Plaintext ERP passwords are NEVER persisted in window.localStorage; any legacy
 *   plaintext localStorage entries are purged on access.
 * - Persistent "Remember this device" credentials are encrypted via non-extractable
 *   Web Crypto AES-GCM keys stored in IndexedDB (`offline_vault.ts`).
 * - Active session re-auth convenience stays scoped to in-tab `sessionStorage` when enabled.
 */
import {
  clearEncryptedAccountData,
  deleteVaultCredentials,
  readVaultCredentials,
  writeLastOfflineStudentId,
  writeVaultCredentials,
} from './offline_vault_core.mjs';

export type SavedCredentials = {
  studentId: string;
  password: string;
};

export const SAVED_CREDENTIALS_KEY = 'attendly.savedCredentials.v1';
export const REMEMBERED_ID_KEY = 'attendly.rememberedStudentId.v1';
export const REMEMBER_DEVICE_KEY = 'attendly.rememberDevice.v1';

const STUDENT_ID_RE = /^[0-9]{5,24}$/;

export function isValidSavedCredentials(value: unknown): value is SavedCredentials {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<SavedCredentials>;
  return (
    typeof candidate.studentId === 'string' &&
    STUDENT_ID_RE.test(candidate.studentId) &&
    typeof candidate.password === 'string' &&
    candidate.password.length > 0 &&
    candidate.password.length <= 256
  );
}

function purgeLegacyLocalStoragePassword() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(SAVED_CREDENTIALS_KEY);
    }
  } catch {
    /* Storage may be unavailable. */
  }
}

export function readRememberDevicePreference(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    const store = storage ?? window.localStorage;
    return store.getItem(REMEMBER_DEVICE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeRememberDevicePreference(
  remember: boolean,
  storage?: Pick<Storage, 'setItem' | 'removeItem'>,
): void {
  try {
    const store = storage ?? window.localStorage;
    if (remember) store.setItem(REMEMBER_DEVICE_KEY, '1');
    else store.removeItem(REMEMBER_DEVICE_KEY);
  } catch {
    /* Storage may be unavailable. */
  }
}

export function readRememberedStudentId(storage?: Pick<Storage, 'getItem'>): string {
  try {
    const store = storage ?? window.localStorage;
    const raw = (store.getItem(REMEMBERED_ID_KEY) || '').trim();
    return STUDENT_ID_RE.test(raw) ? raw : '';
  } catch {
    return '';
  }
}

export function saveRememberedStudentId(id: string, storage?: Pick<Storage, 'setItem' | 'removeItem'>) {
  try {
    const store = storage ?? window.localStorage;
    const trimmed = id.trim();
    if (STUDENT_ID_RE.test(trimmed)) {
      store.setItem(REMEMBERED_ID_KEY, trimmed);
      void writeLastOfflineStudentId(trimmed);
    } else {
      store.removeItem(REMEMBERED_ID_KEY);
    }
  } catch {
    /* Storage may be unavailable. */
  }
}

export function readSavedCredentials(storage?: Pick<Storage, 'getItem'>): SavedCredentials | null {
  purgeLegacyLocalStoragePassword();
  try {
    const store = storage ?? window.sessionStorage;
    const raw = store.getItem(SAVED_CREDENTIALS_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidSavedCredentials(parsed)) return null;
    return { studentId: parsed.studentId, password: parsed.password };
  } catch {
    return null;
  }
}

export function writeSavedCredentials(
  studentId: string,
  password: string,
  storage?: Pick<Storage, 'setItem' | 'removeItem'>,
): SavedCredentials | null {
  const trimmedId = studentId.trim();
  if (!isValidSavedCredentials({ studentId: trimmedId, password })) return null;
  const record: SavedCredentials = { studentId: trimmedId, password };
  purgeLegacyLocalStoragePassword();
  try {
    const credStore = storage ?? window.sessionStorage;
    credStore.setItem(SAVED_CREDENTIALS_KEY, JSON.stringify(record));
    const idStore = storage ?? window.localStorage;
    idStore.setItem(REMEMBERED_ID_KEY, trimmedId);
  } catch {
    /* Storage may be unavailable. */
  }
  return record;
}

export function clearSavedCredentials(
  options: { keepStudentId?: boolean } = {},
  storage?: Pick<Storage, 'removeItem'>,
) {
  purgeLegacyLocalStoragePassword();
  try {
    const credStore = storage ?? window.sessionStorage;
    credStore.removeItem(SAVED_CREDENTIALS_KEY);
    if (!options.keepStudentId) {
      const idStore = storage ?? window.localStorage;
      idStore.removeItem(REMEMBERED_ID_KEY);
      idStore.removeItem(REMEMBER_DEVICE_KEY);
    }
  } catch {
    /* Storage may be unavailable. */
  }
}

export async function savePersistentCredentials(
  studentId: string,
  password: string,
  rememberDevice: boolean,
): Promise<SavedCredentials | null> {
  const trimmedId = studentId.trim();
  if (!isValidSavedCredentials({ studentId: trimmedId, password })) return null;
  writeRememberDevicePreference(rememberDevice);
  const saved = writeSavedCredentials(trimmedId, password);
  if (rememberDevice) {
    await writeVaultCredentials(trimmedId, password, true);
  } else {
    await deleteVaultCredentials(false);
    await writeLastOfflineStudentId(trimmedId);
  }
  return saved;
}

export async function loadPersistentCredentials(): Promise<SavedCredentials | null> {
  purgeLegacyLocalStoragePassword();
  const inTab = readSavedCredentials();
  if (inTab) return inTab;
  const vault = await readVaultCredentials();
  if (!vault || !vault.rememberDevice) return null;
  if (!isValidSavedCredentials({ studentId: vault.studentId, password: vault.password })) {
    return null;
  }
  writeRememberDevicePreference(true);
  writeSavedCredentials(vault.studentId, vault.password);
  return { studentId: vault.studentId, password: vault.password };
}

export async function clearPersistentCredentials(
  options: { keepStudentId?: boolean; clearOfflineData?: boolean; studentId?: string } = {},
): Promise<void> {
  clearSavedCredentials({ keepStudentId: options.keepStudentId });
  await deleteVaultCredentials(!options.keepStudentId);
  if (options.clearOfflineData) {
    await clearEncryptedAccountData(options.studentId, {
      rotateDeviceKey: !options.keepStudentId,
    });
  }
}
