import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../features/auth/presentation/auth_controller.dart';
import '../../features/settings/presentation/settings_controller.dart';
import '../providers/core_providers.dart';
import 'api_client.dart';
import 'session_cache.dart';

class SyncedData<T> {
  const SyncedData({
    required this.value,
    required this.syncedAtMs,
    required this.isFromOfflineCache,
    this.isStale = false,
  });

  final T value;
  final int syncedAtMs;
  final bool isFromOfflineCache;
  final bool isStale;
}

/// Shared session-scoped fetch + dedup + Drift offline fallback helper.
class CachedErpLoader {
  CachedErpLoader(this._ref);

  final Ref _ref;

  Future<SyncedData<T>> load<T>({
    required CacheModule module,
    required String cacheKey,
    required Future<Map<String, dynamic>> Function(CancelToken? token) fetchRemoteJson,
    required T Function(Map<String, dynamic> json) parse,
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) async {
    final session = _ref.read(authControllerProvider);
    final studentId = session.activeStudentId;
    if (studentId.isEmpty) {
      throw const ApiException(
        kind: ApiErrorKind.sessionExpired,
        code: 'NO_ACTIVE_STUDENT',
        message: 'Sign in to load academic records.',
      );
    }

    final cache = _ref.read(sessionCacheProvider);
    final db = _ref.read(appDatabaseProvider);
    final prefs = _ref.read(settingsControllerProvider);

    // 1. Fresh in-memory session cache check
    if (!forceRefresh) {
      final mem = cache.get<T>(studentId, cacheKey);
      if (mem != null && mem.isFresh(module)) {
        return SyncedData<T>(
          value: mem.data,
          syncedAtMs: mem.syncedAtMs,
          isFromOfflineCache: mem.fromOfflineCache,
          isStale: false,
        );
      }
    }

    // 2. Offline or session-paused mode: serve encrypted Drift cache immediately without redirecting.
    if (session.isOfflineMode || session.isReauthRequired) {
      if (module.persistable && prefs.offlineModeEnabled) {
        final stored = await db.readAcademicRecord(studentId, cacheKey);
        if (stored != null) {
          final parsed = parse(stored.payload);
          cache.put<T>(studentId, cacheKey, parsed,
              fromOfflineCache: true, syncedAtMs: stored.syncedAtMs);
          return SyncedData<T>(
            value: parsed,
            syncedAtMs: stored.syncedAtMs,
            isFromOfflineCache: true,
            isStale: true,
          );
        }
      }
      if (session.isOfflineMode) {
        throw const ApiException(
          kind: ApiErrorKind.networkDnsOrOffline,
          code: 'NO_OFFLINE_SNAPSHOT',
          message: 'No cached snapshot saved for this section yet. Sync online once first.',
        );
      }
    }

    // 3. Deduplicated live network fetch (bypass prior in-flight if explicitly force-refreshing)
    try {
      return await cache.dedupe<SyncedData<T>>(studentId, cacheKey, () async {
        final json = await fetchRemoteJson(cancelToken);
        final parsed = parse(json);
        final nowMs = DateTime.now().millisecondsSinceEpoch;
        final currentActive = _ref.read(authControllerProvider).activeStudentId;
        if (currentActive == studentId) {
          cache.put<T>(studentId, cacheKey, parsed,
              fromOfflineCache: false, syncedAtMs: nowMs);

          if (module.persistable && prefs.offlineModeEnabled) {
            unawaited(
              db.upsertAcademicRecord(
                studentId: studentId,
                moduleKey: cacheKey,
                payload: json,
                syncedAtMs: nowMs,
              ),
            );
          }
        }
        return SyncedData<T>(
          value: parsed,
          syncedAtMs: nowMs,
          isFromOfflineCache: false,
          isStale: false,
        );
      }, bypassExisting: forceRefresh);
    } on ApiException catch (e) {
      if (e.triggersLogout) {
        // Trigger single Quick Verification flow while still preserving valid cached snapshot if available.
        unawaited(_ref.read(authControllerProvider.notifier).handleSessionExpired(e.message));
        if (module.persistable && prefs.offlineModeEnabled) {
          final stored = await db.readAcademicRecord(studentId, cacheKey);
          if (stored != null) {
            final parsed = parse(stored.payload);
            cache.put<T>(studentId, cacheKey, parsed,
                fromOfflineCache: true, syncedAtMs: stored.syncedAtMs);
            return SyncedData<T>(
              value: parsed,
              syncedAtMs: stored.syncedAtMs,
              isFromOfflineCache: true,
              isStale: true,
            );
          }
        }
        rethrow;
      }
      // Graceful offline fallback on connectivity/timeout/5xx for eligible cached records
      if (module.persistable && prefs.offlineModeEnabled && (e.isConnectivityIssue || (e.statusCode ?? 0) >= 500 || e.kind == ApiErrorKind.rateLimited)) {
        final stored = await db.readAcademicRecord(studentId, cacheKey);
        if (stored != null) {
          final parsed = parse(stored.payload);
          cache.put<T>(studentId, cacheKey, parsed,
              fromOfflineCache: true, syncedAtMs: stored.syncedAtMs);
          return SyncedData<T>(
            value: parsed,
            syncedAtMs: stored.syncedAtMs,
            isFromOfflineCache: true,
            isStale: true,
          );
        }
      }
      rethrow;
    }
  }
}
