import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const loginAttempts = new Map();
const usedTotpSteps = new Map();

export function resetAdminAuthGuardsForTest() {
  loginAttempts.clear();
  usedTotpSteps.clear();
}

export function decodeBase32(secret) {
  const clean = String(secret || '')
    .toUpperCase()
    .replace(/=+$/g, '')
    .replace(/[\s-]+/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error('Invalid Base32 character in TOTP secret.');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function computeTotpCode(secretBase32, timestampMs = Date.now(), stepSec = 30) {
  const key = decodeBase32(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / stepSec);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter), 0);
  const digest = createHmac('sha1', key).update(msg).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binCode =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binCode % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(adminId, secretBase32, suppliedCode, nowMs = Date.now()) {
  const clean = String(suppliedCode || '').trim();
  if (!/^\d{6}$/.test(clean)) return false;

  const stepSec = 30;
  const baseStep = Math.floor(nowMs / 1000 / stepSec);
  for (const delta of [-1, 0, 1]) {
    const step = baseStep + delta;
    const expected = computeTotpCode(secretBase32, step * stepSec * 1000, stepSec);
    if (timingSafeEqual(Buffer.from(clean, 'utf8'), Buffer.from(expected, 'utf8'))) {
      const prevStep = usedTotpSteps.get(adminId) ?? -1;
      if (step <= prevStep) return false;
      usedTotpSteps.set(adminId, step);
      return true;
    }
  }
  return false;
}

export function hashAdminPassword(password, saltHex) {
  const salt = saltHex || randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 32).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyAdminPassword(password, storedHash) {
  const raw = String(storedHash || '');
  const sep = raw.startsWith('scrypt:') ? ':' : '$';
  const parts = raw.split(sep);
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !/^[a-f0-9]{64}$/i.test(expectedHex)) return false;
  const derived = scryptSync(password, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

export async function checkAdminRateLimit(actorKey) {
  const now = Date.now();
  const cur = loginAttempts.get(actorKey);
  if (!cur || cur.resetAt <= now) {
    loginAttempts.set(actorKey, { count: 1, resetAt: now + 5 * 60_000 });
    return true;
  }
  cur.count += 1;
  return cur.count <= 8;
}
