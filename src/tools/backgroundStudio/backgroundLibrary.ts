import { STOCK_BACKGROUNDS } from '../../lib/stockBackgrounds';
import type { BackgroundLibraryItem, BgCategoryId } from './types';

import bgStudioPortrait from '../../assets/images/bg_studio_portrait_1798613210684.jpg';
import bgModernOffice from '../../assets/images/bg_modern_office_1798613212004.jpg';
import bgBeachSunset from '../../assets/images/bg_beach_sunset_1798613210437.jpg';
import bgMountainVista from '../../assets/images/bg_mountain_vista_1798613211956.jpg';
import bgWeddingFloral from '../../assets/images/bg_wedding_floral_1798613211565.jpg';
import bgFestivalLights from '../../assets/images/bg_festival_lights_1798613212473.jpg';

export const BG_CATEGORIES: { id: BgCategoryId; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'passport', label: 'Passport' },
  { id: 'studio', label: 'Studio' },
  { id: 'office', label: 'Office' },
  { id: 'nature', label: 'Nature' },
  { id: 'wedding', label: 'Wedding' },
  { id: 'birthday', label: 'Birthday' },
  { id: 'festival', label: 'Festival' },
  { id: 'travel', label: 'Travel' },
  { id: 'beach', label: 'Beach' },
  { id: 'mountains', label: 'Mountains' },
  { id: 'city', label: 'City' },
  { id: 'abstract', label: 'Abstract' },
  { id: 'gradient', label: 'Gradient' },
  { id: 'social', label: 'Social Media' },
];

function svgBg(body: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900" width="1200" height="900">${body}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const FEATURED_LOCAL_BACKDROPS: BackgroundLibraryItem[] = [
  {
    id: 'photo-studio-dove',
    name: 'Dove Grey Sweep',
    category: 'studio',
    url: bgStudioPortrait,
    tags: ['studio', 'portrait', 'paper', 'sweep', 'grey', 'professional', 'headshot'],
    crop: { x: 0.08, y: 0.14, w: 0.84, h: 0.72 },
  },
  {
    id: 'photo-office-modern',
    name: 'Sunlit Executive Office',
    category: 'office',
    url: bgModernOffice,
    tags: ['office', 'corporate', 'zoom', 'meeting', 'bokeh', 'glass', 'plants', 'work'],
  },
  {
    id: 'photo-beach-sunset',
    name: 'Golden Hour Beach',
    category: 'beach',
    url: bgBeachSunset,
    tags: ['beach', 'sunset', 'ocean', 'travel', 'tropical', 'sand', 'vacation'],
  },
  {
    id: 'photo-mountain-vista',
    name: 'Alpine Sunrise Peaks',
    category: 'mountains',
    url: bgMountainVista,
    tags: ['mountains', 'alpine', 'sunrise', 'mist', 'nature', 'landscape', 'travel'],
  },
  {
    id: 'photo-wedding-arch',
    name: 'Ivory Floral Arch',
    category: 'wedding',
    url: bgWeddingFloral,
    tags: ['wedding', 'floral', 'roses', 'drapes', 'arch', 'romantic', 'reception'],
    // Frame strictly the center floral arch panel seamlessly
    crop: { x: 0.312, y: 0, w: 0.376, h: 1 },
  },
  {
    id: 'photo-festival-lights',
    name: 'Golden Lantern Bokeh',
    category: 'festival',
    url: bgFestivalLights,
    tags: ['festival', 'diwali', 'lights', 'lanterns', 'bokeh', 'celebration', 'evening'],
  },
];

const EXTRA_PROCEDURAL_BACKDROPS: BackgroundLibraryItem[] = [
  // PASSPORT
  {
    id: 'passport-pure-white',
    name: 'Passport Pure White',
    category: 'passport',
    url: svgBg(`<rect width="1200" height="900" fill="#ffffff"/>`),
    tags: ['passport', 'visa', 'white', 'id', 'official', 'form'],
  },
  {
    id: 'passport-light-blue',
    name: 'Passport Light Blue',
    category: 'passport',
    url: svgBg(`<rect width="1200" height="900" fill="#dbeafe"/>`),
    tags: ['passport', 'visa', 'blue', 'light blue', 'id', 'official'],
  },
  {
    id: 'passport-sky-blue',
    name: 'Passport Sky Blue',
    category: 'passport',
    url: svgBg(`<rect width="1200" height="900" fill="#60a5fa"/>`),
    tags: ['passport', 'sky', 'blue', 'id', 'india'],
  },
  {
    id: 'passport-studio-grey',
    name: 'Passport Soft Grey',
    category: 'passport',
    url: svgBg(`
      <defs><radialGradient id="pg" cx="50%" cy="40%" r="70%"><stop offset="0%" stop-color="#f8fafc"/><stop offset="100%" stop-color="#cbd5e1"/></radialGradient></defs>
      <rect width="1200" height="900" fill="url(#pg)"/>
    `),
    tags: ['passport', 'grey', 'canada', 'uk', 'biometric'],
  },

  // WEDDING
  {
    id: 'wedding-champagne-silk',
    name: 'Champagne Silk',
    category: 'wedding',
    url: svgBg(`
      <defs>
        <linearGradient id="ws1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fef9f0"/><stop offset="55%" stop-color="#f3e3c6"/><stop offset="100%" stop-color="#d8b98a"/></linearGradient>
        <filter id="wb"><feGaussianBlur stdDeviation="20"/></filter>
      </defs>
      <rect width="1200" height="900" fill="url(#ws1)"/>
      <g filter="url(#wb)">
        <circle cx="240" cy="200" r="140" fill="#fffbeb" opacity="0.7"/>
        <circle cx="960" cy="260" r="180" fill="#fde68a" opacity="0.35"/>
        <circle cx="600" cy="760" r="240" fill="#ffffff" opacity="0.45"/>
      </g>
    `),
    tags: ['wedding', 'gold', 'silk', 'cream', 'champagne', 'elegant'],
  },
  {
    id: 'wedding-rose-glow',
    name: 'Blush Rose Glow',
    category: 'wedding',
    url: svgBg(`
      <defs>
        <radialGradient id="wr" cx="50%" cy="35%" r="75%"><stop offset="0%" stop-color="#fff1f2"/><stop offset="60%" stop-color="#fecdd3"/><stop offset="100%" stop-color="#be123c"/></radialGradient>
        <filter id="wrb"><feGaussianBlur stdDeviation="16"/></filter>
      </defs>
      <rect width="1200" height="900" fill="url(#wr)"/>
      <g filter="url(#wrb)" fill="#fef3c7" opacity="0.45">
        <circle cx="210" cy="180" r="55"/><circle cx="980" cy="220" r="68"/><circle cx="820" cy="680" r="76"/>
      </g>
    `),
    tags: ['wedding', 'blush', 'rose', 'pink', 'romantic'],
  },

  // BIRTHDAY
  {
    id: 'birthday-confetti-pastel',
    name: 'Pastel Confetti',
    category: 'birthday',
    url: svgBg(`
      <defs><linearGradient id="bc" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fff7ed"/><stop offset="50%" stop-color="#fce7f3"/><stop offset="100%" stop-color="#e0f2fe"/></linearGradient></defs>
      <rect width="1200" height="900" fill="url(#bc)"/>
      <circle cx="140" cy="150" r="32" fill="#fb7185" opacity="0.5"/>
      <circle cx="1050" cy="180" r="46" fill="#38bdf8" opacity="0.45"/>
      <circle cx="960" cy="690" r="38" fill="#fbbf24" opacity="0.5"/>
      <circle cx="220" cy="700" r="44" fill="#a78bfa" opacity="0.45"/>
      <rect x="310" y="130" width="38" height="12" rx="6" transform="rotate(28 310 130)" fill="#f97316" opacity="0.6"/>
      <rect x="820" y="160" width="44" height="12" rx="6" transform="rotate(-22 820 160)" fill="#10b981" opacity="0.55"/>
      <rect x="170" y="420" width="34" height="12" rx="6" transform="rotate(-35 170 420)" fill="#ec4899" opacity="0.55"/>
      <rect x="990" y="460" width="36" height="12" rx="6" transform="rotate(42 990 460)" fill="#f59e0b" opacity="0.6"/>
    `),
    tags: ['birthday', 'party', 'confetti', 'pastel', 'celebration', 'kids'],
  },
  {
    id: 'birthday-midnight-gold',
    name: 'Midnight Gold Party',
    category: 'birthday',
    url: svgBg(`
      <defs>
        <radialGradient id="bmg" cx="50%" cy="40%" r="72%"><stop offset="0%" stop-color="#312e81"/><stop offset="65%" stop-color="#1e1b4b"/><stop offset="100%" stop-color="#090d16"/></radialGradient>
        <filter id="bmb"><feGaussianBlur stdDeviation="8"/></filter>
      </defs>
      <rect width="1200" height="900" fill="url(#bmg)"/>
      <g filter="url(#bmb)">
        <circle cx="180" cy="200" r="52" fill="#facc15" opacity="0.65"/>
        <circle cx="990" cy="170" r="64" fill="#fb923c" opacity="0.5"/>
        <circle cx="880" cy="670" r="46" fill="#fde047" opacity="0.55"/>
        <circle cx="290" cy="620" r="40" fill="#f472b6" opacity="0.45"/>
        <circle cx="560" cy="140" r="24" fill="#ffffff" opacity="0.5"/>
      </g>
    `),
    tags: ['birthday', 'party', 'gold', 'night', 'sparkles', 'glamour'],
  },

  // FESTIVAL
  {
    id: 'festival-marigold-warm',
    name: 'Marigold Festive',
    category: 'festival',
    url: svgBg(`
      <defs>
        <linearGradient id="fm" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#7c2d12"/><stop offset="45%" stop-color="#c2410c"/><stop offset="100%" stop-color="#f59e0b"/></linearGradient>
        <filter id="fmb"><feGaussianBlur stdDeviation="16"/></filter>
      </defs>
      <rect width="1200" height="900" fill="url(#fm)"/>
      <g filter="url(#fmb)">
        <circle cx="190" cy="210" r="95" fill="#fde047" opacity="0.55"/>
        <circle cx="1010" cy="200" r="110" fill="#fef08a" opacity="0.5"/>
        <circle cx="600" cy="160" r="85" fill="#fb923c" opacity="0.5"/>
        <circle cx="320" cy="700" r="120" fill="#fbbf24" opacity="0.4"/>
        <circle cx="900" cy="740" r="130" fill="#fde68a" opacity="0.35"/>
      </g>
    `),
    tags: ['festival', 'diwali', 'marigold', 'orange', 'gold', 'indian', 'holi'],
  },

  // TRAVEL
  {
    id: 'travel-desert-dunes',
    name: 'Desert Dunes Dusk',
    category: 'travel',
    url: svgBg(`
      <defs>
        <linearGradient id="tdSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#1e3a8a"/><stop offset="50%" stop-color="#ea580c"/><stop offset="100%" stop-color="#fde68a"/></linearGradient>
        <linearGradient id="tdSand" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#b45309"/><stop offset="100%" stop-color="#78350f"/></linearGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#tdSky)"/>
      <circle cx="880" cy="390" r="95" fill="#fef3c7" opacity="0.85"/>
      <path d="M0 590 Q320 490 660 580 T1200 540 V900 H0 Z" fill="#d97706" opacity="0.85"/>
      <path d="M0 680 Q400 580 820 690 T1200 630 V900 H0 Z" fill="url(#tdSand)"/>
    `),
    tags: ['travel', 'desert', 'dunes', 'sunset', 'adventure', 'warm'],
  },
  {
    id: 'travel-coastal-horizon',
    name: 'Coastal Horizon',
    category: 'travel',
    url: svgBg(`
      <defs>
        <linearGradient id="tcSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#0284c7"/><stop offset="60%" stop-color="#bae6fd"/><stop offset="100%" stop-color="#fef9c3"/></linearGradient>
        <linearGradient id="tcSea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#0891b2"/><stop offset="100%" stop-color="#164e63"/></linearGradient>
        <filter id="tcb"><feGaussianBlur stdDeviation="12"/></filter>
      </defs>
      <rect width="1200" height="580" fill="url(#tcSky)"/>
      <rect y="560" width="1200" height="340" fill="url(#tcSea)"/>
      <g filter="url(#tcb)"><ellipse cx="320" cy="240" rx="220" ry="60" fill="#ffffff" opacity="0.65"/><ellipse cx="890" cy="290" rx="180" ry="48" fill="#ffffff" opacity="0.55"/></g>
    `),
    tags: ['travel', 'coast', 'ocean', 'summer', 'holiday', 'beach'],
  },

  // SOCIAL MEDIA
  {
    id: 'social-creator-amber',
    name: 'Creator Amber',
    category: 'social',
    url: svgBg(`
      <defs><linearGradient id="sc1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#18120e"/><stop offset="55%" stop-color="#431407"/><stop offset="100%" stop-color="#ea580c"/></linearGradient></defs>
      <rect width="1200" height="900" fill="url(#sc1)"/>
      <circle cx="960" cy="220" r="240" fill="#fb923c" opacity="0.32"/>
      <circle cx="240" cy="720" r="220" fill="#f59e0b" opacity="0.18"/>
    `),
    tags: ['social', 'youtube', 'thumbnail', 'reel', 'creator', 'amber', 'warm'],
  },
  {
    id: 'social-clean-editorial',
    name: 'Clean Editorial',
    category: 'social',
    url: svgBg(`
      <defs><linearGradient id="sc2" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f8fafc"/><stop offset="100%" stop-color="#e2e8f0"/></linearGradient></defs>
      <rect width="1200" height="900" fill="url(#sc2)"/>
      <rect x="64" y="64" width="1072" height="772" rx="24" fill="none" stroke="#94a3b8" stroke-opacity="0.28" stroke-width="4"/>
      <circle cx="1020" cy="180" r="140" fill="#e8501a" opacity="0.08"/>
    `),
    tags: ['social', 'linkedin', 'profile', 'instagram', 'minimal', 'editorial'],
  },
  {
    id: 'social-cobalt-pop',
    name: 'Cobalt Studio Pop',
    category: 'social',
    url: svgBg(`
      <defs><radialGradient id="sc3" cx="35%" cy="30%" r="80%"><stop offset="0%" stop-color="#38bdf8"/><stop offset="55%" stop-color="#1d4ed8"/><stop offset="100%" stop-color="#0f172a"/></radialGradient></defs>
      <rect width="1200" height="900" fill="url(#sc3)"/>
      <polygon points="0,900 420,900 1200,260 1200,0 760,0" fill="#ffffff" opacity="0.05"/>
    `),
    tags: ['social', 'youtube', 'linkedin', 'cobalt', 'blue', 'avatar'],
  },
];

const STOCK_MAPPED: BackgroundLibraryItem[] = STOCK_BACKGROUNDS.map((item) => ({
  id: item.id,
  name: item.label,
  category: item.category,
  url: item.dataUrl,
  tags: [item.category, ...item.label.toLowerCase().split(/\s+/)],
}));

export const BACKGROUND_LIBRARY: BackgroundLibraryItem[] = [
  ...FEATURED_LOCAL_BACKDROPS,
  ...EXTRA_PROCEDURAL_BACKDROPS,
  ...STOCK_MAPPED,
];

export function filterBackgroundLibrary(
  items: BackgroundLibraryItem[],
  category: BgCategoryId,
  query: string,
  favoriteIds: Set<string>
): BackgroundLibraryItem[] {
  const q = query.trim().toLowerCase();
  return items.filter((item) => {
    if (category === 'favorites' && !favoriteIds.has(item.id)) return false;
    if (category !== 'all' && category !== 'favorites' && item.category !== category) {
      return false;
    }
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      item.tags.some((t) => t.includes(q))
    );
  });
}
