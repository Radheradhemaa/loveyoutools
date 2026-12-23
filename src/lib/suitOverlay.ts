import { segmentHumanPartsForAlign } from './bgRemoval';
import { detectFaceBoxAndKeypoints } from './autoAlignCrop';
import menBlackSuitUrl from '../assets/images/men_black_suit_1795071489494.jpg';
import menNavySuitUrl from '../assets/images/men_navy_suit_1795071489616.jpg';
import menCharcoalSuitUrl from '../assets/images/men_charcoal_suit_1795071489917.jpg';
import menWhiteShirtTieUrl from '../assets/images/men_white_shirt_tie_1796996092667.jpg';
import menRoyalBlueSuitUrl from '../assets/images/men_royal_blue_suit_1796996091869.jpg';
import menLightGreySuitUrl from '../assets/images/men_light_grey_suit_1796996092960.jpg';
import womenBlackBlazerUrl from '../assets/images/women_black_blazer_1795071490656.jpg';
import womenNavyBlazerUrl from '../assets/images/women_navy_blazer_1795071489881.jpg';
import womenWhiteShirtUrl from '../assets/images/women_white_shirt_1796996092083.jpg';
import womenCharcoalBlazerUrl from '../assets/images/women_charcoal_blazer_1796996094298.jpg';
import womenMaroonBlazerUrl from '../assets/images/women_maroon_blazer_1796996095428.jpg';

export type SuitCategory = 'all' | 'men' | 'women';

export interface SuitItem {
  id: string;
  name: string;
  subtitle: string;
  category: 'men' | 'women';
  src: string;
  isChromaKey: boolean;
  hollowDarkCollar?: boolean;
}

export interface SuitTransform {
  x: number; // Horizontal center offset (% of photo width, -45..45)
  y: number; // Collar anchor Y position (% of photo height, 25..110)
  scale: number; // Uniform scale relative to photo width (0.45..1.85)
  scaleX: number; // Shoulder width multiplier (0.70..1.45)
  scaleY: number; // Torso height multiplier (0.70..1.50)
  rotation: number; // Tilt in degrees (-25..25)
  flipX: boolean; // Mirror horizontally
  brightness: number; // 60..140
  contrast: number; // 60..140
  saturation: number; // 50..150
  hideOldClothes: boolean; // Mask protruding original shoulders below collar line (when BG removed)
  neckCutOffset: number; // Fine-tune collar cleanup height (-15..15 % of photo height)
}

export const DEFAULT_SUIT_TRANSFORM: SuitTransform = {
  x: 0,
  y: 66,
  scale: 1.08,
  scaleX: 1.0,
  scaleY: 1.0,
  rotation: 0,
  flipX: false,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  hideOldClothes: true,
  neckCutOffset: 0,
};

export const SUIT_CATALOG: SuitItem[] = [
  {
    id: 'men-black',
    name: 'Classic Black',
    subtitle: 'Burgundy Tie',
    category: 'men',
    src: menBlackSuitUrl,
    isChromaKey: true,
  },
  {
    id: 'men-navy',
    name: 'Navy Business',
    subtitle: 'Navy Tie',
    category: 'men',
    src: menNavySuitUrl,
    isChromaKey: true,
  },
  {
    id: 'men-royal-blue',
    name: 'Royal Blue',
    subtitle: 'Striped Tie',
    category: 'men',
    src: menRoyalBlueSuitUrl,
    isChromaKey: true,
    hollowDarkCollar: true,
  },
  {
    id: 'men-charcoal',
    name: 'Charcoal Grey',
    subtitle: 'Black Tie',
    category: 'men',
    src: menCharcoalSuitUrl,
    isChromaKey: true,
  },
  {
    id: 'men-light-grey',
    name: 'Light Grey',
    subtitle: 'Charcoal Tie',
    category: 'men',
    src: menLightGreySuitUrl,
    isChromaKey: true,
  },
  {
    id: 'men-white-shirt',
    name: 'White Shirt',
    subtitle: 'Navy Silk Tie',
    category: 'men',
    src: menWhiteShirtTieUrl,
    isChromaKey: true,
  },
  {
    id: 'women-black',
    name: 'Black Blazer',
    subtitle: 'White Blouse',
    category: 'women',
    src: womenBlackBlazerUrl,
    isChromaKey: true,
  },
  {
    id: 'women-navy',
    name: 'Navy Blazer',
    subtitle: 'White Blouse',
    category: 'women',
    src: womenNavyBlazerUrl,
    isChromaKey: true,
  },
  {
    id: 'women-charcoal',
    name: 'Charcoal Blazer',
    subtitle: 'White Blouse',
    category: 'women',
    src: womenCharcoalBlazerUrl,
    isChromaKey: true,
  },
  {
    id: 'women-maroon',
    name: 'Maroon Blazer',
    subtitle: 'White Blouse',
    category: 'women',
    src: womenMaroonBlazerUrl,
    isChromaKey: true,
  },
  {
    id: 'women-white-shirt',
    name: 'White Shirt',
    subtitle: 'Classic Collar',
    category: 'women',
    src: womenWhiteShirtUrl,
    isChromaKey: true,
  },
];

export interface ProcessedSuit {
  id: string;
  width: number;
  height: number;
  frontCanvas: HTMLCanvasElement;
  backCanvas: HTMLCanvasElement | null;
  thumbDataUrl: string;
  collarAnchorNormY: number; // Normalized Y (0..1) inside cropped suit where neck meets front collar/V
  neckWidthNorm: number; // Normalized width (0..1) of collar opening relative to suit width
}

export interface SuitFrameBox {
  cx: number; // Center X of suit box in frame px
  cy: number; // Center Y of suit box in frame px
  anchorX: number; // Collar pivot X in frame px
  anchorY: number; // Collar pivot Y in frame px
  width: number; // Drawn width in frame px
  height: number; // Drawn height in frame px
  rotation: number; // Degrees
}

const processedSuitCache = new Map<string, ProcessedSuit>();
const pendingSuitLoads = new Map<string, Promise<ProcessedSuit>>();

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function hasGreenCorners(data: Uint8ClampedArray, w: number, h: number): boolean {
  const sampleCoords = [
    [2, 2],
    [w - 3, 2],
    [Math.floor(w * 0.5), 2],
    [2, Math.floor(h * 0.15)],
    [w - 3, Math.floor(h * 0.15)],
  ];
  let greenHits = 0;
  for (const [sx, sy] of sampleCoords) {
    const x = Math.max(0, Math.min(w - 1, sx));
    const y = Math.max(0, Math.min(h - 1, sy));
    const idx = (y * w + x) * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const a = data[idx + 3];
    if (a > 200 && g > 140 && g - Math.max(r, b) > 55) {
      greenHits++;
    }
  }
  return greenHits >= 3;
}

/**
 * Clears dark interior shadow/lining inside a closed collar arch (when template renders
 * shaded inner fabric instead of pure green inside the neck hole) so the user's throat stays visible.
 */
function carveDarkCollarInterior(bytes: Uint8ClampedArray, w: number, h: number): boolean {
  const minX = Math.max(0, Math.round(w * 0.37));
  const maxX = Math.min(w - 1, Math.round(w * 0.63));
  const minY = Math.max(0, Math.round(h * 0.025));
  const maxY = Math.min(h - 1, Math.round(h * 0.22));
  const cx = Math.round(w * 0.5);

  const isDarkCavity = (idx4: number): boolean => {
    const a = bytes[idx4 + 3];
    if (a < 40) return false;
    const r = bytes[idx4];
    const g = bytes[idx4 + 1];
    const b = bytes[idx4 + 2];
    const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    // Neutral dark charcoal shadow inside collar (stop at white shirt, navy collar band, or red/blue tie)
    return lum < 92 && maxC - minC < 22 && b - r < 14 && r - b < 14;
  };

  let seedY = -1;
  let darkestLum = 999;
  for (let y = Math.round(h * 0.045); y <= Math.round(h * 0.14); y++) {
    const o = (y * w + cx) * 4;
    if (isDarkCavity(o)) {
      const lum = bytes[o] * 0.3 + bytes[o + 1] * 0.59 + bytes[o + 2] * 0.11;
      if (lum < darkestLum) {
        darkestLum = lum;
        seedY = y;
      }
    }
  }
  if (seedY === -1) return false;

  const visited = new Uint8Array(w * h);
  const cleared = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  const start = seedY * w + cx;
  queue[tail++] = start;
  visited[start] = 1;

  let carvedCount = 0;
  while (head < tail) {
    const cell = queue[head++];
    const idx4 = cell * 4;
    if (!isDarkCavity(idx4)) continue;

    bytes[idx4 + 3] = 0;
    cleared[cell] = 1;
    carvedCount++;

    const x = cell % w;
    const y = (cell - x) / w;
    if (x > minX && !visited[cell - 1]) { visited[cell - 1] = 1; queue[tail++] = cell - 1; }
    if (x < maxX && !visited[cell + 1]) { visited[cell + 1] = 1; queue[tail++] = cell + 1; }
    if (y > minY && !visited[cell - w]) { visited[cell - w] = 1; queue[tail++] = cell - w; }
    if (y < maxY && !visited[cell + w]) { visited[cell + w] = 1; queue[tail++] = cell + w; }
  }

  if (carvedCount < 40) return false;

  // Soft 1px feather on pixels bordering the carved neck cavity
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const cell = y * w + x;
      if (cleared[cell] || bytes[cell * 4 + 3] === 0) continue;
      if (
        (x > 0 && cleared[cell - 1]) ||
        (x < w - 1 && cleared[cell + 1]) ||
        (y > 0 && cleared[cell - w]) ||
        (y < h - 1 && cleared[cell + w])
      ) {
        const idx4 = cell * 4;
        const lum = bytes[idx4] * 0.3 + bytes[idx4 + 1] * 0.59 + bytes[idx4 + 2] * 0.11;
        if (lum < 120) {
          bytes[idx4 + 3] = Math.round(bytes[idx4 + 3] * 0.45);
        }
      }
    }
  }

  return true;
}

/**
 * Chroma-keys pure green studio suit templates with sub-pixel color unmixing + green despill,
 * splits any upper back-collar arch into a separate rear layer so the user's neck is never covered,
 * and crops tightly to the suit bounding box for exact alignment.
 */
export async function loadProcessedSuit(
  id: string,
  src: string,
  forceChromaKey?: boolean,
  hollowDarkCollar?: boolean
): Promise<ProcessedSuit> {
  const cacheKey = `${id}::${src}::${hollowDarkCollar ? '1' : '0'}`;
  const cached = processedSuitCache.get(cacheKey);
  if (cached) return cached;

  const existing = pendingSuitLoads.get(cacheKey);
  if (existing) return existing;

  const promise = (async () => {
    const img = await loadImageElement(src);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;

    const rawCanvas = document.createElement('canvas');
    rawCanvas.width = w;
    rawCanvas.height = h;
    const rawCtx = rawCanvas.getContext('2d', { willReadFrequently: true });
    if (!rawCtx) {
      throw new Error('Could not initialize 2D canvas context for suit');
    }
    rawCtx.drawImage(img, 0, 0, w, h);

    const imgData = rawCtx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const shouldKey = forceChromaKey ?? hasGreenCorners(data, w, h);

    if (shouldKey) {
      const lo = 16;
      const hi = 92;
      const range = hi - lo;

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const maxRB = r > b ? r : b;
        const greenExcess = g - maxRB;

        if (greenExcess >= hi) {
          data[i + 3] = 0;
        } else if (greenExcess > lo) {
          const t = (greenExcess - lo) / range;
          // Smoothstep for crisp anti-aliased edge
          const smoothT = t * t * (3 - 2 * t);
          const alphaF = 1 - smoothT;
          const alphaByte = Math.round(alphaF * 255);
          data[i + 3] = alphaByte;

          // Unmix foreground color from #00FF00 background so white collars & black lapels have zero green halo
          if (alphaF > 0.08) {
            const invA = 1 / alphaF;
            const ur = clampByte(r * invA);
            const ub = clampByte(b * invA);
            const rawUg = (g - (1 - alphaF) * 255) * invA;
            const capG = Math.max(ur, ub);
            const ug = clampByte(Math.min(rawUg, capG));
            data[i] = ur;
            data[i + 1] = ug;
            data[i + 2] = ub;
          }
        } else if (greenExcess > 3) {
          // Gentle green despill on interior rim pixels
          const neutralTarget = Math.min(g, maxRB + 2);
          data[i + 1] = Math.round(g * 0.25 + neutralTarget * 0.75);
        }
      }

      // Single pass micro-despill on 1px outer border adjacent to transparency
      const alphaCopy = new Uint8Array(w * h);
      for (let p = 0; p < w * h; p++) alphaCopy[p] = data[p * 4 + 3];

      for (let y = 1; y < h - 1; y++) {
        const rowOff = y * w;
        for (let x = 1; x < w - 1; x++) {
          const idx = rowOff + x;
          const a = alphaCopy[idx];
          if (a === 0) continue;
          const nearTrans =
            alphaCopy[idx - 1] < 220 ||
            alphaCopy[idx + 1] < 220 ||
            alphaCopy[idx - w] < 220 ||
            alphaCopy[idx + w] < 220;
          if (nearTrans) {
            const o = idx * 4;
            const r = data[o];
            const g = data[o + 1];
            const b = data[o + 2];
            const maxRB = r > b ? r : b;
            if (g > maxRB) {
              data[o + 1] = maxRB;
            }
          }
        }
      }

      rawCtx.putImageData(imgData, 0, 0);
    }

    // Compute tight bounding box of non-transparent suit pixels
    let minX = w;
    let maxX = 0;
    let minY = h;
    let maxY = 0;
    for (let y = 0; y < h; y++) {
      const rowOff = y * w;
      for (let x = 0; x < w; x++) {
        if (data[(rowOff + x) * 4 + 3] > 20) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX <= minX || maxY <= minY) {
      minX = 0;
      minY = 0;
      maxX = w - 1;
      maxY = h - 1;
    }

    const pad = 2;
    minX = Math.max(0, minX - pad);
    minY = Math.max(0, minY - pad);
    maxX = Math.min(w - 1, maxX + pad);
    maxY = Math.min(h - 1, maxY + pad);

    const cropW = maxX - minX + 1;
    const cropH = maxY - minY + 1;

    const frontCanvas = document.createElement('canvas');
    frontCanvas.width = cropW;
    frontCanvas.height = cropH;
    const frontCtx = frontCanvas.getContext('2d', { willReadFrequently: true });
    if (!frontCtx) throw new Error('Failed to create front suit canvas');
    frontCtx.drawImage(rawCanvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);

    // Split upper back-collar arch into backCanvas (if present) and find collar anchor
    const frontData = frontCtx.getImageData(0, 0, cropW, cropH);
    const fBytes = frontData.data;
    if (hollowDarkCollar) {
      if (carveDarkCollarInterior(fBytes, cropW, cropH)) {
        frontCtx.putImageData(frontData, 0, 0);
      }
    }

    let backCanvas: HTMLCanvasElement | null = null;
    let neckHoleLeft = Math.round(cropW * 0.37);
    let neckHoleRight = Math.round(cropW * 0.63);
    let collarAnchorY = Math.round(cropH * 0.14);

    // Detect hollow neck opening in central upper band (x in 30%..70%, y in 0%..45%)
    const scanStartX = Math.round(cropW * 0.30);
    const scanEndX = Math.round(cropW * 0.70);
    const scanMaxY = Math.round(cropH * 0.48);

    const holeTopByCol = new Int32Array(cropW).fill(-1);
    const holeBotByCol = new Int32Array(cropW).fill(-1);
    let backBandPixels = 0;

    for (let x = scanStartX; x <= scanEndX; x++) {
      // Find first opaque band (potential back collar) then transparent hole then front chest/tie below it
      let y = 0;
      while (y < scanMaxY && fBytes[(y * cropW + x) * 4 + 3] < 40) y++;
      const firstOpaqueTop = y;

      while (y < scanMaxY && fBytes[(y * cropW + x) * 4 + 3] >= 40) y++;
      const firstOpaqueBot = y;

      // Check if there is a hollow opening below this top band
      const bandThickness = firstOpaqueBot - firstOpaqueTop;
      if (firstOpaqueTop < Math.round(cropH * 0.12) && bandThickness > 3 && bandThickness < Math.round(cropH * 0.14)) {
        const holeTop = firstOpaqueBot;
        while (y < scanMaxY && fBytes[(y * cropW + x) * 4 + 3] < 40) y++;
        const holeBot = y;
        if (holeBot - holeTop >= 8 && holeBot < scanMaxY) {
          holeTopByCol[x] = holeTop;
          holeBotByCol[x] = holeBot;
          backBandPixels += bandThickness;
        }
      }
    }

    if (backBandPixels > 60) {
      // We have a closed back-collar arch -> move those pixels into backCanvas so the user's neck stays in front!
      let minHoleX = cropW;
      let maxHoleX = 0;
      let deepestBotY = 0;
      for (let x = scanStartX; x <= scanEndX; x++) {
        if (holeTopByCol[x] !== -1) {
          if (x < minHoleX) minHoleX = x;
          if (x > maxHoleX) maxHoleX = x;
          if (holeBotByCol[x] > deepestBotY) deepestBotY = holeBotByCol[x];
        }
      }

      if (maxHoleX > minHoleX + 10) {
        neckHoleLeft = minHoleX;
        neckHoleRight = maxHoleX;
        // Anchor right at the neck base where the user's neck enters the shirt collar (cap depth for deep V-necks)
        const centerX = Math.round((minHoleX + maxHoleX) / 2);
        const rawCenterBot = holeBotByCol[centerX] !== -1 ? holeBotByCol[centerX] : deepestBotY;
        const centerTop = holeTopByCol[centerX] !== -1 ? holeTopByCol[centerX] : Math.round(cropH * 0.05);
        const effectiveBot = Math.min(rawCenterBot, centerTop + Math.round(cropH * 0.13));
        collarAnchorY = Math.round(centerTop * 0.25 + effectiveBot * 0.75);

        backCanvas = document.createElement('canvas');
        backCanvas.width = cropW;
        backCanvas.height = cropH;
        const backCtx = backCanvas.getContext('2d');
        if (backCtx) {
          const backImg = backCtx.createImageData(cropW, cropH);
          const bBytes = backImg.data;
          const featherCols = 5;

          for (let x = minHoleX; x <= maxHoleX; x++) {
            const cutY = holeTopByCol[x];
            if (cutY === -1) continue;
            const distEdge = Math.min(x - minHoleX, maxHoleX - x);
            const backWeight = distEdge < featherCols ? distEdge / featherCols : 1;

            for (let y = 0; y <= cutY + 1; y++) {
              const o = (y * cropW + x) * 4;
              const a = fBytes[o + 3];
              if (a === 0) continue;

              // Copy to rear collar layer
              bBytes[o] = fBytes[o];
              bBytes[o + 1] = fBytes[o + 1];
              bBytes[o + 2] = fBytes[o + 2];
              bBytes[o + 3] = Math.round(a * backWeight);

              // Remove from front layer so it never overlaps the user's throat/chin
              fBytes[o + 3] = Math.round(a * (1 - backWeight));
            }
          }

          backCtx.putImageData(backImg, 0, 0);
          frontCtx.putImageData(frontData, 0, 0);
        }
      }
    } else {
      // Open-top neckline (e.g. Women's Navy Blazer): keep collar anchor at natural neck base
      const midX = Math.round(cropW * 0.5);
      let y = 0;
      while (y < scanMaxY && fBytes[(y * cropW + midX) * 4 + 3] < 40) y++;
      collarAnchorY = Math.max(Math.round(cropH * 0.08), Math.min(Math.round(cropH * 0.16), Math.round(y * 0.52)));

      // Measure opening width around y = 0.08 * cropH
      const probeY = Math.round(cropH * 0.08);
      let l = midX;
      while (l > Math.round(cropW * 0.25) && fBytes[(probeY * cropW + l) * 4 + 3] < 40) l--;
      let r = midX;
      while (r < Math.round(cropW * 0.75) && fBytes[(probeY * cropW + r) * 4 + 3] < 40) r++;
      if (r - l > 16) {
        neckHoleLeft = l;
        neckHoleRight = r;
      }
    }

    // Build crisp transparent thumbnail for gallery preview (combines back + front)
    const thumbSize = 180;
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = thumbSize;
    thumbCanvas.height = thumbSize;
    const thumbCtx = thumbCanvas.getContext('2d');
    if (thumbCtx) {
      const scale = Math.min((thumbSize - 16) / cropW, (thumbSize - 16) / cropH);
      const dw = cropW * scale;
      const dh = cropH * scale;
      const dx = (thumbSize - dw) / 2;
      const dy = (thumbSize - dh) / 2;
      thumbCtx.imageSmoothingEnabled = true;
      thumbCtx.imageSmoothingQuality = 'high';
      if (backCanvas) thumbCtx.drawImage(backCanvas, dx, dy, dw, dh);
      thumbCtx.drawImage(frontCanvas, dx, dy, dw, dh);
    }

    const processed: ProcessedSuit = {
      id,
      width: cropW,
      height: cropH,
      frontCanvas,
      backCanvas,
      thumbDataUrl: thumbCanvas.toDataURL('image/png'),
      collarAnchorNormY: Math.max(0.05, Math.min(0.35, collarAnchorY / cropH)),
      neckWidthNorm: Math.max(0.16, Math.min(0.40, (neckHoleRight - neckHoleLeft) / cropW)),
    };

    processedSuitCache.set(cacheKey, processed);
    return processed;
  })();

  pendingSuitLoads.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    pendingSuitLoads.delete(cacheKey);
  }
}

export function getSuitFrameBox(
  frameW: number,
  frameH: number,
  suit: ProcessedSuit,
  transform: SuitTransform
): SuitFrameBox {
  const aspect = suit.height / Math.max(1, suit.width);
  const baseW = frameW * transform.scale;
  const baseH = baseW * aspect;
  const width = baseW * transform.scaleX;
  const height = baseH * transform.scaleY;

  const anchorX = frameW * 0.5 + (transform.x / 100) * frameW;
  const anchorY = (transform.y / 100) * frameH;

  // Offset from collar anchor to geometric center of suit box (rotated around collar anchor)
  const localOffsetY = (0.5 - suit.collarAnchorNormY) * height;
  const rad = (transform.rotation * Math.PI) / 180;
  const cx = anchorX - Math.sin(rad) * localOffsetY;
  const cy = anchorY + Math.cos(rad) * localOffsetY;

  return {
    cx,
    cy,
    anchorX,
    anchorY,
    width,
    height,
    rotation: transform.rotation,
  };
}

export interface SubjectSuitLandmarks {
  faceCenterXNorm: number;
  faceWidthNorm: number;
  faceHeightNorm: number;
  chinYNorm: number;
  neckCenterXNorm: number;
  neckWidthNorm: number;
  collarBaseYNorm: number;
  shoulderWidthNorm: number | null;
  shoulderTiltDeg: number;
}

/**
 * Extracts exact face midline, chin, bare neck skin width, collarbone transition, shoulder width,
 * and shoulder/eye tilt from the cropped portrait using MediaPipe semantic masks + BlazeFace.
 * Immune to long hair framing the neck and works cleanly even before background removal.
 */
export async function analyzeSubjectSuitLandmarks(
  source: HTMLCanvasElement | HTMLImageElement
): Promise<SubjectSuitLandmarks | null> {
  const sw = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const sh = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (sw < 24 || sh < 24) return null;

  const scale = Math.min(1, 256 / Math.max(sw, sh));
  const dw = Math.max(24, Math.round(sw * scale));
  const dh = Math.max(24, Math.round(sh * scale));
  const probe = document.createElement('canvas');
  probe.width = dw;
  probe.height = dh;
  const pCtx = probe.getContext('2d', { willReadFrequently: true });
  if (!pCtx) return null;
  pCtx.drawImage(source, 0, 0, dw, dh);

  const [mpMasks, fd] = await Promise.all([
    segmentHumanPartsForAlign(probe),
    detectFaceBoxAndKeypoints(probe),
  ]);

  let faceCenterX = fd?.eyeMidNorm && fd?.noseNorm
    ? fd.eyeMidNorm.x * 0.62 + fd.noseNorm.x * 0.38
    : fd?.eyeMidNorm
      ? fd.eyeMidNorm.x
      : 0.5;
  let faceLeft = fd?.boxNorm.minX ?? 0.33;
  let faceRight = fd?.boxNorm.maxX ?? 0.67;
  let faceTop = fd?.boxNorm.topY ?? 0.16;
  let chinY = fd?.boxNorm.botY ?? 0.60;

  if (fd?.eyeMidNorm && fd?.mouthNorm && fd.mouthNorm.y > fd.eyeMidNorm.y) {
    const anatChin = Math.min(0.86, fd.mouthNorm.y + 0.65 * (fd.mouthNorm.y - fd.eyeMidNorm.y));
    chinY = Math.max(chinY, Math.min(anatChin, chinY + 0.05));
  }

  let neckCenterX = faceCenterX;
  let neckWidth = Math.max(0.16, (faceRight - faceLeft) * 0.56);
  let collarBaseY = Math.min(0.84, chinY + Math.max(0.08, (chinY - faceTop) * 0.25));
  let shoulderWidth: number | null = null;
  let shoulderSlopeDeg = 0;

  if (mpMasks) {
    const mw = mpMasks.width;
    const mh = mpMasks.height;
    const fArr = new Float32Array(mpMasks.faceSkin);
    const bArr = new Float32Array(mpMasks.bodySkin);
    const cArr = new Float32Array(mpMasks.clothes);

    let fMinX = mw, fMaxX = -1, fTop = mh, fBot = -1, fSumX = 0, fCnt = 0;
    for (let y = 0; y < mh; y++) {
      const row = y * mw;
      for (let x = 0; x < mw; x++) {
        if (fArr[row + x] >= 0.34) {
          if (x < fMinX) fMinX = x;
          if (x > fMaxX) fMaxX = x;
          if (y < fTop) fTop = y;
          if (y > fBot) fBot = y;
          fSumX += x;
          fCnt++;
        }
      }
    }

    if (fCnt >= 20 && fMaxX > fMinX && fBot > fTop) {
      const mpFaceLeft = fMinX / mw;
      const mpFaceRight = (fMaxX + 1) / mw;
      const mpFaceTop = fTop / mh;
      const mpFaceBot = (fBot + 1) / mh;
      const mpCenter = fSumX / fCnt / mw;

      faceLeft = fd ? faceLeft * 0.4 + mpFaceLeft * 0.6 : mpFaceLeft;
      faceRight = fd ? faceRight * 0.4 + mpFaceRight * 0.6 : mpFaceRight;
      faceTop = fd ? Math.min(faceTop, mpFaceTop) : mpFaceTop;
      chinY = fd ? Math.max(mpFaceBot, chinY * 0.96) : mpFaceBot;
      if (!fd?.eyeMidNorm) {
        faceCenterX = mpCenter;
      } else {
        faceCenterX = faceCenterX * 0.8 + mpCenter * 0.2;
      }
    }

    const faceW = Math.max(0.14, faceRight - faceLeft);
    const faceH = Math.max(0.18, chinY - faceTop);

    // Measure bare neck skin width & center directly below chin (excludes side hair!)
    const neckSearchTop = Math.max(0, Math.round(chinY * mh));
    const neckSearchBot = Math.min(mh - 1, Math.round(Math.min(0.88, chinY + faceH * 0.62) * mh));
    const colMinX = Math.max(0, Math.round((faceCenterX - faceW * 0.48) * mw));
    const colMaxX = Math.min(mw - 1, Math.round((faceCenterX + faceW * 0.48) * mw));
    const midCol = Math.round(faceCenterX * mw);

    const neckWidths: number[] = [];
    const neckCenters: number[] = [];
    let firstClothesCenterY = -1;
    let bodySkinEndY = -1;

    for (let y = neckSearchTop; y <= neckSearchBot; y++) {
      const row = y * mw;
      // Check contiguous skin band around facial midline
      let l = midCol;
      let r = midCol;
      let hasSkinMid = false;
      for (let dx = 0; dx <= Math.round(faceW * 0.22 * mw); dx++) {
        if (midCol + dx <= colMaxX && (bArr[row + midCol + dx] >= 0.36 || fArr[row + midCol + dx] >= 0.36)) {
          hasSkinMid = true;
          l = midCol + dx;
          r = midCol + dx;
          break;
        }
        if (midCol - dx >= colMinX && (bArr[row + midCol - dx] >= 0.36 || fArr[row + midCol - dx] >= 0.36)) {
          hasSkinMid = true;
          l = midCol - dx;
          r = midCol - dx;
          break;
        }
      }

      if (hasSkinMid) {
        while (l > colMinX && (bArr[row + l - 1] >= 0.34 || fArr[row + l - 1] >= 0.34)) l--;
        while (r < colMaxX && (bArr[row + r + 1] >= 0.34 || fArr[row + r + 1] >= 0.34)) r++;
        const span = (r - l + 1) / mw;
        if (span >= 0.08 && span <= faceW * 0.92) {
          neckWidths.push(span);
          neckCenters.push(((l + r) * 0.5) / mw);
          bodySkinEndY = y;
        }
      }

      // Detect where original shirt/collar begins across central throat band
      if (firstClothesCenterY === -1) {
        let clothesHits = 0;
        const cLeft = Math.max(0, Math.round((faceCenterX - faceW * 0.30) * mw));
        const cRight = Math.min(mw - 1, Math.round((faceCenterX + faceW * 0.30) * mw));
        for (let x = cLeft; x <= cRight; x++) {
          if (cArr[row + x] >= 0.42) clothesHits++;
        }
        if (clothesHits >= Math.max(3, (cRight - cLeft + 1) * 0.45)) {
          firstClothesCenterY = y;
        }
      }
    }

    if (neckWidths.length >= 2) {
      neckWidths.sort((a, b) => a - b);
      neckCenters.sort((a, b) => a - b);
      neckWidth = neckWidths[Math.floor(neckWidths.length * 0.35)];
      neckCenterX = neckCenterX * 0.45 + neckCenters[Math.floor(neckCenters.length * 0.5)] * 0.55;
    }

    // Ideal collarbone anchor sits cleanly below chin & right around shirt/neck transition
    const anatCollarY = chinY + faceH * 0.25;
    if (firstClothesCenterY !== -1 || bodySkinEndY !== -1) {
      const detectedY =
        firstClothesCenterY !== -1 && bodySkinEndY !== -1
          ? ((firstClothesCenterY + bodySkinEndY) * 0.5) / mh
          : (firstClothesCenterY !== -1 ? firstClothesCenterY : bodySkinEndY + 2) / mh;
      const minSafeCollarY = chinY + faceH * 0.14;
      const maxSafeCollarY = Math.min(0.86, chinY + faceH * 0.42);
      collarBaseY = Math.max(minSafeCollarY, Math.min(maxSafeCollarY, detectedY * 0.6 + anatCollarY * 0.4));
    } else {
      collarBaseY = Math.min(0.84, anatCollarY);
    }

    // Measure shoulder width & left-vs-right shoulder slope from clothes mask below collar
    const shScanStartY = Math.max(0, Math.round(collarBaseY * mh));
    const shScanEndY = Math.min(mh - 1, Math.round(Math.min(0.96, collarBaseY + faceH * 0.72) * mh));
    const shWidths: number[] = [];
    for (let y = shScanStartY; y <= shScanEndY; y++) {
      const row = y * mw;
      let sl = -1;
      let sr = -1;
      for (let x = 0; x < mw; x++) {
        if (cArr[row + x] >= 0.44) {
          if (sl === -1) sl = x;
          sr = x;
        }
      }
      if (sl !== -1 && sr - sl > faceW * mw * 1.15) {
        shWidths.push((sr - sl + 1) / mw);
      }
    }
    if (shWidths.length >= 2) {
      shWidths.sort((a, b) => a - b);
      // 75th percentile captures full shoulders while ignoring dangling arm flare near bottom
      shoulderWidth = shWidths[Math.floor(shWidths.length * 0.72)];
    }

    // Left vs Right shoulder crest slope at ±0.28..0.38 image width
    const findCrestY = (xNorm: number): number | null => {
      const x = Math.max(0, Math.min(mw - 1, Math.round(xNorm * mw)));
      for (let y = Math.max(0, Math.round(chinY * mh)); y < mh; y++) {
        if (cArr[y * mw + x] >= 0.45) return y / mh;
      }
      return null;
    };
    const ly = findCrestY(Math.max(0.08, neckCenterX - faceW * 0.65));
    const ry = findCrestY(Math.min(0.92, neckCenterX + faceW * 0.65));
    if (ly !== null && ry !== null) {
      const spanX = Math.max(0.15, faceW * 1.30) * sw;
      const dyPx = (ry - ly) * sh;
      const slopeDeg = (Math.atan2(dyPx, spanX) * 180) / Math.PI;
      if (Math.abs(slopeDeg) >= 0.8 && Math.abs(slopeDeg) <= 10) {
        shoulderSlopeDeg = Math.round(slopeDeg * 10) / 10;
      }
    }
  }

  const eyeTilt = fd?.eyeTiltFixDeg !== null && fd?.eyeTiltFixDeg !== undefined ? -fd.eyeTiltFixDeg : 0;
  let combinedTilt = shoulderSlopeDeg;
  if (Math.abs(eyeTilt) >= 0.6 && Math.abs(eyeTilt) <= 10) {
    combinedTilt =
      Math.abs(shoulderSlopeDeg) >= 0.8 && Math.sign(shoulderSlopeDeg) === Math.sign(eyeTilt)
        ? Math.round((shoulderSlopeDeg * 0.6 + eyeTilt * 0.4) * 10) / 10
        : Math.round(eyeTilt * 0.7 * 10) / 10;
  }

  return {
    faceCenterXNorm: faceCenterX,
    faceWidthNorm: Math.max(0.14, faceRight - faceLeft),
    faceHeightNorm: Math.max(0.18, chinY - faceTop),
    chinYNorm: chinY,
    neckCenterXNorm: neckCenterX,
    neckWidthNorm: neckWidth,
    collarBaseYNorm: collarBaseY,
    shoulderWidthNorm: shoulderWidth,
    shoulderTiltDeg: Math.abs(combinedTilt) >= 0.6 ? Math.max(-12, Math.min(12, combinedTilt)) : 0,
  };
}

/**
 * Computes tailored suit position, shoulder scale, and tilt angle from anatomical landmarks
 * (when available) or refined central alpha-silhouette analysis.
 */
export function detectAutoSuitPlacement(
  subjectCanvas: HTMLCanvasElement | null,
  suit: ProcessedSuit,
  landmarks?: SubjectSuitLandmarks | null
): Partial<SuitTransform> {
  const sw = subjectCanvas?.width || 350;
  const sh = subjectCanvas?.height || 450;
  const suitAspect = suit.height / Math.max(1, suit.width);
  const photoAspect = sh / Math.max(1, sw);

  // 1. Landmark-guided precision fit (immune to long hair, hoodies, and opaque backgrounds)
  if (landmarks) {
    const offsetX = Math.max(-22, Math.min(22, (landmarks.neckCenterXNorm - 0.5) * 100));
    const targetCollarY = Math.max(44, Math.min(82, landmarks.collarBaseYNorm * 100));

    // Collar opening should comfortably wrap the neck with ~14% breathing room
    const collarMatchScale = (landmarks.neckWidthNorm * 1.16) / Math.max(0.18, suit.neckWidthNorm);
    // Natural anatomical shoulder span: men ~2.45x face width, women blazer ~2.26x face width (shoulders ~84% of suit cropW)
    const isWomenSuit = suit.id.startsWith('women-');
    const anatShoulderSpan = landmarks.faceWidthNorm * (isWomenSuit ? 2.26 : 2.46);
    const anatScale = anatShoulderSpan / 0.84;

    let idealScale = collarMatchScale * 0.42 + anatScale * 0.58;
    if (landmarks.shoulderWidthNorm !== null && landmarks.shoulderWidthNorm > 0.55) {
      const shCoverScale = Math.min(1.32, (landmarks.shoulderWidthNorm * 1.03) / 0.86);
      idealScale = idealScale * 0.68 + shCoverScale * 0.32;
    }

    // Ensure suit torso cleanly reaches the bottom of the passport frame
    const remainingHeightNorm = (100 - targetCollarY) / 100 + 0.03;
    const minScaleForBottom =
      (remainingHeightNorm * photoAspect) / Math.max(0.4, (1 - suit.collarAnchorNormY) * suitAspect);
    idealScale = Math.max(0.78, Math.min(1.42, Math.max(idealScale, minScaleForBottom)));

    // Subtle collar-vs-shoulder tailoring on horizontal axis when needed
    const expectedNeckAtScale = idealScale * suit.neckWidthNorm;
    const rawScaleX = (landmarks.neckWidthNorm * 1.15) / Math.max(0.12, expectedNeckAtScale);
    const tailoredScaleX = Math.max(0.93, Math.min(1.07, Math.round((rawScaleX * 0.4 + 0.6) * 100) / 100));

    return {
      x: Math.round(offsetX * 10) / 10,
      y: Math.round(targetCollarY * 10) / 10,
      scale: Math.round(idealScale * 100) / 100,
      scaleX: tailoredScaleX,
      scaleY: 1.0,
      rotation: Math.round(landmarks.shoulderTiltDeg * 10) / 10,
    };
  }

  // 2. Fallback: fast silhouette fit (used only if landmarks aren't ready yet)
  if (!subjectCanvas || sw < 20 || sh < 20) {
    return { x: 0, y: 66, scale: 1.08, scaleX: 1.0, scaleY: 1.0, rotation: 0 };
  }

  const sampleH = 160;
  const sampleW = Math.max(40, Math.round((sw / sh) * sampleH));
  const probe = document.createElement('canvas');
  probe.width = sampleW;
  probe.height = sampleH;
  const pCtx = probe.getContext('2d', { willReadFrequently: true });
  if (!pCtx) return { x: 0, y: 66, scale: 1.08, scaleX: 1.0, scaleY: 1.0, rotation: 0 };
  pCtx.drawImage(subjectCanvas, 0, 0, sampleW, sampleH);
  const bytes = pCtx.getImageData(0, 0, sampleW, sampleH).data;

  let transparentBorder = 0;
  let totalBorder = 0;
  for (let x = 0; x < sampleW; x++) {
    totalBorder++;
    if (bytes[x * 4 + 3] < 40) transparentBorder++;
  }
  for (let y = 0; y < Math.floor(sampleH * 0.5); y++) {
    totalBorder += 2;
    if (bytes[(y * sampleW) * 4 + 3] < 40) transparentBorder++;
    if (bytes[(y * sampleW + (sampleW - 1)) * 4 + 3] < 40) transparentBorder++;
  }
  if (transparentBorder / Math.max(1, totalBorder) < 0.25) {
    return { x: 0, y: 66, scale: 1.08, scaleX: 1.0, scaleY: 1.0, rotation: 0 };
  }

  const rowLeft = new Int32Array(sampleH).fill(-1);
  const rowRight = new Int32Array(sampleH).fill(-1);
  const rowWidth = new Int32Array(sampleH).fill(0);

  let headTop = -1;
  for (let y = 0; y < sampleH; y++) {
    let l = -1;
    let r = -1;
    for (let x = 0; x < sampleW; x++) {
      if (bytes[(y * sampleW + x) * 4 + 3] > 90) {
        if (l === -1) l = x;
        r = x;
      }
    }
    if (l !== -1 && r - l > 4) {
      if (headTop === -1) headTop = y;
      rowLeft[y] = l;
      rowRight[y] = r;
      rowWidth[y] = r - l + 1;
    }
  }

  if (headTop === -1 || headTop > sampleH * 0.5) {
    return { x: 0, y: 66, scale: 1.08, scaleX: 1.0, scaleY: 1.0, rotation: 0 };
  }

  const headSearchStart = Math.min(sampleH - 1, headTop + Math.round(sampleH * 0.08));
  const headSearchEnd = Math.min(sampleH - 1, headTop + Math.round(sampleH * 0.42));
  let maxHeadW = 0;
  let headMidY = headSearchStart;
  for (let y = headSearchStart; y <= headSearchEnd; y++) {
    if (rowWidth[y] > maxHeadW) {
      maxHeadW = rowWidth[y];
      headMidY = y;
    }
  }

  const neckStart = Math.min(sampleH - 2, headMidY + Math.round(sampleH * 0.14));
  const neckEnd = Math.min(sampleH - 2, Math.max(neckStart + 6, Math.round(sampleH * 0.78)));
  let minNeckW = sampleW;
  let neckY = Math.round(sampleH * 0.64);
  for (let y = neckStart; y <= neckEnd; y++) {
    if (rowWidth[y] > 6 && rowWidth[y] < minNeckW) {
      minNeckW = rowWidth[y];
      neckY = y;
    }
  }

  const neckCenterX =
    rowLeft[neckY] !== -1
      ? (rowLeft[neckY] + rowRight[neckY]) / 2
      : sampleW / 2;

  const shStart = Math.min(sampleH - 1, neckY + Math.round(sampleH * 0.08));
  const shEnd = Math.min(sampleH - 1, Math.round(sampleH * 0.94));
  let shoulderW = 0;
  for (let y = shStart; y <= shEnd; y++) {
    if (rowWidth[y] > shoulderW) shoulderW = rowWidth[y];
  }

  const offsetX = Math.max(-20, Math.min(20, ((neckCenterX - sampleW / 2) / sampleW) * 100));
  const targetCollarY = Math.max(46, Math.min(82, ((neckY + sampleH * 0.05) / sampleH) * 100));

  const shoulderRatio = shoulderW > maxHeadW * 1.1 ? shoulderW / sampleW : 0.92;
  const clampedNeckW = Math.min(minNeckW, maxHeadW * 0.68);
  const neckBasedScale = (clampedNeckW / sampleW) / Math.max(0.18, suit.neckWidthNorm) * 1.10;
  let idealScale = Math.max(shoulderRatio * 1.04, Math.min(1.22, neckBasedScale));

  const remainingHeightNorm = (100 - targetCollarY) / 100 + 0.04;
  const minScaleForBottom =
    (remainingHeightNorm * photoAspect) / Math.max(0.4, (1 - suit.collarAnchorNormY) * suitAspect);
  idealScale = Math.max(0.82, Math.min(1.42, Math.max(idealScale, minScaleForBottom)));

  return {
    x: Math.round(offsetX * 10) / 10,
    y: Math.round(targetCollarY * 10) / 10,
    scale: Math.round(idealScale * 100) / 100,
    scaleX: 1.0,
    scaleY: 1.0,
    rotation: 0,
  };
}

function drawTransformedSuitLayer(
  ctx: CanvasRenderingContext2D,
  layerCanvas: HTMLCanvasElement,
  box: SuitFrameBox,
  suit: ProcessedSuit,
  transform: SuitTransform,
  addSoftCollarShadow: boolean
) {
  ctx.save();
  ctx.translate(box.anchorX, box.anchorY);
  if (transform.rotation !== 0) {
    ctx.rotate((transform.rotation * Math.PI) / 180);
  }
  if (transform.flipX) {
    ctx.scale(-1, 1);
  }

  const filters: string[] = [];
  if (transform.brightness !== 100) filters.push(`brightness(${transform.brightness}%)`);
  if (transform.contrast !== 100) filters.push(`contrast(${transform.contrast}%)`);
  if (transform.saturation !== 100) filters.push(`saturate(${transform.saturation}%)`);
  if (addSoftCollarShadow) {
    filters.push('drop-shadow(0px 2px 3px rgba(0, 0, 0, 0.22))');
  }
  if (filters.length > 0) {
    ctx.filter = filters.join(' ');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const drawX = -box.width / 2;
  const drawY = -suit.collarAnchorNormY * box.height;
  ctx.drawImage(layerCanvas, drawX, drawY, box.width, box.height);
  ctx.restore();
}

let cachedSuitMaskScratch: HTMLCanvasElement | null = null;
let cachedHideClothesMask: HTMLCanvasElement | null = null;

function getReusableCanvas(existing: HTMLCanvasElement | null, w: number, h: number): HTMLCanvasElement {
  const c = existing || document.createElement('canvas');
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  return c;
}

function drawMaskedSuitLayer(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  layerCanvas: HTMLCanvasElement,
  box: SuitFrameBox,
  suit: ProcessedSuit,
  transform: SuitTransform,
  addSoftCollarShadow: boolean,
  suitEraseMask?: HTMLCanvasElement | null
) {
  if (!suitEraseMask || suitEraseMask.width === 0 || suitEraseMask.height === 0) {
    drawTransformedSuitLayer(ctx, layerCanvas, box, suit, transform, addSoftCollarShadow);
    return;
  }

  cachedSuitMaskScratch = getReusableCanvas(cachedSuitMaskScratch, canvasW, canvasH);
  const sCtx = cachedSuitMaskScratch.getContext('2d');
  if (!sCtx) {
    drawTransformedSuitLayer(ctx, layerCanvas, box, suit, transform, addSoftCollarShadow);
    return;
  }

  sCtx.clearRect(0, 0, canvasW, canvasH);
  drawTransformedSuitLayer(sCtx, layerCanvas, box, suit, transform, addSoftCollarShadow);
  sCtx.save();
  sCtx.globalCompositeOperation = 'destination-out';
  sCtx.imageSmoothingEnabled = true;
  sCtx.imageSmoothingQuality = 'high';
  sCtx.drawImage(suitEraseMask, 0, 0, canvasW, canvasH);
  sCtx.restore();

  ctx.drawImage(cachedSuitMaskScratch, 0, 0);
}

/**
 * Renders the front or rear suit layer directly onto a target canvas at exact normalized coordinates,
 * applying optional manual touchup erase mask (used for live Suit-aware Manual Touchup overlay).
 */
export function renderSuitLayerToCanvas(
  targetCanvas: HTMLCanvasElement,
  suit: ProcessedSuit | null,
  transform: SuitTransform,
  layer: 'front' | 'back',
  suitEraseMask?: HTMLCanvasElement | null
) {
  const ctx = targetCanvas.getContext('2d');
  if (!ctx || targetCanvas.width === 0 || targetCanvas.height === 0) return;
  ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
  if (!suit) return;

  const srcLayer = layer === 'back' ? suit.backCanvas : suit.frontCanvas;
  if (!srcLayer) return;

  const box = getSuitFrameBox(targetCanvas.width, targetCanvas.height, suit, transform);
  drawMaskedSuitLayer(
    ctx,
    targetCanvas.width,
    targetCanvas.height,
    srcLayer,
    box,
    suit,
    transform,
    layer === 'front',
    suitEraseMask
  );
}

/**
 * Composites background-aware rear collar, subject (with optional clean old-shoulder masking),
 * and front photorealistic suit (with optional manual suit erase mask) onto the target canvas.
 */
export function compositeSubjectWithSuit(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  subjectCanvas: HTMLCanvasElement,
  suit: ProcessedSuit | null,
  transform: SuitTransform,
  hasCutoutSubject: boolean,
  suitEraseMask?: HTMLCanvasElement | null
) {
  if (!suit) {
    ctx.drawImage(subjectCanvas, 0, 0, canvasW, canvasH);
    return;
  }

  const box = getSuitFrameBox(canvasW, canvasH, suit, transform);

  // 1. Rear collar band goes BEHIND the user's neck when background is removed
  if (hasCutoutSubject && suit.backCanvas) {
    drawMaskedSuitLayer(ctx, canvasW, canvasH, suit.backCanvas, box, suit, transform, false, suitEraseMask);
  }

  // 2. Subject layer (optionally mask out protruding wide original shoulders below collar line)
  if (hasCutoutSubject && transform.hideOldClothes) {
    const maskedSubject = document.createElement('canvas');
    maskedSubject.width = canvasW;
    maskedSubject.height = canvasH;
    const mCtx = maskedSubject.getContext('2d');
    if (mCtx) {
      mCtx.drawImage(subjectCanvas, 0, 0, canvasW, canvasH);

      // Build shoulder erase region on a dedicated mask so any area where the user
      // manually erased the suit (e.g. long hair, beard, scarf over lapels) preserves the subject
      cachedHideClothesMask = getReusableCanvas(cachedHideClothesMask, canvasW, canvasH);
      const cutCtx = cachedHideClothesMask.getContext('2d');
      if (cutCtx) {
        cutCtx.clearRect(0, 0, canvasW, canvasH);
        cutCtx.save();
        cutCtx.fillStyle = '#000000';
        cutCtx.translate(box.anchorX, box.anchorY);
        if (transform.rotation !== 0) {
          cutCtx.rotate((transform.rotation * Math.PI) / 180);
        }

        const cutOffsetY = (transform.neckCutOffset / 100) * canvasH;
        // Keep a generous protected neck & collarbone zone so subject's neck is never clipped
        const neckHalfW = Math.max(box.width * suit.neckWidthNorm * 0.72, canvasW * 0.165);
        const slopeDrop = box.height * 0.11;
        const deepBottom = Math.max(canvasH * 1.6, box.height * 1.6);
        const farSide = Math.max(canvasW * 1.6, box.width * 1.6);

        // Left shoulder exterior erase region (smooth sloped collar-to-shoulder boundary, keeps full neck width)
        cutCtx.beginPath();
        cutCtx.moveTo(-neckHalfW, cutOffsetY + slopeDrop * 0.45);
        cutCtx.quadraticCurveTo(-neckHalfW * 1.45, cutOffsetY + slopeDrop * 0.8, -farSide, cutOffsetY + slopeDrop * 0.95);
        cutCtx.lineTo(-farSide, deepBottom);
        cutCtx.lineTo(-neckHalfW * 0.96, deepBottom);
        cutCtx.closePath();
        cutCtx.fill();

        // Right shoulder exterior erase region
        cutCtx.beginPath();
        cutCtx.moveTo(neckHalfW, cutOffsetY + slopeDrop * 0.45);
        cutCtx.quadraticCurveTo(neckHalfW * 1.45, cutOffsetY + slopeDrop * 0.8, farSide, cutOffsetY + slopeDrop * 0.95);
        cutCtx.lineTo(farSide, deepBottom);
        cutCtx.lineTo(neckHalfW * 0.96, deepBottom);
        cutCtx.closePath();
        cutCtx.fill();

        // Erase any old torso hanging below the bottom hem of the suit
        const suitBottomLocalY = (1 - suit.collarAnchorNormY) * box.height - 2;
        cutCtx.fillRect(-farSide, suitBottomLocalY, farSide * 2, deepBottom);
        cutCtx.restore();

        // Preserve subject pixels wherever the user explicitly erased the suit
        if (suitEraseMask && suitEraseMask.width > 0 && suitEraseMask.height > 0) {
          cutCtx.save();
          cutCtx.globalCompositeOperation = 'destination-out';
          cutCtx.imageSmoothingEnabled = true;
          cutCtx.imageSmoothingQuality = 'high';
          cutCtx.drawImage(suitEraseMask, 0, 0, canvasW, canvasH);
          cutCtx.restore();
        }

        mCtx.save();
        mCtx.globalCompositeOperation = 'destination-out';
        mCtx.drawImage(cachedHideClothesMask, 0, 0);
        mCtx.restore();
      }

      ctx.drawImage(maskedSubject, 0, 0);
    } else {
      ctx.drawImage(subjectCanvas, 0, 0, canvasW, canvasH);
    }
  } else {
    ctx.drawImage(subjectCanvas, 0, 0, canvasW, canvasH);
  }

  // 3. Front tailored suit + shirt collar + tie drawn cleanly over torso
  drawMaskedSuitLayer(ctx, canvasW, canvasH, suit.frontCanvas, box, suit, transform, true, suitEraseMask);
}
