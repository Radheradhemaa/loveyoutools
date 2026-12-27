interface AiScannerOverlayProps {
  statusText?: string;
}

export default function AiScannerOverlay({ statusText }: AiScannerOverlayProps) {
  return (
    <div
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden rounded-[inherit] bg-slate-950/20 flex items-center justify-center"
      aria-live="polite"
      aria-label={statusText || 'Processing subject'}
    >
      {/* Subtle detection grid */}
      <div className="ai-scanner-grid absolute inset-0 opacity-20" />

      {/* Animated Magic Star (text hidden per request) */}
      <div className="relative flex items-center justify-center w-24 h-24 sm:w-28 sm:h-28">
        {/* Soft ambient glow */}
        <div className="ai-magic-glow absolute inset-0 rounded-full" />

        {/* Main 4-point magic star */}
        <svg
          viewBox="0 0 64 64"
          className="ai-magic-star-main relative w-14 h-14 sm:w-16 sm:h-16 drop-shadow-[0_0_18px_rgba(255,140,66,0.9)]"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="lyt-magic-star-grad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="48%" stopColor="#fde047" />
              <stop offset="100%" stopColor="#f97316" />
            </linearGradient>
          </defs>
          <path
            d="M32 4 C34.5 22 42 29.5 60 32 C42 34.5 34.5 42 32 60 C29.5 42 22 34.5 4 32 C22 29.5 29.5 22 32 4 Z"
            fill="url(#lyt-magic-star-grad)"
          />
        </svg>

        {/* Orbiting twinkling mini stars */}
        <svg
          viewBox="0 0 24 24"
          className="ai-magic-star-sm-1 absolute top-2 right-2 w-5 h-5 sm:w-6 sm:h-6"
          aria-hidden="true"
        >
          <path
            d="M12 1 C13 8.5 15.5 11 23 12 C15.5 13 13 15.5 12 23 C11 15.5 8.5 13 1 12 C8.5 11 11 8.5 12 1 Z"
            fill="#ffffff"
          />
        </svg>
        <svg
          viewBox="0 0 24 24"
          className="ai-magic-star-sm-2 absolute bottom-3 left-2 w-4 h-4 sm:w-5 sm:h-5"
          aria-hidden="true"
        >
          <path
            d="M12 1 C13 8.5 15.5 11 23 12 C15.5 13 13 15.5 12 23 C11 15.5 8.5 13 1 12 C8.5 11 11 8.5 12 1 Z"
            fill="#fde68a"
          />
        </svg>
        <svg
          viewBox="0 0 24 24"
          className="ai-magic-star-sm-3 absolute top-4 left-3 w-3 h-3 sm:w-3.5 sm:h-3.5"
          aria-hidden="true"
        >
          <path
            d="M12 1 C13 8.5 15.5 11 23 12 C15.5 13 13 15.5 12 23 C11 15.5 8.5 13 1 12 C8.5 11 11 8.5 12 1 Z"
            fill="#fdba74"
          />
        </svg>
      </div>
    </div>
  );
}
