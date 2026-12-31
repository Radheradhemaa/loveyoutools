import { useState, useEffect, useRef, useMemo, Suspense } from 'react';
import { Link, Outlet, useLocation, useSearchParams } from 'react-router-dom';
import {
  Search,
  Moon,
  Sun,
  Menu,
  X,
  Heart,
  Wrench,
  History,
  Trash2,
  ArrowUpRight,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';
import { Helmet } from 'react-helmet-async';
import { categories, tools } from '../data/tools';
import { useFocusMode } from '../contexts/FocusModeContext';
import {
  clearRecentTools,
  getRecentTools,
  recordRecentTool,
  subscribeRecentTools,
  type RecentToolItem,
} from '../utils/recentTools';
import { prefetchToolChunk } from '../utils/toolPrefetch';
import LanguageSelector from './LanguageSelector';

const CATEGORY_ID_SET = new Set(categories.map((c) => c.id));
const CATEGORY_NAME_MAP = new Map(categories.map((c) => [c.id, c.name]));

const RouteSkeleton = () => (
  <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
    <div className="bg-surface border border-border rounded-xl p-6 space-y-4">
      <div className="h-6 w-48 bg-bg-secondary rounded-lg" />
      <div className="h-4 w-80 max-w-full bg-bg-secondary rounded-lg" />
      <div className="h-48 w-full bg-bg-secondary/70 rounded-xl mt-4" />
    </div>
  </div>
);

const PRIMARY_NAV = [
  { label: 'Home', to: '/' },
  { label: 'All Tools', to: '/all' },
  { label: 'PDF Tools', to: '/pdf' },
  { label: 'Image Tools', to: '/image' },
  { label: 'AI Tools', to: '/all?group=ai' },
  { label: 'Calculators', to: '/calculator' },
  { label: 'Blog', to: '/blog' },
  { label: 'About Us', to: '/about' },
  { label: 'Contact', to: '/contact' },
];

export default function Layout() {
  const [isDark, setIsDark] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isRecentOpen, setIsRecentOpen] = useState(false);
  const [recentTools, setRecentTools] = useState<RecentToolItem[]>(() => getRecentTools());
  const desktopRecentRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const pathSlug = location.pathname.replace(/^\//, '').replace(/\/$/, '').toLowerCase();
  const resolvedSlug = pathSlug.startsWith('tool/') ? pathSlug.slice(5) : pathSlug;
  const categorySlug = pathSlug.endsWith('-tools') ? pathSlug.slice(0, -6) : pathSlug;
  const isCategoryPath = CATEGORY_ID_SET.has(categorySlug);
  const isHomePage = location.pathname === '/';
  const currentTool = tools.find(
    (t) => t.id.toLowerCase() === (resolvedSlug === 'pdf-to-text' ? 'pdf-to-word' : resolvedSlug)
  );
  const activeCategory = isCategoryPath
    ? categorySlug
    : currentTool
    ? currentTool.c
    : searchParams.get('c') || 'all';
  const { isFocusMode } = useFocusMode();
  const isStaticPage =
    ['about', 'contact', 'privacy', 'terms', 'disclaimer', 'blog'].includes(pathSlug) ||
    pathSlug.startsWith('blog/');
  const isStandaloneToolView =
    resolvedSlug === 'passport-photo-maker' || resolvedSlug === 'background-changer';
  const showGlobalChrome = !isFocusMode && !isStandaloneToolView;
  const showCategoryNav = showGlobalChrome && !isStaticPage && !isHomePage && !isCategoryPath;

  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem('lyt-dk');
      if (
        savedTheme === 'true' ||
        (!savedTheme && window.matchMedia('(prefers-color-scheme: dark)').matches)
      ) {
        setIsDark(true);
        document.documentElement.classList.add('dark');
      }
    } catch {
      // Ignore storage access errors in restricted contexts
    }
  }, []);

  useEffect(() => {
    setIsSearchOpen(false);
    setIsRecentOpen(false);
    setIsMenuOpen(false);
    setSearchQuery('');
  }, [location.pathname, location.search]);

  useEffect(() => {
    return subscribeRecentTools(() => {
      setRecentTools(getRecentTools());
    });
  }, []);

  useEffect(() => {
    if (currentTool?.id) {
      recordRecentTool(currentTool.id);
    }
  }, [currentTool?.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
        setIsRecentOpen(false);
        setIsMenuOpen(false);
      } else if (e.key === 'Escape') {
        setIsSearchOpen(false);
        setIsRecentOpen(false);
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (isSearchOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 20);
    }
  }, [isSearchOpen]);

  useEffect(() => {
    if (!isRecentOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (desktopRecentRef.current && !desktopRecentRef.current.contains(e.target as Node)) {
        setIsRecentOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isRecentOpen]);

  const toggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    document.documentElement.classList.toggle('dark');
    try {
      localStorage.setItem('lyt-dk', nextDark.toString());
    } catch {
      // Ignore storage access errors
    }
  };

  const filteredTools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return tools.filter((t) => t.popular).slice(0, 8);
    const words = q.split(/\s+/).filter(Boolean);
    return tools
      .map((t) => {
        const hayName = t.n.toLowerCase();
        const hayDesc = t.d.toLowerCase();
        const hayId = t.id.replace(/-/g, ' ');
        const hayCat = (CATEGORY_NAME_MAP.get(t.c) || t.c).toLowerCase();
        const matchesAll = words.every(
          (w) =>
            hayName.includes(w) ||
            hayDesc.includes(w) ||
            hayId.includes(w) ||
            hayCat.includes(w)
        );
        if (!matchesAll) return null;
        let score = 0;
        if (hayName === q) score += 100;
        else if (hayName.startsWith(q)) score += 60;
        else if (hayName.includes(q)) score += 40;
        if (hayId === q) score += 80;
        if (t.popular) score += 10;
        return { tool: t, score };
      })
      .filter((x): x is { tool: (typeof tools)[number]; score: number } => Boolean(x))
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map((x) => x.tool);
  }, [searchQuery]);

  const organizationSchema = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'LoveYouTools',
    alternateName: ['Love You Tools', 'LoveYouTools.in'],
    url: 'https://loveyoutools.in/',
    logo: 'https://loveyoutools.in/logo.png?v=2',
  };

  const isNavActive = (to: string) => {
    if (to === '/') return location.pathname === '/';
    if (to === '/all?group=ai') {
      return pathSlug === 'all' && searchParams.get('group') === 'ai';
    }
    if (to === '/all') {
      return pathSlug === 'all' && !searchParams.get('group');
    }
    return location.pathname === to || location.pathname.startsWith(`${to}/`);
  };

  return (
    <div className={`min-h-screen flex flex-col bg-bg text-text-primary transition-colors duration-200 ${isFocusMode ? 'bg-bg' : ''}`}>
      <Helmet>
        <script type="application/ld+json">{JSON.stringify(organizationSchema)}</script>
      </Helmet>

      {/* Header */}
      {showGlobalChrome && (
        <header className="sticky top-0 z-[70] bg-surface/95 backdrop-blur-md border-b border-border">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
            {/* Brand Logo */}
            <Link
              to="/"
              className="flex items-center gap-2 shrink-0 group focus:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-lg"
            >
              <div className="relative flex items-center justify-center w-8 h-8 rounded-lg bg-accent-soft">
                <Heart
                  className="w-5 h-5 fill-accent text-accent transition-transform group-hover:scale-105"
                  aria-hidden="true"
                />
                <Wrench
                  className="w-2.5 h-2.5 absolute text-white"
                  strokeWidth={2.75}
                  aria-hidden="true"
                />
              </div>
              <span
                className="font-extrabold text-[18px] tracking-tight text-text-primary leading-none whitespace-nowrap notranslate"
                translate="no"
              >
                LoveYou<span className="text-accent">Tools</span>
              </span>
            </Link>

            {/* Desktop Primary Navigation */}
            <nav
              aria-label="Primary Navigation"
              className="hidden lg:flex items-center gap-4 xl:gap-5 min-w-0"
            >
              {PRIMARY_NAV.map((item) => {
                const active = isNavActive(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={`text-[13.5px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'text-accent font-semibold'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            {/* Header Utility Actions */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsRecentOpen(false);
                  setIsMenuOpen(false);
                  setIsSearchOpen(true);
                }}
                aria-label="Search tools"
                className="inline-flex items-center gap-2 h-9 px-2.5 sm:px-3 rounded-lg border border-border bg-bg-secondary hover:border-accent/50 text-text-secondary hover:text-text-primary transition-colors whitespace-nowrap shrink-0"
              >
                <Search className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline lg:hidden xl:inline text-[13px] font-medium">
                  Search
                </span>
              </button>

              {/* Recently Used */}
              <div className="relative hidden sm:block shrink-0" ref={desktopRecentRef}>
                <button
                  type="button"
                  onClick={() => setIsRecentOpen((prev) => !prev)}
                  aria-expanded={isRecentOpen}
                  aria-label="Recently used tools"
                  title="Recently used tools"
                  className={`inline-flex items-center justify-center w-9 h-9 rounded-lg border transition-colors ${
                    isRecentOpen
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-border bg-surface hover:bg-bg-secondary text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <History className="w-4 h-4" />
                </button>

                {isRecentOpen && (
                  <div className="absolute right-0 top-full mt-2 w-80 bg-surface border border-border rounded-xl shadow-lg overflow-hidden z-[80]">
                    <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-border bg-bg-secondary">
                      <span className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                        <History className="w-3.5 h-3.5 text-accent" /> Recently Used
                      </span>
                      {recentTools.length > 0 && (
                        <button
                          type="button"
                          onClick={clearRecentTools}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-text-secondary hover:text-error transition-colors"
                        >
                          <Trash2 className="w-3 h-3" /> Clear
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-border">
                      {recentTools.length > 0 ? (
                        recentTools.map((rt) => {
                          const catName = CATEGORY_NAME_MAP.get(rt.c) || rt.c;
                          return (
                            <Link
                              key={rt.id}
                              to={`/${rt.id}`}
                              onPointerEnter={() => prefetchToolChunk(rt.id, rt.c)}
                              onTouchStart={() => prefetchToolChunk(rt.id, rt.c)}
                              onClick={() => setIsRecentOpen(false)}
                              className="flex items-center gap-3 p-3 hover:bg-bg-secondary transition-colors group"
                            >
                              <div className="w-8 h-8 rounded-lg bg-accent-soft flex items-center justify-center text-base shrink-0">
                                {rt.i}
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="font-semibold text-[13px] text-text-primary group-hover:text-accent transition-colors truncate">
                                  {rt.n}
                                </div>
                                <div className="text-xs text-text-secondary truncate">{catName}</div>
                              </div>
                              <ArrowUpRight className="w-3.5 h-3.5 text-text-secondary group-hover:text-accent shrink-0" />
                            </Link>
                          );
                        })
                      ) : (
                        <div className="p-5 text-center text-xs text-text-secondary">
                          No recent tools yet. Open any tool and it will appear here.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={toggleTheme}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-border bg-surface hover:bg-bg-secondary text-text-secondary hover:text-text-primary transition-colors shrink-0"
                aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                title={isDark ? 'Light mode' : 'Dark mode'}
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-border bg-surface hover:bg-bg-secondary text-text-primary transition-colors shrink-0"
                onClick={() => {
                  setIsSearchOpen(false);
                  setIsRecentOpen(false);
                  setIsMenuOpen((prev) => !prev);
                }}
                aria-label={isMenuOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={isMenuOpen}
              >
                {isMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Instant Global Search Overlay */}
      {showGlobalChrome && isSearchOpen && (
        <div
          className="fixed inset-0 z-[90] bg-black/40 backdrop-blur-[2px] flex items-start justify-center pt-16 sm:pt-24 px-4"
          onClick={() => setIsSearchOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Search tools"
        >
          <div
            className="w-full max-w-2xl bg-surface border border-border rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-border">
              <Search className="w-5 h-5 text-accent shrink-0" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search tools (e.g. JPG to PDF, Passport Photo, GST Calculator)..."
                className="flex-1 bg-transparent text-text-primary placeholder:text-text-secondary text-[15px] focus:outline-none min-w-0"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-xs font-medium text-text-secondary hover:text-text-primary px-2 py-1"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsSearchOpen(false)}
                aria-label="Close search"
                className="p-1.5 rounded-lg text-text-secondary hover:bg-bg-secondary hover:text-text-primary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 py-2 bg-bg-secondary border-b border-border flex items-center justify-between text-xs text-text-secondary">
              <span>{searchQuery ? `Matches (${filteredTools.length})` : 'Popular tools'}</span>
              <Link
                to="/all"
                onClick={() => setIsSearchOpen(false)}
                className="font-semibold text-accent hover:underline"
              >
                Browse all {tools.length} tools
              </Link>
            </div>

            <div className="max-h-[60vh] overflow-y-auto divide-y divide-border">
              {filteredTools.length > 0 ? (
                filteredTools.map((tool) => (
                  <Link
                    key={tool.id}
                    to={`/${tool.id}`}
                    onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
                    onClick={() => setIsSearchOpen(false)}
                    className="flex items-center gap-3.5 px-4 py-3 hover:bg-bg-secondary transition-colors group"
                  >
                    <div className="w-9 h-9 rounded-lg bg-accent-soft flex items-center justify-center text-lg shrink-0">
                      {tool.i}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-sm text-text-primary group-hover:text-accent transition-colors truncate">
                        {tool.n}
                      </div>
                      <div className="text-xs text-text-secondary truncate">{tool.d}</div>
                    </div>
                    <span className="text-[11px] font-medium text-text-secondary shrink-0">
                      {CATEGORY_NAME_MAP.get(tool.c) || tool.c}
                    </span>
                  </Link>
                ))
              ) : (
                <div className="p-8 text-center">
                  <p className="text-sm font-semibold text-text-primary mb-1">
                    No tools matched &ldquo;{searchQuery}&rdquo;
                  </p>
                  <p className="text-xs text-text-secondary">
                    Try searching for PDF, image, passport, resume, or calculator.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Navigation Drawer */}
      {showGlobalChrome && isMenuOpen && (
        <div className="lg:hidden fixed inset-0 top-16 z-[65] bg-surface overflow-y-auto border-t border-border">
          <div className="max-w-lg mx-auto px-4 py-5 space-y-6">
            <button
              type="button"
              onClick={() => {
                setIsMenuOpen(false);
                setIsSearchOpen(true);
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-border bg-bg-secondary text-text-secondary text-sm"
            >
              <Search className="w-4 h-4 text-accent" />
              <span>Search {tools.length} free online tools...</span>
            </button>

            <nav aria-label="Mobile Navigation" className="grid grid-cols-2 gap-2">
              {PRIMARY_NAV.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setIsMenuOpen(false)}
                  className={`px-3 py-2.5 rounded-lg text-sm font-medium border transition-colors ${
                    isNavActive(item.to)
                      ? 'border-accent/40 bg-accent-soft text-accent font-semibold'
                      : 'border-border bg-surface text-text-primary hover:bg-bg-secondary'
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </nav>

            <div className="pt-4 border-t border-border">
              <p className="text-xs font-semibold uppercase tracking-wider text-text-secondary mb-3">
                Tool Categories
              </p>
              <div className="grid grid-cols-2 gap-2">
                {categories
                  .filter((c) => c.id !== 'all')
                  .map((cat) => (
                    <Link
                      key={cat.id}
                      to={`/${cat.id}`}
                      onClick={() => setIsMenuOpen(false)}
                      className="px-3 py-2 rounded-lg text-sm bg-bg-secondary text-text-primary hover:text-accent transition-colors"
                    >
                      {cat.name} Tools
                    </Link>
                  ))}
              </div>
            </div>

            <div className="pt-4 border-t border-border flex items-center justify-between gap-3">
              <Link
                to="/smart-file-assistant"
                onClick={() => setIsMenuOpen(false)}
                className="inline-flex items-center gap-2 text-sm font-semibold text-accent"
              >
                <Sparkles className="w-4 h-4" /> Smart File Assistant
              </Link>
              <LanguageSelector compact />
            </div>
          </div>
        </div>
      )}

      {/* Subtle Secondary Category Bar on Individual Tool Pages */}
      {showCategoryNav && (
        <nav
          aria-label="Tool Categories"
          className="bg-bg-secondary border-b border-border overflow-x-auto no-scrollbar"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center gap-1 py-2">
            {categories.map((cat) => {
              const active = activeCategory === cat.id;
              return (
                <Link
                  key={cat.id}
                  to={`/${cat.id}`}
                  className={`whitespace-nowrap shrink-0 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                    active
                      ? 'bg-accent text-white'
                      : 'text-text-secondary hover:text-text-primary hover:bg-surface'
                  }`}
                >
                  {cat.name}
                </Link>
              );
            })}
          </div>
        </nav>
      )}

      {/* Main Content */}
      <main
        className={`flex-1 min-h-0 ${isFocusMode || isStandaloneToolView ? 'flex flex-col' : ''}`}
      >
        <Suspense fallback={<RouteSkeleton />}>
          <Outlet />
        </Suspense>
      </main>

      {/* Footer */}
      {showGlobalChrome && (
        <footer className="bg-bg-secondary border-t border-border mt-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-8 lg:gap-10">
              <div className="col-span-2 md:col-span-4 lg:col-span-2 space-y-4">
                <Link to="/" className="inline-flex items-center gap-2">
                  <div className="relative flex items-center justify-center w-8 h-8 rounded-lg bg-accent-soft">
                    <Heart className="w-5 h-5 fill-accent text-accent" aria-hidden="true" />
                    <Wrench className="w-2.5 h-2.5 absolute text-white" strokeWidth={2.75} aria-hidden="true" />
                  </div>
                  <span className="font-extrabold text-lg tracking-tight text-text-primary">
                    LoveYou<span className="text-accent">Tools</span>
                  </span>
                </Link>
                <p className="text-sm text-text-secondary max-w-sm leading-relaxed">
                  Free online PDF, image, document, AI, developer, and calculator tools designed to work quickly right in your web browser—no signup required.
                </p>
                <p className="inline-flex items-center gap-2 text-xs text-text-secondary">
                  <ShieldCheck className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                  Most tools process files directly on your device.
                </p>
              </div>

              <div>
                <h3 className="font-semibold text-sm text-text-primary mb-3">Popular Tools</h3>
                <ul className="space-y-2 text-sm text-text-secondary">
                  <li><Link to="/jpg-to-pdf" className="hover:text-accent transition-colors">JPG to PDF</Link></li>
                  <li><Link to="/merge-pdf" className="hover:text-accent transition-colors">Merge PDF</Link></li>
                  <li><Link to="/compress-pdf" className="hover:text-accent transition-colors">Compress PDF</Link></li>
                  <li><Link to="/passport-photo-maker" className="hover:text-accent transition-colors">Passport Photo Maker</Link></li>
                  <li><Link to="/background-remover" className="hover:text-accent transition-colors">AI Background Remover</Link></li>
                  <li><Link to="/gst-calculator-india" className="hover:text-accent transition-colors">GST Calculator India</Link></li>
                </ul>
              </div>

              <div>
                <h3 className="font-semibold text-sm text-text-primary mb-3">Categories</h3>
                <ul className="space-y-2 text-sm text-text-secondary">
                  <li><Link to="/pdf" className="hover:text-accent transition-colors">PDF Tools</Link></li>
                  <li><Link to="/image" className="hover:text-accent transition-colors">Image Tools</Link></li>
                  <li><Link to="/all?group=ai" className="hover:text-accent transition-colors">AI Tools</Link></li>
                  <li><Link to="/calculator" className="hover:text-accent transition-colors">Calculators</Link></li>
                  <li><Link to="/developer" className="hover:text-accent transition-colors">Developer Tools</Link></li>
                  <li><Link to="/text" className="hover:text-accent transition-colors">Text &amp; Writing</Link></li>
                </ul>
              </div>

              <div>
                <h3 className="font-semibold text-sm text-text-primary mb-3">Company</h3>
                <ul className="space-y-2 text-sm text-text-secondary">
                  <li><Link to="/all" className="hover:text-accent transition-colors">All Tools</Link></li>
                  <li><Link to="/blog" className="hover:text-accent transition-colors">Blog &amp; Guides</Link></li>
                  <li><Link to="/about" className="hover:text-accent transition-colors">About Us</Link></li>
                  <li><Link to="/contact" className="hover:text-accent transition-colors">Contact</Link></li>
                  <li><Link to="/privacy" className="hover:text-accent transition-colors">Privacy Policy</Link></li>
                  <li><Link to="/terms" className="hover:text-accent transition-colors">Terms of Service</Link></li>
                  <li><Link to="/disclaimer" className="hover:text-accent transition-colors">Disclaimer</Link></li>
                </ul>
              </div>
            </div>

            <div className="border-t border-border mt-10 pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-text-secondary">
              <p>&copy; {new Date().getFullYear()} LoveYouTools. All rights reserved.</p>
              <div className="flex items-center gap-4">
                <Link to="/smart-file-assistant" className="hover:text-accent transition-colors inline-flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-accent" /> Smart File Assistant
                </Link>
                <LanguageSelector compact />
              </div>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
