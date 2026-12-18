import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  computeProfileCourseStats,
  filterAndPaginateProfileCourses,
  groupCoursesByCodeAndTerm,
  listTermOptions,
  profileInitials,
  resolveCurrentTerm,
} from '../lib/profile_helpers_core.mjs';
import {
  COURSES_PATH,
  COURSES_ROUTE,
  deduplicateCourseRows,
  DEFAULT_MAX_COURSE_PAGES,
  fetchAllCoursePages,
  pageFromCoursesLink,
  parseCoursesPageHtml,
  parseDisciplineHtml,
  parseProfileOverviewHtml,
  PROFILE_PATH,
  resolveMaxCoursePages,
  resolveSafeProfilePhotoPath,
  sanitizeProfileImageDataUri,
} from '../lib/server/erp_profile.ts';
import {
  buildDevCoursesResponse,
  buildDevDisciplineResponse,
  buildDevProfileOverview,
} from '../lib/server/erp_profile_mock.ts';

const STUDENT_ID = '2400030123';

function profileOverviewFixture({
  id = STUDENT_ID,
  email = 'student@example.edu',
  dob = '2005-04-12',
  admission = '2024-07-29',
  img = '/uploads/photo_test.jpg',
} = {}) {
  return `
    <html><body>
      <table>
        <tr><th>Full Name</th><td>Test Student Name</td></tr>
        <tr><th>University ID</th><td>${id}</td></tr>
        <tr><th>Email Address</th><td>${email}</td></tr>
        <tr><th>Date of Birth</th><td>${dob}</td></tr>
        <tr><th>Admission Date</th><td>${admission}</td></tr>
      </table>
      ${img ? `<img alt="Student Profile" src="${img}" />` : ''}
    </body></html>
  `;
}

function buildCoursesHtmlPage({
  page = 1,
  perPage = 20,
  totalItems = 55,
  studentId = STUDENT_ID,
  rowsOverride = null,
}) {
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / perPage);
  const first = totalItems === 0 ? 0 : (page - 1) * perPage + 1;
  const last = totalItems === 0 ? 0 : Math.min(page * perPage, totalItems);
  const rows = [];

  if (rowsOverride) {
    rows.push(...rowsOverride);
  } else if (totalItems > 0) {
    const parts = ['L', 'T', 'P', 'S'];
    for (let idx = first; idx <= last; idx++) {
      const courseIdx = Math.ceil(idx / 2);
      const sem = courseIdx % 3 === 0 ? 'Odd Sem' : 'Even Sem';
      const acYear = courseIdx > 20 ? '2024-2025' : '2025-2026';
      const code = `24CS${String(2000 + courseIdx)}`;
      const ltps = parts[(idx - 1) % parts.length];
      rows.push({
        id: studentId,
        year: acYear === '2025-2026' ? '2nd Year' : '1st Year',
        acYear,
        sem,
        code,
        name: `Course Subject ${courseIdx}`,
        ltps,
        section: `S-${String((idx % 12) + 1).padStart(2, '0')}`,
        faculty: `Prof. Faculty ${idx}`,
      });
    }
  }

  const tbody =
    totalItems === 0
      ? '<tr><td colspan="10">No results found.</td></tr>'
      : rows
          .map(
            (r, i) => `
          <tr>
            <td>${first + i}</td>
            <td>${r.id ?? studentId}</td>
            <td>${r.year}</td>
            <td>${r.acYear}</td>
            <td>${r.sem}</td>
            <td>${r.code}</td>
            <td>${r.name}</td>
            <td>${r.ltps}</td>
            <td>${r.section}</td>
            <td>${r.faculty}</td>
          </tr>`,
          )
          .join('');

  const pageLinks = [];
  for (let p = 1; p <= totalPages; p++) {
    pageLinks.push(
      `<li class="${p === page ? 'active' : ''}"><a href="/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Ftab_index_personal&amp;page=${p}">${p}</a></li>`,
    );
  }
  const pagination =
    totalPages > 1 ? `<ul class="pagination">${pageLinks.join('')}</ul>` : '';

  const summary =
    totalItems === 0
      ? ''
      : `<div class="summary">Showing ${first}-${last} of ${totalItems} items.</div>`;

  return `
    <html><body>
      <div class="grid-view" id="w0">
        ${summary}
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>University Id</th>
              <th>Year</th>
              <th>Academic Year</th>
              <th>Semester</th>
              <th>Course Code</th>
              <th>Course Name</th>
              <th>LTPS</th>
              <th>Section</th>
              <th>Faculty Name</th>
            </tr>
          </thead>
          <tbody>${tbody}</tbody>
        </table>
        ${pagination}
      </div>
    </body></html>
  `;
}

test('parses verified profile HTML extracting only allowed personal fields and safe photo paths', () => {
  const parsed = parseProfileOverviewHtml(profileOverviewFixture(), STUDENT_ID);
  assert.equal(parsed.profile.universityId, STUDENT_ID);
  assert.equal(parsed.profile.fullName, 'Test Student Name');
  assert.equal(parsed.profile.email, 'student@example.edu');
  assert.equal(parsed.profile.dateOfBirth, '2005-04-12');
  assert.equal(parsed.profile.admissionDate, '2024-07-29');
  assert.equal(parsed.photoPath, '/uploads/photo_test.jpg');

  const missingFields = parseProfileOverviewHtml(
    profileOverviewFixture({ email: '-', dob: 'N/A', img: '' }),
    STUDENT_ID,
  );
  assert.equal(missingFields.profile.email, null);
  assert.equal(missingFields.profile.dateOfBirth, null);
  assert.equal(missingFields.photoPath, null);
});

test('rejects unsafe photo origins, oversized images, login screens, and mismatched student IDs', () => {
  assert.equal(resolveSafeProfilePhotoPath('https://evil.example/avatar.png'), null);
  assert.equal(resolveSafeProfilePhotoPath('javascript:alert(1)'), null);
  assert.equal(sanitizeProfileImageDataUri('text/html', new Uint8Array(20)), null);
  const validPngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  assert.equal(sanitizeProfileImageDataUri('image/png', new Uint8Array(2_000_001)), null);
  assert.equal(sanitizeProfileImageDataUri('image/png', new Uint8Array(16).fill(1)), null);
  const validUri = sanitizeProfileImageDataUri('image/png; charset=utf-8', validPngBytes);
  assert.ok(validUri?.startsWith('data:image/png;base64,'));

  assert.throws(
    () => parseProfileOverviewHtml('<html><form><input name="LoginForm[username]"></form></html>', STUDENT_ID),
    /re-authentication/,
  );
  assert.throws(
    () => parseProfileOverviewHtml(profileOverviewFixture({ id: '9999999999' }), STUDENT_ID),
    /another ERP account|another student/,
  );
});

test('discipline parser distinguishes confirmed empty records from unverified HTML errors', () => {
  const emptyConfirmed = parseDisciplineHtml(
    `<html><body><div>University Id: ${STUDENT_ID}</div><table><thead><tr><th>Incident</th><th>Suspension Start Date</th><th>Suspension End Date</th><th>Academic Year</th><th>Punishment</th></tr></thead><tbody><tr><td colspan="5">No results found.</td></tr></tbody></table></body></html>`,
    STUDENT_ID,
  );
  assert.deepEqual(emptyConfirmed, { confirmedNoRecords: true, records: [] });

  assert.throws(
    () => parseDisciplineHtml('<html><body><div>Random page without discipline tab</div></body></html>', STUDENT_ID),
    /Unable to load disciplinary records\./,
  );
});

test('dynamic course pagination supports 1 page, 3 pages (55 records), 5 pages, and 10 pages without hardcoding', async () => {
  assert.equal(DEFAULT_MAX_COURSE_PAGES, 10);
  assert.equal(resolveMaxCoursePages(12), 12);
  assert.equal(pageFromCoursesLink('/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Ftab_index_personal&page=4'), 4);
  assert.equal(pageFromCoursesLink('https://evil.example/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Ftab_index_personal&page=2'), null);

  // Scenario 1: One available source page (8 records)
  const calls1 = [];
  const res1 = await fetchAllCoursePages({
    authenticatedStudentId: STUDENT_ID,
    fetchPage: async (p) => {
      calls1.push(p);
      return buildCoursesHtmlPage({ page: p, perPage: 20, totalItems: 8 });
    },
  });
  assert.deepEqual(calls1, [1]);
  assert.equal(res1.records.length, 8);
  assert.equal(res1.pagination.pagesFetched, 1);
  assert.equal(res1.pagination.totalSourcePages, 1);
  assert.equal(res1.pagination.exceededMaxPages, false);

  // Scenario 2: Three available source pages containing 55 records (1-20, 21-40, 41-55)
  const calls3 = [];
  const res3 = await fetchAllCoursePages({
    authenticatedStudentId: STUDENT_ID,
    fetchPage: async (p) => {
      calls3.push(p);
      return buildCoursesHtmlPage({ page: p, perPage: 20, totalItems: 55 });
    },
  });
  assert.deepEqual(calls3, [1, 2, 3]);
  assert.equal(res3.records.length, 55);
  assert.equal(res3.pagination.pagesFetched, 3);
  assert.equal(res3.pagination.totalSourcePages, 3);
  assert.equal(res3.pagination.totalSourceItems, 55);
  assert.equal(res3.pagination.exceededMaxPages, false);

  // Scenario 3: Five available source pages (92 records)
  const calls5 = [];
  const res5 = await fetchAllCoursePages({
    authenticatedStudentId: STUDENT_ID,
    fetchPage: async (p) => {
      calls5.push(p);
      return buildCoursesHtmlPage({ page: p, perPage: 20, totalItems: 92 });
    },
  });
  assert.deepEqual(calls5, [1, 2, 3, 4, 5]);
  assert.equal(res5.records.length, 92);
  assert.equal(res5.pagination.pagesFetched, 5);

  // Scenario 4: Ten available source pages (192 records)
  const calls10 = [];
  const res10 = await fetchAllCoursePages({
    authenticatedStudentId: STUDENT_ID,
    fetchPage: async (p) => {
      calls10.push(p);
      return buildCoursesHtmlPage({ page: p, perPage: 20, totalItems: 192 });
    },
  });
  assert.equal(calls10.length, 10);
  assert.equal(res10.records.length, 192);
  assert.equal(res10.pagination.pagesFetched, 10);
  assert.equal(res10.pagination.exceededMaxPages, false);

  // Exceeding configured maxPages reports exceededMaxPages clearly
  const calls12 = [];
  const resExceeded = await fetchAllCoursePages({
    authenticatedStudentId: STUDENT_ID,
    maxPages: 10,
    fetchPage: async (p) => {
      calls12.push(p);
      return buildCoursesHtmlPage({ page: p, perPage: 20, totalItems: 230 });
    },
  });
  assert.equal(calls12.length, 10);
  assert.equal(resExceeded.pagination.exceededMaxPages, true);
  assert.equal(resExceeded.pagination.totalSourcePages, 12);
});

test('handles empty pages, duplicate records, different faculty assignments, and missing fields without dropping rows', async () => {
  // Empty page
  const emptyRes = await fetchAllCoursePages({
    authenticatedStudentId: STUDENT_ID,
    fetchPage: async () => buildCoursesHtmlPage({ page: 1, totalItems: 0 }),
  });
  assert.deepEqual(emptyRes.records, []);
  assert.equal(emptyRes.pagination.totalSourcePages, 0);

  // Duplicate rows across pages vs distinct faculty assignments + missing fields
  const page1Html = buildCoursesHtmlPage({
    page: 1,
    perPage: 4,
    totalItems: 6,
    rowsOverride: [
      { year: '2nd Year', acYear: '2025-2026', sem: 'Even Sem', code: '24CS2101', name: 'Data Structures', ltps: 'L', section: 'S-12', faculty: 'Dr. Kavitha Rao' },
      { year: '2nd Year', acYear: '2025-2026', sem: 'Even Sem', code: '24CS2101', name: 'Data Structures', ltps: 'L', section: 'S-12', faculty: 'Dr. Anand Kumar' },
      { year: '2nd Year', acYear: '2025-2026', sem: 'Even Sem', code: '24CS2101', name: 'Data Structures', ltps: 'P', section: 'S-12', faculty: 'Prof. Nikhil Verma' },
      { year: '', acYear: '2025-2026', sem: 'Even Sem', code: '24CS2199', name: 'Elective Seminar', ltps: '', section: '-', faculty: 'N/A' },
    ],
  });
  const page2Html = buildCoursesHtmlPage({
    page: 2,
    perPage: 4,
    totalItems: 6,
    rowsOverride: [
      // Exact duplicate of row 1 on page 1
      { year: '2nd Year', acYear: '2025-2026', sem: 'Even Sem', code: '24CS2101', name: 'Data Structures', ltps: 'L', section: 'S-12', faculty: 'Dr. Kavitha Rao' },
      // Same course code in different semester must NEVER be merged with Even Sem
      { year: '2nd Year', acYear: '2025-2026', sem: 'Odd Sem', code: '24CS2101', name: 'Data Structures', ltps: 'L', section: 'S-01', faculty: 'Dr. Kavitha Rao' },
    ],
  });

  const aggregated = await fetchAllCoursePages({
    authenticatedStudentId: STUDENT_ID,
    fetchPage: async (p) => (p === 1 ? page1Html : page2Html),
  });
  assert.equal(aggregated.pagination.duplicateRowsRemoved, 1);
  assert.equal(aggregated.records.length, 5);

  const missingRow = aggregated.records.find((r) => r.courseCode === '24CS2199');
  assert.ok(missingRow, 'Legitimate row with missing optional fields must be preserved');
  assert.equal(missingRow.year, 'Not specified');
  assert.equal(missingRow.ltps, 'Unknown');
  assert.equal(missingRow.section, 'Not assigned');
  assert.equal(missingRow.facultyName, 'Not assigned');

  const grouped = groupCoursesByCodeAndTerm(aggregated.records);
  assert.equal(grouped.length, 3);
  const evenDs = grouped.find((g) => g.courseCode === '24CS2101' && g.semester === 'Even Sem');
  assert.equal(evenDs?.components.length, 3);
  assert.deepEqual(
    evenDs?.components.map((c) => c.facultyName).sort(),
    ['Dr. Anand Kumar', 'Dr. Kavitha Rao', 'Prof. Nikhil Verma'],
  );
  const oddDs = grouped.find((g) => g.courseCode === '24CS2101' && g.semester === 'Odd Sem');
  assert.ok(oddDs);
});

test('partial page failure and expired auth fail closed instead of serving incomplete data', async () => {
  await assert.rejects(
    () =>
      fetchAllCoursePages({
        authenticatedStudentId: STUDENT_ID,
        fetchPage: async (p) => {
          if (p === 1) return buildCoursesHtmlPage({ page: 1, perPage: 20, totalItems: 55 });
          if (p === 2) return buildCoursesHtmlPage({ page: 2, perPage: 20, totalItems: 55 });
          throw new Error('Upstream HTTP 500 on page 3');
        },
      }),
    (err) => err?.code === 'COURSES_PARTIAL_FAILURE',
  );

  // Shifted total items mid-pagination triggers partial failure safeguard
  await assert.rejects(
    () =>
      fetchAllCoursePages({
        authenticatedStudentId: STUDENT_ID,
        fetchPage: async (p) =>
          buildCoursesHtmlPage({ page: p, perPage: 20, totalItems: p === 1 ? 55 : 45 }),
      }),
    (err) => err?.code === 'COURSES_PARTIAL_FAILURE',
  );

  // Login form on subsequent page signals UPSTREAM_LOGIN (401)
  await assert.rejects(
    () =>
      fetchAllCoursePages({
        authenticatedStudentId: STUDENT_ID,
        fetchPage: async (p) => {
          if (p === 1) return buildCoursesHtmlPage({ page: 1, perPage: 20, totalItems: 30 });
          return '<html><form><input name="LoginForm[username]"></form></html>';
        },
      }),
    (err) => err?.code === 'UPSTREAM_LOGIN',
  );

  // Deduplication helper preserves distinct faculty assignments even in direct call
  const dedup = deduplicateCourseRows([
    { id: '1', year: '2nd', academicYear: '2025-2026', semester: 'Even Sem', courseCode: 'CS1', courseName: 'DS', ltps: 'L', section: 'A', facultyName: 'Prof 1' },
    { id: '2', year: '2nd', academicYear: '2025-2026', semester: 'Even Sem', courseCode: 'CS1', courseName: 'DS', ltps: 'L', section: 'A', facultyName: 'Prof 2' },
    { id: '3', year: '2nd', academicYear: '2025-2026', semester: 'Even Sem', courseCode: 'CS1', courseName: 'DS', ltps: 'L', section: 'A', facultyName: 'Prof 1' },
  ]);
  assert.equal(dedup.records.length, 2);
  assert.equal(dedup.duplicateRowsRemoved, 1);
});

test('current semester default filter, complete course history, statistics, and search filtering work cleanly', () => {
  const full = buildDevCoursesResponse();
  assert.equal(full.currentAcademicYear, '2025-2026');
  assert.equal(full.currentSemester, 'Even Sem');
  assert.equal(full.stats.totalLtpsRecords, full.courses.length);
  assert.ok(full.stats.totalUniqueCourses >= 10);
  assert.equal(full.stats.academicYearsAvailable, 2);

  // Configured student preference semester takes priority as default when present
  const resolvedConfigured = resolveCurrentTerm(full.courses, '2025-2026', 'Odd Sem');
  assert.deepEqual(resolvedConfigured, {
    currentAcademicYear: '2025-2026',
    currentSemester: 'Odd Sem',
  });
  const statsConfigured = computeProfileCourseStats(full.courses, '2025-2026', 'Odd Sem');
  assert.equal(statsConfigured.currentSemesterCourses, 3);

  // Complete course history via All Courses ("all" / "all") includes earlier 2024-2025 courses
  const history = filterAndPaginateProfileCourses(full.courses, {
    academicYear: 'all',
    semester: 'all',
    pageSize: 50,
  });
  assert.ok(history.groups.some((g) => g.academicYear === '2024-2025'));

  // Search by faculty name, course code, LTPS, and pagination
  const facultyMatch = filterAndPaginateProfileCourses(full.courses, {
    academicYear: 'all',
    semester: 'all',
    search: 'Rekha Menon',
  });
  assert.equal(facultyMatch.totalGroups, 1);
  assert.equal(facultyMatch.groups[0].courseCode, '24CS2101');
  assert.equal(listTermOptions(full.courses).availableYears.length, 2);
});

test('courses route targets confirmed ERP route, enforces auth/security, and frontend avoids repeated requests and persistent storage', () => {
  assert.equal(COURSES_ROUTE, 'studentinfo/studentcoursemappingmasterinfoview/tab_index_personal');
  assert.equal(
    COURSES_PATH,
    '/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Ftab_index_personal',
  );
  assert.equal(PROFILE_PATH, '/index.php?r=studentinfo%2Fstudentprofileinfo%2Fviewprofileindi');

  const coursesRoute = readFileSync(new URL('../app/api/profile/courses/route.ts', import.meta.url), 'utf8');
  const coursesTab = readFileSync(new URL('../components/profile/ProfileCoursesTab.tsx', import.meta.url), 'utf8');
  const profileScreen = readFileSync(new URL('../screens/ProfileScreen.tsx', import.meta.url), 'utf8');
  const profileApi = readFileSync(new URL('../lib/client/profile_api.ts', import.meta.url), 'utf8');

  assert.match(coursesRoute, /COURSES_PATH/);
  assert.match(coursesRoute, /fetchAllCoursePages/);
  assert.match(coursesRoute, /COURSES_PARTIAL_FAILURE/);
  assert.match(coursesRoute, /UPSTREAM_LOGIN/);
  assert.match(coursesTab, /Total Unique Courses/);
  assert.match(coursesTab, /Total LTPS Records/);
  assert.match(coursesTab, /Current Semester Courses/);
  assert.match(coursesTab, /Academic Years/);
  assert.match(coursesTab, /All Courses/);
  assert.match(coursesTab, /exceededMaxPages/);
  assert.match(profileScreen, /fetchedNonces\.current\.courses === coursesNonce/);
  assert.match(profileScreen, /resolveCurrentTerm/);
  assert.match(profileApi, /dashboard(?:Json)?Fetch/);

  assert.equal(profileInitials('Preview Student', STUDENT_ID), 'PS');
  assert.equal(buildDevProfileOverview(STUDENT_ID).profile.universityId, STUDENT_ID);
  assert.equal(buildDevDisciplineResponse().confirmedNoRecords, true);
});

import { test as coursesLiveIntegrationTest } from 'node:test';
import liveCoursesAssert from 'node:assert/strict';
import { readFileSync as readCoursesModuleSource } from 'node:fs';
import {
  classifyCoursesFailure,
  courseStructureFingerprint,
  fetchAllCoursePages as fetchLiveCoursePages,
  parseCoursesPageHtml as parseLiveCoursePageHtml,
  ProfileUpstreamError as LiveProfileUpstreamError,
} from '../lib/server/erp_profile.ts';
import { resolveCurrentTerm as resolveCourseCurrentTerm } from '../lib/profile_helpers_core.mjs';

coursesLiveIntegrationTest('courses API route removes dev mock fallback and classifies upstream errors', () => {
  const routeSrc = readCoursesModuleSource(
    new URL('../app/api/profile/courses/route.ts', import.meta.url),
    'utf8',
  );
  liveCoursesAssert.doesNotMatch(
    routeSrc,
    /erp_profile_mock|isProfileDevMockEnabled|buildDevCoursesResponse/,
  );
  liveCoursesAssert.match(routeSrc, /UPSTREAM_LOGIN/);
  liveCoursesAssert.match(routeSrc, /clearERPState/);
  liveCoursesAssert.match(routeSrc, /location\.includes\(['"]site\/login['"]\)/);
  liveCoursesAssert.match(routeSrc, /response\.status === 403/);
  liveCoursesAssert.match(routeSrc, /COURSES_PARTIAL_FAILURE/);
  liveCoursesAssert.match(routeSrc, /classifyERPTransportError/);
  liveCoursesAssert.match(routeSrc, /courseStructureFingerprint/);

  const tabSrc = readCoursesModuleSource(
    new URL('../components/profile/ProfileCoursesTab.tsx', import.meta.url),
    'utf8',
  );
  liveCoursesAssert.match(tabSrc, /availableSemesters\.length/);
  liveCoursesAssert.match(tabSrc, /describeCoursesError/);
});

coursesLiveIntegrationTest('parseCoursesPageHtml handles Yii2 filter rows, "1 to 20 of 55", and safe pagination paths', async () => {
  const page1Rows = Array.from({ length: 20 }, (_, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>2nd Year</td>
      <td>2025-2026</td>
      <td>Even Sem</td>
      <td>24CS21${String(i + 1).padStart(2, '0')}</td>
      <td>Course Title ${i + 1}</td>
      <td>${['L', 'T', 'P', 'S'][i % 4]}</td>
      <td>S-01</td>
      <td>Dr. Faculty ${i + 1}</td>
    </tr>`).join('');

  const yiiHtml1 = `
    <html><body>
      <p>ID No: 10945</p>
      <div class="grid-view">
        <div class="summary">Showing 1 to 20 of 55 entries.</div>
        <table>
          <thead>
            <tr>
              <th>#</th><th>Study Year</th><th>Acad Year</th><th>Reg Sem</th>
              <th>Course Code</th><th>Course Title</th><th>LTPS</th><th>Sec</th><th>Emp Name</th>
            </tr>
            <tr class="filters">
              <td></td><th><input type="text" value="filter"></th><th></th><th></th>
              <th><input type="text"></th><th></th><th></th><th></th><th></th>
            </tr>
          </thead>
          <tbody>${page1Rows}</tbody>
        </table>
        <ul class="pagination">
          <li class="next"><a href="/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Ftab_index_personal&amp;page=2&amp;per-page=20" data-page="1">&raquo;</a></li>
        </ul>
      </div>
    </body></html>`;

  const parsed1 = parseLiveCoursePageHtml(yiiHtml1, '2400030001', 1);
  liveCoursesAssert.equal(parsed1.records.length, 20);
  liveCoursesAssert.equal(parsed1.totalItems, 55);
  liveCoursesAssert.equal(parsed1.totalPages, 3);
  liveCoursesAssert.equal(parsed1.nextPage, 2);
  liveCoursesAssert.equal(
    parsed1.nextPath,
    '/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Ftab_index_personal&page=2&per-page=20',
  );
  liveCoursesAssert.equal(parsed1.records[0].facultyName, 'Dr. Faculty 1');

  const visitedPaths = [];
  const p2Rows = Array.from({ length: 20 }, (_, i) =>
    `<tr><td>${i + 21}</td><td>2nd Year</td><td>2025-2026</td><td>Even Sem</td><td>24CS22${i}</td><td>Course ${i + 21}</td><td>L</td><td>S-02</td><td>Faculty B</td></tr>`,
  ).join('');
  const p3Rows = Array.from({ length: 15 }, (_, i) =>
    `<tr><td>${i + 41}</td><td>2nd Year</td><td>2025-2026</td><td>Even Sem</td><td>24CS23${i}</td><td>Course ${i + 41}</td><td>P</td><td>S-03</td><td>Faculty C</td></tr>`,
  ).join('');
  const mkPage = (rows, s, e, nextAttr) => `
    <div class="grid-view">
      <div class="summary">Showing ${s}-${e} of 55 items.</div>
      <table><thead><tr><th>#</th><th>Year</th><th>Academic Year</th><th>Semester</th><th>Course Code</th><th>Course Name</th><th>LTPS</th><th>Section</th><th>Faculty</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <ul class="pagination">${nextAttr}</ul>
    </div>`;

  const agg = await fetchLiveCoursePages({
    authenticatedStudentId: '2400030001',
    fetchPage: async (pageNum, pagePath) => {
      visitedPaths.push({ pageNum, pagePath });
      if (pageNum === 1) return yiiHtml1;
      if (pageNum === 2) {
        return mkPage(p2Rows, 21, 40, '<li class="next"><a href="#" data-page="2">&raquo;</a></li>');
      }
      return mkPage(p3Rows, 41, 55, '<li class="next disabled"><span>&raquo;</span></li>');
    },
  });
  liveCoursesAssert.equal(agg.records.length, 55);
  liveCoursesAssert.equal(agg.pagination.pagesFetched, 3);
  liveCoursesAssert.equal(
    visitedPaths[1].pagePath,
    '/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Ftab_index_personal&page=2&per-page=20',
  );
  liveCoursesAssert.match(visitedPaths[2].pagePath || '', /page=3/);

  const evilPagerHtml = mkPage(
    p2Rows,
    21,
    40,
    '<li class="next"><a href="https://evil.example/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Ftab_index_personal&page=3" data-page="2">3</a></li>',
  );
  liveCoursesAssert.throws(
    () => parseLiveCoursePageHtml(evilPagerHtml, '2400030001', 2),
    (err) => err instanceof LiveProfileUpstreamError && err.code === 'COURSES_PARTIAL_FAILURE',
  );
});

coursesLiveIntegrationTest('classifyCoursesFailure and courseStructureFingerprint preserve privacy', () => {
  liveCoursesAssert.equal(
    classifyCoursesFailure('<div class="site-error">You are not allowed to perform this action</div>'),
    'CRS_FORBIDDEN',
  );
  liveCoursesAssert.equal(
    classifyCoursesFailure('<div class="site-error">Unable to verify your data submission</div>'),
    'CRS_CSRF',
  );
  const changedHtml =
    '<table><thead><tr><th>Secret Name</th><th>Student Id</th></tr></thead><tbody><tr><td>Jane Private</td><td>2400039999</td></tr></tbody></table>';
  liveCoursesAssert.equal(classifyCoursesFailure(changedHtml), 'CRS_HEADER_CHANGED');
  const sig = courseStructureFingerprint(changedHtml);
  liveCoursesAssert.match(sig, /^CRS_SHAPE_K\d+_T1_G0_H2_R2_P0_S0$/);
  liveCoursesAssert.doesNotMatch(sig, /Jane|Private|2400039999|Secret/);

  liveCoursesAssert.throws(
    () => parseLiveCoursePageHtml('<html><body><p>University Id: 2400099999</p></body></html>', '2400030001', 1),
    (err) => err instanceof LiveProfileUpstreamError && err.code === 'UPSTREAM_ACCOUNT_MISMATCH',
  );
});

coursesLiveIntegrationTest('resolveCurrentTerm aligns Settings Odd/Even Sem labels with ERP course records', () => {
  const sample = [
    { academicYear: '2025-2026', semester: 'Odd' },
    { academicYear: '2024-2025', semester: 'Even' },
  ];
  const matched = resolveCourseCurrentTerm(sample, '2025-2026', 'Odd Sem');
  liveCoursesAssert.deepEqual(matched, {
    currentAcademicYear: '2025-2026',
    currentSemester: 'Odd',
  });
  const fallback = resolveCourseCurrentTerm(sample, '2026-2027', 'Even Sem');
  liveCoursesAssert.deepEqual(fallback, {
    currentAcademicYear: '2025-2026',
    currentSemester: 'Odd',
  });
});

import { test as profileLiveSyncTest } from 'node:test';
import syncAssert from 'node:assert/strict';
import { readFileSync as readSyncSource } from 'node:fs';
import {
  classifyProfileFailure,
  extractSafeInlineImageDataUri,
  parseDisciplineHtml as parseLiveDisciplineHtml,
  parseProfileOverviewHtml as parseLiveProfileOverviewHtml,
  profileStructureFingerprint,
  ProfileUpstreamError as SyncProfileUpstreamError,
} from '../lib/server/erp_profile.ts';

profileLiveSyncTest('overview and discipline API routes and UI remove runtime mock fixtures', () => {
  const overviewRoute = readSyncSource(new URL('../app/api/profile/route.ts', import.meta.url), 'utf8');
  const disciplineRoute = readSyncSource(
    new URL('../app/api/profile/discipline/route.ts', import.meta.url),
    'utf8',
  );
  const authHelper = readSyncSource(
    new URL('../lib/server/erp_profile_auth.ts', import.meta.url),
    'utf8',
  );
  for (const src of [overviewRoute, disciplineRoute]) {
    syncAssert.doesNotMatch(
      src,
      /erp_profile_mock|isProfileDevMockEnabled|buildDevProfileOverview|buildDevDisciplineResponse/,
    );
  }
  syncAssert.match(authHelper, /UPSTREAM_LOGIN/);
  syncAssert.match(authHelper, /clearERPState/);
  syncAssert.match(authHelper, /classifyERPTransportError/);

  const ovTab = readSyncSource(
    new URL('../components/profile/ProfileOverviewTab.tsx', import.meta.url),
    'utf8',
  );
  const discTab = readSyncSource(
    new URL('../components/profile/ProfileDisciplineTab.tsx', import.meta.url),
    'utf8',
  );
  syncAssert.doesNotMatch(ovTab, /Development Preview/);
  syncAssert.doesNotMatch(ovTab, /Avatar Fallback|Photo Loaded/);
  syncAssert.match(ovTab, /Unable to load personal information\./);
  syncAssert.doesNotMatch(discTab, /Development fixture confirms/);
  syncAssert.match(discTab, /Unable to load disciplinary records\./);
  syncAssert.match(discTab, /Your ERP currently shows no disciplinary records\./);
  syncAssert.match(discTab, /data\.upstreamVerified && data\.confirmedNoRecords/);

  const discRouteSrc = readSyncSource(new URL('../app/api/profile/discipline/route.ts', import.meta.url), 'utf8');
  syncAssert.match(discRouteSrc, /DISCIPLINE_PATH/);
  const settingsSrc = readSyncSource(new URL('../screens/SettingsScreen.tsx', import.meta.url), 'utf8');
  const workspace = readSyncSource(new URL('../screens/AttendanceWorkspace.tsx', import.meta.url), 'utf8');
  const sidebar = readSyncSource(new URL('../components/AppSidebar.tsx', import.meta.url), 'utf8');
  const topbar = readSyncSource(new URL('../components/TopNavbar.tsx', import.meta.url), 'utf8');
  syncAssert.match(workspace, /fetchProfileOverview/);
  syncAssert.match(workspace, /photoUrl=\{profilePhotoUrl\}/);
  syncAssert.match(workspace, /studentName=\{profileFullName\}/);
  syncAssert.match(sidebar, /photoUrl\?: string \| null/);
  syncAssert.match(topbar, /photoUrl\?: string \| null/);
  syncAssert.match(settingsSrc, /photoUrl\?: string \| null/);
});

profileLiveSyncTest('parseProfileOverviewHtml extracts AdminLTE/multi-column fields, excludes parent/dept names, and handles partial fields', () => {
  const validPngB64 = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]).toString('base64');
  const adminLteHtml = `
    <html><body>
      <img src="/assets/logo.png" alt="University Logo" />
      <img src="/index.php?r=site%2Fcaptcha" alt="Captcha" />
      <div class="box-profile">
        <img class="profile-user-img img-circle" src="data:image/png;base64,${validPngB64}" />
        <ul class="list-group">
          <li class="list-group-item"><b>Father Name</b> <span class="pull-right">Wrong Father Name</span></li>
          <li class="list-group-item"><b>Department Name</b> <span class="pull-right">CSE</span></li>
          <li class="list-group-item"><b>Student Id</b> <span class="pull-right">2400030001</span></li>
          <li class="list-group-item"><b>Full Name</b> <span class="pull-right">Aarav Sharma</span></li>
        </ul>
      </div>
      <table class="detail-view">
        <tr>
          <th>Email Address</th><td>aarav@kluniversity.in</td>
          <th>Admission Date</th><td>2024-08-01</td>
        </tr>
        <tr>
          <th>Date of Birth</th><td>-</td>
        </tr>
      </table>
    </body></html>
  `;
  const parsed = parseLiveProfileOverviewHtml(adminLteHtml, '2400030001');
  syncAssert.equal(parsed.profile.fullName, 'Aarav Sharma');
  syncAssert.equal(parsed.profile.email, 'aarav@kluniversity.in');
  syncAssert.equal(parsed.profile.admissionDate, '2024-08-01');
  syncAssert.equal(parsed.profile.dateOfBirth, null);
  syncAssert.ok(parsed.profile.photoUrl?.startsWith('data:image/png;base64,'));
  syncAssert.equal(parsed.photoPath, null);

  // Partial profile with only Student Name present still succeeds gracefully
  const minimalProfile = parseLiveProfileOverviewHtml(
    `<html><body><dl><dt>Student Name</dt><dd>Only Name Present</dd></dl></body></html>`,
    '2400030001',
  );
  syncAssert.equal(minimalProfile.profile.fullName, 'Only Name Present');
  syncAssert.equal(minimalProfile.profile.email, null);

  // Unsafe inline SVG data URI is rejected
  const unsafeSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64');
  syncAssert.equal(extractSafeInlineImageDataUri(`data:image/svg+xml;base64,${unsafeSvg}`), null);

  // Unrecognized HTML fails closed and reports privacy-safe fingerprint
  const randomHtml = '<html><body><div>Unexpected portal banner with John Private 2400030001</div></body></html>';
  syncAssert.throws(
    () => parseLiveProfileOverviewHtml(randomHtml, '2400030001'),
    (err) => err instanceof SyncProfileUpstreamError && err.code === 'UPSTREAM_TAB_UNVERIFIED',
  );
  const sig = profileStructureFingerprint(randomHtml);
  syncAssert.match(sig, /^PRF_SHAPE_K\d+_T0_DL0_LG0_IMG0_DISC0$/);
  syncAssert.doesNotMatch(sig, /John|Private|2400030001/);
});

profileLiveSyncTest('parseDisciplineHtml parses records, rejects lazy stubs, and distinguishes explicit empty vs error states', () => {
  const withRecordsHtml = `
    <html><body>
      <table>
        <thead>
          <tr><th>#</th><th>Academic Year</th><th>Incident</th><th>Suspension Start Date</th><th>Suspension End Date</th><th>Punishment</th></tr>
          <tr class="filters"><td></td><th><input></th><th></th><th></th><th></th><th></th></tr>
        </thead>
        <tbody>
          <tr><td>1</td><td>2024-2025</td><td>Late lab equipment return</td><td>-</td><td>-</td><td>Written warning</td></tr>
        </tbody>
      </table>
    </body></html>
  `;
  const rec = parseLiveDisciplineHtml(withRecordsHtml, '2400030001');
  syncAssert.equal(rec.confirmedNoRecords, false);
  syncAssert.equal(rec.records.length, 1);
  syncAssert.equal(rec.records[0].incidentDescription, 'Late lab equipment return');
  syncAssert.equal(rec.records[0].punishmentDescription, 'Written warning');
  syncAssert.equal(rec.records[0].suspensionStartDate, null);

  // Lazy stub panel containing data-url must NEVER be treated as clean empty record
  syncAssert.throws(
    () =>
      parseLiveDisciplineHtml(
        '<html><body><div id="discipline" data-url="/load">No discipline issues loaded yet</div></body></html>',
        '2400030001',
      ),
    (err) => err instanceof SyncProfileUpstreamError && err.code === 'UPSTREAM_TAB_UNVERIFIED',
  );
  syncAssert.equal(
    classifyProfileFailure('<div class="site-error">Forbidden (#403)</div>', 'discipline'),
    'PRF_FORBIDDEN',
  );
});

import { test as profileDebugTest } from 'node:test';
import debugAssert from 'node:assert/strict';
import {
  buildSafeProfileDiagnostic,
  DISCIPLINE_PATH,
  DISCIPLINE_ROUTE,
  isAllowedProfileContentType,
  normalizeSafeContentType,
  PROFILE_MAX_HTML_LENGTH,
} from '../lib/server/erp_profile.ts';

profileDebugTest('handles >2MB viewprofileindi HTML (embedded base64 assets) while keeping Courses limit at 2MB and rejecting >16MB', () => {
  const validPngB64 = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]).toString('base64');
  // Simulate large inline assets (>2.4MB) typical of viewprofileindi while containing real profile table & photo
  const filler = '<!--' + 'A'.repeat(2_400_000) + '-->';
  // Ensure base64 containing substring "lOgO" in payload does not trigger favicon/logo skip
  const pngWithLogoBytes = 'data:image/png;base64,' + validPngB64;
  const largeProfileHtml = `
    <html><body>
      ${filler}
      <div class="nav-tabs-custom">
        <ul class="nav nav-tabs">
          <li><a href="#w1-tab0" data-toggle="tab">Personal Information</a></li>
          <li><a href="#w1-tab1" data-toggle="tab">Discipline Issues</a></li>
        </ul>
        <div id="w1-tab0" class="tab-pane active">
          <table>
            <tr>
              <td>University Id</td><td>2400030001</td>
              <td rowspan="3"><img class="img-thumbnail" src="${pngWithLogoBytes}" /></td>
            </tr>
            <tr><td>College Email</td><td>student240@kluniversity.in</td></tr>
            <tr><th>First Name</th><td>Rohan</td></tr>
            <tr><th>Last Name</th><td>Kulkarni</td></tr>
          </table>
          <div class="form-group"><label class="control-label">Date of Birth</label><div><input type="text" readonly value="2005-09-21" /></div></div>
          <div class="profile-info-row"><div class="profile-info-name">Admission Date</div><div class="profile-info-value">-</div></div>
        </div>
        <div id="w1-tab1" class="tab-pane">
          <table>
            <thead><tr><th>#</th><th>Incident Description</th><th>Suspension Start Date</th><th>Suspension End Date</th><th>Academic Year</th><th>Punishment Description</th><th></th></tr></thead>
            <tbody><tr><td colspan="7"><div class="empty">No results found.</div></td></tr></tbody>
          </table>
        </div>
      </div>
    </body></html>
  `;
  debugAssert.ok(largeProfileHtml.length > 2_000_000);
  debugAssert.ok(largeProfileHtml.length < PROFILE_MAX_HTML_LENGTH);

  const parsedOverview = parseLiveProfileOverviewHtml(largeProfileHtml, '2400030001');
  debugAssert.equal(parsedOverview.profile.universityId, '2400030001');
  debugAssert.equal(parsedOverview.profile.fullName, 'Rohan Kulkarni');
  debugAssert.equal(parsedOverview.profile.email, 'student240@kluniversity.in');
  debugAssert.equal(parsedOverview.profile.dateOfBirth, '2005-09-21');
  debugAssert.equal(parsedOverview.profile.admissionDate, null);
  debugAssert.ok(parsedOverview.profile.photoUrl?.startsWith('data:image/png;base64,'));

  const parsedDiscipline = parseLiveDisciplineHtml(largeProfileHtml, '2400030001');
  debugAssert.deepEqual(parsedDiscipline, { confirmedNoRecords: true, records: [] });

  // Oversized >16MB profile document fails closed with explicit size reason
  const oversized = '<html><body>' + ' '.repeat(PROFILE_MAX_HTML_LENGTH + 10) + '</body></html>';
  debugAssert.throws(
    () => parseLiveProfileOverviewHtml(oversized, '2400030001'),
    (err) =>
      err instanceof SyncProfileUpstreamError &&
      err.code === 'UPSTREAM_INVALID' &&
      err.diagnosticCode === 'PRF_DOCUMENT_TOO_LARGE',
  );

  // Courses parser remains completely unchanged at 2MB cap
  const oversizedCourses = '<html><body>' + ' '.repeat(2_000_010) + '</body></html>';
  debugAssert.throws(
    () => parseLiveCoursePageHtml(oversizedCourses, '2400030001', 1),
    (err) => err instanceof SyncProfileUpstreamError && err.code === 'UPSTREAM_INVALID',
  );
});

profileDebugTest('distinguishes empty, non-HTML content types, missing discipline tabs, and emits safe PII-free diagnostics', () => {
  // Missing discipline tab in large valid profile document is unavailable (NEVER empty standing)
  const noDiscHtml =
    '<html><body><table><tr><th>University Id</th><td>2400030001</td></tr><tr><th>Full Name</th><td>Test User</td></tr></table></body></html>';
  debugAssert.throws(
    () => parseLiveDisciplineHtml(noDiscHtml, '2400030001'),
    (err) =>
      err instanceof SyncProfileUpstreamError &&
      err.code === 'UPSTREAM_TAB_UNVERIFIED' &&
      err.diagnosticCode === 'PRF_NO_DISCIPLINE_TAB',
  );

  // Empty body emits PRF_EMPTY_BODY
  debugAssert.throws(
    () => parseLiveProfileOverviewHtml('   ', '2400030001'),
    (err) =>
      err instanceof SyncProfileUpstreamError &&
      err.code === 'UPSTREAM_INVALID' &&
      err.diagnosticCode === 'PRF_EMPTY_BODY',
  );

  // Content-Type checks
  debugAssert.equal(normalizeSafeContentType('text/html; charset=UTF-8'), 'text/html');
  debugAssert.equal(normalizeSafeContentType('application/json; charset=utf-8'), 'application/json');
  debugAssert.equal(isAllowedProfileContentType('text/html'), true);
  debugAssert.equal(isAllowedProfileContentType('application/json'), false);

  const diag = buildSafeProfileDiagnostic({
    section: 'overview',
    httpStatus: 200,
    contentType: 'text/html; charset=UTF-8; secret=ignore',
    responseSize: 2_450_112,
    validationFailureReason: 'DOCUMENT_TOO_LARGE',
    code: 'PRF_DOCUMENT_TOO_LARGE',
    structure: 'PRF_SHAPE_K2393_T1_DL0_LG0_IMG13_DISC0',
  });
  debugAssert.deepEqual(diag, {
    section: 'overview',
    httpStatus: 200,
    contentType: 'text/html',
    responseSize: 2_450_112,
    validationFailureReason: 'DOCUMENT_TOO_LARGE',
    code: 'PRF_DOCUMENT_TOO_LARGE',
    structure: 'PRF_SHAPE_K2393_T1_DL0_LG0_IMG13_DISC0',
  });

  // Ensure diagnostic logging helper contains zero cookies/tokens/studentId/PII keys
  const authSrc = readSyncSource(new URL('../lib/server/erp_profile_auth.ts', import.meta.url), 'utf8');
  debugAssert.match(authSrc, /console\.warn\(`\[profile\/\$\{sectionTag\}\]`, JSON\.stringify\(diag\)\)/);
  debugAssert.match(authSrc, /isAllowedProfileContentType/);
});

import { test as photoDisciplineVerifiedTest } from 'node:test';
import pdAssert from 'node:assert/strict';

photoDisciplineVerifiedTest('extracts Base64 JPEG from .profile_bg > img with extra whitespace after data: and rejects invalid payloads', () => {
  const validJpegB64 = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
  ]).toString('base64');
  const spacedB64 = validJpegB64.slice(0, 8) + '\n  ' + validJpegB64.slice(8);

  const htmlWithVerifiedSelector = `
    <html><body>
      <img src="/assets/logo.png" alt="University Logo" />
      <div class="profile_bg">
        <img src="data: image/jpeg;base64,${spacedB64}" />
      </div>
      <table>
        <tr><th>University Id</th><td>2400030001</td></tr>
        <tr><th>Full Name</th><td>Verified Photo Student</td></tr>
      </table>
    </body></html>
  `;
  const parsed = parseLiveProfileOverviewHtml(htmlWithVerifiedSelector, '2400030001');
  pdAssert.equal(parsed.profile.photoUrl, `data:image/jpeg;base64,${validJpegB64}`);
  pdAssert.equal(parsed.photoPath, null);

  // Corrupt JPEG magic bytes with data: image/jpeg header is rejected cleanly (falls back to null)
  const fakeJpeg = Buffer.from('not-a-real-jpeg-file-contents').toString('base64');
  const invalidPhotoHtml = `
    <html><body>
      <div class="profile_bg"><img src="data: image/jpeg;base64,${fakeJpeg}" /></div>
      <table>
        <tr><th>University Id</th><td>2400030001</td></tr>
        <tr><th>Full Name</th><td>Fallback Avatar Student</td></tr>
      </table>
    </body></html>
  `;
  const invalidParsed = parseLiveProfileOverviewHtml(invalidPhotoHtml, '2400030001');
  pdAssert.equal(invalidParsed.profile.photoUrl, null);
  pdAssert.equal(invalidParsed.photoPath, null);
});

photoDisciplineVerifiedTest('parses verified discipline table route headers, empty No results found., and records ignoring # and action columns', () => {
  pdAssert.equal(DISCIPLINE_ROUTE, 'studentinfo/studentdisciplineinfo/tab_index_personal');
  pdAssert.equal(
    DISCIPLINE_PATH,
    '/index.php?r=studentinfo%2Fstudentdisciplineinfo%2Ftab_index_personal',
  );

  // Verified empty table with #, all 5 columns, and empty action column
  const verifiedEmptyGrid = `
    <html><body>
      <div id="w0" class="grid-view">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Incident Description</th>
              <th>Suspension Start Date</th>
              <th>Suspension End Date</th>
              <th>Academic Year</th>
              <th>Punishment Description</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr><td colspan="7"><div class="empty">No results found.</div></td></tr>
          </tbody>
        </table>
      </div>
    </body></html>
  `;
  pdAssert.deepEqual(parseLiveDisciplineHtml(verifiedEmptyGrid, '2400030001'), {
    confirmedNoRecords: true,
    records: [],
  });

  // Verified non-empty records table ignoring # and action columns
  const verifiedRecordsGrid = `
    <html><body>
      <div id="w0" class="grid-view">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Incident Description</th>
              <th>Suspension Start Date</th>
              <th>Suspension End Date</th>
              <th>Academic Year</th>
              <th>Punishment Description</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>1</td>
              <td>Exam Hall Cell Phone Possession</td>
              <td>2025-03-10</td>
              <td>2025-03-17</td>
              <td>2024-2025</td>
              <td>One week suspension and fine</td>
              <td><a href="#">View</a></td>
            </tr>
          </tbody>
        </table>
      </div>
    </body></html>
  `;
  const rec = parseLiveDisciplineHtml(verifiedRecordsGrid, '2400030001');
  pdAssert.equal(rec.confirmedNoRecords, false);
  pdAssert.equal(rec.records.length, 1);
  pdAssert.deepEqual(rec.records[0], {
    id: 'disc-1',
    incidentDescription: 'Exam Hall Cell Phone Possession',
    suspensionStartDate: '2025-03-10',
    suspensionEndDate: '2025-03-17',
    academicYear: '2024-2025',
    punishmentDescription: 'One week suspension and fine',
  });

  // Missing table (even with #discipline div text) NEVER fakes empty records
  pdAssert.throws(
    () =>
      parseLiveDisciplineHtml(
        '<html><body><div id="discipline">No results found.</div></body></html>',
        '2400030001',
      ),
    (err) => err instanceof SyncProfileUpstreamError && err.code === 'UPSTREAM_TAB_UNVERIFIED',
  );
});

import { test as profilePolishTest } from 'node:test';
import polishAssert from 'node:assert/strict';
import { normalizeProfileFieldValue } from '../lib/profile_helpers_core.mjs';

profilePolishTest('extracts complete official fullName from .profile_bg > .fs-5 before <br> and strips leading colons', () => {
  const validJpegB64 = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
  ]).toString('base64');

  const realLikeProfileHtml = `
    <html><body>
      <div class="profile_bg">
        <img src="data: image/jpeg;base64,${validJpegB64}" />
        <div class="fs-5 fw-medium mb-1 border-bottom py-3">
            <span>A. B.</span>
            <strong>O'CONNOR-SMITH</strong>
            <br>
            University ID : 2400030001
        </div>
      </div>
      <table class="table">
        <tr><th>Email Address</th><td>:   student.one@kluniversity.in </td></tr>
        <tr><th>Date of Birth</th><td>: 20-10-2006</td></tr>
        <tr><th>Admission Date</th><td>:   14-07-2025</td></tr>
      </table>
    </body></html>
  `;
  const parsed = parseLiveProfileOverviewHtml(realLikeProfileHtml, '2400030001');
  polishAssert.equal(parsed.profile.fullName, "A. B. O'CONNOR-SMITH");
  polishAssert.equal(parsed.profile.universityId, '2400030001');
  polishAssert.equal(parsed.profile.email, 'student.one@kluniversity.in');
  polishAssert.equal(parsed.profile.dateOfBirth, '20-10-2006');
  polishAssert.equal(parsed.profile.admissionDate, '14-07-2025');
  polishAssert.equal(parsed.profile.photoUrl, `data:image/jpeg;base64,${validJpegB64}`);

  // Direct test of reusable field normalization function preserving internal punctuation
  polishAssert.equal(normalizeProfileFieldValue(': example@gmail.com'), 'example@gmail.com');
  polishAssert.equal(normalizeProfileFieldValue(':   20-10-2006  '), '20-10-2006');
  polishAssert.equal(normalizeProfileFieldValue(' : 14-07-2025'), '14-07-2025');
  polishAssert.equal(normalizeProfileFieldValue('  :  '), '');

  // Mismatched University ID inside .profile_bg > .fs-5 rejects request
  const mismatchedHeadingHtml = `
    <html><body>
      <div class="profile_bg">
        <div class="fs-5 fw-medium">ANOTHER STUDENT<br>University ID : 2400099999</div>
      </div>
    </body></html>
  `;
  polishAssert.throws(
    () => parseLiveProfileOverviewHtml(mismatchedHeadingHtml, '2400030001'),
    (err) => err instanceof SyncProfileUpstreamError && err.code === 'UPSTREAM_ACCOUNT_MISMATCH',
  );
});

profilePolishTest('avatar framing uses object-fit: contain without aggressive zoom and aligns name priority rules', () => {
  const css = readSyncSource(new URL('../app/globals.css', import.meta.url), 'utf8');
  const avatar = readSyncSource(new URL('../components/profile/ProfileAvatar.tsx', import.meta.url), 'utf8');
  const workspace = readSyncSource(new URL('../screens/AttendanceWorkspace.tsx', import.meta.url), 'utf8');
  const overviewTab = readSyncSource(new URL('../components/profile/ProfileOverviewTab.tsx', import.meta.url), 'utf8');

  polishAssert.match(css, /\.at-avatar-img[\s\S]*object-fit:\s*contain/);
  polishAssert.match(css, /\.at-avatar-img[\s\S]*object-position:\s*center/);
  polishAssert.match(css, /\.at-avatar-img[\s\S]*background:\s*#FFFFFF/);
  polishAssert.match(css, /\.at-avatar-img[\s\S]*border-radius:\s*50%/);
  polishAssert.match(css, /\.at-profile-avatar-img[\s\S]*object-fit:\s*contain/);
  polishAssert.match(css, /\.at-profile-avatar-img[\s\S]*background:\s*#FFFFFF/);
  polishAssert.match(css, /\.at-profile-avatar:has\(>\s*\.at-avatar-img\)[\s\S]*\.at-sidebar-avatar:has\(>\s*\.at-avatar-img\)[\s\S]*\.at-top-avatar:has\(>\s*\.at-avatar-img\)[\s\S]*\.at-settings-icon\.has-avatar:has\(>\s*\.at-avatar-img\)[\s\S]*background:\s*#FFFFFF/);
  polishAssert.match(css, /:root\[data-theme="dark"\]\s*\.at-profile-avatar:has\(>\s*\.at-avatar-img\)[\s\S]*background:\s*#FFFFFF/);
  polishAssert.doesNotMatch(css, /\.at-sidebar-avatar\s+\.at-avatar-img\s*\{\s*background:\s*#EDF6F9/);
  polishAssert.doesNotMatch(css, /\.at-avatar-(?:img|cover-img)\s*\{[^}]*object-fit:\s*cover/);
  polishAssert.doesNotMatch(css, /\.at-profile-avatar-img\s*\{[^}]*transform:\s*scale/);
  polishAssert.match(avatar, /imgClassName = 'at-avatar-img'/);

  // Sidebar and Dashboard greeting share Custom nickname > ERP fullName > Student
  polishAssert.match(workspace, /sidebarDisplayName = activePreferences\.nickname \|\| profileFullName \|\| 'Student'/);
  polishAssert.match(workspace, /greetingName = activePreferences\.nickname \|\| profileFullName \|\| 'Student'/);

  // Profile Overview tab applies shared normalizer & displays official fullName
  polishAssert.match(overviewTab, /normalizeProfileFieldValue/);
  polishAssert.match(overviewTab, /fieldText\(cleanFullName,\s*'Student Profile'\)/);
});
