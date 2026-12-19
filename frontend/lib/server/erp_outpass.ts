import { load } from 'cheerio/slim';
import {
  cleanNullableOutpassText,
  cleanOutpassText,
  DEFAULT_MAX_OUTPASS_PAGES,
  ERP_OUTPASS_HOURLY_URL,
  ERP_OUTPASS_LIST_URL,
  formatDurationMinutes,
  mergeOutpassPages,
  normalizeOutpassApprovalStatus,
  parseOutpassDateIso,
  parseOutpassDateTimeMs,
  resolveMaxOutpassPages,
} from '../outpass_helpers_core.mjs';
import type {
  OutpassCategory,
  OutpassHistoryPageResponse,
  OutpassRequest,
} from '../outpass_types';

function hasLoginFormHtml($: ReturnType<typeof load>, html: string): boolean {
  if (
    $('form input[name="LoginForm[username]"]').length > 0 ||
    $('form input[name="LoginForm[password]"]').length > 0
  ) {
    return true;
  }
  const heading = cleanOutpassText(`${$('title').text()} ${$('h1,h2,h3').text()}`);
  if (/Student Portal Login/i.test(heading)) return true;
  return html.length < 250_000 && /Student Portal Login|id=["']login-form["']/i.test(html);
}

export const OUTPASS_LIST_PATH =
  '/index.php?r=hostel%2Fhostel-student-outpass-requests-info%2Fmy_outpass_list';

export const OUTPASS_HOURLY_FORM_PATH =
  '/index.php?r=hostel%2Fhostel-student-outpass-requests-info%2Fapply_outpass';

const OUTPASS_MAX_HTML_LENGTH = 4_500_000;

export type OutpassFailureReason =
  | 'INVALID_STUDENT_ID'
  | 'EMPTY_RESPONSE_BODY'
  | 'DOCUMENT_TOO_LARGE'
  | 'LOGIN_PAGE_DETECTED'
  | 'FORBIDDEN_HTML'
  | 'CSRF_ERROR'
  | 'ACCOUNT_MISMATCH'
  | 'TABLE_NOT_FOUND'
  | 'HEADER_CHANGED'
  | 'PAGINATION_LOOP'
  | 'PARTIAL_PAGINATION'
  | 'HTTP_401'
  | 'HTTP_403'
  | 'HTTP_REDIRECT'
  | 'HTTP_STATUS_ERROR'
  | 'TRANSPORT_TIMEOUT'
  | 'TRANSPORT_ERROR';

export class OutpassUpstreamError extends Error {
  code: 'UPSTREAM_LOGIN' | 'UPSTREAM_ACCOUNT_MISMATCH' | 'UPSTREAM_UNVERIFIED' | 'UPSTREAM_INVALID';
  diagnosticCode: string;
  reason: OutpassFailureReason;

  constructor(
    message: string,
    code:
      | 'UPSTREAM_LOGIN'
      | 'UPSTREAM_ACCOUNT_MISMATCH'
      | 'UPSTREAM_UNVERIFIED'
      | 'UPSTREAM_INVALID',
    diagnosticCode: string,
    reason: OutpassFailureReason,
  ) {
    super(message);
    this.code = code;
    this.diagnosticCode = diagnosticCode;
    this.reason = reason;
  }
}

export function normalizeOutpassHeader(raw: string): string {
  return cleanOutpassText(raw)
    .toLowerCase()
    .replace(/[_/.-]+/g, ' ')
    .replace(/[^a-z0-9# ]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildOutpassPagePath(pageNumber = 1): string {
  if (!Number.isSafeInteger(pageNumber) || pageNumber <= 1) {
    return OUTPASS_LIST_PATH;
  }
  return `${OUTPASS_LIST_PATH}&page=${pageNumber}`;
}

export function safeOutpassPageFromHref(href: string): number | null {
  const clean = cleanOutpassText(href);
  if (!clean) return null;
  try {
    const parsed = new URL(clean, 'https://newerp.kluniversity.in');
    if (
      parsed.origin !== 'https://newerp.kluniversity.in' ||
      parsed.pathname !== '/index.php'
    ) {
      return null;
    }
    const route = parsed.searchParams.get('r') || '';
    if (route !== 'hostel/hostel-student-outpass-requests-info/my_outpass_list') {
      return null;
    }
    const pageRaw = parsed.searchParams.get('page');
    if (!pageRaw) return 1;
    const p = Number(pageRaw);
    return Number.isSafeInteger(p) && p >= 1 && p <= 200 ? p : null;
  } catch {
    return null;
  }
}

function checkStudentOutpassMarkers(
  $: ReturnType<typeof load>,
  html: string,
  authenticatedStudentId: string,
): void {
  if (!/^\d{5,24}$/.test(authenticatedStudentId)) {
    throw new OutpassUpstreamError(
      'Unable to load hostel outpass records. Please try again.',
      'UPSTREAM_INVALID',
      'OUTPASS_INVALID_STUDENT_ID',
      'INVALID_STUDENT_ID',
    );
  }
  if (!html || !html.trim()) {
    throw new OutpassUpstreamError(
      'Unable to load hostel outpass records. Please try again.',
      'UPSTREAM_INVALID',
      'OUTPASS_EMPTY_BODY',
      'EMPTY_RESPONSE_BODY',
    );
  }
  if (html.length > OUTPASS_MAX_HTML_LENGTH) {
    throw new OutpassUpstreamError(
      'Unable to load hostel outpass records. Please try again.',
      'UPSTREAM_INVALID',
      'OUTPASS_DOCUMENT_TOO_LARGE',
      'DOCUMENT_TOO_LARGE',
    );
  }
  if (hasLoginFormHtml($, html)) {
    throw new OutpassUpstreamError(
      'Your ERP session has expired. Please sign in again.',
      'UPSTREAM_LOGIN',
      'OUTPASS_LOGIN_PAGE',
      'LOGIN_PAGE_DETECTED',
    );
  }

  const alertText = cleanOutpassText($('.alert-danger, .error-summary, .site-error').text());
  if (/forbidden|not allowed|unauthorized|access denied|you are not allowed/i.test(alertText)) {
    throw new OutpassUpstreamError(
      'Hostel outpass access was declined by University ERP.',
      'UPSTREAM_UNVERIFIED',
      'OUTPASS_FORBIDDEN',
      'FORBIDDEN_HTML',
    );
  }
  if (/unable to verify your data submission|bad request \(#400\)/i.test(alertText)) {
    throw new OutpassUpstreamError(
      'Unable to verify ERP request token. Please retry.',
      'UPSTREAM_UNVERIFIED',
      'OUTPASS_CSRF',
      'CSRF_ERROR',
    );
  }

  const identityLine = cleanOutpassText(
    $('.profile_bg .fs-5, .navbar-nav, .user-header, .student-id').text(),
  );
  const idMatch = identityLine.match(/(?:University|Student)\s*ID\s*[:#-]?\s*(\d{5,24})/i);
  if (idMatch && idMatch[1] !== authenticatedStudentId) {
    throw new OutpassUpstreamError(
      'Outpass records belonged to another ERP account.',
      'UPSTREAM_ACCOUNT_MISMATCH',
      'UPSTREAM_ACCOUNT_MISMATCH',
      'ACCOUNT_MISMATCH',
    );
  }
}

export type ParsedOutpassPage = {
  records: OutpassRequest[];
  confirmedEmpty: boolean;
  first: number;
  last: number;
  totalItems: number;
  perPage: number;
  totalPages: number;
  nextPage: number | null;
  pageFingerprint: string;
};

function inferCategoryAndDuration({
  outingDateIso,
  outTime,
  inTime,
  outDateTimeRaw,
  inDateTimeRaw,
}: {
  outingDateIso: string | null;
  outTime: string | null;
  inTime: string | null;
  outDateTimeRaw: string | null;
  inDateTimeRaw: string | null;
}): {
  outDateIso: string | null;
  inDateIso: string | null;
  outTimestampMs: number | null;
  inTimestampMs: number | null;
  outingCategory: OutpassCategory;
  durationMinutes: number | null;
  durationLabel: string | null;
} {
  const outIso = parseOutpassDateIso(outDateTimeRaw || '') || outingDateIso;
  const inIso = parseOutpassDateIso(inDateTimeRaw || '') || outIso;

  const outMs =
    parseOutpassDateTimeMs(outDateTimeRaw || outingDateIso || '', outTime) ?? null;
  const inMs =
    parseOutpassDateTimeMs(inDateTimeRaw || outIso || outingDateIso || '', inTime) ?? null;

  let durationMinutes: number | null = null;
  if (outMs !== null && inMs !== null && inMs > outMs) {
    durationMinutes = Math.round((inMs - outMs) / 60_000);
  }

  let category: OutpassCategory = 'unknown';
  if (outIso && inIso && inIso > outIso) {
    category = 'multiday';
  } else if (durationMinutes !== null && durationMinutes > 24 * 60) {
    category = 'multiday';
  } else if (durationMinutes !== null || (outIso && outTime && inTime)) {
    category = 'hourly';
  }

  return {
    outDateIso: outIso,
    inDateIso: inIso,
    outTimestampMs: outMs,
    inTimestampMs: inMs,
    outingCategory: category,
    durationMinutes,
    durationLabel: durationMinutes ? formatDurationMinutes(durationMinutes) : null,
  };
}

function parseGridPaginationMeta(
  $: ReturnType<typeof load>,
  tableEl: ReturnType<ReturnType<typeof load>>,
  currentPage: number,
  recordCount: number,
) {
  const grid = tableEl.closest('.grid-view');
  const scope = grid.length ? grid : tableEl.parent();
  const summaryText = cleanOutpassText(scope.find('.summary').first().text());

  let first = recordCount > 0 ? (currentPage - 1) * 20 + 1 : 0;
  let last = recordCount > 0 ? first + recordCount - 1 : 0;
  let totalItems = recordCount > 0 ? Math.max(last, recordCount) : 0;

  const sumMatch = summaryText.match(
    /showing\s+(\d+)\s*[-–]\s*(\d+)\s+of\s+(\d+)\s+(?:items?|records?|entries?|requests?)/i,
  );
  if (sumMatch) {
    first = Number(sumMatch[1]);
    last = Number(sumMatch[2]);
    totalItems = Number(sumMatch[3]);
  }

  const perPage = recordCount > 0 ? Math.max(20, last - first + 1) : 20;
  let totalPages = totalItems > 0 ? Math.ceil(totalItems / perPage) : 0;
  let highestLinkPage = totalPages;
  let nextPage: number | null = null;

  scope.find('.pagination a, ul.pagination a').each((_, a) => {
    const $a = $(a);
    const parentLi = $a.closest('li');
    if (parentLi.hasClass('disabled')) return;

    const href = $a.attr('href') || '';
    const hrefPage = safeOutpassPageFromHref(href);
    const dataPageRaw = $a.attr('data-page');
    const dataPage =
      dataPageRaw !== undefined && dataPageRaw !== '' && /^\d+$/.test(dataPageRaw)
        ? Number(dataPageRaw) + 1
        : null;
    const label = cleanOutpassText($a.text()).toLowerCase();
    const candidatePage = hrefPage ?? dataPage;

    if (candidatePage && candidatePage > highestLinkPage) {
      highestLinkPage = candidatePage;
    }
    if (
      (parentLi.hasClass('next') || label === '»' || label === 'next' || label.includes('next')) &&
      candidatePage &&
      candidatePage > currentPage
    ) {
      nextPage = candidatePage;
    }
  });

  if (highestLinkPage > totalPages) totalPages = highestLinkPage;
  if (nextPage === null && totalPages > currentPage) {
    nextPage = currentPage + 1;
  }
  if (nextPage !== null && totalItems > 0 && last >= totalItems) {
    nextPage = null;
  }

  return {
    first,
    last,
    totalItems,
    perPage,
    totalPages: Math.max(totalPages, currentPage),
    nextPage,
  };
}

/**
 * Parse a single page of `my_outpass_list` HTML strictly matching normalized column headers.
 */
export function parseOutpassHistoryPageHtml(
  html: string,
  authenticatedStudentId: string,
  expectedPage = 1,
): ParsedOutpassPage {
  if (!Number.isSafeInteger(expectedPage) || expectedPage < 1 || expectedPage > 200) {
    throw new OutpassUpstreamError(
      'Invalid outpass page requested.',
      'UPSTREAM_INVALID',
      'OUTPASS_INVALID_PAGE',
      'TABLE_NOT_FOUND',
    );
  }

  const $ = load(html || '');
  checkStudentOutpassMarkers($, html, authenticatedStudentId);

  let matchedTable: Parameters<typeof $>[0] | null = null;
  let headers: string[] = [];

  for (const table of $('table').toArray()) {
    const tEl = $(table);
    let headerCells = tEl.find('thead tr').not('.filters').first().find('th, td');
    if (!headerCells.length) {
      headerCells = tEl.find('tr').not('.filters').first().find('th');
    }
    const candidates = headerCells
      .toArray()
      .map((cell) => normalizeOutpassHeader($(cell).text()));
    if (candidates.length < 4) continue;

    const hasId = candidates.some(
      (h) =>
        h === 'hostotpild' ||
        h === 'hostopild' ||
        h === 'hostel outpass id' ||
        h === 'outpass id' ||
        h === 'request id',
    );
    const hasReasonOrStatus = candidates.some(
      (h) =>
        h === 'reason' ||
        h === 'approval status' ||
        h === 'status' ||
        h === 'outing date',
    );
    const hasOutTime = candidates.some(
      (h) => h === 'out time' || h === 'in time' || h === 'warden name' || h === 'warden uni id',
    );

    if ((hasId && hasReasonOrStatus) || (hasReasonOrStatus && hasOutTime && candidates.length >= 6)) {
      matchedTable = table;
      headers = candidates;
      break;
    }
  }

  if (!matchedTable) {
    throw new OutpassUpstreamError(
      'Unable to verify hostel outpass table from ERP.',
      'UPSTREAM_UNVERIFIED',
      'OUTPASS_TABLE_MISSING',
      'TABLE_NOT_FOUND',
    );
  }

  const colIndex = (aliases: string[], allowSubstring = true): number => {
    for (const alias of aliases) {
      const exact = headers.indexOf(alias);
      if (exact >= 0) return exact;
    }
    if (!allowSubstring) return -1;
    for (const alias of aliases) {
      const idx = headers.findIndex((h) => h.includes(alias));
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const reqIdCol = colIndex([
    'hostotpild',
    'hostopild',
    'hostel outpass id',
    'outpass id',
    'request id',
    'id',
  ]);
  const studentIdCol = colIndex(['student uni id', 'student university id', 'university id', 'student id']);
  const outingDateCol = colIndex(['outing date', 'applied date', 'out date', 'date']);
  const outTimeCol = colIndex(['out time', 'departure time', 'out datetime']);
  const inTimeCol = colIndex(['in time', 'return time', 'in datetime']);
  const reasonCol = colIndex(['reason', 'outing reason', 'purpose']);
  const assignedCol = colIndex(['assigned to profile', 'assigned profile', 'profile']);
  const wardenIdCol = colIndex(['warden uni id', 'warden id']);
  const wardenNameCol = colIndex(['warden name', 'warden']);
  const statusCol = colIndex(['approval status', 'status']);
  const approvedByCol = colIndex(['approved by']);
  const cancelStatusCol = colIndex(['cancellation status', 'cancellation', 'cancel status']);
  const cancelDateCol = colIndex(['cancel date', 'cancelled date', 'cancelled at']);
  const detailsCol = colIndex(['view details', 'details', 'actions', 'action'], false);

  if (statusCol < 0 && reasonCol < 0) {
    throw new OutpassUpstreamError(
      'ERP outpass table layout changed unexpectedly.',
      'UPSTREAM_UNVERIFIED',
      'OUTPASS_HEADER_CHANGED',
      'HEADER_CHANGED',
    );
  }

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

  const scopeText = cleanOutpassText(grid.length ? grid.text() : tableEl.text()).toLowerCase();
  if (
    nonColspanCellCount === 0 &&
    /(no results found|no records found|no outpass|no requests found|empty)/i.test(scopeText)
  ) {
    return {
      records: [],
      confirmedEmpty: true,
      first: 0,
      last: 0,
      totalItems: 0,
      perPage: 20,
      totalPages: 0,
      nextPage: null,
      pageFingerprint: 'EMPTY',
    };
  }

  const records: OutpassRequest[] = [];
  const seenRowIds = new Set<string>();
  const fpParts: string[] = [];

  rows.each((rowIdx, tr) => {
    const tdNodes = $(tr).children('td').toArray();
    if (!tdNodes.length) return;
    if (tdNodes.length === 1 && $(tdNodes[0]).attr('colspan')) return;

    const cells = tdNodes.map((td) => cleanOutpassText($(td).text()));
    if (cells.every((c) => !c)) return;

    if (studentIdCol >= 0) {
      const rowStudent = cleanNullableOutpassText(cells[studentIdCol]);
      if (rowStudent && /^\d{5,24}$/.test(rowStudent) && rowStudent !== authenticatedStudentId) {
        throw new OutpassUpstreamError(
          'Outpass records belonged to another ERP account.',
          'UPSTREAM_ACCOUNT_MISMATCH',
          'UPSTREAM_ACCOUNT_MISMATCH',
          'ACCOUNT_MISMATCH',
        );
      }
    }

    const requestId =
      (reqIdCol >= 0 ? cleanNullableOutpassText(cells[reqIdCol]) : null) ||
      `row-${expectedPage}-${rowIdx + 1}`;
    if (seenRowIds.has(requestId)) return;
    seenRowIds.add(requestId);

    const outingDateRaw =
      (outingDateCol >= 0 ? cleanNullableOutpassText(cells[outingDateCol]) : null) || 'Not provided';
    const outingDateIso = parseOutpassDateIso(outingDateRaw);
    const outTimeRaw = outTimeCol >= 0 ? cleanNullableOutpassText(cells[outTimeCol]) : null;
    const inTimeRaw = inTimeCol >= 0 ? cleanNullableOutpassText(cells[inTimeCol]) : null;
    const reason = (reasonCol >= 0 ? cleanNullableOutpassText(cells[reasonCol]) : null) || 'Not specified';
    const assignedProfile = assignedCol >= 0 ? cleanNullableOutpassText(cells[assignedCol]) : null;
    const wardenId = wardenIdCol >= 0 ? cleanNullableOutpassText(cells[wardenIdCol]) : null;
    const wardenName = wardenNameCol >= 0 ? cleanNullableOutpassText(cells[wardenNameCol]) : null;
    const rawApprovalStatus = statusCol >= 0 ? cleanNullableOutpassText(cells[statusCol]) : null;
    const approvedBy = approvedByCol >= 0 ? cleanNullableOutpassText(cells[approvedByCol]) : null;
    const cancellationStatus =
      cancelStatusCol >= 0 ? cleanNullableOutpassText(cells[cancelStatusCol]) : null;
    const cancelledAt = cancelDateCol >= 0 ? cleanNullableOutpassText(cells[cancelDateCol]) : null;

    const normStatus = normalizeOutpassApprovalStatus(rawApprovalStatus, cancellationStatus);
    const inferred = inferCategoryAndDuration({
      outingDateIso,
      outTime: outTimeRaw,
      inTime: inTimeRaw,
      outDateTimeRaw: outTimeRaw && parseOutpassDateIso(outTimeRaw) ? outTimeRaw : outingDateRaw,
      inDateTimeRaw: inTimeRaw && parseOutpassDateIso(inTimeRaw) ? inTimeRaw : outingDateRaw,
    });

    const hasViewDetailsAction =
      detailsCol >= 0 && tdNodes[detailsCol]
        ? $(tdNodes[detailsCol]).find('a, button').length > 0 || Boolean(cleanNullableOutpassText(cells[detailsCol]))
        : false;

    fpParts.push(`${requestId}|${outingDateIso || ''}|${normStatus.status}`);

    records.push({
      requestId,
      studentId: null, // Verified on server; omit raw ID from client payload
      outingDate: outingDateRaw,
      outingDateIso,
      outTime: outTimeRaw,
      inTime: inTimeRaw,
      outDateTime: outTimeRaw && parseOutpassDateIso(outTimeRaw)
        ? outTimeRaw
        : outTimeRaw && outingDateRaw !== 'Not provided'
          ? `${outingDateRaw} ${outTimeRaw}`
          : outTimeRaw,
      inDateTime: inTimeRaw && parseOutpassDateIso(inTimeRaw)
        ? inTimeRaw
        : inTimeRaw && outingDateRaw !== 'Not provided'
          ? `${outingDateRaw} ${inTimeRaw}`
          : inTimeRaw,
      outDateIso: inferred.outDateIso,
      inDateIso: inferred.inDateIso,
      outTimestampMs: inferred.outTimestampMs,
      inTimestampMs: inferred.inTimestampMs,
      reason,
      assignedProfile,
      wardenId,
      wardenName,
      approvalStatus: normStatus.status,
      approvalLabel: normStatus.label,
      rawApprovalStatus,
      approvedBy,
      cancellationStatus,
      cancelledAt,
      outingCategory: inferred.outingCategory,
      durationMinutes: inferred.durationMinutes,
      durationLabel: inferred.durationLabel,
      hasViewDetailsAction,
      meals: null,
    });
  });

  if (records.length === 0) {
    throw new OutpassUpstreamError(
      'Unable to parse hostel outpass records from ERP.',
      'UPSTREAM_UNVERIFIED',
      'OUTPASS_NO_ROWS_PARSED',
      'TABLE_NOT_FOUND',
    );
  }

  const meta = parseGridPaginationMeta($, tableEl, expectedPage, records.length);

  return {
    records,
    confirmedEmpty: false,
    first: meta.first,
    last: meta.last,
    totalItems: meta.totalItems,
    perPage: meta.perPage,
    totalPages: meta.totalPages,
    nextPage: meta.nextPage,
    pageFingerprint: fpParts.join(';'),
  };
}

export type ParsedHourlyFormStatus = {
  upstreamFormAvailable: boolean;
  ineligibleHostel: boolean;
  upstreamMessage: string | null;
};

/**
 * Inspect confirmed GET HTML from `apply_outpass` for eligibility/non-hosteller banners
 * without ever submitting or forging an outpass request.
 */
export function parseOutpassHourlyFormHtml(
  html: string,
  authenticatedStudentId: string,
): ParsedHourlyFormStatus {
  const $ = load(html || '');
  checkStudentOutpassMarkers($, html, authenticatedStudentId);

  const alertText = cleanOutpassText(
    $('.alert-warning, .alert-info, .alert-danger, .help-block-error').text(),
  );
  const bodyLower = cleanOutpassText($('body').text()).toLowerCase();
  const hasApplyForm =
    $('form').find('input, select, textarea').length > 0 &&
    (/outpass|out\s*time|in\s*time|reason|breakfast/i.test(bodyLower));

  if (/not\s+(?:a\s+)?hostel(?:ler|er)?|not\s+eligible\s+for\s+outpass|only\s+for\s+hostel/i.test(alertText || bodyLower)) {
    return {
      upstreamFormAvailable: false,
      ineligibleHostel: true,
      upstreamMessage:
        alertText || 'Only eligible hostel residents can apply for hostel outpass.',
    };
  }

  if (
    /already\s+applied|only\s+one\s+outpass|one\s+outpass\s+(?:is\s+permitted\s+)?per\s+day/i.test(
      alertText,
    )
  ) {
    return {
      upstreamFormAvailable: false,
      ineligibleHostel: false,
      upstreamMessage: alertText,
    };
  }

  return {
    upstreamFormAvailable: hasApplyForm,
    ineligibleHostel: false,
    upstreamMessage: null,
  };
}

export function buildOutpassHistoryApiResponse({
  parsed,
  currentPage,
  authenticatedStudentId,
  maxPages = DEFAULT_MAX_OUTPASS_PAGES,
  duplicatesRemoved = 0,
}: {
  parsed: ParsedOutpassPage;
  currentPage: number;
  authenticatedStudentId: string;
  maxPages?: number;
  duplicatesRemoved?: number;
}): OutpassHistoryPageResponse {
  const effectiveMax = resolveMaxOutpassPages(maxPages);
  return {
    source: 'erp',
    upstreamVerified: true,
    confirmedNoRecords: parsed.confirmedEmpty,
    studentIdMasked: `••••${authenticatedStudentId.slice(-4)}`,
    currentPage,
    totalPages: parsed.totalPages,
    totalItems: parsed.totalItems,
    perPage: parsed.perPage,
    hasNextPage: parsed.nextPage !== null && currentPage < effectiveMax,
    nextPage: parsed.nextPage !== null && currentPage < effectiveMax ? parsed.nextPage : null,
    maxPages: effectiveMax,
    exceededMaxPages: parsed.totalPages > effectiveMax,
    duplicatesRemoved,
    records: parsed.records,
    capabilities: {
      applyHoursUrl: ERP_OUTPASS_HOURLY_URL,
      applyDaysPortalUrl: ERP_OUTPASS_LIST_URL,
      directSubmissionVerified: false,
      directMultiDaySubmissionVerified: false,
      directCancellationVerified: false,
      directDetailsEndpointVerified: false,
    },
  };
}

/**
 * Sequential multi-page aggregator with loop protection, deduplication, and partial-failure preservation.
 */
export async function aggregateOutpassPages({
  fetchPage,
  authenticatedStudentId,
  maxPages = DEFAULT_MAX_OUTPASS_PAGES,
}: {
  fetchPage: (pageNumber: number, pagePath: string) => Promise<string>;
  authenticatedStudentId: string;
  maxPages?: number;
}) {
  const effectiveMaxPages = resolveMaxOutpassPages(maxPages);
  const firstHtml = await fetchPage(1, buildOutpassPagePath(1));
  const first = parseOutpassHistoryPageHtml(firstHtml, authenticatedStudentId, 1);

  if (first.confirmedEmpty || first.records.length === 0) {
    return {
      records: [] as OutpassRequest[],
      pagesFetched: 1,
      totalSourcePages: 0,
      totalSourceItems: 0,
      duplicatesRemoved: 0,
      incomplete: false,
      exceededMaxPages: false,
      failedPage: undefined as number | undefined,
    };
  }

  let collected: OutpassRequest[] = [...first.records];
  let duplicatesRemoved = 0;
  const visitedPages = new Set<number>([1]);
  const fingerprints = new Set<string>([first.pageFingerprint]);
  let pagesFetched = 1;
  let current = first;
  let incomplete = false;
  let failedPage: number | undefined;

  while (current.nextPage !== null && pagesFetched < effectiveMaxPages) {
    const nextNum = current.nextPage;
    if (visitedPages.has(nextNum)) {
      incomplete = true;
      failedPage = nextNum;
      break;
    }
    visitedPages.add(nextNum);

    try {
      const html = await fetchPage(nextNum, buildOutpassPagePath(nextNum));
      const parsed = parseOutpassHistoryPageHtml(html, authenticatedStudentId, nextNum);
      if (parsed.confirmedEmpty) break;
      if (fingerprints.has(parsed.pageFingerprint)) {
        incomplete = true;
        failedPage = nextNum;
        break;
      }
      fingerprints.add(parsed.pageFingerprint);
      const merged = mergeOutpassPages(collected, parsed.records, 2000);
      collected = merged.records;
      duplicatesRemoved += merged.duplicatesRemoved;
      pagesFetched += 1;
      current = parsed;
    } catch (err) {
      if (
        err instanceof OutpassUpstreamError &&
        (err.code === 'UPSTREAM_LOGIN' || err.code === 'UPSTREAM_ACCOUNT_MISMATCH')
      ) {
        throw err;
      }
      incomplete = true;
      failedPage = nextNum;
      break;
    }
  }

  const exceededMaxPages = current.totalPages > effectiveMaxPages;
  return {
    records: collected,
    pagesFetched,
    totalSourcePages: current.totalPages,
    totalSourceItems: current.totalItems,
    duplicatesRemoved,
    incomplete,
    exceededMaxPages,
    failedPage,
  };
}
