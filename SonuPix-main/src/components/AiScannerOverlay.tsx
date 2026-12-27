import { Sparkles } from 'lucide-react';

interface AiScannerOverlayProps {
  statusText?: string;
}

function sanitizeMagicStatus(raw?: string): string {
  if (!raw) return 'Removing background...';
  const lower = raw.toLowerCase();
  if (
    lower.includes('model') ||
    lower.includes('modnet') ||
    lower.includes('rmbg') ||
    lower.includes('mediapipe') ||
    lower.includes('onnx') ||
    lower.includes('wasm') ||
    lower.includes('webgpu') ||
    lower.includes('gpu') ||
    lower.includes('worker') ||
    lower.includes('engine') ||
    lower.includes('neural') ||
    lower.includes('segment') ||
    lower.includes('download') ||
    lower.includes('fetch') ||
    lower.includes('init') ||
    lower.includes('load') ||
    lower.includes('analyz') ||
    lower.includes('optimiz') ||
    lower.includes('prepar') ||
    /\bai\b/.test(lower)
  ) {
    return 'Removing background...';
  }
  if (lower.includes('refin') || lower.includes('hair') || lower.includes('edge')) {
    return 'Refining edges...';
  }
  if (lower.includes('final')) {
    return 'Finishing magic...';
  }
  return 'Removing background...';
}

const SPARKLE_STARS = [
  { top: '22%', left: '24%', size: 18, delay: '0s', duration: '1.7s', color: '#FEF08A' },
  { top: '26%', left: '74%', size: 15, delay: '0.45s', duration: '1.5s', color: '#FFFFFF' },
  { top: '46%', left: '16%', size: 13, delay: '0.9s', duration: '1.8s', color: '#FDBA74' },
  { top: '52%', left: '82%', size: 16, delay: '0.25s', duration: '1.6s', color: '#FEF08A' },
  { top: '70%', left: '28%', size: 12, delay: '0.7s', duration: '1.9s', color: '#FFFFFF' },
  { top: '68%', left: '71%', size: 14, delay: '1.15s', duration: '1.55s', color: '#FDBA74' },
  { top: '16%', left: '52%', size: 11, delay: '0.6s', duration: '1.75s', color: '#FFFFFF' },
];

function FourPointStar({ size, color, className, style }: { size: number; color: string; className?: string; style?: React.CSSProperties }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      style={style}
      aria-hidden="true"
    >
      <path
        d="M12 1.5C12.55 7.45 16.55 11.45 22.5 12C16.55 12.55 12.55 16.55 12 22.5C11.45 16.55 7.45 12.55 1.5 12C7.45 11.45 11.45 7.45 12 1.5Z"
        fill={color}
      />
    </svg>
  );
}

export default function AiScannerOverlay({ statusText }: AiScannerOverlayProps) {
  const friendlyText = sanitizeMagicStatus(statusText);

  return (
    <div
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden rounded-[inherit] bg-slate-950/30 backdrop-blur-[1.5px]"
      aria-live="polite"
      aria-label={friendlyText}
    >
      {/* Warm pulsing ambient magic glow */}
      <div className="magic-star-aura absolute inset-0" />

      {/* Center hero magic star cluster */}
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative flex items-center justify-center w-24 h-24 sm:w-28 sm:h-28">
          {/* Soft orbiting sparkles */}
          <div className="magic-star-ring absolute inset-0">
            <FourPointStar size={14} color="#FFFFFF" className="absolute top-0 left-1/2 -translate-x-1/2" />
            <FourPointStar size={11} color="#FEF08A" className="absolute bottom-2 left-2" />
            <FourPointStar size={10} color="#FDBA74" className="absolute bottom-2 right-2" />
          </div>

          {/* Center radiant 4-point magic star */}
          <div className="magic-star-main relative flex items-center justify-center">
            <FourPointStar size={44} color="#FFFFFF" />
            <FourPointStar size={26} color="#FEF08A" className="absolute" />
          </div>
        </div>
      </div>

      {/* Scattered twinkling stars across preview */}
      {SPARKLE_STARS.map((star, idx) => (
        <FourPointStar
          key={idx}
          size={star.size}
          color={star.color}
          className="magic-star-twinkle absolute -translate-x-1/2 -translate-y-1/2"
          style={{
            top: star.top,
            left: star.left,
            animationDelay: star.delay,
            animationDuration: star.duration,
          }}
        />
      ))}

      {/* Clean friendly status pill */}
      <div className="absolute inset-x-2 bottom-2.5 sm:bottom-3 flex justify-center">
        <div className="inline-flex items-center gap-1.5 sm:gap-2 px-3 py-1.5 rounded-full bg-slate-950/75 text-white border border-amber-200/30 backdrop-blur-md shadow-lg max-w-full">
          <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0 animate-pulse" />
          <span className="text-[11px] sm:text-xs font-semibold tracking-tight truncate">
            {friendlyText}
          </span>
        </div>
      </div>
    </div>
  );
}
