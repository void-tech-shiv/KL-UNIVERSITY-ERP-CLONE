import 'dart:async';
import 'dart:io';
import 'dart:math' as math;

import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:dio_cookie_manager/dio_cookie_manager.dart';
import 'package:flutter/foundation.dart';

import '../config/app_config.dart';

enum ApiErrorKind {
  sessionExpired,
  upstreamLoginExpired,
  networkDnsOrOffline,
  timeout,
  rateLimited,
  forbidden,
  serverError,
  cancelled,
  invalidResponse,
}

class ApiException implements Exception {
  const ApiException({
    required this.kind,
    required this.message,
    this.statusCode,
    this.code,
  });

  final ApiErrorKind kind;
  final String message;
  final int? statusCode;
  final String? code;

  bool get triggersLogout =>
      kind == ApiErrorKind.sessionExpired ||
      kind == ApiErrorKind.upstreamLoginExpired;

  bool get isConnectivityIssue =>
      kind == ApiErrorKind.networkDnsOrOffline || kind == ApiErrorKind.timeout;

  bool get isRecoverableNetworkOrServerIssue =>
      kind == ApiErrorKind.networkDnsOrOffline ||
      kind == ApiErrorKind.timeout ||
      kind == ApiErrorKind.rateLimited ||
      kind == ApiErrorKind.serverError;

  @override
  String toString() => 'ApiException($kind, $statusCode, $code): $message';
}

/// Centralized Dio HTTP client reusing official KLAttendly API routes.
/// Persists server-issued HttpOnly session cookies inside platform-encrypted
/// storage ([PersistCookieJar]) when provided, and sends explicit
/// `X-Attendly-Client` metadata + CSRF tokens.
class AttendlyApiClient {
  AttendlyApiClient({
    String? baseUrl,
    HttpClientAdapter? adapter,
    Storage? cookieStorage,
  })  : baseUrl = (baseUrl ?? AppConfig.baseUrl).replaceAll(RegExp(r'/+$'), ''),
        _cookieJar = cookieStorage != null
            ? PersistCookieJar(
                persistSession: true,
                ignoreExpires: false,
                storage: cookieStorage,
              )
            : CookieJar() {
    _dio = Dio(
      BaseOptions(
        baseUrl: this.baseUrl,
        connectTimeout: AppConfig.connectTimeout,
        receiveTimeout: AppConfig.receiveTimeout,
        sendTimeout: AppConfig.connectTimeout,
        headers: {
          'Accept': 'application/json',
          'X-Attendly-Client': AppConfig.mobileClientId,
        },
        responseType: ResponseType.json,
        validateStatus: (status) => status != null && status < 500,
      ),
    );
    if (adapter != null) {
      _dio.httpClientAdapter = adapter;
    }
    _dio.interceptors.add(CookieManager(_cookieJar));
  }

  final String baseUrl;
  final CookieJar _cookieJar;
  late final Dio _dio;
  String? _csrfToken;
  Future<void>? _initFuture;
  final math.Random _random = math.Random();

  String? get csrfToken => _csrfToken;

  /// Ensures encrypted persisted cookies are loaded into memory before checking
  /// or calling authenticated routes.
  Future<void> ensureReady() async {
    final jar = _cookieJar;
    if (jar is PersistCookieJar) {
      _initFuture ??= jar.forceInit();
      try {
        await _initFuture;
      } catch (_) {
        _initFuture = null;
      }
    }
  }

  void setCsrfToken(String? token) {
    _csrfToken = (token != null && token.isNotEmpty) ? token : null;
  }

  Future<void> clearSession() async {
    _csrfToken = null;
    await _cookieJar.deleteAll();
  }

  @visibleForTesting
  Dio get rawDio => _dio;

  Future<Response<dynamic>> downloadToFile(
    String url,
    String savePath, {
    ProgressCallback? onReceiveProgress,
    CancelToken? cancelToken,
    Duration? receiveTimeout,
  }) {
    return _dio.download(
      url,
      savePath,
      cancelToken: cancelToken,
      deleteOnError: true,
      onReceiveProgress: onReceiveProgress,
      options: Options(
        responseType: ResponseType.bytes,
        receiveTimeout: receiveTimeout ?? const Duration(minutes: 4),
      ),
    );
  }

  Future<Map<String, dynamic>> getJson(
    String path, {
    Map<String, dynamic>? queryParameters,
    Map<String, String>? headers,
    CancelToken? cancelToken,
    int maxRetries = AppConfig.maxNetworkRetries,
  }) async {
    final mergedHeaders = {
      ..._csrfHeaderMap(),
      ...?headers,
    };
    final response = await _requestWithRetry(
      () => _dio.get<dynamic>(
        path,
        queryParameters: queryParameters,
        cancelToken: cancelToken,
        options: Options(headers: mergedHeaders),
      ),
      cancelToken: cancelToken,
      maxRetries: maxRetries,
    );
    return _decodeJsonMap(response);
  }

  Future<Uint8List> getBytes(
    String path, {
    Map<String, dynamic>? queryParameters,
    CancelToken? cancelToken,
  }) async {
    final response = await _requestWithRetry(
      () => _dio.get<List<int>>(
        path,
        queryParameters: queryParameters,
        cancelToken: cancelToken,
        options: Options(
          responseType: ResponseType.bytes,
          headers: _csrfHeaderMap(),
        ),
      ),
      cancelToken: cancelToken,
      maxRetries: 1,
    );
    final status = response.statusCode ?? 0;
    if (status < 200 || status >= 300 || response.data == null) {
      throw _classifyStatus(status, null);
    }
    return Uint8List.fromList(response.data!);
  }

  Future<Map<String, dynamic>> postJson(
    String path, {
    Map<String, dynamic>? body,
    bool allowEmptyBody = false,
    String? overrideCsrf,
    CancelToken? cancelToken,
  }) async {
    final headers = _csrfHeaderMap(overrideCsrf: overrideCsrf);
    final response = await _executeOnce(
      () => _dio.post<dynamic>(
        path,
        data: allowEmptyBody ? null : (body ?? <String, dynamic>{}),
        cancelToken: cancelToken,
        options: Options(
          headers: headers,
          contentType: allowEmptyBody ? null : Headers.jsonContentType,
        ),
      ),
    );
    return _decodeJsonMap(response);
  }

  Future<({int statusCode, Map<String, dynamic> body})> patchJsonWithConflict(
    String path, {
    required Map<String, dynamic> body,
    CancelToken? cancelToken,
  }) async {
    final headers = _csrfHeaderMap();
    final response = await _executeOnce(
      () => _dio.patch<dynamic>(
        path,
        data: body,
        cancelToken: cancelToken,
        options: Options(
          headers: headers,
          contentType: Headers.jsonContentType,
          validateStatus: (s) => s != null && ((s >= 200 && s < 300) || s == 409),
        ),
      ),
    );
    final status = response.statusCode ?? 0;
    final dynamic data = response.data;
    final map = data is Map<String, dynamic>
        ? data
        : (data is Map ? Map<String, dynamic>.from(data) : <String, dynamic>{});
    return (statusCode: status, body: map);
  }

  Future<Map<String, dynamic>> deleteJson(
    String path, {
    Map<String, dynamic>? queryParameters,
    CancelToken? cancelToken,
  }) async {
    final headers = _csrfHeaderMap();
    final response = await _executeOnce(
      () => _dio.delete<dynamic>(
        path,
        queryParameters: queryParameters,
        cancelToken: cancelToken,
        options: Options(headers: headers),
      ),
    );
    return _decodeJsonMap(response);
  }

  Map<String, String> _csrfHeaderMap({String? overrideCsrf}) {
    final token = overrideCsrf ?? _csrfToken;
    if (token == null || token.isEmpty) return const {};
    return {'X-Attendly-CSRF': token};
  }

  Future<Response<T>> _executeOnce<T>(
    Future<Response<T>> Function() call,
  ) async {
    try {
      return await call();
    } on DioException catch (e) {
      throw _classifyDioError(e);
    }
  }

  Future<Response<T>> _requestWithRetry<T>(
    Future<Response<T>> Function() call, {
    CancelToken? cancelToken,
    int maxRetries = AppConfig.maxNetworkRetries,
  }) async {
    var attempt = 0;
    while (true) {
      try {
        final response = await call();
        final status = response.statusCode ?? 0;
        if ((status == 429 || status >= 500) && attempt < maxRetries) {
          attempt++;
          await _backoffDelay(attempt, cancelToken);
          continue;
        }
        return response;
      } on DioException catch (e) {
        final mapped = _classifyDioError(e);
        final transient = mapped.kind == ApiErrorKind.timeout ||
            mapped.kind == ApiErrorKind.networkDnsOrOffline ||
            (mapped.kind == ApiErrorKind.serverError &&
                (mapped.statusCode ?? 0) >= 500);
        if (transient && attempt < maxRetries && !(cancelToken?.isCancelled ?? false)) {
          attempt++;
          await _backoffDelay(attempt, cancelToken);
          continue;
        }
        throw mapped;
      }
    }
  }

  Future<void> _backoffDelay(int attempt, CancelToken? cancelToken) async {
    final baseMs = 350 * (1 << (attempt - 1));
    final jitterMs = _random.nextInt(180);
    await Future<void>.delayed(Duration(milliseconds: baseMs + jitterMs));
    if (cancelToken?.isCancelled ?? false) {
      throw const ApiException(
        kind: ApiErrorKind.cancelled,
        message: 'Request cancelled.',
      );
    }
  }

  Map<String, dynamic> _decodeJsonMap(Response<dynamic> response) {
    final status = response.statusCode ?? 0;
    final dynamic data = response.data;
    final Map<String, dynamic>? map = data is Map<String, dynamic>
        ? data
        : (data is Map ? Map<String, dynamic>.from(data) : null);

    if (status >= 200 && status < 300) {
      if (map == null) {
        throw ApiException(
          kind: ApiErrorKind.invalidResponse,
          statusCode: status,
          message: 'Unexpected response payload from KLAttendly server.',
        );
      }
      return map;
    }

    throw _classifyStatus(status, map);
  }

  ApiException _classifyStatus(int status, Map<String, dynamic>? payload) {
    final code = payload?['code']?.toString();
    final msg = payload?['error']?.toString().trim();

    if (status == 401) {
      final isUpstreamLogin = code == 'UPSTREAM_LOGIN';
      return ApiException(
        kind: isUpstreamLogin
            ? ApiErrorKind.upstreamLoginExpired
            : ApiErrorKind.sessionExpired,
        statusCode: 401,
        code: code ?? 'SESSION_EXPIRED',
        message: (msg != null && msg.isNotEmpty)
            ? msg
            : 'Your session has expired. Please sign in again.',
      );
    }
    if (status == 403) {
      return ApiException(
        kind: ApiErrorKind.forbidden,
        statusCode: 403,
        code: code ?? 'FORBIDDEN',
        message: (msg != null && msg.isNotEmpty)
            ? msg
            : 'Access rejected by server verification.',
      );
    }
    if (status == 429) {
      return ApiException(
        kind: ApiErrorKind.rateLimited,
        statusCode: 429,
        code: code ?? 'RATE_LIMITED',
        message: (msg != null && msg.isNotEmpty)
            ? msg
            : 'Server busy. Please wait a moment and retry.',
      );
    }
    if (status >= 500) {
      return ApiException(
        kind: ApiErrorKind.serverError,
        statusCode: status,
        code: code ?? 'SERVER_ERROR',
        message: (msg != null && msg.isNotEmpty)
            ? msg
            : 'KLAttendly or ERP returned a temporary server error ($status).',
      );
    }
    return ApiException(
      kind: ApiErrorKind.invalidResponse,
      statusCode: status,
      code: code ?? 'HTTP_$status',
      message: (msg != null && msg.isNotEmpty)
          ? msg
          : 'Request could not be completed (HTTP $status).',
    );
  }

  ApiException _classifyDioError(DioException e) {
    if (e.type == DioExceptionType.cancel) {
      return const ApiException(
        kind: ApiErrorKind.cancelled,
        message: 'Request cancelled.',
      );
    }
    if (e.type == DioExceptionType.connectionTimeout ||
        e.type == DioExceptionType.receiveTimeout ||
        e.type == DioExceptionType.sendTimeout) {
      return const ApiException(
        kind: ApiErrorKind.timeout,
        statusCode: 504,
        code: 'NETWORK_TIMEOUT',
        message: 'Connection timed out while contacting KLAttendly.',
      );
    }
    if (e.type == DioExceptionType.badResponse && e.response != null) {
      final status = e.response!.statusCode ?? 500;
      final raw = e.response!.data;
      final map = raw is Map<String, dynamic>
          ? raw
          : (raw is Map ? Map<String, dynamic>.from(raw) : null);
      return _classifyStatus(status, map);
    }
    if (e.error is SocketException ||
        e.type == DioExceptionType.connectionError ||
        e.type == DioExceptionType.unknown) {
      return const ApiException(
        kind: ApiErrorKind.networkDnsOrOffline,
        code: 'NETWORK_UNREACHABLE',
        message:
            'Unable to reach KLAttendly. Check your internet connection or DNS and retry.',
      );
    }
    return ApiException(
      kind: ApiErrorKind.networkDnsOrOffline,
      code: 'CONNECTION_ERROR',
      message: e.message ?? 'Connection error occurred.',
    );
  }
}
