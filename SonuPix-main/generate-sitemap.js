import fs from 'fs';
import { loadSiteData } from './seo-data-loader.js';

const BASE_URL = 'https://www.sonupix.com';
const { tools } = loadSiteData();

const urlSet = new Set([
  '/',
  '/about',
  '/contact',
  '/privacy',
  '/terms',
  '/disclaimer',
]);

for (const tool of tools) {
  if (tool?.id) {
    urlSet.add(`/${tool.id}`);
  }
}

const urls = [...urlSet];
const currentDate = new Date().toISOString().split('T')[0];
const popularToolUrls = new Set(tools.filter((t) => t.popular).map((t) => `/${t.id}`));

const sitemap =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  urls
    .map((url) => {
      let priority = 0.8;
      let changefreq = 'weekly';

      if (url === '/') {
        priority = 1.0;
        changefreq = 'daily';
      } else if (popularToolUrls.has(url)) {
        priority = 0.9;
        changefreq = 'weekly';
      } else if (['/about', '/contact', '/privacy', '/terms', '/disclaimer'].includes(url)) {
        priority = 0.5;
        changefreq = 'monthly';
      }

      return (
        '  <url>\n' +
        `    <loc>${BASE_URL}${url}</loc>\n` +
        `    <lastmod>${currentDate}</lastmod>\n` +
        `    <changefreq>${changefreq}</changefreq>\n` +
        `    <priority>${priority.toFixed(1)}</priority>\n` +
        '  </url>'
      );
    })
    .join('\n') +
  '\n</urlset>\n';

fs.writeFileSync('public/sitemap.xml', sitemap, 'utf8');
console.log(`Sitemap generated with ${urls.length} unique URLs. Image Tools: ${tools.length}`);
