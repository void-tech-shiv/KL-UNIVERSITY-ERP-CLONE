export type ProfileDataSource = 'erp' | 'dev-mock';

export type ProfileTabKey = 'overview' | 'discipline' | 'courses';

export interface StudentProfile {
  photoUrl: string | null;
  fullName: string | null;
  universityId: string;
  email: string | null;
  dateOfBirth: string | null;
  admissionDate: string | null;
}

export interface ProfileResponse {
  source: ProfileDataSource;
  upstreamVerified: boolean;
  upstreamNote?: string;
  profile: StudentProfile;
}

export interface DisciplineRecord {
  id: string;
  incidentDescription: string;
  suspensionStartDate: string | null;
  suspensionEndDate: string | null;
  academicYear: string;
  punishmentDescription: string;
}

export interface DisciplineResponse {
  source: ProfileDataSource;
  upstreamVerified: boolean;
  upstreamNote?: string;
  confirmedNoRecords: boolean;
  records: DisciplineRecord[];
}

export type ProfileLTPS = 'L' | 'T' | 'P' | 'S' | 'Unknown';

export interface ProfileCourseRecord {
  id: string;
  year: string;
  academicYear: string;
  semester: string;
  courseCode: string;
  courseName: string;
  ltps: ProfileLTPS;
  section: string;
  facultyName: string;
}

export interface ProfileCourseComponent {
  id: string;
  ltps: ProfileLTPS;
  section: string;
  facultyName: string;
  year: string;
}

export interface ProfileCourseGroup {
  groupKey: string;
  year: string;
  academicYear: string;
  semester: string;
  courseCode: string;
  courseName: string;
  components: ProfileCourseComponent[];
}

export interface ProfileCoursesStats {
  totalUniqueCourses: number;
  totalLtpsRecords: number;
  currentSemesterCourses: number;
  academicYearsAvailable: number;
}

export interface CourseSourcePaginationMeta {
  pagesFetched: number;
  totalSourcePages: number;
  maxPages: number;
  totalSourceItems: number;
  duplicateRowsRemoved: number;
  exceededMaxPages: boolean;
}

export interface ProfileCoursesQuery {
  search?: string;
  academicYear?: string;
  semester?: string;
  ltps?: ProfileLTPS | 'ALL';
  page?: number;
  pageSize?: number;
}

export interface ProfileCoursesResponse {
  source: ProfileDataSource;
  upstreamVerified: boolean;
  upstreamNote?: string;
  currentAcademicYear: string;
  currentSemester: string;
  availableYears: string[];
  availableSemesters: string[];
  availableStudyYears: string[];
  stats: ProfileCoursesStats;
  pagination: CourseSourcePaginationMeta;
  totalRows: number;
  totalGroups: number;
  page: number;
  pageSize: number;
  totalPages: number;
  courses: ProfileCourseRecord[];
  groups: ProfileCourseGroup[];
}
