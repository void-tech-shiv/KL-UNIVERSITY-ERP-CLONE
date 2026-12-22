'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useDebouncedValue } from '../lib/client/use_debounced_value';
import {
  AlertCircle,
  AlertTriangle,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardList,
  Eye,
  EyeOff,
  FileUp,
  Info,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  fetchInternalMarksComponentDetail,
  fetchInternalMarksReport,
  fetchInternalMarksTerms,
  InternalMarksApiError,
} from '../lib/client/internal_marks_api';
import {
  computeInternalMarksSummary,
  createDetailQueueCoordinator,
  deriveReportState,
  filterInternalMarksCourses,
  mergeComponentWithDetail,
  normalizeMarksSemester,
  parseStudentOwnedInternalMarksReport,
} from '../lib/internal_marks_helpers';
import type {
  EvaluationComponent,
  InternalMarksFilterState,
  InternalMarksResponse,
  InternalMarksTermOption,
  InternalMarksTermsResponse,
} from '../lib/internal_marks_types';
import { CourseMarksCard } from '../components/marks/CourseMarksCard';
import { MarksFilters } from '../components/marks/MarksFilters';
import { MarksSummary } from '../components/marks/MarksSummary';
import { EmptyState } from '../components/EmptyState';
import { LoadingSkeleton } from '../components/LoadingSkeleton';

const DEFAULT_FILTERS: InternalMarksFilterState = {
  search: '',
  academicYear: 'all',
  semester: 'all',
  componentName: 'all',
  publicationFilter: 'all',
};

const SHOW_MARKS_DEV_DIAGNOSTICS = process.env.NODE_ENV !== 'production';

function resolveTermLabel(
  options: readonly InternalMarksTermOption[],
  preferred: string,
  asSemester = false,
): string {
  const clean = preferred.trim();
  if (!clean || options.length === 0) return '';
  const targetNorm = asSemester ? normalizeMarksSemester(clean).toLowerCase() : clean.toLowerCase();
  const hit = options.find((opt) => {
    const labelNorm = asSemester ? normalizeMarksSemester(opt.label).toLowerCase() : opt.label.toLowerCase();
    return opt.value.toLowerCase() === clean.toLowerCase() || labelNorm === targetNorm;
  });
  return hit ? hit.label : '';
}

export default memo(function InternalMarksScreen({
  studentId,
  preferredYear = '',
  preferredSemester = '',
  refreshTrigger = 0,
}: {
  studentId: string;
  preferredYear?: string;
  preferredSemester?: string;
  refreshTrigger?: number;
}) {
  const [terms, setTerms] = useState<InternalMarksTermsResponse | null>(null);
  const [loadingTerms, setLoadingTerms] = useState(true);
  const [termsSettled, setTermsSettled] = useState(false);
  const [selectedYear, setSelectedYear] = useState(preferredYear);
  const [selectedSemester, setSelectedSemester] = useState(preferredSemester);
  const [appliedQuery, setAppliedQuery] = useState<{ year: string; semester: string }>(() => ({
    year: preferredYear,
    semester: preferredSemester,
  }));

  const [report, setReport] = useState<InternalMarksResponse | null>(null);
  const [loadingMarks, setLoadingMarks] = useState(false);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [importError, setImportError] = useState('');
  const [filters, setFilters] = useState<InternalMarksFilterState>(DEFAULT_FILTERS);
  const [marksHidden, setMarksHidden] = useState(false);
  const [expandedCourses, setExpandedCourses] = useState<Record<string, boolean>>({});
  const [loadingDetailIds, setLoadingDetailIds] = useState<Record<string, boolean>>({});
  const [loadNonce, setLoadNonce] = useState(0);
  const [queueStats, setQueueStats] = useState({
    queued: 0,
    started: 0,
    completed: 0,
    failed: 0,
    pending: 0,
    activeWorkers: 0,
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const retryControllersRef = useRef<Map<string, AbortController>>(new Map());
  const parentRefreshInFlightRef = useRef<Promise<InternalMarksResponse | null> | null>(null);
  const userOverrodeTermRef = useRef(false);
  const ownerRef = useRef(studentId);
  const externalRefreshRef = useRef(refreshTrigger);
  const loadSingleRef = useRef<
    ((
      item: {
        courseId: string;
        courseCode: string;
        courseName: string;
        component: EvaluationComponent;
      },
      signal: AbortSignal,
      isCancelled: () => boolean,
    ) => Promise<boolean>) | null
  >(null);
  type DetailQueueItem = {
    courseId: string;
    courseCode: string;
    courseName: string;
    component: EvaluationComponent;
  };
  const coordinatorRef = useRef<ReturnType<typeof createDetailQueueCoordinator<DetailQueueItem>> | null>(null);
  if (!coordinatorRef.current) {
    coordinatorRef.current = createDetailQueueCoordinator<DetailQueueItem>({
      concurrency: 2,
      fetchItem: async (item, signal, isCancelled) => {
        if (!loadSingleRef.current) return false;
        return loadSingleRef.current(item, signal, isCancelled);
      },
      onStatsChange: (stats) => {
        setQueueStats(stats);
      },
    });
  }

  const resetDetailQueueSession = useCallback(() => {
    coordinatorRef.current?.reset();
    for (const controller of retryControllersRef.current.values()) {
      controller.abort();
    }
    retryControllersRef.current.clear();
  }, []);

  // Reset all private internal marks state cleanly when student account changes.
  useEffect(() => {
    ownerRef.current = studentId;
    userOverrodeTermRef.current = false;
    resetDetailQueueSession();
    setTerms(null);
    setTermsSettled(false);
    setReport(null);
    setError('');
    setErrorCode('');
    setImportError('');
    setFilters(DEFAULT_FILTERS);
    setExpandedCourses({});
    setLoadingDetailIds({});
    setSelectedYear(preferredYear);
    setSelectedSemester(preferredSemester);
    setAppliedQuery({ year: preferredYear, semester: preferredSemester });
    setLoadNonce(0);
    // Reset only when switching authenticated student accounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId, resetDetailQueueSession]);

  useEffect(() => () => resetDetailQueueSession(), [resetDetailQueueSession]);

  // Support global header Refresh action cleanly when mounted.
  useEffect(() => {
    if (refreshTrigger !== externalRefreshRef.current) {
      externalRefreshRef.current = refreshTrigger;
      setLoadNonce((n) => n + 1);
    }
  }, [refreshTrigger]);

  // Load selectable Course Internals academic terms dynamically.
  useEffect(() => {
    if (!studentId) return;
    const controller = new AbortController();
    setLoadingTerms(true);
    void fetchInternalMarksTerms(controller.signal, loadNonce > 0)
      .then((res) => {
        if (controller.signal.aborted || ownerRef.current !== studentId) return;
        setTerms(res);
      })
      .catch(() => {
        // Terms lookup failure still allows direct initial report fetch below.
      })
      .finally(() => {
        if (!controller.signal.aborted && ownerRef.current === studentId) {
          setLoadingTerms(false);
          setTermsSettled(true);
        }
      });
    return () => controller.abort();
  }, [studentId, loadNonce]);

  // Synchronize default year and semester with preferred/sidebar term unless student manually switched.
  useEffect(() => {
    if (!terms || userOverrodeTermRef.current) return;
    const nextY = resolveTermLabel(terms.years, preferredYear, false) || terms.years[0]?.label || '';
    const nextS = resolveTermLabel(terms.semesters, preferredSemester, true) || terms.semesters[0]?.label || '';
    if (!nextY && !nextS) return;
    setSelectedYear(nextY);
    setSelectedSemester(nextS);
    setAppliedQuery((prev) =>
      prev.year === nextY && prev.semester === nextS ? prev : { year: nextY, semester: nextS },
    );
  }, [terms, preferredYear, preferredSemester]);

  // Fetch authenticated internal marks report cleanly once active term query is ready.
  useEffect(() => {
    if (!studentId) return;
    if (!appliedQuery.year && !appliedQuery.semester && !termsSettled) return;
    const controller = new AbortController();
    setLoadingMarks(true);
    setError('');
    setErrorCode('');

    void fetchInternalMarksReport(
      { year: appliedQuery.year, semester: appliedQuery.semester },
      controller.signal,
      loadNonce > 0,
    )
      .then((res) => {
        if (controller.signal.aborted || ownerRef.current !== studentId) return;
        resetDetailQueueSession();
        setLoadingDetailIds({});
        setReport(res);
        setImportError('');
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('attendly:sync-snapshot', {
              detail: {
                domain: 'internals',
                summary: {
                  publishedCount: res.summary?.publishedAssessments ?? 0,
                  fingerprint: `${res.courses.length}:${res.summary?.publishedAssessments ?? 0}`,
                },
              },
            }),
          );
        }
      })
      .catch((e) => {
        if (controller.signal.aborted || ownerRef.current !== studentId) return;
        setError(e instanceof Error ? e.message : 'Unable to load internal marks from ERP.');
        setErrorCode(e instanceof InternalMarksApiError ? e.code || String(e.status) : '');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingMarks(false);
      });

    return () => controller.abort();
  }, [studentId, appliedQuery, loadNonce, termsSettled, resetDetailQueueSession]);

  const debouncedSearch = useDebouncedValue(filters.search, 160);

  const filteredCourses = useMemo(() => {
    if (!report) return [];
    return filterInternalMarksCourses(report.courses, {
      ...filters,
      search: debouncedSearch,
    });
  }, [report, filters, debouncedSearch]);

  const dynamicSummary = useMemo(
    () => computeInternalMarksSummary(filteredCourses),
    [filteredCourses],
  );

  const handleFilterChange = useCallback((patch: Partial<InternalMarksFilterState>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleLoadSelectedTerm = useCallback(() => {
    userOverrodeTermRef.current = true;
    setAppliedQuery({ year: selectedYear, semester: selectedSemester });
    setLoadNonce((n) => n + 1);
  }, [selectedYear, selectedSemester]);

  const handleResetAll = useCallback(() => {
    userOverrodeTermRef.current = false;
    setFilters(DEFAULT_FILTERS);
    if (terms) {
      const defY = resolveTermLabel(terms.years, preferredYear, false) || terms.years[0]?.label || '';
      const defS = resolveTermLabel(terms.semesters, preferredSemester, true) || terms.semesters[0]?.label || '';
      setSelectedYear(defY);
      setSelectedSemester(defS);
      setAppliedQuery({ year: defY, semester: defS });
    }
  }, [terms, preferredYear, preferredSemester]);

  const toggleCourse = useCallback(
    (courseId: string) => {
      setExpandedCourses((prev) => {
        const idx = filteredCourses.findIndex((c) => c.id === courseId);
        const current = prev[courseId] !== undefined ? prev[courseId] : idx >= 0 && idx < 2;
        return {
          ...prev,
          [courseId]: !current,
        };
      });
    },
    [filteredCourses],
  );

  const allExpanded =
    filteredCourses.length > 0 &&
    filteredCourses.every((c, idx) =>
      expandedCourses[c.id] !== undefined ? expandedCourses[c.id] : idx < 2,
    );

  const handleToggleExpandAll = useCallback(() => {
    const nextState: Record<string, boolean> = {};
    const targetValue = !allExpanded;
    for (const c of filteredCourses) {
      nextState[c.id] = targetValue;
    }
    setExpandedCourses(nextState);
  }, [allExpanded, filteredCourses]);

  const handleFileImport = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      setImportError('');
      try {
        const text = await file.text();
        const parsed = parseStudentOwnedInternalMarksReport(text, studentId);
        setReport(parsed);
        setError('');
        setErrorCode('');
        setFilters(DEFAULT_FILTERS);
        setExpandedCourses({});
      } catch (err) {
        setImportError(
          err instanceof Error
            ? err.message
            : 'Could not read the selected Course Internals file.',
        );
      }
    },
    [studentId],
  );

  const triggerFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const applyComponentDetail = useCallback(
    (courseId: string, componentId: string, detail: NonNullable<EvaluationComponent['detail']>) => {
      setReport((prev) => {
        if (!prev) return prev;
        const courses = prev.courses.map((course) => {
          if (course.id !== courseId) return course;
          return {
            ...course,
            evaluationComponents: course.evaluationComponents.map((comp) =>
              comp.id === componentId ? mergeComponentWithDetail(comp, detail) : comp,
            ),
          };
        });
        return {
          ...prev,
          reportState: deriveReportState(courses, { incomplete: prev.incomplete }),
          courses,
          summary: computeInternalMarksSummary(courses),
        };
      });
    },
    [],
  );

  const refreshParentForFreshLinks = useCallback(
    async (signal?: AbortSignal): Promise<InternalMarksResponse | null> => {
      if (parentRefreshInFlightRef.current) return parentRefreshInFlightRef.current;
      const promise = (async () => {
        try {
          const fresh = await fetchInternalMarksReport(
            { year: appliedQuery.year, semester: appliedQuery.semester },
            signal,
            true,
          );
          if (ownerRef.current === studentId && !signal?.aborted) {
            setReport((prev) => {
              if (!prev) return fresh;
              const prevDetails = new Map<string, EvaluationComponent>();
              for (const c of prev.courses) {
                for (const comp of c.evaluationComponents) {
                  if (comp.detail && comp.obtainedMarks !== null && !comp.isProvisional) {
                    prevDetails.set(`${c.courseCode}|${comp.componentName}`.toLowerCase(), comp);
                  }
                }
              }
              return {
                ...fresh,
                courses: fresh.courses.map((c) => ({
                  ...c,
                  evaluationComponents: c.evaluationComponents.map((comp) => {
                    const prevHit = prevDetails.get(
                      `${c.courseCode}|${comp.componentName}`.toLowerCase(),
                    );
                    return prevHit?.detail ? mergeComponentWithDetail(comp, prevHit.detail) : comp;
                  }),
                })),
              };
            });
          }
          return fresh;
        } catch {
          return null;
        } finally {
          parentRefreshInFlightRef.current = null;
        }
      })();
      parentRefreshInFlightRef.current = promise;
      return promise;
    },
    [studentId, appliedQuery],
  );

  const loadSingleComponentDetail = useCallback(
    async (
      item: {
        courseId: string;
        courseCode: string;
        courseName: string;
        component: EvaluationComponent;
      },
      signal: AbortSignal,
      isCancelled: () => boolean,
    ): Promise<boolean> => {
      if (ownerRef.current !== studentId || isCancelled()) return false;
      const compId = item.component.id;
      const token = item.component.detailToken;
      if (!token) return false;

      setLoadingDetailIds((prev) => ({ ...prev, [compId]: true }));

      const tryFetchWithToken = async (tok: string, force: boolean) =>
        fetchInternalMarksComponentDetail(tok, signal, force);

      try {
        let detail;
        try {
          detail = await tryFetchWithToken(token, loadNonce > 0);
        } catch (err) {
          const apiErr = err instanceof InternalMarksApiError ? err : null;
          const shouldRetryOnce =
            apiErr &&
            apiErr.code !== 'IM_DETAIL_MISSING' &&
            apiErr.code !== 'IM_FORBIDDEN' &&
            (apiErr.code === 'IM_DETAIL_TOKEN_INVALID' ||
              apiErr.code === 'IM_DETAIL_TOKEN_EXPIRED' ||
              apiErr.status === 404 ||
              apiErr.status === 409);
          if (!shouldRetryOnce || signal.aborted || isCancelled()) throw err;

          const freshReport = await refreshParentForFreshLinks(signal);
          const freshComp = freshReport?.courses
            .find((c) => c.courseCode.toUpperCase() === item.courseCode.toUpperCase())
            ?.evaluationComponents.find(
              (c) => c.componentName.trim().toLowerCase() === item.component.componentName.trim().toLowerCase(),
            );
          if (!freshComp?.detailToken || signal.aborted || isCancelled()) throw err;
          detail = await tryFetchWithToken(freshComp.detailToken, true);
        }

        if (signal.aborted || isCancelled() || ownerRef.current !== studentId) return false;
        applyComponentDetail(item.courseId, compId, detail);
        return true;
      } catch (err) {
        if (signal.aborted || isCancelled() || ownerRef.current !== studentId) return false;
        const apiErr = err instanceof InternalMarksApiError ? err : null;
        applyComponentDetail(item.courseId, compId, {
          source: 'erp',
          upstreamVerified: false,
          detailState: 'unavailable',
          courseCode: item.courseCode,
          courseName: item.courseName,
          componentName: item.component.componentName,
          obtainedMarks: null,
          maximumMarks: null,
          questions: [],
          errorCode: apiErr?.code || (apiErr ? String(apiErr.status) : 'IM_DETAIL_HTTP_ERROR'),
          statusMessage:
            err instanceof Error ? err.message : 'Unable to verify assessment marks.',
        });
        return false;
      } finally {
        setLoadingDetailIds((prev) => {
          if (!prev[compId]) return prev;
          const next = { ...prev };
          delete next[compId];
          return next;
        });
      }
    },
    [studentId, loadNonce, applyComponentDetail, refreshParentForFreshLinks],
  );
  loadSingleRef.current = loadSingleComponentDetail;

  const handleRetryComponent = useCallback(
    (courseId: string, component: EvaluationComponent) => {
      const course = report?.courses.find((c) => c.id === courseId);
      if (!course || loadingDetailIds[component.id]) return;
      coordinatorRef.current?.allowRetry(component.id);
      const existing = retryControllersRef.current.get(component.id);
      if (existing) existing.abort();
      const controller = new AbortController();
      retryControllersRef.current.set(component.id, controller);
      void (async () => {
        try {
          let targetComp = component;
          if (!targetComp.detailToken) {
            const fresh = await refreshParentForFreshLinks(controller.signal);
            const freshComp = fresh?.courses
              .find((c) => c.courseCode.toUpperCase() === course.courseCode.toUpperCase())
              ?.evaluationComponents.find(
                (c) => c.componentName.trim().toLowerCase() === component.componentName.trim().toLowerCase(),
              );
            if (freshComp) targetComp = freshComp;
          }
          if (!targetComp.detailToken) {
            applyComponentDetail(courseId, component.id, {
              source: 'erp',
              upstreamVerified: false,
              detailState: 'unavailable',
              courseCode: course.courseCode,
              courseName: course.courseName,
              componentName: component.componentName,
              obtainedMarks: null,
              maximumMarks: null,
              questions: [],
              errorCode: 'IM_LINK_NOT_FOUND',
              statusMessage: 'Assessment link unavailable in Course Internals.',
            });
            return;
          }
          await loadSingleComponentDetail(
            {
              courseId,
              courseCode: course.courseCode,
              courseName: course.courseName,
              component: targetComp,
            },
            controller.signal,
            () => ownerRef.current !== studentId,
          );
        } finally {
          if (retryControllersRef.current.get(component.id) === controller) {
            retryControllersRef.current.delete(component.id);
          }
        }
      })();
    },
    [report, studentId, loadingDetailIds, loadSingleComponentDetail, refreshParentForFreshLinks, applyComponentDetail],
  );

  // Enqueue on-demand Total Marks and Max Marks detail fetches for expanded courses without cancelling active workers on state updates.
  useEffect(() => {
    if (!studentId || !report || report.courses.length === 0) return;
    const pendingTargets: Array<{
      courseId: string;
      courseCode: string;
      courseName: string;
      component: EvaluationComponent;
    }> = [];

    filteredCourses.forEach((course, idx) => {
      const isExpanded =
        expandedCourses[course.id] !== undefined ? expandedCourses[course.id] : idx < 2;
      if (!isExpanded) return;
      for (const comp of course.evaluationComponents) {
        if (
          comp.hasDetailLink &&
          comp.detailToken &&
          !comp.detail &&
          comp.detailStatus === 'not_loaded'
        ) {
          pendingTargets.push({
            courseId: course.id,
            courseCode: course.courseCode,
            courseName: course.courseName,
            component: comp,
          });
        }
      }
    });

    if (pendingTargets.length > 0) {
      coordinatorRef.current?.enqueue(pendingTargets);
    }
  }, [studentId, report, filteredCourses, expandedCourses]);

  const busy = loadingTerms || loadingMarks;

  return (
    <div className="at-marks-page">
      <input
        ref={fileInputRef}
        type="file"
        accept=".html,.htm,.json,text/html,application/json"
        hidden
        onChange={(e) => void handleFileImport(e)}
      />

      <div className="at-page-intro">
        <div>
          <div className="at-section-label">
            <span className="at-label-dot" /> COURSE INTERNALS
          </div>
          <h1 className="at-marks-heading-row">
            Internal Marks
            <span className="at-beta-badge">BETA</span>
          </h1>
          <p>
            Subject-wise evaluation components with verified Total Marks and Max Marks.
          </p>
        </div>

        <div className="at-marks-toolbar-actions">
          <button
            type="button"
            className="at-btn at-btn-outline at-btn-sm"
            aria-pressed={marksHidden}
            onClick={() => setMarksHidden((v) => !v)}>
            {marksHidden ? <Eye size={15} /> : <EyeOff size={15} />}
            {marksHidden ? 'Show marks' : 'Hide marks'}
          </button>

          {filteredCourses.length > 0 && (
            <button
              type="button"
              className="at-btn at-btn-outline at-btn-sm"
              onClick={handleToggleExpandAll}>
              {allExpanded ? <ChevronsDownUp size={15} /> : <ChevronsUpDown size={15} />}
              {allExpanded ? 'Collapse all' : 'Expand all'}
            </button>
          )}

          <button
            type="button"
            className="at-btn at-btn-outline at-btn-sm"
            title="Import your saved Course Internals HTML or JSON report in memory"
            onClick={triggerFilePicker}>
            <FileUp size={15} />
            Import report
          </button>

          <button
            type="button"
            className="at-btn at-btn-primary at-btn-sm"
            disabled={busy}
            onClick={() => setLoadNonce((n) => n + 1)}>
            <RefreshCw size={15} className={busy ? 'at-spin-icon' : ''} />
            {busy ? 'Refreshing…' : 'Refresh marks'}
          </button>
        </div>
      </div>

      <div className="at-marks-beta-notice" role="note">
        <Info size={16} aria-hidden="true" />
        <span>
          Evaluation components are available. Live numerical marks integration is currently under development.
        </span>
      </div>

      <MarksFilters
        termYears={terms?.years || []}
        termSemesters={terms?.semesters || []}
        selectedTermYear={selectedYear}
        selectedTermSemester={selectedSemester}
        loadingTerms={loadingTerms}
        loadingMarks={loadingMarks}
        hasLoadedTermData={Boolean(report && report.courses.length > 0)}
        filters={filters}
        availableYears={report?.availableYears || []}
        availableSemesters={report?.availableSemesters || []}
        availableComponents={report?.availableComponents || []}
        showPublicationFilter={Boolean(report?.hasPublicationStatuses)}
        onSelectTermYear={setSelectedYear}
        onSelectTermSemester={setSelectedSemester}
        onLoadTerm={handleLoadSelectedTerm}
        onFilterChange={handleFilterChange}
        onResetAll={handleResetAll}
      />

      {importError && (
        <div className="at-message at-message-error" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{importError}</span>
        </div>
      )}

      {loadingMarks && !report && (
        <div className="at-marks-skeletons">
          <LoadingSkeleton variant="cards" rows={4} label="Loading internal marks summary" />
          <LoadingSkeleton variant="list" rows={4} label="Loading evaluation components" />
        </div>
      )}

      {error && !report && (
        <section className="at-panel at-marks-state-card" role="alert">
          <div className="at-marks-state-head">
            <AlertTriangle size={20} aria-hidden="true" />
            <div>
              <strong>
                {errorCode === 'UPSTREAM_LOGIN' || errorCode === '401'
                  ? 'ERP session expired'
                  : 'Data source unavailable'}
              </strong>
              <p>{error}</p>
            </div>
          </div>
          <div className="at-marks-state-actions">
            <button
              type="button"
              className="at-btn at-btn-primary at-btn-sm"
              onClick={() => setLoadNonce((n) => n + 1)}>
              <RefreshCw size={14} /> Retry ERP sync
            </button>
            <button
              type="button"
              className="at-btn at-btn-outline at-btn-sm"
              onClick={triggerFilePicker}>
              <FileUp size={14} /> Import saved Course Internals report
            </button>
          </div>
        </section>
      )}

      {report && (
        <>
          {report.source === 'imported-report' && (
            <div className="at-profile-notice" role="status">
              <ClipboardList size={16} aria-hidden="true" />
              <span>
                Viewing student-imported Course Internals report in memory only. Not stored on disk or persisted across sessions.
              </span>
            </div>
          )}

          {report.incomplete && (
            <div className="at-cache-notice" role="status">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>
                Some rows in this Course Internals report appeared incomplete. Totals only reflect verified components.
              </span>
            </div>
          )}

          {report.courses.length === 0 ? (
            <EmptyState
              icon={<ClipboardList size={26} />}
              tag="NO RECORDS"
              title="No internal marks found"
              description="The Course Internals report confirmed zero course entries for this academic year and semester."
            />
          ) : (
            <>
              <MarksSummary summary={dynamicSummary} marksHidden={marksHidden} />

              {SHOW_MARKS_DEV_DIAGNOSTICS && (
                <section className="at-marks-dev-diag" aria-label="Development diagnostics">
                  <strong>Dev Pipeline Diagnostics (non-production only)</strong>
                  <div className="at-marks-dev-diag-grid">
                    <span>
                      Term: {appliedQuery.year || '—'} / {appliedQuery.semester || '—'} → Returned:{' '}
                      {report.academicYear || '—'} / {report.semester || '—'}
                    </span>
                    {report.diagnostics && (
                      <>
                        <span>Courses: {report.diagnostics.coursesDiscovered}</span>
                        <span>Components: {report.diagnostics.componentsDiscovered}</span>
                        <span>Triggers: {report.diagnostics.clickableTriggersFound}</span>
                        <span>Valid links: {report.diagnostics.validLinksExtracted}</span>
                        <span>Rejected links: {report.diagnostics.rejectedLinksCount}</span>
                        <span>Tokens: {report.diagnostics.tokensGenerated}</span>
                      </>
                    )}
                    <span>
                      Queue (q/s/ok/err): {queueStats.queued}/{queueStats.started}/
                      {queueStats.completed}/{queueStats.failed}
                    </span>
                    <span>
                      Parsed: {dynamicSummary.publishedAssessments} pub ·{' '}
                      {dynamicSummary.unpublishedAssessments} unpub
                    </span>
                    {report.diagnostics && report.diagnostics.reasonCodes.length > 0 && (
                      <span>Reasons: {report.diagnostics.reasonCodes.join(', ')}</span>
                    )}
                  </div>
                </section>
              )}

              {report.reportState === 'no_components' ? (
                <EmptyState
                  compact
                  icon={<ClipboardList size={20} />}
                  title="No evaluation components published"
                  description="Courses were returned without evaluation components for this session."
                />
              ) : filteredCourses.length === 0 ? (
                <EmptyState
                  compact
                  icon={<ClipboardList size={20} />}
                  title="No matching courses"
                  description="Try clearing your search or component filter to see all loaded courses."
                />
              ) : (
                <div className="at-marks-courses-list">
                  {filteredCourses.map((course, idx) => (
                    <CourseMarksCard
                      key={course.id}
                      course={course}
                      expanded={
                        expandedCourses[course.id] !== undefined
                          ? expandedCourses[course.id]
                          : idx < 2
                      }
                      marksHidden={marksHidden}
                      loadingDetailIds={loadingDetailIds}
                      onToggle={toggleCourse}
                      onRetryComponent={handleRetryComponent}
                    />
                  ))}
                </div>
              )}
            </>
          )}

          <div className="at-seating-notice">
            <ShieldCheck size={17} />
            <p>
              Internal marks belong strictly to your authenticated student session and are held in
              memory only. Data is cleared automatically when you sign out or switch accounts.
            </p>
          </div>
        </>
      )}
    </div>
  );
});
