import { NextResponse } from 'next/server';
import {
  clearERPState,
  fail,
  failFromCatch,
  getERPState,
  setERPState,
  termOptions,
  testingEnabled,
  upstream,
  validateCSRF,
  validOrigin,
  type ERPState,
} from '../../../../lib/server/erp';
import {
  deriveSessionKey,
  extractAttendanceRegisterLinks,
  isLoginOrExpiredHtml,
  openRegisterToken,
  parseAttendanceRegisterHtml,
  validateRegisterHref,
  type AttendanceRegisterData,
  type LtpsPart,
} from '../../../../lib/server/erp_attendance_register';
import { withObservedRequest } from '../../../../lib/server/observability';
import { isFeatureFlagEnabled } from '../../../../lib/server/cloud_v8.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const REGISTER_CACHE_TTL_MS = 60_000;
const REGISTER_CACHE_MAX = 256;
const registerCache = new Map<string, { data: AttendanceRegisterData; expiresAt: number }>();
const inFlightRegisters = new Map<string, Promise<AttendanceRegisterData>>();

const FORBIDDEN_URL_FIELDS = ['url', 'href', 'targetUrl', 'registerHref', 'endpoint', 'path'];

function pruneRegisterCache() {
  const now = Date.now();
  for (const [k, entry] of registerCache) {
    if (entry.expiresAt <= now) registerCache.delete(k);
  }
  while (registerCache.size >= REGISTER_CACHE_MAX) {
    const oldest = registerCache.keys().next().value;
    if (!oldest) break;
    registerCache.delete(oldest);
  }
}

class RegisterError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function resolveVerifiedRegisterPathFromErp(
  state: ERPState,
  params: {
    academicYear: string;
    semester: string;
    courseCode: string;
    component: LtpsPart;
    section: string;
  },
): Promise<{ path: string; courseName: string }> {
  const page = await upstream(
    '/index.php?r=studentattendance%2Fstudentdailyattendance%2Fsearchgetinput',
    state,
  );
  if (page.status === 302 || page.status === 303) {
    throw new RegisterError('ERP session expired. Please sign in again.', 401, 'SESSION_EXPIRED');
  }
  if (page.status !== 200) {
    throw new RegisterError('ERP attendance selection page unavailable.', 502, 'ERP_UNAVAILABLE');
  }
  const searchHtml = await page.text();
  if (searchHtml.length > 2_000_000) {
    throw new RegisterError('Unexpected ERP term response size.', 502, 'ERP_INVALID_RESPONSE');
  }
  if (isLoginOrExpiredHtml(searchHtml)) {
    throw new RegisterError('ERP session expired. Please sign in again.', 401, 'SESSION_EXPIRED');
  }

  let options;
  try {
    options = termOptions(searchHtml);
  } catch {
    throw new RegisterError('Unable to resolve academic terms from ERP.', 502, 'ERP_INVALID_RESPONSE');
  }

  const yearOpt = options.years.find((item) => item.label === params.academicYear);
  const semOpt = options.semesters.find((item) => item.label === params.semester);
  if (!yearOpt || !semOpt) {
    throw new RegisterError('Selected academic year or semester is unavailable.', 400, 'INVALID_TERM');
  }

  const formBody = new URLSearchParams({
    _csrf: options.csrf,
    'DynamicModel[academicyear]': yearOpt.value,
    'DynamicModel[semesterid]': semOpt.value,
  });
  const listRes = await upstream(
    '/index.php?r=studentattendance%2Fstudentdailyattendance%2Fcourselist',
    state,
    'POST',
    formBody,
  );
  if (listRes.status === 302 || listRes.status === 303) {
    throw new RegisterError('ERP session expired. Please sign in again.', 401, 'SESSION_EXPIRED');
  }
  if (listRes.status !== 200) {
    throw new RegisterError('ERP course list request was rejected.', 502, 'ERP_UNAVAILABLE');
  }
  const listHtml = await listRes.text();
  if (listHtml.length > 2_000_000) {
    throw new RegisterError('Unexpected ERP attendance response size.', 502, 'ERP_INVALID_RESPONSE');
  }
  if (isLoginOrExpiredHtml(listHtml)) {
    throw new RegisterError('ERP session expired. Please sign in again.', 401, 'SESSION_EXPIRED');
  }

  const links = extractAttendanceRegisterLinks(listHtml);
  const matching = links.filter(
    (item) => item.courseCode === params.courseCode && item.component === params.component,
  );
  if (matching.length === 0) {
    throw new RegisterError(
      'Requested course component does not belong to the active attendance list.',
      404,
      'COMPONENT_NOT_FOUND',
    );
  }

  const exact = params.section
    ? matching.find((item) => item.section === params.section) || matching[0]
    : matching[0];
  const validated = exact.registerPath ? validateRegisterHref(exact.registerPath) : null;
  if (!validated) {
    throw new RegisterError(
      'Attendance register is not available for this course component.',
      404,
      'REGISTER_UNAVAILABLE',
    );
  }

  return { path: validated, courseName: exact.courseName };
}

async function fetchAndParseRegister(
  state: ERPState,
  registerPath: string,
  context: {
    courseCode: string;
    courseName?: string;
    component: LtpsPart;
    section?: string;
    academicYear: string;
    semester: string;
  },
): Promise<AttendanceRegisterData> {
  const safePath = validateRegisterHref(registerPath);
  if (!safePath) {
    throw new RegisterError('Invalid attendance register reference.', 400, 'INVALID_REGISTER_REF');
  }

  const res = await upstream(safePath, state, 'GET');
  if (res.status === 302 || res.status === 303) {
    const loc = (res.headers.get('location') || '').toLowerCase();
    if (loc.includes('site/login') || loc.includes('login')) {
      throw new RegisterError('ERP session expired. Please sign in again.', 401, 'SESSION_EXPIRED');
    }
    throw new RegisterError('ERP redirected away from attendance register.', 502, 'ERP_REDIRECT');
  }
  if (res.status !== 200) {
    console.warn('[attendance-register] upstream getindicregister non-200 status:', res.status);
    throw new RegisterError(
      `ERP failed to return attendance register details (HTTP ${res.status}).`,
      502,
      'ERP_UNAVAILABLE',
    );
  }

  const html = await res.text();
  if (html.length > 2_000_000) {
    throw new RegisterError('Unexpected ERP register response size.', 502, 'ERP_INVALID_RESPONSE');
  }
  if (isLoginOrExpiredHtml(html)) {
    throw new RegisterError('ERP session expired. Please sign in again.', 401, 'SESSION_EXPIRED');
  }

  try {
    return parseAttendanceRegisterHtml(html, context);
  } catch (err) {
    if (err instanceof Error && err.message === 'ERP_SESSION_EXPIRED') {
      throw new RegisterError('ERP session expired. Please sign in again.', 401, 'SESSION_EXPIRED');
    }
    throw new RegisterError(
      err instanceof Error ? err.message : 'Unable to parse ERP attendance register table.',
      502,
      'ERP_PARSE_ERROR',
    );
  }
}

export async function POST(request: Request) {
  return withObservedRequest(async () => {
    if (!testingEnabled) return fail('Private ERP testing is unavailable', 503, 'ERP_DISABLED');
    if (!(await isFeatureFlagEnabled('attendance_register'))) {
      return fail(
        'Detailed Attendance Register is temporarily disabled.',
        503,
        'ATTENDANCE_REGISTER_DISABLED',
      );
    }
    if (!(await validOrigin())) return fail('Origin rejected', 403, 'ORIGIN_REJECTED');

    const state = await getERPState();
    if (!state || state.phase !== 'authenticated' || !state.studentId) {
      return fail('Session expired', 401, 'SESSION_EXPIRED');
    }
    if (!validateCSRF(state.csrf, request.headers.get('x-attendly-csrf'))) {
      return fail('Invalid CSRF token', 403, 'CSRF_INVALID');
    }

    try {
      if (Number(request.headers.get('content-length') || '0') > 4096) {
        return fail('Request too large', 400, 'PAYLOAD_TOO_LARGE');
      }
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return fail('Invalid request payload', 400, 'INVALID_PAYLOAD');
      }

      for (const forbiddenKey of FORBIDDEN_URL_FIELDS) {
        if (forbiddenKey in body) {
          return fail('Raw external register URLs are not permitted.', 400, 'FORBIDDEN_URL_PARAM');
        }
      }

      const academicYear = String(body.academicYear || '').trim();
      const semester = String(body.semester || '').trim();
      const courseCode = String(body.courseCode || '').trim();
      const componentRaw = String(body.component || '').trim().toUpperCase();
      const section = typeof body.section === 'string' ? body.section.trim().slice(0, 40) : '';
      const registerToken = typeof body.registerToken === 'string' ? body.registerToken.trim() : '';
      const forceRefresh = body.refresh === true;

      if (!academicYear || academicYear.length > 40 || !semester || semester.length > 40) {
        return fail('Valid academicYear and semester are required.', 400, 'INVALID_TERM');
      }
      if (!/^[A-Za-z0-9_.-]{2,24}$/.test(courseCode)) {
        return fail('Invalid courseCode.', 400, 'INVALID_COURSE');
      }
      if (!['L', 'T', 'P', 'S'].includes(componentRaw)) {
        return fail('Invalid LTPS component.', 400, 'INVALID_COMPONENT');
      }
      const component = componentRaw as LtpsPart;

      const sessionKey = deriveSessionKey(state.csrf);
      const cacheKey = `${sessionKey}|${state.studentId}|${academicYear}|${semester}|${courseCode}|${component}|${section}`;

      if (!forceRefresh) {
        const cached = registerCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
          return NextResponse.json(
            { success: true, data: cached.data },
            { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } },
          );
        }
      }

      if (!forceRefresh) {
        const existingPromise = inFlightRegisters.get(cacheKey);
        if (existingPromise) {
          const data = await existingPromise;
          return NextResponse.json(
            { success: true, data },
            { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } },
          );
        }
      }

      let sealedPath: string | null = null;
      if (registerToken) {
        const opened = openRegisterToken(registerToken, {
          studentId: state.studentId,
          sessionKey,
          courseCode,
          component,
          academicYear,
          semester,
          section: section || undefined,
        });
        if (!opened) {
          return fail(
            'Register token does not match the authenticated session or course component.',
            403,
            'REGISTER_TOKEN_INVALID',
          );
        }
        sealedPath = opened.registerPath;
      }

      const task = (async (): Promise<AttendanceRegisterData> => {
        if (sealedPath) {
          try {
            return await fetchAndParseRegister(state, sealedPath, {
              courseCode,
              component,
              section,
              academicYear,
              semester,
            });
          } catch {
            // Re-sync fresh register href from ERP courselist once if token rotated/expired upstream;
            // resolveVerifiedRegisterPathFromErp will raise 401 SESSION_EXPIRED if session truly ended.
            const fresh = await resolveVerifiedRegisterPathFromErp(state, {
              academicYear,
              semester,
              courseCode,
              component,
              section,
            });
            return fetchAndParseRegister(state, fresh.path, {
              courseCode,
              courseName: fresh.courseName,
              component,
              section,
              academicYear,
              semester,
            });
          }
        }

        const resolved = await resolveVerifiedRegisterPathFromErp(state, {
          academicYear,
          semester,
          courseCode,
          component,
          section,
        });
        return fetchAndParseRegister(state, resolved.path, {
          courseCode,
          courseName: resolved.courseName,
          component,
          section,
          academicYear,
          semester,
        });
      })();

      inFlightRegisters.set(cacheKey, task);
      try {
        const data = await task;
        pruneRegisterCache();
        registerCache.set(cacheKey, {
          data,
          expiresAt: Date.now() + REGISTER_CACHE_TTL_MS,
        });
        await setERPState(state);
        return NextResponse.json(
          { success: true, data },
          { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } },
        );
      } finally {
        if (inFlightRegisters.get(cacheKey) === task) {
          inFlightRegisters.delete(cacheKey);
        }
      }
    } catch (err) {
      if (err instanceof RegisterError) {
        if (err.status === 401) {
          await clearERPState().catch(() => {});
        }
        return fail(err.message, err.status, err.code);
      }
      return failFromCatch(err, 'Could not retrieve detailed attendance register.', 502);
    }
  });
}
