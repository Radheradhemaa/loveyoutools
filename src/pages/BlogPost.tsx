import React, { useEffect, useMemo, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  ChevronRight,
  Calendar,
  Clock,
  User,
  ArrowRight,
  List,
  ChevronDown,
  Share2,
  Check,
  Info,
  Sparkles,
  BookOpen,
} from 'lucide-react';
import { blogPosts } from '../data/blog';
import { tools } from '../data/tools';
import {
  BLOG_ENHANCEMENTS,
  BLOG_IMAGE_ASSETS,
  estimateReadingTime,
  getBlogHubCategory,
  getPostHeroImage,
  normalizeIsoDate,
  type BlogComparisonConfig,
} from '../data/blogEnhancements';
import BlogToolPreviewCard from '../components/BlogToolPreviewCard';
import BeforeAfterSlider from '../components/blog/BeforeAfterSlider';
import {
  GovFormAfterDiagram,
  GovFormBeforeDiagram,
  ImageCompressAfterDiagram,
  ImageCompressBeforeDiagram,
  JpgToPdfAfterDiagram,
  JpgToPdfBeforeDiagram,
  PdfCompressAfterDiagram,
  PdfCompressBeforeDiagram,
} from '../components/blog/BlogVisualDiagrams';
import BlogStepTutorial from '../components/blog/BlogStepTutorial';
import BlogToolCards from '../components/blog/BlogToolCards';
import BlogFaqAccordion from '../components/blog/BlogFaqAccordion';
import SEO from '../components/SEO';
import { prefetchToolChunk } from '../utils/toolPrefetch';

interface TocItem {
  id: string;
  text: string;
  level: 2 | 3;
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/&[a-z]+;/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'section';
}

function processArticleHtml(rawHtml: string): { html: string; headings: TocItem[] } {
  const headings: TocItem[] = [];
  const usedIds = new Map<string, number>();

  const html = rawHtml.replace(
    /<h([23])([^>]*)>([\s\S]*?)<\/h\1>/gi,
    (_match, levelStr: string, attrs: string, inner: string) => {
      const level = Number(levelStr) as 2 | 3;
      const plain = inner.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      const base = slugifyHeading(plain);
      const count = usedIds.get(base) || 0;
      usedIds.set(base, count + 1);
      const id = count === 0 ? base : `${base}-${count}`;
      headings.push({ id, text: plain, level });

      const hasId = /\bid\s*=/i.test(attrs);
      const updatedAttrs = hasId ? attrs : `${attrs} id="${id}"`;
      return `<h${level}${updatedAttrs}>${inner}</h${level}>`;
    }
  );

  return { html, headings };
}

function renderComparison(config: BlogComparisonConfig) {
  switch (config.kind) {
    case 'jpg-to-pdf':
      return (
        <BeforeAfterSlider
          title={config.title}
          subtitle={config.subtitle}
          beforeLabel={config.beforeLabel}
          afterLabel={config.afterLabel}
          beforeNode={<JpgToPdfBeforeDiagram />}
          afterNode={<JpgToPdfAfterDiagram />}
          beforeMeta={config.beforeMeta}
          afterMeta={config.afterMeta}
          aspectClass={config.aspectClass}
          badgeText={config.badgeText}
          disclaimer={config.disclaimer}
        />
      );
    case 'pdf-compressor':
      return (
        <BeforeAfterSlider
          title={config.title}
          subtitle={config.subtitle}
          beforeLabel={config.beforeLabel}
          afterLabel={config.afterLabel}
          beforeNode={<PdfCompressBeforeDiagram />}
          afterNode={<PdfCompressAfterDiagram />}
          beforeMeta={config.beforeMeta}
          afterMeta={config.afterMeta}
          aspectClass={config.aspectClass}
          badgeText={config.badgeText}
          disclaimer={config.disclaimer}
        />
      );
    case 'gov-form-checker':
      return (
        <BeforeAfterSlider
          title={config.title}
          subtitle={config.subtitle}
          beforeLabel={config.beforeLabel}
          afterLabel={config.afterLabel}
          beforeNode={<GovFormBeforeDiagram />}
          afterNode={<GovFormAfterDiagram />}
          beforeMeta={config.beforeMeta}
          afterMeta={config.afterMeta}
          aspectClass={config.aspectClass}
          badgeText={config.badgeText}
          disclaimer={config.disclaimer}
        />
      );
    case 'image-compressor':
      return (
        <BeforeAfterSlider
          title={config.title}
          subtitle={config.subtitle}
          beforeLabel={config.beforeLabel}
          afterLabel={config.afterLabel}
          beforeNode={<ImageCompressBeforeDiagram imgSrc={BLOG_IMAGE_ASSETS.studioSampleWomanImg} />}
          afterNode={<ImageCompressAfterDiagram imgSrc={BLOG_IMAGE_ASSETS.studioSampleWomanImg} />}
          beforeMeta={config.beforeMeta}
          afterMeta={config.afterMeta}
          aspectClass={config.aspectClass}
          badgeText={config.badgeText}
          disclaimer={config.disclaimer}
        />
      );
    default:
      return (
        <BeforeAfterSlider
          title={config.title}
          subtitle={config.subtitle}
          beforeLabel={config.beforeLabel}
          afterLabel={config.afterLabel}
          beforeSrc={config.beforeSrc}
          afterSrc={config.afterSrc}
          beforeAlt={config.beforeAlt}
          afterAlt={config.afterAlt}
          beforeFilter={config.beforeFilter}
          afterFilter={config.afterFilter}
          beforeMeta={config.beforeMeta}
          afterMeta={config.afterMeta}
          aspectClass={config.aspectClass}
          badgeText={config.badgeText}
          disclaimer={config.disclaimer}
          checkerboardAfter={config.checkerboardAfter}
        />
      );
  }
}

export default function BlogPost() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);
  const [mobileTocOpen, setMobileTocOpen] = useState(false);

  const post = useMemo(() => blogPosts.find((p) => p.id === id), [id]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    setMobileTocOpen(false);
    setCopied(false);
  }, [id]);

  const enhancement = post ? BLOG_ENHANCEMENTS[post.id] : undefined;
  const hubCategory = post ? getBlogHubCategory(post) : 'Productivity Tutorials';
  const heroImage = post ? getPostHeroImage(post) : '';

  const relatedTool = useMemo(
    () => (post?.toolId ? tools.find((t) => t.id === post.toolId) : undefined),
    [post?.toolId]
  );

  const { html: processedHtml, headings: contentHeadings } = useMemo(
    () => (post ? processArticleHtml(post.content) : { html: '', headings: [] }),
    [post]
  );

  const tocItems = useMemo<TocItem[]>(() => {
    const items: TocItem[] = [];
    if (enhancement?.comparison) {
      items.push({ id: 'before-after-demo', text: 'Before & After Comparison', level: 2 });
    }
    items.push(...contentHeadings.filter((h) => h.level === 2));
    if (enhancement?.steps?.length) {
      items.push({ id: 'step-by-step-guide', text: 'Step-by-Step Visual Guide', level: 2 });
    }
    if (enhancement?.recommendedToolIds?.length || relatedTool) {
      items.push({ id: 'recommended-tools', text: 'Recommended Tools', level: 2 });
    }
    if (enhancement?.faqs?.length) {
      items.push({ id: 'faq', text: 'Frequently Asked Questions', level: 2 });
    }
    return items;
  }, [contentHeadings, enhancement, relatedTool]);

  const readingTime = useMemo(
    () =>
      post
        ? estimateReadingTime(
            post.content,
            enhancement?.steps?.length || 0,
            enhancement?.faqs?.length || 0
          )
        : 3,
    [post, enhancement]
  );

  const recommendedToolIds = useMemo(() => {
    if (enhancement?.recommendedToolIds?.length) return enhancement.recommendedToolIds;
    if (!relatedTool) return ['passport-photo-maker', 'background-remover', 'image-compressor'];
    const sameCat = tools
      .filter((t) => t.c === relatedTool.c && t.id !== relatedTool.id)
      .slice(0, 5)
      .map((t) => t.id);
    return [relatedTool.id, ...sameCat];
  }, [enhancement, relatedTool]);

  const relatedPosts = useMemo(() => {
    if (!post) return [];
    const sameHub = blogPosts.filter((p) => p.id !== post.id && getBlogHubCategory(p) === hubCategory);
    const withEnhancement = sameHub.filter((p) => Boolean(BLOG_ENHANCEMENTS[p.id]));
    const rest = sameHub.filter((p) => !BLOG_ENHANCEMENTS[p.id]);
    const pool = [...withEnhancement, ...rest];
    if (pool.length < 3) {
      const extras = blogPosts.filter((p) => p.id !== post.id && !pool.some((x) => x.id === p.id));
      return [...pool, ...extras].slice(0, 3);
    }
    return pool.slice(0, 3);
  }, [post, hubCategory]);

  if (!post) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center px-4 py-16 text-center bg-bg-primary">
        <SEO
          title="Article Not Found | LoveYouTools Blog"
          description="The requested blog guide could not be found."
          url="/blog"
          noindex
        />
        <span className="w-14 h-14 rounded-2xl bg-[#FFF4EC] text-accent flex items-center justify-center mb-4">
          <BookOpen className="w-7 h-7" />
        </span>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-text-primary mb-2">
          Article Not Found
        </h1>
        <p className="text-sm text-text-secondary max-w-md mb-6">
          This guide may have been moved or the link has a typo. Browse all available tutorials inside the LoveYouTools Blog.
        </p>
        <Link
          to="/blog"
          className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-gradient-to-r from-[#FB923C] via-[#F97316] to-[#EA580C] text-white text-sm font-bold shadow-md"
        >
          <span>Back to Blog Hub</span>
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    );
  }

  const publishedIso = normalizeIsoDate(post.date);
  const modifiedIso = enhancement?.updatedDate ? normalizeIsoDate(enhancement.updatedDate) : publishedIso;
  const displayUpdated = enhancement?.updatedDate || post.date;
  const seoTitle = enhancement?.seoTitle || `${post.title} | LoveYouTools Blog`;
  const seoDescription = enhancement?.seoDescription || post.excerpt;

  const handleArticleContentClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = (e.target as HTMLElement).closest('a');
    if (!target) return;
    const href = target.getAttribute('href');
    if (!href) return;
    if (href.startsWith('/') && !href.startsWith('//')) {
      e.preventDefault();
      navigate(href);
    }
  };

  const handleTocClick = (targetId: string) => {
    const el = document.getElementById(targetId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    setMobileTocOpen(false);
  };

  const handleCopyLink = async () => {
    const url = `https://loveyoutools.in/blog/${post.id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const schemaList: Record<string, unknown>[] = [
    {
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      headline: post.title,
      description: seoDescription,
      datePublished: publishedIso,
      dateModified: modifiedIso,
      articleSection: hubCategory,
      author: {
        '@type': 'Organization',
        name: post.author || 'LoveYouTools Editorial',
        url: 'https://loveyoutools.in',
      },
      publisher: {
        '@type': 'Organization',
        name: 'LoveYouTools',
        url: 'https://loveyoutools.in',
        logo: {
          '@type': 'ImageObject',
          url: 'https://loveyoutools.in/social-preview/og-image.png?v=2',
        },
      },
      image: {
        '@type': 'ImageObject',
        url: 'https://loveyoutools.in/social-preview/og-image.png?v=2',
        width: 1200,
        height: 630,
      },
      mainEntityOfPage: {
        '@type': 'WebPage',
        '@id': `https://loveyoutools.in/blog/${post.id}`,
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://loveyoutools.in/' },
        { '@type': 'ListItem', position: 2, name: 'Blog', item: 'https://loveyoutools.in/blog' },
        {
          '@type': 'ListItem',
          position: 3,
          name: post.title,
          item: `https://loveyoutools.in/blog/${post.id}`,
        },
      ],
    },
  ];

  // Emit FAQPage schema ONLY when visible FAQs are rendered on the page
  if (enhancement?.faqs?.length) {
    schemaList.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: enhancement.faqs.map((faq) => ({
        '@type': 'Question',
        name: faq.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: faq.answer,
        },
      })),
    });
  }

  return (
    <div className="min-h-screen bg-bg-primary">
      <SEO
        title={seoTitle}
        description={seoDescription}
        keywords={`${post.title}, ${hubCategory}, ${post.category}, LoveYouTools`}
        url={`/blog/${post.id}`}
        image="/social-preview/og-image.png?v=2"
        type="article"
        publishedTime={publishedIso}
        modifiedTime={modifiedIso}
        section={hubCategory}
        author={post.author}
        schema={schemaList}
      />

      {/* Editorial Article Header */}
      <header className="border-b border-border bg-gradient-to-b from-[#FFFBF7] via-[#FFF4EC]/70 to-bg-primary dark:from-[#161A2E] dark:via-[#221815]/50 dark:to-bg-primary">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-8 sm:pt-8 sm:pb-10">
          {/* Breadcrumbs */}
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-text-muted mb-5">
            <Link to="/" className="hover:text-accent-hover dark:hover:text-accent transition-colors">
              Home
            </Link>
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            <Link to="/blog" className="hover:text-accent-hover dark:hover:text-accent transition-colors">
              Blog
            </Link>
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="text-text-secondary truncate max-w-[180px] sm:max-w-none">{hubCategory}</span>
            <ChevronRight className="w-3.5 h-3.5 hidden sm:block" aria-hidden="true" />
            <span className="text-text-primary font-semibold hidden sm:inline truncate max-w-[260px]">
              {post.title}
            </span>
          </nav>

          <div className="max-w-4xl">
            {/* Badges */}
            <div className="flex flex-wrap items-center gap-2 mb-4">
              <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#FFF4EC] dark:bg-[#2E1D12] border border-accent/25 text-accent-hover dark:text-accent text-xs font-bold">
                {hubCategory}
              </span>
              {enhancement?.comparison && (
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-gradient-to-r from-[#FB923C] via-[#F97316] to-[#EA580C] text-white text-xs font-bold shadow-xs">
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  Interactive Before &amp; After
                </span>
              )}
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface border border-border text-text-secondary text-xs font-semibold">
                <Clock className="w-3 h-3 text-accent" aria-hidden="true" />
                {readingTime} min read
              </span>
            </div>

            <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-black text-text-primary tracking-tight leading-[1.14] mb-4">
              {post.title}
            </h1>

            <p className="text-base sm:text-lg text-text-secondary leading-relaxed mb-6 max-w-3xl">
              {post.excerpt}
            </p>

            {/* Author / Dates / Share Row */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-border/70">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm text-text-secondary font-medium">
                <span className="inline-flex items-center gap-1.5 text-text-primary font-bold">
                  <span className="w-7 h-7 rounded-full bg-[#FFF4EC] dark:bg-[#2E1D12] text-accent flex items-center justify-center">
                    <User className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                  {post.author}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                  Updated {displayUpdated}
                </span>
              </div>

              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-border bg-surface text-xs font-bold text-text-secondary hover:border-accent/50 hover:text-accent-hover transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    <span className="text-emerald-600">Link Copied</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                    <span>Share Guide</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content + Sticky Desktop Sidebar */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          {/* Article Column */}
          <article className="lg:col-span-8 min-w-0">
            {/* Hero Visual */}
            <div className="mb-7">
              {relatedTool ? (
                <BlogToolPreviewCard tool={relatedTool} title={post.title} />
              ) : (
                <div className="rounded-3xl overflow-hidden border border-border bg-surface shadow-lg aspect-[16/9]">
                  <img
                    src={heroImage}
                    alt={enhancement?.heroAlt || post.title}
                    width={960}
                    height={540}
                    fetchPriority="high"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}
            </div>

            {/* Honest Note / Callout */}
            {enhancement?.calloutNote && (
              <div className="mb-7 rounded-2xl border border-[#FDBA74]/60 bg-[#FFF8F2] dark:bg-[#2E1D12]/50 p-4 flex items-start gap-3 text-xs sm:text-sm text-text-secondary leading-relaxed">
                <Info className="w-4 h-4 text-accent-hover dark:text-accent shrink-0 mt-0.5" aria-hidden="true" />
                <span>{enhancement.calloutNote}</span>
              </div>
            )}

            {/* Mobile Collapsible Table of Contents */}
            {tocItems.length > 0 && (
              <div className="lg:hidden mb-7 rounded-2xl border border-border bg-surface overflow-hidden">
                <button
                  type="button"
                  aria-expanded={mobileTocOpen}
                  onClick={() => setMobileTocOpen((v) => !v)}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-2 text-sm font-extrabold text-text-primary cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <List className="w-4 h-4 text-accent" aria-hidden="true" />
                    Table of Contents
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-accent transition-transform ${mobileTocOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                {mobileTocOpen && (
                  <nav aria-label="Article table of contents" className="px-4 pb-4 pt-1 border-t border-border/60 space-y-1.5">
                    {tocItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleTocClick(item.id)}
                        className="block w-full text-left text-xs sm:text-sm text-text-secondary hover:text-accent-hover py-1 cursor-pointer"
                      >
                        {item.text}
                      </button>
                    ))}
                  </nav>
                )}
              </div>
            )}

            {/* Interactive Before & After Slider */}
            {enhancement?.comparison && (
              <section id="before-after-demo" className="scroll-mt-24">
                {renderComparison(enhancement.comparison)}
              </section>
            )}

            {/* Main Editorial Prose */}
            <div
              onClick={handleArticleContentClick}
              className="max-w-none text-text-secondary text-[15px] sm:text-base leading-[1.78]
                [&_h2]:text-2xl [&_h2]:sm:text-[26px] [&_h2]:font-extrabold [&_h2]:text-text-primary [&_h2]:tracking-tight [&_h2]:mt-9 [&_h2]:mb-3.5 [&_h2]:scroll-mt-24
                [&_h3]:text-lg [&_h3]:sm:text-xl [&_h3]:font-bold [&_h3]:text-text-primary [&_h3]:mt-6 [&_h3]:mb-2.5
                [&_p]:mb-4
                [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:mb-5 [&_ul]:space-y-2
                [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:mb-5 [&_ol]:space-y-2
                [&_li]:leading-relaxed
                [&_strong]:text-text-primary [&_strong]:font-bold
                [&_a]:text-accent-hover [&_a]:dark:text-accent [&_a]:font-semibold [&_a]:underline [&_a]:decoration-accent/40 [&_a]:underline-offset-2 hover:[&_a]:decoration-accent
                [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded-md [&_code]:bg-[#FFF4EC] [&_code]:dark:bg-[#2E1D12] [&_code]:text-accent-hover [&_code]:dark:text-accent [&_code]:text-[13px] [&_code]:font-semibold
                [&_blockquote]:border-l-4 [&_blockquote]:border-accent [&_blockquote]:bg-[#FFF8F2] [&_blockquote]:dark:bg-[#2E1D12]/40 [&_blockquote]:px-4 [&_blockquote]:py-3 [&_blockquote]:rounded-r-xl [&_blockquote]:my-5 [&_blockquote]:italic"
              dangerouslySetInnerHTML={{ __html: processedHtml }}
            />

            {/* Visual Step-by-Step Tutorial */}
            {enhancement?.steps && enhancement.steps.length > 0 && (
              <BlogStepTutorial steps={enhancement.steps} />
            )}

            {/* Recommended Tools */}
            <BlogToolCards
              toolIds={recommendedToolIds}
              heading={relatedTool ? 'Try This Tool & Related Utilities' : 'Recommended Free Tools'}
            />

            {/* Visible FAQ Accordion (matched with FAQPage JSON-LD) */}
            {enhancement?.faqs && enhancement.faqs.length > 0 && (
              <BlogFaqAccordion faqs={enhancement.faqs} />
            )}

            {/* Final CTA Banner */}
            <section className="my-10 rounded-3xl pb-gradient p-6 sm:p-9 text-white shadow-[0_14px_38px_rgba(249,115,22,0.28)] relative overflow-hidden">
              <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                <div className="max-w-xl">
                  <h2 className="text-2xl sm:text-3xl font-black tracking-tight leading-tight mb-2">
                    {relatedTool ? `Ready to Try ${relatedTool.n}?` : 'Ready to Save Time Online?'}
                  </h2>
                  <p className="text-sm sm:text-base text-white/90 leading-relaxed">
                    {relatedTool
                      ? relatedTool.d
                      : 'Explore 100+ fast, free browser tools for images, PDFs, text, developer workflows, and everyday forms.'}
                  </p>
                </div>
                <Link
                  to={relatedTool ? `/${relatedTool.id}` : '/'}
                  onPointerEnter={() => relatedTool && prefetchToolChunk(relatedTool.id, relatedTool.c)}
                  className="shrink-0 inline-flex items-center justify-center gap-2 h-12 px-7 rounded-2xl bg-white text-[#EA580C] hover:bg-[#FFF8F2] text-sm font-extrabold shadow-lg transition-all active:scale-95"
                >
                  <span>{relatedTool ? 'Launch Free Tool' : 'Explore All Tools'}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </div>
            </section>
          </article>

          {/* Sticky Desktop Sidebar */}
          <aside className="hidden lg:flex lg:col-span-4 flex-col gap-5 sticky top-24">
            {tocItems.length > 0 && (
              <nav
                aria-label="Table of contents"
                className="rounded-2xl border border-border bg-surface p-5 shadow-[0_6px_24px_rgba(17,20,58,0.03)]"
              >
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-accent-hover dark:text-accent mb-3.5">
                  <List className="w-4 h-4" aria-hidden="true" />
                  <span>On This Page</span>
                </div>
                <ul className="space-y-1.5 border-l-2 border-border pl-3.5">
                  {tocItems.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => handleTocClick(item.id)}
                        className="text-left text-[13px] font-medium text-text-secondary hover:text-accent-hover dark:hover:text-accent leading-snug py-0.5 transition-colors cursor-pointer"
                      >
                        {item.text}
                      </button>
                    </li>
                  ))}
                </ul>
              </nav>
            )}

            {relatedTool && (
              <div className="rounded-2xl border border-accent/25 bg-gradient-to-br from-[#FFF8F2] via-surface to-surface dark:from-[#2E1D12]/60 dark:via-surface dark:to-surface p-5 shadow-[0_8px_28px_rgba(249,115,22,0.08)]">
                <div className="flex items-center gap-3 mb-3">
                  <div
                    className="w-12 h-12 rounded-xl flex items-center justify-center text-2xl shrink-0 border border-black/5 shadow-xs"
                    style={{ backgroundColor: relatedTool.b || '#FFF4EC' }}
                    aria-hidden="true"
                  >
                    {relatedTool.i}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-accent-hover dark:text-accent">
                      Featured Tool
                    </div>
                    <h3 className="text-sm font-extrabold text-text-primary leading-snug truncate">
                      {relatedTool.n}
                    </h3>
                  </div>
                </div>
                <p className="text-xs text-text-secondary leading-relaxed mb-4">
                  {relatedTool.d}
                </p>
                <Link
                  to={`/${relatedTool.id}`}
                  onPointerEnter={() => prefetchToolChunk(relatedTool.id, relatedTool.c)}
                  className="w-full inline-flex items-center justify-center gap-1.5 h-10 rounded-xl bg-gradient-to-r from-[#FB923C] via-[#F97316] to-[#EA580C] text-white text-xs font-bold shadow-sm hover:shadow-md transition-all"
                >
                  <span>Open {relatedTool.n}</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            )}

            <Link
              to="/blog"
              className="rounded-2xl border border-border bg-surface p-4 hover:border-accent/40 transition-colors flex items-center justify-between gap-2 text-xs font-bold text-text-secondary hover:text-accent-hover"
            >
              <span>Browse All {blogPosts.length} Guides</span>
              <ArrowRight className="w-4 h-4 text-accent" aria-hidden="true" />
            </Link>
          </aside>
        </div>

        {/* Related Articles Grid */}
        {relatedPosts.length > 0 && (
          <section className="mt-12 pt-10 border-t border-border">
            <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-accent-hover dark:text-accent">
                  Keep Learning
                </span>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-text-primary tracking-tight">
                  Related Tutorials &amp; Guides
                </h2>
              </div>
              <Link
                to="/blog"
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-accent-hover dark:text-accent hover:underline"
              >
                <span>View All Guides</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
              {relatedPosts.map((rp) => {
                const rpEnh = BLOG_ENHANCEMENTS[rp.id];
                const rpImg = getPostHeroImage(rp);
                const rpCat = getBlogHubCategory(rp);
                const rpRead = estimateReadingTime(rp.content, rpEnh?.steps?.length || 0, rpEnh?.faqs?.length || 0);
                return (
                  <article
                    key={rp.id}
                    className="group rounded-2xl border border-border bg-surface overflow-hidden flex flex-col hover:border-accent/50 hover:-translate-y-0.5 hover:shadow-[0_12px_28px_rgba(249,115,22,0.1)] transition-all"
                  >
                    <Link to={`/blog/${rp.id}`} className="relative aspect-[16/9] block overflow-hidden bg-[#FFF4EC]">
                      <img
                        src={rpImg}
                        alt={rpEnh?.heroAlt || rp.title}
                        width={640}
                        height={360}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </Link>
                    <div className="p-4 sm:p-5 flex-1 flex flex-col">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-text-muted mb-2">
                        <span className="text-accent-hover dark:text-accent font-bold truncate">
                          {rpCat.replace(' Tutorials', '').replace(' Guides', '')}
                        </span>
                        <span className="shrink-0">{rpRead} min read</span>
                      </div>
                      <h3 className="text-base font-extrabold text-text-primary leading-snug line-clamp-2 mb-2 group-hover:text-accent-hover transition-colors">
                        <Link to={`/blog/${rp.id}`}>{rp.title}</Link>
                      </h3>
                      <p className="text-xs text-text-secondary line-clamp-2 mb-4 flex-1">
                        {rp.excerpt}
                      </p>
                      <Link
                        to={`/blog/${rp.id}`}
                        className="mt-auto inline-flex items-center gap-1.5 text-xs font-bold text-accent-hover dark:text-accent"
                      >
                        <span>Read Guide</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
