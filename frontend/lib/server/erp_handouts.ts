import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { load } from 'cheerio/slim';
import {
  cleanHandoutText,
  normalizeHandoutSemester,
  parseHandoutSyllabus,
  type HandoutCourseItem,
  type HandoutCourseOutcome,
  type HandoutDeliveryPlan,
  type HandoutDeliverySessionDetail,
  type HandoutDetail,
  type HandoutEvaluationItem,
  type HandoutFacultyMember,
  type HandoutOutcomeIndicator,
  type HandoutProgramOutcome,
  type HandoutTermOption,
} from '../handouts_helpers_core.mjs';

export const HANDOUTS_ROUTE =
  'studentinfo/studentcoursemappingmasterinfoview/getstudentcourseshandouts';
export const HANDOUTS_PATH =
  '/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Fgetstudentcourseshandouts';
export const HANDOUTS_LIST_POST_PATH =
  '/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Fgetstudentcourseshandoutsbyid';
export const HANDOUT_DETAIL_ROUTE =
  'studentinfo/studentcoursemappingmasterinfoview/viewhandout';

const HANDOUTS_ROOT = 'https://newerp.kluniversity.in';

export class HandoutsUpstreamError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type ParsedHandoutsForm = {
  csrfToken: string | null;
  yearFieldName: string;
  semesterFieldName: string;
  years: HandoutTermOption[];
  semesters: HandoutTermOption[];
};

const OPTION_VALUE_RE = /^[a-zA-Z0-9_-]{1,32}$/;
const YEAR_LABEL_RE = /^\d{4}\s*[-–/]\s*\d{4}$/;

function handoutSecret(secretHexOverride?: string): Buffer | null {
  const candidate = secretHexOverride ?? process.env.ERP_SESSION_SECRET ?? '';
  if (!/^[a-f0-9]{64}$/i.test(candidate)) return null;
  return Buffer.from(candidate, 'hex');
}

function assertValidStudentId(studentId: string): void {
  if (!/^\d{5,24}$/.test(studentId)) {
    throw new HandoutsUpstreamError('Invalid student session identity.', 401, 'UPSTREAM_LOGIN');
  }
}

function assertAuthenticatedHtml(html: string): ReturnType<typeof load> {
  if (!html || typeof html !== 'string' || !html.trim() || html.length > 3_500_000) {
    throw new HandoutsUpstreamError(
      'Course Handouts response from ERP was empty or exceeded size limits.',
      502,
      'HANDOUTS_INVALID_HTML',
    );
  }
  const $ = load(html, { xml: { xmlMode: false } });
  const hasLoginForm =
    $('input[name="LoginForm[password]"]').length > 0 ||
    $('form').filter((_, el) => $(el).find('input[name="LoginForm[username]"]').length > 0).length > 0;
  if (hasLoginForm) {
    throw new HandoutsUpstreamError(
      'ERP session expired. Please sign in again.',
      401,
      'UPSTREAM_LOGIN',
    );
  }
  const rootText = cleanHandoutText(
    ($('body').length > 0 ? $('body').text() : $.root().text()).slice(0, 80_000),
  );
  const forbiddenHeading = $('h1,h2,h3,h4,h5')
    .toArray()
    .some((el) => /^\s*Forbidden\s*$/i.test($(el).text()));
  if (forbiddenHeading || /you are not allowed to perform this action/i.test(rootText)) {
    throw new HandoutsUpstreamError(
      'University ERP denied access to Course Handouts.',
      403,
      'HANDOUTS_FORBIDDEN',
    );
  }
  return $;
}

/**
 * Strictly validates a verified `viewhandout` path extracted from ERP Course Handouts HTML,
 * preserving raw Yii percent-encoding in encrypted `id` tokens.
 */
export function safeHandoutDetailPathFromUrl(rawUrl: string): string | null {
  try {
    const trimmed = String(rawUrl ?? '').trim();
    if (
      !trimmed ||
      trimmed === '#' ||
      trimmed.startsWith('#') ||
      /^(?:javascript|data|mailto)\s*:/i.test(trimmed)
    ) {
      return null;
    }
    const parsed = new URL(trimmed, HANDOUTS_ROOT);
    if (
      parsed.origin !== HANDOUTS_ROOT ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/index.php'
    ) {
      return null;
    }
    const route = parsed.searchParams.get('r') || '';
    const idParam = parsed.searchParams.get('id') || '';
    if (route !== HANDOUT_DETAIL_ROUTE || !idParam.trim()) {
      return null;
    }
    const path = `${parsed.pathname}${parsed.search}`;
    return path.length <= 700 ? path : null;
  } catch {
    return null;
  }
}

type SealedHandoutPayload = {
  sid: string;
  cc: string;
  cn: string;
  ay: string;
  sem: string;
  path: string;
  exp: number;
};

export function sealHandoutToken(
  input: {
    studentId: string;
    courseCode: string;
    courseName: string;
    academicYear: string;
    semester: string;
    path: string;
    ttlMs?: number;
  },
  secretHexOverride?: string,
): string | null {
  const key = handoutSecret(secretHexOverride);
  const safePath = safeHandoutDetailPathFromUrl(input.path);
  if (!key || !safePath) return null;
  const payload: SealedHandoutPayload = {
    sid: input.studentId,
    cc: cleanHandoutText(input.courseCode).toUpperCase(),
    cn: cleanHandoutText(input.courseName),
    ay: cleanHandoutText(input.academicYear),
    sem: cleanHandoutText(input.semester),
    path: safePath,
    exp: Date.now() + (input.ttlMs ?? 2 * 60 * 60 * 1000),
  };
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

export function openHandoutToken(
  token: string | null | undefined,
  expectedStudentId: string,
  secretHexOverride?: string,
): {
  courseCode: string;
  courseName: string;
  academicYear: string;
  semester: string;
  path: string;
} | null {
  const key = handoutSecret(secretHexOverride);
  if (!key || !token || token.length < 30 || token.length > 2600) return null;
  try {
    const bytes = Buffer.from(token, 'base64url');
    if (bytes.length < 30) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const plain = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
    const decoded = JSON.parse(plain.toString('utf8')) as Partial<SealedHandoutPayload>;
    if (
      !decoded ||
      decoded.sid !== expectedStudentId ||
      typeof decoded.exp !== 'number' ||
      decoded.exp < Date.now() ||
      typeof decoded.path !== 'string'
    ) {
      return null;
    }
    const safePath = safeHandoutDetailPathFromUrl(decoded.path);
    if (!safePath) return null;
    return {
      courseCode: cleanHandoutText(decoded.cc).toUpperCase(),
      courseName: cleanHandoutText(decoded.cn),
      academicYear: cleanHandoutText(decoded.ay),
      semester: cleanHandoutText(decoded.sem),
      path: safePath,
    };
  } catch {
    return null;
  }
}

export function parseHandoutsFormHtml(html: string): ParsedHandoutsForm {
  const $ = assertAuthenticatedHtml(html);
  const forms = $('form').toArray();
  const globalCsrf = cleanHandoutText($('meta[name="csrf-token"]').attr('content')) || null;

  for (const formNode of forms) {
    const form = $(formNode);
    const selects = form.find('select').toArray();
    if (selects.length < 2) continue;

    let yearFieldName = '';
    let semesterFieldName = '';
    let years: HandoutTermOption[] = [];
    let semesters: HandoutTermOption[] = [];

    for (const selNode of selects) {
      const select = $(selNode);
      const name = cleanHandoutText(select.attr('name'));
      if (!name || name.length > 100) continue;

      const options: HandoutTermOption[] = select
        .find('option')
        .toArray()
        .map((opt) => ({
          value: cleanHandoutText($(opt).attr('value') ?? $(opt).text()),
          label: cleanHandoutText($(opt).text()),
          selected: Boolean($(opt).attr('selected') !== undefined),
        }))
        .filter(
          (o) =>
            OPTION_VALUE_RE.test(o.value) &&
            o.label &&
            !/^(?:select|choose|--)/i.test(o.label),
        );

      if (options.length === 0 || options.length > 60) continue;

      const isYear =
        /academicyear|year/i.test(name) || options.some((o) => YEAR_LABEL_RE.test(o.label));
      const isSem =
        /semester|sem/i.test(name) ||
        options.some((o) => /^(odd|even|term\s*3|summer)/i.test(normalizeHandoutSemester(o.label)));

      if (isYear && !yearFieldName) {
        yearFieldName = name;
        years = options;
      } else if (isSem && !semesterFieldName) {
        semesterFieldName = name;
        semesters = options.map((o) => ({
          value: o.value,
          label: normalizeHandoutSemester(o.label) || o.label,
          selected: o.selected,
        }));
      }
    }

    if (years.length > 0 && semesters.length > 0) {
      const formCsrf = cleanHandoutText(form.find('input[name="_csrf"]').attr('value')) || null;
      return {
        csrfToken: formCsrf || globalCsrf,
        yearFieldName,
        semesterFieldName,
        years,
        semesters,
      };
    }
  }

  throw new HandoutsUpstreamError(
    'Course Handouts term selector form could not be found in ERP response.',
    502,
    'HANDOUTS_FORM_MISSING',
  );
}

function normalizeListHeader(raw: string): string {
  const h = cleanHandoutText(raw).toLowerCase().replace(/[:*]/g, '');
  if (/^(?:#|s\.?\s*no|sno|sl\.?\s*no)$/.test(h)) return 'serial';
  if (/^(?:course\s*code|coursecode)$/.test(h)) return 'courseCode';
  if (/^(?:course\s*desc|coursedesc|course\s*name|course\s*title)$/.test(h)) return 'courseName';
  if (/^(?:off?er(?:r)?ing\s*year|academic\s*year|year)$/.test(h)) return 'academicYear';
  if (/^(?:sem|semester)$/.test(h)) return 'semester';
  if (/^(?:off?er(?:e)?d\s*by|department|dept)$/.test(h)) return 'offeredBy';
  return h;
}

export function parseHandoutsListHtml(
  html: string,
  authenticatedStudentId: string,
  selectedTerm: { academicYear?: string; semester?: string } = {},
  secretHexOverride?: string,
): HandoutCourseItem[] {
  assertValidStudentId(authenticatedStudentId);
  const $ = assertAuthenticatedHtml(html);

  const tables = $('table').toArray();
  let targetTable: ReturnType<ReturnType<typeof load>> | null = null;
  let headers: string[] = [];

  for (const tbl of tables) {
    const t = $(tbl);
    if (t.parents('table').length > 0) continue;
    let ths = t
      .find('thead tr')
      .last()
      .find('th, td')
      .toArray()
      .map((cell) => normalizeListHeader($(cell).text()));
    if (ths.length === 0) {
      ths = t
        .find('tr')
        .first()
        .find('th')
        .toArray()
        .map((cell) => normalizeListHeader($(cell).text()));
    }
    if (ths.includes('courseCode') && ths.includes('courseName')) {
      targetTable = t;
      headers = ths;
      break;
    }
  }

  const rootText = cleanHandoutText($('body').length > 0 ? $('body').text() : $.root().text());
  if (!targetTable) {
    if (
      $('.grid-view, #w0, .course-program-catalog-info-view-index').length > 0 &&
      /no\s+results?\s+found|no\s+records?\s+found/i.test(rootText)
    ) {
      return [];
    }
    throw new HandoutsUpstreamError(
      'Course Handouts list table could not be located in ERP response.',
      502,
      'HANDOUTS_TABLE_MISSING',
    );
  }

  const idx = (k: string) => headers.indexOf(k);
  const rows = targetTable.children('tbody').children('tr').toArray();
  const effectiveRows = rows.length > 0 ? rows : targetTable.children('tr').slice(1).toArray();

  if (
    effectiveRows.length === 1 &&
    $(effectiveRows[0]).find('td[colspan]').length > 0 &&
    /no\s+results?\s+found|no\s+records?\s+found/i.test(cleanHandoutText($(effectiveRows[0]).text()))
  ) {
    return [];
  }

  const seen = new Set<string>();
  const courses: HandoutCourseItem[] = [];

  for (const rowEl of effectiveRows) {
    const tr = $(rowEl);
    const tds = tr.children('td').toArray();
    if (tds.length === 0) continue;

    const code = cleanHandoutText(idx('courseCode') >= 0 ? $(tds[idx('courseCode')]).text() : '').toUpperCase();
    const name = cleanHandoutText(idx('courseName') >= 0 ? $(tds[idx('courseName')]).text() : '');
    if (!code || !name) continue;

    const ay = cleanHandoutText(
      (idx('academicYear') >= 0 ? $(tds[idx('academicYear')]).text() : '') || selectedTerm.academicYear,
    );
    const sem = normalizeHandoutSemester(
      (idx('semester') >= 0 ? $(tds[idx('semester')]).text() : '') || selectedTerm.semester,
    );
    const offeredBy = cleanHandoutText(idx('offeredBy') >= 0 ? $(tds[idx('offeredBy')]).text() : '');
    const serialNo = idx('serial') >= 0 ? cleanHandoutText($(tds[idx('serial')]).text()) || null : null;

    let rawHref = '';
    tr.find('a, button[data-url], [data-href]').each((_, el) => {
      const candidate =
        $(el).attr('href') || $(el).attr('data-url') || $(el).attr('data-href') || $(el).attr('value') || '';
      if (safeHandoutDetailPathFromUrl(candidate)) {
        rawHref = candidate;
        return false;
      }
    });

    const token = rawHref
      ? sealHandoutToken(
          {
            studentId: authenticatedStudentId,
            courseCode: code,
            courseName: name,
            academicYear: ay,
            semester: sem,
            path: rawHref,
          },
          secretHexOverride,
        )
      : null;

    const key = `${ay}|${sem}|${code}`;
    if (seen.has(key)) continue;
    seen.add(key);

    courses.push({
      id: `ho-${courses.length + 1}-${code}`,
      serialNo,
      courseCode: code,
      courseName: name,
      academicYear: ay,
      semester: sem,
      offeredBy,
      hasDetailLink: Boolean(token),
      detailToken: token,
    });
  }

  return courses;
}

function stripLeadingColon(value: string): string {
  return cleanHandoutText(value).replace(/^[:\-\s]+/, '').trim();
}

function readTableMatrix(
  $: ReturnType<typeof load>,
  table: ReturnType<ReturnType<typeof load>>,
): { columns: string[]; rows: string[][] } {
  const theadTrs = table.children('thead').children('tr').toArray();
  const headerRows =
    theadTrs.length > 0 ? theadTrs : table.find('tr').first().toArray();
  let columns: string[] = [];

  if (headerRows.length === 1) {
    columns = $(headerRows[0])
      .children('th, td')
      .toArray()
      .map((c) => cleanHandoutText($(c).text()));
  } else if (headerRows.length > 1) {
    const grid: string[][] = [];
    for (let r = 0; r < headerRows.length; r += 1) {
      grid[r] = grid[r] || [];
      let colCursor = 0;
      for (const cell of $(headerRows[r]).children('th, td').toArray()) {
        while (grid[r][colCursor] !== undefined) colCursor += 1;
        const text = cleanHandoutText($(cell).text());
        const colspan = Math.max(1, Number($(cell).attr('colspan') || '1') || 1);
        const rowspan = Math.max(1, Number($(cell).attr('rowspan') || '1') || 1);
        for (let dr = 0; dr < rowspan && r + dr < headerRows.length; dr += 1) {
          grid[r + dr] = grid[r + dr] || [];
          for (let dc = 0; dc < colspan; dc += 1) {
            grid[r + dr][colCursor + dc] = dr === 0 ? text : '';
          }
        }
        colCursor += colspan;
      }
    }
    const maxCols = Math.max(...grid.map((row) => row.length), 0);
    columns = Array.from({ length: maxCols }, (_, c) => {
      const parts: string[] = [];
      for (let r = 0; r < headerRows.length; r += 1) {
        const val = (grid[r]?.[c] || '').trim();
        if (val && !parts.includes(val)) parts.push(val);
      }
      return parts.join(' ').replace(/\s+/g, ' ').trim();
    });
  }

  const bodyTrs = table.children('tbody').children('tr').toArray();
  const effectiveTrs = bodyTrs.length > 0 ? bodyTrs : table.children('tr').slice(1).toArray();
  const rows = effectiveTrs
    .map((tr) =>
      $(tr)
        .children('td, th')
        .toArray()
        .map((td) => cleanHandoutText($(td).text())),
    )
    .filter((cells) => cells.length > 0 && cells.some(Boolean));
  return { columns, rows };
}

export function parseHandoutDetailHtml(
  html: string,
  authenticatedStudentId: string,
  context: {
    courseCode?: string;
    courseName?: string;
    academicYear?: string;
    semester?: string;
  } = {},
): HandoutDetail {
  assertValidStudentId(authenticatedStudentId);
  const $ = assertAuthenticatedHtml(html);

  const printTable = $('#printTable').first();
  const bodyNode = $('body').first();
  const scope = (
    printTable.length > 0 ? printTable : bodyNode.length > 0 ? bodyNode : $.root()
  ) as ReturnType<ReturnType<typeof load>>;

  const tables = scope.find('table').toArray();
  if (tables.length === 0 && !/course\s*code|syllabus|course\s*outcomes/i.test(scope.text())) {
    throw new HandoutsUpstreamError(
      'Course Handout detail structure was not found in ERP response.',
      502,
      'HANDOUT_DETAIL_MISSING',
    );
  }

  let courseCode = cleanHandoutText(context.courseCode).toUpperCase();
  let courseName = cleanHandoutText(context.courseName);
  let ltps = '';
  let credits = '';
  let prerequisite = '';
  let coordinator = '';
  let instructors = '';
  let teachingAssociates = '';
  let department = '';
  let syllabusRaw = '';
  const overviewRows: Array<{ label: string; value: string }> = [];
  const referenceRows: Array<{ label: string; value: string }> = [];
  const seenOverview = new Set<string>();
  const seenRef = new Set<string>();

  // Extract department heading from letterhead table if present
  const headerCell = $(tables[0] || []).find('th, td').filter((_, el) => $(el).text().trim().length > 8).first();
  const headerText = cleanHandoutText(headerCell.text());
  if (headerText && /department|school|university|engineering|institute/i.test(headerText)) {
    department = headerText;
  }

  // Extract 2-column overview + syllabus + reference KV tables
  for (const tbl of tables) {
    const t = $(tbl);
    if (t.find('thead th').length >= 3) continue;
    for (const tr of t.find('tr').toArray()) {
      const cells = $(tr).children('td, th').toArray();
      if (cells.length !== 2) continue;
      const rawLabel = cleanHandoutText($(cells[0]).text()).replace(/[:\s]+$/, '');
      const rawValue = stripLeadingColon($(cells[1]).text());
      if (!rawLabel || !rawValue || rawLabel.length > 80) continue;

      const lower = rawLabel.toLowerCase();
      if (lower === 'course code') {
        courseCode = rawValue.toUpperCase();
      } else if (lower === 'course title' || lower === 'course name') {
        courseName = rawValue;
      } else if (lower.includes('l-t-p-s') || lower === 'ltps' || lower === 'ltps structure') {
        ltps = rawValue;
      } else if (lower === 'credits') {
        credits = rawValue;
      } else if (lower.includes('pre-requisite') || lower.includes('prerequisite')) {
        prerequisite = rawValue;
      } else if (lower.includes('course coordinator')) {
        coordinator = rawValue;
      } else if (lower.includes('team of instructors')) {
        instructors = rawValue;
      } else if (lower.includes('teaching associates')) {
        teachingAssociates = rawValue;
      } else if (lower === 'syllabus') {
        syllabusRaw = rawValue;
        continue;
      }

      const isRef =
        /text\s*books?|reference\s*books?|web\s*links?|moocs|rationale|objectives?|industry|sector\s*skill/i.test(
          lower,
        );
      if (isRef) {
        if (!seenRef.has(lower)) {
          seenRef.add(lower);
          referenceRows.push({ label: rawLabel, value: rawValue });
        }
      } else if (!seenOverview.has(lower) && !/syllabus/i.test(lower)) {
        seenOverview.add(lower);
        overviewRows.push({ label: rawLabel, value: rawValue });
      }
    }
  }

  const outcomes: HandoutCourseOutcome[] = [];
  const outcomeIndicators: HandoutOutcomeIndicator[] = [];
  const programOutcomes: HandoutProgramOutcome[] = [];
  const evaluation: HandoutEvaluationItem[] = [];
  const faculty: HandoutFacultyMember[] = [];
  const extraPlanSections: Array<{ title: string; columns: string[]; rows: string[][] }> = [];

  for (const tbl of tables) {
    const t = $(tbl);
    const { columns, rows } = readTableMatrix($, t);
    if (columns.length === 0 || rows.length === 0) continue;
    const lowerCols = columns.map((c) => c.toLowerCase());

    if (lowerCols.some((c) => /^co\s*no/.test(c)) && lowerCols.some((c) => c.includes('course outcome'))) {
      const coIdx = lowerCols.findIndex((c) => /^co\s*no/.test(c));
      const outIdx = lowerCols.findIndex((c) => c.includes('course outcome'));
      const poIdx = lowerCols.findIndex((c) => c.includes('po'));
      const btlIdx = lowerCols.findIndex((c) => c.includes('btl') || c.includes('bloom'));
      for (const r of rows) {
        const co = r[coIdx] || '';
        const outcome = r[outIdx] || '';
        if (!co && !outcome) continue;
        outcomes.push({
          co,
          outcome,
          po: poIdx >= 0 ? r[poIdx] || '' : '',
          btl: btlIdx >= 0 ? r[btlIdx] || '' : '',
        });
      }
      continue;
    }

    if (lowerCols.some((c) => /outcome\s*no/.test(c)) && lowerCols.some((c) => /coi-?1/.test(c))) {
      const outIdx = lowerCols.findIndex((c) => /outcome\s*no/.test(c));
      const btlIdx = lowerCols.findIndex((c) => /highest\s*btl/.test(c));
      for (const r of rows) {
        const outcomeNo = r[outIdx] || '';
        if (!outcomeNo) continue;
        const indicators = columns
          .map((col, idx) => (/coi-?\d+/i.test(col) && r[idx] ? `${col}: ${r[idx]}` : ''))
          .filter(Boolean);
        outcomeIndicators.push({
          outcomeNo,
          highestBtl: btlIdx >= 0 ? r[btlIdx] || '' : '',
          indicators,
        });
      }
      continue;
    }

    if (lowerCols.some((c) => /^po\s*no/.test(c)) && lowerCols.some((c) => c.includes('program outcome'))) {
      const poIdx = lowerCols.findIndex((c) => /^po\s*no/.test(c));
      const descIdx = lowerCols.findIndex((c) => c.includes('program outcome'));
      for (const r of rows) {
        const po = r[poIdx] || '';
        const description = r[descIdx] || '';
        if (po || description) programOutcomes.push({ po, description });
      }
      continue;
    }

    if (lowerCols.some((c) => c.includes('evaluation component')) && lowerCols.some((c) => c.includes('evaluation type'))) {
      let lastType = '';
      // Handle ERP multi-row thead rowspan offset cleanly by scanning rows with flexible column count
      for (const r of rows) {
        if (r.length < 4) continue;
        const hasTypePrefix = /summative|formative|evaluation/i.test(r[0] || '');
        const offset = hasTypePrefix ? 0 : -1;
        const type = hasTypePrefix ? r[0] : lastType || 'Evaluation';
        if (hasTypePrefix) lastType = type;
        const component = r[1 + offset] || '';
        if (!component) continue;
        const weightage = r[2 + offset] || '';
        const maxMarks = r[3 + offset] || '';
        const date = r[5 + offset] || r[4 + offset] || '';
        const duration = r[7 + offset] || r[6 + offset] || '';
        const coMapping = r.slice(9 + offset).filter(Boolean).join(', ');
        evaluation.push({
          type,
          component,
          weightage: weightage.replace(/%$/, ''),
          maxMarks,
          date: date === '-' ? '' : date,
          duration: duration === '-' ? '' : duration,
          coMapping,
        });
      }
      continue;
    }

    if (lowerCols.some((c) => c.includes('name of faculty')) && lowerCols.some((c) => c.includes('delivery component'))) {
      const nameIdx = lowerCols.findIndex((c) => c.includes('name of faculty'));
      const compIdx = lowerCols.findIndex((c) => c.includes('delivery component'));
      const secIdx = lowerCols.findIndex((c) => c.includes('sections'));
      const dayIdx = lowerCols.findIndex((c) => c.includes('day'));
      const timeIdx = lowerCols.findIndex((c) => c.includes('timing'));
      const roomIdx = lowerCols.findIndex((c) => c.includes('room'));
      for (const r of rows) {
        const name = r[nameIdx] || '';
        if (!name) continue;
        faculty.push({
          name,
          component: compIdx >= 0 ? r[compIdx] || '' : '',
          sections: secIdx >= 0 ? r[secIdx] || '' : '',
          consultationDays: dayIdx >= 0 ? r[dayIdx] || '' : '',
          consultationTimings: timeIdx >= 0 ? r[timeIdx] || '' : '',
          roomNo: roomIdx >= 0 ? r[roomIdx] || '' : '',
        });
      }
    }
  }

  // Extract LTPS Delivery Plans in document order cleanly
  const deliveryPlans: HandoutDeliveryPlan[] = [];
  const planTypes = ['Lecture', 'Tutorial', 'Practical', 'Skilling'] as const;
  const planHeadings = scope
    .find('b, strong, h4, h5')
    .toArray()
    .filter((el) => /(?:lecture|tutorial|practical|skilling)\s+course\s+delivery\s+plan/i.test($(el).text()));

  for (let i = 0; i < planHeadings.length; i += 1) {
    const headingEl = $(planHeadings[i]);
    const headingText = cleanHandoutText(headingEl.text());
    const kind =
      planTypes.find((k) => new RegExp(`^${k}\\b`, 'i').test(headingText)) || headingText;

    // Collect sibling/subsequent nodes until next component heading or EVALUATION PLAN heading
    const chunkNodes: ReturnType<ReturnType<typeof load>>[] = [];
    const anchor = headingEl.parent().is('p, h4, h5') ? headingEl.parent() : headingEl;
    let cursor = anchor.next();
    let safety = 0;
    while (cursor.length > 0 && safety < 250) {
      safety += 1;
      const txt = cleanHandoutText(cursor.text());
      if (
        /(?:lecture|tutorial|practical|skilling)\s+course\s+delivery\s+plan/i.test(txt) ||
        /^evaluation\s+plan\b/i.test(txt) ||
        /^weekly\s+homework/i.test(txt) ||
        /^remedial\s+classes/i.test(txt)
      ) {
        break;
      }
      chunkNodes.push(cursor);
      cursor = cursor.next();
    }

    const emptyAlert = chunkNodes.find((n) =>
      n.hasClass('alert') || /no\s+delivery\s+plan\s+exists/i.test(cleanHandoutText(n.text())),
    );
    if (emptyAlert) {
      deliveryPlans.push({
        kind,
        available: false,
        emptyMessage: cleanHandoutText(emptyAlert.text()) || 'No Delivery Plan Exists',
        columns: [],
        rows: [],
        sessionDetails: [],
      });
      continue;
    }

    let columns: string[] = [];
    let planRows: string[][] = [];
    const sessionDetails: HandoutDeliverySessionDetail[] = [];
    let pendingOutcome = '';

    for (const node of chunkNodes) {
      const nodeTables = node.is('table') ? [node[0]] : node.find('table').toArray();
      if (nodeTables.length === 0) {
        const t = cleanHandoutText(node.text());
        if (/session\s*outcome\s*:/i.test(t)) {
          pendingOutcome = t;
        }
        continue;
      }
      for (const tblNode of nodeTables) {
        const parsed = readTableMatrix($, $(tblNode));
        if (parsed.columns.length === 0 || parsed.rows.length === 0) continue;
        const lowerC = parsed.columns.map((c) => c.toLowerCase());
        if (lowerC.some((c) => /sess\.?\s*no/.test(c)) && columns.length === 0) {
          columns = parsed.columns;
          planRows = parsed.rows;
        } else if (lowerC.some((c) => /time\(min\)|active\s+learning/.test(c))) {
          const tIdx = lowerC.findIndex((c) => /time/.test(c));
          const topIdx = lowerC.findIndex((c) => /topic/.test(c));
          const bIdx = lowerC.findIndex((c) => /btl/.test(c));
          const tmIdx = lowerC.findIndex((c) => /teaching/.test(c));
          const almIdx = lowerC.findIndex((c) => /active\s+learning/.test(c));
          sessionDetails.push({
            sessionOutcome: pendingOutcome,
            rows: parsed.rows.map((r) => ({
              timeMin: tIdx >= 0 ? r[tIdx] || '' : '',
              topic: topIdx >= 0 ? r[topIdx] || '' : '',
              btl: bIdx >= 0 ? r[bIdx] || '' : '',
              teachingMethod: tmIdx >= 0 ? r[tmIdx] || '' : '',
              activeLearningMethod: almIdx >= 0 ? r[almIdx] || '' : '',
            })),
          });
          pendingOutcome = '';
        }
      }
    }

    if (columns.length > 0 || sessionDetails.length > 0) {
      deliveryPlans.push({
        kind,
        available: true,
        columns,
        rows: planRows,
        sessionDetails,
      });
    }
  }

  // Extract optional policies & extra sections (Attendance/Detention/Plagiarism, Remedial, Self-Learning, Beyond Syllabus)
  const policies: Array<{ title: string; text: string }> = [];
  for (const hEl of scope.find('h4, h5').toArray()) {
    const title = cleanHandoutText($(hEl).text()).replace(/[:\s]+$/, '');
    if (!title) continue;
    const isPolicy = /attendance\s+policy|detention\s+policy|plagiarism\s+policy/i.test(title);
    const isExtraPlan = /weekly\s+homework|remedial\s+classes|self-learning|beyond\s+syllabus/i.test(title);
    if (!isPolicy && !isExtraPlan) continue;

    let next = $(hEl).next();
    let collectedText = '';
    while (next.length > 0 && !next.is('h4, h5')) {
      if (isExtraPlan && (next.is('table') || next.find('table').length > 0)) {
        const tbl = next.is('table') ? next : next.find('table').first();
        const parsed = readTableMatrix($, tbl);
        if (parsed.rows.length > 0) {
          extraPlanSections.push({ title, columns: parsed.columns, rows: parsed.rows });
        }
        break;
      }
      const chunk = cleanHandoutText(next.text());
      if (chunk) collectedText = collectedText ? `${collectedText} ${chunk}` : chunk;
      next = next.next();
    }
    if (isPolicy && collectedText) {
      policies.push({ title, text: collectedText });
    }
  }

  // Optional same-origin PDF link if ERP ever provides one
  let officialPdfPath: string | null = null;
  scope.find('a[href]').each((_, a) => {
    const href = cleanHandoutText($(a).attr('href'));
    if (!href) return;
    try {
      const parsed = new URL(href, HANDOUTS_ROOT);
      if (
        parsed.origin === HANDOUTS_ROOT &&
        (/\.pdf(?:$|\?)/i.test(parsed.pathname + parsed.search) ||
          /pdf|download/i.test(cleanHandoutText($(a).text())))
      ) {
        officialPdfPath = `${parsed.pathname}${parsed.search}`;
        return false;
      }
    } catch {
      /* ignore invalid links */
    }
  });

  return {
    source: 'erp',
    upstreamVerified: true,
    courseCode: courseCode || cleanHandoutText(context.courseCode).toUpperCase(),
    courseName: courseName || cleanHandoutText(context.courseName),
    ltps,
    credits,
    prerequisite,
    coordinator,
    instructors,
    teachingAssociates,
    department,
    academicYear: cleanHandoutText(context.academicYear),
    semester: normalizeHandoutSemester(context.semester),
    overviewRows,
    syllabusRaw,
    syllabusBlocks: parseHandoutSyllabus(syllabusRaw),
    referenceRows,
    outcomes,
    outcomeIndicators,
    programOutcomes,
    deliveryPlans,
    extraPlanSections,
    evaluation,
    policies,
    faculty,
    officialPdfPath,
  };
}
