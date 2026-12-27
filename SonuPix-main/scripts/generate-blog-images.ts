import fs from 'fs';
import path from 'path';
import { tools } from '../src/data/tools';

const outDir = path.join(process.cwd(), 'public', 'blog-images');
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

function escapeXML(str: string) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;');
}

function generateSVG(tool: any) {
  const { id, n, d, i, b } = tool;
  
  const safeN = escapeXML(n);
  const safeI = escapeXML(i);
  
  // Convert hex to rgb for opacity
  let rgb = '243, 244, 246'; // default gray
  if (b && b.startsWith('#')) {
    const hex = b.replace('#', '');
    if (hex.length === 6) {
      rgb = `${parseInt(hex.substring(0, 2), 16)}, ${parseInt(hex.substring(2, 4), 16)}, ${parseInt(hex.substring(4, 6), 16)}`;
    } else if (hex.length === 3) {
      rgb = `${parseInt(hex[0]+hex[0], 16)}, ${parseInt(hex[1]+hex[1], 16)}, ${parseInt(hex[2]+hex[2], 16)}`;
    }
  }

  // A sleek, modern browser/app window mockup
  return `<svg width="800" height="400" viewBox="0 0 800 400" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="rgba(${rgb}, 0.2)" />
      <stop offset="100%" stop-color="rgba(${rgb}, 0.8)" />
    </linearGradient>
    <linearGradient id="cardGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.9" />
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0.95" />
    </linearGradient>
    <pattern id="dots" x="0" y="0" width="20" height="20" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1" fill="#000000" fill-opacity="0.05" />
    </pattern>
    <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
      <feDropShadow dx="0" dy="10" stdDeviation="15" flood-color="#000000" flood-opacity="0.1" />
    </filter>
  </defs>

  <!-- Background -->
  <rect width="800" height="400" fill="#ffffff" />
  <rect width="800" height="400" fill="url(#dots)" />
  <rect width="800" height="400" fill="url(#bgGrad)" />

  <!-- Abstract Decorative Elements -->
  <circle cx="100" cy="50" r="150" fill="rgba(${rgb}, 0.4)" filter="blur(40px)" />
  <circle cx="700" cy="350" r="200" fill="rgba(${rgb}, 0.3)" filter="blur(60px)" />

  <!-- Browser Window Mockup -->
  <g transform="translate(100, 40)" filter="url(#shadow)">
    <!-- Window Body -->
    <rect x="0" y="0" width="600" height="320" rx="16" fill="url(#cardGrad)" stroke="#e5e7eb" stroke-width="1" />
    
    <!-- Header -->
    <path d="M0 16 C0 7.163 7.163 0 16 0 L584 0 C592.837 0 600 7.163 600 16 L600 48 L0 48 Z" fill="#f9fafb" stroke="#e5e7eb" stroke-width="1" />
    <line x1="0" y1="48" x2="600" y2="48" stroke="#e5e7eb" stroke-width="1" />
    
    <!-- Mac Dots -->
    <circle cx="24" cy="24" r="6" fill="#ef4444" />
    <circle cx="44" cy="24" r="6" fill="#f59e0b" />
    <circle cx="64" cy="24" r="6" fill="#10b981" />
    
    <!-- Address Bar -->
    <rect x="150" y="14" width="300" height="24" rx="12" fill="#ffffff" stroke="#e5e7eb" stroke-width="1" />
    <text x="300" y="30" font-family="system-ui, -apple-system, sans-serif" font-size="11" fill="#6b7280" text-anchor="middle">www.sonupix.com/${id}</text>

    <!-- Content Area -->
    <g transform="translate(0, 48)">
      <!-- Sidebar Mockup -->
      <rect x="0" y="0" width="160" height="272" fill="#f9fafb" stroke="#e5e7eb" stroke-width="1" />
      <rect x="24" y="24" width="112" height="8" rx="4" fill="#e5e7eb" />
      <rect x="24" y="48" width="90" height="8" rx="4" fill="#e5e7eb" />
      <rect x="24" y="72" width="100" height="8" rx="4" fill="#e5e7eb" />
      <rect x="24" y="96" width="80" height="8" rx="4" fill="#e5e7eb" />
      
      <!-- Main Content Mockup -->
      <g transform="translate(160, 0)">
        <!-- Icon Container -->
        <rect x="176" y="36" width="88" height="88" rx="24" fill="rgba(${rgb}, 0.3)" stroke="rgba(${rgb}, 0.5)" stroke-width="2" />
        <text x="220" y="92" font-family="system-ui, -apple-system, sans-serif" font-size="48" text-anchor="middle">${safeI}</text>
        
        <!-- Title -->
        <text x="220" y="158" font-family="system-ui, -apple-system, sans-serif" font-size="22" font-weight="800" fill="#111827" text-anchor="middle" letter-spacing="-0.5">${safeN}</text>
        
        <!-- Subtitle badge -->
        <rect x="148" y="182" width="144" height="26" rx="13" fill="#fff0eb" stroke="#fed7aa" stroke-width="1" />
        <text x="220" y="199" font-family="system-ui, -apple-system, sans-serif" font-size="11" font-weight="700" fill="#c94015" text-anchor="middle">FREE ONLINE TOOL</text>
        
        <!-- Description lines -->
        <rect x="105" y="226" width="230" height="6" rx="3" fill="#d1d5db" />
        <rect x="135" y="242" width="170" height="6" rx="3" fill="#e5e7eb" />
      </g>
    </g>
  </g>
</svg>`;
}

let count = 0;
for (const tool of tools) {
  const svg = generateSVG(tool);
  fs.writeFileSync(path.join(outDir, `${tool.id}.svg`), svg);
  count++;
}

console.log(`Generated ${count} blog images successfully!`);

// Ensure src/data/blog.ts has no old picsum URLs
const blogFile = path.join(process.cwd(), 'src', 'data', 'blog.ts');
let blogContent = fs.readFileSync(blogFile, 'utf-8');
const updated = blogContent.replace(/"image":\s*"https:\/\/picsum\.photos\/seed\/([^/]+)\/800\/400"/g, '"image": "/blog-images/$1.svg"');
if (updated !== blogContent) {
  fs.writeFileSync(blogFile, updated);
  console.log('Updated src/data/blog.ts to use local blog images!');
}

