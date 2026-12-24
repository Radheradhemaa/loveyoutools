import * as ort from 'onnxruntime-web';
import type { DetectedFace, ExecutionBackend } from '../types';
import {
  buildFeatheredFaceMask,
  estimateSimilarityTransform,
  invertSimilarityTransform,
  warpFaceTo512,
} from '../utils/faceAlignment';
import { loadModelSession, type ModelLoadProgress } from './modelLoader';

const FACE_SIZE = 512;
let cachedMask: Float32Array | null = null;

function getFeatheredMask(): Float32Array {
  if (!cachedMask) {
    cachedMask = buildFeatheredFaceMask(FACE_SIZE);
  }
  return cachedMask;
}

/**
 * Matches per-channel RGB mean & standard deviation of the restored face crop
 * to the original aligned face crop (softly weighted) so skin tone and lighting
 * never shift unnaturally.
 */
function matchColorMeanStd(
  restored: Uint8ClampedArray,
  original: Uint8ClampedArray,
  mask: Float32Array,
  blend = 0.72
): void {
  const n = FACE_SIZE * FACE_SIZE;
  let wSum = 0;
  let oSumR = 0, oSumG = 0, oSumB = 0;
  let rSumR = 0, rSumG = 0, rSumB = 0;

  for (let i = 0; i < n; i++) {
    const w = mask[i];
    if (w < 0.35) continue;
    const p = i * 4;
    wSum += w;
    oSumR += original[p] * w;
    oSumG += original[p + 1] * w;
    oSumB += original[p + 2] * w;
    rSumR += restored[p] * w;
    rSumG += restored[p + 1] * w;
    rSumB += restored[p + 2] * w;
  }

  if (wSum < 10) return;
  const oMeanR = oSumR / wSum, oMeanG = oSumG / wSum, oMeanB = oSumB / wSum;
  const rMeanR = rSumR / wSum, rMeanG = rSumG / wSum, rMeanB = rSumB / wSum;

  let oVarR = 0, oVarG = 0, oVarB = 0;
  let rVarR = 0, rVarG = 0, rVarB = 0;
  for (let i = 0; i < n; i++) {
    const w = mask[i];
    if (w < 0.35) continue;
    const p = i * 4;
    oVarR += (original[p] - oMeanR) ** 2 * w;
    oVarG += (original[p + 1] - oMeanG) ** 2 * w;
    oVarB += (original[p + 2] - oMeanB) ** 2 * w;
    rVarR += (restored[p] - rMeanR) ** 2 * w;
    rVarG += (restored[p + 1] - rMeanG) ** 2 * w;
    rVarB += (restored[p + 2] - rMeanB) ** 2 * w;
  }

  const clampRatio = (oStd: number, rStd: number) =>
    Math.max(0.75, Math.min(1.25, rStd > 1e-3 ? oStd / rStd : 1));

  const sR = 1 + (clampRatio(Math.sqrt(oVarR / wSum), Math.sqrt(rVarR / wSum)) - 1) * blend;
  const sG = 1 + (clampRatio(Math.sqrt(oVarG / wSum), Math.sqrt(rVarG / wSum)) - 1) * blend;
  const sB = 1 + (clampRatio(Math.sqrt(oVarB / wSum), Math.sqrt(rVarB / wSum)) - 1) * blend;

  const dR = (oMeanR - rMeanR * sR) * blend;
  const dG = (oMeanG - rMeanG * sG) * blend;
  const dB = (oMeanB - rMeanB * sB) * blend;

  for (let i = 0; i < n; i++) {
    const p = i * 4;
    restored[p] = Math.max(0, Math.min(255, Math.round(restored[p] * (1 - blend + sR * blend) + dR)));
    restored[p + 1] = Math.max(0, Math.min(255, Math.round(restored[p + 1] * (1 - blend + sG * blend) + dG)));
    restored[p + 2] = Math.max(0, Math.min(255, Math.round(restored[p + 2] * (1 - blend + sB * blend) + dB)));
  }
}

/**
 * Re-injects subtle natural micro-grain / skin texture from the source crop
 * so restored faces keep natural pores instead of looking smooth or plastic.
 */
function preserveNaturalSkinTexture(
  restored: Uint8ClampedArray,
  original: Uint8ClampedArray,
  strength = 0.28
): void {
  const w = FACE_SIZE;
  const h = FACE_SIZE;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      const oLuma = 0.299 * original[p] + 0.587 * original[p + 1] + 0.114 * original[p + 2];
      // 4-neighbor mean on original luminance extracts high-frequency skin micro-texture
      const pL = p - 4, pR = p + 4, pU = p - w * 4, pD = p + w * 4;
      const meanLuma =
        0.25 *
        (0.299 * (original[pL] + original[pR] + original[pU] + original[pD]) +
          0.587 * (original[pL + 1] + original[pR + 1] + original[pU + 1] + original[pD + 1]) +
          0.114 * (original[pL + 2] + original[pR + 2] + original[pU + 2] + original[pD + 2]));

      const hf = Math.max(-10, Math.min(10, oLuma - meanLuma)) * strength;
      restored[p] = Math.max(0, Math.min(255, Math.round(restored[p] + hf)));
      restored[p + 1] = Math.max(0, Math.min(255, Math.round(restored[p + 1] + hf)));
      restored[p + 2] = Math.max(0, Math.min(255, Math.round(restored[p + 2] + hf)));
    }
  }
}

export interface FaceEnhanceOptions {
  /** 0 - 100 restoration blend strength */
  strength: number;
  colorCorrection: boolean;
  skinTexturePreservation: boolean;
  preferredBackend: ExecutionBackend;
}

export interface FaceEnhanceProgress {
  faceCurrent: number;
  faceTotal: number;
  backend: 'webgpu' | 'wasm';
}

/**
 * Restores all detected faces directly on targetCanvas using GFPGAN v1.4 ONNX (512×512).
 * Each face is processed exactly once using inverse affine similarity warp + feathered mask.
 */
export async function restoreDetectedFaces(
  targetCanvas: HTMLCanvasElement,
  faces: DetectedFace[],
  options: FaceEnhanceOptions,
  signal: AbortSignal,
  onModelProgress?: (p: ModelLoadProgress) => void,
  onFaceProgress?: (p: FaceEnhanceProgress) => void
): Promise<{ facesRestored: number; backend: 'webgpu' | 'wasm' }> {
  if (!faces.length) {
    return { facesRestored: 0, backend: 'wasm' };
  }

  const { session, backend } = await loadModelSession(
    'gfpgan-1.4',
    options.preferredBackend,
    signal,
    onModelProgress
  );

  const dstCtx = targetCanvas.getContext('2d', { willReadFrequently: true });
  if (!dstCtx) throw new Error('Canvas 2D context unavailable for face restoration.');

  const mask = getFeatheredMask();
  const inputName = session.inputNames[0] || 'input';
  const outputName = session.outputNames[0] || 'output';
  // Keep restoration natural even at slider=100 by capping blend at 0.92
  const userStrength = Math.max(0, Math.min(0.92, (options.strength / 100) * 0.92));

  if (userStrength <= 0.01) {
    return { facesRestored: 0, backend };
  }

  let restoredCount = 0;

  for (let fi = 0; fi < faces.length; fi++) {
    if (signal.aborted) {
      throw new DOMException('Cancelled by user.', 'AbortError');
    }

    const face = faces[fi];
    const forward = estimateSimilarityTransform(face.landmarks);
    const inverse = invertSimilarityTransform(forward);

    // 1. Align face to canonical FFHQ 512×512 crop
    const alignedCanvas = warpFaceTo512(targetCanvas, forward);
    const alignedCtx = alignedCanvas.getContext('2d', { willReadFrequently: true });
    if (!alignedCtx) {
      alignedCanvas.width = 0;
      alignedCanvas.height = 0;
      continue;
    }
    const origImgData = alignedCtx.getImageData(0, 0, FACE_SIZE, FACE_SIZE);
    const origPixels = origImgData.data;

    // 2. Pack RGB float32 normalized to [-1, 1]
    const plane = FACE_SIZE * FACE_SIZE;
    const inputData = new Float32Array(3 * plane);
    for (let i = 0; i < plane; i++) {
      const p = i * 4;
      inputData[i] = origPixels[p] / 127.5 - 1;
      inputData[plane + i] = origPixels[p + 1] / 127.5 - 1;
      inputData[2 * plane + i] = origPixels[p + 2] / 127.5 - 1;
    }

    // 3. Run GFPGAN v1.4 ONNX inference
    const inputTensor = new ort.Tensor('float32', inputData, [1, 3, FACE_SIZE, FACE_SIZE]);
    let outputs: ort.InferenceSession.OnnxValueMapType;
    try {
      outputs = await session.run({ [inputName]: inputTensor });
    } finally {
      inputTensor.dispose?.();
    }

    const outTensor = outputs[outputName];
    if (!outTensor) {
      alignedCanvas.width = 0;
      alignedCanvas.height = 0;
      continue;
    }

    const outData = outTensor.data as Float32Array;
    const restoredImgData = alignedCtx.createImageData(FACE_SIZE, FACE_SIZE);
    const restoredPixels = restoredImgData.data;

    for (let i = 0; i < plane; i++) {
      const p = i * 4;
      const r = Math.max(0, Math.min(255, Math.round((outData[i] + 1) * 127.5)));
      const g = Math.max(0, Math.min(255, Math.round((outData[plane + i] + 1) * 127.5)));
      const b = Math.max(0, Math.min(255, Math.round((outData[2 * plane + i] + 1) * 127.5)));
      restoredPixels[p] = r;
      restoredPixels[p + 1] = g;
      restoredPixels[p + 2] = b;
      restoredPixels[p + 3] = 255;
    }
    outTensor.dispose?.();

    // 4. Preserve original skin tone & natural texture
    if (options.colorCorrection) {
      matchColorMeanStd(restoredPixels, origPixels, mask, 0.72);
    }
    if (options.skinTexturePreservation) {
      preserveNaturalSkinTexture(restoredPixels, origPixels, 0.25);
    }

    // 5. Apply feathered mask alpha scaled by userStrength so edges vanish smoothly
    for (let i = 0; i < plane; i++) {
      restoredPixels[i * 4 + 3] = Math.round(mask[i] * userStrength * 255);
    }
    alignedCtx.putImageData(restoredImgData, 0, 0);

    // 6. Warp restored face back onto targetCanvas using inverse similarity transform
    dstCtx.save();
    dstCtx.imageSmoothingEnabled = true;
    dstCtx.imageSmoothingQuality = 'high';
    dstCtx.setTransform(inverse.a, inverse.b, -inverse.b, inverse.a, inverse.tx, inverse.ty);
    dstCtx.drawImage(alignedCanvas, 0, 0);
    dstCtx.restore();

    alignedCanvas.width = 0;
    alignedCanvas.height = 0;
    restoredCount++;
    onFaceProgress?.({ faceCurrent: restoredCount, faceTotal: faces.length, backend });
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  return { facesRestored: restoredCount, backend };
}
