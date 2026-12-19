import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/cached_repository_mixin.dart';
import '../../../core/network/session_cache.dart';
import '../../../core/providers/core_providers.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../timetable/presentation/timetable_controller.dart';
import '../domain/cgpa_models.dart';

class CgpaRepository {
  CgpaRepository(this._api, this._loader);
  final AttendlyApiClient _api;
  final CachedErpLoader _loader;

  Future<SyncedData<CgpaReport>> fetchCgpa({
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) {
    return _loader.load<CgpaReport>(
      module: CacheModule.cgpa,
      cacheKey: 'cgpa',
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) => _api.getJson('/api/erp/cgpa', cancelToken: token),
      parse: CgpaReport.fromJson,
    );
  }
}

final cgpaRepositoryProvider = Provider<CgpaRepository>((ref) {
  return CgpaRepository(
    ref.watch(apiClientProvider),
    ref.watch(cachedLoaderProvider),
  );
});

class CgpaState {
  const CgpaState({
    this.loading = false,
    this.report,
    this.syncedAtMs,
    this.isOfflineStale = false,
    this.search = '',
    this.semesterFilter = 'ALL',
    this.error,
  });

  final bool loading;
  final CgpaReport? report;
  final int? syncedAtMs;
  final bool isOfflineStale;
  final String search;
  final String semesterFilter;
  final Object? error;

  CgpaState copyWith({
    bool? loading,
    CgpaReport? report,
    int? syncedAtMs,
    bool? isOfflineStale,
    String? search,
    String? semesterFilter,
    Object? error,
    bool clearError = false,
  }) {
    return CgpaState(
      loading: loading ?? this.loading,
      report: report ?? this.report,
      syncedAtMs: syncedAtMs ?? this.syncedAtMs,
      isOfflineStale: isOfflineStale ?? this.isOfflineStale,
      search: search ?? this.search,
      semesterFilter: semesterFilter ?? this.semesterFilter,
      error: clearError ? null : (error ?? this.error),
    );
  }
}

class CgpaController extends StateNotifier<CgpaState> {
  CgpaController(this._ref) : super(const CgpaState());
  final Ref _ref;
  bool _initialized = false;

  Future<void> ensureLoaded({bool forceRefresh = false}) async {
    if (_initialized && !forceRefresh && state.report != null) return;
    _initialized = true;
    await load(forceRefresh: forceRefresh);
  }

  Future<void> load({bool forceRefresh = false}) async {
    state = state.copyWith(loading: true, clearError: true);
    try {
      final res = await _ref
          .read(cgpaRepositoryProvider)
          .fetchCgpa(forceRefresh: forceRefresh);
      if (!mounted) return;
      state = state.copyWith(
        loading: false,
        report: res.value,
        syncedAtMs: res.syncedAtMs,
        isOfflineStale: res.isStale,
      );
    } catch (e) {
      if (!mounted) return;
      state = state.copyWith(loading: false, error: e);
    }
  }

  void setSearch(String q) => state = state.copyWith(search: q);
  void setSemesterFilter(String f) => state = state.copyWith(semesterFilter: f);
}

final cgpaControllerProvider =
    StateNotifierProvider<CgpaController, CgpaState>((ref) {
  ref.watch(authControllerProvider.select((s) => s.activeStudentId));
  return CgpaController(ref);
});
