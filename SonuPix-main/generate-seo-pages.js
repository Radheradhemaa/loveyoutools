import fs from 'fs';
import path from 'path';
import { loadSiteData } from './seo-data-loader.js';
import { getToolSeoProfile } from './src/utils/seoCopy.js';

const BASE_URL = 'https://www.sonupix.com';
const DEFAULT_IMAGE = `${BASE_URL}/social-preview/og-image.png?v=2`;
const DIST_DIR = path.resolve('dist');

const distIndexPath = path.join(DIST_DIR, 'index.html');
if (!fs.existsSync(distIndexPath)) {
  console.error('dist/index.html not found. Run vite build first.');
  process.exit(1);
}

const templateHtml = fs.readFileSync(distIndexPath, 'utf8');
const { tools } = loadSiteData();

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

function renderNoscriptToolList(toolItems) {
  return `<noscript><nav aria-label="Tools"><ul>${toolItems
    .map((t) => `<li><a href="/${t.id}">${escapeHtml(t.n)}</a> — ${escapeHtml(t.d)}</li>`)
    .join('')}</ul></nav></noscript>`;
}

function renderShell({ heading, intro, noscriptHtml = '' }) {
  return `<div class="spx-app"><header class="spx-hd"><span class="spx-menu-sp" aria-hidden="true"><span class="spx-menu-bar"><i></i><i></i><i></i></span></span><img class="spx-logo-hd" src="/logo-header.webp" alt="SonuPix" width="132" height="44" fetchpriority="high" decoding="async" /></header><div class="spx-body"><aside class="spx-side" aria-hidden="true"><div class="spx-sk" style="height:34px;width:100%"></div><div class="spx-sk" style="height:34px;width:100%"></div><div class="spx-sk" style="height:28px;width:72%;margin-top:6px"></div><div class="spx-sk" style="height:30px;width:92%"></div><div class="spx-sk" style="height:30px;width:86%"></div><div class="spx-sk" style="height:30px;width:94%"></div><div class="spx-sk" style="height:30px;width:80%"></div><div class="spx-sk" style="height:30px;width:88%"></div><div class="spx-sk" style="height:28px;width:64%;margin-top:10px"></div><div class="spx-sk" style="height:30px;width:90%"></div><div class="spx-sk" style="height:30px;width:84%"></div><div class="spx-sk" style="height:30px;width:92%"></div></aside><main class="spx-main"><div class="spx-center"><div class="spx-logo-box"><img src="/pwa-icons/icon-512.png" alt="SonuPix" width="48" height="48" fetchpriority="high" decoding="async" /></div><h1 class="spx-title">${escapeHtml(heading)}</h1>${intro ? `<p class="spx-sub">${escapeHtml(intro)}</p>` : ''}<div class="spx-track" role="progressbar" aria-label="Loading"><div class="spx-bar"></div></div>${noscriptHtml}</div></main></div></div>`;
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

  const ssrRegex = /<div\s+id="root"><!--SONUPIX_SSR_START-->[\s\S]*?<!--SONUPIX_SSR_END--><\/div>/i;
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
  name: 'SonuPix',
  url: `${BASE_URL}/`,
  logo: {
    '@type': 'ImageObject',
    url: `${BASE_URL}/logo.png?v=2`,
    width: 512,
    height: 512,
  },
};

let count = 0;

// 1. Homepage (dist/index.html)
{
  const homeHtml = buildHtmlPage({
    title: 'SonuPix – Image Tools Studio App',
    description: `Fast, private image tools studio app with ${tools.length} browser-based tools: AI background remover, passport photo maker, print sheets, compressor, cropper, OCR, watermarks, mosaics, and stickers.`,
    keywords: 'SonuPix, image tools studio, ai background remover, passport photo maker, image compressor, image cropper',
    canonicalUrl: `${BASE_URL}/`,
    schema: {
      '@context': 'https://schema.org',
      '@graph': [
        orgSchema,
        {
          '@type': 'CollectionPage',
          url: `${BASE_URL}/`,
          name: 'SonuPix Image Studio',
          mainEntity: {
            '@type': 'ItemList',
            numberOfItems: tools.length,
            itemListElement: tools.map((t, idx) => ({
              '@type': 'ListItem',
              position: idx + 1,
              name: t.n,
              url: `${BASE_URL}/${t.id}`,
            })),
          },
        },
      ],
    },
    rootHtml: renderShell({
      heading: 'SonuPix Tools Studio',
      intro: '',
      noscriptHtml: `${renderNoscriptToolList(tools)}<noscript><nav aria-label="Footer"><a href="/about">About</a> <a href="/contact">Contact</a> <a href="/privacy">Privacy</a> <a href="/terms">Terms</a> <a href="/disclaimer">Disclaimer</a></nav></noscript>`,
    }),
  });
  writeRouteHtml('index.html', homeHtml);
  count++;
}

// 2. Static pages
const staticPages = [
  { slug: 'about', title: 'About Us – SonuPix', description: 'Learn about SonuPix Image Studio and our privacy-first image tools.' },
  { slug: 'contact', title: 'Contact – SonuPix', description: 'Get in touch with the SonuPix team for support or feedback.' },
  { slug: 'privacy', title: 'Privacy Policy – SonuPix', description: 'How SonuPix keeps image processing private inside your browser.' },
  { slug: 'terms', title: 'Terms of Service – SonuPix', description: 'Usage terms for SonuPix Image Studio.' },
  { slug: 'disclaimer', title: 'Disclaimer – SonuPix', description: 'General disclaimer for SonuPix Image Studio.' },
];

for (const page of staticPages) {
  const html = buildHtmlPage({
    title: page.title,
    description: page.description,
    keywords: `SonuPix, ${page.slug}, image tools`,
    canonicalUrl: `${BASE_URL}/${page.slug}`,
    schema: { '@context': 'https://schema.org', '@graph': [orgSchema] },
    rootHtml: renderShell({
      heading: page.title.replace(' – SonuPix', ''),
      intro: page.description,
      noscriptHtml: `<noscript><p><a href="/">Back to SonuPix Tools Studio</a></p></noscript>`,
    }),
  });
  writeRouteHtml(`${page.slug}.html`, html);
  count++;
}

// 3. Individual Image Tool Pages (dist/<tool-id>.html)
for (const tool of tools) {
  const seoProfile = getToolSeoProfile(tool, 'Image');
  const toolUrl = `${BASE_URL}/${tool.id}`;
  const html = buildHtmlPage({
    title: seoProfile.title,
    description: seoProfile.description,
    keywords: seoProfile.keywords,
    canonicalUrl: toolUrl,
    schema: {
      '@context': 'https://schema.org',
      '@graph': [
        orgSchema,
        {
          '@type': 'SoftwareApplication',
          name: tool.n,
          url: toolUrl,
          description: tool.d,
          applicationCategory: 'MultimediaApplication',
          operatingSystem: 'All',
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        },
      ],
    },
    rootHtml: renderShell({
      heading: tool.n,
      intro: tool.d,
      noscriptHtml: `<noscript><p><a href="/">All SonuPix Tools</a></p></noscript>`,
    }),
  });
  writeRouteHtml(`${tool.id}.html`, html);
  count++;
}

// 4. 404.html
{
  const notFoundHtml = buildHtmlPage({
    title: 'Page Not Found – SonuPix',
    description: 'The requested page could not be found on SonuPix.',
    keywords: 'SonuPix',
    canonicalUrl: `${BASE_URL}/404`,
    robots: 'noindex, nofollow',
    includeCanonical: false,
    schema: null,
    rootHtml: renderShell({
      heading: 'Page Not Found',
      intro: 'The requested page could not be found. Choose a tool from the studio menu.',
      noscriptHtml: `<noscript><p><a href="/">Back to SonuPix Tools Studio</a></p></noscript>`,
    }),
  });
  writeRouteHtml('404.html', notFoundHtml);
}

console.log(`Pre-rendered ${count} clean SonuPix Image Studio HTML pages + 404.html into dist/`);
