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

