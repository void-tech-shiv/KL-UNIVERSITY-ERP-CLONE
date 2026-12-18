'use client';

import { useEffect, useState } from 'react';

type NowProvider = () => number;

let customNowProvider: NowProvider | null = null;

/** Injectable clock override for deterministic scheduling verification in tests. */
export function setTestNowProvider(provider: NowProvider | null): void {
  customNowProvider = provider;
}

export function getClockNowMs(): number {
  if (customNowProvider) return customNowProvider();
  if (typeof window !== 'undefined') {
    const winProvider = (window as unknown as { __attendlyNowProvider?: NowProvider })
      .__attendlyNowProvider;
    if (typeof winProvider === 'function') return winProvider();
  }
  return Date.now();
}

/**
 * Shared smart schedule clock hook:
 * - Recalculates at exact minute boundaries and the earliest upcoming event boundary
 *   (starting-soon -15m, start, end, or IST midnight rollover)
 * - Pauses timers completely while hidden (Android background / inactive browser tab)
 * - Syncs immediately when visible, focused, or restored via pageshow
 */
export function useVisibleMinuteClock(
  resetKey?: string,
  nextBoundaryMs?: number | null,
): Date | null {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    let minuteTimer = 0;
    let boundaryTimer = 0;

    const clearTimers = () => {
      if (minuteTimer) window.clearTimeout(minuteTimer);
      if (boundaryTimer) window.clearTimeout(boundaryTimer);
      minuteTimer = 0;
      boundaryTimer = 0;
    };

    const scheduleTicks = () => {
      clearTimers();
      if (document.hidden) return;

      const currentMs = getClockNowMs();
      // Align next tick to minute boundary so countdowns ("Ends in X minutes") stay crisp.
      const msToNextMinute = Math.max(500, 60_000 - (currentMs % 60_000) + 25);
      minuteTimer = window.setTimeout(() => {
        if (!document.hidden) {
          setNow(new Date(getClockNowMs()));
          scheduleTicks();
        }
      }, msToNextMinute);

      // Wake up right at the nearest transition boundary (15m window, start, end, or IST midnight).
      if (
        typeof nextBoundaryMs === 'number' &&
        Number.isFinite(nextBoundaryMs) &&
        nextBoundaryMs > currentMs
      ) {
        const deltaMs = nextBoundaryMs - currentMs + 40;
        if (deltaMs <= 2_147_483_647) {
          boundaryTimer = window.setTimeout(() => {
            if (!document.hidden) {
              setNow(new Date(getClockNowMs()));
              scheduleTicks();
            }
          }, Math.max(50, deltaMs));
        }
      }
    };

    const syncNow = () => {
      if (document.hidden) {
        clearTimers();
        return;
      }
      setNow(new Date(getClockNowMs()));
      scheduleTicks();
    };

    syncNow();
    document.addEventListener('visibilitychange', syncNow, { passive: true });
    window.addEventListener('focus', syncNow, { passive: true });
    window.addEventListener('pageshow', syncNow, { passive: true });
    window.addEventListener('attendly:clock-tick', syncNow, { passive: true });

    return () => {
      clearTimers();
      document.removeEventListener('visibilitychange', syncNow);
      window.removeEventListener('focus', syncNow);
      window.removeEventListener('pageshow', syncNow);
      window.removeEventListener('attendly:clock-tick', syncNow);
    };
  }, [resetKey, nextBoundaryMs]);

  return now;
}
