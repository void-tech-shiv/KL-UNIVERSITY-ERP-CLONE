import {
  OVERALL_DUE_DEFINITIONS,
  computeFeeStructureSummary,
  extractFeeStructureFromParsedDocument,
  filterFeeStructureReport,
  formatMinorCurrency,
  groupFeeRecordsByTerm,
  matchOverallDueCategory,
  normalizeFeeHeader,
  normalizeFeeSemester,
  normalizeFeeText,
  parseFeeAmountMinor,
  parseFineToPayList,
} from './fee_structure_helpers_core.mjs';
import type {
  FeeStructureReport,
  FineFeeRecord,
  HostelFeeRecord,
  OverallDueItem,
  SemesterFeeRecord,
  TransportFeeRecord,
} from './fee_structure_types';
import { normalizeCurrencyCode } from './payments_helpers';

export {
  OVERALL_DUE_DEFINITIONS,
  computeFeeStructureSummary,
  extractFeeStructureFromParsedDocument,
  filterFeeStructureReport,
  formatMinorCurrency,
  groupFeeRecordsByTerm,
  matchOverallDueCategory,
  normalizeFeeHeader,
  normalizeFeeSemester,
  normalizeFeeText,
  parseFeeAmountMinor,
  parseFineToPayList,
};

function findSectionHeadingForElement(el: Element): string {
  let prev: Element | null = el.previousElementSibling;
  while (prev) {
    if (/^H[1-6]$/.test(prev.tagName) || prev.classList.contains('card-header')) {
      return normalizeFeeText(prev.textContent);
    }
    prev = prev.previousElementSibling;
  }
  const container = el.closest('.card, .panel, section, fieldset');
  const heading = container?.querySelector('h1, h2, h3, h4, h5, .card-header, .panel-heading, legend');
  return heading ? normalizeFeeText(heading.textContent) : '';
}

function asAmountMinor(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0 && raw <= 100_000_000_000) {
    return raw;
  }
  return parseFeeAmountMinor(raw);
}

/**
 * Parse a student-provided official Fee Structure HTML or JSON export in browser memory only.
 * Verifies account ownership when a student ID is included and never stores report identifiers.
 */
export function parseStudentOwnedFeeStructureReport(
  rawText: string,
  expectedStudentId: string,
): FeeStructureReport {
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.length > 2_000_000) {
    throw new Error('The selected fee report file is empty or exceeds the 2 MB limit.');
  }

  if (trimmed.startsWith('{')) {
    const parsed: unknown = JSON.parse(trimmed);
    const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    if (!obj) {
      throw new Error('Invalid JSON fee structure report.');
    }
    const rawSid = normalizeFeeText(obj.studentId ?? obj.universityId);
    if (rawSid && expectedStudentId && rawSid !== expectedStudentId) {
      throw new Error('This fee structure report belongs to a different student ID.');
    }

    const currency = normalizeCurrencyCode(normalizeFeeText(obj.currency || 'INR'));
    const semesterFees: SemesterFeeRecord[] = (
      Array.isArray(obj.semesterFees) ? obj.semesterFees : []
    ).map((item, idx) => {
      const r = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      return {
        id: `imp-sem-${idx + 1}`,
        academicYear: normalizeFeeText(r.academicYear),
        yearOfStudy: normalizeFeeText(r.yearOfStudy),
        semester: normalizeFeeSemester(r.semester),
        totalWithoutConcessionMinor: asAmountMinor(r.totalWithoutConcessionMinor ?? r.totalAmountWithoutConcession),
        totalConcessionMinor: asAmountMinor(r.totalConcessionMinor ?? r.totalConcessionAmount),
        toPayMinor: asAmountMinor(r.toPayMinor ?? r.toPay),
        paidMinor: asAmountMinor(r.paidMinor ?? r.paid),
        dueMinor: asAmountMinor(r.dueMinor ?? r.duePayment),
        receiptDetails: normalizeFeeText(r.receiptDetails) || '—',
        currency: normalizeCurrencyCode(normalizeFeeText(r.currency || currency)),
      };
    });

    const hostelFees: HostelFeeRecord[] = (
      Array.isArray(obj.hostelFees) ? obj.hostelFees : []
    ).map((item, idx) => {
      const r = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      return {
        id: `imp-hostel-${idx + 1}`,
        academicYear: normalizeFeeText(r.academicYear),
        yearOfStudy: normalizeFeeText(r.yearOfStudy),
        semester: normalizeFeeSemester(r.semester),
        campusName: normalizeFeeText(r.campusName) || '—',
        roomType: normalizeFeeText(r.roomType) || '—',
        roomRentMinor: asAmountMinor(r.roomRentMinor ?? r.roomRent),
        roomRegistrationFeeMinor: asAmountMinor(r.roomRegistrationFeeMinor ?? r.roomRegistrationFee),
        electricityDepositMinor: asAmountMinor(r.electricityDepositMinor ?? r.electricityDeposit),
        messFeeMinor: asAmountMinor(r.messFeeMinor ?? r.messFee),
        toPayMinor: asAmountMinor(r.toPayMinor ?? r.toPay),
        paidMinor: asAmountMinor(r.paidMinor ?? r.paid),
        feeWaiverMinor: asAmountMinor(r.feeWaiverMinor ?? r.feeWaiver),
        dueMinor: asAmountMinor(r.dueMinor ?? r.duePayment),
        receiptDetails: normalizeFeeText(r.receiptDetails) || '—',
        currency: normalizeCurrencyCode(normalizeFeeText(r.currency || currency)),
      };
    });

    const transportFees: TransportFeeRecord[] = (
      Array.isArray(obj.transportFees) ? obj.transportFees : []
    ).map((item, idx) => {
      const r = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      return {
        id: `imp-transport-${idx + 1}`,
        academicYear: normalizeFeeText(r.academicYear),
        yearOfStudy: normalizeFeeText(r.yearOfStudy),
        semester: normalizeFeeSemester(r.semester),
        toPayMinor: asAmountMinor(r.toPayMinor ?? r.toPay),
        paidMinor: asAmountMinor(r.paidMinor ?? r.paid),
        feeWaiverMinor: asAmountMinor(r.feeWaiverMinor ?? r.feeWaiver),
        dueMinor: asAmountMinor(r.dueMinor ?? r.duePayment),
        receiptDetails: normalizeFeeText(r.receiptDetails) || '—',
        currency: normalizeCurrencyCode(normalizeFeeText(r.currency || currency)),
      };
    });

    const fines: FineFeeRecord[] = (
      Array.isArray(obj.fines) ? obj.fines : []
    ).map((item, idx) => {
      const r = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const list = parseFineToPayList(r.toPayList ?? r.toPay ?? '');
      return {
        id: `imp-fine-${idx + 1}`,
        academicYear: normalizeFeeText(r.academicYear),
        yearOfStudy: normalizeFeeText(r.yearOfStudy),
        semester: normalizeFeeSemester(r.semester),
        toPayList: list.toPayList,
        toPayMinor:
          typeof r.toPayMinor === 'number' ? asAmountMinor(r.toPayMinor) : list.toPayMinor,
        paidMinor: asAmountMinor(r.paidMinor ?? r.paid),
        dueMinor: asAmountMinor(r.dueMinor ?? r.duePayment),
        receiptDetails: normalizeFeeText(r.receiptDetails) || '—',
        currency: normalizeCurrencyCode(normalizeFeeText(r.currency || currency)),
      };
    });

    const rawOverall = Array.isArray(obj.overallDues)
      ? obj.overallDues
      : obj.overallDues && typeof obj.overallDues === 'object'
        ? Object.entries(obj.overallDues as Record<string, unknown>).map(([k, v]) => ({
            key: matchOverallDueCategory(k) || k,
            dueMinor: v,
          }))
        : [];

    const overallMap = new Map<string, number | null>();
    for (const entry of rawOverall) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const k = matchOverallDueCategory(e.key ?? e.label) || normalizeFeeText(e.key);
      if (k) overallMap.set(k, asAmountMinor(e.dueMinor ?? e.due ?? e.amount));
    }

    const overallDues: OverallDueItem[] = OVERALL_DUE_DEFINITIONS.map((def) => ({
      key: def.key,
      label: def.label,
      dueMinor: overallMap.has(def.key) ? (overallMap.get(def.key) ?? null) : null,
      currency,
    }));

    const all = [...semesterFees, ...hostelFees, ...transportFees, ...fines];
    const availableYears = [...new Set(all.map((r) => r.academicYear).filter(Boolean))].sort((a, b) =>
      b.localeCompare(a),
    );
    const availableSemesters = [...new Set(all.map((r) => r.semester).filter(Boolean))];
    const baseReport: Omit<FeeStructureReport, 'summary'> = {
      source: 'imported-report',
      upstreamVerified: false,
      confirmedEmpty: all.length === 0 && overallDues.every((d) => d.dueMinor === null),
      hasMultipleCurrencies: false,
      primaryCurrency: currency,
      availableYears,
      availableSemesters,
      overallDues,
      semesterFees,
      hostelFees,
      transportFees,
      fines,
    };

    return {
      ...baseReport,
      summary: computeFeeStructureSummary(baseReport as FeeStructureReport),
    };
  }

  if (typeof DOMParser === 'undefined') {
    throw new Error('HTML fee structure parsing requires a browser document parser.');
  }

  const doc = new DOMParser().parseFromString(trimmed, 'text/html');
  const kvPairs: Array<{ label: string; value: string }> = [];

  for (const tbl of [...doc.querySelectorAll('table')]) {
    for (const tr of [...tbl.querySelectorAll('tr')]) {
      const ths = [...tr.children].filter((c) => c.tagName === 'TH');
      const tds = [...tr.children].filter((c) => c.tagName === 'TD');
      if (ths.length === 1 && tds.length === 1) {
        kvPairs.push({
          label: normalizeFeeText(ths[0].textContent),
          value: normalizeFeeText(tds[0].textContent),
        });
      }
    }
  }

  const tables = [...doc.querySelectorAll('table')]
    .filter((tbl) => tbl.closest('table') === tbl)
    .map((tbl) => {
      const headerTr =
        tbl.querySelector('thead tr:last-child') ||
        ([...tbl.querySelectorAll('tr')].find((r) => r.querySelectorAll('th').length >= 2) ?? null);
      const headers = headerTr
        ? [...headerTr.children].map((c) => normalizeFeeText(c.textContent))
        : [];
      const bodyRows = [...tbl.querySelectorAll(':scope > tbody > tr, :scope > tr')]
        .filter((r) => r !== headerTr && !r.closest('thead'))
        .map((r) => ({
          cells: [...r.children]
            .filter((c) => c.tagName === 'TD' || c.tagName === 'TH')
            .map((c) => normalizeFeeText(c.textContent)),
          isFooterLike: r.closest('tfoot') !== null,
        }));
      const footRows = [...tbl.querySelectorAll(':scope > tfoot > tr')].map((r) => ({
        cells: [...r.children]
          .filter((c) => c.tagName === 'TD' || c.tagName === 'TH')
          .map((c) => normalizeFeeText(c.textContent)),
        isFooterLike: true,
      }));
      return {
        sectionTitle: findSectionHeadingForElement(tbl),
        headers,
        rows: [...bodyRows, ...footRows],
      };
    });

  const extracted = extractFeeStructureFromParsedDocument({
    kvPairs,
    tables,
    bodyText: normalizeFeeText(doc.body?.textContent),
    expectedStudentId,
    source: 'imported-report',
    upstreamVerified: false,
  });

  if (extracted.accountMismatch) {
    throw new Error('This fee structure report belongs to a different student ID.');
  }
  if (!extracted.matched || !extracted.report) {
    throw new Error('Could not recognize Semester, Hostel, Transport, Fine, or Overall Dues tables in that HTML file.');
  }
  return extracted.report;
}
