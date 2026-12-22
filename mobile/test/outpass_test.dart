import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:klattendly/core/config/feature_flags.dart';
import 'package:klattendly/core/domain/ist_clock.dart';
import 'package:klattendly/core/network/api_client.dart';
import 'package:klattendly/core/providers/core_providers.dart';
import 'package:klattendly/core/router/nav_history.dart';
import 'package:klattendly/core/storage/app_database.dart';
import 'package:klattendly/core/storage/secure_store.dart';
import 'package:klattendly/features/auth/domain/auth_models.dart';
import 'package:klattendly/features/auth/presentation/auth_controller.dart';
import 'package:klattendly/features/notifications/domain/notification_engine.dart';
import 'package:klattendly/features/notifications/domain/notification_models.dart';
import 'package:klattendly/features/outpass/data/outpass_repository.dart';
import 'package:klattendly/features/outpass/domain/outpass_engine.dart';
import 'package:klattendly/features/outpass/domain/outpass_models.dart';
import 'package:klattendly/features/outpass/presentation/outpass_controller.dart';
import 'package:klattendly/features/timetable/presentation/timetable_controller.dart';

class _MockOutpassHttpAdapter implements HttpClientAdapter {
  _MockOutpassHttpAdapter(this.handler);
  final Future<ResponseBody> Function(RequestOptions options) handler;
  int postCount = 0;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) {
    if (options.method.toUpperCase() == 'POST') {
      postCount++;
    }
    return handler(options);
  }

  @override
  void close({bool force = false}) {}
}

class _FixedAuthController extends StateNotifier<AuthSession>
    implements AuthController {
  _FixedAuthController(String studentId)
      : super(AuthSession.authenticated(
          studentId: studentId,
          csrfToken: 'csrf-mobile-123',
        ));

  int sessionExpiredCalls = 0;

  @override
  Future<bool> handleSessionExpired([
    String? message,
    bool forceModal = false,
  ]) async {
    sessionExpiredCalls++;
    state = AuthSession.unauthenticated(errorMessage: message);
    return false;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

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

    test('runtime outpass tab appends without shifting existing routes', () {
      final history = NavHistoryStack(tabs: kAllWorkspaceTabs);
      history.push(const NavHistoryEntry(tabId: 'outpass', subTab: 2));
      expect(history.current.tabId, 'outpass');
      expect(history.current.subTab, 2);
      expect(history.pop().current.tabId, 'overview');
      for (final t in kWorkspaceTabs) {
        expect(NavHistoryStack.indexOfTab(t.id, tabs: kAllWorkspaceTabs),
            NavHistoryStack.indexOfTab(t.id));
      }
    });

    test('home requests omit meals and server-managed fields', () {
      const request = OutpassSubmissionRequest(
        appliedDateIso: '2027-05-10',
        returnDateIso: '2027-05-11',
        outTime: '23:30',
        inTime: '00:00',
        reason: 'Family visit',
        meals: OutpassMealPreferences(),
        submissionKey: 'demo_key_1',
      );
      expect(request.toJson()['category'], 'multiday');
      expect(request.toJson()['returnDateIso'], '2027-05-11');
      expect(request.toJson().containsKey('meals'), isFalse);
      expect(request.toJson().containsKey('approvalStatus'), isFalse);
      final caps = OutpassCapabilities.fromJson({
        'directMultiDaySubmissionVerified': true,
        'returnTimes': ['12:30', '16:30'],
      });
      expect(caps.directSubmissionVerified, isFalse);
      expect(caps.directMultiDaySubmissionVerified, isTrue);
      expect(caps.returnTimes, ['12:30', '16:30']);
    });

    test('kWorkspaceTabs & NotificationEngine respect HOSTEL_OUTPASS_ENABLED cleanly', () {
      expect(FeatureFlags.HOSTEL_OUTPASS_ENABLED, false);
      expect(
        kWorkspaceTabs.any((t) => t.id == 'outpass'),
        FeatureFlags.HOSTEL_OUTPASS_ENABLED,
      );

      final stack = NavHistoryStack();
      stack.push(const NavHistoryEntry(tabId: 'outpass', subTab: 3));
      expect(
        stack.current.tabId,
        FeatureFlags.HOSTEL_OUTPASS_ENABLED ? 'outpass' : 'overview',
      );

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

  group('Native Outpass Submission Workflow (Mocked)', () {
    ResponseBody jsonResp(Object data, [int status = 200]) =>
        ResponseBody.fromString(
          jsonEncode(data),
          status,
          headers: {
            Headers.contentTypeHeader: [Headers.jsonContentType],
          },
        );

    ProviderContainer makeContainer(
      _MockOutpassHttpAdapter adapter,
      _FixedAuthController auth, {
      bool? outpassEnabled,
    }) {
      TestWidgetsFlutterBinding.ensureInitialized();
      driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
      final store = SecureStore(backend: InMemorySecureStorageBackend());
      final db = AppDatabase(NativeDatabase.memory());
      addTearDown(() => db.close());
      final api = AttendlyApiClient(
        baseUrl: 'https://klattendly.codedev.co.in',
        adapter: adapter,
      )..setCsrfToken('csrf-mobile-123');
      return ProviderContainer(
        overrides: [
          apiClientProvider.overrideWithValue(api),
          appDatabaseProvider.overrideWithValue(db),
          secureStoreProvider.overrideWithValue(store),
          authControllerProvider.overrideWith((ref) => auth),
          outpassRepositoryProvider.overrideWith(
            (ref) => OutpassRepository(
              api,
              ref.watch(cachedLoaderProvider),
              outpassEnabled: outpassEnabled,
            ),
          ),
          outpassControllerProvider.overrideWith(
            (ref) => OutpassController(ref, outpassEnabled: outpassEnabled),
          ),
        ],
      );
    }

    test('disabled feature flag blocks all Outpass repository & controller requests without HTTP calls', () async {
      var requestsAttempted = 0;
      final adapter = _MockOutpassHttpAdapter((_) async {
        requestsAttempted++;
        return jsonResp({'unexpected': true}, 500);
      });
      final auth = _FixedAuthController('2400030199');
      final container = makeContainer(adapter, auth);
      addTearDown(container.dispose);

      final ctrl = container.read(outpassControllerProvider.notifier);
      await ctrl.ensureLoaded(forceRefresh: true);
      await ctrl.refreshAll(forceRefresh: true);
      final submitted = await ctrl.submitHourlyRequest(submissionKey: 'op_disabled_1');

      expect(submitted, false);
      expect(requestsAttempted, 0);
      expect(
        container.read(outpassControllerProvider).submitError,
        contains('disabled'),
      );

      final repo = container.read(outpassRepositoryProvider);
      await expectLater(
        () => repo.fetchHistoryPage(page: 1),
        throwsA(isA<ApiException>().having((e) => e.code, 'code', 'HOSTEL_OUTPASS_DISABLED')),
      );
      expect(requestsAttempted, 0);
    });

    test('supports full submission lifecycle: confirmation, pending status, duplicate block, 401/403/409, and zero POST retries', () async {
      final todayIso = IstClock.parts().dateIso;
      final futureIso = IstClock.addDaysIso(todayIso, 2);
      var hasSubmittedRecord = false;
      var submitMode = 'success';

      final adapter = _MockOutpassHttpAdapter((opts) async {
        if (opts.path == '/api/erp/outpass/eligibility') {
          return jsonResp({
            'source': 'erp',
            'upstreamVerified': true,
            'checkedAtMs': DateTime.now().millisecondsSinceEpoch,
            'targetDateIso': opts.queryParameters['date'],
            'upstreamFormAvailable': true,
            'ineligibleHostel': false,
            'upstreamMessage': null,
            'recentRecords': const [],
            'paginationTotalItems': hasSubmittedRecord ? 1 : 0,
            'capabilities': {
              'directSubmissionVerified': true,
            },
          });
        }
        if (opts.path == '/api/erp/outpass') {
          return jsonResp({
            'confirmedNoRecords': !hasSubmittedRecord,
            'currentPage': 1,
            'totalPages': hasSubmittedRecord ? 1 : 0,
            'totalItems': hasSubmittedRecord ? 1 : 0,
            'perPage': 20,
            'hasNextPage': false,
            'nextPage': null,
            'maxPages': 10,
            'exceededMaxPages': false,
            'capabilities': {
              'directSubmissionVerified': true,
            },
            'records': hasSubmittedRecord
                ? [
                    {
                      'requestId': 'OP-9001',
                      'outingDate': futureIso,
                      'outingDateIso': futureIso,
                      'outTime': '14:00',
                      'inTime': '18:00',
                      'reason': 'Dental clinic appointment',
                      'approvalStatus': 'pending',
                      'approvalLabel': 'Pending',
                      'outingCategory': 'hourly',
                    }
                  ]
                : const [],
          });
        }
        if (opts.path == '/api/erp/outpass/submit') {
          expect(opts.headers['X-Attendly-CSRF'], 'csrf-mobile-123');
          if (submitMode == 'success') {
            hasSubmittedRecord = true;
            return jsonResp({
              'submitted': true,
              'source': 'erp',
              'upstreamVerified': true,
              'requestId': 'OP-9001',
              'approvalStatus': 'pending',
              'approvalLabel': 'Pending',
              'message': OutpassEngine.submissionSuccessMessage,
              'appliedDateIso': futureIso,
              'outTime': '14:00',
              'inTime': '18:00',
            });
          }
          if (submitMode == 'daily_limit') {
            return jsonResp(
              {'error': kDailyOutpassLimitMessage, 'code': 'OUTPASS_DAILY_LIMIT'},
              409,
            );
          }
          if (submitMode == 'unauthorized') {
            return jsonResp(
              {'error': 'Only hostel residents may submit outpass.', 'code': 'OUTPASS_INELIGIBLE'},
              403,
            );
          }
          if (submitMode == 'expired') {
            return jsonResp(
              {'error': 'Session expired.', 'code': 'UPSTREAM_LOGIN'},
              401,
            );
          }
          if (submitMode == 'timeout') {
            throw DioException.connectionTimeout(
              timeout: const Duration(seconds: 10),
              requestOptions: opts,
            );
          }
        }
        return jsonResp({'error': 'Not found'}, 404);
      });

      final auth = _FixedAuthController('2400030199');
      final container = makeContainer(adapter, auth, outpassEnabled: true);
      addTearDown(container.dispose);

      final ctrl = container.read(outpassControllerProvider.notifier);
      ctrl.setHourlyDate(futureIso);
      await ctrl.refreshAll(forceRefresh: true, targetDateIso: futureIso);
      expect(container.read(outpassControllerProvider).directSubmissionVerified, true);

      // Invalid form fails before calling POST
      ctrl.setHourlyOutTime('23:30');
      ctrl.setHourlyReason('Hi');
      final invalidOk = await ctrl.submitHourlyRequest(submissionKey: 'op_invalid_1');
      expect(invalidOk, false);
      expect(adapter.postCount, 0);

      // Valid hourly form submission -> Pending (never auto-approved)
      ctrl.setHourlyOutTime('14:00');
      ctrl.setHourlyInTime('18:00');
      ctrl.setHourlyReason('Dental clinic appointment');
      final key = OutpassEngine.createSubmissionKey();
      final ok = await ctrl.submitHourlyRequest(submissionKey: key);
      expect(ok, true);
      expect(adapter.postCount, 1);

      final after = container.read(outpassControllerProvider);
      expect(after.submissionSuccess?.submitted, true);
      expect(after.submissionSuccess?.approvalStatus, OutpassApprovalStatus.pending);
      expect(after.submissionSuccess?.message, OutpassEngine.submissionSuccessMessage);
      expect(after.hourlyOutTime, isEmpty);
      expect(after.records.length, 1);
      expect(after.records.first.approvalStatus, OutpassApprovalStatus.pending);

      // Duplicate submission with the same submissionKey is blocked client-side (zero extra POST)
      ctrl.setHourlyOutTime('14:00');
      ctrl.setHourlyInTime('18:00');
      ctrl.setHourlyReason('Dental clinic appointment');
      final dupOk = await ctrl.submitHourlyRequest(submissionKey: key);
      expect(dupOk, false);
      expect(adapter.postCount, 1);

      // Daily limit blocks further same-day submit before POST
      final dailyBlocked = await ctrl.submitHourlyRequest(submissionKey: 'op_same_day_2');
      expect(dailyBlocked, false);
      expect(adapter.postCount, 1);

      // Network timeout on POST sends only ONCE (never auto-retries) and flags uncertain
      hasSubmittedRecord = false;
      final otherDay = IstClock.addDaysIso(todayIso, 3);
      ctrl.setHourlyDate(otherDay);
      await ctrl.refreshAll(forceRefresh: true, targetDateIso: otherDay);
      ctrl.setHourlyOutTime('10:00');
      ctrl.setHourlyInTime('12:00');
      ctrl.setHourlyReason('Bank branch visit');
      submitMode = 'timeout';
      final timeoutOk = await ctrl.submitHourlyRequest(submissionKey: 'op_timeout_3');
      expect(timeoutOk, false);
      expect(adapter.postCount, 2);
      expect(container.read(outpassControllerProvider).submitUncertain, true);
      expect(auth.sessionExpiredCalls, 0);

      // Unauthorized / 403 student
      submitMode = 'unauthorized';
      final unauthOk = await ctrl.submitHourlyRequest(submissionKey: 'op_unauth_4');
      expect(unauthOk, false);
      expect(container.read(outpassControllerProvider).submitError, contains('hostel'));

      // Session expiration (401) notifies auth controller
      submitMode = 'expired';
      final expOk = await ctrl.submitHourlyRequest(submissionKey: 'op_exp_5');
      expect(expOk, false);
      expect(auth.sessionExpiredCalls, 1);

      // Warden rejection diff alert preserves lock-screen privacy
      final alerts = NotificationEngine.evaluateOutpassAlerts(
        requests: [_mkReq(id: 'OP-9001', outIso: futureIso, approval: OutpassApprovalStatus.rejected)],
        previousById: const {'OP-9001': (approval: 'pending', cancel: '')},
      );
      expect(alerts.length, 1);
      expect(alerts.first.title, 'Outpass Rejected');
      expect(alerts.first.publicBody.contains('Family'), false);
    });

    test('OutpassEngine recentRequests & findNextUpcomingApproved behave deterministically', () {
      final nowMs = DateTime.utc(2026, 12, 20, 6, 0).millisecondsSinceEpoch;
      final list = List.generate(
        7,
        (i) => _mkReq(
          id: 'OP-$i',
          outIso: '2026-12-20',
          outMs: nowMs + (i + 1) * 3600000,
          inMs: nowMs + (i + 2) * 3600000,
          approval: i == 1 ? OutpassApprovalStatus.approved : OutpassApprovalStatus.pending,
        ),
      );
      final recent = OutpassEngine.recentRequests(list, limit: 5);
      expect(recent.length, 5);
      expect(recent.first.requestId, 'OP-6');
      expect(recent.last.requestId, 'OP-2');

      final nextApproved = OutpassEngine.findNextUpcomingApproved(list, nowMs: nowMs);
      expect(nextApproved?.requestId, 'OP-1');
      expect(
        OutpassEngine.submissionSuccessMessage,
        'Outpass request submitted successfully. Your request has been sent for warden approval.',
      );
    });
  });
}
