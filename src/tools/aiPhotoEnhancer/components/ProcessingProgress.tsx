import React from 'react';
import { AlertTriangle, Check, Loader2, RefreshCw, X } from 'lucide-react';
import { PIPELINE_STAGES, type ProcessingProgressState } from '../types';
import { formatBytes } from '../utils/imageValidation';

interface ProcessingProgressProps {
  progress: ProcessingProgressState | null;
  error: string | null;
  onCancel: () => void;
  onRetry: () => void;
}

export default function ProcessingProgress({
  progress,
  error,
  onCancel,
  onRetry,
}: ProcessingProgressProps) {
  if (error) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-red-200 bg-red-50/90 p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="min-w-0 space-y-1">
            <h3 className="text-sm font-semibold text-red-900">Enhancement could not finish</h3>
            <p className="text-sm text-red-800 leading-relaxed">{error}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-semibold transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!progress) return null;

  const pct = Math.max(0, Math.min(100, progress.overallPercent));

  return (
    <div
      aria-live="polite"
      className="rounded-2xl border border-slate-200 bg-white shadow-sm p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Loader2 className="w-4 h-4 text-[#e8501a] animate-spin shrink-0" />
            <h3 className="text-sm sm:text-base font-semibold text-slate-900">
              {progress.message}
            </h3>
          </div>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {pct}% complete
            {progress.activeBackend && (
              <>
                <span aria-hidden="true" className="mx-1.5">·</span>
                {progress.activeBackend === 'webgpu' ? 'WebGPU' : 'WebAssembly'}
              </>
            )}
            {typeof progress.downloadBytesLoaded === 'number' &&
              typeof progress.downloadBytesTotal === 'number' &&
              progress.downloadBytesTotal > 0 && (
                <>
                  <span aria-hidden="true" className="mx-1.5">·</span>
                  {formatBytes(progress.downloadBytesLoaded)} / {formatBytes(progress.downloadBytesTotal)}
                </>
              )}
          </p>
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8501a]"
        >
          <X className="w-3.5 h-3.5" />
          Cancel
        </button>
      </div>

      {/* Measurable progress bar */}
      <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
        <div
          className="h-full bg-[#e8501a] transition-[width] duration-200 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Pipeline stages list */}
      <ol className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs">
        {PIPELINE_STAGES.map((stage, idx) => {
          const isDone = idx < progress.stageIndex || pct === 100;
          const isCurrent = idx === progress.stageIndex && pct < 100;
          return (
            <li
              key={stage.id}
              className={`flex items-center gap-2 ${
                isCurrent
                  ? 'text-slate-900 font-semibold'
                  : isDone
                    ? 'text-slate-500'
                    : 'text-slate-400'
              }`}
            >
              <span
                className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                  isDone
                    ? 'bg-emerald-100 text-emerald-700'
                    : isCurrent
                      ? 'bg-orange-100 text-[#e8501a]'
                      : 'bg-slate-100 text-slate-400'
                }`}
              >
                {isDone ? (
                  <Check className="w-2.5 h-2.5" />
                ) : isCurrent ? (
                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                ) : (
                  <span className="w-1 h-1 rounded-full bg-current" />
                )}
              </span>
              <span className="truncate">{stage.label}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
