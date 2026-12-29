import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlignTable,
  WidthType,
} from 'docx';
import * as pdfjsLib from 'pdfjs-dist';
import Tesseract, { OEM, PSM } from 'tesseract.js';

export type PdfToWordMode = 'smart' | 'ocr' | 'exact';
export type EditableAlign = 'left' | 'center' | 'right';

export interface PdfToWordStats {
  pages: number;
  paragraphs: number;
  tables: number;
  images: number;
  ocrPages: number;
}

export interface EditableSpan {
  id: string;
  text: string;
  bold: boolean;
  italic: boolean;
  mono: boolean;
  fontSize: number;
  colorHex?: string; // 6-char hex uppercase e.g. 'DC2626', undefined = black/default
}

export interface EditableParagraphBlock {
  id: string;
  kind: 'paragraph';
  spans: EditableSpan[];
  headingLevel?: 1 | 2 | 3;
  alignment: EditableAlign;
  indentLeftPt?: number;
  spaceBeforeTwips?: number;
  spaceAfterTwips?: number;
  bottomBorderColor?: string;
}

export interface EditableTableCell {
  id: string;
  widthTwips: number;
  backgroundFill?: string;
  borderColor?: string;
  borderStyle?: 'single' | 'dashed';
  noBorders?: boolean;
  verticalAlign?: 'top' | 'center' | 'bottom';
  blocks: EditableWordBlock[];
}

export interface EditableTableBlock {
  id: string;
  kind: 'table';
  columnWidthsTwips: number[];
  totalWidthTwips: number;
  borderless: boolean;
  isLayoutColumns?: boolean;
  rows: {
    id: string;
    isHeader?: boolean;
    cells: EditableTableCell[];
  }[];
}

export interface EditableImageBlock {
  id: string;
  kind: 'image';
  pngBytes: Uint8Array;
  previewDataUrl: string;
  widthPx: number;
  heightPx: number;
  alignment: EditableAlign;
}

export interface EditableDividerBlock {
  id: string;
  kind: 'divider';
  colorHex: string;
  dashed?: boolean;
}

export type EditableWordBlock =
  | EditableParagraphBlock
  | EditableTableBlock
  | EditableImageBlock
  | EditableDividerBlock;

export interface ExactDetectedTextRegion {
  id: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  text: string;
  fontSizePt: number;
  bold: boolean;
  italic: boolean;
  colorHex?: string;
  bgHex?: string;
}

export interface ExactTextAnnotation {
  id: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  text: string;
  fontSizePt: number;
  bold: boolean;
  italic: boolean;
  colorHex: string;
  bgHex?: string;
  align: EditableAlign;
}

export interface ExactDetectedImageRegion {
  id: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  previewDataUrl: string;
  bgHex: string;
  label: string;
}

export interface ExactImageAnnotation {
  id: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  origXPct?: number;
  origYPct?: number;
  origWPct?: number;
  origHPct?: number;
  origBgHex?: string;
  imageDataUrl: string;
  pngBytes: Uint8Array;
  hidden?: boolean;
  maskOriginal?: boolean;
  label?: string;
}

export interface EditableWordPage {
  pageNumber: number;
  pageWidthPt: number;
  pageHeightPt: number;
  marginTopPt: number;
  marginBottomPt: number;
  marginLeftPt: number;
  marginRightPt: number;
  isOcrPage: boolean;
  isExactSnapshot?: boolean;
  snapshotPngBytes?: Uint8Array;
  snapshotDataUrl?: string;
  detectedTextRegions?: ExactDetectedTextRegion[];
  textAnnotations?: ExactTextAnnotation[];
  detectedImageRegions?: ExactDetectedImageRegion[];
  imageAnnotations?: ExactImageAnnotation[];
  blocks: EditableWordBlock[];
}

export interface EditableWordDocument {
  pages: EditableWordPage[];
}

export interface PdfToWordResult {
  blob: Blob;
  previewText: string;
  stats: PdfToWordStats;
  editableDoc: EditableWordDocument;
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
  y: number; // baseline Y in viewport scale=1 coords
  top: number;
  bottom: number;
  right: number;
  width: number;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  mono: boolean;
  colorHex?: string;
  hasEOL: boolean;
}

interface LineSegment {
  x: number;
  right: number;
  y: number;
  fontSize: number;
  text: string;
  spans: Omit<EditableSpan, 'id'>[];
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
  previewDataUrl: string;
  isFullPage: boolean;
}

interface VectorLine {
  orientation: 'horizontal' | 'vertical';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  colorHex: string;
  thickness: number;
  dashed?: boolean;
}

interface VectorBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  hasFill: boolean;
  fillHex?: string;
  hasStroke: boolean;
  strokeHex?: string;
  dashed?: boolean;
}

interface RectBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface PageRegionData {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  items: RawTextItem[];
  images: ExtractedImageBlock[];
  hLines: VectorLine[];
  vLines: VectorLine[];
  boxes: VectorBox[];
}

const DEFAULT_MARGIN_PT = 36;
const PT_TO_TWIPS = 20;
const PT_TO_PX_96 = 96 / 72;

let idCounter = 0;
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${idCounter}`;
}

/**
 * Converts Uint8Array to a compact base64 PNG Data URL for preview rendering.
 */
function uint8ToDataUrl(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return `data:image/png;base64,${btoa(binary)}`;
}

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
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < ligatureNormalized.length ? ligatureNormalized.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += ligatureNormalized[i] + ligatureNormalized[i + 1];
        i++;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      continue;
    }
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

  const printableAscii = trimmed.replace(/[^\x21-\x7e]/g, '');
  if (printableAscii.length === trimmed.length && trimmed.length >= 25) {
    const alnumCount = (printableAscii.match(/[a-zA-Z0-9]/g) || []).length;
    if (alnumCount / trimmed.length < 0.28) {
      return true;
    }
  }
  return false;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return [clamp(r), clamp(g), clamp(b)]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function parseColorArgToHex(arg: any): string | undefined {
  if (!arg) return undefined;
  if (typeof arg === 'string') {
    const hexMatch = arg.trim().match(/^#?([0-9a-fA-F]{6})$/);
    if (hexMatch) return hexMatch[1].toUpperCase();
    const shortHex = arg.trim().match(/^#?([0-9a-fA-F]{3})$/);
    if (shortHex) {
      const [a, b, c] = shortHex[1].split('');
      return `${a}${a}${b}${b}${c}${c}`.toUpperCase();
    }
    const rgbMatch = arg.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
    if (rgbMatch) {
      return rgbToHex(Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3]));
    }
    return undefined;
  }
  if (Array.isArray(arg) || ArrayBuffer.isView(arg)) {
    const arr = Array.from(arg as ArrayLike<number>);
    if (arr.length >= 3) {
      const isNorm = arr.slice(0, 3).every((v) => v <= 1);
      return rgbToHex(
        isNorm ? arr[0] * 255 : arr[0],
        isNorm ? arr[1] * 255 : arr[1],
        isNorm ? arr[2] * 255 : arr[2]
      );
    }
  }
  return undefined;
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
    // ignore and fallback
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
      for (let i = 0; i < pixelCount; i++) {
        const v = src[i];
        const idx = i * 4;
        rgba[idx] = v;
        rgba[idx + 1] = v;
        rgba[idx + 2] = v;
        rgba[idx + 3] = 255;
      }
    } else if (kind === 2 || src.length === pixelCount * 3) {
      for (let i = 0, s = 0; i < pixelCount; i++, s += 3) {
        const idx = i * 4;
        rgba[idx] = src[s];
        rgba[idx + 1] = src[s + 1];
        rgba[idx + 2] = src[s + 2];
        rgba[idx + 3] = 255;
      }
    } else if (src.length >= pixelCount * 4) {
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

/**
 * Renders a PDF page once onto an offscreen canvas with white background.
 */
async function renderPageToCanvas(page: any, targetScale: number, maxDim = 2200): Promise<HTMLCanvasElement> {
  const baseVp = page.getViewport({ scale: 1 });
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
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
  }
  return canvas;
}

/**
 * Samples the true ink color of a rendered text item from the reference page canvas.
 * Handles RGB, CMYK, Gray, Indexed, and Form XObject colorspaces cleanly,
 * returning undefined for standard near-black ink and 6-char hex for colored/white ink.
 */
function sampleInkColorFromCanvas(
  ctx: CanvasRenderingContext2D | null,
  canvasWidth: number,
  canvasHeight: number,
  pageWidthPt: number,
  pageHeightPt: number,
  rect: { x0: number; y0: number; x1: number; y1: number }
): string | undefined {
  if (!ctx || canvasWidth < 4 || canvasHeight < 4) return undefined;
  const sx = canvasWidth / Math.max(1, pageWidthPt);
  const sy = canvasHeight / Math.max(1, pageHeightPt);

  const px0 = Math.max(0, Math.floor(rect.x0 * sx));
  const py0 = Math.max(0, Math.floor(rect.y0 * sy));
  const px1 = Math.min(canvasWidth, Math.ceil(rect.x1 * sx));
  const py1 = Math.min(canvasHeight, Math.ceil(rect.y1 * sy));
  const w = px1 - px0;
  const h = py1 - py0;
  if (w < 2 || h < 2) return undefined;

  try {
    const data = ctx.getImageData(px0, py0, w, h).data;
    // Estimate local background from corner/border pixels
    const borderSamples: [number, number, number][] = [];
    for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 4))) {
      const topIdx = x * 4;
      const botIdx = ((h - 1) * w + x) * 4;
      borderSamples.push([data[topIdx], data[topIdx + 1], data[topIdx + 2]]);
      borderSamples.push([data[botIdx], data[botIdx + 1], data[botIdx + 2]]);
    }
    const bgR = borderSamples.reduce((s, c) => s + c[0], 0) / Math.max(1, borderSamples.length);
    const bgG = borderSamples.reduce((s, c) => s + c[1], 0) / Math.max(1, borderSamples.length);
    const bgB = borderSamples.reduce((s, c) => s + c[2], 0) / Math.max(1, borderSamples.length);
    const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;

    let bestScore = -1;
    let bestR = 0;
    let bestG = 0;
    let bestB = 0;

    const step = w * h > 1600 ? 2 : 1;
    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        const idx = (y * w + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const distBg = Math.hypot(r - bgR, g - bgG, b - bgB);
        if (distBg < 45) continue;

        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const chroma = maxC - minC;
        const score = distBg + chroma * 1.4;
        if (score > bestScore) {
          bestScore = score;
          bestR = r;
          bestG = g;
          bestB = b;
        }
      }
    }

    if (bestScore < 0) return undefined;

    const inkLum = 0.299 * bestR + 0.587 * bestG + 0.114 * bestB;
    const chroma = Math.max(bestR, bestG, bestB) - Math.min(bestR, bestG, bestB);

    // Light ink on dark background
    if (bgLum < 125 && inkLum > 195 && chroma < 38) {
      return 'FFFFFF';
    }
    // Standard black / charcoal text -> leave default black in Word
    if (inkLum < 68 && chroma < 28) {
      return undefined;
    }
    // Ignore near-white pixels on white background
    if (bgLum > 200 && inkLum > 215 && chroma < 25) {
      return undefined;
    }
    return rgbToHex(bestR, bestG, bestB);
  } catch {
    return undefined;
  }
}

function sampleBgColorFromCanvas(
  ctx: CanvasRenderingContext2D | null,
  canvasWidth: number,
  canvasHeight: number,
  pageWidthPt: number,
  pageHeightPt: number,
  rect: { x0: number; y0: number; x1: number; y1: number }
): string {
  if (!ctx || canvasWidth < 4 || canvasHeight < 4) return 'FFFFFF';
  const sx = canvasWidth / Math.max(1, pageWidthPt);
  const sy = canvasHeight / Math.max(1, pageHeightPt);
  const px0 = Math.max(0, Math.floor(rect.x0 * sx));
  const py0 = Math.max(0, Math.floor(rect.y0 * sy));
  const px1 = Math.min(canvasWidth, Math.ceil(rect.x1 * sx));
  const py1 = Math.min(canvasHeight, Math.ceil(rect.y1 * sy));
  const w = px1 - px0;
  const h = py1 - py0;
  if (w < 2 || h < 2) return 'FFFFFF';
  try {
    const data = ctx.getImageData(px0, py0, w, h).data;
    // Sample edge/corner pixels and pick brightest/most neutral cluster as background
    const samples: [number, number, number][] = [];
    for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 5))) {
      const top = x * 4;
      const bot = ((h - 1) * w + x) * 4;
      samples.push([data[top], data[top + 1], data[top + 2]]);
      samples.push([data[bot], data[bot + 1], data[bot + 2]]);
    }
    samples.sort((a, b) => (b[0] + b[1] + b[2]) - (a[0] + a[1] + a[2]));
    const pick = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.25))];
    if (!pick) return 'FFFFFF';
    if (pick[0] > 238 && pick[1] > 238 && pick[2] > 238) return 'FFFFFF';
    return rgbToHex(pick[0], pick[1], pick[2]);
  } catch {
    return 'FFFFFF';
  }
}

function rectsOverlap(a: RectBox, b: RectBox, margin = 0): boolean {
  return (
    a.x0 - margin <= b.x1 &&
    a.x1 + margin >= b.x0 &&
    a.y0 - margin <= b.y1 &&
    a.y1 + margin >= b.y0
  );
}

/**
 * Crops contiguous non-text vector graphic clusters (QR codes, emblems, logos, stamps)
 * directly from the rendered page canvas at high resolution.
 */
async function cropVectorClustersFromCanvas(
  vectorInkRects: RectBox[],
  textItems: RawTextItem[],
  existingImages: ExtractedImageBlock[],
  pageCanvas: HTMLCanvasElement,
  pageWidthPt: number,
  pageHeightPt: number
): Promise<ExtractedImageBlock[]> {
  if (vectorInkRects.length === 0) return [];

  // Filter out tiny hairlines or huge page borders, and skip rects overlapping text
  const textBoxes: RectBox[] = textItems.map((it) => ({
    x0: it.x - 1,
    y0: it.top - 1,
    x1: it.right + 1,
    y1: it.bottom + 1,
  }));

  const candidateRects = vectorInkRects.filter((r) => {
    const w = r.x1 - r.x0;
    const h = r.y1 - r.y0;
    if (w < 0.6 || h < 0.6) return false;
    if (w > pageWidthPt * 0.85 && h > pageHeightPt * 0.85) return false;
    // Skip isolated long hairline rules already handled as VectorLine
    if ((h <= 3.2 && w >= 28) || (w <= 3.2 && h >= 28)) return false;
    // Skip if already inside an extracted raster image
    const insideRaster = existingImages.some(
      (img) =>
        !img.isFullPage &&
        r.x0 >= img.x - 3 &&
        r.x1 <= img.x + img.width + 3 &&
        r.y0 >= img.y - 3 &&
        r.y1 <= img.y + img.height + 3
    );
    if (insideRaster) return false;
    // Skip if heavily overlapping text
    if (textBoxes.some((tb) => rectsOverlap(r, tb, 0.5))) return false;
    return true;
  });

  if (candidateRects.length === 0) return [];

  // Union nearby vector rects (e.g. QR modules / vector emblem paths) into single graphic bounds
  const clusters: { box: RectBox; count: number }[] = [];
  for (const r of candidateRects) {
    clusters.push({ box: { ...r }, count: 1 });
  }

  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        if (rectsOverlap(clusters[i].box, clusters[j].box, 5.5)) {
          clusters[i].box = {
            x0: Math.min(clusters[i].box.x0, clusters[j].box.x0),
            y0: Math.min(clusters[i].box.y0, clusters[j].box.y0),
            x1: Math.max(clusters[i].box.x1, clusters[j].box.x1),
            y1: Math.max(clusters[i].box.y1, clusters[j].box.y1),
          };
          clusters[i].count += clusters[j].count;
          clusters.splice(j, 1);
          merged = true;
          break;
        }
      }
      if (merged) break;
    }
  }

  const sx = pageCanvas.width / Math.max(1, pageWidthPt);
  const sy = pageCanvas.height / Math.max(1, pageHeightPt);
  const croppedImages: ExtractedImageBlock[] = [];

  for (const cl of clusters) {
    const w = cl.box.x1 - cl.box.x0;
    const h = cl.box.y1 - cl.box.y0;
    // Require a meaningful visual element (QR code, emblem, logo, stamp, or handwritten vector signature)
    if (w < 14 || h < 10 || w * h < 200) continue;
    if (cl.count < 2 && (w < 22 || h < 14)) continue;
    if (w > pageWidthPt * 0.72 && h > pageHeightPt * 0.72) continue;
    // Ensure cluster does not accidentally swallow real text blocks
    const overlapsText = textBoxes.some((tb) => {
      const ix = Math.max(0, Math.min(cl.box.x1, tb.x1) - Math.max(cl.box.x0, tb.x0));
      const iy = Math.max(0, Math.min(cl.box.y1, tb.y1) - Math.max(cl.box.y0, tb.y0));
      const tbArea = Math.max(1, (tb.x1 - tb.x0) * (tb.y1 - tb.y0));
      return ix * iy > Math.min(28, tbArea * 0.35);
    });
    if (overlapsText) continue;

    // Avoid duplicating raster images
    const dupRaster = existingImages.some((img) => {
      if (img.isFullPage) return false;
      const boxImg: RectBox = { x0: img.x, y0: img.y, x1: img.x + img.width, y1: img.y + img.height };
      return rectsOverlap(cl.box, boxImg, 2);
    });
    if (dupRaster) continue;

    const pad = 2;
    const px0 = Math.max(0, Math.floor((cl.box.x0 - pad) * sx));
    const py0 = Math.max(0, Math.floor((cl.box.y0 - pad) * sy));
    const px1 = Math.min(pageCanvas.width, Math.ceil((cl.box.x1 + pad) * sx));
    const py1 = Math.min(pageCanvas.height, Math.ceil((cl.box.y1 + pad) * sy));
    const cw = px1 - px0;
    const ch = py1 - py0;
    if (cw < 16 || ch < 16) continue;

    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = cw;
    cropCanvas.height = ch;
    const cctx = cropCanvas.getContext('2d');
    if (!cctx) continue;
    cctx.fillStyle = '#ffffff';
    cctx.fillRect(0, 0, cw, ch);
    cctx.drawImage(pageCanvas, px0, py0, cw, ch, 0, 0, cw, ch);

    const blob = await new Promise<Blob | null>((resolve) => cropCanvas.toBlob(resolve, 'image/png'));
    if (!blob) continue;
    const pngBytes = new Uint8Array(await blob.arrayBuffer());
    croppedImages.push({
      x: Math.max(0, cl.box.x0 - pad),
      y: Math.max(0, cl.box.y0 - pad),
      width: w + pad * 2,
      height: h + pad * 2,
      pngBytes,
      previewDataUrl: uint8ToDataUrl(pngBytes),
      isFullPage: false,
    });
  }

  return croppedImages;
}

/**
 * Extracts raster images, vector horizontal/vertical lines, card/table boxes,
 * and non-text vector graphic shapes (QR codes, emblems, logos) with full Form XObject CTM tracking.
 */
async function extractPageVisualElements(
  page: any,
  viewport: any,
  textItems: RawTextItem[],
  pageCanvas: HTMLCanvasElement
): Promise<{
  images: ExtractedImageBlock[];
  hasFullPageImage: boolean;
  hLines: VectorLine[];
  vLines: VectorLine[];
  boxes: VectorBox[];
}> {
  const images: ExtractedImageBlock[] = [];
  const hLines: VectorLine[] = [];
  const vLines: VectorLine[] = [];
  const boxes: VectorBox[] = [];
  const vectorInkRects: RectBox[] = [];
  let hasFullPageImage = false;

  if (typeof document === 'undefined' || typeof page.getOperatorList !== 'function') {
    return { images, hasFullPageImage, hLines, vLines, boxes };
  }

  try {
    const opList = await page.getOperatorList();
    const OPS = pdfjsLib.OPS;

    interface GraphicState {
      ctm: number[];
      fillHex: string;
      strokeHex: string;
      dashed: boolean;
    }

    const stack: GraphicState[] = [];
    let state: GraphicState = {
      ctm: [1, 0, 0, 1, 0, 0],
      fillHex: 'FFFFFF',
      strokeHex: 'CBD5E1',
      dashed: false,
    };

    const seenImgBoxes: { x: number; y: number; w: number; h: number }[] = [];

    const paintOps = new Set<number>([
      OPS.stroke,
      OPS.closeStroke,
      OPS.fill,
      OPS.eoFill,
      OPS.fillStroke,
      OPS.eoFillStroke,
      OPS.closeFillStroke,
      OPS.closeEOFillStroke,
    ]);
    const strokeOps = new Set<number>([
      OPS.stroke,
      OPS.closeStroke,
      OPS.fillStroke,
      OPS.eoFillStroke,
      OPS.closeFillStroke,
      OPS.closeEOFillStroke,
    ]);
    const fillOps = new Set<number>([
      OPS.fill,
      OPS.eoFill,
      OPS.fillStroke,
      OPS.eoFillStroke,
      OPS.closeFillStroke,
      OPS.closeEOFillStroke,
    ]);

    for (let i = 0; i < opList.fnArray.length; i++) {
      const fn = opList.fnArray[i];
      const args = opList.argsArray[i];

      if (fn === OPS.save) {
        stack.push({ ...state, ctm: [...state.ctm] });
      } else if (fn === OPS.restore) {
        state = stack.pop() || {
          ctm: [1, 0, 0, 1, 0, 0],
          fillHex: 'FFFFFF',
          strokeHex: 'CBD5E1',
          dashed: false,
        };
      } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
        state.ctm = multiplyMatrices(state.ctm, args);
      } else if (fn === OPS.paintFormXObjectBegin) {
        stack.push({ ...state, ctm: [...state.ctm] });
        if (Array.isArray(args?.[0]) && args[0].length >= 6) {
          state.ctm = multiplyMatrices(state.ctm, args[0]);
        }
      } else if (fn === OPS.paintFormXObjectEnd) {
        state = stack.pop() || {
          ctm: [1, 0, 0, 1, 0, 0],
          fillHex: 'FFFFFF',
          strokeHex: 'CBD5E1',
          dashed: false,
        };
      } else if (fn === OPS.setDash) {
        const dashArray = args?.[0];
        state.dashed = Array.isArray(dashArray) && dashArray.length > 0;
      } else if (fn === OPS.setFillRGBColor) {
        const hex = parseColorArgToHex(args?.length === 3 ? args : args?.[0]);
        if (hex) state.fillHex = hex;
      } else if (fn === OPS.setStrokeRGBColor) {
        const hex = parseColorArgToHex(args?.length === 3 ? args : args?.[0]);
        if (hex) state.strokeHex = hex;
      } else if (fn === OPS.setFillGray && typeof args?.[0] === 'number') {
        const g = Math.round((args[0] <= 1 ? args[0] * 255 : args[0]));
        state.fillHex = rgbToHex(g, g, g);
      } else if (fn === OPS.setStrokeGray && typeof args?.[0] === 'number') {
        const g = Math.round((args[0] <= 1 ? args[0] * 255 : args[0]));
        state.strokeHex = rgbToHex(g, g, g);
      } else if (
        fn === OPS.paintImageXObject ||
        fn === OPS.paintInlineImageXObject ||
        fn === OPS.paintImageMaskXObject
      ) {
        const combined = multiplyMatrices(viewport.transform, state.ctm);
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

        if (boxW < 8 || boxH < 8) continue;

        const isFullPage = boxW >= viewport.width * 0.84 && boxH >= viewport.height * 0.84;
        if (isFullPage) hasFullPageImage = true;

        const isDuplicate = seenImgBoxes.some(
          (b) =>
            Math.abs(b.x - minX) < 3 &&
            Math.abs(b.y - minY) < 3 &&
            Math.abs(b.w - boxW) < 4 &&
            Math.abs(b.h - boxH) < 4
        );
        if (isDuplicate) continue;
        seenImgBoxes.push({ x: minX, y: minY, w: boxW, h: boxH });

        const isTransformedOrMask =
          fn === OPS.paintImageMaskXObject ||
          Math.abs(combined[1]) > 0.05 ||
          Math.abs(combined[2]) > 0.05 ||
          combined[0] < 0;

        let pngBytes: Uint8Array | null = null;
        if (!isTransformedOrMask) {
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
            pngBytes = await imageObjectToPngBytes(imgObj);
          }
        }

        // For image masks (common in PDF signatures/stamps/logos) or rotated/flipped images, crop upright from rendered canvas
        if (!pngBytes && pageCanvas.width > 0 && pageCanvas.height > 0 && !isFullPage) {
          const sx = pageCanvas.width / Math.max(1, viewport.width);
          const sy = pageCanvas.height / Math.max(1, viewport.height);
          const px0 = Math.max(0, Math.floor(minX * sx));
          const py0 = Math.max(0, Math.floor(minY * sy));
          const cw = Math.max(8, Math.min(pageCanvas.width - px0, Math.ceil(boxW * sx)));
          const ch = Math.max(8, Math.min(pageCanvas.height - py0, Math.ceil(boxH * sy)));
          const cropC = document.createElement('canvas');
          cropC.width = cw;
          cropC.height = ch;
          const cctx = cropC.getContext('2d');
          if (cctx) {
            cctx.drawImage(pageCanvas, px0, py0, cw, ch, 0, 0, cw, ch);
            const blob = await new Promise<Blob | null>((resolve) => cropC.toBlob(resolve, 'image/png'));
            if (blob) pngBytes = new Uint8Array(await blob.arrayBuffer());
          }
        }

        if (pngBytes && pngBytes.length > 0) {
          images.push({
            x: minX,
            y: minY,
            width: boxW,
            height: boxH,
            pngBytes,
            previewDataUrl: uint8ToDataUrl(pngBytes),
            isFullPage,
          });
        }
      } else if (fn === OPS.constructPath && Array.isArray(args)) {
        const subOp: number = args[0];
        if (!paintOps.has(subOp)) continue;

        const minMax: number[] | undefined = args[2];
        if (!Array.isArray(minMax) || minMax.length < 4) continue;
        const [rawX0, rawY0, rawX1, rawY1] = minMax;
        if (
          !Number.isFinite(rawX0) ||
          !Number.isFinite(rawY0) ||
          !Number.isFinite(rawX1) ||
          !Number.isFinite(rawY1)
        ) {
          continue;
        }

        const combined = multiplyMatrices(viewport.transform, state.ctm);
        const corners = [
          applyMatrixToPoint(combined, rawX0, rawY0),
          applyMatrixToPoint(combined, rawX1, rawY0),
          applyMatrixToPoint(combined, rawX0, rawY1),
          applyMatrixToPoint(combined, rawX1, rawY1),
        ];
        const xs = corners.map((c) => c[0]);
        const ys = corners.map((c) => c[1]);
        const x0 = Math.max(0, Math.min(...xs));
        const x1 = Math.min(viewport.width, Math.max(...xs));
        const y0 = Math.max(0, Math.min(...ys));
        const y1 = Math.min(viewport.height, Math.max(...ys));
        const w = x1 - x0;
        const h = y1 - y0;

        if (w < 0.4 && h < 0.4) continue;

        const hasStroke = strokeOps.has(subOp);
        const hasFill = fillOps.has(subOp);

        // Horizontal line (thin stroked path or thin filled rect)
        if (h <= 3.2 && w >= 28) {
          const color = hasFill && state.fillHex !== 'FFFFFF' ? state.fillHex : state.strokeHex;
          hLines.push({
            orientation: 'horizontal',
            x0,
            y0: (y0 + y1) / 2,
            x1,
            y1: (y0 + y1) / 2,
            colorHex: color === 'FFFFFF' ? '94A3B8' : color,
            thickness: Math.max(0.75, h),
            dashed: state.dashed,
          });
          continue;
        }

        // Vertical line
        if (w <= 3.2 && h >= 28) {
          const color = hasFill && state.fillHex !== 'FFFFFF' ? state.fillHex : state.strokeHex;
          vLines.push({
            orientation: 'vertical',
            x0: (x0 + x1) / 2,
            y0,
            x1: (x0 + x1) / 2,
            y1,
            colorHex: color === 'FFFFFF' ? '94A3B8' : color,
            thickness: Math.max(0.75, w),
            dashed: state.dashed,
          });
          continue;
        }

        // Larger container / table-cell / card box
        if (w >= 16 && h >= 12 && (w < viewport.width * 0.94 || h < viewport.height * 0.94)) {
          const meaningfulFill = hasFill && state.fillHex !== 'FFFFFF';
          if (meaningfulFill || hasStroke) {
            boxes.push({
              x0,
              y0,
              x1,
              y1,
              hasFill: meaningfulFill,
              fillHex: meaningfulFill ? state.fillHex : undefined,
              hasStroke,
              strokeHex: hasStroke && state.strokeHex !== 'FFFFFF' ? state.strokeHex : 'CBD5E1',
              dashed: state.dashed,
            });
          }
          // Even if box is stroked/filled, don't treat large text-enclosing cards as vector QR ink
          if (w >= 40 && h >= 40) continue;
        }

        // Potential vector graphic module (QR code module, emblem path, Aadhaar logo curve)
        if (hasFill || hasStroke) {
          vectorInkRects.push({ x0, y0, x1, y1 });
        }
      }
    }

    const vectorGraphics = await cropVectorClustersFromCanvas(
      vectorInkRects,
      textItems,
      images,
      pageCanvas,
      viewport.width,
      viewport.height
    );
    images.push(...vectorGraphics);
  } catch (err) {
    console.warn('Visual element extraction skipped for page due to:', err);
  }

  return { images, hasFullPageImage, hLines, vLines, boxes };
}

function detectFontStyle(fontName: string, fontFamily: string): { bold: boolean; italic: boolean; mono: boolean } {
  const combined = `${fontName} ${fontFamily}`.toLowerCase();
  return {
    bold: /bold|black|heavy|semibold|demi|medi|extrab|ultrab|-b$|_b$/.test(combined),
    italic: /italic|oblique|slant|-i$|_i$/.test(combined),
    mono: /courier|mono|consola|menlo|dejavusansmono|fira|code/.test(combined),
  };
}

function extractRawItems(
  textContent: any,
  viewport: any,
  canvasCtx: CanvasRenderingContext2D | null,
  canvasWidth: number,
  canvasHeight: number
): { items: RawTextItem[]; rawJoined: string } {
  const styles = textContent?.styles || {};
  const rawItems: RawTextItem[] = [];
  let rawJoined = '';

  for (const item of textContent?.items || []) {
    if (!item || typeof item.str !== 'string') continue;
    rawJoined += item.str;

    const clean = sanitizeWordText(item.str);
    if (!clean || !clean.trim()) continue;

    const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
    const fontSizeRaw = Math.hypot(tx[2], tx[3]) || Math.hypot(tx[0], tx[1]) || item.height || 11;
    const fontSize = Math.max(5.5, Math.min(72, fontSizeRaw));
    const width = Math.abs(item.width || 0) || Math.max(clean.length * fontSize * 0.48, 2);

    const styleMeta = styles[item.fontName] || {};
    const { bold, italic, mono } = detectFontStyle(item.fontName || '', styleMeta.fontFamily || '');
    const top = tx[5] - fontSize * 0.85;
    const bottom = tx[5] + fontSize * 0.25;
    const right = tx[4] + width;

    const colorHex = sampleInkColorFromCanvas(
      canvasCtx,
      canvasWidth,
      canvasHeight,
      viewport.width,
      viewport.height,
      { x0: tx[4], y0: top, x1: right, y1: bottom }
    );

    rawItems.push({
      str: clean,
      x: tx[4],
      y: tx[5],
      top,
      bottom,
      right,
      width,
      fontSize,
      bold,
      italic,
      mono,
      colorHex,
      hasEOL: Boolean(item.hasEOL),
    });
  }

  return { items: rawItems, rawJoined };
}

function buildVisualLines(rawItems: RawTextItem[]): VisualLine[] {
  const nonEmpty = rawItems.filter((it) => it.str.length > 0);
  if (nonEmpty.length === 0) return [];

  const sorted = [...nonEmpty].sort((a, b) => a.y - b.y || a.x - b.x);
  const rowGroups: RawTextItem[][] = [];

  for (const item of sorted) {
    let placed = false;
    for (let r = rowGroups.length - 1; r >= 0; r--) {
      const row = rowGroups[r];
      const avgY = row.reduce((s, it) => s + it.y, 0) / row.length;
      const refSize = Math.min(row[0].fontSize, item.fontSize);
      const yTol = Math.max(2.2, refSize * 0.42);
      if (Math.abs(item.y - avgY) <= yTol) {
        row.push(item);
        placed = true;
        break;
      }
      if (item.y - avgY > 22) break;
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
      const colSplitThreshold = Math.max(12, avgFont * 1.35);

      if (!currentSeg || gap > colSplitThreshold) {
        if (currentSeg && currentSeg.text.trim()) {
          segments.push(currentSeg);
        }
        if (!item.str.trim()) {
          currentSeg = null;
          continue;
        }
        const trimmedStart = item.str.replace(/^\s+/, '');
        currentSeg = {
          x: item.x,
          right: item.right,
          y: item.y,
          fontSize: item.fontSize,
          text: trimmedStart,
          spans: [
            {
              text: trimmedStart,
              bold: item.bold,
              italic: item.italic,
              mono: item.mono,
              fontSize: item.fontSize,
              colorHex: item.colorHex,
            },
          ],
        };
        prevRight = item.right;
      } else {
        const needsSpace =
          gap > avgFont * 0.22 &&
          !currentSeg.text.endsWith(' ') &&
          !item.str.startsWith(' ');

        const appendText = (needsSpace ? ' ' : '') + item.str;
        currentSeg.text += appendText;
        currentSeg.right = Math.max(currentSeg.right, item.right);
        currentSeg.fontSize = Math.max(currentSeg.fontSize, item.fontSize);

        const lastSpan = currentSeg.spans[currentSeg.spans.length - 1];
        if (
          lastSpan &&
          lastSpan.bold === item.bold &&
          lastSpan.italic === item.italic &&
          lastSpan.mono === item.mono &&
          lastSpan.colorHex === item.colorHex &&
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
            colorHex: item.colorHex,
          });
        }
        prevRight = Math.max(prevRight, item.right);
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
        top: avgLineY - maxFont * 0.85,
        bottom: avgLineY + maxFont * 0.25,
        fontSize: maxFont,
        segments,
      });
    }
  }

  lines.sort((a, b) => a.y - b.y);
  return lines;
}

function estimateBodyFontSize(lines: VisualLine[]): number {
  const counts = new Map<number, number>();
  for (const line of lines) {
    const rounded = Math.round(line.fontSize);
    const charLen = line.segments.reduce((s, seg) => s + seg.text.trim().length, 0);
    counts.set(rounded, (counts.get(rounded) || 0) + charLen);
  }
  let bestSize = 10.5;
  let bestWeight = -1;
  for (const [size, weight] of counts.entries()) {
    if (weight > bestWeight) {
      bestWeight = weight;
      bestSize = size;
    }
  }
  return Math.max(7, Math.min(16, bestSize));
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
): 1 | 2 | 3 | undefined {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 130 || isListLine(trimmed)) return undefined;

  const isMostlyBold = line.segments.every((seg) =>
    seg.spans.every((sp) => !sp.text.trim() || sp.bold)
  );
  const ratio = line.fontSize / Math.max(6, bodyFontSize);

  if (ratio >= 1.55) return 1;
  if (ratio >= 1.28) return 2;
  if ((ratio >= 1.14 && isMostlyBold) || (isMostlyBold && trimmed.length <= 60 && !/[.,;:]$/.test(trimmed) && line.fontSize >= 10)) {
    return 3;
  }
  return undefined;
}

function detectAlignment(
  seg: LineSegment,
  regionLeft: number,
  regionRight: number
): EditableAlign {
  const regionWidth = Math.max(40, regionRight - regionLeft);
  const segWidth = seg.right - seg.x;
  if (segWidth >= regionWidth * 0.78) return 'left';

  const regionCenter = (regionLeft + regionRight) / 2;
  const segCenter = (seg.x + seg.right) / 2;
  const leftGap = seg.x - regionLeft;
  const rightGap = regionRight - seg.right;

  if (
    Math.abs(segCenter - regionCenter) < Math.max(12, regionWidth * 0.08) &&
    leftGap > 10 &&
    rightGap > 10 &&
    Math.abs(leftGap - rightGap) < Math.max(22, regionWidth * 0.14)
  ) {
    return 'center';
  }
  if (leftGap > regionWidth * 0.45 && Math.abs(rightGap) < Math.max(18, regionWidth * 0.12)) {
    return 'right';
  }
  return 'left';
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
      const overlap = Math.min(match.maxX, iv.maxX) - Math.max(match.minX, iv.minX);
      const startClose = Math.abs(match.minX - iv.minX) < 16;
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

function computeTwipWidths(colWidthsPt: number[], totalContentWidthPt: number): { colTwips: number[]; totalTwips: number } {
  const targetTwips = Math.max(600, Math.round(totalContentWidthPt * PT_TO_TWIPS));
  const sumMeasured = colWidthsPt.reduce((s, w) => s + Math.max(18, w), 0) || totalContentWidthPt;
  const colTwips = colWidthsPt.map((w) =>
    Math.max(280, Math.round((Math.max(18, w) / sumMeasured) * targetTwips))
  );
  const currentSum = colTwips.reduce((s, w) => s + w, 0);
  if (colTwips.length > 0 && currentSum !== targetTwips) {
    const diff = targetTwips - currentSum;
    colTwips[colTwips.length - 1] = Math.max(240, colTwips[colTwips.length - 1] + diff);
  }
  return { colTwips, totalTwips: colTwips.reduce((s, w) => s + w, 0) };
}

function buildEditableDataTable(
  rows: LineSegment[][],
  colBounds: { minX: number; maxX: number }[],
  region: PageRegionData,
  contentWidthPt: number
): EditableTableBlock {
  const numCols = colBounds.length;
  const colSpansPt = colBounds.map((b) => Math.max(22, b.maxX - b.minX + 10));
  const { colTwips, totalTwips } = computeTwipWidths(colSpansPt, contentWidthPt);

  // Detect any PDF grid boxes covering rows/headers
  const rowTables = rows.map((rowSegs, rowIdx) => {
    const rowY = rowSegs.reduce((s, seg) => s + seg.y, 0) / Math.max(1, rowSegs.length);
    const cellSpans: Omit<EditableSpan, 'id'>[][] = Array.from({ length: numCols }, () => []);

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

    const matchingRowBox = region.boxes.find(
      (b) => rowY >= b.y0 - 4 && rowY <= b.y1 + 4 && b.hasFill && b.fillHex
    );
    const isHeaderRow = rowIdx === 0 && (Boolean(matchingRowBox) || rowSegs.some((s) => s.spans.some((sp) => sp.bold)));
    const borderSample = region.hLines[0]?.colorHex || region.boxes[0]?.strokeHex || 'CBD5E1';

    return {
      id: nextId('tr'),
      isHeader: isHeaderRow,
      cells: cellSpans.map((spans, cIdx): EditableTableCell => {
        const cellFill = matchingRowBox?.fillHex || (isHeaderRow ? 'F1F5F9' : undefined);
        const pBlock: EditableParagraphBlock = {
          id: nextId('p'),
          kind: 'paragraph',
          alignment: 'left',
          spaceBeforeTwips: 0,
          spaceAfterTwips: 0,
          spans:
            spans.length > 0
              ? spans.map((sp) => ({
                  id: nextId('sp'),
                  text: sp.text,
                  bold: sp.bold || isHeaderRow,
                  italic: sp.italic,
                  mono: sp.mono,
                  fontSize: Math.max(7, Math.min(20, sp.fontSize)),
                  colorHex: sp.colorHex,
                }))
              : [
                  {
                    id: nextId('sp'),
                    text: '',
                    bold: isHeaderRow,
                    italic: false,
                    mono: false,
                    fontSize: 10,
                  },
                ],
        };
        return {
          id: nextId('td'),
          widthTwips: colTwips[cIdx],
          backgroundFill: cellFill,
          borderColor: borderSample,
          borderStyle: 'single',
          noBorders: false,
          verticalAlign: 'center',
          blocks: [pBlock],
        };
      }),
    };
  });

  return {
    id: nextId('tbl'),
    kind: 'table',
    columnWidthsTwips: colTwips,
    totalWidthTwips: totalTwips,
    borderless: false,
    isLayoutColumns: false,
    rows: rowTables,
  };
}

/**
 * Converts a leaf list of VisualLines + Images + Horizontal Dividers into EditableWordBlocks.
 */
function leafLinesAndImagesToBlocks(
  lines: VisualLine[],
  images: ExtractedImageBlock[],
  hLines: VectorLine[],
  region: PageRegionData,
  contentWidthPt: number,
  bodyFontSize: number
): EditableWordBlock[] {
  type LeafEvent =
    | { kind: 'line'; y: number; line: VisualLine }
    | { kind: 'image'; y: number; img: ExtractedImageBlock }
    | { kind: 'hline'; y: number; hline: VectorLine };

  const events: LeafEvent[] = [
    ...lines.map((line) => ({ kind: 'line' as const, y: line.y, line })),
    ...images.map((img) => ({ kind: 'image' as const, y: img.y, img })),
    ...hLines.map((hline) => ({ kind: 'hline' as const, y: hline.y0, hline })),
  ];
  events.sort((a, b) => a.y - b.y);

  const result: EditableWordBlock[] = [];
  let pendingLines: VisualLine[] = [];

  const regionWidth = Math.max(40, region.x1 - region.x0);

  const flushPendingLines = () => {
    if (pendingLines.length === 0) return;

    // Group wrapped lines into coherent paragraphs
    const grouped: {
      lines: VisualLine[];
      headingLevel?: 1 | 2 | 3;
      alignment: EditableAlign;
      isList: boolean;
      indentLeftPt: number;
    }[] = [];

    for (const line of pendingLines) {
      const fullText = line.segments.map((s) => s.text).join('   ').trim();
      if (!fullText) continue;

      const firstSeg = line.segments[0];
      const headingLevel =
        line.segments.length === 1 ? classifyHeadingLevel(line, fullText, bodyFontSize) : undefined;
      const listItem = isListLine(fullText);
      const alignment =
        line.segments.length === 1
          ? detectAlignment(firstSeg, region.x0, region.x1)
          : 'left';

      const indentPt = Math.max(0, firstSeg.x - region.x0);
      const appliedIndent =
        indentPt > 14 && alignment === 'left' && line.segments.length === 1 ? Math.round(indentPt) : 0;

      const prev = grouped[grouped.length - 1];
      let shouldMerge = false;

      if (
        prev &&
        !prev.headingLevel &&
        !headingLevel &&
        !listItem &&
        prev.alignment === 'left' &&
        alignment === 'left' &&
        line.segments.length === 1 &&
        prev.lines[prev.lines.length - 1].segments.length === 1
      ) {
        const prevLine = prev.lines[prev.lines.length - 1];
        const prevSeg = prevLine.segments[0];
        const dy = line.y - prevLine.y;
        const xDiff = Math.abs(firstSeg.x - prevSeg.x);
        const prevTrim = prevSeg.text.trim();
        const prevEndsSentence = /[.!?:;]$/.test(prevTrim);
        const maxStep = prevEndsSentence
          ? Math.max(prevLine.fontSize, line.fontSize) * 1.4
          : Math.max(prevLine.fontSize, line.fontSize) * 1.9;
        const prevReachedNearRight = prevSeg.right >= region.x1 - Math.max(36, regionWidth * 0.25);

        if (dy >= 0 && dy <= maxStep && xDiff <= 10 && (!prevEndsSentence || prevReachedNearRight)) {
          shouldMerge = true;
        }
      }

      if (shouldMerge && prev) {
        prev.lines.push(line);
      } else {
        grouped.push({
          lines: [line],
          headingLevel,
          alignment,
          isList: listItem,
          indentLeftPt: appliedIndent,
        });
      }
    }

    for (const grp of grouped) {
      const mergedSpans: EditableSpan[] = [];
      let plainCheck = '';

      grp.lines.forEach((ln, idx) => {
        if (idx > 0 && plainCheck && !plainCheck.endsWith('-')) {
          plainCheck += ' ';
          mergedSpans.push({
            id: nextId('sp'),
            text: ' ',
            bold: false,
            italic: false,
            mono: false,
            fontSize: ln.fontSize,
          });
        }
        if (idx > 0 && plainCheck.endsWith('-')) {
          plainCheck = plainCheck.slice(0, -1);
          if (mergedSpans.length > 0 && mergedSpans[mergedSpans.length - 1].text.endsWith('-')) {
            mergedSpans[mergedSpans.length - 1].text = mergedSpans[mergedSpans.length - 1].text.slice(0, -1);
          }
        }

        ln.segments.forEach((seg, sIdx) => {
          if (sIdx > 0) {
            plainCheck += '    ';
            mergedSpans.push({
              id: nextId('sp'),
              text: '    ',
              bold: false,
              italic: false,
              mono: false,
              fontSize: seg.fontSize,
            });
          }
          for (const sp of seg.spans) {
            const clean = sanitizeWordText(sp.text);
            if (!clean) continue;
            plainCheck += clean;
            mergedSpans.push({
              id: nextId('sp'),
              text: clean,
              bold: Boolean(grp.headingLevel) || sp.bold,
              italic: sp.italic,
              mono: sp.mono,
              fontSize: sp.fontSize,
              colorHex: sp.colorHex,
            });
          }
        });
      });

      if (!plainCheck.trim() || mergedSpans.length === 0) continue;

      result.push({
        id: nextId('p'),
        kind: 'paragraph',
        spans: mergedSpans,
        headingLevel: grp.headingLevel,
        alignment: grp.alignment,
        indentLeftPt: grp.indentLeftPt > 0 ? grp.indentLeftPt : undefined,
        spaceBeforeTwips: grp.headingLevel ? 80 : 20,
        spaceAfterTwips: grp.headingLevel ? 40 : grp.isList ? 40 : 60,
      });
    }

    pendingLines = [];
  };

  for (const ev of events) {
    if (ev.kind === 'line') {
      pendingLines.push(ev.line);
    } else if (ev.kind === 'hline') {
      flushPendingLines();
      // Attach thin colored horizontal line as bottomBorderColor on preceding paragraph when immediately close,
      // otherwise emit a standalone divider.
      const prev = result[result.length - 1];
      if (
        prev &&
        prev.kind === 'paragraph' &&
        !prev.bottomBorderColor &&
        ev.hline.x1 - ev.hline.x0 >= regionWidth * 0.45
      ) {
        prev.bottomBorderColor = ev.hline.colorHex;
      } else if (ev.hline.x1 - ev.hline.x0 >= 24) {
        result.push({
          id: nextId('div'),
          kind: 'divider',
          colorHex: ev.hline.colorHex,
          dashed: ev.hline.dashed,
        });
      }
    } else if (ev.kind === 'image') {
      flushPendingLines();
      const img = ev.img;
      const fit = Math.min(1, contentWidthPt / Math.max(8, img.width));
      const wPx = Math.max(14, Math.round(img.width * fit * PT_TO_PX_96));
      const hPx = Math.max(14, Math.round(img.height * fit * PT_TO_PX_96));
      const regionCenter = (region.x0 + region.x1) / 2;
      const imgCenter = img.x + img.width / 2;
      const align: EditableAlign =
        Math.abs(imgCenter - regionCenter) < Math.max(20, regionWidth * 0.14)
          ? 'center'
          : imgCenter > regionCenter + regionWidth * 0.2
          ? 'right'
          : 'left';
      result.push({
        id: nextId('img'),
        kind: 'image',
        pngBytes: img.pngBytes,
        previewDataUrl: img.previewDataUrl,
        widthPx: wPx,
        heightPx: hPx,
        alignment: align,
      });
    }
  }
  flushPendingLines();

  return result;
}

/**
 * Slices a bounding region horizontally along clean Y-gutters (spaces or full-width horizontal lines
 * not crossed by any text item or image).
 */
function findHorizontalBands(region: PageRegionData): PageRegionData[] {
  const elements: { y0: number; y1: number }[] = [
    ...region.items.map((it) => ({ y0: it.top, y1: it.bottom })),
    ...region.images.map((im) => ({ y0: im.y, y1: im.y + im.height })),
  ];
  if (elements.length === 0) return [region];

  elements.sort((a, b) => a.y0 - b.y0);

  // Merge vertically overlapping elements into coarse Y intervals
  const yIntervals: { y0: number; y1: number; hasHLineAbove?: boolean }[] = [];
  for (const el of elements) {
    const prev = yIntervals[yIntervals.length - 1];
    if (!prev || el.y0 > prev.y1 + 4.5) {
      yIntervals.push({ y0: el.y0, y1: el.y1 });
    } else {
      prev.y1 = Math.max(prev.y1, el.y1);
    }
  }

  // Filter which gaps actually warrant a band break:
  // Either there's an explicit horizontal separator line inside the gap, or a genuine vertical whitespace gap (>= 7pt),
  // OR an image transition so adjacent text+image strips can split cleanly.
  const cutYs: number[] = [];
  const regionW = Math.max(40, region.x1 - region.x0);

  for (let i = 0; i < yIntervals.length - 1; i++) {
    const gapTop = yIntervals[i].y1;
    const gapBot = yIntervals[i + 1].y0;
    const gapH = gapBot - gapTop;
    const cutY = (gapTop + gapBot) / 2;

    const separatorLine = region.hLines.some(
      (l) => l.y0 >= gapTop - 3 && l.y0 <= gapBot + 3 && l.x1 - l.x0 >= regionW * 0.45
    );
    // Avoid slicing through any vertical column line or card box unless the box itself ends cleanly near cutY
    const crossesVLine = region.vLines.some(
      (vl) => vl.y0 < cutY - 6 && vl.y1 > cutY + 6 && vl.y1 - vl.y0 > 24
    );
    const crossesCardBox = region.boxes.some(
      (b) =>
        b.y1 - b.y0 > 28 &&
        b.y1 - b.y0 < region.y1 - region.y0 - 20 &&
        b.y0 < cutY - 6 &&
        b.y1 > cutY + 6
    );

    if (crossesVLine || crossesCardBox) continue;

    if (separatorLine || gapH >= 6.5) {
      cutYs.push(cutY);
    }
  }

  if (cutYs.length === 0) return [region];

  const bounds = [region.y0, ...cutYs, region.y1];
  const bands: PageRegionData[] = [];

  for (let b = 0; b < bounds.length - 1; b++) {
    const by0 = bounds[b];
    const by1 = bounds[b + 1];
    const subItems = region.items.filter((it) => {
      const cy = (it.top + it.bottom) / 2;
      return cy >= by0 && cy <= by1;
    });
    const subImages = region.images.filter((im) => {
      const cy = im.y + im.height / 2;
      return cy >= by0 && cy <= by1;
    });
    const subHLines = region.hLines.filter((l) => l.y0 >= by0 - 2 && l.y0 <= by1 + 2);
    const subVLines = region.vLines.filter((l) => l.y1 >= by0 && l.y0 <= by1);
    const subBoxes = region.boxes.filter((bx) => bx.y1 >= by0 && bx.y0 <= by1);

    if (subItems.length > 0 || subImages.length > 0 || subHLines.length > 0) {
      bands.push({
        x0: region.x0,
        y0: by0,
        x1: region.x1,
        y1: by1,
        items: subItems,
        images: subImages,
        hLines: subHLines,
        vLines: subVLines,
        boxes: subBoxes,
      });
    }
  }

  return bands.length > 0 ? bands : [region];
}

/**
 * Slices a horizontal band vertically along clean X-gutters (side-by-side cards, photo+details, address+QR, multi-column text).
 */
function findVerticalColumns(region: PageRegionData): PageRegionData[] {
  const regionW = region.x1 - region.x0;
  if (regionW < 72) return [region];

  const elements: { x0: number; x1: number }[] = [
    ...region.items.map((it) => ({ x0: it.x, x1: it.right })),
    ...region.images.map((im) => ({ x0: im.x, x1: im.x + im.width })),
  ];
  if (elements.length < 2) return [region];

  elements.sort((a, b) => a.x0 - b.x0);

  const xIntervals: { x0: number; x1: number }[] = [];
  for (const el of elements) {
    const prev = xIntervals[xIntervals.length - 1];
    if (!prev || el.x0 > prev.x1 + 3) {
      xIntervals.push({ x0: el.x0, x1: el.x1 });
    } else {
      prev.x1 = Math.max(prev.x1, el.x1);
    }
  }

  if (xIntervals.length < 2) return [region];

  const cutXs: number[] = [];
  const bandH = Math.max(12, region.y1 - region.y0);

  for (let i = 0; i < xIntervals.length - 1; i++) {
    const gapL = xIntervals[i].x1;
    const gapR = xIntervals[i + 1].x0;
    const gapW = gapR - gapL;
    const cutX = (gapL + gapR) / 2;

    const hasVLine = region.vLines.some(
      (vl) => vl.x0 >= gapL - 4 && vl.x0 <= gapR + 4 && vl.y1 - vl.y0 >= bandH * 0.45
    );
    const strongGapThreshold = region.images.length > 0 ? 8 : Math.max(13, regionW * 0.032);
    if (hasVLine || gapW >= strongGapThreshold) {
      cutXs.push(cutX);
    }
  }

  if (cutXs.length === 0 || cutXs.length > 4) return [region];

  // Ensure every resulting column actually contains meaningful content and isn't a tiny word-space split
  const bounds = [region.x0, ...cutXs, region.x1];
  const cols: PageRegionData[] = [];

  for (let c = 0; c < bounds.length - 1; c++) {
    const cx0 = bounds[c];
    const cx1 = bounds[c + 1];
    const subItems = region.items.filter((it) => {
      const mx = (it.x + it.right) / 2;
      return mx >= cx0 && mx <= cx1;
    });
    const subImages = region.images.filter((im) => {
      const mx = im.x + im.width / 2;
      return mx >= cx0 && mx <= cx1;
    });
    const subHLines = region.hLines.filter((l) => l.x1 >= cx0 && l.x0 <= cx1);
    const subVLines = region.vLines.filter((l) => l.x0 >= cx0 && l.x0 <= cx1);
    const subBoxes = region.boxes.filter((bx) => {
      const overlap = Math.min(bx.x1, cx1) - Math.max(bx.x0, cx0);
      return overlap > 12;
    });

    if (subItems.length > 0 || subImages.length > 0) {
      cols.push({
        x0: cx0,
        y0: region.y0,
        x1: cx1,
        y1: region.y1,
        items: subItems,
        images: subImages,
        hLines: subHLines,
        vLines: subVLines,
        boxes: subBoxes,
      });
    }
  }

  return cols.length >= 2 ? cols : [region];
}

/**
 * Checks whether a region is best represented as a row-by-row Data Table rather than free-flowing layout columns.
 */
function tryExtractDataTable(
  region: PageRegionData,
  contentWidthPt: number
): EditableTableBlock | null {
  if (region.images.length > 0 || region.items.length < 4) return null;
  const lines = buildVisualLines(region.items);
  if (lines.length < 2) return null;

  const multiSegCount = lines.filter((l) => l.segments.length >= 2).length;
  // Every row should align roughly onto the same column grid
  if (multiSegCount < Math.max(2, Math.floor(lines.length * 0.6))) return null;

  // Check uniform vertical spacing characteristic of data table rows
  let maxGap = 0;
  for (let i = 1; i < lines.length; i++) {
    maxGap = Math.max(maxGap, lines[i].y - lines[i - 1].y);
  }
  const avgFont = lines.reduce((s, l) => s + l.fontSize, 0) / lines.length;
  if (maxGap > avgFont * 3.4) return null;

  const colBounds = clusterTableColumns(lines);
  if (colBounds.length < 2 || colBounds.length > 10) return null;

  // Guard against 2-column flowing prose cards getting mistakenly flattened as a row-by-row table:
  // If only 2 columns exist and each cell averages very long sentences (>45 chars) or differing line counts, treat as layout columns!
  if (colBounds.length === 2 && region.hLines.length === 0) {
    const avgCharsPerSeg =
      lines.reduce((s, l) => s + l.segments.reduce((ss, sg) => ss + sg.text.length, 0), 0) /
      Math.max(1, lines.reduce((s, l) => s + l.segments.length, 0));
    if (avgCharsPerSeg > 42 && lines.length >= 4) {
      return null;
    }
  }

  return buildEditableDataTable(
    lines.map((l) => l.segments),
    colBounds,
    region,
    contentWidthPt
  );
}

/**
 * Recursive 2D XY-Cut layout reconstructor: preserves exact columns, Aadhaar/ID cards,
 * photo+details side-by-side blocks, address+QR pairs, data tables, and visual hierarchy.
 */
function buildEditableLayoutTree(
  region: PageRegionData,
  contentWidthPt: number,
  bodyFontSize: number,
  depth = 0
): EditableWordBlock[] {
  if (region.items.length === 0 && region.images.length === 0 && region.hLines.length === 0) {
    return [];
  }

  // Guard maximum recursion depth so pathological nested PDFs stay flat & crisp in Word
  if (depth >= 4 || region.x1 - region.x0 < 48) {
    const lines = buildVisualLines(region.items);
    return leafLinesAndImagesToBlocks(
      lines,
      region.images,
      region.hLines,
      region,
      contentWidthPt,
      bodyFontSize
    );
  }

  // 1. Slice horizontally into top-to-bottom bands when clean Y gutters exist
  const bands = findHorizontalBands(region);
  if (bands.length > 1) {
    const blocks: EditableWordBlock[] = [];
    for (const band of bands) {
      const subBlocks = buildEditableLayoutTree(band, contentWidthPt, bodyFontSize, depth + 1);
      blocks.push(...subBlocks);
    }
    return blocks;
  }

  // 2. Inside a single band, check if it's a synchronized row-by-row Data Table
  const dataTable = tryExtractDataTable(region, contentWidthPt);
  if (dataTable) {
    return [dataTable];
  }

  // 3. Otherwise check for clean side-by-side Vertical Columns (e.g., Front | Back card, Photo | Details, Address | QR)
  const cols = findVerticalColumns(region);
  if (cols.length >= 2) {
    const colMeasuredWidths = cols.map((c) => Math.max(24, c.x1 - c.x0));
    const { colTwips, totalTwips } = computeTwipWidths(colMeasuredWidths, contentWidthPt);

    let anyCellBorder = false;
    const cells: EditableTableCell[] = cols.map((col, idx) => {
      const colSpanW = Math.max(24, col.x1 - col.x0);
      const colSpanH = Math.max(18, col.y1 - col.y0);
      const cellContentPt = Math.max(28, (colTwips[idx] / PT_TO_TWIPS) - 8);

      // Find outer card/box matching this column
      const matchingBox = col.boxes.find((bx) => {
        const bw = bx.x1 - bx.x0;
        const bh = bx.y1 - bx.y0;
        const ox = Math.min(bx.x1, col.x1) - Math.max(bx.x0, col.x0);
        return ox >= colSpanW * 0.65 && bw <= colSpanW * 1.3 && bh >= Math.min(28, colSpanH * 0.55);
      });

      const hasDividerBeside = region.vLines.some(
        (vl) => vl.x0 >= col.x1 - 5 && vl.x0 <= col.x1 + 5 && vl.dashed
      );

      if (matchingBox?.hasStroke || matchingBox?.hasFill || hasDividerBeside) {
        anyCellBorder = true;
      }

      const cellBlocks = buildEditableLayoutTree(col, cellContentPt, bodyFontSize, depth + 1);

      return {
        id: nextId('td'),
        widthTwips: colTwips[idx],
        backgroundFill: matchingBox?.fillHex,
        borderColor: matchingBox?.hasStroke ? matchingBox.strokeHex : hasDividerBeside ? '94A3B8' : undefined,
        borderStyle: matchingBox?.dashed || hasDividerBeside ? 'dashed' : 'single',
        noBorders: !(matchingBox?.hasStroke || matchingBox?.hasFill || hasDividerBeside),
        verticalAlign: col.images.length > 0 && col.items.length === 0 ? 'center' : 'top',
        blocks:
          cellBlocks.length > 0
            ? cellBlocks
            : [
                {
                  id: nextId('p'),
                  kind: 'paragraph',
                  alignment: 'left',
                  spans: [{ id: nextId('sp'), text: '', bold: false, italic: false, mono: false, fontSize: 10 }],
                },
              ],
      };
    });

    return [
      {
        id: nextId('coltbl'),
        kind: 'table',
        columnWidthsTwips: colTwips,
        totalWidthTwips: totalTwips,
        borderless: !anyCellBorder,
        isLayoutColumns: true,
        rows: [
          {
            id: nextId('tr'),
            cells,
          },
        ],
      },
    ];
  }

  // 4. Leaf region: render lines, images, and dividers in vertical reading order
  const lines = buildVisualLines(region.items);
  return leafLinesAndImagesToBlocks(
    lines,
    region.images,
    region.hLines,
    region,
    contentWidthPt,
    bodyFontSize
  );
}

/**
 * Runs Tesseract OCR on a rendered page canvas and passes recognized word boxes through the 2D layout engine.
 */
async function ocrCanvasToEditablePage(
  worker: Tesseract.Worker,
  canvas: HTMLCanvasElement,
  pageNumber: number,
  pageWidthPt: number,
  pageHeightPt: number,
  nonFullImages: ExtractedImageBlock[]
): Promise<EditableWordPage> {
  const result = await worker.recognize(canvas, {}, { text: true, blocks: true });
  const blocks = result?.data?.blocks || [];
  const scaleX = pageWidthPt / Math.max(1, canvas.width);
  const scaleY = pageHeightPt / Math.max(1, canvas.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const syntheticItems: RawTextItem[] = [];

  for (const block of blocks) {
    for (const para of block.paragraphs || []) {
      for (const ln of para.lines || []) {
        const bbox = ln.bbox || { x0: DEFAULT_MARGIN_PT / scaleX, y0: 40, x1: canvas.width * 0.8, y1: 60 };
        const lineFontSize = Math.max(7.5, Math.min(28, (bbox.y1 - bbox.y0) * scaleY * 0.8));
        const words = (ln.words || []).filter((w) => sanitizeWordText(w.text || '').trim());

        if (words.length > 0) {
          for (const w of words) {
            const wText = sanitizeWordText(w.text).trim();
            if (!wText) continue;
            const wx0 = w.bbox.x0 * scaleX;
            const wx1 = Math.max(wx0 + 4, w.bbox.x1 * scaleX);
            const wy0 = w.bbox.y0 * scaleY;
            const wy1 = Math.max(wy0 + 6, w.bbox.y1 * scaleY);
            const wFont = Math.max(7, Math.min(28, (wy1 - wy0) * 0.82));
            const colorHex = sampleInkColorFromCanvas(
              ctx,
              canvas.width,
              canvas.height,
              pageWidthPt,
              pageHeightPt,
              { x0: wx0, y0: wy0, x1: wx1, y1: wy1 }
            );
            syntheticItems.push({
              str: wText,
              x: wx0,
              y: wy1,
              top: wy0,
              bottom: wy1,
              right: wx1,
              width: wx1 - wx0,
              fontSize: wFont,
              bold: Boolean((w as any).is_bold),
              italic: Boolean((w as any).is_italic),
              mono: false,
              colorHex,
              hasEOL: false,
            });
          }
        } else {
          const lineText = sanitizeWordText(ln.text || '').replace(/\s+/g, ' ').trim();
          if (!lineText) continue;
          const xPt = bbox.x0 * scaleX;
          const rightPt = Math.max(xPt + 12, bbox.x1 * scaleX);
          const topPt = bbox.y0 * scaleY;
          const botPt = bbox.y1 * scaleY;
          syntheticItems.push({
            str: lineText,
            x: xPt,
            y: botPt,
            top: topPt,
            bottom: botPt,
            right: rightPt,
            width: rightPt - xPt,
            fontSize: lineFontSize,
            bold: false,
            italic: false,
            mono: false,
            hasEOL: true,
          });
        }
      }
    }
  }

  if (syntheticItems.length === 0 && result?.data?.text) {
    const rawLines = sanitizeWordText(result.data.text)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return {
      pageNumber,
      pageWidthPt,
      pageHeightPt,
      marginTopPt: DEFAULT_MARGIN_PT,
      marginBottomPt: DEFAULT_MARGIN_PT,
      marginLeftPt: DEFAULT_MARGIN_PT,
      marginRightPt: DEFAULT_MARGIN_PT,
      isOcrPage: true,
      blocks: rawLines.map((txt) => ({
        id: nextId('p'),
        kind: 'paragraph',
        alignment: 'left',
        spaceAfterTwips: 80,
        spans: [{ id: nextId('sp'), text: txt, bold: false, italic: false, mono: false, fontSize: 11 }],
      })),
    };
  }

  const margins = computeDynamicMargins(syntheticItems, nonFullImages, [], [], pageWidthPt, pageHeightPt);
  const contentWidthPt = Math.max(180, pageWidthPt - margins.left - margins.right);
  const lines = buildVisualLines(syntheticItems);
  const bodySize = estimateBodyFontSize(lines);

  const rootRegion: PageRegionData = {
    x0: margins.left,
    y0: margins.top,
    x1: pageWidthPt - margins.right,
    y1: pageHeightPt - margins.bottom,
    items: syntheticItems,
    images: nonFullImages,
    hLines: [],
    vLines: [],
    boxes: [],
  };

  const outBlocks = buildEditableLayoutTree(rootRegion, contentWidthPt, bodySize);

  return {
    pageNumber,
    pageWidthPt,
    pageHeightPt,
    marginTopPt: margins.top,
    marginBottomPt: margins.bottom,
    marginLeftPt: margins.left,
    marginRightPt: margins.right,
    isOcrPage: true,
    blocks: outBlocks,
  };
}

function computeDynamicMargins(
  items: RawTextItem[],
  images: ExtractedImageBlock[],
  hLines: VectorLine[],
  boxes: VectorBox[],
  pageWidthPt: number,
  pageHeightPt: number
): { top: number; bottom: number; left: number; right: number } {
  const xs0: number[] = [];
  const xs1: number[] = [];
  const ys0: number[] = [];
  const ys1: number[] = [];

  for (const it of items) {
    xs0.push(it.x);
    xs1.push(it.right);
    ys0.push(it.top);
    ys1.push(it.bottom);
  }
  for (const im of images) {
    if (im.isFullPage) continue;
    xs0.push(im.x);
    xs1.push(im.x + im.width);
    ys0.push(im.y);
    ys1.push(im.y + im.height);
  }
  for (const l of hLines) {
    xs0.push(l.x0);
    xs1.push(l.x1);
    ys0.push(l.y0);
    ys1.push(l.y1);
  }
  for (const b of boxes) {
    xs0.push(b.x0);
    xs1.push(b.x1);
    ys0.push(b.y0);
    ys1.push(b.y1);
  }

  if (xs0.length === 0) {
    return { top: DEFAULT_MARGIN_PT, bottom: DEFAULT_MARGIN_PT, left: DEFAULT_MARGIN_PT, right: DEFAULT_MARGIN_PT };
  }

  const clampMargin = (rawGap: number) => Math.max(12, Math.min(48, Math.round(rawGap)));
  return {
    left: clampMargin(Math.min(...xs0)),
    right: clampMargin(pageWidthPt - Math.max(...xs1)),
    top: clampMargin(Math.min(...ys0)),
    bottom: clampMargin(pageHeightPt - Math.max(...ys1)),
  };
}

// ---------- DOCX SERIALIZATION & LIVE STATS / TEXT COMPUTATION ----------

const NONE_BORDER = { style: BorderStyle.NONE, size: 0, color: 'auto' } as const;

function toDocxAlignment(align: EditableAlign): (typeof AlignmentType)[keyof typeof AlignmentType] {
  if (align === 'center') return AlignmentType.CENTER;
  if (align === 'right') return AlignmentType.RIGHT;
  return AlignmentType.LEFT;
}

function toDocxHeading(level?: 1 | 2 | 3): (typeof HeadingLevel)[keyof typeof HeadingLevel] | undefined {
  if (level === 1) return HeadingLevel.HEADING_1;
  if (level === 2) return HeadingLevel.HEADING_2;
  if (level === 3) return HeadingLevel.HEADING_3;
  return undefined;
}

function editableParagraphToDocx(p: EditableParagraphBlock): Paragraph {
  const runs: TextRun[] = [];
  for (const sp of p.spans) {
    const clean = sanitizeWordText(sp.text);
    if (!clean) continue;
    const hasDevanagari = /[\u0900-\u097F]/.test(clean);
    const halfPts = Math.round(Math.max(7, Math.min(48, sp.fontSize)) * 2);
    const isBold = Boolean(p.headingLevel) || sp.bold;

    runs.push(
      new TextRun({
        text: clean,
        bold: isBold,
        boldComplexScript: isBold,
        italics: sp.italic,
        italicsComplexScript: sp.italic,
        color: sp.colorHex && /^[0-9A-Fa-f]{6}$/.test(sp.colorHex) ? sp.colorHex : undefined,
        font: sp.mono
          ? 'Courier New'
          : hasDevanagari
          ? { ascii: 'Calibri', hAnsi: 'Calibri', cs: 'Mangal' }
          : 'Calibri',
        size: halfPts,
        sizeComplexScript: halfPts,
      })
    );
  }

  return new Paragraph({
    heading: toDocxHeading(p.headingLevel),
    alignment: toDocxAlignment(p.alignment),
    indent: p.indentLeftPt && p.indentLeftPt > 0 ? { left: Math.round(p.indentLeftPt * PT_TO_TWIPS) } : undefined,
    spacing: {
      before: p.spaceBeforeTwips ?? 20,
      after: p.spaceAfterTwips ?? 50,
      line: 256,
    },
    border: p.bottomBorderColor
      ? {
          bottom: {
            style: BorderStyle.SINGLE,
            size: 6,
            color: p.bottomBorderColor,
            space: 3,
          },
        }
      : undefined,
    children: runs.length > 0 ? runs : [new TextRun({ text: '' })],
  });
}

function editableBlocksToDocx(blocks: EditableWordBlock[]): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];

  for (const block of blocks) {
    if (block.kind === 'paragraph') {
      out.push(editableParagraphToDocx(block));
    } else if (block.kind === 'divider') {
      out.push(
        new Paragraph({
          spacing: { before: 40, after: 60 },
          border: {
            bottom: {
              style: block.dashed ? BorderStyle.DASHED : BorderStyle.SINGLE,
              size: 6,
              color: block.colorHex || '94A3B8',
              space: 1,
            },
          },
          children: [],
        })
      );
    } else if (block.kind === 'image') {
      out.push(
        new Paragraph({
          alignment: toDocxAlignment(block.alignment),
          spacing: { before: 40, after: 60 },
          children: [
            new ImageRun({
              type: 'png',
              data: block.pngBytes,
              transformation: {
                width: Math.max(12, Math.round(block.widthPx)),
                height: Math.max(12, Math.round(block.heightPx)),
              },
            }),
          ],
        })
      );
    } else if (block.kind === 'table') {
      const colWidths = block.columnWidthsTwips.map((w) => Math.max(240, Math.round(w)));
      const totalTwips = colWidths.reduce((s, w) => s + w, 0);

      const wordRows = block.rows.map((row) => {
        return new TableRow({
          cantSplit: Boolean(block.isLayoutColumns),
          tableHeader: Boolean(row.isHeader),
          children: row.cells.map((cell, cIdx) => {
            const cellChildren = editableBlocksToDocx(cell.blocks);
            if (cellChildren.length === 0) {
              cellChildren.push(new Paragraph({ children: [new TextRun('')] }));
            }

            const hasVisibleBorder = !cell.noBorders && !block.borderless;
            const cellBorderStyle = cell.borderStyle === 'dashed' ? BorderStyle.DASHED : BorderStyle.SINGLE;
            const borderObj =
              hasVisibleBorder || cell.borderColor
                ? {
                    style: cellBorderStyle,
                    size: 4,
                    color: cell.borderColor || 'CBD5E1',
                  }
                : NONE_BORDER;

            const vAlign =
              cell.verticalAlign === 'center'
                ? VerticalAlignTable.CENTER
                : cell.verticalAlign === 'bottom'
                ? VerticalAlignTable.BOTTOM
                : VerticalAlignTable.TOP;

            return new TableCell({
              width: { size: colWidths[cIdx] ?? cell.widthTwips, type: WidthType.DXA },
              verticalAlign: vAlign,
              shading: cell.backgroundFill
                ? { fill: cell.backgroundFill, type: ShadingType.CLEAR, color: 'auto' }
                : undefined,
              margins: block.isLayoutColumns
                ? { top: 45, bottom: 45, left: 65, right: 65 }
                : { top: 65, bottom: 65, left: 95, right: 95 },
              borders: {
                top: borderObj,
                bottom: borderObj,
                left: borderObj,
                right: borderObj,
              },
              children: cellChildren,
            });
          }),
        });
      });

      out.push(
        new Table({
          layout: TableLayoutType.FIXED,
          width: { size: totalTwips, type: WidthType.DXA },
          columnWidths: colWidths,
          borders: block.borderless
            ? {
                top: NONE_BORDER,
                bottom: NONE_BORDER,
                left: NONE_BORDER,
                right: NONE_BORDER,
                insideHorizontal: NONE_BORDER,
                insideVertical: NONE_BORDER,
              }
            : undefined,
          rows: wordRows,
        })
      );
      out.push(new Paragraph({ spacing: { before: 20, after: 40 }, children: [] }));
    }
  }

  return out;
}

function collectStatsAndText(
  blocks: EditableWordBlock[],
  counters: { paragraphs: number; tables: number; images: number },
  textLines: string[]
) {
  for (const b of blocks) {
    if (b.kind === 'paragraph') {
      const txt = b.spans.map((s) => s.text).join('').trim();
      if (txt) {
        counters.paragraphs += 1;
        textLines.push(txt);
      }
    } else if (b.kind === 'image') {
      counters.images += 1;
    } else if (b.kind === 'table') {
      if (!b.isLayoutColumns) {
        counters.tables += 1;
      }
      for (const r of b.rows) {
        const rowCells: string[] = [];
        for (const c of r.cells) {
          const cellTexts: string[] = [];
          collectStatsAndText(c.blocks, counters, cellTexts);
          rowCells.push(cellTexts.join(' / '));
        }
        const joined = rowCells.filter(Boolean).join(' | ');
        if (joined) textLines.push(joined);
      }
    }
  }
}

function cloneBlocksDeep(blocks: EditableWordBlock[]): EditableWordBlock[] {
  return blocks.map((b) => {
    if (b.kind === 'paragraph') {
      return { ...b, spans: b.spans.map((s) => ({ ...s })) };
    }
    if (b.kind === 'image') {
      return { ...b, pngBytes: new Uint8Array(b.pngBytes) };
    }
    if (b.kind === 'table') {
      return {
        ...b,
        columnWidthsTwips: [...b.columnWidthsTwips],
        rows: b.rows.map((r) => ({
          ...r,
          cells: r.cells.map((c) => ({
            ...c,
            blocks: cloneBlocksDeep(c.blocks),
          })),
        })),
      };
    }
    return { ...b };
  });
}

export function cloneEditableDoc(doc: EditableWordDocument): EditableWordDocument {
  return {
    pages: doc.pages.map((pg) => ({
      ...pg,
      snapshotPngBytes: pg.snapshotPngBytes ? new Uint8Array(pg.snapshotPngBytes) : undefined,
      detectedTextRegions: pg.detectedTextRegions ? pg.detectedTextRegions.map((r) => ({ ...r })) : undefined,
      textAnnotations: pg.textAnnotations ? pg.textAnnotations.map((a) => ({ ...a })) : undefined,
      detectedImageRegions: pg.detectedImageRegions ? pg.detectedImageRegions.map((r) => ({ ...r })) : undefined,
      imageAnnotations: pg.imageAnnotations
        ? pg.imageAnnotations.map((a) => ({ ...a, pngBytes: new Uint8Array(a.pngBytes) }))
        : undefined,
      blocks: cloneBlocksDeep(pg.blocks),
    })),
  };
}

async function compositeExactSnapshotPng(pg: EditableWordPage): Promise<Uint8Array | null> {
  const annotations = pg.textAnnotations || [];
  const imageAnns = pg.imageAnnotations || [];
  if (annotations.length === 0 && imageAnns.length === 0) {
    return pg.snapshotPngBytes || null;
  }
  if (!pg.snapshotDataUrl || typeof document === 'undefined') {
    return pg.snapshotPngBytes || null;
  }

  const loadImg = (src: string) =>
    new Promise<HTMLImageElement | null>((resolve) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => resolve(null);
      el.src = src;
    });

  const img = await loadImg(pg.snapshotDataUrl);
  if (!img) return pg.snapshotPngBytes || null;

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || Math.round(pg.pageWidthPt * 2);
  canvas.height = img.naturalHeight || Math.round(pg.pageHeightPt * 2);
  const ctx = canvas.getContext('2d');
  if (!ctx) return pg.snapshotPngBytes || null;

  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  // Pass 1: Mask original image/logo/sign footprints when moved, resized, replaced, or deleted
  for (const im of imageAnns) {
    if (im.maskOriginal !== false && im.origWPct && im.origHPct) {
      const ox = Math.max(0, (im.origXPct ?? 0) / 100 * canvas.width - 2);
      const oy = Math.max(0, (im.origYPct ?? 0) / 100 * canvas.height - 2);
      const ow = (im.origWPct / 100) * canvas.width + 4;
      const oh = (im.origHPct / 100) * canvas.height + 4;
      ctx.fillStyle = `#${(im.origBgHex || 'FFFFFF').replace('#', '')}`;
      ctx.fillRect(ox, oy, ow, oh);
    }
  }

  // Pass 2: Draw updated/added logos, photos, stamps, and drawn signatures
  for (const im of imageAnns) {
    if (im.hidden || !im.imageDataUrl) continue;
    const overlayEl = await loadImg(im.imageDataUrl);
    if (!overlayEl) continue;
    const ix = (im.xPct / 100) * canvas.width;
    const iy = (im.yPct / 100) * canvas.height;
    const iw = Math.max(4, (im.wPct / 100) * canvas.width);
    const ih = Math.max(4, (im.hPct / 100) * canvas.height);
    ctx.drawImage(overlayEl, ix, iy, iw, ih);
  }

  const scalePtToPx = canvas.width / Math.max(1, pg.pageWidthPt);

  // Pass 3: Render direct cursor text edits on top
  for (const ann of annotations) {
    const x = (ann.xPct / 100) * canvas.width;
    const y = (ann.yPct / 100) * canvas.height;
    const w = Math.max(10, (ann.wPct / 100) * canvas.width);
    const h = Math.max(8, (ann.hPct / 100) * canvas.height);

    ctx.save();
    ctx.beginPath();
    // Clip strictly to the region's vertical slot so edits never overwrite text below
    ctx.rect(Math.max(0, x - 2), Math.max(0, y), canvas.width - Math.max(0, x - 2), h);
    ctx.clip();

    if (ann.bgHex) {
      ctx.fillStyle = `#${ann.bgHex.replace('#', '')}`;
      ctx.fillRect(Math.max(0, x - 1), Math.max(0, y), w + 2, h);
    }

    const cleanText = ann.text || '';
    if (cleanText.trim()) {
      const fontPx = Math.max(7, Math.min(h * 0.98, Math.round(ann.fontSizePt * scalePtToPx)));
      ctx.font = `${ann.italic ? 'italic ' : ''}${ann.bold ? '700 ' : '400 '}${fontPx}px Arial, "Noto Sans", "Nirmala UI", sans-serif`;
      ctx.fillStyle = `#${(ann.colorHex || '0F172A').replace('#', '')}`;
      ctx.textBaseline = 'top';

      const lines = cleanText.split(/\r?\n/);
      const lineHeight = fontPx * 1.1;
      lines.forEach((line, idx) => {
        const ly = y + idx * lineHeight;
        let lx = x;
        if (ann.align === 'center') {
          const metrics = ctx.measureText(line);
          lx = x + Math.max(0, (w - metrics.width) / 2);
        } else if (ann.align === 'right') {
          const metrics = ctx.measureText(line);
          lx = x + Math.max(0, w - metrics.width);
        }
        ctx.fillText(line, lx, ly);
      });
    }

    ctx.restore();
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return pg.snapshotPngBytes || null;
  return new Uint8Array(await blob.arrayBuffer());
}

export function computeEditableDocMetrics(doc: EditableWordDocument): {
  stats: PdfToWordStats;
  previewText: string;
} {
  const counters = { paragraphs: 0, tables: 0, images: 0 };
  let ocrPages = 0;
  const pageTextChunks: string[] = [];

  for (const pg of doc.pages) {
    if (pg.isOcrPage) ocrPages += 1;

    if (pg.isExactSnapshot) {
      const detectedImgs = pg.detectedImageRegions?.length || 0;
      const customImgs = (pg.imageAnnotations || []).filter((a) => !a.id.startsWith('imgreg_') && !a.hidden).length;
      counters.images += Math.max(1, detectedImgs + customImgs);
      const detectedLines = (pg.detectedTextRegions || []).map((r) => r.text).filter(Boolean);
      const annotLines = (pg.textAnnotations || []).map((a) => a.text).filter(Boolean);
      counters.paragraphs += detectedLines.length + annotLines.length;
      const combined = [...detectedLines, ...annotLines];
      pageTextChunks.push(
        `--- Page ${pg.pageNumber} ---\n${combined.join('\n') || '[Exact 1:1 visual PDF page preserved]'}`
      );
      continue;
    }

    const lines: string[] = [];
    collectStatsAndText(pg.blocks, counters, lines);
    pageTextChunks.push(
      `--- Page ${pg.pageNumber} ---\n${lines.join('\n') || (counters.images > 0 ? '[Visual document preserved]' : '(Blank page)')}`
    );
  }

  return {
    stats: {
      pages: doc.pages.length,
      paragraphs: counters.paragraphs,
      tables: counters.tables,
      images: counters.images,
      ocrPages,
    },
    previewText: pageTextChunks.join('\n\n'),
  };
}

/**
 * Rebuilds a Word (.docx) Blob from the current EditableWordDocument state
 * (used both right after PDF extraction and whenever the user edits content in the live preview before downloading).
 */
export async function buildWordDocxFromEditable(
  editableDoc: EditableWordDocument
): Promise<{ blob: Blob; previewText: string; stats: PdfToWordStats }> {
  interface RawSection {
    isExact: boolean;
    pageWidthTwips: number;
    pageHeightTwips: number;
    isLandscape: boolean;
    margin: { top: number; bottom: number; left: number; right: number; header?: number; footer?: number };
    buildChildren: (needsPageBreakBeforeFirst: boolean) => (Paragraph | Table)[];
  }

  const rawSections: RawSection[] = [];

  for (const pg of editableDoc.pages) {
    const isLandscape = pg.pageWidthPt > pg.pageHeightPt;
    const widthTwips = Math.round(pg.pageWidthPt * PT_TO_TWIPS);
    const heightTwips = Math.round(pg.pageHeightPt * PT_TO_TWIPS);

    if (pg.isExactSnapshot) {
      const finalPngBytes = await compositeExactSnapshotPng(pg);
      const imgPxW = Math.max(64, Math.floor(pg.pageWidthPt * PT_TO_PX_96) - 2);
      const imgPxH = Math.max(64, Math.floor(pg.pageHeightPt * PT_TO_PX_96) - 2);

      rawSections.push({
        isExact: true,
        pageWidthTwips: widthTwips,
        pageHeightTwips: heightTwips,
        isLandscape,
        margin: { top: 0, bottom: 0, left: 0, right: 0, header: 0, footer: 0 },
        buildChildren: (needsPageBreakBeforeFirst) => [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            pageBreakBefore: needsPageBreakBeforeFirst,
            spacing: { before: 0, after: 0 },
            children: finalPngBytes
              ? [
                  new ImageRun({
                    type: 'png',
                    data: finalPngBytes,
                    transformation: { width: imgPxW, height: imgPxH },
                  }),
                ]
              : [new TextRun({ text: '' })],
          }),
        ],
      });
      continue;
    }

    let pageChildren = editableBlocksToDocx(pg.blocks);
    if (pageChildren.length === 0) {
      pageChildren = [new Paragraph({ children: [new TextRun('')] })];
    }

    rawSections.push({
      isExact: false,
      pageWidthTwips: widthTwips,
      pageHeightTwips: heightTwips,
      isLandscape,
      margin: {
        top: Math.round(pg.marginTopPt * PT_TO_TWIPS),
        bottom: Math.round(pg.marginBottomPt * PT_TO_TWIPS),
        left: Math.round(pg.marginLeftPt * PT_TO_TWIPS),
        right: Math.round(pg.marginRightPt * PT_TO_TWIPS),
      },
      buildChildren: (needsPageBreakBeforeFirst) =>
        needsPageBreakBeforeFirst
          ? [new Paragraph({ children: [new PageBreak()] }), ...pageChildren]
          : pageChildren,
    });
  }

  // Merge sections that share identical page dimensions & margins
  const mergedSections: {
    properties: {
      page: {
        size: { width: number; height: number; orientation: (typeof PageOrientation)[keyof typeof PageOrientation] };
        margin: { top: number; bottom: number; left: number; right: number; header?: number; footer?: number };
      };
    };
    children: (Paragraph | Table)[];
  }[] = [];

  for (const sec of rawSections) {
    const prev = mergedSections[mergedSections.length - 1];
    const prevW =
      prev?.properties.page.size.orientation === PageOrientation.LANDSCAPE
        ? prev.properties.page.size.height
        : prev?.properties.page.size.width;
    const prevH =
      prev?.properties.page.size.orientation === PageOrientation.LANDSCAPE
        ? prev.properties.page.size.width
        : prev?.properties.page.size.height;

    if (
      prev &&
      Math.abs((prevW || 0) - sec.pageWidthTwips) < 40 &&
      Math.abs((prevH || 0) - sec.pageHeightTwips) < 40 &&
      Math.abs(prev.properties.page.margin.top - sec.margin.top) < 20 &&
      Math.abs(prev.properties.page.margin.left - sec.margin.left) < 20
    ) {
      prev.children.push(...sec.buildChildren(true));
    } else {
      mergedSections.push({
        properties: {
          page: {
            size: sec.isLandscape
              ? {
                  width: sec.pageHeightTwips,
                  height: sec.pageWidthTwips,
                  orientation: PageOrientation.LANDSCAPE,
                }
              : {
                  width: sec.pageWidthTwips,
                  height: sec.pageHeightTwips,
                  orientation: PageOrientation.PORTRAIT,
                },
            margin: sec.margin,
          },
        },
        children: sec.buildChildren(false),
      });
    }
  }

  const doc = new Document({
    creator: 'SonuPix PDF to Word',
    description: 'Word (.docx) converted with exact PDF visual preservation',
    styles: {
      default: {
        document: {
          run: {
            font: 'Calibri',
            size: 22,
          },
        },
      },
    },
    sections: mergedSections,
  });

  const blob = await Packer.toBlob(doc);
  const { stats, previewText } = computeEditableDocMetrics(editableDoc);

  return { blob, previewText, stats };
}

export async function convertPdfToWordDocx(options: PdfToWordOptions): Promise<PdfToWordResult> {
  const { pdfDocument, mode = 'exact', ocrLanguage = 'eng', onProgress } = options;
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

  const editablePages: EditableWordPage[] = [];

  try {
    for (let pageIdx = 1; pageIdx <= numPages; pageIdx++) {
      const basePct = Math.round(((pageIdx - 1) / numPages) * 82) + 5;
      onProgress?.(`Analyzing layout on page ${pageIdx} of ${numPages}...`, basePct);

      const page = await pdfDocument.getPage(pageIdx);
      const viewport = page.getViewport({ scale: 1 });
      const pageWidthPt = Math.max(200, viewport.width);
      const pageHeightPt = Math.max(200, viewport.height);

      // EXACT VISUAL REPLICA MODE: Ultra-sharp edge-to-edge page snapshot + detected interactive text boxes for preview edits
      if (mode === 'exact') {
        onProgress?.(`Rendering exact 1:1 visual layout for page ${pageIdx} of ${numPages}...`, basePct + 3);
        const canvas = await renderPageToCanvas(page, 3.2, 3400);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        const pngBytes = blob ? new Uint8Array(await blob.arrayBuffer()) : undefined;
        const dataUrl = pngBytes ? uint8ToDataUrl(pngBytes) : undefined;

        // Extract tight, non-overlapping clickable line regions + logo/photo/signature graphic regions
        let detectedTextRegions: ExactDetectedTextRegion[] = [];
        let detectedImageRegions: ExactDetectedImageRegion[] = [];
        let extractedRawItems: RawTextItem[] = [];
        try {
          const textContent = await page.getTextContent();
          const { items } = extractRawItems(textContent, viewport, ctx, canvas.width, canvas.height);
          extractedRawItems = items;
          const lines = buildVisualLines(items);
          for (const ln of lines) {
            for (const seg of ln.segments) {
              const txt = sanitizeWordText(seg.text).trim();
              if (!txt) continue;
              const xPt = Math.max(0, seg.x);
              const yPt = Math.max(0, seg.y - seg.fontSize * 0.80);
              const wPt = Math.max(8, seg.right - seg.x);
              const hPt = Math.max(5.5, seg.fontSize * 0.96);
              const primary = seg.spans.find((s) => s.text.trim()) || seg.spans[0];
              const bgHex = sampleBgColorFromCanvas(
                ctx,
                canvas.width,
                canvas.height,
                pageWidthPt,
                pageHeightPt,
                { x0: xPt, y0: yPt, x1: xPt + wPt, y1: yPt + hPt }
              );
              detectedTextRegions.push({
                id: nextId('dt'),
                xPct: (xPt / pageWidthPt) * 100,
                yPct: (yPt / pageHeightPt) * 100,
                wPct: Math.min(100 - (xPt / pageWidthPt) * 100, (wPt / pageWidthPt) * 100),
                hPct: Math.min(100 - (yPt / pageHeightPt) * 100, (hPt / pageHeightPt) * 100),
                text: txt,
                fontSizePt: Math.max(5.5, Math.min(42, seg.fontSize)),
                bold: Boolean(primary?.bold),
                italic: Boolean(primary?.italic),
                colorHex: primary?.colorHex,
                bgHex,
              });
            }
          }

          // Ensure no region box spills vertically into a lower neighbor
          detectedTextRegions.sort((a, b) => a.yPct - b.yPct);
          for (let i = 0; i < detectedTextRegions.length; i++) {
            const cur = detectedTextRegions[i];
            const curRight = cur.xPct + cur.wPct;
            for (let j = i + 1; j < detectedTextRegions.length; j++) {
              const nxt = detectedTextRegions[j];
              if (nxt.yPct - cur.yPct > cur.hPct) break;
              const nxtRight = nxt.xPct + nxt.wPct;
              const horizOverlap = cur.xPct < nxtRight && curRight > nxt.xPct;
              if (horizOverlap && nxt.yPct > cur.yPct + 0.15 && cur.yPct + cur.hPct > nxt.yPct - 0.05) {
                cur.hPct = Math.max(0.6, nxt.yPct - cur.yPct - 0.06);
              }
            }
          }
        } catch {
          detectedTextRegions = [];
        }

        // Also detect raster & vector logos, photos, seals, QR codes, and signatures for direct visual editing
        try {
          const visualEls = await extractPageVisualElements(page, viewport, extractedRawItems, canvas);
          const candidateImgs = visualEls.images.filter(
            (im) => !im.isFullPage && im.width >= 10 && im.height >= 8
          );
          for (const im of candidateImgs) {
            const xPct = Math.max(0, Math.min(99, (im.x / pageWidthPt) * 100));
            const yPct = Math.max(0, Math.min(99, (im.y / pageHeightPt) * 100));
            const wPct = Math.max(1, Math.min(100 - xPct, (im.width / pageWidthPt) * 100));
            const hPct = Math.max(1, Math.min(100 - yPct, (im.height / pageHeightPt) * 100));
            const bgHex = sampleBgColorFromCanvas(
              ctx,
              canvas.width,
              canvas.height,
              pageWidthPt,
              pageHeightPt,
              { x0: im.x, y0: im.y, x1: im.x + im.width, y1: im.y + im.height }
            );
            const label =
              im.width >= im.height * 2.1 && im.height <= 68
                ? 'Signature / Stamp'
                : im.width <= 110 && im.height <= 110
                ? 'Logo / Graphic'
                : 'Image / Photo';
            detectedImageRegions.push({
              id: nextId('di'),
              xPct,
              yPct,
              wPct,
              hPct,
              previewDataUrl: im.previewDataUrl,
              bgHex,
              label,
            });
          }
        } catch {
          detectedImageRegions = [];
        }

        editablePages.push({
          pageNumber: pageIdx,
          pageWidthPt,
          pageHeightPt,
          marginTopPt: 0,
          marginBottomPt: 0,
          marginLeftPt: 0,
          marginRightPt: 0,
          isOcrPage: false,
          isExactSnapshot: true,
          snapshotPngBytes: pngBytes,
          snapshotDataUrl: dataUrl,
          detectedTextRegions,
          textAnnotations: [],
          detectedImageRegions,
          imageAnnotations: [],
          blocks: [],
        });
        continue;
      }

      // Render reference canvas once for true ink colors, vector graphic cropping (QR/logos), and optional OCR
      const refCanvas = typeof document !== 'undefined' ? await renderPageToCanvas(page, 2.2) : null;
      const refCtx = refCanvas ? refCanvas.getContext('2d', { willReadFrequently: true }) : null;

      const textContent = mode === 'ocr' ? null : await page.getTextContent();
      const { items: rawItems, rawJoined } = textContent
        ? extractRawItems(
            textContent,
            viewport,
            refCtx,
            refCanvas?.width || 0,
            refCanvas?.height || 0
          )
        : { items: [], rawJoined: '' };

      const meaningfulWords = rawItems
        .map((i) => i.str)
        .join(' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean).length;
      const garbled = isExtractedTextGarbled(rawJoined);

      const visualEls =
        mode === 'ocr' || !refCanvas
          ? { images: [] as ExtractedImageBlock[], hasFullPageImage: true, hLines: [] as VectorLine[], vLines: [] as VectorLine[], boxes: [] as VectorBox[] }
          : await extractPageVisualElements(page, viewport, rawItems, refCanvas);

      const needsOcr =
        mode === 'ocr' ||
        garbled ||
        meaningfulWords === 0 ||
        (meaningfulWords < 12 && visualEls.hasFullPageImage);

      if (needsOcr && refCanvas) {
        onProgress?.(`Running OCR on page ${pageIdx} of ${numPages}...`, basePct + 4);
        const worker = await getOcrWorker();
        const hiResCanvas = await renderPageToCanvas(page, 2.8);
        const nonFullImgs = visualEls.images.filter((im) => !im.isFullPage);
        const ocrPage = await ocrCanvasToEditablePage(
          worker,
          hiResCanvas,
          pageIdx,
          pageWidthPt,
          pageHeightPt,
          nonFullImgs
        );

        if (ocrPage.blocks.length > 0) {
          editablePages.push(ocrPage);
        } else if (rawItems.length > 0 && !garbled) {
          const margins = computeDynamicMargins(rawItems, nonFullImgs, visualEls.hLines, visualEls.boxes, pageWidthPt, pageHeightPt);
          const contentWidthPt = Math.max(180, pageWidthPt - margins.left - margins.right);
          const lines = buildVisualLines(rawItems);
          const bodySize = estimateBodyFontSize(lines);
          editablePages.push({
            pageNumber: pageIdx,
            pageWidthPt,
            pageHeightPt,
            marginTopPt: margins.top,
            marginBottomPt: margins.bottom,
            marginLeftPt: margins.left,
            marginRightPt: margins.right,
            isOcrPage: false,
            blocks: buildEditableLayoutTree(
              {
                x0: margins.left,
                y0: margins.top,
                x1: pageWidthPt - margins.right,
                y1: pageHeightPt - margins.bottom,
                items: rawItems,
                images: nonFullImgs,
                hLines: visualEls.hLines,
                vLines: visualEls.vLines,
                boxes: visualEls.boxes,
              },
              contentWidthPt,
              bodySize
            ),
          });
        } else {
          // Pure scanned artwork fallback
          const blob = await new Promise<Blob | null>((resolve) => hiResCanvas.toBlob(resolve, 'image/png'));
          const fallbackBlocks: EditableWordBlock[] = [];
          if (blob) {
            const pngBytes = new Uint8Array(await blob.arrayBuffer());
            const availW = pageWidthPt - 36;
            const availH = pageHeightPt - 36;
            const fit = Math.min(availW / pageWidthPt, availH / pageHeightPt);
            fallbackBlocks.push({
              id: nextId('img'),
              kind: 'image',
              pngBytes,
              previewDataUrl: uint8ToDataUrl(pngBytes),
              widthPx: Math.max(32, Math.round(pageWidthPt * fit * PT_TO_PX_96)),
              heightPx: Math.max(32, Math.round(pageHeightPt * fit * PT_TO_PX_96)),
              alignment: 'center',
            });
          }
          editablePages.push({
            pageNumber: pageIdx,
            pageWidthPt,
            pageHeightPt,
            marginTopPt: 18,
            marginBottomPt: 18,
            marginLeftPt: 18,
            marginRightPt: 18,
            isOcrPage: true,
            blocks: fallbackBlocks,
          });
        }
      } else {
        // Digital PDF: Full 2D layout reconstruction (columns, Aadhaar/ID cards, tables, boxes, vector graphics & photos)
        const skipFullPage = meaningfulWords >= 10 && visualEls.hasFullPageImage;
        const activeImages = visualEls.images.filter((im) => !(skipFullPage && im.isFullPage));

        const margins = computeDynamicMargins(
          rawItems,
          activeImages,
          visualEls.hLines,
          visualEls.boxes,
          pageWidthPt,
          pageHeightPt
        );
        const contentWidthPt = Math.max(180, pageWidthPt - margins.left - margins.right);
        const lines = buildVisualLines(rawItems);
        const bodySize = estimateBodyFontSize(lines);

        const rootRegion: PageRegionData = {
          x0: margins.left,
          y0: margins.top,
          x1: pageWidthPt - margins.right,
          y1: pageHeightPt - margins.bottom,
          items: rawItems,
          images: activeImages,
          hLines: visualEls.hLines,
          vLines: visualEls.vLines,
          boxes: visualEls.boxes,
        };

        const pageBlocks = buildEditableLayoutTree(rootRegion, contentWidthPt, bodySize);

        editablePages.push({
          pageNumber: pageIdx,
          pageWidthPt,
          pageHeightPt,
          marginTopPt: margins.top,
          marginBottomPt: margins.bottom,
          marginLeftPt: margins.left,
          marginRightPt: margins.right,
          isOcrPage: false,
          blocks: pageBlocks,
        });
      }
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

  onProgress?.('Building editable Word (.docx) package...', 92);
  const editableDoc: EditableWordDocument = { pages: editablePages };
  const built = await buildWordDocxFromEditable(editableDoc);
  onProgress?.('Done!', 100);

  return {
    blob: built.blob,
    previewText: built.previewText,
    stats: built.stats,
    editableDoc,
  };
}
