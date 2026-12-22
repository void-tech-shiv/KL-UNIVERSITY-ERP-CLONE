# KLAttendly V9 — Academic Features Architecture

## Scope
- **Web Version**: `0.9.0` (`frontend/package.json`)
- **Flutter Version**: `1.3.0+17` (`mobile/pubspec.yaml`)
- **Feature Flags**: `attendance_register` (`true`), `internal_marks_beta` (`true`), `course_handouts` (`true`), `hostel_outpass` (`false`)

## 1. Detailed Attendance Register
- **Verified Upstream**: `studentattendance/studentdailyattendance/getindicregister` (AJAX `GET` from `courselist` row links).
- **App Endpoints**: `POST /api/attendance/register` and alias `POST /api/erp/attendance/register`.
- **Capabilities**: Merged/nested `<thead>` flattening (`colspan`/`rowspan`), vertical row-per-session tables, status filter (`All` / `Present` / `Absent`), date-range filtering (Web `<input type="date">` & Flutter `showDateRangePicker`), session-bound AES-256-GCM token validation, and `attendance_register` feature flag gating.

## 2. Internal Marks Complete Fix
- **Root Causes Resolved**:
  1. `safeInternalMarksDetailPathFromUrl` and `usesInternalMarksSubRouteGet` previously rejected live ERP `examsection/...` assessment detail routes.
  2. Live ERP `.crudjax3` modal endpoints return raw HTML fragments without `<body>` / `.modal-body` wrappers, requiring `$.root()` scope fallback plus AJAX headers (`X-Requested-With: XMLHttpRequest`, `Referer`).
  3. Live Summative QP-wise tables use numeric question headers (`14`, `15`, ...) and pending markers (`-1`, `A`), while Formative CO-wise tables use `Co1..Co6`, `Student Uniid`, and `"No results found."` when unpublished.
- **Capabilities**: Initial term resolution sync, 2-worker bounded detail concurrency, single parent-refresh retry on expired `detailToken`, per-component Retry actions on Web & Flutter, and `internal_marks_beta` gating.

## 3. Course Handouts Integration
- **Verified Upstream**:
  - `GET /index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Fgetstudentcourseshandouts`
  - `POST /index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Fgetstudentcourseshandoutsbyid`
  - `GET /index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Fviewhandout&id=<TOKEN>`
- **App Endpoints**: `GET /api/erp/handouts` and `GET /api/erp/handouts/detail?token=<SEALED_TOKEN>`.
- **Capabilities**: 6-tab viewer (`Overview`, `Syllabus`, `Outcomes`, `Delivery Plan`, `Evaluation`, `Faculty`) across Web & Flutter with CO/unit syllabus structuring, search within handout, Expand/Collapse all units, Copy section, and `@media print` Web styling.

## Security & Privacy
- All detail and handout URLs remain server-side sealed per authenticated `studentId` (AES-256-GCM) and never accept client-supplied upstream URLs or arbitrary student identifiers.
- No ERP passwords, session cookies, detailed attendance records, internal marks, or handouts are persisted into MongoDB.
