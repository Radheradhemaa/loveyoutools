import React, { useEffect, useRef, useState } from 'react';
import { useToolWindowMode } from '../contexts/FocusModeContext';
import {
  Brush,
  Download,
  Eraser,
  Eye,
  Pipette,
  Redo2,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Upload,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

type ToolMode = 'brush' | 'rect' | 'eraser' | 'heal' | 'clone';
type RemovalMethod = 'seamless-texture' | 'structure-blend' | 'semi-transparent';

interface RoiBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function getMaskBounds(mask: Uint8Array, w: number, h: number): RoiBounds | null {
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (mask[row + x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return maxX >= minX ? { minX, minY, maxX, maxY } : null;
}

function dilateBinaryMask(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  if (radius <= 0) return new Uint8Array(mask);
  const bounds = getMaskBounds(mask, w, h);
  if (!bounds) return new Uint8Array(mask);
  const out = new Uint8Array(mask);
  const r2 = radius * radius;
  const x0 = Math.max(0, bounds.minX - radius);
  const x1 = Math.min(w - 1, bounds.maxX + radius);
  const y0 = Math.max(0, bounds.minY - radius);
  const y1 = Math.min(h - 1, bounds.maxY + radius);

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const idx = y * w + x;
      if (!mask[idx]) continue;
      for (let dy = -radius; dy <= radius; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          if (dx * dx + dy * dy > r2) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          out[ny * w + nx] = 1;
        }
      }
    }
  }
  return out;
}

/**
 * Computes a smooth, directional + harmonic low-frequency lighting/color field
 * across masked regions using 8-directional ray boundary interpolation followed
 * by localized SOR (Successive Over-Relaxation) harmonic smoothing.
 */
function buildHarmonicBase(
  srcData: Uint8ClampedArray,
  mask: Uint8Array,
  w: number,
  h: number,
  bounds: RoiBounds
): Float32Array {
  const roiPad = 24;
  const rx0 = Math.max(0, bounds.minX - roiPad);
  const ry0 = Math.max(0, bounds.minY - roiPad);
  const rx1 = Math.min(w - 1, bounds.maxX + roiPad);
  const ry1 = Math.min(h - 1, bounds.maxY + roiPad);

  const floatBuf = new Float32Array(w * h * 3);
  for (let y = ry0; y <= ry1; y++) {
    for (let x = rx0; x <= rx1; x++) {
      const idx = y * w + x;
      const sp = idx * 4;
      const fp = idx * 3;
      floatBuf[fp] = srcData[sp];
      floatBuf[fp + 1] = srcData[sp + 1];
      floatBuf[fp + 2] = srcData[sp + 2];
    }
  }

  const dirs: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
  ];
  const maxRay = Math.max(48, Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) + 32);

  // Step 1: 8-ray directional boundary sampling (preserves gradients across wide areas)
  const maskedIndices: number[] = [];
  for (let y = bounds.minY; y <= bounds.maxY; y++) {
    for (let x = bounds.minX; x <= bounds.maxX; x++) {
      const idx = y * w + x;
      if (!mask[idx]) continue;
      maskedIndices.push(idx);

      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sw = 0;

      for (let d = 0; d < dirs.length; d++) {
        const [vx, vy] = dirs[d];
        let cx = x + vx;
        let cy = y + vy;
        let steps = 1;
        while (steps <= maxRay && cx >= 0 && cx < w && cy >= 0 && cy < h) {
          const nIdx = cy * w + cx;
          if (!mask[nIdx]) {
            // Average a tiny 3px clean sample just behind the boundary so single-pixel noise doesn't skew rays
            let ar = 0;
            let ag = 0;
            let ab = 0;
            let ac = 0;
            for (let k = 0; k < 3; k++) {
              const sx = cx + vx * k;
              const sy = cy + vy * k;
              if (sx < 0 || sx >= w || sy < 0 || sy >= h) break;
              const sIdx = sy * w + sx;
              if (mask[sIdx]) break;
              const sp = sIdx * 4;
              ar += srcData[sp];
              ag += srcData[sp + 1];
              ab += srcData[sp + 2];
              ac++;
            }
            if (ac > 0) {
              const dist = Math.hypot(cx - x, cy - y);
              const weight = 1 / (dist * dist + 0.5);
              sr += (ar / ac) * weight;
              sg += (ag / ac) * weight;
              sb += (ab / ac) * weight;
              sw += weight;
            }
            break;
          }
          cx += vx;
          cy += vy;
          steps++;
        }
      }

      if (sw > 0) {
        const fp = idx * 3;
        floatBuf[fp] = sr / sw;
        floatBuf[fp + 1] = sg / sw;
        floatBuf[fp + 2] = sb / sw;
      }
    }
  }

  // Step 2: 36-pass Gauss-Seidel harmonic relaxation with over-relaxation for silky gradient continuity
  const omega = 1.45;
  for (let pass = 0; pass < 36; pass++) {
    for (let i = 0; i < maskedIndices.length; i++) {
      const idx = maskedIndices[i];
      const x = idx % w;
      const y = (idx - x) / w;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let cnt = 0;

      if (x > 0) {
        const p = (idx - 1) * 3;
        sr += floatBuf[p];
        sg += floatBuf[p + 1];
        sb += floatBuf[p + 2];
        cnt++;
      }
      if (x < w - 1) {
        const p = (idx + 1) * 3;
        sr += floatBuf[p];
        sg += floatBuf[p + 1];
        sb += floatBuf[p + 2];
        cnt++;
      }
      if (y > 0) {
        const p = (idx - w) * 3;
        sr += floatBuf[p];
        sg += floatBuf[p + 1];
        sb += floatBuf[p + 2];
        cnt++;
      }
      if (y < h - 1) {
        const p = (idx + w) * 3;
        sr += floatBuf[p];
        sg += floatBuf[p + 1];
        sb += floatBuf[p + 2];
        cnt++;
      }

      if (cnt > 0) {
        const fp = idx * 3;
        const nr = floatBuf[fp] + omega * (sr / cnt - floatBuf[fp]);
        const ng = floatBuf[fp + 1] + omega * (sg / cnt - floatBuf[fp + 1]);
        const nb = floatBuf[fp + 2] + omega * (sb / cnt - floatBuf[fp + 2]);
        floatBuf[fp] = Math.max(0, Math.min(255, nr));
        floatBuf[fp + 1] = Math.max(0, Math.min(255, ng));
        floatBuf[fp + 2] = Math.max(0, Math.min(255, nb));
      }
    }
  }

  return floatBuf;
}

/**
 * Computes normalized feather weights inside the outer edge of the mask
 * so reconstructed pixels blend invisibly into clean surroundings.
 */
function buildFeatherAlpha(mask: Uint8Array, w: number, h: number, bounds: RoiBounds, featherPx: number): Float32Array {
  const alpha = new Float32Array(w * h);
  if (featherPx <= 0) {
    for (let i = 0; i < w * h; i++) alpha[i] = mask[i] ? 1 : 0;
    return alpha;
  }

  const dist = new Float32Array(w * h);
  dist.fill(1e6);
  const queue: number[] = [];

  const y0 = Math.max(1, bounds.minY - 1);
  const y1 = Math.min(h - 2, bounds.maxY + 1);
  const x0 = Math.max(1, bounds.minX - 1);
  const x1 = Math.min(w - 2, bounds.maxX + 1);

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const idx = y * w + x;
      if (!mask[idx]) {
        dist[idx] = 0;
        if (mask[idx - 1] || mask[idx + 1] || mask[idx - w] || mask[idx + w]) {
          queue.push(idx);
        }
      }
    }
  }

  let head = 0;
  const maxD = featherPx + 1.5;
  while (head < queue.length) {
    const idx = queue[head++];
    const d0 = dist[idx];
    if (d0 >= maxD) continue;
    const x = idx % w;
    const y = (idx - x) / w;
    const neighbors = [
      x > 0 ? idx - 1 : -1,
      x < w - 1 ? idx + 1 : -1,
      y > 0 ? idx - w : -1,
      y < h - 1 ? idx + w : -1,
    ];
    for (let k = 0; k < 4; k++) {
      const nIdx = neighbors[k];
      if (nIdx < 0 || !mask[nIdx]) continue;
      if (d0 + 1 < dist[nIdx]) {
        dist[nIdx] = d0 + 1;
        queue.push(nIdx);
      }
    }
  }

  for (let y = bounds.minY; y <= bounds.maxY; y++) {
    for (let x = bounds.minX; x <= bounds.maxX; x++) {
      const idx = y * w + x;
      if (!mask[idx]) continue;
      const t = Math.min(1, dist[idx] / Math.max(1, featherPx));
      // Smoothstep curve for invisible transition
      alpha[idx] = t * t * (3 - 2 * t);
    }
  }

  return alpha;
}

/**
 * Seamless Frequency-Separated Texture Synthesis Inpainting:
 * 1) Reconstructs smooth illumination/color gradients via harmonic interpolation.
 * 2) Onion-peels inward from highest-structure boundary pixels first (isophote priority).
 * 3) Matches clean surrounding patches via mean-removed texture + gradient error so patches
 *    match structure even across gradual lighting changes.
 * 4) Transfers high-frequency texture details onto the smooth lighting field and blends
 *    overlapping patches with a smooth cosine window + local micro-grain compensation.
 */
function inpaintSeamlessTexture(
  srcData: Uint8ClampedArray,
  rawMask: Uint8Array,
  w: number,
  h: number,
  options: { expandPx: number; featherPx: number; highDetail: boolean }
): Uint8ClampedArray {
  const mask = dilateBinaryMask(rawMask, w, h, options.expandPx);
  const bounds = getMaskBounds(mask, w, h);
  const out = new Uint8ClampedArray(srcData);
  if (!bounds) return out;

  const baseFloat = buildHarmonicBase(srcData, mask, w, h, bounds);
  const featherAlpha = buildFeatherAlpha(mask, w, h, bounds, options.featherPx);

  if (!options.highDetail) {
    // Pure smooth structure fill with subtle micro-grain matching so smooth gradients stay clean
    let noiseSum = 0;
    let noiseCnt = 0;
    const ny0 = Math.max(1, bounds.minY - 8);
    const ny1 = Math.min(h - 2, bounds.maxY + 8);
    const nx0 = Math.max(1, bounds.minX - 8);
    const nx1 = Math.min(w - 2, bounds.maxX + 8);
    for (let y = ny0; y <= ny1; y += 2) {
      for (let x = nx0; x <= nx1; x += 2) {
        const idx = y * w + x;
        if (mask[idx] || mask[idx - 1] || mask[idx + 1]) continue;
        const p = idx * 4;
        const pl = (idx - 1) * 4;
        const pr = (idx + 1) * 4;
        const lap = Math.abs(srcData[p + 1] - 0.5 * (srcData[pl + 1] + srcData[pr + 1]));
        if (lap < 14) {
          noiseSum += lap;
          noiseCnt++;
        }
      }
    }
    const grainAmp = noiseCnt > 12 ? Math.min(4.5, (noiseSum / noiseCnt) * 0.85) : 0;

    for (let y = bounds.minY; y <= bounds.maxY; y++) {
      for (let x = bounds.minX; x <= bounds.maxX; x++) {
        const idx = y * w + x;
        if (!mask[idx]) continue;
        const a = featherAlpha[idx];
        const fp = idx * 3;
        const sp = idx * 4;
        const n = grainAmp > 0 ? ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 - 0.5) * 2 * grainAmp : 0;
        out[sp] = Math.max(0, Math.min(255, Math.round((baseFloat[fp] + n) * a + srcData[sp] * (1 - a))));
        out[sp + 1] = Math.max(0, Math.min(255, Math.round((baseFloat[fp + 1] + n) * a + srcData[sp + 1] * (1 - a))));
        out[sp + 2] = Math.max(0, Math.min(255, Math.round((baseFloat[fp + 2] + n) * a + srcData[sp + 2] * (1 - a))));
      }
    }
    return out;
  }

  // Adaptive patch size proportional to watermark stroke thickness (never oversized)
  const roiMaxDim = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  const patchR = Math.max(4, Math.min(8, Math.round(roiMaxDim * 0.06) + 3));
  const patchStep = Math.max(2, Math.floor(patchR * 0.65));

  const origKnown = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) origKnown[i] = mask[i] === 0 ? 1 : 0;

  // Build search candidates around the ROI where entire patch window is 100% clean original pixels
  const searchPad = Math.max(36, Math.min(130, Math.round(roiMaxDim * 1.15) + 28));
  const sMinX = Math.max(patchR, bounds.minX - searchPad);
  const sMaxX = Math.min(w - 1 - patchR, bounds.maxX + searchPad);
  const sMinY = Math.max(patchR, bounds.minY - searchPad);
  const sMaxY = Math.min(h - 1 - patchR, bounds.maxY + searchPad);

  const candStep = Math.max(2, Math.floor(Math.max(sMaxX - sMinX, sMaxY - sMinY) / 48));
  const candidates: number[] = [];
  const candMeanR: number[] = [];
  const candMeanG: number[] = [];
  const candMeanB: number[] = [];

  for (let y = sMinY; y <= sMaxY; y += candStep) {
    for (let x = sMinX; x <= sMaxX; x += candStep) {
      let clean = true;
      let mr = 0;
      let mg = 0;
      let mb = 0;
      let mc = 0;
      for (let dy = -patchR; dy <= patchR && clean; dy += 2) {
        const row = (y + dy) * w;
        for (let dx = -patchR; dx <= patchR; dx += 2) {
          const nIdx = row + (x + dx);
          if (!origKnown[nIdx]) {
            clean = false;
            break;
          }
          const p = nIdx * 4;
          mr += srcData[p];
          mg += srcData[p + 1];
          mb += srcData[p + 2];
          mc++;
        }
      }
      if (clean && mc > 0) {
        candidates.push(y * w + x);
        candMeanR.push(mr / mc);
        candMeanG.push(mg / mc);
        candMeanB.push(mb / mc);
      }
    }
  }

  if (candidates.length === 0) {
    // Fallback to harmonic smooth fill if user masked almost the entire image
    for (let y = bounds.minY; y <= bounds.maxY; y++) {
      for (let x = bounds.minX; x <= bounds.maxX; x++) {
        const idx = y * w + x;
        if (!mask[idx]) continue;
        const fp = idx * 3;
        const sp = idx * 4;
        out[sp] = Math.round(baseFloat[fp]);
        out[sp + 1] = Math.round(baseFloat[fp + 1]);
        out[sp + 2] = Math.round(baseFloat[fp + 2]);
      }
    }
    return out;
  }

  // Accumulated detail canvas (overlapping frequency-separated synthesis + smooth weights)
  const accR = new Float32Array(w * h);
  const accG = new Float32Array(w * h);
  const accB = new Float32Array(w * h);
  const accW = new Float32Array(w * h);

  // Build onion-peel layer distance so boundary patches synthesize inward in proper order
  const peelLayer = new Int32Array(w * h);
  peelLayer.fill(-1);
  const peelQueue: number[] = [];
  for (let y = bounds.minY; y <= bounds.maxY; y++) {
    for (let x = bounds.minX; x <= bounds.maxX; x++) {
      const idx = y * w + x;
      if (!mask[idx]) continue;
      if (
        (x > 0 && !mask[idx - 1]) ||
        (x < w - 1 && !mask[idx + 1]) ||
        (y > 0 && !mask[idx - w]) ||
        (y < h - 1 && !mask[idx + w])
      ) {
        peelLayer[idx] = 1;
        peelQueue.push(idx);
      }
    }
  }
  let qh = 0;
  while (qh < peelQueue.length) {
    const idx = peelQueue[qh++];
    const layer = peelLayer[idx];
    const x = idx % w;
    const y = (idx - x) / w;
    const nbrs = [
      x > 0 ? idx - 1 : -1,
      x < w - 1 ? idx + 1 : -1,
      y > 0 ? idx - w : -1,
      y < h - 1 ? idx + w : -1,
    ];
    for (let k = 0; k < 4; k++) {
      const nIdx = nbrs[k];
      if (nIdx >= 0 && mask[nIdx] && peelLayer[nIdx] < 0) {
        peelLayer[nIdx] = layer + 1;
        peelQueue.push(nIdx);
      }
    }
  }

  // Collect grid patch centers covering the mask, ordered from outer peel layer inward + stronger boundary structure first
  interface TargetCenter {
    x: number;
    y: number;
    layer: number;
    grad: number;
  }
  const targets: TargetCenter[] = [];
  for (let y = bounds.minY; y <= bounds.maxY; y += patchStep) {
    for (let x = bounds.minX; x <= bounds.maxX; x += patchStep) {
      const idx = y * w + x;
      if (!mask[idx]) continue;
      // Compute local harmonic structure gradient to prioritize crisp edges first
      const xl = Math.max(0, x - 1);
      const xr = Math.min(w - 1, x + 1);
      const yu = Math.max(0, y - 1);
      const yd = Math.min(h - 1, y + 1);
      const gx =
        Math.abs(baseFloat[(y * w + xr) * 3] - baseFloat[(y * w + xl) * 3]) +
        Math.abs(baseFloat[(y * w + xr) * 3 + 1] - baseFloat[(y * w + xl) * 3 + 1]);
      const gy =
        Math.abs(baseFloat[(yd * w + x) * 3] - baseFloat[(yu * w + x) * 3]) +
        Math.abs(baseFloat[(yd * w + x) * 3 + 1] - baseFloat[(yu * w + x) * 3 + 1]);
      targets.push({
        x,
        y,
        layer: Math.max(1, peelLayer[idx]),
        grad: gx + gy,
      });
    }
  }

  targets.sort((a, b) => {
    const bucketA = Math.floor(a.layer / Math.max(2, patchStep));
    const bucketB = Math.floor(b.layer / Math.max(2, patchStep));
    if (bucketA !== bucketB) return bucketA - bucketB;
    return b.grad - a.grad;
  });

  // Track which pixels currently have reliable color (either original clean or already synthesized)
  const synthState = new Uint8Array(origKnown);
  const workRGB = new Float32Array(w * h * 3);
  for (let y = Math.max(0, bounds.minY - searchPad); y <= Math.min(h - 1, bounds.maxY + searchPad); y++) {
    for (let x = Math.max(0, bounds.minX - searchPad); x <= Math.min(w - 1, bounds.maxX + searchPad); x++) {
      const idx = y * w + x;
      const fp = idx * 3;
      if (origKnown[idx]) {
        const sp = idx * 4;
        workRGB[fp] = srcData[sp];
        workRGB[fp + 1] = srcData[sp + 1];
        workRGB[fp + 2] = srcData[sp + 2];
      } else {
        workRGB[fp] = baseFloat[fp];
        workRGB[fp + 1] = baseFloat[fp + 1];
        workRGB[fp + 2] = baseFloat[fp + 2];
      }
    }
  }

  // Synthesize overlapping patches
  for (let ti = 0; ti < targets.length; ti++) {
    const { x, y } = targets[ti];

    // Local mean of target neighborhood (using harmonic base + known pixels)
    let tmr = 0;
    let tmg = 0;
    let tmb = 0;
    let tmc = 0;
    for (let dy = -patchR; dy <= patchR; dy += 2) {
      const ty = y + dy;
      if (ty < 0 || ty >= h) continue;
      for (let dx = -patchR; dx <= patchR; dx += 2) {
        const tx = x + dx;
        if (tx < 0 || tx >= w) continue;
        const fp = (ty * w + tx) * 3;
        tmr += workRGB[fp];
        tmg += workRGB[fp + 1];
        tmb += workRGB[fp + 2];
        tmc++;
      }
    }
    const targetMeanR = tmc > 0 ? tmr / tmc : baseFloat[(y * w + x) * 3];
    const targetMeanG = tmc > 0 ? tmg / tmc : baseFloat[(y * w + x) * 3 + 1];
    const targetMeanB = tmc > 0 ? tmb / tmc : baseFloat[(y * w + x) * 3 + 2];

    let bestCandIdx = 0;
    let bestScore = Infinity;

    for (let ci = 0; ci < candidates.length; ci++) {
      const cIdx = candidates[ci];
      const cx = cIdx % w;
      const cy = (cIdx - cx) / w;
      const cMeanR = candMeanR[ci];
      const cMeanG = candMeanG[ci];
      const cMeanB = candMeanB[ci];

      // Slight spatial distance preference breaks ties toward immediate surroundings (matches grain & lighting scale)
      const spatialDist2 = (cx - x) * (cx - x) + (cy - y) * (cy - y);
      // Penalize huge absolute color jump lightly so dark shadows don't steal bright sky texture unless needed
      const colorBias =
        (Math.abs(targetMeanR - cMeanR) + Math.abs(targetMeanG - cMeanG) + Math.abs(targetMeanB - cMeanB)) * 0.65;

      let texErr = 0;
      let samples = 0;
      for (let dy = -patchR; dy <= patchR; dy += 2) {
        const ty = y + dy;
        const sy = cy + dy;
        if (ty < 0 || ty >= h || sy < 0 || sy >= h) continue;
        for (let dx = -patchR; dx <= patchR; dx += 2) {
          const tx = x + dx;
          const sx = cx + dx;
          if (tx < 0 || tx >= w || sx < 0 || sx >= w) continue;
          const tIdx = ty * w + tx;
          if (!synthState[tIdx]) continue;

          const tp = tIdx * 3;
          const sp = (sy * w + sx) * 4;
          // Compare zero-mean local variations (texture + structure) weighted higher for origKnown pixels
          const wPix = origKnown[tIdx] ? 1.5 : 0.85;
          const dr = workRGB[tp] - targetMeanR - (srcData[sp] - cMeanR);
          const dg = workRGB[tp + 1] - targetMeanG - (srcData[sp + 1] - cMeanG);
          const db = workRGB[tp + 2] - targetMeanB - (srcData[sp + 2] - cMeanB);
          texErr += (dr * dr + dg * dg + db * db) * wPix;
          samples += wPix;
        }
      }

      const normErr = samples > 0 ? texErr / samples : 99999;
      const totalScore = normErr + colorBias * 6 + spatialDist2 * 0.018;
      if (totalScore < bestScore) {
        bestScore = totalScore;
        bestCandIdx = ci;
      }
    }

    const bcIdx = candidates[bestCandIdx];
    const bx = bcIdx % w;
    const by = (bcIdx - bx) / w;
    const bcMeanR = candMeanR[bestCandIdx];
    const bcMeanG = candMeanG[bestCandIdx];
    const bcMeanB = candMeanB[bestCandIdx];

    // Frequency-separated detail transfer + smooth cosine spatial overlap window
    for (let dy = -patchR; dy <= patchR; dy++) {
      const ty = y + dy;
      const sy = by + dy;
      if (ty < 0 || ty >= h || sy < 0 || sy >= h) continue;
      const wy = Math.cos((dy / (patchR + 1)) * (Math.PI / 2));
      for (let dx = -patchR; dx <= patchR; dx++) {
        const tx = x + dx;
        const sx = bx + dx;
        if (tx < 0 || tx >= w || sx < 0 || sx >= w) continue;
        const tIdx = ty * w + tx;
        if (!mask[tIdx]) continue;

        const wx = Math.cos((dx / (patchR + 1)) * (Math.PI / 2));
        const pw = Math.max(0.05, wx * wx * wy * wy);

        const sp = (sy * w + sx) * 4;
        const fp = tIdx * 3;
        // High-frequency detail from real clean patch + smooth lighting field from harmonic base!
        const detailR = srcData[sp] - bcMeanR;
        const detailG = srcData[sp + 1] - bcMeanG;
        const detailB = srcData[sp + 2] - bcMeanB;

        const candValR = Math.max(0, Math.min(255, baseFloat[fp] + detailR));
        const candValG = Math.max(0, Math.min(255, baseFloat[fp + 1] + detailG));
        const candValB = Math.max(0, Math.min(255, baseFloat[fp + 2] + detailB));

        accR[tIdx] += candValR * pw;
        accG[tIdx] += candValG * pw;
        accB[tIdx] += candValB * pw;
        accW[tIdx] += pw;

        // Update working buffer immediately so deeper inward patches see real synthesized structure
        workRGB[fp] = accR[tIdx] / accW[tIdx];
        workRGB[fp + 1] = accG[tIdx] / accW[tIdx];
        workRGB[fp + 2] = accB[tIdx] / accW[tIdx];
        synthState[tIdx] = 1;
      }
    }
  }

  // Final seamless composition with boundary feathering
  for (let y = bounds.minY; y <= bounds.maxY; y++) {
    for (let x = bounds.minX; x <= bounds.maxX; x++) {
      const idx = y * w + x;
      if (!mask[idx]) continue;
      const fp = idx * 3;
      const sp = idx * 4;
      const rSyn = accW[idx] > 0 ? accR[idx] / accW[idx] : baseFloat[fp];
      const gSyn = accW[idx] > 0 ? accG[idx] / accW[idx] : baseFloat[fp + 1];
      const bSyn = accW[idx] > 0 ? accB[idx] / accW[idx] : baseFloat[fp + 2];

      const a = featherAlpha[idx];
      out[sp] = Math.max(0, Math.min(255, Math.round(rSyn * a + srcData[sp] * (1 - a))));
      out[sp + 1] = Math.max(0, Math.min(255, Math.round(gSyn * a + srcData[sp + 1] * (1 - a))));
      out[sp + 2] = Math.max(0, Math.min(255, Math.round(bSyn * a + srcData[sp + 2] * (1 - a))));
      out[sp + 3] = 255;
    }
  }

  return out;
}

/**
 * Local Multi-Tone Unblending for semi-transparent watermarks:
 * Estimates the exact clean background color per pixel via harmonic diffusion
 * instead of a single global average, then cancels only the watermark tint/alpha
 * while keeping underlying background detail & natural grain intact.
 */
function neutralizeSemiTransparentWatermark(
  srcData: Uint8ClampedArray,
  rawMask: Uint8Array,
  w: number,
  h: number,
  strengthPct: number,
  expandPx: number,
  featherPx: number
): Uint8ClampedArray {
  const mask = dilateBinaryMask(rawMask, w, h, expandPx);
  const bounds = getMaskBounds(mask, w, h);
  const out = new Uint8ClampedArray(srcData);
  if (!bounds) return out;

  const bgFloat = buildHarmonicBase(srcData, mask, w, h, bounds);
  const featherAlpha = buildFeatherAlpha(mask, w, h, bounds, Math.max(2, featherPx));

  // Detect dominant watermark tint (white / black / colored logo) relative to local harmonic background
  let sumDeltaR = 0;
  let sumDeltaG = 0;
  let sumDeltaB = 0;
  let strongCount = 0;

  for (let y = bounds.minY; y <= bounds.maxY; y++) {
    for (let x = bounds.minX; x <= bounds.maxX; x++) {
      const idx = y * w + x;
      if (!mask[idx]) continue;
      const sp = idx * 4;
      const fp = idx * 3;
      const dr = srcData[sp] - bgFloat[fp];
      const dg = srcData[sp + 1] - bgFloat[fp + 1];
      const db = srcData[sp + 2] - bgFloat[fp + 2];
      const mag = Math.hypot(dr, dg, db);
      if (mag > 12) {
        sumDeltaR += dr;
        sumDeltaG += dg;
        sumDeltaB += db;
        strongCount++;
      }
    }
  }

  if (strongCount === 0) return out;

  const avgDeltaLum = (sumDeltaR * 0.299 + sumDeltaG * 0.587 + sumDeltaB * 0.114) / strongCount;
  const isLight = avgDeltaLum >= 0;
  // Estimate watermark base color (e.g., white 255 or dark 0, tinted slightly toward detected color)
  const avgMag = Math.max(1, Math.hypot(sumDeltaR / strongCount, sumDeltaG / strongCount, sumDeltaB / strongCount));
  const wmR = isLight
    ? Math.min(255, Math.max(210, 235 + (sumDeltaR / strongCount / avgMag) * 20))
    : Math.max(0, Math.min(45, 20 + (sumDeltaR / strongCount / avgMag) * 20));
  const wmG = isLight
    ? Math.min(255, Math.max(210, 235 + (sumDeltaG / strongCount / avgMag) * 20))
    : Math.max(0, Math.min(45, 20 + (sumDeltaG / strongCount / avgMag) * 20));
  const wmB = isLight
    ? Math.min(255, Math.max(210, 235 + (sumDeltaB / strongCount / avgMag) * 20))
    : Math.max(0, Math.min(45, 20 + (sumDeltaB / strongCount / avgMag) * 20));

  const strengthScale = strengthPct / 100;

  for (let y = bounds.minY; y <= bounds.maxY; y++) {
    for (let x = bounds.minX; x <= bounds.maxX; x++) {
      const idx = y * w + x;
      if (!mask[idx]) continue;
      const sp = idx * 4;
      const fp = idx * 3;

      const br = bgFloat[fp];
      const bg = bgFloat[fp + 1];
      const bb = bgFloat[fp + 2];

      // Estimate per-channel implied watermark alpha using local harmonic background
      const alphaR = Math.abs(wmR - br) > 12 ? (srcData[sp] - br) / (wmR - br) : 0;
      const alphaG = Math.abs(wmG - bg) > 12 ? (srcData[sp + 1] - bg) / (wmG - bg) : 0;
      const alphaB = Math.abs(wmB - bb) > 12 ? (srcData[sp + 2] - bb) / (wmB - bb) : 0;

      const rawAlpha = Math.max(0, (alphaR * 0.3 + alphaG * 0.5 + alphaB * 0.2) * strengthScale);
      if (rawAlpha > 0.03) {
        const localAlpha = Math.min(0.82, rawAlpha);
        const denom = Math.max(0.18, 1 - localAlpha);

        const unR = (srcData[sp] - localAlpha * wmR) / denom;
        const unG = (srcData[sp + 1] - localAlpha * wmG) / denom;
        const unB = (srcData[sp + 2] - localAlpha * wmB) / denom;

        // Blend extreme unblending overshoot smoothly with local harmonic background to prevent noise spikes
        const stability = Math.min(1, localAlpha * 0.9);
        const recR = unR * (1 - stability * 0.35) + br * (stability * 0.35);
        const recG = unG * (1 - stability * 0.35) + bg * (stability * 0.35);
        const recB = unB * (1 - stability * 0.35) + bb * (stability * 0.35);

        const fa = featherAlpha[idx];
        out[sp] = Math.max(0, Math.min(255, Math.round(recR * fa + srcData[sp] * (1 - fa))));
        out[sp + 1] = Math.max(0, Math.min(255, Math.round(recG * fa + srcData[sp + 1] * (1 - fa))));
        out[sp + 2] = Math.max(0, Math.min(255, Math.round(recB * fa + srcData[sp + 2] * (1 - fa))));
      }
    }
  }

  return out;
}

export default function ImageWatermarkRemover() {
  const [hasImage, setHasImage] = useState(false);
  useToolWindowMode(hasImage);
  const [fileName, setFileName] = useState('cleaned-image');
  const [imgSize, setImgSize] = useState({ w: 0, h: 0 });
  const [toolMode, setToolMode] = useState<ToolMode>('brush');
  const [method, setMethod] = useState<RemovalMethod>('seamless-texture');
  const [brushSize, setBrushSize] = useState(26);
  const [expandEdgePx, setExpandEdgePx] = useState(2);
  const [featherPx, setFeatherPx] = useState(3);
  const [alphaStrength, setAlphaStrength] = useState(105);
  const [zoom, setZoom] = useState(1);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [splitCompare, setSplitCompare] = useState(false);
  const [splitPct, setSplitPct] = useState(50);
  const [processing, setProcessing] = useState(false);
  const [maskCount, setMaskCount] = useState(0);
  const [cloneSource, setCloneSource] = useState<{ x: number; y: number } | null>(null);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [historyLen, setHistoryLen] = useState(0);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const displayCanvasRef = useRef<HTMLCanvasElement>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const originalDataRef = useRef<ImageData | null>(null);
  const historyRef = useRef<ImageData[]>([]);
  const rectStartRef = useRef<{ x: number; y: number } | null>(null);
  const rectPreviewRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const paintingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const cloneOffsetRef = useRef<{ dx: number; dy: number } | null>(null);
  const cloneBufferRef = useRef<ImageData | null>(null);

  const redrawComposite = () => {
    const canvas = displayCanvasRef.current;
    if (!canvas || historyRef.current.length === 0 || historyIndex < 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const currentData = historyRef.current[historyIndex];
    const origData = originalDataRef.current;

    if (compareOriginal && origData) {
      ctx.putImageData(origData, 0, 0);
      return;
    }

    ctx.putImageData(currentData, 0, 0);

    if (splitCompare && origData) {
      const splitX = Math.round((canvas.width * splitPct) / 100);
      const off = document.createElement('canvas');
      off.width = canvas.width;
      off.height = canvas.height;
      off.getContext('2d')?.putImageData(origData, 0, 0);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, splitX, canvas.height);
      ctx.clip();
      ctx.drawImage(off, 0, 0);
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(2, Math.round(canvas.width / 350));
      ctx.beginPath();
      ctx.moveTo(splitX, 0);
      ctx.lineTo(splitX, canvas.height);
      ctx.stroke();
      ctx.restore();
    }

    if (maskCanvasRef.current) {
      ctx.save();
      ctx.globalAlpha = 0.42;
      ctx.drawImage(maskCanvasRef.current, 0, 0);
      ctx.restore();
    }

    if (rectPreviewRef.current) {
      const r = rectPreviewRef.current;
      ctx.save();
      ctx.fillStyle = 'rgba(232, 80, 26, 0.32)';
      ctx.strokeStyle = '#e8501a';
      ctx.lineWidth = Math.max(2, Math.round(canvas.width / 350));
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.restore();
    }

    if ((toolMode === 'clone' || toolMode === 'heal') && cloneSource) {
      ctx.save();
      ctx.strokeStyle = toolMode === 'heal' ? '#8b5cf6' : '#10b981';
      ctx.lineWidth = Math.max(2, Math.round(canvas.width / 300));
      ctx.beginPath();
      ctx.arc(cloneSource.x, cloneSource.y, Math.max(8, brushSize / 2), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  };

  useEffect(() => {
    redrawComposite();
  });

  const updateMaskStats = () => {
    const mc = maskCanvasRef.current;
    if (!mc) {
      setMaskCount(0);
      return;
    }
    const ctx = mc.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const d = ctx.getImageData(0, 0, mc.width, mc.height).data;
    let count = 0;
    for (let i = 3; i < d.length; i += 16) {
      if (d[i] > 20) count++;
    }
    setMaskCount(count);
  };

  const handleFile = (file: File | undefined | null) => {
    if (!file || !file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;

      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const oCtx = off.getContext('2d', { willReadFrequently: true });
      if (!oCtx) return;
      oCtx.drawImage(img, 0, 0, w, h);
      const imgData = oCtx.getImageData(0, 0, w, h);

      const mc = document.createElement('canvas');
      mc.width = w;
      mc.height = h;
      maskCanvasRef.current = mc;

      originalDataRef.current = imgData;
      historyRef.current = [new ImageData(new Uint8ClampedArray(imgData.data), w, h)];
      setHistoryIndex(0);
      setHistoryLen(1);
      setImgSize({ w, h });
      setFileName(file.name.replace(/\.[^.]+$/, '') || 'cleaned-image');
      setHasImage(true);
      setMaskCount(0);
      setCloneSource(null);
      setSplitCompare(false);
      setZoom(1);
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = displayCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const drawMaskStroke = (from: { x: number; y: number }, to: { x: number; y: number }, erase: boolean) => {
    const mc = maskCanvasRef.current;
    if (!mc) return;
    const ctx = mc.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = brushSize;
    if (erase) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = '#e8501a';
    }
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.restore();
    redrawComposite();
  };

  const applyCloneOrHealAt = (pt: { x: number; y: number }, workData: ImageData, healMode: boolean) => {
    if (!cloneOffsetRef.current) return;
    const r = Math.max(3, Math.round(brushSize / 2));
    const w = workData.width;
    const h = workData.height;
    const d = workData.data;
    const srcSnap = historyRef.current[historyIndex].data;

    let srcMeanR = 0;
    let srcMeanG = 0;
    let srcMeanB = 0;
    let dstMeanR = 0;
    let dstMeanG = 0;
    let dstMeanB = 0;

    if (healMode) {
      // Measure local lighting offset between source patch & destination patch so healing auto-matches brightness/tint
      let cnt = 0;
      for (let dy = -r; dy <= r; dy += 2) {
        const ty = Math.round(pt.y + dy);
        const sy = Math.round(pt.y + cloneOffsetRef.current.dy + dy);
        if (ty < 0 || ty >= h || sy < 0 || sy >= h) continue;
        for (let dx = -r; dx <= r; dx += 2) {
          if (dx * dx + dy * dy > r * r) continue;
          const tx = Math.round(pt.x + dx);
          const sx = Math.round(pt.x + cloneOffsetRef.current.dx + dx);
          if (tx < 0 || tx >= w || sx < 0 || sx >= w) continue;
          const sp = (sy * w + sx) * 4;
          const tp = (ty * w + tx) * 4;
          srcMeanR += srcSnap[sp];
          srcMeanG += srcSnap[sp + 1];
          srcMeanB += srcSnap[sp + 2];
          dstMeanR += d[tp];
          dstMeanG += d[tp + 1];
          dstMeanB += d[tp + 2];
          cnt++;
        }
      }
      if (cnt > 0) {
        srcMeanR /= cnt;
        srcMeanG /= cnt;
        srcMeanB /= cnt;
        dstMeanR /= cnt;
        dstMeanG /= cnt;
        dstMeanB /= cnt;
      }
    }

    const shiftR = healMode ? dstMeanR - srcMeanR : 0;
    const shiftG = healMode ? dstMeanG - srcMeanG : 0;
    const shiftB = healMode ? dstMeanB - srcMeanB : 0;

    for (let dy = -r; dy <= r; dy++) {
      const ty = Math.round(pt.y + dy);
      const sy = Math.round(pt.y + cloneOffsetRef.current.dy + dy);
      if (ty < 0 || ty >= h || sy < 0 || sy >= h) continue;
      for (let dx = -r; dx <= r; dx++) {
        const dist2 = dx * dx + dy * dy;
        if (dist2 > r * r) continue;
        const tx = Math.round(pt.x + dx);
        const sx = Math.round(pt.x + cloneOffsetRef.current.dx + dx);
        if (tx < 0 || tx >= w || sx < 0 || sx >= w) continue;

        const normD = Math.sqrt(dist2) / r;
        const feather = Math.max(0, Math.min(1, Math.cos(normD * (Math.PI / 2)) * 1.15));
        const tp = (ty * w + tx) * 4;
        const sp = (sy * w + sx) * 4;

        const sR = Math.max(0, Math.min(255, srcSnap[sp] + shiftR));
        const sG = Math.max(0, Math.min(255, srcSnap[sp + 1] + shiftG));
        const sB = Math.max(0, Math.min(255, srcSnap[sp + 2] + shiftB));

        d[tp] = Math.round(sR * feather + d[tp] * (1 - feather));
        d[tp + 1] = Math.round(sG * feather + d[tp + 1] * (1 - feather));
        d[tp + 2] = Math.round(sB * feather + d[tp + 2] * (1 - feather));
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!hasImage || compareOriginal) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);

    if (toolMode === 'clone' || toolMode === 'heal') {
      if (e.altKey || !cloneSource) {
        setCloneSource(pt);
        return;
      }
      paintingRef.current = true;
      cloneOffsetRef.current = { dx: cloneSource.x - pt.x, dy: cloneSource.y - pt.y };
      const cur = historyRef.current[historyIndex];
      cloneBufferRef.current = new ImageData(new Uint8ClampedArray(cur.data), cur.width, cur.height);
      applyCloneOrHealAt(pt, cloneBufferRef.current, toolMode === 'heal');
      displayCanvasRef.current?.getContext('2d')?.putImageData(cloneBufferRef.current, 0, 0);
      return;
    }

    if (toolMode === 'rect') {
      rectStartRef.current = pt;
      rectPreviewRef.current = { x: pt.x, y: pt.y, w: 0, h: 0 };
      redrawComposite();
      return;
    }

    paintingRef.current = true;
    lastPointRef.current = pt;
    drawMaskStroke(pt, pt, toolMode === 'eraser');
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!hasImage) return;
    const pt = getCanvasPoint(e);

    if ((toolMode === 'clone' || toolMode === 'heal') && paintingRef.current && cloneBufferRef.current) {
      applyCloneOrHealAt(pt, cloneBufferRef.current, toolMode === 'heal');
      displayCanvasRef.current?.getContext('2d')?.putImageData(cloneBufferRef.current, 0, 0);
      return;
    }

    if (toolMode === 'rect' && rectStartRef.current) {
      const sx = rectStartRef.current.x;
      const sy = rectStartRef.current.y;
      rectPreviewRef.current = {
        x: Math.min(sx, pt.x),
        y: Math.min(sy, pt.y),
        w: Math.abs(pt.x - sx),
        h: Math.abs(pt.y - sy),
      };
      redrawComposite();
      return;
    }

    if (paintingRef.current && lastPointRef.current) {
      drawMaskStroke(lastPointRef.current, pt, toolMode === 'eraser');
      lastPointRef.current = pt;
    }
  };

  const handlePointerUp = () => {
    if ((toolMode === 'clone' || toolMode === 'heal') && paintingRef.current && cloneBufferRef.current) {
      const nextHistory = historyRef.current.slice(0, historyIndex + 1);
      nextHistory.push(cloneBufferRef.current);
      historyRef.current = nextHistory;
      setHistoryIndex(nextHistory.length - 1);
      setHistoryLen(nextHistory.length);
      cloneBufferRef.current = null;
      paintingRef.current = false;
      return;
    }

    if (toolMode === 'rect' && rectPreviewRef.current) {
      const mc = maskCanvasRef.current;
      const r = rectPreviewRef.current;
      if (mc && r.w > 2 && r.h > 2) {
        const ctx = mc.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#e8501a';
          ctx.fillRect(r.x, r.y, r.w, r.h);
        }
      }
      rectStartRef.current = null;
      rectPreviewRef.current = null;
      updateMaskStats();
      redrawComposite();
      return;
    }

    if (paintingRef.current) {
      paintingRef.current = false;
      lastPointRef.current = null;
      updateMaskStats();
    }
  };

  const clearMask = () => {
    const mc = maskCanvasRef.current;
    if (!mc) return;
    const ctx = mc.getContext('2d');
    ctx?.clearRect(0, 0, mc.width, mc.height);
    setMaskCount(0);
    redrawComposite();
  };

  const applyRemoval = async () => {
    const mc = maskCanvasRef.current;
    if (!mc || historyIndex < 0 || maskCount === 0) return;
    setProcessing(true);

    await new Promise((r) => window.setTimeout(r, 25));

    try {
      const current = historyRef.current[historyIndex];
      const w = current.width;
      const h = current.height;
      const mCtx = mc.getContext('2d', { willReadFrequently: true });
      if (!mCtx) return;

      const mData = mCtx.getImageData(0, 0, w, h).data;
      const mask = new Uint8Array(w * h);
      let any = false;
      for (let i = 0; i < w * h; i++) {
        if (mData[i * 4 + 3] > 20) {
          mask[i] = 1;
          any = true;
        }
      }
      if (!any) return;

      let resultBytes: Uint8ClampedArray;
      if (method === 'semi-transparent') {
        resultBytes = neutralizeSemiTransparentWatermark(
          current.data,
          mask,
          w,
          h,
          alphaStrength,
          expandEdgePx,
          featherPx
        );
      } else {
        resultBytes = inpaintSeamlessTexture(current.data, mask, w, h, {
          expandPx: expandEdgePx,
          featherPx,
          highDetail: method === 'seamless-texture',
        });
      }

      const nextImg = new ImageData(new Uint8ClampedArray(resultBytes), w, h);
      const nextHist = historyRef.current.slice(0, historyIndex + 1);
      nextHist.push(nextImg);
      historyRef.current = nextHist;
      setHistoryIndex(nextHist.length - 1);
      setHistoryLen(nextHist.length);

      mCtx.clearRect(0, 0, w, h);
      setMaskCount(0);
    } finally {
      setProcessing(false);
    }
  };

  const handleDownload = (fmt: 'png' | 'jpeg' | 'webp') => {
    if (historyIndex < 0) return;
    const active = historyRef.current[historyIndex];
    const c = document.createElement('canvas');
    c.width = active.width;
    c.height = active.height;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.putImageData(active, 0, 0);
    const mime = fmt === 'jpeg' ? 'image/jpeg' : fmt === 'webp' ? 'image/webp' : 'image/png';
    const url = c.toDataURL(mime, 0.96);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName}-no-watermark.${fmt === 'jpeg' ? 'jpg' : fmt}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {!hasImage ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFile(false);
            handleFile(e.dataTransfer.files?.[0]);
          }}
          className={`w-full max-w-lg mx-auto border-2 border-dashed rounded-2xl px-5 py-7 text-center transition-all cursor-pointer relative group ${
            isDraggingFile
              ? 'border-accent bg-accent/10'
              : 'border-border bg-bg-secondary/35 hover:border-accent/60 hover:bg-bg-secondary/60'
          }`}
        >
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              handleFile(e.target.files?.[0]);
              e.target.value = '';
            }}
            aria-label="Upload image to remove watermark"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div className="flex flex-col items-center">
            <div className="w-11 h-11 bg-accent/10 text-accent rounded-xl mb-3 flex items-center justify-center group-hover:scale-105 transition-transform">
              <Sparkles className="w-5 h-5" />
            </div>
            <p className="font-bold text-base text-text-primary mb-1">
              Select or Drop an Image
            </p>
            <p className="text-text-muted text-xs mb-3.5">
              Paint over text watermarks, logos, timestamps, or objects — seamless texture-matched fill leaves zero smudge or patch marks
            </p>
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent group-hover:bg-accent-hover text-white text-sm font-semibold shadow-sm transition-colors">
              <Upload className="w-4 h-4" /> Select Image
            </span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-start">
          {/* Right Controls (Scrollable) */}
          <div className="lg:col-span-4 bg-surface border border-border rounded-xl p-3 sm:p-4 space-y-3 shadow-sm order-2 lg:order-2 settings-scroll-pane">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-accent" /> Removal Tools
            </h3>

            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'brush', label: 'Brush Mask', icon: Brush },
                { id: 'rect', label: 'Box Select', icon: Square },
                { id: 'eraser', label: 'Erase Mask', icon: Eraser },
                { id: 'heal', label: 'Healing Brush', icon: Wand2 },
                { id: 'clone', label: 'Clone Stamp', icon: Pipette },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setToolMode(t.id as ToolMode)}
                    className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-all ${
                      toolMode === t.id
                        ? 'border-accent bg-accent/10 text-accent'
                        : 'border-border bg-bg-secondary/40 text-text-primary'
                    } ${t.id === 'clone' ? 'col-span-2' : ''}`}
                  >
                    <Icon className="w-4 h-4 shrink-0" /> {t.label}
                  </button>
                );
              })}
            </div>

            {(toolMode === 'clone' || toolMode === 'heal') && (
              <div className="rounded-xl border border-purple-500/30 bg-purple-500/10 p-2.5 text-xs text-purple-700 dark:text-purple-300 flex items-center justify-between gap-2">
                <span>
                  {cloneSource
                    ? toolMode === 'heal'
                      ? 'Source set! Paint over spot — lighting auto-matches target (Alt+Click to re-pick).'
                      : 'Source set! Drag over watermark to clone (Alt+Click to re-pick).'
                    : 'Click a clean matching texture area first to set source.'}
                </span>
                {cloneSource && (
                  <button
                    type="button"
                    onClick={() => setCloneSource(null)}
                    className="underline font-bold shrink-0"
                  >
                    Re-pick
                  </button>
                )}
              </div>
            )}

            <div>
              <label className="fl flex justify-between text-xs mb-1">
                <span>Brush Size</span>
                <span>{brushSize}px</span>
              </label>
              <input
                type="range"
                min={6}
                max={120}
                value={brushSize}
                onChange={(e) => setBrushSize(Number(e.target.value))}
                className="w-full accent-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label className="fl">Removal Engine</label>
              <select
                className="fi w-full text-xs font-medium"
                value={method}
                onChange={(e) => setMethod(e.target.value as RemovalMethod)}
              >
                <option value="seamless-texture">Seamless Texture Synthesis (Best — Photos, Skin, Grass, Fabric)</option>
                <option value="structure-blend">Smooth Gradient & Harmonic Fill (Sky, Solid Walls, Paper)</option>
                <option value="semi-transparent">Local Multi-Tone Watermark Unblend (Faint Logos/Text)</option>
              </select>
            </div>

            <div className="rounded-xl border border-border bg-bg-secondary/35 p-3 space-y-2.5">
              <div className="text-[11px] font-bold text-text-secondary flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-accent" /> Seamless Edge Matching
              </div>
              <div>
                <label className="fl flex justify-between text-[11px] mb-1">
                  <span>Edge Halo Auto-Expand</span>
                  <span>+{expandEdgePx}px</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={5}
                  value={expandEdgePx}
                  onChange={(e) => setExpandEdgePx(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
              <div>
                <label className="fl flex justify-between text-[11px] mb-1">
                  <span>Boundary Feather Blend</span>
                  <span>{featherPx}px</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={8}
                  value={featherPx}
                  onChange={(e) => setFeatherPx(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
              {method === 'semi-transparent' && (
                <div>
                  <label className="fl flex justify-between text-[11px] mb-1">
                    <span>Unblend Strength</span>
                    <span>{alphaStrength}%</span>
                  </label>
                  <input
                    type="range"
                    min={40}
                    max={170}
                    value={alphaStrength}
                    onChange={(e) => setAlphaStrength(Number(e.target.value))}
                    className="w-full accent-accent"
                  />
                </div>
              )}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void applyRemoval()}
                disabled={processing || maskCount === 0}
                className="btn bp flex-1 gap-2"
              >
                {processing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {processing ? 'Matching...' : 'Remove Seamlessly'}
              </button>
              <button
                type="button"
                onClick={clearMask}
                disabled={maskCount === 0}
                title="Clear painted mask"
                className="btn bs px-3"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                disabled={historyIndex <= 0}
                onClick={() => setHistoryIndex((i) => Math.max(0, i - 1))}
                className="btn bs text-xs gap-1"
              >
                <Undo2 className="w-3.5 h-3.5" /> Undo
              </button>
              <button
                type="button"
                disabled={historyIndex >= historyLen - 1}
                onClick={() => setHistoryIndex((i) => Math.min(historyLen - 1, i + 1))}
                className="btn bs text-xs gap-1"
              >
                <Redo2 className="w-3.5 h-3.5" /> Redo
              </button>
              <button
                type="button"
                onPointerDown={() => setCompareOriginal(true)}
                onPointerUp={() => setCompareOriginal(false)}
                onPointerLeave={() => setCompareOriginal(false)}
                className="btn bs text-xs gap-1"
              >
                <Eye className="w-3.5 h-3.5" /> Hold Orig
              </button>
            </div>

            {historyIndex > 0 && (
              <div className="rounded-xl border border-border bg-bg-secondary/35 p-2.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold">Before / After Split Check</span>
                  <button
                    type="button"
                    onClick={() => setSplitCompare((v) => !v)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                      splitCompare ? 'border-accent bg-accent text-white' : 'border-border bg-surface text-text-secondary'
                    }`}
                  >
                    {splitCompare ? 'On' : 'Off'}
                  </button>
                </div>
                {splitCompare && (
                  <input
                    type="range"
                    min={5}
                    max={95}
                    value={splitPct}
                    onChange={(e) => setSplitPct(Number(e.target.value))}
                    className="w-full accent-accent"
                  />
                )}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 pt-1">
              <button type="button" onClick={() => handleDownload('png')} className="btn bp text-xs gap-1">
                <Download className="w-3.5 h-3.5" /> PNG
              </button>
              <button type="button" onClick={() => handleDownload('jpeg')} className="btn bs text-xs gap-1">
                <Download className="w-3.5 h-3.5" /> JPG
              </button>
              <button type="button" onClick={() => handleDownload('webp')} className="btn bs text-xs gap-1">
                <Download className="w-3.5 h-3.5" /> WebP
              </button>
            </div>
          </div>

          {/* Left Interactive Canvas (Pinned) */}
          <div className="lg:col-span-8 bg-surface border border-border rounded-lg p-2 sm:p-2.5 flex flex-col gap-2 shadow-sm order-1 lg:order-1 preview-sticky-pane">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-text-secondary">
                {imgSize.w} × {imgSize.h} px • {maskCount > 0 ? 'Mask ready — click Remove Seamlessly' : 'Highlight watermark tightly for best match'}
              </span>
              <div className="flex items-center gap-2">
                <div className="flex items-center bg-bg-secondary border border-border rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.1, Math.round((z - (z <= 0.5 ? 0.1 : 0.25)) * 100) / 100))}
                    className="p-1.5 rounded hover:bg-surface"
                    aria-label="Zoom out"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 text-xs font-semibold">{Math.round(zoom * 100)}%</span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(5, Math.round((z + (z < 0.5 ? 0.1 : 0.25)) * 100) / 100))}
                    className="p-1.5 rounded hover:bg-surface"
                    aria-label="Zoom in"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setHasImage(false);
                    historyRef.current = [];
                    originalDataRef.current = null;
                    setHistoryIndex(-1);
                    setHistoryLen(0);
                  }}
                  className="btn bs px-3 py-1.5 text-xs gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> New Image
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-auto bg-bg-secondary/60 rounded-lg p-1.5 sm:p-2 flex items-center justify-center">
              <div
                style={{
                  width: zoom === 1 ? '100%' : `${Math.round(zoom * 100)}%`,
                  maxWidth: zoom === 1 ? '100%' : 'none',
                }}
                className="flex justify-center"
              >
                <canvas
                  ref={displayCanvasRef}
                  width={imgSize.w}
                  height={imgSize.h}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="max-w-full max-h-[calc(100dvh-9.5rem)] w-auto h-auto rounded-lg shadow-lg cursor-crosshair touch-none"
                  style={zoom > 1 ? { maxHeight: 'none', width: '100%' } : undefined}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
