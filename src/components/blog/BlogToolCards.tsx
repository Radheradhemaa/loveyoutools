import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { tools } from '../../data/tools';
import { prefetchToolChunk } from '../../utils/toolPrefetch';

interface BlogToolCardsProps {
  toolIds: string[];
  heading?: string;
  subheading?: string;
}

export default function BlogToolCards({
  toolIds,
  heading = 'Recommended Free Tools',
  subheading = 'Try these related browser tools directly—no sign-up needed.',
}: BlogToolCardsProps) {
  const uniqueTools = Array.from(new Set(toolIds))
    .map((id) => tools.find((t) => t.id === id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));

  if (!uniqueTools.length) return null;

  return (
    <section id="recommended-tools" className="my-10 scroll-mt-24">
      <div className="mb-5">
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#FFF4EC] dark:bg-[#2E1D12] text-accent-hover dark:text-accent text-[11px] font-bold uppercase tracking-wider mb-2">
          Try It Live
        </span>
        <h2 className="text-2xl sm:text-3xl font-extrabold text-text-primary tracking-tight">
          {heading}
        </h2>
        <p className="text-sm sm:text-base text-text-secondary mt-1">
          {subheading}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {uniqueTools.map((tool) => (
          <Link
            key={tool.id}
            to={`/${tool.id}`}
            onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
            onTouchStart={() => prefetchToolChunk(tool.id, tool.c)}
            className="group rounded-2xl border border-border bg-surface p-4 sm:p-5 flex flex-col gap-3 shadow-[0_4px_16px_rgba(17,20,58,0.03)] hover:border-accent/50 hover:-translate-y-0.5 hover:shadow-[0_12px_28px_rgba(249,115,22,0.12)] transition-all"
          >
            <div className="flex items-start justify-between gap-3">
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center text-2xl shrink-0 border border-black/5 shadow-xs"
                style={{ backgroundColor: tool.b || '#FFF4EC' }}
                aria-hidden="true"
              >
                {tool.i}
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#FFF4EC] dark:bg-[#2E1D12] text-accent-hover dark:text-accent">
                Free Tool
              </span>
            </div>

            <div className="flex-1 min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold text-text-primary group-hover:text-accent-hover dark:group-hover:text-accent transition-colors leading-snug">
                {tool.n}
              </h3>
              <p className="text-xs text-text-secondary mt-1 leading-relaxed line-clamp-2">
                {tool.d}
              </p>
            </div>

            <span className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl bg-gradient-to-r from-[#FB923C] via-[#F97316] to-[#EA580C] text-white text-xs font-bold shadow-xs group-hover:shadow-md transition-all">
              <span>Open Tool</span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
