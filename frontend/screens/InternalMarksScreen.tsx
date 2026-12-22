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
  deriveReportState,
  filterInternalMarksCourses,
  mergeComponentWithDetail,
  parseStudentOwnedInternalMarksReport,
} from '../lib/internal_marks_helpers';
import type {
  EvaluationComponent,
  InternalMarksFilterState,
  InternalMarksResponse,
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

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const attemptedDetailIdsRef = useRef<Set<string>>(new Set());
  const detailControllersRef = useRef<Map<string, AbortController>>(new Map());
  const parentRefreshInFlightRef = useRef<Promise<InternalMarksResponse | null> | null>(null);
  const ownerRef = useRef(studentId);
  const externalRefreshRef = useRef(refreshTrigger);

  const abortAllDetailRequests = useCallback(() => {
    for (const controller of detailControllersRef.current.values()) {
      controller.abort();
    }
    detailControllersRef.current.clear();
  }, []);

  // Reset all private internal marks state cleanly when student account changes.
  useEffect(() => {
    ownerRef.current = studentId;
    abortAllDetailRequests();
    attemptedDetailIdsRef.current.clear();
    setTerms(null);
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
  }, [studentId, preferredYear, preferredSemester, abortAllDetailRequests]);

  useEffect(() => () => abortAllDetailRequests(), [abortAllDetailRequests]);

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
        const nextY =
          preferredYear && res.years.some((y) => y.label === preferredYear || y.value === preferredYear)
            ? preferredYear
            : res.years[0]?.label || '';
        const nextS =
          preferredSemester && res.semesters.some((s) => s.label === preferredSemester || s.value === preferredSemester)
            ? preferredSemester
            : res.semesters[0]?.label || '';
        setSelectedYear((prev) =>
          prev && res.years.some((y) => y.label === prev || y.value === prev) ? prev : nextY,
        );
        setSelectedSemester((prev) =>
          prev && res.semesters.some((s) => s.label === prev || s.value === prev) ? prev : nextS,
        );
        setAppliedQuery((prev) => {
          if (prev.year && prev.semester) return prev;
          return { year: prev.year || nextY, semester: prev.semester || nextS };
        });
      })
      .catch(() => {
        // Terms lookup failure still allows direct initial report fetch below.
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingTerms(false);
      });
    return () => controller.abort();
  }, [studentId, preferredYear, preferredSemester, loadNonce]);

  // Fetch authenticated internal marks report lazily once active term query is resolved.
  useEffect(() => {
    if (!studentId) return;
    if (loadingTerms && (!appliedQuery.year || !appliedQuery.semester)) return;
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
        abortAllDetailRequests();
        attemptedDetailIdsRef.current.clear();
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
  }, [studentId, appliedQuery, loadNonce, loadingTerms, abortAllDetailRequests]);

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
    setAppliedQuery({ year: selectedYear, semester: selectedSemester });
    setLoadNonce((n) => n + 1);
  }, [selectedYear, selectedSemester]);

  const handleResetAll = useCallback(() => {
    setFilters(DEFAULT_FILTERS);
    if (terms) {
      const defY = preferredYear && terms.years.some((y) => y.label === preferredYear)
        ? preferredYear
        : terms.years[0]?.label || '';
      const defS = preferredSemester && terms.semesters.some((s) => s.label === preferredSemester)
        ? preferredSemester
        : terms.semesters[0]?.label || '';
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
                  if (comp.detail && comp.obtainedMarks !== null) {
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
    async (item: {
      courseId: string;
      courseCode: string;
      courseName: string;
      component: EvaluationComponent;
    }) => {
      if (ownerRef.current !== studentId) return;
      const compId = item.component.id;
      const token = item.component.detailToken;
      if (!token) return;

      const controller = new AbortController();
      detailControllersRef.current.set(compId, controller);
      setLoadingDetailIds((prev) => ({ ...prev, [compId]: true }));

      const tryFetchWithToken = async (tok: string, force: boolean) =>
        fetchInternalMarksComponentDetail(tok, controller.signal, force);

      try {
        let detail;
        try {
          detail = await tryFetchWithToken(token, loadNonce > 0);
        } catch (err) {
          const apiErr = err instanceof InternalMarksApiError ? err : null;
          const shouldRetryOnce =
            apiErr &&
            (apiErr.code === 'IM_DETAIL_TOKEN_INVALID' ||
              apiErr.code === 'IM_DETAIL_TOKEN_EXPIRED' ||
              apiErr.status === 404 ||
              apiErr.status === 409 ||
              apiErr.status === 502);
          if (!shouldRetryOnce || controller.signal.aborted) throw err;

          const freshReport = await refreshParentForFreshLinks(controller.signal);
          const freshComp = freshReport?.courses
            .find((c) => c.courseCode.toUpperCase() === item.courseCode.toUpperCase())
            ?.evaluationComponents.find(
              (c) => c.componentName.trim().toLowerCase() === item.component.componentName.trim().toLowerCase(),
            );
          if (!freshComp?.detailToken || controller.signal.aborted) throw err;
          detail = await tryFetchWithToken(freshComp.detailToken, true);
        }

        if (controller.signal.aborted || ownerRef.current !== studentId) return;
        applyComponentDetail(item.courseId, compId, detail);
      } catch (err) {
        if (controller.signal.aborted || ownerRef.current !== studentId) return;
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
          statusMessage:
            err instanceof Error ? err.message : 'Unable to verify assessment marks.',
        });
      } finally {
        if (detailControllersRef.current.get(compId) === controller) {
          detailControllersRef.current.delete(compId);
        }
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

  const handleRetryComponent = useCallback(
    (courseId: string, component: EvaluationComponent) => {
      const course = report?.courses.find((c) => c.id === courseId);
      if (!course || loadingDetailIds[component.id]) return;
      attemptedDetailIdsRef.current.delete(component.id);
      void (async () => {
        let targetComp = component;
        if (!targetComp.detailToken) {
          const fresh = await refreshParentForFreshLinks();
          const freshComp = fresh?.courses
            .find((c) => c.courseCode.toUpperCase() === course.courseCode.toUpperCase())
            ?.evaluationComponents.find(
              (c) => c.componentName.trim().toLowerCase() === component.componentName.trim().toLowerCase(),
            );
          if (freshComp) targetComp = freshComp;
        }
        if (!targetComp.detailToken) return;
        attemptedDetailIdsRef.current.add(targetComp.id);
        await loadSingleComponentDetail({
          courseId,
          courseCode: course.courseCode,
          courseName: course.courseName,
          component: targetComp,
        });
      })();
    },
    [report, loadingDetailIds, loadSingleComponentDetail, refreshParentForFreshLinks],
  );

  // Load Total Marks and Max Marks on demand only for expanded course cards,
  // using bounded concurrency (max 2) with deduplication and single token-refresh retry.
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
          comp.detailStatus === 'not_loaded' &&
          !attemptedDetailIdsRef.current.has(comp.id)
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

    if (pendingTargets.length === 0) return;
    const queue = pendingTargets.filter((item) => {
      if (attemptedDetailIdsRef.current.has(item.component.id)) return false;
      attemptedDetailIdsRef.current.add(item.component.id);
      return true;
    });
    if (queue.length === 0) return;

    let cancelled = false;
    const workerCount = Math.min(2, queue.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (!cancelled && queue.length > 0 && ownerRef.current === studentId) {
        const nextItem = queue.shift();
        if (!nextItem) break;
        await loadSingleComponentDetail(nextItem);
      }
    });
    void Promise.all(workers);

    return () => {
      cancelled = true;
    };
  }, [studentId, report, filteredCourses, expandedCourses, loadSingleComponentDetail]);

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
