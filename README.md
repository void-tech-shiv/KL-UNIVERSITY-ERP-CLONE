# KLAttendly

Independent student project for KL University. The website and Android app share the same dashboard and ERP routes.

## Where to start

| I want to change | Open |
| --- | --- |
| Sign-in form, CAPTCHA refresh or session restore | [Login page](frontend/app/page.tsx) · [Session expiry](frontend/lib/client/sessionExpiry.ts) |
| Navigation, semester selection or attendance | [Attendance workspace](frontend/screens/AttendanceWorkspace.tsx) · [LTPS calculator](frontend/lib/calculator.ts) |
| Overview or today's classes | [Overview](frontend/screens/OverviewScreen.tsx) |
| Grades or exam rooms | [CGPA](frontend/screens/CGPAScreen.tsx) · [Exam seating](frontend/screens/ExamSeatingScreen.tsx) |
| Weekly schedule or subject names | [Timetable](frontend/screens/TimetableScreen.tsx) · [Course catalog](frontend/lib/course_catalog.ts) |
| Nickname, semester or CGPA privacy | [Settings](frontend/screens/SettingsScreen.tsx) · [Preferences](frontend/lib/client/student_preferences.ts) |
| Website styling | [Global CSS](frontend/app/globals.css) |
| Android glass theme or six-tab dock | [Theme](android/app/src/main/assets/attendly-theme.css) · [Navigation](android/app/src/main/assets/attendly-drawer.js) |
| Android zoom, insets or Back button | [MainActivity.java](android/app/src/main/java/in/voidtech/attendly/MainActivity.java) |
| Live ERP requests | [API routes](frontend/app/api/erp/) · [Server helpers](frontend/lib/server/) |

## Which project should I run?

| Folder | Purpose | Entry point |
| --- | --- | --- |
| [frontend](frontend/) | Next.js website and live ERP API used by the APK | [Web guide](frontend/README.md) |
| [android](android/) | Native Android WebView and Gradle APK build | [Build guide](android/README.md) |
| [mobile](mobile/) | Separate Expo / React Native prototype | [Expo guide](mobile/README.md) |
| [backend](backend/) | Local FastAPI demo with live login disabled | [Demo guide](backend/README.md) |
| [docs](docs/) | Deployment checks and historical material | [Documentation index](docs/README.md) |

For a shared UI change, start in **frontend**. For an APK-only change, start in **android**. The [GitHub workflows](.github/workflows/) run checks and package the APK.

Keep real ERP credentials, session cookies and local environment files out of Git.
