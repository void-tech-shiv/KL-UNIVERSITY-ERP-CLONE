import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/storage/app_database.dart';
import '../../../core/storage/biometric_gate.dart';
import '../../../core/storage/secure_store.dart';
import '../data/auth_repository.dart';
import '../domain/auth_models.dart';

final authRepositoryProvider = Provider<AuthRepository>((ref) {
  return AuthRepository(ref.watch(apiClientProvider));
});

class AuthController extends StateNotifier<AuthSession> {
  AuthController(this._ref) : super(const AuthSession.unauthenticated());

  final Ref _ref;
  bool _initialized = false;

  AuthRepository get _repo => _ref.read(authRepositoryProvider);
  SecureStore get _secure => _ref.read(secureStoreProvider);
  AppDatabase get _db => _ref.read(appDatabaseProvider);
  BiometricGate get _biometrics => _ref.read(biometricGateProvider);

  Future<void> initialize() async {
    if (_initialized) return;
    _initialized = true;
    final rememberedId = await _secure.readRememberedStudentId();
    final offlineId = await _secure.readLastOfflineStudentId();
    final candidateId = rememberedId.isNotEmpty ? rememberedId : offlineId;
    final cachedCount = candidateId.isNotEmpty ? await _db.countCachedModules(candidateId) : 0;

    try {
      final res = await _repo.checkSession();
      if (res.active) {
        await _secure.saveRememberedStudentId(res.studentId);
        await _secure.saveLastOfflineStudentId(res.studentId);
        state = AuthSession.authenticated(
          studentId: res.studentId,
          csrfToken: res.csrfToken,
        );
        return;
      }
      state = AuthSession.unauthenticated(
        rememberedStudentId: candidateId,
        hasOfflineSnapshot: cachedCount > 0,
      );
    } on ApiException catch (e) {
      state = AuthSession.unauthenticated(
        rememberedStudentId: candidateId,
        hasOfflineSnapshot: cachedCount > 0,
        errorMessage: e.isConnectivityIssue ? e.message : null,
        errorCode: e.code,
      );
    } catch (_) {
      state = AuthSession.unauthenticated(
        rememberedStudentId: candidateId,
        hasOfflineSnapshot: cachedCount > 0,
      );
    }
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

    if (rememberStudentId) {
      await _secure.saveRememberedStudentId(result.studentId);
    }
    await _secure.saveLastOfflineStudentId(result.studentId);

    _ref.read(sessionCacheProvider).ensureOwner(result.studentId);
    state = AuthSession.authenticated(
      studentId: result.studentId,
      csrfToken: result.csrfToken,
    );
  }

  /// Opens locally cached non-financial academic records when offline.
  /// Enforces platform biometric/device-credential authentication if enabled.
  Future<bool> enterOfflineMode() async {
    final candidateId = state.rememberedStudentId.isNotEmpty
        ? state.rememberedStudentId
        : await _secure.readLastOfflineStudentId();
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
    final remembered = await _secure.readRememberedStudentId();
    final cachedCount = remembered.isNotEmpty ? await _db.countCachedModules(remembered) : 0;
    state = AuthSession.unauthenticated(
      rememberedStudentId: remembered,
      hasOfflineSnapshot: cachedCount > 0,
      errorMessage: reason ?? 'Your ERP session expired. Please sign in again.',
      errorCode: 'SESSION_EXPIRED',
    );
  }

  Future<void> logout({bool clearOfflineCache = true}) async {
    final activeId = state.activeStudentId;
    await _repo.logout();
    _ref.read(sessionCacheProvider).clearAll();
    if (activeId.isNotEmpty && clearOfflineCache) {
      await _db.clearAllOnLogout(activeId);
      await _secure.clearAccountSessionState(activeId);
      await _secure.deleteOfflineCipherKey();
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
