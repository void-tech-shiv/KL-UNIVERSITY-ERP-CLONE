import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  filterHandoutCourses,
  normalizeHandoutSemester,
  parseHandoutSyllabus,
} from '../lib/handouts_helpers_core.mjs';
import {
  openHandoutToken,
  parseHandoutDetailHtml,
  parseHandoutsFormHtml,
  parseHandoutsListHtml,
  safeHandoutDetailPathFromUrl,
  sealHandoutToken,
} from '../lib/server/erp_handouts.ts';

const STUDENT_ID = '2400030001';
const TEST_SECRET = 'c'.repeat(64);

test('Handouts helpers normalize semesters and structure CO/unit syllabus cleanly', () => {
  assert.equal(normalizeHandoutSemester('odd sem'), 'Odd Sem');
  assert.equal(normalizeHandoutSemester('Even Semester'), 'Even Sem');
  assert.equal(normalizeHandoutSemester('term 3'), 'Term3');

  const rawSyllabus =
    'CO-1:- Cloud Foundations: IaaS, PaaS (Compute, Storage), SaaS. CO-2:- Identity & Access: IAM policies, Federation.';
  const blocks = parseHandoutSyllabus(rawSyllabus);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].title, 'CO-1');
  assert.equal(blocks[0].units[0].title, 'Cloud Foundations');
  assert.deepEqual(blocks[0].units[0].items, ['IaaS', 'PaaS (Compute, Storage)', 'SaaS']);
  assert.equal(blocks[1].title, 'CO-2');

  const filtered = filterHandoutCourses(
    [
      { courseCode: '25CS2207E', courseName: 'Generative AI', offeredBy: 'CSE' },
      { courseCode: '25EC1101', courseName: 'Digital Logic', offeredBy: 'ECE' },
    ],
    'generative',
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].courseCode, '25CS2207E');
});

test('Handouts server parser extracts form options, courses, sealed tokens, and full 6-section detail HTML', () => {
  process.env.ERP_SESSION_SECRET = TEST_SECRET;
  try {
    const formHtml = `
      <html><body>
        <form method="post" action="/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Fgetstudentcourseshandouts">
          <input type="hidden" name="_csrf" value="csrf_abc" />
          <select name="DynamicModel[academicyear]">
            <option value="29" selected>2026-2027</option>
            <option value="19">2025-2026</option>
          </select>
          <select name="DynamicModel[semester]">
            <option value="1">Odd Sem</option>
            <option value="2" selected>Even Sem</option>
          </select>
        </form>
      </body></html>
    `;
    const form = parseHandoutsFormHtml(formHtml);
    assert.equal(form.csrfToken, 'csrf_abc');
    assert.equal(form.yearFieldName, 'DynamicModel[academicyear]');
    assert.equal(form.semesterFieldName, 'DynamicModel[semester]');
    assert.equal(form.years[0].selected, true);
    assert.equal(form.semesters[1].label, 'Even Sem');

    const viewHref =
      '/index.php?r=studentinfo%2Fstudentcoursemappingmasterinfoview%2Fviewhandout&id=tokHandout1';
    assert.equal(safeHandoutDetailPathFromUrl(viewHref), viewHref);
    assert.equal(safeHandoutDetailPathFromUrl('https://evil.example/index.php?r=studentinfo/studentcoursemappingmasterinfoview/viewhandout&id=1'), null);

    const listFragmentHtml = `
      <div class="course-program-catalog-info-view-index">
        <div id="w0" class="grid-view">
          <table class="table table-striped table-bordered">
            <thead>
              <tr><th>#</th><th>Coursecode</th><th>Coursedesc</th><th>Offerring Year</th><th>Semester</th><th>Offerd By</th><th>&nbsp;</th></tr>
            </thead>
            <tbody>
              <tr>
                <td>1</td><td>25CS2207E</td><td>Generative AI</td><td>2026-2027</td><td>Even Sem</td><td>CSE</td>
                <td><a class="crudjax3" href="${viewHref}" title="Handout">View</a></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
    const courses = parseHandoutsListHtml(listFragmentHtml, STUDENT_ID, {
      academicYear: '2026-2027',
      semester: 'Even Sem',
    });
    assert.equal(courses.length, 1);
    assert.equal(courses[0].hasDetailLink, true);
    assert.ok(courses[0].detailToken);

    const opened = openHandoutToken(courses[0].detailToken, STUDENT_ID);
    assert.equal(opened?.path, viewHref);
    assert.equal(openHandoutToken(courses[0].detailToken, '2400099999'), null);

    const directToken = sealHandoutToken({
      studentId: STUDENT_ID,
      courseCode: '25CS2207E',
      courseName: 'Generative AI',
      academicYear: '2026-2027',
      semester: 'Even Sem',
      path: viewHref,
    });
    assert.ok(directToken);

    const detailFragmentHtml = `
      <div class="card">
        <div id="printTable" class="card-body mh-70">
          <table><tr><th>Department of Computer Science and Engineering</th></tr></table>
          <table>
            <tr><td>Course Title</td><td>: Generative AI</td></tr>
            <tr><td>Course Code</td><td>: 25CS2207E</td></tr>
            <tr><td>L-T-P-S Structure</td><td>: 2-0-2-4</td></tr>
            <tr><td>Credits</td><td>: 4</td></tr>
            <tr><td>Pre-requisite</td><td>: Python Programming</td></tr>
            <tr><td>Course Coordinator</td><td>: Dr. Alice</td></tr>
            <tr><td><b>Syllabus :</b></td><td>: CO-1:- Foundations: Transformers, Attention. CO-2:- RAG: Embeddings, Vector Stores.</td></tr>
            <tr><td>Text Books :</td><td>: Deep Learning Textbook</td></tr>
          </table>
          <h5>COURSE OUTCOMES (COs):</h5>
          <table>
            <thead><tr><th>CO NO</th><th>Course Outcome (CO)</th><th>PO/PSO</th><th>Blooms Taxonomy Level (BTL)</th></tr></thead>
            <tbody><tr><td>CO1</td><td>Understand Transformers</td><td>PO1, PO2</td><td>2</td></tr></tbody>
          </table>
          <h5>COURSE OUTCOME INDICATORS (COIs)::</h5>
          <table>
            <thead><tr><th>Outcome No.</th><th>Highest BTL</th><th>COI-1</th><th>COI-2</th></tr></thead>
            <tbody><tr><td>CO1</td><td>2</td><td>BTL1</td><td>BTL2</td></tr></tbody>
          </table>
          <h5>PROGRAM OUTCOMES &amp; PROGRAM SPECIFIC OUTCOMES (POs/PSOs)</h5>
          <table>
            <thead><tr><th>Po No.</th><th>Program Outcome</th></tr></thead>
            <tbody><tr><td>PO1</td><td>Engineering Knowledge</td></tr></tbody>
          </table>
          <b>Lecture Course DELIVERY Plan:</b>
          <table>
            <thead><tr><th>Sess.No.</th><th>CO</th><th>COI</th><th>Topic</th><th>Book No[CH No][Page No]</th><th>Teaching-Learning Methods</th><th>EvaluationComponents</th></tr></thead>
            <tbody><tr><td>1</td><td>CO1</td><td>COI-1</td><td>Intro to Transformers</td><td>TB1[Ch1]</td><td>Chalk</td><td>Mid-Term</td></tr></tbody>
          </table>
          <p>Session Outcome: Define attention mechanism</p>
          <table>
            <thead><tr><th>Time(min)</th><th>Topic</th><th>BTL</th><th>Teaching- Learning Methods</th><th>Active Learning Methods</th></tr></thead>
            <tbody><tr><td>50</td><td>Self-Attention</td><td>2</td><td>Slides</td><td>Think-Pair-Share</td></tr></tbody>
          </table>
          <b>Tutorial Course DELIVERY Plan:</b>
          <div class="alert alert-warning">NO Delivery Plan Exists</div>
          <h5>EVALUATION PLAN:</h5>
          <table>
            <thead>
              <tr><th rowspan="2">Evaluation Type</th><th rowspan="2">Evaluation Component</th><th colspan="3">Weightage/Marks</th><th colspan="2">Assessment Dates</th><th colspan="2">Duration (Minutes)</th></tr>
              <tr><th>Weight</th><th>Max</th><th>Min</th><th>Start</th><th>End</th><th>Min</th><th>Max</th></tr>
            </thead>
            <tbody>
              <tr><td>End Semester Summative Evaluation</td><td>End Exam</td><td>40%</td><td>100</td><td>40</td><td>10-05-2027</td><td>-</td><td>180</td><td>-</td></tr>
            </tbody>
          </table>
          <h5>ATTENDANCE POLICY:</h5>
          <p>Minimum 85% attendance required.</p>
          <h5>COURSE TEAM MEMBERS, CHAMBER CONSULTATION HOURS AND CHAMBER VENUE DETAILS:</h5>
          <table>
            <thead><tr><th>Name of Faculty</th><th>Delivery Component of Faculty</th><th>Sections of Faculty</th><th>Chamber Consultation Day (s)</th><th>Chamber Consultation Timings for each day</th><th>Chamber Consultation Room No:</th></tr></thead>
            <tbody><tr><td>Dr. Alice</td><td>L, S</td><td>S-1</td><td>Mon</td><td>3:00-4:00</td><td>C305</td></tr></tbody>
          </table>
        </div>
      </div>
    `;

    const parsed = parseHandoutDetailHtml(detailFragmentHtml, STUDENT_ID);
    assert.equal(parsed.courseCode, '25CS2207E');
    assert.equal(parsed.ltps, '2-0-2-4');
    assert.equal(parsed.credits, '4');
    assert.equal(parsed.syllabusBlocks.length, 2);
    assert.equal(parsed.outcomes.length, 1);
    assert.equal(parsed.outcomeIndicators.length, 1);
    assert.equal(parsed.programOutcomes.length, 1);
    assert.equal(parsed.deliveryPlans.length, 2);
    assert.equal(parsed.deliveryPlans[0].available, true);
    assert.equal(parsed.deliveryPlans[0].rows.length, 1);
    assert.equal(parsed.deliveryPlans[0].sessionDetails.length, 1);
    assert.equal(parsed.deliveryPlans[1].available, false);
    assert.equal(parsed.evaluation.length, 1);
    assert.equal(parsed.policies.length, 1);
    assert.equal(parsed.faculty.length, 1);
    assert.equal(parsed.faculty[0].roomNo, 'C305');
  } finally {
    delete process.env.ERP_SESSION_SECRET;
  }
});

test('Handouts routes enforce course_handouts feature flag and private no-store headers', () => {
  const listRoute = readFileSync(new URL('../app/api/erp/handouts/route.ts', import.meta.url), 'utf8');
  const detailRoute = readFileSync(new URL('../app/api/erp/handouts/detail/route.ts', import.meta.url), 'utf8');
  assert.match(listRoute, /isFeatureFlagEnabled\('course_handouts'\)/);
  assert.match(listRoute, /'Cache-Control': 'private, no-store'/);
  assert.match(detailRoute, /isFeatureFlagEnabled\('course_handouts'\)/);
  assert.match(detailRoute, /openHandoutToken/);
});
