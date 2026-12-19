import { NextRequest, NextResponse } from 'next/server';
import {
  CloudConfigUnavailableError,
  flushAnalyticsIfDue,
  queueAnalyticsDelta,
  registerStudentDevice,
} from '../../../../lib/server/cloud_v8.mjs';
import { isFcmConfigured } from '../../../../lib/server/fcm.mjs';
import {
  authorizeStudentCloudRequest,
  PRIVATE_V8_HEADERS,
} from '../../../../lib/server/cloud_student_auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const auth = await authorizeStudentCloudRequest(request, { requireCsrf: true });
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as {
    deviceId?: unknown;
    platform?: unknown;
    appVersion?: unknown;
    pushToken?: unknown;
    pushConsent?: unknown;
  } | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json(
      { error: 'Invalid device registration payload.' },
      { status: 400, headers: PRIVATE_V8_HEADERS },
    );
  }

  const platform = body.platform === 'android' ? 'android' : 'web';
  const pushConsent = body.pushConsent === true;
  const pushToken =
    pushConsent && typeof body.pushToken === 'string' ? body.pushToken.trim() : '';

  try {
    const fcmConfigured = await isFcmConfigured();
    const res = await registerStudentDevice(auth.studentId, {
      deviceId: typeof body.deviceId === 'string' ? body.deviceId : undefined,
      platform,
      appVersion: typeof body.appVersion === 'string' ? body.appVersion : undefined,
      pushToken,
      pushConsent,
    });
    queueAnalyticsDelta(platform, { active: 1 });
    await flushAnalyticsIfDue(false);
    return NextResponse.json(
      {
        ...res,
        fcmConfigured,
        pushDeliveryStatus: fcmConfigured && res.hasToken ? 'ready' : 'pending',
      },
      { status: 200, headers: PRIVATE_V8_HEADERS },
    );
  } catch (err) {
    if (err instanceof CloudConfigUnavailableError) {
      return NextResponse.json(
        {
          registered: false,
          fcmConfigured: false,
          pushDeliveryStatus: 'pending',
          code: err.code,
        },
        { status: 503, headers: PRIVATE_V8_HEADERS },
      );
    }
    return NextResponse.json(
      { error: 'Unable to register device.' },
      { status: 500, headers: PRIVATE_V8_HEADERS },
    );
  }
}
