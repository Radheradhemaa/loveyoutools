import { Link } from 'react-router-dom';
import { ArrowRight, Star } from 'lucide-react';
import { CATEGORY_NAME_MAP, type ToolItem } from '../data/toolGroups';
import { useWorkspace } from '../contexts/WorkspaceContext';
import { prefetchToolChunk } from '../utils/toolPrefetch';

interface ToolCardProps {
  tool: ToolItem;
  showCategory?: boolean;
  metaText?: string;
  compact?: boolean;
}

const LIGHT_ORANGE_ICON =
  'bg-[#FFF4EC] text-[#F97316] dark:bg-[#2E1D12] dark:text-[#FB923C]';

export default function ToolCard({
  tool,
  showCategory = true,
  metaText,
  compact = false,
}: ToolCardProps) {
  const { isFavorite, toggleFavorite, settings } = useWorkspace();
  const fav = isFavorite(tool.id);
  const isCompact = compact || settings.density === 'compact';
  const catLabel = CATEGORY_NAME_MAP.get(tool.c) || tool.c;

  return (
    <div
      className={`group pb-card relative flex flex-col justify-between bg-surface border border-border hover:border-accent/45 rounded-xl sm:rounded-2xl min-w-0 ${
        isCompact ? 'p-2 sm:p-3.5' : 'p-2 sm:p-4 lg:p-[18px]'
      }`}
    >
      <Link
        to={`/${tool.id}`}
        onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
        onTouchStart={() => prefetchToolChunk(tool.id, tool.c)}
        className="flex-1 flex flex-col min-w-0 focus:outline-none"
      >
        <div
          className={`flex items-start justify-between gap-1 ${
            isCompact ? 'mb-1.5' : 'mb-1.5 sm:mb-3'
          }`}
        >
          <div
            className={`rounded-lg sm:rounded-xl flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${LIGHT_ORANGE_ICON} ${
              isCompact
                ? 'w-7 h-7 text-sm sm:w-9 sm:h-9 sm:text-lg'
                : 'w-8 h-8 text-base sm:w-11 sm:h-11 sm:text-xl'
            }`}
            aria-hidden="true"
          >
            {tool.i}
          </div>
          <span className="sr-only">Open {tool.n}</span>
        </div>

        <h3
          className={`font-bold text-text-primary group-hover:text-accent transition-colors leading-snug line-clamp-2 ${
            isCompact
              ? 'text-[11.5px] sm:text-[14px] mb-0.5 sm:mb-1'
              : 'text-[12px] sm:text-[15px] mb-0.5 sm:mb-1.5'
          }`}
        >
          {tool.n}
        </h3>
        <p
          className={`text-text-secondary leading-snug sm:leading-relaxed ${
            isCompact
              ? 'text-[10px] sm:text-xs line-clamp-2'
              : 'text-[10.5px] sm:text-[13px] line-clamp-2'
          }`}
        >
          {tool.d}
        </p>

        {(showCategory || metaText) && (
          <div
            className={`flex items-center justify-between gap-1 border-t border-border/75 text-[10px] sm:text-[11.5px] font-semibold text-text-secondary ${
              isCompact ? 'mt-1.5 pt-1' : 'mt-2 pt-1.5 sm:mt-3.5 sm:pt-2.5'
            }`}
          >
            <span className="truncate tabular-nums">{metaText || catLabel}</span>
            <span className="inline-flex items-center gap-0.5 text-accent group-hover:text-accent-hover transition-colors shrink-0">
              <span className="hidden sm:inline">Open</span>
              <ArrowRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 transition-transform group-hover:translate-x-0.5" />
            </span>
          </div>
        )}
      </Link>

      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          toggleFavorite(tool.id);
        }}
        aria-label={fav ? `Remove ${tool.n} from favorites` : `Add ${tool.n} to favorites`}
        aria-pressed={fav}
        title={fav ? 'Remove from favorites' : 'Save to favorites'}
        className={`absolute top-2 right-2 sm:top-3 sm:right-3 w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center transition-colors duration-150 cursor-pointer ${
          fav
            ? 'text-accent bg-accent-soft'
            : 'text-text-secondary/55 hover:text-accent hover:bg-accent-soft/60'
        }`}
      >
        <Star className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${fav ? 'fill-current' : ''}`} />
      </button>
    </div>
  );
}
