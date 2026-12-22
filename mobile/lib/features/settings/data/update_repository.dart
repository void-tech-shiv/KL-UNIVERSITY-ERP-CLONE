import 'dart:io';
import 'dart:isolate';

import 'package:crypto/crypto.dart';
import 'package:dio/dio.dart';
import 'package:flutter/services.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../../../core/config/app_config.dart';
import '../../../core/network/api_client.dart';
import '../domain/update_models.dart';

class NativeUpdaterDeviceInfo {
  const NativeUpdaterDeviceInfo({
    required this.packageName,
    required this.abis,
    required this.availableCacheBytes,
    required this.installedSignerSha256,
  });

  final String packageName;
  final List<String> abis;
  final int availableCacheBytes;
  final String installedSignerSha256;
}

abstract class UpdatePlatformBridge {
  Future<({String versionName, int versionCode})> readInstalledPackage();
  Future<NativeUpdaterDeviceInfo> getDeviceInfo();
  Future<String> getApkUpdatesDirectory();
  Future<ApkArchiveInspection?> inspectApk(String filePath);
  Future<bool> canRequestPackageInstalls();
  Future<void> openUnknownSourcesSettings();
  Future<bool> launchInstaller(String filePath);
  Future<void> cleanupApkCache();
  Future<String> computeFileSha256(String filePath);
}

class MethodChannelUpdatePlatformBridge implements UpdatePlatformBridge {
  static const _channel = MethodChannel('in.voidtech.attendly/updater');

  @override
  Future<({String versionName, int versionCode})> readInstalledPackage() async {
    try {
      final info = await PackageInfo.fromPlatform();
      final code = int.tryParse(info.buildNumber) ?? 18;
      return (
        versionName: info.version.isNotEmpty ? info.version : '1.4.0',
        versionCode: code,
      );
    } catch (_) {
      return (versionName: '1.4.0', versionCode: 18);
    }
  }

  @override
  Future<NativeUpdaterDeviceInfo> getDeviceInfo() async {
    try {
      final map = await _channel.invokeMapMethod<String, dynamic>('getDeviceInfo');
      return NativeUpdaterDeviceInfo(
        packageName: map?['packageName']?.toString() ?? UpdatePackageVerifier.expectedPackageId,
        abis: (map?['abis'] as List? ?? const ['arm64-v8a'])
            .map((e) => e.toString())
            .toList(growable: false),
        availableCacheBytes: (map?['availableCacheBytes'] as num?)?.toInt() ?? -1,
        installedSignerSha256: map?['installedSignerSha256']?.toString() ?? '',
      );
    } catch (_) {
      return const NativeUpdaterDeviceInfo(
        packageName: UpdatePackageVerifier.expectedPackageId,
        abis: ['arm64-v8a', 'universal'],
        availableCacheBytes: -1,
        installedSignerSha256: '',
      );
    }
  }

  @override
  Future<String> getApkUpdatesDirectory() async {
    final cacheRoot = await getTemporaryDirectory();
    final dir = Directory(p.join(cacheRoot.path, 'apk_updates'));
    if (!await dir.exists()) {
      await dir.create(recursive: true);
    }
    return dir.path;
  }

  @override
  Future<ApkArchiveInspection?> inspectApk(String filePath) async {
    try {
      final map = await _channel.invokeMapMethod<String, dynamic>(
        'inspectApk',
        {'filePath': filePath},
      );
      if (map == null) return null;
      return ApkArchiveInspection(
        packageName: map['packageName']?.toString() ?? '',
        versionCode: (map['versionCode'] as num?)?.toInt() ?? 0,
        versionName: map['versionName']?.toString() ?? '',
        signerSha256: map['signerSha256']?.toString() ?? '',
      );
    } catch (_) {
      return null;
    }
  }

  @override
  Future<bool> canRequestPackageInstalls() async {
    try {
      return await _channel.invokeMethod<bool>('canRequestPackageInstalls') ?? false;
    } catch (_) {
      return false;
    }
  }

  @override
  Future<void> openUnknownSourcesSettings() async {
    try {
      await _channel.invokeMethod<void>('openUnknownSourcesSettings');
    } catch (_) {}
  }

  @override
  Future<bool> launchInstaller(String filePath) async {
    final res = await _channel.invokeMethod<bool>(
      'installApk',
      {'filePath': filePath},
    );
    return res == true;
  }

  @override
  Future<void> cleanupApkCache() async {
    try {
      await _channel.invokeMethod<void>('cleanupApkCache');
    } catch (_) {}
  }

  @override
  Future<String> computeFileSha256(String filePath) {
    return Isolate.run(() async {
      final file = File(filePath);
      final digest = await sha256.bind(file.openRead()).first;
      return digest.toString();
    });
  }
}

class UpdateRepository {
  UpdateRepository(
    this._api, {
    UpdatePlatformBridge? platformBridge,
  }) : _bridge = platformBridge ?? MethodChannelUpdatePlatformBridge();

  final AttendlyApiClient _api;
  final UpdatePlatformBridge _bridge;

  static const int _storageHeadroomBytes = 12 * 1024 * 1024;

  UpdatePlatformBridge get bridge => _bridge;

  Future<({String versionName, int versionCode})> readInstalledPackage() =>
      _bridge.readInstalledPackage();

  Future<AppUpdateEvaluation> checkForUpdates({CancelToken? cancelToken}) async {
    final pkg = await _bridge.readInstalledPackage();
    final deviceInfo = await _bridge.getDeviceInfo();
    try {
      final json = await _api.getJson(
        AppConfig.updateManifestPath,
        queryParameters: {
          '_ts': DateTime.now().millisecondsSinceEpoch.toString(),
        },
        headers: const {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Pragma': 'no-cache',
        },
        cancelToken: cancelToken,
        maxRetries: 1,
      );
      final manifest = AppUpdateManifest.fromJson(json);
      return AppUpdateEvaluation.evaluate(
        manifest: manifest,
        installedVersionCode: pkg.versionCode,
        installedVersionName: pkg.versionName,
        deviceAbis: deviceInfo.abis,
      );
    } on ApiException catch (e) {
      if (e.statusCode == 404) {
        return AppUpdateEvaluation.evaluate(
          manifest: null,
          installedVersionCode: pkg.versionCode,
          installedVersionName: pkg.versionName,
        );
      }
      return AppUpdateEvaluation(
        state: UpdateCheckState.error,
        statusText: 'Unable to check for updates. Please retry.',
        installedVersionName: pkg.versionName,
        installedVersionCode: pkg.versionCode,
      );
    } catch (_) {
      return AppUpdateEvaluation(
        state: UpdateCheckState.error,
        statusText: 'Unable to check for updates. Please retry.',
        installedVersionName: pkg.versionName,
        installedVersionCode: pkg.versionCode,
      );
    }
  }

  /// Downloads the verified APK to temporary cache directory with progress reporting,
  /// checks free storage beforehand, verifies SHA-256 off the UI thread, and validates
  /// Android package ID + versionCode + signing identity.
  Future<({
    bool ok,
    String? apkPath,
    String errorMessage,
    bool isVerificationFailure,
  })> downloadAndVerifyUpdate({
    required AppUpdateEvaluation evaluation,
    required void Function(int received, int total) onProgress,
    CancelToken? cancelToken,
  }) async {
    final url = evaluation.downloadUrl;
    if (!AppUpdateEvaluation.isApprovedDownloadUrl(url)) {
      return (
        ok: false,
        apkPath: null,
        errorMessage: 'Blocked unverified update download source.',
        isVerificationFailure: true,
      );
    }

    final deviceInfo = await _bridge.getDeviceInfo();
    final expectedBytes = evaluation.sizeBytes ?? 0;
    if (deviceInfo.availableCacheBytes >= 0 &&
        expectedBytes > 0 &&
        deviceInfo.availableCacheBytes < expectedBytes + _storageHeadroomBytes) {
      return (
        ok: false,
        apkPath: null,
        errorMessage:
            'Insufficient storage space (${AppUpdateEvaluation.formatBytes(deviceInfo.availableCacheBytes)} free). Free up space and retry.',
        isVerificationFailure: false,
      );
    }

    await _bridge.cleanupApkCache();
    final dirPath = await _bridge.getApkUpdatesDirectory();
    final filePath = p.join(
      dirPath,
      'klattendly_${evaluation.availableVersionCode ?? 'update'}.apk',
    );

    try {
      await _api.downloadToFile(
        url!,
        filePath,
        cancelToken: cancelToken,
        receiveTimeout: const Duration(minutes: 4),
        onReceiveProgress: (received, total) {
          onProgress(received, total > 0 ? total : expectedBytes);
        },
      );
    } on DioException catch (e) {
      await _safeDelete(filePath);
      if (e.type == DioExceptionType.cancel) {
        return (
          ok: false,
          apkPath: null,
          errorMessage: 'Download cancelled.',
          isVerificationFailure: false,
        );
      }
      return (
        ok: false,
        apkPath: null,
        errorMessage: 'Download interrupted. Check connection and retry.',
        isVerificationFailure: false,
      );
    } catch (_) {
      await _safeDelete(filePath);
      return (
        ok: false,
        apkPath: null,
        errorMessage: 'Failed to download APK package.',
        isVerificationFailure: false,
      );
    }

    final downloadedFile = File(filePath);
    if (!await downloadedFile.exists() || await downloadedFile.length() == 0) {
      await _safeDelete(filePath);
      return (
        ok: false,
        apkPath: null,
        errorMessage: 'Downloaded APK file is empty or missing.',
        isVerificationFailure: true,
      );
    }

    if (cancelToken?.isCancelled ?? false) {
      await _safeDelete(filePath);
      return (
        ok: false,
        apkPath: null,
        errorMessage: 'Download cancelled.',
        isVerificationFailure: false,
      );
    }

    final actualSha = await _bridge.computeFileSha256(filePath);
    if (cancelToken?.isCancelled ?? false) {
      await _safeDelete(filePath);
      return (
        ok: false,
        apkPath: null,
        errorMessage: 'Download cancelled.',
        isVerificationFailure: false,
      );
    }

    final inspection = await _bridge.inspectApk(filePath);
    if (cancelToken?.isCancelled ?? false) {
      await _safeDelete(filePath);
      return (
        ok: false,
        apkPath: null,
        errorMessage: 'Download cancelled.',
        isVerificationFailure: false,
      );
    }
    if (inspection == null) {
      await _safeDelete(filePath);
      return (
        ok: false,
        apkPath: null,
        errorMessage: 'Downloaded file is not a valid Android APK package.',
        isVerificationFailure: true,
      );
    }

    final effectiveManifestSigner =
        (deviceInfo.installedSignerSha256.trim().isEmpty &&
                evaluation.signingIdentity.trim().isEmpty)
            ? AppConfig.expectedCiSignerSha256
            : evaluation.signingIdentity;

    final verifyResult = UpdatePackageVerifier.verify(
      actualFileSha256: actualSha,
      expectedSha256: evaluation.sha256,
      inspection: inspection,
      installedVersionCode: evaluation.installedVersionCode,
      expectedPackageName: deviceInfo.packageName,
      installedSignerSha256: deviceInfo.installedSignerSha256,
      manifestSigningIdentity: effectiveManifestSigner,
    );

    if (!verifyResult.valid) {
      await _safeDelete(filePath);
      return (
        ok: false,
        apkPath: null,
        errorMessage: verifyResult.reason,
        isVerificationFailure: true,
      );
    }

    return (
      ok: true,
      apkPath: filePath,
      errorMessage: '',
      isVerificationFailure: false,
    );
  }

  Future<bool> canRequestPackageInstalls() => _bridge.canRequestPackageInstalls();
  Future<void> openUnknownSourcesSettings() => _bridge.openUnknownSourcesSettings();
  Future<bool> launchInstaller(String filePath) => _bridge.launchInstaller(filePath);
  Future<void> cleanupApkCache() => _bridge.cleanupApkCache();

  Future<void> _safeDelete(String filePath) async {
    try {
      final f = File(filePath);
      if (await f.exists()) await f.delete();
    } catch (_) {}
  }
}
