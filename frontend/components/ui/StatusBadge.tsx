'use client';

import { memo, type ReactNode } from 'react';

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export const StatusBadge = memo(function StatusBadge({
  tone = 'neutral',
  children,
  icon,
  dot = false,
  className = '',
}: {
  tone?: StatusTone;
  children: ReactNode;
  icon?: ReactNode;
  dot?: boolean;
  className?: string;
}) {
  return (
    <span className={`at-v10-badge at-v10-badge--${tone}${className ? ' ' + className : ''}`}>
      {icon ? (
        <span className="at-v10-badge-icon" aria-hidden="true">
          {icon}
        </span>
      ) : dot ? (
        <span className="at-v10-badge-dot" aria-hidden="true" />
      ) : null}
      <span>{children}</span>
    </span>
  );
});
