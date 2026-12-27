import * as pdfjsLib from 'pdfjs-dist';
import type { CropRect, FrameFitMode, IdCardVariant } from './types';

// Match project's verified pdfjs worker configuration
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

export type CutAccuracy = 'border' | 'scissor' | 'trimmed';

export interface CropCanvasResult {
  blob: Blob;
  width: number;
  height: number;
  crop: CropRect | null;
  recommendedFitMode: FrameFitMode;
  cutAccuracy: CutAccuracy;
}

export interface PdfRenderOutcome {
  status: 'ok' | 'needs-password' | 'wrong-password' | 'error';
  pages?: HTMLCanvasElement[];
  error?: string;
}

export interface ExtractedCardSides {
  mode: 'e-aadhaar-split' | 'side-by-side-split' | 'stacked-split' | 'two-page-pdf' | 'single-trimmed';
  front: CropCanvasResult;
  back: CropCanvasResult | null;
  accuracy: CutAccuracy;
  message: string;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface LineProfile {
  darkFrac: Float32Array;
  maxRun: Int32Array;
  transitions: Int32Array;
  firstDark: Int32Array;
  lastDark: Int32Array;
  inkFrac: Float32Array;
  length: number;
  crossLength: number;
}

interface LineGroup {
  start: number;
  end: number;
  center: number;
  thickness: number;
  peakDarkFrac: number;
  peakMaxRun: number;
  peakTransitions: number;
  minFirst: number;
  maxLast: number;
}

interface DetectedBox {
  rect: Rect;
  accuracy: CutAccuracy;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function pickRecommendedFitMode(w: number, h: number): FrameFitMode {
  const ratio = w / Math.max(1, h);
  // Cards tightly cut from the border/scissor box sit near CR80 (85.6/54 ≈ 1.585).
  // Stretch fills 100% edge-to-edge with zero cropped details and zero white gaps.
  if (ratio >= 1.26 && ratio <= 1.96) return 'stretch';
  return 'contain';
}

function cropCanvasRegion(src: HTMLCanvasElement, x: number, y: number, w: number, h: number): HTMLCanvasElement {
  const sx = Math.max(0, Math.min(src.width - 1, Math.round(x)));
  const sy = Math.max(0, Math.min(src.height - 1, Math.round(y)));
  const sw = Math.max(1, Math.min(src.width - sx, Math.round(w)));
  const sh = Math.max(1, Math.min(src.height - sy, Math.round(h)));
  const out = document.createElement('canvas');
  out.width = sw;
  out.height = sh;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sw, sh);
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
  }
  return out;
}

/**
 * Encodes a padded source region (so users can ALWAYS expand any edge later inside Crop Edges!)
 * together with a non-destructive normalized CropRect matching the exact auto-detected card box.
 */
function encodeBoxWithSafetyContext(
  src: HTMLCanvasElement,
  box: Rect,
  bounds: Rect,
  cutAccuracy: CutAccuracy,
  quality = 0.95
): Promise<CropCanvasResult> {
  // Keep ~5% extra margin context on each side inside the legal half-bounds (never crossing scissor line!)
  const padX = Math.round(box.w * 0.05);
  const padY = Math.round(box.h * 0.06);
  const ctxX0 = Math.max(bounds.x, Math.round(box.x - padX));
  const ctxY0 = Math.max(bounds.y, Math.round(box.y - padY));
  const ctxX1 = Math.min(bounds.x + bounds.w, Math.round(box.x + box.w + padX));
  const ctxY1 = Math.min(bounds.y + bounds.h, Math.round(box.y + box.h + padY));
  const ctxW = Math.max(1, ctxX1 - ctxX0);
  const ctxH = Math.max(1, ctxY1 - ctxY0);

  const croppedCanvas = cropCanvasRegion(src, ctxX0, ctxY0, ctxW, ctxH);

  const relX = clamp((box.x - ctxX0) / ctxW, 0, 0.98);
  const relY = clamp((box.y - ctxY0) / ctxH, 0, 0.98);
  const relW = clamp(box.w / ctxW, 0.02, 1 - relX);
  const relH = clamp(box.h / ctxH, 0.02, 1 - relY);
  const hasCrop = relX > 0.002 || relY > 0.002 || relW < 0.996 || relH < 0.996;
  const crop: CropRect | null = hasCrop ? { x: relX, y: relY, w: relW, h: relH } : null;

  return new Promise((resolve, reject) => {
    croppedCanvas.toBlob(
      (blob) => {
        if (blob) {
          resolve({
            blob,
            width: croppedCanvas.width,
            height: croppedCanvas.height,
            crop,
            recommendedFitMode: pickRecommendedFitMode(box.w, box.h),
            cutAccuracy,
          });
        } else {
          reject(new Error('Could not encode card image'));
        }
      },
      'image/jpeg',
      quality
    );
  });
}

/**
 * Neutral dark stroke detector (black/gray borders & dashed scissor lines).
 * Ignores saturated colors (saffron/green tricolor header, crimson red footer bar)
 * so Aadhaar card artwork is never misclassified as an outer border line.
 */
function isNeutralDark(r: number, g: number, b: number, a: number, lumaThresh = 196): boolean {
  if (a < 24) return false;
  const luma = (r * 77 + g * 150 + b * 29) >> 8;
  if (luma >= lumaThresh) return false;
  const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
  const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
  return maxC - minC < 52;
}

function isAnyInk(r: number, g: number, b: number, a: number, whiteThresh = 242): boolean {
  if (a < 24) return false;
  return r < whiteThresh || g < whiteThresh || b < whiteThresh;
}

function computeLineProfiles(
  data: Uint8ClampedArray,
  imgW: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  lumaThresh = 196
): { rows: LineProfile; cols: LineProfile } {
  const rw = Math.max(1, x1 - x0);
  const rh = Math.max(1, y1 - y0);

  const rowDarkFrac = new Float32Array(rh);
  const rowMaxRun = new Int32Array(rh);
  const rowTransitions = new Int32Array(rh);
  const rowFirstDark = new Int32Array(rh);
  const rowLastDark = new Int32Array(rh);
  const rowInkFrac = new Float32Array(rh);

  for (let y = 0; y < rh; y++) {
    const rowOff = (y0 + y) * imgW;
    let darkCount = 0;
    let inkCount = 0;
    let curRun = 0;
    let gapTol = 0;
    let bestRun = 0;
    let transitions = 0;
    let prevDark = false;
    let first = -1;
    let last = -1;

    for (let x = 0; x < rw; x++) {
      const idx = (rowOff + x0 + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];
      const dark = isNeutralDark(r, g, b, a, lumaThresh);
      if (isAnyInk(r, g, b, a)) inkCount++;
      if (dark) {
        darkCount++;
        if (first === -1) first = x;
        last = x;
        if (!prevDark) transitions++;
        prevDark = true;
        curRun += gapTol + 1;
        gapTol = 0;
        if (curRun > bestRun) bestRun = curRun;
      } else {
        if (prevDark) transitions++;
        prevDark = false;
        if (curRun > 0 && gapTol < 1) {
          gapTol++;
        } else {
          curRun = 0;
          gapTol = 0;
        }
      }
    }

    rowDarkFrac[y] = darkCount / rw;
    rowMaxRun[y] = bestRun;
    rowTransitions[y] = transitions;
    rowFirstDark[y] = first;
    rowLastDark[y] = last;
    rowInkFrac[y] = inkCount / rw;
  }

  const colDarkFrac = new Float32Array(rw);
  const colMaxRun = new Int32Array(rw);
  const colTransitions = new Int32Array(rw);
  const colFirstDark = new Int32Array(rw);
  const colLastDark = new Int32Array(rw);
  const colInkFrac = new Float32Array(rw);

  for (let x = 0; x < rw; x++) {
    let darkCount = 0;
    let inkCount = 0;
    let curRun = 0;
    let gapTol = 0;
    let bestRun = 0;
    let transitions = 0;
    let prevDark = false;
    let first = -1;
    let last = -1;

    for (let y = 0; y < rh; y++) {
      const idx = ((y0 + y) * imgW + x0 + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];
      const dark = isNeutralDark(r, g, b, a, lumaThresh);
      if (isAnyInk(r, g, b, a)) inkCount++;
      if (dark) {
        darkCount++;
        if (first === -1) first = y;
        last = y;
        if (!prevDark) transitions++;
        prevDark = true;
        curRun += gapTol + 1;
        gapTol = 0;
        if (curRun > bestRun) bestRun = curRun;
      } else {
        if (prevDark) transitions++;
        prevDark = false;
        if (curRun > 0 && gapTol < 1) {
          gapTol++;
        } else {
          curRun = 0;
          gapTol = 0;
        }
      }
    }

    colDarkFrac[x] = darkCount / rh;
    colMaxRun[x] = bestRun;
    colTransitions[x] = transitions;
    colFirstDark[x] = first;
    colLastDark[x] = last;
    colInkFrac[x] = inkCount / rh;
  }

  return {
    rows: {
      darkFrac: rowDarkFrac,
      maxRun: rowMaxRun,
      transitions: rowTransitions,
      firstDark: rowFirstDark,
      lastDark: rowLastDark,
      inkFrac: rowInkFrac,
      length: rh,
      crossLength: rw,
    },
    cols: {
      darkFrac: colDarkFrac,
      maxRun: colMaxRun,
      transitions: colTransitions,
      firstDark: colFirstDark,
      lastDark: colLastDark,
      inkFrac: colInkFrac,
      length: rw,
      crossLength: rh,
    },
  };
}

function groupProfileIndices(
  profile: LineProfile,
  predicate: (i: number) => boolean,
  mergeGap = 1,
  maxThickness = 12
): LineGroup[] {
  const groups: LineGroup[] = [];
  let i = 0;
  while (i < profile.length) {
    if (!predicate(i)) {
      i++;
      continue;
    }
    const start = i;
    let end = i;
    let peakDarkFrac = profile.darkFrac[i];
    let peakMaxRun = profile.maxRun[i];
    let peakTransitions = profile.transitions[i];
    let minFirst = profile.firstDark[i] >= 0 ? profile.firstDark[i] : profile.crossLength;
    let maxLast = profile.lastDark[i];
    let gap = 0;
    i++;
    while (i < profile.length) {
      if (predicate(i)) {
        end = i;
        gap = 0;
        if (profile.darkFrac[i] > peakDarkFrac) peakDarkFrac = profile.darkFrac[i];
        if (profile.maxRun[i] > peakMaxRun) peakMaxRun = profile.maxRun[i];
        if (profile.transitions[i] > peakTransitions) peakTransitions = profile.transitions[i];
        if (profile.firstDark[i] >= 0 && profile.firstDark[i] < minFirst) minFirst = profile.firstDark[i];
        if (profile.lastDark[i] > maxLast) maxLast = profile.lastDark[i];
      } else {
        gap++;
        if (gap > mergeGap) break;
      }
      i++;
    }
    const thickness = end - start + 1;
    if (thickness <= maxThickness && maxLast > minFirst) {
      groups.push({
        start,
        end,
        center: Math.round((start + end) / 2),
        thickness,
        peakDarkFrac,
        peakMaxRun,
        peakTransitions,
        minFirst,
        maxLast,
      });
    }
  }
  return groups;
}

function avgBandInk(inkFrac: Float32Array, start: number, end: number): number {
  const s = Math.max(0, start);
  const e = Math.min(inkFrac.length, end);
  if (e <= s) return 0;
  let sum = 0;
  for (let i = s; i < e; i++) sum += inkFrac[i];
  return sum / (e - s);
}

/**
 * Finds thin dashed horizontal/vertical scissor lines for PAGE-LEVEL splitting only.
 * Never used inside a single card half so card text ("1947 | help@uidai.gov.in", etc.) is NEVER cut!
 */
function findPageDashedLines(
  profile: LineProfile,
  minSpanFrac = 0.60,
  minTransitions = 20
): LineGroup[] {
  const maxThick = Math.max(7, Math.round(profile.length * 0.015));
  const raw = groupProfileIndices(
    profile,
    (i) => {
      const span = profile.lastDark[i] >= 0 ? (profile.lastDark[i] - profile.firstDark[i]) / profile.crossLength : 0;
      const runFrac = profile.maxRun[i] / profile.crossLength;
      return (
        span >= minSpanFrac &&
        profile.transitions[i] >= minTransitions &&
        profile.darkFrac[i] >= 0.12 &&
        profile.darkFrac[i] <= 0.80 &&
        runFrac < 0.30
      );
    },
    1,
    maxThick
  );

  return raw.filter((g) => {
    const gap = Math.max(4, Math.min(18, Math.round(profile.length * 0.018)));
    const above = avgBandInk(profile.inkFrac, g.start - gap - 3, g.start - 2);
    const below = avgBandInk(profile.inkFrac, g.end + 3, g.end + gap + 3);
    return above < 0.08 && below < 0.08;
  });
}

function findSolidLines(
  profile: LineProfile,
  minRunFrac = 0.44,
  minDarkFrac = 0.48
): LineGroup[] {
  const maxThick = Math.max(10, Math.round(profile.length * 0.022));
  return groupProfileIndices(
    profile,
    (i) => {
      const runFrac = profile.maxRun[i] / profile.crossLength;
      return (
        (runFrac >= minRunFrac || (profile.darkFrac[i] >= 0.72 && profile.transitions[i] <= 18)) &&
        profile.darkFrac[i] >= minDarkFrac &&
        profile.transitions[i] <= 24
      );
    },
    1,
    maxThick
  );
}

/**
 * Directly verifies that a proposed rectangle (l, r, t, b) has continuous dark border strokes
 * along ALL 4 actual edge segments between its 4 corners.
 */
function edgeCoverageH(
  data: Uint8ClampedArray,
  imgW: number,
  x0: number,
  x1: number,
  yStart: number,
  yEnd: number,
  lumaThresh = 198
): number {
  const len = x1 - x0 + 1;
  if (len <= 0) return 0;
  let hits = 0;
  for (let x = x0; x <= x1; x++) {
    let any = false;
    for (let y = yStart; y <= yEnd; y++) {
      const idx = (y * imgW + x) * 4;
      if (isNeutralDark(data[idx], data[idx + 1], data[idx + 2], data[idx + 3], lumaThresh)) {
        any = true;
        break;
      }
    }
    if (any) hits++;
  }
  return hits / len;
}

function edgeCoverageV(
  data: Uint8ClampedArray,
  imgW: number,
  xStart: number,
  xEnd: number,
  y0: number,
  y1: number,
  lumaThresh = 198
): number {
  const len = y1 - y0 + 1;
  if (len <= 0) return 0;
  let hits = 0;
  for (let y = y0; y <= y1; y++) {
    let any = false;
    for (let x = xStart; x <= xEnd; x++) {
      const idx = (y * imgW + x) * 4;
      if (isNeutralDark(data[idx], data[idx + 1], data[idx + 2], data[idx + 3], lumaThresh)) {
        any = true;
        break;
      }
    }
    if (any) hits++;
  }
  return hits / len;
}

/**
 * Verifies the space strictly between an outer rectangle and an inner candidate rectangle
 * is empty white paper (>= 97% pure white). This guarantees a double-border snap can NEVER
 * accidentally cut off "Government of India", "1947", "Issue Date", or "Download Date"!
 */
function isRingMostlyWhite(
  data: Uint8ClampedArray,
  imgW: number,
  outerL: number,
  outerR: number,
  outerT: number,
  outerB: number,
  innerL: number,
  innerR: number,
  innerT: number,
  innerB: number
): boolean {
  let samples = 0;
  let ink = 0;
  const check = (x: number, y: number) => {
    const idx = (y * imgW + x) * 4;
    samples++;
    if (isAnyInk(data[idx], data[idx + 1], data[idx + 2], data[idx + 3], 235)) ink++;
  };
  const stepX = Math.max(1, Math.floor((outerR - outerL) / 140));
  const stepY = Math.max(1, Math.floor((outerB - outerT) / 100));

  for (let y = outerT; y < innerT; y += stepY) {
    for (let x = outerL; x <= outerR; x += stepX) check(x, y);
  }
  for (let y = innerB + 1; y <= outerB; y += stepY) {
    for (let x = outerL; x <= outerR; x += stepX) check(x, y);
  }
  for (let y = innerT; y <= innerB; y += stepY) {
    for (let x = outerL; x < innerL; x += stepX) check(x, y);
    for (let x = innerR + 1; x <= outerR; x += stepX) check(x, y);
  }
  return samples === 0 ? false : ink / samples < 0.03;
}

function readRegionImageData(
  src: HTMLCanvasElement,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): { data: Uint8ClampedArray; w: number; h: number; ox: number; oy: number } | null {
  const ox = Math.max(0, Math.min(src.width - 1, Math.round(x0)));
  const oy = Math.max(0, Math.min(src.height - 1, Math.round(y0)));
  const w = Math.max(1, Math.min(src.width - ox, Math.round(x1 - ox)));
  const h = Math.max(1, Math.min(src.height - oy, Math.round(y1 - oy)));
  const ctx = src.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const img = ctx.getImageData(ox, oy, w, h);
  return { data: img.data, w, h, ox, oy };
}

/**
 * Strips any isolated tiny footer text below a large horizontal white gap (bottom > 68%)
 * and any tiny isolated scissor glyph in the far left margin before a clean white gap.
 */
function isolateMainCardSpan(inkFrac: Float32Array, minGapPct: number, maxEdgeFrac: number, thresh: number): {
  start: number;
  end: number;
} {
  const n = inkFrac.length;
  let s = 0;
  let e = n - 1;
  while (s < n * 0.45 && inkFrac[s] < thresh) s++;
  while (e > n * 0.45 && inkFrac[e] < thresh) e--;
  if (e <= s) return { start: 0, end: n - 1 };

  const minGap = Math.max(6, Math.round(n * minGapPct));

  // If there's a tiny isolated block at the very start (like a ✂ icon) followed by a big white gap, skip it
  let cur = s;
  while (cur < s + n * maxEdgeFrac) {
    if (inkFrac[cur] < thresh) {
      let gapEnd = cur;
      while (gapEnd < e && inkFrac[gapEnd] < thresh) gapEnd++;
      if (gapEnd - cur >= minGap && gapEnd - s < n * 0.22) {
        s = gapEnd;
        cur = gapEnd;
        continue;
      }
      cur = gapEnd;
    } else {
      cur++;
    }
  }

  // If there's a tiny isolated footer line at the very bottom separated by a big white gap, skip it
  cur = e;
  while (cur > e - n * maxEdgeFrac) {
    if (inkFrac[cur] < thresh) {
      let gapStart = cur;
      while (gapStart > s && inkFrac[gapStart] < thresh) gapStart--;
      if (cur - gapStart >= minGap && e - gapStart < n * 0.20) {
        e = gapStart;
        cur = gapStart;
        continue;
      }
      cur = gapStart;
    } else {
      cur--;
    }
  }

  return { start: Math.max(0, s), end: Math.min(n - 1, e) };
}

/**
 * Finds the exact inner card box of a single card half — ZERO missing details guarantee:
 *   1. Searches for a VERIFIED 4-sided closed solid black rectangular border (>= 80% edge coverage
 *      on all 4 actual corner-to-corner segments) and ALWAYS picks the OUTERMOST closed box.
 *   2. Only steps inward on a true double-border when the ring between them is >= 97% pure white.
 *   3. NEVER runs dashed scissor-line stripping inside a card half (so "1947", "Government of India",
 *      "Issue Date", and "Download Date" text can NEVER be cut off!).
 *   4. Ultra-conservative ink-tight fallback (0.004 threshold + 0.6% safety breathing margin)
 *      preserves every single outer letter, number, logo, and line.
 */
function findExactCardBox(
  canvas: HTMLCanvasElement,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): DetectedBox {
  const region = readRegionImageData(canvas, x0, y0, x1, y1);
  if (!region) {
    return { rect: { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) }, accuracy: 'trimmed' };
  }

  const { data, w: rw, h: rh, ox, oy } = region;
  const prof = computeLineProfiles(data, rw, 0, 0, rw, rh, 196);

  // Step 1: Collect candidate solid border lines (outer edges only)
  const hSolidAll = findSolidLines(prof.rows, 0.44, 0.48);
  const topH = hSolidAll.filter((g) => g.center < rh * 0.44);
  const botH = hSolidAll.filter((g) => g.center > rh * 0.48);

  const vSolidAll = findSolidLines(prof.cols, 0.36, 0.40);
  const leftV = vSolidAll.filter((g) => g.center < rw * 0.36);
  const rightV = vSolidAll.filter((g) => g.center > rw * 0.64);

  const verifyClosedRect = (l: LineGroup, r: LineGroup, t: LineGroup, b: LineGroup): boolean => {
    const bw = r.start - l.end;
    const bh = b.start - t.end;
    if (bw < rw * 0.38 || bh < rh * 0.32) return false;
    const ratio = bw / Math.max(1, bh);
    if (ratio < 1.24 || ratio > 1.98) return false;
    const topCov = edgeCoverageH(data, rw, l.center, r.center, t.start, t.end, 198);
    if (topCov < 0.80) return false;
    const botCov = edgeCoverageH(data, rw, l.center, r.center, b.start, b.end, 198);
    if (botCov < 0.80) return false;
    const leftCov = edgeCoverageV(data, rw, l.start, l.end, t.center, b.center, 198);
    if (leftCov < 0.80) return false;
    const rightCov = edgeCoverageV(data, rw, r.start, r.end, t.center, b.center, 198);
    if (rightCov < 0.80) return false;
    return true;
  };

  interface VerifiedRect {
    l: LineGroup;
    r: LineGroup;
    t: LineGroup;
    b: LineGroup;
    area: number;
  }

  const verified: VerifiedRect[] = [];

  for (const t of topH) {
    for (const b of botH) {
      if (b.start - t.end < rh * 0.32) continue;
      for (const l of leftV) {
        for (const r of rightV) {
          if (verifyClosedRect(l, r, t, b)) {
            verified.push({ l, r, t, b, area: (r.start - l.end) * (b.start - t.end) });
          }
        }
      }
    }
  }

  // Second pass: if tall bottom whitespace diluted initial vertical colFrac,
  // re-scan columns strictly between EVERY (top, bottom) horizontal solid line pair!
  if (verified.length === 0 && topH.length > 0 && botH.length > 0) {
    for (const t of topH) {
      for (let bi = botH.length - 1; bi >= 0; bi--) {
        const b = botH[bi];
        const subY0 = t.end;
        const subY1 = b.start;
        if (subY1 - subY0 < rh * 0.28) continue;
        const refCols = computeLineProfiles(data, rw, 0, subY0, rw, subY1, 196).cols;
        const vRef = findSolidLines(refCols, 0.72, 0.72);
        const lRef = vRef.filter((g) => g.center < rw * 0.35);
        const rRef = vRef.filter((g) => g.center > rw * 0.65);
        for (const l of lRef) {
          for (const r of rRef) {
            if (verifyClosedRect(l, r, t, b)) {
              verified.push({ l, r, t, b, area: (r.start - l.end) * (b.start - t.end) });
            }
          }
        }
      }
    }
  }

  if (verified.length > 0) {
    // ALWAYS pick the OUTERMOST verified closed border first so NO content inside is ever lost!
    verified.sort((a, b) => b.area - a.area);
    let chosen = verified[0];

    // ONLY step inward to a smaller verified closed border if the ring between outer & inner is
    // >= 97% pure white (a true empty double-border cut frame, NOT header/footer/side text!).
    for (let i = 1; i < verified.length; i++) {
      const cand = verified[i];
      if (
        cand.l.start > chosen.l.end + 2 &&
        cand.r.end < chosen.r.start - 2 &&
        cand.t.start > chosen.t.end + 2 &&
        cand.b.end < chosen.b.start - 2 &&
        cand.area >= chosen.area * 0.68 &&
        isRingMostlyWhite(
          data,
          rw,
          chosen.l.end + 1,
          chosen.r.start - 1,
          chosen.t.end + 1,
          chosen.b.start - 1,
          cand.l.start - 1,
          cand.r.end + 1,
          cand.t.start - 1,
          cand.b.end + 1
        )
      ) {
        chosen = cand;
      }
    }

    const fx = ox + chosen.l.end + 1;
    const fy = oy + chosen.t.end + 1;
    const fx2 = ox + chosen.r.start - 1;
    const fy2 = oy + chosen.b.start - 1;
    if (fx2 - fx > 24 && fy2 - fy > 18) {
      return {
        rect: { x: fx, y: fy, w: fx2 - fx, h: fy2 - fy },
        accuracy: 'border',
      };
    }
  }

  // Step 2: Safe conservative ink-tight fallback (0.004 threshold preserves micro text & dates!)
  const vSpan = isolateMainCardSpan(prof.rows.inkFrac, 0.032, 0.16, 0.004);
  const innerProf = computeLineProfiles(data, rw, 0, vSpan.start, rw, vSpan.end + 1, 240);
  const hSpan = isolateMainCardSpan(innerProf.cols.inkFrac, 0.025, 0.12, 0.004);

  const rawW = Math.max(16, hSpan.end - hSpan.start + 1);
  const rawH = Math.max(12, vSpan.end - vSpan.start + 1);
  // Add a tiny 0.5% safety margin on all 4 sides so NO outer glyph or edge dot gets shaved!
  const padX = Math.max(2, Math.round(rawW * 0.005));
  const padY = Math.max(2, Math.round(rawH * 0.005));

  const lx = Math.max(0, hSpan.start - padX);
  const ty = Math.max(0, vSpan.start - padY);
  const rx = Math.min(rw - 1, hSpan.end + padX);
  const by = Math.min(rh - 1, vSpan.end + padY);

  return {
    rect: { x: ox + lx, y: oy + ty, w: Math.max(16, rx - lx + 1), h: Math.max(12, by - ty + 1) },
    accuracy: 'trimmed',
  };
}

/**
 * Public tight-trim helper (used by IdCardCropModal Auto-Trim button).
 */
export function trimCardRegion(
  src: HTMLCanvasElement,
  x0 = 0,
  y0 = 0,
  x1 = src.width,
  y1 = src.height
): Rect {
  return findExactCardBox(src, x0, y0, x1, y1).rect;
}

function findLowestMajorGap(
  rowInkFrac: Float32Array,
  startPct: number,
  endPct: number,
  gapThresh = 0.025,
  minGapPct = 0.018
): { gapCenter: number; gapSize: number } | null {
  const h = rowInkFrac.length;
  const start = Math.floor(h * startPct);
  const end = Math.ceil(h * endPct);
  const minRun = Math.max(3, Math.floor(h * minGapPct));

  let best: { gapCenter: number; gapSize: number } | null = null;
  let runStart = -1;

  for (let y = start; y < end; y++) {
    if (rowInkFrac[y] < gapThresh) {
      if (runStart === -1) runStart = y;
    } else if (runStart !== -1) {
      const len = y - runStart;
      if (len >= minRun) best = { gapCenter: Math.round((runStart + y) / 2), gapSize: len };
      runStart = -1;
    }
  }
  if (runStart !== -1) {
    const len = end - runStart;
    if (len >= minRun) best = { gapCenter: Math.round((runStart + end) / 2), gapSize: len };
  }
  return best;
}

/**
 * Finds the exact vertical center split between Front (left) and Back (right).
 */
function findCenterVerticalSplit(
  canvas: HTMLCanvasElement,
  y0: number,
  y1: number
): { leftEnd: number; rightStart: number; sawScissor: boolean } {
  const w = canvas.width;
  const xSearch0 = Math.floor(w * 0.43);
  const xSearch1 = Math.ceil(w * 0.57);
  const region = readRegionImageData(canvas, xSearch0, y0, xSearch1, y1);
  if (!region) {
    const mid = Math.round(w / 2);
    return { leftEnd: mid, rightStart: mid, sawScissor: false };
  }

  const { data, w: rw, h: rh, ox } = region;
  const cols = computeLineProfiles(data, rw, 0, 0, rw, rh, 198).cols;

  // 1) Solid center vertical divider line(s) checked FIRST (unmistakable & never fooled by vertical micro-text!)
  const vSolid = groupProfileIndices(
    cols,
    (x) => cols.maxRun[x] / rh >= 0.45 && cols.darkFrac[x] >= 0.48 && cols.transitions[x] <= 20,
    1,
    10
  );
  if (vSolid.length > 0) {
    const centerRel = w / 2 - ox;
    const centered = vSolid.filter((g) => Math.abs(g.center - centerRel) < w * 0.035);
    if (centered.length === 1) {
      const g = centered[0];
      // Keep shared solid divider inside BOTH halves so each half detects all 4 solid borders!
      return {
        leftEnd: Math.min(w, ox + g.end + 2),
        rightStart: Math.max(0, ox + g.start - 2),
        sawScissor: false,
      };
    }
    if (centered.length >= 2) {
      const sorted = [...centered].sort((a, b) => a.center - b.center);
      // Odd count (e.g. 3: Front inner edge, shared center divider, Back inner edge): keep middle divider in both halves!
      if (sorted.length % 2 === 1) {
        const g = sorted[Math.floor(sorted.length / 2)];
        return {
          leftEnd: Math.min(w, ox + g.end + 2),
          rightStart: Math.max(0, ox + g.start - 2),
          sawScissor: false,
        };
      }
      const mid = Math.round((sorted[0].end + sorted[sorted.length - 1].start) / 2);
      return { leftEnd: ox + mid, rightStart: ox + mid, sawScissor: false };
    }
  }

  // 2) Vertical dashed scissor line right down the middle (MUST be thin & have clean white on BOTH sides
  //    so vertical "Download Date" / "Issue Date" text near the card edge can NEVER match!)
  const vDashed = groupProfileIndices(
    cols,
    (x) => {
      const span = cols.lastDark[x] >= 0 ? (cols.lastDark[x] - cols.firstDark[x]) / rh : 0;
      return (
        span >= 0.45 &&
        cols.transitions[x] >= 12 &&
        cols.darkFrac[x] >= 0.10 &&
        cols.darkFrac[x] <= 0.80 &&
        cols.maxRun[x] / rh < 0.30
      );
    },
    1,
    6
  ).filter((g) => {
    const leftInk = avgBandInk(cols.inkFrac, g.start - 14, g.start - 2);
    const rightInk = avgBandInk(cols.inkFrac, g.end + 2, g.end + 14);
    return leftInk < 0.06 && rightInk < 0.06;
  });
  if (vDashed.length > 0) {
    const centerRel = w / 2 - ox;
    const best = vDashed.reduce((a, b) =>
      Math.abs(a.center - centerRel) <= Math.abs(b.center - centerRel) ? a : b
    );
    return {
      leftEnd: Math.max(10, ox + best.start - 1),
      rightStart: Math.min(w - 10, ox + best.end + 1),
      sawScissor: true,
    };
  }

  // 3) Quietest white gutter column (5px smoothed)
  let bestX = Math.round(rw / 2);
  let bestVal = Infinity;
  const centerRel = w / 2 - ox;
  for (let x = 2; x < rw - 2; x++) {
    let sum = 0;
    for (let dx = -2; dx <= 2; dx++) sum += cols.inkFrac[x + dx];
    const score = sum / 5 + Math.abs(x - centerRel) * 0.00018;
    if (score < bestVal) {
      bestVal = score;
      bestX = x;
    }
  }
  const splitX = ox + bestX;
  return { leftEnd: splitX, rightStart: splitX, sawScissor: false };
}

function hasMeaningfulInk(src: HTMLCanvasElement, x: number, y: number, w: number, h: number): boolean {
  if (w < 12 || h < 12) return false;
  const work = document.createElement('canvas');
  work.width = 64;
  work.height = 40;
  const ctx = work.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 64, 40);
  ctx.drawImage(src, x, y, w, h, 0, 0, 64, 40);
  const d = ctx.getImageData(0, 0, 64, 40).data;
  let ink = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235) ink++;
  }
  return ink / (64 * 40) > 0.03;
}

/**
 * Union-safe twin card alignment: expands a trimmed side ONLY to avoid missing any visible pixel,
 * NEVER shrinks a card box past visible content!
 */
function harmonizeTwinBoxes(f: DetectedBox, b: DetectedBox): { front: DetectedBox; back: DetectedBox } {
  if (f.accuracy === 'border' && b.accuracy !== 'border') {
    const top = Math.min(f.rect.y, b.rect.y);
    const bot = Math.max(f.rect.y + f.rect.h, b.rect.y + b.rect.h);
    if (bot - top <= f.rect.h * 1.12) {
      return {
        front: f,
        back: { rect: { ...b.rect, y: top, h: bot - top }, accuracy: b.accuracy },
      };
    }
  }
  if (b.accuracy === 'border' && f.accuracy !== 'border') {
    const top = Math.min(f.rect.y, b.rect.y);
    const bot = Math.max(f.rect.y + f.rect.h, b.rect.y + b.rect.h);
    if (bot - top <= b.rect.h * 1.12) {
      return {
        front: { rect: { ...f.rect, y: top, h: bot - top }, accuracy: f.accuracy },
        back: b,
      };
    }
  }
  return { front: f, back: b };
}

function combinedAccuracy(a: CutAccuracy, b: CutAccuracy): CutAccuracy {
  if (a === 'border' && b === 'border') return 'border';
  if (a === 'border' || b === 'border' || a === 'scissor' || b === 'scissor') return 'scissor';
  return 'trimmed';
}

/**
 * Renders up to the first 2 pages of a PDF file to crisp high-resolution canvases.
 */
export async function renderPdfFileToCanvases(file: File, password?: string): Promise<PdfRenderOutcome> {
  try {
    const buffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      password: password || undefined,
      cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/cmaps/`,
      cMapPacked: true,
    });

    const pdfDoc = await loadingTask.promise;
    const count = Math.min(2, pdfDoc.numPages);
    const pages: HTMLCanvasElement[] = [];

    for (let p = 1; p <= count; p++) {
      const page = await pdfDoc.getPage(p);
      const baseVp = page.getViewport({ scale: 1 });
      const targetScale = Math.max(2.2, Math.min(4.2, 2400 / Math.max(1, baseVp.width)));
      const viewport = page.getViewport({ scale: targetScale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      pages.push(canvas);
    }

    await pdfDoc.destroy();
    if (pages.length === 0) return { status: 'error', error: 'No pages found in PDF.' };
    return { status: 'ok', pages };
  } catch (err: unknown) {
    const name =
      typeof err === 'object' && err !== null && 'name' in err ? String((err as { name: unknown }).name) : '';
    const code =
      typeof err === 'object' && err !== null && 'code' in err ? Number((err as { code: unknown }).code) : 0;
    const msg = err instanceof Error ? err.message : '';
    if (name === 'PasswordException' || /password/i.test(msg)) {
      if (code === 2 || Boolean(password)) return { status: 'wrong-password' };
      return { status: 'needs-password' };
    }
    return { status: 'error', error: 'Could not read PDF file. Make sure it is a valid PDF.' };
  }
}

/**
 * Locates the exact lower cut-out card band on a UIDAI e-Aadhaar A4 portrait page.
 */
function detectEAadhaarBand(canvas: HTMLCanvasElement): {
  topY: number;
  bottomY: number;
  sawHorizontalScissor: boolean;
} {
  const w = canvas.width;
  const h = canvas.height;
  const sx0 = Math.round(w * 0.09);
  const sx1 = Math.round(w * 0.96);
  const sy0 = Math.round(h * 0.50);
  const sy1 = Math.round(h * 0.80);
  const region = readRegionImageData(canvas, sx0, sy0, sx1, sy1);

  if (region) {
    const { data, w: rw, h: rh, oy } = region;
    const rows = computeLineProfiles(data, rw, 0, 0, rw, rh, 198).rows;
    const hDashed = findPageDashedLines(rows, 0.62, 22);

    if (hDashed.length > 0) {
      let best = hDashed[0];
      let bestScore = -Infinity;
      for (const g of hDashed) {
        const absY = oy + g.center;
        const relPageY = absY / h;
        const aboveInk = avgBandInk(rows.inkFrac, g.start - 16, g.start - 3);
        const belowInk = avgBandInk(rows.inkFrac, g.end + 3, g.end + 16);
        const spanFrac = (g.maxLast - g.minFirst) / rw;

        let score = 0;
        if (g.thickness <= 5) score += 6;
        else if (g.thickness <= 7) score += 3;
        else continue; // Ignore thick rows (never a scissor cut line)

        if (aboveInk < 0.04 && belowInk < 0.04) score += 7;
        else if (aboveInk < 0.08 && belowInk < 0.08) score += 3;
        else continue;

        score += spanFrac * 4 + Math.min(4, g.peakTransitions / 40);
        if (relPageY >= 0.62 && relPageY <= 0.77) score += 3;
        else if (relPageY > 0.78) score -= 5;

        if (score > bestScore) {
          bestScore = score;
          best = g;
        }
      }

      if (bestScore > 4) {
        const topY = Math.min(h - 20, oy + best.end + 2);
        if (h - topY >= h * 0.16) {
          return { topY, bottomY: h, sawHorizontalScissor: true };
        }
      }
    }

    // Fallback: widest clean white gap separating the Aadhaar letter above from the cutout card below
    const gap = findLowestMajorGap(rows.inkFrac, 0.12, 0.88, 0.025, 0.022);
    if (gap) {
      const topY = oy + gap.gapCenter;
      if (h - topY >= h * 0.16) {
        return { topY, bottomY: h, sawHorizontalScissor: false };
      }
    }
  }

  return { topY: Math.round(h * 0.67), bottomY: h, sawHorizontalScissor: false };
}

/**
 * Smartly splits an e-Aadhaar PDF page or dual-card JPG/PNG into exact Front & Back cards
 * while keeping non-destructive padded source context so zero details can ever be lost.
 */
export async function extractFrontBackFromCanvas(
  canvas: HTMLCanvasElement,
  variant: IdCardVariant,
  forceMode?: 'e-aadhaar' | 'side-by-side' | 'stacked' | 'single'
): Promise<ExtractedCardSides> {
  const w = canvas.width;
  const h = canvas.height;
  const aspect = h / Math.max(1, w);

  // 1) Explicit forced Side-by-Side split
  if (forceMode === 'side-by-side') {
    const split = findCenterVerticalSplit(canvas, 0, h);
    const fBounds: Rect = { x: 0, y: 0, w: split.leftEnd, h };
    const bBounds: Rect = { x: split.rightStart, y: 0, w: w - split.rightStart, h };
    const rawF = findExactCardBox(canvas, fBounds.x, fBounds.y, fBounds.x + fBounds.w, fBounds.y + fBounds.h);
    const rawB = findExactCardBox(canvas, bBounds.x, bBounds.y, bBounds.x + bBounds.w, bBounds.y + bBounds.h);
    const { front: f, back: b } = harmonizeTwinBoxes(rawF, rawB);
    const acc = combinedAccuracy(f.accuracy, b.accuracy);
    const [front, back] = await Promise.all([
      encodeBoxWithSafetyContext(canvas, f.rect, fBounds, f.accuracy),
      encodeBoxWithSafetyContext(canvas, b.rect, bBounds, b.accuracy),
    ]);
    return {
      mode: 'side-by-side-split',
      front,
      back,
      accuracy: acc,
      message:
        acc === 'border'
          ? 'Exact black borders locked — Front & Back fitted cleanly with all details!'
          : 'Split side-by-side scan safely with full card details preserved!',
    };
  }

  // 2) Explicit forced Top & Bottom split
  if (forceMode === 'stacked') {
    const midY = Math.round(h / 2);
    const fBounds: Rect = { x: 0, y: 0, w, h: midY };
    const bBounds: Rect = { x: 0, y: midY, w, h: h - midY };
    const rawF = findExactCardBox(canvas, 0, 0, w, midY);
    const rawB = findExactCardBox(canvas, 0, midY, w, h);
    const acc = combinedAccuracy(rawF.accuracy, rawB.accuracy);
    const [front, back] = await Promise.all([
      encodeBoxWithSafetyContext(canvas, rawF.rect, fBounds, rawF.accuracy),
      encodeBoxWithSafetyContext(canvas, rawB.rect, bBounds, rawB.accuracy),
    ]);
    return {
      mode: 'stacked-split',
      front,
      back,
      accuracy: acc,
      message:
        acc === 'border'
          ? 'Exact black borders locked — top & bottom cards fitted with zero clipping!'
          : 'Split top & bottom scan cleanly with full details preserved!',
    };
  }

  // 3) Explicit single trim
  if (forceMode === 'single') {
    const fullBounds: Rect = { x: 0, y: 0, w, h };
    const box = findExactCardBox(canvas, 0, 0, w, h);
    const front = await encodeBoxWithSafetyContext(canvas, box.rect, fullBounds, box.accuracy);
    return {
      mode: 'single-trimmed',
      front,
      back: null,
      accuracy: box.accuracy,
      message:
        box.accuracy === 'border'
          ? 'Exact black border locked — full card fitted inside CR80 frame!'
          : 'Auto-cropped safely with full card edges preserved.',
    };
  }

  // 4) Auto-detect Side-by-Side dual card image (including screenshots with extra top/bottom padding)
  if (w / Math.max(1, h) >= 1.68) {
    const split = findCenterVerticalSplit(canvas, 0, h);
    const looksDual = w / Math.max(1, h) >= 1.98 || split.sawScissor;
    if (
      looksDual &&
      hasMeaningfulInk(canvas, 0, 0, split.leftEnd, h) &&
      hasMeaningfulInk(canvas, split.rightStart, 0, w - split.rightStart, h)
    ) {
      const fBounds: Rect = { x: 0, y: 0, w: split.leftEnd, h };
      const bBounds: Rect = { x: split.rightStart, y: 0, w: w - split.rightStart, h };
      const rawF = findExactCardBox(canvas, fBounds.x, fBounds.y, fBounds.x + fBounds.w, fBounds.y + fBounds.h);
      const rawB = findExactCardBox(canvas, bBounds.x, bBounds.y, bBounds.x + bBounds.w, bBounds.y + bBounds.h);
      const fRatio = rawF.rect.w / Math.max(1, rawF.rect.h);
      const bRatio = rawB.rect.w / Math.max(1, rawB.rect.h);
      if (
        w / Math.max(1, h) >= 1.98 ||
        (fRatio >= 1.24 && fRatio <= 1.98 && bRatio >= 1.24 && bRatio <= 1.98)
      ) {
        const { front: f, back: b } = harmonizeTwinBoxes(rawF, rawB);
        const acc = combinedAccuracy(f.accuracy, b.accuracy);
        const [front, back] = await Promise.all([
          encodeBoxWithSafetyContext(canvas, f.rect, fBounds, f.accuracy),
          encodeBoxWithSafetyContext(canvas, b.rect, bBounds, b.accuracy),
        ]);
        return {
          mode: 'side-by-side-split',
          front,
          back,
          accuracy: acc,
          message:
            acc === 'border'
              ? 'Exact black borders locked — Front & Back fitted with all details!'
              : 'Dual card scan split cleanly — all details kept inside both frames!',
        };
      }
    }
  }

  // 5) Auto-detect Official UIDAI e-Aadhaar A4 Portrait layout (or forced e-aadhaar)
  if (forceMode === 'e-aadhaar' || (aspect >= 1.12 && aspect <= 1.80)) {
    const band = detectEAadhaarBand(canvas);
    const split = findCenterVerticalSplit(canvas, band.topY, band.bottomY);
    const leftOk = hasMeaningfulInk(
      canvas,
      Math.round(w * 0.03),
      band.topY,
      Math.max(10, split.leftEnd - Math.round(w * 0.03)),
      band.bottomY - band.topY
    );
    const rightOk = hasMeaningfulInk(
      canvas,
      split.rightStart,
      band.topY,
      Math.max(10, Math.round(w * 0.97) - split.rightStart),
      band.bottomY - band.topY
    );

    if (forceMode === 'e-aadhaar' || (leftOk && rightOk)) {
      const fBounds: Rect = { x: 0, y: band.topY, w: split.leftEnd, h: band.bottomY - band.topY };
      const bBounds: Rect = {
        x: split.rightStart,
        y: band.topY,
        w: w - split.rightStart,
        h: band.bottomY - band.topY,
      };
      const rawF = findExactCardBox(canvas, fBounds.x, fBounds.y, fBounds.x + fBounds.w, fBounds.y + fBounds.h);
      const rawB = findExactCardBox(canvas, bBounds.x, bBounds.y, bBounds.x + bBounds.w, bBounds.y + bBounds.h);
      const { front: f, back: b } = harmonizeTwinBoxes(rawF, rawB);
      const fAspect = f.rect.w / Math.max(1, f.rect.h);
      const bAspect = b.rect.w / Math.max(1, b.rect.h);

      if (
        forceMode === 'e-aadhaar' ||
        (fAspect >= 1.18 && fAspect <= 2.1 && bAspect >= 1.18 && bAspect <= 2.1)
      ) {
        const acc: CutAccuracy =
          f.accuracy === 'border' && b.accuracy === 'border'
            ? 'border'
            : band.sawHorizontalScissor || split.sawScissor
              ? 'scissor'
              : combinedAccuracy(f.accuracy, b.accuracy);
        const [front, back] = await Promise.all([
          encodeBoxWithSafetyContext(canvas, f.rect, fBounds, acc),
          encodeBoxWithSafetyContext(canvas, b.rect, bBounds, acc),
        ]);
        return {
          mode: 'e-aadhaar-split',
          front,
          back,
          accuracy: acc,
          message:
            acc === 'border'
              ? variant === 'aadhaar'
                ? 'Exact Aadhaar black borders locked — full Front & Back fitted with zero clipping!'
                : 'Exact black borders locked — full Front & Back fitted cleanly!'
              : variant === 'aadhaar'
                ? 'e-Aadhaar Front & Back fitted safely — open Crop Edges to fine-tune if needed.'
                : 'Dual card Front & Back fitted safely into both frames!',
        };
      }
    }
  }

  // 6) Auto-detect Stacked Top & Bottom dual-card scan
  if (aspect >= 0.92 && aspect <= 1.95) {
    const midRegion = readRegionImageData(canvas, 0, Math.round(h * 0.35), w, Math.round(h * 0.65));
    if (midRegion) {
      const { data, w: rw, h: rh, oy } = midRegion;
      const rows = computeLineProfiles(data, rw, 0, 0, rw, rh, 196).rows;
      const hDashed = findPageDashedLines(rows, 0.52, 14);
      const gap = !hDashed.length ? findLowestMajorGap(rows.inkFrac, 0.08, 0.92, 0.025, 0.025) : null;
      const splitY = hDashed.length > 0 ? oy + hDashed[0].center : gap ? oy + gap.gapCenter : -1;
      if (splitY > 0) {
        const yCutTop = hDashed.length > 0 ? oy + hDashed[0].start - 2 : splitY;
        const yCutBot = hDashed.length > 0 ? oy + hDashed[0].end + 2 : splitY;
        const fBounds: Rect = { x: 0, y: 0, w, h: yCutTop };
        const bBounds: Rect = { x: 0, y: yCutBot, w, h: h - yCutBot };
        const rawF = findExactCardBox(canvas, 0, 0, w, yCutTop);
        const rawB = findExactCardBox(canvas, 0, yCutBot, w, h);
        const fAspect = rawF.rect.w / Math.max(1, rawF.rect.h);
        const bAspect = rawB.rect.w / Math.max(1, rawB.rect.h);
        if (fAspect >= 1.24 && fAspect <= 1.98 && bAspect >= 1.24 && bAspect <= 1.98) {
          const { front: f, back: b } = harmonizeTwinBoxes(rawF, rawB);
          const acc = combinedAccuracy(f.accuracy, b.accuracy);
          const [front, back] = await Promise.all([
            encodeBoxWithSafetyContext(canvas, f.rect, fBounds, f.accuracy),
            encodeBoxWithSafetyContext(canvas, b.rect, bBounds, b.accuracy),
          ]);
          return {
            mode: 'stacked-split',
            front,
            back,
            accuracy: acc,
            message: 'Stacked Front/Back scan detected — full cards fitted safely into frames!',
          };
        }
      }
    }
  }

  // 7) Fallback: Single card image — safe border/edge crop with full details preserved
  const fullBounds: Rect = { x: 0, y: 0, w, h };
  const box = findExactCardBox(canvas, 0, 0, w, h);
  const front = await encodeBoxWithSafetyContext(canvas, box.rect, fullBounds, box.accuracy);
  return {
    mode: 'single-trimmed',
    front,
    back: null,
    accuracy: box.accuracy,
    message:
      box.accuracy === 'border'
        ? 'Exact black border locked — full card fitted inside CR80 frame!'
        : 'Card auto-fitted safely with all edges preserved.',
  };
}

export function loadImageFileToCanvas(file: File): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth || 1;
        c.height = img.naturalHeight || 1;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0);
        }
        resolve(c);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image'));
    };
    img.src = url;
  });
}

export async function extractFromPdfPages(
  pages: HTMLCanvasElement[],
  variant: IdCardVariant
): Promise<ExtractedCardSides> {
  if (pages.length >= 2) {
    const fBounds: Rect = { x: 0, y: 0, w: pages[0].width, h: pages[0].height };
    const bBounds: Rect = { x: 0, y: 0, w: pages[1].width, h: pages[1].height };
    const f = findExactCardBox(pages[0], 0, 0, pages[0].width, pages[0].height);
    const b = findExactCardBox(pages[1], 0, 0, pages[1].width, pages[1].height);
    const acc = combinedAccuracy(f.accuracy, b.accuracy);
    const [front, back] = await Promise.all([
      encodeBoxWithSafetyContext(pages[0], f.rect, fBounds, f.accuracy),
      encodeBoxWithSafetyContext(pages[1], b.rect, bBounds, b.accuracy),
    ]);
    return {
      mode: 'two-page-pdf',
      front,
      back,
      accuracy: acc,
      message:
        acc === 'border'
          ? '2-page PDF detected — exact borders locked & full cards fitted!'
          : '2-page PDF detected — Page 1 placed in Front and Page 2 in Back!',
    };
  }
  return extractFrontBackFromCanvas(pages[0], variant);
}
