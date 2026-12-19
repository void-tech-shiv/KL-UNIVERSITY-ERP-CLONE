import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/domain/academic_session_engine.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/cached_repository_mixin.dart';
import '../../../core/network/session_cache.dart';
import '../../../core/providers/core_providers.dart';
import '../../academic_session/presentation/academic_session_controller.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../settings/presentation/settings_controller.dart';
import '../../timetable/presentation/timetable_controller.dart';
import '../domain/profile_models.dart';

class ProfileRepository {
  ProfileRepository(this._api, this._loader);
  final AttendlyApiClient _api;
  final CachedErpLoader _loader;

  Future<SyncedData<StudentProfile>> fetchProfile({
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) {
    return _loader.load<StudentProfile>(
      module: CacheModule.profile,
      cacheKey: 'profile:overview',
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) => _api.getJson('/api/profile', cancelToken: token),
      parse: StudentProfile.fromJson,
    );
  }

  Future<SyncedData<DisciplineReport>> fetchDiscipline({
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) {
    return _loader.load<DisciplineReport>(
      module: CacheModule.discipline,
      cacheKey: 'profile:discipline',
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) =>
          _api.getJson('/api/profile/discipline', cancelToken: token),
      parse: DisciplineReport.fromJson,
    );
  }

  /// Fetches the complete student course history across all ERP source pages in one
  /// cached request (no restrictive query params so `hasExplicitFilters` stays false
  /// and all academic years/semesters are returned for local instant filtering).
  Future<SyncedData<ProfileCoursesReport>> fetchAllCourses({
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) {
    return _loader.load<ProfileCoursesReport>(
      module: CacheModule.courses,
      cacheKey: 'profile:courses:unified:all',
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) => _api.getJson(
        '/api/profile/courses',
        cancelToken: token,
      ),
      parse: ProfileCoursesReport.fromJson,
    );
  }
}

final profileRepositoryProvider = Provider<ProfileRepository>((ref) {
  return ProfileRepository(
    ref.watch(apiClientProvider),
    ref.watch(cachedLoaderProvider),
  );
});

class ProfileState {
  const ProfileState({
    this.loadingProfile = false,
    this.loadingDiscipline = false,
    this.loadingCourses = false,
    this.profile,
    this.discipline,
    this.courses,
    this.profileError,
    this.disciplineError,
    this.coursesError,
    this.courseSearch = '',
    this.courseYear = 'all',
    this.courseSemester = 'all',
    this.courseLtps = 'ALL',
    this.allCoursesMode = false,
    this.syncedAtMs,
    this.isOfflineStale = false,
  });

  final bool loadingProfile;
  final bool loadingDiscipline;
  final bool loadingCourses;
  final StudentProfile? profile;
  final DisciplineReport? discipline;
  final ProfileCoursesReport? courses;
  final Object? profileError;
  final Object? disciplineError;
  final Object? coursesError;
  final String courseSearch;
  final String courseYear;
  final String courseSemester;
  final String courseLtps;
  final bool allCoursesMode;
  final int? syncedAtMs;
  final bool isOfflineStale;

  List<ProfileCourseGroup> get filteredGroups {
    final report = courses;
    if (report == null) return const [];

    final yearFilter = allCoursesMode ? 'all' : courseYear.trim();
    final semFilter = allCoursesMode ? 'all' : courseSemester.trim();
    final ltpsFilter = courseLtps.trim().toUpperCase();
    final search = courseSearch.trim().toLowerCase();

    final result = <ProfileCourseGroup>[];
    for (final g in report.groups) {
      if (yearFilter.isNotEmpty && yearFilter != 'all' && g.academicYear != yearFilter) {
        continue;
      }
      if (semFilter.isNotEmpty && semFilter != 'all' && g.semester != semFilter) {
        continue;
      }

      final matchedComponents = g.components.where((c) {
        if (ltpsFilter != 'ALL' && c.ltps.toUpperCase() != ltpsFilter) {
          return false;
        }
        if (search.isNotEmpty) {
          final hay =
              '${g.courseCode} ${g.courseName} ${c.facultyName} ${c.section}'.toLowerCase();
          if (!hay.contains(search)) return false;
        }
        return true;
      }).toList(growable: false);

      if (matchedComponents.isEmpty) continue;

      result.add(ProfileCourseGroup(
        groupKey: g.groupKey,
        year: g.year,
        academicYear: g.academicYear,
        semester: g.semester,
        courseCode: g.courseCode,
        courseName: g.courseName,
        components: matchedComponents,
      ));
    }
    return result;
  }

  int get filteredLtpsComponentCount =>
      filteredGroups.fold<int>(0, (sum, g) => sum + g.components.length);

  ProfileState copyWith({
    bool? loadingProfile,
    bool? loadingDiscipline,
    bool? loadingCourses,
    StudentProfile? profile,
    DisciplineReport? discipline,
    ProfileCoursesReport? courses,
    Object? profileError,
    Object? disciplineError,
    Object? coursesError,
    bool clearProfileError = false,
    bool clearDisciplineError = false,
    bool clearCoursesError = false,
    String? courseSearch,
    String? courseYear,
    String? courseSemester,
    String? courseLtps,
    bool? allCoursesMode,
    int? syncedAtMs,
    bool? isOfflineStale,
  }) {
    return ProfileState(
      loadingProfile: loadingProfile ?? this.loadingProfile,
      loadingDiscipline: loadingDiscipline ?? this.loadingDiscipline,
      loadingCourses: loadingCourses ?? this.loadingCourses,
      profile: profile ?? this.profile,
      discipline: discipline ?? this.discipline,
      courses: courses ?? this.courses,
      profileError: clearProfileError ? null : (profileError ?? this.profileError),
      disciplineError:
          clearDisciplineError ? null : (disciplineError ?? this.disciplineError),
      coursesError: clearCoursesError ? null : (coursesError ?? this.coursesError),
      courseSearch: courseSearch ?? this.courseSearch,
      courseYear: courseYear ?? this.courseYear,
      courseSemester: courseSemester ?? this.courseSemester,
      courseLtps: courseLtps ?? this.courseLtps,
      allCoursesMode: allCoursesMode ?? this.allCoursesMode,
      syncedAtMs: syncedAtMs ?? this.syncedAtMs,
      isOfflineStale: isOfflineStale ?? this.isOfflineStale,
    );
  }
}

class ProfileController extends StateNotifier<ProfileState> {
  ProfileController(this._ref) : super(const ProfileState());
  final Ref _ref;

  Future<void> loadOverview({bool forceRefresh = false}) async {
    if (!forceRefresh && state.profile != null) return;
    state = state.copyWith(loadingProfile: true, clearProfileError: true);
    try {
      final res = await _ref
          .read(profileRepositoryProvider)
          .fetchProfile(forceRefresh: forceRefresh);
      if (!mounted) return;
      state = state.copyWith(
        loadingProfile: false,
        profile: res.value,
        syncedAtMs: res.syncedAtMs,
        isOfflineStale: res.isStale,
      );
      unawaited(
        Future.microtask(() {
          if (!mounted) return;
          _ref.read(academicSessionProvider.notifier).updateStudentContext(
                admissionDate: res.value.admissionDate,
              );
        }),
      );
    } catch (e) {
      if (e is ApiException && e.triggersLogout) {
        await _ref.read(authControllerProvider.notifier).handleSessionExpired(e.message);
      }
      if (!mounted) return;
      state = state.copyWith(loadingProfile: false, profileError: e);
    }
  }

  Future<void> loadDiscipline({bool forceRefresh = false}) async {
    if (!forceRefresh && state.discipline != null) return;
    state = state.copyWith(loadingDiscipline: true, clearDisciplineError: true);
    try {
      final res = await _ref
          .read(profileRepositoryProvider)
          .fetchDiscipline(forceRefresh: forceRefresh);
      if (!mounted) return;
      state = state.copyWith(loadingDiscipline: false, discipline: res.value);
    } catch (e) {
      if (e is ApiException && e.triggersLogout) {
        await _ref.read(authControllerProvider.notifier).handleSessionExpired(e.message);
      }
      if (!mounted) return;
      state = state.copyWith(loadingDiscipline: false, disciplineError: e);
    }
  }

  Future<void> loadCourses({bool forceRefresh = false}) async {
    if (!forceRefresh && (state.courses != null || state.loadingCourses)) return;
    state = state.copyWith(loadingCourses: true, clearCoursesError: true);
    try {
      final res = await _ref
          .read(profileRepositoryProvider)
          .fetchAllCourses(forceRefresh: forceRefresh);
      if (!mounted) return;
      final report = res.value;
      final prefs = _ref.read(settingsControllerProvider);
      final resolved = _ref.read(academicSessionProvider);

      final preferredYear = !prefs.academicSessionAuto && prefs.currentYear.isNotEmpty
          ? prefs.currentYear
          : (resolved?.academicYear ?? '');
      final matchedYear = preferredYear.isNotEmpty
          ? SmartAcademicSessionService.matchVerifiedErpYear(
              academicYear: preferredYear,
              availableErpYears: report.availableYears,
            )
          : null;

      final matchedSem = resolved != null
          ? SmartAcademicSessionService.matchVerifiedErpSemester(
              session: resolved,
              availableErpLabels: report.availableSemesters,
            )
          : null;

      final resolvedYear = state.allCoursesMode
          ? 'all'
          : (matchedYear ??
              (report.currentAcademicYear.isNotEmpty
                  ? report.currentAcademicYear
                  : 'all'));

      final resolvedSem = state.allCoursesMode
          ? 'all'
          : (matchedSem ??
              (report.currentSemester.isNotEmpty
                  ? report.currentSemester
                  : 'all'));

      state = state.copyWith(
        loadingCourses: false,
        courses: report,
        courseYear: resolvedYear,
        courseSemester: resolvedSem,
      );
      final signals = report.groups
          .map(
            (g) => CourseTermSignal(
              academicYear: g.academicYear,
              semester: g.semester,
              studyYear: g.year,
              courseCode: g.courseCode,
              courseName: g.courseName,
            ),
          )
          .toList(growable: false);
      unawaited(
        Future.microtask(() {
          if (!mounted) return;
          _ref.read(academicSessionProvider.notifier).updateStudentContext(
                courseSignals: signals,
              );
        }),
      );
    } catch (e) {
      if (e is ApiException && e.triggersLogout) {
        await _ref.read(authControllerProvider.notifier).handleSessionExpired(e.message);
      }
      if (!mounted) return;
      state = state.copyWith(loadingCourses: false, coursesError: e);
    }
  }

  void showAllCoursesHistory() {
    state = state.copyWith(
      allCoursesMode: true,
      courseYear: 'all',
      courseSemester: 'all',
    );
  }

  void showCurrentSemester() {
    final report = state.courses;
    final prefs = _ref.read(settingsControllerProvider);
    final resolved = _ref.read(academicSessionProvider);
    final preferredYear = !prefs.academicSessionAuto && prefs.currentYear.isNotEmpty
        ? prefs.currentYear
        : (resolved?.academicYear ?? '');
    final year = (report != null && preferredYear.isNotEmpty)
        ? (SmartAcademicSessionService.matchVerifiedErpYear(
              academicYear: preferredYear,
              availableErpYears: report.availableYears,
            ) ??
            report.currentAcademicYear)
        : (report?.currentAcademicYear.isNotEmpty == true
            ? report!.currentAcademicYear
            : 'all');
    final sem = (report != null && resolved != null)
        ? (SmartAcademicSessionService.matchVerifiedErpSemester(
              session: resolved,
              availableErpLabels: report.availableSemesters,
            ) ??
            report.currentSemester)
        : (report?.currentSemester.isNotEmpty == true
            ? report!.currentSemester
            : 'all');
    state = state.copyWith(
      allCoursesMode: false,
      courseYear: year,
      courseSemester: sem,
    );
  }

  void updateCourseFilters({
    String? search,
    String? year,
    String? semester,
    String? ltps,
    bool? allCourses,
  }) {
    if (allCourses == true) {
      state = state.copyWith(
        allCoursesMode: true,
        courseYear: 'all',
        courseSemester: 'all',
        courseSearch: search,
        courseLtps: ltps,
      );
      return;
    }
    if (allCourses == false) {
      showCurrentSemester();
      if (search != null || ltps != null) {
        state = state.copyWith(courseSearch: search, courseLtps: ltps);
      }
      return;
    }
    final nextYear = year ?? state.courseYear;
    final nextSem = semester ?? state.courseSemester;
    final nextAll = nextYear == 'all' && nextSem == 'all';
    state = state.copyWith(
      courseSearch: search,
      courseYear: year,
      courseSemester: semester,
      courseLtps: ltps,
      allCoursesMode: nextAll,
    );
  }

  void resetCourseFilters() {
    state = state.copyWith(
      courseSearch: '',
      courseYear: 'all',
      courseSemester: 'all',
      courseLtps: 'ALL',
      allCoursesMode: true,
    );
  }
}

final profileControllerProvider =
    StateNotifierProvider<ProfileController, ProfileState>((ref) {
  ref.watch(authControllerProvider.select((s) => s.activeStudentId));
  return ProfileController(ref);
});
