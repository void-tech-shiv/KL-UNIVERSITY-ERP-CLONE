'use client';

import { memo, useEffect, useRef, useState } from 'react';
import { Bell, CalendarDays, Moon, RefreshCw, Search, Sun } from 'lucide-react';
import type { Course } from '../lib/calculator';
import type { AppNotificationItem } from '../lib/notifications';
import type { MainWorkspaceTabId } from '../lib/client/mobile_navigation';
import { NotificationCenter } from './NotificationCenter';
import { useTheme } from './ThemeProvider';
import { CommandPalette } from './ui/CommandPalette';

export type WorkspaceTab = MainWorkspaceTabId;

export const TopNavbar = memo(function TopNavbar({
  activeTitle = 'Overview',
  breadcrumb,
  sessionLabel,
  lastUpdatedLabel,
  courses,
  hiddenTabs = [],
  busy,
  onNavigate,
  onRefresh,
  onSelectCourse,
  notifications = [],
  unreadNotifications = 0,
  notificationsEnabled = true,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onDeleteNotification,
  onClearNotifications,
}: {
  activeTitle?: string;
  breadcrumb?: string;
  sessionLabel?: string;
  lastUpdatedLabel?: string;
  displayName?: string;
  photoUrl?: string | null;
  studentId?: string;
  courses: readonly Course[];
  hiddenTabs?: readonly WorkspaceTab[];
  busy: boolean;
  onNavigate: (tab: WorkspaceTab) => void;
  onRefresh?: () => void;
  onSelectCourse?: (code: string) => void;
  notifications?: readonly AppNotificationItem[];
  unreadNotifications?: number;
  notificationsEnabled?: boolean;
  onMarkNotificationRead?: (id: string) => void;
  onMarkAllNotificationsRead?: () => void;
  onDeleteNotification?: (id: string) => void;
  onClearNotifications?: () => void;
}) {
  const { resolved, toggle } = useTheme();
  const [cmdOpen, setCmdOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setNotifOpen(false);
      }
    };
    const onCloseDropdown = () => {
      setCmdOpen(false);
      setNotifOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setNotifOpen(false);
        setCmdOpen((prev) => !prev);
      } else if (event.key === 'Escape') {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('attendly:close-dropdown', onCloseDropdown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('attendly:close-dropdown', onCloseDropdown);
    };
  }, []);

  return (
    <>
      <header className="at-topbar">
        <div className="at-topbar-title-area">
          <span className="at-topbar-page-title">{activeTitle}</span>
          {breadcrumb && <span className="at-topbar-breadcrumb">/ {breadcrumb}</span>}
        </div>

        <div className="at-topbar-right">
          {lastUpdatedLabel && (
            <span className="at-topbar-sync-meta" title="Last data synchronization">
              {lastUpdatedLabel}
            </span>
          )}

          {sessionLabel && (
            <button
              type="button"
              className="at-topbar-session-pill"
              onClick={() => onNavigate('settings')}
              title="Change current academic session in Settings">
              <CalendarDays size={13} aria-hidden="true" />
              <span>{sessionLabel}</span>
            </button>
          )}

          <button
            type="button"
            className="at-topbar-cmd-trigger"
            onClick={() => {
              setNotifOpen(false);
              setCmdOpen(true);
            }}
            aria-label="Open quick command palette (Ctrl+K)"
            title="Search sections & subjects (Ctrl+K)">
            <span className="at-topbar-cmd-left">
              <Search size={14} aria-hidden="true" />
              <span className="at-topbar-cmd-label">Search…</span>
            </span>
            <kbd className="at-kbd">Ctrl K</kbd>
          </button>

          {onRefresh && (
            <button
              type="button"
              className="at-top-icon-btn"
              onClick={onRefresh}
              disabled={busy}
              aria-label="Refresh dashboard data"
              title="Refresh data">
              <RefreshCw size={15} className={busy ? 'at-spin-icon' : ''} />
            </button>
          )}

          <div
            className="at-notif-anchor"
            ref={notifRef}
            data-dropdown-open={notifOpen ? 'true' : 'false'}>
            <button
              type="button"
              className={'at-top-icon-btn at-notif-bell-btn ' + (notifOpen ? 'is-open' : '')}
              onClick={() => {
                setCmdOpen(false);
                setNotifOpen((prev) => !prev);
              }}
              aria-label={
                unreadNotifications > 0
                  ? `Notifications (${unreadNotifications} unread)`
                  : 'Notifications'
              }
              aria-expanded={notifOpen}
              title="Notifications">
              <Bell size={15} />
              {unreadNotifications > 0 && (
                <span className="at-notif-badge" aria-hidden="true">
                  {unreadNotifications > 9 ? '9+' : unreadNotifications}
                </span>
              )}
            </button>

            <NotificationCenter
              open={notifOpen}
              notifications={notifications}
              unreadCount={unreadNotifications}
              masterEnabled={notificationsEnabled}
              onClose={() => setNotifOpen(false)}
              onMarkRead={(id) => onMarkNotificationRead?.(id)}
              onMarkAllRead={() => onMarkAllNotificationsRead?.()}
              onDelete={(id) => onDeleteNotification?.(id)}
              onClearAll={() => onClearNotifications?.()}
              onOpenSettings={() => onNavigate('settings')}
              onNavigateTarget={onNavigate}
            />
          </div>

          <button
            type="button"
            className={'at-top-icon-btn'}
            role="switch"
            aria-checked={resolved === 'dark'}
            aria-label={resolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            onClick={toggle}>
            {resolved === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </header>

      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        courses={courses}
        hiddenTabs={hiddenTabs}
        onNavigate={onNavigate}
        onSelectCourse={onSelectCourse}
        onRefresh={onRefresh}
      />
    </>
  );
});
