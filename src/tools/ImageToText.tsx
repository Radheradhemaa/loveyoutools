import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import Tesseract, { PSM, OEM } from 'tesseract.js';
import JSZip from 'jszip';
import {
  ScanText,
  Copy,
  Check,
  Download,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Plus,
  Trash2,
  Loader2,
  Eye,
  Crop,
  X,
  Wand2,
  AlignLeft,
  Sparkles,
  FileText,
  Layers,
  ClipboardPaste,
  Upload,
} from 'lucide-react';
import ToolLayout from '../components/tool-system/ToolLayout';
import Toolbar from '../components/tool-system/Toolbar';

type EnhanceMode = 'auto' | 'bw' | 'invert' | 'original';
type LayoutMode = 'auto' | 'block' | 'sparse' | 'line';
type OcrEngine = 'ai' | 'local';
type ExportExt = 'txt' | 'md' | 'doc' | 'json';
type OutputTab = 'editor' | 'entities';

interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface RecognizedWord {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

interface OcrImageItem {
  id: string;
  file: File;
  previewUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  rotation: 0 | 90 | 180 | 270;
  crop: CropRect | null;
  text: string;
  confidence: number | null;
  detectedLanguage?: string;
  words: RecognizedWord[];
  scanned: boolean;
}

const OCR_LANGUAGES = [
  { code: 'auto', label: 'Auto-Detect (All)' },
  { code: 'eng', label: 'English' },
  { code: 'hin', label: 'Hindi (हिन्दी)' },
  { code: 'mar', label: 'Marathi (मराठी)' },
  { code: 'tam', label: 'Tamil (தமிழ்)' },
  { code: 'tel', label: 'Telugu (తెలుగు)' },
  { code: 'ben', label: 'Bengali (বাংলা)' },
  { code: 'guj', label: 'Gujarati (ગુજરાતી)' },
  { code: 'pan', label: 'Punjabi (ਪੰਜਾਬੀ)' },
  { code: 'urd', label: 'Urdu (اردو)' },
  { code: 'spa', label: 'Spanish (Español)' },
  { code: 'fra', label: 'French (Français)' },
  { code: 'deu', label: 'German (Deutsch)' },
  { code: 'ita', label: 'Italian (Italiano)' },
  { code: 'por', label: 'Portuguese (Português)' },
  { code: 'nld', label: 'Dutch (Nederlands)' },
  { code: 'rus', label: 'Russian (Русский)' },
  { code: 'ara', label: 'Arabic (العربية)' },
  { code: 'chi_sim', label: 'Chinese (Simplified)' },
  { code: 'chi_tra', label: 'Chinese (Traditional)' },
  { code: 'jpn', label: 'Japanese (日本語)' },
  { code: 'kor', label: 'Korean (한국어)' },
] as const;

const LATIN_EXTENDED_LANGS = new Set(['spa', 'fra', 'deu', 'ita', 'por', 'nld']);

const LAYOUT_PSM: Record<LayoutMode, PSM> = {
  auto: PSM.AUTO,
  block: PSM.SINGLE_BLOCK,
  sparse: PSM.SPARSE_TEXT,
  line: PSM.SINGLE_LINE,
};

/**
 * Estimates smooth local background illumination and detects dark-background bright-text regions (e.g. colored buttons/banners).
 */
function analyzeLocalLuminance(
  lum: Uint8ClampedArray,
  w: number,
  h: number
): { bg: Uint8ClampedArray; darkTextTileMask: Uint8Array } {
  const sampleGridW = Math.max(12, Math.min(48, Math.round(w / 48)));
  const sampleGridH = Math.max(12, Math.min(48, Math.round(h / 48)));

  const blockW = Math.max(1, Math.ceil(w / sampleGridW));
  const blockH = Math.max(1, Math.ceil(h / sampleGridH));
  const smallCanvas = document.createElement('canvas');
  smallCanvas.width = sampleGridW;
  smallCanvas.height = sampleGridH;
  const sCtx = smallCanvas.getContext('2d');
  if (!sCtx) {
    return { bg: new Uint8ClampedArray(lum), darkTextTileMask: new Uint8Array(w * h) };
  }

  const smallImg = sCtx.createImageData(sampleGridW, sampleGridH);
  const maskSmallCanvas = document.createElement('canvas');
  maskSmallCanvas.width = sampleGridW;
  maskSmallCanvas.height = sampleGridH;
  const mCtx = maskSmallCanvas.getContext('2d');
  const maskSmallImg = mCtx ? mCtx.createImageData(sampleGridW, sampleGridH) : null;

  const blockVals: number[] = [];

  for (let gy = 0; gy < sampleGridH; gy++) {
    const y0 = gy * blockH;
    const y1 = Math.min(h, y0 + blockH);
    for (let gx = 0; gx < sampleGridW; gx++) {
      const x0 = gx * blockW;
      const x1 = Math.min(w, x0 + blockW);
      blockVals.length = 0;
      const stepY = Math.max(1, Math.floor((y1 - y0) / 8));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 8));
      for (let y = y0; y < y1; y += stepY) {
        const rowOffset = y * w;
        for (let x = x0; x < x1; x += stepX) {
          blockVals.push(lum[rowOffset + x]);
        }
      }
      blockVals.sort((a, b) => a - b);
      const len = blockVals.length;
      const p15 = len ? blockVals[Math.floor(len * 0.15)] : 255;
      const p50 = len ? blockVals[Math.floor(len * 0.5)] : 255;
      const p85 = len ? blockVals[Math.min(len - 1, Math.floor(len * 0.85))] : 255;
      const isDarkButtonTile =
        p50 < 135 && p85 - p15 > 45 && p85 - p50 > (p50 - p15) * 1.15;

      const si = (gy * sampleGridW + gx) * 4;
      smallImg.data[si] = p85;
      smallImg.data[si + 1] = p85;
      smallImg.data[si + 2] = p85;
      smallImg.data[si + 3] = 255;

      if (maskSmallImg) {
        const mv = isDarkButtonTile ? 255 : 0;
        maskSmallImg.data[si] = mv;
        maskSmallImg.data[si + 1] = mv;
        maskSmallImg.data[si + 2] = mv;
        maskSmallImg.data[si + 3] = 255;
      }
    }
  }
  sCtx.putImageData(smallImg, 0, 0);

  const fullBgCanvas = document.createElement('canvas');
  fullBgCanvas.width = w;
  fullBgCanvas.height = h;
  const fCtx = fullBgCanvas.getContext('2d');
  if (!fCtx) {
    return { bg: new Uint8ClampedArray(lum), darkTextTileMask: new Uint8Array(w * h) };
  }
  fCtx.imageSmoothingEnabled = true;
  fCtx.imageSmoothingQuality = 'high';
  fCtx.drawImage(smallCanvas, 0, 0, w, h);

  const bgPixels = fCtx.getImageData(0, 0, w, h).data;
  const bg = new Uint8ClampedArray(w * h);
  for (let p = 0, i = 0; p < bg.length; p++, i += 4) {
    bg[p] = bgPixels[i];
  }

  const darkTextTileMask = new Uint8Array(w * h);
  if (mCtx && maskSmallImg) {
    mCtx.putImageData(maskSmallImg, 0, 0);
    const fullMaskCanvas = document.createElement('canvas');
    fullMaskCanvas.width = w;
    fullMaskCanvas.height = h;
    const fmCtx = fullMaskCanvas.getContext('2d');
    if (fmCtx) {
      fmCtx.imageSmoothingEnabled = true;
      fmCtx.drawImage(maskSmallCanvas, 0, 0, w, h);
      const maskPx = fmCtx.getImageData(0, 0, w, h).data;
      for (let p = 0, i = 0; p < darkTextTileMask.length; p++, i += 4) {
        darkTextTileMask[p] = maskPx[i] >= 140 ? 1 : 0;
      }
    }
  }

  return { bg, darkTextTileMask };
}

/**
 * Applies a mild thresholded unsharp mask ONLY when the image is soft/blurry or upscaled,
 * sharpening blurry camera text edges without creating halos around crisp fonts or amplifying flat noise.
 */
function sharpenLuminanceIfSoft(
  lum: Uint8ClampedArray,
  w: number,
  h: number,
  wasUpscaled: boolean
): void {
  if (w < 8 || h < 8) return;

  // Estimate average edge gradient across high-contrast transitions
  let edgeSum = 0;
  let edgeCount = 0;
  const stepY = Math.max(2, Math.floor(h / 180));
  const stepX = Math.max(2, Math.floor(w / 180));
  for (let y = 1; y < h - 1; y += stepY) {
    const row = y * w;
    for (let x = 1; x < w - 1; x += stepX) {
      const gx = Math.abs(lum[row + x + 1] - lum[row + x - 1]);
      const gy = Math.abs(lum[row + w + x] - lum[row - w + x]);
      const g = Math.max(gx, gy);
      if (g > 18) {
        edgeSum += g;
        edgeCount++;
      }
    }
  }
  const avgEdgeGrad = edgeCount > 0 ? edgeSum / edgeCount : 0;
  if (!wasUpscaled && avgEdgeGrad >= 62) return;

  const copy = new Uint8ClampedArray(lum);
  const amount = avgEdgeGrad < 45 ? 0.55 : 0.35;
  const threshold = 10;

  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    const prev = row - w;
    const next = row + w;
    for (let x = 1; x < w - 1; x++) {
      const c = copy[row + x];
      const blur =
        (copy[prev + x - 1] +
          copy[prev + x] * 2 +
          copy[prev + x + 1] +
          copy[row + x - 1] * 2 +
          c * 4 +
          copy[row + x + 1] * 2 +
          copy[next + x - 1] +
          copy[next + x] * 2 +
          copy[next + x + 1]) >>
        4;
      const diff = c - blur;
      if (Math.abs(diff) > threshold) {
        const v = c + Math.round(diff * amount);
        lum[row + x] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
  }
}

function buildPreprocessedCanvas(
  img: HTMLImageElement,
  rotation: 0 | 90 | 180 | 270,
  crop: CropRect | null,
  mode: EnhanceMode
): { canvas: HTMLCanvasElement; pad: number; innerW: number; innerH: number; isFlatBright: boolean } {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;

  const rotW = rotation === 90 || rotation === 270 ? natH : natW;
  const rotH = rotation === 90 || rotation === 270 ? natW : natH;

  // Step 1: Rotate source image cleanly
  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = Math.max(1, rotW);
  rotCanvas.height = Math.max(1, rotH);
  const rCtx = rotCanvas.getContext('2d');
  if (rCtx) {
    rCtx.fillStyle = '#ffffff';
    rCtx.fillRect(0, 0, rotW, rotH);
    rCtx.translate(rotW / 2, rotH / 2);
    rCtx.rotate((rotation * Math.PI) / 180);
    rCtx.drawImage(img, -natW / 2, -natH / 2, natW, natH);
  }

  // Step 2: Determine source crop rectangle
  const sx = crop ? Math.max(0, Math.round(crop.x * rotW)) : 0;
  const sy = crop ? Math.max(0, Math.round(crop.y * rotH)) : 0;
  const sw = crop ? Math.max(8, Math.round(crop.w * rotW)) : rotW;
  const sh = crop ? Math.max(8, Math.round(crop.h * rotH)) : rotH;

  // Step 3: Scale up small/medium text (checking BOTH longest and shortest side) to optimal ~300 DPI x-height
  const maxDim = Math.max(sw, sh);
  const minDim = Math.min(sw, sh);
  let scale = 1;
  if (maxDim < 2400 || minDim < 1850) {
    scale = Math.min(3.2, Math.max(2400 / Math.max(1, maxDim), 1850 / Math.max(1, minDim)));
  }
  const MAX_EDGE = 4400;
  const MAX_PIXELS = 14_000_000;
  if (Math.max(sw, sh) * scale > MAX_EDGE) {
    scale = MAX_EDGE / Math.max(1, maxDim);
  }
  if (sw * scale * (sh * scale) > MAX_PIXELS) {
    scale = Math.sqrt(MAX_PIXELS / Math.max(1, sw * sh));
  }

  const innerW = Math.max(1, Math.round(sw * scale));
  const innerH = Math.max(1, Math.round(sh * scale));

  // Render inner image FIRST (no padding border contamination during analysis)
  const workCanvas = document.createElement('canvas');
  workCanvas.width = innerW;
  workCanvas.height = innerH;
  const wCtx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (wCtx) {
    wCtx.fillStyle = '#ffffff';
    wCtx.fillRect(0, 0, innerW, innerH);
    wCtx.imageSmoothingEnabled = true;
    wCtx.imageSmoothingQuality = 'high';
    wCtx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, innerW, innerH);
  }

  let isFlatBright = false;

  if (mode !== 'original' && wCtx) {
    const imgData = wCtx.getImageData(0, 0, innerW, innerH);
    const data = imgData.data;
    const total = innerW * innerH;
    const lum = new Uint8ClampedArray(total);
    let darkCount = 0;
    let brightCount = 0;
    let sumLum = 0;
    let centerLumSum = 0;
    let centerCount = 0;
    const cx0 = Math.floor(innerW * 0.25);
    const cx1 = Math.ceil(innerW * 0.75);
    const cy0 = Math.floor(innerH * 0.25);
    const cy1 = Math.ceil(innerH * 0.75);

    for (let y = 0, p = 0, i = 0; y < innerH; y++) {
      const inCenterY = y >= cy0 && y < cy1;
      for (let x = 0; x < innerW; x++, p++, i += 4) {
        const g = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
        lum[p] = g;
        sumLum += g;
        if (g < 115) darkCount++;
        if (g >= 180) brightCount++;
        if (inCenterY && x >= cx0 && x < cx1) {
          centerLumSum += g;
          centerCount++;
        }
      }
    }

    const meanLum = sumLum / Math.max(1, total);
    const centerMeanLum = centerLumSum / Math.max(1, centerCount);
    const brightFraction = brightCount / Math.max(1, total);
    // Avoid false-inverting white documents photographed on a dark desk/border
    const shouldInvert =
      mode === 'invert' ||
      (mode === 'auto' &&
        meanLum < 102 &&
        centerMeanLum < 115 &&
        darkCount / Math.max(1, total) > 0.72 &&
        brightFraction < 0.22);

    if (shouldInvert) {
      for (let p = 0; p < total; p++) {
        lum[p] = 255 - lum[p];
      }
    }

    // Sharpen blurry/upscaled strokes cleanly before illumination normalization
    sharpenLuminanceIfSoft(lum, innerW, innerH, scale > 1.35);

    const { bg, darkTextTileMask } = analyzeLocalLuminance(lum, innerW, innerH);

    if (mode === 'bw') {
      // Adaptive local background thresholding + automatic inversion of white-on-colored/dark UI buttons
      for (let i = 0, p = 0; p < total; p++, i += 4) {
        if (darkTextTileMask[p] === 1) {
          const inv = 255 - lum[p];
          const out = inv >= 145 ? 255 : inv <= 75 ? 0 : Math.round(((inv - 75) / 70) * 255);
          data[i] = out;
          data[i + 1] = out;
          data[i + 2] = out;
          data[i + 3] = 255;
        } else {
          const localRef = Math.max(48, bg[p]);
          const normalized = (lum[p] * 255) / localRef;
          let out: number;
          if (normalized >= 228) out = 255;
          else if (normalized <= 165) out = 0;
          else out = Math.round(((normalized - 165) / 63) * 255);
          data[i] = out;
          data[i + 1] = out;
          data[i + 2] = out;
          data[i + 3] = 255;
        }
      }
      wCtx.putImageData(imgData, 0, 0);
    } else if (mode === 'invert') {
      for (let i = 0, p = 0; p < total; p++, i += 4) {
        const localRef = Math.max(60, bg[p]);
        const ratio = Math.min(1, lum[p] / localRef);
        const clean = ratio > 0.92 ? 255 : Math.round(Math.pow(ratio, 1.65) * 255);
        data[i] = clean;
        data[i + 1] = clean;
        data[i + 2] = clean;
        data[i + 3] = 255;
      }
      wCtx.putImageData(imgData, 0, 0);
    } else {
      // 'auto': Local illumination cleanup + ink-darkening curve for faint/muted gray UI & compressed text
      let bgMin = 255;
      let bgMax = 0;
      let bgSum = 0;
      const sampleStep = Math.max(1, Math.floor(total / 4000));
      let samples = 0;
      for (let p = 0; p < total; p += sampleStep) {
        const v = bg[p];
        if (v < bgMin) bgMin = v;
        if (v > bgMax) bgMax = v;
        bgSum += v;
        samples++;
      }
      const bgMean = bgSum / Math.max(1, samples);
      isFlatBright = !shouldInvert && bgMean > 228 && bgMax - bgMin < 30;

      for (let i = 0, p = 0; p < total; p++, i += 4) {
        if (darkTextTileMask[p] === 1 && !shouldInvert) {
          const inv = 255 - lum[p];
          const cleanBtn = inv >= 145 ? 255 : inv <= 75 ? 0 : Math.round(((inv - 75) / 70) * 255);
          data[i] = cleanBtn;
          data[i + 1] = cleanBtn;
          data[i + 2] = cleanBtn;
          data[i + 3] = 255;
        } else {
          const localRef = isFlatBright ? 250 : Math.max(64, bg[p]);
          const ratio = Math.min(1, lum[p] / localRef);
          const enhanced = ratio >= 0.93 ? 255 : Math.round(Math.pow(ratio, 1.8) * 255);
          data[i] = enhanced;
          data[i + 1] = enhanced;
          data[i + 2] = enhanced;
          data[i + 3] = 255;
        }
      }
      wCtx.putImageData(imgData, 0, 0);
    }
  }

  // Step 4: Wrap with generous quiet white padding border AFTER processing
  const pad = 36;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = innerW + pad * 2;
  outCanvas.height = innerH + pad * 2;
  const oCtx = outCanvas.getContext('2d');
  if (oCtx) {
    oCtx.fillStyle = '#ffffff';
    oCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
    oCtx.drawImage(workCanvas, pad, pad);
  }

  return { canvas: outCanvas, pad, innerW, innerH, isFlatBright };
}

function buildAiUploadDataUrl(
  img: HTMLImageElement,
  rotation: 0 | 90 | 180 | 270,
  crop: CropRect | null,
  mode: EnhanceMode
): string {
  if (mode === 'bw' || mode === 'invert') {
    // Strip the quiet border pad before encoding so server word boxes stay 1:1 aligned to [0..1]
    const prep = buildPreprocessedCanvas(img, rotation, crop, mode);
    const trimmed = document.createElement('canvas');
    trimmed.width = prep.innerW;
    trimmed.height = prep.innerH;
    const tCtx = trimmed.getContext('2d');
    if (tCtx) {
      tCtx.drawImage(
        prep.canvas,
        prep.pad,
        prep.pad,
        prep.innerW,
        prep.innerH,
        0,
        0,
        prep.innerW,
        prep.innerH
      );
      const pngUrl = trimmed.toDataURL('image/png');
      if (pngUrl.length <= 4_500_000) return pngUrl;
      return trimmed.toDataURL('image/jpeg', 0.94);
    }
  }

  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  const rotW = rotation === 90 || rotation === 270 ? natH : natW;
  const rotH = rotation === 90 || rotation === 270 ? natW : natH;

  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = Math.max(1, rotW);
  rotCanvas.height = Math.max(1, rotH);
  const rCtx = rotCanvas.getContext('2d');
  if (rCtx) {
    rCtx.fillStyle = '#ffffff';
    rCtx.fillRect(0, 0, rotW, rotH);
    rCtx.translate(rotW / 2, rotH / 2);
    rCtx.rotate((rotation * Math.PI) / 180);
    rCtx.drawImage(img, -natW / 2, -natH / 2, natW, natH);
  }

  const sx = crop ? Math.max(0, Math.round(crop.x * rotW)) : 0;
  const sy = crop ? Math.max(0, Math.round(crop.y * rotH)) : 0;
  const sw = crop ? Math.max(8, Math.round(crop.w * rotW)) : rotW;
  const sh = crop ? Math.max(8, Math.round(crop.h * rotH)) : rotH;

  const maxDim = Math.max(sw, sh);
  let scale = 1;
  if (maxDim < 1200) {
    scale = Math.min(2.5, 1400 / Math.max(1, maxDim));
  } else if (maxDim > 2600) {
    scale = 2600 / maxDim;
  }

  const outW = Math.max(1, Math.round(sw * scale));
  const outH = Math.max(1, Math.round(sh * scale));
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const oCtx = outCanvas.getContext('2d');
  if (oCtx) {
    oCtx.fillStyle = '#ffffff';
    oCtx.fillRect(0, 0, outW, outH);
    oCtx.imageSmoothingEnabled = true;
    oCtx.imageSmoothingQuality = 'high';
    oCtx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, outW, outH);
  }

  const pngUrl = outCanvas.toDataURL('image/png');
  if (pngUrl.length <= 4_500_000) return pngUrl;
  return outCanvas.toDataURL('image/jpeg', 0.94);
}

function cleanLineBreaks(input: string): string {
  return input
    .replace(/\r\n/g, '\n')
    .replace(/([^\n.!?।॥:])\n([^\n•\-*\d])/g, '$1 $2')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cleanExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\uFB00/g, 'ff')
    .replace(/\uFB01/g, 'fi')
    .replace(/\uFB02/g, 'fl')
    .replace(/\uFB03/g, 'ffi')
    .replace(/\uFB04/g, 'ffl')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/([a-zA-Z0-9._%+-]+)[®©]([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '$1@$2')
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function toTitleCase(input: string): string {
  return input.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.slice(1).toLowerCase());
}

function extractEntities(text: string) {
  const emails = Array.from(
    new Set(text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [])
  );
  const urls = Array.from(
    new Set(text.match(/(?:https?:\/\/|www\.)[^\s<>"{}|\\^`[\]]+/gi) || [])
  );
  const phones = Array.from(
    new Set(
      (text.match(/(?:\+?\d[\d\s().-]{7,}\d)/g) || [])
        .map((s) => s.trim())
        .filter((s) => s.replace(/\D/g, '').length >= 7 && s.replace(/\D/g, '').length <= 15)
    )
  );
  return { emails, urls, phones };
}

interface NormalizedBBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface RecognizedLine {
  text: string;
  confidence: number;
  bbox: NormalizedBBox;
  words: RecognizedWord[];
}

function extractLinesAndWords(
  blocks: Tesseract.Block[] | null | undefined,
  pad: number,
  innerW: number,
  innerH: number
): { lines: RecognizedLine[]; words: RecognizedWord[] } {
  const lines: RecognizedLine[] = [];
  const words: RecognizedWord[] = [];
  if (!Array.isArray(blocks)) return { lines, words };

  for (const block of blocks) {
    for (const para of block.paragraphs || []) {
      for (const line of para.lines || []) {
        const lineWords: RecognizedWord[] = [];
        for (const w of line.words || []) {
          if (!w.text || !w.text.trim()) continue;
          const x0 = Math.max(0, Math.min(1, (w.bbox.x0 - pad) / Math.max(1, innerW)));
          const y0 = Math.max(0, Math.min(1, (w.bbox.y0 - pad) / Math.max(1, innerH)));
          const x1 = Math.max(0, Math.min(1, (w.bbox.x1 - pad) / Math.max(1, innerW)));
          const y1 = Math.max(0, Math.min(1, (w.bbox.y1 - pad) / Math.max(1, innerH)));
          if (x1 > x0 && y1 > y0) {
            const rw: RecognizedWord = {
              text: w.text,
              confidence: Math.round(w.confidence || 0),
              bbox: { x0, y0, x1, y1 },
            };
            lineWords.push(rw);
            words.push(rw);
          }
        }
        const cleanedLine = cleanExtractedText(line.text || '');
        if (!cleanedLine) continue;
        const lx0 = Math.max(0, Math.min(1, (line.bbox.x0 - pad) / Math.max(1, innerW)));
        const ly0 = Math.max(0, Math.min(1, (line.bbox.y0 - pad) / Math.max(1, innerH)));
        const lx1 = Math.max(0, Math.min(1, (line.bbox.x1 - pad) / Math.max(1, innerW)));
        const ly1 = Math.max(0, Math.min(1, (line.bbox.y1 - pad) / Math.max(1, innerH)));
        if (lx1 > lx0 && ly1 > ly0) {
          lines.push({
            text: cleanedLine,
            confidence: Math.round(line.confidence || 0),
            bbox: { x0: lx0, y0: ly0, x1: lx1, y1: ly1 },
            words: lineWords,
          });
        }
      }
    }
  }
  return { lines, words };
}

function bboxOverlapRatio(a: NormalizedBBox, b: NormalizedBBox): number {
  const ix0 = Math.max(a.x0, b.x0);
  const iy0 = Math.max(a.y0, b.y0);
  const ix1 = Math.min(a.x1, b.x1);
  const iy1 = Math.min(a.y1, b.y1);
  if (ix1 <= ix0 || iy1 <= iy0) return 0;
  const inter = (ix1 - ix0) * (iy1 - iy0);
  const areaA = (a.x1 - a.x0) * (a.y1 - a.y0);
  const areaB = (b.x1 - b.x0) * (b.y1 - b.y0);
  const minArea = Math.max(1e-6, Math.min(areaA, areaB));
  return inter / minArea;
}

function isMeaningfulLine(text: string, confidence: number): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const alnumMatches = trimmed.match(/[\p{L}\p{N}]/gu) || [];
  if (alnumMatches.length === 0) return false;
  if (alnumMatches.length === 1 && confidence < 78) return false;
  return true;
}

function sortLinesInReadingOrder(lines: RecognizedLine[]): RecognizedLine[] {
  return [...lines].sort((a, b) => {
    const aMidY = (a.bbox.y0 + a.bbox.y1) / 2;
    const bMidY = (b.bbox.y0 + b.bbox.y1) / 2;
    const avgH = Math.max(0.008, ((a.bbox.y1 - a.bbox.y0) + (b.bbox.y1 - b.bbox.y0)) / 2);
    if (Math.abs(aMidY - bMidY) <= avgH * 0.55) {
      return a.bbox.x0 - b.bbox.x0;
    }
    return a.bbox.y0 - b.bbox.y0;
  });
}

function scoreOcrCandidate(text: string, words: RecognizedWord[], pageConfidence: number): number {
  const clean = text.trim();
  if (!clean) return 0;
  const goodWords = words.filter((w) => w.confidence >= 50 && /[\p{L}\p{N}]/u.test(w.text));
  const avgGoodConf =
    goodWords.length > 0
      ? goodWords.reduce((s, w) => s + w.confidence, 0) / goodWords.length
      : pageConfidence;
  return goodWords.length * 4.5 + avgGoodConf * 1.2 + Math.min(250, clean.length * 0.15);
}

interface OcrFileSyncProps {
  file: File | File[] | null;
  lastPropFileRef: React.MutableRefObject<File | File[] | null>;
  onLoadFile: (file: File | File[]) => void;
  onCleanup: () => void;
}

function OcrFileSync({ file, lastPropFileRef, onLoadFile, onCleanup }: OcrFileSyncProps) {
  useEffect(() => {
    if (!file) {
      onCleanup();
      return;
    }
    if (lastPropFileRef.current !== file) {
      lastPropFileRef.current = file;
      onLoadFile(file);
    }
  }, [file, lastPropFileRef, onLoadFile, onCleanup]);

  useEffect(() => {
    return () => {
      onCleanup();
    };
  }, [onCleanup]);

  return null;
}

export default function ImageToText() {
  const [items, setItems] = useState<OcrImageItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [ocrEngine, setOcrEngine] = useState<OcrEngine>('ai');
  const [language, setLanguage] = useState<string>('auto');
  const [includeEnglish, setIncludeEnglish] = useState<boolean>(true);
  const [enhanceMode, setEnhanceMode] = useState<EnhanceMode>('auto');
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('auto');
  const [dualPassVerify, setDualPassVerify] = useState<boolean>(true);
  const [showBoxes, setShowBoxes] = useState(true);
  const [viewEnhanced, setViewEnhanced] = useState(false);
  const [selectCropMode, setSelectCropMode] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [outputTab, setOutputTab] = useState<OutputTab>('editor');
  const [exportExt, setExportExt] = useState<ExportExt>('txt');

  const [isScanning, setIsScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState('');
  const [scanProgress, setScanProgress] = useState(0);
  const [scanError, setScanError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [hoveredWordIdx, setHoveredWordIdx] = useState<number | null>(null);

  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragCurrent, setDragCurrent] = useState<{ x: number; y: number } | null>(null);

  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloadFileName, setDownloadFileName] = useState('extracted-text.txt');

  const itemsRef = useRef<OcrImageItem[]>([]);
  itemsRef.current = items;
  const loadedImgsRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasBoxRef = useRef<HTMLDivElement | null>(null);
  const addMoreInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const lastPropFileRef = useRef<File | File[] | null>(null);
  const lastDownloadUrlRef = useRef<string | null>(null);
  const workerRef = useRef<{ worker: Tesseract.Worker; key: string } | null>(null);
  const scanGenRef = useRef(0);
  const serverOcrUnavailableRef = useRef(false);

  const effectiveLangString = useCallback(
    (baseLang: string, mixEng: boolean) => {
      const normalized = baseLang === 'auto' ? 'eng' : baseLang;
      if (normalized === 'eng') return 'eng';
      if (!mixEng) return normalized;
      // Non-Latin scripts keep 'eng' primary so ASCII digits ('1'), URLs, and punctuation are never dropped,
      // while European Latin scripts keep native language primary to preserve diacritics (ñ, á, ü, ß).
      return LATIN_EXTENDED_LANGS.has(normalized) ? `${normalized}+eng` : `eng+${normalized}`;
    },
    []
  );

  useEffect(() => {
    return () => {
      scanGenRef.current++;
      itemsRef.current.forEach((it) => URL.revokeObjectURL(it.previewUrl));
      if (lastDownloadUrlRef.current) URL.revokeObjectURL(lastDownloadUrlRef.current);
      if (workerRef.current) {
        workerRef.current.worker.terminate().catch(() => {});
        workerRef.current = null;
      }
    };
  }, []);

  const activeItem = items.find((it) => it.id === activeId) || items[0] || null;

  const getOrCreateWorker = useCallback(async (langStr: string): Promise<Tesseract.Worker> => {
    const workerKey = langStr;
    if (workerRef.current) {
      if (workerRef.current.key === workerKey) {
        return workerRef.current.worker;
      }
      await workerRef.current.worker.terminate().catch(() => {});
      workerRef.current = null;
    }

    const loggerFn = (m: Tesseract.LoggerMessage) => {
      if (typeof m.progress === 'number') {
        setScanProgress(Math.round(m.progress * 100));
      }
      if (m.status) {
        const pretty =
          m.status === 'loading tesseract core'
            ? 'Loading OCR engine...'
            : m.status === 'initializing tesseract'
              ? 'Initializing high-precision engine...'
              : m.status === 'loading language traineddata'
                ? 'Downloading language pack (cached after 1st use)...'
                : m.status === 'recognizing text'
                  ? 'Recognizing text...'
                  : m.status;
        setScanStatus(pretty);
      }
    };

    let worker: Tesseract.Worker;
    try {
      worker = await Tesseract.createWorker(langStr, OEM.LSTM_ONLY, {
        langPath: 'https://tessdata.projectnaptha.com/4.0.0_best',
        cachePath: 'tessdata-v7-best-4',
        cacheMethod: 'write',
        logger: loggerFn,
        errorHandler: (err) => {
          console.error('OCR Worker error:', err);
        },
      });
    } catch {
      worker = await Tesseract.createWorker(langStr, OEM.LSTM_ONLY, {
        cachePath: 'tessdata-v7-best-int',
        cacheMethod: 'write',
        logger: loggerFn,
        errorHandler: (err) => {
          console.error('OCR Worker error:', err);
        },
      });
    }

    workerRef.current = { worker, key: workerKey };
    return worker;
  }, []);

  const ensureLoadedImage = useCallback(async (item: OcrImageItem): Promise<HTMLImageElement | null> => {
    const cached = loadedImgsRef.current.get(item.id);
    if (cached && (cached.naturalWidth || cached.width) > 0) return cached;
    const loaded = await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = item.previewUrl;
    });
    if (loaded) {
      loadedImgsRef.current.set(item.id, loaded);
    }
    return loaded;
  }, []);

  const runOcrOnItem = useCallback(
    async (
      item: OcrImageItem,
      langStr: string,
      enhance: EnhanceMode,
      layout: LayoutMode,
      useDualPass: boolean,
      cropOverride?: CropRect | null,
      rotationOverride?: 0 | 90 | 180 | 270
    ): Promise<{ text: string; confidence: number; words: RecognizedWord[] } | null> => {
      const img = await ensureLoadedImage(item);
      if (!img) throw new Error('Could not decode image.');

      const effectiveCrop = cropOverride !== undefined ? cropOverride : item.crop;
      const effectiveRot = rotationOverride !== undefined ? rotationOverride : item.rotation;
      const prep1 = buildPreprocessedCanvas(img, effectiveRot, effectiveCrop, enhance);

      const worker = await getOrCreateWorker(langStr);
      await worker.setParameters({
        tessedit_pageseg_mode: LAYOUT_PSM[layout],
        preserve_interword_spaces: '0',
        user_defined_dpi: '300',
      });

      const recOptions: Partial<Tesseract.RecognizeOptions> =
        layout === 'auto' && !effectiveCrop ? { rotateAuto: true } : {};

      const res1 = await worker.recognize(prep1.canvas, recOptions, { text: true, blocks: true });
      const text1 = cleanExtractedText(res1.data.text || '');
      const conf1 = Math.round(res1.data.confidence || 0);
      const appliedRotRad = res1.data.rotateRadians || 0;
      const rotatedSignificantly = Math.abs(appliedRotRad) > 0.03;
      const parsed1 = extractLinesAndWords(res1.data.blocks, prep1.pad, prep1.innerW, prep1.innerH);
      const words1 = rotatedSignificantly ? [] : parsed1.words;

      if (!useDualPass || layout !== 'auto') {
        return { text: text1, confidence: conf1, words: words1 };
      }

      // Pass 2: Coverage & Dropped-Word Verification using PSM.SPARSE_TEXT in the exact same orientation
      setScanStatus('Verifying completeness & spelling (2nd pass)...');
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
        preserve_interword_spaces: '0',
        user_defined_dpi: '300',
      });

      const altEnhance: EnhanceMode =
        enhance === 'bw'
          ? 'auto'
          : enhance === 'auto' && prep1.isFlatBright
            ? 'original'
            : 'bw';
      const prep2 =
        altEnhance === enhance
          ? prep1
          : buildPreprocessedCanvas(img, effectiveRot, effectiveCrop, altEnhance);
      const res2 = await worker.recognize(
        prep2.canvas,
        Math.abs(appliedRotRad) >= 0.005 ? { rotateRadians: appliedRotRad } : {},
        { text: true, blocks: true }
      );
      const text2 = cleanExtractedText(res2.data.text || '');
      const conf2 = Math.round(res2.data.confidence || 0);
      const parsed2 = extractLinesAndWords(res2.data.blocks, prep2.pad, prep2.innerW, prep2.innerH);
      const words2 = rotatedSignificantly ? [] : parsed2.words;

      const score1 = scoreOcrCandidate(text1, parsed1.words, conf1);
      const score2 = scoreOcrCandidate(text2, parsed2.words, conf2);

      let workingLines: RecognizedLine[];
      let workingWords: RecognizedWord[];
      let finalConfidence = conf1;

      if (score2 > score1 * 1.12 && parsed2.lines.length > 0) {
        // Pass 1 layout segmentation missed large sections; Pass 2 sparse layout captured far more text
        workingLines = sortLinesInReadingOrder(parsed2.lines);
        workingWords = words2;
        finalConfidence = conf2;
      } else {
        // Keep Pass 1's natural paragraph & multi-column order, upgrade weak lines, and splice dropped regions
        workingLines = parsed1.lines.map((l1) => ({ ...l1 }));
        workingWords = [...words1];
        const missingLines: RecognizedLine[] = [];

        for (const l2 of parsed2.lines) {
          if (!isMeaningfulLine(l2.text, l2.confidence)) continue;

          let bestOverlapIdx = -1;
          let bestOverlap = 0;
          for (let i = 0; i < workingLines.length; i++) {
            const ov = bboxOverlapRatio(l2.bbox, workingLines[i].bbox);
            if (ov > bestOverlap) {
              bestOverlap = ov;
              bestOverlapIdx = i;
            }
          }

          if (bestOverlap < 0.18) {
            const wordOverlaps = words1.some((w1) => bboxOverlapRatio(l2.bbox, w1.bbox) > 0.35);
            if (!wordOverlaps && l2.confidence >= 54) {
              missingLines.push({ ...l2 });
              if (!rotatedSignificantly) {
                workingWords.push(...l2.words);
              }
            }
          } else if (bestOverlapIdx >= 0 && bestOverlap >= 0.45) {
            const targetL1 = workingLines[bestOverlapIdx];
            if (
              (targetL1.confidence < 76 && l2.confidence >= targetL1.confidence + 8 && l2.confidence >= 74) ||
              (targetL1.text.length < 3 && l2.text.length > targetL1.text.length + 2 && l2.confidence >= 68)
            ) {
              workingLines[bestOverlapIdx] = {
                ...targetL1,
                text: l2.text,
                confidence: l2.confidence,
              };
            }
          }
        }

        if (missingLines.length > 0) {
          for (const missing of sortLinesInReadingOrder(missingLines)) {
            const insertAt = workingLines.findIndex((wl) => wl.bbox.y0 > missing.bbox.y0 + 0.005);
            if (insertAt === -1) {
              workingLines.push(missing);
            } else {
              workingLines.splice(insertAt, 0, missing);
            }
          }
        }
      }

      // Pass 3: Single-line 3x crop rescue (catches any weak line OR any single shaky word <72%, even on tilted photos)
      const weakIndices = workingLines
        .map((ln, idx) => ({ ln, idx }))
        .filter(
          ({ ln }) =>
            (ln.confidence < 85 || ln.words.some((w) => w.confidence < 72)) &&
            ln.bbox.x1 - ln.bbox.x0 > 0.02 &&
            ln.bbox.y1 - ln.bbox.y0 > 0.005
        )
        .sort((a, b) => a.ln.confidence - b.ln.confidence)
        .slice(0, 10);

      if (weakIndices.length > 0) {
        setScanStatus('Rescuing low-confidence words...');
        await worker.setParameters({
          tessedit_pageseg_mode: PSM.SINGLE_LINE,
          preserve_interword_spaces: '0',
          user_defined_dpi: '300',
        });

        // If Pass 1 applied deskew rotation, align our crop source by the exact deskew angle
        let rescueCanvas = prep1.canvas;
        if (Math.abs(appliedRotRad) >= 0.005) {
          const rotHelper = document.createElement('canvas');
          rotHelper.width = prep1.canvas.width;
          rotHelper.height = prep1.canvas.height;
          const rhCtx = rotHelper.getContext('2d');
          if (rhCtx) {
            rhCtx.fillStyle = '#ffffff';
            rhCtx.fillRect(0, 0, rotHelper.width, rotHelper.height);
            rhCtx.translate(rotHelper.width / 2, rotHelper.height / 2);
            rhCtx.rotate(-appliedRotRad);
            rhCtx.drawImage(prep1.canvas, -prep1.canvas.width / 2, -prep1.canvas.height / 2);
            rescueCanvas = rotHelper;
          }
        }

        for (const { ln, idx } of weakIndices) {
          const mx = 0.012;
          const my = 0.008;
          const sx = Math.max(0, Math.floor(prep1.pad + (ln.bbox.x0 - mx) * prep1.innerW));
          const sy = Math.max(0, Math.floor(prep1.pad + (ln.bbox.y0 - my) * prep1.innerH));
          const ex = Math.min(rescueCanvas.width, Math.ceil(prep1.pad + (ln.bbox.x1 + mx) * prep1.innerW));
          const ey = Math.min(rescueCanvas.height, Math.ceil(prep1.pad + (ln.bbox.y1 + my) * prep1.innerH));
          const cw = ex - sx;
          const ch = ey - sy;
          if (cw < 8 || ch < 6) continue;

          const upscale = Math.min(3.0, Math.max(1.5, 96 / ch));
          const linePad = 24;
          const drawW = Math.round(cw * upscale);
          const drawH = Math.round(ch * upscale);
          const lineCanvas = document.createElement('canvas');
          lineCanvas.width = drawW + linePad * 2;
          lineCanvas.height = drawH + linePad * 2;
          const lCtx = lineCanvas.getContext('2d', { willReadFrequently: true });
          if (!lCtx) continue;
          lCtx.fillStyle = '#ffffff';
          lCtx.fillRect(0, 0, lineCanvas.width, lineCanvas.height);
          lCtx.imageSmoothingEnabled = true;
          lCtx.imageSmoothingQuality = 'high';
          lCtx.drawImage(rescueCanvas, sx, sy, cw, ch, linePad, linePad, drawW, drawH);

          // Auto-invert if this cropped line is light text inside a dark/colored button or banner
          const cropImgData = lCtx.getImageData(linePad, linePad, drawW, drawH);
          const px = cropImgData.data;
          let lumSum = 0;
          const pxCount = drawW * drawH;
          for (let p = 0, i = 0; p < pxCount; p++, i += 4) {
            lumSum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
          }
          if (lumSum / Math.max(1, pxCount) < 120) {
            for (let p = 0, i = 0; p < pxCount; p++, i += 4) {
              const inv = Math.round(255 - (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]));
              px[i] = inv;
              px[i + 1] = inv;
              px[i + 2] = inv;
            }
            lCtx.putImageData(cropImgData, linePad, linePad);
          }

          const resLine = await worker.recognize(lineCanvas, {}, { text: true });
          const rescuedText = cleanExtractedText(resLine.data.text || '').replace(/\n+/g, ' ');
          const rescuedConf = Math.round(resLine.data.confidence || 0);
          if (
            rescuedText &&
            isMeaningfulLine(rescuedText, rescuedConf) &&
            rescuedConf >= Math.max(ln.confidence + 5, 76)
          ) {
            workingLines[idx] = {
              ...ln,
              text: rescuedText,
              confidence: rescuedConf,
            };
          }
        }
      }

      if (workingLines.length > 0) {
        const mergedText = cleanExtractedText(workingLines.map((l) => l.text).join('\n'));
        const meaningfulLines = workingLines.filter((l) => isMeaningfulLine(l.text, l.confidence));
        const confPool = meaningfulLines.length > 0 ? meaningfulLines : workingLines;
        const avgLineConf = Math.round(
          confPool.reduce((s, l) => s + l.confidence, 0) / confPool.length
        );
        return {
          text: mergedText || text1,
          confidence: Math.max(finalConfidence, avgLineConf),
          words: workingWords,
        };
      }

      return {
        text: text1,
        confidence: conf1,
        words: words1,
      };
    },
    [ensureLoadedImage, getOrCreateWorker]
  );

  const runAiOcrOnItem = useCallback(
    async (
      item: OcrImageItem,
      baseLang: string,
      mixEng: boolean,
      enhance: EnhanceMode,
      layout: LayoutMode,
      deepVerify: boolean,
      cropOverride?: CropRect | null,
      rotationOverride?: 0 | 90 | 180 | 270
    ): Promise<{ text: string; confidence: number; detectedLanguage: string; words: RecognizedWord[] }> => {
      const regionalFallbackLangs = new Set(['ben', 'guj', 'pan', 'urd']);
      if (regionalFallbackLangs.has(baseLang)) {
        const langStr = effectiveLangString(baseLang, mixEng);
        const fallbackRes = await runOcrOnItem(
          item,
          langStr,
          enhance,
          layout,
          deepVerify,
          cropOverride,
          rotationOverride
        );
        return {
          text: fallbackRes?.text || '',
          confidence: fallbackRes?.confidence ?? 0,
          detectedLanguage: OCR_LANGUAGES.find((l) => l.code === baseLang)?.label || baseLang,
          words: fallbackRes?.words || [],
        };
      }

      const img = await ensureLoadedImage(item);
      if (!img) throw new Error('Could not decode image.');

      const effectiveCrop = cropOverride !== undefined ? cropOverride : item.crop;
      const effectiveRot = rotationOverride !== undefined ? rotationOverride : item.rotation;

      setScanStatus('Preparing crisp image...');
      setScanProgress(22);
      const imageDataUrl = buildAiUploadDataUrl(img, effectiveRot, effectiveCrop, enhance);

      setScanStatus(
        deepVerify ? 'Scanning & verifying with Local AI Vision...' : 'Extracting text with Local AI Vision...'
      );
      setScanProgress(58);

      const parseValidWords = (rawWords: unknown): RecognizedWord[] =>
        Array.isArray(rawWords)
          ? rawWords.filter(
              (w): w is RecognizedWord =>
                Boolean(w) &&
                typeof w.text === 'string' &&
                Boolean(w.bbox) &&
                typeof w.bbox.x0 === 'number' &&
                typeof w.bbox.y0 === 'number' &&
                typeof w.bbox.x1 === 'number' &&
                typeof w.bbox.y1 === 'number'
            )
          : [];

      const runTesseractFallback = async () => {
        setScanStatus('Finishing with local multi-pass OCR...');
        const langStr = effectiveLangString(baseLang, mixEng);
        const fallbackRes = await runOcrOnItem(
          item,
          langStr,
          enhance,
          layout,
          deepVerify,
          cropOverride,
          rotationOverride
        );
        return {
          text: fallbackRes?.text || '',
          confidence: fallbackRes?.confidence ?? 0,
          detectedLanguage: OCR_LANGUAGES.find((l) => l.code === baseLang)?.label || baseLang,
          words: fallbackRes?.words || [],
        };
      };

      const runBrowserNeuralAi = async () => {
        setScanStatus('Running Local AI Vision directly in browser...');
        setScanProgress(64);
        const { extractTextWithClientAi } = await import('../lib/clientAiOcr');
        const clientRes = await extractTextWithClientAi({
          imageDataUrl,
          language: baseLang,
          layoutMode: layout,
          deepVerify,
        });
        if (clientRes.unsupportedByLocalAi) {
          return runTesseractFallback();
        }
        setScanProgress(96);
        return {
          text: clientRes.text.replace(/\r\n/g, '\n').replace(/[\u200B-\u200D\uFEFF]/g, '').trim(),
          confidence: clientRes.confidence,
          detectedLanguage: clientRes.detectedLanguage,
          words: parseValidWords(clientRes.words),
        };
      };

      if (!serverOcrUnavailableRef.current) {
        try {
          const response = await fetch('/api/ocr/extract', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              imageDataUrl,
              language: baseLang,
              includeEnglish: mixEng,
              layoutMode: layout,
              deepVerify,
            }),
          });

          const contentType = response.headers.get('content-type') || '';
          const isJsonResponse = contentType.toLowerCase().includes('application/json');

          if (response.ok && isJsonResponse) {
            const payload = (await response.json()) as {
              text?: string;
              confidence?: number;
              detectedLanguage?: string;
              words?: RecognizedWord[];
              unsupportedByLocalAi?: boolean;
            };
            if (payload.unsupportedByLocalAi) {
              return runTesseractFallback();
            }
            setScanProgress(96);
            const clean = (typeof payload.text === 'string' ? payload.text : '')
              .replace(/\r\n/g, '\n')
              .replace(/[\u200B-\u200D\uFEFF]/g, '')
              .trim();
            return {
              text: clean,
              confidence: typeof payload.confidence === 'number' ? payload.confidence : 96,
              detectedLanguage: payload.detectedLanguage || 'Detected',
              words: parseValidWords(payload.words),
            };
          }

          if (response.status === 404 || response.status === 405 || response.status === 501 || !isJsonResponse) {
            serverOcrUnavailableRef.current = true;
          }
        } catch {
          // Server OCR unavailable; fall through seamlessly to browser AI Vision
        }
      }

      try {
        return await runBrowserNeuralAi();
      } catch {
        return await runTesseractFallback();
      }
    },
    [effectiveLangString, ensureLoadedImage, runOcrOnItem]
  );

  const scanItemById = useCallback(
    async (
      targetId: string,
      override?: {
        engine?: OcrEngine;
        lang?: string;
        mixEng?: boolean;
        enhance?: EnhanceMode;
        layout?: LayoutMode;
        useDualPass?: boolean;
        crop?: CropRect | null;
        rotation?: 0 | 90 | 180 | 270;
      }
    ) => {
      const target = itemsRef.current.find((it) => it.id === targetId);
      if (!target) return;

      const myGen = ++scanGenRef.current;
      const activeEngine = override?.engine ?? ocrEngine;
      const baseLang = override?.lang ?? language;
      const mixEng = override?.mixEng ?? includeEnglish;
      const langStr = effectiveLangString(baseLang, mixEng);
      const useEnhance = override?.enhance ?? enhanceMode;
      const useLayout = override?.layout ?? layoutMode;
      const useDual = override?.useDualPass ?? dualPassVerify;

      setIsScanning(true);
      setScanError(null);
      setScanProgress(8);
      setScanStatus('Preparing image...');

      try {
        let result: {
          text: string;
          confidence: number;
          detectedLanguage?: string;
          words: RecognizedWord[];
        } | null = null;

        if (activeEngine === 'ai') {
          result = await runAiOcrOnItem(
            target,
            baseLang,
            mixEng,
            useEnhance,
            useLayout,
            useDual,
            override?.crop,
            override?.rotation
          );
        } else {
          result = await runOcrOnItem(
            target,
            langStr,
            useEnhance,
            useLayout,
            useDual,
            override?.crop,
            override?.rotation
          );
        }

        if (myGen !== scanGenRef.current || !result) return;

        setItems((prev) =>
          prev.map((it) =>
            it.id === targetId
              ? {
                  ...it,
                  text: result.text,
                  confidence: result.confidence,
                  detectedLanguage: result.detectedLanguage,
                  words: result.words,
                  scanned: true,
                }
              : it
          )
        );
      } catch (err) {
        if (myGen !== scanGenRef.current) return;
        setScanError(
          err instanceof Error
            ? err.message
            : 'OCR failed. Try switching enhancement mode or engine.'
        );
      } finally {
        if (myGen === scanGenRef.current) {
          setIsScanning(false);
          setScanProgress(0);
          setScanStatus('');
        }
      }
    },
    [
      dualPassVerify,
      effectiveLangString,
      enhanceMode,
      includeEnglish,
      language,
      layoutMode,
      ocrEngine,
      runAiOcrOnItem,
      runOcrOnItem,
    ]
  );

  const scanAllPendingOrAll = async (onlyUnscanned = false) => {
    const queue = itemsRef.current.filter((it) => (onlyUnscanned ? !it.scanned : true));
    if (queue.length === 0) return;
    const myGen = ++scanGenRef.current;
    setIsScanning(true);
    setScanError(null);
    const langStr = effectiveLangString(language, includeEnglish);

    try {
      for (let i = 0; i < queue.length; i++) {
        if (myGen !== scanGenRef.current) break;
        const item = queue[i];
        setActiveId(item.id);
        setScanStatus(`Scanning image ${i + 1} of ${queue.length}...`);
        const result =
          ocrEngine === 'ai'
            ? await runAiOcrOnItem(
                item,
                language,
                includeEnglish,
                enhanceMode,
                layoutMode,
                dualPassVerify
              )
            : await runOcrOnItem(
                item,
                langStr,
                enhanceMode,
                layoutMode,
                dualPassVerify
              );
        if (myGen !== scanGenRef.current) break;
        if (result) {
          setItems((prev) =>
            prev.map((it) =>
              it.id === item.id
                ? {
                    ...it,
                    text: result.text,
                    confidence: result.confidence,
                    detectedLanguage:
                      'detectedLanguage' in result ? result.detectedLanguage : undefined,
                    words: result.words,
                    scanned: true,
                  }
                : it
            )
          );
        }
      }
    } catch (err) {
      if (myGen === scanGenRef.current) {
        setScanError(err instanceof Error ? err.message : 'Batch OCR encountered an error.');
      }
    } finally {
      if (myGen === scanGenRef.current) {
        setIsScanning(false);
        setScanProgress(0);
        setScanStatus('');
      }
    }
  };

  const resetWorkspace = useCallback(() => {
    scanGenRef.current++;
    itemsRef.current.forEach((it) => URL.revokeObjectURL(it.previewUrl));
    itemsRef.current = [];
    loadedImgsRef.current.clear();
    lastPropFileRef.current = null;
    setItems([]);
    setActiveId(null);
    setIsScanning(false);
    setScanProgress(0);
    setScanStatus('');
    setScanError(null);
    setSelectCropMode(false);
    setViewEnhanced(false);
    setHoveredWordIdx(null);
    setOutputTab('editor');
    setZoom(1);
  }, []);

  const addFiles = useCallback(
    (files: File | File[], replace = false) => {
      const fileList = (Array.isArray(files) ? files : [files]).filter(
        (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif|tiff?)$/i.test(f.name)
      );
      if (fileList.length === 0) return;

      const added: OcrImageItem[] = fileList.map((file) => ({
        id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        naturalWidth: 0,
        naturalHeight: 0,
        rotation: 0,
        crop: null,
        text: '',
        confidence: null,
        words: [],
        scanned: false,
      }));

      if (replace) {
        scanGenRef.current++;
        setIsScanning(false);
        setScanProgress(0);
        setScanStatus('');
        setScanError(null);
        setSelectCropMode(false);
        setViewEnhanced(false);
        setHoveredWordIdx(null);
        setOutputTab('editor');
        setZoom(1);
        itemsRef.current.forEach((it) => URL.revokeObjectURL(it.previewUrl));
        loadedImgsRef.current.clear();
        itemsRef.current = added;
        setItems(added);
        setActiveId(added[0].id);
      } else {
        const nextItems = [...itemsRef.current, ...added];
        itemsRef.current = nextItems;
        setItems(nextItems);
        setActiveId(added[0].id);
      }

      added.forEach((item, idx) => {
        const img = new Image();
        img.onload = () => {
          if (!itemsRef.current.some((p) => p.id === item.id)) return;
          loadedImgsRef.current.set(item.id, img);
          const natW = img.naturalWidth || img.width;
          const natH = img.naturalHeight || img.height;
          itemsRef.current = itemsRef.current.map((p) =>
            p.id === item.id ? { ...p, naturalWidth: natW, naturalHeight: natH } : p
          );
          setItems((prev) =>
            prev.map((p) =>
              p.id === item.id ? { ...p, naturalWidth: natW, naturalHeight: natH } : p
            )
          );
          if (idx === 0) {
            scanItemById(item.id);
          }
        };
        img.src = item.previewUrl;
      });
    },
    [scanItemById]
  );

  const handleLoadInitialFile = useCallback(
    (incoming: File | File[]) => {
      addFiles(incoming, true);
    },
    [addFiles]
  );

  // Global clipboard image paste support (Ctrl+V / Cmd+V)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const clipItems = e.clipboardData?.items;
      if (!clipItems) return;
      const pastedFiles: File[] = [];
      for (let i = 0; i < clipItems.length; i++) {
        if (clipItems[i].type.startsWith('image/')) {
          const f = clipItems[i].getAsFile();
          if (f) pastedFiles.push(f);
        }
      }
      if (pastedFiles.length > 0 && itemsRef.current.length > 0) {
        e.preventDefault();
        addFiles(pastedFiles, false);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addFiles]);

  // Render active preview canvas (either clean rotated original or OCR preprocessed view)
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    if (!activeItem || activeItem.naturalWidth <= 0) {
      const emptyCtx = canvas.getContext('2d');
      emptyCtx?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const img = loadedImgsRef.current.get(activeItem.id);
    if (!img) return;

    if (viewEnhanced) {
      const { canvas: prep } = buildPreprocessedCanvas(
        img,
        activeItem.rotation,
        activeItem.crop,
        enhanceMode
      );
      canvas.width = prep.width;
      canvas.height = prep.height;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(prep, 0, 0);
      return;
    }

    const natW = activeItem.naturalWidth;
    const natH = activeItem.naturalHeight;
    const rotW = activeItem.rotation === 90 || activeItem.rotation === 270 ? natH : natW;
    const rotH = activeItem.rotation === 90 || activeItem.rotation === 270 ? natW : natH;
    const scale = Math.min(1, 1400 / Math.max(1, rotW, rotH));

    canvas.width = Math.max(1, Math.round(rotW * scale));
    canvas.height = Math.max(1, Math.round(rotH * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((activeItem.rotation * Math.PI) / 180);
    ctx.drawImage(img, (-natW * scale) / 2, (-natH * scale) / 2, natW * scale, natH * scale);
    ctx.restore();
  }, [
    activeItem?.id,
    activeItem?.naturalWidth,
    activeItem?.naturalHeight,
    activeItem?.rotation,
    activeItem?.crop,
    viewEnhanced,
    enhanceMode,
  ]);

  const removeItem = (id: string) => {
    const target = itemsRef.current.find((it) => it.id === id);
    if (target) {
      URL.revokeObjectURL(target.previewUrl);
      loadedImgsRef.current.delete(id);
    }
    const next = itemsRef.current.filter((it) => it.id !== id);
    itemsRef.current = next;
    setItems(next);
    if (activeId === id) {
      setActiveId(next[0]?.id || null);
    }
  };

  const rotateActive = (delta: 90 | -90 | 180) => {
    if (!activeItem) return;
    const nextRot = ((((activeItem.rotation + delta) % 360) + 360) % 360) as 0 | 90 | 180 | 270;
    setItems((prev) =>
      prev.map((it) =>
        it.id === activeItem.id
          ? { ...it, rotation: nextRot, crop: null, words: [], scanned: false }
          : it
      )
    );
    scanItemById(activeItem.id, { rotation: nextRot, crop: null });
  };

  const updateActiveText = (newText: string) => {
    if (!activeItem) return;
    setItems((prev) => prev.map((it) => (it.id === activeItem.id ? { ...it, text: newText } : it)));
  };

  const copyText = async (textToCopy: string, key = 'main') => {
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedId(key);
      setTimeout(() => setCopiedId((cur) => (cur === key ? null : cur)), 1800);
    } catch {
      // Fallback ignored
    }
  };

  const formatOutputFile = (
    ext: ExportExt,
    item: OcrImageItem
  ): { blob: Blob; filename: string } => {
    const base = (item.file.name || 'image').replace(/\.[^/.]+$/, '');
    const content = item.text || '';
    if (ext === 'md') {
      const md = `# Extracted Text: ${item.file.name}\n\n${content}\n`;
      return { blob: new Blob([md], { type: 'text/markdown;charset=utf-8' }), filename: `${base}.md` };
    }
    if (ext === 'doc') {
      const escaped = content
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\n/g, '<br/>');
      const docHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${base}</title></head><body style="font-family:Segoe UI,Arial,sans-serif;line-height:1.6;padding:24px;">${escaped}</body></html>`;
      return {
        blob: new Blob([docHtml], { type: 'application/msword;charset=utf-8' }),
        filename: `${base}.doc`,
      };
    }
    if (ext === 'json') {
      const payload = JSON.stringify(
        {
          file: item.file.name,
          language: effectiveLangString(language, includeEnglish),
          confidence: item.confidence,
          text: content,
          entities: extractEntities(content),
          wordCount: content.trim() ? content.trim().split(/\s+/).length : 0,
        },
        null,
        2
      );
      return {
        blob: new Blob([payload], { type: 'application/json;charset=utf-8' }),
        filename: `${base}.json`,
      };
    }
    return {
      blob: new Blob([content], { type: 'text/plain;charset=utf-8' }),
      filename: `${base}.txt`,
    };
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleDownload = async () => {
    if (!activeItem) return;
    if (items.length === 1) {
      const { blob, filename } = formatOutputFile(exportExt, activeItem);
      triggerDownload(blob, filename);
      return;
    }
    const zip = new JSZip();
    items.forEach((it, idx) => {
      const { blob, filename } = formatOutputFile(exportExt, it);
      zip.file(`${idx + 1}-${filename}`, blob);
    });
    if (exportExt === 'txt' || exportExt === 'md') {
      const combined = items
        .map(
          (it, idx) =>
            `=== [${idx + 1}] ${it.file.name} ===\n\n${it.text || '(No text extracted)'}`
        )
        .join('\n\n----------------------------------------\n\n');
      zip.file(`combined-all.${exportExt}`, combined);
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    triggerDownload(zipBlob, `ocr-extracted-texts-${exportExt}.zip`);
  };

  const handleFinishComplete = async (onComplete: () => void) => {
    if (items.length === 0) {
      onComplete();
      return;
    }
    let blob: Blob;
    let fname: string;
    if (items.length === 1) {
      const out = formatOutputFile(exportExt, items[0]);
      blob = out.blob;
      fname = out.filename;
    } else {
      const combined = items
        .map(
          (it, idx) =>
            `=== [${idx + 1}] ${it.file.name} ===\n\n${it.text || '(No text extracted)'}`
        )
        .join('\n\n----------------------------------------\n\n');
      blob = new Blob([combined], { type: 'text/plain;charset=utf-8' });
      fname = 'extracted-ocr-text.txt';
    }
    const prev = lastDownloadUrlRef.current;
    const url = URL.createObjectURL(blob);
    lastDownloadUrlRef.current = url;
    setDownloadUrl(url);
    setDownloadFileName(fname);
    if (prev) setTimeout(() => URL.revokeObjectURL(prev), 1500);
    onComplete();
  };

  // Drag-to-select crop box handlers on preview canvas
  const getRelativePoint = (clientX: number, clientY: number) => {
    const el = canvasBoxRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!selectCropMode || viewEnhanced) return;
    const pt = getRelativePoint(e.clientX, e.clientY);
    if (!pt) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragStart(pt);
    setDragCurrent(pt);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragStart) return;
    const pt = getRelativePoint(e.clientX, e.clientY);
    if (pt) setDragCurrent(pt);
  };

  const handlePointerUp = () => {
    if (!dragStart || !dragCurrent || !activeItem) {
      setDragStart(null);
      setDragCurrent(null);
      return;
    }
    const x = Math.min(dragStart.x, dragCurrent.x);
    const y = Math.min(dragStart.y, dragCurrent.y);
    const w = Math.abs(dragCurrent.x - dragStart.x);
    const h = Math.abs(dragCurrent.y - dragStart.y);
    setDragStart(null);
    setDragCurrent(null);
    if (w > 0.03 && h > 0.03) {
      const nextCrop: CropRect = { x, y, w, h };
      setItems((prev) =>
        prev.map((it) => (it.id === activeItem.id ? { ...it, crop: nextCrop, words: [] } : it))
      );
      setSelectCropMode(false);
      scanItemById(activeItem.id, { crop: nextCrop });
    }
  };

  const liveDragBox =
    dragStart && dragCurrent
      ? {
          x: Math.min(dragStart.x, dragCurrent.x),
          y: Math.min(dragStart.y, dragCurrent.y),
          w: Math.abs(dragCurrent.x - dragStart.x),
          h: Math.abs(dragCurrent.y - dragStart.y),
        }
      : null;

  const textStats = useMemo(() => {
    const txt = activeItem?.text || '';
    const trimmed = txt.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    const chars = txt.length;
    const lines = trimmed ? trimmed.split(/\r?\n/).length : 0;
    const entities = extractEntities(txt);
    return { words, chars, lines, entities };
  }, [activeItem?.text]);

  const previewFrameStyle = (() => {
    if (!activeItem || activeItem.naturalWidth <= 0) return undefined;
    const rotW =
      activeItem.rotation === 90 || activeItem.rotation === 270
        ? activeItem.naturalHeight
        : activeItem.naturalWidth;
    const rotH =
      activeItem.rotation === 90 || activeItem.rotation === 270
        ? activeItem.naturalWidth
        : activeItem.naturalHeight;
    const isDesktop = typeof window !== 'undefined' ? window.innerWidth >= 1024 : true;
    const maxW =
      typeof window !== 'undefined'
        ? isDesktop
          ? Math.max(300, Math.min(720, window.innerWidth * 0.48))
          : Math.max(240, window.innerWidth - 36)
        : 580;
    const maxH =
      typeof window !== 'undefined'
        ? isDesktop
          ? Math.max(260, Math.min(580, window.innerHeight * 0.64))
          : Math.max(180, Math.round(window.innerHeight * 0.3))
        : 400;
    const scale = Math.min(maxW / Math.max(1, rotW), maxH / Math.max(1, rotH));
    return {
      width: `${Math.max(40, Math.round(rotW * scale * zoom))}px`,
      height: `${Math.max(40, Math.round(rotH * scale * zoom))}px`,
    };
  })();

  return (
    <ToolLayout
      title="Image to Text (OCR)"
      description="High-precision local AI Vision OCR supporting 20+ languages, screenshots, tilted photos, tables, and multi-format export without external APIs."
      toolId="image-to-text"
      acceptedFileTypes={['image/*']}
      multiple={true}
      downloadUrl={downloadUrl || undefined}
      downloadFileName={downloadFileName}
      renderToolbar={({ fileName, onBack, onComplete }) => (
        <Toolbar
          fileName={
            items.length > 1
              ? `${items.length} images`
              : activeItem?.file.name || fileName
          }
          onBack={() => {
            resetWorkspace();
            onBack();
          }}
          onComplete={() => handleFinishComplete(onComplete)}
        />
      )}
    >
      {({ file, onReset }) => {
        const unscannedCount = items.filter((it) => !it.scanned).length;

        return (
          <div className="flex flex-col lg:flex-row w-full h-full bg-gray-50 overflow-hidden">
            <OcrFileSync
              file={file}
              lastPropFileRef={lastPropFileRef}
              onLoadFile={handleLoadInitialFile}
              onCleanup={resetWorkspace}
            />
            {items.length > 0 && activeItem && (
              <>
                <input
                  ref={addMoreInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onClick={(e) => {
                    (e.target as HTMLInputElement).value = '';
                  }}
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      addFiles(Array.from(e.target.files), false);
                    }
                  }}
                />
                <input
                  ref={replaceInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onClick={(e) => {
                    (e.target as HTMLInputElement).value = '';
                  }}
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      addFiles(Array.from(e.target.files), true);
                    }
                  }}
                />

            {/* --- LEFT / TOP: INTERACTIVE IMAGE & OCR REGION PREVIEW --- */}
            <main className="flex-1 min-h-0 relative bg-[#e5e7eb] flex flex-col overflow-hidden">
              {/* Responsive Action Bar */}
              <div className="w-full px-2 sm:px-4 pt-2 pb-1 flex flex-wrap items-center justify-center gap-2 shrink-0 z-20">
                <div className="max-w-full flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 bg-white/95 backdrop-blur-sm px-3 py-1.5 rounded-2xl sm:rounded-full shadow-md border border-gray-200">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => rotateActive(-90)}
                      className="p-1.5 hover:bg-gray-100 rounded-full text-gray-700 transition-colors"
                      title="Rotate Left 90°"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => rotateActive(90)}
                      className="p-1.5 hover:bg-gray-100 rounded-full text-gray-700 transition-colors"
                      title="Rotate Right 90°"
                    >
                      <RotateCw className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="h-4 w-px bg-gray-300 hidden sm:block" />

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))}
                      className="p-1 hover:bg-gray-100 rounded-full text-gray-600"
                      title="Zoom Out"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <span className="text-[11px] font-bold w-9 text-center text-gray-600 tabular-nums">
                      {Math.round(zoom * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
                      className="p-1 hover:bg-gray-100 rounded-full text-gray-600"
                      title="Zoom In"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoom(1)}
                      className="p-1 hover:bg-gray-100 rounded-full text-gray-600"
                      title="Reset Zoom"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="h-4 w-px bg-gray-300 hidden sm:block" />

                  <button
                    type="button"
                    onClick={() => {
                      setViewEnhanced(false);
                      setSelectCropMode((v) => !v);
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                      selectCropMode
                        ? 'bg-[#e8501a] text-white'
                        : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                    }`}
                    title="Drag on image to scan a specific region"
                  >
                    <Crop className="w-3 h-3" />
                    {selectCropMode ? 'Drag Region...' : 'Select Area'}
                  </button>

                  {activeItem.crop && (
                    <button
                      type="button"
                      onClick={() => {
                        setItems((prev) =>
                          prev.map((it) =>
                            it.id === activeItem.id ? { ...it, crop: null, words: [] } : it
                          )
                        );
                        scanItemById(activeItem.id, { crop: null });
                      }}
                      className="px-2 py-1 rounded-full text-[11px] font-bold bg-red-50 text-red-600 hover:bg-red-100 flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <X className="w-3 h-3" /> Full Image
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowBoxes((v) => !v)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                      showBoxes
                        ? 'bg-[#e8501a]/10 text-[#e8501a]'
                        : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                    }`}
                    title="Highlight detected words on image"
                  >
                    <Layers className="w-3 h-3" /> Boxes
                  </button>

                  <button
                    type="button"
                    onClick={() => setViewEnhanced((v) => !v)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                      viewEnhanced
                        ? 'bg-gray-900 text-white'
                        : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                    }`}
                    title="Preview preprocessed OCR view"
                  >
                    <Eye className="w-3 h-3" /> {viewEnhanced ? 'OCR View' : 'Preprocess'}
                  </button>

                  <button
                    type="button"
                    onClick={() => addMoreInputRef.current?.click()}
                    className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-gray-100 hover:bg-gray-200 text-gray-700 flex items-center gap-1 whitespace-nowrap shrink-0"
                    title="Add more images or paste with Ctrl+V"
                  >
                    <Plus className="w-3 h-3" /> Add
                  </button>

                  <button
                    type="button"
                    onClick={() => replaceInputRef.current?.click()}
                    className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-gray-100 hover:bg-gray-200 text-gray-700 flex items-center gap-1 whitespace-nowrap shrink-0"
                    title="Replace with a new image"
                  >
                    <Upload className="w-3 h-3" /> New
                  </button>
                </div>
              </div>

              {/* Image Preview Stage */}
              <div className="flex-1 overflow-auto p-3 sm:p-5 min-h-0 flex items-center justify-center relative">
                <div className="min-h-full flex flex-col items-center justify-center m-auto w-max min-w-full">
                  <div
                    ref={canvasBoxRef}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    className={`relative shadow-2xl rounded-sm overflow-hidden border border-gray-300 bg-white select-none ${
                      selectCropMode && !viewEnhanced ? 'cursor-crosshair' : ''
                    }`}
                    style={previewFrameStyle}
                  >
                    <canvas ref={previewCanvasRef} className="block w-full h-full object-contain" />

                    {/* Selected OCR Region Box */}
                    {!viewEnhanced && (liveDragBox || activeItem.crop) && (
                      <div
                        className="absolute border-2 border-[#e8501a] bg-[#e8501a]/10 pointer-events-none"
                        style={{
                          left: `${((liveDragBox || activeItem.crop)!.x * 100).toFixed(2)}%`,
                          top: `${((liveDragBox || activeItem.crop)!.y * 100).toFixed(2)}%`,
                          width: `${((liveDragBox || activeItem.crop)!.w * 100).toFixed(2)}%`,
                          height: `${((liveDragBox || activeItem.crop)!.h * 100).toFixed(2)}%`,
                        }}
                      />
                    )}

                    {/* Interactive Detected Word Boxes */}
                    {showBoxes && !viewEnhanced && !liveDragBox && activeItem.words.length > 0 && (
                      <div className="absolute inset-0 pointer-events-none">
                        {activeItem.words.map((w, idx) => {
                          const region = activeItem.crop || { x: 0, y: 0, w: 1, h: 1 };
                          const leftPct = (region.x + w.bbox.x0 * region.w) * 100;
                          const topPct = (region.y + w.bbox.y0 * region.h) * 100;
                          const widthPct = (w.bbox.x1 - w.bbox.x0) * region.w * 100;
                          const heightPct = (w.bbox.y1 - w.bbox.y0) * region.h * 100;
                          const isHovered = hoveredWordIdx === idx;
                          return (
                            <button
                              key={idx}
                              type="button"
                              onMouseEnter={() => setHoveredWordIdx(idx)}
                              onMouseLeave={() => setHoveredWordIdx(null)}
                              onClick={() => copyText(w.text, `word-${idx}`)}
                              title={`${w.text} (${w.confidence}% confidence) — Click to copy word`}
                              className={`pointer-events-auto absolute border transition-colors ${
                                isHovered
                                  ? 'border-[#e8501a] bg-[#e8501a]/25 z-10'
                                  : 'border-emerald-500/60 bg-emerald-400/10 hover:bg-[#e8501a]/20'
                              }`}
                              style={{
                                left: `${leftPct}%`,
                                top: `${topPct}%`,
                                width: `${widthPct}%`,
                                height: `${heightPct}%`,
                              }}
                            />
                          );
                        })}
                      </div>
                    )}

                    {/* Scanning Overlay */}
                    {isScanning && (
                      <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px] flex flex-col items-center justify-center p-4 text-white z-20">
                        <Loader2 className="w-8 h-8 animate-spin text-[#e8501a] mb-2" />
                        <p className="text-xs sm:text-sm font-bold text-center">{scanStatus}</p>
                        <div className="w-44 h-1.5 bg-white/25 rounded-full overflow-hidden mt-2">
                          <div
                            className="h-full bg-[#e8501a] transition-all duration-150"
                            style={{ width: `${Math.max(8, scanProgress)}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-bold mt-1 tabular-nums">
                          {scanProgress}%
                        </span>
                      </div>
                    )}
                  </div>

                  <p className="mt-2 text-[11px] text-gray-600 font-medium flex items-center gap-1.5">
                    <ClipboardPaste className="w-3.5 h-3.5 text-gray-500" />
                    <span>
                      Click highlighted words to copy, drag &ldquo;Select Area&rdquo; for region OCR, or paste images with Ctrl+V.
                    </span>
                  </p>
                </div>
              </div>

              {/* Multi-Image Batch Strip */}
              {items.length > 1 && (
                <div className="px-3 py-2 bg-white/95 border-t border-gray-200 flex items-center gap-2 overflow-x-auto shrink-0">
                  {items.map((item) => {
                    const isActive = item.id === activeItem.id;
                    return (
                      <div
                        key={item.id}
                        onClick={() => setActiveId(item.id)}
                        className={`relative shrink-0 rounded-lg overflow-hidden border-2 cursor-pointer group ${
                          isActive
                            ? 'border-[#e8501a] ring-1 ring-[#e8501a]/40'
                            : 'border-gray-200 hover:border-gray-400'
                        }`}
                      >
                        <img
                          src={item.previewUrl}
                          alt={item.file.name}
                          className="w-12 h-12 object-cover"
                          style={{ transform: `rotate(${item.rotation}deg)` }}
                        />
                        {item.scanned && (
                          <span className="absolute bottom-0.5 left-0.5 px-1 rounded text-[8px] font-bold bg-emerald-600 text-white">
                            OCR
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeItem(item.id);
                          }}
                          className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 hover:bg-red-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                          title="Remove image"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </main>

            {/* --- RIGHT / BOTTOM: OCR CONTROLS & EDITABLE TEXT OUTPUT --- */}
            <aside className="w-full lg:w-[440px] xl:w-[480px] bg-white border-t lg:border-t-0 lg:border-l border-gray-200 flex flex-col h-[50dvh] sm:h-[48vh] lg:h-full z-10 shadow-lg shrink-0">
              {/* OCR Options Bar */}
              <div className="p-3 sm:p-4 border-b border-gray-100 bg-gray-50/70 space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-extrabold text-sm text-gray-900">
                    <ScanText className="w-4 h-4 text-[#e8501a]" />
                    <span>Image to Text (OCR)</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {items.length > 1 && unscannedCount > 0 && (
                      <button
                        type="button"
                        disabled={isScanning}
                        onClick={() => scanAllPendingOrAll(false)}
                        className="px-2.5 py-1.5 rounded-lg bg-gray-900 hover:bg-gray-800 text-white text-[11px] font-bold transition-colors disabled:opacity-50 whitespace-nowrap"
                      >
                        Scan All ({items.length})
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isScanning}
                      onClick={() => scanItemById(activeItem.id)}
                      className="px-3 py-1.5 rounded-lg bg-[#e8501a] hover:bg-[#d64515] text-white text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap shadow-xs"
                    >
                      {isScanning ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Scanning...
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5" />{' '}
                          {activeItem.scanned ? 'Re-Scan' : 'Extract Text'}
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Language, Enhancement, and Layout Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                      Language
                    </label>
                    <select
                      value={language}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLanguage(val);
                        scanItemById(activeItem.id, { lang: val });
                      }}
                      className="w-full px-2 py-1.5 text-xs font-semibold text-gray-800 bg-white border border-gray-200 rounded-lg focus:outline-none focus:border-[#e8501a]"
                    >
                      {OCR_LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                      Enhancement
                    </label>
                    <select
                      value={enhanceMode}
                      onChange={(e) => {
                        const val = e.target.value as EnhanceMode;
                        setEnhanceMode(val);
                        scanItemById(activeItem.id, { enhance: val });
                      }}
                      className="w-full px-2 py-1.5 text-xs font-semibold text-gray-800 bg-white border border-gray-200 rounded-lg focus:outline-none focus:border-[#e8501a]"
                    >
                      <option value="auto">Auto (Smart Clean)</option>
                      <option value="bw">Receipt / Shadow B&amp;W</option>
                      <option value="invert">Inverted (Dark BG)</option>
                      <option value="original">Original Sharp</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                      Page Layout
                    </label>
                    <select
                      value={layoutMode}
                      onChange={(e) => {
                        const val = e.target.value as LayoutMode;
                        setLayoutMode(val);
                        scanItemById(activeItem.id, { layout: val });
                      }}
                      className="w-full px-2 py-1.5 text-xs font-semibold text-gray-800 bg-white border border-gray-200 rounded-lg focus:outline-none focus:border-[#e8501a]"
                    >
                      <option value="auto">Auto + Smart Verify</option>
                      <option value="sparse">Tables / UI / Posters</option>
                      <option value="block">Single Paragraph</option>
                      <option value="line">Single Line</option>
                    </select>
                  </div>
                </div>

                {/* Engine, Precision & Mixed-Script Toggles */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] font-semibold text-gray-700">
                  <div className="flex items-center gap-1 p-0.5 bg-gray-200/70 rounded-lg">
                    <button
                      type="button"
                      onClick={() => {
                        setOcrEngine('ai');
                        scanItemById(activeItem.id, { engine: 'ai' });
                      }}
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold transition-colors cursor-pointer ${
                        ocrEngine === 'ai'
                          ? 'bg-white text-[#e8501a] shadow-xs'
                          : 'text-gray-600 hover:text-gray-900'
                      }`}
                      title="100% API-free local neural AI Vision OCR for screenshots, tables, dark mode UIs, and tilted pages"
                    >
                      AI Vision (Local)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOcrEngine('local');
                        scanItemById(activeItem.id, { engine: 'local' });
                      }}
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold transition-colors cursor-pointer ${
                        ocrEngine === 'local'
                          ? 'bg-white text-gray-900 shadow-xs'
                          : 'text-gray-600 hover:text-gray-900'
                      }`}
                      title="Client-side browser Tesseract OCR engine"
                    >
                      Browser OCR
                    </button>
                  </div>

                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={dualPassVerify}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setDualPassVerify(checked);
                        scanItemById(activeItem.id, { useDualPass: checked });
                      }}
                      className="rounded border-gray-300 text-[#e8501a] focus:ring-[#e8501a]"
                    />
                    <span>Deep Verify</span>
                  </label>

                  {language !== 'eng' && language !== 'auto' && (
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includeEnglish}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setIncludeEnglish(checked);
                          scanItemById(activeItem.id, { mixEng: checked });
                        }}
                        className="rounded border-gray-300 text-[#e8501a] focus:ring-[#e8501a]"
                      />
                      <span>+ English</span>
                    </label>
                  )}
                </div>
              </div>

              {scanError && (
                <div className="mx-3 mt-2 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center justify-between gap-2 shrink-0">
                  <div className="min-w-0 flex-1 space-y-1">
                    <p>{scanError}</p>
                    {ocrEngine === 'ai' && (
                      <button
                        type="button"
                        onClick={() => {
                          setOcrEngine('local');
                          scanItemById(activeItem.id, { engine: 'local' });
                        }}
                        className="text-[11px] font-bold text-[#e8501a] hover:underline cursor-pointer"
                      >
                        Switch to Browser OCR
                      </button>
                    )}
                  </div>
                  <button type="button" onClick={() => setScanError(null)} className="shrink-0">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Output Tabs & Quick Cleanup Actions */}
              <div className="px-3 sm:px-4 pt-2.5 pb-2 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1 p-0.5 bg-gray-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setOutputTab('editor')}
                    className={`px-2.5 py-1 text-xs font-bold rounded-md transition-colors ${
                      outputTab === 'editor'
                        ? 'bg-white text-gray-900 shadow-xs'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    Extracted Text
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutputTab('entities')}
                    className={`px-2.5 py-1 text-xs font-bold rounded-md transition-colors tabular-nums ${
                      outputTab === 'entities'
                        ? 'bg-white text-gray-900 shadow-xs'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    Emails / Links (
                    {textStats.entities.emails.length +
                      textStats.entities.urls.length +
                      textStats.entities.phones.length}
                    )
                  </button>
                </div>

                {outputTab === 'editor' && activeItem.text && (
                  <div className="flex items-center gap-1 flex-wrap">
                    <button
                      type="button"
                      onClick={() => updateActiveText(cleanLineBreaks(activeItem.text))}
                      className="px-2 py-1 text-[10px] font-bold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-md flex items-center gap-1"
                      title="Merge broken line wraps into smooth paragraphs"
                    >
                      <AlignLeft className="w-3 h-3" /> Fix Lines
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveText(activeItem.text.replace(/[ \t]{2,}/g, ' ').trim())
                      }
                      className="px-2 py-1 text-[10px] font-bold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-md flex items-center gap-1"
                      title="Remove extra spaces"
                    >
                      <Wand2 className="w-3 h-3" /> Trim
                    </button>
                    <button
                      type="button"
                      onClick={() => updateActiveText(toTitleCase(activeItem.text))}
                      className="px-2 py-1 text-[10px] font-bold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-md"
                      title="Convert to Title Case"
                    >
                      Aa
                    </button>
                  </div>
                )}
              </div>

              {/* Editor or Entities Content Area */}
              <div className="flex-1 min-h-0 p-3 sm:p-4 flex flex-col overflow-y-auto">
                {outputTab === 'editor' ? (
                  <textarea
                    value={activeItem.text}
                    onChange={(e) => updateActiveText(e.target.value)}
                    placeholder={
                      isScanning
                        ? 'Extracting text from your image...'
                        : 'Extracted text will appear here. You can edit it freely before copying or downloading.'
                    }
                    className="w-full flex-1 min-h-[160px] p-3 text-sm text-gray-800 bg-gray-50 border border-gray-200 rounded-xl resize-none focus:outline-none focus:border-[#e8501a] focus:bg-white transition-colors leading-relaxed font-sans"
                  />
                ) : (
                  <div className="space-y-4 text-xs">
                    {[
                      { label: 'Emails', list: textStats.entities.emails },
                      { label: 'Website URLs', list: textStats.entities.urls },
                      { label: 'Phone / Numbers', list: textStats.entities.phones },
                    ].map((group) => (
                      <div key={group.label} className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-gray-700">
                            {group.label} ({group.list.length})
                          </span>
                          {group.list.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                copyText(group.list.join('\n'), `grp-${group.label}`)
                              }
                              className="text-[11px] font-bold text-[#e8501a] hover:underline"
                            >
                              {copiedId === `grp-${group.label}` ? 'Copied All' : 'Copy All'}
                            </button>
                          )}
                        </div>
                        {group.list.length === 0 ? (
                          <p className="text-gray-400 italic">None detected in this image.</p>
                        ) : (
                          <div className="space-y-1">
                            {group.list.map((val, idx) => (
                              <div
                                key={idx}
                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg"
                              >
                                <span className="font-mono text-gray-800 truncate">{val}</span>
                                <button
                                  type="button"
                                  onClick={() => copyText(val, `item-${group.label}-${idx}`)}
                                  className="text-[11px] font-bold text-gray-600 hover:text-[#e8501a] shrink-0"
                                >
                                  {copiedId === `item-${group.label}-${idx}` ? 'Copied' : 'Copy'}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Clean Tabular Metrics Row */}
                <div className="mt-2.5 flex items-center justify-between text-[11px] text-gray-500 font-medium tabular-nums shrink-0">
                  <div className="flex items-center gap-2">
                    <span>{textStats.words} words</span>
                    <span aria-hidden="true">·</span>
                    <span>{textStats.chars} chars</span>
                    <span aria-hidden="true">·</span>
                    <span>{textStats.lines} lines</span>
                  </div>
                  {activeItem.confidence !== null && (
                    <span
                      className={`font-bold ${
                        activeItem.confidence >= 80
                          ? 'text-emerald-600'
                          : activeItem.confidence >= 55
                            ? 'text-amber-600'
                            : 'text-red-600'
                      }`}
                    >
                      {activeItem.detectedLanguage && activeItem.detectedLanguage !== 'None'
                        ? `${activeItem.detectedLanguage} · `
                        : ''}
                      {activeItem.confidence}% confidence
                    </span>
                  )}
                </div>
              </div>

              {/* Sticky Bottom Copy & Export Footer */}
              <div className="p-3 sm:p-4 bg-white border-t border-gray-200 space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-gray-600 uppercase flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5" /> Export
                  </span>
                  <div className="grid grid-cols-4 gap-1 bg-gray-100 p-0.5 rounded-lg flex-1 max-w-[230px]">
                    {(['txt', 'md', 'doc', 'json'] as ExportExt[]).map((ext) => (
                      <button
                        key={ext}
                        type="button"
                        onClick={() => setExportExt(ext)}
                        className={`py-1 px-1.5 rounded-md text-[10px] font-bold uppercase transition-all ${
                          exportExt === ext
                            ? 'bg-white text-gray-900 shadow-xs'
                            : 'text-gray-500 hover:text-gray-800'
                        }`}
                      >
                        .{ext}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      resetWorkspace();
                      onReset();
                    }}
                    className="px-3 py-2.5 rounded-xl font-bold text-xs text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={!activeItem.text}
                    onClick={() => copyText(activeItem.text, 'main')}
                    className="flex-1 py-2.5 px-3 bg-gray-900 hover:bg-gray-800 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45"
                  >
                    {copiedId === 'main' ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-400" /> Copied Text
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" /> Copy Text
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={!activeItem.text && items.every((i) => !i.text)}
                    onClick={handleDownload}
                    className="flex-1 py-2.5 px-3 bg-[#e8501a] hover:bg-[#d64515] text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 shadow-md shadow-[#e8501a]/25 transition-colors disabled:opacity-45"
                  >
                    <Download className="w-4 h-4" />
                    {items.length > 1 ? `Download ZIP` : `Save .${exportExt.toUpperCase()}`}
                  </button>
                </div>
              </div>
            </aside>
              </>
            )}
          </div>
        );
      }}
    </ToolLayout>
  );
}
