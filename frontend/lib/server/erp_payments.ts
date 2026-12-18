import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { load } from 'cheerio/slim';
import {
  cleanPaymentText,
  computePaymentStats,
  deduplicatePaymentTransactions,
  DEFAULT_MAX_PAYMENT_PAGES,
  hasValidReceiptImageMagic,
  listPaymentFilterOptions,
  normalizeCurrencyCode,
  normalizePaymentStatus,
  normalizeSafeMediaType,
  parseMoneyMinorUnits,
  parseOrderDate,
  resolveMaxPaymentPages,
} from '../payments_helpers_core.mjs';
import type {
  PaymentActionDetailEntry,
  PaymentPaginationMeta,
  PaymentsResponse,
  PaymentTransaction,
} from '../payments_types';

export { DEFAULT_MAX_PAYMENT_PAGES, resolveMaxPaymentPages };

export const PAYMENTS_ROUTE = 'feepayments/studentfeeorderdetailsinfo/my_fee_orders';
export const PAYMENTS_PATH = '/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Fmy_fee_orders';
const PAYMENTS_ROOT = 'https://newerp.kluniversity.in';

export const PAYMENTS_MAX_HTML_LENGTH = 2_000_000;
export const PAYMENTS_MAX_RECEIPT_BYTES = 5_000_000;

export type PaymentErrorCode =
  | 'UPSTREAM_LOGIN'
  | 'UPSTREAM_ACCOUNT_MISMATCH'
  | 'UPSTREAM_TAB_UNVERIFIED'
  | 'PAYMENTS_PARTIAL_FAILURE'
  | 'PAYMENTS_ACTION_UNAVAILABLE'
  | 'UPSTREAM_INVALID';

export type PaymentFailureReason =
  | 'INVALID_STUDENT_ID'
  | 'EMPTY_RESPONSE_BODY'
  | 'DOCUMENT_TOO_LARGE'
  | 'UNEXPECTED_CONTENT_TYPE'
  | 'LOGIN_PAGE_DETECTED'
  | 'HTTP_REDIRECT_TO_LOGIN'
  | 'HTTP_REDIRECT'
  | 'HTTP_401'
  | 'HTTP_403'
  | 'HTTP_STATUS_ERROR'
  | 'ACCOUNT_MISMATCH'
  | 'FORBIDDEN_HTML'
  | 'CSRF_ERROR'
  | 'TABLE_NOT_FOUND'
  | 'HEADER_CHANGED'
  | 'REPEATED_PAGE'
  | 'REQUEST_TIMEOUT'
  | 'TRANSPORT_ERROR'
  | 'INVALID_ACTION_TOKEN'
  | 'INVALID_RECEIPT_TYPE';

export class PaymentsUpstreamError extends Error {
  code: PaymentErrorCode;
  diagnosticCode: string;
  validationReason: PaymentFailureReason;
  constructor(
    message: string,
    code: PaymentErrorCode,
    diagnosticCode: string,
    validationReason: PaymentFailureReason,
  ) {
    super(message);
    this.code = code;
    this.diagnosticCode = diagnosticCode;
    this.validationReason = validationReason;
  }
}

export type PaymentActionType = 'details' | 'status' | 'receipt';

type SealedActionPayload = {
  sid: string;
  act: PaymentActionType;
  ord: string;
  path: string;
  exp: number;
};

function actionSecret(secretHexOverride?: string): Buffer {
  const candidate = secretHexOverride ?? process.env.ERP_SESSION_SECRET ?? '';
  if (!/^[a-f0-9]{64}$/i.test(candidate)) {
    throw new Error('ERP session encryption is not configured');
  }
  return Buffer.from(candidate, 'hex');
}

function resolveActionKey(secretHexOverride?: string | Buffer): Buffer {
  if (Buffer.isBuffer(secretHexOverride)) return secretHexOverride;
  return actionSecret(secretHexOverride);
}

export function sealPaymentActionToken(
  input: {
    studentId: string;
    action: PaymentActionType;
    orderNumber: string;
    path: string;
    ttlMs?: number;
  },
  secretHexOverride?: string | Buffer,
): string {
  const safePath = safePaymentActionPathFromUrl(input.path);
  if (!safePath) {
    throw new Error('Invalid payment action path');
  }
  const payload: SealedActionPayload = {
    sid: input.studentId,
    act: input.action,
    ord: input.orderNumber,
    path: safePath,
    exp: Date.now() + (input.ttlMs ?? 2 * 60 * 60 * 1000),
  };
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', resolveActionKey(secretHexOverride), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

export function openPaymentActionToken(
  token: string | null | undefined,
  expectedStudentId: string,
  expectedAction: PaymentActionType,
  secretHexOverride?: string,
): { orderNumber: string; path: string } | null {
  if (!token || token.length < 30 || token.length > 2000) return null;
  try {
    const bytes = Buffer.from(token, 'base64url');
    if (bytes.length < 30) return null;
    const decipher = createDecipheriv(
      'aes-256-gcm',
      actionSecret(secretHexOverride),
      bytes.subarray(0, 12),
    );
    decipher.setAuthTag(bytes.subarray(12, 28));
    const plain = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
    const decoded = JSON.parse(plain.toString('utf8')) as Partial<SealedActionPayload>;
    if (
      !decoded ||
      decoded.sid !== expectedStudentId ||
      decoded.act !== expectedAction ||
      typeof decoded.ord !== 'string' ||
      !decoded.ord ||
      typeof decoded.exp !== 'number' ||
      decoded.exp < Date.now() ||
      typeof decoded.path !== 'string'
    ) {
      return null;
    }
    const safePath = safePaymentActionPathFromUrl(decoded.path);
    if (!safePath) return null;
    return { orderNumber: decoded.ord, path: safePath };
  } catch {
    return null;
  }
}

export function normalizePaymentHeader(header: string): string {
  return cleanPaymentText(header)
    .toLowerCase()
    .replace(/[_.:/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function safePaymentsPathFromLink(
  href: string,
): { page: number; path: string } | null {
  try {
    const trimmed = href.trim();
    if (!trimmed || trimmed === '#' || /^javascript\s*:/i.test(trimmed)) return null;
    const parsed = new URL(trimmed, PAYMENTS_ROOT);
    if (
      parsed.origin !== PAYMENTS_ROOT ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/index.php' ||
      parsed.searchParams.get('r') !== PAYMENTS_ROUTE
    ) {
      return null;
    }
    const rawPage = parsed.searchParams.get('page') || '';
    if (!/^\d{1,3}$/.test(rawPage)) return null;
    const page = Number(rawPage);
    if (page < 1 || page > 100) return null;
    return { page, path: `${parsed.pathname}${parsed.search}` };
  } catch {
    return null;
  }
}

export function safePaymentActionPathFromUrl(rawUrl: string): string | null {
  try {
    const trimmed = rawUrl.trim();
    if (
      !trimmed ||
      trimmed === '#' ||
      /^javascript\s*:/i.test(trimmed) ||
      /^data\s*:/i.test(trimmed) ||
      /^mailto\s*:/i.test(trimmed)
    ) {
      return null;
    }
    const parsed = new URL(trimmed, PAYMENTS_ROOT);
    if (
      parsed.origin !== PAYMENTS_ROOT ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/index.php'
    ) {
      return null;
    }
    const route = parsed.searchParams.get('r') || '';
    if (
      !route.startsWith('feepayments/') ||
      route.includes('..') ||
      !/^[a-z0-9_/-]{8,140}$/i.test(route)
    ) {
      return null;
    }
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

export function buildSafePaymentDiagnostic(input: {
  stage: 'orders' | 'details' | 'status' | 'receipt';
  httpStatus: number;
  contentType: string;
  responseSize: number;
  validationFailureReason: PaymentFailureReason;
  code: string;
}) {
  return {
    stage: input.stage,
    httpStatus: Number.isFinite(input.httpStatus)
      ? Math.max(0, Math.min(999, Math.floor(input.httpStatus)))
      : 0,
    contentType: normalizeSafeMediaType(input.contentType),
    responseSize:
      Number.isFinite(input.responseSize) && input.responseSize >= 0
        ? Math.floor(input.responseSize)
        : 0,
    validationFailureReason: input.validationFailureReason,
    code: String(input.code || 'UPSTREAM_UNVERIFIED').replace(/[^A-Z0-9_]/g, '').slice(0, 48),
  };
}

function hasLoginFormHtml($: ReturnType<typeof load>, html: string): boolean {
  if (
    $('form input[name="LoginForm[username]"]').length > 0 ||
    $('form input[name="LoginForm[password]"]').length > 0
  ) {
    return true;
  }
  const heading = cleanPaymentText(`${$('title').text()} ${$('h1,h2,h3').text()}`);
  if (/Student Portal Login/i.test(heading)) return true;
  return html.length < 250_000 && /Student Portal Login|id=["']login-form["']/i.test(html);
}

function checkStudentPageMarkers(
  $: ReturnType<typeof load>,
  html: string,
  authenticatedStudentId: string,
): void {
  if (!/^\d{5,24}$/.test(authenticatedStudentId)) {
    throw new PaymentsUpstreamError(
      'Unable to load payment history. Please try again.',
      'UPSTREAM_INVALID',
      'PAY_INVALID_STUDENT_ID',
      'INVALID_STUDENT_ID',
    );
  }
  if (!html || !html.trim()) {
    throw new PaymentsUpstreamError(
      'Unable to load payment history. Please try again.',
      'UPSTREAM_INVALID',
      'PAY_EMPTY_BODY',
      'EMPTY_RESPONSE_BODY',
    );
  }
  if (html.length > PAYMENTS_MAX_HTML_LENGTH) {
    throw new PaymentsUpstreamError(
      'Unable to load payment history. Please try again.',
      'UPSTREAM_INVALID',
      'PAY_DOCUMENT_TOO_LARGE',
      'DOCUMENT_TOO_LARGE',
    );
  }
  if (hasLoginFormHtml($, html)) {
    throw new PaymentsUpstreamError(
      'Your ERP session has expired. Please sign in again.',
      'UPSTREAM_LOGIN',
      'PAY_LOGIN_PAGE',
      'LOGIN_PAGE_DETECTED',
    );
  }
  const alertText = cleanPaymentText($('.alert-danger, .error-summary, .site-error').text());
  if (/forbidden|not allowed|unauthorized|access denied|you are not allowed/i.test(alertText)) {
    throw new PaymentsUpstreamError(
      'Unable to load payment history. Please try again.',
      'UPSTREAM_TAB_UNVERIFIED',
      'PAY_FORBIDDEN',
      'FORBIDDEN_HTML',
    );
  }
  if (/unable to verify your data submission|bad request \(#400\)/i.test(alertText)) {
    throw new PaymentsUpstreamError(
      'Unable to load payment history. Please try again.',
      'UPSTREAM_TAB_UNVERIFIED',
      'PAY_CSRF',
      'CSRF_ERROR',
    );
  }

  // Verify any explicitly shown University ID label belongs to the signed-in student.
  const identityLine = cleanPaymentText(
    $('.profile_bg .fs-5, .navbar-nav, .user-header, .student-id').text(),
  );
  const idMatch = identityLine.match(/(?:University|Student)\s*ID\s*[:#-]?\s*(\d{5,24})/i);
  if (idMatch && idMatch[1] !== authenticatedStudentId) {
    throw new PaymentsUpstreamError(
      'Payment records belonged to another ERP account.',
      'UPSTREAM_ACCOUNT_MISMATCH',
      'UPSTREAM_ACCOUNT_MISMATCH',
      'ACCOUNT_MISMATCH',
    );
  }
}

export type RawRowActionLinks = {
  detailsPath?: string;
  statusPath?: string;
  receiptPath?: string;
};

export type ParsedPaymentsPage = {
  records: PaymentTransaction[];
  rawActionPaths: RawRowActionLinks[];
  confirmedEmpty: boolean;
  first: number;
  last: number;
  totalItems: number;
  perPage: number;
  totalPages: number;
  nextPage: number | null;
  nextPath: string | null;
  pageFingerprint: string;
};

function cleanCellValue(raw: string | undefined, fallback: string): string {
  const val = cleanPaymentText(raw);
  if (!val || val === '-' || val === '--' || val.toLowerCase() === 'null') return fallback;
  return val;
}

/**
 * Parse a single Fee Orders page cleanly using cheerio/slim in a single DOM pass.
 * Maps columns strictly using normalized header names and detects dynamic pagination metadata.
 */
export function parsePaymentsPageHtml(
  html: string,
  authenticatedStudentId: string,
  expectedPage = 1,
): ParsedPaymentsPage {
  if (!Number.isSafeInteger(expectedPage) || expectedPage < 1 || expectedPage > 100) {
    throw new PaymentsUpstreamError(
      'Unable to load payment history. Please try again.',
      'UPSTREAM_INVALID',
      'PAY_INVALID_PAGE',
      'TABLE_NOT_FOUND',
    );
  }

  const $ = load(html || '');
  checkStudentPageMarkers($, html, authenticatedStudentId);

  let matchedTable: Parameters<typeof $>[0] | null = null;
  let headers: string[] = [];

  for (const table of $('table').toArray()) {
    const tEl = $(table);
    let headerCells = tEl.find('thead tr').not('.filters').first().find('th, td');
    if (!headerCells.length) {
      headerCells = tEl.find('tr').not('.filters').first().find('th');
    }
    const candidates = headerCells.toArray().map((cell) => normalizePaymentHeader($(cell).text()));
    if (candidates.length < 4) continue;

    const hasOrder = candidates.some(
      (h) => h === 'order number' || h === 'order no' || h === 'order id' || h === 'orderno',
    );
    const hasAmount = candidates.some(
      (h) => h === 'amount' || h === 'fee amount' || h === 'total amount' || h === 'paid amount',
    );
    const hasStatus = candidates.some(
      (h) => h === 'pay status' || h === 'payment status' || h === 'status',
    );
    const contextCount = candidates.filter((h) =>
      [
        'academic year',
        'acad year',
        'semester',
        'pay study year',
        'study year',
        'head',
        'fee head',
        'sub head',
        'subhead',
        'gateway name',
        'gateway',
        'currency',
        'order date',
        'gateway ref no',
        'gateway ref',
        'actions',
        'action',
      ].includes(h),
    ).length;

    if (hasOrder && hasAmount && hasStatus && contextCount >= 2) {
      matchedTable = table;
      headers = candidates;
      break;
    }
  }

  if (!matchedTable) {
    const anyHeaders = $('table thead th')
      .toArray()
      .map((th) => normalizePaymentHeader($(th).text()));
    const looksChanged = anyHeaders.some(
      (h) => h.includes('order') || h.includes('gateway') || h.includes('fee') || h.includes('receipt'),
    );
    throw new PaymentsUpstreamError(
      'Unable to load payment history. Please try again.',
      'UPSTREAM_TAB_UNVERIFIED',
      looksChanged ? 'PAY_HEADER_CHANGED' : 'PAY_NO_TABLE',
      looksChanged ? 'HEADER_CHANGED' : 'TABLE_NOT_FOUND',
    );
  }

  const colIndex = (aliases: readonly string[], allowSubstring = true): number => {
    for (const alias of aliases) {
      const exact = headers.indexOf(alias);
      if (exact >= 0) return exact;
    }
    if (!allowSubstring) return -1;
    return headers.findIndex((h) => aliases.some((alias) => alias.length > 3 && h.includes(alias)));
  };

  const serialCol = colIndex(['', 'sl no', 's no', 'sno'], false);
  const hashCol = headers.indexOf('#');
  const effectiveSerialCol = hashCol >= 0 ? hashCol : serialCol;

  const orderCol = colIndex(['order number', 'order no', 'order id', 'orderno']);
  const acYearCol = colIndex(['academic year', 'acad year', 'reg academic year', 'academicyear']);
  const semCol = colIndex(['semester', 'sem', 'reg sem', 'semester name'], false);
  const studyYearCol = colIndex([
    'pay study year',
    'paystudy year',
    'study year',
    'year',
  ]);
  const headCol = colIndex(['head', 'fee head', 'category'], false);
  const subHeadCol = colIndex(['sub head', 'subhead', 'fee sub head', 'subcategory']);
  const gatewayCol = colIndex(['gateway name', 'payment gateway', 'gateway']);
  const currencyCol = colIndex(['currency', 'curr']);
  const amountCol = colIndex(['amount', 'fee amount', 'total amount', 'paid amount']);
  const dateCol = colIndex(['order date', 'payment date', 'transaction date', 'date']);
  const statusCol = colIndex(['pay status', 'payment status', 'status']);
  const refCol = colIndex(['gateway ref no', 'gateway ref', 'reference no', 'ref no']);
  const actionsCol = colIndex(['actions', 'action'], false);
  const idCol = colIndex(['student university id', 'university id', 'student id']);

  const tableEl = $(matchedTable);
  const grid = tableEl.closest('.grid-view');
  const hasTbody = tableEl.children('tbody').length > 0;
  const headerTr = tableEl.find('thead tr').not('.filters').first()[0];
  const rows = hasTbody
    ? tableEl
        .find('tbody tr')
        .filter((_, tr) => $(tr).closest('table')[0] === tableEl[0] && !$(tr).hasClass('filters'))
    : tableEl
        .children('tr')
        .filter((_, tr) => tr !== headerTr && !$(tr).hasClass('filters') && $(tr).children('td').length > 0);

  let nonColspanCellCount = 0;
  rows.each((_, tr) => {
    $(tr)
      .children('td')
      .each((__, td) => {
        if (!$(td).attr('colspan')) nonColspanCellCount += 1;
      });
  });
  const tableAndGridText = cleanPaymentText(grid.length ? grid.text() : tableEl.text()).toLowerCase();

  if (
    nonColspanCellCount === 0 &&
    /(no results found|no records found|no fee orders|no payments found|empty)/i.test(
      tableAndGridText,
    )
  ) {
    return {
      records: [],
      rawActionPaths: [],
      confirmedEmpty: true,
      first: 0,
      last: 0,
      totalItems: 0,
      perPage: 20,
      totalPages: 0,
      nextPage: null,
      nextPath: null,
      pageFingerprint: 'EMPTY',
    };
  }

  const records: PaymentTransaction[] = [];
  const rawActionPaths: RawRowActionLinks[] = [];
  const fingerprintParts: string[] = [];

  rows.each((rowIndex, tr) => {
    const tdNodes = $(tr).children('td').toArray();
    if (!tdNodes.length) return;
    if (tdNodes.length === 1 && $(tdNodes[0]).attr('colspan')) return;

    const cells = tdNodes.map((td) => cleanPaymentText($(td).text()));
    if (cells.every((c) => !c)) return;

    if (idCol >= 0 && cells[idCol] && /^\d{5,24}$/.test(cells[idCol])) {
      if (cells[idCol] !== authenticatedStudentId) {
        throw new PaymentsUpstreamError(
          'Payment records belonged to another ERP account.',
          'UPSTREAM_ACCOUNT_MISMATCH',
          'UPSTREAM_ACCOUNT_MISMATCH',
          'ACCOUNT_MISMATCH',
        );
      }
    }

    const orderNumber = cleanCellValue(cells[orderCol], '');
    const head = headCol >= 0 ? cleanCellValue(cells[headCol], 'General Fee') : 'General Fee';
    const amountRaw = amountCol >= 0 ? cleanCellValue(cells[amountCol], '') : '';
    const rawStatus = statusCol >= 0 ? cleanPaymentText(cells[statusCol]) : '';

    if (!orderNumber && !amountRaw && !head) return;

    const serialNo =
      effectiveSerialCol >= 0 ? cleanCellValue(cells[effectiveSerialCol], String(rowIndex + 1)) : String(rowIndex + 1);
    const academicYear = acYearCol >= 0 ? cleanCellValue(cells[acYearCol], 'Unknown') : 'Unknown';
    const semester = semCol >= 0 ? cleanCellValue(cells[semCol], 'Unknown') : 'Unknown';
    const studyYear = studyYearCol >= 0 ? cleanCellValue(cells[studyYearCol], 'Not specified') : 'Not specified';
    const subHead = subHeadCol >= 0 ? cleanCellValue(cells[subHeadCol], 'Not specified') : 'Not specified';
    const gatewayName = gatewayCol >= 0 ? cleanCellValue(cells[gatewayCol], 'Not specified') : 'Not specified';
    const currency = currencyCol >= 0 ? normalizeCurrencyCode(cells[currencyCol]) : 'INR';
    const amountMinor = amountRaw ? parseMoneyMinorUnits(amountRaw) : null;
    const orderDate = dateCol >= 0 ? cleanCellValue(cells[dateCol], 'Not provided') : 'Not provided';
    const parsedDate = parseOrderDate(orderDate);
    const normStatus = normalizePaymentStatus(rawStatus);
    const gatewayRefNo = refCol >= 0 ? cleanCellValue(cells[refCol], 'Not provided') : 'Not provided';

    // Single-pass extraction of verified action elements inside the Actions cell only.
    let hasDetailsLabel = false;
    let hasStatusLabel = false;
    let hasReceiptLabel = false;
    const actionPaths: RawRowActionLinks = {};

    if (actionsCol >= 0 && tdNodes[actionsCol]) {
      const actionCell = $(tdNodes[actionsCol]);
      const controls = actionCell.find('a, button').toArray();
      for (const el of controls) {
        const $el = $(el);
        const labelText = cleanPaymentText(
          $el.text() || $el.attr('title') || $el.attr('aria-label') || '',
        ).toLowerCase();
        const candidateUrl =
          $el.attr('href') || $el.attr('data-url') || $el.attr('data-href') || '';
        const verifiedPath = safePaymentActionPathFromUrl(candidateUrl);

        if (labelText.includes('detail')) {
          hasDetailsLabel = true;
          if (verifiedPath && !actionPaths.detailsPath) actionPaths.detailsPath = verifiedPath;
        } else if (labelText.includes('live status') || labelText.includes('status')) {
          hasStatusLabel = true;
          if (verifiedPath && !actionPaths.statusPath) actionPaths.statusPath = verifiedPath;
        } else if (labelText.includes('receipt')) {
          hasReceiptLabel = true;
          if (verifiedPath && !actionPaths.receiptPath) actionPaths.receiptPath = verifiedPath;
        }
      }
    }

    const effectiveOrderNo = orderNumber || `ROW-${expectedPage}-${rowIndex + 1}`;
    const tx: PaymentTransaction = {
      id: `pay-${expectedPage}-${rowIndex + 1}-${effectiveOrderNo}`,
      serialNo,
      orderNumber: effectiveOrderNo,
      academicYear,
      semester,
      studyYear,
      head,
      subHead,
      gatewayName,
      currency,
      amountRaw: amountRaw || '—',
      amountMinor,
      orderDate,
      orderDateIso: parsedDate.orderDateIso,
      orderTimestamp: parsedDate.orderTimestamp,
      rawStatus: normStatus.rawStatus,
      statusCategory: normStatus.category,
      statusLabel: normStatus.label,
      gatewayRefNo,
      actions: {
        hasDetailsLabel,
        hasStatusLabel,
        hasReceiptLabel,
      },
    };

    records.push(tx);
    rawActionPaths.push(actionPaths);
    fingerprintParts.push(`${effectiveOrderNo}|${amountRaw}|${rawStatus}|${orderDate}`);
  });

  if (records.length === 0) {
    throw new PaymentsUpstreamError(
      'Unable to load payment history. Please try again.',
      'UPSTREAM_TAB_UNVERIFIED',
      'PAY_NO_VALID_ROWS',
      'TABLE_NOT_FOUND',
    );
  }

  // Extract Yii GridView pagination summary & verified page links.
  const summaryText = cleanPaymentText(
    grid.length ? grid.find('.summary').first().text() : $('.summary').first().text(),
  );
  const summaryMatch = summaryText.match(
    /showing\s+([0-9,]+)\s*(?:-|–|to)\s*([0-9,]+)\s+of\s+([0-9,]+)(?:\s+(?:items?|entries?|records?))?/i,
  );

  let first = 1;
  let last = records.length;
  let totalItems = records.length;
  let perPage = 20;

  if (summaryMatch) {
    first = Number(summaryMatch[1].replace(/,/g, ''));
    last = Number(summaryMatch[2].replace(/,/g, ''));
    totalItems = Number(summaryMatch[3].replace(/,/g, ''));
    if (
      !Number.isSafeInteger(first) ||
      !Number.isSafeInteger(last) ||
      !Number.isSafeInteger(totalItems) ||
      totalItems < 0 ||
      (totalItems > 0 && (first < 1 || last < first || last > totalItems))
    ) {
      throw new PaymentsUpstreamError(
        'Unable to load payment history. Please try again.',
        'UPSTREAM_INVALID',
        'PAY_INVALID_SUMMARY',
        'HEADER_CHANGED',
      );
    }
    const pageRowSpan = last - first + 1;
    if (totalItems > 0 && records.length !== pageRowSpan) {
      throw new PaymentsUpstreamError(
        'Some transactions could not be loaded.',
        'PAYMENTS_PARTIAL_FAILURE',
        'PAY_ROW_COUNT_MISMATCH',
        'HEADER_CHANGED',
      );
    }
    if (first === 1 && last < totalItems && pageRowSpan > 0) {
      perPage = pageRowSpan;
    } else if (expectedPage > 1 && first > 1) {
      const inferred = Math.round((first - 1) / (expectedPage - 1));
      if (inferred >= 1 && inferred <= 100) perPage = inferred;
    } else if (pageRowSpan > 0) {
      perPage = Math.max(20, pageRowSpan);
    }
  }

  const paginationScope = grid.length ? grid.find('.pagination') : $('.pagination');
  const discoveredLinks = paginationScope
    .find('a')
    .toArray()
    .map((a) => {
      const href = ($(a).attr('href') || '').trim();
      if (href && href !== '#' && !href.startsWith('javascript:')) {
        return safePaymentsPathFromLink(href);
      }
      const dataPage = ($(a).attr('data-page') || '').trim();
      if (/^\d{1,3}$/.test(dataPage)) {
        const p = Number(dataPage) + 1;
        if (p >= 1 && p <= 100) {
          return { page: p, path: `${PAYMENTS_PATH}&page=${p}` };
        }
      }
      return null;
    })
    .filter((entry): entry is { page: number; path: string } => entry !== null);

  const pathByPage = new Map<number, string>();
  for (const entry of discoveredLinks) {
    if (!pathByPage.has(entry.page)) pathByPage.set(entry.page, entry.path);
  }
  const linkedPages = [...pathByPage.keys()];

  let totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / perPage);
  if (linkedPages.length > 0) {
    const highestLink = Math.max(...linkedPages);
    if (highestLink > totalPages) totalPages = highestLink;
  }
  if (totalPages < expectedPage) totalPages = expectedPage;

  const nextAnchor = paginationScope.find('li.next:not(.disabled) a').first();
  const nextHref = (nextAnchor.attr('href') || '').trim();
  const nextAnchorPath = safePaymentsPathFromLink(nextHref)?.path ?? null;
  const nextAnchorValid = nextAnchor.length > 0 && (nextHref === '' || nextHref === '#' || nextAnchorPath !== null);

  let nextPage: number | null = null;
  if (last < totalItems) {
    nextPage = expectedPage + 1;
    if (paginationScope.length > 0 && !linkedPages.includes(nextPage) && !nextAnchorValid) {
      throw new PaymentsUpstreamError(
        'Some transactions could not be loaded.',
        'PAYMENTS_PARTIAL_FAILURE',
        'PAY_NEXT_LINK_MISSING',
        'TABLE_NOT_FOUND',
      );
    }
  } else if (!summaryMatch && linkedPages.includes(expectedPage + 1) && nextAnchorValid) {
    nextPage = expectedPage + 1;
  }

  const nextPath =
    nextPage !== null
      ? pathByPage.get(nextPage) || nextAnchorPath || `${PAYMENTS_PATH}&page=${nextPage}`
      : null;

  fingerprintParts.sort();
  return {
    records,
    rawActionPaths,
    confirmedEmpty: false,
    first,
    last,
    totalItems,
    perPage,
    totalPages,
    nextPage,
    nextPath,
    pageFingerprint: fingerprintParts.join('||'),
  };
}

export type AggregatedPaymentsResult = PaymentsResponse;

/**
 * Dynamically fetch and aggregate available Fee Orders pages sequentially up to `maxPages` (default 10).
 * Stops immediately on last available page, detects repeated pages, deduplicates by order number
 * while preserving separate legitimate attempts, and marks partial failures honestly without showing
 * incomplete financial totals as complete.
 */
export async function fetchAllPaymentPages({
  fetchPage,
  authenticatedStudentId,
  maxPages = DEFAULT_MAX_PAYMENT_PAGES,
  preferredYear = '',
  secretHexOverride,
}: {
  fetchPage: (pageNumber: number, pagePath: string) => Promise<string>;
  authenticatedStudentId: string;
  maxPages?: number;
  preferredYear?: string;
  secretHexOverride?: string;
}): Promise<AggregatedPaymentsResult> {
  const effectiveMaxPages = resolveMaxPaymentPages(maxPages);
  const firstHtml = await fetchPage(1, PAYMENTS_PATH);
  const firstPage = parsePaymentsPageHtml(firstHtml, authenticatedStudentId, 1);

  if (firstPage.confirmedEmpty || firstPage.totalItems === 0 || firstPage.records.length === 0) {
    const emptyStats = computePaymentStats([], preferredYear, true);
    return {
      source: 'erp',
      upstreamVerified: true,
      complete: true,
      confirmedNoRecords: true,
      currentAcademicYear: emptyStats.currentAcademicYearLabel,
      availableYears: [],
      availableSemesters: [],
      availableStatuses: [],
      availableGateways: [],
      actionCapabilities: {
        detailsVerified: false,
        statusVerified: false,
        receiptVerified: false,
      },
      summary: emptyStats,
      pagination: {
        pagesFetched: 1,
        totalSourcePages: 0,
        maxPages: effectiveMaxPages,
        totalSourceItems: 0,
        duplicateOrdersRemoved: 0,
        exceededMaxPages: false,
        incomplete: false,
      },
      records: [],
    };
  }

  let cachedBatchKey: Buffer | undefined;
  const getKey = () => {
    if (!cachedBatchKey) cachedBatchKey = resolveActionKey(secretHexOverride);
    return cachedBatchKey;
  };

  const sealRowTokens = (
    rows: PaymentTransaction[],
    paths: RawRowActionLinks[],
  ): PaymentTransaction[] => {
    return rows.map((row, idx) => {
      const p = paths[idx] || {};
      const nextActions = { ...row.actions };
      if (p.detailsPath) {
        nextActions.detailsToken = sealPaymentActionToken(
          {
            studentId: authenticatedStudentId,
            action: 'details',
            orderNumber: row.orderNumber,
            path: p.detailsPath,
          },
          getKey(),
        );
      }
      if (p.statusPath) {
        nextActions.statusToken = sealPaymentActionToken(
          {
            studentId: authenticatedStudentId,
            action: 'status',
            orderNumber: row.orderNumber,
            path: p.statusPath,
          },
          getKey(),
        );
      }
      if (p.receiptPath) {
        nextActions.receiptToken = sealPaymentActionToken(
          {
            studentId: authenticatedStudentId,
            action: 'receipt',
            orderNumber: row.orderNumber,
            path: p.receiptPath,
          },
          getKey(),
        );
      }
      return { ...row, actions: nextActions };
    });
  };

  const collected: PaymentTransaction[] = [
    ...sealRowTokens(firstPage.records, firstPage.rawActionPaths),
  ];
  const seenFingerprints = new Set<string>([firstPage.pageFingerprint]);
  const visitedPages = new Set<number>([1]);
  let pagesFetched = 1;
  let current = firstPage;
  let incomplete = false;
  let partialError: string | undefined;
  let failedPage: number | undefined;

  while (current.nextPage !== null && pagesFetched < effectiveMaxPages) {
    const nextNum = current.nextPage;
    if (visitedPages.has(nextNum)) {
      incomplete = true;
      failedPage = nextNum;
      partialError = 'Some transactions could not be loaded.';
      break;
    }
    visitedPages.add(nextNum);

    const nextPath = current.nextPath ?? `${PAYMENTS_PATH}&page=${nextNum}`;
    let nextHtml: string;
    try {
      nextHtml = await fetchPage(nextNum, nextPath);
    } catch (err) {
      if (
        err instanceof PaymentsUpstreamError &&
        (err.code === 'UPSTREAM_LOGIN' || err.code === 'UPSTREAM_ACCOUNT_MISMATCH')
      ) {
        throw err;
      }
      incomplete = true;
      failedPage = nextNum;
      partialError = 'Some transactions could not be loaded.';
      break;
    }

    let parsedNext: ParsedPaymentsPage;
    try {
      parsedNext = parsePaymentsPageHtml(nextHtml, authenticatedStudentId, nextNum);
    } catch (err) {
      if (
        err instanceof PaymentsUpstreamError &&
        (err.code === 'UPSTREAM_LOGIN' || err.code === 'UPSTREAM_ACCOUNT_MISMATCH')
      ) {
        throw err;
      }
      incomplete = true;
      failedPage = nextNum;
      partialError = 'Some transactions could not be loaded.';
      break;
    }

    // Detect repeated pages returned by upstream pagination ignore/loop.
    if (seenFingerprints.has(parsedNext.pageFingerprint)) {
      incomplete = true;
      failedPage = nextNum;
      partialError = 'Some transactions could not be loaded.';
      break;
    }
    if (parsedNext.totalItems !== firstPage.totalItems) {
      incomplete = true;
      failedPage = nextNum;
      partialError = 'Some transactions could not be loaded.';
      break;
    }

    seenFingerprints.add(parsedNext.pageFingerprint);
    collected.push(...sealRowTokens(parsedNext.records, parsedNext.rawActionPaths));
    pagesFetched += 1;
    current = parsedNext;
  }

  const detectedTotalPages = Math.max(firstPage.totalPages, pagesFetched);
  const exceededMaxPages =
    !incomplete && (current.nextPage !== null || detectedTotalPages > effectiveMaxPages);
  if (exceededMaxPages) {
    incomplete = true;
    partialError = 'Some transactions could not be loaded.';
  }

  const deduped = deduplicatePaymentTransactions(collected);
  const complete = !incomplete;
  const options = listPaymentFilterOptions(deduped.records);
  const summary = computePaymentStats(deduped.records, preferredYear, complete);

  const actionCapabilities = {
    detailsVerified: deduped.records.some((r) => Boolean(r.actions.detailsToken)),
    statusVerified: deduped.records.some((r) => Boolean(r.actions.statusToken)),
    receiptVerified: deduped.records.some((r) => Boolean(r.actions.receiptToken)),
  };

  const pagination: PaymentPaginationMeta = {
    pagesFetched,
    totalSourcePages: detectedTotalPages,
    maxPages: effectiveMaxPages,
    totalSourceItems: firstPage.totalItems,
    duplicateOrdersRemoved: deduped.duplicateOrdersRemoved,
    exceededMaxPages,
    incomplete,
    ...(failedPage !== undefined ? { failedPage } : {}),
  };

  return {
    source: 'erp',
    upstreamVerified: true,
    complete,
    confirmedNoRecords: false,
    ...(partialError ? { partialError } : {}),
    currentAcademicYear: summary.currentAcademicYearLabel,
    availableYears: options.availableYears,
    availableSemesters: options.availableSemesters,
    availableStatuses: options.availableStatuses,
    availableGateways: options.availableGateways,
    actionCapabilities,
    summary,
    pagination,
    records: deduped.records,
  };
}

/**
 * Parse an authenticated ERP Order Details HTML page/modal fragment into key-value entries.
 */
export function parsePaymentDetailsHtml(
  html: string,
  authenticatedStudentId: string,
  orderNumber: string,
): { title: string; entries: PaymentActionDetailEntry[] } {
  const $ = load(html || '');
  checkStudentPageMarkers($, html, authenticatedStudentId);

  const entries: PaymentActionDetailEntry[] = [];
  const seen = new Set<string>();

  $('table tr, .detail-view tr').each((_, tr) => {
    const ths = $(tr).children('th');
    const tds = $(tr).children('td');
    if (ths.length >= 1 && tds.length >= 1) {
      const label = cleanPaymentText(ths.first().text()).replace(/[:]+$/, '');
      const value = cleanPaymentText(tds.first().text());
      if (label && value && !seen.has(label.toLowerCase())) {
        seen.add(label.toLowerCase());
        entries.push({ label, value });
      }
      return;
    }
    if (tds.length === 2) {
      const label = cleanPaymentText($(tds[0]).text()).replace(/[:]+$/, '');
      const value = cleanPaymentText($(tds[1]).text());
      if (label && value && !seen.has(label.toLowerCase())) {
        seen.add(label.toLowerCase());
        entries.push({ label, value });
      }
    }
  });

  if (!entries.length) {
    $('dl').each((_, dl) => {
      const dts = $(dl).children('dt').toArray();
      const dds = $(dl).children('dd').toArray();
      for (let i = 0; i < Math.min(dts.length, dds.length); i += 1) {
        const label = cleanPaymentText($(dts[i]).text()).replace(/[:]+$/, '');
        const value = cleanPaymentText($(dds[i]).text());
        if (label && value && !seen.has(label.toLowerCase())) {
          seen.add(label.toLowerCase());
          entries.push({ label, value });
        }
      }
    });
  }

  if (!entries.length) {
    throw new PaymentsUpstreamError(
      'Unable to verify order details from the ERP response.',
      'PAYMENTS_ACTION_UNAVAILABLE',
      'PAY_DETAILS_EMPTY',
      'TABLE_NOT_FOUND',
    );
  }

  const heading =
    cleanPaymentText($('h1, h2, h3, .card-title, .panel-title').first().text()) ||
    `Order ${orderNumber}`;
  return { title: heading, entries };
}

/**
 * Parse an authenticated ERP Live Status of Order response (JSON or HTML) safely.
 */
export function parsePaymentLiveStatusResponse(
  bodyText: string,
  contentType: string,
  authenticatedStudentId: string,
  orderNumber: string,
) {
  const media = normalizeSafeMediaType(contentType);
  if (media === 'application/json') {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(bodyText) as Record<string, unknown>;
    } catch {
      throw new PaymentsUpstreamError(
        'Unable to verify live payment status.',
        'PAYMENTS_ACTION_UNAVAILABLE',
        'PAY_STATUS_INVALID_JSON',
        'UNEXPECTED_CONTENT_TYPE',
      );
    }
    const rawStudent =
      typeof parsed.studentId === 'string'
        ? parsed.studentId
        : typeof parsed.universityId === 'string'
          ? parsed.universityId
          : '';
    if (rawStudent && rawStudent !== authenticatedStudentId) {
      throw new PaymentsUpstreamError(
        'Payment status belonged to another ERP account.',
        'UPSTREAM_ACCOUNT_MISMATCH',
        'UPSTREAM_ACCOUNT_MISMATCH',
        'ACCOUNT_MISMATCH',
      );
    }
    const rawStatusCandidate =
      typeof parsed.status === 'string'
        ? parsed.status
        : typeof parsed.payStatus === 'string'
          ? parsed.payStatus
          : typeof parsed.orderStatus === 'string'
            ? parsed.orderStatus
            : typeof parsed.message === 'string'
              ? parsed.message
              : '';
    if (!rawStatusCandidate.trim()) {
      throw new PaymentsUpstreamError(
        'Unable to verify live payment status.',
        'PAYMENTS_ACTION_UNAVAILABLE',
        'PAY_STATUS_MISSING',
        'TABLE_NOT_FOUND',
      );
    }
    const normStatus = normalizePaymentStatus(rawStatusCandidate);
    const entries: PaymentActionDetailEntry[] = Object.entries(parsed)
      .filter(([, v]) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')
      .slice(0, 12)
      .map(([k, v]) => ({ label: cleanPaymentText(k), value: cleanPaymentText(v) }));
    return {
      orderNumber,
      rawStatus: normStatus.rawStatus,
      statusCategory: normStatus.category,
      statusLabel: normStatus.label,
      entries,
    };
  }

  const parsedHtml = parsePaymentDetailsHtml(bodyText, authenticatedStudentId, orderNumber);
  const statusEntry = parsedHtml.entries.find((e) =>
    /status|state|outcome|result/i.test(e.label),
  );
  if (!statusEntry) {
    throw new PaymentsUpstreamError(
      'Unable to verify live payment status.',
      'PAYMENTS_ACTION_UNAVAILABLE',
      'PAY_STATUS_ROW_MISSING',
      'TABLE_NOT_FOUND',
    );
  }
  const normStatus = normalizePaymentStatus(statusEntry.value);
  return {
    orderNumber,
    rawStatus: normStatus.rawStatus,
    statusCategory: normStatus.category,
    statusLabel: normStatus.label,
    entries: parsedHtml.entries,
  };
}

/**
 * Validate and prepare an authentic upstream Fee Receipt payload without generating fake receipts
 * or leaking another student's document.
 */
export function validatePaymentReceiptPayload({
  contentType,
  bytes,
  authenticatedStudentId,
}: {
  contentType: string;
  bytes: Uint8Array;
  authenticatedStudentId: string;
}): {
  contentType: string;
  extension: string;
  body: Uint8Array;
} {
  const media = normalizeSafeMediaType(contentType);
  if (!bytes || bytes.byteLength < 8 || bytes.byteLength > PAYMENTS_MAX_RECEIPT_BYTES) {
    throw new PaymentsUpstreamError(
      'Original fee receipt is currently unavailable.',
      'PAYMENTS_ACTION_UNAVAILABLE',
      'PAY_RECEIPT_SIZE',
      'DOCUMENT_TOO_LARGE',
    );
  }

  if (media === 'application/pdf') {
    // Check exact %PDF- signature
    const isPdf =
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d;
    if (!isPdf) {
      throw new PaymentsUpstreamError(
        'ERP receipt failed PDF validation.',
        'PAYMENTS_ACTION_UNAVAILABLE',
        'PAY_RECEIPT_INVALID_PDF',
        'INVALID_RECEIPT_TYPE',
      );
    }
    return { contentType: 'application/pdf', extension: 'pdf', body: bytes };
  }

  if (media === 'image/png' || media === 'image/jpeg' || media === 'image/jpg' || media === 'image/webp') {
    const canonical = media === 'image/jpg' ? 'image/jpeg' : media;
    if (!hasValidReceiptImageMagic(canonical, bytes)) {
      throw new PaymentsUpstreamError(
        'ERP receipt failed image validation.',
        'PAYMENTS_ACTION_UNAVAILABLE',
        'PAY_RECEIPT_INVALID_IMAGE',
        'INVALID_RECEIPT_TYPE',
      );
    }
    const ext = canonical === 'image/png' ? 'png' : canonical === 'image/webp' ? 'webp' : 'jpg';
    return { contentType: canonical, extension: ext, body: bytes };
  }

  if (media === 'text/html' || media === 'application/xhtml+xml') {
    const html = Buffer.from(bytes).toString('utf8');
    const $ = load(html);
    checkStudentPageMarkers($, html, authenticatedStudentId);
    // Remove active scripts & inline event attributes while preserving authentic university receipt content & styles.
    $('script, iframe, object, embed').remove();
    $('*').each((_, el) => {
      const attrs = 'attribs' in el && el.attribs ? Object.keys(el.attribs) : [];
      for (const attr of attrs) {
        const low = attr.toLowerCase();
        const val = ($(el).attr(attr) || '').trim();
        if (low.startsWith('on') || ((low === 'href' || low === 'src' || low === 'action') && /^\s*javascript:/i.test(val))) {
          $(el).removeAttr(attr);
        }
      }
    });
    const sanitized = $.html();
    return {
      contentType: 'text/html; charset=utf-8',
      extension: 'html',
      body: Buffer.from(sanitized, 'utf8'),
    };
  }

  throw new PaymentsUpstreamError(
    'ERP returned an unsupported fee receipt content type.',
    'PAYMENTS_ACTION_UNAVAILABLE',
    'PAY_RECEIPT_UNSUPPORTED_MIME',
    'INVALID_RECEIPT_TYPE',
  );
}
