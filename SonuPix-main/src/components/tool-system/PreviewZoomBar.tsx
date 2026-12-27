import { ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';

interface PreviewZoomBarProps {
  zoom: number;
  onZoomChange: (nextZoom: number) => void;
  min?: number;
  max?: number;
  step?: number;
  resetValue?: number;
  className?: string;
}

export default function PreviewZoomBar({
  zoom,
  onZoomChange,
  min = 0.1,
  max = 5,
  step = 0.25,
  resetValue = 1,
  className = '',
}: PreviewZoomBarProps) {
  const clamp = (val: number) => Math.round(Math.max(min, Math.min(max, val)) * 100) / 100;
  const pct = Math.round(zoom * 100);
  const progressPct = Math.max(0, Math.min(100, ((zoom - min) / Math.max(0.01, max - min)) * 100));
  const downStep = zoom <= 0.5 ? Math.min(step, 0.1) : step;
  const upStep = zoom < 0.5 ? Math.min(step, 0.1) : step;

  return (
    <div
      className={`shrink-0 flex items-center justify-center gap-0.5 bg-surface/95 backdrop-blur-md px-1 py-0.5 rounded-md border border-border shadow-2xs w-fit mx-auto ${className}`}
      role="group"
      aria-label="Preview zoom controls"
    >
      <button
        type="button"
        onClick={() => onZoomChange(clamp(zoom - downStep))}
        disabled={zoom <= min + 0.001}
        className="p-0.5 hover:bg-bg-secondary disabled:opacity-40 rounded transition-colors text-text-primary cursor-pointer disabled:cursor-not-allowed"
        title={`Zoom Out (min ${Math.round(min * 100)}%)`}
        aria-label="Zoom out"
      >
        <ZoomOut className="w-3 h-3" />
      </button>

      <div className="flex flex-col items-center min-w-[36px]">
        <span className="text-[10px] font-bold text-text-primary leading-none tabular-nums">
          {pct}%
        </span>
        <div className="w-full h-0.5 bg-border rounded-full mt-0.5 overflow-hidden">
          <div
            className="h-full bg-accent transition-all duration-150"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      <button
        type="button"
        onClick={() => onZoomChange(clamp(zoom + upStep))}
        disabled={zoom >= max - 0.001}
        className="p-0.5 hover:bg-bg-secondary disabled:opacity-40 rounded transition-colors text-text-primary cursor-pointer disabled:cursor-not-allowed"
        title={`Zoom In (max ${Math.round(max * 100)}%)`}
        aria-label="Zoom in"
      >
        <ZoomIn className="w-3 h-3" />
      </button>

      <div className="w-px h-3 bg-border mx-0.5" />

      <button
        type="button"
        onClick={() => onZoomChange(resetValue)}
        className="px-1 py-0.5 hover:bg-bg-secondary rounded transition-colors text-text-primary flex items-center gap-0.5 text-[10px] font-bold cursor-pointer"
        title={`Reset Zoom to ${Math.round(resetValue * 100)}%`}
        aria-label="Reset zoom"
      >
        <Maximize2 className="w-2.5 h-2.5" />
        {resetValue === 1 ? 'Fit' : `${Math.round(resetValue * 100)}%`}
      </button>
    </div>
  );
}
