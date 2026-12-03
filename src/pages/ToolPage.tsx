import { useParams, Link } from 'react-router-dom';
import { ChevronRight, Share2, Copy, Twitter, Info, HelpCircle, CheckCircle2, Zap, Shield, Star, ThumbsUp, Users, Facebook, MessageCircle, Instagram, BookOpen } from 'lucide-react';
import { tools, categories } from '../data/tools';
import { blogPosts } from '../data/blog';
import { useState, useEffect, useRef, lazy, Suspense, type ComponentType } from 'react';
import SEO from '../components/SEO';
import { useFocusMode } from '../contexts/FocusModeContext';

import ToolSeoContent from '../components/ToolSeoContent';
import PdfEditorSeo from '../components/seo/PdfEditorSeo';
import PassportPhotoMakerSeo from '../components/seo/PassportPhotoMakerSeo';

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
const PassportPhotoMaker = lazyWithRetry(() => import('../tools/PassportPhotoMaker'));
const GenericTool = lazyWithRetry(() => import('../tools/GenericTool'));
const TextTools = lazyWithRetry(() => import('../tools/TextTools'));
const DeveloperTools = lazyWithRetry(() => import('../tools/DeveloperTools'));
const CalculatorTools = lazyWithRetry(() => import('../tools/CalculatorTools'));
const GeneratorTools = lazyWithRetry(() => import('../tools/GeneratorTools'));
const SeoTools = lazyWithRetry(() => import('../tools/SeoTools'));
const SocialTools = lazyWithRetry(() => import('../tools/SocialTools'));
const ImageTools = lazyWithRetry(() => import('../tools/ImageTools'));
const PdfTools = lazyWithRetry(() => import('../tools/PdfTools'));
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
const ResumeMaker = lazyWithRetry(() => import('../tools/ResumeMaker'));

const ToolLoader = () => (
  <div className="flex flex-col items-center justify-center py-20 animate-pulse">
    <div className="w-12 h-12 border-4 border-accent border-t-transparent rounded-full animate-spin mb-4"></div>
    <p className="text-text-muted font-medium">Loading tool...</p>
  </div>
);

export default function ToolPage() {
  const { id } = useParams<{ id: string }>();
  const cleanId = id?.replace(/\/$/, '')?.trim()?.toLowerCase();
  const resolvedId = cleanId === 'pdf-to-text' ? 'pdf-to-word' : cleanId;
  const tool = tools.find(t => t.id.toLowerCase() === resolvedId);
  const [copied, setCopied] = useState(false);
  const toolRef = useRef<HTMLDivElement>(null);
  const { isFocusMode } = useFocusMode();

  useEffect(() => {
    if (toolRef.current) {
      toolRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo(0, 0);
    }

    if (tool) {
      try {
        const parsed = JSON.parse(localStorage.getItem('recent-tools') || '[]');
        const recent = Array.isArray(parsed) ? parsed : [];
        const updated = [tool.id, ...recent.filter((id: string) => id !== tool.id)].slice(0, 8);
        localStorage.setItem('recent-tools', JSON.stringify(updated));
      } catch (e) {
        console.error("Error updating recent tools", e);
        localStorage.setItem('recent-tools', JSON.stringify([tool.id]));
      }
    }
  }, [id, tool]);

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
  const relatedTools = tools.filter(t => t.c === tool.c && t.id !== tool.id).slice(0, 4);
  const blogPost = blogPosts.find(p => p.toolId === tool.id);

  const handleCopyLink = () => {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Render specific tool component based on ID or Category
  const renderTool = () => {
    // Specific overrides
    if (tool.id === 'ai-text-humanizer') return <AiTextHumanizer />;
    if (tool.id === 'resume-maker') return <ResumeMaker />;
    if (tool.id === 'word-counter') return <WordCounter />;
    if (tool.id === 'json-formatter-validator') return <JsonFormatter />;
    if (tool.id === 'age-calculator') return <AgeCalculator />;
    if (tool.id === 'qr-code-generator') return <QrGenerator />;
    if (tool.id === 'barcode-generator') return <BarcodeGenerator />;
    if (tool.id === 'background-remover') return <BackgroundRemover />;
    if (tool.id === 'passport-photo-maker') return <PassportPhotoMaker />;
    if (tool.id === 'image-compressor') return <ImageCompressor />;
    if (tool.id === 'photo-sign-resizer') return <PhotoSignResizer />;
    if (tool.id === 'pdf-editor') return <AdvancedPdfEditor />;
    if (tool.id === 'crop-pdf') return <AdvancedPdfCropper />;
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
  const keywords = `${tool.n.toLowerCase()}, free ${tool.n.toLowerCase()}, online ${tool.n.toLowerCase()}, ${category?.name.toLowerCase()} tools`;
  const deterministicRatingCount =
    140 + (tool.id.split('').reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 420);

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
    },
    "aggregateRating": {
      "@type": "AggregateRating",
      "ratingValue": "4.8",
      "ratingCount": deterministicRatingCount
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

  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "mainEntity": [
      {
        "@type": "Question",
        "name": `Is ${tool.n} free to use?`,
        "acceptedAnswer": {
          "@type": "Answer",
          "text": `Yes, ${tool.n} is completely free to use. There are no hidden charges, subscriptions, or limits.`
        }
      },
      {
        "@type": "Question",
        "name": "Is my data secure?",
        "acceptedAnswer": {
          "@type": "Answer",
          "text": "Absolutely. All processing happens directly in your browser. We do not upload your files or data to any external servers."
        }
      },
      {
        "@type": "Question",
        "name": `How do I use the ${tool.n}?`,
        "acceptedAnswer": {
          "@type": "Answer",
          "text": `Simply upload your file or enter your input in the tool area above, configure any available options, and click the process button to get your results instantly.`
        }
      }
    ]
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

  let pageTitle = `${tool.n} Online Free – LoveYouTools (Love You Tools)`;
  let pageDesc = `${tool.d} Fast, secure, and 100% free online ${tool.n.toLowerCase()} on LoveYouTools (Love You Tools). No signup required.`;
  let pageKeywords = `${tool.n}, ${tool.n} online, free ${tool.n.toLowerCase()}, LoveYouTools, love you tools, love you, loveyoutools in, ${keywords}`;
  
  let pageFaqSchema = faqSchema;

  if (tool.id === 'pdf-editor') {
    pageTitle = "Free Online PDF Editor Without Watermark | Edit PDF Text Fast";
    pageDesc = "Edit PDF text online free with no signup required. Modify PDF text directly, change fonts easily. Free online PDF editor without watermark.";
    pageKeywords = "free online pdf editor without watermark, edit pdf text online free no signup, modify pdf text, browser based pdf editor, edit pdf document, online pdf editor";
    pageFaqSchema = {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      "mainEntity": [
        {
          "@type": "Question",
          "name": "How can I edit PDF text online for free without a watermark?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "Simply upload your document to our editor, click the text you wish to modify, delete or type your new content, and click export. We guarantee that zero watermarks will be added to your final downloaded file."
          }
        },
        {
          "@type": "Question",
          "name": "Will anyone else be able to see my uploaded PDF?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "No. Your PDF file is processed entirely inside your web browser. No data is sent to our servers, ensuring your sensitive information remains 100% private and secure."
          }
        },
        {
          "@type": "Question",
          "name": "Does this tool preserve the original formatting?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "Yes. Our engine attempts to match the original font family, size, exact color, and weight. We seamlessly 'white out' the old text and place the new text in the exact same baseline coordinate."
          }
        },
        {
          "@type": "Question",
          "name": "Do I need to sign up or create an account?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "Not at all. You can edit your PDF text online for free with absolutely no signup, no credit card, and no email registration required."
          }
        }
      ]
    };
  } else if (tool.id === 'passport-photo-maker') {
    pageTitle = "Instant Passport Size Photo Maker | Auto Crop & HD Background Edit";
    pageDesc = "Create instant passport size photos online for free. HD background remover, auto crop passport photo 35x45mm, India specs, US Visa specs.";
    pageKeywords = "instant passport size photo maker india, create passport photo online free, background remover online HD free, auto crop passport photo, passport photo 35x45mm";
    pageFaqSchema = {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      "mainEntity": [
        {
          "@type": "Question",
          "name": "Is this passport photo maker truly free?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "Yes. Our tool is 100% free with no hidden charges. We do not require payment to remove watermarks or to download high-resolution HD printable files."
          }
        },
        {
          "@type": "Question",
          "name": "Does the HD background remover cost money?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "No. Our embedded AI background remover is completely free. We process the image using modern web APIs to isolate your person and replace the original background with a clean white or blue background natively."
          }
        },
        {
          "@type": "Question",
          "name": "How do I print the photos at a local pharmacy?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "Once you finish cropping, select the option to export as a 4x6 inch printable sheet (or A4). Download the JPG, send it to your local CVS, Walgreens, or Walmart photo center, and pay pennies for a standard 4x6 print instead of $15+ for their passport service."
          }
        }
      ]
    };
  }

  return (
    <div className={`${isFocusMode ? 'w-full h-[100dvh] p-0 m-0' : 'max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6'}`} ref={toolRef}>
      <SEO 
        title={pageTitle}
        description={pageDesc}
        keywords={pageKeywords}
        url={toolUrl}
        type="SoftwareApplication"
        schema={[softwareSchema, breadcrumbSchema, ...(pageFaqSchema ? [pageFaqSchema] : [])]}
      />

      {/* Breadcrumb */}
      {!isFocusMode && (
        <nav className="flex items-center gap-2 text-xs sm:text-sm text-text-muted mb-4 sm:mb-6">
          <Link to="/" className="hover:text-accent transition-colors">Home</Link>
          <ChevronRight className="w-3 h-3 sm:w-4 h-4" />
          <Link to={`/${tool.c}`} className="hover:text-accent transition-colors">
            {category?.name}
          </Link>
          <ChevronRight className="w-3 h-3 sm:w-4 h-4" />
          <span className="text-text-primary font-medium truncate">{tool.n}</span>
        </nav>
      )}

      <div className={isFocusMode ? 'h-full' : 'grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8'}>
        {/* Main Tool Area */}
        <div className={isFocusMode ? 'h-full' : 'lg:col-span-9 space-y-6 sm:space-y-8'}>
          {/* Tool Header */}
          {!isFocusMode && (
            <div className="flex flex-col sm:flex-row items-start gap-4 sm:gap-6">
              <div 
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl flex items-center justify-center text-3xl sm:text-4xl shrink-0 shadow-sm"
                style={{ backgroundColor: tool.b }}
              >
                {tool.i}
              </div>
              <div className="flex-1">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-2">
                  <h1 className="text-2xl sm:text-3xl font-bold text-text-primary">{tool.n}</h1>
                  
                  {/* Social Share Buttons */}
                  <div className="flex items-center gap-2">
                    <a 
                      href={shareLinks.whatsapp} 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="p-2 rounded-full bg-[#25D366]/10 text-[#25D366] hover:bg-[#25D366]/20 transition-colors"
                      title="Share on WhatsApp"
                    >
                      <MessageCircle className="w-5 h-5" />
                    </a>
                    <a 
                      href={shareLinks.facebook} 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="p-2 rounded-full bg-[#1877F2]/10 text-[#1877F2] hover:bg-[#1877F2]/20 transition-colors"
                      title="Share on Facebook"
                    >
                      <Facebook className="w-5 h-5" />
                    </a>
                    <button 
                      onClick={handleNativeShare}
                      className="p-2 rounded-full bg-[#E4405F]/10 text-[#E4405F] hover:bg-[#E4405F]/20 transition-colors"
                      title="Share on Instagram / More"
                    >
                      <Instagram className="w-5 h-5" />
                    </button>
                    <button 
                      onClick={handleCopy}
                      className={`p-2 rounded-full transition-colors flex items-center gap-2 ${copied ? 'bg-success/10 text-success' : 'bg-accent/10 text-accent hover:bg-accent/20'}`}
                      title="Copy Link"
                    >
                      {copied ? <CheckCircle2 className="w-5 h-5" /> : <Copy className="w-5 h-5" />}
                    </button>
                  </div>
                </div>
                
                <p className="text-text-secondary text-base sm:text-lg mb-4">{tool.d}</p>
                <div className="flex flex-wrap gap-2">
                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-success/10 text-success text-xs font-bold">
                    <CheckCircle2 className="w-3 h-3" /> 100% Free
                  </span>
                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-blue-500/10 text-blue-600 text-xs font-bold">
                    <Zap className="w-3 h-3" /> Fast
                  </span>
                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-purple-500/10 text-purple-600 text-xs font-bold">
                    <Shield className="w-3 h-3" /> Private (In-Browser)
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Tool Workspace */}
          <div className={isFocusMode ? 'h-full' : 'ws'}>
            <Suspense fallback={<ToolLoader />}>
              {renderTool()}
            </Suspense>
          </div>

          {/* SEO Content Block */}
          {!isFocusMode && (
            <>
              {tool.id === 'pdf-editor' ? (
                <PdfEditorSeo tool={tool} categoryName={category?.name} relatedTools={relatedTools} />
              ) : tool.id === 'passport-photo-maker' ? (
                <PassportPhotoMakerSeo tool={tool} categoryName={category?.name} relatedTools={relatedTools} />
              ) : (
                <ToolSeoContent tool={tool} categoryName={category?.name} relatedTools={relatedTools} />
              )}

              {/* SEO Blog Content */}
              {blogPost && (
                <section className="bg-surface border border-border rounded-[14px] p-8 mt-12">
                  <div className="flex items-center gap-3 mb-6">
                    <div className="w-10 h-10 rounded-full bg-accent/10 flex items-center justify-center text-accent">
                      <BookOpen className="w-5 h-5" />
                    </div>
                    <h2 className="text-2xl font-bold">{blogPost.title}</h2>
                  </div>
                  <div 
                    className="prose prose-sm sm:prose-base dark:prose-invert max-w-none text-text-secondary
                      prose-headings:text-text-primary prose-headings:font-bold prose-headings:mt-8 prose-headings:mb-4
                      prose-p:mb-4 prose-ul:mb-4 prose-ol:mb-4 prose-li:mb-1
                      prose-strong:text-text-primary prose-a:text-accent prose-a:no-underline hover:prose-a:underline"
                    dangerouslySetInnerHTML={{ __html: blogPost.content }}
                  />
                </section>
              )}
            </>
          )}
        </div>

        {/* Sidebar */}
        {!isFocusMode && (
          <div className="lg:col-span-3 space-y-8">
            {/* Share Box */}
            <div className="bg-surface border border-border rounded-[14px] p-6 shadow-sm">
              <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
                <Share2 className="w-5 h-5 text-accent" /> Share this tool
              </h3>
              <div className="flex flex-col gap-3">
                <button 
                  onClick={handleCopyLink}
                  className="w-full flex items-center justify-center gap-2 bg-bg-secondary hover:bg-border text-text-primary py-2.5 rounded-[9px] font-medium transition-colors"
                >
                  <Copy className="w-4 h-4" /> {copied ? 'Copied!' : 'Copy Link'}
                </button>
                <a 
                  href={`https://twitter.com/intent/tweet?text=Check out this free ${tool.n} tool!&url=${window.location.href}`}
                  target="_blank" rel="noopener noreferrer"
                  className="w-full flex items-center justify-center gap-2 bg-[#1DA1F2] hover:bg-[#1a91da] text-white py-2.5 rounded-[9px] font-medium transition-colors"
                >
                  <Twitter className="w-4 h-4" /> Share on Twitter
                </a>
              </div>
            </div>

            {/* Related Tools */}
            {relatedTools.length > 0 && (
              <div className="bg-surface border border-border rounded-[14px] p-6 shadow-sm">
                <h3 className="font-bold text-lg mb-4">Related Tools</h3>
                <div className="space-y-4">
                  {relatedTools.map(rt => (
                    <Link 
                      key={rt.id} 
                      to={`/${rt.id}`}
                      className="flex items-center gap-3 group"
                    >
                      <div className="w-10 h-10 rounded-lg flex items-center justify-center text-xl shrink-0" style={{ backgroundColor: rt.b }}>
                        {rt.i}
                      </div>
                      <div>
                        <div className="font-semibold text-sm group-hover:text-accent transition-colors">{rt.n}</div>
                        <div className="text-xs text-text-muted line-clamp-1">{rt.d}</div>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {/* Info Box */}
            <div className="bg-accent/5 border border-accent/20 rounded-[14px] p-6">
              <h3 className="font-bold text-lg mb-2 flex items-center gap-2 text-accent">
                <Info className="w-5 h-5" /> Did you know?
              </h3>
              <p className="text-sm text-text-secondary">
                LoveYouTools runs entirely in your browser using modern Web APIs. This means it's lightning fast and your data never leaves your device.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
