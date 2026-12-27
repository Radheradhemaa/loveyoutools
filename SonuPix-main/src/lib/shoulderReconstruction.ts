/**
 * High-Fidelity Shoulder Reconstruction & Extension Engine
 * Synthesizes natural, anatomically correct shoulders and garment textures
 * for passport photos and portraits with cropped, clipped, or cut-off shoulders.
 */

export interface ShoulderReconstructOptions {
  extendLeft?: number; // pixels to extend on the viewer's left
  extendRight?: number; // pixels to extend on the viewer's right
  shoulderStartRatio?: number; // vertical ratio from head top (0.45 - 0.70)
  clothingSlope?: number; // slope of clothing texture warp
  shoulderCurve?: number; // curvature intensity of deltoid/shoulder roundness
  smoothEdges?: boolean;
}

export function reconstructShoulders(
  imageSrc: string,
  options: ShoulderReconstructOptions = {}
): Promise<string> {
  const {
    extendLeft = 50,
    extendRight = 0,
    shoulderStartRatio = 0.52,
    clothingSlope = 0.18,
    shoulderCurve = 0.50,
  } = options;

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const W = img.width;
      const H = img.height;

      const padLeft = Math.max(0, Math.round(extendLeft));
      const padRight = Math.max(0, Math.round(extendRight));
      const W_new = W + padLeft + padRight;

      if (padLeft === 0 && padRight === 0) {
        resolve(imageSrc);
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = W_new;
      canvas.height = H;

      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        resolve(imageSrc);
        return;
      }

      ctx.clearRect(0, 0, W_new, H);

      // Draw original image shifted by padLeft
      ctx.drawImage(img, padLeft, 0);

      const fullData = ctx.getImageData(0, 0, W_new, H);
      const origPixels = new Uint8ClampedArray(fullData.data);
      const pixels = fullData.data;

      const origLeftX = padLeft;
      const origRightX = padLeft + W - 1;

      // Detect whether input is already a transparent cutout or an opaque photo
      let transparentCornerHits = 0;
      const cornerCoords = [
        [origLeftX, 0],
        [origRightX, 0],
        [origLeftX, Math.min(H - 1, Math.floor(H * 0.12))],
        [origRightX, Math.min(H - 1, Math.floor(H * 0.12))],
      ];
      for (const [cx, cy] of cornerCoords) {
        const idx = (cy * W_new + cx) * 4;
        if (origPixels[idx + 3] < 40) transparentCornerHits++;
      }
      const isTransparentInput = transparentCornerHits >= 2;

      // Estimate background color from top strip (for opaque photos)
      let bgSumR = 0, bgSumG = 0, bgSumB = 0, bgSumR2 = 0, bgSumG2 = 0, bgSumB2 = 0, bgCnt = 0;
      const topSampleH = Math.max(4, Math.floor(H * 0.06));
      for (let y = 0; y < topSampleH; y++) {
        for (let x = origLeftX; x <= origRightX; x += 2) {
          const idx = (y * W_new + x) * 4;
          if (!isTransparentInput || origPixels[idx + 3] < 25) {
            const r = origPixels[idx], g = origPixels[idx + 1], b = origPixels[idx + 2];
            bgSumR += r; bgSumG += g; bgSumB += b;
            bgSumR2 += r * r; bgSumG2 += g * g; bgSumB2 += b * b;
            bgCnt++;
          }
        }
      }
      const meanBgR = bgCnt > 0 ? bgSumR / bgCnt : 240;
      const meanBgG = bgCnt > 0 ? bgSumG / bgCnt : 240;
      const meanBgB = bgCnt > 0 ? bgSumB / bgCnt : 240;
      const bgStd = bgCnt > 4
        ? Math.hypot(
            Math.sqrt(Math.max(4, bgSumR2 / bgCnt - meanBgR * meanBgR)),
            Math.sqrt(Math.max(4, bgSumG2 / bgCnt - meanBgG * meanBgG)),
            Math.sqrt(Math.max(4, bgSumB2 / bgCnt - meanBgB * meanBgB))
          )
        : 12;
      const bgColorTol = Math.max(22, Math.min(55, bgStd * 2.4));

      const isBgAt = (x: number, y: number): boolean => {
        const idx = (y * W_new + x) * 4;
        const a = origPixels[idx + 3];
        if (isTransparentInput) return a < 180;
        if (a < 180) return true;
        const d = Math.hypot(
          origPixels[idx] - meanBgR,
          origPixels[idx + 1] - meanBgG,
          origPixels[idx + 2] - meanBgB
        );
        return d <= bgColorTol;
      };

      // Determine subject vertical span & solid interior garment edges per row
      let topY = H;
      let bottomY = 0;
      const leftSolidX = new Int32Array(H).fill(-1);
      const rightSolidX = new Int32Array(H).fill(-1);

      for (let y = 0; y < H; y++) {
        let foundL = -1;
        for (let x = origLeftX; x <= origRightX - 3; x++) {
          if (!isBgAt(x, y) && !isBgAt(x + 1, y) && !isBgAt(x + 2, y) && !isBgAt(x + 3, y)) {
            foundL = x;
            break;
          }
        }
        let foundR = -1;
        for (let x = origRightX; x >= origLeftX + 3; x--) {
          if (!isBgAt(x, y) && !isBgAt(x - 1, y) && !isBgAt(x - 2, y) && !isBgAt(x - 3, y)) {
            foundR = x;
            break;
          }
        }
        if (foundL !== -1 && foundR !== -1 && foundR >= foundL) {
          leftSolidX[y] = foundL;
          rightSolidX[y] = foundR;
          if (y < topY) topY = y;
          if (y > bottomY) bottomY = y;
        }
      }

      if (topY >= bottomY) {
        topY = 0;
        bottomY = H - 1;
      }

      const subjHeight = bottomY - topY;
      const defaultYStart = Math.floor(topY + subjHeight * shoulderStartRatio);

      // Anchor left/right shoulder start near where garment actually begins on the lower portrait
      let actualLeftYStart = defaultYStart;
      let actualRightYStart = defaultYStart;
      const searchStartY = Math.max(0, Math.floor(topY + subjHeight * 0.42));
      for (let y = searchStartY; y < H; y++) {
        if (leftSolidX[y] !== -1 && leftSolidX[y] <= origLeftX + Math.max(8, Math.floor(W * 0.08))) {
          actualLeftYStart = Math.max(defaultYStart, y);
          break;
        }
      }
      for (let y = searchStartY; y < H; y++) {
        if (rightSolidX[y] !== -1 && rightSolidX[y] >= origRightX - Math.max(8, Math.floor(W * 0.08))) {
          actualRightYStart = Math.max(defaultYStart, y);
          break;
        }
      }

      const y_start_left = Math.min(H - 4, actualLeftYStart);
      const y_start_right = Math.min(H - 4, actualRightYStart);

      // Sample verified background pixels along left and right edges, interpolating over occluded rows
      const leftBgCol: { r: number; g: number; b: number; a: number; valid: boolean }[] = [];
      const rightBgCol: { r: number; g: number; b: number; a: number; valid: boolean }[] = [];

      for (let y = 0; y < H; y++) {
        const lIdx = (y * W_new + origLeftX) * 4;
        const lValid = isTransparentInput ? origPixels[lIdx + 3] < 20 : isBgAt(origLeftX, y);
        leftBgCol.push({
          r: origPixels[lIdx],
          g: origPixels[lIdx + 1],
          b: origPixels[lIdx + 2],
          a: isTransparentInput ? 0 : origPixels[lIdx + 3],
          valid: lValid,
        });

        const rIdx = (y * W_new + origRightX) * 4;
        const rValid = isTransparentInput ? origPixels[rIdx + 3] < 20 : isBgAt(origRightX, y);
        rightBgCol.push({
          r: origPixels[rIdx],
          g: origPixels[rIdx + 1],
          b: origPixels[rIdx + 2],
          a: isTransparentInput ? 0 : origPixels[rIdx + 3],
          valid: rValid,
        });
      }

      const fillBgRows = (arr: typeof leftBgCol) => {
        let lastValid = -1;
        for (let y = 0; y < H; y++) {
          if (arr[y].valid) {
            lastValid = y;
          } else if (lastValid !== -1) {
            arr[y] = { ...arr[lastValid], valid: false };
          } else {
            arr[y] = {
              r: Math.round(meanBgR),
              g: Math.round(meanBgG),
              b: Math.round(meanBgB),
              a: isTransparentInput ? 0 : 255,
              valid: false,
            };
          }
        }
      };
      fillBgRows(leftBgCol);
      fillBgRows(rightBgCol);

      // Create vector masks for Left and Right extended shoulder paths
      const pathCanvas = document.createElement('canvas');
      pathCanvas.width = W_new;
      pathCanvas.height = H;
      const pctx = pathCanvas.getContext('2d');

      if (pctx) {
        pctx.fillStyle = '#000000';
        pctx.fillRect(0, 0, W_new, H);
        pctx.fillStyle = '#ffffff';

        // 1. Left Shoulder Path
        if (padLeft > 0) {
          const anchorX = leftSolidX[y_start_left] !== -1 ? leftSolidX[y_start_left] : padLeft;
          const joinX = Math.min(padLeft + 16, anchorX + 10);
          pctx.beginPath();
          pctx.moveTo(joinX, H);
          pctx.lineTo(joinX, y_start_left);
          pctx.lineTo(padLeft, y_start_left);

          const cp1x = padLeft * 0.50;
          const cp1y = y_start_left + (H - y_start_left) * 0.10;
          const cp2x = 0;
          const cp2y = y_start_left + (H - y_start_left) * shoulderCurve;

          pctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, 0, H);
          pctx.closePath();
          pctx.fill();
        }

        // 2. Right Shoulder Path
        if (padRight > 0) {
          const rightOrigin = padLeft + W;
          const anchorX = rightSolidX[y_start_right] !== -1 ? rightSolidX[y_start_right] : rightOrigin - 1;
          const joinX = Math.max(rightOrigin - 16, anchorX - 10);
          pctx.beginPath();
          pctx.moveTo(joinX, H);
          pctx.lineTo(joinX, y_start_right);
          pctx.lineTo(rightOrigin, y_start_right);

          const cp1x = rightOrigin + padRight * 0.50;
          const cp1y = y_start_right + (H - y_start_right) * 0.10;
          const cp2x = W_new;
          const cp2y = y_start_right + (H - y_start_right) * shoulderCurve;

          pctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, W_new, H);
          pctx.closePath();
          pctx.fill();
        }
      }

      const maskData = pctx ? pctx.getImageData(0, 0, W_new, H).data : null;

      // Helper to find the nearest valid solid garment row >= actualStart
      const getSafeGarmentRow = (targetY: number, minRow: number, solidArr: Int32Array): number => {
        const clamped = Math.min(H - 1, Math.max(minRow, targetY));
        if (solidArr[clamped] !== -1) return clamped;
        for (let d = 1; d < H; d++) {
          if (clamped + d < H && solidArr[clamped + d] !== -1) return clamped + d;
          if (clamped - d >= minRow && solidArr[clamped - d] !== -1) return clamped - d;
        }
        return clamped;
      };

      // Synthesize Left Shoulder Texture strictly from clean interior garment pixels (zero background leak)
      if (padLeft > 0) {
        const safeMinRowL = Math.min(H - 2, y_start_left + 4);
        const maxBridgeL = origLeftX + Math.max(12, Math.floor(W * 0.10));
        for (let y = 0; y < H; y++) {
          const bg = leftBgCol[y] || { r: 0, g: 0, b: 0, a: 0 };
          const solidEdgeL = leftSolidX[y] !== -1 && leftSolidX[y] <= maxBridgeL ? leftSolidX[y] + 2 : origLeftX;
          const fillEndX = y >= y_start_left ? Math.max(padLeft, solidEdgeL) : padLeft;

          for (let x = 0; x < fillEndX; x++) {
            const idx = (y * W_new + x) * 4;
            const maskVal = maskData ? maskData[idx] : 0;
            const alpha = x < padLeft ? maskVal / 255 : (y >= y_start_left ? 1 : 0);

            if (alpha > 0) {
              if (x >= padLeft && !isBgAt(x, y)) continue;
              const distFromEdge = Math.max(1, padLeft - x);
              const rawSrcY = y - Math.floor(distFromEdge * clothingSlope);
              const srcY = getSafeGarmentRow(rawSrcY, safeMinRowL, leftSolidX);
              const interiorFloorX = leftSolidX[srcY] !== -1 ? leftSolidX[srcY] + 5 : origLeftX + 5;
              const desiredX = origLeftX + Math.floor(distFromEdge * 0.75) + 5;
              const srcX = Math.min(origRightX - 2, Math.max(interiorFloorX, desiredX));
              const srcIdx = (srcY * W_new + srcX) * 4;

              const texR = origPixels[srcIdx];
              const texG = origPixels[srcIdx + 1];
              const texB = origPixels[srcIdx + 2];
              const texA = origPixels[srcIdx + 3];

              // Natural ambient shading falloff on garment edge
              const lighting = 1.0 - (distFromEdge / Math.max(1, padLeft)) * 0.04;
              const finalR = Math.max(0, Math.min(255, texR * lighting));
              const finalG = Math.max(0, Math.min(255, texG * lighting));
              const finalB = Math.max(0, Math.min(255, texB * lighting));

              if (bg.a < 15) {
                pixels[idx] = Math.round(finalR);
                pixels[idx + 1] = Math.round(finalG);
                pixels[idx + 2] = Math.round(finalB);
                pixels[idx + 3] = Math.round(texA * alpha);
              } else {
                pixels[idx] = Math.round(finalR * alpha + bg.r * (1 - alpha));
                pixels[idx + 1] = Math.round(finalG * alpha + bg.g * (1 - alpha));
                pixels[idx + 2] = Math.round(finalB * alpha + bg.b * (1 - alpha));
                pixels[idx + 3] = Math.round(texA * alpha + bg.a * (1 - alpha));
              }
            } else if (x < padLeft) {
              if (bg.a < 15) {
                pixels[idx + 3] = 0;
              } else {
                pixels[idx] = bg.r;
                pixels[idx + 1] = bg.g;
                pixels[idx + 2] = bg.b;
                pixels[idx + 3] = bg.a;
              }
            }
          }
        }
      }

      // Synthesize Right Shoulder Texture strictly from clean interior garment pixels
      if (padRight > 0) {
        const rightOrigin = padLeft + W;
        const safeMinRowR = Math.min(H - 2, y_start_right + 4);
        const minBridgeR = origRightX - Math.max(12, Math.floor(W * 0.10));
        for (let y = 0; y < H; y++) {
          const bg = rightBgCol[y] || { r: 0, g: 0, b: 0, a: 0 };
          const solidEdgeR = rightSolidX[y] !== -1 && rightSolidX[y] >= minBridgeR ? rightSolidX[y] - 2 : origRightX;
          const fillStartX = y >= y_start_right ? Math.min(rightOrigin, solidEdgeR) : rightOrigin;

          for (let x = fillStartX; x < W_new; x++) {
            const idx = (y * W_new + x) * 4;
            const maskVal = maskData ? maskData[idx] : 0;
            const alpha = x >= rightOrigin ? maskVal / 255 : (y >= y_start_right ? 1 : 0);

            if (alpha > 0) {
              if (x < rightOrigin && !isBgAt(x, y)) continue;
              const distFromEdge = Math.max(1, x - rightOrigin);
              const rawSrcY = y - Math.floor(distFromEdge * clothingSlope);
              const srcY = getSafeGarmentRow(rawSrcY, safeMinRowR, rightSolidX);
              const interiorCeilX = rightSolidX[srcY] !== -1 ? rightSolidX[srcY] - 5 : origRightX - 5;
              const desiredX = origRightX - Math.floor(distFromEdge * 0.75) - 5;
              const srcX = Math.max(origLeftX + 2, Math.min(interiorCeilX, desiredX));
              const srcIdx = (srcY * W_new + srcX) * 4;

              const texR = origPixels[srcIdx];
              const texG = origPixels[srcIdx + 1];
              const texB = origPixels[srcIdx + 2];
              const texA = origPixels[srcIdx + 3];

              const lighting = 1.0 - (distFromEdge / Math.max(1, padRight)) * 0.04;
              const finalR = Math.max(0, Math.min(255, texR * lighting));
              const finalG = Math.max(0, Math.min(255, texG * lighting));
              const finalB = Math.max(0, Math.min(255, texB * lighting));

              if (bg.a < 15) {
                pixels[idx] = Math.round(finalR);
                pixels[idx + 1] = Math.round(finalG);
                pixels[idx + 2] = Math.round(finalB);
                pixels[idx + 3] = Math.round(texA * alpha);
              } else {
                pixels[idx] = Math.round(finalR * alpha + bg.r * (1 - alpha));
                pixels[idx + 1] = Math.round(finalG * alpha + bg.g * (1 - alpha));
                pixels[idx + 2] = Math.round(finalB * alpha + bg.b * (1 - alpha));
                pixels[idx + 3] = Math.round(texA * alpha + bg.a * (1 - alpha));
              }
            } else if (x >= rightOrigin) {
              if (bg.a < 15) {
                pixels[idx + 3] = 0;
              } else {
                pixels[idx] = bg.r;
                pixels[idx + 1] = bg.g;
                pixels[idx + 2] = bg.b;
                pixels[idx + 3] = bg.a;
              }
            }
          }
        }
      }

      ctx.putImageData(fullData, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };

    img.onerror = (e) => reject(e);
    img.src = imageSrc;
  });
}

export function reconstructLeftShoulder(
  imageSrc: string,
  extendAmount: number,
  shoulderHeightRatio?: number,
  clothingSlope?: number,
  shoulderCurve?: number
): Promise<string> {
  return reconstructShoulders(imageSrc, {
    extendLeft: extendAmount,
    shoulderStartRatio: shoulderHeightRatio,
    clothingSlope,
    shoulderCurve,
  });
}

