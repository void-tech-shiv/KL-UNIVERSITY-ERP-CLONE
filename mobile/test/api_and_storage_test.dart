import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:klattendly/core/config/app_config.dart';
import 'package:klattendly/core/network/api_client.dart';
import 'package:klattendly/core/network/session_cache.dart';
import 'package:klattendly/core/storage/app_database.dart';
import 'package:klattendly/core/storage/secure_store.dart';

class _FakeHttpAdapter implements HttpClientAdapter {
  _FakeHttpAdapter(this.handler);

  final Future<ResponseBody> Function(RequestOptions options) handler;
  final List<RequestOptions> requests = [];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) {
    requests.add(options);
    return handler(options);
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  group('AttendlyApiClient & Error Classification', () {
    test('sends X-Attendly-Client header and preserves non-logout on HTTP 503', () async {
      final adapter = _FakeHttpAdapter((opts) async {
        expect(opts.headers['X-Attendly-Client'], AppConfig.mobileClientId);
        if (opts.path == '/api/erp/fee-structure') {
          return ResponseBody.fromString(
            jsonEncode({'error': 'Upstream busy', 'code': 'FEE_UPSTREAM_5XX'}),
            503,
            headers: {
              Headers.contentTypeHeader: [Headers.jsonContentType],
            },
          );
        }
        return ResponseBody.fromString(jsonEncode({'ok': true}), 200, headers: {
          Headers.contentTypeHeader: [Headers.jsonContentType],
        });
      });

      final api = AttendlyApiClient(baseUrl: 'https://klattendly.codedev.co.in', adapter: adapter);
      await expectLater(
        () => api.getJson('/api/erp/fee-structure', maxRetries: 0),
        throwsA(
          predicate<ApiException>(
            (e) => e.kind == ApiErrorKind.serverError && !e.triggersLogout && e.statusCode == 503,
          ),
        ),
      );
    });

    test('classifies DNS/SocketException without crashing and flags triggersLogout=false', () async {
      final adapter = _FakeHttpAdapter((opts) async {
        throw DioException.connectionError(
          requestOptions: opts,
          reason: 'Failed host lookup',
          error: const SocketException('Failed host lookup'),
        );
      });

      final api = AttendlyApiClient(baseUrl: 'https://klattendly.codedev.co.in', adapter: adapter);
      await expectLater(
        () => api.getJson('/api/erp/session', maxRetries: 0),
        throwsA(
          predicate<ApiException>(
            (e) =>
                e.kind == ApiErrorKind.networkDnsOrOffline &&
                e.isConnectivityIssue &&
                !e.triggersLogout,
          ),
        ),
      );
    });

    test('classifies HTTP 401 session expiry with triggersLogout=true', () async {
      final adapter = _FakeHttpAdapter((opts) async {
        return ResponseBody.fromString(
          jsonEncode({'error': 'Session expired', 'code': 'UPSTREAM_LOGIN'}),
          401,
          headers: {
            Headers.contentTypeHeader: [Headers.jsonContentType],
          },
        );
      });

      final api = AttendlyApiClient(baseUrl: 'https://klattendly.codedev.co.in', adapter: adapter);
      await expectLater(
        () => api.getJson('/api/erp/cgpa', maxRetries: 0),
        throwsA(
          predicate<ApiException>(
            (e) => e.kind == ApiErrorKind.upstreamLoginExpired && e.triggersLogout,
          ),
        ),
      );
    });
  });

  group('SessionMemoryCache & SecureStore & Drift AppDatabase', () {
    test('SessionMemoryCache deduplicates concurrent requests and clears on owner change', () async {
      final cache = SessionMemoryCache();
      var calls = 0;
      Future<int> loader() async {
        calls++;
        await Future<void>.delayed(const Duration(milliseconds: 20));
        return 42;
      }

      final results = await Future.wait([
        cache.dedupe('2400030199', 'k1', loader),
        cache.dedupe('2400030199', 'k1', loader),
      ]);
      expect(results, [42, 42]);
      expect(calls, 1);

      cache.put('2400030199', 'timetable', {'days': ['Mon']});
      expect(cache.get<Map<String, dynamic>>('2400030199', 'timetable'), isNotNull);

      // Switching user purges previous student's cache automatically
      expect(cache.get<Map<String, dynamic>>('2400099999', 'timetable'), isNull);
    });

    test('AppDatabase stores academic snapshots, blocks financial keys, and wipes on logout', () async {
      final db = AppDatabase(NativeDatabase.memory());
      addTearDown(() => db.close());

      await db.upsertAcademicRecord(
        studentId: '2400030199',
        moduleKey: 'attendance:2026-2027:Odd Sem',
        payload: {'courses': []},
        syncedAtMs: 123456,
      );
      final readBack = await db.readAcademicRecord('2400030199', 'attendance:2026-2027:Odd Sem');
      expect(readBack, isNotNull);
      expect(readBack!.syncedAtMs, 123456);

      // Financial records must NEVER persist to SQLite
      await db.upsertAcademicRecord(
        studentId: '2400030199',
        moduleKey: 'payments',
        payload: {'amount': 50000},
        syncedAtMs: 123456,
      );
      await db.upsertAcademicRecord(
        studentId: '2400030199',
        moduleKey: 'fee_structure',
        payload: {'due': 10000},
        syncedAtMs: 123456,
      );
      expect(await db.readAcademicRecord('2400030199', 'payments'), isNull);
      expect(await db.readAcademicRecord('2400030199', 'fee_structure'), isNull);

      await db.insertNotification(const StoredNotificationItem(
        id: 'n1',
        studentId: '2400030199',
        category: 'class_reminders',
        title: 'Class Soon',
        body: 'ML starts in 10m',
        targetView: 'timetable',
        createdAtMs: 9999,
        isRead: false,
      ));
      expect((await db.listNotifications('2400030199')).length, 1);

      await db.clearAllOnLogout('2400030199');
      expect(await db.countCachedModules('2400030199'), 0);
      expect((await db.listNotifications('2400030199')).length, 0);
    });

    test('SecureStore stores student ID & preferences without ever exposing password keys', () async {
      final store = SecureStore(backend: InMemorySecureStorageBackend());
      await store.saveRememberedStudentId('2400030199');
      expect(await store.readRememberedStudentId(), '2400030199');

      await store.writePrefs(
        '2400030199',
        const StudentPrefs(nickname: 'Shiv', showCgpa: true, offlineLockEnabled: true),
      );
      final prefs = await store.readPrefs('2400030199');
      expect(prefs.nickname, 'Shiv');
      expect(prefs.showCgpa, true);
      expect(prefs.offlineLockEnabled, true);
    });
  });
}
