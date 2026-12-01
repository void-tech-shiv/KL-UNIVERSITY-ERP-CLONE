# Attendly Android 0.5.0

Android WebView for the existing public Attendly website at https://klcampus.codedev.co.in/. Uses the live hosted application rather than a duplicate calculator or fake data. The original slide-out sidebar includes Overview, Attendance, CGPA, Exam Seating, Timetable and Settings. The sidebar is shown after ERP authentication and supports tap-outside and Android back dismissal.

Includes navy/mint adaptive launcher icon, persistent first-party cookies where allowed by the server session lifetime, and local storage for web settings. No ERP passwords are embedded or saved by the native app. Password-manager support depends on device and deployed web version. CAPTCHA remains manual. External links open outside the app, TLS errors are blocked.

GitHub Actions assembles the debug APK and publishes it as a public prerelease. This is not a Play Store signed release. Device and real ERP login testing remain required.
