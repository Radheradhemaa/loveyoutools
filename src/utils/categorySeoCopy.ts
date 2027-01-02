export interface CategorySeoCopy {
  title: string;
  h1?: string;
  description: string;
}

const CATEGORY_SEO: Record<string, CategorySeoCopy> = {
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

export function getCategorySeoCopy(categoryId = 'all'): CategorySeoCopy {
  return CATEGORY_SEO[categoryId] || CATEGORY_SEO.all;
}
