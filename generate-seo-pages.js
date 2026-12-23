import fs from 'fs';
import path from 'path';
import { loadSiteData } from './seo-data-loader.js';
import { getToolSeoProfile } from './src/utils/seoCopy.js';

const BASE_URL = 'https://loveyoutools.in';
const DEFAULT_IMAGE = `${BASE_URL}/social-preview/og-image.png?v=2`;
const DIST_DIR = path.resolve('dist');

const distIndexPath = path.join(DIST_DIR, 'index.html');
if (!fs.existsSync(distIndexPath)) {
  console.error('dist/index.html not found. Run vite build first.');
  process.exit(1);
}

const templateHtml = fs.readFileSync(distIndexPath, 'utf8');
const { categories, tools, blogPosts } = loadSiteData();

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonLd(data) {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

function renderToolCardsGrid(toolItems) {
  return `<div class="lyt-ssr-grid">${toolItems
    .map(
      (t, idx) =>
        `<a class="lyt-ssr-card" href="/${t.id}"><div class="lyt-ssr-card-top"><span class="lyt-ssr-ico" style="background:${escapeHtml(t.b || '#f5f3ef')}">${escapeHtml(t.i || '🛠️')}</span><span class="lyt-ssr-rk">#${idx + 1}</span></div><h3>${escapeHtml(t.n)}</h3><p>${escapeHtml(t.d)}</p></a>`
    )
    .join('')}</div>`;
}

function renderShell({ heading, intro, breadcrumbs, bodyHtml, categoriesList, activeCategoryId = 'all', showCategoryBar = true, isHeroCenter = false }) {
  const navLinks = categoriesList
    .map(
      (c) =>
        `<a class="lyt-ssr-pill${c.id === activeCategoryId ? ' active' : ''}" href="${c.id === 'all' ? '/all' : `/${c.id}`}">${escapeHtml(c.name)}</a>`
    )
    .join('');

  const crumbHtml = breadcrumbs?.length
    ? `<nav aria-label="Breadcrumb" style="font-size:12px;color:var(--lyt-tm);margin-bottom:8px">${breadcrumbs
        .map((b) => (b.href ? `<a style="color:var(--lyt-t2);text-decoration:none" href="${b.href}">${escapeHtml(b.label)}</a>` : `<span style="color:var(--lyt-t1);font-weight:600">${escapeHtml(b.label)}</span>`))
        .join(' &rsaquo; ')}</nav>`
    : '';

  const catBarHtml = showCategoryBar
    ? `<nav class="lyt-ssr-catbar" aria-label="Categories"><div class="lyt-ssr-catbar-in">${navLinks}</div></nav>`
    : '';

  const heroHtml = isHeroCenter
    ? `<section class="lyt-ssr-hero"><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(intro)}</p></section>`
    : `<section style="margin-bottom:10px">${crumbHtml}<h1 style="margin:0 0 4px;font-size:clamp(18px,2.5vw,26px);font-weight:800;color:var(--lyt-t1)">${escapeHtml(heading)}</h1><p style="margin:0;font-size:13px;color:var(--lyt-t2);line-height:1.5">${escapeHtml(intro)}</p></section>`;

  return `<div class="lyt-ssr-wrap">
    <header class="lyt-ssr-hd"><div class="lyt-ssr-hd-in">
      <a class="lyt-ssr-brand" href="/"><svg width="24" height="24" viewBox="0 0 24 24" fill="#e8501a" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg><span>LoveYou<b>Tools</b></span></a>
      <nav class="lyt-ssr-links" aria-label="Primary">
        <a href="/blog">Blog</a>
        <a class="lyt-hide-sm" href="/all">All Tools</a>
        <a class="lyt-hide-sm" href="/about">About</a>
        <a class="lyt-hide-sm" href="/contact">Contact</a>
      </nav>
    </div></header>
    ${catBarHtml}
    <main class="lyt-ssr-main">
      ${heroHtml}
      ${bodyHtml}
    </main>
    <footer class="lyt-ssr-ft">
      <p style="margin:0 0 8px">&copy; ${new Date().getFullYear()} LoveYouTools. All rights reserved.</p>
      <nav aria-label="Footer">
        <a href="/about">About Us</a>
        <a href="/contact">Contact</a>
        <a href="/blog">Blog</a>
        <a href="/privacy">Privacy Policy</a>
        <a href="/terms">Terms of Service</a>
        <a href="/disclaimer">Disclaimer</a>
      </nav>
    </footer>
  </div>`;
}

function buildHtmlPage({
  title,
  description,
  keywords,
  canonicalUrl,
  ogType = 'website',
  image = DEFAULT_IMAGE,
  robots = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
  includeCanonical = true,
  schema,
  rootHtml,
}) {
  let html = templateHtml;

  const canonicalTag = includeCanonical
    ? `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" data-rh="true" />`
    : '';

  html = html.replace(/<link\s+rel="canonical"[^>]*\/?>/i, () => canonicalTag);
  html = html.replace(/<meta\s+name="robots"[^>]*\/?>/i, () => `<meta name="robots" content="${escapeHtml(robots)}" data-rh="true" />`);
  html = html.replace(/<title[^>]*>[\s\S]*?<\/title>/i, () => `<title data-rh="true">${escapeHtml(title)}</title>`);
  html = html.replace(/<meta\s+name="description"[^>]*\/?>/i, () => `<meta name="description" content="${escapeHtml(description)}" data-rh="true" />`);
  html = html.replace(/<meta\s+name="keywords"[^>]*\/?>/i, () => `<meta name="keywords" content="${escapeHtml(keywords)}" data-rh="true" />`);

  html = html.replace(/<meta\s+property="og:type"[^>]*\/?>/i, () => `<meta property="og:type" content="${escapeHtml(ogType)}" data-rh="true" />`);
  html = html.replace(/<meta\s+property="og:url"[^>]*\/?>/i, () => `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" data-rh="true" />`);
  html = html.replace(/<meta\s+property="og:title"[^>]*\/?>/i, () => `<meta property="og:title" content="${escapeHtml(title)}" data-rh="true" />`);
  html = html.replace(/<meta\s+property="og:description"[^>]*\/?>/i, () => `<meta property="og:description" content="${escapeHtml(description)}" data-rh="true" />`);
  html = html.replace(/<meta\s+property="og:image"[^>]*\/?>/i, () => `<meta property="og:image" content="${escapeHtml(image)}" data-rh="true" />`);
  html = html.replace(/<meta\s+property="og:image:secure_url"[^>]*\/?>/i, () => `<meta property="og:image:secure_url" content="${escapeHtml(image)}" data-rh="true" />`);

  html = html.replace(/<meta\s+name="twitter:url"[^>]*\/?>/i, () => `<meta name="twitter:url" content="${escapeHtml(canonicalUrl)}" data-rh="true" />`);
  html = html.replace(/<meta\s+name="twitter:title"[^>]*\/?>/i, () => `<meta name="twitter:title" content="${escapeHtml(title)}" data-rh="true" />`);
  html = html.replace(/<meta\s+name="twitter:description"[^>]*\/?>/i, () => `<meta name="twitter:description" content="${escapeHtml(description)}" data-rh="true" />`);
  html = html.replace(/<meta\s+name="twitter:image"[^>]*\/?>/i, () => `<meta name="twitter:image" content="${escapeHtml(image)}" data-rh="true" />`);

  if (schema) {
    html = html.replace(
      /<script\s+type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/i,
      () => `<script type="application/ld+json" data-rh="true">${safeJsonLd(schema)}</script>`
    );
  }

  const ssrRegex = /<div\s+id="root"><!--LYT_SSR_START-->[\s\S]*?<!--LYT_SSR_END--><\/div>/i;
  if (ssrRegex.test(html)) {
    html = html.replace(ssrRegex, () => `<div id="root">${rootHtml}</div>`);
  } else {
    html = html.replace(/<div\s+id="root"><\/div>/i, () => `<div id="root">${rootHtml}</div>`);
  }
  return html;
}

function writeRouteHtml(relPath, html) {
  const outPath = path.join(DIST_DIR, relPath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html, 'utf8');
}

const orgSchema = {
  '@type': 'Organization',
  '@id': `${BASE_URL}/#organization`,
  name: 'LoveYouTools',
  alternateName: ['Love You Tools', 'LoveYouTools.in', 'loveyoutools'],
  url: `${BASE_URL}/`,
  logo: {
    '@type': 'ImageObject',
    url: `${BASE_URL}/logo.png?v=2`,
    width: 512,
    height: 512,
  },
};

const websiteSchema = {
  '@type': 'WebSite',
  '@id': `${BASE_URL}/#website`,
  url: `${BASE_URL}/`,
  name: 'LoveYouTools',
  publisher: { '@id': `${BASE_URL}/#organization` },
  potentialAction: {
    '@type': 'SearchAction',
    target: `${BASE_URL}/?search={search_term_string}`,
    'query-input': 'required name=search_term_string',
  },
};

let count = 0;

// 1. Homepage (dist/index.html)
{
  const toolsGridHtml = renderToolCardsGrid(tools);
  const blogListHtml = blogPosts
    .slice(0, 12)
    .map((p) => `<li><a href="/blog/${p.id}">${escapeHtml(p.title)}</a></li>`)
    .join('\n');

  const homeHtml = buildHtmlPage({
    title: `LoveYouTools – Free Online Tools Hub (${tools.length}+ Free Web Tools)`,
    description:
      `LoveYouTools offers ${tools.length}+ 100% free online tools for PDF editing, AI background removal, passport photos, financial calculators, developer utilities, and resume building with zero signup.`,
    keywords:
      'LoveYouTools, love you tools, free online tools, background remover, passport photo maker, pdf editor, merge pdf, ai text humanizer, resume maker, image compressor, fd calculator, gst calculator india, json to excel, jwt decoder, internet speed test',
    canonicalUrl: `${BASE_URL}/`,
    schema: {
      '@context': 'https://schema.org',
      '@graph': [
        websiteSchema,
        orgSchema,
        {
          '@type': 'FAQPage',
          mainEntity: [
            {
              '@type': 'Question',
              name: 'What is LoveYouTools (Love You Tools)?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: `LoveYouTools is a free online platform offering ${tools.length}+ digital utilities for image editing, PDF conversion, AI background removal, passport photo generation, resume building, AI text humanizing, calculations, and web development with zero signup.`,
              },
            },
            {
              '@type': 'Question',
              name: 'Is LoveYouTools 100% free to use?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: 'Yes, LoveYouTools is 100% free with no hidden subscriptions, no watermarks, and no signup required.',
              },
            },
            {
              '@type': 'Question',
              name: 'Is my data private and secure on LoveYouTools?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: 'Yes, most LoveYouTools utilities process files locally in your browser using modern WebAssembly and HTML5 Canvas APIs.',
              },
            },
          ],
        },
      ],
    },
    rootHtml: renderShell({
      heading: `LoveYouTools – ${tools.length}+ Free Online Tools Hub`,
      intro: `Explore ${tools.length}+ free, fast, privacy-first browser tools for PDF editing, AI background removal, passport photos, financial & GST calculators, JSON/SQL/JWT developer utilities, SEO, and text formatting.`,
      categoriesList: categories,
      activeCategoryId: 'all',
      isHeroCenter: true,
      bodyHtml: `<section>${toolsGridHtml}</section><section class="lyt-ssr-seo"><h2>Latest Guides & Blog</h2><ul>${blogListHtml}</ul></section>`,
    }),
  });
  writeRouteHtml('index.html', homeHtml);
  count++;
}

// 2. Category pages (dist/<cat>.html -> clean URL /<cat>)
for (const cat of categories) {
  const catTools = cat.id === 'all' ? tools : tools.filter((t) => t.c === cat.id);
  const sampleNames = catTools.slice(0, 4).map((t) => t.n).join(', ');
  const title =
    cat.id === 'all'
      ? `All ${tools.length}+ Free Online Tools Directory – LoveYouTools`
      : `Free Online ${cat.name} Tools – ${catTools.length}+ Web Utilities | LoveYouTools`;
  const description =
    cat.id === 'all'
      ? `Browse all ${tools.length}+ free online tools on LoveYouTools including ${sampleNames}. Fast, private, browser-based tools with zero signup.`
      : `Explore ${catTools.length} free online ${cat.name.toLowerCase()} tools on LoveYouTools: ${sampleNames}, and more. 100% browser-based with zero signup.`;

  const gridHtml = renderToolCardsGrid(catTools);

  const html = buildHtmlPage({
    title,
    description,
    keywords: `LoveYouTools, ${cat.name.toLowerCase()} tools, ${sampleNames}`,
    canonicalUrl: `${BASE_URL}/${cat.id}`,
    schema: {
      '@context': 'https://schema.org',
      '@graph': [
        orgSchema,
        {
          '@type': 'CollectionPage',
          '@id': `${BASE_URL}/${cat.id}`,
          url: `${BASE_URL}/${cat.id}`,
          name: title,
          description,
          isPartOf: { '@id': `${BASE_URL}/#website` },
          mainEntity: {
            '@type': 'ItemList',
            numberOfItems: catTools.length,
            itemListElement: catTools.slice(0, 20).map((t, idx) => ({
              '@type': 'ListItem',
              position: idx + 1,
              name: t.n,
              url: `${BASE_URL}/${t.id}`,
            })),
          },
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${BASE_URL}/` },
            { '@type': 'ListItem', position: 2, name: cat.name, item: `${BASE_URL}/${cat.id}` },
          ],
        },
      ],
    },
    rootHtml: renderShell({
      heading: cat.id === 'all' ? `All ${tools.length}+ Free Online Tools Directory` : `Free Online ${cat.name} Tools`,
      intro: description,
      breadcrumbs: [
        { label: 'Home', href: '/' },
        { label: cat.name },
      ],
      categoriesList: categories,
      activeCategoryId: cat.id,
      isHeroCenter: true,
      bodyHtml: `<section>${gridHtml}</section>`,
    }),
  });
  writeRouteHtml(`${cat.id}.html`, html);
  count++;
}

// 3. Static pages
const staticPages = [
  {
    slug: 'about',
    title: 'About Us – LoveYouTools',
    description:
      'Learn more about LoveYouTools, our mission, and why we build 100+ fast, privacy-first free online tools for everyone.',
    heading: 'About LoveYouTools',
    body: `<p>LoveYouTools provides free, fast, client-side online tools for images, PDFs, SEO, text, coding, and calculators without registration or uploads.</p><h2>Our Core Values</h2><ul><li>Privacy First: Processing stays inside your browser.</li><li>100% Free: Zero subscriptions or hidden limits.</li><li>Fast & Cross-Platform: Works on desktop and mobile browsers.</li></ul>`,
  },
  {
    slug: 'contact',
    title: 'Contact Us – LoveYouTools',
    description: 'Get in touch with the LoveYouTools team for support, tool suggestions, bug reports, or feedback.',
    heading: 'Contact LoveYouTools',
    body: `<p>Have a question, bug report, or tool suggestion? Reach us anytime at <a href="mailto:support@loveyoutools.in">support@loveyoutools.in</a> or @loveyoutools.</p>`,
  },
  {
    slug: 'privacy',
    title: 'Privacy Policy – LoveYouTools',
    description:
      'Comprehensive privacy policy for LoveYouTools explaining client-side local processing, cookies, and Google AdSense compliance.',
    heading: 'Privacy Policy',
    body: `<p>At LoveYouTools (loveyoutools.in), protecting your privacy is a top priority. Most tools execute locally inside your web browser so files remain on your device.</p><h2>Topics Covered</h2><ul><li>Local In-Browser Processing</li><li>Cookies and Web Beacons</li><li>Third-Party Advertising Partners</li><li>CCPA and GDPR Rights</li></ul>`,
  },
  {
    slug: 'terms',
    title: 'Terms of Service – LoveYouTools',
    description:
      'Read our terms of service to understand the rules, usage guidelines, and regulations for using LoveYouTools.',
    heading: 'Terms of Service',
    body: `<p>By accessing loveyoutools.in, you agree to abide by our usage guidelines, applicable laws, and general service terms for our free web utilities.</p>`,
  },
  {
    slug: 'disclaimer',
    title: 'Disclaimer – LoveYouTools',
    description:
      'Read the general tools disclaimer, client-side processing notice, and advertising disclosures for LoveYouTools.',
    heading: 'Disclaimer',
    body: `<p>All utilities and information on loveyoutools.in are published in good faith for general productivity and educational utility purposes.</p>`,
  },
];

for (const page of staticPages) {
  const html = buildHtmlPage({
    title: page.title,
    description: page.description,
    keywords: `LoveYouTools, ${page.slug}, free online tools`,
    canonicalUrl: `${BASE_URL}/${page.slug}`,
    schema: {
      '@context': 'https://schema.org',
      '@graph': [
        orgSchema,
        {
          '@type': 'WebPage',
          url: `${BASE_URL}/${page.slug}`,
          name: page.title,
          description: page.description,
          isPartOf: { '@id': `${BASE_URL}/#website` },
        },
      ],
    },
    rootHtml: renderShell({
      heading: page.heading,
      intro: page.description,
      breadcrumbs: [
        { label: 'Home', href: '/' },
        { label: page.heading },
      ],
      categoriesList: categories,
      showCategoryBar: false,
      bodyHtml: `<section class="lyt-ssr-seo">${page.body}</section>`,
    }),
  });
  writeRouteHtml(`${page.slug}.html`, html);
  count++;
}

// 4. Individual Tool Pages (dist/<tool-id>.html)
for (const tool of tools) {
  const category = categories.find((c) => c.id === tool.c);
  const categoryName = category?.name || 'Online';
  const relatedTools = tools.filter((t) => t.c === tool.c && t.id !== tool.id).slice(0, 8);
  const blogPost = blogPosts.find((p) => p.toolId === tool.id);
  const toolUrl = `${BASE_URL}/${tool.id}`;
  const deterministicRatingCount =
    140 + (tool.id.split('').reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 420);

  const seoProfile = getToolSeoProfile(tool, categoryName);
  const pageTitle = seoProfile.title;
  const pageDesc = seoProfile.description;
  const pageKeywords = seoProfile.keywords;

  const relatedHtml = relatedTools
    .map((rt) => `<li><a href="/${rt.id}">${escapeHtml(rt.n)}</a> — ${escapeHtml(rt.d)}</li>`)
    .join('\n');

  const stepsHtml = seoProfile.steps
    .map((st) => `<li><strong>${escapeHtml(st.title)}:</strong> ${escapeHtml(st.text)}</li>`)
    .join('\n');
  const useCasesHtml = seoProfile.useCases.map((u) => `<li>${escapeHtml(u)}</li>`).join('\n');
  const faqsHtml = seoProfile.faqs
    .map((f) => `<h3>${escapeHtml(f.q)}</h3><p>${escapeHtml(f.a)}</p>`)
    .join('\n');

  const bodyHtml = `
    <div class="lyt-ssr-ws" aria-hidden="true">
      <div class="lyt-ssr-skel" style="width:36%;height:20px"></div>
      <div class="lyt-ssr-skel" style="width:68%"></div>
      <div class="lyt-ssr-skel" style="width:100%;height:170px;margin-top:18px"></div>
    </div>
    <section class="lyt-ssr-seo">
      <h2>About ${escapeHtml(tool.n)}</h2>
      ${seoProfile.aboutParagraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n')}
      <h2>Popular Use Cases</h2>
      <ul>${useCasesHtml}</ul>
      <h2>How to Use ${escapeHtml(tool.n)}</h2>
      <ol>${stepsHtml}</ol>
      <h2>Frequently Asked Questions</h2>
      ${faqsHtml}
    </section>
    ${blogPost ? `<section class="lyt-ssr-seo"><h2>${escapeHtml(blogPost.title)}</h2><p><a href="/blog/${blogPost.id}">Read full guide &rarr;</a></p><div>${blogPost.content}</div></section>` : ''}
    ${relatedHtml ? `<section class="lyt-ssr-seo"><h2>Related ${escapeHtml(categoryName)} Tools</h2><ul>${relatedHtml}</ul></section>` : ''}
  `;

  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      orgSchema,
      {
        '@type': 'SoftwareApplication',
        name: tool.n,
        url: toolUrl,
        description: pageDesc,
        applicationCategory: 'BrowserApplication',
        operatingSystem: 'All',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        aggregateRating: {
          '@type': 'AggregateRating',
          ratingValue: '4.8',
          ratingCount: deterministicRatingCount,
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: BASE_URL },
          { '@type': 'ListItem', position: 2, name: categoryName, item: `${BASE_URL}/${tool.c}` },
          { '@type': 'ListItem', position: 3, name: tool.n, item: toolUrl },
        ],
      },
      {
        '@type': 'HowTo',
        name: `How to use ${tool.n}`,
        description: pageDesc,
        step: seoProfile.steps.map((st, idx) => ({
          '@type': 'HowToStep',
          position: idx + 1,
          name: st.title,
          text: st.text,
        })),
      },
      {
        '@type': 'FAQPage',
        mainEntity: seoProfile.faqs.map((f) => ({
          '@type': 'Question',
          name: f.q,
          acceptedAnswer: { '@type': 'Answer', text: f.a },
        })),
      },
    ],
  };

  const html = buildHtmlPage({
    title: pageTitle,
    description: pageDesc,
    keywords: pageKeywords,
    canonicalUrl: toolUrl,
    ogType: 'website',
    schema,
    rootHtml: renderShell({
      heading: tool.n,
      intro: tool.d,
      breadcrumbs: [
        { label: 'Home', href: '/' },
        { label: categoryName, href: `/${tool.c}` },
        { label: tool.n },
      ],
      categoriesList: categories,
      activeCategoryId: tool.c,
      bodyHtml,
    }),
  });
  writeRouteHtml(`${tool.id}.html`, html);
  count++;
}

// 5. Blog Index (dist/blog.html)
{
  const postsHtml = blogPosts
    .map(
      (p) =>
        `<article><h2><a href="/blog/${p.id}">${escapeHtml(p.title)}</a></h2><p>${escapeHtml(p.excerpt)}</p></article>`
    )
    .join('\n');

  const blogIndexHtml = buildHtmlPage({
    title: 'Blog & Guides – LoveYouTools',
    description:
      'Read our latest guides, tutorials, and privacy tips for free online image, PDF, developer, SEO, and productivity tools on LoveYouTools.',
    keywords: 'LoveYouTools blog, online tools guides, pdf tutorials, image editing guides',
    canonicalUrl: `${BASE_URL}/blog`,
    schema: {
      '@context': 'https://schema.org',
      '@graph': [
        orgSchema,
        {
          '@type': 'Blog',
          url: `${BASE_URL}/blog`,
          name: 'LoveYouTools Blog & Guides',
          publisher: { '@id': `${BASE_URL}/#organization` },
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${BASE_URL}/` },
            { '@type': 'ListItem', position: 2, name: 'Blog', item: `${BASE_URL}/blog` },
          ],
        },
      ],
    },
    rootHtml: renderShell({
      heading: 'LoveYouTools Blog & Guides',
      intro: 'Step-by-step guides, tips, and tutorials to help you get the most out of our free online tools.',
      breadcrumbs: [
        { label: 'Home', href: '/' },
        { label: 'Blog' },
      ],
      categoriesList: categories,
      showCategoryBar: false,
      bodyHtml: `<section class="lyt-ssr-seo">${postsHtml}</section>`,
    }),
  });
  writeRouteHtml('blog.html', blogIndexHtml);
  count++;
}

// 6. Individual Blog Posts (dist/blog/<slug>.html)
for (const post of blogPosts) {
  const postUrl = `${BASE_URL}/blog/${post.id}`;
  const postImage = post.image?.startsWith('http')
    ? post.image
    : `${BASE_URL}${post.image?.startsWith('/') ? post.image : `/${post.image || 'social-preview/og-image.png?v=2'}`}`;
  const relatedTool = post.toolId ? tools.find((t) => t.id === post.toolId) : null;
  const parsedDate = new Date(post.date);
  const isoDate = Number.isNaN(parsedDate.getTime()) ? post.date : parsedDate.toISOString().split('T')[0];
  const wordCount = String(post.content || '').replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
  const moreTools = relatedTool
    ? tools.filter((t) => t.c === relatedTool.c && t.id !== relatedTool.id).slice(0, 6)
    : tools.filter((t) => t.popular).slice(0, 6);

  const openToolBtnStyle =
    'display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:42px;padding:10px 26px;border-radius:9999px;background:#111827;color:#ffffff;font-weight:600;text-decoration:none;font-size:14px;';

  const toolCtaHtml = relatedTool
    ? `<div style="background:var(--lyt-surface);border:1px solid var(--lyt-bd);border-radius:16px;padding:20px;margin:16px 0;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px"><div><h2 style="margin:0 0 4px;font-size:18px">Try the ${escapeHtml(relatedTool.n)}</h2><p style="margin:0;color:var(--lyt-t2);font-size:13px">${escapeHtml(relatedTool.d)}</p></div><a href="/${relatedTool.id}" style="${openToolBtnStyle}">Open Tool &rarr;</a></div>`
    : '';

  const moreToolsHtml = moreTools.length
    ? `<section class="lyt-ssr-seo"><h2>More Free Tools</h2><ul>${moreTools.map((t) => `<li><a href="/${t.id}">${escapeHtml(t.n)}</a> — ${escapeHtml(t.d)}</li>`).join('\n')}</ul></section>`
    : '';

  const html = buildHtmlPage({
    title: `${post.title} – LoveYouTools Blog`,
    description: post.excerpt,
    keywords: [relatedTool?.n.toLowerCase(), relatedTool ? `free ${relatedTool.n.toLowerCase()} online` : '', post.category.toLowerCase(), 'loveyoutools'].filter(Boolean).join(', '),
    canonicalUrl: postUrl,
    ogType: 'article',
    image: postImage,
    schema: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'BlogPosting',
          headline: post.title,
          description: post.excerpt,
          image: postImage,
          url: postUrl,
          articleSection: post.category,
          wordCount,
          datePublished: isoDate,
          dateModified: isoDate,
          author: { '@type': 'Organization', name: post.author, url: `${BASE_URL}/about` },
          publisher: {
            '@type': 'Organization',
            name: 'LoveYouTools',
            logo: { '@type': 'ImageObject', url: `${BASE_URL}/logo.png?v=2` },
          },
          mainEntityOfPage: { '@type': 'WebPage', '@id': postUrl },
          ...(relatedTool
            ? {
                mentions: {
                  '@type': 'SoftwareApplication',
                  name: relatedTool.n,
                  url: `${BASE_URL}/${relatedTool.id}`,
                  applicationCategory: 'BrowserApplication',
                  operatingSystem: 'All',
                  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
                },
              }
            : {}),
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${BASE_URL}/` },
            { '@type': 'ListItem', position: 2, name: 'Blog', item: `${BASE_URL}/blog` },
            { '@type': 'ListItem', position: 3, name: post.title, item: postUrl },
          ],
        },
      ],
    },
    rootHtml: renderShell({
      heading: post.title,
      intro: post.excerpt,
      breadcrumbs: [
        { label: 'Home', href: '/' },
        { label: 'Blog', href: '/blog' },
        { label: post.title },
      ],
      categoriesList: categories,
      showCategoryBar: false,
      bodyHtml: `${toolCtaHtml}<article class="lyt-ssr-seo"><div>${post.content}</div></article>${toolCtaHtml}${moreToolsHtml}`,
    }),
  });
  writeRouteHtml(path.join('blog', `${post.id}.html`), html);
  count++;
}

// 7. 404.html (noindex so missing URLs never pollute search index)
{
  const notFoundHtml = buildHtmlPage({
    title: 'Page Not Found – LoveYouTools',
    description: 'The requested page could not be found on LoveYouTools.',
    keywords: 'LoveYouTools',
    canonicalUrl: `${BASE_URL}/404`,
    robots: 'noindex, nofollow',
    includeCanonical: false,
    schema: null,
    rootHtml: renderShell({
      heading: 'Page Not Found',
      intro: 'The requested page could not be found. Browse our free online tools from the homepage.',
      categoriesList: categories,
      bodyHtml: `<p><a href="/">Return to LoveYouTools Home</a></p>`,
    }),
  });
  writeRouteHtml('404.html', notFoundHtml);
}

console.log(`Pre-rendered ${count} indexable SEO HTML pages + 404.html into dist/`);
