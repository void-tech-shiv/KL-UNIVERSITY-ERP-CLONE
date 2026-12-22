# KLAttendly V9 — Detailed Attendance Register

## 1. Verified University ERP Register Contract

Inspected via authenticated Chrome session (`2026-2027`, `Even Sem`) on `https://newerp.kluniversity.in`:

- **Attendance summary route:**
  `POST /index.php?r=studentattendance%2Fstudentdailyattendance%2Fcourselist`
- **Observed Attendance Register column link:**
  `<a class="crudjax" href="/index.php?r=studentattendance%2Fstudentdailyattendance%2Fgetindicregister&amp;id=<TOKEN>&amp;profileid=<ID>">Register</a>`
- **Register detail endpoint (`GET` AJAX):**
  `GET /index.php?r=studentattendance%2Fstudentdailyattendance%2Fgetindicregister&id=<TOKEN>&profileid=<ID>`
  - Headers: `X-Requested-With: XMLHttpRequest`, `Accept: text/html, */*; q=0.01`, `Referer: https://newerp.kluniversity.in/index.php?r=studentattendance%2Fstudentdailyattendance%2Fsearchgetinput`
- **Register detail HTML layout:**
  - Container: `#printTable` -> `.card` -> `#w0` -> `table.table.table-striped.table-bordered`
  - Fixed metadata `<th>` columns (indices `0..14`): `Coursecode`, `Coursedesc`, `Student Uni Id`, `Student Name`, `Ltps`, `Section`, `Year`, `Semester`, `Fr Date`, `Total Conducted`, `Total Attended`, `Total Absent`, `Tcbr`, `Percentage`, `Weighted Percentage`
  - Dynamic date/hour `<th>` columns (index `15+`): `DD/MM/YY H <hour_number>` (e.g. `16/11/26 H 3`), matched across `<tr data-key="0">` status cells (`P`, `A`, or special statuses).

---

## 2. Backend Security & API Flow (`POST /api/attendance/register`)

1. `/api/erp/attendance` parses `courselist` HTML, validates each register link via `validateRegisterHref()` (must match `https://newerp.kluniversity.in/index.php` with `r=studentattendance/studentdailyattendance/getindicregister`, `id`, and `profileid`), and seals an AES-256-GCM opaque `registerToken` bound strictly to `(studentId, sessionKey, academicYear, semester, courseCode, component, section)`.
2. `POST /api/attendance/register` rejects raw client URL fields (`url`, `href`, `targetUrl`, `registerHref`, `endpoint`, `path`), validates CSRF + Origin + active student session, decrypts/verifies `registerToken` (or resolves fresh ownership directly from authenticated `searchgetinput` + `courselist`), and fetches `getindicregister` with timeouts & resilience guards.
3. `parseAttendanceRegisterHtml()` ignores `Student Uni Id` / `Student Name` (never leaked), extracts metadata + dynamic `DD/MM/YY H <N>` slots, converts dates to ISO `YYYY-MM-DD`, deduplicates `(date, hour)`, preserves unknown raw statuses safely, and sorts newest date/hour first.
4. Both server (`registerCache`, 60s TTL, max 256 entries) and Web/Flutter clients isolate entries by student/session and deduplicate simultaneous in-flight requests. Private detailed attendance logs are never stored in MongoDB or persistent disk caches.

---

## 3. UI Highlights (Web + Native Flutter)

- **Web ([AttendanceRegisterModal.tsx](file:///c:/Users/shivanshu%20satyajeet/Desktop/ERP%20-%20KLATTENDLY/ERP/frontend/components/AttendanceRegisterModal.tsx)):** Clickable LTPS component chips with section pill and right chevron (`SubjectProgressCard`), centered desktop glassmorphic modal / mobile bottom sheet, summary progress bar, `All` / `Present` / `Absent` filters, Refresh button, keyboard `Escape` support, skeleton loader, and session-expiry recovery.
- **Flutter ([attendance_register_sheet.dart](file:///c:/Users/shivanshu%20satyajeet/Desktop/ERP%20-%20KLATTENDLY/ERP/mobile/lib/features/attendance/presentation/attendance_register_sheet.dart)):** Clickable component rows with trailing chevron inside `_SubjectAttendanceCard`, native modal bottom sheet (`AttendanceRegisterSheet`), summary cards, progress bar, `All` / `Present` / `Absent` filters, pull-to-refresh, and session-expiry handling.
