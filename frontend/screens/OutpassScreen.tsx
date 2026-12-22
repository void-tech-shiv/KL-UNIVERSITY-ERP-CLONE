'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  CalendarDays,
  CheckCircle2,
  Clock3,
  DoorOpen,
  ExternalLink,
  Eye,
  Filter,
  History,
  Info,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Utensils,
  XCircle,
} from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { StatCard } from '../components/StatCard';
import {
  fetchAllOutpassHistoryPages,
  fetchOutpassEligibility,
  fetchOutpassHistoryPage,
  OutpassApiError,
  submitHourlyOutpassRequest,
} from '../lib/client/outpass_api';
import {
  buildOutpassSubmissionPayload,
  classifyOutpassSchedule,
  computeOutpassSummary,
  createOutpassSubmissionKey,
  ERP_OUTPASS_HOURLY_URL,
  ERP_OUTPASS_LIST_URL,
  NO_VALID_RETURN_TIME_MESSAGE,
  OUTPASS_SUBMIT_CONFIRM_PROMPT,
  OUTPASS_SUBMIT_SUCCESS_MESSAGE,
  evaluateDailyOutpassEligibility,
  evaluateOutpassOverviewStatus,
  filterAndSortOutpassRequests,
  findCurrentlyValidApprovedOutpass,
  formatOutpassDateDisplay,
  formatOutpassDateTime24h,
  formatOutpassTime24h,
  getAvailableDepartureSlots,
  getAvailableReturnSlots,
  getRecentOutpassRequests,
  mergeOutpassPages,
  validateHourlyOutpassDraft,
  validateMultiDayOutpassDraft,
  type HourlyOutpassDraft,
  type MealPreferenceValue,
  type MultiDayOutpassDraft,
  type OutpassApprovalStatus,
  type OutpassCategory,
  type OutpassEligibilityApiResponse,
  type OutpassMealPreferences,
  type OutpassRequest,
  type OutpassSubmissionResult,
  type OutpassSubView,
} from '../lib/outpass_helpers';
import { getAcademicDateParts, parseClockTimeMinutes } from '../lib/schedule_engine';

const DEFAULT_MEALS: OutpassMealPreferences = {
  breakfast: 'not_required',
  lunch: 'not_required',
  snack: 'not_required',
  dinner: 'not_required',
};

function approvalPillClass(status: OutpassApprovalStatus): string {
  switch (status) {
    case 'approved':
      return 'at-outpass-pill is-approved';
    case 'pending':
      return 'at-outpass-pill is-pending';
    case 'rejected':
      return 'at-outpass-pill is-rejected';
    case 'cancelled':
      return 'at-outpass-pill is-cancelled';
    default:
      return 'at-outpass-pill is-unknown';
  }
}

function scheduleBadgeLabel(req: OutpassRequest, nowMs: number) {
  return classifyOutpassSchedule(req, nowMs);
}

function schedulePillClass(status: string): string {
  if (status === 'currently_valid') return 'at-outpass-sched is-valid';
  if (status === 'upcoming') return 'at-outpass-sched is-upcoming';
  if (status === 'past') return 'at-outpass-sched is-past';
  return 'at-outpass-sched is-unavailable';
}

export default function OutpassScreen({
  online = true,
  studentId,
  csrfToken = '',
  refreshNonce = 0,
  initialSubView = 'dashboard',
}: {
  online?: boolean;
  studentId: string;
  csrfToken?: string;
  refreshNonce?: number;
  initialSubView?: OutpassSubView;
}) {
  const [subView, setSubView] = useState<OutpassSubView>(initialSubView);
  const [records, setRecords] = useState<OutpassRequest[]>([]);
  const [portalOnly, setPortalOnly] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState<OutpassRequest | null>(null);
  const [currentPage, setCurrentPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [totalItems, setTotalItems] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [nextPage, setNextPage] = useState<number | null>(1);
  const [exceededMaxPages, setExceededMaxPages] = useState(false);

  const [loadingInitial, setLoadingInitial] = useState(false);
  const [loadingAllPages, setLoadingAllPages] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [partialPageError, setPartialPageError] = useState('');

  // Authoritative daily eligibility state
  const [eligibilityResp, setEligibilityResp] = useState<OutpassEligibilityApiResponse | null>(null);
  const [eligibilityLoading, setEligibilityLoading] = useState(false);
  const [eligibilityError, setEligibilityError] = useState('');

  // History filters & sorting
  const [statusFilter, setStatusFilter] = useState<OutpassApprovalStatus | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<OutpassCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest'>('newest');

  // Forms
  const nowMs = Date.now();
  const todayIso = useMemo(() => getAcademicDateParts(nowMs).dateIso, [nowMs]);

  const [hourlyDraft, setHourlyDraft] = useState<HourlyOutpassDraft>(() => ({
    appliedDateIso: getAcademicDateParts(Date.now()).dateIso,
    outTime: '',
    inTime: '',
    reason: '',
    meals: { ...DEFAULT_MEALS },
  }));

  const [multiDraft, setMultiDraft] = useState<MultiDayOutpassDraft>(() => ({
    departureDateIso: getAcademicDateParts(Date.now()).dateIso,
    departureTime: '09:00',
    returnDateIso: getAcademicDateParts(Date.now() + 86_400_000).dateIso,
    returnTime: '18:00',
    reason: '',
    meals: { ...DEFAULT_MEALS },
  }));

  const [reviewMode, setReviewMode] = useState<'hourly' | 'multiday' | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submissionKey, setSubmissionKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitUncertain, setSubmitUncertain] = useState(false);
  const [submissionSuccess, setSubmissionSuccess] = useState<OutpassSubmissionResult | null>(null);
  const submittingRef = useRef(false);
  const launchLockRef = useRef(false);

  const abortHistoryRef = useRef<AbortController | null>(null);
  const abortEligRef = useRef<AbortController | null>(null);
  const lastLoadedStudentRef = useRef('');

  useEffect(() => {
    setSubView(initialSubView);
  }, [initialSubView]);

  const navigateSubView = useCallback((next: OutpassSubView, req?: OutpassRequest | null) => {
    if (submittingRef.current) return;
    if (req !== undefined) setSelectedRequest(req);
    setReviewMode(null);
    setConfirmSubmitOpen(false);
    setSubmitError('');
    setSubmitUncertain(false);
    setSubmissionSuccess(null);
    setShowErrors(false);
    setSubView(next);
  }, []);

  const activeDateForCheck =
    subView === 'apply-days' ? multiDraft.departureDateIso : subView === 'apply-hours' ? hourlyDraft.appliedDateIso || todayIso : todayIso;
  const activeEndDateForCheck = subView === 'apply-days' ? multiDraft.returnDateIso : activeDateForCheck;

  const syncPageOneAndEligibility = useCallback(
    async ({ force = false }: { force?: boolean } = {}) => {
      abortHistoryRef.current?.abort();
      abortEligRef.current?.abort();
      setEligibilityLoading(true);
      const ctrl = new AbortController();
      abortHistoryRef.current = ctrl;

      setLoadingInitial(true);
      setLoadingAllPages(true);
      setHistoryError('');
      setPartialPageError('');

      try {
        const res = await fetchAllOutpassHistoryPages({
          signal: ctrl.signal,
          forceRefresh: force,
          onProgress: (progress) => {
            if (ctrl.signal.aborted) return;
            setRecords(progress.records);
            setCurrentPage(progress.currentPage);
            setTotalPages(progress.totalPages);
            setTotalItems(progress.totalItems);
            setHasNextPage(progress.currentPage < progress.totalPages && !progress.exceededMaxPages);
            setNextPage(
              progress.currentPage < progress.totalPages && !progress.exceededMaxPages
                ? progress.currentPage + 1
                : null,
            );
            setExceededMaxPages(progress.exceededMaxPages);
            if (progress.partialError) {
              setPartialPageError(progress.partialError);
            }
            setLoadingInitial(false);
            if (progress.done) {
              setLoadingAllPages(false);
            }
          },
        });
        if (ctrl.signal.aborted) return;

        setRecords(res.records);
        setCurrentPage(res.currentPage);
        setTotalPages(res.totalPages);
        setTotalItems(res.totalItems);
        setHasNextPage(false);
        setNextPage(null);
        setExceededMaxPages(res.exceededMaxPages);
        if (res.partialError) {
          setPartialPageError(res.partialError);
        }

        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('attendly:sync-snapshot', {
              detail: { domain: 'outpass', summary: { records: res.records } },
            }),
          );
        }
      } catch (err) {
        if (ctrl.signal.aborted) return;
        setHistoryError(
          err instanceof OutpassApiError || err instanceof Error
            ? err.message
            : 'Unable to load hostel outpass history.',
        );
      } finally {
        if (!ctrl.signal.aborted) {
          setLoadingInitial(false);
          setLoadingAllPages(false);
        }
      }

      if (ctrl.signal.aborted) return;
      const checkDate = activeDateForCheck;
      abortEligRef.current?.abort();
      const eligCtrl = new AbortController();
      abortEligRef.current = eligCtrl;
      setEligibilityLoading(true);
      setEligibilityError('');
      try {
        const elig = await fetchOutpassEligibility(checkDate, {
          signal: eligCtrl.signal,
          forceRefresh: force,
        });
        if (eligCtrl.signal.aborted) return;
        setEligibilityResp(elig);
        setPortalOnly(false);
      } catch (err) {
        if (eligCtrl.signal.aborted) return;
        setEligibilityError(
          err instanceof OutpassApiError || err instanceof Error
            ? err.message
            : 'Unable to verify daily outpass eligibility.',
        );
        setEligibilityResp(null);
      } finally {
        if (!eligCtrl.signal.aborted) setEligibilityLoading(false);
      }
    },
    [activeDateForCheck],
  );

  // Lazy load on mount or student switch, and abort cleanly on unmount
  useEffect(() => {
    if (lastLoadedStudentRef.current !== studentId) {
      lastLoadedStudentRef.current = studentId;
      setRecords([]);
      setSelectedRequest(null);
      setCurrentPage(0);
      setTotalItems(0);
      setHasNextPage(false);
      setNextPage(1);
      setEligibilityResp(null);
      setHistoryError('');
      setEligibilityError('');
      setPartialPageError('');
      setSubmissionSuccess(null);
      setSubmitError('');
      setSubmitUncertain(false);
      setConfirmSubmitOpen(false);
    }
    void syncPageOneAndEligibility({ force: false });
    return () => {
      abortHistoryRef.current?.abort();
      abortEligRef.current?.abort();
    };
  }, [studentId, syncPageOneAndEligibility]);

  // Global header Refresh support
  const lastNonceRef = useRef(refreshNonce);
  useEffect(() => {
    if (refreshNonce !== lastNonceRef.current) {
      lastNonceRef.current = refreshNonce;
      void syncPageOneAndEligibility({ force: true });
    }
  }, [refreshNonce, syncPageOneAndEligibility]);

  // Re-check eligibility automatically when page becomes visible (resume/date rollover)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void syncPageOneAndEligibility({ force: true });
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [syncPageOneAndEligibility]);

  const loadNextHistoryPage = useCallback(async () => {
    if (loadingMore || loadingInitial || !hasNextPage || nextPage === null) return;
    setLoadingMore(true);
    setPartialPageError('');
    try {
      const res = await fetchOutpassHistoryPage(nextPage);
      setRecords((prev) => mergeOutpassPages(prev, res.records).records);
      setCurrentPage(res.currentPage);
      setTotalPages(res.totalPages);
      setTotalItems(res.totalItems);
      setHasNextPage(res.hasNextPage);
      setNextPage(res.nextPage);
      setExceededMaxPages(res.exceededMaxPages);
    } catch (err) {
      setPartialPageError(
        err instanceof Error
          ? `${err.message} Previously loaded records are preserved below.`
          : 'Failed to load next page. Previously loaded records are preserved below.',
      );
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, loadingInitial, hasNextPage, nextPage]);

  const combinedEligibilityPool = useMemo(() => {
    const merged = mergeOutpassPages(records, eligibilityResp?.recentRecords || []);
    return merged.records;
  }, [records, eligibilityResp]);

  const dailyEligibility = useMemo(() => {
    if (eligibilityLoading || eligibilityError || !eligibilityResp || eligibilityResp.targetDateIso !== activeDateForCheck) {
      return evaluateDailyOutpassEligibility({
        targetDateIso: activeDateForCheck,
        targetEndDateIso: activeEndDateForCheck,
        historyRecords: combinedEligibilityPool,
        eligibilityVerified: false,
        upstreamBlockedMessage: eligibilityError || null,
      });
    }
    return evaluateDailyOutpassEligibility({
      targetDateIso: activeDateForCheck,
      targetEndDateIso: activeEndDateForCheck,
      historyRecords: combinedEligibilityPool,
      eligibilityVerified: eligibilityResp.upstreamVerified === true,
      ineligibleHostel: eligibilityResp.ineligibleHostel,
      upstreamBlockedMessage: eligibilityResp.upstreamMessage,
    });
  }, [
    eligibilityLoading,
    eligibilityError,
    eligibilityResp,
    activeDateForCheck,
    activeEndDateForCheck,
    combinedEligibilityPool,
  ]);

  const summary = useMemo(
    () => computeOutpassSummary(records, totalItems > 0 ? totalItems : records.length),
    [records, totalItems],
  );

  const activeValidPass = useMemo(
    () => findCurrentlyValidApprovedOutpass(records, Date.now()),
    [records],
  );

  const overviewStatus = useMemo(
    () =>
      evaluateOutpassOverviewStatus({
        requests: records,
        historyAvailable: !historyError || records.length > 0,
        eligibility: eligibilityResp && !eligibilityError ? dailyEligibility : null,
        nowMs,
      }),
    [records, historyError, eligibilityResp, eligibilityError, dailyEligibility, nowMs],
  );

  const recentRequests = useMemo(() => getRecentOutpassRequests(records, 5), [records]);

  const filteredHistory = useMemo(
    () =>
      filterAndSortOutpassRequests(records, {
        status: statusFilter,
        category: categoryFilter,
        search: searchQuery,
        dateFrom,
        dateTo,
        sortBy,
      }),
    [records, statusFilter, categoryFilter, searchQuery, dateFrom, dateTo, sortBy],
  );

  // Intersect ERP options with the half-hour rules. Without a verified form,
  // the local slot list can only be used to review a draft for the portal.
  const capabilities = eligibilityResp?.targetDateIso === activeDateForCheck
    ? eligibilityResp.capabilities : undefined;
  const { totalMinutes } = getAcademicDateParts(nowMs);
  const departureSlots = getAvailableDepartureSlots(hourlyDraft.appliedDateIso, nowMs)
    .filter(slot => (hourlyDraft.appliedDateIso !== todayIso || slot.minutes > totalMinutes) &&
      (!capabilities?.departureTimes || capabilities.departureTimes.includes(slot.value24)));
  const selectedOutMins = parseClockTimeMinutes(hourlyDraft.outTime);
  const returnSlots = (selectedOutMins === null ? [] : getAvailableReturnSlots(selectedOutMins))
    .filter(slot => !capabilities?.returnTimes || capabilities.returnTimes.includes(slot.value24));
  const selectedSlotsValid = departureSlots.some(s => s.value24 === hourlyDraft.outTime) &&
    returnSlots.some(s => s.value24 === hourlyDraft.inTime);
  const hourlyValidation = useMemo(
    () => validateHourlyOutpassDraft(hourlyDraft, Date.now()),
    [hourlyDraft],
  );
  const multiValidation = useMemo(
    () => validateMultiDayOutpassDraft(multiDraft, Date.now()),
    [multiDraft],
  );

  const openOfficialErpPortal = useCallback((url: string) => {
    if (launchLockRef.current) return;
    launchLockRef.current = true;
    window.open(url, '_blank', 'noopener,noreferrer');
    setTimeout(() => {
      launchLockRef.current = false;
    }, 900);
  }, []);

  const isHome = reviewMode === 'multiday';
  const directSubmissionVerified = !portalOnly && eligibilityResp?.upstreamFormAvailable &&
    (isHome ? capabilities?.directMultiDaySubmissionVerified : capabilities?.directSubmissionVerified);
  const canSend = online && dailyEligibility.canApply && !submitting && !submitUncertain &&
    (isHome ? multiValidation.valid : hourlyValidation.valid && selectedSlotsValid);

  const handleConfirmAndSubmit = async (overrideKey?: string) => {
    if (submittingRef.current || !reviewMode || !canSend || !directSubmissionVerified) return;
    const activeKey = overrideKey || submissionKey || createOutpassSubmissionKey();
    if (!submissionKey) setSubmissionKey(activeKey);
    const built = buildOutpassSubmissionPayload(isHome ? {
      category: 'multiday',
      appliedDateIso: multiDraft.departureDateIso,
      returnDateIso: multiDraft.returnDateIso,
      outTime: multiDraft.departureTime,
      inTime: multiDraft.returnTime,
      reason: multiDraft.reason,
      submissionKey: activeKey,
    } : { ...hourlyDraft, submissionKey: activeKey }, Date.now());
    if (!built.ok) {
      setShowErrors(true);
      setConfirmSubmitOpen(false);
      setSubmitError(built.message);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError('');
    setSubmitUncertain(false);

    try {
      let activeCsrf = csrfToken;
      if (!activeCsrf) {
        const sRes = await fetch('/api/erp/session', {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const sJson = (await sRes.json().catch(() => null)) as { csrfToken?: string } | null;
        activeCsrf = sJson?.csrfToken || '';
      }

      const result = await submitHourlyOutpassRequest(built.payload, activeCsrf);
      setConfirmSubmitOpen(false);
      setReviewMode(null);
      setSubmissionSuccess(result);
      if (isHome) {
        setMultiDraft(prev => ({ ...prev, reason: '' }));
      } else {
        setHourlyDraft(prev => ({ ...prev, outTime: '', inTime: '', reason: '' }));
      }
      void syncPageOneAndEligibility({ force: true });
    } catch (err) {
      setConfirmSubmitOpen(false);
      if (err instanceof OutpassApiError) {
        setSubmitError(err.message);
        setSubmitUncertain(Boolean(err.uncertain));
        if (err.fallbackUrl && !err.uncertain) setPortalOnly(true);
      } else {
        setSubmitError(err instanceof Error ? err.message : 'Unable to submit outpass request.');
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const slotChanged = !isHome && hourlyDraft.inTime && !selectedSlotsValid && !eligibilityLoading;
  const reviewActions = (
    <>
      {slotChanged && <p role="alert">Choose updated times before you continue.</p>}
      {submitError && (submitUncertain ? (
        <div className="at-cache-notice" role="status"><Clock3 size={16} /> {submitError}</div>
      ) : (
        <div className="at-message at-message-error" role="alert">{submitError}</div>
      ))}
      {submitUncertain ? (
        <button type="button" className="at-btn at-btn-outline" onClick={() => {
          // A previous history filter could hide the request the student is checking.
          setStatusFilter('all');
          setCategoryFilter('all');
          setSearchQuery('');
          setDateFrom('');
          setDateTo('');
          setSortBy('newest');
          navigateSubView('history');
          void syncPageOneAndEligibility({ force: true });
        }}>Check request history</button>
      ) : (
        <>
          <p className="at-outpass-muted">
            {directSubmissionVerified
              ? 'Your request will be sent to KL ERP for warden approval.'
              : 'Direct ERP submission could not be verified for this session. Please refresh eligibility or try again.'}
          </p>
          <div className="at-outpass-cta-row">
            <button type="button" className="at-btn at-btn-ghost" disabled={submitting}
              onClick={() => { setSubmitError(''); setReviewMode(null); setConfirmSubmitOpen(false); }}>
              Edit Request
            </button>
            {directSubmissionVerified && (
              <button type="button" className="at-btn at-btn-primary" disabled={!canSend}
                onClick={() => {
                  const key = createOutpassSubmissionKey();
                  setSubmissionKey(key);
                  setSubmitError('');
                  void handleConfirmAndSubmit(key);
                }}>
                {submitting ? 'Submitting and checking with ERP…' : 'Submit Request'}
              </button>
            )}
          </div>
        </>
      )}
    </>
  );

  const renderEligibilityBanner = () => {
    // A confirmed request itself makes the next application ineligible.
    if (submissionSuccess) return null;
    if (eligibilityLoading) {
      return (
        <div className="at-cache-notice" role="status">
          <Clock3 size={16} /> Verifying daily hostel outpass eligibility…
        </div>
      );
    }
    if (dailyEligibility.status === 'error') {
      return (
        <div className="at-message at-message-error" role="alert">
          <ShieldAlert size={16} />
          <div style={{ flex: 1 }}>
            <strong>Eligibility verification failed</strong>
            <div>{dailyEligibility.message}</div>
          </div>
          <button
            type="button"
            className="at-btn at-btn-ghost"
            onClick={() => void syncPageOneAndEligibility({ force: true })}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      );
    }
    if (!dailyEligibility.canApply) {
      return (
        <div className="at-outpass-limit-banner" role="alert">
          <AlertTriangle size={18} />
          <div style={{ flex: 1 }}>
            <strong>{dailyEligibility.status === 'ineligible' ? 'Hostel residents only' :
              dailyEligibility.status === 'blocked_existing' ? 'Daily limit reached' : 'Application unavailable'}</strong>
            <p>{dailyEligibility.message}</p>
            {dailyEligibility.blockingRequest && (
              <div className="at-outpass-limit-meta">
                <span>
                  Existing Request: <strong>{dailyEligibility.blockingRequest.outingDate}</strong> ·{' '}
                  {dailyEligibility.blockingRequest.approvalLabel}
                </span>
                <button
                  type="button"
                  className="at-btn at-btn-outline"
                  onClick={() => navigateSubView('details', dailyEligibility.blockingRequest)}>
                  <Eye size={14} /> View Existing Request
                </button>
              </div>
            )}
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="at-outpass-root">
      <div className="at-page-intro">
        <div>
          <div className="at-section-label">
            <span className="at-label-dot" /> HOSTEL SERVICES
          </div>
          <h1>Hostel Outpass</h1>
          <p>Hourly &amp; multi-day outing requests, daily eligibility check, and approval tracking.</p>
        </div>
        <div className="at-outpass-top-actions">
          {subView !== 'dashboard' && (
            <button
              type="button"
              className="at-btn at-btn-ghost"
              onClick={() => navigateSubView('dashboard')}>
              <ArrowLeft size={15} /> Back to Dashboard
            </button>
          )}
          <button
            type="button"
            className="at-btn at-btn-outline"
            disabled={loadingInitial || eligibilityLoading}
            onClick={() => void syncPageOneAndEligibility({ force: true })}>
            <RefreshCw size={15} className={loadingInitial ? 'at-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      {subView === 'history' && submissionSuccess && (
        <p className="at-cache-notice" role="status">{submissionSuccess.message}</p>
      )}
      {!online && <p className="at-cache-notice" role="status">Reconnect to verify eligibility and apply.</p>}
      {eligibilityResp?.ineligibleHostel && (
        <p className="at-cache-notice" role="status">Outing requests are available to eligible hostel residents.</p>
      )}
      {/* Sub-navigation bar */}
      <div className="at-profile-tabs" role="tablist" aria-label="Hostel outpass sections">
        {(
          [
            ['dashboard', 'Overview', DoorOpen],
            ['apply-hours', 'Local outing', Clock3],
            ['apply-days', 'Home outing', CalendarDays],
            ['history', 'Request History', History],
          ] as const
        ).map(([id, label, Icon]) => {
          if (eligibilityResp?.ineligibleHostel && id.startsWith('apply-')) return null;
          const active = subView === id || (subView === 'details' && id === 'history');
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              className={'at-profile-tab-btn ' + (active ? 'is-active' : '')}
              onClick={() => navigateSubView(id)}>
              <Icon size={15} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {historyError && !records.length && (
        <div className="at-message at-message-error" role="alert">
          <AlertTriangle size={16} />
          <div style={{ flex: 1 }}>{historyError}</div>
          <button
            type="button"
            className="at-btn at-btn-ghost"
            onClick={() => void syncPageOneAndEligibility({ force: true })}>
            Retry
          </button>
        </div>
      )}

      {/* ==================== DASHBOARD ==================== */}
      {subView === 'dashboard' && (
        <div className="at-outpass-stack">
          {renderEligibilityBanner()}

          {/* Smart Outpass Status Card */}
          {loadingInitial && !records.length ? (
            <LoadingSkeleton rows={2} label="Checking outpass status" />
          ) : (
            <section
              className={`at-panel at-outpass-status-card is-${overviewStatus.kind}`}
              aria-label="Current outpass status">
              <div className="at-outpass-status-head">
                <div className="at-outpass-status-title-group">
                  <span
                    className={`at-outpass-pill ${
                      overviewStatus.kind === 'active' || overviewStatus.kind === 'upcoming'
                        ? 'is-approved'
                        : overviewStatus.kind === 'pending'
                          ? 'is-pending'
                          : overviewStatus.kind === 'unavailable'
                            ? 'is-rejected'
                            : 'is-cancelled'
                    }`}>
                    {overviewStatus.kind === 'active'
                      ? 'Active Approved Pass'
                      : overviewStatus.kind === 'upcoming'
                        ? 'Upcoming Approved Pass'
                        : overviewStatus.kind === 'pending'
                          ? 'Pending Approval'
                          : overviewStatus.kind === 'unavailable'
                            ? 'Status Unavailable'
                            : 'Inactive'}
                  </span>
                  <h2>{overviewStatus.title}</h2>
                </div>
                <div className="at-outpass-status-badges">
                  {overviewStatus.validityLabel && (
                    <span className="at-outpass-sched is-valid">
                      {overviewStatus.validityLabel}
                    </span>
                  )}
                  {overviewStatus.eligibilityBadge && (
                    <span
                      className={`at-outpass-elig-chip is-${overviewStatus.eligibilityBadge.tone}`}>
                      {overviewStatus.eligibilityBadge.label}
                    </span>
                  )}
                  {overviewStatus.request && (
                    <button
                      type="button"
                      className="at-btn at-btn-outline at-btn-sm"
                      onClick={() => navigateSubView('details', overviewStatus.request)}>
                      <Eye size={14} /> Details
                    </button>
                  )}
                </div>
              </div>
              <p className="at-outpass-status-sub">{overviewStatus.subtitle}</p>
              {overviewStatus.timingSummary && (
                <div className="at-outpass-active-meta">
                  <span>
                    <Clock3 size={14} /> {overviewStatus.timingSummary}
                  </span>
                  {overviewStatus.request?.wardenName && (
                    <span>Warden: {overviewStatus.request.wardenName}</span>
                  )}
                </div>
              )}
            </section>
          )}

          {/* 5 Summary Statistics Cards */}
          {loadingInitial && !records.length ? (
            <LoadingSkeleton rows={2} label="Loading outpass statistics" />
          ) : historyError && !records.length ? null : (
            <>
              <div className="at-outpass-summary-grid" aria-busy={loadingAllPages}>
                <StatCard
                  tone="sky"
                  icon={<DoorOpen size={20} />}
                  value={loadingAllPages ? '…' : summary.totalKnown}
                  label="Total Requests"
                  meta="All submitted requests"
                />
                <StatCard
                  tone="mint"
                  icon={<CheckCircle2 size={20} />}
                  value={loadingAllPages ? '…' : summary.approved}
                  label="Approved"
                  meta="Warden authorized"
                />
                <StatCard
                  tone="peach"
                  icon={<Clock3 size={20} />}
                  value={loadingAllPages ? '…' : summary.pending}
                  label="Pending"
                  meta="Awaiting review"
                />
                <StatCard
                  tone="danger"
                  icon={<XCircle size={20} />}
                  value={loadingAllPages ? '…' : summary.rejected}
                  label="Rejected"
                  meta="Declined requests"
                />
                <StatCard
                  tone="slate"
                  icon={<History size={20} />}
                  value={loadingAllPages ? '…' : summary.cancelled}
                  label="Cancelled"
                  meta="Cancelled outings"
                />
              </div>
              {partialPageError && (
                <p className="at-outpass-partial-note" role="status">
                  <Info size={13} /> Showing verified records from loaded pages; additional pages could not be refreshed.
                </p>
              )}
            </>
          )}

          {/* Recent Outpass History (latest 5) */}
          <section className="at-panel" aria-label="Recent Outpass History">
            <div className="at-panel-head">
              <div>
                <h2>Recent Outpass History</h2>
                <p>Latest submitted outing requests and approval status.</p>
              </div>
              <button
                type="button"
                className="at-text-button"
                onClick={() => navigateSubView('history')}>
                View All →
              </button>
            </div>

            {loadingInitial && !records.length ? (
              <LoadingSkeleton rows={3} label="Loading recent outpass requests" />
            ) : historyError && !records.length ? (
              <EmptyState
                compact
                icon={<AlertTriangle size={18} />}
                title="Unable to load recent requests"
                description={historyError}
                action={
                  <button
                    type="button"
                    className="at-btn at-btn-outline at-btn-sm"
                    onClick={() => void syncPageOneAndEligibility({ force: true })}>
                    Retry
                  </button>
                }
              />
            ) : recentRequests.length === 0 ? (
              <EmptyState
                compact
                icon={<History size={18} />}
                title="No outpass requests yet"
                description="Submitted local and home outing requests will appear here."
              />
            ) : (
              <>
                <div className="at-outpass-recent-table-wrap">
                  <table className="at-att-table at-outpass-recent-table">
                    <thead>
                      <tr>
                        <th>Type</th>
                        <th>Request Date</th>
                        <th>Out</th>
                        <th>Expected In</th>
                        <th>Reason</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentRequests.map((req) => (
                        <tr
                          key={req.requestId}
                          className="at-outpass-recent-row"
                          onClick={() => navigateSubView('details', req)}>
                          <td>
                            <strong>{req.outingCategory === 'multiday' ? 'Home' : 'Local'}</strong>
                          </td>
                          <td>{formatOutpassDateDisplay(req.outingDateIso || req.outingDate)}</td>
                          <td className="at-v10-tabular">
                            {req.outingCategory === 'multiday'
                              ? formatOutpassDateTime24h(req.outDateTime || req.outingDate)
                              : formatOutpassTime24h(req.outTime) || '—'}
                          </td>
                          <td className="at-v10-tabular">
                            {req.outingCategory === 'multiday'
                              ? formatOutpassDateTime24h(req.inDateTime || req.outingDate)
                              : formatOutpassTime24h(req.inTime) || '—'}
                          </td>
                          <td className="at-outpass-recent-reason" title={req.reason}>
                            {req.reason || '—'}
                          </td>
                          <td>
                            <span className={approvalPillClass(req.approvalStatus)}>
                              {req.approvalLabel}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="at-outpass-recent-cards">
                  {recentRequests.map((req) => (
                    <button
                      key={req.requestId}
                      type="button"
                      className="at-outpass-recent-card"
                      onClick={() => navigateSubView('details', req)}>
                      <div className="at-outpass-recent-card-top">
                        <strong>
                          {req.outingCategory === 'multiday' ? 'Home Outing' : 'Local Outing'} ·{' '}
                          {formatOutpassDateDisplay(req.outingDateIso || req.outingDate)}
                        </strong>
                        <span className={approvalPillClass(req.approvalStatus)}>
                          {req.approvalLabel}
                        </span>
                      </div>
                      <div className="at-outpass-recent-card-times">
                        {req.outingCategory === 'multiday'
                          ? `${formatOutpassDateTime24h(req.outDateTime || req.outingDate)} → ${formatOutpassDateTime24h(req.inDateTime || req.outingDate)}`
                          : `${formatOutpassTime24h(req.outTime) || '—'} → ${formatOutpassTime24h(req.inTime) || '—'}`}
                      </div>
                      <p>{req.reason || 'No reason specified'}</p>
                    </button>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* ==================== HOURLY FORM ==================== */}
      {subView === 'apply-hours' && !eligibilityResp?.ineligibleHostel && (
        <section className="at-panel at-outpass-form-panel">
          <div className="at-panel-head">
            <div>
              <h2>Local outing (hours)</h2>
              <p>Choose times in IST and select the meals you need.</p>
            </div>
          </div>

          {renderEligibilityBanner()}

          {submissionSuccess ? (
            <div className="at-outpass-review-box" role="status">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <CheckCircle2 size={20} />
                <h3 style={{ margin: 0 }}>Outpass request submitted successfully.</h3>
              </div>
              <p style={{ marginTop: 0 }}>Your request has been sent for warden approval.</p>
              <dl className="at-outpass-review-dl">
                {submissionSuccess.requestId && (
                  <div>
                    <dt>Request ID</dt>
                    <dd>{submissionSuccess.requestId}</dd>
                  </div>
                )}
                <div>
                  <dt>Applied Date</dt>
                  <dd>{formatOutpassDateDisplay(submissionSuccess.appliedDateIso)}</dd>
                </div>
                <div>
                  <dt>Out Time → In Time</dt>
                  <dd>
                    {formatOutpassTime24h(submissionSuccess.outTime)} →{' '}
                    {formatOutpassTime24h(submissionSuccess.inTime)}
                  </dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>
                    <span className={approvalPillClass(submissionSuccess.approvalStatus)}>
                      {submissionSuccess.approvalLabel}
                    </span>
                  </dd>
                </div>
              </dl>
              <div className="at-outpass-cta-row">
                <button
                  type="button"
                  className="at-btn at-btn-primary"
                  onClick={() => navigateSubView('history')}>
                  <History size={15} /> View Request
                </button>
                <button
                  type="button"
                  className="at-btn at-btn-ghost"
                  onClick={() => navigateSubView('dashboard')}>
                  Back to Overview
                </button>
              </div>
            </div>
          ) : reviewMode === 'hourly' ? (
            <div className="at-outpass-review-box">
              <h3>Review Hourly Outpass Request</h3>
              <dl className="at-outpass-review-dl">
                <div>
                  <dt>Applied Date</dt>
                  <dd>{formatOutpassDateDisplay(hourlyDraft.appliedDateIso)}</dd>
                </div>
                <div>
                  <dt>Out Time</dt>
                  <dd>{formatOutpassTime24h(hourlyDraft.outTime) || '—'}</dd>
                </div>
                <div>
                  <dt>In Time</dt>
                  <dd>{formatOutpassTime24h(hourlyDraft.inTime) || '—'}</dd>
                </div>
                <div>
                  <dt>Calculated Duration</dt>
                  <dd>{hourlyValidation.durationLabel || '—'}</dd>
                </div>
                <div>
                  <dt>Reason</dt>
                  <dd>{hourlyDraft.reason}</dd>
                </div>
                <div>
                  <dt>Meals Required</dt>
                  <dd>
                    {(['breakfast', 'lunch', 'snack', 'dinner'] as const)
                      .map((m) => `${m[0].toUpperCase()}${m.slice(1)}: ${hourlyDraft.meals[m] === 'required' ? 'Required' : 'Not Required'}`)
                      .join(' · ')}
                  </dd>
                </div>
              </dl>
              {reviewActions}
            </div>
          ) : (
            <div className="at-outpass-form-grid">
              <div className="at-outpass-field">
                <label htmlFor="outpass-hourly-date">Applied Date</label>
                <input
                  id="outpass-hourly-date"
                  type="date"
                  min={todayIso}
                  value={hourlyDraft.appliedDateIso}
                  onChange={(e) => {
                    const nextDate = e.target.value;
                    setHourlyDraft((prev) => ({
                      ...prev,
                      appliedDateIso: nextDate,
                      outTime: '',
                      inTime: '',
                    }));
                  }}
                />
                {showErrors && hourlyValidation.errors.appliedDateIso && (
                  <small className="at-outpass-err">{hourlyValidation.errors.appliedDateIso}</small>
                )}
              </div>

              <div className="at-outpass-field">
                <label htmlFor="outpass-hourly-out">Out Time (24h · 30-min IST slots)</label>
                <select
                  id="outpass-hourly-out"
                  value={hourlyDraft.outTime}
                  onChange={(e) => {
                    const nextOut = e.target.value;
                    setHourlyDraft((prev) => ({
                      ...prev,
                      outTime: nextOut,
                      inTime: '',
                    }));
                  }}>
                  <option value="">Select departure time</option>
                  {departureSlots.map((slot) => (
                    <option key={slot.value24} value={slot.value24}>
                      {slot.label}
                    </option>
                  ))}
                </select>
                {showErrors && hourlyValidation.errors.outTime && (
                  <small className="at-outpass-err">{hourlyValidation.errors.outTime}</small>
                )}
              </div>

              <div className="at-outpass-field">
                <label htmlFor="outpass-hourly-in">In Time (≥ 30 min after Out Time)</label>
                {(() => {
                  const noSameDayReturn = Boolean(hourlyDraft.outTime) && returnSlots.length === 0;
                  return (
                    <>
                      <select
                        id="outpass-hourly-in"
                        disabled={!hourlyDraft.outTime || noSameDayReturn}
                        value={hourlyDraft.inTime}
                        onChange={(e) =>
                          setHourlyDraft((prev) => ({
                            ...prev,
                            inTime: e.target.value,
                          }))
                        }>
                        <option value="">
                          {noSameDayReturn ? 'No valid same-day return time' : 'Select return time'}
                        </option>
                        {returnSlots.map((slot) => (
                          <option key={slot.value24} value={slot.value24}>
                            {slot.label}
                          </option>
                        ))}
                      </select>
                      {noSameDayReturn ? (
                        <small className="at-outpass-err">{NO_VALID_RETURN_TIME_MESSAGE}</small>
                      ) : (
                        showErrors &&
                        hourlyValidation.errors.inTime && (
                          <small className="at-outpass-err">{hourlyValidation.errors.inTime}</small>
                        )
                      )}
                    </>
                  );
                })()}
              </div>

              <div className="at-outpass-field at-outpass-field-full">
                <label htmlFor="outpass-hourly-reason">Reason</label>
                <textarea
                  id="outpass-hourly-reason"
                  rows={2}
                  maxLength={300}
                  placeholder="Specify outing purpose..."
                  value={hourlyDraft.reason}
                  onChange={(e) =>
                    setHourlyDraft((prev) => ({ ...prev, reason: e.target.value }))
                  }
                />
                <div className="at-outpass-field-meta">
                  <span>
                    Duration: <strong>{hourlyValidation.durationLabel || 'Select departure & return time'}</strong>
                  </span>
                  <span>{hourlyDraft.reason.trim().length}/300</span>
                </div>
                {showErrors && hourlyValidation.errors.reason && (
                  <small className="at-outpass-err">{hourlyValidation.errors.reason}</small>
                )}
              </div>

              <div className="at-outpass-field at-outpass-field-full">
                <span className="at-outpass-label-heading">
                  <Utensils size={14} /> Meal Preferences
                </span>
                <div className="at-outpass-meals-grid">
                  {(['breakfast', 'lunch', 'snack', 'dinner'] as const).map((meal) => {
                    const currentVal = hourlyDraft.meals[meal];
                    return (
                      <div key={meal} className="at-outpass-meal-card">
                        <span>{meal[0].toUpperCase() + meal.slice(1)}</span>
                        <div className="at-att-filter-pills">
                          {(
                            [
                              ['required', 'Required'],
                              ['not_required', 'Not Required'],
                            ] as Array<[MealPreferenceValue, string]>
                          ).map(([val, lbl]) => (
                            <button
                              key={val}
                              type="button"
                              className={currentVal === val ? 'active' : ''}
                              onClick={() =>
                                setHourlyDraft((prev) => ({
                                  ...prev,
                                  meals: { ...prev.meals, [meal]: val },
                                }))
                              }>
                              {lbl}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="at-outpass-field at-outpass-field-full">
                <div className="at-outpass-cta-row">
                  <button
                    type="button"
                    className="at-btn at-btn-primary"
                    disabled={!dailyEligibility.canApply}
                    onClick={() => {
                      setShowErrors(true);
                      if (hourlyValidation.valid && selectedSlotsValid && dailyEligibility.canApply) {
                        setSubmitError('');
                        setSubmitUncertain(false);
                        setConfirmSubmitOpen(false);
                        setReviewMode('hourly');
                      }
                    }}>
                    Review Request
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ==================== MULTI-DAY FORM ==================== */}
      {subView === 'apply-days' && !eligibilityResp?.ineligibleHostel && (
        <section className="at-panel at-outpass-form-panel">
          <div className="at-panel-head">
            <div>
              <h2>Home outing (days)</h2>
              <p>Choose your departure and return dates and times in IST.</p>
            </div>
          </div>


          {renderEligibilityBanner()}

          {submissionSuccess ? (
            <div className="at-outpass-review-box" role="status">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <CheckCircle2 size={20} />
                <h3 style={{ margin: 0 }}>Outpass request submitted successfully.</h3>
              </div>
              <p style={{ marginTop: 0 }}>Your request has been sent for warden approval.</p>
              <dl className="at-outpass-review-dl">
                {submissionSuccess.requestId && (
                  <div>
                    <dt>Request ID</dt>
                    <dd>{submissionSuccess.requestId}</dd>
                  </div>
                )}
                <div>
                  <dt>Applied Date</dt>
                  <dd>{formatOutpassDateDisplay(submissionSuccess.appliedDateIso)}</dd>
                </div>
                <div>
                  <dt>Out Time → In Time</dt>
                  <dd>
                    {formatOutpassTime24h(submissionSuccess.outTime)} →{' '}
                    {formatOutpassTime24h(submissionSuccess.inTime)}
                  </dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>
                    <span className={approvalPillClass(submissionSuccess.approvalStatus)}>
                      {submissionSuccess.approvalLabel}
                    </span>
                  </dd>
                </div>
              </dl>
              <div className="at-outpass-cta-row">
                <button
                  type="button"
                  className="at-btn at-btn-primary"
                  onClick={() => navigateSubView('history')}>
                  <History size={15} /> View Request
                </button>
                <button
                  type="button"
                  className="at-btn at-btn-ghost"
                  onClick={() => navigateSubView('dashboard')}>
                  Back to Overview
                </button>
              </div>
            </div>
          ) : reviewMode === 'multiday' ? (
            <div className="at-outpass-review-box">
              <h3>Review Multi-Day Outpass Draft</h3>
              <dl className="at-outpass-review-dl">
                <div>
                  <dt>Departure</dt>
                  <dd>
                    {formatOutpassDateDisplay(multiDraft.departureDateIso)},{' '}
                    {formatOutpassTime24h(multiDraft.departureTime)}
                  </dd>
                </div>
                <div>
                  <dt>Return</dt>
                  <dd>
                    {formatOutpassDateDisplay(multiDraft.returnDateIso)},{' '}
                    {formatOutpassTime24h(multiDraft.returnTime)}
                  </dd>
                </div>
                <div>
                  <dt>Duration</dt>
                  <dd>{multiValidation.durationLabel || '—'}</dd>
                </div>
                <div>
                  <dt>Reason</dt>
                  <dd>{multiDraft.reason}</dd>
                </div>
              </dl>
              {reviewActions}
            </div>
          ) : (
            <div className="at-outpass-form-grid">
              <div className="at-outpass-field">
                <label htmlFor="outpass-md-dep-date">Departure Date</label>
                <input
                  id="outpass-md-dep-date"
                  type="date"
                  min={todayIso}
                  value={multiDraft.departureDateIso}
                  onChange={(e) => {
                    const dep = e.target.value;
                    setMultiDraft((prev) => ({
                      ...prev,
                      departureDateIso: dep,
                      returnDateIso: prev.returnDateIso < dep ? dep : prev.returnDateIso,
                    }));
                  }}
                />
                {showErrors && multiValidation.errors.departureDateIso && (
                  <small className="at-outpass-err">{multiValidation.errors.departureDateIso}</small>
                )}
              </div>

              <div className="at-outpass-field">
                <label htmlFor="outpass-md-dep-time">Departure Time</label>
                <select
                  id="outpass-md-dep-time"
                  value={multiDraft.departureTime}
                  onChange={(e) =>
                    setMultiDraft((prev) => ({ ...prev, departureTime: e.target.value }))
                  }>
                  {getAvailableDepartureSlots(multiDraft.departureDateIso, Date.now()).map((slot) => (
                    <option key={slot.label} value={slot.label}>
                      {slot.label}
                    </option>
                  ))}
                </select>
                {showErrors && multiValidation.errors.departureTime && (
                  <small className="at-outpass-err">{multiValidation.errors.departureTime}</small>
                )}
              </div>

              <div className="at-outpass-field">
                <label htmlFor="outpass-md-ret-date">Return Date</label>
                <input
                  id="outpass-md-ret-date"
                  type="date"
                  min={multiDraft.departureDateIso || todayIso}
                  value={multiDraft.returnDateIso}
                  onChange={(e) =>
                    setMultiDraft((prev) => ({ ...prev, returnDateIso: e.target.value }))
                  }
                />
                {showErrors && multiValidation.errors.returnDateIso && (
                  <small className="at-outpass-err">{multiValidation.errors.returnDateIso}</small>
                )}
              </div>

              <div className="at-outpass-field">
                <label htmlFor="outpass-md-ret-time">Return Time</label>
                <select
                  id="outpass-md-ret-time"
                  value={multiDraft.returnTime}
                  onChange={(e) =>
                    setMultiDraft((prev) => ({ ...prev, returnTime: e.target.value }))
                  }>
                  {getAvailableDepartureSlots('2099-01-01', Date.now()).map((slot) => (
                    <option key={slot.label} value={slot.label}>
                      {slot.label}
                    </option>
                  ))}
                </select>
                {showErrors && multiValidation.errors.returnTime && (
                  <small className="at-outpass-err">{multiValidation.errors.returnTime}</small>
                )}
              </div>

              <div className="at-outpass-field at-outpass-field-full">
                <label htmlFor="outpass-md-reason">Reason</label>
                <textarea
                  id="outpass-md-reason"
                  rows={2}
                  maxLength={300}
                  placeholder="Specify multi-day outing reason..."
                  value={multiDraft.reason}
                  onChange={(e) =>
                    setMultiDraft((prev) => ({ ...prev, reason: e.target.value }))
                  }
                />
                <div className="at-outpass-field-meta">
                  <span>
                    Duration: <strong>{multiValidation.durationLabel || 'Check return date & time'}</strong>
                  </span>
                  <span>{multiDraft.reason.trim().length}/300</span>
                </div>
                {showErrors && multiValidation.errors.reason && (
                  <small className="at-outpass-err">{multiValidation.errors.reason}</small>
                )}
              </div>

              <div className="at-outpass-field at-outpass-field-full">
                <div className="at-outpass-cta-row">
                  <button
                    type="button"
                    className="at-btn at-btn-primary"
                    disabled={!dailyEligibility.canApply}
                    onClick={() => {
                      setShowErrors(true);
                      if (multiValidation.valid && dailyEligibility.canApply) {
                        setReviewMode('multiday');
                      }
                    }}>
                    Review Request
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ==================== HISTORY ==================== */}
      {subView === 'history' && (
        <section className="at-panel">
          <div className="at-panel-head">
            <div>
              <h2>Outpass Request History</h2>
              <p>
                {totalItems > 0
                  ? `Loaded ${records.length} of ${totalItems} requests (Page ${currentPage} of ${Math.max(1, totalPages)})`
                  : 'Paginated outpass requests synced directly from KL ERP'}
              </p>
            </div>
            <button
              type="button"
              className="at-btn at-btn-ghost"
              onClick={() => setSortBy((s) => (s === 'newest' ? 'oldest' : 'newest'))}>
              <ArrowUpDown size={14} /> {sortBy === 'newest' ? 'Newest First' : 'Oldest First'}
            </button>
          </div>

          <div className="at-outpass-toolbar">
            <div className="at-search-box" style={{ flex: 1, minWidth: 220 }}>
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                placeholder="Search by reason, warden or reference..."
                aria-label="Search outpass requests"
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="at-att-filter-pills" role="group" aria-label="Approval status filter">
              {(
                [
                  ['all', 'All'],
                  ['pending', 'Pending'],
                  ['approved', 'Approved'],
                  ['rejected', 'Rejected'],
                  ['cancelled', 'Cancelled'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={statusFilter === key ? 'active' : ''}
                  onClick={() => setStatusFilter(key)}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="at-outpass-subfilters">
            <div className="at-att-filter-pills" role="group" aria-label="Outing category">
              {(
                [
                  ['all', 'All Types'],
                  ['hourly', 'Hourly'],
                  ['multiday', 'Multi-day'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={categoryFilter === key ? 'active' : ''}
                  onClick={() => setCategoryFilter(key)}>
                  <Filter size={12} /> {label}
                </button>
              ))}
            </div>
            <div className="at-outpass-daterange">
              <label>
                From <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
              </label>
              <label>
                To <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
              </label>
            </div>
          </div>

          {exceededMaxPages && (
            <div className="at-cache-notice">
              <Info size={16} /> History exceeds the configured maximum page limit. Filter below to narrow loaded records.
            </div>
          )}

          {partialPageError && (
            <div className="at-message at-message-error" role="alert">
              <AlertTriangle size={16} />
              <span style={{ flex: 1 }}>{partialPageError}</span>
              <button
                type="button"
                className="at-btn at-btn-ghost"
                onClick={() => void loadNextHistoryPage()}>
                Retry Next Page
              </button>
            </div>
          )}

          {loadingInitial && !records.length ? (
            <LoadingSkeleton rows={4} label="Loading outpass history" />
          ) : filteredHistory.length === 0 ? (
            <EmptyState
              icon={<DoorOpen size={26} />}
              tag="OUTPASS HISTORY"
              title="No matching outpass requests"
              description="Try adjusting your filters or refresh from ERP to check for recent requests."
            />
          ) : (
            <>
              <div className="at-table-wrap at-outpass-desktop-table">
                <table className="at-table">
                  <thead>
                    <tr>
                      <th>Outing Date</th>
                      <th>Schedule</th>
                      <th>Out / In</th>
                      <th>Duration</th>
                      <th>Reason</th>
                      <th>Warden</th>
                      <th>Approval Status</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHistory.map((req) => {
                      const sched = scheduleBadgeLabel(req, Date.now());
                      return (
                        <tr key={req.requestId}>
                          <td>
                            <strong>{req.outingDate}</strong>
                            <div className="at-outpass-muted">
                              {req.outingCategory === 'multiday' ? 'Multi-day' : 'Hourly'}
                            </div>
                          </td>
                          <td>
                            <span className={schedulePillClass(sched.status)}>{sched.label}</span>
                          </td>
                          <td>
                            <div>{formatOutpassTime24h(req.outTime) || '—'}</div>
                            <div className="at-outpass-muted">{formatOutpassTime24h(req.inTime) || '—'}</div>
                          </td>
                          <td>{req.durationLabel || '—'}</td>
                          <td className="at-outpass-reason-cell">{req.reason}</td>
                          <td>{req.wardenName || 'Assigned Warden'}</td>
                          <td>
                            <span className={approvalPillClass(req.approvalStatus)}>
                              {req.approvalLabel}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="at-btn at-btn-ghost"
                              onClick={() => navigateSubView('details', req)}>
                              <Eye size={14} /> View
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="at-outpass-mobile-cards">
                {filteredHistory.map((req) => {
                  const sched = scheduleBadgeLabel(req, Date.now());
                  return (
                    <article key={req.requestId} className="at-outpass-mcard">
                      <div className="at-outpass-mcard-head">
                        <strong>
                          {req.outingCategory === 'multiday' ? 'Multi-Day Outing' : 'Local Outing'}
                        </strong>
                        <span className={approvalPillClass(req.approvalStatus)}>{req.approvalLabel}</span>
                      </div>
                      <div className="at-outpass-mcard-date">
                        <span>{req.outingDate}</span>
                        <span className={schedulePillClass(sched.status)}>{sched.label}</span>
                      </div>
                      <div className="at-outpass-mcard-times">
                        <span>Out: {formatOutpassTime24h(req.outTime) || '—'}</span>
                        <span>In: {formatOutpassTime24h(req.inTime) || '—'}</span>
                        {req.durationLabel && <span>Duration: {req.durationLabel}</span>}
                      </div>
                      <p className="at-outpass-mcard-reason">{req.reason}</p>
                      <div className="at-outpass-mcard-foot">
                        <span>Warden: {req.wardenName || 'Assigned Warden'}</span>
                        <button
                          type="button"
                          className="at-btn at-btn-outline"
                          onClick={() => navigateSubView('details', req)}>
                          View Details
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>

              {hasNextPage && (
                <div className="at-outpass-loadmore">
                  <button
                    type="button"
                    className="at-btn at-btn-outline"
                    disabled={loadingMore}
                    onClick={() => void loadNextHistoryPage()}>
                    {loadingMore
                      ? 'Loading next page…'
                      : `Load More Requests (${Math.max(0, totalItems - records.length)} remaining)`}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* ==================== DETAILS ==================== */}
      {subView === 'details' && (
        <section className="at-panel">
          {!selectedRequest ? (
            <EmptyState
              icon={<DoorOpen size={26} />}
              tag="OUTPASS DETAILS"
              title="No request selected"
              description="Select any request from Request History to inspect its verified details."
            />
          ) : (
            <div className="at-outpass-details-wrap">
              <div className="at-panel-head">
                <div>
                  <h2>Outpass Request Details</h2>
                  <p>Verified fields synced from KL ERP history record.</p>
                </div>
                <button
                  type="button"
                  className="at-btn at-btn-ghost"
                  onClick={() => navigateSubView('history')}>
                  <ArrowLeft size={14} /> Back to History
                </button>
              </div>

              <div className="at-outpass-badges-row">
                <span className={approvalPillClass(selectedRequest.approvalStatus)}>
                  Approval: {selectedRequest.approvalLabel}
                </span>
                {(() => {
                  const sched = scheduleBadgeLabel(selectedRequest, Date.now());
                  return <span className={schedulePillClass(sched.status)}>Schedule: {sched.label}</span>;
                })()}
              </div>

              <dl className="at-outpass-review-dl">
                <div>
                  <dt>Request Reference</dt>
                  <dd>{selectedRequest.requestId}</dd>
                </div>
                <div>
                  <dt>Outing Date</dt>
                  <dd>{selectedRequest.outingDate}</dd>
                </div>
                <div>
                  <dt>Departure Date &amp; Time</dt>
                  <dd>
                    {formatOutpassDateTime24h(selectedRequest.outDateTime || selectedRequest.outTime) ||
                      'Not provided'}
                  </dd>
                </div>
                <div>
                  <dt>Return Date &amp; Time</dt>
                  <dd>
                    {formatOutpassDateTime24h(selectedRequest.inDateTime || selectedRequest.inTime) ||
                      'Not provided'}
                  </dd>
                </div>
                <div>
                  <dt>Duration</dt>
                  <dd>{selectedRequest.durationLabel || 'Not available'}</dd>
                </div>
                <div>
                  <dt>Reason</dt>
                  <dd>{selectedRequest.reason}</dd>
                </div>
                <div>
                  <dt>Warden Name</dt>
                  <dd>{selectedRequest.wardenName || 'Not assigned'}</dd>
                </div>
                {selectedRequest.approvedBy && (
                  <div>
                    <dt>Approved By</dt>
                    <dd>{selectedRequest.approvedBy}</dd>
                  </div>
                )}
                {selectedRequest.cancellationStatus && (
                  <div>
                    <dt>Cancellation Status</dt>
                    <dd>{selectedRequest.cancellationStatus}</dd>
                  </div>
                )}
                {selectedRequest.cancelledAt && (
                  <div>
                    <dt>Cancellation Date</dt>
                    <dd>{selectedRequest.cancelledAt}</dd>
                  </div>
                )}
              </dl>

              <div className="at-cache-notice">
                <Info size={16} /> Check KL ERP for the latest gate pass and cancellation options.
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
