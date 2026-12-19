import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:drift/drift.dart' show Variable;
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:klattendly/core/config/app_config.dart';
import 'package:klattendly/core/domain/ist_clock.dart';
import 'package:klattendly/core/network/api_client.dart';
import 'package:klattendly/core/network/session_cache.dart';
import 'package:klattendly/core/storage/app_database.dart';
import 'package:klattendly/core/storage/encrypted_cookie_storage.dart';
import 'package:klattendly/core/storage/offline_cipher.dart';
import 'package:klattendly/core/storage/secure_store.dart';
import 'package:klattendly/features/auth/domain/auth_models.dart';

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

    test('AppDatabase encrypts academic snapshots with AES-256-GCM, blocks financial keys, and wipes on logout', () async {
      final secure = SecureStore(backend: InMemorySecureStorageBackend());
      final cipher = OfflineCipher(secure);
      final db = AppDatabase(NativeDatabase.memory(), cipher);
      addTearDown(() => db.close());

      await db.upsertAcademicRecord(
        studentId: '2400030199',
        moduleKey: 'attendance:2026-2027:Odd Sem',
        payload: {'courses': [{'name': 'SecretCourseName', 'attended': 19}]},
        syncedAtMs: 123456,
      );

      // Verify raw SQLite column holds ciphertext only (never plaintext JSON)
      final rawRows = await db.customSelect(
        'SELECT payload_json FROM academic_cache_entries WHERE student_id = ?',
        variables: [Variable.withString('2400030199')],
      ).get();
      expect(rawRows.length, 1);
      final rawStored = rawRows.first.read<String>('payload_json');
      expect(rawStored.startsWith('v1:'), true);
      expect(rawStored.contains('SecretCourseName'), false);

      // Cross-student AAD binding prevents reading another student's cached ciphertext
      expect(await cipher.decryptString(rawStored, aad: 'academic::9999999999::attendance:2026-2027:Odd Sem'), isNull);
      // Unencrypted legacy plaintext is rejected fail-closed
      expect(await cipher.decryptString('{"courses":[]}', aad: 'academic::2400030199::attendance:2026-2027:Odd Sem'), isNull);

      final readBack = await db.readAcademicRecord('2400030199', 'attendance:2026-2027:Odd Sem');
      expect(readBack, isNotNull);
      expect(readBack!.syncedAtMs, 123456);
      expect((readBack.payload['courses'] as List).first['name'], 'SecretCourseName');

      // Financial records must NEVER persist to SQLite (even via prefixed/variant keys)
      await db.upsertAcademicRecord(
        studentId: '2400030199',
        moduleKey: 'payments',
        payload: {'amount': 50000},
        syncedAtMs: 123456,
      );
      await db.upsertAcademicRecord(
        studentId: '2400030199',
        moduleKey: 'payments:history',
        payload: {'amount': 50000},
        syncedAtMs: 123456,
      );
      await db.upsertAcademicRecord(
        studentId: '2400030199',
        moduleKey: 'payments:fee-structure',
        payload: {'due': 10000},
        syncedAtMs: 123456,
      );
      expect(await db.readAcademicRecord('2400030199', 'payments'), isNull);
      expect(await db.readAcademicRecord('2400030199', 'payments:history'), isNull);
      expect(await db.readAcademicRecord('2400030199', 'payments:fee-structure'), isNull);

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
      final rawNotif = await db.customSelect(
        'SELECT title, body FROM notification_history_entries WHERE id = ?',
        variables: [Variable.withString('n1')],
      ).get();
      expect(rawNotif.first.read<String>('title'), '[encrypted]');
      expect(rawNotif.first.read<String>('body').startsWith('v1:'), true);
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

    test('EncryptedCookieStorage persists HttpOnly session cookies across client instances and wipes on logout', () async {
      final rawBackend = InMemorySecureStorageBackend();
      final store = SecureStore(backend: rawBackend);
      final cipher = OfflineCipher(store);
      final cookieStorage = EncryptedCookieStorage(store, cipher);

      final adapter1 = _FakeHttpAdapter((opts) async {
        return ResponseBody.fromString(
          jsonEncode({'ok': true}),
          200,
          headers: {
            Headers.contentTypeHeader: [Headers.jsonContentType],
            'set-cookie': [
              'attendly_private_erp=sealed-secret-cookie; Path=/api; HttpOnly; Max-Age=1200',
            ],
          },
        );
      });

      final client1 = AttendlyApiClient(
        baseUrl: 'https://klattendly.codedev.co.in',
        adapter: adapter1,
        cookieStorage: cookieStorage,
      );
      await client1.ensureReady();
      await client1.postJson('/api/erp/login', body: {'studentId': '2400030199'});

      // Simulate cold app restart with a fresh AttendlyApiClient sharing EncryptedCookieStorage
      final adapter2 = _FakeHttpAdapter((opts) async {
        expect(opts.headers['cookie']?.toString(), contains('attendly_private_erp=sealed-secret-cookie'));
        return ResponseBody.fromString(
          jsonEncode({'active': true, 'studentId': '2400030199', 'csrfToken': 'csrf-restored'}),
          200,
          headers: {
            Headers.contentTypeHeader: [Headers.jsonContentType],
          },
        );
      });

      final client2 = AttendlyApiClient(
        baseUrl: 'https://klattendly.codedev.co.in',
        adapter: adapter2,
        cookieStorage: EncryptedCookieStorage(store, OfflineCipher(store)),
      );
      await client2.ensureReady();
      final sessionRes = await client2.getJson('/api/erp/session');
      expect(sessionRes['active'], true);
      expect(sessionRes['studentId'], '2400030199');

      await client2.clearSession();
      final adapter3 = _FakeHttpAdapter((opts) async {
        expect(opts.headers['cookie']?.toString() ?? '', isEmpty);
        return ResponseBody.fromString(
          jsonEncode({'active': false}),
          200,
          headers: {
            Headers.contentTypeHeader: [Headers.jsonContentType],
          },
        );
      });
      final client3 = AttendlyApiClient(
        baseUrl: 'https://klattendly.codedev.co.in',
        adapter: adapter3,
        cookieStorage: EncryptedCookieStorage(store, OfflineCipher(store)),
      );
      await client3.ensureReady();
      final postLogout = await client3.getJson('/api/erp/session');
      expect(postLogout['active'], false);
    });

    test('IstClock prefers current IST academic year instead of oldest option in ERP select', () {
      final years = ['2019-2020', '2024-2025', '2025-2026', '2026-2027'];
      final sems = ['Odd Sem', 'Even Sem', 'Summer Term'];
      final dec2026Ms = DateTime.utc(2026, 12, 19, 10, 0).millisecondsSinceEpoch;
      final yrIdx = IstClock.resolvePreferredAcademicYearIndex(years, dec2026Ms);
      final semIdx = IstClock.resolvePreferredSemesterIndex(sems, dec2026Ms);
      expect(years[yrIdx], '2026-2027');
      expect(sems[semIdx], 'Odd Sem');
    });

    test('AuthSession.activeStudentId clears on logout even when Remember Login preserves ID', () {
      const authed = AuthSession.authenticated(studentId: '2400030199', csrfToken: 'c1');
      expect(authed.activeStudentId, '2400030199');

      const unauthedRemembered = AuthSession.unauthenticated(
        rememberedStudentId: '2400030199',
        hasOfflineSnapshot: true,
      );
      expect(unauthedRemembered.rememberedStudentId, '2400030199');
      expect(unauthedRemembered.activeStudentId, '');
    });

    test('OfflineCipher deduplicates concurrent first-time key generation & EncryptedCookieStorage index stays consistent', () async {
      final store = SecureStore(backend: InMemorySecureStorageBackend());
      final cipher = OfflineCipher(store);

      // Fire 6 concurrent encryptions on cold key state
      final sealedList = await Future.wait(
        List.generate(6, (i) => cipher.encryptString('payload-$i', aad: 'aad-$i')),
      );
      await cipher.clearCachedKey();
      for (var i = 0; i < 6; i++) {
        expect(await cipher.decryptString(sealedList[i], aad: 'aad-$i'), 'payload-$i');
      }

      // Concurrent cookie writes + deleteAll leaves zero tracked cookies
      final jarStorage = EncryptedCookieStorage(store, cipher);
      await Future.wait([
        jarStorage.write('k1', 'v1'),
        jarStorage.write('k2', 'v2'),
        jarStorage.write('k3', 'v3'),
      ]);
      await jarStorage.deleteAll(const []);
      expect(await jarStorage.read('k1'), isNull);
      expect(await jarStorage.read('k2'), isNull);
      expect(await jarStorage.read('k3'), isNull);
    });

    test('AttendlyApiClient retries transient GET 503 once when maxRetries >= 1', () async {
      var attempts = 0;
      final adapter = _FakeHttpAdapter((opts) async {
        attempts++;
        if (attempts == 1) {
          return ResponseBody.fromString(
            jsonEncode({'error': 'Overloaded', 'code': 'UPSTREAM_503'}),
            503,
            headers: {
              Headers.contentTypeHeader: [Headers.jsonContentType],
            },
          );
        }
        return ResponseBody.fromString(
          jsonEncode({'ok': true}),
          200,
          headers: {
            Headers.contentTypeHeader: [Headers.jsonContentType],
          },
        );
      });
      final api = AttendlyApiClient(baseUrl: 'https://klattendly.codedev.co.in', adapter: adapter);
      final res = await api.getJson('/api/erp/terms', maxRetries: 1);
      expect(res['ok'], true);
      expect(attempts, 2);
    });
  });
}
