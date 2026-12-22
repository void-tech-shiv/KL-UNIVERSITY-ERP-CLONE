'use client';

import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AD_PLACEMENTS,
  TARGET_PLATFORMS,
  type AdPlacement,
  type AdStatus,
  type TargetPlatform,
} from '../../../lib/cloud_v8_core.mjs';
import { AdminShell, type AdminSessionClientState } from '../../../components/admin/AdminShell';

type AdRow = {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  destinationUrl: string;
  placement: AdPlacement;
  platform: TargetPlatform;
  priority: number;
  startAt: number;
  endAt: number;
  status: AdStatus;
};

function AdsContent({ session }: { session: AdminSessionClientState }) {
  const [ads, setAds] = useState<AdRow[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [destinationUrl, setDestinationUrl] = useState('https://');
  const [imageUrl, setImageUrl] = useState('');
  const [placement, setPlacement] = useState<AdPlacement>('overview_banner');
  const [platform, setPlatform] = useState<TargetPlatform>('all');
  const [priority, setPriority] = useState(10);
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 16));
  const [endDate, setEndDate] = useState(() =>
    new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 16),
  );
  const [status, setStatus] = useState<AdStatus>('active');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);

  const [listError, setListError] = useState('');
  const load = useCallback(async () => {
    setListError('');
    try {
    const res = await fetch('/api/admin/ads', { credentials: 'same-origin', cache: 'no-store' });
    const json = (await res.json()) as { ads?: AdRow[]; configured?: boolean };
    if (!res.ok || json.configured === false) throw new Error('MongoDB unavailable.');
    setAds(json.ads || []);
    } catch { setListError('MongoDB unavailable; records cannot be verified.'); }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleImageUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/admin/ads/upload', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-Attendly-Admin-CSRF': session.csrfToken },
      body: form,
    });
    const json = (await res.json()) as { url?: string; error?: string };
    if (!res.ok || !json.url) {
      setError(json.error || 'Image upload failed (requires R2 ADS_R2 binding).');
    } else {
      setImageUrl(json.url);
      setFeedback('Image uploaded to Cloudflare R2.');
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setFeedback('');
    const payload = {
      title,
      description,
      imageUrl,
      destinationUrl,
      placement,
      platform,
      priority: Number(priority),
      startAt: new Date(startDate).getTime(),
      endAt: new Date(endDate).getTime(),
      status,
    };
    const res = await fetch(editingId ? `/api/admin/ads/${editingId}` : '/api/admin/ads', {
      method: editingId ? 'PATCH' : 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Attendly-Admin-CSRF': session.csrfToken,
      },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(json.error || 'Unable to save advertisement.');
      return;
    }
    setFeedback(editingId ? 'Advertisement updated.' : 'Advertisement created.');
    setEditingId(null);
    setTitle('');
    setDescription('');
    setImageUrl('');
    await load();
  }

  async function setAdStatus(id: string, next: AdStatus) {
    setError('');
    const res = await fetch(`/api/admin/ads/${id}`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Attendly-Admin-CSRF': session.csrfToken,
      },
      body: JSON.stringify({ status: next }),
    });
    if (res.ok) await load();
  }

  return (
    <div className="at-admin-grid">
      <section className="at-panel">
        <h2>{editingId ? 'Edit Advertisement' : 'Create Sponsored Advertisement'}</h2>
        {error && <div className="at-message at-message-error">{error}</div>}
        {feedback && <div className="at-settings-success">{feedback}</div>}
        <form onSubmit={handleSubmit} className="at-admin-form-grid">
          <label>
            Title
            <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={80} />
          </label>
          <label>
            Destination HTTPS URL
            <input
              type="url"
              value={destinationUrl}
              onChange={(e) => setDestinationUrl(e.target.value)}
              required
            />
          </label>
          <label className="at-admin-span-2">
            Description (Plain text only, always rendered with Sponsored label)
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
              maxLength={220}
            />
          </label>
          <label>
            Image URL (HTTPS or R2 path)
            <input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} />
          </label>
          <label>
            Upload Banner Image (R2 PNG/JPEG/WEBP)
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleImageUpload} />
          </label>
          <label>
            Placement
            <select value={placement} onChange={(e) => setPlacement(e.target.value as AdPlacement)}>
              {AD_PLACEMENTS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            Platform
            <select value={platform} onChange={(e) => setPlatform(e.target.value as TargetPlatform)}>
              {TARGET_PLATFORMS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            Schedule Start
            <input
              type="datetime-local"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </label>
          <label>
            Schedule End
            <input
              type="datetime-local"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </label>
          <label>
            Priority (0-100)
            <input
              type="number"
              min={0}
              max={100}
              value={priority}
              onChange={(e) => setPriority(Number(e.target.value))}
            />
          </label>
          <label>
            Status
            <select value={status} onChange={(e) => setStatus(e.target.value as AdStatus)}>
              <option value="draft">Draft</option>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          <div className="at-admin-span-2" style={{ display: 'flex', gap: 10 }}>
            <button type="submit" className="at-btn at-btn-primary">
              {editingId ? 'Save Changes' : 'Create Advertisement'}
            </button>
            {editingId && (
              <button
                type="button"
                className="at-btn at-btn-outline"
                onClick={() => setEditingId(null)}>
                Cancel Edit
              </button>
            )}
          </div>
        </form>
      </section>

      <section className="at-panel">
        <h2>Configured Advertisements</h2>
        {ads.length === 0 ? (
          <p role="status">{listError || 'No advertisements created yet.'}</p>
        ) : (
          <div className="at-pay-table-wrap">
            <table className="at-pay-table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Placement</th>
                  <th>Platform</th>
                  <th>Status</th>
                  <th>Window</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {ads.map((ad) => (
                  <tr key={ad.id}>
                    <td>
                      <strong>{ad.title}</strong>
                      <div style={{ fontSize: 12, opacity: 0.75 }}>{ad.description}</div>
                    </td>
                    <td>{ad.placement}</td>
                    <td>{ad.platform}</td>
                    <td>{ad.status}</td>
                    <td>
                      {new Date(ad.startAt).toLocaleDateString()} –{' '}
                      {new Date(ad.endAt).toLocaleDateString()}
                    </td>
                    <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="at-btn at-btn-outline"
                        onClick={() => {
                          setEditingId(ad.id);
                          setTitle(ad.title);
                          setDescription(ad.description);
                          setDestinationUrl(ad.destinationUrl);
                          setImageUrl(ad.imageUrl);
                          setPlacement(ad.placement);
                          setPlatform(ad.platform);
                          setPriority(ad.priority);
                          setStatus(ad.status);
                        }}>
                        Edit
                      </button>
                      {ad.status !== 'paused' && (
                        <button
                          type="button"
                          className="at-btn at-btn-outline"
                          onClick={() => void setAdStatus(ad.id, 'paused')}>
                          Pause
                        </button>
                      )}
                      {ad.status === 'paused' && (
                        <button
                          type="button"
                          className="at-btn at-btn-outline"
                          onClick={() => void setAdStatus(ad.id, 'active')}>
                          Resume
                        </button>
                      )}
                      {ad.status !== 'archived' && (
                        <button
                          type="button"
                          className="at-btn at-btn-danger"
                          onClick={() => void setAdStatus(ad.id, 'archived')}>
                          Archive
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

export default function AdminAdvertisementsPage() {
  return (
    <AdminShell
      title="Custom Advertisements"
      subtitle="Manage ethical, Sponsored-labeled placements without academic data targeting.">
      {(session) => <AdsContent session={session} />}
    </AdminShell>
  );
}
