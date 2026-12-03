import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import * as pdfjsLib from 'pdfjs-dist';
import Tesseract, { OEM, PSM } from 'tesseract.js';

export type PdfToWordMode = 'smart' | 'ocr' | 'exact';

export interface PdfToWordStats {
  pages: number;
  paragraphs: number;
  tables: number;
  images: number;
  ocrPages: number;
}

export interface PdfToWordResult {
  blob: Blob;
  previewText: string;
  stats: PdfToWordStats;
}

export interface PdfToWordOptions {
  pdfDocument: any;
  mode?: PdfToWordMode;
  ocrLanguage?: string;
  onProgress?: (status: string, progressPct: number) => void;
}

interface RawTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  mono: boolean;
  hasEOL: boolean;
}

interface StyledSpan {
  text: string;
  bold: boolean;
  italic: boolean;
  mono: boolean;
  fontSize: number;
}

interface LineSegment {
  x: number;
  right: number;
  y: number;
  fontSize: number;
  text: string;
  spans: StyledSpan[];
}

interface VisualLine {
  y: number;
  top: number;
  bottom: number;
  fontSize: number;
  segments: LineSegment[];
}

interface ExtractedImageBlock {
  x: number;
  y: number;
  width: number;
  height: number;
  pngBytes: Uint8Array;
  isFullPage: boolean;
}

type PageBlock =
  | { kind: 'table'; y: number; rows: LineSegment[][]; colBounds: { minX: number; maxX: number }[] }
  | { kind: 'line'; y: number; line: VisualLine }
  | { kind: 'image'; y: number; image: ExtractedImageBlock };

const DEFAULT_MARGIN_PT = 54; // 0.75 in margins -> comfortable Word layout
const PT_TO_TWIPS = 20;
const PT_TO_PX_96 = 96 / 72;

/**
 * Strips XML 1.0 disallowed characters and lone UTF-16 surrogates,
 * normalizes typographic ligatures, and preserves clean readable Unicode text.
 */
export function sanitizeWordText(input: string): string {
  if (!input) return '';
  const ligatureNormalized = input
    .replace(/\uFB00/g, 'ff')
    .replace(/\uFB01/g, 'fi')
    .replace(/\uFB02/g, 'fl')
    .replace(/\uFB03/g, 'ffi')
    .replace(/\uFB04/g, 'ffl')
    .replace(/\u00A0/g, ' ');

  let out = '';
  for (let i = 0; i < ligatureNormalized.length; i++) {
    const code = ligatureNormalized.charCodeAt(i);
    // High surrogate
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < ligatureNormalized.length ? ligatureNormalized.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += ligatureNormalized[i] + ligatureNormalized[i + 1];
        i++;
      }
      continue;
    }
    // Lone low surrogate
    if (code >= 0xdc00 && code <= 0xdfff) {
      continue;
    }
    // Disallowed XML 1.0 control characters + replacement char + BOM/non-chars
    if (
      (code >= 0x0000 && code <= 0x0008) ||
      code === 0x000b ||
      code === 0x000c ||
      (code >= 0x000e && code <= 0x001f) ||
      code === 0xfffd ||
      code === 0xfffe ||
      code === 0xffff
    ) {
      continue;
    }
    out += ligatureNormalized[i];
  }
  return out;
}

/**
 * Detects garbled/corrupted PDF text extraction (missing ToUnicode CMap, Private Use glyphs, replacement chars).
 */
export function isExtractedTextGarbled(rawText: string): boolean {
  if (!rawText) return false;
  const trimmed = rawText.replace(/\s+/g, '');
  if (trimmed.length < 12) return false;

  let suspicious = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (
      code === 0xfffd ||
      (code >= 0xe000 && code <= 0xf8ff) ||
      (code >= 0x0000 && code <= 0x001f)
    ) {
      suspicious++;
    }
  }
  if (suspicious / trimmed.length > 0.12) return true;

  // Detect extreme gibberish symbol density when non-ASCII scripts aren't present
  const printableAscii = trimmed.replace(/[^\x21-\x7e]/g, '');
  if (printableAscii.length === trimmed.length && trimmed.length >= 25) {
    const alnumCount = (printableAscii.match(/[a-zA-Z0-9]/g) || []).length;
    if (alnumCount / trimmed.length < 0.28) {
      return true;
    }
  }
  return false;
}

function multiplyMatrices(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMatrixToPoint(m: number[], x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

async function resolvePdfObject<T = any>(store: any, name: string, timeoutMs = 1500): Promise<T | null> {
  if (!store || !name) return null;
  try {
    if (typeof store.has === 'function' && store.has(name)) {
      return store.get(name) as T;
    }
  } catch {
    // ignore and fallback to async callback
  }
  return new Promise<T | null>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs);
    try {
      store.get(name, (obj: T) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(obj || null);
        }
      });
    } catch {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    }
  });
}

async function imageObjectToPngBytes(imgObj: any): Promise<Uint8Array | null> {
  if (!imgObj || typeof document === 'undefined') return null;
  const width = imgObj.width || imgObj.bitmap?.width || 0;
  const height = imgObj.height || imgObj.bitmap?.height || 0;
  if (width < 4 || height < 4) return null;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (imgObj.bitmap) {
    ctx.drawImage(imgObj.bitmap, 0, 0, width, height);
  } else if (imgObj.data) {
    const src: Uint8Array | Uint8ClampedArray = imgObj.data;
    const rgba = new Uint8ClampedArray(width * height * 4);
    const kind = imgObj.kind;
    const pixelCount = width * height;

    if (kind === 1 || src.length === pixelCount) {
      // Grayscale
      for (let i = 0; i < pixelCount; i++) {
        const v = src[i];
        const idx = i * 4;
        rgba[idx] = v;
        rgba[idx + 1] = v;
        rgba[idx + 2] = v;
        rgba[idx + 3] = 255;
      }
    } else if (kind === 2 || src.length === pixelCount * 3) {
      // RGB
      for (let i = 0, s = 0; i < pixelCount; i++, s += 3) {
        const idx = i * 4;
        rgba[idx] = src[s];
        rgba[idx + 1] = src[s + 1];
        rgba[idx + 2] = src[s + 2];
        rgba[idx + 3] = 255;
      }
    } else if (src.length >= pixelCount * 4) {
      // RGBA
      rgba.set(src.subarray(0, pixelCount * 4));
    } else {
      return null;
    }

    const imageData = new ImageData(rgba, width, height);
    ctx.putImageData(imageData, 0, 0);
  } else {
    return null;
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return null;
  return new Uint8Array(await blob.arrayBuffer());
}

async function extractPageImages(
  page: any,
  viewport: any
): Promise<{ images: ExtractedImageBlock[]; hasFullPageImage: boolean }> {
  const images: ExtractedImageBlock[] = [];
  let hasFullPageImage = false;

  if (typeof document === 'undefined' || typeof page.getOperatorList !== 'function') {
    return { images, hasFullPageImage };
  }

  try {
    const opList = await page.getOperatorList();
    const OPS = pdfjsLib.OPS;
    const ctmStack: number[][] = [];
    let ctm = [1, 0, 0, 1, 0, 0];
    const seenBoxes: { x: number; y: number; w: number; h: number }[] = [];

    for (let i = 0; i < opList.fnArray.length; i++) {
      const fn = opList.fnArray[i];
      const args = opList.argsArray[i];

      if (fn === OPS.save) {
        ctmStack.push([...ctm]);
      } else if (fn === OPS.restore) {
        ctm = ctmStack.pop() || [1, 0, 0, 1, 0, 0];
      } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
        ctm = multiplyMatrices(ctm, args);
      } else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
        const combined = multiplyMatrices(viewport.transform, ctm);
        const corners = [
          applyMatrixToPoint(combined, 0, 0),
          applyMatrixToPoint(combined, 1, 0),
          applyMatrixToPoint(combined, 0, 1),
          applyMatrixToPoint(combined, 1, 1),
        ];
        const xs = corners.map((c) => c[0]);
        const ys = corners.map((c) => c[1]);
        const minX = Math.max(0, Math.min(...xs));
        const maxX = Math.min(viewport.width, Math.max(...xs));
        const minY = Math.max(0, Math.min(...ys));
        const maxY = Math.min(viewport.height, Math.max(...ys));
        const boxW = maxX - minX;
        const boxH = maxY - minY;

        if (boxW < 10 || boxH < 10) continue;

        const isFullPage = boxW >= viewport.width * 0.82 && boxH >= viewport.height * 0.82;
        if (isFullPage) hasFullPageImage = true;

        // Avoid duplicate stacked paints at exact same coordinates
        const isDuplicate = seenBoxes.some(
          (b) =>
            Math.abs(b.x - minX) < 3 &&
            Math.abs(b.y - minY) < 3 &&
            Math.abs(b.w - boxW) < 4 &&
            Math.abs(b.h - boxH) < 4
        );
        if (isDuplicate) continue;
        seenBoxes.push({ x: minX, y: minY, w: boxW, h: boxH });

        let imgObj: any = null;
        if (fn === OPS.paintInlineImageXObject) {
          imgObj = args?.[0] || null;
        } else if (args?.[0]) {
          const objName = String(args[0]);
          imgObj = objName.startsWith('g_')
            ? await resolvePdfObject(page.commonObjs, objName)
            : await resolvePdfObject(page.objs, objName);
        }

        if (imgObj) {
          const pngBytes = await imageObjectToPngBytes(imgObj);
          if (pngBytes && pngBytes.length > 0) {
            images.push({
              x: minX,
              y: minY,
              width: boxW,
              height: boxH,
              pngBytes,
              isFullPage,
            });
          }
        }
      }
    }
  } catch (err) {
    console.warn('Image extraction skipped for page due to:', err);
  }

  return { images, hasFullPageImage };
}

function detectFontStyle(fontName: string, fontFamily: string): { bold: boolean; italic: boolean; mono: boolean } {
  const combined = `${fontName} ${fontFamily}`.toLowerCase();
  return {
    bold: /bold|black|heavy|semibold|demi|medi|extrab|ultrab|-b$|_b$/.test(combined),
    italic: /italic|oblique|slant|-i$|_i$/.test(combined),
    mono: /courier|mono|consola|menlo|dejavusansmono|fira|code/.test(combined),
  };
}

function extractRawItems(textContent: any, viewport: any): { items: RawTextItem[]; rawJoined: string } {
  const styles = textContent?.styles || {};
  const rawItems: RawTextItem[] = [];
  let rawJoined = '';

  for (const item of textContent?.items || []) {
    if (!item || typeof item.str !== 'string') continue;
    rawJoined += item.str;

    const clean = sanitizeWordText(item.str);
    if (!clean) continue;

    // Skip whitespace-only gap-filler items emitted by pdfjs-dist so buildVisualLines measures exact geometric gaps
    if (!clean.trim()) continue;

    const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
    const fontSizeRaw = Math.hypot(tx[2], tx[3]) || Math.hypot(tx[0], tx[1]) || item.height || 11;
    const fontSize = Math.max(6, Math.min(72, fontSizeRaw));
    const width = Math.abs(item.width || 0) || Math.max(clean.length * fontSize * 0.48, 2);

    const styleMeta = styles[item.fontName] || {};
    const { bold, italic, mono } = detectFontStyle(item.fontName || '', styleMeta.fontFamily || '');

    rawItems.push({
      str: clean,
      x: tx[4],
      y: tx[5],
      width,
      fontSize,
      bold,
      italic,
      mono,
      hasEOL: Boolean(item.hasEOL),
    });
  }

  return { items: rawItems, rawJoined };
}

/**
 * Reorders side-by-side multi-column flowing prose so left column reads completely before right column,
 * while leaving tabular rows untouched for table reconstruction.
 */
function reorderTwoColumnProseIfNeeded(items: RawTextItem[], pageWidth: number): RawTextItem[] {
  if (items.length < 24 || pageWidth < 300) return items;

  const midX = pageWidth / 2;
  let crossingMid = 0;
  let leftItems = 0;
  let rightItems = 0;

  for (const it of items) {
    if (!it.str.trim()) continue;
    const endX = it.x + it.width;
    if (it.x < midX - 8 && endX > midX + 8) {
      crossingMid++;
    } else if (endX <= midX + 6) {
      leftItems++;
    } else if (it.x >= midX - 6) {
      rightItems++;
    }
  }

  // Only trigger 2-column reading split when there's a strong gutter around the center
  // and plenty of prose on both halves (not a 3+ col table)
  if (leftItems < 10 || rightItems < 10 || crossingMid > items.length * 0.14) {
    return items;
  }

  const leftList = items.filter((it) => it.x + it.width <= midX + 6 && it.str.trim());
  const rightList = items.filter((it) => it.x >= midX - 6 && it.str.trim());
  const spanList = items.filter((it) => it.x < midX - 6 && it.x + it.width > midX + 6);

  // Verify both sides contain multi-word lines (prose) rather than narrow numeric columns
  const avgLeftLen = leftList.reduce((s, it) => s + it.str.trim().length, 0) / Math.max(1, leftList.length);
  const avgRightLen = rightList.reduce((s, it) => s + it.str.trim().length, 0) / Math.max(1, rightList.length);
  if (avgLeftLen < 10 || avgRightLen < 10) return items;

  // Find vertical Y range where columns overlap
  const leftYs = leftList.map((i) => i.y);
  const rightYs = rightList.map((i) => i.y);
  const overlapTop = Math.max(Math.min(...leftYs), Math.min(...rightYs)) - 8;
  const overlapBottom = Math.min(Math.max(...leftYs), Math.max(...rightYs)) + 8;

  if (overlapBottom - overlapTop < 80) return items;

  const headerItems = items.filter((it) => it.y < overlapTop || (spanList.includes(it) && it.y < overlapTop));
  const bodyLeft = leftList.filter((it) => it.y >= overlapTop && it.y <= overlapBottom);
  const bodyRight = rightList.filter((it) => it.y >= overlapTop && it.y <= overlapBottom);
  const footerItems = items.filter((it) => it.y > overlapBottom);

  // Preserve clean vertical separation by offsetting right column after left column for downstream line grouping
  const yShift = overlapBottom - overlapTop + 40;
  const shiftedRight = bodyRight.map((it) => ({ ...it, y: it.y + yShift }));
  const shiftedFooter = footerItems.map((it) => ({ ...it, y: it.y + yShift }));

  return [...headerItems, ...bodyLeft, ...shiftedRight, ...shiftedFooter];
}

function buildVisualLines(rawItems: RawTextItem[]): VisualLine[] {
  const nonEmpty = rawItems.filter((it) => it.str.length > 0);
  if (nonEmpty.length === 0) return [];

  // Sort primarily by baseline Y, then X
  const sorted = [...nonEmpty].sort((a, b) => a.y - b.y || a.x - b.x);
  const rowGroups: RawTextItem[][] = [];

  for (const item of sorted) {
    let placed = false;
    for (let r = rowGroups.length - 1; r >= 0; r--) {
      const row = rowGroups[r];
      const avgY = row.reduce((s, it) => s + it.y, 0) / row.length;
      const refSize = Math.min(row[0].fontSize, item.fontSize);
      const yTol = Math.max(2.5, refSize * 0.44);
      if (Math.abs(item.y - avgY) <= yTol) {
        row.push(item);
        placed = true;
        break;
      }
      if (item.y - avgY > 24) break;
    }
    if (!placed) {
      rowGroups.push([item]);
    }
  }

  const lines: VisualLine[] = [];

  for (const group of rowGroups) {
    group.sort((a, b) => a.x - b.x);
    const segments: LineSegment[] = [];
    let currentSeg: LineSegment | null = null;
    let prevRight = 0;

    for (const item of group) {
      if (!item.str.trim() && !currentSeg) continue;

      const avgFont = currentSeg ? (currentSeg.fontSize + item.fontSize) / 2 : item.fontSize;
      const gap = currentSeg ? item.x - prevRight : 0;
      const colSplitThreshold = Math.max(14, avgFont * 1.45);

      if (!currentSeg || gap > colSplitThreshold) {
        if (currentSeg && currentSeg.text.trim()) {
          segments.push(currentSeg);
        }
        if (!item.str.trim()) {
          currentSeg = null;
          continue;
        }
        currentSeg = {
          x: item.x,
          right: item.x + item.width,
          y: item.y,
          fontSize: item.fontSize,
          text: item.str.replace(/^\s+/, ''),
          spans: [
            {
              text: item.str.replace(/^\s+/, ''),
              bold: item.bold,
              italic: item.italic,
              mono: item.mono,
              fontSize: item.fontSize,
            },
          ],
        };
        prevRight = item.x + item.width;
      } else {
        const needsSpace =
          gap > avgFont * 0.22 &&
          !currentSeg.text.endsWith(' ') &&
          !item.str.startsWith(' ');

        const appendText = (needsSpace ? ' ' : '') + item.str;
        currentSeg.text += appendText;
        currentSeg.right = Math.max(currentSeg.right, item.x + item.width);
        currentSeg.fontSize = Math.max(currentSeg.fontSize, item.fontSize);

        const lastSpan = currentSeg.spans[currentSeg.spans.length - 1];
        if (
          lastSpan &&
          lastSpan.bold === item.bold &&
          lastSpan.italic === item.italic &&
          lastSpan.mono === item.mono &&
          Math.abs(lastSpan.fontSize - item.fontSize) < 0.8
        ) {
          lastSpan.text += appendText;
        } else {
          currentSeg.spans.push({
            text: appendText,
            bold: item.bold,
            italic: item.italic,
            mono: item.mono,
            fontSize: item.fontSize,
          });
        }
        prevRight = Math.max(prevRight, item.x + item.width);
      }
    }

    if (currentSeg && currentSeg.text.trim()) {
      segments.push(currentSeg);
    }

    if (segments.length > 0) {
      const avgLineY = segments.reduce((s, seg) => s + seg.y, 0) / segments.length;
      const maxFont = Math.max(...segments.map((s) => s.fontSize));
      lines.push({
        y: avgLineY,
        top: avgLineY - maxFont,
        bottom: avgLineY + maxFont * 0.25,
        fontSize: maxFont,
        segments,
      });
    }
  }

  lines.sort((a, b) => a.y - b.y);
  return lines;
}

/**
 * Groups consecutive multi-segment aligned rows into Table blocks while preserving
 * single-segment rows (or non-aligned lines) as normal paragraphs.
 */
function segmentPageBlocks(lines: VisualLine[], images: ExtractedImageBlock[], skipFullPageImages: boolean): PageBlock[] {
  const blocks: PageBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Check for >= 2 consecutive rows with >= 2 horizontal segments each
    if (line.segments.length >= 2) {
      let endIdx = i;
      while (endIdx + 1 < lines.length) {
        const next = lines[endIdx + 1];
        const verticalGap = next.y - lines[endIdx].y;
        const maxAllowGap = Math.max(lines[endIdx].fontSize, next.fontSize) * 3.2;
        if (next.segments.length >= 2 && verticalGap <= maxAllowGap) {
          endIdx++;
        } else {
          break;
        }
      }

      if (endIdx > i) {
        const tableLines = lines.slice(i, endIdx + 1);
        const colBounds = clusterTableColumns(tableLines);
        if (colBounds.length >= 2 && colBounds.length <= 10) {
          blocks.push({
            kind: 'table',
            y: tableLines[0].y,
            rows: tableLines.map((l) => l.segments),
            colBounds,
          });
          i = endIdx + 1;
          continue;
        }
      }
    }

    blocks.push({ kind: 'line', y: line.y, line });
    i++;
  }

  for (const img of images) {
    if (skipFullPageImages && img.isFullPage) continue;
    blocks.push({ kind: 'image', y: img.y, image: img });
  }

  blocks.sort((a, b) => a.y - b.y);
  return blocks;
}

function clusterTableColumns(tableLines: VisualLine[]): { minX: number; maxX: number }[] {
  const intervals: { minX: number; maxX: number }[] = [];
  for (const row of tableLines) {
    for (const seg of row.segments) {
      intervals.push({ minX: seg.x, maxX: Math.max(seg.x + 8, seg.right) });
    }
  }
  intervals.sort((a, b) => a.minX - b.minX);

  const clusters: { minX: number; maxX: number }[] = [];
  for (const iv of intervals) {
    const match = clusters.find(
      (c) => iv.minX <= c.maxX + 6 && iv.maxX >= c.minX - 6
    );
    if (match) {
      // Only merge if start X is close OR strong overlap so side-by-side columns stay separate
      const overlap = Math.min(match.maxX, iv.maxX) - Math.max(match.minX, iv.minX);
      const startClose = Math.abs(match.minX - iv.minX) < 18;
      if (overlap > 4 || startClose) {
        match.minX = Math.min(match.minX, iv.minX);
        match.maxX = Math.max(match.maxX, iv.maxX);
        continue;
      }
    }
    clusters.push({ ...iv });
  }

  clusters.sort((a, b) => a.minX - b.minX);
  return clusters;
}

function buildWordTable(
  rows: LineSegment[][],
  colBounds: { minX: number; maxX: number }[],
  contentWidthPt: number
): Table {
  const numCols = colBounds.length;
  const colSpansPt = colBounds.map((b) => Math.max(24, b.maxX - b.minX + 12));
  const totalMeasured = colSpansPt.reduce((s, w) => s + w, 0) || contentWidthPt;
  const columnWidthsTwips = colSpansPt.map((w) =>
    Math.max(400, Math.round((w / totalMeasured) * contentWidthPt * PT_TO_TWIPS))
  );

  // Normalize sum exactly to contentWidthPt * PT_TO_TWIPS
  const targetTwips = Math.round(contentWidthPt * PT_TO_TWIPS);
  const currentSum = columnWidthsTwips.reduce((s, w) => s + w, 0);
  if (columnWidthsTwips.length > 0 && currentSum !== targetTwips) {
    columnWidthsTwips[columnWidthsTwips.length - 1] += targetTwips - currentSum;
  }

  const thinBorder = {
    style: BorderStyle.SINGLE,
    size: 4,
    color: 'D1D5DB',
  };

  const wordRows = rows.map((rowSegs, rowIdx) => {
    const cellSpans: StyledSpan[][] = Array.from({ length: numCols }, () => []);

    for (const seg of rowSegs) {
      let bestCol = 0;
      let bestScore = -Infinity;

      for (let c = 0; c < numCols; c++) {
        const b = colBounds[c];
        const overlap = Math.min(b.maxX, seg.right) - Math.max(b.minX, seg.x);
        const dist = Math.abs(b.minX - seg.x);
        const score = overlap > 0 ? overlap + 100 - dist * 0.1 : -dist;
        if (score > bestScore) {
          bestScore = score;
          bestCol = c;
        }
      }

      if (cellSpans[bestCol].length > 0) {
        cellSpans[bestCol].push({
          text: ' ',
          bold: false,
          italic: false,
          mono: false,
          fontSize: seg.fontSize,
        });
      }
      cellSpans[bestCol].push(...seg.spans);
    }

    const isHeaderRow = rowIdx === 0 && rowSegs.some((s) => s.spans.some((sp) => sp.bold));

    return new TableRow({
      tableHeader: isHeaderRow,
      children: cellSpans.map((spans, cIdx) => {
        const runs =
          spans.length > 0
            ? spans.map(
                (sp) =>
                  new TextRun({
                    text: sanitizeWordText(sp.text),
                    bold: sp.bold || isHeaderRow,
                    italics: sp.italic,
                    font: sp.mono ? 'Courier New' : 'Calibri',
                    size: Math.round(Math.max(8, Math.min(20, sp.fontSize)) * 2),
                  })
              )
            : [new TextRun({ text: '' })];

        return new TableCell({
          width: { size: columnWidthsTwips[cIdx], type: WidthType.DXA },
          shading: isHeaderRow
            ? { fill: 'F1F5F9', type: ShadingType.CLEAR, color: 'auto' }
            : undefined,
          margins: { top: 70, bottom: 70, left: 100, right: 100 },
          borders: {
            top: thinBorder,
            bottom: thinBorder,
            left: thinBorder,
            right: thinBorder,
          },
          children: [
            new Paragraph({
              spacing: { before: 0, after: 0 },
              children: runs,
            }),
          ],
        });
      }),
    });
  });

  return new Table({
    width: { size: targetTwips, type: WidthType.DXA },
    columnWidths: columnWidthsTwips,
    rows: wordRows,
  });
}

function estimateBodyFontSize(lines: VisualLine[]): number {
  const counts = new Map<number, number>();
  for (const line of lines) {
    const rounded = Math.round(line.fontSize);
    const charLen = line.segments.reduce((s, seg) => s + seg.text.trim().length, 0);
    counts.set(rounded, (counts.get(rounded) || 0) + charLen);
  }
  let bestSize = 11;
  let bestWeight = -1;
  for (const [size, weight] of counts.entries()) {
    if (weight > bestWeight) {
      bestWeight = weight;
      bestSize = size;
    }
  }
  return Math.max(8, Math.min(16, bestSize));
}

function isListLine(text: string): boolean {
  const trimmed = text.trim();
  return (
    /^[•●○▪▫■□‣⁃◦\-–—*]\s+\S/.test(trimmed) ||
    /^(?:\(?\d{1,3}[.)]|[a-zA-Z][.)]|[ivxlcdmIVXLCDM]{1,5}[.)])\s+\S/.test(trimmed)
  );
}

function classifyHeadingLevel(
  line: VisualLine,
  text: string,
  bodyFontSize: number
): (typeof HeadingLevel)[keyof typeof HeadingLevel] | undefined {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 140 || isListLine(trimmed)) return undefined;

  const isMostlyBold = line.segments.every((seg) =>
    seg.spans.every((sp) => !sp.text.trim() || sp.bold)
  );
  const ratio = line.fontSize / bodyFontSize;

  if (ratio >= 1.5) return HeadingLevel.HEADING_1;
  if (ratio >= 1.24) return HeadingLevel.HEADING_2;
  if ((ratio >= 1.12 && isMostlyBold) || (isMostlyBold && trimmed.length <= 75 && !/[.,;]$/.test(trimmed))) {
    return HeadingLevel.HEADING_3;
  }
  return undefined;
}

function detectAlignment(
  seg: LineSegment,
  pageWidthPt: number,
  leftMarginPt: number,
  rightMarginPt: number
): (typeof AlignmentType)[keyof typeof AlignmentType] {
  const contentWidth = pageWidthPt - leftMarginPt - rightMarginPt;
  const segWidth = seg.right - seg.x;
  if (segWidth >= contentWidth * 0.78) return AlignmentType.LEFT;

  const pageCenter = pageWidthPt / 2;
  const segCenter = (seg.x + seg.right) / 2;
  const distFromCenter = Math.abs(segCenter - pageCenter);
  const leftGap = seg.x - leftMarginPt;
  const rightGap = pageWidthPt - rightMarginPt - seg.right;

  if (distFromCenter < 16 && leftGap > 24 && rightGap > 24 && Math.abs(leftGap - rightGap) < 32) {
    return AlignmentType.CENTER;
  }
  if (leftGap > contentWidth * 0.45 && Math.abs(rightGap) < 28) {
    return AlignmentType.RIGHT;
  }
  return AlignmentType.LEFT;
}

function spansToTextRuns(spans: StyledSpan[], isHeading: boolean): TextRun[] {
  const runs: TextRun[] = [];
  for (const sp of spans) {
    const clean = sanitizeWordText(sp.text);
    if (!clean) continue;
    runs.push(
      new TextRun({
        text: clean,
        bold: isHeading ? true : sp.bold,
        italics: sp.italic,
        font: sp.mono ? 'Courier New' : 'Calibri',
        size: Math.round(Math.max(8, Math.min(48, sp.fontSize)) * 2),
      })
    );
  }
  return runs.length > 0 ? runs : [new TextRun({ text: '' })];
}

function linesToWordParagraphs(
  lines: VisualLine[],
  pageWidthPt: number,
  bodyFontSize: number
): { paragraphs: Paragraph[]; previewLines: string[] } {
  if (lines.length === 0) return { paragraphs: [], previewLines: [] };

  const minX = Math.min(...lines.map((l) => l.segments[0].x));
  const maxRight = Math.max(...lines.map((l) => l.segments[l.segments.length - 1].right));
  const leftMarginPt = Math.max(24, Math.min(72, minX));
  const rightMarginPt = Math.max(24, Math.min(72, pageWidthPt - maxRight));
  const estContentRight = maxRight;

  // Group wrapped single-segment lines into flowing paragraphs
  const grouped: {
    lines: VisualLine[];
    heading?: (typeof HeadingLevel)[keyof typeof HeadingLevel];
    alignment: (typeof AlignmentType)[keyof typeof AlignmentType];
    isList: boolean;
    indentLeftTwips: number;
  }[] = [];

  for (const line of lines) {
    const fullText = line.segments.map((s) => s.text).join('   ').trim();
    if (!fullText) continue;

    const firstSeg = line.segments[0];
    const heading = line.segments.length === 1 ? classifyHeadingLevel(line, fullText, bodyFontSize) : undefined;
    const listItem = isListLine(fullText);
    const alignment =
      line.segments.length === 1
        ? detectAlignment(firstSeg, pageWidthPt, leftMarginPt, rightMarginPt)
        : AlignmentType.LEFT;
    const indentPt = Math.max(0, firstSeg.x - leftMarginPt);
    const indentLeftTwips = indentPt > 14 && alignment === AlignmentType.LEFT ? Math.round(indentPt * PT_TO_TWIPS) : 0;

    const prev = grouped[grouped.length - 1];
    let shouldMergeWithPrev = false;

    if (
      prev &&
      !prev.heading &&
      !heading &&
      !listItem &&
      prev.alignment === AlignmentType.LEFT &&
      alignment === AlignmentType.LEFT &&
      line.segments.length === 1 &&
      prev.lines[prev.lines.length - 1].segments.length === 1
    ) {
      const prevLine = prev.lines[prev.lines.length - 1];
      const prevSeg = prevLine.segments[0];
      const dy = line.y - prevLine.y;
      const xDiff = Math.abs(firstSeg.x - prevSeg.x);
      const prevTrim = prevSeg.text.trim();
      const prevEndsSentence = /[.!?:;]$/.test(prevTrim);
      const maxSingleLineStep = prevEndsSentence
        ? Math.max(prevLine.fontSize, line.fontSize) * 1.55
        : Math.max(prevLine.fontSize, line.fontSize) * 2.25;
      const prevReachedNearRight = prevSeg.right >= estContentRight - Math.max(45, (estContentRight - leftMarginPt) * 0.28);

      if (
        dy >= 0 &&
        dy <= maxSingleLineStep &&
        xDiff <= 14 &&
        (!prevEndsSentence || prevReachedNearRight)
      ) {
        shouldMergeWithPrev = true;
      }
    }

    if (shouldMergeWithPrev && prev) {
      prev.lines.push(line);
    } else {
      grouped.push({
        lines: [line],
        heading,
        alignment,
        isList: listItem,
        indentLeftTwips,
      });
    }
  }

  const paragraphs: Paragraph[] = [];
  const previewLines: string[] = [];

  for (const grp of grouped) {
    const mergedSpans: StyledSpan[] = [];
    let plainText = '';

    grp.lines.forEach((ln, idx) => {
      const segText = ln.segments.map((s) => s.text.trim()).join('   ');
      if (idx > 0 && plainText && !plainText.endsWith('-')) {
        plainText += ' ';
        mergedSpans.push({
          text: ' ',
          bold: false,
          italic: false,
          mono: false,
          fontSize: ln.fontSize,
        });
      }
      if (idx > 0 && plainText.endsWith('-')) {
        plainText = plainText.slice(0, -1);
      }
      plainText += segText;

      ln.segments.forEach((seg, sIdx) => {
        if (sIdx > 0) {
          mergedSpans.push({
            text: '    ',
            bold: false,
            italic: false,
            mono: false,
            fontSize: seg.fontSize,
          });
        }
        mergedSpans.push(...seg.spans);
      });
    });

    const cleanPlain = sanitizeWordText(plainText).trim();
    if (!cleanPlain) continue;
    previewLines.push(cleanPlain);

    paragraphs.push(
      new Paragraph({
        heading: grp.heading,
        alignment: grp.alignment,
        indent: grp.indentLeftTwips > 0 ? { left: grp.indentLeftTwips } : undefined,
        spacing: {
          before: grp.heading ? 160 : 40,
          after: grp.heading ? 80 : grp.isList ? 60 : 110,
          line: 276, // 1.15x comfortable Word line spacing
        },
        children: spansToTextRuns(mergedSpans, Boolean(grp.heading)),
      })
    );
  }

  return { paragraphs, previewLines };
}

async function renderPageToCanvas(page: any, targetScale: number): Promise<HTMLCanvasElement> {
  const baseVp = page.getViewport({ scale: 1 });
  // Prevent mobile/desktop browser OOM on massive poster PDFs
  const maxDim = 2400;
  const clampScale = Math.min(
    targetScale,
    maxDim / Math.max(baseVp.width, baseVp.height, 1)
  );
  const vp = page.getViewport({ scale: Math.max(1, clampScale) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
  }
  return canvas;
}

async function ocrCanvasToWordBlocks(
  worker: Tesseract.Worker,
  canvas: HTMLCanvasElement,
  pageWidthPt: number,
  pageHeightPt: number
): Promise<{ children: (Paragraph | Table)[]; previewLines: string[]; paragraphsCount: number }> {
  const result = await worker.recognize(canvas, {}, { text: true, blocks: true });
  const blocks = result?.data?.blocks || [];
  const scaleX = pageWidthPt / Math.max(1, canvas.width);
  const scaleY = pageHeightPt / Math.max(1, canvas.height);

  const syntheticLines: VisualLine[] = [];

  for (const block of blocks) {
    for (const para of block.paragraphs || []) {
      for (const ln of para.lines || []) {
        const lineText = sanitizeWordText(ln.text || '').replace(/\s+/g, ' ').trim();
        if (!lineText) continue;

        const bbox = ln.bbox || { x0: DEFAULT_MARGIN_PT / scaleX, y0: 40, x1: canvas.width * 0.8, y1: 60 };
        const xPt = bbox.x0 * scaleX;
        const rightPt = Math.max(xPt + 12, bbox.x1 * scaleX);
        const yPt = bbox.y1 * scaleY;
        const fontSize = Math.max(8, Math.min(28, (bbox.y1 - bbox.y0) * scaleY * 0.82));

        // Split wide gaps between words inside OCR line into table segments if present
        const words = (ln.words || []).filter((w) => sanitizeWordText(w.text || '').trim());
        const segments: LineSegment[] = [];

        if (words.length > 0) {
          let cur: LineSegment | null = null;
          let prevEnd = 0;

          for (const w of words) {
            const wText = sanitizeWordText(w.text).trim();
            if (!wText) continue;
            const wx0 = w.bbox.x0 * scaleX;
            const wx1 = Math.max(wx0 + 4, w.bbox.x1 * scaleX);
            const gap = cur ? wx0 - prevEnd : 0;

            if (!cur || gap > Math.max(16, fontSize * 1.8)) {
              if (cur) segments.push(cur);
              cur = {
                x: wx0,
                right: wx1,
                y: yPt,
                fontSize,
                text: wText,
                spans: [{ text: wText, bold: false, italic: false, mono: false, fontSize }],
              };
            } else {
              cur.text += ' ' + wText;
              cur.right = Math.max(cur.right, wx1);
              cur.spans[0].text += ' ' + wText;
            }
            prevEnd = wx1;
          }
          if (cur) segments.push(cur);
        } else {
          segments.push({
            x: xPt,
            right: rightPt,
            y: yPt,
            fontSize,
            text: lineText,
            spans: [{ text: lineText, bold: false, italic: false, mono: false, fontSize }],
          });
        }

        if (segments.length > 0) {
          syntheticLines.push({
            y: yPt,
            top: bbox.y0 * scaleY,
            bottom: yPt,
            fontSize,
            segments,
          });
        }
      }
    }
  }

  // Fallback if blocks array was empty but plain text exists
  if (syntheticLines.length === 0 && result?.data?.text) {
    const rawLines = sanitizeWordText(result.data.text)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const children = rawLines.map(
      (txt) =>
        new Paragraph({
          spacing: { after: 100, line: 276 },
          children: [new TextRun({ text: txt, font: 'Calibri', size: 22 })],
        })
    );
    return { children, previewLines: rawLines, paragraphsCount: children.length };
  }

  syntheticLines.sort((a, b) => a.y - b.y);
  const bodySize = estimateBodyFontSize(syntheticLines);
  const pageBlocks = segmentPageBlocks(syntheticLines, [], true);
  const contentWidthPt = Math.max(200, pageWidthPt - DEFAULT_MARGIN_PT * 2);

  const children: (Paragraph | Table)[] = [];
  const previewLines: string[] = [];
  let paragraphsCount = 0;
  let pendingLines: VisualLine[] = [];

  const flushLines = () => {
    if (pendingLines.length === 0) return;
    const { paragraphs, previewLines: pLines } = linesToWordParagraphs(pendingLines, pageWidthPt, bodySize);
    children.push(...paragraphs);
    previewLines.push(...pLines);
    paragraphsCount += paragraphs.length;
    pendingLines = [];
  };

  for (const block of pageBlocks) {
    if (block.kind === 'line') {
      pendingLines.push(block.line);
    } else if (block.kind === 'table') {
      flushLines();
      children.push(buildWordTable(block.rows, block.colBounds, contentWidthPt));
      children.push(new Paragraph({ spacing: { before: 40, after: 80 }, children: [] }));
      previewLines.push(block.rows.map((r) => r.map((c) => c.text.trim()).join(' | ')).join('\n'));
    }
  }
  flushLines();

  return { children, previewLines, paragraphsCount };
}

export async function convertPdfToWordDocx(options: PdfToWordOptions): Promise<PdfToWordResult> {
  const { pdfDocument, mode = 'smart', ocrLanguage = 'eng', onProgress } = options;
  const numPages: number = pdfDocument.numPages || 0;
  if (numPages === 0) {
    throw new Error('The PDF document has no pages.');
  }

  let ocrWorker: Tesseract.Worker | null = null;
  const getOcrWorker = async (): Promise<Tesseract.Worker> => {
    if (ocrWorker) return ocrWorker;
    onProgress?.(`Loading OCR engine (${ocrLanguage})...`, 12);
    ocrWorker = await Tesseract.createWorker(ocrLanguage, OEM.LSTM_ONLY, {
      cachePath: 'tessdata-v7-best-int',
      cacheMethod: 'write',
      errorHandler: (err) => console.error('PDF-to-Word OCR error:', err),
    });
    await ocrWorker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
      preserve_interword_spaces: '1',
    });
    return ocrWorker;
  };

  const sections: {
    properties: {
      page: {
        size: { width: number; height: number };
        margin: { top: number; bottom: number; left: number; right: number };
      };
    };
    children: (Paragraph | Table)[];
  }[] = [];

  const previewChunks: string[] = [];
  const stats: PdfToWordStats = {
    pages: numPages,
    paragraphs: 0,
    tables: 0,
    images: 0,
    ocrPages: 0,
  };

  try {
    for (let pageIdx = 1; pageIdx <= numPages; pageIdx++) {
      const basePct = Math.round(((pageIdx - 1) / numPages) * 85) + 5;
      onProgress?.(`Analyzing page ${pageIdx} of ${numPages}...`, basePct);

      const page = await pdfDocument.getPage(pageIdx);
      const viewport = page.getViewport({ scale: 1 });
      const pageWidthPt = Math.max(200, viewport.width);
      const pageHeightPt = Math.max(200, viewport.height);

      // EXACT VISUAL MODE: High-DPI snapshot fitted cleanly inside Word page + extracted text in preview
      if (mode === 'exact') {
        onProgress?.(`Rendering exact layout for page ${pageIdx} of ${numPages}...`, basePct + 2);
        const canvas = await renderPageToCanvas(page, 2.5);
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        const textContent = await page.getTextContent();
        const { items, rawJoined } = extractRawItems(textContent, viewport);

        const marginPt = 18;
        const availW = pageWidthPt - marginPt * 2;
        const availH = pageHeightPt - marginPt * 2;
        const scale = Math.min(availW / pageWidthPt, availH / pageHeightPt);
        const imgPxW = Math.round(pageWidthPt * scale * PT_TO_PX_96);
        const imgPxH = Math.round(pageHeightPt * scale * PT_TO_PX_96);

        const pageChildren: (Paragraph | Table)[] = [];
        if (blob) {
          const pngBytes = new Uint8Array(await blob.arrayBuffer());
          pageChildren.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 0, after: 0 },
              children: [
                new ImageRun({
                  type: 'png',
                  data: pngBytes,
                  transformation: { width: imgPxW, height: imgPxH },
                }),
              ],
            })
          );
          stats.images += 1;
        } else {
          pageChildren.push(new Paragraph({ children: [new TextRun('')] }));
        }

        const pageText = items.map((i) => i.str).join(' ').trim() || sanitizeWordText(rawJoined).trim();
        previewChunks.push(
          `--- Page ${pageIdx} ---\n${pageText || '[Rendered visual page embedded in Word document]'}`
        );

        sections.push({
          properties: {
            page: {
              size: {
                width: Math.round(pageWidthPt * PT_TO_TWIPS),
                height: Math.round(pageHeightPt * PT_TO_TWIPS),
              },
              margin: {
                top: Math.round(marginPt * PT_TO_TWIPS),
                bottom: Math.round(marginPt * PT_TO_TWIPS),
                left: Math.round(marginPt * PT_TO_TWIPS),
                right: Math.round(marginPt * PT_TO_TWIPS),
              },
            },
          },
          children: pageChildren,
        });
        continue;
      }

      // SMART / OCR MODE
      const textContent = mode === 'ocr' ? null : await page.getTextContent();
      const { items: rawItems, rawJoined } = textContent
        ? extractRawItems(textContent, viewport)
        : { items: [], rawJoined: '' };

      const meaningfulWords = rawItems
        .map((i) => i.str)
        .join(' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean).length;
      const garbled = isExtractedTextGarbled(rawJoined);

      const { images, hasFullPageImage } =
        mode === 'ocr' ? { images: [], hasFullPageImage: true } : await extractPageImages(page, viewport);

      const needsOcr =
        mode === 'ocr' ||
        garbled ||
        meaningfulWords === 0 ||
        (meaningfulWords < 12 && hasFullPageImage);

      const contentWidthPt = Math.max(200, pageWidthPt - DEFAULT_MARGIN_PT * 2);
      const maxImageWidthPt = contentWidthPt;
      const maxImageHeightPt = Math.max(180, pageHeightPt - DEFAULT_MARGIN_PT * 2);

      let pageChildren: (Paragraph | Table)[] = [];
      let pagePreviewText = '';

      if (needsOcr && typeof document !== 'undefined') {
        onProgress?.(`Running OCR on page ${pageIdx} of ${numPages}...`, basePct + 3);
        const worker = await getOcrWorker();
        const canvas = await renderPageToCanvas(page, 2.8);
        const ocrRes = await ocrCanvasToWordBlocks(worker, canvas, pageWidthPt, pageHeightPt);

        // If OCR recovered text, use it cleanly; otherwise fall back to embedding the page render so nothing is lost
        if (ocrRes.children.length > 0) {
          pageChildren = ocrRes.children;
          pagePreviewText = ocrRes.previewLines.join('\n');
          stats.paragraphs += ocrRes.paragraphsCount;
          stats.ocrPages += 1;

          // Also keep non-full-page figures (logos/stamps/photos) if page wasn't a pure full-page scan
          if (!hasFullPageImage && images.length > 0) {
            for (const img of images) {
              const fit = Math.min(1, maxImageWidthPt / img.width, maxImageHeightPt / img.height);
              pageChildren.push(
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 100, after: 120 },
                  children: [
                    new ImageRun({
                      type: 'png',
                      data: img.pngBytes,
                      transformation: {
                        width: Math.max(16, Math.round(img.width * fit * PT_TO_PX_96)),
                        height: Math.max(16, Math.round(img.height * fit * PT_TO_PX_96)),
                      },
                    }),
                  ],
                })
              );
              stats.images += 1;
            }
          }
        } else if (rawItems.length > 0 && !garbled) {
          // Keep whatever native text was present
          const reordered = reorderTwoColumnProseIfNeeded(rawItems, pageWidthPt);
          const lines = buildVisualLines(reordered);
          const bodySize = estimateBodyFontSize(lines);
          const { paragraphs, previewLines } = linesToWordParagraphs(lines, pageWidthPt, bodySize);
          pageChildren = paragraphs;
          pagePreviewText = previewLines.join('\n');
          stats.paragraphs += paragraphs.length;
        } else {
          // Pure illustration/drawing page with no recognizable text: preserve page visually so nothing is missing
          const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
          if (blob) {
            const fit = Math.min(maxImageWidthPt / pageWidthPt, maxImageHeightPt / pageHeightPt);
            pageChildren.push(
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new ImageRun({
                    type: 'png',
                    data: new Uint8Array(await blob.arrayBuffer()),
                    transformation: {
                      width: Math.max(32, Math.round(pageWidthPt * fit * PT_TO_PX_96)),
                      height: Math.max(32, Math.round(pageHeightPt * fit * PT_TO_PX_96)),
                    },
                  }),
                ],
              })
            );
            stats.images += 1;
            pagePreviewText = '[Visual artwork / diagram preserved as image]';
          }
        }
      } else {
        // Native digital text + structured tables + embedded images
        const reordered = reorderTwoColumnProseIfNeeded(rawItems, pageWidthPt);
        const visualLines = buildVisualLines(reordered);
        const bodySize = estimateBodyFontSize(visualLines);
        // Only skip full-page background scans if there is substantial text overlaid on top
        const skipFullPage = meaningfulWords >= 12 && hasFullPageImage;
        const pageBlocks = segmentPageBlocks(visualLines, images, skipFullPage);

        const previewLines: string[] = [];
        let pendingLines: VisualLine[] = [];

        const flushPending = () => {
          if (pendingLines.length === 0) return;
          const { paragraphs, previewLines: pLines } = linesToWordParagraphs(
            pendingLines,
            pageWidthPt,
            bodySize
          );
          pageChildren.push(...paragraphs);
          previewLines.push(...pLines);
          stats.paragraphs += paragraphs.length;
          pendingLines = [];
        };

        for (const block of pageBlocks) {
          if (block.kind === 'line') {
            pendingLines.push(block.line);
          } else if (block.kind === 'table') {
            flushPending();
            pageChildren.push(buildWordTable(block.rows, block.colBounds, contentWidthPt));
            pageChildren.push(new Paragraph({ spacing: { before: 40, after: 80 }, children: [] }));
            stats.tables += 1;
            previewLines.push(block.rows.map((r) => r.map((c) => c.text.trim()).join(' | ')).join('\n'));
          } else if (block.kind === 'image') {
            flushPending();
            const img = block.image;
            const fit = Math.min(1, maxImageWidthPt / img.width, maxImageHeightPt / img.height);
            const imgAlignment =
              Math.abs((img.x + img.width / 2) - pageWidthPt / 2) < 40
                ? AlignmentType.CENTER
                : AlignmentType.LEFT;
            pageChildren.push(
              new Paragraph({
                alignment: imgAlignment,
                spacing: { before: 80, after: 100 },
                children: [
                  new ImageRun({
                    type: 'png',
                    data: img.pngBytes,
                    transformation: {
                      width: Math.max(16, Math.round(img.width * fit * PT_TO_PX_96)),
                      height: Math.max(16, Math.round(img.height * fit * PT_TO_PX_96)),
                    },
                  }),
                ],
              })
            );
            stats.images += 1;
          }
        }
        flushPending();

        pagePreviewText = previewLines.join('\n');
      }

      if (pageChildren.length === 0) {
        pageChildren.push(new Paragraph({ children: [new TextRun('')] }));
      }

      previewChunks.push(`--- Page ${pageIdx} ---\n${pagePreviewText || '(Blank page)'}`);

      sections.push({
        properties: {
          page: {
            size: {
              width: Math.round(pageWidthPt * PT_TO_TWIPS),
              height: Math.round(pageHeightPt * PT_TO_TWIPS),
            },
            margin: {
              top: Math.round(DEFAULT_MARGIN_PT * PT_TO_TWIPS),
              bottom: Math.round(DEFAULT_MARGIN_PT * PT_TO_TWIPS),
              left: Math.round(DEFAULT_MARGIN_PT * PT_TO_TWIPS),
              right: Math.round(DEFAULT_MARGIN_PT * PT_TO_TWIPS),
            },
          },
        },
        children: pageChildren,
      });
    }
  } finally {
    if (ocrWorker) {
      try {
        await ocrWorker.terminate();
      } catch {
        // ignore cleanup error
      }
    }
  }

  // Merge sections that share identical page dimensions using PageBreaks to keep Word editing seamless,
  // while starting a new Word section only when orientation/page-size changes (e.g. Portrait -> Landscape).
  const mergedSections: typeof sections = [];
  for (const sec of sections) {
    const prev = mergedSections[mergedSections.length - 1];
    if (
      prev &&
      Math.abs(prev.properties.page.size.width - sec.properties.page.size.width) < 40 &&
      Math.abs(prev.properties.page.size.height - sec.properties.page.size.height) < 40 &&
      Math.abs(prev.properties.page.margin.top - sec.properties.page.margin.top) < 20
    ) {
      prev.children.push(new Paragraph({ children: [new PageBreak()] }), ...sec.children);
    } else {
      mergedSections.push({
        properties: sec.properties,
        children: [...sec.children],
      });
    }
  }

  onProgress?.('Building Word (.docx) package...', 94);
  const doc = new Document({
    creator: 'LoveYouTools PDF to Word',
    description: 'Converted from PDF to editable Microsoft Word (.docx)',
    styles: {
      default: {
        document: {
          run: {
            font: 'Calibri',
            size: 22, // 11pt default
          },
        },
      },
    },
    sections: mergedSections,
  });

  const blob = await Packer.toBlob(doc);
  onProgress?.('Done!', 100);

  return {
    blob,
    previewText: previewChunks.join('\n\n'),
    stats,
  };
}
