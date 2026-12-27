/**
 * High-DPI, stepped-downscaling & studio-grade portrait retouch engine
 * for Passport Photo Maker Manual Touchup canvases.
 * All operations work on the native full-resolution offscreen workCanvas.
 */
let cachedStepCanvasA: HTMLCanvasElement | null = null;
let cachedStepCanvasB: HTMLCanvasElement | null = null;

/**
 * Computes razor-sharp display canvas dimensions so touchup previews never blur
 * below native quality on standard 1x displays while safely capping huge photos.
 */
export function computeCrispDisplaySize(
  nativeW: number,
  nativeH: number,
  cssW: number,
  cssH: number,
  maxEdge = 2400
): { targetW: number; targetH: number } {
  const safeNatW = Math.max(1, nativeW);
  const safeNatH = Math.max(1, nativeH);
  const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 3) : 1;
  const hiDpiFactor = Math.max(dpr, 2);
  const wantedScale = Math.max((cssW * hiDpiFactor) / safeNatW, (cssH * hiDpiFactor) / safeNatH);
  const zoomPastNativeScale = Math.max((cssW * dpr) / safeNatW, (cssH * dpr) / safeNatH);

  let scale = Math.max(Math.min(1, wantedScale), Math.min(2.5, zoomPastNativeScale));
  // Preserve 1:1 exact native pixels whenever the photo fits comfortably in GPU memory
  if (safeNatW <= 1600 && safeNatH <= 1600 && scale < 1) {
    scale = 1;
  }

  const limitScale = maxEdge / Math.max(1, safeNatW * scale, safeNatH * scale);
  if (limitScale < 1) scale *= limitScale;

  return {
    targetW: Math.max(1, Math.round(safeNatW * scale)),
    targetH: Math.max(1, Math.round(safeNatH * scale)),
  };
}

export function drawSteppedHighQuality(
  src: HTMLCanvasElement | HTMLImageElement,
  dst: HTMLCanvasElement,
  dstW: number,
  dstH: number
): void {
  const srcW = src instanceof HTMLImageElement ? (src.naturalWidth || src.width) : src.width;
  const srcH = src instanceof HTMLImageElement ? (src.naturalHeight || src.height) : src.height;
  if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) return;

  if (dst.width !== dstW) dst.width = dstW;
  if (dst.height !== dstH) dst.height = dstH;

  const dstCtx = dst.getContext('2d');
  if (!dstCtx) return;

  dstCtx.save();
  dstCtx.globalCompositeOperation = 'source-over';
  dstCtx.clearRect(0, 0, dstW, dstH);

  // Exact 1:1 lossless copy when native dimensions match — zero resampling blur
  if (srcW === dstW && srcH === dstH) {
    dstCtx.imageSmoothingEnabled = false;
    dstCtx.drawImage(src, 0, 0, dstW, dstH);
    dstCtx.restore();
    return;
  }

  dstCtx.imageSmoothingEnabled = true;
  dstCtx.imageSmoothingQuality = 'high';

  // Progressive 0.5x downscaling when source is > 2x larger than destination
  // prevents Chromium/Android single-pass bilinear aliasing & muddiness.
  if (srcW > dstW * 2 && srcH > dstH * 2) {
    let curSrc: HTMLCanvasElement | HTMLImageElement = src;
    let curW = srcW;
    let curH = srcH;

    if (!cachedStepCanvasA) cachedStepCanvasA = document.createElement('canvas');
    if (!cachedStepCanvasB) cachedStepCanvasB = document.createElement('canvas');
    let useA = true;

    while (curW * 0.5 > dstW && curH * 0.5 > dstH) {
      const nextW = Math.max(dstW, Math.round(curW * 0.5));
      const nextH = Math.max(dstH, Math.round(curH * 0.5));
      const target = useA ? cachedStepCanvasA : cachedStepCanvasB;
      if (target.width !== nextW) target.width = nextW;
      if (target.height !== nextH) target.height = nextH;
      const tCtx = target.getContext('2d');
      if (!tCtx) break;
      tCtx.globalCompositeOperation = 'source-over';
      tCtx.clearRect(0, 0, nextW, nextH);
      tCtx.imageSmoothingEnabled = true;
      tCtx.imageSmoothingQuality = 'high';
      tCtx.drawImage(curSrc, 0, 0, nextW, nextH);
      curSrc = target;
      curW = nextW;
      curH = nextH;
      useA = !useA;
    }

    dstCtx.drawImage(curSrc, 0, 0, dstW, dstH);
  } else {
    dstCtx.drawImage(src, 0, 0, dstW, dstH);
  }

  dstCtx.restore();
}

let cachedBrushStampCanvas: HTMLCanvasElement | null = null;

/**
 * Edge-safe, soft/partial-opacity Erase & Restore brush dot stamper.
 * Strictly clamps the source rect inside [0, srcW] x [0, srcH] so Restore
 * never fails or smears on image borders across iOS/Safari/Android/Desktop.
 */
export function stampSoftBrushDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  mode: 'erase' | 'restore',
  pattern: CanvasPattern | null,
  sourceEl: HTMLImageElement | HTMLCanvasElement | null = null,
  softnessPct = 0,
  opacityPct = 100
): void {
  const r = Math.max(1, radius);
  const alpha = Math.max(0.05, Math.min(1, opacityPct / 100));
  const soft = Math.max(0, Math.min(100, softnessPct)) / 100;

  // Hard 100% fast path for Erase only; Restore always uses clamped source rect when sourceEl exists
  if (mode === 'erase' && soft <= 0.02 && alpha >= 0.99) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,1)';
    ctx.fill();
    ctx.restore();
    return;
  }

  const innerR = Math.max(0, r * (1 - soft));

  if (mode === 'erase') {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    const grad = ctx.createRadialGradient(x, y, innerR, x, y, r);
    grad.addColorStop(0, `rgba(0,0,0,${alpha})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (!sourceEl) {
    if (pattern) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = pattern;
      ctx.fill();
      ctx.restore();
    }
    return;
  }

  const stampSize = Math.max(4, Math.ceil(r * 2) + 2);
  if (!cachedBrushStampCanvas) {
    cachedBrushStampCanvas = document.createElement('canvas');
  }
  const stamp = cachedBrushStampCanvas;
  if (stamp.width !== stampSize) stamp.width = stampSize;
  if (stamp.height !== stampSize) stamp.height = stampSize;
  const sCtx = stamp.getContext('2d');
  if (!sCtx) return;

  const srcW = sourceEl instanceof HTMLImageElement ? (sourceEl.naturalWidth || sourceEl.width) : sourceEl.width;
  const srcH = sourceEl instanceof HTMLImageElement ? (sourceEl.naturalHeight || sourceEl.height) : sourceEl.height;
  const dstW = ctx.canvas.width;
  const dstH = ctx.canvas.height;
  if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) return;

  const half = stampSize / 2;
  const dstLeft = x - half;
  const dstTop = y - half;
  const rawSx = (dstLeft / dstW) * srcW;
  const rawSy = (dstTop / dstH) * srcH;
  const rawSw = (stampSize / dstW) * srcW;
  const rawSh = (stampSize / dstH) * srcH;

  const sx = Math.max(0, rawSx);
  const sy = Math.max(0, rawSy);
  const sxEnd = Math.min(srcW, rawSx + rawSw);
  const syEnd = Math.min(srcH, rawSy + rawSh);
  const sw = sxEnd - sx;
  const sh = syEnd - sy;
  if (sw <= 0 || sh <= 0) return;

  const dx = ((sx - rawSx) / rawSw) * stampSize;
  const dy = ((sy - rawSy) / rawSh) * stampSize;
  const dw = (sw / rawSw) * stampSize;
  const dh = (sh / rawSh) * stampSize;

  sCtx.save();
  sCtx.globalCompositeOperation = 'source-over';
  sCtx.clearRect(0, 0, stampSize, stampSize);
  sCtx.imageSmoothingEnabled = true;
  sCtx.imageSmoothingQuality = 'high';
  sCtx.drawImage(sourceEl, sx, sy, sw, sh, dx, dy, dw, dh);
  sCtx.globalCompositeOperation = 'destination-in';
  if (soft <= 0.02 && alpha >= 0.99) {
    sCtx.beginPath();
    sCtx.arc(half, half, r, 0, Math.PI * 2);
    sCtx.fillStyle = 'rgba(0,0,0,1)';
    sCtx.fill();
  } else {
    const grad = sCtx.createRadialGradient(half, half, innerR, half, half, r);
    grad.addColorStop(0, `rgba(0,0,0,${alpha})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, stampSize, stampSize);
  }
  sCtx.restore();

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(stamp, dstLeft, dstTop);
  ctx.restore();
}

export function paintBrushSegment(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  lineW: number,
  mode: 'erase' | 'restore',
  pattern: CanvasPattern | null,
  sourceEl: HTMLImageElement | HTMLCanvasElement | null = null,
  softnessPct = 0,
  opacityPct = 100
): void {
  const r = Math.max(1, lineW / 2);
  if (mode === 'erase' && softnessPct <= 2 && opacityPct >= 99) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineWidth = lineW;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.stroke();
    ctx.restore();
    return;
  }

  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  const step = Math.max(1.5, r * 0.24);
  const steps = Math.max(1, Math.ceil(dist / step));
  const effectiveOpacity = opacityPct < 99 ? Math.max(10, opacityPct * 0.5) : 100;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    stampSoftBrushDot(
      ctx,
      x1 + dx * t,
      y1 + dy * t,
      r,
      mode,
      pattern,
      sourceEl,
      softnessPct,
      effectiveOpacity
    );
  }
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Perceptual color flood-fill magic eraser with anti-aliased feathered boundary.
 * Uses weighted RGB sensitivity so uneven studio walls/backdrops erase cleanly
 * without biting into hair, skin, or dark clothes.
 */
export function applyMagicEraseAt(
  workCanvas: HTMLCanvasElement,
  px: number,
  py: number,
  tolerance: number
): boolean {
  const w = workCanvas.width;
  const h = workCanvas.height;
  if (w <= 0 || h <= 0) return false;

  const sx = Math.max(0, Math.min(w - 1, Math.round(px)));
  const sy = Math.max(0, Math.min(h - 1, Math.round(py)));
  const ctx = workCanvas.getContext('2d');
  if (!ctx) return false;

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const seedIdx = (sy * w + sx) * 4;
  if (data[seedIdx + 3] < 10) return false;

  // Average a tiny 3x3 patch around seed to avoid single-pixel noise sensitivity
  let sr = 0, sg = 0, sb = 0, sCnt = 0;
  for (let oy = -1; oy <= 1; oy++) {
    const ny = sy + oy;
    if (ny < 0 || ny >= h) continue;
    for (let ox = -1; ox <= 1; ox++) {
      const nx = sx + ox;
      if (nx < 0 || nx >= w) continue;
      const nIdx = (ny * w + nx) * 4;
      if (data[nIdx + 3] >= 12) {
        sr += data[nIdx];
        sg += data[nIdx + 1];
        sb += data[nIdx + 2];
        sCnt++;
      }
    }
  }
  if (sCnt > 0) {
    sr /= sCnt;
    sg /= sCnt;
    sb /= sCnt;
  } else {
    sr = data[seedIdx];
    sg = data[seedIdx + 1];
    sb = data[seedIdx + 2];
  }

  // Perceptual weighted Euclidean distance: sqrt((2*dR^2 + 4*dG^2 + 3*dB^2) / 3)
  const maxDist = Math.max(12, tolerance * 3.1);
  const softDist = maxDist * 0.68;
  const maxDistSq = maxDist * maxDist;

  const total = w * h;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  const startCell = sy * w + sx;
  queue[tail++] = startCell;
  visited[startCell] = 1;

  let modified = 0;
  while (head < tail) {
    const cell = queue[head++];
    const idx = cell * 4;
    const a = data[idx + 3];
    if (a < 6) continue;

    const dr = data[idx] - sr;
    const dg = data[idx + 1] - sg;
    const db = data[idx + 2] - sb;
    const distSq = (2 * dr * dr + 4 * dg * dg + 3 * db * db) / 3;
    if (distSq > maxDistSq) continue;

    const dist = Math.sqrt(distSq);
    if (dist <= softDist) {
      data[idx + 3] = 0;
    } else {
      const keepFactor = (dist - softDist) / Math.max(1e-3, maxDist - softDist);
      data[idx + 3] = Math.min(a, Math.round(a * keepFactor * keepFactor * 0.72));
    }
    modified++;

    const cx = cell % w;
    const cy = (cell - cx) / w;
    if (cx > 0 && !visited[cell - 1]) { visited[cell - 1] = 1; queue[tail++] = cell - 1; }
    if (cx < w - 1 && !visited[cell + 1]) { visited[cell + 1] = 1; queue[tail++] = cell + 1; }
    if (cy > 0 && !visited[cell - w]) { visited[cell - w] = 1; queue[tail++] = cell - w; }
    if (cy < h - 1 && !visited[cell + w]) { visited[cell + w] = 1; queue[tail++] = cell + w; }
  }

  if (modified > 0) {
    ctx.putImageData(imgData, 0, 0);
    return true;
  }
  return false;
}

/**
 * Studio-grade, undetectable Acne, Pimple & Spot Healing.
 * Uses:
 * 1) Median + MAD outlier rejection on the clean skin ring (ignores hair, brows, lips, nostrils, adjacent spots).
 * 2) Ridge-regularized weighted 2D illumination plane + 8-sector smoothed harmonic boundary residual
 *    so curved cheeks, forehead highlights, and nose gradients blend with zero flat oval or seam.
 * 3) Variance-matched, cross-faded non-repeating pore micro-texture transferred from the cleanest skin donor
 *    so real camera sharpness & skin pores match seamlessly even at 400% zoom.
 * 4) Wide raised-cosine feathering so zero halo or edge ring is ever visible.
 */
export function applyAcneHealAt(
  workCanvas: HTMLCanvasElement,
  cx: number,
  cy: number,
  radius: number,
  strengthPct: number
): boolean {
  const ctx = workCanvas.getContext('2d');
  if (!ctx) return false;
  const w = workCanvas.width;
  const h = workCanvas.height;
  const r = Math.max(4, radius);
  const ringIn = Math.max(r + 1.5, r * 1.08);
  const ringOut = Math.min(Math.max(r * 2.6, r + 14), r + 52);

  const x0 = Math.max(0, Math.floor(cx - ringOut - 3));
  const y0 = Math.max(0, Math.floor(cy - ringOut - 3));
  const x1 = Math.min(w, Math.ceil(cx + ringOut + 3));
  const y1 = Math.min(h, Math.ceil(cy + ringOut + 3));
  const pw = x1 - x0;
  const ph = y1 - y0;
  if (pw < 5 || ph < 5) return false;

  const imgData = ctx.getImageData(x0, y0, pw, ph);
  const src = imgData.data;
  const out = new Uint8ClampedArray(src);
  const strength = Math.max(0.3, Math.min(1, strengthPct / 100));

  const ringInSq = ringIn * ringIn;
  const ringOutSq = ringOut * ringOut;
  const rSq = r * r;

  // 1. Collect ring pixels around the blemish
  const rawR: number[] = [];
  const rawG: number[] = [];
  const rawB: number[] = [];
  const rawRed: number[] = [];
  const rawY: number[] = [];
  const rawDx: number[] = [];
  const rawDy: number[] = [];
  const rawDist: number[] = [];
  const rawAng: number[] = [];

  const step = ringOut > 32 ? 2 : 1;
  for (let py = 0; py < ph; py += step) {
    const dy = y0 + py - cy;
    const dySq = dy * dy;
    if (dySq > ringOutSq) continue;
    for (let px = 0; px < pw; px += step) {
      const dx = x0 + px - cx;
      const dSq = dx * dx + dySq;
      if (dSq < ringInSq || dSq > ringOutSq) continue;
      const idx = (py * pw + px) * 4;
      if (src[idx + 3] < 190) continue;
      const pr = src[idx];
      const pg = src[idx + 1];
      const pb = src[idx + 2];
      rawR.push(pr);
      rawG.push(pg);
      rawB.push(pb);
      rawRed.push(pr - 0.5 * (pg + pb));
      rawY.push(0.299 * pr + 0.587 * pg + 0.114 * pb);
      rawDx.push(dx);
      rawDy.push(dy);
      rawDist.push(Math.sqrt(dSq));
      rawAng.push(Math.atan2(dy, dx));
    }
  }

  // Fallback near image or cutout borders
  if (rawR.length < 8) {
    for (let py = 0; py < ph; py += step) {
      const dy = y0 + py - cy;
      const dySq = dy * dy;
      for (let px = 0; px < pw; px += step) {
        const dx = x0 + px - cx;
        const dSq = dx * dx + dySq;
        if (dSq < rSq * 0.85 || dSq > ringOutSq) continue;
        const idx = (py * pw + px) * 4;
        if (src[idx + 3] < 180) continue;
        const pr = src[idx];
        const pg = src[idx + 1];
        const pb = src[idx + 2];
        rawR.push(pr);
        rawG.push(pg);
        rawB.push(pb);
        rawRed.push(pr - 0.5 * (pg + pb));
        rawY.push(0.299 * pr + 0.587 * pg + 0.114 * pb);
        rawDx.push(dx);
        rawDy.push(dy);
        rawDist.push(Math.sqrt(dSq));
        rawAng.push(Math.atan2(dy, dx));
      }
    }
  }

  if (rawR.length < 4) return false;

  const medianOf = (arr: number[]): number => {
    const copy = arr.slice().sort((a, b) => a - b);
    return copy[copy.length >> 1];
  };

  const medR = medianOf(rawR);
  const medG = medianOf(rawG);
  const medB = medianOf(rawB);
  const medRed = medianOf(rawRed);
  const medY = medianOf(rawY);

  // Robust Median Absolute Deviation (MAD) for adaptive skin/shadow outlier rejection
  const absDiffY = rawY.map((v) => Math.abs(v - medY));
  const absDiffRed = rawRed.map((v) => Math.abs(v - medRed));
  const madY = Math.max(4, medianOf(absDiffY) * 1.4826);
  const madRed = Math.max(3, medianOf(absDiffRed) * 1.4826);

  // 2. Reject hair, eyes, nostrils, edges, shadows, and adjacent pimples from ring reference
  const yLimit = Math.min(42, Math.max(18, madY * 2.5));
  const redLimit = Math.min(26, Math.max(11, madRed * 2.4));

  const cleanIdx: number[] = [];
  for (let i = 0; i < rawR.length; i++) {
    const colorDiff =
      Math.abs(rawR[i] - medR) + Math.abs(rawG[i] - medG) + Math.abs(rawB[i] - medB);
    const redDiff = Math.abs(rawRed[i] - medRed);
    const yDiff = Math.abs(rawY[i] - medY);
    if (colorDiff <= 86 && redDiff <= redLimit && yDiff <= yLimit) {
      cleanIdx.push(i);
    }
  }
  if (cleanIdx.length < 10) {
    cleanIdx.length = 0;
    for (let i = 0; i < rawR.length; i++) {
      const colorDiff =
        Math.abs(rawR[i] - medR) + Math.abs(rawG[i] - medG) + Math.abs(rawB[i] - medB);
      if (colorDiff <= 145) cleanIdx.push(i);
    }
  }
  if (cleanIdx.length < 4) {
    cleanIdx.length = 0;
    for (let i = 0; i < rawR.length; i++) cleanIdx.push(i);
  }

  // 3. Fit ridge-regularized weighted 2D illumination plane (c + a*dx + b*dy) per channel
  const ringSpan = Math.max(3, ringOut - ringIn);
  let sW = 0, sX = 0, sY = 0, sXX = 0, sXY = 0, sYY = 0;
  let sWR = 0, sXR = 0, sYR = 0;
  let sWG = 0, sXG = 0, sYG = 0;
  let sWB = 0, sXB = 0, sYB = 0;

  for (let k = 0; k < cleanIdx.length; k++) {
    const i = cleanIdx[k];
    const distOff = Math.max(0, rawDist[i] - ringIn);
    const wgt = 1 / (1 + (distOff * distOff) / (ringSpan * ringSpan * 0.45));
    const dx = rawDx[i];
    const dy = rawDy[i];
    const pr = rawR[i];
    const pg = rawG[i];
    const pb = rawB[i];

    sW += wgt;
    sX += wgt * dx;
    sY += wgt * dy;
    sXX += wgt * dx * dx;
    sXY += wgt * dx * dy;
    sYY += wgt * dy * dy;

    sWR += wgt * pr;
    sXR += wgt * dx * pr;
    sYR += wgt * dy * pr;

    sWG += wgt * pg;
    sXG += wgt * dx * pg;
    sYG += wgt * dy * pg;

    sWB += wgt * pb;
    sXB += wgt * dx * pb;
    sYB += wgt * dy * pb;
  }

  const meanR = sWR / sW;
  const meanG = sWG / sW;
  const meanB = sWB / sW;
  const meanX = sX / sW;
  const meanY = sY / sW;

  const reg = sW * Math.max(10, rSq * 0.25);
  const cxx = sXX - sW * meanX * meanX + reg;
  const cxy = sXY - sW * meanX * meanY;
  const cyy = sYY - sW * meanY * meanY + reg;
  const det = cxx * cyy - cxy * cxy;

  let axR = 0, ayR = 0, c0R = meanR;
  let axG = 0, ayG = 0, c0G = meanG;
  let axB = 0, ayB = 0, c0B = meanB;

  if (Math.abs(det) > 1e-3 && cleanIdx.length >= 10) {
    const invDet = 1 / det;
    const solvePlane = (sXCh: number, sYCh: number, meanCh: number): [number, number, number] => {
      const vx = sXCh - sW * meanX * meanCh;
      const vy = sYCh - sW * meanY * meanCh;
      const gx = (cyy * vx - cxy * vy) * invDet;
      const gy = (cxx * vy - cxy * vx) * invDet;
      const maxSlope = 3.2;
      const clampedGx = Math.max(-maxSlope, Math.min(maxSlope, gx));
      const clampedGy = Math.max(-maxSlope, Math.min(maxSlope, gy));
      return [clampedGx, clampedGy, meanCh - clampedGx * meanX - clampedGy * meanY];
    };
    [axR, ayR, c0R] = solvePlane(sXR, sYR, meanR);
    [axG, ayG, c0G] = solvePlane(sXG, sYG, meanG);
    [axB, ayB, c0B] = solvePlane(sXB, sYB, meanB);
  }

  // 4. Build 16-sector angular residual table along the inner clean ring
  //    so curved cheeks, forehead shading, and jawline contours match seamlessly with zero rim step!
  const SECTORS = 16;
  const secR = new Float32Array(SECTORS);
  const secG = new Float32Array(SECTORS);
  const secB = new Float32Array(SECTORS);
  const secW = new Float32Array(SECTORS);

  let hpVarSum = 0;
  let hpCnt = 0;

  for (let k = 0; k < cleanIdx.length; k++) {
    const i = cleanIdx[k];
    const dx = rawDx[i];
    const dy = rawDy[i];
    const pR = c0R + axR * dx + ayR * dy;
    const pG = c0G + axG * dx + ayG * dy;
    const pB = c0B + axB * dx + ayB * dy;
    const resR = rawR[i] - pR;
    const resG = rawG[i] - pG;
    const resB = rawB[i] - pB;

    // Weight closer inner-ring pixels more strongly for exact seam matching
    const distNorm = Math.max(0, (rawDist[i] - ringIn) / ringSpan);
    const wgt = Math.exp(-distNorm * distNorm * 2.8);

    const aNorm = ((rawAng[i] + Math.PI) / (Math.PI * 2)) * SECTORS;
    const sIdx = Math.floor(aNorm) % SECTORS;
    const nextIdx = (sIdx + 1) % SECTORS;
    const frac = aNorm - Math.floor(aNorm);

    secR[sIdx] += resR * wgt * (1 - frac);
    secG[sIdx] += resG * wgt * (1 - frac);
    secB[sIdx] += resB * wgt * (1 - frac);
    secW[sIdx] += wgt * (1 - frac);

    secR[nextIdx] += resR * wgt * frac;
    secG[nextIdx] += resG * wgt * frac;
    secB[nextIdx] += resB * wgt * frac;
    secW[nextIdx] += wgt * frac;

    // True 3x3 high-pass pore variance measurement (unaffected by curved lighting slope)
    const lx = Math.round(cx + dx) - x0;
    const ly = Math.round(cy + dy) - y0;
    if (lx >= 1 && lx < pw - 1 && ly >= 1 && ly < ph - 1) {
      let aY = 0;
      let aCnt = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const nIdx = ((ly + oy) * pw + (lx + ox)) * 4;
          if (src[nIdx + 3] >= 190) {
            aY += 0.299 * src[nIdx] + 0.587 * src[nIdx + 1] + 0.114 * src[nIdx + 2];
            aCnt++;
          }
        }
      }
      if (aCnt >= 6) {
        const hpY = rawY[i] - aY / aCnt;
        hpVarSum += hpY * hpY;
        hpCnt++;
      }
    }
  }

  // Smooth circularly across neighboring sectors to prevent radial pie wedges
  const smoothSecR = new Float32Array(SECTORS);
  const smoothSecG = new Float32Array(SECTORS);
  const smoothSecB = new Float32Array(SECTORS);
  for (let s = 0; s < SECTORS; s++) {
    const prev = (s + SECTORS - 1) % SECTORS;
    const next = (s + 1) % SECTORS;
    const vCurW = secW[s];
    const vPrevW = secW[prev];
    const vNextW = secW[next];
    const cR = vCurW > 1e-4 ? secR[s] / vCurW : 0;
    const cG = vCurW > 1e-4 ? secG[s] / vCurW : 0;
    const cB = vCurW > 1e-4 ? secB[s] / vCurW : 0;
    const pR = vPrevW > 1e-4 ? secR[prev] / vPrevW : cR;
    const pG = vPrevW > 1e-4 ? secG[prev] / vPrevW : cG;
    const pB = vPrevW > 1e-4 ? secB[prev] / vPrevW : cB;
    const nR = vNextW > 1e-4 ? secR[next] / vNextW : cR;
    const nG = vNextW > 1e-4 ? secG[next] / vNextW : cG;
    const nB = vNextW > 1e-4 ? secB[next] / vNextW : cB;
    smoothSecR[s] = Math.max(-24, Math.min(24, pR * 0.24 + cR * 0.52 + nR * 0.24));
    smoothSecG[s] = Math.max(-24, Math.min(24, pG * 0.24 + cG * 0.52 + nG * 0.24));
    smoothSecB[s] = Math.max(-24, Math.min(24, pB * 0.24 + cB * 0.52 + nB * 0.24));
  }

  const sampleSectorResidual = (ang: number): [number, number, number] => {
    const pos = ((ang + Math.PI) / (Math.PI * 2)) * SECTORS;
    const i0 = Math.floor(pos) % SECTORS;
    const i1 = (i0 + 1) % SECTORS;
    const f = pos - Math.floor(pos);
    return [
      smoothSecR[i0] * (1 - f) + smoothSecR[i1] * f,
      smoothSecG[i0] * (1 - f) + smoothSecG[i1] * f,
      smoothSecB[i0] * (1 - f) + smoothSecB[i1] * f,
    ];
  };

  // Measured true real camera/skin micro-pore std dev from clean ring
  const targetGrainStd = Math.max(0.7, Math.min(6.5, Math.sqrt(hpCnt > 0 ? hpVarSum / hpCnt : 2.2) * 0.92));

  // 5. Pick TWO cleanest matte skin donor patches over their actual footprint
  //    (rejecting highlights, redness, hair strands, or edges so texture NEVER betrays the edit)
  const donorHalf = Math.max(3, Math.min(18, Math.round(r * 0.78)));
  const checkRad = Math.min(6, Math.max(3, Math.round(donorHalf * 0.75)));
  const checkStep = checkRad >= 5 ? 2 : 1;
  const dDonor = Math.min(ringOut - Math.min(4, checkRad), Math.max(ringIn + 2, r * 1.54));
  const candidates: Array<{ px: number; py: number; score: number; hpStd: number }> = [];

  for (let aIdx = 0; aIdx < 20; aIdx++) {
    const ang = (aIdx * Math.PI) / 10;
    const tx = Math.round(cx + Math.cos(ang) * dDonor) - x0;
    const ty = Math.round(cy + Math.sin(ang) * dDonor) - y0;
    if (tx < checkRad + 1 || tx >= pw - checkRad - 1 || ty < checkRad + 1 || ty >= ph - checkRad - 1) continue;

    let sumDiff = 0;
    let valid = true;
    let cnt = 0;
    let lumaSum = 0;
    let lumaSqSum = 0;
    let redPenalty = 0;
    let highlightPenalty = 0;

    for (let oy = -checkRad; oy <= checkRad && valid; oy += checkStep) {
      for (let ox = -checkRad; ox <= checkRad; ox += checkStep) {
        const nIdx = ((ty + oy) * pw + (tx + ox)) * 4;
        if (src[nIdx + 3] < 210) {
          valid = false;
          break;
        }
        const pr = src[nIdx];
        const pg = src[nIdx + 1];
        const pb = src[nIdx + 2];
        const pY = 0.299 * pr + 0.587 * pg + 0.114 * pb;
        const pRed = pr - 0.5 * (pg + pb);

        // Reject candidate footprint touching dark hair/brows, bright specular shine, or adjacent acne
        if (Math.abs(pY - medY) > Math.max(26, madY * 3.0) || Math.abs(pRed - medRed) > Math.max(14, madRed * 2.8)) {
          valid = false;
          break;
        }

        const dx = x0 + tx + ox - cx;
        const dy = y0 + ty + oy - cy;
        const planeR = c0R + axR * dx + ayR * dy;
        const planeG = c0G + axG * dx + ayG * dy;
        const planeB = c0B + axB * dx + ayB * dy;
        sumDiff += Math.abs(pr - planeR) + Math.abs(pg - planeG) + Math.abs(pb - planeB);
        if (pRed > medRed + 4) redPenalty += pRed - medRed - 4;
        if (pY > medY + 12) highlightPenalty += (pY - medY - 12) * 0.8;

        const lDiff = 0.299 * (pr - planeR) + 0.587 * (pg - planeG) + 0.114 * (pb - planeB);
        lumaSum += lDiff;
        lumaSqSum += lDiff * lDiff;
        cnt++;
      }
    }
    if (valid && cnt > 0) {
      const meanL = lumaSum / cnt;
      const variance = Math.max(0.25, lumaSqSum / cnt - meanL * meanL);
      const score = (sumDiff + redPenalty * 2.2 + highlightPenalty * 1.4) / cnt;
      candidates.push({ px: tx, py: ty, score, hpStd: Math.sqrt(variance) });
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  const donorA = candidates[0] || null;
  let donorB = candidates[1] || donorA;
  if (donorA && candidates.length > 2) {
    for (let i = 1; i < candidates.length; i++) {
      if (Math.hypot(candidates[i].px - donorA.px, candidates[i].py - donorA.py) >= Math.max(6, r * 0.85)) {
        donorB = candidates[i];
        break;
      }
    }
  }

  const sampleHighPassAt = (sxRaw: number, syRaw: number): [number, number, number] => {
    const sx = Math.max(1, Math.min(pw - 2, Math.round(sxRaw)));
    const sy = Math.max(1, Math.min(ph - 2, Math.round(syRaw)));
    const sIdx = (sy * pw + sx) * 4;
    if (src[sIdx + 3] < 200) return [0, 0, 0];

    let avgR = 0, avgG = 0, avgB = 0, kCnt = 0;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const nIdx = ((sy + oy) * pw + (sx + ox)) * 4;
        if (src[nIdx + 3] >= 190) {
          avgR += src[nIdx];
          avgG += src[nIdx + 1];
          avgB += src[nIdx + 2];
          kCnt++;
        }
      }
    }
    if (kCnt === 0) return [0, 0, 0];
    const dR = src[sIdx] - avgR / kCnt;
    const dG = src[sIdx + 1] - avgG / kCnt;
    const dB = src[sIdx + 2] - avgB / kCnt;
    // Luminance-dominant real pore micro-contrast eliminates colored speckle artifacts
    const dY = 0.299 * dR + 0.587 * dG + 0.114 * dB;
    return [dY + (dR - dY) * 0.5, dY + (dG - dY) * 0.5, dY + (dB - dY) * 0.5];
  };

  const reflectOffset = (v: number, lim: number): number => {
    const span = lim * 2;
    if (span <= 0) return 0;
    let m = ((v + lim) % span + span) % span;
    if (m > lim) m = span - m;
    return m - lim * 0.5;
  };

  const donorGain = donorA
    ? Math.max(0.6, Math.min(1.18, targetGrainStd / Math.max(1.0, donorA.hpStd)))
    : 0.78;

  const sampleSynthesizedPore = (dx: number, dy: number): [number, number, number] => {
    if (!donorA) {
      const hash = Math.sin((cx + dx) * 12.9898 + (cy + dy) * 78.233) * 43758.5453;
      const g = ((hash - Math.floor(hash)) * 2 - 1) * targetGrainStd * 0.55;
      return [g, g, g];
    }
    // Cross-fade primary patch + orthogonally flipped/shifted secondary patch so zero tile repeats
    const ax = donorA.px + reflectOffset(dx, donorHalf);
    const ay = donorA.py + reflectOffset(dy, donorHalf);
    const [aR, aG, aB] = sampleHighPassAt(ax, ay);

    const bRef = donorB || donorA;
    const bx = bRef.px + reflectOffset(dy + donorHalf * 0.43, donorHalf);
    const by = bRef.py + reflectOffset(-dx + donorHalf * 0.31, donorHalf);
    const [bR, bG, bB] = sampleHighPassAt(bx, by);

    const mix = 0.5 + 0.35 * Math.sin(dx * 0.37 + dy * 0.29);
    const clampTex = (t: number) => (t < -15 ? -15 : t > 15 ? 15 : t);
    return [
      clampTex((aR * mix + bR * (1 - mix)) * donorGain),
      clampTex((aG * mix + bG * (1 - mix)) * donorGain),
      clampTex((aB * mix + bB * (1 - mix)) * donorGain),
    ];
  };

  // 6. Reconstruct blemish area with curved plane + harmonic sector residual + matched real pore texture
  let changed = false;
  for (let py = 0; py < ph; py++) {
    const gy = y0 + py;
    const dy = gy - cy;
    const dySq = dy * dy;
    if (dySq > rSq) continue;
    for (let px = 0; px < pw; px++) {
      const gx = x0 + px;
      const dx = gx - cx;
      const dSq = dx * dx + dySq;
      if (dSq > rSq) continue;

      const idx = (py * pw + px) * 4;
      if (src[idx + 3] < 160) continue;

      const normD = Math.sqrt(dSq) / r;
      // Solid plateau clears both pimple core & pink inflammatory halo on first tap;
      // wide C1 raised-cosine feather prevents ANY visible boundary ring or seam
      let falloff = 1;
      if (normD > 0.48) {
        const t = Math.min(1, Math.max(0, (normD - 0.48) / 0.52));
        falloff = 0.5 * (1 + Math.cos(Math.PI * t));
      }
      const effectiveStrength = Math.max(0.72, strength);
      const blend = Math.min(1, falloff * (normD <= 0.48 ? Math.max(0.84, effectiveStrength) : effectiveStrength));
      if (blend <= 0.006) continue;

      // Harmonic boundary residual blend: 0 distortion at dead center, exact rim match at perimeter
      const ang = Math.atan2(dy, dx);
      const [resR, resG, resB] = sampleSectorResidual(ang);
      const resWeight = Math.min(1, normD * normD * 1.15);

      const [texR, texG, texB] = sampleSynthesizedPore(dx, dy);

      const targetR = Math.max(0, Math.min(255, c0R + axR * dx + ayR * dy + resR * resWeight + texR));
      const targetG = Math.max(0, Math.min(255, c0G + axG * dx + ayG * dy + resG * resWeight + texG));
      const targetB = Math.max(0, Math.min(255, c0B + axB * dx + ayB * dy + resB * resWeight + texB));

      out[idx] = clampByte(src[idx] + (targetR - src[idx]) * blend);
      out[idx + 1] = clampByte(src[idx + 1] + (targetG - src[idx + 1]) * blend);
      out[idx + 2] = clampByte(src[idx + 2] + (targetB - src[idx + 2]) * blend);
      changed = true;
    }
  }

  if (changed) {
    imgData.data.set(out);
    ctx.putImageData(imgData, x0, y0);
  }
  return changed;
}

/**
 * Studio Portrait Skin Glow & Under-Eye Lifter.
 * Uses adaptive resolution-aware sampling to visibly lift dark under-eye shadows,
 * reduce oily glare, even patchy redness, and add natural warm studio radiance
 * while keeping crisp real skin pore texture intact.
 */
export function applySkinGlowAt(
  workCanvas: HTMLCanvasElement,
  cx: number,
  cy: number,
  radius: number,
  strengthPct: number
): boolean {
  const ctx = workCanvas.getContext('2d');
  if (!ctx) return false;
  const w = workCanvas.width;
  const h = workCanvas.height;
  const r = Math.max(4, radius);
  const sampleRad = Math.max(4, Math.min(14, Math.round(r * 0.48)));
  const stride = sampleRad >= 10 ? 3 : 2;
  const pad = sampleRad + 2;

  const x0 = Math.max(0, Math.floor(cx - r - pad));
  const y0 = Math.max(0, Math.floor(cy - r - pad));
  const x1 = Math.min(w, Math.ceil(cx + r + pad));
  const y1 = Math.min(h, Math.ceil(cy + r + pad));
  const pw = x1 - x0;
  const ph = y1 - y0;
  if (pw < 5 || ph < 5) return false;

  const imgData = ctx.getImageData(x0, y0, pw, ph);
  const src = imgData.data;
  const out = new Uint8ClampedArray(src);
  const strength = Math.max(0.2, Math.min(1, strengthPct / 100));
  const rSq = r * r;

  // Estimate bright-healthy mid-tone reference inside the brushed skin area
  let refR = 0, refG = 0, refB = 0, refW = 0;
  for (let py = 0; py < ph; py += 2) {
    const dy = y0 + py - cy;
    const dySq = dy * dy;
    if (dySq > rSq) continue;
    for (let px = 0; px < pw; px += 2) {
      const dx = x0 + px - cx;
      if (dx * dx + dySq > rSq) continue;
      const idx = (py * pw + px) * 4;
      if (src[idx + 3] < 180) continue;
      const yVal = 0.299 * src[idx] + 0.587 * src[idx + 1] + 0.114 * src[idx + 2];
      // Slight preference toward healthier mid-high tones rather than dark hollows
      const wgt = 0.6 + (yVal / 255) * 0.9;
      refR += src[idx] * wgt;
      refG += src[idx + 1] * wgt;
      refB += src[idx + 2] * wgt;
      refW += wgt;
    }
  }
  if (refW === 0) return false;
  refR /= refW;
  refG /= refW;
  refB /= refW;
  const refY = 0.299 * refR + 0.587 * refG + 0.114 * refB;

  let changed = false;

  for (let py = 1; py < ph - 1; py++) {
    const dy = y0 + py - cy;
    const dySq = dy * dy;
    if (dySq > rSq) continue;
    for (let px = 1; px < pw - 1; px++) {
      const dx = x0 + px - cx;
      const dSq = dx * dx + dySq;
      if (dSq > rSq) continue;

      const idx = (py * pw + px) * 4;
      if (src[idx + 3] < 160) continue;

      const cr = src[idx];
      const cg = src[idx + 1];
      const cb = src[idx + 2];

      // Adaptive edge-preserving surrounding skin color
      let sumR = 0, sumG = 0, sumB = 0, wSum = 0;
      for (let oy = -sampleRad; oy <= sampleRad; oy += stride) {
        const ny = py + oy;
        if (ny < 0 || ny >= ph) continue;
        for (let ox = -sampleRad; ox <= sampleRad; ox += stride) {
          const nx = px + ox;
          if (nx < 0 || nx >= pw) continue;
          const nIdx = (ny * pw + nx) * 4;
          if (src[nIdx + 3] < 170) continue;
          const diff =
            Math.abs(src[nIdx] - cr) + Math.abs(src[nIdx + 1] - cg) + Math.abs(src[nIdx + 2] - cb);
          if (diff > 96) continue;
          const wt = (1 - diff / 108) / (1 + (ox * ox + oy * oy) * 0.04);
          sumR += src[nIdx] * wt;
          sumG += src[nIdx + 1] * wt;
          sumB += src[nIdx + 2] * wt;
          wSum += wt;
        }
      }

      const lowR = wSum > 0 ? sumR / wSum : cr;
      const lowG = wSum > 0 ? sumG / wSum : cg;
      const lowB = wSum > 0 ? sumB / wSum : cb;

      // Preserve fine natural pore detail
      let fR = 0, fG = 0, fB = 0, fCnt = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const nIdx = ((py + oy) * pw + (px + ox)) * 4;
          if (src[nIdx + 3] >= 170) {
            fR += src[nIdx];
            fG += src[nIdx + 1];
            fB += src[nIdx + 2];
            fCnt++;
          }
        }
      }
      const detR = fCnt > 0 ? cr - fR / fCnt : 0;
      const detG = fCnt > 0 ? cg - fG / fCnt : 0;
      const detB = fCnt > 0 ? cb - fB / fCnt : 0;

      // Natural studio radiance lift (protects highlights from blowing out, works for all skin tones)
      const cY = 0.299 * cr + 0.587 * cg + 0.114 * cb;
      const shadowDeficit = cY < refY ? Math.min(1, (refY - cY) / 72) : 0;
      const highlightProtect = 1 - Math.pow(cY / 255, 2.2) * 0.65;
      const baseGlow = (14 + shadowDeficit * 22) * highlightProtect;

      // Warm balanced tone pull + gentle dodge radiance
      const tonePull = shadowDeficit * 0.42;
      const liftR = lowR + (refR - lowR) * tonePull + baseGlow * 1.05;
      const liftG = lowG + (refG - lowG) * tonePull + baseGlow * 0.94;
      const liftB = lowB + (refB - lowB) * tonePull + baseGlow * 0.80;

      const targetR = Math.max(0, Math.min(255, liftR + detR * 0.92));
      const targetG = Math.max(0, Math.min(255, liftG + detG * 0.92));
      const targetB = Math.max(0, Math.min(255, liftB + detB * 0.92));

      const normD = Math.sqrt(dSq) / r;
      const falloff = normD < 0.35 ? 1 : Math.pow(Math.max(0, (1 - normD) / 0.65), 1.3);
      const blend = Math.min(1, falloff) * strength * 0.55;

      out[idx] = clampByte(cr + (targetR - cr) * blend);
      out[idx + 1] = clampByte(cg + (targetG - cg) * blend);
      out[idx + 2] = clampByte(cb + (targetB - cb) * blend);
      changed = true;
    }
  }

  if (changed) {
    imgData.data.set(out);
    ctx.putImageData(imgData, x0, y0);
  }
  return changed;
}

/**
 * Frequency-Separation Studio Skin Smoother.
 * Adaptive radius scales cleanly with photo/brush size so high-res portraits
 * get visibly silky, natural skin while keeping eyes, eyebrows, lips, and beard crisp.
 */
export function applySkinSmoothAt(
  workCanvas: HTMLCanvasElement,
  cx: number,
  cy: number,
  radius: number,
  strengthPct: number
): boolean {
  const ctx = workCanvas.getContext('2d');
  if (!ctx) return false;
  const w = workCanvas.width;
  const h = workCanvas.height;
  const r = Math.max(4, radius);
  const sampleRad = Math.max(4, Math.min(14, Math.round(r * 0.46)));
  const stride = sampleRad >= 10 ? 3 : sampleRad >= 7 ? 2 : 1;
  const pad = sampleRad + 2;

  const x0 = Math.max(0, Math.floor(cx - r - pad));
  const y0 = Math.max(0, Math.floor(cy - r - pad));
  const x1 = Math.min(w, Math.ceil(cx + r + pad));
  const y1 = Math.min(h, Math.ceil(cy + r + pad));
  const pw = x1 - x0;
  const ph = y1 - y0;
  if (pw < 5 || ph < 5) return false;

  const imgData = ctx.getImageData(x0, y0, pw, ph);
  const src = imgData.data;
  const out = new Uint8ClampedArray(src);
  const strength = Math.max(0.2, Math.min(1, strengthPct / 100));
  const rSq = r * r;
  let changed = false;

  for (let py = 1; py < ph - 1; py++) {
    const dy = y0 + py - cy;
    const dySq = dy * dy;
    if (dySq > rSq) continue;
    for (let px = 1; px < pw - 1; px++) {
      const dx = x0 + px - cx;
      const dSq = dx * dx + dySq;
      if (dSq > rSq) continue;

      const idx = (py * pw + px) * 4;
      if (src[idx + 3] < 160) continue;

      const cr = src[idx];
      const cg = src[idx + 1];
      const cb = src[idx + 2];

      let sumR = 0, sumG = 0, sumB = 0, wSum = 0;
      for (let oy = -sampleRad; oy <= sampleRad; oy += stride) {
        const ny = py + oy;
        if (ny < 0 || ny >= ph) continue;
        for (let ox = -sampleRad; ox <= sampleRad; ox += stride) {
          const nx = px + ox;
          if (nx < 0 || nx >= pw) continue;
          const nIdx = (ny * pw + nx) * 4;
          if (src[nIdx + 3] < 170) continue;
          const colorDiff =
            Math.abs(src[nIdx] - cr) +
            Math.abs(src[nIdx + 1] - cg) +
            Math.abs(src[nIdx + 2] - cb);
          // Edge-preserving gate keeps eyes, brows, lips, glasses, and beard crisp
          if (colorDiff > 86) continue;
          const spatialW = ox === 0 && oy === 0 ? 1.4 : 1 / (1 + (ox * ox + oy * oy) * 0.05);
          const rangeW = 1 - colorDiff / 98;
          const weight = spatialW * rangeW;
          sumR += src[nIdx] * weight;
          sumG += src[nIdx + 1] * weight;
          sumB += src[nIdx + 2] * weight;
          wSum += weight;
        }
      }

      if (wSum <= 0) continue;
      const lowR = sumR / wSum;
      const lowG = sumG / wSum;
      const lowB = sumB / wSum;

      // Retain subtle micro-pore detail so skin looks real, never waxy
      let fR = 0, fG = 0, fB = 0, fCnt = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const nIdx = ((py + oy) * pw + (px + ox)) * 4;
          if (src[nIdx + 3] >= 170) {
            fR += src[nIdx];
            fG += src[nIdx + 1];
            fB += src[nIdx + 2];
            fCnt++;
          }
        }
      }
      const texKeep = 0.56 - strength * 0.14;
      const texR = fCnt > 0 ? (cr - fR / fCnt) * texKeep : 0;
      const texG = fCnt > 0 ? (cg - fG / fCnt) * texKeep : 0;
      const texB = fCnt > 0 ? (cb - fB / fCnt) * texKeep : 0;

      const normD = Math.sqrt(dSq) / r;
      const falloff = normD < 0.3 ? 1 : Math.pow(Math.max(0, (1 - normD) / 0.7), 1.25);
      const blend = Math.min(1, falloff) * strength * 0.85;

      const targetR = Math.max(0, Math.min(255, lowR + texR));
      const targetG = Math.max(0, Math.min(255, lowG + texG));
      const targetB = Math.max(0, Math.min(255, lowB + texB));

      out[idx] = clampByte(cr + (targetR - cr) * blend);
      out[idx + 1] = clampByte(cg + (targetG - cg) * blend);
      out[idx + 2] = clampByte(cb + (targetB - cb) * blend);
      changed = true;
    }
  }

  if (changed) {
    imgData.data.set(out);
    ctx.putImageData(imgData, x0, y0);
  }
  return changed;
}

/**
 * Dual-mode Smart Edge & Surface Smooth tool.
 * - On cutout transparency borders: silky Gaussian alpha feathering + premultiplied RGB smoothing.
 * - On opaque interior pixels: soft bilateral blending so every brush stroke always shows live results.
 */
export function applyEdgeSmoothAt(
  workCanvas: HTMLCanvasElement,
  cx: number,
  cy: number,
  radius: number,
  strengthPct: number
): boolean {
  const ctx = workCanvas.getContext('2d');
  if (!ctx) return false;
  const w = workCanvas.width;
  const h = workCanvas.height;
  const r = Math.max(3, radius);
  const pad = 6;
  const x0 = Math.max(0, Math.floor(cx - r - pad));
  const y0 = Math.max(0, Math.floor(cy - r - pad));
  const x1 = Math.min(w, Math.ceil(cx + r + pad));
  const y1 = Math.min(h, Math.ceil(cy + r + pad));
  const pw = x1 - x0;
  const ph = y1 - y0;
  if (pw < 5 || ph < 5) return false;

  const imgData = ctx.getImageData(x0, y0, pw, ph);
  const src = imgData.data;
  const out = new Uint8ClampedArray(src);
  const strength = Math.max(0.2, Math.min(1, strengthPct / 100));
  const rSq = r * r;
  let changed = false;

  for (let py = 2; py < ph - 2; py++) {
    const dy = y0 + py - cy;
    const dySq = dy * dy;
    if (dySq > rSq) continue;
    for (let px = 2; px < pw - 2; px++) {
      const dx = x0 + px - cx;
      const dSq = dx * dx + dySq;
      if (dSq > rSq) continue;

      const falloff = 1 - Math.sqrt(dSq) / r;
      const brushW = Math.min(1, falloff * 1.45) * strength;
      const idx = (py * pw + px) * 4;
      const a = src[idx + 3];

      let minA = a;
      let maxA = a;
      let sumA = 0;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let fgW = 0;
      let kW = 0;

      for (let ky = -2; ky <= 2; ky++) {
        for (let kx = -2; kx <= 2; kx++) {
          const dist2 = kx * kx + ky * ky;
          const weight = 1 / (1 + dist2 * 0.45);
          const nIdx = ((py + ky) * pw + (px + kx)) * 4;
          const na = src[nIdx + 3];
          if (na < minA) minA = na;
          if (na > maxA) maxA = na;
          sumA += na * weight;
          kW += weight;
          if (na > 16) {
            const cw = weight * (na / 255);
            sumR += src[nIdx] * cw;
            sumG += src[nIdx + 1] * cw;
            sumB += src[nIdx + 2] * cw;
            fgW += cw;
          }
        }
      }

      if (maxA - minA >= 12 || (a > 0 && a < 252)) {
        // Cutout edge pixel: smooth alpha transition + color bleed
        const avgA = sumA / kW;
        out[idx + 3] = clampByte(a + (avgA - a) * brushW * 0.78);
        if (fgW > 0 && a > 0) {
          out[idx] = clampByte(src[idx] + (sumR / fgW - src[idx]) * brushW * 0.65);
          out[idx + 1] = clampByte(src[idx + 1] + (sumG / fgW - src[idx + 1]) * brushW * 0.65);
          out[idx + 2] = clampByte(src[idx + 2] + (sumB / fgW - src[idx + 2]) * brushW * 0.65);
        }
        changed = true;
      } else if (a >= 252) {
        // Solid opaque interior pixel: crisp edge-preserving bilateral + pore detail retention
        // (never applies a blurry box blur to faces, eyes, lips, hair, or clothing)
        const cr = src[idx];
        const cg = src[idx + 1];
        const cb = src[idx + 2];
        let bR = 0, bG = 0, bB = 0, bW = 0;
        let fR = 0, fG = 0, fB = 0, fCnt = 0;

        for (let ky = -2; ky <= 2; ky++) {
          for (let kx = -2; kx <= 2; kx++) {
            const nIdx = ((py + ky) * pw + (px + kx)) * 4;
            if (src[nIdx + 3] < 200) continue;
            const nr = src[nIdx];
            const ng = src[nIdx + 1];
            const nb = src[nIdx + 2];
            if (kx >= -1 && kx <= 1 && ky >= -1 && ky <= 1) {
              fR += nr;
              fG += ng;
              fB += nb;
              fCnt++;
            }
            const cDiff = Math.abs(nr - cr) + Math.abs(ng - cg) + Math.abs(nb - cb);
            if (cDiff > 54) continue;
            const sW = 1 / (1 + (kx * kx + ky * ky) * 0.4);
            const rW = 1 - cDiff / 60;
            const wt = sW * rW;
            bR += nr * wt;
            bG += ng * wt;
            bB += nb * wt;
            bW += wt;
          }
        }
        if (bW > 0) {
          const detR = fCnt > 0 ? (cr - fR / fCnt) * 0.65 : 0;
          const detG = fCnt > 0 ? (cg - fG / fCnt) * 0.65 : 0;
          const detB = fCnt > 0 ? (cb - fB / fCnt) * 0.65 : 0;
          const blend = Math.min(0.68, brushW * 0.52);
          out[idx] = clampByte(cr + (bR / bW + detR - cr) * blend);
          out[idx + 1] = clampByte(cg + (bG / bW + detG - cg) * blend);
          out[idx + 2] = clampByte(cb + (bB / bW + detB - cb) * blend);
          changed = true;
        }
      }
    }
  }

  if (changed) {
    imgData.data.set(out);
    ctx.putImageData(imgData, x0, y0);
  }
  return changed;
}

/**
 * Pro Dehalo & Color-Fringe Clean tool.
 * Strips white/colored background halo leak along hair, ears, and shirt borders
 * by replacing fringe color with weighted clean interior foreground color,
 * and cleans faint stray dust pixels.
 */
export function applyEdgeCleanAt(
  workCanvas: HTMLCanvasElement,
  cx: number,
  cy: number,
  radius: number,
  strengthPct: number
): boolean {
  const ctx = workCanvas.getContext('2d');
  if (!ctx) return false;
  const w = workCanvas.width;
  const h = workCanvas.height;
  const r = Math.max(4, radius);
  const pad = 12;
  const x0 = Math.max(0, Math.floor(cx - r - pad));
  const y0 = Math.max(0, Math.floor(cy - r - pad));
  const x1 = Math.min(w, Math.ceil(cx + r + pad));
  const y1 = Math.min(h, Math.ceil(cy + r + pad));
  const pw = x1 - x0;
  const ph = y1 - y0;
  if (pw < 5 || ph < 5) return false;

  const imgData = ctx.getImageData(x0, y0, pw, ph);
  const src = imgData.data;
  const out = new Uint8ClampedArray(src);
  const strength = Math.max(0.2, Math.min(1, strengthPct / 100));
  const rSq = r * r;
  let changed = false;

  // Estimate dominant clean interior color inside patch as reliable fallback for thin hair
  let patchR = 0, patchG = 0, patchB = 0, patchW = 0;
  let patchLumaSum = 0, patchLumaCnt = 0;
  for (let py = 0; py < ph; py += 2) {
    for (let px = 0; px < pw; px += 2) {
      const idx = (py * pw + px) * 4;
      if (src[idx + 3] >= 242) {
        const y = 0.299 * src[idx] + 0.587 * src[idx + 1] + 0.114 * src[idx + 2];
        patchLumaSum += y;
        patchLumaCnt++;
      }
    }
  }
  const avgPatchLuma = patchLumaCnt > 0 ? patchLumaSum / patchLumaCnt : 128;

  for (let py = 1; py < ph - 1; py++) {
    const dy = y0 + py - cy;
    const dySq = dy * dy;
    if (dySq > rSq) continue;
    for (let px = 1; px < pw - 1; px++) {
      const dx = x0 + px - cx;
      const dSq = dx * dx + dySq;
      if (dSq > rSq) continue;

      const idx = (py * pw + px) * 4;
      const a = src[idx + 3];
      if (a === 0) continue;

      const falloff = 1 - Math.sqrt(dSq) / r;
      const brushW = Math.min(1, falloff * 1.5) * strength;

      // Detect cutout edges within 6px of transparency OR bright desaturated halo pixels
      let nearBg = a < 252;
      if (!nearBg) {
        for (let oy = -6; oy <= 6 && !nearBg; oy += 3) {
          const ny = Math.max(0, Math.min(ph - 1, py + oy));
          for (let ox = -6; ox <= 6; ox += 3) {
            const nx = Math.max(0, Math.min(pw - 1, px + ox));
            if (src[(ny * pw + nx) * 4 + 3] < 60) {
              nearBg = true;
              break;
            }
          }
        }
      }

      const cr = src[idx];
      const cg = src[idx + 1];
      const cb = src[idx + 2];
      const cY = 0.299 * cr + 0.587 * cg + 0.114 * cb;

      if (!nearBg) {
        // On solid regions, still gently suppress isolated bright white/color halo speckles
        const isBrightFringe = cY > avgPatchLuma + 28 && patchLumaCnt > 8;
        if (!isBrightFringe) continue;
      }

      // Sample deepest clean interior pixels weighted toward non-fringe darker/richer foreground
      let bestR = 0, bestG = 0, bestB = 0, bestW = 0;
      for (let oy = -10; oy <= 10; oy += 2) {
        const ny = py + oy;
        if (ny < 0 || ny >= ph) continue;
        for (let ox = -10; ox <= 10; ox += 2) {
          const nx = px + ox;
          if (nx < 0 || nx >= pw) continue;
          const nIdx = (ny * pw + nx) * 4;
          const na = src[nIdx + 3];
          if (na < 245) continue;

          // Verify pixel is inside foreground (not touching transparent bg)
          const iy0 = Math.max(0, ny - 2);
          const iy1 = Math.min(ph - 1, ny + 2);
          const ix0 = Math.max(0, nx - 2);
          const ix1 = Math.min(pw - 1, nx + 2);
          if (
            src[(iy0 * pw + nx) * 4 + 3] < 220 ||
            src[(iy1 * pw + nx) * 4 + 3] < 220 ||
            src[(ny * pw + ix0) * 4 + 3] < 220 ||
            src[(ny * pw + ix1) * 4 + 3] < 220
          ) {
            continue;
          }

          const nyLuma = 0.299 * src[nIdx] + 0.587 * src[nIdx + 1] + 0.114 * src[nIdx + 2];
          // Prefer pixels at least as rich/clean as the average interior to avoid picking the white halo itself
          const lumaBias = nyLuma <= cY + 8 ? 1.6 : 0.45;
          const spatialW = 1 / (1 + (ox * ox + oy * oy) * 0.04);
          const wgt = spatialW * lumaBias * (na / 255);
          bestR += src[nIdx] * wgt;
          bestG += src[nIdx + 1] * wgt;
          bestB += src[nIdx + 2] * wgt;
          bestW += wgt;
        }
      }

      if (bestW <= 0) {
        if (patchW <= 0) {
          for (let py2 = 0; py2 < ph; py2 += 2) {
            for (let px2 = 0; px2 < pw; px2 += 2) {
              const i2 = (py2 * pw + px2) * 4;
              if (src[i2 + 3] >= 245) {
                patchR += src[i2];
                patchG += src[i2 + 1];
                patchB += src[i2 + 2];
                patchW++;
              }
            }
          }
        }
        if (patchW <= 0) continue;
        bestR = patchR;
        bestG = patchG;
        bestB = patchB;
        bestW = patchW;
      }

      const targetR = bestR / bestW;
      const targetG = bestG / bestW;
      const targetB = bestB / bestW;
      const blend = Math.min(1, brushW * (a < 235 ? 0.92 : nearBg ? 0.72 : 0.45));

      out[idx] = clampByte(cr + (targetR - cr) * blend);
      out[idx + 1] = clampByte(cg + (targetG - cg) * blend);
      out[idx + 2] = clampByte(cb + (targetB - cb) * blend);

      // Remove faint semi-transparent background dust specks cleanly
      if (a < 28 && strength > 0.45) {
        out[idx + 3] = Math.round(a * (1 - 0.75 * brushW));
      }
      changed = true;
    }
  }

  if (changed) {
    imgData.data.set(out);
    ctx.putImageData(imgData, x0, y0);
  }
  return changed;
}
