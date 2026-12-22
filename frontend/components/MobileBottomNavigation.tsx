'use client';

import { memo } from 'react';
import { WORKSPACE_NAV_ITEMS, type MainWorkspaceTabId } from '../lib/client/mobile_navigation';

export const MobileBottomNavigation = memo(function MobileBottomNavigation({
  active,
  onChange,
  hiddenTabs = [],
}: {
  active: MainWorkspaceTabId;
  onChange: (next: MainWorkspaceTabId) => void;
  hiddenTabs?: readonly MainWorkspaceTabId[];
}) {
  return (
    <nav className="at-mobile-dock" aria-label="Mobile bottom navigation">
      <div className="at-mobile-dock-inner">
        {WORKSPACE_NAV_ITEMS.filter((item) => !hiddenTabs.includes(item.id)).map((item) => {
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
});
