import {
  getAcademicDateParts,
  IST_OFFSET_MS,
  parseClockTimeMinutes,
} from './scheduling_engine.mjs';

export const DEFAULT_MAX_OUTPASS_PAGES = 10;

export const ERP_OUTPASS_HOURLY_URL =
  'https://newerp.kluniversity.in/index.php?r=hostel%2Fhostel-student-outpass-requests-info%2Fapply_outpass';

export const ERP_OUTPASS_LIST_URL =
  'https://newerp.kluniversity.in/index.php?r=hostel%2Fhostel-student-outpass-requests-info%2Fmy_outpass_list';

export const DAILY_OUTPASS_LIMIT_MESSAGE =
  'You have already applied for an outpass for this day. Only one outpass request is permitted per day.';

export const NO_VALID_RETURN_TIME_MESSAGE =
  'No valid same-day return time is available.';

export const OUTPASS_SUBMIT_CONFIRM_PROMPT =
  'Submit this outpass request for warden approval?';

export const OUTPASS_SUBMIT_SUCCESS_MESSAGE =
  'Outpass request submitted successfully. Your request has been sent for warden approval.';

const MONTH_INDEX = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export function cleanOutpassText(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanNullableOutpassText(value) {
  const clean = cleanOutpassText(value);
  if (
    !clean ||
    clean === '-' ||
    clean === '--' ||
    clean.toLowerCase() === 'null' ||
    clean.toLowerCase() === 'n/a' ||
    clean.toLowerCase() === 'na' ||
    clean.toLowerCase() === '(not set)'
  ) {
    return null;
  }
  return clean;
}

export function resolveMaxOutpassPages(rawValue) {
  const candidate =
    rawValue === undefined && typeof process !== 'undefined' && process.env
      ? process.env.MAX_OUTPASS_PAGES
      : rawValue;
  const parsed = Number(candidate);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 50) {
    return parsed;
  }
  return DEFAULT_MAX_OUTPASS_PAGES;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function isValidYmd(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/**
 * Parse a date string in any common university ERP format into ISO YYYY-MM-DD (Asia/Kolkata calendar).
 */
export function parseOutpassDateIso(raw) {
  const clean = cleanOutpassText(raw);
  if (!clean) return null;

  // Extract date portion when timestamps like "2026-12-19 14:30:00" or "19-12-2026 09:00 AM" are given
  let m = clean.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\b|[T\s])/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (isValidYmd(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
  }

  m = clean.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:\b|[T\s])/);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    const y = Number(m[3]);
    if (isValidYmd(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
  }

  m = clean.match(/^(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})(?:\b|\s)/);
  if (m) {
    const d = Number(m[1]);
    const mo = MONTH_INDEX[m[2].toLowerCase()];
    const y = Number(m[3]);
    if (mo && isValidYmd(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
  }

  m = clean.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})(?:\b|\s)/);
  if (m) {
    const mo = MONTH_INDEX[m[1].toLowerCase()];
    const d = Number(m[2]);
    const y = Number(m[3]);
    if (mo && isValidYmd(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
  }

  return null;
}

export function formatMinutes12h(totalMinutes) {
  if (!Number.isFinite(totalMinutes)) return '';
  const norm = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(norm / 60);
  const m = norm % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  let h12 = h24 % 12;
  if (h12 === 0) h12 = 12;
  return `${pad2(h12)}:${pad2(m)} ${period}`;
}

export function formatOutpassDateDisplay(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || 'Not provided';
  const [y, m, d] = isoDate.split('-').map(Number);
  const months = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  return `${d} ${months[m - 1]} ${y}`;
}

/**
 * Convert an ISO date + optional raw date/time string into an exact Asia/Kolkata epoch ms timestamp.
 */
export function parseOutpassDateTimeMs(dateOrDateTimeRaw, timeRaw = null) {
  const iso = parseOutpassDateIso(dateOrDateTimeRaw);
  if (!iso) return null;
  const [y, mo, d] = iso.split('-').map(Number);

  // Check if timeRaw exists or if dateOrDateTimeRaw carries a clock time substring.
  let minutes = timeRaw ? parseClockTimeMinutes(timeRaw) : null;
  if (minutes === null) {
    const rawStr = cleanOutpassText(dateOrDateTimeRaw);
    const timeMatch = rawStr.match(/(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)/i);
    if (timeMatch) {
      minutes = parseClockTimeMinutes(timeMatch[1]);
    }
  }
  if (minutes === null) return null;

  const hh = Math.floor(minutes / 60);
  const mm = minutes % 60;
  return Date.UTC(y, mo - 1, d, hh, mm, 0, 0) - IST_OFFSET_MS;
}

/**
 * Generate available 30-minute time slots in Asia/Kolkata (default 06:00 AM - 10:00 PM).
 */
export function formatMinutes24h(totalMinutes) {
  if (!Number.isFinite(totalMinutes)) return '';
  const norm = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(norm / 60);
  const m = norm % 60;
  return `${pad2(h24)}:${pad2(m)}`;
}

export function formatOutpassTime24h(raw) {
  const clean = cleanNullableOutpassText(raw);
  if (!clean) return '';
  const mins = parseClockTimeMinutes(clean);
  if (mins !== null) return formatMinutes24h(mins);
  return clean;
}

export function formatOutpassDateTime24h(raw) {
  const clean = cleanNullableOutpassText(raw);
  if (!clean) return '';
  const dtMatch = clean.match(/^(.*?)\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)$/i);
  if (dtMatch) {
    const mins = parseClockTimeMinutes(dtMatch[2]);
    if (mins !== null) return `${cleanOutpassText(dtMatch[1])} ${formatMinutes24h(mins)}`;
  }
  const mins = parseClockTimeMinutes(clean);
  if (mins !== null) return formatMinutes24h(mins);
  return clean;
}

export function generateThirtyMinuteSlots(startHour = 0, endHour = 23, endMinute = 30) {
  const maxMins = Math.min(1410, endHour * 60 + endMinute);
  const slots = [];
  for (let mins = startHour * 60; mins <= maxMins; mins += 30) {
    const value24 = formatMinutes24h(mins);
    slots.push({
      minutes: mins,
      label: value24,
      value24,
    });
  }
  return slots;
}

export function getAvailableDepartureSlots(_selectedDateIso = '', _nowMs = Date.now()) {
  return generateThirtyMinuteSlots(0, 23, 30);
}

export function getAvailableReturnSlots(outMinutes) {
  if (!Number.isFinite(outMinutes) || outMinutes < 0 || outMinutes >= 1410) return [];
  return generateThirtyMinuteSlots(0, 23, 30).filter((s) => s.minutes >= outMinutes + 30);
}

export function resolveReturnTimeAfterOutChange(newOutTime, currentInTime) {
  const outMins = parseClockTimeMinutes(newOutTime);
  if (outMins === null || outMins >= 1410) return '';
  const inMins = parseClockTimeMinutes(currentInTime);
  if (inMins === null || inMins < outMins + 30 || inMins > 1410) return '';
  return formatMinutes24h(inMins);
}

export function formatDurationMinutes(totalMinutes) {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) return null;
  const rounded = Math.round(totalMinutes);
  const days = Math.floor(rounded / 1440);
  const remAfterDays = rounded % 1440;
  const hours = Math.floor(remAfterDays / 60);
  const mins = remAfterDays % 60;

  const parts = [];
  if (days > 0) parts.push(`${days} ${days === 1 ? 'day' : 'days'}`);
  if (hours > 0) parts.push(`${hours} ${hours === 1 ? 'hour' : 'hours'}`);
  if (mins > 0 && days === 0) parts.push(`${mins} min`);
  if (parts.length === 0) return '0 min';
  return parts.join(' ');
}

/**
 * Normalize authoritative ERP Approval Status without inventing statuses or inferring from dates.
 */
export function normalizeOutpassApprovalStatus(rawApprovalStatus, rawCancellationStatus = null) {
  const raw = cleanOutpassText(rawApprovalStatus);
  const cancelRaw = cleanNullableOutpassText(rawCancellationStatus);
  const lower = raw.toLowerCase();

  // If official approval column explicitly states cancelled, or only cancellation column confirms cancelled when approval is empty
  if (lower.includes('cancel')) {
    return {
      status: 'cancelled',
      label: raw || 'Cancelled',
      tone: 'neutral',
    };
  }
  if (lower.includes('reject') || lower.includes('declin') || lower.includes('disapprov')) {
    return {
      status: 'rejected',
      label: raw || 'Rejected',
      tone: 'danger',
    };
  }
  if (/^(?:approved(?: by (?:the )?warden)?|accepted|accept)$/.test(lower)) {
    if (cancelRaw && /\bcancel(?:led|ed)?\b/i.test(cancelRaw) && !/\bnot\s+cancel/i.test(cancelRaw)) {
      return {
        status: 'cancelled',
        label: cancelRaw,
        tone: 'neutral',
      };
    }
    return {
      status: 'approved',
      label: raw || 'Approved',
      tone: 'success',
    };
  }
  if (
    lower.includes('pending') ||
    lower.includes('await') ||
    lower.includes('wait') ||
    lower.includes('in progress') ||
    lower.includes('submitted')
  ) {
    return {
      status: 'pending',
      label: raw || 'Pending',
      tone: 'warning',
    };
  }

  if (!lower && cancelRaw && /\bcancel(?:led|ed)?\b/i.test(cancelRaw) && !/\bnot\s+cancel/i.test(cancelRaw)) {
    return {
      status: 'cancelled',
      label: cancelRaw,
      tone: 'neutral',
    };
  }

  return {
    status: 'unknown',
    label: raw || 'Unknown',
    tone: 'neutral',
  };
}

/**
 * Separate time-based schedule classification strictly in Asia/Kolkata.
 * Never alters or overrides ERP Approval Status.
 */
export function classifyOutpassSchedule(request, nowMs = Date.now()) {
  const outMs =
    typeof request?.outTimestampMs === 'number' && Number.isFinite(request.outTimestampMs)
      ? request.outTimestampMs
      : parseOutpassDateTimeMs(request?.outDateTime || request?.outingDate, request?.outTime);
  const inMs =
    typeof request?.inTimestampMs === 'number' && Number.isFinite(request.inTimestampMs)
      ? request.inTimestampMs
      : parseOutpassDateTimeMs(request?.inDateTime || request?.outingDate, request?.inTime);

  if (outMs !== null && inMs !== null) {
    if (nowMs < outMs) {
      return { status: 'upcoming', label: 'Upcoming' };
    }
    if (nowMs >= outMs && nowMs <= inMs) {
      return { status: 'currently_valid', label: 'Currently Valid' };
    }
    return { status: 'past', label: 'Past' };
  }

  const outIso =
    request?.outDateIso || parseOutpassDateIso(request?.outDateTime || request?.outingDate);
  const inIso =
    request?.inDateIso || parseOutpassDateIso(request?.inDateTime || request?.outingDate) || outIso;
  if (outIso && inIso) {
    const todayIso = getAcademicDateParts(nowMs).dateIso;
    if (inIso < todayIso) return { status: 'past', label: 'Past' };
    if (outIso > todayIso) return { status: 'upcoming', label: 'Upcoming' };
    // Today without exact verifiable times -> cannot assume exact active hour window
    return { status: 'unavailable', label: 'Time Unavailable' };
  }

  return { status: 'unavailable', label: 'Time Unavailable' };
}

export function findCurrentlyValidApprovedOutpass(requests, nowMs = Date.now()) {
  if (!Array.isArray(requests)) return null;
  return (
    requests.find((req) => {
      if (req?.approvalStatus !== 'approved') return false;
      const sched = classifyOutpassSchedule(req, nowMs);
      return sched.status === 'currently_valid';
    }) || null
  );
}

export function validateHourlyOutpassDraft(draft, nowMs = Date.now()) {
  const errors = {};
  const todayIso = getAcademicDateParts(nowMs).dateIso;
  const dateIso = parseOutpassDateIso(draft?.appliedDateIso);
  if (!dateIso) {
    errors.appliedDateIso = 'Select a valid outing date.';
  } else if (dateIso < todayIso) {
    errors.appliedDateIso = 'Outing date cannot be in the past.';
  }

  const outMins = parseClockTimeMinutes(draft?.outTime);
  if (outMins === null) {
    errors.outTime = 'Select a valid departure time.';
  } else if (outMins % 30) {
    errors.outTime = 'Choose a half-hour departure slot.';
  } else if (dateIso === todayIso && outMins <= getAcademicDateParts(nowMs).totalMinutes) {
    errors.outTime = 'Departure time for today must be in the future (IST).';
  }

  const inMins = parseClockTimeMinutes(draft?.inTime);
  if (outMins !== null && outMins >= 1410) {
    errors.inTime = NO_VALID_RETURN_TIME_MESSAGE;
  } else if (inMins === null) {
    errors.inTime = 'Select a valid return time.';
  } else if (inMins % 30) {
    errors.inTime = 'Choose a half-hour return slot.';
  } else if (outMins !== null && inMins <= outMins) {
    errors.inTime = 'Return time must be at least 30 minutes after Out Time.';
  } else if (outMins !== null && inMins < outMins + 30) {
    errors.inTime = 'Minimum outing duration is 30 minutes.';
  }

  const reason = cleanOutpassText(draft?.reason);
  if (reason.length < 3) {
    errors.reason = 'Enter a clear outing reason (at least 3 characters).';
  } else if (reason.length > 300) {
    errors.reason = 'Reason must be 300 characters or fewer.';
  }

  const durationMinutes =
    outMins !== null && inMins !== null && inMins >= outMins + 30 ? inMins - outMins : null;

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    durationMinutes,
    durationLabel: durationMinutes ? formatDurationMinutes(durationMinutes) : null,
  };
}

export function validateMultiDayOutpassDraft(draft, nowMs = Date.now()) {
  const errors = {};
  const todayIso = getAcademicDateParts(nowMs).dateIso;

  const depIso = parseOutpassDateIso(draft?.departureDateIso);
  const retIso = parseOutpassDateIso(draft?.returnDateIso);
  const depMins = parseClockTimeMinutes(draft?.departureTime);
  const retMins = parseClockTimeMinutes(draft?.returnTime);

  if (!depIso) {
    errors.departureDateIso = 'Select a valid departure date.';
  } else if (depIso < todayIso) {
    errors.departureDateIso = 'Departure date cannot be in the past.';
  }

  if (depMins === null) {
    errors.departureTime = 'Select a valid departure time.';
  } else if (depIso === todayIso && depMins <= getAcademicDateParts(nowMs).totalMinutes) {
    errors.departureTime = 'Departure time for today must be in the future (IST).';
  }

  if (!retIso) {
    errors.returnDateIso = 'Select a valid return date.';
  } else if (depIso && retIso < depIso) {
    errors.returnDateIso = 'Return date must be on or after the departure date.';
  }

  if (retMins === null) {
    errors.returnTime = 'Select a valid return time.';
  }

  const depMs = depIso && depMins !== null ? parseOutpassDateTimeMs(depIso, draft.departureTime) : null;
  const retMs = retIso && retMins !== null ? parseOutpassDateTimeMs(retIso, draft.returnTime) : null;

  let durationMinutes = null;
  if (depMs !== null && retMs !== null) {
    if (depMins % 30 || retMins % 30) {
      errors.returnTime = 'Choose half-hour time slots.';
    } else if (retMs - depMs < 30 * 60_000) {
      errors.returnTime = 'Return must be at least 30 minutes after departure.';
    } else {
      durationMinutes = Math.round((retMs - depMs) / 60_000);
    }
  }

  const reason = cleanOutpassText(draft?.reason);
  if (reason.length < 3) {
    errors.reason = 'Enter a clear outing reason (at least 3 characters).';
  } else if (reason.length > 300) {
    errors.reason = 'Reason must be 300 characters or fewer.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    durationMinutes,
    durationLabel: durationMinutes ? formatDurationMinutes(durationMinutes) : null,
  };
}

/**
 * Evaluate the university's One Outpass Per Day restriction in Asia/Kolkata.
 * - Fails closed when eligibilityVerified is false (network/upstream error).
 * - Checks overlap across hourly and multi-day requests.
 * - Does NOT assume rejected or cancelled requests restore eligibility.
 */
export function evaluateDailyOutpassEligibility({
  targetDateIso,
  targetEndDateIso = null,
  historyRecords = [],
  eligibilityVerified = false,
  ineligibleHostel = false,
  upstreamBlockedMessage = null,
}) {
  if (!eligibilityVerified) {
    return {
      status: 'error',
      canApply: false,
      targetDateIso: targetDateIso || null,
      targetEndDateIso: targetEndDateIso || targetDateIso || null,
      message:
        upstreamBlockedMessage ||
        'Unable to verify daily outpass eligibility right now. Please retry.',
      blockingRequest: null,
    };
  }

  if (ineligibleHostel) {
    return {
      status: 'ineligible',
      canApply: false,
      targetDateIso: targetDateIso || null,
      targetEndDateIso: targetEndDateIso || targetDateIso || null,
      message:
        upstreamBlockedMessage ||
        'Hostel outpass application is unavailable for this account according to ERP.',
      blockingRequest: null,
    };
  }

  const startIso = parseOutpassDateIso(targetDateIso);
  const endIso = parseOutpassDateIso(targetEndDateIso || targetDateIso) || startIso;
  if (!startIso) {
    return {
      status: 'error',
      canApply: false,
      targetDateIso: null,
      targetEndDateIso: null,
      message: 'Select a valid outing date to verify daily eligibility.',
      blockingRequest: null,
    };
  }

  const list = Array.isArray(historyRecords) ? historyRecords : [];
  const blockingRequest =
    list.find((req) => {
      const reqStart =
        req?.outingDateIso ||
        req?.outDateIso ||
        parseOutpassDateIso(req?.outingDate || req?.outDateTime);
      const reqEnd =
        req?.inDateIso ||
        parseOutpassDateIso(req?.inDateTime || req?.outingDate) ||
        reqStart;
      if (!reqStart) return false;
      const effectiveReqEnd = reqEnd && reqEnd >= reqStart ? reqEnd : reqStart;
      const effectiveTargetEnd = endIso && endIso >= startIso ? endIso : startIso;
      return reqStart <= effectiveTargetEnd && effectiveReqEnd >= startIso;
    }) || null;

  if (blockingRequest) {
    return {
      status: 'blocked_existing',
      canApply: false,
      targetDateIso: startIso,
      targetEndDateIso: endIso,
      message: DAILY_OUTPASS_LIMIT_MESSAGE,
      blockingRequest,
    };
  }

  if (upstreamBlockedMessage) {
    return {
      status: 'blocked_upstream',
      canApply: false,
      targetDateIso: startIso,
      targetEndDateIso: endIso,
      message: upstreamBlockedMessage,
      blockingRequest: null,
    };
  }

  return {
    status: 'eligible',
    canApply: true,
    targetDateIso: startIso,
    targetEndDateIso: endIso,
    message: 'Eligible to prepare an outpass request for this date.',
    blockingRequest: null,
  };
}

export function computeOutpassSummary(records, totalSourceItems = null) {
  const list = Array.isArray(records) ? records : [];
  let approved = 0;
  let pending = 0;
  let rejected = 0;
  let cancelled = 0;
  let unknown = 0;

  for (const r of list) {
    if (r?.approvalStatus === 'approved') approved += 1;
    else if (r?.approvalStatus === 'pending') pending += 1;
    else if (r?.approvalStatus === 'rejected') rejected += 1;
    else if (r?.approvalStatus === 'cancelled') cancelled += 1;
    else unknown += 1;
  }

  const loadedCount = list.length;
  const totalKnown =
    typeof totalSourceItems === 'number' && totalSourceItems >= loadedCount
      ? totalSourceItems
      : loadedCount;
  const isPartial = typeof totalSourceItems === 'number' && totalSourceItems > loadedCount;

  return {
    totalLoaded: loadedCount,
    totalKnown,
    isPartial,
    approved,
    pending,
    rejected,
    cancelled,
    unknown,
  };
}

/**
 * Incrementally merge new page records with deduplication on verified requestId.
 */
export function mergeOutpassPages(existingRecords, incomingRecords, maxStored = 1200) {
  const merged = [];
  const seenIds = new Set();
  let duplicatesRemoved = 0;

  for (const rec of [...(existingRecords || []), ...(incomingRecords || [])]) {
    const key = cleanOutpassText(rec?.requestId || '');
    if (!key) continue;
    if (seenIds.has(key)) {
      duplicatesRemoved += 1;
      continue;
    }
    seenIds.add(key);
    merged.push(rec);
    if (merged.length >= maxStored) break;
  }

  return {
    records: merged,
    duplicatesRemoved,
  };
}

export function filterAndSortOutpassRequests(records, filters = {}) {
  const list = Array.isArray(records) ? [...records] : [];
  const status = filters.status || 'all';
  const category = filters.category || 'all';
  const search = cleanOutpassText(filters.search || '').toLowerCase();
  const dateFrom = parseOutpassDateIso(filters.dateFrom || '');
  const dateTo = parseOutpassDateIso(filters.dateTo || '');
  const sortBy = filters.sortBy === 'oldest' ? 'oldest' : 'newest';

  const filtered = list.filter((rec) => {
    if (status !== 'all' && rec?.approvalStatus !== status) return false;
    if (category !== 'all' && rec?.outingCategory !== category) return false;

    const recDate = rec?.outingDateIso || rec?.outDateIso || null;
    if (dateFrom && (!recDate || recDate < dateFrom)) return false;
    if (dateTo && (!recDate || recDate > dateTo)) return false;

    if (search) {
      const hay = [
        rec?.reason,
        rec?.requestId,
        rec?.wardenName,
        rec?.approvalLabel,
        rec?.outingDate,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    const ta =
      typeof a?.outTimestampMs === 'number'
        ? a.outTimestampMs
        : Date.parse(a?.outingDateIso || '1970-01-01');
    const tb =
      typeof b?.outTimestampMs === 'number'
        ? b.outTimestampMs
        : Date.parse(b?.outingDateIso || '1970-01-01');
    if (tb !== ta) return sortBy === 'oldest' ? ta - tb : tb - ta;
    return sortBy === 'oldest'
      ? String(a?.requestId || '').localeCompare(String(b?.requestId || ''), undefined, {
          numeric: true,
        })
      : String(b?.requestId || '').localeCompare(String(a?.requestId || ''), undefined, {
          numeric: true,
        });
  });

  return filtered;
}

const VALID_MEAL_PREFERENCES = new Set(['required', 'not_required']);

export function createOutpassSubmissionKey() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `op_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
  }
  return `op_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function buildHourlyOutpassSubmissionPayload(input, nowMs = Date.now()) {
  const errors = {};
  const draft = {
    appliedDateIso: parseOutpassDateIso(input?.appliedDateIso) || '',
    outTime: formatOutpassTime24h(input?.outTime),
    inTime: formatOutpassTime24h(input?.inTime),
    reason: cleanOutpassText(input?.reason),
  };

  const validated = validateHourlyOutpassDraft(draft, nowMs);
  Object.assign(errors, validated.errors);

  const rawMeals = input?.meals && typeof input.meals === 'object' ? input.meals : null;
  const meals = {};
  for (const mealKey of ['breakfast', 'lunch', 'snack', 'dinner']) {
    const val = rawMeals ? rawMeals[mealKey] : undefined;
    if (!VALID_MEAL_PREFERENCES.has(val)) {
      errors[`meals.${mealKey}`] = `Select a valid ${mealKey} meal preference.`;
    } else {
      meals[mealKey] = val;
    }
  }

  const submissionKey = cleanOutpassText(input?.submissionKey);
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(submissionKey)) {
    errors.submissionKey = 'Missing or invalid submission confirmation token.';
  }

  if (Object.keys(errors).length > 0 || !validated.valid || validated.durationMinutes === null) {
    const firstErr = Object.values(errors)[0] || 'Complete all required hourly outpass fields.';
    return {
      ok: false,
      message: String(firstErr),
      errors,
    };
  }

  return {
    ok: true,
    durationMinutes: validated.durationMinutes,
    durationLabel: validated.durationLabel,
    payload: {
      category: 'hourly',
      appliedDateIso: draft.appliedDateIso,
      outTime: draft.outTime,
      inTime: draft.inTime,
      reason: draft.reason,
      meals,
      submissionKey,
    },
  };
}

// Same wire format on Web and Flutter. Normalize only known student inputs.
// The multi-day request has date-times and a reason, never meal or approval fields.
export function buildOutpassSubmissionPayload(input, nowMs = Date.now()) {
  const invalid = message => ({ ok: false, message, errors: { request: message } });
  if (!input || typeof input.reason !== 'string' ||
      ![undefined, 'hourly', 'multiday'].includes(input.category) ||
      ![input.outTime, input.inTime].every(v => typeof v === 'string' && /^(?:[01]\d|2[0-3]):(?:00|30)$/.test(v)) ||
      !input.appliedDateIso || parseOutpassDateIso(input.appliedDateIso) !== input.appliedDateIso ||
      typeof input.submissionKey !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(input.submissionKey)) {
    return invalid('Review the dates, half-hour slots and reason before submitting.');
  }
  if (input.category !== 'multiday') return buildHourlyOutpassSubmissionPayload(input, nowMs);

  const { appliedDateIso, returnDateIso, outTime, inTime, submissionKey } = input;
  if (!returnDateIso || parseOutpassDateIso(returnDateIso) !== returnDateIso) {
    return invalid('Choose a valid return date.');
  }
  const reason = cleanOutpassText(input.reason);
  const check = validateMultiDayOutpassDraft({
    departureDateIso: appliedDateIso, departureTime: outTime, returnDateIso, returnTime: inTime, reason,
  }, nowMs);
  if (!check.valid) return invalid(Object.values(check.errors)[0]);
  return {
    ok: true,
    payload: { category: 'multiday', appliedDateIso, returnDateIso, outTime, inTime, reason, submissionKey },
    durationLabel: check.durationLabel,
    durationMinutes: check.durationMinutes,
  };
}

function formatRemainingDuration(diffMs) {
  if (!Number.isFinite(diffMs) || diffMs <= 0) return null;
  const totalMins = Math.max(1, Math.round(diffMs / 60000));
  return formatDurationMinutes(totalMins);
}

/**
 * Evaluates the compact Smart Outpass Status Card state using verified ERP history
 * and daily eligibility in Asia/Kolkata without fabricating gate movement.
 */
export function evaluateOutpassOverviewStatus({
  requests = [],
  historyAvailable = true,
  eligibility = null,
  nowMs = Date.now(),
} = {}) {
  const list = Array.isArray(requests) ? requests : [];

  const eligibilityBadge =
    eligibility && eligibility.status === 'eligible'
      ? { tone: 'success', label: 'Local outing eligible today' }
      : eligibility && eligibility.status === 'blocked_existing'
        ? { tone: 'warning', label: 'Daily limit reached today' }
        : eligibility && eligibility.status === 'ineligible'
          ? { tone: 'neutral', label: 'Hostel residents only' }
          : null;

  if (!historyAvailable) {
    return {
      kind: 'unavailable',
      title: 'Status temporarily unavailable',
      subtitle: 'Unable to verify outpass records right now.',
      request: null,
      timingSummary: null,
      validityLabel: null,
      eligibilityBadge,
    };
  }

  const active = findCurrentlyValidApprovedOutpass(list, nowMs);
  if (active) {
    const inMs =
      typeof active.inTimestampMs === 'number' && Number.isFinite(active.inTimestampMs)
        ? active.inTimestampMs
        : parseOutpassDateTimeMs(active.inDateTime || active.outingDate, active.inTime);
    const remaining = inMs !== null ? formatRemainingDuration(inMs - nowMs) : null;
    const typeLabel = active.outingCategory === 'multiday' ? 'Home outing' : 'Local outing';
    const outLabel = active.outingCategory === 'multiday'
      ? formatOutpassDateTime24h(active.outDateTime || active.outingDate)
      : `${formatOutpassDateDisplay(active.outingDateIso || active.outingDate)} · ${formatOutpassTime24h(active.outTime) || '—'}`;
    const inLabel = active.outingCategory === 'multiday'
      ? formatOutpassDateTime24h(active.inDateTime || active.outingDate)
      : formatOutpassTime24h(active.inTime) || '—';

    return {
      kind: 'active',
      title: `Active ${typeLabel}`,
      subtitle: active.reason || 'Approved by warden',
      request: active,
      timingSummary: `${outLabel} → ${inLabel}`,
      validityLabel: remaining ? `${remaining} remaining` : 'Currently valid',
      eligibilityBadge,
    };
  }

  const upcomingApproved = list
    .filter((req) => req?.approvalStatus === 'approved' && classifyOutpassSchedule(req, nowMs).status === 'upcoming')
    .sort((a, b) => {
      const aMs = typeof a.outTimestampMs === 'number' ? a.outTimestampMs : Number.MAX_SAFE_INTEGER;
      const bMs = typeof b.outTimestampMs === 'number' ? b.outTimestampMs : Number.MAX_SAFE_INTEGER;
      return aMs - bMs;
    });

  if (upcomingApproved.length > 0) {
    const next = upcomingApproved[0];
    const outMs =
      typeof next.outTimestampMs === 'number' && Number.isFinite(next.outTimestampMs)
        ? next.outTimestampMs
        : parseOutpassDateTimeMs(next.outDateTime || next.outingDate, next.outTime);
    const startsIn = outMs !== null ? formatRemainingDuration(outMs - nowMs) : null;
    const typeLabel = next.outingCategory === 'multiday' ? 'Home outing' : 'Local outing';
    const outLabel = next.outingCategory === 'multiday'
      ? formatOutpassDateTime24h(next.outDateTime || next.outingDate)
      : `${formatOutpassDateDisplay(next.outingDateIso || next.outingDate)} · ${formatOutpassTime24h(next.outTime) || '—'}`;
    const inLabel = next.outingCategory === 'multiday'
      ? formatOutpassDateTime24h(next.inDateTime || next.outingDate)
      : formatOutpassTime24h(next.inTime) || '—';

    return {
      kind: 'upcoming',
      title: `Upcoming ${typeLabel}`,
      subtitle: next.reason || 'Approved for scheduled departure',
      request: next,
      timingSummary: `${outLabel} → ${inLabel}`,
      validityLabel: startsIn ? `Starts in ${startsIn}` : 'Scheduled',
      eligibilityBadge,
    };
  }

  const pendingList = getRecentOutpassRequests(
    list.filter((req) => req?.approvalStatus === 'pending'),
    1,
  );
  if (pendingList.length > 0) {
    const latestPending = pendingList[0];
    const typeLabel = latestPending.outingCategory === 'multiday' ? 'Home outing' : 'Local outing';
    return {
      kind: 'pending',
      title: 'Pending warden approval',
      subtitle: `${typeLabel} · ${formatOutpassDateDisplay(latestPending.outingDateIso || latestPending.outingDate)}`,
      request: latestPending,
      timingSummary: latestPending.reason || null,
      validityLabel: 'Awaiting review',
      eligibilityBadge,
    };
  }

  return {
    kind: 'none',
    title: 'No active outpass',
    subtitle: 'You have no active or upcoming approved outing passes.',
    request: null,
    timingSummary: null,
    validityLabel: null,
    eligibilityBadge,
  };
}

/**
 * Returns the latest N outpass requests sorted by verified request timestamp descending.
 */
export function getRecentOutpassRequests(requests, limit = 5) {
  const sorted = filterAndSortOutpassRequests(requests, { sortBy: 'newest' });
  return sorted.slice(0, Math.max(0, limit));
}
