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

const distAssetsDir = path.join(DIST_DIR, 'assets');
let builtHeroAsset = '';
if (fs.existsSync(distAssetsDir)) {
  const heroFile = fs
    .readdirSync(distAssetsDir)
    .find((f) => /^hero_laptop_orange.*\.webp$/i.test(f));
  if (heroFile) builtHeroAsset = `/assets/${heroFile}`;
}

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

const BRAND_LOGO_SVG = `<svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="lyt-ssr-g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#FB923C"/><stop offset="100%" stop-color="#EA580C"/></linearGradient></defs><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" fill="url(#lyt-ssr-g)" stroke="url(#lyt-ssr-g)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><g transform="scale(0.55) translate(9.5, 9.5)"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;

function renderToolCardsGrid(toolItems) {
  return `<div class="lyt-ssr-grid">${toolItems
    .map(
      (t) =>
        `<a class="lyt-ssr-card" href="/${t.id}"><div><span class="lyt-ssr-ico" aria-hidden="true">${escapeHtml(t.i || '🛠️')}</span><h3>${escapeHtml(t.n)}</h3><p>${escapeHtml(t.d)}</p></div><span class="lyt-ssr-open">Open tool &rarr;</span></a>`
    )
    .join('')}</div>`;
}

function renderShell({
  heading,
  intro,
  breadcrumbs,
  bodyHtml,
  activeCategoryId = 'all',
  isHomeHero = false,
}) {
  const crumbHtml = breadcrumbs?.length
    ? `<nav aria-label="Breadcrumb" style="font-size:12px;color:var(--lyt-tm);margin-bottom:8px">${breadcrumbs
        .map((b) =>
          b.href
            ? `<a style="color:var(--lyt-t2);text-decoration:none" href="${b.href}">${escapeHtml(b.label)}</a>`
            : `<span style="color:var(--lyt-t1);font-weight:600">${escapeHtml(b.label)}</span>`
        )
        .join(' &rsaquo; ')}</nav>`
    : '';

  const navLinkClass = (id) => (activeCategoryId === id ? ' class="active"' : '');

  const heroArtHtml = builtHeroAsset
    ? `<div class="lyt-ssr-art-box" style="background:none"><img class="lyt-ssr-art-img" src="${builtHeroAsset}" alt="Laptop illustration surrounded by floating PDF, image, QR code, and developer icons" fetchpriority="high" decoding="async" /></div>`
    : `<div class="lyt-ssr-art-box"></div>`;

  const mainHtml = isHomeHero
    ? `<section class="lyt-ssr-hero-band"><div class="lyt-ssr-hero-in"><div class="lyt-ssr-hero-copy"><h1>Free Online Tools,<br /><span>Made Simple</span></h1><p>Fast, easy and secure tools for everyday tasks.</p><div class="lyt-ssr-search" aria-hidden="true"><span class="lyt-ssr-search-txt">Search PDF, image, QR, JSON...</span><span class="lyt-ssr-search-btn">Search</span></div><div class="lyt-ssr-meta"><b>100+ Tools</b><span class="lyt-ssr-sep">|</span><span>Free to Use</span><span class="lyt-ssr-sep">|</span><span>No Sign-Up</span><span class="lyt-ssr-sep">|</span><span>Works Everywhere</span></div></div><div class="lyt-ssr-art" aria-hidden="true">${heroArtHtml}</div></div></section>${bodyHtml}`
    : `<main class="lyt-ssr-main"><section style="margin-bottom:14px">${crumbHtml}<h1 style="margin:0 0 6px;font-size:clamp(22px,2.8vw,30px);font-weight:800;letter-spacing:-0.02em;color:var(--lyt-t1)">${escapeHtml(heading)}</h1><p style="margin:0;font-size:14px;color:var(--lyt-t2);line-height:1.55;max-width:48rem">${escapeHtml(intro)}</p></section>${bodyHtml}</main>`;

  return `<div class="lyt-ssr-wrap">
    <div class="lyt-ssr-bar"><div class="lyt-ssr-bar-in">100+ Free Online Tools &middot; Fast, Private &amp; No Sign-Up Required</div></div>
    <header class="lyt-ssr-hd"><div class="lyt-ssr-hd-in">
      <div class="lyt-ssr-left">
        <span class="lyt-ssr-burger" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg></span>
        <a class="lyt-ssr-brand" href="/">${BRAND_LOGO_SVG}<span>LoveYou<b>Tools</b></span></a>
      </div>
      <nav class="lyt-ssr-nav" aria-label="Primary">
        <a href="/"${isHomeHero ? ' class="active"' : ''}>Home</a>
        <a href="/image"${navLinkClass('image')}>Image Tools</a>
        <a href="/pdf"${navLinkClass('pdf')}>PDF Tools</a>
        <a href="/text"${navLinkClass('text')}>Text Tools</a>
        <a href="/developer"${navLinkClass('developer')}>Developer Tools</a>
        <a href="/all">More</a>
      </nav>
      <div class="lyt-ssr-right" aria-hidden="true">
        <span class="lyt-ssr-icbtn"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg></span>
        <span class="lyt-ssr-icbtn"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg></span>
        <span class="lyt-ssr-icbtn"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg></span>
      </div>
    </div></header>
    ${mainHtml}
    <footer class="lyt-ssr-ft">
      <div class="lyt-ssr-ft-in">
        <div>
          <a class="lyt-ssr-brand" href="/">${BRAND_LOGO_SVG}<span>LoveYou<b>Tools</b></span></a>
          <p style="margin:10px 0 0;max-width:24rem;line-height:1.6">Fast, easy and secure online tools for images, PDFs, text, developer workflows, and everyday calculations — directly in your browser.</p>
        </div>
        <div class="lyt-ssr-ft-cols">
          <div><h4>Categories</h4><ul><li><a href="/image">Image Tools</a></li><li><a href="/pdf">PDF Tools</a></li><li><a href="/text">Text Tools</a></li><li><a href="/developer">Developer Tools</a></li></ul></div>
          <div><h4>Company</h4><ul><li><a href="/about">About Us</a></li><li><a href="/contact">Contact Us</a></li><li><a href="/blog">Blog &amp; Guides</a></li><li><a href="/all">All Tools</a></li></ul></div>
          <div><h4>Legal</h4><ul><li><a href="/privacy">Privacy Policy</a></li><li><a href="/terms">Terms of Service</a></li><li><a href="/disclaimer">Disclaimer</a></li></ul></div>
        </div>
      </div>
      <div class="lyt-ssr-ft-btm">&copy; ${new Date().getFullYear()} LoveYouTools.in &middot; All rights reserved.</div>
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

  if (builtHeroAsset && canonicalUrl === `${BASE_URL}/`) {
    html = html.replace(
      /<\/head>/i,
      () => `  <link rel="preload" as="image" href="${builtHeroAsset}" fetchpriority="high" />\n  </head>`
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
    target: `${BASE_URL}/all?search={search_term_string}`,
    'query-input': 'required name=search_term_string',
  },
};

let count = 0;

// 1. Homepage (dist/index.html)
{
  const popularIds = [
    'image-compressor',
    'pdf-to-jpg',
    'jpg-to-pdf',
    'qr-code-generator',
    'word-counter',
    'password-generator',
    'json-formatter-validator',
  ];
  const popularItems = popularIds
    .map((id) => tools.find((t) => t.id === id))
    .filter(Boolean);
  const popularGridHtml = `<div class="lyt-ssr-grid">${popularItems
    .map(
      (t) =>
        `<a class="lyt-ssr-card" href="/${t.id}"><div><span class="lyt-ssr-ico" aria-hidden="true">${escapeHtml(t.i || '🛠️')}</span><h3>${escapeHtml(t.n)}</h3><p>${escapeHtml(t.d)}</p></div><span class="lyt-ssr-open">Open tool &rarr;</span></a>`
    )
    .join('')}<a class="lyt-ssr-card" href="/all" style="background:var(--lyt-ac-soft);border-color:rgba(249,115,22,0.28)"><div><span class="lyt-ssr-ico" style="background:var(--lyt-grad);color:#fff" aria-hidden="true">&#x25A6;</span><h3>Explore All ${tools.length}+ Tools</h3><p>Browse calculators, print studios, converters &amp; developer helpers.</p></div><span class="lyt-ssr-open">Browse directory &rarr;</span></a></div>`;
  const toolsGridHtml = renderToolCardsGrid(tools);
  const blogListHtml = blogPosts
    .slice(0, 12)
    .map((p) => `<li><a href="/blog/${p.id}">${escapeHtml(p.title)}</a></li>`)
    .join('\n');

  const homeHtml = buildHtmlPage({
    title: 'Free Online PDF, Image, AI & Calculator Tools | LoveYouTools',
    description:
      'Make everyday tasks easier with free online tools to edit images, convert PDFs, create documents, and calculate finance and health metrics.',
    keywords:
      'LoveYouTools, free online tools, pdf tools, image tools, ai tools, calculator tools, jpg to pdf, merge pdf, compress pdf, passport photo maker, background remover, gst calculator',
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
              name: 'Are all tools on LoveYouTools free to use?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: 'Yes. Every PDF, image, document, calculator, developer, and writing tool on LoveYouTools is free to use in your web browser without creating an account.',
              },
            },
            {
              '@type': 'Question',
              name: 'Are my files uploaded to a server?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: 'Most LoveYouTools utilities process your images, PDFs, Word documents, and text locally inside your browser using JavaScript and WebAssembly.',
              },
            },
            {
              '@type': 'Question',
              name: 'Do I need to install software or sign up?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: 'No installation or signup is required. Open any tool on desktop, tablet, or smartphone and download the result right away.',
              },
            },
          ],
        },
      ],
    },
    rootHtml: renderShell({
      heading: 'Free Online Tools, Made Simple',
      intro: 'Fast, easy and secure tools for everyday tasks.',
      activeCategoryId: 'all',
      isHomeHero: true,
      bodyHtml: `<section class="lyt-ssr-sec"><div class="lyt-ssr-sec-hd"><div><h2>Popular Tools</h2><p>Most-used online converters, editors, and everyday generators.</p></div></div>${popularGridHtml}</section><section class="lyt-ssr-sec" style="padding-bottom:36px"><div class="lyt-ssr-sec-hd"><div><h2>All Free Online Tools</h2><p>Browse all ${tools.length} browser-based utilities.</p></div></div>${toolsGridHtml}<section class="lyt-ssr-seo"><h2>Latest Helpful Articles</h2><ul>${blogListHtml}</ul></section></section>`,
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
    body: `<p>LoveYouTools provides free, browser-based online tools for PDFs, images, documents, SEO, text, coding, and calculators without registration.</p><h2>Our Core Values</h2><ul><li>Browser-First Processing: Most tools run locally in your browser.</li><li>Free &amp; Accessible: No subscriptions or forced accounts.</li><li>Cross-Platform: Works on desktop and mobile browsers.</li></ul>`,
  },
  {
    slug: 'contact',
    title: 'Contact Us | LoveYouTools',
    description: 'Get in touch with LoveYouTools for support, tool suggestions, bug reports, or general feedback.',
    heading: 'Contact LoveYouTools',
    body: `<p>Have a question, bug report, or tool suggestion? Reach us at <a href="mailto:support@loveyoutools.in">support@loveyoutools.in</a>.</p>`,
  },
  {
    slug: 'privacy',
    title: 'Privacy Policy | LoveYouTools',
    description:
      'Privacy Policy for LoveYouTools explaining browser-local file processing, optional external library/model downloads, cookies, and advertising disclosures.',
    heading: 'Privacy Policy',
    body: `<p>Most LoveYouTools utilities process files locally inside your web browser. Certain features may load web fonts, open-source AI model assets, or perform network checks when required.</p><h2>Topics Covered</h2><ul><li>Browser-Local Processing &amp; Network Requests</li><li>Local Browser Storage</li><li>Cookies and Advertising Partners</li><li>GDPR and CCPA Rights</li></ul>`,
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
  const featuresHtml = (seoProfile.keyFeatures || []).map((f) => `<li>${escapeHtml(f)}</li>`).join('\n');
  const useCasesHtml = seoProfile.useCases.map((u) => `<li>${escapeHtml(u)}</li>`).join('\n');
  const faqsHtml = seoProfile.faqs
    .map((f) => `<h3>${escapeHtml(f.q)}</h3><p>${escapeHtml(f.a)}</p>`)
    .join('\n');

  const bodyHtml = `
    <div style="background:var(--lyt-surface);border:1px solid var(--lyt-bd);border-radius:14px;padding:24px;min-height:220px;margin:12px 0 20px;box-shadow:0 4px 20px -6px rgba(17,20,58,0.06)" aria-hidden="true"></div>
    <section class="lyt-ssr-seo">
      <h2>About ${escapeHtml(tool.n)}</h2>
      ${seoProfile.aboutParagraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n')}
      ${featuresHtml ? `<h2>Key Features</h2><ul>${featuresHtml}</ul>` : ''}
      <h2>Supported Formats &amp; Inputs</h2>
      <p>${escapeHtml(seoProfile.supportedFormats || 'Standard browser-supported formats')}</p>
      <h2>Benefits &amp; Use Cases</h2>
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
    'display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:42px;padding:10px 24px;border-radius:10px;background:#F97316;color:#ffffff;font-weight:600;text-decoration:none;font-size:14px;';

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
