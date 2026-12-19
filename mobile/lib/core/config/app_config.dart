/// Centralized backend and runtime configuration for KLAttendly Flutter.
class AppConfig {
  AppConfig._();

  /// Single source of truth for the hosted backend base URL.
  /// Can be overridden at build time via `--dart-define=ATTENDLY_BASE_URL=...`.
  static const String baseUrl = String.fromEnvironment(
    'ATTENDLY_BASE_URL',
    defaultValue: 'https://klattendly.codedev.co.in',
  );

  /// Release channel checked for in-app updates ('beta' or 'stable').
  static const String updateChannel = String.fromEnvironment(
    'ATTENDLY_UPDATE_CHANNEL',
    defaultValue: 'beta',
  );

  /// Identifies requests coming from the official Flutter Android client
  /// without ever spoofing browser `Origin` or bypassing server CSRF validation.
  static const String mobileClientId = 'klattendly-flutter-android';

  /// Expected signing cert SHA-256 of verified Flutter CI releases (without colons).
  static const String expectedCiSignerSha256 =
      '4a72eaa7c82cd74c5041cd02b937e0d5d21430ff9b759d679410a0e50f0184e5';

  static const Duration connectTimeout = Duration(seconds: 15);
  static const Duration receiveTimeout = Duration(seconds: 35);
  static const int maxNetworkRetries = 2;

  static Uri get baseUri => Uri.parse(baseUrl);
  static String get updateManifestPath =>
      updateChannel == 'stable' ? '/update.json' : '/update-beta.json';
  static String get updateManifestUrl => '$baseUrl$updateManifestPath';
}
