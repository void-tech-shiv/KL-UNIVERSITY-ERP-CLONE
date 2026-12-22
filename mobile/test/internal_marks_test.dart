import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:klattendly/core/network/api_client.dart';
import 'package:klattendly/core/providers/core_providers.dart';
import 'package:klattendly/core/storage/app_database.dart';
import 'package:klattendly/core/storage/secure_store.dart';
import 'package:klattendly/core/theme/app_theme.dart';
import 'package:klattendly/features/auth/domain/auth_models.dart';
import 'package:klattendly/features/auth/presentation/auth_controller.dart';
import 'package:klattendly/features/internal_marks/presentation/internal_marks_screen.dart';
import 'package:material_ui/material_ui.dart';

class _MockAdapter implements HttpClientAdapter {
  _MockAdapter(this.handler);
  final Future<ResponseBody> Function(RequestOptions options) handler;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) =>
      handler(options);

  @override
  void close({bool force = false}) {}
}

class _FixedAuthController extends StateNotifier<AuthSession> implements AuthController {
  _FixedAuthController()
      : super(AuthSession.authenticated(studentId: '2400030001', csrfToken: 'csrf-im'));

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  testWidgets('InternalMarksScreen loads 7-component details, preserves 0, shows error/retry & recovers on Retry', (tester) async {
    TestWidgetsFlutterBinding.ensureInitialized();
    driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
    final store = SecureStore(backend: InMemorySecureStorageBackend());
    final db = AppDatabase(NativeDatabase.memory());
    addTearDown(() => db.close());

    var comp4Attempts = 0;

    final adapter = _MockAdapter((opts) async {
      if (opts.path == '/api/erp/internal-marks/terms') {
        return ResponseBody.fromString(
          jsonEncode({
            'source': 'erp',
            'upstreamVerified': true,
            'years': [
              {'value': '29', 'label': '2026-2027'}
            ],
            'semesters': [
              {'value': '1', 'label': 'Odd Sem'},
              {'value': '2', 'label': 'Even Sem'}
            ],
          }),
          200,
          headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
        );
      }

      if (opts.path == '/api/erp/internal-marks') {
        return ResponseBody.fromString(
          jsonEncode({
            'source': 'erp',
            'upstreamVerified': true,
            'reportState': 'available',
            'incomplete': false,
            'academicYear': '2026-2027',
            'semester': 'Odd Sem',
            'availableYears': ['2026-2027'],
            'availableSemesters': ['Odd Sem'],
            'availableComponents': [],
            'hasPublicationStatuses': true,
            'courses': [
              {
                'id': 'im-1-25CS2103E',
                'courseCode': '25CS2103E',
                'courseName': 'DATA STRUCTURES AND ALGORITHMS - 3',
                'academicYear': '2026-2027',
                'semester': 'Odd Sem',
                'evaluationComponents': [
                  {
                    'id': 'c1',
                    'componentName': 'In-Term Practical Examination',
                    'obtainedMarks': null,
                    'maximumMarks': null,
                    'publicationStatus': 'unavailable',
                    'hasDetailLink': true,
                    'detailToken': 'tok-1',
                  },
                  {
                    'id': 'c2',
                    'componentName': 'Mid-Term Examination (Descriptive)',
                    'obtainedMarks': null,
                    'maximumMarks': null,
                    'publicationStatus': 'unavailable',
                    'hasDetailLink': true,
                    'detailToken': 'tok-2',
                  },
                  {
                    'id': 'c3',
                    'componentName': 'MOOCs Evaluation (Certificate + Test)',
                    'obtainedMarks': null,
                    'maximumMarks': null,
                    'publicationStatus': 'unavailable',
                    'hasDetailLink': true,
                    'detailToken': 'tok-3',
                  },
                  {
                    'id': 'c4',
                    'componentName': 'Global Challenges - Participation',
                    'obtainedMarks': null,
                    'maximumMarks': null,
                    'publicationStatus': 'unavailable',
                    'hasDetailLink': true,
                    'detailToken': 'tok-4',
                  },
                  {
                    'id': 'c5',
                    'componentName': 'Active Learning Engagement (In-Class)',
                    'obtainedMarks': null,
                    'maximumMarks': null,
                    'publicationStatus': 'unavailable',
                    'hasDetailLink': true,
                    'detailToken': 'tok-5',
                  },
                  {
                    'id': 'c6',
                    'componentName': 'Practical Continuous Evaluation',
                    'obtainedMarks': null,
                    'maximumMarks': null,
                    'publicationStatus': 'unavailable',
                    'hasDetailLink': true,
                    'detailToken': 'tok-6',
                  },
                  {
                    'id': 'c7',
                    'componentName': 'Project Continuous Evaluation',
                    'obtainedMarks': null,
                    'maximumMarks': null,
                    'publicationStatus': 'unavailable',
                    'hasDetailLink': true,
                    'detailToken': 'tok-7',
                  },
                ],
              }
            ],
            'summary': {
              'totalSubjects': 1,
              'totalComponents': 7,
              'publishedAssessments': 0,
              'unpublishedAssessments': 0,
              'scoredComponentsCount': 0,
              'obtainedTotal': null,
              'maximumTotal': null,
              'overallPercentage': null,
              'calculableSubjectsCount': 0,
              'hasMissingMaxMarks': false,
            },
          }),
          200,
          headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
        );
      }

      if (opts.path == '/api/erp/internal-marks/detail') {
        final tok = opts.queryParameters['token']?.toString() ?? '';
        if (tok == 'tok-4') {
          comp4Attempts += 1;
          if (comp4Attempts <= 2) {
            return ResponseBody.fromString(
              jsonEncode({'error': 'Temporary upstream timeout', 'code': 'IM_DETAIL_HTTP_ERROR'}),
              502,
              headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
            );
          }
          return ResponseBody.fromString(
            jsonEncode({
              'source': 'erp',
              'upstreamVerified': true,
              'detailState': 'available',
              'courseCode': '25CS2103E',
              'courseName': 'DATA STRUCTURES AND ALGORITHMS - 3',
              'componentName': 'Global Challenges - Participation',
              'obtainedMarks': 18,
              'maximumMarks': 20,
              'questions': [],
            }),
            200,
            headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
          );
        }

        final responses = <String, Map<String, dynamic>>{
          'tok-1': {
            'source': 'erp',
            'upstreamVerified': true,
            'detailState': 'available',
            'courseCode': '25CS2103E',
            'courseName': 'DATA STRUCTURES AND ALGORITHMS - 3',
            'componentName': 'In-Term Practical Examination',
            'obtainedMarks': 24,
            'maximumMarks': 30,
            'questions': [],
          },
          'tok-2': {
            'source': 'erp',
            'upstreamVerified': true,
            'detailState': 'available',
            'courseCode': '25CS2103E',
            'courseName': 'DATA STRUCTURES AND ALGORITHMS - 3',
            'componentName': 'Mid-Term Examination (Descriptive)',
            'obtainedMarks': 38,
            'maximumMarks': 45,
            'questions': [],
          },
          'tok-3': {
            'source': 'erp',
            'upstreamVerified': true,
            'detailState': 'available',
            'courseCode': '25CS2103E',
            'courseName': 'DATA STRUCTURES AND ALGORITHMS - 3',
            'componentName': 'MOOCs Evaluation (Certificate + Test)',
            'obtainedMarks': 0,
            'maximumMarks': 20,
            'questions': [],
          },
          'tok-5': {
            'source': 'erp',
            'upstreamVerified': true,
            'detailState': 'pending',
            'courseCode': '25CS2103E',
            'courseName': 'DATA STRUCTURES AND ALGORITHMS - 3',
            'componentName': 'Active Learning Engagement (In-Class)',
            'obtainedMarks': null,
            'maximumMarks': 20,
            'questions': [],
          },
          'tok-6': {
            'source': 'erp',
            'upstreamVerified': true,
            'detailState': 'not_published',
            'courseCode': '25CS2103E',
            'courseName': 'DATA STRUCTURES AND ALGORITHMS - 3',
            'componentName': 'Practical Continuous Evaluation',
            'obtainedMarks': null,
            'maximumMarks': null,
            'questions': [],
          },
          'tok-7': {
            'source': 'erp',
            'upstreamVerified': true,
            'detailState': 'available',
            'courseCode': '25CS2103E',
            'courseName': 'DATA STRUCTURES AND ALGORITHMS - 3',
            'componentName': 'Project Continuous Evaluation',
            'obtainedMarks': 19.5,
            'maximumMarks': 20,
            'questions': [],
          },
        };
        final payload = responses[tok];
        if (payload != null) {
          return ResponseBody.fromString(
            jsonEncode(payload),
            200,
            headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
          );
        }
      }

      return ResponseBody.fromString('{}', 404);
    });

    final api = AttendlyApiClient(baseUrl: 'https://klattendly.codedev.co.in', adapter: adapter)
      ..setCsrfToken('csrf-im');

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          apiClientProvider.overrideWithValue(api),
          appDatabaseProvider.overrideWithValue(db),
          secureStoreProvider.overrideWithValue(store),
          authControllerProvider.overrideWith((_) => _FixedAuthController()),
        ],
        child: MaterialApp(
          theme: AppTheme.light(),
          home: const Scaffold(body: InternalMarksScreen()),
        ),
      ),
    );

    await tester.pumpAndSettle();
    expect(find.text('DATA STRUCTURES AND ALGORITHMS - 3'), findsOneWidget);
    expect(find.text('25CS2103E • 7 Components'), findsOneWidget);

    await tester.tap(find.text('DATA STRUCTURES AND ALGORITHMS - 3'));
    await tester.pumpAndSettle();

    expect(find.text('25CS2103E • 4 of 7 scores shown'), findsOneWidget);
    expect(find.text('24 / 30'), findsOneWidget);
    expect(find.text('38 / 45'), findsOneWidget);
    expect(find.text('0 / 20'), findsOneWidget);
    expect(find.text('19.5 / 20'), findsOneWidget);
    expect(find.text('Awaiting Update'), findsOneWidget);
    expect(find.text('Not Published Yet'), findsOneWidget);
    expect(find.text('Check for Marks'), findsOneWidget);
    expect(find.text('Unable to retrieve marks'), findsNothing);

    await tester.tap(find.text('Check for Marks'));
    await tester.pumpAndSettle();
    expect(find.text('18 / 20'), findsOneWidget);
    expect(find.text('25CS2103E • 5 of 7 scores shown'), findsOneWidget);
  });

  testWidgets('Mid-Term Examination (Descriptive) provisional fallback displays number only without / max or badges', (tester) async {
    TestWidgetsFlutterBinding.ensureInitialized();
    driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
    final store = SecureStore(backend: InMemorySecureStorageBackend());
    final db = AppDatabase(NativeDatabase.memory());
    addTearDown(() => db.close());

    final adapter = _MockAdapter((opts) async {
      if (opts.path == '/api/erp/internal-marks/terms') {
        return ResponseBody.fromString(
          jsonEncode({
            'source': 'erp',
            'upstreamVerified': true,
            'years': [
              {'value': '29', 'label': '2026-2027'}
            ],
            'semesters': [
              {'value': '2', 'label': 'Even Sem'}
            ],
          }),
          200,
          headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
        );
      }
      if (opts.path == '/api/erp/internal-marks') {
        return ResponseBody.fromString(
          jsonEncode({
            'source': 'erp',
            'upstreamVerified': true,
            'reportState': 'available',
            'incomplete': false,
            'academicYear': '2026-2027',
            'semester': 'Even Sem',
            'availableYears': ['2026-2027'],
            'availableSemesters': ['Even Sem'],
            'availableComponents': [],
            'hasPublicationStatuses': true,
            'courses': [
              {
                'id': 'im-prov',
                'courseCode': '25CS2201E',
                'courseName': 'Artificial Intelligence',
                'academicYear': '2026-2027',
                'semester': 'Even Sem',
                'evaluationComponents': [
                  {
                    'id': 'mid-desc',
                    'componentName': 'Mid-Term Examination (Descriptive)',
                    'obtainedMarks': null,
                    'maximumMarks': null,
                    'publicationStatus': 'unavailable',
                    'hasDetailLink': true,
                    'detailToken': 'tok-mid-desc',
                  },
                  {
                    'id': 'other-pend',
                    'componentName': 'Mid-Term Examination (Objective)',
                    'obtainedMarks': null,
                    'maximumMarks': null,
                    'publicationStatus': 'unavailable',
                    'hasDetailLink': true,
                    'detailToken': 'tok-mid-obj',
                  },
                ],
              }
            ],
            'summary': {
              'totalSubjects': 1,
              'totalComponents': 2,
              'publishedAssessments': 0,
              'unpublishedAssessments': 0,
              'scoredComponentsCount': 0,
              'obtainedTotal': null,
              'maximumTotal': null,
              'overallPercentage': null,
              'calculableSubjectsCount': 0,
              'hasMissingMaxMarks': false,
            },
          }),
          200,
          headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
        );
      }
      if (opts.path == '/api/erp/internal-marks/detail') {
        final tok = opts.queryParameters['token']?.toString() ?? '';
        if (tok == 'tok-mid-desc') {
          return ResponseBody.fromString(
            jsonEncode({
              'source': 'erp',
              'upstreamVerified': true,
              'detailState': 'available',
              'isProvisional': true,
              'courseCode': '25CS2201E',
              'courseName': 'Artificial Intelligence',
              'componentName': 'Mid-Term Examination (Descriptive)',
              'obtainedMarks': 28,
              'maximumMarks': null,
              'questions': [],
            }),
            200,
            headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
          );
        }
        return ResponseBody.fromString(
          jsonEncode({
            'source': 'erp',
            'upstreamVerified': true,
            'detailState': 'pending',
            'isProvisional': false,
            'courseCode': '25CS2201E',
            'courseName': 'Artificial Intelligence',
            'componentName': 'Mid-Term Examination (Objective)',
            'obtainedMarks': null,
            'maximumMarks': null,
            'questions': [],
          }),
          200,
          headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
        );
      }
      return ResponseBody.fromString('{}', 404);
    });

    final api = AttendlyApiClient(baseUrl: 'https://klattendly.codedev.co.in', adapter: adapter)
      ..setCsrfToken('csrf-im');

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          apiClientProvider.overrideWithValue(api),
          appDatabaseProvider.overrideWithValue(db),
          secureStoreProvider.overrideWithValue(store),
          authControllerProvider.overrideWith((_) => _FixedAuthController()),
        ],
        child: MaterialApp(
          theme: AppTheme.light(),
          home: const Scaffold(body: InternalMarksScreen()),
        ),
      ),
    );

    await tester.pumpAndSettle();
    expect(find.text('25CS2201E • 2 Components'), findsOneWidget);
    await tester.tap(find.text('Artificial Intelligence'));
    await tester.pumpAndSettle();

    expect(find.text('25CS2201E • 1 of 2 scores shown'), findsOneWidget);
    expect(find.text('28'), findsOneWidget);
    expect(find.textContaining('28 /'), findsNothing);
    expect(find.text('Awaiting Update'), findsOneWidget);
  });

  testWidgets('V9.3 removes BETA badge and under-development notice from InternalMarksScreen', (tester) async {
    TestWidgetsFlutterBinding.ensureInitialized();
    driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
    final store = SecureStore(backend: InMemorySecureStorageBackend());
    final db = AppDatabase(NativeDatabase.memory());
    addTearDown(() => db.close());

    final adapter = _MockAdapter((opts) async {
      if (opts.path == '/api/erp/internal-marks/terms') {
        return ResponseBody.fromString(
          jsonEncode({
            'source': 'erp',
            'upstreamVerified': true,
            'years': [
              {'value': '29', 'label': '2026-2027'}
            ],
            'semesters': [
              {'value': '1', 'label': 'Odd Sem'}
            ],
          }),
          200,
          headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
        );
      }
      return ResponseBody.fromString(
        jsonEncode({
          'source': 'erp',
          'upstreamVerified': true,
          'reportState': 'empty',
          'courses': [],
        }),
        200,
        headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
      );
    });

    final api = AttendlyApiClient(baseUrl: 'https://klattendly.codedev.co.in', adapter: adapter)
      ..setCsrfToken('csrf-im');

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          apiClientProvider.overrideWithValue(api),
          appDatabaseProvider.overrideWithValue(db),
          secureStoreProvider.overrideWithValue(store),
          authControllerProvider.overrideWith((_) => _FixedAuthController()),
        ],
        child: MaterialApp(
          theme: AppTheme.light(),
          home: const Scaffold(body: InternalMarksScreen()),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('BETA'), findsNothing);
    expect(find.textContaining('currently under development'), findsNothing);
  });
}
