'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Eye, EyeOff, RefreshCw, ShieldCheck, UserRoundCheck, X } from 'lucide-react';
import { AvatarMedia } from './profile/ProfileAvatar';
import { maskSensitiveIdentifier } from '../lib/payments_helpers';
import {
  clearPersistentCredentials,
  loadPersistentCredentials,
  savePersistentCredentials,
} from '../lib/client/saved_credentials';

export type QuickVerificationResult =
  | { ok: true; studentId: string; csrfToken: string }
  | { ok: false; dismissed?: boolean; switchAccount?: boolean; reason?: string };

type ChallengePayload = {
  image?: string;
  csrfToken?: string;
  error?: string;
};

type LoginPayload = {
  ok?: boolean;
  verified?: boolean;
  studentId?: string;
  csrfToken?: string;
  error?: string;
  code?: string;
};

export function QuickVerificationModal({
  open,
  studentId,
  displayName,
  photoUrl,
  hasSavedPassword,
  initialPasswordRejected = false,
  onComplete,
}: {
  open: boolean;
  studentId: string;
  displayName?: string;
  photoUrl?: string | null;
  hasSavedPassword: boolean;
  initialPasswordRejected?: boolean;
  onComplete: (result: QuickVerificationResult) => void;
}) {
  const [captcha, setCaptcha] = useState('');
  const [captchaImage, setCaptchaImage] = useState('');
  const [challengeCsrf, setChallengeCsrf] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordRequired, setPasswordRequired] = useState(!hasSavedPassword || initialPasswordRejected);
  const [saveEncryptedPassword, setSaveEncryptedPassword] = useState(hasSavedPassword);
  const [loadingChallenge, setLoadingChallenge] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const captchaInputRef = useRef<HTMLInputElement | null>(null);
  const challengeAbortRef = useRef<AbortController | null>(null);

  const loadChallenge = useCallback(async (keepError = false) => {
    challengeAbortRef.current?.abort();
    const ctrl = new AbortController();
    challengeAbortRef.current = ctrl;
    setLoadingChallenge(true);
    if (!keepError) setError('');
    setCaptcha('');
    try {
      const res = await fetch('/api/erp/challenge', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        signal: ctrl.signal,
      });
      const data = (await res.json().catch(() => ({}))) as ChallengePayload;
      if (!res.ok || !data.csrfToken || !data.image?.startsWith('data:image/')) {
        throw new Error(data.error || 'Could not load verification CAPTCHA.');
      }
      if (ctrl.signal.aborted) return;
      setChallengeCsrf(data.csrfToken);
      setCaptchaImage(data.image);
    } catch (err) {
      if (!ctrl.signal.aborted) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to reach server for verification. You can continue offline.',
        );
      }
    } finally {
      if (!ctrl.signal.aborted) {
        setLoadingChallenge(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!open) {
      challengeAbortRef.current?.abort();
      return;
    }
    let active = true;
    setCaptcha('');
    setPassword('');
    setShowPassword(false);
    setError(
      initialPasswordRejected
        ? 'Your saved password needs updating. Enter your ERP password and CAPTCHA.'
        : '',
    );

    void loadPersistentCredentials().then((creds) => {
      if (!active) return;
      const needsPassword = initialPasswordRejected || !creds || creds.studentId !== studentId;
      setPasswordRequired(needsPassword);
      setSaveEncryptedPassword(Boolean(creds && creds.studentId === studentId));
    });

    void loadChallenge(initialPasswordRejected);
    return () => {
      active = false;
      challengeAbortRef.current?.abort();
    };
  }, [open, studentId, initialPasswordRejected, loadChallenge]);

  useEffect(() => {
    if (!open || !captchaImage) return;
    captchaInputRef.current?.focus();
  }, [open, captchaImage]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onComplete({ ok: false, dismissed: true, reason: 'later' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onComplete]);

  if (!open) return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || !challengeCsrf) return;
    const cleanCaptcha = captcha.trim();
    if (!cleanCaptcha) {
      setError('Enter the verification code shown above.');
      return;
    }

    let resolvedPassword = password;
    if (!passwordRequired) {
      const creds = await loadPersistentCredentials();
      if (creds && creds.studentId === studentId && creds.password) {
        resolvedPassword = creds.password;
      } else {
        setPasswordRequired(true);
        setError('Enter your ERP password to verify this device.');
        return;
      }
    }

    if (!resolvedPassword) {
      setError('Enter your ERP password to continue.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/erp/login', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          'X-Attendly-CSRF': challengeCsrf,
        },
        body: JSON.stringify({
          studentId,
          password: resolvedPassword,
          captcha: cleanCaptcha,
          consent: true,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as LoginPayload;
      if (!res.ok || body.ok !== true || body.verified !== true || !body.csrfToken) {
        const code = typeof body.code === 'string' ? body.code : '';
        if (code === 'CREDENTIALS_REJECTED') {
          await clearPersistentCredentials({ keepStudentId: true, studentId });
          setPassword('');
          setPasswordRequired(true);
          setError(
            'Your ERP password was rejected or recently changed. Enter your updated password and a new code.',
          );
          await loadChallenge(true);
          return;
        }
        if (code === 'CAPTCHA_REJECTED' || res.status === 401) {
          setError(body.error || 'Verification code was incorrect or expired. Try the new code.');
          await loadChallenge(true);
          return;
        }
        setError(body.error || 'Verification failed. Please retry or continue offline.');
        return;
      }

      if (passwordRequired) {
        await savePersistentCredentials(studentId, resolvedPassword, saveEncryptedPassword);
      }

      onComplete({
        ok: true,
        studentId: body.studentId || studentId,
        csrfToken: body.csrfToken,
      });
    } catch {
      setError('Network unavailable. Stay in offline mode and retry when connected.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="at-qv-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="at-qv-title"
      aria-describedby="at-qv-subtitle">
      <div className="at-qv-dialog">
        <div className="at-qv-head">
          <div className="at-qv-title-group">
            <span className="at-qv-badge">
              <ShieldCheck size={16} aria-hidden="true" />
            </span>
            <div>
              <h2 id="at-qv-title">Quick Verification</h2>
              <p id="at-qv-subtitle">Enter the CAPTCHA to refresh your academic data.</p>
            </div>
          </div>
          <button
            type="button"
            className="at-qv-close"
            disabled={submitting}
            aria-label="Verify later"
            onClick={() => onComplete({ ok: false, dismissed: true, reason: 'later' })}>
            <X size={18} />
          </button>
        </div>

        <div className="at-qv-student-pill">
          <div className="at-qv-avatar">
            <AvatarMedia
              photoUrl={photoUrl}
              displayName={displayName || studentId}
              universityId={studentId}
              alt={displayName || 'Student profile'}
            />
          </div>
          <div className="at-qv-student-meta">
            <strong>{displayName || 'Student Account'}</strong>
            <span>ID {maskSensitiveIdentifier(studentId)}</span>
          </div>
        </div>

        {error && (
          <div className="at-message at-message-error" role="alert">
            {error}
          </div>
        )}

        <form className="at-qv-form" onSubmit={(e) => void handleSubmit(e)}>
          <div className="at-captcha-row">
            <label htmlFor="at-qv-captcha">Security verification</label>
            <button
              type="button"
              className="at-text-button"
              disabled={submitting || loadingChallenge}
              onClick={() => void loadChallenge(false)}>
              <RefreshCw size={14} className={loadingChallenge ? 'at-spin-icon' : ''} /> New code
            </button>
          </div>

          <div className="at-captcha-image">
            {captchaImage ? (
              <img src={captchaImage} alt="Official KL ERP verification code" />
            ) : (
              <span role="status">Loading verification image…</span>
            )}
          </div>

          <input
            ref={captchaInputRef}
            id="at-qv-captcha"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="go"
            placeholder="Type the code shown above"
            autoComplete="off"
            value={captcha}
            onChange={(e) => setCaptcha(e.target.value)}
            disabled={submitting}
            required
          />

          {passwordRequired && (
            <>
              <label htmlFor="at-qv-password">ERP password</label>
              <div className="at-input-wrap">
                <input
                  id="at-qv-password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your ERP password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                  required
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                  disabled={submitting}>
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              <label className="at-consent">
                <input
                  type="checkbox"
                  checked={saveEncryptedPassword}
                  disabled={submitting}
                  onChange={(e) => setSaveEncryptedPassword(e.target.checked)}
                />
                <span>Save encrypted password on this device for CAPTCHA-only renewal.</span>
              </label>
            </>
          )}

          <div className="at-qv-actions">
            <button
              className="at-btn at-btn-primary at-btn-wide"
              type="submit"
              disabled={submitting || loadingChallenge || !captchaImage || !captcha.trim()}>
              {submitting ? (
                <>
                  <span className="at-spinner at-spinner-white" /> Verifying…
                </>
              ) : (
                <>
                  <UserRoundCheck size={16} /> Continue
                </>
              )}
            </button>

            <div className="at-qv-secondary-actions">
              <button
                type="button"
                className="at-btn at-btn-outline"
                disabled={submitting}
                onClick={() => onComplete({ ok: false, dismissed: true, reason: 'later' })}>
                Later
              </button>
              <button
                type="button"
                className="at-text-button"
                disabled={submitting}
                onClick={() => onComplete({ ok: false, switchAccount: true, reason: 'switch' })}>
                Switch Account
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
