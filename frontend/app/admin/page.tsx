'use client';

import { useEffect, useState } from 'react';
import { AdminShell, type AdminSessionClientState } from '../../components/admin/AdminShell';

type OverviewData = {
  configured: boolean;
  usersCount: number;
  syncedSettingsCount: number;
  activeAdsCount: number;
  registeredPushDevicesCount: number;
  fcmConfigured: boolean;
  pushDeliveryStatus: string;
  featureFlags: Record<string, boolean>;
};

function OverviewContent({ session }: { session: AdminSessionClientState }) {
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    void fetch('/api/admin/overview', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => setData(d as OverviewData))
      .catch((e) => setError(e instanceof Error ? e.message : 'Unable to load overview.'));
  }, [session.adminId]);

  if (error) return <div className="at-message at-message-error">{error}</div>;
  if (!data) return <div className="at-panel">Loading overview…</div>;

  return (
    <div className="at-admin-grid">
      {!data.configured && (
        <div className="at-message" role="status">
          Cloudflare D1 binding <code>DB</code> is not attached in this runtime. Default local
          safe feature flags are active until migrations are applied.
        </div>
      )}
      <div className="at-admin-stats">
        <div className="at-panel at-admin-stat">
          <span>Anonymized Users</span>
          <strong>{data.usersCount}</strong>
        </div>
        <div className="at-panel at-admin-stat">
          <span>Synced Settings</span>
          <strong>{data.syncedSettingsCount}</strong>
        </div>
        <div className="at-panel at-admin-stat">
          <span>Active Ads</span>
          <strong>{data.activeAdsCount}</strong>
        </div>
        <div className="at-panel at-admin-stat">
          <span>Push Consented Devices</span>
          <strong>{data.registeredPushDevicesCount}</strong>
        </div>
      </div>

      <section className="at-panel">
        <h2>Cloud Services Status</h2>
        <ul className="at-admin-kv-list">
          <li>
            <span>Cloudflare D1 Database</span>
            <strong>{data.configured ? 'Connected' : 'Pending binding'}</strong>
          </li>
          <li>
            <span>FCM Push Delivery</span>
            <strong>{data.fcmConfigured ? 'Configured & Ready' : 'Pending FCM configuration'}</strong>
          </li>
          <li>
            <span>Hostel Outpass Flag</span>
            <strong>{data.featureFlags.hostel_outpass ? 'Enabled' : 'Disabled (Default Safe)'}</strong>
          </li>
          <li>
            <span>Maintenance Mode</span>
            <strong>{data.featureFlags.maintenance_mode ? 'Enabled' : 'Normal Operation'}</strong>
          </li>
        </ul>
      </section>
    </div>
  );
}

export default function AdminOverviewPage() {
  return (
    <AdminShell
      title="Admin Overview"
      subtitle="Cloudflare D1 database health, synchronized preferences, and remote toggles.">
      {(session) => <OverviewContent session={session} />}
    </AdminShell>
  );
}
