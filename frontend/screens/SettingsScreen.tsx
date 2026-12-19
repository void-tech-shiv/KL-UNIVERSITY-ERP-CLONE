'use client';

import { memo, useEffect, useState, type FormEvent } from 'react';
import {
  BatteryCharging, CalendarDays, Check, Eye, EyeOff, Gauge, GraduationCap, LockKeyhole, LogOut,
  Monitor, Moon, RefreshCw, Save, Settings2, ShieldCheck, Sun, Target, UserRound, Zap,
} from 'lucide-react';
import { useTheme, type PerformanceMode, type ThemeMode } from '../components/ThemeProvider';
import { AvatarMedia } from '../components/profile/ProfileAvatar';
import { NotificationSettingsSection } from '../components/settings/NotificationSettingsSection';
import type {
  AppUpdateInfo,
  NativeNotificationCapabilities,
} from '../lib/client/use_notifications';
import type { NotificationPreferences } from '../lib/notifications';
import {
  sanitizeStudentPreferences, type StudentPreferences,
} from '../lib/client/student_preferences';

type Terms = { years: string[]; semesters: string[] };
type Props = {
  preferences: StudentPreferences;
  terms: Terms | null;
  busy: boolean;
  target?: number;
  photoUrl?: string | null;
  displayName?: string;
  studentId?: string;
  onTargetChange?: (next: number) => void;
  onRefreshTerms?: () => void;
  onLogout?: () => void;
  loggingOut?: boolean;
  onSave: (prefs: StudentPreferences) => void;
  notificationPrefs?: NotificationPreferences;
  nativeNotificationCaps?: NativeNotificationCapabilities | null;
  webNotificationPermission?: NotificationPermission | 'unsupported';
  appUpdateInfo?: AppUpdateInfo;
  onUpdateNotificationPrefs?: (
    updater: (prev: NotificationPreferences) => NotificationPreferences,
  ) => void;
  onRequestNotificationPermission?: () => void;
  onOpenNativeNotificationSettings?: () => void;
  onSendTestNotification?: () => void;
  onCheckAppUpdate?: () => void;
  cloudSyncEnabled?: boolean;
  cloudSyncStatus?: string;
  cloudSyncVersion?: number;
  cloudConflictMessage?: string;
  onResetCloudSettings?: () => void;
  onDeleteCloudSettings?: () => void;
};

export default memo(function SettingsScreen({
  preferences,
  terms,
  busy,
  target = 75,
  photoUrl = null,
  displayName = '',
  studentId = '',
  onTargetChange,
  onRefreshTerms,
  onLogout,
  loggingOut = false,
  onSave,
  notificationPrefs,
  nativeNotificationCaps = null,
  webNotificationPermission = 'default',
  appUpdateInfo,
  onUpdateNotificationPrefs,
  onRequestNotificationPermission,
  onOpenNativeNotificationSettings,
  onSendTestNotification,
  onCheckAppUpdate,
  cloudSyncEnabled = true,
  cloudSyncStatus = 'Local only',
  cloudSyncVersion = 1,
  cloudConflictMessage = '',
  onResetCloudSettings,
  onDeleteCloudSettings,
}: Props) {
  const { mode, setMode, perfMode, setPerfMode } = useTheme();
  const [draft, setDraft] = useState<StudentPreferences>(preferences);
  const [draftTarget, setDraftTarget] = useState(target);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setDraft(preferences);
  }, [preferences]);

  useEffect(() => {
    setDraftTarget(target);
  }, [target]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    const value = sanitizeStudentPreferences(draft);
    const hasYear = Boolean(value.currentYear);
    const hasSemester = Boolean(value.currentSemester);
    if (hasYear!==hasSemester) {
      setError('Choose both academic year and semester, or leave both blank.');
      return;
    }
    if (
      hasYear &&
      (!terms?.years.includes(value.currentYear) ||
        !terms?.semesters.includes(value.currentSemester))
    ) {
      setError('The selected session is not available in your authenticated ERP account.');
      return;
    }
    onSave(value);
    onTargetChange?.(draftTarget);
    setMessage('Settings saved on this device for your student account.');
  }

  return (
    <div className="at-settings">
      <div className="at-settings-intro">
        <div>
          <div className="at-section-label">
            <span className="at-label-dot" /> PREFERENCES
          </div>
          <h1>Settings</h1>
          <p>Personalize your student workspace. Your choices are saved on this device.</p>
        </div>
        <span className="at-session-badge">
          <ShieldCheck size={15} /> Private preferences
        </span>
      </div>

      <form className="at-settings-form" onSubmit={submit}>
        <section className="at-panel at-settings-panel">
          <div className="at-settings-panel-head">
            <div className={'at-settings-icon ' + (photoUrl ? 'has-avatar' : '')}>
              {photoUrl ? (
                <AvatarMedia
                  photoUrl={photoUrl}
                  displayName={displayName}
                  universityId={studentId}
                  alt={displayName ? `${displayName} profile photo` : 'Student profile photo'}
                  imgClassName="at-avatar-img"
                  fallbackClassName=""
                />
              ) : (
                <UserRound size={19} />
              )}
            </div>
            <div>
              <h2>Profile &amp; greeting</h2>
              <p>Choose the name shown in your Overview greeting and sidebar.</p>
            </div>
          </div>
          <label className="at-settings-label" htmlFor="at-settings-nickname">
            Your nickname
          </label>
          <input
            id="at-settings-nickname"
            type="text"
            maxLength={32}
            autoComplete="off"
            value={draft.nickname}
            placeholder="e.g. Shiv"
            onChange={(e) => setDraft((previous) => ({ ...previous, nickname: e.target.value }))}
          />
          <small>
            Optional · maximum 32 characters. This does not change your university ERP profile.
          </small>
        </section>

        <section className="at-panel at-settings-panel">
          <div className="at-settings-panel-head">
            <div className="at-settings-icon">
              <CalendarDays size={19} />
            </div>
            <div>
              <h2>Current academic session</h2>
              <p>
                Your saved semester automatically loads attendance and today’s classes on Overview.
              </p>
            </div>
          </div>
          <div className="at-settings-term-fields">
            <label className="at-settings-label" htmlFor="at-settings-year">
              Academic year
              <select
                id="at-settings-year"
                value={draft.currentYear}
                disabled={busy || !terms}
                onChange={(e) =>
                  setDraft((previous) => ({ ...previous, currentYear: e.target.value }))
                }>
                <option value="">{!terms ? 'Loading academic years…' : 'Choose year'}</option>
                {terms?.years.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label className="at-settings-label" htmlFor="at-settings-semester">
              Semester
              <select
                id="at-settings-semester"
                value={draft.currentSemester}
                disabled={busy || !terms}
                onChange={(e) =>
                  setDraft((previous) => ({ ...previous, currentSemester: e.target.value }))
                }>
                <option value="">{!terms ? 'Loading semesters…' : 'Choose semester'}</option>
                {terms?.semesters.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <small>
            Only available ERP terms can be selected. After saving, Overview will automatically load
            this semester’s attendance and today’s timetable. You can still refresh manually.
          </small>
        </section>

        <section className="at-panel at-settings-panel">
          <div className="at-settings-panel-head">
            <div className="at-settings-icon">
              <Target size={19} />
            </div>
            <div>
              <h2>Attendance target</h2>
              <p>Default goal percentage used across Overview and Subject Analytics.</p>
            </div>
          </div>
          <div style={{ maxWidth: 420 }}>
            <div className="at-goal-row" style={{ marginBottom: 6 }}>
              <span>Target percentage</span>
              <strong>{draftTarget}%</strong>
            </div>
            <input
              type="range"
              min="50"
              max="95"
              value={draftTarget}
              aria-label="Default attendance target"
              style={{ width: '100%', accentColor: 'var(--accent)' }}
              onChange={(e) => setDraftTarget(Number(e.target.value))}
            />
            <div className="at-slider-ends">
              <span>50%</span>
              <span>95%</span>
            </div>
          </div>
        </section>

        <section className="at-panel at-settings-panel at-appearance-group">
          <div className="at-settings-panel-head">
            <div className="at-settings-icon">
              <Sun size={19} />
            </div>
            <div>
              <h2>Appearance &amp; Performance</h2>
              <p>Customize Light, Dark or System color mode and adaptive rendering behavior.</p>
            </div>
          </div>
          <div className="at-appearance-options" role="radiogroup" aria-label="Theme mode">
            {(
              [
                ['system', 'System', Monitor],
                ['light', 'Light', Sun],
                ['dark', 'Dark', Moon],
              ] as Array<[ThemeMode, string, typeof Sun]>
            ).map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={mode === value}
                className={'at-appearance-btn ' + (mode === value ? 'active' : '')}
                onClick={() => setMode(value)}>
                <Icon size={16} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          <div className="at-perf-section">
            <span className="at-perf-title">Performance mode</span>
            <div className="at-perf-options" role="radiogroup" aria-label="Performance mode">
              {(
                [
                  [
                    'auto',
                    'Auto',
                    'Recommended · Adapts to system refresh rate and battery settings.',
                    Gauge,
                  ],
                  [
                    'high',
                    'High Performance',
                    'Prefers highest supported refresh rate during active interactions.',
                    Zap,
                  ],
                  [
                    'battery',
                    'Battery Saver',
                    'Reduces blur and transitions to minimize background and GPU load.',
                    BatteryCharging,
                  ],
                ] as Array<[PerformanceMode, string, string, typeof Gauge]>
              ).map(([value, label, desc, Icon]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={perfMode === value}
                  className={'at-perf-option ' + (perfMode === value ? 'active' : '')}
                  onClick={() => setPerfMode(value)}>
                  <span className="at-perf-option-head">
                    <Icon size={15} aria-hidden="true" />
                    <strong>{label}</strong>
                  </span>
                  <small>{desc}</small>
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="at-panel at-settings-panel">
          <div className="at-settings-panel-head">
            <div className="at-settings-icon">
              <GraduationCap size={19} />
            </div>
            <div>
              <h2>CGPA privacy</h2>
              <p>Choose whether your CGPA is revealed on the Overview dashboard.</p>
            </div>
          </div>
          <div className="at-settings-privacy-row">
            <div className="at-settings-privacy-description">
              {draft.showCgpa ? <Eye size={19} /> : <EyeOff size={19} />}
              <div>
                <strong>
                  {draft.showCgpa ? 'Show CGPA on Overview' : 'Hide CGPA on Overview'}
                </strong>
                <small>
                  {draft.showCgpa
                    ? 'Your Overview will retrieve and display your CGPA after login.'
                    : 'Your CGPA stays masked on Overview until you choose to reveal it.'}
                </small>
              </div>
            </div>
            <button
              type="button" role="switch" aria-label="Show CGPA on Overview"
              aria-checked={draft.showCgpa}
              className={'at-settings-toggle ' + (draft.showCgpa ? 'enabled' : '')}
              onClick={() =>
                setDraft((previous) => ({ ...previous, showCgpa: !previous.showCgpa }))
              }>
              <span />
            </button>
          </div>
          <p className="at-settings-privacy-tip">
            <LockKeyhole size={15} />
            CGPA is hidden by default. Only your display preference is stored;
            grades and CGPA values are never saved in these settings.
          </p>
        </section>

        {error && (
          <div role="alert" className="at-message at-message-error">
            {error}
          </div>
        )}
        {message && (
          <p role="status" className="at-settings-success">
            <Check size={16} />
            {message}
          </p>
        )}

        {cloudConflictMessage && (
          <div role="status" className="at-message" style={{ marginBottom: 12 }}>
            {cloudConflictMessage}
          </div>
        )}

        <section className="at-panel at-settings-panel">
          <div className="at-settings-panel-head">
            <div className="at-settings-icon">
              <ShieldCheck size={19} />
            </div>
            <div>
              <h2>Cloud settings sync &amp; privacy notice</h2>
              <p>
                {cloudSyncEnabled
                  ? `Status: ${cloudSyncStatus} (version ${cloudSyncVersion})`
                  : 'Cloud synchronization is disabled remotely; preferences remain saved on this device.'}
              </p>
            </div>
          </div>
          <p className="at-settings-privacy-tip" style={{ marginTop: 8 }}>
            <LockKeyhole size={15} />
            Only low-sensitivity UI settings (theme, nickname, attendance target, semester selection,
            CGPA visibility, and notification toggles) sync under an anonymized HMAC identifier.
            University ERP passwords, session cookies, marks, and financial records are never stored in D1.
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
            {onResetCloudSettings && (
              <button
                type="button"
                className="at-btn at-btn-outline"
                onClick={onResetCloudSettings}>
                Reset preferences to default
              </button>
            )}
            {onDeleteCloudSettings && (
              <button
                type="button"
                className="at-btn at-btn-danger"
                onClick={onDeleteCloudSettings}>
                Delete cloud synced settings
              </button>
            )}
          </div>
        </section>

        <div className="at-settings-actions">
          <p>Settings apply to this browser and your signed-in student account.</p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {onRefreshTerms && (
              <button
                type="button"
                className="at-btn at-btn-outline"
                disabled={busy}
                onClick={onRefreshTerms}>
                <RefreshCw size={15} /> Reload ERP terms
              </button>
            )}
            <button type="submit" className="at-btn at-btn-primary" disabled={busy}>
              <Save size={16} /> Save settings
            </button>
            {onLogout && (
              <button
                type="button"
                className="at-btn at-btn-danger"
                disabled={loggingOut}
                onClick={onLogout}>
                <LogOut size={15} /> {loggingOut ? 'Signing out…' : 'Logout'}
              </button>
            )}
          </div>
        </div>
      </form>

      <div className="at-settings-foot">
        <Settings2 size={15} />
        University login, authentication and academic records are not changed by these settings.
      </div>

      {notificationPrefs && onUpdateNotificationPrefs && appUpdateInfo && (
        <NotificationSettingsSection
          prefs={notificationPrefs}
          target={target}
          nativeCaps={nativeNotificationCaps}
          webPermission={webNotificationPermission}
          appUpdate={appUpdateInfo}
          onUpdatePrefs={onUpdateNotificationPrefs}
          onRequestPermission={() => onRequestNotificationPermission?.()}
          onOpenNativeSettings={() => onOpenNativeNotificationSettings?.()}
          onSendTestNotification={() => onSendTestNotification?.()}
          onCheckAppUpdate={() => onCheckAppUpdate?.()}
        />
      )}
    </div>
  );
});
