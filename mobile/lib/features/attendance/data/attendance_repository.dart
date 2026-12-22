import 'package:dio/dio.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/cached_repository_mixin.dart';
import '../../../core/network/session_cache.dart';
import '../domain/attendance_models.dart';

class AttendanceRepository {
  AttendanceRepository(this._api, this._loader);

  final AttendlyApiClient _api;
  final CachedErpLoader _loader;

  Future<SyncedData<AttendanceTerms>> fetchTerms({
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) {
    return _loader.load<AttendanceTerms>(
      module: CacheModule.terms,
      cacheKey: 'attendance:terms',
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) =>
          _api.getJson('/api/erp/terms', cancelToken: token),
      parse: AttendanceTerms.fromJson,
    );
  }

  Future<SyncedData<AttendanceReport>> fetchAttendance({
    required String academicYear,
    required String semester,
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) {
    return _loader.load<AttendanceReport>(
      module: CacheModule.attendance,
      cacheKey: 'attendance:$academicYear:$semester',
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) => _api.postJson(
        '/api/erp/attendance',
        body: {'academicYear': academicYear, 'semester': semester},
        cancelToken: token,
      ),
      parse: AttendanceReport.fromJson,
    );
  }

  Future<SyncedData<AttendanceRegisterDetail>> fetchRegister({
    required String academicYear,
    required String semester,
    required String courseCode,
    required String component,
    String section = '',
    String? registerToken,
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) {
    return _loader.load<AttendanceRegisterDetail>(
      module: CacheModule.attendanceRegister,
      cacheKey: 'att_reg:$academicYear:$semester:$courseCode:$component:$section',
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) => _api.postJson(
        '/api/attendance/register',
        body: {
          'academicYear': academicYear,
          'semester': semester,
          'courseCode': courseCode,
          'component': component,
          if (section.isNotEmpty) 'section': section,
          if (registerToken != null && registerToken.isNotEmpty)
            'registerToken': registerToken,
          if (forceRefresh) 'refresh': true,
        },
        cancelToken: token,
      ),
      parse: AttendanceRegisterDetail.fromJson,
    );
  }
}
