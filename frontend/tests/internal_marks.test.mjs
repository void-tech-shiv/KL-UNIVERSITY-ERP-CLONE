import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  computeCourseMarksMetrics,
  computeInternalMarksSummary,
  createDetailQueueCoordinator,
  deriveReportState,
  filterInternalMarksCourses,
  formatWeightageLabel,
  mergeComponentWithDetail,
  normalizeMarksSemester,
  parseComponentEntryText,
  parseOptionalMarkNumber,
} from '../lib/internal_marks_helpers_core.mjs';
import {
  INTERNAL_MARKS_PATH,
  openInternalMarksDetailToken,
  parseAssessmentDetailHtml,
  parseInternalMarksHtml,
  parseInternalMarksTermsHtml,
  safeInternalMarksDetailPathFromUrl,
  sealInternalMarksDetailToken,
} from '../lib/server/erp_internal_marks.ts';

const STUDENT_ID = '2400030001';

test('mark parsing strictly preserves 0 while distinguishing unpublished/missing tokens', () => {
  assert.equal(parseOptionalMarkNumber('0'), 0);
  assert.equal(parseOptionalMarkNumber('0.0'), 0);
  assert.equal(parseOptionalMarkNumber('18.5'), 18.5);
  assert.equal(parseOptionalMarkNumber('-'), null);
  assert.equal(parseOptionalMarkNumber('—'), null);
  assert.equal(parseOptionalMarkNumber('Not Published'), null);
  assert.equal(parseOptionalMarkNumber(''), null);

  assert.equal(normalizeMarksSemester('odd sem'), 'Odd Sem');
  assert.equal(normalizeMarksSemester('Even Semester'), 'Even Sem');
  assert.equal(normalizeMarksSemester('term 3'), 'Term3');

  const zeroComp = parseComponentEntryText('Home Assignment and Textbook (CO1): 0 / 10', 0, 'c1');
  assert.equal(zeroComp?.obtainedMarks, 0);
  assert.equal(zeroComp?.maximumMarks, 10);
  assert.equal(zeroComp?.publicationStatus, 'published');
  assert.equal(zeroComp?.courseOutcome, 'CO1');

  const parentOnlyComp = parseComponentEntryText('MOOCs Evaluation (Certificate + Test)', 1, 'c1');
  assert.equal(parentOnlyComp?.obtainedMarks, null);
  assert.equal(parentOnlyComp?.maximumMarks, null);
  assert.equal(parentOnlyComp?.publicationStatus, 'unavailable');

  const explicitUnpubComp = parseComponentEntryText('MOOCs Evaluation (Certificate + Test) (Not Published)', 2, 'c1');
  assert.equal(explicitUnpubComp?.obtainedMarks, null);
  assert.equal(explicitUnpubComp?.publicationStatus, 'unpublished');
});

test('dynamic ERP Course Internals HTML parses 5-course unpublished reference layout and Term3/Odd/Even options', () => {
  const html = `
    <html><body>
      <form method="get" action="/index.php">
        <input type="hidden" name="r" value="studentinfo/studentendexamresult/getstudentinternalmarks" />
        <select name="InternalMarksSearch[academic_year]">
          <option value="2026">2026-2027</option>
          <option value="2025">2025-2026</option>
        </select>
        <select name="InternalMarksSearch[semester]">
          <option value="1">Odd Sem</option>
          <option value="2">Even Sem</option>
          <option value="3">Term3</option>
        </select>
      </form>
      <div class="grid-view">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Academic Year</th>
              <th>Semester</th>
              <th>Course Code</th>
              <th>Course Name</th>
              <th>Evaluation Components</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>1</td><td>2026-2027</td><td>Odd Sem</td><td>24CS3101</td><td>Operating Systems</td>
              <td><ul><li>Mid-Term Examination (Descriptive)</li><li>Practical Continuous Evaluation</li></ul></td>
            </tr>
            <tr>
              <td>2</td><td>2026-2027</td><td>Odd Sem</td><td>24CS3102</td><td>Database Systems</td>
              <td><ul><li>In-Term Practical Examination</li><li>Project Continuous Evaluation</li></ul></td>
            </tr>
            <tr>
              <td>3</td><td>2026-2027</td><td>Odd Sem</td><td>24CS3103</td><td>Software Engineering</td>
              <td><ul><li>MOOCs Evaluation (Certificate + Test)</li><li>Home Assignment and Textbook</li></ul></td>
            </tr>
            <tr>
              <td>4</td><td>2026-2027</td><td>Odd Sem</td><td>24CS3104</td><td>Competitive Coding</td>
              <td><ul><li>In-Term Skill-based Examination</li></ul></td>
            </tr>
            <tr>
              <td>5</td><td>2026-2027</td><td>Odd Sem</td><td>24CS3105</td><td>Computer Networks</td>
              <td><ul><li>Mid-Term Examination (Descriptive)</li></ul></td>
            </tr>
          </tbody>
        </table>
      </div>
    </body></html>
  `;

  const terms = parseInternalMarksTermsHtml(html);
  assert.deepEqual(
    terms.years.map((y) => y.label),
    ['2026-2027', '2025-2026'],
  );
  assert.deepEqual(
    terms.semesters.map((s) => s.label),
    ['Odd Sem', 'Even Sem', 'Term3'],
  );

  const report = parseInternalMarksHtml(html, STUDENT_ID, {
    academicYear: '2026-2027',
    semester: 'Odd Sem',
  });
  assert.equal(report.courses.length, 5);
  assert.equal(report.reportState, 'available');
  assert.equal(report.summary.totalSubjects, 5);
  assert.equal(report.summary.totalComponents, 8);
  assert.equal(report.summary.publishedAssessments, 0);
  assert.equal(report.summary.unpublishedAssessments, 0);
  assert.equal(report.summary.unavailableAssessments, 8);
  assert.equal(report.summary.overallPercentage, null);
});

test('multi-row scored Course Internals computes totals without inventing missing max marks and blocks cross-account leakage', () => {
  const scoredHtml = `
    <html><body>
      <table>
        <thead>
          <tr>
            <th>University ID</th>
            <th>Academic Year</th>
            <th>Semester</th>
            <th>Course Code</th>
            <th>Course Name</th>
            <th>Component Name</th>
            <th>CO</th>
            <th>Obtained Marks</th>
            <th>Maximum Marks</th>
            <th>Weightage</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>${STUDENT_ID}</td><td>2025-2026</td><td>Even Sem</td><td>24CS2101</td><td>Algorithms</td>
            <td>Mid-Term Examination (Descriptive)</td><td>CO1</td><td>0</td><td>25</td><td>25</td><td>Published</td>
          </tr>
          <tr>
            <td>${STUDENT_ID}</td><td>2025-2026</td><td>Even Sem</td><td>24CS2101</td><td>Algorithms</td>
            <td>Home Assignment and Textbook</td><td>CO2</td><td>10</td><td>10</td><td>10</td><td>Published</td>
          </tr>
          <tr>
            <td>${STUDENT_ID}</td><td>2025-2026</td><td>Even Sem</td><td>24CS2102</td><td>Discrete Math</td>
            <td>Quiz 1</td><td>CO1</td><td>14</td><td>-</td><td>15</td><td>Published</td>
          </tr>
          <tr>
            <td>${STUDENT_ID}</td><td>2025-2026</td><td>Even Sem</td><td>24CS2102</td><td>Discrete Math</td>
            <td>In-Term Practical Examination</td><td>CO2</td><td>Not Published</td><td>20</td><td>20</td><td>Not Published</td>
          </tr>
        </tbody>
      </table>
    </body></html>
  `;

  const parsed = parseInternalMarksHtml(scoredHtml, STUDENT_ID);
  assert.equal(parsed.courses.length, 2);
  assert.equal(parsed.reportState, 'available');

  // 24CS2101 has 0/25 + 10/10 => 10/35 => 28.57%
  const algo = parsed.courses[0];
  const algoMetrics = computeCourseMarksMetrics(algo);
  assert.equal(algoMetrics.obtainedTotal, 10);
  assert.equal(algoMetrics.maximumTotal, 35);
  assert.equal(algoMetrics.percentage, 28.57);
  assert.equal(algo.evaluationComponents[0].obtainedMarks, 0);

  // 24CS2102 has a scored component (14) missing maximum marks -> overall & course % do not invent denominator!
  const dmMetrics = computeCourseMarksMetrics(parsed.courses[1]);
  assert.equal(dmMetrics.percentage, null);
  assert.equal(dmMetrics.hasMissingMaxMarks, true);
  assert.equal(parsed.summary.hasMissingMaxMarks, true);
  assert.equal(parsed.summary.overallPercentage, null);

  // Cross-account rejection
  assert.throws(
    () => parseInternalMarksHtml(scoredHtml, '2400099999'),
    /another student account/i,
  );
});

test('explicit empty ERP GridView state, filtering, summary stats, and zero persistent storage uphold privacy', () => {
  const emptyHtml = `
    <html><body>
      <div class="grid-view">
        <table>
          <thead><tr><th>#</th><th>Academic Year</th><th>Semester</th><th>Course Code</th><th>Course Name</th><th>Evaluation Components</th></tr></thead>
          <tbody><tr><td colspan="6">No results found.</td></tr></tbody>
        </table>
      </div>
    </body></html>
  `;
  const empty = parseInternalMarksHtml(emptyHtml, STUDENT_ID, { academicYear: '2025-2026', semester: 'Term3' });
  assert.equal(empty.reportState, 'empty');
  assert.equal(empty.courses.length, 0);

  // Missing table without explicit empty message throws fail-closed instead of pretending empty
  assert.throws(
    () => parseInternalMarksHtml('<html><body><div>Course Internals</div></body></html>', STUDENT_ID),
    /could not be located/i,
  );

  const sampleCourses = [
    {
      id: 'c1',
      courseCode: '24CS101',
      courseName: 'Algorithms',
      academicYear: '2026-2027',
      semester: 'Odd Sem',
      evaluationComponents: [
        { id: 'e1', componentName: 'Mid-Term Examination (Descriptive)', obtainedMarks: 20, maximumMarks: 25, publicationStatus: 'published' },
        { id: 'e2', componentName: 'In-Term Practical Examination', obtainedMarks: null, maximumMarks: 25, publicationStatus: 'unpublished' },
      ],
    },
    {
      id: 'c2',
      courseCode: '24CS102',
      courseName: 'Networks',
      academicYear: '2025-2026',
      semester: 'Even Sem',
      evaluationComponents: [
        { id: 'e3', componentName: 'Mid-Term Examination (Descriptive)', obtainedMarks: 15, maximumMarks: 25, publicationStatus: 'published' },
      ],
    },
  ];
  const fullSummary = computeInternalMarksSummary(sampleCourses);
  assert.equal(fullSummary.obtainedTotal, 35);
  assert.equal(fullSummary.maximumTotal, 50);
  assert.equal(fullSummary.overallPercentage, 70);

  const filteredBySearch = filterInternalMarksCourses(sampleCourses, {
    search: 'Networks',
    academicYear: 'all',
    semester: 'all',
    componentName: 'all',
    publicationFilter: 'all',
  });
  assert.equal(filteredBySearch.length, 1);
  assert.equal(filteredBySearch[0].courseCode, '24CS102');

  const filteredByPub = filterInternalMarksCourses(sampleCourses, {
    search: '',
    academicYear: 'all',
    semester: 'all',
    componentName: 'all',
    publicationFilter: 'unpublished',
  });
  assert.equal(filteredByPub.length, 1);
  assert.equal(filteredByPub[0].evaluationComponents.length, 1);

  assert.equal(deriveReportState([{ id: 'x', courseCode: 'C', courseName: 'N', academicYear: '', semester: '', evaluationComponents: [] }]), 'no_components');

  // Verify privacy, server slim parser, verified route, and zero client storage
  const serverSrc = readFileSync(new URL('../lib/server/erp_internal_marks.ts', import.meta.url), 'utf8');
  const routeSrc = readFileSync(new URL('../app/api/erp/internal-marks/route.ts', import.meta.url), 'utf8');
  const clientApiSrc = readFileSync(new URL('../lib/client/internal_marks_api.ts', import.meta.url), 'utf8');
  const screenSrc = readFileSync(new URL('../screens/InternalMarksScreen.tsx', import.meta.url), 'utf8');
  const workspaceSrc = readFileSync(new URL('../screens/AttendanceWorkspace.tsx', import.meta.url), 'utf8');

  assert.match(serverSrc, /from 'cheerio\/slim'/);
  assert.match(serverSrc, new RegExp(INTERNAL_MARKS_PATH.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(routeSrc, /'Cache-Control': 'private, no-store'/);
  assert.match(routeSrc, /FORBIDDEN_ID_PARAMS/);
  assert.doesNotMatch(clientApiSrc, /localStorage|sessionStorage|indexedDB/);
  assert.doesNotMatch(screenSrc, /localStorage|sessionStorage|indexedDB/);
  assert.match(workspaceSrc, /dynamic\(\(\) => retryDynamicImport\(\(\) => import\('\.\/InternalMarksScreen'\)/);
});

test('V1.2 parses verified vertical & matrix question-wise popup details, weightage, remarks, and zero marks', () => {
  const verticalPopupHtml = `
    <html><body>
      <div class="modal-body">
        <table class="detail-view">
          <tr><th>Coursecode</th><td>24CS3101</td></tr>
          <tr><th>Coursedesc</th><td>Operating Systems</td></tr>
          <tr><th>Component</th><td>Mid-Term Examination (Descriptive)</td></tr>
          <tr><th>Weight</th><td>25%</td></tr>
          <tr><th>Remarks</th><td>Good conceptual clarity; Q3 not attempted</td></tr>
        </table>
        <table>
          <thead>
            <tr>
              <th>Question</th>
              <th>CO</th>
              <th>Max Marks</th>
              <th>Marks</th>
              <th>Evaluator Note</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>Q1(a)</td><td>CO1</td><td>10</td><td>9.5</td><td>Full steps</td></tr>
            <tr><td>Q2</td><td>CO2</td><td>10</td><td>8</td><td>Clear diagram</td></tr>
            <tr><td>Q3</td><td>CO2</td><td>10</td><td>0</td><td>Blank</td></tr>
          </tbody>
          <tfoot>
            <tr><td>Total Marks</td><td></td><td>30</td><td>17.5</td><td></td></tr>
          </tfoot>
        </table>
      </div>
    </body></html>
  `;

  const detail = parseAssessmentDetailHtml(verticalPopupHtml, STUDENT_ID);
  assert.equal(detail.detailState, 'available');
  assert.equal(detail.courseCode, '24CS3101');
  assert.equal(detail.courseName, 'Operating Systems');
  assert.equal(detail.componentName, 'Mid-Term Examination (Descriptive)');
  assert.equal(detail.obtainedMarks, 17.5);
  assert.equal(detail.maximumMarks, 30);
  assert.equal(detail.weightage, 25);
  assert.equal(detail.weightageRaw, '25%');
  assert.equal(detail.remarks, 'Good conceptual clarity; Q3 not attempted');
  assert.equal(detail.questions.length, 3);
  assert.equal(detail.questions[2].obtainedMarks, 0);
  assert.equal(detail.questions[2].publicationStatus, 'published');
  assert.deepEqual(detail.questions[0].extraFields, [{ label: 'Evaluator Note', value: 'Full steps' }]);

  const matrixPopupHtml = `
    <html><body>
      <table>
        <thead>
          <tr>
            <th>University ID</th>
            <th>Coursecode</th>
            <th>Coursedesc</th>
            <th>Q1 (10)</th>
            <th>Q2 (10)</th>
            <th>Q3 [Max: 5]</th>
            <th>Total Marks</th>
            <th>Max Marks</th>
            <th>Weight</th>
            <th>Remarks</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>${STUDENT_ID}</td>
            <td>24CS3102</td>
            <td>Database Systems</td>
            <td>8.5</td>
            <td>9</td>
            <td>4.5</td>
            <td>22</td>
            <td>25</td>
            <td>20</td>
            <td>Present</td>
          </tr>
        </tbody>
      </table>
    </body></html>
  `;

  const matrixDetail = parseAssessmentDetailHtml(matrixPopupHtml, STUDENT_ID, {
    componentName: 'Mid-Term Examination (Descriptive)',
  });
  assert.equal(matrixDetail.detailState, 'available');
  assert.equal(matrixDetail.courseCode, '24CS3102');
  assert.equal(matrixDetail.courseName, 'Database Systems');
  assert.equal(matrixDetail.obtainedMarks, 22);
  assert.equal(matrixDetail.maximumMarks, 25);
  assert.equal(matrixDetail.weightage, 20);
  assert.equal(formatWeightageLabel(matrixDetail.weightage, matrixDetail.weightageRaw), '20');
  assert.equal(matrixDetail.remarks, 'Present');
  assert.equal(matrixDetail.questions.length, 3);
  assert.equal(matrixDetail.questions[2].questionLabel, 'Q3');
  assert.equal(matrixDetail.questions[2].maximumMarks, 5);
  assert.equal(matrixDetail.questions[2].obtainedMarks, 4.5);

  assert.throws(
    () => parseAssessmentDetailHtml(matrixPopupHtml, '2400088888'),
    /another student account/i,
  );
});

test('V1.2 distinguishes unpublished marks vs unavailable detail structures and merges on-demand tokens securely', () => {
  const unpubPopupHtml = `
    <html><body>
      <table>
        <tr><th>Coursecode</th><td>24CS3103</td></tr>
        <tr><th>Coursedesc</th><td>Software Engineering</td></tr>
        <tr><th>Max Marks</th><td>25</td></tr>
        <tr><th>Weight</th><td>25</td></tr>
      </table>
      <table>
        <thead><tr><th>Question</th><th>Max Marks</th><th>Marks</th></tr></thead>
        <tbody>
          <tr><td>Q1</td><td>12.5</td><td>Not Published</td></tr>
          <tr><td>Q2</td><td>12.5</td><td>-</td></tr>
        </tbody>
      </table>
    </body></html>
  `;
  const unpubDetail = parseAssessmentDetailHtml(unpubPopupHtml, STUDENT_ID, {
    componentName: 'Mid-Term Examination (Descriptive)',
  });
  assert.equal(unpubDetail.detailState, 'not_published');
  assert.equal(unpubDetail.obtainedMarks, null);
  assert.equal(unpubDetail.maximumMarks, 25);
  assert.equal(unpubDetail.questions.length, 2);

  // Unrecognized popup HTML without structure fails closed (unavailable), never mistaken for unpublished or 0
  assert.throws(
    () => parseAssessmentDetailHtml('<html><body><p>Unexpected fragment</p></body></html>', STUDENT_ID),
    /popup structure was not found/i,
  );

  // Sealed detail token discovery from verified parent links and strict boundary checks
  const testSecret = 'a'.repeat(64);
  process.env.ERP_SESSION_SECRET = testSecret;
  try {
    assert.equal(safeInternalMarksDetailPathFromUrl('https://evil.example/index.php?r=studentinfo/x'), null);
    assert.equal(safeInternalMarksDetailPathFromUrl('/index.php?r=studentinfo/studentendexamresult/getstudentinternalmarks'), null);
    const validPath = '/index.php?r=studentinfo%2Fstudentendexamresult%2Fviewcomponent&id=42';
    assert.equal(safeInternalMarksDetailPathFromUrl(validPath), validPath);

    const token = sealInternalMarksDetailToken({
      studentId: STUDENT_ID,
      courseCode: '24CS3101',
      courseName: 'Operating Systems',
      componentName: 'Mid-Term Examination (Descriptive)',
      path: validPath,
    }, testSecret);
    assert.ok(token);
    const opened = openInternalMarksDetailToken(token, STUDENT_ID, testSecret);
    assert.equal(opened?.path, validPath);
    assert.equal(openInternalMarksDetailToken(token, '2400099999', testSecret), null);

    const parentWithLinkHtml = `
      <html><body>
        <table>
          <thead><tr><th>#</th><th>Course Code</th><th>Course Name</th><th>Evaluation Components</th></tr></thead>
          <tbody>
            <tr>
              <td>1</td>
              <td>24CS3101</td>
              <td>Operating Systems</td>
              <td>
                <ul>
                  <li>
                    <a href="/index.php?r=studentinfo%2Fstudentendexamresult%2Fviewcomponent&id=42">Mid-Term Examination (Descriptive)</a>
                  </li>
                  <li>Practical Continuous Evaluation</li>
                </ul>
              </td>
            </tr>
          </tbody>
        </table>
      </body></html>
    `;
    const parentReport = parseInternalMarksHtml(parentWithLinkHtml, STUDENT_ID, {
      academicYear: '2026-2027',
      semester: 'Odd Sem',
    });
    const midTermComp = parentReport.courses[0].evaluationComponents[0];
    const pracComp = parentReport.courses[0].evaluationComponents[1];
    assert.equal(midTermComp.hasDetailLink, true);
    assert.ok(midTermComp.detailToken);
    assert.equal(midTermComp.detailStatus, 'not_loaded');
    assert.equal(pracComp.hasDetailLink, false);

    // Merging on-demand detail updates numerical totals, clears stale unpublished status, & updates course metrics dynamically
    const mergedComp = mergeComponentWithDetail(
      { ...midTermComp, rawStatus: 'Not Published' },
      {
        source: 'erp',
        upstreamVerified: true,
        detailState: 'available',
        courseCode: '24CS3101',
        courseName: 'Operating Systems',
        componentName: 'Mid-Term Examination (Descriptive)',
        obtainedMarks: 21,
        maximumMarks: 25,
        weightage: 25,
        weightageRaw: '25%',
        remarks: 'Verified',
        questions: [],
      },
    );
    assert.equal(mergedComp.obtainedMarks, 21);
    assert.equal(mergedComp.maximumMarks, 25);
    assert.equal(mergedComp.weightageRaw, '25%');
    assert.equal(mergedComp.remarks, 'Verified');
    assert.equal(mergedComp.publicationStatus, 'published');
    assert.equal(mergedComp.rawStatus, 'Published');
    assert.equal(mergedComp.detailStatus, 'loaded');
  } finally {
    delete process.env.ERP_SESSION_SECRET;
  }

  const detailRouteSrc = readFileSync(new URL('../app/api/erp/internal-marks/detail/route.ts', import.meta.url), 'utf8');
  assert.match(detailRouteSrc, /'Cache-Control': 'private, no-store'/);
  assert.match(detailRouteSrc, /FORBIDDEN_PARAMS/);
  assert.match(detailRouteSrc, /openInternalMarksDetailToken/);

  // V1.3 + UI status check: CourseMarksCard shows Component Name, obtained/max marks, and clean status indicators
  const cardSrc = readFileSync(new URL('../components/marks/CourseMarksCard.tsx', import.meta.url), 'utf8');
  const screenSrc = readFileSync(new URL('../screens/InternalMarksScreen.tsx', import.meta.url), 'utf8');
  assert.match(cardSrc, /Check for Marks/);
  assert.match(cardSrc, /Awaiting Update/);
  assert.match(cardSrc, /Not Published Yet/);
  assert.match(cardSrc, /scores shown/);
  assert.doesNotMatch(cardSrc, /Unable to retrieve marks|HelpCircle/);
  assert.doesNotMatch(cardSrc, /QuestionBreakdownTable|courseOutcome|at-marks-co-badge|at-marks-weight-badge|at-marks-remarks-box|at-marks-detail-drawer/);
  assert.doesNotMatch(screenSrc, /numerical internal marks have not yet been published/);
  assert.doesNotMatch(screenSrc, /Evaluation components are available\. Live numerical marks integration is currently under development\./);
  assert.doesNotMatch(screenSrc, /at-beta-badge/);
  const navSrc = readFileSync(new URL('../lib/client/mobile_navigation.ts', import.meta.url), 'utf8');
  const workspaceSrc2 = readFileSync(new URL('../screens/AttendanceWorkspace.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(navSrc, /label:\s*'Internal Marks'[\s\S]{0,120}badge:\s*'BETA'/);
  assert.match(workspaceSrc2, /data-attendly-download="beta"[\s\S]*at-beta-badge/);
});

test('sanitized assessment-detail reports map Total Marks -> obtainedMarks and Max Marks -> maximumMarks accurately', () => {
  // 1. Summary-only assessment detail popup without Coursecode column inside the marks table + td/td KV block
  const summaryOnlyPopupHtml = `
    <html><body>
      <table>
        <tr><td>Coursecode</td><td>24CS3101</td></tr>
        <tr><td>Coursedesc</td><td>Operating Systems</td></tr>
      </table>
      <table>
        <thead>
          <tr><th>Assessment</th><th>Max Marks</th><th>Total Marks</th></tr>
        </thead>
        <tbody>
          <tr><td>Mid-Term Examination (Descriptive)</td><td>45</td><td>32</td></tr>
        </tbody>
      </table>
    </body></html>
  `;
  const parsedDetail = parseAssessmentDetailHtml(summaryOnlyPopupHtml, STUDENT_ID);
  assert.equal(parsedDetail.detailState, 'available');
  assert.equal(parsedDetail.courseCode, '24CS3101');
  assert.equal(parsedDetail.componentName, 'Mid-Term Examination (Descriptive)');
  assert.equal(parsedDetail.obtainedMarks, 32);
  assert.equal(parsedDetail.maximumMarks, 45);

  // 2. Parent/exported tabular HTML using "Total Marks" and "Max Marks" headers
  const parentTotalMaxHtml = `
    <html><body>
      <table>
        <thead>
          <tr><th>Course Code</th><th>Course Name</th><th>Component Name</th><th>Total Marks</th><th>Max Marks</th></tr>
        </thead>
        <tbody>
          <tr><td>24CS3101</td><td>Operating Systems</td><td>Mid-Term Examination (Descriptive)</td><td>32</td><td>45</td></tr>
        </tbody>
      </table>
    </body></html>
  `;
  const parsedParent = parseInternalMarksHtml(parentTotalMaxHtml, STUDENT_ID);
  assert.equal(parsedParent.courses[0].evaluationComponents[0].obtainedMarks, 32);
  assert.equal(parsedParent.courses[0].evaluationComponents[0].maximumMarks, 45);
  assert.equal(parsedParent.courses[0].evaluationComponents[0].publicationStatus, 'published');

  // 3. Parent HTML listing only component names without static detail href yields unavailable without inventing marks
  const parentNamesOnlyHtml = `
    <html><body>
      <table>
        <thead><tr><th>Course Code</th><th>Course Name</th><th>Evaluation Components</th></tr></thead>
        <tbody>
          <tr>
            <td>24CS3101</td><td>Operating Systems</td>
            <td><ul><li>Mid-Term Examination (Descriptive)</li></ul></td>
          </tr>
        </tbody>
      </table>
    </body></html>
  `;
  const parsedNamesOnly = parseInternalMarksHtml(parentNamesOnlyHtml, STUDENT_ID);
  const comp = parsedNamesOnly.courses[0].evaluationComponents[0];
  assert.equal(comp.obtainedMarks, null);
  assert.equal(comp.maximumMarks, null);
  assert.equal(comp.hasDetailLink, false);
  assert.equal(comp.detailToken, null);
  assert.equal(comp.publicationStatus, 'unavailable');
});

test('V9 supports live examsection QP-wise & CO-wise detail routes, ERP -1/A pending markers, and No results found responses', () => {
  const testSecret = 'b'.repeat(64);
  process.env.ERP_SESSION_SECRET = testSecret;
  try {
    const qpPath =
      '/index.php?r=examsection%2Fexamstudentcourseinternalsummativeqpwisemarksinfo%2Findex_student_marks&id=tok123';
    const coPath =
      '/index.php?r=examsection%2Fexamstudentcourseinternalformativecowisemarksinfo%2Findex_student_marks&id=tok456';
    assert.equal(safeInternalMarksDetailPathFromUrl(qpPath), qpPath);
    assert.equal(safeInternalMarksDetailPathFromUrl(coPath), coPath);

    const liveParentHtml = `
      <html><body>
        <form method="post" action="/index.php?r=studentinfo%2Fstudentendexamresult%2Fgetstudentinternalmarks">
          <input type="hidden" name="_csrf" value="csrf123" />
          <select name="DynamicModel[academicyear]">
            <option value="29">2026-2027</option>
          </select>
          <select name="DynamicModel[semester]">
            <option value="1">Odd Sem</option>
            <option value="2">Even Sem</option>
          </select>
        </form>
        <table class="table table-striped table-bordered">
          <thead>
            <tr><th>#</th><th>Academic Year</th><th>Semester</th><th>Course Code</th><th>course Name</th><th>Evaluation Components</th></tr>
          </thead>
          <tbody>
            <tr>
              <td>1</td><td>2026-2027</td><td>Odd Sem</td><td>25FL2111E</td><td>French Language</td>
              <td>
                <a class="crudjax3" href="${qpPath}">Mid-Term Examination (Descriptive)</a>
                <a class="crudjax3" href="${coPath}">Home Assignment and Textbook</a>
              </td>
            </tr>
          </tbody>
        </table>
      </body></html>
    `;

    const terms = parseInternalMarksTermsHtml(liveParentHtml);
    assert.equal(terms.method, 'post');
    assert.equal(terms.yearFieldName, 'DynamicModel[academicyear]');
    assert.equal(terms.semesterFieldName, 'DynamicModel[semester]');

    const report = parseInternalMarksHtml(liveParentHtml, STUDENT_ID, {
      academicYear: '2026-2027',
      semester: 'Odd Sem',
    });
    assert.equal(report.courses[0].evaluationComponents.length, 2);
    assert.equal(report.courses[0].evaluationComponents[0].hasDetailLink, true);
    assert.equal(report.courses[0].evaluationComponents[1].hasDetailLink, true);

    // Live ERP QP-wise pending markers (-1, A) + Student Uniid spelling
    const liveQpPendingHtml = `
      <div class="exam-student-course-internal-summative-qp-wise-marks-info-index">
        <div id="w0" class="mh-65">
          <table class="table table-striped table-bordered">
            <thead>
              <tr class="CustomTableClass1">
                <th>Sno</th><th>Coursecode</th><th>Coursedesc</th><th>Remarks</th><th>Student Uniid</th>
                <th>14</th><th>15</th><th>1</th>
                <th>Max Marks</th><th>Weight</th><th>Total Marks</th><th>Weighted Marks</th>
              </tr>
            </thead>
            <tbody>
              <tr data-key="1">
                <td>1</td><td>25FL2111E</td><td>French Language</td><td></td><td>${STUDENT_ID}</td>
                <td>5</td><td>6</td><td>4</td>
                <td>-1</td><td>-1</td><td>A</td><td>A</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
    const qpNonDescriptivePending = parseAssessmentDetailHtml(liveQpPendingHtml, STUDENT_ID, {
      componentName: 'In-Term Practical Examination',
    });
    assert.equal(qpNonDescriptivePending.detailState, 'pending');
    assert.equal(qpNonDescriptivePending.obtainedMarks, null);
    assert.equal(qpNonDescriptivePending.isProvisional, false);
    assert.equal(qpNonDescriptivePending.questions.length, 3);

    const qpDescriptiveProvisional = parseAssessmentDetailHtml(liveQpPendingHtml, STUDENT_ID, {
      componentName: 'Mid-Term Examination (Descriptive)',
    });
    assert.equal(qpDescriptiveProvisional.detailState, 'available');
    assert.equal(qpDescriptiveProvisional.obtainedMarks, 15);
    assert.equal(qpDescriptiveProvisional.maximumMarks, null);
    assert.equal(qpDescriptiveProvisional.isProvisional, true);

    // Live ERP CO-wise published marks
    const liveCoHtml = `
      <div class="exam-student-course-internal-formative-co-wise-marks-info-index">
        <div id="w0" class="grid-view">
          <table class="table table-striped table-bordered">
            <thead>
              <tr>
                <th>Sno</th><th>Coursecode</th><th>Coursedesc</th><th>Remarks</th><th>Student Uniid</th>
                <th>Co1</th><th>Co2</th>
                <th>Max Marks</th><th>Weight</th><th>Total Marks</th><th>Weighted Marks</th>
              </tr>
            </thead>
            <tbody>
              <tr data-key="1">
                <td>1</td><td>25FL2111E</td><td>French Language</td><td>Good</td><td>${STUDENT_ID}</td>
                <td>9</td><td>9.5</td>
                <td>20</td><td>10</td><td>18.5</td><td>9.25</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
    const coDetail = parseAssessmentDetailHtml(liveCoHtml, STUDENT_ID, {
      componentName: 'Home Assignment and Textbook',
    });
    assert.equal(coDetail.detailState, 'available');
    assert.equal(coDetail.obtainedMarks, 18.5);
    assert.equal(coDetail.maximumMarks, 20);
    assert.equal(coDetail.questions.length, 2);

    // Cross-account rejection using ERP's exact "Student Uniid" header
    assert.throws(
      () => parseAssessmentDetailHtml(liveCoHtml, '2400099999'),
      /another student account/i,
    );

    // Live ERP "No results found." returns cleanly as not_published instead of throwing 502
    const noResultsHtml = `
      <div class="exam-student-course-internal-summative-qp-wise-marks-info-index">
        <div id="w0" class="grid-view"><div class="empty">No results found.</div></div>
      </div>
    `;
    const unpub = parseAssessmentDetailHtml(noResultsHtml, STUDENT_ID, {
      courseCode: '25FL2111E',
      courseName: 'French Language',
      componentName: 'Mid-Term Examination (Descriptive)',
    });
    assert.equal(unpub.detailState, 'not_published');
    assert.equal(unpub.obtainedMarks, null);
  } finally {
    delete process.env.ERP_SESSION_SECRET;
  }
});

test('V9.1 accepts 700-char live ERP .crudjax3 URLs, nested anchor triggers, spaced QP headers, and completes 7-component queue without cancellation', async () => {
  const testSecret = 'c'.repeat(64);
  process.env.ERP_SESSION_SECRET = testSecret;
  try {
    // 1. Real ERP .crudjax3 links are ~666-720 chars due to encrypted id=... tokens
    const longEncryptedToken = 'X'.repeat(600);
    const liveLongHref = `/index.php?r=examsection%2Fexamstudentcourseinternalsummativeqpwisemarksinfo%2Findex_student_marks&id=${longEncryptedToken}`;
    assert.ok(liveLongHref.length >= 680);
    const acceptedPath = safeInternalMarksDetailPathFromUrl(liveLongHref);
    assert.equal(acceptedPath, liveLongHref);
    const sealed = sealInternalMarksDetailToken({
      studentId: STUDENT_ID,
      courseCode: '25CS2103E',
      courseName: 'DATA STRUCTURES AND ALGORITHMS - 3',
      componentName: 'Mid-Term Examination (Descriptive)',
      academicYear: '2026-2027',
      semester: 'Odd Sem',
      path: acceptedPath,
    });
    assert.ok(sealed && sealed.length > 100);
    assert.equal(openInternalMarksDetailToken(sealed, STUDENT_ID)?.path, liveLongHref);

    // 2. Parent HTML with nested inline spans inside <a> and 7 evaluation components separated by <br>
    const longPath2 = `/index.php?r=examsection%2Fexamstudentcourseinternalformativecowisemarksinfo%2Findex_student_marks&id=${'Y'.repeat(580)}`;
    const sevenCompHtml = `
      <html><body>
        <table>
          <thead><tr><th>#</th><th>Academic Year</th><th>Semester</th><th>Course Code</th><th>course Name</th><th>Evaluation Components</th></tr></thead>
          <tbody>
            <tr>
              <td>1</td><td>2026-2027</td><td>Odd Sem</td><td>25CS2103E</td><td>DATA STRUCTURES AND ALGORITHMS - 3</td>
              <td>
                <br><a class="crudjax3" href="${liveLongHref}"><span class="badge">In-Term Practical Examination</span></a>
                <br><a class="crudjax3" href="${liveLongHref}">Mid-Term Examination (Descriptive)</a>
                <br><a class="crudjax3" href="${liveLongHref}">MOOCs Evaluation (Certificate + Test)</a>
                <br><a class="crudjax3" href="${longPath2}">Global Challenges - Participation</a>
                <br><a class="crudjax3" href="${longPath2}">Active Learning Engagement (In-Class)</a>
                <br><a class="crudjax3" href="${longPath2}">Practical Continuous Evaluation</a>
                <br><a class="crudjax3" href="${longPath2}">Project Continuous Evaluation</a>
              </td>
            </tr>
          </tbody>
        </table>
      </body></html>
    `;
    const parsedReport = parseInternalMarksHtml(sevenCompHtml, STUDENT_ID, {
      academicYear: '2026-2027',
      semester: 'Even Sem',
    });
    assert.equal(parsedReport.courses[0].evaluationComponents.length, 7);
    for (const comp of parsedReport.courses[0].evaluationComponents) {
      assert.equal(comp.hasDetailLink, true);
      assert.ok(comp.detailToken);
    }
    assert.equal(parsedReport.diagnostics?.coursesDiscovered, 1);
    assert.equal(parsedReport.diagnostics?.componentsDiscovered, 7);
    assert.equal(parsedReport.diagnostics?.validLinksExtracted, 7);
    assert.equal(parsedReport.diagnostics?.rejectedLinksCount, 0);
    assert.equal(parsedReport.diagnostics?.tokensGenerated, 7);
    assert.equal(parsedReport.diagnostics?.semesterMismatch, true);

    // 3. Spaced Summative headers ("1 A", "1 B", "2 C") + genuine zero mark (0 / 45)
    const spacedQpHtml = `
      <div class="exam-student-course-internal-summative-qp-wise-marks-info-index">
        <div id="w0" class="mh-65">
          <table class="table table-striped table-bordered">
            <thead>
              <tr class="CustomTableClass1">
                <th>Sno</th><th>Coursecode</th><th>Coursedesc</th><th>Remarks</th><th>Student Uniid</th>
                <th>1 A</th><th>1 B</th><th>2 C</th>
                <th>Max Marks</th><th>Weight</th><th>Total Marks</th><th>Weighted Marks</th>
              </tr>
            </thead>
            <tbody>
              <tr data-key="1">
                <td>1</td><td>25CS2103E</td><td>DATA STRUCTURES AND ALGORITHMS - 3</td><td></td><td>${STUDENT_ID}</td>
                <td>0</td><td>0</td><td>0</td>
                <td>45</td><td>15</td><td>0</td><td>0</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
    const zeroDetail = parseAssessmentDetailHtml(spacedQpHtml, STUDENT_ID, {
      componentName: 'Mid-Term Examination (Descriptive)',
    });
    assert.equal(zeroDetail.detailState, 'available');
    assert.equal(zeroDetail.obtainedMarks, 0);
    assert.equal(zeroDetail.maximumMarks, 45);
    assert.equal(zeroDetail.questions.length, 3);

    // 4. Detail queue coordinator completes ALL 7 components even when each completion triggers state mutation + re-enqueue
    let stateReport = parsedReport;
    const completedIds = [];
    const coordinator = createDetailQueueCoordinator({
      concurrency: 2,
      fetchItem: async (item) => {
        await new Promise((r) => setTimeout(r, 12));
        completedIds.push(item.component.id);
        stateReport = {
          ...stateReport,
          courses: stateReport.courses.map((c) => ({
            ...c,
            evaluationComponents: c.evaluationComponents.map((comp) =>
              comp.id === item.component.id
                ? mergeComponentWithDetail(comp, zeroDetail)
                : comp,
            ),
          })),
        };
        // Simulate React re-effect enqueueing pending items on state change
        coordinator.enqueue(
          stateReport.courses[0].evaluationComponents
            .filter((comp) => comp.detailStatus === 'not_loaded')
            .map((comp) => ({ courseId: stateReport.courses[0].id, component: comp })),
        );
        return true;
      },
    });

    coordinator.enqueue(
      stateReport.courses[0].evaluationComponents.map((comp) => ({
        courseId: stateReport.courses[0].id,
        component: comp,
      })),
    );

    const deadline = Date.now() + 2000;
    while (coordinator.getStats().completed < 7 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const finalStats = coordinator.getStats();
    assert.equal(finalStats.started, 7);
    assert.equal(finalStats.completed, 7);
    assert.equal(finalStats.failed, 0);
    assert.equal(completedIds.length, 7);
    assert.equal(stateReport.courses[0].evaluationComponents.filter((c) => c.obtainedMarks === 0).length, 7);
  } finally {
    delete process.env.ERP_SESSION_SECRET;
  }
});

test('Mid-Term Examination (Descriptive) calculates provisional question-wise sum strictly for missing official totals and excludes from overall percentage', () => {
  // 1. Screenshot regression dataset (27 questions summing to 28) with Max Marks=-1, Weight=-1, Total Marks=A, Weighted Marks=A
  const screenshotMarks = [
    0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1,
    2, 2, 2, 1, 3, 3, 1, 1, 1, 1, 1, 1,
    1, 1, 1,
  ];
  const qHeaders = [
    '3 C', '1 A', '1 B', '2 A', '1 C', '2 B', '2 C', '3 A', '3 B', '4 A', '4 B', '4 C',
    '5 A', '5 B', '5 C', '6 A', '6 B', '6 C', '7 A', '7 B', '7 C', '8 A', '8 B', '8 C',
    '9 A', '9 B', '9 C',
  ];
  const screenshotHtml = `
    <div class="exam-student-course-internal-summative-qp-wise-marks-info-index">
      <div id="w0" class="mh-65">
        <table class="table table-striped table-bordered">
          <thead>
            <tr class="CustomTableClass1">
              <th>Sno</th><th>Coursecode</th><th>Coursedesc</th><th>Remarks</th><th>Student Uniid</th>
              ${qHeaders.map((h) => `<th>${h}</th>`).join('')}
              <th>Max Marks</th><th>Weight</th><th>Total Marks</th><th>Weighted Marks</th>
            </tr>
          </thead>
          <tbody>
            <tr data-key="1">
              <td>1</td><td>25CS2201E</td><td>Artificial Intelligence</td><td></td><td>${STUDENT_ID}</td>
              ${screenshotMarks.map((m) => `<td>${m}</td>`).join('')}
              <td>-1</td><td>-1</td><td>A</td><td>A</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  `;
  const descriptiveDetail = parseAssessmentDetailHtml(screenshotHtml, STUDENT_ID, {
    componentName: 'Mid-Term Examination (Descriptive)',
  });
  assert.equal(descriptiveDetail.detailState, 'available');
  assert.equal(descriptiveDetail.isProvisional, true);
  assert.equal(descriptiveDetail.obtainedMarks, 28);
  assert.equal(descriptiveDetail.maximumMarks, null);
  assert.equal(descriptiveDetail.questions.length, 27);

  // Non-descriptive components (Objective, Practical, Quiz, etc.) MUST remain pending with no fallback sum
  for (const otherName of [
    'Mid-Term Examination (Objective)',
    'In-Term Practical Examination',
    'Home Assignment and Textbook',
    'Quiz',
    'Project Continuous Evaluation',
  ]) {
    const otherRes = parseAssessmentDetailHtml(screenshotHtml, STUDENT_ID, {
      componentName: otherName,
    });
    assert.equal(otherRes.detailState, 'pending');
    assert.equal(otherRes.obtainedMarks, null);
    assert.equal(otherRes.isProvisional, false);
  }

  // 2. Preserve decimals, zeros, and ignore A/-1/-2/null/empty on descriptive questions
  const mixedDescriptiveHtml = `
    <table>
      <thead>
        <tr>
          <th>Sno</th><th>Student Uniid</th><th>1 A</th><th>1 B</th><th>1 C</th><th>2 A</th><th>2 B</th><th>2 C</th>
          <th>Max Marks</th><th>Total Marks</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>1</td><td>${STUDENT_ID}</td><td>0</td><td>2.5</td><td>A</td><td>-1</td><td>-2</td><td></td>
          <td>-1</td><td>-1</td>
        </tr>
      </tbody>
    </table>
  `;
  const mixedRes = parseAssessmentDetailHtml(mixedDescriptiveHtml, STUDENT_ID, {
    componentName: 'Mid-Term Examination (Descriptive)',
  });
  assert.equal(mixedRes.isProvisional, true);
  assert.equal(mixedRes.obtainedMarks, 2.5);
  assert.equal(mixedRes.maximumMarks, null);

  // 3. When neither official Total Marks nor any individual question marks exist -> Pending
  const allMissingHtml = `
    <table>
      <thead>
        <tr>
          <th>Sno</th><th>Student Uniid</th><th>1 A</th><th>1 B</th><th>1 C</th>
          <th>Max Marks</th><th>Total Marks</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>1</td><td>${STUDENT_ID}</td><td>A</td><td>-1</td><td></td>
          <td>-1</td><td>A</td>
        </tr>
      </tbody>
    </table>
  `;
  const pendingRes = parseAssessmentDetailHtml(allMissingHtml, STUDENT_ID, {
    componentName: 'Mid-Term Examination (Descriptive)',
  });
  assert.equal(pendingRes.detailState, 'pending');
  assert.equal(pendingRes.obtainedMarks, null);
  assert.equal(pendingRes.isProvisional, false);

  // 4. Official Total Marks without Max Marks -> official non-provisional obtainedMarks only
  const officialNoMaxHtml = `
    <table>
      <thead><tr><th>Sno</th><th>Student Uniid</th><th>1 A</th><th>Max Marks</th><th>Total Marks</th></tr></thead>
      <tbody><tr><td>1</td><td>${STUDENT_ID}</td><td>10</td><td>-1</td><td>28</td></tr></tbody>
    </table>
  `;
  const officialNoMaxRes = parseAssessmentDetailHtml(officialNoMaxHtml, STUDENT_ID, {
    componentName: 'Mid-Term Examination (Descriptive)',
  });
  assert.equal(officialNoMaxRes.detailState, 'available');
  assert.equal(officialNoMaxRes.isProvisional, false);
  assert.equal(officialNoMaxRes.obtainedMarks, 28);
  assert.equal(officialNoMaxRes.maximumMarks, null);

  // 5. Merging provisional replaces Pending, excludes from overall %, and replaces cleanly when official totals publish
  const baseComp = {
    id: 'c-mid',
    componentName: 'Mid-Term Examination (Descriptive)',
    obtainedMarks: null,
    maximumMarks: null,
    publicationStatus: 'unavailable',
  };
  const mergedProvisional = mergeComponentWithDetail(baseComp, descriptiveDetail);
  assert.equal(mergedProvisional.obtainedMarks, 28);
  assert.equal(mergedProvisional.maximumMarks, null);
  assert.equal(mergedProvisional.isProvisional, true);

  const summaryWithProvisional = computeInternalMarksSummary([
    {
      id: 'course-1',
      courseCode: '25CS2201E',
      courseName: 'Artificial Intelligence',
      academicYear: '2026-2027',
      semester: 'Even Sem',
      evaluationComponents: [
        mergedProvisional,
        {
          id: 'c-prac',
          componentName: 'In-Term Practical Examination',
          obtainedMarks: 40,
          maximumMarks: 50,
          publicationStatus: 'published',
        },
      ],
    },
  ]);
  assert.equal(summaryWithProvisional.publishedAssessments, 1);
  assert.equal(summaryWithProvisional.obtainedTotal, 40);
  assert.equal(summaryWithProvisional.maximumTotal, 50);
  assert.equal(summaryWithProvisional.overallPercentage, 80);

  const metricsWithProvisional = computeCourseMarksMetrics({
    id: 'course-1',
    courseCode: '25CS2201E',
    courseName: 'Artificial Intelligence',
    academicYear: '2026-2027',
    semester: 'Even Sem',
    evaluationComponents: [
      mergedProvisional,
      {
        id: 'c-other',
        componentName: 'In-Term Practical Examination',
        obtainedMarks: null,
        maximumMarks: null,
        publicationStatus: 'unavailable',
      },
    ],
  });
  assert.equal(metricsWithProvisional.totalComponents, 2);
  assert.equal(metricsWithProvisional.visibleScoresCount, 1);
  assert.equal(metricsWithProvisional.publishedCount, 0);
  assert.equal(metricsWithProvisional.percentage, null);

  const officialFullDetail = {
    ...descriptiveDetail,
    isProvisional: false,
    obtainedMarks: 38,
    maximumMarks: 45,
  };
  const mergedOfficial = mergeComponentWithDetail(mergedProvisional, officialFullDetail);
  assert.equal(mergedOfficial.isProvisional, false);
  assert.equal(mergedOfficial.obtainedMarks, 38);
  assert.equal(mergedOfficial.maximumMarks, 45);
  assert.equal(mergedOfficial.publicationStatus, 'published');

  // Verify CourseMarksCard hides "/", progress bars, Pending/Published pills on provisional rows
  const cardSrc = readFileSync(new URL('../components/marks/CourseMarksCard.tsx', import.meta.url), 'utf8');
  assert.match(cardSrc, /isProvisional/);
});
