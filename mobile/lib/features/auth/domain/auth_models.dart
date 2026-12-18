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
  const AuthSession.unauthenticated({
    this.rememberedStudentId = '',
    this.hasOfflineSnapshot = false,
    this.errorMessage,
    this.errorCode,
  })  : isAuthenticated = false,
        isOfflineMode = false,
        studentId = '',
        csrfToken = '';

  const AuthSession.authenticated({
    required this.studentId,
    required this.csrfToken,
  })  : isAuthenticated = true,
        isOfflineMode = false,
        rememberedStudentId = studentId,
        hasOfflineSnapshot = false,
        errorMessage = null,
        errorCode = null;

  const AuthSession.offline({
    required this.studentId,
  })  : isAuthenticated = false,
        isOfflineMode = true,
        csrfToken = '',
        rememberedStudentId = studentId,
        hasOfflineSnapshot = true,
        errorMessage = null,
        errorCode = null;

  final bool isAuthenticated;
  final bool isOfflineMode;
  final String studentId;
  final String csrfToken;
  final String rememberedStudentId;
  final bool hasOfflineSnapshot;
  final String? errorMessage;
  final String? errorCode;

  bool get canEnterWorkspace => isAuthenticated || isOfflineMode;

  String get activeStudentId => studentId.isNotEmpty ? studentId : rememberedStudentId;
}
