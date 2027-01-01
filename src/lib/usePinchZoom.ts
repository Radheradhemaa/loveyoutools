import { useEffect, useRef, type RefObject } from 'react';

export interface UsePinchZoomOptions {
  /** Current zoom level (e.g. 1 = 100%, or 100 when scaleUnit = 100) */
  zoom: number;
  /** Setter called with clamped next zoom level */
  onZoomChange: (next: number) => void;
  /** Minimum allowed zoom level (default 0.1 = 10%) */
  min?: number;
  /** Maximum allowed zoom level (default 5 = 500%) */
  max?: number;
  /** Multiplier for percent-based zoom states (1 for 0.1..5, 100 for 10..500) */
  precision?: number;
  /** Target zoom when toggling off a zoomed view via double-tap */
  resetValue?: number;
  /** Target zoom when double-tapping from fit/reset state */
  doubleTapZoom?: number;
  /** Enable/disable hook dynamically */
  enabled?: boolean;
}

/**
 * Attaches smooth 2-finger pinch-to-zoom + midpoint pan, double-tap zoom toggle,
 * and Ctrl/trackpad wheel zoom to any scrollable preview container.
 */
export function usePinchZoom<T extends HTMLElement>(
  ref: RefObject<T | null>,
  {
    zoom,
    onZoomChange,
    min = 0.1,
    max = 5,
    precision = 100,
    resetValue = 1,
    doubleTapZoom,
    enabled = true,
  }: UsePinchZoomOptions
) {
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const cbRef = useRef(onZoomChange);
  cbRef.current = onZoomChange;

  const pinchRef = useRef<{
    active: boolean;
    startDist: number;
    startZoom: number;
    lastMidX: number;
    lastMidY: number;
    rafId: number;
    pendingZoom: number | null;
  }>({
    active: false,
    startDist: 0,
    startZoom: zoom,
    lastMidX: 0,
    lastMidY: 0,
    rafId: 0,
    pendingZoom: null,
  });

  const lastTapRef = useRef<{ time: number; x: number; y: number }>({ time: 0, x: 0, y: 0 });

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;

    const clamp = (val: number) => {
      const clamped = Math.max(min, Math.min(max, val));
      return Math.round(clamped * precision) / precision;
    };

    const scheduleZoom = (next: number) => {
      pinchRef.current.pendingZoom = clamp(next);
      if (!pinchRef.current.rafId) {
        pinchRef.current.rafId = requestAnimationFrame(() => {
          pinchRef.current.rafId = 0;
          if (pinchRef.current.pendingZoom !== null) {
            const val = pinchRef.current.pendingZoom;
            pinchRef.current.pendingZoom = null;
            cbRef.current(val);
          }
        });
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        if (dist > 8) {
          pinchRef.current.active = true;
          pinchRef.current.startDist = dist;
          pinchRef.current.startZoom = zoomRef.current;
          pinchRef.current.lastMidX = (t1.clientX + t2.clientX) * 0.5;
          pinchRef.current.lastMidY = (t1.clientY + t2.clientY) * 0.5;
        }
      } else if (e.touches.length === 1 && !pinchRef.current.active) {
        const target = e.target as HTMLElement | null;
        // Skip double-tap toggle on interactive buttons/inputs/handles
        if (target?.closest('button, input, select, textarea, a, [data-no-double-tap]')) {
          return;
        }
        const now = Date.now();
        const t = e.touches[0];
        const dt = now - lastTapRef.current.time;
        const moveDist = Math.hypot(t.clientX - lastTapRef.current.x, t.clientY - lastTapRef.current.y);
        if (dt > 40 && dt < 280 && moveDist < 28) {
          lastTapRef.current.time = 0;
          const targetZoom = doubleTapZoom ?? Math.min(max, resetValue * 2);
          const isNearReset = Math.abs(zoomRef.current - resetValue) <= Math.max(0.08, resetValue * 0.12);
          cbRef.current(clamp(isNearReset ? targetZoom : resetValue));
        } else {
          lastTapRef.current = { time: now, x: t.clientX, y: t.clientY };
        }
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchRef.current.active && pinchRef.current.startDist > 8) {
        e.preventDefault();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        const midX = (t1.clientX + t2.clientX) * 0.5;
        const midY = (t1.clientY + t2.clientY) * 0.5;

        const nextZoom = pinchRef.current.startZoom * (dist / pinchRef.current.startDist);
        scheduleZoom(nextZoom);

        // Two-finger pan following pinch midpoint
        if (el.scrollWidth > el.clientWidth) {
          el.scrollLeft -= midX - pinchRef.current.lastMidX;
        }
        if (el.scrollHeight > el.clientHeight) {
          el.scrollTop -= midY - pinchRef.current.lastMidY;
        }
        pinchRef.current.lastMidX = midX;
        pinchRef.current.lastMidY = midY;
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchRef.current.active = false;
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        scheduleZoom(zoomRef.current * factor);
      }
    };

    el.dataset.pinchZoomOwner = 'true';
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: false });

    const pinchState = pinchRef.current;
    return () => {
      delete el.dataset.pinchZoomOwner;
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('wheel', onWheel);
      if (pinchState.rafId) {
        cancelAnimationFrame(pinchState.rafId);
        pinchState.rafId = 0;
      }
    };
  }, [ref, min, max, precision, resetValue, doubleTapZoom, enabled]);
}
