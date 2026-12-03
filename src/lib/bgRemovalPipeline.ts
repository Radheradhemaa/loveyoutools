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
  severTouchingObjects?: boolean;
  removeBackgroundNoise: boolean;
  decontaminateHalos: boolean;
}

// Precomputed exp(-distSq / (2 * 34^2)) LUT covering distSq in [0..9500]
const EXP_LUT_SIZE = 1024;
const EXP_MAX_DIST_SQ = 9500;
const EXP_LUT = (() => {
  const lut = new Float32Array(EXP_LUT_SIZE);
  const inv2SigmaSq = 1 / (2 * 34 * 34);
  for (let i = 0; i < EXP_LUT_SIZE; i++) {
    const dSq = (i / (EXP_LUT_SIZE - 1)) * EXP_MAX_DIST_SQ;
    lut[i] = Math.exp(-dSq * inv2SigmaSq);
  }
  return lut;
})();

function smoothRamp(v: number, edge0: number, edge1: number): number {
  if (v <= edge0) return 0;
  if (v >= edge1) return 1;
  const t = (v - edge0) / (edge1 - edge0);
  return t * t * (3 - 2 * t);
}

/**
 * Catmull-Rom bicubic upscaling of a normalized [0..1] matte to target resolution (w x h)
 * with precomputed X-axis index/fraction tables for smooth, stair-step-free contours.
 */
export function bicubicUpscaleMatte(
  src: Float32Array,
  mw: number,
  mh: number,
  w: number,
  h: number
): Float32Array {
  if (mw === w && mh === h) return new Float32Array(src);
  if (mw >= w && mh >= h) return bilinearUpscaleMask(src, mw, mh, w, h);
  const out = new Float32Array(w * h);
  const scaleX = mw / w;
  const scaleY = mh / h;

  const x0Arr = new Int32Array(w);
  const x1Arr = new Int32Array(w);
  const x2Arr = new Int32Array(w);
  const x3Arr = new Int32Array(w);
  const fxArr = new Float32Array(w);
  const maxX = mw - 1;
  const clampX = mw - 1.0001;

  for (let x = 0; x < w; x++) {
    const sx = Math.max(0, Math.min(clampX, (x + 0.5) * scaleX - 0.5));
    const ix = sx | 0;
    x0Arr[x] = ix > 0 ? ix - 1 : 0;
    x1Arr[x] = ix;
    x2Arr[x] = ix + 1 <= maxX ? ix + 1 : maxX;
    x3Arr[x] = ix + 2 <= maxX ? ix + 2 : maxX;
    fxArr[x] = sx - ix;
  }

  const maxY = mh - 1;
  const clampY = mh - 1.0001;

  for (let y = 0; y < h; y++) {
    const sy = Math.max(0, Math.min(clampY, (y + 0.5) * scaleY - 0.5));
    const iy = sy | 0;
    const fy = sy - iy;
    const r0 = (iy > 0 ? iy - 1 : 0) * mw;
    const r1 = iy * mw;
    const r2 = (iy + 1 <= maxY ? iy + 1 : maxY) * mw;
    const r3 = (iy + 2 <= maxY ? iy + 2 : maxY) * mw;
    const rowOut = y * w;

    for (let x = 0; x < w; x++) {
      const x0 = x0Arr[x];
      const x1 = x1Arr[x];
      const x2 = x2Arr[x];
      const x3 = x3Arr[x];
      const fx = fxArr[x];

      let p0 = src[r0 + x0], p1 = src[r0 + x1], p2 = src[r0 + x2], p3 = src[r0 + x3];
      const c0 = (((-0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3) * fx + (p0 - 2.5 * p1 + 2.0 * p2 - 0.5 * p3)) * fx + (-0.5 * p0 + 0.5 * p2)) * fx + p1;

      p0 = src[r1 + x0]; p1 = src[r1 + x1]; p2 = src[r1 + x2]; p3 = src[r1 + x3];
      const c1 = (((-0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3) * fx + (p0 - 2.5 * p1 + 2.0 * p2 - 0.5 * p3)) * fx + (-0.5 * p0 + 0.5 * p2)) * fx + p1;

      p0 = src[r2 + x0]; p1 = src[r2 + x1]; p2 = src[r2 + x2]; p3 = src[r2 + x3];
      const c2 = (((-0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3) * fx + (p0 - 2.5 * p1 + 2.0 * p2 - 0.5 * p3)) * fx + (-0.5 * p0 + 0.5 * p2)) * fx + p1;

      p0 = src[r3 + x0]; p1 = src[r3 + x1]; p2 = src[r3 + x2]; p3 = src[r3 + x3];
      const c3 = (((-0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3) * fx + (p0 - 2.5 * p1 + 2.0 * p2 - 0.5 * p3)) * fx + (-0.5 * p0 + 0.5 * p2)) * fx + p1;

      const v = (((-0.5 * c0 + 1.5 * c1 - 1.5 * c2 + 0.5 * c3) * fy + (c0 - 2.5 * c1 + 2.0 * c2 - 0.5 * c3)) * fy + (-0.5 * c0 + 0.5 * c2)) * fy + c1;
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
 * Fuses RMBG-1.4, MODNet portrait alpha, and MediaPipe semantic human classes.
 * Evaluates hair, clothing/body shoulders, and silhouette supports independently with C1 ramps
 * so left and right shoulders stay intact even under overlapping hair or light/check shirts.
 */
export function fuseSegmentationSignals(
  rmbg: Float32Array | null,
  modnet: Float32Array | null,
  mpRaw: HumanSemanticMasks | null,
  w: number,
  h: number,
  objectStrictness: number,
  severTouchingObjects = true
): {
  alpha: Float32Array;
  hairProb: Float32Array | null;
  bodyPartProb: Float32Array | null;
  humanProb: Float32Array | null;
  hasHuman: boolean;
} {
  const total = w * h;
  const strictNorm = Math.max(0, Math.min(100, objectStrictness)) / 100;

  let hairProb: Float32Array | null = null;
  let clothesProb: Float32Array | null = null;
  let faceProb: Float32Array | null = null;
  let humanProb: Float32Array | null = null;
  let nearHumanProb: Float32Array | null = null;
  let hasHuman = false;

  if (mpRaw) {
    // Exclude mpRaw.others so nearby furniture/accessories/objects do not gain human/shoulder protection
    const mw = mpRaw.width;
    const mh = mpRaw.height;
    const mpTotal = mw * mh;
    const clothLow = new Float32Array(mpTotal);
    const faceLow = new Float32Array(mpTotal);
    const hpLow = new Float32Array(mpTotal);
    let humanCountLow = 0;

    for (let i = 0; i < mpTotal; i++) {
      const cloth = Math.min(1, mpRaw.clothes[i] + mpRaw.bodySkin[i] * 0.75);
      const face = Math.min(1, mpRaw.faceSkin[i] + mpRaw.bodySkin[i] * 0.35);
      const coreHuman = Math.min(1, mpRaw.hair[i] + cloth + mpRaw.faceSkin[i]);
      const bgAdjusted = Math.max(0, 1 - mpRaw.bg[i] - mpRaw.others[i] * 0.85);
      const hp = Math.min(1, Math.max(bgAdjusted, coreHuman));
      clothLow[i] = cloth;
      faceLow[i] = face;
      hpLow[i] = hp;
      if (hp >= 0.5) humanCountLow++;
    }

    hasHuman = humanCountLow / mpTotal >= 0.012;
    let dilOut: Float32Array | null = null;
    if (hasHuman) {
      // Fast O(N) tight spatial dilation (~1.2% margin) on 256x256 grid to identify background objects outside human contour
      const dilRad = Math.max(1, Math.min(4, Math.round(Math.min(mw, mh) * 0.012)));
      const seed = new Float32Array(mpTotal);
      for (let i = 0; i < mpTotal; i++) {
        seed[i] = hpLow[i] >= 0.34 ? 1 : 0;
      }
      const dilTmp = new Float32Array(mpTotal);
      dilOut = new Float32Array(mpTotal);
      for (let y = 0; y < mh; y++) {
        const row = y * mw;
        for (let x = 0; x < mw; x++) {
          let mVal = 0;
          const x0 = Math.max(0, x - dilRad);
          const x1 = Math.min(mw - 1, x + dilRad);
          for (let kx = x0; kx <= x1; kx++) {
            const sv = seed[row + kx];
            if (sv > mVal) {
              mVal = sv;
              if (mVal === 1) break;
            }
          }
          dilTmp[row + x] = mVal;
        }
      }
      for (let y = 0; y < mh; y++) {
        const y0 = Math.max(0, y - dilRad);
        const y1 = Math.min(mh - 1, y + dilRad);
        const row = y * mw;
        for (let x = 0; x < mw; x++) {
          let mVal = 0;
          for (let ky = y0; ky <= y1; ky++) {
            const sv = dilTmp[ky * mw + x];
            if (sv > mVal) {
              mVal = sv;
              if (mVal === 1) break;
            }
          }
          dilOut[row + x] = mVal;
        }
      }
    }

    // Single-pass joint bilinear upscale for all MediaPipe channels (~4x faster than 5 separate passes)
    hairProb = new Float32Array(total);
    clothesProb = new Float32Array(total);
    faceProb = new Float32Array(total);
    humanProb = new Float32Array(total);
    if (dilOut) nearHumanProb = new Float32Array(total);

    if (mw === w && mh === h) {
      hairProb.set(mpRaw.hair);
      clothesProb.set(clothLow);
      faceProb.set(faceLow);
      humanProb.set(hpLow);
      if (dilOut && nearHumanProb) nearHumanProb.set(dilOut);
    } else {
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

      const mpHair = mpRaw.hair;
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
          const w00 = fx1 * fy1;
          const w01 = fx * fy1;
          const w10 = fx1 * fy;
          const w11 = fx * fy;
          const i00 = r0 + x0;
          const i01 = r0 + x1;
          const i10 = r1 + x0;
          const i11 = r1 + x1;
          const oi = rowOut + x;

          hairProb[oi] = mpHair[i00] * w00 + mpHair[i01] * w01 + mpHair[i10] * w10 + mpHair[i11] * w11;
          clothesProb[oi] = clothLow[i00] * w00 + clothLow[i01] * w01 + clothLow[i10] * w10 + clothLow[i11] * w11;
          faceProb[oi] = faceLow[i00] * w00 + faceLow[i01] * w01 + faceLow[i10] * w10 + faceLow[i11] * w11;
          humanProb[oi] = hpLow[i00] * w00 + hpLow[i01] * w01 + hpLow[i10] * w10 + hpLow[i11] * w11;
          if (dilOut && nearHumanProb) {
            nearHumanProb[oi] = dilOut[i00] * w00 + dilOut[i01] * w01 + dilOut[i10] * w10 + dilOut[i11] * w11;
          }
        }
      }
    }
  }

  const fused = new Float32Array(total);

  if (rmbg && modnet && hasHuman && hairProb && clothesProb && faceProb && humanProb) {
    const hazeFloor = 0.14 + strictNorm * 0.12;
    for (let i = 0; i < total; i++) {
      const r = rmbg[i];
      const m = modnet[i];
      const pH = hairProb[i];
      const pC = clothesProb[i];
      const pF = faceProb[i];
      const pTot = humanProb[i];
      const nearH = nearHumanProb ? nearHumanProb[i] : 1;

      let val: number;
      if (pH >= 0.20) {
        if (Math.min(r, m) < 0.06 && Math.max(r, m) < 0.34 && pH < 0.55) {
          val = Math.min(r, m) * 0.45 + Math.max(r, m) * 0.25;
        } else {
          val = m > r ? Math.max(r, m * 0.91) : Math.max(r, m);
        }
      } else if (pC >= 0.22) {
        // Clothing/shoulders: keep strong rescue for check shirts & light outfits
        val = Math.max(r, m * 0.94);
      } else if (pTot < 0.18 && pC < 0.16 && pF < 0.16 && pH < 0.16) {
        // Close or touching background object zone (MediaPipe >= 82% sure background)
        if (severTouchingObjects && nearH < 0.08) {
          // Outside human boundary margin: suppress close background objects cleanly
          val = r >= 0.94 && m >= 0.94 && strictNorm < 0.65
            ? Math.min(r, m) * 0.5
            : Math.min(r, m) * (strictNorm >= 0.65 ? 0 : 0.12);
        } else if (r >= 0.80 && m >= 0.78) {
          // Immediate boundary seam where both models strongly agree on true foreground edge tip
          val = Math.min(r, m);
        } else {
          // 2-of-3 consensus rejects single-model object bleed right up to shoulder/head seam
          const lowM = Math.min(r, m);
          val = lowM < 0.50 ? lowM * 0.24 : lowM * 0.48;
        }
      } else if (r >= 0.46 && m >= 0.42) {
        // Deep interior skin/ear/object where both models strongly agree
        val = Math.max(r, m * 0.95);
      } else if (r >= 0.62 && m >= 0.20) {
        val = r * 0.84 + Math.max(r, m) * 0.16;
      } else if (m >= 0.62 && r >= 0.20) {
        val = m * 0.78 + Math.max(r, m) * 0.22;
      } else if (Math.min(r, m) < 0.22 && Math.max(r, m) < 0.50) {
        // Ear/face/neck contour transition: weigh the tighter model strongly so blurry halos don't survive outside the ear
        const lowM = Math.min(r, m);
        const avgM = (r + m) * 0.5;
        const consensus = lowM < 0.15 ? lowM * 0.72 + avgM * 0.28 : lowM * 0.48 + avgM * 0.52;
        val = consensus < hazeFloor && pC < 0.18 ? consensus * 0.35 : consensus;
      } else if (m > r + 0.16 && pTot >= 0.28) {
        val = Math.max(r, m * 0.72);
      } else {
        const base = Math.min(r, Math.max(r * 0.85, m));
        val = base < hazeFloor && pTot < 0.22 ? base * 0.42 : base;
      }

      // Independent smooth C1 semantic supports:
      // 1. Hair strands
      if (pH >= 0.48 && (r >= 0.22 || m >= 0.22 || pH >= 0.80)) {
        const hairTarget = smoothRamp(pH, 0.46, 0.86) * (pH >= 0.82 ? 0.95 : 0.88);
        if (hairTarget > val) val = hairTarget;
      }

      // 2. Clothing & shoulders (full protection for white/check shirts)
      if (pC >= 0.22 && (r >= 0.025 || m >= 0.025 || pTot >= 0.40)) {
        const clothFloor = smoothRamp(pC, 0.20, 0.64) * (pC >= 0.60 ? 0.97 : 0.925);
        if (clothFloor > val) val = clothFloor;
      }

      // 3. Face/ear interior only (high confidence threshold avoids pushing outer ear halos)
      if (pF >= 0.70 && (r >= 0.25 || m >= 0.25 || pF >= 0.88)) {
        const faceFloor = smoothRamp(pF, 0.68, 0.92) * 0.94;
        if (faceFloor > val) val = faceFloor;
      }

      // 4. Deep core human silhouette
      if (pTot >= 0.60 && (r >= 0.22 || m >= 0.22 || pTot >= 0.82)) {
        const totFloor = smoothRamp(pTot, 0.58, 0.86) * 0.90;
        if (totFloor > val) val = totFloor;
      }

      fused[i] = val;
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
        fused[i] = Math.min(r, m) * 0.45 + r * 0.55;
      }
    }
  } else if (rmbg) {
    if (hasHuman && hairProb && clothesProb && faceProb && humanProb) {
      for (let i = 0; i < total; i++) {
        const r = rmbg[i];
        const pH = hairProb[i];
        const pC = clothesProb[i];
        const pF = faceProb[i];
        const pTot = humanProb[i];
        const nearH = nearHumanProb ? nearHumanProb[i] : 1;
        let val = r;
        if (pTot < 0.18 && pC < 0.16 && pF < 0.16 && pH < 0.16) {
          if (severTouchingObjects && nearH < 0.08) {
            val = 0;
          } else {
            val = r < 0.86 ? r * 0.20 : r * 0.44;
          }
        } else if (pH < 0.20 && pC < 0.20 && pF < 0.42 && pTot < 0.56) {
          const mpSupport = 0.22 + 0.78 * smoothRamp(pTot, 0.18, 0.54);
          val = r * mpSupport;
          if (r < 0.40 && pTot < 0.44) val *= 0.48;
        }
        if (pH >= 0.50 && (r >= 0.20 || pH >= 0.78)) {
          val = Math.max(val, smoothRamp(pH, 0.48, 0.86) * 0.92);
        }
        if (pC >= 0.22 && (r >= 0.025 || pTot >= 0.40)) {
          const clothFloor = smoothRamp(pC, 0.20, 0.64) * (pC >= 0.60 ? 0.97 : 0.925);
          if (clothFloor > val) val = clothFloor;
        }
        if (pF >= 0.70 && (r >= 0.25 || pF >= 0.88)) {
          val = Math.max(val, smoothRamp(pF, 0.68, 0.92) * 0.94);
        }
        if (pTot >= 0.60 && (r >= 0.22 || pTot >= 0.82)) {
          const totFloor = smoothRamp(pTot, 0.58, 0.86) * 0.90;
          if (totFloor > val) val = totFloor;
        }
        fused[i] = val;
      }
    } else {
      fused.set(rmbg);
    }
  } else if (modnet) {
    if (hasHuman && hairProb && clothesProb && faceProb && humanProb) {
      for (let i = 0; i < total; i++) {
        const m = modnet[i];
        const pH = hairProb[i];
        const pC = clothesProb[i];
        const pF = faceProb[i];
        const pTot = humanProb[i];
        const nearH = nearHumanProb ? nearHumanProb[i] : 1;
        let val = m;
        if (pTot < 0.18 && pC < 0.16 && pF < 0.16 && pH < 0.16) {
          if (severTouchingObjects && nearH < 0.08) {
            val = 0;
          } else {
            val = m < 0.88 ? m * 0.18 : m * 0.36;
          }
        } else if (pH < 0.20 && pC < 0.20 && pF < 0.42 && pTot < 0.58) {
          const mpSupport = 0.15 + 0.85 * smoothRamp(pTot, 0.18, 0.56);
          val = m * mpSupport;
          if (m < 0.44 && pTot < 0.46) val *= 0.42;
        }
        if (pH >= 0.48 && (m >= 0.20 || pH >= 0.74)) {
          val = Math.max(val, smoothRamp(pH, 0.46, 0.84) * 0.92);
        }
        if (pC >= 0.22 && (m >= 0.025 || pTot >= 0.40)) {
          const clothFloor = smoothRamp(pC, 0.20, 0.64) * (pC >= 0.60 ? 0.97 : 0.925);
          if (clothFloor > val) val = clothFloor;
        }
        if (pF >= 0.70 && (m >= 0.25 || pF >= 0.88)) {
          val = Math.max(val, smoothRamp(pF, 0.68, 0.92) * 0.94);
        }
        if (pTot >= 0.60 && (m >= 0.22 || pTot >= 0.82)) {
          const totFloor = smoothRamp(pTot, 0.58, 0.86) * 0.90;
          if (totFloor > val) val = totFloor;
        }
        fused[i] = val;
      }
    } else {
      fused.set(modnet);
    }
  }

  // Local pinhole solidification strictly inside deep garment/skin interior
  const probeDist = Math.max(3, Math.min(8, Math.round(Math.min(w, h) * 0.009)));
  const snap = new Float32Array(fused);
  const probeStride = probeDist * w;
  for (let y = probeDist; y < h - probeDist; y++) {
    const row = y * w;
    for (let x = probeDist; x < w - probeDist; x++) {
      const i = row + x;
      const a = snap[i];
      if (a >= 0.96 || a < 0.20) continue;
      if (hairProb && hairProb[i] >= 0.22) continue;

      if (
        snap[i - probeDist] >= 0.82 &&
        snap[i + probeDist] >= 0.82 &&
        snap[i - probeStride] >= 0.82 &&
        snap[i + probeStride] >= 0.82
      ) {
        fused[i] = Math.max(a, 0.985);
      }
    }
  }

  return { alpha: fused, hairProb, bodyPartProb: clothesProb, humanProb, hasHuman };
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
 * Post-guided-filter symmetric contour notch healing and non-hair edge smoothing.
 * Repairs broken left/right shoulder bites (check patterns, white-on-light edges) along horizontal,
 * vertical, and both 45-degree diagonal slopes without expanding convex boundaries or blurring hair.
 */
function healAndSmoothNonHairEdges(
  matte: Float32Array,
  hairProb: Float32Array | null,
  bodyPartProb: Float32Array | null,
  w: number,
  h: number
): Float32Array {
  if (w < 16 || h < 16) return matte;

  const s1 = Math.max(2, Math.min(4, Math.round(Math.min(w, h) * 0.005)));
  const s2 = Math.max(4, Math.min(9, Math.round(Math.min(w, h) * 0.011)));
  const s1Stride = s1 * w;
  const s2Stride = s2 * w;

  // Pass 1: Bidirectional chord bridging heals micro-notches (s1) & check-shirt shoulder bites (s2)
  const healed = new Float32Array(matte);
  for (let y = s2; y < h - s2; y++) {
    const row = y * w;
    for (let x = s2; x < w - s2; x++) {
      const i = row + x;
      const a = matte[i];
      if (a >= 0.88) continue;
      if (hairProb && hairProb[i] >= 0.18) continue;

      // Fine-scale notch healing (2-4px bites along any straight or diagonal edge)
      const h1a = matte[i - s1], h1b = matte[i + s1];
      const v1a = matte[i - s1Stride], v1b = matte[i + s1Stride];
      const d1a = matte[i - s1Stride - s1], d1b = matte[i + s1Stride + s1];
      const d2a = matte[i - s1Stride + s1], d2b = matte[i + s1Stride - s1];

      let bestBridge = a;
      if (h1a >= 0.80 && h1b >= 0.80) bestBridge = Math.max(bestBridge, Math.min(h1a, h1b) * 0.96);
      if (v1a >= 0.80 && v1b >= 0.80) bestBridge = Math.max(bestBridge, Math.min(v1a, v1b) * 0.96);
      if (d1a >= 0.80 && d1b >= 0.80) bestBridge = Math.max(bestBridge, Math.min(d1a, d1b) * 0.96);
      if (d2a >= 0.80 && d2b >= 0.80) bestBridge = Math.max(bestBridge, Math.min(d2a, d2b) * 0.96);

      // Wider-scale healing inside body/clothing shoulder mask (check shirts & white collars)
      const pB = bodyPartProb ? bodyPartProb[i] : 0;
      if (pB >= 0.22 && bestBridge < 0.86) {
        const thresh = pB >= 0.34 ? 0.72 : 0.78;
        const cap = pB >= 0.34 ? 0.95 : 0.88;
        const h2a = matte[i - s2], h2b = matte[i + s2];
        const v2a = matte[i - s2Stride], v2b = matte[i + s2Stride];
        const e1a = matte[i - s2Stride - s2], e1b = matte[i + s2Stride + s2];
        const e2a = matte[i - s2Stride + s2], e2b = matte[i + s2Stride - s2];

        if (
          (h2a >= thresh && h2b >= thresh) ||
          (v2a >= thresh && v2b >= thresh) ||
          (e1a >= thresh && e1b >= thresh) ||
          (e2a >= thresh && e2b >= thresh)
        ) {
          if (cap > bestBridge) bestBridge = cap;
        }
      }

      if (bestBridge > a) {
        healed[i] = bestBridge;
      }
    }
  }

  // Pass 2: Two light silhouette-selective smoothing passes on non-hair boundary bands
  // Smooths diagonal shoulder slopes and sleeves into crisp, jagged-free curves while keeping hair sharp
  let src = healed;
  let dst = new Float32Array(healed);

  for (let pass = 0; pass < 2; pass++) {
    if (pass > 0) {
      src = dst;
      dst = new Float32Array(src);
    }

    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        const mc = src[i];
        if (mc <= 0.02 || mc >= 0.96) continue;
        if (hairProb && hairProb[i] >= 0.18) continue;

        const tl = src[i - w - 1], tc = src[i - w], tr = src[i - w + 1];
        const ml = src[i - 1],                       mr = src[i + 1];
        const bl = src[i + w - 1], bc = src[i + w], br = src[i + w + 1];

        let minN = tl, maxN = tl;
        if (tc < minN) minN = tc; else if (tc > maxN) maxN = tc;
        if (tr < minN) minN = tr; else if (tr > maxN) maxN = tr;
        if (ml < minN) minN = ml; else if (ml > maxN) maxN = ml;
        if (mc < minN) minN = mc; else if (mc > maxN) maxN = mc;
        if (mr < minN) minN = mr; else if (mr > maxN) maxN = mr;
        if (bl < minN) minN = bl; else if (bl > maxN) maxN = bl;
        if (bc < minN) minN = bc; else if (bc > maxN) maxN = bc;
        if (br < minN) minN = br; else if (br > maxN) maxN = br;

        if (maxN >= 0.58 && minN <= 0.32) {
          const sm = (tl + tr + bl + br + 2 * (tc + ml + mr + bc) + 4 * mc) * 0.0625;
          dst[i] = sm * 0.56 + mc * 0.44;
        }
      }
    }
  }

  return dst;
}

/**
 * Fast 3-Channel RGB Color Guided Filter (He & Sun, s = 2 subsampling).
 * Computes full 3x3 RGB covariance at half resolution (~4x faster) and evaluates
 * linear edge-snapping exclusively on boundary-band full-resolution RGB pixels,
 * followed by symmetric shoulder notch healing and non-hair contour smoothing.
 */
export function applyFastRgbBoundaryGuidedFilter(
  pixels: Uint8ClampedArray,
  alpha: Float32Array,
  hairProb: Float32Array | null,
  w: number,
  h: number,
  radius: number,
  eps = 0.0008,
  bodyPartProb: Float32Array | null = null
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

  // Precompute half-res bilinear LUT along X
  const hx0Arr = new Int32Array(w);
  const hx1Arr = new Int32Array(w);
  const wx0Arr = new Float32Array(w);
  const wx1Arr = new Float32Array(w);
  const clampHx = hw - 1.0001;
  for (let x = 0; x < w; x++) {
    const fx = Math.max(0, Math.min(clampHx, (x + 0.5) * 0.5 - 0.5));
    const x0 = fx | 0;
    const wx1 = fx - x0;
    hx0Arr[x] = x0;
    hx1Arr[x] = x0 + 1 < hw ? x0 + 1 : x0;
    wx1Arr[x] = wx1;
    wx0Arr[x] = 1 - wx1;
  }

  const guided = new Float32Array(total);
  const clampHy = hh - 1.0001;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const fy = Math.max(0, Math.min(clampHy, (y + 0.5) * 0.5 - 0.5));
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
        const x0 = hx0Arr[x];
        const x1 = hx1Arr[x];
        const wx0 = wx0Arr[x];
        const wx1 = wx1Arr[x];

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
        const pCloth = bodyPartProb !== null ? bodyPartProb[i] : 0;

        // Crisp RGB color snapping on ear/face edges & hair; gentler guidance inside patterned clothes
        const guideWeight = isHair ? 0.72 : pCloth >= 0.24 ? 0.32 : 0.70;
        const blended = clampedQ * guideWeight + raw * (1 - guideWeight);

        if (!isHair && raw >= 0.70) {
          guided[i] = Math.max(raw, blended);
        } else if (!isHair && pCloth >= 0.28 && raw >= 0.24) {
          const clothProtect = smoothRamp(pCloth, 0.26, 0.68) * 0.90;
          guided[i] = Math.max(raw * 0.94, clothProtect, blended);
        } else if (!isHair && pCloth < 0.22 && raw < 0.50 && clampedQ < raw * 0.85) {
          // Outer ear/neck halo band: trust sharp RGB color step to snap halo cleanly down
          const tightQ = clampedQ * 0.86 + raw * 0.14;
          guided[i] = tightQ < 0.16 ? tightQ * 0.55 : tightQ * 0.80;
        } else if (!isHair && raw >= 0.50) {
          guided[i] = Math.max(raw * 0.92, blended);
        } else {
          guided[i] = blended;
        }
      }
    }
  }

  return healAndSmoothNonHairEdges(guided, hairProb, bodyPartProb, w, h);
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

  let maxHumanCompSize = 0;
  for (const comp of components) {
    if (comp.humanHits >= Math.max(20, comp.size * 0.25) && comp.size > maxHumanCompSize) {
      maxHumanCompSize = comp.size;
    }
  }
  const hasHumanScene = maxHumanCompSize >= Math.max(40, total * 0.005);
  const refSize = hasHumanScene ? maxHumanCompSize : maxSize;
  const minKeepSize = Math.max(48, Math.floor(refSize * (isolateMainSubject ? 0.008 : 0.004)));

  for (const comp of components) {
    const isTinySpeck = comp.size < minKeepSize;
    const isNonHumanBackgroundObj =
      isolateMainSubject &&
      hasHumanScene &&
      humanProb !== null &&
      comp.humanHits < Math.max(20, comp.size * 0.28);
    const isSecondaryClutter =
      isolateMainSubject &&
      !hasHumanScene &&
      comp.size < maxSize * 0.04;

    if (isTinySpeck || isNonHumanBackgroundObj || isSecondaryClutter) {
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
 * hair, skin, ears, neck, or clothing. Zero-copy read safety guaranteed because cleanFg===2
 * strictly excludes any rim pixel that can be modified.
 */
export function decontaminateEdgeColors(
  pixels: Uint8ClampedArray,
  alphaBytes: Uint8ClampedArray,
  w: number,
  h: number
): void {
  const total = w * h;
  const cleanFg = new Uint8Array(total);
  const w2 = w * 2;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      const a = alphaBytes[idx];
      if (a <= 4) {
        cleanFg[idx] = 3; // Immutable pure background sample
      } else if (a >= 250) {
        const hasSolidNeighborhood =
          (x < 2 || alphaBytes[idx - 2] >= 235) &&
          (x >= w - 2 || alphaBytes[idx + 2] >= 235) &&
          (y < 2 || alphaBytes[idx - w2] >= 235) &&
          (y >= h - 2 || alphaBytes[idx + w2] >= 235) &&
          (x === 0 || alphaBytes[idx - 1] >= 215) &&
          (x === w - 1 || alphaBytes[idx + 1] >= 215) &&
          (y === 0 || alphaBytes[idx - w] >= 215) &&
          (y === h - 1 || alphaBytes[idx + w] >= 215);
        cleanFg[idx] = hasSolidNeighborhood ? 2 : 1;
      } else if (a >= 232) {
        cleanFg[idx] = 1;
      }
    }
  }

  const dirX = [-1, 1, 0, 0, -1, 1, -1, 1];
  const dirY = [0, 0, -1, 1, -1, -1, 1, 1];
  const fgRadiiDeep = [2, 4, 8, 12];
  const fgRadiiFallback = [1, 2, 4];
  const bgRadii = [2, 4, 7, 11, 16];
  const lutScale = (EXP_LUT_SIZE - 1) / EXP_MAX_DIST_SQ;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      if (cleanFg[idx] >= 2) continue;
      const a = alphaBytes[idx];
      if (a <= 3) continue;

      let rimDist = 0;
      if (a >= 246) {
        const nearTrans1 =
          (x > 0 && alphaBytes[idx - 1] < 215) ||
          (x < w - 1 && alphaBytes[idx + 1] < 215) ||
          (y > 0 && alphaBytes[idx - w] < 215) ||
          (y < h - 1 && alphaBytes[idx + w] < 215);
        if (nearTrans1) {
          rimDist = 1;
        } else {
          const nearTrans2 =
            (x > 1 && alphaBytes[idx - 2] < 205) ||
            (x < w - 2 && alphaBytes[idx + 2] < 205) ||
            (y > 1 && alphaBytes[idx - w2] < 205) ||
            (y < h - 2 && alphaBytes[idx + w2] < 205);
          if (!nearTrans2) continue;
          rimDist = 2;
        }
      }

      const p = idx * 4;
      const r = pixels[p];
      const g = pixels[p + 1];
      const b = pixels[p + 2];

      let bgSumR = 0, bgSumG = 0, bgSumB = 0, bgCnt = 0;
      for (let ri = 0; ri < bgRadii.length && bgCnt < 3; ri++) {
        const rad = bgRadii[ri];
        for (let di = 0; di < 8; di++) {
          const nx = x + dirX[di] * rad;
          const ny = y + dirY[di] * rad;
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const nIdx = ny * w + nx;
          if (cleanFg[nIdx] === 3) {
            const np = nIdx * 4;
            bgSumR += pixels[np];
            bgSumG += pixels[np + 1];
            bgSumB += pixels[np + 2];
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
          const nx = x + dirX[di] * rad;
          const ny = y + dirY[di] * rad;
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const nIdx = ny * w + nx;
          if (cleanFg[nIdx] === 2) {
            const np = nIdx * 4;
            const nr = pixels[np], ng = pixels[np + 1], nb = pixels[np + 2];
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

            if (distSq < EXP_MAX_DIST_SQ) {
              const cohWt = EXP_LUT[(distSq * lutScale) | 0];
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
            const nx = x + dirX[di] * rad;
            const ny = y + dirY[di] * rad;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
            const nIdx = ny * w + nx;
            if (cleanFg[nIdx] >= 1) {
              const np = nIdx * 4;
              const nr = pixels[np], ng = pixels[np + 1], nb = pixels[np + 2];
              const distSq = (nr - r) * (nr - r) + (ng - g) * (ng - g) + (nb - b) * (nb - b);
              const wt = 1 / (1 + distSq / 900);
              fgSumR += nr * wt;
              fgSumG += ng * wt;
              fgSumB += nb * wt;
              fgW += wt;
              if (distSq < EXP_MAX_DIST_SQ) {
                const cohWt = EXP_LUT[(distSq * lutScale) | 0];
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
      const fgDistSq = (r - fgR) * (r - fgR) + (g - fgG) * (g - fgG) + (b - fgB) * (b - fgB);
      if (!hasBg && !useCoh && fgDistSq > 4225) continue;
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

          if (tLeak > 0.03 && orthoSq < Math.max(420, dLenSq * 0.22)) {
            if (a < 246) {
              const clampedLeak = Math.min(0.95, Math.max(0, tLeak));
              let vr = r - clampedLeak * dR;
              let vg = g - clampedLeak * dG;
              let vb = b - clampedLeak * dB;
              vr = vr < 0 ? 0 : vr > 255 ? 255 : vr;
              vg = vg < 0 ? 0 : vg > 255 ? 255 : vg;
              vb = vb < 0 ? 0 : vb > 255 ? 255 : vb;
              const fgStability = aNorm < 0.50 ? (1 - aNorm * 1.65) * 0.62 : 0;
              const invS = 1 - fgStability;
              const outR = vr * invS + fgR * fgStability + 0.5;
              const outG = vg * invS + fgG * fgStability + 0.5;
              const outB = vb * invS + fgB * fgStability + 0.5;
              pixels[p] = outR < 0 ? 0 : outR > 255 ? 255 : outR | 0;
              pixels[p + 1] = outG < 0 ? 0 : outG > 255 ? 255 : outG | 0;
              pixels[p + 2] = outB < 0 ? 0 : outB > 255 ? 255 : outB | 0;
              // Smoothly taper outer non-solid fringe pixels that are predominantly leaked background
              if (a < 96 && tLeak > 0.60) {
                const bgDistSq = (r - bgR) * (r - bgR) + (g - bgG) * (g - bgG) + (b - bgB) * (b - bgB);
                if (bgDistSq < 320 && fgDistSq > 720) {
                  alphaBytes[idx] = Math.round(a * smoothRamp(a, 24, 96) * Math.max(0, 1 - (tLeak - 0.60) * 1.8));
                }
              }
              continue;
            } else if (fgDistSq > 80 && tLeak > 0.08 && tLeak < 0.88) {
              const spillWeight = rimDist === 1 ? 0.88 : 0.48;
              const removeAmt = tLeak * spillWeight;
              const outR = r - removeAmt * dR + 0.5;
              const outG = g - removeAmt * dG + 0.5;
              const outB = b - removeAmt * dB + 0.5;
              pixels[p] = outR < 0 ? 0 : outR > 255 ? 255 : outR | 0;
              pixels[p + 1] = outG < 0 ? 0 : outG > 255 ? 255 : outG | 0;
              pixels[p + 2] = outB < 0 ? 0 : outB > 255 ? 255 : outB | 0;
              continue;
            }
          }
        }
      }

      if (a < 210 && fgDistSq > 256 && hasBg) {
        const bgDistSq = (r - bgR) * (r - bgR) + (g - bgG) * (g - bgG) + (b - bgB) * (b - bgB);
        if (bgDistSq < fgDistSq * 1.1) {
          const blend = (1 - aNorm) * 0.82;
          const invB = 1 - blend;
          const outR = r * invB + fgR * blend + 0.5;
          const outG = g * invB + fgG * blend + 0.5;
          const outB = b * invB + fgB * blend + 0.5;
          pixels[p] = outR < 0 ? 0 : outR > 255 ? 255 : outR | 0;
          pixels[p + 1] = outG < 0 ? 0 : outG > 255 ? 255 : outG | 0;
          pixels[p + 2] = outB < 0 ? 0 : outB > 255 ? 255 : outB | 0;
          if (a < 92 && bgDistSq < 260 && fgDistSq > 720) {
            alphaBytes[idx] = Math.round(a * smoothRamp(a, 24, 92) * 0.35);
          }
        }
      }
    }
  }
}

/**
 * Single-pass full-res bilinear upscale + LUT contrast curve to Uint8ClampedArray alpha bytes.
 */
function transferMatteToAlphaBytes(
  src: Float32Array,
  mw: number,
  mh: number,
  w: number,
  h: number,
  lowCut: number,
  highCut: number
): Uint8ClampedArray {
  const total = w * h;
  const alphaBytes = new Uint8ClampedArray(total);
  const curveLut = new Uint8ClampedArray(1025);
  const invRange = 1 / (highCut - lowCut);

  for (let k = 0; k <= 1024; k++) {
    const a = k / 1024;
    if (a <= lowCut) {
      curveLut[k] = 0;
    } else if (a >= highCut) {
      curveLut[k] = 255;
    } else {
      const t = (a - lowCut) * invRange;
      const smooth = t * t * (3 - 2 * t);
      curveLut[k] = Math.round((t * 0.55 + smooth * 0.45) * 255);
    }
  }

  if (mw === w && mh === h) {
    for (let i = 0; i < total; i++) {
      const a = src[i];
      const idx = a <= 0 ? 0 : a >= 1 ? 1024 : (a * 1024 + 0.5) | 0;
      alphaBytes[i] = curveLut[idx];
    }
    return alphaBytes;
  }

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
      const idx = v <= 0 ? 0 : v >= 1 ? 1024 : (v * 1024 + 0.5) | 0;
      alphaBytes[rowOut + x] = curveLut[idx];
    }
  }

  return alphaBytes;
}

/**
 * Runs complete fusion, guided matting, notch healing, speck removal, and edge decontamination.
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
    severTouchingObjects = true,
    removeBackgroundNoise,
    decontaminateHalos,
  } = params;

  const rmbgWork = rmbgRes
    ? bicubicUpscaleMatte(rmbgRes.data, rmbgRes.width, rmbgRes.height, workW, workH)
    : null;
  const modnetWork = modnetRes
    ? bicubicUpscaleMatte(modnetRes.data, modnetRes.width, modnetRes.height, workW, workH)
    : null;

  const { alpha: fusedWork, hairProb, bodyPartProb, humanProb } = fuseSegmentationSignals(
    rmbgWork,
    modnetWork,
    mpRes,
    workW,
    workH,
    objectStrictness,
    severTouchingObjects
  );

  const guidedRadius = Math.max(2, Math.min(4, Math.round(Math.max(workW, workH) / 340)));
  const refinedWork = applyFastRgbBoundaryGuidedFilter(
    workPixels,
    fusedWork,
    hairProb,
    workW,
    workH,
    guidedRadius,
    0.0008,
    bodyPartProb
  );

  if (removeBackgroundNoise) {
    removeTinyBackgroundSpecksFloat(refinedWork, humanProb, workW, workH, isolateMainSubject);
  }

  const strictNorm = Math.max(0, Math.min(100, objectStrictness)) / 100;
  const lowCut = 0.04 + strictNorm * 0.04;
  const highCut = 0.92;
  const alphaBytes = transferMatteToAlphaBytes(refinedWork, workW, workH, w, h, lowCut, highCut);

  if (decontaminateHalos) {
    decontaminateEdgeColors(fullPixels, alphaBytes, w, h);
  }

  const total = w * h;
  for (let i = 0; i < total; i++) {
    const a = alphaBytes[i];
    const p = i * 4;
    if (a === 0) {
      fullPixels[p] = 0;
      fullPixels[p + 1] = 0;
      fullPixels[p + 2] = 0;
      fullPixels[p + 3] = 0;
    } else {
      fullPixels[p + 3] = a;
    }
  }

  return fullPixels;
}
