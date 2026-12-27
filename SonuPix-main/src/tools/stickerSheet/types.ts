export type StickerPaperId =
  | 'a4-portrait'
  | 'a4-landscape'
  | 'letter-portrait'
  | 'letter-landscape'
  | '4x6-portrait'
  | '6x6-square'
  | 'custom';

export type StickerShape =
  | 'die-cut'
  | 'circle'
  | 'rounded'
  | 'square'
  | 'heart'
  | 'star';

export type StickerLayoutMode = 'auto-pack' | 'freeform';

export type StickerSheetBg = 'white' | 'transparent' | 'kraft' | 'black' | 'custom';

export type CutLineStyle = 'dashed' | 'solid';

export type PrintDpi = 300 | 150;

export type PackSort = 'largest-first' | 'upload-order';

export interface PaperSpec {
  id: StickerPaperId;
  label: string;
  shortLabel: string;
  widthMm: number;
  heightMm: number;
  orientation: 'portrait' | 'landscape';
}

export const PAPER_SPECS: Record<Exclude<StickerPaperId, 'custom'>, PaperSpec> = {
  'a4-portrait': {
    id: 'a4-portrait',
    label: 'A4 Portrait (210 × 297 mm)',
    shortLabel: 'A4 Portrait',
    widthMm: 210,
    heightMm: 297,
    orientation: 'portrait',
  },
  'a4-landscape': {
    id: 'a4-landscape',
    label: 'A4 Landscape (297 × 210 mm)',
    shortLabel: 'A4 Landscape',
    widthMm: 297,
    heightMm: 210,
    orientation: 'landscape',
  },
  'letter-portrait': {
    id: 'letter-portrait',
    label: 'US Letter (8.5 × 11 in)',
    shortLabel: 'US Letter',
    widthMm: 215.9,
    heightMm: 279.4,
    orientation: 'portrait',
  },
  'letter-landscape': {
    id: 'letter-landscape',
    label: 'Letter Landscape (11 × 8.5 in)',
    shortLabel: 'Letter Land.',
    widthMm: 279.4,
    heightMm: 215.9,
    orientation: 'landscape',
  },
  '4x6-portrait': {
    id: '4x6-portrait',
    label: '4×6 Sheet (101.6 × 152.4 mm)',
    shortLabel: '4×6 Photo',
    widthMm: 101.6,
    heightMm: 152.4,
    orientation: 'portrait',
  },
  '6x6-square': {
    id: '6x6-square',
    label: '6×6 Square (152.4 × 152.4 mm)',
    shortLabel: '6×6 Square',
    widthMm: 152.4,
    heightMm: 152.4,
    orientation: 'portrait',
  },
};

export interface StickerItem {
  id: string;
  name: string;
  kind: 'image' | 'text' | 'emoji';
  src: string;
  originalSrc: string;
  naturalWidth: number;
  naturalHeight: number;
  // Text sticker properties (so text badges remain re-editable)
  text?: string;
  textColor?: string;
  textBg?: string;
  fontWeight?: '700' | '900';
  // Flags & per-sticker styling
  bgRemoved: boolean;
  copies: number; // 1..40 for auto-pack
  sizeMm: number; // max dimension (width or height) in mm for auto-pack
  shape: StickerShape | 'sheet-default';
  borderWidthMm: number | null; // null = inherit sheet default
  borderColor: string | null; // null = inherit sheet default
  rotation: number; // -180..180 deg
  flipX: boolean;
  // Freeform coordinates (mm on sheet)
  xMm: number;
  yMm: number;
  wMm: number;
  hMm: number;
  pageIndex: number;
  zIndex: number;
}

export interface StickerSheetSettings {
  paper: StickerPaperId;
  customWidthMm: number;
  customHeightMm: number;
  layoutMode: StickerLayoutMode;
  dpi: PrintDpi;
  marginMm: number;
  gapMm: number;
  defaultShape: StickerShape;
  defaultSizeMm: number;
  borderWidthMm: number;
  borderColor: string;
  cutLineEnabled: boolean;
  cutLineStyle: CutLineStyle;
  cutLineColor: string;
  cutLineOffsetMm: number;
  dropShadow: boolean;
  sheetBg: StickerSheetBg;
  sheetBgColor: string;
  showGrid: boolean;
  snapToGrid: boolean;
  cricutMarks: boolean;
  headerLabel: string;
  packSort: PackSort;
  includeCutLinesInExport: boolean;
}

export interface PlacedSticker {
  placementId: string;
  item: StickerItem;
  pageIndex: number;
  // Outer bounding box on sheet (includes border + cutLineOffset padding)
  xMm: number;
  yMm: number;
  wMm: number;
  hMm: number;
  // Actual padding around artwork inside placement box
  padMm: number;
  rotation: number;
}

export const DEFAULT_STICKER_SETTINGS: StickerSheetSettings = {
  paper: 'a4-portrait',
  customWidthMm: 210,
  customHeightMm: 297,
  layoutMode: 'auto-pack',
  dpi: 300,
  marginMm: 10,
  gapMm: 4,
  defaultShape: 'die-cut',
  defaultSizeMm: 48,
  borderWidthMm: 3,
  borderColor: '#FFFFFF',
  cutLineEnabled: true,
  cutLineStyle: 'dashed',
  cutLineColor: '#94A3B8',
  cutLineOffsetMm: 1,
  dropShadow: true,
  sheetBg: 'white',
  sheetBgColor: '#FFFFFF',
  showGrid: false,
  snapToGrid: true,
  cricutMarks: false,
  headerLabel: '',
  packSort: 'largest-first',
  includeCutLinesInExport: true,
};

export function resolvePaperSpec(settings: StickerSheetSettings): PaperSpec {
  if (settings.paper === 'custom') {
    const w = Math.max(50, Math.min(600, Number(settings.customWidthMm) || 210));
    const h = Math.max(50, Math.min(600, Number(settings.customHeightMm) || 297));
    return {
      id: 'custom',
      label: `Custom (${w} × ${h} mm)`,
      shortLabel: 'Custom',
      widthMm: w,
      heightMm: h,
      orientation: w > h ? 'landscape' : 'portrait',
    };
  }
  return PAPER_SPECS[settings.paper];
}

export function resolveSheetBgHex(settings: StickerSheetSettings): string | null {
  switch (settings.sheetBg) {
    case 'transparent':
      return null;
    case 'kraft':
      return '#D6B892';
    case 'black':
      return '#0F172A';
    case 'custom':
      return settings.sheetBgColor || '#FFFFFF';
    case 'white':
    default:
      return '#FFFFFF';
  }
}

export const SHAPE_OPTIONS: { id: StickerShape; label: string }[] = [
  { id: 'die-cut', label: 'Die-Cut' },
  { id: 'circle', label: 'Circle' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'square', label: 'Square' },
  { id: 'heart', label: 'Heart' },
  { id: 'star', label: 'Star' },
];

export const BORDER_COLOR_SWATCHES = [
  { hex: '#FFFFFF', label: 'White' },
  { hex: '#FFF7ED', label: 'Cream' },
  { hex: '#0F172A', label: 'Black' },
  { hex: '#FCE7F3', label: 'Blush' },
  { hex: '#DCFCE7', label: 'Mint' },
  { hex: '#FEF08A', label: 'Butter' },
  { hex: '#E0F2FE', label: 'Sky' },
];

export const QUICK_EMOJIS = [
  '⭐', '🔥', '❤️', '✨', '🚀', '🎨', '🌸', '🌈',
  '🦋', '🐱', '🐶', '☕', '🍕', '🎉', '💡', '😎',
  '🦄', '🍀', '🎵', '💎', '👑', '🌿', '🍓', '⚡',
];
