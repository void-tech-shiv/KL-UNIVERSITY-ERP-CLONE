import {
  computeProfileCourseStats,
  deduplicateCourseRows,
  filterAndPaginateProfileCourses,
  listTermOptions,
  resolveCurrentTerm,
  resolveMaxCoursePages,
} from '../profile_helpers_core.mjs';
import type {
  DisciplineResponse,
  ProfileCourseRecord,
  ProfileCoursesQuery,
  ProfileCoursesResponse,
  ProfileResponse,
} from '../profile_types';

export const UNVERIFIED_TAB_DEV_NOTE =
  'Development fixture mode: live upstream KL ERP session/markup for this route is not verified yet.';

/** Strictly active only outside production. */
export function isProfileDevMockEnabled(): boolean {
  return process.env.NODE_ENV !== 'production';
}

const DEV_PREVIEW_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#244F63"/><stop offset="100%" stop-color="#398DA5"/></linearGradient></defs><rect width="120" height="120" rx="60" fill="url(#bg)"/><circle cx="60" cy="46" r="20" fill="#CDE8F7"/><path d="M26 104c4-20 18-30 34-30s30 10 34 30" fill="#BDE9DD"/></svg>`;
const DEV_PHOTO_DATA_URI = `data:image/svg+xml;base64,${Buffer.from(DEV_PREVIEW_SVG, 'utf8').toString('base64')}`;

/** Synthetic development profile fixture using only the authenticated session ID. */
export function buildDevProfileOverview(authenticatedStudentId: string): ProfileResponse {
  return {
    source: 'dev-mock',
    upstreamVerified: false,
    upstreamNote: UNVERIFIED_TAB_DEV_NOTE,
    profile: {
      photoUrl: DEV_PHOTO_DATA_URI,
      fullName: 'Preview Student',
      universityId: authenticatedStudentId,
      email: `${authenticatedStudentId}@example.invalid`,
      dateOfBirth: '2005-05-14',
      admissionDate: '2024-08-01',
    },
  };
}

/** Synthetic development discipline fixture confirming an empty record set cleanly. */
export function buildDevDisciplineResponse(): DisciplineResponse {
  return {
    source: 'dev-mock',
    upstreamVerified: false,
    upstreamNote: UNVERIFIED_TAB_DEV_NOTE,
    confirmedNoRecords: true,
    records: [],
  };
}

const DEV_COURSES: readonly ProfileCourseRecord[] = [
  // 2025-2026 Even Sem (demonstrates multi-faculty assignments on same course & L/T/P/S)
  { id: 'c-1', year: '2nd Year', academicYear: '2025-2026', semester: 'Even Sem', courseCode: '24CS2101', courseName: 'Data Structures & Algorithms', ltps: 'L', section: 'S-12', facultyName: 'Dr. Kavitha Rao' },
  { id: 'c-2', year: '2nd Year', academicYear: '2025-2026', semester: 'Even Sem', courseCode: '24CS2101', courseName: 'Data Structures & Algorithms', ltps: 'T', section: 'S-12', facultyName: 'Prof. Nikhil Verma' },
  { id: 'c-3', year: '2nd Year', academicYear: '2025-2026', semester: 'Even Sem', courseCode: '24CS2101', courseName: 'Data Structures & Algorithms', ltps: 'P', section: 'S-12', facultyName: 'Prof. Nikhil Verma' },
  { id: 'c-4', year: '2nd Year', academicYear: '2025-2026', semester: 'Even Sem', courseCode: '24CS2101', courseName: 'Data Structures & Algorithms', ltps: 'P', section: 'S-12B', facultyName: 'Ms. Rekha Menon' },
  { id: 'c-5', year: '2nd Year', academicYear: '2025-2026', semester: 'Even Sem', courseCode: '24CS2103', courseName: 'Operating Systems', ltps: 'L', section: 'S-04', facultyName: 'Dr. Rajeshwar Reddy' },
  { id: 'c-6', year: '2nd Year', academicYear: '2025-2026', semester: 'Even Sem', courseCode: '24CS2103', courseName: 'Operating Systems', ltps: 'P', section: 'S-04', facultyName: 'Ms. Ananya Nair' },
  { id: 'c-7', year: '2nd Year', academicYear: '2025-2026', semester: 'Even Sem', courseCode: '24CS2105', courseName: 'Database Management Systems', ltps: 'L', section: 'S-08', facultyName: 'Dr. Suresh Babu' },
  { id: 'c-8', year: '2nd Year', academicYear: '2025-2026', semester: 'Even Sem', courseCode: '24CS2105', courseName: 'Database Management Systems', ltps: 'P', section: 'S-08', facultyName: 'Mr. Karthik Iyer' },
  { id: 'c-9', year: '2nd Year', academicYear: '2025-2026', semester: 'Even Sem', courseCode: '24MA2102', courseName: 'Discrete Mathematics', ltps: 'L', section: 'S-02', facultyName: 'Dr. Meenakshi Sundaram' },
  { id: 'c-10', year: '2nd Year', academicYear: '2025-2026', semester: 'Even Sem', courseCode: '24MA2102', courseName: 'Discrete Mathematics', ltps: 'T', section: 'S-02', facultyName: 'Mr. Arvind Kumar' },
  { id: 'c-11', year: '2nd Year', academicYear: '2025-2026', semester: 'Even Sem', courseCode: '24CS2107', courseName: 'Computer Networks', ltps: 'L', section: 'S-10', facultyName: 'Dr. Farhan Siddiqui' },
  { id: 'c-12', year: '2nd Year', academicYear: '2025-2026', semester: 'Even Sem', courseCode: '24CS2107', courseName: 'Computer Networks', ltps: 'P', section: 'S-10', facultyName: 'Ms. Deepthi Menon' },
  { id: 'c-13', year: '2nd Year', academicYear: '2025-2026', semester: 'Even Sem', courseCode: '24SD2101', courseName: 'Technical Skill Development', ltps: 'S', section: 'S-03', facultyName: 'Mr. Vivek Joshi' },
  { id: 'c-14', year: '2nd Year', academicYear: '2025-2026', semester: 'Even Sem', courseCode: '24UC2104', courseName: 'Design Thinking & Innovation', ltps: 'L', section: 'S-06', facultyName: 'Dr. Shalini Kulkarni' },
  { id: 'c-15', year: '2nd Year', academicYear: '2025-2026', semester: 'Even Sem', courseCode: '24UC2104', courseName: 'Design Thinking & Innovation', ltps: 'S', section: 'S-06', facultyName: 'Dr. Shalini Kulkarni' },

  // 2025-2026 Odd Sem
  { id: 'c-16', year: '2nd Year', academicYear: '2025-2026', semester: 'Odd Sem', courseCode: '24CS1201', courseName: 'Object Oriented Programming', ltps: 'L', section: 'S-05', facultyName: 'Dr. Pradeep Chandra' },
  { id: 'c-17', year: '2nd Year', academicYear: '2025-2026', semester: 'Odd Sem', courseCode: '24CS1201', courseName: 'Object Oriented Programming', ltps: 'P', section: 'S-05', facultyName: 'Ms. Sneha Kapoor' },
  { id: 'c-18', year: '2nd Year', academicYear: '2025-2026', semester: 'Odd Sem', courseCode: '24CS1204', courseName: 'Computer Organization & Architecture', ltps: 'L', section: 'S-11', facultyName: 'Dr. Bhaskar Naidu' },
  { id: 'c-19', year: '2nd Year', academicYear: '2025-2026', semester: 'Odd Sem', courseCode: '24SC1202', courseName: 'Linear Algebra & Calculus', ltps: 'L', section: 'S-07', facultyName: 'Dr. Aparna Deshmukh' },
  { id: 'c-20', year: '2nd Year', academicYear: '2025-2026', semester: 'Odd Sem', courseCode: '24SC1202', courseName: 'Linear Algebra & Calculus', ltps: 'T', section: 'S-07', facultyName: 'Dr. Aparna Deshmukh' },

  // 2024-2025 Even Sem
  { id: 'c-21', year: '1st Year', academicYear: '2024-2025', semester: 'Even Sem', courseCode: '24CS1101', courseName: 'Problem Solving & C Programming', ltps: 'L', section: 'S-01', facultyName: 'Dr. Mohan Krishna' },
  { id: 'c-22', year: '1st Year', academicYear: '2024-2025', semester: 'Even Sem', courseCode: '24CS1101', courseName: 'Problem Solving & C Programming', ltps: 'P', section: 'S-01', facultyName: 'Mr. Rohit Bansal' },
  { id: 'c-23', year: '1st Year', academicYear: '2024-2025', semester: 'Even Sem', courseCode: '24EC1102', courseName: 'Digital Logic Design', ltps: 'L', section: 'S-09', facultyName: 'Dr. Sandhya Rani' },
  { id: 'c-24', year: '1st Year', academicYear: '2024-2025', semester: 'Even Sem', courseCode: '24EC1102', courseName: 'Digital Logic Design', ltps: 'P', section: 'S-09', facultyName: 'Mr. Aditya Tiwari' },
];

export function buildDevCoursesResponse(
  query: ProfileCoursesQuery = {},
  { applyQuerySlice = false }: { applyQuerySlice?: boolean } = {},
): ProfileCoursesResponse {
  const deduped = deduplicateCourseRows(DEV_COURSES);
  const allCourses = deduped.records;
  const terms = listTermOptions(allCourses);
  const { currentAcademicYear, currentSemester } = resolveCurrentTerm(allCourses);
  const stats = computeProfileCourseStats(allCourses, currentAcademicYear, currentSemester);
  const effectiveQuery: ProfileCoursesQuery = applyQuerySlice
    ? {
        academicYear: query.academicYear ?? currentAcademicYear,
        semester: query.semester ?? currentSemester,
        ltps: query.ltps ?? 'ALL',
        search: query.search ?? '',
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 6,
      }
    : {
        academicYear: 'all',
        semester: 'all',
        ltps: 'ALL',
        search: '',
        page: 1,
        pageSize: Math.max(allCourses.length, 50),
      };
  const paged = filterAndPaginateProfileCourses(allCourses, effectiveQuery);
  return {
    source: 'dev-mock',
    upstreamVerified: false,
    upstreamNote: UNVERIFIED_TAB_DEV_NOTE,
    currentAcademicYear,
    currentSemester,
    availableYears: terms.availableYears,
    availableSemesters: terms.availableSemesters,
    availableStudyYears: terms.availableStudyYears,
    stats,
    pagination: {
      pagesFetched: 2,
      totalSourcePages: 2,
      maxPages: resolveMaxCoursePages(),
      totalSourceItems: allCourses.length,
      duplicateRowsRemoved: deduped.duplicateRowsRemoved,
      exceededMaxPages: false,
    },
    ...paged,
  };
}
