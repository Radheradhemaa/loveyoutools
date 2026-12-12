import { useState, useEffect } from 'react';
import { Link, Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { Search, Moon, Sun, Menu, X, Heart, Wrench } from 'lucide-react';
import { Helmet } from 'react-helmet-async';
import { categories, tools } from '../data/tools';
import { useFocusMode } from '../contexts/FocusModeContext';

export default function Layout() {
  const [isDark, setIsDark] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const categoryIds = categories.map(c => c.id);
  const pathSlug = location.pathname.replace(/^\//, '').replace(/\/$/, '').toLowerCase();
  const resolvedSlug = pathSlug.startsWith('tool/') ? pathSlug.slice(5) : pathSlug;
  const categorySlug = pathSlug.endsWith('-tools') ? pathSlug.slice(0, -6) : pathSlug;
  const isCategoryPath = categoryIds.includes(categorySlug);
  const currentTool = tools.find(t => t.id.toLowerCase() === (resolvedSlug === 'pdf-to-text' ? 'pdf-to-word' : resolvedSlug));
  const activeCategory = isCategoryPath ? categorySlug : currentTool ? currentTool.c : (searchParams.get('c') || 'all');
  const { isFocusMode } = useFocusMode();
  const isStaticPage = ['about', 'contact', 'privacy', 'terms', 'disclaimer', 'blog'].includes(pathSlug) || pathSlug.startsWith('blog/');
  const isStandaloneToolView = resolvedSlug === 'passport-photo-maker';
  const showGlobalChrome = !isFocusMode && !isStandaloneToolView;
  const showCategoryNav = showGlobalChrome && !isStaticPage;

  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem('lyt-dk');
      if (savedTheme === 'true' || (!savedTheme && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
        setIsDark(true);
        document.documentElement.classList.add('dark');
      }
    } catch {
      // Ignore storage access errors in restricted iframes
    }
  }, []);

  useEffect(() => {
    setIsMobileSearchOpen(false);
    setIsMenuOpen(false);
  }, [location.pathname, location.search]);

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

  const filteredTools = tools.filter(t => 
    t.n.toLowerCase().includes(searchQuery.toLowerCase()) || 
    t.d.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const organizationSchema = {
    "@context": "https://schema.org",
    "@type": "Organization",
    "name": "LoveYouTools",
    "alternateName": [
      "Love You Tools",
      "LoveYouTools.in",
      "loveyoutools"
    ],
    "url": "https://loveyoutools.in/",
    "logo": "https://loveyoutools.in/logo.png?v=2",
    "sameAs": [
      "https://twitter.com/loveyoutools",
      "https://github.com/loveyoutools"
    ]
  };

  return (
    <div className={`min-h-screen flex flex-col transition-all duration-500 ${isFocusMode ? 'bg-bg-primary' : ''}`}>
      <Helmet>
        <script type="application/ld+json">
          {JSON.stringify(organizationSchema)}
        </script>
      </Helmet>
      
      {/* Header */}
      {showGlobalChrome && (
        <header className="sticky top-0 z-[70] bg-white/95 dark:bg-surface/90 backdrop-blur-md border-b border-border shadow-sm">
          <div className="max-w-[1380px] mx-auto px-2.5 sm:px-6 lg:px-8 h-12 sm:h-14 md:h-16 flex items-center justify-between gap-2 md:gap-8">
            <Link to="/" className="flex items-center group shrink-0" onClick={() => setSearchQuery('')}>
              <div className="relative flex items-center gap-1.5">
                <div className="relative flex items-center justify-center">
                  <Heart className="w-6 h-6 sm:w-7 sm:h-7 md:w-8 md:h-8 fill-accent text-accent transition-transform group-hover:scale-105" />
                  <Wrench className="w-3 h-3 sm:w-3.5 sm:h-3.5 md:w-4 md:h-4 absolute text-white" strokeWidth={2.5} />
                </div>
                <span className="font-extrabold text-[15px] sm:text-lg md:text-xl tracking-tight text-accent leading-none">
                  LoveYou<span className="text-text-primary">Tools</span>
                </span>
              </div>
            </Link>

            <div className="flex-1 max-w-xl relative hidden md:block">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted w-5 h-5" />
                <input
                  type="text"
                  placeholder="Search 100+ tools..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-bg-secondary/50 hover:bg-bg-secondary border border-border rounded-full py-2.5 pl-10 pr-4 focus:outline-none focus:ring-2 focus:ring-accent/50 focus:bg-surface transition-all shadow-sm"
                />
              </div>
              {searchQuery && (
                <div className="absolute top-full mt-2 w-full bg-surface border border-border rounded-xl shadow-lg overflow-hidden max-h-96 overflow-y-auto">
                  {filteredTools.length > 0 ? (
                    filteredTools.map(tool => (
                      <Link
                        key={tool.id}
                        to={`/${tool.id}`}
                        onClick={() => setSearchQuery('')}
                        className="flex items-center gap-3 p-3 hover:bg-bg-secondary transition-colors border-b border-border last:border-0"
                      >
                        <span className="text-2xl">{tool.i}</span>
                        <div>
                          <div className="font-semibold text-text-primary">{tool.n}</div>
                          <div className="text-xs text-text-muted">{tool.d}</div>
                        </div>
                      </Link>
                    ))
                  ) : (
                    <div className="p-4 text-center text-text-muted">No tools found.</div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1 sm:gap-5 shrink-0">
              <Link to="/blog" className="text-sm font-medium text-text-secondary hover:text-accent transition-colors hidden sm:block">
                Blog
              </Link>
              <div className="flex items-center gap-0.5 sm:gap-2">
                <button
                  type="button"
                  className="md:hidden p-1.5 rounded-full hover:bg-bg-secondary text-text-secondary transition-colors"
                  onClick={() => {
                    setIsMenuOpen(false);
                    setIsMobileSearchOpen(prev => !prev);
                  }}
                  aria-label="Search tools"
                  aria-expanded={isMobileSearchOpen}
                >
                  {isMobileSearchOpen ? <X className="w-4 h-4" /> : <Search className="w-4 h-4" />}
                </button>
                <button
                  onClick={toggleTheme}
                  className="p-1.5 sm:p-2 rounded-full hover:bg-bg-secondary text-text-secondary transition-colors"
                  aria-label="Toggle Dark Mode"
                >
                  {isDark ? <Sun className="w-4 h-4 sm:w-5 sm:h-5" /> : <Moon className="w-4 h-4 sm:w-5 sm:h-5" />}
                </button>
                <button
                  className="md:hidden p-1.5 rounded-full hover:bg-bg-secondary text-text-secondary transition-colors"
                  onClick={() => {
                    setIsMobileSearchOpen(false);
                    setIsMenuOpen(!isMenuOpen);
                  }}
                  aria-label="Toggle Menu"
                >
                  {isMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          {/* Expandable Mobile Header Search */}
          {isMobileSearchOpen && (
            <div className="md:hidden px-2.5 pb-2.5 pt-1 border-t border-border/60 bg-surface">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted w-4 h-4 pointer-events-none" />
                <input
                  type="text"
                  inputMode="search"
                  autoFocus
                  placeholder="Search 100+ tools..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full min-h-[42px] bg-bg-secondary/60 border border-border rounded-xl py-2 pl-9 pr-9 text-base text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent/40 focus:bg-surface transition-all"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-text-muted hover:text-text-primary"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              {searchQuery && (
                <div className="mt-1.5 bg-surface border border-border rounded-xl shadow-lg max-h-64 overflow-y-auto">
                  {filteredTools.length > 0 ? (
                    filteredTools.slice(0, 12).map(tool => (
                      <Link
                        key={tool.id}
                        to={`/${tool.id}`}
                        onClick={() => { setSearchQuery(''); setIsMobileSearchOpen(false); }}
                        className="flex items-center gap-2.5 p-2.5 hover:bg-bg-secondary border-b border-border last:border-0"
                      >
                        <span className="text-lg">{tool.i}</span>
                        <div className="min-w-0">
                          <div className="font-semibold text-xs text-text-primary truncate">{tool.n}</div>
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
          )}
        </header>
      )}

      {/* Mobile Menu */}
      {showGlobalChrome && isMenuOpen && (
        <div className="md:hidden fixed inset-0 z-[60] bg-surface pt-14 px-3 pb-5 overflow-y-auto">
          <div className="flex flex-col gap-3.5">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted w-4 h-4" />
              <input
                type="text"
                placeholder="Search 100+ tools..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-bg-secondary/60 border border-border rounded-xl py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-accent/50 focus:bg-surface transition-all"
              />
              {searchQuery && (
                <div className="mt-1.5 bg-surface border border-border rounded-xl shadow-md max-h-60 overflow-y-auto">
                  {filteredTools.length > 0 ? (
                    filteredTools.slice(0, 12).map(tool => (
                      <Link
                        key={tool.id}
                        to={`/${tool.id}`}
                        onClick={() => { setSearchQuery(''); setIsMenuOpen(false); }}
                        className="flex items-center gap-2.5 p-2.5 hover:bg-bg-secondary border-b border-border last:border-0"
                      >
                        <span className="text-lg">{tool.i}</span>
                        <div className="min-w-0">
                          <div className="font-semibold text-xs text-text-primary truncate">{tool.n}</div>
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
            <nav className="grid grid-cols-2 gap-1.5">
              <Link to="/" onClick={() => setIsMenuOpen(false)} className="text-sm font-bold p-2 bg-bg-secondary/50 hover:bg-bg-secondary rounded-lg">Home</Link>
              <Link to="/blog" onClick={() => setIsMenuOpen(false)} className="text-sm font-bold p-2 bg-bg-secondary/50 hover:bg-bg-secondary rounded-lg">Blog</Link>
              <Link to="/about" onClick={() => setIsMenuOpen(false)} className="text-sm font-bold p-2 bg-bg-secondary/50 hover:bg-bg-secondary rounded-lg">About Us</Link>
              <Link to="/contact" onClick={() => setIsMenuOpen(false)} className="text-sm font-bold p-2 bg-bg-secondary/50 hover:bg-bg-secondary rounded-lg">Contact</Link>
            </nav>
            <div className="pt-3 border-t border-border">
              <h3 className="font-bold text-text-muted uppercase tracking-widest text-[10px] mb-2.5">Categories</h3>
              <div className="grid grid-cols-2 gap-1.5">
                {categories.map(cat => (
                  <Link 
                    key={cat.id} 
                    to={cat.id === 'all' ? '/all' : `/${cat.id}`}
                    onClick={() => setIsMenuOpen(false)}
                    className="p-2 text-xs font-medium bg-bg-secondary rounded-lg hover:bg-accent hover:text-white transition-colors truncate"
                  >
                    {cat.name}
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Category Nav - Show on home, category, and tool pages */}
      {showCategoryNav && (
        <nav className="bg-surface border-b border-border overflow-x-auto no-scrollbar">
          <div className="max-w-[1380px] mx-auto px-2.5 sm:px-6 lg:px-8 flex items-center gap-1.5 sm:gap-2 py-1.5 sm:py-2">
            {categories.map(cat => (
              <Link
                key={cat.id}
                to={cat.id === 'all' && location.pathname === '/' ? '/' : `/${cat.id}`}
                className={`whitespace-nowrap shrink-0 px-2.5 py-1 sm:px-3.5 sm:py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors ${
                  activeCategory === cat.id 
                    ? 'bg-accent text-white' 
                    : 'bg-bg-secondary text-text-secondary hover:bg-border hover:text-text-primary'
                }`}
              >
                {cat.name}
              </Link>
            ))}
          </div>
        </nav>
      )}

      {/* Main Content */}
      <main className={`flex-1 ${isFocusMode || isStandaloneToolView ? 'flex flex-col' : ''}`}>
        <Outlet />
      </main>

      {/* Footer */}
      {showGlobalChrome && (
        <footer className="bg-surface border-t border-border mt-8 sm:mt-16">
          <div className="max-w-[1380px] mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-12">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-5 sm:gap-8">
              <div className="col-span-2 md:col-span-1">
                <Link to="/" className="flex items-center mb-3 sm:mb-5 group" onClick={() => setSearchQuery('')}>
                  <div className="relative flex items-center gap-1.5">
                    <div className="relative flex items-center justify-center">
                      <Heart className="w-6 h-6 sm:w-8 sm:h-8 fill-accent text-accent transition-transform group-hover:scale-105" />
                      <Wrench className="w-3 h-3 sm:w-4 sm:h-4 absolute text-white" strokeWidth={2.5} />
                    </div>
                    <span className="font-extrabold text-base sm:text-xl tracking-tight text-accent leading-none">
                      LoveYou<span className="text-text-primary">Tools</span>
                    </span>
                  </div>
                </Link>
                <p className="text-text-muted text-xs sm:text-sm mb-2 sm:mb-4">
                  Professional Multi-Tools Hub to Simplify Your Digital Tasks – Fast, Smart & Reliable. No signup required.
                </p>
              </div>
              <div>
                <h3 className="font-bold text-text-primary text-xs sm:text-base mb-2.5 sm:mb-4">Popular Tools</h3>
                <ul className="space-y-1.5 sm:space-y-2 text-xs sm:text-sm text-text-secondary">
                  <li><Link to="/background-remover" className="hover:text-accent">AI Background Remover</Link></li>
                  <li><Link to="/passport-photo-maker" className="hover:text-accent">Passport Photo Maker</Link></li>
                  <li><Link to="/image-compressor" className="hover:text-accent">Image Compressor</Link></li>
                  <li><Link to="/merge-pdf" className="hover:text-accent">Merge PDF</Link></li>
                  <li><Link to="/pdf-editor" className="hover:text-accent">Edit PDF</Link></li>
                </ul>
              </div>
              <div>
                <h3 className="font-bold text-text-primary text-xs sm:text-base mb-2.5 sm:mb-4">Company</h3>
                <ul className="space-y-1.5 sm:space-y-2 text-xs sm:text-sm text-text-secondary">
                  <li><Link to="/about" className="hover:text-accent transition-colors">About Us</Link></li>
                  <li><Link to="/contact" className="hover:text-accent transition-colors">Contact</Link></li>
                  <li><Link to="/blog" className="hover:text-accent transition-colors">Blog</Link></li>
                  <li><Link to="/privacy" className="hover:text-accent transition-colors">Privacy Policy</Link></li>
                  <li><Link to="/terms" className="hover:text-accent transition-colors">Terms of Service</Link></li>
                  <li><Link to="/disclaimer" className="hover:text-accent transition-colors">Disclaimer</Link></li>
                </ul>
              </div>
              <div className="col-span-2 md:col-span-1">
                <h3 className="font-bold text-text-primary text-xs sm:text-base mb-2.5 sm:mb-4">Categories</h3>
                <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5 sm:gap-y-2 text-xs sm:text-sm text-text-secondary">
                  {categories.filter(c => c.id !== 'all').map(cat => (
                    <li key={cat.id}>
                      <Link 
                        to={`/${cat.id}`}
                        className="hover:text-accent transition-colors"
                      >
                        {cat.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="border-t border-border mt-6 sm:mt-12 pt-4 sm:pt-8 flex flex-col sm:flex-row items-center justify-between text-xs sm:text-sm text-text-muted">
              <p>&copy; {new Date().getFullYear()} LoveYouTools. All rights reserved.</p>
              <div className="flex gap-4 mt-2 sm:mt-0">
                <span>Made with love for the web</span>
              </div>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
