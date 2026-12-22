import {
  cleanMarksText,
  computeCourseMarksMetrics,
  computeInternalMarksSummary,
  createDetailQueueCoordinator,
  deriveReportState,
  extractAssessmentDetailFromTables,
  filterInternalMarksCourses,
  formatWeightageLabel,
  isMidTermDescriptiveComponent,
  mergeComponentWithDetail,
  normalizeMarksSemester,
  normalizePublicationStatus,
  parseComponentEntryText,
  parseOptionalMarkNumber,
  parseWeightageValue,
} from './internal_marks_helpers_core.mjs';
import type {
  AssessmentDetailState,
  AssessmentDetailView,
  AssessmentQuestionMark,
  EvaluationComponent,
  InternalMarksCourse,
  InternalMarksResponse,
} from './internal_marks_types';

export {
  cleanMarksText,
  computeCourseMarksMetrics,
  computeInternalMarksSummary,
  createDetailQueueCoordinator,
  deriveReportState,
  extractAssessmentDetailFromTables,
  filterInternalMarksCourses,
  formatWeightageLabel,
  isMidTermDescriptiveComponent,
  mergeComponentWithDetail,
  normalizeMarksSemester,
  normalizePublicationStatus,
  parseComponentEntryText,
  parseOptionalMarkNumber,
  parseWeightageValue,
};

function normHeaderKey(raw: string): string {
  const h = cleanMarksText(raw).toLowerCase().replace(/[:*]/g, '');
  if (/^(?:#|sl\.?\s*no|s\.?\s*no|sno|serial(?:\s*no|\s*number)?)$/.test(h)) return 'serial';
  if (/^(?:university\s*id|student\s*(?:university\s*)?id|id\s*no|reg\.?\s*no)$/.test(h)) return 'studentId';
  if (/^(?:academic\s*year|reg\.?\s*academic\s*year|year)$/.test(h)) return 'academicYear';
  if (/^(?:sem|semester|reg\.?\s*sem(?:ester)?)$/.test(h)) return 'semester';
  if (/^(?:course\s*code|subject\s*code|code)$/.test(h)) return 'courseCode';
  if (/^(?:course\s*name|course\s*desc|subject\s*name|course\s*title|subject)$/.test(h)) return 'courseName';
  if (/^(?:evaluation\s*components?|components?|assessments?)$/.test(h)) return 'evaluationComponents';
  if (/^(?:component\s*name|assessment\s*component|evaluation\s*type|component)$/.test(h)) return 'componentName';
  if (/^(?:assessment\s*name|sub\s*component|exam\s*name|test\s*name)$/.test(h)) return 'assessmentName';
  if (/^(?:co|course\s*outcome|outcomes?)$/.test(h)) return 'courseOutcome';
  if (/^(?:obtained(?:\s*marks)?|marks?\s*obtained|total\s*marks?|scored(?:\s*marks)?|secured(?:\s*marks)?|awarded(?:\s*marks)?|marks|score)$/.test(h)) return 'obtainedMarks';
  if (/^(?:max(?:imum)?(?:\s*marks)?|out\s*of)$/.test(h)) return 'maximumMarks';
  if (/^(?:weightage|weight|weight\s*%)$/.test(h)) return 'weightage';
  if (/^(?:status|publication\s*status|publish\s*status|result\s*status)$/.test(h)) return 'publicationStatus';
  return h;
}

function normalizeImportedDetailObject(
  rawDetail: unknown,
  fallback: {
    courseCode: string;
    courseName: string;
    componentName: string;
    academicYear?: string;
    semester?: string;
  },
): AssessmentDetailView | null {
  if (!rawDetail || typeof rawDetail !== 'object') return null;
  const rd = rawDetail as Record<string, unknown>;
  const rawQuestions = Array.isArray(rd.questions) ? rd.questions : [];
  const questions: AssessmentQuestionMark[] = rawQuestions.map((qItem, qIdx) => {
    const q = qItem && typeof qItem === 'object' ? (qItem as Record<string, unknown>) : {};
    const obtainedMarks = parseOptionalMarkNumber(q.obtainedMarks ?? q.marks);
    const maximumMarks = parseOptionalMarkNumber(q.maximumMarks ?? q.maxMarks);
    const wt = parseWeightageValue(q.weightage ?? q.weight);
    const st = normalizePublicationStatus(q.publicationStatus ?? q.status, obtainedMarks);
    const extraFields = Array.isArray(q.extraFields)
      ? q.extraFields
          .map((ef) => {
            const e = ef && typeof ef === 'object' ? (ef as Record<string, unknown>) : {};
            const label = cleanMarksText(e.label);
            const value = cleanMarksText(e.value);
            return label && value ? { label, value } : null;
          })
          .filter((x): x is { label: string; value: string } => Boolean(x))
      : undefined;
    return {
      id: cleanMarksText(q.id) || `imp-q-${qIdx + 1}`,
      questionLabel: cleanMarksText(q.questionLabel ?? q.question ?? q.label) || `Q${qIdx + 1}`,
      courseOutcome: cleanMarksText(q.courseOutcome ?? q.co) || null,
      obtainedMarks,
      maximumMarks,
      weightage: wt.weightage,
      weightageRaw: wt.weightageRaw,
      remarks: cleanMarksText(q.remarks) || null,
      publicationStatus: st.status,
      rawStatus: st.rawStatus,
      ...(extraFields && extraFields.length > 0 ? { extraFields } : {}),
    };
  });

  const explicitObt = parseOptionalMarkNumber(rd.obtainedMarks ?? rd.totalMarks ?? rd.marks);
  const explicitMax = parseOptionalMarkNumber(rd.maximumMarks ?? rd.maxMarks);
  const wt = parseWeightageValue(rd.weightage ?? rd.weight);
  const remarks = cleanMarksText(rd.remarks) || null;
  const allQScorable = questions.length > 0 && questions.every((q) => q.obtainedMarks !== null);
  const allQHaveMax = questions.length > 0 && questions.every((q) => q.maximumMarks !== null && q.maximumMarks > 0);

  const obtainedMarks =
    explicitObt !== null
      ? explicitObt
      : allQScorable
        ? Math.round(questions.reduce((acc, q) => acc + (q.obtainedMarks ?? 0), 0) * 100) / 100
        : null;
  const maximumMarks =
    explicitMax !== null
      ? explicitMax
      : allQHaveMax
        ? Math.round(questions.reduce((acc, q) => acc + (q.maximumMarks ?? 0), 0) * 100) / 100
        : null;

  const rawState = cleanMarksText(rd.detailState);
  let detailState: AssessmentDetailState =
    rawState === 'not_published' || rawState === 'unavailable' || rawState === 'available'
      ? rawState
      : obtainedMarks !== null || questions.some((q) => q.obtainedMarks !== null)
        ? 'available'
        : 'not_published';

  const metadata = Array.isArray(rd.metadata)
    ? rd.metadata
        .map((m) => {
          const item = m && typeof m === 'object' ? (m as Record<string, unknown>) : {};
          const label = cleanMarksText(item.label);
          const value = cleanMarksText(item.value);
          return label && value ? { label, value } : null;
        })
        .filter((x): x is { label: string; value: string } => Boolean(x))
    : undefined;

  return {
    source: 'imported-report',
    upstreamVerified: false,
    detailState,
    courseCode: cleanMarksText(rd.courseCode || rd.coursecode).toUpperCase() || fallback.courseCode,
    courseName: cleanMarksText(rd.courseName || rd.coursedesc) || fallback.courseName,
    componentName: cleanMarksText(rd.componentName) || fallback.componentName,
    academicYear: cleanMarksText(rd.academicYear) || fallback.academicYear || null,
    semester: normalizeMarksSemester(rd.semester) || fallback.semester || null,
    obtainedMarks,
    maximumMarks,
    weightage: wt.weightage,
    weightageRaw: wt.weightageRaw,
    remarks,
    questions,
    ...(metadata && metadata.length > 0 ? { metadata } : {}),
    statusMessage: cleanMarksText(rd.statusMessage) || null,
  };
}

/**
 * Parse a student-owned exported Course Internals JSON or HTML report strictly in browser memory.
 * Never persists data or accepts records belonging to another student ID.
 */
export function parseStudentOwnedInternalMarksReport(
  rawText: string,
  expectedStudentId: string,
): InternalMarksResponse {
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.length > 2_000_000) {
    throw new Error('The selected report file is empty or exceeds the 2 MB limit.');
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed: unknown = JSON.parse(trimmed);
    const obj =
      Array.isArray(parsed)
        ? { courses: parsed }
        : parsed && typeof parsed === 'object'
          ? (parsed as Record<string, unknown>)
          : null;
    if (!obj || !Array.isArray(obj.courses)) {
      throw new Error('JSON report must include a valid "courses" array.');
    }
    if (
      typeof obj.studentId === 'string' &&
      obj.studentId.trim() &&
      obj.studentId.trim() !== expectedStudentId
    ) {
      throw new Error('This internal marks report belongs to a different student ID.');
    }
    const courses: InternalMarksCourse[] = obj.courses.map((item, idx) => {
      const c = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const courseCode = cleanMarksText(c.courseCode).toUpperCase();
      const courseName = cleanMarksText(c.courseName);
      if (!courseCode || !courseName) {
        throw new Error(`Course entry #${idx + 1} is missing courseCode or courseName.`);
      }
      const courseId = `imp-${idx + 1}-${courseCode}`;
      const rawComps = Array.isArray(c.evaluationComponents) ? c.evaluationComponents : [];
      const evaluationComponents: EvaluationComponent[] = rawComps.map((rawComp, cIdx) => {
        const rc =
          rawComp && typeof rawComp === 'object' ? (rawComp as Record<string, unknown>) : {};
        const componentName = cleanMarksText(rc.componentName);
        if (!componentName) {
          throw new Error(`Evaluation component #${cIdx + 1} in ${courseCode} lacks componentName.`);
        }
        const obtainedMarks = parseOptionalMarkNumber(rc.obtainedMarks ?? rc.totalMarks);
        const maximumMarks = parseOptionalMarkNumber(rc.maximumMarks ?? rc.maxMarks);
        const wt = parseWeightageValue(rc.weightage ?? rc.weight);
        const remarks = cleanMarksText(rc.remarks) || null;
        const st = normalizePublicationStatus(rc.publicationStatus, obtainedMarks);
        const detail = normalizeImportedDetailObject(
          rc.detail ?? (Array.isArray(rc.questions) ? rc : null),
          {
            courseCode,
            courseName,
            componentName,
            academicYear: cleanMarksText(c.academicYear || obj.academicYear),
            semester: normalizeMarksSemester(c.semester || obj.semester),
          },
        );
        const baseComp: EvaluationComponent = {
          id: `${courseId}-comp-${cIdx + 1}`,
          componentName,
          assessmentName: cleanMarksText(rc.assessmentName) || null,
          courseOutcome: cleanMarksText(rc.courseOutcome) || null,
          obtainedMarks,
          maximumMarks,
          weightage: wt.weightage,
          weightageRaw: wt.weightageRaw,
          remarks,
          publicationStatus: st.status,
          rawStatus: st.rawStatus,
          ...(detail
            ? {
                detailStatus:
                  detail.detailState === 'not_published'
                    ? 'not_published'
                    : detail.detailState === 'unavailable'
                      ? 'unavailable'
                      : 'loaded',
                detail,
              }
            : {}),
        };
        return detail ? mergeComponentWithDetail(baseComp, detail) : baseComp;
      });
      return {
        id: courseId,
        serialNo: cleanMarksText(c.serialNo) || String(idx + 1),
        courseCode,
        courseName,
        academicYear: cleanMarksText(c.academicYear || obj.academicYear),
        semester: normalizeMarksSemester(c.semester || obj.semester),
        evaluationComponents,
      };
    });

    const availableYears = [...new Set(courses.map((c) => c.academicYear).filter(Boolean))];
    const availableSemesters = [...new Set(courses.map((c) => c.semester).filter(Boolean))];
    const availableComponents = [
      ...new Set(courses.flatMap((c) => c.evaluationComponents.map((comp) => comp.componentName)).filter(Boolean)),
    ].sort((a, b) => a.localeCompare(b));

    return {
      source: 'imported-report',
      upstreamVerified: false,
      reportState: deriveReportState(courses),
      incomplete: false,
      academicYear: availableYears[0] || '',
      semester: availableSemesters[0] || '',
      availableYears,
      availableSemesters,
      availableComponents,
      hasPublicationStatuses: courses.some((c) => c.evaluationComponents.length > 0),
      courses,
      summary: computeInternalMarksSummary(courses),
    };
  }

  if (typeof DOMParser === 'undefined') {
    throw new Error('HTML report parsing requires a browser document parser.');
  }
  const doc = new DOMParser().parseFromString(trimmed, 'text/html');
  const tables = [...doc.querySelectorAll('table')];
  let matchedTable: HTMLTableElement | null = null;
  let headers: string[] = [];

  for (const tbl of tables) {
    if (tbl.closest('table') !== tbl) continue;
    let ths = [...tbl.querySelectorAll('thead tr:last-child th, thead tr:last-child td')].map((el) =>
      normHeaderKey(el.textContent || ''),
    );
    if (!ths.length) {
      ths = [...(tbl.querySelector('tr')?.querySelectorAll('th') || [])].map((el) =>
        normHeaderKey(el.textContent || ''),
      );
    }
    if (
      ths.includes('courseCode') &&
      ths.includes('courseName') &&
      (ths.includes('evaluationComponents') || ths.includes('componentName') || ths.includes('assessmentName'))
    ) {
      matchedTable = tbl;
      headers = ths;
      break;
    }
  }

  if (!matchedTable) {
    throw new Error('Could not find a Course Internals table inside the selected HTML file.');
  }

  const col = (k: string) => headers.indexOf(k);
  const rows = [...matchedTable.querySelectorAll(':scope > tbody > tr, :scope > tr')];
  const courseMap = new Map<string, InternalMarksCourse>();

  for (const tr of rows) {
    const cells = [...tr.children].filter((el): el is HTMLTableCellElement => el.tagName === 'TD');
    if (!cells.length) continue;
    const texts = cells.map((c) => cleanMarksText(c.textContent));
    if (col('studentId') >= 0 && texts[col('studentId')] && texts[col('studentId')] !== expectedStudentId) {
      throw new Error('This saved Course Internals report belongs to a different student ID.');
    }
    const courseCode = cleanMarksText(texts[col('courseCode')]).toUpperCase();
    const courseName = cleanMarksText(texts[col('courseName')]);
    if (!courseCode || !courseName) continue;
    const academicYear = cleanMarksText(col('academicYear') >= 0 ? texts[col('academicYear')] : '');
    const semester = normalizeMarksSemester(col('semester') >= 0 ? texts[col('semester')] : '');
    const key = `${academicYear}|${semester}|${courseCode}`;
    let course = courseMap.get(key);
    if (!course) {
      course = {
        id: `imp-${courseMap.size + 1}-${courseCode}`,
        serialNo: col('serial') >= 0 ? cleanMarksText(texts[col('serial')]) || null : null,
        courseCode,
        courseName,
        academicYear,
        semester,
        evaluationComponents: [],
      };
      courseMap.set(key, course);
    }

    if (col('evaluationComponents') >= 0 && cells[col('evaluationComponents')]) {
      const compCell = cells[col('evaluationComponents')];
      const items = [...compCell.querySelectorAll('li, .badge, .label, div, p')]
        .filter((el) => el.querySelectorAll('li, .badge, .label, div, p').length === 0)
        .map((el) => cleanMarksText(el.textContent))
        .filter(Boolean);
      const rawLines = items.length
        ? items
        : (compCell.innerHTML || '')
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<[^>]+>/g, ' ')
            .split(/\n|;/)
            .map((s) => cleanMarksText(s))
            .filter(Boolean);
      rawLines.forEach((line) => {
        const parsedComp = parseComponentEntryText(line, course!.evaluationComponents.length, course!.id);
        if (parsedComp) course!.evaluationComponents.push(parsedComp);
      });
    } else if (col('componentName') >= 0 || col('assessmentName') >= 0) {
      const compName = cleanMarksText(
        (col('componentName') >= 0 ? texts[col('componentName')] : '') ||
          (col('assessmentName') >= 0 ? texts[col('assessmentName')] : ''),
      );
      if (compName) {
        const obt = parseOptionalMarkNumber(col('obtainedMarks') >= 0 ? texts[col('obtainedMarks')] : '');
        const max = parseOptionalMarkNumber(col('maximumMarks') >= 0 ? texts[col('maximumMarks')] : '');
        const wt = parseOptionalMarkNumber(col('weightage') >= 0 ? texts[col('weightage')] : '');
        const stRaw = col('publicationStatus') >= 0 ? texts[col('publicationStatus')] : '';
        const st = normalizePublicationStatus(stRaw, obt);
        course.evaluationComponents.push({
          id: `${course.id}-comp-${course.evaluationComponents.length + 1}`,
          componentName: compName,
          assessmentName:
            col('componentName') >= 0 && col('assessmentName') >= 0
              ? cleanMarksText(texts[col('assessmentName')]) || null
              : null,
          courseOutcome: col('courseOutcome') >= 0 ? cleanMarksText(texts[col('courseOutcome')]) || null : null,
          obtainedMarks: obt,
          maximumMarks: max,
          weightage: wt,
          publicationStatus: st.status,
          rawStatus: st.rawStatus,
        });
      }
    }
  }

  const courses = [...courseMap.values()];
  const availableYears = [...new Set(courses.map((c) => c.academicYear).filter(Boolean))];
  const availableSemesters = [...new Set(courses.map((c) => c.semester).filter(Boolean))];
  const availableComponents = [
    ...new Set(courses.flatMap((c) => c.evaluationComponents.map((comp) => comp.componentName)).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));

  return {
    source: 'imported-report',
    upstreamVerified: false,
    reportState: deriveReportState(courses),
    incomplete: false,
    academicYear: availableYears[0] || '',
    semester: availableSemesters[0] || '',
    availableYears,
    availableSemesters,
    availableComponents,
    hasPublicationStatuses: courses.some((c) => c.evaluationComponents.length > 0),
    courses,
    summary: computeInternalMarksSummary(courses),
  };
}

/**
 * Parse a student-saved ERP assessment detail popup (HTML or JSON) directly in browser memory.
 */
export function parseStudentOwnedAssessmentDetailReport(
  rawText: string,
  expectedStudentId: string,
  context: {
    courseCode: string;
    courseName: string;
    componentName: string;
    academicYear?: string;
    semester?: string;
  },
): AssessmentDetailView {
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.length > 2_000_000) {
    throw new Error('The selected assessment detail file is empty or exceeds the 2 MB limit.');
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed: unknown = JSON.parse(trimmed);
    const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    if (!obj) throw new Error('Invalid assessment detail JSON structure.');
    if (
      typeof obj.studentId === 'string' &&
      obj.studentId.trim() &&
      obj.studentId.trim() !== expectedStudentId
    ) {
      throw new Error('This assessment detail file belongs to a different student ID.');
    }
    const detail = normalizeImportedDetailObject(obj, context);
    if (!detail) {
      throw new Error('Assessment detail JSON did not contain recognizable marks or question fields.');
    }
    return detail;
  }

  if (typeof DOMParser === 'undefined') {
    throw new Error('HTML assessment detail parsing requires a browser document parser.');
  }

  const doc = new DOMParser().parseFromString(trimmed, 'text/html');
  const kvPairs: Array<{ label: string; value: string }> = [];

  for (const tbl of [...doc.querySelectorAll('table')]) {
    const rows = [...tbl.querySelectorAll(':scope > tbody > tr, :scope > tr')];
    for (const tr of rows) {
      const ths = [...tr.children].filter((el) => el.tagName === 'TH');
      const tds = [...tr.children].filter((el) => el.tagName === 'TD');
      if (ths.length === 1 && tds.length === 1) {
        kvPairs.push({
          label: cleanMarksText(ths[0].textContent),
          value: cleanMarksText(tds[0].textContent),
        });
      }
    }
  }
  for (const dt of [...doc.querySelectorAll('dt')]) {
    const dd = dt.nextElementSibling;
    if (dd && dd.tagName === 'DD') {
      kvPairs.push({
        label: cleanMarksText(dt.textContent),
        value: cleanMarksText(dd.textContent),
      });
    }
  }

  const tables = [...doc.querySelectorAll('table')].map((tbl) => {
    const headerRow =
      tbl.querySelector('thead tr:last-child') ||
      ([...tbl.querySelectorAll('tr')].find((r) => r.querySelectorAll('th').length >= 2) ?? null);
    const headers = headerRow
      ? [...headerRow.children].map((el) => cleanMarksText(el.textContent))
      : [];
    const bodyRows = [...tbl.querySelectorAll(':scope > tbody > tr, :scope > tr')]
      .filter((r) => r !== headerRow && !r.closest('thead'))
      .map((r) => ({
        cells: [...r.children]
          .filter((el) => el.tagName === 'TD' || el.tagName === 'TH')
          .map((c) => cleanMarksText(c.textContent)),
        isFooterLike: r.closest('tfoot') !== null,
      }));
    const footRows = [...tbl.querySelectorAll(':scope > tfoot > tr')].map((r) => ({
      cells: [...r.children]
        .filter((el) => el.tagName === 'TD' || el.tagName === 'TH')
        .map((c) => cleanMarksText(c.textContent)),
      isFooterLike: true,
    }));
    return { headers, rows: [...bodyRows, ...footRows] };
  });

  const extracted = extractAssessmentDetailFromTables({
    kvPairs,
    tables,
    bodyText: cleanMarksText(doc.body?.textContent),
    context: {
      ...context,
      source: 'imported-report',
      upstreamVerified: false,
    },
  });

  if (
    extracted.detectedStudentId &&
    extracted.detectedStudentId !== expectedStudentId
  ) {
    throw new Error('This assessment detail HTML belongs to a different student ID.');
  }
  if (!extracted.matched || !extracted.detail) {
    throw new Error('Could not find question-wise marks, Total Marks, Max Marks, or Remarks in that HTML file.');
  }
  return extracted.detail;
}
