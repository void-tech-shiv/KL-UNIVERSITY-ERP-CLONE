'use client';

import { memo, useEffect } from 'react';
import { ExternalLink } from 'lucide-react';
import type { AdPlacement } from '../lib/cloud_v8_core.mjs';
import { trackAdInteraction, type PublicAdItem } from '../lib/client/cloud_sync';

export const SponsoredAdSlot = memo(function SponsoredAdSlot({
  ads,
  placement,
  compact = false,
}: {
  ads: readonly PublicAdItem[];
  placement: AdPlacement;
  compact?: boolean;
}) {
  const ad = ads.find((a) => a.placement === placement) || null;

  useEffect(() => {
    if (ad) {
      void trackAdInteraction(ad.id, 'impression');
    }
  }, [ad]);

  if (!ad) return null;

  return (
    <aside
      className={'at-sponsored-slot ' + (compact ? 'is-compact' : '')}
      aria-label="Sponsored notice">
      <div className="at-sponsored-head">
        <span className="at-sponsored-pill">Sponsored</span>
        <ExternalLink size={13} aria-hidden="true" />
      </div>
      <a
        href={ad.destinationUrl}
        target="_blank"
        rel="noopener noreferrer sponsored"
        className="at-sponsored-link"
        onClick={() => void trackAdInteraction(ad.id, 'click')}>
        {ad.imageUrl && !compact && (
          <img
            src={ad.imageUrl}
            alt={ad.title}
            className="at-sponsored-img"
            loading="lazy"
          />
        )}
        <div className="at-sponsored-copy">
          <strong>{ad.title}</strong>
          <p>{ad.description}</p>
        </div>
      </a>
    </aside>
  );
});
