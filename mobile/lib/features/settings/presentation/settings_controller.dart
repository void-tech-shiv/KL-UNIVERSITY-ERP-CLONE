import 'dart:async';

import 'package:dio/dio.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/providers/core_providers.dart';
import '../../../core/storage/secure_store.dart';
import '../../auth/presentation/auth_controller.dart';
import '../data/update_repository.dart';
import '../domain/update_models.dart';

final themeOverrideProvider = StateProvider<ThemeMode?>((ref) => null);

final updateRepositoryProvider = Provider<UpdateRepository>((ref) {
  return UpdateRepository(ref.watch(apiClientProvider));
});

class SettingsController extends StateNotifier<StudentPrefs> {
  SettingsController(this._ref) : super(const StudentPrefs()) {
    _loadForCurrentStudent();
  }

  final Ref _ref;
  static const _displayChannel = MethodChannel('in.voidtech.attendly/display');

  String get _studentId => _ref.read(authControllerProvider).activeStudentId;

  Future<void> reload() => _loadForCurrentStudent();

  Future<void> _loadForCurrentStudent() async {
    final id = _studentId;
    if (id.isEmpty) {
      state = const StudentPrefs();
      return;
    }
    final loaded = await _ref.read(secureStoreProvider).readPrefs(id);
    state = loaded;
    await _applyPerformanceMode(loaded.performanceMode);
  }

  Future<void> updatePrefs(StudentPrefs next) async {
    state = next;
    final id = _studentId;
    if (id.isNotEmpty) {
      await _ref.read(secureStoreProvider).writePrefs(id, next);
    }
    unawaited(_applyPerformanceMode(next.performanceMode));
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
  CancelToken? _downloadCancelToken;
  int? _promptedVersionCode;

  bool get isChecking => _checking;

  Future<AppUpdateEvaluation?> checkOnStartupOnce() async {
    final prefs = _ref.read(settingsControllerProvider);
    if (!prefs.autoCheckUpdates) return state;
    final last = _lastCheckedAt;
    if (last != null &&
        DateTime.now().difference(last) < const Duration(hours: 6) &&
        state != null) {
      return state;
    }
    return check();
  }

  bool shouldPresentPromptFor(AppUpdateEvaluation eval) {
    if (!eval.updateAvailable || eval.availableVersionCode == null) return false;
    return _promptedVersionCode != eval.availableVersionCode;
  }

  void markPromptDismissed(int? versionCode) {
    _promptedVersionCode = versionCode;
  }

  Future<AppUpdateEvaluation> check() async {
    if (_checking && state != null) return state!;
    _checking = true;
    final repo = _ref.read(updateRepositoryProvider);
    final pkg = await repo.readInstalledPackage();
    state = AppUpdateEvaluation(
      state: UpdateCheckState.checking,
      statusText: 'Checking for updates...',
      installedVersionName: pkg.versionName,
      installedVersionCode: pkg.versionCode,
    );
    final result = await repo.checkForUpdates();
    _checking = false;
    _lastCheckedAt = DateTime.now();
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
    _downloadCancelToken?.cancel();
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
