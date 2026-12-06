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
  let hasHuman = false;
  let mpFaceTopNorm = 0;
  let mpFaceBotNorm = 0;
  let mpFaceMinXNorm = 0;
  let mpFaceMaxXNorm = 1;
  let hasFaceRegion = false;

  let bodyEnvLow: Float32Array | null = null;
  let bodyEnvProb: Float32Array | null = null;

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
      const templeBandTop = Math.max(0, faceTopY + Math.round(faceH * 0.14));
      const templeBandBot = Math.min(mh - 1, faceTopY + Math.round(faceH * 0.56));
      const belowLimitY = Math.min(mh - 1, faceBotY + Math.round(faceH * 0.16));

      // Anchor ONLY on skin (never hair) so side-hair never bridges background pockets around the ears
      const headAnchor = new Uint8Array(mpTotal);
      for (let i = 0; i < mpTotal; i++) {
        if (mpRaw.faceSkin[i] >= 0.28 || mpRaw.bodySkin[i] >= 0.34) {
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

      // Interpolate ONLY rows occluded by dark sunglasses (missing or narrowed < 72% median width)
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
        const scanL = Math.max(faceMinX, sMin - templeOutPad);
        const scanR = Math.min(faceMaxX, sMax + templeOutPad);

        for (let x = scanL; x <= scanR; x++) {
          const i = row + x;
          const isHorizFaceEnclosed = validRowBridge && x > useLeft && x < useRight;
          const isVertFaceEnclosed =
            x >= faceMinX &&
            x <= faceMaxX &&
            y >= colTopAnchor[x] &&
            y <= colBotAnchor[x];

          if (isHorizFaceEnclosed && isVertFaceEnclosed) {
            faceEnclosedLow[i] = 1;
          } else if (y >= templeBandTop && y <= templeBandBot) {
            // Narrow eyeglass temple arm ONLY when MediaPipe `others` strongly flags glasses between eye corner & ear
            const distOutsideFace = x < sMin ? sMin - x : x > sMax ? x - sMax : 0;
            if (distOutsideFace > 0 && distOutsideFace <= templeOutPad) {
              const othersVal = mpRaw.others[i];
              if (othersVal >= 0.14) {
                glassesTempleLow[i] = Math.max(
                  glassesTempleLow[i],
                  smoothRamp(othersVal, 0.12, 0.34)
                );
              }
            }
          }
        }
      }
    }

    for (let i = 0; i < mpTotal; i++) {
      // Combine clothes + bodySkin strongly (0.94) so bare/shadowed shoulders, arms & legs stay solid
      const cloth = Math.min(1, mpRaw.clothes[i] + mpRaw.bodySkin[i] * 0.94);
      const enclosed = faceEnclosedLow[i];
      const temple = glassesTempleLow[i];

      let face = Math.min(1, mpRaw.faceSkin[i] + mpRaw.bodySkin[i] * 0.35);
      if (enclosed > 0) {
        face = Math.max(face, 0.92 * enclosed);
      }

      const coreHuman = Math.min(1, mpRaw.hair[i] + cloth + mpRaw.faceSkin[i]);
      // Outside the face/temple glasses zone, mpRaw.others only penalizes pixels that also have non-trivial mpBg
      // so foreground faces/hair/accessories where MP outputs `others` with near-zero `bg` are never erased.
      const othersPenalty =
        enclosed > 0
          ? 0
          : mpRaw.others[i] * 0.85 * (1 - temple) * smoothRamp(mpRaw.bg[i], 0.14, 0.42);
      const glassesSupport =
        enclosed > 0
          ? 0.96 * enclosed
          : temple > 0
            ? Math.min(1, mpRaw.others[i] * temple * 0.95)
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

        const inTorsoCorridor =
          inTorsoY && Math.abs(x - faceCenterX) <= maxTorsoHalfW;
        const wTorsoRmbg =
          inTorsoCorridor && r >= 0.64 && pOth < 0.44
            ? smoothRamp(r, 0.64, 0.86) * (1 - smoothRamp(pOth, 0.28, 0.48))
            : 0;

        // Require strong dual-model agreement on bare pockets while prioritizing full subject shoulders/body
        const agreeFg = smoothRamp(lowM, 0.50, 0.80);
        const rStrong = Math.max(
          smoothRamp(r, 0.52, 0.78) * smoothRamp(m, 0.16, 0.38),
          wTorsoRmbg
        );
        const mStrong =
          smoothRamp(m, 0.54, 0.80) *
          smoothRamp(r, 0.20, 0.42) *
          Math.max(smoothRamp(pF, 0.36, 0.68), smoothRamp(pC, 0.26, 0.54));

        const contourAgree =
          r * 0.62 + lowM * 0.38 + Math.max(0, m - r) * 0.24 * smoothRamp(r, 0.42, 0.76);
        const singleRVal = r * 0.86 + highM * 0.14;
        const singleMVal = m * 0.78 + highM * 0.22;

        // On outer ear/neck halo pocket, anchor on lowM + sharp RMBG; protect soft light wisps inside nearH
        const tightBlend = r < m ? lowM * 0.58 + r * 0.42 : lowM * 0.44 + avgM * 0.56;
        const wClothProtect = Math.max(
          smoothRamp(pC, 0.18, 0.46),
          smoothRamp(pCEnv, 0.24, 0.58) * 0.85,
          wTorsoRmbg
        );
        const hazeKeep = smoothRamp(tightBlend, hazeFloor * 0.72, hazeFloor * 1.45);
        const envKeep = Math.max(hazeKeep, wClothProtect * 0.85);
        const contourLow = tightBlend * (0.34 + 0.66 * envKeep);

        let generalVal = contourLow * (1 - agreeFg) + contourAgree * agreeFg;
        if (rStrong > 0) generalVal = generalVal * (1 - rStrong) + Math.max(generalVal, singleRVal) * rStrong;
        if (mStrong > 0) generalVal = generalVal * (1 - mStrong) + Math.max(generalVal, singleMVal) * mStrong;

        const wHair = smoothRamp(pH, 0.16, 0.44);
        const wCloth = smoothRamp(pC, 0.18, 0.48);
        const wFaceEnc = smoothRamp(pFaceEnc, 0.24, 0.52);
        const wTemple = smoothRamp(pTemple, 0.18, 0.44);
        const wHumanCore = Math.max(
          smoothRamp(pTot, 0.18, 0.44),
          smoothRamp(pF, 0.18, 0.44),
          wHair,
          wCloth,
          wClothProtect,
          wFaceEnc,
          wTemple
        );

        // Hair: trust high-res RMBG + dual consensus on outer wisps so fine strands stay & halos vanish
        const hairCoreAgree = smoothRamp(lowM, 0.44, 0.72);
        const hairOuter = lowM * 0.44 + r * 0.56;
        const hairCore = r * 0.65 + lowM * 0.35 + Math.max(0, m - r) * 0.22 * smoothRamp(r, 0.42, 0.76);
        const hairVal = hairOuter * (1 - hairCoreAgree) + hairCore * hairCoreAgree;
        let val = generalVal * (1 - wHair) + hairVal * wHair;

        // Priority #1 Both-Side Shoulder & Body Edge Preservation: blend sharp RMBG + MODNet shoulder smoothly
        const shoulderVal = Math.max(
          r * 0.66 + lowM * 0.34 + Math.max(0, m - r) * 0.30 * smoothRamp(r, 0.38, 0.74),
          avgM * smoothRamp(pC, 0.34, 0.68)
        );
        val = val * (1 - wCloth) + Math.max(val, shoulderVal) * wCloth;
        if (wTorsoRmbg > 0.01) {
          val = Math.max(val, r * wTorsoRmbg);
          if (wTorsoRmbg > 0.05) {
            clothesProb[i] = Math.max(clothesProb[i], wTorsoRmbg * 0.90);
          }
        }

        // Smooth touching background suppression outside protected human + shoulder envelope
        const wBgZone = 1 - wHumanCore;
        if (wBgZone > 0.005) {
          const seamAgree = smoothRamp(lowM, 0.70, 0.88);
          const nearEnv = severTouchingObjects ? smoothRamp(nearH, 0.06, 0.56) : 1;
          const suppressedFar = lowM * (strictNorm >= 0.65 ? 0 : 0.08);
          const suppressedNear = lowM * (0.22 + 0.26 * smoothRamp(lowM, 0.38, 0.64));
          const bgTarget = (suppressedFar * (1 - nearEnv) + suppressedNear * nearEnv) * (1 - seamAgree) + lowM * seamAgree;
          val = val * (1 - wBgZone) + bgTarget * wBgZone;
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

      // Smooth outer temple eyeglass rim support (preserves crisp dark frame without jagged jump)
      if (wTemple > 0.005) {
        let templeTarget = highM;
        if (hasRgba && templeTarget >= 0.03 && pTemple >= 0.34) {
          const px = i * 4;
          const pr = workPixels![px];
          const pg = workPixels![px + 1];
          const pb = workPixels![px + 2];
          const maxC = Math.max(pr, pg, pb);
          const minC = Math.min(pr, pg, pb);
          if (maxC <= 96 && maxC - minC <= 48) {
            const darkWt = smoothRamp(pTemple, 0.34, 0.54) * (1 - smoothRamp(maxC, 76, 100));
            templeTarget = Math.max(templeTarget, 0.97 * darkWt);
          }
        }
        val = val * (1 - wTemple) + Math.max(val, templeTarget) * wTemple;
      }

      // Enclosed face & glasses lenses/frames interior
      if (wFaceEnc > 0.005) {
        const encTarget = Math.max(highM, smoothRamp(pFaceEnc, 0.32, 0.64) * 0.995);
        val = val * (1 - wFaceEnc) + encTarget * wFaceEnc;
      }

      // Independent smooth C1 semantic floors (deep interior only — never pushes outer boundary into background):
      // 1. Hair interior only
      if (pH >= 0.68 && ((r >= 0.34 && m >= 0.24) || r >= 0.50)) {
        const hairTarget = smoothRamp(pH, 0.66, 0.92) * (pH >= 0.88 ? 0.96 : 0.88);
        if (hairTarget > val) val = hairTarget;
      }

      // 2. Clothing & shoulders deep interior protection (pC >= 0.68 avoids 256x256 MP edge bleed on collars/shoulders)
      if (pC >= 0.68 && (r >= 0.16 || m >= 0.16 || pC >= 0.88)) {
        const edgeGate = pC >= 0.84 ? 1 : smoothRamp(highM, 0.12, 0.34);
        const clothFloor = (0.94 + smoothRamp(pC, 0.68, 0.88) * 0.06) * edgeGate;
        if (clothFloor > val) val = clothFloor;
      }

      // 3. Enclosed face & eyeglasses interior (prevents black frames/lenses from matching background)
      if (pFaceEnc >= 0.32) {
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
      const loVal = lowM * 0.45 + r * 0.55;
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

          const inTorsoCorridor =
            inTorsoY && Math.abs(x - faceCenterX) <= maxTorsoHalfW;
          const wTorsoRmbgOnly =
            inTorsoCorridor && r >= 0.66 && pOth < 0.44
              ? smoothRamp(r, 0.66, 0.86) * (1 - smoothRamp(pOth, 0.28, 0.48))
              : 0;

          const wHair = smoothRamp(pH, 0.14, 0.40);
          const wCloth = smoothRamp(pC, 0.12, 0.34);
          const wClothEnv = smoothRamp(pCEnv, 0.22, 0.54);
          const wFaceEnc = smoothRamp(pFaceEnc, 0.24, 0.52);
          const wTemple = smoothRamp(pTemple, 0.18, 0.44);
          const wHumanCore = Math.max(
            smoothRamp(pTot, 0.14, 0.38),
            smoothRamp(pF, 0.14, 0.38),
            wHair,
            wCloth,
            wClothEnv * 0.88,
            wTorsoRmbgOnly,
            wFaceEnc,
            wTemple
          );

          const mpSupport =
            0.26 + 0.74 * Math.max(smoothRamp(pTot, 0.16, 0.54), wClothEnv * 0.85, wTorsoRmbgOnly);
          let val =
            r *
            (mpSupport +
              (1 - mpSupport) *
                Math.max(wHair, wCloth, wClothEnv * 0.85, wTorsoRmbgOnly, smoothRamp(pF, 0.20, 0.46)));

          const wBgZone = 1 - wHumanCore;
          if (wBgZone > 0.005) {
            const nearEnv = severTouchingObjects ? smoothRamp(nearH, 0.06, 0.56) : 1;
            const seamKeep = smoothRamp(r, 0.76, 0.90);
            const bgSuppressed = nearEnv * (r * (0.20 + 0.24 * seamKeep));
            val = val * (1 - wBgZone) + bgSuppressed * wBgZone;
          }

          if (wTorsoRmbgOnly > 0.01) {
            val = Math.max(val, r * wTorsoRmbgOnly);
            if (wTorsoRmbgOnly > 0.05) {
              clothesProb[i] = Math.max(clothesProb[i], wTorsoRmbgOnly * 0.90);
            }
          }

          if (wTemple > 0.005) {
            let templeVal = r;
            if (hasRgba && templeVal >= 0.03 && pTemple >= 0.34) {
              const px = i * 4;
              const pr = workPixels![px];
              const pg = workPixels![px + 1];
              const pb = workPixels![px + 2];
              const maxC = Math.max(pr, pg, pb);
              const minC = Math.min(pr, pg, pb);
              if (maxC <= 96 && maxC - minC <= 48) {
                const darkWt = smoothRamp(pTemple, 0.34, 0.54) * (1 - smoothRamp(maxC, 76, 100));
                templeVal = Math.max(templeVal, 0.97 * darkWt);
              }
            }
            val = val * (1 - wTemple) + Math.max(val, templeVal) * wTemple;
          }

          if (wFaceEnc > 0.005) {
            const encVal = Math.max(r, smoothRamp(pFaceEnc, 0.32, 0.64) * 0.995);
            val = val * (1 - wFaceEnc) + encVal * wFaceEnc;
          }

          if (pH >= 0.68 && r >= 0.34) {
            val = Math.max(val, smoothRamp(pH, 0.66, 0.92) * 0.94);
          }
          if (pC >= 0.64 && (r >= 0.14 || pC >= 0.86)) {
            const edgeGate = pC >= 0.82 ? 1 : smoothRamp(r, 0.12, 0.32);
            const clothFloor = (0.94 + smoothRamp(pC, 0.64, 0.86) * 0.06) * edgeGate;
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

          const inTorsoCorridor =
            inTorsoY && Math.abs(x - faceCenterX) <= maxTorsoHalfW;
          const wTorsoMod =
            inTorsoCorridor && m >= 0.66 && pOth < 0.44
              ? smoothRamp(m, 0.66, 0.86) * (1 - smoothRamp(pOth, 0.28, 0.48))
              : 0;

          const wHair = smoothRamp(pH, 0.14, 0.40);
          const wCloth = smoothRamp(pC, 0.12, 0.34);
          const wClothEnv = smoothRamp(pCEnv, 0.20, 0.52);
          const wFaceEnc = smoothRamp(pFaceEnc, 0.24, 0.52);
          const wTemple = smoothRamp(pTemple, 0.18, 0.44);
          const wHumanCore = Math.max(
            smoothRamp(pTot, 0.14, 0.38),
            smoothRamp(pF, 0.14, 0.38),
            wHair,
            wCloth,
            wClothEnv * 0.90,
            wTorsoMod,
            wFaceEnc,
            wTemple
          );

          const mpSupport =
            0.22 + 0.78 * Math.max(smoothRamp(pTot, 0.14, 0.52), wClothEnv * 0.88, wTorsoMod);
          let val =
            m *
            (mpSupport +
              (1 - mpSupport) *
                Math.max(wHair, wCloth, wClothEnv * 0.90, wTorsoMod, smoothRamp(pF, 0.18, 0.44)));

          // Suppress soft MODNet halos outside core human/shoulder envelope; clean non-clothing ear/neck pockets
          const wBgZone = 1 - wHumanCore;
          if (wBgZone > 0.005) {
            const nearEnv = severTouchingObjects ? smoothRamp(nearH, 0.06, 0.54) : 1;
            const seamKeep = smoothRamp(m, 0.76, 0.90);
            const bgSuppressed = nearEnv * (m * (0.18 + 0.22 * seamKeep));
            val = val * (1 - wBgZone) + bgSuppressed * wBgZone;
          }

          // Reinforce both side shoulder contours whenever MediaPipe clothes/bodySkin + MODNet align
          if (wCloth > 0.01 && m >= 0.24) {
            const clothEdgeBoost = Math.max(val, m * (0.86 + 0.14 * wCloth));
            val = val * (1 - wCloth * 0.5) + clothEdgeBoost * (wCloth * 0.5);
          }
          if (wTorsoMod > 0.01) {
            val = Math.max(val, m * wTorsoMod);
            if (wTorsoMod > 0.05) {
              clothesProb[i] = Math.max(clothesProb[i], wTorsoMod * 0.90);
            }
          }

          if (wTemple > 0.005) {
            let templeVal = m;
            if (hasRgba && templeVal >= 0.03 && pTemple >= 0.34) {
              const px = i * 4;
              const pr = workPixels![px];
              const pg = workPixels![px + 1];
              const pb = workPixels![px + 2];
              const maxC = Math.max(pr, pg, pb);
              const minC = Math.min(pr, pg, pb);
              if (maxC <= 96 && maxC - minC <= 48) {
                const darkWt = smoothRamp(pTemple, 0.34, 0.54) * (1 - smoothRamp(maxC, 76, 100));
                templeVal = Math.max(templeVal, 0.97 * darkWt);
              }
            }
            val = val * (1 - wTemple) + Math.max(val, templeVal) * wTemple;
          }

          if (wFaceEnc > 0.005) {
            const encVal = Math.max(m, smoothRamp(pFaceEnc, 0.32, 0.64) * 0.995);
            val = val * (1 - wFaceEnc) + encVal * wFaceEnc;
          }

          if (pH >= 0.68 && m >= 0.32) {
            val = Math.max(val, smoothRamp(pH, 0.66, 0.92) * 0.94);
          }
          if (pC >= 0.62 && (m >= 0.14 || pC >= 0.85)) {
            const edgeGate = pC >= 0.82 ? 1 : smoothRamp(m, 0.12, 0.32);
            const clothFloor = (0.94 + smoothRamp(pC, 0.62, 0.85) * 0.06) * edgeGate;
            if (clothFloor > val) val = clothFloor;
          }
          if (pFaceEnc >= 0.32) {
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

  let faceProtectProb: Float32Array | null = null;
  if (hasHuman && (faceEnclosedProb || glassesTempleProb)) {
    faceProtectProb = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      const e = faceEnclosedProb ? faceEnclosedProb[i] : 0;
      let t = glassesTempleProb ? glassesTempleProb[i] : 0;
      if (t > 0 && hasRgba) {
        const px = i * 4;
        const maxC = Math.max(workPixels![px], workPixels![px + 1], workPixels![px + 2]);
        // Only protect actual dark eyeglass temple frames; never block halo removal on bright background pixels near ears
        t *= 1 - smoothRamp(maxC, 82, 118);
      }
      const encStrong = e >= 0.45 ? e : 0;
      faceProtectProb[i] = encStrong > t ? encStrong : t;
    }
  }

  return { alpha: fused, hairProb, bodyPartProb: clothesProb, humanProb, faceProtectProb, hasHuman };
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

      // Short chord (s1=2) for micro-notches along shoulders/clothing contours
      if (a >= 0.30 || pB >= 0.38) {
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

        // Shallow left (\) and right (/) shoulder slope chord (dx=±2, dy=±1)
        if (y >= 1 && y < h - 1) {
          const ls1 = matte[(y - 1) * w + xl];
          const ls2 = matte[(y + 1) * w + xr];
          const rs1 = matte[(y - 1) * w + xr];
          const rs2 = matte[(y + 1) * w + xl];
          if (ls1 >= 0.82 && ls2 >= 0.82) bestBridge = Math.max(bestBridge, Math.min(ls1, ls2) * 0.985);
          if (rs1 >= 0.82 && rs2 >= 0.82) bestBridge = Math.max(bestBridge, Math.min(rs1, rs2) * 0.985);
        }
      }

      // Wider-scale healing strictly inside shoulder/clothing core (avoids outer background pockets)
      if (pB >= 0.36 && bestBridge < 0.95) {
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

  for (let pass = 0; pass < 3; pass++) {
    if (pass > 0) {
      src = dst;
      dst = new Float32Array(src);
    }

    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        const mc = src[i];
        if (mc <= 0.02 || mc >= 0.98) continue;
        const pB = bodyPartProb !== null ? bodyPartProb[i] : 0;
        const isShoulder = pB >= 0.14;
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
        if (span >= 0.07 && maxN >= 0.14 && minN <= 0.88) {
          const selfEdge = smoothRamp(mc, 0.025, 0.16) * (1 - smoothRamp(mc, 0.88, 0.98));
          const edgeMask =
            smoothRamp(span, 0.07, 0.32) *
            smoothRamp(maxN, 0.14, 0.44) *
            (1 - smoothRamp(minN, 0.58, 0.88)) *
            selfEdge;
          if (edgeMask > 0.01) {
            // Compute local edge tangent (perpendicular to gradient) for crisp non-blurred diagonal AA
            const gx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
            const gy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
            const gMagSq = gx * gx + gy * gy;
            const isoSm = (tl + tr + bl + br + 2 * (tc + ml + mr + bc) + 4 * mc) * 0.0625;
            let tangentSm = isoSm;
            if (gMagSq > 0.004) {
              const absX = gx < 0 ? -gx : gx;
              const absY = gy < 0 ? -gy : gy;
              if (absX > absY * 1.8) {
                tangentSm = 0.28 * tc + 0.44 * mc + 0.28 * bc;
              } else if (absY > absX * 1.8) {
                tangentSm = 0.28 * ml + 0.44 * mc + 0.28 * mr;
              } else if (gx * gy >= 0) {
                // Gradient along (1,1) -> edge runs along NE-SW (/) right shoulder or lower-left
                tangentSm = 0.28 * tr + 0.44 * mc + 0.28 * bl;
              } else {
                // Gradient along (1,-1) -> edge runs along NW-SE (\) left shoulder or lower-right
                tangentSm = 0.28 * tl + 0.44 * mc + 0.28 * br;
              }
            }
            const blended = tangentSm * 0.65 + isoSm * 0.35;
            const wt = (isShoulder ? 0.72 : 0.60) * edgeMask * nonHair;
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
  h: number
): void {
  const total = w * h;
  if (w < 12 || h < 12 || pixels.length < total * 4) return;

  const state = new Uint8Array(total);
  const w2 = w * 2;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      const m = matte[idx];
      if (m <= 0.05) {
        state[idx] = 3; // Clear background anchor
      } else if (m >= 0.88) {
        const solidNbr =
          (x < 2 || matte[idx - 2] >= 0.78) &&
          (x >= w - 2 || matte[idx + 2] >= 0.78) &&
          (y < 2 || matte[idx - w2] >= 0.78) &&
          (y >= h - 2 || matte[idx + w2] >= 0.78);
        if (solidNbr) state[idx] = 2; // Solid foreground anchor
      }
    }
  }

  const dirX = [-1, 1, 0, 0, -1, 1, -1, 1];
  const dirY = [0, 0, -1, 1, -1, -1, 1, 1];
  const radii = [2, 4, 7, 11, 15];
  const snapSrc = new Float32Array(matte);

  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      const m = snapSrc[idx];
      if (m <= 0.025 || m >= 0.93 || state[idx] === 2) continue;

      // Fast skip: only inspect boundary transition pixels (never waste cycles on interior regions)
      const hasTransNbr =
        snapSrc[idx - 1] < 0.72 ||
        snapSrc[idx + 1] < 0.72 ||
        snapSrc[idx - w] < 0.72 ||
        snapSrc[idx + w] < 0.72;
      if (!hasTransNbr && m >= 0.72) continue;

      if (faceProtectProb && faceProtectProb[idx] >= 0.40) continue;
      const pBody = bodyPartProb ? bodyPartProb[idx] : 0;
      if ((pBody >= 0.48 && m >= 0.40) || (pBody >= 0.28 && m >= 0.58)) continue;

      let bgR = 0, bgG = 0, bgB = 0, bgW = 0, bgCnt = 0;
      let fgR = 0, fgG = 0, fgB = 0, fgW = 0, fgCnt = 0;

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
            const np = nIdx * 4;
            const nr = pixels[np], ng = pixels[np + 1], nb = pixels[np + 2];
            const dSq = (nr - r) * (nr - r) + (ng - g) * (ng - g) + (nb - b) * (nb - b);
            const wt = distWt / (1 + dSq / 900);
            fgR += nr * wt;
            fgG += ng * wt;
            fgB += nb * wt;
            fgW += wt;
            fgCnt++;
          }
        }
      }

      if (bgW <= 0 || fgW <= 0) continue;
      bgR /= bgW; bgG /= bgW; bgB /= bgW;
      fgR /= fgW; fgG /= fgW; fgB /= fgW;

      const maxC = Math.max(r, g, b);
      const maxBg = Math.max(bgR, bgG, bgB);
      if (maxC <= 84 && m >= 0.28 && maxBg >= 88) continue;

      const dR = bgR - fgR;
      const dG = bgG - fgG;
      const dB = bgB - fgB;
      const dLenSq = dR * dR + dG * dG + dB * dB;
      const fgDistSq = (r - fgR) * (r - fgR) + (g - fgG) * (g - fgG) + (b - fgB) * (b - fgB);
      const bgDistSq = (r - bgR) * (r - bgR) + (g - bgG) * (g - bgG) + (b - bgB) * (b - bgB);

      const minSepSq = pBody >= 0.16 ? 540 : 320;
      const minFgSq = pBody >= 0.16 ? 480 : 360;
      if (dLenSq > minSepSq && fgDistSq > minFgSq) {
        const tLeak = ((r - fgR) * dR + (g - fgG) * dG + (b - fgB) * dB) / dLenSq;
        const projR = fgR + tLeak * dR;
        const projG = fgG + tLeak * dG;
        const projB = fgB + tLeak * dB;
        const orthoSq =
          (r - projR) * (r - projR) + (g - projG) * (g - projG) + (b - projB) * (b - projB);

        const bodyAtten = pBody >= 0.16 ? 1 - smoothRamp(pBody, 0.16, 0.44) : 1;
        if (tLeak > 0.52 && orthoSq < Math.max(720, dLenSq * 0.34) && bgDistSq < fgDistSq * 0.50) {
          const pull = smoothRamp(tLeak, 0.52, 0.82) * (1 - smoothRamp(m, 0.78, 0.96)) * bodyAtten;
          matte[idx] = m * (1 - pull);
        } else if (bgDistSq < fgDistSq * 0.35 && m < 0.84) {
          const ratio = bgDistSq / Math.max(1, fgDistSq);
          const pull = (1 - smoothRamp(ratio, 0.14, 0.35)) * (1 - smoothRamp(m, 0.64, 0.88)) * bodyAtten;
          matte[idx] = m * (1 - pull);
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
  faceProtectProb: Float32Array | null = null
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

        const wHair = hairProb !== null ? smoothRamp(hairProb[i], 0.14, 0.38) : 0;
        const pCloth = bodyPartProb !== null ? bodyPartProb[i] : 0;
        const pFaceProt = faceProtectProb !== null ? faceProtectProb[i] : 0;
        const wClothDeep = smoothRamp(pCloth, 0.58, 0.86);
        const wClothRim = smoothRamp(pCloth, 0.24, 0.58);
        const wFaceProt = smoothRamp(pFaceProt, 0.16, 0.44);

        // Strong RGB edge snapping on hair & translucent details; balanced rim alignment on both shoulders
        let guideWeight = 0.72;
        guideWeight = guideWeight * (1 - wClothRim) + 0.52 * wClothRim;
        guideWeight = guideWeight * (1 - wClothDeep) + 0.26 * wClothDeep;
        guideWeight = guideWeight * (1 - wFaceProt) + 0.18 * wFaceProt;
        guideWeight = guideWeight * (1 - wHair) + 0.80 * wHair;

        let out = clampedQ * guideWeight + raw * (1 - guideWeight);

        // Trim outer hair/ear/neck color halos cleanly without chewing shoulder/body rims
        const bodyShield = Math.max(wClothDeep, wClothRim * 0.86);
        const protectionMask = (1 - bodyShield) * (1 - wFaceProt);
        if (protectionMask > 0.05 && raw < 0.84 && clampedQ < raw) {
          const dropMask =
            smoothRamp(raw - clampedQ, 0.025, 0.15) *
            (1 - smoothRamp(raw, 0.54, 0.84)) *
            protectionMask *
            (1 - wHair * 0.15);
          const haloSnapped = clampedQ * 0.94 + raw * 0.06;
          out = out * (1 - dropMask) + haloSnapped * dropMask;
        }

        // Smooth protection floors (subject-first priority along body/shoulders & solid interior)
        const solidProtect = smoothRamp(raw, 0.74, 0.94) * (1 - wHair);
        if (solidProtect > 0.01) {
          const keepRaw = raw * (0.94 + 0.06 * smoothRamp(raw, 0.80, 0.94));
          out = Math.max(out, keepRaw * solidProtect);
        }

        if (wClothRim > 0.01 && raw >= 0.30) {
          const rimFloor = raw * (0.92 + 0.07 * wClothRim);
          out = Math.max(out, rimFloor * wClothRim * smoothRamp(raw, 0.30, 0.52));
        }

        if (wClothDeep > 0.01 && raw >= 0.30) {
          const clothProtect = smoothRamp(pCloth, 0.58, 0.86) * 0.994;
          out = Math.max(out, clothProtect * smoothRamp(raw, 0.30, 0.54) * wClothDeep);
        }

        if (wFaceProt > 0.01) {
          const faceFloor = Math.max(raw * 0.97, pFaceProt * 0.985) * wFaceProt;
          out = Math.max(out, faceFloor);
        }

        const topBlend = smoothRamp(raw, 0.94, 0.992);
        guided[i] = out * (1 - topBlend) + topBlend;
      }
    }
  }

  snapWorkMatteToRgbBoundary(pixels, guided, bodyPartProb, faceProtectProb, w, h);
  return healAndSmoothNonHairEdges(guided, hairProb, bodyPartProb, w, h);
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
  const hasHumanScene = maxHumanCompSize >= Math.max(40, total * 0.005);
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
      comp.maxY >= mainHuman.minY - vPad &&
      comp.minY <= mainHuman.maxY + vPad;
    const isProtectedBodyPart =
      overlapsBodyBox && comp.humanHits >= Math.max(8, comp.size * 0.14);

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
  const fgRadiiDeep = [3, 5, 8, 12];
  const fgRadiiFallback = [1, 2, 4];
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
          (x > 0 && alphaBytes[idx - 1] < 236) ||
          (x < w - 1 && alphaBytes[idx + 1] < 236) ||
          (y > 0 && alphaBytes[idx - w] < 236) ||
          (y < h - 1 && alphaBytes[idx + w] < 236);
        if (!nearTrans1) continue;
        rimDist = 1;
      }

      const p = idx * 4;
      const r = pixels[p];
      const g = pixels[p + 1];
      const b = pixels[p + 2];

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
            bgSumR += pixels[np] * wt;
            bgSumG += pixels[np + 1] * wt;
            bgSumB += pixels[np + 2] * wt;
            bgW += wt;
            bgCnt++;
          }
        }
      }

      const hasBg = bgW > 0;
      const bgR = hasBg ? bgSumR / bgW : 0;
      const bgG = hasBg ? bgSumG / bgW : 0;
      const bgB = hasBg ? bgSumB / bgW : 0;

      let fgSumR = 0, fgSumG = 0, fgSumB = 0, fgW = 0;
      let cohSumR = 0, cohSumG = 0, cohSumB = 0, cohW = 0;
      let fgSampleCount = 0;

      for (let ri = 0; ri < fgRadiiDeep.length && (fgSampleCount < 5 || ri === 0); ri++) {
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

      if (fgW === 0 || cohW <= 0.15) {
        const hadDeepFg = fgW > 0;
        for (let ri = 0; ri < fgRadiiFallback.length && (!hadDeepFg ? fgW === 0 : cohW <= 0.15); ri++) {
          const rad = fgRadiiFallback[ri];
          for (let di = 0; di < 8; di++) {
            const nx = x + dirX[di] * rad;
            const ny = y + dirY[di] * rad;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
            const nIdx = ny * w + nx;
            if (cleanFg[nIdx] >= 1 && (!hadDeepFg || alphaBytes[nIdx] >= 210)) {
              const np = nIdx * 4;
              const nr = pixels[np], ng = pixels[np + 1], nb = pixels[np + 2];
              const distSq = (nr - r) * (nr - r) + (ng - g) * (ng - g) + (nb - b) * (nb - b);
              if (!hadDeepFg) {
                const wt = 1 / (1 + distSq / 900);
                fgSumR += nr * wt;
                fgSumG += ng * wt;
                fgSumB += nb * wt;
                fgW += wt;
              }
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

      if (fgW === 0 && cohW <= 0.15) continue;
      const useCoh = cohW > 0.15;
      const fgR = useCoh ? cohSumR / cohW : fgSumR / fgW;
      const fgG = useCoh ? cohSumG / cohW : fgSumG / fgW;
      const fgB = useCoh ? cohSumB / cohW : fgSumB / fgW;
      const fgDistSq = (r - fgR) * (r - fgR) + (g - fgG) * (g - fgG) + (b - fgB) * (b - fgB);
      if (!hasBg && !useCoh && fgDistSq > 4225) continue;
      const aNorm = a / 255;

      const workIdx = mapWorkX ? workRow + mapWorkX[x] : 0;
      const pProt = hasFaceProt ? faceProtectProb![workIdx] : 0;
      const pBody = hasBodyProt ? bodyPartProb![workIdx] : 0;
      const canErodeAlpha = pProt < 0.38 && pBody < 0.28;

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

          if (tLeak > 0.03 && orthoSq < Math.max(680, dLenSq * 0.32)) {
            const isDarkSolidRim =
              (Math.max(r, g, b) <= 84 && a >= 72 && Math.max(bgR, bgG, bgB) >= 88) ||
              (pProt >= 0.36 && Math.max(r, g, b) <= 96 && a >= 64);

            if (a < 246) {
              const clampedLeak = isDarkSolidRim
                ? Math.min(0.45, Math.max(0, tLeak * 0.5))
                : Math.min(0.98, Math.max(0, tLeak));
              let vr = r - clampedLeak * dR;
              let vg = g - clampedLeak * dG;
              let vb = b - clampedLeak * dB;
              vr = vr < 0 ? 0 : vr > 255 ? 255 : vr;
              vg = vg < 0 ? 0 : vg > 255 ? 255 : vg;
              vb = vb < 0 ? 0 : vb > 255 ? 255 : vb;
              const fgStability =
                !isDarkSolidRim && aNorm < 0.72 ? (1 - aNorm * 1.18) * 0.78 : 0;
              const invS = 1 - fgStability;
              const outR = vr * invS + fgR * fgStability + 0.5;
              const outG = vg * invS + fgG * fgStability + 0.5;
              const outB = vb * invS + fgB * fgStability + 0.5;
              pixels[p] = outR < 0 ? 0 : outR > 255 ? 255 : outR | 0;
              pixels[p + 1] = outG < 0 ? 0 : outG > 255 ? 255 : outG | 0;
              pixels[p + 2] = outB < 0 ? 0 : outB > 255 ? 255 : outB | 0;

              if (canErodeAlpha && !isDarkSolidRim && a < 195 && tLeak > 0.62) {
                const bgDistSq = (r - bgR) * (r - bgR) + (g - bgG) * (g - bgG) + (b - bgB) * (b - bgB);
                const ratioThresh = a < 135 ? 0.64 : 0.42;
                const leakThresh = a < 135 ? 0.62 : 0.72;
                if (tLeak > leakThresh && bgDistSq < fgDistSq * ratioThresh && fgDistSq > 400) {
                  const keepScale =
                    smoothRamp(a, 54, 195) * (1 - smoothRamp(tLeak, leakThresh, 0.90));
                  alphaBytes[idx] = Math.round(a * keepScale);
                }
              }
              continue;
            } else if (!isDarkSolidRim && fgDistSq > 64 && tLeak > 0.05) {
              if (canErodeAlpha && rimDist === 1 && tLeak > 0.84) {
                const bgDistSq = (r - bgR) * (r - bgR) + (g - bgG) * (g - bgG) + (b - bgB) * (b - bgB);
                if (bgDistSq < fgDistSq * 0.28 && fgDistSq > 676) {
                  const rimKeep = 1 - smoothRamp(tLeak, 0.84, 0.96);
                  alphaBytes[idx] = Math.round(a * rimKeep);
                }
              }
              const spillWeight = rimDist === 1 ? 0.92 : 0.62;
              const removeAmt = Math.min(0.96, tLeak) * spillWeight;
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

      if ((a < 245 || rimDist <= 2) && fgDistSq > 260 && hasBg) {
        const bgDistSq = (r - bgR) * (r - bgR) + (g - bgG) * (g - bgG) + (b - bgB) * (b - bgB);
        const isDarkSolidDetail =
          (Math.max(r, g, b) <= 84 && a >= 72 && Math.max(bgR, bgG, bgB) >= 88) ||
          (pProt >= 0.36 && Math.max(r, g, b) <= 96 && a >= 64);
        if (!isDarkSolidDetail && bgDistSq < fgDistSq * 0.95) {
          const baseBlend = a < 228 ? (1 - aNorm * 0.85) * 0.90 : rimDist === 1 ? 0.68 : 0.42;
          const blend = Math.min(0.94, baseBlend);
          const invB = 1 - blend;
          const outR = r * invB + fgR * blend + 0.5;
          const outG = g * invB + fgG * blend + 0.5;
          const outB = b * invB + fgB * blend + 0.5;
          pixels[p] = outR < 0 ? 0 : outR > 255 ? 255 : outR | 0;
          pixels[p + 1] = outG < 0 ? 0 : outG > 255 ? 255 : outG | 0;
          pixels[p + 2] = outB < 0 ? 0 : outB > 255 ? 255 : outB | 0;
          if (canErodeAlpha && a < 195 && bgDistSq < fgDistSq * 0.36 && fgDistSq > 440) {
            const ratio = bgDistSq / Math.max(1, fgDistSq);
            const keep = smoothRamp(a, 52, 195) * smoothRamp(ratio, 0.16, 0.36);
            alphaBytes[idx] = Math.round(a * keep);
          }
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
      curveLut[k] = Math.round((t * 0.78 + smooth * 0.22) * 255);
    }
  }

  const fullResMatte = mw === w && mh === h ? src : bicubicUpscaleMatte(src, mw, mh, w, h);
  for (let i = 0; i < total; i++) {
    const a = fullResMatte[i];
    const idx = a <= 0 ? 0 : a >= 1 ? 1024 : (a * 1024 + 0.5) | 0;
    alphaBytes[i] = curveLut[idx];
  }

  return alphaBytes;
}

/**
 * Runs 2 fast contour-band edge-tangent anti-aliasing passes directly at full output resolution (w x h)
 * on non-hair pixels to eliminate subpixel diagonal stair-steps along face, ear, neck, and shoulders.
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

  for (let pass = 0; pass < 2; pass++) {
    const src = pass === 0 ? alphaBytes : buf;
    const dst = pass === 0 ? buf : alphaBytes;
    if (pass === 1) dst.set(src);

    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      const hairRow = mapY[y];
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        const mc = src[i];
        // Fast skip: >92% of solid/empty pixels never need anti-aliasing
        if (mc <= 10 || mc >= 253) continue;

        const hairVal = hairProb ? hairProb[hairRow + mapX[x]] : 0;
        const nonHair = 1 - smoothRamp(hairVal, 0.12, 0.36);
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
        if (span >= 14 && maxN >= 32 && minN <= 230) {
          const selfEdge = smoothRamp(mc, 10, 32) * (1 - smoothRamp(mc, 234, 253));
          const edgeBand =
            smoothRamp(span, 14, 84) *
            smoothRamp(maxN, 32, 122) *
            (1 - smoothRamp(minN, 150, 230)) *
            selfEdge *
            nonHair;
          if (edgeBand > 0.01) {
            const gx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
            const gy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
            const isoSm = (tl + tr + bl + br + 2 * (tc + ml + mr + bc) + 4 * mc) * 0.0625;
            let tangSm = isoSm;
            if (gx * gx + gy * gy > 1600) {
              const absX = gx < 0 ? -gx : gx;
              const absY = gy < 0 ? -gy : gy;
              if (absX > absY * 1.8) tangSm = 0.28 * tc + 0.44 * mc + 0.28 * bc;
              else if (absY > absX * 1.8) tangSm = 0.28 * ml + 0.44 * mc + 0.28 * mr;
              else if (gx * gy >= 0) tangSm = 0.28 * tr + 0.44 * mc + 0.28 * bl;
              else tangSm = 0.28 * tl + 0.44 * mc + 0.28 * br;
            }
            const blended = tangSm * 0.60 + isoSm * 0.40;
            const wt = 0.66 * edgeBand;
            dst[i] = Math.round(blended * wt + mc * (1 - wt));
          }
        }
      }
    }
  }

  for (let i = 0; i < total; i++) {
    if (alphaBytes[i] <= 2) alphaBytes[i] = 0;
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

  const { alpha: fusedWork, hairProb, bodyPartProb, humanProb, faceProtectProb } = fuseSegmentationSignals(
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
    0.0035,
    bodyPartProb,
    faceProtectProb ?? null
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
  const alphaBytes = transferMatteToAlphaBytes(refinedWork, workW, workH, w, h, lowCut, highCut);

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
