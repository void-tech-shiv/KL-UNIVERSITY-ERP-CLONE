import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/providers/core_providers.dart';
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
    state = state.copyWith(loading: true, clearError: true);
    try {
      InternalMarksTermsResponse? terms = state.terms;
      if (terms == null || forceRefresh) {
        final tRes = await repo.fetchTerms(forceRefresh: forceRefresh);
        terms = tRes.value;
      }

      final prefs = _ref.read(settingsControllerProvider);
      var targetYear = year ?? state.selectedYear;
      if (targetYear.isEmpty && prefs.currentYear.isNotEmpty) {
        targetYear = terms.years
                .where((y) => y.label == prefs.currentYear || y.value == prefs.currentYear)
                .map((y) => y.value)
                .firstOrNull ??
            '';
      }
      if (targetYear.isEmpty && terms.years.isNotEmpty) {
        targetYear = terms.years.first.value;
      }

      var targetSem = semester ?? state.selectedSemester;
      if (targetSem.isEmpty && prefs.currentSemester.isNotEmpty) {
        targetSem = terms.semesters
                .where((s) =>
                    s.label.toLowerCase() == prefs.currentSemester.toLowerCase() ||
                    s.value == prefs.currentSemester)
                .map((s) => s.value)
                .firstOrNull ??
            '';
      }
      if (targetSem.isEmpty && terms.semesters.isNotEmpty) {
        targetSem = terms.semesters.first.value;
      }

      final res = await repo.fetchMarks(
        year: targetYear,
        semester: targetSem,
        forceRefresh: forceRefresh,
      );

      state = state.copyWith(
        loading: false,
        terms: terms,
        selectedYear: targetYear,
        selectedSemester: targetSem,
        report: res.value,
        syncedAtMs: res.syncedAtMs,
        isOfflineStale: res.isStale,
      );
    } catch (e) {
      state = state.copyWith(loading: false, error: e);
    }
  }

  Future<void> loadDetailsForCourse(InternalMarksCourse course) async {
    final repo = _ref.read(internalMarksRepositoryProvider);
    final tokensToFetch = course.components
        .where((c) =>
            !c.hasMarks &&
            c.hasDetailLink &&
            (c.detailToken ?? '').isNotEmpty &&
            !state.detailsByToken.containsKey(c.detailToken!) &&
            !state.loadingTokens.contains(c.detailToken!))
        .map((c) => c.detailToken!)
        .toList();

    if (tokensToFetch.isEmpty) return;

    state = state.copyWith(
      loadingTokens: {...state.loadingTokens, ...tokensToFetch},
    );

    final nextDetails = Map<String, AssessmentDetail>.from(state.detailsByToken);
    final nextLoading = Set<String>.from(state.loadingTokens);

    for (final token in tokensToFetch) {
      try {
        final detail = await repo.fetchComponentDetail(token);
        nextDetails[token] = detail;
      } catch (_) {
        nextDetails[token] = AssessmentDetail(
          detailState: 'unavailable',
          courseCode: course.courseCode,
          componentName: '',
          statusMessage: 'Marks unavailable',
        );
      } finally {
        nextLoading.remove(token);
      }
    }

    state = state.copyWith(
      detailsByToken: nextDetails,
      loadingTokens: nextLoading,
    );
  }

  void setSearch(String q) => state = state.copyWith(search: q);
}

final internalMarksControllerProvider =
    StateNotifierProvider<InternalMarksController, InternalMarksState>((ref) {
  ref.watch(authControllerProvider.select((s) => s.activeStudentId));
  return InternalMarksController(ref);
});
