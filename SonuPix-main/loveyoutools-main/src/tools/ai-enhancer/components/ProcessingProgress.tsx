import {
  CheckCircle2,
  Circle,
  Loader2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  MinusCircle,
} from 'lucide-react';
import type { ProcessingProgressState } from '../types';
import { formatBytes, formatElapsed } from '../utils/imageValidation';

interface ProcessingProgressProps {
  state: ProcessingProgressState;
  onCancel: () => void;
  onRetry: () => void;
}

export default function ProcessingProgress({
  state,
  onCancel,
  onRetry,
}: ProcessingProgressProps) {
  const showPanel = state.isProcessing || Boolean(state.error) || state.progress === 100;
  if (!showPanel) return null;

  return (
    <div className="rounded-xl border border-border bg-bg-secondary/50 p-3 space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-bold text-text-primary truncate flex items-center gap-1.5">
            {state.isProcessing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
            ) : state.error ? (
              <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            )}
            {state.error ? 'Enhancement Failed' : state.stageLabel}
          </p>
          {state.detail && !state.error && (
            <p className="text-[10px] text-text-muted truncate mt-0.5">{state.detail}</p>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {state.backend !== 'uninitialized' && (
            <span className="px-1.5 py-0.5 rounded bg-surface border border-border text-[9px] font-bold uppercase text-text-secondary">
              {state.backend}
            </span>
          )}
          <span className="font-mono font-bold text-[11px] tabular-nums text-text-primary">
            {Math.round(state.progress)}%
          </span>
        </div>
      </div>

      {/* Measurable Progress Bar */}
      <div className="w-full h-1.5 rounded-full bg-surface overflow-hidden border border-border/60">
        <div
          className={`h-full transition-all duration-150 ${
            state.error ? 'bg-red-500' : state.progress === 100 ? 'bg-emerald-500' : 'bg-accent'
          }`}
          style={{ width: `${Math.max(0, Math.min(100, state.progress))}%` }}
        />
      </div>

      {/* Model Download Bytes (when actively downloading) */}
      {state.downloadBytesTotal && state.downloadBytesLoaded !== undefined && state.isProcessing && (
        <div className="flex items-center justify-between text-[10px] text-text-muted font-mono">
          <span>Model cache download</span>
          <span>
            {formatBytes(state.downloadBytesLoaded)} / {formatBytes(state.downloadBytesTotal)}
          </span>
        </div>
      )}

      {/* Stage Checklist */}
      <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
        {state.stages.map((st) => (
          <div key={st.id} className="flex items-center justify-between gap-2 text-[10px]">
            <span className="flex items-center gap-1.5 min-w-0 truncate">
              {st.status === 'done' && <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />}
              {st.status === 'active' && <Loader2 className="w-3 h-3 animate-spin text-accent shrink-0" />}
              {st.status === 'warning' && <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0" />}
              {st.status === 'skipped' && <MinusCircle className="w-3 h-3 text-text-muted/60 shrink-0" />}
              {st.status === 'pending' && <Circle className="w-3 h-3 text-text-muted/40 shrink-0" />}
              <span
                className={
                  st.status === 'active'
                    ? 'font-bold text-text-primary'
                    : st.status === 'skipped'
                    ? 'text-text-muted/70'
                    : 'text-text-secondary'
                }
              >
                {st.label}
              </span>
            </span>
            {st.detail && (
              <span className="text-text-muted truncate max-w-[115px] text-right">{st.detail}</span>
            )}
          </div>
        ))}
      </div>

      {/* Error Box */}
      {state.error && (
        <div className="rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/30 p-2 text-[11px] text-red-700 dark:text-red-300 space-y-2">
          <p>{state.error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" /> Retry Enhancement
          </button>
        </div>
      )}

      {/* Warnings */}
      {state.warnings.length > 0 && !state.error && (
        <div className="rounded-lg border border-amber-300/70 bg-amber-50 dark:bg-amber-950/25 p-2 space-y-1 text-[10px] text-amber-800 dark:text-amber-200">
          {state.warnings.map((w, i) => (
            <p key={i} className="flex items-start gap-1.5">
              <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
              <span>{w}</span>
            </p>
          ))}
        </div>
      )}

      {/* Elapsed + Cancel */}
      <div className="flex items-center justify-between pt-0.5 text-[10px] text-text-muted">
        <span>Elapsed: {formatElapsed(state.elapsedMs)}</span>
        {state.isProcessing && (
          <button
            type="button"
            onClick={onCancel}
            className="px-2.5 py-1 rounded-md border border-border bg-surface hover:bg-red-50 hover:text-red-600 text-[10px] font-semibold cursor-pointer"
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
