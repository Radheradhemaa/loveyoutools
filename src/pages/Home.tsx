import { useState, useMemo, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Search,
  ArrowRight,
  Clock,
  Star,
  Trash2,
  X,
  ChevronDown,
  BookOpen,
  Image as ImageIcon,
  FileText,
  Type,
  Code2,
  LayoutGrid,
  Sparkles,
  Calculator,
  SearchCode,
  Wand2,
  Share2,
  TrendingUp,
  HeartPulse,
  Briefcase,
} from 'lucide-react';
import { categories, tools } from '../data/tools';
import {
  AI_TOOL_IDS,
  FINANCE_CALC_IDS,
  HEALTH_CALC_IDS,
  PRODUCTIVITY_TOOL_IDS,
  RECENTLY_ADDED_IDS,
  getCategoryCount,
  getGroupCount,
  getRealGroupTools,
  matchTools,
  type ToolItem,
} from '../data/toolGroups';
import { useWorkspace } from '../contexts/WorkspaceContext';
import { formatRelativeTime } from '../utils/recentTools';
import { getCategorySeoCopy } from '../utils/categorySeoCopy';
import { prefetchToolChunk } from '../utils/toolPrefetch';
import ToolCard from '../components/ToolCard';
import SEO from '../components/SEO';
import heroLaptopImg from '../assets/images/hero_laptop_orange.webp';
import promoTrophyImg from '../assets/images/promo_trophy_orange.webp';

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

const POPULAR_TOOL_IDS = [
  'image-compressor',
  'pdf-to-jpg',
  'jpg-to-pdf',
  'qr-code-generator',
  'word-counter',
  'password-generator',
  'json-formatter-validator',
];

const LIGHT_ORANGE_ICON =
  'bg-[#FFF4EC] text-[#F97316] dark:bg-[#2E1D12] dark:text-[#FB923C]';

const ALL_CATEGORY_CARDS = [
  { id: 'image', label: 'Image Tools', desc: 'Compress, resize, crop & edit photos.', to: '/image', icon: ImageIcon, count: () => getCategoryCount('image') },
  { id: 'pdf', label: 'PDF Tools', desc: 'Merge, split, convert, sign & edit PDFs.', to: '/pdf', icon: FileText, count: () => getCategoryCount('pdf') },
  { id: 'ai', label: 'AI Tools', desc: 'Background removal, OCR & photo enhance.', to: '/all?group=ai', icon: Sparkles, count: () => getGroupCount('ai') },
  { id: 'calculator', label: 'Calculators', desc: 'EMI, GST, salary, age & health math.', to: '/calculator', icon: Calculator, count: () => getCategoryCount('calculator') },
  { id: 'developer', label: 'Developer Tools', desc: 'JSON, XML, SQL, JWT, regex & encoders.', to: '/developer', icon: Code2, count: () => getCategoryCount('developer') },
  { id: 'text', label: 'Text Tools', desc: 'Word counter, diff checker & formatters.', to: '/text', icon: Type, count: () => getCategoryCount('text') },
  { id: 'seo', label: 'SEO Tools', desc: 'Meta tags, sitemaps, robots & keywords.', to: '/seo', icon: SearchCode, count: () => getCategoryCount('seo') },
  { id: 'generator', label: 'Generators', desc: 'QR codes, barcodes, passwords & more.', to: '/generator', icon: Wand2, count: () => getCategoryCount('generator') },
  { id: 'social', label: 'Social Tools', desc: 'Captions, bios, hashtags & post helpers.', to: '/social', icon: Share2, count: () => getCategoryCount('social') },
  { id: 'finance', label: 'Finance Tools', desc: 'FD, RD, PPF, EPF, loan & GST planning.', to: '/all?group=finance', icon: TrendingUp, count: () => getGroupCount('finance') },
  { id: 'health', label: 'Health Tools', desc: 'BMI, pregnancy, ovulation & period trackers.', to: '/all?group=health', icon: HeartPulse, count: () => getGroupCount('health') },
  { id: 'productivity', label: 'Productivity', desc: 'Resume, invoice, letterhead & card studios.', to: '/all?group=productivity', icon: Briefcase, count: () => getGroupCount('productivity') },
];

const HOME_CATEGORY_TABS = [
  { id: 'all', label: 'All Tools', icon: LayoutGrid },
  { id: 'image', label: 'Image', icon: ImageIcon },
  { id: 'pdf', label: 'PDF', icon: FileText },
  { id: 'group:ai', label: 'AI Tools', icon: Sparkles },
  { id: 'calculator', label: 'Calculator', icon: Calculator },
  { id: 'developer', label: 'Developer', icon: Code2 },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'seo', label: 'SEO', icon: SearchCode },
  { id: 'generator', label: 'Generator', icon: Wand2 },
  { id: 'social', label: 'Social', icon: Share2 },
  { id: 'group:finance', label: 'Finance', icon: TrendingUp },
  { id: 'group:health', label: 'Health', icon: HeartPulse },
  { id: 'group:productivity', label: 'Productivity', icon: Briefcase },
];

const DIRECTORY_FILTERS = [
  { id: 'all', label: 'All Tools' },
  { id: 'image', label: 'Image' },
  { id: 'pdf', label: 'PDF' },
  { id: 'group:ai', label: 'AI Tools' },
  { id: 'calculator', label: 'Calculator' },
  { id: 'developer', label: 'Developer' },
  { id: 'text', label: 'Text' },
  { id: 'seo', label: 'SEO' },
  { id: 'generator', label: 'Generator' },
  { id: 'social', label: 'Social' },
  { id: 'group:finance', label: 'Finance' },
  { id: 'group:health', label: 'Health' },
  { id: 'group:productivity', label: 'Productivity' },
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
    <div className="flex flex-wrap items-end justify-between gap-2 mb-3.5 sm:mb-5">
      <div>
        <h2 className="text-lg sm:text-2xl font-extrabold tracking-tight text-text-primary leading-tight">
          {title}
        </h2>
        {subtitle && (
          <p className="text-xs sm:text-sm text-text-secondary mt-0.5 sm:mt-1">{subtitle}</p>
        )}
      </div>
      {action}
    </div>
  );
}

export default function Home({ categoryProp }: { categoryProp?: string }) {
  const isDirectoryMode = Boolean(categoryProp);
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { favorites, recentTools, clearHistory, openSearch } = useWorkspace();

  const initialQuery = searchParams.get('search') || searchParams.get('q') || '';
  const groupParam = searchParams.get('group') || '';
  const viewParam = searchParams.get('view') || '';

  const [heroQuery, setHeroQuery] = useState('');
  const [heroFocused, setHeroFocused] = useState(false);
  const [heroActiveIdx, setHeroActiveIdx] = useState(-1);
  const [dirSearch, setDirSearch] = useState(initialQuery);
  const [activeFilter, setActiveFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortOption>('popular');
  const [visibleCount, setVisibleCount] = useState(12);
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [trophyImgFailed, setTrophyImgFailed] = useState(false);
  const exploreRef = useRef<HTMLElement | null>(null);
  const heroSearchWrapRef = useRef<HTMLDivElement | null>(null);
  const heroListRef = useRef<HTMLDivElement | null>(null);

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

  // Close hero dropdown when clicking outside
  useEffect(() => {
    if (!heroFocused) return;
    const onOutside = (e: MouseEvent) => {
      if (heroSearchWrapRef.current && !heroSearchWrapRef.current.contains(e.target as Node)) {
        setHeroFocused(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [heroFocused]);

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
    setVisibleCount(isDirectoryMode ? 36 : 12);
  }, [activeFilter, sortBy, dirSearch, categoryProp, groupParam, viewParam, isDirectoryMode]);

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
  const favoriteTools = useMemo(
    () =>
      favorites
        .map((id) => tools.find((t) => t.id === id))
        .filter((t): t is ToolItem => Boolean(t)),
    [favorites]
  );

  const popularTools = useMemo(() => getRealGroupTools(POPULAR_TOOL_IDS), []);
  const recentlyAddedTools = useMemo(() => getRealGroupTools(RECENTLY_ADDED_IDS), []);

  const heroSuggestions = useMemo(() => {
    const q = heroQuery.trim();
    if (!q) return [];
    return matchTools(q, tools).slice(0, 6);
  }, [heroQuery]);

  // Reset keyboard selection whenever search text changes
  useEffect(() => {
    setHeroActiveIdx(-1);
  }, [heroQuery]);

  // Keep keyboard-selected suggestion scrolled into view & prefetched
  useEffect(() => {
    if (heroActiveIdx < 0) return;
    const item = heroListRef.current?.querySelector(`[data-hero-idx="${heroActiveIdx}"]`);
    if (item instanceof HTMLElement) {
      item.scrollIntoView({ block: 'nearest' });
    }
    const tool = heroSuggestions[heroActiveIdx];
    if (tool) {
      prefetchToolChunk(tool.id, tool.c);
    }
  }, [heroActiveIdx, heroSuggestions]);

  // Compute filtered list for homepage explorer
  const homepageFilteredTools = useMemo(() => {
    let base: ToolItem[] = tools;
    if (activeFilter === 'group:ai') {
      base = getRealGroupTools(AI_TOOL_IDS);
    } else if (activeFilter === 'group:finance') {
      base = getRealGroupTools(FINANCE_CALC_IDS);
    } else if (activeFilter === 'group:health') {
      base = getRealGroupTools(HEALTH_CALC_IDS);
    } else if (activeFilter === 'group:productivity') {
      base = getRealGroupTools(PRODUCTIVITY_TOOL_IDS);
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

  const handleHeroSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (heroFocused && heroActiveIdx >= 0 && heroSuggestions[heroActiveIdx]) {
      const selected = heroSuggestions[heroActiveIdx];
      setHeroFocused(false);
      navigate(`/${selected.id}`);
      return;
    }
    const q = heroQuery.trim();
    if (!q) {
      openSearch('');
      return;
    }
    setHeroFocused(false);
    setActiveFilter('all');
    setDirSearch(q);
    requestAnimationFrame(() => {
      exploreRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const handleHeroKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      if (heroFocused) {
        e.preventDefault();
        setHeroFocused(false);
        setHeroActiveIdx(-1);
      }
      return;
    }
    if (!heroQuery.trim() || heroSuggestions.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHeroFocused(true);
      setHeroActiveIdx((prev) => (prev + 1) % heroSuggestions.length);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHeroFocused(true);
      setHeroActiveIdx((prev) =>
        prev <= 0 ? heroSuggestions.length - 1 : prev - 1
      );
      return;
    }
    if (e.key === 'Enter' && heroFocused && heroActiveIdx >= 0 && heroSuggestions[heroActiveIdx]) {
      e.preventDefault();
      const selected = heroSuggestions[heroActiveIdx];
      setHeroFocused(false);
      navigate(`/${selected.id}`);
    }
  };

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
      <div className="max-w-[1320px] mx-auto px-2.5 sm:px-6 lg:px-8 py-4 sm:py-8 space-y-4 sm:space-y-6">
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
            <span className="text-xs font-semibold text-text-secondary tabular-nums">
              {directoryTools.length} {directoryTools.length === 1 ? 'tool' : 'tools'}
            </span>
            {viewParam === 'recent' && recentTools.length > 0 && (
              <button
                type="button"
                onClick={clearHistory}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border bg-surface text-xs font-medium text-text-secondary hover:text-error hover:border-error/40 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear history
              </button>
            )}
          </div>
        </div>

        {/* Search + Sort Bar */}
        <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={dirSearch}
              onChange={(e) => handleSearchInput(e.target.value)}
              placeholder={`Search in ${pageTitle.toLowerCase()}...`}
              aria-label={`Search in ${pageTitle}`}
              className="w-full h-10 sm:h-11 pl-10 pr-10 rounded-full bg-surface border border-border text-sm text-text-primary placeholder:text-text-secondary focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition-all"
            />
            {dirSearch && (
              <button
                type="button"
                onClick={() => handleSearchInput('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full text-text-secondary hover:text-text-primary"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="dir-sort" className="text-xs font-semibold text-text-secondary whitespace-nowrap">
              Sort by
            </label>
            <select
              id="dir-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="h-10 sm:h-11 px-3.5 pr-8 rounded-full bg-surface border border-border text-xs sm:text-sm font-semibold text-text-primary focus:outline-none focus:border-accent"
            >
              <option value="popular">Popular</option>
              <option value="recent">Recently Added</option>
              <option value="favorites">Favorites</option>
              <option value="az">A – Z</option>
            </select>
          </div>
        </div>

        {/* Category links — scroll smoothly on mobile, wrap cleanly on desktop */}
        {!viewParam && (
          <div className="flex flex-nowrap md:flex-wrap items-center gap-1.5 sm:gap-2 overflow-x-auto md:overflow-visible no-scrollbar pb-1 -mx-2.5 px-2.5 sm:mx-0 sm:px-0">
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
                  className={`px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-full text-xs sm:text-[13px] font-semibold whitespace-nowrap transition-all shrink-0 ${
                    isActive
                      ? 'pb-gradient text-white shadow-[0_6px_16px_-6px_rgba(249,115,22,0.55)]'
                      : 'bg-surface border border-border text-text-secondary hover:text-accent hover:border-accent/45'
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
          <div className="bg-surface border border-border rounded-2xl py-12 sm:py-16 px-5 text-center pb-card">
            <div className="w-12 h-12 rounded-2xl bg-accent-soft text-accent flex items-center justify-center mx-auto mb-3">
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
            <p className="text-xs sm:text-sm text-text-secondary max-w-md mx-auto mb-5">
              {viewParam === 'favorites'
                ? 'Tap the star icon on any tool card or tool page to save it here.'
                : viewParam === 'recent'
                ? 'Open any tool and it will appear here automatically for quick access.'
                : `We could not find any tool matching "${dirSearch}".`}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {dirSearch && (
                <button
                  type="button"
                  onClick={() => handleSearchInput('')}
                  className="px-4 py-2 rounded-full border border-border bg-bg text-xs sm:text-sm font-semibold text-text-primary hover:border-accent/50 transition-colors"
                >
                  Reset search
                </button>
              )}
              <Link
                to="/all"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full pb-gradient text-white text-xs sm:text-sm font-semibold shadow-sm hover:brightness-105 transition-all"
              >
                Explore All Tools
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 sm:gap-4">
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
                  className="px-6 py-2.5 rounded-full bg-surface border border-border hover:border-accent text-xs sm:text-sm font-semibold text-text-primary hover:text-accent transition-all tabular-nums shadow-xs"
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

  // ---------------- PURPLE-BLUE PRO HOMEPAGE (/) ----------------
  const visibleHomeTools = homepageFilteredTools.slice(0, visibleCount);

  return (
    <div className="pb-8 sm:pb-16 space-y-5 sm:space-y-14">
      <SEO
        title="LoveYouTools – Free Online Tools, Made Simple"
        description={`Fast, easy and secure online tools for everyday tasks. Access ${tools.length} free browser-based PDF, image, text, developer, and utility tools with no sign-up.`}
        url="https://loveyoutools.in/"
        schema={[homeFaqSchema]}
      />

      {/* 1. HERO SECTION */}
      <section className="pb-hero-bg border-b border-border/60 overflow-x-clip">
        <div className="max-w-[1320px] mx-auto px-2.5 sm:px-6 lg:px-8 pt-4 pb-5 sm:pt-12 sm:pb-14 lg:pt-14 lg:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-4 lg:gap-10">
            {/* Left Copy & Search */}
            <div className="lg:col-span-7 text-center lg:text-left min-w-0">
              <h1 className="text-[24px] sm:text-5xl lg:text-[54px] font-extrabold tracking-[-0.03em] text-text-primary leading-[1.08]">
                Free Online Tools,
                <br />
                <span className="pb-gradient-text">Made Simple</span>
              </h1>
              <p className="mt-2 sm:mt-4 text-[12.5px] sm:text-lg text-text-secondary max-w-xl mx-auto lg:mx-0 leading-snug sm:leading-relaxed">
                Fast, easy and secure tools for everyday tasks.
              </p>

              {/* Rounded Search Bar + Gradient Search Button */}
              <div
                ref={heroSearchWrapRef}
                className="relative mt-5 sm:mt-7 max-w-xl mx-auto lg:mx-0"
              >
                <form
                  onSubmit={handleHeroSearchSubmit}
                  className="flex items-center p-1 sm:p-1.5 rounded-full bg-surface border border-border shadow-[0_10px_34px_-12px_rgba(249,115,22,0.28)] focus-within:border-accent focus-within:ring-4 focus-within:ring-accent/15 transition-all"
                  role="search"
                  aria-label="Search free online tools"
                >
                  <Search className="w-4 h-4 sm:w-5 sm:h-5 text-accent ml-2.5 sm:ml-4 shrink-0" />
                  <input
                    type="text"
                    role="combobox"
                    aria-expanded={heroFocused && heroQuery.trim().length > 0}
                    aria-controls="hero-search-listbox"
                    aria-autocomplete="list"
                    aria-activedescendant={
                      heroFocused && heroActiveIdx >= 0 && heroSuggestions[heroActiveIdx]
                        ? `hero-opt-${heroSuggestions[heroActiveIdx].id}`
                        : undefined
                    }
                    value={heroQuery}
                    onFocus={() => setHeroFocused(true)}
                    onChange={(e) => {
                      setHeroQuery(e.target.value);
                      setHeroFocused(true);
                    }}
                    onKeyDown={handleHeroKeyDown}
                    placeholder="Search PDF, image, QR, JSON..."
                    aria-label="Search tools"
                    className="flex-1 min-w-0 h-9 sm:h-11 px-2 sm:px-3 bg-transparent text-[13px] sm:text-[15px] text-text-primary placeholder:text-text-secondary/80 focus:outline-none"
                  />
                  {heroQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setHeroQuery('');
                        setHeroActiveIdx(-1);
                      }}
                      aria-label="Clear search query"
                      className="p-1.5 mr-1 rounded-full text-text-secondary hover:text-text-primary transition-colors shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="submit"
                    className="pb-gradient h-9 sm:h-11 px-4 sm:px-7 rounded-full text-white text-xs sm:text-sm font-bold shrink-0 shadow-[0_6px_16px_-6px_rgba(249,115,22,0.6)] hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer"
                  >
                    Search
                  </button>
                </form>

                {/* Instant Suggestion Dropdown */}
                {heroFocused && heroQuery.trim().length > 0 && (
                  <div
                    ref={heroListRef}
                    id="hero-search-listbox"
                    role="listbox"
                    className="absolute left-0 right-0 top-full mt-2 z-30 bg-surface border border-border rounded-2xl shadow-[0_18px_48px_-12px_rgba(17,20,58,0.22)] p-1.5 text-left max-h-[340px] overflow-y-auto"
                  >
                    {heroSuggestions.length === 0 ? (
                      <div className="py-5 px-3 text-center text-xs sm:text-sm text-text-secondary">
                        No tools match &ldquo;{heroQuery}&rdquo;
                      </div>
                    ) : (
                      <>
                        {heroSuggestions.map((t, idx) => {
                          const isActive = idx === heroActiveIdx;
                          return (
                            <Link
                              key={t.id}
                              id={`hero-opt-${t.id}`}
                              data-hero-idx={idx}
                              role="option"
                              aria-selected={isActive}
                              to={`/${t.id}`}
                              onClick={() => setHeroFocused(false)}
                              onMouseEnter={() => setHeroActiveIdx(idx)}
                              onPointerEnter={() => prefetchToolChunk(t.id, t.c)}
                              className={`flex items-center gap-2.5 px-3 py-2 rounded-xl transition-colors ${
                                isActive
                                  ? 'bg-accent-soft ring-1 ring-accent/40'
                                  : 'hover:bg-accent-soft/80'
                              }`}
                            >
                              <span
                                className="w-8 h-8 rounded-lg bg-accent-soft flex items-center justify-center text-base shrink-0"
                                aria-hidden="true"
                              >
                                {t.i}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div
                                  className={`text-xs sm:text-sm font-semibold truncate ${
                                    isActive ? 'text-accent' : 'text-text-primary'
                                  }`}
                                >
                                  {t.n}
                                </div>
                                <div className="text-[11px] text-text-secondary truncate">{t.d}</div>
                              </div>
                              <ArrowRight
                                className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                                  isActive ? 'text-accent translate-x-0.5' : 'text-accent/75'
                                }`}
                              />
                            </Link>
                          );
                        })}
                        <div className="hidden sm:flex items-center justify-between px-3 pt-1.5 pb-1 mt-1 border-t border-border/60 text-[10.5px] text-text-secondary">
                          <span>↑↓ Select tool · Enter Open · Esc Close</span>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Feature Indicators (quiet unboxed inline strip) */}
              <div className="mt-3 sm:mt-6 flex flex-wrap items-center justify-center lg:justify-start gap-x-2 sm:gap-x-3.5 gap-y-0.5 text-[10.5px] sm:text-[13px] font-semibold text-text-secondary">
                <span className="text-text-primary">100+ Tools</span>
                <span className="text-border" aria-hidden="true">|</span>
                <span>Free to Use</span>
                <span className="text-border" aria-hidden="true">|</span>
                <span>No Sign-Up</span>
                <span className="text-border" aria-hidden="true">|</span>
                <span>Works Everywhere</span>
              </div>
            </div>

            {/* Right Illustration */}
            <div className="lg:col-span-5 flex justify-center lg:justify-end">
              <div className="relative w-full max-w-[215px] sm:max-w-[400px] lg:max-w-[470px] aspect-[4/3] flex items-center justify-center">
                {!heroImgFailed ? (
                  <img
                    src={heroLaptopImg}
                    alt="Laptop illustration surrounded by floating PDF, image, QR code, and developer icons"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-contain rounded-3xl mix-blend-multiply dark:mix-blend-normal pb-float"
                    fetchPriority="high"
                  />
                ) : (
                  <div className="w-full h-full rounded-3xl pb-gradient flex items-center justify-center text-white/90 font-bold text-lg shadow-lg">
                    LoveYouTools Studio
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. POPULAR TOOLS */}
      <section className="max-w-[1320px] mx-auto px-2.5 sm:px-6 lg:px-8">
        <SectionHeading
          title="Popular Tools"
          subtitle="Most-used online converters, editors, and everyday generators."
          action={
            <Link
              to="/all"
              className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-accent hover:text-secondary transition-colors"
            >
              View all <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          }
        />

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5 sm:gap-4">
          {popularTools.map((tool) => {
            return (
              <Link
                key={tool.id}
                to={`/${tool.id}`}
                onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
                onTouchStart={() => prefetchToolChunk(tool.id, tool.c)}
                className="group pb-card bg-surface border border-border hover:border-accent/45 rounded-xl sm:rounded-2xl p-2 sm:p-5 flex flex-col justify-between min-w-0"
              >
                <div>
                  <div
                    className={`w-8 h-8 sm:w-12 sm:h-12 rounded-lg sm:rounded-2xl flex items-center justify-center text-base sm:text-2xl mb-1.5 sm:mb-3.5 transition-transform duration-150 group-hover:scale-105 ${LIGHT_ORANGE_ICON}`}
                    aria-hidden="true"
                  >
                    {tool.i}
                  </div>
                  <h3 className="text-[12px] sm:text-[15.5px] font-bold text-text-primary group-hover:text-accent transition-colors leading-snug line-clamp-2">
                    {tool.n}
                  </h3>
                  <p className="text-[10.5px] sm:text-[13px] text-text-secondary mt-0.5 sm:mt-1 line-clamp-2 leading-snug sm:leading-relaxed">
                    {tool.d}
                  </p>
                </div>
                <div className="mt-1.5 sm:mt-3.5 inline-flex items-center gap-1 text-[10.5px] sm:text-xs font-bold text-accent group-hover:text-accent-hover transition-colors">
                  Open tool
                  <ArrowRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 transition-transform group-hover:translate-x-0.5" />
                </div>
              </Link>
            );
          })}

          {/* 8th balanced Explore card */}
          <Link
            to="/all"
            className="group pb-card bg-gradient-to-br from-[#FFF4EC] to-[#FFF9F2] dark:from-[#2B1C13] dark:to-[#192038] border border-accent/25 hover:border-accent/55 rounded-xl sm:rounded-2xl p-2 sm:p-5 flex flex-col justify-between min-w-0"
          >
            <div>
              <div className="w-8 h-8 sm:w-12 sm:h-12 rounded-lg sm:rounded-2xl pb-gradient text-white flex items-center justify-center mb-1.5 sm:mb-3.5 shadow-sm">
                <LayoutGrid className="w-4 h-4 sm:w-6 sm:h-6" />
              </div>
              <h3 className="text-[12px] sm:text-[15.5px] font-bold text-text-primary group-hover:text-accent transition-colors leading-snug">
                Explore All {tools.length}+ Tools
              </h3>
              <p className="text-[10.5px] sm:text-[13px] text-text-secondary mt-0.5 sm:mt-1 line-clamp-2 leading-snug sm:leading-relaxed">
                Browse calculators, print studios, converters &amp; developer helpers.
              </p>
            </div>
            <div className="mt-1.5 sm:mt-3.5 inline-flex items-center gap-1 text-[10.5px] sm:text-xs font-bold text-accent">
              Browse directory
              <ArrowRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 transition-transform group-hover:translate-x-0.5" />
            </div>
          </Link>
        </div>
      </section>

      {/* 2B. ALL CATEGORIES SHOWCASE */}
      <section className="max-w-[1320px] mx-auto px-2 sm:px-6 lg:px-8">
        <SectionHeading
          title="All Categories"
          subtitle="Explore every tool category available on LoveYouTools."
          action={
            <Link
              to="/all"
              className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-accent hover:text-accent-hover transition-colors"
            >
              All {tools.length} tools <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          }
        />

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5 sm:gap-3.5">
          {ALL_CATEGORY_CARDS.map((cat) => {
            const Icon = cat.icon;
            return (
              <Link
                key={cat.id}
                to={cat.to}
                className="group pb-card bg-surface border border-border hover:border-accent/50 rounded-xl sm:rounded-2xl p-2 sm:p-4 flex items-start gap-2 sm:gap-3 min-w-0"
              >
                <div
                  className={`w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${LIGHT_ORANGE_ICON}`}
                  aria-hidden="true"
                >
                  <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <h3 className="text-[12.5px] sm:text-[14.5px] font-bold text-text-primary group-hover:text-accent transition-colors truncate">
                      {cat.label}
                    </h3>
                    <span className="text-[10.5px] sm:text-[11px] font-semibold text-accent tabular-nums shrink-0">
                      {cat.count()}
                    </span>
                  </div>
                  <p className="text-[10.5px] sm:text-[12px] text-text-secondary mt-0.5 line-clamp-2 leading-snug">
                    {cat.desc}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* 3. CATEGORY NAVIGATION & FILTERABLE DIRECTORY */}
      <section
        id="explore"
        ref={exploreRef}
        className="max-w-[1320px] mx-auto px-2.5 sm:px-6 lg:px-8 scroll-mt-20"
      >
        <SectionHeading
          title="Browse by Category"
          subtitle="Filter all tools by category — every category is listed below."
          action={
            <span className="text-xs font-semibold text-text-secondary tabular-nums">
              {homepageFilteredTools.length} tools
            </span>
          }
        />

        {/* Category Filter Tabs — Scroll smoothly on mobile, wrap to show ALL on desktop */}
        <div
          className="flex flex-nowrap md:flex-wrap items-center gap-1.5 sm:gap-2 overflow-x-auto md:overflow-visible no-scrollbar pb-2 -mx-2.5 px-2.5 sm:mx-0 sm:px-0 mb-3.5 sm:mb-5"
          role="tablist"
          aria-label="Tool categories"
        >
          {HOME_CATEGORY_TABS.map((cat) => {
            const Icon = cat.icon;
            const active = activeFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveFilter(cat.id)}
                className={`inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-full text-xs sm:text-[13px] font-semibold whitespace-nowrap transition-all shrink-0 cursor-pointer ${
                  active
                    ? 'pb-gradient text-white shadow-[0_8px_20px_-8px_rgba(249,115,22,0.60)]'
                    : 'bg-surface border border-border text-text-primary hover:border-accent/50 hover:text-accent'
                }`}
              >
                <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Inline Filter & Sort */}
        <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 mb-3.5 sm:mb-5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={dirSearch}
              onChange={(e) => setDirSearch(e.target.value)}
              placeholder="Filter tools by name or task..."
              aria-label="Filter tools directory"
              className="w-full h-10 sm:h-11 pl-10 pr-10 rounded-full bg-surface border border-border text-xs sm:text-sm text-text-primary placeholder:text-text-secondary focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/15 transition-all"
            />
            {dirSearch && (
              <button
                type="button"
                onClick={() => setDirSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full text-text-secondary hover:text-text-primary"
                aria-label="Clear filter"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="home-sort" className="text-xs font-semibold text-text-secondary">
              Sort
            </label>
            <select
              id="home-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="h-10 sm:h-11 px-3.5 pr-8 rounded-full bg-surface border border-border text-xs sm:text-sm font-semibold text-text-primary focus:outline-none focus:border-accent"
            >
              <option value="popular">Popular</option>
              <option value="recent">Recently Added</option>
              <option value="favorites">Favorites</option>
              <option value="az">A – Z</option>
            </select>
          </div>
        </div>

        {/* Grid (2-col on mobile!) */}
        {visibleHomeTools.length === 0 ? (
          <div className="bg-surface border border-border rounded-2xl py-10 px-5 text-center pb-card">
            <p className="text-sm font-bold text-text-primary mb-1">No tools match this filter</p>
            <p className="text-xs text-text-secondary mb-4">
              Try clearing your search or switching back to All Tools.
            </p>
            <button
              type="button"
              onClick={() => {
                setDirSearch('');
                setActiveFilter('all');
              }}
              className="px-5 py-2 rounded-full pb-gradient text-white text-xs font-semibold hover:brightness-105 transition-all"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 sm:gap-4">
              {visibleHomeTools.map((tool) => (
                <ToolCard key={tool.id} tool={tool} />
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 mt-5 sm:mt-6">
              {homepageFilteredTools.length > visibleCount && (
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + 24)}
                  className="px-5 py-2.5 rounded-full bg-surface border border-border hover:border-accent text-xs sm:text-sm font-semibold text-text-primary hover:text-accent transition-all tabular-nums shadow-xs cursor-pointer"
                >
                  Load more ({homepageFilteredTools.length - visibleCount} left)
                </button>
              )}
              <Link
                to="/all"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full text-xs sm:text-sm font-bold text-accent hover:bg-accent-soft transition-colors"
              >
                Open full directory
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </>
        )}
      </section>

      {/* 4. PROMOTIONAL BANNER */}
      <section className="max-w-[1320px] mx-auto px-2.5 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-2xl sm:rounded-3xl pb-gradient text-white p-5 sm:p-10 lg:p-12 shadow-[0_20px_50px_-20px_rgba(249,115,22,0.52)]">
          {/* Decorative soft ambient glows */}
          <div
            className="pointer-events-none absolute -top-24 -right-16 w-72 h-72 rounded-full bg-white/15 blur-3xl"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute -bottom-24 left-10 w-64 h-64 rounded-full bg-sky-300/20 blur-3xl"
            aria-hidden="true"
          />

          <div className="relative grid grid-cols-1 md:grid-cols-12 items-center gap-5 sm:gap-8">
            <div className="md:col-span-8 text-center md:text-left">
              <h2 className="text-xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight leading-tight">
                Your One-Stop Hub for Free Online Tools
              </h2>
              <p className="mt-2 sm:mt-3 text-xs sm:text-base lg:text-lg text-white/90 max-w-2xl mx-auto md:mx-0">
                Boost your productivity with LoveYouTools!
              </p>
              <div className="mt-4 sm:mt-6 flex justify-center md:justify-start">
                <Link
                  to="/all"
                  className="inline-flex items-center gap-2 px-5 sm:px-7 py-2.5 sm:py-3 rounded-full bg-white text-[#EA580C] text-xs sm:text-sm font-bold shadow-[0_10px_25px_-8px_rgba(17,20,58,0.35)] hover:bg-[#FFFBF7] hover:-translate-y-0.5 transition-all"
                >
                  Explore All Tools
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>

            <div className="md:col-span-4 flex justify-center md:justify-end">
              <div className="w-28 h-28 sm:w-40 sm:h-40 lg:w-48 lg:h-48 rounded-2xl overflow-hidden bg-white/10 ring-1 ring-white/25 shadow-xl shrink-0">
                {!trophyImgFailed ? (
                  <img
                    src={promoTrophyImg}
                    alt="Glowing trophy representing LoveYouTools productivity hub"
                    referrerPolicy="no-referrer"
                    onError={() => setTrophyImgFailed(true)}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-4xl">
                    🏆
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. RECENTLY ADDED TOOLS */}
      <section className="max-w-[1320px] mx-auto px-2.5 sm:px-6 lg:px-8">
        <SectionHeading
          title="Recently Added Tools"
          subtitle="Fresh utilities designed to save you time on documents, photos, and PDFs."
          action={
            <Link
              to="/all"
              className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-accent hover:text-secondary transition-colors"
            >
              See more <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          }
        />

        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4">
          {recentlyAddedTools.map((tool) => {
            return (
              <Link
                key={tool.id}
                to={`/${tool.id}`}
                onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
                onTouchStart={() => prefetchToolChunk(tool.id, tool.c)}
                className="group relative pb-card bg-surface border border-border hover:border-accent/45 rounded-2xl p-3 sm:p-5 flex flex-col justify-between min-w-0"
              >
                <span className="absolute top-2.5 right-2.5 sm:top-3.5 sm:right-3.5 px-1.5 sm:px-2 py-0.5 rounded-md pb-gradient text-white text-[9px] sm:text-[10px] font-extrabold tracking-wide uppercase">
                  NEW
                </span>

                <div>
                  <div
                    className={`w-9 h-9 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center text-lg sm:text-xl mb-2.5 sm:mb-3 transition-transform duration-150 group-hover:scale-105 ${LIGHT_ORANGE_ICON}`}
                    aria-hidden="true"
                  >
                    {tool.i}
                  </div>
                  <h3 className="text-[13px] sm:text-[15px] font-bold text-text-primary group-hover:text-accent transition-colors leading-snug pr-8 sm:pr-10 line-clamp-2">
                    {tool.n}
                  </h3>
                  <p className="text-[11px] sm:text-[12.5px] text-text-secondary mt-1 line-clamp-2 leading-relaxed">
                    {tool.d}
                  </p>
                </div>

                <div className="mt-2.5 sm:mt-3.5 inline-flex items-center gap-1 text-[11px] sm:text-xs font-bold text-accent group-hover:text-accent-hover transition-colors">
                  Try now
                  <ArrowRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 transition-transform group-hover:translate-x-0.5" />
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* 6. BLOG & GUIDES */}
      {articles.length > 0 && (
        <section className="max-w-[1320px] mx-auto px-2.5 sm:px-6 lg:px-8">
          <SectionHeading
            title="Guides & Tutorials"
            subtitle="Step-by-step walkthroughs for documents, images, and forms."
            action={
              <Link
                to="/blog"
                className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-accent hover:text-secondary transition-colors"
              >
                All guides <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            }
          />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
            {articles.map((post) => (
              <Link
                key={post.id}
                to={`/blog/${post.id}`}
                className="group pb-card bg-surface border border-border hover:border-accent/45 rounded-2xl p-4 sm:p-5 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-text-secondary mb-2 tabular-nums">
                    <BookOpen className="w-3.5 h-3.5 text-accent" />
                    <span>{post.category}</span>
                    <span>&middot;</span>
                    <span>{post.date}</span>
                  </div>
                  <h3 className="font-bold text-[14px] sm:text-[15.5px] text-text-primary group-hover:text-accent transition-colors leading-snug mb-1.5">
                    {post.title}
                  </h3>
                  <p className="text-xs sm:text-[13px] text-text-secondary leading-relaxed line-clamp-2">
                    {post.excerpt}
                  </p>
                </div>
                <span className="mt-3.5 inline-flex items-center gap-1 text-xs font-bold text-accent">
                  Read guide <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* 7. HELP CENTER / FAQ */}
      <section
        id="faq"
        className="max-w-[1320px] mx-auto px-2.5 sm:px-6 lg:px-8 scroll-mt-20"
      >
        <SectionHeading
          title="Help Center & FAQs"
          subtitle="Quick answers about free access, privacy, and supported formats."
        />
        <div className="bg-surface border border-border rounded-2xl divide-y divide-border overflow-hidden pb-card">
          {HOME_FAQS.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={faq.q}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="w-full flex items-center justify-between gap-3 sm:gap-4 px-4 sm:px-6 py-3.5 sm:py-4 text-left hover:bg-bg/70 transition-colors cursor-pointer"
                >
                  <span className="font-semibold text-[13px] sm:text-sm text-text-primary">
                    {faq.q}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-text-secondary shrink-0 transition-transform duration-150 ${
                      isOpen ? 'rotate-180 text-accent' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-4 sm:px-6 pb-4 text-xs sm:text-sm text-text-secondary leading-relaxed">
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
