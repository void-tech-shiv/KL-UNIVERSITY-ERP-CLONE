'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CalendarDays,
  ChevronRight,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  fetchHandoutDetail,
  fetchHandoutsList,
  HandoutsApiError,
} from '../lib/client/handouts_api';
import { useDebouncedValue } from '../lib/client/use_debounced_value';
import {
  filterHandoutCourses,
  type HandoutCourseItem,
  type HandoutDetail,
  type HandoutsListResponse,
} from '../lib/handouts_helpers_core.mjs';
import { HandoutDetailView } from '../components/handouts/HandoutDetailView';
import { EmptyState } from '../components/EmptyState';
import { LoadingSkeleton } from '../components/LoadingSkeleton';

export default memo(function HandoutsScreen({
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
  const [selectedYear, setSelectedYear] = useState(preferredYear);
  const [selectedSemester, setSelectedSemester] = useState(preferredSemester);
  const [appliedQuery, setAppliedQuery] = useState(() => ({
    year: preferredYear,
    semester: preferredSemester,
  }));
  const [listData, setListData] = useState<HandoutsListResponse | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState('');
  const [search, setSearch] = useState('');
  const [loadNonce, setLoadNonce] = useState(0);

  const [selectedCourse, setSelectedCourse] = useState<HandoutCourseItem | null>(null);
  const [detailData, setDetailData] = useState<HandoutDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState('');

  const ownerRef = useRef(studentId);
  const externalRefreshRef = useRef(refreshTrigger);
  const detailAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    ownerRef.current = studentId;
    detailAbortRef.current?.abort();
    setListData(null);
    setListError('');
    setSelectedCourse(null);
    setDetailData(null);
    setDetailError('');
    setSearch('');
    setSelectedYear(preferredYear);
    setSelectedSemester(preferredSemester);
    setAppliedQuery({ year: preferredYear, semester: preferredSemester });
    setLoadNonce(0);
  }, [studentId, preferredYear, preferredSemester]);

  useEffect(() => () => detailAbortRef.current?.abort(), []);

  useEffect(() => {
    if (refreshTrigger !== externalRefreshRef.current) {
      externalRefreshRef.current = refreshTrigger;
      setLoadNonce((n) => n + 1);
    }
  }, [refreshTrigger]);

  useEffect(() => {
    if (!studentId) return;
    const ctrl = new AbortController();
    setLoadingList(true);
    setListError('');

    void fetchHandoutsList(appliedQuery, ctrl.signal, loadNonce > 0)
      .then((res) => {
        if (ctrl.signal.aborted || ownerRef.current !== studentId) return;
        setListData(res);
        if (!selectedYear && res.academicYear) setSelectedYear(res.academicYear);
        if (!selectedSemester && res.semester) setSelectedSemester(res.semester);
      })
      .catch((err) => {
        if (ctrl.signal.aborted || ownerRef.current !== studentId) return;
        setListError(err instanceof Error ? err.message : 'Unable to load Course Handouts from ERP.');
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoadingList(false);
      });

    return () => ctrl.abort();
  }, [studentId, appliedQuery, loadNonce]);

  const openCourseHandout = useCallback(
    async (course: HandoutCourseItem, forceRefresh = false) => {
      detailAbortRef.current?.abort();
      const ctrl = new AbortController();
      detailAbortRef.current = ctrl;

      setSelectedCourse(course);
      if (!forceRefresh) setDetailData(null);
      setDetailError('');
      setLoadingDetail(true);

      try {
        if (!course.detailToken) {
          throw new HandoutsApiError('No handout link was provided for this course.', 404);
        }
        let detail: HandoutDetail;
        try {
          detail = await fetchHandoutDetail(course.detailToken, ctrl.signal, forceRefresh);
        } catch (err) {
          const apiErr = err instanceof HandoutsApiError ? err : null;
          const retryable =
            apiErr &&
            (apiErr.code === 'HANDOUT_TOKEN_INVALID' ||
              apiErr.code === 'HANDOUT_TOKEN_EXPIRED' ||
              apiErr.status === 404 ||
              apiErr.status === 409);
          if (!retryable || ctrl.signal.aborted) throw err;

          const freshList = await fetchHandoutsList(appliedQuery, ctrl.signal, true);
          const freshCourse = freshList.courses.find(
            (c) => c.courseCode.toUpperCase() === course.courseCode.toUpperCase(),
          );
          if (!freshCourse?.detailToken || ctrl.signal.aborted) throw err;
          setListData(freshList);
          setSelectedCourse(freshCourse);
          detail = await fetchHandoutDetail(freshCourse.detailToken, ctrl.signal, true);
        }
        if (ctrl.signal.aborted || ownerRef.current !== studentId) return;
        setDetailData(detail);
      } catch (err) {
        if (ctrl.signal.aborted || ownerRef.current !== studentId) return;
        setDetailError(
          err instanceof Error ? err.message : 'Unable to load this course handout.',
        );
      } finally {
        if (!ctrl.signal.aborted) setLoadingDetail(false);
      }
    },
    [studentId, appliedQuery],
  );

  const debouncedSearch = useDebouncedValue(search, 160);
  const filteredCourses = useMemo(
    () => filterHandoutCourses(listData?.courses || [], debouncedSearch),
    [listData, debouncedSearch],
  );

  if (selectedCourse) {
    return (
      <HandoutDetailView
        courseCode={selectedCourse.courseCode}
        courseName={selectedCourse.courseName}
        detail={detailData}
        loading={loadingDetail}
        error={detailError}
        onBack={() => {
          detailAbortRef.current?.abort();
          setSelectedCourse(null);
          setDetailData(null);
          setDetailError('');
        }}
        onRefresh={() => void openCourseHandout(selectedCourse, true)}
      />
    );
  }

  return (
    <div className="at-handouts-page">
      <div className="at-page-intro">
        <div>
          <div className="at-section-label">
            <span className="at-label-dot" /> ACADEMIC SYLLABUS &amp; PLAN
          </div>
          <h1>Course Handouts</h1>
          <p>Official course overview, syllabus, COs, delivery plans, evaluation, and faculty.</p>
        </div>

        <button
          type="button"
          className="at-btn at-btn-primary at-btn-sm"
          disabled={loadingList}
          onClick={() => setLoadNonce((n) => n + 1)}>
          <RefreshCw size={15} className={loadingList ? 'at-spin-icon' : ''} />
          {loadingList ? 'Syncing…' : 'Refresh handouts'}
        </button>
      </div>

      <section className="at-panel at-marks-controls">
        <div className="at-marks-session-row">
          <div className="at-term-card-heading">
            <div className="at-term-icon">
              <CalendarDays size={19} />
            </div>
            <div>
              <strong>Academic session</strong>
              <p>Select year and semester to load registered course handouts.</p>
            </div>
          </div>

          <div className="at-term-controls">
            <label>
              Academic Year
              <select
                aria-label="Handouts academic year"
                value={selectedYear}
                disabled={loadingList || !(listData?.years.length)}
                onChange={(e) => setSelectedYear(e.target.value)}>
                <option value="">{loadingList ? 'Loading…' : 'Current'}</option>
                {(listData?.years || []).map((y) => (
                  <option key={y.value} value={y.label}>
                    {y.label}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Semester
              <select
                aria-label="Handouts semester"
                value={selectedSemester}
                disabled={loadingList || !(listData?.semesters.length)}
                onChange={(e) => setSelectedSemester(e.target.value)}>
                <option value="">{loadingList ? 'Loading…' : 'Current'}</option>
                {(listData?.semesters || []).map((s) => (
                  <option key={s.value} value={s.label}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              className="at-btn at-btn-primary"
              disabled={loadingList}
              onClick={() => {
                setAppliedQuery({ year: selectedYear, semester: selectedSemester });
                setLoadNonce((n) => n + 1);
              }}>
              Search
            </button>
          </div>
        </div>

        {(listData?.courses.length ?? 0) > 0 && (
          <div className="at-marks-filter-bar">
            <div className="at-search-box">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={search}
                placeholder="Search courses by code, title, or department..."
                aria-label="Search course handouts"
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
        )}
      </section>

      {loadingList && !listData && (
        <LoadingSkeleton variant="list" rows={5} label="Loading course handouts" />
      )}

      {listError && !listData && (
        <section className="at-panel at-marks-state-card" role="alert">
          <div className="at-marks-state-head">
            <AlertTriangle size={20} aria-hidden="true" />
            <div>
              <strong>Unable to load Course Handouts</strong>
              <p>{listError}</p>
            </div>
          </div>
          <div className="at-marks-state-actions">
            <button
              type="button"
              className="at-btn at-btn-primary at-btn-sm"
              onClick={() => setLoadNonce((n) => n + 1)}>
              <RefreshCw size={14} /> Retry
            </button>
          </div>
        </section>
      )}

      {listData && filteredCourses.length === 0 && (
        <EmptyState
          icon={<BookOpen size={24} />}
          tag="NO HANDOUTS"
          title="No course handouts found"
          description={
            search
              ? 'Try clearing your search filter to view all semester handouts.'
              : 'University ERP listed zero handouts for this academic year and semester.'
          }
        />
      )}

      {filteredCourses.length > 0 && (
        <div className="at-handouts-list">
          {filteredCourses.map((course) => (
            <button
              key={course.id}
              type="button"
              className="at-panel at-handout-course-card"
              onClick={() => void openCourseHandout(course)}>
              <div className="at-marks-course-title">
                <div className="at-marks-course-badges">
                  <span className="at-course-code-pill">{course.courseCode}</span>
                  {course.academicYear && <span className="at-term-chip">{course.academicYear}</span>}
                  {course.semester && <span className="at-term-chip">{course.semester}</span>}
                  {course.offeredBy && <span className="at-term-chip">{course.offeredBy}</span>}
                </div>
                <h3>{course.courseName}</h3>
              </div>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

      <div className="at-seating-notice">
        <ShieldCheck size={17} />
        <p>
          Course handouts are retrieved from your authenticated ERP session and cached only for
          this active session.
        </p>
      </div>
    </div>
  );
});
