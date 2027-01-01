import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { prefetchToolChunk } from '../utils/toolPrefetch';

interface BlogToolPreviewCardProps {
  tool: {
    id: string;
    n: string;
    d: string;
    i: string;
    b?: string;
    c: string;
  };
  title?: string;
}

export default function BlogToolPreviewCard({ tool, title }: BlogToolPreviewCardProps) {
  const accentBg = tool.b || '#f5f3ef';

  return (
    <div
      className="relative w-full aspect-[16/9] sm:aspect-[2/1] rounded-3xl overflow-hidden shadow-lg border border-border flex items-center justify-center p-4 sm:p-8 select-none"
      style={{
        background: `radial-gradient(circle at 15% 20%, ${accentBg}, transparent 55%), radial-gradient(circle at 85% 80%, ${accentBg}, transparent 55%), var(--color-surface)`,
      }}
      role="region"
      aria-label={title ? `${title} – ${tool.n} preview` : `${tool.n} preview`}
    >
      <div
        className="absolute inset-0 pointer-events-none opacity-40"
        style={{
          backgroundImage: 'radial-gradient(rgba(17, 24, 39, 0.09) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      />

      <div className="relative z-10 w-full max-w-[600px] h-full max-h-[320px] rounded-2xl bg-white dark:bg-[#1a1612] border border-gray-200 dark:border-border shadow-xl overflow-hidden flex flex-col">
        <div className="h-10 sm:h-12 bg-gray-50 dark:bg-bg-secondary border-b border-gray-200 dark:border-border px-3 sm:px-4 flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
            <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-red-500" />
            <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-amber-400" />
            <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-emerald-500" />
          </div>
          <Link
            to={`/${tool.id}`}
            onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
            onTouchStart={() => prefetchToolChunk(tool.id, tool.c)}
            className="flex-1 max-w-[320px] mx-auto h-6 sm:h-7 rounded-full bg-white dark:bg-surface border border-gray-200 dark:border-border px-3 flex items-center justify-center text-[10px] sm:text-xs text-gray-500 dark:text-text-muted hover:text-accent hover:border-accent/40 transition-colors truncate"
          >
            loveyoutools.in/{tool.id}
          </Link>
          <span className="hidden sm:block w-10 shrink-0" aria-hidden="true" />
        </div>

        <div className="flex-1 flex min-h-0">
          <div className="hidden sm:flex w-32 md:w-36 bg-gray-50/90 dark:bg-bg-secondary/60 border-r border-gray-200 dark:border-border p-5 flex-col gap-5 shrink-0" aria-hidden="true">
            <span className="h-2 w-24 rounded-full bg-gray-200 dark:bg-border" />
            <span className="h-2 w-18 rounded-full bg-gray-200 dark:bg-border" />
            <span className="h-2 w-22 rounded-full bg-gray-200 dark:bg-border" />
            <span className="h-2 w-16 rounded-full bg-gray-200 dark:bg-border" />
          </div>

          <div className="flex-1 flex flex-col items-center justify-center text-center px-4 sm:px-6 py-3 sm:py-4 gap-2 sm:gap-2.5 min-w-0">
            <Link
              to={`/${tool.id}`}
              onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
              onTouchStart={() => prefetchToolChunk(tool.id, tool.c)}
              aria-label={`Open ${tool.n}`}
              className="w-12 h-12 sm:w-16 sm:h-16 md:w-20 md:h-20 rounded-2xl flex items-center justify-center text-2xl sm:text-4xl shadow-xs border border-black/5 hover:scale-105 transition-transform shrink-0"
              style={{ backgroundColor: accentBg }}
            >
              {tool.i}
            </Link>

            <h2 className="text-base sm:text-xl md:text-2xl font-extrabold text-gray-900 dark:text-text-primary tracking-tight leading-tight line-clamp-1">
              {tool.n}
            </h2>

            <p className="text-[11px] sm:text-xs text-gray-500 dark:text-text-secondary max-w-[300px] line-clamp-2 leading-snug hidden xs:block">
              {tool.d}
            </p>

            <Link
              to={`/${tool.id}`}
              onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
              onTouchStart={() => prefetchToolChunk(tool.id, tool.c)}
              className="mt-1 inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[42px] px-6 sm:px-7 rounded-full bg-gradient-to-r from-[#FB923C] via-[#F97316] to-[#EA580C] hover:brightness-105 active:scale-95 text-white text-xs sm:text-sm font-semibold shadow-md shadow-orange-500/20 hover:shadow-lg transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
            >
              <span>Open Tool</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
