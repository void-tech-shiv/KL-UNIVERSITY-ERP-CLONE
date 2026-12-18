import 'package:dio/dio.dart';
import 'package:package_info_plus/package_info_plus.dart';

import '../../../core/config/app_config.dart';
import '../../../core/network/api_client.dart';
import '../domain/update_models.dart';

class UpdateRepository {
  UpdateRepository(this._api);

  final AttendlyApiClient _api;

  Future<({String versionName, int versionCode})> readInstalledPackage() async {
    try {
      final info = await PackageInfo.fromPlatform();
      final code = int.tryParse(info.buildNumber) ?? 11;
      return (
        versionName: info.version.isNotEmpty ? info.version : '1.0.0',
        versionCode: code,
      );
    } catch (_) {
      return (versionName: '1.0.0', versionCode: 11);
    }
  }

  Future<AppUpdateEvaluation> checkForUpdates({CancelToken? cancelToken}) async {
    final pkg = await readInstalledPackage();
    try {
      final json = await _api.getJson(
        '/update.json',
        cancelToken: cancelToken,
        maxRetries: 1,
      );
      final manifest = AppUpdateManifest.fromJson(json);
      return AppUpdateEvaluation.evaluate(
        manifest: manifest,
        installedVersionCode: pkg.versionCode,
        installedVersionName: pkg.versionName,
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

  String get directDownloadUrl => '${AppConfig.baseUrl}/downloads/KLAttendly.apk';
}
