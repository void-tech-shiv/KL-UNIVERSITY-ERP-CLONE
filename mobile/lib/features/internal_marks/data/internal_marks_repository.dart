import 'package:dio/dio.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/cached_repository_mixin.dart';
import '../../../core/network/session_cache.dart';
import '../domain/internal_marks_models.dart';

class InternalMarksRepository {
  InternalMarksRepository(this._api, this._loader);

  final AttendlyApiClient _api;
  final CachedErpLoader _loader;

  Future<SyncedData<InternalMarksTermsResponse>> fetchTerms({
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) {
    return _loader.load<InternalMarksTermsResponse>(
      module: CacheModule.timetableTerms,
      cacheKey: 'internal-marks:terms',
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) =>
          _api.getJson('/api/erp/internal-marks/terms', cancelToken: token),
      parse: InternalMarksTermsResponse.fromJson,
    );
  }

  Future<SyncedData<InternalMarksReport>> fetchMarks({
    String year = '',
    String semester = '',
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) {
    final key = 'internal-marks:$year:$semester';
    return _loader.load<InternalMarksReport>(
      module: CacheModule.internalMarks,
      cacheKey: key,
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) => _api.getJson(
        '/api/erp/internal-marks',
        queryParameters: {
          if (year.isNotEmpty) 'year': year,
          if (semester.isNotEmpty) 'semester': semester,
        },
        cancelToken: token,
      ),
      parse: InternalMarksReport.fromJson,
    );
  }

  Future<AssessmentDetail> fetchComponentDetail(
    String detailToken, {
    String? cacheKey,
    CancelToken? cancelToken,
  }) async {
    if (cacheKey != null && cacheKey.isNotEmpty) {
      final res = await _loader.load<AssessmentDetail>(
        module: CacheModule.internalMarksDetail,
        cacheKey: 'im_detail:$cacheKey',
        cancelToken: cancelToken,
        fetchRemoteJson: (token) => _api.getJson(
          '/api/erp/internal-marks/detail',
          queryParameters: {'token': detailToken},
          cancelToken: token,
          maxRetries: 1,
        ),
        parse: AssessmentDetail.fromJson,
      );
      return res.value;
    }
    final json = await _api.getJson(
      '/api/erp/internal-marks/detail',
      queryParameters: {'token': detailToken},
      cancelToken: cancelToken,
      maxRetries: 1,
    );
    return AssessmentDetail.fromJson(json);
  }
}
