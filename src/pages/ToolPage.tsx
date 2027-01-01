import { useParams, Link } from 'react-router-dom';
import { ChevronRight, Copy, Twitter, CheckCircle2, Facebook, MessageCircle, Instagram, BookOpen, Star, ZoomIn, ZoomOut } from 'lucide-react';
import { tools, categories } from '../data/tools';
import { getRankedTools } from '../utils/toolRanking';
import type { BlogPost } from '../data/blog';
import { useState, useEffect, useRef, lazy, Suspense, type ComponentType } from 'react';
import SEO from '../components/SEO';
import { useFocusMode } from '../contexts/FocusModeContext';
import { useWorkspace } from '../contexts/WorkspaceContext';

import ToolSeoContent from '../components/ToolSeoContent';
import { getToolSeoProfile } from '../utils/seoCopy.js';
import { peekHandoffFiles } from '../lib/fileHandoff';
import { PRELOAD_ENABLED_TOOL_IDS } from '../data/smartToolRegistry';

const PdfEditorSeo = lazyWithRetry(() => import('../components/seo/PdfEditorSeo'));

// Lazy load helper with automatic retry & stale-chunk recovery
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
      // Ignore sessionStorage access restrictions
    }
    throw lastError;
  });
}

// Lazy load tool components
const WordCounter = lazyWithRetry(() => import('../tools/WordCounter'));
const JsonFormatter = lazyWithRetry(() => import('../tools/JsonFormatter'));
const AgeCalculator = lazyWithRetry(() => import('../tools/AgeCalculator'));
const QrGenerator = lazyWithRetry(() => import('../tools/QrGenerator'));
const BarcodeGenerator = lazyWithRetry(() => import('../tools/BarcodeGenerator'));
const ImageCompressor = lazyWithRetry(() => import('../tools/ImageCompressor'));
const BackgroundRemover = lazyWithRetry(() => import('../tools/BackgroundRemover'));
const BackgroundChanger = lazyWithRetry(() => import('../tools/BackgroundChanger'));
const AiPhotoEnhancer = lazyWithRetry(() => import('../tools/AiPhotoEnhancer'));
const PassportPhotoMaker = lazyWithRetry(() => import('../tools/PassportPhotoMaker'));
const A4PhotoSheetMaker = lazyWithRetry(() => import('../tools/A4PhotoSheetMaker'));
const IdCardPrintStudio = lazyWithRetry(() => import('../tools/IdCardPrintStudio'));
const GovernmentFormPhotoChecker = lazyWithRetry(() => import('../tools/GovernmentFormPhotoChecker'));
const GenericTool = lazyWithRetry(() => import('../tools/GenericTool'));
const TextTools = lazyWithRetry(() => import('../tools/TextTools'));
const DeveloperTools = lazyWithRetry(() => import('../tools/DeveloperTools'));
const CalculatorTools = lazyWithRetry(() => import('../tools/CalculatorTools'));
const GeneratorTools = lazyWithRetry(() => import('../tools/GeneratorTools'));
const SeoTools = lazyWithRetry(() => import('../tools/SeoTools'));
const SocialTools = lazyWithRetry(() => import('../tools/SocialTools'));
const ImageTools = lazyWithRetry(() => import('../tools/ImageTools'));
const PdfTools = lazyWithRetry(() => import('../tools/PdfTools'));
const WordToPdfTool = lazyWithRetry(() => import('../tools/WordToPdfTool'));
const WordToOnePage = lazyWithRetry(() => import('../tools/WordToOnePage'));
const SmartLetterheadStudio = lazyWithRetry(() => import('../tools/SmartLetterheadStudio'));
const PhotoSignResizer = lazyWithRetry(() => import('../tools/PhotoSignResizer'));
const AdvancedPdfEditor = lazyWithRetry(() => import('../tools/AdvancedPdfEditor'));
const AdvancedPdfCropper = lazyWithRetry(() => import('../tools/AdvancedPdfCropper'));
const ImageCropper = lazyWithRetry(() => import('../tools/ImageCropper'));
const ImageColorPicker = lazyWithRetry(() => import('../tools/ImageColorPicker'));
const PhotoFilters = lazyWithRetry(() => import('../tools/PhotoFilters'));
const RotateFlipImage = lazyWithRetry(() => import('../tools/RotateFlipImage'));
const ImageToText = lazyWithRetry(() => import('../tools/ImageToText'));
const GifMaker = lazyWithRetry(() => import('../tools/GifMaker'));
const FaviconGenerator = lazyWithRetry(() => import('../tools/FaviconGenerator'));
const SvgToPngConverter = lazyWithRetry(() => import('../tools/SvgToPngConverter'));
const DynamicPreviewer = lazyWithRetry(() => import('../components/DynamicPreviewer'));
const KeyboardShortcutGuide = lazyWithRetry(() => import('../tools/KeyboardShortcutGuide'));
const InternetSpeedTest = lazyWithRetry(() => import('../tools/InternetSpeedTest'));
const PregnancyCalculator = lazyWithRetry(() => import('../tools/PregnancyCalculator'));
const DueDateCalculator = lazyWithRetry(() => import('../tools/DueDateCalculator'));
const OvulationCalculator = lazyWithRetry(() => import('../tools/OvulationCalculator'));
const PeriodCalculator = lazyWithRetry(() => import('../tools/PeriodCalculator'));
const PregnancyWeightGainCalculator = lazyWithRetry(() => import('../tools/PregnancyWeightGainCalculator'));
const PregnancyConceptionCalculator = lazyWithRetry(() => import('../tools/PregnancyConceptionCalculator'));
const ConceptionCalculator = lazyWithRetry(() => import('../tools/ConceptionCalculator'));
const SalaryCalculator = lazyWithRetry(() => import('../tools/SalaryCalculator'));
const AiTextHumanizer = lazyWithRetry(() => import('../tools/AiTextHumanizer'));
const DocsEditor = lazyWithRetry(() => import('../tools/DocsEditor'));
const ResumeMaker = lazyWithRetry(() => import('../tools/ResumeMaker'));
const PhotoCollageMaker = lazyWithRetry(() => import('../tools/PhotoCollageMaker'));
const ImageBorderFrameMaker = lazyWithRetry(() => import('../tools/ImageBorderFrameMaker'));
const PhotoMosaicMaker = lazyWithRetry(() => import('../tools/PhotoMosaicMaker'));
const StickerSheetMaker = lazyWithRetry(() => import('../tools/StickerSheetMaker'));
const ImageToAsciiArt = lazyWithRetry(() => import('../tools/ImageToAsciiArt'));
const ImageWatermarkRemover = lazyWithRetry(() => import('../tools/ImageWatermarkRemover'));
const PdfMetadataEditor = lazyWithRetry(() => import('../tools/PdfMetadataEditor'));
const PdfImageExtractor = lazyWithRetry(() => import('../tools/PdfImageExtractor'));
const PdfGrayscaleConverter = lazyWithRetry(() => import('../tools/PdfGrayscaleConverter'));
const PdfWatermarkTool = lazyWithRetry(() => import('../tools/PdfWatermarkTool'));
const WatermarkAdder = lazyWithRetry(() => import('../tools/WatermarkAdder'));
const SavingsRetirementCalculators = lazyWithRetry(() => import('../tools/SavingsRetirementCalculators'));
const LoanCalculators = lazyWithRetry(() => import('../tools/LoanCalculators'));
const BusinessTaxCalculators = lazyWithRetry(() => import('../tools/BusinessTaxCalculators'));
const PdfPageNumberDesigner = lazyWithRetry(() => import('../tools/PdfPageNumberDesigner'));
const PdfBookletLayoutTools = lazyWithRetry(() => import('../tools/PdfBookletLayoutTools'));
const PdfOrganizeTools = lazyWithRetry(() => import('../tools/PdfOrganizeTools'));
const PdfSecurityAndContentTools = lazyWithRetry(() => import('../tools/PdfSecurityAndContentTools'));
const PdfFormSignCompareTools = lazyWithRetry(() => import('../tools/PdfFormSignCompareTools'));
const PdfInvoiceGenerator = lazyWithRetry(() => import('../tools/PdfInvoiceGenerator'));
const PdfReaderStudio = lazyWithRetry(() => import('../tools/pdfReader/PdfReaderStudio'));
const DeveloperDataTools = lazyWithRetry(() => import('../tools/DeveloperDataTools'));
const DeveloperWebSecurityTools = lazyWithRetry(() => import('../tools/DeveloperWebSecurityTools'));
const DataSpreadsheetTools = lazyWithRetry(() => import('../tools/DataSpreadsheetTools'));
const TextDiffTool = lazyWithRetry(() => import('../tools/TextDiffTool'));
const VisitingCardDesigner = lazyWithRetry(() => import('../tools/VisitingCardDesigner'));
const StampDesigner = lazyWithRetry(() => import('../tools/StampDesigner'));
const CalendarMaker = lazyWithRetry(() => import('../tools/CalendarMaker'));
const SpinWheelPicker = lazyWithRetry(() => import('../tools/SpinWheelPicker'));
const RandomPicker = lazyWithRetry(() => import('../tools/RandomPicker'));
const IdCardMaker = lazyWithRetry(() => import('../tools/IdCardMaker'));
const SchoolAdmitCardMaker = lazyWithRetry(() => import('../tools/SchoolAdmitCardMaker'));
const MarriageBiodataMaker = lazyWithRetry(() => import('../tools/MarriageBiodataMaker'));
const AffidavitDraftMaker = lazyWithRetry(() => import('../tools/AffidavitDraftMaker'));
const SmartFileAssistant = lazyWithRetry(() => import('../tools/SmartFileAssistant'));

const ToolLoader = () => (
  <div className="space-y-4 py-4 animate-pulse" aria-busy="true" aria-label="Preparing tool workspace">
    <div className="h-6 w-48 bg-bg-secondary rounded-lg" />
    <div className="h-4 w-72 max-w-full bg-bg-secondary rounded-lg" />
    <div className="h-44 w-full bg-bg-secondary/70 rounded-xl border border-border/50" />
  </div>
);

export default function ToolPage() {
  const { id } = useParams<{ id: string }>();
  const cleanId = id?.replace(/\/$/, '')?.trim()?.toLowerCase();
  const resolvedId = cleanId === 'pdf-to-text' ? 'pdf-to-word' : cleanId;
  const tool = tools.find(t => t.id.toLowerCase() === resolvedId);
  const [copied, setCopied] = useState(false);
  const [uiZoom, setUiZoom] = useState(1);
  const [blogPost, setBlogPost] = useState<BlogPost | null>(null);
  const [fallbackHandoffFiles, setFallbackHandoffFiles] = useState<File[] | null>(null);
  const toolRef = useRef<HTMLDivElement>(null);
  const { isFocusMode } = useFocusMode();
  const { isFavorite, toggleFavorite } = useWorkspace();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    setUiZoom(1);
  }, [id, tool]);

  useEffect(() => {
    if (!tool?.id || PRELOAD_ENABLED_TOOL_IDS.has(tool.id.toLowerCase())) {
      setFallbackHandoffFiles(null);
      return;
    }
    let active = true;
    peekHandoffFiles(tool.id)
      .then((files) => {
        if (!active) return;
        setFallbackHandoffFiles(files && files.length > 0 ? files : null);
      })
      .catch(() => {
        if (active) setFallbackHandoffFiles(null);
      });
    return () => {
      active = false;
    };
  }, [tool?.id]);

  useEffect(() => {
    if (!tool?.id) {
      setBlogPost(null);
      return;
    }
    let active = true;
    import('../data/blog')
      .then((mod) => {
        if (!active) return;
        setBlogPost(mod.blogPosts.find((p) => p.toolId === tool.id) || null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tool?.id]);

  if (!tool) {
    return (
      <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-20 text-center">
        <SEO
          title="Page Not Found – LoveYouTools"
          description="The requested page or tool could not be found on LoveYouTools."
          url="https://loveyoutools.in/404"
          noindex
        />
        <h1 className="text-4xl font-bold mb-4">Tool Not Found</h1>
        <p className="text-text-muted mb-8">The tool you are looking for does not exist.</p>
        <Link to="/" className="btn bp">Return Home</Link>
      </div>
    );
  }

  const category = categories.find(c => c.id === tool.c);
  const relatedTools = getRankedTools(tool.c).filter(t => t.id !== tool.id).slice(0, 8);

  // Render specific tool component based on ID or Category
  const renderTool = () => {
    // Specific overrides
    if (tool.id === 'docs-editor') return <DocsEditor />;
    if (tool.id === 'ai-text-humanizer') return <AiTextHumanizer />;
    if (tool.id === 'resume-maker') return <ResumeMaker />;
    if (tool.id === 'word-counter') return <WordCounter />;
    if (tool.id === 'json-formatter-validator') return <JsonFormatter />;
    if (tool.id === 'age-calculator') return <AgeCalculator />;
    if (tool.id === 'qr-code-generator') return <QrGenerator />;
    if (tool.id === 'barcode-generator') return <BarcodeGenerator />;
    if (tool.id === 'background-remover') return <BackgroundRemover />;
    if (tool.id === 'background-changer') return <BackgroundChanger />;
    if (tool.id === 'ai-photo-enhancer') return <AiPhotoEnhancer />;
    if (tool.id === 'passport-photo-maker') return <PassportPhotoMaker />;
    if (tool.id === 'a4-photo-sheet-maker') return <A4PhotoSheetMaker />;
    if (tool.id === 'aadhaar-card-print-layout') return <IdCardPrintStudio key="aadhaar" variant="aadhaar" />;
    if (tool.id === 'pan-card-print-maker') return <IdCardPrintStudio key="pan" variant="pan" />;
    if (tool.id === 'government-form-photo-checker') return <GovernmentFormPhotoChecker />;
    if (tool.id === 'image-compressor') return <ImageCompressor />;
    if (tool.id === 'photo-sign-resizer') return <PhotoSignResizer />;
    if (tool.id === 'pdf-editor') return <AdvancedPdfEditor />;
    if (tool.id === 'crop-pdf') return <AdvancedPdfCropper />;
    if (tool.id === 'word-to-pdf') return <WordToPdfTool />;
    if (tool.id === 'word-to-one-page') return <WordToOnePage />;
    if (tool.id === 'smart-letterhead-studio') return <SmartLetterheadStudio />;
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
    if (tool.id === 'dynamic-previewer') return <DynamicPreviewer />;
    if (tool.id === 'keyboard-shortcut-guide') return <KeyboardShortcutGuide />;
    if (tool.id === 'internet-speed-test') return <InternetSpeedTest />;
    if (tool.id === 'pregnancy-calculator') return <PregnancyCalculator />;
    if (tool.id === 'due-date-calculator') return <DueDateCalculator />;
    if (tool.id === 'ovulation-calculator') return <OvulationCalculator />;
    if (tool.id === 'period-calculator') return <PeriodCalculator />;
    if (tool.id === 'pregnancy-weight-gain-calculator') return <PregnancyWeightGainCalculator />;
    if (tool.id === 'pregnancy-conception-calculator') return <PregnancyConceptionCalculator />;
    if (tool.id === 'conception-calculator') return <ConceptionCalculator />;
    if (tool.id === 'salary-calculator') return <SalaryCalculator />;
    if (['fd-calculator', 'rd-calculator', 'ppf-calculator', 'epf-calculator', 'gratuity-calculator'].includes(tool.id)) {
      return <SavingsRetirementCalculators key={tool.id} toolId={tool.id} />;
    }
    if (['home-loan-emi-calculator', 'car-loan-emi-calculator', 'personal-loan-emi-calculator', 'loan-emi-calculator'].includes(tool.id)) {
      return <LoanCalculators key={tool.id} toolId={tool.id} />;
    }
    if (['gst-calculator-india', 'gst-calculator', 'discount-calculator', 'profit-margin-calculator', 'break-even-calculator'].includes(tool.id)) {
      return <BusinessTaxCalculators key={tool.id} toolId={tool.id} />;
    }
    if (['json-to-excel-converter', 'json-schema-generator', 'xml-to-json-converter', 'sql-query-formatter'].includes(tool.id)) {
      return <DeveloperDataTools key={tool.id} toolId={tool.id} />;
    }
    if (['html-to-markdown-converter', 'jwt-decoder', 'cron-expression-builder', 'regex-tester'].includes(tool.id)) {
      return <DeveloperWebSecurityTools key={tool.id} toolId={tool.id} />;
    }
    if (['csv-data-cleaner', 'duplicate-row-remover', 'excel-formula-generator', 'markdown-table-generator'].includes(tool.id)) {
      return <DataSpreadsheetTools key={tool.id} toolId={tool.id} />;
    }
    if (tool.id === 'text-diff-checker' || tool.id === 'text-compare-diff') {
      return <TextDiffTool key={tool.id} />;
    }
    if (tool.id === 'visiting-card-designer') return <VisitingCardDesigner />;
    if (tool.id === 'stamp-designer') return <StampDesigner />;
    if (tool.id === 'calendar-maker') return <CalendarMaker />;
    if (tool.id === 'spin-wheel-random-picker') return <SpinWheelPicker />;
    if (tool.id === 'random-picker') return <RandomPicker />;
    if (tool.id === 'id-card-maker') return <IdCardMaker />;
    if (tool.id === 'school-admit-card-maker') return <SchoolAdmitCardMaker />;
    if (tool.id === 'marriage-biodata-maker') return <MarriageBiodataMaker />;
    if (tool.id === 'affidavit-draft-maker') return <AffidavitDraftMaker />;
    if (tool.id === 'smart-file-assistant') return <SmartFileAssistant />;

    // Category handlers
    if (tool.c === 'text') return <TextTools toolId={tool.id} />;
    if (tool.c === 'developer') return <DeveloperTools toolId={tool.id} />;
    if (tool.c === 'calculator') return <CalculatorTools toolId={tool.id} />;
    if (tool.c === 'generator') return <GeneratorTools toolId={tool.id} />;
    if (tool.c === 'seo') return <SeoTools toolId={tool.id} />;
    if (tool.c === 'social') return <SocialTools toolId={tool.id} />;
    if (tool.c === 'image') return <ImageTools toolId={tool.id} />;
    if (tool.c === 'pdf') return <PdfTools toolId={tool.id} />;

    // Fallback
    return <GenericTool tool={tool} />;
  };

  const toolUrl = `https://loveyoutools.in/${tool.id}`;

  // Schemas
  const softwareSchema = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "name": tool.n,
    "url": toolUrl,
    "description": tool.d,
    "applicationCategory": "BrowserApplication",
    "operatingSystem": "All",
    "offers": {
      "@type": "Offer",
      "price": "0",
      "priceCurrency": "USD"
    }
  };

  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      {
        "@type": "ListItem",
        "position": 1,
        "name": "Home",
        "item": "https://loveyoutools.in"
      },
      {
        "@type": "ListItem",
        "position": 2,
        "name": category?.name,
        "item": `https://loveyoutools.in/${tool.c}`
      },
      {
        "@type": "ListItem",
        "position": 3,
        "name": tool.n,
        "item": toolUrl
      }
    ]
  };

  const seoProfile = getToolSeoProfile(tool, category?.name);

  const howToSchema = {
    "@context": "https://schema.org",
    "@type": "HowTo",
    "name": `How to use ${tool.n}`,
    "description": seoProfile.description,
    "step": seoProfile.steps.map((st, idx) => ({
      "@type": "HowToStep",
      "position": idx + 1,
      "name": st.title,
      "text": st.text
    }))
  };

  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "mainEntity": seoProfile.faqs.map((f) => ({
      "@type": "Question",
      "name": f.q,
      "acceptedAnswer": {
        "@type": "Answer",
        "text": f.a
      }
    }))
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(toolUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: tool.n,
          text: tool.d,
          url: toolUrl,
        });
      } catch (err) {
        console.log('Error sharing:', err);
      }
    } else {
      handleCopy();
    }
  };

  const shareLinks = {
    whatsapp: `https://api.whatsapp.com/send?text=${encodeURIComponent(`Check out this free tool: ${tool.n} - ${toolUrl}`)}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(toolUrl)}`,
    twitter: `https://twitter.com/intent/tweet?url=${encodeURIComponent(toolUrl)}&text=${encodeURIComponent(`Check out this free tool: ${tool.n}`)}`,
    instagram: `https://www.instagram.com/`, // Instagram doesn't support direct URL sharing via web links
  };

  const pageTitle = seoProfile.title;
  const pageDesc = seoProfile.description;
  const pageKeywords = seoProfile.keywords;
  const pageFaqSchema = faqSchema;

  if (tool.id === 'smart-file-assistant') {
    const sfaUrl = 'https://loveyoutools.in/smart-file-assistant';
    const sfaTitle = 'Smart File Assistant – Convert, Edit & Manage Files Online | LoveYouTools';
    const sfaDesc =
      'Upload any file and instantly discover compatible ways to convert, compress, resize, edit and manage it with LoveYouTools Smart File Assistant.';
    const sfaSoftwareSchema = {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'LoveYouTools Smart File Assistant',
      url: sfaUrl,
      description: sfaDesc,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'All',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    };
    const sfaBreadcrumbSchema = {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://loveyoutools.in' },
        { '@type': 'ListItem', position: 2, name: 'Smart File Assistant', item: sfaUrl },
      ],
    };
    const sfaFaqSchema = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'Are my files uploaded to any external server?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'No. File signature detection, previews, processing, and tool handoffs run locally inside your browser.',
          },
        },
        {
          '@type': 'Question',
          name: 'Which file formats does Smart File Assistant support?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'It inspects JPG, PNG, WEBP, GIF, BMP, SVG, HEIC/HEIF (where browser decoding is available), PDF, DOC, DOCX, XLS, XLSX, CSV, PPT, PPTX, TXT, RTF, JSON, XML, ZIP, MP3, WAV, OGG, MP4, MOV, and WEBM.',
          },
        },
        {
          '@type': 'Question',
          name: 'How does opening a file in another LoveYouTools tool work?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Smart File Assistant stores a short-lived local copy in browser IndexedDB and passes a temporary token so supported tools load your file automatically without putting file data in the URL.',
          },
        },
      ],
    };

    return (
      <div className="w-full min-h-screen bg-bg" ref={toolRef}>
        <SEO
          title={sfaTitle}
          description={sfaDesc}
          keywords="smart file assistant, file converter, detect file type, compress image, merge pdf, extract zip, online file tools"
          url={sfaUrl}
          type="SoftwareApplication"
          schema={[sfaSoftwareSchema, sfaBreadcrumbSchema, sfaFaqSchema]}
        />
        <Suspense fallback={<ToolLoader />}>
          <SmartFileAssistant />
        </Suspense>
      </div>
    );
  }

  if (tool.id === 'passport-photo-maker') {
    return (
      <div className="w-full min-h-screen bg-[#F8FAFC]" ref={toolRef}>
        <SEO
          title={pageTitle}
          description={pageDesc}
          keywords={pageKeywords}
          url={toolUrl}
          type="SoftwareApplication"
          schema={[softwareSchema, breadcrumbSchema, howToSchema, ...(pageFaqSchema ? [pageFaqSchema] : [])]}
        />
        <Suspense fallback={<ToolLoader />}>
          <PassportPhotoMaker />
        </Suspense>
      </div>
    );
  }

  if (tool.id === 'background-changer') {
    const bgUrl = 'https://loveyoutools.in/background-changer';
    const bgTitle = 'Free Photo & Video Background Changer Online | LoveYouTools';
    const bgDesc =
      'Remove photo and video backgrounds online for free. Replace backgrounds with custom images, colors, gradients and professional templates. Edit photos and videos privately in your browser.';
    const bgSoftwareSchema = {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'LoveYou Background Studio',
      alternateName: 'Free Photo & Video Background Changer Online',
      url: bgUrl,
      description: bgDesc,
      applicationCategory: 'MultimediaApplication',
      operatingSystem: 'All',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      featureList: [
        'Local AI photo background removal using RMBG-1.4, MODNet, and MediaPipe',
        'Manual Eraser and Restore mask brush with feather, smooth, expand, and contract',
        'Green screen chroma key and real AI video background segmentation with temporal smoothing',
        '14-category background library with search, favorites, and IndexedDB custom backgrounds',
        'Natural shadow, brightness matching, and edge blending compositing',
        'Passport photo white and light blue background mode',
        'Full-resolution JPG, PNG, WebP, Transparent PNG, MP4 (when supported), and WebM export',
      ],
    };
    const bgBreadcrumbSchema = {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://loveyoutools.in' },
        { '@type': 'ListItem', position: 2, name: 'Image Tools', item: 'https://loveyoutools.in/image' },
        { '@type': 'ListItem', position: 3, name: 'LoveYou Background Studio', item: bgUrl },
      ],
    };
    const bgHowToSchema = {
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      name: 'How to Change a Photo or Video Background Online',
      description: bgDesc,
      step: [
        {
          '@type': 'HowToStep',
          position: 1,
          name: 'Upload or Capture Media',
          text: 'Drop a JPG, PNG, or WEBP photo, capture one with your camera, or switch to Video Mode and load an MP4 or WebM clip.',
        },
        {
          '@type': 'HowToStep',
          position: 2,
          name: 'Remove the Original Background',
          text: 'Run local AI background removal in Photo Mode, or choose Green Screen Chroma Key or AI Video Segmentation in Video Mode.',
        },
        {
          '@type': 'HowToStep',
          position: 3,
          name: 'Replace & Fine-Tune',
          text: 'Pick a solid color, gradient, blur, passport backdrop, library scene, or custom photo/video background. Adjust shadows, scale, position, and edges.',
        },
        {
          '@type': 'HowToStep',
          position: 4,
          name: 'Export at Full Quality',
          text: 'Download transparent PNG, JPG, or WebP images, or export MP4 (when supported by your browser) or WebM video with original audio.',
        },
      ],
    };
    const bgFaqSchema = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'Are my photos and videos uploaded to any server?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'No. LoveYou Background Studio processes your photos and videos locally inside your browser using HTML5 Canvas, Web Workers, MediaPipe, and ONNX models. Your private media never leaves your device.',
          },
        },
        {
          '@type': 'Question',
          name: 'How does automatic photo background removal work?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'When you click Remove Background, the studio runs real browser-compatible segmentation models (RMBG-1.4, MODNet, and MediaPipe Selfie Multiclass) to detect the foreground subject and generate an editable alpha mask preserving hair, skin, and clothing edges.',
          },
        },
        {
          '@type': 'Question',
          name: 'Can I remove backgrounds from videos without a green screen?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Yes. Video Mode includes both broadcast-grade YCbCr Green Screen / Chroma Key removal (with tolerance, edge softness, and spill suppression) and real AI person segmentation via MediaPipe Image Segmenter with temporal smoothing to reduce flickering.',
          },
        },
        {
          '@type': 'Question',
          name: 'Which export formats are supported for photos and videos?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Photos export as Transparent PNG, PNG, JPG, or WebP at original or custom resolution with quality control. Videos export as MP4 when your browser natively supports MP4 encoding, or WebM as a universal fallback, with audio preservation and resolution options up to 4K where supported.',
          },
        },
        {
          '@type': 'Question',
          name: 'How do I create passport photo backgrounds?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Enable Passport Mode in Settings or choose the Passport category in the Background Library. Select Pure White, Light Blue, or a custom color, position your subject cleanly, refine any edge halo, and export at full resolution.',
          },
        },
        {
          '@type': 'Question',
          name: 'Does the editor work on Android phones and tablets?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Yes. LoveYou Background Studio features touch-friendly controls, mobile file upload, live camera capture, responsive zoom, expandable bottom tool panels, and browser-safe memory handling.',
          },
        },
      ],
    };

    return (
      <div className="w-full min-h-screen bg-[#f5f3ef] dark:bg-stone-950" ref={toolRef}>
        <SEO
          title={bgTitle}
          description={bgDesc}
          keywords="photo background changer, video background changer, remove background online free, green screen chroma key online, transparent png maker, passport photo background changer, local ai background remover"
          url={bgUrl}
          type="SoftwareApplication"
          schema={[bgSoftwareSchema, bgBreadcrumbSchema, bgHowToSchema, bgFaqSchema]}
        />
        <Suspense fallback={<ToolLoader />}>
          <BackgroundChanger />
        </Suspense>
      </div>
    );
  }

  const toolIsFav = isFavorite(tool.id);

  return (
    <div
      className={`${isFocusMode ? 'w-full min-h-[100dvh] max-w-full overflow-x-clip px-1.5 sm:px-3 py-1.5 sm:py-2 m-0' : 'max-w-[1360px] mx-auto px-1.5 sm:px-6 lg:px-8 py-2 sm:py-6 overflow-x-clip'}`}
      style={{ touchAction: 'pan-x pan-y pinch-zoom' }}
      ref={toolRef}
    >
      <SEO 
        title={pageTitle}
        description={pageDesc}
        keywords={pageKeywords}
        url={toolUrl}
        type="SoftwareApplication"
        schema={[softwareSchema, breadcrumbSchema, howToSchema, ...(pageFaqSchema ? [pageFaqSchema] : [])]}
      />

      {/* Breadcrumb */}
      {!isFocusMode && (
        <nav className="flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs text-text-secondary mb-2 sm:mb-3 overflow-hidden" aria-label="Breadcrumb">
          <Link to="/" className="hover:text-accent transition-colors shrink-0">Home</Link>
          <ChevronRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 opacity-60" />
          <Link to={`/${tool.c}`} className="hover:text-accent transition-colors shrink-0">
            {category?.name}
          </Link>
          <ChevronRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 opacity-60" />
          <span className="text-text-primary font-medium truncate">{tool.n}</span>
        </nav>
      )}

      <div className={isFocusMode ? 'min-h-[100dvh] flex flex-col' : 'w-full'}>
        {/* Main Tool Area */}
        <div className={isFocusMode ? 'flex-1 min-h-0 flex flex-col' : 'space-y-2.5 sm:space-y-4 min-w-0'}>
          {/* Consistent Workspace Header */}
          {!isFocusMode && (
            <div className="bg-surface border border-border rounded-2xl p-2.5 sm:p-5 flex items-start gap-2.5 sm:gap-3.5 shadow-[0_4px_20px_-8px_rgba(17,20,58,0.08)]">
              <div 
                className="w-9 h-9 sm:w-12 sm:h-12 rounded-xl bg-accent-soft flex items-center justify-center text-lg sm:text-2xl shrink-0"
                aria-hidden="true"
              >
                {tool.i}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-start justify-between gap-2 sm:gap-2.5 mb-0.5 sm:mb-1">
                  <div className="min-w-0 flex-1">
                    <h1 className="text-[15px] sm:text-2xl font-extrabold tracking-tight text-text-primary leading-tight">{tool.n}</h1>
                    <p className="text-text-secondary text-[11.5px] sm:text-sm leading-snug sm:leading-relaxed mt-0.5 sm:mt-1 line-clamp-2 sm:line-clamp-none">{tool.d}</p>
                  </div>
                  
                  {/* Favorite + Share Actions */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleFavorite(tool.id)}
                      aria-pressed={toolIsFav}
                      aria-label={toolIsFav ? `Remove ${tool.n} from favorites` : `Save ${tool.n} to favorites`}
                      className={`inline-flex items-center gap-1.5 h-8 sm:h-9 px-2.5 sm:px-3.5 rounded-full border text-xs font-semibold transition-colors ${
                        toolIsFav
                          ? 'bg-accent-soft border-accent/40 text-accent'
                          : 'bg-bg border-border text-text-secondary hover:text-accent hover:border-accent/40'
                      }`}
                    >
                      <Star className={`w-3.5 h-3.5 ${toolIsFav ? 'fill-current' : ''}`} />
                      <span className="hidden sm:inline">{toolIsFav ? 'Saved' : 'Favorite'}</span>
                    </button>

                    <div className="flex items-center gap-1 pl-1 border-l border-border/80">
                      <a 
                        href={shareLinks.whatsapp} 
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="w-8 h-8 rounded-lg flex items-center justify-center bg-bg text-[#25D366] hover:bg-[#25D366]/10 transition-colors"
                        title="Share on WhatsApp"
                        aria-label="Share on WhatsApp"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                      </a>
                      <a 
                        href={shareLinks.facebook} 
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="hidden sm:flex w-8 h-8 rounded-lg items-center justify-center bg-bg text-[#1877F2] hover:bg-[#1877F2]/10 transition-colors"
                        title="Share on Facebook"
                        aria-label="Share on Facebook"
                      >
                        <Facebook className="w-3.5 h-3.5" />
                      </a>
                      <button 
                        onClick={handleNativeShare}
                        className="hidden sm:flex w-8 h-8 rounded-lg items-center justify-center bg-bg text-[#E4405F] hover:bg-[#E4405F]/10 transition-colors"
                        title="Share"
                        aria-label="Share"
                      >
                        <Instagram className="w-3.5 h-3.5" />
                      </button>
                      <a
                        href={shareLinks.twitter}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hidden sm:flex w-8 h-8 rounded-lg items-center justify-center bg-bg text-[#1DA1F2] hover:bg-[#1DA1F2]/10 transition-colors"
                        title="Share on Twitter"
                        aria-label="Share on Twitter"
                      >
                        <Twitter className="w-3.5 h-3.5" />
                      </a>
                      <button 
                        onClick={handleCopy}
                        className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${copied ? 'bg-success/10 text-success' : 'bg-bg text-text-secondary hover:text-accent hover:bg-accent-soft'}`}
                        title="Copy Link"
                        aria-label="Copy link"
                      >
                        {copied ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Compact manual view zoom bar for all tools on small mobile screens */}
                <div className="flex flex-wrap items-center justify-between gap-2 mt-2 pt-2 border-t border-border/60 lg:hidden">
                  <span className="text-[10.5px] font-medium text-text-muted">
                    Pinch screen or adjust view size
                  </span>
                  <div className="inline-flex items-center gap-0.5 rounded-full border border-border bg-bg p-0.5 shrink-0" role="group" aria-label="Tool view zoom">
                    <button
                      type="button"
                      onClick={() => setUiZoom((z) => Math.max(0.65, Math.round((z - 0.1) * 100) / 100))}
                      disabled={uiZoom <= 0.651}
                      aria-label="Make tool view smaller"
                      className="w-7 h-6 rounded-full flex items-center justify-center text-text-primary hover:bg-surface disabled:opacity-35 cursor-pointer"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setUiZoom(1)}
                      aria-label="Reset tool view size to 100%"
                      className="min-w-[40px] px-1 text-[10.5px] font-bold text-text-primary tabular-nums cursor-pointer"
                    >
                      {Math.round(uiZoom * 100)}%
                    </button>
                    <button
                      type="button"
                      onClick={() => setUiZoom((z) => Math.min(1.6, Math.round((z + 0.1) * 100) / 100))}
                      disabled={uiZoom >= 1.599}
                      aria-label="Make tool view larger"
                      className="w-7 h-6 rounded-full flex items-center justify-center text-text-primary hover:bg-surface disabled:opacity-35 cursor-pointer"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Fallback handoff banner for tools that don't auto-consume IndexedDB files */}
          {!isFocusMode && fallbackHandoffFiles && fallbackHandoffFiles.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/30 bg-accent/5 px-3.5 py-2.5 text-xs sm:text-sm">
              <span className="text-text-primary">
                File from Smart File Assistant ready: <strong>{fallbackHandoffFiles[0].name}</strong>
                {fallbackHandoffFiles.length > 1 ? ` (+${fallbackHandoffFiles.length - 1} more)` : ''}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    for (const f of fallbackHandoffFiles) {
                      const u = URL.createObjectURL(f);
                      const a = document.createElement('a');
                      a.href = u;
                      a.download = f.name;
                      document.body.appendChild(a);
                      a.click();
                      a.remove();
                      setTimeout(() => URL.revokeObjectURL(u), 1500);
                    }
                  }}
                  className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                >
                  Download to upload
                </button>
                <button
                  type="button"
                  onClick={() => setFallbackHandoffFiles(null)}
                  className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-text-muted hover:text-text-primary"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Tool Workspace */}
          <div
            className={isFocusMode ? 'flex-1 min-h-0 max-w-full overflow-x-auto flex flex-col' : 'ws overflow-x-auto'}
            style={{
              touchAction: 'pan-x pan-y pinch-zoom',
              ...(uiZoom !== 1 ? { zoom: uiZoom } : {}),
            }}
          >
            <Suspense fallback={<ToolLoader />}>
              {renderTool()}
            </Suspense>
          </div>

          {/* SEO Content Block */}
          {!isFocusMode && (
            <>
              {tool.id === 'pdf-editor' ? (
                <Suspense fallback={null}>
                  <PdfEditorSeo tool={tool} categoryName={category?.name} relatedTools={relatedTools} />
                </Suspense>
              ) : (
                <ToolSeoContent tool={tool} categoryName={category?.name} relatedTools={relatedTools} />
              )}

              {/* SEO Blog Content */}
              {blogPost && (
                <section className="bg-surface border border-border rounded-xl sm:rounded-[14px] p-4 sm:p-8 mt-6 sm:mt-12">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4 sm:mb-6">
                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                      <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-accent/10 flex items-center justify-center text-accent shrink-0">
                        <BookOpen className="w-4 h-4 sm:w-5 sm:h-5" />
                      </div>
                      <h2 className="text-lg sm:text-2xl font-bold">{blogPost.title}</h2>
                    </div>
                    <Link
                      to={`/blog/${blogPost.id}`}
                      className="text-xs sm:text-sm font-semibold text-accent hover:underline whitespace-nowrap shrink-0"
                    >
                      Read full guide →
                    </Link>
                  </div>
                  <div 
                    className="prose prose-sm sm:prose-base dark:prose-invert max-w-none text-text-secondary
                      prose-headings:text-text-primary prose-headings:font-bold prose-headings:mt-5 prose-headings:mb-2 sm:prose-headings:mt-8 sm:prose-headings:mb-4
                      prose-p:mb-3 prose-ul:mb-3 prose-ol:mb-3 prose-li:mb-1
                      prose-strong:text-text-primary prose-a:text-accent prose-a:no-underline hover:prose-a:underline"
                    dangerouslySetInnerHTML={{ __html: blogPost.content }}
                  />
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
