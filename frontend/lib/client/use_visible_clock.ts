'use client';

import { useEffect, useState } from 'react';

/**
 * Shared minute-resolution clock hook that pauses intervals automatically while
 * the tab/WebView is hidden and syncs cleanly upon resume.
 */
export function useVisibleMinuteClock(resetKey?: string): Date | null {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    let timer = 0;

    const startTicker = () => {
      window.clearInterval(timer);
      if (document.hidden) return;
      timer = window.setInterval(() => {
        if (!document.hidden) {
          setNow(new Date());
        }
      }, 60_000);
    };

    const onVisibility = () => {
      if (document.hidden) {
        window.clearInterval(timer);
        timer = 0;
      } else {
        setNow(new Date());
        startTicker();
      }
    };

    setNow(new Date());
    startTicker();
    document.addEventListener('visibilitychange', onVisibility, { passive: true });
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [resetKey]);

  return now;
}
