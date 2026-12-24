import type { DetectedFace, FitMode, NoiseReductionLevel, QualityMetrics } from '../types';
import { throwIfAborted, yieldToMain } from './memoryManager';

/**
 * Standard FFHQ 512×512 5-point landmark template (rightEye, leftEye, nose, rightMouth, leftMouth).
 */
export const FFHQ_TEMPLATE_512: ReadonlyArray<{ x: number; y: number }> = [
  { x: 192.98138, y: 239.94708 },
  { x: 318.90277, y: 240.1936 },
  { x: 256.63416, y: 314.01935 },
  { x: 201.26117, y: 371.41043 },
  { x: 313.08905, y: 371.15118 },
];

export interface SimilarityTransform {
  a: number; // scale * cos(theta)
  b: number; // scale * sin(theta)
  tx: number;
  ty: number;
}

/**
 * Computes closed-form 2D similarity transform (Umeyama) mapping src -> dst.
 * dst.x = a * src.x - b * src.y + tx
 * dst.y = b * src.x + a * src.y + ty
 */
export function estimateSimilarityTransform(
  src: ReadonlyArray<{ x: number; y: number }>,
  dst: ReadonlyArray<{ x: number; y: number }>
): SimilarityTransform {
  const n = Math.min(src.length, dst.length);
  let sx = 0, sy = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    sx += src[i].x;
    sy += src[i].y;
    dx += dst[i].x;
    dy += dst[i].y;
  }
  sx /= n;
  sy /= n;
  dx /= n;
  dy /= n;

  let denom = 0;
  let numA = 0;
  let numB = 0;
  for (let i = 0; i < n; i++) {
    const ux = src[i].x - sx;
    const uy = src[i].y - sy;
    const vx = dst[i].x - dx;
    const vy = dst[i].y - dy;
    denom += ux * ux + uy * uy;
    numA += ux * vx + uy * vy;
    numB += ux * vy - uy * vx;
  }

  if (denom < 1e-6) {
    return { a: 1, b: 0, tx: dx - sx, ty: dy - sy };
  }

  const a = numA / denom;
  const b = numB / denom;
  const tx = dx - (a * sx - b * sy);
  const ty = dy - (b * sx + a * sy);
  return { a, b, tx, ty };
}

export function invertSimilarityTransform(t: SimilarityTransform): SimilarityTransform {
  const det = t.a * t.a + t.b * t.b;
  if (det < 1e-10) {
    return { a: 1, b: 0, tx: -t.tx, ty: -t.ty };
  }
  const a = t.a / det;
  const b = -t.b / det;
  const tx = -(a * t.tx - b * t.ty);
  const ty = -(b * t.tx + a * t.ty);
  return { a, b, tx, ty };
}

/**
 * Computes measurable sharpness (Laplacian variance), noise estimate, and brightness.
 */
export function analyzeImageQuality(source: HTMLCanvasElement): QualityMetrics {
  const maxSide = 320;
  const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
  const w = Math.max(16, Math.round(source.width * scale));
  const h = Math.max(16, Math.round(source.height * scale));
  const probe = document.createElement('canvas');
  probe.width = w;
  probe.height = h;
  const ctx = probe.getContext('2d');
  if (!ctx) {
    return {
      sharpnessScore: 50,
      noiseEstimate: 20,
      meanBrightness: 128,
      isLowRes: source.width < 1000 || source.height < 1000,
      isBlurry: false,
      isNoisy: false,
    };
  }
  ctx.drawImage(source, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const gray = new Float32Array(w * h);
  let brightnessSum = 0;
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    const lum = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    gray[i] = lum;
    brightnessSum += lum;
  }
  const meanBrightness = brightnessSum / (w * h);

  let lapSum = 0;
  let lapSq = 0;
  let noiseSum = 0;
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      const lap =
        gray[i - w] + gray[i + w] + gray[i - 1] + gray[i + 1] - 4 * gray[i];
      lapSum += lap;
      lapSq += lap * lap;
      // Immerkaer fast noise kernel estimate
      const nVal = Math.abs(
        gray[i - w - 1] - 2 * gray[i - w] + gray[i - w + 1] -
        2 * gray[i - 1] + 4 * gray[i] - 2 * gray[i + 1] +
        gray[i + w - 1] - 2 * gray[i + w] + gray[i + w + 1]
      );
      noiseSum += nVal;
      count++;
    }
  }

  const lapMean = count > 0 ? lapSum / count : 0;
  const lapVar = count > 0 ? Math.max(0, lapSq / count - lapMean * lapMean) : 0;
  const sharpnessScore = Math.min(100, Math.round(Math.sqrt(lapVar) * 2.2));
  const noiseSigma = count > 0 ? (noiseSum / count) * (Math.sqrt(Math.PI / 2) / 6) : 0;
  const noiseEstimate = Math.min(100, Math.round(noiseSigma * 8));

  probe.width = 0;
  probe.height = 0;

  return {
    sharpnessScore,
    noiseEstimate,
    meanBrightness: Math.round(meanBrightness),
    isLowRes: source.width < 1200 || source.height < 1200,
    isBlurry: sharpnessScore < 32,
    isNoisy: noiseEstimate > 28,
  };
}

/**
 * Multi-step high quality canvas resize (avoids aliasing when downscaling strongly).
 */
export function resizeCanvasHighQuality(
  src: HTMLCanvasElement,
  targetW: number,
  targetH: number
): HTMLCanvasElement {
  const dstW = Math.max(1, Math.round(targetW));
  const dstH = Math.max(1, Math.round(targetH));

  if (src.width === dstW && src.height === dstH) {
    const copy = document.createElement('canvas');
    copy.width = dstW;
    copy.height = dstH;
    copy.getContext('2d')?.drawImage(src, 0, 0);
    return copy;
  }

  let cur: HTMLCanvasElement = src;
  let ownsCur = false;

  while (cur.width * 0.5 > dstW && cur.height * 0.5 > dstH) {
    const nextW = Math.max(dstW, Math.round(cur.width * 0.5));
    const nextH = Math.max(dstH, Math.round(cur.height * 0.5));
    const step = document.createElement('canvas');
    step.width = nextW;
    step.height = nextH;
    const sCtx = step.getContext('2d');
    if (!sCtx) break;
    sCtx.imageSmoothingEnabled = true;
    sCtx.imageSmoothingQuality = 'high';
    sCtx.drawImage(cur, 0, 0, nextW, nextH);
    if (ownsCur) {
      cur.width = 0;
      cur.height = 0;
    }
    cur = step;
    ownsCur = true;
  }

  const out = document.createElement('canvas');
  out.width = dstW;
  out.height = dstH;
  const oCtx = out.getContext('2d');
  if (oCtx) {
    oCtx.imageSmoothingEnabled = true;
    oCtx.imageSmoothingQuality = 'high';
    oCtx.drawImage(cur, 0, 0, dstW, dstH);
  }
  if (ownsCur) {
    cur.width = 0;
    cur.height = 0;
  }
  return out;
}

/**
 * Fast async edge-preserving bilateral-like denoising with a precomputed Gaussian LUT
 * and periodic main-thread yields so mobile and desktop never freeze.
 */
export async function applyEdgePreservingDenoiseAsync(
  canvas: HTMLCanvasElement,
  level: NoiseReductionLevel,
  signal?: AbortSignal
): Promise<void> {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const img = ctx.getImageData(0, 0, w, h);
  const src = img.data;
  const out = new Uint8ClampedArray(src.length);

  const rangeSigma = level === 'high' ? 32 : level === 'medium' ? 21 : 12;
  const blend = level === 'high' ? 0.62 : level === 'medium' ? 0.44 : 0.25;
  const inv2SigmaSq = 1 / (2 * rangeSigma * rangeSigma);
  const offsets = level === 'high' ? [-2, -1, 0, 1, 2] : [-1, 0, 1];
  const chunkRows = level === 'high' ? 24 : 48;

  const LUT_MAX = 1024;
  const expLut = new Float32Array(LUT_MAX + 1);
  const lutStep = (255 * 255) / LUT_MAX;
  for (let i = 0; i <= LUT_MAX; i++) {
    expLut[i] = Math.exp(-(i * lutStep) * inv2SigmaSq);
  }
  const invLutStep = 1 / lutStep;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const cr = src[idx];
      const cg = src[idx + 1];
      const cb = src[idx + 2];

      let wr = 0, wg = 0, wb = 0, wSum = 0;
      for (let dy = 0; dy < offsets.length; dy++) {
        const ny = Math.min(h - 1, Math.max(0, y + offsets[dy]));
        const row = ny * w;
        for (let dx = 0; dx < offsets.length; dx++) {
          const nx = Math.min(w - 1, Math.max(0, x + offsets[dx]));
          const nIdx = (row + nx) * 4;
          const dr = src[nIdx] - cr;
          const dg = src[nIdx + 1] - cg;
          const db = src[nIdx + 2] - cb;
          const distSq = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
          const lutIdx = Math.min(LUT_MAX, Math.round(distSq * invLutStep));
          const weight = expLut[lutIdx];
          wr += src[nIdx] * weight;
          wg += src[nIdx + 1] * weight;
          wb += src[nIdx + 2] * weight;
          wSum += weight;
        }
      }

      const nr = wr / wSum;
      const ng = wg / wSum;
      const nb = wb / wSum;
      out[idx] = cr + (nr - cr) * blend;
      out[idx + 1] = cg + (ng - cg) * blend;
      out[idx + 2] = cb + (nb - cb) * blend;
      out[idx + 3] = src[idx + 3];
    }

    if ((y + 1) % chunkRows === 0) {
      throwIfAborted(signal);
      await yieldToMain();
    }
  }

  img.data.set(out);
  ctx.putImageData(img, 0, 0);
}

/**
 * Async controlled sharpening + natural micro-contrast detail enhancement + gentle auto-colour balance.
 * Yields periodically across rows so high-resolution exports (2440×2578+) never freeze the UI.
 */
export async function applyPostEnhancementsAsync(
  canvas: HTMLCanvasElement,
  options: {
    sharpening: number; // 0-100
    detailEnhancement: number; // 0-100
    colorCorrection: boolean;
  },
  signal?: AbortSignal
): Promise<void> {
  const { sharpening, detailEnhancement, colorCorrection } = options;
  if (sharpening <= 0 && detailEnhancement <= 0 && !colorCorrection) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const img = ctx.getImageData(0, 0, w, h);
  const src = img.data;
  const len = src.length;

  let rLow = 0, gLow = 0, bLow = 0;
  let rScale = 1, gScale = 1, bScale = 1;
  if (colorCorrection) {
    const rHist = new Uint32Array(256);
    const gHist = new Uint32Array(256);
    const bHist = new Uint32Array(256);
    const stride = Math.max(1, Math.floor((w * h) / 60000));
    let total = 0;
    for (let p = 0; p < len; p += 4 * stride) {
      rHist[src[p]]++;
      gHist[src[p + 1]]++;
      bHist[src[p + 2]]++;
      total++;
    }
    const pctLow = total * 0.008;
    const pctHigh = total * 0.992;
    const findBounds = (hist: Uint32Array): [number, number] => {
      let acc = 0, lo = 0, hi = 255;
      for (let i = 0; i < 256; i++) {
        acc += hist[i];
        if (acc >= pctLow) { lo = i; break; }
      }
      acc = 0;
      for (let i = 0; i < 256; i++) {
        acc += hist[i];
        if (acc >= pctHigh) { hi = i; break; }
      }
      return [lo, Math.max(lo + 40, hi)];
    };
    const [rl, rh] = findBounds(rHist);
    const [gl, gh] = findBounds(gHist);
    const [bl, bh] = findBounds(bHist);
    rLow = rl * 0.45;
    gLow = gl * 0.45;
    bLow = bl * 0.45;
    rScale = Math.min(1.22, Math.max(0.92, 1 + (255 / (rh - rl) - 1) * 0.42));
    gScale = Math.min(1.22, Math.max(0.92, 1 + (255 / (gh - gl) - 1) * 0.42));
    bScale = Math.min(1.22, Math.max(0.92, 1 + (255 / (bh - bl) - 1) * 0.42));
  }

  const sharpAmt = (sharpening / 100) * 0.72;
  const detailAmt = (detailEnhancement / 100) * 0.28;

  if (sharpAmt > 0 || detailAmt > 0) {
    const copy = new Uint8ClampedArray(src);
    const totalAmt = sharpAmt + detailAmt;
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = (row + x) * 4;
        const up = i - w * 4;
        const dn = i + w * 4;
        const lt = i - 4;
        const rt = i + 4;

        for (let c = 0; c < 3; c++) {
          const orig = copy[i + c];
          const avg = (copy[up + c] + copy[dn + c] + copy[lt + c] + copy[rt + c]) * 0.25;
          let diff = orig - avg;
          if (Math.abs(diff) > 26) {
            diff = Math.sign(diff) * (26 + (Math.abs(diff) - 26) * 0.22);
          }
          const gate = Math.abs(diff) < 2.2 ? 0 : 1;
          let val = orig + diff * totalAmt * gate;
          if (colorCorrection) {
            const lo = c === 0 ? rLow : c === 1 ? gLow : bLow;
            const sc = c === 0 ? rScale : c === 1 ? gScale : bScale;
            val = (val - lo) * sc;
          }
          src[i + c] = val < 0 ? 0 : val > 255 ? 255 : val;
        }
      }
      if (y % 128 === 0) {
        throwIfAborted(signal);
        await yieldToMain();
      }
    }
  } else if (colorCorrection) {
    const chunk = 262144 * 4;
    for (let p = 0; p < len; p += 4) {
      const r = (src[p] - rLow) * rScale;
      const g = (src[p + 1] - gLow) * gScale;
      const b = (src[p + 2] - bLow) * bScale;
      src[p] = r < 0 ? 0 : r > 255 ? 255 : r;
      src[p + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      src[p + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      if (p > 0 && p % chunk === 0) {
        throwIfAborted(signal);
        await yieldToMain();
      }
    }
  }

  ctx.putImageData(img, 0, 0);
}

/**
 * Computes exact draw rectangle on the target canvas (e.g. 2440×2578) for Fit / Fill / Smart Crop.
 * Never distorts aspect ratio or facial proportions.
 */
export function computeFitDrawRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  fitMode: FitMode,
  faces: DetectedFace[]
): {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  needsPadding: boolean;
} {
  const srcRatio = srcW / srcH;
  const dstRatio = dstW / dstH;

  if (fitMode === 'fit') {
    let dw = dstW;
    let dh = dstH;
    if (srcRatio > dstRatio) {
      dh = Math.round(dstW / srcRatio);
    } else {
      dw = Math.round(dstH * srcRatio);
    }
    const dx = Math.round((dstW - dw) / 2);
    const dy = Math.round((dstH - dh) / 2);
    return {
      sx: 0,
      sy: 0,
      sw: srcW,
      sh: srcH,
      dx,
      dy,
      dw,
      dh,
      needsPadding: dx > 0 || dy > 0,
    };
  }

  // Fill or Smart Crop: crop excess without stretching
  let sw = srcW;
  let sh = srcH;
  if (srcRatio > dstRatio) {
    sw = srcH * dstRatio;
  } else {
    sh = srcW / dstRatio;
  }

  let centerX = srcW * 0.5;
  let centerY = srcH * 0.5;

  if (fitMode === 'smart-crop' && faces.length > 0) {
    // Union of all detected faces with generous headroom & shoulders bias
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const f of faces) {
      minX = Math.min(minX, f.x);
      minY = Math.min(minY, f.y);
      maxX = Math.max(maxX, f.x + f.width);
      maxY = Math.max(maxY, f.y + f.height);
    }
    const faceBoxH = maxY - minY;
    centerX = (minX + maxX) * 0.5;
    // Place face center roughly at ~36% from top so head & shoulders fit nicely
    const desiredCenterY = minY + faceBoxH * 0.45 + sh * 0.14;
    centerY = desiredCenterY;
    // Guarantee head top is never cropped off when room exists
    const headTop = Math.max(0, minY - faceBoxH * 0.38);
    if (centerY - sh * 0.5 > headTop) {
      centerY = headTop + sh * 0.5;
    }
  } else if (fitMode === 'fill') {
    // Slight upper bias for portraits
    centerY = srcH * 0.45;
  }

  const sx = Math.max(0, Math.min(srcW - sw, centerX - sw * 0.5));
  const sy = Math.max(0, Math.min(srcH - sh, centerY - sh * 0.5));

  return {
    sx: Math.round(sx),
    sy: Math.round(sy),
    sw: Math.round(sw),
    sh: Math.round(sh),
    dx: 0,
    dy: 0,
    dw: dstW,
    dh: dstH,
    needsPadding: false,
  };
}

/**
 * Renders an exact target resolution canvas (default 2440×2578) with Fit/Fill/Smart Crop.
 * For Fit mode, fills padding with a softly blurred stretched background matching the photo edges.
 */
export function renderExactResolutionCanvas(
  source: HTMLCanvasElement,
  targetW: number,
  targetH: number,
  fitMode: FitMode,
  faces: DetectedFace[]
): HTMLCanvasElement {
  const dstW = Math.max(1, Math.round(targetW));
  const dstH = Math.max(1, Math.round(targetH));
  const rect = computeFitDrawRect(source.width, source.height, dstW, dstH, fitMode, faces);

  const out = document.createElement('canvas');
  out.width = dstW;
  out.height = dstH;
  const ctx = out.getContext('2d');
  if (!ctx) return out;

  if (rect.needsPadding) {
    // Cross-browser blurred background fill using multi-step downscaling (no ctx.filter
    // which can render blank/black on iOS Safari and mobile WebViews)
    ctx.save();
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, dstW, dstH);
    const tiny = document.createElement('canvas');
    tiny.width = 16;
    tiny.height = 16;
    const tCtx = tiny.getContext('2d');
    const mid = document.createElement('canvas');
    mid.width = 48;
    mid.height = 48;
    const mCtx = mid.getContext('2d');
    if (tCtx && mCtx) {
      tCtx.imageSmoothingEnabled = true;
      tCtx.drawImage(source, 0, 0, 16, 16);
      mCtx.imageSmoothingEnabled = true;
      mCtx.drawImage(tiny, 0, 0, 48, 48);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(mid, -20, -20, dstW + 40, dstH + 40);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.fillRect(0, 0, dstW, dstH);
    }
    tiny.width = 0;
    tiny.height = 0;
    mid.width = 0;
    mid.height = 0;
    ctx.restore();
  }

  // Multi-step crop & resize for crispest possible output at 2440×2578
  const cropped = document.createElement('canvas');
  cropped.width = Math.max(1, rect.sw);
  cropped.height = Math.max(1, rect.sh);
  const cCtx = cropped.getContext('2d');
  if (cCtx) {
    cCtx.imageSmoothingEnabled = true;
    cCtx.imageSmoothingQuality = 'high';
    cCtx.drawImage(source, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, cropped.width, cropped.height);
  }
  const scaled = resizeCanvasHighQuality(cropped, rect.dw, rect.dh);
  cropped.width = 0;
  cropped.height = 0;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(scaled, rect.dx, rect.dy);
  scaled.width = 0;
  scaled.height = 0;

  return out;
}

/**
 * Matches colour mean & std (RGB) of restored face patch to original aligned face patch
 * to preserve original skin tone, lighting, and identity naturally.
 */
export function matchFaceColorTone(
  restored: Uint8ClampedArray,
  reference: Uint8ClampedArray,
  size: number
): void {
  const cx = size * 0.5;
  const cy = size * 0.5;
  const rx = size * 0.34;
  const ry = size * 0.42;

  let refR = 0, refG = 0, refB = 0;
  let resR = 0, resG = 0, resB = 0;
  let refR2 = 0, refG2 = 0, refB2 = 0;
  let resR2 = 0, resG2 = 0, resB2 = 0;
  let count = 0;

  for (let y = 0; y < size; y += 2) {
    const dy = (y - cy) / ry;
    for (let x = 0; x < size; x += 2) {
      const dx = (x - cx) / rx;
      if (dx * dx + dy * dy > 1) continue;
      const i = (y * size + x) * 4;
      const rr = reference[i], rg = reference[i + 1], rb = reference[i + 2];
      const sr = restored[i], sg = restored[i + 1], sb = restored[i + 2];
      refR += rr; refG += rg; refB += rb;
      resR += sr; resG += sg; resB += sb;
      refR2 += rr * rr; refG2 += rg * rg; refB2 += rb * rb;
      resR2 += sr * sr; resG2 += sg * sg; resB2 += sb * sb;
      count++;
    }
  }
  if (count < 20) return;

  const stats = (sum: number, sq: number) => {
    const mean = sum / count;
    const std = Math.sqrt(Math.max(1, sq / count - mean * mean));
    return { mean, std };
  };
  const mRef = [stats(refR, refR2), stats(refG, refG2), stats(refB, refB2)];
  const mRes = [stats(resR, resR2), stats(resG, resG2), stats(resB, resB2)];
  const scales = mRef.map((r, c) => Math.min(1.25, Math.max(0.78, r.std / mRes[c].std)));

  for (let i = 0; i < restored.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const transferred = (restored[i + c] - mRes[c].mean) * scales[c] + mRef[c].mean;
      // 72% blend towards matched tone keeps model contrast crisp while locking skin tone
      const v = restored[i + c] * 0.28 + transferred * 0.72;
      restored[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
}

/**
 * Samples a canvas across an 8×8 grid to detect silent mobile WebGPU / canvas backing-store
 * blackouts (all pixels zero/near-black or transparent).
 */
export function isCanvasNearlyBlack(canvas: HTMLCanvasElement): boolean {
  try {
    if (canvas.width <= 0 || canvas.height <= 0) return true;
    const probe = document.createElement('canvas');
    probe.width = 16;
    probe.height = 16;
    const ctx = probe.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(canvas, 0, 0, 16, 16);
    const data = ctx.getImageData(0, 0, 16, 16).data;
    probe.width = 0;
    probe.height = 0;

    let maxChannel = 0;
    let totalLum = 0;
    let opaqueCount = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 0) opaqueCount++;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (r > maxChannel) maxChannel = r;
      if (g > maxChannel) maxChannel = g;
      if (b > maxChannel) maxChannel = b;
      totalLum += r + g + b;
    }
    if (opaqueCount === 0) return true;
    const meanLum = totalLum / (256 * 3);
    return maxChannel <= 2 && meanLum < 0.5;
  } catch {
    return false;
  }
}
