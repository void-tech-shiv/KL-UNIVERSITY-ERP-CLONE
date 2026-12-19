import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:klattendly/app.dart';
import 'package:klattendly/core/config/feature_flags.dart';
import 'package:klattendly/core/network/api_client.dart';
import 'package:klattendly/core/providers/core_providers.dart';
import 'package:klattendly/core/storage/app_database.dart';
import 'package:klattendly/core/storage/encrypted_cookie_storage.dart';
import 'package:klattendly/core/storage/offline_cipher.dart';
import 'package:klattendly/core/storage/secure_store.dart';
import 'package:klattendly/features/academic_session/presentation/academic_session_sheet.dart';
import 'package:klattendly/features/exam_seating/presentation/exam_seating_screen.dart';
import 'package:klattendly/features/fee_payments/presentation/fee_payments_screen.dart';
import 'package:klattendly/features/outpass/presentation/outpass_screen.dart';
import 'package:klattendly/features/profile/presentation/profile_controller.dart';
import 'package:klattendly/features/profile/presentation/profile_screen.dart';
import 'package:klattendly/core/theme/app_theme.dart';
import 'package:klattendly/features/settings/domain/update_models.dart';
import 'package:klattendly/features/settings/presentation/settings_controller.dart';
import 'package:klattendly/features/settings/presentation/settings_screen.dart';
import 'package:klattendly/features/settings/presentation/update_sheet.dart';
import 'package:material_ui/material_ui.dart';

// Valid 1x1 PNG bytes
final _tinyPng = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
);

class _MockBackendAdapter implements HttpClientAdapter {
  bool loggedIn = false;
  bool failFeeStructure = false;
  bool failTimetable = false;
  bool failSessionWith503 = false;
  int challengeCalls = 0;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    ResponseBody jsonResp(Object data, [int status = 200]) => ResponseBody.fromString(
          jsonEncode(data),
          status,
          headers: {
            Headers.contentTypeHeader: [Headers.jsonContentType],
          },
        );

    switch (options.path) {
      case '/api/erp/session':
        if (failSessionWith503) {
          return jsonResp({'error': 'Upstream overload', 'code': 'UPSTREAM_503'}, 503);
        }
        return jsonResp(
          loggedIn
              ? {'active': true, 'studentId': '2400030199', 'csrfToken': 'csrf-123'}
              : {'active': false},
        );
      case '/api/erp/challenge':
        challengeCalls++;
        return jsonResp({
          'csrfToken': 'chal-csrf',
          'image': 'data:image/png;base64,${base64Encode(_tinyPng)}',
        });
      case '/api/erp/login':
        loggedIn = true;
        return ResponseBody.fromString(
          jsonEncode({
            'ok': true,
            'verified': true,
            'stage': 'login-only',
            'studentId': '2400030199',
            'csrfToken': 'csrf-123',
          }),
          200,
          headers: {
            Headers.contentTypeHeader: [Headers.jsonContentType],
            'set-cookie': ['attendly_private_erp=mock-session; Path=/api; HttpOnly; Max-Age=1200'],
          },
        );
      case '/api/profile':
        return jsonResp({
          'source': 'erp',
          'upstreamVerified': true,
          'profile': {
            'photoUrl': null,
            'fullName': 'Test Student',
            'universityId': '2400030199',
            'email': '2400030199@kluniversity.in',
            'dateOfBirth': '01-01-2006',
            'admissionDate': '01-08-2024',
          },
        });
      case '/api/profile/courses':
        return jsonResp({
          'source': 'erp',
          'upstreamVerified': true,
          'currentAcademicYear': '2026-2027',
          'currentSemester': 'Odd Sem',
          'availableYears': ['2026-2027', '2025-2026'],
          'availableSemesters': ['Odd Sem', 'Even Sem'],
          'stats': {
            'totalUniqueCourses': 2,
            'totalLtpsRecords': 2,
            'currentSemesterCourses': 1,
            'academicYearsAvailable': 2,
          },
          'pagination': {'pagesFetched': 2, 'totalSourcePages': 2},
          'groups': [
            {
              'groupKey': '2026-2027|Even Sem|25AI2101',
              'year': '2',
              'academicYear': '2026-2027',
              'semester': 'Even Sem',
              'courseCode': '25AI2101',
              'courseName': 'Machine Learning',
              'components': [
                {'id': 'c1', 'ltps': 'L', 'section': 'S1', 'facultyName': 'Dr. Rao', 'year': '2'},
              ],
            },
            {
              'groupKey': '2025-2026|Even Sem|24CS1202',
              'year': '1',
              'academicYear': '2025-2026',
              'semester': 'Even Sem',
              'courseCode': '24CS1202',
              'courseName': 'Data Structures Historical',
              'components': [
                {'id': 'c2', 'ltps': 'P', 'section': 'S2', 'facultyName': 'Prof. Nair', 'year': '1'},
              ],
            },
          ],
        });
      case '/api/erp/terms':
        return jsonResp({
          'years': ['2026-2027'],
          'semesters': ['Odd Sem'],
        });
      case '/api/erp/attendance':
        return jsonResp({
          'source': 'erp',
          'academicYear': '2026-2027',
          'semester': 'Odd Sem',
          'courses': [
            {
              'code': '25AI2101',
              'name': 'Machine Learning',
              'components': {
                'L': {'attended': 18, 'conducted': 20},
              },
            },
          ],
        });
      case '/api/erp/timetable/terms':
        return jsonResp({
          'years': [
            {'value': '1', 'label': '2019-2020'},
            {'value': '9', 'label': '2026-2027'},
          ],
          'semesters': [
            {'value': '1', 'label': 'Odd Sem'},
            {'value': '2', 'label': 'Even Sem'},
          ],
        });
      case '/api/erp/timetable':
        if (failTimetable || options.queryParameters['year'] != '9') {
          return jsonResp(
            {'error': 'ERP returned no timetable entries for this session [TT_EMPTY_RESULT]'},
            502,
          );
        }
        return jsonResp({
          'academicYear': '2026-2027',
          'semester': 'Odd Sem',
          'days': ['Mon'],
          'periods': [1],
          'periodsInferred': false,
          'classes': [
            {
              'day': 'Mon',
              'period': 1,
              'raw': '25AI2101-L - S1 - Room C305',
              'courseCode': '25AI2101',
              'component': 'L',
              'section': 'S1',
              'room': 'C305',
            },
          ],
        });
      case '/api/erp/seating':
        return jsonResp({
          'source': 'erp',
          'count': 1,
          'records': [
            {
              'refId': 'REF1',
              'examDate': '2026-12-25',
              'examType': 'SEM',
              'examSlot': 'AM',
              'courseCode': '25AI2101',
              'roomNo': 'E007',
            },
          ],
        });
      case '/api/erp/payments':
        return jsonResp({
          'source': 'erp',
          'upstreamVerified': true,
          'complete': true,
          'confirmedNoRecords': false,
          'currentAcademicYear': '2026-2027',
          'availableYears': ['2026-2027'],
          'availableSemesters': ['Odd Sem'],
          'availableStatuses': ['success'],
          'availableGateways': ['HDFC'],
          'summary': {
            'primaryCurrency': 'INR',
            'totalPaidMinor': 1500000,
            'currentAcademicYearPaidMinor': 1500000,
            'currentAcademicYearLabel': '2026-2027',
            'successfulCount': 1,
            'pendingCount': 0,
            'failedOrAbortedCount': 0,
          },
          'records': [
            {
              'id': 'tx1',
              'serialNo': '1',
              'orderNumber': 'ORD101',
              'academicYear': '2026-2027',
              'semester': 'Odd Sem',
              'studyYear': '2',
              'head': 'Tuition Fee',
              'subHead': 'Sem 1',
              'gatewayName': 'HDFC',
              'currency': 'INR',
              'amountRaw': '15000.00',
              'amountMinor': 1500000,
              'orderDate': '01-08-2026',
              'rawStatus': 'success',
              'statusCategory': 'success',
              'statusLabel': 'Success',
              'gatewayRefNo': 'GW999',
              'actions': {'hasDetailsLabel': false, 'hasStatusLabel': false, 'hasReceiptLabel': false},
            },
          ],
        });
      case '/api/erp/fee-structure':
        if (failFeeStructure) {
          return jsonResp({'error': 'Fee service unavailable', 'code': 'FEE_UPSTREAM_5XX'}, 503);
        }
        return jsonResp({
          'primaryCurrency': 'INR',
          'availableYears': ['2026-2027'],
          'availableSemesters': ['Odd Sem'],
          'overallDues': [
            {'key': 'semester', 'label': 'Semester Fee Due', 'dueMinor': 0, 'currency': 'INR'},
          ],
          'semesterFees': [],
          'hostelFees': [],
          'transportFees': [],
          'fines': [],
          'summary': {
            'currency': 'INR',
            'totalPayableMinor': 1500000,
            'totalPaidMinor': 1500000,
            'totalOutstandingMinor': 0,
            'totalConcessionMinor': 0,
          },
        });
      case '/api/erp/outpass':
        return jsonResp({
          'source': 'erp',
          'upstreamVerified': true,
          'confirmedNoRecords': false,
          'studentIdMasked': '••••0199',
          'currentPage': 1,
          'totalPages': 2,
          'totalItems': 39,
          'perPage': 20,
          'hasNextPage': true,
          'nextPage': 2,
          'maxPages': 10,
          'exceededMaxPages': false,
          'duplicatesRemoved': 0,
          'records': [
            {
              'requestId': 'OP-9001',
              'studentId': null,
              'outingDate': '2026-12-10',
              'outingDateIso': '2026-12-10',
              'outTime': '12:00 PM',
              'inTime': '09:00 PM',
              'outDateTime': '2026-12-10 12:00 PM',
              'inDateTime': '2026-12-10 09:00 PM',
              'outDateIso': '2026-12-10',
              'inDateIso': '2026-12-10',
              'outTimestampMs': 1796884200000,
              'inTimestampMs': 1796916600000,
              'reason': 'Local errands and groceries',
              'assignedProfile': 'Hostel Student',
              'wardenId': 'W01',
              'wardenName': 'Dr. Hostel Warden',
              'approvalStatus': 'approved',
              'approvalLabel': 'Approved',
              'rawApprovalStatus': 'Approved',
              'approvedBy': 'Dr. Hostel Warden',
              'cancellationStatus': null,
              'cancelledAt': null,
              'outingCategory': 'hourly',
              'durationMinutes': 540,
              'durationLabel': '9 hours',
              'hasViewDetailsAction': true,
            },
          ],
          'capabilities': {
            'applyHoursUrl': 'https://newerp.kluniversity.in/index.php?r=hostel%2Fhostel-student-outpass-requests-info%2Fapply_outpass',
            'applyDaysPortalUrl': 'https://newerp.kluniversity.in/index.php?r=hostel%2Fhostel-student-outpass-requests-info%2Fmy_outpass_list',
            'directSubmissionVerified': false,
            'directMultiDaySubmissionVerified': false,
            'directCancellationVerified': false,
            'directDetailsEndpointVerified': false,
          },
        });
      case '/api/erp/outpass/eligibility':
        return jsonResp({
          'source': 'erp',
          'upstreamVerified': true,
          'checkedAtMs': 1797676500000,
          'targetDateIso': options.queryParameters['date']?.toString() ?? '2026-12-19',
          'upstreamFormAvailable': true,
          'ineligibleHostel': false,
          'upstreamMessage': null,
          'recentRecords': [],
          'paginationTotalItems': 39,
        });
      default:
        return jsonResp({'status': 'no_release'}, 200);
    }
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  setUpAll(() {
    driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
  });

  testWidgets('Login flow enters 6-item Bottom Nav on 360dp viewport & preserves Fee Structure retry state',
      (tester) async {
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final adapter = _MockBackendAdapter()..failFeeStructure = true;
    final store = SecureStore(backend: InMemorySecureStorageBackend());
    final api = AttendlyApiClient(
      baseUrl: 'https://klattendly.codedev.co.in',
      adapter: adapter,
      cookieStorage: EncryptedCookieStorage(store, OfflineCipher(store)),
    );
    final db = AppDatabase(NativeDatabase.memory());
    addTearDown(() => db.close());

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          apiClientProvider.overrideWithValue(api),
          appDatabaseProvider.overrideWithValue(db),
          secureStoreProvider.overrideWithValue(store),
        ],
        child: const KLAttendlyApp(),
      ),
    );

    await tester.pumpAndSettle();
    expect(find.text('Student Sign In'), findsOneWidget);

    await tester.enterText(find.byType(TextFormField).at(0), '2400030199');
    await tester.enterText(find.byType(TextFormField).at(1), 'secret-pass');
    await tester.enterText(find.byType(TextFormField).at(2), 'ab12');
    await tester.ensureVisible(find.text('Connect to KL ERP'));
    await tester.tap(find.text('Connect to KL ERP'));
    await tester.pumpAndSettle();

    // Verify 6 bottom nav items fit cleanly on 360dp without overflow
    expect(find.textContaining('Welcome,'), findsOneWidget);
    for (final label in const [
      'Overview',
      'Timetable',
      'Attendance',
      'Bunk Planner',
      'Exam Seating',
      'More',
    ]) {
      expect(find.text(label), findsWidgets);
    }

    // Navigate to Attendance via Bottom Nav
    await tester.tap(find.text('Attendance').last);
    await tester.pumpAndSettle();
    expect(find.text('Machine Learning'), findsOneWidget);
    expect(find.text('90.00%'), findsOneWidget);

    // Navigate to Exam Seating via Bottom Nav
    await tester.tap(find.text('Exam Seating').last);
    await tester.pumpAndSettle();
    expect(find.text('Upcoming Exams'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('All (1)'),
      120,
      scrollable: find
          .descendant(
            of: find.byType(ExamSeatingScreen),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    expect(find.text('All (1)'), findsOneWidget);

    // Open More bottom sheet -> Fee Structure directly & verify 503 preserves session
    await tester.tap(find.text('More').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Fee Structure').last);
    await tester.pumpAndSettle();
    expect(find.text('Retry'), findsOneWidget);
    expect(find.text('Student Sign In'), findsNothing);

    await tester.tap(find.text('Payment History'));
    await tester.pumpAndSettle();
    expect(find.text('Total Paid'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Tuition Fee'),
      140,
      scrollable: find
          .descendant(
            of: find.byType(FeePaymentsScreen),
            matching: find.byWidgetPredicate((w) => w is Scrollable && w.axisDirection == AxisDirection.down),
          )
          .first,
    );
    expect(find.text('Tuition Fee'), findsOneWidget);

    // Open Profile -> Courses -> Verify All Courses History includes historical semester
    await tester.tap(find.text('More').last);
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Student Profile'));
    await tester.tap(find.text('Student Profile'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Courses'));
    await tester.pumpAndSettle();
    final coursesScroll = find
        .descendant(
          of: find.byType(ProfileScreen),
          matching: find.byWidgetPredicate((w) => w is Scrollable && w.axisDirection == AxisDirection.down),
        )
        .first;
    await tester.scrollUntilVisible(find.text('Machine Learning'), 140, scrollable: coursesScroll);
    expect(find.text('Machine Learning'), findsOneWidget);
    expect(find.text('Data Structures Historical'), findsNothing);

    await tester.ensureVisible(find.text('All Courses History'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('All Courses History'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.text('Data Structures Historical'),
      140,
      scrollable: coursesScroll,
    );
    expect(find.text('Data Structures Historical'), findsOneWidget);
    expect(find.byType(ProfileScreen), findsOneWidget);
    expect(ProviderScope.containerOf(tester.element(find.byType(ProfileScreen))).read(profileControllerProvider).filteredGroups.length, 2);
  });

  testWidgets('App launch with active server session skips login flicker completely & handles 503 recovery cleanly',
      (tester) async {
    final adapter = _MockBackendAdapter()..loggedIn = true;
    final store = SecureStore(backend: InMemorySecureStorageBackend());
    final api = AttendlyApiClient(baseUrl: 'https://klattendly.codedev.co.in', adapter: adapter);
    final db = AppDatabase(NativeDatabase.memory());
    addTearDown(() => db.close());

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          apiClientProvider.overrideWithValue(api),
          appDatabaseProvider.overrideWithValue(db),
          secureStoreProvider.overrideWithValue(store),
        ],
        child: const KLAttendlyApp(),
      ),
    );

    await tester.pumpAndSettle();
    expect(find.textContaining('Welcome,'), findsOneWidget);
    expect(find.text('Student Sign In'), findsNothing);
    expect(adapter.challengeCalls, 0);

    // Timetable failure displays Unavailable on Overview instead of 0
    final failAdapter = _MockBackendAdapter()
      ..loggedIn = true
      ..failTimetable = true;
    final failApi = AttendlyApiClient(baseUrl: 'https://klattendly.codedev.co.in', adapter: failAdapter);
    final failDb = AppDatabase(NativeDatabase.memory());
    addTearDown(() => failDb.close());
    await tester.pumpWidget(
      ProviderScope(
        key: UniqueKey(),
        overrides: [
          apiClientProvider.overrideWithValue(failApi),
          appDatabaseProvider.overrideWithValue(failDb),
          secureStoreProvider.overrideWithValue(store),
        ],
        child: const KLAttendlyApp(),
      ),
    );
    await tester.pump();
    for (var i = 0; i < 8; i++) {
      await tester.pump(const Duration(seconds: 1));
    }
    await tester.pumpAndSettle();
    expect(find.text('Unavailable'), findsOneWidget);
  });

  testWidgets('Transient 503 on startup session check shows Retry Connection rather than forced logout',
      (tester) async {
    final adapter = _MockBackendAdapter()..failSessionWith503 = true;
    final store = SecureStore(backend: InMemorySecureStorageBackend());
    final api = AttendlyApiClient(baseUrl: 'https://klattendly.codedev.co.in', adapter: adapter);
    final db = AppDatabase(NativeDatabase.memory());
    addTearDown(() => db.close());

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          apiClientProvider.overrideWithValue(api),
          appDatabaseProvider.overrideWithValue(db),
          secureStoreProvider.overrideWithValue(store),
        ],
        child: const KLAttendlyApp(),
      ),
    );

    await tester.pumpAndSettle();
    expect(find.text('Retry Connection'), findsOneWidget);
    expect(find.text('Student Sign In'), findsNothing);
  });

  testWidgets('Academic Session Selector & Settings & Update Bottom Sheet render cleanly on 360dp',
      (tester) async {
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final adapter = _MockBackendAdapter()..loggedIn = true;
    final store = SecureStore(backend: InMemorySecureStorageBackend());
    final api = AttendlyApiClient(baseUrl: 'https://klattendly.codedev.co.in', adapter: adapter);
    final db = AppDatabase(NativeDatabase.memory());
    addTearDown(() => db.close());

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          apiClientProvider.overrideWithValue(api),
          appDatabaseProvider.overrideWithValue(db),
          secureStoreProvider.overrideWithValue(store),
        ],
        child: const KLAttendlyApp(),
      ),
    );
    await tester.pumpAndSettle();
    await tester.pump(const Duration(milliseconds: 150));
    await tester.pumpAndSettle();

    // Tap Academic Session Pill on Overview to open selector bottom sheet
    await tester.ensureVisible(find.byType(AcademicSessionPill).first);
    await tester.tap(find.byType(AcademicSessionPill).first);
    await tester.pumpAndSettle();
    expect(find.text('Reset to Current Session'), findsOneWidget);
    expect(find.text('Apply'), findsOneWidget);

    await tester.ensureVisible(find.text('Reset to Current Session'));
    await tester.tap(find.text('Reset to Current Session'));
    await tester.pumpAndSettle();
    expect(find.text('Reset to Current Session'), findsNothing);

    // Open More -> Settings and verify Academic Preferences + Application Updates
    await tester.tap(find.text('More').last);
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Settings').last);
    await tester.tap(find.text('Settings').last);
    await tester.pumpAndSettle();
    final settingsScroll = find
        .descendant(
          of: find.byType(SettingsScreen),
          matching: find.byWidgetPredicate((w) => w is Scrollable && w.axisDirection == AxisDirection.down),
        )
        .first;
    await tester.scrollUntilVisible(find.text('Academic Preferences'), 180, scrollable: settingsScroll);
    expect(find.text('Academic Preferences'), findsOneWidget);
    expect(find.text('Reset to Automatic'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Application Updates'), 180, scrollable: settingsScroll);
    expect(find.text('Application Updates'), findsOneWidget);
    expect(find.byType(NativeUpdateBottomSheet), findsNothing);
  });

  testWidgets('NativeUpdateBottomSheet renders version metadata, changelog and Update Now / Later actions',
      (tester) async {
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          updateControllerProvider.overrideWith(
            (ref) => _SeededUpdateController(
              ref,
              const AppUpdateEvaluation(
                state: UpdateCheckState.available,
                statusText: 'Update available: v1.0.2 (build 13)',
                installedVersionName: '1.0.1',
                installedVersionCode: 12,
                availableVersionName: '1.0.2',
                availableVersionCode: 13,
                releaseChannel: 'beta',
                releaseNotesList: [
                  'Smart Academic Session Engine',
                  'Native in-app APK updater with SHA-256 verification',
                ],
                releaseNotes: 'Smart Academic Session Engine',
                sizeBytes: 23967355,
                selectedArtifact: UpdateArtifact(
                  abi: 'arm64-v8a',
                  downloadUrl: 'https://example.invalid/app-arm64-v8a-release.apk',
                  sizeBytes: 23967355,
                ),
              ),
            ),
          ),
        ],
        child: MaterialApp(
          theme: AppTheme.light(),
          home: const Scaffold(
            body: SingleChildScrollView(child: NativeUpdateBottomSheet()),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('KLAttendly Update Available'), findsOneWidget);
    expect(find.text("What's New"), findsOneWidget);
    expect(find.text('Smart Academic Session Engine'), findsOneWidget);
    expect(find.text('Update Now'), findsOneWidget);
    expect(find.text('Later'), findsOneWidget);
  });

  testWidgets('Compact 320dp viewport at 1.4x accessibility text scaling renders Overview & Bottom Nav without overflow',
      (tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final adapter = _MockBackendAdapter()..loggedIn = true;
    final store = SecureStore(backend: InMemorySecureStorageBackend());
    final api = AttendlyApiClient(baseUrl: 'https://klattendly.codedev.co.in', adapter: adapter);
    final db = AppDatabase(NativeDatabase.memory());
    addTearDown(() => db.close());

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          apiClientProvider.overrideWithValue(api),
          appDatabaseProvider.overrideWithValue(db),
          secureStoreProvider.overrideWithValue(store),
        ],
        child: MediaQuery(
          data: const MediaQueryData(
            size: Size(320, 640),
            textScaler: TextScaler.linear(1.4),
          ),
          child: const KLAttendlyApp(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.textContaining('Welcome,'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('More menu navigates to Hostel Outpass dashboard, hourly form, and history cleanly',
      (tester) async {
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final adapter = _MockBackendAdapter()..loggedIn = true;
    final store = SecureStore(backend: InMemorySecureStorageBackend());
    final api = AttendlyApiClient(baseUrl: 'https://klattendly.codedev.co.in', adapter: adapter);
    final db = AppDatabase(NativeDatabase.memory());
    addTearDown(() => db.close());

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          apiClientProvider.overrideWithValue(api),
          appDatabaseProvider.overrideWithValue(db),
          secureStoreProvider.overrideWithValue(store),
        ],
        child: const KLAttendlyApp(),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('More'));
    await tester.pumpAndSettle();

    if (!FeatureFlags.HOSTEL_OUTPASS_ENABLED) {
      expect(find.text('Hostel Outpass'), findsNothing);
      await tester.tapAt(const Offset(10, 10));
      await tester.pumpAndSettle();

      await tester.tap(find.byIcon(Icons.menu_rounded));
      await tester.pumpAndSettle();
      expect(find.text('HOSTEL SERVICES'), findsNothing);
      expect(find.text('Hostel Outpass'), findsNothing);
      await tester.tapAt(const Offset(340, 200));
      await tester.pumpAndSettle();
      expect(find.byType(OutpassScreen), findsNothing);
      expect(tester.takeException(), isNull);
      return;
    }

    await tester.ensureVisible(find.text('Hostel Outpass'));
    await tester.tap(find.text('Hostel Outpass'));
    await tester.pumpAndSettle();

    expect(find.text('Hostel Outpass'), findsWidgets);
    expect(find.text('Total Requests'), findsOneWidget);
    final outpassScroll = find
        .descendant(
          of: find.byType(OutpassScreen),
          matching: find.byWidgetPredicate(
            (w) => w is Scrollable && w.axisDirection == AxisDirection.down,
          ),
        )
        .first;
    await tester.scrollUntilVisible(
      find.text('Apply Outpass for Hours'),
      140,
      scrollable: outpassScroll,
    );
    expect(find.text('Apply Outpass for Hours'), findsOneWidget);

    await tester.ensureVisible(find.text('History'));
    await tester.tap(find.text('History'));
    await tester.pumpAndSettle();
    expect(find.text('Local errands and groceries'), findsOneWidget);
    expect(find.text('View Details'), findsOneWidget);
    await tester.tap(find.text('View Details'));
    await tester.pumpAndSettle();
    expect(find.text('Request Details'), findsOneWidget);
    expect(find.text('OP-9001'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}

class _SeededUpdateController extends UpdateController {
  _SeededUpdateController(super.ref, AppUpdateEvaluation initial) {
    state = initial;
  }
}
