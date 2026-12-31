import { useEffect, useMemo, Suspense, type ComponentType } from 'react';
import { Link, Outlet, useLocation, useSearchParams } from 'react-router-dom';
import {
  LayoutDashboard,
  Grid,
  Star,
  Clock,
  FileText,
  Image as ImageIcon,
  Sparkles,
  Code2,
  Landmark,
  HeartPulse,
  BookOpen,
  HelpCircle,
  Info,
  Mail,
  Shield,
  Settings,
  Sun,
  Moon,
  Search,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  Home as HomeIcon,
  Check,
} from 'lucide-react';
import { tools } from '../data/tools';
import {
  CATEGORY_ID_SET,
  CATEGORY_NAME_MAP,
  getCategoryCount,
  getGroupCount,
} from '../data/toolGroups';
import { useFocusMode } from '../contexts/FocusModeContext';
import { useWorkspace } from '../contexts/WorkspaceContext';
import { recordRecentTool } from '../utils/recentTools';
import CommandSearch from './CommandSearch';
import SettingsModal from './SettingsModal';
import LanguageSelector from './LanguageSelector';

interface NavLinkItem {
  id: string;
  label: string;
  to: string;
  icon: ComponentType<{ className?: string }>;
  count?: number;
}

const RouteSkeleton = () => (
  <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
    <div className="bg-surface border border-border rounded-2xl p-6 space-y-4 animate-pulse">
      <div className="h-6 w-52 bg-bg-secondary rounded-lg" />
      <div className="h-4 w-80 max-w-full bg-bg-secondary rounded-lg" />
      <div className="h-44 w-full bg-bg-secondary/70 rounded-xl mt-4" />
    </div>
  </div>
);

function BrandLogo({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <Link
      to="/"
      className={`inline-flex items-center gap-2 focus:outline-none group ${
        collapsed ? 'justify-center' : ''
      }`}
      aria-label="LoveYouTools home"
    >
      <svg
        width="30"
        height="30"
        viewBox="0 0 24 24"
        className="shrink-0 transition-transform duration-150 group-hover:scale-105"
        aria-hidden="true"
      >
        <path
          d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"
          fill="#E8621A"
          stroke="#E8621A"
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
      {!collapsed && (
        <span className="text-[18px] font-extrabold tracking-tight text-text-primary leading-none">
          LoveYou<span className="text-[#E8621A] dark:text-accent">Tools</span>
        </span>
      )}
    </Link>
  );
}

export default function Layout() {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { isFocusMode } = useFocusMode();
  const {
    favorites,
    recentTools,
    isDark,
    toggleTheme,
    settings,
    updateSettings,
    openSearch,
    openSettings,
    mobileSidebarOpen,
    setMobileSidebarOpen,
    toasts,
    dismissToast,
  } = useWorkspace();

  const pathSlug = location.pathname.replace(/^\//, '').replace(/\/$/, '').toLowerCase();
  const resolvedSlug = pathSlug.startsWith('tool/') ? pathSlug.slice(5) : pathSlug;
  const categorySlug = pathSlug.endsWith('-tools') ? pathSlug.slice(0, -6) : pathSlug;
  const isCategoryPath = CATEGORY_ID_SET.has(categorySlug);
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
  const collapsed = settings.sidebarCollapsed;

  // Close mobile sidebar on route change
  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [location.pathname, location.search, location.hash, setMobileSidebarOpen]);

  // Record recently used tool
  useEffect(() => {
    if (currentTool?.id) {
      recordRecentTool(currentTool.id);
    }
  }, [currentTool?.id]);

  // Lock scroll when mobile drawer is open
  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileSidebarOpen]);

  const viewParam = searchParams.get('view');
  const groupParam = searchParams.get('group');

  const navItems: NavLinkItem[] = useMemo(
    () => [
      { id: 'overview', label: 'Overview', to: '/', icon: LayoutDashboard },
      { id: 'all', label: 'All Tools', to: '/all', icon: Grid, count: tools.length },
      {
        id: 'favorites',
        label: 'Favorites',
        to: '/all?view=favorites',
        icon: Star,
        count: favorites.length || undefined,
      },
      {
        id: 'recent',
        label: 'Recently Used',
        to: '/all?view=recent',
        icon: Clock,
        count: recentTools.length || undefined,
      },
    ],
    [favorites.length, recentTools.length]
  );

  const categoryItems: NavLinkItem[] = useMemo(
    () => [
      { id: 'pdf', label: 'PDF Tools', to: '/pdf', icon: FileText, count: getCategoryCount('pdf') },
      {
        id: 'image',
        label: 'Image Tools',
        to: '/image',
        icon: ImageIcon,
        count: getCategoryCount('image'),
      },
      {
        id: 'ai',
        label: 'AI Tools',
        to: '/all?group=ai',
        icon: Sparkles,
        count: getGroupCount('ai'),
      },
      {
        id: 'developer',
        label: 'Developer Tools',
        to: '/developer',
        icon: Code2,
        count: getCategoryCount('developer'),
      },
      {
        id: 'finance',
        label: 'Finance Tools',
        to: '/all?group=finance',
        icon: Landmark,
        count: getGroupCount('finance'),
      },
      {
        id: 'health',
        label: 'Health Tools',
        to: '/all?group=health',
        icon: HeartPulse,
        count: getGroupCount('health'),
      },
    ],
    []
  );

  const resourceItems: NavLinkItem[] = useMemo(
    () => [
      { id: 'blog', label: 'Blog & Guides', to: '/blog', icon: BookOpen },
      { id: 'help', label: 'Help Center', to: '/#faq', icon: HelpCircle },
      { id: 'about', label: 'About Us', to: '/about', icon: Info },
      { id: 'contact', label: 'Contact Us', to: '/contact', icon: Mail },
    ],
    []
  );

  const isNavActive = (itemId: string) => {
    if (itemId === 'overview') return location.pathname === '/' && location.hash !== '#faq';
    if (itemId === 'favorites') return pathSlug === 'all' && viewParam === 'favorites';
    if (itemId === 'recent') return pathSlug === 'all' && viewParam === 'recent';
    if (itemId === 'all') {
      return pathSlug === 'all' && !viewParam && !groupParam;
    }
    if (itemId === 'ai' || itemId === 'finance' || itemId === 'health') {
      return pathSlug === 'all' && groupParam === itemId;
    }
    if (itemId === 'pdf' || itemId === 'image' || itemId === 'developer') {
      return categorySlug === itemId || currentTool?.c === itemId;
    }
    if (itemId === 'blog') return pathSlug === 'blog' || pathSlug.startsWith('blog/');
    if (itemId === 'help') return location.pathname === '/' && location.hash === '#faq';
    return pathSlug === itemId;
  };

  // Header title and breadcrumb
  const pageHeader = useMemo(() => {
    if (location.pathname === '/') {
      return { title: 'Overview', breadcrumb: 'Workspace' };
    }
    if (pathSlug === 'all' && viewParam === 'favorites') {
      return { title: 'Favorites', breadcrumb: 'Workspace / Favorites' };
    }
    if (pathSlug === 'all' && viewParam === 'recent') {
      return { title: 'Recently Used', breadcrumb: 'Workspace / Recently Used' };
    }
    if (pathSlug === 'all' && groupParam) {
      const labelMap: Record<string, string> = {
        ai: 'AI Tools',
        finance: 'Finance Tools',
        health: 'Health Tools',
        productivity: 'Productivity Tools',
      };
      const label = labelMap[groupParam] || 'All Tools';
      return { title: label, breadcrumb: `Tools / ${label}` };
    }
    if (isCategoryPath) {
      const name = CATEGORY_NAME_MAP.get(categorySlug) || 'Tools';
      const title = categorySlug === 'all' ? 'All Tools' : `${name} Tools`;
      return { title, breadcrumb: `Workspace / ${title}` };
    }
    if (currentTool) {
      const cat = CATEGORY_NAME_MAP.get(currentTool.c) || currentTool.c;
      return { title: currentTool.n, breadcrumb: `${cat} / ${currentTool.n}` };
    }
    if (pathSlug === 'blog' || pathSlug.startsWith('blog/')) {
      return {
        title: pathSlug === 'blog' ? 'Blog & Guides' : 'Article',
        breadcrumb: pathSlug === 'blog' ? 'Resources / Blog' : 'Resources / Blog / Guide',
      };
    }
    const staticTitles: Record<string, string> = {
      about: 'About Us',
      contact: 'Contact Us',
      privacy: 'Privacy Policy',
      terms: 'Terms of Service',
      disclaimer: 'Disclaimer',
    };
    const title = staticTitles[pathSlug] || 'LoveYouTools';
    return { title, breadcrumb: `Workspace / ${title}` };
  }, [location.pathname, pathSlug, viewParam, groupParam, isCategoryPath, categorySlug, currentTool]);

  const renderSidebarContent = (isMobile = false) => {
    const isRail = !isMobile && collapsed;
    const renderItem = (item: NavLinkItem) => {
      const Icon = item.icon;
      const active = isNavActive(item.id);
      return (
        <Link
          key={item.id}
          to={item.to}
          title={isRail ? item.label : undefined}
          className={`flex items-center gap-2.5 rounded-lg text-[13.5px] transition-colors duration-150 ${
            isRail ? 'justify-center h-10 w-10 mx-auto' : 'px-3 py-2 min-h-[38px]'
          } ${
            active
              ? 'bg-accent-soft text-accent font-semibold'
              : 'text-text-secondary hover:text-text-primary hover:bg-bg-secondary font-medium'
          }`}
        >
          <Icon className="w-[18px] h-[18px] shrink-0" />
          {!isRail && (
            <>
              <span className="flex-1 truncate">{item.label}</span>
              {typeof item.count === 'number' && (
                <span
                  className={`text-[11px] tabular-nums ${
                    active ? 'text-accent/80 font-semibold' : 'text-text-secondary/75'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </>
          )}
        </Link>
      );
    };

    return (
      <div className="flex flex-col h-full">
        {/* Sidebar header */}
        <div
          className={`h-12 sm:h-16 flex items-center shrink-0 border-b border-border/80 ${
            isRail ? 'justify-center px-2' : 'justify-between px-3.5 sm:px-4'
          }`}
        >
          <BrandLogo collapsed={isRail} />
          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(false)}
              className="w-9 h-9 rounded-lg flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-bg-secondary"
              aria-label="Close navigation menu"
            >
              <X className="w-5 h-5" />
            </button>
          ) : (
            !isRail && (
              <button
                type="button"
                onClick={() => updateSettings({ sidebarCollapsed: true })}
                className="w-7 h-7 rounded-md flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-bg-secondary transition-colors"
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )
          )}
        </div>

        {/* Scrollable Nav */}
        <nav className="flex-1 overflow-y-auto no-scrollbar py-4 px-2.5 space-y-5" aria-label="Sidebar">
          {isRail && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => updateSettings({ sidebarCollapsed: false })}
                className="w-10 h-9 rounded-lg flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-bg-secondary transition-colors"
                aria-label="Expand sidebar"
                title="Expand sidebar"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Navigation */}
          <div className="space-y-0.5">
            {!isRail && (
              <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-secondary/80">
                Navigation
              </div>
            )}
            {navItems.map(renderItem)}
          </div>

          {/* Categories */}
          <div className="space-y-0.5">
            {!isRail && (
              <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-secondary/80">
                Categories
              </div>
            )}
            {categoryItems.map(renderItem)}
          </div>

          {/* Resources */}
          <div className="space-y-0.5">
            {!isRail && (
              <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-secondary/80">
                Resources
              </div>
            )}
            {resourceItems.map(renderItem)}
          </div>
        </nav>

        {/* Bottom sidebar controls */}
        <div className="shrink-0 border-t border-border/80 p-2.5 space-y-0.5">
          <button
            type="button"
            onClick={toggleTheme}
            title={isRail ? (isDark ? 'Switch to light mode' : 'Switch to dark mode') : undefined}
            className={`w-full flex items-center gap-2.5 rounded-lg text-[13.5px] font-medium text-text-secondary hover:text-text-primary hover:bg-bg-secondary transition-colors ${
              isRail ? 'justify-center h-10 w-10 mx-auto' : 'px-3 py-2 min-h-[38px]'
            }`}
          >
            {isDark ? <Sun className="w-[18px] h-[18px] shrink-0" /> : <Moon className="w-[18px] h-[18px] shrink-0" />}
            {!isRail && <span>{isDark ? 'Light Mode' : 'Dark Mode'}</span>}
          </button>

          <Link
            to="/privacy"
            title={isRail ? 'Privacy Policy' : undefined}
            className={`flex items-center gap-2.5 rounded-lg text-[13.5px] transition-colors ${
              isRail ? 'justify-center h-10 w-10 mx-auto' : 'px-3 py-2 min-h-[38px]'
            } ${
              pathSlug === 'privacy'
                ? 'bg-accent-soft text-accent font-semibold'
                : 'text-text-secondary hover:text-text-primary hover:bg-bg-secondary font-medium'
            }`}
          >
            <Shield className="w-[18px] h-[18px] shrink-0" />
            {!isRail && <span>Privacy Policy</span>}
          </Link>

          <button
            type="button"
            onClick={() => {
              setMobileSidebarOpen(false);
              openSettings();
            }}
            title={isRail ? 'Settings' : undefined}
            className={`w-full flex items-center gap-2.5 rounded-lg text-[13.5px] font-medium text-text-secondary hover:text-text-primary hover:bg-bg-secondary transition-colors ${
              isRail ? 'justify-center h-10 w-10 mx-auto' : 'px-3 py-2 min-h-[38px]'
            }`}
          >
            <Settings className="w-[18px] h-[18px] shrink-0" />
            {!isRail && <span>Settings</span>}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      className={
        showGlobalChrome
          ? 'min-h-screen flex bg-bg text-text-primary'
          : 'min-h-[100dvh] flex flex-col bg-bg text-text-primary'
      }
    >
      {/* Desktop Sticky Collapsible Sidebar */}
      {showGlobalChrome && (
        <aside
          className={`hidden lg:flex flex-col shrink-0 sticky top-0 h-screen bg-surface border-r border-border transition-[width] duration-200 z-40 ${
            collapsed ? 'w-[72px]' : 'w-[248px]'
          }`}
        >
          {renderSidebarContent(false)}
        </aside>
      )}

      {/* Mobile Slide-Out Sidebar */}
      {showGlobalChrome && mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation sidebar"
        >
          <div
            className="fixed inset-0 bg-[#172033]/40 backdrop-blur-[1px]"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <aside className="relative w-[272px] max-w-[84vw] h-full bg-surface border-r border-border shadow-xl z-10 flex flex-col">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div
        className={
          showGlobalChrome
            ? 'flex-1 flex flex-col min-w-0 pb-[calc(52px+env(safe-area-inset-bottom))] lg:pb-0'
            : 'flex-1 flex flex-col min-w-0 min-h-[100dvh]'
        }
      >
        {/* Top Header */}
        {showGlobalChrome && (
        <header className="sticky top-0 z-30 h-12 sm:h-16 bg-surface/95 backdrop-blur-md border-b border-border px-2 sm:px-5 lg:px-7 flex items-center gap-1.5 sm:gap-3">
          {/* Left: Hamburger + Title / Breadcrumb */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1 lg:flex-none lg:w-[240px]">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="lg:hidden w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center text-text-primary hover:bg-bg-secondary shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-[14px] sm:text-base font-bold text-text-primary truncate leading-tight">
                {pageHeader.title}
              </div>
              <div className="text-[11px] font-medium text-text-secondary truncate leading-tight hidden sm:block">
                {pageHeader.breadcrumb}
              </div>
            </div>
          </div>

          {/* Center: Global Search Trigger */}
          <div className="flex-1 hidden md:flex justify-center px-2">
            <button
              type="button"
              onClick={() => openSearch('')}
              className="w-full max-w-md h-10 px-3.5 rounded-xl bg-bg border border-border hover:border-accent/50 flex items-center gap-2.5 text-left text-[13.5px] text-text-secondary transition-colors"
              aria-label="Open global search (Ctrl+K)"
            >
              <Search className="w-4 h-4 text-text-secondary shrink-0" />
              <span className="flex-1 truncate">Search tools, features and solutions...</span>
              <kbd className="hidden xl:inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold font-mono text-text-secondary bg-surface border border-border rounded">
                Ctrl K
              </kbd>
            </button>
          </div>

          {/* Right: Search icon (mobile) + Theme + Favorites */}
          <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => openSearch('')}
              className="md:hidden w-9 h-9 rounded-xl flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-bg-secondary transition-colors"
              aria-label="Search tools"
            >
              <Search className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-bg-secondary transition-colors"
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              title={isDark ? 'Light mode' : 'Dark mode'}
            >
              {isDark ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
            </button>

            <Link
              to="/all?view=favorites"
              className={`h-9 sm:h-10 px-2 sm:px-2.5 rounded-xl inline-flex items-center gap-1.5 text-sm font-medium transition-colors ${
                pathSlug === 'all' && viewParam === 'favorites'
                  ? 'bg-accent-soft text-accent'
                  : 'text-text-secondary hover:text-text-primary hover:bg-bg-secondary'
              }`}
              aria-label="Open favorite tools"
              title="Favorites"
            >
              <Star
                className={`w-[18px] h-[18px] ${
                  favorites.length > 0 ? 'text-accent fill-accent' : ''
                }`}
              />
              {favorites.length > 0 && (
                <span className="text-xs font-semibold tabular-nums hidden sm:inline">
                  {favorites.length}
                </span>
              )}
            </Link>
          </div>
        </header>
        )}

        {/* Main View */}
        <main className="flex-1 min-w-0 flex flex-col">
          <Suspense fallback={<RouteSkeleton />}>
            <Outlet />
          </Suspense>
        </main>

        {/* Clean Minimal Footer */}
        {showGlobalChrome && (
        <footer className="mt-auto border-t border-border bg-surface">
          <div className="max-w-[1360px] mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 flex flex-col sm:flex-row items-center justify-between gap-2.5 sm:gap-4 text-[11.5px] sm:text-xs text-text-secondary">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-3.5 sm:gap-x-5 gap-y-1.5 sm:gap-y-2">
              <span className="font-semibold text-text-primary">LoveYouTools</span>
              <Link to="/all" className="hover:text-accent transition-colors">All Tools</Link>
              <Link to="/blog" className="hover:text-accent transition-colors">Blog</Link>
              <Link to="/about" className="hover:text-accent transition-colors">About</Link>
              <Link to="/contact" className="hover:text-accent transition-colors">Contact</Link>
              <Link to="/privacy" className="hover:text-accent transition-colors">Privacy</Link>
              <Link to="/terms" className="hover:text-accent transition-colors">Terms</Link>
              <Link to="/disclaimer" className="hover:text-accent transition-colors">Disclaimer</Link>
            </div>
            <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
              <LanguageSelector />
              <span className="tabular-nums">&copy; {new Date().getFullYear()} LoveYouTools.in</span>
            </div>
          </div>
        </footer>
        )}
      </div>

      {/* Mobile Bottom Navigation */}
      {showGlobalChrome && (
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 min-h-[52px] pb-[env(safe-area-inset-bottom)] bg-surface/95 backdrop-blur-md border-t border-border grid grid-cols-4"
        aria-label="Mobile navigation"
      >
        {[
          { id: 'home', label: 'Home', to: '/', icon: HomeIcon, active: location.pathname === '/' },
          {
            id: 'tools',
            label: 'Tools',
            to: '/all',
            icon: Grid,
            active:
              (pathSlug === 'all' && !viewParam) ||
              (isCategoryPath && categorySlug !== 'all') ||
              Boolean(currentTool),
          },
          {
            id: 'favorites',
            label: 'Favorites',
            to: '/all?view=favorites',
            icon: Star,
            active: pathSlug === 'all' && viewParam === 'favorites',
          },
          {
            id: 'recent',
            label: 'Recent',
            to: '/all?view=recent',
            icon: Clock,
            active: pathSlug === 'all' && viewParam === 'recent',
          },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <Link
              key={tab.id}
              to={tab.to}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-medium transition-colors ${
                tab.active ? 'text-accent' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" />
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </nav>
      )}

      {/* Global Search Modal & Settings Modal */}
      <CommandSearch />
      <SettingsModal />

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div
          className="fixed bottom-[calc(60px+env(safe-area-inset-bottom))] lg:bottom-5 right-3 sm:right-4 z-[110] flex flex-col gap-2 pointer-events-none"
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
