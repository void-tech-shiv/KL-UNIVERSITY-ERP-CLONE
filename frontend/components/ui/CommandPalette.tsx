'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Command,
  Moon,
  RefreshCw,
  Search,
  Settings2,
  Sun,
  UserRound,
  X,
} from 'lucide-react';
import type { Course } from '../../lib/calculator';
import {
  WORKSPACE_NAV_ITEMS,
  type MainWorkspaceTabId,
} from '../../lib/client/mobile_navigation';
import { useTheme } from '../ThemeProvider';

type CommandEntry = {
  id: string;
  group: 'Navigation' | 'Subjects' | 'Actions';
  label: string;
  hint: string;
  icon: typeof BookOpen;
  onSelect: () => void;
};

export function CommandPalette({
  open,
  onClose,
  courses,
  hiddenTabs = [],
  onNavigate,
  onSelectCourse,
  onRefresh,
}: {
  open: boolean;
  onClose: () => void;
  courses: readonly Course[];
  hiddenTabs?: readonly MainWorkspaceTabId[];
  onNavigate: (tab: MainWorkspaceTabId) => void;
  onSelectCourse?: (code: string) => void;
  onRefresh?: () => void;
}) {
  const { resolved, toggle } = useTheme();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIdx(0);
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  const entries = useMemo<CommandEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const visibleNav = WORKSPACE_NAV_ITEMS.filter((item) => !hiddenTabs.includes(item.id));
    const navEntries: CommandEntry[] = visibleNav
      .filter(
        (item) =>
          !q ||
          item.label.toLowerCase().includes(q) ||
          item.hint.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q),
      )
      .map((item) => ({
        id: `nav:${item.id}`,
        group: 'Navigation',
        label: item.label,
        hint: item.hint,
        icon: item.icon,
        onSelect: () => {
          onNavigate(item.id);
          onClose();
        },
      }));

    const courseEntries: CommandEntry[] = (q
      ? courses.filter(
          (c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q),
        )
      : courses.slice(0, 4)
    )
      .slice(0, 6)
      .map((c) => ({
        id: `course:${c.code}`,
        group: 'Subjects',
        label: c.name,
        hint: `${c.code} · View attendance breakdown`,
        icon: BookOpen,
        onSelect: () => {
          if (onSelectCourse) onSelectCourse(c.code);
          else onNavigate('attendance');
          onClose();
        },
      }));

    const actionCandidates: CommandEntry[] = [
      ...(onRefresh
        ? [
            {
              id: 'action:refresh',
              group: 'Actions' as const,
              label: 'Refresh current workspace data',
              hint: 'Sync latest updates',
              icon: RefreshCw,
              onSelect: () => {
                onRefresh();
                onClose();
              },
            },
          ]
        : []),
      {
        id: 'action:theme',
        group: 'Actions' as const,
        label: resolved === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme',
        hint: 'Toggle workspace appearance',
        icon: resolved === 'dark' ? Sun : Moon,
        onSelect: () => {
          toggle();
          onClose();
        },
      },
      {
        id: 'action:profile',
        group: 'Actions' as const,
        label: 'Open Student Profile',
        hint: 'Personal info, discipline & courses',
        icon: UserRound,
        onSelect: () => {
          onNavigate('profile');
          onClose();
        },
      },
      {
        id: 'action:settings',
        group: 'Actions' as const,
        label: 'Open Settings',
        hint: 'Academic session, attendance target & preferences',
        icon: Settings2,
        onSelect: () => {
          onNavigate('settings');
          onClose();
        },
      },
    ];
    const actionEntries = actionCandidates.filter(
      (item) =>
        !q || item.label.toLowerCase().includes(q) || item.hint.toLowerCase().includes(q),
    );

    return [...navEntries, ...courseEntries, ...actionEntries];
  }, [query, hiddenTabs, courses, onNavigate, onSelectCourse, onRefresh, resolved, toggle, onClose]);

  useEffect(() => {
    setActiveIdx((i) => Math.min(i, Math.max(0, entries.length - 1)));
  }, [entries.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => (entries.length ? (i + 1) % entries.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => (entries.length ? (i - 1 + entries.length) % entries.length : 0));
      } else if (e.key === 'Enter' && entries[activeIdx]) {
        e.preventDefault();
        entries[activeIdx].onSelect();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, entries, activeIdx, onClose]);

  if (!open) return null;

  return (
    <div
      className="at-cmd-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}>
      <div className="at-cmd-dialog">
        <div className="at-cmd-input-row">
          <Search size={16} className="at-cmd-icon" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            placeholder="Jump to a section, search subjects, or run an action…"
            aria-label="Command palette search"
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
          />
          {query && (
            <button
              type="button"
              className="at-cmd-clear"
              aria-label="Clear command search"
              onClick={() => setQuery('')}>
              <X size={14} />
            </button>
          )}
          <kbd className="at-kbd">Esc</kbd>
        </div>

        <div className="at-cmd-list" role="listbox" aria-label="Command results">
          {entries.length === 0 ? (
            <div className="at-cmd-empty">No matching pages, subjects, or commands.</div>
          ) : (
            (['Navigation', 'Subjects', 'Actions'] as const).map((groupName) => {
              const items = entries.filter((e) => e.group === groupName);
              if (items.length === 0) return null;
              return (
                <div key={groupName} className="at-cmd-group">
                  <span className="at-cmd-group-label">{groupName}</span>
                  {items.map((item) => {
                    const globalIdx = entries.indexOf(item);
                    const Icon = item.icon;
                    const isSelected = globalIdx === activeIdx;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        className={'at-cmd-item ' + (isSelected ? 'is-selected' : '')}
                        onMouseEnter={() => setActiveIdx(globalIdx)}
                        onClick={item.onSelect}>
                        <span className="at-cmd-item-icon">
                          <Icon size={15} aria-hidden="true" />
                        </span>
                        <span className="at-cmd-item-copy">
                          <strong>{item.label}</strong>
                          <small>{item.hint}</small>
                        </span>
                        <ArrowRight size={14} className="at-cmd-item-arrow" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        <div className="at-cmd-footer">
          <span>
            <Command size={12} aria-hidden="true" /> Navigate with ↑ ↓ and Enter
          </span>
          <span>Ctrl / Cmd + K</span>
        </div>
      </div>
    </div>
  );
}
