import type { NoiseReductionLevel, WorkerRequestMessage, WorkerResponseMessage } from '../types';

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

/**
 * Edge-preserving spatial/range bilateral approximation filter.
 * Reduces JPEG block noise & ISO grain while keeping eyes, hair, and edges crisp.
 */
function applyDenoise(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  level: NoiseReductionLevel
): Uint8ClampedArray {
  if (level === 'low') {
    // Ultra-gentle 3×3 edge-preserving filter (preserves natural texture)
    return bilateralPass(src, width, height, 1, 18, 0.35);
  }
  if (level === 'medium') {
    return bilateralPass(src, width, height, 1, 26, 0.58);
  }
  return bilateralPass(src, width, height, 2, 34, 0.72);
}

function bilateralPass(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
  sigmaRange: number,
  blend: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const invTwoSigmaR2 = 1 / (2 * sigmaRange * sigmaRange);
  const invTwoSigmaS2 = 1 / (2 * Math.max(1, radius * radius));

  // Precompute spatial weights
  const side = radius * 2 + 1;
  const spatial = new Float32Array(side * side);
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      spatial[(dy + radius) * side + (dx + radius)] = Math.exp(-(dx * dx + dy * dy) * invTwoSigmaS2);
    }
  }

  // Fast 256-entry range LUT for squared luma diff [0..255]
  const rangeLut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    rangeLut[i] = Math.exp(-(i * i) * invTwoSigmaR2);
  }

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const cIdx = (rowOff + x) * 4;
      const cR = src[cIdx];
      const cG = src[cIdx + 1];
      const cB = src[cIdx + 2];
      const cLuma = (cR * 77 + cG * 150 + cB * 29) >> 8;

      let wSum = 0;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;

      for (let dy = -radius; dy <= radius; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        const nRow = ny * width;
        const sRow = (dy + radius) * side + radius;
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const nIdx = (nRow + nx) * 4;
          const nR = src[nIdx];
          const nG = src[nIdx + 1];
          const nB = src[nIdx + 2];
          const nLuma = (nR * 77 + nG * 150 + nB * 29) >> 8;
          const diff = Math.abs(nLuma - cLuma);
          const w = spatial[sRow + dx] * rangeLut[diff];
          wSum += w;
          rSum += nR * w;
          gSum += nG * w;
          bSum += nB * w;
        }
      }

      const fR = rSum / wSum;
      const fG = gSum / wSum;
      const fB = bSum / wSum;

      out[cIdx] = clampByte(Math.round(cR + (fR - cR) * blend));
      out[cIdx + 1] = clampByte(Math.round(cG + (fG - cG) * blend));
      out[cIdx + 2] = clampByte(Math.round(cB + (fB - cB) * blend));
      out[cIdx + 3] = src[cIdx + 3];
    }
  }
  return out;
}

/**
 * Separable 3-tap/5-tap box blur for fast unsharp mask & local micro-contrast.
 */
function boxBlurLuma(src: Uint8ClampedArray, width: number, height: number, radius: number): Float32Array {
  const n = width * height;
  const luma = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    luma[i] = 0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2];
  }

  const horiz = new Float32Array(n);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      for (let kx = x0; kx <= x1; kx++) {
        sum += luma[row + kx];
        count++;
      }
      horiz[row + x] = sum / count;
    }
  }

  const out = new Float32Array(n);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      for (let ky = y0; ky <= y1; ky++) {
        sum += horiz[ky * width + x];
        count++;
      }
      out[y * width + x] = sum / count;
    }
  }
  return out;
}

/**
 * Applies controlled luminance-only unsharp sharpening (zero color fringing!),
 * gentle local clarity/detail boost, and subtle auto-tone color correction.
 */
function applyPostProcess(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  sharpening: number,
  detailEnhancement: number,
  colorCorrection: boolean
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src);
  const n = width * height;

  // 1. Subtle gray-world / percentile auto contrast & white balance correction
  if (colorCorrection) {
    let sumR = 0, sumG = 0, sumB = 0;
    const step = Math.max(1, Math.floor(n / 60000));
    const hist = new Uint32Array(256);
    let sampled = 0;
    for (let i = 0; i < n; i += step) {
      const p = i * 4;
      sumR += src[p];
      sumG += src[p + 1];
      sumB += src[p + 2];
      const l = Math.min(255, Math.max(0, Math.round(0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2])));
      hist[l]++;
      sampled++;
    }

    if (sampled > 0) {
      // Conservative 0.5% / 99.5% stretch (blended 35% to preserve natural colors)
      const lowTarget = sampled * 0.005;
      const highTarget = sampled * 0.995;
      let acc = 0;
      let pLow = 0;
      let pHigh = 255;
      for (let i = 0; i < 256; i++) {
        acc += hist[i];
        if (acc >= lowTarget) {
          pLow = i;
          break;
        }
      }
      acc = 0;
      for (let i = 255; i >= 0; i--) {
        acc += hist[i];
        if (acc >= sampled - highTarget) {
          pHigh = i;
          break;
        }
      }

      const avgR = sumR / sampled;
      const avgG = sumG / sampled;
      const avgB = sumB / sampled;
      const avgAll = (avgR + avgG + avgB) / 3;
      const wbGain = (c: number) => Math.max(0.92, Math.min(1.08, c > 8 ? 1 + (avgAll / c - 1) * 0.25 : 1));
      const gR = wbGain(avgR);
      const gG = wbGain(avgG);
      const gB = wbGain(avgB);

      const range = Math.max(80, pHigh - pLow);
      const stretchActive = pLow > 6 || pHigh < 246;
      const contrastBlend = 0.32;

      for (let i = 0; i < n; i++) {
        const p = i * 4;
        let r = out[p] * gR;
        let g = out[p + 1] * gG;
        let b = out[p + 2] * gB;

        if (stretchActive) {
          const sr = ((r - pLow) / range) * 255;
          const sg = ((g - pLow) / range) * 255;
          const sb = ((b - pLow) / range) * 255;
          r = r + (sr - r) * contrastBlend;
          g = g + (sg - g) * contrastBlend;
          b = b + (sb - b) * contrastBlend;
        }

        out[p] = clampByte(Math.round(r));
        out[p + 1] = clampByte(Math.round(g));
        out[p + 2] = clampByte(Math.round(b));
      }
    }
  }

  // 2. Luminance-only controlled unsharp mask (prevents chromatic halos)
  const sharpAmt = Math.max(0, Math.min(1.15, (sharpening / 100) * 1.15));
  if (sharpAmt > 0.01) {
    const blurred = boxBlurLuma(out, width, height, 1);
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      const origL = 0.299 * out[p] + 0.587 * out[p + 1] + 0.114 * out[p + 2];
      const delta = origL - blurred[i];
      // Coring threshold prevents boosting flat-area sensor noise
      if (Math.abs(delta) < 2.2) continue;
      const push = Math.max(-28, Math.min(28, delta * sharpAmt));
      out[p] = clampByte(Math.round(out[p] + push));
      out[p + 1] = clampByte(Math.round(out[p + 1] + push));
      out[p + 2] = clampByte(Math.round(out[p + 2] + push));
    }
  }

  // 3. Local clarity / medium-radius micro-contrast detail enhancement
  const detailAmt = Math.max(0, Math.min(0.6, (detailEnhancement / 100) * 0.55));
  if (detailAmt > 0.01) {
    const blurredWide = boxBlurLuma(out, width, height, 3);
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      const origL = 0.299 * out[p] + 0.587 * out[p + 1] + 0.114 * out[p + 2];
      const delta = origL - blurredWide[i];
      const push = Math.max(-22, Math.min(22, delta * detailAmt));
      out[p] = clampByte(Math.round(out[p] + push));
      out[p + 1] = clampByte(Math.round(out[p + 1] + push));
      out[p + 2] = clampByte(Math.round(out[p + 2] + push));
    }
  }

  return out;
}

self.onmessage = (event: MessageEvent<WorkerRequestMessage>) => {
  const { id, type, width, height, pixels, options } = event.data;

  try {
    if (type === 'denoise') {
      const level = options?.noiseReduction ?? 'medium';
      const result = applyDenoise(pixels, width, height, level);
      const msg: WorkerResponseMessage = { id, ok: true, pixels: result };
      (self as unknown as Worker).postMessage(msg, [result.buffer]);
      return;
    }

    if (type === 'postprocess') {
      const result = applyPostProcess(
        pixels,
        width,
        height,
        options?.sharpening ?? 25,
        options?.detailEnhancement ?? 35,
        options?.colorCorrection ?? true
      );
      const msg: WorkerResponseMessage = { id, ok: true, pixels: result };
      (self as unknown as Worker).postMessage(msg, [result.buffer]);
      return;
    }

    const msg: WorkerResponseMessage = { id, ok: false, error: `Unknown worker task: ${type}` };
    (self as unknown as Worker).postMessage(msg);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Worker processing error.';
    const msg: WorkerResponseMessage = { id, ok: false, error: message };
    (self as unknown as Worker).postMessage(msg);
  }
};
