import {
  formatAcademicDateFull,
  getAcademicDateParts,
  parseClockTimeMinutes,
  resolveAcademicEventBoundsMs,
} from './scheduling_engine.mjs';
import { evaluateExamSeatingByDate } from './scheduling_engine.mjs';
import { computeCourseWeightedTotals, LTPS_NAMES, LTPS_PARTS, LTPS_WEIGHTS } from './bunk_planner_core.mjs';

export const NOTIFICATION_CATEGORIES = {
  CLASS_REMINDERS: 'class_reminders',
  EXAM_ALERTS: 'exam_alerts',
  ATTENDANCE_ALERTS: 'attendance_alerts',
  ACADEMIC_UPDATES: 'academic_updates',
  FEE_REMINDERS: 'fee_reminders',
  HOSTEL_OUTPASS: 'hostel_outpass',
  APP_UPDATES: 'app_updates',
  ADMIN_ANNOUNCEMENT: 'admin_announcement',
};

export const ANDROID_CHANNEL_CONFIG = [
  {
    id: 'class_reminders',
    name: 'Class Reminders',
    description: 'Upcoming scheduled class notifications in Asia/Kolkata.',
    importance: 'high',
  },
  {
    id: 'exam_alerts',
    name: 'Exam Alerts',
    description: 'Examination day reminders and verified room allotments.',
    importance: 'high',
  },
  {
    id: 'attendance_alerts',
    name: 'Attendance Alerts',
    description: 'Attendance threshold-crossing and recovery updates.',
    importance: 'default',
  },
  {
    id: 'academic_updates',
    name: 'Academic Updates',
    description: 'Newly synced CGPA results, internal marks, and timetable changes.',
    importance: 'default',
  },
  {
    id: 'fee_reminders',
    name: 'Fee Reminders',
    description: 'Verified fee structure changes and payment updates.',
    importance: 'default',
  },
  {
    id: 'hostel_outpass',
    name: 'Hostel Outpass',
    description: 'Outpass approvals, cancellations, and departure/return reminders.',
    importance: 'high',
  },
  {
    id: 'app_updates',
    name: 'App Updates',
    description: 'Manual Android APK release notifications.',
    importance: 'low',
  },
];

export const CLASS_REMINDER_INTERVALS = [5, 10, 15, 30];
export const MAX_STORED_NOTIFICATIONS = 80;

export const DEFAULT_NOTIFICATION_PREFS = {
  masterEnabled: true,
  classReminders: true,
  examReminders: true,
  attendanceAlerts: true,
  academicUpdates: true,
  feeReminders: true,
  hostelOutpass: true,
  dailyBriefing: true,
  appUpdateAlerts: true,
  adminAnnouncements: true,
  sound: true,
  vibration: true,
  lockScreenPrivacy: true, // Always hide marks, CGPA, money & personal IDs on lock screens by default
  quietHoursEnabled: false,
  quietHoursStart: '22:30',
  quietHoursEnd: '07:00',
  classReminderMinutes: 10,
  dailyBriefingTime: '07:30',
};

const REFERENCE_SLOT_MAP = new Map([
  [1, { start: '7:10 AM', end: '8:00 AM' }],
  [2, { start: '8:00 AM', end: '8:50 AM' }],
  [3, { start: '9:20 AM', end: '10:10 AM' }],
  [4, { start: '10:10 AM', end: '11:00 AM' }],
  [5, { start: '11:10 AM', end: '12:00 PM' }],
  [6, { start: '12:00 PM', end: '12:50 PM' }],
  [7, { start: '1:00 PM', end: '1:50 PM' }],
  [8, { start: '1:50 PM', end: '2:40 PM' }],
  [9, { start: '2:40 PM', end: '3:30 PM' }],
  [10, { start: '3:40 PM', end: '4:20 PM' }],
  [11, { start: '4:20 PM', end: '5:30 PM' }],
]);

function normalizeClockHHMM(raw, fallback) {
  const str = String(raw || '').trim();
  const match = str.match(/^(\d{2}):(\d{2})$/);
  if (!match) return fallback;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return fallback;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function sanitizeNotificationPrefs(input) {
  const src = input && typeof input === 'object' ? input : {};
  const interval = Number(src.classReminderMinutes);
  return {
    masterEnabled: src.masterEnabled !== false,
    classReminders: src.classReminders !== false,
    examReminders: src.examReminders !== false,
    attendanceAlerts: src.attendanceAlerts !== false,
    academicUpdates: src.academicUpdates !== false,
    feeReminders: src.feeReminders !== false,
    hostelOutpass: src.hostelOutpass !== false,
    dailyBriefing: src.dailyBriefing !== false,
    appUpdateAlerts: src.appUpdateAlerts !== false,
    adminAnnouncements: src.adminAnnouncements !== false,
    sound: src.sound !== false,
    vibration: src.vibration !== false,
    lockScreenPrivacy: src.lockScreenPrivacy !== false,
    quietHoursEnabled: src.quietHoursEnabled === true,
    quietHoursStart: normalizeClockHHMM(src.quietHoursStart, DEFAULT_NOTIFICATION_PREFS.quietHoursStart),
    quietHoursEnd: normalizeClockHHMM(src.quietHoursEnd, DEFAULT_NOTIFICATION_PREFS.quietHoursEnd),
    classReminderMinutes: CLASS_REMINDER_INTERVALS.includes(interval) ? interval : 10,
    dailyBriefingTime: normalizeClockHHMM(src.dailyBriefingTime, DEFAULT_NOTIFICATION_PREFS.dailyBriefingTime),
  };
}

export function isCategoryEnabled(prefs, category) {
  if (!prefs?.masterEnabled) return false;
  if (category === NOTIFICATION_CATEGORIES.CLASS_REMINDERS) return Boolean(prefs.classReminders);
  if (category === NOTIFICATION_CATEGORIES.EXAM_ALERTS) return Boolean(prefs.examReminders);
  if (category === NOTIFICATION_CATEGORIES.ATTENDANCE_ALERTS) return Boolean(prefs.attendanceAlerts);
  if (category === NOTIFICATION_CATEGORIES.ACADEMIC_UPDATES) return Boolean(prefs.academicUpdates);
  if (category === NOTIFICATION_CATEGORIES.FEE_REMINDERS) return Boolean(prefs.feeReminders);
  if (category === NOTIFICATION_CATEGORIES.HOSTEL_OUTPASS) return Boolean(prefs.hostelOutpass);
  if (category === NOTIFICATION_CATEGORIES.APP_UPDATES) return Boolean(prefs.appUpdateAlerts);
  if (category === NOTIFICATION_CATEGORIES.ADMIN_ANNOUNCEMENT) return prefs.adminAnnouncements !== false;
  return true;
}

/** Check whether `nowMs` falls inside configured Asia/Kolkata quiet hours. */
export function isWithinQuietHours(prefs, nowMs = Date.now()) {
  if (!prefs?.quietHoursEnabled) return false;
  const startMin = parseClockTimeMinutes(prefs.quietHoursStart);
  const endMin = parseClockTimeMinutes(prefs.quietHoursEnd);
  if (startMin === null || endMin === null || startMin === endMin) return false;
  const nowMin = getAcademicDateParts(nowMs).totalMinutes;
  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin;
  }
  return nowMin >= startMin || nowMin < endMin;
}

/** Strip sensitive grades, INR amounts, CGPA digits, and student identifiers when preparing lock-screen text. */
export function resolveLockScreenPayload(item, lockScreenPrivacy = true) {
  if (!lockScreenPrivacy) {
    return {
      title: String(item.title || 'KLAttendly'),
      body: String(item.body || ''),
    };
  }
  const pubTitle = item.publicTitle || item.title || 'KLAttendly Update';
  let pubBody = item.publicBody;
  if (!pubBody) {
    if (item.category === NOTIFICATION_CATEGORIES.ATTENDANCE_ALERTS) {
      pubBody = 'Attendance threshold update — open KLAttendly to inspect.';
    } else if (item.category === NOTIFICATION_CATEGORIES.ACADEMIC_UPDATES) {
      pubBody = 'Academic update available — open KLAttendly to view details.';
    } else if (item.category === NOTIFICATION_CATEGORIES.FEE_REMINDERS) {
      pubBody = 'Fee reminder — open KLAttendly to view payment details.';
    } else {
      pubBody = item.body || 'Open KLAttendly to view details.';
    }
  }
  return { title: String(pubTitle), body: String(pubBody) };
}

/** Build upcoming/due class reminders from synchronized weekly sessions for today IST. */
export function buildClassReminderTriggers({
  sessions = [],
  courseNames = null,
  periodsInferred = false,
  reminderMinutes = 10,
  nowMs = Date.now(),
  holidays = null,
  cancelledKeys = null,
}) {
  const ist = getAcademicDateParts(nowMs);
  if (holidays && (holidays instanceof Set ? holidays.has(ist.dateIso) : holidays.includes?.(ist.dateIso))) {
    return { fireNow: [], upcomingSchedule: [] };
  }

  const safeMinutes = CLASS_REMINDER_INTERVALS.includes(Number(reminderMinutes))
    ? Number(reminderMinutes)
    : 10;
  const leadMs = safeMinutes * 60_000;
  const cancelled = cancelledKeys instanceof Set ? cancelledKeys : new Set(cancelledKeys || []);

  const fireNow = [];
  const upcomingSchedule = [];

  for (const session of sessions) {
    if (!session || session.day !== ist.weekday || session.cancelled) continue;
    const sessionKey = `${session.day}:${session.startPeriod}:${session.endPeriod}:${session.courseCode || session.raw}`;
    if (cancelled.has(sessionKey)) continue;

    let startTime = session.startTime || null;
    let endTime = session.endTime || null;
    if (!startTime && !periodsInferred) {
      startTime = REFERENCE_SLOT_MAP.get(session.startPeriod)?.start || null;
      endTime = REFERENCE_SLOT_MAP.get(session.endPeriod)?.end || null;
    }
    if (!startTime || !endTime) continue;

    const bounds = resolveAcademicEventBoundsMs(ist.dateIso, startTime, endTime);
    if (!bounds || nowMs >= bounds.endMs || nowMs >= bounds.startMs) {
      // Completed or already-started classes never fire reminders.
      continue;
    }

    const code = session.courseCode ? String(session.courseCode).trim().toUpperCase() : '';
    const resolvedName = (code && courseNames?.get?.(code)) || code || session.raw;
    const compName = session.component ? LTPS_NAMES[session.component] || session.component : 'Class';
    const roomLabel = session.room ? `Room ${session.room}` : 'Room TBA';

    const triggerAtMs = bounds.startMs - leadMs;
    const id = `class:${ist.dateIso}:${sessionKey}:m${safeMinutes}`;

    const entry = {
      id,
      category: NOTIFICATION_CATEGORIES.CLASS_REMINDERS,
      title: 'Upcoming Class',
      body: `${resolvedName} - ${compName}\nStarts in ${safeMinutes} minutes | ${roomLabel} (${startTime})`,
      publicTitle: 'Upcoming Class',
      publicBody: `${resolvedName} (${compName}) starts in ${safeMinutes}m · ${roomLabel}`,
      triggerAtMs,
      eventStartMs: bounds.startMs,
      targetView: 'timetable',
      createdAtMs: nowMs,
    };

    if (nowMs >= triggerAtMs && nowMs < bounds.startMs) {
      const remMins = Math.max(1, Math.ceil((bounds.startMs - nowMs) / 60_000));
      fireNow.push({
        ...entry,
        body: `${resolvedName} - ${compName}\nStarts in ${remMins} minute${remMins === 1 ? '' : 's'} | ${roomLabel} (${startTime})`,
      });
    } else if (triggerAtMs > nowMs) {
      upcomingSchedule.push(entry);
    }
  }

  return { fireNow, upcomingSchedule };
}

/**
 * Build date-based exam reminders preserving Today / Upcoming / Past IST rules.
 * Never fabricates AM/PM times; only schedules exact-minute reminder if verified startTime is supplied.
 */
export function buildExamReminderTriggers({
  seating = [],
  courseNames = null,
  nowMs = Date.now(),
}) {
  const ist = getAcademicDateParts(nowMs);
  const evalDate = evaluateExamSeatingByDate(seating, nowMs);
  const todayFormattedTomorrow = formatAcademicDateFull(
    new Date(Date.UTC(ist.year, ist.month - 1, ist.day + 1)).toISOString().slice(0, 10),
  );
  const tomorrowIso = (() => {
    const dt = new Date(Date.UTC(ist.year, ist.month - 1, ist.day + 1));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  })();

  const fireNow = [];
  const upcomingSchedule = [];

  for (const item of evalDate.todayExams) {
    const exam = item.exam;
    const code = String(exam.courseCode || '').trim().toUpperCase();
    const subject = (code && courseNames?.get?.(code)) || code;
    const slotUpper = String(exam.examSlot || '').toUpperCase();

    // Same-day morning reminder active cleanly from 06:00 IST onward
    if (ist.totalMinutes >= 6 * 60) {
      fireNow.push({
        id: `exam:today:${exam.examDate}:${exam.refId}`,
        category: NOTIFICATION_CATEGORIES.EXAM_ALERTS,
        title: "Today's Exam",
        body: `${subject}\n${slotUpper} Slot | Room ${exam.roomNo}`,
        publicTitle: "Today's Exam",
        publicBody: `${subject} (${slotUpper} Slot · Room ${exam.roomNo})`,
        targetView: 'seating',
        createdAtMs: nowMs,
      });
    } else {
      const sixAmMs =
        Date.UTC(ist.year, ist.month - 1, ist.day, 6, 0, 0, 0) - 330 * 60_000;
      upcomingSchedule.push({
        id: `exam:today:${exam.examDate}:${exam.refId}`,
        category: NOTIFICATION_CATEGORIES.EXAM_ALERTS,
        title: "Today's Exam",
        body: `${subject}\n${slotUpper} Slot | Room ${exam.roomNo}`,
        publicTitle: "Today's Exam",
        publicBody: `${subject} (${slotUpper} Slot · Room ${exam.roomNo})`,
        triggerAtMs: sixAmMs,
        targetView: 'seating',
      });
    }

    // Exact-minute reminder ONLY when verified official exam startTime exists (never bare AM/PM)
    if (exam.startTime && parseClockTimeMinutes(exam.startTime) !== null) {
      const bounds = resolveAcademicEventBoundsMs(exam.examDate, exam.startTime, exam.endTime || exam.startTime);
      if (bounds && bounds.startMs > nowMs) {
        const triggerAtMs = bounds.startMs - 30 * 60_000;
        const timedEntry = {
          id: `exam:timed:${exam.examDate}:${exam.refId}`,
          category: NOTIFICATION_CATEGORIES.EXAM_ALERTS,
          title: 'Exam Starting Soon',
          body: `${subject}\nStarts at ${exam.startTime} | Room ${exam.roomNo}`,
          publicTitle: 'Exam Starting Soon',
          publicBody: `${subject} at ${exam.startTime} · Room ${exam.roomNo}`,
          triggerAtMs,
          targetView: 'seating',
          createdAtMs: nowMs,
        };
        if (nowMs >= triggerAtMs) fireNow.push(timedEntry);
        else upcomingSchedule.push(timedEntry);
      }
    }
  }

  for (const item of evalDate.upcomingExams) {
    const exam = item.exam;
    if (exam.examDate !== tomorrowIso) continue;
    const code = String(exam.courseCode || '').trim().toUpperCase();
    const subject = (code && courseNames?.get?.(code)) || code;
    const slotUpper = String(exam.examSlot || '').toUpperCase();
    const id = `exam:prevday:${exam.examDate}:${exam.refId}`;
    const entry = {
      id,
      category: NOTIFICATION_CATEGORIES.EXAM_ALERTS,
      title: "Tomorrow's Exam",
      body: `${subject}\n${slotUpper} Slot | Room ${exam.roomNo}`,
      publicTitle: "Tomorrow's Exam",
      publicBody: `${subject} · ${slotUpper} Slot · Room ${exam.roomNo}`,
      targetView: 'seating',
      createdAtMs: nowMs,
      dateLabel: todayFormattedTomorrow,
    };
    if (ist.totalMinutes >= 18 * 60) {
      fireNow.push(entry);
    } else {
      const eveMs =
        Date.UTC(ist.year, ist.month - 1, ist.day, 18, 0, 0, 0) - 330 * 60_000;
      upcomingSchedule.push({ ...entry, triggerAtMs: eveMs });
    }
  }

  return { fireNow, upcomingSchedule };
}

function classifyThresholdBand(pct, target) {
  if (pct === null || !Number.isFinite(pct)) return 'unknown';
  if (pct < target - 1e-9) return 'below';
  if (pct < target + 3 - 1e-9) return 'risky';
  return 'safe';
}

/**
 * Threshold-crossing attendance alert detector (establishes baseline on first sync; notifies only on crossing/significant drops).
 */
export function evaluateAttendanceThresholdAlerts({
  courses = [],
  target = 75,
  previousSnapshot = null,
  nowMs = Date.now(),
}) {
  const nextSnapshot = {};
  const notifications = [];
  const isBaselineRun = !previousSnapshot || Object.keys(previousSnapshot).length === 0;

  for (const course of courses) {
    const code = String(course?.code || '').trim().toUpperCase();
    if (!code) continue;
    const totals = computeCourseWeightedTotals(course);
    const pct = totals.percentage;
    const band = classifyThresholdBand(pct, target);
    const totalConducted = LTPS_PARTS.reduce(
      (s, p) => s + (Number(course.components?.[p]?.conducted) || 0) * LTPS_WEIGHTS[p],
      0,
    );

    nextSnapshot[code] = { pct, band, conducted: totalConducted };
    if (isBaselineRun || pct === null) continue;

    const prev = previousSnapshot[code];
    if (!prev) continue;

    if (prev.band !== 'below' && band === 'below') {
      notifications.push({
        id: `att:below:${code}:t${target}:${Math.round(totalConducted * 100)}`,
        category: NOTIFICATION_CATEGORIES.ATTENDANCE_ALERTS,
        title: 'Attendance Alert',
        body: `${course.name} (${pct.toFixed(2)}%) dropped below your ${target}% target. Plan recovery in Bunk Planner.`,
        publicTitle: 'Attendance Alert',
        publicBody: `${course.name} dropped below your selected target.`,
        targetView: 'bunk-planner',
        createdAtMs: nowMs,
      });
    } else if (prev.band === 'safe' && band === 'risky') {
      notifications.push({
        id: `att:risky:${code}:t${target}:${Math.round(totalConducted * 100)}`,
        category: NOTIFICATION_CATEGORIES.ATTENDANCE_ALERTS,
        title: 'Attendance Approaching Target',
        body: `${course.name} (${pct.toFixed(2)}%) is within 3 pp of your ${target}% target.`,
        publicTitle: 'Attendance Warning',
        publicBody: `${course.name} attendance is close to your selected target.`,
        targetView: 'bunk-planner',
        createdAtMs: nowMs,
      });
    } else if (prev.band === 'below' && (band === 'safe' || band === 'risky')) {
      notifications.push({
        id: `att:recover:${code}:t${target}:${Math.round(totalConducted * 100)}`,
        category: NOTIFICATION_CATEGORIES.ATTENDANCE_ALERTS,
        title: 'Attendance Recovered',
        body: `${course.name} recovered to ${pct.toFixed(2)}% (above your ${target}% target).`,
        publicTitle: 'Attendance Recovered',
        publicBody: `${course.name} attendance is back above your target.`,
        targetView: 'attendance',
        createdAtMs: nowMs,
      });
    } else if (prev.pct !== null && prev.pct - pct >= 3.0) {
      notifications.push({
        id: `att:drop:${code}:${Math.round(totalConducted * 100)}`,
        category: NOTIFICATION_CATEGORIES.ATTENDANCE_ALERTS,
        title: 'Attendance Drop Detected',
        body: `${course.name} decreased by ${(prev.pct - pct).toFixed(2)} pp to ${pct.toFixed(2)}%.`,
        publicTitle: 'Attendance Update',
        publicBody: `${course.name} recorded a significant attendance decrease.`,
        targetView: 'attendance',
        createdAtMs: nowMs,
      });
    }
  }

  return { notifications, nextSnapshot };
}

/** Generate optional daily academic briefing once daily IST time is reached, using previously synced data. */
export function buildDailyBriefingNotification({
  greetingName = '',
  dailyClasses = [],
  courseNames = null,
  seating = [],
  courses = [],
  target = 75,
  briefingTime = '07:30',
  lastSyncedAtMs = 0,
  periodsInferred = false,
  nowMs = Date.now(),
}) {
  const ist = getAcademicDateParts(nowMs);
  const targetMins = parseClockTimeMinutes(briefingTime) ?? 7 * 60 + 30;
  const triggerAtMs =
    Date.UTC(ist.year, ist.month - 1, ist.day, Math.floor(targetMins / 60), targetMins % 60, 0, 0) -
    330 * 60_000;

  const todayExams = evaluateExamSeatingByDate(seating || [], nowMs).todayExams;
  const warnings = (courses || []).filter((c) => {
    const pct = computeCourseWeightedTotals(c).percentage;
    return pct !== null && pct < target - 1e-9;
  }).length;

  const sortedClasses = [...(dailyClasses || [])]
    .filter((c) => c.day === ist.weekday && !c.cancelled)
    .sort((a, b) => a.startPeriod - b.startPeriod);

  const first = sortedClasses[0] || null;
  let firstTime = first?.startTime || null;
  if (!firstTime && first && !periodsInferred) {
    firstTime = REFERENCE_SLOT_MAP.get(first.startPeriod)?.start || null;
  }
  const firstCode = first?.courseCode ? String(first.courseCode).trim().toUpperCase() : '';
  const firstName = (firstCode && courseNames?.get?.(firstCode)) || firstCode || first?.raw || '';
  const firstRoom = first?.room || 'TBA';

  const stale = !lastSyncedAtMs || nowMs - lastSyncedAtMs > 6 * 3600_000;
  const who = greetingName ? `Good morning, ${greetingName}!` : 'Good morning!';
  const parts = [
    `You have ${sortedClasses.length} class${sortedClasses.length === 1 ? '' : 'es'} and ${todayExams.length} examination${todayExams.length === 1 ? '' : 's'} today.`,
  ];
  if (first) {
    parts.push(
      firstTime
        ? `First class: ${firstName} at ${firstTime} (Room ${firstRoom}).`
        : `First class: ${firstName} (Room ${firstRoom}).`,
    );
  }
  if (warnings > 0) {
    parts.push(`${warnings} subject${warnings === 1 ? ' is' : 's are'} below ${target}% target.`);
  }
  if (stale) {
    parts.push('Note: Synced schedule may be outdated — refresh when online.');
  }

  const entry = {
    id: `briefing:${ist.dateIso}`,
    category: NOTIFICATION_CATEGORIES.ACADEMIC_UPDATES,
    title: who,
    body: parts.join(' '),
    publicTitle: 'Daily Academic Briefing',
    publicBody: `${sortedClasses.length} classes · ${todayExams.length} exams scheduled today.`,
    triggerAtMs,
    targetView: 'overview',
    createdAtMs: nowMs,
  };

  return {
    dueNow: nowMs >= triggerAtMs ? entry : null,
    scheduled: nowMs < triggerAtMs ? entry : null,
  };
}

/**
 * Compare newly synchronized ERP snapshots against baselines (silent baseline on first sync; real diffs afterwards).
 */
export function detectAcademicSyncChanges({
  domain,
  payloadSummary,
  previousBaselines = {},
  nowMs = Date.now(),
}) {
  const prev = previousBaselines?.[domain];
  const nextBaselines = { ...previousBaselines, [domain]: payloadSummary };
  if (prev === undefined) {
    return { notifications: [], nextBaselines };
  }

  const notifications = [];
  if (domain === 'cgpa' && prev.fingerprint !== payloadSummary.fingerprint) {
    notifications.push({
      id: `sync:cgpa:${payloadSummary.fingerprint}`,
      category: NOTIFICATION_CATEGORIES.ACADEMIC_UPDATES,
      title: 'CGPA & Result Updated',
      body: 'Updated semester grade details were detected from your ERP sync.',
      publicTitle: 'Academic Update',
      publicBody: 'New result details are available — open KLAttendly to view.',
      targetView: 'cgpa',
      createdAtMs: nowMs,
    });
  } else if (domain === 'seating' && Array.isArray(payloadSummary.refIds)) {
    const prevSet = new Set(prev.refIds || []);
    const added = (payloadSummary.records || []).filter((r) => !prevSet.has(r.refId));
    for (const exam of added.slice(0, 3)) {
      notifications.push({
        id: `sync:seating:${exam.refId}`,
        category: NOTIFICATION_CATEGORIES.EXAM_ALERTS,
        title: 'New Exam Room Allotted',
        body: `${exam.courseCode} on ${exam.examDate} · ${(exam.examSlot || '').toUpperCase()} Slot | Room ${exam.roomNo}`,
        publicTitle: 'Exam Room Allotted',
        publicBody: `${exam.courseCode} room assignment updated — check Exam Seating.`,
        targetView: 'seating',
        createdAtMs: nowMs,
      });
    }
  } else if (domain === 'timetable' && prev.fingerprint !== payloadSummary.fingerprint) {
    notifications.push({
      id: `sync:timetable:${payloadSummary.fingerprint}`,
      category: NOTIFICATION_CATEGORIES.ACADEMIC_UPDATES,
      title: 'Timetable Updated',
      body: 'Changes were detected in your weekly ERP class schedule. Class reminders rescheduled.',
      publicTitle: 'Timetable Updated',
      publicBody: 'Your class schedule changed — reminders updated automatically.',
      targetView: 'timetable',
      createdAtMs: nowMs,
    });
  } else if (
    domain === 'internals' &&
    payloadSummary.publishedCount > (prev.publishedCount ?? 0)
  ) {
    notifications.push({
      id: `sync:internals:${payloadSummary.fingerprint}`,
      category: NOTIFICATION_CATEGORIES.ACADEMIC_UPDATES,
      title: 'Internal Assessment Updated',
      body: 'New verified internal assessment details are available in Course Internals.',
      publicTitle: 'Academic Update',
      publicBody: 'New internal assessment details available — open KLAttendly to view.',
      targetView: 'internals',
      createdAtMs: nowMs,
    });
  } else if (domain === 'fees' && prev.fingerprint !== payloadSummary.fingerprint) {
    notifications.push({
      id: `sync:fees:${payloadSummary.fingerprint}`,
      category: NOTIFICATION_CATEGORIES.FEE_REMINDERS,
      title: 'Fee Structure Updated',
      body: 'Changes were detected in your verified fee details. Open Fee Payments to inspect.',
      publicTitle: 'Fee Reminder',
      publicBody: 'Fee status updated — open KLAttendly to inspect payment details.',
      targetView: 'payments',
      createdAtMs: nowMs,
    });
  }

  return { notifications, nextBaselines };
}

/** Merge & deduplicate notification list by stable `id`, maintaining bounded history. */
export function mergeNotifications(existing = [], incoming = [], maxItems = MAX_STORED_NOTIFICATIONS) {
  const byId = new Map();
  for (const item of existing) {
    if (item && item.id) byId.set(item.id, item);
  }
  const newlyAdded = [];
  for (const item of incoming) {
    if (!item || !item.id || byId.has(item.id)) continue;
    const record = {
      ...item,
      read: Boolean(item.read),
      createdAtMs: Number(item.createdAtMs) || Date.now(),
    };
    byId.set(item.id, record);
    newlyAdded.push(record);
  }
  const merged = [...byId.values()]
    .sort((a, b) => b.createdAtMs - a.createdAtMs)
    .slice(0, maxItems);
  return { merged, newlyAdded };
}

/** Group notifications into Today, Yesterday, and Earlier in Asia/Kolkata. */
export function groupNotificationsByDay(items = [], nowMs = Date.now()) {
  const istToday = getAcademicDateParts(nowMs);
  const todayIso = istToday.dateIso;
  const yDt = new Date(Date.UTC(istToday.year, istToday.month - 1, istToday.day - 1));
  const yesterdayIso = `${yDt.getUTCFullYear()}-${String(yDt.getUTCMonth() + 1).padStart(2, '0')}-${String(yDt.getUTCDate()).padStart(2, '0')}`;

  const groups = { Today: [], Yesterday: [], Earlier: [] };
  const sorted = [...items].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

  for (const item of sorted) {
    const itemIso = getAcademicDateParts(item.createdAtMs || nowMs).dateIso;
    if (itemIso === todayIso) groups.Today.push(item);
    else if (itemIso === yesterdayIso) groups.Yesterday.push(item);
    else groups.Earlier.push(item);
  }
  return groups;
}

export function formatRelativeNotificationTime(createdAtMs, nowMs = Date.now()) {
  const diffSec = Math.max(0, Math.floor((nowMs - (createdAtMs || nowMs)) / 1000));
  if (diffSec < 45) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  return formatAcademicDateFull(getAcademicDateParts(createdAtMs).dateIso);
}

/** Parse versionCode integer from tag like "attendly-debug-9" -> 9. */
export function parseReleaseVersionCode(tagName) {
  const m = String(tagName || '').match(/(\d+)(?!.*\d)/);
  return m ? Number(m[1]) : 0;
}

function isApprovedDownloadUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const u = new URL(trimmed, 'https://klcampus.codedev.co.in');
    if (u.protocol !== 'https:' && u.hostname !== 'localhost') return false;
    return (
      u.hostname === 'github.com' ||
      u.hostname === 'objects.githubusercontent.com' ||
      u.hostname === 'klattendly.codedev.co.in' ||
      u.hostname === 'klcampus.codedev.co.in' ||
      u.hostname === 'localhost'
    );
  } catch {
    return false;
  }
}

function isValidSha256(hash) {
  if (!hash) return true; // Optional unless supplied; if supplied must be strict 64-hex
  return /^[a-f0-9]{64}$/i.test(String(hash).trim());
}

/**
 * Evaluate public `/update.json` manifest against native installed package version metadata.
 * Handles missing/404 manifests cleanly as 'no_release' rather than throwing session errors.
 */
export function evaluateAppUpdateManifest({
  manifest,
  installedVersionCode = null,
  installedVersionName = null,
}) {
  const hasNativeVersion =
    Number.isSafeInteger(installedVersionCode) && Number(installedVersionCode) > 0;

  if (!manifest || typeof manifest !== 'object') {
    return {
      state: 'no_release',
      statusText: 'No published release available.',
      installedVersionCode: hasNativeVersion ? Number(installedVersionCode) : null,
      installedVersionName: hasNativeVersion ? String(installedVersionName || '') : null,
      availableVersionCode: null,
      availableVersionName: null,
      releaseDate: null,
      releaseNotes: '',
      downloadUrl: null,
      sha256: null,
      signingIdentity: '',
      updateAvailable: false,
    };
  }

  const m = manifest;
  const code = Number(m.versionCode);
  const name = typeof m.versionName === 'string' ? m.versionName.trim() : '';
  const url = typeof m.downloadUrl === 'string' ? m.downloadUrl.trim() : '';
  const sha = typeof m.sha256 === 'string' ? m.sha256.trim() : null;

  if (
    m.status === 'no_release' ||
    !Number.isSafeInteger(code) ||
    code <= 0 ||
    !name ||
    !isApprovedDownloadUrl(url) ||
    !isValidSha256(sha)
  ) {
    return {
      state: 'no_release',
      statusText: 'No published release available.',
      installedVersionCode: hasNativeVersion ? Number(installedVersionCode) : null,
      installedVersionName: hasNativeVersion ? String(installedVersionName || '') : null,
      availableVersionCode: null,
      availableVersionName: null,
      releaseDate: null,
      releaseNotes: '',
      downloadUrl: null,
      sha256: null,
      signingIdentity: typeof m.signingIdentity === 'string' ? m.signingIdentity : '',
      updateAvailable: false,
    };
  }

  const updateAvailable = hasNativeVersion ? code > Number(installedVersionCode) : false;

  return {
    state: updateAvailable ? 'available' : hasNativeVersion ? 'latest' : 'available',
    statusText: !hasNativeVersion
      ? `Latest published APK: v${name} (build ${code})`
      : updateAvailable
        ? 'New update available.'
        : 'You are using the latest version.',
    installedVersionCode: hasNativeVersion ? Number(installedVersionCode) : null,
    installedVersionName: hasNativeVersion ? String(installedVersionName || '') : null,
    availableVersionCode: code,
    availableVersionName: name,
    releaseDate: typeof m.releaseDate === 'string' ? m.releaseDate : null,
    releaseNotes: Array.isArray(m.releaseNotes)
      ? m.releaseNotes.map((line) => String(line || '').trim()).filter(Boolean).join('\n')
      : typeof m.releaseNotes === 'string'
        ? m.releaseNotes.trim()
        : '',
    downloadUrl: url,
    sha256: sha,
    signingIdentity: typeof m.signingIdentity === 'string' ? m.signingIdentity : '',
    updateAvailable,
  };
}

/** Deterministic non-PII storage suffix so raw university IDs are not used directly in keys. */
export function hashAccountScope(studentId) {
  const s = String(studentId || '').trim();
  if (!s) return 'anon';
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 'acct_' + (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Evaluate verified outpass approval/cancellation changes and upcoming/return-time reminders.
 * Lock-screen public text omits private outing reasons; only runs when verified data arrives.
 */
export function evaluateOutpassAlerts({
  requests = [],
  previousSnapshot = null,
  nowMs = Date.now(),
}) {
  const list = Array.isArray(requests) ? requests : [];
  const nextSnapshot = {};
  const notifications = [];
  const scheduled = [];

  for (const rec of list) {
    const id = String(rec?.requestId || '').trim();
    if (!id) continue;
    const approvalStatus = String(rec?.approvalStatus || 'unknown');
    const cancellationStatus = String(rec?.cancellationStatus || '').trim();
    nextSnapshot[id] = {
      approvalStatus,
      cancellationStatus,
    };

    const prev = previousSnapshot && typeof previousSnapshot === 'object' ? previousSnapshot[id] : null;
    if (prev) {
      if (prev.approvalStatus !== approvalStatus && approvalStatus !== 'unknown') {
        const label = rec?.approvalLabel || approvalStatus;
        notifications.push({
          id: `outpass:status:${id}:${approvalStatus}`,
          category: NOTIFICATION_CATEGORIES.HOSTEL_OUTPASS,
          title: `Outpass ${label}`,
          body: `Your hostel outpass for ${rec?.outingDate || 'the selected date'} is now ${label}.`,
          publicTitle: 'Hostel Outpass Updated',
          publicBody: 'Your hostel outpass approval status changed. Open app to view.',
          createdAtMs: nowMs,
          read: false,
          targetView: 'outpass',
        });
      }
      if (cancellationStatus && prev.cancellationStatus !== cancellationStatus) {
        notifications.push({
          id: `outpass:cancel:${id}:${cancellationStatus}`,
          category: NOTIFICATION_CATEGORIES.HOSTEL_OUTPASS,
          title: 'Outpass Cancellation Updated',
          body: `Cancellation status for ${rec?.outingDate || 'your request'}: ${cancellationStatus}.`,
          publicTitle: 'Hostel Outpass Updated',
          publicBody: 'An outpass cancellation status changed. Open app to view.',
          createdAtMs: nowMs,
          read: false,
          targetView: 'outpass',
        });
      }
    }

    if (approvalStatus === 'approved') {
      const outMs = typeof rec?.outTimestampMs === 'number' ? rec.outTimestampMs : null;
      const inMs = typeof rec?.inTimestampMs === 'number' ? rec.inTimestampMs : null;

      if (outMs !== null && outMs > nowMs && outMs - nowMs <= 24 * 3600_000) {
        const remindAt = Math.max(nowMs, outMs - 30 * 60_000);
        if (remindAt === nowMs) {
          notifications.push({
            id: `outpass:upcoming:${id}`,
            category: NOTIFICATION_CATEGORIES.HOSTEL_OUTPASS,
            title: 'Upcoming Approved Outing',
            body: `Approved departure at ${rec?.outTime || 'scheduled time'} (${rec?.outingDate || ''}).`,
            publicTitle: 'Upcoming Approved Outing',
            publicBody: 'You have an approved hostel outing scheduled soon.',
            createdAtMs: nowMs,
            read: false,
            targetView: 'outpass',
          });
        } else {
          scheduled.push({
            id: `outpass:upcoming:${id}`,
            category: NOTIFICATION_CATEGORIES.HOSTEL_OUTPASS,
            title: 'Upcoming Approved Outing',
            body: `Approved departure at ${rec?.outTime || 'scheduled time'} (${rec?.outingDate || ''}).`,
            publicTitle: 'Upcoming Approved Outing',
            publicBody: 'You have an approved hostel outing scheduled soon.',
            createdAtMs: remindAt,
            triggerAtMs: remindAt,
            read: false,
            targetView: 'outpass',
          });
        }
      }

      if (inMs !== null && inMs > nowMs && inMs - nowMs <= 24 * 3600_000) {
        const returnRemindAt = Math.max(nowMs, inMs - 30 * 60_000);
        if (returnRemindAt === nowMs) {
          notifications.push({
            id: `outpass:return:${id}`,
            category: NOTIFICATION_CATEGORIES.HOSTEL_OUTPASS,
            title: 'Outpass Return Reminder',
            body: `Approved return time is ${rec?.inTime || 'approaching'}.`,
            publicTitle: 'Outpass Return Reminder',
            publicBody: 'Your approved hostel outpass return window is approaching.',
            createdAtMs: nowMs,
            read: false,
            targetView: 'outpass',
          });
        } else {
          scheduled.push({
            id: `outpass:return:${id}`,
            category: NOTIFICATION_CATEGORIES.HOSTEL_OUTPASS,
            title: 'Outpass Return Reminder',
            body: `Approved return time is ${rec?.inTime || 'approaching'}.`,
            publicTitle: 'Outpass Return Reminder',
            publicBody: 'Your approved hostel outpass return window is approaching.',
            createdAtMs: returnRemindAt,
            triggerAtMs: returnRemindAt,
            read: false,
            targetView: 'outpass',
          });
        }
      }
    }
  }

  return {
    notifications,
    scheduled,
    nextSnapshot,
  };
}
