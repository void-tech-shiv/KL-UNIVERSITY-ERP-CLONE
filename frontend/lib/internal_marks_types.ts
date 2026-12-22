export type InternalMarksPublicationStatus =
  | 'published'
  | 'unpublished'
  | 'pending'
  | 'unavailable'
  | 'unknown';

export type AssessmentDetailState = 'available' | 'pending' | 'not_published' | 'unavailable';

export type AssessmentComponentDetailStatus =
  | 'not_loaded'
  | 'loaded'
  | 'not_published'
  | 'unavailable';

export type AssessmentQuestionMark = {
  id: string;
  questionLabel: string;
  courseOutcome?: string | null;
  obtainedMarks: number | null;
  maximumMarks: number | null;
  weightage?: number | null;
  weightageRaw?: string | null;
  remarks?: string | null;
  publicationStatus: InternalMarksPublicationStatus;
  rawStatus?: string | null;
  extraFields?: Array<{ label: string; value: string }>;
};

export type AssessmentDetailView = {
  source: 'erp' | 'imported-report';
  upstreamVerified: boolean;
  detailState: AssessmentDetailState;
  courseCode: string;
  courseName: string;
  componentName: string;
  academicYear?: string | null;
  semester?: string | null;
  obtainedMarks: number | null;
  maximumMarks: number | null;
  weightage?: number | null;
  weightageRaw?: string | null;
  remarks?: string | null;
  questions: AssessmentQuestionMark[];
  isProvisional?: boolean;
  metadata?: Array<{ label: string; value: string }>;
  statusMessage?: string | null;
  errorCode?: string | null;
};

export type EvaluationComponent = {
  id: string;
  componentName: string;
  assessmentName?: string | null;
  courseOutcome?: string | null;
  obtainedMarks: number | null;
  maximumMarks: number | null;
  isProvisional?: boolean;
  weightage?: number | null;
  weightageRaw?: string | null;
  remarks?: string | null;
  publicationStatus: InternalMarksPublicationStatus;
  rawStatus?: string | null;
  hasDetailLink?: boolean;
  detailToken?: string | null;
  detailStatus?: AssessmentComponentDetailStatus;
  detailErrorCode?: string | null;
  detail?: AssessmentDetailView | null;
};

export type InternalMarksCourse = {
  id: string;
  serialNo?: string | null;
  courseCode: string;
  courseName: string;
  academicYear: string;
  semester: string;
  evaluationComponents: EvaluationComponent[];
};

export type InternalMarksTermOption = {
  value: string;
  label: string;
};

export type InternalMarksTermsResponse = {
  source: 'erp';
  upstreamVerified: boolean;
  years: InternalMarksTermOption[];
  semesters: InternalMarksTermOption[];
};

export type InternalMarksReportState =
  | 'available'
  | 'not_published'
  | 'no_components'
  | 'empty'
  | 'incomplete';

export type InternalMarksSummary = {
  totalSubjects: number;
  totalComponents: number;
  publishedAssessments: number;
  unpublishedAssessments: number;
  unavailableAssessments?: number;
  scoredComponentsCount: number;
  obtainedTotal: number | null;
  maximumTotal: number | null;
  overallPercentage: number | null;
  calculableSubjectsCount: number;
  hasMissingMaxMarks: boolean;
};

export type CourseMarksMetrics = {
  totalComponents: number;
  publishedCount: number;
  unpublishedCount: number;
  unavailableCount?: number;
  provisionalCount?: number;
  visibleScoresCount?: number;
  scoredCount: number;
  obtainedTotal: number | null;
  maximumTotal: number | null;
  percentage: number | null;
  hasMissingMaxMarks: boolean;
  isFullyPublished: boolean;
};

export type InternalMarksDiagnostics = {
  coursesDiscovered: number;
  componentsDiscovered: number;
  clickableTriggersFound: number;
  validLinksExtracted: number;
  rejectedLinksCount: number;
  tokensGenerated: number;
  requestedYear?: string;
  requestedSemester?: string;
  returnedYear?: string;
  returnedSemester?: string;
  semesterMismatch?: boolean;
  reasonCodes: string[];
};

export type InternalMarksResponse = {
  source: 'erp' | 'imported-report';
  upstreamVerified: boolean;
  reportState: InternalMarksReportState;
  incomplete: boolean;
  academicYear: string;
  semester: string;
  availableYears: string[];
  availableSemesters: string[];
  availableComponents: string[];
  hasPublicationStatuses: boolean;
  courses: InternalMarksCourse[];
  summary: InternalMarksSummary;
  diagnostics?: InternalMarksDiagnostics;
};

export type InternalMarksFilterState = {
  search: string;
  academicYear: string;
  semester: string;
  componentName: string;
  publicationFilter: 'all' | 'published' | 'unpublished';
};
