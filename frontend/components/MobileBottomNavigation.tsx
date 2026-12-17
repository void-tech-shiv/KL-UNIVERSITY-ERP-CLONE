'use client';

import {
  BookOpen, CalendarDays, Clock3, GraduationCap, LayoutDashboard, Settings2, UserRound, Wallet,
} from 'lucide-react';
import type { WorkspaceTab } from './TopNavbar';

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'attendance', label: 'Attendance', icon: BookOpen },
  { id: 'cgpa', label: 'CGPA', icon: GraduationCap },
  { id: 'seating', label: 'Exam Seating', icon: CalendarDays },
  { id: 'timetable', label: 'Timetable', icon: Clock3 },
  { id: 'profile', label: 'Profile', icon: UserRound },
  { id: 'payments', label: 'Fee Payments', icon: Wallet },
  { id: 'settings', label: 'Settings', icon: Settings2 },
];

export function MobileBottomNavigation({
  active,
  onChange,
}: {
  active: WorkspaceTab;
  onChange: (next: WorkspaceTab) => void;
}) {
  return (
    <nav className="at-mobile-dock" aria-label="Mobile bottom navigation">
      <div className="at-mobile-dock-inner">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={'at-mobile-dock-btn ' + (isActive ? 'is-active' : '')}
              aria-current={isActive ? 'page' : undefined}
              aria-label={item.label}
              title={item.label}
              onClick={() => onChange(item.id)}>
              <Icon size={19} strokeWidth={isActive ? 2.25 : 1.9} aria-hidden="true" />
              <span className="at-mobile-dock-label">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
