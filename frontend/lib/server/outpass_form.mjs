// The ERP is the only form authority. Never accept an action, student, approval,
// hidden field, or ERP token from the client. A changed form falls back to ERP.
import { load } from 'cheerio/slim';
import { ERP_OUTPASS_HOURLY_URL } from '../outpass_helpers_core.mjs';

const meals = ['breakfast', 'lunch', 'snack', 'dinner'];
const local = ['date', 'outtime', 'intime', 'reason', ...meals];
const home = ['outdatetime', 'indatetime', 'reason'];
const names = new Map([
  ['applieddate', 'date'], ['outingdate', 'date'], ['snacks', 'snack'],
  ['departuretime', 'outtime'], ['returntime', 'intime'],
  ['outingreason', 'reason'],
]);
const slot = /^(?:[01]\d|2[0-3]):(?:00|30)(?::00)?$/;

function isStudentAction(action) {
  try {
    const u = new URL(action || '', ERP_OUTPASS_HOURLY_URL);
    const official = new URL(ERP_OUTPASS_HOURLY_URL);
    return !u.username && !u.password && !u.hash && u.origin === official.origin &&
      u.pathname === official.pathname && [...u.searchParams].length === 1 &&
      u.searchParams.get('r') === official.searchParams.get('r');
  } catch {
    return false;
  }
}

function binding($, form) {
  if (form.attr('method')?.toLowerCase() !== 'post' || !isStudentAction(form.attr('action')) ||
      form.find('[formaction], [formmethod], [form], [disabled][type="submit"], fieldset[disabled]').length ||
      (form.attr('enctype') || 'application/x-www-form-urlencoded') !== 'application/x-www-form-urlencoded') return null;
  const csrf = form.find('input[type="hidden"][name="_csrf"]:not([disabled])');
  if (csrf.length !== 1 || !csrf.attr('value')?.trim()) return null;
  const fields = new Map();
  let model;
  for (const node of form.find('input[name], textarea[name], select[name], button[name]').toArray()) {
    const control = $(node);
    const name = control.attr('name');
    if (name === '_csrf' && node === csrf[0]) continue;
    if (control.is('[disabled], [readonly], [multiple]')) return null;
    const match = /^(?:([A-Za-z]\w*)\[([A-Za-z]\w*)\]|([A-Za-z]\w*))$/.exec(name);
    if (!match) return null;
    const prefix = match[1] || '';
    if (model !== undefined && prefix !== model) return null;
    if (prefix && (!/outpass/i.test(prefix) || /approv|warden|cancel/i.test(prefix))) return null;
    model = prefix;
    const normalized = (match[2] || match[3]).replaceAll('_', '').toLowerCase();
    const key = names.get(normalized) || normalized;
    if (fields.has(key)) return null;
    const options = control.find('option[value]:not([disabled])').toArray()
      .filter(o => !$(o).parents('optgroup[disabled]').length)
      .map(o => $(o).attr('value')).filter(Boolean);
    fields.set(key, { name, control, options });
  }
  const isHome = fields.has('outdatetime');
  const keys = isHome ? home : local;
  if (fields.size !== keys.length || !keys.every(k => fields.has(k))) return null;
  if (!fields.get('reason').control.is('textarea, input[type="text"], input:not([type])')) return null;
  const slots = {};
  if (isHome) {
    if (!['indatetime','outdatetime'].every(k =>
      fields.get(k).control.is('input[type="datetime-local"]'))) return null;
  } else {
    if (!fields.get('date').control.is('input[type="date"]')) return null;
    for (const key of ['outtime','intime']) {
      const { control, options } = fields.get(key);
      if (!control.is('select') || control.attr('onchange')) return null;
      const values = options.filter(v => slot.test(v));
      const map = new Map(values.map(value => [value.slice(0, 5), value]));
      if (!map.size || map.size !== values.length) return null;
      slots[key] = map;
    }
    for (const key of meals) {
      const { control, options } = fields.get(key);
      if (!control.is('select') || !['YES', 'NO'].every(v => options.includes(v))) return null;
    }
  }
  return { kind: isHome ? 'multiday' : 'hourly', csrf: csrf.attr('value'), fields, slots };
}

function verifiedForms(html, studentId) {
  if (!html || html.length > 4500000 || !/^\d{5,24}$/.test(studentId)) return [];
  const $ = load(html);
  const identity = $('.profile_bg .fs-5, .navbar-nav, .user-header, .student-id').text();
  const ids = [...identity.matchAll(/(?:University|Student)\s*ID\s*[:#-]?\s*(\d{5,24})/gi)];
  if (!ids.length || ids.some(m => m[1] !== studentId) ||
      $('.alert-danger, .alert-warning, .error-summary, .help-block-error').text().trim()) return [];
  const forms = $('form').toArray().map(f => binding($, $(f))).filter(Boolean);
  return forms.filter(f => forms.filter(x => x.kind === f.kind).length === 1);
}

// Safe subset only. Field names and ERP CSRF never leave the server.
export function readOutpassOptions(html, studentId) {
  const forms = verifiedForms(html, studentId);
  const hourly = forms.find(f => f.kind === 'hourly');
  return {
    directSubmissionVerified: Boolean(hourly),
    directMultiDaySubmissionVerified: forms.some(f => f.kind === 'multiday'),
    ...(hourly ? {
      departureTimes: [...hourly.slots.outtime.keys()].sort(),
      returnTimes: [...hourly.slots.intime.keys()].sort(),
    } : {}),
  };
}

export function bindStudentRequest(html, studentId, submission) {
  const form = verifiedForms(html, studentId).find(f => f.kind === submission.category);
  if (!form) return null;
  const body = new URLSearchParams({ _csrf: form.csrf });
  const put = (key, value) => body.set(form.fields.get(key).name, value);
  const permitted = (key, value) => {
    const { control } = form.fields.get(key);
    return (!control.attr('min') || value >= control.attr('min')) &&
      (!control.attr('max') || value <= control.attr('max'));
  };
  if (form.kind === 'hourly') {
    const out = form.slots.outtime.get(submission.outTime);
    const back = form.slots.intime.get(submission.inTime);
    if (!out || !back || !permitted('date', submission.appliedDateIso)) return null;
    put('date', submission.appliedDateIso);
    put('outtime', out);
    put('intime', back);
    for (const key of meals) put(key, submission.meals[key] === 'required' ? 'YES' : 'NO');
  } else {
    const out = submission.appliedDateIso + 'T' + submission.outTime;
    const back = submission.returnDateIso + 'T' + submission.inTime;
    if (!permitted('outdatetime', out) || !permitted('indatetime', back)) return null;
    put('outdatetime', out);
    put('indatetime', back);
  }
  put('reason', submission.reason);
  return body;
}
