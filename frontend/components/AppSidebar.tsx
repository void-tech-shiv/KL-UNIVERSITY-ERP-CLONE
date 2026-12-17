'use client';

import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight, GraduationCap, LogOut } from 'lucide-react';

export function AppSidebarHeader({
  collapsed,
  onToggleCollapse,
  displayName,
  studentId,
  termLabel,
}: {
  collapsed: boolean;
  onToggleCollapse: () => void;
  displayName: string;
  studentId: string;
  termLabel: string;
}) {
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('') || studentId.slice(-2);

  return (
    <div className="at-sidebar-top">
      <div className="at-sidebar-brand-row">
        <div className="at-sidebar-logo">
          <span className="at-sidebar-logo-mark">
            <GraduationCap size={19} strokeWidth={2.2} />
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

      <div className={'at-sidebar-profile ' + (collapsed ? 'is-collapsed' : '')}>
        <div className="at-sidebar-avatar" aria-hidden="true">
          {initials}
        </div>
        {!collapsed && (
          <div className="at-sidebar-profile-meta">
            <strong>{displayName}</strong>
            <span>ID ••••{studentId.slice(-4)}</span>
            <small>{termLabel}</small>
          </div>
        )}
      </div>
    </div>
  );
}

export function AppSidebarFooter({
  collapsed,
  loggingOut,
  onLogout,
}: {
  collapsed: boolean;
  loggingOut: boolean;
  onLogout: () => void;
}) {
  return (
    <div className="at-sidebar-bottom">
      <button
        type="button"
        className="at-sidebar-logout"
        onClick={onLogout}
        disabled={loggingOut}
        aria-label="Logout"
        title="Logout">
        <LogOut size={18} aria-hidden="true" />
        {!collapsed && <span>{loggingOut ? 'Signing out…' : 'Logout'}</span>}
      </button>
    </div>
  );
}

export function AppSidebar({
  collapsed,
  onToggleCollapse,
  displayName,
  studentId,
  termLabel,
  loggingOut,
  onLogout,
  children,
}: {
  collapsed: boolean;
  onToggleCollapse: () => void;
  displayName: string;
  studentId: string;
  termLabel: string;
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
        studentId={studentId}
        termLabel={termLabel}
      />
      {children}
      <AppSidebarFooter
        collapsed={collapsed}
        loggingOut={loggingOut}
        onLogout={onLogout}
      />
    </aside>
  );
}
