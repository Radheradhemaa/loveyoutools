export type CompressionMode = 'standard' | 'smart' | 'maximum';

export type PageSizeOption = 'auto' | 'a4' | 'letter';

export type OrientationOption = 'auto' | 'portrait' | 'landscape';

export type MarginPreset = 'normal' | 'narrow' | 'custom';

export type LineSpacingOption = 'auto' | number;

export interface CustomMarginsMm {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface OnePageSettings {
  mode: CompressionMode;
  minFontPt: number; // 7 - 12
  pageSize: PageSizeOption;
  orientation: OrientationOption;
  margins: MarginPreset;
  customMarginsMm: CustomMarginsMm;
  lineSpacing: LineSpacingOption;
  preserveFont: boolean;
  preserveColors: boolean;
}

export const DEFAULT_ONE_PAGE_SETTINGS: OnePageSettings = {
  mode: 'smart',
  minFontPt: 8,
  pageSize: 'auto',
  orientation: 'auto',
  margins: 'narrow',
  customMarginsMm: { top: 10, right: 10, bottom: 10, left: 10 },
  lineSpacing: 'auto',
  preserveFont: true,
  preserveColors: true,
};

export interface DocxImageInfo {
  widthPx: number;
  heightPx: number;
  widthEmu: number;
  heightEmu: number;
}

export interface DocxMarginsTwips {
  top: number;
  right: number;
  bottom: number;
  left: number;
  header: number;
  footer: number;
}

export interface DocxAnalysis {
  paragraphs: number;
  emptyParagraphs: number;
  words: number;
  tables: number;
  tableCells: number;
  images: number;
  imageDetails: DocxImageInfo[];
  headers: number;
  footers: number;
  pageBreaks: number;
  sectionBreaks: number;
  listItems: number;
  hyperlinks: number;
  fontsUsed: string[];
  minFontPt: number;
  maxFontPt: number;
  avgFontPt: number;
  hasCustomColors: boolean;
  pageWidthTwips: number;
  pageHeightTwips: number;
  pageSizeLabel: 'A4' | 'Letter' | 'Legal' | 'Custom';
  orientation: 'portrait' | 'landscape';
  margins: DocxMarginsTwips;
  styledParagraphsWithSpacing: number;
  paragraphsWithLineSpacing: number;
}

export interface OptimizationProfile {
  label: string;
  level: number;
  removePageBreaks: boolean;
  collapseEmptyParagraphs: 'none' | 'consecutive' | 'most';
  paragraphSpacingScale: number; // 0.0 - 1.0
  paragraphAfterCapPt: number; // max w:after in pt
  paragraphBeforeCapPt: number; // max w:before in pt
  lineSpacingTarget: number; // multiplier e.g. 1.08
  marginTargetMm: number; // target margin when not custom
  headerFooterMarginMm: number;
  tableCellPadVTwips: number;
  tableCellPadHTwips: number;
  tableRowHeightScale: number;
  imageScale: number; // 0.35 - 1.0 relative cap
  imageMaxHeightRatio: number; // fraction of printable page height
  imageMaxWidthRatio: number; // fraction of printable page width
  fontScale: number; // 0.5 - 1.0
  minFontOverridePt: number;
  indentScale: number;
  forceLandscape: boolean;
  compactTables: boolean;
}

export interface AppliedOptimizationSummary {
  profileLabel: string;
  level: number;
  emptyParagraphsRemoved: number;
  pageBreaksRemoved: number;
  spacingAdjusted: number;
  lineSpacingAdjusted: number;
  marginsChanged: boolean;
  finalMarginsMm: CustomMarginsMm;
  finalPageSize: 'A4' | 'Letter' | 'Custom';
  finalOrientation: 'portrait' | 'landscape';
  finalPageWidthTwips: number;
  finalPageHeightTwips: number;
  tablesAdjusted: number;
  imagesResized: number;
  fontScaleApplied: number;
  effectiveMinFontPt: number;
  estimatedBodyFontPt: number;
  headersFootersTightened: number;
  fontChangedTo: string | null;
  colorsNormalized: number;
  stepsApplied: string[];
}

export interface RenderVerificationResult {
  pageCount: number;
  sectionCount: number;
  fitsOnePage: boolean;
  overflowPx: number;
  firstPageWidthPx: number;
  firstPageHeightPx: number;
  contentBottomPx: number;
  usableBottomPx: number;
  overflowRatio: number; // contentHeight / usableHeight
}

export interface OnePageConversionResult {
  originalBuffer: ArrayBuffer;
  optimizedBuffer: ArrayBuffer;
  optimizedBlob: Blob;
  originalAnalysis: DocxAnalysis;
  optimizedAnalysis: DocxAnalysis;
  originalVerification: RenderVerificationResult;
  optimizedVerification: RenderVerificationResult;
  summary: AppliedOptimizationSummary;
  attemptsRun: number;
  warnings: string[];
  requiresTinyFontWarning: boolean;
  requiresLayoutWarning: boolean;
  fitsOnePage: boolean;
}
