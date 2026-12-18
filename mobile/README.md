# KLAttendly Flutter Native Application (1.0)

Standalone native Material 3 Flutter client for KLAttendly (`in.voidtech.attendly`, `versionCode 11`, `1.0.0`), replacing the legacy WebView shell while preserving the Next.js backend & web app (`https://klattendly.codedev.co.in`).

## Security & Offline Storage Guarantees

- **Zero plaintext ERP passwords**: Only the remembered University ID and preferences are saved in platform Keystore/EncryptedSharedPreferences (`SecureStore`).
- **AES-256-GCM encrypted SQLite offline storage**: `AppDatabase` encrypts eligible non-financial academic snapshots (`attendance`, `timetable`, `seating`, `profile`, `courses`, `cgpa`, `internal_marks`) and notification history at rest using a 256-bit key stored in `FlutterSecureStorage`, bound via AAD (`studentId` + `moduleKey`). Unencrypted rows and cross-account ciphertexts fail closed.
- **Zero financial persistence**: `payments` and `fee_structure` remain strictly in session memory and are blocked from SQLite writes.
- **Native API & CSRF model**: `X-Attendly-Client` is treated strictly as untrusted client transport metadata; all state-changing routes validate the AES-256-GCM sealed `HttpOnly` session cookie + `X-Attendly-CSRF` token on the server.

## APK Signing & Upgrade Migration

1. **Configuring Permanent Release Signing Secrets (GitHub Actions)**:
   Generate an upload/release keystore locally (never commit `.jks` or passwords):
   ```bash
   keytool -genkeypair -v -keystore klattendly-release.jks -alias klattendly-release \
     -keyalg RSA -keysize 2048 -validity 10000
   ```
   Base64-encode it and set the 4 protected GitHub Actions secrets:
   - `ANDROID_KEYSTORE_BASE64`
   - `ANDROID_KEYSTORE_PASSWORD`
   - `ANDROID_KEY_ALIAS`
   - `ANDROID_KEY_PASSWORD`
2. **In-Place Upgrade Compatibility vs `0.7.2` (`attendly-v0.7.2-b10`)**:
   - The legacy `0.7.2` APK is signed with ephemeral CI certificate SHA-256 `7ffcbe32c57fc103a8f749511ef3014a353781568f773d9190652321f1a034b9` (no keystore secret was previously exported).
   - Consequently, upgrading from `0.7.2` (WebView APK) to Flutter `1.0.0` (signed with the new permanent release key or CI fallback cert `4a72eaa7...`) requires a **one-time clean uninstall** of `0.7.2` (`INSTALL_FAILED_UPDATE_INCOMPATIBLE` otherwise), after which all future Flutter releases signed with the permanent release keystore will upgrade seamlessly in-place.
3. **Release Channels (`.github/workflows/flutter-apk.yml`)**:
   - `release_channel=none`: Builds & verifies signed APKs on push without altering releases.
   - `release_channel=beta`: Publishes a GitHub Pre-release (`--prerelease`) while keeping `0.7.2` as `Latest` and preserving `/update.json`.
   - `release_channel=stable`: Enforces `signing_mode=permanent_secret` and `physical_device_signoff=true` before publishing `--latest` and updating `/downloads/KLAttendly.apk` + `/update.json`.

## Local Build & Tests

```bash
cd mobile
flutter pub get
flutter analyze
flutter test -r expanded
flutter build apk --release --split-per-abi --dart-define=ATTENDLY_BASE_URL=https://klattendly.codedev.co.in
```
