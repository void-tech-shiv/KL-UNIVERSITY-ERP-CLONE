'use client';

import { memo, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  CalendarClock,
  CheckCheck,
  Clock3,
  DoorOpen,
  Download,
  GraduationCap,
  Megaphone,
  Settings2,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  formatRelativeNotificationTime,
  groupNotificationsByDay,
  NOTIFICATION_CATEGORIES,
  type AppNotificationItem,
  type NotificationCategory,
} from '../lib/notifications';
import type { MainWorkspaceTabId } from '../lib/client/mobile_navigation';
import { useOutpassEnabled } from '../lib/client/outpass_context';

function categoryMeta(category: NotificationCategory) {
  switch (category) {
    case NOTIFICATION_CATEGORIES.CLASS_REMINDERS:
      return { Icon: Clock3, cls: 'is-class' };
    case NOTIFICATION_CATEGORIES.EXAM_ALERTS:
      return { Icon: CalendarClock, cls: 'is-exam' };
    case NOTIFICATION_CATEGORIES.ATTENDANCE_ALERTS:
      return { Icon: AlertTriangle, cls: 'is-att' };
    case NOTIFICATION_CATEGORIES.FEE_REMINDERS:
      return { Icon: Wallet, cls: 'is-fee' };
    case NOTIFICATION_CATEGORIES.HOSTEL_OUTPASS:
      return { Icon: DoorOpen, cls: 'is-outpass' };
    case NOTIFICATION_CATEGORIES.APP_UPDATES:
      return { Icon: Download, cls: 'is-app' };
    case NOTIFICATION_CATEGORIES.ADMIN_ANNOUNCEMENT:
      return { Icon: Megaphone, cls: 'is-admin' };
    case NOTIFICATION_CATEGORIES.ACADEMIC_UPDATES:
    default:
      return { Icon: GraduationCap, cls: 'is-acad' };
  }
}

export const NotificationCenter = memo(function NotificationCenter({
  open,
  notifications,
  unreadCount,
  masterEnabled,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onDelete,
  onClearAll,
  onOpenSettings,
  onNavigateTarget,
}: {
  open: boolean;
  notifications: readonly AppNotificationItem[];
  unreadCount: number;
  masterEnabled: boolean;
  onClose: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
  onOpenSettings: () => void;
  onNavigateTarget: (tab: MainWorkspaceTabId) => void;
}) {
  const outpassEnabled = useOutpassEnabled();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const visibleItems = useMemo(() => {
    const allowed = outpassEnabled
      ? notifications
      : notifications.filter(
          (n) =>
            n.category !== NOTIFICATION_CATEGORIES.HOSTEL_OUTPASS && n.targetView !== 'outpass',
        );
    return filter === 'unread' ? allowed.filter((n) => !n.read) : allowed;
  }, [notifications, filter, outpassEnabled]);
  const grouped = useMemo(() => groupNotificationsByDay(visibleItems), [visibleItems]);

  if (!open) return null;

  return (
    <div
      className="at-notif-panel"
      role="dialog"
      aria-modal="true"
      aria-label="Notification Center">
      <div className="at-notif-panel-head">
        <div>
          <h3>Notifications</h3>
          <span>
            {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
            {!masterEnabled ? ' · Alerts paused' : ''}
          </span>
        </div>
        <div className="at-notif-head-actions">
          <button
            type="button"
            className="at-notif-icon-btn"
            aria-label="Notification settings"
            title="Notification settings"
            onClick={() => {
              onClose();
              onOpenSettings();
            }}>
            <Settings2 size={15} />
          </button>
          <button
            type="button"
            className="at-notif-icon-btn"
            aria-label="Close notifications"
            title="Close"
            onClick={onClose}>
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="at-notif-toolbar">
        <div className="at-notif-filters" role="group" aria-label="Notification filter">
          <button
            type="button"
            className={filter === 'all' ? 'active' : ''}
            onClick={() => setFilter('all')}>
            All ({notifications.length})
          </button>
          <button
            type="button"
            className={filter === 'unread' ? 'active' : ''}
            onClick={() => setFilter('unread')}>
            Unread ({unreadCount})
          </button>
        </div>

        <div className="at-notif-bulk-actions">
          <button
            type="button"
            className="at-notif-text-btn"
            disabled={unreadCount === 0}
            onClick={onMarkAllRead}>
            <CheckCheck size={13} /> Mark all read
          </button>
          <button
            type="button"
            className="at-notif-text-btn is-danger"
            disabled={notifications.length === 0}
            onClick={onClearAll}>
            <Trash2 size={13} /> Clear
          </button>
        </div>
      </div>

      <div className="at-notif-scroll">
        {visibleItems.length === 0 ? (
          <div className="at-notif-empty">
            {masterEnabled ? <Bell size={26} /> : <BellOff size={26} />}
            <strong>
              {filter === 'unread' ? 'No unread notifications' : 'No notifications yet'}
            </strong>
            <p>
              {masterEnabled
                ? 'Class reminders, exam alerts, threshold alerts, and synced updates will appear here.'
                : 'Notifications are currently paused in Settings.'}
            </p>
          </div>
        ) : (
          (['Today', 'Yesterday', 'Earlier'] as const).map((groupName) => {
            const list = grouped[groupName];
            if (!list.length) return null;
            return (
              <section key={groupName} className="at-notif-group">
                <header className="at-notif-group-title">{groupName}</header>
                {list.map((item) => {
                  const { Icon, cls } = categoryMeta(item.category);
                  return (
                    <article
                      key={item.id}
                      className={'at-notif-item ' + (item.read ? 'is-read' : 'is-unread')}>
                      <button
                        type="button"
                        className="at-notif-item-main"
                        onClick={() => {
                          onMarkRead(item.id);
                          onClose();
                          const target =
                            !outpassEnabled && item.targetView === 'outpass'
                              ? 'overview'
                              : item.targetView || 'overview';
                          onNavigateTarget(target);
                        }}>
                        <span className={'at-notif-cat-icon ' + cls} aria-hidden="true">
                          <Icon size={15} />
                        </span>
                        <div className="at-notif-item-copy">
                          <div className="at-notif-item-title-row">
                            <strong>{item.title}</strong>
                            <small>{formatRelativeNotificationTime(item.createdAtMs)}</small>
                          </div>
                          {item.category === NOTIFICATION_CATEGORIES.ADMIN_ANNOUNCEMENT && (
                            <span className="at-notif-source-pill">
                              KLAttendly Team · {(item.announcementCategory || 'Announcement').replace(/_/g, ' ')}
                            </span>
                          )}
                          <p>{item.body}</p>
                        </div>
                      </button>

                      <div className="at-notif-item-controls">
                        {!item.read && (
                          <button
                            type="button"
                            className="at-notif-mini-btn"
                            aria-label="Mark as read"
                            title="Mark as read"
                            onClick={() => onMarkRead(item.id)}>
                            <CheckCheck size={13} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="at-notif-mini-btn is-danger"
                          aria-label="Delete notification"
                          title="Delete"
                          onClick={() => onDelete(item.id)}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </section>
            );
          })
        )}
      </div>
    </div>
  );
});
