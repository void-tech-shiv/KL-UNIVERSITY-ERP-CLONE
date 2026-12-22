import 'server-only';
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { load } from 'cheerio/slim';
import {
  usesAttendanceRegisterGet,
  usesCoursesDocumentGet,
  usesDisciplineDocumentGet,
  usesHandoutDetailGet,
  usesHandoutsByIdPost,
  usesHandoutsDocumentGet,
  usesInternalMarksDocumentGet,
  usesInternalMarksSubRouteGet,
  usesOutpassHourlyDocumentGet,
  usesOutpassListDocumentGet,
  usesPaymentsDocumentGet,
  usesPaymentsSubRouteGet,
  usesPjaxLogin,
  usesProfileDocumentGet,
  usesTimetableDocumentGet,
} from './erp_pjax';
import { executeWithUpstreamResilience, UpstreamResilienceError } from './erp_resilience';
import { isValidRequestOrigin } from './erp_origin';
import { erpRequestTimeoutMs } from './erp_transport';
import { recordErrorStatus, recordUpstreamLatency, removeActiveSession, touchActiveSession } from './observability';

const ROOT = 'https://newerp.kluniversity.in';
const NAME = 'attendly_private_erp';
export const testingEnabled =
  process.env.ERP_PRIVATE_TEST_ENABLED === '1' && process.env.VERCEL_ENV !== 'production';

export type ERPState = {
  phase: 'challenge' | 'authenticated';
  expires: number;
  csrf: string;
  upstream: Record<string,string>;
  formToken?: string;
  loginAction?: string;
  studentId?: string;
};

function secret(): Buffer {
  const v = process.env.ERP_SESSION_SECRET || '';
  if (!/^[a-f0-9]{64}$/i.test(v)) throw new Error('ERP session encryption is not configured');
  return Buffer.from(v, 'hex');
}

export function fail(message: string, status = 400, code?: string) {
  recordErrorStatus(status);
  return Response.json(
    { error: message, ...(code ? { code } : {}) },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );
}

export function failFromCatch(err: unknown, fallbackMessage: string, fallbackStatus = 502): Response {
  if (err instanceof UpstreamResilienceError) {
    return Response.json(
      { error: err.message, code: err.code },
      {
        status: err.status,
        headers: {
          'Cache-Control': 'private, no-store',
          'Retry-After': String(err.retryAfterSec),
        },
      },
    );
  }
  if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
    recordErrorStatus(504, 'timeout');
    return Response.json(
      { error: 'University ERP timed out. Please retry in a moment.', code: 'UPSTREAM_TIMEOUT' },
      { status: 504, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }
  return fail(fallbackMessage, fallbackStatus);
}

export async function validOrigin(): Promise<boolean> {
  const h = await headers();
  return isValidRequestOrigin({
    origin: h.get('origin'),
    host: h.get('host'),
    referer: h.get('referer'),
    secFetchSite: h.get('sec-fetch-site'),
    secFetchMode: h.get('sec-fetch-mode'),
    secFetchDest: h.get('sec-fetch-dest'),
    secFetchUser: h.get('sec-fetch-user'),
    clientHeader: h.get('x-attendly-client'),
    nodeEnv: process.env.NODE_ENV,
  });
}

function url(path: string) {
  const u = new URL(path, ROOT);
  if (u.origin !== ROOT || u.username || u.password) throw new Error('Unexpected ERP origin');
  return u.toString();
}

function upstreamCookie(upstream: Record<string,string>): string {
  return Object.entries(upstream).map(([key,value]) => key + '=' + value).join('; ');
}

function mergeCookies(out: Record<string,string>, res: Response) {
  // Keep only short cookie NAME=value pairs, not attributes, nor response HTML.
  const set: string[] = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')!] : []);
  for (const line of set) {
    const pair = line.split(';', 1)[0];
    const index = pair.indexOf('=');
    if (index < 1) continue;
    const name = pair.slice(0,index).trim(), value = pair.slice(index+1).trim();
    if (/^[\w-]{1,100}$/.test(name) && value.length <= 2000 && (name in out || Object.keys(out).length <= 15))
      out[name] = value;
  }
}
export async function upstream(
  path: string,
  state: ERPState | {upstream: Record<string,string>; csrf?: string},
  method = 'GET',
  body?: URLSearchParams | FormData,
  options?: { actorKey?: string; erpCsrfToken?: string },
) {
  const target=url(path);
  const timetableDocumentGet=usesTimetableDocumentGet(method,target);
  const attendanceRegisterGet=usesAttendanceRegisterGet(method,target);
  const coursesDocumentGet=usesCoursesDocumentGet(method,target);
  const profileDocumentGet=usesProfileDocumentGet(method,target);
  const disciplineDocumentGet=usesDisciplineDocumentGet(method,target);
  const paymentsDocumentGet=usesPaymentsDocumentGet(method,target);
  const internalMarksDocumentGet=usesInternalMarksDocumentGet(method,target);
  const internalMarksSubRouteGet=usesInternalMarksSubRouteGet(method,target);
  const handoutsDocumentGet=usesHandoutsDocumentGet(method,target);
  const handoutsByIdPost=usesHandoutsByIdPost(method,target);
  const handoutDetailGet=usesHandoutDetailGet(method,target);
  const outpassListDocumentGet=usesOutpassListDocumentGet(method,target);
  const outpassHourlyDocumentGet=usesOutpassHourlyDocumentGet(method,target);
  const paymentsSubRouteGet=usesPaymentsSubRouteGet(method,target);
  const officialLoginPost=usesPjaxLogin(method,target);
  const actorKey =
    (typeof options?.actorKey === 'string' && options.actorKey.length > 0
      ? options.actorKey
      : typeof state.csrf === 'string'
        ? state.csrf.slice(0, 16)
        : '');
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const response = await executeWithUpstreamResilience({
    actorKey,
    method,
    perform: () => fetch(target, {
      method, redirect: 'manual', cache: 'no-store',
      headers: {
        ...(Object.keys(state.upstream).length ? {'Cookie': upstreamCookie(state.upstream)} : {}),
        // Match the ordinary same-site request context of the official ERP form.
        // Yii and front-end validation may require Origin/Referer checks.
        ...(method === 'POST' ? {
          // Browser submits the observed Yii login form as multipart/form-data.
          // Let fetch generate the boundary automatically for FormData.
          ...(body instanceof FormData ? {} : {
            'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8',
          }),
          'X-Requested-With':'XMLHttpRequest',
          ...(options?.erpCsrfToken ? {'X-CSRF-Token': options.erpCsrfToken} : {}),
          // Official NewERP login is handled by Yii/PJAX. Use PJAX only
          // for the login submission; attendance requests remain unchanged.
          ...(officialLoginPost ? {'X-PJAX':'true'} : {}),
          'Origin':ROOT,
          'Referer':handoutsByIdPost
            ?ROOT+'/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Fgetstudentcourseshandouts'
            :ROOT+'/',
          'Accept':handoutsByIdPost?'text/plain, */*; q=0.01':'text/html, */*; q=0.01',
        } : {
          // The university timetable result is a browser-addressable GET page.
          // Do not send PJAX or XHR headers for it: they can change the HTML shape.
          // Leave all other GET routes (attendance, CGPA, seating, CAPTCHA) untouched.
          ...((attendanceRegisterGet || internalMarksSubRouteGet || handoutDetailGet) ? {
            'X-Requested-With':'XMLHttpRequest',
            ...(options?.erpCsrfToken ? {'X-CSRF-Token': options.erpCsrfToken} : {}),
          } : {}),
          'Referer':attendanceRegisterGet
            ?ROOT+'/index.php?r=studentattendance%2Fstudentdailyattendance%2Fsearchgetinput'
            :timetableDocumentGet
              ?ROOT+'/index.php?r=timetables%2Funiversitymasteracademictimetableview%2Findexstudentindisearch'
              :coursesDocumentGet||disciplineDocumentGet
                ?ROOT+'/index.php?r=studentinfo%2Fstudentprofileinfo%2Fviewprofileindi'
                :paymentsSubRouteGet
                  ?ROOT+'/index.php?r=feepayments%2Fstudentfeeorderdetailsinfo%2Fmy_fee_orders'
                  :internalMarksSubRouteGet
                    ?ROOT+'/index.php?r=studentinfo%2Fstudentendexamresult%2Fgetstudentinternalmarks'
                    :handoutDetailGet
                      ?ROOT+'/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Fgetstudentcourseshandouts'
                      :outpassHourlyDocumentGet
                        ?ROOT+'/index.php?r=hostel%2Fhostel-student-outpass-requests-info%2Fmy_outpass_list'
                        :profileDocumentGet||paymentsDocumentGet||internalMarksDocumentGet||handoutsDocumentGet||outpassListDocumentGet
                          ?ROOT+'/index.php'
                          :ROOT+'/',
          ...((attendanceRegisterGet||internalMarksSubRouteGet||handoutDetailGet)?{
            'Accept':'text/html, */*; q=0.01',
          }:timetableDocumentGet?{
            'Accept':'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          }:coursesDocumentGet||profileDocumentGet||disciplineDocumentGet||paymentsDocumentGet||internalMarksDocumentGet||handoutsDocumentGet||outpassListDocumentGet||outpassHourlyDocumentGet?{
            'Accept':'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          }:paymentsSubRouteGet?{
            'Accept':'text/html,application/xhtml+xml,application/xml;q=0.9,application/pdf,image/webp,*/*;q=0.8',
          }:{})
        }),
      }, body,
      signal: AbortSignal.timeout(erpRequestTimeoutMs(officialLoginPost)),
    }),
  });
  const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
  recordUpstreamLatency(elapsed);
  mergeCookies(state.upstream, response);
  if (response.status >= 300 && response.status < 400) return response;
  const length = Number(response.headers.get('content-length') || '0');
  const maxContentLength = profileDocumentGet ? 16_000_000 : paymentsSubRouteGet ? 6_000_000 : 2_000_000;
  if (length > maxContentLength) throw new Error('Unexpected ERP response size');
  return response;
}
export { UpstreamResilienceError };

function seal(data: ERPState): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secret(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(data),'utf8'),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),body]).toString('base64url');
}

function open(value?: string): ERPState | null {
  if (!value || value.length > 8000) return null;
  try {
    const bytes = Buffer.from(value,'base64url');
    if (bytes.length < 30) return null;
    const decipher = createDecipheriv('aes-256-gcm',secret(),bytes.subarray(0,12));
    decipher.setAuthTag(bytes.subarray(12,28));
    const plain = Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]);
    const state = JSON.parse(plain.toString('utf8')) as ERPState;
    if (!state || typeof state.expires !== 'number' || state.expires < Date.now()) return null;
    if (!['challenge','authenticated'].includes(state.phase) || !state.csrf || !state.upstream) return null;
    return state;
  } catch { return null; }
}
function opaqueSessionKey(csrf: string): string {
  return createHash('sha256').update(csrf).digest('hex').slice(0, 16);
}

export async function getERPState() {
  const state = open((await cookies()).get(NAME)?.value);
  if (state?.phase === 'authenticated' && state.csrf) {
    touchActiveSession(opaqueSessionKey(state.csrf));
  }
  return state;
}
export async function setERPState(state: ERPState) {
  const cookieStore = await cookies();
  const sealed = seal(state);
  if (sealed.length > 3800) throw new Error('ERP session exceeds cookie limit');
  cookieStore.set(NAME, sealed, {
    httpOnly: true, secure: process.env.NODE_ENV === 'production',
    sameSite:'strict', path:'/api', maxAge: Math.max(1,Math.floor((state.expires-Date.now())/1000)),
  });
}
export async function clearERPState() {
  const cookieStore = await cookies();
  const prev = open(cookieStore.get(NAME)?.value);
  if (prev?.csrf) {
    removeActiveSession(opaqueSessionKey(prev.csrf));
  }
  cookieStore.delete({ name: NAME, path: '/api' });
  cookieStore.delete({ name: NAME, path: '/api/erp' });
}
export function freshCSRF() { return randomBytes(24).toString('base64url'); }
export function validateCSRF(actual:string, expected:string | null) {
  if (!expected || !actual || expected.length !== actual.length) return false;
  return timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}

export function findLogin(html:string) {
  const $ = load(html, { xml: { xmlMode: false } });
  const form = $('form').filter((_,el) =>
    $(el).find('input[name="LoginForm[username]"]').length > 0 &&
    $(el).find('input[name="LoginForm[password]"]').length > 0 &&
    $(el).find('input[name="LoginForm[captcha]"]').length > 0
  ).first();
  if (!form.length) throw new Error('ERP login form changed');
  const csrf = form.find('input[name="_csrf"]').attr('value') ||
    $('input[name="_csrf"]').first().attr('value');
  const captcha = $('img[src*="captcha"]').first().attr('src');
  const action = form.attr('action') || '/index.php?r=site%2Flogin';
  if (!csrf || !captcha) throw new Error('ERP CAPTCHA or token not found');
  return { csrf, captcha: url(captcha), action: url(action) };
}

export function termOptions(html:string) {
  const $=load(html, { xml: { xmlMode: false } });
  function options(name:string) {
    const select = $('select').filter((_,e)=> $(e).attr('name')===name).first();
    if(!select.length) throw new Error('ERP term selection changed');
    return select.find('option').toArray().map(el=>({
      label: $(el).text().trim(), value: String($(el).attr('value')||'')
    })).filter(x=> x.label && /^\d+$/.test(x.value));
  }
  const csrf=$('input[name="_csrf"]').first().attr('value') || $('meta[name="csrf-token"]').attr('content');
  if (!csrf) throw new Error('ERP attendance token missing');
  return { csrf, years:options('DynamicModel[academicyear]'),
                semesters:options('DynamicModel[semesterid]') };
}

export type Counts = { attended:number, conducted:number };
export type Course = { code:string, name:string, components:Partial<Record<'L'|'T'|'P'|'S',Counts>> };
export function parseAttendance(html:string): Course[] {
  const $=load(html, { xml: { xmlMode: false } }), required=['coursecode','coursedesc','ltps','total conducted','total attended'];
  let result: Course[] | null=null;
  $('table').each((_,table)=>{
    const head=$(table).find('thead th').toArray().map(th=>$(th).text().trim().toLowerCase().replace(/\s+/g,' '));
    if(!required.every(x=>head.includes(x))) return;
    const idx=(name:string)=>head.indexOf(name);
    const groups=new Map<string,Course>();const seen=new Set<string>();
    $(table).find('tbody tr, :scope > tr').each((_,tr)=>{
      const cells=$(tr).children('td').toArray().map(td=>$(td).text().trim());
      if(cells.length<Math.max(...required.map(idx))+1) return;
      const code=cells[idx('coursecode')], name=cells[idx('coursedesc')];
      const part=cells[idx('ltps')] as 'L'|'T'|'P'|'S';
      const section=idx('section')>=0?cells[idx('section')]:'';
      const attended=Number(cells[idx('total attended')]);
      const conducted=Number(cells[idx('total conducted')]);
      const key=code+'|'+part+'|'+section;
      if(!code || !name || !['L','T','P','S'].includes(part) ||
        !/^\d+$/.test(cells[idx('total attended')]) ||
        !/^\d+$/.test(cells[idx('total conducted')]) ||
        attended>conducted || seen.has(key)) throw new Error('Invalid ERP attendance row');
      seen.add(key);
      const group=groups.get(code)||{code,name,components:{}};
      if(group.name!==name) throw new Error('Conflicting course name');
      const counts=group.components[part]||{attended:0,conducted:0};
      group.components[part]={attended:counts.attended+attended, conducted:counts.conducted+conducted};
      groups.set(code,group);
    });
    result=[...groups.values()];
    return false;
  });
  if(result===null) throw new Error('ERP attendance table not found');
  return result;
}
