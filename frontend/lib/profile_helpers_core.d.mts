import type {
  ProfileCourseGroup,
  ProfileCourseRecord,
  ProfileCoursesQuery,
  ProfileCoursesStats,
  ProfileLTPS,
} from './profile_types';

export declare const PROFILE_LTPS_META: Record<
  ProfileLTPS,
  { label: string; weight: number | null }
>;

export declare function normalizeLtps(value: string): Exclude<ProfileLTPS, 'Unknown'> | null;
export declare function normalizeProfileFieldValue(value: string | null | undefined): string;
export declare function profileInitials(
  fullName: string | null | undefined,
  universityId: string,
): string;
export declare function listTermOptions(courses: readonly ProfileCourseRecord[]): {
  availableYears: string[];
  availableSemesters: string[];
  availableStudyYears: string[];
};
export declare function resolveCurrentTerm(
  courses: readonly ProfileCourseRecord[],
  preferredYear?: string,
  preferredSemester?: string,
): { currentAcademicYear: string; currentSemester: string };
export declare function groupCoursesByCodeAndTerm(
  courses: readonly ProfileCourseRecord[],
): ProfileCourseGroup[];
export declare function computeProfileCourseStats(
  allCourses: readonly ProfileCourseRecord[],
  currentAcademicYear: string,
  currentSemester: string,
): ProfileCoursesStats;
export declare const DEFAULT_MAX_COURSE_PAGES: number;
export declare function resolveMaxCoursePages(override?: number): number;
export declare function deduplicateCourseRows(rows: readonly ProfileCourseRecord[]): {
  records: ProfileCourseRecord[];
  duplicateRowsRemoved: number;
};

export declare function filterAndPaginateProfileCourses(
  allCourses: readonly ProfileCourseRecord[],
  query?: ProfileCoursesQuery,
): {
  totalRows: number;
  totalGroups: number;
  page: number;
  pageSize: number;
  totalPages: number;
  groups: ProfileCourseGroup[];
  courses: ProfileCourseRecord[];
};
