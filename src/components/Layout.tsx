import { useEffect, useMemo, useRef, useState, Suspense, type ComponentType } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import {
  ChevronDown,
  ChevronRight,
  Search,
  Menu,
  X,
  Sun,
  Moon,
  Star,
  Clock,
  Check,
  Image as ImageIcon,
  FileText,
  Type,
  Code2,
  Calculator,
  Sparkles,
  Grid,
  Settings,
  Twitter,
  Instagram,
  Share2,
  ArrowRight,
  Home as HomeIcon,
  SearchCode,
  Wand2,
  Share,
  TrendingUp,
  HeartPulse,
  Briefcase,
} from 'lucide-react';
import { tools } from '../data/tools';
import { CATEGORY_NAME_MAP, getCategoryCount, getGroupCount } from '../data/toolGroups';
import { useFocusMode } from '../contexts/FocusModeContext';
import { useWorkspace } from '../contexts/WorkspaceContext';
import { recordRecentTool } from '../utils/recentTools';
import { prefetchToolChunk } from '../utils/toolPrefetch';
import CommandSearch from './CommandSearch';
import SettingsModal from './SettingsModal';
import LanguageSelector from './LanguageSelector';
import { useGlobalPinchZoom } from '../lib/useGlobalPinchZoom';

interface DropdownConfig {
  id: string;
  label: string;
  to: string;
  icon: ComponentType<{ className?: string }>;
  category: string;
  featuredIds: string[];
  accentBg: string;
}

const NAV_DROPDOWNS: DropdownConfig[] = [
  {
    id: 'image',
    label: 'Image Tools',
    to: '/image',
    icon: ImageIcon,
    category: 'image',
    featuredIds: [
      'image-compressor',
      'background-remover',
      'passport-photo-maker',
      'image-resizer',
      'image-cropper',
      'ai-photo-enhancer',
    ],
    accentBg: 'bg-[#FFF4EC] text-[#F97316] dark:bg-[#2E1D12] dark:text-[#FB923C]',
  },
  {
    id: 'pdf',
    label: 'PDF Tools',
    to: '/pdf',
    icon: FileText,
    category: 'pdf',
    featuredIds: [
      'pdf-to-jpg',
      'jpg-to-pdf',
      'merge-pdf',
      'compress-pdf',
      'pdf-to-word',
      'word-to-pdf',
    ],
    accentBg: 'bg-[#FFF4EC] text-[#F97316] dark:bg-[#2E1D12] dark:text-[#FB923C]',
  },
  {
    id: 'text',
    label: 'Text Tools',
    to: '/text',
    icon: Type,
    category: 'text',
    featuredIds: [
      'word-counter',
      'case-converter',
      'text-diff-checker',
      'remove-duplicate-lines',
      'lorem-ipsum-generator',
      'ai-text-humanizer',
    ],
    accentBg: 'bg-[#FFF4EC] text-[#F97316] dark:bg-[#2E1D12] dark:text-[#FB923C]',
  },
  {
    id: 'developer',
    label: 'Developer Tools',
    to: '/developer',
    icon: Code2,
    category: 'developer',
    featuredIds: [
      'json-formatter-validator',
      'base64-encoder-decoder',
      'url-encode-decode',
      'jwt-decoder',
      'regex-tester',
      'sql-query-formatter',
    ],
    accentBg: 'bg-[#FFF4EC] text-[#F97316] dark:bg-[#2E1D12] dark:text-[#FB923C]',
  },
];

const EXTRA_CATEGORY_LINKS = [
  { id: 'ai', label: 'AI Tools', to: '/all?group=ai', icon: Sparkles, count: () => getGroupCount('ai') },
  { id: 'calculator', label: 'Calculators', to: '/calculator', icon: Calculator, count: () => getCategoryCount('calculator') },
  { id: 'seo', label: 'SEO Tools', to: '/seo', icon: SearchCode, count: () => getCategoryCount('seo') },
  { id: 'generator', label: 'Generators', to: '/generator', icon: Wand2, count: () => getCategoryCount('generator') },
  { id: 'social', label: 'Social Tools', to: '/social', icon: Share, count: () => getCategoryCount('social') },
  { id: 'finance', label: 'Finance Tools', to: '/all?group=finance', icon: TrendingUp, count: () => getGroupCount('finance') },
  { id: 'health', label: 'Health Tools', to: '/all?group=health', icon: HeartPulse, count: () => getGroupCount('health') },
  { id: 'productivity', label: 'Productivity', to: '/all?group=productivity', icon: Briefcase, count: () => getGroupCount('productivity') },
];

const RouteSkeleton = () => (
  <div className="max-w-[1280px] mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
    <div className="bg-surface border border-border rounded-2xl p-5 space-y-3 animate-pulse">
      <div className="h-5 w-44 bg-bg-secondary rounded-lg" />
      <div className="h-3.5 w-72 max-w-full bg-bg-secondary rounded-lg" />
      <div className="h-36 w-full bg-bg-secondary/70 rounded-xl mt-3" />
    </div>
  </div>
);

function BrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      to="/"
      className="inline-flex items-center gap-2 focus:outline-none group whitespace-nowrap shrink-0"
      aria-label="LoveYouTools home"
    >
      <svg
        width={compact ? '26' : '30'}
        height={compact ? '26' : '30'}
        viewBox="0 0 24 24"
        className="shrink-0 transition-transform duration-150 group-hover:scale-105"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="lyt-brand-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FB923C" />
            <stop offset="100%" stopColor="#EA580C" />
          </linearGradient>
        </defs>
        <path
          d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"
          fill="url(#lyt-brand-grad)"
          stroke="url(#lyt-brand-grad)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <g transform="scale(0.55) translate(9.5, 9.5)">
          <path
            d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"
            fill="none"
            stroke="#ffffff"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </svg>
      <span
        className={`font-extrabold tracking-tight text-text-primary leading-none ${
          compact ? 'text-[16px]' : 'text-[17px] sm:text-[19px]'
        }`}
      >
        LoveYou<span className="pb-gradient-text">Tools</span>
      </span>
    </Link>
  );
}

export default function Layout() {
  const location = useLocation();
  const { isFocusMode } = useFocusMode();
  const {
    favorites,
    recentTools,
    isDark,
    toggleTheme,
    openSearch,
    openSettings,
    mobileSidebarOpen,
    setMobileSidebarOpen,
    toasts,
    dismissToast,
    showToast,
  } = useWorkspace();

  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const [expandedMobileGroup, setExpandedMobileGroup] = useState<string | null>(null);
  const navContainerRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const shellScrollRef = useRef<HTMLDivElement>(null);
  const pinchShellRef = useRef<HTMLDivElement>(null);
  useGlobalPinchZoom(pinchShellRef, shellScrollRef);

  const pathSlug = location.pathname.replace(/^\//, '').replace(/\/$/, '').toLowerCase();
  const resolvedSlug = pathSlug.startsWith('tool/') ? pathSlug.slice(5) : pathSlug;
  const currentTool = useMemo(
    () =>
      tools.find(
        (t) =>
          t.id.toLowerCase() === (resolvedSlug === 'pdf-to-text' ? 'pdf-to-word' : resolvedSlug)
      ),
    [resolvedSlug]
  );

  const isStandaloneToolView =
    resolvedSlug === 'passport-photo-maker' || resolvedSlug === 'background-changer';
  const showGlobalChrome = !isFocusMode && !isStandaloneToolView;

  const toolMap = useMemo(() => new Map(tools.map((t) => [t.id, t])), []);

  const dropdownItems = useMemo(() => {
    const map: Record<string, typeof tools> = {};
    for (const cfg of NAV_DROPDOWNS) {
      const picked = cfg.featuredIds
        .map((id) => toolMap.get(id))
        .filter((t): t is (typeof tools)[number] => Boolean(t));
      if (picked.length < 6) {
        const extras = tools
          .filter((t) => t.c === cfg.category && !picked.some((p) => p.id === t.id))
          .slice(0, 6 - picked.length);
        map[cfg.id] = [...picked, ...extras];
      } else {
        map[cfg.id] = picked;
      }
    }
    return map;
  }, [toolMap]);

  // Close menus on route change
  useEffect(() => {
    setMobileSidebarOpen(false);
    setOpenDropdown(null);
  }, [location.pathname, location.search, location.hash, setMobileSidebarOpen]);

  // Record recently used tool
  useEffect(() => {
    if (currentTool?.id) {
      recordRecentTool(currentTool.id);
    }
  }, [currentTool?.id]);

  // Close dropdown on outside click or Escape
  useEffect(() => {
    if (!openDropdown) return;
    const onPointerDown = (e: MouseEvent) => {
      if (navContainerRef.current && !navContainerRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenDropdown(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openDropdown]);

  // Lock body scroll while mobile drawer is open
  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileSidebarOpen]);

  const handleEnterDropdown = (id: string) => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setOpenDropdown(id);
  };

  const handleLeaveDropdown = () => {
    closeTimerRef.current = window.setTimeout(() => {
      setOpenDropdown(null);
    }, 120);
  };

  const handleShareSite = async () => {
    const shareUrl = 'https://loveyoutools.in';
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'LoveYouTools – Free Online Tools',
          text: 'Fast, easy and secure free online tools for PDF, images, text, and developers.',
          url: shareUrl,
        });
        return;
      } catch {
        // User cancelled or share failed; fall back to copy
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Website link copied', 'success');
    } catch {
      showToast('Share https://loveyoutools.in');
    }
  };

  const activeCategory = currentTool?.c || pathSlug.replace(/-tools$/, '');

  return (
    <div
      ref={shellScrollRef}
      className="min-h-[100dvh] w-full overflow-x-auto lg:overflow-x-visible bg-bg text-text-primary"
      style={{
        WebkitOverflowScrolling: 'touch',
        touchAction: 'pan-x pan-y pinch-zoom',
      }}
    >
      <div
        ref={pinchShellRef}
        className={
          showGlobalChrome
            ? 'min-h-screen w-full flex flex-col bg-bg text-text-primary lg:overflow-x-clip'
            : 'min-h-[100dvh] w-full flex flex-col bg-bg text-text-primary'
        }
      >
      {/* 1. Top Gradient Announcement Bar (non-sticky so mobile sticky height stays minimal) */}
      {showGlobalChrome && (
        <div className="pb-gradient text-white">
          <div className="max-w-[1280px] mx-auto px-3 sm:px-6 h-7 sm:h-8 flex items-center justify-center gap-2 text-[10.5px] sm:text-xs font-medium tracking-wide">
            <Sparkles className="w-3 h-3 shrink-0 opacity-90" aria-hidden="true" />
            <span className="truncate">
              100+ Free Online Tools &middot; Fast, Private &amp; No Sign-Up Required
            </span>
            <Link
              to="/all"
              className="hidden sm:inline-flex items-center gap-0.5 font-semibold underline underline-offset-2 hover:opacity-90 whitespace-nowrap shrink-0"
            >
              Explore <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
        </div>
      )}

      {/* 2. Sticky Purple-Blue Pro Header */}
      {showGlobalChrome && (
        <header className="sticky top-0 z-40 h-12 sm:h-16 bg-surface/95 backdrop-blur-md border-b border-border/90 shadow-[0_2px_14px_-6px_rgba(17,20,58,0.08)]">
          <div
            ref={navContainerRef}
            className="max-w-[1280px] mx-auto h-full px-2.5 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4"
          >
            {/* Left: Mobile Hamburger + Brand Logo */}
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                className="lg:hidden w-9 h-9 rounded-xl flex items-center justify-center text-text-primary hover:bg-bg-secondary transition-colors shrink-0"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>
              <BrandLogo />
            </div>

            {/* Center: Desktop Navigation with Dropdowns */}
            <nav
              className="hidden lg:flex items-center gap-1 xl:gap-2 text-[13.5px] font-semibold"
              aria-label="Primary navigation"
            >
              <Link
                to="/"
                className={`px-3 py-2 rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  location.pathname === '/'
                    ? 'text-accent bg-accent-soft'
                    : 'text-text-secondary hover:text-text-primary hover:bg-bg-secondary/70'
                }`}
              >
                Home
              </Link>

              {NAV_DROPDOWNS.map((cfg) => {
                const isOpen = openDropdown === cfg.id;
                const isCurrent = activeCategory === cfg.category;
                const Icon = cfg.icon;
                const list = dropdownItems[cfg.id] || [];
                return (
                  <div
                    key={cfg.id}
                    className="relative"
                    onMouseEnter={() => handleEnterDropdown(cfg.id)}
                    onMouseLeave={handleLeaveDropdown}
                  >
                    <button
                      type="button"
                      onClick={() => setOpenDropdown(isOpen ? null : cfg.id)}
                      aria-expanded={isOpen}
                      aria-haspopup="menu"
                      className={`inline-flex items-center gap-1 px-3 py-2 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isOpen || isCurrent
                          ? 'text-accent bg-accent-soft'
                          : 'text-text-secondary hover:text-text-primary hover:bg-bg-secondary/70'
                      }`}
                    >
                      <span>{cfg.label}</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-150 ${
                          isOpen ? 'rotate-180 text-accent' : 'opacity-70'
                        }`}
                      />
                    </button>

                    {isOpen && (
                      <div
                        role="menu"
                        className="absolute left-0 top-full pt-2 w-[310px] z-50"
                      >
                        <div className="bg-surface border border-border rounded-2xl p-2 shadow-[0_18px_40px_-12px_rgba(17,20,58,0.18)] dark:shadow-[0_18px_40px_-12px_rgba(0,0,0,0.55)]">
                          <div className="px-2.5 py-1.5 flex items-center justify-between border-b border-border/70 mb-1.5">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-text-primary">
                              <span
                                className={`w-5 h-5 rounded-md inline-flex items-center justify-center ${cfg.accentBg}`}
                              >
                                <Icon className="w-3 h-3" />
                              </span>
                              {cfg.label}
                            </span>
                            <Link
                              to={cfg.to}
                              onClick={() => setOpenDropdown(null)}
                              className="text-[11px] font-semibold text-accent hover:underline"
                            >
                              View all
                            </Link>
                          </div>
                          <div className="space-y-0.5">
                            {list.map((tool) => (
                              <Link
                                key={tool.id}
                                to={`/${tool.id}`}
                                role="menuitem"
                                onClick={() => setOpenDropdown(null)}
                                onPointerEnter={() => prefetchToolChunk(tool.id, tool.c)}
                                className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-bg-secondary/80 transition-colors group"
                              >
                                <span
                                  className={`w-8 h-8 rounded-lg flex items-center justify-center text-base shrink-0 ${cfg.accentBg}`}
                                  aria-hidden="true"
                                >
                                  {tool.i}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="text-[13px] font-semibold text-text-primary group-hover:text-accent truncate">
                                    {tool.n}
                                  </div>
                                  <div className="text-[11px] text-text-secondary truncate">
                                    {tool.d}
                                  </div>
                                </div>
                              </Link>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* All Categories / More Dropdown */}
              <div
                className="relative"
                onMouseEnter={() => handleEnterDropdown('more')}
                onMouseLeave={handleLeaveDropdown}
              >
                <button
                  type="button"
                  onClick={() => setOpenDropdown(openDropdown === 'more' ? null : 'more')}
                  aria-expanded={openDropdown === 'more'}
                  aria-haspopup="menu"
                  className={`inline-flex items-center gap-1 px-3 py-2 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    openDropdown === 'more'
                      ? 'text-accent bg-accent-soft'
                      : 'text-text-secondary hover:text-text-primary hover:bg-bg-secondary/70'
                  }`}
                >
                  <span>More</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${
                      openDropdown === 'more' ? 'rotate-180 text-accent' : 'opacity-70'
                    }`}
                  />
                </button>

                {openDropdown === 'more' && (
                  <div
                    role="menu"
                    className="absolute right-0 top-full pt-2 w-[300px] z-50"
                  >
                    <div className="bg-surface border border-border rounded-2xl p-2 shadow-[0_18px_40px_-12px_rgba(17,20,58,0.18)] dark:shadow-[0_18px_40px_-12px_rgba(0,0,0,0.55)]">
                      <div className="px-2.5 py-1.5 flex items-center justify-between border-b border-border/70 mb-1.5">
                        <span className="text-xs font-bold text-text-primary">More Categories</span>
                        <Link
                          to="/all"
                          onClick={() => setOpenDropdown(null)}
                          className="text-[11px] font-semibold text-accent hover:underline"
                        >
                          All {tools.length} Tools
                        </Link>
                      </div>
                      <div className="grid grid-cols-1 gap-0.5">
                        {EXTRA_CATEGORY_LINKS.map((item) => {
                          const Icon = item.icon;
                          return (
                            <Link
                              key={item.id}
                              to={item.to}
                              role="menuitem"
                              onClick={() => setOpenDropdown(null)}
                              className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl hover:bg-bg-secondary/80 transition-colors group"
                            >
                              <span className="inline-flex items-center gap-2.5 text-[13px] font-semibold text-text-primary group-hover:text-accent">
                                <span className="w-7 h-7 rounded-lg bg-[#FFF4EC] text-[#F97316] dark:bg-[#2E1D12] dark:text-[#FB923C] inline-flex items-center justify-center shrink-0">
                                  <Icon className="w-3.5 h-3.5" />
                                </span>
                                {item.label}
                              </span>
                              <span className="text-[11px] font-semibold text-text-secondary tabular-nums">
                                {item.count()}
                              </span>
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </nav>

            {/* Right: Search, Social Icons, Theme, Favorites */}
            <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
              <button
                type="button"
                onClick={() => openSearch('')}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-text-secondary hover:text-accent hover:bg-accent-soft transition-colors cursor-pointer"
                aria-label="Search tools (Ctrl+K)"
                title="Search tools (Ctrl+K)"
              >
                <Search className="w-[18px] h-[18px]" />
              </button>

              <Link
                to="/all?view=favorites"
                className="hidden sm:inline-flex items-center gap-1 h-9 px-2 rounded-xl text-text-secondary hover:text-accent hover:bg-accent-soft transition-colors"
                aria-label="Favorite tools"
                title="Favorites"
              >
                <Star
                  className={`w-[17px] h-[17px] ${favorites.length > 0 ? 'text-accent fill-accent' : ''}`}
                />
                {favorites.length > 0 && (
                  <span className="text-[11px] font-bold tabular-nums text-accent">
                    {favorites.length}
                  </span>
                )}
              </Link>

              <LanguageSelector compact />

              <button
                type="button"
                onClick={toggleTheme}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-text-secondary hover:text-accent hover:bg-accent-soft transition-colors cursor-pointer"
                aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                title={isDark ? 'Light mode' : 'Dark mode'}
              >
                {isDark ? <Sun className="w-[17px] h-[17px]" /> : <Moon className="w-[17px] h-[17px]" />}
              </button>

              <div className="hidden xl:flex items-center gap-0.5 pl-1.5 ml-1 border-l border-border">
                <a
                  href="https://twitter.com/intent/tweet?text=Check%20out%20LoveYouTools%20%E2%80%93%20Free%20Online%20Tools&url=https://loveyoutools.in"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-text-secondary hover:text-[#F97316] hover:bg-bg-secondary transition-colors"
                  aria-label="Share on X / Twitter"
                >
                  <Twitter className="w-4 h-4" />
                </a>
                <a
                  href="https://www.instagram.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-text-secondary hover:text-[#F97316] hover:bg-bg-secondary transition-colors"
                  aria-label="Instagram"
                >
                  <Instagram className="w-4 h-4" />
                </a>
                <button
                  type="button"
                  onClick={() => void handleShareSite()}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-text-secondary hover:text-accent hover:bg-bg-secondary transition-colors cursor-pointer"
                  aria-label="Share LoveYouTools"
                >
                  <Share2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </header>
      )}

      {/* Mobile Slide-Out Hamburger Drawer */}
      {showGlobalChrome && mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-[#11143A]/45 backdrop-blur-[2px]"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <aside className="relative w-[280px] max-w-[85vw] h-full bg-surface border-r border-border shadow-2xl z-10 flex flex-col">
            <div className="h-12 px-3.5 flex items-center justify-between border-b border-border shrink-0">
              <BrandLogo compact />
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-bg-secondary"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-2.5 border-b border-border/80">
              <button
                type="button"
                onClick={() => {
                  setMobileSidebarOpen(false);
                  openSearch('');
                }}
                className="w-full h-9 px-3 rounded-xl bg-bg border border-border flex items-center gap-2 text-xs text-text-secondary"
              >
                <Search className="w-3.5 h-3.5 text-accent shrink-0" />
                <span className="truncate">Search 100+ free tools...</span>
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto no-scrollbar p-2.5 space-y-1">
              <Link
                to="/"
                className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-semibold ${
                  location.pathname === '/'
                    ? 'bg-accent-soft text-accent'
                    : 'text-text-primary hover:bg-bg-secondary'
                }`}
              >
                <HomeIcon className="w-4 h-4 shrink-0" />
                Home
              </Link>
              <Link
                to="/all"
                className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-[13px] font-semibold text-text-primary hover:bg-bg-secondary"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Grid className="w-4 h-4 shrink-0" />
                  All Tools
                </span>
                <span className="text-[11px] font-medium text-text-secondary tabular-nums">
                  {tools.length}
                </span>
              </Link>

              <div className="pt-2 mt-2 border-t border-border/70 space-y-0.5">
                {NAV_DROPDOWNS.map((cfg) => {
                  const expanded = expandedMobileGroup === cfg.id;
                  const Icon = cfg.icon;
                  const list = dropdownItems[cfg.id] || [];
                  return (
                    <div key={cfg.id}>
                      <button
                        type="button"
                        onClick={() => setExpandedMobileGroup(expanded ? null : cfg.id)}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[13px] font-semibold text-text-primary hover:bg-bg-secondary"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <Icon className="w-4 h-4 text-accent shrink-0" />
                          {cfg.label}
                        </span>
                        <ChevronRight
                          className={`w-4 h-4 text-text-secondary transition-transform ${
                            expanded ? 'rotate-90 text-accent' : ''
                          }`}
                        />
                      </button>
                      {expanded && (
                        <div className="pl-7 pr-2 pb-1.5 space-y-0.5">
                          {list.slice(0, 5).map((tool) => (
                            <Link
                              key={tool.id}
                              to={`/${tool.id}`}
                              className="block py-1.5 px-2 rounded-lg text-[12px] font-medium text-text-secondary hover:text-accent hover:bg-accent-soft/60 truncate"
                            >
                              {tool.n}
                            </Link>
                          ))}
                          <Link
                            to={cfg.to}
                            className="block py-1.5 px-2 text-[11.5px] font-bold text-accent"
                          >
                            View all {cfg.label} →
                          </Link>
                        </div>
                      )}
                    </div>
                  );
                })}
                {EXTRA_CATEGORY_LINKS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.id}
                      to={item.to}
                      className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-[13px] font-semibold text-text-primary hover:bg-bg-secondary"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <Icon className="w-4 h-4 text-accent shrink-0" />
                        {item.label}
                      </span>
                      <span className="text-[11px] font-medium text-text-secondary tabular-nums">
                        {item.count()}
                      </span>
                    </Link>
                  );
                })}
              </div>

              <div className="pt-2 mt-2 border-t border-border/70 space-y-0.5">
                <Link
                  to="/all?view=favorites"
                  className="flex items-center justify-between px-3 py-2 rounded-xl text-[13px] font-medium text-text-secondary hover:bg-bg-secondary"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Star className="w-4 h-4 shrink-0" />
                    Favorites
                  </span>
                  {favorites.length > 0 && (
                    <span className="text-[11px] font-semibold text-accent tabular-nums">
                      {favorites.length}
                    </span>
                  )}
                </Link>
                <Link
                  to="/all?view=recent"
                  className="flex items-center justify-between px-3 py-2 rounded-xl text-[13px] font-medium text-text-secondary hover:bg-bg-secondary"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Clock className="w-4 h-4 shrink-0" />
                    Recently Used
                  </span>
                  {recentTools.length > 0 && (
                    <span className="text-[11px] font-semibold text-text-secondary tabular-nums">
                      {recentTools.length}
                    </span>
                  )}
                </Link>
                <Link
                  to="/blog"
                  className="block px-3 py-2 rounded-xl text-[13px] font-medium text-text-secondary hover:bg-bg-secondary"
                >
                  Blog &amp; Guides
                </Link>
                <Link
                  to="/about"
                  className="block px-3 py-2 rounded-xl text-[13px] font-medium text-text-secondary hover:bg-bg-secondary"
                >
                  About Us
                </Link>
                <Link
                  to="/contact"
                  className="block px-3 py-2 rounded-xl text-[13px] font-medium text-text-secondary hover:bg-bg-secondary"
                >
                  Contact Us
                </Link>
              </div>
            </nav>

            <div className="shrink-0 p-2.5 border-t border-border/80 space-y-2">
              <LanguageSelector
                fullWidth
                align="left"
                direction="up"
                onSelectComplete={() => setMobileSidebarOpen(false)}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="flex-1 h-9 rounded-xl bg-bg border border-border text-xs font-semibold text-text-primary inline-flex items-center justify-center gap-1.5"
                >
                  {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                  {isDark ? 'Light' : 'Dark'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileSidebarOpen(false);
                    openSettings();
                  }}
                  className="flex-1 h-9 rounded-xl bg-bg border border-border text-xs font-semibold text-text-primary inline-flex items-center justify-center gap-1.5"
                >
                  <Settings className="w-3.5 h-3.5" />
                  Settings
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content — single stable tree so active tools never unmount in focus mode */}
      <main className="flex-1 min-w-0 flex flex-col">
        <Suspense fallback={<RouteSkeleton />}>
          <Outlet />
        </Suspense>
      </main>

      {/* 3. Modern Purple-Blue Pro Footer */}
      {showGlobalChrome && (
        <footer className="mt-auto bg-surface border-t border-border">
          <div className="max-w-[1280px] mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-9">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8 pb-6 border-b border-border/80">
              <div className="md:col-span-5 space-y-2.5">
                <BrandLogo compact />
                <p className="text-xs sm:text-[13px] text-text-secondary leading-relaxed max-w-sm">
                  Fast, easy and secure online tools for images, PDFs, text, developer workflows,
                  and everyday calculations — directly in your browser.
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <a
                    href="https://twitter.com/intent/tweet?text=Check%20out%20LoveYouTools&url=https://loveyoutools.in"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-8 h-8 rounded-lg bg-bg border border-border flex items-center justify-center text-text-secondary hover:text-[#F97316] hover:border-[#F97316]/40 transition-colors"
                    aria-label="Twitter"
                  >
                    <Twitter className="w-3.5 h-3.5" />
                  </a>
                  <a
                    href="https://www.instagram.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-8 h-8 rounded-lg bg-bg border border-border flex items-center justify-center text-text-secondary hover:text-[#F97316] hover:border-[#F97316]/40 transition-colors"
                    aria-label="Instagram"
                  >
                    <Instagram className="w-3.5 h-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleShareSite()}
                    className="w-8 h-8 rounded-lg bg-bg border border-border flex items-center justify-center text-text-secondary hover:text-accent hover:border-accent/40 transition-colors cursor-pointer"
                    aria-label="Share site"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:col-span-7 gap-5 text-xs sm:text-[13px]">
                <div className="space-y-2 col-span-2 sm:col-span-1">
                  <div className="font-bold text-text-primary text-[12px] sm:text-[13px]">
                    All Categories
                  </div>
                  <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-text-secondary">
                    <li><Link to="/image" className="hover:text-accent transition-colors">Image</Link></li>
                    <li><Link to="/pdf" className="hover:text-accent transition-colors">PDF</Link></li>
                    <li><Link to="/text" className="hover:text-accent transition-colors">Text</Link></li>
                    <li><Link to="/developer" className="hover:text-accent transition-colors">Developer</Link></li>
                    <li><Link to="/calculator" className="hover:text-accent transition-colors">Calculators</Link></li>
                    <li><Link to="/seo" className="hover:text-accent transition-colors">SEO</Link></li>
                    <li><Link to="/generator" className="hover:text-accent transition-colors">Generators</Link></li>
                    <li><Link to="/social" className="hover:text-accent transition-colors">Social</Link></li>
                    <li><Link to="/all?group=ai" className="hover:text-accent transition-colors">AI Tools</Link></li>
                    <li><Link to="/all?group=finance" className="hover:text-accent transition-colors">Finance</Link></li>
                    <li><Link to="/all?group=health" className="hover:text-accent transition-colors">Health</Link></li>
                    <li><Link to="/all?group=productivity" className="hover:text-accent transition-colors">Productivity</Link></li>
                  </ul>
                </div>

                <div className="space-y-2">
                  <div className="font-bold text-text-primary text-[12px] sm:text-[13px]">
                    Company
                  </div>
                  <ul className="space-y-1.5 text-text-secondary">
                    <li>
                      <Link to="/about" className="hover:text-accent transition-colors">
                        About Us
                      </Link>
                    </li>
                    <li>
                      <Link to="/contact" className="hover:text-accent transition-colors">
                        Contact Us
                      </Link>
                    </li>
                    <li>
                      <Link to="/blog" className="hover:text-accent transition-colors">
                        Blog &amp; Guides
                      </Link>
                    </li>
                    <li>
                      <Link to="/all" className="hover:text-accent transition-colors">
                        All Tools
                      </Link>
                    </li>
                  </ul>
                </div>

                <div className="space-y-2 col-span-2 sm:col-span-1">
                  <div className="font-bold text-text-primary text-[12px] sm:text-[13px]">
                    Legal
                  </div>
                  <ul className="space-y-1.5 text-text-secondary">
                    <li>
                      <Link to="/privacy" className="hover:text-accent transition-colors">
                        Privacy Policy
                      </Link>
                    </li>
                    <li>
                      <Link to="/terms" className="hover:text-accent transition-colors">
                        Terms &amp; Conditions
                      </Link>
                    </li>
                    <li>
                      <Link to="/disclaimer" className="hover:text-accent transition-colors">
                        Disclaimer
                      </Link>
                    </li>
                  </ul>
                </div>
              </div>
            </div>

            <div className="pt-4 flex flex-col sm:flex-row items-center justify-between gap-2.5 text-[11.5px] sm:text-xs text-text-secondary">
              <span className="tabular-nums text-center sm:text-left">
                &copy; {new Date().getFullYear()} LoveYouTools.in &middot; All rights reserved.
              </span>
              <div className="flex items-center gap-3 shrink-0">
                <LanguageSelector direction="up" />
                {currentTool && (
                  <span className="hidden md:inline text-text-secondary/80">
                    {CATEGORY_NAME_MAP.get(currentTool.c) || currentTool.c}
                  </span>
                )}
              </div>
            </div>
          </div>
        </footer>
      )}

      </div>

      {/* Global Search Modal & Settings Modal (outside zoomed shell so dialogs stay centered) */}
      <CommandSearch />
      <SettingsModal />

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div
          className="fixed bottom-4 right-3 sm:right-4 z-[110] flex flex-col gap-2 pointer-events-none"
          aria-live="polite"
        >
          {toasts.map((toast) => (
            <button
              key={toast.id}
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="pointer-events-auto inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-text-primary text-surface dark:bg-surface dark:text-text-primary border border-border shadow-lg text-xs font-medium transition-opacity"
            >
              {toast.tone === 'success' && <Check className="w-3.5 h-3.5 text-accent shrink-0" />}
              <span>{toast.text}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
