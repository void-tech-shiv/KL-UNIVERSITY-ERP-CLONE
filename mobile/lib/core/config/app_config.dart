/// Centralized backend and runtime configuration for KLAttendly Flutter.
class AppConfig {
  AppConfig._();

  /// Single source of truth for the hosted backend base URL.
  /// Can be overridden at build time via `--dart-define=ATTENDLY_BASE_URL=...`.
  static const String baseUrl = String.fromEnvironment(
    'ATTENDLY_BASE_URL',
    defaultValue: 'https://klattendly.codedev.co.in',
  );

  /// Identifies requests coming from the official Flutter Android client
  /// without ever spoofing browser `Origin` or bypassing server CSRF validation.
  static const String mobileClientId = 'klattendly-flutter-android';

  /// Expected signing cert SHA-256 of verified CI releases (uppercase/lowercase hex without colons).
  static const String expectedCiSignerSha256 =
      '7ffcbe32c57fc103a8f749511ef3014a353781568f773d9190652321f1a034b9';

  static const Duration connectTimeout = Duration(seconds: 15);
  static const Duration receiveTimeout = Duration(seconds: 35);
  static const int maxNetworkRetries = 2;

  static Uri get baseUri => Uri.parse(baseUrl);
  static String get updateManifestUrl => '$baseUrl/update.json';
}
