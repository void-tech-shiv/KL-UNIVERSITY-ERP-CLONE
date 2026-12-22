'use client';

import { memo } from 'react';
import {
  Bell,
  BellRing,
  Download,
  ExternalLink,
  Info,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Volume2,
} from 'lucide-react';
import {
  CLASS_REMINDER_INTERVALS,
  type NotificationPreferences,
} from '../../lib/notifications';
import { useOutpassEnabled } from '../../lib/client/outpass_context';
import type {
  AppUpdateInfo,
  NativeNotificationCapabilities,
} from '../../lib/client/use_notifications';

function SwitchRow({
  id,
  label,
  description,
  checked,
  disabled = false,
  onToggle,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="at-notif-setting-row">
      <div className="at-notif-setting-copy">
        <label htmlFor={id}>{label}</label>
        <small>{description}</small>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        disabled={disabled}
        className={'at-settings-toggle ' + (checked ? 'enabled' : '')}
        onClick={onToggle}>
        <span />
      </button>
    </div>
  );
}

export const NotificationSettingsSection = memo(function NotificationSettingsSection({
  prefs,
  target,
  nativeCaps,
  webPermission,
  appUpdate,
  onUpdatePrefs,
  onRequestPermission,
  onOpenNativeSettings,
  onSendTestNotification,
  onCheckAppUpdate,
}: {
  prefs: NotificationPreferences;
  target: number;
  nativeCaps: NativeNotificationCapabilities | null;
  webPermission: NotificationPermission | 'unsupported';
  appUpdate: AppUpdateInfo;
  onUpdatePrefs: (updater: (prev: NotificationPreferences) => NotificationPreferences) => void;
  onRequestPermission: () => void;
  onOpenNativeSettings: () => void;
  onSendTestNotification: () => void;
  onCheckAppUpdate: () => void;
}) {
  const outpassEnabled = useOutpassEnabled();
  const isApk = Boolean(nativeCaps?.isAndroidApk);
  const permGranted = isApk ? Boolean(nativeCaps?.granted) : webPermission === 'granted';
  const permDenied = isApk ? !nativeCaps?.granted : webPermission === 'denied';
  const categoriesDisabled = !prefs.masterEnabled;

  return (
    <section className="at-panel at-settings-panel at-notif-settings-panel">
      <div className="at-settings-panel-head">
        <div className="at-settings-icon">
          <Bell size={19} />
        </div>
        <div>
          <h2>Notifications &amp; Academic Reminders</h2>
          <p>
            Configure class reminders, exam alerts, threshold warnings, quiet hours, and
            lock-screen privacy.
          </p>
        </div>
      </div>

      {/* Platform permission & honest background delivery status */}
      <div className="at-notif-perm-card">
        <div className="at-notif-perm-head">
          <div className="at-notif-perm-status">
            {isApk ? <Smartphone size={17} /> : <BellRing size={17} />}
            <div>
              <strong>
                {isApk
                  ? permGranted
                    ? 'Android Native Notifications Enabled'
                    : 'Android Notification Permission Required'
                  : permGranted
                    ? 'Browser Notifications Allowed'
                    : permDenied
                      ? 'Browser Notifications Blocked — In-App Center Active'
                      : webPermission === 'unsupported'
                        ? 'Browser Notifications Unsupported — In-App Center Active'
                        : 'Browser Notifications Not Enabled Yet'}
              </strong>
              <small>
                {isApk
                  ? `Android SDK ${nativeCaps?.sdkInt ?? ''} · Exact alarms ${
                      nativeCaps?.canScheduleExactAlarms ? 'available' : 'windowed fallback'
                    }${nativeCaps?.batteryOptimized ? ' · Battery optimization may delay idle alarms' : ''}`
                  : 'Background notifications after closing the website require push server support and are not guaranteed by local browser timers.'}
              </small>
            </div>
          </div>

          <div className="at-notif-perm-actions">
            {!permGranted && (isApk || webPermission === 'default') && (
              <button
                type="button"
                className="at-btn at-btn-primary"
                onClick={onRequestPermission}>
                Enable Notifications
              </button>
            )}
            {isApk && permDenied && (
              <button
                type="button"
                className="at-btn at-btn-outline"
                onClick={onOpenNativeSettings}>
                Android Settings
              </button>
            )}
            <button
              type="button"
              className="at-btn at-btn-outline"
              disabled={!prefs.masterEnabled}
              onClick={onSendTestNotification}>
              <BellRing size={15} /> Send Test Notification
            </button>
          </div>
        </div>
      </div>

      <SwitchRow
        id="at-notif-master"
        label="Master notification toggle"
        description="Enable or pause all class, exam, attendance, fee, and update notifications."
        checked={prefs.masterEnabled}
        onToggle={() =>
          onUpdatePrefs((prev) => ({ ...prev, masterEnabled: !prev.masterEnabled }))
        }
      />

      <div className="at-notif-grid-cols">
        <div className="at-notif-col">
          <h3 className="at-notif-subhead">Reminder Categories</h3>
          <SwitchRow
            id="at-notif-class"
            label="Class reminders"
            description="Notify before scheduled timetable classes in Asia/Kolkata."
            checked={prefs.classReminders}
            disabled={categoriesDisabled}
            onToggle={() =>
              onUpdatePrefs((prev) => ({ ...prev, classReminders: !prev.classReminders }))
            }
          />
          <SwitchRow
            id="at-notif-exam"
            label="Exam reminders"
            description="Previous-day evening, same-day morning, and allotted room notices."
            checked={prefs.examReminders}
            disabled={categoriesDisabled}
            onToggle={() =>
              onUpdatePrefs((prev) => ({ ...prev, examReminders: !prev.examReminders }))
            }
          />
          <SwitchRow
            id="at-notif-att"
            label="Attendance alerts"
            description={`Threshold-crossing warnings against your ${target}% attendance target.`}
            checked={prefs.attendanceAlerts}
            disabled={categoriesDisabled}
            onToggle={() =>
              onUpdatePrefs((prev) => ({ ...prev, attendanceAlerts: !prev.attendanceAlerts }))
            }
          />
          <SwitchRow
            id="at-notif-acad"
            label="Academic updates"
            description="New CGPA, internal marks, and timetable changes after sync."
            checked={prefs.academicUpdates}
            disabled={categoriesDisabled}
            onToggle={() =>
              onUpdatePrefs((prev) => ({ ...prev, academicUpdates: !prev.academicUpdates }))
            }
          />
          <SwitchRow
            id="at-notif-fee"
            label="Fee reminders"
            description="Verified fee structure and payment deadline updates."
            checked={prefs.feeReminders}
            disabled={categoriesDisabled}
            onToggle={() =>
              onUpdatePrefs((prev) => ({ ...prev, feeReminders: !prev.feeReminders }))
            }
          />
          {outpassEnabled && (
            <SwitchRow
              id="at-notif-outpass"
              label="Hostel outpass alerts"
              description="Verified outpass approvals, cancellations, and departure/return reminders."
              checked={prefs.hostelOutpass}
              disabled={categoriesDisabled}
              onToggle={() =>
                onUpdatePrefs((prev) => ({ ...prev, hostelOutpass: !prev.hostelOutpass }))
              }
            />
          )}
          <SwitchRow
            id="at-notif-briefing"
            label="Daily academic briefing"
            description="Optional morning summary of classes, exams, and low-attendance warnings."
            checked={prefs.dailyBriefing}
            disabled={categoriesDisabled}
            onToggle={() =>
              onUpdatePrefs((prev) => ({ ...prev, dailyBriefing: !prev.dailyBriefing }))
            }
          />
          <SwitchRow
            id="at-notif-appupd"
            label="App update alerts"
            description="Notify when a newer verified KLAttendly APK release is published."
            checked={prefs.appUpdateAlerts}
            disabled={categoriesDisabled}
            onToggle={() =>
              onUpdatePrefs((prev) => ({ ...prev, appUpdateAlerts: !prev.appUpdateAlerts }))
            }
          />
          <SwitchRow
            id="at-notif-admin"
            label="KLAttendly service announcements"
            description="Admin maintenance notices, release notes, and service advisories (separate from ERP alerts)."
            checked={prefs.adminAnnouncements !== false}
            disabled={categoriesDisabled}
            onToggle={() =>
              onUpdatePrefs((prev) => ({ ...prev, adminAnnouncements: !prev.adminAnnouncements }))
            }
          />
        </div>

        <div className="at-notif-col">
          <h3 className="at-notif-subhead">Timing, Sound &amp; Privacy</h3>

          <div className="at-notif-field-block">
            <span className="at-notif-field-label">Class reminder interval</span>
            <div className="at-notif-interval-pills" role="group" aria-label="Class reminder interval">
              {CLASS_REMINDER_INTERVALS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  disabled={categoriesDisabled || !prefs.classReminders}
                  aria-pressed={prefs.classReminderMinutes === mins}
                  className={prefs.classReminderMinutes === mins ? 'active' : ''}
                  onClick={() =>
                    onUpdatePrefs((prev) => ({ ...prev, classReminderMinutes: mins }))
                  }>
                  {mins} min
                </button>
              ))}
            </div>
          </div>

          <div className="at-notif-field-block">
            <label htmlFor="at-notif-briefing-time" className="at-notif-field-label">
              Daily briefing time (IST)
            </label>
            <input
              id="at-notif-briefing-time"
              type="time"
              className="at-notif-time-input"
              disabled={categoriesDisabled || !prefs.dailyBriefing}
              value={prefs.dailyBriefingTime}
              onChange={(e) =>
                onUpdatePrefs((prev) => ({
                  ...prev,
                  dailyBriefingTime: e.target.value || '07:30',
                }))
              }
            />
          </div>

          <SwitchRow
            id="at-notif-sound"
            label="Notification sound"
            description="Play alert sound when not in quiet hours."
            checked={prefs.sound}
            disabled={categoriesDisabled}
            onToggle={() => onUpdatePrefs((prev) => ({ ...prev, sound: !prev.sound }))}
          />
          <SwitchRow
            id="at-notif-vibrate"
            label="Vibration"
            description="Use device vibration for native class & exam alerts."
            checked={prefs.vibration}
            disabled={categoriesDisabled}
            onToggle={() => onUpdatePrefs((prev) => ({ ...prev, vibration: !prev.vibration }))}
          />
          <SwitchRow
            id="at-notif-lockprivacy"
            label="Lock-screen privacy"
            description="Hide exact marks, CGPA values, rupee amounts, and student IDs on lock screens."
            checked={prefs.lockScreenPrivacy}
            onToggle={() =>
              onUpdatePrefs((prev) => ({ ...prev, lockScreenPrivacy: !prev.lockScreenPrivacy }))
            }
          />
          <SwitchRow
            id="at-notif-quiet"
            label="Quiet hours"
            description="Silence banner alerts overnight while keeping entries inside Notification Center."
            checked={prefs.quietHoursEnabled}
            disabled={categoriesDisabled}
            onToggle={() =>
              onUpdatePrefs((prev) => ({ ...prev, quietHoursEnabled: !prev.quietHoursEnabled }))
            }
          />

          {prefs.quietHoursEnabled && (
            <div className="at-notif-quiet-times">
              <label>
                <span>Start</span>
                <input
                  type="time"
                  aria-label="Quiet hours start time"
                  value={prefs.quietHoursStart}
                  onChange={(e) =>
                    onUpdatePrefs((prev) => ({ ...prev, quietHoursStart: e.target.value }))
                  }
                />
              </label>
              <label>
                <span>End</span>
                <input
                  type="time"
                  aria-label="Quiet hours end time"
                  value={prefs.quietHoursEnd}
                  onChange={(e) =>
                    onUpdatePrefs((prev) => ({ ...prev, quietHoursEnd: e.target.value }))
                  }
                />
              </label>
            </div>
          )}
        </div>
      </div>

      {/* Android App Update Checker (manual download only, zero automatic install) */}
      <div className="at-notif-update-card">
        <div className="at-notif-update-meta">
          <div>
            <strong>
              <Download size={14} /> Android APK Version &amp; Updates
            </strong>
            <small>
              {nativeCaps?.isAndroidApk && appUpdate.currentVersionName
                ? `Installed version: ${appUpdate.currentVersionName} (build ${appUpdate.currentVersionCode})`
                : 'Installed version: Available inside KLAttendly Android APK'}
            </small>
            <small className="at-notif-update-status">
              Status: <strong>{appUpdate.statusText}</strong>
            </small>
            {appUpdate.availableVersionName && appUpdate.availableVersionCode && (
              <small>
                Latest version: {appUpdate.availableVersionName} (build {appUpdate.availableVersionCode})
                {appUpdate.releaseDate ? ` · Released ${appUpdate.releaseDate}` : ''}
              </small>
            )}
            {appUpdate.releaseNotes && (
              <p className="at-notif-release-notes">
                <strong>What&apos;s new:</strong> {appUpdate.releaseNotes}
              </p>
            )}
            {(appUpdate.sha256 || appUpdate.signingIdentity) && appUpdate.downloadUrl && (
              <small className="at-notif-integrity">
                {appUpdate.signingIdentity ? `Signer: ${appUpdate.signingIdentity}` : ''}
                {appUpdate.sha256 ? ` · SHA-256: ${appUpdate.sha256.slice(0, 16)}…` : ''}
              </small>
            )}
          </div>
          <div className="at-notif-update-btns">
            <button
              type="button"
              className="at-btn at-btn-outline"
              disabled={appUpdate.checking}
              onClick={onCheckAppUpdate}>
              <RefreshCw size={14} className={appUpdate.checking ? 'at-spin-icon' : ''} />
              {appUpdate.checking ? 'Checking for updates...' : 'Check for Update'}
            </button>
            {appUpdate.updateAvailable && appUpdate.downloadUrl && (
              <a
                href={appUpdate.downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="at-btn at-btn-primary">
                <ExternalLink size={14} />
                Download Update
              </a>
            )}
          </div>
        </div>
        <p className="at-notif-privacy-footnote">
          <LockKeyhole size={13} />
          <ShieldCheck size={13} />
          <Volume2 size={13} />
          <span>
            Notification history is stored locally per authenticated account, clears on logout, and
            uses <Info size={12} style={{ display: 'inline', verticalAlign: 'middle' }} /> the{' '}
            <strong>{target}%</strong> Attendance Target configured above. APK updates verify manifest
            metadata and always require user download &amp; install consent.
          </span>
        </p>
      </div>
    </section>
  );
});
