export type StampPresetId =
  | 'round'
  | 'company-seal'
  | 'approved'
  | 'paid'
  | 'rectangular'
  | 'square'
  | 'oval'
  | 'office'
  | 'name'
  | 'address'
  | 'signature'
  | 'date'
  | 'custom';

export type StampShape =
  | 'circle'
  | 'oval'
  | 'rect'
  | 'square'
  | 'badge'
  | 'hexagon'
  | 'octagon'
  | 'starburst';

export type BorderStyle =
  | 'solid'
  | 'dashed'
  | 'dotted'
  | 'double'
  | 'triple'
  | 'thick-thin'
  | 'thin-thick';

export type DividerStyle = 'solid' | 'dashed' | 'double' | 'none';

export type TextCaseMode = 'none' | 'upper' | 'lower' | 'title';
export type TextAlignMode = 'start' | 'middle' | 'end';
export type TextCurveMode = 'straight' | 'curved';

export type StampIcon =
  | 'none'
  | 'star'
  | 'check'
  | 'shield'
  | 'crown'
  | 'globe'
  | 'dots'
  | 'diamond'
  | 'award'
  | 'leaf'
  | 'bolt';

export type DateFormatId = 'dd-mmm-yyyy' | 'dd/mm/yyyy' | 'mm/dd/yyyy' | 'yyyy-mm-dd';

export type SelectableElementId = string; // layer id | 'logo' | 'signature' | 'ornaments'

export interface StampTextLayer {
  id: string;
  label: string;
  text: string;
  visible: boolean;
  isCustom?: boolean;
  fontFamily: string;
  fontWeight: number;
  italic: boolean;
  fontSize: number;
  letterSpacing: number;
  lineHeight: number;
  scaleX: number; // % width stretch (50..180)
  textCase: TextCaseMode;
  align: TextAlignMode;
  color: string; // empty string = inherit stamp ink
  curveMode: TextCurveMode;
  arcRadius: number; // radius for curved text
  arcRadiusY: number; // vertical radius for oval curved text (0 = same as arcRadius)
  arcAngleDeg: number; // angular position offset in degrees (-180..180)
  arcFlip: boolean; // false = top/outward, true = bottom/inward upright
  x: number; // offset X from stamp center
  y: number; // offset Y from stamp center
  rotation: number; // rotation in degrees (-180..180)
  maxWidth: number; // hint width for smart auto-fit on straight text
  maxArcDeg: number; // max arc span in degrees for smart auto-fit on curved text
}

export interface MediaTransform {
  url: string;
  visible: boolean;
  x: number;
  y: number;
  size: number; // width in SVG units
  rotation: number;
  opacity: number; // 0.1..1
  tintWithInk: boolean;
  removeWhiteBg: boolean;
  color: string; // empty = stamp ink
}

export interface OrnamentConfig {
  icon: StampIcon;
  visible: boolean;
  mode: 'pair' | 'single' | 'four';
  size: number;
  radiusX: number;
  radiusY: number;
  offsetX: number;
  offsetY: number;
  rotation: number;
  color: string; // empty = stamp ink
}

export interface StampConfig {
  presetId: StampPresetId;
  shape: StampShape;
  widthMm: number;
  heightMm: number;
  lockAspect: boolean;
  inkColor: string;
  accentColor: string;
  useAccentColor: boolean;
  inkOpacity: number; // 0.2..1
  stampRotation: number; // -45..45
  borderStyle: BorderStyle;
  borderThickness: number;
  innerBorderThickness: number;
  innerBorderGap: number;
  cornerRadius: number;
  scallopCount: number; // for starburst/notary seal
  scallopDepth: number;
  showCenterRing: boolean;
  centerRingRadius: number;
  centerRingThickness: number;
  showDividers: boolean;
  dividerStyle: DividerStyle;
  dividerThickness: number;
  dividerWidthPct: number;
  dividerYTop: number; // offset from center Y
  dividerYBottom: number; // offset from center Y
  inkTexture: boolean;
  distressIntensity: number; // 0..100
  distressSeed: number;
  dateFormat: DateFormatId;
  previewBg: 'checker' | 'white' | 'paper' | 'dark';
  showGuides: boolean;
  snapToCenter: boolean;
  exportScale: 2 | 4 | 6;
  sheetCopies: number;
  layers: StampTextLayer[];
  logo: MediaTransform;
  signature: MediaTransform;
  ornaments: OrnamentConfig;
}

export const STAMP_VIEWBOX: Record<StampShape, { w: number; h: number }> = {
  circle: { w: 360, h: 360 },
  square: { w: 360, h: 360 },
  hexagon: { w: 360, h: 360 },
  octagon: { w: 360, h: 360 },
  starburst: { w: 360, h: 360 },
  oval: { w: 440, h: 270 },
  rect: { w: 440, h: 220 },
  badge: { w: 440, h: 200 },
};

export const STAMP_SHAPES: { id: StampShape; label: string }[] = [
  { id: 'circle', label: 'Circle' },
  { id: 'oval', label: 'Oval' },
  { id: 'rect', label: 'Rectangle' },
  { id: 'square', label: 'Square' },
  { id: 'badge', label: 'Capsule' },
  { id: 'hexagon', label: 'Hexagon' },
  { id: 'octagon', label: 'Octagon' },
  { id: 'starburst', label: 'Notary Seal' },
];

export const BORDER_STYLES: { id: BorderStyle; label: string }[] = [
  { id: 'solid', label: 'Solid' },
  { id: 'double', label: 'Double' },
  { id: 'triple', label: 'Triple' },
  { id: 'thick-thin', label: 'Thick + Thin' },
  { id: 'thin-thick', label: 'Thin + Thick' },
  { id: 'dashed', label: 'Dashed' },
  { id: 'dotted', label: 'Dotted' },
];

export const INK_SWATCHES: { name: string; color: string }[] = [
  { name: 'Royal Blue', color: '#1e40af' },
  { name: 'Rubber Red', color: '#b91c1c' },
  { name: 'Classic Black', color: '#111827' },
  { name: 'Office Green', color: '#047857' },
  { name: 'Deep Violet', color: '#5b21b6' },
  { name: 'Maroon Ink', color: '#881337' },
  { name: 'Navy Slate', color: '#0f172a' },
  { name: 'Teal Stamp', color: '#0f766e' },
];

export const FONT_OPTIONS: { label: string; value: string; widthFactor: number }[] = [
  { label: 'Bold Sans', value: '"Arial Black", Arial, sans-serif', widthFactor: 0.72 },
  { label: 'Clean Sans', value: '"Plus Jakarta Sans", Arial, sans-serif', widthFactor: 0.6 },
  { label: 'Classic Serif', value: 'Georgia, "Times New Roman", serif', widthFactor: 0.6 },
  { label: 'Royal Serif', value: '"Palatino Linotype", "Book Antiqua", Palatino, serif', widthFactor: 0.62 },
  { label: 'Typewriter Mono', value: '"Courier New", monospace', widthFactor: 0.66 },
  { label: 'Condensed Gothic', value: '"Arial Narrow", Impact, sans-serif', widthFactor: 0.48 },
  { label: 'Impact Heavy', value: 'Impact, "Arial Black", sans-serif', widthFactor: 0.56 },
  { label: 'Signature Script', value: '"Brush Script MT", "Segoe Script", Georgia, cursive', widthFactor: 0.54 },
];

export const ICON_OPTIONS: { id: StampIcon; label: string }[] = [
  { id: 'star', label: 'Star' },
  { id: 'check', label: 'Check' },
  { id: 'shield', label: 'Shield' },
  { id: 'crown', label: 'Crown' },
  { id: 'globe', label: 'Globe' },
  { id: 'diamond', label: 'Diamond' },
  { id: 'award', label: 'Award' },
  { id: 'leaf', label: 'Leaf' },
  { id: 'bolt', label: 'Bolt' },
  { id: 'dots', label: 'Three Dots' },
  { id: 'none', label: 'None' },
];

export const STAMP_PRESETS: { id: StampPresetId; label: string; short: string }[] = [
  { id: 'round', label: 'Round Company', short: 'Round' },
  { id: 'company-seal', label: 'Corporate Seal', short: 'Seal' },
  { id: 'approved', label: 'Approved Stamp', short: 'Approved' },
  { id: 'paid', label: 'Paid Stamp', short: 'Paid' },
  { id: 'rectangular', label: 'Received Rect', short: 'Received' },
  { id: 'square', label: 'Certified Copy', short: 'Square' },
  { id: 'oval', label: 'Oval Dispatch', short: 'Oval' },
  { id: 'office', label: 'Office Use Only', short: 'Office' },
  { id: 'name', label: 'Name & Title', short: 'Name' },
  { id: 'address', label: 'Address Block', short: 'Address' },
  { id: 'signature', label: 'Signature Stamp', short: 'Sign' },
  { id: 'date', label: 'Date Stamp', short: 'Date' },
  { id: 'custom', label: 'Blank Custom', short: 'Custom' },
];

const MONTHS_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export function formatStampDate(format: DateFormatId, d = new Date()): string {
  const day = String(d.getDate()).padStart(2, '0');
  const monNum = String(d.getMonth() + 1).padStart(2, '0');
  const monStr = MONTHS_SHORT[d.getMonth()];
  const year = String(d.getFullYear());
  if (format === 'dd/mm/yyyy') return `${day}/${monNum}/${year}`;
  if (format === 'mm/dd/yyyy') return `${monNum}/${day}/${year}`;
  if (format === 'yyyy-mm-dd') return `${year}-${monNum}-${day}`;
  return `${day} ${monStr} ${year}`;
}

export function applyTextCase(text: string, mode: TextCaseMode): string {
  if (mode === 'upper') return text.toUpperCase();
  if (mode === 'lower') return text.toLowerCase();
  if (mode === 'title') {
    return text.replace(/\b([a-zA-Z])(\w*)/g, (_, first: string, rest: string) => {
      return first.toUpperCase() + rest.toLowerCase();
    });
  }
  return text;
}

export function estimateTextWidth(layer: StampTextLayer): number {
  const content = applyTextCase(layer.text, layer.textCase);
  const lines = content.split('\n');
  const fontMeta = FONT_OPTIONS.find((f) => f.value === layer.fontFamily) || FONT_OPTIONS[0];
  const weightBoost = layer.fontWeight >= 800 ? 1.07 : layer.fontWeight >= 700 ? 1.03 : 1;
  const maxLineLen = lines.reduce((m, l) => Math.max(m, l.length), 0);
  if (maxLineLen === 0) return 0;
  const baseCharW = layer.fontSize * fontMeta.widthFactor * weightBoost;
  return (maxLineLen * baseCharW + Math.max(0, maxLineLen - 1) * layer.letterSpacing) * (layer.scaleX / 100);
}

/**
 * Smart auto-fit: shrinks fontSize (and gently tightens spacing if very long)
 * so text never clips or overlaps its ring arc or box width.
 */
export function autoFitTextLayer(layer: StampTextLayer): StampTextLayer {
  const content = applyTextCase(layer.text, layer.textCase).trim();
  if (!content) return layer;

  const targetLen =
    layer.curveMode === 'curved'
      ? ((Math.max(40, layer.maxArcDeg) * Math.PI) / 180) *
        ((layer.arcRadius + (layer.arcRadiusY > 0 ? layer.arcRadiusY : layer.arcRadius)) / 2)
      : Math.max(40, layer.maxWidth);

  const curWidth = estimateTextWidth(layer);
  if (curWidth <= 0) return layer;

  const ratio = (targetLen * 0.92) / curWidth;
  if (ratio >= 0.98 && ratio <= 1.25) return layer;

  const minSize = layer.curveMode === 'curved' ? 9 : 8;
  const maxSize = layer.curveMode === 'curved' ? 28 : 48;
  const nextFontSize = Math.max(minSize, Math.min(maxSize, Math.round(layer.fontSize * Math.min(ratio, 1.35) * 10) / 10));
  let nextSpacing = layer.letterSpacing;
  if (ratio < 0.72) {
    nextSpacing = Math.max(0, Math.round(layer.letterSpacing * 0.55 * 10) / 10);
  }
  return { ...layer, fontSize: nextFontSize, letterSpacing: nextSpacing };
}

export function createBaseLayer(overrides: Partial<StampTextLayer> & Pick<StampTextLayer, 'id' | 'label' | 'text'>): StampTextLayer {
  return {
    visible: true,
    fontFamily: '"Arial Black", Arial, sans-serif',
    fontWeight: 800,
    italic: false,
    fontSize: 16,
    letterSpacing: 1.5,
    lineHeight: 1.2,
    scaleX: 100,
    textCase: 'none',
    align: 'middle',
    color: '',
    curveMode: 'straight',
    arcRadius: 124,
    arcRadiusY: 0,
    arcAngleDeg: 0,
    arcFlip: false,
    x: 0,
    y: 0,
    rotation: 0,
    maxWidth: 260,
    maxArcDeg: 156,
    ...overrides,
  };
}

export function createDefaultLayers(shape: StampShape): StampTextLayer[] {
  if (shape === 'circle' || shape === 'hexagon' || shape === 'octagon' || shape === 'starburst') {
    return [
      createBaseLayer({
        id: 'top',
        label: 'Top Curved',
        text: 'BRIGHTWAVE SOLUTIONS PVT. LTD.',
        fontSize: 15.5,
        letterSpacing: 1.8,
        curveMode: 'curved',
        arcRadius: 121,
        arcAngleDeg: 0,
        arcFlip: false,
        maxArcDeg: 164,
      }),
      createBaseLayer({
        id: 'bottom',
        label: 'Bottom Curved',
        text: 'PUNE • MAHARASHTRA • INDIA',
        fontSize: 14,
        letterSpacing: 1.8,
        curveMode: 'curved',
        arcRadius: 132,
        arcAngleDeg: 0,
        arcFlip: true,
        maxArcDeg: 152,
      }),
      createBaseLayer({
        id: 'center',
        label: 'Center Main',
        text: 'APPROVED',
        fontSize: 23,
        letterSpacing: 1.4,
        x: 0,
        y: 2,
        maxWidth: 165,
      }),
      createBaseLayer({
        id: 'sub',
        label: 'Sub Text',
        text: 'Authorized Signatory',
        fontSize: 11.5,
        fontWeight: 700,
        letterSpacing: 0.6,
        x: 0,
        y: 28,
        maxWidth: 150,
      }),
      createBaseLayer({
        id: 'date',
        label: 'Date Line',
        text: formatStampDate('dd-mmm-yyyy'),
        visible: false,
        fontSize: 16,
        letterSpacing: 1.2,
        x: 0,
        y: -26,
        maxWidth: 145,
      }),
    ];
  }

  if (shape === 'oval') {
    return [
      createBaseLayer({
        id: 'top',
        label: 'Top Curved',
        text: 'BRIGHTWAVE ENTERPRISES',
        fontSize: 16,
        letterSpacing: 1.8,
        curveMode: 'curved',
        arcRadius: 158,
        arcRadiusY: 82,
        arcAngleDeg: 0,
        arcFlip: false,
        maxArcDeg: 154,
      }),
      createBaseLayer({
        id: 'bottom',
        label: 'Bottom Curved',
        text: 'MUMBAI • INDIA',
        fontSize: 14,
        letterSpacing: 1.8,
        curveMode: 'curved',
        arcRadius: 164,
        arcRadiusY: 92,
        arcAngleDeg: 0,
        arcFlip: true,
        maxArcDeg: 144,
      }),
      createBaseLayer({
        id: 'center',
        label: 'Center Main',
        text: 'DISPATCHED',
        fontSize: 26,
        letterSpacing: 1.6,
        x: 0,
        y: 4,
        maxWidth: 230,
      }),
      createBaseLayer({
        id: 'sub',
        label: 'Sub Text',
        text: 'Quality Checked',
        fontSize: 12,
        fontWeight: 700,
        letterSpacing: 0.8,
        x: 0,
        y: 30,
        maxWidth: 190,
      }),
      createBaseLayer({
        id: 'date',
        label: 'Date Line',
        text: formatStampDate('dd-mmm-yyyy'),
        visible: false,
        fontSize: 13,
        letterSpacing: 1,
        x: 0,
        y: -24,
        maxWidth: 160,
      }),
    ];
  }

  if (shape === 'square') {
    return [
      createBaseLayer({
        id: 'top',
        label: 'Top Header',
        text: 'CERTIFIED TRUE COPY',
        fontSize: 15,
        letterSpacing: 1.4,
        x: 0,
        y: -96,
        maxWidth: 270,
      }),
      createBaseLayer({
        id: 'bottom',
        label: 'Bottom Footer',
        text: 'ORIGINAL VERIFIED',
        fontSize: 13.5,
        fontWeight: 700,
        letterSpacing: 1.2,
        x: 0,
        y: 100,
        maxWidth: 270,
      }),
      createBaseLayer({
        id: 'center',
        label: 'Center Main',
        text: 'ATTESTED',
        fontSize: 28,
        letterSpacing: 1.8,
        x: 0,
        y: 18,
        maxWidth: 260,
      }),
      createBaseLayer({
        id: 'sub',
        label: 'Sub Text',
        text: 'Office Use Only',
        fontSize: 12.5,
        fontWeight: 700,
        letterSpacing: 0.6,
        x: 0,
        y: 48,
        maxWidth: 250,
      }),
      createBaseLayer({
        id: 'date',
        label: 'Date Line',
        text: formatStampDate('dd-mmm-yyyy'),
        visible: false,
        fontSize: 13,
        letterSpacing: 1,
        x: 0,
        y: -52,
        maxWidth: 200,
      }),
    ];
  }

  // rect or badge
  const isBadge = shape === 'badge';
  return [
    createBaseLayer({
      id: 'top',
      label: 'Top Header',
      text: isBadge ? 'VERIFIED OFFICIAL' : 'PAID & VERIFIED',
      fontSize: 14.5,
      letterSpacing: 1.5,
      x: 0,
      y: isBadge ? -42 : -46,
      maxWidth: isBadge ? 290 : 350,
    }),
    createBaseLayer({
      id: 'bottom',
      label: 'Bottom Footer',
      text: 'ACCOUNTS DEPARTMENT',
      fontSize: 12.5,
      fontWeight: 700,
      letterSpacing: 1.2,
      x: 0,
      y: isBadge ? 48 : 66,
      maxWidth: isBadge ? 280 : 350,
    }),
    createBaseLayer({
      id: 'center',
      label: 'Center Main',
      text: 'RECEIVED',
      fontSize: 30,
      letterSpacing: 2,
      x: 0,
      y: 4,
      maxWidth: 340,
    }),
    createBaseLayer({
      id: 'sub',
      label: 'Sub Text',
      text: 'Thank You',
      fontSize: 12.5,
      fontWeight: 700,
      letterSpacing: 0.8,
      x: 0,
      y: 30,
      maxWidth: 310,
    }),
    createBaseLayer({
      id: 'date',
      label: 'Date Line',
      text: formatStampDate('dd-mmm-yyyy'),
      visible: false,
      fontSize: 14,
      letterSpacing: 1,
      x: 0,
      y: -22,
      maxWidth: 280,
    }),
  ];
}

export const INITIAL_STAMP: StampConfig = {
  presetId: 'round',
  shape: 'circle',
  widthMm: 45,
  heightMm: 45,
  lockAspect: true,
  inkColor: '#1e40af',
  accentColor: '#b91c1c',
  useAccentColor: false,
  inkOpacity: 1,
  stampRotation: 0,
  borderStyle: 'double',
  borderThickness: 4,
  innerBorderThickness: 1.8,
  innerBorderGap: 12,
  cornerRadius: 12,
  scallopCount: 28,
  scallopDepth: 9,
  showCenterRing: true,
  centerRingRadius: 96,
  centerRingThickness: 1.8,
  showDividers: false,
  dividerStyle: 'solid',
  dividerThickness: 2,
  dividerWidthPct: 76,
  dividerYTop: -26,
  dividerYBottom: 26,
  inkTexture: true,
  distressIntensity: 32,
  distressSeed: 7,
  dateFormat: 'dd-mmm-yyyy',
  previewBg: 'checker',
  showGuides: true,
  snapToCenter: true,
  exportScale: 4,
  sheetCopies: 12,
  layers: createDefaultLayers('circle'),
  logo: {
    url: '',
    visible: true,
    x: 0,
    y: -36,
    size: 56,
    rotation: 0,
    opacity: 0.94,
    tintWithInk: true,
    removeWhiteBg: true,
    color: '',
  },
  signature: {
    url: '',
    visible: true,
    x: 0,
    y: 4,
    size: 165,
    rotation: 0,
    opacity: 0.95,
    tintWithInk: true,
    removeWhiteBg: true,
    color: '',
  },
  ornaments: {
    icon: 'star',
    visible: true,
    mode: 'pair',
    size: 15,
    radiusX: 125,
    radiusY: 0,
    offsetX: 0,
    offsetY: 0,
    rotation: 0,
    color: '',
  },
};

export function buildPresetConfig(presetId: StampPresetId, prev: StampConfig): StampConfig {
  const today = formatStampDate(prev.dateFormat);
  const cloneBase = (shape: StampShape): StampConfig => {
    const vb = STAMP_VIEWBOX[shape];
    const widthMm = shape === 'circle' || shape === 'square' || shape === 'hexagon' || shape === 'octagon' || shape === 'starburst' ? 45 : shape === 'oval' ? 52 : 60;
    const heightMm = Math.round(widthMm * (vb.h / vb.w));
    return {
      ...prev,
      presetId,
      shape,
      widthMm,
      heightMm,
      lockAspect: true,
      stampRotation: 0,
      layers: createDefaultLayers(shape),
      showDividers: shape === 'rect' || shape === 'square' || shape === 'badge',
      showCenterRing: shape === 'circle' || shape === 'starburst' || shape === 'octagon' || shape === 'hexagon',
    };
  };

  if (presetId === 'round') {
    const next = cloneBase('circle');
    next.borderStyle = 'double';
    next.ornaments = { ...next.ornaments, icon: 'star', visible: true, mode: 'pair', radiusX: 125, radiusY: 0 };
    return next;
  }
  if (presetId === 'company-seal') {
    const next = cloneBase('starburst');
    next.borderStyle = 'double';
    next.inkColor = '#1e40af';
    next.ornaments = { ...next.ornaments, icon: 'shield', visible: true, mode: 'pair', radiusX: 122 };
    next.layers = next.layers.map((l) => {
      if (l.id === 'top') return { ...l, text: 'CORPORATE SEAL • BRIGHTWAVE LTD.', arcRadius: 118 };
      if (l.id === 'bottom') return { ...l, text: 'INCORPORATED IN INDIA • EST. 2021', arcRadius: 128 };
      if (l.id === 'center') return { ...l, text: 'COMMON\nSEAL', fontSize: 20, y: -4 };
      if (l.id === 'sub') return { ...l, text: 'REG. NO. 102938', y: 34 };
      return l;
    });
    return next;
  }
  if (presetId === 'approved') {
    const next = cloneBase('rect');
    next.inkColor = '#047857';
    next.stampRotation = -10;
    next.borderStyle = 'double';
    next.showDividers = false;
    next.layers = next.layers.map((l) => {
      if (l.id === 'top') return { ...l, text: 'QUALITY ASSURANCE', y: -42, fontSize: 13 };
      if (l.id === 'center') return { ...l, text: 'APPROVED', fontSize: 42, letterSpacing: 3, y: 8 };
      if (l.id === 'sub') return { ...l, text: today, y: 40, fontSize: 13 };
      if (l.id === 'bottom') return { ...l, visible: false };
      return l;
    });
    return next;
  }
  if (presetId === 'paid') {
    const next = cloneBase('badge');
    next.inkColor = '#b91c1c';
    next.stampRotation = -12;
    next.borderStyle = 'double';
    next.showDividers = true;
    next.dividerYTop = -28;
    next.dividerYBottom = 28;
    next.layers = next.layers.map((l) => {
      if (l.id === 'top') return { ...l, text: 'PAYMENT RECEIVED', y: -46, fontSize: 13 };
      if (l.id === 'center') return { ...l, text: 'PAID', fontSize: 46, letterSpacing: 6, y: 12 };
      if (l.id === 'sub') return { ...l, visible: false };
      if (l.id === 'bottom') return { ...l, text: today, y: 52, fontSize: 13.5 };
      return l;
    });
    return next;
  }
  if (presetId === 'rectangular') {
    const next = cloneBase('rect');
    next.borderStyle = 'double';
    next.dividerYTop = -30;
    next.dividerYBottom = 46;
    return next;
  }
  if (presetId === 'square') {
    const next = cloneBase('square');
    next.borderStyle = 'double';
    next.showCenterRing = false;
    next.showDividers = true;
    next.dividerYTop = -68;
    next.dividerYBottom = 72;
    next.ornaments = { ...next.ornaments, icon: 'check', visible: true, mode: 'single', radiusX: 0, offsetY: -28, size: 28 };
    return next;
  }
  if (presetId === 'oval') {
    const next = cloneBase('oval');
    next.borderStyle = 'double';
    next.showDividers = false;
    next.showCenterRing = false;
    next.ornaments = { ...next.ornaments, icon: 'star', visible: true, mode: 'pair', radiusX: 160, radiusY: 0, offsetY: 0, size: 13 };
    return next;
  }
  if (presetId === 'office') {
    const next = cloneBase('rect');
    next.inkColor = '#111827';
    next.borderStyle = 'thick-thin';
    next.dividerYTop = -32;
    next.dividerYBottom = 42;
    next.layers = next.layers.map((l) => {
      if (l.id === 'top') return { ...l, text: 'HEAD OFFICE • ADMIN', y: -50 };
      if (l.id === 'center') return { ...l, text: 'FOR OFFICE USE ONLY', fontSize: 22, y: 4 };
      if (l.id === 'sub') return { ...l, text: 'Ref No: _______________', y: 28, fontSize: 12 };
      if (l.id === 'bottom') return { ...l, text: 'INTERNAL RECORD', y: 65 };
      return l;
    });
    return next;
  }
  if (presetId === 'name') {
    const next = cloneBase('rect');
    next.inkColor = '#1e40af';
    next.borderStyle = 'solid';
    next.showDividers = false;
    next.layers = next.layers.map((l) => {
      if (l.id === 'top') return { ...l, visible: false };
      if (l.id === 'center') return { ...l, text: 'AARAV MEHTA', fontSize: 28, y: -12 };
      if (l.id === 'sub') return { ...l, text: 'Managing Director\nBrightwave Solutions Pvt. Ltd.', fontSize: 13.5, y: 20, lineHeight: 1.35 };
      if (l.id === 'bottom') return { ...l, visible: false };
      return l;
    });
    return next;
  }
  if (presetId === 'address') {
    const next = cloneBase('rect');
    next.inkColor = '#111827';
    next.borderStyle = 'dashed';
    next.showDividers = true;
    next.dividerYTop = -34;
    next.dividerYBottom = 50;
    next.layers = next.layers.map((l) => {
      if (l.id === 'top') return { ...l, text: 'BRIGHTWAVE SOLUTIONS PVT. LTD.', fontSize: 15, y: -52 };
      if (l.id === 'center') return { ...l, text: '204 MG Road, Camp\nPune - 411001, Maharashtra', fontSize: 16, fontWeight: 700, y: -4, lineHeight: 1.4 };
      if (l.id === 'sub') return { ...l, text: 'Ph: +91 98765 43210', fontSize: 12.5, y: 34 };
      if (l.id === 'bottom') return { ...l, text: 'hello@brightwave.example', y: 69 };
      return l;
    });
    return next;
  }
  if (presetId === 'signature') {
    const next = cloneBase('rect');
    next.inkColor = '#1e40af';
    next.borderStyle = 'double';
    next.showDividers = true;
    next.dividerYTop = -44;
    next.dividerYBottom = 46;
    next.layers = next.layers.map((l) => {
      if (l.id === 'top') return { ...l, text: 'FOR BRIGHTWAVE SOLUTIONS', fontSize: 14, y: -62 };
      if (l.id === 'center') return { ...l, text: 'Aarav Mehta', fontFamily: '"Brush Script MT", "Segoe Script", Georgia, cursive', italic: true, fontSize: 34, fontWeight: 600, y: 10, visible: !prev.signature.url };
      if (l.id === 'sub') return { ...l, visible: false };
      if (l.id === 'bottom') return { ...l, text: 'AUTHORISED SIGNATORY', y: 67 };
      return l;
    });
    return next;
  }
  if (presetId === 'date') {
    const next = cloneBase('circle');
    next.inkColor = '#b91c1c';
    next.borderStyle = 'double';
    next.showDividers = true;
    next.showCenterRing = true;
    next.dividerYTop = -24;
    next.dividerYBottom = 24;
    next.dividerWidthPct = 46;
    next.layers = next.layers.map((l) => {
      if (l.id === 'top') return { ...l, text: 'RECEIVED WITH THANKS', arcRadius: 121 };
      if (l.id === 'bottom') return { ...l, text: 'ACCOUNTS DESK', arcRadius: 132 };
      if (l.id === 'center') return { ...l, visible: false };
      if (l.id === 'sub') return { ...l, text: 'VERIFIED', y: 46, fontSize: 11 };
      if (l.id === 'date') return { ...l, visible: true, text: today, y: 4, fontSize: 20 };
      return l;
    });
    return next;
  }

  const next = cloneBase('circle');
  next.layers = next.layers.map((l) => {
    if (l.id === 'top') return { ...l, text: 'YOUR TOP TEXT' };
    if (l.id === 'bottom') return { ...l, text: 'YOUR BOTTOM TEXT' };
    if (l.id === 'center') return { ...l, text: 'CUSTOM' };
    if (l.id === 'sub') return { ...l, text: 'Editable Seal' };
    return l;
  });
  return next;
}

export function normalizeLoadedStamp(raw: unknown): StampConfig {
  if (!raw || typeof raw !== 'object') return INITIAL_STAMP;
  const obj = raw as Partial<StampConfig>;
  if (!Array.isArray(obj.layers) || !obj.logo || !obj.signature || !obj.ornaments) {
    return INITIAL_STAMP;
  }
  return {
    ...INITIAL_STAMP,
    ...obj,
    logo: { ...INITIAL_STAMP.logo, ...obj.logo },
    signature: { ...INITIAL_STAMP.signature, ...obj.signature },
    ornaments: { ...INITIAL_STAMP.ornaments, ...obj.ornaments },
    layers: obj.layers.map((l, idx) =>
      createBaseLayer({
        ...l,
        id: l.id || `layer-${idx}`,
        label: l.label || `Text ${idx + 1}`,
        text: typeof l.text === 'string' ? l.text : '',
      })
    ),
  };
}

/**
 * Simple luminance contrast helper to warn users when ink is too pale on white paper.
 */
export function isLowContrastOnWhite(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.78;
}
