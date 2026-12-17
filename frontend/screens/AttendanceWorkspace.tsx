'use client';

import { dashboardFetch } from '../lib/client/sessionExpiry';
import { buildCourseNames } from '../lib/course_catalog';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen, CalendarDays, ChartNoAxesCombined, Clock3, Download,
  GraduationCap, LayoutDashboard, RefreshCw, Search, Settings2, ShieldCheck, Target, UserRound, Wallet,
} from 'lucide-react';
import { fmt, PARTS, projection, totals, type Course, type Part } from '../lib/calculator';
import { readERP, writeERP } from '../lib/client/erp_cache';
import { normalizeProfileFieldValue } from '../lib/profile_helpers';
import { fetchPaymentsHistory, PaymentsApiError } from '../lib/client/payments_api';
import { fetchProfileOverview, ProfileApiError } from '../lib/client/profile_api';
import type { PaymentsResponse } from '../lib/payments_types';
import type { ProfileResponse } from '../lib/profile_types';
import { AppSidebarFooter, AppSidebarHeader } from '../components/AppSidebar';
import { AttendanceDonut } from '../components/AttendanceDonut';
import { EmptyState } from '../components/EmptyState';
import type { ExamSeatItem } from '../components/ExamCard';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { MobileBottomNavigation } from '../components/MobileBottomNavigation';
import { StatCard } from '../components/StatCard';
import { attendanceTone, SubjectProgressCard } from '../components/SubjectProgressCard';
import { TopNavbar, type WorkspaceTab } from '../components/TopNavbar';
import CGPAScreen from './CGPAScreen';
import ExamSeatingScreen from './ExamSeatingScreen';
import FeePaymentsScreen from './FeePaymentsScreen';
import OverviewScreen, { type OverviewTimetableCache } from './OverviewScreen';
import ProfileScreen from './ProfileScreen';
import SettingsScreen from './SettingsScreen';
import TimetableScreen from './TimetableScreen';
import {
  DEFAULT_STUDENT_PREFERENCES, readStudentPreferences, writeStudentPreferences,
  sanitizeStudentPreferences, type StudentPreferences,
} from '../lib/client/student_preferences';

type Terms = { years: string[]; semesters: string[] };
type AttendanceResult = {
  source: 'erp';
  student: { id: string };
  academicYear: string;
  semester: string;
  courses: Course[];
};
type DisplayData = {
  academicYear: string;
  semester: string;
  courses: Course[];
  savedAt: string;
  cached: boolean;
};
type Loading = 'idle' | 'terms' | 'attendance';
type SubjectFilter = 'all' | 'below' | 'safe';
type SubjectSort = 'lowest' | 'highest' | 'name';

const TARGET_STORAGE_PREFIX = 'attendly:target:v1:';

function readTarget(studentId: string): number {
  if (!studentId) return 75;
  try {
    const raw = window.localStorage.getItem(TARGET_STORAGE_PREFIX + studentId);
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 50 && parsed <= 95) return parsed;
  } catch {
    /* Storage may be unavailable. */
  }
  return 75;
}

function writeTarget(studentId: string, value: number) {
  if (!studentId) return;
  const clamped = Math.min(95, Math.max(50, Math.round(value)));
  try {
    window.localStorage.setItem(TARGET_STORAGE_PREFIX + studentId, String(clamped));
  } catch {
    /* Storage may be unavailable. */
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await dashboardFetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...init,
  });
  const value: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401)
      throw new Error('Your ERP session has expired. Please sign in again.');
    const detail =
      value && typeof value === 'object' && 'error' in value && typeof value.error === 'string'
        ? value.error
        : '';
    throw new Error(detail || 'Could not connect to ERP (HTTP ' + response.status + ').');
  }
  return value as T;
}

function isCount(x: unknown): x is { attended: number; conducted: number } {
  if (!x || typeof x !== 'object') return false;
  const c = x as { attended?: unknown; conducted?: unknown };
  return (
    typeof c.attended === 'number' &&
    typeof c.conducted === 'number' &&
    Number.isSafeInteger(c.attended) &&
    Number.isSafeInteger(c.conducted) &&
    c.attended >= 0 &&
    c.conducted >= c.attended
  );
}

function validateAttendance(
  raw: AttendanceResult,
  id: string,
  year: string,
  sem: string,
): Course[] {
  if (
    !raw ||
    raw.source !== 'erp' ||
    raw.student?.id !== id ||
    raw.academicYear !== year ||
    raw.semester !== sem ||
    !Array.isArray(raw.courses) ||
    raw.courses.length > 100
  ) {
    throw new Error('ERP returned unexpected attendance data.');
  }
  const codes = new Set<string>();
  for (const course of raw.courses) {
    if (
      !course ||
      typeof course.code !== 'string' ||
      !course.code ||
      typeof course.name !== 'string' ||
      !course.name ||
      codes.has(course.code) ||
      !course.components ||
      typeof course.components !== 'object' ||
      !PARTS.some((part) => isCount(course.components[part]))
    ) {
      throw new Error('ERP returned an invalid course record.');
    }
    for (const p of PARTS)
      if (course.components[p] && !isCount(course.components[p]))
        throw new Error('ERP returned invalid LTPS counts.');
    codes.add(course.code);
  }
  return raw.courses;
}

function greetingForHour(hour: number): string {
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

export default function AttendanceWorkspace({
  studentId,
  csrfToken,
  onLogout,
  loggingOut,
  logoutError,
}: {
  studentId: string;
  csrfToken: string;
  onLogout: () => void;
  loggingOut: boolean;
  logoutError?: string;
}) {
  const [showAppDownload, setShowAppDownload] = useState(false);
  useEffect(() => {
    setShowAppDownload(
      !/AttendlyAndroid|\bwv\b/i.test(navigator.userAgent) && !('__attendlyMobileDrawer' in window),
    );
  }, []);

  const [view, setView] = useState<'overview'|'attendance'|'cgpa'|'seating'|'timetable'|'profile'|'payments'|'settings'>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [terms, setTerms] = useState<Terms | null>(null);
  const [year, setYear] = useState('');
  const [semester, setSemester] = useState('');
  const [loading, setLoading] = useState<Loading>('terms');
  const [error, setError] = useState('');
  const [display, setDisplay] = useState<DisplayData | null>(null);
  const [overviewTimetable, setOverviewTimetable] = useState<
    (OverviewTimetableCache & {studentId:string}) | null
  >(null);
  const [seatingSnapshot, setSeatingSnapshot] = useState<
    { studentId: string; records: ExamSeatItem[] } | null
  >(null);
  const [target, setTarget] = useState(75);
  const [plannerPart, setPlannerPart] = useState<Part>('L');
  const [subjectSearch, setSubjectSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState<SubjectFilter>('all');
  const [subjectSort, setSubjectSort] = useState<SubjectSort>('lowest');
  const [preferences, setPreferences] = useState<StudentPreferences>(DEFAULT_STUDENT_PREFERENCES);
  const [preferencesForStudent, setPreferencesForStudent] = useState('');
  const [clock, setClock] = useState<Date | null>(null);
  const [profileData, setProfileData] = useState<ProfileResponse | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [profileErrorCode, setProfileErrorCode] = useState('');
  const [profileNonce, setProfileNonce] = useState(0);

  const [paymentsData, setPaymentsData] = useState<PaymentsResponse | null>(null);
  const [paymentsOwnerId, setPaymentsOwnerId] = useState('');
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [paymentsError, setPaymentsError] = useState('');
  const [paymentsErrorCode, setPaymentsErrorCode] = useState('');
  const [paymentsNonce, setPaymentsNonce] = useState(0);
  const paymentsLoadedKeyRef = useRef('');

  const activePreferences =
    preferencesForStudent === studentId ? preferences : DEFAULT_STUDENT_PREFERENCES;
  const preferredYearRef = useRef(activePreferences.currentYear);
  preferredYearRef.current = activePreferences.currentYear;

  useEffect(() => {
    setClock(new Date());
    const timer = window.setInterval(() => setClock(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setView('overview');
    let restored: StudentPreferences = DEFAULT_STUDENT_PREFERENCES;
    try {
      restored=readStudentPreferences(window.localStorage,studentId);
    } catch {
      /* Defaults work even when local storage is unavailable. */
    }
    setPreferences(restored);
    setPreferencesForStudent(studentId);
    setYear(restored.currentYear);
    setSemester(restored.currentSemester);
    setTarget(readTarget(studentId));
    setProfileData(null);
    setProfileError('');
    setProfileErrorCode('');
    setProfileNonce(0);
    paymentsLoadedKeyRef.current = '';
    setPaymentsData(null);
    setPaymentsOwnerId('');
    setPaymentsLoading(false);
    setPaymentsError('');
    setPaymentsErrorCode('');
    setPaymentsNonce(0);
  }, [studentId]);

  useEffect(() => {
    if (!studentId) return;
    const controller = new AbortController();
    setProfileLoading(true);
    setProfileError('');
    setProfileErrorCode('');
    void fetchProfileOverview(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setProfileData(res);
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setProfileError(
            e instanceof Error ? e.message : 'Unable to load personal information.',
          );
          setProfileErrorCode(
            e instanceof ProfileApiError ? e.code || String(e.status) : '',
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setProfileLoading(false);
      });
    return () => controller.abort();
  }, [studentId, profileNonce]);

  const refreshProfile = useCallback(() => {
    setProfileNonce((n) => n + 1);
  }, []);

  const refreshPayments = useCallback(() => {
    paymentsLoadedKeyRef.current = '';
    setPaymentsNonce((n) => n + 1);
  }, []);

  // Load fee payments lazily only when the user opens Fee Payments; cancel if navigating away mid-flight.
  useEffect(() => {
    if (!studentId || view !== 'payments') return;
    const requestKey = `${studentId}:${paymentsNonce}`;
    if (paymentsLoadedKeyRef.current === requestKey) return;

    const controller = new AbortController();
    setPaymentsLoading(true);
    setPaymentsError('');
    setPaymentsErrorCode('');
    void fetchPaymentsHistory(preferredYearRef.current, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          paymentsLoadedKeyRef.current = requestKey;
          setPaymentsData(res);
          setPaymentsOwnerId(studentId);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          paymentsLoadedKeyRef.current = requestKey;
          setPaymentsError(
            e instanceof Error ? e.message : 'Unable to load payment history. Please try again.',
          );
          setPaymentsErrorCode(
            e instanceof PaymentsApiError ? e.code || String(e.status) : '',
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setPaymentsLoading(false);
      });
    return () => controller.abort();
  }, [studentId, view, paymentsNonce]);

  function updateTarget(next: number) {
    const clamped = Math.min(95, Math.max(50, Math.round(next)));
    setTarget(clamped);
    writeTarget(studentId, clamped);
  }

  function savePreferences(next: StudentPreferences) {
    const clean = sanitizeStudentPreferences(next);
    const termChanged =
      clean.currentYear !== activePreferences.currentYear ||
      clean.currentSemester !== activePreferences.currentSemester;
    if (
      termChanged &&
      terms &&
      clean.currentYear &&
      clean.currentSemester &&
      (!terms.years.includes(clean.currentYear) || !terms.semesters.includes(clean.currentSemester))
    )
      return;
    setPreferences(clean);
    setPreferencesForStudent(studentId);
    if (termChanged) {
      setYear(clean.currentYear);
      setSemester(clean.currentSemester);
    }
    try {
      writeStudentPreferences(window.localStorage,studentId,clean);
    } catch {
      /* Preferences are still applied during this session. */
    }
  }

  useEffect(() => {
    let active = true;
    setDisplay(null);
    setOverviewTimetable(null);
    setSeatingSnapshot(null);
    void readERP(studentId)
      .then((cached) => {
        if (active && cached && Array.isArray(cached.courses)) {
          setDisplay((previous) =>
            previous && !previous.cached ? previous : { ...cached, cached: true },
          );
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [studentId]);

  const busy = loading !== 'idle';
  // Never present an old cached semester as the currently selected semester.
  const selectedDisplay=display&&display.academicYear===year&&display.semester===semester ? display : null;
  // Exact course codes from the authenticated ERP response; never infer names.
  const courseNames = useMemo(
    () => buildCourseNames(selectedDisplay?.courses || []),
    [selectedDisplay],
  );
  const summary = useMemo(() => {
    const courses = selectedDisplay?.courses || [];
    const rows = courses.map(totals);
    const attended = rows.reduce((sum, row) => sum + row.a, 0);
    const conducted = rows.reduce((sum, row) => sum + row.t, 0);
    const safeCount = rows.filter((row) => row.percentage !== null && row.percentage >= target).length;
    const belowCount = rows.filter((row) => row.percentage !== null && row.percentage < target).length;
    return {
      attended,
      conducted,
      percent: conducted ? (100 * attended) / conducted : null,
      totalSubjects: courses.length,
      safeCount,
      belowCount,
      plan: projection(attended, conducted, target, plannerPart),
    };
  }, [selectedDisplay, target, plannerPart]);

  // Load authorized ERP term options after login; a saved current semester
  // preloads attendance on Overview, while other sessions require explicit sync.
  const loadTerms=useCallback(async(signal?:AbortSignal)=>{
    if (signal?.aborted) return;
    setLoading('terms');
    setError('');
    try {
      const result = await api<Terms>('/api/erp/terms', { signal });
      if (signal?.aborted) return;
      const years = Array.isArray(result.years)
        ? result.years.filter((v) => typeof v === 'string' && v.length <= 40)
        : [];
      const semesters = Array.isArray(result.semesters)
        ? result.semesters.filter((v) => typeof v === 'string' && v.length <= 40)
        : [];
      if (!years.length || !semesters.length)
        throw new Error('No academic sessions were returned. Please try again.');
      setTerms({ years, semesters });
      setYear((previous) => (years.includes(previous) ? previous : ''));
      setSemester((previous) => (semesters.includes(previous) ? previous : ''));
    } catch (e) {
      if (!signal?.aborted)
        setError(e instanceof Error ? e.message : 'Could not load academic sessions.');
    } finally {
      if (!signal?.aborted) setLoading('idle');
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadTerms(controller.signal);
    return () => controller.abort();
  }, [studentId,loadTerms]);

  async function syncAttendance() {
    if (!terms || !terms.years.includes(year) || !terms.semesters.includes(semester)) {
      setError('Choose an academic year and semester.');
      return;
    }
    setLoading('attendance');
    setError('');
    try {
      const raw = await api<AttendanceResult>('/api/erp/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Attendly-CSRF': csrfToken },
        body: JSON.stringify({ academicYear: year, semester }),
      });
      const courses = validateAttendance(raw, studentId, year, semester);
      const savedAt = new Date().toISOString();
      setDisplay({ academicYear: year, semester, courses, savedAt, cached: false });
      try {
        await writeERP({studentId,academicYear:year,semester,courses,savedAt});
      } catch {
        /* IndexedDB can be unavailable in a private window. */
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Attendance could not be loaded.');
    } finally {
      setLoading('idle');
    }
  }

  const filteredCourses = useMemo(() => {
    const courses = selectedDisplay?.courses || [];
    const term = subjectSearch.trim().toLowerCase();
    const list = courses.filter((course) => {
      if (
        term &&
        !course.name.toLowerCase().includes(term) &&
        !course.code.toLowerCase().includes(term)
      ) {
        return false;
      }
      const pct = totals(course).percentage;
      if (subjectFilter === 'below') return pct !== null && pct < target;
      if (subjectFilter === 'safe') return pct !== null && pct >= target;
      return true;
    });
    return [...list].sort((a, b) => {
      if (subjectSort === 'name') return a.name.localeCompare(b.name);
      const pa = totals(a).percentage ?? -1;
      const pb = totals(b).percentage ?? -1;
      return subjectSort === 'lowest' ? pa - pb : pb - pa;
    });
  }, [selectedDisplay, subjectSearch, subjectFilter, subjectSort, target]);

  function SubjectList() {
    if (!filteredCourses.length) {
      return (
        <EmptyState
          compact
          icon={<BookOpen size={20} />}
          title="No matching subjects"
          description={
            subjectSearch || subjectFilter !== 'all'
              ? 'Try clearing your subject search or filter.'
              : 'No subjects are available for this academic session.'
          }
        />
      );
    }
    return (
      <div className="at-course-list">
        {filteredCourses.map((course) => (
          <SubjectProgressCard
            key={course.code}
            course={course}
            target={target}
            expandable
            plannerPart={plannerPart}
          />
        ))}
      </div>
    );
  }

  const dateLabel = selectedDisplay
    ? new Date(selectedDisplay.savedAt).toLocaleString('en-IN')
    : 'Not synced yet';
  const erpProfile =
    profileData?.profile.universityId === studentId ? profileData.profile : null;
  const profileFullName = normalizeProfileFieldValue(erpProfile?.fullName);
  const profilePhotoUrl = erpProfile?.photoUrl || null;
  const sidebarDisplayName = activePreferences.nickname || profileFullName || 'Student';
  const greetingName = activePreferences.nickname || profileFullName || 'Student';
  const termBadge =
    activePreferences.currentYear && activePreferences.currentSemester
      ? `${activePreferences.currentYear} · ${activePreferences.currentSemester}`
      : year && semester
        ? `${year} · ${semester}`
        : 'Select term';

  const topGreeting =
    (clock ? greetingForHour(clock.getHours()) : 'Welcome back') + ', ' + greetingName + '!';
  const topDate = clock
    ? new Intl.DateTimeFormat('en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(clock)
    : 'Academic Workspace';

  const handleGlobalRefresh = () => {
    refreshProfile();
    if (view === 'profile') {
      return;
    }
    if (view === 'payments') {
      refreshPayments();
      return;
    }
    if (view === 'attendance' && terms && year && semester) {
      void syncAttendance();
    } else {
      void loadTerms();
    }
  };

  return (
    <div className="at-app">
      <div className={'at-sidebar-shell ' + (sidebarCollapsed ? 'is-collapsed' : '')}>
        <aside className="at-sidebar">
          <AppSidebarHeader
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
            displayName={sidebarDisplayName}
            photoUrl={profilePhotoUrl}
            studentId={studentId}
            termLabel={termBadge}
          />
          <nav className="at-side-nav" aria-label="Main navigation">
            <button
              type="button"
              className={'at-nav-item ' + (view === 'overview' ? 'active' : '')}
              aria-current={view === 'overview' ? 'page' : undefined}
              title="Overview"
              onClick={()=>setView('overview')}>
              <LayoutDashboard size={18} />
              <span>Overview</span>
              {view === 'overview' && <span className="at-nav-active-dot" />}
            </button>
            <button
              type="button"
              className={'at-nav-item ' + (view === 'attendance' ? 'active' : '')}
              aria-current={view === 'attendance' ? 'page' : undefined}
              title="Attendance"
              onClick={()=>setView('attendance')}>
              <BookOpen size={18} />
              <span>Attendance</span>
              {view === 'attendance' && <span className="at-nav-active-dot" />}
            </button>
            <button
              type="button"
              className={'at-nav-item ' + (view === 'cgpa' ? 'active' : '')}
              aria-current={view === 'cgpa' ? 'page' : undefined}
              title="CGPA"
              onClick={()=>setView('cgpa')}>
              <GraduationCap size={18} />
              <span>CGPA</span>
              {view === 'cgpa' && <span className="at-nav-active-dot" />}
            </button>
            <button
              type="button"
              className={'at-nav-item ' + (view === 'seating' ? 'active' : '')}
              aria-current={view === 'seating' ? 'page' : undefined}
              title="Exam Seating"
              onClick={()=>setView('seating')}>
              <CalendarDays size={18} />
              <span>Exam Seating</span>
              {view === 'seating' && <span className="at-nav-active-dot" />}
            </button>
            <button
              type="button"
              className={'at-nav-item ' + (view === 'timetable' ? 'active' : '')}
              aria-current={view === 'timetable' ? 'page' : undefined}
              title="Timetable"
              onClick={()=>setView('timetable')}>
              <Clock3 size={18} />
              <span>Timetable</span>
              {view === 'timetable' && <span className="at-nav-active-dot" />}
            </button>
            <button
              type="button"
              className={'at-nav-item ' + (view === 'profile' ? 'active' : '')}
              aria-current={view === 'profile' ? 'page' : undefined}
              title="Profile"
              onClick={()=>setView('profile')}>
              <UserRound size={18} />
              <span>Profile</span>
              {view === 'profile' && <span className="at-nav-active-dot" />}
            </button>
            <button
              type="button"
              className={'at-nav-item ' + (view === 'payments' ? 'active' : '')}
              aria-current={view === 'payments' ? 'page' : undefined}
              title="Fee Payments"
              onClick={()=>setView('payments')}>
              <Wallet size={18} />
              <span>Fee Payments</span>
              {view === 'payments' && <span className="at-nav-active-dot" />}
            </button>
            <button
              type="button"
              className={'at-nav-item ' + (view === 'settings' ? 'active' : '')}
              aria-current={view === 'settings' ? 'page' : undefined}
              title="Settings"
              onClick={()=>setView('settings')}>
              <Settings2 size={18} />
              <span>Settings</span>
              {view === 'settings' && <span className="at-nav-active-dot" />}
            </button>
            {showAppDownload && (
              <a
                className="at-nav-item"
                data-attendly-download="true"
                href="https://github.com/void-tech-shiv/ERP/releases/download/attendly-debug-9/app-debug.apk"
                target="_blank"
                rel="noopener noreferrer"
                title="Download Android App">
                <Download size={18} />
                <span>Download Android App</span>
              </a>
            )}
          </nav>
          <AppSidebarFooter
            collapsed={sidebarCollapsed}
            loggingOut={loggingOut}
            onLogout={onLogout}
          />
        </aside>
      </div>

      <div className="at-app-main">
        <TopNavbar
          greeting={topGreeting}
          dateLabel={topDate}
          displayName={sidebarDisplayName}
          photoUrl={profilePhotoUrl}
          studentId={studentId}
          courses={selectedDisplay?.courses || []}
          busy={busy || (view === 'profile' && profileLoading) || (view === 'payments' && paymentsLoading)}
          onNavigate={(next: WorkspaceTab) => setView(next)}
          onRefresh={handleGlobalRefresh}
          onSelectCourse={(code) => {
            setSubjectSearch(code);
            setSubjectFilter('all');
            setView('attendance');
          }}
        />

        <main className="at-workspace">
          {logoutError && (
            <div className="at-message at-message-error" role="alert">
              {logoutError}
            </div>
          )}

          {view==='settings' ? <SettingsScreen
              preferences={activePreferences}
              terms={terms}
              busy={busy}
              target={target}
              photoUrl={profilePhotoUrl}
              displayName={sidebarDisplayName}
              studentId={studentId}
              onTargetChange={updateTarget}
              onRefreshTerms={() => void loadTerms()}
              onLogout={onLogout}
              loggingOut={loggingOut}
              onSave={savePreferences}
            /> : view==='overview' ? <OverviewScreen
              key={studentId}
              studentId={studentId}
              terms={terms}
              year={year}
              semester={semester}
              target={target}
              onTargetChange={updateTarget}
              autoLoadCurrentSession={Boolean(
                activePreferences.currentYear&&activePreferences.currentSemester&&
                activePreferences.currentYear===year&&activePreferences.currentSemester===semester
              )}
              cachedTimetable={overviewTimetable?.studentId===studentId?overviewTimetable:null}
              onTimetableLoaded={(next) => setOverviewTimetable({ ...next, studentId })}
              cachedSeating={seatingSnapshot?.studentId===studentId?seatingSnapshot.records:null}
              onSeatingLoaded={(records) => setSeatingSnapshot({ studentId, records })}
              nickname={activePreferences.nickname}
              studentName={profileFullName}
              showCgpa={activePreferences.showCgpa}
              onCgpaVisibilityChange={showCgpa=>savePreferences({...activePreferences,showCgpa})}
              attendance={display}
              attendanceBusy={busy}
              attendanceError={error}
              onRefreshAttendance={syncAttendance}
              onNavigate={setView}
            /> : view==='cgpa' ? <CGPAScreen key={studentId}/> : view==='seating' ? <ExamSeatingScreen courseNames={courseNames}/> : view==='timetable' ? <TimetableScreen
              courseNames={courseNames}
              currentYear={activePreferences.currentYear}
              currentSemester={activePreferences.currentSemester}
            /> : view==='profile' ? <ProfileScreen
              key={studentId}
              studentId={studentId}
              preferredYear={activePreferences.currentYear}
              preferredSemester={activePreferences.currentSemester}
              sharedOverview={profileData}
              sharedOverviewLoading={profileLoading}
              sharedOverviewError={profileError}
              sharedOverviewErrorCode={profileErrorCode}
              onRefreshOverview={refreshProfile}
            /> : view==='payments' ? <FeePaymentsScreen
              key={studentId}
              preferredYear={activePreferences.currentYear}
              data={paymentsOwnerId === studentId ? paymentsData : null}
              loading={paymentsLoading}
              error={paymentsError}
              errorCode={paymentsErrorCode}
              onRefresh={refreshPayments}
            /> : (
            <>
              <div className="at-page-intro">
                <div>
                  <div className="at-section-label">
                    <span className="at-label-dot" /> LTPS ATTENDANCE ANALYTICS
                  </div>
                  <h1>Attendance Breakdown</h1>
                  <p>Subject-wise weighted attendance and target calculator.</p>
                </div>
                <span className="at-session-badge">
                  <ShieldCheck size={15} /> Secure ERP session
                </span>
              </div>

              <section className="at-term-card">
                <div className="at-term-card-heading">
                  <div className="at-term-icon">
                    <CalendarDays size={19} />
                  </div>
                  <div>
                    <strong>Academic session</strong>
                    <p>Choose the year and semester to inspect attendance</p>
                  </div>
                </div>
                <div className="at-term-controls">
                  <label>
                    Academic year
                    <select
                      value={year}
                      onChange={(e) => setYear(e.target.value)}
                      disabled={busy || !terms}
                      aria-label="Academic year">
                      <option value="">
                        {loading === 'terms' ? 'Loading years…' : 'Select year'}
                      </option>
                      {terms?.years.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Semester
                    <select
                      value={semester}
                      onChange={(e) => setSemester(e.target.value)}
                      disabled={busy || !terms}
                      aria-label="Semester">
                      <option value="">
                        {loading === 'terms' ? 'Loading semesters…' : 'Select semester'}
                      </option>
                      {terms?.semesters.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="at-btn at-btn-primary"
                    type="button"
                    onClick={()=>void syncAttendance()}
                    disabled={busy||!terms||!year||!semester}>
                    {loading === 'attendance' ? (
                      <>
                        <span className="at-spinner at-spinner-white" /> Syncing…
                      </>
                    ) : (
                      <>
                        <RefreshCw size={16} /> Sync attendance
                      </>
                    )}
                  </button>
                  <button
                    className="at-icon-button at-terms-reload"
                    type="button"
                    disabled={busy}
                    onClick={() => void loadTerms()}
                    title="Reload academic terms"
                    aria-label="Reload academic terms">
                    <RefreshCw size={17} />
                  </button>
                </div>
                {error && (
                  <div className="at-message at-message-error" role="alert">
                    {error}
                  </div>
                )}
              </section>

              {loading === 'attendance' && !selectedDisplay && (
                <LoadingSkeleton rows={4} label="Syncing attendance from ERP" />
              )}

              {!selectedDisplay && loading !== 'attendance' && (
                <EmptyState
                  icon={<ChartNoAxesCombined size={26} />}
                  tag="READY TO SYNC"
                  title="Select a semester to load attendance"
                  description="Choose your academic year and semester above, then click Sync attendance to view live LTPS analytics."
                />
              )}

              {selectedDisplay && (
                <>
                  <div className="at-data-meta">
                    <div>
                      <span className="at-data-source">
                        <span className="at-online-dot" />
                        {selectedDisplay.cached ? 'Saved on this device' : 'ERP attendance'}
                      </span>
                      <span>
                        {selectedDisplay.academicYear} · {selectedDisplay.semester}
                      </span>
                    </div>
                    <span>
                      <Clock3 size={14} />
                      {dateLabel}
                    </span>
                  </div>
                  {selectedDisplay.cached && (
                    <div className="at-cache-notice">
                      <ShieldCheck size={16} />
                      You&apos;re viewing a saved snapshot. Use Sync attendance for the latest ERP
                      counts.
                    </div>
                  )}

                  <div className="at-att-summary-grid">
                    <StatCard
                      tone="sky"
                      icon={<BookOpen size={20} />}
                      value={summary.totalSubjects}
                      label="Total Subjects"
                      meta="Synced for selected semester"
                    />
                    <StatCard
                      tone="mint"
                      icon={<ShieldCheck size={20} />}
                      value={summary.safeCount}
                      label={`Safe (>= ${target}%)`}
                      meta="Meeting your attendance target"
                    />
                    <StatCard
                      tone="peach"
                      icon={<Target size={20} />}
                      value={summary.belowCount}
                      label="Below Target"
                      alertBorder={summary.belowCount > 0}
                      meta={
                        summary.belowCount > 0
                          ? 'Requires upcoming attendance'
                          : 'All subjects above target'
                      }
                    />
                  </div>

                  <div className="at-att-layout">
                    <section className="at-panel">
                      <div className="at-panel-head">
                        <div>
                          <h2>Subject attendance</h2>
                          <p>Tap any subject to expand LTPS weights and class projections</p>
                        </div>
                      </div>

                      <div className="at-att-toolbar">
                        <div className="at-search-box">
                          <Search size={15} aria-hidden="true" />
                          <input
                            type="search"
                            value={subjectSearch}
                            placeholder="Filter by course code or name..."
                            aria-label="Filter subjects"
                            onChange={(e) => setSubjectSearch(e.target.value)}
                          />
                        </div>
                        <div className="at-att-filters">
                          <div className="at-att-filter-pills" role="group" aria-label="Status filter">
                            {(
                              [
                                ['all', 'All'],
                                ['below', 'Below target'],
                                ['safe', 'Safe'],
                              ] as const
                            ).map(([key, label]) => (
                              <button
                                key={key}
                                type="button"
                                className={subjectFilter === key ? 'active' : ''}
                                aria-pressed={subjectFilter === key}
                                onClick={() => setSubjectFilter(key)}>
                                {label}
                              </button>
                            ))}
                          </div>
                          <select
                            className="at-att-sort"
                            aria-label="Sort subjects"
                            value={subjectSort}
                            onChange={(e) => setSubjectSort(e.target.value as SubjectSort)}>
                            <option value="lowest">Lowest % first</option>
                            <option value="highest">Highest % first</option>
                            <option value="name">Name A–Z</option>
                          </select>
                        </div>
                      </div>

                      <SubjectList />
                    </section>

                    <div className="at-att-sidebar-col">
                      <section className="at-panel">
                        <div className="at-panel-head">
                          <div>
                            <h2>Overall breakdown</h2>
                            <p>Weighted attended vs missed units</p>
                          </div>
                        </div>
                        <AttendanceDonut
                          attended={summary.attended}
                          conducted={summary.conducted}
                          target={target}
                        />
                      </section>

                      <section className="at-panel at-goal-panel">
                        <div className="at-panel-head">
                          <div>
                            <h2>Goal calculator</h2>
                            <p>Simulate overall attendance by component</p>
                          </div>
                          <Target size={19} />
                        </div>
                        <div
                          className="at-goal-ring"
                          style={
                            {
                              '--progress': Math.min(100, Math.max(0, summary.percent || 0)) + '%',
                            } as React.CSSProperties
                          }>
                          <div>
                            <strong
                              className={'at-text-' + attendanceTone(summary.percent, target)}>
                              {fmt(summary.percent)}
                            </strong>
                            <span>of {target}% goal</span>
                          </div>
                        </div>
                        <div className="at-goal-row">
                          <span>Target percentage</span>
                          <strong>{target}%</strong>
                        </div>
                        <input
                          type="range"
                          min="50"
                          max="95"
                          value={target}
                          aria-label="Attendance target"
                          onChange={(e) => updateTarget(Number(e.target.value))}
                        />
                        <div className="at-slider-ends">
                          <span>50%</span>
                          <span>95%</span>
                        </div>

                        <div className="at-goal-controls" style={{ marginTop: 12 }}>
                          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
                            Project component
                          </span>
                          <div className="at-goal-part-pills" role="group" aria-label="Projection component">
                            {PARTS.map((p) => (
                              <button
                                key={p}
                                type="button"
                                className={plannerPart === p ? 'active' : ''}
                                onClick={() => setPlannerPart(p)}>
                                {p}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="at-goal-tiles" style={{ marginTop: 12 }}>
                          <div className="at-goal-tile">
                            <span>Can safely miss</span>
                            <strong>{summary.plan.canMiss}</strong>
                          </div>
                          <div className="at-goal-tile">
                            <span>Must attend</span>
                            <strong>{summary.plan.mustAttend ?? '—'}</strong>
                          </div>
                          <div className="at-goal-tile">
                            <span>Need attention</span>
                            <strong>{summary.belowCount}</strong>
                          </div>
                        </div>
                      </section>

                      <section className="at-help-card">
                        <div className="at-help-icon">
                          <ShieldCheck size={18} />
                        </div>
                        <div>
                          <strong>LTPS weights active</strong>
                          <p>
                            Lecture 100% · Tutorial 50% · Practical 50% · Skill 25%. Only attendance
                            counts are cached on this device.
                          </p>
                        </div>
                      </section>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          <footer className="at-dashboard-footer">
            <span>© {new Date().getFullYear()} KLAttendly · Independent student project</span>
            <span>L 100% · T 50% · P 50% · S 25%</span>
          </footer>
        </main>
      </div>

      <MobileBottomNavigation active={view} onChange={(next) => setView(next)} />
    </div>
  );
}
