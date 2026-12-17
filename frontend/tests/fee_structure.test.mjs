import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  computeFeeStructureSummary,
  formatMinorCurrency,
  groupFeeRecordsByTerm,
  parseFeeAmountMinor,
  parseFineToPayList,
} from '../lib/fee_structure_helpers_core.mjs';
import {
  classifyFeeUpstreamHttpStatus,
  discoverFeeStructurePathFromHtml,
  FeeStructureUpstreamError,
  fetchFeeStructureFromERP,
  parseFeeStructureHtml,
  validateDiscoveredFeeStructureUrl,
} from '../lib/server/erp_fee_structure.ts';
import { dashboardFetch, onSessionExpiry } from '../lib/client/sessionExpiry.ts';

const STUDENT_ID = '2400030001';

test('parses all five official ERP fee structure tables, integer minor units, and avoids double counting', () => {
  const fullHtml = `
    <html><body>
      <table>
        <thead>
          <tr>
            <th>University ID</th>
            <th>Semester Fee Due</th>
            <th>Hostel Fee Due</th>
            <th>Transport Fee Due</th>
            <th>Reregistration Fee Due</th>
            <th>Betterment Fee Due</th>
            <th>Certification Fee Due</th>
            <th>Detained Fee Due</th>
            <th>Fine Due</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>${STUDENT_ID}</td>
            <td>15,000.00</td>
            <td>0.00</td>
            <td>-</td>
            <td>0</td>
            <td>0</td>
            <td>2,500.00</td>
            <td>0</td>
            <td>500</td>
          </tr>
        </tbody>
      </table>

      <h3>Semester Fees</h3>
      <table>
        <thead>
          <tr>
            <th>Academic Year</th>
            <th>Year Of Study</th>
            <th>Semester</th>
            <th>Total Amount Without Concession</th>
            <th>Total Concession Amount</th>
            <th>To Pay</th>
            <th>Paid</th>
            <th>Due Payment</th>
            <th>Receipt Details</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>2026-2027</td><td>2</td><td>Odd Sem</td>
            <td>1,40,000.00</td><td>15,000.00</td><td>1,25,000.00</td><td>1,10,000.00</td><td>15,000.00</td><td>RCPT-101</td>
          </tr>
          <tr>
            <td>2025-2026</td><td>1</td><td>Even Sem</td>
            <td>1,25,000.00</td><td>0.00</td><td>1,25,000.00</td><td>1,25,000.00</td><td>0.00</td><td>RCPT-050</td>
          </tr>
        </tbody>
        <tfoot>
          <tr><td>Total</td><td></td><td></td><td>2,65,000.00</td><td>15,000.00</td><td>2,50,000.00</td><td>2,35,000.00</td><td>15,000.00</td><td></td></tr>
        </tfoot>
      </table>

      <h3>Hostel Fees</h3>
      <table>
        <thead>
          <tr>
            <th>Academic Year</th>
            <th>Year Of Study</th>
            <th>Semester</th>
            <th>Campus Name</th>
            <th>Room Type</th>
            <th>Room Rent</th>
            <th>Room Registration Fee</th>
            <th>Electricity Deposit</th>
            <th>Mess Fee</th>
            <th>To Pay</th>
            <th>Paid</th>
            <th>Fee Waiver</th>
            <th>Due Payment</th>
            <th>Receipt Details</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>2026-2027</td><td>2</td><td>Odd Sem</td>
            <td>Vaddeswaram</td><td>2-Sharing AC</td>
            <td>65,000.00</td><td>5,000.00</td><td>3,000.00</td><td>42,000.00</td>
            <td>1,10,000.00</td><td>1,10,000.00</td><td>5,000.00</td><td>0.00</td><td>HST-889</td>
          </tr>
        </tbody>
      </table>

      <h3>Transport Fees</h3>
      <table>
        <thead>
          <tr>
            <th>Academic Year</th>
            <th>Year Of Study</th>
            <th>Semester</th>
            <th>To Pay</th>
            <th>Paid</th>
            <th>Fee Waiver</th>
            <th>Due Payment</th>
            <th>Receipt Details</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>2025-2026</td><td>1</td><td>Odd Sem</td>
            <td>22,000.00</td><td>20,000.00</td><td>2,000.00</td><td>0.00</td><td>TRN-301</td>
          </tr>
        </tbody>
      </table>

      <h3>Fines</h3>
      <table>
        <thead>
          <tr>
            <th>Academic Year</th>
            <th>Year Of Study</th>
            <th>Semester</th>
            <th>To Pay List</th>
            <th>Paid</th>
            <th>Due Payment</th>
            <th>Receipt Details</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>2026-2027</td><td>2</td><td>Odd Sem</td>
            <td>Library Late: 300, Lab: 200</td><td>0.00</td><td>500.00</td><td>Pending</td>
          </tr>
        </tbody>
      </table>
    </body></html>
  `;

  const report = parseFeeStructureHtml(fullHtml, STUDENT_ID);
  assert.equal(report.overallDues.length, 8);
  assert.equal(report.overallDues.find((d) => d.key === 'semester')?.dueMinor, 1500000);
  assert.equal(report.overallDues.find((d) => d.key === 'hostel')?.dueMinor, 0);
  assert.equal(report.overallDues.find((d) => d.key === 'transport')?.dueMinor, null);
  assert.equal(report.overallDues.find((d) => d.key === 'certification')?.dueMinor, 250000);
  assert.equal(report.overallDues.find((d) => d.key === 'fine')?.dueMinor, 50000);

  assert.equal(report.semesterFees.length, 2);
  assert.equal(report.semesterFees[0].totalWithoutConcessionMinor, 14000000);
  assert.equal(report.semesterFees[0].totalConcessionMinor, 1500000);
  assert.equal(report.semesterFees[0].toPayMinor, 12500000);
  assert.equal(report.semesterFees[0].dueMinor, 1500000);

  assert.equal(report.hostelFees.length, 1);
  assert.equal(report.hostelFees[0].campusName, 'Vaddeswaram');
  assert.equal(report.hostelFees[0].roomRentMinor, 6500000);
  assert.equal(report.hostelFees[0].electricityDepositMinor, 300000);
  assert.equal(report.hostelFees[0].messFeeMinor, 4200000);
  assert.equal(report.hostelFees[0].feeWaiverMinor, 500000);
  assert.equal(report.hostelFees[0].dueMinor, 0);

  assert.equal(report.transportFees.length, 1);
  assert.equal(report.transportFees[0].feeWaiverMinor, 200000);

  assert.equal(report.fines.length, 1);
  assert.equal(report.fines[0].toPayMinor, 50000);
  assert.equal(report.fines[0].dueMinor, 50000);

  // Overall unfiltered summary:
  // Payable = 125k + 125k + 110k + 22k + 500 = 3,82,500.00 (no footer double-count!)
  // Paid = 110k + 125k + 110k + 20k + 0 = 3,65,000.00
  // Concession/Waiver = 15k + 5k + 2k = 22,000.00
  // Outstanding = Overall Dues sum (15k + 0 + 0 + 0 + 2500 + 0 + 500 = 18,000.00, no detail double-count!)
  assert.equal(report.summary.totalPayableMinor, 38250000);
  assert.equal(report.summary.totalPaidMinor, 36500000);
  assert.equal(report.summary.totalConcessionMinor, 2200000);
  assert.equal(report.summary.totalOutstandingMinor, 1800000);
  assert.equal(report.summary.outstandingSource, 'overall-dues');
  assert.equal(formatMinorCurrency(report.semesterFees[0].toPayMinor, 'INR'), '₹1,25,000.00');

  // Filtering by historical semester uses detail-tables due cleanly (0.00 for 2025-2026 Even Sem)
  const filteredSummary = computeFeeStructureSummary(report, {
    academicYear: '2025-2026',
    semester: 'Even Sem',
  });
  assert.equal(filteredSummary.totalPayableMinor, 12500000);
  assert.equal(filteredSummary.totalPaidMinor, 12500000);
  assert.equal(filteredSummary.totalOutstandingMinor, 0);
  assert.equal(filteredSummary.outstandingSource, 'detail-tables');

  const grouped = groupFeeRecordsByTerm(report);
  assert.equal(grouped[0].academicYear, '2026-2027');
  assert.equal(grouped[0].dueMinor, 1550000);
});

test('handles zero dues, missing categories, cross-student isolation, and discovered menu links safely', () => {
  assert.equal(parseFeeAmountMinor('0'), 0);
  assert.equal(parseFeeAmountMinor('0.00'), 0);
  assert.equal(parseFeeAmountMinor('-'), null);
  assert.equal(parseFeeAmountMinor(''), null);
  assert.deepEqual(parseFineToPayList('No fines'), { toPayList: 'No fines', toPayMinor: null });

  const zeroHostelMissingHtml = `
    <html><body>
      <table>
        <thead><tr><th>University ID</th><th>Semester Fee Due</th><th>Fine Due</th></tr></thead>
        <tbody><tr><td>${STUDENT_ID}</td><td>0.00</td><td>0.00</td></tr></tbody>
      </table>
      <h3>Semester Fees</h3>
      <table>
        <thead><tr><th>Academic Year</th><th>Semester</th><th>To Pay</th><th>Paid</th><th>Due Payment</th></tr></thead>
        <tbody><tr><td>2026-2027</td><td>Odd Sem</td><td>1,00,000.00</td><td>1,00,000.00</td><td>0.00</td></tr></tbody>
      </table>
    </body></html>
  `;
  const zeroReport = parseFeeStructureHtml(zeroHostelMissingHtml, STUDENT_ID);
  assert.equal(zeroReport.hostelFees.length, 0);
  assert.equal(zeroReport.transportFees.length, 0);
  assert.equal(zeroReport.fines.length, 0);
  assert.equal(zeroReport.summary.totalOutstandingMinor, 0);

  // Reject wrong student ID inside table
  assert.throws(
    () => parseFeeStructureHtml(zeroHostelMissingHtml, '2400099999'),
    /another student account/i,
  );

  // Link discovery checks first-party feepayments URL and blocks external/other-student parameters
  const menuHtml = `
    <html><body>
      <nav>
        <a href="/index.php?r=feepayments%2Fstudentfeestructure%2Fview&amp;ref=studenttoken">My SEM Fee Structure</a>
      </nav>
    </body></html>
  `;
  assert.equal(
    discoverFeeStructurePathFromHtml(menuHtml, STUDENT_ID),
    '/index.php?r=feepayments%2Fstudentfeestructure%2Fview&ref=studenttoken',
  );
  assert.equal(
    validateDiscoveredFeeStructureUrl('https://evil.example/index.php?r=feepayments/x', STUDENT_ID),
    null,
  );
  assert.equal(
    validateDiscoveredFeeStructureUrl('/index.php?r=feepayments/view&student_id=2400099999', STUDENT_ID),
    null,
  );

  // Verify privacy, server slim parser, lazy load, and zero storage
  const routeSrc = readFileSync(new URL('../app/api/erp/fee-structure/route.ts', import.meta.url), 'utf8');
  const serverSrc = readFileSync(new URL('../lib/server/erp_fee_structure.ts', import.meta.url), 'utf8');
  const clientApiSrc = readFileSync(new URL('../lib/client/payments_api.ts', import.meta.url), 'utf8');
  const screenSrc = readFileSync(new URL('../screens/FeePaymentsScreen.tsx', import.meta.url), 'utf8');
  const viewSrc = readFileSync(new URL('../components/payments/FeeStructureView.tsx', import.meta.url), 'utf8');

  assert.match(serverSrc, /from 'cheerio\/slim'/);
  assert.match(routeSrc, /PAYMENT_RESPONSE_HEADERS/);
  assert.match(routeSrc, /FORBIDDEN_PARAMS/);
  assert.doesNotMatch(clientApiSrc, /localStorage|sessionStorage|indexedDB/);
  assert.doesNotMatch(screenSrc, /localStorage|sessionStorage|indexedDB/);
  assert.doesNotMatch(viewSrc, /localStorage|sessionStorage|indexedDB/);
  assert.match(screenSrc, /activeTab !== 'structure'/);
});

test('non-login redirects and 403/429/5xx preserve session while genuine 401/login triggers UPSTREAM_LOGIN', async () => {
  const menuHtmlWithFeeLink = `
    <html><body>
      <nav><a href="/index.php?r=feepayments%2Fstudentfeestructure%2Fview">My SEM Fee Structure</a></nav>
    </body></html>
  `;
  const validFeeReportHtml = `
    <html><body>
      <table>
        <thead><tr><th>University ID</th><th>Semester Fee Due</th></tr></thead>
        <tbody><tr><td>${STUDENT_ID}</td><td>0.00</td></tr></tbody>
      </table>
      <h3>Semester Fees</h3>
      <table>
        <thead><tr><th>Academic Year</th><th>Semester</th><th>To Pay</th><th>Paid</th><th>Due Payment</th></tr></thead>
        <tbody><tr><td>2026-2027</td><td>Odd Sem</td><td>50,000.00</td><td>50,000.00</td><td>0.00</td></tr></tbody>
      </table>
    </body></html>
  `;

  // 1. Seed redirect `/index.php` -> `/index.php?r=site%2Findex` is followed without 401/logout
  let requestedPaths = [];
  const reportFromRedirectedSeed = await fetchFeeStructureFromERP({
    authenticatedStudentId: STUDENT_ID,
    isAllowedContentType: (ct) => ct === 'text/html',
    fetchPage: async (path) => {
      requestedPaths.push(path);
      if (path === '/index.php?r=site%2Findex') {
        return { status: 302, contentType: 'text/html', location: '/index.php' };
      }
      if (path === '/index.php') {
        return { status: 200, contentType: 'text/html', html: menuHtmlWithFeeLink };
      }
      if (path === '/index.php?r=feepayments%2Fstudentfeestructure%2Fview') {
        return { status: 200, contentType: 'text/html', html: validFeeReportHtml };
      }
      return { status: 404, contentType: 'text/html' };
    },
  });
  assert.equal(reportFromRedirectedSeed.semesterFees.length, 1);
  assert.ok(requestedPaths.includes('/index.php?r=feepayments%2Fstudentfeestructure%2Fview'));

  // 2. Non-login 302 on report page must NOT produce 401 UPSTREAM_LOGIN
  await assert.rejects(
    () =>
      fetchFeeStructureFromERP({
        authenticatedStudentId: STUDENT_ID,
        isAllowedContentType: (ct) => ct === 'text/html',
        fetchPage: async (path) => {
          if (path === '/index.php?r=site%2Findex') {
            return { status: 200, contentType: 'text/html', html: menuHtmlWithFeeLink };
          }
          return { status: 302, contentType: 'text/html', location: '/index.php?r=site%2Findex' };
        },
      }),
    (err) =>
      err instanceof FeeStructureUpstreamError &&
      err.status === 502 &&
      err.code === 'FEE_STRUCTURE_INTEGRATION_UNVERIFIED',
  );

  // 3. Genuine 302 -> site/login MUST produce 401 UPSTREAM_LOGIN
  await assert.rejects(
    () =>
      fetchFeeStructureFromERP({
        authenticatedStudentId: STUDENT_ID,
        isAllowedContentType: (ct) => ct === 'text/html',
        fetchPage: async () => ({
          status: 302,
          contentType: 'text/html',
          location: 'https://newerp.kluniversity.in/index.php?r=site%2Flogin',
        }),
      }),
    (err) =>
      err instanceof FeeStructureUpstreamError &&
      err.status === 401 &&
      err.code === 'UPSTREAM_LOGIN',
  );

  // 4. HTTP 403, 429, 500, 503 never return 401
  const err403 = classifyFeeUpstreamHttpStatus({ status: 403, location: null });
  assert.equal(err403.status, 403);
  assert.equal(err403.code, 'FEE_FORBIDDEN');

  const err429 = classifyFeeUpstreamHttpStatus({ status: 429, location: null });
  assert.equal(err429.status, 429);
  assert.equal(err429.code, 'FEE_RATE_LIMITED');

  const err503 = classifyFeeUpstreamHttpStatus({ status: 503, location: null });
  assert.equal(err503.status, 503);
  assert.equal(err503.code, 'FEE_UPSTREAM_5XX');

  // 5. Route source does not call clearERPState unconditionally on 3xx
  const routeSrc = readFileSync(new URL('../app/api/erp/fee-structure/route.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(routeSrc, /menuRes\.status\s*>=\s*300/);
  assert.doesNotMatch(routeSrc, /reportRes\.status\s*>=\s*300/);
});

test('dashboardFetch with confirmSessionOn401 only expires session when /api/erp/session confirms active:false', async () => {
  const originalFetch = globalThis.fetch;
  let expiredCalls = 0;
  const unsub = onSessionExpiry(() => {
    expiredCalls += 1;
  });

  try {
    // Case A: Fee Structure returns 401, but /api/erp/session says active: true -> NO logout
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url === '/api/erp/fee-structure') {
        return new Response(JSON.stringify({ error: 'Spurious 401' }), { status: 401 });
      }
      if (url === '/api/erp/session') {
        return new Response(JSON.stringify({ active: true, studentId: STUDENT_ID }), { status: 200 });
      }
      throw new Error('Unexpected URL ' + url);
    };
    const resA = await dashboardFetch('/api/erp/fee-structure', {}, { confirmSessionOn401: true });
    assert.equal(resA.status, 401);
    assert.equal(expiredCalls, 0);

    // Case B: Fee Structure returns 401 and /api/erp/session fails with network error -> NO logout
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url === '/api/erp/fee-structure') {
        return new Response(JSON.stringify({ error: '401' }), { status: 401 });
      }
      throw new TypeError('Failed to fetch');
    };
    const resB = await dashboardFetch('/api/erp/fee-structure', {}, { confirmSessionOn401: true });
    assert.equal(resB.status, 401);
    assert.equal(expiredCalls, 0);

    // Case C: Genuine expiry (/api/erp/session returns active: false) -> triggers logout once
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url === '/api/erp/fee-structure') {
        return new Response(JSON.stringify({ error: 'Expired', code: 'UPSTREAM_LOGIN' }), { status: 401 });
      }
      return new Response(JSON.stringify({ active: false }), { status: 200 });
    };
    const resC = await dashboardFetch('/api/erp/fee-structure', {}, { confirmSessionOn401: true });
    assert.equal(resC.status, 401);
    assert.equal(expiredCalls, 1);
  } finally {
    unsub();
    globalThis.fetch = originalFetch;
  }
});
