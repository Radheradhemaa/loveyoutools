const prefetchedTools = new Set<string>();

const SPECIFIC_PREFETCHERS: Record<string, () => Promise<unknown>> = {
  'background-remover': () => import('../tools/BackgroundRemover'),
  'ai-photo-enhancer': () => import('../tools/AiPhotoEnhancer'),
  'passport-photo-maker': () => import('../tools/PassportPhotoMaker'),
  'a4-photo-sheet-maker': () => import('../tools/A4PhotoSheetMaker'),
  'aadhaar-card-print-layout': () => import('../tools/IdCardPrintStudio'),
  'pan-card-print-maker': () => import('../tools/IdCardPrintStudio'),
  'government-form-photo-checker': () => import('../tools/GovernmentFormPhotoChecker'),
  'image-compressor': () => import('../tools/ImageCompressor'),
  'photo-sign-resizer': () => import('../tools/PhotoSignResizer'),
  'photo-collage-maker': () => import('../tools/PhotoCollageMaker'),
  'image-border-frame-maker': () => import('../tools/ImageBorderFrameMaker'),
  'photo-mosaic-maker': () => import('../tools/PhotoMosaicMaker'),
  'sticker-sheet-maker': () => import('../tools/StickerSheetMaker'),
  'image-to-ascii-art': () => import('../tools/ImageToAsciiArt'),
  'image-watermark-remover': () => import('../tools/ImageWatermarkRemover'),
  'watermark-adder': () => import('../tools/WatermarkAdder'),
  'image-cropper': () => import('../tools/ImageCropper'),
  'image-color-picker': () => import('../tools/ImageColorPicker'),
  'photo-filters': () => import('../tools/PhotoFilters'),
  'image-rotator-flipper': () => import('../tools/RotateFlipImage'),
  'image-to-text': () => import('../tools/ImageToText'),
  'gif-maker': () => import('../tools/GifMaker'),
  'favicon-generator': () => import('../tools/FaviconGenerator'),
  'svg-to-png': () => import('../tools/SvgToPngConverter'),
  'qr-code-generator': () => import('../tools/QrGenerator'),
  'pdf-editor': () => import('../tools/AdvancedPdfEditor'),
  'crop-pdf': () => import('../tools/AdvancedPdfCropper'),
  'word-to-pdf': () => import('../tools/WordToPdfTool'),
  'pdf-metadata-editor': () => import('../tools/PdfMetadataEditor'),
  'pdf-image-extractor': () => import('../tools/PdfImageExtractor'),
  'pdf-grayscale-converter': () => import('../tools/PdfGrayscaleConverter'),
  'add-watermark-to-pdf': () => import('../tools/PdfWatermarkTool'),
  'pdf-watermark': () => import('../tools/PdfWatermarkTool'),
  'pdf-page-number-designer': () => import('../tools/PdfPageNumberDesigner'),
  'pdf-booklet-maker': () => import('../tools/PdfBookletLayoutTools'),
  'pdf-print-layout-optimizer': () => import('../tools/PdfBookletLayoutTools'),
  'pdf-page-size-converter': () => import('../tools/PdfBookletLayoutTools'),
  'pdf-page-reorder-studio': () => import('../tools/PdfOrganizeTools'),
  'pdf-blank-page-remover': () => import('../tools/PdfOrganizeTools'),
  'pdf-to-long-image': () => import('../tools/PdfOrganizeTools'),
  'pdf-redaction-tool': () => import('../tools/PdfSecurityAndContentTools'),
  'pdf-bookmark-generator': () => import('../tools/PdfSecurityAndContentTools'),
  'pdf-to-editable-html': () => import('../tools/PdfSecurityAndContentTools'),
  'pdf-form-filler': () => import('../tools/PdfFormSignCompareTools'),
  'pdf-signature-studio': () => import('../tools/PdfFormSignCompareTools'),
  'pdf-compare-tool': () => import('../tools/PdfFormSignCompareTools'),
  'pdf-invoice-generator': () => import('../tools/PdfInvoiceGenerator'),
};

const fallbackImageTools = () => import('../tools/ImageTools');
const fallbackPdfTools = () => import('../tools/PdfTools');

export function prefetchToolChunk(toolId: string, categoryId?: string) {
  const key = `${toolId}:${categoryId || ''}`;
  if (prefetchedTools.has(key)) return;
  prefetchedTools.add(key);

  const fn =
    SPECIFIC_PREFETCHERS[toolId] ||
    (categoryId === 'pdf' ? fallbackPdfTools : fallbackImageTools);
  void fn().catch(() => {
    prefetchedTools.delete(key);
  });
}
