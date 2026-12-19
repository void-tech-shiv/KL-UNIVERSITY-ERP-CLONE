'use client';

import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BarChart3,
  Bell,
  FileClock,
  GraduationCap,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Megaphone,
  PackageCheck,
  ShieldCheck,
  SlidersHorizontal,
  Users,
} from 'lucide-react';

export type AdminSessionClientState = {
  loading: boolean;
  configured: boolean;
  authenticated: boolean;
  phase: 'unconfigured' | 'unauthenticated' | 'mfa_pending' | 'authenticated';
  adminId: string;
  email: string;
  csrfToken: string;
};

const ADMIN_NAV = [
  { href: '/admin', label: 'Overview', Icon: LayoutDashboard },
  { href: '/admin/users', label: 'Users', Icon: Users },
  { href: '/admin/advertisements', label: 'Advertisements', Icon: Megaphone },
  { href: '/admin/notifications', label: 'Notifications', Icon: Bell },
  { href: '/admin/analytics', label: 'Analytics', Icon: BarChart3 },
  { href: '/admin/features', label: 'Feature Management', Icon: SlidersHorizontal },
  { href: '/admin/releases', label: 'App Releases', Icon: PackageCheck },
  { href: '/admin/audit-logs', label: 'Audit Logs', Icon: FileClock },
] as const;

export function AdminShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: (session: AdminSessionClientState) => ReactNode;
}) {
  const pathname = usePathname();
  const [session, setSession] = useState<AdminSessionClientState>({
    loading: true,
    configured: true,
    authenticated: false,
    phase: 'unauthenticated',
    adminId: '',
    email: '',
    csrfToken: '',
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [authError, setAuthError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadSession = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/auth/session', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const json = (await res.json()) as Partial<AdminSessionClientState>;
      setSession({
        loading: false,
        configured: json.configured !== false,
        authenticated: Boolean(json.authenticated),
        phase: json.phase || 'unauthenticated',
        adminId: json.adminId || '',
        email: json.email || '',
        csrfToken: json.csrfToken || '',
      });
    } catch {
      setSession((prev) => ({ ...prev, loading: false }));
    }
  }, []);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  async function submitPassword(e: FormEvent) {
    e.preventDefault();
    setAuthError('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setAuthError(json.error || 'Authentication failed.');
      } else {
        setPassword('');
        await loadSession();
      }
    } catch {
      setAuthError('Network error during administrator login.');
    } finally {
      setSubmitting(false);
    }
  }

  async function submitMfa(e: FormEvent) {
    e.preventDefault();
    setAuthError('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/auth/verify-mfa', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: mfaCode }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setAuthError(json.error || 'Invalid MFA code.');
      } else {
        setMfaCode('');
        await loadSession();
      }
    } catch {
      setAuthError('Network error during MFA verification.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLogout() {
    await fetch('/api/admin/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-Attendly-Admin-CSRF': session.csrfToken },
    }).catch(() => {});
    await loadSession();
  }

  if (session.loading) {
    return (
      <div className="at-checking">
        <div className="at-checking-card">
          <span className="at-spinner" />
          <p>Checking administrator session…</p>
        </div>
      </div>
    );
  }

  if (!session.configured) {
    return (
      <div className="at-admin-auth-wrap">
        <div className="at-panel at-admin-auth-card">
          <div className="at-admin-brand">
            <GraduationCap size={22} />
            <strong>KLAttendly Admin</strong>
          </div>
          <h1>Admin Auth Not Configured</h1>
          <p>
            Configure <code>ADMIN_SESSION_SECRET</code> and <code>ADMIN_ACCOUNTS_JSON</code>{' '}
            in Cloudflare Worker Secrets or server environment variables. Public administrator
            registration and hardcoded credentials are permanently disabled.
          </p>
        </div>
      </div>
    );
  }

  if (!session.authenticated) {
    return (
      <div className="at-admin-auth-wrap">
        <div className="at-panel at-admin-auth-card">
          <div className="at-admin-brand">
            <ShieldCheck size={22} />
            <strong>KLAttendly Admin Control Panel</strong>
          </div>
          {session.phase === 'mfa_pending' ? (
            <form onSubmit={submitMfa} className="at-admin-form">
              <h1>Two-Factor Verification</h1>
              <p>Enter the 6-digit TOTP authenticator code for {session.email}.</p>
              {authError && <div className="at-message at-message-error">{authError}</div>}
              <label>
                Authenticator Code
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="6-digit code"
                  autoFocus
                />
              </label>
              <button type="submit" className="at-btn at-btn-primary" disabled={submitting}>
                <LockKeyhole size={15} /> {submitting ? 'Verifying…' : 'Verify MFA'}
              </button>
            </form>
          ) : (
            <form onSubmit={submitPassword} className="at-admin-form">
              <h1>Administrator Sign In</h1>
              <p>Separate MFA-protected access for cloud configuration and operations.</p>
              {authError && <div className="at-message at-message-error">{authError}</div>}
              <label>
                Admin Email
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ops@domain.example"
                  autoFocus
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter admin password"
                />
              </label>
              <button type="submit" className="at-btn at-btn-primary" disabled={submitting}>
                <LockKeyhole size={15} /> {submitting ? 'Signing in…' : 'Continue to MFA'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="at-app">
      <div className="at-sidebar-shell">
        <aside className="at-sidebar">
          <div className="at-sidebar-top">
            <div className="at-sidebar-logo">
              <span className="at-sidebar-logo-mark">
                <ShieldCheck size={18} />
              </span>
              <span className="at-sidebar-logo-text">
                Admin<span>.</span>
              </span>
            </div>
            <div className="at-sidebar-profile">
              <div className="at-sidebar-profile-meta">
                <strong>{session.adminId}</strong>
                <span>{session.email}</span>
                <small>MFA Verified</small>
              </div>
            </div>
          </div>
          <nav className="at-side-nav" aria-label="Admin navigation">
            <div className="at-nav-group">
              <span className="at-nav-group-label">CONTROL PANEL</span>
              {ADMIN_NAV.map(({ href, label, Icon }) => {
                const active = pathname === href;
                return (
                  <Link
                    key={href}
                    href={href}
                    className={'at-nav-item ' + (active ? 'active' : '')}>
                    <Icon size={17} />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </div>
          </nav>
          <div className="at-sidebar-bottom">
            <button
              type="button"
              className="at-sidebar-logout"
              onClick={() => void handleLogout()}>
              <LogOut size={17} />
              <span>Logout Admin</span>
            </button>
          </div>
        </aside>
      </div>

      <div className="at-app-main">
        <header className="at-admin-topbar">
          <div>
            <h1>{title}</h1>
            <p>{subtitle}</p>
          </div>
          <Link href="/" className="at-btn at-btn-outline">
            Student App
          </Link>
        </header>
        <main className="at-workspace">{children(session)}</main>
      </div>
    </div>
  );
}
