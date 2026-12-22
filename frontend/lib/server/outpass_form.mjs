// The ERP is the only form authority. Never accept an action, student, approval,
// hidden field, or ERP token from the client. A changed form falls back cleanly.
import { load } from 'cheerio/slim';
import { ERP_OUTPASS_HOURLY_URL } from '../outpass_helpers_core.mjs';

const meals = ['breakfast', 'lunch', 'snack', 'dinner'];
const local = ['date', 'outtime', 'intime', 'reason', ...meals];
const home = ['outdatetime', 'indatetime', 'reason'];
const names = new Map([
  ['applieddate', 'date'],
  ['outingdate', 'date'],
  ['hostotpiiddate', 'date'],
  ['snacks', 'snack'],
  ['departuretime', 'outtime'],
  ['returntime', 'intime'],
  ['hostotpiidouttime', 'outtime'],
  ['hostotpiidintime', 'intime'],
  ['outingreason', 'reason'],
  ['hostotpiidotpassreason', 'reason'],
  ['hostotpiidprofileid', 'profileid'],
  ['hostotpiidbrekfastrequired', 'breakfast'],
  ['hostotpiidbreakfastrequired', 'breakfast'],
  ['hostotpiidlunchrequired', 'lunch'],
  ['hostotpiidsnackrequired', 'snack'],
  ['hostotpiiddinnerrequired', 'dinner'],
]);
const slot = /^(?:[01]\d|2[0-3]):(?:00|30)(?::00)?$/;
const ALLOWED_ACTIONS = new Set([
  'hostel/hostel-student-outpass-requests-info/apply_outpass',
  'hostel/hostel-student-outpass-requests-info/apply_outpass2',
]);

function isStudentAction(action) {
  try {
    const u = new URL(action || '', ERP_OUTPASS_HOURLY_URL);
    const official = new URL(ERP_OUTPASS_HOURLY_URL);
    const route = u.searchParams.get('r') || '';
    return (
      !u.username &&
      !u.password &&
      !u.hash &&
      u.origin === official.origin &&
      u.pathname === official.pathname &&
      [...u.searchParams].length === 1 &&
      ALLOWED_ACTIONS.has(route)
    );
  } catch {
    return false;
  }
}

function binding($, form) {
  if (
    form.attr('method')?.toLowerCase() !== 'post' ||
    !isStudentAction(form.attr('action')) ||
    form.find('[formaction], [formmethod], [form], [disabled][type="submit"], fieldset[disabled]').length ||
    (form.attr('enctype') || 'application/x-www-form-urlencoded') !== 'application/x-www-form-urlencoded'
  ) {
    return null;
  }

  const csrf = form.find('input[type="hidden"][name="_csrf"]:not([disabled])');
  if (csrf.length !== 1 || !csrf.attr('value')?.trim()) return null;

  const fields = new Map();
  let model;
  let profileHidden = null;

  for (const node of form.find('input[name], textarea[name], select[name], button[name]').toArray()) {
    const control = $(node);
    const name = control.attr('name');
    if (name === '_csrf' && node === csrf[0]) continue;
    const isHidden = control.is('input[type="hidden"]');
    const match = /^(?:([A-Za-z]\w*)\[([A-Za-z]\w*)\]|([A-Za-z]\w*))$/.exec(name || '');
    if (!match) return null;
    const prefix = match[1] || '';
    if (model !== undefined && prefix !== model) return null;
    if (prefix && (!/outpass/i.test(prefix) || /approv|warden|cancel/i.test(prefix))) return null;
    model = prefix;

    const normalized = (match[2] || match[3]).replaceAll('_', '').toLowerCase();
    const key = names.get(normalized) || normalized;

    // Preserve ERP-rendered hidden profile ID without exposing it; ignore Yii2 radio empty hidden twins.
    if (isHidden) {
      if (key === 'profileid') {
        const val = control.attr('value') || '';
        if (!val.trim()) return null;
        profileHidden = { name, value: val };
      }
      continue;
    }

    if (control.is('[readonly], [multiple]')) return null;

    if (control.is('input[type="radio"]')) {
      if (control.is('[disabled]')) return null;
      const val = (control.attr('value') || '').trim();
      const prev = fields.get(key);
      if (prev) {
        if (!prev.isRadio || prev.name !== name) return null;
        if (val) prev.options.push(val);
      } else {
        fields.set(key, { name, control, options: val ? [val] : [], isRadio: true });
      }
      continue;
    }

    if (fields.has(key)) return null;

    // Krajee DepDrop in_time select starts disabled with 0 options until out_time is selected.
    const isDepDropInTime = key === 'intime' && control.is('select') && (control.attr('id') === 'subcat-id1' || control.hasClass('depdrop-custom') || control.is('[disabled]'));
    if (control.is('[disabled]') && !isDepDropInTime) return null;

    const options = control
      .find('option[value]:not([disabled])')
      .toArray()
      .filter((o) => !$(o).parents('optgroup[disabled]').length)
      .map((o) => $(o).attr('value'))
      .filter(Boolean);

    fields.set(key, { name, control, options, isRadio: false, isDepDropInTime });
  }

  const actionUrl = new URL(form.attr('action') || '', ERP_OUTPASS_HOURLY_URL);
  const actionRoute = actionUrl.searchParams.get('r') || '';
  const isHomeByRoute = actionRoute.endsWith('apply_outpass2');
  const isHome = fields.has('outdatetime') || (isHomeByRoute && !fields.has('date') && fields.has('outtime') && fields.has('intime'));

  if (isHome && !fields.has('outdatetime') && fields.has('outtime') && fields.has('intime')) {
    fields.set('outdatetime', { ...fields.get('outtime'), isTextDateTime: true });
    fields.set('indatetime', { ...fields.get('intime'), isTextDateTime: true });
    fields.delete('outtime');
    fields.delete('intime');
  }

  const keys = isHome ? home : local;
  if (fields.size !== keys.length || !keys.every((k) => fields.has(k))) return null;
  if (!fields.get('reason').control.is('textarea, input[type="text"], input:not([type])')) return null;

  const slots = {};
  let dateInputKind = 'date';
  let homeDateTimeFormat = 'iso';
  let depDropInTime = false;

  if (isHome) {
    const outField = fields.get('outdatetime');
    const inField = fields.get('indatetime');
    const bothDatetimeLocal = [outField, inField].every((f) => f.control.is('input[type="datetime-local"]'));
    const bothText = [outField, inField].every((f) => f.control.is('input[type="text"], input:not([type])'));
    if (!bothDatetimeLocal && !bothText) return null;
    homeDateTimeFormat = bothText ? 'space-seconds' : 'iso';
  } else {
    const dateField = fields.get('date');
    if (dateField.control.is('input[type="text"]')) {
      dateInputKind = 'text';
    } else if (!dateField.control.is('input[type="date"]')) {
      return null;
    }

    for (const key of ['outtime', 'intime']) {
      const { control, options, isDepDropInTime } = fields.get(key);
      if (!control.is('select') || control.attr('onchange')) return null;
      if (key === 'intime' && isDepDropInTime && options.length === 0) {
        depDropInTime = true;
        slots[key] = new Map();
        continue;
      }
      const values = options.filter((v) => slot.test(v));
      const map = new Map(values.map((value) => [value.slice(0, 5), value]));
      if (!map.size || map.size !== values.length) return null;
      slots[key] = map;
    }

    for (const key of meals) {
      const { control, options, isRadio } = fields.get(key);
      const validControl = isRadio || control.is('select');
      if (!validControl || !['YES', 'NO'].every((v) => options.includes(v))) return null;
    }
  }

  return {
    kind: isHome ? 'multiday' : 'hourly',
    csrf: csrf.attr('value'),
    profileHidden,
    fields,
    slots,
    dateInputKind,
    homeDateTimeFormat,
    depDropInTime,
  };
}

function verifiedForms(html, studentId) {
  if (!html || html.length > 4500000 || !/^\d{5,24}$/.test(studentId)) return [];
  const $ = load(html);
  const identity = $(
    '.profile_bg .fs-5, .navbar-nav, .user-header, .student-id, .mainlayout_user .text-elipse',
  ).text();
  const explicitIds = [...identity.matchAll(/(?:University|Student)\s*ID\s*[:#-]?\s*(\d{5,24})/gi)].map(
    (m) => m[1],
  );
  const bareIds = [...identity.matchAll(/\b(\d{7,15})\b/g)].map((m) => m[1]);
  const ids = explicitIds.length ? explicitIds : bareIds;
  if (
    !ids.length ||
    !ids.includes(studentId) ||
    ids.some((id) => id !== studentId) ||
    $('.alert-danger, .alert-warning, .error-summary, .help-block-error').text().trim()
  ) {
    return [];
  }
  const forms = $('form').toArray().map((f) => binding($, $(f))).filter(Boolean);
  return forms.filter((f) => forms.filter((x) => x.kind === f.kind).length === 1);
}

// Safe subset only. Field names, profile IDs, and ERP CSRF never leave the server.
export function readOutpassOptions(html, studentId) {
  const forms = verifiedForms(html, studentId);
  const hourly = forms.find((f) => f.kind === 'hourly');
  const multiday = forms.find((f) => f.kind === 'multiday');
  return {
    directSubmissionVerified: Boolean(hourly),
    directMultiDaySubmissionVerified: Boolean(multiday),
    ...(hourly
      ? {
          departureTimes: [...hourly.slots.outtime.keys()].sort(),
          ...(hourly.slots.intime.size > 0
            ? { returnTimes: [...hourly.slots.intime.keys()].sort() }
            : {}),
        }
      : {}),
  };
}

export function bindStudentRequest(html, studentId, submission) {
  const form = verifiedForms(html, studentId).find((f) => f.kind === submission.category);
  if (!form) return null;
  const body = new URLSearchParams({ _csrf: form.csrf });
  if (form.profileHidden) {
    body.set(form.profileHidden.name, form.profileHidden.value);
  }
  const put = (key, value) => body.set(form.fields.get(key).name, value);
  const permitted = (key, value) => {
    const { control } = form.fields.get(key);
    return (
      (!control.attr('min') || value >= control.attr('min')) &&
      (!control.attr('max') || value <= control.attr('max'))
    );
  };

  if (form.kind === 'hourly') {
    const out = form.slots.outtime.get(submission.outTime);
    const back = form.slots.intime.get(submission.inTime) ?? (form.depDropInTime ? `${submission.inTime}:00` : undefined);
    if (!out || !back || !permitted('date', submission.appliedDateIso)) return null;
    put('date', submission.appliedDateIso);
    put('outtime', out);
    put('intime', back);
    for (const key of meals) put(key, submission.meals[key] === 'required' ? 'YES' : 'NO');
  } else {
    const out =
      form.homeDateTimeFormat === 'space-seconds'
        ? `${submission.appliedDateIso} ${submission.outTime}:00`
        : `${submission.appliedDateIso}T${submission.outTime}`;
    const back =
      form.homeDateTimeFormat === 'space-seconds'
        ? `${submission.returnDateIso} ${submission.inTime}:00`
        : `${submission.returnDateIso}T${submission.inTime}`;
    if (!permitted('outdatetime', out) || !permitted('indatetime', back)) return null;
    put('outdatetime', out);
    put('indatetime', back);
  }
  put('reason', submission.reason);
  return body;
}
