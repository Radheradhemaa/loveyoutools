export type PhotoFilterPresetId =
  | 'none'
  | 'studio-pro'
  | 'natural-glow'
  | 'warm-golden'
  | 'cool-crisp'
  | 'vivid-hdr'
  | 'cinematic'
  | 'fresh-matte'
  | 'vintage-film'
  | 'rosy-portrait'
  | 'bw-studio'
  | 'bw-noir';

export interface PhotoFilterSettings {
  presetId: PhotoFilterPresetId;
  presetIntensity: number; // 0..100
  isUltraHD: boolean;
  // Beautify
  skinSmooth: number; // 0..100
  faceGlow: number; // 0..100
  toneBalance: number; // 0..100
  // HD & Detail
  sharpness: number; // 0..100
  clarity: number; // 0..100
  // Fine Adjustments (0 = neutral)
  brightness: number; // -50..50
  contrast: number; // -50..50
  saturation: number; // -100..100
  vibrance: number; // -50..100
  warmth: number; // -50..50
  shadows: number; // -50..100
  highlights: number; // -50..50
  vignette: number; // 0..100
}

export const DEFAULT_PHOTO_FILTER_SETTINGS: PhotoFilterSettings = {
  presetId: 'none',
  presetIntensity: 100,
  isUltraHD: false,
  skinSmooth: 0,
  faceGlow: 0,
  toneBalance: 0,
  sharpness: 0,
  clarity: 0,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  vibrance: 0,
  warmth: 0,
  shadows: 0,
  highlights: 0,
  vignette: 0,
};

export interface PresetDefinition {
  id: PhotoFilterPresetId;
  name: string;
  badge?: string;
  // Color grading curve & tone parameters at 100% intensity
  exposure: number; // -30..30
  contrast: number; // -30..50
  saturation: number; // -100..60
  vibrance: number; // -20..50
  warmth: number; // -40..40
  tint: number; // -20 (green)..20 (magenta/rosy)
  shadows: number; // -30..50
  highlights: number; // -40..40
  clarity: number; // 0..40
  fade: number; // 0..35 (lifted blacks)
  bw?: boolean;
  splitHighlight?: [number, number, number];
  splitShadow?: [number, number, number];
  splitStrength?: number;
  vignette?: number;
}

export const PHOTO_FILTER_PRESETS: PresetDefinition[] = [
  {
    id: 'none',
    name: 'Original',
    exposure: 0,
    contrast: 0,
    saturation: 0,
    vibrance: 0,
    warmth: 0,
    tint: 0,
    shadows: 0,
    highlights: 0,
    clarity: 0,
    fade: 0,
  },
  {
    id: 'studio-pro',
    name: 'Studio Pro',
    badge: 'HD',
    exposure: 4,
    contrast: 12,
    saturation: 4,
    vibrance: 18,
    warmth: 4,
    tint: 2,
    shadows: 12,
    highlights: -8,
    clarity: 22,
    fade: 0,
  },
  {
    id: 'natural-glow',
    name: 'Natural Glow',
    badge: 'Portrait',
    exposure: 8,
    contrast: 6,
    saturation: 5,
    vibrance: 16,
    warmth: 8,
    tint: 5,
    shadows: 18,
    highlights: -10,
    clarity: 8,
    fade: 4,
  },
  {
    id: 'vivid-hdr',
    name: 'Vivid HDR',
    badge: 'Pop',
    exposure: 2,
    contrast: 16,
    saturation: 16,
    vibrance: 32,
    warmth: 3,
    tint: 0,
    shadows: 24,
    highlights: -18,
    clarity: 30,
    fade: 0,
  },
  {
    id: 'warm-golden',
    name: 'Golden Hour',
    exposure: 5,
    contrast: 10,
    saturation: 12,
    vibrance: 20,
    warmth: 24,
    tint: 3,
    shadows: 10,
    highlights: -6,
    clarity: 10,
    fade: 4,
    splitHighlight: [255, 224, 170],
    splitShadow: [42, 28, 18],
    splitStrength: 0.16,
  },
  {
    id: 'cool-crisp',
    name: 'Cool Crisp',
    exposure: 4,
    contrast: 12,
    saturation: 2,
    vibrance: 14,
    warmth: -18,
    tint: -2,
    shadows: 10,
    highlights: -6,
    clarity: 18,
    fade: 0,
    splitHighlight: [228, 244, 255],
    splitShadow: [16, 30, 52],
    splitStrength: 0.14,
  },
  {
    id: 'cinematic',
    name: 'Cinematic',
    exposure: 0,
    contrast: 18,
    saturation: -4,
    vibrance: 16,
    warmth: 6,
    tint: -2,
    shadows: 8,
    highlights: -12,
    clarity: 20,
    fade: 10,
    splitHighlight: [255, 212, 165],
    splitShadow: [14, 48, 64],
    splitStrength: 0.28,
    vignette: 22,
  },
  {
    id: 'rosy-portrait',
    name: 'Rosy Glow',
    exposure: 7,
    contrast: 5,
    saturation: 4,
    vibrance: 18,
    warmth: 8,
    tint: 12,
    shadows: 16,
    highlights: -8,
    clarity: 6,
    fade: 6,
    splitHighlight: [255, 232, 236],
    splitShadow: [45, 26, 34],
    splitStrength: 0.12,
  },
  {
    id: 'fresh-matte',
    name: 'Fresh Matte',
    exposure: 6,
    contrast: -4,
    saturation: -8,
    vibrance: 12,
    warmth: 4,
    tint: 2,
    shadows: 14,
    highlights: -12,
    clarity: 8,
    fade: 22,
  },
  {
    id: 'vintage-film',
    name: 'Vintage Film',
    exposure: 2,
    contrast: 10,
    saturation: -16,
    vibrance: 6,
    warmth: 22,
    tint: 4,
    shadows: 6,
    highlights: -14,
    clarity: 10,
    fade: 18,
    splitHighlight: [248, 224, 182],
    splitShadow: [38, 28, 22],
    splitStrength: 0.25,
    vignette: 26,
  },
  {
    id: 'bw-studio',
    name: 'B&W Studio',
    exposure: 4,
    contrast: 16,
    saturation: 0,
    vibrance: 0,
    warmth: 0,
    tint: 0,
    shadows: 14,
    highlights: -10,
    clarity: 24,
    fade: 2,
    bw: true,
  },
  {
    id: 'bw-noir',
    name: 'B&W Noir',
    exposure: -2,
    contrast: 36,
    saturation: 0,
    vibrance: 0,
    warmth: 0,
    tint: 0,
    shadows: -12,
    highlights: 8,
    clarity: 30,
    fade: 0,
    bw: true,
    vignette: 34,
  },
];

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : v;
}

/**
 * Smooth continuous skin-tone confidence estimator (0..1) using perceptual YCbCr + RGB rules.
 * Returns soft continuous weights so skin smoothing and glow never leave hard edges.
 */
function getSkinConfidence(r: number, g: number, b: number): number {
  if (r < 45 || g < 28 || b < 15) return 0;
  if (r <= g || r <= b) return 0;
  const rgDiff = r - g;
  if (rgDiff < 5) return 0;
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  if (maxC - minC < 10) return 0;

  // BT.601 Cb & Cr centered around 128
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

  // Typical human skin chromaticity region with soft transition margin
  const cbScore = Math.max(0, 1 - Math.max(0, Math.abs(cb - 106) - 18) / 14);
  const crScore = Math.max(0, 1 - Math.max(0, Math.abs(cr - 152) - 16) / 14);
  const diffScore = Math.min(1, (rgDiff - 5) / 14);
  return cbScore * crScore * diffScore;
}

/**
 * O(W * H) Separable Box Blur across RGB channels (independent of blur radius).
 * Used for Ultra HD Unsharp Mask and Local Clarity without browser main-thread stalls.
 */
function createBlurredLumaAndRgb(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  radius: number
): { blurR: Uint8Array; blurG: Uint8Array; blurB: Uint8Array } {
  const len = w * h;
  const tmpR = new Float32Array(len);
  const tmpG = new Float32Array(len);
  const tmpB = new Float32Array(len);
  const blurR = new Uint8Array(len);
  const blurG = new Uint8Array(len);
  const blurB = new Uint8Array(len);

  const r = Math.max(1, Math.min(24, Math.round(radius)));
  const diam = r * 2 + 1;

  // Horizontal pass
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    for (let dx = -r; dx <= r; dx++) {
      const sx = dx < 0 ? 0 : dx >= w ? w - 1 : dx;
      const p = (rowOff + sx) * 4;
      sumR += src[p];
      sumG += src[p + 1];
      sumB += src[p + 2];
    }
    for (let x = 0; x < w; x++) {
      const idx = rowOff + x;
      tmpR[idx] = sumR / diam;
      tmpG[idx] = sumG / diam;
      tmpB[idx] = sumB / diam;

      const xOut = Math.max(0, x - r);
      const xIn = Math.min(w - 1, x + r + 1);
      const pOut = (rowOff + xOut) * 4;
      const pIn = (rowOff + xIn) * 4;
      sumR += src[pIn] - src[pOut];
      sumG += src[pIn + 1] - src[pOut + 1];
      sumB += src[pIn + 2] - src[pOut + 2];
    }
  }

  // Vertical pass
  for (let x = 0; x < w; x++) {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    for (let dy = -r; dy <= r; dy++) {
      const sy = dy < 0 ? 0 : dy >= h ? h - 1 : dy;
      const idx = sy * w + x;
      sumR += tmpR[idx];
      sumG += tmpG[idx];
      sumB += tmpB[idx];
    }
    for (let y = 0; y < h; y++) {
      const idx = y * w + x;
      blurR[idx] = clampByte(Math.round(sumR / diam));
      blurG[idx] = clampByte(Math.round(sumG / diam));
      blurB[idx] = clampByte(Math.round(sumB / diam));

      const yOut = Math.max(0, y - r);
      const yIn = Math.min(h - 1, y + r + 1);
      const idxOut = yOut * w + x;
      const idxIn = yIn * w + x;
      sumR += tmpR[idxIn] - tmpR[idxOut];
      sumG += tmpG[idxIn] - tmpG[idxOut];
      sumB += tmpB[idxIn] - tmpB[idxOut];
    }
  }

  return { blurR, blurG, blurB };
}

const nextFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Resolution-independent Ultra HD Photo Filter & Beautify Pixel Engine.
 * Identical visual output on fast screen previews AND native 4K/24MP/48MP Ultra HD downloads.
 */
export async function processImageDataWithFilters(
  srcImageData: ImageData,
  settings: PhotoFilterSettings,
  options?: {
    asyncYield?: boolean;
    onProgress?: (pct: number) => void;
    signal?: { cancelled: boolean };
  }
): Promise<ImageData> {
  const { width: w, height: h, data: src } = srcImageData;
  const dstData = new Uint8ClampedArray(src.length);
  const presetDef =
    PHOTO_FILTER_PRESETS.find((p) => p.id === settings.presetId) || PHOTO_FILTER_PRESETS[0];
  const pStrength = settings.presetId === 'none' ? 0 : Math.max(0, Math.min(1, settings.presetIntensity / 100));

  // Combine user adjustments + preset grading (weighted by presetIntensity)
  const ultraContrastBoost = settings.isUltraHD ? 9 : 0;
  const ultraVibranceBoost = settings.isUltraHD ? 14 : 0;
  const ultraClarityBoost = settings.isUltraHD ? 28 : 0;
  const ultraSharpnessBoost = settings.isUltraHD ? 44 : 0;

  const totalBrightness = settings.brightness + presetDef.exposure * pStrength;
  const totalContrast = settings.contrast + presetDef.contrast * pStrength + ultraContrastBoost;
  const totalSaturation = settings.saturation + presetDef.saturation * pStrength;
  const totalVibrance = settings.vibrance + presetDef.vibrance * pStrength + ultraVibranceBoost;
  const totalWarmth = settings.warmth + presetDef.warmth * pStrength;
  const totalTint = presetDef.tint * pStrength;
  const totalShadows = settings.shadows + presetDef.shadows * pStrength;
  const totalHighlights = settings.highlights + presetDef.highlights * pStrength;
  const totalClarity = Math.min(100, settings.clarity + presetDef.clarity * pStrength + ultraClarityBoost);
  const totalSharpness = Math.min(120, settings.sharpness + ultraSharpnessBoost);
  const totalFade = presetDef.fade * pStrength;
  const totalVignette = Math.min(100, settings.vignette + (presetDef.vignette || 0) * pStrength);
  const bwStrength = presetDef.bw ? pStrength : 0;

  const skinSmooth = Math.max(0, Math.min(100, settings.skinSmooth));
  const faceGlow = Math.max(0, Math.min(100, settings.faceGlow));
  const toneBalance = Math.max(0, Math.min(100, settings.toneBalance));

  const maxDim = Math.max(w, h);
  // Resolution-proportional scaling ensures 4K/Ultra HD photos look identical to preview!
  const resScale = Math.max(1, maxDim / 950);

  // Stage 1: Multi-scale detail buffers (only computed when Clarity or Sharpness is active)
  const needsDetailPass = totalSharpness > 0 || totalClarity > 0;
  let fineBlur: { blurR: Uint8Array; blurG: Uint8Array; blurB: Uint8Array } | null = null;
  let wideBlur: { blurR: Uint8Array; blurG: Uint8Array; blurB: Uint8Array } | null = null;

  if (totalSharpness > 0) {
    const fineRadius = Math.max(1, Math.round(1.2 * resScale));
    fineBlur = createBlurredLumaAndRgb(src, w, h, fineRadius);
    if (options?.signal?.cancelled) return srcImageData;
    if (options?.asyncYield) {
      options.onProgress?.(20);
      await nextFrame();
    }
  }

  if (totalClarity > 0) {
    const wideRadius = Math.max(3, Math.round(8 * resScale));
    wideBlur = createBlurredLumaAndRgb(src, w, h, wideRadius);
    if (options?.signal?.cancelled) return srcImageData;
    if (options?.asyncYield) {
      options.onProgress?.(35);
      await nextFrame();
    }
  }

  // Precompute tone / exposure / contrast curve factors
  const expOffset = (totalBrightness / 50) * 38;
  const contrastFactor = Math.pow((100 + totalContrast) / 100, 1.35);
  const satScale = Math.max(0, 1 + totalSaturation / 100);
  const vibFactor = totalVibrance / 100;
  const warmthShiftR = totalWarmth * 0.72;
  const warmthShiftB = -totalWarmth * 0.72;
  const tintShiftG = -totalTint * 0.45;
  const shadowGain = totalShadows / 100;
  const highlightGain = totalHighlights / 100;
  const clarityAmount = (totalClarity / 100) * 0.48;
  const sharpAmount = (totalSharpness / 100) * 0.95;
  const fadeLift = (totalFade / 100) * 28;
  const vignetteStrength = totalVignette / 100;

  // Resolution-scaled bilateral stride for Beautify
  const smoothStride = Math.max(1, Math.round(1.45 * resScale));
  const needsBeautifyPass = skinSmooth > 0 || faceGlow > 0 || toneBalance > 0;
  const maxSmoothBlend = Math.max(skinSmooth, toneBalance * 0.8) / 100;
  const colorThreshold = 34 + (100 - Math.max(skinSmooth, toneBalance)) * 0.42;
  const glowFactor = faceGlow / 100;
  const toneEvenFactor = toneBalance / 100;

  const halfW = w * 0.5;
  const halfH = h * 0.5;
  const invHalfW = halfW > 0 ? 1 / halfW : 0;
  const invHalfH = halfH > 0 ? 1 / halfH : 0;

  const chunkSize = options?.asyncYield ? Math.max(64, Math.floor(450_000 / Math.max(1, w))) : h;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    const nyNorm = (y - halfH) * invHalfH;
    const nySq = nyNorm * nyNorm;

    for (let x = 0; x < w; x++) {
      const idx = rowOff + x;
      const i = idx * 4;
      const alpha = src[i + 3];

      if (alpha === 0) {
        dstData[i] = 0;
        dstData[i + 1] = 0;
        dstData[i + 2] = 0;
        dstData[i + 3] = 0;
        continue;
      }

      const r0 = src[i];
      const g0 = src[i + 1];
      const b0 = src[i + 2];

      let r = r0;
      let g = g0;
      let b = b0;

      // 1. Skin Confidence & Beautify (Edge-Preserving Bilateral Smooth + Face Glow + Tone Evenness)
      let skinConf = 0;
      let edgeActivity = 0;

      if (needsBeautifyPass || vibFactor !== 0 || needsDetailPass) {
        skinConf = getSkinConfidence(r0, g0, b0);
      }

      if (skinSmooth > 0 && skinConf > 0.05) {
        // Compute local high-frequency edge detector so eyes, eyelashes, eyebrows, lips & hair remain sharp
        const xL = x > smoothStride ? x - smoothStride : 0;
        const xR = x + smoothStride < w ? x + smoothStride : w - 1;
        const yU = y > smoothStride ? y - smoothStride : 0;
        const yD = y + smoothStride < h ? y + smoothStride : h - 1;
        const pL = (rowOff + xL) * 4;
        const pR = (rowOff + xR) * 4;
        const pU = (yU * w + x) * 4;
        const pD = (yD * w + x) * 4;

        const lumaL = src[pL] * 0.3 + src[pL + 1] * 0.59 + src[pL + 2] * 0.11;
        const lumaR = src[pR] * 0.3 + src[pR + 1] * 0.59 + src[pR + 2] * 0.11;
        const lumaU = src[pU] * 0.3 + src[pU + 1] * 0.59 + src[pU + 2] * 0.11;
        const lumaD = src[pD] * 0.3 + src[pD + 1] * 0.59 + src[pD + 2] * 0.11;
        edgeActivity = Math.min(1, (Math.abs(lumaR - lumaL) + Math.abs(lumaD - lumaU)) / 85);

        const smoothWeight = skinConf * maxSmoothBlend * (1 - edgeActivity * 0.85);
        if (smoothWeight > 0.02) {
          let sumR = r0;
          let sumG = g0;
          let sumB = b0;
          let totalW = 1.0;

          for (let dy = -2; dy <= 2; dy++) {
            const sy = y + dy * smoothStride;
            if (sy < 0 || sy >= h) continue;
            const sRow = sy * w;
            for (let dx = -2; dx <= 2; dx++) {
              if (dx === 0 && dy === 0) continue;
              const sx = x + dx * smoothStride;
              if (sx < 0 || sx >= w) continue;
              const nIdx = (sRow + sx) * 4;
              if (src[nIdx + 3] === 0) continue;

              const nr = src[nIdx];
              const ng = src[nIdx + 1];
              const nb = src[nIdx + 2];
              const dist = Math.abs(nr - r0) + Math.abs(ng - g0) + Math.abs(nb - b0);
              if (dist < colorThreshold) {
                const spatial = dy * dy + dx * dx;
                const wgt = (1 - dist / colorThreshold) / (1 + spatial * 0.25);
                sumR += nr * wgt;
                sumG += ng * wgt;
                sumB += nb * wgt;
                totalW += wgt;
              }
            }
          }

          const sR = sumR / totalW;
          const sG = sumG / totalW;
          const sB = sumB / totalW;
          r = r * (1 - smoothWeight) + sR * smoothWeight;
          g = g * (1 - smoothWeight) + sG * smoothWeight;
          b = b * (1 - smoothWeight) + sB * smoothWeight;
        }
      }

      // Face Glow & Natural Skin Tone Evenness (brightens complexion softly, preserves highlights)
      if ((glowFactor > 0 || toneEvenFactor > 0) && skinConf > 0.02) {
        if (glowFactor > 0) {
          const gLift = glowFactor * skinConf * 0.34;
          // Screen-style soft radiance boost that protects highlights from clipping
          r = r + (255 - r) * gLift * 0.52;
          g = g + (255 - g) * gLift * 0.44;
          b = b + (255 - b) * gLift * 0.34;
        }
        if (toneEvenFactor > 0) {
          // Harmonize red/green skin redness gently toward clean luminous skin balance
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const targetR = lum * 1.12 + 8;
          const targetG = lum * 0.96 + 2;
          const targetB = lum * 0.84;
          const tBlend = toneEvenFactor * skinConf * 0.35;
          r = r * (1 - tBlend) + targetR * tBlend;
          g = g * (1 - tBlend) + targetG * tBlend;
          b = b * (1 - tBlend) + targetB * tBlend;
        }
      }

      // 2. Ultra HD Edge-Aware Unsharp Mask & Local Clarity
      if (fineBlur && sharpAmount > 0) {
        const dR = r0 - fineBlur.blurR[idx];
        const dG = g0 - fineBlur.blurG[idx];
        const dB = b0 - fineBlur.blurB[idx];
        const detailMag = Math.abs(dR) + Math.abs(dG) + Math.abs(dB);
        // Noise gate: skip faint sensor noise (< 9), attenuate slightly on smooth skin areas
        if (detailMag > 9) {
          const noiseRamp = Math.min(1, (detailMag - 9) / 18);
          const skinSharpDamp = 1 - skinConf * 0.55 * (1 - edgeActivity);
          const sGain = sharpAmount * noiseRamp * skinSharpDamp;
          r += dR * sGain;
          g += dG * sGain;
          b += dB * sGain;
        }
      }

      if (wideBlur && clarityAmount > 0) {
        const lum = 0.299 * r0 + 0.587 * g0 + 0.114 * b0;
        const wideLum = 0.299 * wideBlur.blurR[idx] + 0.587 * wideBlur.blurG[idx] + 0.114 * wideBlur.blurB[idx];
        const localDiff = lum - wideLum;
        // Midtone weighted clarity boosts texture & HDR punch without clipping shadows/whites
        const normL = lum / 255;
        const midWeight = 4 * normL * (1 - normL);
        const cDelta = localDiff * clarityAmount * (0.45 + 0.55 * midWeight);
        r += cDelta;
        g += cDelta;
        b += cDelta;
      }

      // 3. Tonal Curves: Brightness, Shadows, Highlights, Contrast, Fade
      if (expOffset !== 0) {
        r += expOffset;
        g += expOffset;
        b += expOffset;
      }

      if (shadowGain !== 0 || highlightGain !== 0) {
        const lNorm = Math.max(0, Math.min(1, (0.299 * r + 0.587 * g + 0.114 * b) / 255));
        let delta = 0;
        if (shadowGain !== 0) {
          const sW = Math.pow(1 - lNorm, 1.85);
          delta += shadowGain * sW * 78;
        }
        if (highlightGain !== 0) {
          const hW = Math.pow(lNorm, 1.85);
          delta += highlightGain * hW * 68;
        }
        r += delta;
        g += delta;
        b += delta;
      }

      if (totalContrast !== 0) {
        r = (r - 128) * contrastFactor + 128;
        g = (g - 128) * contrastFactor + 128;
        b = (b - 128) * contrastFactor + 128;
      }

      if (fadeLift > 0) {
        // Gentle matte black lift affecting dark tones mostly
        r = fadeLift + r * (1 - fadeLift / 255);
        g = fadeLift + g * (1 - fadeLift / 255);
        b = fadeLift + b * (1 - fadeLift / 255);
      }

      // 4. Warmth, Tint, Skin-Safe Vibrance, Saturation & Split-Toning
      if (totalWarmth !== 0 || totalTint !== 0) {
        r += warmthShiftR;
        g += tintShiftG;
        b += warmthShiftB;
      }

      if (vibFactor !== 0 || satScale !== 1 || bwStrength > 0) {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        let chScale = satScale;

        if (vibFactor !== 0) {
          const cMax = Math.max(r, g, b);
          const cMin = Math.min(r, g, b);
          const curSat = cMax > 0 ? (cMax - cMin) / Math.max(1, cMax) : 0;
          // Boost muted colors more strongly & protect skin tones from orange shift
          const vibBoost = vibFactor * (1 - curSat * 0.75) * (1 - skinConf * 0.45);
          chScale += vibBoost;
        }

        if (chScale !== 1) {
          r = lum + (r - lum) * Math.max(0, chScale);
          g = lum + (g - lum) * Math.max(0, chScale);
          b = lum + (b - lum) * Math.max(0, chScale);
        }

        if (bwStrength > 0) {
          const bwLum = Math.max(0, Math.min(255, 0.299 * r + 0.587 * g + 0.114 * b));
          r = r * (1 - bwStrength) + bwLum * bwStrength;
          g = g * (1 - bwStrength) + bwLum * bwStrength;
          b = b * (1 - bwStrength) + bwLum * bwStrength;
        }
      }

      // Split-tone color grading (film/cinematic/golden/cool presets)
      if (presetDef.splitStrength && pStrength > 0 && presetDef.splitHighlight && presetDef.splitShadow) {
        const lNorm = Math.max(0, Math.min(1, (0.299 * r + 0.587 * g + 0.114 * b) / 255));
        const stAmt = presetDef.splitStrength * pStrength;
        const hiW = lNorm * stAmt;
        const shW = (1 - lNorm) * stAmt;
        r = r * (1 - hiW - shW * 0.35) + presetDef.splitHighlight[0] * hiW + presetDef.splitShadow[0] * shW * 0.35;
        g = g * (1 - hiW - shW * 0.35) + presetDef.splitHighlight[1] * hiW + presetDef.splitShadow[1] * shW * 0.35;
        b = b * (1 - hiW - shW * 0.35) + presetDef.splitHighlight[2] * hiW + presetDef.splitShadow[2] * shW * 0.35;
      }

      // 5. Smooth Photographic Radial Vignette
      if (vignetteStrength > 0) {
        const nxNorm = (x - halfW) * invHalfW;
        const distSq = nxNorm * nxNorm + nySq; // 0 center .. 2 corners
        const vig = Math.max(0.2, 1 - Math.max(0, distSq - 0.38) * 0.42 * vignetteStrength);
        r *= vig;
        g *= vig;
        b *= vig;
      }

      dstData[i] = clampByte(Math.round(r));
      dstData[i + 1] = clampByte(Math.round(g));
      dstData[i + 2] = clampByte(Math.round(b));
      dstData[i + 3] = alpha;
    }

    if (options?.asyncYield && y > 0 && y % chunkSize === 0) {
      if (options.signal?.cancelled) return srcImageData;
      options.onProgress?.(35 + Math.round((y / h) * 62));
      await nextFrame();
    }
  }

  options?.onProgress?.(100);
  return new ImageData(dstData, w, h);
}
