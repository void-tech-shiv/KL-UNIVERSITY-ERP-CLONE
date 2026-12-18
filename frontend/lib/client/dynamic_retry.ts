'use client';

import { useEffect, useState } from 'react';

/**
 * Retries transient dynamic JS chunk failures on flaky mobile networks or Worker deploy transitions.
 */
export async function retryDynamicImport<T>(
  loader: () => Promise<T>,
  retries = 2,
  baseDelayMs = 280,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await loader();
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, baseDelayMs * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

/**
 * Matches mobile CSS breakpoint without duplicating desktop & mobile DOM subtrees on low-memory phones.
 */
export function useIsMobileViewport(maxWidthPx = 720): boolean {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia(`(max-width: ${maxWidthPx}px)`);
    const update = () => setIsMobile(mq.matches);
    update();

    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, [maxWidthPx]);

  return isMobile;
}
