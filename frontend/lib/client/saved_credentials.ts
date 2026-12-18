/**
 * Device-local student identifier storage & session-only credential convenience.
 * Security hardening: plaintext ERP passwords are NEVER retained in persistent localStorage;
 * legacy plaintext entries in localStorage are automatically purged on access, and
 * active session re-auth conveniences stay scoped strictly to browser sessionStorage.
 */
export type SavedCredentials = {
  studentId: string;
  password: string;
};

export const SAVED_CREDENTIALS_KEY = 'attendly.savedCredentials.v1';
export const REMEMBERED_ID_KEY = 'attendly.rememberedStudentId.v1';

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
    if (STUDENT_ID_RE.test(trimmed)) store.setItem(REMEMBERED_ID_KEY, trimmed);
    else store.removeItem(REMEMBERED_ID_KEY);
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
    }
  } catch {
    /* Storage may be unavailable. */
  }
}
