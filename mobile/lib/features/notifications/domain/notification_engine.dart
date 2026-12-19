import '../../../core/domain/ist_clock.dart';
import '../../../core/domain/ltps_calculator.dart';
import '../../../core/domain/scheduling_engine.dart';
import '../../attendance/domain/attendance_models.dart';
import '../../exam_seating/domain/seating_models.dart';
import '../../outpass/domain/outpass_models.dart';
import '../../timetable/domain/timetable_models.dart';
import 'notification_models.dart';

class NotificationEngine {
  NotificationEngine._();

  static List<ScheduledReminderItem> buildUpcomingClassReminders({
    required TimetableReport timetable,
    required List<AttendanceCourse> attendanceCourses,
    required NotificationPrefs prefs,
    int? nowMs,
  }) {
    if (!prefs.masterEnabled || !prefs.classReminders || timetable.periodsInferred) {
      return const [];
    }
    final now = nowMs ?? DateTime.now().millisecondsSinceEpoch;
    final todayParts = IstClock.parts(now);
    final nameByCode = <String, String>{
      for (final c in attendanceCourses) c.code.trim().toUpperCase(): c.name,
    };

    final reminders = <ScheduledReminderItem>[];
    for (var dayOffset = 0; dayOffset <= 1; dayOffset++) {
      final targetDateIso = IstClock.addDaysIso(todayParts.dateIso, dayOffset);
      final weekday = IstClock.weekdayForIso(targetDateIso);
      final sessions = ClassSession.groupForDay(timetable.classes, weekday);
      final isoParts = IstClock.parseIsoDate(targetDateIso);
      if (isoParts == null) continue;

      for (final session in sessions) {
        final slot = SchedulingEngine.referenceSlotMap[session.startPeriod];
        if (slot == null) continue;
        final startMin = IstClock.parseClockTimeMinutes(slot.start);
        if (startMin == null) continue;

        final startUtc = DateTime.utc(
          isoParts.year,
          isoParts.month,
          isoParts.day,
          startMin ~/ 60,
          startMin % 60,
        );
        final startEpoch = startUtc.millisecondsSinceEpoch - IstClock.istOffsetMs;
        final triggerAt = startEpoch - (prefs.classReminderMinutes * 60 * 1000);
        if (triggerAt <= now || prefs.isWithinQuietHours(triggerAt)) continue;

        final code = (session.courseCode ?? '').trim().toUpperCase();
        final subject = nameByCode[code] ?? (code.isNotEmpty ? code : 'Scheduled Class');
        final compLabel = session.component?.fullName ?? 'Class';
        final roomPart = (session.room ?? '').isNotEmpty ? ' | Room ${session.room}' : '';

        reminders.add(ScheduledReminderItem(
          id: 'cls:$targetDateIso:$code:${session.startPeriod}',
          triggerAtMs: triggerAt,
          category: NotificationCategory.classReminders,
          title: 'Upcoming Class',
          body: '$subject - $compLabel\nStarts in ${prefs.classReminderMinutes} minutes$roomPart',
          publicTitle: 'KLAttendly Class Reminder',
          publicBody: 'Open KLAttendly to view your upcoming class.',
          targetView: 'timetable',
        ));
      }
    }
    return reminders;
  }

  static List<ScheduledReminderItem> buildExamReminders({
    required List<SeatRecord> seats,
    required NotificationPrefs prefs,
    int? nowMs,
  }) {
    if (!prefs.masterEnabled || !prefs.examReminders || seats.isEmpty) {
      return const [];
    }
    final now = nowMs ?? DateTime.now().millisecondsSinceEpoch;
    final reminders = <ScheduledReminderItem>[];

    for (final seat in seats) {
      if (seat.cancelled) continue;
      final examIso = IstClock.normalizeExamDateIso(seat.examDate);
      if (examIso == null) continue;
      final dt = IstClock.parseIsoDate(examIso);
      if (dt == null) continue;

      // Same-day 07:00 AM IST reminder (respects date classification without fabricating AM/PM clock)
      final morningMs = DateTime.utc(dt.year, dt.month, dt.day, 7, 0)
              .millisecondsSinceEpoch -
          IstClock.istOffsetMs;
      if (morningMs > now && !prefs.isWithinQuietHours(morningMs)) {
        reminders.add(ScheduledReminderItem(
          id: 'exm:day:${seat.refId}:$examIso',
          triggerAtMs: morningMs,
          category: NotificationCategory.examAlerts,
          title: "Today's Exam",
          body: '${seat.courseCode} (${seat.examSlot})\nRoom: ${seat.roomNo}',
          publicTitle: 'KLAttendly Exam Alert',
          publicBody: 'You have an examination scheduled today.',
          targetView: 'seating',
        ));
      }

      // Previous evening 07:30 PM IST reminder
      final prevDt = DateTime.utc(dt.year, dt.month, dt.day - 1, 19, 30)
              .millisecondsSinceEpoch -
          IstClock.istOffsetMs;
      if (prevDt > now && !prefs.isWithinQuietHours(prevDt)) {
        reminders.add(ScheduledReminderItem(
          id: 'exm:prev:${seat.refId}:$examIso',
          triggerAtMs: prevDt,
          category: NotificationCategory.examAlerts,
          title: "Tomorrow's Exam",
          body: '${seat.courseCode} • ${seat.examSlot} | Room ${seat.roomNo}',
          publicTitle: 'KLAttendly Exam Reminder',
          publicBody: 'Open KLAttendly to review tomorrow’s exam seating.',
          targetView: 'seating',
        ));
      }
    }
    return reminders;
  }

  static List<ScheduledReminderItem> buildDailyBriefingReminders({
    TimetableReport? timetable,
    List<SeatRecord>? seats,
    required NotificationPrefs prefs,
    int? nowMs,
  }) {
    if (!prefs.masterEnabled || !prefs.dailyBriefing) {
      return const [];
    }
    final now = nowMs ?? DateTime.now().millisecondsSinceEpoch;
    final todayParts = IstClock.parts(now);
    final briefMin = IstClock.parseClockTimeMinutes(prefs.dailyBriefingTime) ?? (7 * 60 + 30);
    final reminders = <ScheduledReminderItem>[];

    for (var dayOffset = 0; dayOffset <= 1; dayOffset++) {
      final dateIso = IstClock.addDaysIso(todayParts.dateIso, dayOffset);
      final dt = IstClock.parseIsoDate(dateIso);
      if (dt == null) continue;
      final triggerAt = DateTime.utc(
            dt.year,
            dt.month,
            dt.day,
            briefMin ~/ 60,
            briefMin % 60,
          ).millisecondsSinceEpoch -
          IstClock.istOffsetMs;
      if (triggerAt <= now || prefs.isWithinQuietHours(triggerAt)) continue;

      final weekday = IstClock.weekdayForIso(dateIso);
      final classCount = timetable == null
          ? null
          : ClassSession.groupForDay(timetable.classes, weekday).length;
      final examCount = seats == null
          ? 0
          : seats
              .where((s) => !s.cancelled && IstClock.normalizeExamDateIso(s.examDate) == dateIso)
              .length;

      final parts = <String>[];
      if (classCount != null) {
        parts.add(classCount == 0
            ? 'No classes scheduled today'
            : '$classCount scheduled ${classCount == 1 ? 'session' : 'sessions'}');
      }
      if (examCount > 0) {
        parts.add('$examCount ${examCount == 1 ? 'exam' : 'exams'} today');
      }
      final body = parts.isEmpty
          ? 'Review your timetable, attendance targets, and upcoming exams.'
          : parts.join(' • ');

      reminders.add(ScheduledReminderItem(
        id: 'brief:$dateIso',
        triggerAtMs: triggerAt,
        category: NotificationCategory.academicUpdates,
        title: 'Daily Academic Briefing',
        body: body,
        publicTitle: 'KLAttendly Daily Briefing',
        publicBody: 'Open KLAttendly for your daily schedule summary.',
        targetView: 'overview',
      ));
    }
    return reminders;
  }

  /// Threshold-crossing evaluation returning human-readable attendance alerts.
  static List<({String id, String title, String body, String code})>
      evaluateAttendanceAlerts({
    required List<AttendanceCourse> courses,
    required double targetPercent,
    Map<String, double> previousPercentages = const {},
  }) {
    final alerts = <({String id, String title, String body, String code})>[];
    for (final c in courses) {
      final pct = c.weightedTotals.percentage;
      if (pct == null) continue;
      final prev = previousPercentages[c.code];

      final wasBelow = prev != null && prev < targetPercent - 1e-9;
      final isBelow = pct < targetPercent - 1e-9;
      final approaching = pct >= targetPercent - 1e-9 && pct < targetPercent + 2.5;
      final significantDrop = prev != null && (prev - pct) >= 2.5;

      if (isBelow && !wasBelow) {
        alerts.add((
          id: 'att:below:${c.code}:${targetPercent.round()}',
          code: c.code,
          title: 'Attendance Alert',
          body:
              '${c.name} (${c.code}) is ${LtpsCalculator.formatPct(pct)}, below your ${targetPercent.round()}% target.',
        ));
      } else if (wasBelow && !isBelow) {
        alerts.add((
          id: 'att:recover:${c.code}:${targetPercent.round()}',
          code: c.code,
          title: 'Attendance Recovered',
          body:
              '${c.name} (${c.code}) recovered to ${LtpsCalculator.formatPct(pct)} (above ${targetPercent.round()}% target).',
        ));
      } else if (significantDrop || approaching) {
        alerts.add((
          id: 'att:watch:${c.code}:${pct.toStringAsFixed(1)}',
          code: c.code,
          title: significantDrop ? 'Attendance Drop Detected' : 'Attendance Approaching Target',
          body:
              '${c.name} (${c.code}) is at ${LtpsCalculator.formatPct(pct)} vs ${targetPercent.round()}% target.',
        ));
      }
    }
    return alerts;
  }

  static List<({String id, String title, String body, String publicTitle, String publicBody})>
      evaluateOutpassAlerts({
    required List<OutpassRequest> requests,
    Map<String, ({String approval, String cancel})> previousById = const {},
  }) {
    final alerts =
        <({String id, String title, String body, String publicTitle, String publicBody})>[];
    for (final req in requests) {
      final prev = previousById[req.requestId];
      if (prev == null) continue;
      final approvalName = req.approvalStatus.name;
      if (prev.approval != approvalName &&
          req.approvalStatus != OutpassApprovalStatus.unknown) {
        alerts.add((
          id: 'outpass:status:${req.requestId}:$approvalName',
          title: 'Outpass ${req.approvalLabel}',
          body:
              'Your hostel outpass for ${req.outingDate} is now ${req.approvalLabel}.',
          publicTitle: 'Hostel Outpass Updated',
          publicBody:
              'Your hostel outpass approval status changed. Open app to view.',
        ));
      }
      final cancel = (req.cancellationStatus ?? '').trim();
      if (cancel.isNotEmpty && prev.cancel != cancel) {
        alerts.add((
          id: 'outpass:cancel:${req.requestId}:$cancel',
          title: 'Outpass Cancellation Updated',
          body:
              'Cancellation status for ${req.outingDate}: $cancel.',
          publicTitle: 'Hostel Outpass Updated',
          publicBody:
              'An outpass cancellation status changed. Open app to view.',
        ));
      }
    }
    return alerts;
  }

  static List<ScheduledReminderItem> buildOutpassReminders({
    required List<OutpassRequest> requests,
    required NotificationPrefs prefs,
    int? nowMs,
  }) {
    if (!prefs.masterEnabled || !prefs.hostelOutpassAlerts) return const [];
    final now = nowMs ?? DateTime.now().millisecondsSinceEpoch;
    final reminders = <ScheduledReminderItem>[];

    for (final req in requests) {
      if (req.approvalStatus != OutpassApprovalStatus.approved) continue;
      final outMs = req.outTimestampMs;
      final inMs = req.inTimestampMs;

      if (outMs != null && outMs > now && outMs - now <= 24 * 3600000) {
        final triggerAt = outMs - 30 * 60000;
        if (triggerAt > now && !prefs.isWithinQuietHours(triggerAt)) {
          reminders.add(ScheduledReminderItem(
            id: 'outpass:up:${req.requestId}',
            triggerAtMs: triggerAt,
            category: NotificationCategory.hostelOutpass,
            title: 'Upcoming Approved Outing',
            body:
                'Approved departure at ${req.outTime ?? 'scheduled time'} (${req.outingDate}).',
            publicTitle: 'Upcoming Approved Outing',
            publicBody: 'You have an approved hostel outing scheduled soon.',
            targetView: 'outpass',
          ));
        }
      }

      if (inMs != null && inMs > now && inMs - now <= 24 * 3600000) {
        final triggerAt = inMs - 30 * 60000;
        if (triggerAt > now && !prefs.isWithinQuietHours(triggerAt)) {
          reminders.add(ScheduledReminderItem(
            id: 'outpass:ret:${req.requestId}',
            triggerAtMs: triggerAt,
            category: NotificationCategory.hostelOutpass,
            title: 'Outpass Return Reminder',
            body: 'Approved return time is ${req.inTime ?? 'approaching'}.',
            publicTitle: 'Outpass Return Reminder',
            publicBody: 'Your approved hostel outpass return window is approaching.',
            targetView: 'outpass',
          ));
        }
      }
    }
    return reminders;
  }
}
