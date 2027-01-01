import React, { useCallback, useRef, useState } from 'react';
import { MoveHorizontal, Info } from 'lucide-react';

export interface ComparisonSideMeta {
  label: string;
  detail?: string;
  sizeText?: string;
  dimensions?: string;
  status?: 'neutral' | 'error' | 'success';
}

export interface BeforeAfterSliderProps {
  title?: string;
  subtitle?: string;
  beforeSrc?: string;
  afterSrc?: string;
  beforeAlt?: string;
  afterAlt?: string;
  beforeFilter?: string;
  afterFilter?: string;
  beforeNode?: React.ReactNode;
  afterNode?: React.ReactNode;
  beforeLabel?: string;
  afterLabel?: string;
  beforeMeta?: ComparisonSideMeta;
  afterMeta?: ComparisonSideMeta;
  aspectClass?: string;
  initialPosition?: number;
  disclaimer?: string;
  badgeText?: string;
  /** Optional subtle checkerboard backing for transparent cutout demonstrations */
  checkerboardAfter?: boolean;
  /** Optional object-fit class for image pairs */
  objectPositionClass?: string;
}

export default function BeforeAfterSlider({
  title,
  subtitle,
  beforeSrc,
  afterSrc,
  beforeAlt = 'Before image',
  afterAlt = 'After image',
  beforeFilter,
  afterFilter,
  beforeNode,
  afterNode,
  beforeLabel = 'Before',
  afterLabel = 'After',
  beforeMeta,
  afterMeta,
  aspectClass = 'aspect-[16/10] sm:aspect-[16/9]',
  initialPosition = 50,
  disclaimer,
  badgeText = 'Interactive Comparison',
  checkerboardAfter = false,
  objectPositionClass = 'object-cover object-top',
}: BeforeAfterSliderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<number>(() => Math.min(95, Math.max(5, initialPosition)));
  const [isDragging, setIsDragging] = useState(false);

  const updatePositionFromClientX = useCallback((clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setPosition(Math.min(100, Math.max(0, pct)));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    updatePositionFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    updatePositionFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDragging) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture already released
      }
      setIsDragging(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 4;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      setPosition((p) => Math.max(0, p - step));
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      setPosition((p) => Math.min(100, p + step));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setPosition(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setPosition(100);
    }
  };

  const clamped = Math.round(position * 10) / 10;

  return (
    <figure className="my-8 rounded-3xl border border-border bg-surface shadow-[0_8px_30px_rgba(249,115,22,0.06)] overflow-hidden">
      {(title || subtitle || badgeText) && (
        <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-border/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-gradient-to-r from-[#FFF4EC] via-surface to-surface dark:from-[#2E1D12] dark:via-surface dark:to-surface">
          <div className="min-w-0">
            {badgeText && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-accent-hover dark:text-accent mb-1">
                <MoveHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                {badgeText}
              </span>
            )}
            {title && (
              <h3 className="text-base sm:text-lg font-extrabold text-text-primary leading-snug">
                {title}
              </h3>
            )}
            {subtitle && (
              <p className="text-xs sm:text-sm text-text-secondary mt-0.5 leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setPosition(100)}
              className="px-2.5 py-1 rounded-full text-[11px] font-semibold border border-border bg-surface text-text-secondary hover:border-accent/50 hover:text-accent-hover transition-colors cursor-pointer"
            >
              Show {beforeLabel}
            </button>
            <button
              type="button"
              onClick={() => setPosition(50)}
              className="px-2.5 py-1 rounded-full text-[11px] font-semibold border border-border bg-surface text-text-secondary hover:border-accent/50 hover:text-accent-hover transition-colors cursor-pointer"
            >
              50/50
            </button>
            <button
              type="button"
              onClick={() => setPosition(0)}
              className="px-2.5 py-1 rounded-full text-[11px] font-semibold border border-border bg-surface text-text-secondary hover:border-accent/50 hover:text-accent-hover transition-colors cursor-pointer"
            >
              Show {afterLabel}
            </button>
          </div>
        </div>
      )}

      <div className="p-3 sm:p-5 bg-bg-secondary/50 dark:bg-bg-primary/40">
        <div
          ref={containerRef}
          className={`relative w-full ${aspectClass} rounded-2xl overflow-hidden border border-border select-none touch-none cursor-ew-resize bg-surface shadow-sm`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          {/* After layer (right / base) */}
          <div
            className="absolute inset-0 w-full h-full flex items-center justify-center"
            style={
              checkerboardAfter
                ? {
                    backgroundImage:
                      'linear-gradient(45deg, #f1f5f9 25%, transparent 25%), linear-gradient(-45deg, #f1f5f9 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #f1f5f9 75%), linear-gradient(-45deg, transparent 75%, #f1f5f9 75%)',
                    backgroundSize: '20px 20px',
                    backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
                    backgroundColor: '#ffffff',
                  }
                : undefined
            }
          >
            {afterNode ? (
              afterNode
            ) : afterSrc ? (
              <img
                src={afterSrc}
                alt={afterAlt}
                width={800}
                height={800}
                loading="lazy"
                draggable={false}
                className={`w-full h-full ${objectPositionClass} pointer-events-none`}
                style={afterFilter ? { filter: afterFilter } : undefined}
              />
            ) : null}
          </div>

          {/* Before layer (left / clipped) */}
          <div
            className="absolute inset-0 w-full h-full overflow-hidden flex items-center justify-center"
            style={{
              clipPath: `inset(0 ${100 - clamped}% 0 0)`,
            }}
          >
            {beforeNode ? (
              beforeNode
            ) : beforeSrc ? (
              <img
                src={beforeSrc}
                alt={beforeAlt}
                width={800}
                height={800}
                loading="lazy"
                draggable={false}
                className={`w-full h-full ${objectPositionClass} pointer-events-none`}
                style={beforeFilter ? { filter: beforeFilter } : undefined}
              />
            ) : null}
          </div>

          {/* Corner labels */}
          <div
            className="pointer-events-none absolute top-3 left-3 px-2.5 py-1 rounded-full text-[11px] font-bold tracking-wide bg-[#11143A]/85 text-white backdrop-blur-sm shadow-sm transition-opacity"
            style={{ opacity: clamped < 12 ? 0 : 1 }}
          >
            {beforeLabel}
          </div>
          <div
            className="pointer-events-none absolute top-3 right-3 px-2.5 py-1 rounded-full text-[11px] font-bold tracking-wide bg-gradient-to-r from-[#FB923C] via-[#F97316] to-[#EA580C] text-white shadow-sm transition-opacity"
            style={{ opacity: clamped > 88 ? 0 : 1 }}
          >
            {afterLabel}
          </div>

          {/* Divider line & accessible handle */}
          <div
            className="absolute inset-y-0 w-0.5 bg-white shadow-[0_0_10px_rgba(0,0,0,0.35)] pointer-events-none"
            style={{ left: `${clamped}%`, transform: 'translateX(-50%)' }}
          />
          <div
            role="slider"
            tabIndex={0}
            aria-label={title ? `${title} before and after slider` : 'Before and after image comparison slider'}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(clamped)}
            aria-valuetext={`${Math.round(clamped)}% ${beforeLabel}, ${Math.round(100 - clamped)}% ${afterLabel}`}
            onKeyDown={handleKeyDown}
            style={{ left: `${clamped}%` }}
            className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-gradient-to-br from-[#FB923C] via-[#F97316] to-[#EA580C] border-2 border-white text-white shadow-[0_6px_18px_rgba(249,115,22,0.45)] flex items-center justify-center focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#FB923C]/50 transition-transform active:scale-105 cursor-ew-resize"
          >
            <MoveHorizontal className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
          </div>

          {/* Subtle drag hint */}
          <div className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-[#11143A]/65 text-white/95 text-[10px] font-medium backdrop-blur-sm whitespace-nowrap">
            Drag or use arrow keys to compare
          </div>
        </div>
      </div>

      {/* Metadata strip */}
      {(beforeMeta || afterMeta) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-border border-t border-border bg-surface">
          {beforeMeta && (
            <div className="px-4 sm:px-5 py-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      beforeMeta.status === 'error'
                        ? 'bg-rose-500'
                        : beforeMeta.status === 'success'
                        ? 'bg-emerald-500'
                        : 'bg-slate-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-bold text-text-primary">{beforeMeta.label}</span>
                </div>
                {beforeMeta.detail && (
                  <p className="text-[11px] text-text-secondary mt-0.5 leading-snug">{beforeMeta.detail}</p>
                )}
              </div>
              {(beforeMeta.sizeText || beforeMeta.dimensions) && (
                <div className="text-right shrink-0">
                  {beforeMeta.sizeText && (
                    <div className="text-xs font-extrabold text-text-primary tabular-nums">{beforeMeta.sizeText}</div>
                  )}
                  {beforeMeta.dimensions && (
                    <div className="text-[10px] text-text-muted tabular-nums">{beforeMeta.dimensions}</div>
                  )}
                </div>
              )}
            </div>
          )}
          {afterMeta && (
            <div className="px-4 sm:px-5 py-3 flex items-start justify-between gap-3 bg-[#FFF8F2]/60 dark:bg-[#2E1D12]/30">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      afterMeta.status === 'error'
                        ? 'bg-rose-500'
                        : 'bg-emerald-500'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-bold text-text-primary">{afterMeta.label}</span>
                </div>
                {afterMeta.detail && (
                  <p className="text-[11px] text-text-secondary mt-0.5 leading-snug">{afterMeta.detail}</p>
                )}
              </div>
              {(afterMeta.sizeText || afterMeta.dimensions) && (
                <div className="text-right shrink-0">
                  {afterMeta.sizeText && (
                    <div className="text-xs font-extrabold text-accent-hover dark:text-accent tabular-nums">{afterMeta.sizeText}</div>
                  )}
                  {afterMeta.dimensions && (
                    <div className="text-[10px] text-text-muted tabular-nums">{afterMeta.dimensions}</div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {disclaimer && (
        <figcaption className="px-4 sm:px-5 py-2.5 border-t border-border/70 bg-bg-secondary/60 dark:bg-bg-primary/50 text-[11px] text-text-muted flex items-start gap-2 leading-snug">
          <Info className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" aria-hidden="true" />
          <span>{disclaimer}</span>
        </figcaption>
      )}
    </figure>
  );
}
