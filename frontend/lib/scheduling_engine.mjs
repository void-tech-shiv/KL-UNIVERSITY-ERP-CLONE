/**
 * Centralized Asia/Kolkata (IST) time-aware scheduling engine for KLAttendly.
 * Shared across Overview, Exam Seating, Class Timetable, Today's Classes, Next Class, and Next Exam.
 *
 * Strictly zero network requests, zero storage, zero fabricated timings:
 * - Completed means scheduled end time has elapsed (never implies attendance).
 * - Unverified AM/PM exam slots without a verified mapping report TIME_UNAVAILABLE.
 */

export const ACADEMIC_TIMEZONE = 'Asia/Kolkata';
export const IST_OFFSET_MS = 330 * 60_000; // UTC+05:30 fixed (no DST)
export const STARTING_SOON_WINDOW_MS = 15 * 60_000;

export const SCHEDULE_STATUS = {
  UPCOMING: 'UPCOMING',
  TODAY: 'TODAY',
  STARTING_SOON: 'STARTING_SOON',
  ONGOING: 'ONGOING',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
  TIME_UNAVAILABLE: 'TIME_UNAVAILABLE',
};

const WEEKDAY_NAMES_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const MONTH_NAMES_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function pad2(n) {
  return String(Math.floor(Math.abs(n))).padStart(2, '0');
}

/**
 * Convert any epoch timestamp (ms) into Asia/Kolkata wall-clock components,
 * completely independent of the host/device local timezone.
 */
export function getAcademicDateParts(nowMs = Date.now()) {
  const safeMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const shifted = new Date(safeMs + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour24 = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const second = shifted.getUTCSeconds();
  const weekday = WEEKDAY_NAMES_SHORT[shifted.getUTCDay()];
  const dateIso = `${year}-${pad2(month)}-${pad2(day)}`;
  return {
    year,
    month,
    day,
    hour24,
    minute,
    second,
    weekday,
    dateIso,
    totalMinutes: hour24 * 60 + minute,
    nextMidnightMs: Date.UTC(year, month - 1, day + 1, 0, 0, 0, 0) - IST_OFFSET_MS,
  };
}

/** Parse 'YYYY-MM-DD' into validated { year, month, day } or null. */
export function parseIsoDate(dateIso) {
  const raw = String(dateIso || '').trim();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

/**
 * Parse a 12-hour or 24-hour clock string (e.g. '9:30 AM', '09:30', '14:15', '12:00 PM')
 * into minutes from midnight [0, 1439], or null if invalid/AM-only.
 */
export function parseClockTimeMinutes(clockStr) {
  const raw = String(clockStr || '').replace(/\s+/g, ' ').trim();
  if (!raw) return null;

  const ampmMatch = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
  if (ampmMatch) {
    const h = Number(ampmMatch[1]);
    const min = Number(ampmMatch[2]);
    const mer = ampmMatch[3].toUpperCase();
    if (h < 1 || h > 12 || min < 0 || min > 59) return null;
    const h24 = mer === 'AM' ? (h === 12 ? 0 : h) : (h === 12 ? 12 : h + 12);
    return h24 * 60 + min;
  }

  const h24Match = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (h24Match) {
    const h = Number(h24Match[1]);
    const min = Number(h24Match[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  }

  return null;
}

export function formatMinutes12h(totalMinutes) {
  if (!Number.isFinite(totalMinutes) || totalMinutes < 0) return '';
  const wrapped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(wrapped / 60);
  const min = wrapped % 60;
  const mer = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${pad2(h12)}:${pad2(min)} ${mer}`;
}

export function parseTimeRangeText(text) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  if (!raw) return null;
  const match = raw.match(
    /(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)\s*(?:-|–|—|to)\s*(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)/i,
  );
  if (!match) return null;
  const startMinutes = parseClockTimeMinutes(match[1]);
  const endMinutes = parseClockTimeMinutes(match[2]);
  if (startMinutes === null || endMinutes === null || startMinutes === endMinutes) {
    return null;
  }
  const durationMinutes =
    endMinutes > startMinutes ? endMinutes - startMinutes : 1440 - startMinutes + endMinutes;
  return {
    startMinutes,
    endMinutes,
    startTime: formatMinutes12h(startMinutes),
    endTime: formatMinutes12h(endMinutes),
    durationMinutes,
  };
}

/** Convert IST date ('YYYY-MM-DD') + minutes-from-midnight into UTC epoch ms. */
export function academicDateAndMinutesToMs(dateIso, minutesFromMidnight) {
  const parts = parseIsoDate(dateIso);
  if (!parts || !Number.isFinite(minutesFromMidnight)) return null;
  return (
    Date.UTC(parts.year, parts.month - 1, parts.day, 0, Math.round(minutesFromMidnight), 0, 0) -
    IST_OFFSET_MS
  );
}

/** Parse dateIso + start/end clock strings into UTC epoch bounds (handles midnight rollover). */
export function resolveAcademicEventBoundsMs(dateIso, startClockStr, endClockStr) {
  const startMins = parseClockTimeMinutes(startClockStr);
  const endMins = parseClockTimeMinutes(endClockStr);
  if (startMins === null || endMins === null || startMins === endMins) return null;
  const startMs = academicDateAndMinutesToMs(dateIso, startMins);
  if (startMs === null) return null;
  const durationMins = endMins > startMins ? endMins - startMins : 1440 - startMins + endMins;
  const endMs = startMs + durationMins * 60_000;
  return {
    startMs,
    endMs,
    durationMinutes: durationMins,
    startTime: formatMinutes12h(startMins),
    endTime: formatMinutes12h(endMins),
  };
}

export function formatAcademicDateFull(dateIso) {
  const parts = parseIsoDate(dateIso);
  if (!parts) return String(dateIso || '');
  return `${parts.day} ${MONTH_NAMES_FULL[parts.month - 1]} ${parts.year}`;
}

export function formatAcademicDateShortParts(dateIso) {
  const parts = parseIsoDate(dateIso);
  if (!parts) return { day: String(dateIso || ''), monthYear: '', full: String(dateIso || '') };
  return {
    day: pad2(parts.day),
    monthYear: `${MONTH_NAMES_SHORT[parts.month - 1]} ${parts.year}`,
    full: `${pad2(parts.day)} ${MONTH_NAMES_SHORT[parts.month - 1]} ${parts.year}`,
  };
}

export function formatDurationLabel(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) return '';
  const rounded = Math.round(minutes);
  const hrs = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hrs === 0) return `${mins} ${mins === 1 ? 'min' : 'mins'}`;
  if (mins === 0) return `${hrs} ${hrs === 1 ? 'hr' : 'hrs'}`;
  return `${hrs} ${hrs === 1 ? 'hr' : 'hrs'} ${mins} ${mins === 1 ? 'min' : 'mins'}`;
}

function formatMinuteCountdown(diffMs, prefix) {
  if (diffMs <= 0) return '';
  const totalMins = Math.ceil(diffMs / 60_000);
  if (totalMins < 60) {
    return `${prefix} ${totalMins} ${totalMins === 1 ? 'minute' : 'minutes'}`;
  }
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs >= 24) {
    const days = Math.round(hrs / 24);
    return days <= 1 ? `${prefix} 1 day` : `${prefix} ${days} days`;
  }
  if (mins === 0) return `${prefix} ${hrs} ${hrs === 1 ? 'hour' : 'hours'}`;
  return `${prefix} ${hrs}h ${mins}m`;
}

/**
 * Core real-time status classifier across exams and classes.
 */
export function classifyScheduleInterval({
  dateIso,
  startMs = null,
  endMs = null,
  nowMs = Date.now(),
  cancelled = false,
  startingSoonWindowMs = STARTING_SOON_WINDOW_MS,
}) {
  if (cancelled) {
    return {
      status: SCHEDULE_STATUS.CANCELLED,
      label: 'Cancelled',
      countdown: 'Cancelled',
      tone: 'cancelled',
    };
  }

  const today = getAcademicDateParts(nowMs);
  const hasTiming = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs;

  if (hasTiming) {
    if (nowMs >= endMs) {
      return {
        status: SCHEDULE_STATUS.COMPLETED,
        label: 'Completed',
        countdown: 'Completed',
        tone: 'completed',
      };
    }
    if (nowMs >= startMs && nowMs < endMs) {
      return {
        status: SCHEDULE_STATUS.ONGOING,
        label: 'Ongoing',
        countdown: formatMinuteCountdown(endMs - nowMs, 'Ends in'),
        tone: 'ongoing',
      };
    }
    const untilStartMs = startMs - nowMs;
    if (untilStartMs > 0 && untilStartMs <= startingSoonWindowMs) {
      return {
        status: SCHEDULE_STATUS.STARTING_SOON,
        label: 'Starting Soon',
        countdown: formatMinuteCountdown(untilStartMs, 'Starts in'),
        tone: 'starting-soon',
      };
    }
    if (dateIso === today.dateIso) {
      return {
        status: SCHEDULE_STATUS.TODAY,
        label: 'Today',
        countdown: formatMinuteCountdown(untilStartMs, 'Starts in'),
        tone: 'today',
      };
    }
    if (dateIso && dateIso < today.dateIso) {
      return {
        status: SCHEDULE_STATUS.COMPLETED,
        label: 'Completed',
        countdown: 'Completed',
        tone: 'completed',
      };
    }
    const dayCountdown =
      untilStartMs <= 36 * 60 * 60_000
        ? formatMinuteCountdown(untilStartMs, 'Starts in')
        : dayDeltaCountdown(dateIso, today.dateIso);
    return {
      status: SCHEDULE_STATUS.UPCOMING,
      label: 'Upcoming',
      countdown: dayCountdown,
      tone: 'upcoming',
    };
  }

  // Missing exact timing handling: never invent start/completion times for today!
  if (dateIso && dateIso < today.dateIso) {
    return {
      status: SCHEDULE_STATUS.COMPLETED,
      label: 'Completed',
      countdown: 'Completed',
      tone: 'completed',
    };
  }
  if (dateIso && dateIso > today.dateIso) {
    return {
      status: SCHEDULE_STATUS.UPCOMING,
      label: 'Upcoming',
      countdown: dayDeltaCountdown(dateIso, today.dateIso),
      tone: 'upcoming',
    };
  }
  return {
    status: SCHEDULE_STATUS.TIME_UNAVAILABLE,
    label: dateIso === today.dateIso ? 'Today - Time unavailable' : 'Time unavailable',
    countdown: dateIso === today.dateIso ? 'Today - Time unavailable' : 'Time unavailable',
    tone: 'unavailable',
  };
}

function dayDeltaCountdown(targetDateIso, todayDateIso) {
  const a = parseIsoDate(todayDateIso);
  const b = parseIsoDate(targetDateIso);
  if (!a || !b) return 'Scheduled';
  const diffDays = Math.round(
    (Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000,
  );
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  return `In ${diffDays} days`;
}

export function normalizeExamSlotKey(slot) {
  return String(slot || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Resolve verified exam timing strictly from explicit ERP slot text (e.g. "09:30 AM - 11:00 AM")
 * or explicitly provided schedule mappings matching the exam metadata.
 * Never guesses default times for bare "am"/"pm" labels.
 */
export function resolveVerifiedExamTiming(exam, verifiedMappings = []) {
  if (exam?.startTime && exam?.endTime) {
    const bounds = resolveAcademicEventBoundsMs(exam.examDate, exam.startTime, exam.endTime);
    if (bounds) return bounds;
  }

  const embedded = parseTimeRangeText(exam?.examSlot || '');
  if (embedded) {
    const startMs = academicDateAndMinutesToMs(exam.examDate, embedded.startMinutes);
    if (startMs !== null) {
      return {
        startMs,
        endMs: startMs + embedded.durationMinutes * 60_000,
        durationMinutes: embedded.durationMinutes,
        startTime: embedded.startTime,
        endTime: embedded.endTime,
      };
    }
  }

  if (Array.isArray(verifiedMappings) && verifiedMappings.length > 0) {
    const slotKey = normalizeExamSlotKey(exam?.examSlot);
    const typeKey = normalizeExamSlotKey(exam?.examType);
    const semKey = normalizeExamSlotKey(exam?.semester);
    const yearKey = normalizeExamSlotKey(exam?.academicYear);

    const matched = verifiedMappings.find((m) => {
      if (!m || normalizeExamSlotKey(m.slot) !== slotKey) return false;
      if (m.examType && normalizeExamSlotKey(m.examType) !== typeKey) return false;
      if (m.semester && semKey && normalizeExamSlotKey(m.semester) !== semKey) return false;
      if (m.academicYear && yearKey && normalizeExamSlotKey(m.academicYear) !== yearKey) {
        return false;
      }
      return true;
    });

    if (matched) {
      const bounds = resolveAcademicEventBoundsMs(exam.examDate, matched.startTime, matched.endTime);
      if (bounds) return bounds;
    }
  }

  return null;
}

export function classifyExamItem(exam, nowMs = Date.now(), verifiedMappings = []) {
  const bounds = resolveVerifiedExamTiming(exam, verifiedMappings);
  const classified = classifyScheduleInterval({
    dateIso: exam.examDate,
    startMs: bounds?.startMs ?? null,
    endMs: bounds?.endMs ?? null,
    nowMs,
    cancelled: Boolean(exam.cancelled),
  });

  return {
    exam,
    startMs: bounds?.startMs ?? null,
    endMs: bounds?.endMs ?? null,
    startTime: bounds?.startTime ?? null,
    endTime: bounds?.endTime ?? null,
    durationMinutes: bounds?.durationMinutes ?? null,
    durationLabel: bounds ? formatDurationLabel(bounds.durationMinutes) : null,
    timeRangeLabel: bounds
      ? `${bounds.startTime} - ${bounds.endTime}`
      : 'Time unavailable',
    dateFormatted: formatAcademicDateFull(exam.examDate),
    ...classified,
  };
}

/**
 * Evaluate all exams cleanly with mutually exclusive primary status buckets and
 * accurate Today / Upcoming / Ongoing / Completed summary counts.
 */
export function evaluateExamSchedule(exams = [], nowMs = Date.now(), verifiedMappings = []) {
  const todayIso = getAcademicDateParts(nowMs).dateIso;
  const items = exams.map((exam) => classifyExamItem(exam, nowMs, verifiedMappings));

  let upcomingOnlyCount = 0;
  let todayCount = 0;
  let ongoingCount = 0;
  let completedCount = 0;
  let cancelledCount = 0;
  let timeUnavailableTodayCount = 0;

  for (const item of items) {
    if (item.exam.examDate === todayIso) {
      todayCount += 1;
    }
    if (item.status === SCHEDULE_STATUS.CANCELLED) {
      cancelledCount += 1;
    } else if (item.status === SCHEDULE_STATUS.COMPLETED) {
      completedCount += 1;
    } else if (item.status === SCHEDULE_STATUS.ONGOING) {
      ongoingCount += 1;
    } else if (
      item.status === SCHEDULE_STATUS.UPCOMING ||
      item.status === SCHEDULE_STATUS.TODAY ||
      item.status === SCHEDULE_STATUS.STARTING_SOON
    ) {
      upcomingOnlyCount += 1;
    } else if (item.status === SCHEDULE_STATUS.TIME_UNAVAILABLE) {
      if (item.exam.examDate === todayIso) {
        timeUnavailableTodayCount += 1;
      }
    }
  }

  const compareByStartAsc = (a, b) => {
    if (a.startMs !== null && b.startMs !== null) return a.startMs - b.startMs;
    if (a.exam.examDate !== b.exam.examDate) return a.exam.examDate.localeCompare(b.exam.examDate);
    if (a.startMs !== null) return -1;
    if (b.startMs !== null) return 1;
    return a.exam.courseCode.localeCompare(b.exam.courseCode);
  };

  const compareCompletedDesc = (a, b) => {
    if (a.endMs !== null && b.endMs !== null && a.endMs !== b.endMs) return b.endMs - a.endMs;
    if (a.exam.examDate !== b.exam.examDate) return b.exam.examDate.localeCompare(a.exam.examDate);
    if (a.endMs !== null && b.endMs === null) return -1;
    if (b.endMs !== null && a.endMs === null) return 1;
    return b.exam.refId.localeCompare(a.exam.refId);
  };

  const ongoingExams = items
    .filter((i) => i.status === SCHEDULE_STATUS.ONGOING)
    .sort(compareByStartAsc);

  const upcomingExams = items
    .filter(
      (i) =>
        i.status === SCHEDULE_STATUS.STARTING_SOON ||
        i.status === SCHEDULE_STATUS.TODAY ||
        i.status === SCHEDULE_STATUS.UPCOMING,
    )
    .sort(compareByStartAsc);

  const completedExams = items
    .filter((i) => i.status === SCHEDULE_STATUS.COMPLETED)
    .sort(compareCompletedDesc);

  const todayExams = items
    .filter((i) => i.exam.examDate === todayIso)
    .sort(compareByStartAsc);

  const currentExam = ongoingExams[0] || null;
  const nextExam = upcomingExams[0] || null;

  return {
    todayIso,
    items,
    todayExams,
    ongoingExams,
    upcomingExams,
    completedExams,
    currentExam,
    nextExam,
    summary: {
      total: items.length,
      upcomingCount: upcomingOnlyCount,
      todayCount,
      ongoingCount,
      completedCount,
      cancelledCount,
      timeUnavailableTodayCount,
    },
  };
}

export function filterAndSortExams(evaluation, filterKey = 'all') {
  if (filterKey === 'today') return evaluation.todayExams;
  if (filterKey === 'upcoming') return evaluation.upcomingExams;
  if (filterKey === 'ongoing') return evaluation.ongoingExams;
  if (filterKey === 'completed') return evaluation.completedExams;

  const activeAndFuture = evaluation.items
    .filter((i) => i.status !== SCHEDULE_STATUS.COMPLETED)
    .sort((a, b) => {
      if (a.startMs !== null && b.startMs !== null) return a.startMs - b.startMs;
      if (a.exam.examDate !== b.exam.examDate) return a.exam.examDate.localeCompare(b.exam.examDate);
      return a.exam.courseCode.localeCompare(b.exam.courseCode);
    });
  return [...activeAndFuture, ...evaluation.completedExams];
}

/**
 * Evaluate classes for today (handling consecutive/overlapping sessions, breaks, holidays,
 * missing timings, and real-time countdowns in Asia/Kolkata).
 */
export function evaluateDailyClasses({
  sessions = [],
  referenceSlots = [],
  periodsInferred = false,
  nowMs = Date.now(),
  cancelledKeys = null,
}) {
  const today = getAcademicDateParts(nowMs);
  const slotMap = new Map(referenceSlots.map((s) => [s.slot, s]));

  const evaluated = sessions.map((session) => {
    const startRef = !periodsInferred ? slotMap.get(session.startPeriod) : null;
    const endRef = !periodsInferred ? slotMap.get(session.endPeriod) : null;

    let startTime = session.startTime || startRef?.start || null;
    let endTime = session.endTime || endRef?.end || null;
    if (periodsInferred) {
      startTime = null;
      endTime = null;
    }

    const bounds =
      startTime && endTime ? resolveAcademicEventBoundsMs(today.dateIso, startTime, endTime) : null;

    const sessionKey = `${session.day}:${session.startPeriod}:${session.endPeriod}:${session.courseCode || session.raw}`;
    const isCancelled = Boolean(
      session.cancelled || (cancelledKeys && cancelledKeys.has(sessionKey)),
    );

    const classified = classifyScheduleInterval({
      dateIso: today.dateIso,
      startMs: bounds?.startMs ?? null,
      endMs: bounds?.endMs ?? null,
      nowMs,
      cancelled: isCancelled,
    });

    return {
      session,
      sessionKey,
      startMs: bounds?.startMs ?? null,
      endMs: bounds?.endMs ?? null,
      startTime: bounds?.startTime ?? null,
      endTime: bounds?.endTime ?? null,
      timeRangeLabel: bounds ? `${bounds.startTime} - ${bounds.endTime}` : null,
      durationMinutes: bounds?.durationMinutes ?? null,
      ...classified,
    };
  });

  evaluated.sort((a, b) => {
    if (a.startMs !== null && b.startMs !== null && a.startMs !== b.startMs) {
      return a.startMs - b.startMs;
    }
    return a.session.startPeriod - b.session.startPeriod;
  });

  // Detect overlapping sessions cleanly
  const overlappingKeys = new Set();
  for (let i = 0; i < evaluated.length; i += 1) {
    const a = evaluated[i];
    if (a.startMs === null || a.endMs === null) continue;
    for (let j = i + 1; j < evaluated.length; j += 1) {
      const b = evaluated[j];
      if (b.startMs === null || b.endMs === null) continue;
      if (a.startMs < b.endMs && b.startMs < a.endMs) {
        overlappingKeys.add(a.sessionKey);
        overlappingKeys.add(b.sessionKey);
      }
    }
  }

  const annotated = evaluated.map((item) => ({
    ...item,
    isOverlapping: overlappingKeys.has(item.sessionKey),
  }));

  const currentClasses = annotated.filter((c) => c.status === SCHEDULE_STATUS.ONGOING);
  const remainingClasses = annotated.filter(
    (c) =>
      c.status === SCHEDULE_STATUS.STARTING_SOON ||
      c.status === SCHEDULE_STATUS.TODAY ||
      c.status === SCHEDULE_STATUS.UPCOMING,
  );
  const completedClasses = annotated.filter((c) => c.status === SCHEDULE_STATUS.COMPLETED);

  const currentClass = currentClasses[0] || null;
  const nextClass = remainingClasses[0] || null;
  const timedClasses = annotated.filter((c) => c.startMs !== null && c.endMs !== null);
  const allCompleted =
    annotated.length > 0 &&
    timedClasses.length === annotated.length &&
    currentClasses.length === 0 &&
    remainingClasses.length === 0 &&
    completedClasses.length === annotated.length;

  return {
    todayIso: today.dateIso,
    todayWeekday: today.weekday,
    classes: annotated,
    currentClass,
    currentClasses,
    nextClass,
    remainingClasses,
    completedClasses,
    allCompleted,
    noClassesToday: annotated.length === 0,
  };
}

/**
 * Compute the earliest upcoming event boundary (ms) for smart clock wakeups:
 * - event startMs - 15m (STARTING_SOON boundary)
 * - event startMs (ONGOING boundary)
 * - event endMs (COMPLETED boundary)
 * - Asia/Kolkata midnight rollover
 */
export function computeNextScheduleBoundaryMs({
  exams = [],
  classes = [],
  nowMs = Date.now(),
}) {
  const today = getAcademicDateParts(nowMs);
  let earliest = today.nextMidnightMs;

  const consider = (ts) => {
    if (Number.isFinite(ts) && ts > nowMs && ts < earliest) {
      earliest = ts;
    }
  };

  for (const item of exams) {
    if (item?.startMs) {
      consider(item.startMs - STARTING_SOON_WINDOW_MS);
      consider(item.startMs);
    }
    if (item?.endMs) consider(item.endMs);
  }
  for (const item of classes) {
    if (item?.startMs) {
      consider(item.startMs - STARTING_SOON_WINDOW_MS);
      consider(item.startMs);
    }
    if (item?.endMs) consider(item.endMs);
  }

  return earliest;
}

/**
 * Strict Asia/Kolkata date-only exam classification (mutually exclusive):
 * - examDate === todayIST -> TODAY
 * - examDate > todayIST   -> UPCOMING
 * - examDate < todayIST   -> PAST
 * No countdowns, assumed timings, or time-based completion logic.
 */
export function classifyExamDateOnly(exam, nowMs = Date.now()) {
  const todayIso = getAcademicDateParts(nowMs).dateIso;
  const dateIso = String(exam?.examDate || '');
  if (dateIso === todayIso) {
    return {
      status: 'TODAY',
      label: 'Today',
      tone: 'today',
      dateFormatted: formatAcademicDateFull(dateIso),
    };
  }
  if (dateIso > todayIso) {
    return {
      status: 'UPCOMING',
      label: 'Upcoming',
      tone: 'upcoming',
      dateFormatted: formatAcademicDateFull(dateIso),
    };
  }
  return {
    status: 'PAST',
    label: 'Past',
    tone: 'past',
    dateFormatted: formatAcademicDateFull(dateIso),
  };
}

export function evaluateExamSeatingByDate(exams = [], nowMs = Date.now()) {
  const todayIso = getAcademicDateParts(nowMs).dateIso;
  const items = exams.map((exam) => ({
    exam,
    ...classifyExamDateOnly(exam, nowMs),
  }));

  const todayExams = items
    .filter((i) => i.status === 'TODAY')
    .sort((a, b) => a.exam.examSlot.localeCompare(b.exam.examSlot) || a.exam.courseCode.localeCompare(b.exam.courseCode));

  const upcomingExams = items
    .filter((i) => i.status === 'UPCOMING')
    .sort(
      (a, b) =>
        a.exam.examDate.localeCompare(b.exam.examDate) ||
        a.exam.examSlot.localeCompare(b.exam.examSlot) ||
        a.exam.courseCode.localeCompare(b.exam.courseCode),
    );

  const pastExams = items
    .filter((i) => i.status === 'PAST')
    .sort(
      (a, b) =>
        b.exam.examDate.localeCompare(a.exam.examDate) ||
        a.exam.examSlot.localeCompare(b.exam.examSlot) ||
        a.exam.courseCode.localeCompare(b.exam.courseCode),
    );

  return {
    todayIso,
    items,
    todayExams,
    upcomingExams,
    pastExams,
    nextUpcomingExam: upcomingExams[0] || null,
    summary: {
      todayCount: todayExams.length,
      upcomingCount: upcomingExams.length,
      pastCount: pastExams.length,
      total: items.length,
    },
  };
}

export function filterExamSeatingByDate(evaluation, filterKey = 'all') {
  if (filterKey === 'today') return evaluation.todayExams;
  if (filterKey === 'upcoming') return evaluation.upcomingExams;
  if (filterKey === 'past') return evaluation.pastExams;
  return [...evaluation.todayExams, ...evaluation.upcomingExams, ...evaluation.pastExams];
}
