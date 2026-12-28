export interface BgColorPreset {
  color: string;
  label: string;
  group: 'neutral' | 'passport' | 'pastel' | 'vibrant';
}

export type StockBgCategory = 'all' | 'studio' | 'gradient' | 'office' | 'nature' | 'city' | 'abstract';

export interface StockBackgroundItem {
  id: string;
  label: string;
  category: Exclude<StockBgCategory, 'all'>;
  dataUrl: string;
}

export interface BgImageSettings {
  fit: 'cover' | 'contain' | 'fill';
  blur: number; // 0..30 px
  brightness: number; // 50..160 %
  scale: number; // 100..250 %
  offsetX: number; // -50..50 %
  offsetY: number; // -50..50 %
  dim: number; // 0..60 % dark scrim overlay
}

export const DEFAULT_BG_IMAGE_SETTINGS: BgImageSettings = {
  fit: 'cover',
  blur: 0,
  brightness: 100,
  scale: 100,
  offsetX: 0,
  offsetY: 0,
  dim: 0,
};

export const BACKGROUND_COLOR_PRESETS: BgColorPreset[] = [
  // Neutrals & Studio
  { color: '#ffffff', label: 'Pure White', group: 'neutral' },
  { color: '#f8fafc', label: 'Soft White', group: 'neutral' },
  { color: '#f5f0e6', label: 'Warm Cream', group: 'neutral' },
  { color: '#e5e7eb', label: 'Light Grey', group: 'neutral' },
  { color: '#cbd5e1', label: 'Studio Silver', group: 'neutral' },
  { color: '#94a3b8', label: 'Mid Grey', group: 'neutral' },
  { color: '#475569', label: 'Slate Grey', group: 'neutral' },
  { color: '#1e293b', label: 'Charcoal', group: 'neutral' },
  { color: '#000000', label: 'Pure Black', group: 'neutral' },

  // Passport & Official
  { color: '#dbeafe', label: 'Ice Blue', group: 'passport' },
  { color: '#93c5fd', label: 'Soft Sky', group: 'passport' },
  { color: '#38bdf8', label: 'Passport Sky', group: 'passport' },
  { color: '#2563eb', label: 'Royal Blue', group: 'passport' },
  { color: '#0047ab', label: 'Official Blue', group: 'passport' },
  { color: '#1e3a8a', label: 'Deep Navy', group: 'passport' },
  { color: '#dc2626', label: 'ID Red', group: 'passport' },
  { color: '#991b1b', label: 'Crimson', group: 'passport' },

  // Pastels
  { color: '#fce7f3', label: 'Blush Pink', group: 'pastel' },
  { color: '#ffedd5', label: 'Soft Peach', group: 'pastel' },
  { color: '#fef9c3', label: 'Warm Butter', group: 'pastel' },
  { color: '#ecfccb', label: 'Fresh Lime', group: 'pastel' },
  { color: '#d1fae5', label: 'Mint Foam', group: 'pastel' },
  { color: '#e0f2fe', label: 'Air Blue', group: 'pastel' },
  { color: '#ede9fe', label: 'Lavender', group: 'pastel' },

  // Vibrant Studio
  { color: '#0d9488', label: 'Teal Studio', group: 'vibrant' },
  { color: '#059669', label: 'Emerald', group: 'vibrant' },
  { color: '#f97316', label: 'Sunset Orange', group: 'vibrant' },
  { color: '#f59e0b', label: 'Studio Amber', group: 'vibrant' },
  { color: '#e11d48', label: 'Rose Red', group: 'vibrant' },
  { color: '#7c3aed', label: 'Electric Violet', group: 'vibrant' },
  { color: '#4f46e5', label: 'Indigo', group: 'vibrant' },
];

export const STOCK_BACKGROUND_CATEGORIES: { id: StockBgCategory; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'studio', label: 'Studio' },
  { id: 'gradient', label: 'Gradient' },
  { id: 'office', label: 'Office' },
  { id: 'nature', label: 'Nature' },
  { id: 'city', label: 'City' },
  { id: 'abstract', label: 'Abstract' },
];

function svgUrl(body: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900" width="1200" height="900">${body}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Lightweight, instant-loading high-resolution studio stock backdrops.
 * Works fully offline and composites sharply at full export resolution on canvas.
 */
export const STOCK_BACKGROUNDS: StockBackgroundItem[] = [
  // ---- STUDIO ----
  {
    id: 'studio-white-sweep',
    label: 'Soft White Sweep',
    category: 'studio',
    dataUrl: svgUrl(`
      <defs>
        <radialGradient id="g" cx="50%" cy="38%" r="68%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="65%" stop-color="#edf1f5"/>
          <stop offset="100%" stop-color="#cfd6df"/>
        </radialGradient>
        <linearGradient id="fl" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#e5eaf0" stop-opacity="0"/>
          <stop offset="100%" stop-color="#c3ccd8" stop-opacity="0.7"/>
        </linearGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#g)"/>
      <ellipse cx="600" cy="830" rx="580" ry="120" fill="#cbd5e1" opacity="0.45"/>
      <rect y="640" width="1200" height="260" fill="url(#fl)"/>
    `),
  },
  {
    id: 'studio-warm-spot',
    label: 'Warm Spotlight',
    category: 'studio',
    dataUrl: svgUrl(`
      <defs>
        <radialGradient id="g" cx="50%" cy="36%" r="65%">
          <stop offset="0%" stop-color="#fff8ee"/>
          <stop offset="48%" stop-color="#d8c3a5"/>
          <stop offset="100%" stop-color="#5c4a38"/>
        </radialGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#g)"/>
      <ellipse cx="600" cy="300" rx="340" ry="300" fill="#ffffff" opacity="0.16"/>
    `),
  },
  {
    id: 'studio-cool-grey',
    label: 'Grey Portrait',
    category: 'studio',
    dataUrl: svgUrl(`
      <defs>
        <radialGradient id="g" cx="50%" cy="40%" r="72%">
          <stop offset="0%" stop-color="#8b97a8"/>
          <stop offset="55%" stop-color="#4b5563"/>
          <stop offset="100%" stop-color="#1f2937"/>
        </radialGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#g)"/>
      <circle cx="600" cy="360" r="390" fill="#e2e8f0" opacity="0.08"/>
    `),
  },
  {
    id: 'studio-arch-cream',
    label: 'Beige Arch',
    category: 'studio',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#f6efe6"/>
          <stop offset="100%" stop-color="#e3d5c3"/>
        </linearGradient>
        <linearGradient id="arch" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#dfd0bc"/>
          <stop offset="100%" stop-color="#cbb89e"/>
        </linearGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#bg)"/>
      <path d="M290 900 V390 A310 310 0 0 1 910 390 V900 Z" fill="url(#arch)" opacity="0.55"/>
      <ellipse cx="600" cy="860" rx="520" ry="90" fill="#b79f83" opacity="0.25"/>
      <rect y="730" width="1200" height="170" fill="#ede3d6" opacity="0.65"/>
    `),
  },

  // ---- GRADIENT ----
  {
    id: 'grad-sunset',
    label: 'Sunset Glow',
    category: 'gradient',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#ff7e5f"/>
          <stop offset="50%" stop-color="#feb47b"/>
          <stop offset="100%" stop-color="#ff6a88"/>
        </linearGradient>
        <radialGradient id="s" cx="75%" cy="22%" r="45%">
          <stop offset="0%" stop-color="#fff1c1" stop-opacity="0.7"/>
          <stop offset="100%" stop-color="#ff7e5f" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#g)"/>
      <rect width="1200" height="900" fill="url(#s)"/>
    `),
  },
  {
    id: 'grad-ocean',
    label: 'Ocean Breeze',
    category: 'gradient',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#0ea5e9"/>
          <stop offset="50%" stop-color="#2563eb"/>
          <stop offset="100%" stop-color="#1e1b4b"/>
        </linearGradient>
        <radialGradient id="l" cx="25%" cy="20%" r="55%">
          <stop offset="0%" stop-color="#67e8f9" stop-opacity="0.5"/>
          <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#g)"/>
      <rect width="1200" height="900" fill="url(#l)"/>
    `),
  },
  {
    id: 'grad-aurora',
    label: 'Aurora Mesh',
    category: 'gradient',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="base" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#0f172a"/>
          <stop offset="100%" stop-color="#1e1b4b"/>
        </linearGradient>
        <radialGradient id="a1" cx="20%" cy="25%" r="55%">
          <stop offset="0%" stop-color="#14b8a6" stop-opacity="0.85"/>
          <stop offset="100%" stop-color="#14b8a6" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="a2" cx="80%" cy="35%" r="50%">
          <stop offset="0%" stop-color="#8b5cf6" stop-opacity="0.8"/>
          <stop offset="100%" stop-color="#8b5cf6" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="a3" cx="50%" cy="85%" r="50%">
          <stop offset="0%" stop-color="#f43f5e" stop-opacity="0.65"/>
          <stop offset="100%" stop-color="#f43f5e" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#base)"/>
      <rect width="1200" height="900" fill="url(#a1)"/>
      <rect width="1200" height="900" fill="url(#a2)"/>
      <rect width="1200" height="900" fill="url(#a3)"/>
    `),
  },
  {
    id: 'grad-pastel',
    label: 'Dreamy Pastel',
    category: 'gradient',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#fde2e4"/>
          <stop offset="50%" stop-color="#e2ece9"/>
          <stop offset="100%" stop-color="#cddafd"/>
        </linearGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#g)"/>
      <circle cx="940" cy="180" r="260" fill="#fbcfe8" opacity="0.45"/>
      <circle cx="240" cy="720" r="300" fill="#bfdbfe" opacity="0.45"/>
    `),
  },

  // ---- OFFICE ----
  {
    id: 'office-bright',
    label: 'Bright Office',
    category: 'office',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="w" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#f1f5f9"/>
          <stop offset="100%" stop-color="#dbe4ee"/>
        </linearGradient>
        <linearGradient id="win" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#e0f2fe"/>
          <stop offset="100%" stop-color="#f8fafc"/>
        </linearGradient>
        <filter id="b"><feGaussianBlur stdDeviation="14"/></filter>
      </defs>
      <rect width="1200" height="900" fill="url(#w)"/>
      <g filter="url(#b)">
        <rect x="70" y="60" width="380" height="540" rx="8" fill="url(#win)"/>
        <rect x="490" y="60" width="260" height="540" rx="8" fill="url(#win)"/>
        <rect x="820" y="130" width="310" height="390" rx="6" fill="#cbd5e1" opacity="0.55"/>
        <rect x="860" y="180" width="230" height="16" rx="4" fill="#94a3b8" opacity="0.5"/>
        <rect x="860" y="290" width="230" height="16" rx="4" fill="#94a3b8" opacity="0.5"/>
        <rect x="0" y="620" width="1200" height="280" fill="#d6d3d1"/>
        <ellipse cx="970" cy="600" rx="80" ry="110" fill="#65a30d" opacity="0.3"/>
      </g>
    `),
  },
  {
    id: 'office-glass-bokeh',
    label: 'Modern Glass',
    category: 'office',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#1e293b"/>
          <stop offset="50%" stop-color="#334155"/>
          <stop offset="100%" stop-color="#0f172a"/>
        </linearGradient>
        <filter id="b"><feGaussianBlur stdDeviation="16"/></filter>
      </defs>
      <rect width="1200" height="900" fill="url(#g)"/>
      <g filter="url(#b)">
        <rect x="80" y="40" width="280" height="720" fill="#38bdf8" opacity="0.16"/>
        <rect x="400" y="40" width="280" height="720" fill="#7dd3fc" opacity="0.12"/>
        <rect x="720" y="40" width="380" height="720" fill="#94a3b8" opacity="0.14"/>
        <circle cx="220" cy="240" r="65" fill="#fef3c7" opacity="0.28"/>
        <circle cx="520" cy="180" r="50" fill="#fef08a" opacity="0.22"/>
        <circle cx="910" cy="270" r="78" fill="#e0f2fe" opacity="0.25"/>
      </g>
    `),
  },
  {
    id: 'office-warm-wood',
    label: 'Warm Interior',
    category: 'office',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ede2d2"/>
          <stop offset="100%" stop-color="#cbb394"/>
        </linearGradient>
        <filter id="b"><feGaussianBlur stdDeviation="12"/></filter>
      </defs>
      <rect width="1200" height="900" fill="url(#wall)"/>
      <g filter="url(#b)">
        <rect x="0" y="0" width="42" height="900" fill="#8d6748" opacity="0.4"/>
        <rect x="65" y="0" width="42" height="900" fill="#8d6748" opacity="0.34"/>
        <rect x="130" y="0" width="42" height="900" fill="#8d6748" opacity="0.38"/>
        <rect x="195" y="0" width="42" height="900" fill="#8d6748" opacity="0.3"/>
        <rect x="960" y="0" width="42" height="900" fill="#8d6748" opacity="0.3"/>
        <rect x="1025" y="0" width="42" height="900" fill="#8d6748" opacity="0.38"/>
        <rect x="1090" y="0" width="42" height="900" fill="#8d6748" opacity="0.34"/>
        <rect x="1155" y="0" width="42" height="900" fill="#8d6748" opacity="0.4"/>
        <circle cx="600" cy="240" r="240" fill="#fff7ed" opacity="0.55"/>
        <rect y="690" width="1200" height="210" fill="#a47c54" opacity="0.4"/>
      </g>
    `),
  },
  {
    id: 'office-slate-wall',
    label: 'Executive Slate',
    category: 'office',
    dataUrl: svgUrl(`
      <defs>
        <radialGradient id="g" cx="50%" cy="35%" r="75%">
          <stop offset="0%" stop-color="#3b4d63"/>
          <stop offset="65%" stop-color="#1e293b"/>
          <stop offset="100%" stop-color="#0f172a"/>
        </radialGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#g)"/>
      <path d="M0 0 L480 900 L0 900 Z" fill="#ffffff" opacity="0.03"/>
      <path d="M1200 0 L760 900 L1200 900 Z" fill="#000000" opacity="0.12"/>
    `),
  },

  // ---- NATURE ----
  {
    id: 'nature-golden-meadow',
    label: 'Golden Meadow',
    category: 'nature',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#60a5fa"/>
          <stop offset="50%" stop-color="#fde68a"/>
          <stop offset="100%" stop-color="#fbbf24"/>
        </linearGradient>
        <linearGradient id="field" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#84cc16"/>
          <stop offset="100%" stop-color="#3f6212"/>
        </linearGradient>
        <filter id="b"><feGaussianBlur stdDeviation="16"/></filter>
      </defs>
      <rect width="1200" height="900" fill="url(#sky)"/>
      <g filter="url(#b)">
        <circle cx="880" cy="240" r="170" fill="#fef9c3" opacity="0.8"/>
        <ellipse cx="320" cy="590" rx="520" ry="170" fill="#65a30d" opacity="0.85"/>
        <ellipse cx="900" cy="610" rx="560" ry="180" fill="#4d7c0f" opacity="0.9"/>
        <rect y="600" width="1200" height="300" fill="url(#field)"/>
      </g>
    `),
  },
  {
    id: 'nature-misty-forest',
    label: 'Misty Forest',
    category: 'nature',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#d1fae5"/>
          <stop offset="45%" stop-color="#6ee7b7"/>
          <stop offset="100%" stop-color="#064e3b"/>
        </linearGradient>
        <filter id="b"><feGaussianBlur stdDeviation="12"/></filter>
      </defs>
      <rect width="1200" height="900" fill="url(#g)"/>
      <g filter="url(#b)">
        <path d="M0 520 Q300 390 600 490 T1200 440 V900 H0 Z" fill="#047857" opacity="0.55"/>
        <path d="M0 610 Q320 480 660 590 T1200 540 V900 H0 Z" fill="#065f46" opacity="0.7"/>
        <circle cx="580" cy="200" r="240" fill="#ffffff" opacity="0.35"/>
      </g>
    `),
  },
  {
    id: 'nature-soft-sky',
    label: 'Soft Sky Clouds',
    category: 'nature',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#38bdf8"/>
          <stop offset="55%" stop-color="#bae6fd"/>
          <stop offset="100%" stop-color="#f0f9ff"/>
        </linearGradient>
        <filter id="b"><feGaussianBlur stdDeviation="20"/></filter>
      </defs>
      <rect width="1200" height="900" fill="url(#sky)"/>
      <g filter="url(#b)" fill="#ffffff" opacity="0.8">
        <ellipse cx="260" cy="260" rx="220" ry="70"/>
        <ellipse cx="380" cy="230" rx="140" ry="60"/>
        <ellipse cx="890" cy="340" rx="260" ry="80"/>
        <ellipse cx="760" cy="310" rx="160" ry="65"/>
        <ellipse cx="520" cy="640" rx="360" ry="95" opacity="0.65"/>
      </g>
    `),
  },
  {
    id: 'nature-sunlit-leaves',
    label: 'Botanical Bokeh',
    category: 'nature',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#ecfccb"/>
          <stop offset="50%" stop-color="#84cc16"/>
          <stop offset="100%" stop-color="#14532d"/>
        </linearGradient>
        <filter id="b"><feGaussianBlur stdDeviation="18"/></filter>
      </defs>
      <rect width="1200" height="900" fill="url(#g)"/>
      <g filter="url(#b)">
        <circle cx="200" cy="180" r="120" fill="#fef08a" opacity="0.5"/>
        <circle cx="480" cy="260" r="150" fill="#d9f99d" opacity="0.38"/>
        <circle cx="940" cy="190" r="140" fill="#fef9c3" opacity="0.45"/>
        <circle cx="820" cy="640" r="180" fill="#166534" opacity="0.45"/>
        <circle cx="280" cy="700" r="190" fill="#14532d" opacity="0.5"/>
      </g>
    `),
  },

  // ---- CITY ----
  {
    id: 'city-night-bokeh',
    label: 'City Night Bokeh',
    category: 'city',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#090d16"/>
          <stop offset="55%" stop-color="#1e1b4b"/>
          <stop offset="100%" stop-color="#0f172a"/>
        </linearGradient>
        <filter id="b"><feGaussianBlur stdDeviation="10"/></filter>
      </defs>
      <rect width="1200" height="900" fill="url(#g)"/>
      <g filter="url(#b)">
        <circle cx="150" cy="480" r="46" fill="#fbbf24" opacity="0.55"/>
        <circle cx="240" cy="540" r="28" fill="#fde68a" opacity="0.6"/>
        <circle cx="380" cy="460" r="56" fill="#f97316" opacity="0.42"/>
        <circle cx="520" cy="560" r="38" fill="#38bdf8" opacity="0.45"/>
        <circle cx="680" cy="490" r="64" fill="#fb923c" opacity="0.4"/>
        <circle cx="810" cy="570" r="34" fill="#f43f5e" opacity="0.48"/>
        <circle cx="960" cy="450" r="58" fill="#facc15" opacity="0.5"/>
        <circle cx="1070" cy="530" r="40" fill="#60a5fa" opacity="0.42"/>
        <circle cx="310" cy="340" r="32" fill="#e0f2fe" opacity="0.32"/>
        <circle cx="880" cy="300" r="40" fill="#fef3c7" opacity="0.3"/>
      </g>
    `),
  },
  {
    id: 'city-cafe-warm',
    label: 'Warm Cafe Lights',
    category: 'city',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#451a03"/>
          <stop offset="50%" stop-color="#78350f"/>
          <stop offset="100%" stop-color="#1c1917"/>
        </linearGradient>
        <filter id="b"><feGaussianBlur stdDeviation="14"/></filter>
      </defs>
      <rect width="1200" height="900" fill="url(#g)"/>
      <g filter="url(#b)">
        <circle cx="180" cy="220" r="85" fill="#fde68a" opacity="0.55"/>
        <circle cx="510" cy="180" r="70" fill="#fbbf24" opacity="0.5"/>
        <circle cx="910" cy="240" r="95" fill="#fed7aa" opacity="0.5"/>
        <circle cx="340" cy="520" r="65" fill="#f59e0b" opacity="0.38"/>
        <circle cx="770" cy="560" r="78" fill="#fb923c" opacity="0.36"/>
      </g>
    `),
  },
  {
    id: 'city-concrete',
    label: 'Minimal Concrete',
    category: 'city',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#d6d3d1"/>
          <stop offset="50%" stop-color="#a8a29e"/>
          <stop offset="100%" stop-color="#78716c"/>
        </linearGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#g)"/>
      <rect x="0" y="0" width="1200" height="900" fill="#000000" opacity="0.06"/>
      <line x1="0" y1="300" x2="1200" y2="300" stroke="#57534e" stroke-opacity="0.18" stroke-width="3"/>
      <line x1="0" y1="600" x2="1200" y2="600" stroke="#57534e" stroke-opacity="0.18" stroke-width="3"/>
      <line x1="400" y1="0" x2="400" y2="900" stroke="#57534e" stroke-opacity="0.12" stroke-width="2"/>
      <line x1="800" y1="0" x2="800" y2="900" stroke="#57534e" stroke-opacity="0.12" stroke-width="2"/>
    `),
  },
  {
    id: 'city-dusk-horizon',
    label: 'Urban Dusk',
    category: 'city',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#312e81"/>
          <stop offset="50%" stop-color="#9d174d"/>
          <stop offset="85%" stop-color="#fb923c"/>
          <stop offset="100%" stop-color="#fde68a"/>
        </linearGradient>
        <filter id="b"><feGaussianBlur stdDeviation="8"/></filter>
      </defs>
      <rect width="1200" height="900" fill="url(#sky)"/>
      <g filter="url(#b)" fill="#0f172a" opacity="0.65">
        <rect x="0" y="640" width="130" height="260"/>
        <rect x="145" y="570" width="110" height="330"/>
        <rect x="270" y="610" width="160" height="290"/>
        <rect x="460" y="540" width="95" height="360"/>
        <rect x="570" y="630" width="180" height="270"/>
        <rect x="780" y="560" width="140" height="340"/>
        <rect x="940" y="600" width="130" height="300"/>
        <rect x="1080" y="650" width="120" height="250"/>
      </g>
    `),
  },

  // ---- ABSTRACT ----
  {
    id: 'abs-silk-waves',
    label: 'Silk Waves',
    category: 'abstract',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#fff1f2"/>
          <stop offset="100%" stop-color="#e0e7ff"/>
        </linearGradient>
        <linearGradient id="w1" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#fda4af" stop-opacity="0.55"/>
          <stop offset="100%" stop-color="#a5b4fc" stop-opacity="0.55"/>
        </linearGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#bg)"/>
      <path d="M0 320 C320 180 680 480 1200 260 V900 H0 Z" fill="url(#w1)"/>
      <path d="M0 540 C360 400 720 680 1200 470 V900 H0 Z" fill="#ffffff" opacity="0.45"/>
      <path d="M0 700 C400 600 780 790 1200 650 V900 H0 Z" fill="#c7d2fe" opacity="0.5"/>
    `),
  },
  {
    id: 'abs-light-beams',
    label: 'Light Beams',
    category: 'abstract',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#0f172a"/>
          <stop offset="100%" stop-color="#1e293b"/>
        </linearGradient>
        <linearGradient id="beam" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#f97316" stop-opacity="0.4"/>
          <stop offset="100%" stop-color="#f97316" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="beam2" x1="1" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.35"/>
          <stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#g)"/>
      <polygon points="0,0 520,0 1200,720 1200,900 460,900" fill="url(#beam)"/>
      <polygon points="1200,0 740,0 0,680 0,900 620,900" fill="url(#beam2)"/>
    `),
  },
  {
    id: 'abs-pastel-orbs',
    label: 'Pastel Orbs',
    category: 'abstract',
    dataUrl: svgUrl(`
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#faf5ff"/>
          <stop offset="100%" stop-color="#eff6ff"/>
        </linearGradient>
        <filter id="b"><feGaussianBlur stdDeviation="24"/></filter>
      </defs>
      <rect width="1200" height="900" fill="url(#bg)"/>
      <g filter="url(#b)">
        <circle cx="240" cy="240" r="240" fill="#c084fc" opacity="0.42"/>
        <circle cx="980" cy="260" r="260" fill="#38bdf8" opacity="0.38"/>
        <circle cx="620" cy="760" r="280" fill="#fb7185" opacity="0.34"/>
      </g>
    `),
  },
  {
    id: 'abs-luxury-gold',
    label: 'Luxury Gold',
    category: 'abstract',
    dataUrl: svgUrl(`
      <defs>
        <radialGradient id="g" cx="50%" cy="40%" r="72%">
          <stop offset="0%" stop-color="#45331a"/>
          <stop offset="55%" stop-color="#1c1917"/>
          <stop offset="100%" stop-color="#0a0a0a"/>
        </radialGradient>
        <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#fef08a" stop-opacity="0.35"/>
          <stop offset="50%" stop-color="#d97706" stop-opacity="0.18"/>
          <stop offset="100%" stop-color="#78350f" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#g)"/>
      <path d="M0 180 Q400 320 750 120 T1200 220 V380 Q760 220 420 420 T0 340 Z" fill="url(#gold)"/>
      <path d="M0 580 Q420 460 800 660 T1200 540 V740 Q780 820 400 620 T0 740 Z" fill="url(#gold)"/>
    `),
  },
];

/**
 * Computes exact draw rect for both canvas export and live preview consistency.
 */
export function computeBackgroundDrawRect(
  imgW: number,
  imgH: number,
  targetW: number,
  targetH: number,
  settings: BgImageSettings
): { x: number; y: number; w: number; h: number } {
  const safeImgW = Math.max(1, imgW);
  const safeImgH = Math.max(1, imgH);
  const safeTargetW = Math.max(1, targetW);
  const safeTargetH = Math.max(1, targetH);

  let baseW = safeTargetW;
  let baseH = safeTargetH;

  if (settings.fit === 'cover') {
    const imgRatio = safeImgW / safeImgH;
    const targetRatio = safeTargetW / safeTargetH;
    if (imgRatio > targetRatio) {
      baseH = safeTargetH;
      baseW = safeTargetH * imgRatio;
    } else {
      baseW = safeTargetW;
      baseH = safeTargetW / imgRatio;
    }
  } else if (settings.fit === 'contain') {
    const imgRatio = safeImgW / safeImgH;
    const targetRatio = safeTargetW / safeTargetH;
    if (imgRatio > targetRatio) {
      baseW = safeTargetW;
      baseH = safeTargetW / imgRatio;
    } else {
      baseH = safeTargetH;
      baseW = safeTargetH * imgRatio;
    }
  }

  const zoom = Math.max(1, settings.scale / 100);
  const w = baseW * zoom;
  const h = baseH * zoom;
  const x = (safeTargetW - w) / 2 + (settings.offsetX / 100) * safeTargetW;
  const y = (safeTargetH - h) / 2 + (settings.offsetY / 100) * safeTargetH;
  return { x, y, w, h };
}
