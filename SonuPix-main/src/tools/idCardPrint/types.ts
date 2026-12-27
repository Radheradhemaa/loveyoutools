export type IdCardVariant = 'aadhaar' | 'pan';

export type PaperPresetId = 'a4-portrait' | 'a4-landscape' | '4x6-portrait' | '4x6-landscape';

export type ArrangementMode = 'side-by-side' | 'stacked' | 'fold-duplex';

export type PrintDpi = 300 | 150;

export type DragAdjustMode = 'pair' | 'individual';

export interface CropRect {
  x: number; // 0..1 of rotated image width
  y: number; // 0..1 of rotated image height
  w: number; // 0..1
  h: number; // 0..1
}

export type FrameFitMode = 'cover' | 'contain' | 'stretch';

export interface CardSideImage {
  src: string;
  name: string;
  naturalWidth: number;
  naturalHeight: number;
  rotation: 0 | 90 | 180 | 270;
  flipX: boolean;
  crop: CropRect | null;
  brightness: number; // 50..150 (%)
  contrast: number; // 50..150 (%)
  fitMode?: FrameFitMode; // 'cover' | 'contain' | 'stretch' (default 'cover')
  zoom?: number; // 0.5..3.0 (default 1)
  panX?: number; // -100..100 % of frame width (default 0)
  panY?: number; // -100..100 % of frame height (default 0)
  stretchX?: number; // 0.6..1.6 horizontal stretch (default 1)
  stretchY?: number; // 0.6..1.6 vertical stretch (default 1)
}

export interface IdCardPair {
  id: string;
  label: string;
  front: CardSideImage | null;
  back: CardSideImage | null;
  copies: number; // 1..5 copies of this card pair
}

export interface BoxOverrideMm {
  dxMm: number;
  dyMm: number;
  scale?: number; // multiplier on computed card size (0.7..1.4)
}

export interface IdCardPrintSettings {
  paper: PaperPresetId;
  arrangement: ArrangementMode;
  scalePercent: number; // 90..125 (100% = exact CR80 85.6 × 54 mm)
  marginMm: number; // 4..25
  pairGapMm: number; // gap between front & back (2..25)
  rowGapMm: number; // gap between card pairs (4..25)
  borderEnabled: boolean;
  borderWidthPx: number; // 1..4
  borderColor: string;
  roundedCorners: boolean;
  cutMarks: boolean;
  showLabels: boolean;
  grayscale: boolean;
  snapToGuides: boolean;
  dragMode: DragAdjustMode;
  dpi: PrintDpi;
}

export const CR80_WIDTH_MM = 85.6;
export const CR80_HEIGHT_MM = 54.0;
export const CR80_RADIUS_MM = 3.18;

export const PAPER_SPECS: Record<
  PaperPresetId,
  {
    label: string;
    shortLabel: string;
    widthMm: number;
    heightMm: number;
    orientation: 'portrait' | 'landscape';
    jsPdfFormat: 'a4' | [number, number];
  }
> = {
  'a4-portrait': {
    label: 'A4 Portrait (210×297 mm)',
    shortLabel: 'A4 Portrait',
    widthMm: 210,
    heightMm: 297,
    orientation: 'portrait',
    jsPdfFormat: 'a4',
  },
  'a4-landscape': {
    label: 'A4 Landscape (297×210 mm)',
    shortLabel: 'A4 Landscape',
    widthMm: 297,
    heightMm: 210,
    orientation: 'landscape',
    jsPdfFormat: 'a4',
  },
  '4x6-portrait': {
    label: '4×6 Photo (101.6×152.4 mm)',
    shortLabel: '4×6 Portrait',
    widthMm: 101.6,
    heightMm: 152.4,
    orientation: 'portrait',
    jsPdfFormat: [101.6, 152.4],
  },
  '4x6-landscape': {
    label: '6×4 Photo (152.4×101.6 mm)',
    shortLabel: '6×4 Landscape',
    widthMm: 152.4,
    heightMm: 101.6,
    orientation: 'landscape',
    jsPdfFormat: [101.6, 152.4],
  },
};

export interface FrameAdjustDefaults {
  fitMode: FrameFitMode;
  zoom: number;
  panX: number;
  panY: number;
  stretchX: number;
  stretchY: number;
}

export interface VariantMeta {
  title: string;
  shortName: string;
  frontLabel: string;
  backLabel: string;
  accentBg: string;
  defaultArrangement: ArrangementMode;
  filenamePrefix: string;
  tip: string;
  defaultFrameAdjust: {
    front: FrameAdjustDefaults;
    back: FrameAdjustDefaults;
  };
}

export const VARIANT_META: Record<IdCardVariant, VariantMeta> = {
  aadhaar: {
    title: 'Aadhaar Card Print Layout',
    shortName: 'Aadhaar',
    frontLabel: 'Aadhaar Front',
    backLabel: 'Aadhaar Back',
    accentBg: '#fff0eb',
    defaultArrangement: 'side-by-side',
    filenamePrefix: 'aadhaar-card-print',
    tip: 'Exact CR80 size (85.6 × 54 mm) fits standard PVC cards and wallets. Drag cards on the sheet to fine-tune positions before printing.',
    defaultFrameAdjust: {
      front: {
        fitMode: 'stretch',
        zoom: 1,
        panX: 0,
        panY: 0,
        stretchX: 1.05,
        stretchY: 1.02,
      },
      back: {
        fitMode: 'stretch',
        zoom: 1.02,
        panX: 0,
        panY: 0,
        stretchX: 1.02,
        stretchY: 1,
      },
    },
  },
  pan: {
    title: 'PAN Card Print Maker',
    shortName: 'PAN Card',
    frontLabel: 'PAN Front',
    backLabel: 'PAN Back',
    accentBg: '#eff6ff',
    defaultArrangement: 'side-by-side',
    filenamePrefix: 'pan-card-print',
    tip: 'Exact CR80 size (85.6 × 54 mm) for sharp front/back PAN Card photocopies and lamination prints. Drag cards on the sheet to adjust placement.',
    defaultFrameAdjust: {
      front: {
        fitMode: 'cover',
        zoom: 1,
        panX: 0,
        panY: 0,
        stretchX: 1,
        stretchY: 1,
      },
      back: {
        fitMode: 'cover',
        zoom: 1,
        panX: 0,
        panY: 0,
        stretchX: 1,
        stretchY: 1,
      },
    },
  },
};

export const DEFAULT_ID_SETTINGS: IdCardPrintSettings = {
  paper: 'a4-portrait',
  arrangement: 'side-by-side',
  scalePercent: 100,
  marginMm: 10,
  pairGapMm: 6,
  rowGapMm: 10,
  borderEnabled: true,
  borderWidthPx: 2,
  borderColor: '#000000',
  roundedCorners: true,
  cutMarks: true,
  showLabels: false,
  grayscale: false,
  snapToGuides: true,
  dragMode: 'pair',
  dpi: 300,
};
