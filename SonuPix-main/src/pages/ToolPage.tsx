import { useParams, Link, useOutletContext } from 'react-router-dom';
import { Share2, Copy, CheckCircle2, ArrowLeft, Moon, Sun } from 'lucide-react';
import { tools } from '../data/tools';
import { useState, useEffect, useRef, lazy, Suspense, type ComponentType } from 'react';
import SEO from '../components/SEO';
import { getToolSeoProfile } from '../utils/seoCopy.js';
import type { LayoutOutletContext } from '../components/Layout';

function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  retries = 2
) {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await factory();
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        }
      }
    }
    const reloadKey = 'chunk_reload_attempted';
    try {
      if (!sessionStorage.getItem(reloadKey)) {
        sessionStorage.setItem(reloadKey, '1');
        window.location.reload();
        return new Promise<{ default: T }>(() => {});
      }
      sessionStorage.removeItem(reloadKey);
    } catch {
      // Ignore sessionStorage restrictions
    }
    throw lastError;
  });
}

// Lazy load ONLY the 26 image tool components
const ImageCompressor = lazyWithRetry(() => import('../tools/ImageCompressor'));
const BackgroundRemover = lazyWithRetry(() => import('../tools/BackgroundRemover'));
const AiPhotoEnhancer = lazyWithRetry(() => import('../tools/AiPhotoEnhancer'));
const PassportPhotoMaker = lazyWithRetry(() => import('../tools/PassportPhotoMaker'));
const A4PhotoSheetMaker = lazyWithRetry(() => import('../tools/A4PhotoSheetMaker'));
const IdCardPrintStudio = lazyWithRetry(() => import('../tools/IdCardPrintStudio'));
const GovernmentFormPhotoChecker = lazyWithRetry(() => import('../tools/GovernmentFormPhotoChecker'));
const PhotoSignResizer = lazyWithRetry(() => import('../tools/PhotoSignResizer'));
const ImageTools = lazyWithRetry(() => import('../tools/ImageTools'));
const ImageCropper = lazyWithRetry(() => import('../tools/ImageCropper'));
const ImageColorPicker = lazyWithRetry(() => import('../tools/ImageColorPicker'));
const PhotoFilters = lazyWithRetry(() => import('../tools/PhotoFilters'));
const RotateFlipImage = lazyWithRetry(() => import('../tools/RotateFlipImage'));
const ImageToText = lazyWithRetry(() => import('../tools/ImageToText'));
const GifMaker = lazyWithRetry(() => import('../tools/GifMaker'));
const FaviconGenerator = lazyWithRetry(() => import('../tools/FaviconGenerator'));
const SvgToPngConverter = lazyWithRetry(() => import('../tools/SvgToPngConverter'));
const PhotoCollageMaker = lazyWithRetry(() => import('../tools/PhotoCollageMaker'));
const ImageBorderFrameMaker = lazyWithRetry(() => import('../tools/ImageBorderFrameMaker'));
const PhotoMosaicMaker = lazyWithRetry(() => import('../tools/PhotoMosaicMaker'));
const StickerSheetMaker = lazyWithRetry(() => import('../tools/StickerSheetMaker'));
const ImageToAsciiArt = lazyWithRetry(() => import('../tools/ImageToAsciiArt'));
const ImageWatermarkRemover = lazyWithRetry(() => import('../tools/ImageWatermarkRemover'));
const WatermarkAdder = lazyWithRetry(() => import('../tools/WatermarkAdder'));
const QrGenerator = lazyWithRetry(() => import('../tools/QrGenerator'));
const PdfTools = lazyWithRetry(() => import('../tools/PdfTools'));
const WordToPdfTool = lazyWithRetry(() => import('../tools/WordToPdfTool'));
const AdvancedPdfEditor = lazyWithRetry(() => import('../tools/AdvancedPdfEditor'));
const AdvancedPdfCropper = lazyWithRetry(() => import('../tools/AdvancedPdfCropper'));
const PdfMetadataEditor = lazyWithRetry(() => import('../tools/PdfMetadataEditor'));
const PdfImageExtractor = lazyWithRetry(() => import('../tools/PdfImageExtractor'));
const PdfGrayscaleConverter = lazyWithRetry(() => import('../tools/PdfGrayscaleConverter'));
const PdfWatermarkTool = lazyWithRetry(() => import('../tools/PdfWatermarkTool'));
const PdfPageNumberDesigner = lazyWithRetry(() => import('../tools/PdfPageNumberDesigner'));
const PdfBookletLayoutTools = lazyWithRetry(() => import('../tools/PdfBookletLayoutTools'));
const PdfOrganizeTools = lazyWithRetry(() => import('../tools/PdfOrganizeTools'));
const PdfSecurityAndContentTools = lazyWithRetry(() => import('../tools/PdfSecurityAndContentTools'));
const PdfFormSignCompareTools = lazyWithRetry(() => import('../tools/PdfFormSignCompareTools'));
const PdfInvoiceGenerator = lazyWithRetry(() => import('../tools/PdfInvoiceGenerator'));
const PdfReaderStudio = lazyWithRetry(() => import('../tools/pdfReader/PdfReaderStudio'));
const GenericTool = lazyWithRetry(() => import('../tools/GenericTool'));

const ToolLoader = () => (
  <div className="space-y-3 py-4 animate-pulse" aria-busy="true" aria-label="Loading tool workspace">
    <div className="h-5 w-44 bg-bg-secondary rounded-md" />
    <div className="h-3.5 w-64 max-w-full bg-bg-secondary rounded-md" />
    <div className="h-44 w-full bg-bg-secondary/70 rounded-lg border border-border/50" />
  </div>
);

export default function ToolPage() {
  const { id } = useParams<{ id: string }>();
  const cleanId = id?.replace(/\/$/, '')?.trim()?.toLowerCase();
  const resolvedId = cleanId === 'pdf-to-text' ? 'pdf-to-word' : cleanId;
  const tool = tools.find((t) => t.id.toLowerCase() === resolvedId);
  const [copied, setCopied] = useState(false);
  const toolRef = useRef<HTMLDivElement>(null);
  const outletCtx = useOutletContext<LayoutOutletContext | undefined>();
  const isFullHeightStudio = tool?.id === 'passport-photo-maker' || tool?.id === 'qr-code-generator';

  const isFreshToolWindow = Boolean(outletCtx?.isFreshToolWindow);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [id, tool, isFreshToolWindow]);

  if (!tool) {
    return (
      <div className="max-w-md mx-auto px-4 py-20 text-center space-y-3">
        <SEO
          title="Tool Not Found – SonuPix"
          description="The requested image tool could not be found on SonuPix."
          url="https://www.sonupix.com/404"
          noindex
        />
        <h1 className="text-xl font-bold text-text-primary">Tool Not Found</h1>
        <p className="text-xs sm:text-sm text-text-secondary">
          This tool is not available. Select a tool from the left menu.
        </p>
        <Link to="/" className="btn bp text-xs">
          Back to Home
        </Link>
      </div>
    );
  }

  const renderTool = () => {
    if (tool.id === 'background-remover') return <BackgroundRemover />;
    if (tool.id === 'ai-photo-enhancer') return <AiPhotoEnhancer />;
    if (tool.id === 'passport-photo-maker') return <PassportPhotoMaker />;
    if (tool.id === 'a4-photo-sheet-maker') return <A4PhotoSheetMaker />;
    if (tool.id === 'aadhaar-card-print-layout') return <IdCardPrintStudio key="aadhaar" variant="aadhaar" />;
    if (tool.id === 'pan-card-print-maker') return <IdCardPrintStudio key="pan" variant="pan" />;
    if (tool.id === 'government-form-photo-checker') return <GovernmentFormPhotoChecker />;
    if (tool.id === 'image-compressor') return <ImageCompressor />;
    if (tool.id === 'photo-sign-resizer') return <PhotoSignResizer />;
    if (tool.id === 'photo-collage-maker') return <PhotoCollageMaker />;
    if (tool.id === 'image-border-frame-maker') return <ImageBorderFrameMaker />;
    if (tool.id === 'photo-mosaic-maker') return <PhotoMosaicMaker />;
    if (tool.id === 'sticker-sheet-maker') return <StickerSheetMaker />;
    if (tool.id === 'image-to-ascii-art') return <ImageToAsciiArt />;
    if (tool.id === 'image-watermark-remover') return <ImageWatermarkRemover />;
    if (tool.id === 'watermark-adder') return <WatermarkAdder />;
    if (tool.id === 'image-cropper') return <ImageCropper />;
    if (tool.id === 'image-color-picker') return <ImageColorPicker />;
    if (tool.id === 'photo-filters') return <PhotoFilters />;
    if (tool.id === 'image-rotator-flipper') return <RotateFlipImage />;
    if (tool.id === 'image-to-text') return <ImageToText />;
    if (tool.id === 'gif-maker') return <GifMaker />;
    if (tool.id === 'favicon-generator') return <FaviconGenerator />;
    if (tool.id === 'svg-to-png') return <SvgToPngConverter />;
    if (tool.id === 'qr-code-generator') return <QrGenerator />;
    if (tool.id === 'pdf-editor') return <AdvancedPdfEditor />;
    if (tool.id === 'crop-pdf') return <AdvancedPdfCropper />;
    if (tool.id === 'word-to-pdf') return <WordToPdfTool />;
    if (tool.id === 'pdf-metadata-editor') return <PdfMetadataEditor />;
    if (tool.id === 'pdf-image-extractor') return <PdfImageExtractor />;
    if (tool.id === 'pdf-grayscale-converter') return <PdfGrayscaleConverter />;
    if (tool.id === 'add-watermark-to-pdf' || tool.id === 'pdf-watermark') return <PdfWatermarkTool />;
    if (tool.id === 'pdf-page-number-designer') return <PdfPageNumberDesigner />;
    if (['pdf-booklet-maker', 'pdf-print-layout-optimizer', 'pdf-page-size-converter'].includes(tool.id)) {
      return <PdfBookletLayoutTools key={tool.id} toolId={tool.id} />;
    }
    if (['pdf-page-reorder-studio', 'pdf-blank-page-remover', 'pdf-to-long-image'].includes(tool.id)) {
      return <PdfOrganizeTools key={tool.id} toolId={tool.id} />;
    }
    if (['pdf-redaction-tool', 'pdf-bookmark-generator', 'pdf-to-editable-html'].includes(tool.id)) {
      return <PdfSecurityAndContentTools key={tool.id} toolId={tool.id} />;
    }
    if (['pdf-form-filler', 'pdf-signature-studio', 'pdf-compare-tool'].includes(tool.id)) {
      return <PdfFormSignCompareTools key={tool.id} toolId={tool.id} />;
    }
    if (tool.id === 'pdf-invoice-generator') return <PdfInvoiceGenerator />;
    if (tool.id === 'pdf-reader-online') return <PdfReaderStudio />;
    if (tool.c === 'image') return <ImageTools toolId={tool.id} />;
    if (tool.c === 'pdf') return <PdfTools toolId={tool.id} />;
    return <GenericTool tool={tool} />;
  };

  const toolUrl = `https://www.sonupix.com/${tool.id}`;
  const categoryLabel =
    tool.c === 'pdf' ? 'PDF' : tool.c === 'generator' ? 'Generator' : 'Image';
  const seoProfile = getToolSeoProfile(tool, categoryLabel);

  const softwareSchema = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: tool.n,
    url: toolUrl,
    description: tool.d,
    applicationCategory: 'MultimediaApplication',
    operatingSystem: 'All',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  };

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://www.sonupix.com' },
      { '@type': 'ListItem', position: 2, name: `${categoryLabel} Tools`, item: tool.c === 'pdf' ? 'https://www.sonupix.com/pdf' : 'https://www.sonupix.com/' },
      { '@type': 'ListItem', position: 3, name: tool.n, item: toolUrl },
    ],
  };

  const handleCopy = () => {
    navigator.clipboard?.writeText(toolUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: tool.n, text: tool.d, url: toolUrl });
      } catch {
        // User cancelled share
      }
    } else {
      handleCopy();
    }
  };

  return (
    <div
      ref={toolRef}
      className={
        isFreshToolWindow
          ? 'min-h-[100dvh] lg:h-[100dvh] lg:overflow-hidden w-full flex flex-col bg-bg text-text-primary'
          : 'max-w-[1240px] mx-auto w-full px-1.5 sm:px-3 py-1.5 sm:py-2 space-y-1.5 sm:space-y-2'
      }
    >
      <SEO
        title={seoProfile.title}
        description={seoProfile.description}
        keywords={seoProfile.keywords}
        url={toolUrl}
        type="SoftwareApplication"
        schema={[softwareSchema, breadcrumbSchema]}
      />

      {/* Slim full-window top bar when editing; compact header when selecting file */}
      <header
        className={
          isFreshToolWindow
            ? 'sticky top-0 z-[70] h-9.5 bg-surface/95 backdrop-blur-md border-b border-border px-2 sm:px-2.5 flex items-center justify-between gap-2 shrink-0'
            : 'flex items-center justify-between gap-2 px-0.5'
        }
      >
        <div className="flex items-center gap-2 min-w-0">
          {isFreshToolWindow && (
            <>
              <Link
                to="/"
                className="h-8 px-2.5 rounded-lg border border-border bg-bg hover:bg-bg-secondary text-text-primary text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                aria-label="Back to Image Tools"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Tools</span>
              </Link>
              <span className="hidden sm:block h-5 w-px bg-border shrink-0" aria-hidden="true" />
            </>
          )}

          <span
            className={
              isFreshToolWindow
                ? 'w-7 h-7 rounded-md bg-bg-secondary border border-border flex items-center justify-center text-sm shrink-0'
                : 'w-8.5 h-8.5 rounded-lg bg-surface border border-border flex items-center justify-center text-base shrink-0'
            }
          >
            {tool.i}
          </span>

          <div className="min-w-0 flex items-center gap-2">
            <div className="min-w-0">
              <h1
                className={
                  isFreshToolWindow
                    ? 'text-xs sm:text-sm font-bold text-text-primary tracking-tight leading-tight truncate'
                    : 'text-sm sm:text-base font-bold text-text-primary tracking-tight leading-tight truncate'
                }
              >
                {tool.n}
              </h1>
              {!isFreshToolWindow && (
                <p className="text-[11px] sm:text-xs text-text-secondary truncate">
                  {tool.d}
                </p>
              )}
            </div>
            {isFreshToolWindow && (
              <span className="hidden xl:inline text-xs text-text-muted truncate max-w-[340px]">
                &mdash; {tool.d}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isFreshToolWindow && (
            <>
              <Link
                to="/"
                className="hidden md:flex items-center shrink-0 pr-1"
                aria-label="SonuPix Home"
              >
                <img
                  src="/logo-header.webp"
                  alt="SonuPix"
                  width={100}
                  height={33}
                  decoding="async"
                  className="h-6.5 w-auto object-contain select-none"
                />
              </Link>
              <span className="hidden md:block h-5 w-px bg-border shrink-0" aria-hidden="true" />
            </>
          )}

          <button
            type="button"
            onClick={handleCopy}
            className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
              copied
                ? 'border-success/40 bg-success/10 text-success'
                : 'border-border bg-surface hover:bg-bg-secondary text-text-primary'
            }`}
            aria-label="Copy tool link"
          >
            {copied ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            onClick={handleShare}
            className="h-8 px-2.5 rounded-lg border border-border bg-surface hover:bg-bg-secondary text-text-primary text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
            aria-label="Share this tool"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Share</span>
          </button>

          {isFreshToolWindow && outletCtx && (
            <button
              type="button"
              onClick={outletCtx.toggleTheme}
              className="w-8 h-8 inline-flex items-center justify-center rounded-lg border border-border bg-surface hover:bg-bg-secondary text-text-secondary hover:text-text-primary transition-colors shrink-0 cursor-pointer"
              aria-label={outletCtx.isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {outletCtx.isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </header>

      {/* Constant fiber wrapper so file selection state never resets on mode transition */}
      <div
        className={
          isFreshToolWindow
            ? 'flex-1 w-full flex flex-col min-h-0 lg:overflow-hidden px-1 sm:px-1.5 py-0.5'
            : 'w-full'
        }
      >
        <div
          className={
            isFreshToolWindow
              ? isFullHeightStudio
                ? 'w-full flex-1 flex flex-col min-h-0 lg:overflow-hidden'
                : 'w-full flex-1 flex flex-col min-h-0 lg:overflow-y-auto lg:overflow-x-hidden bg-surface border border-border rounded-lg p-1 sm:p-1.5 shadow-xs'
              : 'bg-surface border border-border rounded-lg p-1.5 sm:p-2 shadow-xs'
          }
        >
          <Suspense fallback={<ToolLoader />}>
            {renderTool()}
          </Suspense>
        </div>
      </div>
    </div>
  );
}
