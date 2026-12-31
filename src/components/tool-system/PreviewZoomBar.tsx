import { ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';

interface PreviewZoomBarProps {
  zoom: number;
  onZoomChange: (nextZoom: number) => void;
  min?: number;
  max?: number;
  step?: number;
  resetValue?: number;
  showSlider?: boolean;
  onFit?: () => void;
  fitLabel?: string;
  className?: string;
}

export default function PreviewZoomBar({
  zoom,
  onZoomChange,
  min = 0.1,
  max = 5,
  step = 0.25,
  resetValue = 1,
  showSlider = true,
  onFit,
  fitLabel,
  className = '',
}: PreviewZoomBarProps) {
  const clamp = (val: number) => Math.round(Math.max(min, Math.min(max, val)) * 100) / 100;
  const pct = Math.round(zoom * 100);
  const sliderStep = max - min <= 1 ? 0.01 : 0.05;
  const downStep = zoom <= 0.5 ? Math.min(step, 0.1) : step;
  const upStep = zoom < 0.5 ? Math.min(step, 0.1) : step;

  const handleReset = () => {
    if (onFit) onFit();
    else onZoomChange(resetValue);
  };

  return (
    <div
      className={`shrink-0 flex items-center justify-center gap-1 sm:gap-1.5 bg-surface/95 backdrop-blur-md px-1.5 sm:px-2 py-1 rounded-xl border border-border shadow-xs w-fit max-w-full mx-auto ${className}`}
      role="group"
      aria-label="Preview zoom controls"
      data-no-double-tap="true"
    >
      <button
        type="button"
        onClick={() => onZoomChange(clamp(zoom - downStep))}
        disabled={zoom <= min + 0.001}
        className="w-7 h-7 sm:w-6 sm:h-6 flex items-center justify-center hover:bg-bg-secondary active:bg-border disabled:opacity-35 rounded-lg transition-colors text-text-primary cursor-pointer disabled:cursor-not-allowed shrink-0"
        title={`Zoom Out (min ${Math.round(min * 100)}%)`}
        aria-label="Zoom out"
      >
        <ZoomOut className="w-3.5 h-3.5" />
      </button>

      {showSlider && (
        <input
          type="range"
          min={min}
          max={max}
          step={sliderStep}
          value={Math.max(min, Math.min(max, zoom))}
          onChange={(e) => onZoomChange(clamp(parseFloat(e.target.value)))}
          aria-label="Zoom level"
          className="preview-zoom-slider w-16 sm:w-24 shrink-0"
        />
      )}

      <button
        type="button"
        onClick={() => onZoomChange(clamp(1))}
        className="text-[10.5px] sm:text-[11px] font-bold min-w-[38px] px-1 py-0.5 text-center text-text-primary hover:text-accent rounded transition-colors cursor-pointer tabular-nums shrink-0"
        title="Tap to reset zoom to 100%"
        aria-label={`Zoom ${pct}%, tap to reset to 100%`}
      >
        {pct}%
      </button>

      <button
        type="button"
        onClick={() => onZoomChange(clamp(zoom + upStep))}
        disabled={zoom >= max - 0.001}
        className="w-7 h-7 sm:w-6 sm:h-6 flex items-center justify-center hover:bg-bg-secondary active:bg-border disabled:opacity-35 rounded-lg transition-colors text-text-primary cursor-pointer disabled:cursor-not-allowed shrink-0"
        title={`Zoom In (max ${Math.round(max * 100)}%)`}
        aria-label="Zoom in"
      >
        <ZoomIn className="w-3.5 h-3.5" />
      </button>

      <div className="w-px h-4 bg-border mx-0.5 shrink-0" />

      <button
        type="button"
        onClick={handleReset}
        className="h-7 sm:h-6 px-1.5 sm:px-2 hover:bg-bg-secondary active:bg-border rounded-lg transition-colors text-text-primary flex items-center gap-1 text-[10.5px] font-bold cursor-pointer whitespace-nowrap shrink-0"
        title={fitLabel || `Fit / Reset Zoom to ${Math.round(resetValue * 100)}%`}
        aria-label={fitLabel || 'Fit to screen'}
      >
        <Maximize2 className="w-3 h-3" />
        <span>{fitLabel || (resetValue === 1 ? 'Fit' : `${Math.round(resetValue * 100)}%`)}</span>
      </button>
    </div>
  );
}
