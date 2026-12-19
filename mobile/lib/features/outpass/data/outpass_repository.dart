import 'package:dio/dio.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/config/feature_flags.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/cached_repository_mixin.dart';
import '../../../core/network/session_cache.dart';
import '../domain/outpass_models.dart';

class OutpassRepository {
  OutpassRepository(this._api, this._loader, {bool? outpassEnabled})
      : _outpassEnabled = outpassEnabled;

  final AttendlyApiClient _api;
  final CachedErpLoader _loader;
  final bool? _outpassEnabled;

  bool get isEnabled => _outpassEnabled ?? FeatureFlags.HOSTEL_OUTPASS_ENABLED;

  static const ApiException _disabledError = ApiException(
    kind: ApiErrorKind.serverError,
    statusCode: 503,
    code: 'HOSTEL_OUTPASS_DISABLED',
    message: 'Hostel Outpass is temporarily disabled.',
  );

  Future<SyncedData<OutpassHistoryPageResponse>> fetchHistoryPage({
    int page = 1,
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) async {
    if (!isEnabled) throw _disabledError;
    return _loader.load<OutpassHistoryPageResponse>(
      module: CacheModule.outpass,
      cacheKey: 'outpass:page:$page',
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) => _api.getJson(
        '/api/erp/outpass',
        queryParameters: {'page': page},
        cancelToken: token,
      ),
      parse: OutpassHistoryPageResponse.fromJson,
    );
  }

  Future<SyncedData<OutpassEligibilityApiResponse>> fetchEligibility({
    required String dateIso,
    bool forceRefresh = false,
    CancelToken? cancelToken,
  }) async {
    if (!isEnabled) throw _disabledError;
    return _loader.load<OutpassEligibilityApiResponse>(
      module: CacheModule.outpass,
      cacheKey: 'outpass:elig:$dateIso',
      forceRefresh: forceRefresh,
      cancelToken: cancelToken,
      fetchRemoteJson: (token) => _api.getJson(
        '/api/erp/outpass/eligibility',
        queryParameters: {'date': dateIso},
        cancelToken: token,
      ),
      parse: OutpassEligibilityApiResponse.fromJson,
    );
  }

  Future<OutpassSubmissionResult> submitHourlyOutpass(
    OutpassSubmissionRequest request, {
    CancelToken? cancelToken,
  }) async {
    if (!isEnabled) throw _disabledError;
    final json = await _api.postJson(
      '/api/erp/outpass/submit',
      body: request.toJson(),
      cancelToken: cancelToken,
    );
    return OutpassSubmissionResult.fromJson(json);
  }

  /// Opens ONLY verified official KL University ERP HTTPS URLs externally.
  Future<bool> openOfficialErpUrl(String rawUrl) async {
    if (!isEnabled) return false;
    final uri = Uri.tryParse(rawUrl);
    if (uri == null ||
        uri.scheme != 'https' ||
        uri.host != 'newerp.kluniversity.in') {
      return false;
    }
    return launchUrl(uri, mode: LaunchMode.externalApplication);
  }
}
