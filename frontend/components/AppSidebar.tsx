'use client';

import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Download,
  GraduationCap,
  LogOut,
  Settings2,
  UserRound,
} from 'lucide-react';
import { AvatarMedia } from './profile/ProfileAvatar';

export const AppSidebarHeader = memo(function AppSidebarHeader({
  collapsed,
  onToggleCollapse,
}: {
  collapsed: boolean;
  onToggleCollapse: () => void;
  displayName?: string;
  photoUrl?: string | null;
  studentId?: string;
  termLabel?: string;
}) {
  return (
    <div className="at-sidebar-top">
      <div className="at-sidebar-brand-row">
        <div className="at-sidebar-logo">
          <span className="at-sidebar-logo-mark">
            <GraduationCap size={18} strokeWidth={2.2} />
          </span>
          {!collapsed && (
            <span className="at-sidebar-logo-text">
              KLAttendly<span>.</span>
            </span>
          )}
        </div>
        <button
          type="button"
          className="at-sidebar-collapse-btn"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={onToggleCollapse}>
          {collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
        </button>
      </div>
    </div>
  );
});

export const AppSidebarFooter = memo(function AppSidebarFooter({
  collapsed,
  displayName = 'Student',
  photoUrl,
  studentId = '',
  settingsActive = false,
  profileActive = false,
  showAppDownload = false,
  loggingOut,
  onOpenSettings,
  onOpenProfile,
  onLogout,
}: {
  collapsed: boolean;
  displayName?: string;
  photoUrl?: string | null;
  studentId?: string;
  settingsActive?: boolean;
  profileActive?: boolean;
  showAppDownload?: boolean;
  loggingOut: boolean;
  onOpenSettings?: () => void;
  onOpenProfile?: () => void;
  onLogout: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  return (
    <div className="at-sidebar-bottom" ref={menuRef}>
      {onOpenSettings && (
        <button
          type="button"
          className={'at-nav-item ' + (settingsActive ? 'active' : '')}
          aria-current={settingsActive ? 'page' : undefined}
          title="Settings"
          onClick={() => {
            setMenuOpen(false);
            onOpenSettings();
          }}>
          <Settings2 size={17} />
          {!collapsed && <span>Settings</span>}
        </button>
      )}

      {showAppDownload && (
        <a
          className="at-sidebar-download-pill"
          data-attendly-download="beta"
          href="/downloads/beta/KLAttendly-beta.apk"
          download="KLAttendly-beta.apk"
          title="Download Latest Beta Android APK">
          <span className="at-sidebar-download-left">
            <Download size={15} aria-hidden="true" />
            {!collapsed && <span>Android App</span>}
          </span>
          {!collapsed && <span className="at-beta-badge">BETA</span>}
        </a>
      )}

      <button
        type="button"
        className={'at-sidebar-user-btn ' + (profileActive ? 'is-active' : '')}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        title={`${displayName} · ID ••••${studentId.slice(-4)}`}
        onClick={() => setMenuOpen((prev) => !prev)}>
        <span
          className="at-sidebar-user-avatar"
          aria-label={displayName ? `${displayName} avatar` : 'Student avatar'}>
          <AvatarMedia
            photoUrl={photoUrl}
            displayName={displayName}
            universityId={studentId}
            alt={displayName ? `${displayName} profile photo` : 'Student profile photo'}
            imgClassName="at-avatar-img"
            fallbackClassName=""
          />
        </span>
        {!collapsed && (
          <>
            <span className="at-sidebar-user-meta">
              <strong>{displayName}</strong>
              <span>••••{studentId.slice(-4)}</span>
            </span>
            <ChevronsUpDown size={14} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
          </>
        )}
      </button>

      {menuOpen && (
        <div className="at-sidebar-account-menu" role="menu" aria-label="Account actions">
          {onOpenProfile && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onOpenProfile();
              }}>
              <UserRound size={15} aria-hidden="true" />
              <span>View profile</span>
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className="is-danger"
            disabled={loggingOut}
            onClick={() => {
              setMenuOpen(false);
              onLogout();
            }}>
            <LogOut size={15} aria-hidden="true" />
            <span>{loggingOut ? 'Signing out…' : 'Sign out'}</span>
          </button>
        </div>
      )}
    </div>
  );
});

export function AppSidebar({
  collapsed,
  onToggleCollapse,
  displayName,
  photoUrl,
  studentId,
  loggingOut,
  onLogout,
  children,
}: {
  collapsed: boolean;
  onToggleCollapse: () => void;
  displayName: string;
  photoUrl?: string | null;
  studentId: string;
  termLabel?: string;
  loggingOut: boolean;
  onLogout: () => void;
  children: ReactNode;
}) {
  return (
    <aside className={'at-sidebar ' + (collapsed ? 'is-collapsed' : '')}>
      <AppSidebarHeader
        collapsed={collapsed}
        onToggleCollapse={onToggleCollapse}
        displayName={displayName}
        photoUrl={photoUrl}
        studentId={studentId}
      />
      {children}
      <AppSidebarFooter
        collapsed={collapsed}
        displayName={displayName}
        photoUrl={photoUrl}
        studentId={studentId}
        loggingOut={loggingOut}
        onLogout={onLogout}
      />
    </aside>
  );
}
