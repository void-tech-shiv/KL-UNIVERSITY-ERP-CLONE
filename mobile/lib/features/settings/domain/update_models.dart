class UpdateArtifact {
  const UpdateArtifact({
    required this.abi,
    required this.downloadUrl,
    this.versionCode,
    this.sizeBytes,
    this.sha256,
  });

  final String abi;
  final String downloadUrl;
  final int? versionCode;
  final int? sizeBytes;
  final String? sha256;

  factory UpdateArtifact.fromJson(Map<String, dynamic> json) => UpdateArtifact(
        abi: json['abi']?.toString().trim().toLowerCase() ?? 'universal',
        downloadUrl: json['downloadUrl']?.toString().trim() ?? '',
        versionCode: (json['versionCode'] as num?)?.toInt(),
        sizeBytes: (json['sizeBytes'] as num?)?.toInt(),
        sha256: json['sha256']?.toString().trim(),
      );
}

class AppUpdateManifest {
  const AppUpdateManifest({
    required this.status,
    this.versionName,
    this.versionCode,
    this.buildNumber,
    this.minimumSupportedVersionCode,
    this.downloadUrl,
    this.sizeBytes,
    this.releaseDate,
    this.publishedAt,
    this.releaseNotes = const [],
    this.releaseChannel = 'stable',
    this.mandatory = false,
    this.sha256,
    this.signingIdentity,
    this.artifacts = const [],
  });

  final String status;
  final String? versionName;
  final int? versionCode;
  final int? buildNumber;
  final int? minimumSupportedVersionCode;
  final String? downloadUrl;
  final int? sizeBytes;
  final String? releaseDate;
  final String? publishedAt;
  final List<String> releaseNotes;
  final String releaseChannel;
  final bool mandatory;
  final String? sha256;
  final String? signingIdentity;
  final List<UpdateArtifact> artifacts;

  String get releaseNotesJoined => releaseNotes.join('\n');

  static List<String> _parseNotes(dynamic raw) {
    if (raw == null) return const [];
    if (raw is List) {
      return raw
          .map((e) => e.toString().trim())
          .where((e) => e.isNotEmpty)
          .toList(growable: false);
    }
    final s = raw.toString().trim();
    if (s.isEmpty) return const [];
    return s
        .split('\n')
        .map((line) => line.trim())
        .where((line) => line.isNotEmpty)
        .toList(growable: false);
  }

  factory AppUpdateManifest.fromJson(Map<String, dynamic> json) {
    return AppUpdateManifest(
      status: json['status']?.toString() ?? 'no_release',
      versionName: json['versionName']?.toString(),
      versionCode: (json['versionCode'] as num?)?.toInt(),
      buildNumber: (json['buildNumber'] as num?)?.toInt(),
      minimumSupportedVersionCode:
          (json['minimumSupportedVersionCode'] as num?)?.toInt(),
      downloadUrl: json['downloadUrl']?.toString(),
      sizeBytes: (json['sizeBytes'] as num?)?.toInt(),
      releaseDate: json['releaseDate']?.toString(),
      publishedAt: json['publishedAt']?.toString(),
      releaseNotes: _parseNotes(json['releaseNotes']),
      releaseChannel: json['releaseChannel']?.toString().trim().isNotEmpty == true
          ? json['releaseChannel'].toString().trim()
          : 'stable',
      mandatory: json['mandatory'] == true,
      sha256: json['sha256']?.toString(),
      signingIdentity: json['signingIdentity']?.toString(),
      artifacts: (json['artifacts'] as List? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(UpdateArtifact.fromJson)
          .toList(growable: false),
    );
  }
}

enum UpdateCheckState {
  idle,
  checking,
  available,
  downloading,
  verifying,
  readyToInstall,
  latest,
  noRelease,
  error,
  verificationFailed,
}

class ApkArchiveInspection {
  const ApkArchiveInspection({
    required this.packageName,
    required this.versionCode,
    required this.versionName,
    required this.signerSha256,
  });

  final String packageName;
  final int versionCode;
  final String versionName;
  final String signerSha256;
}

class PackageVerificationResult {
  const PackageVerificationResult({
    required this.valid,
    this.reason = '',
  });

  final bool valid;
  final String reason;
}

class UpdatePackageVerifier {
  UpdatePackageVerifier._();

  static const expectedPackageId = 'in.voidtech.attendly';

  static String normalizeHexHash(String? raw) {
    if (raw == null) return '';
    return raw
        .replaceFirst(RegExp(r'^sha-?256:\s*', caseSensitive: false), '')
        .replaceAll(':', '')
        .trim()
        .toLowerCase();
  }

  static PackageVerificationResult verify({
    required String actualFileSha256,
    required String? expectedSha256,
    required ApkArchiveInspection inspection,
    required int installedVersionCode,
    required String expectedPackageName,
    String? installedSignerSha256,
    String? manifestSigningIdentity,
  }) {
    final cleanExpectedSha = normalizeHexHash(expectedSha256);
    final cleanActualSha = normalizeHexHash(actualFileSha256);
    if (cleanExpectedSha.isEmpty) {
      return const PackageVerificationResult(
        valid: false,
        reason: 'Missing trusted SHA-256 checksum in release metadata.',
      );
    }
    if (cleanActualSha != cleanExpectedSha) {
      return const PackageVerificationResult(
        valid: false,
        reason: 'Downloaded APK checksum mismatch. File may be corrupted.',
      );
    }
    if (inspection.packageName != expectedPackageName) {
      return PackageVerificationResult(
        valid: false,
        reason: 'Unexpected package ID "${inspection.packageName}". Update rejected.',
      );
    }
    if (inspection.versionCode <= installedVersionCode) {
      return PackageVerificationResult(
        valid: false,
        reason:
            'Downloaded APK version (${inspection.versionCode}) is not newer than installed ($installedVersionCode).',
      );
    }

    final cleanApkSigner = normalizeHexHash(inspection.signerSha256);
    final cleanInstalledSigner = normalizeHexHash(installedSignerSha256);
    final cleanManifestSigner = normalizeHexHash(manifestSigningIdentity);

    if (cleanApkSigner.isEmpty) {
      return const PackageVerificationResult(
        valid: false,
        reason: 'Downloaded APK lacks a valid signing certificate.',
      );
    }
    if (cleanInstalledSigner.isNotEmpty && cleanApkSigner != cleanInstalledSigner) {
      return const PackageVerificationResult(
        valid: false,
        reason:
            'APK signing certificate does not match the installed app. In-place upgrade blocked.',
      );
    }
    if (cleanManifestSigner.isNotEmpty && cleanApkSigner != cleanManifestSigner) {
      return const PackageVerificationResult(
        valid: false,
        reason: 'APK signing certificate does not match trusted release metadata.',
      );
    }

    return const PackageVerificationResult(valid: true);
  }
}

class AppUpdateEvaluation {
  const AppUpdateEvaluation({
    required this.state,
    required this.statusText,
    required this.installedVersionName,
    required this.installedVersionCode,
    this.availableVersionName,
    this.availableVersionCode,
    this.minimumSupportedVersionCode,
    this.releaseDate,
    this.releaseChannel = 'stable',
    this.mandatory = false,
    this.releaseNotesList = const [],
    this.releaseNotes = '',
    this.downloadUrl,
    this.sha256,
    this.sizeBytes,
    this.signingIdentity = '',
    this.artifacts = const [],
    this.selectedArtifact,
    this.downloadedBytes = 0,
    this.totalBytes = 0,
    this.downloadedApkPath,
    this.requiresInstallPermission = false,
  });

  final UpdateCheckState state;
  final String statusText;
  final String installedVersionName;
  final int installedVersionCode;
  final String? availableVersionName;
  final int? availableVersionCode;
  final int? minimumSupportedVersionCode;
  final String? releaseDate;
  final String releaseChannel;
  final bool mandatory;
  final List<String> releaseNotesList;
  final String releaseNotes;
  final String? downloadUrl;
  final String? sha256;
  final int? sizeBytes;
  final String signingIdentity;
  final List<UpdateArtifact> artifacts;
  final UpdateArtifact? selectedArtifact;
  final int downloadedBytes;
  final int totalBytes;
  final String? downloadedApkPath;
  final bool requiresInstallPermission;

  bool get updateAvailable =>
      state == UpdateCheckState.available ||
      state == UpdateCheckState.downloading ||
      state == UpdateCheckState.verifying ||
      state == UpdateCheckState.readyToInstall ||
      state == UpdateCheckState.verificationFailed;

  double? get progressFraction =>
      totalBytes > 0 ? (downloadedBytes / totalBytes).clamp(0.0, 1.0) : null;

  AppUpdateEvaluation copyWith({
    UpdateCheckState? state,
    String? statusText,
    UpdateArtifact? selectedArtifact,
    int? downloadedBytes,
    int? totalBytes,
    String? downloadedApkPath,
    bool clearDownloadedApkPath = false,
    bool? requiresInstallPermission,
  }) {
    return AppUpdateEvaluation(
      state: state ?? this.state,
      statusText: statusText ?? this.statusText,
      installedVersionName: installedVersionName,
      installedVersionCode: installedVersionCode,
      availableVersionName: availableVersionName,
      availableVersionCode: availableVersionCode,
      minimumSupportedVersionCode: minimumSupportedVersionCode,
      releaseDate: releaseDate,
      releaseChannel: releaseChannel,
      mandatory: mandatory,
      releaseNotesList: releaseNotesList,
      releaseNotes: releaseNotes,
      downloadUrl: downloadUrl,
      sha256: sha256,
      sizeBytes: sizeBytes,
      signingIdentity: signingIdentity,
      artifacts: artifacts,
      selectedArtifact: selectedArtifact ?? this.selectedArtifact,
      downloadedBytes: downloadedBytes ?? this.downloadedBytes,
      totalBytes: totalBytes ?? this.totalBytes,
      downloadedApkPath: clearDownloadedApkPath
          ? null
          : (downloadedApkPath ?? this.downloadedApkPath),
      requiresInstallPermission:
          requiresInstallPermission ?? this.requiresInstallPermission,
    );
  }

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
    if (hash == null || hash.trim().isEmpty) return true;
    final norm = UpdatePackageVerifier.normalizeHexHash(hash);
    return RegExp(r'^[a-f0-9]{64}$').hasMatch(norm);
  }

  static UpdateArtifact? selectArtifactForAbis(
    List<UpdateArtifact> artifacts,
    String? fallbackUrl,
    String? fallbackSha256,
    int? fallbackSize,
    List<String> deviceAbis,
  ) {
    final approved = artifacts
        .where((a) => isApprovedDownloadUrl(a.downloadUrl) && isValidSha256(a.sha256))
        .toList();
    for (final rawAbi in deviceAbis) {
      final norm = rawAbi.trim().toLowerCase();
      final match = approved.where((a) => a.abi == norm).firstOrNull;
      if (match != null) return match;
    }
    final universal = approved.where((a) => a.abi == 'universal').firstOrNull;
    if (universal != null) return universal;
    if (approved.isNotEmpty) return approved.first;
    if (isApprovedDownloadUrl(fallbackUrl) && isValidSha256(fallbackSha256)) {
      return UpdateArtifact(
        abi: 'universal',
        downloadUrl: fallbackUrl!.trim(),
        sizeBytes: fallbackSize,
        sha256: fallbackSha256?.trim(),
      );
    }
    return null;
  }

  static String formatBytes(int bytes) {
    if (bytes <= 0) return 'Unknown size';
    final mb = bytes / (1024 * 1024);
    if (mb >= 1) return '${mb.toStringAsFixed(1)} MB';
    final kb = bytes / 1024;
    return '${kb.toStringAsFixed(0)} KB';
  }

  static AppUpdateEvaluation evaluate({
    required AppUpdateManifest? manifest,
    required int installedVersionCode,
    required String installedVersionName,
    List<String> deviceAbis = const ['arm64-v8a'],
  }) {
    if (manifest == null || manifest.status == 'no_release') {
      return AppUpdateEvaluation(
        state: UpdateCheckState.noRelease,
        statusText: 'Release not yet available.',
        installedVersionName: installedVersionName,
        installedVersionCode: installedVersionCode,
      );
    }

    final bestArtifact = selectArtifactForAbis(
      manifest.artifacts,
      manifest.downloadUrl,
      manifest.sha256,
      manifest.sizeBytes,
      deviceAbis,
    );

    final availableCode = bestArtifact?.versionCode ?? manifest.versionCode;
    if (bestArtifact == null ||
        (availableCode ?? 0) <= 0 ||
        (manifest.versionName ?? '').trim().isEmpty) {
      return AppUpdateEvaluation(
        state: UpdateCheckState.error,
        statusText: 'Unable to check for updates. Invalid release manifest.',
        installedVersionName: installedVersionName,
        installedVersionCode: installedVersionCode,
      );
    }

    final logicalAvailableBuild = manifest.buildNumber ??
        (availableCode! >= 1000 ? availableCode % 1000 : availableCode);
    final isNewer = (installedVersionCode < 1000 && availableCode! >= 1000)
        ? logicalAvailableBuild > installedVersionCode
        : availableCode! > installedVersionCode;
    return AppUpdateEvaluation(
      state: isNewer ? UpdateCheckState.available : UpdateCheckState.latest,
      statusText: isNewer ? 'Update available' : 'You are using the latest version.',
      installedVersionName: installedVersionName,
      installedVersionCode: installedVersionCode,
      availableVersionName: manifest.versionName!.trim(),
      availableVersionCode: availableCode,
      minimumSupportedVersionCode: manifest.minimumSupportedVersionCode,
      releaseDate: manifest.publishedAt ?? manifest.releaseDate,
      releaseChannel: manifest.releaseChannel,
      mandatory: manifest.mandatory,
      releaseNotesList: manifest.releaseNotes,
      releaseNotes: manifest.releaseNotesJoined,
      downloadUrl: bestArtifact.downloadUrl,
      sha256: bestArtifact.sha256 ?? manifest.sha256?.trim(),
      sizeBytes: bestArtifact.sizeBytes ?? manifest.sizeBytes,
      signingIdentity: manifest.signingIdentity ?? '',
      artifacts: manifest.artifacts,
      selectedArtifact: bestArtifact,
      totalBytes: bestArtifact.sizeBytes ?? manifest.sizeBytes ?? 0,
    );
  }
}
