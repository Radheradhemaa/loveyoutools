import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { blogPosts } from '../data/blog';
import { tools } from '../data/tools';
import { Calendar, User, ArrowRight, ArrowLeft, Search, X } from 'lucide-react';
import SEO from '../components/SEO';

export default function Blog() {
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');

  const toolNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of tools) map.set(t.id, t.n);
    return map;
  }, []);

  const coveredToolsCount = useMemo(() => {
    const covered = new Set(blogPosts.map((p) => p.toolId).filter(Boolean));
    return tools.filter((t) => covered.has(t.id)).length;
  }, []);

  const categoryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const post of blogPosts) {
      counts.set(post.category, (counts.get(post.category) || 0) + 1);
    }
    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    return [{ name: 'All', count: blogPosts.length }, ...sorted.map(([name, count]) => ({ name, count }))];
  }, []);

  const filteredPosts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return blogPosts.filter((post) => {
      if (selectedCategory !== 'All' && post.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      const linkedToolName = post.toolId ? toolNameMap.get(post.toolId) || '' : '';
      return (
        post.title.toLowerCase().includes(q) ||
        post.excerpt.toLowerCase().includes(q) ||
        post.category.toLowerCase().includes(q) ||
        post.author.toLowerCase().includes(q) ||
        (post.toolId || '').toLowerCase().includes(q) ||
        linkedToolName.toLowerCase().includes(q)
      );
    });
  }, [query, selectedCategory, toolNameMap]);

  const hasFilters = query.trim().length > 0 || selectedCategory !== 'All';

  const handleReset = () => {
    setQuery('');
    setSelectedCategory('All');
  };

  return (
    <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
      <SEO
        title="Blog & Guides – Free Online Tool Tutorials | LoveYouTools"
        description="Read step-by-step guides, tutorials, and privacy tips for free online image, PDF, developer, SEO, and calculator tools on LoveYouTools."
        keywords="LoveYouTools blog, free online tools guide, pdf tutorial, passport photo guide, background remover tips, image compressor guide"
        url="https://loveyoutools.in/blog"
        schema={[
          {
            "@context": "https://schema.org",
            "@type": "Blog",
            "url": "https://loveyoutools.in/blog",
            "name": "LoveYouTools Blog & Guides",
            "publisher": { "@id": "https://loveyoutools.in/#organization" }
          },
          {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            "itemListElement": [
              { "@type": "ListItem", "position": 1, "name": "Home", "item": "https://loveyoutools.in/" },
              { "@type": "ListItem", "position": 2, "name": "Blog", "item": "https://loveyoutools.in/blog" }
            ]
          }
        ]}
      />

      <Link to="/" className="inline-flex items-center gap-2 text-text-muted hover:text-accent mb-6 transition-colors text-sm font-medium">
        <ArrowLeft className="w-4 h-4" /> Back to Home
      </Link>

      <div className="text-center mb-10 sm:mb-12">
        <h1 className="text-4xl sm:text-5xl font-extrabold mb-3 tracking-tight">Our Blog</h1>
        <p className="text-lg sm:text-xl text-text-secondary max-w-2xl mx-auto mb-4">
          Guides, tips, and insights to help you make the most of our tools and stay safe online.
        </p>
        <p className="text-sm text-text-muted tabular-nums font-medium">
          <span>{blogPosts.length} Articles</span>
          <span aria-hidden="true" className="mx-2">·</span>
          <span>{coveredToolsCount} / {tools.length} Tools Covered</span>
          <span aria-hidden="true" className="mx-2">·</span>
          <span>{categoryOptions.length - 1} Categories</span>
        </p>
      </div>

      {/* Search & Category Filter Controls */}
      <div className="mb-10 space-y-4">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 max-w-3xl mx-auto">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-text-muted absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setQuery('');
              }}
              placeholder="Search blog posts, tool names, or topics..."
              aria-label="Search blog posts"
              className="w-full rounded-xl border border-border bg-surface pl-11 pr-10 py-3 text-sm sm:text-base text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent/40 focus:border-accent transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-bg-secondary transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-3 text-sm text-text-secondary tabular-nums whitespace-nowrap shrink-0">
            <span>
              Showing <strong className="text-text-primary">{filteredPosts.length}</strong> of{' '}
              <strong className="text-text-primary">{blogPosts.length}</strong>
            </span>
            {hasFilters && (
              <button
                type="button"
                onClick={handleReset}
                className="text-accent hover:underline font-semibold text-xs whitespace-nowrap"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Interactive Category Filter Row */}
        <div
          role="group"
          aria-label="Filter blogs by category"
          className="flex items-center gap-1.5 overflow-x-auto pb-2 no-scrollbar"
        >
          {categoryOptions.map((cat) => {
            const active = selectedCategory === cat.name;
            return (
              <button
                key={cat.name}
                type="button"
                onClick={() => setSelectedCategory(cat.name)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  active
                    ? 'bg-accent text-white shadow-sm'
                    : 'bg-bg-secondary text-text-secondary hover:text-text-primary hover:bg-border'
                }`}
              >
                {cat.name} ({cat.count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Results Grid or Empty State */}
      {filteredPosts.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-12 text-center max-w-xl mx-auto">
          <p className="text-lg font-bold text-text-primary mb-2">No matching blog posts found</p>
          <p className="text-sm text-text-secondary mb-6">
            Try searching with a different keyword or tool name, or clear your current filters.
          </p>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-sm font-semibold transition-colors"
          >
            Clear search &amp; filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
          {filteredPosts.map((post) => (
            <article key={post.id} className="bg-surface border border-border rounded-2xl overflow-hidden hover:shadow-lg transition-all flex flex-col">
              <Link to={`/blog/${post.id}`} className="block aspect-video overflow-hidden bg-bg-secondary/40">
                <img
                  src={post.image}
                  alt={post.title}
                  loading="lazy"
                  className="w-full h-full object-cover hover:scale-105 transition-transform duration-500"
                  referrerPolicy="no-referrer"
                />
              </Link>
              <div className="p-6 flex-grow flex flex-col">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-muted mb-3">
                  <span className="text-accent font-semibold">
                    {post.category}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Calendar className="w-3 h-3" /> {post.date}
                  </span>
                </div>
                <h2 className="text-xl font-bold mb-3 hover:text-accent transition-colors leading-snug">
                  <Link to={`/blog/${post.id}`}>{post.title}</Link>
                </h2>
                <p className="text-text-secondary text-sm mb-6 line-clamp-3 flex-grow">
                  {post.excerpt}
                </p>
                <div className="flex items-center justify-between gap-2 mt-auto pt-5 border-t border-border">
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-medium min-w-0">
                    <div className="w-7 h-7 rounded-full bg-accent/15 flex items-center justify-center text-accent shrink-0">
                      <User className="w-3.5 h-3.5" />
                    </div>
                    <span className="truncate">{post.author}</span>
                  </div>
                  <Link to={`/blog/${post.id}`} className="text-accent font-bold text-xs sm:text-sm flex items-center gap-1 hover:gap-2 transition-all whitespace-nowrap shrink-0">
                    Read More <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
