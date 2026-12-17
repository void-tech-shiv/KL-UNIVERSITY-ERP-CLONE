import type {
  FeeStructureFilterState,
  FeeStructureReport,
  FeeStructureSummary,
  FineFeeRecord,
  HostelFeeRecord,
  OverallDueCategoryKey,
  SemesterFeeGroup,
  SemesterFeeRecord,
  TransportFeeRecord,
} from './fee_structure_types';

export declare const OVERALL_DUE_DEFINITIONS: Array<{
  key: OverallDueCategoryKey;
  label: string;
}>;

export declare function normalizeFeeText(value: unknown): string;
export declare function normalizeFeeSemester(raw: unknown): string;
export declare function parseFeeAmountMinor(raw: unknown): number | null;
export declare function parseFineToPayList(raw: unknown): {
  toPayList: string;
  toPayMinor: number | null;
};
export declare function normalizeFeeHeader(raw: unknown): string;
export declare function matchOverallDueCategory(
  rawLabel: unknown,
): OverallDueCategoryKey | null;
export declare function extractFeeStructureFromParsedDocument(input: {
  kvPairs?: Array<{ label: string; value: string }>;
  tables?: Array<{
    sectionTitle?: string;
    headers: string[];
    rows: Array<{ cells: string[]; isFooterLike?: boolean }>;
  }>;
  bodyText?: string;
  expectedStudentId?: string;
  source?: 'erp' | 'imported-report';
  upstreamVerified?: boolean;
}): {
  matched: boolean;
  accountMismatch: boolean;
  detectedStudentId: string | null;
  report?: FeeStructureReport;
};
export declare function filterFeeStructureReport(
  report: FeeStructureReport | null | undefined,
  filters?: Partial<FeeStructureFilterState>,
): {
  semesterFees: SemesterFeeRecord[];
  hostelFees: HostelFeeRecord[];
  transportFees: TransportFeeRecord[];
  fines: FineFeeRecord[];
};
export declare function computeFeeStructureSummary(
  report: FeeStructureReport | null | undefined,
  filters?: Partial<FeeStructureFilterState>,
): FeeStructureSummary;
export declare function groupFeeRecordsByTerm(
  report: FeeStructureReport | null | undefined,
  filters?: Partial<FeeStructureFilterState>,
): SemesterFeeGroup[];
export declare function formatMinorCurrency(minorUnits: number | null | undefined, currency?: string): string;
