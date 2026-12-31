import { useMemo, useState, type MouseEvent } from 'react';
import { useParams, Link, Navigate, useNavigate } from 'react-router-dom';
import { blogPosts } from '../data/blog';
import { tools, categories } from '../data/tools';
import { Calendar, User, ArrowLeft, ArrowRight, Share2, Facebook, Twitter, Linkedin, Check, List } from 'lucide-react';
import SEO from '../components/SEO';
import BlogToolPreviewCard from '../components/BlogToolPreviewCard';
import { prefetchToolChunk } from '../utils/toolPrefetch';

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section';
}

function toIsoDate(dateStr: string): string | undefined {
  const parsed = new Date(dateStr);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString().split('T')[0];
}

export default function BlogPost() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [linkCopied, setLinkCopied] = useState(false);
  const cleanId = id?.replace(/\/$/, '')?.trim()?.toLowerCase();
  const post = blogPosts.find(p => p.id.toLowerCase() === cleanId);

  const { processedContent, toc } = useMemo(() => {
    if (!post?.content) return { processedContent: '', toc: [] as Array<{ id: string; text: string }> };
    const items: Array<{ id: string; text: string }> = [];
    const seen = new Map<string, number>();
    const html = post.content.replace(/<h2([^>]*)>([\s\S]*?)<\/h2>/gi, (match, attrs, inner) => {
      const plain = String(inner).replace(/<[^>]+>/g, '').trim();
      if (!plain) return match;
      const base = slugifyHeading(plain);
      const count = seen.get(base) || 0;
      seen.set(base, count + 1);
      const headingId = count === 0 ? base : `${base}-${count}`;
      items.push({ id: headingId, text: plain });
      const hasId = /\bid=/.test(String(attrs));
      return hasId ? match : `<h2${attrs} id="${headingId}">${inner}</h2>`;
    });
    return { processedContent: html, toc: items };
  }, [post?.content]);

  if (!post) {
    return <Navigate to="/blog" replace />;
  }

  const relatedTool = post.toolId ? tools.find(t => t.id === post.toolId) : null;
  const relatedCategory = relatedTool ? categories.find(c => c.id === relatedTool.c) : null;
  const moreTools = relatedTool
    ? tools.filter(t => t.c === relatedTool.c && t.id !== relatedTool.id).slice(0, 6)
    : tools.filter(t => t.popular).slice(0, 6);
  const relatedPosts = blogPosts
    .filter(p => p.id !== post.id && (p.category === post.category || (relatedTool && p.toolId && tools.find(t => t.id === p.toolId)?.c === relatedTool.c)))
    .slice(0, 3);

  const canonicalUrl = `https://loveyoutools.in/blog/${post.id}`;
  const absoluteImage = post.image.startsWith('http')
    ? post.image
    : `https://loveyoutools.in${post.image.startsWith('/') ? post.image : `/${post.image}`}`;
  const isoDate = toIsoDate(post.date);
  const wordCount = post.content.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;

  const articleSchema = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    "headline": post.title,
    "description": post.excerpt,
    "image": absoluteImage,
    "url": canonicalUrl,
    "articleSection": post.category,
    "wordCount": wordCount,
    "author": {
      "@type": "Organization",
      "name": post.author,
      "url": "https://loveyoutools.in/about"
    },
    ...(isoDate ? { "datePublished": isoDate, "dateModified": isoDate } : { "datePublished": post.date }),
    "publisher": {
      "@type": "Organization",
      "name": "LoveYouTools",
      "logo": {
        "@type": "ImageObject",
        "url": "https://loveyoutools.in/logo.png?v=2"
      }
    },
    "mainEntityOfPage": {
      "@type": "WebPage",
      "@id": canonicalUrl
    },
    ...(relatedTool
      ? {
          "mentions": {
            "@type": "SoftwareApplication",
            "name": relatedTool.n,
            "url": `https://loveyoutools.in/${relatedTool.id}`,
            "applicationCategory": "BrowserApplication",
            "operatingSystem": "All",
            "offers": { "@type": "Offer", "price": "0", "priceCurrency": "USD" }
          }
        }
      : {})
  };

  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      { "@type": "ListItem", "position": 1, "name": "Home", "item": "https://loveyoutools.in/" },
      { "@type": "ListItem", "position": 2, "name": "Blog", "item": "https://loveyoutools.in/blog" },
      { "@type": "ListItem", "position": 3, "name": post.title, "item": canonicalUrl }
    ]
  };

  const seoKeywords = [
    relatedTool?.n.toLowerCase(),
    relatedTool ? `free ${relatedTool.n.toLowerCase()} online` : null,
    post.category.toLowerCase(),
    post.title.toLowerCase(),
  ].filter(Boolean).join(', ');

  const handleArticleClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const anchor = target?.closest('a');
    if (!anchor) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || anchor.target === '_blank') return;

    const rawHref = anchor.getAttribute('href');
    if (!rawHref) return;

    if (rawHref.startsWith('/') && !rawHref.startsWith('//')) {
      e.preventDefault();
      navigate(rawHref === '/edit-pdf' ? '/pdf-editor' : rawHref);
    } else if (rawHref.startsWith('https://loveyoutools.in/')) {
      e.preventDefault();
      const path = rawHref.replace('https://loveyoutools.in', '') || '/';
      navigate(path === '/edit-pdf' ? '/pdf-editor' : path);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-10 sm:py-16">
      <SEO 
        title={`${post.title} – LoveYouTools Blog`} 
        description={post.excerpt}
        keywords={seoKeywords}
        url={canonicalUrl}
        type="article"
        image={absoluteImage}
        schema={[articleSchema, breadcrumbSchema]}
      />
      
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6 sm:mb-8">
        <Link to="/blog" className="inline-flex items-center gap-2 text-text-muted hover:text-accent transition-colors text-sm font-medium">
          <ArrowLeft className="w-4 h-4" /> Back to Blog
        </Link>
        {relatedTool && (
          <Link
            to={`/${relatedTool.id}`}
            onPointerEnter={() => prefetchToolChunk(relatedTool.id, relatedTool.c)}
            onTouchStart={() => prefetchToolChunk(relatedTool.id, relatedTool.c)}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors"
          >
            Open {relatedTool.n} <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>

      <article>
        <header className="mb-8 sm:mb-10">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-text-secondary mb-4">
            <span className="text-accent font-semibold">
              {post.category}
            </span>
            <span aria-hidden="true">&middot;</span>
            <span className="inline-flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" /> {post.date}
            </span>
            <span aria-hidden="true">&middot;</span>
            <span className="inline-flex items-center gap-1">
              <User className="w-3.5 h-3.5" /> {post.author}
            </span>
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-text-primary mb-6 sm:mb-8 leading-tight">{post.title}</h1>
          {relatedTool ? (
            <BlogToolPreviewCard tool={relatedTool} title={post.title} />
          ) : (
            <img 
              src={post.image} 
              alt={post.title} 
              className="w-full aspect-video object-cover rounded-2xl border border-border"
              referrerPolicy="no-referrer"
            />
          )}
        </header>

        {toc.length >= 3 && (
          <nav
            aria-label="Table of contents"
            className="mb-8 p-5 rounded-2xl bg-bg-secondary border border-border"
          >
            <h2 className="text-sm font-bold text-text-primary mb-3 flex items-center gap-2">
              <List className="w-4 h-4 text-accent" aria-hidden="true" />
              Table of Contents
            </h2>
            <ol className="space-y-1.5 text-sm text-text-secondary list-decimal list-inside">
              {toc.map((item) => (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    className="hover:text-accent transition-colors"
                  >
                    {item.text}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        )}

        <div 
          onClick={handleArticleClick}
          className="prose prose-lg dark:prose-invert max-w-none mb-12 sm:mb-16 text-text-secondary
            prose-headings:text-text-primary prose-headings:scroll-mt-24 prose-strong:text-text-primary
            prose-a:text-accent prose-a:no-underline hover:prose-a:underline"
          dangerouslySetInnerHTML={{ __html: processedContent }}
        />

        {relatedTool && (
          <div className="bg-accent/5 border border-accent/20 rounded-3xl p-6 sm:p-8 mb-12 sm:mb-14 flex flex-col sm:flex-row items-center gap-6 sm:gap-8">
            <div
              className="w-20 h-20 rounded-2xl flex items-center justify-center text-4xl shadow-sm shrink-0"
              style={{ backgroundColor: relatedTool.b || 'var(--color-surface)' }}
            >
              {relatedTool.i}
            </div>
            <div className="text-center sm:text-left flex-grow">
              <h3 className="text-xl font-bold mb-2">Try the {relatedTool.n}</h3>
              <p className="text-text-secondary mb-0">{relatedTool.d}</p>
            </div>
            <Link
              to={`/${relatedTool.id}`}
              onPointerEnter={() => prefetchToolChunk(relatedTool.id, relatedTool.c)}
              onTouchStart={() => prefetchToolChunk(relatedTool.id, relatedTool.c)}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-7 rounded-xl bg-accent hover:bg-accent-hover text-white font-semibold whitespace-nowrap transition-colors"
            >
              Open Tool <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        )}

        {moreTools.length > 0 && (
          <section className="mb-12 sm:mb-14">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="text-xl sm:text-2xl font-bold text-text-primary">
                More Free {relatedCategory?.name || 'Online'} Tools
              </h2>
              {relatedCategory && (
                <Link to={`/${relatedCategory.id}`} className="text-sm font-semibold text-accent hover:underline">
                  View all →
                </Link>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {moreTools.map(t => (
                <Link
                  key={t.id}
                  to={`/${t.id}`}
                  onPointerEnter={() => prefetchToolChunk(t.id, t.c)}
                  onTouchStart={() => prefetchToolChunk(t.id, t.c)}
                  className="flex items-center gap-3 p-3.5 rounded-2xl bg-surface border border-border hover:border-accent/50 transition-colors"
                >
                  <span
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-xl shrink-0"
                    style={{ backgroundColor: t.b }}
                  >
                    {t.i}
                  </span>
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-text-primary truncate">{t.n}</div>
                    <div className="text-xs text-text-muted line-clamp-1">{t.d}</div>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        {relatedPosts.length > 0 && (
          <section className="mb-12 sm:mb-14">
            <h2 className="text-xl sm:text-2xl font-bold text-text-primary mb-4">Related Guides</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {relatedPosts.map(rp => (
                <Link
                  key={rp.id}
                  to={`/blog/${rp.id}`}
                  className="p-4 rounded-2xl bg-surface border border-border hover:border-accent/50 transition-colors flex flex-col gap-2"
                >
                  <span className="text-[11px] font-bold uppercase tracking-wider text-accent">{rp.category}</span>
                  <div className="font-bold text-sm text-text-primary line-clamp-2">{rp.title}</div>
                  <div className="text-xs text-text-muted line-clamp-2 mt-auto">{rp.excerpt}</div>
                </Link>
              ))}
            </div>
          </section>
        )}

        <footer className="pt-8 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <span className="text-sm font-bold text-text-muted uppercase tracking-widest">Share</span>
            <div className="flex gap-2">
              <button 
                onClick={() => window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(window.location.href)}`, '_blank')}
                className="w-10 h-10 rounded-full bg-surface border border-border flex items-center justify-center hover:bg-accent hover:text-white hover:border-accent transition-all"
                title="Share on Facebook"
              >
                <Facebook className="w-4 h-4" />
              </button>
              <button 
                onClick={() => window.open(`https://twitter.com/intent/tweet?url=${encodeURIComponent(window.location.href)}&text=${encodeURIComponent(post.title)}`, '_blank')}
                className="w-10 h-10 rounded-full bg-surface border border-border flex items-center justify-center hover:bg-accent hover:text-white hover:border-accent transition-all"
                title="Share on Twitter"
              >
                <Twitter className="w-4 h-4" />
              </button>
              <button 
                onClick={() => window.open(`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(window.location.href)}`, '_blank')}
                className="w-10 h-10 rounded-full bg-surface border border-border flex items-center justify-center hover:bg-accent hover:text-white hover:border-accent transition-all"
                title="Share on LinkedIn"
              >
                <Linkedin className="w-4 h-4" />
              </button>
              <button 
                onClick={async () => {
                  try {
                    if (navigator.share) {
                      await navigator.share({
                        title: post.title,
                        text: post.excerpt,
                        url: window.location.href,
                      });
                    } else {
                      await navigator.clipboard.writeText(window.location.href);
                      setLinkCopied(true);
                      setTimeout(() => setLinkCopied(false), 2200);
                    }
                  } catch {
                    // Ignore cancelled share dialogs
                  }
                }}
                className={`h-10 px-3 rounded-lg border flex items-center gap-1.5 text-xs font-semibold transition-colors ${
                  linkCopied
                    ? 'border-success/40 bg-success/10 text-success'
                    : 'bg-surface border-border text-text-secondary hover:bg-accent hover:text-white hover:border-accent'
                }`}
                title="Copy article link"
              >
                {linkCopied ? <Check className="w-4 h-4" /> : <Share2 className="w-4 h-4" />}
                <span>{linkCopied ? 'Copied' : 'Copy link'}</span>
              </button>
            </div>
          </div>
          
          <div className="flex flex-wrap gap-3 text-xs font-medium text-text-secondary">
            {['Tools', 'Guide', post.category].map(tag => (
              <span key={tag}>#{tag}</span>
            ))}
          </div>
        </footer>
      </article>
    </div>
  );
}
