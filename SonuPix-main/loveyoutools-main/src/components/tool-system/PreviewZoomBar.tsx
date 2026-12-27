import { ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';

interface PreviewZoomBarProps {
  zoom: number;
  onZoomChange: (nextZoom: number) => void;
  min?: number;
  max?: number;
  step?: number;
  className?: string;
}

export default function PreviewZoomBar({
  zoom,
  onZoomChange,
  min = 0.5,
  max = 3,
  step = 0.25,
  className = '',
}: PreviewZoomBarProps) {
  const clamp = (val: number) => Math.round(Math.max(min, Math.min(max, val)) * 100) / 100;
  const pct = Math.round(zoom * 100);
  const progressPct = Math.max(0, Math.min(100, ((zoom - min) / Math.max(0.01, max - min)) * 100));

  return (
    <div
      className={`shrink-0 flex items-center justify-center gap-1 bg-surface/95 backdrop-blur-md px-1.5 py-1 rounded-lg border border-border shadow-2xs w-fit mx-auto ${className}`}
      role="group"
      aria-label="Preview zoom controls"
    >
      <button
        type="button"
        onClick={() => onZoomChange(clamp(zoom - step))}
        disabled={zoom <= min + 0.001}
        className="p-1 hover:bg-bg-secondary disabled:opacity-40 rounded-md transition-colors text-text-primary cursor-pointer disabled:cursor-not-allowed"
        title="Zoom Out"
        aria-label="Zoom out"
      >
        <ZoomOut className="w-3.5 h-3.5" />
      </button>

      <div className="flex flex-col items-center min-w-[42px]">
        <span className="text-[11px] font-bold text-text-primary leading-none tabular-nums">
          {pct}%
        </span>
        <div className="w-full h-0.5 bg-border rounded-full mt-1 overflow-hidden">
          <div
            className="h-full bg-accent transition-all duration-150"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      <button
        type="button"
        onClick={() => onZoomChange(clamp(zoom + step))}
        disabled={zoom >= max - 0.001}
        className="p-1 hover:bg-bg-secondary disabled:opacity-40 rounded-md transition-colors text-text-primary cursor-pointer disabled:cursor-not-allowed"
        title="Zoom In"
        aria-label="Zoom in"
      >
        <ZoomIn className="w-3.5 h-3.5" />
      </button>

      <div className="w-px h-3.5 bg-border mx-0.5" />

      <button
        type="button"
        onClick={() => onZoomChange(1)}
        className="px-1.5 py-1 hover:bg-bg-secondary rounded-md transition-colors text-text-primary flex items-center gap-1 text-[11px] font-bold cursor-pointer"
        title="Reset Zoom to 100%"
        aria-label="Reset zoom"
      >
        <Maximize2 className="w-3 h-3" />
        Reset
      </button>
    </div>
  );
}
