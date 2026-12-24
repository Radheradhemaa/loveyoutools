import { Download, RotateCcw, CheckCircle2 } from 'lucide-react';
import type { EnhancementResult, SourceImageInfo } from '../types';
import { formatBytes, formatElapsed } from '../utils/imageValidation';

interface DownloadPanelProps {
  result: EnhancementResult;
  sourceInfo: SourceImageInfo;
  isExporting: boolean;
  lastExportLabel: string | null;
  lastExportSizeBytes: number | null;
  onDownloadJpg: () => void;
  onDownloadPng: () => void;
  onDownloadOriginal: () => void;
  onDownloadAgain: () => void;
}

export default function DownloadPanel({
  result,
  sourceInfo,
  isExporting,
  lastExportLabel,
  lastExportSizeBytes,
  onDownloadJpg,
  onDownloadPng,
  onDownloadOriginal,
  onDownloadAgain,
}: DownloadPanelProps) {
  return (
    <div className="rounded-xl border border-emerald-500/35 bg-emerald-50/70 dark:bg-emerald-950/20 p-3 space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          Ready to Export
        </span>
        <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-surface border border-border text-text-primary">
          {result.width} × {result.height} px
        </span>
      </div>

      <div className="grid grid-cols-2 gap-1.5 text-[10px] text-text-secondary">
        <div className="rounded-lg bg-surface/90 border border-border/70 px-2 py-1">
          <span className="text-text-muted block">Processing</span>
          <strong className="text-text-primary">
            {formatElapsed(result.elapsedMs)} · {result.backendUsed.toUpperCase()}
          </strong>
        </div>
        <div className="rounded-lg bg-surface/90 border border-border/70 px-2 py-1">
          <span className="text-text-muted block">Faces</span>
          <strong className="text-text-primary">
            {result.facesRestored}/{result.facesDetected} restored
          </strong>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-1.5">
        <button
          type="button"
          disabled={isExporting}
          onClick={onDownloadJpg}
          className="w-full py-2 px-3 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Download Enhanced JPG ({result.width}×{result.height})
        </button>

        <button
          type="button"
          disabled={isExporting}
          onClick={onDownloadPng}
          className="w-full py-2 px-3 rounded-lg bg-surface hover:bg-bg-secondary border border-border disabled:opacity-50 text-text-primary font-bold flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Download Enhanced PNG (Lossless)
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onDownloadOriginal}
            className="py-1.5 px-2 rounded-lg bg-surface hover:bg-bg-secondary border border-border text-text-secondary font-semibold text-[11px] flex items-center justify-center gap-1 cursor-pointer"
          >
            <Download className="w-3 h-3" /> Original
          </button>
          <button
            type="button"
            disabled={!lastExportLabel || isExporting}
            onClick={onDownloadAgain}
            className="py-1.5 px-2 rounded-lg bg-surface hover:bg-bg-secondary border border-border disabled:opacity-40 text-text-secondary font-semibold text-[11px] flex items-center justify-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> Download Again
          </button>
        </div>
      </div>

      {lastExportLabel && lastExportSizeBytes !== null && (
        <p className="text-[10px] text-emerald-700 dark:text-emerald-300 text-center">
          Saved {lastExportLabel} ({formatBytes(lastExportSizeBytes)}) · Source: {sourceInfo.width}×{sourceInfo.height}
        </p>
      )}
    </div>
  );
}
