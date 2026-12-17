'use client';

import { memo } from 'react';
import { CalendarDays, RefreshCw, RotateCcw, Search } from 'lucide-react';
import type {
  InternalMarksFilterState,
  InternalMarksTermOption,
} from '../../lib/internal_marks_types';

export const MarksFilters = memo(function MarksFilters({
  termYears,
  termSemesters,
  selectedTermYear,
  selectedTermSemester,
  loadingTerms,
  loadingMarks,
  hasLoadedTermData,
  filters,
  availableYears,
  availableSemesters,
  availableComponents,
  showPublicationFilter,
  onSelectTermYear,
  onSelectTermSemester,
  onLoadTerm,
  onFilterChange,
  onResetAll,
}: {
  termYears: readonly InternalMarksTermOption[];
  termSemesters: readonly InternalMarksTermOption[];
  selectedTermYear: string;
  selectedTermSemester: string;
  loadingTerms: boolean;
  loadingMarks: boolean;
  hasLoadedTermData: boolean;
  filters: InternalMarksFilterState;
  availableYears: readonly string[];
  availableSemesters: readonly string[];
  availableComponents: readonly string[];
  showPublicationFilter: boolean;
  onSelectTermYear: (value: string) => void;
  onSelectTermSemester: (value: string) => void;
  onLoadTerm: () => void;
  onFilterChange: (patch: Partial<InternalMarksFilterState>) => void;
  onResetAll: () => void;
}) {
  const yearChoices = availableYears.length
    ? availableYears
    : termYears.map((y) => y.label);
  const semesterChoices = availableSemesters.length
    ? availableSemesters
    : termSemesters.map((s) => s.label);

  const hasClientFilter =
    Boolean(filters.search.trim()) ||
    filters.academicYear !== 'all' ||
    filters.semester !== 'all' ||
    filters.componentName !== 'all' ||
    filters.publicationFilter !== 'all';

  return (
    <section className="at-panel at-marks-controls" aria-label="Academic session and marks filters">
      <div className="at-marks-session-row">
        <div className="at-term-card-heading">
          <div className="at-term-icon">
            <CalendarDays size={19} />
          </div>
          <div>
            <strong>Academic session query</strong>
            <p>Select year &amp; semester from Course Internals (Odd Sem, Even Sem, Term3).</p>
          </div>
        </div>

        <div className="at-term-controls">
          <label>
            Academic Year
            <select
              aria-label="Course Internals academic year"
              value={selectedTermYear}
              disabled={loadingTerms || loadingMarks || termYears.length === 0}
              onChange={(e) => onSelectTermYear(e.target.value)}>
              <option value="">{loadingTerms ? 'Loading years…' : 'All / Current'}</option>
              {termYears.map((opt) => (
                <option key={opt.value} value={opt.label}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label>
            Semester
            <select
              aria-label="Course Internals semester"
              value={selectedTermSemester}
              disabled={loadingTerms || loadingMarks || termSemesters.length === 0}
              onChange={(e) => onSelectTermSemester(e.target.value)}>
              <option value="">{loadingTerms ? 'Loading semesters…' : 'All / Current'}</option>
              {termSemesters.map((opt) => (
                <option key={opt.value} value={opt.label}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className="at-btn at-btn-primary"
            disabled={loadingTerms || loadingMarks}
            onClick={onLoadTerm}>
            <RefreshCw size={15} className={loadingMarks ? 'at-spin-icon' : ''} />
            {loadingMarks ? 'Loading…' : 'Search'}
          </button>
        </div>
      </div>

      {hasLoadedTermData && (
        <div className="at-marks-filter-bar">
          <div className="at-search-box">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              value={filters.search}
              placeholder="Search course code, name, or component..."
              aria-label="Search internal marks courses"
              onChange={(e) => onFilterChange({ search: e.target.value })}
            />
          </div>

          {yearChoices.length > 1 && (
            <select
              className="at-marks-select"
              aria-label="Filter loaded academic year"
              value={filters.academicYear}
              onChange={(e) => onFilterChange({ academicYear: e.target.value })}>
              <option value="all">All loaded years</option>
              {yearChoices.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          )}

          {semesterChoices.length > 1 && (
            <select
              className="at-marks-select"
              aria-label="Filter loaded semester"
              value={filters.semester}
              onChange={(e) => onFilterChange({ semester: e.target.value })}>
              <option value="all">All loaded semesters</option>
              {semesterChoices.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}

          <select
            className="at-marks-select"
            aria-label="Filter by evaluation component"
            value={filters.componentName}
            onChange={(e) => onFilterChange({ componentName: e.target.value })}>
            <option value="all">All components</option>
            {availableComponents.map((comp) => (
              <option key={comp} value={comp}>
                {comp}
              </option>
            ))}
          </select>

          {showPublicationFilter && (
            <select
              className="at-marks-select"
              aria-label="Filter by publication status"
              value={filters.publicationFilter}
              onChange={(e) =>
                onFilterChange({
                  publicationFilter: e.target.value as InternalMarksFilterState['publicationFilter'],
                })
              }>
              <option value="all">All statuses</option>
              <option value="published">Marks available</option>
              <option value="unpublished">Unavailable / Not published</option>
            </select>
          )}

          <button
            type="button"
            className="at-btn at-btn-outline at-btn-sm"
            disabled={!hasClientFilter && !selectedTermYear && !selectedTermSemester}
            onClick={onResetAll}>
            <RotateCcw size={14} /> Reset
          </button>
        </div>
      )}
    </section>
  );
});
