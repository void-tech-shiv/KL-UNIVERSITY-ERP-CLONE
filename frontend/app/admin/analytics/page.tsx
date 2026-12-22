'use client';

import { useEffect, useState } from 'react';
import { AdminShell, type AdminSessionClientState } from '../../../components/admin/AdminShell';

type AnalyticsRow = {
  date: string;
  platform: 'web' | 'android';
  activeUserEstimate: number;
  advertisementImpressions: number;
  advertisementClicks: number;
};

function AnalyticsContent({ session }: { session: AdminSessionClientState }) {
  const [rows, setRows] = useState<AnalyticsRow[]>([]);

  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    setLoadState('loading');
    void fetch('/api/admin/analytics', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => { if (!r.ok) throw new Error('Request failed.'); return r.json(); })
      .then((d: { analytics?: AnalyticsRow[]; configured?: boolean }) => { if (d.configured === false) throw new Error('MongoDB unavailable.'); setRows(d.analytics || []); setLoadState('ready'); })
      .catch(() => setLoadState('error'));
  }, [session.adminId]);

  return (
    <div className="at-admin-grid">
      <div className="at-message" role="note">
        Aggregate daily counts only. University IDs, session cookies, marks, and individual ad
        click histories are never collected or stored.
      </div>
      <section className="at-panel">
        <h2>Daily Platform &amp; Ad Totals</h2>
        {loadState !== 'ready' ? (<p role="status">{loadState === 'loading' ? 'Loading…' : 'MongoDB unavailable; analytics cannot be verified.'}</p>) : rows.length === 0 ? (
          <p>No daily analytics recorded yet.</p>
        ) : (
          <div className="at-pay-table-wrap">
            <table className="at-pay-table">
              <thead>
                <tr>
                  <th>Date (IST)</th>
                  <th>Platform</th>
                  <th>Active Estimate</th>
                  <th>Ad Impressions</th>
                  <th>Ad Clicks</th>
                  <th>CTR</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const ctr =
                    r.advertisementImpressions > 0
                      ? ((100 * r.advertisementClicks) / r.advertisementImpressions).toFixed(2) + '%'
                      : '—';
                  return (
                    <tr key={`${r.date}-${r.platform}`}>
                      <td>{r.date}</td>
                      <td>{r.platform}</td>
                      <td>{r.activeUserEstimate}</td>
                      <td>{r.advertisementImpressions}</td>
                      <td>{r.advertisementClicks}</td>
                      <td>{ctr}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default function AdminAnalyticsPage() {
  return (
    <AdminShell
      title="Aggregate Analytics"
      subtitle="Batched daily platform activity and Sponsored ad performance.">
      {(session) => <AnalyticsContent session={session} />}
    </AdminShell>
  );
}
