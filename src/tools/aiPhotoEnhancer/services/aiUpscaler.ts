import * as ort from 'onnxruntime-web';
import type { ExecutionBackend, UpscaleFactor, UpscaleModelKey } from '../types';
import { createCanvas, drawSteppedResize } from '../utils/canvasUtils';
import { loadModelSession, type ModelLoadProgress } from './modelLoader';

const NATIVE_MODEL_SCALE = 4;

export interface UpscaleTileProgress {
  tileCurrent: number;
  tileTotal: number;
  backend: 'webgpu' | 'wasm';
}

/**
 * Builds a smooth 1D feather weight curve for tile blending so adjacent tiles
 * cross-fade without visible seams or grid lines.
 */
function buildFeatherWeights(len: number, pad: number, fadeLeft: boolean, fadeRight: boolean): Float32Array {
  const w = new Float32Array(len);
  w.fill(1);
  if (pad <= 0) return w;

  for (let i = 0; i < pad && i < len; i++) {
    const t = (i + 0.5) / pad;
    const smooth = 0.5 - 0.5 * Math.cos(Math.PI * t);
    if (fadeLeft) {
      w[i] = Math.min(w[i], smooth);
    }
    if (fadeRight) {
      w[len - 1 - i] = Math.min(w[len - 1 - i], smooth);
    }
  }
  return w;
}

/**
 * Runs genuine tiled Real-ESRGAN ONNX super-resolution on the input canvas.
 * Native model output is 4×; if targetScale is 2, performs crisp stepped downscale to exact 2×.
 */
export async function upscaleImageWithRealEsrgan(
  srcCanvas: HTMLCanvasElement,
  modelKey: UpscaleModelKey,
  targetScale: UpscaleFactor,
  preferredBackend: ExecutionBackend,
  signal: AbortSignal,
  onModelProgress?: (p: ModelLoadProgress) => void,
  onTileProgress?: (p: UpscaleTileProgress) => void
): Promise<{ canvas: HTMLCanvasElement; backend: 'webgpu' | 'wasm'; modelKey: UpscaleModelKey }> {
  const { session, backend } = await loadModelSession(
    modelKey,
    preferredBackend,
    signal,
    onModelProgress
  );

  if (signal.aborted) {
    throw new DOMException('Cancelled by user.', 'AbortError');
  }

  const srcW = srcCanvas.width;
  const srcH = srcCanvas.height;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) throw new Error('Canvas 2D context unavailable for upscaling.');
  const srcData = srcCtx.getImageData(0, 0, srcW, srcH).data;

  // Tune tile size safely by model weight complexity and runtime backend
  const isHeavy = modelKey === 'realesrgan-x4plus';
  const tileSize = isHeavy
    ? backend === 'webgpu'
      ? 128
      : 96
    : backend === 'webgpu'
      ? 192
      : 128;
  const overlap = isHeavy ? 12 : 16;
  const step = Math.max(32, tileSize - overlap * 2);

  const tilesX = Math.max(1, Math.ceil((srcW - overlap) / step));
  const tilesY = Math.max(1, Math.ceil((srcH - overlap) / step));
  const totalTiles = tilesX * tilesY;

  const outW = srcW * NATIVE_MODEL_SCALE;
  const outH = srcH * NATIVE_MODEL_SCALE;

  // Accumulator buffers (RGB float32 + weight) for seamless cross-faded blending
  const outR = new Float32Array(outW * outH);
  const outG = new Float32Array(outW * outH);
  const outB = new Float32Array(outW * outH);
  const outWeight = new Float32Array(outW * outH);

  const inputName = session.inputNames[0] || 'input';
  const outputName = session.outputNames[0] || 'output';

  let tileIdx = 0;

  for (let ty = 0; ty < tilesY; ty++) {
    const startY = Math.min(Math.max(0, srcH - tileSize), ty * step);
    const actualH = Math.min(tileSize, srcH - startY);
    const padYTop = startY > 0 ? overlap * NATIVE_MODEL_SCALE : 0;
    const padYBottom = startY + actualH < srcH ? overlap * NATIVE_MODEL_SCALE : 0;

    for (let tx = 0; tx < tilesX; tx++) {
      if (signal.aborted) {
        throw new DOMException('Cancelled by user.', 'AbortError');
      }

      const startX = Math.min(Math.max(0, srcW - tileSize), tx * step);
      const actualW = Math.min(tileSize, srcW - startX);
      const padXLeft = startX > 0 ? overlap * NATIVE_MODEL_SCALE : 0;
      const padXRight = startX + actualW < srcW ? overlap * NATIVE_MODEL_SCALE : 0;

      // Pack RGB float32 [0..1] in CHW layout
      const plane = actualW * actualH;
      const inputData = new Float32Array(3 * plane);
      for (let y = 0; y < actualH; y++) {
        const sy = startY + y;
        for (let x = 0; x < actualW; x++) {
          const sx = startX + x;
          const sIdx = (sy * srcW + sx) * 4;
          const dIdx = y * actualW + x;
          inputData[dIdx] = srcData[sIdx] / 255;
          inputData[plane + dIdx] = srcData[sIdx + 1] / 255;
          inputData[2 * plane + dIdx] = srcData[sIdx + 2] / 255;
        }
      }

      const inputTensor = new ort.Tensor('float32', inputData, [1, 3, actualH, actualW]);
      let outputs: ort.InferenceSession.OnnxValueMapType;
      try {
        outputs = await session.run({ [inputName]: inputTensor });
      } finally {
        inputTensor.dispose?.();
      }

      const outTensor = outputs[outputName];
      if (!outTensor) {
        throw new Error('Real-ESRGAN ONNX model returned no output tensor.');
      }

      const outData = outTensor.data as Float32Array;
      const tileOutW = actualW * NATIVE_MODEL_SCALE;
      const tileOutH = actualH * NATIVE_MODEL_SCALE;
      const tilePlane = tileOutW * tileOutH;

      const wx = buildFeatherWeights(tileOutW, overlap * NATIVE_MODEL_SCALE, padXLeft > 0, padXRight > 0);
      const wy = buildFeatherWeights(tileOutH, overlap * NATIVE_MODEL_SCALE, padYTop > 0, padYBottom > 0);

      const dstStartX = startX * NATIVE_MODEL_SCALE;
      const dstStartY = startY * NATIVE_MODEL_SCALE;

      for (let y = 0; y < tileOutH; y++) {
        const weightY = wy[y];
        const oy = dstStartY + y;
        const rowOffset = oy * outW;
        const tileRowOffset = y * tileOutW;
        for (let x = 0; x < tileOutW; x++) {
          const w = weightY * wx[x];
          const oIdx = rowOffset + dstStartX + x;
          const tIdx = tileRowOffset + x;
          outR[oIdx] += outData[tIdx] * w;
          outG[oIdx] += outData[tilePlane + tIdx] * w;
          outB[oIdx] += outData[2 * tilePlane + tIdx] * w;
          outWeight[oIdx] += w;
        }
      }

      outTensor.dispose?.();
      tileIdx++;
      onTileProgress?.({ tileCurrent: tileIdx, tileTotal: totalTiles, backend });

      // Yield briefly to keep UI responsive & allow Cancel clicks between tiles
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  // Write accumulated pixels onto full 4× canvas
  const fullCanvas = createCanvas(outW, outH);
  const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
  if (!fullCtx) throw new Error('Could not allocate output canvas after Real-ESRGAN inference.');

  const imageData = fullCtx.createImageData(outW, outH);
  const pixels = imageData.data;
  const totalPixels = outW * outH;
  for (let i = 0; i < totalPixels; i++) {
    const w = outWeight[i] > 1e-6 ? 1 / outWeight[i] : 1;
    const r = Math.max(0, Math.min(255, Math.round(outR[i] * w * 255)));
    const g = Math.max(0, Math.min(255, Math.round(outG[i] * w * 255)));
    const b = Math.max(0, Math.min(255, Math.round(outB[i] * w * 255)));
    const p = i * 4;
    pixels[p] = r;
    pixels[p + 1] = g;
    pixels[p + 2] = b;
    pixels[p + 3] = 255;
  }
  fullCtx.putImageData(imageData, 0, 0);

  if (targetScale === 2) {
    const twoX = drawSteppedResize(fullCanvas, srcW * 2, srcH * 2);
    fullCanvas.width = 0;
    fullCanvas.height = 0;
    return { canvas: twoX, backend, modelKey };
  }

  return { canvas: fullCanvas, backend, modelKey };
}
