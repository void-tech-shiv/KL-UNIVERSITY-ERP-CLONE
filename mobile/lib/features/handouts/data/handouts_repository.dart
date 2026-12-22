import 'package:dio/dio.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/cached_repository_mixin.dart';
import '../../../core/network/session_cache.dart';
import '../domain/handout_models.dart';

class HandoutsRepository {
  HandoutsRepository(this._api, this._loader);

  final AttendlyApiClient _api;
  final CachedErpLoader _loader;

  Future<SyncedData<HandoutsListResponse>> fetchList({
    String year = '',
    String semester = '',
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) {
    final key = 'handouts:list:$year:$semester';
    return _loader.load<HandoutsListResponse>(
      module: CacheModule.handouts,
      cacheKey: key,
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) => _api.getJson(
        '/api/erp/handouts',
        queryParameters: {
          if (year.isNotEmpty) 'year': year,
          if (semester.isNotEmpty) 'semester': semester,
        },
        cancelToken: token,
      ),
      parse: HandoutsListResponse.fromJson,
    );
  }

  Future<SyncedData<HandoutDetail>> fetchDetail(
    String detailToken, {
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) {
    final cacheKey =
        'handouts:detail:${detailToken.length}:${detailToken.substring(0, detailToken.length > 40 ? 40 : detailToken.length)}';
    return _loader.load<HandoutDetail>(
      module: CacheModule.handoutDetail,
      cacheKey: cacheKey,
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) => _api.getJson(
        '/api/erp/handouts/detail',
        queryParameters: {'token': detailToken},
        cancelToken: token,
        maxRetries: 1,
      ),
      parse: HandoutDetail.fromJson,
    );
  }
}
