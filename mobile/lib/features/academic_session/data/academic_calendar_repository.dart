import 'dart:convert';

import 'package:flutter/services.dart';

import '../../../core/domain/academic_session_engine.dart';
import '../../../core/network/api_client.dart';
import '../../../core/storage/secure_store.dart';

class AcademicCalendarRepository {
  AcademicCalendarRepository({
    required AttendlyApiClient apiClient,
    required SecureStore secureStore,
    AssetBundle? bundle,
  })  : _api = apiClient,
        _secure = secureStore,
        _bundle = bundle ?? rootBundle;

  final AttendlyApiClient _api;
  final SecureStore _secure;
  final AssetBundle _bundle;

  static const bundledAssetPath = 'assets/calendars/academic_calendar_2026_2027.json';
  static const _cacheKey = 'attendly.publicAcademicCalendar.v1';

  /// Synchronous default calendar matching `assets/calendars/academic_calendar_2026_2027.json`
  /// so cold start and widget tests resolve a valid academic session immediately.
  static AcademicCalendarBundle defaultBundledCalendarSync() {
    return AcademicCalendarBundle.tryParseAndValidate(_defaultBundledJson)!;
  }

  static final Map<String, dynamic> _defaultBundledJson = {
    'schemaVersion': 1,
    'calendarVersion': '2026-2027.1',
    'academicYear': '2026-2027',
    'timezone': 'Asia/Kolkata',
    'provisionalRolloverMonthDay': '07-01',
    'confirmedNextAcademicYearStart': '2027-07-13',
    'sourceDocument':
        'KL University Official Academic Calendars 2026-2027 (B.Tech & M.Tech Regular/PBL)',
    'programmes': [
      {
        'id': 'btech_y1_pbl',
        'label': 'B.Tech Year I - PBL',
        'degree': 'B.Tech',
        'track': 'PBL',
        'yearOfStudy': 1,
        'maxStudyYears': 4,
        'cohort': 'Y26',
        'nextAcademicYearStart': '2027-07-13',
        'terms': [
          {
            'id': 'trimester_1',
            'label': 'Trimester 1',
            'kind': 'trimester',
            'order': 1,
            'erpSemesterAliases': ['Odd Sem', 'Trimester 1', 'Term 1'],
            'classworkStart': '2026-08-03',
            'endDate': '2026-11-01',
          },
          {
            'id': 'trimester_2',
            'label': 'Trimester 2',
            'kind': 'trimester',
            'order': 2,
            'erpSemesterAliases': ['Even Sem', 'Trimester 2', 'Term 2', 'Odd Sem'],
            'classworkStart': '2026-11-04',
            'endDate': '2027-02-07',
          },
          {
            'id': 'trimester_3',
            'label': 'Trimester 3',
            'kind': 'trimester',
            'order': 3,
            'erpSemesterAliases': ['Term3', 'Summer Term', 'Trimester 3', 'Term 3', 'Even Sem'],
            'classworkStart': '2027-02-09',
            'endDate': '2027-05-09',
          },
          {
            'id': 'summer_term',
            'label': 'Summer Term',
            'kind': 'summer',
            'order': 4,
            'erpSemesterAliases': ['Summer Term', 'Term3'],
            'classworkStart': '2027-05-31',
            'endDate': '2027-07-11',
          },
        ],
      },
      {
        'id': 'btech_y2_pbl',
        'label': 'B.Tech Year II - PBL',
        'degree': 'B.Tech',
        'track': 'PBL',
        'yearOfStudy': 2,
        'maxStudyYears': 4,
        'cohort': 'Y25',
        'nextAcademicYearStart': '2027-07-13',
        'terms': [
          {
            'id': 'trimester_4',
            'label': 'Trimester 4',
            'kind': 'trimester',
            'order': 4,
            'erpSemesterAliases': ['Odd Sem', 'Trimester 4', 'Term 1'],
            'classworkStart': '2026-07-23',
            'endDate': '2026-11-01',
          },
          {
            'id': 'trimester_5',
            'label': 'Trimester 5',
            'kind': 'trimester',
            'order': 5,
            'erpSemesterAliases': ['Even Sem', 'Trimester 5', 'Term 2', 'Odd Sem'],
            'classworkStart': '2026-11-04',
            'endDate': '2027-02-07',
          },
          {
            'id': 'trimester_6',
            'label': 'Trimester 6',
            'kind': 'trimester',
            'order': 6,
            'erpSemesterAliases': ['Term3', 'Summer Term', 'Trimester 6', 'Term 3', 'Even Sem'],
            'classworkStart': '2027-02-09',
            'endDate': '2027-05-09',
          },
          {
            'id': 'summer_term',
            'label': 'Summer Term',
            'kind': 'summer',
            'order': 7,
            'erpSemesterAliases': ['Summer Term', 'Term3'],
            'classworkStart': '2027-05-31',
            'endDate': '2027-07-11',
          },
        ],
      },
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
            'erpSemesterAliases': ['Odd Sem', 'Odd Semester'],
            'classworkStart': '2026-07-17',
            'endDate': '2026-11-29',
          },
          {
            'id': 'even_sem',
            'label': 'Even Semester',
            'kind': 'semester',
            'order': 2,
            'erpSemesterAliases': ['Even Sem', 'Even Semester'],
            'registrationStart': '2026-11-30',
            'registrationEnd': '2026-12-05',
            'classworkStart': '2026-12-22',
            'endDate': '2027-04-25',
          },
          {
            'id': 'summer_term',
            'label': 'Summer Term',
            'kind': 'summer',
            'order': 3,
            'erpSemesterAliases': ['Summer Term', 'Term3'],
            'classworkStart': '2027-05-31',
            'endDate': '2027-07-10',
          },
        ],
      },
      {
        'id': 'btech_y3_4_regular',
        'label': 'B.Tech Year III & IV',
        'degree': 'B.Tech',
        'track': 'Regular',
        'yearOfStudy': 3,
        'maxStudyYears': 4,
        'cohort': 'Y23-Y24',
        'nextAcademicYearStart': '2027-07-13',
        'terms': [
          {
            'id': 'odd_sem',
            'label': 'Odd Semester',
            'kind': 'semester',
            'order': 1,
            'erpSemesterAliases': ['Odd Sem', 'Odd Semester'],
            'classworkStart': '2026-07-17',
            'endDate': '2026-11-29',
          },
          {
            'id': 'even_sem',
            'label': 'Even Semester',
            'kind': 'semester',
            'order': 2,
            'erpSemesterAliases': ['Even Sem', 'Even Semester'],
            'registrationStart': '2026-11-30',
            'registrationEnd': '2026-12-05',
            'classworkStart': '2026-12-22',
            'endDate': '2027-05-02',
          },
          {
            'id': 'summer_term',
            'label': 'Summer Term',
            'kind': 'summer',
            'order': 3,
            'erpSemesterAliases': ['Summer Term', 'Term3'],
            'classworkStart': '2027-05-31',
            'endDate': '2027-07-10',
          },
        ],
      },
      {
        'id': 'mtech_y1_pbl',
        'label': 'M.Tech Year I - PBL',
        'degree': 'M.Tech',
        'track': 'PBL',
        'yearOfStudy': 1,
        'maxStudyYears': 2,
        'cohort': 'MTech-Y1',
        'nextAcademicYearStart': '2027-07-13',
        'terms': [
          {
            'id': 'trimester_1',
            'label': 'Trimester 1',
            'kind': 'trimester',
            'order': 1,
            'erpSemesterAliases': ['Odd Sem', 'Trimester 1', 'Term 1'],
            'classworkStart': '2026-08-10',
            'endDate': '2026-11-01',
          },
          {
            'id': 'trimester_2',
            'label': 'Trimester 2',
            'kind': 'trimester',
            'order': 2,
            'erpSemesterAliases': ['Even Sem', 'Trimester 2', 'Term 2', 'Odd Sem'],
            'classworkStart': '2026-11-04',
            'endDate': '2027-02-07',
          },
          {
            'id': 'trimester_3',
            'label': 'Trimester 3',
            'kind': 'trimester',
            'order': 3,
            'erpSemesterAliases': ['Term3', 'Summer Term', 'Trimester 3', 'Term 3', 'Even Sem'],
            'classworkStart': '2027-02-09',
            'endDate': '2027-05-09',
          },
        ],
      },
      {
        'id': 'mtech_y2_regular',
        'label': 'M.Tech Year II',
        'degree': 'M.Tech',
        'track': 'Regular',
        'yearOfStudy': 2,
        'maxStudyYears': 2,
        'cohort': 'MTech-Y2',
        'nextAcademicYearStart': '2027-07-13',
        'terms': [
          {
            'id': 'odd_sem',
            'label': 'Odd Semester',
            'kind': 'semester',
            'order': 1,
            'erpSemesterAliases': ['Odd Sem', 'Odd Semester'],
            'classworkStart': '2026-07-17',
            'endDate': '2026-11-28',
          },
          {
            'id': 'even_sem',
            'label': 'Even Semester',
            'kind': 'semester',
            'order': 2,
            'erpSemesterAliases': ['Even Sem', 'Even Semester'],
            'registrationStart': '2026-12-01',
            'registrationEnd': '2026-12-05',
            'classworkStart': '2026-12-22',
            'endDate': '2027-05-01',
          },
        ],
      },
    ],
  };

  /// Loads cached remote calendar if valid, otherwise loads bundled official JSON asset.
  Future<AcademicCalendarBundle> loadBestAvailableLocalCalendar() async {
    final cachedRaw = await _secure.readCookieBlob(_cacheKey);
    if (cachedRaw != null && cachedRaw.isNotEmpty) {
      try {
        final decoded = jsonDecode(cachedRaw);
        if (decoded is Map<String, dynamic>) {
          final parsed = AcademicCalendarBundle.tryParseAndValidate(
            decoded,
            isFromRemoteCache: true,
          );
          if (parsed != null) return parsed;
        }
      } catch (_) {
        await _secure.deleteCookieBlob(_cacheKey);
      }
    }
    return loadBundledCalendar();
  }

  Future<AcademicCalendarBundle> loadBundledCalendar() async {
    try {
      final raw = await _bundle.loadString(bundledAssetPath);
      final decoded = jsonDecode(raw) as Map<String, dynamic>;
      final parsed = AcademicCalendarBundle.tryParseAndValidate(decoded);
      if (parsed != null) return parsed;
    } catch (_) {
      // Fall back to embedded validated calendar when asset bundle is absent in tests.
    }
    return defaultBundledCalendarSync();
  }

  /// Optionally fetches revised public calendar configuration from `/academic-calendar.json`.
  /// Never exposes PII, validates schema before accepting, caches last valid config,
  /// and falls back gracefully on 404/network error/invalid schema.
  Future<AcademicCalendarBundle?> trySyncRemoteCalendar() async {
    try {
      final json = await _api.getJson('/academic-calendar.json', maxRetries: 1);
      final validated = AcademicCalendarBundle.tryParseAndValidate(
        json,
        isFromRemoteCache: true,
      );
      if (validated == null) return null;
      await _secure.writeCookieBlob(_cacheKey, jsonEncode(json));
      return validated;
    } catch (_) {
      return null;
    }
  }
}
