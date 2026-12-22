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
import 'package:klattendly/features/handouts/presentation/handouts_screen.dart';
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
      : super(AuthSession.authenticated(studentId: '2400030001', csrfToken: 'csrf-ho'));

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  testWidgets('HandoutsScreen loads course list and opens 6-tab HandoutDetailScreen', (tester) async {
    TestWidgetsFlutterBinding.ensureInitialized();
    driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
    final store = SecureStore(backend: InMemorySecureStorageBackend());
    final db = AppDatabase(NativeDatabase.memory());
    addTearDown(() => db.close());

    final adapter = _MockAdapter((opts) async {
      if (opts.path == '/api/erp/handouts') {
        return ResponseBody.fromString(
          jsonEncode({
            'source': 'erp',
            'upstreamVerified': true,
            'academicYear': '2026-2027',
            'semester': 'Even Sem',
            'years': [
              {'value': '29', 'label': '2026-2027'}
            ],
            'semesters': [
              {'value': '2', 'label': 'Even Sem'}
            ],
            'courses': [
              {
                'id': 'ho-1',
                'courseCode': '25CS2207E',
                'courseName': 'Generative AI',
                'academicYear': '2026-2027',
                'semester': 'Even Sem',
                'offeredBy': 'CSE',
                'hasDetailLink': true,
                'detailToken': 'tok-ho-1',
              }
            ],
          }),
          200,
          headers: {
            Headers.contentTypeHeader: [Headers.jsonContentType],
          },
        );
      }
      if (opts.path == '/api/erp/handouts/detail') {
        return ResponseBody.fromString(
          jsonEncode({
            'source': 'erp',
            'upstreamVerified': true,
            'courseCode': '25CS2207E',
            'courseName': 'Generative AI',
            'ltps': '2-0-2-4',
            'credits': '4',
            'department': 'CSE',
            'overviewRows': [
              {'label': 'Course Code', 'value': '25CS2207E'},
              {'label': 'L-T-P-S Structure', 'value': '2-0-2-4'},
            ],
            'syllabusRaw': 'CO-1:- Transformers.',
            'syllabusBlocks': [
              {
                'title': 'CO-1',
                'items': [],
                'text': '',
                'units': [
                  {
                    'title': 'Foundations',
                    'items': ['Transformers', 'Attention'],
                    'text': '',
                  }
                ],
              }
            ],
            'referenceRows': [],
            'outcomes': [
              {'co': 'CO1', 'outcome': 'Understand Attention', 'po': 'PO1', 'btl': '2'}
            ],
            'programOutcomes': [],
            'deliveryPlans': [
              {
                'kind': 'Lecture',
                'available': true,
                'columns': ['Sess.No.', 'CO', 'COI', 'Topic', 'Book', 'Teaching'],
                'rows': [
                  ['1', 'CO1', 'COI-1', 'Self-Attention', 'TB1', 'Chalk']
                ],
                'sessionDetails': [],
              }
            ],
            'evaluation': [
              {
                'type': 'Summative',
                'component': 'End Exam',
                'weightage': '40',
                'maxMarks': '100',
                'date': '10-05-2027',
                'duration': '180',
                'coMapping': 'CO1',
              }
            ],
            'policies': [],
            'faculty': [
              {
                'name': 'Dr. Alice',
                'component': 'L',
                'sections': 'S-1',
                'consultationDays': 'Mon',
                'consultationTimings': '3-4 PM',
                'roomNo': 'C305',
              }
            ],
          }),
          200,
          headers: {
            Headers.contentTypeHeader: [Headers.jsonContentType],
          },
        );
      }
      return ResponseBody.fromString('{}', 404);
    });

    final api = AttendlyApiClient(baseUrl: 'https://klattendly.codedev.co.in', adapter: adapter)
      ..setCsrfToken('csrf-ho');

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
          home: const Scaffold(body: HandoutsScreen()),
        ),
      ),
    );

    await tester.pumpAndSettle();
    expect(find.text('Generative AI'), findsOneWidget);

    await tester.tap(find.text('Generative AI'));
    await tester.pumpAndSettle();

    expect(find.text('Overview'), findsOneWidget);
    expect(find.text('Syllabus'), findsOneWidget);
    expect(find.text('Outcomes'), findsOneWidget);
    expect(find.text('Delivery Plan'), findsOneWidget);
    expect(find.text('Evaluation'), findsOneWidget);
    expect(find.text('Faculty'), findsOneWidget);
    expect(find.text('2-0-2-4'), findsWidgets);
  });
}
