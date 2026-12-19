import { NextRequest, NextResponse } from 'next/server';
import { flushAnalyticsIfDue, isFeatureFlagEnabled, queueAnalyticsDelta } from '../../../../lib/server/cloud_v8.mjs';
import { validOrigin } from '../../../../lib/server/erp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Simple per-isolate rate limiter for aggregate ad event tracking
const trackWindows = new Map<string, { count: number; resetAt: number }>();

export async function POST(request: NextRequest) {
  if (!(await validOrigin())) {
    return NextResponse.json({ ok: false }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  if (!(await isFeatureFlagEnabled('advertisements'))) {
    return NextResponse.json({ ok: false, disabled: true }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  }

  const ip = (request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'local')
    .split(',')[0]
    .trim();
  const now = Date.now();
  const cur = trackWindows.get(ip);
  if (!cur || cur.resetAt <= now) {
    trackWindows.set(ip, { count: 1, resetAt: now + 60_000 });
  } else {
    cur.count += 1;
    if (cur.count > 60) {
      return NextResponse.json({ ok: false }, { status: 429, headers: { 'Cache-Control': 'no-store' } });
    }
  }
  if (trackWindows.size > 2048) trackWindows.clear();

  const body = (await request.json().catch(() => null)) as {
    type?: unknown;
    platform?: unknown;
  } | null;
  if (!body || (body.type !== 'impression' && body.type !== 'click')) {
    return NextResponse.json({ ok: false }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  const platform = body.platform === 'android' ? 'android' : 'web';
  queueAnalyticsDelta(
    platform,
    body.type === 'click' ? { clicks: 1 } : { impressions: 1 },
  );
  await flushAnalyticsIfDue(false);
  return NextResponse.json({ ok: true }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
