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
    test('hourly 30-min slots, return > departure, and duration calculate cleanly in IST', () {
      final nowIst1015 =
          DateTime.utc(2026, 12, 19, 4, 45).millisecondsSinceEpoch;
      final dep = OutpassEngine.availableDepartureSlots('2026-12-19', nowMs: nowIst1015);
      expect(dep.first.label, '10:30 AM');

      final ret = OutpassEngine.availableReturnSlots(12 * 60);
      expect(ret.first.label, '12:30 PM');

      final bad = OutpassEngine.validateHourlyDraft(
        appliedDateIso: '2026-12-19',
        outTime: '02:00 PM',
        inTime: '01:00 PM',
        reason: 'no',
        nowMs: nowIst1015,
      );
      expect(bad.valid, false);
      expect(bad.errors['inTime'], isNotNull);
      expect(bad.errors['reason'], isNotNull);

      final good = OutpassEngine.validateHourlyDraft(
        appliedDateIso: '2026-12-19',
        outTime: '12:00 PM',
        inTime: '09:00 PM',
        reason: 'Dental clinic appointment',
        nowMs: nowIst1015,
      );
      expect(good.valid, true);
      expect(good.durationMinutes, 540);
      expect(good.durationLabel, '9 hours');
    });

    test('multi-day validation computes days and hours accurately', () {
      final nowMs = DateTime.utc(2026, 12, 19, 4, 30).millisecondsSinceEpoch;
      final ok = OutpassEngine.validateMultiDayDraft(
        departureDateIso: '2026-12-24',
        departureTime: '09:00 AM',
        returnDateIso: '2026-12-27',
        returnTime: '06:00 PM',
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
