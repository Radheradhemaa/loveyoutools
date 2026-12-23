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
  severTouchingObjects = true,
  workPixels: Uint8ClampedArray | null = null
): {
  alpha: Float32Array;
  hairProb: Float32Array | null;
  bodyPartProb: Float32Array | null;
  humanProb: Float32Array | null;
  faceProtectProb?: Float32Array | null;
  bgProb?: Float32Array | null;
  faceProb?: Float32Array | null;
  sameColorProb?: Float32Array | null;
  hasHuman: boolean;
} {
  const total = w * h;
  const strictNorm = Math.max(0, Math.min(100, objectStrictness)) / 100;

  let hairProb: Float32Array | null = null;
  let clothesProb: Float32Array | null = null;
  let faceProb: Float32Array | null = null;
  let humanProb: Float32Array | null = null;
  let nearHumanProb: Float32Array | null = null;
  let faceEnclosedProb: Float32Array | null = null;
  let glassesTempleProb: Float32Array | null = null;
  let othersProb: Float32Array | null = null;
  let bgProb: Float32Array | null = null;
  let hasHuman = false;
  let mpFaceTopNorm = 0;
  let mpFaceBotNorm = 0;
  let mpFaceMinXNorm = 0;
  let mpFaceMaxXNorm = 1;
  let hasFaceRegion = false;

  let bodyEnvLow: Float32Array | null = null;
  let bodyEnvProb: Float32Array | null = null;
  let mpGlassesBandBotNorm = 0.62;

  if (mpRaw) {
    // Exclude mpRaw.others outside face/glasses zone so nearby furniture/objects do not gain protection
    const mw = mpRaw.width;
    const mh = mpRaw.height;
    const mpTotal = mw * mh;
    const clothLow = new Float32Array(mpTotal);
    const faceLow = new Float32Array(mpTotal);
    const hpLow = new Float32Array(mpTotal);
    const faceEnclosedLow = new Float32Array(mpTotal);
    const glassesTempleLow = new Float32Array(mpTotal);
    let humanCountLow = 0;

    // 1. Detect face bounding geometry so black eyeglasses frames, temples, and lenses inside/on the
    //    face contour are never misclassified as background or erased by MediaPipe's `others`/`bg` classes.
    let faceTopY = mh;
    let faceBotY = -1;
    let faceMinX = mw;
    let faceMaxX = -1;
    let faceCount = 0;

    for (let y = 0; y < mh; y++) {
      const row = y * mw;
      for (let x = 0; x < mw; x++) {
        if (mpRaw.faceSkin[row + x] >= 0.24) {
          faceCount++;
          if (y < faceTopY) faceTopY = y;
          if (y > faceBotY) faceBotY = y;
          if (x < faceMinX) faceMinX = x;
          if (x > faceMaxX) faceMaxX = x;
        }
      }
    }

    const faceW = faceMaxX - faceMinX + 1;
    const faceH = faceBotY - faceTopY + 1;
    if (faceCount >= Math.max(8, Math.floor(mpTotal * 0.0025)) && faceW >= 3 && faceH >= 3) {
      hasFaceRegion = true;
      mpFaceTopNorm = faceTopY / mh;
      mpFaceBotNorm = (faceBotY + 1) / mh;
      mpFaceMinXNorm = faceMinX / mw;
      mpFaceMaxXNorm = (faceMaxX + 1) / mw;

      const eyeZoneTop = Math.max(0, faceTopY + Math.round(faceH * 0.04));
      const eyeZoneBot = Math.min(mh - 1, faceTopY + Math.round(faceH * 0.72));
      const glassesBandBot = Math.min(mh - 1, faceTopY + Math.round(faceH * 0.62));
      mpGlassesBandBotNorm = (glassesBandBot + 1) / mh;
      const templeBandTop = Math.max(0, faceTopY + Math.round(faceH * 0.12));
      const templeBandBot = Math.min(mh - 1, faceTopY + Math.round(faceH * 0.58));
      const belowLimitY = Math.min(mh - 1, faceBotY + Math.round(faceH * 0.16));

      // Anchor ONLY on clear foreground skin exceeding background (never bridge blurred ear-head or under-ear bg pockets)
      const headAnchor = new Uint8Array(mpTotal);
      for (let i = 0; i < mpTotal; i++) {
        if (
          (mpRaw.faceSkin[i] >= 0.34 && mpRaw.faceSkin[i] > mpRaw.bg[i] * 0.85 && mpRaw.bg[i] < 0.48) ||
          (mpRaw.bodySkin[i] >= 0.42 && mpRaw.bodySkin[i] > mpRaw.bg[i])
        ) {
          headAnchor[i] = 1;
        }
      }

      // Per-row horizontal faceSkin bounds (no 7-row min/max box expansion into concave ear pockets)
      const rawRowMinX = new Int32Array(mh).fill(mw);
      const rawRowMaxX = new Int32Array(mh).fill(-1);
      const rowWidths: number[] = [];
      for (let y = eyeZoneTop; y <= eyeZoneBot; y++) {
        const row = y * mw;
        for (let x = faceMinX; x <= faceMaxX; x++) {
          if (mpRaw.faceSkin[row + x] >= 0.26) {
            if (x < rawRowMinX[y]) rawRowMinX[y] = x;
            if (x > rawRowMaxX[y]) rawRowMaxX[y] = x;
          }
        }
        if (rawRowMaxX[y] >= rawRowMinX[y]) {
          rowWidths.push(rawRowMaxX[y] - rawRowMinX[y] + 1);
        }
      }

      rowWidths.sort((a, b) => a - b);
      const medianFaceRowW = rowWidths.length > 0 ? rowWidths[rowWidths.length >> 1] : faceW;

      const smoothMinX = new Int32Array(mh);
      const smoothMaxX = new Int32Array(mh);
      for (let y = eyeZoneTop; y <= eyeZoneBot; y++) {
        smoothMinX[y] = rawRowMinX[y];
        smoothMaxX[y] = rawRowMaxX[y];
      }

      // Interpolate rows occluded by dark sunglasses (missing or narrowed < 72% median width)
      const isValidFaceRow = (y: number) =>
        rawRowMaxX[y] >= rawRowMinX[y] &&
        rawRowMaxX[y] - rawRowMinX[y] + 1 >= Math.max(3, Math.round(medianFaceRowW * 0.72));

      for (let y = eyeZoneTop; y <= eyeZoneBot; y++) {
        if (isValidFaceRow(y)) continue;
        let prevY = -1;
        for (let py = y - 1; py >= eyeZoneTop; py--) {
          if (isValidFaceRow(py)) {
            prevY = py;
            break;
          }
        }
        let nextY = -1;
        for (let ny = y + 1; ny <= eyeZoneBot; ny++) {
          if (isValidFaceRow(ny)) {
            nextY = ny;
            break;
          }
        }
        if (prevY !== -1 && nextY !== -1) {
          const t = (y - prevY) / (nextY - prevY);
          const interpMin = Math.round(rawRowMinX[prevY] + (rawRowMinX[nextY] - rawRowMinX[prevY]) * t);
          const interpMax = Math.round(rawRowMaxX[prevY] + (rawRowMaxX[nextY] - rawRowMaxX[prevY]) * t);
          smoothMinX[y] = rawRowMaxX[y] >= rawRowMinX[y] ? Math.min(rawRowMinX[y], interpMin) : interpMin;
          smoothMaxX[y] = rawRowMaxX[y] >= rawRowMinX[y] ? Math.max(rawRowMaxX[y], interpMax) : interpMax;
        }
      }

      // One-sided eye-socket / lens indentation healing in turned/cross poses:
      // Bridges brow-to-cheek inward notches on either left or right side independently
      const maxEyeNotchSpan = Math.max(4, Math.round(faceH * 0.26));
      for (let y = eyeZoneTop + 1; y <= glassesBandBot - 1; y++) {
        if (smoothMaxX[y] < smoothMinX[y]) continue;
        // Left eye/lens side
        let prevL = -1;
        for (let py = y - 1; py >= Math.max(eyeZoneTop, y - maxEyeNotchSpan); py--) {
          if (rawRowMaxX[py] >= rawRowMinX[py] && rawRowMinX[py] < smoothMinX[y] - 1) {
            prevL = py;
            break;
          }
        }
        let nextL = -1;
        for (let ny = y + 1; ny <= Math.min(glassesBandBot, y + maxEyeNotchSpan); ny++) {
          if (rawRowMaxX[ny] >= rawRowMinX[ny] && rawRowMinX[ny] < smoothMinX[y] - 1) {
            nextL = ny;
            break;
          }
        }
        if (prevL !== -1 && nextL !== -1) {
          const t = (y - prevL) / (nextL - prevL);
          const chordL = Math.round(rawRowMinX[prevL] + (rawRowMinX[nextL] - rawRowMinX[prevL]) * t);
          if (chordL < smoothMinX[y]) smoothMinX[y] = chordL;
        }

        // Right eye/lens side
        let prevR = -1;
        for (let py = y - 1; py >= Math.max(eyeZoneTop, y - maxEyeNotchSpan); py--) {
          if (rawRowMaxX[py] >= rawRowMinX[py] && rawRowMaxX[py] > smoothMaxX[y] + 1) {
            prevR = py;
            break;
          }
        }
        let nextR = -1;
        for (let ny = y + 1; ny <= Math.min(glassesBandBot, y + maxEyeNotchSpan); ny++) {
          if (rawRowMaxX[ny] >= rawRowMinX[ny] && rawRowMaxX[ny] > smoothMaxX[y] + 1) {
            nextR = ny;
            break;
          }
        }
        if (prevR !== -1 && nextR !== -1) {
          const t = (y - prevR) / (nextR - prevR);
          const chordR = Math.round(rawRowMaxX[prevR] + (rawRowMaxX[nextR] - rawRowMaxX[prevR]) * t);
          if (chordR > smoothMaxX[y]) smoothMaxX[y] = chordR;
        }
      }

      // Column-wise top & bottom skin/hair anchor extents strictly inside the face span
      const colTopAnchor = new Int32Array(mw).fill(mh);
      const colBotAnchor = new Int32Array(mw).fill(-1);
      for (let x = faceMinX; x <= faceMaxX; x++) {
        for (let y = Math.max(0, eyeZoneTop - 4); y <= belowLimitY; y++) {
          const idx = y * mw + x;
          if (headAnchor[idx] || mpRaw.hair[idx] >= 0.36) {
            if (y < colTopAnchor[x]) colTopAnchor[x] = y;
            if (y > colBotAnchor[x]) colBotAnchor[x] = y;
          }
        }
      }

      const maxRowHeadSpan = Math.max(mw * 0.48, faceW * 1.15);
      const templeOutPad = Math.max(1, Math.round(faceW * 0.08));
      const glassesOutPad = Math.max(3, Math.round(faceW * 0.28));

      for (let y = eyeZoneTop; y <= eyeZoneBot; y++) {
        const sMin = smoothMinX[y];
        const sMax = smoothMaxX[y];
        if (sMax < sMin) continue;

        const row = y * mw;
        let rowSkinLeft = -1;
        let rowSkinRight = -1;
        for (let x = sMin; x <= sMax; x++) {
          if (headAnchor[row + x]) {
            if (rowSkinLeft === -1) rowSkinLeft = x;
            rowSkinRight = x;
          }
        }

        const useLeft = rowSkinLeft !== -1 ? Math.min(sMin, rowSkinLeft) : sMin;
        const useRight = rowSkinRight !== -1 ? Math.max(sMax, rowSkinRight) : sMax;
        const validRowBridge = useRight > useLeft && useRight - useLeft <= maxRowHeadSpan;
        const padThisRow = y <= glassesBandBot ? glassesOutPad : templeOutPad;
        const scanL = Math.max(0, Math.min(faceMinX, sMin) - padThisRow);
        const scanR = Math.min(mw - 1, Math.max(faceMaxX, sMax) + padThisRow);

        const insetX = useRight - useLeft >= 8 ? 2 : 1;
        const spanW = Math.max(4, useRight - useLeft);
        const earFlankPad = Math.max(2, Math.round(spanW * 0.20));
        const inEyeTempleBand = y >= templeBandTop && y <= templeBandBot;
        for (let x = sMin; x <= sMax && x < mw; x++) {
          if (x < 0) continue;
          const i = row + x;
          const keepEyewearSpan = inEyeTempleBand && mpRaw.others[i] >= 0.14;
          const effLeft = keepEyewearSpan ? useLeft + 1 : useLeft + insetX;
          const effRight = keepEyewearSpan ? useRight - 1 : useRight - insetX;
          const isHorizFaceEnclosed = validRowBridge && x >= effLeft && x <= effRight;
          const colSpan = colBotAnchor[x] - colTopAnchor[x];
          const topBound = !keepEyewearSpan && colSpan >= 4 ? colTopAnchor[x] + 1 : colTopAnchor[x];
          const botBound = !keepEyewearSpan && colSpan >= 4 ? colBotAnchor[x] - 1 : colBotAnchor[x];
          const isVertFaceEnclosed =
            x >= faceMinX &&
            x <= faceMaxX &&
            y >= topBound &&
            y <= botBound;

          // Never bridge background pockets between cheek & ear or right under the ear (below eye/glasses band)
          const outerFlankPad = Math.max(2, Math.round(spanW * 0.26));
          const inEarFlank = x <= useLeft + outerFlankPad || x >= useRight - outerFlankPad;
          const belowEyeGlassesZone = y > glassesBandBot;
          const noEyewear = mpRaw.others[i] < 0.14;
          const isClearEarGap =
            noEyewear &&
            (belowEyeGlassesZone
              ? (!headAnchor[i] && (mpRaw.bg[i] >= 0.24 || (inEarFlank && mpRaw.bg[i] >= 0.16)))
              : (inEarFlank && (mpRaw.bg[i] >= 0.16 || (!headAnchor[i] && mpRaw.hair[i] < 0.30))) ||
                (!headAnchor[i] && mpRaw.bg[i] >= 0.30 && mpRaw.hair[i] < 0.28));

          if (isHorizFaceEnclosed && isVertFaceEnclosed && !isClearEarGap) {
            faceEnclosedLow[i] = 1;
          }
        }

        // Trace connected protruding eyeglass lenses/frames/temples outward from left & right face edges
        if (y >= templeBandTop && y <= templeBandBot) {
          let gapL = 0;
          for (let x = sMin - 1; x >= scanL; x--) {
            const i = row + x;
            const othersVal = mpRaw.others[i];
            const bgDamp = 1 - smoothRamp(mpRaw.bg[i] - othersVal * 0.85, 0.16, 0.42);
            if (othersVal >= 0.12 && mpRaw.hair[i] < 0.45 && bgDamp > 0.05) {
              gapL = 0;
              glassesTempleLow[i] = Math.max(
                glassesTempleLow[i],
                smoothRamp(othersVal, 0.10, 0.30) * bgDamp
              );
            } else if (x >= sMin - templeOutPad && othersVal >= 0.08 && mpRaw.hair[i] < 0.45 && bgDamp > 0.05) {
              gapL = 0;
              glassesTempleLow[i] = Math.max(
                glassesTempleLow[i],
                smoothRamp(othersVal, 0.08, 0.28) * 0.75 * bgDamp
              );
            } else {
              gapL++;
              if (gapL > 2) break;
            }
          }

          let gapR = 0;
          for (let x = sMax + 1; x <= scanR; x++) {
            const i = row + x;
            const othersVal = mpRaw.others[i];
            const bgDamp = 1 - smoothRamp(mpRaw.bg[i] - othersVal * 0.85, 0.16, 0.42);
            if (othersVal >= 0.12 && mpRaw.hair[i] < 0.45 && bgDamp > 0.05) {
              gapR = 0;
              glassesTempleLow[i] = Math.max(
                glassesTempleLow[i],
                smoothRamp(othersVal, 0.10, 0.30) * bgDamp
              );
            } else if (x <= sMax + templeOutPad && othersVal >= 0.08 && mpRaw.hair[i] < 0.45 && bgDamp > 0.05) {
              gapR = 0;
              glassesTempleLow[i] = Math.max(
                glassesTempleLow[i],
                smoothRamp(othersVal, 0.08, 0.28) * 0.75 * bgDamp
              );
            } else {
              gapR++;
              if (gapR > 2) break;
            }
          }
        }
      }
    }

    const glassesCorridorLeft = hasFaceRegion ? Math.max(0, faceMinX - Math.round(faceW * 0.28)) : 0;
    const glassesCorridorRight = hasFaceRegion ? Math.min(mw - 1, faceMaxX + Math.round(faceW * 0.28)) : -1;
    const glassesCorridorTop = hasFaceRegion ? Math.max(0, faceTopY + Math.round(faceH * 0.04)) : 0;
    const glassesCorridorBot = hasFaceRegion ? Math.min(mh - 1, faceTopY + Math.round(faceH * 0.62)) : -1;

    for (let i = 0; i < mpTotal; i++) {
      // Combine clothes + bodySkin strongly (0.94) so bare/shadowed shoulders, arms & legs stay solid
      const cloth = Math.min(1, mpRaw.clothes[i] + mpRaw.bodySkin[i] * 0.94);
      const enclosed = faceEnclosedLow[i];
      const temple = glassesTempleLow[i];

      let face = Math.min(1, mpRaw.faceSkin[i] + mpRaw.bodySkin[i] * 0.35);
      if (enclosed > 0) {
        face = Math.max(face, 0.92 * enclosed);
      }

      const py = (i / mw) | 0;
      const px = i - py * mw;
      const inGlassesCorridor =
        hasFaceRegion &&
        py >= glassesCorridorTop &&
        py <= glassesCorridorBot &&
        px >= glassesCorridorLeft &&
        px <= glassesCorridorRight;

      const coreHuman = Math.min(1, mpRaw.hair[i] + cloth + mpRaw.faceSkin[i]);
      // Outside the face/glasses corridor, mpRaw.others penalizes non-human chairs/objects
      const nonCoreChair = inGlassesCorridor
        ? 0
        : (1 - smoothRamp(coreHuman, 0.08, 0.26)) * smoothRamp(mpRaw.others[i], 0.52, 0.72);
      const othersPenalty =
        enclosed > 0 || temple >= 0.22
          ? 0
          : mpRaw.others[i] * 0.85 * (1 - temple) * Math.max(smoothRamp(mpRaw.bg[i], 0.14, 0.42), nonCoreChair);
      const glassesSupport =
        enclosed > 0
          ? 0.97 * enclosed
          : temple > 0
            ? Math.min(1, Math.max(temple, mpRaw.others[i]) * Math.min(1, temple * 1.15))
            : 0;
      const bgAdjusted = Math.max(0, 1 - mpRaw.bg[i] - othersPenalty);
      const hp = Math.min(1, Math.max(bgAdjusted, coreHuman, glassesSupport));

      clothLow[i] = cloth;
      faceLow[i] = face;
      hpLow[i] = hp;
      if (hp >= 0.5) humanCountLow++;
    }

    hasHuman = humanCountLow / mpTotal >= 0.012;
    let dilOut: Float32Array | null = null;
    if (hasHuman) {
      // Soft spatial dilation (~2.4% margin) + box smooth on 256x256 grid so low-res MP boundaries never stair-step
      const dilRad = Math.max(2, Math.min(7, Math.round(Math.min(mw, mh) * 0.024)));
      const seed = new Float32Array(mpTotal);
      for (let i = 0; i < mpTotal; i++) {
        seed[i] = smoothRamp(
          Math.max(hpLow[i], faceEnclosedLow[i], glassesTempleLow[i]),
          0.16,
          0.52
        );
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
      fastBoxFilter(dilOut, mw, mh, 2, dilTmp, dilOut);

      // Gentle ~1.2% left/right shoulder & full-body contour protection envelope
      // Keeps wBgZone from eroding outer clothing/arm rims due to 256x256 MediaPipe edge falloff
      const cRad = Math.max(1, Math.min(3, Math.round(Math.min(mw, mh) * 0.012)));
      const cSeed = new Float32Array(mpTotal);
      for (let i = 0; i < mpTotal; i++) {
        cSeed[i] = smoothRamp(clothLow[i], 0.22, 0.56);
      }
      bodyEnvLow = new Float32Array(mpTotal);
      for (let y = 0; y < mh; y++) {
        const row = y * mw;
        for (let x = 0; x < mw; x++) {
          let mVal = 0;
          const x0 = Math.max(0, x - cRad);
          const x1 = Math.min(mw - 1, x + cRad);
          for (let kx = x0; kx <= x1; kx++) {
            const sv = cSeed[row + kx];
            if (sv > mVal) {
              mVal = sv;
              if (mVal === 1) break;
            }
          }
          dilTmp[row + x] = mVal;
        }
      }
      for (let y = 0; y < mh; y++) {
        const y0 = Math.max(0, y - cRad);
        const y1 = Math.min(mh - 1, y + cRad);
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
          bodyEnvLow[row + x] = mVal;
        }
      }
      fastBoxFilter(bodyEnvLow, mw, mh, 1, dilTmp, bodyEnvLow);
    }

    // Single-pass joint bilinear upscale for all MediaPipe channels
    hairProb = new Float32Array(total);
    clothesProb = new Float32Array(total);
    faceProb = new Float32Array(total);
    humanProb = new Float32Array(total);
    othersProb = new Float32Array(total);
    bgProb = new Float32Array(total);
    if (hasFaceRegion) {
      faceEnclosedProb = new Float32Array(total);
      glassesTempleProb = new Float32Array(total);
    }
    if (dilOut) nearHumanProb = new Float32Array(total);
    if (bodyEnvLow) bodyEnvProb = new Float32Array(total);

    if (mw === w && mh === h) {
      hairProb.set(mpRaw.hair);
      clothesProb.set(clothLow);
      faceProb.set(faceLow);
      humanProb.set(hpLow);
      othersProb.set(mpRaw.others);
      bgProb.set(mpRaw.bg);
      if (faceEnclosedProb && glassesTempleProb) {
        faceEnclosedProb.set(faceEnclosedLow);
        glassesTempleProb.set(glassesTempleLow);
      }
      if (dilOut && nearHumanProb) nearHumanProb.set(dilOut);
      if (bodyEnvLow && bodyEnvProb) bodyEnvProb.set(bodyEnvLow);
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
      const mpOthers = mpRaw.others;
      const mpBg = mpRaw.bg;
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
          othersProb[oi] = mpOthers[i00] * w00 + mpOthers[i01] * w01 + mpOthers[i10] * w10 + mpOthers[i11] * w11;
          bgProb[oi] = mpBg[i00] * w00 + mpBg[i01] * w01 + mpBg[i10] * w10 + mpBg[i11] * w11;
          if (faceEnclosedProb && glassesTempleProb) {
            faceEnclosedProb[oi] =
              faceEnclosedLow[i00] * w00 +
              faceEnclosedLow[i01] * w01 +
              faceEnclosedLow[i10] * w10 +
              faceEnclosedLow[i11] * w11;
            glassesTempleProb[oi] =
              glassesTempleLow[i00] * w00 +
              glassesTempleLow[i01] * w01 +
              glassesTempleLow[i10] * w10 +
              glassesTempleLow[i11] * w11;
          }
          if (dilOut && nearHumanProb) {
            nearHumanProb[oi] = dilOut[i00] * w00 + dilOut[i01] * w01 + dilOut[i10] * w10 + dilOut[i11] * w11;
          }
          if (bodyEnvLow && bodyEnvProb) {
            bodyEnvProb[oi] = bodyEnvLow[i00] * w00 + bodyEnvLow[i01] * w01 + bodyEnvLow[i10] * w10 + bodyEnvLow[i11] * w11;
          }
        }
      }
    }

    // Prevent bilinear upscaling from smearing faceEnclosedProb into clear cheek-ear, under-ear & side-view bg pockets
    if (hasFaceRegion && faceEnclosedProb && bgProb && othersProb) {
      const fSpanX = Math.max(0.08, mpFaceMaxXNorm - mpFaceMinXNorm);
      const flankL = (mpFaceMinXNorm + fSpanX * 0.26) * w;
      const flankR = (mpFaceMaxXNorm - fSpanX * 0.26) * w;
      const glassesBotY = mpGlassesBandBotNorm * h;
      for (let y = 0; y < h; y++) {
        const belowGlasses = y > glassesBotY;
        const row = y * w;
        for (let x = 0; x < w; x++) {
          const i = row + x;
          const fe = faceEnclosedProb[i];
          if (fe <= 0) continue;
          const bgV = bgProb[i];
          const othV = othersProb[i];
          const faceV = faceProb ? faceProb[i] : 0;
          if (bgV < 0.16) continue;
          if (othV >= 0.14) {
            if (bgV >= 0.44 && bgV > othV * 1.25 && faceV < 0.20) {
              faceEnclosedProb[i] = fe * (1 - smoothRamp(bgV, 0.40, 0.64));
            }
            continue;
          }
          const inFlank = x <= flankL || x >= flankR;
          if (belowGlasses || inFlank || bgV >= 0.42) {
            faceEnclosedProb[i] = fe * (1 - smoothRamp(bgV, 0.16, 0.34));
          }
        }
      }
    }
  }

  const fused = new Float32Array(total);
  const hasRgba = workPixels !== null && workPixels.length >= total * 4;
  const torsoStartY = hasFaceRegion
    ? Math.floor((mpFaceBotNorm - (mpFaceBotNorm - mpFaceTopNorm) * 0.15) * h)
    : Math.floor(h * 0.45);
  const faceCenterX = hasFaceRegion ? ((mpFaceMinXNorm + mpFaceMaxXNorm) * 0.5) * w : w * 0.5;
  const faceWidthPx = hasFaceRegion
    ? Math.max(w * 0.12, (mpFaceMaxXNorm - mpFaceMinXNorm) * w)
    : w * 0.25;
  const maxTorsoHalfW = Math.max(w * 0.44, faceWidthPx * 2.4);

  // Detect per-side clothing-to-background color similarity so same-color shoulders
  // (e.g. white shirt on white wall, black coat on black backdrop, blue on blue) stay 100% intact.
  let sameColorProb: Float32Array | null = null;
  let sideSameColorL = 0;
  let sideSameColorR = 0;
  let sideBgR_L = 0, sideBgG_L = 0, sideBgB_L = 0;
  let sideBgR_R = 0, sideBgG_R = 0, sideBgB_R = 0;
  let hasSideBg = false;

  if (hasHuman && hasRgba && clothesProb && bgProb && humanProb) {
    let bgAllR = 0, bgAllG = 0, bgAllB = 0, bgAllCnt = 0;
    let bgLR = 0, bgLG = 0, bgLB = 0, bgLCnt = 0;
    let bgRR = 0, bgRG = 0, bgRB = 0, bgRCnt = 0;
    let bgLowLR = 0, bgLowLG = 0, bgLowLB = 0, bgLowLCnt = 0;
    let bgLowRR = 0, bgLowRG = 0, bgLowRB = 0, bgLowRCnt = 0;

    let bgMpR = 0, bgMpG = 0, bgMpB = 0, bgMpCnt = 0;
    let bgMpLR = 0, bgMpLG = 0, bgMpLB = 0, bgMpLCnt = 0;
    let bgMpRR = 0, bgMpRG = 0, bgMpRB = 0, bgMpRCnt = 0;
    let bgMpLowLR = 0, bgMpLowLG = 0, bgMpLowLB = 0, bgMpLowLCnt = 0;
    let bgMpLowRR = 0, bgMpLowRG = 0, bgMpLowRB = 0, bgMpLowRCnt = 0;

    const shoulderBandTop = Math.max(0, torsoStartY - Math.round(faceWidthPx * 0.16));
    for (let y = 0; y < h; y += 2) {
      const row = y * w;
      const inLow = y >= shoulderBandTop;
      for (let x = 0; x < w; x += 2) {
        const i = row + x;
        if (
          bgProb[i] >= 0.72 &&
          humanProb[i] < 0.10 &&
          clothesProb[i] < 0.08 &&
          (!hairProb || hairProb[i] < 0.08)
        ) {
          const p = i * 4;
          const r = workPixels![p], g = workPixels![p + 1], b = workPixels![p + 2];
          const neuralBgOk = (!rmbg || rmbg[i] < 0.14) && (!modnet || modnet[i] < 0.14);
          if (neuralBgOk) {
            bgAllR += r; bgAllG += g; bgAllB += b; bgAllCnt++;
            if (x < faceCenterX) {
              bgLR += r; bgLG += g; bgLB += b; bgLCnt++;
              if (inLow) { bgLowLR += r; bgLowLG += g; bgLowLB += b; bgLowLCnt++; }
            } else {
              bgRR += r; bgRG += g; bgRB += b; bgRCnt++;
              if (inLow) { bgLowRR += r; bgLowRG += g; bgLowRB += b; bgLowRCnt++; }
            }
          } else if (bgProb[i] >= 0.85 && humanProb[i] < 0.06 && clothesProb[i] < 0.04) {
            bgMpR += r; bgMpG += g; bgMpB += b; bgMpCnt++;
            if (x < faceCenterX) {
              bgMpLR += r; bgMpLG += g; bgMpLB += b; bgMpLCnt++;
              if (inLow) { bgMpLowLR += r; bgMpLowLG += g; bgMpLowLB += b; bgMpLowLCnt++; }
            } else {
              bgMpRR += r; bgMpRG += g; bgMpRB += b; bgMpRCnt++;
              if (inLow) { bgMpLowRR += r; bgMpLowRG += g; bgMpLowRB += b; bgMpLowRCnt++; }
            }
          }
        }
      }
    }

    if (bgAllCnt < 12 && bgMpCnt >= 12) {
      bgAllR = bgMpR; bgAllG = bgMpG; bgAllB = bgMpB; bgAllCnt = bgMpCnt;
      bgLR = bgMpLR; bgLG = bgMpLG; bgLB = bgMpLB; bgLCnt = bgMpLCnt;
      bgRR = bgMpRR; bgRG = bgMpRG; bgRB = bgMpRB; bgRCnt = bgMpRCnt;
      bgLowLR = bgMpLowLR; bgLowLG = bgMpLowLG; bgLowLB = bgMpLowLB; bgLowLCnt = bgMpLowLCnt;
      bgLowRR = bgMpLowRR; bgLowRG = bgMpLowRG; bgLowRB = bgMpLowRB; bgLowRCnt = bgMpLowRCnt;
    }

    if (bgAllCnt >= 12) {
      hasSideBg = true;
      const gR = bgAllR / bgAllCnt, gG = bgAllG / bgAllCnt, gB = bgAllB / bgAllCnt;
      const upLR = bgLCnt >= 12 ? bgLR / bgLCnt : gR;
      const upLG = bgLCnt >= 12 ? bgLG / bgLCnt : gG;
      const upLB = bgLCnt >= 12 ? bgLB / bgLCnt : gB;
      const upRR = bgRCnt >= 12 ? bgRR / bgRCnt : gR;
      const upRG = bgRCnt >= 12 ? bgRG / bgRCnt : gG;
      const upRB = bgRCnt >= 12 ? bgRB / bgRCnt : gB;

      sideBgR_L = bgLowLCnt >= 16 ? (bgLowLR / bgLowLCnt) * 0.72 + upLR * 0.28 : upLR;
      sideBgG_L = bgLowLCnt >= 16 ? (bgLowLG / bgLowLCnt) * 0.72 + upLG * 0.28 : upLG;
      sideBgB_L = bgLowLCnt >= 16 ? (bgLowLB / bgLowLCnt) * 0.72 + upLB * 0.28 : upLB;
      sideBgR_R = bgLowRCnt >= 16 ? (bgLowRR / bgLowRCnt) * 0.72 + upRR * 0.28 : upRR;
      sideBgG_R = bgLowRCnt >= 16 ? (bgLowRG / bgLowRCnt) * 0.72 + upRG * 0.28 : upRG;
      sideBgB_R = bgLowRCnt >= 16 ? (bgLowRB / bgLowRCnt) * 0.72 + upRB * 0.28 : upRB;

      let cLR = 0, cLG = 0, cLB = 0, cLCnt = 0, cLMatchSum = 0, cLMatchCnt = 0;
      let cRR = 0, cRG = 0, cRB = 0, cRCnt = 0, cRMatchSum = 0, cRMatchCnt = 0;
      let rcLR = 0, rcLG = 0, rcLB = 0, rcLCnt = 0, rcLMatchSum = 0, rcLMatchCnt = 0;
      let rcRR = 0, rcRG = 0, rcRB = 0, rcRCnt = 0, rcRMatchSum = 0, rcRMatchCnt = 0;

      const xMinSample = Math.max(0, Math.floor(faceCenterX - maxTorsoHalfW));
      const xMaxSample = Math.min(w - 1, Math.ceil(faceCenterX + maxTorsoHalfW));
      for (let y = torsoStartY; y < h; y += 2) {
        const row = y * w;
        for (let x = xMinSample; x <= xMaxSample; x += 2) {
          const i = row + x;
          const isStrictCloth =
            clothesProb[i] >= 0.54 &&
            (!hairProb || hairProb[i] < 0.24) &&
            bgProb[i] < 0.28 &&
            (!othersProb || othersProb[i] < 0.30);
          const isRelaxedCloth =
            !isStrictCloth &&
            clothesProb[i] >= 0.38 &&
            humanProb[i] >= 0.48 &&
            (!hairProb || hairProb[i] < 0.24) &&
            bgProb[i] < 0.34 &&
            (!othersProb || othersProb[i] < 0.38);
          if (!isStrictCloth && !isRelaxedCloth) continue;

          const p = i * 4;
          const r = workPixels![p], g = workPixels![p + 1], b = workPixels![p + 2];
          if (x <= faceCenterX) {
            const dSq = (r - sideBgR_L) * (r - sideBgR_L) + (g - sideBgG_L) * (g - sideBgG_L) + (b - sideBgB_L) * (b - sideBgB_L);
            if (isStrictCloth) {
              cLR += r; cLG += g; cLB += b; cLCnt++;
              if (dSq < 2800) { cLMatchSum += dSq; cLMatchCnt++; }
            } else {
              rcLR += r; rcLG += g; rcLB += b; rcLCnt++;
              if (dSq < 2800) { rcLMatchSum += dSq; rcLMatchCnt++; }
            }
          }
          if (x >= faceCenterX) {
            const dSq = (r - sideBgR_R) * (r - sideBgR_R) + (g - sideBgG_R) * (g - sideBgG_R) + (b - sideBgB_R) * (b - sideBgB_R);
            if (isStrictCloth) {
              cRR += r; cRG += g; cRB += b; cRCnt++;
              if (dSq < 2800) { cRMatchSum += dSq; cRMatchCnt++; }
            } else {
              rcRR += r; rcRG += g; rcRB += b; rcRCnt++;
              if (dSq < 2800) { rcRMatchSum += dSq; rcRMatchCnt++; }
            }
          }
        }
      }

      if (cLCnt < 12 && cLCnt + rcLCnt >= 12) {
        cLR += rcLR; cLG += rcLG; cLB += rcLB; cLCnt += rcLCnt;
        cLMatchSum += rcLMatchSum; cLMatchCnt += rcLMatchCnt;
      }
      if (cRCnt < 12 && cRCnt + rcRCnt >= 12) {
        cRR += rcRR; cRG += rcRG; cRB += rcRB; cRCnt += rcRCnt;
        cRMatchSum += rcRMatchSum; cRMatchCnt += rcRMatchCnt;
      }

      if (cLCnt >= 12) {
        const mLR = cLR / cLCnt, mLG = cLG / cLCnt, mLB = cLB / cLCnt;
        const meanDistSqL = (mLR - sideBgR_L) * (mLR - sideBgR_L) + (mLG - sideBgG_L) * (mLG - sideBgG_L) + (mLB - sideBgB_L) * (mLB - sideBgB_L);
        const meanSimL = 1 - smoothRamp(meanDistSqL, 1100, 4400);
        const multiToneSimL =
          cLMatchCnt >= 10 && cLMatchCnt / cLCnt >= 0.12
            ? 1 - smoothRamp(cLMatchSum / cLMatchCnt, 650, 2800)
            : 0;
        sideSameColorL = Math.max(meanSimL, multiToneSimL * 0.90);
      }

      if (cRCnt >= 12) {
        const mRR = cRR / cRCnt, mRG = cRG / cRCnt, mRB = cRB / cRCnt;
        const meanDistSqR = (mRR - sideBgR_R) * (mRR - sideBgR_R) + (mRG - sideBgG_R) * (mRG - sideBgG_R) + (mRB - sideBgB_R) * (mRB - sideBgB_R);
        const meanSimR = 1 - smoothRamp(meanDistSqR, 1100, 4400);
        const multiToneSimR =
          cRMatchCnt >= 10 && cRMatchCnt / cRCnt >= 0.12
            ? 1 - smoothRamp(cRMatchSum / cRMatchCnt, 650, 2800)
            : 0;
        sideSameColorR = Math.max(meanSimR, multiToneSimR * 0.90);
      }

      if (Math.max(sideSameColorL, sideSameColorR) > 0.06) {
        sameColorProb = new Float32Array(total);
        const blendSpan = Math.max(8, faceWidthPx * 0.25);
        const xScMin = Math.max(0, Math.floor(faceCenterX - maxTorsoHalfW * 1.12));
        const xScMax = Math.min(w - 1, Math.ceil(faceCenterX + maxTorsoHalfW * 1.12));
        for (let y = shoulderBandTop; y < h; y++) {
          const row = y * w;
          for (let x = xScMin; x <= xScMax; x++) {
            const i = row + x;
            if (hairProb && hairProb[i] >= 0.36) continue;
            const sideT = smoothRamp(x - faceCenterX, -blendSpan, blendSpan);
            const sSim = sideSameColorL * (1 - sideT) + sideSameColorR * sideT;
            if (sSim <= 0.06) continue;
            const bR = sideBgR_L * (1 - sideT) + sideBgR_R * sideT;
            const bG = sideBgG_L * (1 - sideT) + sideBgG_R * sideT;
            const bB = sideBgB_L * (1 - sideT) + sideBgB_R * sideT;
            const p = i * 4;
            const dr = workPixels![p] - bR;
            const dg = workPixels![p + 1] - bG;
            const db = workPixels![p + 2] - bB;
            const pixBgDistSq = dr * dr + dg * dg + db * db;
            const pixBgSim = 1 - smoothRamp(pixBgDistSq, 750, 3800);
            sameColorProb[i] = sSim * pixBgSim;
          }
        }
      }
    }
  }

  if (rmbg && modnet && hasHuman && hairProb && clothesProb && faceProb && humanProb) {
    const hazeFloor = 0.14 + strictNorm * 0.11;

    for (let y = 0; y < h; y++) {
      const row = y * w;
      const inTorsoY = y >= torsoStartY;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        const r = rmbg[i];
        const m = modnet[i];
        const pH = hairProb[i];
        const pC = clothesProb[i];
        const pCEnv = bodyEnvProb ? bodyEnvProb[i] : pC;
        const pF = faceProb[i];
        const pTot = humanProb[i];
        const pOth = othersProb ? othersProb[i] : 0;
        const pFaceEnc = faceEnclosedProb ? faceEnclosedProb[i] : 0;
        const pTemple = glassesTempleProb ? glassesTempleProb[i] : 0;
        const nearH = nearHumanProb ? nearHumanProb[i] : 1;

        const lowM = r < m ? r : m;
        const highM = r > m ? r : m;
        const avgM = (r + m) * 0.5;

        const pBg = bgProb ? bgProb[i] : 0;
        const mpHumanPart = Math.max(pC, pH, pF, pFaceEnc, pTemple);
        const mpClearBg =
          smoothRamp(pBg, 0.48, 0.68) *
          (1 - smoothRamp(mpHumanPart, 0.26, 0.44)) *
          smoothRamp(pBg - mpHumanPart, 0.14, 0.34);

        const inTorsoCorridor =
          inTorsoY && Math.abs(x - faceCenterX) <= maxTorsoHalfW;
        const propGate =
          (1 - smoothRamp(pOth, 0.58, 0.76)) *
          (1 - smoothRamp(pOth, 0.30, 0.56) * (1 - smoothRamp(m, 0.54, 0.76)));
        const torsoFgConf = Math.max(
          smoothRamp(r, 0.62, 0.86) * smoothRamp(m, 0.32, 0.58),
          smoothRamp(m, 0.68, 0.88) * (r >= 0.20 ? 1 : smoothRamp(r, 0.08, 0.22))
        );
        const wTorsoRmbg = inTorsoCorridor ? torsoFgConf * propGate * (1 - mpClearBg) : 0;

        // Require strong dual-model agreement on bare pockets while prioritizing full subject shoulders/body
        const agreeFg = smoothRamp(lowM, 0.50, 0.80);
        const rStrong = Math.max(
          smoothRamp(r, 0.52, 0.78) * smoothRamp(m, 0.16, 0.38),
          wTorsoRmbg
        );
        const mStrong =
          smoothRamp(m, 0.54, 0.80) *
          smoothRamp(r, 0.20, 0.42) *
          Math.max(smoothRamp(pF, 0.24, 0.54), smoothRamp(pC, 0.26, 0.54)) *
          (1 - mpClearBg);

        const contourAgree =
          r * 0.62 + lowM * 0.38 + Math.max(0, m - r) * 0.24 * smoothRamp(r, 0.42, 0.76);
        const singleRVal = r * 0.86 + highM * 0.14;
        const singleMVal = m * 0.78 + highM * 0.22;

        const maxLum = hasRgba
          ? Math.max(workPixels![i * 4], workPixels![i * 4 + 1], workPixels![i * 4 + 2])
          : 0;
        const wFaceEdgeProtect =
          smoothRamp(pF, 0.16, 0.42) *
          smoothRamp(highM, 0.38, 0.66) *
          (1 - smoothRamp(pBg, 0.22, 0.40)) *
          (1 - smoothRamp(pOth, 0.24, 0.44));

        // Protect natural ear/jaw/cheek/shoulder contours when both RMBG & MODNet agree
        const tightBlend = r < m ? lowM * 0.58 + r * 0.42 : lowM * 0.46 + avgM * 0.54;
        const wClothProtect = Math.max(
          smoothRamp(pC, 0.14, 0.42) * (1 - mpClearBg),
          smoothRamp(pCEnv, 0.24, 0.54) * 0.76 * (1 - mpClearBg * 0.94),
          wTorsoRmbg
        );
        const hazeKeep = smoothRamp(tightBlend, hazeFloor * 0.62, hazeFloor * 1.32);
        const envKeep = Math.max(hazeKeep, wClothProtect * 0.86, wFaceEdgeProtect * 0.88);
        const contourLow = tightBlend * (0.68 + 0.32 * envKeep);

        let generalVal = contourLow * (1 - agreeFg) + contourAgree * agreeFg;
        if (rStrong > 0) generalVal = generalVal * (1 - rStrong) + Math.max(generalVal, singleRVal) * rStrong;
        if (mStrong > 0) generalVal = generalVal * (1 - mStrong) + Math.max(generalVal, singleMVal) * mStrong;

        const wHair = smoothRamp(pH, 0.08, 0.28);
        const wCloth = smoothRamp(pC, 0.16, 0.44) * (1 - mpClearBg);
        const wFaceEnc = smoothRamp(pFaceEnc, 0.24, 0.52);
        let templeBrightDamp = 1;
        if (hasRgba && pTemple > 0.05 && maxLum >= 130) {
          const neuralSupport = smoothRamp(lowM, 0.36, 0.64);
          const brightBgGate =
            smoothRamp(maxLum, 130, 195) * Math.max(smoothRamp(pBg, 0.14, 0.36), 1 - neuralSupport);
          templeBrightDamp = 1 - brightBgGate * (1 - neuralSupport * 0.72);
        }
        const wTemple = smoothRamp(pTemple, 0.18, 0.44) * templeBrightDamp;
        const outsideBodyShield =
          inTorsoCorridor && pH < 0.18 && pF < 0.22
            ? Math.max(
                smoothRamp(pCEnv, 0.22, 0.50) * (1 - mpClearBg * 0.92),
                smoothRamp(lowM, 0.82, 0.95) * (1 - smoothRamp(pBg, 0.34, 0.58))
              )
            : 1;
        const dualNearHumanEdge =
          smoothRamp(lowM, 0.36, 0.62) * smoothRamp(nearH, 0.20, 0.52) * propGate * outsideBodyShield * (1 - mpClearBg * 0.92);
        const wHumanCore = Math.max(
          smoothRamp(pTot, 0.14, 0.40) * (1 - mpClearBg * 0.92),
          smoothRamp(pF, 0.14, 0.40),
          wFaceEdgeProtect,
          wHair,
          wCloth,
          wTorsoRmbg * 0.92,
          dualNearHumanEdge,
          wFaceEnc,
          wTemple
        );

        // Hair: preserve both dense curls and thin/sparse crown hair over light walls while clearing outer halos
        const hairCoreAgree = smoothRamp(lowM, 0.34, 0.66);
        const sparseHairBgGate = 1 - smoothRamp(pBg - pH * 1.4, 0.46, 0.76);
        const sparseHairSupport =
          smoothRamp(pH, 0.09, 0.30) * smoothRamp(highM, 0.18, 0.48) * sparseHairBgGate;
        const hairOuter = Math.max(
          lowM * 0.34 + r * 0.66,
          (r * 0.55 + m * 0.45) * sparseHairSupport,
          highM * 0.92 * sparseHairSupport
        );
        const hairCore = Math.max(
          r * 0.62 + lowM * 0.38 + Math.max(0, m - r) * 0.26 * smoothRamp(r, 0.34, 0.70),
          highM * 0.92 * smoothRamp(pH, 0.18, 0.48)
        );
        const hairVal = hairOuter * (1 - hairCoreAgree) + hairCore * hairCoreAgree;
        let val = generalVal * (1 - wHair) + hairVal * wHair;

        // Priority #1 Both-Side Shoulder & Body Edge Preservation (including same-color kurti where one model weakens)
        const shoulderVal = Math.max(
          r * 0.66 + lowM * 0.34 + Math.max(0, m - r) * 0.30 * smoothRamp(r, 0.38, 0.74),
          avgM * smoothRamp(pC, 0.28, 0.62),
          highM * smoothRamp(pC, 0.36, 0.66) * smoothRamp(highM, 0.34, 0.68)
        );
        val = val * (1 - wCloth) + Math.max(val, shoulderVal) * wCloth;
        if (sameColorProb) {
          const sc = sameColorProb[i];
          if (sc > 0.05 && pH < 0.34 && pOth < 0.45) {
            const scBgGate = 1 - smoothRamp(pBg - pC * 0.45, 0.40, 0.66);
            const scClothFloor = sc * smoothRamp(pC, 0.26, 0.54) * scBgGate * 0.97;
            const scNeuralBoost = sc * smoothRamp(pC, 0.18, 0.44) * smoothRamp(highM, 0.14, 0.42) * scBgGate * 0.95;
            const scVal = Math.max(scClothFloor, scNeuralBoost);
            if (scVal > val) val = scVal;
            if (scVal >= 0.42 && mpClearBg < 0.20) {
              clothesProb[i] = Math.max(clothesProb[i], Math.min(0.88, scVal * 0.86));
            }
          }
        }
        if (wTorsoRmbg > 0.01) {
          const torsoTarget = Math.max(r, m * smoothRamp(m, 0.62, 0.84));
          val = Math.max(val, torsoTarget * wTorsoRmbg);
          if (wTorsoRmbg > 0.05 && mpClearBg < 0.20) {
            clothesProb[i] = Math.max(clothesProb[i], wTorsoRmbg * 0.90);
          }
        }

        // Smooth touching background & ear-gap / under-ear halo suppression strictly inside ear band (never erasing crown/thin hair!)
        const faceSpanH = hasFaceRegion ? Math.max(0.08, mpFaceBotNorm - mpFaceTopNorm) : 0.3;
        const inEarVerticalBand =
          !hasFaceRegion ||
          (y >= (mpFaceTopNorm + faceSpanH * 0.12) * h && y <= (mpFaceBotNorm + faceSpanH * 0.15) * h);
        const isLightEarHairSlot =
          inEarVerticalBand && pBg >= 0.18 && pH < 0.22 && (!hasRgba || maxLum >= 120);
        const hasConfidentFaceEdge =
          pBg < 0.36 &&
          ((lowM >= 0.38 && pF >= 0.16) || (r >= 0.50 && pF >= 0.18) || (m >= 0.54 && pF >= 0.20));
        const isEarGapOrHalo =
          inEarVerticalBand &&
          !hasConfidentFaceEdge &&
          pTot < 0.54 &&
          pC < 0.18 &&
          (pH < 0.16 || isLightEarHairSlot) &&
          pF < 0.42 &&
          pFaceEnc < 0.25 &&
          pTemple < 0.20;
        const gapGate = r < 0.48 || (isLightEarHairSlot && pBg >= 0.32 && pF < 0.22);
        const wHumanEffective =
          isEarGapOrHalo && gapGate
            ? wHumanCore * (1 - smoothRamp(Math.max(0.48 - r, pBg - 0.14), 0.04, 0.24) * (1 - smoothRamp(pTot, 0.32, 0.54)))
            : wHumanCore;
        const wBgZone = 1 - wHumanEffective;
        if (wBgZone > 0.005) {
          if (isEarGapOrHalo && r < 0.48) {
            const gapKeep = r * smoothRamp(r, 0.16, 0.48);
            val = val * (1 - wBgZone) + Math.min(val, gapKeep) * wBgZone;
          } else {
            const seamAgree = smoothRamp(lowM, 0.26, 0.52);
            const nearEnv = severTouchingObjects ? smoothRamp(nearH, 0.06, 0.54) : 1;
            const suppressedFar = lowM * (strictNorm >= 0.65 ? 0 : 0.12);
            const suppressedNear = lowM * (0.38 + 0.42 * smoothRamp(lowM, 0.26, 0.54));
            let bgTarget = (suppressedFar * (1 - nearEnv) + suppressedNear * nearEnv) * (1 - seamAgree) + lowM * seamAgree;
            if (mpClearBg > 0.02) {
              const wallKill = smoothRamp(pBg, 0.50, 0.74) * mpClearBg * (1 - smoothRamp(pOth, 0.22, 0.46));
              bgTarget *= 1 - wallKill * 0.96;
            }
            val = val * (1 - wBgZone) + bgTarget * wBgZone;
          }
        }

        // Suppress touching non-human props/furniture ONLY when MODNet rejects them AND humanProb doesn't already clear mpBg
        if (severTouchingObjects && othersProb && m < 0.45 && pTot < 0.55 && wTorsoRmbg < 0.25) {
          if (pOth > 0.38) {
            const propSup = smoothRamp(pOth, 0.38, 0.68) * (1 - smoothRamp(m, 0.22, 0.45)) * (1 - Math.max(wHair, wCloth, wFaceEnc, wTemple));
            if (propSup > 0.01) {
              val *= 1 - propSup * 0.88;
            }
          }
        }

      // Smooth outer eyeglass rim & temple support across any frame color (dark, gold, silver, tortoise)
      if (wTemple > 0.005) {
        const baseTempleMatte =
          hasRgba && maxLum >= 150 && lowM < 0.42
            ? lowM * 0.45 + r * 0.55
            : highM;
        let templeTarget = Math.max(baseTempleMatte, smoothRamp(pTemple, 0.30, 0.56) * 0.97 * templeBrightDamp);
        if (hasRgba && pTemple >= 0.26) {
          const px = i * 4;
          const pr = workPixels![px];
          const pg = workPixels![px + 1];
          const pb = workPixels![px + 2];
          const maxC = Math.max(pr, pg, pb);
          const minC = Math.min(pr, pg, pb);
          if (maxC <= 96 && maxC - minC <= 48) {
            const darkWt = smoothRamp(pTemple, 0.26, 0.48) * (1 - smoothRamp(maxC, 76, 100));
            templeTarget = Math.max(templeTarget, 0.985 * darkWt);
          }
        }
        val = val * (1 - wTemple) + Math.max(val, templeTarget) * wTemple;
      }

      // Enclosed face & glasses lenses/frames interior
      if (wFaceEnc > 0.005) {
        const encTarget = Math.max(highM, smoothRamp(pFaceEnc, 0.28, 0.58) * 0.996);
        val = val * (1 - wFaceEnc) + encTarget * wFaceEnc;
      }

      // Independent smooth C1 semantic floors (deep interior only — never pushes outer boundary into background):
      // 1. Hair interior & thin/sparse crown hair protection (requires neural support so plain walls stay clean)
      if (
        (pH >= 0.62 && ((r >= 0.24 && m >= 0.18) || r >= 0.38 || m >= 0.38)) ||
        (pH >= 0.15 && highM >= 0.24 && pBg - pH * 1.4 < 0.56)
      ) {
        const hairTarget =
          pH >= 0.62
            ? smoothRamp(pH, 0.60, 0.90) * (pH >= 0.86 ? 0.96 : 0.90)
            : Math.min(0.92, highM * (0.85 + 0.15 * smoothRamp(pH, 0.15, 0.48)));
        if (hairTarget > val) val = hairTarget;
      }

      // 2. Clothing & shoulders protection (starts at pC>=0.52 to prevent same-color shoulder chew while staying inside boundary)
      const scAssist = sameColorProb ? sameColorProb[i] * smoothRamp(pC, 0.36, 0.58) * (1 - smoothRamp(pBg - pC * 0.45, 0.40, 0.66)) : 0;
      if (pC >= 0.52 && (r >= 0.12 || m >= 0.12 || pC >= 0.84 || scAssist >= 0.25)) {
        const edgeGate = pC >= 0.78 ? 1 : Math.max(smoothRamp(highM, 0.10, 0.30), scAssist);
        const clothFloor = (0.86 + smoothRamp(pC, 0.52, 0.84) * 0.14) * edgeGate;
        if (clothFloor > val) val = clothFloor;
      }

      // 3. Enclosed face & eyeglasses interior (prevents black frames/lenses from matching background without sealing clear ear gaps)
      if (pFaceEnc >= 0.32 && (pOth >= 0.12 || pTot >= 0.42 || r >= 0.26 || m >= 0.26)) {
        const encFloor =
          pFaceEnc >= 0.54
            ? 0.985 + smoothRamp(pFaceEnc, 0.54, 0.80) * 0.015
            : smoothRamp(pFaceEnc, 0.28, 0.54) * 0.98;
        if (encFloor > val) val = encFloor;
      }

      // 4. Face/ear core interior only (never bleeds outside ear/jawline)
      if (pF >= 0.78 && ((r >= 0.36 && m >= 0.32) || (pF >= 0.94 && (r >= 0.18 || m >= 0.18)))) {
        const faceFloor = smoothRamp(pF, 0.76, 0.94) * 0.96;
        if (faceFloor > val) val = faceFloor;
      }

      // 5. Deep core human silhouette
      if (pTot >= 0.72 && r >= 0.34 && m >= 0.30) {
        const totFloor = smoothRamp(pTot, 0.70, 0.90) * 0.92;
        if (totFloor > val) val = totFloor;
      }

      fused[i] = val;
      }
    }
  } else if (rmbg && modnet) {
    for (let i = 0; i < total; i++) {
      const r = rmbg[i];
      const m = modnet[i];
      const lowM = r < m ? r : m;
      const avgBlend = Math.max(r, r * 0.72 + m * 0.28);
      const hiBlend = Math.max(r, m * 0.95);
      const wLo = smoothRamp(lowM, 0.16, 0.36);
      const wHi = smoothRamp(r, 0.64, 0.88);
      const loVal = r < 0.14 && m < 0.45 ? lowM * 0.25 + r * 0.75 : lowM * 0.45 + r * 0.55;
      fused[i] = (loVal * (1 - wLo) + avgBlend * wLo) * (1 - wHi) + hiBlend * wHi;
    }
  } else if (rmbg) {
    if (hasHuman && hairProb && clothesProb && faceProb && humanProb) {
      for (let y = 0; y < h; y++) {
        const row = y * w;
        const inTorsoY = y >= torsoStartY;
        for (let x = 0; x < w; x++) {
          const i = row + x;
          const r = rmbg[i];
          const pH = hairProb[i];
          const pC = clothesProb[i];
          const pCEnv = bodyEnvProb ? bodyEnvProb[i] : pC;
          const pF = faceProb[i];
          const pTot = humanProb[i];
          const pOth = othersProb ? othersProb[i] : 0;
          const pFaceEnc = faceEnclosedProb ? faceEnclosedProb[i] : 0;
          const pTemple = glassesTempleProb ? glassesTempleProb[i] : 0;
          const nearH = nearHumanProb ? nearHumanProb[i] : 1;

          const pBgR = bgProb ? bgProb[i] : 0;
          const mpHumanPartR = Math.max(pC, pH, pF, pFaceEnc, pTemple);
          const mpClearBgR =
            smoothRamp(pBgR, 0.48, 0.68) *
            (1 - smoothRamp(mpHumanPartR, 0.26, 0.44)) *
            smoothRamp(pBgR - mpHumanPartR, 0.14, 0.34);

          const inTorsoCorridor =
            inTorsoY && Math.abs(x - faceCenterX) <= maxTorsoHalfW;
          const propGate =
            (1 - smoothRamp(pOth, 0.56, 0.72)) *
            (1 - smoothRamp(pOth, 0.30, 0.54) * (1 - smoothRamp(r, 0.68, 0.90)));
          const wTorsoRmbgOnly =
            inTorsoCorridor && r >= 0.64
              ? smoothRamp(r, 0.64, 0.86) * propGate * (1 - mpClearBgR)
              : 0;

          const wHair = smoothRamp(pH, 0.08, 0.28);
          const wCloth = smoothRamp(pC, 0.12, 0.34) * (1 - mpClearBgR);
          const wClothEnv = smoothRamp(pCEnv, 0.22, 0.54) * (1 - mpClearBgR * 0.94);
          const wFaceEnc = smoothRamp(pFaceEnc, 0.24, 0.52);
          const maxLumR = hasRgba
            ? Math.max(workPixels![i * 4], workPixels![i * 4 + 1], workPixels![i * 4 + 2])
            : 0;
          let templeBrightDamp = 1;
          if (hasRgba && pTemple > 0.05 && maxLumR >= 130) {
            const neuralSupport = smoothRamp(r, 0.36, 0.64);
            const brightBgGate =
              smoothRamp(maxLumR, 130, 195) * Math.max(smoothRamp(pBgR, 0.14, 0.36), 1 - neuralSupport);
            templeBrightDamp = 1 - brightBgGate * (1 - neuralSupport * 0.72);
          }
          const wTemple = smoothRamp(pTemple, 0.18, 0.44) * templeBrightDamp;
          const wFaceEdgeR =
            smoothRamp(pF, 0.16, 0.42) *
            smoothRamp(r, 0.38, 0.64) *
            (1 - smoothRamp(pBgR, 0.22, 0.40)) *
            (1 - smoothRamp(pOth, 0.24, 0.44));
          const wHumanCore = Math.max(
            smoothRamp(pTot, 0.14, 0.38) * (1 - mpClearBgR * 0.92),
            smoothRamp(pF, 0.14, 0.38),
            wFaceEdgeR,
            wHair,
            wCloth,
            wClothEnv * 0.88,
            wTorsoRmbgOnly,
            wFaceEnc,
            wTemple
          );

          const mpSupport =
            0.26 + 0.74 * Math.max(smoothRamp(pTot, 0.16, 0.54) * (1 - mpClearBgR * 0.92), wClothEnv * 0.85, wTorsoRmbgOnly, wFaceEdgeR);
          let val =
            r *
            (mpSupport +
              (1 - mpSupport) *
                Math.max(wHair, wCloth, wClothEnv * 0.85, wTorsoRmbgOnly, smoothRamp(pF, 0.16, 0.42)));

          const wBgZone = 1 - wHumanCore;
          if (wBgZone > 0.005) {
            const nearEnv = severTouchingObjects ? smoothRamp(nearH, 0.06, 0.56) : 1;
            const seamKeep = smoothRamp(r, 0.76, 0.90);
            let bgSuppressed = nearEnv * (r * (0.20 + 0.24 * seamKeep));
            if (mpClearBgR > 0.02) {
              const wallKill = smoothRamp(pBgR, 0.50, 0.74) * mpClearBgR * (1 - smoothRamp(pOth, 0.22, 0.46));
              bgSuppressed *= 1 - wallKill * 0.96;
            }
            val = val * (1 - wBgZone) + bgSuppressed * wBgZone;
          }

          if (sameColorProb) {
            const sc = sameColorProb[i];
            if (sc > 0.05 && pH < 0.34 && pOth < 0.45) {
              const scBgGate = 1 - smoothRamp(pBgR - pC * 0.45, 0.40, 0.66);
              const scClothFloor = sc * smoothRamp(pC, 0.26, 0.54) * scBgGate * 0.97;
              const scNeuralBoost = sc * smoothRamp(pC, 0.18, 0.44) * smoothRamp(r, 0.14, 0.42) * scBgGate * 0.95;
              const scVal = Math.max(scClothFloor, scNeuralBoost);
              if (scVal > val) val = scVal;
              if (scVal >= 0.42 && mpClearBgR < 0.20) {
                clothesProb[i] = Math.max(clothesProb[i], Math.min(0.88, scVal * 0.86));
              }
            }
          }
          if (wTorsoRmbgOnly > 0.01) {
            val = Math.max(val, r * wTorsoRmbgOnly);
            if (wTorsoRmbgOnly > 0.05 && mpClearBgR < 0.20) {
              clothesProb[i] = Math.max(clothesProb[i], wTorsoRmbgOnly * 0.90);
            }
          }

          if (wTemple > 0.005) {
            let templeVal = Math.max(r, smoothRamp(pTemple, 0.30, 0.56) * 0.97 * templeBrightDamp);
            if (hasRgba && pTemple >= 0.26) {
              const px = i * 4;
              const pr = workPixels![px];
              const pg = workPixels![px + 1];
              const pb = workPixels![px + 2];
              const maxC = Math.max(pr, pg, pb);
              const minC = Math.min(pr, pg, pb);
              if (maxC <= 96 && maxC - minC <= 48) {
                const darkWt = smoothRamp(pTemple, 0.26, 0.48) * (1 - smoothRamp(maxC, 76, 100));
                templeVal = Math.max(templeVal, 0.985 * darkWt);
              }
            }
            val = val * (1 - wTemple) + Math.max(val, templeVal) * wTemple;
          }

          if (wFaceEnc > 0.005) {
            const encVal = Math.max(r, smoothRamp(pFaceEnc, 0.28, 0.58) * 0.996);
            val = val * (1 - wFaceEnc) + encVal * wFaceEnc;
          }

          if (pH >= 0.26 && r >= 0.24 && pBgR - pH * 1.4 < 0.58) {
            const sparseR = Math.min(0.94, r * (0.88 + 0.12 * smoothRamp(pH, 0.26, 0.66)));
            val = Math.max(val, pH >= 0.64 ? smoothRamp(pH, 0.62, 0.90) * 0.94 : sparseR);
          }
          const scAssistR = sameColorProb ? sameColorProb[i] * smoothRamp(pC, 0.36, 0.58) * (1 - smoothRamp(pBgR - pC * 0.45, 0.40, 0.66)) : 0;
          if (pC >= 0.56 && (r >= 0.14 || pC >= 0.86 || scAssistR >= 0.25)) {
            const edgeGate = pC >= 0.82 ? 1 : Math.max(smoothRamp(r, 0.12, 0.32), scAssistR);
            const clothFloor = (0.90 + smoothRamp(pC, 0.56, 0.86) * 0.10) * edgeGate;
            if (clothFloor > val) val = clothFloor;
          }
          if (pFaceEnc >= 0.32) {
            const encFloor =
              pFaceEnc >= 0.54
                ? 0.985 + smoothRamp(pFaceEnc, 0.54, 0.80) * 0.015
                : smoothRamp(pFaceEnc, 0.28, 0.54) * 0.98;
            if (encFloor > val) val = encFloor;
          }
          if (pF >= 0.78 && (r >= 0.36 || (pF >= 0.94 && r >= 0.18))) {
            val = Math.max(val, smoothRamp(pF, 0.76, 0.94) * 0.96);
          }
          if (pTot >= 0.72 && r >= 0.34) {
            const totFloor = smoothRamp(pTot, 0.70, 0.90) * 0.92;
            if (totFloor > val) val = totFloor;
          }
          fused[i] = val;
        }
      }
    } else {
      fused.set(rmbg);
    }
  } else if (modnet) {
    if (hasHuman && hairProb && clothesProb && faceProb && humanProb) {
      for (let y = 0; y < h; y++) {
        const row = y * w;
        const inTorsoY = y >= torsoStartY;
        for (let x = 0; x < w; x++) {
          const i = row + x;
          const m = modnet[i];
          const pH = hairProb[i];
          const pC = clothesProb[i];
          const pCEnv = bodyEnvProb ? bodyEnvProb[i] : pC;
          const pF = faceProb[i];
          const pTot = humanProb[i];
          const pOth = othersProb ? othersProb[i] : 0;
          const pFaceEnc = faceEnclosedProb ? faceEnclosedProb[i] : 0;
          const pTemple = glassesTempleProb ? glassesTempleProb[i] : 0;
          const nearH = nearHumanProb ? nearHumanProb[i] : 1;

          const pBg = bgProb ? bgProb[i] : 0;
          const mpHumanPart = Math.max(pC, pH, pF, pFaceEnc, pTemple);
          const mpClearBg =
            smoothRamp(pBg, 0.48, 0.68) *
            (1 - smoothRamp(mpHumanPart, 0.26, 0.44)) *
            smoothRamp(pBg - mpHumanPart, 0.14, 0.34);

          const inTorsoCorridor =
            inTorsoY && Math.abs(x - faceCenterX) <= maxTorsoHalfW;
          const propGate =
            (1 - smoothRamp(pOth, 0.58, 0.76)) *
            (1 - smoothRamp(pOth, 0.30, 0.56) * (1 - smoothRamp(m, 0.64, 0.84)));
          const wTorsoMod =
            inTorsoCorridor && m >= 0.62
              ? smoothRamp(m, 0.62, 0.84) * propGate * (1 - mpClearBg)
              : 0;

          const wHair = smoothRamp(pH, 0.08, 0.28);
          const wCloth = smoothRamp(pC, 0.14, 0.42) * (1 - mpClearBg);
          const wClothEnv = smoothRamp(pCEnv, 0.22, 0.52) * (1 - mpClearBg * 0.94);
          const wFaceEnc = smoothRamp(pFaceEnc, 0.24, 0.52);
          const maxLum = hasRgba
            ? Math.max(workPixels![i * 4], workPixels![i * 4 + 1], workPixels![i * 4 + 2])
            : 0;
          let templeBrightDamp = 1;
          if (hasRgba && pTemple > 0.05 && maxLum >= 130) {
            const neuralSupport = smoothRamp(m, 0.42, 0.68);
            const brightBgGate =
              smoothRamp(maxLum, 130, 195) * Math.max(smoothRamp(pBg, 0.14, 0.36), 1 - neuralSupport);
            templeBrightDamp = 1 - brightBgGate * (1 - neuralSupport * 0.72);
          }
          const wTemple = smoothRamp(pTemple, 0.18, 0.44) * templeBrightDamp;
          const faceSpanHM = hasFaceRegion ? Math.max(0.08, mpFaceBotNorm - mpFaceTopNorm) : 0.3;
          const inEarVerticalBandM =
            !hasFaceRegion ||
            (y >= (mpFaceTopNorm + faceSpanHM * 0.12) * h && y <= (mpFaceBotNorm + faceSpanHM * 0.15) * h);
          const isLightEarHairSlot =
            inEarVerticalBandM && pBg >= 0.18 && pH < 0.22 && (!hasRgba || maxLum >= 120);
          const hasConfidentFaceEdgeM = pBg < 0.36 && m >= 0.44 && pF >= 0.18;
          const isEarGapOrHalo =
            inEarVerticalBandM &&
            !hasConfidentFaceEdgeM &&
            pTot < 0.50 &&
            pC < 0.18 &&
            ((pH < 0.16 && (pBg >= 0.14 || m < 0.42)) || isLightEarHairSlot) &&
            pF < 0.42 &&
            pFaceEnc < 0.25 &&
            pTemple < 0.20 &&
            (m < 0.72 || (pBg >= 0.32 && pF < 0.22));
          const wFaceEdgeM =
            smoothRamp(pF, 0.16, 0.42) *
            smoothRamp(m, 0.40, 0.66) *
            (1 - smoothRamp(pBg, 0.22, 0.40)) *
            (1 - smoothRamp(pOth, 0.24, 0.44));
          const outsideBodyShield =
            inTorsoCorridor && pH < 0.18 && pF < 0.22
              ? Math.max(
                  smoothRamp(pCEnv, 0.22, 0.50) * (1 - mpClearBg * 0.92),
                  smoothRamp(m, 0.82, 0.95) * (1 - smoothRamp(pBg, 0.34, 0.58))
                )
              : 1;
          const modNearHumanEdge = isEarGapOrHalo
            ? 0
            : smoothRamp(m, 0.38, 0.64) * smoothRamp(nearH, 0.20, 0.52) * propGate * outsideBodyShield * (1 - mpClearBg * 0.92);
          const baseHumanCore = Math.max(
            smoothRamp(pTot, 0.14, 0.40) * (1 - mpClearBg * 0.92),
            smoothRamp(pF, 0.14, 0.40),
            wFaceEdgeM,
            wHair,
            wCloth,
            wClothEnv * 0.86,
            wTorsoMod,
            modNearHumanEdge,
            wFaceEnc,
            wTemple
          );
          const wHumanCore = isEarGapOrHalo
            ? baseHumanCore * smoothRamp(m, 0.58, 0.74) * smoothRamp(pF, 0.30, 0.46)
            : baseHumanCore;

          const mpSupport =
            0.34 + 0.66 * Math.max(smoothRamp(pTot, 0.14, 0.48) * (1 - mpClearBg * 0.92), wClothEnv * 0.88, wTorsoMod, modNearHumanEdge, wFaceEdgeM);
          let val =
            m *
            (mpSupport +
              (1 - mpSupport) *
                Math.max(wHair, wCloth, wClothEnv * 0.90, wTorsoMod, smoothRamp(pF, 0.14, 0.40), wFaceEdgeM));

          // Suppress background gaps (ear-to-head & under-ear pockets), same-color wall bleed, & outer halo noise outside preserved contour
          const wBgZone = 1 - wHumanCore;
          if (wBgZone > 0.005) {
            const seamKeep = isEarGapOrHalo ? smoothRamp(m, 0.62, 0.82) : smoothRamp(m, 0.32, 0.56);
            const nearEnv = severTouchingObjects ? smoothRamp(nearH, 0.06, 0.54) : 1;
            const baseScale = isEarGapOrHalo ? 0.06 : pBg >= 0.44 && mpHumanPart < 0.20 ? 0.20 : 0.40;
            let bgSuppressed = nearEnv * (m * (baseScale + (0.86 - baseScale) * seamKeep));
            if (mpClearBg > 0.02) {
              const wallKill = smoothRamp(pBg, 0.44, 0.70) * mpClearBg * (1 - smoothRamp(pOth, 0.22, 0.46));
              bgSuppressed *= 1 - wallKill * 0.97;
            }
            val = val * (1 - wBgZone) + bgSuppressed * wBgZone;
          }

          // Suppress touching non-human props/furniture/clutter on complex backgrounds during Stage 1 as well
          if (severTouchingObjects && othersProb && m < 0.50 && pTot < 0.52 && wTorsoMod < 0.25) {
            if (pOth > 0.38) {
              const propSup =
                smoothRamp(pOth, 0.38, 0.68) *
                (1 - smoothRamp(m, 0.22, 0.50)) *
                (1 - Math.max(wHair, wCloth, wFaceEnc, wTemple));
              if (propSup > 0.01) {
                val *= 1 - propSup * 0.88;
              }
            }
          }

          // Reinforce both side shoulder contours whenever MediaPipe clothes/bodySkin + MODNet align (even on weak same-color MODNet)
          if (wCloth > 0.01 && m >= 0.14) {
            const semClothSupport = smoothRamp(pC, 0.38, 0.66) * smoothRamp(m, 0.14, 0.32);
            const clothEdgeBoost = Math.max(val, m * (0.92 + 0.08 * wCloth), semClothSupport);
            val = val * (1 - wCloth * 0.66) + clothEdgeBoost * (wCloth * 0.66);
          }
          if (sameColorProb) {
            const sc = sameColorProb[i];
            if (sc > 0.05 && pH < 0.34 && pOth < 0.45) {
              const scBgGate = 1 - smoothRamp(pBg - pC * 0.45, 0.40, 0.66);
              const scClothFloor = sc * smoothRamp(pC, 0.26, 0.54) * scBgGate * 0.97;
              const scNeuralBoost = sc * smoothRamp(pC, 0.18, 0.44) * smoothRamp(m, 0.14, 0.42) * scBgGate * 0.95;
              const scVal = Math.max(scClothFloor, scNeuralBoost);
              if (scVal > val) val = scVal;
              if (scVal >= 0.42 && mpClearBg < 0.20) {
                clothesProb[i] = Math.max(clothesProb[i], Math.min(0.88, scVal * 0.86));
              }
            }
          }
          if (wTorsoMod > 0.01) {
            val = Math.max(val, m * wTorsoMod);
            if (wTorsoMod > 0.05 && mpClearBg < 0.20) {
              clothesProb[i] = Math.max(clothesProb[i], wTorsoMod * 0.90);
            }
          }

          if (wTemple > 0.005) {
            let templeVal = Math.max(m, smoothRamp(pTemple, 0.30, 0.56) * 0.97 * templeBrightDamp);
            if (hasRgba && pTemple >= 0.26) {
              const px = i * 4;
              const pr = workPixels![px];
              const pg = workPixels![px + 1];
              const pb = workPixels![px + 2];
              const maxC = Math.max(pr, pg, pb);
              const minC = Math.min(pr, pg, pb);
              if (maxC <= 96 && maxC - minC <= 48) {
                const darkWt = smoothRamp(pTemple, 0.26, 0.48) * (1 - smoothRamp(maxC, 76, 100));
                templeVal = Math.max(templeVal, 0.985 * darkWt);
              }
            }
            val = val * (1 - wTemple) + Math.max(val, templeVal) * wTemple;
          }

          if (wFaceEnc > 0.005) {
            const encVal = Math.max(m, smoothRamp(pFaceEnc, 0.28, 0.58) * 0.996);
            val = val * (1 - wFaceEnc) + encVal * wFaceEnc;
          }

          if (pH >= 0.20 && m >= 0.22 && pBg - pH * 1.4 < 0.58) {
            const sparseM = Math.min(0.94, m * (0.88 + 0.12 * smoothRamp(pH, 0.20, 0.62)));
            val = Math.max(val, pH >= 0.62 ? smoothRamp(pH, 0.60, 0.90) * 0.94 : sparseM);
          }
          const scAssistM = sameColorProb ? sameColorProb[i] * smoothRamp(pC, 0.36, 0.58) * (1 - smoothRamp(pBg - pC * 0.45, 0.40, 0.66)) : 0;
          if (pC >= 0.50 && (m >= 0.10 || pC >= 0.80 || scAssistM >= 0.25)) {
            const edgeGate = pC >= 0.74 ? 1 : Math.max(smoothRamp(m, 0.06, 0.20), scAssistM);
            const clothFloor = (0.86 + smoothRamp(pC, 0.50, 0.80) * 0.14) * edgeGate;
            if (clothFloor > val) val = clothFloor;
          }
          if (pFaceEnc >= 0.32 && (pOth >= 0.12 || pTot >= 0.42 || m >= 0.26)) {
            const encFloor =
              pFaceEnc >= 0.54
                ? 0.985 + smoothRamp(pFaceEnc, 0.54, 0.80) * 0.015
                : smoothRamp(pFaceEnc, 0.28, 0.54) * 0.98;
            if (encFloor > val) val = encFloor;
          }
          if (pF >= 0.78 && (m >= 0.34 || (pF >= 0.94 && m >= 0.16))) {
            val = Math.max(val, smoothRamp(pF, 0.76, 0.94) * 0.96);
          }
          if (pTot >= 0.72 && m >= 0.32) {
            const totFloor = smoothRamp(pTot, 0.70, 0.90) * 0.92;
            if (totFloor > val) val = totFloor;
          }
          fused[i] = val;
        }
      }
    } else {
      fused.set(modnet);
    }
  }

  // Head/face enclosed hole healing at work resolution (strictly inside faceEnclosedProb — never fills ear pockets)
  if (hasHuman && hasFaceRegion && faceProb && faceEnclosedProb) {
    const wyTop = Math.max(0, Math.floor(mpFaceTopNorm * h));
    const wyBot = Math.min(h - 1, Math.ceil((mpFaceTopNorm + (mpFaceBotNorm - mpFaceTopNorm) * 0.72) * h));
    const wxMin = Math.max(0, Math.floor(mpFaceMinXNorm * w));
    const wxMax = Math.min(w - 1, Math.ceil(mpFaceMaxXNorm * w));
    const maxSpanW = Math.max(12, Math.round((wxMax - wxMin + 1) * 1.05));

    const snapFace = new Float32Array(fused);
    const colOkAbove = new Uint8Array(w);
    const colOkBelow = new Uint8Array(w);
    for (let x = wxMin; x <= wxMax; x++) {
      let hasTop = false;
      for (let y = Math.max(0, wyTop - 4); y <= wyTop + 4 && y < h; y++) {
        if (faceProb[y * w + x] >= 0.34 || (hairProb && hairProb[y * w + x] >= 0.48)) {
          hasTop = true;
          break;
        }
      }
      colOkAbove[x] = hasTop ? 1 : 0;

      let hasBot = false;
      for (let y = Math.max(0, wyBot - 4); y <= Math.min(h - 1, wyBot + 6); y++) {
        if (faceProb[y * w + x] >= 0.34) {
          hasBot = true;
          break;
        }
      }
      colOkBelow[x] = hasBot ? 1 : 0;
    }

    for (let y = wyTop; y <= wyBot; y++) {
      const row = y * w;
      let leftFg = -1;
      let rightFg = -1;
      for (let x = wxMin; x <= wxMax; x++) {
        if (faceProb[row + x] >= 0.36) {
          if (leftFg === -1) leftFg = x;
          rightFg = x;
        }
      }
      if (leftFg !== -1 && rightFg > leftFg && rightFg - leftFg <= maxSpanW) {
        for (let x = leftFg + 1; x < rightFg; x++) {
          const i = row + x;
          if (fused[i] < 0.992 && colOkAbove[x] && colOkBelow[x] && faceEnclosedProb[i] >= 0.50) {
            fused[i] = 0.995;
          }
        }
      }
    }
  }

  // Local pinhole solidification strictly inside deep garment/face interior (never fills background pockets near ears)
  const probeDist = Math.max(3, Math.min(7, Math.round(Math.min(w, h) * 0.008)));
  const probeDist2 = Math.min(12, probeDist * 2);
  const snap = new Float32Array(fused);
  const probeStride = probeDist * w;
  const probeStride2 = probeDist2 * w;
  for (let y = probeDist; y < h; y++) {
    const row = y * w;
    const dnRow = Math.min(h - 1, y + probeDist) * w;
    const isBottomBand = y >= h - probeDist;
    const dnRow2 = Math.min(h - 1, y + probeDist2) * w;
    const isBottomBand2 = y >= h - probeDist2;
    for (let x = probeDist; x < w - probeDist; x++) {
      const i = row + x;
      const a = snap[i];
      if (a >= 0.96) continue;
      const isCloth = clothesProb ? clothesProb[i] >= 0.44 : false;
      const isEnc = faceEnclosedProb ? faceEnclosedProb[i] >= 0.55 : false;
      if (!isCloth && !isEnc) continue;
      if (hairProb && hairProb[i] >= 0.22) continue;

      const upOk = snap[i - probeStride] >= 0.84;
      const dnOk = isBottomBand
        ? (isCloth && snap[dnRow + x] >= 0.74)
        : snap[dnRow + x] >= 0.84;

      if (
        snap[i - probeDist] >= 0.84 &&
        snap[i + probeDist] >= 0.84 &&
        upOk &&
        dnOk
      ) {
        fused[i] = Math.max(a, 0.99);
      } else if (
        isCloth &&
        y >= probeDist2 &&
        x >= probeDist2 &&
        x < w - probeDist2 &&
        snap[i - probeDist2] >= 0.84 &&
        snap[i + probeDist2] >= 0.84 &&
        snap[i - probeStride2] >= 0.84 &&
        (isBottomBand2 ? snap[dnRow2 + x] >= 0.74 : snap[dnRow2 + x] >= 0.84)
      ) {
        fused[i] = Math.max(a, 0.99);
      }
    }
  }

  // Anatomical same-color shoulder contour completion & concave bite repair
  if (
    hasHuman &&
    hasFaceRegion &&
    hasRgba &&
    hasSideBg &&
    sameColorProb &&
    clothesProb &&
    bgProb &&
    humanProb &&
    Math.max(sideSameColorL, sideSameColorR) >= 0.24
  ) {
    const shTopY = Math.max(0, Math.floor((mpFaceBotNorm - (mpFaceBotNorm - mpFaceTopNorm) * 0.05) * h));
    const shH = h - shTopY;
    if (shH >= 12) {
      const cx = Math.max(2, Math.min(w - 3, Math.round(faceCenterX)));
      const maxReach = Math.min(w - 1, Math.round(maxTorsoHalfW * 1.05));
      const shMidY = shTopY + Math.round(shH * 0.34);
      const maxGapAllow = Math.max(4, Math.round(w * 0.022));

      const leftSpan = new Int32Array(h);
      const rightSpan = new Int32Array(h);
      for (let y = shTopY; y < h; y++) {
        const row = y * w;
        for (const dir of [-1, 1] as const) {
          let bestReach = 0;
          let gap = 0;
          const limit = dir === -1 ? Math.min(maxReach, cx) : Math.min(maxReach, w - 1 - cx);
          for (let step = 0; step <= limit; step++) {
            const x = cx + dir * step;
            const idx = row + x;
            const isHair = hairProb ? hairProb[idx] >= 0.42 : false;
            const isSolid = !isHair && (fused[idx] >= 0.52 || (clothesProb[idx] >= 0.38 && bgProb[idx] < 0.68));
            if (isSolid) {
              bestReach = step;
              gap = 0;
            } else {
              gap++;
              if (gap > maxGapAllow) break;
            }
          }
          if (dir === -1) leftSpan[y] = bestReach;
          else rightSpan[y] = bestReach;
        }
      }

      const maxChordDy = Math.max(4, Math.min(28, Math.round(shH * 0.16)));
      for (const dir of [-1, 1] as const) {
        const sideSim = dir === -1 ? sideSameColorL : sideSameColorR;
        if (sideSim < 0.24) continue;
        const spanArr = dir === -1 ? leftSpan : rightSpan;
        const otherArr = dir === -1 ? rightSpan : leftSpan;
        const sideBgR = dir === -1 ? sideBgR_L : sideBgR_R;
        const sideBgG = dir === -1 ? sideBgG_L : sideBgG_R;
        const sideBgB = dir === -1 ? sideBgB_L : sideBgB_R;

        // Robust median width of opposite shoulder in lower torso band
        const otherVals: number[] = [];
        for (let y = shMidY; y < h; y++) {
          if (otherArr[y] > 4) otherVals.push(otherArr[y]);
        }
        otherVals.sort((a, b) => a - b);
        const oppMedianW = otherVals.length >= 6 ? otherVals[otherVals.length >> 1] : 0;

        for (let y = shTopY + 1; y < h; y++) {
          const row = y * w;
          const currW = spanArr[y];
          let targetW = currW;

          // 1. Concave shoulder bite chord bridge across rows y-d .. y+d
          for (let d = 2; d <= maxChordDy; d++) {
            const yA = y - d;
            const yB = y + d;
            if (yA >= shTopY && yB < h) {
              const bridge = Math.min(spanArr[yA], spanArr[yB]);
              if (bridge > targetW) targetW = bridge;
            }
          }

          // 2. Lower torso monotonic non-collapse: prevent bottom sleeve from tapering inward on matching color
          if (y >= shMidY) {
            let maxAbove = currW;
            const lookBack = Math.min(y - shTopY, Math.max(8, Math.round(shH * 0.35)));
            for (let d = 1; d <= lookBack; d++) {
              if (spanArr[y - d] > maxAbove) maxAbove = spanArr[y - d];
            }
            if (maxAbove > targetW + 2) {
              targetW = Math.max(targetW, Math.round(maxAbove * 0.94));
            }
          }

          // 3. Bilateral width guard when matching background color chewed one shoulder narrower than the other
          if (y >= shMidY && oppMedianW > faceWidthPx * 0.45 && currW < otherArr[y] * 0.78) {
            const biCap = Math.round(otherArr[y] * 0.94);
            if (biCap > targetW) targetW = biCap;
          }

          if (targetW <= currW + 1) continue;

          const limit = dir === -1 ? Math.min(targetW, cx) : Math.min(targetW, w - 1 - cx);
          let consecBg = 0;
          let restoredEnd = currW;
          for (let step = currW; step <= limit; step++) {
            const x = cx + dir * step;
            const idx = row + x;
            if (hairProb && hairProb[idx] >= 0.36) break;
            if (othersProb && othersProb[idx] >= 0.46) break;

            const p = idx * 4;
            const dr = workPixels![p] - sideBgR;
            const dg = workPixels![p + 1] - sideBgG;
            const db = workPixels![p + 2] - sideBgB;
            const dSqBg = dr * dr + dg * dg + db * db;
            const hasHumanSupport =
              clothesProb[idx] >= 0.22 ||
              (bgProb[idx] < 0.50 && (humanProb[idx] >= 0.24 || (nearHumanProb ? nearHumanProb[idx] >= 0.38 : false)));
            const isSameColOrBody = dSqBg < 4800 || clothesProb[idx] >= 0.32;

            if (hasHumanSupport && isSameColOrBody && (clothesProb[idx] >= 0.24 || bgProb[idx] < 0.52)) {
              consecBg = 0;
              restoredEnd = step;
            } else {
              consecBg++;
              if (consecBg >= 2) break;
            }
          }

          if (restoredEnd > currW + 1) {
            for (let step = currW; step <= restoredEnd; step++) {
              const x = cx + dir * step;
              const idx = row + x;
              const edgeFade = step >= restoredEnd - 1 ? (step === restoredEnd ? 0.56 : 0.82) : 0.96;
              const lift = edgeFade * Math.max(0.75, sideSim);
              if (lift > fused[idx]) fused[idx] = lift;
              if (step < restoredEnd) {
                clothesProb[idx] = Math.max(clothesProb[idx], 0.76);
              }
            }
          }
        }
      }
    }
  }

  let faceProtectProb: Float32Array | null = null;
  if (hasHuman && (faceEnclosedProb || glassesTempleProb)) {
    faceProtectProb = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      const e = faceEnclosedProb ? faceEnclosedProb[i] : 0;
      let t = glassesTempleProb ? glassesTempleProb[i] : 0;
      if (t > 0 && hasRgba) {
        const px = i * 4;
        const maxC = Math.max(workPixels![px], workPixels![px + 1], workPixels![px + 2]);
        if (t < 0.26) {
          // Weak edge temple signal only protects darker frames; strong connected eyewear (`t >= 0.26`) protects darker frames
          t *= 1 - smoothRamp(maxC, 96, 136);
        } else if (maxC >= 136) {
          // Attenuate smeared 256x256 temple protection on bright exterior background halo pixels
          const pBgV = bgProb ? bgProb[i] : 0;
          const rV = rmbg ? rmbg[i] : 1;
          const mV = modnet ? modnet[i] : 1;
          const fgV = rmbg && modnet ? Math.min(rV, mV) : Math.max(rV, mV);
          const haloDrop =
            smoothRamp(maxC, 136, 198) *
            Math.max(smoothRamp(pBgV, 0.14, 0.36), 1 - smoothRamp(fgV, 0.48, 0.76));
          t *= 1 - haloDrop * 0.92;
        }
      }
      const encStrong = e >= 0.38 ? e : 0;
      faceProtectProb[i] = encStrong > t ? encStrong : t;
    }
  }

  // Seal protruding eyeglass lenses & thin frames in cross / side-looking poses strictly inside eye-band ROI
  if (hasHuman && hasFaceRegion && hasRgba && faceProb && faceEnclosedProb) {
    if (!faceProtectProb) faceProtectProb = new Float32Array(total);
    const faceWNorm = Math.max(0.10, mpFaceMaxXNorm - mpFaceMinXNorm);
    const faceHNorm = Math.max(0.10, mpFaceBotNorm - mpFaceTopNorm);
    const faceWpx = Math.max(8, Math.round(faceWNorm * w));
    const faceHpx = Math.max(8, Math.round(faceHNorm * h));
    const outPadPx = Math.max(4, Math.round(faceWpx * 0.28));

    const rxMin = Math.max(1, Math.floor(mpFaceMinXNorm * w) - outPadPx);
    const rxMax = Math.min(w - 2, Math.ceil(mpFaceMaxXNorm * w) + outPadPx);
    const ryTop = Math.max(1, Math.floor((mpFaceTopNorm + faceHNorm * 0.04) * h));
    const ryBot = Math.min(h - 2, Math.ceil((mpFaceTopNorm + faceHNorm * 0.62) * h));
    const rw = rxMax - rxMin + 1;
    const rh = ryBot - ryTop + 1;

    if (rw >= 8 && rh >= 6) {
      const rTotal = rw * rh;
      // Only run protruding eyewear BFS/seal if actual eyewear signal exists inside eye-band ROI
      let hasEyewearInRoi = false;
      for (let ly = 0; ly < rh && !hasEyewearInRoi; ly++) {
        const giRow = (ryTop + ly) * w + rxMin;
        for (let lx = 0; lx < rw; lx++) {
          const gi = giRow + lx;
          if (
            (othersProb && othersProb[gi] >= 0.14) ||
            (glassesTempleProb && glassesTempleProb[gi] >= 0.16)
          ) {
            hasEyewearInRoi = true;
            break;
          }
        }
      }

      if (hasEyewearInRoi) {
        // 0 = open, 1 = rim/temple candidate, 2 = solid faceSkin/enclosed anchor, 3 = hair (excluded)
        const roiMap = new Uint8Array(rTotal);
        const luma = new Float32Array(rTotal);
        for (let ly = 0; ly < rh; ly++) {
          const gy = ryTop + ly;
          const rowG = gy * w;
          const rowL = ly * rw;
          for (let lx = 0; lx < rw; lx++) {
            const gi = rowG + rxMin + lx;
            const p = gi * 4;
            luma[rowL + lx] = workPixels![p] * 0.299 + workPixels![p + 1] * 0.587 + workPixels![p + 2] * 0.114;
          }
        }

        // 8-neighbor BFS from glassesTemple/faceSkin along connected optical frame edges (capped to maxProtrudePx)
        const rimMask = new Uint8Array(rTotal);
        const rimStrongFg = new Uint8Array(rTotal);
        const bfsQueue = new Int32Array(rTotal);
        const bfsDist = new Uint16Array(rTotal).fill(0xffff);
        const maxProtrudeSteps = Math.max(5, Math.round(faceWpx * 0.28));
        let qHead = 0;
        let qTail = 0;

        for (let ly = 0; ly < rh; ly++) {
          const gy = ryTop + ly;
          const rowG = gy * w;
          const rowL = ly * rw;
          for (let lx = 0; lx < rw; lx++) {
            const gi = rowG + rxMin + lx;
            const li = rowL + lx;
            const pH = hairProb ? hairProb[gi] : 0;
            if (pH >= 0.30) {
              roiMap[li] = 3;
              continue;
            }
            const isFace = faceProb[gi] >= 0.34 || faceEnclosedProb[gi] >= 0.44;
            if (isFace) {
              roiMap[li] = 2;
              bfsDist[li] = 0;
              bfsQueue[qTail++] = li;
              continue;
            }
            const pT = glassesTempleProb ? glassesTempleProb[gi] : 0;
            const pO = othersProb ? othersProb[gi] : 0;
            const pBgSeed = bgProb ? bgProb[gi] : 0;
            const rVal = rmbg ? rmbg[gi] : 0;
            const mVal = modnet ? modnet[gi] : 0;
            const fgVal = rmbg && modnet ? Math.min(rVal, mVal) : Math.max(rVal, mVal);
            const isBrightExterior = luma[li] >= 145 && (pBgSeed >= 0.16 || fgVal < 0.50);
            if (pT >= 0.22 || pO >= 0.24 || rVal >= 0.46 || mVal >= 0.50) {
              if (!isBrightExterior) {
                roiMap[li] = 1;
                if (pT >= 0.20 || pO >= 0.20) {
                  rimStrongFg[li] = 1;
                }
                if (pT >= 0.22 || pO >= 0.22) {
                  rimMask[li] = 1;
                  bfsDist[li] = 1;
                  bfsQueue[qTail++] = li;
                }
              }
            }
          }
        }

        const dx8 = [-1, 1, 0, 0, -1, 1, -1, 1];
        const dy8 = [0, 0, -1, 1, -1, -1, 1, 1];
        while (qHead < qTail) {
          const curr = bfsQueue[qHead++];
          const dCurr = bfsDist[curr];
          if (dCurr >= maxProtrudeSteps) continue;
          const cy = (curr / rw) | 0;
          const cx = curr - cy * rw;
          for (let d = 0; d < 8; d++) {
            const nx = cx + dx8[d];
            const ny = cy + dy8[d];
            if (nx <= 0 || nx >= rw - 1 || ny <= 0 || ny >= rh - 1) continue;
            const ni = ny * rw + nx;
            if (roiMap[ni] === 3 || roiMap[ni] === 2 || rimMask[ni] === 1) continue;
            const gi = (ryTop + ny) * w + (rxMin + nx);
            const gx = Math.abs(luma[ni + 1] - luma[ni - 1]);
            const gy = Math.abs(luma[ni + rw] - luma[ni - rw]);
            const pO = othersProb ? othersProb[gi] : 0;
            const pT = glassesTempleProb ? glassesTempleProb[gi] : 0;
            const pBgN = bgProb ? bgProb[gi] : 0;
            const rVal = rmbg ? rmbg[gi] : 0;
            const mVal = modnet ? modnet[gi] : 0;
            const fgValN = rmbg && modnet ? Math.min(rVal, mVal) : Math.max(rVal, mVal);
            const isBrightBgLike = luma[ni] >= 145 && (pBgN >= 0.16 || fgValN < 0.48);
            const hasSegEvidence = !isBrightBgLike && (pO >= 0.16 || pT >= 0.14 || rVal >= 0.42 || mVal >= 0.48);
            // Bright ridge check: only count bright pixels (>= 208) when at least 2 orthogonal neighbors are noticeably darker (thin wire highlight, never white bg)
            let darkerNbrs = 0;
            if (luma[ni] >= 208) {
              const threshN = luma[ni] - 28;
              if (luma[ni - 1] < threshN) darkerNbrs++;
              if (luma[ni + 1] < threshN) darkerNbrs++;
              if (luma[ni - rw] < threshN) darkerNbrs++;
              if (luma[ni + rw] < threshN) darkerNbrs++;
            }
            const isBrightRidgeRim = luma[ni] >= 208 && darkerNbrs >= 2 && pBgN < 0.24 && (rVal >= 0.40 || mVal >= 0.44);
            const hasStrongOpticFrame = gx + gy >= 40 && (luma[ni] <= 112 || isBrightRidgeRim);
            if (roiMap[ni] === 1 || hasSegEvidence || hasStrongOpticFrame) {
              rimMask[ni] = 1;
              roiMap[ni] = 1;
              if (!isBrightBgLike && (pO >= 0.18 || pT >= 0.18)) {
                rimStrongFg[ni] = 1;
              }
              bfsDist[ni] = dCurr + 1;
              bfsQueue[qTail++] = ni;
            }
          }
        }

        // Pass 1: Detect 4-way enclosed protruding glass lens cavities (only when optical eyewear evidence exists; never fill ear-head gaps)
        const rimEyewear = new Uint8Array(rTotal);
        let hasAnyEyewearRim = false;
        for (let ly = 0; ly < rh; ly++) {
          const giRow = (ryTop + ly) * w + rxMin;
          const lRow = ly * rw;
          for (let lx = 0; lx < rw; lx++) {
            const gi = giRow + lx;
            const li = lRow + lx;
            const pO = othersProb ? othersProb[gi] : 0;
            const pT = glassesTempleProb ? glassesTempleProb[gi] : 0;
            if (rimMask[li] === 1 && (pO >= 0.12 || pT >= 0.16)) {
              rimEyewear[li] = 1;
              hasAnyEyewearRim = true;
            }
          }
        }

        const maxLensW = Math.max(6, Math.round(faceWpx * 0.30));
        const maxLensHalfH = Math.max(5, Math.round(faceHpx * 0.24));
        const maxLensFullH = Math.max(8, Math.round(faceHpx * 0.42));
        const enclosedLensRoi = new Uint8Array(rTotal);

        if (hasAnyEyewearRim) {
          for (let ly = 1; ly < rh - 1; ly++) {
            const rowL = ly * rw;
            for (let lx = 1; lx < rw - 1; lx++) {
              const li = rowL + lx;
              if (roiMap[li] === 3 || roiMap[li] === 2 || rimMask[li] === 1) continue;
              const gxAbs = rxMin + lx;
              const giSelf = (ryTop + ly) * w + gxAbs;
              const pO = othersProb ? othersProb[giSelf] : 0;
              const pT = glassesTempleProb ? glassesTempleProb[giSelf] : 0;
              if (humanProb && humanProb[giSelf] < 0.25 && pO < 0.10 && pT < 0.14 && (rmbg ? rmbg[giSelf] : 1) < 0.20 && (modnet ? modnet[giSelf] : 1) < 0.20) {
                continue;
              }
              const towardCenterStep = gxAbs <= faceCenterX ? 1 : -1;
              const awayCenterStep = -towardCenterStep;

              let hitIn = false;
              for (let s = 1; s <= maxLensW; s++) {
                const tx = lx + towardCenterStep * s;
                if (tx < 0 || tx >= rw) break;
                const st = roiMap[rowL + tx];
                if (st === 3) break;
                if (st === 2) {
                  hitIn = true;
                  break;
                }
              }
              if (!hitIn) continue;

              // Outer wall MUST be an eyewear/frame rim (never a faceSkin ear!)
              let hitOut = false;
              for (let s = 1; s <= maxLensW; s++) {
                const tx = lx + awayCenterStep * s;
                if (tx < 0 || tx >= rw) break;
                const st = roiMap[rowL + tx];
                if (st === 3 || st === 2) break;
                if (rimEyewear[rowL + tx] === 1 || rimMask[rowL + tx] === 1) {
                  hitOut = true;
                  break;
                }
              }
              if (!hitOut) continue;

              let upDist = -1;
              for (let s = 1; s <= maxLensHalfH; s++) {
                const ty = ly - s;
                if (ty < 0) break;
                const idxN = ty * rw + lx;
                const st = roiMap[idxN];
                if (st === 3) break;
                if (rimMask[idxN] === 1 || st === 2) {
                  upDist = s;
                  break;
                }
              }
              if (upDist === -1) continue;

              let dnDist = -1;
              for (let s = 1; s <= maxLensHalfH; s++) {
                const ty = ly + s;
                if (ty >= rh) break;
                const idxN = ty * rw + lx;
                const st = roiMap[idxN];
                if (st === 3) break;
                if (rimMask[idxN] === 1 || st === 2) {
                  dnDist = s;
                  break;
                }
              }
              if (dnDist === -1 || upDist + dnDist > maxLensFullH) continue;

              enclosedLensRoi[li] = 1;
              fused[giSelf] = Math.max(fused[giSelf], 0.996);
              faceEnclosedProb[giSelf] = Math.max(faceEnclosedProb[giSelf], 0.96);
              faceProtectProb[giSelf] = Math.max(faceProtectProb[giSelf], 0.97);
            }
          }
        }

        // Pass 2: Protect frame rims that have optical eyewear support OR directly bound an enclosed glass lens,
        // while leaving bright outer white-halo fringe pixels unsealed so edge refinement strips them cleanly
        for (let ly = 1; ly < rh - 1; ly++) {
          const gy = ryTop + ly;
          const rowG = gy * w;
          const rowL = ly * rw;
          for (let lx = 1; lx < rw - 1; lx++) {
            const li = rowL + lx;
            if (rimMask[li] !== 1) continue;
            const boundsLens =
              enclosedLensRoi[li - 1] === 1 ||
              enclosedLensRoi[li + 1] === 1 ||
              enclosedLensRoi[li - rw] === 1 ||
              enclosedLensRoi[li + rw] === 1;
            if (rimStrongFg[li] === 1 || boundsLens) {
              const gi = rowG + rxMin + lx;
              const touchesExterior =
                (roiMap[li - 1] === 0 && rimMask[li - 1] === 0 && enclosedLensRoi[li - 1] === 0) ||
                (roiMap[li + 1] === 0 && rimMask[li + 1] === 0 && enclosedLensRoi[li + 1] === 0) ||
                (roiMap[li - rw] === 0 && rimMask[li - rw] === 0 && enclosedLensRoi[li - rw] === 0) ||
                (roiMap[li + rw] === 0 && rimMask[li + rw] === 0 && enclosedLensRoi[li + rw] === 0);
              const minNbrLuma = Math.min(luma[li - 1], luma[li + 1], luma[li - rw], luma[li + rw]);
              const rV = rmbg ? rmbg[gi] : 1;
              const mV = modnet ? modnet[gi] : 1;
              const fgV = rmbg && modnet ? Math.min(rV, mV) : Math.max(rV, mV);
              const pBgRim = bgProb ? bgProb[gi] : 0;
              const isBrightOuterHalo =
                touchesExterior &&
                luma[li] >= 138 &&
                (luma[li] >= minNbrLuma + 34 || pBgRim >= 0.16 || fgV < 0.58);
              if (isBrightOuterHalo) {
                faceProtectProb[gi] = Math.min(faceProtectProb[gi], 0.15);
                continue;
              }
              const pT = glassesTempleProb ? glassesTempleProb[gi] : 0;
              const rimConf = boundsLens || pT >= 0.22 ? 0.95 : 0.88;
              fused[gi] = Math.max(fused[gi], 0.985);
              faceProtectProb[gi] = Math.max(faceProtectProb[gi], rimConf);
            }
          }
        }
      }
    }
  }

  return { alpha: fused, hairProb, bodyPartProb: clothesProb, humanProb, faceProtectProb, bgProb, faceProb, sameColorProb, hasHuman };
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
 * Post-guided-filter symmetric contour notch healing and edge-tangent non-hair anti-aliasing.
 * Repairs broken left/right shoulder bites (20-35 deg anatomical shoulder slopes, check patterns,
 * white-on-light edges) along horizontal, vertical, knight-slope, and 45-degree diagonals
 * without expanding convex boundaries or blurring fine hair strands.
 */
function healAndSmoothNonHairEdges(
  matte: Float32Array,
  hairProb: Float32Array | null,
  bodyPartProb: Float32Array | null,
  w: number,
  h: number
): Float32Array {
  if (w < 16 || h < 16) return matte;

  const s1 = 2;
  const s2 = Math.max(4, Math.min(8, Math.round(Math.min(w, h) * 0.011)));
  const hs = Math.max(2, s2 >> 1);
  const s1Stride = s1 * w;
  const s2Stride = s2 * w;
  const hsStride = hs * w;

  // Pass 1: Multi-angle chord bridging across 0, 26, 45, 90, 135, 154 deg shoulder slopes
  const healed = new Float32Array(matte);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const canV1 = y >= s1 && y < h - s1;
    const canHs = y >= hs && y < h - hs;
    const canV2 = y >= s2 && y < h - s2;
    const isBottomBand = y >= h - s2;

    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      const a = matte[i];
      if (a >= 0.93) continue;
      if (hairProb && hairProb[i] >= 0.18) continue;

      let bestBridge = a;
      const pB = bodyPartProb ? bodyPartProb[i] : 0;

      // Short chord (s1=2) for micro-notches along shoulders/clothing contours or deep solid pinholes (never bridge cheek-ear or under-ear concave pockets)
      if ((pB >= 0.36 && a >= 0.42) || a >= 0.80 || pB >= 0.50) {
        const xl = Math.max(0, x - s1);
        const xr = Math.min(w - 1, x + s1);
        const h1a = matte[row + xl];
        const h1b = matte[row + xr];
        if (h1a >= 0.82 && h1b >= 0.82) bestBridge = Math.max(bestBridge, Math.min(h1a, h1b) * 0.985);

        if (canV1) {
          const v1a = matte[i - s1Stride];
          const v1b = matte[i + s1Stride];
          const d1a = matte[(y - s1) * w + xl];
          const d1b = matte[(y + s1) * w + xr];
          const d2a = matte[(y - s1) * w + xr];
          const d2b = matte[(y + s1) * w + xl];
          if (v1a >= 0.82 && v1b >= 0.82) bestBridge = Math.max(bestBridge, Math.min(v1a, v1b) * 0.985);
          if (d1a >= 0.82 && d1b >= 0.82) bestBridge = Math.max(bestBridge, Math.min(d1a, d1b) * 0.985);
          if (d2a >= 0.82 && d2b >= 0.82) bestBridge = Math.max(bestBridge, Math.min(d2a, d2b) * 0.985);
        }

        // Shallow left (\) and right (/) shoulder slope chord (dx=±2, dy=±1 and dx=±3, dy=±1)
        if (y >= 1 && y < h - 1) {
          const ls1 = matte[(y - 1) * w + xl];
          const ls2 = matte[(y + 1) * w + xr];
          const rs1 = matte[(y - 1) * w + xr];
          const rs2 = matte[(y + 1) * w + xl];
          if (ls1 >= 0.82 && ls2 >= 0.82) bestBridge = Math.max(bestBridge, Math.min(ls1, ls2) * 0.985);
          if (rs1 >= 0.82 && rs2 >= 0.82) bestBridge = Math.max(bestBridge, Math.min(rs1, rs2) * 0.985);

          const xl3 = Math.max(0, x - 3);
          const xr3 = Math.min(w - 1, x + 3);
          const lsw1 = matte[(y - 1) * w + xl3];
          const lsw2 = matte[(y + 1) * w + xr3];
          const rsw1 = matte[(y - 1) * w + xr3];
          const rsw2 = matte[(y + 1) * w + xl3];
          if (lsw1 >= 0.84 && lsw2 >= 0.84) bestBridge = Math.max(bestBridge, Math.min(lsw1, lsw2) * 0.985);
          if (rsw1 >= 0.84 && rsw2 >= 0.84) bestBridge = Math.max(bestBridge, Math.min(rsw1, rsw2) * 0.985);
        }
      }

      // Wider-scale healing strictly inside shoulder/clothing core (never bridges under-ear or neck pockets)
      if (pB >= 0.50 && bestBridge < 0.95) {
        const thresh = pB >= 0.56 ? 0.68 : 0.78;
        const cap = pB >= 0.56 ? 0.99 : 0.95;
        const xl2 = Math.max(0, x - s2);
        const xr2 = Math.min(w - 1, x + s2);
        const h2a = matte[row + xl2];
        const h2b = matte[row + xr2];
        if (h2a >= thresh && h2b >= thresh && cap > bestBridge) {
          bestBridge = cap;
        } else if (canHs) {
          // 26 deg left & right shoulder slope tangent healing
          const lsa = matte[i - hsStride + (xl2 - x)];
          const lsb = matte[i + hsStride + (xr2 - x)];
          const rsa = matte[i - hsStride + (xr2 - x)];
          const rsb = matte[i + hsStride + (xl2 - x)];
          if ((lsa >= thresh && lsb >= thresh) || (rsa >= thresh && rsb >= thresh)) {
            if (cap > bestBridge) bestBridge = cap;
          } else if (canV2) {
            const v2a = matte[i - s2Stride];
            const v2b = matte[i + s2Stride];
            const e1a = matte[(y - s2) * w + xl2];
            const e1b = matte[(y + s2) * w + xr2];
            const e2a = matte[(y - s2) * w + xr2];
            const e2b = matte[(y + s2) * w + xl2];
            if (
              (v2a >= thresh && v2b >= thresh) ||
              (e1a >= thresh && e1b >= thresh) ||
              (e2a >= thresh && e2b >= thresh)
            ) {
              if (cap > bestBridge) bestBridge = cap;
            }
          }
        } else if (isBottomBand && pB >= 0.42) {
          const upA = y >= s2 ? matte[i - s2Stride] : 0;
          const dnEdge = matte[(h - 1) * w + x];
          if (upA >= thresh && dnEdge >= thresh && cap > bestBridge) {
            bestBridge = cap;
          }
        }
      }

      if (bestBridge > a) {
        healed[i] = bestBridge;
      }
    }
  }

  // Pass 2: Edge-tangent directional contour smoothing + natural sub-pixel anti-aliasing on non-hair rims
  let src = healed;
  let dst = new Float32Array(healed);

  for (let pass = 0; pass < 4; pass++) {
    if (pass > 0) {
      src = dst;
      dst = new Float32Array(src);
    }

    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        const mc = src[i];
        if (mc <= 0.015 || mc >= 0.985) continue;
        const pB = bodyPartProb !== null ? bodyPartProb[i] : 0;
        const isShoulder = pB >= 0.12;
        if (pass === 2 && !isShoulder) continue;

        const nonHair = hairProb ? 1 - smoothRamp(hairProb[i], 0.12, 0.36) : 1;
        if (nonHair <= 0.02) continue;

        const tl = src[i - w - 1], tc = src[i - w], tr = src[i - w + 1];
        const ml = src[i - 1], mr = src[i + 1];
        const bl = src[i + w - 1], bc = src[i + w], br = src[i + w + 1];

        let minN = mc, maxN = mc;
        if (tl < minN) minN = tl; else if (tl > maxN) maxN = tl;
        if (tc < minN) minN = tc; else if (tc > maxN) maxN = tc;
        if (tr < minN) minN = tr; else if (tr > maxN) maxN = tr;
        if (ml < minN) minN = ml; else if (ml > maxN) maxN = ml;
        if (mr < minN) minN = mr; else if (mr > maxN) maxN = mr;
        if (bl < minN) minN = bl; else if (bl > maxN) maxN = bl;
        if (bc < minN) minN = bc; else if (bc > maxN) maxN = bc;
        if (br < minN) minN = br; else if (br > maxN) maxN = br;

        const span = maxN - minN;
        if (span >= 0.05 && maxN >= 0.12 && minN <= 0.90) {
          const selfEdge = smoothRamp(mc, 0.015, 0.14) * (1 - smoothRamp(mc, 0.89, 0.985));
          const edgeMask =
            smoothRamp(span, 0.05, 0.30) *
            smoothRamp(maxN, 0.12, 0.42) *
            (1 - smoothRamp(minN, 0.58, 0.90)) *
            selfEdge;
          if (edgeMask > 0.01) {
            // Compute continuous local edge tangent (perpendicular to gradient) for crisp non-blurred curve AA
            const gx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
            const gy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
            const gMagSq = gx * gx + gy * gy;
            const isoSm = (tl + tr + bl + br + 2 * (tc + ml + mr + bc) + 4 * mc) * 0.0625;
            let tangentSm = isoSm;
            if (gMagSq > 0.0025) {
              const gMag = Math.sqrt(gMagSq);
              const tx = -gy / gMag;
              const ty = gx / gMag;
              const sx1 = x + tx, sy1 = y + ty;
              const sx2 = x - tx, sy2 = y - ty;
              const bx1 = sx1 | 0, by1 = sy1 | 0;
              const fx1 = sx1 - bx1, fy1 = sy1 - by1;
              const r1a = by1 * w + bx1, r1b = Math.min(h - 1, by1 + 1) * w + bx1;
              const nx1 = bx1 + 1 < w ? 1 : 0;
              const s1 =
                (src[r1a] * (1 - fx1) + src[r1a + nx1] * fx1) * (1 - fy1) +
                (src[r1b] * (1 - fx1) + src[r1b + nx1] * fx1) * fy1;
              const bx2 = sx2 | 0, by2 = sy2 | 0;
              const fx2 = sx2 - bx2, fy2 = sy2 - by2;
              const r2a = by2 * w + bx2, r2b = Math.min(h - 1, by2 + 1) * w + bx2;
              const nx2 = bx2 + 1 < w ? 1 : 0;
              const s2 =
                (src[r2a] * (1 - fx2) + src[r2a + nx2] * fx2) * (1 - fy2) +
                (src[r2b] * (1 - fx2) + src[r2b + nx2] * fx2) * fy2;
              tangentSm = 0.28 * s1 + 0.44 * mc + 0.28 * s2;
            }
            const isCheekRim = pB < 0.12 && pass < 3;
            const blended =
              pass === 3
                ? tangentSm * 0.88 + isoSm * 0.12
                : isCheekRim
                  ? tangentSm * 0.84 + isoSm * 0.16
                  : tangentSm * 0.72 + isoSm * 0.28;
            const wt = (pass === 3 ? 0.58 : isShoulder ? 0.74 : 0.64) * edgeMask * nonHair;
            dst[i] = blended * wt + mc * (1 - wt);
          }
        }
      }
    }
  }

  return dst;
}

/**
 * Aligns work-resolution boundary transition pixels strictly to the real RGB contour BEFORE
 * contour anti-aliasing and bicubic upscaling, clearing residual halos near ears, neck, hair, and edges smoothly
 * while strictly shielding both left & right shoulder/body rims from background-similarity bites.
 */
function snapWorkMatteToRgbBoundary(
  pixels: Uint8ClampedArray,
  matte: Float32Array,
  bodyPartProb: Float32Array | null,
  faceProtectProb: Float32Array | null,
  w: number,
  h: number,
  hairProb: Float32Array | null = null,
  bgProb: Float32Array | null = null,
  faceProb: Float32Array | null = null
): void {
  const total = w * h;
  if (w < 12 || h < 12 || pixels.length < total * 4) return;

  const state = new Uint8Array(total);
  const w3 = w * 3;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      const m = matte[idx];
      if (m <= 0.05) {
        state[idx] = 3; // Clear background anchor
      } else if (m >= 0.92) {
        const solidNbr =
          (x < 3 || matte[idx - 3] >= 0.85) &&
          (x >= w - 3 || matte[idx + 3] >= 0.85) &&
          (y < 3 || matte[idx - w3] >= 0.85) &&
          (y >= h - 3 || matte[idx + w3] >= 0.85);
        if (solidNbr) {
          state[idx] = 2; // Deep solid foreground anchor
        } else {
          const thinSolidNbr =
            (x < 1 || matte[idx - 1] >= 0.84) &&
            (x >= w - 1 || matte[idx + 1] >= 0.84) &&
            (y < 1 || matte[idx - w] >= 0.84) &&
            (y >= h - 1 || matte[idx + w] >= 0.84);
          if (thinSolidNbr) state[idx] = 4; // Thin solid feature (eyeglass rim, hair, ear tip)
        }
      }
    }
  }

  const dirX = [-1, 1, 0, 0, -1, 1, -1, 1];
  const dirY = [0, 0, -1, 1, -1, -1, 1, 1];
  const radii = [2, 4, 7, 11, 16, 24, 34, 46];
  const snapSrc = new Float32Array(matte);

  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      const m = snapSrc[idx];
      if (m <= 0.025) continue;

      const pFace = faceProtectProb ? faceProtectProb[idx] : 0;
      if (pFace >= 0.30) continue;
      const pBody = bodyPartProb ? bodyPartProb[idx] : 0;
      if (pBody >= 0.85 && m >= 0.90) continue;
      const pHair = hairProb ? hairProb[idx] : 0;
      const pBg = bgProb ? bgProb[idx] : 0;
      const inClearBgSlot = pBg >= 0.18 && pBody < 0.26 && pHair < 0.14 && (m < 0.84 || pBg >= 0.30);
      const hasTransNbr =
        snapSrc[idx - 1] < 0.78 ||
        snapSrc[idx + 1] < 0.78 ||
        snapSrc[idx - w] < 0.78 ||
        snapSrc[idx + w] < 0.78 ||
        (x >= 2 && snapSrc[idx - 2] < 0.70) ||
        (x < w - 2 && snapSrc[idx + 2] < 0.70) ||
        (y >= 2 && snapSrc[idx - w * 2] < 0.70) ||
        (y < h - 2 && snapSrc[idx + w * 2] < 0.70);
      const inClothRim = pBody >= 0.12 && pBody < 0.76 && hasTransNbr && state[idx] !== 2;

      if (!inClearBgSlot && !inClothRim && (m >= 0.93 || state[idx] === 2)) continue;

      // Fast skip: only inspect boundary transition pixels, cloth rims, or bgProb-flagged ear/neck pockets
      if (!inClearBgSlot && !inClothRim && !hasTransNbr && m >= 0.72) continue;

      let bgR = 0, bgG = 0, bgB = 0, bgW = 0, bgCnt = 0;
      let fgR = 0, fgG = 0, fgB = 0, fgW = 0, fgCnt = 0;
      let fbR = 0, fbG = 0, fbB = 0, fbW = 0, fbCnt = 0;
      let nearDeepFg = false;
      let minFgDistSq = Infinity;
      let minFbDistSq = Infinity;

      const p = idx * 4;
      const r = pixels[p];
      const g = pixels[p + 1];
      const b = pixels[p + 2];

      for (let ri = 0; ri < radii.length && (bgCnt < 4 || fgCnt < 5); ri++) {
        const rad = radii[ri];
        const distWt = 1 / rad;
        for (let di = 0; di < 8; di++) {
          const nx = x + dirX[di] * rad;
          const ny = y + dirY[di] * rad;
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const nIdx = ny * w + nx;
          const st = state[nIdx];
          if (st === 3 && bgCnt < 4) {
            const np = nIdx * 4;
            bgR += pixels[np] * distWt;
            bgG += pixels[np + 1] * distWt;
            bgB += pixels[np + 2] * distWt;
            bgW += distWt;
            bgCnt++;
          } else if (st === 2 && fgCnt < 5) {
            if (rad <= 4) nearDeepFg = true;
            const np = nIdx * 4;
            const nr = pixels[np], ng = pixels[np + 1], nb = pixels[np + 2];
            const dSq = (nr - r) * (nr - r) + (ng - g) * (ng - g) + (nb - b) * (nb - b);
            if (dSq < minFgDistSq) minFgDistSq = dSq;
            const wt = distWt / (1 + dSq / 900);
            fgR += nr * wt;
            fgG += ng * wt;
            fgB += nb * wt;
            fgW += wt;
            fgCnt++;
          } else if (st === 4 && rad <= 4 && fbCnt < 5) {
            const np = nIdx * 4;
            const nr = pixels[np], ng = pixels[np + 1], nb = pixels[np + 2];
            const dSq = (nr - r) * (nr - r) + (ng - g) * (ng - g) + (nb - b) * (nb - b);
            if (dSq < minFbDistSq) minFbDistSq = dSq;
            const wt = distWt / (1 + dSq / 900);
            fbR += nr * wt;
            fbG += ng * wt;
            fbB += nb * wt;
            fbW += wt;
            fbCnt++;
          }
        }
      }

      let useThinFb = fgW <= 0 && fbW > 0;
      if (!useThinFb && !nearDeepFg && fbW > 0 && fgW > 0) {
        const fgLuma = (fgR * 0.299 + fgG * 0.587 + fgB * 0.114) / fgW;
        const fbLuma = (fbR * 0.299 + fbG * 0.587 + fbB * 0.114) / fbW;
        if (fbLuma <= 115 && fgLuma - fbLuma >= 38) {
          useThinFb = true;
        }
      }
      if (useThinFb) {
        fgR = fbR; fgG = fbG; fgB = fbB; fgW = fbW;
        minFgDistSq = minFbDistSq;
      }
      if (bgW <= 0 || fgW <= 0) continue;
      bgR /= bgW; bgG /= bgW; bgB /= bgW;
      fgR /= fgW; fgG /= fgW; fgB /= fgW;

      const maxC = Math.max(r, g, b);
      const maxBg = Math.max(bgR, bgG, bgB);
      if (maxC <= 84 && m >= 0.34 && maxBg >= 88) continue;

      const dR = bgR - fgR;
      const dG = bgG - fgG;
      const dB = bgB - fgB;
      const dLenSq = dR * dR + dG * dG + dB * dB;
      const fgDistSq = (r - fgR) * (r - fgR) + (g - fgG) * (g - fgG) + (b - fgB) * (b - fgB);
      const bgDistSq = (r - bgR) * (r - bgR) + (g - bgG) * (g - bgG) + (b - bgB) * (b - bgB);

      const minSepSq = pBody >= 0.36 ? 460 : 260;
      const minFgSq = pBody >= 0.36 ? 400 : 280;
      if (dLenSq > minSepSq && fgDistSq > minFgSq) {
        const tLeak = ((r - fgR) * dR + (g - fgG) * dG + (b - fgB) * dB) / dLenSq;
        const projR = fgR + tLeak * dR;
        const projG = fgG + tLeak * dG;
        const projB = fgB + tLeak * dB;
        const orthoSq =
          (r - projR) * (r - projR) + (g - projG) * (g - projG) + (b - projB) * (b - projB);

        const bodyAtten = pBody >= 0.32 ? 1 - smoothRamp(pBody, 0.32, 0.58) : 1;
        const hairAtten = pHair >= 0.12 ? 1 - smoothRamp(pHair, 0.12, 0.30) : 1;
        const pFaceSkin = faceProb ? faceProb[idx] : 0;
        const wCheekSkin =
          smoothRamp(pFaceSkin, 0.22, 0.52) *
          (1 - smoothRamp(pBg, 0.26, 0.44)) *
          (1 - smoothRamp(pHair, 0.24, 0.44));
        const cheekAtten = 1 - wCheekSkin * 0.85;
        const isDarkThinFg = Math.max(fgR, fgG, fgB) <= 120 && maxBg >= 165;
        // Trim outer halo skirts, cheek-ear gaps & high-contrast outer shoulder wobbles while protecting cheek skin & same-color shoulders
        const isCheekProtected = wCheekSkin >= 0.25;
        const isClearBgGap =
          pBody < 0.28 &&
          (m < 0.86 || inClearBgSlot) &&
          tLeak > (isCheekProtected ? 0.86 : isDarkThinFg ? 0.70 : 0.76) &&
          orthoSq < Math.max(640, dLenSq * 0.28) &&
          bgDistSq < fgDistSq * (isCheekProtected ? 0.09 : isDarkThinFg ? 0.24 : 0.20) &&
          bgDistSq < minFgDistSq * (isCheekProtected ? 0.11 : isDarkThinFg ? 0.28 : 0.24);
        const isHighContrastShoulderWobble =
          pBody < 0.44 &&
          dLenSq > 4200 &&
          tLeak > 0.80 &&
          orthoSq < Math.max(480, dLenSq * 0.20) &&
          bgDistSq < minFgDistSq * 0.16 &&
          bgDistSq < fgDistSq * 0.14 &&
          (m < 0.86 || (dLenSq > 5400 && tLeak > 0.84 && bgDistSq < minFgDistSq * 0.10));
        if (isClearBgGap) {
          const gapConf = inClearBgSlot
            ? Math.max(1 - smoothRamp(m, 0.68, 0.86), smoothRamp(pBg, 0.18, 0.32))
            : 1 - smoothRamp(m, 0.68, 0.86);
          const pull =
            smoothRamp(tLeak, isDarkThinFg ? 0.70 : 0.76, isDarkThinFg ? 0.88 : 0.92) *
            gapConf *
            hairAtten *
            cheekAtten *
            (1 - smoothRamp(pBody, 0.16, 0.28));
          matte[idx] = m * (1 - pull);
        } else if (isHighContrastShoulderWobble) {
          const mFade = dLenSq > 1600 && tLeak > 0.82 ? 1 - smoothRamp(m, 0.95, 0.995) : 1 - smoothRamp(m, 0.74, 0.88);
          const pull =
            smoothRamp(tLeak, 0.78, 0.92) *
            smoothRamp(dLenSq, 900, 2400) *
            mFade *
            hairAtten *
            cheekAtten;
          matte[idx] = m * (1 - pull);
        } else if (m < 0.36 && tLeak > 0.78 && orthoSq < Math.max(600, dLenSq * 0.28) && bgDistSq < fgDistSq * 0.16) {
          const pull = smoothRamp(tLeak, 0.78, 0.92) * (1 - smoothRamp(m, 0.20, 0.36)) * bodyAtten * hairAtten * cheekAtten;
          matte[idx] = m * (1 - pull);
        } else if (m < 0.32 && bgDistSq < fgDistSq * 0.14 && tLeak > 0.74) {
          const ratio = bgDistSq / Math.max(1, fgDistSq);
          const pull = (1 - smoothRamp(ratio, 0.04, 0.14)) * (1 - smoothRamp(m, 0.16, 0.32)) * bodyAtten * hairAtten * cheekAtten;
          matte[idx] = m * (1 - pull);
        } else if (tLeak < 0.22 && orthoSq < Math.max(680, dLenSq * 0.32) && fgDistSq < bgDistSq * 0.34 && m >= (pHair >= 0.12 ? 0.18 : 0.30)) {
          const boost = (1 - smoothRamp(tLeak, 0.02, 0.22)) * smoothRamp(m, pHair >= 0.12 ? 0.18 : 0.30, 0.64);
          matte[idx] = m + (1 - m) * boost * 0.80;
        }
      }
    }
  }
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
  eps = 0.0045,
  bodyPartProb: Float32Array | null = null,
  faceProtectProb: Float32Array | null = null,
  bgProb: Float32Array | null = null,
  faceProb: Float32Array | null = null,
  sameColorProb: Float32Array | null = null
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
      if (raw <= 0.003) {
        guided[i] = 0;
      } else if (raw >= 0.992) {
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

        const wHair = hairProb !== null ? smoothRamp(hairProb[i], 0.08, 0.32) : 0;
        const pCloth = bodyPartProb !== null ? bodyPartProb[i] : 0;
        const pFaceProt = faceProtectProb !== null ? faceProtectProb[i] : 0;
        const pFaceRaw = faceProb !== null ? faceProb[i] : 0;
        const pBgRaw = bgProb !== null ? bgProb[i] : 0;
        const pSameColRaw = sameColorProb !== null ? sameColorProb[i] : 0;
        const bgDom = smoothRamp(pBgRaw - pCloth, 0.18, 0.38) * (1 - smoothRamp(pCloth, 0.32, 0.48));
        const pSameCol = pSameColRaw * (1 - smoothRamp(pBgRaw - pCloth * 0.45, 0.40, 0.64));
        const wClothDeep = smoothRamp(pCloth, 0.58, 0.86);
        const wClothRim = smoothRamp(pCloth, 0.24, 0.58) * (1 - bgDom);
        const wFaceProt = smoothRamp(pFaceProt, 0.16, 0.44);
        const wFaceRim = smoothRamp(pFaceRaw, 0.20, 0.50) * (1 - smoothRamp(pBgRaw, 0.24, 0.44)) * (1 - wHair);

        // Strong RGB edge snapping on non-clothing ear/head pockets; protect thin/sparse hair strands when
        // the guided filter tries to erase them against a bright wall showing through sparse hair.
        let guideWeight = 0.50;
        if (pCloth < 0.22 && pFaceProt < 0.20 && wFaceRim < 0.18 && wHair < 0.12 && raw < 0.60 && clampedQ < raw - 0.12) {
          guideWeight = 0.74;
        }
        guideWeight = guideWeight * (1 - wFaceRim * 0.65) + 0.32 * (wFaceRim * 0.65);
        guideWeight = guideWeight * (1 - wClothRim) + 0.36 * wClothRim;
        guideWeight = guideWeight * (1 - wClothDeep) + 0.20 * wClothDeep;
        if (pSameCol > 0.15 && pCloth >= 0.22) {
          guideWeight *= 1 - pSameCol * 0.55;
        }
        guideWeight = guideWeight * (1 - wFaceProt) + (pFaceProt >= 0.55 ? 0.04 : 0.14) * wFaceProt;
        const hairGuideWt = clampedQ < raw ? 0.22 : 0.68;
        guideWeight = guideWeight * (1 - wHair) + hairGuideWt * wHair;

        let out = clampedQ * guideWeight + raw * (1 - guideWeight);

        // Trim soft outer neural haze & ear-head gap bridges outside protected body/face/hair rims
        const bodyShield = Math.max(wClothDeep, wClothRim * 0.90, wFaceRim * 0.85, pSameCol * smoothRamp(pCloth, 0.22, 0.48));
        const protectionMask = (1 - bodyShield) * (1 - wFaceProt);
        if (protectionMask > 0.05 && raw < 0.54 && clampedQ < raw) {
          const dropMask =
            smoothRamp(raw - clampedQ, 0.04, 0.18) *
            (1 - smoothRamp(raw, 0.30, 0.54)) *
            protectionMask *
            (1 - wHair * 0.92);
          const haloSnapped = clampedQ * 0.90 + raw * 0.10;
          out = out * (1 - dropMask) + haloSnapped * dropMask;
        }

        // Preserve confident shoulder/collar/cheek/hair boundaries against low-contrast RGB illusions
        if (raw >= 0.24 && out < raw) {
          const edgeKeepStrength =
            Math.max(
              smoothRamp(raw, 0.36, 0.70) *
                Math.max(wClothRim, wFaceRim * 0.92, smoothRamp(raw, 0.66, 0.88) * smoothRamp(clampedQ, 0.24, 0.54)),
              wHair * smoothRamp(raw, 0.22, 0.54) * 0.90
            );
          const minBoundary = raw * (0.84 + 0.14 * smoothRamp(raw, 0.55, 0.90));
          out = out * (1 - edgeKeepStrength) + Math.max(out, minBoundary) * edgeKeepStrength;
        }

        // Smooth protection floors (subject-first priority along body/shoulders, cheek contours, hair & solid interior)
        const solidProtect = smoothRamp(raw, 0.68, 0.92) * (1 - wHair * 0.20);
        if (solidProtect > 0.01) {
          const keepRaw = raw * (0.94 + 0.06 * smoothRamp(raw, 0.78, 0.92));
          out = Math.max(out, keepRaw * solidProtect);
        }

        if (wFaceRim > 0.01 && raw >= 0.28) {
          const faceFloor = raw * (0.94 + 0.05 * wFaceRim);
          const faceStrength = wFaceRim * smoothRamp(raw, 0.28, 0.52);
          out = out * (1 - faceStrength) + Math.max(out, faceFloor) * faceStrength;
        }

        const rimMinRaw = pSameCol > 0.15 ? 0.18 : 0.24;
        if (wClothRim > 0.01 && raw >= rimMinRaw) {
          const rimFloor = raw * (0.95 + 0.05 * wClothRim);
          const rimStrength = wClothRim * smoothRamp(raw, rimMinRaw, 0.48);
          out = out * (1 - rimStrength) + Math.max(out, rimFloor) * rimStrength;
        }

        if (wClothDeep > 0.01 && raw >= 0.28) {
          const clothProtect = smoothRamp(pCloth, 0.58, 0.86) * 0.995;
          const deepStrength = wClothDeep * smoothRamp(raw, 0.28, 0.52);
          out = out * (1 - deepStrength) + Math.max(out, clothProtect) * deepStrength;
        }

        if (wFaceProt > 0.01) {
          const encFloor = pFaceProt >= 0.52 ? 0.996 : Math.max(raw * 0.97, pFaceProt * 0.99);
          out = Math.max(out, encFloor * wFaceProt);
        }

        const topBlend = smoothRamp(raw, 0.94, 0.992);
        guided[i] = out * (1 - topBlend) + topBlend;
      }
    }
  }

  snapWorkMatteToRgbBoundary(pixels, guided, bodyPartProb, faceProtectProb, w, h, hairProb, bgProb, faceProb);
  refineLowContrastShoulderContours(pixels, guided, hairProb, bodyPartProb, faceProtectProb, w, h, sameColorProb);
  rectifyShoulderLines(guided, hairProb, bodyPartProb, faceProtectProb, w, h);
  return healAndSmoothNonHairEdges(guided, hairProb, bodyPartProb, w, h);
}

/**
 * Straightens wavy or jittery non-hair shoulder edges via weighted local Huber linear line fitting
 * along the shoulder tangent, eliminating micro-bumps and neural ripple while preserving sharp corners and natural curves.
 */
function rectifyShoulderLines(
  matte: Float32Array,
  hairProb: Float32Array | null,
  bodyPartProb: Float32Array | null,
  faceProtectProb: Float32Array | null,
  w: number,
  h: number
): void {
  if (w < 24 || h < 24 || !bodyPartProb) return;

  const total = w * h;
  const src = new Float32Array(matte);
  const tmp = new Float32Array(total);
  const sm = new Float32Array(total);
  fastBoxFilter(src, w, h, 3, tmp, sm);

  const halfSpan = Math.max(11, Math.min(18, Math.round(Math.min(w, h) * 0.036)));
  const maxSamples = halfSpan * 2 + 1;
  const kArr = new Float32Array(maxSamples);
  const dArr = new Float32Array(maxSamples);
  const wArr = new Float32Array(maxSamples);

  const sampleSrc = (sx: number, sy: number): number => {
    const cx = sx < 0 ? 0 : sx > w - 1.001 ? w - 1.001 : sx;
    const cy = sy < 0 ? 0 : sy > h - 1.001 ? h - 1.001 : sy;
    const ix = cx | 0, iy = cy | 0;
    const fx = cx - ix, fy = cy - iy;
    const r0 = iy * w + ix;
    const r1 = r0 + w;
    return (
      (src[r0] * (1 - fx) + src[r0 + 1] * fx) * (1 - fy) +
      (src[r1] * (1 - fx) + src[r1 + 1] * fx) * fy
    );
  };

  for (let y = 3; y < h - 3; y++) {
    const row = y * w;
    for (let x = 3; x < w - 3; x++) {
      const i = row + x;
      const smVal = sm[i];
      if (smVal <= 0.015 || smVal >= 0.985) continue;

      const pH = hairProb ? hairProb[i] : 0;
      if (pH >= 0.14) continue;
      if (faceProtectProb && faceProtectProb[i] >= 0.20) continue;

      const nearCloth =
        bodyPartProb[i] >= 0.12 ||
        bodyPartProb[i - 3] >= 0.22 ||
        bodyPartProb[i + 3] >= 0.22 ||
        bodyPartProb[i - w * 3] >= 0.22 ||
        bodyPartProb[i + w * 3] >= 0.22;
      if (!nearCloth) continue;

      const gx =
        (sm[i - w + 1] + 2 * sm[i + 1] + sm[i + w + 1]) -
        (sm[i - w - 1] + 2 * sm[i - 1] + sm[i + w - 1]);
      const gy =
        (sm[i + w - 1] + 2 * sm[i + w] + sm[i + w + 1]) -
        (sm[i - w - 1] + 2 * sm[i - w] + sm[i - w + 1]);
      const gMag = Math.hypot(gx, gy);
      if (gMag < 0.03) continue;

      const nx = gx / gMag;
      const ny = gy / gMag;
      const tx = -ny;
      const ty = nx;

      // Probe 0.5 contour crossing along tangent on both -k and +k sides
      let nSamples = 0;
      const findCross = (cx: number, cy: number): number | null => {
        let prevD = -5.5;
        let prevV = sampleSrc(cx - 5.5 * nx, cy - 5.5 * ny);
        let bestD: number | null = null;
        let bestAbs = Infinity;
        for (let d = -5.0; d <= 5.5; d += 0.5) {
          const v = sampleSrc(cx + d * nx, cy + d * ny);
          if ((prevV < 0.5 && v >= 0.5) || (prevV >= 0.5 && v < 0.5)) {
            const frac = (0.5 - prevV) / (Math.abs(v - prevV) > 1e-4 ? v - prevV : 1);
            const cross = prevD + frac * 0.5;
            if (Math.abs(cross) < bestAbs) {
              bestAbs = Math.abs(cross);
              bestD = cross;
            }
          }
          prevD = d;
          prevV = v;
        }
        return bestD;
      };

      const c0 = findCross(x, y);
      if (c0 !== null) {
        kArr[nSamples] = 0;
        dArr[nSamples] = c0;
        wArr[nSamples] = 1;
        nSamples++;
      }

      for (const dir of [-1, 1]) {
        for (let step = 1; step <= halfSpan; step++) {
          const k = dir * step;
          const px = x + tx * k;
          const py = y + ty * k;
          const ix = Math.round(px);
          const iy = Math.round(py);
          if (ix < 1 || ix >= w - 1 || iy < 1 || iy >= h - 1) break;
          const pIdx = iy * w + ix;
          if (hairProb && hairProb[pIdx] >= 0.16) break;
          if (bodyPartProb[pIdx] < 0.06 && step > 3) break;
          const cross = findCross(px, py);
          if (cross === null) break;
          kArr[nSamples] = k;
          dArr[nSamples] = cross;
          wArr[nSamples] = Math.exp(-(k * k) / (2 * halfSpan * halfSpan * 0.55));
          nSamples++;
        }
      }

      if (nSamples < 8) continue;

      let kMin = Infinity, kMax = -Infinity;
      for (let s = 0; s < nSamples; s++) {
        if (kArr[s] < kMin) kMin = kArr[s];
        if (kArr[s] > kMax) kMax = kArr[s];
      }
      if (kMax - kMin < 9) continue;

      // 2-step IRLS Huber linear fit d(k) = intercept + slope * k
      let intercept = 0;
      let slope = 0;
      for (let iter = 0; iter < 2; iter++) {
        let sw = 0, sk = 0, sd = 0, skk = 0, skd = 0;
        for (let s = 0; s < nSamples; s++) {
          let wt = wArr[s];
          if (iter > 0) {
            const res = Math.abs(dArr[s] - (intercept + slope * kArr[s]));
            if (res > 0.70) wt *= 0.70 / res;
          }
          const ks = kArr[s], ds = dArr[s];
          sw += wt;
          sk += wt * ks;
          sd += wt * ds;
          skk += wt * ks * ks;
          skd += wt * ks * ds;
        }
        const denom = sw * skk - sk * sk;
        if (Math.abs(denom) < 1e-4) break;
        slope = (sw * skd - sk * sd) / denom;
        intercept = (sd - slope * sk) / sw;
      }

      // Check left-vs-right bilateral slope continuity so sharp neck/collar corners stay crisp
      let swL = 0, skL = 0, sdL = 0, skkL = 0, skdL = 0;
      let swR = 0, skR = 0, sdR = 0, skkR = 0, skdR = 0;
      let sumSqRes = 0;
      let wSum = 0;
      for (let s = 0; s < nSamples; s++) {
        const ks = kArr[s], ds = dArr[s], wt = wArr[s];
        const err = ds - (intercept + slope * ks);
        sumSqRes += err * err * wt;
        wSum += wt;
        if (ks <= 0) {
          swL += wt; skL += wt * ks; sdL += wt * ds; skkL += wt * ks * ks; skdL += wt * ks * ds;
        }
        if (ks >= 0) {
          swR += wt; skR += wt * ks; sdR += wt * ds; skkR += wt * ks * ks; skdR += wt * ks * ds;
        }
      }
      const rms = Math.sqrt(sumSqRes / Math.max(1e-4, wSum));
      if (rms > 1.85) continue;

      const dL = swL * skkL - skL * skL;
      const dR = swR * skkR - skR * skR;
      const slopeL = Math.abs(dL) > 1e-3 ? (swL * skdL - skL * sdL) / dL : slope;
      const slopeR = Math.abs(dR) > 1e-3 ? (swR * skdR - skR * sdR) / dR : slope;
      const slopeDiff = Math.abs(slopeL - slopeR);
      if (slopeDiff > 0.34) continue;

      const sdSigned = -intercept;
      if (Math.abs(sdSigned) > 4.2) continue;

      const lineTarget = smoothRamp(sdSigned, -0.88, 0.88);
      const straightness = 1 - smoothRamp(rms, 0.95, 1.85);
      const cornerGuard = 1 - smoothRamp(slopeDiff, 0.18, 0.34);
      const hairGuard = hairProb ? 1 - smoothRamp(pH, 0.06, 0.14) : 1;
      const blend = 0.94 * straightness * cornerGuard * hairGuard;
      const m = src[i];
      matte[i] = m * (1 - blend) + lineTarget * blend;
    }
  }
}

/**
 * Sharpens blurry, low-contrast clothing/kurti shoulder transitions (such as same-color kurti on matching background)
 * by localizing subtle RGB seam creases or edges along the boundary normal and tightening wide semi-transparent bands
 * into a clean ~2px solid-fabric edge while leaving hair wisps and high-contrast edges untouched.
 */
function refineLowContrastShoulderContours(
  pixels: Uint8ClampedArray,
  matte: Float32Array,
  hairProb: Float32Array | null,
  bodyPartProb: Float32Array | null,
  faceProtectProb: Float32Array | null,
  w: number,
  h: number,
  sameColorProb: Float32Array | null = null
): void {
  if (w < 20 || h < 20 || !bodyPartProb || pixels.length < w * h * 4) return;

  const src = new Float32Array(matte);
  const radii = 4;
  const searchLen = 4;
  const scores = new Float32Array(searchLen * 2 + 1);

  for (let y = radii; y < h - radii; y++) {
    const row = y * w;
    for (let x = radii; x < w - radii; x++) {
      const i = row + x;
      const m = src[i];
      if (m <= 0.025 || m >= 0.965) continue;

      const hairVal = hairProb ? hairProb[i] : 0;
      if (hairVal >= 0.18) continue;
      if (faceProtectProb && faceProtectProb[i] >= 0.24) continue;

      const pC = bodyPartProb[i];
      const nearCloth =
        pC >= 0.08 ||
        bodyPartProb[i - 3] >= 0.18 ||
        bodyPartProb[i + 3] >= 0.18 ||
        bodyPartProb[i - w * 3] >= 0.18 ||
        bodyPartProb[i + w * 3] >= 0.18;
      if (!nearCloth) continue;

      // Sobel gradient along matte boundary normal (gx, gy point toward increasing foreground matte)
      const tl = src[i - w - 1], tc = src[i - w], tr = src[i - w + 1];
      const ml = src[i - 1], mr = src[i + 1];
      const bl = src[i + w - 1], bc = src[i + w], br = src[i + w + 1];
      const gx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const gy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
      const gMag = Math.hypot(gx, gy);
      if (gMag < 0.025) continue;

      const edgeSharpness = gMag * 0.25;
      const blurWt = 1 - smoothRamp(edgeSharpness, 0.26, 0.56);
      if (blurWt <= 0.02) continue;

      const nx = gx / gMag;
      const ny = gy / gMag;

      // Measure subtle RGB edge / fold / crease scores along normal in [-4..+4]
      let bestK = 0;
      let bestScore = -1;
      let sumScore = 0;
      const centerIdx = searchLen;

      const sampleRgb = (sx: number, sy: number): [number, number, number] => {
        const cx = sx < 0 ? 0 : sx > w - 1.001 ? w - 1.001 : sx;
        const cy = sy < 0 ? 0 : sy > h - 1.001 ? h - 1.001 : sy;
        const ix = cx | 0, iy = cy | 0;
        const fx = cx - ix, fy = cy - iy;
        const p00 = (iy * w + ix) * 4;
        const p01 = p00 + 4;
        const p10 = p00 + w * 4;
        const p11 = p10 + 4;
        const w00 = (1 - fx) * (1 - fy), w01 = fx * (1 - fy), w10 = (1 - fx) * fy, w11 = fx * fy;
        return [
          pixels[p00] * w00 + pixels[p01] * w01 + pixels[p10] * w10 + pixels[p11] * w11,
          pixels[p00 + 1] * w00 + pixels[p01 + 1] * w01 + pixels[p10 + 1] * w10 + pixels[p11 + 1] * w11,
          pixels[p00 + 2] * w00 + pixels[p01 + 2] * w01 + pixels[p10 + 2] * w10 + pixels[p11 + 2] * w11,
        ];
      };

      for (let k = -searchLen; k <= searchLen; k++) {
        const cPrev = sampleRgb(x + nx * (k - 1), y + ny * (k - 1));
        const cCurr = sampleRgb(x + nx * k, y + ny * k);
        const cNext = sampleRgb(x + nx * (k + 1), y + ny * (k + 1));
        const cPrev2 = sampleRgb(x + nx * (k - 2), y + ny * (k - 2));
        const cNext2 = sampleRgb(x + nx * (k + 2), y + ny * (k + 2));
        const cPrev3 = sampleRgb(x + nx * (k - 3), y + ny * (k - 3));
        const cNext3 = sampleRgb(x + nx * (k + 3), y + ny * (k + 3));

        const stepDiff = Math.hypot(cNext[0] - cPrev[0], cNext[1] - cPrev[1], cNext[2] - cPrev[2]);
        const avgInR = (cNext[0] + cNext2[0] + cNext3[0]) / 3;
        const avgInG = (cNext[1] + cNext2[1] + cNext3[1]) / 3;
        const avgInB = (cNext[2] + cNext2[2] + cNext3[2]) / 3;
        const avgOutR = (cPrev[0] + cPrev2[0] + cPrev3[0]) / 3;
        const avgOutG = (cPrev[1] + cPrev2[1] + cPrev3[1]) / 3;
        const avgOutB = (cPrev[2] + cPrev2[2] + cPrev3[2]) / 3;
        const multiStepScore = Math.hypot(avgInR - avgOutR, avgInG - avgOutG, avgInB - avgOutB) * 1.45;
        const creaseDiff =
          Math.hypot(
            cCurr[0] - 0.5 * (cPrev[0] + cNext[0]),
            cCurr[1] - 0.5 * (cPrev[1] + cNext[1]),
            cCurr[2] - 0.5 * (cPrev[2] + cNext[2])
          ) * 1.65;
        const sc = Math.max(stepDiff, multiStepScore, creaseDiff);
        const idxS = k + centerIdx;
        scores[idxS] = sc;
        sumScore += sc;
        if (sc > bestScore) {
          bestScore = sc;
          bestK = k;
        }
      }

      const avgScore = sumScore / (searchLen * 2 + 1);
      const peakRatio = bestScore / Math.max(1.2, avgScore);
      const rgbPeakConf = smoothRamp(bestScore, 5.2, 16.5) * smoothRamp(peakRatio, 1.32, 2.08);
      // Guard against snapping inward onto an internal shirt fold/collar/lapel seam when outer pixels still belong to clothing
      const pSame = sameColorProb ? sameColorProb[i] : 0;
      const allowInwardSnap = !(bestK > 0 && (pC >= 0.48 || (pSame >= 0.22 && pC >= 0.30) || (pC >= 0.34 && bestScore < 28)));

      let targetM: number;
      if (rgbPeakConf > 0.10 && allowInwardSnap) {
        // Sub-pixel parabolic refinement around RGB seam/edge peak
        const bIdx = bestK + centerIdx;
        let subDelta = 0;
        if (bIdx > 0 && bIdx < searchLen * 2) {
          const sL = scores[bIdx - 1];
          const sC = scores[bIdx];
          const sR = scores[bIdx + 1];
          const denom = sL - 2 * sC + sR;
          if (denom < -0.5) {
            subDelta = Math.max(-0.5, Math.min(0.5, (0.5 * (sL - sR)) / denom));
          }
        }
        // Negative signed distance means currently outside the RGB edge; positive means inside
        const sdRgb = -(bestK + subDelta);
        const targetFromRgb = smoothRamp(sdRgb, -1.15, 1.15);
        const sharpSemantic = smoothRamp(m, 0.34, 0.66);
        targetM = targetFromRgb * rgbPeakConf + sharpSemantic * (1 - rgbPeakConf);
      } else {
        // True zero-contrast same-color region: preserve 256px MediaPipe shoulder taper and lift weak dips cleanly
        let anchorM = m;
        if (pC < 0.12 && m < 0.72) {
          const lowContrastGate = 1 - smoothRamp(bestScore, 5, 11);
          const overshootPull =
            (1 - smoothRamp(pC, 0.04, 0.12)) *
            (1 - smoothRamp(m, 0.60, 0.72)) *
            Math.max(0.50, lowContrastGate);
          const pullWt = overshootPull * 0.76;
          anchorM = m * (1 - pullWt) + pC * pullWt;
        } else if (pC >= 0.36 && m < 0.82) {
          const dipLift = smoothRamp(pC, 0.36, 0.64) * (1 - smoothRamp(m, 0.45, 0.82));
          anchorM = m + (Math.max(m, smoothRamp(pC, 0.30, 0.58) * 0.96) - m) * dipLift * 0.78;
        }
        targetM = smoothRamp(anchorM, 0.34, 0.64);
      }

      const hairGuard = hairProb ? 1 - smoothRamp(hairVal, 0.08, 0.18) : 1;
      const strength = blurWt * 0.88 * hairGuard;
      matte[i] = m * (1 - strength) + targetM * strength;
    }
  }
}

/**
 * Removes tiny disconnected background noise specks while preserving the complete full-body subject
 * (including narrow arms, hands, shoes, or human components overlapping the human silhouette box).
 */
export function removeTinyBackgroundSpecksFloat(
  matte: Float32Array,
  humanProb: Float32Array | null,
  w: number,
  h: number,
  isolateMainSubject: boolean,
  bodyPartProb: Float32Array | null = null
): void {
  const total = w * h;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const components: {
    pixels: Int32Array;
    size: number;
    humanHits: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  }[] = [];
  let maxSize = 0;

  for (let i = 0; i < total; i++) {
    if (matte[i] > 0.11 && visited[i] === 0) {
      let head = 0;
      let tail = 0;
      let humanHits = 0;
      let minX = w, maxX = -1, minY = h, maxY = -1;
      queue[tail++] = i;
      visited[i] = 1;

      while (head < tail) {
        const curr = queue[head++];
        if (
          (humanProb && humanProb[curr] >= 0.40) ||
          (bodyPartProb && bodyPartProb[curr] >= 0.36)
        ) {
          humanHits++;
        }
        const cy = (curr / w) | 0;
        const cx = curr - cy * w;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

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
      components.push({ pixels: queue.slice(0, tail), size: tail, humanHits, minX, maxX, minY, maxY });
    }
  }

  if (components.length <= 1 || maxSize === 0) return;

  let mainHuman: (typeof components)[0] | null = null;
  for (const comp of components) {
    if (
      comp.humanHits >= Math.max(20, comp.size * 0.25) &&
      (!mainHuman || comp.size > mainHuman.size)
    ) {
      mainHuman = comp;
    }
  }
  const maxHumanCompSize = mainHuman ? mainHuman.size : 0;
  const hasHumanScene = maxHumanCompSize >= Math.max(120, total * 0.015);
  const refSize = hasHumanScene ? maxHumanCompSize : maxSize;
  const minKeepSize = Math.max(48, Math.floor(refSize * (isolateMainSubject ? 0.008 : 0.004)));

  const hPad = Math.round(w * 0.04);
  const vPad = Math.round(h * 0.04);

  for (const comp of components) {
    const isTinySpeck = comp.size < minKeepSize;
    const overlapsBodyBox =
      mainHuman !== null &&
      comp.maxX >= mainHuman.minX - hPad &&
      comp.minX <= mainHuman.maxX + hPad &&
      comp.maxY >= mainHuman.minY - Math.round(vPad * 1.6) &&
      comp.minY <= mainHuman.maxY + vPad;
    const isProtectedBodyPart =
      overlapsBodyBox && comp.humanHits >= Math.max(6, comp.size * 0.12);

    const isNonHumanBackgroundObj =
      isolateMainSubject &&
      hasHumanScene &&
      humanProb !== null &&
      !isProtectedBodyPart &&
      comp.humanHits < Math.max(20, comp.size * 0.26);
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
 * Decontaminates edge/fringe pixels where physical alpha mixing baked background color into
 * hair, skin, ears, neck, or clothing. Zero-copy read safety guaranteed because cleanFg===2
 * strictly excludes any rim pixel that can be modified.
 * Strictly preserves subject alpha inside protected clothing/shoulder/body and face rims.
 */
export function decontaminateEdgeColors(
  pixels: Uint8ClampedArray,
  alphaBytes: Uint8ClampedArray,
  w: number,
  h: number,
  faceProtectProb: Float32Array | null = null,
  workW = w,
  workH = h,
  bodyPartProb: Float32Array | null = null
): void {
  const total = w * h;
  const srcPixels = new Uint8ClampedArray(pixels);
  const cleanFg = new Uint8Array(total);
  const w2 = w * 2;
  const w3 = w * 3;
  const hasFaceProt = faceProtectProb !== null && workW > 0 && workH > 0;
  const hasBodyProt = bodyPartProb !== null && workW > 0 && workH > 0;
  const protScaleX = workW / w;
  const protScaleY = workH / h;

  const mapWorkY = hasFaceProt || hasBodyProt ? new Int32Array(h) : null;
  const mapWorkX = hasFaceProt || hasBodyProt ? new Int32Array(w) : null;
  if (mapWorkY && mapWorkX) {
    for (let y = 0; y < h; y++) {
      mapWorkY[y] = Math.min(workH - 1, ((y + 0.5) * protScaleY) | 0) * workW;
    }
    for (let x = 0; x < w; x++) {
      mapWorkX[x] = Math.min(workW - 1, ((x + 0.5) * protScaleX) | 0);
    }
  }

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      const a = alphaBytes[idx];
      if (a <= 4) {
        cleanFg[idx] = 3; // Immutable pure background sample
      } else if (a >= 252) {
        const hasDeepSolidNeighborhood =
          (x < 3 || alphaBytes[idx - 3] >= 242) &&
          (x >= w - 3 || alphaBytes[idx + 3] >= 242) &&
          (y < 3 || alphaBytes[idx - w3] >= 242) &&
          (y >= h - 3 || alphaBytes[idx + w3] >= 242) &&
          (x < 2 || alphaBytes[idx - 2] >= 240) &&
          (x >= w - 2 || alphaBytes[idx + 2] >= 240) &&
          (y < 2 || alphaBytes[idx - w2] >= 240) &&
          (y >= h - 2 || alphaBytes[idx + w2] >= 240) &&
          (x === 0 || alphaBytes[idx - 1] >= 232) &&
          (x === w - 1 || alphaBytes[idx + 1] >= 232) &&
          (y === 0 || alphaBytes[idx - w] >= 232) &&
          (y === h - 1 || alphaBytes[idx + w] >= 232);
        cleanFg[idx] = hasDeepSolidNeighborhood ? 2 : 1;
      } else if (a >= 230) {
        cleanFg[idx] = 1;
      }
    }
  }

  const dirX = [-1, 1, 0, 0, -1, 1, -1, 1];
  const dirY = [0, 0, -1, 1, -1, -1, 1, 1];
  const fgRadiiDeep = [2, 3, 5, 8, 12];
  const fgRadiiFallback = [1, 2, 3, 4];
  const bgRadii = [2, 4, 7, 11, 16];
  const lutScale = (EXP_LUT_SIZE - 1) / EXP_MAX_DIST_SQ;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    const workRow = mapWorkY ? mapWorkY[y] : 0;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      if (cleanFg[idx] >= 2) continue;
      const a = alphaBytes[idx];
      if (a <= 3) continue;

      let rimDist = 0;
      if (a >= 246) {
        const nearTrans1 =
          (x > 0 && alphaBytes[idx - 1] < 240) ||
          (x < w - 1 && alphaBytes[idx + 1] < 240) ||
          (y > 0 && alphaBytes[idx - w] < 240) ||
          (y < h - 1 && alphaBytes[idx + w] < 240) ||
          (x > 0 && y > 0 && alphaBytes[idx - w - 1] < 236) ||
          (x < w - 1 && y > 0 && alphaBytes[idx - w + 1] < 236) ||
          (x > 0 && y < h - 1 && alphaBytes[idx + w - 1] < 236) ||
          (x < w - 1 && y < h - 1 && alphaBytes[idx + w + 1] < 236);
        if (nearTrans1) {
          rimDist = 1;
        } else {
          const nearTrans2 =
            (x > 1 && alphaBytes[idx - 2] < 238) ||
            (x < w - 2 && alphaBytes[idx + 2] < 238) ||
            (y > 1 && alphaBytes[idx - w2] < 238) ||
            (y < h - 2 && alphaBytes[idx + w2] < 238);
          rimDist = nearTrans2 ? 2 : 3;
        }
      }

      const p = idx * 4;
      const r = srcPixels[p];
      const g = srcPixels[p + 1];
      const b = srcPixels[p + 2];

      let bgSumR = 0, bgSumG = 0, bgSumB = 0, bgW = 0, bgCnt = 0;
      for (let ri = 0; ri < bgRadii.length && bgCnt < 4; ri++) {
        const rad = bgRadii[ri];
        const wt = 1 / rad;
        for (let di = 0; di < 8; di++) {
          const nx = x + dirX[di] * rad;
          const ny = y + dirY[di] * rad;
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const nIdx = ny * w + nx;
          if (cleanFg[nIdx] === 3) {
            const np = nIdx * 4;
            bgSumR += srcPixels[np] * wt;
            bgSumG += srcPixels[np + 1] * wt;
            bgSumB += srcPixels[np + 2] * wt;
            bgW += wt;
            bgCnt++;
          }
        }
      }

      const hasBg = bgW > 0;
      const bgR = hasBg ? bgSumR / bgW : 0;
      const bgG = hasBg ? bgSumG / bgW : 0;
      const bgB = hasBg ? bgSumB / bgW : 0;
      const pBgDistSq = hasBg ? (r - bgR) * (r - bgR) + (g - bgG) * (g - bgG) + (b - bgB) * (b - bgB) : 0;

      let fgSumR = 0, fgSumG = 0, fgSumB = 0, fgW = 0;
      let cohSumR = 0, cohSumG = 0, cohSumB = 0, cohW = 0;
      let fgSampleCount = 0;
      let nearDeepCnt = 0;

      for (let ri = 0; ri < fgRadiiDeep.length && (fgSampleCount < 5 || ri <= 1); ri++) {
        const rad = fgRadiiDeep[ri];
        for (let di = 0; di < 8; di++) {
          const nx = x + dirX[di] * rad;
          const ny = y + dirY[di] * rad;
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const nIdx = ny * w + nx;
          if (cleanFg[nIdx] === 2) {
            if (rad <= 3) nearDeepCnt++;
            const np = nIdx * 4;
            const nr = srcPixels[np], ng = srcPixels[np + 1], nb = srcPixels[np + 2];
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

      // On thin features (2-4px eyeglass rims, hair strands) or bright outer rim halos next to dark frames,
      // prefer immediate solid/near-solid rim neighbors (rad <= 2..3) so distant cheek skin doesn't mask white halos.
      let nearRimR = 0, nearRimG = 0, nearRimB = 0, nearRimW = 0;
      let nearRimMinRad = 99;
      if (nearDeepCnt === 0 || (hasBg && pBgDistSq < 12000)) {
        const maxRi = nearDeepCnt === 0 ? 3 : 2;
        for (let ri = 0; ri < maxRi && nearRimW === 0; ri++) {
          const rad = fgRadiiFallback[ri];
          for (let di = 0; di < 8; di++) {
            const nx = x + dirX[di] * rad;
            const ny = y + dirY[di] * rad;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
            const nIdx = ny * w + nx;
            if (cleanFg[nIdx] >= 1 && alphaBytes[nIdx] >= 240) {
              const np = nIdx * 4;
              const nr = srcPixels[np], ng = srcPixels[np + 1], nb = srcPixels[np + 2];
              const nBgSq = hasBg ? (nr - bgR) * (nr - bgR) + (ng - bgG) * (ng - bgG) + (nb - bgB) * (nb - bgB) : 2000;
              if (!hasBg || nBgSq > Math.max(900, pBgDistSq * 1.2)) {
                const distSq = (nr - r) * (nr - r) + (ng - g) * (ng - g) + (nb - b) * (nb - b);
                const wt = 1 / (rad * (1 + distSq / 1800));
                nearRimR += nr * wt;
                nearRimG += ng * wt;
                nearRimB += nb * wt;
                nearRimW += wt;
                if (rad < nearRimMinRad) nearRimMinRad = rad;
              }
            }
          }
        }
      }

      if (fgW === 0 && nearRimW === 0) {
        for (let ri = 0; ri < fgRadiiFallback.length && fgW === 0; ri++) {
          const rad = fgRadiiFallback[ri];
          for (let di = 0; di < 8; di++) {
            const nx = x + dirX[di] * rad;
            const ny = y + dirY[di] * rad;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
            const nIdx = ny * w + nx;
            if (cleanFg[nIdx] >= 1) {
              const np = nIdx * 4;
              const nr = srcPixels[np], ng = srcPixels[np + 1], nb = srcPixels[np + 2];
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

      let useNearRim = nearDeepCnt === 0 && nearRimW > 0;
      const useCohBase = cohW > 0.15;
      if (!useNearRim && nearRimW > 0 && nearRimMinRad <= 2 && (fgW > 0 || useCohBase)) {
        const baseR = useCohBase ? cohSumR / cohW : fgSumR / fgW;
        const baseG = useCohBase ? cohSumG / cohW : fgSumG / fgW;
        const baseB = useCohBase ? cohSumB / cohW : fgSumB / fgW;
        const nrR = nearRimR / nearRimW;
        const nrG = nearRimG / nearRimW;
        const nrB = nearRimB / nearRimW;
        const baseLuma = baseR * 0.299 + baseG * 0.587 + baseB * 0.114;
        const nrLuma = nrR * 0.299 + nrG * 0.587 + nrB * 0.114;
        if (baseLuma - nrLuma >= 42) {
          useNearRim = true;
        }
      }
      if (!useNearRim && fgW === 0 && cohW <= 0.15) continue;
      const useCoh = !useNearRim && useCohBase;
      const fgR = useNearRim ? nearRimR / nearRimW : useCoh ? cohSumR / cohW : fgSumR / fgW;
      const fgG = useNearRim ? nearRimG / nearRimW : useCoh ? cohSumG / cohW : fgSumG / fgW;
      const fgB = useNearRim ? nearRimB / nearRimW : useCoh ? cohSumB / cohW : fgSumB / fgW;
      const fgDistSq = (r - fgR) * (r - fgR) + (g - fgG) * (g - fgG) + (b - fgB) * (b - fgB);
      if (!hasBg && !useCoh && !useNearRim && fgDistSq > 4225) continue;
      const aNorm = a / 255;

      const workIdx = mapWorkX ? workRow + mapWorkX[x] : 0;
      const pProt = hasFaceProt ? faceProtectProb![workIdx] : 0;
      const isDarkPixel = Math.max(r, g, b) <= 104;
      // Preserve enclosed eyeglass lenses & dark frames, but still clean bright background spill on outer rim boundaries
      if (pProt >= 0.50 && (isDarkPixel || (a >= 248 && rimDist >= 3))) continue;

      if (hasBg) {
        const dR = bgR - fgR;
        const dG = bgG - fgG;
        const dB = bgB - fgB;
        const dLenSq = dR * dR + dG * dG + dB * dB;

        if (dLenSq > 260) {
          const tLeak = ((r - fgR) * dR + (g - fgG) * dG + (b - fgB) * dB) / dLenSq;
          const projR = fgR + tLeak * dR;
          const projG = fgG + tLeak * dG;
          const projB = fgB + tLeak * dB;
          const orthoSq =
            (r - projR) * (r - projR) + (g - projG) * (g - projG) + (b - projB) * (b - projB);

          if (tLeak > 0.02 && orthoSq < Math.max(1250, dLenSq * 0.45)) {
            const isProtectedEyewear = pProt >= 0.36 && isDarkPixel && a >= 64;

            if (a < 246) {
              const clampedLeak = isProtectedEyewear
                ? Math.min(0.40, Math.max(0, tLeak * 0.45))
                : Math.min(0.99, Math.max(0, tLeak));
              let vr = r - clampedLeak * dR;
              let vg = g - clampedLeak * dG;
              let vb = b - clampedLeak * dB;
              vr = vr < 0 ? 0 : vr > 255 ? 255 : vr;
              vg = vg < 0 ? 0 : vg > 255 ? 255 : vg;
              vb = vb < 0 ? 0 : vb > 255 ? 255 : vb;
              const fgStability =
                !isProtectedEyewear && aNorm < 0.82 ? (1 - aNorm * 1.05) * 0.82 : 0;
              const invS = 1 - fgStability;
              const outR = vr * invS + fgR * fgStability + 0.5;
              const outG = vg * invS + fgG * fgStability + 0.5;
              const outB = vb * invS + fgB * fgStability + 0.5;
              pixels[p] = outR < 0 ? 0 : outR > 255 ? 255 : outR | 0;
              pixels[p + 1] = outG < 0 ? 0 : outG > 255 ? 255 : outG | 0;
              pixels[p + 2] = outB < 0 ? 0 : outB > 255 ? 255 : outB | 0;
              continue;
            } else if (!isProtectedEyewear && fgDistSq > 48 && tLeak > 0.06 && orthoSq < Math.max(950, dLenSq * 0.36)) {
              const spillWeight = rimDist === 1 ? 0.96 : rimDist === 2 ? 0.86 : 0.62;
              const removeAmt = Math.min(0.98, tLeak) * spillWeight;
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

      if ((a < 246 || rimDist <= 2) && fgDistSq > 196 && hasBg) {
        const bgDistSq = (r - bgR) * (r - bgR) + (g - bgG) * (g - bgG) + (b - bgB) * (b - bgB);
        const isProtectedEyewear = pProt >= 0.36 && Math.max(r, g, b) <= 104 && a >= 64;
        if (!isProtectedEyewear && bgDistSq < fgDistSq * 1.15) {
          const baseBlend = a < 232 ? (1 - aNorm * 0.78) * 0.92 : rimDist === 1 ? 0.76 : 0.54;
          const blend = Math.min(0.95, baseBlend);
          const invB = 1 - blend;
          const outR = r * invB + fgR * blend + 0.5;
          const outG = g * invB + fgG * blend + 0.5;
          const outB = b * invB + fgB * blend + 0.5;
          pixels[p] = outR < 0 ? 0 : outR > 255 ? 255 : outR | 0;
          pixels[p + 1] = outG < 0 ? 0 : outG > 255 ? 255 : outG | 0;
          pixels[p + 2] = outB < 0 ? 0 : outB > 255 ? 255 : outB | 0;
        }
      }
    }
  }
}

/**
 * Full-res Catmull-Rom bicubic upscale + gentle LUT contrast curve to Uint8ClampedArray alpha bytes.
 */
function transferMatteToAlphaBytes(
  src: Float32Array,
  mw: number,
  mh: number,
  w: number,
  h: number,
  lowCut: number,
  highCut: number,
  hairProb: Float32Array | null = null
): Uint8ClampedArray {
  const total = w * h;
  const alphaBytes = new Uint8ClampedArray(total);
  const hairLut = new Uint8ClampedArray(1025);
  const solidEdgeLut = new Uint8ClampedArray(1025);

  const invHairRange = 1 / Math.max(0.01, highCut - lowCut);
  const solidLow = Math.max(0.115, lowCut + 0.032);
  const solidHigh = Math.max(solidLow + 0.22, Math.min(highCut, 0.84));
  const invSolidRange = 1 / (solidHigh - solidLow);

  for (let k = 0; k <= 1024; k++) {
    const a = k / 1024;
    if (a <= lowCut) {
      hairLut[k] = 0;
    } else if (a >= highCut) {
      hairLut[k] = 255;
    } else {
      const t = (a - lowCut) * invHairRange;
      const smooth = t * t * (3 - 2 * t);
      hairLut[k] = Math.round((t * 0.80 + smooth * 0.20) * 255);
    }

    if (a <= solidLow) {
      solidEdgeLut[k] = 0;
    } else if (a >= solidHigh) {
      solidEdgeLut[k] = 255;
    } else {
      const t = (a - solidLow) * invSolidRange;
      const smooth = t * t * (3 - 2 * t);
      solidEdgeLut[k] = Math.round((t * 0.42 + smooth * 0.58) * 255);
    }
  }

  const fullResMatte = mw === w && mh === h ? src : bicubicUpscaleMatte(src, mw, mh, w, h);

  if (!hairProb) {
    for (let i = 0; i < total; i++) {
      const a = fullResMatte[i];
      const idx = a <= 0 ? 0 : a >= 1 ? 1024 : (a * 1024 + 0.5) | 0;
      alphaBytes[i] = solidEdgeLut[idx];
    }
    return alphaBytes;
  }

  const scaleX = mw / w;
  const scaleY = mh / h;
  const mapX = new Int32Array(w);
  for (let x = 0; x < w; x++) {
    mapX[x] = Math.min(mw - 1, ((x + 0.5) * scaleX) | 0);
  }

  for (let y = 0; y < h; y++) {
    const row = y * w;
    const hRow = Math.min(mh - 1, ((y + 0.5) * scaleY) | 0) * mw;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      const a = fullResMatte[i];
      if (a <= lowCut) {
        alphaBytes[i] = 0;
      } else if (a >= highCut) {
        alphaBytes[i] = 255;
      } else {
        const wHair = smoothRamp(hairProb[hRow + mapX[x]], 0.08, 0.30);
        // Gently preserve mid/low alpha wispy sparse hair strands without shifting plain background pixels
        const boostedA =
          wHair > 0.01 && a > lowCut + 0.04
            ? Math.min(highCut, a + wHair * Math.pow(a, 0.72) * (1 - a) * 0.36)
            : a;
        const idx = Math.min(1024, (boostedA * 1024 + 0.5) | 0);
        if (wHair <= 0.01) {
          alphaBytes[i] = solidEdgeLut[idx];
        } else if (wHair >= 0.99) {
          alphaBytes[i] = hairLut[idx];
        } else {
          alphaBytes[i] = Math.round(
            solidEdgeLut[idx] * (1 - wHair) + hairLut[idx] * wHair
          );
        }
      }
    }
  }

  return alphaBytes;
}

/**
 * Aligns full-resolution non-hair boundary transition pixels (alpha in 6..248) cleanly to
 * the exact sub-pixel RGB contour between local solid foreground and clear background, removing
 * soft neural halo skirts while locking true subject edges solid.
 */
function refineFullResBoundaryEdge(
  fullPixels: Uint8ClampedArray,
  alphaBytes: Uint8ClampedArray,
  hairProb: Float32Array | null,
  faceProtectProb: Float32Array | null,
  bodyPartProb: Float32Array | null,
  workW: number,
  workH: number,
  w: number,
  h: number,
  bgProb: Float32Array | null = null,
  faceProb: Float32Array | null = null
): void {
  const total = w * h;
  if (w < 16 || h < 16 || fullPixels.length < total * 4) return;

  const anchor = new Uint8Array(total);
  const w2 = w * 2;
  const w6 = w * 6;
  const scaleX = workW / w;
  const scaleY = workH / h;
  const mapX = new Int32Array(w);
  const mapY = new Int32Array(h);
  for (let x = 0; x < w; x++) mapX[x] = Math.min(workW - 1, ((x + 0.5) * scaleX) | 0);
  for (let y = 0; y < h; y++) mapY[y] = Math.min(workH - 1, ((y + 0.5) * scaleY) | 0) * workW;

  const dirX = [-1, 1, 0, 0, -1, 1, -1, 1];
  const dirY = [0, 0, -1, 1, -1, -1, 1, 1];
  const radii = [2, 5, 9, 15, 22, 32, 44];
  const out = new Uint8ClampedArray(alphaBytes);

  for (let pass = 0; pass < 2; pass++) {
    anchor.fill(0);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        const a = alphaBytes[i];
        if (a <= 5) {
          anchor[i] = 3;
        } else if (a >= 248) {
          const deepSolid =
            (x < 6 || alphaBytes[i - 6] >= 242) &&
            (x >= w - 6 || alphaBytes[i + 6] >= 242) &&
            (y < 6 || alphaBytes[i - w6] >= 242) &&
            (y >= h - 6 || alphaBytes[i + w6] >= 242);
          if (deepSolid) {
            anchor[i] = 2;
          } else {
            const nearSolid =
              (x < 2 || alphaBytes[i - 2] >= 230) &&
              (x >= w - 2 || alphaBytes[i + 2] >= 230) &&
              (y < 2 || alphaBytes[i - w2] >= 230) &&
              (y >= h - 2 || alphaBytes[i + w2] >= 230);
            if (nearSolid) anchor[i] = 4;
          }
        }
      }
    }

    out.set(alphaBytes);
    let changed = 0;

    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      const workRow = mapY[y];
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        const a = alphaBytes[i];
        if (a <= 5) continue;

        const workIdx = workRow + mapX[x];
        if (faceProtectProb && faceProtectProb[workIdx] >= 0.40) continue;
        const pBody = bodyPartProb ? bodyPartProb[workIdx] : 0;
        const pHair = hairProb ? hairProb[workIdx] : 0;
        const pBg = bgProb ? bgProb[workIdx] : 0;
        const pFaceSkin = faceProb ? faceProb[workIdx] : 0;
        const wCheekSkin =
          smoothRamp(pFaceSkin, 0.22, 0.52) *
          (1 - smoothRamp(pBg, 0.26, 0.44)) *
          (1 - smoothRamp(pHair, 0.24, 0.44));
        if (pass === 1 && wCheekSkin >= 0.25) continue;
        const inClearBgPocket = pBg >= 0.18 && pBody < 0.26 && pHair < 0.14 && (a < 228 || pBg >= 0.30);
        if (!inClearBgPocket && (a >= 238 || pHair >= 0.14)) continue;
        if (pHair >= 0.24) continue;

        const p = i * 4;
        const r = fullPixels[p];
        const g = fullPixels[p + 1];
        const b = fullPixels[p + 2];

        let bgR = 0, bgG = 0, bgB = 0, bgW = 0, bgCnt = 0;
        let fgR = 0, fgG = 0, fgB = 0, fgW = 0, fgCnt = 0;
        let fbR = 0, fbG = 0, fbB = 0, fbW = 0, fbCnt = 0;
        let nearDeepFg = false;
        let minFgDistSq = Infinity;
        let minFbDistSq = Infinity;
        for (let ri = 0; ri < radii.length && (bgCnt < 4 || fgCnt < 4); ri++) {
          const rad = radii[ri];
          const distWt = 1 / rad;
          for (let di = 0; di < 8; di++) {
            const nx = x + dirX[di] * rad;
            const ny = y + dirY[di] * rad;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
            const nIdx = ny * w + nx;
            const st = anchor[nIdx];
            if (st === 3 && bgCnt < 4) {
              const np = nIdx * 4;
              bgR += fullPixels[np] * distWt;
              bgG += fullPixels[np + 1] * distWt;
              bgB += fullPixels[np + 2] * distWt;
              bgW += distWt;
              bgCnt++;
            } else if (st === 2 && fgCnt < 4) {
              if (rad <= 5) nearDeepFg = true;
              const np = nIdx * 4;
              const nr = fullPixels[np], ng = fullPixels[np + 1], nb = fullPixels[np + 2];
              const dSq = (nr - r) * (nr - r) + (ng - g) * (ng - g) + (nb - b) * (nb - b);
              if (dSq < minFgDistSq) minFgDistSq = dSq;
              const wt = distWt / (1 + dSq / 800);
              fgR += nr * wt;
              fgG += ng * wt;
              fgB += nb * wt;
              fgW += wt;
              fgCnt++;
            } else if (st === 4 && rad <= 5 && fbCnt < 4) {
              const np = nIdx * 4;
              const nr = fullPixels[np], ng = fullPixels[np + 1], nb = fullPixels[np + 2];
              const dSq = (nr - r) * (nr - r) + (ng - g) * (ng - g) + (nb - b) * (nb - b);
              if (dSq < minFbDistSq) minFbDistSq = dSq;
              const wt = distWt / (1 + dSq / 800);
              fbR += nr * wt;
              fbG += ng * wt;
              fbB += nb * wt;
              fbW += wt;
              fbCnt++;
            }
          }
        }

        let useThinFb = fgW <= 0 && fbW > 0;
        if (!useThinFb && !nearDeepFg && fbW > 0 && fgW > 0) {
          const fgLuma = (fgR * 0.299 + fgG * 0.587 + fgB * 0.114) / fgW;
          const fbLuma = (fbR * 0.299 + fbG * 0.587 + fbB * 0.114) / fbW;
          if (fbLuma <= 115 && fgLuma - fbLuma >= 38) {
            useThinFb = true;
          }
        }
        if (useThinFb) {
          fgR = fbR; fgG = fbG; fgB = fbB; fgW = fbW;
          minFgDistSq = minFbDistSq;
        }
        if (bgW <= 0 || fgW <= 0) continue;
        bgR /= bgW; bgG /= bgW; bgB /= bgW;
        fgR /= fgW; fgG /= fgW; fgB /= fgW;

        const dR = bgR - fgR;
        const dG = bgG - fgG;
        const dB = bgB - fgB;
        const dLenSq = dR * dR + dG * dG + dB * dB;
        if (dLenSq < 320) continue;

        const fgDistSq = (r - fgR) * (r - fgR) + (g - fgG) * (g - fgG) + (b - fgB) * (b - fgB);
        const bgDistSq = (r - bgR) * (r - bgR) + (g - bgG) * (g - bgG) + (b - bgB) * (b - bgB);
        const tLeak = ((r - fgR) * dR + (g - fgG) * dG + (b - fgB) * dB) / dLenSq;
        const projR = fgR + tLeak * dR;
        const projG = fgG + tLeak * dG;
        const projB = fgB + tLeak * dB;
        const orthoSq =
          (r - projR) * (r - projR) + (g - projG) * (g - projG) + (b - projB) * (b - projB);
        if (orthoSq > Math.max(760, dLenSq * 0.34)) continue;

        const maxC = Math.max(r, g, b);
        const maxBg = Math.max(bgR, bgG, bgB);
        const isDarkDetail = maxC <= 76 && maxBg >= 92 && a >= 96;
        const isDarkThinFg = Math.max(fgR, fgG, fgB) <= 120 && maxBg >= 165;

        // Clear empty background skirts, cheek-ear gaps, under-ear pockets, thin-rim white halos & high-contrast outer shoulder wobbles
        const isCheekProtected = wCheekSkin >= 0.25;
        const isGapHalo =
          pBody < 0.28 &&
          (a < 236 || inClearBgPocket) &&
          tLeak > (isCheekProtected ? 0.86 : isDarkThinFg ? 0.68 : 0.76) &&
          bgDistSq < fgDistSq * (isCheekProtected ? 0.09 : isDarkThinFg ? 0.26 : 0.20) &&
          bgDistSq < minFgDistSq * (isCheekProtected ? 0.11 : isDarkThinFg ? 0.30 : 0.24) &&
          fgDistSq > 360;
        const isHighContrastShoulderHalo =
          pBody < 0.44 && a < 220 && dLenSq > 4200 && tLeak > 0.80 && bgDistSq < minFgDistSq * 0.16 && bgDistSq < fgDistSq * 0.14 && fgDistSq > 480;
        const isShoulderHalo =
          isHighContrastShoulderHalo ||
          (a < 185 && pBody < 0.38 && dLenSq > 2400 && tLeak > 0.82 && bgDistSq < fgDistSq * 0.16 && fgDistSq > 420);
        if (!isDarkDetail && (isGapHalo || isShoulderHalo)) {
          const hairDropAtten = pHair >= 0.12 ? 1 - smoothRamp(pHair, 0.12, 0.26) : 1;
          const drop = (isGapHalo
            ? smoothRamp(tLeak, isDarkThinFg ? 0.68 : 0.76, isDarkThinFg ? 0.86 : 0.92)
            : smoothRamp(tLeak, 0.80, 0.94)) * hairDropAtten * (1 - wCheekSkin * 0.85);
          const nextA = Math.round(a * (1 - drop));
          if (nextA !== a) { out[i] = nextA; changed++; }
        } else if (tLeak < 0.28 && fgDistSq < bgDistSq * 0.36 && bgDistSq > 240 && a >= 44) {
          const lift = (1 - smoothRamp(tLeak, 0.04, 0.28)) * smoothRamp(a, 44, 155);
          const nextA = Math.round(a + (255 - a) * lift);
          if (nextA !== a) { out[i] = nextA; changed++; }
        }
      }
    }

    alphaBytes.set(out);
    if (changed === 0) break;
  }
}

/**
 * Runs scale-adaptive continuous vector-tangent contour anti-aliasing passes directly at full output
 * resolution (w x h) on non-hair boundaries to produce clean, smooth, stair-step-free subject edges.
 */
function smoothFullResContourAlpha(
  alphaBytes: Uint8ClampedArray,
  hairProb: Float32Array | null,
  workW: number,
  workH: number,
  w: number,
  h: number
): void {
  if (w < 8 || h < 8) return;
  const total = w * h;
  const buf = new Uint8ClampedArray(alphaBytes);
  const scaleX = workW / w;
  const scaleY = workH / h;

  const mapY = new Int32Array(h);
  const mapX = new Int32Array(w);
  for (let y = 0; y < h; y++) {
    mapY[y] = Math.min(workH - 1, ((y + 0.5) * scaleY) | 0) * workW;
  }
  for (let x = 0; x < w; x++) {
    mapX[x] = Math.min(workW - 1, ((x + 0.5) * scaleX) | 0);
  }

  const upScale = Math.max(w / Math.max(1, workW), h / Math.max(1, workH));
  const passes = upScale >= 2.2 ? 3 : 2;
  const useWideTangent = upScale >= 1.4;

  for (let pass = 0; pass < passes; pass++) {
    const src = pass % 2 === 0 ? alphaBytes : buf;
    const dst = pass % 2 === 0 ? buf : alphaBytes;
    dst.set(src);

    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      const hairRow = mapY[y];
      const canWideY = useWideTangent && y >= 2 && y < h - 2;
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        const mc = src[i];
        const tc = src[i - w], ml = src[i - 1], mr = src[i + 1], bc = src[i + w];

        const isHardSeam =
          (mc <= 6 && (tc >= 140 || bc >= 140 || ml >= 140 || mr >= 140)) ||
          (mc >= 254 && (tc <= 115 || bc <= 115 || ml <= 115 || mr <= 115));

        // Fast skip: >94% of solid/empty pixels never need anti-aliasing
        if ((mc <= 6 || mc >= 254) && !isHardSeam) continue;

        const hairVal = hairProb ? hairProb[hairRow + mapX[x]] : 0;
        const nonHair = 1 - smoothRamp(hairVal, 0.12, 0.36);
        if (nonHair <= 0.02) continue;

        const tl = src[i - w - 1], tr = src[i - w + 1];
        const bl = src[i + w - 1], br = src[i + w + 1];

        let minN = mc, maxN = mc;
        if (tl < minN) minN = tl; else if (tl > maxN) maxN = tl;
        if (tc < minN) minN = tc; else if (tc > maxN) maxN = tc;
        if (tr < minN) minN = tr; else if (tr > maxN) maxN = tr;
        if (ml < minN) minN = ml; else if (ml > maxN) maxN = ml;
        if (mr < minN) minN = mr; else if (mr > maxN) maxN = mr;
        if (bl < minN) minN = bl; else if (bl > maxN) maxN = bl;
        if (bc < minN) minN = bc; else if (bc > maxN) maxN = bc;
        if (br < minN) minN = br; else if (br > maxN) maxN = br;

        const span = maxN - minN;
        if (span >= 10 && maxN >= 24 && minN <= 238) {
          const gx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
          const gy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
          const gMagSq = gx * gx + gy * gy;
          const isSlopedSeam = isHardSeam && Math.abs(gx) > 20 && Math.abs(gy) > 20 && gMagSq > 1200;
          const selfEdge = isSlopedSeam
            ? 0.85
            : smoothRamp(mc, 6, 20) * (1 - smoothRamp(mc, 240, 254));
          const edgeBand =
            smoothRamp(span, 10, 82) *
            smoothRamp(maxN, 24, 118) *
            (1 - smoothRamp(minN, 154, 238)) *
            selfEdge *
            nonHair;
          if (edgeBand > 0.01) {
            const isoSm = (tl + tr + bl + br + 2 * (tc + ml + mr + bc) + 4 * mc) * 0.0625;
            let tangSm = isoSm;
            if (gMagSq > 1200) {
              const gMag = Math.sqrt(gMagSq);
              const tx = -gy / gMag;
              const ty = gx / gMag;
              const sampleBilinear = (sx: number, sy: number) => {
                const cx = sx < 0 ? 0 : sx > w - 1.001 ? w - 1.001 : sx;
                const cy = sy < 0 ? 0 : sy > h - 1.001 ? h - 1.001 : sy;
                const ix = cx | 0, iy = cy | 0;
                const fx = cx - ix, fy = cy - iy;
                const rA = iy * w + ix, rB = (iy + 1) * w + ix;
                return (
                  (src[rA] * (1 - fx) + src[rA + 1] * fx) * (1 - fy) +
                  (src[rB] * (1 - fx) + src[rB + 1] * fx) * fy
                );
              };
              const p1 = sampleBilinear(x + tx, y + ty);
              const n1 = sampleBilinear(x - tx, y - ty);
              if (canWideY && x >= 2 && x < w - 2) {
                const p2 = sampleBilinear(x + 2 * tx, y + 2 * ty);
                const n2 = sampleBilinear(x - 2 * tx, y - 2 * ty);
                tangSm = 0.14 * n2 + 0.24 * n1 + 0.24 * mc + 0.24 * p1 + 0.14 * p2;
              } else {
                tangSm = 0.28 * n1 + 0.44 * mc + 0.28 * p1;
              }
            }
            const blended = isSlopedSeam ? tangSm : tangSm * 0.88 + isoSm * 0.12;
            const wt = (isSlopedSeam ? 0.62 : 0.72) * edgeBand;
            dst[i] = Math.round(blended * wt + mc * (1 - wt));
          }
        }
      }
    }
  }
  if (passes % 2 === 1) {
    alphaBytes.set(buf);
  }

  for (let i = 0; i < total; i++) {
    const a = alphaBytes[i];
    if (a <= 4) {
      alphaBytes[i] = 0;
    } else if (a <= 14 && hairProb) {
      const y = (i / w) | 0;
      const x = i - y * w;
      if (hairProb[mapY[y] + mapX[x]] < 0.14) {
        alphaBytes[i] = 0;
      }
    } else if (a <= 12 && !hairProb) {
      alphaBytes[i] = 0;
    }
  }
}

/**
 * Runs complete fusion, guided matting, notch healing, speck removal, full-res anti-aliasing, and edge decontamination.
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

  const { alpha: fusedWork, hairProb, bodyPartProb, humanProb, faceProtectProb, bgProb, faceProb, sameColorProb } = fuseSegmentationSignals(
    rmbgWork,
    modnetWork,
    mpRes,
    workW,
    workH,
    objectStrictness,
    severTouchingObjects,
    workPixels
  );

  const guidedRadius = Math.max(2, Math.min(4, Math.round(Math.max(workW, workH) / 220)));
  const refinedWork = applyFastRgbBoundaryGuidedFilter(
    workPixels,
    fusedWork,
    hairProb,
    workW,
    workH,
    guidedRadius,
    0.00055,
    bodyPartProb,
    faceProtectProb ?? null,
    bgProb ?? null,
    faceProb ?? null,
    sameColorProb ?? null
  );

  if (removeBackgroundNoise) {
    removeTinyBackgroundSpecksFloat(
      refinedWork,
      humanProb,
      workW,
      workH,
      isolateMainSubject,
      bodyPartProb
    );
  }

  const strictNorm = Math.max(0, Math.min(100, objectStrictness)) / 100;
  const lowCut = 0.048 + strictNorm * 0.042;
  const highCut = 0.955;
  const alphaBytes = transferMatteToAlphaBytes(
    refinedWork,
    workW,
    workH,
    w,
    h,
    lowCut,
    highCut,
    hairProb
  );

  refineFullResBoundaryEdge(
    fullPixels,
    alphaBytes,
    hairProb,
    faceProtectProb ?? null,
    bodyPartProb,
    workW,
    workH,
    w,
    h,
    bgProb ?? null,
    faceProb ?? null
  );

  smoothFullResContourAlpha(alphaBytes, hairProb, workW, workH, w, h);

  if (decontaminateHalos) {
    decontaminateEdgeColors(
      fullPixels,
      alphaBytes,
      w,
      h,
      faceProtectProb ?? null,
      workW,
      workH,
      bodyPartProb ?? null
    );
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
