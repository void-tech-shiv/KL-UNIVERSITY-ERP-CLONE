import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/cached_repository_mixin.dart';
import '../../../core/network/session_cache.dart';
import '../../../core/providers/core_providers.dart';
import '../../auth/presentation/auth_controller.dart';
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

  Future<SyncedData<ProfileCoursesReport>> fetchCourses({
    String search = '',
    String academicYear = 'ALL',
    String semester = 'ALL',
    String ltps = 'ALL',
    int page = 1,
    int pageSize = 50,
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) {
    final key = 'profile:courses:$academicYear:$semester:$ltps:$page:$pageSize:$search';
    return _loader.load<ProfileCoursesReport>(
      module: CacheModule.courses,
      cacheKey: key,
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) => _api.getJson(
        '/api/profile/courses',
        queryParameters: {
          if (search.isNotEmpty) 'search': search,
          if (academicYear.isNotEmpty) 'academicYear': academicYear,
          if (semester.isNotEmpty) 'semester': semester,
          if (ltps.isNotEmpty) 'ltps': ltps,
          'page': page,
          'pageSize': pageSize,
        },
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
    this.courseYear = '',
    this.courseSemester = '',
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
      state = state.copyWith(
        loadingProfile: false,
        profile: res.value,
        syncedAtMs: res.syncedAtMs,
        isOfflineStale: res.isStale,
      );
    } catch (e) {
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
      state = state.copyWith(loadingDiscipline: false, discipline: res.value);
    } catch (e) {
      state = state.copyWith(loadingDiscipline: false, disciplineError: e);
    }
  }

  Future<void> loadCourses({bool forceRefresh = false}) async {
    state = state.copyWith(loadingCourses: true, clearCoursesError: true);
    try {
      final res = await _ref.read(profileRepositoryProvider).fetchCourses(
            search: state.courseSearch,
            academicYear: state.allCoursesMode ? 'ALL' : state.courseYear,
            semester: state.allCoursesMode ? 'ALL' : state.courseSemester,
            ltps: state.courseLtps,
            pageSize: 120,
            forceRefresh: forceRefresh,
          );
      state = state.copyWith(
        loadingCourses: false,
        courses: res.value,
        courseYear: state.courseYear.isEmpty ? res.value.currentAcademicYear : null,
        courseSemester: state.courseSemester.isEmpty ? res.value.currentSemester : null,
      );
    } catch (e) {
      state = state.copyWith(loadingCourses: false, coursesError: e);
    }
  }

  void updateCourseFilters({
    String? search,
    String? year,
    String? semester,
    String? ltps,
    bool? allCourses,
  }) {
    state = state.copyWith(
      courseSearch: search,
      courseYear: year,
      courseSemester: semester,
      courseLtps: ltps,
      allCoursesMode: allCourses,
    );
    loadCourses(forceRefresh: false);
  }
}

final profileControllerProvider =
    StateNotifierProvider<ProfileController, ProfileState>((ref) {
  ref.watch(authControllerProvider.select((s) => s.activeStudentId));
  return ProfileController(ref);
});
