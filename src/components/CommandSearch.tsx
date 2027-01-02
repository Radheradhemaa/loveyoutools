import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X, Clock, Star, ArrowUpRight, Trash2, CornerDownLeft } from 'lucide-react';
import {
  CATEGORY_NAME_MAP,
  POPULAR_SEARCH_SUGGESTIONS,
  matchTools,
  type ToolItem,
} from '../data/toolGroups';
import { tools } from '../data/tools';
import { useWorkspace } from '../contexts/WorkspaceContext';

export default function CommandSearch() {
  const {
    isSearchOpen,
    searchInitialQuery,
    closeSearch,
    recentSearches,
    saveSearch,
    clearSearchHistory,
    recentTools,
    isFavorite,
    toggleFavorite,
  } = useWorkspace();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (isSearchOpen) {
      setQuery(searchInitialQuery || '');
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isSearchOpen, searchInitialQuery]);

  const results = useMemo<ToolItem[]>(() => {
    if (!query.trim()) {
      const recent = recentTools.slice(0, 4).map((r) => r.tool);
      if (recent.length >= 4) return recent;
      const usedIds = new Set(recent.map((t) => t.id));
      const popular = tools.filter((t) => t.popular && !usedIds.has(t.id)).slice(0, 8 - recent.length);
      return [...recent, ...popular];
    }
    return matchTools(query, tools).slice(0, 14);
  }, [query, recentTools]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isSearchOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isSearchOpen]);

  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-idx="${activeIndex}"]`);
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  if (!isSearchOpen) return null;

  const handleSelectTool = (tool: ToolItem) => {
    if (query.trim().length >= 2) {
      saveSearch(query.trim());
    }
    closeSearch();
    navigate(`/${tool.id}`);
  };

  const handleApplySuggestion = (text: string) => {
    setQuery(text);
    saveSearch(text);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeSearch();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (results.length ? (prev + 1) % results.length : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (results.length ? (prev - 1 + results.length) % results.length : 0));
      return;
    }
    if (e.key === 'Enter' && results[activeIndex]) {
      e.preventDefault();
      handleSelectTool(results[activeIndex]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center px-3 pt-[10vh] sm:pt-[12vh] bg-[#11143A]/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Search tools"
      onClick={closeSearch}
    >
      <div
        className="w-full max-w-2xl bg-surface border border-border rounded-2xl shadow-[0_24px_64px_rgba(15,23,42,0.22)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-border">
          <Search className="w-5 h-5 text-accent shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search tools, features and solutions..."
            className="flex-1 bg-transparent text-[15px] sm:text-base text-text-primary placeholder:text-text-secondary focus:outline-none min-w-0"
            aria-label="Search tools, features and solutions"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-bg-secondary transition-colors"
              aria-label="Clear search query"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={closeSearch}
            className="px-2 py-1 text-[11px] font-medium text-text-secondary border border-border rounded-md hover:text-text-primary transition-colors shrink-0"
          >
            Esc
          </button>
        </div>

        {/* Body */}
        <div ref={listRef} className="max-h-[62vh] overflow-y-auto p-2.5 sm:p-3 space-y-3">
          {/* Recent searches & suggestions when query is empty */}
          {!query.trim() && (
            <div className="px-1.5 space-y-3">
              {recentSearches.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                      Recent searches
                    </span>
                    <button
                      type="button"
                      onClick={clearSearchHistory}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-text-secondary hover:text-error transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                      Clear
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {recentSearches.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => handleApplySuggestion(item)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-bg-secondary text-xs font-medium text-text-primary hover:bg-accent-soft hover:text-accent transition-colors"
                      >
                        <Clock className="w-3 h-3 text-text-secondary" />
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-text-secondary mb-1.5">
                  Popular searches
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {POPULAR_SEARCH_SUGGESTIONS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => handleApplySuggestion(item)}
                      className="px-2.5 py-1.5 rounded-lg border border-border text-xs font-medium text-text-secondary hover:border-accent/50 hover:text-accent transition-colors"
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Results */}
          <div>
            <div className="px-2 pb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
              <span>
                {query.trim()
                  ? `Results (${results.length})`
                  : recentTools.length > 0
                  ? 'Jump back in'
                  : 'Popular tools'}
              </span>
              {query.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    const q = query.trim();
                    saveSearch(q);
                    closeSearch();
                    navigate(`/all?search=${encodeURIComponent(q)}`);
                  }}
                  className="normal-case font-medium text-accent hover:underline"
                >
                  View all matches
                </button>
              )}
            </div>

            {results.length === 0 ? (
              <div className="py-10 px-4 text-center">
                <p className="text-sm font-semibold text-text-primary mb-1">
                  No tools match &ldquo;{query}&rdquo;
                </p>
                <p className="text-xs text-text-secondary mb-4">
                  Try keywords like PDF, compress, passport, QR, EMI, or JSON.
                </p>
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="px-3.5 py-2 rounded-lg bg-bg-secondary text-xs font-semibold text-text-primary hover:bg-border transition-colors"
                >
                  Reset search
                </button>
              </div>
            ) : (
              <div className="space-y-0.5">
                {results.map((tool, idx) => {
                  const selected = idx === activeIndex;
                  const fav = isFavorite(tool.id);
                  const catName = CATEGORY_NAME_MAP.get(tool.c) || tool.c;
                  return (
                    <div
                      key={tool.id}
                      data-idx={idx}
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={`flex items-center gap-3 px-2.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
                        selected
                          ? 'bg-accent-soft/85 dark:bg-accent-soft ring-1 ring-accent/40'
                          : 'hover:bg-bg-secondary/80'
                      }`}
                      onClick={() => handleSelectTool(tool)}
                    >
                      <div
                        className="w-9 h-9 rounded-lg bg-bg-secondary flex items-center justify-center text-lg shrink-0"
                        aria-hidden="true"
                      >
                        {tool.i}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-sm font-semibold truncate ${
                              selected ? 'text-accent' : 'text-text-primary'
                            }`}
                          >
                            {tool.n}
                          </span>
                          <span className="text-[11px] font-medium text-text-secondary shrink-0">
                            {catName}
                          </span>
                        </div>
                        <p className="text-xs text-text-secondary truncate">{tool.d}</p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavorite(tool.id);
                        }}
                        aria-label={fav ? `Remove ${tool.n} from favorites` : `Save ${tool.n}`}
                        className={`p-1.5 rounded-lg transition-colors shrink-0 ${
                          fav ? 'text-accent' : 'text-text-secondary/50 hover:text-accent'
                        }`}
                      >
                        <Star className={`w-4 h-4 ${fav ? 'fill-current' : ''}`} />
                      </button>
                      <ArrowUpRight className="w-4 h-4 text-text-secondary/60 shrink-0" />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer hints */}
        <div className="hidden sm:flex items-center justify-between px-4 py-2.5 border-t border-border bg-bg-secondary/50 text-[11px] text-text-secondary">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1">
              <CornerDownLeft className="w-3 h-3" /> Open tool
            </span>
            <span>↑↓ Navigate</span>
            <span>Esc Close</span>
          </div>
          <span>Searches locally in your browser</span>
        </div>
      </div>
    </div>
  );
}
