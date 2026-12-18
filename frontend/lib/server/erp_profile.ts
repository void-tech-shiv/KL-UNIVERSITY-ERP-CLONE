import { load } from 'cheerio/slim';
import {
  deduplicateCourseRows,
  DEFAULT_MAX_COURSE_PAGES,
  normalizeLtps,
  normalizeProfileFieldValue,
  resolveMaxCoursePages,
} from '../profile_helpers_core.mjs';
import type {
  CourseSourcePaginationMeta,
  DisciplineRecord,
  ProfileCourseRecord,
  StudentProfile,
} from '../profile_types';

export { deduplicateCourseRows, DEFAULT_MAX_COURSE_PAGES, resolveMaxCoursePages };

export const PROFILE_ROUTE = 'studentinfo/studentprofileinfo/viewprofileindi';
export const PROFILE_PATH = '/index.php?r=studentinfo%2Fstudentprofileinfo%2Fviewprofileindi';

export const DISCIPLINE_ROUTE = 'studentinfo/studentdisciplineinfo/tab_index_personal';
export const DISCIPLINE_PATH =
  '/index.php?r=studentinfo%2Fstudentdisciplineinfo%2Ftab_index_personal';

export const COURSES_ROUTE = 'studentinfo/studentcoursemappingmasterinfoview/tab_index_personal';
export const COURSES_PATH =
  '/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Ftab_index_personal';

const MAX_HTML_LENGTH = 2_000_000;
export const PROFILE_MAX_HTML_LENGTH = 16_000_000;
export const MAX_PROFILE_IMAGE_BYTES = 2_000_000;
const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
]);

const norm = (value: string) => value.replace(/\s+/g, ' ').trim();

export type ProfileErrorCode =
  | 'UPSTREAM_LOGIN'
  | 'UPSTREAM_ACCOUNT_MISMATCH'
  | 'UPSTREAM_TAB_UNVERIFIED'
  | 'COURSES_PARTIAL_FAILURE'
  | 'UPSTREAM_INVALID';

export type CoursesFailureCode =
  | 'CRS_LOGIN_PAGE'
  | 'CRS_FORBIDDEN'
  | 'CRS_CSRF'
  | 'CRS_HEADER_CHANGED'
  | 'CRS_EMPTY_BODY'
  | 'CRS_NO_TABLE';

export type ProfileFailureCode =
  | CoursesFailureCode
  | 'PRF_LOGIN_PAGE'
  | 'PRF_FORBIDDEN'
  | 'PRF_CSRF'
  | 'PRF_EMPTY_BODY'
  | 'PRF_DOCUMENT_TOO_LARGE'
  | 'PRF_UNEXPECTED_CONTENT_TYPE'
  | 'PRF_INVALID_STUDENT_ID'
  | 'PRF_NO_PROFILE_FIELDS'
  | 'PRF_NO_DISCIPLINE_TAB'
  | 'PRF_DISCIPLINE_STUB';

export type ProfileValidationReason =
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
  | 'PROFILE_FIELDS_MISSING'
  | 'DISCIPLINE_TAB_MISSING'
  | 'DISCIPLINE_TAB_STUB'
  | 'FORBIDDEN_HTML'
  | 'CSRF_ERROR'
  | 'REQUEST_TIMEOUT'
  | 'TRANSPORT_ERROR'
  | 'UPSTREAM_VALIDATION_ERROR';

export interface SafeProfileDiagnostic {
  section: 'overview' | 'discipline';
  httpStatus: number;
  contentType: string;
  responseSize: number;
  validationFailureReason: ProfileValidationReason;
  code: string;
  structure?: string;
}

export class ProfileUpstreamError extends Error {
  code: ProfileErrorCode;
  diagnosticCode?: ProfileFailureCode;
  validationReason?: ProfileValidationReason;
  constructor(
    message: string,
    code: ProfileErrorCode,
    diagnosticCode?: ProfileFailureCode,
    validationReason?: ProfileValidationReason,
  ) {
    super(message);
    this.code = code;
    this.diagnosticCode = diagnosticCode;
    this.validationReason = validationReason;
  }
}

export function normalizeSafeContentType(raw: string | null | undefined): string {
  const media = String(raw || '').split(';', 1)[0].trim().toLowerCase();
  if (!media) return 'unknown';
  return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(media) ? media.slice(0, 64) : 'unknown';
}

export function isAllowedProfileContentType(contentType: string): boolean {
  if (!contentType || contentType === 'unknown') return true;
  return (
    contentType === 'text/html' ||
    contentType === 'application/xhtml+xml' ||
    contentType === 'text/plain'
  );
}

export function buildSafeProfileDiagnostic(
  input: SafeProfileDiagnostic,
): SafeProfileDiagnostic {
  return {
    section: input.section,
    httpStatus: Number.isFinite(input.httpStatus) ? Math.max(0, Math.min(999, input.httpStatus)) : 0,
    contentType: normalizeSafeContentType(input.contentType),
    responseSize:
      Number.isFinite(input.responseSize) && input.responseSize >= 0
        ? Math.floor(input.responseSize)
        : 0,
    validationFailureReason: input.validationFailureReason,
    code: String(input.code || 'UPSTREAM_UNVERIFIED').replace(/[^A-Z0-9_]/g, '').slice(0, 48),
    ...(input.structure ? { structure: input.structure } : {}),
  };
}

export function hasValidImageMagicBytes(canonicalMime: string, bytes: Uint8Array): boolean {
  if (canonicalMime === 'image/jpeg') {
    return bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (canonicalMime === 'image/png') {
    return (
      bytes.byteLength >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (canonicalMime === 'image/gif') {
    return (
      bytes.byteLength >= 6 &&
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38 &&
      (bytes[4] === 0x37 || bytes[4] === 0x39) &&
      bytes[5] === 0x61
    );
  }
  if (canonicalMime === 'image/webp') {
    return (
      bytes.byteLength >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

export function sanitizeProfileImageDataUri(
  mimeType: string,
  bytes: Uint8Array,
): string | null {
  const mime = mimeType.split(';')[0].trim().toLowerCase();
  if (!ALLOWED_IMAGE_MIME.has(mime)) return null;
  if (bytes.byteLength < 8 || bytes.byteLength > MAX_PROFILE_IMAGE_BYTES) return null;
  const canonicalMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
  if (!hasValidImageMagicBytes(canonicalMime, bytes)) return null;
  return `data:${canonicalMime};base64,${Buffer.from(bytes).toString('base64')}`;
}

export function resolveSafeProfilePhotoPath(
  rawSrc: string | undefined,
): string | null {
  if (!rawSrc) return null;
  const trimmed = rawSrc.trim();
  if (!trimmed || /^data\s*:/i.test(trimmed) || /^javascript\s*:/i.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed, 'https://newerp.kluniversity.in');
    if (
      parsed.origin !== 'https://newerp.kluniversity.in' ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    return parsed.pathname + parsed.search;
  } catch {
    return null;
  }
}

export function pageFromCoursesLink(href: string): number | null {
  return safeCoursesPathFromLink(href)?.page ?? null;
}

export function safeCoursesPathFromLink(
  href: string,
): { page: number; path: string } | null {
  try {
    const trimmed = href.trim();
    if (!trimmed || trimmed === '#' || trimmed.startsWith('javascript:')) return null;
    const url = new URL(trimmed, 'https://newerp.kluniversity.in');
    if (
      url.origin !== 'https://newerp.kluniversity.in' ||
      url.pathname !== '/index.php' ||
      url.searchParams.get('r') !== COURSES_ROUTE
    ) {
      return null;
    }
    const rawPage = url.searchParams.get('page') || '';
    if (!/^\d{1,3}$/.test(rawPage)) return null;
    const value = Number(rawPage);
    if (value < 1 || value > 100) return null;
    return { page: value, path: `${url.pathname}${url.search}` };
  } catch {
    return null;
  }
}

function extractVisibleBodyText($: ReturnType<typeof load>): string {
  const scope = $('body');
  if (scope.length) {
    const clone = scope.clone();
    clone.find('script, style, noscript').remove();
    return norm(clone.text());
  }
  const rootClone = $.root().clone();
  rootClone.find('script, style, noscript').remove();
  return norm(rootClone.text());
}

function hasLoginFormMarkup($: ReturnType<typeof load>, html: string): boolean {
  if (
    $('form input[name="LoginForm[username]"]').length > 0 ||
    $('form input[name="LoginForm[password]"]').length > 0
  ) {
    return true;
  }
  const titleOrHeadings = norm(
    `${$('title').text()} ${$('h1,h2,h3').text()}`,
  );
  if (/Student Portal Login/i.test(titleOrHeadings)) return true;
  return html.length < 250_000 && /Student Portal Login|id=["']login-form["']/i.test(html);
}

function assertAuthenticatedStudentPage(
  html: string,
  authenticatedStudentId: string,
  maxLength = MAX_HTML_LENGTH,
) {
  if (!/^\d{5,24}$/.test(authenticatedStudentId)) {
    throw new ProfileUpstreamError(
      'Invalid ERP profile document.',
      'UPSTREAM_INVALID',
      'PRF_INVALID_STUDENT_ID',
      'INVALID_STUDENT_ID',
    );
  }
  if (!html || !html.trim()) {
    throw new ProfileUpstreamError(
      'ERP returned an empty profile response.',
      'UPSTREAM_INVALID',
      'PRF_EMPTY_BODY',
      'EMPTY_RESPONSE_BODY',
    );
  }
  if (html.length > maxLength) {
    throw new ProfileUpstreamError(
      'ERP profile document exceeded the maximum supported size.',
      'UPSTREAM_INVALID',
      'PRF_DOCUMENT_TOO_LARGE',
      'DOCUMENT_TOO_LARGE',
    );
  }
  const $ = load(html);
  if (hasLoginFormMarkup($, html)) {
    throw new ProfileUpstreamError(
      'ERP session requires re-authentication.',
      'UPSTREAM_LOGIN',
      'PRF_LOGIN_PAGE',
      'LOGIN_PAGE_DETECTED',
    );
  }
  const bodyText = extractVisibleBodyText($);
  const idMatch = bodyText.match(/(?:University\s*Id|Student\s*Id)\s*:?\s*(\d{5,24})/i);
  if (idMatch && idMatch[1] !== authenticatedStudentId) {
    throw new ProfileUpstreamError(
      'Profile response belongs to another ERP account.',
      'UPSTREAM_ACCOUNT_MISMATCH',
      undefined,
      'ACCOUNT_MISMATCH',
    );
  }
  return $;
}

export function extractSafeInlineImageDataUri(rawSrc: string | undefined): string | null {
  if (!rawSrc) return null;
  const trimmed = rawSrc.trim();
  const match = trimmed.match(
    /^data:\s*(image\/(?:png|jpeg|jpg))\s*;\s*base64\s*,([\s\S]+)$/i,
  );
  if (!match) return null;
  const cleanBase64 = match[2].replace(/\s+/g, '');
  if (
    !cleanBase64 ||
    cleanBase64.length > 2_800_000 ||
    cleanBase64.length % 4 === 1 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)
  ) {
    return null;
  }
  try {
    const bytes = Uint8Array.from(Buffer.from(cleanBase64, 'base64'));
    return sanitizeProfileImageDataUri(match[1], bytes);
  } catch {
    return null;
  }
}

const EXCLUDED_PROFILE_KEY_TOKENS = [
  'father',
  'mother',
  'parent',
  'guardian',
  'spouse',
  'husband',
  'wife',
  'nominee',
  'emergency',
  'faculty',
  'mentor',
  'advisor',
  'course',
  'subject',
  'department',
  'branch',
  'program',
  'college name',
  'university name',
  'institute name',
  'school name',
  'hostel',
  'bus',
  'bank',
  'username',
  'user name',
  'alternate',
];

function normalizeFieldKey(raw: string): string {
  return norm(raw).replace(/[:*]/g, '').trim().toLowerCase();
}

function isUsableFieldValue(value: string): boolean {
  const clean = normalizeProfileFieldValue(value);
  return Boolean(clean && clean !== '-' && !/^(?:n\/?a|\(not set\)|null|none)$/i.test(clean));
}

function pickProfileField(
  entries: ReadonlyArray<readonly [string, string]>,
  candidates: readonly string[],
  maxLength = 160,
): string | null {
  const eligible = entries
    .map(([key, rawVal]) => [key, normalizeProfileFieldValue(rawVal)] as const)
    .filter(
      ([key, value]) =>
        Boolean(key) &&
        isUsableFieldValue(value) &&
        !EXCLUDED_PROFILE_KEY_TOKENS.some((tok) => key.includes(tok)),
    );
  for (const candidate of candidates) {
    const exact = eligible.find(([key]) => key === candidate);
    if (exact) return exact[1].slice(0, maxLength);
  }
  for (const candidate of candidates) {
    if (candidate.length < 4) continue;
    const partial = eligible.find(([key]) => key.includes(candidate));
    if (partial) return partial[1].slice(0, maxLength);
  }
  return null;
}

function extractNodeTextBeforeBr(
  $: ReturnType<typeof load>,
  node: Parameters<ReturnType<typeof load>>[0],
): { text: string; hitBr: boolean } {
  let out = '';
  for (const child of $(node).contents().toArray()) {
    if (child.type === 'tag') {
      const tag = (child.tagName || '').toLowerCase();
      if (tag === 'br' || tag === 'hr') {
        return { text: out, hitBr: true };
      }
      if (tag === 'script' || tag === 'style' || tag === 'noscript') continue;
      const nested = extractNodeTextBeforeBr($, child);
      out += nested.text;
      if (nested.hitBr) return { text: out, hitBr: true };
    } else if (child.type === 'text') {
      out += child.data || '';
    }
  }
  return { text: out, hitBr: false };
}

function extractProfileBgHeadingName($: ReturnType<typeof load>): {
  fullName: string | null;
  headingStudentId: string | null;
} {
  const heading = $('.profile_bg > .fs-5').first().length
    ? $('.profile_bg > .fs-5').first()
    : $('.profile_bg .fs-5').first();
  if (!heading.length) return { fullName: null, headingStudentId: null };

  const rawHeadingText = norm(heading.text());
  const headingStudentId =
    rawHeadingText.match(/(?:University\s*Id|Student\s*Id)\s*:?\s*(\d{5,24})/i)?.[1] ?? null;

  const beforeBr = extractNodeTextBeforeBr($, heading[0]).text;
  const cleanedBeforeId = beforeBr.replace(/\b(?:University|Student)\s*Id\s*:?[\s\S]*$/i, '');
  const candidate = normalizeProfileFieldValue(cleanedBeforeId);
  if (
    !candidate ||
    /^\d+$/.test(candidate) ||
    /^(student|student profile|navigation|profile|not provided)$/i.test(candidate) ||
    !isUsableFieldValue(candidate)
  ) {
    return { fullName: null, headingStudentId };
  }
  return { fullName: candidate.slice(0, 160), headingStudentId };
}

function extractTableHeadersWithoutFilters(
  $: ReturnType<typeof load>,
  tableEl: Parameters<ReturnType<typeof load>>[0],
): string[] {
  const firstHeaderRow = $(tableEl).find('thead tr').not('.filters').first();
  const cells = firstHeaderRow.length
    ? firstHeaderRow.children('th,td')
    : $(tableEl).find('tr').not('.filters').first().children('th');
  return cells.toArray().map((cell) => norm($(cell).text()).toLowerCase());
}

function classifyCommonHtmlFailure(
  html: string,
  maxLength = MAX_HTML_LENGTH,
): {
  kind: 'EMPTY_BODY' | 'DOCUMENT_TOO_LARGE' | 'LOGIN_PAGE' | 'FORBIDDEN' | 'CSRF' | 'OK';
  $?: ReturnType<typeof load>;
} {
  if (!html || !html.trim()) return { kind: 'EMPTY_BODY' };
  if (html.length > maxLength) return { kind: 'DOCUMENT_TOO_LARGE' };
  const $ = load(html);
  const bodyText = extractVisibleBodyText($);
  if (hasLoginFormMarkup($, html)) {
    return { kind: 'LOGIN_PAGE', $ };
  }
  const siteErr = norm($('.site-error').text()).toLowerCase();
  if (/\bforbidden\b|not allowed to perform|access denied|http\s*(?:#\s*)?403/i.test(siteErr || bodyText)) {
    return { kind: 'FORBIDDEN', $ };
  }
  if (/unable to verify your data submission|bad request\s*(?:\(#?400\))?/i.test(siteErr || bodyText)) {
    return { kind: 'CSRF', $ };
  }
  if (bodyText.length < 30 && $('table').length === 0) return { kind: 'EMPTY_BODY', $ };
  return { kind: 'OK', $ };
}

function findExplicitDisciplinePanels($: ReturnType<typeof load>) {
  const tabPaneTargets: string[] = [];
  $('a[href^="#"], button[data-target^="#"], button[data-bs-target^="#"]').each((_, el) => {
    if (/discipline/i.test(norm($(el).text()))) {
      const ref = $(el).attr('href') || $(el).attr('data-target') || $(el).attr('data-bs-target') || '';
      if (/^#[a-zA-Z][\w-]{0,63}$/.test(ref)) tabPaneTargets.push(ref);
    }
  });
  const disciplineCardMatches = $('.box, .panel, .card')
    .toArray()
    .filter((el) =>
      /discipline/i.test(
        norm($(el).find('.box-title, .panel-title, .card-title, h2, h3, h4').first().text()),
      ),
    );
  return $(
    [
      '#discipline',
      '[data-profile-section="discipline"]',
      '[id*="discipline" i]',
      ...tabPaneTargets,
    ].join(', '),
  ).add(disciplineCardMatches);
}

/** Classify an unverified Overview or Discipline HTML payload into a bounded non-PII code. */
export function classifyProfileFailure(
  html: string,
  section: 'overview' | 'discipline',
): ProfileFailureCode {
  const common = classifyCommonHtmlFailure(html, PROFILE_MAX_HTML_LENGTH);
  if (common.kind === 'EMPTY_BODY') return 'PRF_EMPTY_BODY';
  if (common.kind === 'DOCUMENT_TOO_LARGE') return 'PRF_DOCUMENT_TOO_LARGE';
  if (common.kind === 'LOGIN_PAGE') return 'PRF_LOGIN_PAGE';
  if (common.kind === 'FORBIDDEN') return 'PRF_FORBIDDEN';
  if (common.kind === 'CSRF') return 'PRF_CSRF';
  const $ = common.$!;
  if (section === 'discipline') {
    const stub = findExplicitDisciplinePanels($);
    if (stub.length > 0) return 'PRF_DISCIPLINE_STUB';
    return 'PRF_NO_DISCIPLINE_TAB';
  }
  return 'PRF_NO_PROFILE_FIELDS';
}

export function profileStructureFingerprint(html: string): string {
  const $ = load(html || '');
  const n = (v: number) => Math.min(99, v);
  const kb = Math.ceil((html || '').length / 1024);
  return (
    `PRF_SHAPE_K${kb}_T${n($('table').length)}_DL${n($('dl').length)}` +
    `_LG${n($('.list-group-item').length)}_IMG${n($('img').length)}_DISC${n($('[id*="discipline" i]').length)}`
  );
}

function extractNodeOrInputText(
  $: ReturnType<typeof load>,
  node: ReturnType<ReturnType<typeof load>>,
): string {
  const clone = node.clone();
  clone.find('script, style, noscript').remove();
  const textVal = norm(clone.text());
  if (textVal) return textVal;
  const control = node.find('input:not([type="hidden"]):not([type="password"]), textarea').first();
  if (control.length) {
    return norm(control.attr('value') || control.text());
  }
  const selected = node.find('select option[selected]').first();
  if (selected.length) return norm(selected.text());
  return '';
}

/**
 * Extract Personal Information conservatively across table, description list, form-group, and card
 * layouts from `viewprofileindi`. Gracefully handles missing optional fields while failing closed
 * with `UPSTREAM_TAB_UNVERIFIED` / `UPSTREAM_INVALID` on unverified or invalid documents.
 */
export function parseProfileOverviewHtml(
  html: string,
  authenticatedStudentId: string,
): { profile: StudentProfile; photoPath: string | null } {
  const $ = assertAuthenticatedStudentPage(
    html,
    authenticatedStudentId,
    PROFILE_MAX_HTML_LENGTH,
  );
  const entries: Array<[string, string]> = [];
  const pushEntry = (rawKey: string, rawVal: string) => {
    const key = normalizeFieldKey(rawKey);
    const val = normalizeProfileFieldValue(rawVal);
    if (key && val) entries.push([key, val]);
  };

  $('table').each((_, table) => {
    const candidateHeaders = extractTableHeadersWithoutFilters($, table);
    const isForeignGrid = candidateHeaders.some(
      (h) =>
        h.includes('course code') ||
        h.includes('incident') ||
        h.includes('punishment') ||
        h.includes('grade point'),
    );
    if (isForeignGrid) return;

    $(table)
      .find('tr')
      .not('.filters')
      .each((__, tr) => {
        if ($(tr).closest('table')[0] !== table) return;
        const children = $(tr).children('th,td').toArray();
        if (children.length === 1) {
          const single = $(children[0]);
          const boldLabel = single.children('b, strong, label').first();
          const labelTxt = norm(boldLabel.text());
          const fullTxt = extractNodeOrInputText($, single);
          if (labelTxt && fullTxt.startsWith(labelTxt) && fullTxt.length > labelTxt.length) {
            pushEntry(labelTxt, fullTxt.slice(labelTxt.length));
          }
          return;
        }
        // Pair adjacent label/value cells (supports 2-col, 4-col, and 3-col rowspan photo rows).
        for (let i = 0; i + 1 < children.length; i++) {
          const cur = children[i];
          const next = children[i + 1];
          const curTag = (cur.tagName || '').toLowerCase();
          const nextTag = (next.tagName || '').toLowerCase();
          const curVal = extractNodeOrInputText($, $(cur));
          const nextVal = extractNodeOrInputText($, $(next));
          if (curTag === 'th' && nextTag === 'td') {
            pushEntry(curVal, nextVal);
            i += 1;
          } else if (curTag === 'td' && nextTag === 'td' && i % 2 === 0) {
            if (!$(next).find('img').length || nextVal) {
              pushEntry(curVal, nextVal);
            }
            i += 1;
          }
        }
      });

    // Horizontal single-row profile table (header row + single data row)
    if (candidateHeaders.length >= 2) {
      const dataRows = $(table)
        .find('tbody tr')
        .not('.filters')
        .filter((__, tr) => $(tr).closest('table')[0] === table && $(tr).children('td').length >= 2);
      if (dataRows.length === 1) {
        const cells = dataRows.first().children('td').toArray();
        candidateHeaders.forEach((h, idx) => {
          if (h && cells[idx]) {
            pushEntry(h, extractNodeOrInputText($, $(cells[idx])));
          }
        });
      }
    }
  });

  $('dl dt').each((_, dt) => {
    const dd = $(dt).next('dd');
    if (dd.length) pushEntry($(dt).text(), extractNodeOrInputText($, dd));
  });

  $('li.list-group-item').each((_, li) => {
    const labelEl = $(li).children('b, strong, label').first();
    const labelText = norm(labelEl.text());
    if (!labelText) return;
    const siblingNode = $(li)
      .find('.pull-right, .float-right, .float-end, a, span')
      .not(labelEl)
      .first();
    const siblingVal = siblingNode.length ? extractNodeOrInputText($, siblingNode) : '';
    const fullText = extractNodeOrInputText($, $(li));
    const fallbackVal = fullText.startsWith(labelText) ? fullText.slice(labelText.length) : '';
    pushEntry(labelText, siblingVal || fallbackVal);
  });

  $('.form-group, .row, [class*="col-"]').each((_, container) => {
    if ($(container).closest('table, thead, tbody, nav').length > 0) return;
    const directLabel = $(container).children('label, th, .control-label, .form-label').first();
    if (directLabel.length) {
      const directControl = $(container)
        .children('input:not([type="hidden"]):not([type="password"]), textarea, select')
        .first();
      if (directControl.length) {
        const val =
          directControl.is('select')
            ? norm(directControl.find('option[selected]').first().text())
            : norm(directControl.attr('value') || directControl.text());
        if (val) {
          pushEntry(directLabel.text(), val);
          return;
        }
      }
      const valNode = $(container)
        .children('.form-control-static, p, span, div')
        .not(directLabel)
        .first();
      if (valNode.length) {
        const val = extractNodeOrInputText($, valNode);
        if (val) {
          pushEntry(directLabel.text(), val);
          return;
        }
      }
    }
    if ($(container).hasClass('row')) {
      const cols = $(container).children('[class*="col-"]');
      if (cols.length === 2 && cols.find('.row, table').length === 0) {
        const kText = extractNodeOrInputText($, cols.eq(0));
        const vText = extractNodeOrInputText($, cols.eq(1));
        if (kText && vText && kText.length <= 60) {
          pushEntry(kText, vText);
        }
      }
    }
  });

  $('.profile-info-row').each((_, row) => {
    const keyEl = $(row).children('.profile-info-name').first();
    const valEl = $(row).children('.profile-info-value').first();
    if (keyEl.length && valEl.length) {
      pushEntry(keyEl.text(), extractNodeOrInputText($, valEl));
    }
  });

  const parsedIdRaw = pickProfileField(entries, [
    'university id',
    'student university id',
    'student id',
    'regd no',
    'reg no',
    'registration no',
    'roll no',
    'ht no',
    'id no',
  ]);
  const parsedIdDigits = parsedIdRaw?.match(/\b(\d{5,24})\b/)?.[1] || parsedIdRaw;
  if (parsedIdDigits && parsedIdDigits !== authenticatedStudentId) {
    throw new ProfileUpstreamError(
      'Profile details belong to another student account.',
      'UPSTREAM_ACCOUNT_MISMATCH',
      undefined,
      'ACCOUNT_MISMATCH',
    );
  }

  const headingExtract = extractProfileBgHeadingName($);
  if (headingExtract.headingStudentId && headingExtract.headingStudentId !== authenticatedStudentId) {
    throw new ProfileUpstreamError(
      'Profile details belong to another student account.',
      'UPSTREAM_ACCOUNT_MISMATCH',
      undefined,
      'ACCOUNT_MISMATCH',
    );
  }

  let fullName =
    headingExtract.fullName ||
    pickProfileField(entries, [
      'full name',
      'student full name',
      'student name',
      'name of the student',
      'candidate name',
      'name as per ssc',
    ]);
  if (!fullName) {
    const first = pickProfileField(entries, ['first name']);
    const middle = pickProfileField(entries, ['middle name']);
    const last = pickProfileField(entries, ['last name', 'surname']);
    const combined = [first, middle, last].filter(Boolean).join(' ').trim();
    if (combined) fullName = combined.slice(0, 160);
  }
  if (!fullName) {
    const exactNameEntry = entries.find(
      ([k, v]) =>
        k === 'name' &&
        isUsableFieldValue(v) &&
        !EXCLUDED_PROFILE_KEY_TOKENS.some((tok) => k.includes(tok)),
    );
    if (exactNameEntry) fullName = exactNameEntry[1].slice(0, 160);
  }
  if (!fullName) {
    const heroName = norm($('.profile-username, .user-name').first().text());
    if (
      heroName &&
      !/^\d+$/.test(heroName) &&
      !/^(student|student profile|navigation|profile)$/i.test(heroName)
    ) {
      fullName = heroName.slice(0, 160);
    }
  }
  if (fullName && /^\d{5,24}$/.test(fullName)) {
    fullName = null;
  }

  const rawEmail = pickProfileField(entries, [
    'email address',
    'student email',
    'official email',
    'klu email',
    'college email',
    'college mail id',
    'personal email',
    'e-mail address',
    'e-mail',
    'email id',
    'mail id',
    'email',
  ]);
  const email = rawEmail?.match(/[^\s@]+@[^\s@]+\.[^\s@]+/)?.[0] ?? null;
  const dateOfBirth = pickProfileField(entries, ['date of birth', 'birth date', 'd.o.b', 'dob']);
  const admissionDate = pickProfileField(entries, [
    'admission date',
    'date of admission',
    'date of joining',
    'joining date',
    'admitted on',
    'enrollment date',
  ]);

  let inlinePhotoUrl: string | null = null;
  let photoPath: string | null = null;

  // Prefer the verified KL ERP profile photo selector `.profile_bg > img` first.
  const verifiedBgImages = $('.profile_bg > img, .profile_bg img').toArray();
  for (const img of verifiedBgImages) {
    const src = ($(img).attr('src') || '').trim();
    if (!src) continue;
    const inline = extractSafeInlineImageDataUri(src);
    if (inline) {
      inlinePhotoUrl = inline;
      break;
    }
    const safePath = resolveSafeProfilePhotoPath(src);
    if (safePath) {
      photoPath = safePath;
      break;
    }
  }

  if (!inlinePhotoUrl && !photoPath) {
    let chosenImgSrc: string | undefined;
    let bestScore = 0;
    $('img').each((_, img) => {
      const src = ($(img).attr('src') || '').trim();
      if (!src) return;
      const alt = ($(img).attr('alt') || '').toLowerCase();
      const idAttr = ($(img).attr('id') || '').toLowerCase();
      const cls = ($(img).attr('class') || '').toLowerCase();
      const srcInspect = src.startsWith('data:') || /^data\s*:/i.test(src)
        ? src.slice(0, 64).toLowerCase()
        : src.toLowerCase();
      const meta = `${alt} ${idAttr} ${cls} ${srcInspect}`;
      if (
        /(logo|captcha|favicon|spinner|loader|brand|banner|emblem|father|mother|parent|guardian|signature|sign\b|aadhaar|aadhar|certificate|marksheet)/i.test(
          meta,
        )
      ) {
        return;
      }
      let score = 0;
      if (cls.includes('profile-user-img')) score += 5;
      if (/(profile|student|avatar|candidate)/i.test(`${alt} ${idAttr} ${cls}`)) score += 4;
      if (/(photo|getimage|getphoto|showimage|student|profile|avatar)/i.test(srcInspect)) score += 3;
      if ($(img).closest('.profile, .user-panel, .box-profile').length > 0) score += 2;
      if (/^data\s*:\s*image\//i.test(srcInspect) && $(img).closest('table, #profile, .tab-pane, .box, .card').length > 0) {
        score += 1;
      }
      if (/\.svg(?:$|\?)/i.test(srcInspect)) score -= 4;
      if (score > bestScore) {
        bestScore = score;
        chosenImgSrc = src;
      }
    });
    inlinePhotoUrl = extractSafeInlineImageDataUri(chosenImgSrc);
    photoPath = inlinePhotoUrl ? null : resolveSafeProfilePhotoPath(chosenImgSrc);
  }

  const matchedFields = [fullName, email, dateOfBirth, admissionDate].filter(Boolean).length;
  if (matchedFields === 0) {
    throw new ProfileUpstreamError(
      'Unable to load personal information.',
      'UPSTREAM_TAB_UNVERIFIED',
      classifyProfileFailure(html, 'overview'),
      'PROFILE_FIELDS_MISSING',
    );
  }

  return {
    profile: {
      photoUrl: inlinePhotoUrl,
      fullName,
      universityId: authenticatedStudentId,
      email,
      dateOfBirth,
      admissionDate,
    },
    photoPath,
  };
}

/**
 * Parse Discipline Issues only if an explicit Discipline table or confirmed populated empty section
 * exists in verified HTML. Never infers a clean standing from missing tab markup or failed requests.
 */
export function parseDisciplineHtml(
  html: string,
  authenticatedStudentId: string,
): { confirmedNoRecords: boolean; records: DisciplineRecord[] } {
  const $ = assertAuthenticatedStudentPage(
    html,
    authenticatedStudentId,
    PROFILE_MAX_HTML_LENGTH,
  );

  let matchedNode: Parameters<typeof $>[0] | null = null;
  let headers: string[] = [];
  for (const table of $('table').toArray()) {
    const candidateHeaders = extractTableHeadersWithoutFilters($, table);
    const hasIncident = candidateHeaders.some(
      (h) =>
        h.includes('incident') ||
        h.includes('offence') ||
        h.includes('offense') ||
        h.includes('misconduct'),
    );
    const hasDisciplineOutcome = candidateHeaders.some(
      (h) =>
        h.includes('punishment') ||
        h.includes('action taken') ||
        h.includes('penalty') ||
        h.includes('suspension'),
    );
    if (hasIncident && hasDisciplineOutcome) {
      matchedNode = table;
      headers = candidateHeaders;
      break;
    }
  }

  if (!matchedNode) {
    const diagCode = classifyProfileFailure(html, 'discipline');
    throw new ProfileUpstreamError(
      'Unable to load disciplinary records.',
      'UPSTREAM_TAB_UNVERIFIED',
      diagCode,
      diagCode === 'PRF_DISCIPLINE_STUB' ? 'DISCIPLINE_TAB_STUB' : 'DISCIPLINE_TAB_MISSING',
    );
  }

  const tableEl = $(matchedNode);
  const col = (candidates: readonly string[]) => {
    for (const c of candidates) {
      const exact = headers.findIndex((h) => h === c);
      if (exact >= 0) return exact;
    }
    return headers.findIndex((h) => candidates.some((c) => h.includes(c)));
  };

  const rowNodes = tableEl.find('tbody tr').not('.filters');
  const gridContainer = tableEl.closest('.grid-view');
  const bodyText = norm(rowNodes.text()).toLowerCase();
  const gridEmptyText = norm(
    `${bodyText} ${gridContainer.find('.empty').text()} ${tableEl.find('.empty').text()}`,
  ).toLowerCase();
  const nonColspanCells = rowNodes.find('td').filter((_, td) => !$(td).attr('colspan'));
  if (!nonColspanCells.length && /(no results found|no discipline|no records|\bnil\b|\bnone\b)/i.test(gridEmptyText)) {
    return { confirmedNoRecords: true, records: [] };
  }

  const idIdx = col(['university id', 'student id']);
  const incidentIdx = col(['incident description', 'incident', 'offence', 'offense', 'misconduct', 'description']);
  const academicYearIdx = col(['academic year', 'acad year', 'reg academic year', 'year']);
  const punishmentIdx = col(['punishment description', 'punishment', 'action taken', 'penalty']);
  const startIdx = col(['suspension start date', 'suspension start', 'start date', 'from date']);
  const endIdx = col(['suspension end date', 'suspension end', 'end date', 'to date']);

  const records: DisciplineRecord[] = [];
  rowNodes.each((index, tr) => {
    const tds = $(tr).children('td');
    if (tds.length === 1 && tds.first().attr('colspan')) return;
    const cells = tds.toArray().map((td) => norm($(td).text()));
    if (!cells.length || cells.every((c) => !c)) return;
    if (idIdx >= 0 && cells[idIdx] && /^\d{5,24}$/.test(cells[idIdx]) && cells[idIdx] !== authenticatedStudentId) {
      throw new ProfileUpstreamError(
        'Discipline record belongs to another account.',
        'UPSTREAM_ACCOUNT_MISMATCH',
      );
    }
    const incidentDescription =
      (incidentIdx >= 0 ? cleanCellValue(cells[incidentIdx], '') : '') || 'Reported incident';
    const academicYear = academicYearIdx >= 0 ? cleanCellValue(cells[academicYearIdx], '') : '';
    const punishmentDescription =
      (punishmentIdx >= 0 ? cleanCellValue(cells[punishmentIdx], '') : '') || 'Recorded';
    const suspensionStartDate =
      startIdx >= 0 ? cleanCellValue(cells[startIdx], '') || null : null;
    const suspensionEndDate =
      endIdx >= 0 ? cleanCellValue(cells[endIdx], '') || null : null;
    records.push({
      id: `disc-${index + 1}`,
      incidentDescription,
      suspensionStartDate,
      suspensionEndDate,
      academicYear,
      punishmentDescription,
    });
  });

  if (records.length === 0) {
    throw new ProfileUpstreamError(
      'Unable to load disciplinary records.',
      'UPSTREAM_TAB_UNVERIFIED',
      'PRF_DISCIPLINE_STUB',
    );
  }

  return { confirmedNoRecords: false, records };
}

export type ParsedCoursePage = {
  records: ProfileCourseRecord[];
  first: number;
  last: number;
  totalItems: number;
  perPage: number;
  totalPages: number;
  nextPage: number | null;
  nextPath?: string | null;
};

/** Classify an unrecognized courses HTML payload into a bounded non-PII diagnostic code. */
export function classifyCoursesFailure(html: string): CoursesFailureCode {
  const common = classifyCommonHtmlFailure(html);
  if (common.kind === 'EMPTY_BODY') return 'CRS_EMPTY_BODY';
  if (common.kind === 'LOGIN_PAGE') return 'CRS_LOGIN_PAGE';
  if (common.kind === 'FORBIDDEN') return 'CRS_FORBIDDEN';
  if (common.kind === 'CSRF') return 'CRS_CSRF';
  const $ = common.$!;
  if ($('table').length > 0 || $('.grid-view').length > 0) return 'CRS_HEADER_CHANGED';
  return 'CRS_NO_TABLE';
}

/** Return a strictly numeric, non-PII HTML structure signature for safe diagnostics. */
export function courseStructureFingerprint(html: string): string {
  const $ = load(html || '');
  const n = (v: number) => Math.min(99, v);
  const r = (v: number) => Math.min(999, v);
  const kb = Math.min(999, Math.ceil((html || '').length / 1024));
  return (
    `CRS_SHAPE_K${kb}_T${n($('table').length)}_G${n($('.grid-view').length)}` +
    `_H${n($('th').length)}_R${r($('tr').length)}_P${n($('.pagination a').length)}` +
    `_S${$('.summary').length > 0 ? 1 : 0}`
  );
}

function cleanCellValue(raw: string | undefined, fallback: string): string {
  const val = norm(raw || '');
  if (!val || val === '-' || /^n\/?a$/i.test(val) || val.toLowerCase() === '(not set)') {
    return fallback;
  }
  return val;
}

/**
 * Parse a single Yii GridView HTML page from `studentcoursemappingmasterinfoview/tab_index_personal`.
 * Preserves legitimate course rows even when optional columns (faculty, section, year, LTPS)
 * are missing/blank, and inspects pagination metadata dynamically.
 */
export function parseCoursesPageHtml(
  html: string,
  authenticatedStudentId: string,
  expectedPage = 1,
): ParsedCoursePage {
  if (!Number.isSafeInteger(expectedPage) || expectedPage < 1 || expectedPage > 100) {
    throw new ProfileUpstreamError('Invalid expected course page index.', 'UPSTREAM_INVALID');
  }
  const $ = assertAuthenticatedStudentPage(html, authenticatedStudentId);

  let matchedNode: Parameters<typeof $>[0] | null = null;
  let headers: string[] = [];
  for (const table of $('table').toArray()) {
    const candidateHeaders = extractTableHeadersWithoutFilters($, table);
    const hasCode = candidateHeaders.some(
      (h) =>
        h.includes('course code') ||
        h === 'coursecode' ||
        h.includes('course id') ||
        h.includes('subject code') ||
        h === 'code',
    );
    const hasName = candidateHeaders.some(
      (h) =>
        h.includes('course name') ||
        h.includes('course desc') ||
        h === 'coursedesc' ||
        h.includes('course title') ||
        h === 'coursename' ||
        h.includes('subject name') ||
        h === 'course',
    );
    const hasAcademicContext = candidateHeaders.some(
      (h) =>
        h.includes('ltps') ||
        h.includes('faculty') ||
        h.includes('semester') ||
        h.includes('reg sem') ||
        h.includes('section') ||
        h.includes('acad') ||
        h === 'sec',
    );
    if (hasCode && hasName && hasAcademicContext) {
      matchedNode = table;
      headers = candidateHeaders;
      break;
    }
  }

  if (!matchedNode) {
    const diag = classifyCoursesFailure(html);
    if (diag === 'CRS_FORBIDDEN') {
      throw new ProfileUpstreamError(
        'Access to the ERP courses page was denied by upstream authorization.',
        'UPSTREAM_TAB_UNVERIFIED',
        diag,
      );
    }
    if (diag === 'CRS_CSRF') {
      throw new ProfileUpstreamError(
        'ERP request verification failed while loading courses.',
        'UPSTREAM_TAB_UNVERIFIED',
        diag,
      );
    }
    if (diag === 'CRS_HEADER_CHANGED') {
      throw new ProfileUpstreamError(
        'ERP courses table column headers changed and could not be verified.',
        'UPSTREAM_TAB_UNVERIFIED',
        diag,
      );
    }
    if (diag === 'CRS_EMPTY_BODY') {
      throw new ProfileUpstreamError(
        'ERP returned an empty response for registered courses.',
        'UPSTREAM_INVALID',
        diag,
      );
    }
    throw new ProfileUpstreamError(
      'ERP courses table structure was not found.',
      'UPSTREAM_TAB_UNVERIFIED',
      diag,
    );
  }

  const findCol = (candidates: readonly string[], allowSubstring = true) => {
    for (const c of candidates) {
      const exact = headers.findIndex((h) => h === c);
      if (exact >= 0) return exact;
    }
    if (!allowSubstring) return -1;
    return headers.findIndex((h) => candidates.some((c) => c.length > 2 && h.includes(c)));
  };

  const codeCol = findCol(['course code', 'coursecode', 'course id', 'subject code', 'code']);
  const nameCol = findCol([
    'course name',
    'course desc',
    'coursedesc',
    'course title',
    'coursename',
    'subject name',
    'course',
  ]);
  const ltpsCol = findCol(['ltps', 'component', 'l-t-p-s']);
  const sectionCol = findCol(['section', 'sec name', 'section name', 'sec']);
  const facultyCol = findCol(['faculty name', 'faculty', 'emp name', 'instructor', 'staff name']);
  const acYearCol = findCol(['academic year', 'reg academic year', 'acad year', 'acad. year', 'academicyear']);
  const semCol = findCol(['semester', 'reg sem', 'semester name', 'sem']);
  const idCol = findCol(['university id', 'student id']);
  const exactYearCol = findCol(['year', 'study year', 'student year', 'class year'], false);

  const tableEl = $(matchedNode);
  const grid = tableEl.closest('.grid-view');
  const summaryText = norm(grid.length ? grid.find('.summary').first().text() : $('.summary').first().text());
  const summaryMatch = summaryText.match(
    /showing\s+([0-9,]+)\s*(?:-|–|to)\s*([0-9,]+)\s+of\s+([0-9,]+)(?:\s+(?:items?|entries?|records?))?/i,
  );

  const tableDomNode = tableEl[0];
  const hasTbody = tableEl.children('tbody').length > 0;
  const headerTrNode = tableEl.find('thead tr').not('.filters').first()[0];
  const rowNodes = (
    hasTbody
      ? tableEl
          .find('tbody tr')
          .filter((_, tr) => $(tr).closest('table')[0] === tableDomNode && !$(tr).hasClass('filters'))
      : tableEl
          .children('tr')
          .filter((_, tr) => tr !== headerTrNode && !$(tr).hasClass('filters') && $(tr).children('td').length > 0)
  );

  const nonColspanCells = rowNodes.find('td').filter((_, td) => !$(td).attr('colspan'));
  const tbodyText = norm(rowNodes.text()).toLowerCase();

  if (
    !nonColspanCells.length &&
    /(no results found|no records found|empty)/i.test(tbodyText)
  ) {
    return {
      records: [],
      first: 0,
      last: 0,
      totalItems: 0,
      perPage: 20,
      totalPages: 0,
      nextPage: null,
      nextPath: null,
    };
  }

  const records: ProfileCourseRecord[] = [];
  rowNodes.each((index, tr) => {
    const tds = $(tr).children('td');
    if (tds.length === 1 && tds.first().attr('colspan')) return;
    const cells = tds.toArray().map((td) => norm($(td).text()));
    if (!cells.length || cells.every((c) => !c)) return;

      if (idCol >= 0 && cells[idCol] && /^\d{5,24}$/.test(cells[idCol])) {
        if (cells[idCol] !== authenticatedStudentId) {
          throw new ProfileUpstreamError(
            'Course record belongs to another ERP account.',
            'UPSTREAM_ACCOUNT_MISMATCH',
          );
        }
      }

      const rawCode = codeCol >= 0 ? cleanCellValue(cells[codeCol], '') : '';
      const rawName = nameCol >= 0 ? cleanCellValue(cells[nameCol], '') : '';
      if (!rawCode && !rawName) return;

      const courseCode = rawCode || 'UNSPECIFIED';
      const courseName = rawName || courseCode;
      const academicYear = acYearCol >= 0 ? cleanCellValue(cells[acYearCol], 'Unknown') : 'Unknown';
      const semester = semCol >= 0 ? cleanCellValue(cells[semCol], 'Unknown') : 'Unknown';
      const year =
        exactYearCol >= 0
          ? cleanCellValue(cells[exactYearCol], 'Not specified')
          : 'Not specified';
      const ltpsRaw = ltpsCol >= 0 ? cells[ltpsCol] || '' : '';
      const ltps = normalizeLtps(ltpsRaw) ?? 'Unknown';
      const section = sectionCol >= 0 ? cleanCellValue(cells[sectionCol], 'Not assigned') : 'Not assigned';
      const facultyName =
        facultyCol >= 0 ? cleanCellValue(cells[facultyCol], 'Not assigned') : 'Not assigned';

      records.push({
        id: `erp-p${expectedPage}-r${index + 1}`,
        year,
        academicYear,
        semester,
        courseCode,
        courseName,
        ltps,
        section,
        facultyName,
      });
    });

  let first = records.length ? 1 : 0;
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
      throw new ProfileUpstreamError('Invalid ERP course pagination summary range.', 'UPSTREAM_INVALID');
    }
    const pageCountHere = last - first + 1;
    if (totalItems > 0 && records.length !== pageCountHere) {
      throw new ProfileUpstreamError(
        `Course page ${expectedPage} expected ${pageCountHere} records but parsed ${records.length}.`,
        'COURSES_PARTIAL_FAILURE',
      );
    }
    if (first === 1 && last < totalItems && pageCountHere > 0) {
      perPage = pageCountHere;
    } else if (expectedPage > 1 && first > 1) {
      const inferred = Math.round((first - 1) / (expectedPage - 1));
      if (inferred >= 1 && inferred <= 100) perPage = inferred;
    } else if (pageCountHere > 0) {
      perPage = Math.max(20, pageCountHere);
    }
  }

  const paginationScope = grid.length ? grid.find('.pagination') : $('.pagination');
  const discoveredLinks = paginationScope
    .find('a')
    .toArray()
    .map((a) => {
      const href = ($(a).attr('href') || '').trim();
      if (href && href !== '#' && !href.startsWith('javascript:')) {
        return safeCoursesPathFromLink(href);
      }
      const dataPage = ($(a).attr('data-page') || '').trim();
      if (/^\d{1,3}$/.test(dataPage)) {
        const page = Number(dataPage) + 1;
        if (page >= 1 && page <= 100) {
          return { page, path: `${COURSES_PATH}&page=${page}` };
        }
      }
      return null;
    })
    .filter((entry): entry is { page: number; path: string } => entry !== null);

  const linkedPages = discoveredLinks.map((entry) => entry.page);
  const pathByPage = new Map<number, string>();
  for (const entry of discoveredLinks) {
    if (!pathByPage.has(entry.page)) pathByPage.set(entry.page, entry.path);
  }

  let totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / perPage);
  if (linkedPages.length > 0) {
    const highestLink = Math.max(...linkedPages);
    if (highestLink > totalPages) {
      totalPages = highestLink;
    }
  }
  if (expectedPage > 0 && records.length > 0 && totalPages < expectedPage) {
    totalPages = expectedPage;
  }

  const nextAnchor = paginationScope.find('li.next:not(.disabled) a').first();
  const nextHref = (nextAnchor.attr('href') || '').trim();
  const nextAnchorSafe =
    nextAnchor.length > 0 &&
    (nextHref === '' || nextHref === '#' || safeCoursesPathFromLink(nextHref) !== null);
  const nextPage = last < totalItems ? expectedPage + 1 : null;
  if (nextPage !== null && paginationScope.length > 0) {
    const hasNextLink = linkedPages.includes(nextPage) || nextAnchorSafe;
    if (!hasNextLink) {
      throw new ProfileUpstreamError(
        `ERP course page ${nextPage} link missing from pagination controls.`,
        'COURSES_PARTIAL_FAILURE',
      );
    }
  }

  const nextPath =
    nextPage !== null
      ? pathByPage.get(nextPage) ||
        safeCoursesPathFromLink(nextHref)?.path ||
        `${COURSES_PATH}&page=${nextPage}`
      : null;

  return {
    records,
    first,
    last,
    totalItems,
    perPage,
    totalPages,
    nextPage,
    nextPath,
  };
}

export type AggregatedCourseResult = {
  records: ProfileCourseRecord[];
  pagination: CourseSourcePaginationMeta;
};

/**
 * Dynamically fetch and aggregate all available course pages up to `maxPages` (default 10).
 * Stops at the last available page, preserves duplicate-safe components, reports when source
 * exceeds `maxPages`, and rejects partial mid-pagination failures fail-closed.
 */
export async function fetchAllCoursePages({
  fetchPage,
  authenticatedStudentId,
  maxPages = DEFAULT_MAX_COURSE_PAGES,
}: {
  fetchPage: (pageNumber: number, pagePath?: string) => Promise<string>;
  authenticatedStudentId: string;
  maxPages?: number;
}): Promise<AggregatedCourseResult> {
  const effectiveMaxPages = resolveMaxCoursePages(maxPages);
  const firstHtml = await fetchPage(1, COURSES_PATH);
  const firstPage = parseCoursesPageHtml(firstHtml, authenticatedStudentId, 1);

  if (firstPage.totalItems === 0 || firstPage.records.length === 0) {
    return {
      records: [],
      pagination: {
        pagesFetched: 1,
        totalSourcePages: firstPage.totalPages,
        maxPages: effectiveMaxPages,
        totalSourceItems: firstPage.totalItems,
        duplicateRowsRemoved: 0,
        exceededMaxPages: false,
      },
    };
  }

  const allRaw: ProfileCourseRecord[] = [...firstPage.records];
  let pagesFetched = 1;
  let current = firstPage;

  while (current.nextPage !== null && pagesFetched < effectiveMaxPages) {
    const nextNum = current.nextPage;
    let nextHtml: string;
    try {
      nextHtml = await fetchPage(nextNum, current.nextPath ?? `${COURSES_PATH}&page=${nextNum}`);
    } catch (err) {
      if (
        err instanceof ProfileUpstreamError &&
        (err.code === 'UPSTREAM_LOGIN' || err.code === 'UPSTREAM_ACCOUNT_MISMATCH')
      ) {
        throw err;
      }
      throw new ProfileUpstreamError(
        `Failed to load ERP course page ${nextNum} of ${firstPage.totalPages}. Withholding incomplete results.`,
        'COURSES_PARTIAL_FAILURE',
      );
    }
    try {
      current = parseCoursesPageHtml(nextHtml, authenticatedStudentId, nextNum);
    } catch (err) {
      if (
        err instanceof ProfileUpstreamError &&
        (err.code === 'UPSTREAM_LOGIN' || err.code === 'UPSTREAM_ACCOUNT_MISMATCH')
      ) {
        throw err;
      }
      throw new ProfileUpstreamError(
        `Course page ${nextNum} of ${firstPage.totalPages} returned unexpected or incomplete data.`,
        'COURSES_PARTIAL_FAILURE',
      );
    }
    if (current.totalItems !== firstPage.totalItems) {
      throw new ProfileUpstreamError(
        'ERP course total changed while paginating. Retry to load a consistent list.',
        'COURSES_PARTIAL_FAILURE',
      );
    }
    allRaw.push(...current.records);
    pagesFetched += 1;
  }

  const detectedTotalPages = Math.max(firstPage.totalPages, pagesFetched);
  const exceededMaxPages = current.nextPage !== null || detectedTotalPages > effectiveMaxPages;
  const deduped = deduplicateCourseRows(allRaw);

  return {
    records: deduped.records,
    pagination: {
      pagesFetched,
      totalSourcePages: detectedTotalPages,
      maxPages: effectiveMaxPages,
      totalSourceItems: firstPage.totalItems,
      duplicateRowsRemoved: deduped.duplicateRowsRemoved,
      exceededMaxPages,
    },
  };
}

/** Backwards-compatible helper keeping single-page HTML extraction testable. */
export function parseProfileCoursesHtml(
  html: string,
  authenticatedStudentId: string,
): ProfileCourseRecord[] {
  return parseCoursesPageHtml(html, authenticatedStudentId, 1).records;
}
