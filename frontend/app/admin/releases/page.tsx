'use client';

import { useEffect, useState } from 'react';
import { AdminShell, type AdminSessionClientState } from '../../../components/admin/AdminShell';

type ManifestSummary = {
  versionName: string;
  versionCode: number;
  buildNumber?: number;
  releaseChannel?: string;
  downloadUrl: string;
  sha256: string;
  signingIdentity: string;
  releaseDate: string;
};

function ReleasesContent({ session }: { session: AdminSessionClientState }) {
  const [data, setData] = useState<{
    stable: ManifestSummary;
    beta: ManifestSummary;
  } | null>(null);

  useEffect(() => {
    void fetch('/api/admin/releases', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setData(d as { stable: ManifestSummary; beta: ManifestSummary }))
      .catch(() => {});
  }, [session.adminId]);

  if (!data) return <div className="at-panel">Loading APK release manifests…</div>;

  return (
    <div className="at-admin-grid">
      <div className="at-message" role="note">
        Stable APK promotion requires permanent release keystore secrets and physical Android
        validation sign-off before replacing <code>/update.json</code>.
      </div>
      {[
        { title: 'Beta Channel (/update-beta.json)', m: data.beta },
        { title: 'Stable Channel (/update.json)', m: data.stable },
      ].map(({ title, m }) => (
        <section key={title} className="at-panel">
          <h2>{title}</h2>
          <ul className="at-admin-kv-list">
            <li><span>Version</span><strong>v{m.versionName} (code {m.versionCode})</strong></li>
            <li><span>Release Date</span><strong>{m.releaseDate}</strong></li>
            <li><span>Download URL</span><strong><code>{m.downloadUrl}</code></strong></li>
            <li><span>APK SHA-256</span><strong><code>{m.sha256}</code></strong></li>
            <li><span>Signing Identity</span><strong><code>{m.signingIdentity}</code></strong></li>
          </ul>
        </section>
      ))}
    </div>
  );
}

export default function AdminReleasesPage() {
  return (
    <AdminShell
      title="App Releases"
      subtitle="Verify published Beta and Stable Android APK manifests and checksums.">
      {(session) => <ReleasesContent session={session} />}
    </AdminShell>
  );
}
