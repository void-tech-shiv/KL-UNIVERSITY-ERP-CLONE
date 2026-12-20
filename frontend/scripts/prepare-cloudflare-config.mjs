// Preserve V8 cloud bindings when vinext generates its typed config at build time.
import { readFileSync, writeFileSync } from 'node:fs';
const path = 'cloudflare.config.ts';
let config = readFileSync(path, 'utf8');
const date = /(^\s*compatibilityDate:\s*["'][^"']+["'],\s*$)/m;
const assets = /(^\s*ASSETS:\s*bindings\.assets\(\),\s*$)/m;
if (!date.test(config) || !assets.test(config)) throw new Error('Unexpected vinext config layout; refusing to deploy without V8 bindings.');
if (!/compatibilityFlags\s*:/.test(config)) config = config.replace(date, '$1\n    compatibilityFlags: ["nodejs_compat"],');
if (!/compatibilityFlags\s*:\s*\[[^\]]*["']nodejs_compat["']/.test(config)) throw new Error('nodejs_compat missing from compatibility flags.');
if (!/ADS_R2\s*:/.test(config)) config = config.replace(assets, '$1\n      ADS_R2: bindings.r2({ name: "klattendly-ads-production" }),');
if (!/ADS_R2\s*:\s*bindings\.r2\(\{\s*name:\s*["']klattendly-ads-production["']\s*\}\)/.test(config)) throw new Error('Unexpected ADS_R2 bucket; refusing production build.');
// cf's typed config has no keepVars option; use its documented raw upload metadata passthrough.
// Preserve the existing dashboard text/json vars as well as encrypted secret bindings.
if (!/unsafe\s*:/.test(config)) config = config.replace(date, '$1\n    unsafe: { metadata: { keep_bindings: ["plain_text", "json", "secret_text", "secret_key"] } },');
if (!/keep_bindings\s*:\s*\[\s*["']plain_text["']\s*,\s*["']json["']\s*,\s*["']secret_text["']\s*,\s*["']secret_key["']\s*\]/.test(config)) throw new Error('Deployment must preserve existing dashboard variables and secrets.');
writeFileSync(path, config);
console.log('Verified nodejs_compat and production ADS_R2 in vinext config.');
