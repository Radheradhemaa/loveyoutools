export interface ToolDefinition {
  id: string;
  c: 'image' | 'pdf' | 'generator';
  n: string;
  d: string;
  i: string;
  b: string;
  popular?: boolean;
}

export const tools: ToolDefinition[] = [
  { id: 'background-remover', c: 'image', n: 'AI Background Remover', d: 'Remove image backgrounds instantly with professional precision using MediaPipe & MODNet AI.', i: '🪄', b: '#fff0eb', popular: true },
  { id: 'ai-photo-enhancer', c: 'image', n: 'AI Photo Enhancer 4X', d: 'Enhance blurry photos, restore faces with RestoreFormer++/GFPGAN, upscale 4× with Real-ESRGAN, and export exact 2440×2578 px locally.', i: '✨', b: '#fff0eb', popular: true },
  { id: 'passport-photo-maker', c: 'image', n: 'Passport Photo Maker', d: 'Create professional passport photos with background removal and auto-print layouts.', i: '👤', b: '#fff0eb', popular: true },
  { id: 'a4-photo-sheet-maker', c: 'image', n: 'A4 Photo Sheet Maker', d: 'Arrange multiple photos on A4 Portrait or Landscape sheets in 2, 4, 6, 8, 10, or 35×45mm passport layouts at 300 DPI.', i: '🗂️', b: '#fff0eb', popular: true },
  { id: 'aadhaar-card-print-layout', c: 'image', n: 'Aadhaar Card Print Layout', d: 'Arrange Aadhaar front and back at exact CR80 size (85.6×54mm) on A4 or 4×6 paper with cut marks and 300 DPI PDF export.', i: '🪪', b: '#fff0eb', popular: true },
  { id: 'pan-card-print-maker', c: 'image', n: 'PAN Card Print Maker', d: 'Arrange PAN card front and back for crisp A4 or 4×6 printing with duplex fold guides, borders, and 300 DPI PDF/JPG/PNG export.', i: '💳', b: '#fff0eb', popular: true },
  { id: 'government-form-photo-checker', c: 'image', n: 'Government Form Photo Checker', d: 'Check photo, signature, and document scans for SSC, UPSC, NEET/JEE, IBPS, RRB, PAN, and Passport KB/size rules with 1-click Auto-Fix.', i: '✅', b: '#fff0eb', popular: true },
  { id: 'image-compressor', c: 'image', n: 'Image Compressor', d: 'Compress images without losing quality.', i: '🗜️', b: '#fff0eb', popular: true },
  { id: 'image-to-text', c: 'image', n: 'Image to Text (OCR)', d: 'Extract editable text from images, screenshots, receipts, and scanned documents with 20+ languages.', i: '📝', b: '#fff0eb', popular: true },
  { id: 'photo-sign-resizer', c: 'image', n: 'Photo & Sign Resizer', d: 'Resize photo and signature to exact KB and pixels.', i: '🖼️', b: '#fff0eb', popular: true },
  { id: 'image-resizer', c: 'image', n: 'Image Resizer', d: 'Resize images to exact dimensions.', i: '↔️', b: '#fff0eb' },
  { id: 'image-cropper', c: 'image', n: 'Image Cropper', d: 'Crop images online easily.', i: '✂️', b: '#fff0eb' },
  { id: 'image-converter', c: 'image', n: 'Image Converter', d: 'Convert images between formats.', i: '🔄', b: '#fff0eb' },
  { id: 'image-rotator-flipper', c: 'image', n: 'Image Rotator & Flipper', d: 'Rotate and flip images.', i: '🔃', b: '#fff0eb' },
  { id: 'photo-filters', c: 'image', n: 'Photo Filters', d: 'Apply filters to your photos.', i: '🎨', b: '#fff0eb' },
  { id: 'watermark-adder', c: 'image', n: 'Watermark Adder', d: 'Add customizable text and logo/image watermarks with drag positioning, tiling, blend modes, and batch ZIP export.', i: '💧', b: '#fff0eb', popular: true },
  { id: 'image-metadata-viewer', c: 'image', n: 'Image Metadata Viewer', d: 'View EXIF data of images.', i: '🔍', b: '#fff0eb' },
  { id: 'image-color-picker', c: 'image', n: 'Image Color Picker', d: 'Pick colors from an image.', i: '🎯', b: '#fff0eb' },
  { id: 'gif-maker', c: 'image', n: 'GIF Maker', d: 'Create GIFs from images.', i: '🎬', b: '#fff0eb' },
  { id: 'favicon-generator', c: 'image', n: 'Favicon Generator', d: 'Create pixel-perfect multi-size favicons from any image.', i: '🌟', b: '#fff0eb', popular: true },
  { id: 'svg-to-png', c: 'image', n: 'SVG to PNG Converter', d: 'Convert SVG files to PNG with custom resolution and background.', i: '🔄', b: '#fff0eb' },
  { id: 'photo-collage-maker', c: 'image', n: 'Photo Collage Maker', d: 'Create custom grid photo collages with drag-to-pan slots, aspect ratios, frames, and captions.', i: '🧩', b: '#fff0eb', popular: true },
  { id: 'image-border-frame-maker', c: 'image', n: 'Image Border & Frame Maker', d: 'Add Polaroid, wood, gold luxury, neon glow, 35mm film, and gallery mat frames to photos.', i: '🖼️', b: '#fff0eb', popular: true },
  { id: 'photo-mosaic-maker', c: 'image', n: 'Photo Mosaic Maker', d: 'Build multi-photo tile mosaics (up to 300 photos), self-slice mosaics, or honeycomb hex & diamond mosaics with zoom inspect and 4K/PDF export.', i: '🎨', b: '#fff0eb', popular: true },
  { id: 'sticker-sheet-maker', c: 'image', n: 'Sticker Sheet Maker', d: 'Create printable die-cut vinyl sticker sheets with auto-pack & freeform drag, BG removal, kiss-cut borders, Cricut marks, and 300 DPI PDF/PNG/JPG/SVG cut-line export.', i: '🏷️', b: '#fff0eb', popular: true },
  { id: 'image-to-ascii-art', c: 'image', n: 'Image to ASCII Art', d: 'Convert any photo into monochrome, matrix green, or full-color ASCII art (.TXT, .HTML, .PNG).', i: '⌨️', b: '#fff0eb' },
  { id: 'image-watermark-remover', c: 'image', n: 'Image Watermark Remover', d: 'Remove text watermarks, logos, and blemishes with edge-aware inpainting, texture cloning, and clone stamp.', i: '🪄', b: '#fff0eb', popular: true },

  // PDF CONVERSION TOOLS (bg: #fef3c7)
  { id: 'pdf-to-jpg', c: 'pdf', n: 'PDF to JPG', d: 'Convert PDF pages to JPG images.', i: '🖼️', b: '#fef3c7' },
  { id: 'jpg-to-pdf', c: 'pdf', n: 'JPG to PDF', d: 'Convert JPG images to PDF.', i: '📄', b: '#fef3c7' },
  { id: 'pdf-to-png', c: 'pdf', n: 'PDF to PNG', d: 'Convert PDF pages to PNG images.', i: '🖼️', b: '#fef3c7' },
  { id: 'png-to-pdf', c: 'pdf', n: 'PNG to PDF', d: 'Convert PNG images to PDF.', i: '📄', b: '#fef3c7' },
  { id: 'pdf-to-word', c: 'pdf', n: 'PDF to Word', d: 'Convert PDF files to editable Word (.docx) documents with formatting, tables, images, and OCR.', i: '📝', b: '#fef3c7', popular: true },
  { id: 'word-to-pdf', c: 'pdf', n: 'Word to PDF', d: 'Convert Word (.docx) files to exact 1:1 PDF documents preserving tables, fonts, images, logos, and layout.', i: '📄', b: '#fef3c7', popular: true },

  // PDF EDITING TOOLS (bg: #fef3c7)
  { id: 'crop-pdf', c: 'pdf', n: 'Crop PDF', d: 'Advanced PDF cropper with smart detection and batch processing.', i: '✂️', b: '#fef3c7' },
  { id: 'pdf-editor', c: 'pdf', n: 'Edit PDF', d: 'Advanced PDF editor with text editing and layout preservation.', i: '📝', b: '#fef3c7' },
  { id: 'add-text-to-pdf', c: 'pdf', n: 'Add Text to PDF', d: 'Add custom text to PDF pages.', i: '✍️', b: '#fef3c7' },
  { id: 'add-image-to-pdf', c: 'pdf', n: 'Add Image to PDF', d: 'Insert images into PDF pages.', i: '🖼️', b: '#fef3c7' },
  { id: 'add-page-numbers', c: 'pdf', n: 'Add Page Numbers', d: 'Add page numbers to PDF.', i: '🔢', b: '#fef3c7' },
  { id: 'add-watermark-to-pdf', c: 'pdf', n: 'Add Watermark to PDF', d: 'Add customizable text or logo watermarks to PDF pages with live multi-page preview, drag positioning, tiling grid, and page range rules.', i: '💧', b: '#fef3c7' },

  // PDF MANAGEMENT TOOLS (bg: #fef3c7)
  { id: 'merge-pdf', c: 'pdf', n: 'Merge PDF', d: 'Combine multiple PDFs into one.', i: '🔗', b: '#fef3c7', popular: true },
  { id: 'split-pdf', c: 'pdf', n: 'Split PDF', d: 'Extract pages from your PDF.', i: '✂️', b: '#fef3c7', popular: true },
  { id: 'extract-pages-from-pdf', c: 'pdf', n: 'Extract Pages from PDF', d: 'Extract specific pages.', i: '📑', b: '#fef3c7' },
  { id: 'delete-pdf-pages', c: 'pdf', n: 'Delete PDF Pages', d: 'Remove pages from PDF.', i: '🗑️', b: '#fef3c7' },
  { id: 'reorder-pdf-pages', c: 'pdf', n: 'Reorder PDF Pages', d: 'Change the order of pages.', i: '🔄', b: '#fef3c7' },
  { id: 'rotate-pdf-pages', c: 'pdf', n: 'Rotate PDF Pages', d: 'Rotate pages in PDF.', i: '🔃', b: '#fef3c7' },

  // PDF OPTIMIZATION & SECURITY TOOLS (bg: #fef3c7)
  { id: 'compress-pdf', c: 'pdf', n: 'Compress PDF', d: 'Reduce PDF file size.', i: '🗜️', b: '#fef3c7' },
  { id: 'pdf-password-protect', c: 'pdf', n: 'PDF Password Protect', d: 'Add password to PDF.', i: '🔒', b: '#fef3c7' },

  // PDF UTILITY & ADVANCED TOOLS (bg: #fef3c7)
  { id: 'pdf-page-counter', c: 'pdf', n: 'PDF Page Counter', d: 'Count pages in PDF files.', i: '📊', b: '#fef3c7' },
  { id: 'pdf-metadata-viewer', c: 'pdf', n: 'PDF Metadata Viewer', d: 'View PDF metadata.', i: '📋', b: '#fef3c7' },
  { id: 'remove-pdf-metadata', c: 'pdf', n: 'Remove PDF Metadata', d: 'Clear PDF metadata.', i: '🧹', b: '#fef3c7' },
  { id: 'flatten-pdf', c: 'pdf', n: 'Flatten PDF', d: 'Flatten PDF forms and layers.', i: '🥞', b: '#fef3c7' },
  { id: 'pdf-to-zip', c: 'pdf', n: 'PDF to ZIP', d: 'Extract PDF pages to ZIP.', i: '🗜️', b: '#fef3c7' },
  { id: 'pdf-reader-online', c: 'pdf', n: 'PDF Reader Online', d: 'Read PDF files online.', i: '👁️', b: '#fef3c7' },
  { id: 'pdf-metadata-editor', c: 'pdf', n: 'PDF Metadata Editor', d: 'Edit PDF title, author, subject, keywords, dates, and custom properties or strip metadata cleanly.', i: '🏷️', b: '#fef3c7' },
  { id: 'pdf-image-extractor', c: 'pdf', n: 'PDF Image Extractor', d: 'Extract all embedded photos, logos, and graphics from PDF files at native resolution with ZIP export.', i: '🖼️', b: '#fef3c7', popular: true },
  { id: 'pdf-grayscale-converter', c: 'pdf', n: 'PDF Grayscale Converter', d: 'Convert color PDFs to grayscale, print-crisp monochrome, or 1-bit B&W with live side-by-side preview.', i: '🌗', b: '#fef3c7' },
  { id: 'pdf-page-number-designer', c: 'pdf', n: 'PDF Page Number Designer', d: 'Design custom page numbers with Roman numerals, mirror margins, badge boxes, custom templates, and live preview.', i: '🔢', b: '#fef3c7', popular: true },
  { id: 'pdf-booklet-maker', c: 'pdf', n: 'PDF Booklet Maker', d: 'Arrange PDF pages into print-ready saddle-stitch booklets with fold lines, gutter margins, and duplex options.', i: '📖', b: '#fef3c7', popular: true },
  { id: 'pdf-to-editable-html', c: 'pdf', n: 'PDF to Editable HTML', d: 'Extract PDF headings, paragraphs, and figures into an interactive WYSIWYG and HTML source editor.', i: '🌐', b: '#fef3c7' },
  { id: 'pdf-page-reorder-studio', c: 'pdf', n: 'PDF Page Reorder Studio', d: 'Visually reorder, rotate, duplicate, reverse, or remove PDF pages with drag-and-drop and undo.', i: '🗂️', b: '#fef3c7', popular: true },
  { id: 'pdf-redaction-tool', c: 'pdf', n: 'PDF Redaction Tool', d: 'Permanently black out sensitive text, emails, and IDs by rasterizing pages so hidden content cannot be copied.', i: '🕶️', b: '#fef3c7', popular: true },
  { id: 'pdf-form-filler', c: 'pdf', n: 'PDF Form Filler', d: 'Fill interactive AcroForm PDF fields or click to place text, checkmarks, and dates onto flat PDF forms.', i: '📋', b: '#fef3c7', popular: true },
  { id: 'pdf-signature-studio', c: 'pdf', n: 'PDF Signature Studio', d: 'Draw, type in script fonts, or upload a transparent signature and drag-to-place it onto any PDF page.', i: '✒️', b: '#fef3c7', popular: true },
  { id: 'pdf-compare-tool', c: 'pdf', n: 'PDF Compare Tool', d: 'Compare two PDF files page-by-page with pixel diff overlays, side-by-side view, and added/removed text detection.', i: '⚖️', b: '#fef3c7' },
  { id: 'pdf-bookmark-generator', c: 'pdf', n: 'PDF Bookmark Generator', d: 'Auto-detect headings and build hierarchical PDF navigation bookmarks plus an optional clickable Table of Contents page.', i: '🔖', b: '#fef3c7' },
  { id: 'pdf-blank-page-remover', c: 'pdf', n: 'PDF Blank Page Remover', d: 'Automatically scan and detect blank or near-empty PDF pages with adjustable ink threshold and batch removal.', i: '🧹', b: '#fef3c7' },
  { id: 'pdf-print-layout-optimizer', c: 'pdf', n: 'PDF Print Layout Optimizer', d: 'Arrange 1, 2, 4, 6, or 9 PDF pages per sheet with borders, custom gaps, and eco ink-saver grayscale mode.', i: '🖨️', b: '#fef3c7' },
  { id: 'pdf-to-long-image', c: 'pdf', n: 'PDF to Long Image', d: 'Stitch PDF pages vertically or horizontally into a single long PNG, JPG, or WebP scroll image with auto-chunking.', i: '📜', b: '#fef3c7' },
  { id: 'pdf-page-size-converter', c: 'pdf', n: 'PDF Page Size Converter', d: 'Convert PDF pages to standardized A4, US Letter, Legal, A3, A5, or custom millimeter sizes with fit/fill scaling.', i: '📐', b: '#fef3c7' },
  { id: 'pdf-invoice-generator', c: 'pdf', n: 'PDF Invoice Generator', d: 'Create professional GST and tax invoices with custom logos, templates, multi-currency totals, and vector PDF export.', i: '🧾', b: '#fef3c7', popular: true },

  // QR CODE GENERATOR (Image Tools category)
  { id: 'qr-code-generator', c: 'image', n: 'QR Code Generator', d: 'Design QR codes in custom frames, dot shapes, brand logos, gradients, and multi-copy sheet printing.', i: '⬛', b: '#fff0eb', popular: true },
];
