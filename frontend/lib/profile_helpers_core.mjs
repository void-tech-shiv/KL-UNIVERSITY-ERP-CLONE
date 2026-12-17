const LTPS_ORDER = { L: 0, T: 1, P: 2, S: 3, Unknown: 4 };

const SEM_PRIORITY = {
  'Summer Term': 3,
  'Even Sem': 2,
  'Odd Sem': 1,
};

export const PROFILE_LTPS_META = {
  L: { label: 'Lecture', weight: 100 },
  T: { label: 'Tutorial', weight: 50 },
  P: { label: 'Practical', weight: 50 },
  S: { label: 'Skill', weight: 25 },
  Unknown: { label: 'Unspecified', weight: null },
};

export function normalizeLtps(value) {
  const clean = String(value || '').trim().toUpperCase();
  if (clean === 'L' || clean === 'LECTURE') return 'L';
  if (clean === 'T' || clean === 'TUTORIAL') return 'T';
  if (clean === 'P' || clean === 'PRACTICAL') return 'P';
  if (clean === 'S' || clean === 'SKILL') return 'S';
  return null;
}

/**
 * Strip unwanted leading colons/separators and normalize repeated whitespace/line breaks
 * without altering internal characters or date/name formatting.
 */
export function normalizeProfileFieldValue(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[:;\s]+/, '')
    .trim();
}

export function profileInitials(fullName, universityId) {
  const parts = String(fullName || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  const cleanId = String(universityId || '').trim();
  return cleanId ? cleanId.slice(-2).toUpperCase() : 'ST';
}

export function listTermOptions(courses) {
  const yearSet = new Set();
  const semSet = new Set();
  const studyYearSet = new Set();
  for (const c of courses) {
    if (c.academicYear) yearSet.add(c.academicYear);
    if (c.semester) semSet.add(c.semester);
    if (c.year) studyYearSet.add(c.year);
  }
  const availableYears = [...yearSet].sort((a, b) => {
    if (a === 'Unknown') return 1;
    if (b === 'Unknown') return -1;
    return b.localeCompare(a);
  });
  const availableSemesters = [...semSet].sort((a, b) => {
    if (a === 'Unknown') return 1;
    if (b === 'Unknown') return -1;
    return (SEM_PRIORITY[b] ?? 0) - (SEM_PRIORITY[a] ?? 0) || a.localeCompare(b);
  });
  const availableStudyYears = [...studyYearSet].sort((a, b) => b.localeCompare(a));
  return { availableYears, availableSemesters, availableStudyYears };
}

function normYearKey(year) {
  const clean = String(year || '').trim().toLowerCase();
  const match = clean.match(/^(\d{4})\s*-\s*(\d{2}|\d{4})$/);
  if (!match) return clean;
  const end = match[2].length === 2 ? match[1].slice(0, 2) + match[2] : match[2];
  return `${match[1]}-${end}`;
}

function normSemKey(sem) {
  const clean = String(sem || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (clean === 'odd' || clean === 'odd sem' || clean === 'odd semester' || clean === '1' || clean === 'i') {
    return 'odd';
  }
  if (clean === 'even' || clean === 'even sem' || clean === 'even semester' || clean === '2' || clean === 'ii') {
    return 'even';
  }
  if (clean === 'summer' || clean === 'summer term' || clean === 'summer sem' || clean === '3' || clean === 'iii') {
    return 'summer';
  }
  return clean;
}

/**
 * Use the student's configured current semester when present in loaded courses,
 * otherwise fall back to the newest term available in the aggregated dataset.
 */
export function resolveCurrentTerm(courses, preferredYear, preferredSemester) {
  const { availableYears, availableSemesters } = listTermOptions(courses);
  const pYear = normYearKey(preferredYear);
  const pSem = normSemKey(preferredSemester);
  if (pYear && pSem) {
    const matched = courses.find(
      (c) => normYearKey(c.academicYear) === pYear && normSemKey(c.semester) === pSem,
    );
    if (matched) {
      return { currentAcademicYear: matched.academicYear, currentSemester: matched.semester };
    }
  }
  const topYear = availableYears[0] || '';
  const forTopYear = courses.filter((c) => c.academicYear === topYear);
  const semForTop = listTermOptions(forTopYear).availableSemesters[0] || availableSemesters[0] || '';
  return { currentAcademicYear: topYear, currentSemester: semForTop };
}

/**
 * Group course records matching Academic Year, Semester, and Course Code into one course card.
 * Preserves different faculty names, sections, years, and individual LTPS components.
 * Never merges the same course code across different semesters.
 */
export function groupCoursesByCodeAndTerm(courses) {
  const map = new Map();
  for (const row of courses) {
    const groupKey = `${row.academicYear}|${row.semester}|${row.courseCode}`;
    const existing = map.get(groupKey);
    const component = {
      id: row.id,
      ltps: row.ltps,
      section: row.section,
      facultyName: row.facultyName,
      year: row.year,
    };
    if (existing) {
      existing.components.push(component);
      if (existing.courseName === existing.courseCode && row.courseName) {
        existing.courseName = row.courseName;
      }
      if (existing.year === 'Not specified' && row.year && row.year !== 'Not specified') {
        existing.year = row.year;
      }
    } else {
      map.set(groupKey, {
        groupKey,
        year: row.year,
        academicYear: row.academicYear,
        semester: row.semester,
        courseCode: row.courseCode,
        courseName: row.courseName,
        components: [component],
      });
    }
  }
  const groups = [...map.values()];
  for (const group of groups) {
    group.components.sort(
      (a, b) =>
        (LTPS_ORDER[a.ltps] ?? 9) - (LTPS_ORDER[b.ltps] ?? 9) ||
        a.section.localeCompare(b.section) ||
        a.facultyName.localeCompare(b.facultyName),
    );
  }
  groups.sort(
    (a, b) =>
      b.academicYear.localeCompare(a.academicYear) ||
      (SEM_PRIORITY[b.semester] ?? 0) - (SEM_PRIORITY[a.semester] ?? 0) ||
      a.courseCode.localeCompare(b.courseCode),
  );
  return groups;
}

/**
 * Compute dynamic statistics strictly from the complete aggregated dataset.
 */
export function computeProfileCourseStats(allCourses, currentAcademicYear, currentSemester) {
  const uniqueCodes = new Set();
  const years = new Set();
  const currentSemCodes = new Set();
  for (const row of allCourses) {
    if (row.courseCode) uniqueCodes.add(row.courseCode);
    if (row.academicYear && row.academicYear !== 'Unknown') years.add(row.academicYear);
    if (
      currentAcademicYear &&
      currentSemester &&
      row.academicYear === currentAcademicYear &&
      row.semester === currentSemester
    ) {
      currentSemCodes.add(row.courseCode);
    }
  }
  return {
    totalUniqueCourses: uniqueCodes.size,
    totalLtpsRecords: allCourses.length,
    currentSemesterCourses: currentSemCodes.size,
    academicYearsAvailable: years.size,
  };
}

export const DEFAULT_MAX_COURSE_PAGES = 10;
const ABSOLUTE_MAX_COURSE_PAGES = 25;

export function resolveMaxCoursePages(override) {
  if (typeof override === 'number' && Number.isInteger(override) && override >= 1) {
    return Math.min(override, ABSOLUTE_MAX_COURSE_PAGES);
  }
  const envVal = Number(
    (typeof process !== 'undefined' && process.env && process.env.ERP_COURSES_MAX_PAGES) || '',
  );
  if (Number.isInteger(envVal) && envVal >= 1 && envVal <= ABSOLUTE_MAX_COURSE_PAGES) {
    return envVal;
  }
  return DEFAULT_MAX_COURSE_PAGES;
}

export function deduplicateCourseRows(rows) {
  const seen = new Set();
  const unique = [];
  let duplicateRowsRemoved = 0;
  for (const row of rows) {
    const key = [
      String(row.academicYear || '').toLowerCase(),
      String(row.semester || '').toLowerCase(),
      String(row.courseCode || '').toLowerCase(),
      String(row.ltps || '').toLowerCase(),
      String(row.section || '').toLowerCase(),
      String(row.facultyName || '').toLowerCase(),
      String(row.year || '').toLowerCase(),
    ].join('|');
    if (seen.has(key)) {
      duplicateRowsRemoved += 1;
      continue;
    }
    seen.add(key);
    unique.push(row);
  }
  return { records: unique, duplicateRowsRemoved };
}

export function filterAndPaginateProfileCourses(allCourses, query = {}) {
  const term = String(query.search || '').trim().toLowerCase();
  const yearFilter = String(query.academicYear || '').trim();
  const semFilter = String(query.semester || '').trim();
  const ltpsFilter = query.ltps && query.ltps !== 'ALL' ? query.ltps : 'ALL';

  const filteredRows = allCourses.filter((row) => {
    if (yearFilter && yearFilter !== 'all' && row.academicYear !== yearFilter) return false;
    if (semFilter && semFilter !== 'all' && row.semester !== semFilter) return false;
    if (ltpsFilter !== 'ALL' && row.ltps !== ltpsFilter) return false;
    if (term) {
      const hay = `${row.courseCode} ${row.courseName} ${row.facultyName} ${row.section}`.toLowerCase();
      if (!hay.includes(term)) return false;
    }
    return true;
  });

  const allGroups = groupCoursesByCodeAndTerm(filteredRows);
  const rawPageSize = Number(query.pageSize);
  const pageSize =
    Number.isInteger(rawPageSize) && rawPageSize >= 1 && rawPageSize <= 200 ? rawPageSize : 6;
  const totalGroups = allGroups.length;
  const totalPages = Math.max(1, Math.ceil(totalGroups / pageSize));
  const rawPage = Number(query.page);
  const page =
    Number.isInteger(rawPage) && rawPage >= 1 ? Math.min(rawPage, totalPages) : 1;

  const start = (page - 1) * pageSize;
  const pagedGroups = allGroups.slice(start, start + pageSize);
  const pagedIds = new Set(pagedGroups.flatMap((g) => g.components.map((c) => c.id)));
  const pagedRows = filteredRows.filter((r) => pagedIds.has(r.id));

  return {
    totalRows: filteredRows.length,
    totalGroups,
    page,
    pageSize,
    totalPages,
    groups: pagedGroups,
    courses: pagedRows,
  };
}
