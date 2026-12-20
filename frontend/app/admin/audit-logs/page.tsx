'use client';

import { useEffect, useState } from 'react';
import { AdminShell, type AdminSessionClientState } from '../../../components/admin/AdminShell';

type AuditRow = {
  id: string;
  adminId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  createdAt: number;
};

function AuditContent({ session }: { session: AdminSessionClientState }) {
  const [logs, setLogs] = useState<AuditRow[]>([]);

  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    setLoadState('loading');
    void fetch('/api/admin/audit-logs', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => { if (!r.ok) throw new Error('Request failed.'); return r.json(); })
      .then((d: { logs?: AuditRow[]; configured?: boolean }) => { if (d.configured === false) throw new Error('MongoDB unavailable.'); setLogs(d.logs || []); setLoadState('ready'); })
      .catch(() => setLoadState('error'));
  }, [session.adminId]);

  return (
    <section className="at-panel">
      <h2>Administrator Audit Trail</h2>
      {loadState !== 'ready' ? (<p role="status">{loadState === 'loading' ? 'Loading…' : 'MongoDB unavailable; audit logs cannot be verified.'}</p>) : logs.length === 0 ? (
        <p>No audit log entries recorded yet.</p>
      ) : (
        <div className="at-pay-table-wrap">
          <table className="at-pay-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Admin</th>
                <th>Action</th>
                <th>Resource</th>
                <th>Resource ID</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((row) => (
                <tr key={row.id}>
                  <td>{new Date(row.createdAt).toLocaleString()}</td>
                  <td><code>{row.adminId}</code></td>
                  <td><strong>{row.action}</strong></td>
                  <td>{row.resourceType}</td>
                  <td><code>{row.resourceId}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function AdminAuditLogsPage() {
  return (
    <AdminShell
      title="Audit Logs"
      subtitle="Immutable trail of administrator configuration, advertisement, and notification changes.">
      {(session) => <AuditContent session={session} />}
    </AdminShell>
  );
}
