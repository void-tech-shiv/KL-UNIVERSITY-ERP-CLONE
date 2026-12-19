import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/academic_session_engine.dart';
import '../../../core/domain/ist_clock.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import '../../academic_session/presentation/academic_session_controller.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../settings/presentation/settings_controller.dart';
import '../../timetable/presentation/timetable_controller.dart';
import '../data/attendance_repository.dart';
import '../domain/attendance_models.dart';

final attendanceRepositoryProvider = Provider<AttendanceRepository>((ref) {
  return AttendanceRepository(
    ref.watch(apiClientProvider),
    ref.watch(cachedLoaderProvider),
  );
});

class AttendanceState {
  const AttendanceState({
    this.loadingTerms = false,
    this.loadingReport = false,
    this.terms,
    this.selectedYear = '',
    this.selectedSemester = '',
    this.targetPercent = 85.0,
    this.search = '',
    this.report,
    this.syncedAtMs,
    this.isOfflineStale = false,
    this.error,
  });

  final bool loadingTerms;
  final bool loadingReport;
  final AttendanceTerms? terms;
  final String selectedYear;
  final String selectedSemester;
  final double targetPercent;
  final String search;
  final AttendanceReport? report;
  final int? syncedAtMs;
  final bool isOfflineStale;
  final Object? error;

  bool get isBusy => loadingTerms || loadingReport;

  AttendanceState copyWith({
    bool? loadingTerms,
    bool? loadingReport,
    AttendanceTerms? terms,
    String? selectedYear,
    String? selectedSemester,
    double? targetPercent,
    String? search,
    AttendanceReport? report,
    int? syncedAtMs,
    bool? isOfflineStale,
    Object? error,
    bool clearError = false,
  }) {
    return AttendanceState(
      loadingTerms: loadingTerms ?? this.loadingTerms,
      loadingReport: loadingReport ?? this.loadingReport,
      terms: terms ?? this.terms,
      selectedYear: selectedYear ?? this.selectedYear,
      selectedSemester: selectedSemester ?? this.selectedSemester,
      targetPercent: targetPercent ?? this.targetPercent,
      search: search ?? this.search,
      report: report ?? this.report,
      syncedAtMs: syncedAtMs ?? this.syncedAtMs,
      isOfflineStale: isOfflineStale ?? this.isOfflineStale,
      error: clearError ? null : (error ?? this.error),
    );
  }
}

class AttendanceController extends StateNotifier<AttendanceState> {
  AttendanceController(this._ref)
      : super(
          AttendanceState(
            targetPercent: _ref.read(settingsControllerProvider).targetAttendance,
          ),
        );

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
    await loadTermsAndSync(forceRefresh: forceRefresh);
  }

  Future<void> loadTermsAndSync({bool forceRefresh = false}) async {
    final repo = _ref.read(attendanceRepositoryProvider);
    state = state.copyWith(loadingTerms: true, clearError: true);
    try {
      final termsRes = await repo.fetchTerms(forceRefresh: forceRefresh);
      final terms = termsRes.value;
      final prefs = _ref.read(settingsControllerProvider);
      final sessionCtrl = _ref.read(academicSessionProvider.notifier);
      sessionCtrl.registerErpTermOptions(
        years: terms.years,
        semesters: terms.semesters,
      );
      final resolved = _ref.read(academicSessionProvider);

      var year = state.selectedYear;
      if (year.isEmpty && !prefs.academicSessionAuto && prefs.currentYear.isNotEmpty) {
        final targetKey = IstClock.normalizeAcademicYearKey(prefs.currentYear);
        year = terms.years
                .where((y) => IstClock.normalizeAcademicYearKey(y) == targetKey)
                .firstOrNull ??
            '';
      }
      if (year.isEmpty && resolved != null) {
        year = SmartAcademicSessionService.matchVerifiedErpYear(
              academicYear: resolved.academicYear,
              availableErpYears: terms.years,
            ) ??
            '';
      }
      if (year.isEmpty && terms.years.isNotEmpty) {
        final idx = IstClock.resolvePreferredAcademicYearIndex(terms.years);
        year = idx >= 0 ? terms.years[idx] : terms.years.first;
      }

      var sem = state.selectedSemester;
      if (sem.isEmpty && !prefs.academicSessionAuto && prefs.currentSemester.isNotEmpty) {
        final targetSemKey = IstClock.normalizeSemesterKey(prefs.currentSemester);
        sem = terms.semesters
                .where((s) => IstClock.normalizeSemesterKey(s) == targetSemKey)
                .firstOrNull ??
            '';
      }
      if (sem.isEmpty && resolved != null) {
        sem = SmartAcademicSessionService.matchVerifiedErpSemester(
              session: resolved,
              availableErpLabels: terms.semesters,
            ) ??
            '';
      }
      if (sem.isEmpty && terms.semesters.isNotEmpty) {
        final idx = IstClock.resolvePreferredSemesterIndex(terms.semesters);
        sem = idx >= 0 ? terms.semesters[idx] : terms.semesters.first;
      }

      state = state.copyWith(
        loadingTerms: false,
        terms: terms,
        selectedYear: year,
        selectedSemester: sem,
      );

      if (year.isNotEmpty && sem.isNotEmpty) {
        await syncAttendance(
          academicYear: year,
          semester: sem,
          forceRefresh: forceRefresh,
        );
      }
    } catch (e) {
      state = state.copyWith(loadingTerms: false, error: e);
    }
  }

  Future<void> syncAttendance({
    required String academicYear,
    required String semester,
    bool forceRefresh = false,
  }) async {
    final repo = _ref.read(attendanceRepositoryProvider);
    _reportCancelToken?.cancel();
    final token = CancelToken();
    _reportCancelToken = token;
    state = state.copyWith(
      loadingReport: true,
      selectedYear: academicYear,
      selectedSemester: semester,
      clearError: true,
    );
    try {
      final res = await repo.fetchAttendance(
        academicYear: academicYear,
        semester: semester,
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
      state = state.copyWith(loadingReport: false, error: e);
    }
  }

  Future<void> applyGlobalAcademicSession() async {
    final terms = state.terms;
    final resolved = _ref.read(academicSessionProvider);
    if (terms == null || resolved == null) return;
    final targetYear = SmartAcademicSessionService.matchVerifiedErpYear(
          academicYear: resolved.academicYear,
          availableErpYears: terms.years,
        ) ??
        terms.years.first;
    final targetSem = SmartAcademicSessionService.matchVerifiedErpSemester(
          session: resolved,
          availableErpLabels: terms.semesters,
        ) ??
        terms.semesters.first;
    if (targetYear == state.selectedYear && targetSem == state.selectedSemester) {
      return;
    }
    await syncAttendance(academicYear: targetYear, semester: targetSem);
  }

  void setTargetPercent(double target) {
    final clamped = target.clamp(60.0, 95.0);
    state = state.copyWith(targetPercent: clamped);
    final prefs = _ref.read(settingsControllerProvider);
    _ref.read(settingsControllerProvider.notifier).updatePrefs(
          prefs.copyWith(targetAttendance: clamped),
        );
  }

  void setSearch(String query) {
    state = state.copyWith(search: query);
  }
}

final attendanceControllerProvider =
    StateNotifierProvider<AttendanceController, AttendanceState>((ref) {
  ref.watch(authControllerProvider.select((s) => s.activeStudentId));
  return AttendanceController(ref);
});
