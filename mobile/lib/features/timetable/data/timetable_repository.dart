import 'package:dio/dio.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/cached_repository_mixin.dart';
import '../../../core/network/session_cache.dart';
import '../domain/timetable_models.dart';

class TimetableRepository {
  TimetableRepository(this._api, this._loader);

  final AttendlyApiClient _api;
  final CachedErpLoader _loader;

  Future<SyncedData<TimetableTerms>> fetchTerms({
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) {
    return _loader.load<TimetableTerms>(
      module: CacheModule.timetableTerms,
      cacheKey: 'timetable:terms',
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) =>
          _api.getJson('/api/erp/timetable/terms', cancelToken: token),
      parse: TimetableTerms.fromJson,
    );
  }

  Future<SyncedData<TimetableReport>> fetchTimetable({
    required String yearValue,
    required String semesterValue,
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) {
    return _loader.load<TimetableReport>(
      module: CacheModule.timetable,
      cacheKey: 'timetable:$yearValue:$semesterValue',
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) => _api.getJson(
        '/api/erp/timetable',
        queryParameters: {'year': yearValue, 'semester': semesterValue},
        cancelToken: token,
      ),
      parse: TimetableReport.fromJson,
    );
  }
}
