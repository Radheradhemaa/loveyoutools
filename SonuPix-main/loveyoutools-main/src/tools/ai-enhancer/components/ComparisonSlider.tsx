import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, X, MoveHorizontal } from 'lucide-react';
import PreviewZoomBar from '../../../components/tool-system/PreviewZoomBar';

type ViewMode = 'compare' | 'original' | 'enhanced';

interface ComparisonSliderProps {
  originalUrl: string;
  enhancedUrl: string | null;
  isProcessing?: boolean;
  progress?: number;
  progressLabel?: string;
  sourceLabel?: string;
  outputLabel?: string;
  onReplace?: () => void;
  onRemove?: () => void;
  onJumpToDownload?: () => void;
}

export default function ComparisonSlider({
  originalUrl,
  enhancedUrl,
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
  const stageRef = useRef<HTMLDivElement>(null);
  const modalStageRef = useRef<HTMLDivElement>(null);

  // Switch automatically to Compare when an enhanced image arrives and reset decode error
  useEffect(() => {
    setEnhancedLoadError(false);
    if (enhancedUrl) {
      setViewMode('compare');
      setZoom(1);
      setSliderPos(50);
    } else {
      setViewMode('original');
    }
  }, [enhancedUrl]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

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
      {/* Subtle GPU-composited AI scan sweep behind the circular meter */}
      <div className="ai-scanner-grid absolute inset-0 opacity-25" />
      <div className="ai-scanner-sweep">
        <div className="ai-scanner-band">
          <div className="ai-scanner-beam" />
        </div>
      </div>

      {/* Round circular progress indicator with live percentage (no backdrop-blur for mobile WebView safety) */}
      <div className="relative z-10 w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-black/80 shadow-2xl flex items-center justify-center">
        {/* Subtle outer spinning shimmer ring so motion stays alive at every percentage */}
        <div
          className="absolute -inset-1.5 rounded-full border-2 border-transparent border-t-[#ff7a45]/90 border-r-[#ff7a45]/40 animate-spin"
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
            stroke="#ff6b35"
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

  const renderViewportContent = (
    containerRef: React.RefObject<HTMLDivElement | null>,
    maxHeightClass: string,
    isModal = false
  ) => {
    const activeEnhanced = Boolean(enhancedUrl) && !enhancedLoadError;
    const effectiveMode: ViewMode = activeEnhanced ? viewMode : 'original';
    // Avoid nested scroll traps on mobile when not zoomed in
    const scrollClass = isModal || zoom > 1 ? 'overflow-auto' : 'overflow-visible lg:overflow-auto';

    return (
      <div className={`w-full flex-1 min-h-[220px] ${scrollClass} bg-[#f1f5f9] dark:bg-bg-secondary/60 rounded-xl border border-border flex items-start lg:items-center justify-center p-2 sm:p-3`}>
        <div
          className="transition-transform duration-150 flex justify-center max-w-full"
          style={zoom !== 1 ? { transform: `scale(${zoom})`, transformOrigin: 'top center' } : undefined}
        >
          {effectiveMode === 'compare' && enhancedUrl && !enhancedLoadError ? (
            <div
              ref={containerRef}
              onPointerDown={(e) => {
                const el = containerRef.current;
                if (!el) return;
                const rect = el.getBoundingClientRect();
                const handleX = rect.left + (sliderPos / 100) * rect.width;
                const nearHandle = Math.abs(e.clientX - handleX) <= 28;
                dragStateRef.current = {
                  active: true,
                  pointerId: e.pointerId,
                  startX: e.clientX,
                  startY: e.clientY,
                  mode: nearHandle || isModal ? 'slider' : 'pending',
                };
                if (nearHandle || isModal) {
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
                  if (dx < 6 && dy < 6) return;
                  if (dx > dy) {
                    drag.mode = 'slider';
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      // Ignore
                    }
                  } else {
                    drag.mode = 'scroll';
                    return;
                  }
                }

                scheduleSliderUpdate(e.clientX, containerRef.current);
              }}
              onPointerUp={resetDragState}
              onPointerCancel={resetDragState}
              className={`relative select-none ${isModal ? 'touch-none' : 'touch-pan-y'} rounded-lg overflow-hidden shadow-lg bg-white cursor-ew-resize inline-block min-w-[140px] min-h-[120px] max-w-full ${maxHeightClass}`}
            >
              {/* Right layer: Enhanced (defines layout size) */}
              <img
                src={enhancedUrl}
                alt="Enhanced photo"
                draggable={false}
                decoding="async"
                onError={() => setEnhancedLoadError(true)}
                className={`block w-auto h-auto min-w-[140px] min-h-[120px] max-w-full object-contain pointer-events-none ${maxHeightClass}`}
              />

              {/* Left layer: Original clipped cleanly from left to sliderPos */}
              <div
                className="absolute inset-0 overflow-hidden pointer-events-none"
                style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
              >
                <img
                  src={originalUrl}
                  alt="Original photo"
                  draggable={false}
                  decoding="async"
                  className="block w-full h-full object-contain pointer-events-none"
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
            <div className="relative rounded-lg overflow-hidden shadow-md bg-white inline-block min-w-[140px] min-h-[120px] max-w-full">
              <img
                src={effectiveMode === 'enhanced' && enhancedUrl && !enhancedLoadError ? enhancedUrl : originalUrl}
                alt={effectiveMode === 'enhanced' && !enhancedLoadError ? 'Enhanced photo' : 'Original photo'}
                draggable={false}
                onError={() => {
                  if (effectiveMode === 'enhanced' && enhancedUrl) {
                    setEnhancedLoadError(true);
                  }
                }}
                className={`block w-auto h-auto min-w-[140px] min-h-[120px] max-w-full object-contain ${maxHeightClass}`}
              />
              <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/65 text-white text-[10px] font-bold">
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
    <div className="flex flex-col gap-2 h-full min-h-0">
      {/* Top Preview Action Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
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
            onClick={() => setIsFullscreen(true)}
            className="p-1.5 rounded-lg border border-border bg-surface hover:bg-bg-secondary text-text-secondary hover:text-text-primary cursor-pointer"
            title="Full-screen preview"
            aria-label="Full-screen preview"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Compact Zoom Bar RIGHT above photo preview */}
      <PreviewZoomBar zoom={zoom} onZoomChange={setZoom} min={0.5} max={3} step={0.25} />

      {/* Main Comparison Stage */}
      {renderViewportContent(stageRef, 'max-h-[60vh] lg:max-h-[68vh]')}

      {enhancedUrl && !isProcessing && !enhancedLoadError && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-950/20 px-2.5 py-1.5 text-[11px]">
          <span className="font-semibold text-emerald-800 dark:text-emerald-300">
            Result ready — drag slider horizontally to compare
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsFullscreen(true)}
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
          className="shrink-0 rounded-xl border border-accent/30 bg-accent/8 px-3 py-2 text-center"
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
          className="fixed inset-0 z-[120] bg-black/85 flex flex-col p-3 sm:p-5 gap-3"
          role="dialog"
          aria-modal="true"
          aria-label="Full-screen photo comparison"
        >
          <div className="flex items-center justify-between text-white shrink-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold">Full-Screen Preview</span>
              {enhancedUrl && (
                <div className="flex items-center gap-1 bg-white/10 p-0.5 rounded-lg">
                  {(['compare', 'original', 'enhanced'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setViewMode(mode)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold capitalize cursor-pointer ${
                        viewMode === mode ? 'bg-accent text-white' : 'text-white/80 hover:text-white'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              className="p-2 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              aria-label="Close full-screen preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="shrink-0 max-w-sm mx-auto w-full">
            <PreviewZoomBar zoom={zoom} onZoomChange={setZoom} min={0.5} max={3} step={0.25} />
          </div>
          {renderViewportContent(modalStageRef, 'max-h-[78vh]', true)}
        </div>
      )}
    </div>
  );
}
