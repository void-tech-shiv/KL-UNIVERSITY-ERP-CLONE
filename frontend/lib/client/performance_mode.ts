export type PerformanceMode = 'auto' | 'high' | 'battery';

export const PERFORMANCE_STORAGE_KEY = 'klattendly.performance.v1';

export function normalizePerformanceMode(raw: unknown): PerformanceMode {
  return raw === 'high' || raw === 'battery' || raw === 'auto' ? raw : 'auto';
}

export function readStoredPerformanceMode(): PerformanceMode {
  if (typeof window === 'undefined') return 'auto';
  try {
    return normalizePerformanceMode(window.localStorage.getItem(PERFORMANCE_STORAGE_KEY));
  } catch {
    return 'auto';
  }
}

export function syncNativePerformanceMode(mode: PerformanceMode): void {
  if (typeof window === 'undefined') return;
  try {
    const bridge = (
      window as unknown as {
        __attendlyNativeHost?: { setPerformanceMode?: (next: PerformanceMode) => void };
      }
    ).__attendlyNativeHost;
    bridge?.setPerformanceMode?.(mode);
  } catch {
    /* Optional native host may not be present on web browsers. */
  }
}

export function triggerLightHaptic(mode: PerformanceMode = 'auto'): void {
  if (typeof window === 'undefined' || mode === 'battery') return;
  try {
    const bridge = (
      window as unknown as {
        __attendlyNativeHost?: { performHaptic?: () => void };
      }
    ).__attendlyNativeHost;
    bridge?.performHaptic?.();
  } catch {
    /* Native haptic bridge unavailable on web browsers. */
  }
}
