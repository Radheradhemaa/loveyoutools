import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import { sanitizeWinAnsi, parsePageRange } from '../pdfShared';
import {
  type DateFormatId,
  type PlacedItem,
  SAVED_SIGNATURES_STORAGE_KEY,
  SCRIPT_FONTS,
  type SavedSignatureAsset,
} from './types';

let fontsInjected = false;

export async function ensureSignatureFontsLoaded(): Promise<void> {
  if (typeof document === 'undefined') return;
  if (!fontsInjected) {
    fontsInjected = true;
    const families = SCRIPT_FONTS.map((f) => `family=${f.googleSpec}`).join('&');
    const href = `https://fonts.googleapis.com/css2?${families}&display=swap`;
    if (!document.querySelector(`link[data-sig-fonts="true"]`)) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.setAttribute('data-sig-fonts', 'true');
      document.head.appendChild(link);
    }
  }
  try {
    await Promise.allSettled(
      SCRIPT_FONTS.map((f) => document.fonts.load(`${f.weight ?? 400} 48px ${f.family}`))
    );
  } catch {
    // Font loading API unavailable — fallback fonts will be used
  }
}

export function hexToRgbNorm(hex = '#0f172a'): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 0.06, g: 0.09, b: 0.16 };
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

export function formatDateValue(date: Date, formatId: DateFormatId = 'DD/MM/YYYY'): string {
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fullMonths = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  switch (formatId) {
    case 'MM/DD/YYYY':
      return `${m}/${d}/${y}`;
    case 'YYYY-MM-DD':
      return `${y}-${m}-${d}`;
    case 'DD MMM YYYY':
      return `${d} ${shortMonths[date.getMonth()]} ${y}`;
    case 'MMMM D, YYYY':
      return `${fullMonths[date.getMonth()]} ${date.getDate()}, ${y}`;
    case 'DD/MM/YYYY':
    default:
      return `${d}/${m}/${y}`;
  }
}

export function getSignatureCaptionLine(item: PlacedItem): string {
  const parts: string[] = [];
  if (item.caption && item.caption.trim()) parts.push(item.caption.trim());
  if (item.includeDateUnder) {
    parts.push(formatDateValue(new Date(), item.dateFormat ?? 'DD/MM/YYYY'));
  }
  return parts.join(' | ');
}

export function loadSavedSignatures(): SavedSignatureAsset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SAVED_SIGNATURES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (it): it is SavedSignatureAsset =>
        Boolean(it) &&
        typeof it.id === 'string' &&
        typeof it.dataUrl === 'string' &&
        it.dataUrl.startsWith('data:image/')
    );
  } catch {
    return [];
  }
}

export function saveSignaturesList(items: SavedSignatureAsset[]): boolean {
  if (typeof window === 'undefined') return false;
  try {
    localStorage.setItem(SAVED_SIGNATURES_STORAGE_KEY, JSON.stringify(items.slice(0, 20)));
    return true;
  } catch {
    return false;
  }
}

/** Tightly crop empty transparent pixels around a canvas */
export function trimCanvasWhitespace(
  source: HTMLCanvasElement,
  pad = 12
): { canvas: HTMLCanvasElement; width: number; height: number } | null {
  const ctx = source.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const { width, height } = source;
  const data = ctx.getImageData(0, 0, width, height).data;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (data[rowOff + x * 4 + 3] > 10) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;

  const cropX = Math.max(0, minX - pad);
  const cropY = Math.max(0, minY - pad);
  const cropW = Math.min(width - cropX, maxX - minX + 1 + pad * 2);
  const cropH = Math.min(height - cropY, maxY - minY + 1 + pad * 2);

  const out = document.createElement('canvas');
  out.width = Math.max(12, cropW);
  out.height = Math.max(12, cropH);
  const outCtx = out.getContext('2d');
  if (!outCtx) return null;
  outCtx.drawImage(source, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
  return { canvas: out, width: out.width, height: out.height };
}

export function renderTypedSignature(opts: {
  text: string;
  fontFamily: string;
  fontWeight?: number;
  color: string;
  italic?: boolean;
  underline?: boolean;
}): { dataUrl: string; width: number; height: number } | null {
  const clean = opts.text.trim();
  if (!clean) return null;

  const canvas = document.createElement('canvas');
  canvas.width = 1100;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const fontSize = clean.length > 24 ? 76 : clean.length > 14 ? 96 : 120;
  const stylePrefix = opts.italic ? 'italic ' : '';
  const weight = opts.fontWeight ?? 400;
  ctx.font = `${stylePrefix}${weight} ${fontSize}px ${opts.fontFamily}`;

  // Shrink automatically if text exceeds canvas width
  let currentSize = fontSize;
  let metrics = ctx.measureText(clean);
  while (metrics.width > canvas.width - 80 && currentSize > 34) {
    currentSize -= 6;
    ctx.font = `${stylePrefix}${weight} ${currentSize}px ${opts.fontFamily}`;
    metrics = ctx.measureText(clean);
  }

  ctx.fillStyle = opts.color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(clean, canvas.width / 2, canvas.height / 2);

  if (opts.underline) {
    const lineW = Math.min(canvas.width - 100, metrics.width * 1.05);
    const lx = (canvas.width - lineW) / 2;
    const ly = canvas.height / 2 + currentSize * 0.42;
    ctx.strokeStyle = opts.color;
    ctx.lineWidth = Math.max(3, Math.round(currentSize * 0.045));
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.quadraticCurveTo(canvas.width / 2, ly + 8, lx + lineW, ly - 5);
    ctx.stroke();
  }

  const trimmed = trimCanvasWhitespace(canvas, 14);
  if (!trimmed) return null;
  return {
    dataUrl: trimmed.canvas.toDataURL('image/png'),
    width: trimmed.width,
    height: trimmed.height,
  };
}

export function processUploadedSignature(
  img: HTMLImageElement,
  opts: {
    removeBg: boolean;
    threshold: number; // 0..100 (higher removes more gray shadows)
    contrast: number; // 0..100 (ink darkness boost)
    recolor: 'original' | string;
    autoCrop: boolean;
  }
): { dataUrl: string; width: number; height: number } | null {
  const maxDim = 1200;
  const natW = Math.max(1, img.naturalWidth);
  const natH = Math.max(1, img.naturalHeight);
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const width = Math.max(8, Math.round(natW * scale));
  const height = Math.max(8, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, width, height);

  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;

  if (opts.removeBg) {
    // Sample corner pixels to estimate paper luminance (works for warm/gray phone photos)
    const sampleCoords = [
      [2, 2],
      [width - 3, 2],
      [2, height - 3],
      [width - 3, height - 3],
      [Math.floor(width / 2), 2],
      [Math.floor(width / 2), height - 3],
    ];
    let bgSum = 0;
    let bgCount = 0;
    for (const [sx, sy] of sampleCoords) {
      const idx = (Math.max(0, Math.min(height - 1, sy)) * width + Math.max(0, Math.min(width - 1, sx))) * 4;
      if (d[idx + 3] > 200) {
        bgSum += 0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2];
        bgCount++;
      }
    }
    const paperLum = bgCount > 0 ? bgSum / bgCount : 245;
    // Map threshold 0..100 -> cutoff offset from paper luminance
    const cutoff = Math.max(85, Math.min(250, paperLum - (100 - opts.threshold) * 1.15 - 8));
    const feather = 28;
    const contrastBoost = 1 + (opts.contrast / 100) * 1.8;

    let tint: { r: number; g: number; b: number } | null = null;
    if (opts.recolor !== 'original') {
      const rgbN = hexToRgbNorm(opts.recolor);
      tint = {
        r: Math.round(rgbN.r * 255),
        g: Math.round(rgbN.g * 255),
        b: Math.round(rgbN.b * 255),
      };
    }

    for (let i = 0; i < d.length; i += 4) {
      const origA = d[i + 3];
      if (origA === 0) continue;

      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);

      // Keep colored ink (e.g. blue/red pen or stamp) even if slightly brighter than gray cutoff
      const effectiveCutoff = chroma > 38 ? cutoff + 34 : cutoff;

      if (lum >= effectiveCutoff) {
        d[i + 3] = 0;
        continue;
      }

      let alpha = 1;
      if (lum > effectiveCutoff - feather) {
        alpha = (effectiveCutoff - lum) / feather;
      }
      alpha = Math.min(1, Math.pow(alpha, 1 / contrastBoost));
      d[i + 3] = Math.round(origA * alpha);

      if (tint) {
        d[i] = tint.r;
        d[i + 1] = tint.g;
        d[i + 2] = tint.b;
      } else if (opts.contrast > 10) {
        // Darken ink slightly without shifting hue
        const factor = Math.max(0.25, 1 - (opts.contrast / 100) * 0.45);
        d[i] = Math.round(r * factor);
        d[i + 1] = Math.round(g * factor);
        d[i + 2] = Math.round(b * factor);
      }
    }
    ctx.putImageData(imgData, 0, 0);
  } else if (opts.recolor !== 'original') {
    const rgbN = hexToRgbNorm(opts.recolor);
    const tr = Math.round(rgbN.r * 255);
    const tg = Math.round(rgbN.g * 255);
    const tb = Math.round(rgbN.b * 255);
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] > 20) {
        const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
        if (lum < 0.85) {
          d[i] = tr;
          d[i + 1] = tg;
          d[i + 2] = tb;
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  if (opts.autoCrop) {
    const trimmed = trimCanvasWhitespace(canvas, 12);
    if (trimmed) {
      return {
        dataUrl: trimmed.canvas.toDataURL('image/png'),
        width: trimmed.width,
        height: trimmed.height,
      };
    }
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: canvas.width,
    height: canvas.height,
  };
}

export function generateStampPng(opts: {
  shape: 'rect' | 'round';
  title: string;
  subtitle: string;
  showDate: boolean;
  dateFormat: DateFormatId;
  color: string;
}): { dataUrl: string; width: number; height: number } {
  const title = (opts.title || 'APPROVED').toUpperCase().trim();
  const subtitle = opts.subtitle.trim();
  const dateLine = opts.showDate ? formatDateValue(new Date(), opts.dateFormat) : '';
  const color = opts.color || '#047857';

  const canvas = document.createElement('canvas');
  if (opts.shape === 'round') {
    canvas.width = 460;
    canvas.height = 460;
    const ctx = canvas.getContext('2d')!;
    const cx = 230;
    const cy = 230;

    ctx.strokeStyle = color;
    ctx.fillStyle = color;

    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, 206, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 188, 0, Math.PI * 2);
    ctx.stroke();

    // Inner divider lines
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(58, cy - 48);
    ctx.lineTo(402, cy - 48);
    ctx.moveTo(58, cy + 48);
    ctx.lineTo(402, cy + 48);
    ctx.stroke();

    // Main title in center band
    const titleSize = title.length > 12 ? 36 : title.length > 9 ? 46 : 56;
    ctx.font = `900 ${titleSize}px "Plus Jakarta Sans", Helvetica, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, cx, cy);

    if (subtitle) {
      ctx.font = `700 22px "Plus Jakarta Sans", Helvetica, Arial, sans-serif`;
      ctx.fillText(subtitle.slice(0, 22).toUpperCase(), cx, cy - 92);
    } else {
      ctx.font = `700 22px "Plus Jakarta Sans", Helvetica, Arial, sans-serif`;
      ctx.fillText('★ OFFICIAL ★', cx, cy - 92);
    }

    if (dateLine) {
      ctx.font = `700 24px "Plus Jakarta Sans", Helvetica, Arial, sans-serif`;
      ctx.fillText(dateLine, cx, cy + 92);
    } else {
      ctx.font = `700 20px "Plus Jakarta Sans", Helvetica, Arial, sans-serif`;
      ctx.fillText('VERIFIED DOCUMENT', cx, cy + 92);
    }

    return {
      dataUrl: canvas.toDataURL('image/png'),
      width: canvas.width,
      height: canvas.height,
    };
  }

  // Rectangular stamp
  canvas.width = 620;
  canvas.height = 240;
  const ctx = canvas.getContext('2d')!;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;

  const drawRoundRect = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.stroke();
  };

  ctx.lineWidth = 10;
  drawRoundRect(16, 16, canvas.width - 32, canvas.height - 32, 22);
  ctx.lineWidth = 3;
  drawRoundRect(30, 30, canvas.width - 60, canvas.height - 60, 14);

  const hasMeta = Boolean(subtitle || dateLine);
  const titleSize = title.length > 14 ? 50 : title.length > 10 ? 64 : 80;
  ctx.font = `900 ${titleSize}px "Plus Jakarta Sans", Helvetica, Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, canvas.width / 2, hasMeta ? canvas.height / 2 - 22 : canvas.height / 2);

  if (hasMeta) {
    const meta = [subtitle.toUpperCase(), dateLine].filter(Boolean).join('  •  ');
    ctx.font = `700 26px "Plus Jakarta Sans", Helvetica, Arial, sans-serif`;
    ctx.fillText(meta, canvas.width / 2, canvas.height / 2 + 48);
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: canvas.width,
    height: canvas.height,
  };
}

/** Map visual (normalized 0..1 from top-left of displayed page) coordinates to pdf-lib page coordinates, accounting for /Rotate */
function visualToPdfPoint(
  vx: number,
  vy: number,
  pageW: number,
  pageH: number,
  rotationDeg: number
): { x: number; y: number } {
  const rot = ((rotationDeg % 360) + 360) % 360;
  switch (rot) {
    case 90:
      return { x: vy * pageW, y: vx * pageH };
    case 180:
      return { x: (1 - vx) * pageW, y: vy * pageH };
    case 270:
      return { x: (1 - vy) * pageW, y: (1 - vx) * pageH };
    case 0:
    default:
      return { x: vx * pageW, y: (1 - vy) * pageH };
  }
}

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return 'unavailable';
  }
}

export async function exportSignedPdf(opts: {
  pdfBytes: Uint8Array;
  items: PlacedItem[];
  fileName: string;
  signerAuthor?: string;
  addAuditPage?: boolean;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.load(opts.pdfBytes, { ignoreEncryption: true });
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const pages = doc.getPages();
  const imgCache = new Map<string, Awaited<ReturnType<typeof doc.embedPng>>>();

  const getEmbeddedImg = async (dataUrl: string) => {
    const existing = imgCache.get(dataUrl);
    if (existing) return existing;
    const res = await fetch(dataUrl);
    const buf = await res.arrayBuffer();
    const emb = dataUrl.startsWith('data:image/jpeg')
      ? await doc.embedJpg(buf)
      : await doc.embedPng(buf);
    imgCache.set(dataUrl, emb);
    return emb;
  };

  for (const item of opts.items) {
    const page = pages[item.pageNum - 1];
    if (!page) continue;

    const { width: rawW, height: rawH } = page.getSize();
    const pageRot = page.getRotation().angle || 0;
    const normRot = ((pageRot % 360) + 360) % 360;
    const visualW = normRot === 90 || normRot === 270 ? rawH : rawW;

    const vx = item.xPct / 100;
    const vy = item.yPct / 100;
    const center = visualToPdfPoint(vx, vy, rawW, rawH, normRot);
    // Rotation around visual center converts cleanly to PDF-lib CCW degrees
    const pdfRotDeg = -item.rotation + normRot;
    const rad = (pdfRotDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    // Helper to convert a visual-space offset (dx right, dy down) to PDF space rotated by page + item
    const offsetToPdf = (dx: number, dy: number) => {
      // Visual coordinates have +Y down, PDF has +Y up
      const px = dx;
      const py = -dy;
      return {
        x: center.x + px * cos - py * sin,
        y: center.y + px * sin + py * cos,
      };
    };

    const op = Math.max(0.1, Math.min(1, item.opacity ?? 1));

    if (item.kind === 'signature' || item.kind === 'initials' || item.kind === 'stamp') {
      if (!item.dataUrl) continue;
      const emb = await getEmbeddedImg(item.dataUrl);
      const drawW = (visualW * item.widthPct) / 100;
      const aspect = item.aspect > 0 ? item.aspect : emb.height / Math.max(1, emb.width);
      const drawH = drawW * aspect;

      const bottomLeft = offsetToPdf(-drawW / 2, drawH / 2);
      page.drawImage(emb, {
        x: bottomLeft.x,
        y: bottomLeft.y,
        width: drawW,
        height: drawH,
        rotate: degrees(pdfRotDeg),
        opacity: op,
      });

      if (item.showLine) {
        const lineStart = offsetToPdf(-drawW * 0.52, drawH / 2 + 4);
        const lineEnd = offsetToPdf(drawW * 0.52, drawH / 2 + 4);
        page.drawLine({
          start: lineStart,
          end: lineEnd,
          thickness: Math.max(0.75, visualW * 0.0014),
          color: rgb(0.28, 0.33, 0.41),
          opacity: op,
        });
      }

      const captionLine = sanitizeWinAnsi(getSignatureCaptionLine(item));
      if (captionLine) {
        const capSize = Math.max(7.5, Math.min(13, visualW * 0.0155));
        const capW = fontRegular.widthOfTextAtSize(captionLine, capSize);
        const capPos = offsetToPdf(-capW / 2, drawH / 2 + (item.showLine ? 14 : 11));
        page.drawText(captionLine, {
          x: capPos.x,
          y: capPos.y,
          size: capSize,
          font: fontRegular,
          color: rgb(0.2, 0.25, 0.33),
          rotate: degrees(pdfRotDeg),
          opacity: op,
        });
      }
      continue;
    }

    const colorObj = hexToRgbNorm(item.color || '#0f172a');
    const cRgb = rgb(colorObj.r, colorObj.g, colorObj.b);

    if (item.kind === 'check') {
      const sz = Math.max(10, item.fontSizePt ?? 20);
      const p1 = offsetToPdf(-sz * 0.42, sz * 0.04);
      const p2 = offsetToPdf(-sz * 0.1, sz * 0.36);
      const p3 = offsetToPdf(sz * 0.46, -sz * 0.34);
      const thick = Math.max(1.6, sz * 0.14);
      page.drawLine({ start: p1, end: p2, thickness: thick, color: cRgb, opacity: op });
      page.drawLine({ start: p2, end: p3, thickness: thick, color: cRgb, opacity: op });
      continue;
    }

    if (item.kind === 'cross') {
      const sz = Math.max(10, item.fontSizePt ?? 18);
      const r = sz * 0.38;
      const thick = Math.max(1.6, sz * 0.14);
      page.drawLine({
        start: offsetToPdf(-r, -r),
        end: offsetToPdf(r, r),
        thickness: thick,
        color: cRgb,
        opacity: op,
      });
      page.drawLine({
        start: offsetToPdf(r, -r),
        end: offsetToPdf(-r, r),
        thickness: thick,
        color: cRgb,
        opacity: op,
      });
      continue;
    }

    // text or date
    const rawText =
      item.kind === 'date'
        ? formatDateValue(new Date(), item.dateFormat ?? 'DD/MM/YYYY')
        : item.text || '';
    const cleanText = sanitizeWinAnsi(rawText);
    if (!cleanText) continue;

    const fontSize = Math.max(8, item.fontSizePt ?? 13);
    const chosenFont = item.bold ? fontBold : fontRegular;
    const textW = chosenFont.widthOfTextAtSize(cleanText, fontSize);
    const baselinePos = offsetToPdf(-textW / 2, fontSize * 0.32);

    page.drawText(cleanText, {
      x: baselinePos.x,
      y: baselinePos.y,
      size: fontSize,
      font: chosenFont,
      color: cRgb,
      rotate: degrees(pdfRotDeg),
      opacity: op,
    });
  }

  // Optional Audit Summary / Verification Page
  if (opts.addAuditPage) {
    const hash = await computeSha256Hex(opts.pdfBytes);
    const auditPage = doc.addPage([595.28, 841.89]);
    const w = 595.28;
    let y = 780;

    // Header bar
    auditPage.drawRectangle({
      x: 40,
      y: y - 34,
      width: w - 80,
      height: 54,
      color: rgb(0.95, 0.96, 0.98),
      borderColor: rgb(0.84, 0.87, 0.91),
      borderWidth: 1,
    });
    auditPage.drawText('DOCUMENT SIGNING SUMMARY', {
      x: 56,
      y: y - 4,
      size: 16,
      font: fontBold,
      color: rgb(0.06, 0.09, 0.16),
    });
    auditPage.drawText(`Generated locally via browser on ${new Date().toLocaleString()}`, {
      x: 56,
      y: y - 22,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.39, 0.45, 0.55),
    });

    y -= 72;
    const metaRows: [string, string][] = [
      ['Source Document', sanitizeWinAnsi(opts.fileName)],
      ['Signer / Author', sanitizeWinAnsi(opts.signerAuthor?.trim() || 'Not specified')],
      ['Original Page Count', String(pages.length)],
      ['Total Placed Elements', String(opts.items.length)],
      [
        'Signed Pages',
        Array.from(new Set(opts.items.map((it) => it.pageNum)))
          .sort((a, b) => a - b)
          .join(', ') || 'None',
      ],
      ['Original SHA-256', hash.slice(0, 32)],
      ['', hash.slice(32)],
    ];

    for (const [k, v] of metaRows) {
      if (k) {
        auditPage.drawText(k, { x: 48, y, size: 9.5, font: fontBold, color: rgb(0.28, 0.33, 0.41) });
      }
      auditPage.drawText(v, { x: 185, y, size: 9.5, font: fontRegular, color: rgb(0.06, 0.09, 0.16) });
      y -= 19;
    }

    y -= 16;
    auditPage.drawText('ELEMENT LOG', {
      x: 48,
      y,
      size: 11,
      font: fontBold,
      color: rgb(0.06, 0.09, 0.16),
    });
    y -= 12;
    auditPage.drawLine({
      start: { x: 48, y },
      end: { x: w - 48, y },
      thickness: 0.75,
      color: rgb(0.84, 0.87, 0.91),
    });
    y -= 16;

    for (const item of opts.items.slice(0, 28)) {
      const desc =
        item.kind === 'text' || item.kind === 'date'
          ? item.kind === 'date'
            ? formatDateValue(new Date(), item.dateFormat ?? 'DD/MM/YYYY')
            : item.text || ''
          : item.caption || item.kind.toUpperCase();
      auditPage.drawText(
        sanitizeWinAnsi(
          `Page ${item.pageNum}  •  ${item.kind.toUpperCase()}  •  (${Math.round(item.xPct)}%, ${Math.round(
            item.yPct
          )}%)  •  ${desc.slice(0, 46)}`
        ),
        { x: 52, y, size: 8.8, font: fontRegular, color: rgb(0.2, 0.25, 0.33) }
      );
      y -= 15;
      if (y < 70) break;
    }

    auditPage.drawText(
      'Note: This summary certifies visual signature placement performed client-side without external server storage.',
      {
        x: 48,
        y: 44,
        size: 8,
        font: fontRegular,
        color: rgb(0.5, 0.55, 0.62),
      }
    );
  }

  doc.setModificationDate(new Date());
  if (opts.signerAuthor?.trim()) {
    doc.setAuthor(sanitizeWinAnsi(opts.signerAuthor.trim()));
  }
  return doc.save();
}

export function resolveTargetPages(
  scope: 'current' | 'all' | 'first' | 'last' | 'range',
  currentPage: number,
  totalPages: number,
  rangeInput: string
): number[] {
  if (scope === 'current') return [currentPage];
  if (scope === 'first') return [1];
  if (scope === 'last') return [totalPages];
  if (scope === 'all') return Array.from({ length: totalPages }, (_, i) => i + 1);
  return Array.from(parsePageRange(rangeInput, totalPages)).sort((a, b) => a - b);
}
