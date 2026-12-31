const CATEGORY_PROFILES = {
  image: {
    noun: 'Image Utility',
    audience: 'photographers, students, designers, and government exam applicants',
    privacyNote: 'Image editing and resizing run in your browser using HTML5 Canvas and WebAssembly whenever possible.',
    supportedFormats: 'JPG, JPEG, PNG, WebP (and SVG where supported)',
    keyFeatures: [
      'Live visual preview before exporting',
      'Clean downloads with no added watermarks',
      'Responsive controls for desktop and mobile touchscreens',
      'Practical presets for print, web, and application forms',
    ],
    useCases: [
      'Prepare crisp photos and signatures for online job, visa, passport, and scholarship portals.',
      'Optimize product pictures, thumbnails, and web assets for faster page load speed.',
      'Edit, watermark, frame, or convert images directly without installing desktop software.',
    ],
    steps: (name) => [
      { title: 'Upload or Drop Your Image', text: `Select a JPG, PNG, WebP, or SVG photo from your phone or computer inside the ${name} workspace.` },
      { title: 'Customize Visual Settings', text: `Adjust dimensions, filters, quality sliders, or editing controls and preview the live output immediately.` },
      { title: 'Download High-Resolution Result', text: `Export your finished image cleanly with no watermarks or signup required.` },
    ],
  },
  pdf: {
    noun: 'PDF Document Tool',
    audience: 'students, legal teams, accountants, freelancers, and office professionals',
    privacyNote: 'Most PDF parsing, rendering, and assembly happen directly in browser memory so your documents stay on your device.',
    supportedFormats: 'PDF (plus DOCX, JPG, PNG, or TXT depending on the converter)',
    keyFeatures: [
      'Browser-based PDF processing without account walls',
      'Visual page previews and layout controls',
      'Clean PDF exports without added watermarks',
      'Works on Windows, Mac, Android, and iPhone browsers',
    ],
    useCases: [
      'Edit, organize, annotate, sign, or redact contracts, invoices, and academic papers cleanly.',
      'Format multi-page PDFs for duplex booklet printing, N-up sheets, or standardized A4/Letter sizes.',
      'Convert between PDF, Word, editable HTML, high-resolution images, and print-ready archives.',
    ],
    steps: (name) => [
      { title: 'Open Your PDF File', text: `Drag and drop your PDF document into ${name}.` },
      { title: 'Configure Pages & Options', text: `Preview pages visually and adjust your layout, security, or conversion settings in real time.` },
      { title: 'Export Clean PDF Output', text: `Download your processed PDF or extracted files immediately with no added watermarks or signups.` },
    ],
  },
  calculator: {
    noun: 'Planning Calculator',
    audience: 'salaried professionals, investors, business owners, students, and families',
    privacyNote: 'Calculations run locally inside your browser—your entered financial or health values are not sent to a server.',
    supportedFormats: 'Numeric inputs, percentages, dates, and optional CSV/print summaries',
    keyFeatures: [
      'Instant recalculation as you adjust inputs',
      'Clear breakdowns and readable schedules',
      'Helpful presets tailored for common planning scenarios',
      'Mobile-friendly layout with zero registration',
    ],
    useCases: [
      'Compare loan EMIs, prepayment interest savings, and tax deductions before applying with a bank.',
      'Estimate maturity values for fixed deposits, recurring deposits, PPF, EPF, and retirement gratuity.',
      'Compute GST tax splits, profit margins, break-even points, BMI, and cycle estimates.',
    ],
    steps: (name) => [
      { title: 'Enter Your Values', text: `Input your amount, rate, tenure, date, or measurement inside ${name}.` },
      { title: 'Explore Scenarios & Breakdowns', text: `Review interactive schedules, splits, and visual comparisons automatically.` },
      { title: 'Copy or Export Summary', text: `Keep your calculated breakdown for budgeting, planning, or reference.` },
    ],
  },
  developer: {
    noun: 'Developer & Data Utility',
    audience: 'software engineers, data analysts, DevOps teams, and QA testers',
    privacyNote: 'Most code formatting, decoding, conversion, and cleaning run locally inside your browser tab.',
    supportedFormats: 'JSON, XML, SQL, CSV, HTML, Markdown, JWT, Regex, and XLSX exports where applicable',
    keyFeatures: [
      'Live syntax checks and readable formatted output',
      'One-click copy and clean file downloads',
      'Support for common data and query dialects',
      'Fast browser workflow without installing CLI tools',
    ],
    useCases: [
      'Inspect, validate, transform, and convert structured payloads across JSON, XML, CSV, Excel, SQL, and Markdown.',
      'Debug regular expressions, decode JWT tokens, and build cron schedules right in your browser.',
      'Clean messy spreadsheet exports, deduplicate rows, and generate Excel or Google Sheets formulas.',
    ],
    steps: (name) => [
      { title: 'Paste Code, Data, or Upload File', text: `Insert your JSON, XML, SQL, CSV, token, or expression into the ${name} editor.` },
      { title: 'Select Formatting or Transform Rules', text: `Toggle syntax dialects, validation rules, filters, or parsing options with instant live feedback.` },
      { title: 'Copy or Export Output', text: `Copy the formatted result with one click or download clean output files.` },
    ],
  },
  text: {
    noun: 'Writing & Text Utility',
    audience: 'writers, editors, students, marketers, and developers',
    privacyNote: 'Drafts, resumes, and text inputs are processed in your browser without requiring an account.',
    supportedFormats: 'Plain text, copied content, and DOCX/PDF/HTML/Markdown where supported',
    keyFeatures: [
      'Real-time text editing, counting, or comparison',
      'One-click copy and export options',
      'Clean distraction-free workspace',
      'Works smoothly on mobile and desktop browsers',
    ],
    useCases: [
      'Polish articles, check readability, compare revisions line-by-line, and clean up formatting noise.',
      'Convert text cases, remove duplicate lines, sort lists, and encode or decode text strings effortlessly.',
      'Build ATS-friendly resumes and edit documents right in your browser.',
    ],
    steps: (name) => [
      { title: 'Paste or Load Your Text', text: `Type, paste, or upload your text content directly into ${name}.` },
      { title: 'Choose Processing Options', text: `Apply formatting rules, diff comparisons, sorting, or cleanup toggles in real time.` },
      { title: 'Copy or Download Clean Text', text: `Grab the transformed text or export files ready for publishing or submission.` },
    ],
  },
  seo: {
    noun: 'SEO & Web Optimization Tool',
    audience: 'bloggers, digital marketers, SEO specialists, and site owners',
    privacyNote: 'Text analysis and tag generation run right inside your browser without paywalls or login prompts.',
    supportedFormats: 'URLs, HTML snippets, keywords, and drafted article text',
    keyFeatures: [
      'Practical character and density guidance',
      'Copy-ready HTML meta, Open Graph, and robots.txt snippets',
      'Clean formatting with no clutter or signups',
      'Quick workflow for publishers and developers',
    ],
    useCases: [
      'Craft clear meta titles, descriptions, Open Graph tags, and robots.txt directives.',
      'Review keyword frequency, clean URL slugs, and prepare structured web metadata.',
      'Streamline day-to-day on-page publishing checks.',
    ],
    steps: (name) => [
      { title: 'Enter Content or Page Details', text: `Provide your target keywords, page title, URL, or content snippet inside ${name}.` },
      { title: 'Analyze & Fine-Tune Output', text: `Review live character limits, keyword balance, or generated tags and adjust until clear.` },
      { title: 'Copy Ready-to-Deploy Snippets', text: `Copy clean HTML tags, slugs, or audit insights straight into your website or CMS.` },
    ],
  },
  generator: {
    noun: 'Generator Utility',
    audience: 'creators, marketers, event organizers, and developers',
    privacyNote: 'Generated codes, passwords, and picks are created directly in your browser using standard Web APIs.',
    supportedFormats: 'Text, URLs, CSV/TXT lists, PNG/SVG downloads',
    keyFeatures: [
      'Instant generation with live visual preview',
      'Customizable styles, colors, lengths, and layouts',
      'Copy-ready text or downloadable image/SVG exports',
      'Zero signup required',
    ],
    useCases: [
      'Create custom QR codes with brand colors and logos, or 1D retail barcodes in seconds.',
      'Generate strong passwords, color palettes, and fair random picks right in your browser.',
      'Export crisp assets for print and web campaigns.',
    ],
    steps: (name) => [
      { title: 'Configure Your Inputs', text: `Enter text, links, length, or list items inside ${name}.` },
      { title: 'Customize Visual Style', text: `Pick colors, sizes, formats, or complexity levels with an instant live preview.` },
      { title: 'Copy or Download Assets', text: `Download high-resolution files or copy generated values in a single click.` },
    ],
  },
  social: {
    noun: 'Social Media Creator Tool',
    audience: 'YouTubers, Instagram creators, social media managers, and marketers',
    privacyNote: 'Draft captions, tags, bios, and preview limits directly in your browser without connecting social accounts.',
    supportedFormats: 'Video URLs, captions, hashtags, bios, and emojis',
    keyFeatures: [
      'Fast copy-and-paste workflows for creators',
      'Platform-aware character limits and formatting',
      'No social account login required',
      'Responsive design for quick mobile posting',
    ],
    useCases: [
      'Preview and save YouTube thumbnails, check post character limits, and organize hashtag lists.',
      'Write clear captions and social bios faster.',
      'Speed up daily content publishing workflows across mobile and desktop.',
    ],
    steps: (name) => [
      { title: 'Enter Topic or Media Link', text: `Paste your video link, post draft, or niche keywords into ${name}.` },
      { title: 'Refine Suggestions & Format', text: `Review previews, character counts, or generated variations to match your voice.` },
      { title: 'Copy or Save Instantly', text: `Copy formatted captions and tags or save thumbnails directly to your device.` },
    ],
  },
};

const CUSTOM_META = {
  'pdf-editor': {
    title: 'Free Online PDF Editor Without Watermark | Edit PDF Text',
    description:
      'Edit PDF text online free with no signup or watermark. Modify existing PDF text, insert images, sign, and download cleanly in your browser.',
    keywords:
      'free online pdf editor without watermark, edit pdf text online free no signup, modify pdf text online, browser pdf editor, edit pdf free',
    faqs: [
      {
        q: 'How can I edit PDF text online for free without a watermark?',
        a: 'Upload your document to our editor, click the text you want to modify, type your new content, and click export. Zero watermarks are added to your downloaded file.',
      },
      {
        q: 'Will anyone else be able to see my uploaded PDF?',
        a: 'No. Your PDF file is processed entirely inside your web browser. No document data is stored on external servers, keeping sensitive files private.',
      },
      {
        q: 'Does this PDF editor preserve original formatting?',
        a: 'Yes. The engine matches the original font family, size, color, and weight while cleanly replacing text on the same baseline coordinate.',
      },
      {
        q: 'Do I need to sign up or create an account to edit PDFs?',
        a: 'Not at all. Edit PDF text online completely free with no signup, no credit card, and no email registration required.',
      },
    ],
  },
  'jpg-to-pdf': {
    title: 'JPG to PDF Converter – Free Online Image to PDF Tool',
    description:
      'Convert JPG and PNG images into PDF documents online. Arrange images, adjust page settings, preview and download your PDF.',
    keywords:
      'jpg to pdf converter, image to pdf online free, convert jpg to pdf, png to pdf, combine images into pdf',
    supportedFormats: 'JPG, JPEG, PNG images exported as a single PDF document',
    faqs: [
      {
        q: 'How do I convert JPG images to a single PDF online?',
        a: 'Upload one or more JPG or PNG images, arrange them in your preferred order, choose page size and margin settings, preview the result, and download your PDF.',
      },
      {
        q: 'Can I combine multiple JPG and PNG files into one PDF?',
        a: 'Yes. You can add multiple images, reorder them, adjust orientation, and export them together in a single PDF document.',
      },
      {
        q: 'Do I need to install software or create an account?',
        a: 'No. The converter works directly in modern desktop and mobile browsers with no signup or watermark added.',
      },
    ],
  },
  'passport-photo-maker': {
    title: 'Free Passport Photo Maker Online – Create ID Photos',
    description:
      'Create passport-size and ID photos online with photo cropping, background options, and printable photo layouts.',
    keywords:
      'passport photo maker online free, create id photo online, passport size photo 35x45mm, visa photo maker, printable passport sheet',
    faqs: [
      {
        q: 'Is this passport photo maker truly free with no watermark?',
        a: 'Yes. Creating, removing the background, adding a border frame, and downloading HD single photos or 4x6 / A4 print sheets is 100% free with zero watermarks.',
      },
      {
        q: 'Does the AI background remover cost money?',
        a: 'No. Our built-in AI background remover is completely free and lets you swap messy backgrounds for clean white, blue, or custom colors right away.',
      },
      {
        q: 'What passport photo sizes are supported?',
        a: 'Presets include India (35x45mm), US Visa/Passport (2x2 inch / 51x51mm), UK, Schengen, Canada, Australia, and custom pixel/mm/KB dimensions.',
      },
      {
        q: 'How do I print multiple passport photos on 4x6 or A4 paper?',
        a: 'Switch to the print sheet option, choose 4x6 inch or A4 paper, toggle the crisp black border if needed, and download the high-DPI JPG or PDF ready to print.',
      },
    ],
  },
  'a4-photo-sheet-maker': {
    title: 'A4 Photo Sheet Maker Online Free | 300 DPI Print PDF & JPG',
    description:
      'Arrange multiple photos on A4 Portrait or Landscape sheets free online. Choose 2, 4, 6, 8, 10, or 35x45mm passport layouts, crop, rotate, add borders, and export 300 DPI PDF, JPG, or PNG.',
    keywords:
      'a4 photo sheet maker online free, print multiple photos on one a4 page, a4 passport photo sheet maker, 300 dpi a4 photo collage print, photo grid maker a4 pdf',
    faqs: [
      {
        q: 'How do I print multiple photos on a single A4 sheet at 300 DPI?',
        a: 'Upload your images, pick A4 Portrait or Landscape, choose a layout (2, 4, 6, 8, 10, or 35×45 mm passport size), adjust spacing and borders, and download as a 300 DPI PDF, JPG, or PNG.',
      },
      {
        q: 'Does A4 Photo Sheet Maker create multiple pages automatically?',
        a: 'Yes. When your uploaded photos or copy counts exceed one A4 page, extra A4 pages are created automatically and exported together inside a single multi-page PDF or ZIP archive.',
      },
      {
        q: 'Can I crop, rotate, and rearrange images on the sheet?',
        a: 'Yes. Drag and drop images to reorder them directly on the A4 preview or photo tray, and click Crop/Rotate on any photo to crop ratios, rotate 90°, flip, zoom, or adjust copies.',
      },
      {
        q: 'Are my photos uploaded to any server?',
        a: 'No. Every image, layout, preview, and 300 DPI PDF/JPG/PNG export is rendered locally inside your browser for complete privacy.',
      },
    ],
  },
  'docs-editor': {
    title: 'Docs Editor Online Free | Word (.DOCX) & PDF Document Editor',
    description:
      'Edit documents online free with a full-featured Word-style Docs Editor. Import and export real .docx, PDF, HTML, Markdown, RTF, and TXT with tables, templates, signatures, headers, watermarks, find & replace, and voice typing.',
    keywords:
      'docs editor online free, word document editor online, edit docx online free, online rich text editor pdf export, free google docs alternative browser, document writer templates',
    faqs: [
      {
        q: 'Can I open and edit Microsoft Word (.docx) files?',
        a: 'Yes. Click Import to load any .docx, .html, .md, .rtf, or .txt file directly in your browser. Headings, bold/italic styles, tables, lists, links, and embedded images are preserved for editing.',
      },
      {
        q: 'Which formats can I download my document as?',
        a: 'Export directly to editable Word (.docx), paginated print-ready PDF with headers/footers and page numbers, standalone HTML, Markdown (.md), Rich Text (.rtf), or plain text (.txt).',
      },
      {
        q: 'Are my documents saved automatically and kept private?',
        a: 'Yes. Every edit stays 100% inside your browser and auto-saves locally to your device. You can also manage multiple documents and save named version snapshots.',
      },
      {
        q: 'Does Docs Editor include tables, signatures, and page setup?',
        a: 'Yes. Insert custom tables with add/delete row and column controls, draw handwritten signatures, pick paper sizes (A4, Letter, Legal, A5, B5), customize margins, and add headers, footers, page numbers, and diagonal watermarks.',
      },
    ],
  },
  'sticker-sheet-maker': {
    title: 'Sticker Sheet Maker Free | Die-Cut, Cricut SVG & 300 DPI PDF',
    description:
      'Create printable die-cut sticker sheets free online. Auto-pack or drag & drop stickers, remove backgrounds, add vinyl borders & kiss-cut lines, and export 300 DPI PDF, transparent PNG, JPG, or Cricut SVG cut lines.',
    keywords:
      'sticker sheet maker online free, die cut sticker sheet generator, printable sticker sheet a4 pdf, cricut sticker sheet maker svg, kiss cut sticker maker free, vinyl sticker sheet creator',
    faqs: [
      {
        q: 'How do I make a printable die-cut sticker sheet for free?',
        a: 'Upload your PNG/JPG images (or add text badges and emojis), pick Die-Cut or a geometric shape, adjust vinyl border width and spacing, then download a 300 DPI PDF, transparent PNG, JPG, or vector Cut-Lines SVG.',
      },
      {
        q: 'Can I remove photo backgrounds before making stickers?',
        a: 'Yes. Select any uploaded image sticker and use Solid BG Erase for instant white/solid background removal or AI Remove BG for clean cutouts of people, pets, and products.',
      },
      {
        q: 'Does Sticker Sheet Maker support Cricut and Silhouette printers?',
        a: 'Yes. Enable Cricut/Silhouette Registration Marks, export your sticker sheet as a transparent 300 DPI PNG, and download the matching millimeter-accurate Cut-Lines SVG file.',
      },
      {
        q: 'Can I arrange stickers freely by dragging or auto-pack multiple pages?',
        a: 'Yes. Switch freely between Auto-Pack (which maximizes sheet fill and automatically creates extra pages) and Freeform Drag (move, resize, rotate, snap to guides, and reorder layers).',
      },
    ],
  },
  'photo-mosaic-maker': {
    title: 'Photo Mosaic Maker Online Free | 4K Multi-Photo Tile Mosaic',
    description:
      'Create true multi-photo mosaics using up to 300 photos, self-sliced mosaics, or honeycomb hex and diamond geometric mosaics free online. Perceptual color matching, zoom inspect, and 4K PNG, JPG, WebP, or A4 PDF export.',
    keywords:
      'photo mosaic maker online free, make photo mosaic from multiple photos, mosaic picture generator 4k, hexagon photo mosaic maker, self photo mosaic creator, high resolution mosaic pdf',
    faqs: [
      {
        q: 'How many tile photos can I use in Photo Mosaic Maker?',
        a: 'You can upload up to 300 tile photos in Photo Library mode. Each photo is matched to target cells using perceptual color distance with anti-repeat spacing and max-use controls.',
      },
      {
        q: 'What if I only have one photo to create a mosaic?',
        a: 'Switch to Self-Slice mode to automatically split your target photo into 64 color-matched image tiles, or use Artistic mode for geometric pixel/glass tiles with 3D gloss.',
      },
      {
        q: 'Which tile shapes and export formats are supported?',
        a: 'Choose Square, Rounded, Circle, Honeycomb Hexagon, or Diamond tiles. Export in HD (1600px), Ultra HD (2800px), or 4K Poster (4200px) as PNG, JPG, WebP, or print-ready A4 PDF.',
      },
      {
        q: 'Can I inspect individual tiles and compare with the original photo?',
        a: 'Yes. Drag the live Before/After split handle directly on the canvas, zoom up to 400% to inspect tiny tiles, and hover any cell to preview the exact tile photo used.',
      },
    ],
  },
  'aadhaar-card-print-layout': {
    title: 'Aadhaar Card Print Layout Online Free | Front Back A4 300 DPI',
    description:
      'Arrange Aadhaar card front and back at exact CR80 size (85.6×54mm) on A4 or 4×6 paper free. Add rounded corners, borders, cut marks, or duplex fold lines and export 300 DPI PDF, JPG, or PNG privately.',
    keywords:
      'aadhaar card print layout online, aadhaar front back print on a4, pvc aadhaar card size 85.6 x 54 mm, aadhaar card print maker free, aadhaar card print pdf 300 dpi',
    faqs: [
      {
        q: 'What is the exact Aadhaar card print size?',
        a: 'Standard Aadhaar PVC cards follow ISO CR80 dimensions: 85.6 × 54.0 mm with 3.18 mm rounded corners. Keep printer scale at 100% (Actual Size) for an exact cutout.',
      },
      {
        q: 'Are my Aadhaar front and back images uploaded to any server?',
        a: 'No. Everything runs 100% inside your browser memory. Your card images are never transmitted or stored anywhere.',
      },
      {
        q: 'Can I print front and back side-by-side or with a duplex fold line?',
        a: 'Yes. Choose Side by Side, Top & Bottom, or Duplex Fold (which adds a dashed fold guide between front and back) and print up to 5 pairs per A4 sheet.',
      },
      {
        q: 'Which file formats can I download?',
        a: 'Export print-ready 300 DPI or 150 DPI PDF, JPG, and PNG files, or print directly through the built-in Print Preview.',
      },
    ],
  },
  'pan-card-print-maker': {
    title: 'PAN Card Print Maker Online Free | Front Back CR80 A4 PDF',
    description:
      'Create crisp front and back PAN card print layouts at exact CR80 size (85.6×54mm) on A4 or 4×6 paper. Crop, enhance contrast, toggle B&W photocopy mode, and download 300 DPI PDF, JPG, or PNG free.',
    keywords:
      'pan card print maker online, pan card front back print on a4, pan card photocopy layout, pan card print size pdf, cr80 pan card print tool',
    faqs: [
      {
        q: 'How do I print PAN card front and back on one A4 page?',
        a: 'Upload your PAN front and back scans, choose Side by Side, Top & Bottom, or Duplex Fold, optionally switch on B&W Photocopy or borders, and click PDF or Print Preview.',
      },
      {
        q: 'Is it safe to use PAN Card Print Maker?',
        a: 'Yes. All cropping, brightness adjustments, layout rendering, and PDF/JPG/PNG exports happen strictly inside your browser with zero server uploads.',
      },
      {
        q: 'Can I crop tilted scans and adjust contrast?',
        a: 'Yes. Click the crop icon on either card side to trim tightly around the edges, rotate 90°, flip, and boost brightness or contrast before printing.',
      },
      {
        q: 'What printer setting gives true wallet size?',
        a: 'Select Actual Size / 100% Scale in your printer dialog instead of Fit to Page so the printed PAN card measures exactly 85.6 × 54.0 mm.',
      },
    ],
  },
  'government-form-photo-checker': {
    title: 'Government Form Photo Checker – Check Photo & Signature',
    description:
      'Check your photo and signature dimensions, file size, and format against government application requirements.',
    keywords:
      'government form photo checker, ssc photo signature checker, upsc photo validator, exam photo size checker, signature kb checker',
    faqs: [
      {
        q: 'Which government exam photo rules are supported?',
        a: 'Built-in presets cover SSC (CGL/CHSL/GD/MTS), UPSC (IAS/NDA/CDS), NEET/JEE/CUET (NTA), IBPS/SBI Bank, RRB Railway, PAN Card (NSDL/UTI), Indian Passport/Visa, plus Custom rules.',
      },
      {
        q: 'What does the photo and signature checker validate?',
        a: 'It checks file format (JPG/JPEG), KB size range, pixel dimensions, aspect ratio, estimated 200 DPI print size, and background brightness or ink-to-paper contrast.',
      },
      {
        q: 'How does 1-click Auto-Fix work?',
        a: 'Auto-Fix resizes your photo or signature to the recommended dimensions, automatically replaces colored or dark photo backgrounds with plain white or off-white (and whitens signature paper for crisp ink contrast), and compresses JPG quality to hit the target KB range.',
      },
      {
        q: 'Are my photos or signatures stored on any server?',
        a: 'No. Validation runs locally in your browser, and Auto-Fix background cleanup processes images in memory without storing your files.',
      },
    ],
  },
  'background-remover': {
    title: 'AI Background Remover Free HD | Remove BG Transparent PNG',
    description:
      'Remove image backgrounds instantly in HD with multi-model AI. Download clean transparent PNGs or swap backgrounds free with zero watermarks.',
    keywords:
      'ai background remover free, remove background from image online hd, transparent png maker, photo bg remover free, remove bg instant no signup',
  },
  'ai-photo-enhancer': {
    title: 'AI Photo Enhancer 4X Free | Face Restore & 2440×2578 Export',
    description:
      'Enhance blurry photos, restore faces with GFPGAN v1.4, and upscale 4× using Real-ESRGAN ONNX locally in your browser with WebGPU/WASM. Exports exact 2440 × 2578 px privately.',
    keywords:
      'ai photo enhancer 4x browser, real-esrgan online free no api, gfpgan face restoration browser onnx, upscale photo 2440x2578, unblur photo locally private, webgpu photo enhancer',
    faqs: [
      {
        q: 'Are my photos uploaded to any server during AI enhancement?',
        a: 'No. YuNet face detection, Real-ESRGAN 4× super-resolution, and GFPGAN v1.4 face restoration all execute locally inside your browser using ONNX Runtime Web (WebGPU or WebAssembly).',
      },
      {
        q: 'Does this AI Photo Enhancer require paid APIs or API keys?',
        a: 'Never. It runs entirely with open-source ONNX models cached inside your browser storage—zero paid APIs, zero subscriptions, and zero watermarks.',
      },
      {
        q: 'What resolution is the final exported image?',
        a: 'The default export is locked at exactly 2440 × 2578 pixels (with optional higher scale presets up to 4880 × 5156 px) using face-aware Smart Crop, Fill, or proportional Fit padding.',
      },
      {
        q: 'What if my device does not support WebGPU?',
        a: 'The runtime detects WebGPU availability automatically and falls back seamlessly to WebAssembly (WASM) so the enhancer works across modern desktop and mobile browsers.',
      },
    ],
  },
  'image-compressor': {
    title: 'Image Compressor Free | Reduce JPG PNG WebP to Exact KB',
    description:
      'Compress JPG, PNG, and WebP images online free without losing quality. Target exact KB sizes (20KB, 50KB, 100KB) for forms and web speed.',
    keywords:
      'image compressor online free, compress image to 50kb, compress jpg to 20kb, reduce image size in kb, photo compressor without losing quality',
  },
  'photo-sign-resizer': {
    title: 'Photo & Signature Resizer Online | SSC UPSC Exam KB Size',
    description:
      'Resize photo and signature to exact pixels, cm, and KB limits (10KB–50KB) for SSC, UPSC, PAN, NEET, and government exam portals free.',
    keywords:
      'photo and signature resizer, ssc photo resizer 20kb to 50kb, upsc photo resize online, resize signature under 20kb, government exam photo resizer',
  },
  'image-to-text': {
    title: 'Image to Text Converter (OCR) Free | Extract Text Online',
    description:
      'Extract editable text from images, screenshots, receipts, and scanned notes in 20+ languages free with fast browser-based OCR.',
    keywords:
      'image to text converter online free, ocr online free, extract text from image, jpg to text converter, screenshot to text',
  },
  'image-watermark-remover': {
    title: 'Image Watermark Remover Free | Erase Logos & Text Cleanly',
    description:
      'Remove text watermarks, logos, timestamps, and blemishes cleanly using edge-aware inpainting and clone stamp directly in your browser.',
    keywords:
      'image watermark remover free, remove watermark from photo online, erase text from image cleanly, photo object remover free',
  },
  'merge-pdf': {
    title: 'Merge PDF Files Online Free | Combine PDFs in Seconds',
    description:
      'Combine multiple PDF files into one document free online with drag-and-drop page ordering. 100% browser-based privacy, no watermark or limits.',
    keywords:
      'merge pdf online free, combine pdf files free, join pdf without watermark, merge multiple pdfs into one',
  },
  'split-pdf': {
    title: 'Split PDF Online Free | Extract Specific Pages Fast',
    description:
      'Split large PDFs into individual pages or custom page ranges free online. Instant client-side processing with zero file uploads or signup.',
    keywords:
      'split pdf online free, extract pages from pdf, separate pdf pages free, split pdf by page range',
  },
  'compress-pdf': {
    title: 'Compress PDF Online Free | Reduce PDF File Size to KB',
    description:
      'Reduce PDF file size online free while keeping text sharp. Ideal for job applications, email attachments, and government portal upload limits.',
    keywords:
      'compress pdf online free, reduce pdf file size, compress pdf to 200kb, compress pdf to 1mb, shrink pdf size without losing quality',
  },
  'pdf-to-word': {
    title: 'PDF to Word Converter Free Online | Editable DOCX + OCR',
    description:
      'Convert PDF files to editable Word (.docx) documents free online preserving formatting, tables, images, and scanned PDF text with OCR.',
    keywords:
      'pdf to word converter free, convert pdf to docx online, pdf to editable word free no signup, scanned pdf to word ocr',
  },
  'word-to-pdf': {
    title: 'Word to PDF Converter Free Online | Preserve Exact Layout',
    description:
      'Convert Word (.docx) files to crisp PDF documents free online preserving tables, fonts, images, logos, and pagination with zero watermarks.',
    keywords:
      'word to pdf converter free, convert docx to pdf online, doc to pdf no watermark, word to pdf without losing formatting',
  },
  'word-to-one-page': {
    title: 'Word to One Page Online Free – Fit DOCX on One Page',
    description:
      'Convert a 2-page or multi-page Word document, PDF, or text into a single page online. Automatically adjust margins, font size, grid layout and spacing.',
    keywords:
      'Word to One Page, Fit Word Document on One Page, DOCX to One Page, PDF to One Page, Text to One Page, Reduce Word Document Pages, Word Page Shrinker, Make Word Document One Page',
  },
  'smart-letterhead-studio': {
    title: 'Smart Letterhead Studio – Print Word, PDF & Text on Letterhead Online',
    description:
      'Upload your letterhead and automatically print Word documents, PDF files or normal text on it. Adjust content position, margins and layout with Smart Letterhead Studio. Free online tool.',
    keywords:
      'Letterhead Printer Online, Print Word on Letterhead, PDF on Letterhead, Print Text on Letterhead, Smart Letterhead Maker, Letterhead Document Editor, Letterhead PDF Generator',
  },
  'pdf-password-protect': {
    title: 'Protect PDF with Password Free | Encrypt PDF Online',
    description:
      'Lock and encrypt sensitive PDF documents with a strong password directly in your browser. Zero server uploads and zero watermarks.',
    keywords:
      'password protect pdf online free, encrypt pdf free, lock pdf with password, secure pdf online',
  },
  'pdf-signature-studio': {
    title: 'Sign PDF Online Free | Draw, Type or Upload Signature',
    description:
      'Add clean digital signatures to any PDF page online free. Draw, type in script fonts, or upload a transparent signature with zero signup.',
    keywords:
      'sign pdf online free, add signature to pdf free, electronic signature pdf online, e-sign pdf without watermark',
  },
  'internet-speed-test': {
    title: 'Internet Speed Test Free | Accurate Download, Upload & Ping',
    description:
      'Test your real Wi-Fi and broadband download speed, upload speed, ping, jitter, ISP, and location instantly with accurate multi-stream testing.',
    keywords:
      'internet speed test, wifi speed test online, broadband speed test accurate, check download upload speed ping, speed test near me',
  },
  'ai-text-humanizer': {
    title: 'AI Text Humanizer Free Online | Make AI Text Sound Human',
    description:
      'Rewrite robotic AI drafts into clear, natural, human-sounding writing free online with tone controls and readability metrics. No login required.',
    keywords:
      'ai text humanizer free, humanize ai text online free, rewrite ai content naturally, ai to human text converter free',
  },
  'resume-maker': {
    title: 'Free Resume Maker Online | ATS-Friendly Templates & PDF',
    description:
      'Build a professional, ATS-friendly resume free online with live preview, modern templates, resume score checker, and instant PDF download.',
    keywords:
      'free resume maker online, ats friendly resume builder free, cv maker pdf download free, resume builder no watermark',
  },
  'word-counter': {
    title: 'Word Counter Online Free | Character, Sentence & Reading Time',
    description:
      'Count words, characters, sentences, paragraphs, keyword density, and reading time live as you type. Free online tool with zero signup.',
    keywords:
      'word counter online free, character counter, letter count tool, essay word count, reading time calculator',
  },
  'qr-code-generator': {
    title: 'Free QR Code Generator with Logo | Custom Frames & SVG',
    description:
      'Create custom QR codes with brand logos, gradients, frames, and printable multi-copy sheets free online. Download crisp PNG or vector SVG.',
    keywords:
      'free qr code generator, qr code generator with logo free, custom qr code maker, upi qr code generator, svg qr code',
  },
  'barcode-generator': {
    title: 'Free Barcode Generator Online | Code 128, EAN-13, UPC-A',
    description:
      'Generate print-ready 1D barcodes in Code 128, EAN-13, UPC-A, Code 39, and ITF formats free online. Download high-res PNG or SVG instantly.',
    keywords:
      'free barcode generator online, code 128 barcode generator, ean 13 barcode maker, upc barcode generator free',
  },
  'youtube-thumbnail-downloader': {
    title: 'YouTube Thumbnail Downloader HD | Save 4K/1080p Covers',
    description:
      'Download full HD (1280x720) and max-resolution YouTube video thumbnails instantly by pasting any YouTube URL. Free with zero signup.',
    keywords:
      'youtube thumbnail downloader, download youtube thumbnail hd, yt thumbnail grabber 1080p, save youtube cover image',
  },
  'age-calculator': {
    title: 'Age Calculator Online | Exact Years, Months, Days & Birthday',
    description:
      'Calculate your exact age from date of birth in years, months, weeks, days, hours, and countdown to your next birthday instantly.',
    keywords:
      'age calculator online, calculate exact age from dob, age calculator by date of birth, how old am i calculator',
  },
  'salary-calculator': {
    title: 'Salary Calculator India | CTC to In-Hand Pay & Tax Split',
    description:
      'Calculate monthly in-hand take-home salary from annual CTC with tax deductions, PF, HRA, and yearly/monthly/weekly pay breakdowns.',
    keywords:
      'salary calculator india, ctc to in hand salary calculator, take home pay calculator, monthly salary calculator',
  },
  'home-loan-emi-calculator': {
    title: 'Home Loan EMI Calculator | Prepayment & Tax Savings India',
    description:
      'Calculate home loan EMI with down payment, prepayment interest savings, Section 24(b)/80C tax deductions, and CSV amortization schedule.',
    keywords:
      'home loan emi calculator, housing loan emi calculator india, home loan prepayment calculator, emi amortization schedule',
  },
  'loan-emi-calculator': {
    title: 'Loan EMI Calculator Online | Interest & Amortization Table',
    description:
      'Calculate monthly loan EMI, total interest payable, prepayment savings, and full year-by-year repayment schedule free online.',
    keywords:
      'loan emi calculator online, monthly emi calculator, personal loan emi interest calculator, amortization calculator',
  },
  'fd-calculator': {
    title: 'FD Calculator India – Fixed Deposit Interest & Maturity',
    description:
      'Calculate bank Fixed Deposit maturity value, quarterly compounding interest, senior citizen rates, TDS tax, and inflation-adjusted returns free.',
    keywords:
      'fd calculator, fixed deposit calculator india, bank fd interest calculator, senior citizen fd calculator',
  },
  'ppf-calculator': {
    title: 'PPF Calculator India | 15+5 Year Maturity & Tax-Free Growth',
    description:
      'Calculate Public Provident Fund (PPF) maturity amount, yearly interest, 15+5 year extension growth, and partial withdrawal limits free.',
    keywords:
      'ppf calculator india, public provident fund calculator, ppf maturity calculator 15 years, ppf interest calculator',
  },
  'gst-calculator-india': {
    title: 'GST Calculator India – Inclusive/Exclusive CGST SGST IGST',
    description:
      'Calculate Indian GST (0%, 5%, 12%, 18%, 28%) inclusive and exclusive prices with CGST, SGST, IGST split and multi-item invoice builder.',
    keywords:
      'gst calculator india, cgst sgst calculator, reverse gst calculator, gst invoice calculator',
  },
  'pregnancy-calculator': {
    title: 'Pregnancy Calculator | Week-by-Week Due Date & Baby Size',
    description:
      'Track your pregnancy week-by-week, estimated due date, trimester milestones, and baby size updates instantly and privately.',
    keywords:
      'pregnancy calculator week by week, due date pregnancy calculator, pregnancy milestone tracker online',
  },
  'ovulation-calculator': {
    title: 'Ovulation Calculator | Find Fertile Window & Peak Days',
    description:
      'Estimate your ovulation date, most fertile days, and next menstrual cycle window privately with our free ovulation calculator.',
    keywords:
      'ovulation calculator, fertile window calculator, ovulation date estimator, period and ovulation tracker',
  },
  'json-formatter-validator': {
    title: 'JSON Formatter & Validator Online | Beautify & Minify JSON',
    description:
      'Format, beautify, minify, and validate JSON payloads with clear line-by-line syntax error detection directly in your browser.',
    keywords:
      'json formatter online, json validator beautifier, pretty print json online, minify json free',
  },
  'json-to-excel-converter': {
    title: 'JSON to Excel Converter (.xlsx & .csv) Free Online',
    description:
      'Convert JSON arrays and nested objects into real Excel (.xlsx) workbooks or CSV/TSV files with flattening and live spreadsheet preview.',
    keywords:
      'json to excel converter, json to xlsx online free, json to csv converter, flatten nested json to excel',
  },
  'jwt-decoder': {
    title: 'JWT Decoder & HMAC Signature Verifier Online Free',
    description:
      'Decode JWT header, payload claims, and expiration timestamps safely in your browser with built-in HS256/HS384/HS512 signature verification.',
    keywords:
      'jwt decoder online, decode json web token, verify jwt signature hs256, jwt inspector',
  },
  'sql-query-formatter': {
    title: 'SQL Formatter & Beautifier Online | PostgreSQL MySQL T-SQL',
    description:
      'Beautify, indent, or minify SQL queries for PostgreSQL, MySQL, ANSI SQL, and T-SQL with keyword casing and alignment controls.',
    keywords:
      'sql formatter online, sql beautifier free, format mysql query, postgresql query formatter',
  },
  'regex-tester': {
    title: 'Regex Tester Online | Live Match Highlighter & Replace',
    description:
      'Test and debug regular expressions live with highlighted matches, capture groups, common presets, and find-and-replace preview.',
    keywords:
      'regex tester online, regular expression tester live, javascript regex debugger, test regex pattern',
  },
  'favicon-generator': {
    title: 'Favicon Generator Free | Multi-Size ICO, PNG & Apple Icon',
    description:
      'Generate crisp favicon.ico, 16x16, 32x32, 48x48, 64x64, Apple Touch Icon, and Android PWA icons from any image free online.',
    keywords:
      'favicon generator free, image to favicon ico converter, apple touch icon generator, pwa icon generator',
  },
  'visiting-card-designer': {
    title: 'Visiting Card Designer Free | Front & Back Print PDF Maker',
    description:
      'Design professional front-and-back business visiting cards free online with 10 templates, QR vCard, custom elements, PNG/JPG, and A4 sheet PDF.',
    keywords:
      'visiting card designer online free, business card maker pdf, front and back visiting card, printable visiting card a4 sheet',
  },
  'stamp-designer': {
    title: 'Stamp Designer Online Free | Round, Seal & Transparent PNG',
    description:
      'Create vector round, oval, square, and rectangular rubber stamps with curved text, custom ink color, transparent PNG, SVG, and mm-exact print PDF.',
    keywords:
      'stamp designer online free, round stamp maker transparent png, company seal maker svg, rubber stamp generator',
  },
  'calendar-maker': {
    title: 'Calendar Maker Free Online | Photo, Monthly & 2026 Yearly PDF',
    description:
      'Make custom monthly, photo, business, desk, wall, and full-year 12-page A4 calendars with editable holidays, birthdays, and print PDF export.',
    keywords:
      'calendar maker online free, custom photo calendar pdf, printable 2026 calendar maker, editable holiday calendar',
  },
  'spin-wheel-random-picker': {
    title: 'Spin Wheel & Random Picker | Fair Lucky Draw & Giveaway Tool',
    description:
      'Spin a customizable prize wheel with equal or weighted odds, Web Crypto randomness, sound effects, confetti, presets, and winner history.',
    keywords:
      'spin wheel online free, random picker wheel, lucky draw wheel generator, classroom name wheel',
  },
  'id-card-maker': {
    title: 'ID Card Maker Online Free | Bulk CSV, QR, Barcode & A4 PDF',
    description:
      'Design employee, student, school, college, and event ID cards with front/back layouts, QR/barcode, CSV bulk import, ZIP download, and A4 sheet PDF.',
    keywords:
      'id card maker online free, employee id card generator, student id card maker bulk csv, printable id card pdf',
  },
  'marriage-biodata-maker': {
    title: 'Marriage Biodata Maker Free | English, Hindi & Marathi PDF',
    description:
      'Create clean traditional or modern Indian marriage biodata in English, Hindi, or Marathi with optional fields, photo crop, and instant A4 PDF export.',
    keywords:
      'marriage biodata maker free, marathi marriage biodata pdf, hindi shaadi biodata format, matrimonial biodata maker',
  },
  'affidavit-draft-maker': {
    title: 'Affidavit Draft Maker | Editable Sample Draft in PDF & DOCX',
    description:
      'Prepare editable sample affidavit drafts in English or Hindi for name correction, DOB, address, gap certificate, or lost document. Export DOCX & PDF.',
    keywords:
      'affidavit draft maker online, name correction affidavit format, gap certificate draft docx, self declaration draft pdf',
  },
  'school-admit-card-maker': {
    title: 'School Admit Card Maker | Exam Timetable, Bulk CSV & PDF',
    description:
      'Generate printable school, college, and coaching exam admit cards with timetables, signatures, QR codes, CSV bulk import, ZIP, and multi-page A4 PDF.',
    keywords:
      'school admit card maker free, hall ticket generator csv pdf, exam admit card template printable',
  },
  'random-picker': {
    title: 'Random Picker Online Free | Names, Teams, Numbers & Dates',
    description:
      'Pick random names, winners, numbers, dates, balanced teams, or groups fairly using Web Crypto randomness with CSV/TXT import and export.',
    keywords:
      'random picker online free, random name picker, random team generator, random number and date picker',
  },
};

export function getToolSeoProfile(tool, categoryName = 'Online') {
  const profile = CATEGORY_PROFILES[tool.c] || CATEGORY_PROFILES.developer;
  const custom = CUSTOM_META[tool.id];

  const baseTitle = `${tool.n} – Free Online Tool | LoveYouTools`;
  const altTitle = `${tool.n} Free Online – No Signup | LoveYouTools`;
  const title =
    custom?.title ||
    (baseTitle.length <= 64
      ? baseTitle
      : altTitle.length <= 64
        ? altTitle
        : `${tool.n} Free Online – LoveYouTools`);
  const description =
    custom?.description ||
    `${tool.d} Use ${tool.n} free online on LoveYouTools—instant browser-based processing, no signup, and zero watermarks.`;

  const toolLower = tool.n.toLowerCase();
  const catLower = String(categoryName).toLowerCase();
  const keywords =
    custom?.keywords ||
    `${toolLower}, ${toolLower} online, free ${toolLower}, how to use ${toolLower}, ${toolLower} without watermark, ${toolLower} no signup, ${catLower} tools online free, loveyoutools`;

  const aboutParagraphs = [
    `${tool.n} is a fast, browser-based ${profile.noun.toLowerCase()} built for ${profile.audience}. ${tool.d}`,
    `${profile.privacyNote} Everything runs with zero registration, no daily usage caps, and clean downloads on desktop, tablet, and mobile devices.`,
  ];

  const steps = profile.steps(tool.n);
  const useCases = profile.useCases;

  const faqs = custom?.faqs || [
    {
      q: `How do I use ${tool.n} online for free without installing software?`,
      a: `${tool.n} runs completely inside your modern web browser using HTML5, JavaScript, and WebAssembly APIs, giving you instant results with zero downloads or account signups.`,
    },
    {
      q: `Is ${tool.n} 100% free with no watermarks or limits?`,
      a: `Yes. You can use ${tool.n} on LoveYouTools completely free as many times as you need, with no hidden paywalls, watermarks, or forced logins.`,
    },
    {
      q: `Are my files and inputs kept private in ${tool.n}?`,
      a: `${profile.privacyNote}`,
    },
    {
      q: `Can I use ${tool.n} on mobile phones (Android & iPhone) and desktop?`,
      a: `Yes. LoveYouTools adapts cleanly to Android, iPhone, iPad, Mac, and Windows browsers so you can complete tasks from anywhere.`,
    },
  ];

  const supportedFormats = custom?.supportedFormats || profile.supportedFormats || 'Standard browser-supported formats';
  const keyFeatures = custom?.keyFeatures || profile.keyFeatures || [];

  return {
    title,
    description,
    keywords,
    noun: profile.noun,
    aboutParagraphs,
    useCases,
    keyFeatures,
    supportedFormats,
    steps,
    faqs,
  };
}

const CATEGORY_SEO = {
  all: {
    title: 'All Free Online Tools – PDF, Image, AI & Calculators | LoveYouTools',
    description:
      'Browse all free online PDF, image, document, AI, developer, SEO, text, generator, social, and calculator tools on LoveYouTools.',
  },
  pdf: {
    title: 'Free Online PDF Tools – Convert, Merge, Split & Edit | LoveYouTools',
    description:
      'Convert JPG to PDF, merge, split, compress, edit, sign, redact, and prepare PDF documents right in your browser.',
  },
  image: {
    title: 'Free Online Image Tools – Resize, Compress & Edit | LoveYouTools',
    description:
      'Edit, compress, resize, crop, convert, remove backgrounds, and create passport or ID print sheets directly in your browser.',
  },
  calculator: {
    title: 'Free Online Calculators – Finance, Tax, Loan & Health | LoveYouTools',
    description:
      'Accurate browser calculators for GST, loan EMI, FD, RD, PPF, EPF, gratuity, salary, BMI, pregnancy, and ovulation planning.',
  },
  developer: {
    title: 'Free Online Developer Tools – JSON, SQL, JWT & CSV | LoveYouTools',
    description:
      'Format JSON and SQL, decode JWT tokens, test regex, clean CSV datasets, and convert XML, HTML, or Excel right in your browser.',
  },
  text: {
    title: 'Free Online Text & Writing Tools – Editor, Resume & Diff | LoveYouTools',
    description:
      'Edit documents, build ATS-friendly resumes, count words, compare diffs, and format text quickly with no signup.',
  },
  seo: {
    title: 'Free Online SEO Tools – Meta Tags, Slugs & Keyword Checks | LoveYouTools',
    description:
      'Generate meta tags, Open Graph tags, robots.txt files, clean URL slugs, and check keyword density directly in your browser.',
  },
  generator: {
    title: 'Free Online Generators – QR Code, Barcode & Passwords | LoveYouTools',
    description:
      'Generate custom QR codes, barcodes, strong passwords, color palettes, and fair random picks right in your browser.',
  },
  social: {
    title: 'Free Social Media Tools – Thumbnails, Tags & Captions | LoveYouTools',
    description:
      'Download YouTube thumbnails, draft captions and bios, generate hashtags, and check post character limits quickly.',
  },
};

export function getCategorySeoCopy(categoryId = 'all') {
  return CATEGORY_SEO[categoryId] || CATEGORY_SEO.all;
}

