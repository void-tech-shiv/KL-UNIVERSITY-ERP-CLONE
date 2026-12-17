'use client';

import { useState } from 'react';
import {
  AlertCircle, AlertTriangle, BookOpen, CalendarDays, ChevronDown, ChevronLeft,
  ChevronRight, GraduationCap, History, Layers, RefreshCw, Search, UserCheck,
} from 'lucide-react';
import { PROFILE_LTPS_META } from '../../lib/profile_helpers';
import type {
  CourseSourcePaginationMeta,
  ProfileCourseGroup,
  ProfileCoursesStats,
  ProfileLTPS,
} from '../../lib/profile_types';
import { EmptyState } from '../EmptyState';
import { LoadingSkeleton } from '../LoadingSkeleton';
import { StatCard } from '../StatCard';

const LTPS_FILTERS: Array<{ value: ProfileLTPS | 'ALL'; label: string }> = [
  { value: 'ALL', label: 'All LTPS' },
  { value: 'L', label: 'L · Lecture' },
  { value: 'T', label: 'T · Tutorial' },
  { value: 'P', label: 'P · Practical' },
  { value: 'S', label: 'S · Skill' },
];

function describeCoursesError(code?: string): { tag: string; title: string } {
  switch (code) {
    case '401':
    case 'UPSTREAM_LOGIN':
    case 'CRS_LOGIN_PAGE':
      return { tag: 'Session Expired', title: 'ERP session has expired' };
    case '503':
    case 'ERP_PRIVATE_DISABLED':
      return { tag: 'Integration Unavailable', title: 'Live ERP integration is unavailable' };
    case 'COURSES_PARTIAL_FAILURE':
      return { tag: 'Incomplete Data', title: 'Could not load all course pages' };
    case 'CRS_FORBIDDEN':
    case 'CRS_HTTP_403':
      return { tag: 'Access Denied', title: 'ERP denied access to courses' };
    case 'CRS_TIMEOUT':
      return { tag: 'Request Timed Out', title: 'ERP courses request timed out' };
    case 'CRS_UPSTREAM_ERROR':
    case 'CRS_REDIRECT':
      return { tag: 'Upstream Error', title: 'Could not reach KL ERP courses' };
    case 'CRS_HEADER_CHANGED':
    case 'CRS_NO_TABLE':
    case 'CRS_CSRF':
    case 'CRS_EMPTY_BODY':
    case 'UPSTREAM_TAB_UNVERIFIED':
      return { tag: 'Unverified Response', title: 'ERP courses response could not be verified' };
    case 'UPSTREAM_ACCOUNT_MISMATCH':
      return { tag: 'Session Mismatch', title: 'Course data belonged to another account' };
    default:
      return { tag: 'Courses Unavailable', title: 'Could not load registered courses' };
  }
}

export function ProfileCoursesTab({
  loaded,
  loading,
  error,
  errorCode,
  stats,
  paginationMeta,
  availableYears,
  availableSemesters,
  configuredYear,
  configuredSemester,
  groups,
  totalRows,
  totalGroups,
  page,
  totalPages,
  search,
  academicYear,
  semester,
  ltps,
  onSearchChange,
  onYearChange,
  onSemesterChange,
  onLtpsChange,
  onPageChange,
  onShowCurrentTerm,
  onShowAllCourses,
  onResetFilters,
  onRetry,
}: {
  loaded: boolean;
  loading: boolean;
  error: string;
  errorCode?: string;
  stats: ProfileCoursesStats;
  paginationMeta: CourseSourcePaginationMeta | null;
  availableYears: readonly string[];
  availableSemesters: readonly string[];
  configuredYear: string;
  configuredSemester: string;
  groups: readonly ProfileCourseGroup[];
  totalRows: number;
  totalGroups: number;
  page: number;
  totalPages: number;
  search: string;
  academicYear: string;
  semester: string;
  ltps: ProfileLTPS | 'ALL';
  onSearchChange: (next: string) => void;
  onYearChange: (next: string) => void;
  onSemesterChange: (next: string) => void;
  onLtpsChange: (next: ProfileLTPS | 'ALL') => void;
  onPageChange: (next: number) => void;
  onShowCurrentTerm: () => void;
  onShowAllCourses: () => void;
  onResetFilters: () => void;
  onRetry: () => void;
}) {
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  if (loading && !loaded) {
    return (
      <div className="at-profile-stack">
        <LoadingSkeleton rows={4} variant="cards" label="Loading course statistics" />
        <LoadingSkeleton rows={4} variant="list" label="Loading registered courses" />
      </div>
    );
  }

  if (error && !loaded) {
    const errMeta = describeCoursesError(errorCode);
    return (
      <EmptyState
        icon={<AlertCircle size={22} />}
        tag={errMeta.tag}
        title={errMeta.title}
        description={error}
        action={
          <button type="button" className="at-btn at-btn-primary at-btn-sm" onClick={onRetry}>
            <RefreshCw size={15} /> Retry
          </button>
        }
      />
    );
  }

  if (!loaded) {
    return null;
  }

  const isViewingAllCourses =
    academicYear === 'all' ||
    semester === 'all' ||
    (Boolean(configuredYear) &&
      Boolean(configuredSemester) &&
      (academicYear !== configuredYear || semester !== configuredSemester));

  function toggleGroup(key: string) {
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  return (
    <div className="at-profile-stack">
      <section className="at-profile-stats-grid" aria-label="Courses statistics">
        <StatCard
          label="Total Unique Courses"
          value={stats.totalUniqueCourses}
          tone="mint"
          icon={<BookOpen size={20} />}
          meta="Across complete history"
        />
        <StatCard
          label="Total LTPS Records"
          value={stats.totalLtpsRecords}
          tone="sky"
          icon={<Layers size={20} />}
          meta={
            paginationMeta
              ? `${paginationMeta.pagesFetched} ERP page${paginationMeta.pagesFetched === 1 ? '' : 's'} aggregated`
              : 'All preserved rows'
          }
        />
        <StatCard
          label="Current Semester Courses"
          value={stats.currentSemesterCourses}
          tone="lavender"
          icon={<GraduationCap size={20} />}
          meta={
            configuredYear && configuredSemester
              ? `${configuredYear} · ${configuredSemester}`
              : 'Current semester'
          }
        />
        <StatCard
          label="Academic Years"
          value={stats.academicYearsAvailable}
          tone="peach"
          icon={<CalendarDays size={20} />}
          meta={
            availableYears.length || availableSemesters.length
              ? `${availableYears.join(', ') || 'None'} · ${availableSemesters.length} sem (${availableSemesters.join(', ') || 'None'})`
              : 'None listed'
          }
        />
      </section>

      {paginationMeta?.exceededMaxPages && (
        <div className="at-profile-warn" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>
            ERP source reports <strong>{paginationMeta.totalSourcePages}</strong> pages (
            {paginationMeta.totalSourceItems} items), exceeding the configured limit of{' '}
            <strong>{paginationMeta.maxPages}</strong> pages. Showing aggregated records from the first{' '}
            {paginationMeta.pagesFetched} pages only.
          </span>
        </div>
      )}

      <section className="at-card at-profile-courses-controls">
        <div className="at-profile-courses-head">
          <div>
            <h2>Unified Courses</h2>
            <p>
              Combined across all ERP pages and grouped by academic year, semester, and course code.
            </p>
          </div>
          <div className="at-seg-tabs" role="group" aria-label="Course view scope">
            <button
              type="button"
              className={!isViewingAllCourses ? 'active' : ''}
              onClick={onShowCurrentTerm}>
              Current Semester
            </button>
            <button
              type="button"
              className={isViewingAllCourses ? 'active' : ''}
              onClick={onShowAllCourses}>
              <History size={14} /> All Courses
            </button>
          </div>
        </div>

        <div className="at-profile-filter-grid">
          <label className="at-profile-search-box">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              value={search}
              placeholder="Search course code, name, faculty or section..."
              aria-label="Search registered courses"
              onChange={(e) => onSearchChange(e.target.value)}
            />
          </label>

          <select
            aria-label="Filter by academic year"
            value={academicYear}
            onChange={(e) => onYearChange(e.target.value)}>
            <option value="all">All academic years</option>
            {availableYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by semester"
            value={semester}
            onChange={(e) => onSemesterChange(e.target.value)}>
            <option value="all">All semesters</option>
            {availableSemesters.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="at-profile-ltps-bar">
          <div className="at-profile-ltps-pills" role="group" aria-label="Filter by LTPS">
            {LTPS_FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                className={'at-filter-chip ' + (ltps === item.value ? 'active' : '')}
                aria-pressed={ltps === item.value}
                onClick={() => onLtpsChange(item.value)}>
                {item.label}
              </button>
            ))}
          </div>
          <span className="at-profile-courses-count">
            Showing {totalGroups} course{totalGroups === 1 ? '' : 's'} ({totalRows} LTPS records)
            {paginationMeta && paginationMeta.duplicateRowsRemoved > 0
              ? ` · ${paginationMeta.duplicateRowsRemoved} duplicate removed`
              : ''}
          </span>
        </div>
      </section>

      {error && (
        <div className="at-message at-message-error" role="alert">
          {error}
        </div>
      )}

      {groups.length === 0 ? (
        <EmptyState
          compact
          icon={<BookOpen size={20} />}
          title={
            stats.totalLtpsRecords === 0
              ? 'No registered courses found'
              : 'No courses match your filters'
          }
          description={
            stats.totalLtpsRecords === 0
              ? 'KL ERP returned zero course registration records for your account.'
              : 'Try switching to All Courses or clearing the search and LTPS filters.'
          }
          action={
            stats.totalLtpsRecords === 0 ? (
              <button type="button" className="at-btn at-btn-ghost at-btn-sm" onClick={onRetry}>
                Refresh Courses
              </button>
            ) : (
              <button type="button" className="at-btn at-btn-ghost at-btn-sm" onClick={onResetFilters}>
                Show All Courses
              </button>
            )
          }
        />
      ) : (
        <div className="at-profile-course-list" aria-busy={loading}>
          {groups.map((group) => {
            const expanded = Boolean(expandedGroups[group.groupKey]);
            return (
              <article key={group.groupKey} className="at-card at-profile-course-card">
                <button
                  type="button"
                  className="at-profile-course-head"
                  aria-expanded={expanded}
                  onClick={() => toggleGroup(group.groupKey)}>
                  <div className="at-profile-course-title-col">
                    <div className="at-profile-course-meta-row">
                      <span className="at-pill at-pill--sky">{group.courseCode}</span>
                      <span className="at-pill at-pill--neutral">
                        {group.academicYear} · {group.semester}
                      </span>
                      {group.year && <span className="at-pill at-pill--lavender">{group.year}</span>}
                    </div>
                    <h3>{group.courseName}</h3>
                  </div>

                  <div className="at-profile-course-right">
                    <div className="at-profile-ltps-summary">
                      {group.components.map((comp) => (
                        <span
                          key={comp.id}
                          title={`${comp.ltps} — ${PROFILE_LTPS_META[comp.ltps].label}`}
                          className={'at-ltps-badge at-ltps-badge--' + comp.ltps}>
                          {comp.ltps === 'Unknown' ? '—' : comp.ltps}
                        </span>
                      ))}
                    </div>
                    <span className="at-profile-comp-count">
                      {group.components.length} component{group.components.length === 1 ? '' : 's'}
                    </span>
                    <ChevronDown
                      size={18}
                      className={'at-chevron ' + (expanded ? 'is-open' : '')}
                      aria-hidden="true"
                    />
                  </div>
                </button>

                {expanded && (
                  <div className="at-profile-course-details">
                    {group.components.map((comp) => (
                      <div key={comp.id} className="at-profile-comp-row">
                        <div className="at-profile-comp-part">
                          <span className={'at-ltps-badge at-ltps-badge--' + comp.ltps}>
                            {comp.ltps === 'Unknown' ? '—' : comp.ltps}
                          </span>
                          <div>
                            <strong>
                              {comp.ltps === 'Unknown'
                                ? 'LTPS Unspecified'
                                : `${comp.ltps} — ${PROFILE_LTPS_META[comp.ltps].label}`}
                            </strong>
                            <small>
                              {PROFILE_LTPS_META[comp.ltps].weight !== null
                                ? `Weight ${PROFILE_LTPS_META[comp.ltps].weight}%`
                                : 'No attendance weight'}
                            </small>
                          </div>
                        </div>
                        <div className="at-profile-comp-meta">
                          <span>
                            <GraduationCap size={14} aria-hidden="true" /> Year:{' '}
                            <strong>{comp.year || group.year || 'Not specified'}</strong>
                          </span>
                          <span>
                            <BookOpen size={14} aria-hidden="true" /> Section:{' '}
                            <strong>{comp.section}</strong>
                          </span>
                          <span>
                            <UserCheck size={14} aria-hidden="true" /> Faculty:{' '}
                            <strong>{comp.facultyName}</strong>
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <nav className="at-card at-profile-pagination" aria-label="Courses pagination">
          <button
            type="button"
            className="at-btn at-btn-ghost at-btn-sm"
            disabled={loading || page <= 1}
            onClick={() => onPageChange(page - 1)}>
            <ChevronLeft size={15} /> Previous
          </button>
          <span className="at-profile-page-status">
            Page <strong>{page}</strong> of <strong>{totalPages}</strong>
          </span>
          <button
            type="button"
            className="at-btn at-btn-ghost at-btn-sm"
            disabled={loading || page >= totalPages}
            onClick={() => onPageChange(page + 1)}>
            Next <ChevronRight size={15} />
          </button>
        </nav>
      )}
    </div>
  );
}
