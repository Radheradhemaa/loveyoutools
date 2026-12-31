import { useState, useMemo, useEffect } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  Search,
  ArrowRight,
  ArrowUpRight,
  FileText,
  Image as ImageIcon,
  Sparkles,
  Calculator,
  Clock,
  Star,
  Trash2,
  X,
  ChevronDown,
  BookOpen,
} from 'lucide-react';
import { categories, tools } from '../data/tools';
import {
  AI_TOOL_IDS,
  CATEGORY_NAME_MAP,
  FINANCE_CALC_IDS,
  HEALTH_CALC_IDS,
  PRODUCTIVITY_TOOL_IDS,
  QUICK_ACTION_IDS,
  RECENTLY_ADDED_IDS,
  TOOL_MAP,
  getCategoryCount,
  getGroupCount,
  getRealGroupTools,
  matchTools,
  type ToolItem,
} from '../data/toolGroups';
import { useWorkspace } from '../contexts/WorkspaceContext';
import { formatRelativeTime } from '../utils/recentTools';
import { getCategorySeoCopy } from '../utils/seoCopy';
import { prefetchToolChunk } from '../utils/toolPrefetch';
import ToolCard from '../components/ToolCard';
import SEO from '../components/SEO';

interface ArticleSummary {
  id: string;
  title: string;
  excerpt: string;
  date: string;
  category: string;
}

type SortOption = 'popular' | 'recent' | 'favorites' | 'az';

const HOME_FAQS = [
  {
    q: 'Are all tools on LoveYouTools free to use?',
    a: 'Yes. Every PDF, image, document, calculator, developer, and writing tool on LoveYouTools is free to use in your web browser without creating an account or paying a subscription.',
  },
  {
    q: 'Are my files uploaded to a server?',
    a: 'Most LoveYouTools utilities process your images, PDFs, Word documents, and text locally inside your browser using JavaScript and WebAssembly. Certain optional features (such as downloadable AI models, web fonts, or speed tests) make network requests to load required assets or measure bandwidth.',
  },
  {
    q: 'Do I need to install software or sign up?',
    a: 'No installation or signup is required. Open any tool on desktop, tablet, or smartphone, run your task, and download the result right away.',
  },
  {
    q: 'Which file formats are supported?',
    a: 'Depending on the tool, LoveYouTools supports common document and media formats including PDF, DOCX, JPG, PNG, WebP, SVG, CSV, JSON, XML, and plain text.',
  },
  {
    q: 'Can I use LoveYouTools on mobile phones?',
    a: 'Yes. The interface and tool workspaces are responsive and work on modern Android, iPhone, tablet, and desktop browsers.',
  },
];

const DIRECTORY_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'pdf', label: 'PDF' },
  { id: 'image', label: 'Image' },
  { id: 'group:ai', label: 'AI Tools' },
  { id: 'calculator', label: 'Calculators' },
  { id: 'developer', label: 'Developer' },
  { id: 'text', label: 'Text' },
  { id: 'seo', label: 'SEO' },
  { id: 'generator', label: 'Generator' },
  { id: 'social', label: 'Social' },
];

const RECENT_ADDED_ORDER = new Map(RECENTLY_ADDED_IDS.map((id, idx) => [id, idx]));

function sortTools(list: ToolItem[], sortBy: SortOption, favoriteSet: Set<string>): ToolItem[] {
  const copy = [...list];
  if (sortBy === 'az') {
    return copy.sort((a, b) => a.n.localeCompare(b.n));
  }
  if (sortBy === 'recent') {
    return copy.sort((a, b) => {
      const ra = RECENT_ADDED_ORDER.has(a.id) ? RECENT_ADDED_ORDER.get(a.id)! : 999;
      const rb = RECENT_ADDED_ORDER.has(b.id) ? RECENT_ADDED_ORDER.get(b.id)! : 999;
      if (ra !== rb) return ra - rb;
      return (b.popular ? 1 : 0) - (a.popular ? 1 : 0);
    });
  }
  if (sortBy === 'favorites') {
    return copy.sort((a, b) => {
      const fa = favoriteSet.has(a.id) ? 0 : 1;
      const fb = favoriteSet.has(b.id) ? 0 : 1;
      if (fa !== fb) return fa - fb;
      return (b.popular ? 1 : 0) - (a.popular ? 1 : 0);
    });
  }
  return copy.sort((a, b) => (b.popular ? 1 : 0) - (a.popular ? 1 : 0));
}

function SectionHeading({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
      <div>
        <h2 className="text-lg sm:text-xl font-bold tracking-tight text-text-primary">{title}</h2>
        {subtitle && <p className="text-xs sm:text-sm text-text-secondary mt-0.5">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export default function Home({ categoryProp }: { categoryProp?: string }) {
  const isDirectoryMode = Boolean(categoryProp);
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { favorites, recentTools, clearHistory, openSearch } = useWorkspace();

  const initialQuery = searchParams.get('search') || searchParams.get('q') || '';
  const groupParam = searchParams.get('group') || '';
  const viewParam = searchParams.get('view') || '';

  const [dirSearch, setDirSearch] = useState(initialQuery);
  const [activeFilter, setActiveFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortOption>('popular');
  const [visibleCount, setVisibleCount] = useState(16);
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    setDirSearch(initialQuery);
  }, [initialQuery]);

  // Smooth scroll to #faq when Help Center is clicked
  useEffect(() => {
    if (location.hash === '#faq') {
      requestAnimationFrame(() => {
        const el = document.getElementById('faq');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }, [location.hash]);

  // Lazy load latest blog guides for homepage
  useEffect(() => {
    if (isDirectoryMode) return;
    let active = true;
    import('../data/blog')
      .then((mod) => {
        if (!active) return;
        setArticles(
          mod.blogPosts.slice(0, 3).map((p) => ({
            id: p.id,
            title: p.title,
            excerpt: p.excerpt,
            date: p.date,
            category: p.category,
          }))
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isDirectoryMode]);

  // Reset pagination when filter/sort/search changes
  useEffect(() => {
    setVisibleCount(isDirectoryMode ? 36 : 16);
  }, [activeFilter, sortBy, dirSearch, categoryProp, groupParam, viewParam, isDirectoryMode]);

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
  const favoriteTools = useMemo(
    () => favorites.map((id) => TOOL_MAP.get(id)).filter((t): t is ToolItem => Boolean(t)),
    [favorites]
  );

  const quickActions = useMemo(() => getRealGroupTools(QUICK_ACTION_IDS), []);

  const quickAccessCards = useMemo(
    () => [
      {
        title: 'PDF Tools',
        description: 'Convert, merge, split, sign & compress PDFs.',
        count: getCategoryCount('pdf'),
        to: '/pdf',
        icon: FileText,
        tint: 'bg-orange-50 text-[#FF6B35] dark:bg-[#2A1810] dark:text-[#FF7A47]',
      },
      {
        title: 'Image Tools',
        description: 'Resize, compress, crop & design print sheets.',
        count: getCategoryCount('image'),
        to: '/image',
        icon: ImageIcon,
        tint: 'bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400',
      },
      {
        title: 'AI Tools',
        description: 'Cutouts, upscaling, OCR & text humanizer.',
        count: getGroupCount('ai'),
        to: '/all?group=ai',
        icon: Sparkles,
        tint: 'bg-violet-50 text-violet-600 dark:bg-violet-950/50 dark:text-violet-400',
      },
      {
        title: 'Calculators',
        description: 'Finance, EMI, GST, salary & health metrics.',
        count: getCategoryCount('calculator'),
        to: '/calculator',
        icon: Calculator,
        tint: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400',
      },
    ],
    []
  );

  const formattedDate = useMemo(() => {
    try {
      return new Date().toLocaleDateString(undefined, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
      });
    } catch {
      return '';
    }
  }, []);

  // Compute filtered list for homepage explorer
  const homepageFilteredTools = useMemo(() => {
    let base: ToolItem[] = tools;
    if (activeFilter === 'group:ai') {
      base = getRealGroupTools(AI_TOOL_IDS);
    } else if (activeFilter !== 'all') {
      base = tools.filter((t) => t.c === activeFilter);
    }
    const matched = dirSearch.trim() ? matchTools(dirSearch, base) : base;
    return sortTools(matched, sortBy, favoriteSet);
  }, [activeFilter, dirSearch, sortBy, favoriteSet]);

  // Compute directory mode list
  const directoryTools = useMemo(() => {
    if (!isDirectoryMode) return [];
    let base: ToolItem[] = tools;
    if (viewParam === 'favorites') {
      base = favoriteTools;
    } else if (viewParam === 'recent') {
      base = recentTools.map((r) => r.tool);
    } else if (categoryProp === 'all' && groupParam) {
      if (groupParam === 'ai') base = getRealGroupTools(AI_TOOL_IDS);
      else if (groupParam === 'finance') base = getRealGroupTools(FINANCE_CALC_IDS);
      else if (groupParam === 'health') base = getRealGroupTools(HEALTH_CALC_IDS);
      else if (groupParam === 'productivity') base = getRealGroupTools(PRODUCTIVITY_TOOL_IDS);
    } else if (categoryProp && categoryProp !== 'all') {
      base = tools.filter((t) => t.c === categoryProp);
    }

    const matched = dirSearch.trim() ? matchTools(dirSearch, base) : base;
    // Preserve recency order on recent view when not searching
    if (viewParam === 'recent' && !dirSearch.trim() && sortBy === 'popular') {
      return matched;
    }
    return sortTools(matched, sortBy, favoriteSet);
  }, [
    isDirectoryMode,
    viewParam,
    favoriteTools,
    recentTools,
    categoryProp,
    groupParam,
    dirSearch,
    sortBy,
    favoriteSet,
  ]);

  // SEO Schema for homepage
  const homeFaqSchema = useMemo(
    () => ({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: HOME_FAQS.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
    }),
    []
  );

  // ---------------- DIRECTORY MODE (/all, /pdf, /image, etc.) ----------------
  if (isDirectoryMode) {
    const activeCatObj = categories.find((c) => c.id === categoryProp);
    const groupMeta: Record<string, { title: string; desc: string }> = {
      ai: {
        title: 'AI Tools',
        desc: 'Browser-ready background removal, photo enhancement, OCR, and writing utilities.',
      },
      finance: {
        title: 'Finance Tools',
        desc: 'EMI, GST, FD, RD, PPF, EPF, gratuity, salary, and business margin calculators.',
      },
      health: {
        title: 'Health Tools',
        desc: 'BMI, pregnancy timeline, due date, ovulation, and menstrual cycle calculators.',
      },
      productivity: {
        title: 'Productivity Tools',
        desc: 'Document editors, resume makers, invoices, letterheads, and printable card studios.',
      },
    };

    let pageTitle = `${activeCatObj?.name || 'All'} Tools`;
    let pageDesc = `Browse free browser-based ${(activeCatObj?.name || 'online').toLowerCase()} utilities.`;
    let canonicalUrl = `https://loveyoutools.in/${categoryProp}`;

    if (viewParam === 'favorites') {
      pageTitle = 'Favorite Tools';
      pageDesc = 'Your saved LoveYouTools shortcuts stored locally in this browser.';
      canonicalUrl = 'https://loveyoutools.in/all?view=favorites';
    } else if (viewParam === 'recent') {
      pageTitle = 'Recently Used Tools';
      pageDesc = 'Quickly reopen the tools you used most recently in this browser.';
      canonicalUrl = 'https://loveyoutools.in/all?view=recent';
    } else if (categoryProp === 'all' && groupParam && groupMeta[groupParam]) {
      pageTitle = groupMeta[groupParam].title;
      pageDesc = groupMeta[groupParam].desc;
      canonicalUrl = `https://loveyoutools.in/all?group=${groupParam}`;
    } else if (categoryProp && categoryProp !== 'all') {
      const catSeo = getCategorySeoCopy(categoryProp);
      pageTitle = catSeo.h1 || `${activeCatObj?.name || ''} Tools`;
      pageDesc = catSeo.description || pageDesc;
    } else {
      pageTitle = 'All Online Tools';
      pageDesc = `Explore all ${tools.length} free browser-based PDF, image, AI, developer, writing, and calculator tools.`;
    }

    const recentMetaMap = new Map(recentTools.map((r) => [r.tool.id, r.lastAccessed]));
    const collectionSchema = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: pageTitle,
      description: pageDesc,
      url: canonicalUrl,
    };
    const breadcrumbSchema = {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://loveyoutools.in/' },
        { '@type': 'ListItem', position: 2, name: pageTitle, item: canonicalUrl },
      ],
    };

    const handleSearchInput = (value: string) => {
      setDirSearch(value);
      const next = new URLSearchParams(searchParams);
      if (value.trim()) next.set('search', value);
      else next.delete('search');
      setSearchParams(next, { replace: true });
    };

    const shownTools = directoryTools.slice(0, visibleCount);

    return (
      <div className="max-w-[1360px] mx-auto px-2.5 sm:px-6 lg:px-8 py-3.5 sm:py-8 space-y-4 sm:space-y-6">
        <SEO
          title={`${pageTitle} – LoveYouTools`}
          description={pageDesc}
          url={canonicalUrl}
          schema={[collectionSchema, breadcrumbSchema]}
        />

        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5 sm:gap-4">
          <div>
            <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight text-text-primary leading-tight">
              {pageTitle}
            </h1>
            <p className="text-xs sm:text-sm text-text-secondary mt-1 max-w-2xl">{pageDesc}</p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs font-medium text-text-secondary tabular-nums">
              {directoryTools.length} {directoryTools.length === 1 ? 'tool' : 'tools'}
            </span>
            {viewParam === 'recent' && recentTools.length > 0 && (
              <button
                type="button"
                onClick={clearHistory}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-secondary hover:text-error hover:border-error/40 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear history
              </button>
            )}
          </div>
        </div>

        {/* Search + Sort Bar */}
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={dirSearch}
              onChange={(e) => handleSearchInput(e.target.value)}
              placeholder={`Search in ${pageTitle.toLowerCase()}...`}
              aria-label={`Search in ${pageTitle}`}
              className="w-full h-11 pl-10 pr-10 rounded-xl bg-surface border border-border text-sm text-text-primary placeholder:text-text-secondary focus:outline-none focus:border-accent transition-colors"
            />
            {dirSearch && (
              <button
                type="button"
                onClick={() => handleSearchInput('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-text-secondary hover:text-text-primary"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="dir-sort" className="text-xs font-medium text-text-secondary whitespace-nowrap">
              Sort by
            </label>
            <select
              id="dir-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="h-11 px-3 pr-8 rounded-xl bg-surface border border-border text-sm font-medium text-text-primary focus:outline-none focus:border-accent"
            >
              <option value="popular">Popular</option>
              <option value="recent">Recently Added</option>
              <option value="favorites">Favorites</option>
              <option value="az">A – Z</option>
            </select>
          </div>
        </div>

        {/* Category Links (only on main /all and category routes) */}
        {!viewParam && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {DIRECTORY_FILTERS.map((f) => {
              const isGroup = f.id.startsWith('group:');
              const target = isGroup ? `/all?group=${f.id.slice(6)}` : `/${f.id}`;
              const isActive = isGroup
                ? categoryProp === 'all' && groupParam === f.id.slice(6)
                : categoryProp === f.id && !groupParam;
              return (
                <Link
                  key={f.id}
                  to={target}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors shrink-0 ${
                    isActive
                      ? 'bg-accent text-white'
                      : 'bg-surface border border-border text-text-secondary hover:text-text-primary hover:border-accent/40'
                  }`}
                >
                  {f.label}
                </Link>
              );
            })}
          </div>
        )}

        {/* Tool Grid / Empty State */}
        {shownTools.length === 0 ? (
          <div className="bg-surface border border-border rounded-2xl py-14 px-6 text-center">
            <div className="w-12 h-12 rounded-xl bg-accent-soft text-accent flex items-center justify-center mx-auto mb-3">
              {viewParam === 'favorites' ? (
                <Star className="w-5 h-5" />
              ) : viewParam === 'recent' ? (
                <Clock className="w-5 h-5" />
              ) : (
                <Search className="w-5 h-5" />
              )}
            </div>
            <h2 className="text-base font-bold text-text-primary mb-1">
              {viewParam === 'favorites'
                ? 'No favorite tools saved yet'
                : viewParam === 'recent'
                ? 'No recently used tools yet'
                : 'No matching tools found'}
            </h2>
            <p className="text-sm text-text-secondary max-w-md mx-auto mb-5">
              {viewParam === 'favorites'
                ? 'Click the star icon on any tool card or tool page to pin it here for quick access.'
                : viewParam === 'recent'
                ? 'Open any tool and it will appear here automatically for quick return access.'
                : `We could not find any tool matching "${dirSearch}".`}
            </p>
            <div className="flex items-center justify-center gap-3">
              {dirSearch && (
                <button
                  type="button"
                  onClick={() => handleSearchInput('')}
                  className="px-4 py-2.5 rounded-xl border border-border bg-bg text-sm font-semibold text-text-primary hover:border-accent/50 transition-colors"
                >
                  Reset search
                </button>
              )}
              <Link
                to="/all"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-sm font-semibold transition-colors"
              >
                Explore Tools
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-4">
              {shownTools.map((tool) => {
                const accessedAt = recentMetaMap.get(tool.id);
                const metaText =
                  viewParam === 'recent' && accessedAt
                    ? `Used ${formatRelativeTime(accessedAt)}`
                    : undefined;
                return <ToolCard key={tool.id} tool={tool} metaText={metaText} />;
              })}
            </div>

            {directoryTools.length > visibleCount && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + 36)}
                  className="px-5 py-2.5 rounded-xl bg-surface border border-border hover:border-accent/50 text-sm font-semibold text-text-primary transition-colors tabular-nums"
                >
                  Show more tools ({directoryTools.length - visibleCount} remaining)
                </button>
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  // ---------------- DASHBOARD OVERVIEW HOMEPAGE (/) ----------------
  const visibleHomeTools = homepageFilteredTools.slice(0, visibleCount);
  const recentTopSix = recentTools.slice(0, 6);

  return (
    <div className="max-w-[1360px] mx-auto px-2.5 sm:px-6 lg:px-8 py-3 sm:py-7 space-y-5 sm:space-y-10">
      <SEO
        title="LoveYouTools – Free Online PDF, Image, AI & Calculator Workspace"
        description={`Everything you need to convert, edit, create and calculate in one clean workspace. Access ${tools.length} free browser-based tools with no signup.`}
        url="https://loveyoutools.in/"
        schema={[homeFaqSchema]}
      />

      {/* 1. WELCOME SECTION */}
      <section className="bg-surface border border-border rounded-xl sm:rounded-2xl p-3.5 sm:p-7">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 sm:gap-5">
          <div className="max-w-2xl">
            {formattedDate && (
              <div className="text-[11px] sm:text-xs font-medium text-text-secondary mb-1 sm:mb-1.5 tabular-nums">
                {formattedDate}
              </div>
            )}
            <h1 className="text-xl sm:text-3xl lg:text-[34px] font-extrabold tracking-tight text-text-primary leading-tight">
              Your Digital Workspace
            </h1>
            <p className="text-xs sm:text-[15px] text-text-secondary mt-1.5 sm:mt-2 leading-relaxed">
              Everything you need to convert, edit, create and calculate – all in one place.
            </p>
          </div>

          <div className="w-full lg:max-w-md space-y-2 sm:space-y-2.5">
            <button
              type="button"
              onClick={() => openSearch('')}
              className="w-full h-10 sm:h-12 px-3 sm:px-4 rounded-xl bg-bg border border-border hover:border-accent/60 flex items-center gap-2.5 sm:gap-3 text-left text-xs sm:text-sm text-text-secondary transition-colors"
              aria-label="Search tools, features and solutions"
            >
              <Search className="w-4 h-4 text-accent shrink-0" />
              <span className="flex-1 truncate">Search tools, features and solutions...</span>
              <kbd className="hidden sm:inline-flex px-1.5 py-0.5 rounded border border-border bg-surface text-[10px] font-semibold font-mono text-text-secondary">
                Ctrl K
              </kbd>
            </button>
            <div className="flex items-center justify-between text-[11px] sm:text-xs text-text-secondary px-0.5 sm:px-1">
              <span className="tabular-nums">{tools.length} browser-based tools</span>
              <span>Free &middot; No signup</span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. QUICK ACCESS CARDS (4 Cards, 2-col on mobile) */}
      <section aria-label="Quick access categories">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4">
          {quickAccessCards.map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.title}
                to={card.to}
                className="group bg-surface border border-border rounded-xl sm:rounded-2xl p-3 sm:p-5 hover:border-accent/55 hover:shadow-[0_6px_20px_rgba(23,32,51,0.06)] dark:hover:shadow-[0_6px_20px_rgba(0,0,0,0.3)] transition-[border-color,box-shadow] duration-150 flex flex-col justify-between min-w-0"
              >
                <div>
                  <div className="flex items-start justify-between gap-1.5 sm:gap-2 mb-2 sm:mb-3">
                    <div
                      className={`w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl flex items-center justify-center shrink-0 ${card.tint}`}
                    >
                      <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <ArrowUpRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-text-secondary/50 group-hover:text-accent transition-colors shrink-0 mt-0.5 sm:mt-1" />
                  </div>
                  <h2 className="text-[13.5px] sm:text-base font-bold text-text-primary group-hover:text-accent transition-colors leading-snug">
                    {card.title}
                  </h2>
                  <p className="text-[11px] sm:text-[13px] text-text-secondary mt-0.5 sm:mt-1 leading-relaxed line-clamp-2">
                    {card.description}
                  </p>
                </div>
                <div className="mt-2 sm:mt-3 pt-2 sm:pt-2.5 border-t border-border/75 flex items-center justify-between text-[11px] sm:text-xs font-medium text-text-secondary">
                  <span className="tabular-nums">{card.count} tools</span>
                  <span className="text-accent font-semibold hidden sm:inline">Explore</span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* 3. QUICK ACTIONS */}
      <section>
        <SectionHeading
          title="What would you like to do?"
          subtitle="Jump straight into your most common daily workflows."
          action={
            <Link
              to="/all"
              className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-accent hover:underline"
            >
              Browse all tools <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          }
        />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
          {quickActions.map((tool) => (
            <Link
              key={tool.id}
              to={`/${tool.id}`}
              onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
              onTouchStart={() => prefetchToolChunk(tool.id, tool.c)}
              className="group flex items-center gap-2 sm:gap-3 bg-surface border border-border rounded-xl px-2.5 py-2 sm:px-4 sm:py-3.5 min-h-[46px] sm:min-h-[56px] hover:border-accent/55 transition-colors min-w-0"
            >
              <span
                className="w-7 h-7 sm:w-9 sm:h-9 rounded-lg bg-accent-soft flex items-center justify-center text-base sm:text-lg shrink-0"
                aria-hidden="true"
              >
                {tool.i}
              </span>
              <span className="text-[12px] sm:text-[13.5px] font-semibold text-text-primary group-hover:text-accent transition-colors leading-tight line-clamp-2 min-w-0">
                {tool.n}
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* 4. RECENTLY USED TOOLS & FAVORITES */}
      <section className="grid grid-cols-1 xl:grid-cols-2 gap-5 sm:gap-6">
        {/* Recently Used */}
        <div className="bg-surface border border-border rounded-2xl p-4 sm:p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3.5">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-accent" />
              <h2 className="text-[15px] sm:text-base font-bold text-text-primary">
                Recently Used
              </h2>
            </div>
            {recentTopSix.length > 0 ? (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={clearHistory}
                  className="text-xs font-medium text-text-secondary hover:text-error transition-colors"
                >
                  Clear
                </button>
                <Link
                  to="/all?view=recent"
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  View all
                </Link>
              </div>
            ) : null}
          </div>

          {recentTopSix.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 px-4 rounded-xl bg-bg/70">
              <p className="text-sm font-semibold text-text-primary mb-1">No recent tools yet</p>
              <p className="text-xs text-text-secondary max-w-xs">
                Open any tool and your last 6 tools will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {recentTopSix.map(({ tool, lastAccessed }) => (
                <Link
                  key={tool.id}
                  to={`/${tool.id}`}
                  onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
                  className="group flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-bg transition-colors min-w-0"
                >
                  <span
                    className="w-9 h-9 rounded-lg bg-accent-soft flex items-center justify-center text-lg shrink-0"
                    aria-hidden="true"
                  >
                    {tool.i}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-semibold text-text-primary group-hover:text-accent truncate transition-colors">
                      {tool.n}
                    </div>
                    <div className="text-[11px] text-text-secondary tabular-nums">
                      {formatRelativeTime(lastAccessed)}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Favorites */}
        <div className="bg-surface border border-border rounded-2xl p-4 sm:p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3.5">
            <div className="flex items-center gap-2">
              <Star className="w-4 h-4 text-accent fill-accent" />
              <h2 className="text-[15px] sm:text-base font-bold text-text-primary">
                Favorite Tools
              </h2>
            </div>
            {favoriteTools.length > 0 && (
              <Link
                to="/all?view=favorites"
                className="text-xs font-semibold text-accent hover:underline"
              >
                View all ({favoriteTools.length})
              </Link>
            )}
          </div>

          {favoriteTools.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 px-4 rounded-xl bg-bg/70">
              <p className="text-sm font-semibold text-text-primary mb-1">Pin your go-to tools</p>
              <p className="text-xs text-text-secondary max-w-xs mb-3.5">
                Tap the star icon on any tool card to keep it right here on your dashboard.
              </p>
              <Link
                to="/all"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors"
              >
                Explore Tools
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {favoriteTools.slice(0, 6).map((tool) => (
                <Link
                  key={tool.id}
                  to={`/${tool.id}`}
                  onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
                  className="group flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-bg transition-colors min-w-0"
                >
                  <span
                    className="w-9 h-9 rounded-lg bg-accent-soft flex items-center justify-center text-lg shrink-0"
                    aria-hidden="true"
                  >
                    {tool.i}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-semibold text-text-primary group-hover:text-accent truncate transition-colors">
                      {tool.n}
                    </div>
                    <div className="text-[11px] text-text-secondary">
                      {CATEGORY_NAME_MAP.get(tool.c) || tool.c}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 5. ALL TOOLS DIRECTORY */}
      <section id="directory">
        <SectionHeading
          title="All Tools Directory"
          subtitle="Filter by category, search by name, or sort by popularity and favorites."
          action={
            <span className="text-xs font-medium text-text-secondary tabular-nums">
              Showing {visibleHomeTools.length} of {homepageFilteredTools.length}
            </span>
          }
        />

        {/* Controls */}
        <div className="flex flex-col md:flex-row gap-3 mb-4">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={dirSearch}
              onChange={(e) => setDirSearch(e.target.value)}
              placeholder="Filter tools by name, category, or task..."
              aria-label="Filter tools directory"
              className="w-full h-11 pl-10 pr-10 rounded-xl bg-surface border border-border text-sm text-text-primary placeholder:text-text-secondary focus:outline-none focus:border-accent transition-colors"
            />
            {dirSearch && (
              <button
                type="button"
                onClick={() => setDirSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-text-secondary hover:text-text-primary"
                aria-label="Clear filter"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="home-sort" className="text-xs font-medium text-text-secondary">
              Sort
            </label>
            <select
              id="home-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="h-11 px-3 pr-8 rounded-xl bg-surface border border-border text-sm font-medium text-text-primary focus:outline-none focus:border-accent"
            >
              <option value="popular">Popular</option>
              <option value="recent">Recently Added</option>
              <option value="favorites">Favorites</option>
              <option value="az">A – Z</option>
            </select>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2 mb-3">
          {DIRECTORY_FILTERS.map((f) => {
            const active = activeFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setActiveFilter(f.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors shrink-0 ${
                  active
                    ? 'bg-accent text-white'
                    : 'bg-surface border border-border text-text-secondary hover:text-text-primary hover:border-accent/40'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        {visibleHomeTools.length === 0 ? (
          <div className="bg-surface border border-border rounded-2xl py-12 px-6 text-center">
            <p className="text-sm font-semibold text-text-primary mb-1">No tools match this filter</p>
            <p className="text-xs text-text-secondary mb-4">
              Try clearing your search or switching back to All categories.
            </p>
            <button
              type="button"
              onClick={() => {
                setDirSearch('');
                setActiveFilter('all');
              }}
              className="px-4 py-2 rounded-xl bg-accent text-white text-xs font-semibold hover:bg-accent-hover transition-colors"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-4">
              {visibleHomeTools.map((tool) => (
                <ToolCard key={tool.id} tool={tool} />
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 mt-5">
              {homepageFilteredTools.length > visibleCount && (
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + 24)}
                  className="px-5 py-2.5 rounded-xl bg-surface border border-border hover:border-accent/55 text-sm font-semibold text-text-primary transition-colors tabular-nums"
                >
                  Load more ({homepageFilteredTools.length - visibleCount} remaining)
                </button>
              )}
              <Link
                to="/all"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-sm font-semibold text-accent hover:bg-accent-soft transition-colors"
              >
                Open full directory
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </>
        )}
      </section>

      {/* 6. BLOG & GUIDES */}
      {articles.length > 0 && (
        <section>
          <SectionHeading
            title="Guides & Tutorials"
            subtitle="Practical step-by-step walkthroughs for documents, images, and forms."
            action={
              <Link
                to="/blog"
                className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-accent hover:underline"
              >
                All guides <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            }
          />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {articles.map((post) => (
              <Link
                key={post.id}
                to={`/blog/${post.id}`}
                className="group bg-surface border border-border rounded-2xl p-5 hover:border-accent/55 transition-colors flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-text-secondary mb-2 tabular-nums">
                    <BookOpen className="w-3.5 h-3.5 text-accent" />
                    <span>{post.category}</span>
                    <span>&middot;</span>
                    <span>{post.date}</span>
                  </div>
                  <h3 className="font-bold text-[15px] text-text-primary group-hover:text-accent transition-colors leading-snug mb-2">
                    {post.title}
                  </h3>
                  <p className="text-[13px] text-text-secondary leading-relaxed line-clamp-2">
                    {post.excerpt}
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-accent">
                  Read guide <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* 7. HELP CENTER / FAQ */}
      <section id="faq" className="scroll-mt-20">
        <SectionHeading
          title="Help Center & FAQs"
          subtitle="Clear answers about free access, browser processing, and supported formats."
        />
        <div className="bg-surface border border-border rounded-2xl divide-y divide-border overflow-hidden">
          {HOME_FAQS.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={faq.q}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="w-full flex items-center justify-between gap-3 sm:gap-4 px-3.5 sm:px-5 py-3 sm:py-4 text-left hover:bg-bg/70 transition-colors"
                >
                  <span className="font-semibold text-[13px] sm:text-sm text-text-primary">{faq.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-text-secondary shrink-0 transition-transform duration-150 ${
                      isOpen ? 'rotate-180 text-accent' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-3.5 sm:px-5 pb-3.5 sm:pb-4 text-xs sm:text-sm text-text-secondary leading-relaxed">
                    {faq.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
