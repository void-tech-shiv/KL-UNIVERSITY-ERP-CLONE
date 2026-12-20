import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { getCloudBindings, getMongoRepository } from './mongodb_backend.mjs';
import { writeAdminAuditLog } from './cloud_v8.mjs';
import {
  checkAdminRateLimit,
  verifyAdminPassword,
  verifyTotpCode,
} from './admin_auth_core.mjs';
import { validOrigin } from './erp';

export {
  computeTotpCode,
  decodeBase32,
  hashAdminPassword,
  resetAdminAuthGuardsForTest,
  verifyAdminPassword,
  verifyTotpCode,
} from './admin_auth_core.mjs';

const ADMIN_COOKIE_NAME = 'attendly_admin_session';

export type AdminAccountConfig = {
  id: string;
  email: string;
  passwordHash: string; // scrypt$saltHex$derivedHex
  totpSecret: string; // Base32 secret
};

export type AdminSessionState = {
  phase: 'mfa_pending' | 'authenticated';
  adminId: string;
  email: string;
  csrf: string;
  expires: number;
};

async function getAdminSecretKey(): Promise<Buffer | null> {
  const bindings = await getCloudBindings();
  const raw = (bindings.ADMIN_SESSION_SECRET || process.env.ADMIN_SESSION_SECRET || '').trim();
  if (!/^[a-f0-9]{64}$/i.test(raw)) return null;
  return Buffer.from(raw, 'hex');
}

async function getConfiguredAdminAccounts(): Promise<AdminAccountConfig[] | null> {
  const bindings = await getCloudBindings();
  const raw = (bindings.ADMIN_ACCOUNTS_JSON || process.env.ADMIN_ACCOUNTS_JSON || '').trim();
  if (!raw) return null;
  try {
    const decoded = raw.startsWith('base64:')
      ? Buffer.from(raw.slice(7).trim(), 'base64').toString('utf8')
      : raw;
    const parsed = JSON.parse(decoded);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const valid: AdminAccountConfig[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item.id === 'string' &&
        typeof item.email === 'string' &&
        typeof item.passwordHash === 'string' &&
        typeof item.totpSecret === 'string' &&
        item.id.trim() &&
        item.email.trim() &&
        (item.passwordHash.startsWith('scrypt:') || item.passwordHash.startsWith('scrypt$')) &&
        item.totpSecret.trim().length >= 16
      ) {
        valid.push({
          id: item.id.trim(),
          email: item.email.trim().toLowerCase(),
          passwordHash: item.passwordHash.trim(),
          totpSecret: item.totpSecret.trim(),
        });
      }
    }
    return valid.length > 0 ? valid : null;
  } catch {
    return null;
  }
}

export async function isAdminAuthConfigured(): Promise<boolean> {
  const [key, accounts] = await Promise.all([
    getAdminSecretKey(),
    getConfiguredAdminAccounts(),
  ]);
  return Boolean(key && accounts && accounts.length > 0);
}

function encryptSession(state: AdminSessionState, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(state), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ciphertext].map((b) => b.toString('base64url')).join('.');
}

function decryptSession(token: string, key: Buffer): AdminSessionState | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [ivB, tagB, dataB] = parts;
    const iv = Buffer.from(ivB, 'base64url');
    const tag = Buffer.from(tagB, 'base64url');
    const data = Buffer.from(dataB, 'base64url');
    if (iv.length !== 12 || tag.length !== 16) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plain) as AdminSessionState;
    if (
      !parsed ||
      typeof parsed.adminId !== 'string' ||
      typeof parsed.expires !== 'number' ||
      parsed.expires <= Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function resolveAdminCookieStore() {
  return cookies();
}

export async function getAdminSession(): Promise<AdminSessionState | null> {
  const key = await getAdminSecretKey();
  if (!key) return null;
  const store = await resolveAdminCookieStore();
  const token = store.get(ADMIN_COOKIE_NAME)?.value;
  if (!token) return null;
  return decryptSession(token, key);
}

export async function setAdminSessionCookie(state: AdminSessionState): Promise<void> {
  const key = await getAdminSecretKey();
  if (!key) throw new Error('ADMIN_SESSION_SECRET is not configured.');
  const token = encryptSession(state, key);
  const store = await resolveAdminCookieStore();
  store.set(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: Math.max(60, Math.floor((state.expires - Date.now()) / 1000)),
  });
}

export async function clearAdminSessionCookie(): Promise<void> {
  const store = await resolveAdminCookieStore();
  store.delete(ADMIN_COOKIE_NAME);
}

export async function authenticateAdminPassword(
  email: string,
  password: string,
): Promise<
  | { ok: true; session: AdminSessionState }
  | { ok: false; status: number; error: string; code: string }
> {
  const key = await getAdminSecretKey();
  const accounts = await getConfiguredAdminAccounts();
  if (!key || !accounts) {
    return {
      ok: false,
      status: 503,
      error: 'Administrator authentication is not configured in this environment.',
      code: 'ADMIN_AUTH_UNCONFIGURED',
    };
  }

  const h = await headers();
  const ip = (h.get('cf-connecting-ip') || h.get('x-forwarded-for') || 'local').split(',')[0].trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!(await checkAdminRateLimit(`pw:${ip}:${cleanEmail}`))) {
    return {
      ok: false,
      status: 429,
      error: 'Too many login attempts. Wait 5 minutes before trying again.',
      code: 'ADMIN_RATE_LIMITED',
    };
  }

  const account = accounts.find((a) => a.email === cleanEmail);
  if (!account || !verifyAdminPassword(password, account.passwordHash)) {
    return {
      ok: false,
      status: 401,
      error: 'Invalid administrator credentials.',
      code: 'ADMIN_INVALID_CREDENTIALS',
    };
  }

  const pending: AdminSessionState = {
    phase: 'mfa_pending',
    adminId: account.id,
    email: account.email,
    csrf: randomBytes(24).toString('base64url'),
    expires: Date.now() + 5 * 60_000,
  };
  await setAdminSessionCookie(pending);
  return { ok: true, session: pending };
}

export async function verifyAdminMfaStep(
  totpCode: string,
): Promise<
  | { ok: true; session: AdminSessionState }
  | { ok: false; status: number; error: string; code: string }
> {
  const current = await getAdminSession();
  if (!current || current.phase !== 'mfa_pending') {
    return {
      ok: false,
      status: 401,
      error: 'No pending MFA verification session. Sign in again.',
      code: 'ADMIN_MFA_SESSION_EXPIRED',
    };
  }

  const h = await headers();
  const ip = (h.get('cf-connecting-ip') || h.get('x-forwarded-for') || 'local').split(',')[0].trim();
  if (!(await checkAdminRateLimit(`mfa:${ip}:${current.adminId}`))) {
    return {
      ok: false,
      status: 429,
      error: 'Too many MFA verification attempts. Wait before retrying.',
      code: 'ADMIN_RATE_LIMITED',
    };
  }

  const accounts = await getConfiguredAdminAccounts();
  const account = accounts?.find((a) => a.id === current.adminId);
  if (!account || !verifyTotpCode(account.id, account.totpSecret, totpCode)) {
    return {
      ok: false,
      status: 401,
      error: 'Invalid or already used authenticator code.',
      code: 'ADMIN_MFA_INVALID',
    };
  }

  const active: AdminSessionState = {
    phase: 'authenticated',
    adminId: account.id,
    email: account.email,
    csrf: randomBytes(24).toString('base64url'),
    expires: Date.now() + 4 * 60 * 60_000, // 4-hour admin session
  };
  await setAdminSessionCookie(active);

  const repo = await getMongoRepository();
  if (repo) {
    await writeAdminAuditLog(repo, {
      adminId: account.id,
      action: 'ADMIN_MFA_LOGIN',
      resourceType: 'admin_session',
      resourceId: account.id,
    }).catch(() => {});
  }

  return { ok: true, session: active };
}

export const ADMIN_RESPONSE_HEADERS = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
} as const;

export async function requireAdminSession(
  request: NextRequest,
  options: { requireCsrf?: boolean } = {},
): Promise<{ ok: true; session: AdminSessionState } | { ok: false; response: NextResponse }> {
  const requireCsrf = options.requireCsrf ?? request.method !== 'GET';
  if (requireCsrf && !(await validOrigin())) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Origin rejected.', code: 'ADMIN_ORIGIN_REJECTED' },
        { status: 403, headers: ADMIN_RESPONSE_HEADERS },
      ),
    };
  }

  const session = await getAdminSession();
  if (!session || session.phase !== 'authenticated') {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Administrator authentication and MFA required.', code: 'ADMIN_UNAUTHORIZED' },
        { status: 401, headers: ADMIN_RESPONSE_HEADERS },
      ),
    };
  }

  if (requireCsrf) {
    const supplied = (request.headers.get('x-attendly-admin-csrf') || '').trim();
    if (
      !supplied ||
      supplied.length !== session.csrf.length ||
      !timingSafeEqual(Buffer.from(supplied, 'utf8'), Buffer.from(session.csrf, 'utf8'))
    ) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: 'Invalid or missing administrator CSRF token.', code: 'ADMIN_CSRF_INVALID' },
          { status: 403, headers: ADMIN_RESPONSE_HEADERS },
        ),
      };
    }
  }

  return { ok: true, session };
}
