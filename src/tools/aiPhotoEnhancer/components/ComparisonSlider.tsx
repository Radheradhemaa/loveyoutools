import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Minimize2,
  MoveHorizontal,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

type ViewMode = 'split' | 'original' | 'enhanced';

interface ComparisonSliderProps {
  originalUrl: string;
  enhancedUrl?: string | null;
  outputWidth?: number;
  outputHeight?: number;
  sourceWidth?: number;
  sourceHeight?: number;
  facesDetected?: number;
  facesRestored?: number;
}

export default function ComparisonSlider({
  originalUrl,
  enhancedUrl,
  outputWidth,
  outputHeight,
  sourceWidth,
  sourceHeight,
  facesDetected,
  facesRestored,
}: ComparisonSliderProps) {
  const [splitPct, setSplitPct] = useState(50);
  const [viewMode, setViewMode] = useState<ViewMode>(enhancedUrl ? 'split' : 'original');
  const [zoom, setZoom] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (enhancedUrl) {
      setViewMode('split');
    } else {
      setViewMode('original');
    }
  }, [enhancedUrl]);

  const updateSplitFromClientX = useCallback((clientX: number) => {
    const el = frameRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.max(0, Math.min(100, pct)));
  }, []);

  useEffect(() => {
    if (!isDragging) return;
    const onMove = (e: PointerEvent) => {
      e.preventDefault();
      updateSplitFromClientX(e.clientX);
    };
    const onUp = () => setIsDragging(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [isDragging, updateSplitFromClientX]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullscreen]);

  const handleZoomIn = () => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))));
  const handleZoomOut = () => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))));
  const handleResetZoom = () => setZoom(1);

  const viewportContent = (
    <div
      className={`flex flex-col ${
        isFullscreen
          ? 'fixed inset-0 z-[100] bg-slate-950 p-4 sm:p-6'
          : 'rounded-2xl bg-slate-100/90 border border-slate-200 overflow-hidden'
      }`}
    >
      {/* Toolbar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 border-b ${
          isFullscreen
            ? 'border-slate-800 bg-slate-900/90 rounded-t-xl text-slate-200'
            : 'border-slate-200 bg-white text-slate-700'
        }`}
      >
        {/* View mode switch */}
        <div
          className={`inline-flex items-center gap-1 p-1 rounded-lg ${
            isFullscreen ? 'bg-slate-800' : 'bg-slate-100'
          }`}
        >
          {enhancedUrl && (
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'split'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : isFullscreen
                    ? 'text-slate-300 hover:text-white'
                    : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Split compare
            </button>
          )}
          <button
            type="button"
            onClick={() => setViewMode('original')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'original'
                ? 'bg-white text-slate-900 shadow-sm'
                : isFullscreen
                  ? 'text-slate-300 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Original
          </button>
          {enhancedUrl && (
            <button
              type="button"
              onClick={() => setViewMode('enhanced')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'enhanced'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : isFullscreen
                    ? 'text-slate-300 hover:text-white'
                    : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Enhanced
            </button>
          )}
        </div>

        {/* Zoom + Fullscreen controls */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Zoom out"
            className="p-2 rounded-lg hover:bg-slate-200/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8501a]"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono tabular-nums min-w-[44px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Zoom in"
            className="p-2 rounded-lg hover:bg-slate-200/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8501a]"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleResetZoom}
            aria-label="Reset zoom"
            title="Reset zoom"
            className="p-2 rounded-lg hover:bg-slate-200/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8501a]"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            aria-label={isFullscreen ? 'Exit full screen' : 'Full screen preview'}
            title={isFullscreen ? 'Exit full screen' : 'Full screen preview'}
            className="p-2 rounded-lg hover:bg-slate-200/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8501a]"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Scrollable zoom canvas stage */}
      <div
        className={`relative overflow-auto flex items-center justify-center p-4 sm:p-6 ${
          isFullscreen ? 'flex-1 bg-slate-950 rounded-b-xl' : 'min-h-[360px] sm:min-h-[480px] max-h-[68vh]'
        }`}
      >
        <div
          ref={frameRef}
          onPointerDown={(e) => {
            if (viewMode !== 'split' || !enhancedUrl) return;
            setIsDragging(true);
            updateSplitFromClientX(e.clientX);
          }}
          style={{
            transform: `scale(${zoom})`,
            transformOrigin: 'center center',
          }}
          className={`relative select-none overflow-hidden rounded-xl shadow-md bg-white max-w-full transition-transform duration-150 ${
            viewMode === 'split' && enhancedUrl ? 'cursor-ew-resize touch-none' : ''
          }`}
        >
          {/* Base layer: Original on Original/Split, Enhanced on Enhanced */}
          {viewMode === 'enhanced' && enhancedUrl ? (
            <img
              src={enhancedUrl}
              alt="Enhanced output preview"
              draggable={false}
              className="block max-w-full max-h-[62vh] w-auto h-auto object-contain"
              referrerPolicy="no-referrer"
            />
          ) : viewMode === 'split' && enhancedUrl ? (
            <>
              {/* Enhanced image fills right / full frame */}
              <img
                src={enhancedUrl}
                alt="Enhanced photograph (right side)"
                draggable={false}
                className="block max-w-full max-h-[62vh] w-auto h-auto object-contain"
                referrerPolicy="no-referrer"
              />
              {/* Original clipped to left side of slider */}
              <div
                className="absolute inset-0 overflow-hidden"
                style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
              >
                <img
                  src={originalUrl}
                  alt="Original photograph (left side)"
                  draggable={false}
                  className="w-full h-full object-contain bg-slate-900/5"
                  referrerPolicy="no-referrer"
                />
              </div>

              {/* Clean divider handle */}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_8px_rgba(0,0,0,0.45)] pointer-events-none"
                style={{ left: `${splitPct}%`, transform: 'translateX(-50%)' }}
              >
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label="Before and after comparison position"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(splitPct)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') setSplitPct((p) => Math.max(0, p - 4));
                    if (e.key === 'ArrowRight') setSplitPct((p) => Math.min(100, p + 4));
                  }}
                  className="pointer-events-auto absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white text-slate-900 shadow-lg border border-slate-200 flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8501a]"
                >
                  <MoveHorizontal className="w-4 h-4" />
                </div>
              </div>

              {/* Subtle labels inside scrims */}
              <span className="pointer-events-none absolute top-3 left-3 px-2.5 py-1 rounded-md bg-black/60 text-white text-[11px] font-medium">
                Original
              </span>
              <span className="pointer-events-none absolute top-3 right-3 px-2.5 py-1 rounded-md bg-[#e8501a]/90 text-white text-[11px] font-medium">
                Enhanced
              </span>
            </>
          ) : (
            <img
              src={originalUrl}
              alt="Original uploaded photograph"
              draggable={false}
              className="block max-w-full max-h-[62vh] w-auto h-auto object-contain"
              referrerPolicy="no-referrer"
            />
          )}
        </div>
      </div>

      {/* Quiet metadata footer bar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs border-t ${
          isFullscreen
            ? 'border-slate-800 bg-slate-900/90 text-slate-300'
            : 'border-slate-200 bg-white text-slate-500'
        }`}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums font-mono">
          {sourceWidth && sourceHeight && (
            <span>
              Source: {sourceWidth} × {sourceHeight} px
            </span>
          )}
          {outputWidth && outputHeight && (
            <>
              <span aria-hidden="true">→</span>
              <span className={isFullscreen ? 'text-white font-semibold' : 'text-slate-900 font-semibold'}>
                Output: {outputWidth} × {outputHeight} px
              </span>
            </>
          )}
        </div>

        {typeof facesDetected === 'number' && enhancedUrl && (
          <div className="tabular-nums">
            Faces detected: {facesDetected}
            {typeof facesRestored === 'number' && (
              <>
                <span aria-hidden="true" className="mx-1.5">·</span>
                Restored: {facesRestored}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return viewportContent;
}
