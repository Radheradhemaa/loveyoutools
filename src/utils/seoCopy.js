const CATEGORY_PROFILES = {
  image: {
    noun: 'Image Utility',
    audience: 'photographers, students, designers, and government exam applicants',
    privacyNote: 'Pixels are processed locally inside an HTML5 Canvas / WebAssembly sandbox—your photos never leave your device.',
    useCases: [
      'Prepare crisp photos and signatures for online job, visa, passport, and scholarship portals.',
      'Optimize product pictures, thumbnails, and web assets for faster page load speed.',
      'Edit, watermark, frame, or convert images instantly without installing heavy desktop software.',
    ],
    steps: (name) => [
      { title: 'Upload or Drop Your Image', text: `Select a JPG, PNG, WebP, or SVG photo from your phone or computer inside the ${name} workspace.` },
      { title: 'Customize Visual Settings', text: `Adjust dimensions, filters, quality sliders, or editing controls and preview the live output immediately.` },
      { title: 'Download High-Resolution Result', text: `Export your finished image cleanly with zero watermarks and zero file size limits.` },
    ],
  },
  pdf: {
    noun: 'PDF Document Tool',
    audience: 'students, legal teams, accountants, freelancers, and office professionals',
    privacyNote: 'All PDF parsing, rendering, and assembly happen directly in browser memory—confidential documents stay strictly private.',
    useCases: [
      'Edit, organize, annotate, sign, or redact contracts, invoices, and academic papers cleanly.',
      'Format multi-page PDFs for duplex booklet printing, N-up sheets, or standardized A4/Letter sizes.',
      'Convert between PDF, Word, editable HTML, high-resolution images, and print-ready archives.',
    ],
    steps: (name) => [
      { title: 'Open Your PDF File', text: `Drag and drop your PDF document (including password-protected PDFs when unlocked locally) into ${name}.` },
      { title: 'Configure Pages & Options', text: `Preview pages visually, apply your desired layout, security, or conversion settings in real time.` },
      { title: 'Export Clean PDF Output', text: `Download your processed PDF or extracted files immediately with no added watermarks or signups.` },
    ],
  },
  calculator: {
    noun: 'Financial & Planning Calculator',
    audience: 'salaried professionals, investors, business owners, students, and families',
    privacyNote: 'All calculations run instantaneously on your device—no personal income, loan, or health figures are ever stored or transmitted.',
    useCases: [
      'Compare loan EMIs, prepayment interest savings, and tax deductions before applying with a bank.',
      'Forecast maturity wealth for fixed deposits, recurring deposits, PPF, EPF, and retirement gratuity.',
      'Compute GST tax splits, profit margins, break-even points, and discount pricing accurately.',
    ],
    steps: (name) => [
      { title: 'Enter Your Values', text: `Input your principal amount, rate, tenure, or custom parameters inside ${name}.` },
      { title: 'Explore Scenarios & Breakdowns', text: `Inspect interactive schedules, charts, tax splits, and side-by-side comparisons automatically.` },
      { title: 'Export or Copy Summary', text: `Review exact results, copy breakdowns, or download schedules for budgeting and planning.` },
    ],
  },
  developer: {
    noun: 'Developer & Data Engineering Utility',
    audience: 'software engineers, data analysts, DevOps teams, and QA testers',
    privacyNote: 'Payloads, tokens, SQL queries, and CSV datasets stay 100% inside your browser tab—never logged to external APIs.',
    useCases: [
      'Inspect, validate, transform, and convert structured payloads across JSON, XML, CSV, Excel, SQL, and Markdown.',
      'Debug regular expressions, decode JWT authentication tokens, and test cron schedules safely offline.',
      'Clean messy spreadsheet exports, deduplicate rows, and build complex Excel or Google Sheets formulas fast.',
    ],
    steps: (name) => [
      { title: 'Paste Code, Data, or Upload File', text: `Insert your JSON, XML, SQL, CSV, token, or expression into the ${name} editor.` },
      { title: 'Select Formatting or Transform Rules', text: `Toggle syntax dialects, validation rules, filters, or parsing options with instant live feedback.` },
      { title: 'Copy or Export Output', text: `Copy the formatted result with one click or download clean .xlsx, .csv, .sql, .md, or .json files.` },
    ],
  },
  text: {
    noun: 'Writing & Text Utility',
    audience: 'writers, editors, students, marketers, and developers',
    privacyNote: 'Drafts, resumes, and documents remain purely in local browser memory with zero third-party tracking.',
    useCases: [
      'Polish articles, check readability, compare revisions line-by-line, and clean up formatting noise.',
      'Convert text cases, remove duplicate lines, sort lists, and encode or decode text strings effortlessly.',
      'Build ATS-ready resumes and refine tone and structure without account walls.',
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
    privacyNote: 'Your URLs, drafts, and metadata tags are analyzed right inside your browser with zero paywalls.',
    useCases: [
      'Craft search-friendly meta titles, descriptions, Open Graph tags, and robots.txt directives.',
      'Audit keyword density, optimize URL slugs, and prepare clean structured web pages for search engines.',
      'Benchmark site performance signals and organize content for stronger organic visibility.',
    ],
    steps: (name) => [
      { title: 'Enter Content or Page Details', text: `Provide your target keywords, page title, URL, or content snippet inside ${name}.` },
      { title: 'Analyze & Fine-Tune Output', text: `Review live character limits, keyword balance, or generated tags and adjust until optimal.` },
      { title: 'Copy Ready-to-Deploy Snippets', text: `Copy clean HTML tags, slugs, or audit insights straight into your website or CMS.` },
    ],
  },
  generator: {
    noun: 'Instant Generator Utility',
    audience: 'creators, marketers, event organizers, and developers',
    privacyNote: 'Every QR code, barcode, password, and palette is generated locally using cryptographic Web APIs.',
    useCases: [
      'Create print-ready custom QR codes with brand colors and logos, or 1D retail barcodes in seconds.',
      'Generate high-entropy passwords, color palettes, and test data securely offline.',
      'Export crisp vector SVG or high-DPI PNG assets for print and web campaigns.',
    ],
    steps: (name) => [
      { title: 'Configure Your Inputs', text: `Enter text, links, length, or design rules inside ${name}.` },
      { title: 'Customize Visual Style', text: `Pick colors, sizes, formats, or complexity levels with an instant live preview.` },
      { title: 'Copy or Download Assets', text: `Download high-resolution files or copy generated values in a single click.` },
    ],
  },
  social: {
    noun: 'Social Media Creator Tool',
    audience: 'YouTubers, Instagram creators, social media managers, and marketers',
    privacyNote: 'Plan captions, tags, bios, and thumbnails smoothly in your browser without linking social accounts.',
    useCases: [
      'Extract HD YouTube thumbnails, optimize post character limits, and discover structured hashtag ideas.',
      'Write engaging captions and crisp social bios tailored for higher click-through rates.',
      'Speed up daily content publishing workflows across mobile and desktop.',
    ],
    steps: (name) => [
      { title: 'Enter Topic or Media Link', text: `Paste your video link, post draft, or niche keywords into ${name}.` },
      { title: 'Refine Suggestions & Format', text: `Review previews, character counts, or generated variations to match your brand voice.` },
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
      'free online pdf editor without watermark, edit pdf text online free no signup, modify pdf text, browser pdf editor',
  },
  'passport-photo-maker': {
    title: 'Passport Size Photo Maker Free | Auto Crop & White BG',
    description:
      'Create instant passport size photos (35x45mm, 2x2 in) free online with AI background removal and printable 4x6 / A4 sheets. No signup.',
    keywords:
      'passport size photo maker india, create passport photo online free, 35x45mm photo maker, visa photo maker',
  },
  'background-remover': {
    title: 'AI Background Remover Free HD | Transparent PNG Online',
    description:
      'Remove image backgrounds automatically in HD with on-device AI. Download transparent PNGs or swap backgrounds free with zero watermarks.',
    keywords:
      'ai background remover free, remove background from image online hd, transparent png maker, photo bg remover',
  },
  'image-watermark-remover': {
    title: 'Image Watermark Remover Free | Clean Object & Text Eraser',
    description:
      'Remove text watermarks, logos, dates, and blemishes cleanly using texture-matched inpainting and clone stamp directly in your browser.',
    keywords:
      'image watermark remover free, remove watermark from photo online, erase text from image cleanly',
  },
  'fd-calculator': {
    title: 'FD Calculator India – Fixed Deposit Interest & Maturity',
    description:
      'Calculate bank Fixed Deposit maturity value, quarterly compounding interest, senior citizen rates, TDS tax, and inflation-adjusted returns free.',
    keywords:
      'fd calculator, fixed deposit calculator india, bank fd interest calculator, senior citizen fd calculator',
  },
  'gst-calculator-india': {
    title: 'GST Calculator India – Inclusive/Exclusive CGST SGST IGST',
    description:
      'Calculate Indian GST (0%, 5%, 12%, 18%, 28%) inclusive and exclusive prices with CGST, SGST, IGST split and multi-item invoice builder.',
    keywords:
      'gst calculator india, cgst sgst calculator, reverse gst calculator, gst invoice calculator',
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
};

export function getToolSeoProfile(tool, categoryName = 'Online') {
  const profile = CATEGORY_PROFILES[tool.c] || CATEGORY_PROFILES.developer;
  const custom = CUSTOM_META[tool.id];

  const baseTitle = `${tool.n} – Free Online Tool | LoveYouTools`;
  const title = custom?.title || (baseTitle.length <= 64 ? baseTitle : `${tool.n} Free Online – LoveYouTools`);
  const description =
    custom?.description ||
    `${tool.d} Use ${tool.n} free online on LoveYouTools—instant browser-based processing, no signup, and zero watermarks.`;

  const toolLower = tool.n.toLowerCase();
  const catLower = String(categoryName).toLowerCase();
  const keywords =
    custom?.keywords ||
    `${toolLower}, ${toolLower} online, free ${toolLower}, ${toolLower} without signup, ${catLower} tools, loveyoutools`;

  const aboutParagraphs = [
    `${tool.n} is a fast, browser-based ${profile.noun.toLowerCase()} built for ${profile.audience}. ${tool.d}`,
    `${profile.privacyNote} Everything runs with zero registration, no daily usage caps, and clean downloads on desktop, tablet, and mobile devices.`,
  ];

  const steps = profile.steps(tool.n);
  const useCases = profile.useCases;

  const faqs = [
    {
      q: `How does ${tool.n} work online without installing software?`,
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
      q: `Can I use ${tool.n} on mobile phones as well as desktop PCs?`,
      a: `Yes. LoveYouTools adapts cleanly to Android, iPhone, iPad, Mac, and Windows browsers so you can complete tasks from anywhere.`,
    },
  ];

  return {
    title,
    description,
    keywords,
    noun: profile.noun,
    aboutParagraphs,
    useCases,
    steps,
    faqs,
  };
}
