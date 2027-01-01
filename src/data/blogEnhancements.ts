import blogHeroHubImg from '../assets/images/blog_hero_hub_1798804501790.jpg';
import blogBannerPdfImg from '../assets/images/blog_banner_pdf_tools_1798804521339.jpg';
import blogBannerImageImg from '../assets/images/blog_banner_image_tools_1798804522933.jpg';
import blogBannerGovImg from '../assets/images/blog_banner_gov_forms_1798804520977.jpg';
import blogBannerDevImg from '../assets/images/blog_banner_dev_tools_1798804539191.jpg';
import blogBannerCalcImg from '../assets/images/blog_banner_calc_tools_1798804548507.jpg';
import blogBgBeforeImg from '../assets/images/blog_bg_before_1798804519557.jpg';
import blogBgAfterImg from '../assets/images/blog_bg_after_1798804520915.jpg';
import blogPassportBeforeImg from '../assets/images/blog_passport_before_1798804519228.jpg';
import blogPassportAfterImg from '../assets/images/blog_passport_after_1798804519814.jpg';
import studioSampleWomanImg from '../assets/images/studio_sample_woman_1796736967347.jpg';

import type { BlogPost } from './blog';
import type { ComparisonSideMeta } from '../components/blog/BeforeAfterSlider';
import type { TutorialStep } from '../components/blog/BlogStepTutorial';
import type { BlogFaqItem } from '../components/blog/BlogFaqAccordion';

export const BLOG_HERO_BANNER = blogHeroHubImg;

export const BLOG_HUB_CATEGORIES = [
  'Image Tools Tutorials',
  'PDF Tools Tutorials',
  'AI Tools Tutorials',
  'Government Form Guides',
  'Productivity Tutorials',
  'Developer Tools Guides',
  'Finance Calculator Guides',
  'Health Calculator Guides',
] as const;

export type BlogHubCategory = (typeof BLOG_HUB_CATEGORIES)[number];

export type ComparisonKind =
  | 'bg-remover'
  | 'passport-photo'
  | 'ai-enhancer'
  | 'image-compressor'
  | 'jpg-to-pdf'
  | 'pdf-compressor'
  | 'gov-form-checker';

export interface BlogComparisonConfig {
  kind: ComparisonKind;
  title: string;
  subtitle: string;
  beforeLabel: string;
  afterLabel: string;
  beforeSrc?: string;
  afterSrc?: string;
  beforeAlt?: string;
  afterAlt?: string;
  beforeFilter?: string;
  afterFilter?: string;
  beforeMeta: ComparisonSideMeta;
  afterMeta: ComparisonSideMeta;
  aspectClass?: string;
  badgeText?: string;
  disclaimer: string;
  checkerboardAfter?: boolean;
}

export interface BlogEnhancement {
  seoTitle?: string;
  seoDescription?: string;
  updatedDate?: string;
  heroImage?: string;
  heroAlt?: string;
  calloutNote?: string;
  comparison?: BlogComparisonConfig;
  steps?: TutorialStep[];
  recommendedToolIds?: string[];
  faqs?: BlogFaqItem[];
  featuredBadge?: string;
}

export const BLOG_IMAGE_ASSETS = {
  blogHeroHubImg,
  blogBannerPdfImg,
  blogBannerImageImg,
  blogBannerGovImg,
  blogBannerDevImg,
  blogBannerCalcImg,
  blogBgBeforeImg,
  blogBgAfterImg,
  blogPassportBeforeImg,
  blogPassportAfterImg,
  studioSampleWomanImg,
};

/**
 * Maps all 171 existing blog posts into the 8 editorial hub categories
 * without removing or renaming any raw post.category or slug.
 */
export function getBlogHubCategory(post: Pick<BlogPost, 'id' | 'category' | 'toolId' | 'title'>): BlogHubCategory {
  const idLower = post.id.toLowerCase();
  const toolLower = (post.toolId || '').toLowerCase();
  const raw = post.category;

  if (
    idLower.includes('government-form') ||
    idLower.includes('passport-photo') ||
    idLower.includes('passport-size') ||
    idLower.includes('photo-sign') ||
    idLower.includes('aadhaar') ||
    idLower.includes('pan-card') ||
    toolLower.includes('government-form') ||
    toolLower.includes('passport-photo') ||
    toolLower.includes('photo-sign') ||
    toolLower.includes('aadhaar') ||
    toolLower.includes('pan-card')
  ) {
    return 'Government Form Guides';
  }

  if (
    toolLower === 'ai-photo-enhancer' ||
    toolLower === 'background-remover' ||
    toolLower === 'background-changer' ||
    toolLower === 'ai-text-humanizer' ||
    toolLower === 'image-to-text' ||
    toolLower === 'smart-file-assistant' ||
    idLower.includes('ai-photo') ||
    idLower.includes('remove-background') ||
    idLower.includes('ocr')
  ) {
    return 'AI Tools Tutorials';
  }

  if (raw === 'Health & Pregnancy') return 'Health Calculator Guides';
  if (raw === 'Finance & Math' || raw === 'Finance & Calculators') return 'Finance Calculator Guides';
  if (raw === 'Document Management' || raw === 'Career') return 'PDF Tools Tutorials';
  if (
    raw === 'Photography Tools' ||
    raw === 'Design' ||
    raw === 'Design Tips' ||
    raw === 'Image Tools'
  ) {
    return 'Image Tools Tutorials';
  }
  if (
    raw === 'Development' ||
    raw === 'Developer & Data Tools' ||
    raw === 'Technical SEO' ||
    raw === 'SEO & Marketing' ||
    raw === 'Marketing' ||
    raw === 'Social Media' ||
    raw === 'Social Media Tools'
  ) {
    return 'Developer Tools Guides';
  }
  return 'Productivity Tutorials';
}

export function getCategoryBanner(hubCategory: BlogHubCategory): string {
  switch (hubCategory) {
    case 'Government Form Guides':
      return blogBannerGovImg;
    case 'PDF Tools Tutorials':
      return blogBannerPdfImg;
    case 'Image Tools Tutorials':
    case 'AI Tools Tutorials':
      return blogBannerImageImg;
    case 'Developer Tools Guides':
      return blogBannerDevImg;
    case 'Finance Calculator Guides':
    case 'Health Calculator Guides':
      return blogBannerCalcImg;
    case 'Productivity Tutorials':
    default:
      return blogHeroHubImg;
  }
}

export function getPostHeroImage(post: BlogPost): string {
  const enhancement = BLOG_ENHANCEMENTS[post.id];
  if (enhancement?.heroImage) return enhancement.heroImage;
  return getCategoryBanner(getBlogHubCategory(post));
}

export function estimateReadingTime(htmlContent: string, extraSteps = 0, extraFaqs = 0): number {
  const plainText = htmlContent.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const words = plainText ? plainText.split(' ').length : 0;
  const totalWords = words + extraSteps * 45 + extraFaqs * 50;
  return Math.max(2, Math.ceil(totalWords / 200));
}

export function normalizeIsoDate(dateStr: string): string {
  const parsed = Date.parse(dateStr);
  if (Number.isNaN(parsed)) return '2026-04-19';
  return new Date(parsed).toISOString().split('T')[0];
}

export const POPULAR_TUTORIAL_IDS: string[] = [
  'create-passport-size-photo-online-free',
  'remove-background-online-fast-guide',
  'government-form-photo-checker-guide',
  'how-to-compress-pdf-job-applications',
  'ai-photo-enhancer-4x-real-esrgan-gfpgan-browser-guide',
  'how-to-use-image-compressor',
];

const PASSPORT_COMPARISON: BlogComparisonConfig = {
  kind: 'passport-photo',
  title: 'Before & After: Smartphone Portrait to Passport Studio Result',
  subtitle: 'Drag the slider to compare a casual home snapshot against a clean white-background passport portrait.',
  beforeLabel: 'Before: Home Snapshot',
  afterLabel: 'After: Clean Passport Style',
  beforeSrc: blogPassportBeforeImg,
  afterSrc: blogPassportAfterImg,
  beforeAlt: 'Casual smartphone portrait taken indoors with beige wall and doorway in the background',
  afterAlt: 'Same portrait cleanly prepared on a solid pure white background wearing formal dark attire',
  beforeMeta: {
    label: 'Casual Smartphone Photo',
    detail: 'Warm indoor wall, uneven ambient shadows, casual tee',
    sizeText: 'Original',
    dimensions: 'Uncropped',
    status: 'error',
  },
  afterMeta: {
    label: 'Passport-Ready Composition',
    detail: 'Evenly lit face, solid white background, centered head',
    sizeText: '20–50 KB goal',
    dimensions: '35×45 mm / 2×2 in',
    status: 'success',
  },
  aspectClass: 'aspect-square sm:aspect-[5/4] max-w-[540px] mx-auto',
  badgeText: 'Interactive Photo Example',
  disclaimer:
    'Illustrative example generated to show framing and background cleanup. Always verify exact dimensions, dress rules, and background requirements listed on your official passport or exam portal. Formal attire replacement is illustrative and depends on your original photo or studio outfit overlay.',
};

const BG_REMOVER_COMPARISON: BlogComparisonConfig = {
  kind: 'bg-remover',
  title: 'Before & After: Cluttered Room to Clean Studio Cutout',
  subtitle: 'Slide left and right to inspect edge separation around hair and shoulders.',
  beforeLabel: 'Before: Messy Background',
  afterLabel: 'After: Clean White / Cutout',
  beforeSrc: blogBgBeforeImg,
  afterSrc: blogBgAfterImg,
  beforeAlt: 'Portrait photographed inside a cluttered home office with bookshelf, lamp, and plants',
  afterAlt: 'Same exact portrait isolated on a pure flat white background with clean hair edges',
  beforeMeta: {
    label: 'Original Indoor Photo',
    detail: 'Distracting bookshelf, houseplant, curtains & window light',
    sizeText: 'Raw JPG',
    status: 'neutral',
  },
  afterMeta: {
    label: 'Isolated Subject Result',
    detail: 'Clean cutout ready for white background, PNG export, or custom backdrop',
    sizeText: 'PNG / White JPG',
    status: 'success',
  },
  aspectClass: 'aspect-square sm:aspect-[5/4] max-w-[540px] mx-auto',
  badgeText: 'Interactive Cutout Example',
  checkerboardAfter: true,
  disclaimer:
    'Illustrative before-and-after demonstration showing background removal quality goals. Actual cutout edges depend on lighting contrast and hair/edge detail in your uploaded photo.',
};

const AI_ENHANCER_COMPARISON: BlogComparisonConfig = {
  kind: 'ai-enhancer',
  title: 'Before & After: Soft Low-Clarity Photo vs. Crisp Detail',
  subtitle: 'Compare facial sharpness, eye clarity, and natural skin texture side by side.',
  beforeLabel: 'Before: Soft / Blurry',
  afterLabel: 'After: Sharper Detail',
  beforeSrc: studioSampleWomanImg,
  afterSrc: studioSampleWomanImg,
  beforeAlt: 'Softened low-clarity portrait representing blur and compression loss',
  afterAlt: 'Sharper high-clarity portrait representing enhanced facial detail',
  beforeFilter: 'blur(2.4px) contrast(0.9) saturate(0.86) brightness(0.98)',
  beforeMeta: {
    label: 'Soft / Low-Resolution Input',
    detail: 'Blurred edges, flattened texture, mild contrast loss',
    sizeText: 'Soft input',
    status: 'neutral',
  },
  afterMeta: {
    label: 'Restored / Upscaled Target',
    detail: 'Sharper eyes, natural skin micro-texture, balanced contrast',
    sizeText: 'Up to 4× scale',
    dimensions: 'Optional 2440×2578',
    status: 'success',
  },
  aspectClass: 'aspect-square sm:aspect-[5/4] max-w-[540px] mx-auto',
  badgeText: 'Illustrative Sharpness Comparison',
  disclaimer:
    'Illustrative softness-versus-clarity comparison rendered from a single portrait to ensure exact alignment. Real-world Real-ESRGAN and GFPGAN results vary by original blur, lighting, and device hardware.',
};

const IMAGE_COMPRESSOR_COMPARISON: BlogComparisonConfig = {
  kind: 'image-compressor',
  title: 'Before & After: Typical File Size Optimization',
  subtitle: 'Drag the slider to compare visual appearance alongside an illustrative JPG size reduction.',
  beforeLabel: 'Before: ~2.4 MB',
  afterLabel: 'After: ~184 KB',
  beforeMeta: {
    label: 'Uncompressed High-Res Photo',
    detail: 'Camera original suitable for print archiving, slow on web pages',
    sizeText: '~2.4 MB',
    dimensions: '4000 × 3000 px',
    status: 'error',
  },
  afterMeta: {
    label: 'Web-Optimized JPG (80% quality)',
    detail: 'Visually clean with noticeably faster page load & easy upload',
    sizeText: '~184 KB',
    dimensions: '1600 × 1200 px',
    status: 'success',
  },
  aspectClass: 'aspect-square sm:aspect-[5/4] max-w-[540px] mx-auto',
  badgeText: 'Illustrative Size Reduction',
  disclaimer:
    'Example file sizes are illustrative. Actual compressed KB savings depend on image dimensions, format (JPG/PNG/WebP), texture complexity, and your chosen quality slider.',
};

const JPG_TO_PDF_COMPARISON: BlogComparisonConfig = {
  kind: 'jpg-to-pdf',
  title: 'Before & After: Separate JPG Scans to Single Multi-Page PDF',
  subtitle: 'See how individual phone photos combine into one clean, ordered PDF document.',
  beforeLabel: 'Before: 3 JPG Files',
  afterLabel: 'After: 1 Combined PDF',
  beforeMeta: {
    label: 'Multiple Loose Image Files',
    detail: 'Separate scans are easy to lose, misorder, or reject on portals',
    sizeText: '3 files',
    dimensions: '~3.3 MB total',
    status: 'error',
  },
  afterMeta: {
    label: 'Single Ordered PDF Document',
    detail: 'Consistent page sizing, easy emailing, printing, and portal upload',
    sizeText: '1 PDF',
    dimensions: '3 ordered pages',
    status: 'success',
  },
  aspectClass: 'aspect-[16/11] sm:aspect-[16/9]',
  badgeText: 'Illustrative Workflow Diagram',
  disclaimer:
    'Illustrative diagram showing multi-image merging into a single PDF. You can adjust page order, orientation, and margins directly inside the JPG to PDF tool.',
};

const PDF_COMPRESSOR_COMPARISON: BlogComparisonConfig = {
  kind: 'pdf-compressor',
  title: 'Before & After: Oversized Application PDF vs. Optimized PDF',
  subtitle: 'Example comparison showing how compressing embedded images brings a PDF under a 2 MB job portal cap.',
  beforeLabel: 'Before: 8.6 MB',
  afterLabel: 'After: 1.4 MB',
  beforeMeta: {
    label: 'Uncompressed Scanned PDF',
    detail: 'Exceeds typical 2 MB recruiter and government upload caps',
    sizeText: '8.6 MB',
    dimensions: 'Over limit',
    status: 'error',
  },
  afterMeta: {
    label: 'Optimized Resume / Bundle',
    detail: 'Clear text and balanced image DPI ready for fast submission',
    sizeText: '1.4 MB',
    dimensions: '~84% smaller',
    status: 'success',
  },
  aspectClass: 'aspect-[16/11] sm:aspect-[16/9]',
  badgeText: 'Illustrative Size Comparison',
  disclaimer:
    'Illustrative compression chart showing a common scanned PDF scenario. Actual size reduction depends on whether your PDF contains large images versus vector text.',
};

const GOV_FORM_COMPARISON: BlogComparisonConfig = {
  kind: 'gov-form-checker',
  title: 'Before & After: Common Invalid Photo vs. Adjusted Upload Example',
  subtitle: 'Compare typical upload mistakes against dimensions and KB ranges often requested on exam forms.',
  beforeLabel: 'Before: Fails Sample Rules',
  afterLabel: 'After: Matches Sample Rules',
  beforeMeta: {
    label: 'Unchecked Phone Upload',
    detail: 'Oversized PNG, tilted framing, wrong aspect ratio, dim background',
    sizeText: '1.8 MB PNG',
    dimensions: '1080×1920 px',
    status: 'error',
  },
  afterMeta: {
    label: 'Checked & Adjusted File',
    detail: 'Proper JPG format, plain background, within sample 20–50 KB limit',
    sizeText: '38 KB JPG',
    dimensions: '413×531 px',
    status: 'success',
  },
  aspectClass: 'aspect-[16/11] sm:aspect-[16/9]',
  badgeText: 'Illustrative Validation Example',
  disclaimer:
    'Illustrative validation diagram only—this tool does not guarantee official acceptance by any government agency. Always cross-check the latest official notification before submitting your application.',
};

export const BLOG_ENHANCEMENTS: Record<string, BlogEnhancement> = {
  'create-passport-size-photo-online-free': {
    seoTitle: 'Create Passport Size Photo Online Free (Step-by-Step Visual Guide)',
    seoDescription:
      'Create properly sized passport photos with clean white backgrounds and printable A4/4×6 sheets directly in your browser. Includes interactive before/after comparison and FAQs.',
    updatedDate: 'December 2026',
    heroImage: blogBannerGovImg,
    heroAlt: 'Minimal illustration of passport photo sheet layout, crop ruler frame, and validation check',
    featuredBadge: 'Most Popular Guide',
    calloutNote:
      'Privacy note: Cropping, sizing, and sheet export run locally in your browser. Optional AI background removal or suit features may load helper assets when you select them.',
    comparison: PASSPORT_COMPARISON,
    steps: [
      {
        title: 'Upload your portrait photo',
        description:
          'Choose a clear front-facing photo taken in even daylight on your smartphone rear camera. Keep your head level and shoulders visible.',
        tip: 'Stand 4–6 feet away from the camera to avoid wide-angle selfie distortion.',
        visual: 'upload',
        toolId: 'passport-photo-maker',
        toolLabel: 'Open Passport Photo Maker',
      },
      {
        title: 'Replace the background with pure white',
        description:
          'Remove cluttered walls or shadows so your head and hair stand out clearly against a plain white or light studio background.',
        tip: 'Wear a contrasting dark shirt so your shoulders do not blend into the white background.',
        visual: 'remove-bg',
        toolId: 'background-remover',
        toolLabel: 'Open Background Remover',
      },
      {
        title: 'Crop to exact passport dimensions',
        description:
          'Lock the target aspect ratio (such as 35×45 mm for India/UK or 2×2 in for US) and align eyes and chin comfortably inside the guide box.',
        visual: 'crop',
        toolId: 'passport-photo-maker',
        toolLabel: 'Adjust crop guides',
      },
      {
        title: 'Arrange a printable A4 or 4×6 photo sheet',
        description:
          'Generate multiple evenly spaced copies on a single A4 or 4×6 inch sheet with crisp margins ready for home or local shop printing.',
        tip: 'When printing, set scale to 100% (Actual Size) instead of "Fit to Page".',
        visual: 'sheet',
        toolId: 'passport-photo-maker',
        toolLabel: 'Preview print sheet',
      },
      {
        title: 'Verify KB size & download',
        description:
          'If uploading to an online form, check exact pixel dimensions and compress the JPG gently so it stays within your portal limit (often 20–50 KB).',
        visual: 'download',
        toolId: 'government-form-photo-checker',
        toolLabel: 'Check Form Rules',
      },
    ],
    recommendedToolIds: [
      'passport-photo-maker',
      'background-remover',
      'government-form-photo-checker',
      'photo-sign-resizer',
      'image-compressor',
      'pan-card-print-maker',
    ],
    faqs: [
      {
        question: 'Is my portrait uploaded to a server when making a passport photo?',
        answer:
          'Basic resizing, cropping, framing, and printable sheet generation run locally inside your browser. Your original file does not need to be sent to a remote backend for standard passport creation.',
      },
      {
        question: 'What is the most common passport photo size in India?',
        answer:
          'Many Indian exams and passport forms use 35×45 mm (3.5×4.5 cm) or 2×2 inches (51×51 mm). Always double-check the exact pixel and KB specifications in your current official notification.',
      },
      {
        question: 'How do I print the generated passport sheet without shrinking it?',
        answer:
          'Download the sheet at 300 DPI, open it in your print dialog, choose the matching paper size (A4 or 4×6 inch), and select "Actual Size" or "100% scale".',
      },
      {
        question: 'Can I remove a messy room background first?',
        answer:
          'Yes. You can clean up the background with our Background Remover tool first, then bring the crisp image straight into Passport Photo Maker for alignment and sheet layout.',
      },
    ],
  },

  'remove-background-online-fast-guide': {
    seoTitle: 'Remove Background Online Fast: Clean Cutout Guide & Visual Comparison',
    seoDescription:
      'Remove messy photo backgrounds for portraits, e-commerce products, and logos right in your browser. Includes interactive before/after slider, PNG transparency tips, and FAQs.',
    updatedDate: 'December 2026',
    heroImage: blogBannerImageImg,
    heroAlt: 'Minimal illustration of a photo frame with transparent checkerboard cutout and slider bar',
    featuredBadge: 'Before & After Demo',
    calloutNote:
      'Privacy note: Local browser processing keeps your photo on-device once any required segmentation model files are cached in the browser.',
    comparison: BG_REMOVER_COMPARISON,
    steps: [
      {
        title: 'Upload a high-contrast source photo',
        description:
          'Select a sharp JPG, PNG, or WebP photo where the subject has reasonably clear lighting against the background.',
        tip: 'Even daylight makes hair and shoulder edges much cleaner to separate.',
        visual: 'upload',
        toolId: 'background-remover',
        toolLabel: 'Open Background Remover',
      },
      {
        title: 'Isolate the subject automatically',
        description:
          'Let the segmentation engine detect your foreground subject and drop out cluttered shelves, walls, or outdoor backgrounds.',
        visual: 'remove-bg',
        toolId: 'background-changer',
        toolLabel: 'Try Background Changer',
      },
      {
        title: 'Refine edges & pick white or transparent output',
        description:
          'Inspect hairlines and sleeve edges on a zoomed view. Export transparent PNG for designs/logos, or solid white JPG for marketplaces and ID forms.',
        visual: 'crop',
      },
      {
        title: 'Compress transparent PNGs for fast websites',
        description:
          'Transparent PNG files can be large. Run your finished cutout through Image Compressor to keep pages fast and lightweight.',
        visual: 'compress',
        toolId: 'image-compressor',
        toolLabel: 'Compress Output',
      },
    ],
    recommendedToolIds: [
      'background-remover',
      'background-changer',
      'passport-photo-maker',
      'image-compressor',
      'ai-photo-enhancer',
      'image-cropper',
    ],
    faqs: [
      {
        question: 'Why did my transparent background turn white?',
        answer:
          'JPEG does not support alpha transparency. If you need a see-through background for Canva, PowerPoint, or logos, always export your cutout as PNG or WebP.',
      },
      {
        question: 'Can I swap in a studio or office backdrop afterward?',
        answer:
          'Yes! Open the Background Changer tool to drop your subject onto pure white, soft studio grays, office interiors, or custom solid colors.',
      },
      {
        question: 'Does background removal work well with fine hair?',
        answer:
          'Modern segmentation models handle hair edges far better than color-wand tools, especially when there is good brightness contrast between the hair and the wall behind it.',
      },
    ],
  },

  'how-to-use-image-compressor': {
    seoTitle: 'How to Compress Images Without Losing Quality (Visual Size Guide)',
    seoDescription:
      'Learn how to shrink JPG, PNG, and WebP photos from megabytes to kilobytes without muddy artifacts using our free browser Image Compressor.',
    updatedDate: 'December 2026',
    heroImage: blogBannerImageImg,
    heroAlt: 'Minimal illustration showing image optimization and size slider controls',
    comparison: IMAGE_COMPRESSOR_COMPARISON,
    steps: [
      {
        title: 'Upload your oversized photo(s)',
        description: 'Drop one or multiple JPG, PNG, or WebP files directly into the browser compressor.',
        visual: 'upload',
        toolId: 'image-compressor',
        toolLabel: 'Open Image Compressor',
      },
      {
        title: 'Resize dimensions first when needed',
        description:
          'Shrinking a 4000 px phone photo to 1600 px wide cuts file size dramatically before touching quality.',
        tip: 'For blog posts, 1200–1600 px wide is usually plenty sharp.',
        visual: 'crop',
        toolId: 'image-resizer',
        toolLabel: 'Open Image Resizer',
      },
      {
        title: 'Slide quality to find the sweet spot',
        description:
          'Try 75%–82% quality for JPG or WebP photos. Compare text, skin tones, and edges visually before downloading.',
        visual: 'compress',
      },
      {
        title: 'Download your lightweight image',
        description: 'Save your smaller image ready for fast website uploads, email attachments, or online form limits.',
        visual: 'download',
      },
    ],
    recommendedToolIds: [
      'image-compressor',
      'image-resizer',
      'photo-sign-resizer',
      'image-converter',
      'image-cropper',
      'jpg-to-pdf',
    ],
    faqs: [
      {
        question: 'Does reducing quality from 100% to 80% look blurry?',
        answer:
          'For most photographs, 75%–85% JPG or WebP quality looks visually identical at normal viewing size while cutting file weight by 50%–85%.',
      },
      {
        question: 'What is the best format for screenshots with text?',
        answer:
          'PNG or lossless WebP keeps sharp UI text crisp without blocky JPEG halos around letters.',
      },
      {
        question: 'How do I hit an exact limit like 50 KB for a form?',
        answer:
          'Resize pixel dimensions down to the portal target first, then adjust the quality slider or use our Photo & Sign Resizer to target a specific KB cap.',
      },
    ],
  },

  'ai-photo-enhancer-4x-real-esrgan-gfpgan-browser-guide': {
    seoTitle: 'AI Photo Enhancer 4X Guide: Restore Faces & Upscale in Your Browser',
    seoDescription:
      'Restore soft portraits, reduce compression noise, and upscale images 2× or 4× in your browser with Real-ESRGAN and GFPGAN. Includes visual comparison and practical tips.',
    updatedDate: 'December 2026',
    heroImage: blogBannerImageImg,
    heroAlt: 'Minimal illustration showing photo clarity restoration and framing sparkles',
    featuredBadge: 'Browser AI Guide',
    calloutNote:
      'Honest note: The tool downloads neural model weights from a CDN the first time you run it, then executes inference locally on your device via WebGPU/WASM so your photos stay on-device.',
    comparison: AI_ENHANCER_COMPARISON,
    steps: [
      {
        title: 'Upload a portrait or older low-res image',
        description:
          'Works best on compressed WhatsApp photos, scanned prints, slightly soft portraits, and small thumbnails needing extra resolution.',
        visual: 'upload',
        toolId: 'ai-photo-enhancer',
        toolLabel: 'Open AI Photo Enhancer',
      },
      {
        title: 'Select the matching enhancement mode',
        description:
          'Pick "Both" for portraits needing face recovery + upscaling, "Full Photo" for scenes/scans, or "Face Enhancement" for subtle facial clarity.',
        visual: 'remove-bg',
      },
      {
        title: 'Adjust upscale & export crop',
        description:
          'Choose 2× or 4× tiling and Smart Crop, Fill, or Fit framing—including optional exact 2440×2578 px export.',
        visual: 'crop',
      },
      {
        title: 'Inspect the result & download',
        description:
          'Compare eyes, skin texture, and natural identity against the original before saving as crisp JPG or lossless PNG.',
        visual: 'download',
      },
    ],
    recommendedToolIds: [
      'ai-photo-enhancer',
      'background-remover',
      'photo-filters',
      'image-compressor',
      'passport-photo-maker',
      'image-resizer',
    ],
    faqs: [
      {
        question: 'Does AI enhancement work on every extremely blurry photo?',
        answer:
          'No AI tool can recover completely missing details from heavy motion blur or tiny thumbnails. Expect the most realistic results on mildly soft, compressed, or older scanned photos.',
      },
      {
        question: 'Why does the first run take longer?',
        answer:
          'On first use, your browser fetches and caches the ONNX neural model files locally. Subsequent enhancements run much faster, especially on devices with WebGPU acceleration.',
      },
      {
        question: 'Is my photo sent to an external AI API?',
        answer:
          'No. Inference runs locally inside your browser using ONNX Runtime Web.',
      },
    ],
  },

  'converting-jpg-png-to-pdf': {
    seoTitle: 'Convert JPG & PNG to PDF Free: Visual Multi-Page Guide',
    seoDescription:
      'Combine multiple phone photos, receipts, or scanned pages into one neat, ordered PDF directly in your browser. Includes visual workflow diagram and FAQs.',
    updatedDate: 'December 2026',
    heroImage: blogBannerPdfImg,
    heroAlt: 'Minimal illustration of multiple sheets combining into an organized PDF binder',
    comparison: JPG_TO_PDF_COMPARISON,
    steps: [
      {
        title: 'Add your JPG or PNG images',
        description: 'Select all scanned pages, mark sheets, or phone photos you want bundled together.',
        visual: 'upload',
        toolId: 'jpg-to-pdf',
        toolLabel: 'Open JPG to PDF',
      },
      {
        title: 'Arrange page order cleanly',
        description: 'Drag pages into the right sequence so Page 1, Page 2, and Page 3 flow logically for the reader.',
        visual: 'merge',
      },
      {
        title: 'Pick page size, orientation & margins',
        description: 'Select A4 or Fit-to-Image margins so tall portrait scans never look stretched or clipped.',
        visual: 'crop',
      },
      {
        title: 'Download one combined PDF',
        description: 'Export your single PDF file. If it exceeds a portal upload limit, shrink it with Compress PDF next.',
        visual: 'download',
        toolId: 'compress-pdf',
        toolLabel: 'Compress PDF if large',
      },
    ],
    recommendedToolIds: [
      'jpg-to-pdf',
      'png-to-pdf',
      'compress-pdf',
      'merge-pdf',
      'pdf-to-jpg',
      'pdf-password-protect',
    ],
    faqs: [
      {
        question: 'Can I mix portrait and landscape images in one PDF?',
        answer:
          'Yes. Auto-orientation or matching Fit-to-Image layouts help keep each scan upright without squishing it.',
      },
      {
        question: 'What if the final PDF is larger than 2 MB?',
        answer:
          'Simply open the Compress PDF tool right afterward and choose a balanced compression level to bring it comfortably under your upload limit.',
      },
    ],
  },

  'how-to-use-jpg-to-pdf': {
    seoTitle: 'How to Use JPG to PDF Online Free: Step-by-Step Tutorial',
    seoDescription:
      'Turn photos and scans into a single clean PDF in seconds without installing software. Includes visual before/after workflow and compression tips.',
    updatedDate: 'December 2026',
    heroImage: blogBannerPdfImg,
    comparison: JPG_TO_PDF_COMPARISON,
    steps: [
      {
        title: 'Upload multiple JPG photos',
        description: 'Select photos straight from your phone gallery or computer folder.',
        visual: 'upload',
        toolId: 'jpg-to-pdf',
        toolLabel: 'Open JPG to PDF',
      },
      {
        title: 'Reorder pages in seconds',
        description: 'Check page order carefully so certificates and ID proofs appear in the requested sequence.',
        visual: 'merge',
      },
      {
        title: 'Export your single PDF',
        description: 'Click convert and download one clean file ready to email, print, or upload.',
        visual: 'download',
      },
      {
        title: 'Optional: Compress for strict portals',
        description: 'If your portal enforces a 1 MB or 2 MB limit, run the output through Compress PDF.',
        visual: 'compress',
        toolId: 'compress-pdf',
        toolLabel: 'Open Compress PDF',
      },
    ],
    recommendedToolIds: ['jpg-to-pdf', 'png-to-pdf', 'compress-pdf', 'merge-pdf', 'split-pdf', 'pdf-to-jpg'],
    faqs: [
      {
        question: 'Is there a watermark added to the PDF?',
        answer: 'No. Your converted PDF is clean and ready for school, office, or portal submissions.',
      },
      {
        question: 'Does it work on Android and iPhone browsers?',
        answer: 'Yes—you can pick images right from your phone camera roll and save the finished PDF locally.',
      },
    ],
  },

  'how-to-compress-pdf-job-applications': {
    seoTitle: 'Compress PDF for Job Applications: Stay Under 2 MB Without Blurring Text',
    seoDescription:
      'Learn why resume PDFs grow too big and how to shrink them cleanly under 500 KB, 1 MB, or 2 MB ATS portal limits with sharp readable text.',
    updatedDate: 'December 2026',
    heroImage: blogBannerPdfImg,
    heroAlt: 'Minimal illustration of stacked PDF sheets with orange compression slider and padlock',
    featuredBadge: 'Updated Guide',
    comparison: PDF_COMPRESSOR_COMPARISON,
    steps: [
      {
        title: 'Upload your resume or document bundle',
        description: 'Drop your oversized resume, cover letter, or combined certificate PDF into Compress PDF.',
        visual: 'upload',
        toolId: 'compress-pdf',
        toolLabel: 'Open Compress PDF',
      },
      {
        title: 'Choose balanced compression',
        description: 'Start with a medium/balanced preset so embedded photos compress while body text stays crisp.',
        tip: 'Leave a 10–15% safety margin under the portal cap (e.g., target 1.7 MB for a 2 MB limit).',
        visual: 'compress',
      },
      {
        title: 'Verify text readability & ATS selection',
        description: 'Open the compressed PDF, zoom to 125%, and highlight a line of text to confirm it remains sharp and readable.',
        visual: 'check',
      },
      {
        title: 'Save with a clean recruiter-friendly name',
        description: 'Rename using simple letters and underscores (e.g., Rahul_Sharma_Resume_2026.pdf) before submitting.',
        visual: 'download',
      },
    ],
    recommendedToolIds: [
      'compress-pdf',
      'merge-pdf',
      'pdf-editor',
      'split-pdf',
      'pdf-password-protect',
      'jpg-to-pdf',
    ],
    faqs: [
      {
        question: 'Will compressing my resume PDF break ATS parsing?',
        answer:
          'When compression focuses on image optimization rather than rasterizing pages into photos, text remains selectable and readable for recruiters and ATS tools. Always check text selection after exporting.',
      },
      {
        question: 'Why did my PDF size barely change?',
        answer:
          'Text-only PDFs exported cleanly from Word or Google Docs are already very small (under 150 KB). Compression delivers the biggest savings on PDFs containing high-resolution scans or photos.',
      },
      {
        question: 'Can I merge my resume and certificates first?',
        answer:
          'Yes. Combine them using Merge PDF, then run the single combined PDF through Compress PDF once.',
      },
    ],
  },

  'how-to-use-compress-pdf': {
    seoTitle: 'How to Use Compress PDF Online Free: Visual Size Optimization Guide',
    seoDescription:
      'Reduce large PDF files cleanly in your browser for email attachments, job portals, and online applications. Includes size comparison and quality checklist.',
    updatedDate: 'December 2026',
    heroImage: blogBannerPdfImg,
    comparison: PDF_COMPRESSOR_COMPARISON,
    steps: [
      {
        title: 'Upload your large PDF',
        description: 'Drag and drop scanned contracts, ebooks, assignments, or application bundles.',
        visual: 'upload',
        toolId: 'compress-pdf',
        toolLabel: 'Open Compress PDF',
      },
      {
        title: 'Select your target compression level',
        description: 'Pick lighter compression for print quality or stronger compression for strict email and portal caps.',
        visual: 'compress',
      },
      {
        title: 'Spot-check small text & tables',
        description: 'Quickly zoom in on numbers, signatures, and tables to verify legibility.',
        visual: 'check',
      },
      {
        title: 'Download the lighter PDF',
        description: 'Save your compressed copy instantly with no watermarks.',
        visual: 'download',
      },
    ],
    recommendedToolIds: ['compress-pdf', 'merge-pdf', 'split-pdf', 'jpg-to-pdf', 'pdf-to-jpg', 'add-watermark-to-pdf'],
    faqs: [
      {
        question: 'Is there a safe file size target for email attachments?',
        answer:
          'Keeping PDFs under 5–10 MB helps ensure smooth delivery across corporate and academic email servers.',
      },
      {
        question: 'Does compression run inside my browser?',
        answer:
          'Yes, LoveYouTools processes standard PDF compression tasks locally in your browser without requiring account sign-up.',
      },
    ],
  },

  'government-form-photo-checker-guide': {
    seoTitle: 'Government Form Photo Checker Guide: SSC, UPSC, NEET, IBPS & Passport Rules',
    seoDescription:
      'Validate photo & signature dimensions, JPG format, aspect ratio, and KB limits before uploading to online exam portals. Includes illustrative before/after checklist.',
    updatedDate: 'December 2026',
    heroImage: blogBannerGovImg,
    heroAlt: 'Minimal illustration of photo grid sheet, ruler frame, and check badge',
    featuredBadge: 'Exam Prep Essential',
    calloutNote:
      'Important disclaimer: This checker validates common dimensions and file rules to help you spot mistakes early. Portal requirements change over time—always verify your latest official exam notification before final submission.',
    comparison: GOV_FORM_COMPARISON,
    steps: [
      {
        title: 'Pick your exam preset & slot type',
        description: 'Choose SSC, UPSC, NEET/JEE, IBPS, RRB, PAN, or Passport and pick Photo, Signature, or Document.',
        visual: 'check',
        toolId: 'government-form-photo-checker',
        toolLabel: 'Open Form Photo Checker',
      },
      {
        title: 'Upload your JPG, PNG, or WebP file',
        description: 'Drop in your current photo or scanned signature to inspect every rule locally.',
        visual: 'upload',
      },
      {
        title: 'Review failed items & apply Auto-Fix',
        description: 'Spot mismatches in KB size, pixel width/height, ratio, or file format and adjust cleanly.',
        visual: 'compress',
      },
      {
        title: 'Double-check readability & download',
        description: 'Make sure your face, name/date strip (if required), or signature strokes remain clear before uploading.',
        visual: 'download',
      },
    ],
    recommendedToolIds: [
      'government-form-photo-checker',
      'photo-sign-resizer',
      'passport-photo-maker',
      'image-resizer',
      'background-remover',
      'pan-card-print-maker',
    ],
    faqs: [
      {
        question: 'Does passing this checker guarantee official government approval?',
        answer:
          'No third-party tool can guarantee acceptance by a government portal. Always cross-check the exact rules published in your official notification (such as date-of-photo text, ear visibility, or ink color).',
      },
      {
        question: 'Why do portals reject PNG even if the KB size fits?',
        answer:
          'Many legacy exam upload scripts accept only .jpg or .jpeg extensions. Converting cleanly to JPG resolves most format errors.',
      },
      {
        question: 'What is the easiest way to fix a signature scan?',
        answer:
          'Sign with black ink on bright unlined white paper, photograph in daylight, crop tightly, and resize with Photo & Sign Resizer to match the requested width, height, and 10–20 KB range.',
      },
    ],
  },

  'resize-image-government-forms-fast': {
    seoTitle: 'Resize Image for Government Forms Without Blurring: Step-by-Step Guide',
    seoDescription:
      'Resize photos, signatures, and scanned documents to exact pixel dimensions and KB limits without stretching or losing facial clarity.',
    updatedDate: 'December 2026',
    heroImage: blogBannerGovImg,
    comparison: GOV_FORM_COMPARISON,
    steps: [
      {
        title: 'Upload your original photo or signature',
        description: 'Start from your highest-resolution original file so resizing produces the cleanest output.',
        visual: 'upload',
        toolId: 'image-resizer',
        toolLabel: 'Open Image Resizer',
      },
      {
        title: 'Crop to the required aspect ratio first',
        description: 'Never force a square photo into a rectangle by stretching. Crop to the right ratio first.',
        visual: 'crop',
        toolId: 'image-cropper',
        toolLabel: 'Open Image Cropper',
      },
      {
        title: 'Set exact dimensions & KB cap',
        description: 'Enter pixels/cm/mm and lower JPEG quality gradually until you fall safely inside the portal limit.',
        visual: 'compress',
        toolId: 'photo-sign-resizer',
        toolLabel: 'Target Exact KB',
      },
      {
        title: 'Validate with Form Photo Checker',
        description: 'Run one final pass/fail check on dimensions, format, and KB size before uploading.',
        visual: 'check',
        toolId: 'government-form-photo-checker',
        toolLabel: 'Check Final File',
      },
    ],
    recommendedToolIds: [
      'photo-sign-resizer',
      'image-resizer',
      'government-form-photo-checker',
      'passport-photo-maker',
      'image-compressor',
      'aadhaar-card-print-layout',
    ],
    faqs: [
      {
        question: 'Why does shrinking straight to 20 KB make my face look blocky?',
        answer:
          'Compressing a massive 4000 px photo to 20 KB forces extreme quality loss. Resize pixel dimensions down first, then apply moderate compression for much sharper results.',
      },
      {
        question: 'Should I rename my final JPG before uploading?',
        answer:
          'Yes. Use lowercase letters, numbers, and underscores only (like photo_2026.jpg) because older form portals sometimes reject spaces or brackets.',
      },
    ],
  },

  'how-to-combine-pdf-documents-free': {
    seoTitle: 'How to Merge PDF Documents Free Online (Fast & Private Guide)',
    seoDescription:
      'Combine invoices, assignments, resumes, and scanned certificates into one tidy PDF in seconds directly in your browser.',
    updatedDate: 'December 2026',
    heroImage: blogBannerPdfImg,
    comparison: JPG_TO_PDF_COMPARISON,
    steps: [
      {
        title: 'Select all PDFs to combine',
        description: 'Upload two or more PDF files from your computer or phone.',
        visual: 'upload',
        toolId: 'merge-pdf',
        toolLabel: 'Open Merge PDF',
      },
      {
        title: 'Drag files into exact page order',
        description: 'Place your cover page or resume first, followed by supporting documents in order.',
        visual: 'merge',
      },
      {
        title: 'Merge & check page count',
        description: 'Download your single unified PDF and quickly skim page orientation and sequence.',
        visual: 'download',
      },
      {
        title: 'Compress if needed for upload limits',
        description: 'If the combined bundle is larger than a portal cap, shrink it cleanly with Compress PDF.',
        visual: 'compress',
        toolId: 'compress-pdf',
        toolLabel: 'Compress Bundle',
      },
    ],
    recommendedToolIds: ['merge-pdf', 'compress-pdf', 'split-pdf', 'jpg-to-pdf', 'pdf-password-protect', 'pdf-editor'],
    faqs: [
      {
        question: 'Can I remove extra pages after merging?',
        answer: 'Use Split PDF to keep only the exact page ranges you need before sharing.',
      },
      {
        question: 'Does Merge PDF preserve searchable text?',
        answer: 'Yes—vector text and clickable links inside original PDFs are preserved cleanly.',
      },
    ],
  },
};
