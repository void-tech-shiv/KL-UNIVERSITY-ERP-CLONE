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

class AuthController extends StateNotifier<AuthSession> {
  AuthController(this._ref) : super(const AuthSession.initializing());

  final Ref _ref;
  Future<void>? _initInFlight;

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

    try {
      final res = await _repo.checkSession();
      if (res.active) {
        if (rememberEnabled) {
          await _secure.saveRememberedStudentId(res.studentId);
        }
        await _secure.saveLastOfflineStudentId(res.studentId);
        _ref.read(sessionCacheProvider).ensureOwner(res.studentId);
        state = AuthSession.authenticated(
          studentId: res.studentId,
          csrfToken: res.csrfToken,
        );
        return;
      }
      state = AuthSession.unauthenticated(
        rememberedStudentId: rememberedId,
        hasOfflineSnapshot: cachedCount > 0,
      );
    } on ApiException catch (e) {
      if (e.triggersLogout) {
        await _ref.read(apiClientProvider).clearSession();
        state = AuthSession.unauthenticated(
          rememberedStudentId: rememberedId,
          hasOfflineSnapshot: cachedCount > 0,
          errorMessage: e.message,
          errorCode: e.code ?? 'SESSION_EXPIRED',
        );
        return;
      }
      if (e.isRecoverableNetworkOrServerIssue) {
        // Temporary network, DNS, timeout, 429, or 5xx errors must preserve cookies
        // and offer retry or offline mode rather than silent logout.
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
        errorMessage: e.message,
        errorCode: e.code,
      );
    } catch (_) {
      state = AuthSession.unauthenticated(
        rememberedStudentId: rememberedId,
        hasOfflineSnapshot: cachedCount > 0,
      );
    }
  }

  Future<void> retryInitialization() => initialize(forceRetry: true);

  void proceedToManualLogin() {
    state = AuthSession.unauthenticated(
      rememberedStudentId: state.rememberedStudentId,
      hasOfflineSnapshot: state.hasOfflineSnapshot,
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

  Future<ErpChallenge> requestChallenge() => _repo.requestChallenge();

  Future<void> login({
    required String studentId,
    required String password,
    required String captcha,
    required String challengeCsrf,
    required bool consent,
    bool rememberStudentId = true,
  }) async {
    final trimmedId = studentId.trim();
    final previousOfflineId = await _secure.readLastOfflineStudentId();
    if (previousOfflineId.isNotEmpty && previousOfflineId != trimmedId) {
      try {
        await _ref.read(pushTokenServiceProvider).clearCurrentDeviceOnLogout();
      } catch (_) {}
      await _db.clearAllOnLogout(previousOfflineId);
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
    if (rememberStudentId) {
      await _secure.saveRememberedStudentId(result.studentId);
    }
    await _secure.saveLastOfflineStudentId(result.studentId);
    _ref.invalidate(rememberLoginProvider);

    _ref.read(sessionCacheProvider).ensureOwner(result.studentId);
    state = AuthSession.authenticated(
      studentId: result.studentId,
      csrfToken: result.csrfToken,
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

    state = AuthSession.offline(studentId: candidateId);
    return true;
  }

  Future<void> handleSessionExpired([String? reason]) async {
    await _ref.read(apiClientProvider).clearSession();
    _ref.read(sessionCacheProvider).clearAll();
    try {
      await _ref.read(localNotificationServiceProvider).cancelAll();
    } catch (_) {}
    final remembered = await _secure.readRememberedStudentId();
    final offlineId = await _secure.readLastOfflineStudentId();
    final offlineCandidate = remembered.isNotEmpty ? remembered : offlineId;
    final cachedCount = offlineCandidate.isNotEmpty
        ? await _db.countCachedModules(offlineCandidate)
        : 0;
    state = AuthSession.unauthenticated(
      rememberedStudentId: remembered,
      hasOfflineSnapshot: cachedCount > 0,
      errorMessage: reason ?? 'Your ERP session expired. Please sign in again.',
      errorCode: 'SESSION_EXPIRED',
    );
  }

  Future<void> logout({bool clearOfflineCache = true}) async {
    final activeId = state.activeStudentId;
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
      await _secure.deleteOfflineCipherKey();
      await _ref.read(offlineCipherProvider).clearCachedKey();
    }
    final remembered = await _secure.readRememberedStudentId();
    final remaining = (!clearOfflineCache && remembered.isNotEmpty)
        ? await _db.countCachedModules(remembered)
        : 0;
    state = AuthSession.unauthenticated(
      rememberedStudentId: remembered,
      hasOfflineSnapshot: remaining > 0,
    );
  }
}

final authControllerProvider =
    StateNotifierProvider<AuthController, AuthSession>((ref) {
  return AuthController(ref);
});
