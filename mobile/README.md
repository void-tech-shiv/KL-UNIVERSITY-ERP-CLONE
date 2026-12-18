# KLAttendly Flutter Native Application (1.0)

Standalone native Material 3 Flutter client for KLAttendly (`in.voidtech.attendly`, `versionCode 11`, `1.0.0`), replacing the legacy WebView shell while preserving the Next.js backend & web app (`https://klattendly.codedev.co.in`).

## Architecture

Feature-first clean architecture under `mobile/lib/`:
- `core/config/app_config.dart`: Centralized `--dart-define=ATTENDLY_BASE_URL` configuration (defaults to `https://klattendly.codedev.co.in`).
- `core/theme/app_theme.dart`: Material 3 light & dark themes mapped to KLAttendly tokens (`#DCEEF4`, `#244F63`, `#398DA5`, etc.).
- `core/network/`: `AttendlyApiClient` (Dio + `CookieJar`, `X-Attendly-Client: klattendly-flutter-android`, CSRF injection, bounded retries with exponential backoff/jitter, timeout & DNS/offline error classification) + `SessionMemoryCache` (request deduplication, freshness windows, logout wipe).
- `core/storage/`: `AppDatabase` (Drift SQLite background-isolate storage strictly for eligible non-financial academic snapshots & notifications), `SecureStore` (`FlutterSecureStorage` for remembered Student ID & preferences — never plaintext ERP passwords), and `BiometricGate` (`local_auth` offline data protection).
- `core/domain/`: Pure Dart engines (`IstClock`, `LtpsCalculator`, `SchedulingEngine`, `CurrencyFormat`) & `NavHistoryStack`.
- `features/`: `auth`, `overview`, `timetable`, `attendance`, `bunk_planner`, `internal_marks` (BETA), `cgpa`, `exam_seating`, `fee_payments` (History + lazy Fee Structure), `profile` (Overview, Discipline Issues, Courses), `notifications`, `settings` (with `UpdateController`), and `workspace`.

## Prerequisites & Local Build

- Flutter `3.50.3` (Dart `3.14.3`)
- Android SDK `35` & JDK `17`

```bash
cd mobile
flutter pub get
flutter analyze
flutter test
flutter build apk --release --dart-define=ATTENDLY_BASE_URL=https://klattendly.codedev.co.in
```

Optional integration test with mocked HTTP adapter:
```bash
flutter test integration_test/app_mocked_flow_test.dart
```

## Migration Notes

- Legacy Android WebView project remains preserved in `/android` (`0.7.2`, build `10`) and legacy Expo starter in `/legacy/expo-mobile`.
- CI workflow [`.github/workflows/flutter-apk.yml`](../.github/workflows/flutter-apk.yml) validates `flutter analyze`, `flutter test`, and builds a verified signed release APK artifact on `main`. Public release promotion (`/downloads/KLAttendly.apk` & `/update.json`) is gated behind manual `workflow_dispatch` confirmation (`promote_to_public_release=true`) after parity and physical-device sign-off.
