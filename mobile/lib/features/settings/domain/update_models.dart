class AppUpdateManifest {
  const AppUpdateManifest({
    required this.status,
    this.versionName,
    this.versionCode,
    this.downloadUrl,
    this.releaseDate,
    this.releaseNotes,
    this.sha256,
    this.signingIdentity,
  });

  final String status;
  final String? versionName;
  final int? versionCode;
  final String? downloadUrl;
  final String? releaseDate;
  final String? releaseNotes;
  final String? sha256;
  final String? signingIdentity;

  factory AppUpdateManifest.fromJson(Map<String, dynamic> json) {
    return AppUpdateManifest(
      status: json['status']?.toString() ?? 'no_release',
      versionName: json['versionName']?.toString(),
      versionCode: (json['versionCode'] as num?)?.toInt(),
      downloadUrl: json['downloadUrl']?.toString(),
      releaseDate: json['releaseDate']?.toString(),
      releaseNotes: json['releaseNotes']?.toString(),
      sha256: json['sha256']?.toString(),
      signingIdentity: json['signingIdentity']?.toString(),
    );
  }
}

enum UpdateCheckState { idle, checking, available, latest, noRelease, error }

class AppUpdateEvaluation {
  const AppUpdateEvaluation({
    required this.state,
    required this.statusText,
    required this.installedVersionName,
    required this.installedVersionCode,
    this.availableVersionName,
    this.availableVersionCode,
    this.releaseDate,
    this.releaseNotes = '',
    this.downloadUrl,
    this.sha256,
    this.signingIdentity = '',
  });

  final UpdateCheckState state;
  final String statusText;
  final String installedVersionName;
  final int installedVersionCode;
  final String? availableVersionName;
  final int? availableVersionCode;
  final String? releaseDate;
  final String releaseNotes;
  final String? downloadUrl;
  final String? sha256;
  final String signingIdentity;

  bool get updateAvailable => state == UpdateCheckState.available;

  static bool isApprovedDownloadUrl(String? url) {
    if (url == null) return false;
    final trimmed = url.trim();
    if (trimmed.isEmpty) return false;
    final uri = Uri.tryParse(trimmed);
    if (uri == null || uri.scheme != 'https') return false;
    return const {
      'klattendly.codedev.co.in',
      'klcampus.codedev.co.in',
      'github.com',
      'objects.githubusercontent.com',
    }.contains(uri.host.toLowerCase());
  }

  static bool isValidSha256(String? hash) {
    if (hash == null || hash.isEmpty) return true;
    return RegExp(r'^[a-fA-F0-9]{64}$').hasMatch(hash.trim());
  }

  static AppUpdateEvaluation evaluate({
    required AppUpdateManifest? manifest,
    required int installedVersionCode,
    required String installedVersionName,
  }) {
    if (manifest == null ||
        manifest.status == 'no_release' ||
        (manifest.versionCode ?? 0) <= 0 ||
        (manifest.versionName ?? '').trim().isEmpty ||
        !isApprovedDownloadUrl(manifest.downloadUrl) ||
        !isValidSha256(manifest.sha256)) {
      return AppUpdateEvaluation(
        state: UpdateCheckState.noRelease,
        statusText: 'No published release available.',
        installedVersionName: installedVersionName,
        installedVersionCode: installedVersionCode,
      );
    }

    final availableCode = manifest.versionCode!;
    final isNewer = availableCode > installedVersionCode;
    return AppUpdateEvaluation(
      state: isNewer ? UpdateCheckState.available : UpdateCheckState.latest,
      statusText: isNewer ? 'New update available.' : 'You are using the latest version.',
      installedVersionName: installedVersionName,
      installedVersionCode: installedVersionCode,
      availableVersionName: manifest.versionName!.trim(),
      availableVersionCode: availableCode,
      releaseDate: manifest.releaseDate,
      releaseNotes: manifest.releaseNotes ?? '',
      downloadUrl: manifest.downloadUrl!.trim(),
      sha256: manifest.sha256?.trim(),
      signingIdentity: manifest.signingIdentity ?? '',
    );
  }
}
