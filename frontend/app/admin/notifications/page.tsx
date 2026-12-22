'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ADMIN_NOTIFICATION_CATEGORIES,
  ADMIN_NOTIFICATION_PRIORITIES,
  TARGET_PLATFORMS,
  type AdminNotificationCategory,
  type AdminNotificationPriority,
  type AdminNotificationStatus,
  type TargetPlatform,
} from '../../../lib/cloud_v8_core.mjs';
import { AdminShell, type AdminSessionClientState } from '../../../components/admin/AdminShell';

type NotifRow = {
  id: string;
  title: string;
  message: string;
  category: AdminNotificationCategory;
  priority: AdminNotificationPriority;
  targetPlatform: TargetPlatform;
  scheduledAt: number;
  expiresAt: number;
  status: AdminNotificationStatus;
};

function NotificationsContent({ session }: { session: AdminSessionClientState }) {
  const [items, setItems] = useState<NotifRow[]>([]);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [category, setCategory] = useState<AdminNotificationCategory>('service_announcement');
  const [priority, setPriority] = useState<AdminNotificationPriority>('normal');
  const [targetPlatform, setTargetPlatform] = useState<TargetPlatform>('all');
  const [scheduledDate, setScheduledDate] = useState(() => new Date().toISOString().slice(0, 16));
  const [expiresDate, setExpiresDate] = useState(() =>
    new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 16),
  );
  const [sendPush, setSendPush] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const [listError, setListError] = useState('');
  const load = useCallback(async () => {
    setListError('');
    try {
    const res = await fetch('/api/admin/notifications', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    const json = (await res.json()) as { notifications?: NotifRow[]; configured?: boolean };
    if (!res.ok || json.configured === false) throw new Error('MongoDB unavailable.');
    setItems(json.notifications || []);
    } catch { setListError('MongoDB unavailable; records cannot be verified.'); }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveWithStatus(status: AdminNotificationStatus) {
    setError('');
    setFeedback('');
    const res = await fetch('/api/admin/notifications', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Attendly-Admin-CSRF': session.csrfToken,
      },
      body: JSON.stringify({
        title,
        message,
        category,
        priority,
        targetPlatform,
        scheduledAt: new Date(scheduledDate).getTime(),
        expiresAt: new Date(expiresDate).getTime(),
        status,
        sendPush: status === 'published' && sendPush,
      }),
    });
    const json = (await res.json()) as {
      error?: string;
      push?: { deliveryStatus?: string } | null;
    };
    if (!res.ok) {
      setError(json.error || 'Failed to save announcement.');
      return;
    }
    const pushNote = json.push
      ? ` (Push status: ${json.push.deliveryStatus || 'pending'})`
      : '';
    setFeedback(`Announcement saved with status "${status}"${pushNote}.`);
    setTitle('');
    setMessage('');
    setPreviewOpen(false);
    await load();
  }

  async function cancelItem(id: string) {
    const res = await fetch(`/api/admin/notifications/${id}`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Attendly-Admin-CSRF': session.csrfToken,
      },
      body: JSON.stringify({ status: 'cancelled' }),
    });
    if (res.ok) await load();
  }

  return (
    <div className="at-admin-grid">
      <section className="at-panel">
        <h2>Compose Centralized Announcement</h2>
        {error && <div className="at-message at-message-error">{error}</div>}
        {feedback && <div className="at-settings-success">{feedback}</div>}
        <div className="at-admin-form-grid">
          <label>
            Title
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} />
          </label>
          <label>
            Category
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as AdminNotificationCategory)}>
              {ADMIN_NOTIFICATION_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c.replace(/_/g, ' ')}</option>
              ))}
            </select>
          </label>
          <label className="at-admin-span-2">
            Message
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={500}
            />
          </label>
          <label>
            Priority
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as AdminNotificationPriority)}>
              {ADMIN_NOTIFICATION_PRIORITIES.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            Target Platform
            <select
              value={targetPlatform}
              onChange={(e) => setTargetPlatform(e.target.value as TargetPlatform)}>
              {TARGET_PLATFORMS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            Schedule Start
            <input
              type="datetime-local"
              value={scheduledDate}
              onChange={(e) => setScheduledDate(e.target.value)}
            />
          </label>
          <label>
            Expiration Date
            <input
              type="datetime-local"
              value={expiresDate}
              onChange={(e) => setExpiresDate(e.target.value)}
            />
          </label>
          <label className="at-admin-checkbox at-admin-span-2">
            <input
              type="checkbox"
              checked={sendPush}
              onChange={(e) => setSendPush(e.target.checked)}
            />
            Send Android Push via FCM when publishing immediately (if FCM configured)
          </label>

          <div className="at-admin-span-2" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="at-btn at-btn-outline"
              onClick={() => void saveWithStatus('draft')}>
              Save Draft
            </button>
            <button
              type="button"
              className="at-btn at-btn-outline"
              onClick={() => setPreviewOpen((v) => !v)}>
              {previewOpen ? 'Hide Preview' : 'Preview'}
            </button>
            <button
              type="button"
              className="at-btn at-btn-outline"
              onClick={() => void saveWithStatus('scheduled')}>
              Schedule
            </button>
            <button
              type="button"
              className="at-btn at-btn-primary"
              onClick={() => void saveWithStatus('published')}>
              Publish Now
            </button>
          </div>
        </div>

        {previewOpen && (
          <div className="at-admin-preview">
            <span className="at-notif-source-pill">KLAttendly Team · {category.replace(/_/g, ' ')}</span>
            <strong>{title || 'Untitled announcement'}</strong>
            <p>{message || 'Message preview will appear here.'}</p>
          </div>
        )}
      </section>

      <section className="at-panel">
        <h2>Announcement History</h2>
        {items.length === 0 ? (
          <p role="status">{listError || 'No announcements yet.'}</p>
        ) : (
          <div className="at-pay-table-wrap">
            <table className="at-pay-table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Category</th>
                  <th>Platform</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.title}</strong>
                      <div style={{ fontSize: 12, opacity: 0.75 }}>{item.message}</div>
                    </td>
                    <td>{item.category}</td>
                    <td>{item.targetPlatform}</td>
                    <td>{item.status}</td>
                    <td>
                      {item.status !== 'cancelled' && (
                        <button
                          type="button"
                          className="at-btn at-btn-danger"
                          onClick={() => void cancelItem(item.id)}>
                          Cancel
                        </button>
                      )}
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

export default function AdminNotificationsPage() {
  return (
    <AdminShell
      title="Notifications & Announcements"
      subtitle="Publish service announcements distinctly separated from official University ERP alerts.">
      {(session) => <NotificationsContent session={session} />}
    </AdminShell>
  );
}
