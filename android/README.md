# KLAttendly Android 0.7.0

This app is a WebView for the hosted Attendly student workspace at https://klcampus.codedev.co.in/. The APK applies its own layout to the existing page. Nothing needs to be deployed on the website for the new navigation.

## Using the app

The bottom dock appears after sign-in. Overview, Attendance, CGPA, Exam Seating, Timetable and Settings keep their original actions. The active item expands to show its name. Android Back returns to Overview before using normal WebView history. An unrecognised navigation layout keeps the site's own menu.

Appearance applies immediately across the app. The only new preference stored locally is the System, Light or Dark setting. Use Save settings for the existing nickname, semester and CGPA preferences. The attendance ring uses the percentage the site calculated. Course results and exam room assignments use the existing ERP fields. There is no simulated weekly attendance history or new storage of academic data.

CAPTCHA remains manual. ERP session lifetime and the Android password manager are unchanged. The existing opt-in remember-device feature stores the student ID, never a password. No additional permissions are required.

## Build and test

Use JDK 17, Android SDK 35 and Gradle 8.11.1. From the repo root:

```sh
node --check android/app/src/main/assets/attendly-drawer.js
node --check android/app/src/main/assets/attendly-remember.js
node --test android/tests/navigation.test.mjs
gradle -p android --no-daemon -PglassPreview=true :app:assembleDebug
```

The preview installs as **KLAttendly Preview** (in.voidtech.attendly.preview) alongside the existing app. It has separate settings and a separate login. The main build omits the preview flag and keeps the original application ID. Debug builds use the build environment's debug key. Do not assume different runs have a matching signing key.

The Android workflow verifies the APK signature and uploads an artifact. Only main publishes a prerelease. Check manual sign-in and sign-out, rotation, Android Back, keyboard insets, TalkBack, font scaling, the six tabs and actual ERP values on a device before deploying.
