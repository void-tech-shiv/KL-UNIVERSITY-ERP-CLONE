import type {
  AssessmentDetailView,
  CourseMarksMetrics,
  EvaluationComponent,
  InternalMarksCourse,
  InternalMarksFilterState,
  InternalMarksPublicationStatus,
  InternalMarksReportState,
  InternalMarksSummary,
} from './internal_marks_types';

export declare function cleanMarksText(value: unknown): string;
export declare function isMidTermDescriptiveComponent(componentName: unknown): boolean;
export declare function normalizeMarksSemester(value: unknown): string;
export declare function parseWeightageValue(raw: unknown): {
  weightage: number | null;
  weightageRaw: string | null;
};
export declare function formatWeightageLabel(
  weightage: number | null | undefined,
  weightageRaw?: string | null,
): string;
export declare function parseOptionalMarkNumber(raw: unknown): number | null;
export declare function normalizePublicationStatus(
  rawStatus: unknown,
  obtainedMarks: number | null,
): { status: InternalMarksPublicationStatus; rawStatus: string | null };
export declare function parseComponentEntryText(
  rawText: string,
  index?: number,
  courseId?: string,
): EvaluationComponent | null;
export declare function computeCourseMarksMetrics(course: InternalMarksCourse): CourseMarksMetrics;
export declare function computeInternalMarksSummary(courses: readonly InternalMarksCourse[]): InternalMarksSummary;
export declare function mergeComponentWithDetail(
  component: EvaluationComponent,
  detail: AssessmentDetailView | null | undefined,
): EvaluationComponent;
export declare function normalizeDetailFieldKey(rawHeader: string): string;
export declare function parseQuestionColumnHeader(rawHeader: string): {
  questionLabel: string;
  maximumMarks: number | null;
  courseOutcome: string | null;
} | null;
export declare function extractAssessmentDetailFromTables(input: {
  kvPairs?: Array<{ label: string; value: string }>;
  tables?: Array<{
    headers: string[];
    subHeaders?: string[];
    rows: Array<{ cells: string[]; isFooterLike?: boolean }>;
  }>;
  bodyText?: string;
  context?: {
    courseCode?: string;
    courseName?: string;
    componentName?: string;
    academicYear?: string;
    semester?: string;
    source?: 'erp' | 'imported-report';
    upstreamVerified?: boolean;
  };
}): {
  matched: boolean;
  detectedStudentId: string | null;
  detail?: AssessmentDetailView;
};
export declare function deriveReportState(
  courses: readonly InternalMarksCourse[],
  options?: { confirmedEmpty?: boolean; incomplete?: boolean },
): InternalMarksReportState;
export declare function filterInternalMarksCourses(
  courses: readonly InternalMarksCourse[],
  filters: InternalMarksFilterState,
): InternalMarksCourse[];

export declare type DetailQueueStats = {
  queued: number;
  started: number;
  completed: number;
  failed: number;
  pending: number;
  activeWorkers: number;
};

export declare function createDetailQueueCoordinator<T = unknown>(options: {
  concurrency?: number;
  getItemId?: (item: T) => string;
  fetchItem: (item: T, signal: AbortSignal, isCancelled: () => boolean) => Promise<boolean>;
  onStatsChange?: (stats: DetailQueueStats) => void;
}): {
  enqueue: (items: readonly T[]) => number;
  allowRetry: (itemId: string) => void;
  reset: () => void;
  getStats: () => DetailQueueStats;
};
