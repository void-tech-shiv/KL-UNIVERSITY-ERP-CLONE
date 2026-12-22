'use client';

import dynamic from 'next/dynamic';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight, BookOpen, CalendarDays, Check, Clock3, Download, Eye, EyeOff,
  GraduationCap, KeyRound, LockKeyhole, Moon, RefreshCw, ShieldCheck, Sun, X,
} from 'lucide-react';
import { useTheme } from '../components/ThemeProvider';
import { onSessionExpiry } from '../lib/client/sessionExpiry';
import { clearProfileSessionMemory } from '../lib/client/profile_api';
import { clearErpMemoryCache, setErpMemoryCacheOwner } from '../lib/client/erp_memory_cache';
import {
  clearEncryptedAccountData,
  countEncryptedModules,
  readLastOfflineStudentId,
} from '../lib/client/offline_vault';
import {
  clearPersistentCredentials,
  clearSavedCredentials,
  loadPersistentCredentials,
  readRememberDevicePreference,
  readRememberedStudentId,
  readSavedCredentials,
  savePersistentCredentials,
  saveRememberedStudentId,
  writeSavedCredentials,
  type SavedCredentials,
} from '../lib/client/saved_credentials';

const AttendanceWorkspace = dynamic(() => import('../screens/AttendanceWorkspace'), {
  loading: () => (
    <div className="at-checking" role="status" aria-live="polite">
      <div className="at-checking-card">
        <span className="at-spinner" />
        <p>Opening workspace…</p>
      </div>
    </div>
  ),
});

type Stage =
  | 'checking'
  | 'unavailable'
  | 'initial'
  | 'challenge'
  | 'authenticated'
  | 'cached_offline'
  | 'cached_reauth';

type ApiErrorDetails = {
  code?: string;
  diagnostic?: Record<string, unknown>;
};
class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...options,
    });
  } catch (err) {
    if (err instanceof Error && /failed to fetch|load failed|networkerror|network request failed/i.test(err.message)) {
      throw new ApiError(
        'Could not reach the KLAttendly server. Check your internet connection and try again.',
        0,
        'NETWORK_ERROR',
      );
    }
    throw new ApiError(
      'Unable to connect right now. Please try again.',
      0,
      'NETWORK_ERROR',
    );
  }
  const body: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = body as ApiErrorDetails & { error?: string };
    const message =
      typeof error?.error === 'string' ? error.error : 'Something went wrong. Please try again.';
    const code =
      typeof error?.code === 'string' && /^[A-Z_]{3,60}$/.test(error.code)
        ? error.code
        : undefined;
    throw new ApiError(message, response.status, code);
  }
  return body as T;
}

type SessionResult = { active: boolean; studentId?: string; csrfToken?: string };
type Challenge = { image: string; csrfToken: string };
type LoginResult = {
  ok: boolean;
  verified: boolean;
  stage: string;
  studentId: string;
  csrfToken: string;
};

function Logo() {
  return (
    <span className="at-logo">
      <span className="at-logo-mark">
        <GraduationCap size={20} strokeWidth={2.2} />
      </span>
      <span className="at-logo-word">
        KLAttendly<span>.</span>
      </span>
    </span>
  );
}

const weights = [
  { part: 'L', label: 'Lecture', weight: '100%' },
  { part: 'T', label: 'Tutorial', weight: '50%' },
  { part: 'P', label: 'Practical', weight: '50%' },
  { part: 'S', label: 'Skill', weight: '25%' },
];

export default function Home() {
  const { resolved, toggle } = useTheme();
  const [stage, setStage] = useState<Stage>('checking');
  const [showAppDownload, setShowAppDownload] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [savedCreds, setSavedCreds] = useState<SavedCredentials | null>(null);
  const [forceCredentialForm, setForceCredentialForm] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [captcha, setCaptcha] = useState('');
  const [captchaImage, setCaptchaImage] = useState('');
  const [csrf, setCsrf] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const popupCaptchaRef = useRef<HTMLInputElement | null>(null);

  const showCaptchaPopup = stage === 'challenge' && savedCreds !== null && !forceCredentialForm;

  useEffect(() => {
    let active = true;
    const ua = navigator.userAgent;
    setShowAppDownload(
      !/AttendlyAndroid|;\s*wv\)|\bwv\b/i.test(ua) && !('__attendlyMobileDrawer' in window),
    );
    const creds = readSavedCredentials();
    const savedId = creds?.studentId || readRememberedStudentId();
    const rememberPref = readRememberDevicePreference();
    if (creds) {
      setSavedCreds(creds);
      setStudentId(creds.studentId);
      setRememberDevice(true);
    } else if (savedId) {
      setStudentId(savedId);
      setRememberDevice(rememberPref);
    }

    async function bootstrapSession() {
      const vaultCreds = await loadPersistentCredentials().catch(() => null);
      if (!active) return;
      const effectiveCreds = vaultCreds || creds;
      if (effectiveCreds) {
        setSavedCreds(effectiveCreds);
        setStudentId(effectiveCreds.studentId);
        setRememberDevice(true);
      }

      const lastVaultId = await readLastOfflineStudentId().catch(() => '');
      const candidateId = effectiveCreds?.studentId || lastVaultId || savedId;
      const cachedModuleCount = candidateId
        ? await countEncryptedModules(candidateId).catch(() => 0)
        : 0;
      const { readERP } = await import('../lib/client/erp_cache');
      const legacyAttendance = candidateId ? await readERP(candidateId).catch(() => null) : null;
      const hasOfflineData = cachedModuleCount > 0 || legacyAttendance !== null;
      const isBrowserOffline =
        typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' && !navigator.onLine;

      try {
        const session = await api<SessionResult>('/api/erp/session');
        if (!active) return;
        if (session.active && session.studentId && session.csrfToken) {
          setErpMemoryCacheOwner(session.studentId);
          setStudentId(session.studentId);
          setCsrf(session.csrfToken);
          setStage('authenticated');
        } else if (candidateId && hasOfflineData) {
          setErpMemoryCacheOwner(candidateId);
          setStudentId(candidateId);
          setStage(isBrowserOffline ? 'cached_offline' : 'cached_reauth');
        } else if (effectiveCreds || savedId) {
          void import('../screens/AttendanceWorkspace');
          void startChallenge();
        } else {
          setStage('initial');
        }
      } catch (err) {
        if (!active) return;
        const isPrivatePreviewGate =
          err instanceof ApiError &&
          err.status === 503 &&
          err.message === 'Private ERP testing is unavailable';
        if (!isPrivatePreviewGate && candidateId && hasOfflineData) {
          setErpMemoryCacheOwner(candidateId);
          setStudentId(candidateId);
          setStage('cached_offline');
          return;
        }
        setStage(isPrivatePreviewGate ? 'unavailable' : 'initial');
        setError(err instanceof Error ? err.message : 'Could not check your session.');
      }
    }

    void bootstrapSession();
    return () => {
      active = false;
    };
  }, []);

  useLayoutEffect(() => {
    if (stage !== 'authenticated' || busy) return;
    return onSessionExpiry(() => {
      const creds = readSavedCredentials();
      const savedId = creds?.studentId || readRememberedStudentId();
      setSavedCreds(creds);
      setStudentId(creds ? creds.studentId : savedId);
      setRememberDevice(Boolean(creds || savedId));
      setForceCredentialForm(false);
      setConsent(false);
      setShowPassword(false);
      setCsrf('');
      clearProfileSessionMemory();
      (window as unknown as { __attendlyNativeHost?: { onSessionCleared?: () => void } })
        .__attendlyNativeHost?.onSessionCleared?.();
      setStage('initial');
      if (creds) {
        void startChallenge('Your ERP session expired. Enter the verification code to continue.');
      } else if (savedId && savedId === studentId) {
        void startChallenge('Your ERP session expired. Enter your password and verification code.');
      } else {
        setError('Session expired. Please sign in again.');
      }
    });
  }, [stage, busy, studentId]);

  useEffect(() => {
    if (!showCaptchaPopup || !captchaImage) return;
    popupCaptchaRef.current?.focus();
  }, [showCaptchaPopup, captchaImage]);

  useEffect(() => {
    if (stage === 'authenticated') return;
    const w = window as unknown as { __attendlyHandleBack?: () => 'HANDLED' | 'ROOT_EXIT' };
    const handler = (): 'HANDLED' | 'ROOT_EXIT' => {
      const closeModalBtn = document.querySelector<HTMLButtonElement>('.at-captcha-modal-close');
      if (closeModalBtn && !closeModalBtn.disabled) {
        closeModalBtn.click();
        return 'HANDLED';
      }
      if (showCaptchaPopup && !busy) {
        setStage('initial');
        setError('');
        setCaptcha('');
        return 'HANDLED';
      }
      return 'ROOT_EXIT';
    };
    w.__attendlyHandleBack = handler;
    return () => {
      if (w.__attendlyHandleBack === handler) delete w.__attendlyHandleBack;
    };
  }, [stage, showCaptchaPopup, busy]);

  useEffect(() => {
    if (!showCaptchaPopup) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        setStage('initial');
        setError('');
        setCaptcha('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCaptchaPopup, busy]);

  async function startChallenge(retryMessage = '') {
    setBusy(true);
    setError('');
    setErrorCode('');
    setCaptcha('');
    setCaptchaImage('');
    try {
      const result = await api<Challenge>('/api/erp/challenge', { method: 'POST' });
      if (!result.csrfToken || !result.image.startsWith('data:image/')) {
        throw new Error('The verification image was unavailable.');
      }
      setCsrf(result.csrfToken);
      setCaptchaImage(result.image);
      setError(retryMessage);
      setStage('challenge');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the verification image.');
      const isPrivatePreviewGate =
        err instanceof ApiError &&
        err.status === 503 &&
        err.message === 'Private ERP testing is unavailable';
      setStage(isPrivatePreviewGate ? 'unavailable' : 'initial');
    } finally {
      setBusy(false);
    }
  }

  async function login(event: FormEvent<HTMLFormElement>, useSaved = false) {
    event.preventDefault();
    let submittedId = '';
    let password = '';
    let submittedConsent = false;

    if (useSaved && savedCreds) {
      submittedId = savedCreds.studentId;
      password = savedCreds.password;
      submittedConsent = true;
    } else {
      // Read actual form values: browser password managers may autofill without a React change event.
      const data = new FormData(event.currentTarget);
      submittedId = String(data.get('username') || '').trim();
      password = String(data.get('password') || '');
      submittedConsent = consent;
    }

    if (!submittedId || !password) {
      setError('Enter or autofill your ERP credentials.');
      return;
    }
    setBusy(true);
    setError('');
    setErrorCode('');
    try {
      const result = await api<LoginResult>('/api/erp/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Attendly-CSRF': csrf },
        body: JSON.stringify({
          studentId: submittedId,
          password,
          captcha,
          consent: submittedConsent,
        }),
      });
      if (
        result.ok !== true ||
        result.verified !== true ||
        result.stage !== 'login-only' ||
        !result.studentId ||
        !result.csrfToken
      ) {
        throw new Error('Your ERP session could not be verified.');
      }
      if (useSaved && savedCreds) {
        setSavedCreds(savedCreds);
      } else if (rememberDevice) {
        const stored = writeSavedCredentials(result.studentId, password);
        await savePersistentCredentials(result.studentId, password, true);
        setSavedCreds(stored);
      } else {
        await clearPersistentCredentials({ keepStudentId: true, studentId: result.studentId });
        setSavedCreds(null);
      }
      setForceCredentialForm(false);
      setCaptcha('');
      setCaptchaImage('');
      setErpMemoryCacheOwner(result.studentId);
      setCsrf(result.csrfToken);
      setStudentId(result.studentId);
      setShowPassword(false);
      setStage('authenticated');
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.code === 'CAPTCHA_REJECTED' ||
          (err.status === 401 && /captcha session expired/i.test(err.message)))
      ) {
        setShowPassword(false);
        await startChallenge(
          'Enter the new code below. The previous code was rejected or expired.',
        );
        return;
      }
      if (err instanceof ApiError && err.code === 'CREDENTIALS_REJECTED') {
        clearSavedCredentials({ keepStudentId: Boolean(submittedId) });
        await clearPersistentCredentials({ keepStudentId: Boolean(submittedId), studentId: submittedId });
        setSavedCreds(null);
        setStudentId(submittedId);
        setRememberDevice(true);
        setConsent(true);
        setForceCredentialForm(true);
        setShowPassword(false);
        await startChallenge(
          'Your saved credentials were rejected or changed. Re-enter your ERP password and the new code.',
        );
        return;
      }
      setCaptcha('');
      setCaptchaImage('');
      setStage('initial');
      setError(err instanceof Error ? err.message : 'Could not verify your ERP login.');
      if (err instanceof ApiError && err.code) setErrorCode(err.code);
    } finally {
      setBusy(false);
    }
  }

  function forgetSavedCredentials(clearStudentId = true) {
    clearSavedCredentials({ keepStudentId: !clearStudentId });
    setSavedCreds(null);
    setForceCredentialForm(false);
    setShowPassword(false);
    setCaptcha('');
    if (clearStudentId) {
      setStudentId('');
      setRememberDevice(true);
    }
    setError('');
    setErrorCode('');
  }

  async function logout(isSwitchAccount = false) {
    setBusy(true);
    setError('');
    const currentId = studentId;
    try {
      if (csrf) {
        await api('/api/erp/logout', {
          method: 'POST',
          headers: { 'X-Attendly-CSRF': csrf },
        }).catch(() => {});
      }
      const { clearERP } = await import('../lib/client/erp_cache');
      await clearERP().catch(() => {});
      await clearEncryptedAccountData(currentId, { rotateDeviceKey: true }).catch(() => {});
      await clearPersistentCredentials({
        keepStudentId: false,
        clearOfflineData: true,
        studentId: currentId,
      }).catch(() => {});
      clearErpMemoryCache();
      const { clearAccountNotificationState } = await import('../lib/client/use_notifications');
      clearAccountNotificationState(currentId);
      clearProfileSessionMemory();
      (window as unknown as { __attendlyNativeHost?: { onSessionCleared?: () => void } })
        .__attendlyNativeHost?.onSessionCleared?.();
      setSavedCreds(null);
      setStudentId('');
      setRememberDevice(false);
      setForceCredentialForm(false);
      setCaptcha('');
      setCaptchaImage('');
      setCsrf('');
      setStage('initial');
      setConsent(false);
      if (isSwitchAccount) {
        setError('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign out. Please retry.');
    } finally {
      setBusy(false);
    }
  }

  if (
    (stage === 'authenticated' && csrf && studentId) ||
    ((stage === 'cached_offline' || stage === 'cached_reauth') && studentId)
  ) {
    const initialConnectivity =
      stage === 'cached_offline'
        ? 'offline'
        : stage === 'cached_reauth'
          ? 'reauth'
          : 'online';
    return (
      <AttendanceWorkspace
        studentId={studentId}
        csrfToken={csrf}
        initialConnectivity={initialConnectivity}
        hasSavedPassword={Boolean(savedCreds && savedCreds.studentId === studentId)}
        onSessionRecovered={({ studentId: nextId, csrfToken: nextCsrf }) => {
          setStudentId(nextId);
          setCsrf(nextCsrf);
          setStage('authenticated');
          void loadPersistentCredentials().then((creds) => {
            if (creds) setSavedCreds(creds);
          });
        }}
        onLogout={() => void logout(false)}
        onSwitchAccount={() => void logout(true)}
        loggingOut={busy}
        logoutError={error}
      />
    );
  }

  return (
    <div className="at-auth-page">
      <header className="at-auth-header">
        <Logo />
        <div className="at-auth-header-actions">
          <span className="at-header-label">
            <span className="at-header-label-dot" /> KL University Student Workspace
          </span>
          <button
            type="button"
            className={'at-theme-switch ' + (resolved === 'dark' ? 'is-dark' : '')}
            role="switch"
            aria-checked={resolved === 'dark'}
            aria-label={resolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={toggle}>
            <span className="at-theme-switch-track">
              <Sun size={12} aria-hidden="true" />
              <Moon size={12} aria-hidden="true" />
            </span>
            <span className="at-theme-switch-thumb" aria-hidden="true">
              {resolved === 'dark' ? <Moon size={12} /> : <Sun size={12} />}
            </span>
          </button>
        </div>
      </header>

      <main className="at-auth-main">
        <div className="at-auth-grid">
          <aside className="at-auth-illustration" aria-label="Academic dashboard preview">
            <div className="at-auth-illus-head">
              <span>ACADEMIC ERP COMPANION</span>
              <GraduationCap size={20} />
            </div>

            <div className="at-auth-illus-copy">
              <h1>Your classes, grades and exams in one clean workspace.</h1>
              <p>
                Connect your KL NewERP account with manual verification to track weighted LTPS
                attendance, semester CGPA, exam seating and weekly schedules.
              </p>
            </div>

            <div className="at-auth-preview-grid">
              <div className="at-auth-preview-card">
                <div className="at-auth-preview-icon at-auth-preview-icon--mint">
                  <BookOpen size={16} />
                </div>
                <div>
                  <strong>LTPS Attendance</strong>
                  <small>Weighted subject progress</small>
                </div>
              </div>
              <div className="at-auth-preview-card">
                <div className="at-auth-preview-icon at-auth-preview-icon--lavender">
                  <GraduationCap size={16} />
                </div>
                <div>
                  <strong>Semester CGPA</strong>
                  <small>Privacy-masked results</small>
                </div>
              </div>
              <div className="at-auth-preview-card">
                <div className="at-auth-preview-icon at-auth-preview-icon--sky">
                  <Clock3 size={16} />
                </div>
                <div>
                  <strong>Class Timetable</strong>
                  <small>Live daily schedule</small>
                </div>
              </div>
              <div className="at-auth-preview-card">
                <div className="at-auth-preview-icon at-auth-preview-icon--peach">
                  <CalendarDays size={16} />
                </div>
                <div>
                  <strong>Exam Seating</strong>
                  <small>Room &amp; slot lookup</small>
                </div>
              </div>
            </div>

            <div className="at-auth-weights">
              {weights.map((item) => (
                <div key={item.part}>
                  <strong>{item.weight}</strong>
                  <span>
                    {item.part} · {item.label}
                  </span>
                </div>
              ))}
            </div>
          </aside>

          <section className="at-auth-card-col">
            <div className="at-auth-mobile-hero">
              <Logo />
              <h1>Welcome to KLAttendly</h1>
              <p>Sign in with your KL University ERP account.</p>
            </div>

            <div className="at-login-card">
              <div className="at-login-heading">
                <div className="at-login-icon">
                  <LockKeyhole size={19} />
                </div>
                <div>
                  <h2>
                    {stage === 'challenge' && !showCaptchaPopup
                      ? studentId
                        ? 'Verify your ERP sign-in'
                        : 'Sign in to KL ERP'
                      : 'Student Sign In'}
                  </h2>
                  <p>
                    {stage === 'challenge' && !showCaptchaPopup
                      ? 'Complete the verification code below.'
                      : 'Connect securely to your ERP session.'}
                  </p>
                </div>
              </div>

              {error && !showCaptchaPopup && (
                <div className="at-message at-message-error" role="alert">
                  <span>{error}</span>
                  {errorCode && <small>Reference: {errorCode}</small>}
                </div>
              )}

              {stage === 'checking' && (
                <div className="at-connection-wait" role="status">
                  <span className="at-spinner" /> Checking your secure session…
                </div>
              )}

              {stage === 'unavailable' && (
                <div className="at-connection-wait">
                  <ShieldCheck size={19} />
                  <div>
                    <strong>ERP connection unavailable</strong>
                    <p>We couldn’t connect to the ERP service. Please try again in a moment.</p>
                    <button type="button" className="at-text-button" disabled={busy}
                      onClick={() => void startChallenge()}>
                      <RefreshCw size={14} /> {busy ? 'Connecting…' : 'Retry connection'}
                    </button>
                  </div>
                </div>
              )}

              {(stage === 'initial' || showCaptchaPopup) && (
                <>
                  {savedCreds ? (
                    <div className="at-login-points">
                      <div>
                        <span>
                          <KeyRound size={14} />
                        </span>{' '}
                        Saved login for student ••••{savedCreds.studentId.slice(-4)}
                      </div>
                      <div className="at-saved-actions">
                        <button
                          type="button"
                          className="at-text-button"
                          disabled={busy}
                          onClick={() => {
                            setStudentId(savedCreds.studentId);
                            setRememberDevice(true);
                            setConsent(true);
                            setForceCredentialForm(true);
                            void startChallenge();
                          }}>
                          Edit credentials
                        </button>
                        <button
                          type="button"
                          className="at-text-button"
                          disabled={busy}
                          onClick={() => forgetSavedCredentials(true)}>
                          Forget saved login
                        </button>
                      </div>
                    </div>
                  ) : rememberDevice && studentId ? (
                    <div className="at-login-points">
                      <div>Remembered student ID: {studentId}</div>
                      <button
                        type="button"
                        className="at-text-button"
                        disabled={busy}
                        onClick={() => {
                          saveRememberedStudentId('');
                          setStudentId('');
                          setRememberDevice(false);
                        }}>
                        Forget this device
                      </button>
                    </div>
                  ) : null}

                  <div className="at-login-points">
                    <div>
                      <span>
                        <Check size={14} />
                      </span>{' '}
                      Live weighted LTPS attendance
                    </div>
                    <div>
                      <span>
                        <Check size={14} />
                      </span>{' '}
                      Timetable, CGPA &amp; exam room lookup
                    </div>
                    <div>
                      <span>
                        <Check size={14} />
                      </span>{' '}
                      Goal &amp; recovery planner
                    </div>
                  </div>
                  <button
                    className="at-btn at-btn-primary at-btn-wide"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setForceCredentialForm(false);
                      void startChallenge();
                    }}>
                    {busy ? (
                      <>
                        <span className="at-spinner at-spinner-white" /> Connecting…
                      </>
                    ) : savedCreds ? (
                      <>
                        Continue with CAPTCHA <ArrowRight size={17} />
                      </>
                    ) : (
                      <>
                        Connect to KL ERP <ArrowRight size={17} />
                      </>
                    )}
                  </button>
                </>
              )}

              {stage === 'challenge' && !showCaptchaPopup && (
                <form
                  key={studentId + ':' + (forceCredentialForm ? 'edit' : 'std')}
                  className="at-login-form"
                  autoComplete="on"
                  onSubmit={(e) => void login(e, false)}>
                  <label htmlFor="at-student-id">Student ID</label>
                  <input
                    id="at-student-id"
                    name="username"
                    inputMode="numeric"
                    autoComplete="username"
                    placeholder="Enter your ERP student ID"
                    required
                    defaultValue={studentId}
                    disabled={busy}
                  />

                  <label htmlFor="at-password">ERP password</label>
                  <div className="at-input-wrap">
                    <input
                      id="at-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Enter or autofill your ERP password"
                      autoComplete="current-password"
                      autoCapitalize="none"
                      spellCheck={false}
                      required
                      disabled={busy}
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword(!showPassword)}
                      disabled={busy}>
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>

                  <div className="at-captcha-row">
                    <label htmlFor="at-captcha">Security verification</label>
                    <button
                      type="button"
                      className="at-text-button"
                      disabled={busy}
                      onClick={() => void startChallenge()}>
                      <RefreshCw size={14} /> New code
                    </button>
                  </div>
                  <div className="at-captcha-image">
                    {captchaImage ? (
                      <img src={captchaImage} alt="Official KL ERP verification image" />
                    ) : (
                      <span role="status">Loading a new code…</span>
                    )}
                  </div>
                  <input
                    id="at-captcha"
                    autoCapitalize="none"
                    spellCheck={false}
                    enterKeyHint="go"
                    placeholder="Type the code shown above"
                    autoComplete="off"
                    value={captcha}
                    onChange={(e) => setCaptcha(e.target.value)}
                    disabled={busy}
                    required
                  />

                  <label className="at-consent">
                    <input
                      type="checkbox"
                      checked={rememberDevice}
                      disabled={busy}
                      onChange={(e) => {
                        setRememberDevice(e.target.checked);
                        if (!e.target.checked) {
                          clearSavedCredentials({ keepStudentId: true });
                          setSavedCreds(null);
                        }
                      }}
                    />
                    <span>
                      Remember this device (store credentials encrypted in this browser for
                      CAPTCHA-only renewal).
                    </span>
                  </label>
                  <label className="at-consent">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(e) => setConsent(e.target.checked)}
                    />
                    <span>I&apos;m signing in to my own authorized ERP account.</span>
                  </label>

                  <button
                    className="at-btn at-btn-primary at-btn-wide"
                    type="submit"
                    disabled={busy || !captchaImage || !consent || !captcha.trim()}>
                    {busy ? (
                      <>
                        <span className="at-spinner at-spinner-white" /> Verifying…
                      </>
                    ) : (
                      <>
                        Sign in securely <ArrowRight size={17} />
                      </>
                    )}
                  </button>
                  <button
                    className="at-login-back"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setStage('initial');
                      setForceCredentialForm(false);
                      setError('');
                      setCaptcha('');
                    }}>
                    Back to start
                  </button>
                </form>
              )}

              {showAppDownload && (
                <div className="at-apk-download-group">
                  <a
                    href="/downloads/beta/KLAttendly-beta.apk"
                    download="KLAttendly-beta.apk"
                    className="at-apk-download-btn at-apk-download-btn-beta">
                    <Download size={16} aria-hidden="true" />
                    <span>Download Latest Beta</span>
                    <span className="at-beta-badge">v1.1.0</span>
                  </a>
                </div>
              )}

              <div className="at-login-security">
                <ShieldCheck size={16} />
                <span>
                  When opted in, credentials stay encrypted locally via Web Crypto and clear on
                  logout or rejection.
                </span>
              </div>
            </div>
          </section>
        </div>
      </main>

      {showCaptchaPopup && savedCreds && (
        <div
          className="at-captcha-modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget && !busy) {
              setStage('initial');
              setError('');
              setCaptcha('');
            }
          }}>
          <div
            className="at-captcha-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="at-captcha-modal-title">
            <div className="at-captcha-modal-head">
              <div className="at-login-heading">
                <div className="at-login-icon">
                  <ShieldCheck size={19} />
                </div>
                <div>
                  <h2 id="at-captcha-modal-title">Enter verification code</h2>
                  <p>
                    Saved account ••••{savedCreds.studentId.slice(-4)} · Personal authorized session
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="at-icon-button at-captcha-modal-close"
                aria-label="Close verification popup"
                disabled={busy}
                onClick={() => {
                  setStage('initial');
                  setError('');
                  setCaptcha('');
                }}>
                <X size={17} />
              </button>
            </div>

            {error && (
              <div className="at-message at-message-error" role="alert">
                <span>{error}</span>
                {errorCode && <small>Reference: {errorCode}</small>}
              </div>
            )}

            <form className="at-captcha-modal-form" onSubmit={(e) => void login(e, true)}>
              <div className="at-captcha-row">
                <label htmlFor="at-popup-captcha">Security verification</label>
                <button
                  type="button"
                  className="at-text-button"
                  disabled={busy}
                  onClick={() => void startChallenge()}>
                  <RefreshCw size={14} /> New code
                </button>
              </div>
              <div className="at-captcha-image">
                {captchaImage ? (
                  <img src={captchaImage} alt="Official KL ERP verification image" />
                ) : (
                  <span role="status">Loading a new code…</span>
                )}
              </div>
              <input
                ref={popupCaptchaRef}
                id="at-popup-captcha"
                autoFocus
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="go"
                placeholder="Type the code shown above"
                autoComplete="off"
                value={captcha}
                onChange={(e) => setCaptcha(e.target.value)}
                disabled={busy}
                required
              />

              <button
                className="at-btn at-btn-primary at-btn-wide"
                type="submit"
                disabled={busy || !captchaImage || !captcha.trim()}>
                {busy ? (
                  <>
                    <span className="at-spinner at-spinner-white" /> Verifying…
                  </>
                ) : (
                  <>
                    Sign in with CAPTCHA <ArrowRight size={17} />
                  </>
                )}
              </button>
            </form>

            <div className="at-captcha-modal-links">
              <button
                type="button"
                className="at-text-button"
                disabled={busy}
                onClick={() => {
                  setStudentId(savedCreds.studentId);
                  setRememberDevice(true);
                  setConsent(true);
                  setForceCredentialForm(true);
                  setError('');
                }}>
                Change credentials
              </button>
              <button
                type="button"
                className="at-text-button"
                disabled={busy}
                onClick={() => {
                  forgetSavedCredentials(true);
                  setForceCredentialForm(true);
                  setConsent(false);
                }}>
                Forget saved login
              </button>
            </div>
          </div>
        </div>
      )}

      <footer className="at-auth-footer">
        <span>© {new Date().getFullYear()} KLAttendly</span>
        <span>Independent student project · Not affiliated with KL University</span>
      </footer>
    </div>
  );
}
