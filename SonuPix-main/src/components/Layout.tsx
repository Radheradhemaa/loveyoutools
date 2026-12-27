import { useState, useEffect, useRef, useMemo, Suspense } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import {
  Search,
  Moon,
  Sun,
  Menu,
  X,
  ChevronDown,
  Home as HomeIcon,
  Image as ImageIcon,
  FileText,
} from 'lucide-react';
import { Helmet } from 'react-helmet-async';
import { tools } from '../data/tools';
import { prefetchToolChunk } from '../utils/toolPrefetch';
import LanguageSelector from './LanguageSelector';
import PWAInstallButton from './PWAInstallButton';
import OfflineIndicator from './OfflineIndicator';
import { useFocusMode } from '../contexts/FocusModeContext';

export interface LayoutOutletContext {
  openSidebar: () => void;
  openSidebarCategory: (category: 'image' | 'pdf') => void;
  isDark: boolean;
  toggleTheme: () => void;
  isFreshToolWindow: boolean;
}

const RouteSkeleton = () => (
  <div className="p-3 sm:p-4">
    <div className="bg-surface border border-border rounded-xl p-5 space-y-3 animate-pulse">
      <div className="h-5 w-44 bg-bg-secondary rounded-md" />
      <div className="h-3.5 w-72 max-w-full bg-bg-secondary rounded-md" />
      <div className="h-44 w-full bg-bg-secondary/70 rounded-lg mt-3" />
    </div>
  </div>
);

export default function Layout() {
  const [isDark, setIsDark] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarFilter, setSidebarFilter] = useState('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isImageMenuExpanded, setIsImageMenuExpanded] = useState(true);
  const [isPdfMenuExpanded, setIsPdfMenuExpanded] = useState(true);
  const desktopSearchRef = useRef<HTMLDivElement>(null);
  const location = useLocation();

  const { isFocusMode } = useFocusMode();
  const pathSlug = location.pathname.replace(/^\//, '').replace(/\/$/, '').toLowerCase();
  const resolvedSlug = pathSlug.startsWith('tool/') ? pathSlug.slice(5) : pathSlug;
  const normalizedSlug = resolvedSlug === 'pdf-to-text' ? 'pdf-to-word' : resolvedSlug;
  const currentTool = tools.find((t) => t.id.toLowerCase() === normalizedSlug);
  const isHomeRoute =
    pathSlug === '' ||
    pathSlug === 'image' ||
    pathSlug === 'image-tools' ||
    pathSlug === 'pdf' ||
    pathSlug === 'pdf-tools';
  const isFreshToolWindow = Boolean(currentTool) && isFocusMode;

  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem('sonupix-dk');
      if (
        savedTheme === 'true' ||
        (!savedTheme && window.matchMedia('(prefers-color-scheme: dark)').matches)
      ) {
        setIsDark(true);
        document.documentElement.classList.add('dark');
      }
    } catch {
      // Ignore storage access errors in restricted iframes
    }
  }, []);

  useEffect(() => {
    setIsSidebarOpen(false);
    setSearchQuery('');
  }, [location.pathname, location.search]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (desktopSearchRef.current && !desktopSearchRef.current.contains(e.target as Node)) {
        setSearchQuery('');
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchQuery('');
        setIsSidebarOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const toggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    document.documentElement.classList.toggle('dark', nextDark);
    try {
      localStorage.setItem('sonupix-dk', nextDark.toString());
    } catch {
      // Ignore storage access errors
    }
  };

  const filteredSearchTools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return tools.filter(
      (t) => t.n.toLowerCase().includes(q) || t.d.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const imageTools = useMemo(() => tools.filter((t) => t.c === 'image'), []);
  const pdfTools = useMemo(() => tools.filter((t) => t.c === 'pdf'), []);

  const filteredImageTools = useMemo(() => {
    const q = sidebarFilter.trim().toLowerCase();
    if (!q) return imageTools;
    return imageTools.filter(
      (t) => t.n.toLowerCase().includes(q) || t.d.toLowerCase().includes(q)
    );
  }, [sidebarFilter, imageTools]);

  const filteredPdfTools = useMemo(() => {
    const q = sidebarFilter.trim().toLowerCase();
    if (!q) return pdfTools;
    return pdfTools.filter(
      (t) => t.n.toLowerCase().includes(q) || t.d.toLowerCase().includes(q)
    );
  }, [sidebarFilter, pdfTools]);

  const organizationSchema = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'SonuPix',
    url: 'https://www.sonupix.com/',
    logo: 'https://www.sonupix.com/assets/aistudio/SonuPix_Camera_Wordmark_Logo_cec453f3.png',
  };

  const outletContext: LayoutOutletContext = {
    openSidebar: () => {
      setIsImageMenuExpanded(true);
      setIsPdfMenuExpanded(true);
      setIsSidebarOpen(true);
    },
    openSidebarCategory: (category: 'image' | 'pdf') => {
      setSidebarFilter('');
      setIsImageMenuExpanded(category === 'image');
      setIsPdfMenuExpanded(category === 'pdf');
      setIsSidebarOpen(true);
    },
    isDark,
    toggleTheme,
    isFreshToolWindow,
  };

  const SidebarContent = (
    <div className="flex flex-col h-full min-h-0">
      <div className="p-2 space-y-0.5 flex-1 overflow-y-auto">
        <Link
          to="/"
          className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
            isHomeRoute
              ? 'bg-accent/10 text-accent'
              : 'text-text-secondary hover:bg-bg-secondary hover:text-text-primary'
          }`}
        >
          <HomeIcon className="w-4 h-4 shrink-0" />
          <span>Home</span>
        </Link>

        {/* Quick Filter */}
        <div className="relative px-0.5 pt-1 pb-1">
          <Search className="w-3.5 h-3.5 text-text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={sidebarFilter}
            onChange={(e) => setSidebarFilter(e.target.value)}
            placeholder="Filter tools..."
            aria-label="Filter tools"
            className="w-full h-8.5 pl-8 pr-6 rounded-md bg-bg border border-border text-[13px] text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent/40 focus:border-accent"
          />
          {sidebarFilter && (
            <button
              type="button"
              onClick={() => setSidebarFilter('')}
              aria-label="Clear filter"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-text-muted hover:text-text-primary"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Collapsible Vertical Image Tools Menu */}
        <div className="pt-0.5">
          <button
            type="button"
            onClick={() => setIsImageMenuExpanded((prev) => !prev)}
            aria-expanded={isImageMenuExpanded || Boolean(sidebarFilter)}
            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
              currentTool?.c === 'image'
                ? 'bg-bg-secondary text-text-primary'
                : 'text-text-secondary hover:bg-bg-secondary hover:text-text-primary'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <ImageIcon className="w-4 h-4 text-accent shrink-0" />
              <span className="truncate">Image Tools</span>
            </span>
            <span className="flex items-center gap-1 shrink-0">
              <span className="font-mono tabular-nums text-[11px] font-semibold text-text-muted">
                {filteredImageTools.length}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-text-muted transition-transform duration-200 ${
                  isImageMenuExpanded || sidebarFilter ? 'rotate-180' : ''
                }`}
              />
            </span>
          </button>

          {(isImageMenuExpanded || Boolean(sidebarFilter)) && (
            <nav aria-label="Image tools list" className="mt-1 space-y-0.5 pl-0.5">
              {filteredImageTools.length > 0 ? (
                filteredImageTools.map((tool) => {
                  const isActive = currentTool?.id === tool.id;
                  return (
                    <Link
                      key={tool.id}
                      to={`/${tool.id}`}
                      onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
                      onTouchStart={() => prefetchToolChunk(tool.id, tool.c)}
                      className={`flex items-center gap-2.5 px-2 py-1.5 rounded-md text-[13.5px] leading-snug transition-colors min-h-[34px] ${
                        isActive
                          ? 'bg-accent text-white font-semibold'
                          : 'text-text-secondary hover:bg-bg-secondary hover:text-text-primary font-medium'
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded flex items-center justify-center text-[13px] shrink-0 ${
                          isActive ? 'bg-white/20' : 'bg-bg-secondary dark:bg-bg'
                        }`}
                      >
                        {tool.i}
                      </span>
                      <span className="truncate">{tool.n}</span>
                    </Link>
                  );
                })
              ) : (
                <div className="px-2 py-2 text-xs text-text-muted text-center">
                  No matching image tools.
                </div>
              )}
            </nav>
          )}
        </div>

        {/* Collapsible Vertical PDF Tools Menu */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setIsPdfMenuExpanded((prev) => !prev)}
            aria-expanded={isPdfMenuExpanded || Boolean(sidebarFilter)}
            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
              currentTool?.c === 'pdf'
                ? 'bg-bg-secondary text-text-primary'
                : 'text-text-secondary hover:bg-bg-secondary hover:text-text-primary'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="truncate">PDF Tools</span>
            </span>
            <span className="flex items-center gap-1 shrink-0">
              <span className="font-mono tabular-nums text-[11px] font-semibold text-text-muted">
                {filteredPdfTools.length}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-text-muted transition-transform duration-200 ${
                  isPdfMenuExpanded || sidebarFilter ? 'rotate-180' : ''
                }`}
              />
            </span>
          </button>

          {(isPdfMenuExpanded || Boolean(sidebarFilter)) && (
            <nav aria-label="PDF tools list" className="mt-1 space-y-0.5 pl-0.5">
              {filteredPdfTools.length > 0 ? (
                filteredPdfTools.map((tool) => {
                  const isActive = currentTool?.id === tool.id;
                  return (
                    <Link
                      key={tool.id}
                      to={`/${tool.id}`}
                      onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
                      onTouchStart={() => prefetchToolChunk(tool.id, tool.c)}
                      className={`flex items-center gap-2.5 px-2 py-1.5 rounded-md text-[13.5px] leading-snug transition-colors min-h-[34px] ${
                        isActive
                          ? 'bg-accent text-white font-semibold'
                          : 'text-text-secondary hover:bg-bg-secondary hover:text-text-primary font-medium'
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded flex items-center justify-center text-[13px] shrink-0 ${
                          isActive ? 'bg-white/20' : 'bg-bg-secondary dark:bg-bg'
                        }`}
                      >
                        {tool.i}
                      </span>
                      <span className="truncate">{tool.n}</span>
                    </Link>
                  );
                })
              ) : (
                <div className="px-2 py-2 text-xs text-text-muted text-center">
                  No matching PDF tools.
                </div>
              )}
            </nav>
          )}
        </div>
      </div>

      {/* Subtle App Footer inside Sidebar */}
      <div className="px-2.5 py-2 border-t border-border space-y-1.5 shrink-0 bg-surface">
        <nav aria-label="Legal" className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] font-medium text-text-muted">
          <Link to="/about" className="hover:text-text-primary transition-colors">About</Link>
          <Link to="/contact" className="hover:text-text-primary transition-colors">Contact</Link>
          <Link to="/privacy" className="hover:text-text-primary transition-colors">Privacy</Link>
          <Link to="/terms" className="hover:text-text-primary transition-colors">Terms</Link>
          <Link to="/disclaimer" className="hover:text-text-primary transition-colors">Disclaimer</Link>
        </nav>
        <p className="text-[10px] text-text-muted">
          &copy; {new Date().getFullYear()} SonuPix
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-[100dvh] flex flex-col bg-bg text-text-primary">
      <Helmet>
        <script type="application/ld+json">{JSON.stringify(organizationSchema)}</script>
      </Helmet>

      {/* Compact Sticky App Header (hidden in fresh full-space tool window without unmounting Outlet) */}
      <header
        className={
          isFreshToolWindow
            ? 'hidden'
            : 'sticky top-0 z-[70] h-12 bg-surface/95 backdrop-blur-md border-b border-border shrink-0'
        }
      >
        <div className="h-full px-2.5 sm:px-4 flex items-center justify-between gap-2 sm:gap-3">
          {/* Left: Mobile drawer button + Brand Logo (unchanged) */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsSidebarOpen((prev) => !prev)}
              className="lg:hidden w-9 h-9 inline-flex items-center justify-center rounded-lg text-text-secondary hover:bg-bg-secondary hover:text-text-primary transition-colors"
              aria-label="Open tools menu"
              aria-expanded={isSidebarOpen}
            >
              {isSidebarOpen ? <X className="w-4.5 h-4.5" /> : <Menu className="w-4.5 h-4.5" />}
            </button>
            <Link
              to="/"
              className="flex items-center shrink-0"
              onClick={() => setSearchQuery('')}
              aria-label="SonuPix Home"
            >
              <img
                src="/logo-header.webp"
                alt="SonuPix"
                width={132}
                height={44}
                fetchPriority="high"
                decoding="async"
                className="h-7 sm:h-9 w-auto object-contain select-none"
              />
            </Link>
          </div>

          {/* Center: Compact Desktop Search */}
          <div className="hidden md:flex flex-1 max-w-sm items-center" ref={desktopSearchRef}>
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder={`Search ${tools.length} tools (Image, PDF, QR)...`}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full h-8.5 pl-8 pr-7 rounded-lg bg-bg-secondary/70 border border-border text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent/40 focus:bg-surface transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-text-muted hover:text-text-primary"
                >
                  <X className="w-3 h-3" />
                </button>
              )}

              {searchQuery && (
                <div className="absolute top-full mt-1.5 left-0 right-0 bg-surface border border-border rounded-xl shadow-lg max-h-72 overflow-y-auto z-[90]">
                  {filteredSearchTools.length > 0 ? (
                    filteredSearchTools.map((tool) => (
                      <Link
                        key={tool.id}
                        to={`/${tool.id}`}
                        onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
                        onClick={() => setSearchQuery('')}
                        className="flex items-center gap-2 px-2.5 py-2 hover:bg-bg-secondary border-b border-border/60 last:border-0 transition-colors"
                      >
                        <span className="w-6 h-6 rounded bg-bg-secondary flex items-center justify-center text-xs shrink-0">
                          {tool.i}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-text-primary truncate">{tool.n}</div>
                          <div className="text-[11px] text-text-muted truncate">{tool.d}</div>
                        </div>
                      </Link>
                    ))
                  ) : (
                    <div className="p-3 text-center text-xs text-text-muted">No tools found.</div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right: Controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="sm:hidden">
              <LanguageSelector compact />
            </div>
            <div className="hidden sm:block">
              <LanguageSelector />
            </div>

            <PWAInstallButton compact />

            <button
              type="button"
              onClick={toggleTheme}
              className="w-8.5 h-8.5 inline-flex items-center justify-center rounded-lg border border-border bg-surface hover:bg-bg-secondary text-text-secondary hover:text-text-primary transition-colors shrink-0 cursor-pointer"
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </header>

      {/* Body Shell: Compact Left Vertical Sidebar ALWAYS Visible + Right Active Tool Area */}
      <div className="flex-1 flex min-w-0">
        {/* Desktop Sticky Left Rail */}
        <aside
          aria-label="Tools navigation"
          className={
            isFreshToolWindow
              ? 'hidden'
              : 'hidden lg:flex flex-col w-[256px] shrink-0 bg-surface border-r border-border sticky top-12 h-[calc(100vh-3rem)]'
          }
        >
          {SidebarContent}
        </aside>

        {/* Mobile Slide-Over Drawer */}
        {!isFreshToolWindow && isSidebarOpen && (
          <div className="lg:hidden fixed inset-0 z-[100] flex">
            <div
              className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
              onClick={() => setIsSidebarOpen(false)}
              aria-hidden="true"
            />
            <aside
              aria-label="Tools navigation"
              className="relative w-[282px] max-w-[85vw] h-full bg-surface border-r border-border shadow-xl flex flex-col z-10"
            >
              <div className="h-12 px-2.5 border-b border-border flex items-center justify-between shrink-0">
                <Link to="/" onClick={() => setIsSidebarOpen(false)} className="flex items-center">
                  <img
                    src="/logo-header.webp"
                    alt="SonuPix"
                    width={116}
                    height={38}
                    className="h-7.5 w-auto object-contain"
                  />
                </Link>
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(false)}
                  aria-label="Close menu"
                  className="w-8.5 h-8.5 inline-flex items-center justify-center rounded-lg text-text-secondary hover:bg-bg-secondary"
                >
                  <X className="w-4.5 h-4.5" />
                </button>
              </div>
              <div className="flex-1 min-h-0 flex flex-col">{SidebarContent}</div>
            </aside>
          </div>
        )}

        {/* Right Side Active Workspace (constant fiber position so selected files stay mounted) */}
        <main className={isFreshToolWindow ? 'flex-1 min-w-0 flex flex-col' : 'flex-1 min-w-0'}>
          <Suspense fallback={<RouteSkeleton />}>
            <Outlet context={outletContext} />
          </Suspense>
        </main>
      </div>

      <OfflineIndicator />
    </div>
  );
}
