'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen, CalendarDays, Clock3, GraduationCap, LayoutDashboard,
  Moon, RefreshCw, Search, Settings2, Sun, UserRound, Wallet, X,
} from 'lucide-react';
import type { Course } from '../lib/calculator';
import { AvatarMedia } from './profile/ProfileAvatar';
import { useTheme } from './ThemeProvider';

export type WorkspaceTab =
  | 'overview'
  | 'attendance'
  | 'cgpa'
  | 'seating'
  | 'timetable'
  | 'profile'
  | 'payments'
  | 'settings';

const SECTION_LINKS: Array<{ id: WorkspaceTab; label: string; hint: string }> = [
  { id: 'overview', label: 'Overview', hint: 'Dashboard summary & today' },
  { id: 'attendance', label: 'Attendance', hint: 'LTPS counts & target planner' },
  { id: 'cgpa', label: 'CGPA', hint: 'Grades & credit progress' },
  { id: 'seating', label: 'Exam Seating', hint: 'Exam dates, slots & rooms' },
  { id: 'timetable', label: 'Timetable', hint: 'Weekly schedule & rooms' },
  { id: 'profile', label: 'Profile', hint: 'Student details, discipline & courses' },
  { id: 'payments', label: 'Fee Payments', hint: 'Fee orders, status & receipts' },
  { id: 'settings', label: 'Settings', hint: 'Profile, semester & theme' },
];

export function TopNavbar({
  greeting,
  dateLabel,
  displayName,
  photoUrl,
  studentId,
  courses,
  busy,
  onNavigate,
  onRefresh,
  onSelectCourse,
}: {
  greeting: string;
  dateLabel: string;
  displayName: string;
  photoUrl?: string | null;
  studentId: string;
  courses: readonly Course[];
  busy: boolean;
  onNavigate: (tab: WorkspaceTab) => void;
  onRefresh?: () => void;
  onSelectCourse?: (code: string) => void;
}) {
  const { resolved, toggle } = useTheme();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const results = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return { sections: SECTION_LINKS.slice(0, 4), courses: [] as Course[] };
    const sections = SECTION_LINKS.filter(
      (s) => s.label.toLowerCase().includes(term) || s.hint.toLowerCase().includes(term),
    );
    const matchingCourses = courses
      .filter(
        (c) => c.name.toLowerCase().includes(term) || c.code.toLowerCase().includes(term),
      )
      .slice(0, 6);
    return { sections, courses: matchingCourses };
  }, [query, courses]);

  return (
    <header className="at-topbar">
      <div className="at-topbar-left">
        <div className="at-topbar-greeting">
          <strong>{greeting}</strong>
          <span>{dateLabel}</span>
        </div>
      </div>

      <div className="at-topbar-right">
        <div className="at-quick-search" ref={searchRef}>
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
                  {results.sections.map((section) => (
                    <button
                      key={section.id}
                      type="button"
                      className="at-quick-search-item"
                      onClick={() => {
                        onNavigate(section.id);
                        setOpen(false);
                        setQuery('');
                      }}>
                      {section.id === 'overview' && <LayoutDashboard size={15} />}
                      {section.id === 'attendance' && <BookOpen size={15} />}
                      {section.id === 'cgpa' && <GraduationCap size={15} />}
                      {section.id === 'seating' && <CalendarDays size={15} />}
                      {section.id === 'timetable' && <Clock3 size={15} />}
                      {section.id === 'profile' && <UserRound size={15} />}
                      {section.id === 'payments' && <Wallet size={15} />}
                      {section.id === 'settings' && <Settings2 size={15} />}
                      <div>
                        <strong>{section.label}</strong>
                        <small>{section.hint}</small>
                      </div>
                    </button>
                  ))}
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
}
