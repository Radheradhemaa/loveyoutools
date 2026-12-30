import { applySkinSmoothDab } from '../tools/backgroundStudio/beautyEngine';

/**
 * High-DPI, stepped-downscaling helper for Manual Touchup canvases.
 * Prevents browser CSS bilinear blur when displaying high-resolution photos on <canvas>
 * and preserves full native image resolution on an offscreen working canvas.
 */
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
  dstCtx.imageSmoothingEnabled = true;
  dstCtx.imageSmoothingQuality = 'high';

  // Progressive 0.5x downscaling when source is > 2x larger than destination
  // prevents Chromium/Android single-pass bilinear aliasing & muddiness.
  if (srcW > dstW * 2 && srcH > dstH * 2) {
    let curSrc: HTMLCanvasElement | HTMLImageElement = src;
    let curW = srcW;
    let curH = srcH;

    let stepCanvasA = document.createElement('canvas');
    let stepCanvasB = document.createElement('canvas');
    let useA = true;

    while (curW * 0.5 > dstW && curH * 0.5 > dstH) {
      const nextW = Math.max(dstW, Math.round(curW * 0.5));
      const nextH = Math.max(dstH, Math.round(curH * 0.5));
      const target = useA ? stepCanvasA : stepCanvasB;
      target.width = nextW;
      target.height = nextH;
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

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Removes acne, pimples, dark spots, and blemishes while preserving natural pore texture
 * and matching the surrounding face skin's 3D lighting gradient and tone.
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
  const ringIn = Math.max(r + 1.2, r * 1.08);
  const ringOut = Math.min(Math.max(r * 2.35, r + 9), r + 38);

  const x0 = Math.max(0, Math.floor(cx - ringOut - 2));
  const y0 = Math.max(0, Math.floor(cy - ringOut - 2));
  const x1 = Math.min(w, Math.ceil(cx + ringOut + 2));
  const y1 = Math.min(h, Math.ceil(cy + ringOut + 2));
  const pw = x1 - x0;
  const ph = y1 - y0;
  if (pw < 5 || ph < 5) return false;

  const imgData = ctx.getImageData(x0, y0, pw, ph);
  const src = imgData.data;
  const out = new Uint8ClampedArray(src);
  const strength = Math.max(0.2, Math.min(1, strengthPct / 100));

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

  const step = ringOut > 24 ? 2 : 1;
  for (let py = 0; py < ph; py += step) {
    const dy = y0 + py - cy;
    const dySq = dy * dy;
    if (dySq > ringOutSq) continue;
    for (let px = 0; px < pw; px += step) {
      const dx = x0 + px - cx;
      const dSq = dx * dx + dySq;
      if (dSq < ringInSq || dSq > ringOutSq) continue;
      const idx = (py * pw + px) * 4;
      if (src[idx + 3] < 200) continue;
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
    }
  }

  if (rawR.length < 6) return false;

  const medianOf = (arr: number[]): number => {
    const copy = arr.slice().sort((a, b) => a - b);
    return copy[copy.length >> 1];
  };

  const medR = medianOf(rawR);
  const medG = medianOf(rawG);
  const medB = medianOf(rawB);
  const medRed = medianOf(rawRed);
  const medY = medianOf(rawY);

  // 2. Reject hair, eyes, nostrils, edges, and adjacent blemishes from ring reference
  const cleanIdx: number[] = [];
  for (let i = 0; i < rawR.length; i++) {
    const colorDiff =
      Math.abs(rawR[i] - medR) + Math.abs(rawG[i] - medG) + Math.abs(rawB[i] - medB);
    const redDiff = Math.abs(rawRed[i] - medRed);
    const yDiff = Math.abs(rawY[i] - medY);
    if (colorDiff <= 78 && redDiff <= 22 && yDiff <= 34) {
      cleanIdx.push(i);
    }
  }
  if (cleanIdx.length < 8) {
    cleanIdx.length = 0;
    for (let i = 0; i < rawR.length; i++) {
      const colorDiff =
        Math.abs(rawR[i] - medR) + Math.abs(rawG[i] - medG) + Math.abs(rawB[i] - medB);
      if (colorDiff <= 135) cleanIdx.push(i);
    }
  }
  if (cleanIdx.length < 4) return false;

  // 3. Fit weighted 2D linear illumination plane (c + a*dx + b*dy) per channel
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

  // Centered 2x2 covariance with gentle ridge penalty for slope stability
  const reg = sW * Math.max(12, rSq * 0.35);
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
      const maxSlope = 2.6;
      const clampedGx = Math.max(-maxSlope, Math.min(maxSlope, gx));
      const clampedGy = Math.max(-maxSlope, Math.min(maxSlope, gy));
      return [clampedGx, clampedGy, meanCh - clampedGx * meanX - clampedGy * meanY];
    };
    [axR, ayR, c0R] = solvePlane(sXR, sYR, meanR);
    [axG, ayG, c0G] = solvePlane(sXG, sYG, meanG);
    [axB, ayB, c0B] = solvePlane(sXB, sYB, meanB);
  }

  // 4. Pick cleanest skin donor sector in the ring to transfer real skin pore micro-texture
  const dDonor = Math.min(ringOut - 2, Math.max(ringIn + 1.5, r * 1.48));
  let bestDonorPx = -1;
  let bestDonorPy = -1;
  let bestDonorScore = Infinity;

  for (let aIdx = 0; aIdx < 8; aIdx++) {
    const ang = (aIdx * Math.PI) / 4;
    const tx = Math.round(cx + Math.cos(ang) * dDonor) - x0;
    const ty = Math.round(cy + Math.sin(ang) * dDonor) - y0;
    if (tx < 2 || tx >= pw - 2 || ty < 2 || ty >= ph - 2) continue;

    let sumDiff = 0;
    let valid = true;
    let cnt = 0;
    for (let oy = -2; oy <= 2 && valid; oy++) {
      for (let ox = -2; ox <= 2; ox++) {
        const nIdx = ((ty + oy) * pw + (tx + ox)) * 4;
        if (src[nIdx + 3] < 210) {
          valid = false;
          break;
        }
        const dx = x0 + tx + ox - cx;
        const dy = y0 + ty + oy - cy;
        const pR = c0R + axR * dx + ayR * dy;
        const pG = c0G + axG * dx + ayG * dy;
        const pB = c0B + axB * dx + ayB * dy;
        sumDiff +=
          Math.abs(src[nIdx] - pR) +
          Math.abs(src[nIdx + 1] - pG) +
          Math.abs(src[nIdx + 2] - pB);
        cnt++;
      }
    }
    if (valid && cnt > 0) {
      const score = sumDiff / cnt;
      if (score < bestDonorScore) {
        bestDonorScore = score;
        bestDonorPx = tx;
        bestDonorPy = ty;
      }
    }
  }

  const donorHalf = Math.max(2, Math.min(12, Math.round(r * 0.6)));
  const hasDonor = bestDonorPx >= 2 && bestDonorPy >= 2;

  const sampleDonorTexture = (dx: number, dy: number): [number, number, number] => {
    if (!hasDonor) return [0, 0, 0];
    // Fold target offset smoothly inside the clean donor neighborhood
    const wrap = (v: number, lim: number): number => {
      const span = lim * 2;
      if (span <= 0) return 0;
      let m = ((v + lim) % span + span) % span;
      if (m > lim) m = span - m;
      return Math.round(m - lim * 0.5);
    };
    const sx = Math.max(1, Math.min(pw - 2, bestDonorPx + wrap(dx, donorHalf)));
    const sy = Math.max(1, Math.min(ph - 2, bestDonorPy + wrap(dy, donorHalf)));
    const sIdx = (sy * pw + sx) * 4;
    if (src[sIdx + 3] < 210) return [0, 0, 0];

    // Local 3x3 smoothed mean around donor pixel extracts pure high-frequency pore detail
    let avgR = 0, avgG = 0, avgB = 0, kCnt = 0;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const nIdx = ((sy + oy) * pw + (sx + ox)) * 4;
        if (src[nIdx + 3] >= 200) {
          avgR += src[nIdx];
          avgG += src[nIdx + 1];
          avgB += src[nIdx + 2];
          kCnt++;
        }
      }
    }
    if (kCnt === 0) return [0, 0, 0];
    const clampTex = (t: number) => (t < -16 ? -16 : t > 16 ? 16 : t);
    return [
      clampTex((src[sIdx] - avgR / kCnt) * 0.92),
      clampTex((src[sIdx + 1] - avgG / kCnt) * 0.92),
      clampTex((src[sIdx + 2] - avgB / kCnt) * 0.92),
    ];
  };

  // 5. Reconstruct blemish area with matched lighting plane + real pore texture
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
      if (src[idx + 3] < 180) continue;

      const normD = Math.sqrt(dSq) / r;
      let falloff = 1;
      if (normD > 0.56) {
        const t = Math.min(1, Math.max(0, (1 - normD) / 0.44));
        falloff = t * t * (3 - 2 * t);
      }
      const blend = falloff * strength;
      if (blend <= 0.01) continue;

      const [texR, texG, texB] = sampleDonorTexture(dx, dy);
      const targetR = Math.max(0, Math.min(255, c0R + axR * dx + ayR * dy + texR));
      const targetG = Math.max(0, Math.min(255, c0G + axG * dx + ayG * dy + texG));
      const targetB = Math.max(0, Math.min(255, c0B + axB * dx + ayB * dy + texB));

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
 * Gently evens dark under-eye shadows, redness patches, and oily highlights
 * while keeping natural skin pores and crisp facial details intact.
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
  const pad = Math.min(18, Math.max(6, Math.round(r * 0.65)));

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
  const strength = Math.max(0.15, Math.min(1, strengthPct / 100));
  const rSq = r * r;

  // Estimate healthy local mid-tone reference inside patch
  let refR = 0, refG = 0, refB = 0, refW = 0;
  for (let py = 0; py < ph; py += 2) {
    for (let px = 0; px < pw; px += 2) {
      const idx = (py * pw + px) * 4;
      if (src[idx + 3] < 200) continue;
      refR += src[idx];
      refG += src[idx + 1];
      refB += src[idx + 2];
      refW++;
    }
  }
  if (refW === 0) return false;
  refR /= refW;
  refG /= refW;
  refB /= refW;

  let changed = false;
  const sampleRad = Math.max(3, Math.min(7, Math.round(r * 0.42)));

  for (let py = 1; py < ph - 1; py++) {
    const dy = y0 + py - cy;
    const dySq = dy * dy;
    if (dySq > rSq) continue;
    for (let px = 1; px < pw - 1; px++) {
      const dx = x0 + px - cx;
      const dSq = dx * dx + dySq;
      if (dSq > rSq) continue;

      const idx = (py * pw + px) * 4;
      if (src[idx + 3] < 200) continue;

      const cr = src[idx];
      const cg = src[idx + 1];
      const cb = src[idx + 2];

      // Low-frequency edge-preserving surrounding skin color
      let sumR = 0, sumG = 0, sumB = 0, wSum = 0;
      for (let oy = -sampleRad; oy <= sampleRad; oy += 2) {
        const ny = py + oy;
        if (ny < 0 || ny >= ph) continue;
        for (let ox = -sampleRad; ox <= sampleRad; ox += 2) {
          const nx = px + ox;
          if (nx < 0 || nx >= pw) continue;
          const nIdx = (ny * pw + nx) * 4;
          if (src[nIdx + 3] < 200) continue;
          const diff =
            Math.abs(src[nIdx] - cr) + Math.abs(src[nIdx + 1] - cg) + Math.abs(src[nIdx + 2] - cb);
          if (diff > 68) continue;
          const wt = (1 - diff / 76) / (1 + (ox * ox + oy * oy) * 0.08);
          sumR += src[nIdx] * wt;
          sumG += src[nIdx + 1] * wt;
          sumB += src[nIdx + 2] * wt;
          wSum += wt;
        }
      }
      if (wSum <= 0) continue;

      const lowR = sumR / wSum;
      const lowG = sumG / wSum;
      const lowB = sumB / wSum;

      // Preserve fine natural skin pore detail (cr - smallAvg)
      let fR = 0, fG = 0, fB = 0, fCnt = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const nIdx = ((py + oy) * pw + (px + ox)) * 4;
          if (src[nIdx + 3] >= 200) {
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

      // Subtle under-eye / shadow lift + tone balance toward healthy skin reference
      const cY = 0.299 * cr + 0.587 * cg + 0.114 * cb;
      const refY = 0.299 * refR + 0.587 * refG + 0.114 * refB;
      const shadowPull = cY < refY ? Math.min(0.28, ((refY - cY) / 90) * 0.28) : 0;
      const liftR = lowR + (refR - lowR) * shadowPull + Math.min(8, 6 * shadowPull);
      const liftG = lowG + (refG - lowG) * shadowPull + Math.min(7, 5 * shadowPull);
      const liftB = lowB + (refB - lowB) * shadowPull + Math.min(6, 4 * shadowPull);

      const targetR = Math.max(0, Math.min(255, liftR + detR * 0.88));
      const targetG = Math.max(0, Math.min(255, liftG + detG * 0.88));
      const targetB = Math.max(0, Math.min(255, liftB + detB * 0.88));

      const falloff = 1 - Math.sqrt(dSq) / r;
      const blend = Math.min(1, falloff * 1.4) * strength * 0.62;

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
 * Frequency-separation style edge-preserving Skin Smooth brush:
 * evens out low-frequency skin blotches while preserving natural pores, eyes, brows, lips, and hair sharpness.
 */
export function applyFrequencySkinSmoothAt(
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
  const sampleRad = Math.max(3, Math.min(8, Math.round(r * 0.36)));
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
  const strength = Math.max(0.1, Math.min(1, strengthPct / 100));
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
      if (src[idx + 3] < 200) continue;

      const cr = src[idx];
      const cg = src[idx + 1];
      const cb = src[idx + 2];

      // 1) Low-frequency bilateral average (ignores strong edges like eyes, brows, hair, beard)
      let lR = 0, lG = 0, lB = 0, lW = 0;
      const step = sampleRad > 5 ? 2 : 1;
      for (let oy = -sampleRad; oy <= sampleRad; oy += step) {
        const ny = py + oy;
        if (ny < 0 || ny >= ph) continue;
        for (let ox = -sampleRad; ox <= sampleRad; ox += step) {
          const nx = px + ox;
          if (nx < 0 || nx >= pw) continue;
          const nIdx = (ny * pw + nx) * 4;
          if (src[nIdx + 3] < 200) continue;
          const diff = Math.abs(src[nIdx] - cr) + Math.abs(src[nIdx + 1] - cg) + Math.abs(src[nIdx + 2] - cb);
          if (diff > 64) continue;
          const wt = (1 - diff / 72) / (1 + (ox * ox + oy * oy) * 0.08);
          lR += src[nIdx] * wt;
          lG += src[nIdx + 1] * wt;
          lB += src[nIdx + 2] * wt;
          lW += wt;
        }
      }
      if (lW <= 0) continue;

      // 2) Micro 3x3 high-frequency pore detail (preserved so skin never turns blurry/plastic!)
      let mR = 0, mG = 0, mB = 0, mC = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const nIdx = ((py + oy) * pw + (px + ox)) * 4;
          if (src[nIdx + 3] >= 200) {
            mR += src[nIdx];
            mG += src[nIdx + 1];
            mB += src[nIdx + 2];
            mC++;
          }
        }
      }
      const hiR = mC > 0 ? cr - mR / mC : 0;
      const hiG = mC > 0 ? cg - mG / mC : 0;
      const hiB = mC > 0 ? cb - mB / mC : 0;
      const clampHi = (v: number) => (v < -14 ? -14 : v > 14 ? 14 : v);

      const targetR = lR / lW + clampHi(hiR) * 0.88;
      const targetG = lG / lW + clampHi(hiG) * 0.88;
      const targetB = lB / lW + clampHi(hiB) * 0.88;

      const normD = Math.sqrt(dSq) / r;
      const falloff = normD > 0.5 ? Math.pow(Math.max(0, 1 - (normD - 0.5) / 0.5), 1.5) : 1;
      const blend = falloff * strength * 0.72;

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
 * Natural Dodge (brighten) or Burn (darken) luminance brush.
 * Great for softening under-eye shadows, brightening teeth/eyes, or deepening eyebrows/hair.
 */
export function applyDodgeBurnAt(
  workCanvas: HTMLCanvasElement,
  cx: number,
  cy: number,
  radius: number,
  strengthPct: number,
  mode: 'brighten' | 'darken'
): boolean {
  const ctx = workCanvas.getContext('2d');
  if (!ctx) return false;
  const w = workCanvas.width;
  const h = workCanvas.height;
  const r = Math.max(3, radius);

  const x0 = Math.max(0, Math.floor(cx - r - 1));
  const y0 = Math.max(0, Math.floor(cy - r - 1));
  const x1 = Math.min(w, Math.ceil(cx + r + 1));
  const y1 = Math.min(h, Math.ceil(cy + r + 1));
  const pw = x1 - x0;
  const ph = y1 - y0;
  if (pw < 2 || ph < 2) return false;

  const imgData = ctx.getImageData(x0, y0, pw, ph);
  const data = imgData.data;
  const strength = Math.max(0.05, Math.min(1, strengthPct / 100));
  const rSq = r * r;
  let changed = false;

  for (let py = 0; py < ph; py++) {
    const dy = y0 + py - cy;
    const dySq = dy * dy;
    if (dySq > rSq) continue;
    for (let px = 0; px < pw; px++) {
      const dx = x0 + px - cx;
      const dSq = dx * dx + dySq;
      if (dSq > rSq) continue;
      const idx = (py * pw + px) * 4;
      if (data[idx + 3] < 40) continue;

      const normD = Math.sqrt(dSq) / r;
      const falloff = (1 - normD) * (1 - normD);
      const amt = falloff * strength * 0.22;
      if (amt <= 0.002) continue;

      if (mode === 'brighten') {
        data[idx] = clampByte(data[idx] + (255 - data[idx]) * amt);
        data[idx + 1] = clampByte(data[idx + 1] + (255 - data[idx + 1]) * amt);
        data[idx + 2] = clampByte(data[idx + 2] + (255 - data[idx + 2]) * amt);
      } else {
        data[idx] = clampByte(data[idx] * (1 - amt));
        data[idx + 1] = clampByte(data[idx + 1] * (1 - amt));
        data[idx + 2] = clampByte(data[idx + 2] * (1 - amt));
      }
      changed = true;
    }
  }

  if (changed) ctx.putImageData(imgData, x0, y0);
  return changed;
}

/**
 * Crisp unsharp-mask Detail Sharpen brush for eyes, eyebrows, eyelashes, glasses, and lips.
 */
export function applySharpenAt(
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

  const x0 = Math.max(0, Math.floor(cx - r - 2));
  const y0 = Math.max(0, Math.floor(cy - r - 2));
  const x1 = Math.min(w, Math.ceil(cx + r + 2));
  const y1 = Math.min(h, Math.ceil(cy + r + 2));
  const pw = x1 - x0;
  const ph = y1 - y0;
  if (pw < 4 || ph < 4) return false;

  const imgData = ctx.getImageData(x0, y0, pw, ph);
  const src = imgData.data;
  const out = new Uint8ClampedArray(src);
  const strength = Math.max(0.1, Math.min(1, strengthPct / 100));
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
      if (src[idx + 3] < 200) continue;

      const tIdx = ((py - 1) * pw + px) * 4;
      const bIdx = ((py + 1) * pw + px) * 4;
      const lIdx = (py * pw + px - 1) * 4;
      const rIdx = (py * pw + px + 1) * 4;
      if (src[tIdx + 3] < 180 || src[bIdx + 3] < 180 || src[lIdx + 3] < 180 || src[rIdx + 3] < 180) continue;

      const normD = Math.sqrt(dSq) / r;
      const falloff = 1 - normD;
      const amt = falloff * strength * 0.42;

      for (let c = 0; c < 3; c++) {
        const blur = (src[tIdx + c] + src[bIdx + c] + src[lIdx + c] + src[rIdx + c]) * 0.25;
        const detail = src[idx + c] - blur;
        // Skip tiny sensor noise so smooth skin doesn't get grainy
        if (Math.abs(detail) < 2) continue;
        const clamped = detail < -28 ? -28 : detail > 28 ? 28 : detail;
        out[idx + c] = clampByte(src[idx + c] + clamped * amt);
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

/**
 * True Clone / Healing Stamp brush.
 * Copies crisp donor texture from (srcX, srcY) -> (dstX, dstY) with smooth radial feathering
 * and optional luminance/tone match when heal=true.
 */
export function applyCloneHealAt(
  workCanvas: HTMLCanvasElement,
  srcX: number,
  srcY: number,
  dstX: number,
  dstY: number,
  radius: number,
  strengthPct: number,
  heal = true
): boolean {
  const ctx = workCanvas.getContext('2d');
  if (!ctx) return false;
  const w = workCanvas.width;
  const h = workCanvas.height;
  const r = Math.max(3, radius);

  const dx0 = Math.max(0, Math.floor(dstX - r - 1));
  const dy0 = Math.max(0, Math.floor(dstY - r - 1));
  const dx1 = Math.min(w, Math.ceil(dstX + r + 1));
  const dy1 = Math.min(h, Math.ceil(dstY + r + 1));
  const pw = dx1 - dx0;
  const ph = dy1 - dy0;
  if (pw < 3 || ph < 3) return false;

  const offX = Math.round(srcX - dstX);
  const offY = Math.round(srcY - dstY);

  const sx0 = Math.max(0, dx0 + offX);
  const sy0 = Math.max(0, dy0 + offY);
  const sx1 = Math.min(w, dx1 + offX);
  const sy1 = Math.min(h, dy1 + offY);
  if (sx1 - sx0 < 3 || sy1 - sy0 < 3) return false;

  const dstImg = ctx.getImageData(dx0, dy0, pw, ph);
  const srcImg = ctx.getImageData(sx0, sy0, sx1 - sx0, sy1 - sy0);
  const dstData = dstImg.data;
  const srcData = srcImg.data;
  const sw = sx1 - sx0;
  const sh = sy1 - sy0;

  // Optional mean color offset for seamless healing blend
  let dR = 0, dG = 0, dB = 0, sR = 0, sG = 0, sB = 0, cnt = 0;
  if (heal) {
    for (let py = 0; py < ph; py += 2) {
      const sy = dy0 + py + offY - sy0;
      if (sy < 0 || sy >= sh) continue;
      for (let px = 0; px < pw; px += 2) {
        const sx = dx0 + px + offX - sx0;
        if (sx < 0 || sx >= sw) continue;
        const dIdx = (py * pw + px) * 4;
        const sIdx = (sy * sw + sx) * 4;
        if (dstData[dIdx + 3] < 180 || srcData[sIdx + 3] < 180) continue;
        dR += dstData[dIdx]; dG += dstData[dIdx + 1]; dB += dstData[dIdx + 2];
        sR += srcData[sIdx]; sG += srcData[sIdx + 1]; sB += srcData[sIdx + 2];
        cnt++;
      }
    }
  }
  const shiftR = cnt > 0 ? Math.max(-42, Math.min(42, (dR - sR) / cnt)) : 0;
  const shiftG = cnt > 0 ? Math.max(-42, Math.min(42, (dG - sG) / cnt)) : 0;
  const shiftB = cnt > 0 ? Math.max(-42, Math.min(42, (dB - sB) / cnt)) : 0;

  const strength = Math.max(0.1, Math.min(1, strengthPct / 100));
  const rSq = r * r;
  let changed = false;

  for (let py = 0; py < ph; py++) {
    const gy = dy0 + py;
    const dy = gy - dstY;
    const dySq = dy * dy;
    if (dySq > rSq) continue;
    const sy = gy + offY - sy0;
    if (sy < 0 || sy >= sh) continue;

    for (let px = 0; px < pw; px++) {
      const gx = dx0 + px;
      const dx = gx - dstX;
      const dSq = dx * dx + dySq;
      if (dSq > rSq) continue;
      const sx = gx + offX - sx0;
      if (sx < 0 || sx >= sw) continue;

      const sIdx = (sy * sw + sx) * 4;
      const dIdx = (py * pw + px) * 4;
      if (srcData[sIdx + 3] < 120) continue;

      const normD = Math.sqrt(dSq) / r;
      const falloff = normD > 0.45 ? Math.pow(Math.max(0, 1 - (normD - 0.45) / 0.55), 1.6) : 1;
      const blend = falloff * strength;
      if (blend <= 0.01) continue;

      const tr = srcData[sIdx] + (heal ? shiftR * 0.65 : 0);
      const tg = srcData[sIdx + 1] + (heal ? shiftG * 0.65 : 0);
      const tb = srcData[sIdx + 2] + (heal ? shiftB * 0.65 : 0);

      dstData[dIdx] = clampByte(dstData[dIdx] + (tr - dstData[dIdx]) * blend);
      dstData[dIdx + 1] = clampByte(dstData[dIdx + 1] + (tg - dstData[dIdx + 1]) * blend);
      dstData[dIdx + 2] = clampByte(dstData[dIdx + 2] + (tb - dstData[dIdx + 2]) * blend);
      if (dstData[dIdx + 3] < srcData[sIdx + 3]) {
        dstData[dIdx + 3] = clampByte(dstData[dIdx + 3] + (srcData[sIdx + 3] - dstData[dIdx + 3]) * blend);
      }
      changed = true;
    }
  }

  if (changed) ctx.putImageData(dstImg, dx0, dy0);
  return changed;
}

/**
 * Alpha-only edge anti-aliasing smooth brush (never blurs interior subject pixels).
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
  const pad = 4;
  const x0 = Math.max(0, Math.floor(cx - r - pad));
  const y0 = Math.max(0, Math.floor(cy - r - pad));
  const x1 = Math.min(w, Math.ceil(cx + r + pad));
  const y1 = Math.min(h, Math.ceil(cy + r + pad));
  const pw = x1 - x0;
  const ph = y1 - y0;
  if (pw < 3 || ph < 3) return false;

  const imgData = ctx.getImageData(x0, y0, pw, ph);
  const src = imgData.data;
  const out = new Uint8ClampedArray(src);
  const strength = Math.max(0.15, Math.min(1, strengthPct / 100));
  const rSq = r * r;
  let changed = false;

  for (let py = 1; py < ph - 1; py++) {
    const dy = y0 + py - cy;
    for (let px = 1; px < pw - 1; px++) {
      const dx = x0 + px - cx;
      const dSq = dx * dx + dy * dy;
      if (dSq > rSq) continue;
      const idx = (py * pw + px) * 4;
      const a = src[idx + 3];
      let minA = a, maxA = a, sumA = 0, sumR = 0, sumG = 0, sumB = 0, fgW = 0, kW = 0;
      for (let ky = -1; ky <= 1; ky++) {
        for (let kx = -1; kx <= 1; kx++) {
          const wt = kx === 0 && ky === 0 ? 4 : kx === 0 || ky === 0 ? 2 : 1;
          const nIdx = ((py + ky) * pw + (px + kx)) * 4;
          const na = src[nIdx + 3];
          if (na < minA) minA = na;
          if (na > maxA) maxA = na;
          sumA += na * wt;
          kW += wt;
          if (na > 20) {
            const cw = wt * (na / 255);
            sumR += src[nIdx] * cw;
            sumG += src[nIdx + 1] * cw;
            sumB += src[nIdx + 2] * cw;
            fgW += cw;
          }
        }
      }
      if (maxA - minA < 12 && (a === 0 || a === 255)) continue;
      const brushW = Math.min(1, (1 - Math.sqrt(dSq) / r) * 1.45) * strength;
      out[idx + 3] = Math.round(a + (sumA / kW - a) * brushW * 0.7);
      if (fgW > 0 && a > 0 && a < 245) {
        out[idx] = Math.round(src[idx] + (sumR / fgW - src[idx]) * brushW * 0.45);
        out[idx + 1] = Math.round(src[idx + 1] + (sumG / fgW - src[idx + 1]) * brushW * 0.45);
        out[idx + 2] = Math.round(src[idx + 2] + (sumB / fgW - src[idx + 2]) * brushW * 0.45);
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

/**
 * Edge De-Halo / color-fringe cleaner targeting only pixels near transparent borders.
 */
export function applyEdgeDehaloAt(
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
  const pad = 8;
  const x0 = Math.max(0, Math.floor(cx - r - pad));
  const y0 = Math.max(0, Math.floor(cy - r - pad));
  const x1 = Math.min(w, Math.ceil(cx + r + pad));
  const y1 = Math.min(h, Math.ceil(cy + r + pad));
  const pw = x1 - x0;
  const ph = y1 - y0;
  if (pw < 3 || ph < 3) return false;

  const imgData = ctx.getImageData(x0, y0, pw, ph);
  const src = imgData.data;
  const out = new Uint8ClampedArray(src);
  const strength = Math.max(0.15, Math.min(1, strengthPct / 100));
  const rSq = r * r;
  let changed = false;

  for (let py = 1; py < ph - 1; py++) {
    const dy = y0 + py - cy;
    for (let px = 1; px < pw - 1; px++) {
      const dx = x0 + px - cx;
      const dSq = dx * dx + dy * dy;
      if (dSq > rSq) continue;
      const idx = (py * pw + px) * 4;
      const a = src[idx + 3];
      if (a === 0) continue;

      let nearBg = a < 248;
      if (!nearBg) {
        for (let oy = -3; oy <= 3 && !nearBg; oy += 3) {
          for (let ox = -3; ox <= 3; ox += 3) {
            const ny = Math.max(0, Math.min(ph - 1, py + oy));
            const nx = Math.max(0, Math.min(pw - 1, px + ox));
            if (src[(ny * pw + nx) * 4 + 3] < 40) {
              nearBg = true;
              break;
            }
          }
        }
      }
      if (!nearBg) continue;

      let bestR = 0, bestG = 0, bestB = 0, bestCount = 0;
      for (let oy = -6; oy <= 6; oy += 2) {
        const ny = py + oy;
        if (ny < 0 || ny >= ph) continue;
        for (let ox = -6; ox <= 6; ox += 2) {
          const nx = px + ox;
          if (nx < 0 || nx >= pw) continue;
          const nIdx = (ny * pw + nx) * 4;
          if (src[nIdx + 3] >= 248) {
            const iy0 = Math.max(0, ny - 2);
            const iy1 = Math.min(ph - 1, ny + 2);
            const ix0 = Math.max(0, nx - 2);
            const ix1 = Math.min(pw - 1, nx + 2);
            if (
              src[(iy0 * pw + nx) * 4 + 3] >= 230 &&
              src[(iy1 * pw + nx) * 4 + 3] >= 230 &&
              src[(ny * pw + ix0) * 4 + 3] >= 230 &&
              src[(ny * pw + ix1) * 4 + 3] >= 230
            ) {
              bestR += src[nIdx];
              bestG += src[nIdx + 1];
              bestB += src[nIdx + 2];
              bestCount++;
            }
          }
        }
      }
      if (bestCount > 0) {
        const brushW = Math.min(1, (1 - Math.sqrt(dSq) / r) * 1.45) * strength;
        const blend = brushW * (a < 230 ? 0.85 : 0.65);
        out[idx] = Math.round(src[idx] + (bestR / bestCount - src[idx]) * blend);
        out[idx + 1] = Math.round(src[idx + 1] + (bestG / bestCount - src[idx + 1]) * blend);
        out[idx + 2] = Math.round(src[idx + 2] + (bestB / bestCount - src[idx + 2]) * blend);
        if (a < 18 && strength > 0.65) {
          out[idx + 3] = Math.round(a * (1 - 0.5 * brushW));
        }
        changed = true;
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
 * Connected flood-fill Magic Eraser with soft edge falloff.
 */
export function applyMagicEraseFloodAt(
  workCanvas: HTMLCanvasElement,
  px: number,
  py: number,
  tolerance: number
): boolean {
  const w = workCanvas.width;
  const h = workCanvas.height;
  const sx = Math.max(0, Math.min(w - 1, Math.round(px)));
  const sy = Math.max(0, Math.min(h - 1, Math.round(py)));
  const ctx = workCanvas.getContext('2d');
  if (!ctx) return false;

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const seedIdx = (sy * w + sx) * 4;
  if (data[seedIdx + 3] < 12) return false;

  const sr = data[seedIdx];
  const sg = data[seedIdx + 1];
  const sb = data[seedIdx + 2];
  const maxDist = Math.max(10, tolerance * 2.75);
  const softDist = maxDist * 0.72;
  const maxDistSq = maxDist * maxDist;

  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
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
    if (a < 8) continue;

    const dr = data[idx] - sr;
    const dg = data[idx + 1] - sg;
    const db = data[idx + 2] - sb;
    const distSq = dr * dr + dg * dg + db * db;
    if (distSq > maxDistSq) continue;

    const dist = Math.sqrt(distSq);
    if (dist <= softDist) {
      data[idx + 3] = 0;
    } else {
      const keepFactor = (dist - softDist) / Math.max(1e-3, maxDist - softDist);
      data[idx + 3] = Math.min(a, Math.round(a * keepFactor * 0.65));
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
 * Face Clean brush matching LoveYou Background Studio's exact bilateral edge-preserving
 * skin smoothing algorithm (keeps eyes, brows, lips, and hair crisp while cleaning uneven face skin).
 */
export function applyFaceCleanAt(
  workCanvas: HTMLCanvasElement,
  cx: number,
  cy: number,
  radius: number,
  strengthPct: number,
  hardnessPct = 45
): boolean {
  const ctx = workCanvas.getContext('2d');
  if (!ctx) return false;
  const w = workCanvas.width;
  const h = workCanvas.height;
  const r = Math.max(4, Math.round(radius));
  const kStep = Math.max(2, Math.min(4, Math.round(r * 0.14)));
  const pad = kStep * 2 + 2;

  const x0 = Math.max(0, Math.floor(cx - r - pad));
  const y0 = Math.max(0, Math.floor(cy - r - pad));
  const x1 = Math.min(w, Math.ceil(cx + r + pad));
  const y1 = Math.min(h, Math.ceil(cy + r + pad));
  const pw = x1 - x0;
  const ph = y1 - y0;
  if (pw < 5 || ph < 5) return false;

  const imgData = ctx.getImageData(x0, y0, pw, ph);
  const srcSnap = new Uint8ClampedArray(imgData.data);
  const strength = Math.max(0.1, Math.min(1, strengthPct / 100));
  const hardness = Math.max(0, Math.min(1, hardnessPct / 100));

  const changed = applySkinSmoothDab(imgData, srcSnap, cx - x0, cy - y0, r, strength, hardness);
  if (changed) {
    ctx.putImageData(imgData, x0, y0);
  }
  return changed;
}



