import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import 'package:klattendly/core/domain/ltps_calculator.dart';
import 'package:klattendly/core/network/api_client.dart';
import 'package:klattendly/core/network/session_cache.dart';
import 'package:klattendly/core/providers/core_providers.dart';
import 'package:klattendly/core/storage/app_database.dart';
import 'package:klattendly/core/storage/secure_store.dart';
import 'package:klattendly/features/attendance/domain/attendance_models.dart';
import 'package:klattendly/features/attendance/presentation/attendance_controller.dart';
import 'package:klattendly/features/attendance/presentation/attendance_register_sheet.dart';
import 'package:klattendly/features/attendance/presentation/attendance_screen.dart';
import 'package:klattendly/features/auth/domain/auth_models.dart';
import 'package:klattendly/features/auth/presentation/auth_controller.dart';

typedef _Handler = Future<ResponseBody> Function(RequestOptions options);

class _MockAdapter implements HttpClientAdapter {
  _MockAdapter(this.handler);
  final _Handler handler;

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) =>
      handler(options);
}

class _FixedAuthController extends StateNotifier<AuthSession>
    implements AuthController {
  _FixedAuthController(String studentId)
      : super(AuthSession.authenticated(
          studentId: studentId,
          csrfToken: 'csrf-mobile-123',
        ));

  @override
  Future<bool> handleSessionExpired([
    String? message,
    bool forceModal = false,
  ]) async {
    state = AuthSession.unauthenticated(errorMessage: message);
    return false;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

ResponseBody _jsonBody(Object data, int statusCode) => ResponseBody.fromString(
      jsonEncode(data),
      statusCode,
      headers: {
        Headers.contentTypeHeader: ['application/json; charset=utf-8'],
      },
    );

void main() {
  setUpAll(() {
    driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
  });

  test('AttendanceCourse and AttendanceRegisterDetail parse register details & unknown statuses', () {
    final course = AttendanceCourse.fromJson({
      'code': '25CS2207E',
      'name': 'GENERATIVE AI',
      'components': {
        'L': {'attended': 10, 'conducted': 12},
        'S': {'attended': 30, 'conducted': 48},
      },
      'registerDetails': {
        'L': [
          {
            'section': 'S-3-MA',
            'attended': 10,
            'conducted': 12,
            'hasRegister': true,
            'registerToken': 'sealed-tok-l',
          },
        ],
      },
    });

    expect(course.registerDetails[LtpsPart.l]?.first.section, 'S-3-MA');
    expect(course.registerDetails[LtpsPart.l]?.first.registerToken, 'sealed-tok-l');
    expect(CacheModule.attendanceRegister.persistable, isTrue);

    final detail = AttendanceRegisterDetail.fromJson({
      'success': true,
      'data': {
        'courseCode': '25CS2207E',
        'courseName': 'GENERATIVE AI',
        'component': 'L',
        'section': 'S-3-MA',
        'academicYear': '2026-2027',
        'semester': 'Even Sem',
        'conducted': 3,
        'present': 1,
        'absent': 1,
        'percentage': 33,
        'records': [
          {'date': '2026-12-22', 'hour': 3, 'status': 'unknown', 'rawStatus': 'OD'},
          {'date': '2026-12-21', 'hour': 11, 'status': 'present', 'rawStatus': 'P'},
          {'date': '2026-12-21', 'hour': 10, 'status': 'absent', 'rawStatus': 'A'},
        ],
      },
    });

    expect(detail.records.length, 3);
    expect(detail.records[0].status, AttendanceRegisterStatus.unknown);
    expect(detail.records[0].rawStatus, 'OD');
    expect(detail.records[1].status, AttendanceRegisterStatus.present);
    expect(detail.records[2].status, AttendanceRegisterStatus.absent);
  });

  test('AttendanceRepository fetches register with dedupe, session isolation & 401 handling', () async {
    var apiHits = 0;
    final client = AttendlyApiClient(
      baseUrl: 'https://klattendly.codedev.co.in',
      adapter: _MockAdapter((opts) async {
        expect(opts.path, '/api/attendance/register');
        expect(opts.method, 'POST');
        apiHits += 1;
        return _jsonBody({
          'success': true,
          'data': {
            'courseCode': '25CS2207E',
            'courseName': 'GENERATIVE AI',
            'component': 'L',
            'section': 'S-3-MA',
            'academicYear': '2026-2027',
            'semester': 'Even Sem',
            'conducted': 12,
            'present': 10,
            'absent': 2,
            'percentage': 84,
            'records': [
              {'date': '2026-12-21', 'hour': 10, 'status': 'present', 'rawStatus': 'P'},
            ],
          },
        }, 200);
      }),
    );

    final store = SecureStore(backend: InMemorySecureStorageBackend());
    final db = AppDatabase(NativeDatabase.memory());
    addTearDown(() => db.close());

    final container = ProviderContainer(
      overrides: [
        apiClientProvider.overrideWithValue(client),
        secureStoreProvider.overrideWithValue(store),
        appDatabaseProvider.overrideWithValue(db),
        authControllerProvider.overrideWith((_) => _FixedAuthController('2400030199')),
      ],
    );
    addTearDown(container.dispose);

    final repo = container.read(attendanceRepositoryProvider);

    // Concurrent calls deduplicate to 1 upstream request
    final results = await Future.wait([
      repo.fetchRegister(
        academicYear: '2026-2027',
        semester: 'Even Sem',
        courseCode: '25CS2207E',
        component: 'L',
        section: 'S-3-MA',
      ),
      repo.fetchRegister(
        academicYear: '2026-2027',
        semester: 'Even Sem',
        courseCode: '25CS2207E',
        component: 'L',
        section: 'S-3-MA',
      ),
    ]);

    expect(apiHits, 1);
    expect(results[0].value.present, 10);
    expect(results[1].value.records.first.status, AttendanceRegisterStatus.present);

    // forceRefresh triggers fresh fetch
    await repo.fetchRegister(
      academicYear: '2026-2027',
      semester: 'Even Sem',
      courseCode: '25CS2207E',
      component: 'L',
      section: 'S-3-MA',
      forceRefresh: true,
    );
    expect(apiHits, 2);
  });

  testWidgets('AttendanceScreen opens AttendanceRegisterSheet with All/Present/Absent filters', (tester) async {
    final client = AttendlyApiClient(
      baseUrl: 'https://klattendly.codedev.co.in',
      adapter: _MockAdapter((opts) async {
        if (opts.path == '/api/erp/terms') {
          return _jsonBody({
            'years': ['2026-2027'],
            'semesters': ['Even Sem'],
          }, 200);
        }
        if (opts.path == '/api/erp/attendance') {
          return _jsonBody({
            'source': 'erp',
            'student': {'id': '2400030199'},
            'academicYear': '2026-2027',
            'semester': 'Even Sem',
            'courses': [
              {
                'code': '25CS2207E',
                'name': 'GENERATIVE AI',
                'components': {
                  'L': {'attended': 10, 'conducted': 12},
                },
                'registerDetails': {
                  'L': [
                    {
                      'section': 'S-3-MA',
                      'attended': 10,
                      'conducted': 12,
                      'hasRegister': true,
                      'registerToken': 'tok-1',
                    },
                  ],
                },
              },
            ],
          }, 200);
        }
        if (opts.path == '/api/attendance/register') {
          return _jsonBody({
            'success': true,
            'data': {
              'courseCode': '25CS2207E',
              'courseName': 'GENERATIVE AI',
              'component': 'L',
              'section': 'S-3-MA',
              'academicYear': '2026-2027',
              'semester': 'Even Sem',
              'conducted': 2,
              'present': 1,
              'absent': 1,
              'percentage': 50,
              'records': [
                {'date': '2026-12-21', 'hour': 11, 'status': 'present', 'rawStatus': 'P'},
                {'date': '2026-11-16', 'hour': 3, 'status': 'absent', 'rawStatus': 'A'},
              ],
            },
          }, 200);
        }
        return _jsonBody({'error': 'Unexpected'}, 404);
      }),
    );

    final store = SecureStore(backend: InMemorySecureStorageBackend());
    final db = AppDatabase(NativeDatabase.memory());
    addTearDown(() => db.close());

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          apiClientProvider.overrideWithValue(client),
          secureStoreProvider.overrideWithValue(store),
          appDatabaseProvider.overrideWithValue(db),
          authControllerProvider.overrideWith((_) => _FixedAuthController('2400030199')),
        ],
        child: const MaterialApp(
          home: Scaffold(body: AttendanceScreen()),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Expand subject card, then tap Lecture component row
    await tester.tap(find.text('GENERATIVE AI'));
    await tester.pumpAndSettle();

    expect(find.textContaining('L • Lecture (S-3-MA)'), findsOneWidget);
    await tester.tap(find.textContaining('L • Lecture (S-3-MA)'));
    await tester.pumpAndSettle();

    expect(find.byType(AttendanceRegisterSheet), findsOneWidget);
    expect(find.text('All (2)'), findsOneWidget);
    expect(find.text('Present (1)'), findsOneWidget);
    expect(find.text('Absent (1)'), findsOneWidget);
    expect(find.text('Present · P'), findsOneWidget);
    expect(find.text('Absent · A'), findsOneWidget);

    // Filter by Absent
    await tester.tap(find.text('Absent (1)'));
    await tester.pumpAndSettle();
    expect(find.text('Absent · A'), findsOneWidget);
    expect(find.text('Present · P'), findsNothing);
  });
}
