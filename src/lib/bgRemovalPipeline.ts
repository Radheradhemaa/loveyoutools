export interface RawMatteResult {
  width: number;
  height: number;
  data: Float32Array;
}

export interface HumanSemanticMasks {
  width: number;
  height: number;
  bg: Float32Array;
  hair: Float32Array;
  bodySkin: Float32Array;
  faceSkin: Float32Array;
  clothes: Float32Array;
  others: Float32Array;
}

export interface PipelineProcessParams {
  w: number;
  h: number;
  workW: number;
  workH: number;
  workPixels: Uint8ClampedArray;
  fullPixels: Uint8ClampedArray;
  rmbgRes: RawMatteResult | null;
  modnetRes: RawMatteResult | null;
  mpRes: HumanSemanticMasks | null;
  objectStrictness: number;
  isolateMainSubject: boolean;
  removeBackgroundNoise: boolean;
  decontaminateHalos: boolean;
}

/**
 * Catmull-Rom bicubic upscaling of a normalized [0..1] matte to target resolution (w x h)
 * for smooth, stair-step-free contours.
 */
export function bicubicUpscaleMatte(
  src: Float32Array,
  mw: number,
  mh: number,
  w: number,
  h: number
): Float32Array {
  if (mw === w && mh === h) return new Float32Array(src);
  const out = new Float32Array(w * h);
  const scaleX = mw / w;
  const scaleY = mh / h;

  const cubic = (p0: number, p1: number, p2: number, p3: number, t: number): number => {
    const a = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3;
    const b = p0 - 2.5 * p1 + 2.0 * p2 - 0.5 * p3;
    const c = -0.5 * p0 + 0.5 * p2;
    return ((a * t + b) * t + c) * t + p1;
  };

  for (let y = 0; y < h; y++) {
    const sy = Math.max(0, Math.min(mh - 1.0001, (y + 0.5) * scaleY - 0.5));
    const iy = sy | 0;
    const fy = sy - iy;
    const y0 = iy > 0 ? iy - 1 : 0;
    const y1 = iy;
    const y2 = iy + 1 < mh ? iy + 1 : mh - 1;
    const y3 = iy + 2 < mh ? iy + 2 : mh - 1;
    const r0 = y0 * mw;
    const r1 = y1 * mw;
    const r2 = y2 * mw;
    const r3 = y3 * mw;
    const rowOut = y * w;

    for (let x = 0; x < w; x++) {
      const sx = Math.max(0, Math.min(mw - 1.0001, (x + 0.5) * scaleX - 0.5));
      const ix = sx | 0;
      const fx = sx - ix;
      const x0 = ix > 0 ? ix - 1 : 0;
      const x1 = ix;
      const x2 = ix + 1 < mw ? ix + 1 : mw - 1;
      const x3 = ix + 2 < mw ? ix + 2 : mw - 1;

      const c0 = cubic(src[r0 + x0], src[r0 + x1], src[r0 + x2], src[r0 + x3], fx);
      const c1 = cubic(src[r1 + x0], src[r1 + x1], src[r1 + x2], src[r1 + x3], fx);
      const c2 = cubic(src[r2 + x0], src[r2 + x1], src[r2 + x2], src[r2 + x3], fx);
      const c3 = cubic(src[r3 + x0], src[r3 + x1], src[r3 + x2], src[r3 + x3], fx);
      const v = cubic(c0, c1, c2, c3, fy);
      out[rowOut + x] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
  }
  return out;
}

/**
 * Fast bilinear upscaling for probability maps and high-res final matte transfer.
 */
export function bilinearUpscaleMask(
  src: Float32Array,
  mw: number,
  mh: number,
  w: number,
  h: number
): Float32Array {
  if (mw === w && mh === h) return new Float32Array(src);
  const out = new Float32Array(w * h);
  const scaleX = mw / w;
  const scaleY = mh / h;

  const x0Arr = new Int32Array(w);
  const x1Arr = new Int32Array(w);
  const fxArr = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const sx = Math.max(0, Math.min(mw - 1.0001, (x + 0.5) * scaleX - 0.5));
    const x0 = sx | 0;
    x0Arr[x] = x0;
    x1Arr[x] = x0 + 1 < mw ? x0 + 1 : x0;
    fxArr[x] = sx - x0;
  }

  for (let y = 0; y < h; y++) {
    const sy = Math.max(0, Math.min(mh - 1.0001, (y + 0.5) * scaleY - 0.5));
    const y0 = sy | 0;
    const y1 = y0 + 1 < mh ? y0 + 1 : y0;
    const fy = sy - y0;
    const fy1 = 1 - fy;
    const r0 = y0 * mw;
    const r1 = y1 * mw;
    const rowOut = y * w;

    for (let x = 0; x < w; x++) {
      const x0 = x0Arr[x];
      const x1 = x1Arr[x];
      const fx = fxArr[x];
      const fx1 = 1 - fx;

      const v =
        (src[r0 + x0] * fx1 + src[r0 + x1] * fx) * fy1 +
        (src[r1 + x0] * fx1 + src[r1 + x1] * fx) * fy;
      out[rowOut + x] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
  }
  return out;
}

/**
 * Fuses 1024x1024 RMBG-1.4, MODNet portrait alpha, and MediaPipe semantic human classes.
 */
export function fuseSegmentationSignals(
  rmbg: Float32Array | null,
  modnet: Float32Array | null,
  mpRaw: HumanSemanticMasks | null,
  w: number,
  h: number,
  objectStrictness: number
): {
  alpha: Float32Array;
  hairProb: Float32Array | null;
  humanProb: Float32Array | null;
  hasHuman: boolean;
} {
  const total = w * h;
  const strictNorm = Math.max(0, Math.min(100, objectStrictness)) / 100;

  let hairProb: Float32Array | null = null;
  let bodyPartProb: Float32Array | null = null;
  let humanProb: Float32Array | null = null;
  let hasHuman = false;

  if (mpRaw) {
    hairProb = bilinearUpscaleMask(mpRaw.hair, mpRaw.width, mpRaw.height, w, h);
    const bodySkin = bilinearUpscaleMask(mpRaw.bodySkin, mpRaw.width, mpRaw.height, w, h);
    const faceSkin = bilinearUpscaleMask(mpRaw.faceSkin, mpRaw.width, mpRaw.height, w, h);
    const clothes = bilinearUpscaleMask(mpRaw.clothes, mpRaw.width, mpRaw.height, w, h);
    const others = bilinearUpscaleMask(mpRaw.others, mpRaw.width, mpRaw.height, w, h);
    const bgProb = bilinearUpscaleMask(mpRaw.bg, mpRaw.width, mpRaw.height, w, h);

    bodyPartProb = new Float32Array(total);
    humanProb = new Float32Array(total);
    let humanCount = 0;

    for (let i = 0; i < total; i++) {
      const bp = Math.min(1, bodySkin[i] + faceSkin[i] + clothes[i] + others[i]);
      const hp = Math.min(1, Math.max(1 - bgProb[i], hairProb[i] + bp));
      bodyPartProb[i] = bp;
      humanProb[i] = hp;
      if (hp >= 0.5) humanCount++;
    }

    hasHuman = humanCount / total >= 0.012;
  }

  const fused = new Float32Array(total);

  if (rmbg && modnet && hasHuman && hairProb && bodyPartProb && humanProb) {
    const hazeFloor = 0.12 + strictNorm * 0.10;
    for (let i = 0; i < total; i++) {
      const r = rmbg[i];
      const m = modnet[i];
      const pH = hairProb[i];
      const pB = bodyPartProb[i];
      const pTot = humanProb[i];

      if (pH >= 0.16) {
        if (pH >= 0.65 && (r >= 0.35 || m >= 0.35 || pH >= 0.82)) {
          const coreBoost = pH >= 0.80 ? (pH - 0.12) * 0.96 : pH * 0.85;
          fused[i] = Math.max(r, m, coreBoost);
        } else if (m > r) {
          fused[i] = Math.max(r, m * 0.90);
        } else {
          fused[i] = Math.max(r, m);
        }
      } else if (pTot >= 0.32) {
        let val = Math.max(r, m * 0.94);
        if (pB >= 0.70) {
          val = Math.max(val, Math.min(0.95, pB * 0.94));
        } else if (pB >= 0.56 && (r >= 0.06 || m >= 0.06)) {
          val = Math.max(val, pB * 0.86);
        }
        fused[i] = val;
      } else {
        if (r >= 0.40) {
          fused[i] = m >= 0.30 ? r * 0.78 + Math.max(r, m) * 0.22 : r;
        } else if (m > r + 0.15 && pTot >= 0.10) {
          fused[i] = Math.max(r, m * 0.72);
        } else {
          const base = Math.min(r, Math.max(r * 0.85, m));
          fused[i] = base < hazeFloor && pTot < 0.08 ? base * 0.45 : base;
        }
      }
    }
  } else if (rmbg && modnet) {
    for (let i = 0; i < total; i++) {
      const r = rmbg[i];
      const m = modnet[i];
      if (r >= 0.82) {
        fused[i] = Math.max(r, m * 0.95);
      } else if (r >= 0.25 && m >= 0.25) {
        fused[i] = Math.max(r, r * 0.70 + m * 0.30);
      } else {
        fused[i] = r;
      }
    }
  } else if (rmbg) {
    if (hasHuman && hairProb && bodyPartProb && humanProb) {
      for (let i = 0; i < total; i++) {
        const r = rmbg[i];
        const pH = hairProb[i];
        const pB = bodyPartProb[i];
        let val = r;
        if (pH >= 0.76) val = Math.max(val, pH * 0.90);
        if (pB >= 0.80) val = Math.max(val, pB * 0.92);
        fused[i] = val;
      }
    } else {
      fused.set(rmbg);
    }
  } else if (modnet) {
    if (hasHuman && hairProb && bodyPartProb && humanProb) {
      for (let i = 0; i < total; i++) {
        const m = modnet[i];
        const pH = hairProb[i];
        const pB = bodyPartProb[i];
        let val = m;
        if (pH >= 0.72) val = Math.max(val, pH * 0.90);
        if (pB >= 0.72) val = Math.max(val, pB * 0.92);
        else if (humanProb[i] >= 0.55 && m >= 0.12) val = Math.max(val, humanProb[i] * 0.82);
        fused[i] = val;
      }
    } else {
      fused.set(modnet);
    }
  }

  // Local morphological pinhole solidification strictly inside deep garment/skin interior
  const probeDist = Math.max(3, Math.min(8, Math.round(Math.min(w, h) * 0.009)));
  const snap = new Float32Array(fused);
  const probeStride = probeDist * w;
  for (let y = probeDist; y < h - probeDist; y++) {
    const row = y * w;
    for (let x = probeDist; x < w - probeDist; x++) {
      const i = row + x;
      const a = snap[i];
      if (a >= 0.96 || a < 0.25) continue;
      if (hairProb && hairProb[i] >= 0.22) continue;

      if (
        snap[i - probeDist] >= 0.84 &&
        snap[i + probeDist] >= 0.84 &&
        snap[i - probeStride] >= 0.84 &&
        snap[i + probeStride] >= 0.84
      ) {
        fused[i] = Math.max(a, 0.985);
      }
    }
  }

  return { alpha: fused, hairProb, humanProb, hasHuman };
}

/**
 * O(N) Separable sliding-window box filter.
 */
function fastBoxFilter(
  src: Float32Array,
  w: number,
  h: number,
  r: number,
  tmp: Float32Array,
  dst: Float32Array
): void {
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    let count = 0;
    const initEnd = Math.min(w - 1, r);
    for (let x = 0; x <= initEnd; x++) {
      sum += src[row + x];
      count++;
    }
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / count;
      const addX = x + r + 1;
      if (addX < w) {
        sum += src[row + addX];
        count++;
      }
      const remX = x - r;
      if (remX >= 0) {
        sum -= src[row + remX];
        count--;
      }
    }
  }

  for (let x = 0; x < w; x++) {
    let sum = 0;
    let count = 0;
    const initEnd = Math.min(h - 1, r);
    for (let y = 0; y <= initEnd; y++) {
      sum += tmp[y * w + x];
      count++;
    }
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = sum / count;
      const addY = y + r + 1;
      if (addY < h) {
        sum += tmp[addY * w + x];
        count++;
      }
      const remY = y - r;
      if (remY >= 0) {
        sum -= tmp[remY * w + x];
        count--;
      }
    }
  }
}

/**
 * Fast 3-Channel RGB Color Guided Filter (He & Sun, s = 2 subsampling).
 * Computes full 3x3 RGB covariance at half resolution (~4x faster) and evaluates
 * linear edge-snapping exclusively on boundary-band full-resolution RGB pixels.
 */
export function applyFastRgbBoundaryGuidedFilter(
  pixels: Uint8ClampedArray,
  alpha: Float32Array,
  hairProb: Float32Array | null,
  w: number,
  h: number,
  radius: number,
  eps = 0.0008
): Float32Array {
  if (w < 8 || h < 8) return new Float32Array(alpha);

  const total = w * h;
  const inv255 = 1 / 255;

  const rCh = new Float32Array(total);
  const gCh = new Float32Array(total);
  const bCh = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    rCh[i] = pixels[p] * inv255;
    gCh[i] = pixels[p + 1] * inv255;
    bCh[i] = pixels[p + 2] * inv255;
  }

  // Downsample 2x2 for fast 3x3 covariance solve
  const hw = Math.max(2, Math.floor(w / 2));
  const hh = Math.max(2, Math.floor(h / 2));
  const hTotal = hw * hh;
  const rH = new Float32Array(hTotal);
  const gH = new Float32Array(hTotal);
  const bH = new Float32Array(hTotal);
  const pH = new Float32Array(hTotal);

  for (let hy = 0; hy < hh; hy++) {
    const y0 = hy * 2;
    const r0 = y0 * w;
    const r1 = (y0 + 1 < h ? y0 + 1 : y0) * w;
    const hRow = hy * hw;
    for (let hx = 0; hx < hw; hx++) {
      const x0 = hx * 2;
      const x1 = x0 + 1 < w ? x0 + 1 : x0;
      const hi = hRow + hx;
      rH[hi] = 0.25 * (rCh[r0 + x0] + rCh[r0 + x1] + rCh[r1 + x0] + rCh[r1 + x1]);
      gH[hi] = 0.25 * (gCh[r0 + x0] + gCh[r0 + x1] + gCh[r1 + x0] + gCh[r1 + x1]);
      bH[hi] = 0.25 * (bCh[r0 + x0] + bCh[r0 + x1] + bCh[r1 + x0] + bCh[r1 + x1]);
      pH[hi] = 0.25 * (alpha[r0 + x0] + alpha[r0 + x1] + alpha[r1 + x0] + alpha[r1 + x1]);
    }
  }

  const hRad = Math.max(1, Math.round(radius / 2));
  const tmp = new Float32Array(hTotal);
  const work = new Float32Array(hTotal);

  const mR = new Float32Array(hTotal);
  const mG = new Float32Array(hTotal);
  const mB = new Float32Array(hTotal);
  const mP = new Float32Array(hTotal);

  fastBoxFilter(rH, hw, hh, hRad, tmp, mR);
  fastBoxFilter(gH, hw, hh, hRad, tmp, mG);
  fastBoxFilter(bH, hw, hh, hRad, tmp, mB);
  fastBoxFilter(pH, hw, hh, hRad, tmp, mP);

  const mRR = new Float32Array(hTotal);
  const mRG = new Float32Array(hTotal);
  const mRB = new Float32Array(hTotal);
  const mGG = new Float32Array(hTotal);
  const mGB = new Float32Array(hTotal);
  const mBB = new Float32Array(hTotal);

  const mulBox = (a: Float32Array, b: Float32Array, out: Float32Array) => {
    for (let i = 0; i < hTotal; i++) work[i] = a[i] * b[i];
    fastBoxFilter(work, hw, hh, hRad, tmp, out);
  };

  mulBox(rH, rH, mRR);
  mulBox(rH, gH, mRG);
  mulBox(rH, bH, mRB);
  mulBox(gH, gH, mGG);
  mulBox(gH, bH, mGB);
  mulBox(bH, bH, mBB);

  const mRP = new Float32Array(hTotal);
  const mGP = new Float32Array(hTotal);
  const mBP = new Float32Array(hTotal);
  mulBox(rH, pH, mRP);
  mulBox(gH, pH, mGP);
  mulBox(bH, pH, mBP);

  const aR = mRR;
  const aG = mRG;
  const aB = mRB;
  const bCoef = mGG;

  for (let i = 0; i < hTotal; i++) {
    const mr = mR[i];
    const mg = mG[i];
    const mb = mB[i];
    const mp = mP[i];

    const sRR = mRR[i] - mr * mr + eps;
    const sRG = mRG[i] - mr * mg;
    const sRB = mRB[i] - mr * mb;
    const sGG = mGG[i] - mg * mg + eps;
    const sGB = mGB[i] - mg * mb;
    const sBB = mBB[i] - mb * mb + eps;

    const cR = mRP[i] - mr * mp;
    const cG = mGP[i] - mg * mp;
    const cB = mBP[i] - mb * mp;

    const C00 = sGG * sBB - sGB * sGB;
    const C01 = sRB * sGB - sRG * sBB;
    const C02 = sRG * sGB - sRB * sGG;
    const C11 = sRR * sBB - sRB * sRB;
    const C12 = sRG * sRB - sRR * sGB;
    const C22 = sRR * sGG - sRG * sRG;

    const det = sRR * C00 + sRG * C01 + sRB * C02;
    if (Math.abs(det) < 1e-12) {
      aR[i] = 0;
      aG[i] = 0;
      aB[i] = 0;
      bCoef[i] = mp;
    } else {
      const invDet = 1 / det;
      const ar = (C00 * cR + C01 * cG + C02 * cB) * invDet;
      const ag = (C01 * cR + C11 * cG + C12 * cB) * invDet;
      const ab = (C02 * cR + C12 * cG + C22 * cB) * invDet;
      aR[i] = ar;
      aG[i] = ag;
      aB[i] = ab;
      bCoef[i] = mp - ar * mr - ag * mg - ab * mb;
    }
  }

  const meanAR = mRP;
  const meanAG = mGP;
  const meanAB = mBP;
  const meanB = mGB;
  fastBoxFilter(aR, hw, hh, hRad, tmp, meanAR);
  fastBoxFilter(aG, hw, hh, hRad, tmp, meanAG);
  fastBoxFilter(aB, hw, hh, hRad, tmp, meanAB);
  fastBoxFilter(bCoef, hw, hh, hRad, tmp, meanB);

  const guided = new Float32Array(total);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const fy = Math.max(0, Math.min(hh - 1.0001, (y + 0.5) * 0.5 - 0.5));
    const y0 = fy | 0;
    const y1 = y0 + 1 < hh ? y0 + 1 : y0;
    const wy1 = fy - y0;
    const wy0 = 1 - wy1;
    const hy0 = y0 * hw;
    const hy1 = y1 * hw;

    for (let x = 0; x < w; x++) {
      const i = row + x;
      const raw = alpha[i];
      if (raw <= 0.015) {
        guided[i] = 0;
      } else if (raw >= 0.94) {
        guided[i] = 1;
      } else {
        const fx = Math.max(0, Math.min(hw - 1.0001, (x + 0.5) * 0.5 - 0.5));
        const x0 = fx | 0;
        const x1 = x0 + 1 < hw ? x0 + 1 : x0;
        const wx1 = fx - x0;
        const wx0 = 1 - wx1;

        const w00 = wx0 * wy0;
        const w01 = wx1 * wy0;
        const w10 = wx0 * wy1;
        const w11 = wx1 * wy1;
        const i00 = hy0 + x0;
        const i01 = hy0 + x1;
        const i10 = hy1 + x0;
        const i11 = hy1 + x1;

        const ar = meanAR[i00] * w00 + meanAR[i01] * w01 + meanAR[i10] * w10 + meanAR[i11] * w11;
        const ag = meanAG[i00] * w00 + meanAG[i01] * w01 + meanAG[i10] * w10 + meanAG[i11] * w11;
        const ab = meanAB[i00] * w00 + meanAB[i01] * w01 + meanAB[i10] * w10 + meanAB[i11] * w11;
        const bc = meanB[i00] * w00 + meanB[i01] * w01 + meanB[i10] * w10 + meanB[i11] * w11;

        const q = ar * rCh[i] + ag * gCh[i] + ab * bCh[i] + bc;
        const clampedQ = q < 0 ? 0 : q > 1 ? 1 : q;
        const isHair = hairProb !== null && hairProb[i] >= 0.20;
        const guideWeight = isHair ? 0.72 : 0.62;
        const blended = clampedQ * guideWeight + raw * (1 - guideWeight);

        if (!isHair && raw >= 0.78) {
          guided[i] = Math.max(raw, blended);
        } else if (!isHair && raw >= 0.52) {
          guided[i] = Math.max(raw * 0.92, blended);
        } else {
          guided[i] = blended;
        }
      }
    }
  }

  // Light sub-pixel 3x3 AA strictly on smooth non-hair boundaries (zero blur/feathering)
  const out = new Float32Array(guided);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      const gVal = guided[i];
      if (gVal <= 0.02 || gVal >= 0.95) continue;
      if (hairProb && hairProb[i] >= 0.18) continue;

      const tl = guided[i - w - 1], tc = guided[i - w], tr = guided[i - w + 1];
      const ml = guided[i - 1],     mc = gVal,           mr = guided[i + 1];
      const bl = guided[i + w - 1], bc = guided[i + w], br = guided[i + w + 1];

      let minN = tl, maxN = tl;
      if (tc < minN) minN = tc; else if (tc > maxN) maxN = tc;
      if (tr < minN) minN = tr; else if (tr > maxN) maxN = tr;
      if (ml < minN) minN = ml; else if (ml > maxN) maxN = ml;
      if (mc < minN) minN = mc; else if (mc > maxN) maxN = mc;
      if (mr < minN) minN = mr; else if (mr > maxN) maxN = mr;
      if (bl < minN) minN = bl; else if (bl > maxN) maxN = bl;
      if (bc < minN) minN = bc; else if (bc > maxN) maxN = bc;
      if (br < minN) minN = br; else if (br > maxN) maxN = br;

      if (maxN >= 0.80 && minN <= 0.18) {
        const sm = (tl + tr + bl + br + 2 * (tc + ml + mr + bc) + 4 * mc) * 0.0625;
        out[i] = sm * 0.35 + mc * 0.65;
      }
    }
  }

  return out;
}

/**
 * Removes tiny disconnected background noise specks while preserving the complete subject
 * and any meaningful human components.
 */
export function removeTinyBackgroundSpecksFloat(
  matte: Float32Array,
  humanProb: Float32Array | null,
  w: number,
  h: number,
  isolateMainSubject: boolean
): void {
  const total = w * h;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const components: { pixels: Int32Array; size: number; humanHits: number }[] = [];
  let maxSize = 0;

  for (let i = 0; i < total; i++) {
    if (matte[i] > 0.11 && visited[i] === 0) {
      let head = 0;
      let tail = 0;
      let humanHits = 0;
      queue[tail++] = i;
      visited[i] = 1;

      while (head < tail) {
        const curr = queue[head++];
        if (humanProb && humanProb[curr] >= 0.50) humanHits++;
        const cy = (curr / w) | 0;
        const cx = curr - cy * w;

        if (cy > 0) {
          const up = curr - w;
          if (visited[up] === 0 && matte[up] > 0.11) {
            visited[up] = 1;
            queue[tail++] = up;
          }
        }
        if (cy < h - 1) {
          const dn = curr + w;
          if (visited[dn] === 0 && matte[dn] > 0.11) {
            visited[dn] = 1;
            queue[tail++] = dn;
          }
        }
        if (cx > 0) {
          const lf = curr - 1;
          if (visited[lf] === 0 && matte[lf] > 0.11) {
            visited[lf] = 1;
            queue[tail++] = lf;
          }
        }
        if (cx < w - 1) {
          const rt = curr + 1;
          if (visited[rt] === 0 && matte[rt] > 0.11) {
            visited[rt] = 1;
            queue[tail++] = rt;
          }
        }
      }

      if (tail > maxSize) maxSize = tail;
      components.push({ pixels: queue.slice(0, tail), size: tail, humanHits });
    }
  }

  if (components.length <= 1 || maxSize === 0) return;

  const minKeepSize = Math.max(48, Math.floor(maxSize * (isolateMainSubject ? 0.008 : 0.004)));
  for (const comp of components) {
    const isTinySpeck = comp.size < minKeepSize;
    const isUnrelatedFragment =
      isolateMainSubject &&
      comp.size < maxSize * 0.12 &&
      humanProb !== null &&
      comp.humanHits < Math.max(12, comp.size * 0.15);

    if (isTinySpeck || isUnrelatedFragment) {
      const pts = comp.pixels;
      for (let j = 0; j < pts.length; j++) {
        matte[pts[j]] = 0;
      }
    }
  }
}

export function removeTinyBackgroundSpecks(
  alphaBytes: Uint8ClampedArray,
  humanProb: Float32Array | null,
  w: number,
  h: number,
  isolateMainSubject: boolean
): void {
  const total = w * h;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const components: { pixels: Int32Array; size: number; humanHits: number }[] = [];
  let maxSize = 0;

  for (let i = 0; i < total; i++) {
    if (alphaBytes[i] > 28 && visited[i] === 0) {
      let head = 0;
      let tail = 0;
      let humanHits = 0;
      queue[tail++] = i;
      visited[i] = 1;

      while (head < tail) {
        const curr = queue[head++];
        if (humanProb && humanProb[curr] >= 0.50) humanHits++;
        const cy = (curr / w) | 0;
        const cx = curr - cy * w;

        if (cy > 0) {
          const up = curr - w;
          if (visited[up] === 0 && alphaBytes[up] > 28) {
            visited[up] = 1;
            queue[tail++] = up;
          }
        }
        if (cy < h - 1) {
          const dn = curr + w;
          if (visited[dn] === 0 && alphaBytes[dn] > 28) {
            visited[dn] = 1;
            queue[tail++] = dn;
          }
        }
        if (cx > 0) {
          const lf = curr - 1;
          if (visited[lf] === 0 && alphaBytes[lf] > 28) {
            visited[lf] = 1;
            queue[tail++] = lf;
          }
        }
        if (cx < w - 1) {
          const rt = curr + 1;
          if (visited[rt] === 0 && alphaBytes[rt] > 28) {
            visited[rt] = 1;
            queue[tail++] = rt;
          }
        }
      }

      if (tail > maxSize) maxSize = tail;
      components.push({ pixels: queue.slice(0, tail), size: tail, humanHits });
    }
  }

  if (components.length <= 1 || maxSize === 0) return;

  const minKeepSize = Math.max(48, Math.floor(maxSize * (isolateMainSubject ? 0.008 : 0.004)));
  for (const comp of components) {
    const isTinySpeck = comp.size < minKeepSize;
    const isUnrelatedFragment =
      isolateMainSubject &&
      comp.size < maxSize * 0.12 &&
      humanProb !== null &&
      comp.humanHits < Math.max(12, comp.size * 0.15);

    if (isTinySpeck || isUnrelatedFragment) {
      const pts = comp.pixels;
      for (let j = 0; j < pts.length; j++) {
        alphaBytes[pts[j]] = 0;
      }
    }
  }
}

/**
 * Decontaminates ONLY edge/fringe pixels where physical alpha mixing baked background color into
 * hair, skin, ears, neck, or clothing. Keeps interior subject pixels 100% original.
 */
export function decontaminateEdgeColors(
  pixels: Uint8ClampedArray,
  alphaBytes: Uint8ClampedArray,
  w: number,
  h: number
): void {
  const total = w * h;
  const orig = new Uint8ClampedArray(pixels);
  const cleanFg = new Uint8Array(total);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      const a = alphaBytes[idx];
      if (a >= 250) {
        const hasSolidNeighborhood =
          (x < 2 || alphaBytes[idx - 2] >= 235) &&
          (x >= w - 2 || alphaBytes[idx + 2] >= 235) &&
          (y < 2 || alphaBytes[idx - 2 * w] >= 235) &&
          (y >= h - 2 || alphaBytes[idx + 2 * w] >= 235);
        cleanFg[idx] = hasSolidNeighborhood ? 2 : 1;
      } else if (a >= 232) {
        cleanFg[idx] = 1;
      }
    }
  }

  const dirs = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-1, -1], [1, -1], [-1, 1], [1, 1],
  ];
  const fgRadiiDeep = [2, 3, 5, 8, 12];
  const fgRadiiFallback = [1, 2, 4, 6];
  const bgRadii = [2, 4, 7, 11, 16];
  const inv2SigmaSq = 1 / (2 * 34 * 34);

  const clampByte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      const a = alphaBytes[idx];
      if (a <= 3) continue;

      let rimDist = 0;
      if (a >= 248) {
        const nearTrans1 =
          (x > 0 && alphaBytes[idx - 1] < 185) ||
          (x < w - 1 && alphaBytes[idx + 1] < 185) ||
          (y > 0 && alphaBytes[idx - w] < 185) ||
          (y < h - 1 && alphaBytes[idx + w] < 185);
        if (nearTrans1) {
          rimDist = 1;
        } else {
          const nearTrans2 =
            (x > 1 && alphaBytes[idx - 2] < 185) ||
            (x < w - 2 && alphaBytes[idx + 2] < 185) ||
            (y > 1 && alphaBytes[idx - 2 * w] < 185) ||
            (y < h - 2 && alphaBytes[idx + 2 * w] < 185);
          if (!nearTrans2) continue;
          rimDist = 2;
        }
      }

      const p = idx * 4;
      const r = orig[p];
      const g = orig[p + 1];
      const b = orig[p + 2];

      let bgSumR = 0, bgSumG = 0, bgSumB = 0, bgCnt = 0;
      for (let ri = 0; ri < bgRadii.length && bgCnt === 0; ri++) {
        const rad = bgRadii[ri];
        for (let di = 0; di < 8; di++) {
          const nx = x + dirs[di][0] * rad;
          const ny = y + dirs[di][1] * rad;
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const nIdx = ny * w + nx;
          if (alphaBytes[nIdx] <= 3) {
            const np = nIdx * 4;
            bgSumR += orig[np];
            bgSumG += orig[np + 1];
            bgSumB += orig[np + 2];
            bgCnt++;
          }
        }
      }

      const hasBg = bgCnt > 0;
      const bgR = hasBg ? bgSumR / bgCnt : 0;
      const bgG = hasBg ? bgSumG / bgCnt : 0;
      const bgB = hasBg ? bgSumB / bgCnt : 0;

      let fgSumR = 0, fgSumG = 0, fgSumB = 0, fgW = 0;
      let cohSumR = 0, cohSumG = 0, cohSumB = 0, cohW = 0;
      let fgSampleCount = 0;

      for (let ri = 0; ri < fgRadiiDeep.length && (fgSampleCount < 6 || ri === 0); ri++) {
        const rad = fgRadiiDeep[ri];
        for (let di = 0; di < 8; di++) {
          const nx = x + dirs[di][0] * rad;
          const ny = y + dirs[di][1] * rad;
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const nIdx = ny * w + nx;
          if (cleanFg[nIdx] === 2) {
            const np = nIdx * 4;
            const nr = orig[np], ng = orig[np + 1], nb = orig[np + 2];
            const distSq = (nr - r) * (nr - r) + (ng - g) * (ng - g) + (nb - b) * (nb - b);

            let lineWt = 1 / (1 + distSq / 750);
            if (hasBg) {
              const vx = bgR - nr, vy = bgG - ng, vz = bgB - nb;
              const vLenSq = vx * vx + vy * vy + vz * vz;
              if (vLenSq > 64) {
                const tProj = Math.max(
                  0,
                  Math.min(1, ((r - nr) * vx + (g - ng) * vy + (b - nb) * vz) / vLenSq)
                );
                const px = nr + tProj * vx - r;
                const py = ng + tProj * vy - g;
                const pz = nb + tProj * vz - b;
                const perpSq = px * px + py * py + pz * pz;
                lineWt = 1 / (1 + perpSq / 180 + distSq / 1400);
              }
            }

            fgSumR += nr * lineWt;
            fgSumG += ng * lineWt;
            fgSumB += nb * lineWt;
            fgW += lineWt;
            fgSampleCount++;

            if (distSq < 9500) {
              const cohWt = Math.exp(-distSq * inv2SigmaSq);
              if (cohWt > 0.02) {
                cohSumR += nr * cohWt;
                cohSumG += ng * cohWt;
                cohSumB += nb * cohWt;
                cohW += cohWt;
              }
            }
          }
        }
      }

      if (fgW === 0) {
        for (let ri = 0; ri < fgRadiiFallback.length && fgW === 0; ri++) {
          const rad = fgRadiiFallback[ri];
          for (let di = 0; di < 8; di++) {
            const nx = x + dirs[di][0] * rad;
            const ny = y + dirs[di][1] * rad;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
            const nIdx = ny * w + nx;
            if (cleanFg[nIdx] >= 1) {
              const np = nIdx * 4;
              const nr = orig[np], ng = orig[np + 1], nb = orig[np + 2];
              const distSq = (nr - r) * (nr - r) + (ng - g) * (ng - g) + (nb - b) * (nb - b);
              const wt = 1 / (1 + distSq / 900);
              fgSumR += nr * wt;
              fgSumG += ng * wt;
              fgSumB += nb * wt;
              fgW += wt;
              if (distSq < 9500) {
                const cohWt = Math.exp(-distSq * inv2SigmaSq);
                if (cohWt > 0.02) {
                  cohSumR += nr * cohWt;
                  cohSumG += ng * cohWt;
                  cohSumB += nb * cohWt;
                  cohW += cohWt;
                }
              }
            }
          }
        }
      }

      if (fgW === 0) continue;
      const useCoh = cohW > 0.15;
      const fgR = useCoh ? cohSumR / cohW : fgSumR / fgW;
      const fgG = useCoh ? cohSumG / cohW : fgSumG / fgW;
      const fgB = useCoh ? cohSumB / cohW : fgSumB / fgW;
      const fgDistP = Math.hypot(r - fgR, g - fgG, b - fgB);
      const aNorm = a / 255;

      if (hasBg) {
        const dR = bgR - fgR;
        const dG = bgG - fgG;
        const dB = bgB - fgB;
        const dLenSq = dR * dR + dG * dG + dB * dB;

        if (dLenSq > 324) {
          const tLeak = ((r - fgR) * dR + (g - fgG) * dG + (b - fgB) * dB) / dLenSq;
          const projR = fgR + tLeak * dR;
          const projG = fgG + tLeak * dG;
          const projB = fgB + tLeak * dB;
          const orthoSq =
            (r - projR) * (r - projR) + (g - projG) * (g - projG) + (b - projB) * (b - projB);

          if (tLeak > 0.04 && orthoSq < Math.max(360, dLenSq * 0.18)) {
            if (a < 248) {
              const clampedLeak = Math.min(0.94, Math.max(0, tLeak));
              const unmixedR = clampByte(r - clampedLeak * dR);
              const unmixedG = clampByte(g - clampedLeak * dG);
              const unmixedB = clampByte(b - clampedLeak * dB);
              const fgStability = aNorm < 0.45 ? (1 - aNorm * 1.8) * 0.55 : 0;
              pixels[p] = clampByte(unmixedR * (1 - fgStability) + fgR * fgStability);
              pixels[p + 1] = clampByte(unmixedG * (1 - fgStability) + fgG * fgStability);
              pixels[p + 2] = clampByte(unmixedB * (1 - fgStability) + fgB * fgStability);
              continue;
            } else if (fgDistP > 10 && tLeak > 0.10 && tLeak < 0.85) {
              const spillWeight = rimDist === 1 ? 0.85 : 0.45;
              const removeAmt = tLeak * spillWeight;
              pixels[p] = clampByte(r - removeAmt * dR);
              pixels[p + 1] = clampByte(g - removeAmt * dG);
              pixels[p + 2] = clampByte(b - removeAmt * dB);
              continue;
            }
          }
        }
      }

      if (a < 180 && fgDistP > 18 && hasBg) {
        const bgDistP = Math.hypot(r - bgR, g - bgG, b - bgB);
        if (bgDistP < fgDistP) {
          const blend = Math.pow(1 - aNorm, 0.9) * 0.75;
          pixels[p] = clampByte(r * (1 - blend) + fgR * blend);
          pixels[p + 1] = clampByte(g * (1 - blend) + fgG * blend);
          pixels[p + 2] = clampByte(b * (1 - blend) + fgB * blend);
        }
      }
    }
  }
}

/**
 * Runs complete fusion, guided matting, speck removal, and edge decontamination on fullPixels.
 */
export function processMattePipeline(params: PipelineProcessParams): Uint8ClampedArray {
  const {
    w,
    h,
    workW,
    workH,
    workPixels,
    fullPixels,
    rmbgRes,
    modnetRes,
    mpRes,
    objectStrictness,
    isolateMainSubject,
    removeBackgroundNoise,
    decontaminateHalos,
  } = params;

  const rmbgWork = rmbgRes
    ? bicubicUpscaleMatte(rmbgRes.data, rmbgRes.width, rmbgRes.height, workW, workH)
    : null;
  const modnetWork = modnetRes
    ? bicubicUpscaleMatte(modnetRes.data, modnetRes.width, modnetRes.height, workW, workH)
    : null;

  const { alpha: fusedWork, hairProb, humanProb } = fuseSegmentationSignals(
    rmbgWork,
    modnetWork,
    mpRes,
    workW,
    workH,
    objectStrictness
  );

  const guidedRadius = Math.max(2, Math.min(4, Math.round(Math.max(workW, workH) / 340)));
  const refinedWork = applyFastRgbBoundaryGuidedFilter(
    workPixels,
    fusedWork,
    hairProb,
    workW,
    workH,
    guidedRadius,
    0.0008
  );

  if (removeBackgroundNoise) {
    removeTinyBackgroundSpecksFloat(refinedWork, humanProb, workW, workH, isolateMainSubject);
  }

  const refinedFull =
    workW === w && workH === h
      ? refinedWork
      : bilinearUpscaleMask(refinedWork, workW, workH, w, h);

  const total = w * h;
  const strictNorm = Math.max(0, Math.min(100, objectStrictness)) / 100;
  const lowCut = 0.025 + strictNorm * 0.035;
  const highCut = 0.92;
  const invRange = 1 / (highCut - lowCut);

  const alphaBytes = new Uint8ClampedArray(total);
  for (let i = 0; i < total; i++) {
    const a = refinedFull[i];
    if (a <= lowCut) {
      alphaBytes[i] = 0;
    } else if (a >= highCut) {
      alphaBytes[i] = 255;
    } else {
      const t = (a - lowCut) * invRange;
      const smooth = t * t * (3 - 2 * t);
      alphaBytes[i] = Math.round((t * 0.55 + smooth * 0.45) * 255);
    }
  }

  if (decontaminateHalos) {
    decontaminateEdgeColors(fullPixels, alphaBytes, w, h);
  }

  for (let i = 0; i < total; i++) {
    fullPixels[i * 4 + 3] = alphaBytes[i];
  }

  return fullPixels;
}
