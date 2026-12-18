import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:klattendly/app.dart';
import 'package:klattendly/core/network/api_client.dart';
import 'package:klattendly/core/providers/core_providers.dart';
import 'package:klattendly/core/storage/app_database.dart';
import 'package:klattendly/core/storage/secure_store.dart';
import 'package:klattendly/features/exam_seating/presentation/exam_seating_screen.dart';
import 'package:klattendly/features/fee_payments/presentation/fee_payments_screen.dart';
import 'package:material_ui/material_ui.dart';

// Valid 1x1 PNG bytes
final _tinyPng = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
);

class _MockBackendAdapter implements HttpClientAdapter {
  bool loggedIn = false;
  bool failFeeStructure = false;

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
        return jsonResp(
          loggedIn
              ? {'active': true, 'studentId': '2400030199', 'csrfToken': 'csrf-123'}
              : {'active': false},
        );
      case '/api/erp/challenge':
        return jsonResp({
          'csrfToken': 'chal-csrf',
          'image': 'data:image/png;base64,${base64Encode(_tinyPng)}',
        });
      case '/api/erp/login':
        loggedIn = true;
        return jsonResp({
          'ok': true,
          'verified': true,
          'stage': 'login-only',
          'studentId': '2400030199',
          'csrfToken': 'csrf-123',
        });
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
          'years': [{'value': '1', 'label': '2026-2027'}],
          'semesters': [{'value': '1', 'label': 'Odd Sem'}],
        });
      case '/api/erp/timetable':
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
      default:
        return jsonResp({'status': 'no_release'}, 200);
    }
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  testWidgets('Login flow authenticates into WorkspaceShell with persistent BottomNavigation & Fee retry preservation',
      (tester) async {
    final adapter = _MockBackendAdapter()..failFeeStructure = true;
    final api = AttendlyApiClient(baseUrl: 'https://klattendly.codedev.co.in', adapter: adapter);
    final db = AppDatabase(NativeDatabase.memory());
    addTearDown(() => db.close());

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          apiClientProvider.overrideWithValue(api),
          appDatabaseProvider.overrideWithValue(db),
          secureStoreProvider.overrideWithValue(
            SecureStore(backend: InMemorySecureStorageBackend()),
          ),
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

    // Verify WorkspaceShell Overview + Bottom NavigationBar
    expect(find.textContaining('Welcome,'), findsOneWidget);
    expect(find.byType(NavigationBar), findsOneWidget);
    expect(find.text('Machine Learning'), findsNothing); // Only on Attendance tab

    // Navigate to Attendance via Bottom Navigation
    await tester.tap(find.text('Attendance').last);
    await tester.pumpAndSettle();
    expect(find.text('Machine Learning'), findsOneWidget);
    expect(find.text('90.00%'), findsOneWidget);

    // Navigate to Exam Seating via Bottom Navigation
    await tester.tap(find.text('Seating').last);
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

    // Navigate to Fee Payments via Drawer and confirm 503 on Fee Structure preserves session
    await tester.tap(find.byTooltip('Open workspace navigation'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Fee Payments'));
    await tester.tap(find.text('Fee Payments'));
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

    await tester.tap(find.text('Fee Structure'));
    await tester.pumpAndSettle();
    expect(find.text('Retry'), findsOneWidget);
    expect(find.text('Student Sign In'), findsNothing);
  });
}
