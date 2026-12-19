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
    final raw = await _bundle.loadString(bundledAssetPath);
    final decoded = jsonDecode(raw) as Map<String, dynamic>;
    final parsed = AcademicCalendarBundle.tryParseAndValidate(decoded);
    if (parsed == null) {
      throw const FormatException('Bundled academic calendar schema is invalid.');
    }
    return parsed;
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
