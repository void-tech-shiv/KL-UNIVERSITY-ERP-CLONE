export type FeeStructureMainTab = 'history' | 'structure';

export type FeeStructureSection =
  | 'overview'
  | 'semester'
  | 'hostel'
  | 'transport'
  | 'fines';

export type OverallDueCategoryKey =
  | 'semester'
  | 'hostel'
  | 'transport'
  | 'reregistration'
  | 'betterment'
  | 'certification'
  | 'detained'
  | 'fine';

export type OverallDueItem = {
  key: OverallDueCategoryKey;
  label: string;
  dueMinor: number | null;
  currency: string;
};

export type SemesterFeeRecord = {
  id: string;
  academicYear: string;
  yearOfStudy: string;
  semester: string;
  totalWithoutConcessionMinor: number | null;
  totalConcessionMinor: number | null;
  toPayMinor: number | null;
  paidMinor: number | null;
  dueMinor: number | null;
  receiptDetails: string;
  currency: string;
};

export type HostelFeeRecord = {
  id: string;
  academicYear: string;
  yearOfStudy: string;
  semester: string;
  campusName: string;
  roomType: string;
  roomRentMinor: number | null;
  roomRegistrationFeeMinor: number | null;
  electricityDepositMinor: number | null;
  messFeeMinor: number | null;
  toPayMinor: number | null;
  paidMinor: number | null;
  feeWaiverMinor: number | null;
  dueMinor: number | null;
  receiptDetails: string;
  currency: string;
};

export type TransportFeeRecord = {
  id: string;
  academicYear: string;
  yearOfStudy: string;
  semester: string;
  toPayMinor: number | null;
  paidMinor: number | null;
  feeWaiverMinor: number | null;
  dueMinor: number | null;
  receiptDetails: string;
  currency: string;
};

export type FineFeeRecord = {
  id: string;
  academicYear: string;
  yearOfStudy: string;
  semester: string;
  toPayList: string;
  toPayMinor: number | null;
  paidMinor: number | null;
  dueMinor: number | null;
  receiptDetails: string;
  currency: string;
};

export type FeeStructureSummary = {
  currency: string;
  hasMixedCurrencies: boolean;
  totalPayableMinor: number | null;
  totalPaidMinor: number | null;
  totalOutstandingMinor: number | null;
  totalConcessionMinor: number | null;
  outstandingSource: 'overall-dues' | 'detail-tables' | 'none';
};

export type SemesterFeeGroup = {
  key: string;
  academicYear: string;
  semester: string;
  yearOfStudy: string;
  toPayMinor: number | null;
  paidMinor: number | null;
  dueMinor: number | null;
  concessionMinor: number | null;
  progressPercent: number | null;
  semesterFees: SemesterFeeRecord[];
  hostelFees: HostelFeeRecord[];
  transportFees: TransportFeeRecord[];
  fines: FineFeeRecord[];
};

export type FeeStructureReport = {
  source: 'erp' | 'imported-report';
  upstreamVerified: boolean;
  confirmedEmpty: boolean;
  hasMultipleCurrencies: boolean;
  primaryCurrency: string;
  availableYears: string[];
  availableSemesters: string[];
  overallDues: OverallDueItem[];
  semesterFees: SemesterFeeRecord[];
  hostelFees: HostelFeeRecord[];
  transportFees: TransportFeeRecord[];
  fines: FineFeeRecord[];
  summary: FeeStructureSummary;
};

export type FeeStructureFilterState = {
  academicYear: string;
  semester: string;
};
