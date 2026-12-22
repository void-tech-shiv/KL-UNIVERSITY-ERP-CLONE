import { readOutpassOptions } from '../../../../../lib/server/outpass_form.mjs';
import { NextRequest, NextResponse } from 'next/server';
import { clearERPState, failFromCatch, setERPState, upstream } from '../../../../../lib/server/erp';
import {
  buildOutpassPagePath,
  getOutpassCapabilities,
  OUTPASS_HOURLY_FORM_PATH,
  OUTPASS_MULTIDAY_FORM_PATH,
  OutpassUpstreamError,
  parseOutpassHistoryPageHtml,
  parseOutpassHourlyFormHtml,
} from '../../../../../lib/server/erp_outpass';
import { authorizeProfileRequest } from '../../../../../lib/server/erp_profile_auth';
import { parseOutpassDateIso } from '../../../../../lib/outpass_helpers_core.mjs';
import { getAcademicDateParts } from '../../../../../lib/scheduling_engine.mjs';
import { classifyERPTransportError } from '../../../../../lib/server/erp_transport';
import { isFeatureFlagEnabled } from '../../../../../lib/server/cloud_v8.mjs';
import type { OutpassEligibilityApiResponse } from '../../../../../lib/outpass_types';

const OUTPASS_HEADERS = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
} as const;

function eligibilityError(message: string, code: string, status = 502) {
  return NextResponse.json(
    {
      error: message,
      code,
      upstreamVerified: false,
    },
    { status, headers: OUTPASS_HEADERS },
  );
}

export async function GET(request: NextRequest) {
  if (!(await isFeatureFlagEnabled('hostel_outpass'))) {
    return eligibilityError('Hostel Outpass is temporarily disabled.', 'HOSTEL_OUTPASS_DISABLED', 503);
  }
  const auth = await authorizeProfileRequest(request);
  if (!auth.ok) return auth.response;

  const rawDate = request.nextUrl.searchParams.get('date');
  const todayIso = getAcademicDateParts(Date.now()).dateIso;
  const targetDateIso = rawDate ? parseOutpassDateIso(rawDate) : todayIso;
  if (!targetDateIso) {
    return eligibilityError('Invalid target date specified.', 'OUTPASS_INVALID_DATE', 400);
  }

  const { state } = auth;
  try {
    // 1. Check authoritative first page of outpass history
    const listRes = await upstream(buildOutpassPagePath(1), state);
    if (listRes.status === 401 || (listRes.status >= 300 && listRes.status < 400 && (listRes.headers.get('location') || '').toLowerCase().includes('login'))) {
      await clearERPState();
      return eligibilityError('Your ERP session has expired. Please sign in again.', 'UPSTREAM_LOGIN', 401);
    }
    if (!listRes.ok) {
      await setERPState(state);
      return eligibilityError(
        'Unable to verify daily outpass eligibility from University ERP.',
        `OUTPASS_ELIG_HTTP_${listRes.status}`,
        listRes.status === 403 ? 403 : 502,
      );
    }
    const listHtml = await listRes.text();
    const parsedList = parseOutpassHistoryPageHtml(listHtml, state.studentId, 1);

    // 2. Read-only GET on confirmed hourly form to check hosteller eligibility/alerts without submitting
    const capabilities = getOutpassCapabilities();
    let upstreamFormAvailable = false;
    let ineligibleHostel = false;
    let upstreamMessage: string | null = null;

    const formRes = await upstream(OUTPASS_HOURLY_FORM_PATH, state);
    if (formRes.status === 401 || (formRes.status >= 300 && formRes.status < 400 && (formRes.headers.get('location') || '').toLowerCase().includes('login'))) {
      await clearERPState();
      return eligibilityError('Your ERP session has expired. Please sign in again.', 'UPSTREAM_LOGIN', 401);
    }
    if (formRes.status === 403) {
      upstreamFormAvailable = false;
      ineligibleHostel = true;
      upstreamMessage = 'Only eligible hostel students can apply for hostel outpass.';
    } else if (formRes.ok) {
      const formHtml = await formRes.text();
      const parsedForm = parseOutpassHourlyFormHtml(formHtml, state.studentId);
      upstreamFormAvailable = parsedForm.upstreamFormAvailable;
      ineligibleHostel = parsedForm.ineligibleHostel;
      upstreamMessage = parsedForm.upstreamMessage;
      if (upstreamFormAvailable && !ineligibleHostel && !upstreamMessage) {
        Object.assign(capabilities, readOutpassOptions(formHtml, state.studentId));
        try {
          const multidayRes = await upstream(OUTPASS_MULTIDAY_FORM_PATH, state);
          if (multidayRes.ok) {
            const multidayHtml = await multidayRes.text();
            const parsedMulti = parseOutpassHourlyFormHtml(multidayHtml, state.studentId);
            if (parsedMulti.upstreamFormAvailable && !parsedMulti.ineligibleHostel && !parsedMulti.upstreamMessage) {
              const multiCaps = readOutpassOptions(multidayHtml, state.studentId);
              if (multiCaps.directMultiDaySubmissionVerified) {
                capabilities.directMultiDaySubmissionVerified = true;
              }
            }
          }
        } catch {
          // Non-fatal: hourly eligibility remains valid even if multiday probe fails
        }
      }
    } else {
      await setERPState(state);
      return eligibilityError(
        'Unable to verify ERP outpass form availability right now.',
        `OUTPASS_FORM_HTTP_${formRes.status}`,
        502,
      );
    }

    await setERPState(state);
    const body: OutpassEligibilityApiResponse = {
      source: 'erp',
      upstreamVerified: true,
      checkedAtMs: Date.now(),
      targetDateIso,
      upstreamFormAvailable,
      ineligibleHostel,
      upstreamMessage,
      recentRecords: parsedList.records,
      paginationTotalItems: parsedList.totalItems,
      capabilities,
    };

    return NextResponse.json(body, { status: 200, headers: OUTPASS_HEADERS });
  } catch (err) {
    if (err instanceof OutpassUpstreamError) {
      console.warn('[erp/outpass/eligibility]', JSON.stringify({ code: err.diagnosticCode, reason: err.reason }));
      if (err.code === 'UPSTREAM_LOGIN') {
        await clearERPState();
        return eligibilityError(err.message, err.diagnosticCode, 401);
      }
      if (err.code === 'UPSTREAM_ACCOUNT_MISMATCH') {
        await clearERPState();
        return eligibilityError(err.message, err.diagnosticCode, 502);
      }
      await setERPState(state);
      return eligibilityError(err.message, err.diagnosticCode, 502);
    }

    const transport = classifyERPTransportError(err);
    if (transport === 'timeout') {
      await setERPState(state);
      return eligibilityError('Timed out while verifying outpass eligibility. Please retry.', 'OUTPASS_ELIG_TIMEOUT', 504);
    }
    return failFromCatch(err, 'Unable to verify daily outpass eligibility right now.');
  }
}
