import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  classifyOutpassSchedule,
  computeOutpassSummary,
  DAILY_OUTPASS_LIMIT_MESSAGE,
  evaluateDailyOutpassEligibility,
  filterAndSortOutpassRequests,
  findCurrentlyValidApprovedOutpass,
  formatOutpassDateTime24h,
  formatOutpassTime24h,
  generateThirtyMinuteSlots,
  getAvailableDepartureSlots,
  getAvailableReturnSlots,
  mergeOutpassPages,
  NO_VALID_RETURN_TIME_MESSAGE,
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
  OUTPASS_HOURLY_FORM_PATH,
  OUTPASS_LIST_PATH,
  OutpassUpstreamError,
  parseOutpassHistoryPageHtml,
  parseOutpassHourlyFormHtml,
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

test('Sidebar, navigation source, and privacy invariants include Hostel Outpass cleanly', () => {
  const navSrc = readFileSync(new URL('../lib/client/mobile_navigation.ts', import.meta.url), 'utf8');
  assert.match(navSrc, /HOSTEL SERVICES/);
  assert.match(navSrc, /Hostel Outpass/);
});
