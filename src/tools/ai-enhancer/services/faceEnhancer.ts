import * as ort from 'onnxruntime-web/webgpu';
import type { DetectedFace, ExecutionBackend, FaceModelId } from '../types';
import {
  FFHQ_TEMPLATE_512,
  estimateSimilarityTransform,
  invertSimilarityTransform,
  matchFaceColorTone,
} from '../utils/canvasUtils';
import { loadOnnxSession, releaseFaceModelSessions, type ModelLoadProgress } from './modelLoader';
import { detectDeviceProfile, releaseCanvas, throwIfAborted, yieldToMain } from '../utils/memoryManager';

const FACE_SIZE = 512;

function createSoftFaceMask(size: number): Float32Array {
  const mask = new Float32Array(size * size);
  const cx = size * 0.5;
  const cy = size * 0.51;
  const rx = size * 0.42;
  const ry = size * 0.45;
  const inner = 0.62;

  for (let y = 0; y < size; y++) {
    const dy = (y - cy) / ry;
    for (let x = 0; x < size; x++) {
      const dx = (x - cx) / rx;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= inner) {
        mask[y * size + x] = 1;
      } else if (dist >= 1) {
        mask[y * size + x] = 0;
      } else {
        const t = (dist - inner) / (1 - inner);
        // Smoothstep feather so restored face blends seamlessly into neck/hair
        mask[y * size + x] = 1 - t * t * (3 - 2 * t);
      }
    }
  }
  return mask;
}

/**
 * Restores detected faces using genuine browser-side RestoreFormer++ INT8 or GFPGAN v1.4 FP16 ONNX inference.
 * Aligns each face via FFHQ 512×512 5-point similarity transform, preserves original skin tone & texture,
 * and blends back seamlessly onto the target canvas.
 */
export async function restoreDetectedFaces(
  targetCanvas: HTMLCanvasElement,
  faces: DetectedFace[],
  sourceWidth: number,
  sourceHeight: number,
  options: {
    modelId: FaceModelId;
    strength: number; // 0-100
    preserveSkinTexture: boolean;
    onModelProgress?: (p: ModelLoadProgress) => void;
    onFaceProgress?: (completed: number, total: number, backend: ExecutionBackend) => void;
    signal?: AbortSignal;
  }
): Promise<{
  facesRestored: number;
  backend: ExecutionBackend;
  modelLabel: string;
}> {
  if (faces.length === 0 || options.strength <= 0) {
    return { facesRestored: 0, backend: 'wasm', modelLabel: options.modelId };
  }

  throwIfAborted(options.signal);

  // Release any other heavy face model session first to avoid holding 200MB+ twice
  const keepId = options.modelId === 'gfpgan-fp16' ? 'gfpgan-v1.4-fp16' : 'restoreformer-pp-int8';
  await releaseFaceModelSessions(keepId);

  const isMobile = detectDeviceProfile().isMobile;
  const { session, backend, spec } = await loadOnnxSession(options.modelId, {
    preferWebGpu: !isMobile,
    forceWasm: isMobile,
    onProgress: options.onModelProgress,
    signal: options.signal,
  });

  throwIfAborted(options.signal);

  const targetCtx = targetCanvas.getContext('2d');
  if (!targetCtx) {
    throw new Error('Could not initialize canvas context for face blending.');
  }

  const scaleX = targetCanvas.width / Math.max(1, sourceWidth);
  const scaleY = targetCanvas.height / Math.max(1, sourceHeight);
  const softMask = createSoftFaceMask(FACE_SIZE);
  const blendStrength = Math.min(1, Math.max(0, options.strength / 100));
  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];

  const alignedCanvas = document.createElement('canvas');
  alignedCanvas.width = FACE_SIZE;
  alignedCanvas.height = FACE_SIZE;
  const alignedCtx = alignedCanvas.getContext('2d');

  const restoredCanvas = document.createElement('canvas');
  restoredCanvas.width = FACE_SIZE;
  restoredCanvas.height = FACE_SIZE;
  const restoredCtx = restoredCanvas.getContext('2d');

  if (!alignedCtx || !restoredCtx) {
    releaseCanvas(alignedCanvas);
    releaseCanvas(restoredCanvas);
    throw new Error('Could not allocate face alignment canvas.');
  }

  let facesRestored = 0;

  try {
    for (let fIdx = 0; fIdx < faces.length; fIdx++) {
      throwIfAborted(options.signal);
      const face = faces[fIdx];
      options.onFaceProgress?.(fIdx, faces.length, backend);

      // Scale 5 landmarks from source coordinate space into upscaled targetCanvas space
      const dstLandmarks = face.landmarks.map((pt) => ({
        x: pt.x * scaleX,
        y: pt.y * scaleY,
      }));

      const fwd = estimateSimilarityTransform(dstLandmarks, FFHQ_TEMPLATE_512);
      const inv = invertSimilarityTransform(fwd);

      // Warp upscaled face into canonical FFHQ 512×512 crop
      alignedCtx.save();
      alignedCtx.setTransform(1, 0, 0, 1, 0, 0);
      alignedCtx.fillStyle = '#808080';
      alignedCtx.fillRect(0, 0, FACE_SIZE, FACE_SIZE);
      alignedCtx.imageSmoothingEnabled = true;
      alignedCtx.imageSmoothingQuality = 'high';
      alignedCtx.setTransform(fwd.a, fwd.b, -fwd.b, fwd.a, fwd.tx, fwd.ty);
      alignedCtx.drawImage(targetCanvas, 0, 0);
      alignedCtx.restore();

      const alignedImg = alignedCtx.getImageData(0, 0, FACE_SIZE, FACE_SIZE);
      const refData = alignedImg.data;
      const area = FACE_SIZE * FACE_SIZE;

      // Normalize RGB [0,255] -> [-1, 1] NCHW Float32 (shared contract for RestoreFormer++ & GFPGAN v1.4)
      const tensorData = new Float32Array(3 * area);
      for (let i = 0; i < area; i++) {
        const p = i * 4;
        tensorData[i] = refData[p] / 127.5 - 1;
        tensorData[area + i] = refData[p + 1] / 127.5 - 1;
        tensorData[area * 2 + i] = refData[p + 2] / 127.5 - 1;
      }

      await yieldToMain();

      const inputTensor = new ort.Tensor('float32', tensorData, [1, 3, FACE_SIZE, FACE_SIZE]);
      let outTensor: ort.Tensor | undefined;

      try {
        const results = await session.run({ [inputName]: inputTensor }, [outputName]);
        outTensor = results[outputName];
        if (!outTensor) {
          throw new Error(`${spec.label} returned an empty output tensor.`);
        }
        await yieldToMain();

        const outData = outTensor.data as Float32Array;
        // Sanity check face tensor against NaN / pitch-black GPU glitches
        let invalidCount = 0;
        let maxVal = -1;
        const sampleStep = Math.max(1, Math.floor(area / 96));
        let sampled = 0;
        for (let i = 0; i < area; i += sampleStep) {
          const r = outData[i];
          const g = outData[area + i];
          const b = outData[area * 2 + i];
          sampled++;
          if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
            invalidCount++;
            continue;
          }
          if (r > maxVal) maxVal = r;
          if (g > maxVal) maxVal = g;
          if (b > maxVal) maxVal = b;
        }
        if (invalidCount > Math.max(2, sampled * 0.1) || maxVal < -0.96) {
          throw new Error(`${spec.label} returned a blank/invalid face tensor on ${backend.toUpperCase()}.`);
        }

        const restoredImg = restoredCtx.createImageData(FACE_SIZE, FACE_SIZE);
        const resData = restoredImg.data;

        for (let i = 0; i < area; i++) {
          const p = i * 4;
          const rRaw = outData[i];
          const gRaw = outData[area + i];
          const bRaw = outData[area * 2 + i];
          const r = ((Number.isFinite(rRaw) ? rRaw : 0) + 1) * 127.5;
          const g = ((Number.isFinite(gRaw) ? gRaw : 0) + 1) * 127.5;
          const b = ((Number.isFinite(bRaw) ? bRaw : 0) + 1) * 127.5;
          resData[p] = r < 0 ? 0 : r > 255 ? 255 : r;
          resData[p + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
          resData[p + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
          resData[p + 3] = 255;
        }

        // Preserve original person's skin tone & lighting authentically
        matchFaceColorTone(resData, refData, FACE_SIZE);
        await yieldToMain();

        // Optional subtle high-frequency natural skin texture blend to prevent waxy/AI look
        if (options.preserveSkinTexture) {
          for (let y = 1; y < FACE_SIZE - 1; y++) {
            const row = y * FACE_SIZE;
            for (let x = 1; x < FACE_SIZE - 1; x++) {
              const p = (row + x) * 4;
              for (let c = 0; c < 3; c++) {
                const refAvg =
                  (refData[p - 4 + c] +
                    refData[p + 4 + c] +
                    refData[p - FACE_SIZE * 4 + c] +
                    refData[p + FACE_SIZE * 4 + c]) *
                  0.25;
                const refHf = refData[p + c] - refAvg;
                // Keep subtle original pore/grain micro-texture without re-introducing heavy blur
                const tex = resData[p + c] + refHf * 0.22;
                resData[p + c] = tex < 0 ? 0 : tex > 255 ? 255 : tex;
              }
            }
            if (y % 128 === 0) {
              await yieldToMain();
            }
          }
        }

        // Apply soft feathered elliptical mask scaled by user strength slider
        for (let i = 0; i < area; i++) {
          const alpha = softMask[i] * blendStrength;
          resData[i * 4 + 3] = Math.round(alpha * 255);
        }

        restoredCtx.putImageData(restoredImg, 0, 0);

        // Composite restored face back onto targetCanvas using inverse similarity transform
        targetCtx.save();
        targetCtx.imageSmoothingEnabled = true;
        targetCtx.imageSmoothingQuality = 'high';
        targetCtx.setTransform(inv.a, inv.b, -inv.b, inv.a, inv.tx, inv.ty);
        targetCtx.drawImage(restoredCanvas, 0, 0);
        targetCtx.restore();

        facesRestored++;
      } finally {
        inputTensor.dispose?.();
        outTensor?.dispose?.();
      }

      options.onFaceProgress?.(fIdx + 1, faces.length, backend);
      await yieldToMain();
    }
  } finally {
    releaseCanvas(alignedCanvas);
    releaseCanvas(restoredCanvas);
  }

  return {
    facesRestored,
    backend,
    modelLabel: spec.label,
  };
}
