import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:klattendly/app.dart';
import 'package:klattendly/core/network/api_client.dart';
import 'package:klattendly/core/providers/core_providers.dart';
import 'package:klattendly/core/storage/app_database.dart';
import 'package:klattendly/core/storage/secure_store.dart';
import 'package:material_ui/material_ui.dart';

final _tinyPng = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
);

class _IntegrationMockAdapter implements HttpClientAdapter {
  bool loggedIn = false;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    ResponseBody ok(Object d, [int s = 200]) => ResponseBody.fromString(
          jsonEncode(d),
          s,
          headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
        );

    switch (options.path) {
      case '/api/erp/session':
        return ok(loggedIn
            ? {'active': true, 'studentId': '2400030199', 'csrfToken': 't1'}
            : {'active': false});
      case '/api/erp/challenge':
        return ok({'csrfToken': 'c1', 'image': 'data:image/png;base64,${base64Encode(_tinyPng)}'});
      case '/api/erp/login':
        loggedIn = true;
        return ok({'ok': true, 'verified': true, 'studentId': '2400030199', 'csrfToken': 't1'});
      case '/api/erp/logout':
        loggedIn = false;
        return ok({'active': false});
      case '/api/profile':
        return ok({'source': 'erp', 'upstreamVerified': true, 'profile': {'universityId': '2400030199', 'fullName': 'Demo Verified'}});
      case '/api/erp/terms':
        return ok({'years': ['2026-2027'], 'semesters': ['Odd Sem']});
      case '/api/erp/attendance':
        return ok({'academicYear': '2026-2027', 'semester': 'Odd Sem', 'courses': []});
      case '/api/erp/timetable/terms':
        return ok({'years': [{'value': '1', 'label': '2026-2027'}], 'semesters': [{'value': '1', 'label': 'Odd Sem'}]});
      case '/api/erp/timetable':
        return ok({'academicYear': '2026-2027', 'semester': 'Odd Sem', 'days': [], 'periods': [], 'periodsInferred': false, 'classes': []});
      default:
        return ok({});
    }
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Full mocked login -> workspace -> drawer -> logout flow', (tester) async {
    final adapter = _IntegrationMockAdapter();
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

    await tester.enterText(find.byType(TextFormField).at(0), '2400030199');
    await tester.enterText(find.byType(TextFormField).at(1), 'pass123');
    await tester.enterText(find.byType(TextFormField).at(2), 'xy89');
    await tester.ensureVisible(find.text('Connect to KL ERP'));
    await tester.tap(find.text('Connect to KL ERP'));
    await tester.pumpAndSettle();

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

    // Open navigation drawer and verify clean logout resets back to Student Sign In
    await tester.tap(find.byTooltip('Open workspace navigation'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Logout'));
    await tester.pumpAndSettle();

    expect(find.text('Student Sign In'), findsOneWidget);
  });
}
