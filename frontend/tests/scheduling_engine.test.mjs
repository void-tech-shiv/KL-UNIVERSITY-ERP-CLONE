import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  academicDateAndMinutesToMs,
  classifyExamDateOnly,
  classifyExamItem,
  computeNextScheduleBoundaryMs,
  evaluateDailyClasses,
  evaluateExamSchedule,
  evaluateExamSeatingByDate,
  filterAndSortExams,
  filterExamSeatingByDate,
  getAcademicDateParts,
  parseClockTimeMinutes,
  parseTimeRangeText,
  resolveAcademicEventBoundsMs,
  SCHEDULE_STATUS,
} from '../lib/scheduling_engine.mjs';
import { REFERENCE_SLOT_TIMES } from '../lib/timetable_display.ts';

function istMs(dateIso, clockStr) {
  const mins = parseClockTimeMinutes(clockStr);
  assert.notEqual(mins, null, `Invalid clock string: ${clockStr}`);
  return academicDateAndMinutesToMs(dateIso, mins);
}

test('parses 12h/24h clocks, time ranges, and Asia/Kolkata timezone independently of device timezone', () => {
  assert.equal(parseClockTimeMinutes('09:30 AM'), 9 * 60 + 30);
  assert.equal(parseClockTimeMinutes('12:00 PM'), 12 * 60);
  assert.equal(parseClockTimeMinutes('12:15 AM'), 15);
  assert.equal(parseClockTimeMinutes('14:45'), 14 * 60 + 45);
  assert.equal(parseClockTimeMinutes('am'), null);

  const range = parseTimeRangeText('09:30 AM - 11:00 AM');
  assert.deepEqual(range, {
    startMinutes: 570,
    endMinutes: 660,
    startTime: '09:30 AM',
    endTime: '11:00 AM',
    durationMinutes: 90,
  });

  // 2026-12-18 18:45 UTC === 2026-12-19 00:15 IST (midnight rollover in Asia/Kolkata!)
  const utcEveningMs = Date.UTC(2026, 11, 18, 18, 45, 0);
  const ist = getAcademicDateParts(utcEveningMs);
  assert.equal(ist.dateIso, '2026-12-19');
  assert.equal(ist.hour24, 0);
  assert.equal(ist.minute, 15);
  assert.equal(ist.weekday, 'Sat');
});

test('exam boundary classification: before start, starting soon, exact start, during, exact end, after end', () => {
  const exam = {
    refId: '1001',
    examDate: '2026-12-18',
    examType: 'End Semester',
    examSlot: '09:30 AM - 11:00 AM',
    courseCode: '24CS3101',
    roomNo: 'E007',
  };

  // Day before -> UPCOMING
  assert.equal(classifyExamItem(exam, istMs('2026-12-17', '20:00')).status, SCHEDULE_STATUS.UPCOMING);

  // Same morning 08:30 AM (>15m before start) -> TODAY
  const morningToday = classifyExamItem(exam, istMs('2026-12-18', '08:30'));
  assert.equal(morningToday.status, SCHEDULE_STATUS.TODAY);
  assert.equal(morningToday.countdown, 'Starts in 1 hour');

  // 09:15 AM (exactly 15m before start) -> STARTING_SOON
  const soonExact = classifyExamItem(exam, istMs('2026-12-18', '09:15'));
  assert.equal(soonExact.status, SCHEDULE_STATUS.STARTING_SOON);
  assert.equal(soonExact.countdown, 'Starts in 15 minutes');

  // 09:30:00 AM (exact start boundary) -> ONGOING
  const atStart = classifyExamItem(exam, istMs('2026-12-18', '09:30'));
  assert.equal(atStart.status, SCHEDULE_STATUS.ONGOING);
  assert.equal(atStart.countdown, 'Ends in 1h 30m');

  // 10:15 AM (during exam) -> ONGOING
  const during = classifyExamItem(exam, istMs('2026-12-18', '10:15'));
  assert.equal(during.status, SCHEDULE_STATUS.ONGOING);
  assert.equal(during.countdown, 'Ends in 45 minutes');

  // 11:00:00 AM (exact end boundary) -> COMPLETED
  const atEnd = classifyExamItem(exam, istMs('2026-12-18', '11:00'));
  assert.equal(atEnd.status, SCHEDULE_STATUS.COMPLETED);

  // 11:25 AM (after exam) -> COMPLETED
  const afterEnd = classifyExamItem(exam, istMs('2026-12-18', '11:25'));
  assert.equal(afterEnd.status, SCHEDULE_STATUS.COMPLETED);
});

test('never assumes AM/PM default timings unless verified mapping is configured', () => {
  const bareAmExam = {
    refId: '2001',
    examDate: '2026-12-18',
    examType: 'End Semester',
    examSlot: 'am',
    courseCode: '24CS3102',
    roomNo: 'C101',
  };

  // Unverified bare "am" on exam day -> TIME_UNAVAILABLE ("Today - Time unavailable"), never falsely COMPLETED!
  const unmappedAtNoon = classifyExamItem(bareAmExam, istMs('2026-12-18', '12:00'));
  assert.equal(unmappedAtNoon.status, SCHEDULE_STATUS.TIME_UNAVAILABLE);
  assert.equal(unmappedAtNoon.label, 'Today - Time unavailable');

  // Verified mapping resolves exact status for same exam
  const mappedAtNoon = classifyExamItem(bareAmExam, istMs('2026-12-18', '12:00'), [
    { examType: 'End Semester', slot: 'am', startTime: '09:30 AM', endTime: '11:00 AM' },
  ]);
  assert.equal(mappedAtNoon.status, SCHEDULE_STATUS.COMPLETED);
  assert.equal(mappedAtNoon.durationMinutes, 90);
});

test('multiple exams same date (AM & PM), midnight rollover, cancelled exams, accurate counts & filters', () => {
  const exams = [
    {
      refId: '1',
      examDate: '2026-12-18',
      examType: 'End Sem',
      examSlot: '09:30 AM - 11:00 AM',
      courseCode: 'CS101',
      roomNo: 'E007',
    },
    {
      refId: '2',
      examDate: '2026-12-18',
      examType: 'End Sem',
      examSlot: '02:00 PM - 04:00 PM',
      courseCode: 'CS102',
      roomNo: 'C302',
    },
    {
      refId: '3',
      examDate: '2026-12-20',
      examType: 'End Sem',
      examSlot: '09:30 AM - 12:30 PM',
      courseCode: 'CS103',
      roomNo: 'S105',
    },
    {
      refId: '4',
      examDate: '2026-12-22',
      examType: 'End Sem',
      examSlot: '09:30 AM - 11:00 AM',
      courseCode: 'CS104',
      roomNo: 'A101',
      cancelled: true,
    },
  ];

  // At 1:50 PM IST on Dec 18: CS101 is COMPLETED, CS102 is STARTING_SOON, CS103 is UPCOMING, CS104 is CANCELLED
  const eval1350 = evaluateExamSchedule(exams, istMs('2026-12-18', '13:50'));
  assert.equal(eval1350.summary.total, 4);
  assert.equal(eval1350.summary.todayCount, 2);
  assert.equal(eval1350.summary.completedCount, 1);
  assert.equal(eval1350.summary.ongoingCount, 0);
  assert.equal(eval1350.summary.upcomingCount, 2); // CS102 + CS103 (excludes completed CS101 & cancelled CS104!)
  assert.equal(eval1350.summary.cancelledCount, 1);
  assert.equal(eval1350.nextExam?.exam.courseCode, 'CS102');
  assert.equal(eval1350.nextExam?.status, SCHEDULE_STATUS.STARTING_SOON);

  // Filters sort ongoing/upcoming ascending, completed descending
  assert.deepEqual(
    filterAndSortExams(eval1350, 'today').map((i) => i.exam.courseCode),
    ['CS101', 'CS102'],
  );
  assert.deepEqual(
    filterAndSortExams(eval1350, 'upcoming').map((i) => i.exam.courseCode),
    ['CS102', 'CS103'],
  );
  assert.deepEqual(
    filterAndSortExams(eval1350, 'completed').map((i) => i.exam.courseCode),
    ['CS101'],
  );

  // Midnight rollover check (23:55 PM - 01:00 AM)
  const rolloverBounds = resolveAcademicEventBoundsMs('2026-12-18', '23:55', '01:00');
  assert.ok(rolloverBounds && rolloverBounds.durationMinutes === 65);
  const midnightOngoing = classifyExamItem(
    {
      refId: '5',
      examDate: '2026-12-18',
      examType: 'Special',
      examSlot: '23:55 - 01:00',
      courseCode: 'CS999',
      roomNo: 'R1',
    },
    istMs('2026-12-19', '00:15'),
  );
  assert.equal(midnightOngoing.status, SCHEDULE_STATUS.ONGOING);
});

test('consecutive classes, overlapping classes, completed-all summary, and boundary wakeup calculation', () => {
  const sessions = [
    {
      day: 'Fri',
      startPeriod: 1,
      endPeriod: 1,
      periodCount: 1,
      courseCode: '24CS101',
      component: 'L',
      section: 'S1',
      room: 'C101',
      raw: '24CS101-L',
    },
    {
      day: 'Fri',
      startPeriod: 2,
      endPeriod: 2,
      periodCount: 1,
      courseCode: '24CS102',
      component: 'T',
      section: 'S1',
      room: 'C102',
      raw: '24CS102-T',
    },
    // Overlapping manual class running 08:20 AM - 09:00 AM overlaps Period 2 (08:00 AM - 08:50 AM)
    {
      day: 'Fri',
      startPeriod: 2,
      endPeriod: 2,
      periodCount: 1,
      courseCode: '24CS199',
      component: 'P',
      section: 'S2',
      room: 'Lab-2',
      raw: '24CS199-P',
      startTime: '08:20 AM',
      endTime: '09:00 AM',
    },
  ];

  // Exactly at 08:00 AM: Period 1 (7:10-8:00) is COMPLETED, Period 2 (8:00-8:50) is ONGOING
  const at0800 = evaluateDailyClasses({
    sessions,
    referenceSlots: REFERENCE_SLOT_TIMES,
    periodsInferred: false,
    nowMs: istMs('2026-12-18', '08:00'),
  });
  assert.equal(at0800.classes[0].status, SCHEDULE_STATUS.COMPLETED);
  assert.equal(at0800.currentClass?.session.courseCode, '24CS102');
  assert.equal(at0800.currentClass?.status, SCHEDULE_STATUS.ONGOING);

  // At 08:30 AM: both 24CS102 and 24CS199 are concurrently ONGOING and marked isOverlapping
  const at0830 = evaluateDailyClasses({
    sessions,
    referenceSlots: REFERENCE_SLOT_TIMES,
    periodsInferred: false,
    nowMs: istMs('2026-12-18', '08:30'),
  });
  assert.equal(at0830.currentClasses.length, 2);
  assert.equal(at0830.currentClasses[0].isOverlapping, true);
  assert.equal(at0830.currentClasses[1].isOverlapping, true);

  // At 18:00 PM: all classes completed
  const at1800 = evaluateDailyClasses({
    sessions,
    referenceSlots: REFERENCE_SLOT_TIMES,
    periodsInferred: false,
    nowMs: istMs('2026-12-18', '18:00'),
  });
  assert.equal(at1800.allCompleted, true);
  assert.equal(at1800.remainingClasses.length, 0);

  // Boundary calculation finds 15-min starting-soon boundary cleanly before IST midnight
  const at0740 = istMs('2026-12-18', '07:40');
  const during0740 = evaluateDailyClasses({
    sessions: [sessions[1]], // 08:00 AM start -> STARTING_SOON boundary is 07:45 AM!
    referenceSlots: REFERENCE_SLOT_TIMES,
    periodsInferred: false,
    nowMs: at0740,
  });
  const boundary = computeNextScheduleBoundaryMs({
    classes: during0740.classes,
    nowMs: at0740,
  });
  assert.equal(boundary, istMs('2026-12-18', '07:45'));
});

test('shared clock handles visibilitychange, pageshow, focus, and zero ERP polling', () => {
  const clockSrc = readFileSync(new URL('../lib/client/use_visible_clock.ts', import.meta.url), 'utf8');
  assert.match(clockSrc, /visibilitychange/);
  assert.match(clockSrc, /pageshow/);
  assert.match(clockSrc, /focus/);
  assert.match(clockSrc, /clearTimeout/);
  assert.doesNotMatch(clockSrc, /\/api\/erp\//);
});

test('date-only exam classification separates Today, Upcoming, and Past in Asia/Kolkata', () => {
  const exams = [
    {
      refId: '101',
      examDate: '2026-12-17',
      examType: 'End Sem',
      examSlot: 'am',
      courseCode: 'CS101',
      roomNo: 'A101',
    },
    {
      refId: '102',
      examDate: '2026-12-18',
      examType: 'End Sem',
      examSlot: 'am',
      courseCode: 'CS102',
      roomNo: 'E007',
    },
    {
      refId: '103',
      examDate: '2026-12-18',
      examType: 'End Sem',
      examSlot: 'pm',
      courseCode: 'CS103',
      roomNo: 'C302',
    },
    {
      refId: '104',
      examDate: '2026-12-20',
      examType: 'End Sem',
      examSlot: 'am',
      courseCode: 'CS104',
      roomNo: 'B201',
    },
    {
      refId: '105',
      examDate: '2026-12-19',
      examType: 'End Sem',
      examSlot: 'pm',
      courseCode: 'CS105',
      roomNo: 'D104',
    },
  ];

  // Late evening IST on Dec 18 (still Dec 18 IST even at 18:20 UTC = 23:50 IST)
  const dec18LateUtc = Date.UTC(2026, 11, 18, 18, 20, 0);
  assert.equal(classifyExamDateOnly(exams[1], dec18LateUtc).status, 'TODAY');
  assert.equal(classifyExamDateOnly(exams[1], dec18LateUtc).label, 'Today');
  assert.equal(classifyExamDateOnly(exams[1], dec18LateUtc).tone, 'today');
  assert.equal(classifyExamDateOnly(exams[3], dec18LateUtc).status, 'UPCOMING');
  assert.equal(classifyExamDateOnly(exams[3], dec18LateUtc).label, 'Upcoming');
  assert.equal(classifyExamDateOnly(exams[0], dec18LateUtc).status, 'PAST');
  assert.equal(classifyExamDateOnly(exams[0], dec18LateUtc).label, 'Past');

  const evalDec18 = evaluateExamSeatingByDate(exams, dec18LateUtc);
  assert.equal(evalDec18.todayIso, '2026-12-18');
  // Mutual exclusivity: 2 today + 2 upcoming + 1 past = 5 total; today's exams are NOT in upcomingCount!
  assert.deepEqual(evalDec18.summary, {
    todayCount: 2,
    upcomingCount: 2,
    pastCount: 1,
    total: 5,
  });
  assert.deepEqual(
    filterExamSeatingByDate(evalDec18, 'today').map((e) => e.exam.courseCode),
    ['CS102', 'CS103'],
  );
  assert.deepEqual(
    filterExamSeatingByDate(evalDec18, 'upcoming').map((e) => e.exam.courseCode),
    ['CS105', 'CS104'], // sorted ascending by date
  );
  assert.deepEqual(
    filterExamSeatingByDate(evalDec18, 'past').map((e) => e.exam.courseCode),
    ['CS101'],
  );
  assert.deepEqual(
    filterExamSeatingByDate(evalDec18, 'all').map((e) => e.exam.courseCode),
    ['CS102', 'CS103', 'CS105', 'CS104', 'CS101'], // today -> upcoming -> past
  );

  // Just 25 minutes later (18:45 UTC = 00:15 IST on Dec 19): Dec 18 flips cleanly to PAST, CS105 flips to TODAY!
  const dec19EarlyUtc = Date.UTC(2026, 11, 18, 18, 45, 0);
  const evalDec19 = evaluateExamSeatingByDate(exams, dec19EarlyUtc);
  assert.equal(evalDec19.todayIso, '2026-12-19');
  assert.deepEqual(evalDec19.summary, {
    todayCount: 1,
    upcomingCount: 1,
    pastCount: 3,
    total: 5,
  });
  assert.equal(evalDec19.todayExams[0].exam.courseCode, 'CS105');
  assert.equal(evalDec19.upcomingExams[0].exam.courseCode, 'CS104');
});

test('ExamSeatingScreen exposes exact 5 cards, 4 filters, and exact empty state strings', () => {
  const src = readFileSync(new URL('../screens/ExamSeatingScreen.tsx', import.meta.url), 'utf8');
  const idxToday = src.indexOf("label=\"Today's Exams\"");
  const idxUpcoming = src.indexOf('label="Upcoming Exams"');
  const idxPast = src.indexOf('label="Past Exams"');
  const idxTotal = src.indexOf('label="Total Exams"');
  const idxRoom = src.indexOf('label="Nearest Exam Room"');
  assert.ok(idxToday > 0 && idxToday < idxUpcoming && idxUpcoming < idxPast && idxPast < idxTotal && idxTotal < idxRoom);
  assert.match(src, /No exams scheduled today\./);
  assert.match(src, /No upcoming exams\./);
  assert.match(src, /No past exams found\./);
  assert.doesNotMatch(src, /Upcoming \/ today|Past date/);
});
