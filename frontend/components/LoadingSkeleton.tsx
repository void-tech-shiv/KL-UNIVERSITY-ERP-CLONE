'use client';

export function LoadingSkeleton({
  rows = 3,
  variant = 'list',
  label = 'Loading...',
}: {
  rows?: number;
  variant?: 'list' | 'cards' | 'table' | 'overview';
  label?: string;
}) {
  if (variant === 'overview') {
    return (
      <div className="at-skel-overview" role="status" aria-label={label}>
        <div className="at-skel-card at-skel-card--hero">
          <span className="at-skel-line at-skel-line--sm" />
          <span className="at-skel-line at-skel-line--hero" />
          <span className="at-skel-line at-skel-line--lg" />
          <span className="at-skel-line at-skel-line--md" />
        </div>
        <div className="at-skel-card">
          <span className="at-skel-line at-skel-line--sm" />
          <span className="at-skel-line at-skel-line--lg" />
          <span className="at-skel-line at-skel-line--md" />
          <span className="at-skel-line at-skel-line--lg" />
        </div>
      </div>
    );
  }

  if (variant === 'table') {
    return (
      <div className="at-skel-table" role="status" aria-label={label}>
        <div className="at-skel-table-head">
          <span className="at-skel-line at-skel-line--sm" />
          <span className="at-skel-line at-skel-line--md" />
          <span className="at-skel-line at-skel-line--sm" />
        </div>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="at-skel-table-row">
            <span className="at-skel-line at-skel-line--lg" />
            <span className="at-skel-line at-skel-line--md" />
            <span className="at-skel-line at-skel-line--sm" />
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'cards') {
    return (
      <div className="at-skel-cards" role="status" aria-label={label}>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="at-skel-card">
            <span className="at-skel-line at-skel-line--sm" />
            <span className="at-skel-line at-skel-line--lg" />
            <span className="at-skel-line at-skel-line--md" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="at-skel-stack" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="at-skel-row">
          <span className="at-skel-avatar" />
          <div className="at-skel-lines">
            <span className="at-skel-line at-skel-line--md" />
            <span className="at-skel-line at-skel-line--sm" />
          </div>
        </div>
      ))}
    </div>
  );
}
