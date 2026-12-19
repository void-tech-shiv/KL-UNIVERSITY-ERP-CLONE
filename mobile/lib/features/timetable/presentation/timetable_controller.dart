import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/academic_session_engine.dart';
import '../../../core/domain/ist_clock.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/cached_repository_mixin.dart';
import '../../../core/providers/core_providers.dart';
import '../../academic_session/presentation/academic_session_controller.dart';
import '../../attendance/presentation/attendance_controller.dart';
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

  String get selectedYearLabel {
    final t = terms;
    if (t == null || selectedYearValue.isEmpty) return '';
    return t.years.where((y) => y.value == selectedYearValue).map((y) => y.label).firstOrNull ?? '';
  }

  String get selectedSemesterLabel {
    final t = terms;
    if (t == null || selectedSemesterValue.isEmpty) return '';
    return t.semesters
            .where((s) => s.value == selectedSemesterValue)
            .map((s) => s.label)
            .firstOrNull ??
        '';
  }

  TimetableState copyWith({
    bool? loadingTerms,
    bool? loadingReport,
    TimetableTerms? terms,
    String? selectedYearValue,
    String? selectedSemesterValue,
    String? selectedDay,
    TimetableReport? report,
    bool clearReport = false,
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
      report: clearReport ? null : (report ?? this.report),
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
  CancelToken? _reportCancelToken;

  @override
  void dispose() {
    _reportCancelToken?.cancel();
    super.dispose();
  }

  Future<void> ensureLoaded({bool forceRefresh = false}) async {
    if (_initialized && !forceRefresh && state.report != null) return;
    _initialized = true;
    await loadTermsAndReport(forceRefresh: forceRefresh);
  }

  String _matchOptionValue(
    List<TermOption> options,
    String label,
    String Function(String) normalize,
  ) {
    if (label.trim().isEmpty) return '';
    final key = normalize(label);
    return options.where((o) => normalize(o.label) == key).map((o) => o.value).firstOrNull ?? '';
  }

  Future<void> loadTermsAndReport({bool forceRefresh = false}) async {
    final repo = _ref.read(timetableRepositoryProvider);
    state = state.copyWith(loadingTerms: true, clearError: true);
    try {
      final termsResult = await repo.fetchTerms(forceRefresh: forceRefresh);
      if (!mounted) return;
      final terms = termsResult.value;
      final prefs = _ref.read(settingsControllerProvider);
      final att = _ref.read(attendanceControllerProvider);
      final sessionCtrl = _ref.read(academicSessionProvider.notifier);
      sessionCtrl.registerErpTermOptions(
        years: terms.years.map((y) => y.label).toList(growable: false),
        semesters: terms.semesters.map((s) => s.label).toList(growable: false),
      );
      final resolved = _ref.read(academicSessionProvider);

      var yearVal = state.selectedYearValue;
      var explicitSelection = yearVal.isNotEmpty;

      if (yearVal.isEmpty && !prefs.academicSessionAuto && prefs.currentYear.isNotEmpty) {
        yearVal = _matchOptionValue(
          terms.years,
          prefs.currentYear,
          IstClock.normalizeAcademicYearKey,
        );
        if (yearVal.isNotEmpty) explicitSelection = true;
      }
      if (yearVal.isEmpty && resolved != null) {
        final matchedLabel = SmartAcademicSessionService.matchVerifiedErpYear(
          academicYear: resolved.academicYear,
          availableErpYears: terms.years.map((y) => y.label).toList(growable: false),
        );
        if (matchedLabel != null) {
          yearVal = terms.years
                  .where((y) => y.label == matchedLabel)
                  .map((y) => y.value)
                  .firstOrNull ??
              '';
        }
      }
      if (yearVal.isEmpty && att.selectedYear.isNotEmpty) {
        yearVal = _matchOptionValue(
          terms.years,
          att.selectedYear,
          IstClock.normalizeAcademicYearKey,
        );
      }
      if (yearVal.isEmpty && terms.years.isNotEmpty) {
        final idx = IstClock.resolvePreferredAcademicYearIndex(
          terms.years.map((y) => y.label).toList(growable: false),
        );
        yearVal = idx >= 0 ? terms.years[idx].value : terms.years.first.value;
      }

      var semVal = state.selectedSemesterValue;
      if (semVal.isEmpty && !prefs.academicSessionAuto && prefs.currentSemester.isNotEmpty) {
        semVal = _matchOptionValue(
          terms.semesters,
          prefs.currentSemester,
          IstClock.normalizeSemesterKey,
        );
      }
      if (semVal.isEmpty && resolved != null) {
        final matchedSem = SmartAcademicSessionService.matchVerifiedErpSemester(
          session: resolved,
          availableErpLabels: terms.semesters.map((s) => s.label).toList(growable: false),
        );
        if (matchedSem != null) {
          semVal = terms.semesters
                  .where((s) => s.label == matchedSem)
                  .map((s) => s.value)
                  .firstOrNull ??
              '';
        }
      }
      if (semVal.isEmpty && att.selectedSemester.isNotEmpty) {
        semVal = _matchOptionValue(
          terms.semesters,
          att.selectedSemester,
          IstClock.normalizeSemesterKey,
        );
      }
      if (semVal.isEmpty && terms.semesters.isNotEmpty) {
        final idx = IstClock.resolvePreferredSemesterIndex(
          terms.semesters.map((s) => s.label).toList(growable: false),
        );
        semVal = idx >= 0 ? terms.semesters[idx].value : terms.semesters.first.value;
      }

      state = state.copyWith(
        loadingTerms: false,
        terms: terms,
        selectedYearValue: yearVal,
        selectedSemesterValue: semVal,
      );

      if (yearVal.isNotEmpty && semVal.isNotEmpty) {
        await _fetchWithFallbackIfEmpty(
          terms: terms,
          yearValue: yearVal,
          semesterValue: semVal,
          allowAlternateSemesterFallback: !explicitSelection,
          forceRefresh: forceRefresh,
        );
      }
    } catch (e) {
      if (!mounted) return;
      state = state.copyWith(loadingTerms: false, error: e);
    }
  }

  Future<void> _fetchWithFallbackIfEmpty({
    required TimetableTerms terms,
    required String yearValue,
    required String semesterValue,
    required bool allowAlternateSemesterFallback,
    required bool forceRefresh,
  }) async {
    await fetchReport(
      yearValue: yearValue,
      semesterValue: semesterValue,
      forceRefresh: forceRefresh,
    );

    // If unconfigured startup heuristic hit [TT_EMPTY_RESULT], try the other primary
    // semester (Odd <-> Even) within the same academic year once before failing.
    final err = state.error;
    if (allowAlternateSemesterFallback &&
        state.report == null &&
        err is ApiException &&
        err.message.contains('TT_EMPTY_RESULT')) {
      final currentSemLabel = terms.semesters
              .where((s) => s.value == semesterValue)
              .map((s) => s.label)
              .firstOrNull ??
          '';
      final currentKey = IstClock.normalizeSemesterKey(currentSemLabel);
      final altKey = currentKey == 'odd' ? 'even' : 'odd';
      final altSem = terms.semesters
          .where((s) => IstClock.normalizeSemesterKey(s.label) == altKey)
          .firstOrNull;
      if (altSem != null) {
        await fetchReport(
          yearValue: yearValue,
          semesterValue: altSem.value,
          forceRefresh: forceRefresh,
        );
      }
    }
  }

  Future<void> fetchReport({
    required String yearValue,
    required String semesterValue,
    bool forceRefresh = false,
  }) async {
    final repo = _ref.read(timetableRepositoryProvider);
    _reportCancelToken?.cancel();
    final token = CancelToken();
    _reportCancelToken = token;
    state = state.copyWith(
      loadingReport: true,
      selectedYearValue: yearValue,
      selectedSemesterValue: semesterValue,
      clearReport: true,
      clearError: true,
    );
    try {
      final res = await repo.fetchTimetable(
        yearValue: yearValue,
        semesterValue: semesterValue,
        forceRefresh: forceRefresh,
        cancelToken: token,
      );
      if (!mounted || token.isCancelled || _reportCancelToken != token) return;
      state = state.copyWith(
        loadingReport: false,
        report: res.value,
        syncedAtMs: res.syncedAtMs,
        isOfflineStale: res.isStale,
      );
    } catch (e) {
      if (!mounted || token.isCancelled || _reportCancelToken != token) return;
      if (e is ApiException && e.kind == ApiErrorKind.cancelled) return;
      if (e is ApiException && e.triggersLogout) {
        await _ref.read(authControllerProvider.notifier).handleSessionExpired(e.message);
      }
      if (!mounted) return;
      state = state.copyWith(loadingReport: false, error: e);
    }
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
    final yrVal = terms.years
            .where((y) => y.label == matchedYear)
            .map((y) => y.value)
            .firstOrNull ??
        terms.years.firstOrNull?.value ??
        '';
    final semVal = terms.semesters
            .where((s) => s.label == matchedSem)
            .map((s) => s.value)
            .firstOrNull ??
        terms.semesters.firstOrNull?.value ??
        '';
    if (yrVal.isEmpty || semVal.isEmpty) return;
    if (yrVal == state.selectedYearValue && semVal == state.selectedSemesterValue) return;
    await fetchReport(yearValue: yrVal, semesterValue: semVal);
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
