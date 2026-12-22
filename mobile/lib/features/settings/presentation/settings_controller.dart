import 'dart:async';

import 'package:dio/dio.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/providers/core_providers.dart';
import '../../../core/storage/secure_store.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../cloud_sync/data/cloud_v8_repository.dart';
import '../../cloud_sync/presentation/cloud_v8_providers.dart';
import '../../notifications/presentation/notifications_controller.dart';
import '../data/update_repository.dart';
import '../domain/update_models.dart';

final themeOverrideProvider = StateProvider<ThemeMode?>((ref) => null);

final updateRepositoryProvider = Provider<UpdateRepository>((ref) {
  return UpdateRepository(ref.watch(apiClientProvider));
});

final cloudSyncStatusProvider = StateProvider<String>((ref) => 'Local only');
final cloudSettingsVersionProvider = StateProvider<int>((ref) => 1);
final cloudConflictNoticeProvider = StateProvider<String>((ref) => '');

class SettingsController extends StateNotifier<StudentPrefs> {
  SettingsController(this._ref) : super(const StudentPrefs()) {
    _loadForCurrentStudent();
  }

  final Ref _ref;
  static const _displayChannel = MethodChannel('in.voidtech.attendly/display');
  Timer? _cloudDebounce;
  bool _cloudHydrated = false;
  bool _localWritten = false;

  String get _studentId => _ref.read(authControllerProvider).activeStudentId;

  @override
  void dispose() {
    _cloudDebounce?.cancel();
    super.dispose();
  }

  Future<void> reload() => _loadForCurrentStudent();

  Future<void> _loadForCurrentStudent() async {
    final id = _studentId;
    if (id.isEmpty) {
      if (mounted && !_localWritten) state = const StudentPrefs();
      return;
    }
    final secure = _ref.read(secureStoreProvider);
    final loaded = await secure.readPrefs(id);
    final ver = await secure.readCloudSettingsVersion(id);
    if (!mounted || _localWritten) return;
    state = loaded;
    _ref.read(cloudSettingsVersionProvider.notifier).state = ver;
    unawaited(_applyPerformanceMode(loaded.performanceMode));
  }

  Future<void> syncFromCloud() async {
    final id = _studentId;
    if (!mounted || id.isEmpty) return;
    final flags = await _ref.read(remoteFeatureFlagsProvider.notifier).refresh();
    if (!mounted || !flags.cloudSettingsSync) {
      if (mounted) {
        _ref.read(cloudSyncStatusProvider.notifier).state = 'Disabled remotely';
      }
      _cloudHydrated = true;
      return;
    }

    try {
      final res = await _ref.read(cloudV8RepositoryProvider).fetchCloudPreferences();
      if (!mounted) return;
      if (res.disabled) {
        _ref.read(cloudSyncStatusProvider.notifier).state = 'Local only';
        _cloudHydrated = true;
        return;
      }
      if (res.exists && res.settings != null) {
        await _applyServerSettings(id, res.settings!);
        if (mounted) {
          _ref.read(cloudSyncStatusProvider.notifier).state = 'Synced with cloud';
        }
      } else {
        if (mounted) {
          _ref.read(cloudSyncStatusProvider.notifier).state = 'Ready to sync';
        }
      }
    } catch (_) {
      if (mounted) {
        _ref.read(cloudSyncStatusProvider.notifier).state = 'Saved locally (offline)';
      }
    } finally {
      _cloudHydrated = true;
    }
  }

  Future<void> _applyServerSettings(String id, Map<String, dynamic> raw) async {
    final ver = (raw['settingsVersion'] as num?)?.toInt() ?? 1;
    final merged = state.copyWith(
      nickname: raw['nickname']?.toString() ?? state.nickname,
      themeMode: const {'light', 'dark', 'system'}.contains(raw['theme']?.toString())
          ? raw['theme'].toString()
          : state.themeMode,
      targetAttendance:
          (raw['attendanceTarget'] as num?)?.toDouble().clamp(50.0, 99.0) ??
              state.targetAttendance,
      academicSessionAuto: raw['academicSessionMode']?.toString() != 'manual',
      currentYear: raw['selectedAcademicYear']?.toString() ?? state.currentYear,
      currentSemester: raw['selectedSemester']?.toString() ?? state.currentSemester,
      programmeId: raw['programmePreference']?.toString() ?? state.programmeId,
      showCgpa: raw['showCgpa'] == true,
    );
    state = merged;
    final secure = _ref.read(secureStoreProvider);
    await secure.writePrefs(id, merged);
    await secure.writeCloudSettingsVersion(id, ver);
    if (mounted) {
      _ref.read(cloudSettingsVersionProvider.notifier).state = ver;
    }
    if (raw['notificationPreferences'] is Map<String, dynamic>) {
      await _ref
          .read(notificationsControllerProvider.notifier)
          .applySyncedPrefs(raw['notificationPreferences'] as Map<String, dynamic>);
    }
  }

  Future<void> updatePrefs(StudentPrefs next) async {
    _localWritten = true;
    state = next;
    final id = _studentId;
    if (id.isNotEmpty) {
      await _ref.read(secureStoreProvider).writePrefs(id, next);
      _scheduleCloudPatch(id, next);
    }
    unawaited(_applyPerformanceMode(next.performanceMode));
  }

  void notifyNotificationPrefsChanged() {
    final id = _studentId;
    if (id.isNotEmpty) {
      _scheduleCloudPatch(id, state);
    }
  }

  void _scheduleCloudPatch(String studentId, StudentPrefs prefs) {
    if (!_cloudHydrated) return;
    final flags = _ref.read(remoteFeatureFlagsProvider);
    if (!flags.cloudSettingsSync) return;

    _cloudDebounce?.cancel();
    _cloudDebounce = Timer(const Duration(milliseconds: 700), () async {
      await pushNowToCloud(studentId: studentId, prefs: prefs);
    });
  }

  Future<void> pushNowToCloud({
    String? studentId,
    StudentPrefs? prefs,
    bool resetToDefault = false,
    bool force = false,
  }) async {
    final id = studentId ?? _studentId;
    if (id.isEmpty) return;
    final current = prefs ?? state;
    final baseVersion = _ref.read(cloudSettingsVersionProvider);
    final notifJson = _ref.read(notificationsControllerProvider).prefs.toJson();

    final payload = <String, dynamic>{
      'nickname': current.nickname,
      'theme': current.themeMode,
      'attendanceTarget': current.targetAttendance.round(),
      'academicSessionMode': current.academicSessionAuto ? 'auto' : 'manual',
      'selectedAcademicYear': current.currentYear,
      'selectedSemester': current.currentSemester,
      'programmePreference': current.programmeId,
      'showCgpa': current.showCgpa,
      'notificationPreferences': notifJson,
      'baseVersion': baseVersion,
      if (resetToDefault) 'resetToDefault': true,
      if (force) 'force': true,
    };

    try {
      _ref.read(cloudSyncStatusProvider.notifier).state = 'Syncing...';
      final saved = await _ref.read(cloudV8RepositoryProvider).patchCloudPreferences(payload);
      final ver = (saved['settingsVersion'] as num?)?.toInt() ?? (baseVersion + 1);
      await _ref.read(secureStoreProvider).writeCloudSettingsVersion(id, ver);
      if (mounted) {
        _ref.read(cloudSettingsVersionProvider.notifier).state = ver;
        _ref.read(cloudSyncStatusProvider.notifier).state = 'Synced with cloud';
        _ref.read(cloudConflictNoticeProvider.notifier).state = '';
      }
    } on CloudSettingsConflictException catch (conflict) {
      await _applyServerSettings(id, conflict.serverSettings);
      if (mounted) {
        final serverVer = _ref.read(cloudSettingsVersionProvider);
        _ref.read(cloudSyncStatusProvider.notifier).state =
            'Adopted newer cloud settings (v$serverVer)';
        _ref.read(cloudConflictNoticeProvider.notifier).state =
            'Adopted newer cloud preferences saved from another device (v$serverVer).';
      }
    } catch (_) {
      if (mounted) {
        _ref.read(cloudSyncStatusProvider.notifier).state =
            'Saved locally (offline / deferred)';
      }
    }
  }

  Future<void> resetSyncedPreferencesToDefault() async {
    final id = _studentId;
    if (id.isEmpty) return;
    final clean = StudentPrefs(
      performanceMode: state.performanceMode,
      offlineModeEnabled: state.offlineModeEnabled,
      offlineLockEnabled: state.offlineLockEnabled,
      autoCheckUpdates: state.autoCheckUpdates,
    );
    state = clean;
    await _ref.read(secureStoreProvider).writePrefs(id, clean);
    await pushNowToCloud(
      studentId: id,
      prefs: clean,
      resetToDefault: true,
      force: true,
    );
  }

  Future<bool> deleteCloudSyncedPreferences() async {
    final id = _studentId;
    if (id.isEmpty) return false;
    final ok = await _ref.read(cloudV8RepositoryProvider).deleteCloudPreferences();
    if (ok && mounted) {
      await _ref.read(secureStoreProvider).writeCloudSettingsVersion(id, 1);
      _ref.read(cloudSettingsVersionProvider.notifier).state = 1;
      _ref.read(cloudSyncStatusProvider.notifier).state = 'Cloud copy deleted';
      _ref.read(cloudConflictNoticeProvider.notifier).state =
          'Deleted synchronized cloud preferences for this account.';
    }
    return ok;
  }

  Future<void> _applyPerformanceMode(String mode) async {
    try {
      await _displayChannel.invokeMethod('setPerformanceMode', {'mode': mode});
    } catch (_) {
      // Platform channel unavailable during widget tests.
    }
  }
}

final settingsControllerProvider =
    StateNotifierProvider<SettingsController, StudentPrefs>((ref) {
  ref.watch(authControllerProvider.select((s) => s.activeStudentId));
  return SettingsController(ref);
});

final effectiveThemeModeProvider = Provider<ThemeMode>((ref) {
  final override = ref.watch(themeOverrideProvider);
  if (override != null) return override;
  final mode = ref.watch(settingsControllerProvider.select((s) => s.themeMode));
  return switch (mode) {
    'light' => ThemeMode.light,
    'dark' => ThemeMode.dark,
    _ => ThemeMode.system,
  };
});

class UpdateController extends StateNotifier<AppUpdateEvaluation?> {
  UpdateController(this._ref) : super(null);
  final Ref _ref;

  bool _checking = false;
  DateTime? _lastCheckedAt;
  Future<AppUpdateEvaluation>? _checkInFlight;
  CancelToken? _downloadCancelToken;
  int? _promptedVersionCode;
  int? _dismissedVersionCode;
  bool _dismissedLoaded = false;

  bool get isChecking => _checking;

  @override
  void dispose() {
    _downloadCancelToken?.cancel();
    super.dispose();
  }

  Future<void> _ensureDismissedLoaded() async {
    if (_dismissedLoaded) return;
    _dismissedLoaded = true;
    _dismissedVersionCode =
        await _ref.read(secureStoreProvider).readDismissedUpdateVersionCode();
  }

  Future<AppUpdateEvaluation?> checkOnStartupOnce() async {
    await _ensureDismissedLoaded();
    final prefs = _ref.read(settingsControllerProvider);
    if (!prefs.autoCheckUpdates) return state;
    final last = _lastCheckedAt;
    if (last != null &&
        DateTime.now().difference(last) < const Duration(hours: 6) &&
        state != null &&
        state!.state != UpdateCheckState.error) {
      return state;
    }
    return check();
  }

  bool shouldPresentPromptFor(AppUpdateEvaluation eval) {
    if (!eval.updateAvailable || eval.availableVersionCode == null) return false;
    final code = eval.availableVersionCode!;
    return _promptedVersionCode != code && _dismissedVersionCode != code;
  }

  void markPromptDismissed(int? versionCode) {
    _promptedVersionCode = versionCode;
    _dismissedVersionCode = versionCode;
    unawaited(_ref.read(secureStoreProvider).saveDismissedUpdateVersionCode(versionCode));
  }

  Future<AppUpdateEvaluation> check() {
    final activeState = state;
    if (activeState != null &&
        (activeState.state == UpdateCheckState.downloading ||
            activeState.state == UpdateCheckState.verifying ||
            activeState.state == UpdateCheckState.readyToInstall)) {
      return Future.value(activeState);
    }
    if (_checkInFlight != null) return _checkInFlight!;
    final pending = _performCheck().whenComplete(() {
      _checking = false;
      _checkInFlight = null;
    });
    _checkInFlight = pending;
    return pending;
  }

  Future<AppUpdateEvaluation> _performCheck() async {
    _checking = true;
    final repo = _ref.read(updateRepositoryProvider);
    final pkg = await repo.readInstalledPackage();
    if (!mounted) {
      return AppUpdateEvaluation(
        state: UpdateCheckState.error,
        statusText: 'Update check cancelled.',
        installedVersionName: pkg.versionName,
        installedVersionCode: pkg.versionCode,
      );
    }
    state = AppUpdateEvaluation(
      state: UpdateCheckState.checking,
      statusText: 'Checking for updates...',
      installedVersionName: pkg.versionName,
      installedVersionCode: pkg.versionCode,
    );
    await _ensureDismissedLoaded();
    final result = await repo.checkForUpdates();
    if (!mounted) return result;
    _lastCheckedAt = DateTime.now();
    if (result.state == UpdateCheckState.available &&
        result.availableVersionCode != null &&
        _dismissedVersionCode != null &&
        result.availableVersionCode! > _dismissedVersionCode!) {
      _dismissedVersionCode = null;
      unawaited(_ref.read(secureStoreProvider).saveDismissedUpdateVersionCode(null));
    }
    state = result;
    return result;
  }

  Future<void> startDownloadAndInstall() async {
    final current = state;
    if (current == null || current.downloadUrl == null) return;
    if (current.state == UpdateCheckState.downloading ||
        current.state == UpdateCheckState.verifying) {
      return;
    }

    final repo = _ref.read(updateRepositoryProvider);
    _downloadCancelToken?.cancel();
    final cancelToken = CancelToken();
    _downloadCancelToken = cancelToken;

    state = current.copyWith(
      state: UpdateCheckState.downloading,
      statusText: 'Downloading KLAttendly v${current.availableVersionName ?? ''}...',
      downloadedBytes: 0,
      totalBytes: current.sizeBytes ?? 0,
      clearDownloadedApkPath: true,
    );

    final result = await repo.downloadAndVerifyUpdate(
      evaluation: current,
      cancelToken: cancelToken,
      onProgress: (received, total) {
        if (!mounted || cancelToken.isCancelled || _downloadCancelToken != cancelToken) {
          return;
        }
        final cur = state;
        if (cur != null && cur.state == UpdateCheckState.downloading) {
          final isComplete = total > 0 && received >= total;
          state = cur.copyWith(
            state: isComplete ? UpdateCheckState.verifying : UpdateCheckState.downloading,
            statusText: isComplete
                ? 'Verifying APK checksum and signing identity...'
                : 'Downloading KLAttendly v${cur.availableVersionName ?? ''}...',
            downloadedBytes: received,
            totalBytes: total > 0 ? total : cur.totalBytes,
          );
        }
      },
    );

    if (!mounted || cancelToken.isCancelled || _downloadCancelToken != cancelToken) {
      return;
    }

    if (!result.ok || result.apkPath == null) {
      state = current.copyWith(
        state: result.isVerificationFailure
            ? UpdateCheckState.verificationFailed
            : UpdateCheckState.error,
        statusText: result.errorMessage,
        downloadedBytes: 0,
        clearDownloadedApkPath: true,
      );
      return;
    }

    final canInstall = await repo.canRequestPackageInstalls();
    if (!mounted || cancelToken.isCancelled || _downloadCancelToken != cancelToken) {
      return;
    }
    state = current.copyWith(
      state: UpdateCheckState.readyToInstall,
      statusText: canInstall
          ? 'Verified APK ready to install.'
          : 'Grant install permission for KLAttendly to apply this verified update.',
      downloadedBytes: current.sizeBytes ?? current.totalBytes,
      downloadedApkPath: result.apkPath,
      requiresInstallPermission: !canInstall,
    );
  }

  void cancelDownload() {
    final activeToken = _downloadCancelToken;
    _downloadCancelToken = null;
    activeToken?.cancel();
    if (!mounted) return;
    final current = state;
    if (current != null &&
        (current.state == UpdateCheckState.downloading ||
            current.state == UpdateCheckState.verifying)) {
      state = current.copyWith(
        state: UpdateCheckState.available,
        statusText: 'Download cancelled.',
        downloadedBytes: 0,
        clearDownloadedApkPath: true,
      );
    }
  }

  Future<bool> triggerInstallerWithConsent() async {
    final current = state;
    final apkPath = current?.downloadedApkPath;
    if (current == null || apkPath == null) return false;

    final repo = _ref.read(updateRepositoryProvider);
    final allowed = await repo.canRequestPackageInstalls();
    if (!allowed) {
      state = current.copyWith(
        requiresInstallPermission: true,
        statusText:
            'Android requires "Install unknown apps" permission for KLAttendly before opening the installer.',
      );
      await repo.openUnknownSourcesSettings();
      return false;
    }
    state = current.copyWith(requiresInstallPermission: false);
    return repo.launchInstaller(apkPath);
  }

  Future<void> cleanupUpdates() async {
    await _ref.read(updateRepositoryProvider).cleanupApkCache();
  }
}

final updateControllerProvider =
    StateNotifierProvider<UpdateController, AppUpdateEvaluation?>((ref) {
  return UpdateController(ref);
});
