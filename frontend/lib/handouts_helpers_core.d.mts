export type HandoutTermOption = {
  value: string;
  label: string;
  selected?: boolean;
};

export type HandoutCourseItem = {
  id: string;
  serialNo: string | null;
  courseCode: string;
  courseName: string;
  academicYear: string;
  semester: string;
  offeredBy: string;
  hasDetailLink: boolean;
  detailToken: string | null;
};

export type HandoutsListResponse = {
  source: 'erp';
  upstreamVerified: boolean;
  academicYear: string;
  semester: string;
  years: HandoutTermOption[];
  semesters: HandoutTermOption[];
  courses: HandoutCourseItem[];
};

export type HandoutSyllabusUnit = {
  title: string;
  items: string[];
  text: string;
};

export type HandoutSyllabusBlock = {
  title: string;
  items: string[];
  text: string;
  units: HandoutSyllabusUnit[];
};

export type HandoutCourseOutcome = {
  co: string;
  outcome: string;
  po: string;
  btl: string;
};

export type HandoutOutcomeIndicator = {
  outcomeNo: string;
  highestBtl: string;
  indicators: string[];
};

export type HandoutProgramOutcome = {
  po: string;
  description: string;
};

export type HandoutDeliverySessionDetail = {
  sessionOutcome: string;
  rows: Array<{
    timeMin: string;
    topic: string;
    btl: string;
    teachingMethod: string;
    activeLearningMethod: string;
  }>;
};

export type HandoutDeliveryPlan = {
  kind: 'Lecture' | 'Tutorial' | 'Practical' | 'Skilling' | string;
  available: boolean;
  emptyMessage?: string;
  columns: string[];
  rows: string[][];
  sessionDetails: HandoutDeliverySessionDetail[];
};

export type HandoutEvaluationItem = {
  type: string;
  component: string;
  weightage: string;
  maxMarks: string;
  date: string;
  duration: string;
  coMapping: string;
};

export type HandoutFacultyMember = {
  name: string;
  component: string;
  sections: string;
  consultationDays: string;
  consultationTimings: string;
  roomNo: string;
};

export type HandoutDetail = {
  source: 'erp';
  upstreamVerified: boolean;
  courseCode: string;
  courseName: string;
  ltps: string;
  credits: string;
  prerequisite: string;
  coordinator: string;
  instructors: string;
  teachingAssociates: string;
  department: string;
  academicYear: string;
  semester: string;
  overviewRows: Array<{ label: string; value: string }>;
  syllabusRaw: string;
  syllabusBlocks: HandoutSyllabusBlock[];
  referenceRows: Array<{ label: string; value: string }>;
  outcomes: HandoutCourseOutcome[];
  outcomeIndicators: HandoutOutcomeIndicator[];
  programOutcomes: HandoutProgramOutcome[];
  deliveryPlans: HandoutDeliveryPlan[];
  extraPlanSections: Array<{ title: string; columns: string[]; rows: string[][] }>;
  evaluation: HandoutEvaluationItem[];
  policies: Array<{ title: string; text: string }>;
  faculty: HandoutFacultyMember[];
  officialPdfPath: string | null;
};

export declare function cleanHandoutText(value: unknown): string;
export declare function normalizeHandoutSemester(value: unknown): string;
export declare function parseHandoutSyllabus(text: string): HandoutSyllabusBlock[];
export declare function filterHandoutCourses<T extends Partial<HandoutCourseItem>>(
  courses: readonly T[],
  searchQuery: string,
): T[];
