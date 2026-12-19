import 'dart:typed_data';

class ErpChallenge {
  const ErpChallenge({
    required this.csrfToken,
    required this.imageBytes,
  });

  final String csrfToken;
  final Uint8List imageBytes;
}

class AuthSession {
  const AuthSession.initializing({
    this.rememberedStudentId = '',
    this.hasOfflineSnapshot = false,
  })  : isInitializing = true,
        isAuthenticated = false,
        isOfflineMode = false,
        hasRecoverableError = false,
        studentId = '',
        csrfToken = '',
        errorMessage = null,
        errorCode = null;

  const AuthSession.recoverableError({
    this.rememberedStudentId = '',
    this.hasOfflineSnapshot = false,
    required String this.errorMessage,
    this.errorCode,
  })  : isInitializing = false,
        isAuthenticated = false,
        isOfflineMode = false,
        hasRecoverableError = true,
        studentId = '',
        csrfToken = '';

  const AuthSession.unauthenticated({
    this.rememberedStudentId = '',
    this.hasOfflineSnapshot = false,
    this.errorMessage,
    this.errorCode,
  })  : isInitializing = false,
        isAuthenticated = false,
        isOfflineMode = false,
        hasRecoverableError = false,
        studentId = '',
        csrfToken = '';

  const AuthSession.authenticated({
    required this.studentId,
    required this.csrfToken,
  })  : isInitializing = false,
        isAuthenticated = true,
        isOfflineMode = false,
        hasRecoverableError = false,
        rememberedStudentId = studentId,
        hasOfflineSnapshot = false,
        errorMessage = null,
        errorCode = null;

  const AuthSession.offline({
    required this.studentId,
  })  : isInitializing = false,
        isAuthenticated = false,
        isOfflineMode = true,
        hasRecoverableError = false,
        csrfToken = '',
        rememberedStudentId = studentId,
        hasOfflineSnapshot = true,
        errorMessage = null,
        errorCode = null;

  final bool isInitializing;
  final bool isAuthenticated;
  final bool isOfflineMode;
  final bool hasRecoverableError;
  final String studentId;
  final String csrfToken;
  final String rememberedStudentId;
  final bool hasOfflineSnapshot;
  final String? errorMessage;
  final String? errorCode;

  bool get canEnterWorkspace => isAuthenticated || isOfflineMode;

  String get activeStudentId => studentId.isNotEmpty ? studentId : rememberedStudentId;
}
