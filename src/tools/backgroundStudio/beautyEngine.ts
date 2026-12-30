export interface BeautySettings {
  skinSmooth: number; // 0..100
  brighten: number; // 0..100
  glow: number; // 0..100
  rosyTone: number; // 0..100
  warmth: number; // -50..50
  clarity: number; // 0..100
}

export const DEFAULT_BEAUTY_SETTINGS: BeautySettings = {
  skinSmooth: 0,
  brighten: 0,
  glow: 0,
  rosyTone: 0,
  warmth: 0,
  clarity: 0,
};

export const BEAUTY_PRESETS: { id: string; label: string; settings: BeautySettings }[] = [
  {
    id: 'natural',
    label: 'Natural',
    settings: { skinSmooth: 28, brighten: 14, glow: 12, rosyTone: 10, warmth: 4, clarity: 16 },
  },
  {
    id: 'clear-skin',
    label: 'Clear Skin',
    settings: { skinSmooth: 55, brighten: 18, glow: 16, rosyTone: 8, warmth: 2, clarity: 22 },
  },
  {
    id: 'studio-glow',
    label: 'Studio Glow',
    settings: { skinSmooth: 44, brighten: 28, glow: 34, rosyTone: 18, warmth: 8, clarity: 20 },
  },
  {
    id: 'reset',
    label: 'Reset',
    settings: { ...DEFAULT_BEAUTY_SETTINGS },
  },
];

export type TouchupToolId =
  | 'spot-heal'
  | 'face-clean'
  | 'dark-circle'
  | 'whiten'
  | 'sharpen'
  | 'mask-erase'
  | 'mask-restore'
  | 'pan';

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

/**
 * Smooth YCbCr skin-tone probability in [0..1].
 * Generous across light, medium, tan, and deep skin tones.
 */
export function getSkinProbability(r: number, g: number, b: number): number {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  if (y < 24 || y > 248) return 0;

  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

  // Center around broad human skin tone cluster in CbCr space
  const dCb = cb < 72 ? 72 - cb : cb > 132 ? cb - 132 : 0;
  const dCr = cr < 128 ? 128 - cr : cr > 178 ? cr - 178 : 0;

  const dist = Math.hypot(dCb / 16, dCr / 14);
  if (dist >= 1) return 0;

  // Smooth falloff
  const prob = (1 - dist) * (1 - dist);
  // Suppress very dark/shadowed neutral pixels slightly
  const yFade = y < 48 ? (y - 24) / 24 : y > 232 ? (248 - y) / 16 : 1;
  return prob * Math.max(0, Math.min(1, yFade));
}

/**
 * Natural acne / pimple / blemish spot healer.
 * Samples an outer ring of clean surrounding pixels, rejects red/dark spot outliers,
 * fills smoothly with color-matched skin tone while preserving micro grain texture.
 */
export function healBlemishSpot(
  img: ImageData,
  cx: number,
  cy: number,
  radius: number,
  strength = 0.92
): boolean {
  const { width, height, data } = img;
  const r = Math.max(3, Math.round(radius));
  const icx = Math.round(cx);
  const icy = Math.round(cy);

  if (icx + r < 0 || icy + r < 0 || icx - r >= width || icy - r >= height) return false;

  // Sample outer reference ring [1.2r .. 1.8r]
  const innerRing = r * 1.2;
  const outerRing = Math.max(innerRing + 3, r * 1.85);
  const outerInt = Math.ceil(outerRing);

  const sampleRs: number[] = [];
  const sampleGs: number[] = [];
  const sampleBs: number[] = [];
  const sampleYs: number[] = [];

  const step = outerInt > 24 ? 2 : 1;
  for (let dy = -outerInt; dy <= outerInt; dy += step) {
    const py = icy + dy;
    if (py < 0 || py >= height) continue;
    for (let dx = -outerInt; dx <= outerInt; dx += step) {
      const px = icx + dx;
      if (px < 0 || px >= width) continue;
      const dist = Math.hypot(dx, dy);
      if (dist < innerRing || dist > outerRing) continue;
      const idx = (py * width + px) * 4;
      if (data[idx + 3] < 40) continue;
      const pr = data[idx];
      const pg = data[idx + 1];
      const pb = data[idx + 2];
      sampleRs.push(pr);
      sampleGs.push(pg);
      sampleBs.push(pb);
      sampleYs.push(0.299 * pr + 0.587 * pg + 0.114 * pb);
    }
  }

  if (sampleRs.length < 6) return false;

  // Compute robust median luminance so adjacent pimples/eyebrows don't skew fill
  const sortedY = [...sampleYs].sort((a, b) => a - b);
  const medY = sortedY[Math.floor(sortedY.length * 0.55)];
  const yBand = 28;

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  let varSum = 0;

  for (let i = 0; i < sampleRs.length; i++) {
    const diff = Math.abs(sampleYs[i] - medY);
    if (diff > yBand && count >= 4) continue;
    sumR += sampleRs[i];
    sumG += sampleGs[i];
    sumB += sampleBs[i];
    varSum += diff * diff;
    count++;
  }

  if (count === 0) {
    for (let i = 0; i < sampleRs.length; i++) {
      sumR += sampleRs[i];
      sumG += sampleGs[i];
      sumB += sampleBs[i];
    }
    count = sampleRs.length;
  }

  const targetR = sumR / count;
  const targetG = sumG / count;
  const targetB = sumB / count;
  // Subtle natural skin grain derived from surrounding patch variance
  const grainAmp = Math.min(4.2, Math.sqrt(varSum / Math.max(1, count)) * 0.22);

  // Clone ring patch to sample directional texture seamlessly across the spot
  const minX = Math.max(0, icx - r);
  const maxX = Math.min(width - 1, icx + r);
  const minY = Math.max(0, icy - r);
  const maxY = Math.min(height - 1, icy + r);

  // Simple deterministic spatial noise for authentic skin pore micro-texture
  const hash = (x: number, y: number) => {
    const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return (n - Math.floor(n)) * 2 - 1;
  };

  for (let py = minY; py <= maxY; py++) {
    const dy = py - icy;
    for (let px = minX; px <= maxX; px++) {
      const dx = px - icx;
      const dist = Math.hypot(dx, dy);
      if (dist > r) continue;

      const idx = (py * width + px) * 4;
      if (data[idx + 3] < 20) continue;

      // Cosine feathered blend so edge transition is invisible
      const t = dist / r;
      const falloff = 0.5 * (1 + Math.cos(Math.PI * t));
      const blend = Math.max(0, Math.min(1, falloff * strength));

      // Blend local outer neighbor gradient (gives smooth curved lighting across cheek/forehead)
      const ang = Math.atan2(dy, dx);
      const sx = Math.min(width - 1, Math.max(0, Math.round(icx + Math.cos(ang) * (r * 1.25))));
      const sy = Math.min(height - 1, Math.max(0, Math.round(icy + Math.sin(ang) * (r * 1.25))));
      const sIdx = (sy * width + sx) * 4;
      const hasEdge = data[sIdx + 3] >= 40;

      const gradR = hasEdge ? targetR * 0.62 + data[sIdx] * 0.38 : targetR;
      const gradG = hasEdge ? targetG * 0.62 + data[sIdx + 1] * 0.38 : targetG;
      const gradB = hasEdge ? targetB * 0.62 + data[sIdx + 2] * 0.38 : targetB;

      // Preserve slight natural grain while eliminating red/dark spot
      const grain = hash(px, py) * grainAmp;

      data[idx] = clamp255(data[idx] * (1 - blend) + (gradR + grain) * blend);
      data[idx + 1] = clamp255(data[idx + 1] * (1 - blend) + (gradG + grain) * blend);
      data[idx + 2] = clamp255(data[idx + 2] * (1 - blend) + (gradB + grain) * blend);
    }
  }

  return true;
}

/**
 * Targeted edge-preserving Face Clean / Skin Smooth brush (bilateral-inspired).
 */
export function applySkinSmoothDab(
  img: ImageData,
  srcSnap: Uint8ClampedArray,
  cx: number,
  cy: number,
  radius: number,
  strength: number,
  hardness = 0.45
): boolean {
  const { width, height, data } = img;
  const r = Math.max(4, Math.round(radius));
  const icx = Math.round(cx);
  const icy = Math.round(cy);
  const minX = Math.max(0, icx - r);
  const maxX = Math.min(width - 1, icx + r);
  const minY = Math.max(0, icy - r);
  const maxY = Math.min(height - 1, icy + r);
  if (minX > maxX || minY > maxY) return false;

  const kStep = Math.max(2, Math.min(4, Math.round(r * 0.14)));
  const rangeThresh = 24 + strength * 22;
  const invRangeSq = 1 / (2 * rangeThresh * rangeThresh);

  for (let py = minY; py <= maxY; py++) {
    const dy = py - icy;
    for (let px = minX; px <= maxX; px++) {
      const dx = px - icx;
      const dist = Math.hypot(dx, dy);
      if (dist > r) continue;

      const idx = (py * width + px) * 4;
      if (srcSnap[idx + 3] < 20) continue;

      const t = dist / r;
      const edgeFalloff = t <= hardness ? 1 : (1 - t) / Math.max(0.01, 1 - hardness);
      const blend = Math.max(0, Math.min(1, edgeFalloff * edgeFalloff * strength));

      const cr = srcSnap[idx];
      const cg = srcSnap[idx + 1];
      const cb = srcSnap[idx + 2];

      let wSum = 1.0;
      let rSum = cr;
      let gSum = cg;
      let bSum = cb;

      for (let oy = -2; oy <= 2; oy++) {
        const ny = py + oy * kStep;
        if (ny < 0 || ny >= height) continue;
        for (let ox = -2; ox <= 2; ox++) {
          if (ox === 0 && oy === 0) continue;
          const nx = px + ox * kStep;
          if (nx < 0 || nx >= width) continue;
          const nIdx = (ny * width + nx) * 4;
          if (srcSnap[nIdx + 3] < 40) continue;

          const nr = srcSnap[nIdx];
          const ng = srcSnap[nIdx + 1];
          const nb = srcSnap[nIdx + 2];

          const dColorSq = (nr - cr) * (nr - cr) + (ng - cg) * (ng - cg) + (nb - cb) * (nb - cb);
          const w = Math.exp(-dColorSq * invRangeSq);
          rSum += nr * w;
          gSum += ng * w;
          bSum += nb * w;
          wSum += w;
        }
      }

      const avgR = rSum / wSum;
      const avgG = gSum / wSum;
      const avgB = bSum / wSum;

      data[idx] = clamp255(data[idx] * (1 - blend) + avgR * blend);
      data[idx + 1] = clamp255(data[idx + 1] * (1 - blend) + avgG * blend);
      data[idx + 2] = clamp255(data[idx + 2] * (1 - blend) + avgB * blend);
    }
  }
  return true;
}

/**
 * Under-eye dark circle brightener brush. Gently lifts shadows without flattening contrast.
 */
export function applyDarkCircleDab(
  img: ImageData,
  srcSnap: Uint8ClampedArray,
  cx: number,
  cy: number,
  radius: number,
  strength: number
): boolean {
  const { width, height, data } = img;
  const r = Math.max(4, Math.round(radius));
  const icx = Math.round(cx);
  const icy = Math.round(cy);
  const minX = Math.max(0, icx - r);
  const maxX = Math.min(width - 1, icx + r);
  const minY = Math.max(0, icy - r);
  const maxY = Math.min(height - 1, icy + r);
  if (minX > maxX || minY > maxY) return false;

  for (let py = minY; py <= maxY; py++) {
    const dy = py - icy;
    for (let px = minX; px <= maxX; px++) {
      const dx = px - icx;
      const dist = Math.hypot(dx, dy);
      if (dist > r) continue;
      const idx = (py * width + px) * 4;
      if (srcSnap[idx + 3] < 20) continue;

      const t = dist / r;
      const falloff = 0.5 * (1 + Math.cos(Math.PI * t));
      const amt = falloff * strength * 0.42;

      const sr = srcSnap[idx];
      const sg = srcSnap[idx + 1];
      const sb = srcSnap[idx + 2];
      // Slightly warm lift (reduces bluish/purplish hollow tint)
      const liftedR = sr + (255 - sr) * amt * 0.52;
      const liftedG = sg + (255 - sg) * amt * 0.44;
      const liftedB = sb + (255 - sb) * amt * 0.34;

      data[idx] = clamp255(Math.max(data[idx], sr + (liftedR - sr) * 0.85));
      data[idx + 1] = clamp255(Math.max(data[idx + 1], sg + (liftedG - sg) * 0.85));
      data[idx + 2] = clamp255(Math.max(data[idx + 2], sb + (liftedB - sb) * 0.85));
    }
  }
  return true;
}

/**
 * Teeth & eye-white brightening brush.
 * Desaturates yellow cast and adds crisp luminance lift.
 */
export function applyWhitenDab(
  img: ImageData,
  srcSnap: Uint8ClampedArray,
  cx: number,
  cy: number,
  radius: number,
  strength: number
): boolean {
  const { width, height, data } = img;
  const r = Math.max(3, Math.round(radius));
  const icx = Math.round(cx);
  const icy = Math.round(cy);
  const minX = Math.max(0, icx - r);
  const maxX = Math.min(width - 1, icx + r);
  const minY = Math.max(0, icy - r);
  const maxY = Math.min(height - 1, icy + r);
  if (minX > maxX || minY > maxY) return false;

  for (let py = minY; py <= maxY; py++) {
    const dy = py - icy;
    for (let px = minX; px <= maxX; px++) {
      const dx = px - icx;
      const dist = Math.hypot(dx, dy);
      if (dist > r) continue;
      const idx = (py * width + px) * 4;
      if (srcSnap[idx + 3] < 20) continue;

      const t = dist / r;
      const falloff = 0.5 * (1 + Math.cos(Math.PI * t));
      const amt = falloff * strength * 0.45;

      const sr = srcSnap[idx];
      const sg = srcSnap[idx + 1];
      const sb = srcSnap[idx + 2];
      const gray = 0.299 * sr + 0.587 * sg + 0.114 * sb;

      // Remove yellow warmth & lift brights cleanly
      const deSatR = sr * (1 - amt * 0.45) + gray * (amt * 0.45);
      const deSatG = sg * (1 - amt * 0.35) + gray * (amt * 0.35);
      const deSatB = sb * (1 - amt * 0.25) + (gray + 6) * (amt * 0.25);
      const lift = amt * 28 * (gray / 255);

      data[idx] = clamp255(Math.max(data[idx], deSatR + lift));
      data[idx + 1] = clamp255(Math.max(data[idx + 1], deSatG + lift));
      data[idx + 2] = clamp255(Math.max(data[idx + 2], deSatB + lift * 1.15));
    }
  }
  return true;
}

/**
 * Local unsharp clarity brush for eyes, eyebrows, lips, and hair strands.
 */
export function applySharpenDab(
  img: ImageData,
  srcSnap: Uint8ClampedArray,
  cx: number,
  cy: number,
  radius: number,
  strength: number
): boolean {
  const { width, height, data } = img;
  const r = Math.max(4, Math.round(radius));
  const icx = Math.round(cx);
  const icy = Math.round(cy);
  const minX = Math.max(1, icx - r);
  const maxX = Math.min(width - 2, icx + r);
  const minY = Math.max(1, icy - r);
  const maxY = Math.min(height - 2, icy + r);
  if (minX > maxX || minY > maxY) return false;

  for (let py = minY; py <= maxY; py++) {
    const dy = py - icy;
    for (let px = minX; px <= maxX; px++) {
      const dx = px - icx;
      const dist = Math.hypot(dx, dy);
      if (dist > r) continue;
      const idx = (py * width + px) * 4;
      if (srcSnap[idx + 3] < 20) continue;

      const t = dist / r;
      const falloff = 0.5 * (1 + Math.cos(Math.PI * t));
      const amt = falloff * strength * 0.72;

      const up = ((py - 1) * width + px) * 4;
      const dn = ((py + 1) * width + px) * 4;
      const lf = (py * width + (px - 1)) * 4;
      const rt = (py * width + (px + 1)) * 4;

      for (let c = 0; c < 3; c++) {
        const blur =
          (srcSnap[up + c] + srcSnap[dn + c] + srcSnap[lf + c] + srcSnap[rt + c]) * 0.25;
        const sharp = srcSnap[idx + c] + (srcSnap[idx + c] - blur) * amt;
        data[idx + c] = clamp255(sharp);
      }
    }
  }
  return true;
}

/**
 * Fast non-destructive global Beauty Face pass.
 * Applies skin-tone-weighted surface smoothing, natural brighten, soft glow,
 * subtle rosy blush tint, color warmth, and crisp clarity.
 */
export function renderBeautyFace(source: ImageData, settings: BeautySettings): ImageData {
  const { width, height, data: src } = source;
  const out = new ImageData(new Uint8ClampedArray(src), width, height);
  const dst = out.data;

  const smoothAmt = settings.skinSmooth / 100;
  const brightAmt = settings.brighten / 100;
  const glowAmt = settings.glow / 100;
  const rosyAmt = settings.rosyTone / 100;
  const warmAmt = settings.warmth / 50; // -1..1
  const clarityAmt = settings.clarity / 100;

  if (
    smoothAmt === 0 &&
    brightAmt === 0 &&
    glowAmt === 0 &&
    rosyAmt === 0 &&
    warmAmt === 0 &&
    clarityAmt === 0
  ) {
    return out;
  }

  // Optional fast skin-aware surface blur + clarity sampling
  const needSpatial = smoothAmt > 0.01 || clarityAmt > 0.01;
  const stride = Math.max(1, Math.round(Math.min(width, height) / 360));
  const rangeThresh = 22 + smoothAmt * 30;
  const invRangeSq = 1 / (2 * rangeThresh * rangeThresh);

  // Precompute gentle brightness gamma
  const gamma = brightAmt > 0 ? 1 / (1 + brightAmt * 0.28) : 1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const a = src[idx + 3];
      if (a < 10) continue;

      let r = src[idx];
      let g = src[idx + 1];
      let b = src[idx + 2];

      const skinProb = getSkinProbability(r, g, b);

      // 1) Skin-aware bilateral surface smoothing (preserves eyes, lips, hair)
      if (needSpatial && smoothAmt > 0.01 && skinProb > 0.04) {
        let rSum = r;
        let gSum = g;
        let bSum = b;
        let wSum = 1;

        for (let oy = -1; oy <= 1; oy++) {
          const ny = y + oy * stride * 2;
          if (ny < 0 || ny >= height) continue;
          for (let ox = -1; ox <= 1; ox++) {
            if (ox === 0 && oy === 0) continue;
            const nx = x + ox * stride * 2;
            if (nx < 0 || nx >= width) continue;
            const nIdx = (ny * width + nx) * 4;
            if (src[nIdx + 3] < 40) continue;
            const nr = src[nIdx];
            const ng = src[nIdx + 1];
            const nb = src[nIdx + 2];
            const dSq = (nr - r) * (nr - r) + (ng - g) * (ng - g) + (nb - b) * (nb - b);
            const w = Math.exp(-dSq * invRangeSq);
            rSum += nr * w;
            gSum += ng * w;
            bSum += nb * w;
            wSum += w;
          }
        }

        const bAmt = Math.min(0.9, smoothAmt * skinProb * 0.92);
        r = r * (1 - bAmt) + (rSum / wSum) * bAmt;
        g = g * (1 - bAmt) + (gSum / wSum) * bAmt;
        b = b * (1 - bAmt) + (bSum / wSum) * bAmt;
      }

      // 2) Crisp clarity (unsharp on eyes/hair/edges — stronger off flat skin)
      if (clarityAmt > 0.01 && x > 0 && x < width - 1 && y > 0 && y < height - 1) {
        const up = ((y - 1) * width + x) * 4;
        const dn = ((y + 1) * width + x) * 4;
        const lf = (y * width + (x - 1)) * 4;
        const rt = (y * width + (x + 1)) * 4;
        const edgeWeight = (1 - skinProb * 0.65) * clarityAmt * 0.58;
        const lapR = src[idx] - (src[up] + src[dn] + src[lf] + src[rt]) * 0.25;
        const lapG = src[idx + 1] - (src[up + 1] + src[dn + 1] + src[lf + 1] + src[rt + 1]) * 0.25;
        const lapB = src[idx + 2] - (src[up + 2] + src[dn + 2] + src[lf + 2] + src[rt + 2]) * 0.25;
        r += lapR * edgeWeight;
        g += lapG * edgeWeight;
        b += lapB * edgeWeight;
      }

      // 3) Natural midtone brighten (stronger gently on face/skin)
      if (brightAmt > 0) {
        const liftedR = 255 * Math.pow(Math.max(0, Math.min(1, r / 255)), gamma);
        const liftedG = 255 * Math.pow(Math.max(0, Math.min(1, g / 255)), gamma);
        const liftedB = 255 * Math.pow(Math.max(0, Math.min(1, b / 255)), gamma);
        const bm = 0.5 + skinProb * 0.5;
        r = r + (liftedR - r) * bm;
        g = g + (liftedG - g) * bm;
        b = b + (liftedB - b) * bm;
      }

      // 4) Radiant soft skin glow (screen blend weighted by skin prob)
      if (glowAmt > 0 && skinProb > 0.02) {
        const gm = glowAmt * skinProb * 0.26;
        r = r + (255 - r) * (r / 255) * gm;
        g = g + (255 - g) * (g / 255) * gm;
        b = b + (255 - b) * (b / 255) * gm;
      }

      // 5) Rosy tone / subtle healthy blush
      if (rosyAmt > 0 && skinProb > 0.08) {
        const rm = rosyAmt * skinProb * 14;
        r += rm;
        g -= rm * 0.12;
        b += rm * 0.18;
      }

      // 6) Warmth / temperature
      if (warmAmt !== 0) {
        r += warmAmt * 14;
        g += warmAmt * 4;
        b -= warmAmt * 14;
      }

      dst[idx] = clamp255(r);
      dst[idx + 1] = clamp255(g);
      dst[idx + 2] = clamp255(b);
    }
  }

  return out;
}
