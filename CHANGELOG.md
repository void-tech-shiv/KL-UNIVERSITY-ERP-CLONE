# Changelog

All notable changes to KLAttendly are documented in this file.

## [V9 — Academic Features Update (Web v0.9.0 / Flutter v1.3.0+17)] - 2026-12-22

### Added & Fixed
- **Detailed Attendance Register (`POST /api/attendance/register` & `POST /api/erp/attendance/register`)**: Added date range filtering (`fromDate`/`toDate` on Web and Flutter `showDateRangePicker`), merged multi-row `<thead>` (`colspan`/`rowspan`) header flattening, vertical row-per-session table parsing, and `attendance_register` remote feature flag enforcement.
- **Internal Marks Complete Fix**:
  - Updated `safeInternalMarksDetailPathFromUrl` and `usesInternalMarksSubRouteGet` to accept live KL NewERP `examsection/examstudentcourseinternalsummativeqpwisemarksinfo/index_student_marks` and `examsection/examstudentcourseinternalformativecowisemarksinfo/index_student_marks` assessment detail endpoints with required `X-Requested-With: XMLHttpRequest` + `Referer` headers.
  - Added fragment HTML parsing fallback (`$.root()` when `<body>` is omitted), numeric QP headers, `Co1..CoN` columns, `"Student Uniid"` identity check, `-1`/`-2`/`A`/unaggregated `0` pending markers, and `"No results found."` -> `not_published` mapping.
  - Fixed initial term resolution sync on Web, added 2-worker bounded concurrency, 1-time parent refresh + retry on expired `detailToken`, and individual component Retry buttons on Web & Flutter while preserving the BETA badge (`internal_marks_beta`).
- **Course Handouts Integration (`GET /api/erp/handouts`, `GET /api/erp/handouts/detail`)**:
  - Integrated ERP `getstudentcourseshandouts`, `getstudentcourseshandoutsbyid`, and session-bound AES-256-GCM sealed `viewhandout` detail endpoints behind the `course_handouts` feature flag.
  - Built 6-tab detail views (`Overview`, `Syllabus`, `Outcomes`, `Delivery Plan`, `Evaluation`, `Faculty`) with CO/unit syllabus structuring, search within handout, Expand/Collapse all units, Copy section, Print-friendly `@media print` layout on Web, and full Native Flutter UI (`mobile/lib/features/handouts/`).
- **Remote Feature Flags**: Added `attendance_register` and `course_handouts` alongside `internal_marks_beta` across Python MongoDB schema (`backend/app/mongo_schema.py`), Web (`cloud_v8_core.mjs` / `/admin/features`), and Flutter (`RemoteFeatureFlags`).

### Preserved
- Existing LTPS weighting (`L: 100%, T: 50%, P: 50%, S: 25%`) and calculations remain unchanged.
- `HOSTEL_OUTPASS_ENABLED` remains `false`.

## [V8.1 — MongoDB Atlas Integration] - 2026-12-20
- Replaced Cloudflare D1 with pooled PyMongo / MongoDB Atlas repository APIs in `backend/` while retaining Cloudflare Workers website hosting and Cloudflare R2 advertisement asset storage.

## [V8 — Cloud Database & Admin Control Panel] - 2026-12-19
- Added cloud student settings sync, MFA-protected `/admin/*` control panel, Sponsored ad placements, centralized announcements, and remote feature flags.
