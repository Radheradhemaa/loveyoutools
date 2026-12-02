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

export interface CutoutProcessParams {
  fullPixels: Uint8ClampedArray;
  w: number;
  h: number;
  rmbgRes: RawMatteResult | null;
  modnetRes: RawMatteResult | null;
  mpRes: HumanSemanticMasks | null;
  selfieRes?: RawMatteResult | null;
  objectStrictness: number;
  isolateMainSubject: boolean;
  removeBackgroundNoise: boolean;
  decontaminateHalos: boolean;
  isMobile: boolean;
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
    const iy = Math.floor(sy);
    const fy = sy - iy;
    const y0 = Math.max(0, iy - 1);
    const y1 = iy;
    const y2 = Math.min(mh - 1, iy + 1);
    const y3 = Math.min(mh - 1, iy + 2);
    const r0 = y0 * mw;
    const r1 = y1 * mw;
    const r2 = y2 * mw;
    const r3 = y3 * mw;
    const rowOut = y * w;

    for (let x = 0; x < w; x++) {
      const sx = Math.max(0, Math.min(mw - 1.0001, (x + 0.5) * scaleX - 0.5));
      const ix = Math.floor(sx);
      const fx = sx - ix;
      const x0 = Math.max(0, ix - 1);
      const x1 = ix;
      const x2 = Math.min(mw - 1, ix + 1);
      const x3 = Math.min(mw - 1, ix + 2);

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
 * Fast bilinear upscaling for probability maps.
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

  for (let y = 0; y < h; y++) {
    const sy = Math.max(0, Math.min(mh - 1.0001, (y + 0.5) * scaleY - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(mh - 1, y0 + 1);
    const fy = sy - y0;
    const fy1 = 1 - fy;
    const r0 = y0 * mw;
    const r1 = y1 * mw;
    const rowOut = y * w;

    for (let x = 0; x < w; x++) {
      const sx = Math.max(0, Math.min(mw - 1.0001, (x + 0.5) * scaleX - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(mw - 1, x0 + 1);
      const fx = sx - x0;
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
 * Fast area-averaged RGBA downscaler for working resolution guided matting.
 */
function downscaleRgbaForWork(
  src: Uint8ClampedArray,
  sw: number,
  sh: number,
  dw: number,
  dh: number
): Uint8ClampedArray {
  if (sw === dw && sh === dh) return src;
  const dst = new Uint8ClampedArray(dw * dh * 4);
  const scaleX = sw / dw;
  const scaleY = sh / dh;

  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.floor((y + 0.5) * scaleY));
    const sy1 = Math.min(sh - 1, sy + 1);
    const rowDst = y * dw * 4;
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(sw - 1, Math.floor((x + 0.5) * scaleX));
      const sx1 = Math.min(sw - 1, sx + 1);
      const p00 = (sy * sw + sx) * 4;
      const p10 = (sy * sw + sx1) * 4;
      const p01 = (sy1 * sw + sx) * 4;
      const p11 = (sy1 * sw + sx1) * 4;
      const dp = rowDst + x * 4;
      dst[dp] = (src[p00] + src[p10] + src[p01] + src[p11]) >> 2;
      dst[dp + 1] = (src[p00 + 1] + src[p10 + 1] + src[p01 + 1] + src[p11 + 1]) >> 2;
      dst[dp + 2] = (src[p00 + 2] + src[p10 + 2] + src[p01 + 2] + src[p11 + 2]) >> 2;
      dst[dp + 3] = 255;
    }
  }
  return dst;
}

/**
 * Fuses RMBG-1.4, MODNet portrait alpha, MediaPipe Multiclass human classes, and MediaPipe SelfieSegmenter.
 */
export function fuseSegmentationSignals(
  rmbg: Float32Array | null,
  modnet: Float32Array | null,
  mpRaw: HumanSemanticMasks | null,
  selfieSeg: Float32Array | null,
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
  } else if (selfieSeg) {
    let sCount = 0;
    for (let i = 0; i < total; i++) {
      if (selfieSeg[i] >= 0.5) sCount++;
    }
    hasHuman = sCount / total >= 0.012;
  }

  const fused = new Float32Array(total);

  if (rmbg && modnet && hasHuman && hairProb && bodyPartProb && humanProb) {
    for (let i = 0; i < total; i++) {
      const r = rmbg[i];
      const m = modnet[i];
      const pH = hairProb[i];
      const pB = bodyPartProb[i];
      const pTot = humanProb[i];
      const s = selfieSeg ? selfieSeg[i] : 0;

      if (pH >= 0.16) {
        if (pH >= 0.68 && (r >= 0.35 || m >= 0.35 || pH >= 0.84)) {
          const coreBoost = pH >= 0.82 ? Math.min(0.92, (pH - 0.08) * 0.96) : pH * 0.84;
          fused[i] = Math.max(r, m, coreBoost);
        } else if (m > r) {
          fused[i] = Math.max(r, m * 0.90);
        } else {
          fused[i] = Math.max(r, m);
        }
      } else if (pTot >= 0.36 || s >= 0.58) {
        let val = Math.max(r, m * 0.94);
        // Only let coarse MediaPipe boost weak matte where strong dual interior consensus exists,
        // and cap rescue alpha < 0.94 so RGB guided filter ALWAYS snaps it cleanly to the true edge.
        if (pB >= 0.74 && s >= 0.74) {
          const rescue = Math.min(0.89, Math.max(pB, s) * 0.91);
          val = Math.max(val, rescue);
        } else if (pB >= 0.56 && s >= 0.58 && (r >= 0.12 || m >= 0.12)) {
          val = Math.max(val, Math.min(0.86, Math.max(pB, s) * 0.88));
        } else if (pB >= 0.84 || s >= 0.86) {
          val = Math.max(val, Math.min(0.87, Math.max(pB, s) * 0.88));
        }
        fused[i] = val;
      } else {
        if (r >= 0.42) {
          fused[i] = m >= 0.30 ? r * 0.78 + Math.max(r, m) * 0.22 : r;
        } else if (m > r + 0.18 && pTot >= 0.14) {
          fused[i] = Math.max(r, m * 0.68);
        } else {
          const hazeFloor = 0.15 + strictNorm * 0.10;
          const base = Math.min(r, Math.max(r * 0.82, m));
          fused[i] = base < hazeFloor && pTot < 0.14 && s < 0.16 ? base * 0.20 : base;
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
        const s = selfieSeg ? selfieSeg[i] : 0;
        let val = r;
        if (pH >= 0.76) val = Math.max(val, Math.min(0.89, pH * 0.90));
        if ((pB >= 0.74 && s >= 0.72) || pB >= 0.84) {
          val = Math.max(val, Math.min(0.89, Math.max(pB, s) * 0.90));
        }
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
        const pTot = humanProb[i];
        const s = selfieSeg ? selfieSeg[i] : 0;
        let val = m;

        if (pH >= 0.18) {
          // Hair region: preserve MODNet fine strands + deep semantic support for dark-on-dark hair
          if (pH >= 0.72 || (pH >= 0.52 && s >= 0.58)) {
            val = Math.max(m, Math.min(0.89, Math.max(pH, s) * 0.90));
          } else {
            val = m;
          }
        } else if (pB >= 0.72 && s >= 0.72) {
          // Deep consensus rescues white-on-white & blue-on-blue while staying < 0.94 so guided filter snaps to true edge
          val = Math.max(m, Math.min(0.89, Math.max(pB, s) * 0.90));
        } else if (pB >= 0.56 && s >= 0.58 && m >= 0.10) {
          val = Math.max(m, Math.min(0.86, Math.max(pB, s) * 0.88));
        } else if (pB >= 0.84 || s >= 0.86) {
          val = Math.max(m, Math.min(0.87, Math.max(pB, s) * 0.88));
        } else if (pTot >= 0.62 && m >= 0.16) {
          val = Math.max(m, Math.min(0.84, pTot * 0.82));
        } else if (pTot < 0.16 && (!selfieSeg || s < 0.16)) {
          // Suppress MODNet background false positives (haze/shadows/chairs) outside human region
          val = m * 0.15;
        }

        fused[i] = val;
      }
    } else if (hasHuman && selfieSeg) {
      for (let i = 0; i < total; i++) {
        const m = modnet[i];
        const s = selfieSeg[i];
        if (s >= 0.82) fused[i] = Math.max(m, Math.min(0.88, s * 0.90));
        else if (s < 0.14) fused[i] = m * 0.18;
        else fused[i] = m;
      }
    } else {
      fused.set(modnet);
    }
  }

  // Local pinhole solidification strictly inside deep garment/skin interior
  const probeDist = Math.max(3, Math.min(9, Math.round(Math.min(w, h) * 0.009)));
  const snap = new Float32Array(fused);
  for (let y = probeDist; y < h - probeDist; y++) {
    const row = y * w;
    for (let x = probeDist; x < w - probeDist; x++) {
      const i = row + x;
      const a = snap[i];
      if (a >= 0.96 || a < 0.35) continue;
      if (hairProb && hairProb[i] >= 0.18) continue;

      if (
        snap[i - probeDist] >= 0.88 &&
        snap[i + probeDist] >= 0.88 &&
        snap[i - probeDist * w] >= 0.88 &&
        snap[i + probeDist * w] >= 0.88
      ) {
        fused[i] = Math.max(a, 0.985);
      }
    }
  }

  return { alpha: fused, hairProb, humanProb, hasHuman };
}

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
 * Full 3-Channel RGB Color Guided Filter applied strictly in the boundary band.
 */
export function applyRgbBoundaryGuidedFilter(
  pixels: Uint8ClampedArray,
  alpha: Float32Array,
  hairProb: Float32Array | null,
  w: number,
  h: number,
  radius: number,
  eps = 0.0008
): Float32Array {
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

  const tmp = new Float32Array(total);
  const work = new Float32Array(total);

  const mR = new Float32Array(total);
  const mG = new Float32Array(total);
  const mB = new Float32Array(total);
  const mP = new Float32Array(total);

  fastBoxFilter(rCh, w, h, radius, tmp, mR);
  fastBoxFilter(gCh, w, h, radius, tmp, mG);
  fastBoxFilter(bCh, w, h, radius, tmp, mB);
  fastBoxFilter(alpha, w, h, radius, tmp, mP);

  const mRR = new Float32Array(total);
  const mRG = new Float32Array(total);
  const mRB = new Float32Array(total);
  const mGG = new Float32Array(total);
  const mGB = new Float32Array(total);
  const mBB = new Float32Array(total);

  const mulBox = (a: Float32Array, b: Float32Array, out: Float32Array) => {
    for (let i = 0; i < total; i++) work[i] = a[i] * b[i];
    fastBoxFilter(work, w, h, radius, tmp, out);
  };

  mulBox(rCh, rCh, mRR);
  mulBox(rCh, gCh, mRG);
  mulBox(rCh, bCh, mRB);
  mulBox(gCh, gCh, mGG);
  mulBox(gCh, bCh, mGB);
  mulBox(bCh, bCh, mBB);

  const mRP = new Float32Array(total);
  const mGP = new Float32Array(total);
  const mBP = new Float32Array(total);
  mulBox(rCh, alpha, mRP);
  mulBox(gCh, alpha, mGP);
  mulBox(bCh, alpha, mBP);

  const aR = mRR;
  const aG = mRG;
  const aB = mRB;
  const bCoef = mGG;

  for (let i = 0; i < total; i++) {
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
  fastBoxFilter(aR, w, h, radius, tmp, meanAR);
  fastBoxFilter(aG, w, h, radius, tmp, meanAG);
  fastBoxFilter(aB, w, h, radius, tmp, meanAB);
  fastBoxFilter(bCoef, w, h, radius, tmp, meanB);

  const guided = mR; // reuse mR
  for (let i = 0; i < total; i++) {
    const raw = alpha[i];
    if (raw <= 0.015) {
      guided[i] = 0;
    } else if (raw >= 0.94) {
      guided[i] = 1;
    } else {
      const q = meanAR[i] * rCh[i] + meanAG[i] * gCh[i] + meanAB[i] * bCh[i] + meanB[i];
      const clampedQ = q < 0 ? 0 : q > 1 ? 1 : q;
      const isHair = hairProb !== null && hairProb[i] >= 0.20;
      const guideWeight = isHair ? 0.74 : 0.70;
      const blended = clampedQ * guideWeight + raw * (1 - guideWeight);

      // Protect confirmed garment interior (where both raw & RGB-guided agree) while allowing
      // the RGB guided filter to trim coarse outer halos cleanly back onto the true subject contour.
      if (!isHair && raw >= 0.84 && clampedQ >= 0.62) {
        guided[i] = Math.max(raw * 0.95, blended);
      } else {
        guided[i] = blended;
      }
    }
  }

  // Two-pass contour-selective 5x5 binomial smoothing strictly along non-hair silhouette rims
  // for crisp, stair-step-free clothing/shoulder curves while keeping wispy hair 100% sharp.
  let passSrc = guided;
  let passDst = new Float32Array(guided);

  for (let pass = 0; pass < 2; pass++) {
    if (pass > 0) {
      passSrc = passDst;
      passDst = new Float32Array(passSrc);
    }

    for (let y = 2; y < h - 2; y++) {
      const row = y * w;
      for (let x = 2; x < w - 2; x++) {
        const i = row + x;
        const mc = passSrc[i];
        if (mc <= 0.015 || mc >= 0.96) continue;
        if (hairProb && hairProb[i] >= 0.18) continue;

        const tl = passSrc[i - w - 1], tc = passSrc[i - w], tr = passSrc[i - w + 1];
        const ml = passSrc[i - 1],                           mr = passSrc[i + 1];
        const bl = passSrc[i + w - 1], bc = passSrc[i + w], br = passSrc[i + w + 1];
        const minN = Math.min(tl, tc, tr, ml, mc, mr, bl, bc, br);
        const maxN = Math.max(tl, tc, tr, ml, mc, mr, bl, bc, br);

        if (maxN >= 0.78 && minN <= 0.22) {
          const rM2 = i - 2 * w, rM1 = i - w, rP1 = i + w, rP2 = i + 2 * w;
          const sm =
            (passSrc[rM2 - 2] + 4 * passSrc[rM2 - 1] + 6 * passSrc[rM2] + 4 * passSrc[rM2 + 1] + passSrc[rM2 + 2] +
             4 * (passSrc[rM1 - 2] + 4 * passSrc[rM1 - 1] + 6 * passSrc[rM1] + 4 * passSrc[rM1 + 1] + passSrc[rM1 + 2]) +
             6 * (passSrc[i - 2] + 4 * passSrc[i - 1] + 6 * mc + 4 * passSrc[i + 1] + passSrc[i + 2]) +
             4 * (passSrc[rP1 - 2] + 4 * passSrc[rP1 - 1] + 6 * passSrc[rP1] + 4 * passSrc[rP1 + 1] + passSrc[rP1 + 2]) +
             passSrc[rP2 - 2] + 4 * passSrc[rP2 - 1] + 6 * passSrc[rP2] + 4 * passSrc[rP2 + 1] + passSrc[rP2 + 2]) *
            (1 / 256);
          passDst[i] = sm * 0.78 + mc * 0.22;
        }
      }
    }
  }

  return passDst;
}

/**
 * Removes tiny disconnected background specks & faint clouds while keeping the complete human subject.
 */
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
    if (alphaBytes[i] > 34 && visited[i] === 0) {
      let head = 0;
      let tail = 0;
      let humanHits = 0;
      queue[tail++] = i;
      visited[i] = 1;

      while (head < tail) {
        const curr = queue[head++];
        if (humanProb && humanProb[curr] >= 0.50) humanHits++;
        const cy = Math.floor(curr / w);
        const cx = curr - cy * w;

        if (cy > 0) {
          const up = curr - w;
          if (visited[up] === 0 && alphaBytes[up] > 34) {
            visited[up] = 1;
            queue[tail++] = up;
          }
        }
        if (cy < h - 1) {
          const dn = curr + w;
          if (visited[dn] === 0 && alphaBytes[dn] > 34) {
            visited[dn] = 1;
            queue[tail++] = dn;
          }
        }
        if (cx > 0) {
          const lf = curr - 1;
          if (visited[lf] === 0 && alphaBytes[lf] > 34) {
            visited[lf] = 1;
            queue[tail++] = lf;
          }
        }
        if (cx < w - 1) {
          const rt = curr + 1;
          if (visited[rt] === 0 && alphaBytes[rt] > 34) {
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

  const minKeepSize = Math.max(56, Math.floor(maxSize * (isolateMainSubject ? 0.008 : 0.004)));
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
 * Decontaminates ONLY contaminated edge/fringe pixels while leaving interior pixels unchanged.
 */
export function decontaminateEdgeColors(
  pixels: Uint8ClampedArray,
  alphaBytes: Uint8ClampedArray,
  w: number,
  h: number,
  hairProb: Float32Array | null = null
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
          (x < 2 || alphaBytes[idx - 2] >= 238) &&
          (x >= w - 2 || alphaBytes[idx + 2] >= 238) &&
          (y < 2 || alphaBytes[idx - 2 * w] >= 238) &&
          (y >= h - 2 || alphaBytes[idx + 2 * w] >= 238);
        cleanFg[idx] = hasSolidNeighborhood ? 2 : 1;
      } else if (a >= 235) {
        cleanFg[idx] = 1;
      }
    }
  }

  const dirs = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-1, -1], [1, -1], [-1, 1], [1, 1],
  ];
  const fgRadiiDeep = [2, 3, 4, 6];
  const fgRadiiFallback = [1, 2, 3, 5];
  const bgRadii = [2, 4, 7, 11, 16];

  const clampByte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
  const inv2SigmaSq = 1 / (2 * 24 * 24);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      const a = alphaBytes[idx];
      if (a <= 3) continue;

      let rimDist = 0;
      if (a >= 248) {
        const nearTrans1 =
          (x > 0 && alphaBytes[idx - 1] < 195) ||
          (x < w - 1 && alphaBytes[idx + 1] < 195) ||
          (y > 0 && alphaBytes[idx - w] < 195) ||
          (y < h - 1 && alphaBytes[idx + w] < 195);
        if (nearTrans1) {
          rimDist = 1;
        } else {
          const nearTrans2 =
            (x > 1 && alphaBytes[idx - 2] < 195) ||
            (x < w - 2 && alphaBytes[idx + 2] < 195) ||
            (y > 1 && alphaBytes[idx - 2 * w] < 195) ||
            (y < h - 2 && alphaBytes[idx + 2 * w] < 195);
          if (nearTrans2) {
            rimDist = 2;
          } else {
            const nearTrans3 =
              (x > 2 && alphaBytes[idx - 3] < 195) ||
              (x < w - 3 && alphaBytes[idx + 3] < 195) ||
              (y > 2 && alphaBytes[idx - 3 * w] < 195) ||
              (y < h - 3 && alphaBytes[idx + 3 * w] < 195);
            if (!nearTrans3) continue;
            rimDist = 3;
          }
        }
      }

      const p = idx * 4;
      const r = orig[p];
      const g = orig[p + 1];
      const b = orig[p + 2];

      let bgSumR = 0, bgSumG = 0, bgSumB = 0, bgCnt = 0;
      for (let ri = 0; ri < bgRadii.length && bgCnt === 0; ri++) {
        const rad = bgRadii[ri];
        for (let di = 0; di < dirs.length; di++) {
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
        for (let di = 0; di < dirs.length; di++) {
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

      if (fgW === 0) {
        for (let ri = 0; ri < fgRadiiFallback.length && fgW === 0; ri++) {
          const rad = fgRadiiFallback[ri];
          for (let di = 0; di < dirs.length; di++) {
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

      if (fgW === 0) continue;
      const useCoh = cohW > 0.18;
      const fgR = useCoh ? cohSumR / cohW : fgSumR / fgW;
      const fgG = useCoh ? cohSumG / cohW : fgSumG / fgW;
      const fgB = useCoh ? cohSumB / cohW : fgSumB / fgW;
      const fgDistP = Math.hypot(r - fgR, g - fgG, b - fgB);
      const aNorm = a / 255;
      const isHair = hairProb !== null && hairProb[idx] >= 0.18;

      if (hasBg) {
        const bgDistP = Math.hypot(r - bgR, g - bgG, b - bgB);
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

          if (tLeak > 0.04 && orthoSq < Math.max(340, dLenSq * 0.17)) {
            if (a < 248) {
              // Trim faint outer non-hair pixels dominated by pure background color spill
              if (!isHair && a < 135 && tLeak > 0.72 && bgDistP < fgDistP * 0.48) {
                const keep = Math.max(0, 1 - (tLeak - 0.70) * 2.8);
                alphaBytes[idx] = Math.round(a * keep);
              }
              const clampedLeak = Math.min(0.95, Math.max(0, tLeak));
              const unmixedR = clampByte(r - clampedLeak * dR);
              const unmixedG = clampByte(g - clampedLeak * dG);
              const unmixedB = clampByte(b - clampedLeak * dB);
              // Keep pattern colors crisp without spreading unrelated neighbors when useCoh is false
              const fgStability =
                useCoh && aNorm < 0.45 ? (1 - aNorm * 1.8) * 0.42 : aNorm < 0.25 ? 0.18 : 0;
              pixels[p] = clampByte(unmixedR * (1 - fgStability) + fgR * fgStability);
              pixels[p + 1] = clampByte(unmixedG * (1 - fgStability) + fgG * fgStability);
              pixels[p + 2] = clampByte(unmixedB * (1 - fgStability) + fgB * fgStability);
              continue;
            } else if (fgDistP > 9 && tLeak > 0.08 && tLeak < 0.88) {
              const spillWeight = rimDist === 1 ? 0.88 : rimDist === 2 ? 0.60 : 0.32;
              const removeAmt = tLeak * spillWeight;
              pixels[p] = clampByte(r - removeAmt * dR);
              pixels[p + 1] = clampByte(g - removeAmt * dG);
              pixels[p + 2] = clampByte(b - removeAmt * dB);
              continue;
            }
          }
        }
      }

      if (a < 180 && fgDistP > 18 && hasBg && useCoh) {
        const bgDistP = Math.hypot(r - bgR, g - bgG, b - bgB);
        if (bgDistP < fgDistP) {
          const blend = Math.pow(1 - aNorm, 0.9) * 0.65;
          pixels[p] = clampByte(r * (1 - blend) + fgR * blend);
          pixels[p + 1] = clampByte(g * (1 - blend) + fgG * blend);
          pixels[p + 2] = clampByte(b * (1 - blend) + fgB * blend);
        }
      }
    }
  }
}

/**
 * Full CPU post-processing pipeline: semantic fusion -> RGB guided matting -> alpha normalization -> noise cleanup -> edge decontamination.
 */
export function processCutoutBuffers(params: CutoutProcessParams): Uint8ClampedArray {
  const {
    fullPixels,
    w,
    h,
    rmbgRes,
    modnetRes,
    mpRes,
    selfieRes = null,
    objectStrictness,
    isolateMainSubject,
    removeBackgroundNoise,
    decontaminateHalos,
    isMobile,
  } = params;

  const workMax = isMobile ? 896 : 1024;
  const workScale = Math.min(1, workMax / Math.max(w, h));
  const workW = workScale >= 0.98 ? w : Math.max(1, Math.round(w * workScale));
  const workH = workScale >= 0.98 ? h : Math.max(1, Math.round(h * workScale));

  const workPixels = downscaleRgbaForWork(fullPixels, w, h, workW, workH);

  const rmbgWork = rmbgRes
    ? bicubicUpscaleMatte(rmbgRes.data, rmbgRes.width, rmbgRes.height, workW, workH)
    : null;
  const modnetWork = modnetRes
    ? bicubicUpscaleMatte(modnetRes.data, modnetRes.width, modnetRes.height, workW, workH)
    : null;
  const selfieWork = selfieRes
    ? bilinearUpscaleMask(selfieRes.data, selfieRes.width, selfieRes.height, workW, workH)
    : null;

  const { alpha: fusedWork, hairProb, humanProb } = fuseSegmentationSignals(
    rmbgWork,
    modnetWork,
    mpRes,
    selfieWork,
    workW,
    workH,
    objectStrictness
  );

  const guidedRadius = Math.max(2, Math.min(4, Math.round(Math.max(workW, workH) / 420)));
  const refinedWork = applyRgbBoundaryGuidedFilter(
    workPixels,
    fusedWork,
    hairProb,
    workW,
    workH,
    guidedRadius,
    0.00045
  );

  const refinedFull =
    workW === w && workH === h
      ? refinedWork
      : bicubicUpscaleMatte(refinedWork, workW, workH, w, h);

  const hairProbFull =
    hairProb === null
      ? null
      : workW === w && workH === h
        ? hairProb
        : bilinearUpscaleMask(hairProb, workW, workH, w, h);

  const humanProbFull =
    humanProb === null
      ? null
      : workW === w && workH === h
        ? humanProb
        : bilinearUpscaleMask(humanProb, workW, workH, w, h);

  const total = w * h;
  const strictNorm = Math.max(0, Math.min(100, objectStrictness)) / 100;
  const hairLowCut = 0.04 + strictNorm * 0.025;
  const bodyLowCut = 0.11 + strictNorm * 0.04;
  const highCut = 0.91;

  const alphaBytes = new Uint8ClampedArray(total);
  for (let i = 0; i < total; i++) {
    const a = refinedFull[i];
    const isHair = hairProbFull !== null && hairProbFull[i] >= 0.16;
    const lowCut = isHair ? hairLowCut : bodyLowCut;

    if (a <= lowCut) {
      alphaBytes[i] = 0;
    } else if (a >= highCut) {
      alphaBytes[i] = 255;
    } else {
      const t = (a - lowCut) / (highCut - lowCut);
      const smooth = t * t * (3 - 2 * t);
      const outA = isHair ? t * 0.55 + smooth * 0.45 : t * 0.35 + smooth * 0.65;
      alphaBytes[i] = Math.round(outA * 255);
    }
  }

  if (removeBackgroundNoise) {
    removeTinyBackgroundSpecks(alphaBytes, humanProbFull, w, h, isolateMainSubject);
  }

  if (decontaminateHalos) {
    decontaminateEdgeColors(fullPixels, alphaBytes, w, h, hairProbFull);
  }

  for (let i = 0; i < total; i++) {
    fullPixels[i * 4 + 3] = alphaBytes[i];
  }

  return fullPixels;
}
