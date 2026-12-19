import 'package:flutter_test/flutter_test.dart';
import 'package:klattendly/core/domain/currency_format.dart';
import 'package:klattendly/core/domain/ist_clock.dart';
import 'package:klattendly/core/domain/ltps_calculator.dart';
import 'package:klattendly/core/domain/scheduling_engine.dart';
import 'package:klattendly/core/router/nav_history.dart';
import 'package:klattendly/features/attendance/domain/attendance_models.dart';
import 'package:klattendly/features/bunk_planner/domain/bunk_planner_engine.dart';
import 'package:klattendly/features/bunk_planner/domain/bunk_planner_models.dart';
import 'package:klattendly/features/exam_seating/domain/seating_models.dart';
import 'package:klattendly/features/exam_seating/presentation/seating_controller.dart';
import 'package:klattendly/features/notifications/domain/notification_engine.dart';
import 'package:klattendly/features/notifications/domain/notification_models.dart';
import 'package:klattendly/features/settings/domain/update_models.dart';
import 'package:klattendly/features/timetable/domain/timetable_models.dart';

void main() {
  group('LtpsCalculator', () {
    test('computes exact L/T/P/S weighted percentage and projections', () {
      final components = {
        LtpsPart.l: const ComponentCount(attended: 34, conducted: 40),
        LtpsPart.t: const ComponentCount(attended: 11, conducted: 12),
        LtpsPart.p: const ComponentCount(attended: 16, conducted: 18),
        LtpsPart.s: const ComponentCount(attended: 5, conducted: 8),
      };
      final tot = LtpsCalculator.totals(components);
      // 34*1 + 11*0.5 + 16*0.5 + 5*0.25 = 34 + 5.5 + 8 + 1.25 = 48.75
      // 40*1 + 12*0.5 + 18*0.5 + 8*0.25  = 40 + 6 + 9 + 2      = 57.00
      expect(tot.weightedAttended, closeTo(48.75, 1e-9));
      expect(tot.weightedConducted, closeTo(57.0, 1e-9));
      expect(tot.percentage, closeTo(100 * 48.75 / 57.0, 1e-6));

      final proj = LtpsCalculator.projection(
        weightedAttended: tot.weightedAttended,
        weightedConducted: tot.weightedConducted,
        targetPercent: 85.0,
        part: LtpsPart.l,
      );
      expect(proj.mustAttend, 0);
      expect(proj.canMiss, 0);
    });
  });

  group('IstClock & SchedulingEngine', () {
    test('classifies class statuses in Asia/Kolkata accurately', () {
      // Slot 3 is 09:20 AM - 10:10 AM IST. 2026-12-18 is a Friday.
      // 09:10 AM IST -> 03:40 AM UTC -> STARTING_SOON
      final soonMs = DateTime.utc(2026, 12, 18, 3, 40).millisecondsSinceEpoch;
      expect(
        SchedulingEngine.classifyTimedClass(
          dayShort: 'Fri',
          startPeriod: 3,
          endPeriod: 3,
          periodsInferred: false,
          nowMs: soonMs,
        ),
        ScheduleEventStatus.startingSoon,
      );

      // 09:30 AM IST -> 04:00 AM UTC -> ONGOING
      final ongoingMs = DateTime.utc(2026, 12, 18, 4, 0).millisecondsSinceEpoch;
      expect(
        SchedulingEngine.classifyTimedClass(
          dayShort: 'Fri',
          startPeriod: 3,
          endPeriod: 3,
          periodsInferred: false,
          nowMs: ongoingMs,
        ),
        ScheduleEventStatus.ongoing,
      );

      // Inferred periods always yield TIME_UNAVAILABLE
      expect(
        SchedulingEngine.classifyTimedClass(
          dayShort: 'Fri',
          startPeriod: 3,
          endPeriod: 3,
          periodsInferred: true,
          nowMs: ongoingMs,
        ),
        ScheduleEventStatus.timeUnavailable,
      );
    });

    test('classifies exam dates mutually exclusively into today, upcoming, past', () {
      final nowMs = DateTime.utc(2026, 12, 18, 6, 0).millisecondsSinceEpoch;
      expect(IstClock.parts(nowMs).dateIso, '2026-12-18');
      expect(SchedulingEngine.classifyExamByDate('2026-12-18', nowMs), ExamDateCategory.today);
      expect(SchedulingEngine.classifyExamByDate('18-12-2026', nowMs), ExamDateCategory.today);
      expect(SchedulingEngine.classifyExamByDate('2026-12-19', nowMs), ExamDateCategory.upcoming);
      expect(SchedulingEngine.classifyExamByDate('2026-12-17', nowMs), ExamDateCategory.past);
    });
  });

  group('BunkPlannerEngine', () {
    test('accumulates multi-period practical weights accurately and respects unplanned', () {
      final nowMs = DateTime.utc(2026, 12, 18, 6, 0).millisecondsSinceEpoch; // Friday
      const att = [
        AttendanceCourse(
          code: '25CS2202',
          name: 'DBMS',
          components: {
            LtpsPart.l: ComponentCount(attended: 20, conducted: 20),
            LtpsPart.p: ComponentCount(attended: 10, conducted: 10),
          },
        ),
      ];
      // Base: L=20*1 + P=10*0.5 = 25 / 25 (100%)
      const tt = TimetableReport(
        academicYear: '2026-2027',
        semester: 'Odd Sem',
        days: ['Fri'],
        periods: [3, 4],
        periodsInferred: false,
        classes: [
          TimetableSlot(
            day: 'Fri',
            period: 3,
            raw: '25CS2202-P',
            courseCode: '25CS2202',
            component: LtpsPart.p,
            room: 'L102',
          ),
          TimetableSlot(
            day: 'Fri',
            period: 4,
            raw: '25CS2202-P',
            courseCode: '25CS2202',
            component: LtpsPart.p,
            room: 'L102',
          ),
        ],
      );

      final range = BunkPlannerEngine.resolveDateRange(
        preset: PlannerDatePreset.today,
        nowMs: nowMs,
      );
      final simUnplanned = BunkPlannerEngine.simulate(
        attendanceCourses: att,
        timetable: tt,
        dates: range.dates,
        rangeCapped: range.capped,
        actionsByItemId: const {},
        targetPercent: 85,
      );
      expect(simUnplanned.overallProjectedPct, closeTo(100.0, 1e-6));

      final itemId = simUnplanned.itemsByDate['2026-12-18']!.first.id;
      final simBunk = BunkPlannerEngine.simulate(
        attendanceCourses: att,
        timetable: tt,
        dates: range.dates,
        rangeCapped: range.capped,
        actionsByItemId: {itemId: PlanAction.bunk},
        targetPercent: 85,
      );
      // 2 periods * 0.5 weight = 1.0 weighted conducted -> 25 / 26 = 96.1538%
      expect(simBunk.overallProjectedPct, closeTo(100 * 25 / 26, 1e-4));
    });
  });

  group('CurrencyFormat & Navigation & Notifications & Updater', () {
    test('formats INR integer minor units without floating point drift', () {
      expect(CurrencyFormat.formatMinor(12500000, currency: 'INR'), '₹1,25,000');
      expect(CurrencyFormat.formatMinor(105050, currency: 'INR'), '₹1,050.50');
      expect(CurrencyFormat.formatMinor(105050, masked: true), '••••');
    });

    test('maintains chronological back history and prevents duplicate pushes', () {
      final stack = NavHistoryStack();
      stack.push(const NavHistoryEntry(tabId: 'attendance'));
      stack.push(const NavHistoryEntry(tabId: 'attendance'));
      stack.push(const NavHistoryEntry(tabId: 'profile', subTab: 2));
      expect(stack.entries.length, 3);

      var p = stack.pop();
      expect(p.atRoot, false);
      expect(p.current.tabId, 'attendance');

      p = stack.pop();
      expect(p.atRoot, false);
      expect(p.current.tabId, 'overview');

      p = stack.pop();
      expect(p.atRoot, true);

      final exit = DoubleBackExitTracker(windowMs: 2000);
      expect(exit.handleRootBack(1000), false);
      expect(exit.handleRootBack(2500), true);
    });

    test('evaluates update manifest and quiet hours correctly', () {
      const m = AppUpdateManifest(
        status: 'available',
        versionName: '1.0.0',
        versionCode: 11,
        downloadUrl: 'https://klattendly.codedev.co.in/downloads/KLAttendly.apk',
        releaseDate: '2026-12-18',
        sha256: '48e89b8cf1303cc4ca42c71c459ef4dc669f1b81a6e23469490d96db6dce680e',
      );
      final avail = AppUpdateEvaluation.evaluate(
        manifest: m,
        installedVersionCode: 10,
        installedVersionName: '0.7.2',
      );
      expect(avail.updateAvailable, true);
      expect(avail.state, UpdateCheckState.available);

      final same = AppUpdateEvaluation.evaluate(
        manifest: m,
        installedVersionCode: 11,
        installedVersionName: '1.0.0',
      );
      expect(same.updateAvailable, false);
      expect(same.state, UpdateCheckState.latest);

      const prefs = NotificationPrefs(
        quietHoursEnabled: true,
        quietHoursStart: '22:30',
        quietHoursEnd: '07:00',
      );
      // 23:00 IST = 17:30 UTC
      expect(
        prefs.isWithinQuietHours(DateTime.utc(2026, 12, 18, 17, 30).millisecondsSinceEpoch),
        true,
      );
      // 10:00 IST = 04:30 UTC
      expect(
        prefs.isWithinQuietHours(DateTime.utc(2026, 12, 18, 4, 30).millisecondsSinceEpoch),
        false,
      );
    });

    test('NotificationEngine respects quietHours and builds daily briefing in IST', () {
      // 06:00 IST = 00:30 UTC on Friday 2026-12-18 (inside quietHours 22:30-07:00)
      final earlyMorningMs = DateTime.utc(2026, 12, 18, 0, 30).millisecondsSinceEpoch;
      const prefs = NotificationPrefs(
        quietHoursEnabled: true,
        quietHoursStart: '22:30',
        quietHoursEnd: '07:00',
        dailyBriefing: true,
        dailyBriefingTime: '07:30',
      );
      const tt = TimetableReport(
        academicYear: '2026-2027',
        semester: 'Odd Sem',
        days: ['Fri'],
        periods: [1, 2],
        periodsInferred: false,
        classes: [
          TimetableSlot(
            day: 'Fri',
            period: 1,
            raw: '25AI2101-L',
            courseCode: '25AI2101',
            component: LtpsPart.l,
            room: 'C101',
          ),
        ],
      );
      // Slot 1 is 07:10 AM -> 10m lead = 07:00 AM (outside <07:00 quiet hours); briefing at 07:30 AM (outside quiet hours)
      final classes = NotificationEngine.buildUpcomingClassReminders(
        timetable: tt,
        attendanceCourses: const [],
        prefs: prefs,
        nowMs: earlyMorningMs,
      );
      expect(classes.isNotEmpty, true);

      // Move quiet hours end to 08:00 -> both 07:00 class reminder and 07:30 briefing suppressed
      final suppressedPrefs = prefs.copyWith(quietHoursEnd: '08:00');
      expect(
        NotificationEngine.buildUpcomingClassReminders(
          timetable: tt,
          attendanceCourses: const [],
          prefs: suppressedPrefs,
          nowMs: earlyMorningMs,
        ),
        isEmpty,
      );
      expect(
        NotificationEngine.buildDailyBriefingReminders(
          timetable: tt,
          prefs: suppressedPrefs,
          nowMs: earlyMorningMs,
        ),
        isEmpty,
      );
      final briefings = NotificationEngine.buildDailyBriefingReminders(
        timetable: tt,
        prefs: prefs,
        nowMs: earlyMorningMs,
      );
      expect(briefings.isNotEmpty, true);
      expect(briefings.first.targetView, 'overview');
    });

    test('NavHistoryStack retains Fee Structure subTab and SeatingController excludes cancelled exams', () {
      final stack = NavHistoryStack();
      stack.push(const NavHistoryEntry(tabId: 'payments', subTab: 0));
      stack.push(const NavHistoryEntry(tabId: 'payments', subTab: 1));
      expect(stack.entries.length, 3);
      expect(stack.current.subTab, 1);

      final todayIso = IstClock.parts(DateTime.now().millisecondsSinceEpoch).dateIso;
      final summary = SeatingController.summarize([
        SeatRecord(refId: '1', courseCode: 'C1', examDate: todayIso, examSlot: 'AM', roomNo: 'R1', examType: 'Mid', cancelled: true),
        SeatRecord(refId: '2', courseCode: 'C2', examDate: todayIso, examSlot: 'PM', roomNo: 'R2', examType: 'Mid', cancelled: false),
      ]);
      expect(summary.today, 1);
      expect(summary.total, 2);
      expect(summary.nearest?.courseCode, 'C2');
    });
  });
}
