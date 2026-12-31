import { Link } from 'react-router-dom';
import { ArrowUpRight, Star } from 'lucide-react';
import { CATEGORY_NAME_MAP, type ToolItem } from '../data/toolGroups';
import { useWorkspace } from '../contexts/WorkspaceContext';
import { prefetchToolChunk } from '../utils/toolPrefetch';

interface ToolCardProps {
  tool: ToolItem;
  showCategory?: boolean;
  metaText?: string;
  compact?: boolean;
}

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
      className={`group relative flex flex-col justify-between bg-surface border border-border rounded-xl transition-[border-color,box-shadow] duration-150 hover:border-accent/55 hover:shadow-[0_4px_18px_rgba(23,32,51,0.06)] dark:hover:shadow-[0_4px_18px_rgba(0,0,0,0.35)] min-w-0 ${
        isCompact ? 'p-3' : 'p-3 sm:p-[18px]'
      }`}
    >
      <Link
        to={`/${tool.id}`}
        onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
        onTouchStart={() => prefetchToolChunk(tool.id, tool.c)}
        className="flex-1 flex flex-col min-w-0 focus:outline-none"
      >
        <div className={`flex items-start justify-between gap-2 ${isCompact ? 'mb-2' : 'mb-2 sm:mb-3'}`}>
          <div
            className={`rounded-lg bg-accent-soft flex items-center justify-center shrink-0 ${
              isCompact ? 'w-8 h-8 text-base sm:w-9 sm:h-9 sm:text-lg' : 'w-8 h-8 text-base sm:w-10 sm:h-10 sm:text-xl'
            }`}
            aria-hidden="true"
          >
            {tool.i}
          </div>
          <div className="flex items-center gap-1 pr-7">
            <span className="sr-only">Open {tool.n}</span>
          </div>
        </div>

        <h3
          className={`font-semibold text-text-primary group-hover:text-accent transition-colors leading-snug ${
            isCompact ? 'text-[13.5px] sm:text-[14px] mb-0.5 sm:mb-1' : 'text-[14px] sm:text-[15px] mb-1 sm:mb-1.5'
          }`}
        >
          {tool.n}
        </h3>
        <p
          className={`text-text-secondary leading-relaxed ${
            isCompact ? 'text-[11.5px] sm:text-xs line-clamp-2' : 'text-xs sm:text-[13px] line-clamp-2'
          }`}
        >
          {tool.d}
        </p>

        {(showCategory || metaText) && (
          <div
            className={`flex items-center justify-between gap-2 border-t border-border/75 text-[11px] font-medium text-text-secondary ${
              isCompact ? 'mt-2 pt-2' : 'mt-2.5 pt-2 sm:mt-3.5 sm:pt-2.5'
            }`}
          >
            <span className="truncate tabular-nums">{metaText || `${catLabel} Tool`}</span>
            <span className="inline-flex items-center gap-0.5 text-text-secondary group-hover:text-accent transition-colors shrink-0">
              Open
              <ArrowUpRight className="w-3.5 h-3.5" />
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
        className={`absolute top-2 right-2 sm:top-3 sm:right-3 w-8 h-8 rounded-lg flex items-center justify-center transition-colors duration-150 ${
          fav
            ? 'text-accent bg-accent-soft'
            : 'text-text-secondary/60 hover:text-accent hover:bg-bg-secondary'
        }`}
      >
        <Star className={`w-4 h-4 ${fav ? 'fill-current' : ''}`} />
      </button>
    </div>
  );
}
