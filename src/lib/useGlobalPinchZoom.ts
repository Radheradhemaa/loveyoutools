import { useEffect, useRef, type RefObject } from 'react';

export const GLOBAL_PINCH_MIN = 0.5;
export const GLOBAL_PINCH_MAX = 6.0;
const SESSION_KEY = 'lyt-touch-zoom';

function clampZoom(value: number): number {
  const clamped = Math.max(GLOBAL_PINCH_MIN, Math.min(GLOBAL_PINCH_MAX, value));
  return Math.round(clamped * 1000) / 1000;
}

function readInitialZoom(): number {
  if (typeof window === 'undefined') return 1;
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) return clampZoom(parsed);
    }
  } catch {
    // Ignore storage access errors
  }
  return 1;
}

/**
 * Enables invisible, UI-free two-finger pinch-to-zoom (50% to 600%) across the
 * entire website on mobile/tablet viewports (< 1024px) while yielding cleanly
 * to any tool-level canvas/image pinch or crop controls.
 *
 * Uses CSS `zoom` directly on the content node via requestAnimationFrame for
 * crisp vector scaling, true compact reflow at 50% zoom, and smooth 60fps gestures.
 */
export function useGlobalPinchZoom(
  targetRef: RefObject<HTMLElement | null>,
  scrollContainerRef: RefObject<HTMLElement | null>
) {
  const zoomRef = useRef<number>(1);

  useEffect(() => {
    const targetEl = targetRef.current;
    const scrollEl = scrollContainerRef.current;
    if (!targetEl || !scrollEl) return;

    const mq = window.matchMedia('(max-width: 1023px)');

    const applyZoom = (next: number) => {
      const safe = clampZoom(next);
      zoomRef.current = safe;
      if (!mq.matches || Math.abs(safe - 1) < 0.004) {
        targetEl.style.zoom = '';
        if (Math.abs(safe - 1) < 0.004) {
          zoomRef.current = 1;
        }
      } else {
        targetEl.style.zoom = String(safe);
      }
    };

    // Restore session zoom on mobile viewports only
    const saved = readInitialZoom();
    if (mq.matches && Math.abs(saved - 1) >= 0.004) {
      applyZoom(saved);
    }

    const state = {
      active: false,
      startDist: 0,
      startZoom: 1,
      lastMidX: 0,
      lastMidY: 0,
      rafId: 0,
      pendingZoom: null as number | null,
      pendingDx: 0,
      pendingDy: 0,
    };

    const persistZoom = () => {
      try {
        if (Math.abs(zoomRef.current - 1) < 0.004) {
          window.sessionStorage.removeItem(SESSION_KEY);
        } else {
          window.sessionStorage.setItem(SESSION_KEY, String(zoomRef.current));
        }
      } catch {
        // Ignore storage access errors
      }
    };

    const shouldYieldToTool = (eventTarget: EventTarget | null): boolean => {
      const el = eventTarget instanceof HTMLElement ? eventTarget : null;
      if (!el) return false;
      return Boolean(
        el.closest(
          '[data-pinch-zoom-owner="true"], [data-no-global-pinch="true"], .ReactCrop, canvas.touch-none, .touch-none'
        )
      );
    };

    const onTouchStart = (e: TouchEvent) => {
      if (!mq.matches || e.touches.length !== 2) return;
      if (shouldYieldToTool(e.target)) {
        state.active = false;
        return;
      }
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      if (dist < 10) return;

      state.active = true;
      state.startDist = dist;
      state.startZoom = zoomRef.current;
      state.lastMidX = (t1.clientX + t2.clientX) * 0.5;
      state.lastMidY = (t1.clientY + t2.clientY) * 0.5;
      state.pendingDx = 0;
      state.pendingDy = 0;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!state.active || !mq.matches || e.touches.length !== 2 || state.startDist < 10) {
        return;
      }
      e.preventDefault();

      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const midX = (t1.clientX + t2.clientX) * 0.5;
      const midY = (t1.clientY + t2.clientY) * 0.5;

      state.pendingZoom = clampZoom(state.startZoom * (dist / state.startDist));
      state.pendingDx += midX - state.lastMidX;
      state.pendingDy += midY - state.lastMidY;
      state.lastMidX = midX;
      state.lastMidY = midY;

      if (!state.rafId) {
        state.rafId = requestAnimationFrame(() => {
          state.rafId = 0;
          const prevZoom = zoomRef.current;
          const nextZoom = state.pendingZoom;
          const dx = state.pendingDx;
          const dy = state.pendingDy;
          state.pendingZoom = null;
          state.pendingDx = 0;
          state.pendingDy = 0;

          if (nextZoom !== null) {
            applyZoom(nextZoom);

            // Keep horizontal scroll centered near pinch midpoint when scaling
            if (prevZoom > 0 && nextZoom !== prevZoom && scrollEl.scrollWidth > scrollEl.clientWidth) {
              const ratio = nextZoom / prevZoom;
              const anchorX = state.lastMidX;
              scrollEl.scrollLeft = (scrollEl.scrollLeft + anchorX) * ratio - anchorX;
            }
          }

          if (dx !== 0 && scrollEl.scrollWidth > scrollEl.clientWidth) {
            scrollEl.scrollLeft -= dx;
          }
          if (dy !== 0) {
            window.scrollBy({ left: 0, top: -dy, behavior: 'auto' });
          }
        });
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2 && state.active) {
        state.active = false;
        // Soft snap to exact 100% when pinched very close to 1.0
        if (Math.abs(zoomRef.current - 1) < 0.03) {
          applyZoom(1);
        }
        persistZoom();
      }
    };

    const onMediaChange = () => {
      if (!mq.matches) {
        targetEl.style.zoom = '';
      } else {
        applyZoom(zoomRef.current);
      }
    };

    targetEl.addEventListener('touchstart', onTouchStart, { passive: true });
    targetEl.addEventListener('touchmove', onTouchMove, { passive: false });
    targetEl.addEventListener('touchend', onTouchEnd, { passive: true });
    targetEl.addEventListener('touchcancel', onTouchEnd, { passive: true });
    mq.addEventListener('change', onMediaChange);

    return () => {
      targetEl.removeEventListener('touchstart', onTouchStart);
      targetEl.removeEventListener('touchmove', onTouchMove);
      targetEl.removeEventListener('touchend', onTouchEnd);
      targetEl.removeEventListener('touchcancel', onTouchEnd);
      mq.removeEventListener('change', onMediaChange);
      if (state.rafId) {
        cancelAnimationFrame(state.rafId);
        state.rafId = 0;
      }
      targetEl.style.zoom = '';
    };
  }, [targetRef, scrollContainerRef]);
}
