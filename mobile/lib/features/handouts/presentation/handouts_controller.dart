import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/cached_repository_mixin.dart';
import '../../../core/providers/core_providers.dart';
import '../../academic_session/presentation/academic_session_controller.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../settings/presentation/settings_controller.dart';
import '../../timetable/presentation/timetable_controller.dart';
import '../data/handouts_repository.dart';
import '../domain/handout_models.dart';

final handoutsRepositoryProvider = Provider<HandoutsRepository>((ref) {
  return HandoutsRepository(
    ref.watch(apiClientProvider),
    ref.watch(cachedLoaderProvider),
  );
});

class HandoutsState {
  const HandoutsState({
    this.loading = false,
    this.list,
    this.selectedYear = '',
    this.selectedSemester = '',
    this.search = '',
    this.loadingDetail = false,
    this.detail,
    this.detailError,
    this.syncedAtMs,
    this.isOfflineStale = false,
    this.error,
  });

  final bool loading;
  final HandoutsListResponse? list;
  final String selectedYear;
  final String selectedSemester;
  final String search;
  final bool loadingDetail;
  final HandoutDetail? detail;
  final Object? detailError;
  final int? syncedAtMs;
  final bool isOfflineStale;
  final Object? error;

  HandoutsState copyWith({
    bool? loading,
    HandoutsListResponse? list,
    String? selectedYear,
    String? selectedSemester,
    String? search,
    bool? loadingDetail,
    HandoutDetail? detail,
    Object? detailError,
    int? syncedAtMs,
    bool? isOfflineStale,
    Object? error,
    bool clearError = false,
    bool clearDetail = false,
  }) {
    return HandoutsState(
      loading: loading ?? this.loading,
      list: list ?? this.list,
      selectedYear: selectedYear ?? this.selectedYear,
      selectedSemester: selectedSemester ?? this.selectedSemester,
      search: search ?? this.search,
      loadingDetail: loadingDetail ?? this.loadingDetail,
      detail: clearDetail ? null : (detail ?? this.detail),
      detailError: clearDetail ? null : (detailError ?? this.detailError),
      syncedAtMs: syncedAtMs ?? this.syncedAtMs,
      isOfflineStale: isOfflineStale ?? this.isOfflineStale,
      error: clearError ? null : (error ?? this.error),
    );
  }
}

class HandoutsController extends StateNotifier<HandoutsState> {
  HandoutsController(this._ref) : super(const HandoutsState());

  final Ref _ref;
  bool _initialized = false;
  CancelToken? _listToken;
  CancelToken? _detailToken;

  @override
  void dispose() {
    _listToken?.cancel();
    _detailToken?.cancel();
    super.dispose();
  }

  Future<void> ensureLoaded({bool forceRefresh = false}) async {
    if (_initialized && !forceRefresh && state.list != null) return;
    _initialized = true;
    await load(forceRefresh: forceRefresh);
  }

  Future<void> load({
    String? year,
    String? semester,
    bool forceRefresh = false,
  }) async {
    final repo = _ref.read(handoutsRepositoryProvider);
    _listToken?.cancel();
    final token = CancelToken();
    _listToken = token;

    state = state.copyWith(loading: true, clearError: true);
    try {
      final prefs = _ref.read(settingsControllerProvider);
      final resolved = _ref.read(academicSessionProvider);

      var targetYear = year ?? state.selectedYear;
      if (targetYear.isEmpty && !prefs.academicSessionAuto && prefs.currentYear.isNotEmpty) {
        targetYear = prefs.currentYear;
      } else if (targetYear.isEmpty && resolved != null) {
        targetYear = resolved.academicYear;
      }

      var targetSem = semester ?? state.selectedSemester;
      if (targetSem.isEmpty && !prefs.academicSessionAuto && prefs.currentSemester.isNotEmpty) {
        targetSem = prefs.currentSemester;
      } else if (targetSem.isEmpty && resolved != null) {
        targetSem = resolved.erpSemesterCandidates.firstOrNull ?? resolved.termLabel;
      }

      final res = await repo.fetchList(
        year: targetYear,
        semester: targetSem,
        forceRefresh: forceRefresh,
        cancelToken: token,
      );
      if (!mounted || token.isCancelled || _listToken != token) return;

      _ref.read(academicSessionProvider.notifier).registerErpTermOptions(
            years: res.value.years.map((y) => y.label).toList(growable: false),
            semesters: res.value.semesters.map((s) => s.label).toList(growable: false),
          );

      final matchedYearVal = res.value.years
              .where((y) => y.label == res.value.academicYear || y.value == targetYear)
              .map((y) => y.value)
              .firstOrNull ??
          (res.value.years.firstOrNull?.value ?? targetYear);
      final matchedSemVal = res.value.semesters
              .where((s) =>
                  s.label.toLowerCase() == res.value.semester.toLowerCase() ||
                  s.value == targetSem)
              .map((s) => s.value)
              .firstOrNull ??
          (res.value.semesters.firstOrNull?.value ?? targetSem);

      state = state.copyWith(
        loading: false,
        list: res.value,
        selectedYear: matchedYearVal,
        selectedSemester: matchedSemVal,
        syncedAtMs: res.syncedAtMs,
        isOfflineStale: res.isStale,
      );
    } catch (e) {
      if (!mounted || token.isCancelled || _listToken != token) return;
      if (e is ApiException && e.kind == ApiErrorKind.cancelled) return;
      if (e is ApiException && e.triggersLogout) {
        await _ref.read(authControllerProvider.notifier).handleSessionExpired(e.message);
        return;
      }
      state = state.copyWith(loading: false, error: e);
    }
  }

  Future<void> openCourseDetail(
    HandoutCourseItem course, {
    bool forceRefresh = false,
  }) async {
    final repo = _ref.read(handoutsRepositoryProvider);
    _detailToken?.cancel();
    final cancel = CancelToken();
    _detailToken = cancel;

    state = state.copyWith(loadingDetail: true, clearDetail: true);
    try {
      final tok = course.detailToken;
      if (tok == null || tok.isEmpty) {
        throw ApiException(
          kind: ApiErrorKind.serverError,
          message: 'No handout detail link is available for this course.',
          statusCode: 404,
        );
      }

      SyncedData<HandoutDetail> res;
      try {
        res = await repo.fetchDetail(tok, forceRefresh: forceRefresh, cancelToken: cancel);
      } on ApiException catch (e) {
        if (e.triggersLogout || e.kind == ApiErrorKind.cancelled) rethrow;
        final retryable = e.statusCode == 400 || e.statusCode == 404 || e.statusCode == 409;
        if (!retryable) rethrow;

        final freshListRes = await repo.fetchList(
          year: state.selectedYear,
          semester: state.selectedSemester,
          forceRefresh: true,
          cancelToken: cancel,
        );
        final freshCourse = freshListRes.value.courses
            .where((c) => c.courseCode.toUpperCase() == course.courseCode.toUpperCase())
            .firstOrNull;
        final freshTok = freshCourse?.detailToken;
        if (freshTok == null || freshTok.isEmpty) rethrow;
        if (mounted) state = state.copyWith(list: freshListRes.value);
        res = await repo.fetchDetail(freshTok, forceRefresh: true, cancelToken: cancel);
      }

      if (!mounted || cancel.isCancelled || _detailToken != cancel) return;
      state = state.copyWith(loadingDetail: false, detail: res.value);
    } catch (e) {
      if (!mounted || cancel.isCancelled || _detailToken != cancel) return;
      if (e is ApiException && e.kind == ApiErrorKind.cancelled) return;
      if (e is ApiException && e.triggersLogout) {
        await _ref.read(authControllerProvider.notifier).handleSessionExpired(e.message);
        return;
      }
      state = state.copyWith(loadingDetail: false, detailError: e);
    }
  }

  void setSearch(String q) => state = state.copyWith(search: q);
}

final handoutsControllerProvider =
    StateNotifierProvider<HandoutsController, HandoutsState>((ref) {
  ref.watch(authControllerProvider.select((s) => s.activeStudentId));
  return HandoutsController(ref);
});
