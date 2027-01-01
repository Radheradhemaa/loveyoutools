import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  X,
  Calendar,
  Clock,
  ArrowRight,
  Sparkles,
  BookOpen,
  SlidersHorizontal,
  RefreshCw,
} from 'lucide-react';
import { blogPosts, type BlogPost } from '../data/blog';
import {
  BLOG_ENHANCEMENTS,
  BLOG_HERO_BANNER,
  BLOG_HUB_CATEGORIES,
  POPULAR_TUTORIAL_IDS,
  estimateReadingTime,
  getBlogHubCategory,
  getPostHeroImage,
  type BlogHubCategory,
} from '../data/blogEnhancements';
import BlogToolCards from '../components/blog/BlogToolCards';
import SEO from '../components/SEO';

const INITIAL_PAGE_SIZE = 12;

export default function Blog() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'All' | BlogHubCategory>('All');
  const [visibleCount, setVisibleCount] = useState(INITIAL_PAGE_SIZE);

  const enrichedPosts = useMemo(() => {
    return blogPosts.map((post) => {
      const enhancement = BLOG_ENHANCEMENTS[post.id];
      const hubCategory = getBlogHubCategory(post);
      const readingTime = estimateReadingTime(
        post.content,
        enhancement?.steps?.length || 0,
        enhancement?.faqs?.length || 0
      );
      return {
        post,
        enhancement,
        hubCategory,
        readingTime,
        heroImage: getPostHeroImage(post),
        hasComparison: Boolean(enhancement?.comparison),
        displayDate: enhancement?.updatedDate || post.date,
      };
    });
  }, []);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { All: enrichedPosts.length };
    for (const cat of BLOG_HUB_CATEGORIES) counts[cat] = 0;
    for (const item of enrichedPosts) {
      counts[item.hubCategory] = (counts[item.hubCategory] || 0) + 1;
    }
    return counts;
  }, [enrichedPosts]);

  const featuredItem = useMemo(
    () => enrichedPosts.find((p) => p.post.id === 'create-passport-size-photo-online-free') || enrichedPosts[0],
    [enrichedPosts]
  );

  const popularItems = useMemo(
    () =>
      POPULAR_TUTORIAL_IDS.map((id) => enrichedPosts.find((p) => p.post.id === id)).filter(
        (x): x is NonNullable<typeof x> => Boolean(x)
      ),
    [enrichedPosts]
  );

  const recentlyUpdatedItems = useMemo(
    () => enrichedPosts.filter((p) => Boolean(p.enhancement?.updatedDate)).slice(0, 6),
    [enrichedPosts]
  );

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedPosts.filter(({ post, hubCategory }) => {
      if (selectedCategory !== 'All' && hubCategory !== selectedCategory) return false;
      if (!q) return true;
      return (
        post.title.toLowerCase().includes(q) ||
        post.excerpt.toLowerCase().includes(q) ||
        post.category.toLowerCase().includes(q) ||
        hubCategory.toLowerCase().includes(q)
      );
    });
  }, [enrichedPosts, searchQuery, selectedCategory]);

  const displayedPosts = useMemo(
    () => filteredPosts.slice(0, visibleCount),
    [filteredPosts, visibleCount]
  );

  const isDefaultView = selectedCategory === 'All' && searchQuery.trim() === '';

  const handleCategoryChange = (cat: 'All' | BlogHubCategory) => {
    setSelectedCategory(cat);
    setVisibleCount(INITIAL_PAGE_SIZE);
  };

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedCategory('All');
    setVisibleCount(INITIAL_PAGE_SIZE);
  };

  const blogSchema = [
    {
      '@context': 'https://schema.org',
      '@type': 'Blog',
      name: 'LoveYouTools Blog & Tutorials',
      description:
        'Visual step-by-step guides, interactive before-and-after tutorials, and practical workflows for image, PDF, government form, AI, developer, finance, and health tools.',
      url: 'https://loveyoutools.in/blog',
      publisher: {
        '@type': 'Organization',
        name: 'LoveYouTools',
        url: 'https://loveyoutools.in',
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://loveyoutools.in/' },
        { '@type': 'ListItem', position: 2, name: 'Blog', item: 'https://loveyoutools.in/blog' },
      ],
    },
  ];

  const renderArticleCard = (
    item: (typeof enrichedPosts)[number],
    opts?: { priority?: boolean; compact?: boolean }
  ) => {
    const { post, hubCategory, readingTime, heroImage, hasComparison, displayDate, enhancement } = item;
    return (
      <article
        key={post.id}
        className="group rounded-2xl border border-border bg-surface overflow-hidden flex flex-col shadow-[0_4px_18px_rgba(17,20,58,0.03)] hover:border-accent/50 hover:-translate-y-1 hover:shadow-[0_14px_32px_rgba(249,115,22,0.1)] transition-all duration-200"
      >
        <Link to={`/blog/${post.id}`} className="relative block aspect-[16/9] overflow-hidden bg-[#FFF4EC] dark:bg-[#2E1D12]">
          <img
            src={heroImage}
            alt={enhancement?.heroAlt || post.title}
            width={640}
            height={360}
            loading={opts?.priority ? 'eager' : 'lazy'}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          />
          <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-surface/95 text-accent-hover dark:text-accent backdrop-blur-sm border border-accent/20 shadow-xs">
              {hubCategory.replace(' Tutorials', '').replace(' Guides', '')}
            </span>
            {hasComparison && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-gradient-to-r from-[#FB923C] via-[#F97316] to-[#EA580C] text-white shadow-xs">
                <SlidersHorizontal className="w-2.5 h-2.5" aria-hidden="true" />
                Before/After
              </span>
            )}
          </div>
        </Link>

        <div className="p-4 sm:p-5 flex-1 flex flex-col">
          <div className="flex items-center gap-3 text-[11px] font-medium text-text-muted mb-2.5">
            <span className="inline-flex items-center gap-1">
              <Calendar className="w-3 h-3 text-accent" aria-hidden="true" />
              {displayDate}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3 text-accent" aria-hidden="true" />
              {readingTime} min read
            </span>
          </div>

          <h3 className="text-base sm:text-[17px] font-extrabold text-text-primary leading-snug mb-2 group-hover:text-accent-hover dark:group-hover:text-accent transition-colors line-clamp-2">
            <Link to={`/blog/${post.id}`}>{post.title}</Link>
          </h3>

          {!opts?.compact && (
            <p className="text-xs sm:text-sm text-text-secondary leading-relaxed line-clamp-2 mb-4 flex-1">
              {post.excerpt}
            </p>
          )}

          <div className="mt-auto pt-3 border-t border-border/60 flex items-center justify-between gap-2">
            <Link
              to={`/blog/${post.id}`}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-accent-hover dark:text-accent group-hover:gap-2 transition-all"
            >
              <span>Read Guide</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
            <span className="text-[10px] font-medium text-text-muted truncate max-w-[140px]">
              {post.category}
            </span>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="min-h-screen bg-bg-primary">
      <SEO
        title="LoveYouTools Blog – Visual Tutorials, Guides & Productivity Hub"
        description="Explore step-by-step tutorials with interactive before-and-after examples for passport photos, background removal, image compression, PDF tools, exam forms, AI tools, and calculators."
        keywords="LoveYouTools blog, passport photo guide, background remover tutorial, PDF compression guide, image compressor tutorial, government form photo rules"
        url="/blog"
        image="/social-preview/og-image.png?v=2"
        schema={blogSchema}
      />

      {/* Editorial Hero */}
      <section className="relative overflow-hidden border-b border-border bg-gradient-to-br from-[#FFFBF7] via-[#FFF4EC] to-[#FFE8D6]/60 dark:from-[#161A2E] dark:via-[#1C1616] dark:to-[#2E1D12]/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-14 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            <div className="lg:col-span-7 text-center lg:text-left">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface/90 border border-accent/25 text-accent-hover dark:text-accent text-xs font-bold mb-4 shadow-xs">
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Knowledge Hub &amp; Visual Tutorials</span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-text-primary tracking-tight leading-[1.12] mb-4">
                Practical Guides That{' '}
                <span className="pb-gradient-text">Actually Show</span> the Result
              </h1>

              <p className="text-sm sm:text-base lg:text-lg text-text-secondary max-w-2xl mx-auto lg:mx-0 leading-relaxed mb-6">
                Step-by-step walkthroughs, interactive before-and-after comparisons, and crisp checklists for image editing, PDF optimization, government forms, and everyday browser tools.
              </p>

              {/* Search Bar */}
              <div className="max-w-xl mx-auto lg:mx-0 relative">
                <Search className="w-4 h-4 sm:w-5 sm:h-5 text-accent absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setVisibleCount(INITIAL_PAGE_SIZE);
                  }}
                  placeholder={`Search ${blogPosts.length} tutorials (e.g. passport, compress PDF, OCR)...`}
                  aria-label="Search blog tutorials"
                  className="w-full h-12 sm:h-13 pl-11 pr-11 rounded-2xl bg-surface border border-border text-sm text-text-primary placeholder:text-text-muted shadow-[0_8px_24px_rgba(249,115,22,0.08)] focus:outline-none focus:border-accent focus:ring-4 focus:ring-accent/15 transition-all"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full hover:bg-bg-secondary flex items-center justify-center text-text-muted hover:text-text-primary cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-center lg:justify-start gap-x-5 gap-y-2 text-xs font-semibold text-text-secondary">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                  {blogPosts.length} In-Depth Articles
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                  Interactive Before &amp; After Demos
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                  {BLOG_HUB_CATEGORIES.length} Topic Hubs
                </span>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-3xl overflow-hidden border border-accent/20 bg-surface shadow-[0_18px_48px_rgba(249,115,22,0.14)]">
                <img
                  src={BLOG_HERO_BANNER}
                  alt="LoveYouTools visual tutorials hub illustration"
                  width={960}
                  height={540}
                  fetchPriority="high"
                  className="w-full h-auto object-cover aspect-[16/9]"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        {/* Featured Article Spotlight */}
        {isDefaultView && featuredItem && (
          <section className="mb-12">
            <div className="flex items-center justify-between gap-4 mb-4">
              <h2 className="text-lg sm:text-xl font-extrabold text-text-primary flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-gradient-to-r from-[#FB923C] to-[#EA580C]" aria-hidden="true" />
                Featured Visual Guide
              </h2>
            </div>

            <Link
              to={`/blog/${featuredItem.post.id}`}
              className="group grid grid-cols-1 lg:grid-cols-12 rounded-3xl overflow-hidden border border-border bg-surface shadow-[0_10px_36px_rgba(17,20,58,0.05)] hover:border-accent/50 hover:shadow-[0_18px_46px_rgba(249,115,22,0.12)] transition-all"
            >
              <div className="lg:col-span-6 relative aspect-[16/9] lg:aspect-auto lg:min-h-[300px] overflow-hidden bg-[#FFF4EC]">
                <img
                  src={featuredItem.heroImage}
                  alt={featuredItem.enhancement?.heroAlt || featuredItem.post.title}
                  width={960}
                  height={540}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute top-4 left-4 flex flex-wrap gap-2">
                  <span className="px-3 py-1 rounded-full bg-gradient-to-r from-[#FB923C] via-[#F97316] to-[#EA580C] text-white text-xs font-bold shadow-sm">
                    {featuredItem.enhancement?.featuredBadge || 'Featured Guide'}
                  </span>
                  {featuredItem.hasComparison && (
                    <span className="px-3 py-1 rounded-full bg-[#11143A]/85 text-white text-xs font-bold backdrop-blur-sm">
                      Interactive Slider Inside
                    </span>
                  )}
                </div>
              </div>

              <div className="lg:col-span-6 p-6 sm:p-8 flex flex-col justify-center">
                <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-text-muted mb-3">
                  <span className="text-accent-hover dark:text-accent font-bold">{featuredItem.hubCategory}</span>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                    {featuredItem.readingTime} min read
                  </span>
                  <span>•</span>
                  <span>Updated {featuredItem.displayDate}</span>
                </div>

                <h3 className="text-2xl sm:text-3xl font-black text-text-primary leading-tight mb-3 group-hover:text-accent-hover dark:group-hover:text-accent transition-colors">
                  {featuredItem.post.title}
                </h3>

                <p className="text-sm sm:text-base text-text-secondary leading-relaxed mb-6">
                  {featuredItem.post.excerpt}
                </p>

                <span className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-gradient-to-r from-[#FB923C] via-[#F97316] to-[#EA580C] text-white text-sm font-bold shadow-md shadow-orange-500/20 w-fit group-hover:shadow-lg transition-all">
                  <span>Read Complete Guide</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
                </span>
              </div>
            </Link>
          </section>
        )}

        {/* Popular Visual Tutorials */}
        {isDefaultView && popularItems.length > 0 && (
          <section className="mb-12">
            <div className="flex flex-wrap items-end justify-between gap-2 mb-5">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-accent-hover dark:text-accent">
                  Hands-On Learning
                </span>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-text-primary tracking-tight">
                  Popular Visual Tutorials
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-text-secondary">
                Includes step-by-step cards, before/after demos &amp; real tool links
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
              {popularItems.map((item) => renderArticleCard(item, { priority: true }))}
            </div>
          </section>
        )}

        {/* 8 Category Filter Tabs */}
        <section id="all-articles" className="scroll-mt-24">
          <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
            <div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-text-primary tracking-tight">
                {selectedCategory === 'All' ? 'Browse All Guides' : selectedCategory}
              </h2>
              <p className="text-xs sm:text-sm text-text-secondary mt-1">
                Showing {displayedPosts.length} of {filteredPosts.length} article{filteredPosts.length === 1 ? '' : 's'}
                {searchQuery.trim() ? ` matching “${searchQuery.trim()}”` : ''}
              </p>
            </div>

            {!isDefaultView && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border border-border bg-surface text-text-secondary hover:border-accent/50 hover:text-accent-hover transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Reset Filters
              </button>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Filter blog guides by category"
            className="flex md:flex-wrap gap-2 overflow-x-auto pb-2 mb-7 scrollbar-hide -mx-4 px-4 md:mx-0 md:px-0"
          >
            {(['All', ...BLOG_HUB_CATEGORIES] as const).map((cat) => {
              const active = selectedCategory === cat;
              const label = cat === 'All' ? 'All Guides' : cat;
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleCategoryChange(cat)}
                  className={`shrink-0 px-3.5 py-2 rounded-full text-xs sm:text-[13px] font-bold transition-all cursor-pointer border whitespace-nowrap ${
                    active
                      ? 'bg-gradient-to-r from-[#FB923C] via-[#F97316] to-[#EA580C] text-white border-transparent shadow-md shadow-orange-500/20'
                      : 'bg-surface text-text-secondary border-border hover:border-accent/50 hover:text-accent-hover'
                  }`}
                >
                  {label}
                  <span
                    className={`ml-1.5 text-[11px] font-semibold ${
                      active ? 'text-white/85' : 'text-text-muted'
                    }`}
                  >
                    ({categoryCounts[cat] || 0})
                  </span>
                </button>
              );
            })}
          </div>

          {/* Articles Grid */}
          {displayedPosts.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-border bg-surface p-10 sm:p-14 text-center">
              <p className="text-lg font-extrabold text-text-primary mb-2">
                No matching guides found
              </p>
              <p className="text-sm text-text-secondary mb-5">
                Try searching for a different keyword like “passport”, “PDF”, “background”, or “compress”.
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="h-10 px-6 rounded-xl bg-gradient-to-r from-[#FB923C] via-[#F97316] to-[#EA580C] text-white text-xs sm:text-sm font-bold shadow-sm cursor-pointer"
              >
                Show All {blogPosts.length} Guides
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
                {displayedPosts.map((item) => renderArticleCard(item))}
              </div>

              {filteredPosts.length > displayedPosts.length && (
                <div className="mt-10 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + 12)}
                    className="inline-flex items-center gap-2 h-11 px-7 rounded-xl border border-accent/40 bg-surface hover:bg-[#FFF4EC] dark:hover:bg-[#2E1D12] text-accent-hover dark:text-accent text-sm font-bold shadow-xs transition-all cursor-pointer"
                  >
                    <span>
                      Load More Articles ({filteredPosts.length - displayedPosts.length} remaining)
                    </span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        {/* Recently Updated Strip */}
        {isDefaultView && recentlyUpdatedItems.length > 0 && (
          <section className="mt-16 pt-10 border-t border-border">
            <div className="mb-5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-accent-hover dark:text-accent">
                Freshly Enhanced
              </span>
              <h2 className="text-2xl font-extrabold text-text-primary tracking-tight">
                Recently Updated Visual Guides
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {recentlyUpdatedItems.map(({ post, displayDate, readingTime, hasComparison }) => (
                <Link
                  key={post.id}
                  to={`/blog/${post.id}`}
                  className="rounded-2xl border border-border bg-surface p-4 hover:border-accent/45 hover:bg-[#FFFBF7] dark:hover:bg-[#2E1D12]/30 transition-all flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-text-primary leading-snug line-clamp-2 mb-1">
                      {post.title}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
                      <span>Updated {displayDate}</span>
                      <span>•</span>
                      <span>{readingTime} min</span>
                      {hasComparison && (
                        <span className="text-accent-hover dark:text-accent font-bold">
                          • Before/After
                        </span>
                      )}
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-accent shrink-0 mt-1" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Recommended Free Tools */}
        <section className="mt-14 pt-8 border-t border-border">
          <BlogToolCards
            toolIds={[
              'passport-photo-maker',
              'background-remover',
              'image-compressor',
              'compress-pdf',
              'jpg-to-pdf',
              'government-form-photo-checker',
            ]}
            heading="Popular Free Tools Mentioned in Our Guides"
            subheading="Launch any tool directly in your browser—fast, free, and no sign-up required."
          />
        </section>
      </div>
    </div>
  );
}

// Keep unused type export usage clean if referenced elsewhere
export type { BlogPost };
