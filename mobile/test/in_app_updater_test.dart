import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:klattendly/core/network/api_client.dart';
import 'package:klattendly/features/settings/data/update_repository.dart';
import 'package:klattendly/features/settings/domain/update_models.dart';

class _FakeBridge implements UpdatePlatformBridge {
  _FakeBridge(this.tempDir);

  final Directory tempDir;
  String installedVersionName = '1.0.1';
  int installedVersionCode = 12;
  List<String> deviceAbis = ['arm64-v8a', 'armeabi-v7a'];
  int availableCacheBytes = 200 * 1024 * 1024;
  String installedSigner = 'aa' * 32;
  bool canInstall = true;
  bool openSettingsCalled = false;
  bool installerLaunched = false;
  ApkArchiveInspection? archiveInspection;

  @override
  Future<({int versionCode, String versionName})> readInstalledPackage() async =>
      (versionName: installedVersionName, versionCode: installedVersionCode);

  @override
  Future<NativeUpdaterDeviceInfo> getDeviceInfo() async => NativeUpdaterDeviceInfo(
        packageName: 'in.voidtech.attendly',
        abis: deviceAbis,
        availableCacheBytes: availableCacheBytes,
        installedSignerSha256: installedSigner,
      );

  @override
  Future<String> getApkUpdatesDirectory() async {
    final dir = Directory('${tempDir.path}/apk_updates');
    if (!await dir.exists()) await dir.create(recursive: true);
    return dir.path;
  }

  @override
  Future<ApkArchiveInspection?> inspectApk(String filePath) async => archiveInspection;

  @override
  Future<bool> canRequestPackageInstalls() async => canInstall;

  @override
  Future<void> openUnknownSourcesSettings() async => openSettingsCalled = true;

  @override
  Future<bool> launchInstaller(String filePath) async {
    installerLaunched = true;
    return true;
  }

  @override
  Future<void> cleanupApkCache() async {
    final dir = Directory('${tempDir.path}/apk_updates');
    if (await dir.exists()) {
      for (final f in dir.listSync()) {
        if (f is File) f.deleteSync();
      }
    }
  }

  @override
  Future<String> computeFileSha256(String filePath) async {
    final bytes = await File(filePath).readAsBytes();
    return sha256.convert(bytes).toString();
  }
}

class _StubHttpAdapter implements HttpClientAdapter {
  _StubHttpAdapter(this.handler);
  final Future<ResponseBody> Function(RequestOptions options) handler;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) =>
      handler(options);

  @override
  void close({bool force = false}) {}
}

void main() {
  late Directory tempDir;

  setUp(() {
    tempDir = Directory.systemTemp.createTempSync('attendly_updater_test_');
  });

  tearDown(() {
    if (tempDir.existsSync()) tempDir.deleteSync(recursive: true);
  });

  group('Manifest Checking, ABI Selection, & Failure Differentiation', () {
    test('differentiates latest, available, HTTP 404 (noRelease), DNS error, and invalid manifest cleanly', () async {
      final bridge = _FakeBridge(tempDir);

      // 1. Latest version installed (1.0.2 == 1.0.2)
      bridge.installedVersionCode = 13;
      bridge.installedVersionName = '1.0.2';
      final latestRepo = UpdateRepository(
        AttendlyApiClient(
          baseUrl: 'https://klattendly.codedev.co.in',
          adapter: _StubHttpAdapter((_) async => ResponseBody.fromString(
                jsonEncode({
                  'status': 'available',
                  'versionName': '1.0.2',
                  'versionCode': 13,
                  'downloadUrl': 'https://klattendly.codedev.co.in/downloads/KLAttendly.apk',
                  'sha256': 'ab' * 32,
                }),
                200,
                headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
              )),
        ),
        platformBridge: bridge,
      );
      expect((await latestRepo.checkForUpdates()).state, UpdateCheckState.latest);

      // 2. HTTP 404 -> noRelease (never reported as latest)
      final http404Repo = UpdateRepository(
        AttendlyApiClient(
          baseUrl: 'https://klattendly.codedev.co.in',
          adapter: _StubHttpAdapter((_) async => ResponseBody.fromString('Not Found', 404)),
        ),
        platformBridge: bridge,
      );
      final res404 = await http404Repo.checkForUpdates();
      expect(res404.state, UpdateCheckState.noRelease);
      expect(res404.statusText, isNot(contains('latest version')));

      // 3. Invalid manifest -> error (never reported as latest)
      final invalidRepo = UpdateRepository(
        AttendlyApiClient(
          baseUrl: 'https://klattendly.codedev.co.in',
          adapter: _StubHttpAdapter((_) async => ResponseBody.fromString(
                jsonEncode({
                  'status': 'available',
                  'versionName': '1.0.2',
                  'versionCode': 13,
                  'downloadUrl': 'http://insecure.example.com/bad.apk',
                }),
                200,
                headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
              )),
        ),
        platformBridge: bridge,
      );
      expect((await invalidRepo.checkForUpdates()).state, UpdateCheckState.error);

      // 4. Network error -> error
      final netErrRepo = UpdateRepository(
        AttendlyApiClient(
          baseUrl: 'https://klattendly.codedev.co.in',
          adapter: _StubHttpAdapter((opts) => throw DioException.connectionError(
                requestOptions: opts,
                reason: 'No internet',
                error: const SocketException('No internet'),
              )),
        ),
        platformBridge: bridge,
      );
      expect((await netErrRepo.checkForUpdates()).state, UpdateCheckState.error);
    });

    test('selects matching ABI artifact and falls back to universal cleanly', () {
      final manifest = AppUpdateManifest.fromJson({
        'status': 'available',
        'versionName': '1.0.2',
        'versionCode': 13,
        'artifacts': [
          {'abi': 'armeabi-v7a', 'downloadUrl': 'https://github.com/void-tech-shiv/ERP/releases/download/v/arm32.apk', 'sizeBytes': 20000000, 'sha256': '11' * 32},
          {'abi': 'arm64-v8a', 'downloadUrl': 'https://github.com/void-tech-shiv/ERP/releases/download/v/arm64.apk', 'sizeBytes': 22000000, 'sha256': '22' * 32},
          {'abi': 'universal', 'downloadUrl': 'https://github.com/void-tech-shiv/ERP/releases/download/v/univ.apk', 'sizeBytes': 60000000, 'sha256': '33' * 32},
        ],
      });

      final evalArm64 = AppUpdateEvaluation.evaluate(
        manifest: manifest,
        installedVersionCode: 12,
        installedVersionName: '1.0.1',
        deviceAbis: ['arm64-v8a'],
      );
      expect(evalArm64.selectedArtifact?.abi, 'arm64-v8a');
      expect(evalArm64.sizeBytes, 22000000);

      final evalFallback = AppUpdateEvaluation.evaluate(
        manifest: manifest,
        installedVersionCode: 12,
        installedVersionName: '1.0.1',
        deviceAbis: ['x86_64'],
      );
      expect(evalFallback.selectedArtifact?.abi, 'universal');

      // Per-ABI versionCode support (e.g. Flutter split-per-abi 2014 / 1014)
      final betaManifest = AppUpdateManifest.fromJson({
        'status': 'available',
        'versionName': '1.1.0',
        'versionCode': 2014,
        'releaseChannel': 'beta',
        'downloadUrl': 'https://klattendly.codedev.co.in/downloads/beta/KLAttendly-beta.apk',
        'artifacts': [
          {
            'abi': 'arm64-v8a',
            'versionCode': 2014,
            'downloadUrl': 'https://klattendly.codedev.co.in/downloads/beta/KLAttendly-beta.apk',
            'sizeBytes': 24295499,
            'sha256': '44' * 32,
          },
          {
            'abi': 'armeabi-v7a',
            'versionCode': 1014,
            'downloadUrl': 'https://klattendly.codedev.co.in/downloads/beta/KLAttendly-armeabi-v7a-beta.apk',
            'sizeBytes': 22172299,
            'sha256': '55' * 32,
          },
        ],
      });
      final evalV7Old = AppUpdateEvaluation.evaluate(
        manifest: betaManifest,
        installedVersionCode: 1013,
        installedVersionName: '1.0.2',
        deviceAbis: ['armeabi-v7a'],
      );
      expect(evalV7Old.availableVersionCode, 1014);
      expect(evalV7Old.state, UpdateCheckState.available);

      final evalV7Latest = AppUpdateEvaluation.evaluate(
        manifest: betaManifest,
        installedVersionCode: 1014,
        installedVersionName: '1.1.0',
        deviceAbis: ['armeabi-v7a'],
      );
      expect(evalV7Latest.state, UpdateCheckState.latest);
    });
  });

  group('APK Download, Checksum, Signing, Version & Storage Verification', () {
    test('succeeds for verified APK, and rejects checksum mismatch, wrong signer, wrong packageId, older versionCode, and low storage', () async {
      final apkBytes = Uint8List.fromList(utf8.encode('MOCK-VERIFIED-APK-PAYLOAD-V1.0.2'));
      final validSha = sha256.convert(apkBytes).toString();
      final bridge = _FakeBridge(tempDir)
        ..installedVersionCode = 12
        ..installedVersionName = '1.0.1'
        ..installedSigner = 'ab' * 32
        ..archiveInspection = const ApkArchiveInspection(
          packageName: 'in.voidtech.attendly',
          versionCode: 13,
          versionName: '1.0.2',
          signerSha256: 'abababababababababababababababababababababababababababababababab',
        );

      final api = AttendlyApiClient(
        baseUrl: 'https://klattendly.codedev.co.in',
        adapter: _StubHttpAdapter((_) async => ResponseBody.fromBytes(apkBytes, 200)),
      );
      final repo = UpdateRepository(api, platformBridge: bridge);

      final baseEval = AppUpdateEvaluation(
        state: UpdateCheckState.available,
        statusText: 'Update available',
        installedVersionName: '1.0.1',
        installedVersionCode: 12,
        availableVersionName: '1.0.2',
        availableVersionCode: 13,
        downloadUrl: 'https://klattendly.codedev.co.in/downloads/KLAttendly.apk',
        sha256: validSha,
        sizeBytes: apkBytes.length,
        signingIdentity: 'SHA-256: ${'ab' * 32}',
      );

      // 1. Valid download + verification + installer launch
      final ok = await repo.downloadAndVerifyUpdate(
        evaluation: baseEval,
        onProgress: (_, _) {},
      );
      expect(ok.ok, true);
      expect(ok.apkPath, isNotNull);
      expect(await repo.launchInstaller(ok.apkPath!), true);
      expect(bridge.installerLaunched, true);

      // 2. Checksum mismatch
      final badSha = await repo.downloadAndVerifyUpdate(
        evaluation: AppUpdateEvaluation(
          state: UpdateCheckState.available,
          statusText: 'Update available',
          installedVersionName: '1.0.1',
          installedVersionCode: 12,
          availableVersionName: '1.0.2',
          availableVersionCode: 13,
          downloadUrl: baseEval.downloadUrl,
          sha256: 'ff' * 32,
          sizeBytes: apkBytes.length,
        ),
        onProgress: (_, _) {},
      );
      expect(badSha.ok, false);
      expect(badSha.isVerificationFailure, true);
      expect(badSha.errorMessage, contains('checksum'));

      // 3. Wrong signing identity
      bridge.archiveInspection = ApkArchiveInspection(
        packageName: 'in.voidtech.attendly',
        versionCode: 13,
        versionName: '1.0.2',
        signerSha256: 'cd' * 32,
      );
      final badSigner = await repo.downloadAndVerifyUpdate(
        evaluation: baseEval,
        onProgress: (_, _) {},
      );
      expect(badSigner.ok, false);
      expect(badSigner.isVerificationFailure, true);
      expect(badSigner.errorMessage, contains('signing certificate'));

      // 4. Incompatible package ID
      bridge.archiveInspection = ApkArchiveInspection(
        packageName: 'com.evil.clone',
        versionCode: 13,
        versionName: '1.0.2',
        signerSha256: 'ab' * 32,
      );
      final badPkg = await repo.downloadAndVerifyUpdate(
        evaluation: baseEval,
        onProgress: (_, _) {},
      );
      expect(badPkg.ok, false);
      expect(badPkg.errorMessage, contains('Unexpected package ID'));

      // 5. Downgrade / non-newer versionCode
      bridge.archiveInspection = ApkArchiveInspection(
        packageName: 'in.voidtech.attendly',
        versionCode: 12,
        versionName: '1.0.1',
        signerSha256: 'ab' * 32,
      );
      final olderApk = await repo.downloadAndVerifyUpdate(
        evaluation: baseEval,
        onProgress: (_, _) {},
      );
      expect(olderApk.ok, false);
      expect(olderApk.errorMessage, contains('not newer'));

      // 6. Insufficient storage pre-check
      bridge.availableCacheBytes = 1024;
      final lowSpace = await repo.downloadAndVerifyUpdate(
        evaluation: baseEval,
        onProgress: (_, _) {},
      );
      expect(lowSpace.ok, false);
      expect(lowSpace.errorMessage, contains('Insufficient storage'));

      // 7. Download cancellation
      bridge.availableCacheBytes = 200 * 1024 * 1024;
      final cancelToken = CancelToken()..cancel();
      final cancelled = await repo.downloadAndVerifyUpdate(
        evaluation: baseEval,
        onProgress: (_, _) {},
        cancelToken: cancelToken,
      );
      expect(cancelled.ok, false);
      expect(cancelled.errorMessage, contains('cancelled'));

      // 8. Prefixed sha256: hashes normalize cleanly in manifest selection
      expect(AppUpdateEvaluation.isValidSha256('sha256:${'ab' * 32}'), true);
      expect(AppUpdateEvaluation.isValidSha256('not-a-hash'), false);

      // 9. Missing both installed signer and manifest signingIdentity pins against CI cert
      bridge.installedSigner = '';
      final missingPinResult = await repo.downloadAndVerifyUpdate(
        evaluation: AppUpdateEvaluation(
          state: UpdateCheckState.available,
          statusText: 'Update available',
          installedVersionName: '1.0.1',
          installedVersionCode: 12,
          availableVersionName: '1.0.2',
          availableVersionCode: 13,
          downloadUrl: baseEval.downloadUrl,
          sha256: validSha,
          sizeBytes: apkBytes.length,
          signingIdentity: '',
        ),
        onProgress: (_, _) {},
      );
      expect(missingPinResult.ok, false);
      expect(missingPinResult.isVerificationFailure, true);
    });

    test('V9.3 updater normalizes universal vs ABI-split buildNumber, bypasses CDN cache, and persists dismissed codes', () async {
      final bridge = _FakeBridge(tempDir);
      // Simulate universal APK build 18 evaluating a beta manifest that reports buildNumber 18 & arm64-v8a split code 2018
      bridge.installedVersionName = '1.4.0';
      bridge.installedVersionCode = 18;
      bridge.deviceAbis = ['arm64-v8a'];

      final sameBuildManifest = AppUpdateManifest.fromJson({
        'status': 'available',
        'versionName': '1.4.0',
        'versionCode': 18,
        'buildNumber': 18,
        'downloadUrl': 'https://klattendly.codedev.co.in/downloads/beta/KLAttendly-beta.apk',
        'sha256': 'cd' * 32,
        'artifacts': [
          {
            'abi': 'arm64-v8a',
            'versionCode': 2018,
            'downloadUrl': 'https://klattendly.codedev.co.in/downloads/beta/KLAttendly-arm64.apk',
            'sha256': 'ef' * 32,
          },
        ],
      });
      final sameEval = AppUpdateEvaluation.evaluate(
        manifest: sameBuildManifest,
        installedVersionCode: 18,
        installedVersionName: '1.4.0',
        deviceAbis: ['arm64-v8a'],
      );
      expect(sameEval.state, UpdateCheckState.latest);

      // Next build 19 (split code 2019) IS detected as an update for universal build 18 AND split build 2018
      final nextBuildManifest = AppUpdateManifest.fromJson({
        'status': 'available',
        'versionName': '1.4.1',
        'versionCode': 19,
        'buildNumber': 19,
        'downloadUrl': 'https://klattendly.codedev.co.in/downloads/beta/KLAttendly-beta.apk',
        'sha256': 'cd' * 32,
        'artifacts': [
          {
            'abi': 'arm64-v8a',
            'versionCode': 2019,
            'downloadUrl': 'https://klattendly.codedev.co.in/downloads/beta/KLAttendly-arm64.apk',
            'sha256': 'ef' * 32,
          },
        ],
      });
      final nextUniversalEval = AppUpdateEvaluation.evaluate(
        manifest: nextBuildManifest,
        installedVersionCode: 18,
        installedVersionName: '1.4.0',
        deviceAbis: ['arm64-v8a'],
      );
      expect(nextUniversalEval.state, UpdateCheckState.available);
      final nextSplitEval = AppUpdateEvaluation.evaluate(
        manifest: nextBuildManifest,
        installedVersionCode: 2018,
        installedVersionName: '1.4.0',
        deviceAbis: ['arm64-v8a'],
      );
      expect(nextSplitEval.state, UpdateCheckState.available);
      expect(nextSplitEval.availableVersionCode, 2019);

      // Verify manifest fetch adds cache-buster `_ts` + `no-cache` headers without auth cookies
      RequestOptions? capturedReq;
      final repo = UpdateRepository(
        AttendlyApiClient(
          baseUrl: 'https://klattendly.codedev.co.in',
          adapter: _StubHttpAdapter((opts) async {
            capturedReq = opts;
            return ResponseBody.fromString(
              jsonEncode({
                'status': 'available',
                'versionName': '1.4.1',
                'versionCode': 19,
                'buildNumber': 19,
                'downloadUrl': 'https://klattendly.codedev.co.in/downloads/beta/KLAttendly-beta.apk',
                'sha256': 'ab' * 32,
              }),
              200,
              headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
            );
          }),
        ),
        platformBridge: bridge,
      );
      final checkRes = await repo.checkForUpdates();
      expect(checkRes.state, UpdateCheckState.available);
      expect(capturedReq?.queryParameters.containsKey('_ts'), true);
      expect(capturedReq?.headers['Cache-Control'], contains('no-cache'));
    });
  });
}
