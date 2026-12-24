import * as ort from 'onnxruntime-web/webgpu';
import type { ExecutionBackend, UpscaleFactor } from '../types';
import { loadOnnxSession, type ModelLoadProgress } from './modelLoader';
import { isCanvasNearlyBlack, resizeCanvasHighQuality } from '../utils/canvasUtils';
import {
  detectDeviceProfile,
  getSafeTileConfig,
  releaseCanvas,
  throwIfAborted,
  yieldToMain,
} from '../utils/memoryManager';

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
  const isMobile = detectDeviceProfile().isMobile;
  if (isMobile) {
    return await runRealEsrganUpscaleInternal(source, options, true);
  }
  try {
    return await runRealEsrganUpscaleInternal(source, options, false);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    console.warn('[AI Enhancer] Real-ESRGAN WebGPU run failed, retrying on WASM:', err);
    return await runRealEsrganUpscaleInternal(source, options, true);
  }
}

function isTileTensorInvalid(
  outData: Float32Array,
  tileInput: Float32Array,
  oArea: number,
  tArea: number
): boolean {
  const step = Math.max(1, Math.floor(oArea / 96));
  let nonFinite = 0;
  let outMax = 0;
  let sampleCount = 0;
  for (let i = 0; i < oArea; i += step) {
    const r = outData[i];
    const g = outData[oArea + i];
    const b = outData[oArea * 2 + i];
    sampleCount++;
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
      nonFinite++;
      continue;
    }
    if (r > outMax) outMax = r;
    if (g > outMax) outMax = g;
    if (b > outMax) outMax = b;
  }
  if (nonFinite > Math.max(2, sampleCount * 0.1)) return true;

  if (outMax < 0.005) {
    // Confirm input tile wasn't genuinely pitch black
    const inStep = Math.max(1, Math.floor(tArea / 64));
    let inMax = 0;
    for (let i = 0; i < tArea; i += inStep) {
      if (tileInput[i] > inMax) inMax = tileInput[i];
      if (tileInput[tArea + i] > inMax) inMax = tileInput[tArea + i];
      if (tileInput[tArea * 2 + i] > inMax) inMax = tileInput[tArea * 2 + i];
    }
    if (inMax > 0.05) return true;
  }
  return false;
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

        if (isTileTensorInvalid(outData, tileInput, oArea, tArea)) {
          throw new Error(`Invalid/black ${backend.toUpperCase()} output tensor on tile ${completedTiles + 1}.`);
        }

        const dstBaseX = tx * SR_SCALE;
        const dstBaseY = ty * SR_SCALE;

        // Precompute 1D cosine feather weights once per tile (avoids Math.cos per pixel)
        const wyTable = new Float32Array(oTileH);
        wyTable.fill(1);
        const wxTable = new Float32Array(oTileW);
        wxTable.fill(1);
        if (featherOut > 0) {
          for (let oy = 0; oy < featherOut && oy < oTileH; oy++) {
            const wEdge = 0.5 - 0.5 * Math.cos((Math.PI * (oy + 0.5)) / featherOut);
            if (hasTop) wyTable[oy] = Math.min(wyTable[oy], wEdge);
            if (hasBottom) wyTable[oTileH - 1 - oy] = Math.min(wyTable[oTileH - 1 - oy], wEdge);
          }
          for (let ox = 0; ox < featherOut && ox < oTileW; ox++) {
            const wEdge = 0.5 - 0.5 * Math.cos((Math.PI * (ox + 0.5)) / featherOut);
            if (hasLeft) wxTable[ox] = Math.min(wxTable[ox], wEdge);
            if (hasRight) wxTable[oTileW - 1 - ox] = Math.min(wxTable[oTileW - 1 - ox], wEdge);
          }
        }

        for (let oy = 0; oy < oTileH; oy++) {
          const wy = wyTable[oy];
          const gRow = (dstBaseY + oy) * outW;
          const tRow = oy * oTileW;

          for (let ox = 0; ox < oTileW; ox++) {
            const w = wy * wxTable[ox];
            const tIdx = tRow + ox;
            const gIdx = gRow + dstBaseX + ox;
            const rv = outData[tIdx];
            const gv = outData[oArea + tIdx];
            const bv = outData[oArea * 2 + tIdx];
            accumR[gIdx] += (rv < 0 ? 0 : rv > 1 ? 1 : Number.isFinite(rv) ? rv : 0) * w;
            accumG[gIdx] += (gv < 0 ? 0 : gv > 1 ? 1 : Number.isFinite(gv) ? gv : 0) * w;
            accumB[gIdx] += (bv < 0 ? 0 : bv > 1 ? 1 : Number.isFinite(bv) ? bv : 0) * w;
            accumW[gIdx] += w;
          }
          if ((oy + 1) % 128 === 0 && oy + 1 < oTileH) {
            throwIfAborted(options.signal);
            await yieldToMain();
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
  const normChunk = 262144;
  for (let i = 0; i < totalPx; i++) {
    const w = accumW[i] > 1e-6 ? 1 / accumW[i] : 1;
    const p = i * 4;
    const rv = accumR[i] * w * 255;
    const gv = accumG[i] * w * 255;
    const bv = accumB[i] * w * 255;
    dst[p] = rv < 0 ? 0 : rv > 255 ? 255 : Math.round(rv);
    dst[p + 1] = gv < 0 ? 0 : gv > 255 ? 255 : Math.round(gv);
    dst[p + 2] = bv < 0 ? 0 : bv > 255 ? 255 : Math.round(bv);
    dst[p + 3] = 255;
    if (i > 0 && i % normChunk === 0) {
      throwIfAborted(options.signal);
      await yieldToMain();
    }
  }
  outCtx.putImageData(outImg, 0, 0);

  if (isCanvasNearlyBlack(outCanvas) && !isCanvasNearlyBlack(source)) {
    releaseCanvas(outCanvas);
    throw new Error(`Real-ESRGAN produced a blank/black canvas on ${backend.toUpperCase()}.`);
  }

  if (options.upscaleFactor === 2) {
    const twoX = resizeCanvasHighQuality(outCanvas, inW * 2, inH * 2);
    releaseCanvas(outCanvas);
    return { canvas: twoX, backend, modelLabel: spec.label };
  }

  return { canvas: outCanvas, backend, modelLabel: spec.label };
}
