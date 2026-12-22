'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  FEATURE_FLAG_KEYS,
  type FeatureFlagConfigsMap,
  type FeatureFlagKey,
  type FeatureFlagsMap,
} from '../../../lib/cloud_v8_core.mjs';
import { AdminShell, type AdminSessionClientState } from '../../../components/admin/AdminShell';

const FLAG_DESCRIPTIONS: Record<FeatureFlagKey, string> = {
  hostel_outpass: 'Hostel Outpass module across Web, Flutter Android, and server ERP routes (Default: false).',
  attendance_register: 'Detailed date-wise and hour-wise Attendance Register modal and API routes.',
  internal_marks_beta: 'Internal Marks BETA module visibility, component details, and BETA badge.',
  course_handouts: 'Course Handouts module (syllabus, COs/COIs, delivery plans, evaluation, and faculty).',
  advertisements: 'Sponsored advertisement slots across Web and Android (Default: false).',
  admin_announcements: 'Centralized KLAttendly administrator announcements in Notification Center.',
  cloud_settings_sync: 'Cross-device low-sensitivity student preference synchronization via MongoDB.',
  maintenance_mode: 'Displays a maintenance notice banner across student clients without blocking admin access.',
};

function FeaturesContent({ session }: { session: AdminSessionClientState }) {
  const [configured, setConfigured] = useState(false);
  const [flags, setFlags] = useState<FeatureFlagsMap | null>(null);
  const [configs, setConfigs] = useState<FeatureFlagConfigsMap | null>(null);
  const [maintenanceMsg, setMaintenanceMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/features', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    const json = (await res.json()) as {
      flags: FeatureFlagsMap;
      configs: FeatureFlagConfigsMap;
      configured?: boolean;
    };
    if (!res.ok || !json.flags) throw new Error('Unable to load feature flags.');
    setConfigured(json.configured === true);
    setFlags(json.flags);
    setConfigs(json.configs);
    if (typeof json.configs?.maintenance_mode?.message === 'string') {
      setMaintenanceMsg(json.configs.maintenance_mode.message);
    }
  }, []);

  useEffect(() => {
    void load().catch(() => setError('Unable to load feature flags.'));
  }, [load]);

  async function toggleFlag(key: FeatureFlagKey, nextEnabled: boolean) {
    setError('');
    setStatusMsg('');
    const cfg =
      key === 'maintenance_mode'
        ? { message: maintenanceMsg }
        : configs?.[key];
    const res = await fetch(`/api/admin/features/${key}`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Attendly-Admin-CSRF': session.csrfToken,
      },
      body: JSON.stringify({ enabled: nextEnabled, configuration: cfg }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(json.error || `Failed to update ${key}.`);
      return;
    }
    setStatusMsg(`Feature flag "${key}" updated to ${nextEnabled ? 'enabled' : 'disabled'}.`);
    await load();
  }

  if (!flags) return <div className="at-panel">{error || 'Loading feature flags…'}</div>;

  return (
    <div className="at-admin-grid">
      {error && <div className="at-message at-message-error">{error}</div>}
      {statusMsg && <div className="at-settings-success">{statusMsg}</div>}
      {!configured && <div className="at-message at-message-error" role="status">MongoDB unavailable. Showing safe fallback flags; changes are disabled.</div>}
      <section className="at-panel">
        <h2>Remote Feature Toggles</h2>
        <div className="at-admin-flag-list">
          {FEATURE_FLAG_KEYS.map((key) => {
            const enabled = flags[key];
            return (
              <div key={key} className="at-admin-flag-row">
                <div>
                  <strong><code>{key}</code></strong>
                  <p>{FLAG_DESCRIPTIONS[key]}</p>
                  {key === 'maintenance_mode' && (
                    <input
                      type="text"
                      value={maintenanceMsg}
                      onChange={(e) => setMaintenanceMsg(e.target.value)}
                      placeholder="Maintenance banner message"
                      style={{ marginTop: 6, width: '100%', maxWidth: 460 }}
                    />
                  )}
                </div>
                <button
                  type="button"
                  disabled={!configured}
                  role="switch"
                  aria-checked={enabled}
                  className={'at-settings-toggle ' + (enabled ? 'enabled' : '')}
                  onClick={() => void toggleFlag(key, !enabled)}>
                  <span />
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export default function AdminFeaturesPage() {
  return (
    <AdminShell
      title="Feature Management"
      subtitle="Control web, mobile, and server-enforced features dynamically via MongoDB.">
      {(session) => <FeaturesContent session={session} />}
    </AdminShell>
  );
}
