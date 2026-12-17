'use client';

import type { ReactNode } from 'react';

export function EmptyState({
  icon,
  title,
  description,
  tag,
  action,
  compact = false,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  tag?: string;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={'at-empty-state ' + (compact ? 'at-empty-state--compact' : '')}>
      <div className="at-empty-state-icon" aria-hidden="true">
        {icon}
      </div>
      {tag && <span className="at-empty-state-tag">{tag}</span>}
      <h3>{title}</h3>
      <p>{description}</p>
      {action && <div className="at-empty-state-action">{action}</div>}
    </div>
  );
}
