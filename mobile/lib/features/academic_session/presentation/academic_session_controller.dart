import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/academic_session_engine.dart';
import '../../../core/domain/ist_clock.dart';
import '../../../core/providers/core_providers.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../settings/presentation/settings_controller.dart';
import '../data/academic_calendar_repository.dart';

final academicCalendarRepositoryProvider = Provider<AcademicCalendarRepository>((ref) {
  return AcademicCalendarRepository(
    apiClient: ref.watch(apiClientProvider),
    secureStore: ref.watch(secureStoreProvider),
  );
});

class AcademicSessionController extends StateNotifier<ResolvedAcademicSession?> {
  AcademicSessionController(this._ref) : super(null) {
    _calendar = AcademicCalendarRepository.defaultBundledCalendarSync();
    _ref.listen<String>(
      settingsControllerProvider.select(
        (s) =>
            '${s.academicSessionAuto}|${s.currentYear}|${s.currentSemester}|${s.programmeId}',
      ),
      (_, _) => recalculate(),
    );
    recalculate();
    _initialize();
  }

  final Ref _ref;
  AcademicCalendarBundle? _calendar;
  List<String> _knownErpYears = const [];
  List<String> _knownErpSemesters = const [];
  String? _admissionDate;
  List<CourseTermSignal> _courseSignals = const [];
  bool _remoteSyncedOnce = false;
  Timer? _boundaryTimer;

  AcademicCalendarBundle? get calendar => _calendar;
  List<String> get knownErpYears => _knownErpYears;
  List<String> get knownErpSemesters => _knownErpSemesters;

  Future<void> _initialize() async {
    final repo = _ref.read(academicCalendarRepositoryProvider);
    final loaded = await repo.loadBestAvailableLocalCalendar();
    if (!mounted) return;
    if (_calendar == null || loaded.calendarVersion != _calendar!.calendarVersion) {
      _calendar = loaded;
      recalculate();
    }
    if (!_remoteSyncedOnce) {
      _remoteSyncedOnce = true;
      unawaited(syncRemoteCalendarIfUpdated());
    }
  }

  Future<void> syncRemoteCalendarIfUpdated() async {
    final repo = _ref.read(academicCalendarRepositoryProvider);
    final updated = await repo.trySyncRemoteCalendar();
    if (!mounted) return;
    if (updated != null &&
        (_calendar == null || updated.calendarVersion != _calendar!.calendarVersion)) {
      _calendar = updated;
      recalculate();
    }
  }

  void registerErpTermOptions({
    List<String>? years,
    List<String>? semesters,
  }) {
    var changed = false;
    if (years != null && years.isNotEmpty && years.join(',') != _knownErpYears.join(',')) {
      _knownErpYears = List.unmodifiable(years);
      changed = true;
    }
    if (semesters != null &&
        semesters.isNotEmpty &&
        semesters.join(',') != _knownErpSemesters.join(',')) {
      _knownErpSemesters = List.unmodifiable(semesters);
      changed = true;
    }
    if (changed) recalculate();
  }

  void updateStudentContext({
    String? admissionDate,
    List<CourseTermSignal>? courseSignals,
  }) {
    var changed = false;
    if (admissionDate != null && admissionDate != _admissionDate) {
      _admissionDate = admissionDate;
      changed = true;
    }
    if (courseSignals != null && courseSignals.length != _courseSignals.length) {
      _courseSignals = List.unmodifiable(courseSignals);
      changed = true;
    }
    if (changed) recalculate();
  }

  void recalculate({int? nowMs}) {
    if (!mounted) return;
    final cal = _calendar;
    if (cal == null) return;

    final auth = _ref.read(authControllerProvider);
    final prefs = _ref.read(settingsControllerProvider);

    final prog = SmartAcademicSessionService.detectProgramme(
      calendar: cal,
      savedProgrammeId: prefs.programmeId,
      admissionDate: _admissionDate,
      courseSignals: _courseSignals,
      availableErpSemesters: _knownErpSemesters,
      nowMs: nowMs,
    );

    final resolved = SmartAcademicSessionService.resolveSession(
      calendar: cal,
      programme: prog,
      isAuto: prefs.academicSessionAuto,
      manualYear: prefs.currentYear,
      manualTermLabel: prefs.currentSemester,
      isOffline: auth.isOfflineMode,
      lastKnownOfflineYear: prefs.currentYear,
      lastKnownOfflineSemester: prefs.currentSemester,
      nowMs: nowMs,
    );

    state = resolved;
    _scheduleBoundaryRecalculation(resolved, nowMs: nowMs);
  }

  void _scheduleBoundaryRecalculation(
    ResolvedAcademicSession resolved, {
    int? nowMs,
  }) {
    _boundaryTimer?.cancel();
    final now = nowMs ?? DateTime.now().millisecondsSinceEpoch;
    final nextMid = IstClock.parts(now).nextMidnightMs;
    final msUntilMidnight = (nextMid - now + 2000).clamp(60 * 1000, 24 * 60 * 60 * 1000);
    _boundaryTimer = Timer(Duration(milliseconds: msUntilMidnight), () {
      recalculate();
    });
  }

  Future<void> applySelection({
    required String programmeId,
    String? academicYear,
    String? termLabel,
    required bool resetToAutomatic,
  }) async {
    final prefs = _ref.read(settingsControllerProvider);
    final nextProg = programmeId.isNotEmpty ? programmeId : prefs.programmeId;
    if (resetToAutomatic || (academicYear == null && termLabel == null)) {
      await _ref.read(settingsControllerProvider.notifier).updatePrefs(
            prefs.copyWith(
              programmeId: nextProg,
              academicSessionAuto: true,
              currentYear: '',
              currentSemester: '',
            ),
          );
    } else {
      final calYear = academicYear ?? state?.academicYear ?? '';
      final calTerm = termLabel ?? state?.termLabel ?? '';
      await _ref.read(settingsControllerProvider.notifier).updatePrefs(
            prefs.copyWith(
              programmeId: nextProg,
              academicSessionAuto: false,
              currentYear: calYear,
              currentSemester: calTerm,
            ),
          );
    }
    recalculate();
  }

  Future<void> setProgramme(String programmeId) async {
    final prefs = _ref.read(settingsControllerProvider);
    await _ref.read(settingsControllerProvider.notifier).updatePrefs(
          prefs.copyWith(programmeId: programmeId),
        );
    recalculate();
  }

  Future<void> applyManualSession({
    required String? academicYear,
    required String? termLabel,
    bool resetToAutomatic = false,
  }) async {
    final prefs = _ref.read(settingsControllerProvider);
    if (resetToAutomatic || (academicYear == null && termLabel == null)) {
      await _ref.read(settingsControllerProvider.notifier).updatePrefs(
            prefs.copyWith(
              academicSessionAuto: true,
              currentYear: '',
              currentSemester: '',
            ),
          );
    } else {
      final calYear = academicYear ?? state?.academicYear ?? '';
      final calTerm = termLabel ?? state?.termLabel ?? '';
      await _ref.read(settingsControllerProvider.notifier).updatePrefs(
            prefs.copyWith(
              academicSessionAuto: false,
              currentYear: calYear,
              currentSemester: calTerm,
            ),
          );
    }
    recalculate();
  }

  @override
  void dispose() {
    _boundaryTimer?.cancel();
    super.dispose();
  }
}

final academicSessionProvider =
    StateNotifierProvider<AcademicSessionController, ResolvedAcademicSession?>((ref) {
  ref.watch(authControllerProvider.select((s) => s.activeStudentId));
  return AcademicSessionController(ref);
});
