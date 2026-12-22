import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { load } from 'cheerio/slim';
import {
  cleanMarksText,
  computeInternalMarksSummary,
  deriveReportState,
  extractAssessmentDetailFromTables,
  mergeComponentWithDetail,
  normalizeMarksSemester,
  normalizePublicationStatus,
  parseComponentEntryText,
  parseOptionalMarkNumber,
  parseWeightageValue,
} from '../internal_marks_helpers_core.mjs';
import type {
  AssessmentDetailView,
  EvaluationComponent,
  InternalMarksCourse,
  InternalMarksResponse,
  InternalMarksTermOption,
} from '../internal_marks_types';

export const INTERNAL_MARKS_ROUTE = 'studentinfo/studentendexamresult/getstudentinternalmarks';
export const INTERNAL_MARKS_PATH =
  '/index.php?r=studentinfo%2Fstudentendexamresult%2Fgetstudentinternalmarks';
const INTERNAL_MARKS_ROOT = 'https://newerp.kluniversity.in';

export type InternalMarksValidationReason =
  | 'HTTP_ERROR'
  | 'REDIRECT_TO_LOGIN'
  | 'FORBIDDEN_PAGE'
  | 'LOGIN_FORM_HTML'
  | 'OVERSIZE_HTML'
  | 'INVALID_CONTENT_TYPE'
  | 'TERMS_FORM_NOT_FOUND'
  | 'TABLE_NOT_FOUND'
  | 'DETAIL_TABLE_NOT_FOUND'
  | 'INVALID_DETAIL_TOKEN'
  | 'ACCOUNT_MISMATCH'
  | 'INCOMPLETE_REPORT'
  | 'TRANSPORT_ERROR';

export class InternalMarksUpstreamError extends Error {
  status: number;
  code: string;
  reason: InternalMarksValidationReason;

  constructor(
    message: string,
    status: number,
    code: string,
    reason: InternalMarksValidationReason,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.reason = reason;
  }
}

export type ParsedInternalMarksForm = {
  method: 'get' | 'post';
  action: string;
  csrfToken: string | null;
  yearFieldName: string | null;
  semesterFieldName: string | null;
  years: InternalMarksTermOption[];
  semesters: InternalMarksTermOption[];
};

const YEAR_VALUE_RE = /^[a-zA-Z0-9_-]{1,32}$/;
const YEAR_LABEL_RE = /^\d{4}\s*[-–/]\s*\d{4}$/;

function detailSecret(secretHexOverride?: string): Buffer | null {
  const candidate = secretHexOverride ?? process.env.ERP_SESSION_SECRET ?? '';
  if (!/^[a-f0-9]{64}$/i.test(candidate)) return null;
  return Buffer.from(candidate, 'hex');
}

/**
 * Strictly validate an assessment detail URL discovered directly inside the ERP Course Internals HTML.
 * Never invents routes; rejects external origins, arbitrary endpoints, credentials, and self-loops.
 */
export function safeInternalMarksDetailPathFromUrl(rawUrl: string): string | null {
  try {
    const trimmed = String(rawUrl ?? '').trim();
    if (
      !trimmed ||
      trimmed === '#' ||
      trimmed.startsWith('#') ||
      /^javascript\s*:/i.test(trimmed) ||
      /^data\s*:/i.test(trimmed) ||
      /^mailto\s*:/i.test(trimmed)
    ) {
      return null;
    }
    const parsed = new URL(trimmed, INTERNAL_MARKS_ROOT);
    if (
      parsed.origin !== INTERNAL_MARKS_ROOT ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/index.php'
    ) {
      return null;
    }
    const route = parsed.searchParams.get('r') || '';
    const allowedPrefix =
      route.startsWith('studentinfo/') || route.startsWith('examsection/');
    if (
      !allowedPrefix ||
      route === INTERNAL_MARKS_ROUTE ||
      route.includes('..') ||
      !/^[a-z0-9_/-]{8,140}$/i.test(route)
    ) {
      return null;
    }
    const path = `${parsed.pathname}${parsed.search}`;
    return path.length <= 2048 ? path : null;
  } catch {
    return null;
  }
}

type SealedInternalDetailPayload = {
  sid: string;
  cc: string;
  cn: string;
  comp: string;
  ay: string;
  sem: string;
  path: string;
  exp: number;
};

export function sealInternalMarksDetailToken(
  input: {
    studentId: string;
    courseCode: string;
    courseName: string;
    componentName: string;
    academicYear?: string;
    semester?: string;
    path: string;
    ttlMs?: number;
  },
  secretHexOverride?: string,
): string | null {
  const key = detailSecret(secretHexOverride);
  if (!key) return null;
  const safePath = safeInternalMarksDetailPathFromUrl(input.path);
  if (!safePath) return null;
  const payload: SealedInternalDetailPayload = {
    sid: input.studentId,
    cc: cleanMarksText(input.courseCode).toUpperCase(),
    cn: cleanMarksText(input.courseName),
    comp: cleanMarksText(input.componentName),
    ay: cleanMarksText(input.academicYear),
    sem: cleanMarksText(input.semester),
    path: safePath,
    exp: Date.now() + (input.ttlMs ?? 2 * 60 * 60 * 1000),
  };
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

export function openInternalMarksDetailToken(
  token: string | null | undefined,
  expectedStudentId: string,
  secretHexOverride?: string,
): {
  courseCode: string;
  courseName: string;
  componentName: string;
  academicYear: string;
  semester: string;
  path: string;
} | null {
  const key = detailSecret(secretHexOverride);
  if (!key || !token || token.length < 30 || token.length > 4096) return null;
  try {
    const bytes = Buffer.from(token, 'base64url');
    if (bytes.length < 30) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const plain = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
    const decoded = JSON.parse(plain.toString('utf8')) as Partial<SealedInternalDetailPayload>;
    if (
      !decoded ||
      decoded.sid !== expectedStudentId ||
      typeof decoded.exp !== 'number' ||
      decoded.exp < Date.now() ||
      typeof decoded.path !== 'string'
    ) {
      return null;
    }
    const safePath = safeInternalMarksDetailPathFromUrl(decoded.path);
    if (!safePath) return null;
    return {
      courseCode: cleanMarksText(decoded.cc).toUpperCase(),
      courseName: cleanMarksText(decoded.cn),
      componentName: cleanMarksText(decoded.comp),
      academicYear: cleanMarksText(decoded.ay),
      semester: cleanMarksText(decoded.sem),
      path: safePath,
    };
  } catch {
    return null;
  }
}

function assertValidStudentId(studentId: string): void {
  if (!/^\d{5,24}$/.test(studentId)) {
    throw new InternalMarksUpstreamError(
      'Invalid student session identity.',
      401,
      'UPSTREAM_LOGIN',
      'LOGIN_FORM_HTML',
    );
  }
}

function assertAuthenticatedHtmlEnvelope(html: string): ReturnType<typeof load> {
  if (!html || html.length > 2_000_000) {
    throw new InternalMarksUpstreamError(
      'ERP internal marks response was empty or too large.',
      502,
      'IM_OVERSIZE',
      'OVERSIZE_HTML',
    );
  }
  const $ = load(html, { xml: { xmlMode: false } });
  const hasLoginForm =
    $('input[name="LoginForm[password]"]').length > 0 ||
    $('form').filter((_, el) => $(el).find('input[name="LoginForm[username]"]').length > 0).length > 0;
  if (hasLoginForm) {
    throw new InternalMarksUpstreamError(
      'ERP session expired. Please sign in again.',
      401,
      'UPSTREAM_LOGIN',
      'LOGIN_FORM_HTML',
    );
  }
  const siteErrText = cleanMarksText($('.site-error').text());
  const isForbiddenHeading = $('h1,h2,h3,h4,h5')
    .toArray()
    .some((el) => /^\s*Forbidden\s*$/i.test($(el).text()));
  const fullText = cleanMarksText($('body').length > 0 ? $('body').text() : $.root().text());
  if (
    isForbiddenHeading ||
    (siteErrText && /forbidden|not allowed to perform this action/i.test(siteErrText)) ||
    /you are not allowed to perform this action/i.test(cleanMarksText(fullText.slice(0, 80_000)))
  ) {
    throw new InternalMarksUpstreamError(
      'University ERP denied access to Course Internals.',
      502,
      'IM_FORBIDDEN',
      'FORBIDDEN_PAGE',
    );
  }
  return $;
}

function isSameVerifiedRoute(actionRaw: string | undefined, rInput: string | undefined): boolean {
  if (rInput) {
    return cleanMarksText(rInput) === INTERNAL_MARKS_ROUTE;
  }
  if (!actionRaw) return true;
  try {
    const parsed = new URL(actionRaw, 'https://newerp.kluniversity.in');
    if (parsed.origin !== 'https://newerp.kluniversity.in') return false;
    const r = parsed.searchParams.get('r');
    return !r || r === INTERNAL_MARKS_ROUTE;
  } catch {
    return false;
  }
}

export function parseInternalMarksTermsHtml(html: string): ParsedInternalMarksForm {
  const $ = assertAuthenticatedHtmlEnvelope(html);
  const forms = $('form').toArray();
  const candidateForms = forms.filter((form) => {
    const el = $(form);
    if (el.find('select').length < 1) return false;
    const rInput = el.find('input[name="r"]').attr('value');
    return isSameVerifiedRoute(el.attr('action'), rInput);
  });

  if (!candidateForms.length) {
    throw new InternalMarksUpstreamError(
      'Course Internals session selector was not found in the authenticated ERP page.',
      502,
      'IM_TERMS_FORM_MISSING',
      'TERMS_FORM_NOT_FOUND',
    );
  }

  for (const formNode of candidateForms) {
    const form = $(formNode);
    let yearFieldName: string | null = null;
    let semesterFieldName: string | null = null;
    let years: InternalMarksTermOption[] = [];
    let semesters: InternalMarksTermOption[] = [];

    for (const selectNode of form.find('select').toArray()) {
      const select = $(selectNode);
      const name = cleanMarksText(select.attr('name'));
      if (!name || name.length > 100) continue;

      const options = select
        .find('option')
        .toArray()
        .map((opt) => ({
          value: cleanMarksText($(opt).attr('value') ?? $(opt).text()),
          label: cleanMarksText($(opt).text()),
        }))
        .filter((o) => YEAR_VALUE_RE.test(o.value) && o.label && !/^select\b|^choose\b|^--/i.test(o.label));

      if (!options.length || options.length > 60) continue;

      const hasYearValues =
        /year/i.test(name) || options.some((o) => YEAR_LABEL_RE.test(o.label));
      const hasSemValues =
        /sem/i.test(name) ||
        options.some((o) => /^(odd|even|term\s*3|summer)/i.test(normalizeMarksSemester(o.label)));

      if (hasYearValues && !yearFieldName) {
        yearFieldName = name;
        years = options;
      } else if (hasSemValues && !semesterFieldName) {
        semesterFieldName = name;
        semesters = options.map((o) => ({
          value: o.value,
          label: normalizeMarksSemester(o.label) || o.label,
        }));
      }
    }

    if (years.length > 0 && semesters.length > 0) {
      const rawMethod = cleanMarksText(form.attr('method')).toLowerCase();
      const method: 'get' | 'post' = rawMethod === 'post' ? 'post' : 'get';
      const csrfToken =
        form.find('input[name="_csrf"]').attr('value') ||
        $('meta[name="csrf-token"]').attr('content') ||
        null;
      return {
        method,
        action: INTERNAL_MARKS_PATH,
        csrfToken: csrfToken ? cleanMarksText(csrfToken) : null,
        yearFieldName,
        semesterFieldName,
        years,
        semesters,
      };
    }
  }

  throw new InternalMarksUpstreamError(
    'Academic year and semester options could not be read from Course Internals.',
    502,
    'IM_TERMS_FORM_MISSING',
    'TERMS_FORM_NOT_FOUND',
  );
}

function headerKind(rawHeader: string): string {
  const h = cleanMarksText(rawHeader).toLowerCase().replace(/[:*]/g, '');
  if (/^(?:#|sl\.?\s*no|s\.?\s*no|sno|serial(?:\s*no|\s*number)?)$/.test(h)) return 'serial';
  if (/^(?:university\s*id|student\s*(?:university\s*)?id|id\s*no|reg\.?\s*no|registration\s*no)$/.test(h)) return 'studentId';
  if (/^(?:academic\s*year|reg\.?\s*academic\s*year|year)$/.test(h)) return 'academicYear';
  if (/^(?:sem|semester|reg\.?\s*sem(?:ester)?)$/.test(h)) return 'semester';
  if (/^(?:course\s*code|subject\s*code|code)$/.test(h)) return 'courseCode';
  if (/^(?:course\s*name|course\s*desc|subject\s*name|course\s*title|subject)$/.test(h)) return 'courseName';
  if (/^(?:evaluation\s*components?|components?|assessments?)$/.test(h)) return 'evaluationComponents';
  if (/^(?:component\s*name|assessment\s*component|evaluation\s*type|component)$/.test(h)) return 'componentName';
  if (/^(?:assessment\s*name|sub\s*component|exam\s*name|test\s*name)$/.test(h)) return 'assessmentName';
  if (/^(?:co|course\s*outcome|outcomes?)$/.test(h)) return 'courseOutcome';
  if (/^(?:obtained(?:\s*marks)?|marks?\s*obtained|total\s*marks?|scored(?:\s*marks)?|secured(?:\s*marks)?|awarded(?:\s*marks)?|marks|score)$/.test(h)) return 'obtainedMarks';
  if (/^(?:max(?:imum)?(?:\s*marks)?|out\s*of)$/i.test(h)) return 'maximumMarks';
  if (/^(?:weightage|weight|weight\s*%|weightage\s*%)$/i.test(h)) return 'weightage';
  if (/^(?:remarks?|comments?)$/i.test(h)) return 'remarks';
  if (/^(?:status|publication\s*status|publish\s*status|result\s*status)$/i.test(h)) return 'publicationStatus';
  return h;
}

function extractInlineModalId(
  $: ReturnType<typeof load>,
  node: ReturnType<ReturnType<typeof load>>,
): string | null {
  const candidates = [node, ...node.find('a, button, span[data-target], span[data-bs-target]').toArray().map((el) => $(el))];
  for (const el of candidates) {
    for (const attr of ['data-bs-target', 'data-target', 'href']) {
      const val = cleanMarksText(el.attr(attr));
      if (/^#[a-zA-Z][\w-]{1,80}$/.test(val)) {
        return val.slice(1);
      }
    }
  }
  return null;
}

type InternalParserStats = {
  clickableTriggersFound: number;
  validLinksExtracted: number;
  rejectedLinksCount: number;
  tokensGenerated: number;
  missingLinkCount: number;
};

function discoverComponentDetailPath(
  $: ReturnType<typeof load>,
  node: ReturnType<ReturnType<typeof load>>,
): { path: string | null; hadTrigger: boolean; rejected: boolean } {
  const closestTrigger = node.closest('a, button, .crudjax3, .showModalButton, [data-url], [data-href], [data-remote], [onclick]');
  const candidates = [
    ...(closestTrigger.length > 0 ? [closestTrigger] : []),
    node,
    ...node
      .find('a, button, .crudjax3, .showModalButton, [data-url], [data-href], [data-remote], [value], [onclick]')
      .toArray()
      .map((el) => $(el)),
  ];
  let hadTrigger = false;
  let sawCandidateUrl = false;
  for (const el of candidates) {
    if (el.is('a, button, .crudjax3, .showModalButton, [data-url], [data-href], [data-remote], [onclick]')) {
      hadTrigger = true;
    }
    for (const attr of ['href', 'data-url', 'data-href', 'data-link', 'data-remote', 'value']) {
      const raw = el.attr(attr);
      if (raw) {
        hadTrigger = true;
        sawCandidateUrl = true;
        const safe = safeInternalMarksDetailPathFromUrl(raw);
        if (safe) return { path: safe, hadTrigger: true, rejected: false };
      }
    }
    const onclick = el.attr('onclick') || '';
    if (onclick) {
      hadTrigger = true;
      const match = onclick.match(/['"]((?:https:\/\/newerp\.kluniversity\.in)?\/index\.php\?[^'"]{6,1800})['"]/i);
      if (match && match[1]) {
        sawCandidateUrl = true;
        const safe = safeInternalMarksDetailPathFromUrl(match[1]);
        if (safe) return { path: safe, hadTrigger: true, rejected: false };
      }
    }
  }
  return { path: null, hadTrigger, rejected: sawCandidateUrl };
}

function attachComponentDetailTrigger(
  $: ReturnType<typeof load>,
  comp: EvaluationComponent,
  triggerNode: ReturnType<ReturnType<typeof load>>,
  meta: {
    studentId: string;
    courseCode: string;
    courseName: string;
    academicYear: string;
    semester: string;
    stats?: InternalParserStats;
  },
): EvaluationComponent {
  // 1. Check inline modal already embedded in the parent HTML document (zero extra HTTP calls).
  const modalId = extractInlineModalId($, triggerNode);
  if (modalId) {
    const modalNode = $(`#${modalId}`).first();
    if (modalNode.length > 0) {
      const parsed = extractAssessmentDetailFromScope($, modalNode, meta.studentId, {
        courseCode: meta.courseCode,
        courseName: meta.courseName,
        componentName: comp.componentName,
        academicYear: meta.academicYear,
        semester: meta.semester,
      });
      if (parsed.matched && parsed.detail) {
        if (meta.stats) {
          meta.stats.clickableTriggersFound += 1;
          meta.stats.validLinksExtracted += 1;
        }
        return mergeComponentWithDetail(
          { ...comp, hasDetailLink: false, detailToken: null },
          parsed.detail,
        );
      }
    }
  }

  // 2. Check explicit first-party ERP link discovered directly inside or wrapping this component node.
  const discovered = discoverComponentDetailPath($, triggerNode);
  if (meta.stats) {
    if (discovered.hadTrigger) meta.stats.clickableTriggersFound += 1;
    if (discovered.rejected) meta.stats.rejectedLinksCount += 1;
  }
  if (discovered.path) {
    if (meta.stats) meta.stats.validLinksExtracted += 1;
    const token = sealInternalMarksDetailToken({
      studentId: meta.studentId,
      courseCode: meta.courseCode,
      courseName: meta.courseName,
      componentName: comp.componentName,
      academicYear: meta.academicYear,
      semester: meta.semester,
      path: discovered.path,
    });
    if (token && meta.stats) meta.stats.tokensGenerated += 1;
    return {
      ...comp,
      hasDetailLink: Boolean(token),
      detailToken: token,
      detailStatus: token ? 'not_loaded' : comp.detailStatus,
    };
  }

  if (meta.stats && comp.obtainedMarks === null) {
    meta.stats.missingLinkCount += 1;
  }
  return {
    ...comp,
    hasDetailLink: false,
    detailToken: null,
  };
}

function extractInlineComponents(
  $: ReturnType<typeof load>,
  cell: ReturnType<ReturnType<typeof load>>,
  courseId: string,
  meta: {
    studentId: string;
    courseCode: string;
    courseName: string;
    academicYear: string;
    semester: string;
    stats?: InternalParserStats;
  },
): EvaluationComponent[] {
  // Prefer nested tables inside the cell when available.
  const nestedRows = cell.find('table tbody tr, table > tr').toArray();
  if (nestedRows.length > 0) {
    const nestedHeaders = cell
      .find('table thead th')
      .toArray()
      .map((th) => headerKind($(th).text()));
    const extracted: EvaluationComponent[] = [];
    nestedRows.forEach((tr, idx) => {
      const trEl = $(tr);
      const tds = trEl
        .children('td')
        .toArray()
        .map((td) => cleanMarksText($(td).text()));
      if (!tds.length || tds.every((x) => !x)) return;
      if (nestedHeaders.length >= 2) {
        const idxOf = (k: string) => nestedHeaders.indexOf(k);
        const nameVal =
          (idxOf('componentName') >= 0 ? tds[idxOf('componentName')] : '') ||
          (idxOf('evaluationComponents') >= 0 ? tds[idxOf('evaluationComponents')] : '') ||
          tds[0] ||
          '';
        if (!nameVal) return;
        const obtRaw = idxOf('obtainedMarks') >= 0 ? tds[idxOf('obtainedMarks')] : '';
        const maxRaw = idxOf('maximumMarks') >= 0 ? tds[idxOf('maximumMarks')] : '';
        const wtRaw = idxOf('weightage') >= 0 ? tds[idxOf('weightage')] : '';
        const remRaw = idxOf('remarks') >= 0 ? tds[idxOf('remarks')] : '';
        const stRaw = idxOf('publicationStatus') >= 0 ? tds[idxOf('publicationStatus')] : '';
        const coRaw = idxOf('courseOutcome') >= 0 ? tds[idxOf('courseOutcome')] : '';
        const assessRaw = idxOf('assessmentName') >= 0 ? tds[idxOf('assessmentName')] : '';
        const obtainedMarks = parseOptionalMarkNumber(obtRaw);
        const maximumMarks = parseOptionalMarkNumber(maxRaw);
        const wt = parseWeightageValue(wtRaw);
        const st = normalizePublicationStatus(stRaw, obtainedMarks);
        extracted.push(
          attachComponentDetailTrigger(
            $,
            {
              id: `${courseId}-comp-${idx + 1}`,
              componentName: nameVal,
              assessmentName: assessRaw || null,
              courseOutcome: coRaw || null,
              obtainedMarks,
              maximumMarks,
              weightage: wt.weightage,
              weightageRaw: wt.weightageRaw,
              remarks: remRaw || null,
              publicationStatus: st.status,
              rawStatus: st.rawStatus,
            },
            trEl,
            meta,
          ),
        );
      } else {
        const parsed = parseComponentEntryText(tds.join(' - '), idx, courseId);
        if (parsed) extracted.push(attachComponentDetailTrigger($, parsed, trEl, meta));
      }
    });
    if (extracted.length > 0) return extracted;
  }

  // Extract structured list items, links, buttons, badges, chips, divs, or <br>-separated lines cleanly.
  const listNodes = cell
    .find('li, a, button, .badge, .label, .chip, .at-comp-item, div, p')
    .toArray()
    .filter((node) => {
      const el = $(node);
      if (!el.is('a, button') && el.parents('a, button').length > 0) {
        return false;
      }
      if (el.is('a, button')) {
        return el.find('a, button').length === 0;
      }
      return el.children('li, a, button, .badge, .label, div, p').length === 0;
    })
    .filter((node) => Boolean(cleanMarksText($(node).text())));

  if (listNodes.length > 0) {
    const out: EvaluationComponent[] = [];
    listNodes.forEach((node, idx) => {
      const nodeEl = $(node);
      const parsed = parseComponentEntryText(cleanMarksText(nodeEl.text()), idx, courseId);
      if (parsed) {
        out.push(attachComponentDetailTrigger($, parsed, nodeEl, meta));
      }
    });
    if (out.length > 0) return out;
  }

  // Split by <br> or newlines if plain text cell.
  const rawHtml = cell.html() || '';
  const brSplit = rawHtml
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:li|p|div|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .split(/\n|;/)
    .map((part) => cleanMarksText(part))
    .filter(Boolean);

  const out: EvaluationComponent[] = [];
  brSplit.forEach((txt, idx) => {
    const parsed = parseComponentEntryText(txt, idx, courseId);
    if (parsed) out.push(attachComponentDetailTrigger($, parsed, cell, meta));
  });
  return out;
}

export function parseInternalMarksHtml(
  html: string,
  authenticatedStudentId: string,
  selectedTerm: { academicYear?: string; semester?: string } = {},
): InternalMarksResponse {
  assertValidStudentId(authenticatedStudentId);
  const $ = assertAuthenticatedHtmlEnvelope(html);

  const tables = $('table').toArray();
  let matchedTable: ReturnType<ReturnType<typeof load>> | null = null;
  let headers: string[] = [];

  for (const tbl of tables) {
    const table = $(tbl);
    // Avoid selecting nested component tables as the primary report table.
    if (table.parents('table').length > 0) continue;
    let ths = table
      .find('thead tr')
      .last()
      .find('th, td')
      .toArray()
      .map((cell) => headerKind($(cell).text()));
    if (!ths.length) {
      ths = table
        .find('tr')
        .first()
        .find('th')
        .toArray()
        .map((cell) => headerKind($(cell).text()));
    }
    const hasCourseCode = ths.includes('courseCode');
    const hasCourseName = ths.includes('courseName');
    const hasComponents =
      ths.includes('evaluationComponents') ||
      ths.includes('componentName') ||
      ths.includes('assessmentName');

    if (hasCourseCode && hasCourseName && hasComponents) {
      matchedTable = table;
      headers = ths;
      break;
    }
  }

  const bodyText = cleanMarksText($('body').length > 0 ? $('body').text() : $.root().text());
  const defaultYear = cleanMarksText(selectedTerm.academicYear);
  const defaultSem = normalizeMarksSemester(selectedTerm.semester);

  if (!matchedTable) {
    // Only return confirmed empty state if the ERP explicitly displays a results container with "No results found."
    const gridEmpty = $('.grid-view, #p0, .card-body, .table-responsive')
      .toArray()
      .some((el) => /no results found|no records found|no internal marks found/i.test(cleanMarksText($(el).text())));
    if (gridEmpty && !/not allowed/i.test(bodyText)) {
      const emptyCourses: InternalMarksCourse[] = [];
      return {
        source: 'erp',
        upstreamVerified: true,
        reportState: 'empty',
        incomplete: false,
        academicYear: defaultYear,
        semester: defaultSem,
        availableYears: defaultYear ? [defaultYear] : [],
        availableSemesters: defaultSem ? [defaultSem] : [],
        availableComponents: [],
        hasPublicationStatuses: false,
        courses: emptyCourses,
        summary: computeInternalMarksSummary(emptyCourses),
      };
    }

    throw new InternalMarksUpstreamError(
      'Course Internals table could not be located in the ERP response.',
      502,
      'IM_TABLE_MISSING',
      'TABLE_NOT_FOUND',
    );
  }

  const col = (kind: string) => headers.indexOf(kind);
  const rows = matchedTable.children('tbody').children('tr').toArray();
  const effectiveRows = rows.length > 0 ? rows : matchedTable.children('tr').slice(1).toArray();

  // Check explicit Yii GridView empty row (<td colspan="N">No results found.</td>)
  if (
    effectiveRows.length === 1 &&
    $(effectiveRows[0]).find('td[colspan]').length > 0 &&
    /no results found|no records found/i.test(cleanMarksText($(effectiveRows[0]).text()))
  ) {
    const emptyCourses: InternalMarksCourse[] = [];
    return {
      source: 'erp',
      upstreamVerified: true,
      reportState: 'empty',
      incomplete: false,
      academicYear: defaultYear,
      semester: defaultSem,
      availableYears: defaultYear ? [defaultYear] : [],
      availableSemesters: defaultSem ? [defaultSem] : [],
      availableComponents: [],
      hasPublicationStatuses: false,
      courses: emptyCourses,
      summary: computeInternalMarksSummary(emptyCourses),
    };
  }

  const courseMap = new Map<string, InternalMarksCourse>();
  let lastCourse: InternalMarksCourse | null = null;
  let incomplete = false;
  let hasPublicationStatuses = false;
  const stats: InternalParserStats = {
    clickableTriggersFound: 0,
    validLinksExtracted: 0,
    rejectedLinksCount: 0,
    tokensGenerated: 0,
    missingLinkCount: 0,
  };

  const isExpandedMode = col('componentName') >= 0 || col('assessmentName') >= 0;

  for (let rowIdx = 0; rowIdx < effectiveRows.length; rowIdx += 1) {
    const tr = $(effectiveRows[rowIdx]);
    const cells = tr.children('td').toArray();
    if (!cells.length) continue;
    const texts = cells.map((td) => cleanMarksText($(td).text()));
    if (texts.every((t) => !t)) continue;

    // Verify optional identity cell matches authenticated student ID.
    if (col('studentId') >= 0 && texts.length === headers.length) {
      const rowStudentId = texts[col('studentId')];
      if (rowStudentId && rowStudentId !== authenticatedStudentId) {
        throw new InternalMarksUpstreamError(
          'Internal marks data belongs to another student account.',
          403,
          'UPSTREAM_ACCOUNT_MISMATCH',
          'ACCOUNT_MISMATCH',
        );
      }
    }

    // Handle rowspan continuation rows when full column count isn't repeated.
    if (texts.length < headers.length && isExpandedMode && lastCourse) {
      const offset = headers.length - texts.length;
      const getShifted = (kind: string) => {
        const idx = col(kind) - offset;
        return idx >= 0 && idx < texts.length ? texts[idx] : '';
      };
      const compName = getShifted('componentName') || getShifted('assessmentName');
      if (compName) {
        const obt = parseOptionalMarkNumber(getShifted('obtainedMarks'));
        const max = parseOptionalMarkNumber(getShifted('maximumMarks'));
        const wt = parseWeightageValue(getShifted('weightage'));
        const rem = cleanMarksText(getShifted('remarks')) || null;
        const stRaw = getShifted('publicationStatus');
        if (stRaw) hasPublicationStatuses = true;
        const st = normalizePublicationStatus(stRaw, obt);
        const compCell =
          col('componentName') >= 0 && cells[col('componentName') - offset]
            ? $(cells[col('componentName') - offset])
            : tr;
        lastCourse.evaluationComponents.push(
          attachComponentDetailTrigger(
            $,
            {
              id: `${lastCourse.id}-comp-${lastCourse.evaluationComponents.length + 1}`,
              componentName: compName,
              assessmentName: getShifted('assessmentName') || null,
              courseOutcome: getShifted('courseOutcome') || null,
              obtainedMarks: obt,
              maximumMarks: max,
              weightage: wt.weightage,
              weightageRaw: wt.weightageRaw,
              remarks: rem,
              publicationStatus: st.status,
              rawStatus: st.rawStatus,
            },
            compCell,
            {
              studentId: authenticatedStudentId,
              courseCode: lastCourse.courseCode,
              courseName: lastCourse.courseName,
              academicYear: lastCourse.academicYear,
              semester: lastCourse.semester,
              stats,
            },
          ),
        );
        continue;
      }
      incomplete = true;
      continue;
    }

    const codeIdx = col('courseCode');
    const nameIdx = col('courseName');
    const courseCode = cleanMarksText(texts[codeIdx] || '');
    const courseName = cleanMarksText(texts[nameIdx] || '');
    if (!courseCode || !courseName) {
      incomplete = true;
      continue;
    }

    const academicYear = cleanMarksText((col('academicYear') >= 0 ? texts[col('academicYear')] : '') || defaultYear);
    const semester = normalizeMarksSemester((col('semester') >= 0 ? texts[col('semester')] : '') || defaultSem);
    const serialNo = col('serial') >= 0 ? cleanMarksText(texts[col('serial')]) || null : null;
    const courseKey = `${academicYear}|${semester}|${courseCode.toUpperCase()}`;

    let course = courseMap.get(courseKey);
    if (!course) {
      course = {
        id: `im-${courseMap.size + 1}-${courseCode.toUpperCase()}`,
        serialNo,
        courseCode: courseCode.toUpperCase(),
        courseName,
        academicYear,
        semester,
        evaluationComponents: [],
      };
      courseMap.set(courseKey, course);
    }
    lastCourse = course;

    if (col('evaluationComponents') >= 0 && cells[col('evaluationComponents')]) {
      const parsedComps = extractInlineComponents(
        $,
        $(cells[col('evaluationComponents')]),
        course.id,
        {
          studentId: authenticatedStudentId,
          courseCode: course.courseCode,
          courseName: course.courseName,
          academicYear: course.academicYear,
          semester: course.semester,
          stats,
        },
      );
      for (const comp of parsedComps) {
        if (comp.rawStatus) hasPublicationStatuses = true;
        course.evaluationComponents.push({
          ...comp,
          id: `${course.id}-comp-${course.evaluationComponents.length + 1}`,
        });
      }
    } else if (isExpandedMode) {
      const compName = cleanMarksText(
        (col('componentName') >= 0 ? texts[col('componentName')] : '') ||
          (col('assessmentName') >= 0 ? texts[col('assessmentName')] : ''),
      );
      if (compName) {
        const obt = parseOptionalMarkNumber(col('obtainedMarks') >= 0 ? texts[col('obtainedMarks')] : '');
        const max = parseOptionalMarkNumber(col('maximumMarks') >= 0 ? texts[col('maximumMarks')] : '');
        const wt = parseWeightageValue(col('weightage') >= 0 ? texts[col('weightage')] : '');
        const rem = col('remarks') >= 0 ? cleanMarksText(texts[col('remarks')]) || null : null;
        const stRaw = col('publicationStatus') >= 0 ? texts[col('publicationStatus')] : '';
        if (stRaw) hasPublicationStatuses = true;
        const st = normalizePublicationStatus(stRaw, obt);
        const compIdx = col('componentName') >= 0 ? col('componentName') : col('assessmentName');
        const compCell = compIdx >= 0 && cells[compIdx] ? $(cells[compIdx]) : tr;
        course.evaluationComponents.push(
          attachComponentDetailTrigger(
            $,
            {
              id: `${course.id}-comp-${course.evaluationComponents.length + 1}`,
              componentName: compName,
              assessmentName:
                col('componentName') >= 0 && col('assessmentName') >= 0
                  ? cleanMarksText(texts[col('assessmentName')]) || null
                  : null,
              courseOutcome: col('courseOutcome') >= 0 ? cleanMarksText(texts[col('courseOutcome')]) || null : null,
              obtainedMarks: obt,
              maximumMarks: max,
              weightage: wt.weightage,
              weightageRaw: wt.weightageRaw,
              remarks: rem,
              publicationStatus: st.status,
              rawStatus: st.rawStatus,
            },
            compCell,
            {
              studentId: authenticatedStudentId,
              courseCode: course.courseCode,
              courseName: course.courseName,
              academicYear: course.academicYear,
              semester: course.semester,
              stats,
            },
          ),
        );
      }
    }
  }

  const courses = [...courseMap.values()];
  const availableYears = [...new Set(courses.map((c) => c.academicYear).filter(Boolean))];
  const availableSemesters = [...new Set(courses.map((c) => c.semester).filter(Boolean))];
  const availableComponents = [
    ...new Set(courses.flatMap((c) => c.evaluationComponents.map((comp) => comp.componentName)).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));

  const explicitNotPublished =
    courses.length > 0 &&
    /marks\s*(?:are\s*)?not\s*(?:yet\s*)?published|not\s*published\s*yet/i.test(bodyText);

  const reportState = explicitNotPublished
    ? 'not_published'
    : deriveReportState(courses, { confirmedEmpty: false, incomplete });

  const resolvedAcademicYear = defaultYear || availableYears[0] || '';
  const resolvedSemester = defaultSem || availableSemesters[0] || '';
  const componentsDiscovered = courses.reduce((sum, c) => sum + c.evaluationComponents.length, 0);
  const reasonCodes: string[] = [];
  if (stats.missingLinkCount > 0) reasonCodes.push('IM_LINK_NOT_FOUND');
  if (stats.rejectedLinksCount > 0) reasonCodes.push('IM_LINK_REJECTED');
  if (stats.validLinksExtracted > stats.tokensGenerated) reasonCodes.push('IM_TOKEN_GENERATION_FAILED');
  if (explicitNotPublished) reasonCodes.push('IM_MARKS_NOT_PUBLISHED');

  return {
    source: 'erp',
    upstreamVerified: true,
    reportState,
    incomplete,
    academicYear: resolvedAcademicYear,
    semester: resolvedSemester,
    availableYears,
    availableSemesters,
    availableComponents,
    hasPublicationStatuses: hasPublicationStatuses || courses.some((c) => c.evaluationComponents.length > 0),
    courses,
    summary: computeInternalMarksSummary(courses),
    ...(process.env.NODE_ENV !== 'production'
      ? {
          diagnostics: {
            coursesDiscovered: courses.length,
            componentsDiscovered,
            clickableTriggersFound: stats.clickableTriggersFound,
            validLinksExtracted: stats.validLinksExtracted,
            rejectedLinksCount: stats.rejectedLinksCount,
            tokensGenerated: stats.tokensGenerated,
            requestedYear: defaultYear || undefined,
            requestedSemester: defaultSem || undefined,
            returnedYear: availableYears[0] || resolvedAcademicYear || undefined,
            returnedSemester: availableSemesters[0] || resolvedSemester || undefined,
            semesterMismatch: Boolean(
              (defaultYear && availableYears.length > 0 && !availableYears.includes(defaultYear)) ||
                (defaultSem && availableSemesters.length > 0 && !availableSemesters.includes(defaultSem)),
            ),
            reasonCodes,
          },
        }
      : {}),
  };
}

function extractAssessmentDetailFromScope(
  $: ReturnType<typeof load>,
  scope: ReturnType<ReturnType<typeof load>>,
  authenticatedStudentId: string,
  context: {
    courseCode?: string;
    courseName?: string;
    componentName?: string;
    academicYear?: string;
    semester?: string;
  } = {},
) {
  const kvPairs: Array<{ label: string; value: string }> = [];

  for (const tbl of scope.find('table').toArray()) {
    const table = $(tbl);
    for (const tr of table.find('tr').toArray()) {
      const ths = $(tr).children('th').toArray();
      const tds = $(tr).children('td').toArray();
      if (ths.length === 1 && tds.length === 1) {
        kvPairs.push({
          label: cleanMarksText($(ths[0]).text()),
          value: cleanMarksText($(tds[0]).text()),
        });
      } else if (ths.length === 0 && tds.length === 2) {
        const labelCandidate = cleanMarksText($(tds[0]).text());
        if (
          /^(?:course\s*code|course\s*desc|course\s*name|component(?:\s*name)?|assessment(?:\s*name)?|remarks?|max(?:imum)?\s*marks?|weight(?:age)?|total\s*marks?|obtained\s*marks?|university\s*id|student\s*id)\s*:?$/i.test(
            labelCandidate,
          )
        ) {
          kvPairs.push({
            label: labelCandidate,
            value: cleanMarksText($(tds[1]).text()),
          });
        }
      }
    }
  }

  for (const dt of scope.find('dt').toArray()) {
    const dd = $(dt).next('dd');
    if (dd.length > 0) {
      kvPairs.push({
        label: cleanMarksText($(dt).text()),
        value: cleanMarksText(dd.text()),
      });
    }
  }

  // Extract inline label-value spans/paragraphs such as "<strong>Coursecode:</strong> 24CS3101"
  for (const node of scope.find('p, li, div.detail-item, span.detail-item').toArray()) {
    if ($(node).children('table').length > 0) continue;
    const text = cleanMarksText($(node).text());
    const match = text.match(
      /^(Course\s*code|Course\s*desc|Course\s*Name|Remarks|Max\s*Marks?|Weight(?:age)?|Total\s*Marks?|University\s*ID|Student\s*ID|Component)\s*[:\-]\s*(.+)$/i,
    );
    if (match) {
      kvPairs.push({
        label: cleanMarksText(match[1]),
        value: cleanMarksText(match[2]),
      });
    }
  }

  const tables = scope
    .find('table')
    .toArray()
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
            .map((cell) => cleanMarksText($(cell).text()))
        : [];
      const bodyRows = table
        .children('tbody')
        .children('tr')
        .toArray()
        .filter((r) => r !== headerTr)
        .map((r) => ({
          cells: $(r)
            .children('td, th')
            .toArray()
            .map((c) => cleanMarksText($(c).text())),
          isFooterLike: false,
        }));
      const directRows =
        bodyRows.length > 0
          ? bodyRows
          : table
              .children('tr')
              .toArray()
              .filter((r) => r !== headerTr)
              .map((r) => ({
                cells: $(r)
                  .children('td, th')
                  .toArray()
                  .map((c) => cleanMarksText($(c).text())),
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
            .map((c) => cleanMarksText($(c).text())),
          isFooterLike: true,
        }));
      return {
        headers,
        rows: [...directRows, ...footRows],
      };
    });

  const extracted = extractAssessmentDetailFromTables({
    kvPairs,
    tables,
    bodyText: cleanMarksText(scope.text()),
    context: {
      ...context,
      source: 'erp',
      upstreamVerified: true,
    },
  });

  if (extracted.detectedStudentId && extracted.detectedStudentId !== authenticatedStudentId) {
    throw new InternalMarksUpstreamError(
      'Assessment detail data belongs to another student account.',
      403,
      'UPSTREAM_ACCOUNT_MISMATCH',
      'ACCOUNT_MISMATCH',
    );
  }

  return extracted;
}

/**
 * Parse an authenticated ERP assessment detail popup response once using cheerio/slim.
 */
export function parseAssessmentDetailHtml(
  html: string,
  authenticatedStudentId: string,
  context: {
    courseCode?: string;
    courseName?: string;
    componentName?: string;
    academicYear?: string;
    semester?: string;
  } = {},
): AssessmentDetailView {
  assertValidStudentId(authenticatedStudentId);
  const $ = assertAuthenticatedHtmlEnvelope(html);
  const modalBody = $('.modal-body').first();
  const bodyNode = $('body').first();
  const scope = (
    modalBody.length > 0 ? modalBody : bodyNode.length > 0 ? bodyNode : $.root()
  ) as ReturnType<ReturnType<typeof load>>;
  const extracted = extractAssessmentDetailFromScope($, scope, authenticatedStudentId, context);

  const scopeText = cleanMarksText(scope.text());
  const isKnownDetailContainer =
    $('.exam-student-course-internal-summative-qp-wise-marks-info-index, .exam-student-course-internal-formative-co-wise-marks-info-index, #w0, .grid-view, h4.redflag')
      .length > 0;
  if (
    !extracted.matched &&
    isKnownDetailContainer &&
    /no\s+results?\s+found|no\s+records?\s+found/i.test(scopeText)
  ) {
    return {
      source: 'erp',
      upstreamVerified: true,
      detailState: 'not_published',
      courseCode: cleanMarksText(context.courseCode).toUpperCase(),
      courseName: cleanMarksText(context.courseName),
      componentName: cleanMarksText(context.componentName),
      academicYear: context.academicYear || null,
      semester: context.semester || null,
      obtainedMarks: null,
      maximumMarks: null,
      questions: [],
      statusMessage: 'Not published yet.',
    };
  }

  if (!extracted.matched || !extracted.detail) {
    throw new InternalMarksUpstreamError(
      'Assessment detail popup structure was not found in the ERP response.',
      502,
      'IM_DETAIL_MISSING',
      'DETAIL_TABLE_NOT_FOUND',
    );
  }
  return extracted.detail;
}
