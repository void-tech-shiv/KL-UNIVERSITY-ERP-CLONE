import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/scheduling_engine.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/cached_repository_mixin.dart';
import '../../../core/network/session_cache.dart';
import '../../../core/providers/core_providers.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../timetable/presentation/timetable_controller.dart';
import '../domain/seating_models.dart';

enum SeatingFilter { all, today, upcoming, past }

class SeatingRepository {
  SeatingRepository(this._api, this._loader);
  final AttendlyApiClient _api;
  final CachedErpLoader _loader;

  Future<SyncedData<SeatingReport>> fetchSeating({
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) {
    return _loader.load<SeatingReport>(
      module: CacheModule.seating,
      cacheKey: 'seating',
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) =>
          _api.getJson('/api/erp/seating', cancelToken: token),
      parse: SeatingReport.fromJson,
    );
  }
}

final seatingRepositoryProvider = Provider<SeatingRepository>((ref) {
  return SeatingRepository(
    ref.watch(apiClientProvider),
    ref.watch(cachedLoaderProvider),
  );
});

class SeatingState {
  const SeatingState({
    this.loading = false,
    this.report,
    this.filter = SeatingFilter.all,
    this.search = '',
    this.syncedAtMs,
    this.isOfflineStale = false,
    this.error,
  });

  final bool loading;
  final SeatingReport? report;
  final SeatingFilter filter;
  final String search;
  final int? syncedAtMs;
  final bool isOfflineStale;
  final Object? error;

  SeatingState copyWith({
    bool? loading,
    SeatingReport? report,
    SeatingFilter? filter,
    String? search,
    int? syncedAtMs,
    bool? isOfflineStale,
    Object? error,
    bool clearError = false,
  }) {
    return SeatingState(
      loading: loading ?? this.loading,
      report: report ?? this.report,
      filter: filter ?? this.filter,
      search: search ?? this.search,
      syncedAtMs: syncedAtMs ?? this.syncedAtMs,
      isOfflineStale: isOfflineStale ?? this.isOfflineStale,
      error: clearError ? null : (error ?? this.error),
    );
  }
}

class SeatingController extends StateNotifier<SeatingState> {
  SeatingController(this._ref) : super(const SeatingState());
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
          .read(seatingRepositoryProvider)
          .fetchSeating(forceRefresh: forceRefresh);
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

  void setFilter(SeatingFilter f) => state = state.copyWith(filter: f);
  void setSearch(String q) => state = state.copyWith(search: q);

  static ({int today, int upcoming, int past, int total, SeatRecord? nearest})
      summarize(List<SeatRecord> records) {
    var today = 0;
    var upcoming = 0;
    var past = 0;
    SeatRecord? nearest;

    for (final r in records) {
      if (r.cancelled) continue;
      final cat = r.dateCategory;
      if (cat == ExamDateCategory.today) {
        today++;
        nearest ??= r;
      } else if (cat == ExamDateCategory.upcoming) {
        upcoming++;
        if (nearest == null || nearest.dateCategory != ExamDateCategory.today) {
          nearest ??= r;
        }
      } else if (cat == ExamDateCategory.past) {
        past++;
      }
    }
    return (
      today: today,
      upcoming: upcoming,
      past: past,
      total: records.length,
      nearest: nearest,
    );
  }
}

final seatingControllerProvider =
    StateNotifierProvider<SeatingController, SeatingState>((ref) {
  ref.watch(authControllerProvider.select((s) => s.activeStudentId));
  return SeatingController(ref);
});
