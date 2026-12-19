import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';

import '../../../core/network/api_client.dart';
import '../domain/auth_models.dart';

class AuthRepository {
  AuthRepository(this._api);

  final AttendlyApiClient _api;

  Future<({bool active, String studentId, String csrfToken})> checkSession({
    CancelToken? cancelToken,
  }) async {
    await _api.ensureReady();
    final json = await _api.getJson('/api/erp/session', cancelToken: cancelToken, maxRetries: 1);
    final active = json['active'] == true;
    final studentId = json['studentId']?.toString() ?? '';
    final csrf = json['csrfToken']?.toString() ?? '';
    if (active && studentId.isNotEmpty && csrf.isNotEmpty) {
      _api.setCsrfToken(csrf);
      return (active: true, studentId: studentId, csrfToken: csrf);
    }
    _api.setCsrfToken(null);
    return (active: false, studentId: '', csrfToken: '');
  }

  Future<ErpChallenge> requestChallenge({CancelToken? cancelToken}) async {
    final json = await _api.postJson(
      '/api/erp/challenge',
      allowEmptyBody: true,
      cancelToken: cancelToken,
    );
    final csrf = json['csrfToken']?.toString() ?? '';
    final dataUri = json['image']?.toString() ?? '';
    final bytes = _decodeImageDataUri(dataUri);
    if (csrf.isEmpty || bytes == null || bytes.isEmpty) {
      throw const ApiException(
        kind: ApiErrorKind.invalidResponse,
        code: 'INVALID_CAPTCHA',
        message: 'Server returned an invalid CAPTCHA challenge image.',
      );
    }
    return ErpChallenge(csrfToken: csrf, imageBytes: bytes);
  }

  Future<({String studentId, String csrfToken})> submitLogin({
    required String studentId,
    required String password,
    required String captcha,
    required String challengeCsrf,
    required bool consent,
    CancelToken? cancelToken,
  }) async {
    final json = await _api.postJson(
      '/api/erp/login',
      overrideCsrf: challengeCsrf,
      cancelToken: cancelToken,
      body: {
        'studentId': studentId.trim(),
        'password': password,
        'captcha': captcha.trim(),
        'consent': consent,
      },
    );
    if (json['verified'] != true) {
      throw ApiException(
        kind: ApiErrorKind.sessionExpired,
        code: json['code']?.toString() ?? 'ERP_LOGIN_NOT_CONFIRMED',
        message: json['error']?.toString() ??
            'The ERP did not confirm login. Check your details and CAPTCHA.',
      );
    }
    final resolvedId = json['studentId']?.toString().trim();
    final csrf = json['csrfToken']?.toString() ?? '';
    if (resolvedId == null || resolvedId.isEmpty || csrf.isEmpty) {
      throw const ApiException(
        kind: ApiErrorKind.invalidResponse,
        code: 'MISSING_SESSION_TOKEN',
        message: 'Login succeeded but session verification token was missing.',
      );
    }
    _api.setCsrfToken(csrf);
    return (studentId: resolvedId, csrfToken: csrf);
  }

  Future<void> logout() async {
    try {
      if (_api.csrfToken != null) {
        await _api.postJson('/api/erp/logout', allowEmptyBody: true);
      }
    } catch (_) {
      // Clear client session state even if network logout fails.
    } finally {
      await _api.clearSession();
    }
  }

  static Uint8List? _decodeImageDataUri(String raw) {
    final idx = raw.indexOf(',');
    if (!raw.startsWith('data:') || idx <= 5) return null;
    try {
      return base64Decode(raw.substring(idx + 1).trim());
    } catch (_) {
      return null;
    }
  }
}
