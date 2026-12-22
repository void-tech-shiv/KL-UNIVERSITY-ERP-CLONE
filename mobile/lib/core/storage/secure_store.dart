import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Per-account user preferences stored in platform Keystore / EncryptedSharedPreferences.
/// Never stores plaintext ERP passwords, cookies, financial transactions, or marks.
class StudentPrefs {
  const StudentPrefs({
    this.nickname = '',
    this.currentYear = '',
    this.currentSemester = '',
    this.programmeId = '',
    this.academicSessionAuto = true,
    this.autoCheckUpdates = true,
    this.showCgpa = false,
    this.targetAttendance = 85.0,
    this.themeMode = 'system',
    this.performanceMode = 'auto',
    this.offlineModeEnabled = true,
    this.offlineLockEnabled = false,
  });

  final String nickname;
  final String currentYear;
  final String currentSemester;
  final String programmeId;
  final bool academicSessionAuto;
  final bool autoCheckUpdates;
  final bool showCgpa;
  final double targetAttendance;
  final String themeMode; // 'light' | 'dark' | 'system'
  final String performanceMode; // 'auto' | 'high' | 'battery'
  final bool offlineModeEnabled;
  final bool offlineLockEnabled;

  StudentPrefs copyWith({
    String? nickname,
    String? currentYear,
    String? currentSemester,
    String? programmeId,
    bool? academicSessionAuto,
    bool? autoCheckUpdates,
    bool? showCgpa,
    double? targetAttendance,
    String? themeMode,
    String? performanceMode,
    bool? offlineModeEnabled,
    bool? offlineLockEnabled,
  }) {
    return StudentPrefs(
      nickname: nickname ?? this.nickname,
      currentYear: currentYear ?? this.currentYear,
      currentSemester: currentSemester ?? this.currentSemester,
      programmeId: programmeId ?? this.programmeId,
      academicSessionAuto: academicSessionAuto ?? this.academicSessionAuto,
      autoCheckUpdates: autoCheckUpdates ?? this.autoCheckUpdates,
      showCgpa: showCgpa ?? this.showCgpa,
      targetAttendance: targetAttendance ?? this.targetAttendance,
      themeMode: themeMode ?? this.themeMode,
      performanceMode: performanceMode ?? this.performanceMode,
      offlineModeEnabled: offlineModeEnabled ?? this.offlineModeEnabled,
      offlineLockEnabled: offlineLockEnabled ?? this.offlineLockEnabled,
    );
  }

  Map<String, dynamic> toJson() => {
        'nickname': nickname,
        'currentYear': currentYear,
        'currentSemester': currentSemester,
        'programmeId': programmeId,
        'academicSessionAuto': academicSessionAuto,
        'autoCheckUpdates': autoCheckUpdates,
        'showCgpa': showCgpa,
        'targetAttendance': targetAttendance,
        'themeMode': themeMode,
        'performanceMode': performanceMode,
        'offlineModeEnabled': offlineModeEnabled,
        'offlineLockEnabled': offlineLockEnabled,
      };

  factory StudentPrefs.fromJson(Map<String, dynamic> json) {
    final targetRaw = (json['targetAttendance'] as num?)?.toDouble() ?? 85.0;
    return StudentPrefs(
      nickname: (json['nickname']?.toString() ?? '').trim().replaceAll(RegExp(r'\s+'), ' '),
      currentYear: (json['currentYear']?.toString() ?? '').trim(),
      currentSemester: (json['currentSemester']?.toString() ?? '').trim(),
      programmeId: (json['programmeId']?.toString() ?? '').trim(),
      academicSessionAuto: json['academicSessionAuto'] != false,
      autoCheckUpdates: json['autoCheckUpdates'] != false,
      showCgpa: json['showCgpa'] == true,
      targetAttendance: targetRaw.clamp(50.0, 99.0),
      themeMode: const {'light', 'dark', 'system'}.contains(json['themeMode'])
          ? json['themeMode'].toString()
          : 'system',
      performanceMode: const {'auto', 'high', 'battery'}.contains(json['performanceMode'])
          ? json['performanceMode'].toString()
          : 'auto',
      offlineModeEnabled: json['offlineModeEnabled'] != false,
      offlineLockEnabled: json['offlineLockEnabled'] == true,
    );
  }
}

abstract class SecureStorageBackend {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

class FlutterSecureStorageBackend implements SecureStorageBackend {
  FlutterSecureStorageBackend()
      : _storage = const FlutterSecureStorage(
          aOptions: AndroidOptions(encryptedSharedPreferences: true),
        );

  final FlutterSecureStorage _storage;

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<void> write(String key, String value) =>
      _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

class InMemorySecureStorageBackend implements SecureStorageBackend {
  final Map<String, String> _map = {};

  @override
  Future<String?> read(String key) async => _map[key];

  @override
  Future<void> write(String key, String value) async => _map[key] = value;

  @override
  Future<void> delete(String key) async => _map.remove(key);
}

class SecureStore {
  SecureStore({SecureStorageBackend? backend})
      : _backend = backend ?? FlutterSecureStorageBackend();

  final SecureStorageBackend _backend;

  static const _rememberedIdKey = 'attendly.rememberedStudentId.v1';
  static const _rememberLoginKey = 'attendly.rememberLogin.v1';
  static const _rememberDeviceKey = 'attendly.rememberDevice.v1';
  static const _savedPasswordPrefix = 'attendly.savedPassword.v1.';
  static const _dismissedUpdateVersionKey = 'attendly.dismissedUpdateVersion.v1';
  static const _lastOfflineIdKey = 'attendly.lastOfflineStudentId.v1';
  static const _offlineCipherKeyKey = 'attendly.offlineCipherKey.v1';
  static const _prefsPrefix = 'attendly.prefs.v2.';
  static const _cloudVersionPrefix = 'attendly.cloudPrefsVer.v1.';
  static const _notifPrefsPrefix = 'attendly.notifPrefs.v2.';
  static const _deviceIdKey = 'attendly.deviceId.v1';
  static const _pushConsentKey = 'attendly.pushConsent.v1';
  static final _studentIdRe = RegExp(r'^[0-9]{5,24}$');

  Future<Uint8List> readOrCreateOfflineCipherKeyBytes() async {
    final existing = (await _backend.read(_offlineCipherKeyKey) ?? '').trim();
    if (existing.isNotEmpty) {
      try {
        final decoded = base64Url.decode(existing);
        if (decoded.length == 32) {
          return Uint8List.fromList(decoded);
        }
      } catch (_) {
        // Regenerate corrupted key cleanly; stale undecryptable cache rows fail closed.
      }
    }
    final rng = Random.secure();
    final keyBytes = Uint8List.fromList(
      List<int>.generate(32, (_) => rng.nextInt(256)),
    );
    await _backend.write(_offlineCipherKeyKey, base64Url.encode(keyBytes));
    return keyBytes;
  }

  Future<void> deleteOfflineCipherKey() async {
    await _backend.delete(_offlineCipherKeyKey);
  }

  Future<bool> readRememberLogin() async {
    try {
      final raw = (await _backend.read(_rememberLoginKey) ?? '').trim().toLowerCase();
      if (raw == 'false' || raw == '0') return false;
      return true;
    } catch (_) {
      return true;
    }
  }

  Future<void> saveRememberLogin(bool enabled) async {
    await _backend.write(_rememberLoginKey, enabled ? 'true' : 'false');
    if (!enabled) {
      await _backend.delete(_rememberedIdKey);
    }
  }

  Future<String> readRememberedStudentId() async {
    try {
      if (!await readRememberLogin()) return '';
      final raw = (await _backend.read(_rememberedIdKey) ?? '').trim();
      return _studentIdRe.hasMatch(raw) ? raw : '';
    } catch (_) {
      return '';
    }
  }

  Future<void> saveRememberedStudentId(String studentId) async {
    final trimmed = studentId.trim();
    if (_studentIdRe.hasMatch(trimmed)) {
      await _backend.write(_rememberedIdKey, trimmed);
    } else {
      await _backend.delete(_rememberedIdKey);
    }
  }

  Future<String?> readCookieBlob(String key) async {
    try {
      return await _backend.read(key);
    } catch (_) {
      return null;
    }
  }

  Future<void> writeCookieBlob(String key, String value) async {
    await _backend.write(key, value);
  }

  Future<void> deleteCookieBlob(String key) async {
    await _backend.delete(key);
  }

  Future<String> readLastOfflineStudentId() async {
    try {
      final raw = (await _backend.read(_lastOfflineIdKey) ?? '').trim();
      return _studentIdRe.hasMatch(raw) ? raw : '';
    } catch (_) {
      return '';
    }
  }

  Future<void> saveLastOfflineStudentId(String? studentId) async {
    final trimmed = (studentId ?? '').trim();
    if (_studentIdRe.hasMatch(trimmed)) {
      await _backend.write(_lastOfflineIdKey, trimmed);
    } else {
      await _backend.delete(_lastOfflineIdKey);
    }
  }

  Future<StudentPrefs> readPrefs(String studentId) async {
    if (studentId.isEmpty) return const StudentPrefs();
    try {
      final raw = await _backend.read('$_prefsPrefix$studentId');
      if (raw == null || raw.isEmpty) return const StudentPrefs();
      final decoded = jsonDecode(raw);
      if (decoded is Map<String, dynamic>) {
        return StudentPrefs.fromJson(decoded);
      }
      return const StudentPrefs();
    } catch (_) {
      return const StudentPrefs();
    }
  }

  Future<void> writePrefs(String studentId, StudentPrefs prefs) async {
    if (studentId.isEmpty) return;
    await _backend.write('$_prefsPrefix$studentId', jsonEncode(prefs.toJson()));
  }

  Future<Map<String, dynamic>?> readNotificationPrefsJson(String studentId) async {
    if (studentId.isEmpty) return null;
    try {
      final raw = await _backend.read('$_notifPrefsPrefix$studentId');
      if (raw == null || raw.isEmpty) return null;
      final decoded = jsonDecode(raw);
      return decoded is Map<String, dynamic> ? decoded : null;
    } catch (_) {
      return null;
    }
  }

  Future<void> writeNotificationPrefsJson(
    String studentId,
    Map<String, dynamic> json,
  ) async {
    if (studentId.isEmpty) return;
    await _backend.write('$_notifPrefsPrefix$studentId', jsonEncode(json));
  }

  Future<int> readCloudSettingsVersion(String studentId) async {
    if (studentId.isEmpty) return 1;
    final raw = await _backend.read('$_cloudVersionPrefix$studentId');
    final parsed = int.tryParse((raw ?? '').trim());
    return parsed != null && parsed >= 1 ? parsed : 1;
  }

  Future<void> writeCloudSettingsVersion(String studentId, int version) async {
    if (studentId.isEmpty) return;
    await _backend.write('$_cloudVersionPrefix$studentId', '$version');
  }

  Future<String> readOrCreateDeviceId() async {
    final existing = (await _backend.read(_deviceIdKey) ?? '').trim();
    if (existing.length >= 8) return existing;
    final rng = Random.secure();
    final bytes = List<int>.generate(12, (_) => rng.nextInt(256));
    final created = 'dev_${base64Url.encode(bytes).replaceAll(RegExp(r'[^a-zA-Z0-9_-]'), '')}';
    await _backend.write(_deviceIdKey, created);
    return created;
  }

  Future<bool> readPushConsent() async {
    final raw = (await _backend.read(_pushConsentKey) ?? '').trim().toLowerCase();
    return raw == 'true' || raw == '1';
  }

  Future<void> writePushConsent(bool consent) async {
    await _backend.write(_pushConsentKey, consent ? 'true' : 'false');
  }

  Future<void> clearAccountSessionState(String studentId) async {
    await _backend.delete(_lastOfflineIdKey);
    if (studentId.isNotEmpty) {
      await _backend.delete('$_cloudVersionPrefix$studentId');
      await _backend.delete('$_savedPasswordPrefix$studentId');
    }
  }

  Future<bool> readRememberDevice() async {
    try {
      final raw = (await _backend.read(_rememberDeviceKey) ?? '').trim().toLowerCase();
      if (raw == 'true' || raw == '1') return true;
      return false;
    } catch (_) {
      return false;
    }
  }

  Future<void> saveRememberDevice(bool enabled) async {
    await _backend.write(_rememberDeviceKey, enabled ? 'true' : 'false');
    if (!enabled) {
      final remembered = await readRememberedStudentId();
      if (remembered.isNotEmpty) {
        await deleteSavedPassword(remembered);
      }
    }
  }

  Future<void> saveSavedPassword(String studentId, String password) async {
    final trimmedId = studentId.trim();
    if (!_studentIdRe.hasMatch(trimmedId) || password.isEmpty || password.length > 256) {
      return;
    }
    await _backend.write('$_savedPasswordPrefix$trimmedId', password);
  }

  Future<String?> readSavedPassword(String studentId) async {
    final trimmedId = studentId.trim();
    if (!_studentIdRe.hasMatch(trimmedId)) return null;
    try {
      final raw = await _backend.read('$_savedPasswordPrefix$trimmedId');
      if (raw == null || raw.isEmpty) return null;
      return raw;
    } catch (_) {
      return null;
    }
  }

  Future<void> deleteSavedPassword(String studentId) async {
    final trimmedId = studentId.trim();
    if (trimmedId.isEmpty) return;
    await _backend.delete('$_savedPasswordPrefix$trimmedId');
  }

  Future<bool> hasSavedCredentials(String studentId) async {
    final pwd = await readSavedPassword(studentId);
    return pwd != null && pwd.isNotEmpty;
  }

  Future<int?> readDismissedUpdateVersionCode() async {
    try {
      final raw = (await _backend.read(_dismissedUpdateVersionKey) ?? '').trim();
      final parsed = int.tryParse(raw);
      return parsed != null && parsed > 0 ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  Future<void> saveDismissedUpdateVersionCode(int? versionCode) async {
    if (versionCode == null || versionCode <= 0) {
      await _backend.delete(_dismissedUpdateVersionKey);
      return;
    }
    await _backend.write(_dismissedUpdateVersionKey, '$versionCode');
  }
}
