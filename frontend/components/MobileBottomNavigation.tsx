'use client';

import { memo, useEffect, useState } from 'react';
import { Download, MoreHorizontal, X } from 'lucide-react';
import {
  PRIMARY_MOBILE_DOCK_TABS,
  WORKSPACE_NAV_ITEMS,
} from '../lib/client/mobile_navigation';
import type { WorkspaceTab } from './TopNavbar';

const SHORT_DOCK_LABELS: Partial<Record<WorkspaceTab, string>> = {
  overview: 'Home',
  timetable: 'Timetable',
  attendance: 'Attendance',
  'bunk-planner': 'Planner',
  internals: 'Marks',
};

export const MobileBottomNavigation = memo(function MobileBottomNavigation({
  active,
  onChange,
  hiddenTabs = [],
  showAppDownload = false,
}: {
  active: WorkspaceTab;
  onChange: (next: WorkspaceTab) => void;
  hiddenTabs?: readonly WorkspaceTab[];
  showAppDownload?: boolean;
}) {
  const [moreOpen, setMoreOpen] = useState(false);

  const visibleDock = WORKSPACE_NAV_ITEMS.filter(
    (item) => PRIMARY_MOBILE_DOCK_TABS.includes(item.id) && !hiddenTabs.includes(item.id),
  );
  const moreItems = WORKSPACE_NAV_ITEMS.filter(
    (item) => !PRIMARY_MOBILE_DOCK_TABS.includes(item.id) && !hiddenTabs.includes(item.id),
  );
  const isMoreActive = moreItems.some((item) => item.id === active);

  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moreOpen]);

  return (
    <>
      <nav className="at-mobile-dock" aria-label="Mobile primary navigation">
        <div className="at-mobile-dock-inner">
          {visibleDock.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            const shortLabel = SHORT_DOCK_LABELS[item.id] || item.label;
            return (
              <button
                key={item.id}
                type="button"
                className={'at-mobile-dock-btn ' + (isActive ? 'is-active' : '')}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  setMoreOpen(false);
                  onChange(item.id);
                }}>
                <Icon size={18} strokeWidth={isActive ? 2.2 : 1.8} />
                <span className="at-mobile-dock-label">{shortLabel}</span>
              </button>
            );
          })}

          <button
            type="button"
            className={'at-mobile-dock-btn ' + (isMoreActive || moreOpen ? 'is-active' : '')}
            aria-label="More destinations"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((prev) => !prev)}>
            <MoreHorizontal size={18} strokeWidth={isMoreActive ? 2.2 : 1.8} />
            <span className="at-mobile-dock-label">More</span>
          </button>
        </div>
      </nav>

      {moreOpen && (
        <div
          className="at-more-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="More sections"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoreOpen(false);
          }}>
          <div className="at-more-sheet">
            <div className="at-more-sheet-head">
              <strong>More destinations</strong>
              <button
                type="button"
                className="at-icon-button"
                aria-label="Close more menu"
                onClick={() => setMoreOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="at-more-sheet-grid">
              {moreItems.map((item) => {
                const Icon = item.icon;
                const isSelected = active === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={'at-more-sheet-item ' + (isSelected ? 'is-active' : '')}
                    onClick={() => {
                      setMoreOpen(false);
                      onChange(item.id);
                    }}>
                    <Icon size={18} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                    <div>
                      <strong>{item.label}</strong>
                      <small>{item.hint}</small>
                    </div>
                  </button>
                );
              })}

              {showAppDownload && (
                <a
                  className="at-more-sheet-item"
                  href="/downloads/beta/KLAttendly-beta.apk"
                  download="KLAttendly-beta.apk"
                  onClick={() => setMoreOpen(false)}>
                  <Download size={18} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                  <div>
                    <strong>Download Latest Beta</strong>
                    <small>Native Android APK</small>
                  </div>
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
});
