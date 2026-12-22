import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/storage/app_database.dart';
import '../../../core/storage/biometric_gate.dart';
import '../../../core/storage/secure_store.dart';
import '../../notifications/data/push_token_service.dart';
import '../../notifications/presentation/notifications_controller.dart';
import '../data/auth_repository.dart';
import '../domain/auth_models.dart';

final authRepositoryProvider = Provider<AuthRepository>((ref) {
  return AuthRepository(ref.watch(apiClientProvider));
});

final rememberLoginProvider = FutureProvider<bool>((ref) {
  return ref.watch(secureStoreProvider).readRememberLogin();
});

final rememberDeviceProvider = FutureProvider<bool>((ref) {
  return ref.watch(secureStoreProvider).readRememberDevice();
});

class AuthController extends StateNotifier<AuthSession> {
  AuthController(this._ref) : super(const AuthSession.initializing());

  final Ref _ref;
  Future<void>? _initInFlight;
  Completer<bool>? _reauthCompleter;
  int _reauthSeq = 0;
  DateTime? _lastDismissedAt;

  AuthRepository get _repo => _ref.read(authRepositoryProvider);
  SecureStore get _secure => _ref.read(secureStoreProvider);
  AppDatabase get _db => _ref.read(appDatabaseProvider);
  BiometricGate get _biometrics => _ref.read(biometricGateProvider);

  Future<void> initialize({bool forceRetry = false}) {
    if (!forceRetry && !state.isInitializing && !state.hasRecoverableError) {
      return Future.value();
    }
    if (_initInFlight != null) return _initInFlight!;
    final future = _performInitialize().whenComplete(() {
      _initInFlight = null;
    });
    _initInFlight = future;
    return future;
  }

  Future<bool> _passesBiometricIfRequired(String studentId) async {
    if (studentId.isEmpty) return false;
    final prefs = await _secure.readPrefs(studentId);
    if (!prefs.offlineLockEnabled) return true;
    return _biometrics.authenticateForOfflineAccess();
  }

  Future<void> _performInitialize() async {
    if (!state.isInitializing) {
      state = AuthSession.initializing(
        rememberedStudentId: state.rememberedStudentId,
        hasOfflineSnapshot: state.hasOfflineSnapshot,
      );
    }

    final rememberEnabled = await _secure.readRememberLogin();
    final rememberedId = rememberEnabled ? await _secure.readRememberedStudentId() : '';
    final offlineId = await _secure.readLastOfflineStudentId();
    final candidateId = rememberedId.isNotEmpty ? rememberedId : offlineId;
    final cachedCount = candidateId.isNotEmpty ? await _db.countCachedModules(candidateId) : 0;
    final hasCreds = candidateId.isNotEmpty ? await _secure.hasSavedCredentials(candidateId) : false;

    try {
      final res = await _repo.checkSession();
      if (res.active) {
        if (rememberEnabled) {
          await _secure.saveRememberedStudentId(res.studentId);
        }
        await _secure.saveLastOfflineStudentId(res.studentId);
        final activeHasPwd = await _secure.hasSavedCredentials(res.studentId);
        _ref.read(sessionCacheProvider).ensureOwner(res.studentId);
        state = AuthSession.authenticated(
          studentId: res.studentId,
          csrfToken: res.csrfToken,
          hasSavedPassword: activeHasPwd,
        );
        return;
      }

      if (candidateId.isNotEmpty && cachedCount > 0 && await _passesBiometricIfRequired(candidateId)) {
        _ref.read(sessionCacheProvider).ensureOwner(candidateId);
        _reauthSeq += 1;
        state = AuthSession.reauthRequired(
          studentId: candidateId,
          hasSavedPassword: hasCreds,
          reauthModalSeq: _reauthSeq,
          hasOfflineSnapshot: true,
        );
        return;
      }

      state = AuthSession.unauthenticated(
        rememberedStudentId: rememberedId,
        hasOfflineSnapshot: cachedCount > 0,
        hasSavedPassword: hasCreds,
      );
    } on ApiException catch (e) {
      if (e.triggersLogout) {
        await _ref.read(apiClientProvider).clearSession();
        if (candidateId.isNotEmpty && cachedCount > 0 && await _passesBiometricIfRequired(candidateId)) {
          _ref.read(sessionCacheProvider).ensureOwner(candidateId);
          _reauthSeq += 1;
          state = AuthSession.reauthRequired(
            studentId: candidateId,
            hasSavedPassword: hasCreds,
            reauthModalSeq: _reauthSeq,
            hasOfflineSnapshot: true,
            errorMessage: e.message,
            errorCode: e.code ?? 'SESSION_EXPIRED',
          );
          return;
        }
        state = AuthSession.unauthenticated(
          rememberedStudentId: rememberedId,
          hasOfflineSnapshot: cachedCount > 0,
          hasSavedPassword: hasCreds,
          errorMessage: e.message,
          errorCode: e.code ?? 'SESSION_EXPIRED',
        );
        return;
      }
      if (e.isRecoverableNetworkOrServerIssue) {
        if (candidateId.isNotEmpty && cachedCount > 0 && await _passesBiometricIfRequired(candidateId)) {
          _ref.read(sessionCacheProvider).ensureOwner(candidateId);
          state = AuthSession.offline(
            studentId: candidateId,
            hasSavedPassword: hasCreds,
          );
          return;
        }
        state = AuthSession.recoverableError(
          rememberedStudentId: candidateId,
          hasOfflineSnapshot: cachedCount > 0,
          errorMessage: e.message,
          errorCode: e.code,
        );
        return;
      }
      state = AuthSession.unauthenticated(
        rememberedStudentId: rememberedId,
        hasOfflineSnapshot: cachedCount > 0,
        hasSavedPassword: hasCreds,
        errorMessage: e.message,
        errorCode: e.code,
      );
    } catch (_) {
      if (candidateId.isNotEmpty && cachedCount > 0 && await _passesBiometricIfRequired(candidateId)) {
        _ref.read(sessionCacheProvider).ensureOwner(candidateId);
        state = AuthSession.offline(
          studentId: candidateId,
          hasSavedPassword: hasCreds,
        );
        return;
      }
      state = AuthSession.unauthenticated(
        rememberedStudentId: rememberedId,
        hasOfflineSnapshot: cachedCount > 0,
        hasSavedPassword: hasCreds,
      );
    }
  }

  Future<void> retryInitialization() => initialize(forceRetry: true);

  void proceedToManualLogin() {
    state = AuthSession.unauthenticated(
      rememberedStudentId: state.rememberedStudentId,
      hasOfflineSnapshot: state.hasOfflineSnapshot,
      hasSavedPassword: state.hasSavedPassword,
      errorMessage: state.errorMessage,
      errorCode: state.errorCode,
    );
  }

  Future<void> setRememberLogin(bool enabled) async {
    await _secure.saveRememberLogin(enabled);
    if (enabled && state.activeStudentId.isNotEmpty) {
      await _secure.saveRememberedStudentId(state.activeStudentId);
    }
    _ref.invalidate(rememberLoginProvider);
  }

  Future<void> setRememberDevice(bool enabled) async {
    await _secure.saveRememberDevice(enabled);
    if (!enabled && state.activeStudentId.isNotEmpty) {
      await _secure.deleteSavedPassword(state.activeStudentId);
    }
    _ref.invalidate(rememberDeviceProvider);
  }

  Future<ErpChallenge> requestChallenge() => _repo.requestChallenge();

  Future<void> login({
    required String studentId,
    required String password,
    required String captcha,
    required String challengeCsrf,
    required bool consent,
    bool rememberStudentId = true,
    bool rememberDevice = true,
  }) async {
    final trimmedId = studentId.trim();
    final previousOfflineId = await _secure.readLastOfflineStudentId();
    if (previousOfflineId.isNotEmpty && previousOfflineId != trimmedId) {
      try {
        await _ref.read(pushTokenServiceProvider).clearCurrentDeviceOnLogout();
      } catch (_) {}
      await _db.clearAllOnLogout(previousOfflineId);
      await _secure.deleteSavedPassword(previousOfflineId);
      _ref.read(sessionCacheProvider).clearAll();
    }

    final result = await _repo.submitLogin(
      studentId: trimmedId,
      password: password,
      captcha: captcha,
      challengeCsrf: challengeCsrf,
      consent: consent,
    );

    await _secure.saveRememberLogin(rememberStudentId);
    await _secure.saveRememberDevice(rememberDevice);
    if (rememberStudentId) {
      await _secure.saveRememberedStudentId(result.studentId);
    }
    if (rememberDevice) {
      await _secure.saveSavedPassword(result.studentId, password);
    } else {
      await _secure.deleteSavedPassword(result.studentId);
    }
    await _secure.saveLastOfflineStudentId(result.studentId);
    _ref.invalidate(rememberLoginProvider);
    _ref.invalidate(rememberDeviceProvider);

    _ref.read(sessionCacheProvider).ensureOwner(result.studentId);
    state = AuthSession.authenticated(
      studentId: result.studentId,
      csrfToken: result.csrfToken,
      hasSavedPassword: rememberDevice,
    );
  }

  /// Opens locally cached non-financial academic records when offline.
  /// Enforces platform biometric/device-credential authentication if enabled.
  Future<bool> enterOfflineMode() async {
    final offlineId = await _secure.readLastOfflineStudentId();
    final candidateId = state.rememberedStudentId.isNotEmpty
        ? state.rememberedStudentId
        : offlineId;
    if (candidateId.isEmpty) return false;

    final cachedCount = await _db.countCachedModules(candidateId);
    if (cachedCount == 0) return false;

    final prefs = await _secure.readPrefs(candidateId);
    if (!prefs.offlineModeEnabled) return false;

    if (prefs.offlineLockEnabled) {
      final unlocked = await _biometrics.authenticateForOfflineAccess();
      if (!unlocked) return false;
    }

    final hasCreds = await _secure.hasSavedCredentials(candidateId);
    _ref.read(sessionCacheProvider).ensureOwner(candidateId);
    state = AuthSession.offline(
      studentId: candidateId,
      hasSavedPassword: hasCreds,
    );
    return true;
  }

  /// Shared session-expiry coordinator: keeps the user inside their active workspace,
  /// preserves cached data / scroll / navigation history, and funnels concurrent 401s
  /// into a single Quick Verification dialog.
  Future<bool> handleSessionExpired([String? reason, bool userInitiated = false]) async {
    final activeId = state.activeStudentId;
    if (activeId.isNotEmpty && _reauthCompleter != null && !_reauthCompleter!.isCompleted) {
      if (userInitiated) {
        _reauthSeq += 1;
        state = AuthSession.reauthRequired(
          studentId: activeId,
          hasSavedPassword: state.hasSavedPassword,
          reauthModalSeq: _reauthSeq,
          reauthPasswordRejected: state.reauthPasswordRejected,
          errorMessage: reason,
          errorCode: 'SESSION_EXPIRED',
        );
      }
      return _reauthCompleter!.future;
    }

    if (activeId.isNotEmpty &&
        !userInitiated &&
        _lastDismissedAt != null &&
        DateTime.now().difference(_lastDismissedAt!) < const Duration(seconds: 90)) {
      final hasCreds = await _secure.hasSavedCredentials(activeId);
      state = AuthSession.reauthRequired(
        studentId: activeId,
        hasSavedPassword: hasCreds,
        reauthModalSeq: _reauthSeq,
        errorMessage: reason,
        errorCode: 'SESSION_EXPIRED',
      );
      return false;
    }

    if (activeId.isNotEmpty) {
      _reauthCompleter = Completer<bool>();
      _reauthSeq += 1;
    }

    await _ref.read(apiClientProvider).clearSession();
    try {
      await _ref.read(localNotificationServiceProvider).cancelAll();
    } catch (_) {}

    if (activeId.isEmpty) {
      final remembered = await _secure.readRememberedStudentId();
      final offlineId = await _secure.readLastOfflineStudentId();
      final offlineCandidate = remembered.isNotEmpty ? remembered : offlineId;
      final cachedCount = offlineCandidate.isNotEmpty
          ? await _db.countCachedModules(offlineCandidate)
          : 0;
      final hasCreds = offlineCandidate.isNotEmpty
          ? await _secure.hasSavedCredentials(offlineCandidate)
          : false;
      state = AuthSession.unauthenticated(
        rememberedStudentId: remembered,
        hasOfflineSnapshot: cachedCount > 0,
        hasSavedPassword: hasCreds,
        errorMessage: reason ?? 'Your ERP session expired. Please sign in again.',
        errorCode: 'SESSION_EXPIRED',
      );
      return false;
    }

    final hasCreds = await _secure.hasSavedCredentials(activeId);
    state = AuthSession.reauthRequired(
      studentId: activeId,
      hasSavedPassword: hasCreds,
      reauthModalSeq: _reauthSeq,
      reauthPasswordRejected: false,
      errorMessage: reason,
      errorCode: 'SESSION_EXPIRED',
    );
    return _reauthCompleter!.future;
  }

  Future<bool> requestManualQuickVerification() => handleSessionExpired(null, true);

  Future<void> submitQuickVerification({
    required String captcha,
    required String challengeCsrf,
    String? newPassword,
    bool saveUpdatedPassword = true,
  }) async {
    final activeId = state.activeStudentId;
    if (activeId.isEmpty) {
      throw const ApiException(
        kind: ApiErrorKind.sessionExpired,
        code: 'NO_ACTIVE_STUDENT',
        message: 'No active student account selected.',
      );
    }

    final savedPwd = await _secure.readSavedPassword(activeId);
    final effectivePassword =
        (newPassword != null && newPassword.isNotEmpty) ? newPassword : (savedPwd ?? '');
    if (effectivePassword.isEmpty) {
      state = AuthSession.reauthRequired(
        studentId: activeId,
        hasSavedPassword: false,
        reauthModalSeq: state.reauthModalSeq,
        reauthPasswordRejected: false,
        errorMessage: 'Enter your ERP password once to enable CAPTCHA-only renewal.',
        errorCode: 'PASSWORD_REQUIRED',
      );
      throw const ApiException(
        kind: ApiErrorKind.sessionExpired,
        code: 'PASSWORD_REQUIRED',
        message: 'Enter your ERP password to verify this device.',
      );
    }

    try {
      final result = await _repo.submitLogin(
        studentId: activeId,
        password: effectivePassword,
        captcha: captcha,
        challengeCsrf: challengeCsrf,
        consent: true,
      );

      if (newPassword != null && newPassword.isNotEmpty && saveUpdatedPassword) {
        await _secure.saveRememberDevice(true);
        await _secure.saveSavedPassword(result.studentId, newPassword);
      }
      await _secure.saveRememberedStudentId(result.studentId);
      await _secure.saveLastOfflineStudentId(result.studentId);
      _lastDismissedAt = null;

      final finalHasPwd = await _secure.hasSavedCredentials(result.studentId);
      _ref.invalidate(rememberDeviceProvider);
      state = AuthSession.authenticated(
        studentId: result.studentId,
        csrfToken: result.csrfToken,
        hasSavedPassword: finalHasPwd,
      );
      if (_reauthCompleter != null && !_reauthCompleter!.isCompleted) {
        _reauthCompleter!.complete(true);
      }
      _reauthCompleter = null;
    } on ApiException catch (e) {
      if (e.code == 'CREDENTIALS_REJECTED') {
        await _secure.deleteSavedPassword(activeId);
        state = AuthSession.reauthRequired(
          studentId: activeId,
          hasSavedPassword: false,
          reauthModalSeq: state.reauthModalSeq,
          reauthPasswordRejected: true,
          errorMessage: 'Your ERP password appears to have changed. Enter your updated password.',
          errorCode: 'CREDENTIALS_REJECTED',
        );
      }
      rethrow;
    }
  }

  void dismissQuickVerification() {
    _lastDismissedAt = DateTime.now();
    if (_reauthCompleter != null && !_reauthCompleter!.isCompleted) {
      _reauthCompleter!.complete(false);
    }
    _reauthCompleter = null;
  }

  Future<void> logout({bool clearOfflineCache = true}) async {
    final activeId = state.activeStudentId;
    if (_reauthCompleter != null && !_reauthCompleter!.isCompleted) {
      _reauthCompleter!.complete(false);
    }
    _reauthCompleter = null;
    _lastDismissedAt = null;

    try {
      await _ref.read(pushTokenServiceProvider).clearCurrentDeviceOnLogout();
    } catch (_) {}
    await _repo.logout();
    _ref.read(sessionCacheProvider).clearAll();
    try {
      await _ref.read(localNotificationServiceProvider).cancelAll();
    } catch (_) {}
    if (activeId.isNotEmpty && clearOfflineCache) {
      await _db.clearAllOnLogout(activeId);
      await _secure.clearAccountSessionState(activeId);
      await _secure.saveRememberLogin(false);
      await _secure.saveRememberDevice(false);
      await _secure.deleteOfflineCipherKey();
      await _ref.read(offlineCipherProvider).clearCachedKey();
      _ref.invalidate(rememberLoginProvider);
      _ref.invalidate(rememberDeviceProvider);
    }
    final remembered = clearOfflineCache ? '' : await _secure.readRememberedStudentId();
    final remaining = (!clearOfflineCache && remembered.isNotEmpty)
        ? await _db.countCachedModules(remembered)
        : 0;
    state = AuthSession.unauthenticated(
      rememberedStudentId: remembered,
      hasOfflineSnapshot: remaining > 0,
      hasSavedPassword: false,
    );
  }
}

final authControllerProvider =
    StateNotifierProvider<AuthController, AuthSession>((ref) {
  return AuthController(ref);
});
