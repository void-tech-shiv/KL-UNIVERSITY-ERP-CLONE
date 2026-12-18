'use client';

import { useEffect, useRef, type RefObject } from 'react';
import {
  evaluateSwipeGesture,
  isWithinSystemEdgeZone,
} from './mobile_navigation';
import type { PerformanceMode } from './performance_mode';

const EXCLUDED_SELECTOR = [
  'input',
  'textarea',
  'select',
  'option',
  '[contenteditable="true"]',
  '[role="slider"]',
  '[data-no-swipe="true"]',
  '[aria-modal="true"]',
  'dialog[open]',
  '.at-pay-modal-backdrop',
  '.at-captcha-modal-backdrop',
  '.at-quick-search-menu',
  '.at-sidebar-drawer.is-open',
  '.at-pay-receipt-frame',
  '.at-donut-wrap',
  '.at-time-matrix-wrap',
  '.at-seating-table-wrap',
  '.at-pay-table-wrap',
  '.at-cgpa-table-wrap',
  '.at-planner-table-wrap',
  '.at-time-day-tabs',
  '.at-profile-tabs',
  '.at-goal-part-pills',
  '.at-mobile-dock',
  'canvas',
  '[data-chart="true"]',
].join(',');

/**
 * Check whether an element or any scrollable ancestor inside `boundaryEl`
 * should retain horizontal touch gestures without triggering page navigation.
 */
export function shouldBlockSwipeForElement(
  target: EventTarget | null,
  boundaryEl: HTMLElement | null,
  clientX: number,
  viewportWidth: number,
): boolean {
  if (typeof window === 'undefined') return true;
  if (isWithinSystemEdgeZone(clientX, viewportWidth)) return true;

  const selection = window.getSelection?.()?.toString();
  if (selection && selection.trim().length > 0) return true;

  if (!(target instanceof Element)) return false;
  if (target.closest(EXCLUDED_SELECTOR)) return true;

  let cursor: Element | null = target;
  while (cursor && cursor !== boundaryEl) {
    if (cursor instanceof HTMLElement) {
      if (cursor.scrollWidth > cursor.clientWidth + 2) {
        const overflowX = window.getComputedStyle(cursor).overflowX;
        if (overflowX === 'auto' || overflowX === 'scroll') {
          return true;
        }
      }
    }
    cursor = cursor.parentElement;
  }
  return false;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
}

/**
 * Touch-only horizontal swipe handler for mobile/Android APK layouts.
 * Drives GPU `translate3d` transforms directly on the container ref with zero
 * React re-renders per frame while preserving native vertical scroll and pull-to-refresh.
 */
export function useHorizontalSwipeNavigation({
  stageRef,
  listenRef,
  enabled,
  perfMode = 'auto',
  canNavigateDirection,
  onNavigateDirection,
}: {
  stageRef: RefObject<HTMLElement | null>;
  listenRef?: RefObject<HTMLElement | null>;
  enabled: boolean;
  perfMode?: PerformanceMode;
  canNavigateDirection: (dir: 'next' | 'prev') => boolean;
  onNavigateDirection: (dir: 'next' | 'prev') => boolean;
}) {
  const canNavigateRef = useRef(canNavigateDirection);
  canNavigateRef.current = canNavigateDirection;

  const onNavigateRef = useRef(onNavigateDirection);
  onNavigateRef.current = onNavigateDirection;

  const perfModeRef = useRef(perfMode);
  perfModeRef.current = perfMode;

  useEffect(() => {
    const el = stageRef.current;
    const hitTarget = listenRef?.current || el;
    if (!el || !hitTarget || !enabled || typeof window === 'undefined') return;

    const isTouchLayout =
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      window.matchMedia?.('(pointer: coarse)').matches ||
      /AttendlyAndroid|\bwv\b/i.test(navigator.userAgent);
    if (!isTouchLayout) return;

    let tracking = false;
    let locked: 'horizontal' | 'vertical' | null = null;
    let startX = 0;
    let startY = 0;
    let baseOffset = 0;
    let lastDx = 0;
    let lastDy = 0;
    let startTime = 0;
    let rafId = 0;
    let transitionTimer = 0;

    const clearWillChange = () => {
      el.style.transition = '';
      el.style.transform = '';
      el.style.willChange = '';
    };

    const readActiveTranslateX = (): number => {
      try {
        const raw = window.getComputedStyle(el).transform;
        if (!raw || raw === 'none') return 0;
        const m = new DOMMatrixReadOnly(raw);
        return Number.isFinite(m.m41) ? m.m41 : 0;
      } catch {
        return 0;
      }
    };

    const applyTransform = (dx: number, animated: boolean) => {
      if (prefersReducedMotion() || perfModeRef.current === 'battery') {
        clearWillChange();
        return;
      }
      el.style.willChange = animated || dx !== 0 ? 'transform' : '';
      el.style.transition = animated
        ? 'transform 205ms cubic-bezier(0.22, 0.8, 0.2, 1)'
        : 'none';
      el.style.transform = dx === 0 ? '' : `translate3d(${dx}px, 0, 0)`;
    };

    const scheduleFrame = (dx: number) => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (!tracking) return;
        applyTransform(dx, false);
      });
    };

    const clearIncomingClasses = () => {
      el.classList.remove('at-swipe-enter-next', 'at-swipe-enter-prev', 'at-swipe-snap');
    };

    const onTransitionEnd = (evt: TransitionEvent) => {
      if (evt.target === el && evt.propertyName === 'transform' && !tracking) {
        clearWillChange();
      }
    };
    el.addEventListener('transitionend', onTransitionEnd);

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        tracking = false;
        return;
      }
      const touch = e.touches[0];
      if (shouldBlockSwipeForElement(e.target, hitTarget, touch.clientX, window.innerWidth)) {
        tracking = false;
        return;
      }
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      // Interruptible transitions: capture any mid-flight transform and clear timer cleanly.
      const interruptedX = readActiveTranslateX();
      window.clearTimeout(transitionTimer);
      clearIncomingClasses();

      tracking = true;
      locked = null;
      baseOffset = Math.abs(interruptedX) > 1 ? Math.max(-100, Math.min(100, interruptedX)) : 0;
      if (baseOffset !== 0) {
        applyTransform(baseOffset, false);
      } else {
        clearWillChange();
      }
      startX = touch.clientX;
      startY = touch.clientY;
      lastDx = 0;
      lastDy = 0;
      startTime = performance.now();
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      lastDx = dx;
      lastDy = dy;

      if (!locked) {
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);
        if (absX < 10 && absY < 10) return;
        if (absY >= absX * 0.85) {
          locked = 'vertical';
          tracking = false;
          baseOffset = 0;
          clearWillChange();
          return;
        }
        if (absX > absY * 1.25) {
          locked = 'horizontal';
        } else {
          return;
        }
      }

      if (locked === 'horizontal') {
        const totalDx = dx + baseOffset;
        const dir: 'next' | 'prev' = totalDx < 0 ? 'next' : 'prev';
        const hasTarget = canNavigateRef.current(dir);
        const visualDx = hasTarget
          ? Math.max(-140, Math.min(140, totalDx * 0.85))
          : Math.max(-24, Math.min(24, totalDx * 0.22));
        scheduleFrame(visualDx);
      }
    };

    const resetOrFinish = (cancelled: boolean) => {
      if (!tracking) return;
      tracking = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }

      if (cancelled || locked !== 'horizontal') {
        baseOffset = 0;
        applyTransform(0, true);
        transitionTimer = window.setTimeout(clearWillChange, 220);
        return;
      }

      const elapsedMs = performance.now() - startTime;
      const totalDx = lastDx + baseOffset;
      baseOffset = 0;
      const direction = evaluateSwipeGesture({
        dx: totalDx,
        dy: lastDy,
        elapsedMs,
      });

      if (direction && canNavigateRef.current(direction)) {
        const navigated = onNavigateRef.current(direction);
        if (navigated) {
          clearWillChange();
          if (!prefersReducedMotion() && perfModeRef.current !== 'battery') {
            const cls = direction === 'next' ? 'at-swipe-enter-next' : 'at-swipe-enter-prev';
            el.style.willChange = 'transform, opacity';
            clearIncomingClasses();
            el.classList.add(cls);
            transitionTimer = window.setTimeout(() => {
              el.classList.remove(cls);
              el.style.willChange = '';
            }, 220);
          }
          return;
        }
      }

      applyTransform(0, true);
      transitionTimer = window.setTimeout(clearWillChange, 220);
    };

    const onTouchEnd = () => resetOrFinish(false);
    const onTouchCancel = () => resetOrFinish(true);

    hitTarget.addEventListener('touchstart', onTouchStart, { passive: true });
    hitTarget.addEventListener('touchmove', onTouchMove, { passive: true });
    hitTarget.addEventListener('touchend', onTouchEnd, { passive: true });
    hitTarget.addEventListener('touchcancel', onTouchCancel, { passive: true });

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.clearTimeout(transitionTimer);
      clearIncomingClasses();
      clearWillChange();
      el.removeEventListener('transitionend', onTransitionEnd);
      hitTarget.removeEventListener('touchstart', onTouchStart);
      hitTarget.removeEventListener('touchmove', onTouchMove);
      hitTarget.removeEventListener('touchend', onTouchEnd);
      hitTarget.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [stageRef, listenRef, enabled]);
}
