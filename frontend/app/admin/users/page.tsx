'use client';

import { useCallback, useEffect, useState } from 'react';
import { AdminShell, type AdminSessionClientState } from '../../../components/admin/AdminShell';

type AdminUserRow = {
  id: string;
  opaqueIdentifierPrefix: string;
  createdAt: number;
  lastActiveAt: number;
  accountStatus: 'active' | 'suspended' | 'deleted';
};

function UsersContent({ session }: { session: AdminSessionClientState }) {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/users', { credentials: 'same-origin', cache: 'no-store' });
      const data = (await res.json()) as { users?: AdminUserRow[]; configured?: boolean };
      if (!res.ok || data.configured === false) throw new Error('MongoDB unavailable; users cannot be verified.');
      setUsers(data.users || []);
    } catch { setError('Unable to load users from MongoDB.'); } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function setStatus(userId: string, accountStatus: 'active' | 'suspended') {
    setMessage('');
    const res = await fetch('/api/admin/users', {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Attendly-Admin-CSRF': session.csrfToken,
      },
      body: JSON.stringify({ userId, accountStatus }),
    });
    if (res.ok) {
      setMessage(`Updated user ${userId} status to ${accountStatus}.`);
      await load();
    }
  }

  return (
    <div className="at-admin-grid">
      <div className="at-message" role="note">
        University IDs, passwords, cookies, marks, and fee records are never stored in MongoDB.
        Only HMAC-SHA256 opaque account references appear below.
      </div>
      {message && <div className="at-settings-success">{message}</div>}
      <section className="at-panel">
        {loading ? (
          <p>Loading users…</p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : users.length === 0 ? (
          <p>No cloud-synced users recorded yet.</p>
        ) : (
          <div className="at-pay-table-wrap">
            <table className="at-pay-table">
              <thead>
                <tr>
                  <th>User ID</th>
                  <th>Opaque Identifier</th>
                  <th>Last Active</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td><code>{u.id}</code></td>
                    <td><code>{u.opaqueIdentifierPrefix}</code></td>
                    <td>{new Date(u.lastActiveAt).toLocaleString()}</td>
                    <td>{u.accountStatus}</td>
                    <td>
                      <button
                        type="button"
                        className="at-btn at-btn-outline"
                        onClick={() =>
                          void setStatus(
                            u.id,
                            u.accountStatus === 'active' ? 'suspended' : 'active',
                          )
                        }>
                        {u.accountStatus === 'active' ? 'Suspend' : 'Restore'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default function AdminUsersPage() {
  return (
    <AdminShell
      title="Anonymized Users"
      subtitle="Manage opaque cloud account statuses without storing university IDs.">
      {(session) => <UsersContent session={session} />}
    </AdminShell>
  );
}
