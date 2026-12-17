import {
  cleanPaymentText,
  formatMinorCurrency,
  normalizeCurrencyCode,
  parseMoneyMinorUnits,
} from './payments_helpers_core.mjs';

const MISSING_AMOUNT_RE = /^(?:-|—|–|na|n\/a|nil|none|not\s*applicable|)$/i;

const SEM_PRIORITY = {
  'Summer Term': 3,
  Term3: 3,
  'Even Sem': 2,
  'Odd Sem': 1,
};

export const OVERALL_DUE_DEFINITIONS = [
  { key: 'semester', label: 'Semester Fee Due' },
  { key: 'hostel', label: 'Hostel Fee Due' },
  { key: 'transport', label: 'Transport Fee Due' },
  { key: 'reregistration', label: 'Reregistration Fee Due' },
  { key: 'betterment', label: 'Betterment Fee Due' },
  { key: 'certification', label: 'Certification Fee Due' },
  { key: 'detained', label: 'Detained Fee Due' },
  { key: 'fine', label: 'Fine Due' },
];

export function normalizeFeeText(value) {
  return cleanPaymentText(value);
}

export function normalizeFeeSemester(raw) {
  const cleaned = cleanPaymentText(raw);
  if (!cleaned) return '';
  if (/^odd(?:\s+sem(?:ester)?)?$/i.test(cleaned)) return 'Odd Sem';
  if (/^even(?:\s+sem(?:ester)?)?$/i.test(cleaned)) return 'Even Sem';
  if (/^term\s*[-_ ]?3$/i.test(cleaned) || /^summer\s*term$/i.test(cleaned)) return 'Summer Term';
  return cleaned;
}

/**
 * Strictly parse monetary amounts into integer minor units without turning "-" / blank into 0.
 * Explicit 0 / 0.00 returns 0 cleanly.
 */
export function parseFeeAmountMinor(raw) {
  if (typeof raw === 'number') {
    return parseMoneyMinorUnits(raw);
  }
  const cleaned = cleanPaymentText(raw);
  if (!cleaned || MISSING_AMOUNT_RE.test(cleaned)) {
    return null;
  }
  return parseMoneyMinorUnits(cleaned);
}

/**
 * Parse "To Pay List" in Fines table while preserving the full raw description list.
 */
export function parseFineToPayList(raw) {
  const text = cleanPaymentText(raw);
  if (!text || MISSING_AMOUNT_RE.test(text)) {
    return { toPayList: text || '—', toPayMinor: null };
  }
  const direct = parseFeeAmountMinor(text);
  if (direct !== null) {
    return { toPayList: text, toPayMinor: direct };
  }
  // Sum itemized amounts like "Late Fee: 500, Lab Fine: 250.50" in integer minor units.
  const parts = text.split(/[;,|\n+]+/);
  let totalMinor = 0;
  let foundCount = 0;
  for (const part of parts) {
    const colonIdx = part.lastIndexOf(':');
    const candidate = colonIdx >= 0 ? part.slice(colonIdx + 1) : part;
    const minor = parseFeeAmountMinor(candidate);
    if (minor !== null) {
      totalMinor += minor;
      foundCount += 1;
    } else {
      const trailingMatch = cleanPaymentText(part).match(/(?:₹|RS\.?|INR)?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*$/i);
      if (trailingMatch) {
        const trailingMinor = parseFeeAmountMinor(trailingMatch[1]);
        if (trailingMinor !== null) {
          totalMinor += trailingMinor;
          foundCount += 1;
        }
      }
    }
  }
  return {
    toPayList: text,
    toPayMinor: foundCount > 0 ? totalMinor : null,
  };
}

export function normalizeFeeHeader(raw) {
  return cleanPaymentText(raw)
    .toLowerCase()
    .replace(/[_.:/()-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchOverallDueCategory(rawLabel) {
  const norm = normalizeFeeHeader(rawLabel);
  if (!norm || /^(?:grand\s*)?total\b/.test(norm)) return null;
  if (/^sem(?:ester)?\s*(?:fee\s*)?(?:due|dues)?$/.test(norm)) return 'semester';
  if (/^hostel\s*(?:fee\s*)?(?:due|dues)?$/.test(norm)) return 'hostel';
  if (/^transport\s*(?:fee\s*)?(?:due|dues)?$/.test(norm)) return 'transport';
  if (/^re\s*-?\s*reg(?:istration)?\s*(?:fee\s*)?(?:due|dues)?$/.test(norm)) return 'reregistration';
  if (/^betterment\s*(?:fee\s*)?(?:due|dues)?$/.test(norm)) return 'betterment';
  if (/^certif(?:ication|icate)\s*(?:fee\s*)?(?:due|dues)?$/.test(norm)) return 'certification';
  if (/^detained\s*(?:fee\s*)?(?:due|dues)?$/.test(norm)) return 'detained';
  if (/^fines?\s*(?:fee\s*)?(?:due|dues)?$/.test(norm)) return 'fine';
  return null;
}

function classifyDetailHeader(rawHeader) {
  const h = normalizeFeeHeader(rawHeader);
  if (!h) return '';
  if (/^(?:#|sl no|s no|sno|serial no|serial number)$/.test(h)) return 'serial';
  if (/^(?:university id|student id|student university id|id no|reg no|registration no)$/.test(h)) {
    return 'studentId';
  }
  if (/^(?:academic year|reg academic year|acyear|yr)$/.test(h)) return 'academicYear';
  if (/^(?:year of study|study year|year|class year)$/.test(h)) return 'yearOfStudy';
  if (/^(?:sem|semester|reg sem|reg semester)$/.test(h)) return 'semester';
  if (/^total amount without concession$|^without concession$|^gross amount$/.test(h)) {
    return 'totalWithoutConcession';
  }
  if (/^total concession amount$|^concession amount$|^concession$/.test(h)) {
    return 'totalConcession';
  }
  if (/^campus name$|^campus$/.test(h)) return 'campusName';
  if (/^room type$/.test(h)) return 'roomType';
  if (/^room rent$/.test(h)) return 'roomRent';
  if (/^room registration fee$|^registration fee$/.test(h)) return 'roomRegistrationFee';
  if (/^electricity deposit$|^power deposit$/.test(h)) return 'electricityDeposit';
  if (/^mess fee$|^mess charges?$/.test(h)) return 'messFee';
  if (/^fee waiver$|^waiver amount$|^waiver$/.test(h)) return 'feeWaiver';
  if (/^to pay list$/.test(h)) return 'toPayList';
  if (/^to pay$|^payable$|^net payable$|^amount to pay$/.test(h)) return 'toPay';
  if (/^paid$|^amount paid$|^total paid$/.test(h)) return 'paid';
  if (/^due payment$|^due amount$|^balance due$|^due$|^pending due$/.test(h)) return 'due';
  if (/^receipt details?$|^receipt$|^receipt no$|^receipt info$/.test(h)) return 'receiptDetails';
  if (/^currency$/.test(h)) return 'currency';
  return h;
}

function isSummaryOrFooterRow(cells, isFooterLike = false) {
  if (isFooterLike) return true;
  if (!Array.isArray(cells) || cells.length === 0) return true;
  const firstTwo = cells.slice(0, 2).map((c) => cleanPaymentText(c).toLowerCase()).join(' ');
  return /^(?:grand\s*)?total(?:\s|$)|^overall\s*total\b/.test(firstTwo);
}

function sumOptionalMinor(values) {
  let sum = 0;
  let hasAny = false;
  for (const val of values) {
    if (typeof val === 'number' && Number.isSafeInteger(val)) {
      sum += val;
      hasAny = true;
    }
  }
  return hasAny ? sum : null;
}

export function extractFeeStructureFromParsedDocument({
  kvPairs = [],
  tables = [],
  bodyText = '',
  expectedStudentId = '',
  source = 'erp',
  upstreamVerified = true,
}) {
  let detectedStudentId = null;
  const overallDueMap = new Map();
  const semesterFees = [];
  const hostelFees = [];
  const transportFees = [];
  const fines = [];
  const currencies = new Set();

  function setOverallDue(key, dueMinor, currency = 'INR') {
    if (!key) return;
    if (dueMinor !== null) currencies.add(currency);
    if (!overallDueMap.has(key) || (overallDueMap.get(key).dueMinor === null && dueMinor !== null)) {
      overallDueMap.set(key, { key, dueMinor, currency });
    }
  }

  for (const pair of kvPairs) {
    const label = cleanPaymentText(pair?.label);
    const value = cleanPaymentText(pair?.value);
    if (!label) continue;
    const norm = normalizeFeeHeader(label);
    if (/^(?:university id|student id|student university id|reg no|registration no)$/.test(norm)) {
      detectedStudentId = detectedStudentId || value;
      continue;
    }
    const dueKey = matchOverallDueCategory(label);
    if (dueKey) {
      setOverallDue(dueKey, parseFeeAmountMinor(value));
    }
  }

  let matchedAnyTable = false;

  for (const tbl of tables) {
    const rawHeaders = Array.isArray(tbl.headers) ? tbl.headers : [];
    const normHeaders = rawHeaders.map((h) => classifyDetailHeader(h));
    const sectionHint = normalizeFeeHeader(tbl.sectionTitle || '');
    const rows = Array.isArray(tbl.rows) ? tbl.rows : [];

    const col = (name) => normHeaders.indexOf(name);
    const sidColIdx = col('studentId');

    // Check 1: Overall Dues table (either horizontal 8-col headers or vertical Category | Due rows)
    const overallCols = rawHeaders
      .map((h, idx) => ({ idx, key: matchOverallDueCategory(h) }))
      .filter((x) => x.key !== null);

    if (overallCols.length >= 2) {
      matchedAnyTable = true;
      for (const row of rows) {
        const cells = row.cells || [];
        if (!cells.length || cells.every((c) => !cleanPaymentText(c))) continue;
        if (sidColIdx >= 0 && cleanPaymentText(cells[sidColIdx])) {
          detectedStudentId = detectedStudentId || cleanPaymentText(cells[sidColIdx]);
        }
        for (const c of overallCols) {
          setOverallDue(c.key, parseFeeAmountMinor(cells[c.idx]));
        }
        break;
      }
      continue;
    }

    const rowDueMatches = rows.filter((r) => {
      const cells = r.cells || [];
      return cells.length >= 2 && matchOverallDueCategory(cells[0]) !== null;
    });
    if (
      rowDueMatches.length >= 2 ||
      (/overall\s*dues?|pending\s*dues?\s*summary/.test(sectionHint) && rowDueMatches.length >= 1)
    ) {
      matchedAnyTable = true;
      for (const r of rows) {
        const cells = r.cells || [];
        const normLabel = normalizeFeeHeader(cells[0]);
        if (/^(?:university id|student id|student university id|reg no|registration no)$/.test(normLabel)) {
          detectedStudentId = detectedStudentId || cleanPaymentText(cells[1]);
        }
        const key = matchOverallDueCategory(cells[0]);
        if (key) {
          setOverallDue(key, parseFeeAmountMinor(cells[1]));
        }
      }
      continue;
    }

    // Check 2: Category Detail Tables
    const hasStudentCol = sidColIdx >= 0;
    const hasHostelCols =
      col('campusName') >= 0 ||
      col('roomType') >= 0 ||
      col('roomRent') >= 0 ||
      col('roomRegistrationFee') >= 0 ||
      col('electricityDeposit') >= 0 ||
      col('messFee') >= 0 ||
      /\bhostel\b/.test(sectionHint);
    const hasFineCols = col('toPayList') >= 0 || /\bfines?\b/.test(sectionHint);
    const hasSemConcessionCols =
      col('totalWithoutConcession') >= 0 || col('totalConcession') >= 0;
    const hasTransportHint = /\btransport\b/.test(sectionHint);

    const hasAnyFeeCols =
      col('toPay') >= 0 ||
      col('toPayList') >= 0 ||
      col('paid') >= 0 ||
      col('due') >= 0 ||
      col('totalWithoutConcession') >= 0;

    if (!hasAnyFeeCols && !hasHostelCols) continue;
    matchedAnyTable = true;

    const category = hasHostelCols
      ? 'hostel'
      : hasFineCols
        ? 'fines'
        : hasTransportHint && !hasSemConcessionCols
          ? 'transport'
          : !hasSemConcessionCols && col('feeWaiver') >= 0 && /\btransport\b/.test(sectionHint)
            ? 'transport'
            : hasSemConcessionCols
              ? 'semester'
              : col('feeWaiver') >= 0
                ? 'transport'
                : /\bsemester\b/.test(sectionHint) || !hasTransportHint
                  ? 'semester'
                  : 'transport';

    for (const row of rows) {
      const cells = row.cells || [];
      if (!cells.length || cells.every((c) => !cleanPaymentText(c))) continue;
      if (isSummaryOrFooterRow(cells, row.isFooterLike)) continue;
      if (/no results found|no records found/i.test(cells.join(' '))) continue;

      if (hasStudentCol && cleanPaymentText(cells[col('studentId')])) {
        detectedStudentId = detectedStudentId || cleanPaymentText(cells[col('studentId')]);
      }

      const cellText = (name, fallback = '') => {
        const idx = col(name);
        return idx >= 0 && cells[idx] !== undefined ? cleanPaymentText(cells[idx]) || fallback : fallback;
      };
      const cellMinor = (name) => {
        const idx = col(name);
        return idx >= 0 && cells[idx] !== undefined ? parseFeeAmountMinor(cells[idx]) : null;
      };

      const academicYear = cellText('academicYear');
      const yearOfStudy = cellText('yearOfStudy');
      const semester = normalizeFeeSemester(cellText('semester'));
      const receiptDetails = cellText('receiptDetails', '—');
      const currency = normalizeCurrencyCode(cellText('currency', 'INR'));

      if (category === 'semester') {
        const rec = {
          id: `sem-${semesterFees.length + 1}`,
          academicYear,
          yearOfStudy,
          semester,
          totalWithoutConcessionMinor: cellMinor('totalWithoutConcession'),
          totalConcessionMinor: cellMinor('totalConcession'),
          toPayMinor: cellMinor('toPay'),
          paidMinor: cellMinor('paid'),
          dueMinor: cellMinor('due'),
          receiptDetails,
          currency,
        };
        if (
          rec.toPayMinor !== null ||
          rec.paidMinor !== null ||
          rec.dueMinor !== null ||
          rec.totalWithoutConcessionMinor !== null
        ) {
          currencies.add(currency);
        }
        semesterFees.push(rec);
      } else if (category === 'hostel') {
        const rec = {
          id: `hostel-${hostelFees.length + 1}`,
          academicYear,
          yearOfStudy,
          semester,
          campusName: cellText('campusName', '—'),
          roomType: cellText('roomType', '—'),
          roomRentMinor: cellMinor('roomRent'),
          roomRegistrationFeeMinor: cellMinor('roomRegistrationFee'),
          electricityDepositMinor: cellMinor('electricityDeposit'),
          messFeeMinor: cellMinor('messFee'),
          toPayMinor: cellMinor('toPay'),
          paidMinor: cellMinor('paid'),
          feeWaiverMinor: cellMinor('feeWaiver'),
          dueMinor: cellMinor('due'),
          receiptDetails,
          currency,
        };
        if (rec.toPayMinor !== null || rec.paidMinor !== null || rec.dueMinor !== null) {
          currencies.add(currency);
        }
        hostelFees.push(rec);
      } else if (category === 'transport') {
        const rec = {
          id: `transport-${transportFees.length + 1}`,
          academicYear,
          yearOfStudy,
          semester,
          toPayMinor: cellMinor('toPay'),
          paidMinor: cellMinor('paid'),
          feeWaiverMinor: cellMinor('feeWaiver'),
          dueMinor: cellMinor('due'),
          receiptDetails,
          currency,
        };
        if (rec.toPayMinor !== null || rec.paidMinor !== null || rec.dueMinor !== null) {
          currencies.add(currency);
        }
        transportFees.push(rec);
      } else if (category === 'fines') {
        const rawList = col('toPayList') >= 0 ? cellText('toPayList') : cellText('toPay');
        const parsedFine = parseFineToPayList(rawList);
        const rec = {
          id: `fine-${fines.length + 1}`,
          academicYear,
          yearOfStudy,
          semester,
          toPayList: parsedFine.toPayList,
          toPayMinor: parsedFine.toPayMinor,
          paidMinor: cellMinor('paid'),
          dueMinor: cellMinor('due'),
          receiptDetails,
          currency,
        };
        if (rec.toPayMinor !== null || rec.paidMinor !== null || rec.dueMinor !== null) {
          currencies.add(currency);
        }
        fines.push(rec);
      }
    }
  }

  if (expectedStudentId && detectedStudentId && detectedStudentId !== expectedStudentId) {
    return {
      matched: false,
      accountMismatch: true,
      detectedStudentId,
    };
  }

  const hasOverallDuesKv = overallDueMap.size > 0;
  const hasExplicitEmpty = /no results found|no records found|no fee structure found/i.test(bodyText);
  if (!matchedAnyTable && !hasOverallDuesKv && !hasExplicitEmpty) {
    return {
      matched: false,
      accountMismatch: false,
      detectedStudentId,
    };
  }

  const overallDues = OVERALL_DUE_DEFINITIONS.map((def) => {
    const found = overallDueMap.get(def.key);
    return {
      key: def.key,
      label: def.label,
      dueMinor: found ? found.dueMinor : null,
      currency: found ? found.currency : 'INR',
    };
  });

  const allRecords = [...semesterFees, ...hostelFees, ...transportFees, ...fines];
  const years = new Set();
  const semesters = new Set();
  for (const r of allRecords) {
    if (r.academicYear) years.add(r.academicYear);
    if (r.semester) semesters.add(r.semester);
  }

  const availableYears = [...years].sort((a, b) => b.localeCompare(a));
  const availableSemesters = [...semesters].sort(
    (a, b) => (SEM_PRIORITY[b] ?? 0) - (SEM_PRIORITY[a] ?? 0) || a.localeCompare(b),
  );

  const primaryCurrency = currencies.size > 0 ? [...currencies][0] : 'INR';
  const hasMultipleCurrencies = currencies.size > 1;
  const confirmedEmpty =
    allRecords.length === 0 && overallDues.every((d) => d.dueMinor === null);

  const baseReport = {
    source,
    upstreamVerified,
    confirmedEmpty,
    hasMultipleCurrencies,
    primaryCurrency,
    availableYears,
    availableSemesters,
    overallDues,
    semesterFees,
    hostelFees,
    transportFees,
    fines,
  };

  return {
    matched: true,
    accountMismatch: false,
    detectedStudentId,
    report: {
      ...baseReport,
      summary: computeFeeStructureSummary(baseReport),
    },
  };
}

export function filterFeeStructureReport(report, filters = {}) {
  const year = cleanPaymentText(filters.academicYear);
  const sem = normalizeFeeSemester(filters.semester);
  const matchesTerm = (rec) => {
    if (year && year !== 'all' && cleanPaymentText(rec.academicYear) !== year) return false;
    if (sem && sem !== 'all' && normalizeFeeSemester(rec.semester) !== sem) return false;
    return true;
  };
  return {
    semesterFees: (report?.semesterFees || []).filter(matchesTerm),
    hostelFees: (report?.hostelFees || []).filter(matchesTerm),
    transportFees: (report?.transportFees || []).filter(matchesTerm),
    fines: (report?.fines || []).filter(matchesTerm),
  };
}

/**
 * Compute Dashboard summary in exact integer minor units.
 * Prevents double counting between Overall Dues summary and detail tables,
 * and never infers dues from transaction history.
 */
export function computeFeeStructureSummary(report, filters = {}) {
  const yearFilter = cleanPaymentText(filters.academicYear || 'all');
  const semFilter = cleanPaymentText(filters.semester || 'all');
  const isFiltered =
    (yearFilter !== '' && yearFilter !== 'all') || (semFilter !== '' && semFilter !== 'all');

  const filtered = filterFeeStructureReport(report, filters);
  const detailRows = [
    ...filtered.semesterFees,
    ...filtered.hostelFees,
    ...filtered.transportFees,
    ...filtered.fines,
  ];

  const currencies = new Set();
  for (const r of detailRows) {
    if (r.currency) currencies.add(r.currency);
  }
  const overallDues = Array.isArray(report?.overallDues) ? report.overallDues : [];
  for (const d of overallDues) {
    if (d.dueMinor !== null && d.currency) currencies.add(d.currency);
  }

  const currency = currencies.size > 0 ? [...currencies][0] : report?.primaryCurrency || 'INR';
  const hasMixedCurrencies = currencies.size > 1;
  if (hasMixedCurrencies) {
    return {
      currency,
      hasMixedCurrencies: true,
      totalPayableMinor: null,
      totalPaidMinor: null,
      totalOutstandingMinor: null,
      totalConcessionMinor: null,
      outstandingSource: 'none',
    };
  }

  const totalPayableMinor = sumOptionalMinor(detailRows.map((r) => r.toPayMinor));
  const totalPaidMinor = sumOptionalMinor(detailRows.map((r) => r.paidMinor));
  const totalConcessionMinor = sumOptionalMinor([
    ...filtered.semesterFees.map((r) => r.totalConcessionMinor),
    ...filtered.hostelFees.map((r) => r.feeWaiverMinor),
    ...filtered.transportFees.map((r) => r.feeWaiverMinor),
  ]);

  const overallDueValues = overallDues.map((d) => d.dueMinor);
  const hasOverallDues = overallDueValues.some((v) => typeof v === 'number');

  let totalOutstandingMinor = null;
  let outstandingSource = 'none';

  if (!isFiltered && hasOverallDues) {
    totalOutstandingMinor = sumOptionalMinor(overallDueValues);
    outstandingSource = 'overall-dues';
  } else {
    const detailDueMinor = sumOptionalMinor(detailRows.map((r) => r.dueMinor));
    if (detailDueMinor !== null) {
      totalOutstandingMinor = detailDueMinor;
      outstandingSource = 'detail-tables';
    }
  }

  return {
    currency,
    hasMixedCurrencies: false,
    totalPayableMinor,
    totalPaidMinor,
    totalOutstandingMinor,
    totalConcessionMinor,
    outstandingSource,
  };
}

export function groupFeeRecordsByTerm(report, filters = {}) {
  const filtered = filterFeeStructureReport(report, filters);
  const map = new Map();

  function ensureGroup(rec) {
    const academicYear = cleanPaymentText(rec.academicYear) || 'Unspecified Year';
    const semester = normalizeFeeSemester(rec.semester) || 'Unspecified Semester';
    const yearOfStudy = cleanPaymentText(rec.yearOfStudy) || '';
    const key = `${academicYear}|${semester}`;
    let group = map.get(key);
    if (!group) {
      group = {
        key,
        academicYear,
        semester,
        yearOfStudy,
        semesterFees: [],
        hostelFees: [],
        transportFees: [],
        fines: [],
      };
      map.set(key, group);
    } else if (!group.yearOfStudy && yearOfStudy) {
      group.yearOfStudy = yearOfStudy;
    }
    return group;
  }

  for (const r of filtered.semesterFees) ensureGroup(r).semesterFees.push(r);
  for (const r of filtered.hostelFees) ensureGroup(r).hostelFees.push(r);
  for (const r of filtered.transportFees) ensureGroup(r).transportFees.push(r);
  for (const r of filtered.fines) ensureGroup(r).fines.push(r);

  return [...map.values()]
    .map((g) => {
      const combined = [...g.semesterFees, ...g.hostelFees, ...g.transportFees, ...g.fines];
      const toPayMinor = sumOptionalMinor(combined.map((r) => r.toPayMinor));
      const paidMinor = sumOptionalMinor(combined.map((r) => r.paidMinor));
      const dueMinor = sumOptionalMinor(combined.map((r) => r.dueMinor));
      const concessionMinor = sumOptionalMinor([
        ...g.semesterFees.map((r) => r.totalConcessionMinor),
        ...g.hostelFees.map((r) => r.feeWaiverMinor),
        ...g.transportFees.map((r) => r.feeWaiverMinor),
      ]);
      const progressPercent =
        toPayMinor !== null && toPayMinor > 0 && paidMinor !== null
          ? Math.min(100, Math.max(0, Math.round((paidMinor * 1000) / toPayMinor) / 10))
          : null;
      return {
        ...g,
        toPayMinor,
        paidMinor,
        dueMinor,
        concessionMinor,
        progressPercent,
      };
    })
    .sort(
      (a, b) =>
        b.academicYear.localeCompare(a.academicYear) ||
        (SEM_PRIORITY[b.semester] ?? 0) - (SEM_PRIORITY[a.semester] ?? 0) ||
        a.semester.localeCompare(b.semester),
    );
}

export { formatMinorCurrency };
