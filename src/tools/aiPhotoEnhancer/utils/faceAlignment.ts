import type { FaceLandmark } from '../types';

/**
 * Canonical 5-point FFHQ 512×512 landmark template used by GFPGAN v1.4.
 * Landmark order matches OpenCV YuNet:
 *   0: right eye (viewer's left)
 *   1: left eye (viewer's right)
 *   2: nose tip
 *   3: right mouth corner (viewer's left)
 *   4: left mouth corner (viewer's right)
 */
export const FFHQ_512_TEMPLATE: readonly [number, number][] = [
  [192.98138, 239.94708],
  [318.90277, 240.1936],
  [256.63416, 314.01935],
  [201.26117, 371.41043],
  [313.08905, 371.15118],
];

export interface SimilarityTransform {
  /** Maps source -> destination: x' = a*x - b*y + tx, y' = b*x + a*y + ty */
  a: number;
  b: number;
  tx: number;
  ty: number;
}

/**
 * Closed-form least-squares 2D similarity transform (Umeyama without reflection).
 * Preserves aspect ratio and angles strictly (zero shear or stretching of faces).
 */
export function estimateSimilarityTransform(
  src: readonly FaceLandmark[],
  dst: readonly [number, number][] = FFHQ_512_TEMPLATE
): SimilarityTransform {
  const n = Math.min(src.length, dst.length);
  if (n < 2) {
    return { a: 1, b: 0, tx: 0, ty: 0 };
  }

  let meanSrcX = 0;
  let meanSrcY = 0;
  let meanDstX = 0;
  let meanDstY = 0;

  for (let i = 0; i < n; i++) {
    meanSrcX += src[i].x;
    meanSrcY += src[i].y;
    meanDstX += dst[i][0];
    meanDstY += dst[i][1];
  }
  meanSrcX /= n;
  meanSrcY /= n;
  meanDstX /= n;
  meanDstY /= n;

  let denom = 0;
  let sumA = 0;
  let sumB = 0;

  for (let i = 0; i < n; i++) {
    const sx = src[i].x - meanSrcX;
    const sy = src[i].y - meanSrcY;
    const dx = dst[i][0] - meanDstX;
    const dy = dst[i][1] - meanDstY;
    denom += sx * sx + sy * sy;
    sumA += sx * dx + sy * dy;
    sumB += sx * dy - sy * dx;
  }

  if (denom < 1e-8) {
    return { a: 1, b: 0, tx: meanDstX - meanSrcX, ty: meanDstY - meanSrcY };
  }

  const a = sumA / denom;
  const b = sumB / denom;
  const tx = meanDstX - (a * meanSrcX - b * meanSrcY);
  const ty = meanDstY - (b * meanSrcX + a * meanSrcY);

  return { a, b, tx, ty };
}

export function invertSimilarityTransform(m: SimilarityTransform): SimilarityTransform {
  const det = m.a * m.a + m.b * m.b;
  if (det < 1e-12) {
    return { a: 1, b: 0, tx: 0, ty: 0 };
  }
  const a = m.a / det;
  const b = -m.b / det;
  const tx = -(a * m.tx - b * m.ty);
  const ty = -(b * m.tx + a * m.ty);
  return { a, b, tx, ty };
}

/**
 * Warps a source canvas into an aligned 512×512 canvas using the similarity transform.
 */
export function warpFaceTo512(
  srcCanvas: HTMLCanvasElement,
  m: SimilarityTransform
): HTMLCanvasElement {
  const dst = document.createElement('canvas');
  dst.width = 512;
  dst.height = 512;
  const ctx = dst.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context unavailable for face alignment.');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // Canvas fill with edge-averaged color before drawing so out-of-frame borders stay natural
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 512, 512);
  ctx.setTransform(m.a, m.b, -m.b, m.a, m.tx, m.ty);
  ctx.drawImage(srcCanvas, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return dst;
}

/**
 * Creates a soft feathered elliptical face mask (0..255) on a 512×512 buffer
 * so the restored face blends seamlessly without visible box edges or ear/hair seams.
 */
export function buildFeatheredFaceMask(size = 512): Float32Array {
  const mask = new Float32Array(size * size);
  const cx = size * 0.5;
  const cy = size * 0.51;
  const rx = size * 0.42;
  const ry = size * 0.46;

  // Inner core where restoration applies at full strength
  const inner = 0.66;
  const outer = 0.96;

  for (let y = 0; y < size; y++) {
    const dy = (y - cy) / ry;
    // Slight margin fade along image edges
    const edgeY = Math.min(1, y / 28, (size - 1 - y) / 28);
    for (let x = 0; x < size; x++) {
      const dx = (x - cx) / rx;
      const edgeX = Math.min(1, x / 28, (size - 1 - x) / 28);
      const dist = Math.sqrt(dx * dx + dy * dy);
      let w = 0;
      if (dist <= inner) {
        w = 1;
      } else if (dist < outer) {
        const t = (dist - inner) / (outer - inner);
        // Smooth cosine falloff
        w = 0.5 * (1 + Math.cos(Math.PI * t));
      }
      mask[y * size + x] = w * Math.max(0, Math.min(1, Math.min(edgeX, edgeY)));
    }
  }
  return mask;
}
