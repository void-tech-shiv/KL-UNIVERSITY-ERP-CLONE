import { createSign } from 'node:crypto';
import { getCloudBindings, getCloudDb } from './cloudflare_db.mjs';

async function readFcmConfig() {
  const bindings = await getCloudBindings();
  const raw = (bindings.FCM_SERVICE_ACCOUNT_JSON || process.env.FCM_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      typeof parsed.project_id === 'string' &&
      typeof parsed.client_email === 'string' &&
      typeof parsed.private_key === 'string' &&
      parsed.project_id.trim() &&
      parsed.client_email.trim() &&
      parsed.private_key.includes('PRIVATE KEY')
    ) {
      return {
        project_id: parsed.project_id.trim(),
        client_email: parsed.client_email.trim(),
        private_key: parsed.private_key,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function isFcmConfigured() {
  return Boolean(await readFcmConfig());
}

async function mintGoogleAccessToken(account) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      exp: nowSec + 3600,
      iat: nowSec,
    }),
  ).toString('base64url');

  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const sig = signer.sign(account.private_key).toString('base64url');
  const assertion = `${header}.${claim}.${sig}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!tokenRes.ok) throw new Error(`FCM OAuth token exchange failed (HTTP ${tokenRes.status}).`);
  const payload = await tokenRes.json();
  if (!payload.access_token) throw new Error('FCM OAuth response missing access_token.');
  return payload.access_token;
}

export async function dispatchAnnouncementPushIfConfigured(input) {
  const account = await readFcmConfig();
  if (!account) {
    return { configured: false, deliveryStatus: 'pending_configuration', targetCount: 0, sentCount: 0, failedCount: 0 };
  }
  if (input.targetPlatform === 'web') {
    return { configured: true, deliveryStatus: 'skipped_no_tokens', targetCount: 0, sentCount: 0, failedCount: 0 };
  }
  const db = await getCloudDb();
  if (!db) {
    return { configured: true, deliveryStatus: 'pending_configuration', targetCount: 0, sentCount: 0, failedCount: 0 };
  }

  const rows = await db
    .prepare("SELECT push_token, platform FROM devices WHERE push_consent = 1 AND push_token <> ''")
    .bind('android')
    .all();
  const tokens = Array.from(
    new Set(rows.results.filter((r) => r.platform === 'android' && r.push_token).map((r) => r.push_token)),
  );
  if (tokens.length === 0) {
    return { configured: true, deliveryStatus: 'skipped_no_tokens', targetCount: 0, sentCount: 0, failedCount: 0 };
  }
  if (input.dryRun) {
    return { configured: true, deliveryStatus: 'pending_configuration', targetCount: tokens.length, sentCount: 0, failedCount: 0 };
  }

  const accessToken = await mintGoogleAccessToken(account);
  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`;

  let sentCount = 0;
  let failedCount = 0;
  for (const token of tokens) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            token,
            notification: { title: input.title, body: input.message },
            data: { notificationId: input.notificationId, category: input.category, targetView: 'notifications' },
            android: { notification: { visibility: 'PRIVATE' } },
          },
        }),
      });
      if (res.ok) sentCount += 1;
      else failedCount += 1;
    } catch {
      failedCount += 1;
    }
  }

  return {
    configured: true,
    deliveryStatus: failedCount === 0 ? 'sent' : 'partial',
    targetCount: tokens.length,
    sentCount,
    failedCount,
  };
}
