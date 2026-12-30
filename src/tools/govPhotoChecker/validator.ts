import { renderAlignedCanvas } from '../../lib/autoAlignCrop';
import { removePassportBackground } from '../../lib/passportBgRemoval';
import type { GovImageRule, GovKind } from './presets';

export type CheckStatus = 'pass' | 'warn' | 'fail';
export type BgFixMode = 'white' | 'off-white' | 'keep';
export type DocFixMode = 'color-clean' | 'bw-scan' | 'keep';
export type PhotoFitMode = 'contain' | 'cover';
export type OutputImageFormat = 'jpeg' | 'png' | 'webp';

export interface PhotoFramingOptions {
  fitMode: PhotoFitMode;
  zoom: number; // 0.25..6 (relative to contain fit scale)
  offsetX: number; // -250..250 (%)
  offsetY: number; // -250..250 (%)
  rotationDeg?: number; // -25..25 (eye-level straightening)
}

export const DEFAULT_PHOTO_FRAMING: PhotoFramingOptions = {
  fitMode: 'contain',
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  rotationDeg: 0,
};

export interface ValidationCheckItem {
  id: string;
  label: string;
  expected: string;
  actual: string;
  status: CheckStatus;
  tip: string;
}

export interface ValidationReport {
  overallStatus: CheckStatus;
  score: number; // 0..100
  fileKb: number;
  widthPx: number;
  heightPx: number;
  formatLabel: string;
  aspectRatio: number;
  estimatedPrintCm: string;
  checks: ValidationCheckItem[];
  bgBrightness?: number;
  bgUniformity?: number;
  bgSaturation?: number;
  contrastSpread?: number;
}

export const BG_HEX_MAP: Record<Exclude<BgFixMode, 'keep'>, string> = {
  white: '#FFFFFF',
  'off-white': '#F5F5F2',
};

function normalizeFormat(file: File): 'jpeg' | 'png' | 'webp' | 'other' {
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  if (mime === 'image/jpeg' || mime === 'image/jpg' || /\.(jpe?g)$/.test(name)) return 'jpeg';
  if (mime === 'image/png' || /\.png$/.test(name)) return 'png';
  if (mime === 'image/webp' || /\.webp$/.test(name)) return 'webp';
  return 'other';
}

interface ImageVisualStats {
  avgBorderLum: number;
  borderStd: number;
  avgBorderSat: number;
  contrastSpread: number;
  paperLum: number;
}

function analyzeCanvasVisuals(source: HTMLImageElement | HTMLCanvasElement, kind: GovKind): ImageVisualStats {
  const natW = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const natH = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  const sampleW = 96;
  const sampleH = Math.max(24, Math.round((natH / Math.max(1, natW)) * sampleW));
  const c = document.createElement('canvas');
  c.width = sampleW;
  c.height = sampleH;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { avgBorderLum: 245, borderStd: 5, avgBorderSat: 2, contrastSpread: 180, paperLum: 240 };

  ctx.drawImage(source, 0, 0, sampleW, sampleH);
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, sampleW, sampleH).data;
  } catch {
    return { avgBorderLum: 245, borderStd: 5, avgBorderSat: 2, contrastSpread: 180, paperLum: 240 };
  }

  const borderLums: number[] = [];
  const hist = new Uint32Array(256);
  let borderSatSum = 0;
  let minLum = 255;
  let maxLum = 0;

  for (let y = 0; y < sampleH; y++) {
    for (let x = 0; x < sampleW; x++) {
      const i = (y * sampleW + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      hist[Math.min(255, Math.max(0, Math.round(lum)))]++;
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;

      const isBorder =
        kind === 'signature' || kind === 'document'
          ? y < 4 || y >= sampleH - 4 || x < 4 || x >= sampleW - 4
          : y < Math.max(6, Math.round(sampleH * 0.14)) &&
            (x < Math.round(sampleW * 0.24) || x >= Math.round(sampleW * 0.76));

      if (isBorder) {
        borderLums.push(lum);
        borderSatSum += Math.max(r, g, b) - Math.min(r, g, b);
      }
    }
  }

  // 85th percentile estimates paper lightness accurately even for dark-bordered document scans
  const total = sampleW * sampleH;
  let acc = 0;
  let paperLum = 220;
  const p85 = Math.round(total * 0.85);
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= p85) {
      paperLum = v;
      break;
    }
  }

  const count = borderLums.length;
  const avgBorderLum = count > 0 ? borderLums.reduce((s, v) => s + v, 0) / count : 245;
  const variance =
    count > 0 ? borderLums.reduce((s, v) => s + (v - avgBorderLum) ** 2, 0) / count : 0;
  const avgBorderSat = count > 0 ? borderSatSum / count : 0;

  return {
    avgBorderLum: Math.round(avgBorderLum),
    borderStd: Math.round(Math.sqrt(variance)),
    avgBorderSat: Math.round(avgBorderSat),
    contrastSpread: Math.round(maxLum - minLum),
    paperLum,
  };
}

export function validateGovImage(
  file: File,
  img: HTMLImageElement,
  rule: GovImageRule,
  kind: GovKind
): ValidationReport {
  const fileKb = Number((file.size / 1024).toFixed(1));
  const widthPx = img.naturalWidth || 0;
  const heightPx = img.naturalHeight || 0;
  const fmt = normalizeFormat(file);
  const formatLabel = fmt === 'jpeg' ? 'JPG' : fmt === 'other' ? (file.type || 'Unknown') : fmt.toUpperCase();
  const aspectRatio = heightPx > 0 ? widthPx / heightPx : 0;

  const estWcm = (widthPx / 200) * 2.54;
  const estHcm = (heightPx / 200) * 2.54;
  const estimatedPrintCm = `${estWcm.toFixed(1)} × ${estHcm.toFixed(1)} cm @200 DPI`;

  const checks: ValidationCheckItem[] = [];

  // 1. Format check
  const fmtOk = fmt !== 'other' && rule.allowedFormats.includes(fmt);
  checks.push({
    id: 'format',
    label: 'File Format',
    expected: rule.allowedFormats.map((f) => (f === 'jpeg' ? 'JPG/JPEG' : f.toUpperCase())).join(', '),
    actual: formatLabel,
    status: fmtOk ? 'pass' : 'fail',
    tip: fmtOk ? 'Matches portal format requirement.' : 'Use Auto-Fix to convert cleanly to JPG.',
  });

  // 2. File size (KB) check
  const sizeOk = fileKb >= rule.minKb && fileKb <= rule.maxKb;
  const sizeClose = !sizeOk && fileKb >= rule.minKb * 0.85 && fileKb <= rule.maxKb * 1.15;
  checks.push({
    id: 'size',
    label: 'File Size (KB)',
    expected: `${rule.minKb} KB – ${rule.maxKb} KB`,
    actual: `${fileKb.toFixed(1)} KB`,
    status: sizeOk ? 'pass' : sizeClose ? 'warn' : 'fail',
    tip: sizeOk
      ? 'Within allowed KB limit.'
      : fileKb > rule.maxKb
        ? 'File is too heavy. Auto-Fix will compress into range.'
        : 'File is too small. Auto-Fix will boost resolution/quality.',
  });

  // 3. Pixel Dimensions check (orientation-aware for documents)
  const minW = rule.minWidthPx ?? Math.round(rule.recommendedWidthPx * 0.7);
  const maxW = rule.maxWidthPx ?? Math.round(rule.recommendedWidthPx * 4);
  const minH = rule.minHeightPx ?? Math.round(rule.recommendedHeightPx * 0.7);
  const maxH = rule.maxHeightPx ?? Math.round(rule.recommendedHeightPx * 4);
  const dimInRange =
    kind === 'document'
      ? Math.min(widthPx, heightPx) >= Math.min(minW, minH) &&
        Math.max(widthPx, heightPx) <= Math.max(maxW, maxH)
      : widthPx >= minW && widthPx <= maxW && heightPx >= minH && heightPx <= maxH;
  const exactRec =
    Math.abs(widthPx - rule.recommendedWidthPx) <= 12 &&
    Math.abs(heightPx - rule.recommendedHeightPx) <= 12;

  checks.push({
    id: 'dimensions',
    label: 'Pixel Dimensions',
    expected:
      kind === 'document'
        ? `${Math.min(minW, minH)}–${Math.max(maxW, maxH)} px (auto portrait/landscape)`
        : rule.minWidthPx && rule.maxWidthPx
          ? `${minW}–${maxW} × ${minH}–${maxH} px (rec. ${rule.recommendedWidthPx}×${rule.recommendedHeightPx})`
          : `~${rule.recommendedWidthPx} × ${rule.recommendedHeightPx} px`,
    actual: `${widthPx} × ${heightPx} px`,
    status: exactRec || dimInRange ? 'pass' : 'fail',
    tip: exactRec
      ? 'Ideal recommended pixel size.'
      : dimInRange
        ? 'Within accepted pixel bounds.'
        : kind === 'document'
          ? 'Use Auto-Fix to resize smoothly without cropping text.'
          : `Resize to ${rule.recommendedWidthPx} × ${rule.recommendedHeightPx} px via Auto-Fix.`,
  });

  // 4. Aspect ratio check (accept both portrait A4 & landscape ID cards for documents)
  let ratioStatus: CheckStatus = 'pass';
  if (kind === 'document') {
    if (aspectRatio >= 0.52 && aspectRatio <= 1.95) ratioStatus = 'pass';
    else if (aspectRatio >= 0.42 && aspectRatio <= 2.3) ratioStatus = 'warn';
    else ratioStatus = 'fail';
  } else {
    const relDiff = rule.targetAspect > 0 ? Math.abs(aspectRatio - rule.targetAspect) / rule.targetAspect : 0;
    ratioStatus =
      relDiff <= rule.aspectTolerance ? 'pass' : relDiff <= rule.aspectTolerance * 1.6 ? 'warn' : 'fail';
  }
  checks.push({
    id: 'ratio',
    label: 'Aspect Ratio',
    expected: rule.aspectLabel,
    actual: aspectRatio > 0 ? `${aspectRatio.toFixed(2)} : 1` : '—',
    status: ratioStatus,
    tip:
      ratioStatus === 'pass'
        ? kind === 'document'
          ? 'Standard portrait/landscape document proportion.'
          : 'Proportion matches official card/form frame.'
        : ratioStatus === 'warn'
          ? 'Unusual document framing; double-check no edges are cut off.'
          : 'Wrong framing ratio. Use Auto-Fix or re-crop cleanly.',
  });

  // 5. Visual quality check (background cleanliness / signature contrast / document clarity)
  const visuals = analyzeCanvasVisuals(img, kind);
  if (kind === 'photo') {
    const isNeutralWhite =
      visuals.avgBorderLum >= 210 && visuals.borderStd <= 28 && visuals.avgBorderSat <= 28;
    const isAlmostWhite =
      !isNeutralWhite &&
      visuals.avgBorderLum >= 175 &&
      visuals.borderStd <= 48 &&
      visuals.avgBorderSat <= 45;

    let actualLabel = `White/Off-White (${visuals.avgBorderLum}/255)`;
    if (!isNeutralWhite) {
      if (visuals.avgBorderSat > 45) {
        actualLabel = `Colored BG (Sat ${visuals.avgBorderSat}, Lum ${visuals.avgBorderLum})`;
      } else if (visuals.avgBorderLum >= 175) {
        actualLabel = `Uneven/Off-Grey (${visuals.avgBorderLum}/255)`;
      } else {
        actualLabel = `Dark/Busy (${visuals.avgBorderLum}/255)`;
      }
    }

    checks.push({
      id: 'background',
      label: 'Background Cleanliness',
      expected: rule.bgHint,
      actual: actualLabel,
      status: isNeutralWhite ? 'pass' : isAlmostWhite ? 'warn' : 'fail',
      tip: isNeutralWhite
        ? 'Clean plain white / off-white background.'
        : 'Click Auto-Fix to automatically replace the background with plain white or off-white.',
    });
  } else if (kind === 'signature') {
    const sigOk =
      visuals.avgBorderLum >= 215 &&
      visuals.borderStd <= 30 &&
      visuals.contrastSpread >= 120;
    const sigWarn =
      !sigOk && visuals.avgBorderLum >= 165 && visuals.contrastSpread >= 80;
    checks.push({
      id: 'contrast',
      label: 'Ink & Paper Contrast',
      expected: rule.bgHint,
      actual: `Paper ${visuals.avgBorderLum}/255 · Contrast ${visuals.contrastSpread}`,
      status: sigOk ? 'pass' : sigWarn ? 'warn' : 'fail',
      tip: sigOk
        ? 'Clean dark signature on crisp white paper.'
        : 'Low contrast or dim/tinted paper detected. Auto-Fix whitens paper and sharpens ink.',
    });
  } else {
    const docOk = visuals.paperLum >= 195 && visuals.contrastSpread >= 115;
    const docWarn = !docOk && visuals.paperLum >= 150 && visuals.contrastSpread >= 75;
    checks.push({
      id: 'readability',
      label: 'Document Clarity & Readability',
      expected: rule.bgHint,
      actual: `Paper ${visuals.paperLum}/255 · Contrast ${visuals.contrastSpread}`,
      status: docOk ? 'pass' : docWarn ? 'warn' : 'fail',
      tip: docOk
        ? 'Bright paper and crisp readable text/seals.'
        : 'Dim or shadowy scan detected. Auto-Fix brightens paper while keeping colors clear.',
    });
  }

  const passCount = checks.filter((c) => c.status === 'pass').length;
  const warnCount = checks.filter((c) => c.status === 'warn').length;
  const failCount = checks.filter((c) => c.status === 'fail').length;
  const score = Math.round(((passCount * 1 + warnCount * 0.6) / checks.length) * 100);
  const overallStatus: CheckStatus = failCount > 0 ? 'fail' : warnCount > 0 ? 'warn' : 'pass';

  return {
    overallStatus,
    score,
    fileKb,
    widthPx,
    heightPx,
    formatLabel,
    aspectRatio,
    estimatedPrintCm,
    checks,
    bgBrightness: visuals.avgBorderLum,
    bgUniformity: visuals.borderStd,
    bgSaturation: visuals.avgBorderSat,
    contrastSpread: visuals.contrastSpread,
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [255, 255, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function canvasToFormatBlob(
  canvas: HTMLCanvasElement,
  format: OutputImageFormat,
  quality: number
): Promise<Blob> {
  const mime = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error(`Failed to encode ${format.toUpperCase()}`));
      },
      mime,
      format === 'png' ? undefined : quality
    );
  });
}

function loadBlobAsImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const el = new Image();
    el.onload = () => {
      URL.revokeObjectURL(url);
      resolve(el);
    };
    el.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to decode processed image'));
    };
    el.src = url;
  });
}

/**
 * Pure pixel-level cleanup for signature photos:
 * estimates paper luminance (80th percentile), flattens shadowed/tinted paper cleanly to pure white,
 * and boosts pen ink strokes smoothly to sharp dark contrast.
 */
function cleanSignatureCanvas(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const total = w * h;

  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const lum = Math.min(255, Math.max(0, Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])));
    hist[lum]++;
  }

  let acc = 0;
  let paperLum = 220;
  let inkLum = 40;
  const p5Target = Math.max(1, Math.round(total * 0.03));
  const p80Target = Math.round(total * 0.78);
  let foundP5 = false;

  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (!foundP5 && acc >= p5Target) {
      inkLum = v;
      foundP5 = true;
    }
    if (acc >= p80Target) {
      paperLum = v;
      break;
    }
  }

  // White point sits comfortably below dim paper so shadows snap to spotless white
  const whitePoint = Math.max(105, Math.min(242, paperLum * 0.86));
  // Black point darkens pen strokes crisply without harsh aliasing
  const blackPoint = Math.max(0, Math.min(whitePoint - 28, inkLum + (whitePoint - inkLum) * 0.22));
  const span = Math.max(1, whitePoint - blackPoint);

  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    let norm = (lum - blackPoint) / span;
    if (norm >= 1) {
      d[i] = 255;
      d[i + 1] = 255;
      d[i + 2] = 255;
      d[i + 3] = 255;
    } else if (norm <= 0) {
      d[i] = 12;
      d[i + 1] = 12;
      d[i + 2] = 12;
      d[i + 3] = 255;
    } else {
      // Gentle S-curve keeps antialiasing smooth and ink bold
      norm = Math.pow(norm, 1.25);
      const out = Math.round(12 + norm * 243);
      d[i] = out;
      d[i + 1] = out;
      d[i + 2] = out;
      d[i + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Color-preserving document enhancement:
 * lifts dim/shadowy white paper toward crisp white while preserving natural color of stamps, seals, and ID photos.
 */
function enhanceDocumentColorCanvas(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const total = w * h;

  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const lum = Math.min(255, Math.max(0, Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])));
    hist[lum]++;
  }

  let acc = 0;
  let paperLum = 225;
  let darkLum = 30;
  const p3 = Math.max(1, Math.round(total * 0.03));
  const p85 = Math.round(total * 0.85);
  let foundDark = false;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (!foundDark && acc >= p3) {
      darkLum = v;
      foundDark = true;
    }
    if (acc >= p85) {
      paperLum = v;
      break;
    }
  }

  const whitePoint = Math.max(135, Math.min(248, paperLum * 0.94));
  const blackPoint = Math.max(0, Math.min(whitePoint - 60, darkLum * 0.65));
  const span = Math.max(1, whitePoint - blackPoint);

  for (let i = 0; i < d.length; i += 4) {
    const r = Math.min(255, Math.max(0, ((d[i] - blackPoint) / span) * 255));
    const g = Math.min(255, Math.max(0, ((d[i + 1] - blackPoint) / span) * 255));
    const b = Math.min(255, Math.max(0, ((d[i + 2] - blackPoint) / span) * 255));
    d[i] = Math.round(r);
    d[i + 1] = Math.round(g);
    d[i + 2] = Math.round(b);
    d[i + 3] = 255;
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Safety-net edge cleanup for photo canvases:
 * only runs if border pixels are still visibly colored/dark after AI background replacement.
 * Uses border-seeded flood-fill against sampled backdrop color clusters so subject pixels remain safe.
 */
function ensureBorderCleanOnPhotoCanvas(canvas: HTMLCanvasElement, targetHex: string): void {
  const stats = analyzeCanvasVisuals(canvas, 'photo');
  if (stats.avgBorderLum >= 220 && stats.borderStd <= 22 && stats.avgBorderSat <= 20) {
    return;
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const [tr, tg, tb] = hexToRgb(targetHex);

  // Sample border reference colors along the top & upper side strips
  const refs: Array<[number, number, number]> = [];
  const stepX = Math.max(1, Math.floor(w / 24));
  const stepY = Math.max(1, Math.floor(h / 24));

  for (let x = 0; x < w; x += stepX) {
    const iTop = x * 4;
    refs.push([d[iTop], d[iTop + 1], d[iTop + 2]]);
  }
  for (let y = 0; y < Math.floor(h * 0.65); y += stepY) {
    const iLeft = y * w * 4;
    const iRight = (y * w + (w - 1)) * 4;
    refs.push([d[iLeft], d[iLeft + 1], d[iLeft + 2]]);
    refs.push([d[iRight], d[iRight + 1], d[iRight + 2]]);
  }

  // Filter out very rare outliers by computing median-ish representative RGB
  const meanR = refs.reduce((s, c) => s + c[0], 0) / Math.max(1, refs.length);
  const meanG = refs.reduce((s, c) => s + c[1], 0) / Math.max(1, refs.length);
  const meanB = refs.reduce((s, c) => s + c[2], 0) / Math.max(1, refs.length);

  const distSq = (r: number, g: number, b: number, rr: number, rg: number, rb: number) =>
    (r - rr) * (r - rr) + (g - rg) * (g - rg) + (b - rb) * (b - rb);

  const colorTolSq = 58 * 58;
  const softTolSq = 76 * 76;

  // Never flood-fill into the central face/chest core region
  const coreLeft = Math.round(w * 0.28);
  const coreRight = Math.round(w * 0.72);
  const coreTop = Math.round(h * 0.22);
  const coreBottom = Math.round(h * 0.96);

  const visited = new Uint8Array(w * h);
  const alphaMask = new Float32Array(w * h); // 1 = keep original, 0 = replace with targetHex
  alphaMask.fill(1);

  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const tryPush = (px: number, py: number) => {
    if (px < 0 || py < 0 || px >= w || py >= h) return;
    const idx = py * w + px;
    if (visited[idx]) return;
    visited[idx] = 1;
    if (px > coreLeft && px < coreRight && py > coreTop && py < coreBottom) return;
    const i = idx * 4;
    const dSq = distSq(d[i], d[i + 1], d[i + 2], meanR, meanG, meanB);
    if (dSq <= softTolSq) {
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    tryPush(x, 0);
    if (x < coreLeft || x > coreRight) tryPush(x, 1);
  }
  for (let y = 0; y < Math.floor(h * 0.78); y++) {
    tryPush(0, y);
    tryPush(w - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const px = idx % w;
    const py = (idx / w) | 0;
    const i = idx * 4;
    const dSq = distSq(d[i], d[i + 1], d[i + 2], meanR, meanG, meanB);

    if (dSq <= colorTolSq) {
      alphaMask[idx] = 0;
    } else {
      const t = (Math.sqrt(dSq) - 58) / (76 - 58);
      alphaMask[idx] = Math.min(1, Math.max(0, t));
    }

    if (dSq <= colorTolSq) {
      tryPush(px + 1, py);
      tryPush(px - 1, py);
      tryPush(px, py + 1);
      tryPush(px, py - 1);
    }
  }

  // Lightly blend matte onto target background color
  for (let idx = 0; idx < w * h; idx++) {
    const keep = alphaMask[idx];
    if (keep >= 0.999) continue;
    const i = idx * 4;
    const bgW = 1 - keep;
    d[i] = Math.round(d[i] * keep + tr * bgW);
    d[i + 1] = Math.round(d[i + 1] * keep + tg * bgW);
    d[i + 2] = Math.round(d[i + 2] * keep + tb * bgW);
    d[i + 3] = 255;
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Draws source onto target canvas using the exact framing math shared between
 * the live preview canvas and exported file.
 * Defaults to `contain` for photos so the full head, hair, and shoulders are never cropped off.
 */
export function renderFramedImageToCanvas(
  c: HTMLCanvasElement,
  source: HTMLImageElement | HTMLCanvasElement,
  targetW: number,
  targetH: number,
  kind: GovKind,
  bgHex: string,
  framing?: PhotoFramingOptions
): void {
  if (c.width !== targetW) c.width = targetW;
  if (c.height !== targetH) c.height = targetH;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const natW = (source instanceof HTMLImageElement ? source.naturalWidth : source.width) || 1;
  const natH = (source instanceof HTMLImageElement ? source.naturalHeight : source.height) || 1;

  if (kind === 'photo') {
    const f = framing ?? DEFAULT_PHOTO_FRAMING;
    const zoom = Math.max(0.25, Math.min(6, f.zoom || 1));
    const baseScale =
      f.fitMode === 'cover'
        ? Math.max(targetW / natW, targetH / natH)
        : Math.min(targetW / natW, targetH / natH);
    const scale = baseScale * zoom;
    const dw = natW * scale;
    const dh = natH * scale;

    // Default top-anchored in cover mode so head/hair is never sliced off
    const baseDx = (targetW - dw) / 2;
    const baseDy = f.fitMode === 'cover' ? 0 : (targetH - dh) / 2;
    const dx = baseDx + (f.offsetX / 100) * targetW;
    const dy = baseDy + (f.offsetY / 100) * targetH;

    ctx.drawImage(source, dx, dy, dw, dh);
  } else if (kind === 'signature') {
    const padX = targetW * 0.05;
    const padY = targetH * 0.08;
    const availW = targetW - padX * 2;
    const availH = targetH - padY * 2;
    const scale = Math.min(availW / natW, availH / natH);
    const dw = natW * scale;
    const dh = natH * scale;
    ctx.drawImage(source, (targetW - dw) / 2, (targetH - dh) / 2, dw, dh);
  } else {
    // Document: preserve entire image without cropping any seals or text
    const scale = Math.min(targetW / natW, targetH / natH);
    const dw = natW * scale;
    const dh = natH * scale;
    ctx.drawImage(source, (targetW - dw) / 2, (targetH - dh) / 2, dw, dh);
  }
}

function drawCroppedToCanvas(
  source: HTMLImageElement | HTMLCanvasElement,
  targetW: number,
  targetH: number,
  kind: GovKind,
  bgHex: string,
  framing?: PhotoFramingOptions
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  renderFramedImageToCanvas(c, source, targetW, targetH, kind, bgHex, framing);
  if (kind === 'signature') {
    cleanSignatureCanvas(c);
  }
  return c;
}

function computeDocumentBaseSize(
  img: HTMLImageElement,
  rule: GovImageRule
): { width: number; height: number } {
  const natW = Math.max(1, img.naturalWidth || rule.recommendedWidthPx);
  const natH = Math.max(1, img.naturalHeight || rule.recommendedHeightPx);
  const maxLong = Math.max(rule.maxWidthPx ?? 2400, rule.maxHeightPx ?? 2400);
  const minShort = Math.min(rule.minWidthPx ?? 500, rule.minHeightPx ?? 500);
  const targetLong = Math.min(maxLong, Math.max(rule.recommendedWidthPx, rule.recommendedHeightPx));

  const longSide = Math.max(natW, natH);
  const shortSide = Math.min(natW, natH);
  let scale = targetLong / longSide;
  if (shortSide * scale < minShort) {
    scale = minShort / shortSide;
  }
  return {
    width: Math.max(1, Math.round(natW * scale)),
    height: Math.max(1, Math.round(natH * scale)),
  };
}

/**
 * Prepares a single high-resolution master canvas for Auto-Fix:
 * - Photo: replaces non-white/uneven background using fast MODNet + MediaPipe cutout pipeline (+ border cleanup fallback).
 * - Signature: applies adaptive pixel-level paper whitening and ink contrast boost.
 * - Document: preserves full orientation/aspect ratio (no cropping) with optional color-preserving enhancement or B&W scan.
 */
async function buildMasterSourceCanvas(
  img: HTMLImageElement,
  rule: GovImageRule,
  kind: GovKind,
  bgFixMode: BgFixMode,
  docFixMode: DocFixMode,
  framing?: PhotoFramingOptions,
  onStatus?: (msg: string) => void
): Promise<{ canvas: HTMLCanvasElement; bgReplaced: boolean; targetHex: string }> {
  const targetHex = bgFixMode === 'off-white' ? BG_HEX_MAP['off-white'] : BG_HEX_MAP.white;

  if (kind === 'document') {
    const { width: docW, height: docH } = computeDocumentBaseSize(img, rule);
    const docCanvas = drawCroppedToCanvas(img, docW, docH, 'document', '#FFFFFF');
    if (docFixMode === 'bw-scan') {
      onStatus?.('Converting to crisp B&W scan...');
      cleanSignatureCanvas(docCanvas);
      return { canvas: docCanvas, bgReplaced: true, targetHex: '#FFFFFF' };
    }
    if (docFixMode === 'color-clean') {
      onStatus?.('Brightening document paper & text...');
      enhanceDocumentColorCanvas(docCanvas);
      return { canvas: docCanvas, bgReplaced: true, targetHex: '#FFFFFF' };
    }
    return { canvas: docCanvas, bgReplaced: false, targetHex: '#FFFFFF' };
  }

  // Build master dimensions at high resolution matching recommended aspect ratio (capped safely)
  const maxAllowedW = Math.max(rule.recommendedWidthPx, rule.maxWidthPx ?? Math.max(rule.recommendedWidthPx * 3, 1200));
  const maxAllowedH = Math.max(rule.recommendedHeightPx, rule.maxHeightPx ?? Math.max(rule.recommendedHeightPx * 3, 1200));
  const masterScale = Math.min(
    Math.min(maxAllowedW / Math.max(1, rule.recommendedWidthPx), maxAllowedH / Math.max(1, rule.recommendedHeightPx)),
    Math.max(1, 1000 / Math.max(rule.recommendedWidthPx, rule.recommendedHeightPx))
  );
  const masterW = Math.max(rule.recommendedWidthPx, Math.round(rule.recommendedWidthPx * Math.max(1, masterScale)));
  const masterH = Math.max(rule.recommendedHeightPx, Math.round(rule.recommendedHeightPx * Math.max(1, masterScale)));

  const photoSource: HTMLImageElement | HTMLCanvasElement =
    kind === 'photo' && Math.abs(framing?.rotationDeg ?? 0) >= 0.15
      ? renderAlignedCanvas(img, framing?.rotationDeg ?? 0)
      : img;

  const baseCanvas = drawCroppedToCanvas(photoSource, masterW, masterH, kind, targetHex, framing);

  if (kind === 'signature') {
    onStatus?.('Whitening paper & sharpening ink...');
    return { canvas: baseCanvas, bgReplaced: true, targetHex };
  }

  if (bgFixMode === 'keep') {
    return { canvas: baseCanvas, bgReplaced: false, targetHex };
  }

  const beforeStats = analyzeCanvasVisuals(baseCanvas, 'photo');
  const alreadySpotless =
    beforeStats.avgBorderLum >= 232 && beforeStats.borderStd <= 14 && beforeStats.avgBorderSat <= 14;

  if (alreadySpotless) {
    return { canvas: baseCanvas, bgReplaced: false, targetHex };
  }

  let bgReplaced = false;
  let workingCanvas = baseCanvas;

  try {
    onStatus?.(
      bgFixMode === 'off-white'
        ? 'Applying plain off-white background...'
        : 'Applying plain white background...'
    );
    const bgBlob = await removePassportBackground(
      baseCanvas,
      onStatus,
      true,
      false,
      {
        isolateMainSubject: true,
        objectStrictness: 88,
        severTouchingObjects: true,
        removeBackgroundNoise: true,
        decontaminateHalos: true,
        backgroundColor: targetHex,
      }
    );
    const cleanedImg = await loadBlobAsImage(bgBlob);
    // Draw 1:1 onto target canvas — NEVER double-crop after background removal!
    const nextCanvas = document.createElement('canvas');
    nextCanvas.width = masterW;
    nextCanvas.height = masterH;
    const nCtx = nextCanvas.getContext('2d', { willReadFrequently: true });
    if (nCtx) {
      nCtx.fillStyle = targetHex;
      nCtx.fillRect(0, 0, masterW, masterH);
      nCtx.imageSmoothingEnabled = true;
      nCtx.imageSmoothingQuality = 'high';
      nCtx.drawImage(cleanedImg, 0, 0, masterW, masterH);
      workingCanvas = nextCanvas;
    }
    bgReplaced = true;
  } catch {
    onStatus?.('Cleaning background edges...');
  }

  ensureBorderCleanOnPhotoCanvas(workingCanvas, targetHex);
  const afterStats = analyzeCanvasVisuals(workingCanvas, 'photo');
  if (afterStats.avgBorderLum > beforeStats.avgBorderLum + 8 || afterStats.avgBorderSat < beforeStats.avgBorderSat - 8) {
    bgReplaced = true;
  }

  return { canvas: workingCanvas, bgReplaced, targetHex };
}

export async function autoFixGovImage(
  img: HTMLImageElement,
  rule: GovImageRule,
  kind: GovKind,
  presetSlug: string,
  options?: {
    bgFixMode?: BgFixMode;
    docFixMode?: DocFixMode;
    framing?: PhotoFramingOptions;
    lockExactPixels?: boolean;
    outputFormat?: OutputImageFormat;
    onStatus?: (status: string) => void;
  }
): Promise<{
  blob: Blob;
  file: File;
  width: number;
  height: number;
  kb: number;
  quality: number;
  bgReplaced: boolean;
  format: OutputImageFormat;
}> {
  const bgFixMode: BgFixMode = options?.bgFixMode ?? 'white';
  const docFixMode: DocFixMode = options?.docFixMode ?? 'color-clean';
  const framing = options?.framing ?? DEFAULT_PHOTO_FRAMING;
  const lockExactPixels = Boolean(options?.lockExactPixels);
  const outputFormat: OutputImageFormat = options?.outputFormat ?? 'jpeg';
  const mime =
    outputFormat === 'png' ? 'image/png' : outputFormat === 'webp' ? 'image/webp' : 'image/jpeg';
  const ext = outputFormat === 'jpeg' ? 'jpg' : outputFormat;
  const onStatus = options?.onStatus;

  const { canvas: masterCanvas, bgReplaced, targetHex } = await buildMasterSourceCanvas(
    img,
    rule,
    kind,
    bgFixMode,
    docFixMode,
    framing,
    onStatus
  );

  onStatus?.('Optimizing dimensions & KB size...');

  const minBytes = rule.minKb * 1024;
  const maxBytes = rule.maxKb * 1024;

  const docSize = kind === 'document' && !lockExactPixels ? computeDocumentBaseSize(img, rule) : null;
  const baseW = docSize ? docSize.width : Math.max(40, Math.round(rule.recommendedWidthPx));
  const baseH = docSize ? docSize.height : Math.max(40, Math.round(rule.recommendedHeightPx));
  const minW = lockExactPixels
    ? baseW
    : kind === 'document'
      ? Math.min(rule.minWidthPx ?? 400, rule.minHeightPx ?? 400)
      : (rule.minWidthPx ?? Math.round(baseW * 0.7));
  const minH = lockExactPixels ? baseH : kind === 'document' ? minW : (rule.minHeightPx ?? Math.round(baseH * 0.7));
  const maxW = lockExactPixels
    ? baseW
    : kind === 'document'
      ? Math.max(rule.maxWidthPx ?? 2400, rule.maxHeightPx ?? 2400)
      : (rule.maxWidthPx ?? Math.round(baseW * 4));
  const maxH = lockExactPixels ? baseH : kind === 'document' ? maxW : (rule.maxHeightPx ?? Math.round(baseH * 4));
  const maxUniformScale = lockExactPixels
    ? 1
    : Math.max(1, Math.min(maxW / Math.max(1, baseW), maxH / Math.max(1, baseH)));

  const uniqueScales: number[] = [];
  if (lockExactPixels) {
    uniqueScales.push(1);
  } else {
    const rawFactors =
      kind === 'document'
        ? [1, 0.85, 0.72, 1.2, 1.45, maxUniformScale]
        : [1, 1.25, 1.55, 1.9, 2.35, 2.9, maxUniformScale];
    for (const f of rawFactors) {
      const clamped = Math.max(0.5, Math.min(maxUniformScale, f));
      if (!uniqueScales.some((s) => Math.abs(s - clamped) < 0.05)) {
        uniqueScales.push(clamped);
      }
    }
  }

  let bestBlob: Blob | null = null;
  let bestW = baseW;
  let bestH = baseH;
  let bestQ = outputFormat === 'png' ? 1 : 0.92;

  for (const factor of uniqueScales) {
    const tw = Math.max(minW, Math.min(maxW, Math.round(baseW * factor)));
    const th = Math.max(minH, Math.min(maxH, Math.round(baseH * factor)));

    const stepCanvas = document.createElement('canvas');
    stepCanvas.width = tw;
    stepCanvas.height = th;
    const sctx = stepCanvas.getContext('2d');
    if (sctx) {
      sctx.fillStyle = targetHex;
      sctx.fillRect(0, 0, tw, th);
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';
      sctx.drawImage(masterCanvas, 0, 0, tw, th);
    }

    if (outputFormat === 'png') {
      const pngBlob = await canvasToFormatBlob(stepCanvas, 'png', 1);
      bestBlob = pngBlob;
      bestW = tw;
      bestH = th;
      bestQ = 1;
      if (pngBlob.size <= maxBytes || lockExactPixels) break;
      continue;
    }

    const highBlob = await canvasToFormatBlob(stepCanvas, outputFormat, 0.96);
    if (highBlob.size >= minBytes && highBlob.size <= maxBytes) {
      bestBlob = highBlob;
      bestW = tw;
      bestH = th;
      bestQ = 0.96;
      break;
    }

    if (highBlob.size < minBytes) {
      const ultraBlob = await canvasToFormatBlob(stepCanvas, outputFormat, 0.99);
      if (ultraBlob.size >= minBytes && ultraBlob.size <= maxBytes) {
        bestBlob = ultraBlob;
        bestW = tw;
        bestH = th;
        bestQ = 0.99;
        break;
      }
      if (!bestBlob || ultraBlob.size > bestBlob.size) {
        bestBlob = ultraBlob.size <= maxBytes ? ultraBlob : highBlob;
        bestW = tw;
        bestH = th;
        bestQ = ultraBlob.size <= maxBytes ? 0.99 : 0.96;
      }
      continue;
    }

    let lo = 0.16;
    let hi = 0.95;
    let hit: Blob | null = null;
    let hitQ = 0.7;

    for (let iter = 0; iter < 8; iter++) {
      const mid = (lo + hi) / 2;
      const b = await canvasToFormatBlob(stepCanvas, outputFormat, mid);
      if (b.size <= maxBytes) {
        hit = b;
        hitQ = mid;
        lo = mid;
      } else {
        hi = mid;
      }
    }

    bestBlob = hit ?? (await canvasToFormatBlob(stepCanvas, outputFormat, 0.16));
    bestW = tw;
    bestH = th;
    bestQ = hitQ;
    if (bestBlob.size >= minBytes && bestBlob.size <= maxBytes) {
      break;
    }
    if (bestBlob.size <= maxBytes && (kind !== 'document' || lockExactPixels)) {
      break;
    }
  }

  const finalBlob = bestBlob ?? (await canvasToFormatBlob(masterCanvas, outputFormat, 0.85));
  const filename = `${presetSlug}-${kind}-${bestW}x${bestH}.${ext}`;
  const file = new File([finalBlob], filename, { type: mime });
  return {
    blob: finalBlob,
    file,
    width: bestW,
    height: bestH,
    kb: Number((finalBlob.size / 1024).toFixed(1)),
    quality: Math.round(bestQ * 100),
    bgReplaced,
    format: outputFormat,
  };
}
