import type {
  BackgroundTransform,
  BrushConfig,
  GradientConfig,
  MaskRefineConfig,
  PhotoEditState,
  ShadowConfig,
  SubjectTransform,
} from './types';

export interface MaskBuffer {
  width: number;
  height: number;
  alpha: Uint8ClampedArray;
}

/**
 * Loads an HTMLImageElement cleanly with CORS skip for data:/blob: URLs.
 */
export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = src;
  });
}

/**
 * Extracts a full-resolution or scaled grayscale alpha mask from a transparent cutout Blob.
 */
export async function extractAlphaMaskFromBlob(
  blob: Blob,
  targetW: number,
  targetH: number
): Promise<MaskBuffer> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImageElement(url);
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D unavailable');
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const data = ctx.getImageData(0, 0, targetW, targetH).data;
    const alpha = new Uint8ClampedArray(targetW * targetH);
    for (let i = 0; i < alpha.length; i++) {
      alpha[i] = data[i * 4 + 3];
    }
    return { width: targetW, height: targetH, alpha };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function createFullOpaqueMask(width: number, height: number): MaskBuffer {
  const alpha = new Uint8ClampedArray(width * height);
  alpha.fill(255);
  return { width, height, alpha };
}

/**
 * Paints a soft or hard brush dab/stroke directly onto the alpha mask buffer.
 * Coordinates are in mask pixel space.
 */
export function paintMaskLine(
  mask: MaskBuffer,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  brush: BrushConfig,
  scaleFactor = 1
): boolean {
  if (brush.mode === 'none') return false;
  const radius = Math.max(2, (brush.size * 0.5) * scaleFactor);
  const hardness = Math.max(0, Math.min(1, brush.hardness / 100));
  const opacity = Math.max(0.05, Math.min(1, brush.opacity / 100));
  const targetVal = brush.mode === 'restore' ? 255 : 0;

  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const step = Math.max(1, radius * 0.25);
  const steps = Math.max(1, Math.ceil(dist / step));

  const w = mask.width;
  const h = mask.height;
  const alpha = mask.alpha;
  const rSq = radius * radius;
  let changed = false;

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const cx = x0 + dx * t;
    const cy = y0 + dy * t;
    const minX = Math.max(0, Math.floor(cx - radius));
    const maxX = Math.min(w - 1, Math.ceil(cx + radius));
    const minY = Math.max(0, Math.floor(cy - radius));
    const maxY = Math.min(h - 1, Math.ceil(cy + radius));

    for (let y = minY; y <= maxY; y++) {
      const oy = y - cy;
      const oySq = oy * oy;
      const rowOffset = y * w;
      for (let x = minX; x <= maxX; x++) {
        const ox = x - cx;
        const dSq = ox * ox + oySq;
        if (dSq > rSq) continue;
        const normD = Math.sqrt(dSq) / radius;
        let falloff = 1;
        if (hardness < 0.99 && normD > hardness) {
          const u = (1 - normD) / Math.max(0.001, 1 - hardness);
          falloff = u * u * (3 - 2 * u);
        }
        const blend = Math.min(1, falloff * opacity);
        if (blend <= 0.004) continue;
        const idx = rowOffset + x;
        const prev = alpha[idx];
        const next = Math.round(prev + (targetVal - prev) * blend);
        if (next !== prev) {
          alpha[idx] = next;
          changed = true;
        }
      }
    }
  }
  return changed;
}

/**
 * Fast separable box blur on a single-channel byte array.
 */
function boxBlurChannel(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  radius: number
): Uint8ClampedArray {
  const r = Math.max(1, Math.min(24, Math.round(radius)));
  const tmp = new Uint8ClampedArray(w * h);
  const dst = new Uint8ClampedArray(w * h);
  const win = r * 2 + 1;

  // Horizontal pass
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let k = -r; k <= r; k++) {
      const x = k < 0 ? 0 : k >= w ? w - 1 : k;
      sum += src[row + x];
    }
    for (let x = 0; x < w; x++) {
      tmp[row + x] = (sum / win + 0.5) | 0;
      const outX = x - r;
      const inX = x + r + 1;
      sum -= src[row + (outX < 0 ? 0 : outX)];
      sum += src[row + (inX >= w ? w - 1 : inX)];
    }
  }

  // Vertical pass
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) {
      const y = k < 0 ? 0 : k >= h ? h - 1 : k;
      sum += tmp[y * w + x];
    }
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = (sum / win + 0.5) | 0;
      const outY = y - r;
      const inY = y + r + 1;
      sum -= tmp[(outY < 0 ? 0 : outY) * w + x];
      sum += tmp[(inY >= h ? h - 1 : inY) * w + x];
    }
  }
  return dst;
}

/**
 * Separable morphological dilate (expand > 0) or erode (expand < 0).
 */
function morphChannel(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  amount: number
): Uint8ClampedArray {
  const r = Math.min(12, Math.abs(Math.round(amount)));
  if (r === 0) return src;
  const isDilate = amount > 0;
  const tmp = new Uint8ClampedArray(w * h);
  const dst = new Uint8ClampedArray(w * h);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w - 1, x + r);
      let best = isDilate ? 0 : 255;
      for (let kx = x0; kx <= x1; kx++) {
        const v = src[row + kx];
        if (isDilate ? v > best : v < best) best = v;
      }
      tmp[row + x] = best;
    }
  }

  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h - 1, y + r);
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let best = isDilate ? 0 : 255;
      for (let ky = y0; ky <= y1; ky++) {
        const v = tmp[ky * w + x];
        if (isDilate ? v > best : v < best) best = v;
      }
      dst[row + x] = best;
    }
  }
  return dst;
}

/**
 * Produces a refined alpha channel with Expand/Contract, Smooth Edges, and Feather.
 */
export function computeRefinedAlpha(
  mask: MaskBuffer,
  refine: MaskRefineConfig
): Uint8ClampedArray {
  let out: Uint8ClampedArray = new Uint8ClampedArray(mask.alpha);
  const { width: w, height: h } = mask;

  if (Math.round(refine.expand) !== 0) {
    out = morphChannel(out, w, h, refine.expand);
  }
  if (refine.smooth > 0) {
    // Thresholded soft smooth removes jagged stair-stepping along hair/clothes edges
    const smoothed = boxBlurChannel(out, w, h, Math.max(1, refine.smooth * 0.55));
    for (let i = 0; i < out.length; i++) {
      const v = smoothed[i];
      if (v <= 105) out[i] = Math.max(0, Math.round(v * 0.5));
      else if (v >= 150) out[i] = Math.min(255, Math.round(150 + (v - 150) * 1.15));
      else out[i] = Math.round(((v - 105) / 45) * 255);
    }
  }
  if (refine.feather > 0.25) {
    out = boxBlurChannel(out, w, h, refine.feather);
  }
  return out;
}

/**
 * Builds a clean cutout canvas combining original RGB pixels, refined alpha mask,
 * edge halo color decontamination, and optional subtle ambient color matching.
 */
export function buildCutoutCanvas(
  origCanvas: HTMLCanvasElement,
  mask: MaskBuffer,
  refine: MaskRefineConfig,
  edgeBlendPct: number,
  colorMatchPct: number,
  bgTintRgb: [number, number, number] | null
): HTMLCanvasElement {
  const w = origCanvas.width;
  const h = origCanvas.height;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const ctx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return outCanvas;

  ctx.drawImage(origCanvas, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const pixels = imgData.data;

  // Resample refined mask if dimensions differ (e.g., exporting at full original resolution)
  let refined: Uint8ClampedArray;
  if (mask.width === w && mask.height === h) {
    refined = computeRefinedAlpha(mask, refine);
  } else {
    const tmpMask = document.createElement('canvas');
    tmpMask.width = mask.width;
    tmpMask.height = mask.height;
    const tCtx = tmpMask.getContext('2d');
    if (tCtx) {
      const mData = tCtx.createImageData(mask.width, mask.height);
      const baseAlpha = computeRefinedAlpha(mask, refine);
      for (let i = 0; i < baseAlpha.length; i++) {
        const p = i * 4;
        mData.data[p] = 255;
        mData.data[p + 1] = 255;
        mData.data[p + 2] = 255;
        mData.data[p + 3] = baseAlpha[i];
      }
      tCtx.putImageData(mData, 0, 0);

      const scaled = document.createElement('canvas');
      scaled.width = w;
      scaled.height = h;
      const sCtx = scaled.getContext('2d', { willReadFrequently: true });
      if (sCtx) {
        sCtx.imageSmoothingEnabled = true;
        sCtx.imageSmoothingQuality = 'high';
        sCtx.drawImage(tmpMask, 0, 0, w, h);
        const sd = sCtx.getImageData(0, 0, w, h).data;
        refined = new Uint8ClampedArray(w * h);
        for (let i = 0; i < refined.length; i++) refined[i] = sd[i * 4 + 3];
      } else {
        refined = new Uint8ClampedArray(w * h).fill(255);
      }
    } else {
      refined = new Uint8ClampedArray(w * h).fill(255);
    }
  }

  const decontam = Math.max(0, Math.min(1, refine.decontaminate / 100));
  const edgeBlend = Math.max(0, Math.min(1, edgeBlendPct / 100));
  const colorMatch = Math.max(0, Math.min(1, colorMatchPct / 100));

  for (let i = 0; i < refined.length; i++) {
    pixels[i * 4 + 3] = refined[i];
  }

  // Edge color decontamination + background edge bleed prevention
  if (decontam > 0.05 || (edgeBlend > 0.05 && bgTintRgb)) {
    const tint = bgTintRgb;
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = row + x;
        const a = refined[idx];
        if (a <= 4 || a >= 250) continue;
        const p = idx * 4;

        if (decontam > 0.05) {
          let sumR = 0;
          let sumG = 0;
          let sumB = 0;
          let weight = 0;
          for (let oy = -2; oy <= 2; oy += 2) {
            const ny = y + oy;
            if (ny < 0 || ny >= h) continue;
            for (let ox = -2; ox <= 2; ox += 2) {
              const nx = x + ox;
              if (nx < 0 || nx >= w) continue;
              const ni = ny * w + nx;
              const na = refined[ni];
              if (na > 220) {
                const np = ni * 4;
                sumR += pixels[np];
                sumG += pixels[np + 1];
                sumB += pixels[np + 2];
                weight++;
              }
            }
          }
          if (weight > 0) {
            const k = decontam * (1 - a / 255) * 0.78;
            pixels[p] = Math.round(pixels[p] + (sumR / weight - pixels[p]) * k);
            pixels[p + 1] = Math.round(pixels[p + 1] + (sumG / weight - pixels[p + 1]) * k);
            pixels[p + 2] = Math.round(pixels[p + 2] + (sumB / weight - pixels[p + 2]) * k);
          }
        }

        if (edgeBlend > 0.05 && tint) {
          const eb = edgeBlend * (1 - a / 255) * 0.42;
          pixels[p] = Math.round(pixels[p] + (tint[0] - pixels[p]) * eb);
          pixels[p + 1] = Math.round(pixels[p + 1] + (tint[1] - pixels[p + 1]) * eb);
          pixels[p + 2] = Math.round(pixels[p + 2] + (tint[2] - pixels[p + 2]) * eb);
        }
      }
    }
  }

  // Subtle ambient color matching across the subject
  if (colorMatch > 0.05 && bgTintRgb) {
    const k = colorMatch * 0.16;
    for (let i = 0; i < refined.length; i++) {
      if (refined[i] === 0) continue;
      const p = i * 4;
      pixels[p] = Math.round(pixels[p] + (bgTintRgb[0] - pixels[p]) * k);
      pixels[p + 1] = Math.round(pixels[p + 1] + (bgTintRgb[1] - pixels[p + 1]) * k);
      pixels[p + 2] = Math.round(pixels[p + 2] + (bgTintRgb[2] - pixels[p + 2]) * k);
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return outCanvas;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return [255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function sampleBackgroundTint(
  state: Pick<PhotoEditState, 'bgKind' | 'solidColor' | 'gradient'>,
  bgSource: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement | null
): [number, number, number] | null {
  if (state.bgKind === 'transparent') return null;
  if (state.bgKind === 'color') return hexToRgb(state.solidColor);
  if (state.bgKind === 'gradient') {
    const a = hexToRgb(state.gradient.color1);
    const b = hexToRgb(state.gradient.color2);
    return [
      Math.round((a[0] + b[0]) * 0.5),
      Math.round((a[1] + b[1]) * 0.5),
      Math.round((a[2] + b[2]) * 0.5),
    ];
  }
  if (!bgSource) return null;
  try {
    const c = document.createElement('canvas');
    c.width = 8;
    c.height = 8;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bgSource, 0, 0, 8, 8);
    const data = ctx.getImageData(0, 0, 8, 8).data;
    let r = 0;
    let g = 0;
    let b = 0;
    const count = 64;
    for (let i = 0; i < data.length; i += 4) {
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
    }
    return [Math.round(r / count), Math.round(g / count), Math.round(b / count)];
  } catch {
    return null;
  }
}

export function drawGradientBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  gradient: GradientConfig,
  opacity = 1
): void {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
  let fill: CanvasGradient;
  if (gradient.type === 'radial') {
    const r = Math.hypot(w, h) * 0.52;
    fill = ctx.createRadialGradient(w * 0.5, h * 0.45, 0, w * 0.5, h * 0.5, r);
  } else {
    const rad = ((gradient.angle - 90) * Math.PI) / 180;
    const halfDiag = Math.hypot(w, h) * 0.5;
    const cx = w * 0.5;
    const cy = h * 0.5;
    fill = ctx.createLinearGradient(
      cx - Math.cos(rad) * halfDiag,
      cy - Math.sin(rad) * halfDiag,
      cx + Math.cos(rad) * halfDiag,
      cy + Math.sin(rad) * halfDiag
    );
  }
  fill.addColorStop(0, gradient.color1);
  if (gradient.useThirdStop && gradient.color3) {
    fill.addColorStop(0.5, gradient.color2);
    fill.addColorStop(1, gradient.color3);
  } else {
    fill.addColorStop(1, gradient.color2);
  }
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

export function drawMediaBackground(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  dstW: number,
  dstH: number,
  transform: BackgroundTransform,
  crop?: { x: number; y: number; w: number; h: number } | null
): void {
  const natW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth || source.width
        : source.width;
  const natH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight || source.height
        : source.height;
  if (natW <= 0 || natH <= 0) return;

  const sx = crop ? crop.x * natW : 0;
  const sy = crop ? crop.y * natH : 0;
  const sw = crop ? crop.w * natW : natW;
  const sh = crop ? crop.h * natH : natH;

  let drawW = dstW;
  let drawH = dstH;
  if (transform.fit === 'cover') {
    const srcRatio = sw / sh;
    const dstRatio = dstW / dstH;
    if (srcRatio > dstRatio) {
      drawH = dstH;
      drawW = dstH * srcRatio;
    } else {
      drawW = dstW;
      drawH = dstW / srcRatio;
    }
  } else if (transform.fit === 'contain') {
    const srcRatio = sw / sh;
    const dstRatio = dstW / dstH;
    if (srcRatio > dstRatio) {
      drawW = dstW;
      drawH = dstW / srcRatio;
    } else {
      drawH = dstH;
      drawW = dstH * srcRatio;
    }
  }

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, transform.opacity / 100));
  const filters: string[] = [];
  if (transform.blur > 0) filters.push(`blur(${transform.blur}px)`);
  if (transform.brightness !== 100) filters.push(`brightness(${transform.brightness}%)`);
  if (transform.contrast !== 100) filters.push(`contrast(${transform.contrast}%)`);
  if (filters.length > 0) ctx.filter = filters.join(' ');

  ctx.translate(
    dstW * 0.5 + (transform.x / 100) * dstW,
    dstH * 0.5 + (transform.y / 100) * dstH
  );
  if (transform.rotation !== 0) {
    ctx.rotate((transform.rotation * Math.PI) / 180);
  }
  const bleedScale = transform.blur > 0 ? 1 + (transform.blur / Math.max(dstW, dstH)) * 2.4 : 1;
  ctx.scale(transform.scale * bleedScale, transform.scale * bleedScale);
  ctx.drawImage(source, sx, sy, sw, sh, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
  ctx.restore();
}

export function drawSubjectWithShadow(
  ctx: CanvasRenderingContext2D,
  subjectCanvas: HTMLCanvasElement,
  dstW: number,
  dstH: number,
  subject: SubjectTransform,
  shadow: ShadowConfig
): void {
  const sw = subjectCanvas.width;
  const sh = subjectCanvas.height;
  if (sw <= 0 || sh <= 0) return;

  // Scale subject proportionally to fit the target canvas while keeping aspect ratio
  const fitRatio = Math.min(dstW / sw, dstH / sh);
  const baseW = sw * fitRatio;
  const baseH = sh * fitRatio;

  ctx.save();
  ctx.translate(
    dstW * 0.5 + (subject.x / 100) * dstW,
    dstH * 0.5 + (subject.y / 100) * dstH
  );
  if (subject.rotation !== 0) {
    ctx.rotate((subject.rotation * Math.PI) / 180);
  }
  ctx.scale(
    subject.scale * (subject.flipX ? -1 : 1),
    subject.scale * (subject.flipY ? -1 : 1)
  );
  ctx.globalAlpha = Math.max(0, Math.min(1, subject.opacity / 100));

  const filterParts: string[] = [];
  if (subject.brightness !== 100) filterParts.push(`brightness(${subject.brightness}%)`);
  if (subject.contrast !== 100) filterParts.push(`contrast(${subject.contrast}%)`);
  if (subject.saturation !== 100) filterParts.push(`saturate(${subject.saturation}%)`);
  if (subject.warmth > 0) filterParts.push(`sepia(${Math.min(45, subject.warmth * 0.85)}%)`);
  if (subject.warmth < 0) filterParts.push(`hue-rotate(${Math.max(-25, subject.warmth * 0.5)}deg)`);
  if (filterParts.length > 0) ctx.filter = filterParts.join(' ');

  if (shadow.enabled && shadow.opacity > 0) {
    const rad = ((shadow.angle - 90) * Math.PI) / 180;
    const scaleNorm = Math.max(0.25, Math.min(dstW, dstH) / 720);
    ctx.shadowOffsetX = Math.cos(rad) * shadow.distance * scaleNorm;
    ctx.shadowOffsetY = Math.sin(rad) * shadow.distance * scaleNorm;
    ctx.shadowBlur = shadow.blur * scaleNorm;
    const [r, g, b] = hexToRgb(shadow.color);
    ctx.shadowColor = `rgba(${r}, ${g}, ${b}, ${shadow.opacity / 100})`;
  }

  ctx.drawImage(subjectCanvas, -baseW * 0.5, -baseH * 0.5, baseW, baseH);
  ctx.restore();
}

/**
 * Full Photo Composite renderer used by both the live interactive canvas and full-resolution export.
 */
export function renderPhotoComposite(
  target: HTMLCanvasElement,
  origCanvas: HTMLCanvasElement,
  subjectCutout: HTMLCanvasElement,
  state: PhotoEditState,
  bgImageEl: HTMLImageElement | null
): void {
  const w = target.width;
  const h = target.height;
  const ctx = target.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, w, h);

  if (state.bgKind === 'color') {
    ctx.fillStyle = state.solidColor;
    ctx.fillRect(0, 0, w, h);
  } else if (state.bgKind === 'gradient') {
    drawGradientBackground(ctx, w, h, state.gradient, state.bgTransform.opacity / 100);
  } else if (state.bgKind === 'blur-original') {
    drawMediaBackground(ctx, origCanvas, w, h, {
      ...state.bgTransform,
      blur: Math.max(8, state.bgTransform.blur),
    });
  } else if (state.bgKind === 'image' && bgImageEl) {
    drawMediaBackground(ctx, bgImageEl, w, h, state.bgTransform, state.bgImageCrop);
  }

  drawSubjectWithShadow(ctx, subjectCutout, w, h, state.subject, state.shadow);
}
