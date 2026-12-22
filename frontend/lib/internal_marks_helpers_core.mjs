const MISSING_MARK_RE = /^(?:-1|-2|a|ab|absent|-|—|–|na|n\/a|nil|none|unpublished|not\s*published|not\s*entered|pending|awaited|)$/i;
const ERP_PENDING_MARKER_RE = /^(?:-1|-2|a|pending|awaited|in\s*progress|processing)$/i;

export function cleanMarksText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

export function isMidTermDescriptiveComponent(componentName) {
  return /^mid[-\s]*term\s+examination\s*\(\s*descriptive\s*\)$/i.test(
    cleanMarksText(componentName),
  );
}

export function normalizeMarksSemester(value) {
  const cleaned = cleanMarksText(value);
  if (!cleaned) return '';
  if (/^odd(?:\s+sem(?:ester)?)?$/i.test(cleaned)) return 'Odd Sem';
  if (/^even(?:\s+sem(?:ester)?)?$/i.test(cleaned)) return 'Even Sem';
  if (/^term\s*[-_ ]?3$/i.test(cleaned) || /^summer\s*term$/i.test(cleaned)) return 'Term3';
  return cleaned;
}

/**
 * Parse official weightage without inventing units or confusing "-" / empty with 0.
 */
export function parseWeightageValue(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 && raw <= 10_000
      ? { weightage: raw, weightageRaw: String(raw) }
      : { weightage: null, weightageRaw: null };
  }
  const text = cleanMarksText(raw);
  if (!text || MISSING_MARK_RE.test(text)) {
    return { weightage: null, weightageRaw: null };
  }
  const numeric = parseOptionalMarkNumber(text);
  return {
    weightage: numeric,
    weightageRaw: text,
  };
}

export function formatWeightageLabel(weightage, weightageRaw) {
  const raw = cleanMarksText(weightageRaw);
  if (raw) return raw;
  if (typeof weightage === 'number' && Number.isFinite(weightage)) {
    return Number.isInteger(weightage) ? String(weightage) : weightage.toFixed(2).replace(/\.?0+$/, '');
  }
  return '';
}

/**
 * Strictly parse numeric mark tokens without confusing explicit 0 with missing/unpublished marks.
 */
export function parseOptionalMarkNumber(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 && raw <= 10_000 ? raw : null;
  }
  const text = cleanMarksText(raw);
  if (!text || MISSING_MARK_RE.test(text)) return null;
  const cleaned = text.replace(/%$/, '').trim();
  if (!/^\d+(?:\.\d{1,3})?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0 || num > 10_000) return null;
  return num;
}

const NOT_PUBLISHED_BANNER_RE =
  /marks?\s*(?:are\s*)?(?:not\s*(?:yet\s*)?published|not\s*declared|pending|awaited)|results?\s*(?:not\s*(?:yet\s*)?published|awaited)/i;

export function normalizeDetailFieldKey(rawHeader) {
  const h = cleanMarksText(rawHeader)
    .toLowerCase()
    .replace(/[*:#().]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!h) return '';
  if (/^(?:sl\s*no|s\s*no|sno|serial\s*no|serial\s*number)$/.test(h)) return 'serial';
  if (/^(?:university\s*id|student\s*(?:university\s*|uni\s*)?id|student\s*uniid|uniid|id\s*no|reg\s*no|registration\s*no)$/.test(h)) {
    return 'studentId';
  }
  if (/^(?:course\s*code|coursecode|subject\s*code|code)$/.test(h)) return 'courseCode';
  if (/^(?:course\s*desc|coursedesc|course\s*description|course\s*name|subject\s*name|course\s*title|subject)$/.test(h)) {
    return 'courseName';
  }
  if (/^(?:academic\s*year|reg\s*academic\s*year|year)$/.test(h)) return 'academicYear';
  if (/^(?:sem|semester|reg\s*semester|reg\s*sem)$/.test(h)) return 'semester';
  if (/^(?:component\s*name|evaluation\s*component|assessment\s*component|assessment\s*name|assessment\s*type|component|assessment)$/.test(h)) {
    return 'componentName';
  }
  if (/^(?:remarks?|comments?|faculty\s*remarks?|evaluation\s*remarks?)$/.test(h)) return 'remarks';
  if (/^(?:max\s*marks?|maximum\s*marks?|out\s*of|max\s*score)$/.test(h)) return 'maximumMarks';
  if (/^(?:weighted\s*marks?)$/.test(h)) return 'weightedMarks';
  if (/^(?:weight|weightage|weight\s*age|weightage\s*marks?|weight\s*%|weightage\s*%)$/.test(h)) {
    return 'weightage';
  }
  if (/^(?:total\s*marks?|grand\s*total|secured\s*total|total\s*obtained|total\s*score|total)$/.test(h)) {
    return 'totalMarks';
  }
  if (/^(?:obtained\s*marks?|marks?\s*obtained|scored\s*marks?|secured\s*marks?|awarded\s*marks?|question\s*marks?|marks?|score)$/.test(h)) {
    return 'obtainedMarks';
  }
  if (/^(?:q\s*no|qno|question\s*no|question\s*number|question\s*label|question|part|sub\s*question|section|rubric|criteria|item)$/.test(h)) {
    return 'questionLabel';
  }
  if (/^(?:co|co\s*no|course\s*outcome|outcomes?)$/.test(h)) return 'courseOutcome';
  if (/^(?:status|publication\s*status|publish\s*status|result\s*status|eval\s*status)$/.test(h)) {
    return 'publicationStatus';
  }
  return h;
}

export function parseQuestionColumnHeader(rawHeader) {
  const cleaned = cleanMarksText(rawHeader);
  if (!cleaned) return null;
  const known = normalizeDetailFieldKey(cleaned);
  if (
    [
      'serial',
      'studentId',
      'courseCode',
      'courseName',
      'academicYear',
      'semester',
      'componentName',
      'remarks',
      'maximumMarks',
      'weightage',
      'weightedMarks',
      'totalMarks',
      'obtainedMarks',
      'questionLabel',
      'courseOutcome',
      'publicationStatus',
    ].includes(known)
  ) {
    return null;
  }

  // Matches QP headers ("14", "Q1", "Q1(a)", "1 A", "1-A", "Part A (15)") and Formative CO columns ("Co1".."Co6")
  const qMatch = cleaned.match(
    /^(?:(?:q(?:ues(?:tion)?)?\.?\s*[-_]?\s*\d+(?:\s*[-_.]?\s*[a-z]{1,2})?)|(?:part|sec(?:tion)?)\s*[-_]?\s*[a-z0-9]+|co\s*[-_]?\s*\d{1,2}|\d+(?:\s*[-_.]?\s*[a-z]{1,2})?|\d+\s*\([a-z0-9]+\))(?:\s*(?:\(|\[|\/)?\s*(?:max\s*[:=]?\s*)?(\d+(?:\.\d{1,2})?)\s*(?:\)|\])?)?(?:\s*(?:\(|\[)?(CO\s*\d+)(?:\)|\])?)?$/i,
  );
  if (!qMatch) return null;

  let questionLabel = cleaned;
  let maximumMarks = null;
  let courseOutcome = null;

  const coMatch = cleaned.match(/\b(CO\s*[-_]?\s*\d+)\b/i);
  if (coMatch) {
    courseOutcome = coMatch[1].toUpperCase().replace(/[\s_-]+/g, '');
  }

  const maxBracket = cleaned.match(/(?:\(|\[|\/)\s*(?:max(?:\s*marks?)?\s*[:=]?\s*)?(\d+(?:\.\d{1,2})?)\s*(?:\)|\])?\s*$/i);
  if (maxBracket) {
    const parsedMax = parseOptionalMarkNumber(maxBracket[1]);
    if (parsedMax !== null) {
      maximumMarks = parsedMax;
      questionLabel = cleanMarksText(cleaned.slice(0, cleaned.length - maxBracket[0].length)) || cleaned;
    }
  }

  return {
    questionLabel,
    maximumMarks,
    courseOutcome,
  };
}

function parseCellMarkAndStatus(rawValue, fallbackMax = null) {
  const text = cleanMarksText(rawValue);
  if (!text || MISSING_MARK_RE.test(text)) {
    const st = normalizePublicationStatus(text, null);
    return {
      obtainedMarks: null,
      maximumMarks: fallbackMax,
      publicationStatus: st.status,
      rawStatus: st.rawStatus,
    };
  }
  const slashMatch = text.match(/^(\d+(?:\.\d{1,3})?)\s*\/\s*(\d+(?:\.\d{1,3})?)$/);
  if (slashMatch) {
    const obt = parseOptionalMarkNumber(slashMatch[1]);
    const max = parseOptionalMarkNumber(slashMatch[2]);
    const st = normalizePublicationStatus('', obt);
    return {
      obtainedMarks: obt,
      maximumMarks: max !== null ? max : fallbackMax,
      publicationStatus: st.status,
      rawStatus: st.rawStatus,
    };
  }
  const obt = parseOptionalMarkNumber(text);
  const st = normalizePublicationStatus(obt === null ? text : '', obt);
  return {
    obtainedMarks: obt,
    maximumMarks: fallbackMax,
    publicationStatus: st.status,
    rawStatus: st.rawStatus,
  };
}

/**
 * Extract structured assessment detail fields (Coursecode, Coursedesc, Remarks, Question-wise marks,
 * Max Marks, Weight, Total Marks, plus dynamic metadata/columns) from pre-extracted tables & KV pairs.
 */
export function extractAssessmentDetailFromTables({
  kvPairs = [],
  tables = [],
  bodyText = '',
  context = {},
}) {
  let detectedStudentId = null;
  let courseCode = cleanMarksText(context.courseCode).toUpperCase();
  let courseName = cleanMarksText(context.courseName);
  let componentName = cleanMarksText(context.componentName);
  let academicYear = cleanMarksText(context.academicYear) || null;
  let semester = normalizeMarksSemester(context.semester) || null;
  let remarks = null;
  let explicitObtained = null;
  let explicitMaximum = null;
  let weightage = null;
  let weightageRaw = null;
  let weightedMarks = null;
  let sawPendingMarker = false;
  const metadata = [];
  const seenMeta = new Set();

  function addMeta(label, value) {
    const k = cleanMarksText(label);
    const v = cleanMarksText(value);
    if (!k || !v || seenMeta.has(k.toLowerCase())) return;
    seenMeta.add(k.toLowerCase());
    metadata.push({ label: k, value: v });
  }

  for (const pair of kvPairs) {
    const label = cleanMarksText(pair?.label);
    const value = cleanMarksText(pair?.value);
    if (!label || !value) continue;
    const key = normalizeDetailFieldKey(label);
    if (key === 'studentId') {
      detectedStudentId = detectedStudentId || value;
    } else if (key === 'courseCode') {
      if (!courseCode) courseCode = value.toUpperCase();
    } else if (key === 'courseName') {
      if (!courseName) courseName = value;
    } else if (key === 'componentName') {
      if (!componentName) componentName = value;
    } else if (key === 'academicYear') {
      if (!academicYear) academicYear = value;
    } else if (key === 'semester') {
      if (!semester) semester = normalizeMarksSemester(value) || value;
    } else if (key === 'remarks') {
      if (!MISSING_MARK_RE.test(value)) remarks = value;
    } else if (key === 'totalMarks' || key === 'obtainedMarks') {
      const parsed = parseCellMarkAndStatus(value);
      if (parsed.obtainedMarks !== null) explicitObtained = parsed.obtainedMarks;
      else if (ERP_PENDING_MARKER_RE.test(value)) sawPendingMarker = true;
      if (parsed.maximumMarks !== null && explicitMaximum === null) explicitMaximum = parsed.maximumMarks;
    } else if (key === 'maximumMarks') {
      const maxVal = parseOptionalMarkNumber(value);
      if (maxVal !== null) explicitMaximum = maxVal;
      else if (ERP_PENDING_MARKER_RE.test(value)) sawPendingMarker = true;
    } else if (key === 'weightedMarks') {
      const wmVal = parseOptionalMarkNumber(value);
      if (wmVal !== null) weightedMarks = wmVal;
      else if (ERP_PENDING_MARKER_RE.test(value)) sawPendingMarker = true;
    } else if (key === 'weightage') {
      const w = parseWeightageValue(value);
      if (w.weightage !== null || w.weightageRaw) {
        weightage = w.weightage;
        weightageRaw = w.weightageRaw;
      }
    } else {
      addMeta(label, value);
    }
  }

  let matchedStructure = false;
  let questions = [];

  for (const tbl of tables) {
    const rawHeaders = Array.isArray(tbl.headers) ? tbl.headers.map((h) => cleanMarksText(h)) : [];
    const normHeaders = rawHeaders.map((h) => normalizeDetailFieldKey(h));
    const questionCols = rawHeaders
      .map((h, idx) => ({ idx, raw: h, parsed: parseQuestionColumnHeader(h) }))
      .filter((entry) => entry.parsed !== null);

    const hasCourseCols = normHeaders.includes('courseCode') || normHeaders.includes('courseName');
    const hasSummaryCols =
      normHeaders.includes('totalMarks') ||
      normHeaders.includes('obtainedMarks') ||
      normHeaders.includes('maximumMarks') ||
      normHeaders.includes('weightage') ||
      normHeaders.includes('remarks');

    const hasMarksSummaryTable =
      !normHeaders.includes('questionLabel') &&
      (normHeaders.includes('totalMarks') || normHeaders.includes('obtainedMarks')) &&
      (normHeaders.includes('maximumMarks') ||
        normHeaders.includes('componentName') ||
        normHeaders.includes('weightage') ||
        normHeaders.includes('remarks'));

    // Shape B: Horizontal / Matrix table (Coursecode | Coursedesc | Q1 | ... | Total Marks | Max Marks | Weight | Remarks)
    if (
      questionCols.length > 0 ||
      hasMarksSummaryTable ||
      (hasCourseCols && hasSummaryCols && !normHeaders.includes('questionLabel'))
    ) {
      matchedStructure = true;
      const rows = Array.isArray(tbl.rows) ? tbl.rows : [];
      let subHeaderMaxRow = Array.isArray(tbl.subHeaders) ? tbl.subHeaders : null;
      let dataRows = rows;

      if (!subHeaderMaxRow && rows.length > 1) {
        const firstCells = rows[0].cells || [];
        const firstRowHint = firstCells.slice(0, 3).map((c) => cleanMarksText(c).toLowerCase()).join(' ');
        if (/max(?:\s*marks?)?|out\s*of/.test(firstRowHint)) {
          subHeaderMaxRow = firstCells;
          dataRows = rows.slice(1);
        }
      }

      const codeIdx = normHeaders.indexOf('courseCode');
      const nameIdx = normHeaders.indexOf('courseName');
      const sidIdx = normHeaders.indexOf('studentId');
      const remIdx = normHeaders.indexOf('remarks');
      const totIdx =
        normHeaders.indexOf('totalMarks') >= 0
          ? normHeaders.indexOf('totalMarks')
          : normHeaders.indexOf('obtainedMarks');
      const maxIdx = normHeaders.indexOf('maximumMarks');
      const wtIdx = normHeaders.indexOf('weightage');
      const wmIdx = normHeaders.indexOf('weightedMarks');
      const yearIdx = normHeaders.indexOf('academicYear');
      const semIdx = normHeaders.indexOf('semester');
      const compIdx = normHeaders.indexOf('componentName');

      const targetRow =
        dataRows.find((r) => {
          const cells = r.cells || [];
          if (codeIdx >= 0 && courseCode) {
            return cleanMarksText(cells[codeIdx]).toUpperCase() === courseCode;
          }
          return cells.some((c) => cleanMarksText(c));
        }) || dataRows[0];

      if (targetRow) {
        const cells = targetRow.cells || [];
        if (sidIdx >= 0 && cleanMarksText(cells[sidIdx])) {
          detectedStudentId = detectedStudentId || cleanMarksText(cells[sidIdx]);
        }
        if (codeIdx >= 0 && cleanMarksText(cells[codeIdx])) {
          courseCode = courseCode || cleanMarksText(cells[codeIdx]).toUpperCase();
        }
        if (nameIdx >= 0 && cleanMarksText(cells[nameIdx])) {
          courseName = courseName || cleanMarksText(cells[nameIdx]);
        }
        if (yearIdx >= 0 && cleanMarksText(cells[yearIdx])) {
          academicYear = academicYear || cleanMarksText(cells[yearIdx]);
        }
        if (semIdx >= 0 && cleanMarksText(cells[semIdx])) {
          semester = semester || normalizeMarksSemester(cells[semIdx]) || cleanMarksText(cells[semIdx]);
        }
        if (compIdx >= 0 && cleanMarksText(cells[compIdx])) {
          componentName = componentName || cleanMarksText(cells[compIdx]);
        }
        if (remIdx >= 0 && cleanMarksText(cells[remIdx]) && !MISSING_MARK_RE.test(cells[remIdx])) {
          remarks = cleanMarksText(cells[remIdx]);
        }
        if (totIdx >= 0 && cells[totIdx] !== undefined) {
          const rawTotalText = cleanMarksText(cells[totIdx]);
          const parsedTotal = parseCellMarkAndStatus(rawTotalText);
          if (parsedTotal.obtainedMarks !== null) explicitObtained = parsedTotal.obtainedMarks;
          else if (ERP_PENDING_MARKER_RE.test(rawTotalText)) sawPendingMarker = true;
          if (parsedTotal.maximumMarks !== null && explicitMaximum === null) {
            explicitMaximum = parsedTotal.maximumMarks;
          }
        }
        if (maxIdx >= 0 && cells[maxIdx] !== undefined) {
          const rawMaxText = cleanMarksText(cells[maxIdx]);
          const parsedMax = parseOptionalMarkNumber(rawMaxText);
          if (parsedMax !== null) explicitMaximum = parsedMax;
          else if (ERP_PENDING_MARKER_RE.test(rawMaxText)) sawPendingMarker = true;
        }
        if (wtIdx >= 0 && cells[wtIdx] !== undefined) {
          const w = parseWeightageValue(cells[wtIdx]);
          if (w.weightage !== null || w.weightageRaw) {
            weightage = w.weightage;
            weightageRaw = w.weightageRaw;
          }
        }
        if (wmIdx >= 0 && cells[wmIdx] !== undefined) {
          const rawWmText = cleanMarksText(cells[wmIdx]);
          const wmVal = parseOptionalMarkNumber(rawWmText);
          if (wmVal !== null) weightedMarks = wmVal;
          else if (ERP_PENDING_MARKER_RE.test(rawWmText)) sawPendingMarker = true;
        }

        const qList = [];
        for (const qCol of questionCols) {
          const subMax =
            subHeaderMaxRow && subHeaderMaxRow[qCol.idx] !== undefined
              ? parseOptionalMarkNumber(subHeaderMaxRow[qCol.idx])
              : null;
          const fallbackQMax = qCol.parsed.maximumMarks !== null ? qCol.parsed.maximumMarks : subMax;
          const cellParsed = parseCellMarkAndStatus(cells[qCol.idx] ?? '', fallbackQMax);
          qList.push({
            id: `q-${qList.length + 1}`,
            questionLabel: qCol.parsed.questionLabel,
            courseOutcome: qCol.parsed.courseOutcome || null,
            obtainedMarks: cellParsed.obtainedMarks,
            maximumMarks: cellParsed.maximumMarks,
            weightage: null,
            weightageRaw: null,
            remarks: null,
            publicationStatus: cellParsed.publicationStatus,
            rawStatus: cellParsed.rawStatus,
          });
        }
        if (qList.length > 0 && questions.length === 0) {
          questions = qList;
        }

        // Preserve any extra non-standard columns dynamically in metadata
        const knownColSet = new Set([
          'serial',
          'studentId',
          'courseCode',
          'courseName',
          'academicYear',
          'semester',
          'componentName',
          'remarks',
          'maximumMarks',
          'weightage',
          'weightedMarks',
          'totalMarks',
          'obtainedMarks',
        ]);
        const qIdxSet = new Set(questionCols.map((q) => q.idx));
        rawHeaders.forEach((rawH, idx) => {
          if (!rawH || qIdxSet.has(idx) || knownColSet.has(normHeaders[idx])) return;
          if (cells[idx]) addMeta(rawH, cells[idx]);
        });
      }
      continue;
    }

    // Shape A: Vertical Question-wise table (Question / Q.No | CO | Max Marks | Obtained Marks | Weight | Remarks | ...)
    const hasVerticalMarks =
      (normHeaders.includes('questionLabel') || normHeaders.includes('serial')) &&
      (normHeaders.includes('obtainedMarks') ||
        normHeaders.includes('totalMarks') ||
        normHeaders.includes('maximumMarks') ||
        normHeaders.includes('weightage'));

    if (hasVerticalMarks) {
      matchedStructure = true;
      const rows = Array.isArray(tbl.rows) ? tbl.rows : [];
      const qLabelIdx =
        normHeaders.indexOf('questionLabel') >= 0
          ? normHeaders.indexOf('questionLabel')
          : normHeaders.indexOf('serial');
      const obtIdx =
        normHeaders.indexOf('obtainedMarks') >= 0
          ? normHeaders.indexOf('obtainedMarks')
          : normHeaders.indexOf('totalMarks');
      const maxIdx = normHeaders.indexOf('maximumMarks');
      const wtIdx = normHeaders.indexOf('weightage');
      const remIdx = normHeaders.indexOf('remarks');
      const coIdx = normHeaders.indexOf('courseOutcome');
      const stIdx = normHeaders.indexOf('publicationStatus');
      const sidIdx = normHeaders.indexOf('studentId');

      const knownVertSet = new Set([
        'serial',
        'studentId',
        'courseCode',
        'courseName',
        'academicYear',
        'semester',
        'componentName',
        'questionLabel',
        'obtainedMarks',
        'totalMarks',
        'maximumMarks',
        'weightage',
        'remarks',
        'courseOutcome',
        'publicationStatus',
      ]);

      const parsedQuestions = [];
      for (const row of rows) {
        const cells = row.cells || [];
        if (!cells.length || cells.every((c) => !cleanMarksText(c))) continue;
        if (sidIdx >= 0 && cleanMarksText(cells[sidIdx])) {
          detectedStudentId = detectedStudentId || cleanMarksText(cells[sidIdx]);
        }
        const labelText = cleanMarksText(qLabelIdx >= 0 ? cells[qLabelIdx] : cells[0]);
        const isTotalRow =
          Boolean(row.isFooterLike) ||
          /^(?:grand\s*)?total(?:\s*marks)?$/i.test(labelText) ||
          cells.some((c, i) => i <= 1 && /^(?:grand\s*)?total(?:\s*marks)?$/i.test(cleanMarksText(c)));

        const cellMark = obtIdx >= 0 ? parseCellMarkAndStatus(cells[obtIdx]) : null;
        const rowMax = maxIdx >= 0 ? parseOptionalMarkNumber(cells[maxIdx]) : cellMark?.maximumMarks ?? null;
        const rowWt = wtIdx >= 0 ? parseWeightageValue(cells[wtIdx]) : { weightage: null, weightageRaw: null };
        const rowRem =
          remIdx >= 0 && cleanMarksText(cells[remIdx]) && !MISSING_MARK_RE.test(cells[remIdx])
            ? cleanMarksText(cells[remIdx])
            : null;

        if (isTotalRow) {
          if (cellMark && cellMark.obtainedMarks !== null) explicitObtained = cellMark.obtainedMarks;
          if (rowMax !== null) explicitMaximum = rowMax;
          if (rowWt.weightage !== null || rowWt.weightageRaw) {
            weightage = rowWt.weightage;
            weightageRaw = rowWt.weightageRaw;
          }
          if (rowRem && !remarks) remarks = rowRem;
          continue;
        }

        if (!labelText) continue;
        const explicitStatusRaw = stIdx >= 0 ? cleanMarksText(cells[stIdx]) : '';
        const obtVal = cellMark ? cellMark.obtainedMarks : null;
        const stNorm = normalizePublicationStatus(explicitStatusRaw || cellMark?.rawStatus || '', obtVal);

        const extraFields = [];
        rawHeaders.forEach((rawH, idx) => {
          if (!rawH || knownVertSet.has(normHeaders[idx])) return;
          const v = cleanMarksText(cells[idx]);
          if (v) extraFields.push({ label: rawH, value: v });
        });

        parsedQuestions.push({
          id: `q-${parsedQuestions.length + 1}`,
          questionLabel: labelText,
          courseOutcome: coIdx >= 0 ? cleanMarksText(cells[coIdx]) || null : null,
          obtainedMarks: obtVal,
          maximumMarks: rowMax,
          weightage: rowWt.weightage,
          weightageRaw: rowWt.weightageRaw,
          remarks: rowRem,
          publicationStatus: stNorm.status,
          rawStatus: stNorm.rawStatus,
          ...(extraFields.length > 0 ? { extraFields } : {}),
        });
      }
      if (parsedQuestions.length > 0 && questions.length === 0) {
        questions = parsedQuestions;
      }
    }
  }

  const allQuestionsScored =
    questions.length > 0 && questions.every((q) => q.obtainedMarks !== null);
  const allQuestionsHaveMax =
    questions.length > 0 && questions.every((q) => q.maximumMarks !== null && q.maximumMarks > 0);
  const hasPositiveQuestionMark = questions.some(
    (q) => q.obtainedMarks !== null && q.obtainedMarks > 0,
  );
  const validQuestionMarks = questions.filter((q) => q.obtainedMarks !== null);
  const hasValidQuestionMarks = validQuestionMarks.length > 0;
  const resolvedComponentName = componentName || cleanMarksText(context.componentName);
  const isMidTermDescriptive = isMidTermDescriptiveComponent(resolvedComponentName);

  // Match ERP behavior: Total=0 & Weighted=0 while outcome/question parts > 0 means ERP hasn't totaled yet.
  const isUnaggregatedZeroTotal =
    explicitObtained === 0 &&
    (weightedMarks === 0 || weightedMarks === null) &&
    hasPositiveQuestionMark;

  const officialObtainedUnavailable = explicitObtained === null || isUnaggregatedZeroTotal;
  const useMidTermDescriptiveProvisional =
    isMidTermDescriptive && officialObtainedUnavailable && hasValidQuestionMarks;

  const obtainedMarks =
    useMidTermDescriptiveProvisional
      ? roundTwo(validQuestionMarks.reduce((acc, q) => acc + q.obtainedMarks, 0))
      : isUnaggregatedZeroTotal
        ? null
        : explicitObtained !== null
          ? explicitObtained
          : allQuestionsScored && allQuestionsHaveMax
            ? roundTwo(questions.reduce((acc, q) => acc + q.obtainedMarks, 0))
            : null;

  const maximumMarks =
    useMidTermDescriptiveProvisional
      ? null
      : explicitMaximum !== null
        ? (explicitMaximum > 0 ? explicitMaximum : null)
        : allQuestionsHaveMax
          ? roundTwo(questions.reduce((acc, q) => acc + q.maximumMarks, 0))
          : null;

  const hasPublishedQuestion = questions.some((q) => q.obtainedMarks !== null);
  const hasExplicitNotPublishedBanner = NOT_PUBLISHED_BANNER_RE.test(bodyText);

  if (!matchedStructure && explicitObtained === null && !hasExplicitNotPublishedBanner) {
    return { matched: false, detectedStudentId };
  }

  let detailState = 'available';
  let statusMessage = null;
  let isProvisional = false;
  if (useMidTermDescriptiveProvisional) {
    detailState = 'available';
    isProvisional = true;
  } else if (isUnaggregatedZeroTotal || (obtainedMarks === null && sawPendingMarker && !hasExplicitNotPublishedBanner)) {
    detailState = 'pending';
    statusMessage = 'Pending calculation by ERP.';
  } else if (
    obtainedMarks === null &&
    !hasPublishedQuestion &&
    (hasExplicitNotPublishedBanner ||
      questions.length > 0 ||
      explicitMaximum !== null ||
      weightage !== null ||
      weightageRaw !== null ||
      remarks !== null)
  ) {
    detailState = 'not_published';
    statusMessage = 'Assessment marks have not yet been published.';
  } else if (obtainedMarks === null && !hasPublishedQuestion && questions.length === 0) {
    return { matched: false, detectedStudentId };
  }

  return {
    matched: true,
    detectedStudentId,
    detail: {
      source: context.source === 'imported-report' ? 'imported-report' : 'erp',
      upstreamVerified: context.upstreamVerified !== undefined ? Boolean(context.upstreamVerified) : context.source !== 'imported-report',
      detailState,
      isProvisional,
      courseCode: courseCode || cleanMarksText(context.courseCode).toUpperCase(),
      courseName: courseName || cleanMarksText(context.courseName),
      componentName: resolvedComponentName,
      academicYear,
      semester,
      obtainedMarks,
      maximumMarks,
      weightage,
      weightageRaw,
      remarks,
      questions,
      ...(metadata.length > 0 ? { metadata } : {}),
      ...(statusMessage ? { statusMessage } : {}),
    },
  };
}

/**
 * Normalize explicit publication status while keeping 0 marks distinguishable from unpublished assessments.
 */
export function normalizePublicationStatus(rawStatus, obtainedMarks) {
  const raw = cleanMarksText(rawStatus);
  if (/^(?:unpublished|not\s*published|not\s*entered|not\s*declared|draft)$/i.test(raw)) {
    return { status: 'unpublished', rawStatus: raw };
  }
  if (/^(?:pending|awaited|in\s*progress|processing|-1|-2|a)$/i.test(raw)) {
    return { status: 'pending', rawStatus: raw === '-1' || raw === '-2' || raw === 'A' ? 'Pending' : raw };
  }
  if (/^(?:published|declared|released|evaluated|graded|completed)$/i.test(raw)) {
    return { status: 'published', rawStatus: raw };
  }
  if (obtainedMarks !== null) {
    return { status: 'published', rawStatus: raw || null };
  }
  if (!raw || MISSING_MARK_RE.test(raw)) {
    return { status: 'unavailable', rawStatus: raw || null };
  }
  return { status: 'unknown', rawStatus: raw };
}

/**
 * Parse inline evaluation component strings such as:
 * - "Mid-Term Examination (Descriptive)"
 * - "Mid-Term Examination (Descriptive): 18.5 / 25"
 * - "Home Assignment and Textbook [CO1] - 0 / 10"
 * - "MOOCs Evaluation (Certificate + Test) (Not Published)"
 */
export function parseComponentEntryText(rawText, index = 0, courseId = 'c') {
  let working = cleanMarksText(rawText);
  if (!working) return null;

  let courseOutcome = null;
  const coMatch = working.match(/(?:\(|\[|\b)(CO\s*\d+(?:\s*,\s*CO\s*\d+)*)(?:\)|\])?/i);
  if (coMatch && coMatch[1]) {
    courseOutcome = cleanMarksText(coMatch[1].toUpperCase().replace(/\s+/g, ''));
  }

  let explicitStatus = '';
  const statusSuffix = working.match(/(?:\(|-\s*|:\s*)(Not\s*Published|Unpublished|Pending|Awaited|Published|Declared)\)?$/i);
  if (statusSuffix) {
    explicitStatus = statusSuffix[1];
    working = cleanMarksText(working.slice(0, working.length - statusSuffix[0].length));
  }

  let obtainedMarks = null;
  let maximumMarks = null;
  const ratioSuffix = working.match(/(?::|-|–|\(|\[)?\s*(\d+(?:\.\d{1,2})?)\s*\/\s*(\d+(?:\.\d{1,2})?)\s*(?:\)|\])?$/);
  if (ratioSuffix) {
    obtainedMarks = parseOptionalMarkNumber(ratioSuffix[1]);
    maximumMarks = parseOptionalMarkNumber(ratioSuffix[2]);
    working = cleanMarksText(working.slice(0, working.length - ratioSuffix[0].length));
  }

  const componentName = cleanMarksText(working.replace(/[:\-–\s]+$/, '')) || cleanMarksText(rawText);
  if (!componentName) return null;

  const normalizedStatus = normalizePublicationStatus(explicitStatus, obtainedMarks);
  return {
    id: `${courseId}-comp-${index + 1}`,
    componentName,
    assessmentName: null,
    courseOutcome,
    obtainedMarks,
    maximumMarks,
    weightage: null,
    publicationStatus: normalizedStatus.status,
    rawStatus: normalizedStatus.rawStatus,
  };
}

function roundTwo(value) {
  return Math.round(value * 100) / 100;
}

/**
 * Compute course-level totals strictly when scored components include valid maximumMarks > 0.
 * Never invents missing maximum marks or weights.
 */
export function computeCourseMarksMetrics(course) {
  const components = Array.isArray(course?.evaluationComponents) ? course.evaluationComponents : [];
  const totalComponents = components.length;
  let publishedCount = 0;
  let unpublishedCount = 0;
  let unavailableCount = 0;
  let provisionalCount = 0;
  let visibleScoresCount = 0;
  let scoredCount = 0;
  let obtainedSum = 0;
  let maxSum = 0;
  let hasMissingMaxMarks = false;

  for (const comp of components) {
    if (comp.obtainedMarks !== null) {
      visibleScoresCount += 1;
    }
    if (comp.isProvisional) {
      provisionalCount += 1;
      continue;
    }
    const isPublished = comp.publicationStatus === 'published' || comp.obtainedMarks !== null;
    if (isPublished) {
      publishedCount += 1;
    } else if (comp.publicationStatus === 'unpublished' || comp.publicationStatus === 'pending') {
      unpublishedCount += 1;
    } else {
      unavailableCount += 1;
    }

    if (comp.obtainedMarks !== null) {
      scoredCount += 1;
      if (comp.maximumMarks !== null && comp.maximumMarks > 0) {
        obtainedSum += comp.obtainedMarks;
        maxSum += comp.maximumMarks;
      } else {
        hasMissingMaxMarks = true;
      }
    }
  }

  const canCalculate = scoredCount > 0 && maxSum > 0 && !hasMissingMaxMarks;
  return {
    totalComponents,
    publishedCount,
    unpublishedCount,
    unavailableCount,
    provisionalCount,
    visibleScoresCount,
    scoredCount,
    obtainedTotal: canCalculate ? roundTwo(obtainedSum) : null,
    maximumTotal: canCalculate ? roundTwo(maxSum) : null,
    percentage: canCalculate ? roundTwo((obtainedSum / maxSum) * 100) : null,
    hasMissingMaxMarks,
    isFullyPublished: totalComponents > 0 && publishedCount === totalComponents,
  };
}

/**
 * Aggregate dynamic summary dashboard statistics across courses.
 * Overall Percentage is calculable only when at least one course has calculable totals
 * and no scored component lacks maximumMarks.
 */
export function computeInternalMarksSummary(courses) {
  const list = Array.isArray(courses) ? courses : [];
  let totalComponents = 0;
  let publishedAssessments = 0;
  let unpublishedAssessments = 0;
  let unavailableAssessments = 0;
  let scoredComponentsCount = 0;
  let obtainedSum = 0;
  let maxSum = 0;
  let calculableSubjectsCount = 0;
  let hasMissingMaxMarks = false;

  for (const course of list) {
    const m = computeCourseMarksMetrics(course);
    totalComponents += m.totalComponents;
    publishedAssessments += m.publishedCount;
    unpublishedAssessments += m.unpublishedCount;
    unavailableAssessments += m.unavailableCount;
    scoredComponentsCount += m.scoredCount;
    if (m.hasMissingMaxMarks) hasMissingMaxMarks = true;
    if (m.percentage !== null && m.obtainedTotal !== null && m.maximumTotal !== null) {
      calculableSubjectsCount += 1;
      obtainedSum += m.obtainedTotal;
      maxSum += m.maximumTotal;
    }
  }

  const canCalculateOverall =
    calculableSubjectsCount > 0 && maxSum > 0 && !hasMissingMaxMarks;

  return {
    totalSubjects: list.length,
    totalComponents,
    publishedAssessments,
    unpublishedAssessments,
    unavailableAssessments,
    scoredComponentsCount,
    obtainedTotal: canCalculateOverall ? roundTwo(obtainedSum) : null,
    maximumTotal: canCalculateOverall ? roundTwo(maxSum) : null,
    overallPercentage: canCalculateOverall ? roundTwo((obtainedSum / maxSum) * 100) : null,
    calculableSubjectsCount,
    hasMissingMaxMarks,
  };
}

/**
 * Merge a verified on-demand or imported AssessmentDetailView into an EvaluationComponent
 * without inventing missing totals, max marks, or weights.
 */
export function mergeComponentWithDetail(component, detail) {
  if (!component || !detail) return component;
  const obtainedMarks =
    detail.obtainedMarks !== null && detail.obtainedMarks !== undefined
      ? detail.obtainedMarks
      : component.obtainedMarks;
  const maximumMarks =
    detail.maximumMarks !== null && detail.maximumMarks !== undefined
      ? detail.maximumMarks
      : component.maximumMarks;
  const weightage =
    detail.weightage !== null && detail.weightage !== undefined
      ? detail.weightage
      : component.weightage ?? null;
  const weightageRaw = detail.weightageRaw ?? component.weightageRaw ?? null;
  const remarks = detail.remarks ?? component.remarks ?? null;

  let publicationStatus = component.publicationStatus;
  let rawStatus = component.rawStatus ?? null;
  let detailStatus = 'loaded';
  let detailErrorCode = null;
  let isProvisional = false;

  if (detail.isProvisional) {
    isProvisional = true;
    detailStatus = 'loaded';
    publicationStatus = 'pending';
    rawStatus = null;
  } else if (detail.detailState === 'pending') {
    detailStatus = 'loaded';
    if (obtainedMarks === null) {
      publicationStatus = 'pending';
      rawStatus = detail.statusMessage || 'Pending';
    }
  } else if (detail.detailState === 'not_published') {
    detailStatus = 'not_published';
    if (obtainedMarks === null) {
      publicationStatus = 'unpublished';
      rawStatus = detail.statusMessage || rawStatus || 'Not Published';
    }
  } else if (detail.detailState === 'unavailable') {
    detailStatus = 'unavailable';
    detailErrorCode = detail.errorCode ?? null;
    if (obtainedMarks === null && publicationStatus !== 'unpublished' && publicationStatus !== 'pending') {
      publicationStatus = 'unavailable';
    }
  } else if (
    obtainedMarks !== null ||
    (Array.isArray(detail.questions) && detail.questions.some((q) => q.obtainedMarks !== null))
  ) {
    publicationStatus = 'published';
    const staleUnpublished =
      !rawStatus ||
      /^(?:unpublished|not\s*published|not\s*entered|not\s*declared|pending|awaited|draft)$/i.test(rawStatus);
    rawStatus = staleUnpublished ? 'Published' : rawStatus;
  }

  return {
    ...component,
    obtainedMarks,
    maximumMarks: isProvisional ? null : maximumMarks,
    isProvisional,
    weightage,
    weightageRaw,
    remarks,
    publicationStatus,
    rawStatus,
    detailStatus,
    detailErrorCode,
    detail,
  };
}

export function deriveReportState(courses, { confirmedEmpty = false, incomplete = false } = {}) {
  if (incomplete) return 'incomplete';
  if (!Array.isArray(courses) || courses.length === 0) {
    return confirmedEmpty ? 'empty' : 'empty';
  }
  let hasAnyComponent = false;
  let hasAnyPublished = false;
  let hasExplicitUnpublished = false;
  let hasNonUnpublishedEmpty = false;
  for (const course of courses) {
    const comps = Array.isArray(course.evaluationComponents) ? course.evaluationComponents : [];
    if (comps.length > 0) hasAnyComponent = true;
    for (const c of comps) {
      if (c.publicationStatus === 'published' || c.obtainedMarks !== null) {
        hasAnyPublished = true;
      } else if (c.publicationStatus === 'unpublished' || c.publicationStatus === 'pending') {
        hasExplicitUnpublished = true;
      } else {
        hasNonUnpublishedEmpty = true;
      }
    }
  }
  if (!hasAnyComponent) return 'no_components';
  if (!hasAnyPublished && hasExplicitUnpublished && !hasNonUnpublishedEmpty) return 'not_published';
  return 'available';
}

export function filterInternalMarksCourses(courses, filters) {
  const list = Array.isArray(courses) ? courses : [];
  const search = cleanMarksText(filters?.search).toLowerCase();
  const year = cleanMarksText(filters?.academicYear);
  const semester = cleanMarksText(filters?.semester);
  const componentName = cleanMarksText(filters?.componentName);
  const pubFilter = filters?.publicationFilter || 'all';

  return list
    .filter((course) => {
      if (year && year !== 'all' && cleanMarksText(course.academicYear) !== year) return false;
      if (semester && semester !== 'all' && normalizeMarksSemester(course.semester) !== normalizeMarksSemester(semester)) {
        return false;
      }
      if (search) {
        const hay = `${course.courseCode} ${course.courseName}`.toLowerCase();
        const inComp = (course.evaluationComponents || []).some((c) => {
          const base = `${c.componentName} ${c.assessmentName || ''} ${c.courseOutcome || ''} ${c.remarks || ''}`.toLowerCase();
          if (base.includes(search)) return true;
          const qs = c.detail?.questions || [];
          return qs.some((q) =>
            `${q.questionLabel} ${q.courseOutcome || ''} ${q.remarks || ''}`.toLowerCase().includes(search),
          );
        });
        if (!hay.includes(search) && !inComp) return false;
      }
      const comps = Array.isArray(course.evaluationComponents) ? course.evaluationComponents : [];
      if (componentName && componentName !== 'all') {
        if (!comps.some((c) => cleanMarksText(c.componentName) === componentName)) return false;
      }
      if (pubFilter === 'published') {
        if (!comps.some((c) => c.publicationStatus === 'published' || c.obtainedMarks !== null)) return false;
      } else if (pubFilter === 'unpublished') {
        if (!comps.some((c) => c.publicationStatus !== 'published' && c.obtainedMarks === null)) return false;
      }
      return true;
    })
    .map((course) => {
      if ((!componentName || componentName === 'all') && pubFilter === 'all') {
        return course;
      }
      const filteredComponents = (course.evaluationComponents || []).filter((c) => {
        if (componentName && componentName !== 'all' && cleanMarksText(c.componentName) !== componentName) {
          return false;
        }
        const isPub = c.publicationStatus === 'published' || c.obtainedMarks !== null;
        if (pubFilter === 'published') return isPub;
        if (pubFilter === 'unpublished') return !isPub;
        return true;
      });
      return {
        ...course,
        evaluationComponents: filteredComponents,
      };
    });
}

/**
 * Session-scoped bounded detail queue coordinator that executes every enqueued
 * component safely even when intermediate completions trigger React state updates.
 * Never marks items as started until a worker actually dequeues them.
 */
export function createDetailQueueCoordinator({
  concurrency = 2,
  getItemId = (item) => String(item?.component?.id ?? item?.id ?? ''),
  fetchItem,
  onStatsChange,
}) {
  const maxConcurrency = Math.max(1, Math.min(4, Number(concurrency) || 2));
  let epoch = 0;
  let activeWorkers = 0;
  let queuedTotal = 0;
  let startedCount = 0;
  let completedCount = 0;
  let failedCount = 0;
  let pending = [];
  const startedIds = new Set();
  const pendingIds = new Set();
  const controllers = new Set();

  function emitStats() {
    if (typeof onStatsChange === 'function') {
      onStatsChange({
        queued: queuedTotal,
        started: startedCount,
        completed: completedCount,
        failed: failedCount,
        pending: pending.length,
        activeWorkers,
      });
    }
  }

  async function pump(runEpoch) {
    while (activeWorkers < maxConcurrency && pending.length > 0 && runEpoch === epoch) {
      activeWorkers += 1;
      emitStats();
      void (async () => {
        try {
          while (runEpoch === epoch && pending.length > 0) {
            const item = pending.shift();
            if (!item) break;
            const id = getItemId(item);
            pendingIds.delete(id);
            if (!id || startedIds.has(id)) continue;

            startedIds.add(id);
            startedCount += 1;
            emitStats();

            const controller = new AbortController();
            controllers.add(controller);
            try {
              const ok = await fetchItem(item, controller.signal, () => runEpoch !== epoch);
              if (runEpoch === epoch && !controller.signal.aborted) {
                if (ok) completedCount += 1;
                else failedCount += 1;
              }
            } catch {
              if (runEpoch === epoch && !controller.signal.aborted) {
                failedCount += 1;
              }
            } finally {
              controllers.delete(controller);
              if (runEpoch === epoch) emitStats();
            }
          }
        } finally {
          activeWorkers = Math.max(0, activeWorkers - 1);
          if (runEpoch === epoch) {
            emitStats();
            if (pending.length > 0 && activeWorkers < maxConcurrency) {
              void pump(runEpoch);
            }
          }
        }
      })();
    }
  }

  return {
    enqueue(items) {
      if (!Array.isArray(items) || items.length === 0) return 0;
      let added = 0;
      for (const item of items) {
        const id = getItemId(item);
        if (!id || startedIds.has(id) || pendingIds.has(id)) continue;
        pendingIds.add(id);
        pending.push(item);
        queuedTotal += 1;
        added += 1;
      }
      if (added > 0) {
        emitStats();
        void pump(epoch);
      }
      return added;
    },
    allowRetry(itemId) {
      if (!itemId) return;
      startedIds.delete(itemId);
    },
    reset() {
      epoch += 1;
      for (const c of controllers) {
        try {
          c.abort();
        } catch {
          // ignore
        }
      }
      controllers.clear();
      pending = [];
      pendingIds.clear();
      startedIds.clear();
      activeWorkers = 0;
      queuedTotal = 0;
      startedCount = 0;
      completedCount = 0;
      failedCount = 0;
      emitStats();
    },
    getStats() {
      return {
        queued: queuedTotal,
        started: startedCount,
        completed: completedCount,
        failed: failedCount,
        pending: pending.length,
        activeWorkers,
      };
    },
  };
}
