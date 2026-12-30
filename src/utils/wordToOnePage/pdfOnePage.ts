import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument, rgb } from 'pdf-lib';
import type { CustomMarginsMm, MarginPreset, OrientationOption, PageSizeOption } from './types';
import type { PdfExtractedLine } from './textAndPdfToDocx';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

export const MAX_PDF_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

export type PdfFitMode = 'grid' | 'reflow';

export interface PdfOnePageOptions {
  pageSize: PageSizeOption;
  orientation: OrientationOption;
  margins: MarginPreset;
  customMarginsMm: CustomMarginsMm;
  gridCols: 'auto' | number;
  gapMm: number;
  drawBorders: boolean;
}

export interface PdfPagePreview {
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  dataUrl: string;
}

export interface PdfAnalysis {
  pageCount: number;
  firstPageWidthPt: number;
  firstPageHeightPt: number;
  orientation: 'portrait' | 'landscape';
  hasExtractableText: boolean;
  wordCount: number;
}

export interface PdfGridResult {
  originalBuffer: ArrayBuffer;
  outputBytes: Uint8Array;
  outputBlob: Blob;
  originalPageCount: number;
  outputPageCount: number;
  targetWidthPt: number;
  targetHeightPt: number;
  targetPageSize: 'A4' | 'Letter';
  targetOrientation: 'portrait' | 'landscape';
  cols: number;
  rows: number;
  minScalePct: number;
  avgScalePct: number;
  warning: string | null;
}

const MM_TO_PT = 72 / 25.4;

const PDF_PAGE_DIMS_PT = {
  a4: { width: 595.28, height: 841.89 },
  letter: { width: 612, height: 792 },
} as const;

export function validatePdfHeader(buffer: ArrayBuffer): void {
  const bytes = new Uint8Array(buffer);
  if (bytes.length > MAX_PDF_SIZE_BYTES) {
    throw new Error('This PDF exceeds the 50 MB browser limit. Please compress it first.');
  }
  if (bytes.length < 8) {
    throw new Error('The selected PDF file is empty or corrupted.');
  }
  // Look for %PDF- signature within the first 1024 bytes
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(1024, bytes.length)));
  if (!head.includes('%PDF-')) {
    throw new Error('Invalid PDF file. Please upload a valid .pdf document.');
  }
}

export async function analyzePdfBuffer(buffer: ArrayBuffer): Promise<PdfAnalysis> {
  validatePdfHeader(buffer);

  let pdfDoc: PDFDocument;
  try {
    pdfDoc = await PDFDocument.load(buffer.slice(0), { ignoreEncryption: false });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/encrypt|password/i.test(msg)) {
      throw new Error(
        'This PDF is password-protected. Please unlock it first using our PDF Password tools and try again.'
      );
    }
    throw new Error('Unable to read this PDF file. It may be corrupted or unsupported.');
  }

  const pageCount = pdfDoc.getPageCount();
  if (pageCount === 0) {
    throw new Error('This PDF document contains zero pages.');
  }

  const firstPage = pdfDoc.getPage(0);
  const { width, height } = firstPage.getSize();

  // Sample text presence via pdf.js
  let wordCount = 0;
  try {
    const loadingTask = pdfjsLib.getDocument({ data: buffer.slice(0) });
    const doc = await loadingTask.promise;
    const samplePages = Math.min(doc.numPages, 5);
    for (let p = 1; p <= samplePages; p++) {
      const page = await doc.getPage(p);
      const textContent = await page.getTextContent();
      for (const item of textContent.items) {
        if ('str' in item && item.str.trim()) {
          wordCount += item.str.trim().split(/\s+/).filter(Boolean).length;
        }
      }
    }
    await doc.destroy();
  } catch {
    // Non-fatal; exact grid fit still works even if text extraction fails
  }

  return {
    pageCount,
    firstPageWidthPt: Math.round(width * 10) / 10,
    firstPageHeightPt: Math.round(height * 10) / 10,
    orientation: width > height ? 'landscape' : 'portrait',
    hasExtractableText: wordCount > 0,
    wordCount,
  };
}

/**
 * Extracts structured lines with font size & spacing hints from every page of a PDF
 * so it can be reflowed into a genuine editable 1-page Word (.docx) document.
 */
export async function extractPdfStructuredLines(buffer: ArrayBuffer): Promise<PdfExtractedLine[][]> {
  validatePdfHeader(buffer);
  const loadingTask = pdfjsLib.getDocument({ data: buffer.slice(0) });
  const doc = await loadingTask.promise;
  const allPages: PdfExtractedLine[][] = [];

  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();

      interface RawItem {
        str: string;
        x: number;
        y: number;
        h: number;
        isBold: boolean;
      }

      const rawItems: RawItem[] = [];
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const t = item.transform;
        const h = Math.max(6, Math.hypot(t[0] || 0, t[1] || 0) || item.height || 10);
        const fontName = item.fontName || '';
        rawItems.push({
          str: item.str,
          x: t[4] || 0,
          y: t[5] || 0,
          h,
          isBold: /bold|black|heavy|semibold/i.test(fontName),
        });
      }

      // Sort top-to-bottom (descending PDF y), then left-to-right
      rawItems.sort((a, b) => {
        if (Math.abs(a.y - b.y) > 3.5) return b.y - a.y;
        return a.x - b.x;
      });

      const pageLines: PdfExtractedLine[] = [];
      let currentLine: RawItem[] = [];
      let currentY = 0;
      let prevLineY: number | null = null;

      const flushLine = () => {
        if (currentLine.length === 0) return;
        currentLine.sort((a, b) => a.x - b.x);
        const text = currentLine
          .map((it) => it.str)
          .join(' ')
          .replace(/\s{2,}/g, ' ')
          .trim();
        if (text) {
          const avgH =
            currentLine.reduce((sum, it) => sum + it.h, 0) / currentLine.length;
          const boldCount = currentLine.filter((it) => it.isBold).length;
          const gap =
            prevLineY !== null ? Math.max(0, Math.min(24, prevLineY - currentY - avgH)) : 0;
          pageLines.push({
            text,
            fontSizePt: Math.round(avgH * 10) / 10,
            isBold: boldCount > currentLine.length / 2,
            gapBeforePt: gap,
          });
          prevLineY = currentY;
        }
        currentLine = [];
      };

      for (const item of rawItems) {
        if (currentLine.length === 0) {
          currentLine.push(item);
          currentY = item.y;
        } else if (Math.abs(item.y - currentY) <= Math.max(3.5, item.h * 0.45)) {
          currentLine.push(item);
        } else {
          flushLine();
          currentLine.push(item);
          currentY = item.y;
        }
      }
      flushLine();
      allPages.push(pageLines);
    }
  } finally {
    await doc.destroy();
  }

  return allPages;
}

/**
 * Renders PDF pages to crisp PNG data URLs for live Original / Optimized / Compare preview.
 */
export async function renderPdfPreviews(
  data: ArrayBuffer | Uint8Array,
  maxPages = 8,
  targetWidthPx = 760
): Promise<PdfPagePreview[]> {
  const bytes = data instanceof Uint8Array ? data.slice() : new Uint8Array(data.slice(0));
  const loadingTask = pdfjsLib.getDocument({ data: bytes });
  const doc = await loadingTask.promise;
  const previews: PdfPagePreview[] = [];

  try {
    const count = Math.min(doc.numPages, maxPages);
    for (let p = 1; p <= count; p++) {
      const page = await doc.getPage(p);
      const baseVp = page.getViewport({ scale: 1 });
      const scale = Math.max(0.6, Math.min(2.2, targetWidthPx / Math.max(1, baseVp.width)));
      const vp = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(vp.width));
      canvas.height = Math.max(1, Math.round(vp.height));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
        previews.push({
          pageNumber: p,
          widthPt: Math.round(baseVp.width * 10) / 10,
          heightPt: Math.round(baseVp.height * 10) / 10,
          dataUrl: canvas.toDataURL('image/png'),
        });
      }
    }
  } finally {
    await doc.destroy();
  }

  return previews;
}

function chooseOptimalGrid(
  pageCount: number,
  targetW: number,
  targetH: number,
  srcW: number,
  srcH: number,
  forcedCols: 'auto' | number,
  gapPt: number
): { cols: number; rows: number; score: number } {
  if (pageCount <= 1) return { cols: 1, rows: 1, score: 1 };

  const candidates =
    typeof forcedCols === 'number' && forcedCols >= 1
      ? [Math.min(pageCount, forcedCols)]
      : Array.from({ length: pageCount }, (_, i) => i + 1);

  let best = { cols: 1, rows: pageCount, score: 0 };
  for (const cols of candidates) {
    const rows = Math.ceil(pageCount / cols);
    const cellW = Math.max(10, (targetW - gapPt * (cols - 1)) / cols);
    const cellH = Math.max(10, (targetH - gapPt * (rows - 1)) / rows);
    const scale = Math.min(cellW / Math.max(1, srcW), cellH / Math.max(1, srcH));
    if (scale > best.score) {
      best = { cols, rows, score: scale };
    }
  }
  return best;
}

/**
 * Combines all pages of a PDF onto exactly ONE crisp, vector-preserving PDF page using pdf-lib.
 * Auto-picks the best orientation and grid so every source page appears as large as possible.
 */
export async function fitPdfToOnePageGrid(
  buffer: ArrayBuffer,
  options: PdfOnePageOptions
): Promise<PdfGridResult> {
  validatePdfHeader(buffer);
  const srcDoc = await PDFDocument.load(buffer.slice(0), { ignoreEncryption: false });
  const pageCount = srcDoc.getPageCount();
  if (pageCount === 0) {
    throw new Error('This PDF contains no pages.');
  }

  const srcSizes = srcDoc.getPages().map((p) => p.getSize());
  const refW = srcSizes[0]?.width || PDF_PAGE_DIMS_PT.a4.width;
  const refH = srcSizes[0]?.height || PDF_PAGE_DIMS_PT.a4.height;

  const baseSizeKey: 'a4' | 'letter' = options.pageSize === 'letter' ? 'letter' : 'a4';
  const baseDims = PDF_PAGE_DIMS_PT[baseSizeKey];

  const marginMm =
    options.margins === 'custom'
      ? options.customMarginsMm
      : options.margins === 'normal'
        ? { top: 14, right: 14, bottom: 14, left: 14 }
        : { top: 6, right: 6, bottom: 6, left: 6 };

  const mTop = Math.max(0, Math.min(40, marginMm.top)) * MM_TO_PT;
  const mRight = Math.max(0, Math.min(40, marginMm.right)) * MM_TO_PT;
  const mBottom = Math.max(0, Math.min(40, marginMm.bottom)) * MM_TO_PT;
  const mLeft = Math.max(0, Math.min(40, marginMm.left)) * MM_TO_PT;
  const gapPt = Math.max(0, Math.min(20, options.gapMm)) * MM_TO_PT;

  const evalOrient = (orient: 'portrait' | 'landscape') => {
    const w = orient === 'landscape' ? baseDims.height : baseDims.width;
    const h = orient === 'landscape' ? baseDims.width : baseDims.height;
    const usableW = Math.max(80, w - mLeft - mRight);
    const usableH = Math.max(80, h - mTop - mBottom);
    const grid = chooseOptimalGrid(pageCount, usableW, usableH, refW, refH, options.gridCols, gapPt);
    return { orient, w, h, usableW, usableH, grid };
  };

  let chosen = evalOrient('portrait');
  if (options.orientation === 'landscape') {
    chosen = evalOrient('landscape');
  } else if (options.orientation === 'auto') {
    const landscapeChoice = evalOrient('landscape');
    if (landscapeChoice.grid.score > chosen.grid.score * 1.02) {
      chosen = landscapeChoice;
    }
  }

  const outDoc = await PDFDocument.create();
  outDoc.setCreator('LoveYouTools Word to One Page');
  const outPage = outDoc.addPage([chosen.w, chosen.h]);

  const embeddedPages = await outDoc.embedPages(srcDoc.getPages());
  const { cols, rows } = chosen.grid;
  const cellW = Math.max(10, (chosen.usableW - gapPt * (cols - 1)) / cols);
  const cellH = Math.max(10, (chosen.usableH - gapPt * (rows - 1)) / rows);

  let minScale = Infinity;
  let sumScale = 0;

  for (let i = 0; i < embeddedPages.length; i++) {
    const ep = embeddedPages[i];
    const col = i % cols;
    const row = Math.floor(i / cols);

    const scale = Math.min(cellW / Math.max(1, ep.width), cellH / Math.max(1, ep.height));
    const drawW = ep.width * scale;
    const drawH = ep.height * scale;

    const cellLeft = mLeft + col * (cellW + gapPt);
    const cellTop = chosen.h - mTop - row * (cellH + gapPt);
    const x = cellLeft + (cellW - drawW) / 2;
    const y = cellTop - cellH + (cellH - drawH) / 2;

    if (options.drawBorders) {
      outPage.drawRectangle({
        x: x - 0.5,
        y: y - 0.5,
        width: drawW + 1,
        height: drawH + 1,
        borderColor: rgb(0.78, 0.78, 0.78),
        borderWidth: 0.75,
        color: rgb(1, 1, 1),
      });
    }

    outPage.drawPage(ep, { x, y, width: drawW, height: drawH });
    minScale = Math.min(minScale, scale);
    sumScale += scale;
  }

  const outputBytes = await outDoc.save();
  const copy = new ArrayBuffer(outputBytes.byteLength);
  new Uint8Array(copy).set(outputBytes);
  const outputBlob = new Blob([copy], { type: 'application/pdf' });

  const minScalePct = Math.round((Number.isFinite(minScale) ? minScale : 1) * 100);
  const avgScalePct = Math.round((sumScale / Math.max(1, embeddedPages.length)) * 100);

  let warning: string | null = null;
  if (minScalePct < 38) {
    warning = `Fitting ${pageCount} pages onto a single sheet scales content down to ${minScalePct}%. Text may look small when printed — try switching to Landscape or Reflow to Word for larger readable text.`;
  }

  return {
    originalBuffer: buffer,
    outputBytes,
    outputBlob,
    originalPageCount: pageCount,
    outputPageCount: outDoc.getPageCount(),
    targetWidthPt: Math.round(chosen.w * 10) / 10,
    targetHeightPt: Math.round(chosen.h * 10) / 10,
    targetPageSize: baseSizeKey === 'letter' ? 'Letter' : 'A4',
    targetOrientation: chosen.orient,
    cols,
    rows,
    minScalePct,
    avgScalePct,
    warning,
  };
}
