import { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { categories, tools } from '../data/tools';
import { getRankedTools, getTrendingTools } from '../utils/toolRanking';
import { Sparkles, Zap, CheckCircle2, History, TrendingUp, ArrowUpRight, Trash2, Search, X } from 'lucide-react';
import SEO from '../components/SEO';
import AdSlot from '../components/AdSlot';

export default function Home({ categoryProp }: { categoryProp?: string }) {
  const [searchParams] = useSearchParams();
  const categoryParam = categoryProp || searchParams.get('c') || 'all';
  const urlSearchParam = searchParams.get('search') || '';
  const [activeCategory, setActiveCategory] = useState(categoryParam);
  const [toolSearch, setToolSearch] = useState(urlSearchParam);
  const [recentToolIds, setRecentToolIds] = useState<string[]>([]);

  useEffect(() => {
    setActiveCategory(categoryParam);
    setToolSearch(urlSearchParam);
  }, [categoryParam, urlSearchParam]);

  useEffect(() => {
    try {
      const recent = JSON.parse(localStorage.getItem('recent-tools') || '[]');
      if (Array.isArray(recent)) {
        setRecentToolIds(recent);
      } else {
        setRecentToolIds([]);
      }
    } catch (e) {
      console.error("Error parsing recent tools", e);
      setRecentToolIds([]);
    }
  }, []);

  const clearRecentTools = () => {
    try {
      localStorage.removeItem('recent-tools');
    } catch {
      // Ignore storage errors
    }
    setRecentToolIds([]);
  };

  const rankedTools = getRankedTools(activeCategory);
  const trimmedSearch = toolSearch.trim().toLowerCase();
  const displayedTools = trimmedSearch
    ? getRankedTools('all').filter(
        (t) =>
          t.n.toLowerCase().includes(trimmedSearch) ||
          t.d.toLowerCase().includes(trimmedSearch) ||
          t.c.toLowerCase().includes(trimmedSearch)
      )
    : rankedTools;
  const trendingTools = getTrendingTools(activeCategory, 8);
  const activeCategoryName = categories.find(c => c.id === activeCategory)?.name || 'All';

  const isCategoryRoute = Boolean(categoryProp);
  const canonicalUrl = isCategoryRoute
    ? `https://loveyoutools.in/${categoryProp}`
    : 'https://loveyoutools.in/';

  const sampleNames = rankedTools.slice(0, 4).map(t => t.n).join(', ');
  const pageTitle = isCategoryRoute
    ? (categoryProp === 'all'
        ? 'All 100+ Free Online Tools Directory – LoveYouTools'
        : `Free Online ${activeCategoryName} Tools – ${rankedTools.length}+ Web Utilities | LoveYouTools`)
    : 'LoveYouTools – Free Online Tools Hub (100+ Free Web Tools)';

  const pageDescription = isCategoryRoute
    ? (categoryProp === 'all'
        ? `Browse all ${tools.length}+ free online tools on LoveYouTools including ${sampleNames}. Fast, private, browser-based tools with zero signup.`
        : `Explore ${rankedTools.length} free online ${activeCategoryName.toLowerCase()} tools on LoveYouTools: ${sampleNames}, and more. 100% browser-based with zero signup.`)
    : "LoveYouTools (Love You Tools) is India's leading 100% free online utility suite with 100+ browser-based tools for PDF editing, background removal, passport photos, resume maker, AI text humanizer, and calculators with zero signup.";

  const recentTools = recentToolIds
    .map(id => tools.find(t => t.id === id))
    .filter(Boolean) as typeof tools;

  const pageSchema = isCategoryRoute
    ? [
        {
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          "@id": canonicalUrl,
          "url": canonicalUrl,
          "name": pageTitle,
          "description": pageDescription,
          "isPartOf": { "@id": "https://loveyoutools.in/#website" },
          "mainEntity": {
            "@type": "ItemList",
            "numberOfItems": rankedTools.length,
            "itemListElement": rankedTools.slice(0, 20).map((t, idx) => ({
              "@type": "ListItem",
              "position": idx + 1,
              "name": t.n,
              "url": `https://loveyoutools.in/${t.id}`
            }))
          }
        }
      ]
    : [
        {
          "@context": "https://schema.org",
          "@type": "WebSite",
          "@id": "https://loveyoutools.in/#website",
          "url": "https://loveyoutools.in/",
          "name": "LoveYouTools",
          "alternateName": ["Love You Tools", "Love You", "LoveYouTools.in", "loveyoutools", "Love You Online Tools", "loveyou tools"],
          "potentialAction": {
            "@type": "SearchAction",
            "target": "https://loveyoutools.in/?search={search_term_string}",
            "query-input": "required name=search_term_string"
          }
        },
        {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          "mainEntity": [
            {
              "@type": "Question",
              "name": "What is LoveYouTools (Love You Tools)?",
              "acceptedAnswer": {
                "@type": "Answer",
                "text": "LoveYouTools (Love You Tools) is a free online platform offering 100+ digital utilities for image editing, PDF conversion, background removal, passport photo generation, resume building, AI text humanizing, calculations, and web development with zero signup."
              }
            },
            {
              "@type": "Question",
              "name": "Is LoveYouTools 100% free to use?",
              "acceptedAnswer": {
                "@type": "Answer",
                "text": "Yes, LoveYouTools is 100% free forever with no hidden subscriptions, no usage limits, and no credit card required."
              }
            },
            {
              "@type": "Question",
              "name": "Is my data private and secure on LoveYouTools?",
              "acceptedAnswer": {
                "@type": "Answer",
                "text": "Yes, LoveYouTools executes processing client-side in your browser via modern WebAssembly and HTML5 Canvas. Your images, documents, and files never leave your device."
              }
            },
            {
              "@type": "Question",
              "name": "What popular tools are available on LoveYouTools?",
              "acceptedAnswer": {
                "@type": "Answer",
                "text": "Popular tools include AI Background Remover, Passport Photo Maker, PDF Editor, Compress PDF, Resume Maker, AI Text Humanizer, Photo Sign Resizer, Image Compressor, and Age Calculator."
              }
            }
          ]
        }
      ];

  return (
    <div className="max-w-[1380px] mx-auto px-2.5 sm:px-6 lg:px-8 pt-1.5 sm:pt-3 pb-6 sm:pb-12">
      <SEO 
        title={pageTitle}
        description={pageDescription}
        keywords={`LoveYouTools, ${activeCategoryName.toLowerCase()} tools, free online tools, background remover, passport photo maker, pdf editor, resume maker, ai text humanizer`}
        url={canonicalUrl}
        schema={pageSchema}
      />

      {/* Compact Hero Header */}
      <section className="text-center pt-1 pb-2.5 sm:pt-2 sm:pb-4 relative overflow-hidden mb-3 sm:mb-6">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,var(--color-accent)_0%,transparent_40%)] opacity-5 pointer-events-none"></div>
        
        <h1 className="text-lg sm:text-2xl md:text-3xl lg:text-4xl font-extrabold tracking-tight text-text-primary mt-0 mb-1 sm:mb-2 w-full mx-auto leading-snug sm:leading-tight [text-wrap:balance]">
          {isCategoryRoute || activeCategory !== 'all' ? (
            activeCategory === 'all'
              ? <><span className="text-accent">All {tools.length}+</span> Free Online Tools Directory</>
              : <>Free Online <span className="text-accent">{activeCategoryName}</span> Tools</>
          ) : (
            <><span className="text-accent">LoveYouTools</span> – Free Online Tools Hub</>
          )}
        </h1>
        <p className="text-xs sm:text-sm md:text-base text-text-secondary max-w-3xl mx-auto mb-2 sm:mb-4 leading-relaxed">
          {isCategoryRoute || activeCategory !== 'all'
            ? pageDescription
            : <>Welcome to <strong>LoveYouTools (Love You Tools)</strong> — 100+ free online digital tools directly in your browser with 100% privacy and zero sign-up.</>
          }
        </p>

        <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 sm:gap-6 text-[11px] sm:text-xs font-medium text-text-muted">
          <div className="flex items-center gap-1 sm:gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-success" /> 100+ Free Tools</div>
          <div className="flex items-center gap-1 sm:gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-success" /> 8 Categories</div>
          <div className="flex items-center gap-1 sm:gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-success" /> Zero Signup</div>
          <div className="flex items-center gap-1 sm:gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-success" /> 100% Private</div>
        </div>

        {/* Mobile Homepage Tool Search */}
        <div className="mt-3 md:hidden max-w-md mx-auto">
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted w-4 h-4 pointer-events-none" />
            <input
              type="text"
              inputMode="search"
              value={toolSearch}
              onChange={(e) => setToolSearch(e.target.value)}
              placeholder="Search 100+ tools..."
              aria-label="Search tools"
              className="w-full min-h-[44px] bg-surface border border-border rounded-xl py-2.5 pl-10 pr-10 text-base text-text-primary placeholder:text-text-muted shadow-xs focus:outline-none focus:ring-2 focus:ring-accent/40 focus:border-accent transition-all"
            />
            {toolSearch && (
              <button
                type="button"
                onClick={() => setToolSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-text-muted hover:text-text-primary hover:bg-bg-secondary transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </section>

      <AdSlot adSlot="home-top-section" />

      {/* Main Front Ranked Tools Grid (Left) + Recent & Trending Sidebar (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
        {/* Front / Left Main Content: Selected Category Tools Ranking-Wise */}
        <section id="tools-grid" className="lg:col-span-8 xl:col-span-9 order-1 min-w-0 scroll-mt-16 sm:scroll-mt-24">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-2.5 sm:mb-4 gap-2 sm:gap-3">
            <div className="flex items-baseline gap-2 min-w-0">
              <h2 className="text-base sm:text-xl font-bold flex items-center gap-1.5 sm:gap-2 text-text-primary">
                <Zap className="w-4 h-4 sm:w-5 sm:h-5 text-accent shrink-0" />
                <span className="truncate">
                  {trimmedSearch
                    ? `Results for "${toolSearch.trim()}"`
                    : activeCategory === 'all'
                      ? 'All Tools (Ranked)'
                      : `${activeCategoryName} Tools (Ranked)`}
                </span>
              </h2>
              <span className="text-xs font-mono tabular-nums text-text-muted shrink-0">
                {displayedTools.length} {displayedTools.length === 1 ? 'tool' : 'tools'}
              </span>
            </div>

            {/* Interactive Category Filter Controls */}
            <div className="flex gap-1 sm:gap-1.5 overflow-x-auto pb-1 sm:pb-0 w-full sm:w-auto no-scrollbar">
              {categories.map(cat => (
                <Link
                  key={cat.id}
                  to={cat.id === 'all' && !categoryProp ? '/' : `/${cat.id}`}
                  className={`whitespace-nowrap shrink-0 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    activeCategory === cat.id 
                      ? 'bg-accent text-white shadow-xs' 
                      : 'bg-surface border border-border text-text-secondary hover:text-text-primary hover:border-accent/40'
                  }`}
                >
                  {cat.name}
                </Link>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 gap-2 sm:gap-3.5 mb-6 sm:mb-10">
            {displayedTools.map((tool, idx) => {
              const catLabel = categories.find(c => c.id === tool.c)?.name || tool.c;
              const isTopRanked = idx < 3;
              return (
                <Link 
                  key={tool.id} 
                  to={`/${tool.id}`}
                  className="group bg-surface border border-border rounded-xl p-2.5 sm:p-4 hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-md transition-all flex flex-col justify-between relative overflow-hidden min-w-0"
                >
                  <div className="absolute top-0 left-0 w-full h-[2px] bg-accent scale-x-0 group-hover:scale-x-100 transition-transform origin-left"></div>
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-1.5 sm:mb-2.5">
                      <div 
                        className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center text-lg sm:text-xl shrink-0"
                        style={{ backgroundColor: tool.b }}
                      >
                        {tool.i}
                      </div>
                      <span
                        className={`font-mono tabular-nums text-[11px] sm:text-xs font-bold ${
                          isTopRanked ? 'text-accent' : 'text-text-muted'
                        }`}
                      >
                        #{idx + 1}
                      </span>
                    </div>
                    <h3 className="font-bold text-xs sm:text-sm md:text-[15px] text-text-primary group-hover:text-accent transition-colors leading-snug mb-1 line-clamp-1">
                      {tool.n}
                    </h3>
                    <p className="text-text-secondary text-[11px] sm:text-xs line-clamp-2 leading-snug">
                      {tool.d}
                    </p>
                  </div>
                  <div className="mt-2 pt-1.5 border-t border-border/60 flex items-center justify-between text-[10px] sm:text-[11px] text-text-muted">
                    <span>{catLabel}</span>
                    <span className="font-semibold text-accent opacity-80 group-hover:opacity-100 flex items-center gap-0.5">
                      Open <ArrowUpRight className="w-3 h-3" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
          
          {displayedTools.length === 0 && (
            <div className="text-center py-10 px-4 text-text-muted text-sm bg-surface border border-border rounded-xl mb-6">
              <p className="mb-3">
                {trimmedSearch
                  ? `No tools found matching "${toolSearch.trim()}".`
                  : 'No tools found for this category.'}
              </p>
              {trimmedSearch && (
                <button
                  type="button"
                  onClick={() => setToolSearch('')}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-accent text-white hover:opacity-90 transition-opacity"
                >
                  Clear Search
                </button>
              )}
            </div>
          )}
        </section>

        {/* Right Side Sidebar: Recently Used + Trending Tools */}
        <aside className="lg:col-span-4 xl:col-span-3 order-2 space-y-3.5 sm:space-y-5 lg:sticky lg:top-20 min-w-0">
          {/* Recently Used Tools List */}
          <section className="bg-surface border border-border rounded-xl p-3 sm:p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-border">
              <h2 className="text-sm sm:text-base font-bold flex items-center gap-1.5 text-text-primary">
                <History className="w-4 h-4 text-accent shrink-0" />
                <span>Recently Used</span>
              </h2>
              {recentTools.length > 0 && (
                <button
                  type="button"
                  onClick={clearRecentTools}
                  className="text-[11px] font-medium text-text-muted hover:text-red-500 transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                  title="Clear recent history"
                >
                  <Trash2 className="w-3 h-3" /> Clear
                </button>
              )}
            </div>

            {recentTools.length > 0 ? (
              <div className="divide-y divide-border/60">
                {recentTools.slice(0, 6).map((tool) => {
                  const catLabel = categories.find(c => c.id === tool.c)?.name || tool.c;
                  return (
                    <Link
                      key={tool.id}
                      to={`/${tool.id}`}
                      className="group flex items-center gap-2.5 py-2 first:pt-0 last:pb-0 hover:bg-bg-secondary/50 -mx-1.5 px-1.5 rounded-lg transition-colors min-w-0"
                    >
                      <div
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-base shrink-0"
                        style={{ backgroundColor: tool.b }}
                      >
                        {tool.i}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-xs sm:text-sm text-text-primary group-hover:text-accent transition-colors truncate">
                          {tool.n}
                        </div>
                        <div className="text-[11px] text-text-muted truncate">{catLabel}</div>
                      </div>
                      <ArrowUpRight className="w-3.5 h-3.5 text-text-muted group-hover:text-accent shrink-0" />
                    </Link>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-text-muted leading-relaxed py-2">
                No recent tools yet. Open any tool to keep it pinned here for quick access.
              </p>
            )}
          </section>

          {/* Trending Tools List */}
          <section id="trending-section" className="bg-surface border border-border rounded-xl p-3 sm:p-4 shadow-sm scroll-mt-16 sm:scroll-mt-24">
            <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-border">
              <h2 className="text-sm sm:text-base font-bold flex items-center gap-1.5 text-text-primary min-w-0">
                <TrendingUp className="w-4 h-4 text-accent shrink-0" />
                <span className="truncate">
                  {activeCategory === 'all' ? 'Trending Tools' : `Trending · ${activeCategoryName}`}
                </span>
              </h2>
              <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
            </div>

            <div className="divide-y divide-border/60">
              {trendingTools.map((tool, idx) => {
                const catLabel = categories.find(c => c.id === tool.c)?.name || tool.c;
                return (
                  <Link
                    key={tool.id}
                    to={`/${tool.id}`}
                    className="group flex items-center gap-2.5 py-2 first:pt-0 last:pb-0 hover:bg-bg-secondary/50 -mx-1.5 px-1.5 rounded-lg transition-colors min-w-0"
                  >
                    <span
                      className={`font-mono tabular-nums text-[11px] font-bold w-5 shrink-0 ${
                        idx < 3 ? 'text-accent' : 'text-text-muted'
                      }`}
                    >
                      #{idx + 1}
                    </span>
                    <div
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-base shrink-0"
                      style={{ backgroundColor: tool.b }}
                    >
                      {tool.i}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-xs sm:text-sm text-text-primary group-hover:text-accent transition-colors truncate">
                        {tool.n}
                      </div>
                      <div className="text-[11px] text-text-muted truncate">{catLabel}</div>
                    </div>
                    <ArrowUpRight className="w-3.5 h-3.5 text-text-muted group-hover:text-accent shrink-0" />
                  </Link>
                );
              })}
            </div>
          </section>
        </aside>
      </div>

      <AdSlot adSlot="home-middle-section" />

      {/* SEO Content Block for Homepage */}
      <section className="bg-surface border border-border rounded-xl sm:rounded-[14px] p-3.5 sm:p-8 md:p-12 mt-6 sm:mt-16 max-w-5xl mx-auto prose prose-sm sm:prose-lg dark:prose-invert">
        <h2 className="text-lg sm:text-3xl font-extrabold mb-3 sm:mb-6 text-center">Why LoveYouTools (Love You Tools) is the #1 Free Digital Utility Hub</h2>
        <p className="text-xs sm:text-base"><strong>LoveYouTools (Love You Tools)</strong> offers users around the globe unparalleled access to over 100+ fully-functional digital utilities completely free of charge. Unlike traditional cloud services that upload your personal files to external servers, the vast majority of our tools operate strictly on the client side inside your web browser using HTML5 Canvas and WebAssembly. This delivers unmatched data security, complete confidentiality, zero latency, and blazing fast processing speeds.</p>
        <p className="text-xs sm:text-base">Whether you are searching Google for <em>"love you tools"</em>, <em>"love you"</em>, <em>"loveyoutools"</em>, or specific utilities like background removal, PDF merging, resume building, AI text humanizing, or image resizing, <strong>LoveYouTools.in</strong> provides instant, free solutions without demanding software downloads, subscriptions, or intrusive account registrations.</p>
        
        <div className="not-prose mt-5 sm:mt-10 grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-6 text-left">
          <div className="bg-background/60 border border-border p-3 sm:p-5 rounded-xl">
            <h3 className="font-bold text-sm sm:text-base text-text-primary mb-1 sm:mb-2 flex items-center gap-2">
              <span className="text-accent text-base sm:text-lg">🔒</span> 100% Client-Side Privacy
            </h3>
            <p className="text-text-muted text-xs sm:text-sm leading-relaxed">
              Your photos, confidential PDF contracts, resumes, and personal documents never leave your browser. All computations happen locally on your computer or smartphone.
            </p>
          </div>
          <div className="bg-background/60 border border-border p-3 sm:p-5 rounded-xl">
            <h3 className="font-bold text-sm sm:text-base text-text-primary mb-1 sm:mb-2 flex items-center gap-2">
              <span className="text-accent text-base sm:text-lg">⚡</span> Blazing Fast Performance
            </h3>
            <p className="text-text-muted text-xs sm:text-sm leading-relaxed">
              Zero server queue delays and zero upload/download wait times. Process multi-megabyte images and documents in milliseconds.
            </p>
          </div>
          <div className="bg-background/60 border border-border p-3 sm:p-5 rounded-xl">
            <h3 className="font-bold text-sm sm:text-base text-text-primary mb-1 sm:mb-2 flex items-center gap-2">
              <span className="text-accent text-base sm:text-lg">🆓</span> 100% Free With Zero Signup
            </h3>
            <p className="text-text-muted text-xs sm:text-sm leading-relaxed">
              Every tool on LoveYouTools is permanently free with no daily limits, no hidden watermarks, and no sign-up forms required.
            </p>
          </div>
          <div className="bg-background/60 border border-border p-3 sm:p-5 rounded-xl">
            <h3 className="font-bold text-sm sm:text-base text-text-primary mb-1 sm:mb-2 flex items-center gap-2">
              <span className="text-accent text-base sm:text-lg">📱</span> Cross-Device & Mobile PWA
            </h3>
            <p className="text-text-muted text-xs sm:text-sm leading-relaxed">
              Works seamlessly across all modern browsers — Chrome, Safari, Firefox, and Edge on Android, iOS, Windows, and Mac. Installable as a Progressive Web App.
            </p>
          </div>
        </div>

        {/* Frequently Asked Questions */}
        <div className="not-prose mt-6 sm:mt-12 border-t border-border pt-5 sm:pt-8 text-left">
          <h3 className="text-lg sm:text-2xl font-bold text-text-primary mb-3 sm:mb-6 text-center">Frequently Asked Questions (FAQ)</h3>
          <div className="space-y-2.5 sm:space-y-4">
            <div className="bg-background/80 border border-border rounded-xl p-3 sm:p-5">
              <h4 className="font-semibold text-text-primary text-sm sm:text-base mb-1">What is LoveYouTools (Love You Tools)?</h4>
              <p className="text-text-muted text-xs sm:text-sm">LoveYouTools (Love You Tools) is an all-in-one free digital utility platform featuring 100+ browser-based tools for image editing, PDF management, resume building, AI humanizing, calculations, and web development with zero signup.</p>
            </div>
            <div className="bg-background/80 border border-border rounded-xl p-3 sm:p-5">
              <h4 className="font-semibold text-text-primary text-sm sm:text-base mb-1">Is LoveYouTools 100% free forever?</h4>
              <p className="text-text-muted text-xs sm:text-sm">Yes, all 100+ utilities on LoveYouTools are 100% free with no hidden charges, no watermark on output files, and no subscription fees.</p>
            </div>
            <div className="bg-background/80 border border-border rounded-xl p-3 sm:p-5">
              <h4 className="font-semibold text-text-primary text-sm sm:text-base mb-1">How can I find LoveYouTools on Google?</h4>
              <p className="text-text-muted text-xs sm:text-sm">You can search for "LoveYouTools", "Love You Tools", "Love You Tools in", or specific tools like "Love You background remover" or "Love You resume maker" to reach our official website at https://loveyoutools.in/.</p>
            </div>
            <div className="bg-background/80 border border-border rounded-xl p-3 sm:p-5">
              <h4 className="font-semibold text-text-primary text-sm sm:text-base mb-1">Is my data safe when using LoveYouTools?</h4>
              <p className="text-text-muted text-xs sm:text-sm">Absolutely. Your files and photos are processed directly in your device's browser memory and are never uploaded to any cloud database or server.</p>
            </div>
          </div>
        </div>
      </section>
      
      <AdSlot adSlot="home-bottom-section" className="mt-6 sm:mt-12" />
    </div>
  );
}
