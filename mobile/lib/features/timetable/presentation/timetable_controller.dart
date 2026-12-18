import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/ist_clock.dart';
import '../../../core/network/cached_repository_mixin.dart';
import '../../../core/providers/core_providers.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../settings/presentation/settings_controller.dart';
import '../data/timetable_repository.dart';
import '../domain/timetable_models.dart';

final cachedLoaderProvider = Provider<CachedErpLoader>((ref) {
  return CachedErpLoader(ref);
});

final timetableRepositoryProvider = Provider<TimetableRepository>((ref) {
  return TimetableRepository(
    ref.watch(apiClientProvider),
    ref.watch(cachedLoaderProvider),
  );
});

class TimetableState {
  const TimetableState({
    this.loadingTerms = false,
    this.loadingReport = false,
    this.terms,
    this.selectedYearValue = '',
    this.selectedSemesterValue = '',
    this.selectedDay = 'TODAY',
    this.report,
    this.syncedAtMs,
    this.isOfflineStale = false,
    this.error,
  });

  final bool loadingTerms;
  final bool loadingReport;
  final TimetableTerms? terms;
  final String selectedYearValue;
  final String selectedSemesterValue;
  final String selectedDay;
  final TimetableReport? report;
  final int? syncedAtMs;
  final bool isOfflineStale;
  final Object? error;

  bool get isBusy => loadingTerms || loadingReport;

  TimetableState copyWith({
    bool? loadingTerms,
    bool? loadingReport,
    TimetableTerms? terms,
    String? selectedYearValue,
    String? selectedSemesterValue,
    String? selectedDay,
    TimetableReport? report,
    int? syncedAtMs,
    bool? isOfflineStale,
    Object? error,
    bool clearError = false,
  }) {
    return TimetableState(
      loadingTerms: loadingTerms ?? this.loadingTerms,
      loadingReport: loadingReport ?? this.loadingReport,
      terms: terms ?? this.terms,
      selectedYearValue: selectedYearValue ?? this.selectedYearValue,
      selectedSemesterValue: selectedSemesterValue ?? this.selectedSemesterValue,
      selectedDay: selectedDay ?? this.selectedDay,
      report: report ?? this.report,
      syncedAtMs: syncedAtMs ?? this.syncedAtMs,
      isOfflineStale: isOfflineStale ?? this.isOfflineStale,
      error: clearError ? null : (error ?? this.error),
    );
  }
}

class TimetableController extends StateNotifier<TimetableState> {
  TimetableController(this._ref) : super(const TimetableState());

  final Ref _ref;
  bool _initialized = false;

  Future<void> ensureLoaded({bool forceRefresh = false}) async {
    if (_initialized && !forceRefresh && state.report != null) return;
    _initialized = true;
    await loadTermsAndReport(forceRefresh: forceRefresh);
  }

  Future<void> loadTermsAndReport({bool forceRefresh = false}) async {
    final repo = _ref.read(timetableRepositoryProvider);
    state = state.copyWith(loadingTerms: true, clearError: true);
    try {
      final termsResult = await repo.fetchTerms(forceRefresh: forceRefresh);
      final terms = termsResult.value;
      final prefs = _ref.read(settingsControllerProvider);

      var yearVal = state.selectedYearValue;
      if (yearVal.isEmpty && prefs.currentYear.isNotEmpty) {
        yearVal = terms.years
                .where((y) => y.label == prefs.currentYear)
                .map((y) => y.value)
                .firstOrNull ??
            '';
      }
      if (yearVal.isEmpty && terms.years.isNotEmpty) {
        yearVal = terms.years.first.value;
      }

      var semVal = state.selectedSemesterValue;
      if (semVal.isEmpty && prefs.currentSemester.isNotEmpty) {
        semVal = terms.semesters
                .where((s) => s.label.toLowerCase() == prefs.currentSemester.toLowerCase())
                .map((s) => s.value)
                .firstOrNull ??
            '';
      }
      if (semVal.isEmpty && terms.semesters.isNotEmpty) {
        semVal = terms.semesters.first.value;
      }

      state = state.copyWith(
        loadingTerms: false,
        terms: terms,
        selectedYearValue: yearVal,
        selectedSemesterValue: semVal,
      );

      if (yearVal.isNotEmpty && semVal.isNotEmpty) {
        await fetchReport(
          yearValue: yearVal,
          semesterValue: semVal,
          forceRefresh: forceRefresh,
        );
      }
    } catch (e) {
      state = state.copyWith(loadingTerms: false, error: e);
    }
  }

  Future<void> fetchReport({
    required String yearValue,
    required String semesterValue,
    bool forceRefresh = false,
  }) async {
    final repo = _ref.read(timetableRepositoryProvider);
    state = state.copyWith(
      loadingReport: true,
      selectedYearValue: yearValue,
      selectedSemesterValue: semesterValue,
      clearError: true,
    );
    try {
      final res = await repo.fetchTimetable(
        yearValue: yearValue,
        semesterValue: semesterValue,
        forceRefresh: forceRefresh,
      );
      state = state.copyWith(
        loadingReport: false,
        report: res.value,
        syncedAtMs: res.syncedAtMs,
        isOfflineStale: res.isStale,
      );
    } catch (e) {
      state = state.copyWith(loadingReport: false, error: e);
    }
  }

  void setSelectedDay(String day) {
    state = state.copyWith(selectedDay: day);
  }

  List<String> resolvedDisplayDays() {
    final r = state.report;
    if (r == null) return const [];
    if (state.selectedDay == 'ALL') return r.days;
    if (state.selectedDay == 'TODAY') {
      final today = IstClock.parts().weekdayShort;
      if (r.days.contains(today)) return [today];
      return const [];
    }
    return r.days.contains(state.selectedDay) ? [state.selectedDay] : const [];
  }
}

final timetableControllerProvider =
    StateNotifierProvider<TimetableController, TimetableState>((ref) {
  ref.watch(authControllerProvider.select((s) => s.activeStudentId));
  return TimetableController(ref);
});
