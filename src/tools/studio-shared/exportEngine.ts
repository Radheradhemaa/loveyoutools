import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas-pro';

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadTextFile(text: string, filename: string, mime = 'text/plain;charset=utf-8'): void {
  triggerBlobDownload(new Blob([text], { type: mime }), filename);
}

export function downloadSvgElement(svgEl: SVGSVGElement, filename: string): void {
  const serializer = new XMLSerializer();
  let source = serializer.serializeToString(svgEl);
  if (!source.includes('xmlns="http://www.w3.org/2000/svg"')) {
    source = source.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!source.includes('xmlns:xlink="http://www.w3.org/1999/xlink"')) {
    source = source.replace('<svg', '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
  }
  const blob = new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${source}`], {
    type: 'image/svg+xml;charset=utf-8',
  });
  triggerBlobDownload(blob, filename);
}

export async function svgElementToCanvas(
  svgEl: SVGSVGElement,
  pixelWidth: number,
  pixelHeight: number,
  backgroundColor?: string
): Promise<HTMLCanvasElement> {
  const serializer = new XMLSerializer();
  let source = serializer.serializeToString(svgEl);
  if (!source.includes('xmlns="http://www.w3.org/2000/svg"')) {
    source = source.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!source.includes('xmlns:xlink="http://www.w3.org/1999/xlink"')) {
    source = source.replace('<svg', '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
  }

  // Ensure explicit width/height on serialized SVG so all browsers rasterize crisply
  const parsed = new DOMParser().parseFromString(source, 'image/svg+xml');
  const root = parsed.documentElement;
  root.setAttribute('width', String(Math.max(1, Math.round(pixelWidth))));
  root.setAttribute('height', String(Math.max(1, Math.round(pixelHeight))));
  const finalSvg = serializer.serializeToString(root);

  const svgBlob = new Blob([finalSvg], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to render vector graphic to image.'));
      el.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(pixelWidth));
    canvas.height = Math.max(1, Math.round(pixelHeight));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context is unavailable.');
    if (backgroundColor) {
      ctx.fillStyle = backgroundColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export async function exportSvgToRaster(
  svgEl: SVGSVGElement,
  filename: string,
  format: 'png' | 'jpg',
  pixelWidth: number,
  pixelHeight: number,
  transparent = true
): Promise<void> {
  const bg = format === 'jpg' || !transparent ? '#ffffff' : undefined;
  const canvas = await svgElementToCanvas(svgEl, pixelWidth, pixelHeight, bg);
  const blob = await canvasToBlob(canvas, format === 'jpg' ? 'image/jpeg' : 'image/png', 0.95);
  canvas.width = 0;
  canvas.height = 0;
  triggerBlobDownload(blob, filename);
}

export async function elementToCanvas(
  el: HTMLElement,
  scale = 2,
  backgroundColor: string | null = '#ffffff'
): Promise<HTMLCanvasElement> {
  return html2canvas(el, {
    scale,
    backgroundColor,
    useCORS: true,
    allowTaint: false,
    logging: false,
  });
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality = 0.94
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => {
          if (blob && blob.size > 0) {
            resolve(blob);
            return;
          }
          try {
            const dataUrl = canvas.toDataURL(mime, quality);
            const parts = dataUrl.split(',');
            const bin = atob(parts[1] || '');
            const arr = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
            resolve(new Blob([arr], { type: mime }));
          } catch (e) {
            reject(e);
          }
        },
        mime,
        quality
      );
    } catch (err) {
      reject(err);
    }
  });
}

export async function exportElementToImage(
  el: HTMLElement,
  filename: string,
  format: 'png' | 'jpg',
  scale = 2,
  transparent = false
): Promise<void> {
  const bg = format === 'jpg' ? '#ffffff' : transparent ? null : '#ffffff';
  const canvas = await elementToCanvas(el, scale, bg);
  const blob = await canvasToBlob(canvas, format === 'jpg' ? 'image/jpeg' : 'image/png', 0.95);
  canvas.width = 0;
  canvas.height = 0;
  triggerBlobDownload(blob, filename);
}

export async function exportCanvasesToPdf(
  canvases: HTMLCanvasElement[],
  filename: string,
  widthMm: number,
  heightMm: number
): Promise<void> {
  const orientation = widthMm >= heightMm ? 'landscape' : 'portrait';
  const pdf = new jsPDF({
    orientation,
    unit: 'mm',
    format: [widthMm, heightMm],
    compress: true,
  });
  canvases.forEach((canvas, idx) => {
    if (idx > 0) pdf.addPage([widthMm, heightMm], orientation);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
    pdf.addImage(dataUrl, 'JPEG', 0, 0, widthMm, heightMm, undefined, 'FAST');
  });
  pdf.save(filename);
}

/**
 * Arranges card canvases onto A4 printable sheet PDFs with optional thin crop marks.
 */
export function exportCardsToA4SheetPdf(
  canvases: HTMLCanvasElement[],
  filename: string,
  cardWidthMm: number,
  cardHeightMm: number,
  options: {
    orientation?: 'portrait' | 'landscape';
    marginMm?: number;
    gapMm?: number;
    cropMarks?: boolean;
  } = {}
): void {
  const orientation = options.orientation ?? 'portrait';
  const pageW = orientation === 'portrait' ? 210 : 297;
  const pageH = orientation === 'portrait' ? 297 : 210;
  const margin = options.marginMm ?? 10;
  const gap = options.gapMm ?? 4;
  const cropMarks = options.cropMarks ?? true;

  const usableW = pageW - margin * 2;
  const usableH = pageH - margin * 2;
  const cols = Math.max(1, Math.floor((usableW + gap) / (cardWidthMm + gap)));
  const rows = Math.max(1, Math.floor((usableH + gap) / (cardHeightMm + gap)));
  const perPage = cols * rows;

  const gridW = cols * cardWidthMm + (cols - 1) * gap;
  const gridH = rows * cardHeightMm + (rows - 1) * gap;
  const startX = (pageW - gridW) / 2;
  const startY = (pageH - gridH) / 2;

  const pdf = new jsPDF({ orientation, unit: 'mm', format: 'a4', compress: true });

  canvases.forEach((canvas, i) => {
    const slot = i % perPage;
    if (i > 0 && slot === 0) pdf.addPage('a4', orientation);
    const col = slot % cols;
    const row = Math.floor(slot / cols);
    const x = startX + col * (cardWidthMm + gap);
    const y = startY + row * (cardHeightMm + gap);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
    pdf.addImage(dataUrl, 'JPEG', x, y, cardWidthMm, cardHeightMm, undefined, 'FAST');

    if (cropMarks) {
      pdf.setDrawColor(148, 163, 184);
      pdf.setLineWidth(0.18);
      const m = 2.2;
      // Top-left
      pdf.line(x - m, y, x - 0.5, y);
      pdf.line(x, y - m, x, y - 0.5);
      // Top-right
      pdf.line(x + cardWidthMm + 0.5, y, x + cardWidthMm + m, y);
      pdf.line(x + cardWidthMm, y - m, x + cardWidthMm, y - 0.5);
      // Bottom-left
      pdf.line(x - m, y + cardHeightMm, x - 0.5, y + cardHeightMm);
      pdf.line(x, y + cardHeightMm + 0.5, x, y + cardHeightMm + m);
      // Bottom-right
      pdf.line(x + cardWidthMm + 0.5, y + cardHeightMm, x + cardWidthMm + m, y + cardHeightMm);
      pdf.line(x + cardWidthMm, y + cardHeightMm + 0.5, x + cardWidthMm, y + cardHeightMm + m);
    }
  });

  pdf.save(filename);
}

/**
 * Safe iframe-based print helper (avoids window.open popup blocks inside iframes & mobile).
 */
export function printCanvasImages(
  dataUrls: string[],
  title: string,
  pageSizeCss = 'A4 portrait'
): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    window.print();
    return;
  }

  const pagesHtml = dataUrls
    .map(
      (src) =>
        `<div class="page"><img src="${src}" alt="Print page" /></div>`
    )
    .join('');

  doc.open();
  doc.write(`<!doctype html><html><head><title>${title}</title>
    <style>
      @page { size: ${pageSizeCss}; margin: 0; }
      html, body { margin: 0; padding: 0; background: #fff; }
      .page { page-break-after: always; display: flex; align-items: center; justify-content: center; width: 100%; height: 100vh; overflow: hidden; }
      .page:last-child { page-break-after: auto; }
      img { max-width: 100%; max-height: 100%; object-fit: contain; }
    </style></head><body>${pagesHtml}</body></html>`);
  doc.close();

  const imgs = Array.from(doc.querySelectorAll('img'));
  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      window.print();
    }
    window.setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1500);
  };

  if (imgs.length === 0) {
    triggerPrint();
    return;
  }

  let loaded = 0;
  const done = () => {
    loaded += 1;
    if (loaded >= imgs.length) triggerPrint();
  };
  imgs.forEach((img) => {
    if (img.complete) done();
    else {
      img.onload = done;
      img.onerror = done;
    }
  });
}

/**
 * Reads an image file locally via FileReader and safely downsizes huge photos for smooth mobile editing.
 */
export function readImageFileAsDataUrl(file: File, maxDimension = 1200): Promise<string> {
  if (!file.type.startsWith('image/')) {
    return Promise.reject(new Error('Please select a valid image file (PNG, JPG, WebP, or SVG).'));
  }
  if (file.size > 15 * 1024 * 1024) {
    return Promise.reject(new Error('Image is too large (max 15 MB).'));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      if (file.type === 'image/svg+xml') {
        resolve(rawUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        const largest = Math.max(img.width, img.height);
        if (largest <= maxDimension) {
          resolve(rawUrl);
          return;
        }
        const scale = maxDimension / largest;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const out = c.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.9);
        c.width = 0;
        c.height = 0;
        resolve(out);
      };
      img.onerror = () => resolve(rawUrl);
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * RFC-4180 aware client-side CSV parser supporting quoted fields and CRLF/LF newlines.
 */
export function parseCsvText(text: string, maxRows = 500): { headers: string[]; rows: Record<string, string>[] } {
  const clean = text.replace(/^\uFEFF/, '');
  const matrix: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) matrix.push(row);
      row = [];
      field = '';
      i++;
      if (matrix.length > maxRows + 1) break;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) matrix.push(row);
      row = [];
      field = '';
      if (matrix.length > maxRows + 1) break;
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) matrix.push(row);
  }

  if (matrix.length === 0) return { headers: [], rows: [] };
  const headers = matrix[0].map((h, i) => h || `Column ${i + 1}`);
  const rows = matrix.slice(1, maxRows + 1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = r[i] ?? '';
    });
    return obj;
  });
  return { headers, rows };
}

/**
 * Cryptographically strong random float in [0, 1) using Web Crypto API when available.
 */
export function cryptoRandomFloat(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] / 4294967296; // 2^32
  }
  return Math.random();
}

/**
 * Unbiased cryptographic random integer in [min, max] inclusive.
 */
export function cryptoRandomInt(min: number, max: number): number {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  const range = hi - lo + 1;
  if (range <= 1) return lo;

  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const maxUint = 0x100000000;
    const limit = maxUint - (maxUint % range);
    const arr = new Uint32Array(1);
    let val = 0;
    do {
      crypto.getRandomValues(arr);
      val = arr[0];
    } while (val >= limit);
    return lo + (val % range);
  }
  return lo + Math.floor(Math.random() * range);
}

/**
 * Cryptographic Fisher-Yates shuffle returning a new array.
 */
export function cryptoShuffle<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = cryptoRandomInt(0, i);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Picks an index using cryptographic randomness; equal probability when weighted=false.
 */
export function pickRandomIndex(weights: number[], weighted: boolean): number {
  if (weights.length === 0) return -1;
  if (!weighted) {
    return cryptoRandomInt(0, weights.length - 1);
  }
  const safe = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const total = safe.reduce((s, n) => s + n, 0);
  if (total <= 0) return cryptoRandomInt(0, weights.length - 1);
  let target = cryptoRandomFloat() * total;
  for (let i = 0; i < safe.length; i++) {
    target -= safe[i];
    if (target < 0) return i;
  }
  return safe.length - 1;
}

export function sanitizeFilename(name: string, fallback = 'loveyoutools-export'): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}
