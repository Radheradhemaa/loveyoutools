import { ScanLine } from 'lucide-react';

interface AiScannerOverlayProps {
  statusText?: string;
}

export default function AiScannerOverlay({ statusText }: AiScannerOverlayProps) {
  return (
    <div
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden rounded-[inherit] bg-slate-950/20"
      aria-live="polite"
      aria-label={statusText || 'Scanning subject and removing background'}
    >
      {/* Subtle detection grid */}
      <div className="ai-scanner-grid absolute inset-0 opacity-35" />

      {/* Viewfinder corner reticles */}
      <div className="absolute top-2 left-2 w-4 h-4 sm:w-5 sm:h-5 border-t-2 border-l-2 border-accent rounded-tl-sm" />
      <div className="absolute top-2 right-2 w-4 h-4 sm:w-5 sm:h-5 border-t-2 border-r-2 border-accent rounded-tr-sm" />
      <div className="absolute bottom-2 left-2 w-4 h-4 sm:w-5 sm:h-5 border-b-2 border-l-2 border-accent rounded-bl-sm" />
      <div className="absolute bottom-2 right-2 w-4 h-4 sm:w-5 sm:h-5 border-b-2 border-r-2 border-accent rounded-br-sm" />

      {/* Compositor-only sweeping laser scanner */}
      <div className="ai-scanner-sweep">
        <div className="ai-scanner-band">
          <div className="ai-scanner-beam" />
        </div>
      </div>

      {/* Compact status label */}
      <div className="absolute inset-x-2 bottom-2.5 sm:bottom-3 flex justify-center">
        <div className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg bg-slate-950/85 text-white border border-white/15 backdrop-blur-sm shadow-lg max-w-full">
          <ScanLine className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-accent shrink-0" />
          <span className="text-[11px] sm:text-xs font-semibold tracking-tight truncate">
            {statusText || 'Scanning subject...'}
          </span>
        </div>
      </div>
    </div>
  );
}
