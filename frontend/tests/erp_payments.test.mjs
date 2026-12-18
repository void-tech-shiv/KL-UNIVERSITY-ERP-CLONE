import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  computePaymentStats,
  deduplicatePaymentTransactions,
  DEFAULT_MAX_PAYMENT_PAGES,
  filterAndSortPayments,
  formatMinorCurrency,
  maskSensitiveIdentifier,
  normalizePaymentStatus,
  parseMoneyMinorUnits,
  parseOrderDate,
  resolveMaxPaymentPages,
} from '../lib/payments_helpers_core.mjs';
import {
  fetchAllPaymentPages,
  openPaymentActionToken,
  parsePaymentDetailsHtml,
  parsePaymentLiveStatusResponse,
  parsePaymentsPageHtml,
  PAYMENTS_PATH,
  PaymentsUpstreamError,
  sealPaymentActionToken,
  validatePaymentReceiptPayload,
} from '../lib/server/erp_payments.ts';

const STUDENT_ID = '2400030001';
const TEST_SECRET_HEX = 'a'.repeat(64);

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildPaymentsHtmlPage({
  page = 1,
  perPage = 20,
  totalItems = 20,
  rows,
  includeEmptyState = false,
  reorderedHeaders = false,
}) {
  const defaultColumns = [
    '#',
    'Order Number',
    'Academic Year',
    'Semester',
    'Pay-Study Year',
    'Head',
    'Sub Head',
    'Gateway Name',
    'Currency',
    'Amount',
    'Order date',
    'Pay Status',
    'Gateway Ref No',
    'Actions',
  ];
  const altColumns = [
    'Order date',
    'Pay Status',
    'Amount',
    'Currency',
    'Order Number',
    'Head',
    'Sub Head',
    'Academic Year',
    'Semester',
    'Pay-Study Year',
    'Gateway Name',
    'Gateway Ref No',
    'Actions',
  ];
  const cols = reorderedHeaders ? altColumns : defaultColumns;

  let bodyHtml = '';
  let first = 0;
  let last = 0;

  if (includeEmptyState) {
    bodyHtml = `<tr><td colspan="${cols.length}"><div class="empty">No results found.</div></td></tr>`;
  } else {
    const startIdx = (page - 1) * perPage;
    const endIdx = Math.min(totalItems, startIdx + perPage);
    first = startIdx + 1;
    last = endIdx;
    const activeRows =
      rows ||
      Array.from({ length: Math.max(0, endIdx - startIdx) }, (_, offset) => {
        const idx = startIdx + offset + 1;
        return {
          serial: String(idx),
          orderNumber: `ORD2025${String(idx).padStart(4, '0')}`,
          academicYear: idx <= 15 ? '2025-2026' : '2024-2025',
          semester: idx % 2 === 0 ? 'Even Sem' : 'Odd Sem',
          studyYear: idx <= 15 ? '2nd' : '1st',
          head: idx % 2 === 0 ? 'Tuition Fee' : 'Hostel Fee',
          subHead: idx % 2 === 0 ? 'Regular Semester Fee' : 'Mess & Lodging',
          gatewayName: idx % 2 === 0 ? 'HDFC PayU' : 'ICICI Eazypay',
          currency: 'INR',
          amount: idx === 1 ? '1,25,000.00' : '500.50',
          orderDate: `2025-${String(((idx - 1) % 12) + 1).padStart(2, '0')}-15`,
          status: idx % 5 === 0 ? 'abort' : 'success',
          refNo: `GWREF${String(idx).padStart(6, '0')}`,
          actionsHtml:
            idx % 5 === 0
              ? `<a href="/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Fview&id=${idx}">Details</a> <a href="/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Flive_status&id=${idx}">Live Status of Order</a>`
              : `<a href="/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Fview&id=${idx}">Details</a> <a href="/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Flive_status&id=${idx}">Live Status of Order</a> <a href="/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Ffee_receipt&id=${idx}">Fee receipt</a>`,
        };
      });

    bodyHtml = activeRows
      .map((r) => {
        const map = {
          '#': escapeHtml(r.serial),
          'Order Number': escapeHtml(r.orderNumber),
          'Academic Year': escapeHtml(r.academicYear),
          Semester: escapeHtml(r.semester),
          'Pay-Study Year': escapeHtml(r.studyYear),
          Head: escapeHtml(r.head),
          'Sub Head': escapeHtml(r.subHead),
          'Gateway Name': escapeHtml(r.gatewayName),
          Currency: escapeHtml(r.currency),
          Amount: escapeHtml(r.amount),
          'Order date': escapeHtml(r.orderDate),
          'Pay Status': escapeHtml(r.status),
          'Gateway Ref No': escapeHtml(r.refNo),
          Actions: r.actionsHtml ?? '',
        };
        return `<tr>${cols.map((c) => `<td>${map[c] ?? ''}</td>`).join('')}</tr>`;
      })
      .join('');
  }

  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / perPage);
  const pageLinks = [];
  for (let p = 1; p <= totalPages; p += 1) {
    pageLinks.push(
      `<li class="${p === page ? 'active' : ''}"><a href="/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Fmy_fee_orders&amp;page=${p}" data-page="${p - 1}">${p}</a></li>`,
    );
  }
  const paginationHtml =
    totalPages > 1
      ? `<ul class="pagination">${pageLinks.join('')}<li class="${
          page >= totalPages ? 'next disabled' : 'next'
        }"><a href="/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Fmy_fee_orders&amp;page=${Math.min(
          totalPages,
          page + 1,
        )}">Next</a></li></ul>`
      : '';

  return `
    <!doctype html>
    <html>
      <head><title>Fee Orders</title></head>
      <body>
        <div class="container">
          <h1>Fee Orders</h1>
          <div class="grid-view">
            ${
              includeEmptyState
                ? ''
                : `<div class="summary">Showing ${first}-${last} of ${totalItems} items.</div>`
            }
            <table class="table table-striped table-bordered">
              <thead>
                <tr>${cols.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr>
              </thead>
              <tbody>${bodyHtml}</tbody>
            </table>
            ${paginationHtml}
          </div>
        </div>
      </body>
    </html>
  `;
}

test('status normalization is case-insensitive and never converts unknown statuses to success', () => {
  assert.equal(normalizePaymentStatus('SUCCESS').category, 'success');
  assert.equal(normalizePaymentStatus('success').category, 'success');
  assert.equal(normalizePaymentStatus('Paid').category, 'success');
  assert.equal(normalizePaymentStatus('ABORT').category, 'abort');
  assert.equal(normalizePaymentStatus('aborted').category, 'abort');
  assert.equal(normalizePaymentStatus('Pending').category, 'pending');
  assert.equal(normalizePaymentStatus('Initiated').category, 'pending');
  assert.equal(normalizePaymentStatus('FAILED').category, 'failed');
  assert.equal(normalizePaymentStatus('Declined').category, 'failed');
  assert.equal(normalizePaymentStatus('Refunded').category, 'refunded');

  const weird = normalizePaymentStatus('GATEWAY_HOLD_3DS');
  assert.equal(weird.category, 'unknown');
  assert.equal(weird.label, 'GATEWAY_HOLD_3DS');
  assert.equal(weird.rawStatus, 'GATEWAY_HOLD_3DS');
});

test('monetary minor-unit parser, Indian currency formatting, and date parsing work without float drift', () => {
  // Classic IEEE 754 float trap: 0.1 + 0.2 !== 0.3 in floats, exact in minor units (10 + 20 = 30)
  assert.equal(parseMoneyMinorUnits('0.10'), 10);
  assert.equal(parseMoneyMinorUnits('0.20'), 20);
  assert.equal(parseMoneyMinorUnits('₹1,25,000.00'), 12500000);
  assert.equal(parseMoneyMinorUnits('12,34,567.89'), 123456789);
  assert.equal(parseMoneyMinorUnits('-500.00'), null);
  assert.equal(parseMoneyMinorUnits('N/A'), null);

  assert.equal(formatMinorCurrency(12500000, 'INR'), '₹1,25,000.00');
  assert.equal(formatMinorCurrency(123456789, 'INR'), '₹12,34,567.89');
  assert.equal(formatMinorCurrency(50000, 'INR'), '₹500.00');
  assert.equal(formatMinorCurrency(0, 'INR'), '₹0.00');
  assert.equal(formatMinorCurrency(25000, 'USD'), '$250.00');

  assert.deepEqual(parseOrderDate('20-10-2025 14:30:00').orderDateIso, '2025-10-20');
  assert.deepEqual(parseOrderDate('2025-07-14').orderDateIso, '2025-07-14');
  assert.equal(maskSensitiveIdentifier('ORD2025998877'), 'ORD••••8877');
});

test('parses verified table columns dynamically regardless of column order and extracts safe actions only', () => {
  const rows = [
    {
      serial: '1',
      orderNumber: 'ORD-SUC-01',
      academicYear: '2025-2026',
      semester: 'Even Sem',
      studyYear: '2nd',
      head: 'Tuition Fee',
      subHead: 'Sem II',
      gatewayName: 'HDFC PayU',
      currency: 'INR',
      amount: '1,25,000.00',
      orderDate: '12-01-2026',
      status: 'success',
      refNo: 'TXN99887766',
      actionsHtml:
        '<a href="/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Fview&amp;id=1">Details</a> ' +
        '<a href="javascript:void(0)">Live Status of Order</a> ' +
        '<a href="/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Ffee_receipt&amp;id=1">Fee receipt</a>',
    },
    {
      serial: '2',
      orderNumber: 'ORD-ABT-02',
      academicYear: '2025-2026',
      semester: 'Even Sem',
      studyYear: '2nd',
      head: 'Tuition Fee',
      subHead: 'Sem II',
      gatewayName: 'HDFC PayU',
      currency: 'INR',
      amount: '1,25,000.00',
      orderDate: '11-01-2026',
      status: 'abort',
      refNo: '-',
      actionsHtml: '<a href="https://evil.example/steal">Fee receipt</a>',
    },
  ];
  const html = buildPaymentsHtmlPage({
    page: 1,
    perPage: 20,
    totalItems: 2,
    rows,
    reorderedHeaders: true,
  });
  const parsed = parsePaymentsPageHtml(html, STUDENT_ID, 1);
  assert.equal(parsed.confirmedEmpty, false);
  assert.equal(parsed.records.length, 2);
  assert.equal(parsed.records[0].orderNumber, 'ORD-SUC-01');
  assert.equal(parsed.records[0].amountMinor, 12500000);
  assert.equal(parsed.records[0].statusCategory, 'success');
  assert.equal(
    parsed.rawActionPaths[0].detailsPath,
    '/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Fview&id=1',
  );
  // javascript: URLs are never converted into live action URLs
  assert.equal(parsed.rawActionPaths[0].statusPath, undefined);
  assert.equal(
    parsed.rawActionPaths[0].receiptPath,
    '/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Ffee_receipt&id=1',
  );
  // Off-origin URLs are stripped fail-closed
  assert.equal(parsed.rawActionPaths[1].receiptPath, undefined);
});

test('financial stats exclude abort, failed, pending, unknown, and separate currencies and refunds cleanly', () => {
  const sample = [
    {
      id: '1',
      serialNo: '1',
      orderNumber: 'ORD-1',
      academicYear: '2025-2026',
      semester: 'Even Sem',
      studyYear: '2nd',
      head: 'Tuition Fee',
      subHead: 'Even',
      gatewayName: 'HDFC',
      currency: 'INR',
      amountRaw: '75000.00',
      amountMinor: 7500000,
      orderDate: '2026-01-10',
      orderDateIso: '2026-01-10',
      orderTimestamp: Date.parse('2026-01-10T00:00:00Z'),
      rawStatus: 'success',
      statusCategory: 'success',
      statusLabel: 'Success',
      gatewayRefNo: 'REF1',
      actions: { hasDetailsLabel: false, hasStatusLabel: false, hasReceiptLabel: false },
    },
    {
      id: '2',
      serialNo: '2',
      orderNumber: 'ORD-2',
      academicYear: '2024-2025',
      semester: 'Odd Sem',
      studyYear: '1st',
      head: 'Tuition Fee',
      subHead: 'Odd',
      gatewayName: 'ICICI',
      currency: 'INR',
      amountRaw: '50000.00',
      amountMinor: 5000000,
      orderDate: '2024-08-10',
      orderDateIso: '2024-08-10',
      orderTimestamp: Date.parse('2024-08-10T00:00:00Z'),
      rawStatus: 'Success',
      statusCategory: 'success',
      statusLabel: 'Success',
      gatewayRefNo: 'REF2',
      actions: { hasDetailsLabel: false, hasStatusLabel: false, hasReceiptLabel: false },
    },
    {
      id: '3',
      serialNo: '3',
      orderNumber: 'ORD-3',
      academicYear: '2025-2026',
      semester: 'Even Sem',
      studyYear: '2nd',
      head: 'Tuition Fee',
      subHead: 'Attempt 1',
      gatewayName: 'HDFC',
      currency: 'INR',
      amountRaw: '75000.00',
      amountMinor: 7500000,
      orderDate: '2026-01-09',
      orderDateIso: '2026-01-09',
      orderTimestamp: Date.parse('2026-01-09T00:00:00Z'),
      rawStatus: 'abort',
      statusCategory: 'abort',
      statusLabel: 'Abort',
      gatewayRefNo: 'Not provided',
      actions: { hasDetailsLabel: false, hasStatusLabel: false, hasReceiptLabel: false },
    },
    {
      id: '4',
      serialNo: '4',
      orderNumber: 'ORD-4',
      academicYear: '2025-2026',
      semester: 'Even Sem',
      studyYear: '2nd',
      head: 'Exam Fee',
      subHead: 'Regular',
      gatewayName: 'HDFC',
      currency: 'INR',
      amountRaw: '2000.00',
      amountMinor: 200000,
      orderDate: '2026-02-01',
      orderDateIso: '2026-02-01',
      orderTimestamp: Date.parse('2026-02-01T00:00:00Z'),
      rawStatus: 'Pending',
      statusCategory: 'pending',
      statusLabel: 'Pending',
      gatewayRefNo: 'REF4',
      actions: { hasDetailsLabel: false, hasStatusLabel: false, hasReceiptLabel: false },
    },
    {
      id: '5',
      serialNo: '5',
      orderNumber: 'ORD-5',
      academicYear: '2025-2026',
      semester: 'Even Sem',
      studyYear: '2nd',
      head: 'Hostel',
      subHead: 'Deposit',
      gatewayName: 'ICICI',
      currency: 'INR',
      amountRaw: '15000.00',
      amountMinor: 1500000,
      orderDate: '2025-07-01',
      orderDateIso: '2025-07-01',
      orderTimestamp: Date.parse('2025-07-01T00:00:00Z'),
      rawStatus: 'failed',
      statusCategory: 'failed',
      statusLabel: 'Failed',
      gatewayRefNo: 'REF5',
      actions: { hasDetailsLabel: false, hasStatusLabel: false, hasReceiptLabel: false },
    },
    {
      id: '6',
      serialNo: '6',
      orderNumber: 'ORD-6',
      academicYear: '2025-2026',
      semester: 'Even Sem',
      studyYear: '2nd',
      head: 'Library',
      subHead: 'Deposit',
      gatewayName: 'ICICI',
      currency: 'INR',
      amountRaw: '5000.00',
      amountMinor: 500000,
      orderDate: '2025-07-02',
      orderDateIso: '2025-07-02',
      orderTimestamp: Date.parse('2025-07-02T00:00:00Z'),
      rawStatus: 'Refunded',
      statusCategory: 'refunded',
      statusLabel: 'Refunded',
      gatewayRefNo: 'REF6',
      actions: { hasDetailsLabel: false, hasStatusLabel: false, hasReceiptLabel: false },
    },
    {
      id: '7',
      serialNo: '7',
      orderNumber: 'ORD-7',
      academicYear: '2025-2026',
      semester: 'Even Sem',
      studyYear: '2nd',
      head: 'Misc',
      subHead: 'Hold',
      gatewayName: 'Paytm',
      currency: 'USD',
      amountRaw: '100.00',
      amountMinor: 10000,
      orderDate: '2026-02-05',
      orderDateIso: '2026-02-05',
      orderTimestamp: Date.parse('2026-02-05T00:00:00Z'),
      rawStatus: 'success',
      statusCategory: 'success',
      statusLabel: 'Success',
      gatewayRefNo: 'REF7',
      actions: { hasDetailsLabel: false, hasStatusLabel: false, hasReceiptLabel: false },
    },
    {
      id: '8',
      serialNo: '8',
      orderNumber: 'ORD-8',
      academicYear: '2025-2026',
      semester: 'Even Sem',
      studyYear: '2nd',
      head: 'Lab',
      subHead: 'CustomState',
      gatewayName: 'Paytm',
      currency: 'INR',
      amountRaw: '900.00',
      amountMinor: 90000,
      orderDate: '2026-02-06',
      orderDateIso: '2026-02-06',
      orderTimestamp: Date.parse('2026-02-06T00:00:00Z'),
      rawStatus: 'MANUAL_REVIEW',
      statusCategory: 'unknown',
      statusLabel: 'MANUAL_REVIEW',
      gatewayRefNo: 'REF8',
      actions: { hasDetailsLabel: false, hasStatusLabel: false, hasReceiptLabel: false },
    },
  ];

  const stats = computePaymentStats(sample, '2025-2026', true);
  assert.equal(stats.isComplete, true);
  assert.equal(stats.hasMultipleCurrencies, true);
  // Only INR successful transactions: 75000 + 50000 = 125000 (USD 100 NOT added!)
  assert.equal(stats.totalPaidMinor, 12500000);
  assert.equal(stats.currentAcademicYearPaidMinor, 7500000);
  assert.equal(stats.refundedMinor, 500000);
  assert.equal(stats.successfulCount, 3);
  assert.equal(stats.pendingCount, 1);
  assert.equal(stats.failedCount, 1);
  assert.equal(stats.abortedCount, 1);
  assert.equal(stats.failedOrAbortedCount, 2);
  assert.equal(stats.refundedCount, 1);
  assert.equal(stats.unknownCount, 1);
  assert.equal(stats.currencies.find((c) => c.currency === 'USD')?.totalPaidMinor, 10000);

  // Separate legitimate payment attempts with same head/amount/date (different orderNumber) stay distinct;
  // identical orderNumber duplicates are removed.
  const dedup = deduplicatePaymentTransactions([sample[0], sample[2], { ...sample[0], id: 'dup-1' }]);
  assert.equal(dedup.records.length, 2);
  assert.equal(dedup.duplicateOrdersRemoved, 1);

  // Client-side search, filters, date range, and sorting work on the aggregated dataset
  assert.equal(filterAndSortPayments(sample, { search: 'Hostel' }).length, 1);
  assert.equal(filterAndSortPayments(sample, { status: 'abort' })[0].orderNumber, 'ORD-3');
  assert.equal(
    filterAndSortPayments(sample, { dateFrom: '2026-01-10', dateTo: '2026-02-05' }).length,
    3,
  );
  assert.equal(filterAndSortPayments(sample, { sortBy: 'newest' })[0].orderNumber, 'ORD-8');
  assert.equal(filterAndSortPayments(sample, { sortBy: 'oldest' })[0].orderNumber, 'ORD-2');
  assert.equal(filterAndSortPayments(sample, { sortBy: 'highest' })[0].orderNumber, 'ORD-1');
});

test('dynamic pagination stops on last page cleanly, handles 1..10 pages, and detects repeated pages', async () => {
  assert.equal(DEFAULT_MAX_PAYMENT_PAGES, 10);
  assert.equal(resolveMaxPaymentPages('6'), 6);
  assert.equal(resolveMaxPaymentPages('invalid'), 10);

  // 2 pages (35 records) stops at page 2 without fetching pages 3..10
  const fetchedTwo = [];
  const twoPageResult = await fetchAllPaymentPages({
    authenticatedStudentId: STUDENT_ID,
    secretHexOverride: TEST_SECRET_HEX,
    fetchPage: async (pageNum) => {
      fetchedTwo.push(pageNum);
      return buildPaymentsHtmlPage({ page: pageNum, perPage: 20, totalItems: 35 });
    },
  });
  assert.deepEqual(fetchedTwo, [1, 2]);
  assert.equal(twoPageResult.complete, true);
  assert.equal(twoPageResult.records.length, 35);
  assert.equal(twoPageResult.pagination.totalSourcePages, 2);
  assert.equal(twoPageResult.summary?.isComplete, true);

  // 10 pages (200 records) completes cleanly
  const fetchedTen = [];
  const tenPageResult = await fetchAllPaymentPages({
    authenticatedStudentId: STUDENT_ID,
    secretHexOverride: TEST_SECRET_HEX,
    fetchPage: async (pageNum) => {
      fetchedTen.push(pageNum);
      return buildPaymentsHtmlPage({ page: pageNum, perPage: 20, totalItems: 200 });
    },
  });
  assert.equal(fetchedTen.length, 10);
  assert.equal(tenPageResult.complete, true);
  assert.equal(tenPageResult.records.length, 200);
  assert.equal(tenPageResult.pagination.exceededMaxPages, false);

  // Repeated page (upstream serves page 1 rows for page 2) is detected & reported incomplete
  const repeatedResult = await fetchAllPaymentPages({
    authenticatedStudentId: STUDENT_ID,
    secretHexOverride: TEST_SECRET_HEX,
    fetchPage: async (pageNum) => {
      if (pageNum === 1) return buildPaymentsHtmlPage({ page: 1, perPage: 20, totalItems: 40 });
      return buildPaymentsHtmlPage({ page: 1, perPage: 20, totalItems: 40 });
    },
  });
  assert.equal(repeatedResult.complete, false);
  assert.equal(repeatedResult.pagination.incomplete, true);
  assert.equal(repeatedResult.partialError, 'Some transactions could not be loaded.');
  assert.equal(repeatedResult.summary?.isComplete, false);
});

test('partial pagination failure preserves loaded rows without showing incomplete totals as complete', async () => {
  const partialResult = await fetchAllPaymentPages({
    authenticatedStudentId: STUDENT_ID,
    secretHexOverride: TEST_SECRET_HEX,
    fetchPage: async (pageNum) => {
      if (pageNum === 1) return buildPaymentsHtmlPage({ page: 1, perPage: 20, totalItems: 45 });
      throw new Error('Upstream HTTP 503 on page 2');
    },
  });
  assert.equal(partialResult.complete, false);
  assert.equal(partialResult.partialError, 'Some transactions could not be loaded.');
  assert.equal(partialResult.records.length, 20);
  assert.equal(partialResult.summary?.isComplete, false);
  assert.equal(partialResult.pagination.failedPage, 2);

  // Exceeding MAX_PAYMENT_PAGES is marked incomplete
  const cappedResult = await fetchAllPaymentPages({
    authenticatedStudentId: STUDENT_ID,
    maxPages: 2,
    secretHexOverride: TEST_SECRET_HEX,
    fetchPage: async (pageNum) => buildPaymentsHtmlPage({ page: pageNum, perPage: 20, totalItems: 60 }),
  });
  assert.equal(cappedResult.complete, false);
  assert.equal(cappedResult.pagination.exceededMaxPages, true);
  assert.equal(cappedResult.partialError, 'Some transactions could not be loaded.');
  assert.equal(cappedResult.summary?.isComplete, false);
});

test('handles confirmed empty history vs invalid documents, session expiration, and wrong account', async () => {
  const emptyHtml = buildPaymentsHtmlPage({ includeEmptyState: true, totalItems: 0 });
  const emptyResult = await fetchAllPaymentPages({
    authenticatedStudentId: STUDENT_ID,
    secretHexOverride: TEST_SECRET_HEX,
    fetchPage: async () => emptyHtml,
  });
  assert.equal(emptyResult.confirmedNoRecords, true);
  assert.equal(emptyResult.records.length, 0);
  assert.equal(emptyResult.complete, true);

  // Invalid/non-table document must NEVER report confirmed empty
  await assert.rejects(
    () =>
      fetchAllPaymentPages({
        authenticatedStudentId: STUDENT_ID,
        secretHexOverride: TEST_SECRET_HEX,
        fetchPage: async () => '<html><body><div>No results found.</div></body></html>',
      }),
    (err) => err instanceof PaymentsUpstreamError && err.code === 'UPSTREAM_TAB_UNVERIFIED',
  );

  // Login form on page 2 throws UPSTREAM_LOGIN (401 trigger)
  await assert.rejects(
    () =>
      fetchAllPaymentPages({
        authenticatedStudentId: STUDENT_ID,
        secretHexOverride: TEST_SECRET_HEX,
        fetchPage: async (p) =>
          p === 1
            ? buildPaymentsHtmlPage({ page: 1, perPage: 20, totalItems: 30 })
            : '<html><form><input name="LoginForm[username]"></form></html>',
      }),
    (err) => err instanceof PaymentsUpstreamError && err.code === 'UPSTREAM_LOGIN',
  );

  // Wrong account identity marker throws UPSTREAM_ACCOUNT_MISMATCH
  const wrongStudentHtml = `
    <div class="student-id">University ID : 2400099999</div>
    ${buildPaymentsHtmlPage({ page: 1, perPage: 20, totalItems: 5 })}
  `;
  assert.throws(
    () => parsePaymentsPageHtml(wrongStudentHtml, STUDENT_ID, 1),
    (err) => err instanceof PaymentsUpstreamError && err.code === 'UPSTREAM_ACCOUNT_MISMATCH',
  );
});

test('action token binding, details, live status, and receipt validation enforce strict student authorization', () => {
  const token = sealPaymentActionToken(
    {
      studentId: STUDENT_ID,
      action: 'receipt',
      orderNumber: 'ORD-SUC-01',
      path: '/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Ffee_receipt&id=1',
    },
    TEST_SECRET_HEX,
  );

  const opened = openPaymentActionToken(token, STUDENT_ID, 'receipt', TEST_SECRET_HEX);
  assert.equal(opened?.orderNumber, 'ORD-SUC-01');
  // Cross-account and wrong-action replay rejected
  assert.equal(openPaymentActionToken(token, '2400099999', 'receipt', TEST_SECRET_HEX), null);
  assert.equal(openPaymentActionToken(token, STUDENT_ID, 'details', TEST_SECRET_HEX), null);

  assert.throws(
    () =>
      sealPaymentActionToken(
        {
          studentId: STUDENT_ID,
          action: 'receipt',
          orderNumber: 'ORD-1',
          path: '/index.php?r=site%2Flogin',
        },
        TEST_SECRET_HEX,
      ),
    /Invalid payment action path/,
  );

  // PDF magic byte validation accepts valid PDF and rejects fake text disguised as PDF
  const pdfOk = validatePaymentReceiptPayload({
    contentType: 'application/pdf',
    bytes: Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF', 'utf8'),
    authenticatedStudentId: STUDENT_ID,
  });
  assert.equal(pdfOk.contentType, 'application/pdf');
  assert.equal(pdfOk.extension, 'pdf');

  assert.throws(
    () =>
      validatePaymentReceiptPayload({
        contentType: 'application/pdf',
        bytes: Buffer.from('NOT-A-PDF-DOCUMENT', 'utf8'),
        authenticatedStudentId: STUDENT_ID,
      }),
    (err) => err instanceof PaymentsUpstreamError && err.diagnosticCode === 'PAY_RECEIPT_INVALID_PDF',
  );

  // HTML receipt strips scripts while preserving original university receipt content
  const htmlReceipt = validatePaymentReceiptPayload({
    contentType: 'text/html; charset=utf-8',
    bytes: Buffer.from(
      '<html><body><h1>KLEF Fee Receipt</h1><p>Order ORD-1 ₹1,25,000.00</p><script>alert(1)</script></body></html>',
      'utf8',
    ),
    authenticatedStudentId: STUDENT_ID,
  });
  const htmlOut = Buffer.from(htmlReceipt.body).toString('utf8');
  assert.match(htmlOut, /KLEF Fee Receipt/);
  assert.doesNotMatch(htmlOut, /<script/i);

  // Details & Live Status parsers preserve status categories accurately
  const details = parsePaymentDetailsHtml(
    '<table class="detail-view"><tr><th>Order Number</th><td>ORD-1</td></tr><tr><th>Amount</th><td>₹500.00</td></tr></table>',
    STUDENT_ID,
    'ORD-1',
  );
  assert.equal(details.entries.length, 2);

  const liveJson = parsePaymentLiveStatusResponse(
    JSON.stringify({ status: 'MYSTERY_GATEWAY_WAIT', orderNumber: 'ORD-1' }),
    'application/json',
    STUDENT_ID,
    'ORD-1',
  );
  assert.equal(liveJson.statusCategory, 'unknown');
  assert.equal(liveJson.rawStatus, 'MYSTERY_GATEWAY_WAIT');
});

test('routes, UI, Cloudflare slim parser, privacy rules, and responsive CSS uphold all constraints', () => {
  const serverSource = readFileSync(new URL('../lib/server/erp_payments.ts', import.meta.url), 'utf8');
  const authSource = readFileSync(new URL('../lib/server/erp_payments_auth.ts', import.meta.url), 'utf8');
  const paymentsRoute = readFileSync(new URL('../app/api/erp/payments/route.ts', import.meta.url), 'utf8');
  const screenSource = readFileSync(new URL('../screens/FeePaymentsScreen.tsx', import.meta.url), 'utf8');
  const workspaceSource = readFileSync(new URL('../screens/AttendanceWorkspace.tsx', import.meta.url), 'utf8');
  const pageSource = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8');
  const clientApi = readFileSync(new URL('../lib/client/payments_api.ts', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');

  assert.match(serverSource, /from 'cheerio\/slim'/);
  assert.match(serverSource, new RegExp(PAYMENTS_PATH.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(authSource, /'Cache-Control': 'private, no-store'/);
  assert.match(paymentsRoute, /authorizePaymentsSession/);
  assert.doesNotMatch(clientApi, /localStorage|sessionStorage|indexedDB/);
  assert.doesNotMatch(screenSource, /localStorage|sessionStorage|indexedDB/);
  assert.match(screenSource, /My Fee Payments/);
  assert.match(screenSource, /No payment history found\./);
  assert.match(screenSource, /Unable to load payment history\. Please try again\./);
  assert.match(screenSource, /Some transactions could not be loaded\./);
  assert.doesNotMatch(screenSource, /Private access only/);
  assert.match(pageSource, /err\.message === 'Private ERP testing is unavailable'/);
  assert.match(workspaceSource, /if \(!studentId \|\| view !== 'payments'\) return/);
  assert.match(workspaceSource, /controller\.abort\(\)/);
  assert.match(css, /\.at-pay-table-wrap[\s\S]*\.at-pay-mobile-list/);
  assert.match(css, /@media\(max-width:720px\)[\s\S]*\.at-pay-mobile-list\s*\{\s*display:\s*flex;\s*\}/);

  const historySrc = readFileSync(new URL('../components/payments/TransactionHistory.tsx', import.meta.url), 'utf8');
  const boundarySrc = readFileSync(new URL('../components/FeatureErrorBoundary.tsx', import.meta.url), 'utf8');
  const nextConfigSrc = readFileSync(new URL('../next.config.ts', import.meta.url), 'utf8');
  const structureViewSrc = readFileSync(new URL('../components/payments/FeeStructureView.tsx', import.meta.url), 'utf8');

  assert.match(workspaceSource, /FeatureErrorBoundary/);
  assert.match(workspaceSource, /retryDynamicImport/);
  assert.match(workspaceSource, /paymentsTab !== 'history'/);
  assert.match(boundarySrc, /getDerivedStateFromError/);
  assert.match(boundarySrc, /Retry/);
  assert.match(historySrc, /useIsMobileViewport/);
  assert.match(historySrc, /ALLOWED_PAGE_SIZES/);
  assert.doesNotMatch(historySrc, /setPageSize\(transactions\.length\)/);
  assert.match(structureViewSrc, /useIsMobileViewport/);
  assert.match(nextConfigSrc, /no-cache, must-revalidate/);
});
