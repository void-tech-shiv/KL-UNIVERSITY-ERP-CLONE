import 'package:flutter_test/flutter_test.dart';
import 'package:klattendly/core/router/nav_history.dart';
import 'package:klattendly/features/notifications/domain/notification_engine.dart';
import 'package:klattendly/features/notifications/domain/notification_models.dart';
import 'package:klattendly/features/outpass/domain/outpass_engine.dart';
import 'package:klattendly/features/outpass/domain/outpass_models.dart';

OutpassRequest _mkReq({
  required String id,
  required String outIso,
  String? inIso,
  String? outTime,
  String? inTime,
  int? outMs,
  int? inMs,
  OutpassApprovalStatus approval = OutpassApprovalStatus.approved,
  String? cancelStatus,
  OutpassCategory cat = OutpassCategory.hourly,
}) {
  return OutpassRequest(
    requestId: id,
    outingDate: outIso,
    outingDateIso: outIso,
    outDateIso: outIso,
    inDateIso: inIso ?? outIso,
    outTime: outTime,
    inTime: inTime,
    outTimestampMs: outMs,
    inTimestampMs: inMs,
    reason: 'Family outing',
    approvalStatus: approval,
    approvalLabel: approval.defaultLabel,
    cancellationStatus: cancelStatus,
    outingCategory: cat,
  );
}

void main() {
  group('OutpassEngine Validation & Duration', () {
    test('generates all 48 24h slots (00:00..23:30) and enforces >=30m dynamic In Time', () {
      final allSlots = OutpassEngine.generateThirtyMinuteSlots();
      expect(allSlots.length, 48);
      expect(allSlots.first.label, '00:00');
      expect(allSlots[1].label, '00:30');
      expect(allSlots[46].label, '23:00');
      expect(allSlots.last.label, '23:30');
      expect(
        allSlots.every((s) => RegExp(r'^\d{2}:\d{2}$').hasMatch(s.label)),
        true,
      );

      final nowIst1015 =
          DateTime.utc(2026, 12, 19, 4, 45).millisecondsSinceEpoch;
      final dep =
          OutpassEngine.availableDepartureSlots('2026-12-19', nowMs: nowIst1015);
      expect(dep.length, 48);
      expect(dep.first.label, '00:00');
      expect(dep.last.label, '23:30');

      // Midnight, morning, afternoon, and late-night dynamic return options
      final midnightRet = OutpassEngine.availableReturnSlots(0);
      expect(midnightRet.length, 47);
      expect(midnightRet.first.label, '00:30');
      expect(midnightRet.last.label, '23:30');

      expect(OutpassEngine.availableReturnSlots(8 * 60).first.label, '08:30');
      expect(OutpassEngine.availableReturnSlots(15 * 60).first.label, '15:30');
      expect(
        OutpassEngine.availableReturnSlots(22 * 60 + 30).map((s) => s.label).toList(),
        ['23:00', '23:30'],
      );
      expect(
        OutpassEngine.availableReturnSlots(23 * 60).map((s) => s.label).toList(),
        ['23:30'],
      );
      expect(OutpassEngine.availableReturnSlots(23 * 60 + 30), isEmpty);

      // Out Time change preserves valid In Time and resets invalid ones
      expect(OutpassEngine.resolveReturnTimeAfterOutChange('12:00', '17:00'), '17:00');
      expect(OutpassEngine.resolveReturnTimeAfterOutChange('17:00', '17:00'), '');
      expect(OutpassEngine.resolveReturnTimeAfterOutChange('17:00', '16:30'), '');
      expect(OutpassEngine.resolveReturnTimeAfterOutChange('23:30', '23:30'), '');

      // Invalid equal, reversed, and < 30m durations
      for (final pair in const [
        ('14:00', '14:00'),
        ('14:00', '13:00'),
        ('14:00', '14:15'),
      ]) {
        final bad = OutpassEngine.validateHourlyDraft(
          appliedDateIso: '2026-12-20',
          outTime: pair.$1,
          inTime: pair.$2,
          reason: 'Clinic visit',
          nowMs: nowIst1015,
        );
        expect(bad.valid, false);
        expect(bad.errors['inTime'], isNotNull);
        expect(bad.durationMinutes, isNull);
      }

      // 23:30 Out Time yields no same-day return time error
      final lastSlot = OutpassEngine.validateHourlyDraft(
        appliedDateIso: '2026-12-20',
        outTime: '23:30',
        inTime: '',
        reason: 'Late arrival',
        nowMs: nowIst1015,
      );
      expect(lastSlot.valid, false);
      expect(lastSlot.errors['inTime'], OutpassEngine.noValidReturnTimeMessage);

      // Minimum 30m (23:00 -> 23:30) and standard duration
      final minOk = OutpassEngine.validateHourlyDraft(
        appliedDateIso: '2026-12-20',
        outTime: '23:00',
        inTime: '23:30',
        reason: 'Late pickup',
        nowMs: nowIst1015,
      );
      expect(minOk.valid, true);
      expect(minOk.durationMinutes, 30);

      final good = OutpassEngine.validateHourlyDraft(
        appliedDateIso: '2026-12-19',
        outTime: '12:00',
        inTime: '21:00',
        reason: 'Dental clinic appointment',
        nowMs: nowIst1015,
      );
      expect(good.valid, true);
      expect(good.durationMinutes, 540);
      expect(good.durationLabel, '9 hours');

      // Consistent 24h formatting helper
      expect(OutpassEngine.formatTime24h('12:00 AM'), '00:00');
      expect(OutpassEngine.formatTime24h('02:30 PM'), '14:30');
      expect(OutpassEngine.formatDateTime24h('2026-12-19 06:00 PM'), '2026-12-19 18:00');
    });

    test('multi-day validation computes days and hours accurately', () {
      final nowMs = DateTime.utc(2026, 12, 19, 4, 30).millisecondsSinceEpoch;
      final ok = OutpassEngine.validateMultiDayDraft(
        departureDateIso: '2026-12-24',
        departureTime: '09:00',
        returnDateIso: '2026-12-27',
        returnTime: '18:00',
        reason: 'Winter break visit home',
        nowMs: nowMs,
      );
      expect(ok.valid, true);
      expect(ok.durationLabel, '3 days 9 hours');
    });
  });

  group('OutpassEngine Status Separation & Daily Limit', () {
    test('separates approval status from schedule status without elevating expired passes', () {
      final pastPass = _mkReq(
        id: 'OP-1',
        outIso: '2026-12-10',
        outMs: DateTime.utc(2026, 12, 10, 6, 30).millisecondsSinceEpoch,
        inMs: DateTime.utc(2026, 12, 10, 15, 30).millisecondsSinceEpoch,
      );
      final validPass = _mkReq(
        id: 'OP-2',
        outIso: '2026-12-19',
        outMs: DateTime.utc(2026, 12, 19, 6, 30).millisecondsSinceEpoch,
        inMs: DateTime.utc(2026, 12, 19, 15, 30).millisecondsSinceEpoch,
      );
      final now1400Ist =
          DateTime.utc(2026, 12, 19, 8, 30).millisecondsSinceEpoch;

      expect(OutpassEngine.classifySchedule(pastPass, nowMs: now1400Ist),
          OutpassScheduleStatus.past);
      expect(OutpassEngine.classifySchedule(validPass, nowMs: now1400Ist),
          OutpassScheduleStatus.currentlyValid);
      expect(
        OutpassEngine.findCurrentlyValidApproved([pastPass, validPass], nowMs: now1400Ist)
            ?.requestId,
        'OP-2',
      );
      expect(
        OutpassEngine.findCurrentlyValidApproved([pastPass], nowMs: now1400Ist),
        isNull,
      );
    });

    test('enforces One Outpass Per Day across hourly, multiday, pending/approved/rejected/cancelled, next-day, and network fail-closed', () {
      expect(
        OutpassEngine.evaluateDailyEligibility(
          targetDateIso: '2026-12-19',
          historyRecords: const [],
          eligibilityVerified: true,
        ).canApply,
        true,
      );

      for (final st in const [
        OutpassApprovalStatus.pending,
        OutpassApprovalStatus.approved,
        OutpassApprovalStatus.rejected,
        OutpassApprovalStatus.cancelled,
      ]) {
        final blocked = OutpassEngine.evaluateDailyEligibility(
          targetDateIso: '2026-12-19',
          historyRecords: [_mkReq(id: 'OP-${st.name}', outIso: '2026-12-19', approval: st)],
          eligibilityVerified: true,
        );
        expect(blocked.canApply, false);
        expect(blocked.message, kDailyOutpassLimitMessage);
        expect(blocked.blockingRequest?.requestId, 'OP-${st.name}');
      }

      // Multi-day conflict vs next day allowed
      final md = _mkReq(
        id: 'OP-MD',
        outIso: '2026-12-24',
        inIso: '2026-12-27',
        cat: OutpassCategory.multiday,
      );
      expect(
        OutpassEngine.evaluateDailyEligibility(
          targetDateIso: '2026-12-26',
          historyRecords: [md],
          eligibilityVerified: true,
        ).canApply,
        false,
      );
      expect(
        OutpassEngine.evaluateDailyEligibility(
          targetDateIso: '2026-12-20',
          historyRecords: [_mkReq(id: 'OP-19', outIso: '2026-12-19')],
          eligibilityVerified: true,
        ).canApply,
        true,
      );

      // Network failure -> fail closed
      final err = OutpassEngine.evaluateDailyEligibility(
        targetDateIso: '2026-12-19',
        historyRecords: const [],
        eligibilityVerified: false,
      );
      expect(err.kind, OutpassEligibilityStateKind.error);
      expect(err.canApply, false);
    });
  });

  group('Outpass Pagination, Nav & Notifications', () {
    test('deduplicates pages and supports 0, 20, 39, 100, 1000 records safely', () {
      for (final total in const [0, 20, 39, 100, 1000]) {
        var acc = <OutpassRequest>[];
        for (var i = 1; i <= total; i += 20) {
          final end = (i + 19).clamp(0, total);
          final chunk = [
            for (var idx = i; idx <= end; idx++) _mkReq(id: 'OP-$idx', outIso: '2026-12-01'),
          ];
          acc = OutpassEngine.mergePages(acc, chunk).records;
        }
        expect(acc.length, total);
      }

      final partial = [for (var i = 1; i <= 20; i++) _mkReq(id: 'OP-$i', outIso: '2026-12-01')];
      final summary = OutpassEngine.computeSummary(partial, totalSourceItems: 39);
      expect(summary.isPartial, true);
      expect(summary.totalLoaded, 20);
      expect(summary.totalKnown, 39);

      final deduped = OutpassEngine.mergePages(partial, [partial.first]);
      expect(deduped.records.length, 20);
      expect(deduped.duplicatesRemoved, 1);
    });

    test('kWorkspaceTabs keeps Hostel Outpass under HOSTEL SERVICES and NotificationEngine builds reminders safely', () {
      final outTab = kWorkspaceTabs.firstWhere((t) => t.id == 'outpass');
      expect(outTab.group, WorkspaceGroup.hostelServices);
      expect(outTab.group.heading, 'HOSTEL SERVICES');

      final stack = NavHistoryStack();
      stack.push(const NavHistoryEntry(tabId: 'outpass', subTab: 3));
      stack.push(const NavHistoryEntry(tabId: 'outpass', subTab: 4));
      expect(stack.current.subTab, 4);
      final popped = stack.pop();
      expect(popped.current.tabId, 'outpass');
      expect(popped.current.subTab, 3);

      final futureOut = DateTime.utc(2026, 12, 20, 6, 30).millisecondsSinceEpoch; // 12:00 PM IST
      final futureIn = DateTime.utc(2026, 12, 20, 12, 30).millisecondsSinceEpoch; // 06:00 PM IST
      final req = _mkReq(
        id: 'OP-UP',
        outIso: '2026-12-20',
        outTime: '12:00 PM',
        inTime: '06:00 PM',
        outMs: futureOut,
        inMs: futureIn,
      );
      final reminders = NotificationEngine.buildOutpassReminders(
        requests: [req],
        prefs: const NotificationPrefs(quietHoursEnabled: false),
        nowMs: DateTime.utc(2026, 12, 20, 2, 30).millisecondsSinceEpoch, // 08:00 AM IST
      );
      expect(reminders.length, 2);
      expect(reminders.first.category, NotificationCategory.hostelOutpass);
    });
  });
}
