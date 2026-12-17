import { load } from 'cheerio/slim';
import {
  extractFeeStructureFromParsedDocument,
  normalizeFeeText,
} from '../fee_structure_helpers_core.mjs';
import type { FeeStructureReport } from '../fee_structure_types';

const FEE_ROOT = 'https://newerp.kluniversity.in';
const MAX_FEE_HTML_BYTES = 2_000_000;
export const FEE_STRUCTURE_SEED_PATHS = [
  '/index.php?r=site%2Findex',
  '/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Fmy_fee_orders',
  '/index.php',
] as const;

export type FeeStructureFailureCode =
  | 'UPSTREAM_LOGIN'
  | 'UPSTREAM_ACCOUNT_MISMATCH'
  | 'FEE_FORBIDDEN'
  | 'FEE_RATE_LIMITED'
  | 'FEE_UPSTREAM_5XX'
  | 'FEE_TIMEOUT'
  | 'UPSTREAM_NETWORK'
  | 'FEE_STRUCTURE_INTEGRATION_UNVERIFIED'
  | 'FEE_STRUCTURE_TABLE_MISSING'
  | 'UPSTREAM_INVALID';

export class FeeStructureUpstreamError extends Error {
  status: number;
  code: FeeStructureFailureCode;

  constructor(message: string, status: number, code: FeeStructureFailureCode) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function assertValidStudentId(studentId: string): void {
  if (!/^\d{5,24}$/.test(studentId)) {
    throw new FeeStructureUpstreamError(
      'Invalid student session identity.',
      401,
      'UPSTREAM_LOGIN',
    );
  }
}

function assertAuthenticatedHtml(html: string): ReturnType<typeof load> {
  if (!html || html.length > MAX_FEE_HTML_BYTES) {
    throw new FeeStructureUpstreamError(
      'Unable to load fee structure report.',
      502,
      'UPSTREAM_INVALID',
    );
  }
  const $ = load(html, { xml: { xmlMode: false } });
  const hasLoginForm =
    $('input[name="LoginForm[password]"]').length > 0 ||
    $('form').filter((_, el) => $(el).find('input[name="LoginForm[username]"]').length > 0)
      .length > 0;
  if (hasLoginForm) {
    throw new FeeStructureUpstreamError(
      'Your ERP session has expired. Please sign in again.',
      401,
      'UPSTREAM_LOGIN',
    );
  }
  const siteErr = normalizeFeeText($('.site-error').text());
  const forbidden =
    $('h1,h2,h3,h4,h5')
      .toArray()
      .some((el) => /^\s*Forbidden\s*$/i.test($(el).text())) ||
    (siteErr && /forbidden|not allowed to perform this action/i.test(siteErr));
  if (forbidden) {
    throw new FeeStructureUpstreamError(
      'University ERP denied access to My SEM Fee Structure.',
      403,
      'FEE_FORBIDDEN',
    );
  }
  return $;
}

/**
 * Validate a first-party My SEM Fee Structure URL discovered inside the student's ERP menu.
 * Rejects other-student numeric IDs, non-feepayments routes, and external hosts.
 */
export function validateDiscoveredFeeStructureUrl(
  rawUrl: string,
  authenticatedStudentId: string,
): string | null {
  try {
    const trimmed = String(rawUrl || '').trim();
    if (
      !trimmed ||
      trimmed === '#' ||
      /^javascript\s*:/i.test(trimmed) ||
      /^data\s*:/i.test(trimmed) ||
      /^mailto\s*:/i.test(trimmed)
    ) {
      return null;
    }
    const parsed = new URL(trimmed, FEE_ROOT);
    if (
      parsed.origin !== FEE_ROOT ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/index.php'
    ) {
      return null;
    }
    const route = (parsed.searchParams.get('r') || '').toLowerCase();
    if (
      !route.startsWith('feepayments/') ||
      route === 'feepayments/studentfeeorderdetailsinfo/my_fee_orders' ||
      route.includes('..') ||
      !/^[a-z0-9_/-]{8,140}$/i.test(route)
    ) {
      return null;
    }
    // Check explicit student ID query params if present.
    for (const [k, v] of parsed.searchParams.entries()) {
      if (
        /^(?:student_?id|univ_?id|university_?id|sid|uid|reg_?no)$/i.test(k) &&
        /^\d{5,24}$/.test(v.trim()) &&
        v.trim() !== authenticatedStudentId
      ) {
        return null;
      }
    }
    const safePath = `${parsed.pathname}${parsed.search}`;
    return safePath.length <= 700 ? safePath : null;
  } catch {
    return null;
  }
}

/**
 * Inspect authenticated ERP navigation HTML for the logged-in student's
 * "My SEM Fee Structure" link without guessing endpoints or reusing identifiers.
 */
export function discoverFeeStructurePathFromHtml(
  html: string,
  authenticatedStudentId: string,
): string | null {
  assertValidStudentId(authenticatedStudentId);
  if (!html || html.length > MAX_FEE_HTML_BYTES) return null;
  const $ = assertAuthenticatedHtml(html);

  const labelMatches = (txt: string) =>
    /my\s*sem\s*fee\s*structure|sem\s*fee\s*structure/i.test(normalizeFeeText(txt));

  for (const node of $('a, button, [data-url], [data-href], [onclick]').toArray()) {
    const el = $(node);
    const text = normalizeFeeText(el.text() || el.attr('title') || el.attr('aria-label'));
    const rawHref =
      el.attr('href') ||
      el.attr('data-url') ||
      el.attr('data-href') ||
      el.attr('value') ||
      '';

    let candidate = rawHref;
    if (!candidate && el.attr('onclick')) {
      const m = (el.attr('onclick') || '').match(
        /['"]((?:https:\/\/newerp\.kluniversity\.in)?\/index\.php\?[^'"]{8,500})['"]/i,
      );
      if (m) candidate = m[1];
    }

    if (!candidate) continue;
    const isFeeStructureRoute = /feepayments\/.*sem.*fee.*structure|fee.*structure/i.test(candidate);
    if (!labelMatches(text) && !isFeeStructureRoute) continue;

    const validated = validateDiscoveredFeeStructureUrl(candidate, authenticatedStudentId);
    if (validated) return validated;
  }

  return null;
}

function sectionHeading($: ReturnType<typeof load>, tblEl: ReturnType<ReturnType<typeof load>>): string {
  const prevHeading = tblEl
    .prevAll('h1, h2, h3, h4, h5, h6, .card-header, .panel-heading')
    .first();
  if (prevHeading.length > 0) {
    return normalizeFeeText(prevHeading.text());
  }
  const parentHeading = tblEl
    .closest('.card, .panel, section, fieldset')
    .find('h1, h2, h3, h4, h5, h6, .card-header, .panel-heading, legend')
    .first();
  return parentHeading.length > 0 ? normalizeFeeText(parentHeading.text()) : '';
}

/**
 * Single-pass Cheerio HTML parser for KL ERP My SEM Fee Structure reports.
 * Never logs financial amounts or exposes report identifiers.
 */
export function parseFeeStructureHtml(
  html: string,
  authenticatedStudentId: string,
): FeeStructureReport {
  assertValidStudentId(authenticatedStudentId);
  const $ = assertAuthenticatedHtml(html);

  const kvPairs: Array<{ label: string; value: string }> = [];
  for (const tbl of $('table').toArray()) {
    const table = $(tbl);
    for (const tr of table.find('tr').toArray()) {
      const ths = $(tr).children('th').toArray();
      const tds = $(tr).children('td').toArray();
      if (ths.length === 1 && tds.length === 1) {
        kvPairs.push({
          label: normalizeFeeText($(ths[0]).text()),
          value: normalizeFeeText($(tds[0]).text()),
        });
      }
    }
  }

  const tables = $('table')
    .toArray()
    .filter((tbl) => $(tbl).parents('table').length === 0)
    .map((tbl) => {
      const table = $(tbl);
      const theadRows = table.children('thead').children('tr').toArray();
      const headerTr =
        theadRows[theadRows.length - 1] ||
        table
          .find('tr')
          .toArray()
          .find((r) => $(r).children('th').length >= 2) ||
        null;
      const headers = headerTr
        ? $(headerTr)
            .children('th, td')
            .toArray()
            .map((cell) => normalizeFeeText($(cell).text()))
        : [];
      const tbodyRows = table.children('tbody').children('tr').toArray();
      const directRows = tbodyRows.length > 0 ? tbodyRows : table.children('tr').toArray();
      const bodyParsed = directRows
        .filter((r) => r !== headerTr)
        .map((r) => ({
          cells: $(r)
            .children('td, th')
            .toArray()
            .map((c) => normalizeFeeText($(c).text())),
          isFooterLike: false,
        }));
      const footRows = table
        .children('tfoot')
        .children('tr')
        .toArray()
        .map((r) => ({
          cells: $(r)
            .children('td, th')
            .toArray()
            .map((c) => normalizeFeeText($(c).text())),
          isFooterLike: true,
        }));

      return {
        sectionTitle: sectionHeading($, table),
        headers,
        rows: [...bodyParsed, ...footRows],
      };
    });

  const extracted = extractFeeStructureFromParsedDocument({
    kvPairs,
    tables,
    bodyText: normalizeFeeText($('body').text()),
    expectedStudentId: authenticatedStudentId,
    source: 'erp',
    upstreamVerified: true,
  });

  if (extracted.accountMismatch) {
    throw new FeeStructureUpstreamError(
      'Fee structure report belongs to another student account.',
      403,
      'UPSTREAM_ACCOUNT_MISMATCH',
    );
  }
  if (!extracted.matched || !extracted.report) {
    throw new FeeStructureUpstreamError(
      'Fee structure tables could not be verified in the ERP response.',
      502,
      'FEE_STRUCTURE_TABLE_MISSING',
    );
  }
  return extracted.report;
}

export interface FeeUpstreamPageResponse {
  status: number;
  contentType: string;
  location?: string | null;
  html?: string;
}

function isLoginRedirectLocation(location: string): boolean {
  const lower = String(location || '').trim().toLowerCase();
  if (!lower) return false;
  return (
    lower.includes('site/login') ||
    lower.includes('site%2flogin') ||
    lower.includes('loginform') ||
    /\/login(?:[/?#]|$)/i.test(lower)
  );
}

function normalizeSameOriginRedirect(location: string): string | null {
  try {
    const trimmed = String(location || '').trim();
    if (!trimmed) return null;
    const parsed = new URL(trimmed, FEE_ROOT);
    if (parsed.origin !== FEE_ROOT || parsed.username || parsed.password) return null;
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

export function classifyFeeUpstreamHttpStatus(
  res: Pick<FeeUpstreamPageResponse, 'status' | 'location'>,
): FeeStructureUpstreamError {
  if (res.status === 401) {
    return new FeeStructureUpstreamError(
      'Your ERP session has expired. Please sign in again.',
      401,
      'UPSTREAM_LOGIN',
    );
  }
  if (res.status >= 300 && res.status < 400) {
    const location = res.location || '';
    if (isLoginRedirectLocation(location)) {
      return new FeeStructureUpstreamError(
        'Your ERP session has expired. Please sign in again.',
        401,
        'UPSTREAM_LOGIN',
      );
    }
    return new FeeStructureUpstreamError(
      'University ERP redirected this fee structure request. Please retry or import your saved report.',
      502,
      'FEE_STRUCTURE_INTEGRATION_UNVERIFIED',
    );
  }
  if (res.status === 403) {
    return new FeeStructureUpstreamError(
      'University ERP denied access to My SEM Fee Structure (HTTP 403).',
      403,
      'FEE_FORBIDDEN',
    );
  }
  if (res.status === 429) {
    return new FeeStructureUpstreamError(
      'University ERP is rate limiting requests right now. Please wait a moment and retry.',
      429,
      'FEE_RATE_LIMITED',
    );
  }
  if (res.status >= 500) {
    return new FeeStructureUpstreamError(
      `University ERP fee service is temporarily unavailable (HTTP ${res.status}).`,
      res.status === 503 ? 503 : 502,
      'FEE_UPSTREAM_5XX',
    );
  }
  return new FeeStructureUpstreamError(
    `My SEM Fee Structure returned an unexpected ERP response (HTTP ${res.status}).`,
    502,
    'FEE_STRUCTURE_INTEGRATION_UNVERIFIED',
  );
}

/**
 * Orchestrate discovery + retrieval of the student's "My SEM Fee Structure" report.
 * Only genuine authentication failures (401, login redirects, or LoginForm HTML) emit 401 UPSTREAM_LOGIN.
 * Non-login 3xx dashboard redirects, 403, 429, and 5xx preserve the active user session.
 */
export async function fetchFeeStructureFromERP(params: {
  authenticatedStudentId: string;
  fetchPage: (path: string) => Promise<FeeUpstreamPageResponse>;
  isAllowedContentType: (contentType: string) => boolean;
}): Promise<FeeStructureReport> {
  const { authenticatedStudentId, fetchPage, isAllowedContentType } = params;
  assertValidStudentId(authenticatedStudentId);

  let discoveredPath: string | null = null;
  let lastNonAuthFailure: FeeStructureUpstreamError | null = null;

  for (const seedPath of FEE_STRUCTURE_SEED_PATHS) {
    let targetPath: string = seedPath;
    for (let hop = 0; hop < 2; hop += 1) {
      const menuRes = await fetchPage(targetPath);
      if (menuRes.status >= 300 && menuRes.status < 400) {
        const location = menuRes.location || '';
        if (isLoginRedirectLocation(location)) {
          throw new FeeStructureUpstreamError(
            'Your ERP session has expired. Please sign in again.',
            401,
            'UPSTREAM_LOGIN',
          );
        }
        const sameOriginNext = normalizeSameOriginRedirect(location);
        if (sameOriginNext && sameOriginNext !== targetPath) {
          targetPath = sameOriginNext;
          continue;
        }
        lastNonAuthFailure = classifyFeeUpstreamHttpStatus(menuRes);
        break;
      }
      if (menuRes.status !== 200) {
        const err = classifyFeeUpstreamHttpStatus(menuRes);
        if (err.code === 'UPSTREAM_LOGIN') throw err;
        lastNonAuthFailure = err;
        break;
      }
      if (!isAllowedContentType(menuRes.contentType)) {
        lastNonAuthFailure = new FeeStructureUpstreamError(
          'Unexpected document type while checking fee structure navigation.',
          502,
          'UPSTREAM_INVALID',
        );
        break;
      }
      discoveredPath = discoverFeeStructurePathFromHtml(
        menuRes.html || '',
        authenticatedStudentId,
      );
      break;
    }
    if (discoveredPath) break;
  }

  if (!discoveredPath) {
    if (lastNonAuthFailure) throw lastNonAuthFailure;
    throw new FeeStructureUpstreamError(
      'Live My SEM Fee Structure integration is not exposed in this ERP portal menu. Import your saved official fee report to inspect dues.',
      502,
      'FEE_STRUCTURE_INTEGRATION_UNVERIFIED',
    );
  }

  let reportPath = discoveredPath;
  for (let hop = 0; hop < 2; hop += 1) {
    const reportRes = await fetchPage(reportPath);
    if (reportRes.status >= 300 && reportRes.status < 400) {
      const location = reportRes.location || '';
      if (isLoginRedirectLocation(location)) {
        throw new FeeStructureUpstreamError(
          'Your ERP session has expired. Please sign in again.',
          401,
          'UPSTREAM_LOGIN',
        );
      }
      const redirectedFeePath = validateDiscoveredFeeStructureUrl(location, authenticatedStudentId);
      if (redirectedFeePath && redirectedFeePath !== reportPath) {
        reportPath = redirectedFeePath;
        continue;
      }
      throw classifyFeeUpstreamHttpStatus(reportRes);
    }
    if (reportRes.status !== 200) {
      throw classifyFeeUpstreamHttpStatus(reportRes);
    }
    if (!isAllowedContentType(reportRes.contentType)) {
      throw new FeeStructureUpstreamError(
        'Unexpected fee structure document type from ERP.',
        502,
        'UPSTREAM_INVALID',
      );
    }
    return parseFeeStructureHtml(reportRes.html || '', authenticatedStudentId);
  }

  throw new FeeStructureUpstreamError(
    'University ERP redirected the fee structure request repeatedly. Please retry.',
    502,
    'FEE_STRUCTURE_INTEGRATION_UNVERIFIED',
  );
}
