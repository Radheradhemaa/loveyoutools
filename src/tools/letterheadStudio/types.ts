export type LetterheadSourceKind = 'pdf' | 'image';

export type ContentSourceKind = 'text' | 'docx' | 'pdf';

export type FitMode = 'standard' | 'smart' | 'compact';

export type LetterheadPageMode = 'all-pages' | 'first-page-only' | 'different-subsequent';

export type PageSizeKey = 'a4' | 'a5' | 'letter' | 'legal' | 'custom';

export type OrientationKey = 'portrait' | 'landscape';

export interface MarginsMm {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface DetectedRegions {
  hasHeader: boolean;
  hasFooter: boolean;
  hasLogo: boolean;
  hasSideBorders: boolean;
  hasWatermark: boolean;
  headerHeightPct: number;
  footerHeightPct: number;
  leftWidthPct: number;
  rightWidthPct: number;
}

export interface LetterheadAsset {
  id: string;
  name: string;
  kind: LetterheadSourceKind;
  mimeType: string;
  fileSizeBytes: number;
  pageCount: number;
  widthPt: number;
  heightPt: number;
  widthMm: number;
  heightMm: number;
  rawBytes: ArrayBuffer;
  previewDataUrl: string; // First page preview PNG/JPEG data URL
  continuationPreviewDataUrl: string | null; // Optional page 2 preview
  continuationRawBytes?: ArrayBuffer | null; // Optional separate continuation file
  continuationKind?: LetterheadSourceKind | null;
  continuationMimeType?: string | null;
  detectedMarginsMm: MarginsMm;
  detectedRegions: DetectedRegions;
  detectionConfidence: 'high' | 'medium' | 'low';
  detectionNote: string;
  imageFit?: 'cover' | 'contain';
  savedAt?: number;
}

export interface StudioHistorySnapshot {
  marginsMm: MarginsMm;
  offsetXmm: number;
  offsetYmm: number;
  scalePct: number;
}

export interface StudioSettings {
  fitMode: FitMode;
  pageSize: PageSizeKey;
  customWidthMm: number;
  customHeightMm: number;
  orientation: OrientationKey;
  letterheadMode: LetterheadPageMode;
  physicalPrintMode: boolean; // Do NOT print uploaded letterhead background!
  showPhysicalReference: boolean; // Show faint background in preview only
  marginsMm: MarginsMm;
  offsetXmm: number;
  offsetYmm: number;
  scalePct: number; // 50 - 130
  allowOverlap: boolean;
  showSafeGuides: boolean;
  colorMode: 'color' | 'grayscale';
  printQuality: 'standard' | 'high';
  duplexMode: 'single' | 'double';
  showPageNumbers: boolean;
  showDateStamp: boolean;
  dateText: string;
  signatureName: string;
  signatureTitle: string;
  signatureDataUrl: string | null;
  signatureAlign: 'left' | 'right';
  confidentialStamp: boolean;
  watermarkText: string;
  imagePosition: 'contain' | 'cover';
  autoAdjustOnUpload: boolean;
  autoTextFontPt: number | null;
  autoTextLineHeight: number | null;
  autoTrimPdfMargins: boolean;
  textFontFamily: string;
  textFontSizePt: number;
  textLineHeight: number;
  textColor: string;
  textAlign: 'left' | 'center' | 'right' | 'justify';
  textParaSpacingPx: number;
}

export interface PdfCropBoxNorm {
  x0: number; // 0..1 from left
  y0: number; // 0..1 from top
  x1: number; // 0..1 from left
  y1: number; // 0..1 from top
}

export const PAGE_SIZES_MM: Record<Exclude<PageSizeKey, 'custom'>, { w: number; h: number; label: string }> = {
  a4: { w: 210, h: 297, label: 'A4 (210 × 297 mm)' },
  a5: { w: 148, h: 210, label: 'A5 (148 × 210 mm)' },
  letter: { w: 215.9, h: 279.4, label: 'Letter (8.5 × 11 in)' },
  legal: { w: 215.9, h: 355.6, label: 'Legal (8.5 × 14 in)' },
};

export const MM_TO_PT = 72 / 25.4;
export const PT_TO_MM = 25.4 / 72;
export const MM_TO_PX_96 = 96 / 25.4;

export function getTargetPageDimsMm(settings: Pick<StudioSettings, 'pageSize' | 'customWidthMm' | 'customHeightMm' | 'orientation'>): { w: number; h: number } {
  const base =
    settings.pageSize === 'custom'
      ? {
          w: Math.max(80, Math.min(450, Number(settings.customWidthMm) || 210)),
          h: Math.max(80, Math.min(600, Number(settings.customHeightMm) || 297)),
        }
      : PAGE_SIZES_MM[settings.pageSize];
  const shortSide = Math.min(base.w, base.h);
  const longSide = Math.max(base.w, base.h);
  return settings.orientation === 'landscape'
    ? { w: longSide, h: shortSide }
    : { w: shortSide, h: longSide };
}

export function createDefaultStudioSettings(): StudioSettings {
  const today = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  return {
    fitMode: 'smart',
    pageSize: 'a4',
    customWidthMm: 210,
    customHeightMm: 297,
    orientation: 'portrait',
    letterheadMode: 'all-pages',
    physicalPrintMode: false,
    showPhysicalReference: true,
    marginsMm: { top: 42.5, right: 15, bottom: 26.5, left: 15 },
    offsetXmm: 0,
    offsetYmm: 0,
    scalePct: 100,
    allowOverlap: false,
    showSafeGuides: true,
    colorMode: 'color',
    printQuality: 'high',
    duplexMode: 'single',
    showPageNumbers: false,
    showDateStamp: false,
    dateText: today,
    signatureName: '',
    signatureTitle: '',
    signatureDataUrl: null,
    signatureAlign: 'right',
    confidentialStamp: false,
    watermarkText: '',
    imagePosition: 'contain',
    autoAdjustOnUpload: true,
    autoTextFontPt: null,
    autoTextLineHeight: null,
    autoTrimPdfMargins: true,
    textFontFamily: 'Calibri, "Segoe UI", Arial, sans-serif',
    textFontSizePt: 10.5,
    textLineHeight: 1.45,
    textColor: '#18181b',
    textAlign: 'left',
    textParaSpacingPx: 8,
  };
}

export interface BatchDocItem {
  id: string;
  name: string;
  kind: ContentSourceKind;
  sizeBytes: number;
  buffer?: ArrayBuffer;
  htmlContent?: string;
  pageCount: number;
  status: 'ready' | 'processing' | 'done' | 'error';
  error?: string;
}

export interface QualityIssue {
  severity: 'ok' | 'warning' | 'error';
  title: string;
  detail: string;
}

export interface RenderedOverlayPage {
  pageNumber: number;
  widthPx: number;
  heightPx: number;
  dataUrl: string; // Transparent PNG overlay (content only, NO letterhead)
  sourceKind: 'text' | 'docx';
}

export interface ComposedPreviewData {
  pageCount: number;
  sourcePageCount: number;
  targetWidthMm: number;
  targetHeightMm: number;
  overlayPages: RenderedOverlayPage[]; // For text & docx preview overlays
  pdfSourceThumbnails: string[]; // For PDF content preview overlays
  pdfCropBoxNorm?: PdfCropBoxNorm | null; // Optional trimmed ink box for uploaded PDF
  optimizedDocxBuffer: ArrayBuffer | null;
  effectiveScalePct: number;
  estimatedFontPt: number | null;
  qualityIssues: QualityIssue[];
}
