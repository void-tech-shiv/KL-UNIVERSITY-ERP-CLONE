'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell, BookOpen, Moon, RefreshCw, Search, Sun, X,
} from 'lucide-react';
import type { Course } from '../lib/calculator';
import type { AppNotificationItem } from '../lib/notifications';
import {
  WORKSPACE_NAV_ITEMS,
  type MainWorkspaceTabId,
} from '../lib/client/mobile_navigation';
import { useDebouncedValue } from '../lib/client/use_debounced_value';
import { useVisibleMinuteClock } from '../lib/client/use_visible_clock';
import { NotificationCenter } from './NotificationCenter';
import { AvatarMedia } from './profile/ProfileAvatar';
import { useTheme } from './ThemeProvider';

export type WorkspaceTab = MainWorkspaceTabId;

function greetingForHour(hour: number): string {
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

const TopGreetingClock = memo(function TopGreetingClock({
  studentId,
  greetingName,
  fallbackGreeting,
  fallbackDate,
}: {
  studentId: string;
  greetingName?: string;
  fallbackGreeting?: string;
  fallbackDate?: string;
}) {
  const clock = useVisibleMinuteClock(studentId);
  const greeting = greetingName
    ? `${clock ? greetingForHour(clock.getHours()) : 'Welcome back'}, ${greetingName}!`
    : fallbackGreeting || 'Welcome back!';
  const dateLabel = clock
    ? new Intl.DateTimeFormat('en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(clock)
    : fallbackDate || 'Academic Workspace';

  return (
    <div className="at-topbar-greeting">
      <strong>{greeting}</strong>
      <span>{dateLabel}</span>
    </div>
  );
});

export const TopNavbar = memo(function TopNavbar({
  greeting,
  greetingName,
  dateLabel,
  displayName,
  photoUrl,
  studentId,
  courses,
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
  greeting?: string;
  greetingName?: string;
  dateLabel?: string;
  displayName: string;
  photoUrl?: string | null;
  studentId: string;
  courses: readonly Course[];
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
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 150);
  const [open, setOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement | null>(null);
  const notifRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setNotifOpen(false);
      }
    };
    const onCloseDropdown = () => {
      setOpen(false);
      setNotifOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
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

  const results = useMemo(() => {
    const term = debouncedQuery.trim().toLowerCase();
    if (!term) return { sections: WORKSPACE_NAV_ITEMS.slice(0, 4), courses: [] as Course[] };
    const sections = WORKSPACE_NAV_ITEMS.filter(
      (s) => s.label.toLowerCase().includes(term) || s.hint.toLowerCase().includes(term),
    );
    const matchingCourses = courses
      .filter(
        (c) => c.name.toLowerCase().includes(term) || c.code.toLowerCase().includes(term),
      )
      .slice(0, 6);
    return { sections, courses: matchingCourses };
  }, [debouncedQuery, courses]);

  return (
    <header className="at-topbar">
      <div className="at-topbar-left">
        <TopGreetingClock
          studentId={studentId}
          greetingName={greetingName}
          fallbackGreeting={greeting}
          fallbackDate={dateLabel}
        />
      </div>

      <div className="at-topbar-right">
        <div
          className="at-quick-search"
          ref={searchRef}
          data-dropdown-open={open ? 'true' : 'false'}>
          <Search size={15} className="at-quick-search-icon" aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder="Search subjects or tabs..."
            aria-label="Quick search courses and sections"
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setOpen(false);
                setQuery('');
              }
            }}
          />
          {query && (
            <button
              type="button"
              className="at-quick-search-clear"
              aria-label="Clear search"
              onClick={() => setQuery('')}>
              <X size={14} />
            </button>
          )}
          {open && (
            <div className="at-quick-search-menu" role="listbox" aria-label="Search suggestions">
              {results.sections.length === 0 && results.courses.length === 0 && (
                <div className="at-quick-search-empty">No matching sections or loaded subjects.</div>
              )}
              {results.sections.length > 0 && (
                <div className="at-quick-search-group">
                  <span>Sections</span>
                  {results.sections.map((section) => {
                    const SectionIcon = section.icon;
                    return (
                      <button
                        key={section.id}
                        type="button"
                        className="at-quick-search-item"
                        onClick={() => {
                          onNavigate(section.id);
                          setOpen(false);
                          setQuery('');
                        }}>
                        <SectionIcon size={15} />
                        <div>
                          <strong>{section.label}</strong>
                          <small>{section.hint}</small>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
              {results.courses.length > 0 && (
                <div className="at-quick-search-group">
                  <span>Synced subjects</span>
                  {results.courses.map((course) => (
                    <button
                      key={course.code}
                      type="button"
                      className="at-quick-search-item"
                      onClick={() => {
                        if (onSelectCourse) onSelectCourse(course.code);
                        else onNavigate('attendance');
                        setOpen(false);
                        setQuery('');
                      }}>
                      <BookOpen size={15} />
                      <div>
                        <strong>{course.name}</strong>
                        <small>{course.code} · View attendance details</small>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {onRefresh && (
          <button
            type="button"
            className="at-top-icon-btn"
            onClick={onRefresh}
            disabled={busy}
            aria-label="Refresh dashboard data"
            title="Refresh data">
            <RefreshCw size={16} className={busy ? 'at-spin-icon' : ''} />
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
              setOpen(false);
              setNotifOpen((prev) => !prev);
            }}
            aria-label={
              unreadNotifications > 0
                ? `Notifications (${unreadNotifications} unread)`
                : 'Notifications'
            }
            aria-expanded={notifOpen}
            title="Notifications">
            <Bell size={16} />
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
          className={'at-theme-switch ' + (resolved === 'dark' ? 'is-dark' : '')}
          role="switch"
          aria-checked={resolved === 'dark'}
          aria-label={resolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title={resolved === 'dark' ? 'Dark mode active' : 'Light mode active'}
          onClick={toggle}>
          <span className="at-theme-switch-track">
            <Sun size={12} aria-hidden="true" />
            <Moon size={12} aria-hidden="true" />
          </span>
          <span className="at-theme-switch-thumb" aria-hidden="true">
            {resolved === 'dark' ? <Moon size={12} /> : <Sun size={12} />}
          </span>
        </button>

        <button
          type="button"
          className="at-top-avatar"
          onClick={() => onNavigate('profile')}
          title={`${displayName} · Student ••••${studentId.slice(-4)} · Open Student Profile`}
          aria-label="Open student profile">
          <AvatarMedia
            photoUrl={photoUrl}
            displayName={displayName}
            universityId={studentId}
            alt={displayName ? `${displayName} profile photo` : 'Student profile photo'}
            imgClassName="at-avatar-img"
            fallbackClassName=""
          />
        </button>
      </div>
    </header>
  );
});
