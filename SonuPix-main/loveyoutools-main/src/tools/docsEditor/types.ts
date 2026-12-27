export type PageSizeId = 'a4' | 'letter' | 'legal' | 'a5' | 'b5';
export type PageOrientation = 'portrait' | 'landscape';
export type MarginPresetId = 'normal' | 'narrow' | 'moderate' | 'wide' | 'custom';
export type PageNumPos = 'left' | 'center' | 'right';

export interface DocSettings {
  pageSize: PageSizeId;
  orientation: PageOrientation;
  marginPreset: MarginPresetId;
  marginTopMm: number;
  marginRightMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  lineHeight: number;
  fontFamily: string;
  fontSizePt: number;
  pageBg: string;
  showHeader: boolean;
  headerText: string;
  showFooter: boolean;
  footerText: string;
  showPageNumbers: boolean;
  pageNumberPosition: PageNumPos;
  showWatermark: boolean;
  watermarkText: string;
  watermarkOpacity: number;
  showRuler: boolean;
  spellcheck: boolean;
  zoom: number;
}

export interface DocSnapshot {
  id: string;
  label: string;
  html: string;
  title: string;
  createdAt: number;
  wordCount: number;
}

export interface SavedDocument {
  id: string;
  title: string;
  html: string;
  settings: DocSettings;
  updatedAt: number;
  wordCount: number;
}

export interface PageSpec {
  id: PageSizeId;
  label: string;
  shortLabel: string;
  widthMm: number;
  heightMm: number;
  jsPdfFormat: 'a4' | 'letter' | 'legal' | 'a5' | 'b5';
}

export const PAGE_SPECS: Record<PageSizeId, PageSpec> = {
  a4: {
    id: 'a4',
    label: 'A4 (210 × 297 mm)',
    shortLabel: 'A4',
    widthMm: 210,
    heightMm: 297,
    jsPdfFormat: 'a4',
  },
  letter: {
    id: 'letter',
    label: 'US Letter (215.9 × 279.4 mm)',
    shortLabel: 'Letter',
    widthMm: 215.9,
    heightMm: 279.4,
    jsPdfFormat: 'letter',
  },
  legal: {
    id: 'legal',
    label: 'US Legal (215.9 × 355.6 mm)',
    shortLabel: 'Legal',
    widthMm: 215.9,
    heightMm: 355.6,
    jsPdfFormat: 'legal',
  },
  a5: {
    id: 'a5',
    label: 'A5 (148 × 210 mm)',
    shortLabel: 'A5',
    widthMm: 148,
    heightMm: 210,
    jsPdfFormat: 'a5',
  },
  b5: {
    id: 'b5',
    label: 'B5 (176 × 250 mm)',
    shortLabel: 'B5',
    widthMm: 176,
    heightMm: 250,
    jsPdfFormat: 'b5',
  },
};

export const MARGIN_PRESETS: Record<
  Exclude<MarginPresetId, 'custom'>,
  { label: string; top: number; right: number; bottom: number; left: number }
> = {
  normal: { label: 'Normal (25.4 mm)', top: 25.4, right: 25.4, bottom: 25.4, left: 25.4 },
  narrow: { label: 'Narrow (12.7 mm)', top: 12.7, right: 12.7, bottom: 12.7, left: 12.7 },
  moderate: { label: 'Moderate (19 mm)', top: 25.4, right: 19.1, bottom: 25.4, left: 19.1 },
  wide: { label: 'Wide (38 mm)', top: 25.4, right: 38.1, bottom: 25.4, left: 38.1 },
};

export const FONT_FAMILIES = [
  { label: 'Inter', value: 'Inter, system-ui, sans-serif', docx: 'Calibri' },
  { label: 'Arial', value: 'Arial, Helvetica, sans-serif', docx: 'Arial' },
  { label: 'Calibri', value: 'Calibri, "Segoe UI", sans-serif', docx: 'Calibri' },
  { label: 'Georgia', value: 'Georgia, serif', docx: 'Georgia' },
  { label: 'Times New Roman', value: '"Times New Roman", Times, serif', docx: 'Times New Roman' },
  { label: 'Garamond', value: 'Garamond, Georgia, serif', docx: 'Garamond' },
  { label: 'Verdana', value: 'Verdana, Geneva, sans-serif', docx: 'Verdana' },
  { label: 'Trebuchet MS', value: '"Trebuchet MS", sans-serif', docx: 'Trebuchet MS' },
  { label: 'Courier New', value: '"Courier New", Courier, monospace', docx: 'Courier New' },
];

export const TEXT_COLORS = [
  '#111827', '#374151', '#6b7280', '#9ca3af',
  '#dc2626', '#ea580c', '#d97706', '#ca8a04',
  '#16a34a', '#0d9488', '#0284c7', '#2563eb',
  '#4f46e5', '#7c3aed', '#c026d3', '#db2777',
];

export const HIGHLIGHT_COLORS = [
  '#fef08a', '#bbf7d0', '#bfdbfe', '#fecaca',
  '#fed7aa', '#e9d5ff', '#a5f3fc', '#fbcfe8',
  '#f3f4f6', '#ffffff',
];

export const PAGE_BG_OPTIONS = [
  { label: 'White', value: '#ffffff' },
  { label: 'Warm Paper', value: '#fffdf5' },
  { label: 'Soft Cream', value: '#faf6ee' },
  { label: 'Cool Mist', value: '#f4f7fb' },
  { label: 'Mint Tint', value: '#f2fbf6' },
];

export const MM_TO_PX = 96 / 25.4;

export function getPageDimsMm(settings: DocSettings): { widthMm: number; heightMm: number } {
  const spec = PAGE_SPECS[settings.pageSize] || PAGE_SPECS.a4;
  return settings.orientation === 'landscape'
    ? { widthMm: spec.heightMm, heightMm: spec.widthMm }
    : { widthMm: spec.widthMm, heightMm: spec.heightMm };
}

export const DEFAULT_DOC_SETTINGS: DocSettings = {
  pageSize: 'a4',
  orientation: 'portrait',
  marginPreset: 'normal',
  marginTopMm: 25.4,
  marginRightMm: 25.4,
  marginBottomMm: 25.4,
  marginLeftMm: 25.4,
  lineHeight: 1.5,
  fontFamily: FONT_FAMILIES[0].value,
  fontSizePt: 11,
  pageBg: '#ffffff',
  showHeader: false,
  headerText: '',
  showFooter: false,
  footerText: '',
  showPageNumbers: true,
  pageNumberPosition: 'center',
  showWatermark: false,
  watermarkText: 'DRAFT',
  watermarkOpacity: 0.08,
  showRuler: true,
  spellcheck: true,
  zoom: 1,
};

export interface DocTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  title: string;
  html: string;
}

export const DOC_TEMPLATES: DocTemplate[] = [
  {
    id: 'blank',
    name: 'Blank Document',
    category: 'General',
    description: 'Clean white page ready for your writing.',
    title: 'Untitled Document',
    html: '<p><br></p>',
  },
  {
    id: 'business-letter',
    name: 'Business Letter',
    category: 'Business',
    description: 'Formal letterhead with date, recipient, body & sign-off.',
    title: 'Business Letter',
    html: `
<h1 style="margin-bottom:2px;color:#1e3a8a;">AARAV TECHNOLOGIES PVT. LTD.</h1>
<p style="font-size:10pt;color:#4b5563;margin-top:0;">42 Innovation Park, Sector 62, Noida, UP 201301 &bull; +91 98765 43210 &bull; hello@company.example</p>
<hr>
<p style="text-align:right;color:#374151;"><strong>Date:</strong> December 20, 2026</p>
<p><strong>To,</strong><br>Mr. Rohan Sharma<br>Head of Operations, Horizon Logistics<br>Mumbai, Maharashtra 400001</p>
<p><strong>Subject:</strong> Renewal of Annual Service Agreement (FY 2026–27)</p>
<p>Dear Mr. Sharma,</p>
<p>We are pleased to submit the renewal proposal for our annual support and maintenance agreement covering your regional fulfillment systems. Over the past twelve months, our team has delivered <strong>99.94% uptime</strong> and reduced ticket resolution times by 38%.</p>
<p>Under the renewed agreement, you will continue to receive priority 24/7 technical support, quarterly security audits, and complimentary software updates at the same preferred rate.</p>
<ul>
  <li>Dedicated account manager and priority SLA response under 2 hours.</li>
  <li>Quarterly performance reviews and optimization reports.</li>
  <li>Zero additional onboarding charges for up to 3 new warehouse locations.</li>
</ul>
<p>Please sign and return the enclosed confirmation page by <strong>January 10, 2027</strong> to ensure uninterrupted coverage. Feel free to reach out if you would like to schedule a quick call.</p>
<p>Warm regards,</p>
<p style="margin-top:28px;"><strong>Priya Verma</strong><br>Director of Client Partnerships<br>Aarav Technologies Pvt. Ltd.</p>
`.trim(),
  },
  {
    id: 'project-proposal',
    name: 'Project Proposal',
    category: 'Business',
    description: 'Executive summary, timeline table, deliverables & budget.',
    title: 'Website Redesign Proposal',
    html: `
<h1 style="color:#0f172a;margin-bottom:4px;">Project Proposal: Digital Storefront Redesign</h1>
<p style="color:#64748b;font-size:10.5pt;margin-top:0;">Prepared for: Meridian Retail &nbsp;|&nbsp; Version 1.0 &nbsp;|&nbsp; Confidential</p>
<hr>
<h2 style="color:#1e40af;">1. Executive Summary</h2>
<p>This proposal outlines a complete UX redesign and performance upgrade for the Meridian Retail storefront. The primary goal is to increase mobile checkout conversion by 25% while cutting average page load times below 1.8 seconds.</p>
<h2 style="color:#1e40af;">2. Key Deliverables</h2>
<ul>
  <li>Discovery workshops, competitor audit, and user journey mapping.</li>
  <li>Responsive Figma design system with light/dark components.</li>
  <li>Production frontend implementation with accessibility compliance (WCAG 2.1 AA).</li>
  <li>Automated QA, SEO migration plan, and post-launch monitoring.</li>
</ul>
<h2 style="color:#1e40af;">3. Project Timeline &amp; Milestones</h2>
<table style="width:100%;border-collapse:collapse;margin:12px 0;">
  <thead>
    <tr>
      <th style="border:1px solid #cbd5e1;padding:8px;background:#eff6ff;text-align:left;">Phase</th>
      <th style="border:1px solid #cbd5e1;padding:8px;background:#eff6ff;text-align:left;">Milestone</th>
      <th style="border:1px solid #cbd5e1;padding:8px;background:#eff6ff;text-align:left;">Duration</th>
      <th style="border:1px solid #cbd5e1;padding:8px;background:#eff6ff;text-align:right;">Estimate</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td style="border:1px solid #cbd5e1;padding:8px;">Phase 1</td>
      <td style="border:1px solid #cbd5e1;padding:8px;">Research &amp; Wireframes</td>
      <td style="border:1px solid #cbd5e1;padding:8px;">2 Weeks</td>
      <td style="border:1px solid #cbd5e1;padding:8px;text-align:right;">$2,400</td>
    </tr>
    <tr>
      <td style="border:1px solid #cbd5e1;padding:8px;">Phase 2</td>
      <td style="border:1px solid #cbd5e1;padding:8px;">UI Design &amp; Prototyping</td>
      <td style="border:1px solid #cbd5e1;padding:8px;">3 Weeks</td>
      <td style="border:1px solid #cbd5e1;padding:8px;text-align:right;">$3,800</td>
    </tr>
    <tr>
      <td style="border:1px solid #cbd5e1;padding:8px;">Phase 3</td>
      <td style="border:1px solid #cbd5e1;padding:8px;">Development &amp; Launch</td>
      <td style="border:1px solid #cbd5e1;padding:8px;">4 Weeks</td>
      <td style="border:1px solid #cbd5e1;padding:8px;text-align:right;">$6,200</td>
    </tr>
    <tr>
      <td style="border:1px solid #cbd5e1;padding:8px;background:#f8fafc;" colspan="3"><strong>Total Project Investment</strong></td>
      <td style="border:1px solid #cbd5e1;padding:8px;background:#f8fafc;text-align:right;"><strong>$12,400</strong></td>
    </tr>
  </tbody>
</table>
<blockquote style="border-left:4px solid #2563eb;background:#eff6ff;padding:10px 14px;margin:14px 0;color:#1e3a8a;"><strong>Next Step:</strong> Approve the scope above to kick off Phase 1 discovery workshops next Monday.</blockquote>
`.trim(),
  },
  {
    id: 'meeting-minutes',
    name: 'Meeting Minutes',
    category: 'Productivity',
    description: 'Agenda, attendees, key decisions & owner action items.',
    title: 'Weekly Team Meeting Minutes',
    html: `
<h1 style="margin-bottom:4px;">Weekly Product Sync — Meeting Minutes</h1>
<p style="color:#4b5563;margin-top:0;"><strong>Date:</strong> December 20, 2026 &nbsp;|&nbsp; <strong>Time:</strong> 10:00 AM – 10:45 AM &nbsp;|&nbsp; <strong>Location:</strong> Conference Room B / Meet</p>
<hr>
<h2>Attendees</h2>
<p>Ananya Mehta (Product Lead), Kabir Nair (Engineering), Sneha Rao (Design), Vikram Singh (QA)</p>
<h2>Agenda &amp; Discussion Summary</h2>
<ol>
  <li><strong>Q4 Release Readiness:</strong> Mobile checkout flow passed smoke tests. Final invoice email template requires localization check.</li>
  <li><strong>Performance Audit:</strong> Image lazy loading reduced initial bundle size by 28% on slow 4G devices.</li>
  <li><strong>Customer Feedback:</strong> Users requested dark mode export support and quicker keyboard shortcuts.</li>
</ol>
<h2>Action Items</h2>
<table style="width:100%;border-collapse:collapse;margin:10px 0;">
  <thead>
    <tr>
      <th style="border:1px solid #d1d5db;padding:7px;background:#f3f4f6;text-align:left;">Task</th>
      <th style="border:1px solid #d1d5db;padding:7px;background:#f3f4f6;text-align:left;">Owner</th>
      <th style="border:1px solid #d1d5db;padding:7px;background:#f3f4f6;text-align:left;">Due Date</th>
      <th style="border:1px solid #d1d5db;padding:7px;background:#f3f4f6;text-align:left;">Status</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td style="border:1px solid #d1d5db;padding:7px;">Verify Hindi/English invoice templates</td>
      <td style="border:1px solid #d1d5db;padding:7px;">Vikram Singh</td>
      <td style="border:1px solid #d1d5db;padding:7px;">Dec 22</td>
      <td style="border:1px solid #d1d5db;padding:7px;">In Progress</td>
    </tr>
    <tr>
      <td style="border:1px solid #d1d5db;padding:7px;">Finalize mobile filter drawer UI</td>
      <td style="border:1px solid #d1d5db;padding:7px;">Sneha Rao</td>
      <td style="border:1px solid #d1d5db;padding:7px;">Dec 24</td>
      <td style="border:1px solid #d1d5db;padding:7px;">Review</td>
    </tr>
    <tr>
      <td style="border:1px solid #d1d5db;padding:7px;">Publish release notes &amp; changelog</td>
      <td style="border:1px solid #d1d5db;padding:7px;">Ananya Mehta</td>
      <td style="border:1px solid #d1d5db;padding:7px;">Dec 26</td>
      <td style="border:1px solid #d1d5db;padding:7px;">Pending</td>
    </tr>
  </tbody>
</table>
<p><strong>Next Meeting:</strong> December 27, 2026 at 10:00 AM</p>
`.trim(),
  },
  {
    id: 'resume-cv',
    name: 'Executive Resume',
    category: 'Career',
    description: 'Clean ATS-friendly resume with summary, experience & skills.',
    title: 'Curriculum Vitae',
    html: `
<h1 style="text-align:center;margin-bottom:2px;letter-spacing:0.5px;">ARJUN KAPOOR</h1>
<p style="text-align:center;color:#4b5563;font-size:10pt;margin-top:0;">Senior Full-Stack Engineer &bull; Bengaluru, India &bull; arjun.kapoor@example.com &bull; +91 90000 12345</p>
<hr>
<h2 style="font-size:12pt;color:#1d4ed8;text-transform:uppercase;margin-bottom:4px;">Professional Summary</h2>
<p style="margin-top:0;">Results-oriented software engineer with 6+ years of experience designing scalable web applications, document workflows, and high-throughput APIs. Passionate about crisp UX, accessibility, and reliable test automation.</p>
<h2 style="font-size:12pt;color:#1d4ed8;text-transform:uppercase;margin-bottom:4px;">Experience</h2>
<p style="margin-bottom:2px;"><strong>Lead Frontend Engineer — BrightDocs Studio</strong> <span style="float:right;color:#6b7280;">2023 – Present</span></p>
<ul style="margin-top:2px;">
  <li>Architected a browser-based collaborative document editor serving 180K monthly active users.</li>
  <li>Cut PDF export latency by 52% through incremental layout caching and worker pipelines.</li>
</ul>
<p style="margin-bottom:2px;"><strong>Software Engineer — Nimbus Cloud Labs</strong> <span style="float:right;color:#6b7280;">2020 – 2023</span></p>
<ul style="margin-top:2px;">
  <li>Built reusable React &amp; TypeScript design system adopted across 9 internal products.</li>
  <li>Mentored 4 junior developers and instituted automated visual regression testing.</li>
</ul>
<h2 style="font-size:12pt;color:#1d4ed8;text-transform:uppercase;margin-bottom:4px;">Education</h2>
<p style="margin-top:0;"><strong>B.Tech in Computer Science</strong> — National Institute of Technology, Surathkal (2016 – 2020)</p>
<h2 style="font-size:12pt;color:#1d4ed8;text-transform:uppercase;margin-bottom:4px;">Core Skills</h2>
<p style="margin-top:0;">TypeScript, React, Next.js, Node.js, PostgreSQL, Tailwind CSS, GraphQL, Docker, AWS, Automated Testing</p>
`.trim(),
  },
  {
    id: 'research-report',
    name: 'Report / Essay',
    category: 'Academic',
    description: 'Structured report with abstract, sections, callout & references.',
    title: 'Annual Research Report',
    html: `
<h1 style="text-align:center;margin-bottom:4px;">Impact of Renewable Microgrids on Rural Communities</h1>
<p style="text-align:center;color:#4b5563;font-style:italic;margin-top:0;">Author: Dr. Meera Joshi &bull; Department of Energy Studies &bull; December 2026</p>
<hr>
<h2>Abstract</h2>
<p>Decentralized solar microgrids have rapidly emerged as a resilient alternative to long-distance grid extensions in underserved regions. This report evaluates operational reliability, household productivity, and economic outcomes across twelve pilot districts between 2023 and 2026.</p>
<h2>1. Introduction</h2>
<p>Reliable electricity remains a cornerstone of healthcare delivery, digital education, and local agribusiness. By pairing modular solar arrays with community-owned battery storage, rural microgrids reduce transmission losses while keeping maintenance costs predictable.</p>
<h2>2. Key Findings</h2>
<ul>
  <li><strong>Energy Reliability:</strong> Average daily power availability increased from 11.4 hours to 22.8 hours.</li>
  <li><strong>Economic Growth:</strong> Small cold-storage and milling enterprises raised seasonal revenue by 31%.</li>
  <li><strong>Cost Efficiency:</strong> Levelized cost of energy declined by 19% following local technician training.</li>
</ul>
<blockquote style="border-left:4px solid #0d9488;background:#f0fdfa;padding:10px 14px;color:#115e59;">“Local ownership and transparent digital metering proved more decisive for long-term sustainability than capital subsidies alone.”</blockquote>
<h2>3. Conclusion</h2>
<p>Expanding community-governed microgrids alongside flexible financing models offers a practical pathway toward equitable clean energy access over the next decade.</p>
<h2>References</h2>
<ol>
  <li>International Energy Agency (2025). <em>Rural Electrification Outlook</em>.</li>
  <li>Patel, S. &amp; Rao, K. (2026). <em>Battery Economics in Distributed Solar Networks</em>.</li>
</ol>
`.trim(),
  },
];

export const DEFAULT_WELCOME_HTML = `
<h1 style="color:#0f172a;margin-bottom:4px;">Untitled Document</h1>
<p style="color:#64748b;margin-top:0;">Start typing here, choose a template above, or import any <strong>.docx</strong>, <strong>.html</strong>, <strong>.md</strong>, or <strong>.txt</strong> file to edit.</p>
<hr>
<p>Everything stays <strong>100% private in your browser</strong> with automatic local saving, real Microsoft Word (<strong>.docx</strong>) &amp; paginated <strong>.pdf</strong> export, tables, headers/footers, watermarks, voice typing, and instant Find &amp; Replace.</p>
`.trim();
