import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  deriveSessionKey,
  extractAttendanceRegisterLinks,
  openRegisterToken,
  parseAttendanceRegisterHtml,
  parseDateHourHeader,
  sealRegisterToken,
  validateRegisterHref,
} from '../lib/server/erp_attendance_register.ts';

const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function sampleCourseListHtml() {
  return `
  <table class="table table-striped table-bordered">
    <thead>
      <tr>
        <th>#</th><th>Coursecode</th><th>Coursedesc</th><th>Ltps</th><th>Section</th>
        <th>Year</th><th>Semester</th><th>Fr Date</th><th>Total Conducted</th>
        <th>Total Attended</th><th>Total Absent</th><th>Tcbr</th><th>Percentage</th><th>Attendance Register</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>1</td><td>25CS2207E</td><td>GENERATIVE AI AND AI PLATFORM ENGINEERING</td><td>L</td><td>S-3-MA</td>
        <td>2026-2027</td><td>Even Sem</td><td>N</td><td>12</td><td>10</td><td>2</td><td>0</td><td>84%</td>
        <td><a class="crudjax" href="/index.php?r=studentattendance%2Fstudentdailyattendance%2Fgetindicregister&amp;id=encTok1&amp;profileid=encProf1">Register</a></td>
      </tr>
      <tr>
        <td>2</td><td>25CS2207E</td><td>GENERATIVE AI AND AI PLATFORM ENGINEERING</td><td>S</td><td>S-3-MA</td>
        <td>2026-2027</td><td>Even Sem</td><td>N</td><td>48</td><td>30</td><td>18</td><td>0</td><td>63%</td>
        <td><a class="crudjax" href="/index.php?r=studentattendance%2Fstudentdailyattendance%2Fgetindicregister&amp;id=encTok2&amp;profileid=encProf2">Register</a></td>
      </tr>
      <tr>
        <td>3</td><td>25CS9999</td><td>SSRF ATTEMPT</td><td>T</td><td>S-1</td>
        <td>2026-2027</td><td>Even Sem</td><td>N</td><td>4</td><td>4</td><td>0</td><td>0</td><td>100%</td>
        <td><a href="https://evil.example/steal?r=studentattendance/studentdailyattendance/getindicregister&id=1&profileid=2">Register</a></td>
      </tr>
      <tr>
        <td>4</td><td>25CS8888</td><td>XSS LINK</td><td>P</td><td>S-1</td>
        <td>2026-2027</td><td>Even Sem</td><td>N</td><td>4</td><td>3</td><td>1</td><td>0</td><td>75%</td>
        <td><a href="javascript:alert(1)">Register</a></td>
      </tr>
    </tbody>
  </table>`;
}

function sampleRegisterHtml() {
  return `
  <div id="printTable">
    <h4 class="redflag">Course Attendance register</h4>
    <div class="card">
      <div class="card-header">Course Code: <strong>GENERATIVE AI AND AI PLATFORM ENGINEERING</strong> - <strong>L</strong></div>
      <div class="card-body mh-55">
        <div id="w0">
          <table class="table table-striped table-bordered">
            <thead>
              <tr>
                <th>Coursecode</th><th>Coursedesc</th><th>Student Uni Id</th><th>Student Name</th>
                <th>Ltps</th><th>Section</th><th>Year</th><th>Semester</th><th>Fr Date</th>
                <th>Total Conducted</th><th>Total Attended</th><th>Total Absent</th><th>Tcbr</th>
                <th>Percentage</th><th>Weighted Percentage</th>
                <th>16/11/26 H 10</th><th>16/11/26 H 11</th><th>21/12/26 H 11</th><th>21/12/26 H 10</th>
                <th>21/12/26 H 10</th><th>22/12/26 H 3</th><th>31/02/26 H 1</th>
              </tr>
            </thead>
            <tbody>
              <tr data-key="0">
                <td>25CS2207E</td><td>GENERATIVE AI AND AI PLATFORM ENGINEERING</td>
                <td>2400039999</td><td>PRIVATE STUDENT NAME</td>
                <td>L</td><td>S-3-MA</td><td>2026-2027</td><td>Even Sem</td><td>N</td>
                <td>5</td><td>3</td><td>1</td><td>0</td><td>60%</td><td>60%</td>
                <td><span>P</span></td><td> A </td><td>P</td><td>A</td>
                <td>P</td><td>OD</td><td>P</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>`;
}

test('extracts verified getindicregister links and blocks external or unsafe hrefs', () => {
  const links = extractAttendanceRegisterLinks(sampleCourseListHtml());
  assert.equal(links.length, 4);
  assert.equal(links[0].component, 'L');
  assert.equal(links[0].section, 'S-3-MA');
  assert.equal(
    links[0].registerPath,
    '/index.php?r=studentattendance%2Fstudentdailyattendance%2Fgetindicregister&id=encTok1&profileid=encProf1',
  );
  assert.equal(links[1].component, 'S');
  assert.ok(links[1].registerPath?.includes('id=encTok2'));

  // External host & javascript: links must be stripped cleanly (null)
  assert.equal(links[2].registerPath, null);
  assert.equal(links[3].registerPath, null);

  assert.equal(validateRegisterHref('http://127.0.0.1/index.php?r=studentattendance/studentdailyattendance/getindicregister&id=1&profileid=2'), null);
  assert.equal(validateRegisterHref('/index.php?r=site/login&id=1&profileid=2'), null);
  assert.equal(validateRegisterHref('/index.php?r=studentattendance/studentdailyattendance/getindicregister&id=1'), null);
  assert.equal(validateRegisterHref('/index.php?r=studentattendance/studentdailyattendance/getindicregister&id=1&profileid=2&extra=bad'), null);
  // Preserves percent-encoded / special characters in Yii tokens untouched
  assert.equal(
    validateRegisterHref('/index.php?r=studentattendance%2Fstudentdailyattendance%2Fgetindicregister&id=abc%2B123%3D%3D&profileid=xyz%2F99'),
    '/index.php?r=studentattendance%2Fstudentdailyattendance%2Fgetindicregister&id=abc%2B123%3D%3D&profileid=xyz%2F99',
  );
});

test('seals register tokens strictly to student, session, course component and prevents IDOR', () => {
  const sessionA = deriveSessionKey('csrf-student-a');
  const sessionB = deriveSessionKey('csrf-student-b');
  const safePath = validateRegisterHref(
    '/index.php?r=studentattendance%2Fstudentdailyattendance%2Fgetindicregister&id=t1&profileid=p1',
  );
  assert.ok(safePath);

  const token = sealRegisterToken(
    {
      studentId: '2400030199',
      sessionKey: sessionA,
      academicYear: '2026-2027',
      semester: 'Even Sem',
      courseCode: '25CS2207E',
      component: 'L',
      section: 'S-3-MA',
      registerPath: safePath,
    },
    TEST_SECRET,
  );

  // Valid same student + session + component succeeds
  const opened = openRegisterToken(
    token,
    {
      studentId: '2400030199',
      sessionKey: sessionA,
      academicYear: '2026-2027',
      semester: 'Even Sem',
      courseCode: '25CS2207E',
      component: 'L',
      section: 'S-3-MA',
    },
    TEST_SECRET,
  );
  assert.ok(opened);
  assert.equal(opened.registerPath, safePath);

  // Cross-account IDOR attempt fails
  assert.equal(
    openRegisterToken(
      token,
      {
        studentId: '2400030200',
        sessionKey: sessionA,
        academicYear: '2026-2027',
        semester: 'Even Sem',
        courseCode: '25CS2207E',
        component: 'L',
      },
      TEST_SECRET,
    ),
    null,
  );

  // Stale session CSRF fails
  assert.equal(
    openRegisterToken(
      token,
      {
        studentId: '2400030199',
        sessionKey: sessionB,
        academicYear: '2026-2027',
        semester: 'Even Sem',
        courseCode: '25CS2207E',
        component: 'L',
      },
      TEST_SECRET,
    ),
    null,
  );

  // Tampered course/component fails
  assert.equal(
    openRegisterToken(
      token,
      {
        studentId: '2400030199',
        sessionKey: sessionA,
        academicYear: '2026-2027',
        semester: 'Even Sem',
        courseCode: '25CS2207E',
        component: 'P',
      },
      TEST_SECRET,
    ),
    null,
  );
});

test('parses date/hour headers, statuses, unknown codes, sorting, deduplication, and strips PII', () => {
  assert.deepEqual(parseDateHourHeader('16/11/26 H 10'), { date: '2026-11-16', hour: 10 });
  assert.deepEqual(parseDateHourHeader('21/12/2026  H  11'), { date: '2026-12-21', hour: 11 });
  assert.equal(parseDateHourHeader('31/02/26 H 1'), null);
  assert.equal(parseDateHourHeader('Weighted Percentage'), null);

  const parsed = parseAttendanceRegisterHtml(sampleRegisterHtml(), {
    courseCode: '25CS2207E',
    component: 'L',
    section: 'S-3-MA',
  });

  // No student ID or student name leaked in serialized output
  const jsonText = JSON.stringify(parsed);
  assert.equal(jsonText.includes('2400039999'), false);
  assert.equal(jsonText.includes('PRIVATE STUDENT NAME'), false);

  assert.equal(parsed.courseCode, '25CS2207E');
  assert.equal(parsed.component, 'L');
  assert.equal(parsed.section, 'S-3-MA');
  assert.equal(parsed.conducted, 5);
  assert.equal(parsed.present, 3);
  assert.equal(parsed.absent, 1);
  assert.equal(parsed.percentage, 60);
  assert.equal(parsed.weightedPercentage, 60);

  // Deduplicated 21/12/26 H 10 + ignored invalid 31/02/26 + sorted newest date & hour first
  assert.equal(parsed.records.length, 5);
  assert.deepEqual(parsed.records[0], {
    date: '2026-12-22',
    hour: 3,
    status: 'unknown',
    rawStatus: 'OD',
  });
  assert.deepEqual(parsed.records[1], {
    date: '2026-12-21',
    hour: 11,
    status: 'present',
    rawStatus: 'P',
  });
  assert.deepEqual(parsed.records[2], {
    date: '2026-12-21',
    hour: 10,
    status: 'absent',
    rawStatus: 'A',
  });
  assert.deepEqual(parsed.records[3], {
    date: '2026-11-16',
    hour: 11,
    status: 'absent',
    rawStatus: 'A',
  });
  assert.deepEqual(parsed.records[4], {
    date: '2026-11-16',
    hour: 10,
    status: 'present',
    rawStatus: 'P',
  });
});

test('rejects expired/login HTML and handles empty or changed column order cleanly', () => {
  assert.throws(
    () =>
      parseAttendanceRegisterHtml('<form action="/index.php?r=site/login"><input name="LoginForm[username]"></form>', {
        courseCode: '25CS2207E',
        component: 'L',
      }),
    /ERP_SESSION_EXPIRED/,
  );

  assert.throws(
    () => parseAttendanceRegisterHtml('<div>No table here</div>', { courseCode: 'EX101', component: 'L' }),
    /table was not found/,
  );

  const emptyTableHtml = `
    <table class="table">
      <thead><tr><th>Coursecode</th><th>Coursedesc</th><th>Ltps</th><th>Section</th></tr></thead>
      <tbody></tbody>
    </table>`;
  const emptyRes = parseAttendanceRegisterHtml(emptyTableHtml, {
    courseCode: 'EX101',
    courseName: 'Demo',
    component: 'P',
    section: 'S-1',
  });
  assert.equal(emptyRes.records.length, 0);
  assert.equal(emptyRes.conducted, 0);

  // Reordered columns still parse accurately
  const reorderedHtml = `
    <table>
      <thead><tr><th>18/12/26 H 5</th><th>Section</th><th>Ltps</th><th>Coursecode</th><th>Coursedesc</th></tr></thead>
      <tbody><tr><td>A</td><td>S-2</td><td>T</td><td>EX202</td><td>Theory</td></tr></tbody>
    </table>`;
  const reordered = parseAttendanceRegisterHtml(reorderedHtml, { courseCode: 'EX202', component: 'T' });
  assert.equal(reordered.section, 'S-2');
  assert.deepEqual(reordered.records, [{ date: '2026-12-18', hour: 5, status: 'absent', rawStatus: 'A' }]);
});

test('API route, client cache, modal UI, and clickable component chips enforce security & accessibility', () => {
  const routeSrc = readFileSync(new URL('../app/api/attendance/register/route.ts', import.meta.url), 'utf8');
  assert.match(routeSrc, /validateCSRF/);
  assert.match(routeSrc, /validOrigin/);
  assert.match(routeSrc, /FORBIDDEN_URL_PARAM/);
  assert.match(routeSrc, /inFlightRegisters/);
  assert.match(routeSrc, /registerCache/);

  const clientSrc = readFileSync(new URL('../lib/client/attendance_register_api.ts', import.meta.url), 'utf8');
  assert.match(clientSrc, /dashboardFetch/);
  assert.match(clientSrc, /confirmSessionOn401:\s*true/);
  assert.match(clientSrc, /inFlight/);

  const modalSrc = readFileSync(new URL('../components/AttendanceRegisterModal.tsx', import.meta.url), 'utf8');
  assert.match(modalSrc, /role="dialog"/);
  assert.match(modalSrc, /aria-modal="true"/);
  assert.match(modalSrc, /Escape/);
  assert.match(modalSrc, /All \(/);
  assert.match(modalSrc, /Present \(/);
  assert.match(modalSrc, /Absent \(/);

  const cardSrc = readFileSync(new URL('../components/SubjectProgressCard.tsx', import.meta.url), 'utf8');
  assert.match(cardSrc, /ChevronRight/);
  assert.match(cardSrc, /onInspectComponent/);
});

test('V9 supports merged multi-row thead headers, vertical session tables, date range filter, and /api/erp/attendance/register alias', () => {
  const mergedHeaderHtml = `
    <table>
      <thead>
        <tr>
          <th rowspan="2">Coursecode</th>
          <th rowspan="2">Coursedesc</th>
          <th rowspan="2">Ltps</th>
          <th rowspan="2">Section</th>
          <th colspan="2">19/12/26</th>
          <th rowspan="2">Total Conducted</th>
          <th rowspan="2">Total Attended</th>
        </tr>
        <tr>
          <th>H 3</th>
          <th>H 4</th>
        </tr>
      </thead>
      <tbody>
        <tr><td>25CS2207E</td><td>GEN AI</td><td>L</td><td>S-3-MA</td><td>P</td><td>A</td><td>2</td><td>1</td></tr>
      </tbody>
    </table>
  `;
  const merged = parseAttendanceRegisterHtml(mergedHeaderHtml, {
    courseCode: '25CS2207E',
    component: 'L',
    section: 'S-3-MA',
  });
  assert.equal(merged.records.length, 2);
  assert.deepEqual(
    merged.records.map((r) => [r.date, r.hour, r.status]),
    [
      ['2026-12-19', 4, 'absent'],
      ['2026-12-19', 3, 'present'],
    ],
  );

  const verticalHtml = `
    <table>
      <thead><tr><th>Date</th><th>Hour</th><th>Status</th></tr></thead>
      <tbody>
        <tr><td>19/12/2026</td><td>Hour 5</td><td>P</td></tr>
        <tr><td>18/12/2026</td><td>2</td><td>A</td></tr>
      </tbody>
    </table>
  `;
  const vertical = parseAttendanceRegisterHtml(verticalHtml, {
    courseCode: '25CS2207E',
    component: 'P',
  });
  assert.equal(vertical.conducted, 2);
  assert.equal(vertical.present, 1);
  assert.equal(vertical.absent, 1);

  const aliasSrc = readFileSync(new URL('../app/api/erp/attendance/register/route.ts', import.meta.url), 'utf8');
  assert.match(aliasSrc, /attendance\/register\/route/);

  const modalSrc = readFileSync(new URL('../components/AttendanceRegisterModal.tsx', import.meta.url), 'utf8');
  assert.match(modalSrc, /type="date"/);
  assert.match(modalSrc, /Clear dates/);

  const routeSrc = readFileSync(new URL('../app/api/attendance/register/route.ts', import.meta.url), 'utf8');
  assert.match(routeSrc, /attendance_register/);
});
