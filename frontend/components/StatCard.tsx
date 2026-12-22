'use client';

import { memo, type ReactNode } from 'react';

export type StatTone = 'mint' | 'lavender' | 'sky' | 'peach' | 'danger' | 'slate';

export const StatCard = memo(function StatCard({
  tone,
  icon,
  value,
  label,
  meta,
  action,
  alertBorder = false,
  extraClass = '',
  children,
}: {
  tone: StatTone;
  icon: ReactNode;
  value: ReactNode;
  label: string;
  meta?: ReactNode;
  action?: ReactNode;
  alertBorder?: boolean;
  extraClass?: string;
  children?: ReactNode;
}) {
  return (
    <section
      className={
        'at-stat-card at-stat-card--' +
        tone +
        (alertBorder ? ' at-stat-card--alert' : '') +
        (extraClass ? ' ' + extraClass : '')
      }>
      <div className="at-stat-card-top">
        <div className={'at-stat-icon at-stat-icon--' + tone} aria-hidden="true">
          {icon}
        </div>
        <div className="at-stat-card-main">
          <strong className="at-stat-card-value">{value}</strong>
          <span className="at-stat-card-label">{label}</span>
        </div>
      </div>
      {meta && <div className="at-stat-card-meta">{meta}</div>}
      {children}
      {action && <div className="at-stat-card-foot">{action}</div>}
    </section>
  );
});
