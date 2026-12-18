import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FLUTTER_MOBILE_CLIENT_HEADER, isValidRequestOrigin } from '../lib/server/erp_origin.ts';

test('validates same-origin HTTPS requests and rejects cross-site browser requests', () => {
  assert.equal(
    isValidRequestOrigin({
      origin: 'https://klattendly.codedev.co.in',
      host: 'klattendly.codedev.co.in',
      secFetchSite: 'same-origin',
      secFetchMode: 'cors',
      clientHeader: null,
      nodeEnv: 'production',
    }),
    true,
  );

  assert.equal(
    isValidRequestOrigin({
      origin: 'https://evil.example',
      host: 'klattendly.codedev.co.in',
      secFetchSite: 'cross-site',
      secFetchMode: 'cors',
      clientHeader: FLUTTER_MOBILE_CLIENT_HEADER,
      nodeEnv: 'production',
    }),
    false,
  );

  assert.equal(
    isValidRequestOrigin({
      origin: 'http://klattendly.codedev.co.in',
      host: 'klattendly.codedev.co.in',
      secFetchSite: 'same-origin',
      secFetchMode: 'cors',
      clientHeader: null,
      nodeEnv: 'production',
    }),
    false,
  );
});

test('allows native Flutter mobile client without Origin only when browser metadata and foreign Referer are absent', () => {
  assert.equal(
    isValidRequestOrigin({
      origin: null,
      host: 'klattendly.codedev.co.in',
      referer: null,
      secFetchSite: null,
      secFetchMode: null,
      secFetchDest: null,
      secFetchUser: null,
      clientHeader: FLUTTER_MOBILE_CLIENT_HEADER,
      nodeEnv: 'production',
    }),
    true,
  );

  // Rejects foreign Referer even if client header is present
  assert.equal(
    isValidRequestOrigin({
      origin: null,
      host: 'klattendly.codedev.co.in',
      referer: 'https://evil.example/form',
      secFetchSite: null,
      secFetchMode: null,
      clientHeader: FLUTTER_MOBILE_CLIENT_HEADER,
      nodeEnv: 'production',
    }),
    false,
  );

  // Rejects browser Fetch Metadata headers when Origin is stripped
  assert.equal(
    isValidRequestOrigin({
      origin: null,
      host: 'klattendly.codedev.co.in',
      secFetchSite: null,
      secFetchMode: null,
      secFetchDest: 'document',
      clientHeader: FLUTTER_MOBILE_CLIENT_HEADER,
      nodeEnv: 'production',
    }),
    false,
  );

  // Rejects malformed Host header
  assert.equal(
    isValidRequestOrigin({
      origin: null,
      host: 'user@klattendly.codedev.co.in',
      secFetchSite: null,
      secFetchMode: null,
      clientHeader: FLUTTER_MOBILE_CLIENT_HEADER,
      nodeEnv: 'production',
    }),
    false,
  );
});

test('mutating authenticated API routes still enforce server session state and CSRF tokens', () => {
  const attendanceRoute = readFileSync(new URL('../app/api/erp/attendance/route.ts', import.meta.url), 'utf8');
  const logoutRoute = readFileSync(new URL('../app/api/erp/logout/route.ts', import.meta.url), 'utf8');
  const loginRoute = readFileSync(new URL('../app/api/erp/login/route.ts', import.meta.url), 'utf8');

  for (const src of [attendanceRoute, logoutRoute, loginRoute]) {
    assert.match(src, /getERPState\(\)/);
    assert.match(src, /validateCSRF\(/);
  }
});
