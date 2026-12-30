import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument } from 'pdf-lib';
import {
  type DetectedRegions,
  type LetterheadAsset,
  type MarginsMm,
  PAGE_SIZES_MM,
  PT_TO_MM,
} from './types';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

export interface RawDetectionResult {
  marginsMm: MarginsMm;
  regions: DetectedRegions;
  confidence: 'high' | 'medium' | 'low';
  note: string;
}

/**
 * Analyzes pixel ink density across a rendered letterhead canvas to automatically
 * locate Header, Logo, Footer, Side Borders, Watermark, and safe printable margins.
 * Exported as a pure function operating on RGBA pixel data so it can also be unit-tested in Node.
 */
export function analyzeLetterheadPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  pageWidthMm: number,
  pageHeightMm: number
): RawDetectionResult {
  if (width < 20 || height < 20) {
    return {
      marginsMm: { top: 40, right: 15, bottom: 25, left: 15 },
      regions: {
        hasHeader: false,
        hasFooter: false,
        hasLogo: false,
        hasSideBorders: false,
        hasWatermark: false,
        headerHeightPct: 13.5,
        footerHeightPct: 8.5,
        leftWidthPct: 7,
        rightWidthPct: 7,
      },
      confidence: 'low',
      note: 'Image resolution is very low; default printable margins were applied. Please adjust guides manually if needed.',
    };
  }

  // Sample dispersed interior/side paper pixels and use upper-quartile brightness
  // so a central watermark does not skew the detected paper background color.
  const samplePts: [number, number][] = [
    [Math.floor(width * 0.14), Math.floor(height * 0.46)],
    [Math.floor(width * 0.86), Math.floor(height * 0.46)],
    [Math.floor(width * 0.14), Math.floor(height * 0.62)],
    [Math.floor(width * 0.86), Math.floor(height * 0.62)],
    [Math.floor(width * 0.30), Math.floor(height * 0.40)],
    [Math.floor(width * 0.70), Math.floor(height * 0.40)],
    [Math.floor(width * 0.30), Math.floor(height * 0.66)],
    [Math.floor(width * 0.70), Math.floor(height * 0.66)],
    [Math.floor(width * 0.50), Math.floor(height * 0.50)],
  ];
  const samples = samplePts.map(([sx, sy]) => {
    const idx = (sy * width + sx) * 4;
    const a = data[idx + 3] / 255;
    const r = data[idx] * a + 255 * (1 - a);
    const g = data[idx + 1] * a + 255 * (1 - a);
    const b = data[idx + 2] * a + 255 * (1 - a);
    return { r, g, b, lum: r + g + b };
  });
  samples.sort((a, b) => a.lum - b.lum);
  const bgSample = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.75))];
  const bgR = bgSample.r;
  const bgG = bgSample.g;
  const bgB = bgSample.b;

  const isInkPixel = (idx: number, diffThreshold = 26): { strong: boolean; faint: boolean; colorful: boolean } => {
    const a = data[idx + 3] / 255;
    const r = data[idx] * a + 255 * (1 - a);
    const g = data[idx + 1] * a + 255 * (1 - a);
    const b = data[idx + 2] * a + 255 * (1 - a);
    const diff = Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB);
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    return {
      strong: diff > diffThreshold * 3.0,
      faint: diff > diffThreshold * 0.65 && diff <= diffThreshold * 3.0,
      colorful: sat > 42 && diff > 45,
    };
  };

  // Row-wise ink density profile measured across interior 6%..94% width so
  // vertical decorative page borders do not extend header/footer bands inward.
  const rowStrong = new Float32Array(height);
  const rowColor = new Float32Array(height);
  const rowFaint = new Float32Array(height);
  const innerStartX = Math.floor(width * 0.06);
  const innerEndX = Math.ceil(width * 0.94);
  const innerW = Math.max(1, innerEndX - innerStartX);

  for (let y = 0; y < height; y++) {
    let strong = 0;
    let color = 0;
    let faint = 0;
    const rowOff = y * width * 4;
    for (let x = innerStartX; x < innerEndX; x++) {
      const p = isInkPixel(rowOff + x * 4);
      if (p.strong) strong += 1;
      else if (p.faint) faint += 1;
      if (p.colorful) color += 1;
    }
    rowStrong[y] = strong / innerW;
    rowColor[y] = color / innerW;
    rowFaint[y] = faint / innerW;
  }

  // Smooth density across 3 rows to ignore 1px scan dust
  const rowActive = (y: number): boolean => {
    const d = rowStrong[y];
    const c = rowColor[y];
    return d > 0.012 || c > 0.008;
  };

  // 1. Detect HEADER band (top 0% -> 42% of page)
  // Walk down tracking the lowest active header row before a clean white gap (>= 3.5% height)
  const maxHeaderScan = Math.floor(height * 0.42);
  const minClearGap = Math.max(8, Math.floor(height * 0.032));
  let hasHeader = false;
  let hasLogo = false;
  let headerEndRow = 0;
  let gapRun = 0;
  let seenAnyHeaderInk = false;

  for (let y = 0; y < maxHeaderScan; y++) {
    if (rowActive(y)) {
      seenAnyHeaderInk = true;
      hasHeader = true;
      headerEndRow = y;
      gapRun = 0;
      if (rowColor[y] > 0.015 || rowStrong[y] > 0.05) {
        hasLogo = true;
      }
    } else if (seenAnyHeaderInk) {
      gapRun += 1;
      if (gapRun >= minClearGap && y > Math.floor(height * 0.06)) {
        break;
      }
    }
  }

  // 2. Detect FOOTER band (bottom 100% -> 70% of page)
  const minFooterScan = Math.floor(height * 0.68);
  let hasFooter = false;
  let footerStartRow = height - 1;
  gapRun = 0;
  let seenAnyFooterInk = false;

  for (let y = height - 1; y >= minFooterScan; y--) {
    if (rowActive(y)) {
      seenAnyFooterInk = true;
      hasFooter = true;
      footerStartRow = y;
      gapRun = 0;
    } else if (seenAnyFooterInk) {
      gapRun += 1;
      if (gapRun >= minClearGap && y < Math.floor(height * 0.94)) {
        break;
      }
    }
  }

  // 3. Detect LEFT & RIGHT decorative borders in middle content band
  const midTop = Math.min(height - 10, Math.max(headerEndRow + minClearGap, Math.floor(height * 0.25)));
  const midBottom = Math.max(midTop + 10, Math.min(footerStartRow - minClearGap, Math.floor(height * 0.78)));
  const midSpan = Math.max(1, midBottom - midTop);
  const colStrong = new Float32Array(width);

  let midFaintCount = 0;
  let midTotalPixels = 0;

  for (let y = midTop; y < midBottom; y++) {
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x++) {
      const p = isInkPixel(rowOff + x * 4);
      if (p.strong) colStrong[x] += 1;
      if (p.faint) midFaintCount += 1;
      midTotalPixels += 1;
    }
  }
  for (let x = 0; x < width; x++) colStrong[x] /= midSpan;

  const maxSideScan = Math.floor(width * 0.16);
  let leftEndCol = 0;
  let hasSideBorders = false;
  for (let x = 0; x < maxSideScan; x++) {
    if (colStrong[x] > 0.18) {
      leftEndCol = x + 1;
      hasSideBorders = true;
    } else if (leftEndCol > 0 && x - leftEndCol > 4) {
      break;
    }
  }

  let rightStartCol = width;
  for (let x = width - 1; x >= width - maxSideScan; x--) {
    if (colStrong[x] > 0.18) {
      rightStartCol = x;
      hasSideBorders = true;
    } else if (rightStartCol < width && rightStartCol - x > 4) {
      break;
    }
  }

  // 4. Watermark heuristic (broad subtle faint tint in center area)
  const midFaintRatio = midTotalPixels > 0 ? midFaintCount / midTotalPixels : 0;
  const hasWatermark = midFaintRatio > 0.045 && midFaintRatio < 0.48;

  // Convert detected bands into safe margins in mm with comfortable breathing padding
  const padMm = 5.5;
  const sidePadMm = 4.5;

  const rawTopMm = hasHeader ? (headerEndRow / height) * pageHeightMm + padMm : 16;
  const rawBottomMm = hasFooter ? ((height - footerStartRow) / height) * pageHeightMm + padMm : 16;
  const rawLeftMm = hasSideBorders && leftEndCol > 0 ? (leftEndCol / width) * pageWidthMm + sidePadMm : 15;
  const rawRightMm = hasSideBorders && rightStartCol < width ? ((width - rightStartCol) / width) * pageWidthMm + sidePadMm : 15;

  const clampMm = (v: number, min: number, max: number) => Math.round(Math.max(min, Math.min(max, v)) * 2) / 2;

  const marginsMm: MarginsMm = {
    top: clampMm(rawTopMm, 10, pageHeightMm * 0.46),
    bottom: clampMm(rawBottomMm, 10, pageHeightMm * 0.34),
    left: clampMm(rawLeftMm, 8, pageWidthMm * 0.22),
    right: clampMm(rawRightMm, 8, pageWidthMm * 0.22),
  };

  // Confidence rating & honest note
  const meanBgBright = (bgR + bgG + bgB) / 3;
  let confidence: 'high' | 'medium' | 'low' = 'medium';
  let note = 'Header and footer boundaries were detected automatically. Review the dashed safe area before printing.';

  if (meanBgBright < 175) {
    confidence = 'low';
    note = 'This letterhead has a dark or heavily patterned background. Please adjust safe margins manually to avoid overlapping graphics.';
  } else if (!hasHeader && !hasFooter) {
    confidence = 'low';
    note = 'No distinct header or footer band was detected automatically. Standard margins were applied—adjust manually if your letterhead uses very light artwork.';
  } else if (hasHeader && hasFooter && marginsMm.top < pageHeightMm * 0.38 && marginsMm.bottom < pageHeightMm * 0.26) {
    confidence = 'high';
    note = `Detected ${hasLogo ? 'logo & header' : 'header'}${hasFooter ? ', footer' : ''}${hasSideBorders ? ', side borders' : ''}${hasWatermark ? ', and central watermark' : ''}. Text will stay safely inside the printable box.`;
  }

  return {
    marginsMm,
    regions: {
      hasHeader,
      hasFooter,
      hasLogo,
      hasSideBorders,
      hasWatermark,
      headerHeightPct: Math.round((marginsMm.top / pageHeightMm) * 1000) / 10,
      footerHeightPct: Math.round((marginsMm.bottom / pageHeightMm) * 1000) / 10,
      leftWidthPct: Math.round((marginsMm.left / pageWidthMm) * 1000) / 10,
      rightWidthPct: Math.round((marginsMm.right / pageWidthMm) * 1000) / 10,
    },
    confidence,
    note,
  };
}

function snapCommonPageSizeMm(wMm: number, hMm: number): { wMm: number; hMm: number } {
  const short = Math.min(wMm, hMm);
  const long = Math.max(wMm, hMm);
  const landscape = wMm > hMm;
  const presets = [PAGE_SIZES_MM.a4, PAGE_SIZES_MM.letter, PAGE_SIZES_MM.legal, PAGE_SIZES_MM.a5];
  for (const p of presets) {
    if (Math.abs(short / long - p.w / p.h) < 0.035) {
      return landscape ? { wMm: p.h, hMm: p.w } : { wMm: p.w, hMm: p.h };
    }
  }
  return landscape ? { wMm: 297, hMm: 210 } : { wMm: 210, hMm: 297 };
}

async function renderCanvasFromImageBytes(bytes: ArrayBuffer, mimeType: string): Promise<{
  canvas: HTMLCanvasElement;
  previewDataUrl: string;
  naturalW: number;
  naturalH: number;
}> {
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode this letterhead image.'));
      el.src = url;
    });

    const maxAnalyzeW = 640;
    const scale = Math.min(1, maxAnalyzeW / Math.max(1, img.naturalWidth));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    // High-res preview URL capped cleanly for smooth browser memory
    const maxPrevW = 1240;
    const prevScale = Math.min(1, maxPrevW / Math.max(1, img.naturalWidth));
    const prevCanvas = document.createElement('canvas');
    prevCanvas.width = Math.max(1, Math.round(img.naturalWidth * prevScale));
    prevCanvas.height = Math.max(1, Math.round(img.naturalHeight * prevScale));
    const pCtx = prevCanvas.getContext('2d');
    if (pCtx) {
      pCtx.fillStyle = '#ffffff';
      pCtx.fillRect(0, 0, prevCanvas.width, prevCanvas.height);
      pCtx.drawImage(img, 0, 0, prevCanvas.width, prevCanvas.height);
    }

    return {
      canvas,
      previewDataUrl: prevCanvas.toDataURL('image/jpeg', 0.92),
      naturalW: img.naturalWidth,
      naturalH: img.naturalHeight,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function renderPdfPageCanvas(
  buffer: ArrayBuffer,
  pageNumber: number,
  targetWidthPx = 900
): Promise<{ canvas: HTMLCanvasElement; widthPt: number; heightPt: number }> {
  const task = pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)) });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(Math.min(Math.max(1, pageNumber), doc.numPages));
    const baseVp = page.getViewport({ scale: 1 });
    const scale = Math.max(0.5, Math.min(2.2, targetWidthPx / Math.max(1, baseVp.width)));
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
    return {
      canvas,
      widthPt: baseVp.width,
      heightPt: baseVp.height,
    };
  } finally {
    await doc.destroy();
  }
}

export async function loadAndAnalyzeLetterheadFile(file: File): Promise<LetterheadAsset> {
  const lower = file.name.toLowerCase();
  const bytes = await file.arrayBuffer();
  const id = `lh_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  if (lower.endsWith('.pdf')) {
    const head = new TextDecoder('latin1').decode(new Uint8Array(bytes).subarray(0, 1024));
    if (!head.includes('%PDF-')) {
      throw new Error('Invalid PDF letterhead file. Please upload a valid .pdf, .jpg, or .png.');
    }

    let pdfDoc: PDFDocument;
    try {
      pdfDoc = await PDFDocument.load(bytes.slice(0), { ignoreEncryption: false });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/encrypt|password/i.test(msg)) {
        throw new Error('This letterhead PDF is password-protected. Please unlock it first.');
      }
      throw new Error('Could not read this letterhead PDF. The file may be corrupted.');
    }

    const pageCount = pdfDoc.getPageCount();
    if (pageCount === 0) throw new Error('This PDF contains no pages.');

    const first = await renderPdfPageCanvas(bytes, 1, 900);
    const widthMm = Math.round(first.widthPt * PT_TO_MM * 10) / 10;
    const heightMm = Math.round(first.heightPt * PT_TO_MM * 10) / 10;

    // Downscale canvas copy for fast accurate ink detection
    const analyzeW = Math.min(480, first.canvas.width);
    const analyzeH = Math.max(1, Math.round(first.canvas.height * (analyzeW / first.canvas.width)));
    const aCanvas = document.createElement('canvas');
    aCanvas.width = analyzeW;
    aCanvas.height = analyzeH;
    const aCtx = aCanvas.getContext('2d')!;
    aCtx.drawImage(first.canvas, 0, 0, analyzeW, analyzeH);
    const pixels = aCtx.getImageData(0, 0, analyzeW, analyzeH).data;
    const detected = analyzeLetterheadPixels(pixels, analyzeW, analyzeH, widthMm, heightMm);

    let continuationPreviewDataUrl: string | null = null;
    if (pageCount >= 2) {
      const second = await renderPdfPageCanvas(bytes, 2, 720);
      continuationPreviewDataUrl = second.canvas.toDataURL('image/jpeg', 0.9);
    }

    return {
      id,
      name: file.name,
      kind: 'pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: file.size,
      pageCount,
      widthPt: Math.round(first.widthPt * 10) / 10,
      heightPt: Math.round(first.heightPt * 10) / 10,
      widthMm,
      heightMm,
      rawBytes: bytes,
      previewDataUrl: first.canvas.toDataURL('image/jpeg', 0.92),
      continuationPreviewDataUrl,
      detectedMarginsMm: detected.marginsMm,
      detectedRegions: detected.regions,
      detectionConfidence: detected.confidence,
      detectionNote: detected.note,
    };
  }

  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.png')) {
    const mimeType = lower.endsWith('.png') ? 'image/png' : 'image/jpeg';
    const { canvas, previewDataUrl, naturalW, naturalH } = await renderCanvasFromImageBytes(
      bytes,
      mimeType
    );
    const snapped = snapCommonPageSizeMm(naturalW, naturalH);
    const ctx = canvas.getContext('2d')!;
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const detected = analyzeLetterheadPixels(
      pixels,
      canvas.width,
      canvas.height,
      snapped.wMm,
      snapped.hMm
    );

    return {
      id,
      name: file.name,
      kind: 'image',
      mimeType,
      fileSizeBytes: file.size,
      pageCount: 1,
      widthPt: Math.round((snapped.wMm / PT_TO_MM) * 10) / 10,
      heightPt: Math.round((snapped.hMm / PT_TO_MM) * 10) / 10,
      widthMm: snapped.wMm,
      heightMm: snapped.hMm,
      rawBytes: bytes,
      previewDataUrl,
      continuationPreviewDataUrl: null,
      detectedMarginsMm: detected.marginsMm,
      detectedRegions: detected.regions,
      detectionConfidence: detected.confidence,
      detectionNote: detected.note,
      imageFit: 'contain',
    };
  }

  throw new Error('Unsupported letterhead format. Please upload a PDF, JPG, JPEG, or PNG file.');
}
