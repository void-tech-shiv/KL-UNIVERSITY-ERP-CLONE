import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { load } from 'cheerio/slim';

export type LtpsPart = 'L' | 'T' | 'P' | 'S';
export type RegisterStatus = 'present' | 'absent' | 'unknown';

export type AttendanceRegisterRecord = {
  date: string;
  hour: number;
  status: RegisterStatus;
  rawStatus: string;
};

export type AttendanceRegisterData = {
  courseCode: string;
  courseName: string;
  component: LtpsPart;
  section: string;
  academicYear: string;
  semester: string;
  conducted: number;
  present: number;
  absent: number;
  percentage: number;
  weightedPercentage: number | null;
  records: AttendanceRegisterRecord[];
};

export type ExtractedRegisterLink = {
  courseCode: string;
  courseName: string;
  component: LtpsPart;
  section: string;
  attended: number;
  conducted: number;
  registerPath: string | null;
};

export type SealedRegisterPayload = {
  studentId: string;
  sessionKey: string;
  academicYear: string;
  semester: string;
  courseCode: string;
  component: LtpsPart;
  section: string;
  registerPath: string;
  exp: number;
};

const ERP_ROOT = 'https://newerp.kluniversity.in';
const REGISTER_ROUTE = 'studentattendance/studentdailyattendance/getindicregister';
const REGISTER_TOKEN_TTL_MS = 6 * 60 * 60_000;

function readRegisterSecret(overrideSecret?: string): Buffer {
  const raw = (overrideSecret || process.env.ERP_SESSION_SECRET || '').trim();
  if (!/^[a-f0-9]{64}$/i.test(raw)) {
    throw new Error('ERP session encryption is not configured');
  }
  return Buffer.from(raw, 'hex');
}

export function deriveSessionKey(csrf: string): string {
  return createHash('sha256').update(String(csrf || '')).digest('hex').slice(0, 16);
}

/**
 * Validates that an ERP register href targets ONLY the verified NewERP
 * getindicregister route with id and profileid parameters on https://newerp.kluniversity.in.
 */
export function validateRegisterHref(rawHref: unknown): string | null {
  if (typeof rawHref !== 'string') return null;
  const trimmed = rawHref.trim();
  if (!trimmed || trimmed.length > 2048 || /[\s<>'"`\\]/.test(trimmed)) return null;
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed, ERP_ROOT);
  } catch {
    return null;
  }

  if (parsed.origin !== ERP_ROOT || parsed.pathname !== '/index.php') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.searchParams.get('r') !== REGISTER_ROUTE) return null;

  const id = (parsed.searchParams.get('id') || '').trim();
  const profileId = (parsed.searchParams.get('profileid') || '').trim();
  if (!id || !profileId || id.length > 512 || profileId.length > 512) return null;

  // Reject unexpected query parameters while preserving exact Yii URL encoding of `id` and `profileid`
  for (const key of parsed.searchParams.keys()) {
    if (key !== 'r' && key !== 'id' && key !== 'profileid') return null;
  }

  return `${parsed.pathname}${parsed.search}`;
}

export function sealRegisterToken(
  payload: Omit<SealedRegisterPayload, 'exp'>,
  overrideSecret?: string,
): string {
  const key = readRegisterSecret(overrideSecret);
  const full: SealedRegisterPayload = {
    ...payload,
    exp: Date.now() + REGISTER_TOKEN_TTL_MS,
  };
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(full), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

export function openRegisterToken(
  token: string,
  expected: {
    studentId: string;
    sessionKey: string;
    courseCode: string;
    component: LtpsPart;
    academicYear: string;
    semester: string;
    section?: string;
  },
  overrideSecret?: string,
): SealedRegisterPayload | null {
  if (!token || typeof token !== 'string' || token.length > 4096) return null;
  try {
    const bytes = Buffer.from(token, 'base64url');
    if (bytes.length < 30) return null;
    const key = readRegisterSecret(overrideSecret);
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const plain = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
    const parsed = JSON.parse(plain.toString('utf8')) as SealedRegisterPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    if (parsed.studentId !== expected.studentId) return null;
    if (parsed.sessionKey !== expected.sessionKey) return null;
    if (parsed.courseCode !== expected.courseCode) return null;
    if (parsed.component !== expected.component) return null;
    if (parsed.academicYear !== expected.academicYear) return null;
    if (parsed.semester !== expected.semester) return null;
    if (expected.section && parsed.section && parsed.section !== expected.section) return null;
    const safePath = validateRegisterHref(parsed.registerPath);
    if (!safePath) return null;
    return { ...parsed, registerPath: safePath };
  } catch {
    return null;
  }
}

/**
 * Extracts validated Attendance Register links per (courseCode, component, section)
 * alongside the standard LTPS summary table rows.
 */
export function extractAttendanceRegisterLinks(html: string): ExtractedRegisterLink[] {
  const $ = load(html, { xml: { xmlMode: false } });
  const required = ['coursecode', 'coursedesc', 'ltps', 'total conducted', 'total attended'];
  const items: ExtractedRegisterLink[] = [];
  const seen = new Set<string>();

  $('table').each((_, table) => {
    const head = $(table)
      .find('thead th')
      .toArray()
      .map((th) => $(th).text().trim().toLowerCase().replace(/\s+/g, ' '));
    if (!required.every((col) => head.includes(col))) return;

    const idx = (name: string) => head.indexOf(name);
    const regIdx = idx('attendance register');
    const secIdx = idx('section');

    $(table)
      .find('tbody tr, :scope > tr')
      .each((__, tr) => {
        const tds = $(tr).children('td').toArray();
        if (tds.length < Math.max(...required.map(idx)) + 1) return;

        const code = $(tds[idx('coursecode')]).text().trim();
        const name = $(tds[idx('coursedesc')]).text().trim();
        const part = $(tds[idx('ltps')]).text().trim().toUpperCase() as LtpsPart;
        const section = secIdx >= 0 && tds[secIdx] ? $(tds[secIdx]).text().trim() : '';
        const attendedStr = $(tds[idx('total attended')]).text().trim();
        const conductedStr = $(tds[idx('total conducted')]).text().trim();
        if (
          !code ||
          !name ||
          !['L', 'T', 'P', 'S'].includes(part) ||
          !/^\d+$/.test(attendedStr) ||
          !/^\d+$/.test(conductedStr)
        ) {
          return;
        }
        const key = `${code}|${part}|${section}`;
        if (seen.has(key)) return;
        seen.add(key);

        let registerPath: string | null = null;
        if (regIdx >= 0 && tds[regIdx]) {
          const anchor = $(tds[regIdx]).find('a').first();
          const rawHref = anchor.attr('href') || anchor.attr('value') || anchor.attr('data-url') || '';
          registerPath = validateRegisterHref(rawHref);
        }

        items.push({
          courseCode: code,
          courseName: name,
          component: part,
          section,
          attended: Number(attendedStr),
          conducted: Number(conductedStr),
          registerPath,
        });
      });

    return false;
  });

  return items;
}

export function isLoginOrExpiredHtml(html: string): boolean {
  const lower = String(html || '').toLowerCase();
  return (
    lower.includes('loginform[username]') ||
    lower.includes('loginform[password]') ||
    lower.includes('loginform[captcha]') ||
    (lower.includes('<form') && lower.includes('site/login'))
  );
}

/**
 * Parses an ERP register date/hour header such as:
 * "16/11/26 H 3", "21/12/2026 H 11", or "04-11-26  H  4".
 */
export function parseDateHourHeader(headerText: string): { date: string; hour: number } | null {
  const clean = String(headerText || '').replace(/\s+/g, ' ').trim();
  const match = clean.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})\s+H\s+(\d{1,2})$/i);
  if (!match) return null;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const yearRaw = match[3];
  const year = yearRaw.length === 2 ? 2000 + Number(yearRaw) : Number(yearRaw);
  const hour = Number(match[4]);

  if (
    !Number.isInteger(day) ||
    !Number.isInteger(month) ||
    !Number.isInteger(year) ||
    !Number.isInteger(hour) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 24
  ) {
    return null;
  }

  // Validate real calendar date (rejects e.g. 31/02/26)
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { date: iso, hour };
}

function normalizeRegisterStatus(rawText: string): { status: RegisterStatus; rawStatus: string } | null {
  const clean = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  const upper = clean.toUpperCase();
  if (upper === 'P' || upper === 'PRESENT') {
    return { status: 'present', rawStatus: upper === 'PRESENT' ? 'P' : clean };
  }
  if (upper === 'A' || upper === 'ABSENT') {
    return { status: 'absent', rawStatus: upper === 'ABSENT' ? 'A' : clean };
  }
  return { status: 'unknown', rawStatus: clean };
}

function parseIntMetric(raw: string | undefined): number | null {
  if (!raw) return null;
  const clean = raw.replace(/%/g, '').trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(clean)) return null;
  return Number(clean);
}

function flattenTableHeaders(
  $: ReturnType<typeof load>,
  table: ReturnType<ReturnType<typeof load>>,
): string[] {
  const theadRows = $(table).find('thead tr').toArray();
  const headerRows =
    theadRows.length > 0 ? theadRows : $(table).find('tr').first().toArray();
  if (headerRows.length === 0) return [];
  if (headerRows.length === 1) {
    return $(headerRows[0])
      .children('th, td')
      .toArray()
      .map((c) => $(c).text().replace(/\s+/g, ' ').trim());
  }

  const grid: string[][] = [];
  for (let r = 0; r < headerRows.length; r += 1) {
    grid[r] = grid[r] || [];
    let colCursor = 0;
    const cells = $(headerRows[r]).children('th, td').toArray();
    for (const cell of cells) {
      while (grid[r][colCursor] !== undefined) colCursor += 1;
      const text = $(cell).text().replace(/\s+/g, ' ').trim();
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
  const flattened: string[] = [];
  for (let c = 0; c < maxCols; c += 1) {
    const parts: string[] = [];
    for (let r = 0; r < headerRows.length; r += 1) {
      const val = (grid[r]?.[c] || '').trim();
      if (val && !parts.includes(val)) parts.push(val);
    }
    flattened.push(parts.join(' ').replace(/\s+/g, ' ').trim());
  }
  return flattened;
}

function normalizeIsoDateOnly(rawDate: string): string | null {
  const clean = String(rawDate || '').replace(/\s+/g, ' ').trim();
  const isoMatch = clean.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (isoMatch) {
    const parsed = parseDateHourHeader(
      `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]} H 1`,
    );
    return parsed?.date ?? null;
  }
  const dmyMatch = clean.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmyMatch) {
    const parsed = parseDateHourHeader(`${clean} H 1`);
    return parsed?.date ?? null;
  }
  return null;
}

/**
 * Parses KL NewERP `getindicregister` HTML fragment into normalized date-wise / hour-wise records.
 * Supports flat matrix tables, merged/nested multi-row headers, and vertical row-per-session tables.
 * Deliberately discards personal identifiers (`Student Uni Id`, `Student Name`).
 */
export function parseAttendanceRegisterHtml(
  html: string,
  context: {
    courseCode: string;
    courseName?: string;
    component: LtpsPart;
    section?: string;
    academicYear?: string;
    semester?: string;
  },
): AttendanceRegisterData {
  if (!html || typeof html !== 'string' || !html.trim()) {
    throw new Error('ERP returned an empty attendance register response.');
  }
  if (isLoginOrExpiredHtml(html)) {
    throw new Error('ERP_SESSION_EXPIRED');
  }

  const $ = load(html, { xml: { xmlMode: false } });
  let matchedTable: ReturnType<typeof $> | null = null;
  let headersList: string[] = [];
  let tableMode = 'horizontal' as 'horizontal' | 'vertical';

  $('table').each((_, table) => {
    const ths = flattenTableHeaders($, $(table));
    const lower = ths.map((h) => h.toLowerCase());
    if (lower.includes('coursecode') && lower.includes('ltps')) {
      matchedTable = $(table);
      headersList = ths;
      tableMode = 'horizontal';
      return false;
    }
    if (
      lower.some((h) => /^date\b/.test(h)) &&
      lower.some((h) => /^status\b|attendance/.test(h))
    ) {
      matchedTable = $(table);
      headersList = ths;
      tableMode = 'vertical';
      return false;
    }
  });

  if (!matchedTable || headersList.length === 0) {
    throw new Error('ERP attendance register table was not found in the response.');
  }

  const lowerHeaders = headersList.map((h) => h.toLowerCase());
  const colIdx = (name: string) => lowerHeaders.indexOf(name.toLowerCase());
  const rows = $(matchedTable).find('tbody tr, :scope > tr').toArray();

  if (tableMode === 'vertical') {
    const dateIdx = lowerHeaders.findIndex((h) => /^date\b/.test(h));
    const hourIdx = lowerHeaders.findIndex((h) => /hour|slot|period/.test(h));
    const statusIdx = lowerHeaders.findIndex((h) => /status|attendance/.test(h));
    const deduped = new Map<string, AttendanceRegisterRecord>();
    for (const tr of rows) {
      const tds = $(tr)
        .children('td')
        .toArray()
        .map((td) => $(td).text().replace(/\s+/g, ' ').trim());
      if (tds.length === 0) continue;
      const isoDate = dateIdx >= 0 ? normalizeIsoDateOnly(tds[dateIdx] || '') : null;
      if (!isoDate) continue;
      const hourRaw = hourIdx >= 0 ? (tds[hourIdx] || '').replace(/[^\d]/g, '') : '';
      const hour = hourRaw ? Number(hourRaw) : 1;
      const norm = statusIdx >= 0 ? normalizeRegisterStatus(tds[statusIdx] || '') : null;
      if (!norm) continue;
      const slotKey = `${isoDate}|${hour}`;
      if (!deduped.has(slotKey)) {
        deduped.set(slotKey, {
          date: isoDate,
          hour: Number.isInteger(hour) ? hour : 1,
          status: norm.status,
          rawStatus: norm.rawStatus,
        });
      }
    }
    const records = Array.from(deduped.values()).sort((a, b) => {
      const byDate = b.date.localeCompare(a.date);
      return byDate !== 0 ? byDate : b.hour - a.hour;
    });
    const present = records.filter((r) => r.status === 'present').length;
    const absent = records.filter((r) => r.status === 'absent').length;
    const conducted = records.length;
    const percentage = conducted > 0 ? Math.round((present / conducted) * 100) : 0;
    return {
      courseCode: context.courseCode,
      courseName: context.courseName || context.courseCode,
      component: context.component,
      section: context.section || '',
      academicYear: context.academicYear || '',
      semester: context.semester || '',
      conducted,
      present,
      absent,
      percentage,
      weightedPercentage: null,
      records,
    };
  }
  // Select the row matching requested courseCode/component/section when multiple exist
  let cells: string[] = [];
  for (const tr of rows) {
    const rowCells = $(tr)
      .children('td')
      .toArray()
      .map((td) => $(td).text().replace(/\s+/g, ' ').trim());
    if (rowCells.length === 0) continue;
    const rowCode = colIdx('coursecode') >= 0 ? rowCells[colIdx('coursecode')] : '';
    const rowPart = colIdx('ltps') >= 0 ? rowCells[colIdx('ltps')]?.toUpperCase() : '';
    const rowSec = colIdx('section') >= 0 ? rowCells[colIdx('section')] : '';
    if (
      rowCode &&
      rowCode === context.courseCode &&
      rowPart === context.component &&
      (!context.section || !rowSec || rowSec === context.section)
    ) {
      cells = rowCells;
      break;
    }
    if (cells.length === 0) cells = rowCells;
  }

  if (cells.length === 0) {
    // Valid empty register table with zero rows
    return {
      courseCode: context.courseCode,
      courseName: context.courseName || context.courseCode,
      component: context.component,
      section: context.section || '',
      academicYear: context.academicYear || '',
      semester: context.semester || '',
      conducted: 0,
      present: 0,
      absent: 0,
      percentage: 0,
      weightedPercentage: null,
      records: [],
    };
  }

  const courseCode = (colIdx('coursecode') >= 0 ? cells[colIdx('coursecode')] : '') || context.courseCode;
  const courseName = (colIdx('coursedesc') >= 0 ? cells[colIdx('coursedesc')] : '') || context.courseName || courseCode;
  const partRaw = (colIdx('ltps') >= 0 ? cells[colIdx('ltps')]?.toUpperCase() : '') || context.component;
  const component = (['L', 'T', 'P', 'S'].includes(partRaw) ? partRaw : context.component) as LtpsPart;
  const section = (colIdx('section') >= 0 ? cells[colIdx('section')] : '') || context.section || '';
  const academicYear = (colIdx('year') >= 0 ? cells[colIdx('year')] : '') || context.academicYear || '';
  const semester = (colIdx('semester') >= 0 ? cells[colIdx('semester')] : '') || context.semester || '';

  const deduped = new Map<string, AttendanceRegisterRecord>();
  for (let i = 0; i < headersList.length; i += 1) {
    const slot = parseDateHourHeader(headersList[i]);
    if (!slot) continue; // Ignore summary / non-session columns automatically

    const cellText = cells[i] ?? '';
    const norm = normalizeRegisterStatus(cellText);
    if (!norm) continue;

    const slotKey = `${slot.date}|${slot.hour}`;
    if (!deduped.has(slotKey)) {
      deduped.set(slotKey, {
        date: slot.date,
        hour: slot.hour,
        status: norm.status,
        rawStatus: norm.rawStatus,
      });
    }
  }

  const records = Array.from(deduped.values()).sort((a, b) => {
    const byDate = b.date.localeCompare(a.date);
    if (byDate !== 0) return byDate;
    return b.hour - a.hour;
  });

  const erpConducted = parseIntMetric(colIdx('total conducted') >= 0 ? cells[colIdx('total conducted')] : undefined);
  const erpPresent = parseIntMetric(colIdx('total attended') >= 0 ? cells[colIdx('total attended')] : undefined);
  const erpAbsent = parseIntMetric(colIdx('total absent') >= 0 ? cells[colIdx('total absent')] : undefined);
  const erpPct = parseIntMetric(colIdx('percentage') >= 0 ? cells[colIdx('percentage')] : undefined);
  const erpWeightedPct = parseIntMetric(
    colIdx('weighted percentage') >= 0 ? cells[colIdx('weighted percentage')] : undefined,
  );

  const presentFromRecords = records.filter((r) => r.status === 'present').length;
  const absentFromRecords = records.filter((r) => r.status === 'absent').length;

  const conducted = erpConducted !== null && erpConducted >= 0 ? Math.round(erpConducted) : records.length;
  const present = erpPresent !== null && erpPresent >= 0 ? Math.round(erpPresent) : presentFromRecords;
  const absent =
    erpAbsent !== null && erpAbsent >= 0
      ? Math.round(erpAbsent)
      : records.length > 0
        ? absentFromRecords
        : Math.max(0, conducted - present);
  const percentage =
    erpPct !== null && erpPct >= 0
      ? Math.round(erpPct * 100) / 100
      : conducted > 0
        ? Math.round((100 * present) / conducted)
        : 0;

  return {
    courseCode,
    courseName,
    component,
    section,
    academicYear,
    semester,
    conducted,
    present,
    absent,
    percentage,
    weightedPercentage: erpWeightedPct !== null ? Math.round(erpWeightedPct * 100) / 100 : null,
    records,
  };
}
