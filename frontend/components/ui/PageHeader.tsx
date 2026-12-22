'use client';

import { memo, type ReactNode } from 'react';

export const PageHeader = memo(function PageHeader({
  title,
  subtitle,
  eyebrow,
  actions,
  meta,
  className = '',
}: {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  actions?: ReactNode;
  meta?: ReactNode;
  className?: string;
}) {
  return (
    <header className={'at-v10-page-header' + (className ? ' ' + className : '')}>
      <div className="at-v10-page-header-copy">
        {eyebrow && <span className="at-v10-eyebrow">{eyebrow}</span>}
        <div className="at-v10-title-row">
          <h1>{title}</h1>
          {meta}
        </div>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="at-v10-page-actions">{actions}</div>}
    </header>
  );
});
