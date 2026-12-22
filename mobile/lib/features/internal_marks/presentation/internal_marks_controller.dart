import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/academic_session_engine.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import '../../academic_session/presentation/academic_session_controller.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../settings/presentation/settings_controller.dart';
import '../../timetable/presentation/timetable_controller.dart';
import '../data/internal_marks_repository.dart';
import '../domain/internal_marks_models.dart';

final internalMarksRepositoryProvider = Provider<InternalMarksRepository>((ref) {
  return InternalMarksRepository(
    ref.watch(apiClientProvider),
    ref.watch(cachedLoaderProvider),
  );
});

class InternalMarksState {
  const InternalMarksState({
    this.loading = false,
    this.terms,
    this.selectedYear = '',
    this.selectedSemester = '',
    this.search = '',
    this.report,
    this.detailsByToken = const {},
    this.loadingTokens = const {},
    this.failedTokens = const {},
    this.errorCodesByToken = const {},
    this.syncedAtMs,
    this.isOfflineStale = false,
    this.error,
  });

  final bool loading;
  final InternalMarksTermsResponse? terms;
  final String selectedYear;
  final String selectedSemester;
  final String search;
  final InternalMarksReport? report;
  final Map<String, AssessmentDetail> detailsByToken;
  final Set<String> loadingTokens;
  final Set<String> failedTokens;
  final Map<String, String> errorCodesByToken;
  final int? syncedAtMs;
  final bool isOfflineStale;
  final Object? error;

  InternalMarksState copyWith({
    bool? loading,
    InternalMarksTermsResponse? terms,
    String? selectedYear,
    String? selectedSemester,
    String? search,
    InternalMarksReport? report,
    Map<String, AssessmentDetail>? detailsByToken,
    Set<String>? loadingTokens,
    Set<String>? failedTokens,
    Map<String, String>? errorCodesByToken,
    int? syncedAtMs,
    bool? isOfflineStale,
    Object? error,
    bool clearError = false,
  }) {
    return InternalMarksState(
      loading: loading ?? this.loading,
      terms: terms ?? this.terms,
      selectedYear: selectedYear ?? this.selectedYear,
      selectedSemester: selectedSemester ?? this.selectedSemester,
      search: search ?? this.search,
      report: report ?? this.report,
      detailsByToken: detailsByToken ?? this.detailsByToken,
      loadingTokens: loadingTokens ?? this.loadingTokens,
      failedTokens: failedTokens ?? this.failedTokens,
      errorCodesByToken: errorCodesByToken ?? this.errorCodesByToken,
      syncedAtMs: syncedAtMs ?? this.syncedAtMs,
      isOfflineStale: isOfflineStale ?? this.isOfflineStale,
      error: clearError ? null : (error ?? this.error),
    );
  }
}

class InternalMarksController extends StateNotifier<InternalMarksState> {
  InternalMarksController(this._ref) : super(const InternalMarksState());

  final Ref _ref;
  bool _initialized = false;
  CancelToken? _loadCancelToken;

  @override
  void dispose() {
    _loadCancelToken?.cancel();
    super.dispose();
  }

  Future<void> ensureLoaded({bool forceRefresh = false}) async {
    if (_initialized && !forceRefresh && state.report != null) return;
    _initialized = true;
    await load(forceRefresh: forceRefresh);
  }

  Future<void> load({
    String? year,
    String? semester,
    bool forceRefresh = false,
  }) async {
    final repo = _ref.read(internalMarksRepositoryProvider);
    _loadCancelToken?.cancel();
    final token = CancelToken();
    _loadCancelToken = token;
    state = state.copyWith(loading: true, clearError: true);
    try {
      InternalMarksTermsResponse? terms = state.terms;
      if (terms == null || forceRefresh) {
        final tRes = await repo.fetchTerms(
          forceRefresh: forceRefresh,
          cancelToken: token,
        );
        if (!mounted || token.isCancelled || _loadCancelToken != token) return;
        terms = tRes.value;
      }

      final prefs = _ref.read(settingsControllerProvider);
      final sessionCtrl = _ref.read(academicSessionProvider.notifier);
      sessionCtrl.registerErpTermOptions(
        years: terms.years.map((y) => y.label).toList(growable: false),
        semesters: terms.semesters.map((s) => s.label).toList(growable: false),
      );
      final resolved = _ref.read(academicSessionProvider);

      var targetYear = year ?? state.selectedYear;
      if (targetYear.isEmpty && !prefs.academicSessionAuto && prefs.currentYear.isNotEmpty) {
        targetYear = terms.years
                .where((y) => y.label == prefs.currentYear || y.value == prefs.currentYear)
                .map((y) => y.value)
                .firstOrNull ??
            '';
      }
      if (targetYear.isEmpty && resolved != null) {
        final matchedYear = SmartAcademicSessionService.matchVerifiedErpYear(
          academicYear: resolved.academicYear,
          availableErpYears: terms.years.map((y) => y.label).toList(growable: false),
        );
        if (matchedYear != null) {
          targetYear = terms.years
                  .where((y) => y.label == matchedYear)
                  .map((y) => y.value)
                  .firstOrNull ??
              '';
        }
      }
      if (targetYear.isEmpty && terms.years.isNotEmpty) {
        targetYear = terms.years.first.value;
      }

      var targetSem = semester ?? state.selectedSemester;
      if (targetSem.isEmpty && !prefs.academicSessionAuto && prefs.currentSemester.isNotEmpty) {
        targetSem = terms.semesters
                .where((s) =>
                    s.label.toLowerCase() == prefs.currentSemester.toLowerCase() ||
                    s.value == prefs.currentSemester)
                .map((s) => s.value)
                .firstOrNull ??
            '';
      }
      if (targetSem.isEmpty && resolved != null) {
        final matchedSem = SmartAcademicSessionService.matchVerifiedErpSemester(
          session: resolved,
          availableErpLabels: terms.semesters.map((s) => s.label).toList(growable: false),
        );
        if (matchedSem != null) {
          targetSem = terms.semesters
                  .where((s) => s.label == matchedSem)
                  .map((s) => s.value)
                  .firstOrNull ??
              '';
        }
      }
      if (targetSem.isEmpty && terms.semesters.isNotEmpty) {
        targetSem = terms.semesters.first.value;
      }

      final res = await repo.fetchMarks(
        year: targetYear,
        semester: targetSem,
        forceRefresh: forceRefresh,
        cancelToken: token,
      );
      if (!mounted || token.isCancelled || _loadCancelToken != token) return;

      state = state.copyWith(
        loading: false,
        terms: terms,
        selectedYear: targetYear,
        selectedSemester: targetSem,
        report: res.value,
        failedTokens: const {},
        errorCodesByToken: const {},
        syncedAtMs: res.syncedAtMs,
        isOfflineStale: res.isStale,
      );
    } catch (e) {
      if (!mounted || token.isCancelled || _loadCancelToken != token) return;
      if (e is ApiException && e.kind == ApiErrorKind.cancelled) return;
      state = state.copyWith(loading: false, error: e);
    }
  }

  Future<InternalMarksReport?>? _parentRefreshInFlight;

  Future<InternalMarksReport?> _refreshParentOnce() {
    if (_parentRefreshInFlight != null) return _parentRefreshInFlight!;
    final future = () async {
      try {
        final res = await _ref.read(internalMarksRepositoryProvider).fetchMarks(
              year: state.selectedYear,
              semester: state.selectedSemester,
              forceRefresh: true,
            );
        if (mounted) {
          state = state.copyWith(
            report: res.value,
            syncedAtMs: res.syncedAtMs,
            isOfflineStale: res.isStale,
          );
        }
        return res.value;
      } catch (_) {
        return null;
      } finally {
        _parentRefreshInFlight = null;
      }
    }();
    _parentRefreshInFlight = future;
    return future;
  }

  Future<void> loadDetailsForCourse(
    InternalMarksCourse course, {
    bool includeFailed = false,
  }) async {
    final repo = _ref.read(internalMarksRepositoryProvider);
    final targets = course.components
        .where((c) =>
            !c.hasMarks &&
            c.hasDetailLink &&
            (c.detailToken ?? '').isNotEmpty &&
            !state.detailsByToken.containsKey(c.detailToken!) &&
            !state.loadingTokens.contains(c.detailToken!) &&
            (includeFailed || !state.failedTokens.contains(c.detailToken!)))
        .toList();

    if (targets.isEmpty) return;

    final tokens = targets.map((c) => c.detailToken!).toList();
    state = state.copyWith(
      loadingTokens: {...state.loadingTokens, ...tokens},
      failedTokens: includeFailed
          ? state.failedTokens.difference(tokens.toSet())
          : state.failedTokens,
      errorCodesByToken: includeFailed
          ? (Map<String, String>.from(state.errorCodesByToken)
            ..removeWhere((k, _) => tokens.contains(k)))
          : state.errorCodesByToken,
    );

    final queue = List<EvaluationComponent>.from(targets);
    final workerCount = queue.length < 2 ? queue.length : 2;

    Future<void> worker() async {
      while (mounted && queue.isNotEmpty) {
        final comp = queue.removeAt(0);
        final tok = comp.detailToken!;
        final stableCacheKey =
            '${state.selectedYear}:${state.selectedSemester}:${course.courseCode}:${comp.componentName}';
        try {
          AssessmentDetail detail;
          try {
            detail = await repo.fetchComponentDetail(tok, cacheKey: stableCacheKey);
          } on ApiException catch (e) {
            if (e.triggersLogout) rethrow;
            final retryable = e.code != 'IM_DETAIL_MISSING' &&
                e.code != 'IM_FORBIDDEN' &&
                (e.statusCode == 400 ||
                    e.statusCode == 404 ||
                    e.statusCode == 409);
            if (!retryable) rethrow;
            final freshReport = await _refreshParentOnce();
            final freshComp = freshReport?.courses
                .where((c) => c.courseCode.toUpperCase() == course.courseCode.toUpperCase())
                .expand((c) => c.components)
                .where((c) => c.componentName.toLowerCase() == comp.componentName.toLowerCase())
                .firstOrNull;
            final freshTok = freshComp?.detailToken;
            if (freshTok == null || freshTok.isEmpty) rethrow;
            detail = await repo.fetchComponentDetail(freshTok, cacheKey: stableCacheKey);
            if (!mounted) return;
            final nextDetails = Map<String, AssessmentDetail>.from(state.detailsByToken)
              ..[tok] = detail
              ..[freshTok] = detail;
            final nextLoading = Set<String>.from(state.loadingTokens)..remove(tok);
            final nextFailed = Set<String>.from(state.failedTokens)
              ..remove(tok)
              ..remove(freshTok);
            final nextErrs = Map<String, String>.from(state.errorCodesByToken)
              ..remove(tok)
              ..remove(freshTok);
            state = state.copyWith(
              detailsByToken: nextDetails,
              loadingTokens: nextLoading,
              failedTokens: nextFailed,
              errorCodesByToken: nextErrs,
            );
            continue;
          }
          if (!mounted) return;
          final nextDetails = Map<String, AssessmentDetail>.from(state.detailsByToken)
            ..[tok] = detail;
          final nextLoading = Set<String>.from(state.loadingTokens)..remove(tok);
          final nextFailed = Set<String>.from(state.failedTokens)..remove(tok);
          final nextErrs = Map<String, String>.from(state.errorCodesByToken)..remove(tok);
          state = state.copyWith(
            detailsByToken: nextDetails,
            loadingTokens: nextLoading,
            failedTokens: nextFailed,
            errorCodesByToken: nextErrs,
          );
        } catch (e) {
          if (e is ApiException && e.triggersLogout) {
            await _ref
                .read(authControllerProvider.notifier)
                .handleSessionExpired(e.message);
            break;
          }
          if (!mounted) return;
          final nextLoading = Set<String>.from(state.loadingTokens)..remove(tok);
          final nextFailed = Set<String>.from(state.failedTokens)..add(tok);
          final nextErrs = Map<String, String>.from(state.errorCodesByToken)
            ..[tok] = e is ApiException
                ? (e.code ?? 'HTTP_${e.statusCode ?? 0}')
                : 'RETRIEVAL_ERROR';
          state = state.copyWith(
            loadingTokens: nextLoading,
            failedTokens: nextFailed,
            errorCodesByToken: nextErrs,
          );
        }
      }
    }

    await Future.wait(List.generate(workerCount, (_) => worker()));
  }

  Future<void> retryComponentDetail(
    InternalMarksCourse course,
    EvaluationComponent component,
  ) async {
    var targetComp = component;
    var tok = targetComp.detailToken;
    if (tok == null || tok.isEmpty) {
      final freshReport = await _refreshParentOnce();
      targetComp = freshReport?.courses
              .where((c) => c.courseCode.toUpperCase() == course.courseCode.toUpperCase())
              .expand((c) => c.components)
              .where((c) => c.componentName.toLowerCase() == component.componentName.toLowerCase())
              .firstOrNull ??
          component;
      tok = targetComp.detailToken;
      if (tok == null || tok.isEmpty) return;
    }
    final nextFailed = Set<String>.from(state.failedTokens)..remove(tok);
    final nextDetails = Map<String, AssessmentDetail>.from(state.detailsByToken)..remove(tok);
    state = state.copyWith(failedTokens: nextFailed, detailsByToken: nextDetails);
    await loadDetailsForCourse(course, includeFailed: true);
  }

  Future<void> applyGlobalAcademicSession() async {
    final terms = state.terms;
    final resolved = _ref.read(academicSessionProvider);
    if (terms == null || resolved == null) return;
    final matchedYear = SmartAcademicSessionService.matchVerifiedErpYear(
      academicYear: resolved.academicYear,
      availableErpYears: terms.years.map((y) => y.label).toList(growable: false),
    );
    final matchedSem = SmartAcademicSessionService.matchVerifiedErpSemester(
      session: resolved,
      availableErpLabels: terms.semesters.map((s) => s.label).toList(growable: false),
    );
    final yVal = terms.years
            .where((y) => y.label == matchedYear)
            .map((y) => y.value)
            .firstOrNull ??
        terms.years.firstOrNull?.value;
    final sVal = terms.semesters
            .where((s) => s.label == matchedSem)
            .map((s) => s.value)
            .firstOrNull ??
        terms.semesters.firstOrNull?.value;
    if (yVal == null || sVal == null) return;
    if (yVal == state.selectedYear && sVal == state.selectedSemester) return;
    await load(year: yVal, semester: sVal);
  }

  void setSearch(String q) => state = state.copyWith(search: q);
}

final internalMarksControllerProvider =
    StateNotifierProvider<InternalMarksController, InternalMarksState>((ref) {
  ref.watch(authControllerProvider.select((s) => s.activeStudentId));
  return InternalMarksController(ref);
});
