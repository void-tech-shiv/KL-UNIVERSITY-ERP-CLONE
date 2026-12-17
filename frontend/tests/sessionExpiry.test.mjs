import test from 'node:test';
import assert from 'node:assert/strict';
import {dashboardFetch,onSessionExpiry} from '../lib/client/sessionExpiry.ts';

test('only a live dashboard can request fresh verification, once',async t=>{
  let count=0;
  t.mock.method(globalThis,'fetch',async path=>new Response(null,{status:Number(path)}));
  const stop=onSessionExpiry(()=>count++);
  await dashboardFetch('503',{});
  await dashboardFetch('200',{});
  await dashboardFetch('401',{signal:AbortSignal.abort()});
  const stale=dashboardFetch('401',{});
  stop();
  const cleanup=onSessionExpiry(()=>count++);
  await stale;
  assert.equal(count,0);
  await Promise.all([dashboardFetch('401',{}),dashboardFetch('401',{})]);
  assert.equal(count,1);
  cleanup();
});
