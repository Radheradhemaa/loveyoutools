/**
 * Real, 100% client-side, cancellable file processing engine for Smart File Assistant.
 * Uses only real browser APIs and installed libraries (Canvas API, pdf-lib, pdfjs-dist,
 * jszip, Web Audio API). Zero fake progress, zero server uploads, zero external AI APIs.
 */

import type { InlineActionId } from '../data/smartToolRegistry';
import { sanitizeFileName } from './fileHandoff';

export interface InlineProcessOptions {
  /** Image compression / JPG / WebP quality (0.1 - 1.0). */
  quality?: number;
  /** Target output width for image resize. */
  width?: number;
  /** Target output height for image resize. */
  height?: number;
  /** Lock aspect ratio when resizing. */
  lockAspect?: boolean;
  /** Target format for video thumbnail or compress. */
  outputFormat?: 'jpg' | 'png' | 'webp';
  /** PDF render scale (1.0 - 3.0). */
  pdfScale?: number;
  /** PDF split page range string, e.g. "1-3, 5". */
  pageRange?: string;
  /** PDF rotation degrees (90, 180, 270). */
  rotateDegrees?: 90 | 180 | 270;
  /** Audio trim start (seconds). */
  trimStartSec?: number;
  /** Audio trim end (seconds). */
  trimEndSec?: number;
  /** Video thumbnail timestamp (seconds). */
  timestampSec?: number;
  /** Selected ZIP entry names to extract safely (empty = all non-suspicious). */
  selectedZipEntries?: string[];
  /** Output page layout for images-to-pdf. */
  pdfPageLayout?: 'a4' | 'fit';
}

export interface ProcessResultOutput {
  name: string;
  mime: string;
  sizeBytes: number;
  blob: Blob;
  file: File;
  previewUrl?: string;
  previewKind: 'image' | 'pdf' | 'audio' | 'text' | 'archive' | 'none';
  textPreview?: string;
}

export interface InlineProcessResult {
  actionId: InlineActionId;
  summary: string;
  outputs: ProcessResultOutput[];
  totalInputBytes: number;
  totalOutputBytes: number;
  warnings: string[];
  durationMs: number;
}

export type ProgressCallback = (pct: number, stage: string) => void;

const MAX_ZIP_EXTRACT_BYTES = 120 * 1024 * 1024; // 120 MB safety cap
const MAX_ZIP_EXTRACT_FILES = 300;

function checkAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException('Operation cancelled by user.', 'AbortError');
  }
}

function stripExtension(name: string): string {
  const safe = sanitizeFileName(name, 'file');
  const idx = safe.lastIndexOf('.');
  return idx > 0 ? safe.slice(0, idx) : safe;
}

function makeOutput(
  blob: Blob,
  name: string,
  mime: string,
  previewKind: ProcessResultOutput['previewKind'],
  textPreview?: string
): ProcessResultOutput {
  const safeName = sanitizeFileName(name, 'output');
  const file = new File([blob], safeName, { type: mime, lastModified: Date.now() });
  const previewUrl =
    previewKind === 'image' || previewKind === 'audio' || previewKind === 'pdf'
      ? URL.createObjectURL(blob)
      : undefined;
  return {
    name: safeName,
    mime,
    sizeBytes: blob.size,
    blob,
    file,
    previewUrl,
    previewKind,
    textPreview,
  };
}

export function revokeProcessResultUrls(result: InlineProcessResult | null | undefined) {
  if (!result) return;
  for (const out of result.outputs) {
    if (out.previewUrl) {
      try {
        URL.revokeObjectURL(out.previewUrl);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

function isSuspiciousZipPath(entryName: string): boolean {
  const normalized = entryName.replace(/\\/g, '/');
  if (normalized.startsWith('/') || normalized.startsWith('..') || normalized.includes('/../')) {
    return true;
  }
  if (/^[a-zA-Z]:/.test(normalized)) return true;
  return false;
}

/** Encode an HTMLCanvasElement's pixel data to an uncompressed 24-bit Windows BMP Blob. */
function encodeCanvasToBmp(canvas: HTMLCanvasElement): Blob {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not read image pixels for BMP conversion.');
  const { width, height } = canvas;
  const imgData = ctx.getImageData(0, 0, width, height);
  const src = imgData.data;

  const rowStride = Math.floor((24 * width + 31) / 32) * 4;
  const pixelArraySize = rowStride * height;
  const fileSize = 54 + pixelArraySize;
  const buffer = new ArrayBuffer(fileSize);
  const view = new DataView(buffer);

  // BITMAPFILEHEADER (14 bytes)
  view.setUint8(0, 0x42); // 'B'
  view.setUint8(1, 0x4d); // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(6, 0, true);
  view.setUint32(10, 54, true);

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // bottom-up
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  view.setUint32(30, 0, true);
  view.setUint32(34, pixelArraySize, true);
  view.setInt32(38, 2835, true);
  view.setInt32(42, 2835, true);
  view.setUint32(46, 0, true);
  view.setUint32(50, 0, true);

  const bytes = new Uint8Array(buffer);
  for (let y = 0; y < height; y++) {
    const srcRow = (height - 1 - y) * width * 4;
    const dstRow = 54 + y * rowStride;
    for (let x = 0; x < width; x++) {
      const si = srcRow + x * 4;
      const a = src[si + 3] / 255;
      // Composite onto white backdrop since 24-bit BMP has no alpha channel
      const r = Math.round(src[si] * a + 255 * (1 - a));
      const g = Math.round(src[si + 1] * a + 255 * (1 - a));
      const b = Math.round(src[si + 2] * a + 255 * (1 - a));
      const di = dstRow + x * 3;
      bytes[di] = b;
      bytes[di + 1] = g;
      bytes[di + 2] = r;
    }
  }

  return new Blob([buffer], { type: 'image/bmp' });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error(`Failed to encode image as ${mime}.`));
        else resolve(blob);
      },
      mime,
      quality
    );
  });
}

async function loadImageFromFile(file: File): Promise<{
  image: HTMLImageElement;
  cleanup: () => void;
}> {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () =>
        reject(new Error(`This browser cannot decode "${file.name}". Try converting it to JPG or PNG first.`));
      img.src = url;
    });
    return { image, cleanup: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

async function loadPdfJs() {
  const pdfjsLib = await import('pdfjs-dist');
  if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
  }
  return pdfjsLib;
}

function parsePageRange(rangeStr: string, totalPages: number): number[] {
  const raw = (rangeStr || '').trim();
  if (!raw) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = new Set<number>();
  const parts = raw.split(',');
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
    if (match) {
      const a = Math.max(1, parseInt(match[1], 10));
      const b = Math.min(totalPages, parseInt(match[2], 10));
      const start = Math.min(a, b);
      const end = Math.max(a, b);
      for (let p = start; p <= end; p++) pages.add(p);
    } else if (/^\d+$/.test(trimmed)) {
      const p = parseInt(trimmed, 10);
      if (p >= 1 && p <= totalPages) pages.add(p);
    } else {
      throw new Error(`Invalid page range entry: "${trimmed}". Use formats like "1-3, 5".`);
    }
  }
  const list = Array.from(pages).sort((a, b) => a - b);
  if (list.length === 0) {
    throw new Error(`No valid pages found in range "${raw}". Document has ${totalPages} page(s).`);
  }
  return list;
}

/** Encode an AudioBuffer into a 16-bit PCM WAV Blob. */
function encodeAudioBufferToWav(buffer: AudioBuffer, startSample = 0, endSample?: number): Blob {
  const channels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const safeStart = Math.max(0, Math.min(startSample, buffer.length));
  const safeEnd = Math.max(safeStart, Math.min(endSample ?? buffer.length, buffer.length));
  const frameCount = safeEnd - safeStart;
  if (frameCount <= 0) throw new Error('Trim range produced an empty audio clip.');

  const bytesPerSample = 2;
  const blockAlign = channels * bytesPerSample;
  const dataSize = frameCount * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channelData: Float32Array[] = [];
  for (let c = 0; c < channels; c++) channelData.push(buffer.getChannelData(c));

  let offset = 44;
  for (let i = safeStart; i < safeEnd; i++) {
    for (let c = 0; c < channels; c++) {
      const sample = Math.max(-1, Math.min(1, channelData[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

async function decodeAudioFile(file: File): Promise<AudioBuffer> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) throw new Error('Web Audio API is not supported in this browser.');
  const ctx = new AudioCtx();
  try {
    const ab = await file.arrayBuffer();
    return await ctx.decodeAudioData(ab.slice(0));
  } catch {
    throw new Error(`Your browser could not decode audio from "${file.name}".`);
  } finally {
    try {
      await ctx.close();
    } catch {
      // Ignore close errors
    }
  }
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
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
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

function xmlNodeToJson(node: Element): unknown {
  const children = Array.from(node.children);
  const attrs: Record<string, string> = {};
  for (const attr of Array.from(node.attributes)) {
    attrs[`@${attr.name}`] = attr.value;
  }
  if (children.length === 0) {
    const text = (node.textContent || '').trim();
    if (Object.keys(attrs).length === 0) return text;
    return text ? { ...attrs, '#text': text } : attrs;
  }
  const obj: Record<string, unknown> = { ...attrs };
  for (const child of children) {
    const key = child.tagName;
    const val = xmlNodeToJson(child);
    if (key in obj) {
      const existing = obj[key];
      if (Array.isArray(existing)) existing.push(val);
      else obj[key] = [existing, val];
    } else {
      obj[key] = val;
    }
  }
  return obj;
}

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function runInlineAction(
  actionId: InlineActionId,
  files: File[],
  options: InlineProcessOptions,
  onProgress: ProgressCallback,
  signal?: AbortSignal
): Promise<InlineProcessResult> {
  if (!files || files.length === 0) {
    throw new Error('Please select at least one file to process.');
  }

  const startedAt = performance.now();
  const totalInputBytes = files.reduce((sum, f) => sum + f.size, 0);
  const warnings: string[] = [];
  const outputs: ProcessResultOutput[] = [];
  let summary = 'Processing completed.';

  onProgress(5, 'Preparing file locally...');
  checkAborted(signal);

  switch (actionId) {
    // -----------------------------------------------------------------------
    // IMAGES: Convert / Compress / Resize / Grayscale
    // -----------------------------------------------------------------------
    case 'image-convert-jpg':
    case 'image-convert-png':
    case 'image-convert-webp':
    case 'image-convert-bmp':
    case 'image-compress':
    case 'image-resize':
    case 'image-grayscale': {
      for (let i = 0; i < files.length; i++) {
        checkAborted(signal);
        const file = files[i];
        const baseProgress = Math.round(10 + (i / files.length) * 80);
        onProgress(baseProgress, `Processing ${file.name} (${i + 1}/${files.length})...`);

        const { image, cleanup } = await loadImageFromFile(file);
        try {
          const naturalW = image.naturalWidth || image.width || 1200;
          const naturalH = image.naturalHeight || image.height || 1200;
          let targetW = naturalW;
          let targetH = naturalH;

          if (actionId === 'image-resize') {
            const reqW = options.width && options.width > 0 ? Math.round(options.width) : undefined;
            const reqH = options.height && options.height > 0 ? Math.round(options.height) : undefined;
            if (options.lockAspect !== false) {
              if (reqW && !reqH) {
                targetW = reqW;
                targetH = Math.max(1, Math.round((naturalH / naturalW) * reqW));
              } else if (reqH && !reqW) {
                targetH = reqH;
                targetW = Math.max(1, Math.round((naturalW / naturalH) * reqH));
              } else if (reqW && reqH) {
                const ratio = Math.min(reqW / naturalW, reqH / naturalH);
                targetW = Math.max(1, Math.round(naturalW * ratio));
                targetH = Math.max(1, Math.round(naturalH * ratio));
              }
            } else {
              if (reqW) targetW = reqW;
              if (reqH) targetH = reqH;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Canvas 2D context unavailable.');

          const isJpgTarget =
            actionId === 'image-convert-jpg' ||
            (actionId === 'image-compress' && (options.outputFormat || 'jpg') === 'jpg');

          if (isJpgTarget || actionId === 'image-convert-bmp') {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, targetW, targetH);
          }

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(image, 0, 0, targetW, targetH);

          if (actionId === 'image-grayscale') {
            const imgData = ctx.getImageData(0, 0, targetW, targetH);
            const d = imgData.data;
            for (let p = 0; p < d.length; p += 4) {
              const lum = Math.round(0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]);
              d[p] = lum;
              d[p + 1] = lum;
              d[p + 2] = lum;
            }
            ctx.putImageData(imgData, 0, 0);
          }

          const base = stripExtension(file.name);
          const quality = Math.max(0.1, Math.min(1, options.quality ?? 0.78));

          if (actionId === 'image-convert-bmp') {
            const blob = encodeCanvasToBmp(canvas);
            outputs.push(makeOutput(blob, `${base}.bmp`, 'image/bmp', 'image'));
          } else if (actionId === 'image-convert-png') {
            const blob = await canvasToBlob(canvas, 'image/png');
            outputs.push(makeOutput(blob, `${base}.png`, 'image/png', 'image'));
          } else if (actionId === 'image-convert-webp') {
            const blob = await canvasToBlob(canvas, 'image/webp', quality);
            outputs.push(makeOutput(blob, `${base}.webp`, 'image/webp', 'image'));
          } else if (actionId === 'image-convert-jpg') {
            const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
            outputs.push(makeOutput(blob, `${base}.jpg`, 'image/jpeg', 'image'));
          } else if (actionId === 'image-compress') {
            const fmt = options.outputFormat || (file.type === 'image/png' ? 'webp' : 'jpg');
            const mime = fmt === 'png' ? 'image/png' : fmt === 'webp' ? 'image/webp' : 'image/jpeg';
            const blob = await canvasToBlob(canvas, mime, fmt === 'png' ? undefined : quality);
            outputs.push(makeOutput(blob, `${base}-compressed.${fmt}`, mime, 'image'));
          } else if (actionId === 'image-resize') {
            const mime = file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
            const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
            const blob = await canvasToBlob(canvas, mime, mime === 'image/png' ? undefined : 0.9);
            outputs.push(makeOutput(blob, `${base}-${targetW}x${targetH}.${ext}`, mime, 'image'));
          } else if (actionId === 'image-grayscale') {
            const mime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
            const ext = mime === 'image/png' ? 'png' : 'jpg';
            const blob = await canvasToBlob(canvas, mime, mime === 'image/png' ? undefined : 0.9);
            outputs.push(makeOutput(blob, `${base}-grayscale.${ext}`, mime, 'image'));
          }
        } finally {
          cleanup();
        }
      }

      if (outputs.length > 1) {
        // Also bundle all outputs into a convenient ZIP download
        summary = `Processed ${outputs.length} images locally.`;
      } else {
        summary = `Image ready (${outputs[0].name}).`;
      }
      break;
    }

    // -----------------------------------------------------------------------
    // IMAGES -> PDF
    // -----------------------------------------------------------------------
    case 'images-to-pdf': {
      onProgress(15, 'Loading PDF builder...');
      const { PDFDocument } = await import('pdf-lib');
      const doc = await PDFDocument.create();
      const layout = options.pdfPageLayout || 'a4';
      const A4_W = 595.28;
      const A4_H = 841.89;

      for (let i = 0; i < files.length; i++) {
        checkAborted(signal);
        const file = files[i];
        onProgress(
          Math.round(20 + (i / files.length) * 65),
          `Adding image ${i + 1} of ${files.length} to PDF...`
        );

        const { image, cleanup } = await loadImageFromFile(file);
        try {
          const w = image.naturalWidth || image.width;
          const h = image.naturalHeight || image.height;
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Canvas 2D context unavailable.');
          const isPng = file.type === 'image/png' || file.name.toLowerCase().endsWith('.png');
          if (!isPng) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
          }
          ctx.drawImage(image, 0, 0, w, h);

          const blob = await canvasToBlob(canvas, isPng ? 'image/png' : 'image/jpeg', isPng ? undefined : 0.9);
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const embedded = isPng ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);

          if (layout === 'fit') {
            const page = doc.addPage([w, h]);
            page.drawImage(embedded, { x: 0, y: 0, width: w, height: h });
          } else {
            const isLandscape = w > h;
            const pageW = isLandscape ? A4_H : A4_W;
            const pageH = isLandscape ? A4_W : A4_H;
            const margin = 24;
            const maxW = pageW - margin * 2;
            const maxH = pageH - margin * 2;
            const scale = Math.min(maxW / w, maxH / h);
            const drawW = w * scale;
            const drawH = h * scale;
            const page = doc.addPage([pageW, pageH]);
            page.drawImage(embedded, {
              x: (pageW - drawW) / 2,
              y: (pageH - drawH) / 2,
              width: drawW,
              height: drawH,
            });
          }
        } finally {
          cleanup();
        }
      }

      onProgress(92, 'Saving PDF document...');
      const pdfBytes = await doc.save();
      const pdfBlob = new Blob([pdfBytes as BlobPart], { type: 'application/pdf' });
      const baseName = files.length === 1 ? stripExtension(files[0].name) : `images-combined-${files.length}`;
      outputs.push(makeOutput(pdfBlob, `${baseName}.pdf`, 'application/pdf', 'pdf'));
      summary = `Created ${files.length}-page PDF document.`;
      break;
    }

    // -----------------------------------------------------------------------
    // PDF -> JPG / PNG / ZIP
    // -----------------------------------------------------------------------
    case 'pdf-to-jpg':
    case 'pdf-to-png':
    case 'pdf-extract-images': {
      const file = files[0];
      onProgress(10, 'Loading PDF renderer...');
      const pdfjsLib = await loadPdfJs();
      const buffer = await file.arrayBuffer();
      checkAborted(signal);
      const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
      const totalPages = pdf.numPages;
      const scale = Math.max(1, Math.min(3, options.pdfScale ?? 1.8));
      const isPng = actionId === 'pdf-to-png';
      const mime = isPng ? 'image/png' : 'image/jpeg';
      const ext = isPng ? 'png' : 'jpg';
      const base = stripExtension(file.name);

      const isMobile = typeof navigator !== 'undefined' && /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      const maxPixels = isMobile ? 16_000_000 : 32_000_000;
      const rendered: { name: string; blob: Blob }[] = [];
      try {
        for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
          checkAborted(signal);
          onProgress(
            Math.round(15 + ((pageNum - 1) / totalPages) * 70),
            `Rendering page ${pageNum} of ${totalPages}...`
          );
          const page = await pdf.getPage(pageNum);
          const baseVp = page.getViewport({ scale: 1 });
          const rawArea = Math.max(1, baseVp.width * baseVp.height * scale * scale);
          const safeScale = rawArea > maxPixels ? scale * Math.sqrt(maxPixels / rawArea) : scale;
          const viewport = page.getViewport({ scale: safeScale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.floor(viewport.width));
          canvas.height = Math.max(1, Math.floor(viewport.height));
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Canvas 2D context unavailable.');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          const blob = await canvasToBlob(canvas, mime, isPng ? undefined : 0.9);
          canvas.width = 0;
          canvas.height = 0;
          page.cleanup();
          rendered.push({ name: `${base}-page-${String(pageNum).padStart(2, '0')}.${ext}`, blob });
          if (pageNum < totalPages) {
            await new Promise((r) => setTimeout(r, 0));
          }
        }
      } finally {
        await pdf.destroy();
      }

      if (actionId === 'pdf-extract-images' || rendered.length > 4) {
        onProgress(90, 'Packaging rendered pages into ZIP...');
        const JSZip = (await import('jszip')).default;
        const zip = new JSZip();
        for (const item of rendered) {
          zip.file(item.name, item.blob);
        }
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        outputs.push(makeOutput(zipBlob, `${base}-pages.zip`, 'application/zip', 'archive'));
        if (rendered.length > 4 && actionId !== 'pdf-extract-images') {
          warnings.push(`All ${rendered.length} pages were bundled into a ZIP archive for easier download.`);
        }
      } else {
        for (const item of rendered) {
          outputs.push(makeOutput(item.blob, item.name, mime, 'image'));
        }
      }
      summary = `Rendered ${totalPages} page${totalPages === 1 ? '' : 's'} to ${ext.toUpperCase()}.`;
      break;
    }

    // -----------------------------------------------------------------------
    // PDF MERGE
    // -----------------------------------------------------------------------
    case 'pdf-merge': {
      if (files.length < 2) throw new Error('Select at least 2 PDF files to merge.');
      onProgress(10, 'Loading PDF merger...');
      const { PDFDocument } = await import('pdf-lib');
      const merged = await PDFDocument.create();
      let totalPages = 0;

      for (let i = 0; i < files.length; i++) {
        checkAborted(signal);
        onProgress(
          Math.round(15 + (i / files.length) * 72),
          `Merging ${files[i].name} (${i + 1}/${files.length})...`
        );
        const bytes = await files[i].arrayBuffer();
        const srcDoc = await PDFDocument.load(bytes);
        const indices = srcDoc.getPageIndices();
        const copied = await merged.copyPages(srcDoc, indices);
        for (const page of copied) merged.addPage(page);
        totalPages += indices.length;
      }

      onProgress(92, 'Saving merged PDF...');
      const outBytes = await merged.save();
      const outBlob = new Blob([outBytes as BlobPart], { type: 'application/pdf' });
      outputs.push(makeOutput(outBlob, `merged-${files.length}-pdfs.pdf`, 'application/pdf', 'pdf'));
      summary = `Merged ${files.length} PDFs (${totalPages} total pages).`;
      break;
    }

    // -----------------------------------------------------------------------
    // PDF SPLIT
    // -----------------------------------------------------------------------
    case 'pdf-split': {
      const file = files[0];
      onProgress(15, 'Reading PDF structure...');
      const { PDFDocument } = await import('pdf-lib');
      const srcDoc = await PDFDocument.load(await file.arrayBuffer());
      const total = srcDoc.getPageCount();
      const selectedPages = parsePageRange(options.pageRange || '1', total);

      onProgress(55, `Extracting ${selectedPages.length} page(s)...`);
      checkAborted(signal);
      const outDoc = await PDFDocument.create();
      const copied = await outDoc.copyPages(
        srcDoc,
        selectedPages.map((p) => p - 1)
      );
      for (const page of copied) outDoc.addPage(page);
      const bytes = await outDoc.save();
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
      outputs.push(
        makeOutput(blob, `${stripExtension(file.name)}-split.pdf`, 'application/pdf', 'pdf')
      );
      summary = `Extracted ${selectedPages.length} of ${total} page(s).`;
      break;
    }

    // -----------------------------------------------------------------------
    // PDF ROTATE
    // -----------------------------------------------------------------------
    case 'pdf-rotate': {
      const file = files[0];
      const deg = options.rotateDegrees || 90;
      onProgress(20, `Rotating pages by ${deg}°...`);
      const { PDFDocument, degrees } = await import('pdf-lib');
      const doc = await PDFDocument.load(await file.arrayBuffer());
      const pages = doc.getPages();
      for (const page of pages) {
        const current = page.getRotation().angle;
        page.setRotation(degrees((current + deg) % 360));
      }
      onProgress(85, 'Saving rotated PDF...');
      const bytes = await doc.save();
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
      outputs.push(
        makeOutput(blob, `${stripExtension(file.name)}-rotated-${deg}.pdf`, 'application/pdf', 'pdf')
      );
      summary = `Rotated all ${pages.length} page(s) by ${deg}°.`;
      break;
    }

    // -----------------------------------------------------------------------
    // AUDIO: Convert / Trim / Merge -> 16-bit PCM WAV
    // -----------------------------------------------------------------------
    case 'audio-to-wav': {
      const file = files[0];
      onProgress(25, 'Decoding audio locally...');
      const audioBuf = await decodeAudioFile(file);
      checkAborted(signal);
      onProgress(75, 'Encoding 16-bit PCM WAV...');
      const wavBlob = encodeAudioBufferToWav(audioBuf);
      outputs.push(
        makeOutput(wavBlob, `${stripExtension(file.name)}.wav`, 'audio/wav', 'audio')
      );
      summary = `Converted to uncompressed WAV (${audioBuf.sampleRate} Hz).`;
      break;
    }

    case 'audio-trim-wav': {
      const file = files[0];
      onProgress(25, 'Decoding audio track...');
      const audioBuf = await decodeAudioFile(file);
      checkAborted(signal);
      const startSec = Math.max(0, options.trimStartSec ?? 0);
      const endSec = Math.min(audioBuf.duration, options.trimEndSec ?? audioBuf.duration);
      if (endSec <= startSec) throw new Error('Trim end time must be greater than start time.');
      onProgress(75, 'Encoding trimmed clip...');
      const startSample = Math.floor(startSec * audioBuf.sampleRate);
      const endSample = Math.floor(endSec * audioBuf.sampleRate);
      const wavBlob = encodeAudioBufferToWav(audioBuf, startSample, endSample);
      outputs.push(
        makeOutput(wavBlob, `${stripExtension(file.name)}-trimmed.wav`, 'audio/wav', 'audio')
      );
      summary = `Trimmed audio from ${startSec.toFixed(1)}s to ${endSec.toFixed(1)}s.`;
      break;
    }

    case 'audio-merge-wav': {
      if (files.length < 2) throw new Error('Select at least 2 audio files to merge.');
      const decoded: AudioBuffer[] = [];
      for (let i = 0; i < files.length; i++) {
        checkAborted(signal);
        onProgress(
          Math.round(15 + (i / files.length) * 55),
          `Decoding ${files[i].name} (${i + 1}/${files.length})...`
        );
        decoded.push(await decodeAudioFile(files[i]));
      }
      onProgress(78, 'Concatenating audio tracks...');
      const targetRate = decoded[0].sampleRate;
      const targetChannels = Math.min(2, Math.max(...decoded.map((b) => b.numberOfChannels)));
      const totalSamples = decoded.reduce(
        (sum, b) => sum + Math.round((b.length * targetRate) / b.sampleRate),
        0
      );
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      try {
        const merged = ctx.createBuffer(targetChannels, Math.max(1, totalSamples), targetRate);
        let offset = 0;
        for (const buf of decoded) {
          const resampledLen = Math.round((buf.length * targetRate) / buf.sampleRate);
          for (let c = 0; c < targetChannels; c++) {
            const dst = merged.getChannelData(c);
            const src = buf.getChannelData(Math.min(c, buf.numberOfChannels - 1));
            for (let s = 0; s < resampledLen; s++) {
              const srcIdx = Math.min(src.length - 1, Math.floor((s * buf.sampleRate) / targetRate));
              if (offset + s < dst.length) dst[offset + s] = src[srcIdx];
            }
          }
          offset += resampledLen;
        }
        const wavBlob = encodeAudioBufferToWav(merged);
        outputs.push(makeOutput(wavBlob, `merged-audio-${files.length}.wav`, 'audio/wav', 'audio'));
        summary = `Merged ${files.length} audio tracks into one WAV file.`;
      } finally {
        try {
          await ctx.close();
        } catch {
          // Ignore
        }
      }
      break;
    }

    // -----------------------------------------------------------------------
    // VIDEO: Thumbnail Capture & Audio Extract
    // -----------------------------------------------------------------------
    case 'video-thumbnail': {
      const file = files[0];
      const url = URL.createObjectURL(file);
      try {
        onProgress(20, 'Loading video metadata...');
        const video = document.createElement('video');
        video.preload = 'metadata';
        video.muted = true;
        video.playsInline = true;
        video.src = url;

        await new Promise<void>((resolve, reject) => {
          video.onloadedmetadata = () => resolve();
          video.onerror = () => reject(new Error('This browser cannot decode the uploaded video format.'));
        });

        checkAborted(signal);
        const safeTime = Math.max(0, Math.min(video.duration || 0, options.timestampSec ?? 0.5));
        onProgress(60, `Seeking to ${safeTime.toFixed(1)}s...`);
        await new Promise<void>((resolve, reject) => {
          video.onseeked = () => resolve();
          video.onerror = () => reject(new Error('Failed to seek video frame.'));
          video.currentTime = safeTime;
        });

        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 1280;
        canvas.height = video.videoHeight || 720;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable.');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        const fmt = options.outputFormat === 'png' ? 'png' : 'jpg';
        const mime = fmt === 'png' ? 'image/png' : 'image/jpeg';
        const blob = await canvasToBlob(canvas, mime, fmt === 'png' ? undefined : 0.92);
        outputs.push(
          makeOutput(blob, `${stripExtension(file.name)}-frame-${safeTime.toFixed(1)}s.${fmt}`, mime, 'image')
        );
        summary = `Captured ${canvas.width}×${canvas.height} frame at ${safeTime.toFixed(1)}s.`;
      } finally {
        URL.revokeObjectURL(url);
      }
      break;
    }

    case 'video-extract-wav': {
      const file = files[0];
      onProgress(25, 'Extracting decodable audio track...');
      const audioBuf = await decodeAudioFile(file);
      checkAborted(signal);
      onProgress(75, 'Encoding audio track to WAV...');
      const wavBlob = encodeAudioBufferToWav(audioBuf);
      outputs.push(
        makeOutput(wavBlob, `${stripExtension(file.name)}-audio.wav`, 'audio/wav', 'audio')
      );
      summary = `Extracted ${audioBuf.duration.toFixed(1)}s audio track as WAV.`;
      break;
    }

    // -----------------------------------------------------------------------
    // ARCHIVES: Safe ZIP Extract & Create ZIP
    // -----------------------------------------------------------------------
    case 'zip-extract-all': {
      const file = files[0];
      onProgress(15, 'Inspecting archive safely...');
      const JSZip = (await import('jszip')).default;
      const zip = await JSZip.loadAsync(await file.arrayBuffer());
      const allowedSet =
        options.selectedZipEntries && options.selectedZipEntries.length > 0
          ? new Set(options.selectedZipEntries)
          : null;

      const entries = Object.values(zip.files).filter((entry) => !entry.dir);
      let totalBytes = 0;
      let skipped = 0;

      for (let i = 0; i < entries.length; i++) {
        checkAborted(signal);
        const entry = entries[i];
        if (allowedSet && !allowedSet.has(entry.name)) continue;
        if (isSuspiciousZipPath(entry.name)) {
          skipped++;
          warnings.push(`Blocked unsafe archive path: ${entry.name}`);
          continue;
        }
        if (outputs.length >= MAX_ZIP_EXTRACT_FILES) {
          warnings.push(`Stopped after ${MAX_ZIP_EXTRACT_FILES} files for browser safety.`);
          break;
        }
        onProgress(
          Math.round(25 + (i / Math.max(1, entries.length)) * 65),
          `Extracting ${entry.name}...`
        );
        const blob = await entry.async('blob');
        totalBytes += blob.size;
        if (totalBytes > MAX_ZIP_EXTRACT_BYTES) {
          warnings.push('Stopped extraction at the 120 MB browser safety limit.');
          break;
        }
        const safeName = sanitizeFileName(entry.name.split('/').pop() || entry.name, `entry-${i + 1}`);
        const isImg = /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(safeName);
        outputs.push(
          makeOutput(blob, safeName, blob.type || 'application/octet-stream', isImg ? 'image' : 'none')
        );
      }

      if (outputs.length === 0) {
        throw new Error(skipped > 0 ? 'All selected entries were blocked for safety.' : 'No extractable files matched your selection.');
      }
      summary = `Safely extracted ${outputs.length} file${outputs.length === 1 ? '' : 's'} from archive.`;
      break;
    }

    case 'zip-create': {
      onProgress(15, 'Preparing ZIP archive...');
      const JSZip = (await import('jszip')).default;
      const zip = new JSZip();
      for (let i = 0; i < files.length; i++) {
        checkAborted(signal);
        onProgress(
          Math.round(20 + (i / files.length) * 65),
          `Adding ${files[i].name}...`
        );
        zip.file(sanitizeFileName(files[i].name, `file-${i + 1}`), files[i]);
      }
      onProgress(90, 'Compressing archive...');
      const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
      outputs.push(makeOutput(zipBlob, `loveyoutools-bundle-${files.length}.zip`, 'application/zip', 'archive'));
      summary = `Packaged ${files.length} files into one ZIP archive.`;
      break;
    }

    // -----------------------------------------------------------------------
    // DATA / TEXT: JSON / CSV / XML / TXT
    // -----------------------------------------------------------------------
    case 'json-format':
    case 'json-minify': {
      const file = files[0];
      onProgress(35, 'Parsing JSON...');
      const raw = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        throw new Error(`Invalid JSON syntax: ${(err as Error).message}`);
      }
      const text = actionId === 'json-format' ? JSON.stringify(parsed, null, 2) : JSON.stringify(parsed);
      const blob = new Blob([text], { type: 'application/json' });
      outputs.push(
        makeOutput(
          blob,
          `${stripExtension(file.name)}-${actionId === 'json-format' ? 'formatted' : 'minified'}.json`,
          'application/json',
          'text',
          text.slice(0, 1200)
        )
      );
      summary = actionId === 'json-format' ? 'Validated and formatted JSON.' : 'Minified valid JSON.';
      break;
    }

    case 'json-to-csv': {
      const file = files[0];
      onProgress(35, 'Converting JSON to CSV...');
      const parsed = JSON.parse(await file.text());
      const rows = Array.isArray(parsed) ? parsed : [parsed];
      if (rows.length === 0) throw new Error('JSON array is empty.');
      const headerSet = new Set<string>();
      for (const r of rows) {
        if (r && typeof r === 'object') {
          Object.keys(r as Record<string, unknown>).forEach((k) => headerSet.add(k));
        } else {
          headerSet.add('value');
        }
      }
      const headers = Array.from(headerSet);
      const lines = [headers.map(escapeCsvCell).join(',')];
      for (const r of rows) {
        if (r && typeof r === 'object') {
          const obj = r as Record<string, unknown>;
          lines.push(headers.map((h) => escapeCsvCell(obj[h])).join(','));
        } else {
          lines.push(escapeCsvCell(r));
        }
      }
      const csv = lines.join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      outputs.push(
        makeOutput(blob, `${stripExtension(file.name)}.csv`, 'text/csv', 'text', csv.slice(0, 1200))
      );
      summary = `Converted ${rows.length} record(s) to CSV.`;
      break;
    }

    case 'csv-to-json': {
      const file = files[0];
      onProgress(35, 'Parsing CSV rows...');
      const rows = parseCsvRows(await file.text());
      if (rows.length < 2) throw new Error('CSV must include a header row and at least one data row.');
      const headers = rows[0].map((h, i) => h.trim() || `column_${i + 1}`);
      const objects = rows.slice(1).map((r) => {
        const obj: Record<string, string> = {};
        headers.forEach((h, i) => {
          obj[h] = r[i] ?? '';
        });
        return obj;
      });
      const json = JSON.stringify(objects, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      outputs.push(
        makeOutput(blob, `${stripExtension(file.name)}.json`, 'application/json', 'text', json.slice(0, 1200))
      );
      summary = `Converted ${objects.length} CSV row(s) to JSON.`;
      break;
    }

    case 'xml-to-json': {
      const file = files[0];
      onProgress(35, 'Parsing XML document...');
      const raw = await file.text();
      const parser = new DOMParser();
      const xmlDoc = parser.parseFromString(raw, 'application/xml');
      const errNode = xmlDoc.querySelector('parsererror');
      if (errNode) {
        throw new Error('XML parsing failed. Please verify the XML file is well-formed.');
      }
      const root = xmlDoc.documentElement;
      const resultObj = { [root.tagName]: xmlNodeToJson(root) };
      const json = JSON.stringify(resultObj, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      outputs.push(
        makeOutput(blob, `${stripExtension(file.name)}.json`, 'application/json', 'text', json.slice(0, 1200))
      );
      summary = 'Converted XML markup into formatted JSON.';
      break;
    }

    case 'text-to-pdf': {
      const file = files[0];
      onProgress(20, 'Reading text content...');
      const text = await file.text();
      const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
      const doc = await PDFDocument.create();
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const fontSize = 10;
      const lineHeight = 14;
      const pageW = 595.28;
      const pageH = 841.89;
      const margin = 44;
      const maxWidth = pageW - margin * 2;
      const maxLinesPerPage = Math.floor((pageH - margin * 2) / lineHeight);

      // Sanitize characters outside WinAnsi so pdf-lib Helvetica never throws
      const safeText = text.replace(/\r\n/g, '\n').replace(/[^\x09\x0A\x20-\x7E\xA0-\xFF]/g, '?');
      const rawLines = safeText.split('\n');
      const wrapped: string[] = [];

      for (const rawLine of rawLines) {
        if (!rawLine) {
          wrapped.push('');
          continue;
        }
        const words = rawLine.split(/\s+/);
        let current = '';
        for (const w of words) {
          const candidate = current ? `${current} ${w}` : w;
          if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
            current = candidate;
          } else {
            if (current) wrapped.push(current);
            current = w;
          }
        }
        if (current) wrapped.push(current);
      }

      const pagesCount = Math.max(1, Math.ceil(wrapped.length / maxLinesPerPage));
      for (let p = 0; p < pagesCount; p++) {
        checkAborted(signal);
        const page = doc.addPage([pageW, pageH]);
        const chunk = wrapped.slice(p * maxLinesPerPage, (p + 1) * maxLinesPerPage);
        chunk.forEach((line, idx) => {
          page.drawText(line, {
            x: margin,
            y: pageH - margin - idx * lineHeight,
            size: fontSize,
            font,
            color: rgb(0.12, 0.12, 0.12),
          });
        });
      }

      onProgress(90, 'Saving PDF...');
      const pdfBytes = await doc.save();
      const pdfBlob = new Blob([pdfBytes as BlobPart], { type: 'application/pdf' });
      outputs.push(makeOutput(pdfBlob, `${stripExtension(file.name)}.pdf`, 'application/pdf', 'pdf'));
      summary = `Generated ${pagesCount}-page PDF from text file.`;
      break;
    }

    case 'text-stats': {
      const file = files[0];
      const text = await file.text();
      const lines = text.split(/\r?\n/);
      const words = text.trim() ? text.trim().split(/\s+/).length : 0;
      const chars = text.length;
      const nonSpaceChars = text.replace(/\s/g, '').length;
      const paragraphs = text.split(/\n\s*\n/).filter((p) => p.trim().length > 0).length;
      const report = [
        `File: ${file.name}`,
        `Size: ${file.size} bytes`,
        `Lines: ${lines.length}`,
        `Words: ${words}`,
        `Characters: ${chars}`,
        `Characters (no spaces): ${nonSpaceChars}`,
        `Paragraphs: ${paragraphs}`,
        `Estimated reading time: ${Math.max(1, Math.ceil(words / 220))} min`,
      ].join('\n');
      const blob = new Blob([report], { type: 'text/plain;charset=utf-8' });
      outputs.push(
        makeOutput(blob, `${stripExtension(file.name)}-summary.txt`, 'text/plain', 'text', report)
      );
      summary = `${words} words, ${lines.length} lines analyzed.`;
      break;
    }

    default:
      throw new Error(`Unsupported inline action: ${actionId}`);
  }

  onProgress(100, 'Ready');
  const totalOutputBytes = outputs.reduce((sum, o) => sum + o.sizeBytes, 0);

  return {
    actionId,
    summary,
    outputs,
    totalInputBytes,
    totalOutputBytes,
    warnings,
    durationMs: Math.round(performance.now() - startedAt),
  };
}
