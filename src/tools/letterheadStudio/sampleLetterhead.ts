import { type LetterheadAsset, PT_TO_MM } from './types';

export type SampleTemplateStyle = 'corporate-navy' | 'modern-amber' | 'minimal-slate';

export interface EditableSampleConfig {
  style: SampleTemplateStyle;
  companyName: string;
  tagline: string;
  logoText: string;
  customLogoDataUrl: string | null;
  address: string;
  phone: string;
  email: string;
  website: string;
  regLine: string;
  accentColor: string;
}

export interface SamplePresetMeta {
  style: SampleTemplateStyle;
  label: string;
  description: string;
  accentColor: string;
  defaults: EditableSampleConfig;
}

export const SAMPLE_LETTERHEAD_PRESETS: SamplePresetMeta[] = [
  {
    style: 'corporate-navy',
    label: 'Classic Corporate',
    description: 'Executive navy header & gold accent rule',
    accentColor: '#1e3a5f',
    defaults: {
      style: 'corporate-navy',
      companyName: 'Horizon Ventures Pvt. Ltd.',
      tagline: 'ENTERPRISE SOLUTIONS & CONSULTING',
      logoText: 'HV',
      customLogoDataUrl: null,
      address: '402 Business Bay, MG Road, Bengaluru 560001, India',
      phone: '+91 80 4123 9800',
      email: 'info@horizonventures.in',
      website: 'www.horizonventures.in',
      regLine: 'CIN: U72900KA2021PTC148209  ·  GSTIN: 29AABCH1234F1Z5',
      accentColor: '#1e3a5f',
    },
  },
  {
    style: 'modern-amber',
    label: 'Modern Amber',
    description: 'Clean studio header with warm orange bar',
    accentColor: '#ea580c',
    defaults: {
      style: 'modern-amber',
      companyName: 'Apex Design & Tech LLP',
      tagline: 'DIGITAL PRODUCTS  ·  BRANDING  ·  STRATEGY',
      logoText: 'AD',
      customLogoDataUrl: null,
      address: 'Suite 12, Cyber Hub, DLF Phase 2, Gurugram 122002',
      phone: '+91 124 456 7810',
      email: 'hello@apexdesigntech.in',
      website: 'www.apexdesigntech.in',
      regLine: 'LLPIN: AAZ-4821  ·  MSME Registered Enterprise',
      accentColor: '#ea580c',
    },
  },
  {
    style: 'minimal-slate',
    label: 'Minimal Executive',
    description: 'Centered serif letterhead with crisp border',
    accentColor: '#334155',
    defaults: {
      style: 'minimal-slate',
      companyName: 'Meridian Advisory Group',
      tagline: 'CHARTERED FINANCIAL & LEGAL ADVISORS',
      logoText: 'MA',
      customLogoDataUrl: null,
      address: '14 Connaught Place, Inner Circle, New Delhi 110001',
      phone: '+91 11 2341 6600',
      email: 'desk@meridianadvisory.in',
      website: 'www.meridianadvisory.in',
      regLine: 'ICAI Reg. No. 018492N  ·  New Delhi  ·  Mumbai',
      accentColor: '#334155',
    },
  },
];

export function getDefaultSampleConfig(style: SampleTemplateStyle = 'corporate-navy'): EditableSampleConfig {
  const preset = SAMPLE_LETTERHEAD_PRESETS.find((p) => p.style === style) || SAMPLE_LETTERHEAD_PRESETS[0];
  return { ...preset.defaults };
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(30, 58, 95, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Generates a crisp high-resolution A4 letterhead canvas (1240×1754 px ≈ 150 DPI)
 * backed by real JPEG bytes so preview, safe-zone detection, and PDF export all
 * treat the editable sample letterhead identically to an uploaded file.
 */
export async function generateSampleLetterheadAsset(
  config: EditableSampleConfig
): Promise<LetterheadAsset> {
  const W = 1240;
  const H = 1754;
  const pageWidthMm = 210;
  const pageHeightMm = 297;
  const accent = /^#[0-9a-fA-F]{6}$/.test(config.accentColor) ? config.accentColor : '#1e3a5f';
  const gold = '#c89b3c';

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas for sample letterhead.');
  }

  // Crisp pure white A4 paper background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  const logoImg = config.customLogoDataUrl ? await loadImage(config.customLogoDataUrl) : null;
  const company = (config.companyName || 'Your Company Name').trim();
  const tagline = (config.tagline || '').trim();
  const initials = (config.logoText || company.slice(0, 2) || 'LH').trim().slice(0, 3).toUpperCase();
  const contactRow = [config.phone, config.email, config.website].filter((v) => v && v.trim()).join('   |   ');

  let headerBottomPx = 228;
  let footerTopPx = H - 152;
  let sideLeftPx = 88;
  let sideRightPx = 88;

  if (config.style === 'corporate-navy') {
    // Top decorative ribbon
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, W, 22);
    ctx.fillStyle = gold;
    ctx.fillRect(0, 22, W, 6);

    // Logo emblem (left)
    const lx = 78;
    const ly = 72;
    const lSize = 98;
    if (logoImg) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(lx, ly, lSize, lSize, 14);
      ctx.clip();
      ctx.drawImage(logoImg, lx, ly, lSize, lSize);
      ctx.restore();
    } else {
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.roundRect(lx, ly, lSize, lSize, 14);
      ctx.fill();
      ctx.strokeStyle = gold;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(lx + 7, ly + 7, lSize - 14, lSize - 14, 9);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 38px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(initials, lx + lSize / 2, ly + lSize / 2 + 2);
    }

    // Company title & tagline
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 42px Georgia, "Times New Roman", serif';
    ctx.fillText(company, 204, 114, 650);

    if (tagline) {
      ctx.fillStyle = accent;
      ctx.font = '600 18px "Segoe UI", Arial, sans-serif';
      ctx.fillText(tagline, 206, 148, 650);
    }

    // Right compact contact block
    ctx.textAlign = 'right';
    ctx.fillStyle = '#475569';
    ctx.font = '16px "Segoe UI", Arial, sans-serif';
    let ry = 94;
    if (config.phone.trim()) {
      ctx.fillText(config.phone.trim(), W - 78, ry, 320);
      ry += 26;
    }
    if (config.email.trim()) {
      ctx.fillText(config.email.trim(), W - 78, ry, 320);
      ry += 26;
    }
    if (config.website.trim()) {
      ctx.fillStyle = accent;
      ctx.font = '600 16px "Segoe UI", Arial, sans-serif';
      ctx.fillText(config.website.trim(), W - 78, ry, 320);
    }

    // Header divider line
    ctx.fillStyle = accent;
    ctx.fillRect(78, 204, W - 156, 3);
    ctx.fillStyle = gold;
    ctx.fillRect(78, 209, 240, 3);

    // Subtle geometric corner watermark
    ctx.save();
    ctx.translate(W / 2, H / 2 + 30);
    ctx.fillStyle = hexToRgba(accent, 0.035);
    ctx.font = 'bold 170px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials, 0, 0);
    ctx.restore();

    // Footer band
    ctx.fillStyle = hexToRgba(accent, 0.055);
    ctx.fillRect(0, H - 122, W, 122);
    ctx.fillStyle = accent;
    ctx.fillRect(0, H - 124, W, 3);
    ctx.fillStyle = accent;
    ctx.fillRect(0, H - 16, W, 16);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#1e293b';
    ctx.font = '600 17px "Segoe UI", Arial, sans-serif';
    if (config.address.trim()) {
      ctx.fillText(config.address.trim(), W / 2, H - 82, W - 160);
    }
    ctx.fillStyle = '#475569';
    ctx.font = '15px "Segoe UI", Arial, sans-serif';
    if (contactRow) {
      ctx.fillText(contactRow, W / 2, H - 54, W - 160);
    }
    if (config.regLine.trim()) {
      ctx.fillStyle = '#64748b';
      ctx.font = '13px "Segoe UI", Arial, sans-serif';
      ctx.fillText(config.regLine.trim(), W / 2, H - 30, W - 160);
    }

    headerBottomPx = 228;
    footerTopPx = H - 142;
    sideLeftPx = 88;
    sideRightPx = 88;
  } else if (config.style === 'modern-amber') {
    // Crisp left accent vertical edge inside top & bottom
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 18, H);
    ctx.fillStyle = hexToRgba(accent, 0.08);
    ctx.fillRect(18, 0, W - 18, 200);

    // Angled accent strip at top right
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(W - 360, 0);
    ctx.lineTo(W, 0);
    ctx.lineTo(W, 38);
    ctx.lineTo(W - 320, 38);
    ctx.closePath();
    ctx.fill();

    // Logo
    const lx = 84;
    const ly = 56;
    const lSize = 90;
    if (logoImg) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(lx + lSize / 2, ly + lSize / 2, lSize / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(logoImg, lx, ly, lSize, lSize);
      ctx.restore();
    } else {
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(lx + lSize / 2, ly + lSize / 2, lSize / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 34px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(initials, lx + lSize / 2, ly + lSize / 2 + 1);
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#18181b';
    ctx.font = 'bold 42px "Segoe UI", Arial, sans-serif';
    ctx.fillText(company, 202, 102, 920);
    if (tagline) {
      ctx.fillStyle = accent;
      ctx.font = '600 17px "Segoe UI", Arial, sans-serif';
      ctx.fillText(tagline, 204, 134, 900);
    }

    // Bottom crisp line of header
    ctx.fillStyle = accent;
    ctx.fillRect(84, 198, W - 156, 3);

    // Subtle footer
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(84, H - 116, W - 156, 2);
    ctx.fillStyle = accent;
    ctx.fillRect(84, H - 116, 150, 3);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#1e293b';
    ctx.font = '600 16px "Segoe UI", Arial, sans-serif';
    if (config.address.trim()) {
      ctx.fillText(config.address.trim(), 84, H - 76, 680);
    }
    ctx.fillStyle = '#64748b';
    ctx.font = '14px "Segoe UI", Arial, sans-serif';
    if (config.regLine.trim()) {
      ctx.fillText(config.regLine.trim(), 84, H - 46, 680);
    }

    ctx.textAlign = 'right';
    ctx.fillStyle = '#334155';
    ctx.font = '15px "Segoe UI", Arial, sans-serif';
    if (config.phone.trim()) ctx.fillText(config.phone.trim(), W - 76, H - 82, 340);
    if (config.email.trim()) ctx.fillText(config.email.trim(), W - 76, H - 56, 340);
    if (config.website.trim()) {
      ctx.fillStyle = accent;
      ctx.font = '600 15px "Segoe UI", Arial, sans-serif';
      ctx.fillText(config.website.trim(), W - 76, H - 30, 340);
    }

    headerBottomPx = 222;
    footerTopPx = H - 134;
    sideLeftPx = 92;
    sideRightPx = 86;
  } else {
    // Minimal Executive: subtle outer hairline frame + centered serif wordmark
    ctx.strokeStyle = hexToRgba(accent, 0.25);
    ctx.lineWidth = 2;
    ctx.strokeRect(38, 38, W - 76, H - 76);

    if (logoImg) {
      const sz = 62;
      ctx.drawImage(logoImg, (W - sz) / 2, 62, sz, sz);
    } else {
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(W / 2, 92, 28, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.font = 'bold 22px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(initials, W / 2, 93);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 38px Georgia, "Times New Roman", serif';
    ctx.fillText(company, W / 2, 166, W - 180);

    if (tagline) {
      ctx.fillStyle = '#64748b';
      ctx.font = '600 15px "Segoe UI", Arial, sans-serif';
      ctx.fillText(tagline, W / 2, 194, W - 180);
    }

    ctx.fillStyle = accent;
    ctx.fillRect(W / 2 - 220, 214, 440, 2);

    // Footer
    ctx.fillStyle = hexToRgba(accent, 0.35);
    ctx.fillRect(104, H - 134, W - 208, 1.5);
    ctx.fillStyle = '#334155';
    ctx.font = '15px "Segoe UI", Arial, sans-serif';
    if (config.address.trim()) {
      ctx.fillText(config.address.trim(), W / 2, H - 98, W - 220);
    }
    ctx.fillStyle = '#475569';
    ctx.font = '14px "Segoe UI", Arial, sans-serif';
    if (contactRow) {
      ctx.fillText(contactRow, W / 2, H - 72, W - 220);
    }
    if (config.regLine.trim()) {
      ctx.fillStyle = '#64748b';
      ctx.font = '13px "Segoe UI", Arial, sans-serif';
      ctx.fillText(config.regLine.trim(), W / 2, H - 48, W - 220);
    }

    headerBottomPx = 236;
    footerTopPx = H - 150;
    sideLeftPx = 104;
    sideRightPx = 104;
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode sample letterhead.'))),
      'image/jpeg',
      0.92
    );
  });
  const rawBytes = await blob.arrayBuffer();
  const previewDataUrl = canvas.toDataURL('image/jpeg', 0.92);

  const pxToMm = (px: number) => Math.round((px / W) * pageWidthMm * 2) / 2;
  const topMm = Math.round(((headerBottomPx + 22) / H) * pageHeightMm * 2) / 2;
  const bottomMm = Math.round((((H - footerTopPx) + 14) / H) * pageHeightMm * 2) / 2;
  const leftMm = pxToMm(sideLeftPx);
  const rightMm = pxToMm(sideRightPx);

  return {
    id: `sample_${config.style}`,
    name: `${company} (Sample Letterhead)`,
    kind: 'image',
    mimeType: 'image/jpeg',
    fileSizeBytes: rawBytes.byteLength,
    pageCount: 1,
    widthPt: Math.round((pageWidthMm / PT_TO_MM) * 10) / 10,
    heightPt: Math.round((pageHeightMm / PT_TO_MM) * 10) / 10,
    widthMm: pageWidthMm,
    heightMm: pageHeightMm,
    rawBytes,
    previewDataUrl,
    continuationPreviewDataUrl: null,
    detectedMarginsMm: {
      top: topMm,
      right: rightMm,
      bottom: bottomMm,
      left: leftMm,
    },
    detectedRegions: {
      hasHeader: true,
      hasFooter: true,
      hasLogo: true,
      hasSideBorders: config.style !== 'corporate-navy',
      hasWatermark: config.style === 'corporate-navy',
      headerHeightPct: Math.round((topMm / pageHeightMm) * 1000) / 10,
      footerHeightPct: Math.round((bottomMm / pageHeightMm) * 1000) / 10,
      leftWidthPct: Math.round((leftMm / pageWidthMm) * 1000) / 10,
      rightWidthPct: Math.round((rightMm / pageWidthMm) * 1000) / 10,
    },
    detectionConfidence: 'high',
    detectionNote: 'Built-in sample letterhead active. Customize details anytime or upload your own PDF/image letterhead.',
    imageFit: 'contain',
  };
}
