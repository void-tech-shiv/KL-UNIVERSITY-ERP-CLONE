import test from 'node:test';
import assert from 'node:assert/strict';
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

test('allows native Flutter mobile client without Origin only when browser fetch metadata is absent', () => {
  assert.equal(
    isValidRequestOrigin({
      origin: null,
      host: 'klattendly.codedev.co.in',
      secFetchSite: null,
      secFetchMode: null,
      clientHeader: FLUTTER_MOBILE_CLIENT_HEADER,
      nodeEnv: 'production',
    }),
    true,
  );

  assert.equal(
    isValidRequestOrigin({
      origin: null,
      host: 'klattendly.codedev.co.in',
      secFetchSite: 'same-origin',
      secFetchMode: 'cors',
      clientHeader: FLUTTER_MOBILE_CLIENT_HEADER,
      nodeEnv: 'production',
    }),
    false,
  );

  assert.equal(
    isValidRequestOrigin({
      origin: null,
      host: 'klattendly.codedev.co.in',
      secFetchSite: null,
      secFetchMode: null,
      clientHeader: null,
      nodeEnv: 'production',
    }),
    false,
  );
});
