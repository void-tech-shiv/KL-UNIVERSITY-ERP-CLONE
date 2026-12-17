'use client';

import {
  createContext, useCallback, useContext, useEffect, useMemo, useState,
  type ReactNode,
} from 'react';
import {
  normalizePerformanceMode,
  PERFORMANCE_STORAGE_KEY,
  readStoredPerformanceMode,
  syncNativePerformanceMode,
  type PerformanceMode,
} from '../lib/client/performance_mode';

export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';
export type { PerformanceMode };

export const APPEARANCE_STORAGE_KEY = 'klattendly.appearance.v1';

type ThemeContextValue = {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  setMode: (next: ThemeMode) => void;
  toggle: () => void;
  perfMode: PerformanceMode;
  effectivePerf: 'high' | 'balanced' | 'battery';
  setPerfMode: (next: PerformanceMode) => void;
};

const ThemeContext = createContext<ThemeContextValue>({
  mode: 'system',
  resolved: 'light',
  setMode: () => {},
  toggle: () => {},
  perfMode: 'auto',
  effectivePerf: 'balanced',
  setPerfMode: () => {},
});

function readStoredMode(): ThemeMode {
  try {
    const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    /* Storage may be blocked. */
  }
  return 'system';
}

function resolveSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function resolveAutoPerfTier(): 'high' | 'balanced' | 'battery' {
  if (typeof window === 'undefined') return 'balanced';
  try {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const nav = navigator as Navigator & {
      connection?: { saveData?: boolean };
      deviceMemory?: number;
    };
    if (reduced || nav.connection?.saveData) return 'battery';
    if (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 3) return 'battery';
    return 'balanced';
  } catch {
    return 'balanced';
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>('system');
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>('light');
  const [perfMode, setPerfModeState] = useState<PerformanceMode>('auto');
  const [autoTier, setAutoTier] = useState<'high' | 'balanced' | 'battery'>('balanced');

  useEffect(() => {
    setModeState(readStoredMode());
    setSystemTheme(resolveSystemTheme());
    setPerfModeState(readStoredPerformanceMode());
    setAutoTier(resolveAutoPerfTier());
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const rmq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setSystemTheme(mq.matches ? 'dark' : 'light');
    const onMotionChange = () => setAutoTier(resolveAutoPerfTier());
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else mq.addListener(onChange);
    if (rmq.addEventListener) rmq.addEventListener('change', onMotionChange);
    else rmq.addListener(onMotionChange);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', onChange);
      else mq.removeListener(onChange);
      if (rmq.removeEventListener) rmq.removeEventListener('change', onMotionChange);
      else rmq.removeListener(onMotionChange);
    };
  }, []);

  const resolved: ResolvedTheme = mode === 'system' ? systemTheme : mode;
  const effectivePerf: 'high' | 'balanced' | 'battery' =
    perfMode === 'high' ? 'high' : perfMode === 'battery' ? 'battery' : autoTier;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolved;
    root.style.colorScheme = resolved;
    if (root.hasAttribute('data-kl-glass')) {
      root.dataset.klGlass = resolved;
    }
  }, [resolved]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.perf = effectivePerf === 'battery' ? 'battery' : perfMode;
    syncNativePerformanceMode(perfMode);
  }, [perfMode, effectivePerf]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    try {
      window.localStorage.setItem(APPEARANCE_STORAGE_KEY, next);
    } catch {
      /* Storage may be blocked. */
    }
  }, []);

  const toggle = useCallback(() => {
    setMode(resolved === 'dark' ? 'light' : 'dark');
  }, [resolved, setMode]);

  const setPerfMode = useCallback((next: PerformanceMode) => {
    const clean = normalizePerformanceMode(next);
    setPerfModeState(clean);
    if (typeof document !== 'undefined') {
      const nextAttr =
        clean === 'battery' ? 'battery' : clean === 'high' ? 'high' : autoTier === 'battery' ? 'battery' : 'auto';
      document.documentElement.dataset.perf = nextAttr;
    }
    syncNativePerformanceMode(clean);
    try {
      window.localStorage.setItem(PERFORMANCE_STORAGE_KEY, clean);
    } catch {
      /* Storage may be blocked. */
    }
  }, [autoTier]);

  const value = useMemo(
    () => ({ mode, resolved, setMode, toggle, perfMode, effectivePerf, setPerfMode }),
    [mode, resolved, setMode, toggle, perfMode, effectivePerf, setPerfMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
