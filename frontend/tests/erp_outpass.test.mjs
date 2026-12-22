import { bindStudentRequest, readOutpassOptions } from '../lib/server/outpass_form.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { HOSTEL_OUTPASS_ENABLED } from '../lib/feature_flags.mjs';
import { MAIN_WORKSPACE_TABS } from '../lib/client/mobile_navigation_core.mjs';
import {
  buildHourlyOutpassSubmissionPayload,
  classifyOutpassSchedule,
  computeOutpassSummary,
  createOutpassSubmissionKey,
  DAILY_OUTPASS_LIMIT_MESSAGE,
  evaluateDailyOutpassEligibility,
  evaluateOutpassOverviewStatus,
  filterAndSortOutpassRequests,
  findCurrentlyValidApprovedOutpass,
  formatOutpassDateTime24h,
  formatOutpassTime24h,
  generateThirtyMinuteSlots,
  getAvailableDepartureSlots,
  getAvailableReturnSlots,
  getRecentOutpassRequests,
  mergeOutpassPages,
  normalizeOutpassApprovalStatus,
  NO_VALID_RETURN_TIME_MESSAGE,
  OUTPASS_SUBMIT_CONFIRM_PROMPT,
  OUTPASS_SUBMIT_SUCCESS_MESSAGE,
  resolveReturnTimeAfterOutChange,
  validateHourlyOutpassDraft,
  validateMultiDayOutpassDraft,
} from '../lib/outpass_helpers_core.mjs';
import {
  evaluateOutpassAlerts,
  NOTIFICATION_CATEGORIES,
  resolveLockScreenPayload,
} from '../lib/notifications_core.mjs';
import {
  aggregateOutpassPages,
  getOutpassCapabilities,
  OUTPASS_HOURLY_FORM_PATH,
  OUTPASS_LIST_PATH,
  OUTPASS_MULTIDAY_FORM_PATH,
  OutpassUpstreamError,
  parseHourlyOutpassSubmitResponseHtml,
  parseOutpassHistoryPageHtml,
  parseOutpassHourlyFormHtml,
  resetOutpassSubmissionGuardForTest,
  submitHourlyOutpassRequest,
} from '../lib/server/erp_outpass.ts';

const STUDENT_ID = '2400030199';

function buildOutpassHtmlPage({
  page = 1,
  perPage = 20,
  totalItems = 39,
  studentId = STUDENT_ID,
  rowsOverride = null,
}) {
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / perPage);
  const startIdx = (page - 1) * perPage + 1;
  const endIdx = Math.min(totalItems, page * perPage);

  if (totalItems === 0) {
    return `
      <html><body>
        <div class="navbar-nav">University ID : ${studentId}</div>
        <div id="w0" class="grid-view">
          <table class="table table-bordered">
            <thead><tr>
              <th>Hostotpild</th><th>Student Uni Id</th><th>Outing Date</th>
              <th>Out Time</th><th>In Time</th><th>Reason</th>
              <th>Assigned To Profile</th><th>Warden Uni Id</th><th>Warden Name</th>
              <th>Approval Status</th><th>Approved By</th><th>Cancellation/Status</th>
              <th>Cancel Date</th><th>View Details</th>
            </tr></thead>
            <tbody><tr><td colspan="14"><div class="empty">No results found.</div></td></tr></tbody>
          </table>
        </div>
      </body></html>
    `;
  }

  const rows = [];
  for (let idx = startIdx; idx <= endIdx; idx += 1) {
    if (rowsOverride) {
      rows.push(rowsOverride(idx));
      continue;
    }
    const day = ((idx - 1) % 28) + 1;
    const status = idx % 5 === 0 ? 'Pending' : idx % 7 === 0 ? 'Rejected' : 'Approved';
    rows.push(`
      <tr>
        <td>OP-${1000 + idx}</td>
        <td>${studentId}</td>
        <td>2026-11-${String(day).padStart(2, '0')}</td>
        <td>12:00 PM</td>
        <td>09:00 PM</td>
        <td>Personal outing #${idx}</td>
        <td>Hostel Student</td>
        <td>W-${idx}</td>
        <td>Dr. Warden ${idx}</td>
        <td>${status}</td>
        <td>${status === 'Approved' ? `Dr. Warden ${idx}` : '-'}</td>
        <td>${idx % 11 === 0 ? 'Cancelled' : '-'}</td>
        <td>${idx % 11 === 0 ? '2026-11-01' : '-'}</td>
        <td><a href="/index.php?r=hostel%2Fhostel-student-outpass-requests-info%2Fview&id=${idx}">View Details</a></td>
      </tr>
    `);
  }

  const pageLinks = [];
  const windowEnd = Math.min(totalPages, Math.max(page + 4, 10));
  for (let p = 1; p <= windowEnd; p += 1) {
    pageLinks.push(
      `<li class="${p === page ? 'active' : ''}"><a href="/index.php?r=hostel%2Fhostel-student-outpass-requests-info%2Fmy_outpass_list&amp;page=${p}" data-page="${p - 1}">${p}</a></li>`,
    );
  }
  if (page < totalPages) {
    pageLinks.push(
      `<li class="next"><a href="/index.php?r=hostel%2Fhostel-student-outpass-requests-info%2Fmy_outpass_list&amp;page=${page + 1}" data-page="${page}">Next</a></li>`,
    );
  }

  return `
    <html><body>
      <div class="navbar-nav">University ID : ${studentId}</div>
      <div id="w0" class="grid-view">
        <div class="summary">Showing ${startIdx} - ${endIdx} of ${totalItems} items.</div>
        <table class="table table-bordered">
          <thead><tr>
            <th>Hostotpild</th><th>Student Uni Id</th><th>Outing Date</th>
            <th>Out Time</th><th>In Time</th><th>Reason</th>
            <th>Assigned To Profile</th><th>Warden Uni Id</th><th>Warden Name</th>
            <th>Approval Status</th><th>Approved By</th><th>Cancellation/Status</th>
            <th>Cancel Date</th><th>View Details</th>
          </tr></thead>
          <tbody>${rows.join('')}</tbody>
        </table>
        <ul class="pagination">${pageLinks.join('')}</ul>
      </div>
    </body></html>
  `;
}

test('confirmed ERP route constants match university specification exactly', () => {
  assert.equal(
    OUTPASS_HOURLY_FORM_PATH,
    '/index.php?r=hostel%2Fhostel-student-outpass-requests-info%2Fapply_outpass',
  );
  assert.equal(
    OUTPASS_LIST_PATH,
    '/index.php?r=hostel%2Fhostel-student-outpass-requests-info%2Fmy_outpass_list',
  );
});

test('hourly form validates complete 48 24h slots, >=30m dynamic return slots, and IST eligibility', () => {
  // All 48 slots from 00:00 to 23:30 in 24-hour format
  const allSlots = generateThirtyMinuteSlots();
  assert.equal(allSlots.length, 48);
  assert.equal(allSlots[0].label, '00:00');
  assert.equal(allSlots[1].label, '00:30');
  assert.equal(allSlots[46].label, '23:00');
  assert.equal(allSlots[47].label, '23:30');
  assert.ok(allSlots.every((s) => /^\d{2}:\d{2}$/.test(s.label) && s.label === s.value24));

  // 10:15 IST on 2026-12-19: dropdown still presents all 48 official ERP slots
  const nowIst1015 = Date.UTC(2026, 11, 19, 4, 45);
  const depSlots = getAvailableDepartureSlots('2026-12-19', nowIst1015);
  assert.equal(depSlots.length, 48);
  assert.equal(depSlots[0].label, '00:00');
  assert.equal(depSlots[depSlots.length - 1].label, '23:30');

  // Midnight (00:00) -> 00:30..23:30 (47 options)
  const midnightRet = getAvailableReturnSlots(0);
  assert.equal(midnightRet.length, 47);
  assert.equal(midnightRet[0].label, '00:30');
  assert.equal(midnightRet[midnightRet.length - 1].label, '23:30');

  // Morning (08:00) -> 08:30..23:30 & Afternoon (15:00) -> 15:30..23:30
  const morningRet = getAvailableReturnSlots(8 * 60);
  assert.equal(morningRet[0].label, '08:30');
  assert.equal(morningRet[morningRet.length - 1].label, '23:30');
  const afternoonRet = getAvailableReturnSlots(15 * 60);
  assert.equal(afternoonRet[0].label, '15:30');
  assert.equal(afternoonRet[afternoonRet.length - 1].label, '23:30');

  // Late-night boundary slots
  assert.deepEqual(
    getAvailableReturnSlots(22 * 60 + 30).map((s) => s.label),
    ['23:00', '23:30'],
  );
  assert.deepEqual(
    getAvailableReturnSlots(23 * 60).map((s) => s.label),
    ['23:30'],
  );
  assert.deepEqual(getAvailableReturnSlots(23 * 60 + 30), []);

  // Out Time change preserves valid In Time and resets invalid/equal/too-short In Time
  assert.equal(resolveReturnTimeAfterOutChange('12:00', '17:00'), '17:00');
  assert.equal(resolveReturnTimeAfterOutChange('17:00', '17:00'), '');
  assert.equal(resolveReturnTimeAfterOutChange('17:00', '16:30'), '');
  assert.equal(resolveReturnTimeAfterOutChange('23:30', '23:30'), '');

  // Today IST still blocks past departure times during validation
  const pastToday = validateHourlyOutpassDraft(
    {
      appliedDateIso: '2026-12-19',
      outTime: '08:00',
      inTime: '09:00',
      reason: 'Early check',
    },
    nowIst1015,
  );
  assert.equal(pastToday.valid, false);
  assert.ok(pastToday.errors.outTime);

  // Equal, reversed, and < 30 min return times fail
  for (const [outTime, inTime] of [
    ['14:00', '14:00'],
    ['14:00', '13:00'],
    ['14:00', '14:15'],
  ]) {
    const res = validateHourlyOutpassDraft(
      { appliedDateIso: '2026-12-20', outTime, inTime, reason: 'Valid reason' },
      nowIst1015,
    );
    assert.equal(res.valid, false);
    assert.ok(res.errors.inTime);
    assert.equal(res.durationMinutes, null);
  }

  // Last slot 23:30 yields explicit no same-day return error
  const lastSlot = validateHourlyOutpassDraft(
    { appliedDateIso: '2026-12-20', outTime: '23:30', inTime: '', reason: 'Late night' },
    nowIst1015,
  );
  assert.equal(lastSlot.valid, false);
  assert.equal(lastSlot.errors.inTime, NO_VALID_RETURN_TIME_MESSAGE);

  // Minimum 30-min (23:00 -> 23:30) and standard duration work
  const minValid = validateHourlyOutpassDraft(
    { appliedDateIso: '2026-12-20', outTime: '23:00', inTime: '23:30', reason: 'Quick errand' },
    nowIst1015,
  );
  assert.equal(minValid.valid, true);
  assert.equal(minValid.durationMinutes, 30);
  assert.ok(minValid.durationLabel);

  const valid = validateHourlyOutpassDraft(
    {
      appliedDateIso: '2026-12-19',
      outTime: '12:00',
      inTime: '21:00',
      reason: 'Medical checkup and medicines',
      meals: {
        breakfast: 'not_required',
        lunch: 'required',
        snack: 'not_required',
        dinner: 'required',
      },
    },
    nowIst1015,
  );
  assert.equal(valid.valid, true);
  assert.equal(valid.durationMinutes, 540);
  assert.equal(valid.durationLabel, '9 hours');

  // Consistent 24-hour formatting helper
  assert.equal(formatOutpassTime24h('12:00 AM'), '00:00');
  assert.equal(formatOutpassTime24h('02:30 PM'), '14:30');
  assert.equal(formatOutpassDateTime24h('2026-12-19 06:00 PM'), '2026-12-19 18:00');
});

test('multi-day validation computes exact days + hours duration across dates', () => {
  const nowMs = Date.UTC(2026, 11, 19, 4, 30);
  const valid = validateMultiDayOutpassDraft(
    {
      departureDateIso: '2026-12-24',
      departureTime: '09:00 AM',
      returnDateIso: '2026-12-27',
      returnTime: '06:00 PM',
      reason: 'Family function out of town',
    },
    nowMs,
  );
  assert.equal(valid.valid, true);
  assert.equal(valid.durationMinutes, (3 * 24 + 9) * 60);
  assert.equal(valid.durationLabel, '3 days 9 hours');

  const invalid = validateMultiDayOutpassDraft(
    {
      departureDateIso: '2026-12-27',
      departureTime: '09:00 AM',
      returnDateIso: '2026-12-24',
      returnTime: '06:00 PM',
      reason: 'Family trip',
    },
    nowMs,
  );
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.returnDateIso);
});

test('separated approval status and IST schedule status never mark expired passes as active', () => {
  const pastApproved = {
    requestId: 'OP-1',
    outingDateIso: '2026-12-10',
    outDateIso: '2026-12-10',
    inDateIso: '2026-12-10',
    outTimestampMs: Date.UTC(2026, 11, 10, 6, 30), // 12:00 PM IST
    inTimestampMs: Date.UTC(2026, 11, 10, 15, 30), // 09:00 PM IST
    approvalStatus: 'approved',
  };
  const activeApproved = {
    requestId: 'OP-2',
    outingDateIso: '2026-12-19',
    outDateIso: '2026-12-19',
    inDateIso: '2026-12-19',
    outTimestampMs: Date.UTC(2026, 11, 19, 6, 30), // 12:00 PM IST
    inTimestampMs: Date.UTC(2026, 11, 19, 15, 30), // 09:00 PM IST
    approvalStatus: 'approved',
  };
  const now1400Ist = Date.UTC(2026, 11, 19, 8, 30);

  assert.equal(classifyOutpassSchedule(pastApproved, now1400Ist).status, 'past');
  assert.equal(pastApproved.approvalStatus, 'approved');
  assert.equal(classifyOutpassSchedule(activeApproved, now1400Ist).status, 'currently_valid');
  assert.equal(findCurrentlyValidApprovedOutpass([pastApproved, activeApproved], now1400Ist)?.requestId, 'OP-2');
  assert.equal(findCurrentlyValidApprovedOutpass([pastApproved], now1400Ist), null);
});

test('Daily Outpass Eligibility enforces One Outpass Per Day across all required cases', () => {
  const mkReq = (id, outIso, inIso, approvalStatus) => ({
    requestId: id,
    outingDate: outIso,
    outingDateIso: outIso,
    outDateIso: outIso,
    inDateIso: inIso,
    approvalStatus,
    approvalLabel: approvalStatus[0].toUpperCase() + approvalStatus.slice(1),
  });

  // 1. First request of the day
  const first = evaluateDailyOutpassEligibility({
    targetDateIso: '2026-12-19',
    historyRecords: [],
    eligibilityVerified: true,
  });
  assert.equal(first.canApply, true);
  assert.equal(first.status, 'eligible');

  // 2. Duplicate hourly (pending)
  const dupPending = evaluateDailyOutpassEligibility({
    targetDateIso: '2026-12-19',
    historyRecords: [mkReq('OP-1', '2026-12-19', '2026-12-19', 'pending')],
    eligibilityVerified: true,
  });
  assert.equal(dupPending.canApply, false);
  assert.equal(dupPending.message, DAILY_OUTPASS_LIMIT_MESSAGE);
  assert.equal(dupPending.blockingRequest.requestId, 'OP-1');

  // 3. Duplicate hourly (approved)
  assert.equal(
    evaluateDailyOutpassEligibility({
      targetDateIso: '2026-12-19',
      historyRecords: [mkReq('OP-2', '2026-12-19', '2026-12-19', 'approved')],
      eligibilityVerified: true,
    }).canApply,
    false,
  );

  // 4. Duplicate rejected or cancelled STILL blocks unless ERP allows restoration
  for (const status of ['rejected', 'cancelled']) {
    assert.equal(
      evaluateDailyOutpassEligibility({
        targetDateIso: '2026-12-19',
        historyRecords: [mkReq('OP-3', '2026-12-19', '2026-12-19', status)],
        eligibilityVerified: true,
      }).canApply,
      false,
    );
  }

  // 5. Hourly vs multi-day overlap & duplicate multi-day
  const existingMultiday = mkReq('OP-MD', '2026-12-24', '2026-12-27', 'approved');
  assert.equal(
    evaluateDailyOutpassEligibility({
      targetDateIso: '2026-12-25',
      historyRecords: [existingMultiday],
      eligibilityVerified: true,
    }).canApply,
    false,
  );
  assert.equal(
    evaluateDailyOutpassEligibility({
      targetDateIso: '2026-12-22',
      targetEndDateIso: '2026-12-24',
      historyRecords: [existingMultiday],
      eligibilityVerified: true,
    }).canApply,
    false,
  );

  // 6. Next-day eligibility allowed when no record overlaps Dec 20
  assert.equal(
    evaluateDailyOutpassEligibility({
      targetDateIso: '2026-12-20',
      historyRecords: [mkReq('OP-1', '2026-12-19', '2026-12-19', 'approved')],
      eligibilityVerified: true,
    }).canApply,
    true,
  );

  // 7. Network failure fails closed
  const netFail = evaluateDailyOutpassEligibility({
    targetDateIso: '2026-12-19',
    historyRecords: [],
    eligibilityVerified: false,
  });
  assert.equal(netFail.canApply, false);
  assert.equal(netFail.status, 'error');

  // 8. Non-hosteller ineligible
  const ineligible = evaluateDailyOutpassEligibility({
    targetDateIso: '2026-12-19',
    historyRecords: [],
    eligibilityVerified: true,
    ineligibleHostel: true,
    upstreamBlockedMessage: 'Not a hostel student.',
  });
  assert.equal(ineligible.canApply, false);
  assert.equal(ineligible.status, 'ineligible');
});

test('HTML parser enforces student isolation and inspects hourly form eligibility banners safely', () => {
  const wrongStudentHtml = buildOutpassHtmlPage({ totalItems: 2, studentId: '9999999999' });
  assert.throws(
    () => parseOutpassHistoryPageHtml(wrongStudentHtml, STUDENT_ID, 1),
    (err) => err instanceof OutpassUpstreamError && err.code === 'UPSTREAM_ACCOUNT_MISMATCH',
  );

  const validHtml = buildOutpassHtmlPage({ totalItems: 2 });
  const parsed = parseOutpassHistoryPageHtml(validHtml, STUDENT_ID, 1);
  assert.equal(parsed.records.length, 2);
  assert.equal(parsed.records[0].studentId, null); // Redacted from API payload
  assert.equal(parsed.records[0].requestId, 'OP-1001');

  const ineligibleHtml =
    '<html><body><div class="alert alert-danger">You are not a hostel student and are not eligible for outpass.</div></body></html>';
  const formRes = parseOutpassHourlyFormHtml(ineligibleHtml, STUDENT_ID);
  assert.equal(formRes.ineligibleHostel, true);
  assert.equal(formRes.upstreamFormAvailable, false);
});

test('Outpass history pagination supports 0, 20, 39, 100 and 1000 mocked records cleanly', async () => {
  for (const total of [0, 20, 39, 100, 1000]) {
    const maxPages = total === 1000 ? 50 : 10;
    const agg = await aggregateOutpassPages({
      authenticatedStudentId: STUDENT_ID,
      maxPages,
      fetchPage: async (pageNum) =>
        buildOutpassHtmlPage({ page: pageNum, perPage: 20, totalItems: total }),
    });
    assert.equal(agg.records.length, total);
    assert.equal(agg.totalSourceItems, total);
    assert.equal(agg.incomplete, false);
  }

  // Verify partial failure preserves page 1 without discarding loaded records
  const partial = await aggregateOutpassPages({
    authenticatedStudentId: STUDENT_ID,
    maxPages: 10,
    fetchPage: async (pageNum) => {
      if (pageNum === 2) throw new Error('Simulated 502 on page 2');
      return buildOutpassHtmlPage({ page: pageNum, perPage: 20, totalItems: 39 });
    },
  });
  assert.equal(partial.records.length, 20);
  assert.equal(partial.incomplete, true);
  assert.equal(partial.failedPage, 2);

  const summary = computeOutpassSummary(partial.records, partial.totalSourceItems);
  assert.equal(summary.isPartial, true);
  assert.equal(summary.totalLoaded, 20);
  assert.equal(summary.totalKnown, 39);

  // Deduplication across repeated records in mergeOutpassPages
  const merged = mergeOutpassPages(partial.records, [partial.records[0], { ...partial.records[1], requestId: 'OP-NEW' }]);
  assert.equal(merged.records.length, 21);
  assert.equal(merged.duplicatesRemoved, 1);

  const filtered = filterAndSortOutpassRequests(merged.records, {
    status: 'approved',
    search: 'Personal',
    sortBy: 'oldest',
  });
  assert.ok(filtered.every((r) => r.approvalStatus === 'approved'));
});

test('Outpass notifications evaluate status/cancellation diffs and mask private outing reasons on lock screen', () => {
  const prevSnap = {
    'OP-1': { approvalStatus: 'pending', cancellationStatus: '' },
  };
  const nextReq = [
    {
      requestId: 'OP-1',
      outingDate: '2026-12-20',
      outTime: '12:00 PM',
      inTime: '06:00 PM',
      approvalStatus: 'approved',
      approvalLabel: 'Approved',
      cancellationStatus: null,
      reason: 'Private clinic visit',
      outTimestampMs: Date.UTC(2026, 11, 20, 6, 30),
      inTimestampMs: Date.UTC(2026, 11, 20, 12, 30),
    },
  ];
  const evalRes = evaluateOutpassAlerts({
    requests: nextReq,
    previousSnapshot: prevSnap,
    nowMs: Date.UTC(2026, 11, 20, 0, 0),
  });
  assert.equal(evalRes.notifications.length, 1);
  assert.equal(evalRes.notifications[0].category, NOTIFICATION_CATEGORIES.HOSTEL_OUTPASS);
  assert.equal(evalRes.scheduled.length, 2); // Upcoming departure + return reminder

  const masked = resolveLockScreenPayload(evalRes.notifications[0], true);
  assert.equal(masked.title, 'Hostel Outpass Updated');
  assert.equal(masked.body.includes('Private clinic visit'), false);
});

test('Sidebar, navigation source, feature flag, and privacy invariants respect HOSTEL_OUTPASS_ENABLED cleanly', () => {
  assert.equal(HOSTEL_OUTPASS_ENABLED, false);
  assert.equal(MAIN_WORKSPACE_TABS.includes('outpass'), HOSTEL_OUTPASS_ENABLED);

  const navSrc = readFileSync(new URL('../lib/client/mobile_navigation.ts', import.meta.url), 'utf8');
  assert.match(navSrc, /HOSTEL SERVICES/);
  assert.match(navSrc, /Hostel Outpass/);
  assert.match(navSrc, /\.filter\(\(entry\) => entry\.items\.length > 0\)/);

  const workspaceSrc = readFileSync(new URL('../screens/AttendanceWorkspace.tsx', import.meta.url), 'utf8');
  assert.match(workspaceSrc, /cloudFlags\.hostel_outpass === true/);

  const clientApiSrc = readFileSync(new URL('../lib/client/outpass_api.ts', import.meta.url), 'utf8');
  assert.match(clientApiSrc, /HOSTEL_OUTPASS_DISABLED/);

  for (const routeFile of [
    '../app/api/erp/outpass/route.ts',
    '../app/api/erp/outpass/eligibility/route.ts',
    '../app/api/erp/outpass/submit/route.ts',
  ]) {
    const src = readFileSync(new URL(routeFile, import.meta.url), 'utf8');
    assert.match(src, /await isFeatureFlagEnabled\('hostel_outpass'\)/);
    assert.match(src, /HOSTEL_OUTPASS_DISABLED/);
  }
});

test('Native hourly outpass submission workflow covers all 9 mocked scenarios safely', async () => {
  assert.equal(OUTPASS_SUBMIT_CONFIRM_PROMPT, 'Submit this outpass request for warden approval?');
  assert.equal(
    OUTPASS_SUBMIT_SUCCESS_MESSAGE,
    'Outpass request submitted successfully. Your request has been sent for warden approval.',
  );
  assert.equal(getOutpassCapabilities().directSubmissionVerified, false);

  const nowMs = Date.UTC(2026, 11, 20, 4, 30); // 10:00 IST on 2026-12-20
  const validFormHtml = `
    <html><body>
      <div class="navbar-nav">University ID : ${STUDENT_ID}</div>
      <form id="w0" action="${OUTPASS_HOURLY_FORM_PATH}" method="post">
        <input type="hidden" name="_csrf" value="erp-csrf-token-123" />
        <input name="appliedDate" />
        <select name="outTime"></select>
        <select name="inTime"></select>
        <textarea name="reason"></textarea>
        <select name="breakfast"></select>
      </form>
    </body></html>
  `;
  const emptyListHtml = buildOutpassHtmlPage({ totalItems: 0 });

  const mockContract = {
    targetPath: OUTPASS_HOURLY_FORM_PATH,
    buildFormBody: ({ csrfToken, submission }) =>
      new URLSearchParams({
        _csrf: csrfToken,
        appliedDate: submission.appliedDateIso,
        outTime: submission.outTime,
        inTime: submission.inTime,
        reason: submission.reason,
        breakfast: submission.meals.breakfast,
        lunch: submission.meals.lunch,
        snack: submission.meals.snack,
        dinner: submission.meals.dinner,
      }),
  };

  const basePayload = {
    appliedDateIso: '2026-12-20',
    outTime: '14:00',
    inTime: '18:00',
    reason: 'Dentist appointment and pharmacy visit',
    meals: {
      breakfast: 'not_required',
      lunch: 'required',
      snack: 'not_required',
      dinner: 'required',
    },
    submissionKey: createOutpassSubmissionKey(),
  };

  // 1. Fail-closed fallback when authorized write contract is unavailable
  resetOutpassSubmissionGuardForTest();
  const unverified = await submitHourlyOutpassRequest({
    authenticatedStudentId: STUDENT_ID,
    rawBody: basePayload,
    nowMs,
    fetchGet: async (path) =>
      new Response(path.includes('apply_outpass') ? validFormHtml : emptyListHtml, { status: 200 }),
    fetchPost: async () => {
      throw new Error('Must not POST without verified contract');
    },
    submitContract: null,
  });
  assert.equal(unverified.ok, false);
  assert.equal(unverified.status, 501);
  assert.equal(unverified.code, 'OUTPASS_SUBMIT_UNVERIFIED');

  // 2. Successful submission -> Pending approval (never auto-approved)
  resetOutpassSubmissionGuardForTest();
  let postCount = 0;
  const successHtml = `
    <html><body>
      <div class="navbar-nav">University ID : ${STUDENT_ID}</div>
      <div class="alert alert-success">Your outpass request has been submitted and sent for warden approval.</div>
      <div id="w0" class="grid-view">
        <table class="table table-bordered">
          <thead><tr>
            <th>Hostotpild</th><th>Student Uni Id</th><th>Outing Date</th>
            <th>Out Time</th><th>In Time</th><th>Reason</th>
            <th>Assigned To Profile</th><th>Warden Uni Id</th><th>Warden Name</th>
            <th>Approval Status</th><th>Approved By</th><th>Cancellation/Status</th>
            <th>Cancel Date</th><th>View Details</th>
          </tr></thead>
          <tbody>
            <tr>
              <td>OP-7001</td><td>${STUDENT_ID}</td><td>2026-12-20</td>
              <td>14:00</td><td>18:00</td><td>Dentist appointment and pharmacy visit</td>
              <td>Hostel Student</td><td>W-5</td><td>Dr. Hostel Warden</td>
              <td>Pending</td><td>-</td><td>-</td><td>-</td><td><a href="/view">View Details</a></td>
            </tr>
          </tbody>
        </table>
      </div>
    </body></html>
  `;
  const okRes = await submitHourlyOutpassRequest({
    authenticatedStudentId: STUDENT_ID,
    rawBody: basePayload,
    nowMs,
    submitContract: mockContract,
    fetchGet: async (path) =>
      new Response(path.includes('apply_outpass') ? validFormHtml : emptyListHtml, { status: 200 }),
    fetchPost: async (_path, body) => {
      postCount += 1;
      assert.equal(body.get('_csrf'), 'erp-csrf-token-123');
      assert.equal(body.get('outTime'), '14:00');
      assert.equal(body.get('inTime'), '18:00');
      return new Response(successHtml, { status: 200 });
    },
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.result.submitted, true);
  assert.equal(okRes.result.requestId, 'OP-7001');
  assert.equal(okRes.result.approvalStatus, 'pending');
  assert.equal(okRes.result.approvalLabel, 'Pending');
  assert.equal(okRes.result.message, OUTPASS_SUBMIT_SUCCESS_MESSAGE);
  assert.equal(postCount, 1);

  // 3. Duplicate submission using the same submissionKey is blocked without calling ERP again
  const dupRes = await submitHourlyOutpassRequest({
    authenticatedStudentId: STUDENT_ID,
    rawBody: basePayload,
    nowMs,
    submitContract: mockContract,
    fetchGet: async () => new Response(emptyListHtml, { status: 200 }),
    fetchPost: async () => new Response(successHtml, { status: 200 }),
  });
  assert.equal(dupRes.ok, false);
  assert.equal(dupRes.status, 409);
  assert.equal(dupRes.code, 'OUTPASS_DUPLICATE_SUBMISSION');
  assert.equal(postCount, 1);

  // 4. Daily application limit enforced before POST
  resetOutpassSubmissionGuardForTest();
  const sameDayHtml = buildOutpassHtmlPage({
    totalItems: 1,
    rowsOverride: () => `
      <tr>
        <td>OP-EXISTING</td><td>${STUDENT_ID}</td><td>2026-12-20</td>
        <td>10:00</td><td>12:00</td><td>Morning outing</td>
        <td>Hostel Student</td><td>W-1</td><td>Dr. Warden</td>
        <td>Pending</td><td>-</td><td>-</td><td>-</td><td>View</td>
      </tr>
    `,
  });
  const limitRes = await submitHourlyOutpassRequest({
    authenticatedStudentId: STUDENT_ID,
    rawBody: { ...basePayload, submissionKey: createOutpassSubmissionKey() },
    nowMs,
    submitContract: mockContract,
    fetchGet: async (path) =>
      new Response(path.includes('apply_outpass') ? validFormHtml : sameDayHtml, { status: 200 }),
    fetchPost: async () => {
      throw new Error('Must not POST when daily limit already reached');
    },
  });
  assert.equal(limitRes.ok, false);
  assert.equal(limitRes.status, 409);
  assert.equal(limitRes.code, 'OUTPASS_DAILY_LIMIT');

  // 5. Session expiration clears session and returns 401
  resetOutpassSubmissionGuardForTest();
  const expiredRes = await submitHourlyOutpassRequest({
    authenticatedStudentId: STUDENT_ID,
    rawBody: { ...basePayload, submissionKey: createOutpassSubmissionKey() },
    nowMs,
    submitContract: mockContract,
    fetchGet: async () =>
      new Response('<form id="login-form"><input name="LoginForm[username]"></form>', {
        status: 200,
      }),
    fetchPost: async () => new Response('', { status: 500 }),
  });
  assert.equal(expiredRes.ok, false);
  assert.equal(expiredRes.status, 401);
  assert.equal(expiredRes.clearSession, true);

  // 6. Network failure on POST never auto-retries and blocks uncertain replay
  resetOutpassSubmissionGuardForTest();
  let netPosts = 0;
  const uncertainKey = createOutpassSubmissionKey();
  const netFailRes = await submitHourlyOutpassRequest({
    authenticatedStudentId: STUDENT_ID,
    rawBody: { ...basePayload, submissionKey: uncertainKey },
    nowMs,
    submitContract: mockContract,
    fetchGet: async (path) =>
      new Response(path.includes('apply_outpass') ? validFormHtml : emptyListHtml, { status: 200 }),
    fetchPost: async () => {
      netPosts += 1;
      throw new Error('socket hang up');
    },
  });
  assert.equal(netFailRes.ok, false);
  assert.equal(netFailRes.status, 502);
  assert.equal(netFailRes.uncertain, true);
  assert.equal(netPosts, 1);

  const replayUncertain = await submitHourlyOutpassRequest({
    authenticatedStudentId: STUDENT_ID,
    rawBody: { ...basePayload, submissionKey: uncertainKey },
    nowMs,
    submitContract: mockContract,
    fetchGet: async () => new Response(emptyListHtml, { status: 200 }),
    fetchPost: async () => new Response(successHtml, { status: 200 }),
  });
  assert.equal(replayUncertain.ok, false);
  assert.equal(replayUncertain.status, 409);
  assert.equal(replayUncertain.code, 'OUTPASS_UNCERTAIN_SUBMISSION');
  assert.equal(netPosts, 1);

  // 7. Invalid form rejected before hitting upstream
  resetOutpassSubmissionGuardForTest();
  const invalidFormRes = await submitHourlyOutpassRequest({
    authenticatedStudentId: STUDENT_ID,
    rawBody: { ...basePayload, outTime: '23:30', inTime: '', submissionKey: createOutpassSubmissionKey() },
    nowMs,
    submitContract: mockContract,
    fetchGet: async () => {
      throw new Error('Must not call upstream on invalid input');
    },
    fetchPost: async () => {
      throw new Error('Must not call upstream on invalid input');
    },
  });
  assert.equal(invalidFormRes.ok, false);
  assert.equal(invalidFormRes.status, 400);
  assert.equal(invalidFormRes.code, 'OUTPASS_INVALID_INPUT');

  // 8. Unauthorized / non-hosteller student rejected cleanly with 403
  resetOutpassSubmissionGuardForTest();
  const unauthRes = await submitHourlyOutpassRequest({
    authenticatedStudentId: STUDENT_ID,
    rawBody: { ...basePayload, submissionKey: createOutpassSubmissionKey() },
    nowMs,
    submitContract: mockContract,
    fetchGet: async (path) =>
      path.includes('apply_outpass')
        ? new Response('Access denied', { status: 403 })
        : new Response(emptyListHtml, { status: 200 }),
    fetchPost: async () => {
      throw new Error('Must not POST when student is ineligible');
    },
  });
  assert.equal(unauthRes.ok, false);
  assert.equal(unauthRes.status, 403);
  assert.equal(unauthRes.code, 'OUTPASS_INELIGIBLE');

  // 9. Warden rejection notification diff preserves lock-screen privacy
  const rejectedAlerts = evaluateOutpassAlerts({
    requests: [
      {
        requestId: 'OP-7001',
        outingDate: '2026-12-20',
        approvalStatus: 'rejected',
        approvalLabel: 'Rejected',
        reason: 'Dentist appointment and pharmacy visit',
      },
    ],
    previousSnapshot: {
      'OP-7001': { approvalStatus: 'pending', cancellationStatus: '' },
    },
    nowMs,
  });
  assert.equal(rejectedAlerts.notifications.length, 1);
  assert.equal(rejectedAlerts.notifications[0].title, 'Outpass Rejected');
  const maskedReject = resolveLockScreenPayload(rejectedAlerts.notifications[0], true);
  assert.equal(maskedReject.title, 'Hostel Outpass Updated');
  assert.equal(maskedReject.body.includes('Dentist'), false);
});

// Synthetic ERP pages. No test contacts the university or submits a real outing.
const demoDate = '2027-04-10';
const now = Date.parse('2027-04-09T10:00:00+05:30');
const localRequest = {
  category: 'hourly', appliedDateIso: demoDate, outTime: '14:00', inTime: '14:30',
  reason: 'Collect library books', submissionKey: 'op_local_form_demo',
  meals: { breakfast: 'not_required', lunch: 'required', snack: 'required', dinner: 'not_required' },
};
const homeRequest = {
  category: 'multiday', appliedDateIso: demoDate, returnDateIso: '2027-04-11',
  outTime: '23:30', inTime: '00:00', reason: 'Visit family', submissionKey: 'op_home_form_demo',
};
const demoIdentity = '<div class="navbar-nav">Student ID ' + STUDENT_ID + '</div>';
const formStart = '<form action="' + OUTPASS_HOURLY_FORM_PATH + '" method="post">' +
  '<input type="hidden" name="_csrf" value="test-only-csrf"><textarea name="Outpass[reason]"></textarea>';
const localForm = formStart + '<input type="date" name="Outpass[outing_date]">' +
  '<select name="Outpass[out_time]"><option value="14:00:00">14:00</option></select>' +
  '<select name="Outpass[in_time]"><option value="14:30:00">14:30</option>' +
  '<option disabled value="15:00:00">15:00</option></select>' +
  ['breakfast', 'lunch', 'snack', 'dinner'].map(k =>
    '<select name="Outpass[' + k + ']"><option value="YES">Yes</option><option value="NO">No</option></select>'
  ).join('') + '</form>';
const homeForm = formStart +
  '<input type="datetime-local" name="Outpass[out_datetime]">' +
  '<input type="datetime-local" name="Outpass[in_datetime]"></form>';
const homeAndLocal = demoIdentity + localForm + homeForm;

function mockStudentSession({ html = homeAndLocal, history, post } = {}) {
  resetOutpassSubmissionGuardForTest();
  const posts = [];
  return {
    posts,
    apply: rawBody => submitHourlyOutpassRequest({
      authenticatedStudentId: STUDENT_ID, nowMs: now, rawBody, submitContract: 'student-form',
      fetchGet: async path => new Response(
        (path === OUTPASS_HOURLY_FORM_PATH || path === OUTPASS_MULTIDAY_FORM_PATH) ? html :
        history ? history(path, posts.length) : buildOutpassHtmlPage({ totalItems: 0 })),
      fetchPost: async (path, data) => {
        posts.push({ path, data });
        if (post) return post();
        return new Response(demoIdentity +
          '<div class="alert-success">Outpass submitted for warden approval</div>');
      },
    }),
  };
}

test('live form capabilities expose allowed times with no secrets or field names', () => {
  const options = readOutpassOptions(homeAndLocal, STUDENT_ID);
  assert.deepEqual(options, {
    directSubmissionVerified: true, directMultiDaySubmissionVerified: true,
    departureTimes: ['14:00'], returnTimes: ['14:30'],
  });
  assert.equal(readOutpassOptions(homeAndLocal, '1111122222').directSubmissionVerified, false);
  assert.equal(readOutpassOptions(localForm, STUDENT_ID).directSubmissionVerified, false);
});

test('local outing binds ERP select values, meals and fresh token only, never student-supplied approval', async () => {
  const { posts, apply } = mockStudentSession();
  const result = await apply({ ...localRequest, approved: true, studentId: '1111122222', _csrf: 'ignore' });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.result.approvalStatus, 'pending');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].path, OUTPASS_HOURLY_FORM_PATH);
  assert.deepEqual(Object.fromEntries(posts[0].data), {
    _csrf: 'test-only-csrf', 'Outpass[outing_date]': demoDate, 'Outpass[reason]': localRequest.reason,
    'Outpass[out_time]': '14:00:00', 'Outpass[in_time]': '14:30:00',
    'Outpass[breakfast]': 'NO', 'Outpass[lunch]': 'YES', 'Outpass[snack]': 'YES', 'Outpass[dinner]': 'NO',
  });
  assert.equal((await apply(localRequest)).status, 409);
  assert.equal(posts.length, 1);
});

test('home outing spanning IST midnight binds a matching datetime-local form only', async () => {
  const { posts, apply } = mockStudentSession();
  const result = await apply(homeRequest);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.result.approvalStatus, 'pending');
  assert.deepEqual(Object.fromEntries(posts[0].data), {
    _csrf: 'test-only-csrf', 'Outpass[out_datetime]': demoDate + 'T23:30',
    'Outpass[in_datetime]': '2027-04-11T00:00', 'Outpass[reason]': homeRequest.reason,
  });
  const unsupported = mockStudentSession({ html: demoIdentity + localForm });
  assert.equal((await unsupported.apply(homeRequest)).code, 'OUTPASS_SUBMIT_UNVERIFIED');
  assert.equal(unsupported.posts.length, 0);
});

test('foreign, ambiguous, incomplete, dynamic or privileged forms fall back without any POST', async () => {
  for (const form of [
    localForm.replace(OUTPASS_HOURLY_FORM_PATH, 'https://example.invalid/'),
    localForm.replace('apply_outpass', 'approve'), localForm.replace('post', 'get'),
    localForm.replace('_csrf', 'unknown'), localForm.replace('14:30:00', ''),
    localForm.replace('dinner', 'unknown'), localForm + localForm,
    localForm.replace('</form>', '<input type="hidden" name="approved" value="YES"></form>'),
    localForm.replace('14:30:00', '16:30:00'),
    localForm.replace('<select ', '<select onchange="updateSlots()" '),
  ]) {
    const { posts, apply } = mockStudentSession({ html: demoIdentity + form });
    assert.equal((await apply(localRequest)).code, 'OUTPASS_SUBMIT_UNVERIFIED');
    assert.equal(posts.length, 0);
  }
});

test('invalid half-hour requests and unsupported categories cannot cause writes', async () => {
  const { posts, apply } = mockStudentSession();
  for (const body of [
    { ...localRequest, outTime: '14:01' }, { ...localRequest, inTime: '14:00' },
    { ...localRequest, outTime: '23:30', inTime: '00:00' },
    { ...homeRequest, inTime: '00:15' }, { ...homeRequest, returnDateIso: demoDate },
    { ...localRequest, category: 'approve' },
    { ...localRequest, appliedDateIso: '2027-04-09', outTime: '10:00' },
  ]) assert.equal((await apply(body)).status, 400);
  assert.equal(posts.length, 0);
});

test('a conflicting trip on page two blocks a home request through its return date', async () => {
  const { posts, apply } = mockStudentSession({
    history: path => buildOutpassHtmlPage({
      page: path.includes('page=2') ? 2 : 1, totalItems: 21,
    }).replaceAll('2026-11-21', '2027-04-11'),
  });
  const result = await apply(homeRequest);
  assert.equal(result.code, 'OUTPASS_DAILY_LIMIT', JSON.stringify(result));
  assert.equal(posts.length, 0);
});

test('uncertain and unrelated confirmations never become successful submissions', async () => {
  for (const post of [
    () => new Response(demoIdentity + '<p>Outpass submitted</p>'),
    () => new Response(demoIdentity + '<div class="alert-success">Outpass not submitted</div>'),
    () => new Response(null, { status: 302, headers: { location: 'my_outpass_list' } }),
  ]) {
    const { posts, apply } = mockStudentSession({
      history: (_, sent) => buildOutpassHtmlPage({totalItems: sent ? 1 : 0}), post,
    });
    const result = await apply(localRequest);
    assert.equal(result.uncertain, true);
    assert.equal((await apply(localRequest)).code, 'OUTPASS_UNCERTAIN_SUBMISSION');
    assert.equal((await apply({ ...homeRequest, submissionKey: 'op_different_key' })).code,
      'OUTPASS_UNCERTAIN_SUBMISSION');
    assert.equal(posts.length, 1);
  }
});

test('only an explicit ERP approval can activate a pass', () => {
  for (const label of ['Not approved', 'Awaiting approval', 'Not yet approved', 'To be approved by warden']) {
    assert.notEqual(normalizeOutpassApprovalStatus(label).status, 'approved');
  }
  assert.equal(normalizeOutpassApprovalStatus('Approved').status, 'approved');
});

test('live flag governs direct routes, notifications and workspace entry together', () => {
  for (const page of ['', 'apply-hours/', 'apply-days/', 'details/', 'history/']) {
    const src = readFileSync(new URL('../app/outpass/' + page + 'page.tsx', import.meta.url), 'utf8');
    assert.match(src, /await isFeatureFlagEnabled\('hostel_outpass'\)/);
  }
  const ws = readFileSync(new URL('../screens/AttendanceWorkspace.tsx', import.meta.url), 'utf8');
  assert.match(ws, /outpassEnabled && visitedViews\.has\('outpass'\)/);
  const nav = readFileSync(new URL('../lib/client/mobile_navigation.ts', import.meta.url), 'utf8');
  assert.match(nav, /ALL_MAIN_WORKSPACE_TABS\.map/);
  const auth = readFileSync(new URL('../lib/client/outpass_api.ts', import.meta.url), 'utf8');
  assert.equal(auth.match(/await requireOutpass\(\)/g)?.length, 3);
});

test('admin switch can enable and revoke the default-off module without a rebuild', async () => {
  const { InMemoryMongoRepository, setMongoRepoForTest } = await import('../lib/server/mongodb_backend.mjs');
  const { isFeatureFlagEnabled, resetCloudV8CachesForTest, updateFeatureFlag } =
    await import('../lib/server/cloud_v8.mjs');
  const key = 'hostel_outpass';
  resetCloudV8CachesForTest();
  setMongoRepoForTest(new InMemoryMongoRepository(true));
  try {
    assert.equal(await isFeatureFlagEnabled(key), false);
    for (const enabled of [true, false]) {
      await updateFeatureFlag({ key, enabled, adminId: 'outpass-test' });
      assert.equal(await isFeatureFlagEnabled(key), enabled);
    }
  } finally {
    setMongoRepoForTest(null);
    resetCloudV8CachesForTest();
  }
});

test('Overview status card, recent 5 requests, and auto-pagination UI invariants hold', () => {
  const nowMs = Date.UTC(2026, 11, 20, 7, 30); // 13:00 IST on 2026-12-20
  const activeReq = {
    requestId: 'OP-ACT',
    outingDate: '2026-12-20',
    outingDateIso: '2026-12-20',
    outTime: '12:00',
    inTime: '16:00',
    outingCategory: 'hourly',
    approvalStatus: 'approved',
    approvalLabel: 'Approved',
    reason: 'Bank visit',
    outTimestampMs: Date.UTC(2026, 11, 20, 6, 30),
    inTimestampMs: Date.UTC(2026, 11, 20, 10, 30),
  };
  const upcomingReq = {
    ...activeReq,
    requestId: 'OP-UP',
    outTime: '17:00',
    inTime: '20:00',
    outTimestampMs: Date.UTC(2026, 11, 20, 11, 30),
    inTimestampMs: Date.UTC(2026, 11, 20, 14, 30),
  };
  const pendingReq = {
    ...activeReq,
    requestId: 'OP-PEND',
    approvalStatus: 'pending',
    approvalLabel: 'Pending',
  };

  assert.equal(
    evaluateOutpassOverviewStatus({ requests: [activeReq, upcomingReq], nowMs }).kind,
    'active',
  );
  assert.equal(
    evaluateOutpassOverviewStatus({ requests: [upcomingReq], nowMs }).kind,
    'upcoming',
  );
  assert.equal(
    evaluateOutpassOverviewStatus({ requests: [pendingReq], nowMs }).kind,
    'pending',
  );
  assert.equal(
    evaluateOutpassOverviewStatus({
      requests: [],
      eligibility: { status: 'eligible' },
      nowMs,
    }).eligibilityBadge?.label,
    'Local outing eligible today',
  );
  assert.equal(
    evaluateOutpassOverviewStatus({ requests: [], historyAvailable: false, nowMs }).kind,
    'unavailable',
  );

  const many = Array.from({ length: 7 }, (_, i) => ({
    ...activeReq,
    requestId: `OP-${i}`,
    outTimestampMs: nowMs + i * 60_000,
  }));
  const recent = getRecentOutpassRequests(many, 5);
  assert.equal(recent.length, 5);
  assert.equal(recent[0].requestId, 'OP-6');
  assert.equal(recent[4].requestId, 'OP-2');

  const screenSrc = readFileSync(new URL('../screens/OutpassScreen.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(screenSrc, /No active approved outpass is valid at this exact time/);
  assert.doesNotMatch(screenSrc, /Showing summary counters for/);
  assert.doesNotMatch(screenSrc, /Outpass Actions/);
  assert.doesNotMatch(screenSrc, /Finish the application on KL ERP/);
  assert.doesNotMatch(screenSrc, /Continue to KL ERP/);
  assert.match(screenSrc, /fetchAllOutpassHistoryPages/);
  assert.match(screenSrc, /Recent Outpass History/);
  assert.match(screenSrc, /View All/);
});

test('Live KL ERP HostelStudentOutpassRequestsInfo forms bind Local & Home payloads cleanly', () => {
  const localHtml = `
    <html><body>
      <div class="mainlayout_user"><span class="text-elipse">${STUDENT_ID}</span></div>
      <form id="w0" action="/index.php?r=hostel%2Fhostel-student-outpass-requests-info%2Fapply_outpass" method="post">
        <input type="hidden" name="_csrf" value="secret-csrf-local" />
        <input type="hidden" name="HostelStudentOutpassRequestsInfo[hostotpiid_profileid]" value="98765" />
        <input type="text" name="HostelStudentOutpassRequestsInfo[hostotpiid_date]" />
        <select id="cat-id" name="HostelStudentOutpassRequestsInfo[hostotpiid_out_time]">
          <option value="10:00:00">10:00:00</option>
          <option value="10:30:00">10:30:00</option>
        </select>
        <select id="subcat-id1" name="HostelStudentOutpassRequestsInfo[hostotpiid_in_time]" disabled></select>
        <textarea name="HostelStudentOutpassRequestsInfo[hostotpiid_otpass_reason]"></textarea>
        <input type="hidden" name="HostelStudentOutpassRequestsInfo[hostotpiid_brekfast_required]" value="" />
        <input type="radio" name="HostelStudentOutpassRequestsInfo[hostotpiid_brekfast_required]" value="YES" />
        <input type="radio" name="HostelStudentOutpassRequestsInfo[hostotpiid_brekfast_required]" value="NO" />
        <input type="hidden" name="HostelStudentOutpassRequestsInfo[hostotpiid_lunch_required]" value="" />
        <input type="radio" name="HostelStudentOutpassRequestsInfo[hostotpiid_lunch_required]" value="YES" />
        <input type="radio" name="HostelStudentOutpassRequestsInfo[hostotpiid_lunch_required]" value="NO" />
        <input type="hidden" name="HostelStudentOutpassRequestsInfo[hostotpiid_snack_required]" value="" />
        <input type="radio" name="HostelStudentOutpassRequestsInfo[hostotpiid_snack_required]" value="YES" />
        <input type="radio" name="HostelStudentOutpassRequestsInfo[hostotpiid_snack_required]" value="NO" />
        <input type="hidden" name="HostelStudentOutpassRequestsInfo[hostotpiid_dinner_required]" value="" />
        <input type="radio" name="HostelStudentOutpassRequestsInfo[hostotpiid_dinner_required]" value="YES" />
        <input type="radio" name="HostelStudentOutpassRequestsInfo[hostotpiid_dinner_required]" value="NO" />
      </form>
    </body></html>`;

  const localCaps = readOutpassOptions(localHtml, STUDENT_ID);
  assert.equal(localCaps.directSubmissionVerified, true);
  assert.equal(JSON.stringify(localCaps).includes('secret-csrf-local'), false);
  assert.equal(JSON.stringify(localCaps).includes('98765'), false);

  const localBody = bindStudentRequest(localHtml, STUDENT_ID, {
    category: 'hourly',
    appliedDateIso: '2026-12-23',
    outTime: '10:00',
    inTime: '13:30',
    reason: 'Bank work',
    meals: { breakfast: 'not_required', lunch: 'required', snack: 'not_required', dinner: 'required' },
  });
  assert.ok(localBody instanceof URLSearchParams);
  assert.equal(localBody.get('_csrf'), 'secret-csrf-local');
  assert.equal(localBody.get('HostelStudentOutpassRequestsInfo[hostotpiid_profileid]'), '98765');
  assert.equal(localBody.get('HostelStudentOutpassRequestsInfo[hostotpiid_date]'), '2026-12-23');
  assert.equal(localBody.get('HostelStudentOutpassRequestsInfo[hostotpiid_out_time]'), '10:00:00');
  assert.equal(localBody.get('HostelStudentOutpassRequestsInfo[hostotpiid_in_time]'), '13:30:00');
  assert.equal(localBody.get('HostelStudentOutpassRequestsInfo[hostotpiid_brekfast_required]'), 'NO');
  assert.equal(localBody.get('HostelStudentOutpassRequestsInfo[hostotpiid_lunch_required]'), 'YES');
  assert.equal(localBody.get('HostelStudentOutpassRequestsInfo[hostotpiid_snack_required]'), 'NO');
  assert.equal(localBody.get('HostelStudentOutpassRequestsInfo[hostotpiid_dinner_required]'), 'YES');

  const homeHtml = `
    <html><body>
      <div class="mainlayout_user"><span class="text-elipse">${STUDENT_ID}</span></div>
      <form id="hostel-student-outpass-requests-info-form" action="/index.php?r=hostel%2Fhostel-student-outpass-requests-info%2Fapply_outpass2" method="post">
        <input type="hidden" name="_csrf" value="secret-csrf-home" />
        <input type="hidden" name="HostelStudentOutpassRequestsInfo[hostotpiid_profileid]" value="98765" />
        <input type="text" name="HostelStudentOutpassRequestsInfo[hostotpiid_out_time]" />
        <input type="text" name="HostelStudentOutpassRequestsInfo[hostotpiid_in_time]" />
        <textarea name="HostelStudentOutpassRequestsInfo[hostotpiid_otpass_reason]"></textarea>
      </form>
    </body></html>`;

  const homeCaps = readOutpassOptions(homeHtml, STUDENT_ID);
  assert.equal(homeCaps.directMultiDaySubmissionVerified, true);

  const homeBody = bindStudentRequest(homeHtml, STUDENT_ID, {
    category: 'multiday',
    appliedDateIso: '2026-12-24',
    returnDateIso: '2026-12-26',
    outTime: '09:00',
    inTime: '18:30',
    reason: 'Family function at hometown',
  });
  assert.ok(homeBody instanceof URLSearchParams);
  assert.equal(homeBody.get('_csrf'), 'secret-csrf-home');
  assert.equal(homeBody.get('HostelStudentOutpassRequestsInfo[hostotpiid_out_time]'), '2026-12-24 09:00:00');
  assert.equal(homeBody.get('HostelStudentOutpassRequestsInfo[hostotpiid_in_time]'), '2026-12-26 18:30:00');
  assert.equal(homeBody.get('HostelStudentOutpassRequestsInfo[hostotpiid_otpass_reason]'), 'Family function at hometown');
});

function submittedHistory(request = localRequest, totalItems = 1) {
  const isHome = request.category === 'multiday';
  const out = isHome ? request.appliedDateIso + ' ' + request.outTime : request.outTime;
  const back = isHome ? request.returnDateIso + ' ' + request.inTime : request.inTime;
  return buildOutpassHtmlPage({
    totalItems,
    rowsOverride: i => '<tr><td>OP-' + i + '</td><td>' + STUDENT_ID + '</td><td>' +
      request.appliedDateIso + '</td><td>' + out + '</td><td>' + back + '</td><td>' +
      request.reason + '</td><td>Hostel</td><td>-</td><td>-</td><td>Pending</td>' +
      '<td>-</td><td>-</td><td>-</td><td>View</td></tr>',
  });
}

test('redirects require a fresh authenticated history row and never replay the POST', async () => {
  for (const [status, headers, request] of [
    [302, { 'X-Redirect': OUTPASS_LIST_PATH }, localRequest],
    [303, { Location: OUTPASS_LIST_PATH }, localRequest],
    [302, { 'X-Pjax-Url': OUTPASS_LIST_PATH }, homeRequest],
    [302, {}, localRequest],
    [200, { 'X-Redirect': OUTPASS_HOURLY_FORM_PATH }, localRequest],
    [307, { Location: 'https://example.invalid/view' }, homeRequest],
    [308, { Location: '/unrecognized?return=login' }, localRequest],
  ]) {
    const reads = [];
    const { apply, posts } = mockStudentSession({
      post: () => new Response(null, { status, headers }),
      history: (path, sent) => {
        if (!sent) return buildOutpassHtmlPage({ totalItems: 0 });
        reads.push(path);
        return submittedHistory(request);
      },
    });
    const result = await apply(request);
    assert.equal(result.ok, true, JSON.stringify({ status, headers, result }));
    assert.equal(result.result.requestId, 'OP-1');
    assert.equal(result.result.approvalStatus, 'pending');
    assert.equal(result.result.upstreamVerified, true);
    assert.deepEqual(reads, [OUTPASS_LIST_PATH]);
    assert.equal((await apply(request)).code, 'OUTPASS_DUPLICATE_SUBMISSION');
    assert.equal(posts.length, 1);
  }
});

test('delayed confirmation uses one extra GET and retains the actual ERP status', async () => {
  let reads = 0;
  const { apply, posts } = mockStudentSession({
    post: () => new Response(null, { status: 302, headers: { 'X-Redirect': OUTPASS_LIST_PATH } }),
    history: (_, sent) => sent && ++reads === 2
      ? submittedHistory().replace('Pending', 'Rejected')
      : buildOutpassHtmlPage({ totalItems: 0 }),
  });
  const result = await apply(localRequest);
  assert.equal(result.ok, true);
  assert.equal(result.result.approvalStatus, 'rejected');
  assert.equal(reads, 2);
  assert.equal(posts.length, 1);
});

test('redirects to sign-in expire the session without following the URL or resending', async () => {
  for (const header of ['Location', 'X-Redirect', 'X-Pjax-Url']) {
    let reads = 0;
    const { apply, posts } = mockStudentSession({
      post: () => new Response(null, { status: 302, headers: { [header]: '/index.php?r=site%2Flogin' } }),
      history: (_, sent) => {
        if (sent) reads++;
        return buildOutpassHtmlPage({ totalItems: 0 });
      },
    });
    const result = await apply(localRequest);
    assert.equal(result.status, 401);
    assert.equal(result.clearSession, true);
    assert.equal(result.uncertain, true);
    assert.equal(reads, 0);
    assert.equal((await apply(localRequest)).code, 'OUTPASS_UNCERTAIN_SUBMISSION');
    assert.equal(posts.length, 1);
  }
});

test('ambiguous, old, unowned, synthetic and unrelated rows cannot verify a redirect', async () => {
  const before = buildOutpassHtmlPage({ totalItems: 1 });
  for (const after of [
    submittedHistory(localRequest, 2),
    submittedHistory().replace('OP-1', 'OP-1001'),
    submittedHistory().replaceAll(STUDENT_ID, '1111122222'),
    submittedHistory().replaceAll(STUDENT_ID, ''),
    submittedHistory().replace('OP-1', '-'),
    submittedHistory().replace('Hostotpild', 'Reference'),
    submittedHistory().replace(localRequest.reason, 'Different reason'),
    submittedHistory().replace('14:30', '15:00'),
    '<p>History not available</p>',
  ]) {
    let reads = 0;
    const { apply, posts } = mockStudentSession({
      post: () => new Response(null, { status: 302, headers: { 'X-Redirect': OUTPASS_LIST_PATH } }),
      history: (_, sent) => {
        if (!sent) return before;
        reads++;
        return after;
      },
    });
    const result = await apply(localRequest);
    assert.equal(result.ok, false);
    assert.equal(result.uncertain, true);
    assert.ok(reads > 0 && reads <= 2);
    assert.equal((await apply({ ...localRequest, submissionKey: 'op_try_another_key' })).code,
      'OUTPASS_UNCERTAIN_SUBMISSION');
    assert.equal(posts.length, 1);
  }
});

test('missing confirmation never triggers more than two history checks or a second write', async () => {
  let reads = 0;
  const { apply, posts } = mockStudentSession({
    post: () => new Response(null, { status: 302 }),
    history: (_, sent) => {
      if (sent) reads++;
      return buildOutpassHtmlPage({ totalItems: 0 });
    },
  });
  const result = await apply(localRequest);
  assert.equal(result.code, 'OUTPASS_CONFIRMATION_MISSING');
  assert.equal(result.uncertain, true);
  assert.equal(reads, 2);
  assert.equal((await apply(localRequest)).code, 'OUTPASS_UNCERTAIN_SUBMISSION');
  assert.equal(posts.length, 1);
});
