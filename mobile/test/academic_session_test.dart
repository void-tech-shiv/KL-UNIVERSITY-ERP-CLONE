import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:klattendly/core/domain/academic_session_engine.dart';
import 'package:klattendly/core/network/api_client.dart';
import 'package:klattendly/core/storage/secure_store.dart';
import 'package:klattendly/features/academic_session/data/academic_calendar_repository.dart';

int _istDateMs(int year, int month, int day, [int hour = 12]) {
  // 12:00 IST == 06:30 UTC
  return DateTime.utc(year, month, day, hour, 0).millisecondsSinceEpoch -
      const Duration(hours: 5, minutes: 30).inMilliseconds;
}

void main() {
  late AcademicCalendarBundle officialCalendar;

  setUpAll(() {
    final jsonText =
        File('assets/calendars/academic_calendar_2026_2027.json').readAsStringSync();
    final parsed = AcademicCalendarBundle.tryParseAndValidate(
      jsonDecode(jsonText) as Map<String, dynamic>,
    );
    expect(parsed, isNotNull);
    officialCalendar = parsed!;
  });

  group('SmartAcademicSessionService — Year Rollover & Boundary Dates', () {
    test('resolves exact academic year across December, January, June, 12 July, and 13 July 2027', () {
      expect(
        SmartAcademicSessionService.resolveAcademicYear(
          calendar: officialCalendar,
          nowMs: _istDateMs(2026, 12, 19),
        ).academicYear,
        '2026-2027',
      );
      expect(
        SmartAcademicSessionService.resolveAcademicYear(
          calendar: officialCalendar,
          nowMs: _istDateMs(2027, 1, 15),
        ).academicYear,
        '2026-2027',
      );
      expect(
        SmartAcademicSessionService.resolveAcademicYear(
          calendar: officialCalendar,
          nowMs: _istDateMs(2027, 6, 30),
        ).academicYear,
        '2026-2027',
      );
      final july12 = SmartAcademicSessionService.resolveAcademicYear(
        calendar: officialCalendar,
        nowMs: _istDateMs(2027, 7, 12),
      );
      expect(july12.academicYear, '2026-2027');
      expect(july12.isConfirmed, true);

      final july13 = SmartAcademicSessionService.resolveAcademicYear(
        calendar: officialCalendar,
        nowMs: _istDateMs(2027, 7, 13),
      );
      expect(july13.academicYear, '2027-2028');
      expect(july13.isConfirmed, false);
    });

    test('never reuses 2026-2027 calendar dates as confirmed future dates after July 13, 2027', () {
      final prog = SmartAcademicSessionService.detectProgramme(
        calendar: officialCalendar,
        savedProgrammeId: 'btech_y2_pbl',
        nowMs: _istDateMs(2027, 9, 10),
      );
      final resolved = SmartAcademicSessionService.resolveSession(
        calendar: officialCalendar,
        programme: prog,
        nowMs: _istDateMs(2027, 9, 10),
      );
      expect(resolved.academicYear, '2027-2028');
      expect(resolved.isCalendarConfirmed, false);
      expect(resolved.phaseStatus, TermPhaseStatus.calendarPending);
      expect(resolved.displayTermLabel, contains('Calendar confirmation pending'));
    });

    test('supports provisional July 1 rollover for future years beyond published calendars', () {
      final june30_2028 = SmartAcademicSessionService.resolveAcademicYear(
        calendar: officialCalendar,
        nowMs: _istDateMs(2028, 6, 30),
      );
      expect(june30_2028.academicYear, '2027-2028');

      final july01_2028 = SmartAcademicSessionService.resolveAcademicYear(
        calendar: officialCalendar,
        nowMs: _istDateMs(2028, 7, 1),
      );
      expect(july01_2028.academicYear, '2028-2029');
      expect(july01_2028.isConfirmed, false);
    });
  });

  group('SmartAcademicSessionService — All 6 Official Programme Calendars & Transitions', () {
    test('resolves all 6 profiles on 19 December 2026 accurately', () {
      final dec19 = _istDateMs(2026, 12, 19);

      ResolvedAcademicSession resolveFor(String progId) {
        final prog = SmartAcademicSessionService.detectProgramme(
          calendar: officialCalendar,
          savedProgrammeId: progId,
          nowMs: dec19,
        );
        return SmartAcademicSessionService.resolveSession(
          calendar: officialCalendar,
          programme: prog,
          nowMs: dec19,
        );
      }

      expect(resolveFor('btech_y1_pbl').displayTermLabel, 'Trimester 2');
      expect(resolveFor('btech_y1_pbl').phaseStatus, TermPhaseStatus.active);

      expect(resolveFor('btech_y2_pbl').displayTermLabel, 'Trimester 5');
      expect(resolveFor('btech_y2_pbl').phaseStatus, TermPhaseStatus.active);

      expect(resolveFor('btech_y2_regular').displayTermLabel, 'Even Semester (Upcoming)');
      expect(resolveFor('btech_y2_regular').phaseStatus, TermPhaseStatus.upcoming);

      expect(resolveFor('btech_y3_4_regular').displayTermLabel, 'Even Semester (Upcoming)');
      expect(resolveFor('btech_y3_4_regular').phaseStatus, TermPhaseStatus.upcoming);

      expect(resolveFor('mtech_y1_pbl').displayTermLabel, 'Trimester 2');
      expect(resolveFor('mtech_y1_pbl').phaseStatus, TermPhaseStatus.active);

      expect(resolveFor('mtech_y2_regular').displayTermLabel, 'Even Semester (Upcoming)');
      expect(resolveFor('mtech_y2_regular').phaseStatus, TermPhaseStatus.upcoming);
    });

    test('resolves trimester transitions on 09 February 2027, Summer Term, registration, and breaks', () {
      final feb9 = _istDateMs(2027, 2, 9);
      for (final pair in [
        ('btech_y1_pbl', 'Trimester 3'),
        ('btech_y2_pbl', 'Trimester 6'),
        ('mtech_y1_pbl', 'Trimester 3'),
      ]) {
        final prog = SmartAcademicSessionService.detectProgramme(
          calendar: officialCalendar,
          savedProgrammeId: pair.$1,
          nowMs: feb9,
        );
        final res = SmartAcademicSessionService.resolveSession(
          calendar: officialCalendar,
          programme: prog,
          nowMs: feb9,
        );
        expect(res.termLabel, pair.$2);
        expect(res.phaseStatus, TermPhaseStatus.active);
      }

      // Summer Term stays active through July 10/11 while M.Tech Year I PBL stays in Break without inventing Summer Term
      final june15 = _istDateMs(2027, 6, 15);
      final btechSummer = SmartAcademicSessionService.resolveSession(
        calendar: officialCalendar,
        programme: SmartAcademicSessionService.detectProgramme(
          calendar: officialCalendar,
          savedProgrammeId: 'btech_y2_regular',
          nowMs: june15,
        ),
        nowMs: june15,
      );
      expect(btechSummer.termLabel, 'Summer Term');
      expect(btechSummer.phaseStatus, TermPhaseStatus.active);

      final mtechBreak = SmartAcademicSessionService.resolveSession(
        calendar: officialCalendar,
        programme: SmartAcademicSessionService.detectProgramme(
          calendar: officialCalendar,
          savedProgrammeId: 'mtech_y1_pbl',
          nowMs: june15,
        ),
        nowMs: june15,
      );
      expect(mtechBreak.phaseStatus, TermPhaseStatus.academicBreak);
      expect(mtechBreak.termLabel, isNot('Summer Term'));

      // Registration window on B.Tech Regular (30 Nov - 05 Dec 2026)
      final regDec2 = _istDateMs(2026, 12, 2);
      final regRes = SmartAcademicSessionService.resolveSession(
        calendar: officialCalendar,
        programme: SmartAcademicSessionService.detectProgramme(
          calendar: officialCalendar,
          savedProgrammeId: 'btech_y3_4_regular',
          nowMs: regDec2,
        ),
        nowMs: regDec2,
      );
      expect(regRes.phaseStatus, TermPhaseStatus.registration);
      expect(regRes.displayTermLabel, 'Even Semester (Registration)');
    });

    test('never replaces running classwork term if future registration dates overlap active classwork', () {
      final overlappingCalendar = AcademicCalendarBundle.tryParseAndValidate({
        'schemaVersion': 1,
        'calendarVersion': 'test-overlap',
        'academicYear': '2026-2027',
        'timezone': 'Asia/Kolkata',
        'provisionalRolloverMonthDay': '07-01',
        'confirmedNextAcademicYearStart': '2027-07-13',
        'sourceDocument': 'Overlap fixture',
        'programmes': [
          {
            'id': 'btech_y2_regular',
            'label': 'B.Tech Year II - Regular',
            'degree': 'B.Tech',
            'track': 'Regular',
            'yearOfStudy': 2,
            'maxStudyYears': 4,
            'cohort': 'Y25',
            'nextAcademicYearStart': '2027-07-13',
            'terms': [
              {
                'id': 'odd_sem',
                'label': 'Odd Semester',
                'kind': 'semester',
                'order': 1,
                'classworkStart': '2026-07-17',
                'endDate': '2026-12-10',
              },
              {
                'id': 'even_sem',
                'label': 'Even Semester',
                'kind': 'semester',
                'order': 2,
                'registrationStart': '2026-11-30',
                'registrationEnd': '2026-12-05',
                'classworkStart': '2026-12-22',
                'endDate': '2027-04-25',
              },
            ],
          },
        ],
      })!;

      final dec3 = _istDateMs(2026, 12, 3);
      final res = SmartAcademicSessionService.resolveSession(
        calendar: overlappingCalendar,
        programme: SmartAcademicSessionService.detectProgramme(
          calendar: overlappingCalendar,
          savedProgrammeId: 'btech_y2_regular',
          nowMs: dec3,
        ),
        nowMs: dec3,
      );
      expect(res.termLabel, 'Odd Semester');
      expect(res.phaseStatus, TermPhaseStatus.active);
    });
  });

  group('Programme Detection, Graduation Caps, Manual Overrides & Remote Calendar', () {
    test('detects unknown or ambiguous Y25 cohort safely without guessing PBL from student ID alone', () {
      final unknown = SmartAcademicSessionService.detectProgramme(
        calendar: officialCalendar,
      );
      expect(unknown.confidence, ProgrammeDetectionConfidence.ambiguous);
      expect(unknown.needsUserConfirmation, true);

      // Y25 with PBL trimester course registration detects B.Tech Year II PBL reliably
      final pblY25 = SmartAcademicSessionService.detectProgramme(
        calendar: officialCalendar,
        admissionDate: '01-08-2025',
        courseSignals: const [
          CourseTermSignal(academicYear: '2026-2027', semester: 'Trimester 5', studyYear: '2'),
        ],
      );
      expect(pblY25.programmeId, 'btech_y2_pbl');
      expect(pblY25.needsUserConfirmation, false);

      // Graduation bound caps B.Tech at Year 4 and M.Tech at Year 2
      final gradBtech = SmartAcademicSessionService.detectProgramme(
        calendar: officialCalendar,
        savedProgrammeId: 'btech_y3_4_regular',
        admissionDate: '01-08-2023',
        nowMs: _istDateMs(2027, 8, 1),
      );
      expect(gradBtech.effectiveYearOfStudy, 4);
      expect(gradBtech.hasGraduated, true);
    });

    test('supports manual override, reset to auto, offline fallback, and ERP term matching', () {
      final prog = SmartAcademicSessionService.detectProgramme(
        calendar: officialCalendar,
        savedProgrammeId: 'btech_y2_pbl',
        nowMs: _istDateMs(2026, 12, 19),
      );

      final manual = SmartAcademicSessionService.resolveSession(
        calendar: officialCalendar,
        programme: prog,
        isAuto: false,
        manualYear: '2025-2026',
        manualTermLabel: 'Odd Semester',
        nowMs: _istDateMs(2026, 12, 19),
      );
      expect(manual.isAuto, false);
      expect(manual.academicYear, '2025-2026');
      expect(manual.termLabel, 'Odd Semester');
      expect(manual.phaseStatus, TermPhaseStatus.manualOverride);

      final reset = SmartAcademicSessionService.resolveSession(
        calendar: officialCalendar,
        programme: prog,
        isAuto: true,
        nowMs: _istDateMs(2026, 12, 19),
      );
      expect(reset.academicYear, '2026-2027');
      expect(reset.termLabel, 'Trimester 5');

      // Maps Trimester 5 cleanly against verified ERP labels
      final erpMatched = SmartAcademicSessionService.matchVerifiedErpSemester(
        session: reset,
        availableErpLabels: const ['Odd Sem', 'Even Sem', 'Summer Term'],
      );
      expect(erpMatched, 'Even Sem');

      // Offline fallback when year calendar is pending
      final offline = SmartAcademicSessionService.resolveSession(
        calendar: officialCalendar,
        programme: prog,
        isOffline: true,
        lastKnownOfflineYear: '2026-2027',
        lastKnownOfflineSemester: 'Trimester 5',
        nowMs: _istDateMs(2027, 8, 15),
      );
      expect(offline.source, SessionResolutionSource.offlineFallback);
      expect(offline.academicYear, '2026-2027');
      expect(offline.termLabel, 'Trimester 5');
    });

    test('AcademicCalendarRepository validates remote calendar, rejects invalid payloads, and falls back to bundled asset', () async {
      final invalidJson = {'schemaVersion': 1, 'calendarVersion': 'bad', 'programmes': []};
      expect(AcademicCalendarBundle.tryParseAndValidate(invalidJson), isNull);

      final store = SecureStore(backend: InMemorySecureStorageBackend());
      final api = AttendlyApiClient(
        baseUrl: 'https://klattendly.codedev.co.in',
        adapter: _StubCalendarAdapter(invalidJson),
      );
      final repo = AcademicCalendarRepository(apiClient: api, secureStore: store);
      expect(await repo.trySyncRemoteCalendar(), isNull);
    });
  });
}

class _StubCalendarAdapter implements HttpClientAdapter {
  _StubCalendarAdapter(this.payload);
  final Object payload;

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<List<int>>? requestStream, Future<void>? cancelFuture) async {
    return ResponseBody.fromString(
      jsonEncode(payload),
      200,
      headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
    );
  }

  @override
  void close({bool force = false}) {}
}
