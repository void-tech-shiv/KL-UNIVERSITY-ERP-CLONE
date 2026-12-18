'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Info, RefreshCw, ShieldAlert, UserRound } from 'lucide-react';
import {
  fetchProfileCourses,
  fetchProfileDiscipline,
  fetchProfileOverview,
  ProfileApiError,
} from '../lib/client/profile_api';
import { useDebouncedValue } from '../lib/client/use_debounced_value';
import {
  computeProfileCourseStats,
  filterAndPaginateProfileCourses,
  resolveCurrentTerm,
} from '../lib/profile_helpers';
import type {
  DisciplineResponse,
  ProfileCoursesResponse,
  ProfileLTPS,
  ProfileResponse,
  ProfileTabKey,
} from '../lib/profile_types';
import { ProfileCoursesTab } from '../components/profile/ProfileCoursesTab';
import { ProfileDisciplineTab } from '../components/profile/ProfileDisciplineTab';
import { ProfileOverviewTab } from '../components/profile/ProfileOverviewTab';

const TABS: Array<{ key: ProfileTabKey; label: string; icon: typeof UserRound }> = [
  { key: 'overview', label: 'Overview', icon: UserRound },
  { key: 'discipline', label: 'Discipline Issues', icon: ShieldAlert },
  { key: 'courses', label: 'Courses', icon: BookOpen },
];

export default memo(function ProfileScreen({
  studentId,
  preferredYear = '',
  preferredSemester = '',
  activeTab: controlledTab,
  onTabChange,
  sharedOverview,
  sharedOverviewLoading,
  sharedOverviewError,
  sharedOverviewErrorCode,
  onRefreshOverview,
}: {
  studentId: string;
  preferredYear?: string;
  preferredSemester?: string;
  activeTab?: ProfileTabKey;
  onTabChange?: (next: ProfileTabKey) => void;
  sharedOverview?: ProfileResponse | null;
  sharedOverviewLoading?: boolean;
  sharedOverviewError?: string;
  sharedOverviewErrorCode?: string;
  onRefreshOverview?: () => void;
}) {
  const [uncontrolledTab, setUncontrolledTab] = useState<ProfileTabKey>('overview');
  const activeTab = controlledTab ?? uncontrolledTab;
  const setActiveTab = useCallback(
    (next: ProfileTabKey) => {
      if (onTabChange) onTabChange(next);
      else setUncontrolledTab(next);
    },
    [onTabChange],
  );
  const [visitedTabs, setVisitedTabs] = useState<Set<ProfileTabKey>>(() => new Set(['overview']));

  useEffect(() => {
    setVisitedTabs((prev) => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });
  }, [activeTab]);

  const [overviewData, setOverviewData] = useState<ProfileResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState('');
  const [overviewErrorCode, setOverviewErrorCode] = useState('');

  const [disciplineData, setDisciplineData] = useState<DisciplineResponse | null>(null);
  const [disciplineLoading, setDisciplineLoading] = useState(false);
  const [disciplineError, setDisciplineError] = useState('');
  const [disciplineErrorCode, setDisciplineErrorCode] = useState('');

  const [coursesData, setCoursesData] = useState<ProfileCoursesResponse | null>(null);
  const [coursesLoading, setCoursesLoading] = useState(false);
  const [coursesError, setCoursesError] = useState('');
  const [coursesErrorCode, setCoursesErrorCode] = useState('');

  const [search, setSearch] = useState('');
  const [academicYear, setAcademicYear] = useState<string>('');
  const [semester, setSemester] = useState<string>('');
  const [ltps, setLtps] = useState<ProfileLTPS | 'ALL'>('ALL');
  const [page, setPage] = useState(1);

  const [overviewNonce, setOverviewNonce] = useState(0);
  const [disciplineNonce, setDisciplineNonce] = useState(0);
  const [coursesNonce, setCoursesNonce] = useState(0);
  const fetchedNonces = useRef({ overview: -1, discipline: -1, courses: -1 });

  const loadOverview = useCallback(async (signal?: AbortSignal) => {
    setOverviewLoading(true);
    setOverviewError('');
    setOverviewErrorCode('');
    try {
      const res = await fetchProfileOverview(signal);
      if (!signal?.aborted) setOverviewData(res);
    } catch (e) {
      if (!signal?.aborted) {
        setOverviewError(e instanceof Error ? e.message : 'Unable to load personal information.');
        setOverviewErrorCode(
          e instanceof ProfileApiError ? e.code || String(e.status) : '',
        );
      }
    } finally {
      if (!signal?.aborted) setOverviewLoading(false);
    }
  }, []);

  const loadDiscipline = useCallback(async (signal?: AbortSignal, forceRefresh = false) => {
    setDisciplineLoading(true);
    setDisciplineError('');
    setDisciplineErrorCode('');
    try {
      const res = await fetchProfileDiscipline(signal, forceRefresh);
      if (!signal?.aborted) setDisciplineData(res);
    } catch (e) {
      if (!signal?.aborted) {
        setDisciplineError(
          e instanceof Error ? e.message : 'Unable to load disciplinary records.',
        );
        setDisciplineErrorCode(
          e instanceof ProfileApiError ? e.code || String(e.status) : '',
        );
      }
    } finally {
      if (!signal?.aborted) setDisciplineLoading(false);
    }
  }, []);

  const loadCourses = useCallback(
    async (signal?: AbortSignal, forceRefresh = false) => {
      setCoursesLoading(true);
      setCoursesError('');
      setCoursesErrorCode('');
      try {
        const res = await fetchProfileCourses({}, signal, forceRefresh);
        if (!signal?.aborted) {
          setCoursesData(res);
          const resolved = resolveCurrentTerm(res.courses, preferredYear, preferredSemester);
          setAcademicYear((prev) => prev || resolved.currentAcademicYear || 'all');
          setSemester((prev) => prev || resolved.currentSemester || 'all');
        }
      } catch (e) {
        if (!signal?.aborted) {
          setCoursesError(e instanceof Error ? e.message : 'Could not fetch courses.');
          setCoursesErrorCode(
            e instanceof ProfileApiError ? e.code || String(e.status) : '',
          );
        }
      } finally {
        if (!signal?.aborted) setCoursesLoading(false);
      }
    },
    [preferredYear, preferredSemester],
  );

  // Wipe transient in-memory data cleanly whenever the authenticated student changes.
  useEffect(() => {
    fetchedNonces.current = { overview: -1, discipline: -1, courses: -1 };
    setOverviewData(null);
    setDisciplineData(null);
    setCoursesData(null);
    setOverviewError('');
    setOverviewErrorCode('');
    setDisciplineError('');
    setDisciplineErrorCode('');
    setCoursesError('');
    setCoursesErrorCode('');
    setAcademicYear('');
    setSemester('');
    setSearch('');
    setLtps('ALL');
    setPage(1);
    setVisitedTabs(new Set(['overview']));
    setUncontrolledTab('overview');
  }, [studentId]);

  const effectiveOverviewData = onRefreshOverview ? sharedOverview ?? null : overviewData;
  const effectiveOverviewLoading = onRefreshOverview ? Boolean(sharedOverviewLoading) : overviewLoading;
  const effectiveOverviewError = onRefreshOverview ? sharedOverviewError || '' : overviewError;
  const effectiveOverviewErrorCode = onRefreshOverview
    ? sharedOverviewErrorCode || ''
    : overviewErrorCode;

  // Fetch Overview once on mount or when explicitly refreshed (unless managed by AttendanceWorkspace).
  useEffect(() => {
    if (onRefreshOverview) return;
    if (fetchedNonces.current.overview === overviewNonce && overviewData) return;
    fetchedNonces.current.overview = overviewNonce;
    const controller = new AbortController();
    void loadOverview(controller.signal);
    return () => controller.abort();
  }, [studentId, overviewNonce, loadOverview, onRefreshOverview]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch Discipline only when Discipline tab is active and not yet loaded (or refreshed).
  useEffect(() => {
    if (activeTab !== 'discipline') return;
    if (fetchedNonces.current.discipline === disciplineNonce && disciplineData) return;
    fetchedNonces.current.discipline = disciplineNonce;
    const controller = new AbortController();
    void loadDiscipline(controller.signal, disciplineNonce > 0);
    return () => controller.abort();
  }, [activeTab, studentId, disciplineNonce, loadDiscipline]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch aggregated Courses dataset once when Courses tab is active (no re-fetch on filter/page changes).
  useEffect(() => {
    if (activeTab !== 'courses') return;
    if (fetchedNonces.current.courses === coursesNonce && coursesData) return;
    fetchedNonces.current.courses = coursesNonce;
    const controller = new AbortController();
    void loadCourses(controller.signal, coursesNonce > 0);
    return () => controller.abort();
  }, [activeTab, studentId, coursesNonce, loadCourses]); // eslint-disable-line react-hooks/exhaustive-deps

  const configuredTerm = useMemo(() => {
    if (!coursesData) return { currentAcademicYear: '', currentSemester: '' };
    return resolveCurrentTerm(coursesData.courses, preferredYear, preferredSemester);
  }, [coursesData, preferredYear, preferredSemester]);

  const computedStats = useMemo(() => {
    if (!coursesData) {
      return {
        totalUniqueCourses: 0,
        totalLtpsRecords: 0,
        currentSemesterCourses: 0,
        academicYearsAvailable: 0,
      };
    }
    return computeProfileCourseStats(
      coursesData.courses,
      configuredTerm.currentAcademicYear,
      configuredTerm.currentSemester,
    );
  }, [coursesData, configuredTerm]);

  const debouncedSearch = useDebouncedValue(search, 160);

  const filteredView = useMemo(() => {
    if (!coursesData) {
      return {
        totalRows: 0,
        totalGroups: 0,
        page: 1,
        pageSize: 6,
        totalPages: 1,
        groups: [],
        courses: [],
      };
    }
    return filterAndPaginateProfileCourses(coursesData.courses, {
      search: debouncedSearch,
      academicYear: academicYear || configuredTerm.currentAcademicYear || 'all',
      semester: semester || configuredTerm.currentSemester || 'all',
      ltps,
      page,
      pageSize: 6,
    });
  }, [coursesData, debouncedSearch, academicYear, semester, ltps, page, configuredTerm]);

  const anyBusy =
    (activeTab === 'overview' && effectiveOverviewLoading) ||
    (activeTab === 'discipline' && disciplineLoading) ||
    (activeTab === 'courses' && coursesLoading);

  const activeNote =
    (activeTab === 'overview' && effectiveOverviewData?.upstreamNote) ||
    (activeTab === 'discipline' && disciplineData?.upstreamNote) ||
    (activeTab === 'courses' && coursesData?.upstreamNote) ||
    '';

  function handleRefreshActive() {
    if (activeTab === 'overview') {
      if (onRefreshOverview) onRefreshOverview();
      else setOverviewNonce((n) => n + 1);
    } else if (activeTab === 'discipline') setDisciplineNonce((n) => n + 1);
    else setCoursesNonce((n) => n + 1);
  }

  return (
    <div className="at-profile-page">
      <div className="at-page-intro">
        <div>
          <div className="at-section-label">
            <span className="at-label-dot" /> STUDENT PROFILE
          </div>
          <h1>Student Profile</h1>
          <p>Personal details, disciplinary record status, and registered courses.</p>
        </div>
        <button
          type="button"
          className="at-btn at-btn-primary at-btn-sm"
          disabled={anyBusy}
          onClick={handleRefreshActive}>
          <RefreshCw size={15} className={anyBusy ? 'at-spin-icon' : ''} />
          {anyBusy ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {activeNote && (
        <div className="at-profile-notice" role="status">
          <Info size={16} aria-hidden="true" />
          <span>{activeNote}</span>
        </div>
      )}

      <div className="at-profile-tabs" role="tablist" aria-label="Student Profile sections">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const selected = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={selected}
              className={'at-profile-tab-btn ' + (selected ? 'is-active' : '')}
              onClick={() => setActiveTab(tab.key)}>
              <Icon size={16} aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div role="tabpanel">
        {visitedTabs.has('overview') && (
          <div hidden={activeTab !== 'overview'} aria-hidden={activeTab !== 'overview'}>
            <ProfileOverviewTab
              data={effectiveOverviewData}
              loading={effectiveOverviewLoading}
              error={effectiveOverviewError}
              errorCode={effectiveOverviewErrorCode}
              onRetry={() => {
                if (onRefreshOverview) onRefreshOverview();
                else setOverviewNonce((n) => n + 1);
              }}
            />
          </div>
        )}

        {visitedTabs.has('discipline') && (
          <div hidden={activeTab !== 'discipline'} aria-hidden={activeTab !== 'discipline'}>
            <ProfileDisciplineTab
              data={disciplineData}
              loading={disciplineLoading}
              error={disciplineError}
              errorCode={disciplineErrorCode}
              onRetry={() => setDisciplineNonce((n) => n + 1)}
            />
          </div>
        )}

        {visitedTabs.has('courses') && (
          <div hidden={activeTab !== 'courses'} aria-hidden={activeTab !== 'courses'}>
            <ProfileCoursesTab
              loaded={Boolean(coursesData)}
              loading={coursesLoading}
              error={coursesError}
              errorCode={coursesErrorCode}
              stats={computedStats}
              paginationMeta={coursesData?.pagination || null}
              availableYears={coursesData?.availableYears || []}
              availableSemesters={coursesData?.availableSemesters || []}
              configuredYear={configuredTerm.currentAcademicYear}
              configuredSemester={configuredTerm.currentSemester}
              groups={filteredView.groups}
              totalRows={filteredView.totalRows}
              totalGroups={filteredView.totalGroups}
              page={filteredView.page}
              totalPages={filteredView.totalPages}
              search={search}
              academicYear={academicYear || configuredTerm.currentAcademicYear || 'all'}
              semester={semester || configuredTerm.currentSemester || 'all'}
              ltps={ltps}
              onSearchChange={(next) => {
                setSearch(next);
                setPage(1);
              }}
              onYearChange={(next) => {
                setAcademicYear(next);
                setPage(1);
              }}
              onSemesterChange={(next) => {
                setSemester(next);
                setPage(1);
              }}
              onLtpsChange={(next) => {
                setLtps(next);
                setPage(1);
              }}
              onPageChange={(next) => setPage(next)}
              onShowCurrentTerm={() => {
                setAcademicYear(configuredTerm.currentAcademicYear || 'all');
                setSemester(configuredTerm.currentSemester || 'all');
                setPage(1);
              }}
              onShowAllCourses={() => {
                setAcademicYear('all');
                setSemester('all');
                setPage(1);
              }}
              onResetFilters={() => {
                setSearch('');
                setLtps('ALL');
                setAcademicYear('all');
                setSemester('all');
                setPage(1);
              }}
              onRetry={() => setCoursesNonce((n) => n + 1)}
            />
          </div>
        )}
      </div>
    </div>
  );
});
