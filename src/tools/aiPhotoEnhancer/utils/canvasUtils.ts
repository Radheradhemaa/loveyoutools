import type { DetectedFace, FitMode, ImageAnalysis, PadStyle } from '../types';

/**
 * Loads an image file into an HTMLCanvasElement with automatic EXIF orientation correction.
 */
export async function loadImageOrientedCanvas(
  file: File
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number; orientationCorrected: boolean }> {
  // Modern browsers support createImageBitmap({ imageOrientation: 'from-image' })
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        bitmap.close();
        throw new Error('Could not initialize 2D canvas context.');
      }
      ctx.drawImage(bitmap, 0, 0);
      const w = bitmap.width;
      const h = bitmap.height;
      bitmap.close();
      return { canvas, width: w, height: h, orientationCorrected: true };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image. The file may be corrupted.'));
      el.src = url;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Could not initialize 2D canvas context.');
    ctx.drawImage(img, 0, 0);
    return { canvas, width: w, height: h, orientationCorrected: false };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

/**
 * Stepped high-quality resize prevents moire and aliasing when downscaling by >2×
 * (for example, from 4× Real-ESRGAN intermediate down to 2440×2578).
 */
export function drawSteppedResize(
  src: HTMLCanvasElement,
  targetW: number,
  targetH: number
): HTMLCanvasElement {
  const w = Math.max(1, Math.round(targetW));
  const h = Math.max(1, Math.round(targetH));
  if (src.width === w && src.height === h) {
    const copy = createCanvas(w, h);
    const ctx = copy.getContext('2d', { willReadFrequently: true });
    if (ctx) ctx.drawImage(src, 0, 0);
    return copy;
  }

  let cur: HTMLCanvasElement = src;
  let curW = src.width;
  let curH = src.height;
  const temps: HTMLCanvasElement[] = [];

  // Halve iteratively when shrinking sharply
  while (curW * 0.5 > w && curH * 0.5 > h) {
    const nextW = Math.max(w, Math.round(curW * 0.5));
    const nextH = Math.max(h, Math.round(curH * 0.5));
    const step = createCanvas(nextW, nextH);
    const sctx = step.getContext('2d');
    if (!sctx) break;
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(cur, 0, 0, curW, curH, 0, 0, nextW, nextH);
    temps.push(step);
    cur = step;
    curW = nextW;
    curH = nextH;
  }

  const out = createCanvas(w, h);
  const octx = out.getContext('2d', { willReadFrequently: true });
  if (octx) {
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(cur, 0, 0, curW, curH, 0, 0, w, h);
  }

  // Free intermediate step canvases immediately
  for (const t of temps) {
    t.width = 0;
    t.height = 0;
  }
  return out;
}

/**
 * Computes image sharpness (Laplacian variance proxy), noise floor, and brightness.
 * Runs quickly on a downscaled analysis thumbnail (<= 320px).
 */
export function analyzeImageData(canvas: HTMLCanvasElement): ImageAnalysis {
  const w = canvas.width;
  const h = canvas.height;
  const sampleMax = 320;
  const scale = Math.min(1, sampleMax / Math.max(w, h));
  const sw = Math.max(8, Math.round(w * scale));
  const sh = Math.max(8, Math.round(h * scale));
  const thumb = createCanvas(sw, sh);
  const ctx = thumb.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      width: w,
      height: h,
      aspectRatio: w / Math.max(1, h),
      megapixels: (w * h) / 1_000_000,
      sharpnessScore: 50,
      noiseEstimate: 20,
      avgBrightness: 128,
      isLowRes: Math.max(w, h) < 900,
      isBlurry: false,
      isNoisy: false,
    };
  }
  ctx.drawImage(canvas, 0, 0, sw, sh);
  const data = ctx.getImageData(0, 0, sw, sh).data;
  thumb.width = 0;
  thumb.height = 0;

  const luma = new Float32Array(sw * sh);
  let brightnessSum = 0;
  for (let i = 0; i < sw * sh; i++) {
    const l = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    luma[i] = l;
    brightnessSum += l;
  }

  let lapSum = 0;
  let lapSqSum = 0;
  let lapCount = 0;
  const diffs: number[] = [];

  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const idx = y * sw + x;
      const center = luma[idx];
      const lap = -4 * center + luma[idx - 1] + luma[idx + 1] + luma[idx - sw] + luma[idx + sw];
      lapSum += lap;
      lapSqSum += lap * lap;
      lapCount++;

      // High-frequency noise proxy on flat-ish regions
      const gx = Math.abs(luma[idx + 1] - luma[idx - 1]);
      const gy = Math.abs(luma[idx + sw] - luma[idx - sw]);
      if (gx < 18 && gy < 18) {
        diffs.push(Math.abs(lap));
      }
    }
  }

  const meanLap = lapCount > 0 ? lapSum / lapCount : 0;
  const lapVar = lapCount > 0 ? lapSqSum / lapCount - meanLap * meanLap : 0;
  const avgDiff = diffs.length > 0 ? diffs.reduce((a, b) => a + b, 0) / diffs.length : 0;

  const sharpnessScore = Math.max(0, Math.min(100, Math.round((Math.sqrt(Math.max(0, lapVar)) / 42) * 100)));
  const noiseEstimate = Math.max(0, Math.min(100, Math.round(avgDiff * 4.5)));
  const avgBrightness = Math.round(brightnessSum / (sw * sh));

  return {
    width: w,
    height: h,
    aspectRatio: w / Math.max(1, h),
    megapixels: (w * h) / 1_000_000,
    sharpnessScore,
    noiseEstimate,
    avgBrightness,
    isLowRes: Math.max(w, h) < 1000 || w < 900 || h < 900,
    isBlurry: sharpnessScore < 32,
    isNoisy: noiseEstimate > 38,
  };
}

/**
 * Computes Smart Crop rectangle in source space that keeps all detected faces
 * comfortably framed (generous headroom above eyes, preserving shoulders where possible).
 */
export function computeSmartCropRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  faces: DetectedFace[]
): { sx: number; sy: number; sw: number; sh: number } {
  const srcRatio = srcW / srcH;
  const dstRatio = dstW / dstH;

  let sw = srcW;
  let sh = srcH;
  if (srcRatio > dstRatio) {
    sw = srcH * dstRatio;
    sh = srcH;
  } else {
    sw = srcW;
    sh = srcW / dstRatio;
  }

  // Default centered crop when no faces are found
  if (!faces.length) {
    return {
      sx: (srcW - sw) * 0.5,
      sy: (srcH - sh) * 0.5,
      sw,
      sh,
    };
  }

  // Bounding union of all detected faces with protective headroom + shoulder margin
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const f of faces) {
    const padX = f.box.width * 0.38;
    const padTop = f.box.height * 0.55; // Headroom above forehead/hair
    const padBottom = f.box.height * 0.9; // Preserve chin, neck & shoulders
    minX = Math.min(minX, f.box.x - padX);
    minY = Math.min(minY, f.box.y - padTop);
    maxX = Math.max(maxX, f.box.x + f.box.width + padX);
    maxY = Math.max(maxY, f.box.y + f.box.height + padBottom);
  }

  minX = Math.max(0, minX);
  minY = Math.max(0, minY);
  maxX = Math.min(srcW, maxX);
  maxY = Math.min(srcH, maxY);

  const unionW = maxX - minX;
  const unionH = maxY - minY;
  const centerX = (minX + maxX) * 0.5;
  // Bias slightly upward so heads are never chopped
  const centerY = minY + unionH * 0.42;

  // If the group of faces is wider or taller than the default crop, pull out smoothly
  if (unionW > sw || unionH > sh) {
    const neededW = Math.max(sw, unionW, unionH * dstRatio);
    const neededH = neededW / dstRatio;
    if (neededW <= srcW && neededH <= srcH) {
      sw = neededW;
      sh = neededH;
    }
  }

  let sx = centerX - sw * 0.5;
  let sy = centerY - sh * 0.42;

  // Clamp strictly within image bounds
  sx = Math.max(0, Math.min(srcW - sw, sx));
  sy = Math.max(0, Math.min(srcH - sh, sy));

  return { sx, sy, sw, sh };
}

/**
 * Renders the enhanced canvas onto an EXACT targetW × targetH canvas (default 2440 × 2578)
 * using Fit (preserve all + padding), Fill (center cover crop), or Smart Crop (face-aware).
 */
export function fitCanvasToExactResolution(
  src: HTMLCanvasElement,
  targetW: number,
  targetH: number,
  fitMode: FitMode,
  padStyle: PadStyle,
  facesInSrcCoords: DetectedFace[]
): HTMLCanvasElement {
  const out = createCanvas(targetW, targetH);
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Failed to create final output canvas.');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const srcW = src.width;
  const srcH = src.height;

  if (fitMode === 'fit') {
    // Draw padding backdrop first
    if (padStyle === 'blur') {
      const bgScale = Math.max(targetW / srcW, targetH / srcH);
      const bgW = srcW * bgScale;
      const bgH = srcH * bgScale;
      const bgX = (targetW - bgW) * 0.5;
      const bgY = (targetH - bgH) * 0.5;
      // Blur on a small offscreen canvas for speed + silky bokeh
      const small = createCanvas(Math.max(32, Math.round(targetW / 16)), Math.max(32, Math.round(targetH / 16)));
      const sctx = small.getContext('2d');
      if (sctx) {
        sctx.filter = 'blur(8px)';
        sctx.drawImage(src, bgX / 16, bgY / 16, bgW / 16, bgH / 16);
        sctx.filter = 'none';
        ctx.drawImage(small, 0, 0, small.width, small.height, 0, 0, targetW, targetH);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
        ctx.fillRect(0, 0, targetW, targetH);
      }
      small.width = 0;
      small.height = 0;
    } else if (padStyle === 'black') {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, targetW, targetH);
    } else if (padStyle === 'neutral') {
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(0, 0, targetW, targetH);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
    }

    const scale = Math.min(targetW / srcW, targetH / srcH);
    const drawW = Math.round(srcW * scale);
    const drawH = Math.round(srcH * scale);
    const drawX = Math.round((targetW - drawW) * 0.5);
    const drawY = Math.round((targetH - drawH) * 0.5);

    const resized = drawSteppedResize(src, drawW, drawH);
    ctx.drawImage(resized, drawX, drawY);
    resized.width = 0;
    resized.height = 0;
    return out;
  }

  // Fill or Smart Crop (preserve exact proportions, zero distortion)
  const crop =
    fitMode === 'smart-crop'
      ? computeSmartCropRect(srcW, srcH, targetW, targetH, facesInSrcCoords)
      : computeSmartCropRect(srcW, srcH, targetW, targetH, []);

  // Extract cropped region cleanly, then stepped-resize to exact targetW × targetH
  const cw = Math.max(1, Math.round(crop.sw));
  const ch = Math.max(1, Math.round(crop.sh));
  const cropped = createCanvas(cw, ch);
  const cctx = cropped.getContext('2d', { willReadFrequently: true });
  if (cctx) {
    cctx.imageSmoothingEnabled = true;
    cctx.imageSmoothingQuality = 'high';
    cctx.drawImage(src, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, cw, ch);
  }

  const finalResized = drawSteppedResize(cropped, targetW, targetH);
  cropped.width = 0;
  cropped.height = 0;
  ctx.drawImage(finalResized, 0, 0);
  finalResized.width = 0;
  finalResized.height = 0;

  return out;
}

/**
 * Generates a downscaled preview JPEG/WebP URL for ultra-snappy before/after slider interaction
 * while keeping the exact full 2440×2578 canvas ready for export.
 */
export async function createPreviewBlob(
  canvas: HTMLCanvasElement,
  maxEdge = 1600
): Promise<Blob> {
  const longest = Math.max(canvas.width, canvas.height);
  const target =
    longest > maxEdge
      ? drawSteppedResize(
          canvas,
          Math.round((canvas.width / longest) * maxEdge),
          Math.round((canvas.height / longest) * maxEdge)
        )
      : canvas;

  try {
    const blob = await new Promise<Blob>((resolve, reject) => {
      target.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to create preview image.'))),
        'image/png'
      );
    });
    return blob;
  } finally {
    if (target !== canvas) {
      target.width = 0;
      target.height = 0;
    }
  }
}
