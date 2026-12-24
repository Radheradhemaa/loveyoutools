import * as ort from 'onnxruntime-web/webgpu';
import type { ExecutionBackend, UpscaleFactor } from '../types';
import { loadOnnxSession, type ModelLoadProgress } from './modelLoader';
import { resizeCanvasHighQuality } from '../utils/canvasUtils';
import { getSafeTileConfig, releaseCanvas, throwIfAborted, yieldToMain } from '../utils/memoryManager';

const SR_SCALE = 4;

export interface UpscaleOptions {
  upscaleFactor: UpscaleFactor;
  onModelProgress?: (p: ModelLoadProgress) => void;
  onTileProgress?: (completed: number, total: number, backend: ExecutionBackend) => void;
  signal?: AbortSignal;
}

/**
 * Genuine browser-side Real-ESRGAN x4v3 super-resolution using tiled ONNX inference.
 * Smooth cosine feather blending eliminates tile boundaries and avoids WebGPU/WASM OOM.
 */
export async function runRealEsrganUpscale(
  source: HTMLCanvasElement,
  options: UpscaleOptions
): Promise<{ canvas: HTMLCanvasElement; backend: ExecutionBackend; modelLabel: string }> {
  try {
    return await runRealEsrganUpscaleInternal(source, options, false);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    console.warn('[AI Enhancer] Real-ESRGAN WebGPU run failed, retrying on WASM:', err);
    return await runRealEsrganUpscaleInternal(source, options, true);
  }
}

async function runRealEsrganUpscaleInternal(
  source: HTMLCanvasElement,
  options: UpscaleOptions,
  forceWasm: boolean
): Promise<{ canvas: HTMLCanvasElement; backend: ExecutionBackend; modelLabel: string }> {
  throwIfAborted(options.signal);

  const { session, backend, spec } = await loadOnnxSession('esrgan', {
    preferWebGpu: !forceWasm,
    forceWasm,
    onProgress: options.onModelProgress,
    signal: options.signal,
  });

  throwIfAborted(options.signal);

  const { tileSize, overlap, maxBaseDim } = getSafeTileConfig(backend);

  // Cap base input dimension so tiled 4× inference stays fast & safe in browser RAM
  // while still exceeding the mandatory 2440×2578 output target for most photos.
  let workCanvas: HTMLCanvasElement = source;
  let ownsWork = false;
  const maxDim = Math.max(source.width, source.height);
  if (maxDim > maxBaseDim) {
    const scale = maxBaseDim / maxDim;
    workCanvas = resizeCanvasHighQuality(
      source,
      Math.max(16, Math.round(source.width * scale)),
      Math.max(16, Math.round(source.height * scale))
    );
    ownsWork = true;
  }

  const inW = workCanvas.width;
  const inH = workCanvas.height;
  const outW = inW * SR_SCALE;
  const outH = inH * SR_SCALE;

  const workCtx = workCanvas.getContext('2d');
  if (!workCtx) {
    if (ownsWork) releaseCanvas(workCanvas);
    throw new Error('Could not initialize source canvas context for Real-ESRGAN.');
  }
  const srcImageData = workCtx.getImageData(0, 0, inW, inH).data;
  if (ownsWork) releaseCanvas(workCanvas);

  // Accumulation buffers for seamless feathered tile stitching
  const accumR = new Float32Array(outW * outH);
  const accumG = new Float32Array(outW * outH);
  const accumB = new Float32Array(outW * outH);
  const accumW = new Float32Array(outW * outH);

  const effectiveTileW = Math.min(tileSize, inW);
  const effectiveTileH = Math.min(tileSize, inH);
  const stepX = Math.max(16, effectiveTileW - overlap * 2);
  const stepY = Math.max(16, effectiveTileH - overlap * 2);

  const xCoords: number[] = [];
  for (let x = 0; x < inW; x += stepX) {
    xCoords.push(Math.min(x, Math.max(0, inW - effectiveTileW)));
    if (x + effectiveTileW >= inW) break;
  }
  const yCoords: number[] = [];
  for (let y = 0; y < inH; y += stepY) {
    yCoords.push(Math.min(y, Math.max(0, inH - effectiveTileH)));
    if (y + effectiveTileH >= inH) break;
  }

  const totalTiles = xCoords.length * yCoords.length;
  let completedTiles = 0;
  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];
  const featherOut = overlap * SR_SCALE;

  options.onTileProgress?.(0, totalTiles, backend);

  for (let yi = 0; yi < yCoords.length; yi++) {
    const ty = yCoords[yi];
    const hasTop = ty > 0;
    const hasBottom = ty + effectiveTileH < inH;

    for (let xi = 0; xi < xCoords.length; xi++) {
      throwIfAborted(options.signal);
      const tx = xCoords[xi];
      const hasLeft = tx > 0;
      const hasRight = tx + effectiveTileW < inW;

      const tArea = effectiveTileW * effectiveTileH;
      const tileInput = new Float32Array(3 * tArea);
      for (let py = 0; py < effectiveTileH; py++) {
        const srcRow = (ty + py) * inW;
        const dstRow = py * effectiveTileW;
        for (let px = 0; px < effectiveTileW; px++) {
          const sIdx = (srcRow + tx + px) * 4;
          const dIdx = dstRow + px;
          tileInput[dIdx] = srcImageData[sIdx] / 255;
          tileInput[tArea + dIdx] = srcImageData[sIdx + 1] / 255;
          tileInput[tArea * 2 + dIdx] = srcImageData[sIdx + 2] / 255;
        }
      }

      const inputTensor = new ort.Tensor('float32', tileInput, [
        1,
        3,
        effectiveTileH,
        effectiveTileW,
      ]);

      let outTensor: ort.Tensor | undefined;
      try {
        const results = await session.run({ [inputName]: inputTensor }, [outputName]);
        outTensor = results[outputName];
        if (!outTensor) {
          throw new Error('Real-ESRGAN returned an empty output tensor.');
        }

        const outData = outTensor.data as Float32Array;
        const oTileW = effectiveTileW * SR_SCALE;
        const oTileH = effectiveTileH * SR_SCALE;
        const oArea = oTileW * oTileH;
        const dstBaseX = tx * SR_SCALE;
        const dstBaseY = ty * SR_SCALE;

        for (let oy = 0; oy < oTileH; oy++) {
          let wy = 1;
          if (featherOut > 0) {
            if (hasTop && oy < featherOut) {
              wy = Math.min(wy, 0.5 - 0.5 * Math.cos((Math.PI * (oy + 0.5)) / featherOut));
            }
            if (hasBottom && oy >= oTileH - featherOut) {
              const dist = oTileH - 1 - oy;
              wy = Math.min(wy, 0.5 - 0.5 * Math.cos((Math.PI * (dist + 0.5)) / featherOut));
            }
          }
          const gRow = (dstBaseY + oy) * outW;
          const tRow = oy * oTileW;

          for (let ox = 0; ox < oTileW; ox++) {
            let w = wy;
            if (featherOut > 0) {
              if (hasLeft && ox < featherOut) {
                const wx = 0.5 - 0.5 * Math.cos((Math.PI * (ox + 0.5)) / featherOut);
                w *= wx;
              }
              if (hasRight && ox >= oTileW - featherOut) {
                const dist = oTileW - 1 - ox;
                const wx = 0.5 - 0.5 * Math.cos((Math.PI * (dist + 0.5)) / featherOut);
                w *= wx;
              }
            }
            const tIdx = tRow + ox;
            const gIdx = gRow + dstBaseX + ox;
            accumR[gIdx] += Math.min(1, Math.max(0, outData[tIdx])) * w;
            accumG[gIdx] += Math.min(1, Math.max(0, outData[oArea + tIdx])) * w;
            accumB[gIdx] += Math.min(1, Math.max(0, outData[oArea * 2 + tIdx])) * w;
            accumW[gIdx] += w;
          }
        }
      } finally {
        inputTensor.dispose?.();
        outTensor?.dispose?.();
      }

      completedTiles++;
      options.onTileProgress?.(completedTiles, totalTiles, backend);
      await yieldToMain();
    }
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    releaseCanvas(outCanvas);
    throw new Error('Could not allocate output canvas for Real-ESRGAN result.');
  }

  const outImg = outCtx.createImageData(outW, outH);
  const dst = outImg.data;
  const totalPx = outW * outH;
  for (let i = 0; i < totalPx; i++) {
    const w = accumW[i] > 1e-6 ? 1 / accumW[i] : 1;
    const p = i * 4;
    dst[p] = Math.min(255, Math.max(0, Math.round(accumR[i] * w * 255)));
    dst[p + 1] = Math.min(255, Math.max(0, Math.round(accumG[i] * w * 255)));
    dst[p + 2] = Math.min(255, Math.max(0, Math.round(accumB[i] * w * 255)));
    dst[p + 3] = 255;
  }
  outCtx.putImageData(outImg, 0, 0);

  if (options.upscaleFactor === 2) {
    const twoX = resizeCanvasHighQuality(outCanvas, inW * 2, inH * 2);
    releaseCanvas(outCanvas);
    return { canvas: twoX, backend, modelLabel: spec.label };
  }

  return { canvas: outCanvas, backend, modelLabel: spec.label };
}
