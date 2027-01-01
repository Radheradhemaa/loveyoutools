import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Maximize2, X, MoveHorizontal } from 'lucide-react';
import PreviewZoomBar from '../../../components/tool-system/PreviewZoomBar';
import { usePinchZoom } from '../../../lib/usePinchZoom';

type ViewMode = 'compare' | 'original' | 'enhanced';

interface ComparisonSliderProps {
  originalUrl: string;
  enhancedUrl: string | null;
  aspectWidth?: number;
  aspectHeight?: number;
  isProcessing?: boolean;
  progress?: number;
  progressLabel?: string;
  sourceLabel?: string;
  outputLabel?: string;
  onReplace?: () => void;
  onRemove?: () => void;
  onJumpToDownload?: () => void;
}

function fitSizeInBox(
  imgW: number,
  imgH: number,
  boxW: number,
  boxH: number
): { width: number; height: number } {
  if (imgW <= 0 || imgH <= 0 || boxW <= 0 || boxH <= 0) {
    return { width: 0, height: 0 };
  }
  const scale = Math.min(boxW / imgW, boxH / imgH);
  return {
    width: Math.max(1, Math.floor(imgW * scale)),
    height: Math.max(1, Math.floor(imgH * scale)),
  };
}

export default function ComparisonSlider({
  originalUrl,
  enhancedUrl,
  aspectWidth,
  aspectHeight,
  isProcessing,
  progress = 0,
  progressLabel,
  sourceLabel,
  outputLabel,
  onReplace,
  onRemove,
  onJumpToDownload,
}: ComparisonSliderProps) {
  const [sliderPos, setSliderPos] = useState(50);
  const [viewMode, setViewMode] = useState<ViewMode>(enhancedUrl ? 'compare' : 'original');
  const [zoom, setZoom] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [enhancedLoadError, setEnhancedLoadError] = useState(false);
  const [enhancedLoaded, setEnhancedLoaded] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [stageBox, setStageBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [modalBox, setModalBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    mode: 'idle' | 'pending' | 'slider' | 'scroll';
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    mode: 'idle',
  });
  const pendingClientXRef = useRef<number | null>(null);
  const activeContainerRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const stageViewportRef = useRef<HTMLDivElement>(null);
  const modalViewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const modalStageRef = useRef<HTMLDivElement>(null);
  const pushedHistoryRef = useRef(false);

  usePinchZoom(stageViewportRef, {
    zoom,
    onZoomChange: setZoom,
    min: 0.1,
    max: 5,
    resetValue: 1,
    doubleTapZoom: 2,
  });
  usePinchZoom(modalViewportRef, {
    zoom,
    onZoomChange: setZoom,
    min: 0.1,
    max: 5,
    resetValue: 1,
    doubleTapZoom: 2,
    enabled: isFullscreen,
  });

  const openFullscreen = () => {
    setIsFullscreen(true);
    try {
      if (!pushedHistoryRef.current) {
        const nextState = {
          ...(window.history.state && typeof window.history.state === 'object'
            ? window.history.state
            : {}),
          aiEnhancerFullscreen: true,
        };
        window.history.pushState(nextState, '');
        pushedHistoryRef.current = true;
      }
    } catch {
      // Ignore restricted history environments
    }
  };

  const closeFullscreen = () => {
    if (pushedHistoryRef.current) {
      pushedHistoryRef.current = false;
      try {
        window.history.back();
      } catch {
        // Ignore restricted history environments
      }
    }
    setIsFullscreen(false);
  };

  // Step back from Full View on phone/browser Back button or Escape without exiting the tool
  useEffect(() => {
    if (!isFullscreen) return;

    const onPopState = () => {
      pushedHistoryRef.current = false;
      setIsFullscreen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeFullscreen();
      }
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  // Switch automatically to Compare when an enhanced image arrives and reset decode flags
  useEffect(() => {
    setEnhancedLoadError(false);
    setEnhancedLoaded(false);
    if (enhancedUrl) {
      setViewMode('compare');
      setZoom(1);
      setSliderPos(50);
    } else {
      setViewMode('original');
    }
  }, [enhancedUrl]);

  // Observe both inline preview viewport and fullscreen modal viewport
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observers: ResizeObserver[] = [];

    const bind = (
      el: HTMLDivElement | null,
      setter: React.Dispatch<React.SetStateAction<{ w: number; h: number }>>
    ) => {
      if (!el) return;
      const update = () => {
        const rect = el.getBoundingClientRect();
        const padX = window.innerWidth >= 640 ? 24 : 16;
        const padY = window.innerWidth >= 640 ? 20 : 16;
        const w = Math.max(0, Math.floor(rect.width - padX));
        const h = Math.max(0, Math.floor(rect.height - padY));
        setter((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      };
      update();
      const ro = new ResizeObserver(update);
      ro.observe(el);
      observers.push(ro);
    };

    bind(stageViewportRef.current, setStageBox);
    if (isFullscreen) {
      bind(modalViewportRef.current, setModalBox);
    }

    return () => {
      for (const ro of observers) ro.disconnect();
    };
  }, [isFullscreen, enhancedUrl, viewMode, isProcessing]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const effectiveImgW = aspectWidth && aspectWidth > 0 ? aspectWidth : naturalSize.w;
  const effectiveImgH = aspectHeight && aspectHeight > 0 ? aspectHeight : naturalSize.h;

  const stageFit = useMemo(
    () => fitSizeInBox(effectiveImgW, effectiveImgH, stageBox.w, stageBox.h),
    [effectiveImgW, effectiveImgH, stageBox.w, stageBox.h]
  );

  const modalFit = useMemo(
    () => fitSizeInBox(effectiveImgW, effectiveImgH, modalBox.w, modalBox.h),
    [effectiveImgW, effectiveImgH, modalBox.w, modalBox.h]
  );

  const clampedProgress = Math.max(0, Math.min(100, Math.round(progress)));
  const ringRadius = 40;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - clampedProgress / 100);

  const renderProcessingOverlay = () => (
    <div
      className="absolute inset-0 z-20 overflow-hidden bg-black/55 flex items-center justify-center pointer-events-none"
      aria-live="polite"
      aria-label={`Enhancing photo ${clampedProgress}%`}
    >
      <div className="ai-scanner-grid absolute inset-0 opacity-25" />
      <div className="ai-scanner-sweep">
        <div className="ai-scanner-band">
          <div className="ai-scanner-beam" />
        </div>
      </div>

      <div className="relative z-10 w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-black/80 shadow-2xl flex items-center justify-center">
        <div
          className="absolute -inset-1.5 rounded-full border-2 border-transparent border-t-[#FB923C]/90 border-r-[#FB923C]/40 animate-spin"
          style={{ animationDuration: '2.2s' }}
        />

        <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
          <circle
            cx="50"
            cy="50"
            r={ringRadius}
            fill="none"
            stroke="rgba(255,255,255,0.2)"
            strokeWidth="7"
          />
          <circle
            cx="50"
            cy="50"
            r={ringRadius}
            fill="none"
            stroke="#F97316"
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={ringCircumference}
            strokeDashoffset={ringDashOffset}
            className="transition-[stroke-dashoffset] duration-300 ease-out"
          />
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center text-white select-none">
          <span className="text-xl sm:text-2xl font-extrabold leading-none tabular-nums tracking-tight drop-shadow">
            {clampedProgress}%
          </span>
        </div>
      </div>
    </div>
  );

  const scheduleSliderUpdate = (clientX: number, el: HTMLDivElement | null) => {
    if (!el) return;
    pendingClientXRef.current = clientX;
    activeContainerRef.current = el;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const target = activeContainerRef.current;
      const cx = pendingClientXRef.current;
      if (!target || cx === null) return;
      const rect = target.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((cx - rect.left) / rect.width) * 100;
      setSliderPos(Math.max(0, Math.min(100, pct)));
    });
  };

  const resetDragState = () => {
    dragStateRef.current.active = false;
    dragStateRef.current.pointerId = null;
    dragStateRef.current.mode = 'idle';
  };

  const handleImageNaturalLoad = (e: React.SyntheticEvent<HTMLImageElement>, isEnhanced: boolean) => {
    const img = e.currentTarget;
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      setNaturalSize((prev) =>
        prev.w === img.naturalWidth && prev.h === img.naturalHeight
          ? prev
          : { w: img.naturalWidth, h: img.naturalHeight }
      );
    }
    if (isEnhanced) {
      setEnhancedLoaded(true);
    }
  };

  const renderViewportContent = (
    viewportRef: React.RefObject<HTMLDivElement | null>,
    containerRef: React.RefObject<HTMLDivElement | null>,
    fit: { width: number; height: number },
    isModal = false
  ) => {
    const activeEnhanced = Boolean(enhancedUrl) && !enhancedLoadError;
    const effectiveMode: ViewMode = activeEnhanced ? viewMode : 'original';

    const scaledW = fit.width > 0 ? Math.max(1, Math.round(fit.width * zoom)) : 0;
    const scaledH = fit.height > 0 ? Math.max(1, Math.round(fit.height * zoom)) : 0;
    const hasMeasuredSize = scaledW > 0 && scaledH > 0;

    // Using m-auto inside a flex container centers cleanly when the photo fits AND
    // starts strictly at the top edge (head always reachable/visible!) when zoomed in.
    const viewportClass = isModal
      ? 'w-full flex-1 min-h-0 overflow-auto bg-black/40 rounded-xl border border-white/15 flex p-2 sm:p-3'
      : `w-full h-[54dvh] min-h-[260px] max-h-[580px] lg:h-auto lg:max-h-none lg:flex-1 lg:min-h-[220px] ${
          zoom > 1 ? 'overflow-auto' : 'overflow-hidden'
        } bg-[#f1f5f9] dark:bg-bg-secondary/60 rounded-xl border border-border flex p-2 sm:p-3`;

    const frameStyle: React.CSSProperties | undefined = hasMeasuredSize
      ? { width: `${scaledW}px`, height: `${scaledH}px` }
      : undefined;

    const fallbackImgClass = isModal
      ? 'block w-auto h-auto max-w-full max-h-full object-contain'
      : 'block w-auto h-auto max-w-full max-h-[50dvh] lg:max-h-full object-contain';

    return (
      <div ref={viewportRef} className={viewportClass}>
        <div className="m-auto shrink-0 flex items-center justify-center">
          {effectiveMode === 'compare' && enhancedUrl && !enhancedLoadError ? (
            <div
              ref={containerRef}
              style={frameStyle}
              onPointerDown={(e) => {
                const el = containerRef.current;
                if (!el) return;
                const isTouch = e.pointerType === 'touch';
                const rect = el.getBoundingClientRect();
                const handleX = rect.left + (sliderPos / 100) * rect.width;
                const nearHandle = Math.abs(e.clientX - handleX) <= 28;
                const startSliderImmediately = isModal || (!isTouch && nearHandle);

                dragStateRef.current = {
                  active: true,
                  pointerId: e.pointerId,
                  startX: e.clientX,
                  startY: e.clientY,
                  mode: startSliderImmediately ? 'slider' : 'pending',
                };
                if (startSliderImmediately) {
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // Ignore capture failures on older WebViews
                  }
                  scheduleSliderUpdate(e.clientX, el);
                }
              }}
              onPointerMove={(e) => {
                const drag = dragStateRef.current;
                if (!drag.active || drag.pointerId !== e.pointerId) return;
                if (drag.mode === 'scroll') return;

                if (drag.mode === 'pending') {
                  const dx = Math.abs(e.clientX - drag.startX);
                  const dy = Math.abs(e.clientY - drag.startY);
                  if (dx < 8 && dy < 8) return;
                  if (dx > dy * 1.15) {
                    drag.mode = 'slider';
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      // Ignore
                    }
                  } else if (dy > 8) {
                    drag.mode = 'scroll';
                    return;
                  } else {
                    return;
                  }
                }

                scheduleSliderUpdate(e.clientX, containerRef.current);
              }}
              onPointerUp={resetDragState}
              onPointerCancel={resetDragState}
              className={`relative select-none ${isModal ? 'touch-none' : 'touch-pan-y'} rounded-lg overflow-hidden shadow-lg bg-white cursor-ew-resize shrink-0`}
            >
              {/* Underlying Original fallback prevents blank flash until Enhanced finishes painting */}
              {!enhancedLoaded && (
                <img
                  src={originalUrl}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  decoding="sync"
                  className="absolute inset-0 block w-full h-full object-contain pointer-events-none"
                />
              )}

              {/* Right layer: Enhanced (exact pixel box — full head-to-bottom guaranteed) */}
              <img
                src={enhancedUrl}
                alt="Enhanced photo"
                draggable={false}
                decoding="sync"
                onLoad={(e) => handleImageNaturalLoad(e, true)}
                onError={() => setEnhancedLoadError(true)}
                className={`${hasMeasuredSize ? 'block w-full h-full object-contain' : fallbackImgClass} pointer-events-none ${
                  enhancedLoaded ? 'opacity-100' : 'opacity-0'
                }`}
              />

              {/* Left layer: Original clipped via width (avoids mobile GPU clip-path blackouts & keeps exact alignment) */}
              <div
                className="absolute top-0 bottom-0 left-0 overflow-hidden pointer-events-none"
                style={{ width: `${sliderPos}%` }}
              >
                <img
                  src={originalUrl}
                  alt="Original photo"
                  draggable={false}
                  decoding="sync"
                  onLoad={(e) => handleImageNaturalLoad(e, false)}
                  className="block h-full max-w-none object-contain pointer-events-none"
                  style={
                    hasMeasuredSize
                      ? { width: `${scaledW}px`, height: `${scaledH}px` }
                      : { width: '100%', height: '100%' }
                  }
                />
              </div>

              {/* Corner Labels */}
              <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/65 text-white text-[10px] font-bold pointer-events-none">
                Original
              </span>
              <span className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-accent/90 text-white text-[10px] font-bold pointer-events-none">
                Enhanced
              </span>

              {/* Handle Line & Knob */}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_8px_rgba(0,0,0,0.65)] pointer-events-none"
                style={{ left: `${sliderPos}%` }}
              >
                <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white text-accent border border-border shadow-md flex items-center justify-center">
                  <MoveHorizontal className="w-4 h-4" />
                </div>
              </div>

              {isProcessing && renderProcessingOverlay()}
            </div>
          ) : (
            <div
              style={frameStyle}
              className="relative rounded-lg overflow-hidden shadow-md bg-white shrink-0"
            >
              <img
                src={effectiveMode === 'enhanced' && enhancedUrl && !enhancedLoadError ? enhancedUrl : originalUrl}
                alt={effectiveMode === 'enhanced' && !enhancedLoadError ? 'Enhanced photo' : 'Original photo'}
                draggable={false}
                decoding="sync"
                onLoad={(e) =>
                  handleImageNaturalLoad(e, effectiveMode === 'enhanced' && Boolean(enhancedUrl) && !enhancedLoadError)
                }
                onError={() => {
                  if (effectiveMode === 'enhanced' && enhancedUrl) {
                    setEnhancedLoadError(true);
                  }
                }}
                className={hasMeasuredSize ? 'block w-full h-full object-contain' : fallbackImgClass}
              />
              <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/65 text-white text-[10px] font-bold pointer-events-none">
                {effectiveMode === 'enhanced' && !enhancedLoadError ? 'Enhanced' : 'Original'}
              </span>
              {isProcessing && renderProcessingOverlay()}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-1.5 lg:flex-1 lg:min-h-0 lg:h-full">
      {/* Top Preview Action Row */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1 bg-bg-secondary p-0.5 rounded-lg border border-border">
          {(['compare', 'original', 'enhanced'] as const).map((mode) => {
            const hasValidEnhanced = Boolean(enhancedUrl) && !enhancedLoadError;
            const disabled = mode !== 'original' && !hasValidEnhanced;
            const active = (hasValidEnhanced ? viewMode : 'original') === mode;
            return (
              <button
                key={mode}
                type="button"
                disabled={disabled}
                onClick={() => setViewMode(mode)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold capitalize transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  active ? 'bg-surface text-text-primary shadow-xs' : 'text-text-muted hover:text-text-primary'
                }`}
              >
                {mode}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          {onReplace && (
            <button
              type="button"
              onClick={onReplace}
              disabled={isProcessing}
              className="px-2.5 py-1 rounded-lg border border-border bg-surface hover:bg-bg-secondary text-[11px] font-semibold text-text-primary disabled:opacity-40 cursor-pointer"
            >
              Replace
            </button>
          )}
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              disabled={isProcessing}
              className="px-2.5 py-1 rounded-lg border border-border bg-surface hover:bg-red-50 hover:text-red-600 hover:border-red-200 text-[11px] font-semibold text-text-secondary disabled:opacity-40 cursor-pointer"
            >
              Remove
            </button>
          )}
          <button
            type="button"
            onClick={openFullscreen}
            className="p-1.5 rounded-lg border border-border bg-surface hover:bg-bg-secondary text-text-secondary hover:text-text-primary cursor-pointer"
            title="Full-screen preview"
            aria-label="Full-screen preview"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Compact Zoom Bar RIGHT above photo preview */}
      <div className="shrink-0">
        <PreviewZoomBar zoom={zoom} onZoomChange={setZoom} min={0.1} max={5} step={0.25} />
      </div>

      {/* Main Comparison Stage — guaranteed full head-to-bottom framing */}
      {renderViewportContent(stageViewportRef, stageRef, stageFit, false)}

      {enhancedUrl && !isProcessing && !enhancedLoadError && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-950/20 px-2.5 py-1 text-[11px]">
          <span className="font-semibold text-emerald-800 dark:text-emerald-300">
            Result ready — drag slider horizontally to compare
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={openFullscreen}
              className="px-2 py-0.5 rounded-md bg-surface border border-border text-text-primary font-semibold hover:bg-bg-secondary cursor-pointer"
            >
              Full View
            </button>
            {onJumpToDownload && (
              <button
                type="button"
                onClick={onJumpToDownload}
                className="lg:hidden px-2 py-0.5 rounded-md bg-accent text-white font-semibold hover:bg-accent-hover cursor-pointer"
              >
                Download
              </button>
            )}
          </div>
        </div>
      )}

      {enhancedLoadError && (
        <div
          className="shrink-0 rounded-lg border border-amber-300/70 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200"
          role="alert"
        >
          Enhanced preview could not be decoded on this device. Showing your original photo — you can still use Download below.
        </div>
      )}

      {/* Processing Message Directly Below Preview Area */}
      {isProcessing && (
        <div
          className="shrink-0 rounded-xl border border-accent/30 bg-accent/8 px-3 py-1.5 text-center"
          role="status"
          aria-live="polite"
        >
          <p className="text-xs sm:text-sm font-bold text-accent tracking-tight animate-pulse">
            Please wait for amazing Result
          </p>
          {progressLabel && (
            <p className="text-[10.5px] text-text-secondary mt-0.5 truncate">
              {progressLabel} · {clampedProgress}%
            </p>
          )}
        </div>
      )}

      {/* Subtle Dimension Meta */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-muted shrink-0 px-0.5">
        <span>{sourceLabel}</span>
        {outputLabel && <span className="font-semibold text-text-secondary">{outputLabel}</span>}
      </div>

      {/* Fullscreen Modal */}
      {isFullscreen && (
        <div
          className="fixed inset-0 z-[120] bg-black/90 flex flex-col p-3 sm:p-5 gap-2.5 sm:gap-3"
          role="dialog"
          aria-modal="true"
          aria-label="Full-screen photo comparison"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-white shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={closeFullscreen}
                className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                aria-label="Back to photo preview"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>
              <span className="text-xs sm:text-sm font-bold truncate">Full View</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {enhancedUrl && (
                <div className="flex items-center gap-1 bg-white/10 p-0.5 rounded-lg">
                  {(['compare', 'original', 'enhanced'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setViewMode(mode)}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold capitalize cursor-pointer ${
                        viewMode === mode ? 'bg-accent text-white' : 'text-white/80 hover:text-white'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={closeFullscreen}
                className="p-1.5 sm:p-2 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                aria-label="Close full-screen preview"
                title="Close full view"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="shrink-0 max-w-sm mx-auto w-full">
            <PreviewZoomBar zoom={zoom} onZoomChange={setZoom} min={0.1} max={5} step={0.25} />
          </div>
          {renderViewportContent(modalViewportRef, modalStageRef, modalFit, true)}
          <div className="sm:hidden shrink-0 flex justify-center pt-0.5">
            <button
              type="button"
              onClick={closeFullscreen}
              className="w-full max-w-xs py-2 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Preview
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
