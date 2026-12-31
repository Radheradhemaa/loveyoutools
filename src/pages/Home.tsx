import { useState, useMemo, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Search,
  ArrowRight,
  ArrowUpRight,
  ShieldCheck,
  Zap,
  Globe,
  SlidersHorizontal,
  X,
  ChevronDown,
  FileText,
  Image as ImageIcon,
  Sparkles,
  Landmark,
  HeartPulse,
  Code2,
  Briefcase,
  Clock,
  BookOpen,
  Upload,
  Wand2,
  Download,
} from 'lucide-react';
import { categories, tools } from '../data/tools';
import SEO from '../components/SEO';
import { prefetchToolChunk } from '../utils/toolPrefetch';
import { getCategorySeoCopy } from '../utils/seoCopy';

type ToolItem = (typeof tools)[number];

interface ArticleSummary {
  id: string;
  title: string;
  excerpt: string;
  date: string;
  category: string;
}

const TOOL_MAP = new Map<string, ToolItem>(tools.map((t) => [t.id, t]));
const CATEGORY_NAME_MAP = new Map<string, string>(categories.map((c) => [c.id, c.name]));

// Real tool ID groups for rich homepage & directory filtering (no duplicate cards on homepage)
const AI_TOOL_IDS = [
  'background-remover',
  'background-changer',
  'ai-photo-enhancer',
  'ai-text-humanizer',
  'smart-file-assistant',
  'image-to-text',
  'image-watermark-remover',
];

const FINANCE_CALC_IDS = [
  'gst-calculator-india',
  'home-loan-emi-calculator',
  'loan-emi-calculator',
  'car-loan-emi-calculator',
  'personal-loan-emi-calculator',
  'fd-calculator',
  'rd-calculator',
  'ppf-calculator',
  'epf-calculator',
  'gratuity-calculator',
  'salary-calculator',
  'compound-interest-calculator',
  'gst-calculator',
  'discount-calculator',
  'profit-margin-calculator',
  'break-even-calculator',
];

const HEALTH_CALC_IDS = [
  'bmi-calculator',
  'pregnancy-calculator',
  'due-date-calculator',
  'ovulation-calculator',
  'period-calculator',
  'pregnancy-weight-gain-calculator',
  'pregnancy-conception-calculator',
  'conception-calculator',
];

const PRODUCTIVITY_TOOL_IDS = [
  'docs-editor',
  'resume-maker',
  'word-to-one-page',
  'smart-letterhead-studio',
  'pdf-invoice-generator',
  'visiting-card-designer',
  'id-card-maker',
  'calendar-maker',
  'school-admit-card-maker',
  'marriage-biodata-maker',
  'affidavit-draft-maker',
  'stamp-designer',
];

const RECENT_TOOL_IDS = [
  'smart-letterhead-studio',
  'word-to-one-page',
  'government-form-photo-checker',
  'sticker-sheet-maker',
  'photo-mosaic-maker',
  'pdf-signature-studio',
  'pdf-form-filler',
  'pdf-redaction-tool',
];

const POPULAR_SEARCH_SUGGESTIONS = [
  'JPG to PDF',
  'Passport Photo',
  'Merge PDF',
  'Image Compressor',
  'GST Calculator',
  'Background Remover',
];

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

function matchTools(query: string, list: ToolItem[]): ToolItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  const words = q.split(/\s+/).filter(Boolean);
  return list
    .map((t) => {
      const name = t.n.toLowerCase();
      const desc = t.d.toLowerCase();
      const idText = t.id.replace(/-/g, ' ');
      const cat = (CATEGORY_NAME_MAP.get(t.c) || t.c).toLowerCase();
      const ok = words.every(
        (w) => name.includes(w) || desc.includes(w) || idText.includes(w) || cat.includes(w)
      );
      if (!ok) return null;
      let score = 0;
      if (name === q) score += 120;
      else if (idText === q) score += 100;
      else if (name.startsWith(q)) score += 70;
      else if (name.includes(q)) score += 45;
      else if (idText.includes(q)) score += 35;
      if (t.popular) score += 8;
      return { t, score };
    })
    .filter((x): x is { t: ToolItem; score: number } => Boolean(x))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.t);
}

function ToolCard({ tool, showCategory = false }: { tool: ToolItem; showCategory?: boolean }) {
  const catLabel = CATEGORY_NAME_MAP.get(tool.c) || tool.c;
  return (
    <Link
      to={`/${tool.id}`}
      onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
      onTouchStart={() => prefetchToolChunk(tool.id, tool.c)}
      className="group flex flex-col justify-between bg-surface border border-border rounded-xl p-4 sm:p-5 hover:border-accent/60 hover:shadow-[0_6px_24px_rgba(23,32,51,0.06)] dark:hover:shadow-[0_6px_24px_rgba(0,0,0,0.3)] transition-all duration-200 min-w-0"
    >
      <div>
        <div className="flex items-start justify-between gap-3 mb-3.5">
          <div
            className="w-10 h-10 rounded-lg bg-accent-soft flex items-center justify-center text-xl shrink-0"
            aria-hidden="true"
          >
            {tool.i}
          </div>
          <ArrowUpRight className="w-4 h-4 text-text-secondary/60 group-hover:text-accent group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0 mt-1" />
        </div>
        <h3 className="font-bold text-[15px] text-text-primary group-hover:text-accent transition-colors leading-snug mb-1.5">
          {tool.n}
        </h3>
        <p className="text-[13px] text-text-secondary leading-relaxed line-clamp-2">{tool.d}</p>
      </div>
      {showCategory && (
        <div className="mt-3 pt-2.5 border-t border-border/70 flex items-center justify-between text-[11px] font-medium text-text-secondary">
          <span>{catLabel}</span>
          <span className="text-accent opacity-0 group-hover:opacity-100 transition-opacity">
            Open
          </span>
        </div>
      )}
    </Link>
  );
}

function SectionHeader({
  title,
  description,
  icon,
  linkTo,
  linkLabel = 'View all',
}: {
  title: string;
  description: string;
  icon: React.ReactNode;
  linkTo?: string;
  linkLabel?: string;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6">
      <div className="space-y-1">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-accent-soft text-accent shrink-0">
            {icon}
          </span>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-text-primary">
            {title}
          </h2>
        </div>
        <p className="text-sm text-text-secondary max-w-2xl">{description}</p>
      </div>
      {linkTo && (
        <Link
          to={linkTo}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:text-accent-hover transition-colors whitespace-nowrap shrink-0"
        >
          {linkLabel} <ArrowRight className="w-4 h-4" />
        </Link>
      )}
    </div>
  );
}

export default function Home({ categoryProp }: { categoryProp?: string }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get('search') || '';
  const activeGroup = searchParams.get('group') || '';
  const isDirectoryMode = Boolean(categoryProp);
  const currentCategory = categoryProp || 'all';

  const [query, setQuery] = useState(initialQuery);
  const [sortBy, setSortBy] = useState<'popular' | 'recent' | 'az'>('popular');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [heroDropdownOpen, setHeroDropdownOpen] = useState(false);
  const heroSearchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(searchParams.get('search') || '');
  }, [searchParams]);

  // Close hero instant dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (heroSearchRef.current && !heroSearchRef.current.contains(e.target as Node)) {
        setHeroDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Lazily load latest blog article metadata on homepage so initial JS bundle stays small
  useEffect(() => {
    if (isDirectoryMode) return;
    let active = true;
    import('../data/blog')
      .then((mod) => {
        if (!active || !Array.isArray(mod.blogPosts)) return;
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
      .catch(() => {
        // Ignore if article data fails to load
      });
    return () => {
      active = false;
    };
  }, [isDirectoryMode]);

  // Build non-duplicate curated homepage sections
  const homepageSections = useMemo(() => {
    const used = new Set<string>();
    const pick = (ids: string[], limit?: number): ToolItem[] => {
      const res: ToolItem[] = [];
      for (const id of ids) {
        if (used.has(id)) continue;
        const t = TOOL_MAP.get(id);
        if (t) {
          used.add(id);
          res.push(t);
          if (limit && res.length >= limit) break;
        }
      }
      return res;
    };
    const pickCat = (cat: string, limit: number): ToolItem[] => {
      const res: ToolItem[] = [];
      for (const t of tools) {
        if (t.c !== cat || used.has(t.id)) continue;
        used.add(t.id);
        res.push(t);
        if (res.length >= limit) break;
      }
      return res;
    };

    const popular = pick(
      [
        'jpg-to-pdf',
        'merge-pdf',
        'passport-photo-maker',
        'background-remover',
        'image-compressor',
        'compress-pdf',
        'pdf-to-word',
        'gst-calculator-india',
      ],
      8
    );

    const recent = pick(RECENT_TOOL_IDS, 4);
    const ai = pick(AI_TOOL_IDS, 4);
    const pdf = pickCat('pdf', 4);
    const image = pickCat('image', 4);
    const finance = pick(FINANCE_CALC_IDS, 4);
    const health = pick(HEALTH_CALC_IDS, 4);
    const developer = pickCat('developer', 4);
    const productivity = pick(PRODUCTIVITY_TOOL_IDS, 4);

    return { popular, recent, ai, pdf, image, finance, health, developer, productivity };
  }, []);

  // Instant search results for Hero
  const heroMatches = useMemo(() => {
    if (!query.trim()) return [];
    return matchTools(query, tools).slice(0, 8);
  }, [query]);

  // Directory mode filtering & sorting
  const directoryTools = useMemo(() => {
    let base = tools;
    if (activeGroup === 'ai') {
      base = AI_TOOL_IDS.map((id) => TOOL_MAP.get(id)).filter((t): t is ToolItem => Boolean(t));
    } else if (activeGroup === 'finance') {
      base = FINANCE_CALC_IDS.map((id) => TOOL_MAP.get(id)).filter((t): t is ToolItem => Boolean(t));
    } else if (activeGroup === 'health') {
      base = HEALTH_CALC_IDS.map((id) => TOOL_MAP.get(id)).filter((t): t is ToolItem => Boolean(t));
    } else if (activeGroup === 'productivity') {
      base = PRODUCTIVITY_TOOL_IDS.map((id) => TOOL_MAP.get(id)).filter((t): t is ToolItem => Boolean(t));
    } else if (currentCategory !== 'all') {
      base = tools.filter((t) => t.c === currentCategory);
    }

    const filtered = query.trim() ? matchTools(query, base) : [...base];

    if (query.trim()) return filtered;
    if (sortBy === 'az') {
      return [...filtered].sort((a, b) => a.n.localeCompare(b.n));
    }
    if (sortBy === 'recent') {
      const rank = new Map(RECENT_TOOL_IDS.map((id, i) => [id, i]));
      return [...filtered].sort((a, b) => {
        const ra = rank.has(a.id) ? rank.get(a.id)! : 999;
        const rb = rank.has(b.id) ? rank.get(b.id)! : 999;
        if (ra !== rb) return ra - rb;
        return tools.indexOf(b) - tools.indexOf(a);
      });
    }
    // Popular first
    return [...filtered].sort((a, b) => Number(Boolean(b.popular)) - Number(Boolean(a.popular)));
  }, [activeGroup, currentCategory, query, sortBy]);

  const handleQueryChange = (val: string, syncUrl = false) => {
    setQuery(val);
    if (syncUrl) {
      const next = new URLSearchParams(searchParams);
      if (val.trim()) next.set('search', val);
      else next.delete('search');
      setSearchParams(next, { replace: true });
    }
  };

  // SEO Metadata
  const catSeo = useMemo(() => {
    if (!isDirectoryMode) return null;
    if (activeGroup === 'ai') {
      return {
        title: 'AI Tools – Background Remover, Enhancer & OCR | LoveYouTools',
        description:
          'Explore free browser-based AI tools for background removal, photo enhancement, OCR text extraction, and text refinement.',
        h1: 'AI Tools',
      };
    }
    if (activeGroup === 'finance') {
      return {
        title: 'Finance Calculators – GST, EMI, FD, PPF & Salary | LoveYouTools',
        description:
          'Free online finance calculators for loan EMI, GST, fixed deposit, recurring deposit, PPF, EPF, gratuity, and profit margin planning.',
        h1: 'Finance Calculators',
      };
    }
    if (activeGroup === 'health') {
      return {
        title: 'Health Calculators – BMI, Due Date & Ovulation | LoveYouTools',
        description:
          'Free online health and cycle calculators including BMI, pregnancy timeline, due date, ovulation, and period calculators.',
        h1: 'Health Calculators',
      };
    }
    if (activeGroup === 'productivity') {
      return {
        title: 'Productivity & Document Tools – Resume, Invoice & Letterhead | LoveYouTools',
        description:
          'Create resumes, invoices, visiting cards, ID cards, calendars, and one-page documents right in your browser.',
        h1: 'Productivity Tools',
      };
    }
    const base = getCategorySeoCopy(currentCategory);
    return {
      title: base.title,
      description: base.description,
      h1: currentCategory === 'all' ? 'All Free Online Tools' : `${CATEGORY_NAME_MAP.get(currentCategory) || currentCategory} Tools`,
    };
  }, [activeGroup, currentCategory, isDirectoryMode]);

  const homeSchemas = useMemo(() => {
    if (isDirectoryMode) {
      const url = currentCategory === 'all' ? 'https://loveyoutools.in/all' : `https://loveyoutools.in/${currentCategory}`;
      return [
        {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://loveyoutools.in/' },
            { '@type': 'ListItem', position: 2, name: catSeo?.h1 || 'Tools', item: url },
          ],
        },
        {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: catSeo?.h1 || 'All Tools',
          url,
          description: catSeo?.description || '',
        },
      ];
    }
    return [
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: 'LoveYouTools',
        url: 'https://loveyoutools.in/',
        potentialAction: {
          '@type': 'SearchAction',
          target: 'https://loveyoutools.in/all?search={search_term_string}',
          'query-input': 'required name=search_term_string',
        },
      },
      {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: HOME_FAQS.map((f) => ({
          '@type': 'Question',
          name: f.q,
          acceptedAnswer: { '@type': 'Answer', text: f.a },
        })),
      },
    ];
  }, [catSeo, currentCategory, isDirectoryMode]);

  // ---------------------------------------------------------------------------
  // DIRECTORY MODE (/all, /pdf, /image, /calculator, etc.)
  // ---------------------------------------------------------------------------
  if (isDirectoryMode) {
    const canonical =
      currentCategory === 'all'
        ? 'https://loveyoutools.in/all'
        : `https://loveyoutools.in/${currentCategory}`;
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        <SEO
          title={catSeo?.title || 'All Tools | LoveYouTools'}
          description={catSeo?.description || 'Browse all free online tools on LoveYouTools.'}
          url={canonical}
          schema={homeSchemas}
        />

        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="text-xs text-text-secondary mb-4 flex items-center gap-1.5">
          <Link to="/" className="hover:text-accent transition-colors">
            Home
          </Link>
          <span>/</span>
          <span className="text-text-primary font-medium">{catSeo?.h1}</span>
        </nav>

        {/* Directory Header */}
        <div className="bg-bg-secondary border border-border rounded-2xl p-6 sm:p-8 mb-8">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-2xl">
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-text-primary mb-2">
                {catSeo?.h1}
              </h1>
              <p className="text-sm sm:text-base text-text-secondary leading-relaxed">
                {catSeo?.description}
              </p>
            </div>
            <p className="text-sm font-semibold text-text-secondary tabular-nums whitespace-nowrap shrink-0">
              {directoryTools.length} tool{directoryTools.length === 1 ? '' : 's'}
            </p>
          </div>

          {/* Search + Sort Bar */}
          <div className="mt-6 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => handleQueryChange(e.target.value, true)}
                placeholder="Search tools (e.g. JPG to PDF, Merge PDF, GST, Resume)..."
                aria-label="Search tools"
                className="w-full h-11 pl-10 pr-10 rounded-xl border border-border bg-surface text-sm text-text-primary placeholder:text-text-secondary focus:outline-none focus:ring-2 focus:ring-accent/40 focus:border-accent"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => handleQueryChange('', true)}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary hover:text-text-primary"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <SlidersHorizontal className="w-4 h-4 text-text-secondary shrink-0" aria-hidden="true" />
              <label htmlFor="tool-sort" className="sr-only">
                Sort tools
              </label>
              <select
                id="tool-sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'popular' | 'recent' | 'az')}
                className="h-11 px-3 rounded-xl border border-border bg-surface text-sm font-medium text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/40"
              >
                <option value="popular">Popular</option>
                <option value="recent">Recently Added</option>
                <option value="az">A–Z</option>
              </select>
            </div>
          </div>

          {/* Category Filter Links */}
          <div className="mt-4 flex flex-wrap gap-2">
            {categories.map((cat) => {
              const isSelected = !activeGroup && currentCategory === cat.id;
              return (
                <Link
                  key={cat.id}
                  to={cat.id === 'all' ? '/all' : `/${cat.id}`}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'bg-accent text-white border-accent'
                      : 'bg-surface text-text-secondary border-border hover:border-accent/50 hover:text-text-primary'
                  }`}
                >
                  {cat.name}
                </Link>
              );
            })}
            <Link
              to="/all?group=ai"
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                activeGroup === 'ai'
                  ? 'bg-accent text-white border-accent'
                  : 'bg-surface text-text-secondary border-border hover:border-accent/50 hover:text-text-primary'
              }`}
            >
              AI Tools
            </Link>
            <Link
              to="/all?group=finance"
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                activeGroup === 'finance'
                  ? 'bg-accent text-white border-accent'
                  : 'bg-surface text-text-secondary border-border hover:border-accent/50 hover:text-text-primary'
              }`}
            >
              Finance
            </Link>
            <Link
              to="/all?group=health"
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                activeGroup === 'health'
                  ? 'bg-accent text-white border-accent'
                  : 'bg-surface text-text-secondary border-border hover:border-accent/50 hover:text-text-primary'
              }`}
            >
              Health
            </Link>
            <Link
              to="/all?group=productivity"
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                activeGroup === 'productivity'
                  ? 'bg-accent text-white border-accent'
                  : 'bg-surface text-text-secondary border-border hover:border-accent/50 hover:text-text-primary'
              }`}
            >
              Productivity
            </Link>
          </div>
        </div>

        {/* Results Grid */}
        {directoryTools.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {directoryTools.map((tool) => (
              <ToolCard key={tool.id} tool={tool} showCategory />
            ))}
          </div>
        ) : (
          <div className="bg-surface border border-border rounded-2xl p-12 text-center">
            <p className="text-lg font-bold text-text-primary mb-2">
              No tools found for &ldquo;{query}&rdquo;
            </p>
            <p className="text-sm text-text-secondary mb-6">
              Try a broader term like PDF, Image, Converter, Calculator, or Resume.
            </p>
            <button
              type="button"
              onClick={() => handleQueryChange('', true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-sm font-semibold transition-colors"
            >
              Reset search
            </button>
          </div>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // HOMEPAGE (/)
  // ---------------------------------------------------------------------------
  return (
    <div className="bg-bg">
      <SEO
        title="Free Online PDF, Image, AI & Calculator Tools | LoveYouTools"
        description="Make everyday tasks easier with free online tools to edit images, convert PDFs, create documents, and calculate finance and health metrics."
        url="https://loveyoutools.in/"
        schema={homeSchemas}
      />

      {/* HERO SECTION */}
      <section className="relative bg-gradient-to-b from-accent-soft via-bg to-bg border-b border-border/70">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-20">
          <div className="max-w-3xl mx-auto text-center">
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-text-primary leading-[1.12] mb-4">
              Free Online PDF, Image, AI &amp; Calculator Tools
            </h1>
            <p className="text-base sm:text-lg text-text-secondary leading-relaxed max-w-2xl mx-auto mb-8">
              Make everyday tasks easier with free online tools to edit images, convert PDFs, create documents, and calculate finance and health metrics.
            </p>

            {/* Large Search Bar with Instant Results */}
            <div ref={heroSearchRef} className="relative max-w-2xl mx-auto text-left">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (heroMatches.length > 0) {
                    setHeroDropdownOpen(true);
                  }
                }}
                className="flex items-center bg-surface border border-border rounded-2xl shadow-[0_8px_30px_rgba(23,32,51,0.06)] dark:shadow-[0_8px_30px_rgba(0,0,0,0.35)] focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20 transition-all overflow-hidden"
              >
                <Search className="w-5 h-5 text-accent ml-4 shrink-0" aria-hidden="true" />
                <input
                  type="search"
                  value={query}
                  onFocus={() => setHeroDropdownOpen(true)}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setHeroDropdownOpen(true);
                  }}
                  placeholder="Search any tool (e.g. JPG to PDF, Passport Photo, GST)..."
                  aria-label="Search free online tools"
                  className="flex-1 h-14 px-3.5 bg-transparent text-[15px] text-text-primary placeholder:text-text-secondary focus:outline-none min-w-0"
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear search"
                    className="p-2 mr-1 text-text-secondary hover:text-text-primary"
                  >
                    <X className="w-4 h-4" />
                  </button>
                ) : null}
                <Link
                  to={query.trim() ? `/all?search=${encodeURIComponent(query.trim())}` : '/all'}
                  className="hidden sm:inline-flex items-center gap-1.5 h-10 px-5 mr-2 rounded-xl bg-accent hover:bg-accent-hover text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  Search
                </Link>
              </form>

              {/* Live Instant Results Dropdown */}
              {heroDropdownOpen && query.trim() && (
                <div className="absolute left-0 right-0 top-full mt-2 bg-surface border border-border rounded-2xl shadow-xl overflow-hidden z-40">
                  {heroMatches.length > 0 ? (
                    <div className="divide-y divide-border max-h-96 overflow-y-auto">
                      {heroMatches.map((tool) => (
                        <Link
                          key={tool.id}
                          to={`/${tool.id}`}
                          onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
                          className="flex items-center gap-3.5 px-4 py-3 hover:bg-bg-secondary transition-colors group"
                        >
                          <div className="w-9 h-9 rounded-lg bg-accent-soft flex items-center justify-center text-lg shrink-0">
                            {tool.i}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-bold text-text-primary group-hover:text-accent transition-colors truncate">
                              {tool.n}
                            </div>
                            <div className="text-xs text-text-secondary truncate">{tool.d}</div>
                          </div>
                          <span className="text-[11px] font-medium text-text-secondary shrink-0">
                            {CATEGORY_NAME_MAP.get(tool.c) || tool.c}
                          </span>
                        </Link>
                      ))}
                      <Link
                        to={`/all?search=${encodeURIComponent(query.trim())}`}
                        className="block px-4 py-2.5 text-center text-xs font-semibold text-accent bg-bg-secondary hover:underline"
                      >
                        View all matching tools
                      </Link>
                    </div>
                  ) : (
                    <div className="p-6 text-center">
                      <p className="text-sm font-semibold text-text-primary mb-1">
                        No tools matched &ldquo;{query}&rdquo;
                      </p>
                      <p className="text-xs text-text-secondary">
                        Try searching for PDF, image, passport, resume, or calculator.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Popular Search Suggestions */}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-xs text-text-secondary">
              <span className="font-semibold text-text-primary">Popular:</span>
              {POPULAR_SEARCH_SUGGESTIONS.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => {
                    setQuery(term);
                    setHeroDropdownOpen(true);
                  }}
                  className="hover:text-accent underline decoration-border underline-offset-4 hover:decoration-accent transition-colors"
                >
                  {term}
                </button>
              ))}
            </div>

            {/* Primary CTA */}
            <div className="mt-7 flex flex-wrap items-center justify-center gap-4">
              <Link
                to="/all"
                className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-accent hover:bg-accent-hover text-white text-sm font-semibold shadow-sm transition-colors"
              >
                Explore All Tools <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/smart-file-assistant"
                className="inline-flex items-center gap-2 h-11 px-5 rounded-xl border border-border bg-surface hover:border-accent/50 text-text-primary text-sm font-semibold transition-colors"
              >
                Smart File Assistant
              </Link>
            </div>
          </div>

          {/* Crisp Category Jump Grid (Preview Bar) */}
          <div className="mt-12 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'PDF Tools', to: '/pdf', icon: FileText, tint: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300' },
              { label: 'Image Tools', to: '/image', icon: ImageIcon, tint: 'bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300' },
              { label: 'AI Tools', to: '/all?group=ai', icon: Sparkles, tint: 'bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300' },
              { label: 'Finance', to: '/all?group=finance', icon: Landmark, tint: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300' },
              { label: 'Health', to: '/all?group=health', icon: HeartPulse, tint: 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300' },
              { label: 'Developer', to: '/developer', icon: Code2, tint: 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300' },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.label}
                  to={item.to}
                  className="flex items-center gap-3 p-3.5 rounded-xl bg-surface border border-border hover:border-accent/50 transition-all group"
                >
                  <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${item.tint}`}>
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <span className="text-sm font-semibold text-text-primary group-hover:text-accent transition-colors truncate">
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16 py-14">
        {/* 1. POPULAR ONLINE TOOLS */}
        <section>
          <SectionHeader
            title="Popular Online Tools"
            description="Most-used utilities for converting PDFs, preparing ID photos, removing backgrounds, and running everyday calculations."
            icon={<Zap className="w-4 h-4" />}
            linkTo="/all"
            linkLabel="Explore all tools"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {homepageSections.popular.map((t) => (
              <ToolCard key={t.id} tool={t} showCategory />
            ))}
          </div>
        </section>

        {/* 2. PDF TOOLS */}
        <section>
          <SectionHeader
            title="PDF Tools"
            description="Convert, split, organize, edit, and prepare PDF documents right in your browser."
            icon={<FileText className="w-4 h-4" />}
            linkTo="/pdf"
            linkLabel="All PDF tools"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {homepageSections.pdf.map((t) => (
              <ToolCard key={t.id} tool={t} />
            ))}
          </div>
        </section>

        {/* 3. IMAGE TOOLS */}
        <section>
          <SectionHeader
            title="Image Tools"
            description="Resize, crop, convert, enhance, and prepare photos for web, print, and government forms."
            icon={<ImageIcon className="w-4 h-4" />}
            linkTo="/image"
            linkLabel="All image tools"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {homepageSections.image.map((t) => (
              <ToolCard key={t.id} tool={t} />
            ))}
          </div>
        </section>

        {/* 4. AI TOOLS */}
        <section className="bg-bg-secondary border border-border rounded-2xl p-6 sm:p-8">
          <SectionHeader
            title="AI Tools"
            description="Browser-assisted tools for studio backdrops, photo restoration, OCR text extraction, and smarter file workflows."
            icon={<Sparkles className="w-4 h-4" />}
            linkTo="/all?group=ai"
            linkLabel="All AI tools"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {homepageSections.ai.map((t) => (
              <ToolCard key={t.id} tool={t} />
            ))}
          </div>
        </section>

        {/* 5. FINANCE CALCULATORS */}
        <section>
          <SectionHeader
            title="Finance Calculators"
            description="Plan loan EMIs, GST invoices, fixed deposits, PPF, EPF, gratuity, and business margins accurately."
            icon={<Landmark className="w-4 h-4" />}
            linkTo="/all?group=finance"
            linkLabel="All finance calculators"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {homepageSections.finance.map((t) => (
              <ToolCard key={t.id} tool={t} />
            ))}
          </div>
        </section>

        {/* 6. HEALTH CALCULATORS */}
        <section>
          <SectionHeader
            title="Health Calculators"
            description="Quick estimators for BMI, pregnancy milestones, due dates, ovulation windows, and cycle tracking."
            icon={<HeartPulse className="w-4 h-4" />}
            linkTo="/all?group=health"
            linkLabel="All health calculators"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {homepageSections.health.map((t) => (
              <ToolCard key={t.id} tool={t} />
            ))}
          </div>
        </section>

        {/* 7. DEVELOPER TOOLS */}
        <section>
          <SectionHeader
            title="Developer Tools"
            description="Format JSON and SQL, inspect JWTs, convert XML or Markdown, test regex, and clean CSV files."
            icon={<Code2 className="w-4 h-4" />}
            linkTo="/developer"
            linkLabel="All developer tools"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {homepageSections.developer.map((t) => (
              <ToolCard key={t.id} tool={t} />
            ))}
          </div>
        </section>

        {/* 8. PRODUCTIVITY TOOLS */}
        <section>
          <SectionHeader
            title="Productivity Tools"
            description="Design resumes, business cards, calendars, ID cards, invoices, and print-ready documents online."
            icon={<Briefcase className="w-4 h-4" />}
            linkTo="/all?group=productivity"
            linkLabel="All productivity tools"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {homepageSections.productivity.map((t) => (
              <ToolCard key={t.id} tool={t} />
            ))}
          </div>
        </section>

        {/* 9. RECENTLY ADDED TOOLS */}
        <section>
          <SectionHeader
            title="Recently Added Tools"
            description="Newest utilities added to LoveYouTools for document layouts, letterhead printing, and form verification."
            icon={<Clock className="w-4 h-4" />}
            linkTo="/all"
            linkLabel="Browse directory"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {homepageSections.recent.map((t) => (
              <ToolCard key={t.id} tool={t} showCategory />
            ))}
          </div>
        </section>

        {/* 10. WHY CHOOSE LOVEYOUTOOLS */}
        <section className="bg-bg-secondary border border-border rounded-2xl p-6 sm:p-10">
          <div className="max-w-2xl mb-8">
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-text-primary mb-2">
              Why Choose LoveYouTools?
            </h2>
            <p className="text-sm sm:text-base text-text-secondary">
              Built for fast everyday workflows with straightforward controls and honest browser-based processing.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-surface border border-border rounded-xl p-6 space-y-2.5">
              <div className="w-10 h-10 rounded-lg bg-accent-soft text-accent flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <h3 className="font-bold text-base text-text-primary">Browser-First Processing</h3>
              <p className="text-sm text-text-secondary leading-relaxed">
                Most file converters, editors, and calculators run directly inside your browser so your documents stay on your device whenever possible.
              </p>
            </div>
            <div className="bg-surface border border-border rounded-xl p-6 space-y-2.5">
              <div className="w-10 h-10 rounded-lg bg-accent-soft text-accent flex items-center justify-center">
                <Zap className="w-5 h-5" aria-hidden="true" />
              </div>
              <h3 className="font-bold text-base text-text-primary">No Signup or Software</h3>
              <p className="text-sm text-text-secondary leading-relaxed">
                Open a tool and start immediately—no account creation, waiting queues, or desktop installations required.
              </p>
            </div>
            <div className="bg-surface border border-border rounded-xl p-6 space-y-2.5">
              <div className="w-10 h-10 rounded-lg bg-accent-soft text-accent flex items-center justify-center">
                <Globe className="w-5 h-5" aria-hidden="true" />
              </div>
              <h3 className="font-bold text-base text-text-primary">Works on Every Device</h3>
              <p className="text-sm text-text-secondary leading-relaxed">
                Responsive interfaces tuned for phones, tablets, and desktops with clean exports ready to share or print.
              </p>
            </div>
          </div>
        </section>

        {/* 11. HOW IT WORKS */}
        <section>
          <div className="text-center max-w-2xl mx-auto mb-8">
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-text-primary mb-2">
              How It Works
            </h2>
            <p className="text-sm sm:text-base text-text-secondary">
              Complete everyday document, image, and calculation tasks in three quick steps.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                step: '01',
                title: 'Choose or Search a Tool',
                text: 'Find the exact PDF, image, document, developer, or calculator utility using the search bar or category directory.',
                icon: Upload,
              },
              {
                step: '02',
                title: 'Add Files or Enter Values',
                text: 'Drop your document or image, adjust formatting or options with live preview, and verify the result.',
                icon: Wand2,
              },
              {
                step: '03',
                title: 'Download or Copy Instantly',
                text: 'Export your finished PDF, image, DOCX, or calculation breakdown directly from your browser.',
                icon: Download,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.step} className="bg-surface border border-border rounded-xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <span className="font-mono text-xs font-semibold text-accent tabular-nums">
                      STEP {item.step}
                    </span>
                    <Icon className="w-5 h-5 text-text-secondary" aria-hidden="true" />
                  </div>
                  <h3 className="font-bold text-base text-text-primary mb-2">{item.title}</h3>
                  <p className="text-sm text-text-secondary leading-relaxed">{item.text}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 12. LATEST HELPFUL ARTICLES */}
        {articles.length > 0 && (
          <section>
            <SectionHeader
              title="Latest Helpful Articles"
              description="Practical guides for preparing passport photos, resizing government form files, and managing PDFs."
              icon={<BookOpen className="w-4 h-4" />}
              linkTo="/blog"
              linkLabel="Read all articles"
            />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {articles.map((post) => (
                <Link
                  key={post.id}
                  to={`/blog/${post.id}`}
                  className="group flex flex-col justify-between bg-surface border border-border rounded-xl p-5 hover:border-accent/50 transition-all"
                >
                  <div>
                    <div className="text-xs font-medium text-text-secondary mb-2">
                      {post.category} &middot; {post.date}
                    </div>
                    <h3 className="font-bold text-base text-text-primary group-hover:text-accent transition-colors leading-snug mb-2">
                      {post.title}
                    </h3>
                    <p className="text-sm text-text-secondary leading-relaxed line-clamp-3">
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

        {/* 13. FREQUENTLY ASKED QUESTIONS */}
        <section className="max-w-3xl mx-auto">
          <div className="text-center mb-8">
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-text-primary mb-2">
              Frequently Asked Questions
            </h2>
            <p className="text-sm sm:text-base text-text-secondary">
              Clear answers about free access, browser processing, and supported devices.
            </p>
          </div>
          <div className="border border-border rounded-2xl divide-y divide-border bg-surface overflow-hidden">
            {HOME_FAQS.map((faq, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={faq.q}>
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    aria-expanded={isOpen}
                    className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left hover:bg-bg-secondary/60 transition-colors"
                  >
                    <span className="font-semibold text-sm sm:text-[15px] text-text-primary">
                      {faq.q}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-text-secondary shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-accent' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 text-sm text-text-secondary leading-relaxed">
                      {faq.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
