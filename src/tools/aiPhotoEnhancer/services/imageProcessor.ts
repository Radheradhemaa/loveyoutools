import {
  PIPELINE_STAGES,
  type DetectedFace,
  type EnhancementSettings,
  type NoiseReductionLevel,
  type PipelineStageId,
  type ProcessingProgressState,
  type ProcessingResult,
  type UploadedPhotoMeta,
  type UpscaleModelKey,
  type WorkerRequestMessage,
  type WorkerResponseMessage,
} from '../types';
import {
  analyzeImageData,
  createCanvas,
  createPreviewBlob,
  drawSteppedResize,
  fitCanvasToExactResolution,
  loadImageOrientedCanvas,
} from '../utils/canvasUtils';
import { getSafePreScaleLongEdge, releaseCanvas } from '../utils/memoryManager';
import { upscaleImageWithRealEsrgan } from './aiUpscaler';
import { detectFaces, scaleFaces } from './faceDetector';
import { restoreDetectedFaces } from './faceEnhancer';

let workerInstance: Worker | null = null;
let workerJobSeq = 1;

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(
        new URL('../workers/enhancement.worker.ts', import.meta.url),
        { type: 'module' }
      );
    } catch {
      return null;
    }
  }
  return workerInstance;
}

export function terminateEnhancementWorker(): void {
  if (workerInstance) {
    try {
      workerInstance.terminate();
    } catch {
      // Ignore termination errors
    }
    workerInstance = null;
  }
}

async function runWorkerFilter(
  canvas: HTMLCanvasElement,
  type: 'denoise' | 'postprocess',
  options: WorkerRequestMessage['options'],
  signal: AbortSignal
): Promise<void> {
  if (signal.aborted) {
    throw new DOMException('Cancelled by user.', 'AbortError');
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  const worker = getWorker();
  if (!worker) return; // Skip cleanly rather than blocking main thread

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = new Uint8ClampedArray(imgData.data);
  const id = workerJobSeq++;

  const result = await new Promise<Uint8ClampedArray>((resolve, reject) => {
    const cleanup = () => {
      worker.removeEventListener('message', onMsg);
      worker.removeEventListener('error', onErr);
      signal.removeEventListener('abort', onAbort);
    };
    const onMsg = (ev: MessageEvent<WorkerResponseMessage>) => {
      if (ev.data.id !== id) return;
      cleanup();
      if (ev.data.ok && ev.data.pixels) {
        resolve(ev.data.pixels);
      } else {
        reject(new Error(ev.data.error || 'Worker task failed.'));
      }
    };
    const onErr = (ev: ErrorEvent) => {
      cleanup();
      reject(new Error(ev.message || 'Background worker crashed.'));
    };
    const onAbort = () => {
      cleanup();
      terminateEnhancementWorker();
      reject(new DOMException('Cancelled by user.', 'AbortError'));
    };

    worker.addEventListener('message', onMsg);
    worker.addEventListener('error', onErr);
    signal.addEventListener('abort', onAbort, { once: true });

    const payload: WorkerRequestMessage = {
      id,
      type,
      width: canvas.width,
      height: canvas.height,
      pixels,
      options,
    };
    worker.postMessage(payload, [pixels.buffer]);
  });

  if (signal.aborted) {
    throw new DOMException('Cancelled by user.', 'AbortError');
  }

  const outData = new ImageData(new Uint8ClampedArray(result), canvas.width, canvas.height);
  ctx.putImageData(outData, 0, 0);
}

function resolveDenoiseModelKey(
  userSelected: UpscaleModelKey,
  noiseReduction: NoiseReductionLevel
): UpscaleModelKey {
  if (userSelected === 'realesrgan-x4plus') return 'realesrgan-x4plus';
  if (noiseReduction === 'high') return 'realesr-general-x4v3';
  if (noiseReduction === 'medium') return 'realesr-general-x4v3-dn50';
  return 'realesr-general-wdn-x4v3';
}

function stageIndexOf(id: PipelineStageId): number {
  return Math.max(0, PIPELINE_STAGES.findIndex((s) => s.id === id));
}

function calcOverall(
  stage: PipelineStageId,
  stagePct: number,
  weights: Record<PipelineStageId, number>
): number {
  let done = 0;
  let total = 0;
  for (const s of PIPELINE_STAGES) {
    const w = weights[s.id] ?? 0;
    total += w;
    if (s.id === stage) {
      done += w * Math.max(0, Math.min(1, stagePct / 100));
    } else if (stageIndexOf(s.id) < stageIndexOf(stage)) {
      done += w;
    }
  }
  return total > 0 ? Math.min(99, Math.round((done / total) * 100)) : 0;
}

/**
 * Executes the complete browser-only AI enhancement pipeline with real ONNX models:
 *   Mode A ('full')    : Full photo denoising + Real-ESRGAN SR + sharpening + color balance
 *   Mode B ('face')    : YuNet face detection + GFPGAN v1.4 restoration + natural blend
 *   Mode C ('upscale') : Real-ESRGAN 2× / 4× super-resolution (tiled, aspect preserved)
 *   Mode D ('both')    : Analysis -> Face Detect (once) -> Denoise -> Real-ESRGAN SR ->
 *                        GFPGAN face restore -> Blend -> Sharpen -> Color match -> Exact 2440×2578
 */
export async function runPhotoEnhancementPipeline(
  photo: UploadedPhotoMeta,
  settings: EnhancementSettings,
  signal: AbortSignal,
  onProgress: (state: ProcessingProgressState) => void,
  createPreviewObjectUrl: (blob: Blob) => string
): Promise<ProcessingResult> {
  const startedAt = performance.now();
  const warnings: string[] = [];
  const modelsUsed: string[] = [];
  let activeBackend: 'webgpu' | 'wasm' = 'wasm';

  const mode = settings.mode;
  const shouldRunFull =
    mode === 'full' || mode === 'upscale' || (mode === 'both' && settings.fullEnhancement);
  const shouldRunFace =
    mode === 'face' || (mode === 'both' && settings.faceEnhancement);
  const needFaceDetect = shouldRunFace || settings.fitMode === 'smart-crop';

  if (!shouldRunFull && !shouldRunFace) {
    throw new Error('Enable at least one enhancement engine (Full photo enhancement or Face enhancement).');
  }

  const targetW = settings.outputWidth;
  const targetH = settings.outputHeight;
  const isUpscaleMode = mode === 'upscale';

  const weights: Record<PipelineStageId, number> = {
    'loading-models': 18,
    analyzing: 5,
    'detecting-faces': needFaceDetect ? 8 : 0,
    denoising: mode === 'upscale' ? 0 : 10,
    enhancing: shouldRunFull ? 36 : 4,
    'restoring-faces': shouldRunFace ? 18 : 0,
    finalizing: 8,
    'preparing-download': 5,
  };

  const emit = (
    stage: PipelineStageId,
    stagePct: number,
    message: string,
    extra: Partial<ProcessingProgressState> = {}
  ) => {
    onProgress({
      stage,
      stageIndex: stageIndexOf(stage),
      totalStages: PIPELINE_STAGES.length,
      overallPercent: calcOverall(stage, stagePct, weights),
      stagePercent: Math.round(stagePct),
      message,
      activeBackend,
      ...extra,
    });
  };

  let origCanvas: HTMLCanvasElement | null = null;
  let workingCanvas: HTMLCanvasElement | null = null;
  let enhancedCanvas: HTMLCanvasElement | null = null;

  try {
    // 1. Analyse photograph
    emit('analyzing', 20, 'Decoding photograph with EXIF orientation...');
    const loaded = await loadImageOrientedCanvas(photo.file);
    origCanvas = loaded.canvas;

    const analysis = analyzeImageData(origCanvas);
    if (analysis.isBlurry) {
      warnings.push('Soft focus / blur detected — applying controlled sharpening and AI detail recovery.');
    }
    if (analysis.isNoisy) {
      warnings.push('Elevated image noise detected — applying edge-preserving denoising before upscaling.');
    }
    emit('analyzing', 100, `Analysed ${analysis.width} × ${analysis.height} px photograph`);

    if (signal.aborted) throw new DOMException('Cancelled by user.', 'AbortError');

    // 2. Detect faces ONCE on original image (used by both GFPGAN & Smart Crop)
    let origFaces: DetectedFace[] = [];
    if (needFaceDetect) {
      emit('loading-models', 10, 'Loading YuNet face detector (228 KB)...');
      emit('detecting-faces', 25, 'Scanning photo for visible faces...');
      try {
        const detection = await detectFaces(
          origCanvas,
          settings.preferredBackend,
          signal,
          (p) => {
            const pct = p.totalBytes > 0 ? Math.min(100, (p.loadedBytes / p.totalBytes) * 100) : 100;
            emit('loading-models', pct, p.fromCache ? 'YuNet loaded from cache' : 'Loading YuNet detector...', {
              downloadBytesLoaded: p.loadedBytes,
              downloadBytesTotal: p.totalBytes,
            });
          }
        );
        origFaces = detection.faces;
        modelsUsed.push('YuNet Face Detector');
        emit(
          'detecting-faces',
          100,
          origFaces.length === 0
            ? 'No visible faces detected'
            : `Detected ${origFaces.length} face${origFaces.length === 1 ? '' : 's'} with 5-point landmarks`
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        const msg = err instanceof Error ? err.message : String(err);
        if (mode === 'face') {
          throw new Error(`Face detection failed: ${msg}`);
        }
        warnings.push(`Face detection could not run (${msg}). Continuing with full-photo enhancement.`);
        emit('detecting-faces', 100, 'Face detection skipped; continuing full enhancement');
      }

      if (mode === 'face' && origFaces.length === 0) {
        throw new Error(
          'No visible faces were detected in this photograph. Switch to "Full photo enhancement" or "Both – Recommended" mode to enhance the entire image.'
        );
      }
      if (mode === 'both' && shouldRunFace && origFaces.length === 0) {
        warnings.push('No visible faces detected — continuing with full-photo Real-ESRGAN enhancement.');
      }
    }

    // 3. Prepare memory-safe working copy
    const srScaleFactor = isUpscaleMode ? settings.upscaleFactor : 4;
    const preSize = shouldRunFull
      ? getSafePreScaleLongEdge(
          origCanvas.width,
          origCanvas.height,
          srScaleFactor,
          targetW,
          targetH,
          isUpscaleMode
        )
      : {
          width: origCanvas.width,
          height: origCanvas.height,
          downscaledForMemory: false,
        };

    if (preSize.downscaledForMemory) {
      warnings.push(
        `Source image was smartly pre-scaled to ${preSize.width} × ${preSize.height} px before ${srScaleFactor}× AI upscaling to stay within safe browser memory limits.`
      );
    }

    workingCanvas = drawSteppedResize(origCanvas, preSize.width, preSize.height);
    const workScaleX = workingCanvas.width / origCanvas.width;
    const workScaleY = workingCanvas.height / origCanvas.height;
    let currentFaces = scaleFaces(origFaces, workScaleX, workScaleY);

    // 4. Gentle pre-denoising (Mode A, B, D)
    if (mode !== 'upscale' && settings.noiseReduction !== 'low') {
      emit('denoising', 30, `Removing noise (${settings.noiseReduction})...`);
      await runWorkerFilter(
        workingCanvas,
        'denoise',
        { noiseReduction: settings.noiseReduction },
        signal
      );
      emit('denoising', 100, 'Noise reduction complete');
    } else if (mode !== 'upscale') {
      emit('denoising', 100, 'Light noise preservation active');
    }

    // 5. Real-ESRGAN Super-Resolution (Mode A, C, D)
    if (shouldRunFull) {
      const srModelKey = resolveDenoiseModelKey(settings.upscaleModel, settings.noiseReduction);
      const prevW = workingCanvas.width;
      const prevH = workingCanvas.height;

      const srOut = await upscaleImageWithRealEsrgan(
        workingCanvas,
        srModelKey,
        srScaleFactor,
        settings.preferredBackend,
        signal,
        (p) => {
          const pct = p.totalBytes > 0 ? Math.min(100, (p.loadedBytes / p.totalBytes) * 100) : 100;
          emit(
            'loading-models',
            pct,
            p.fromCache
              ? `Loaded ${srModelKey} from cache`
              : `Downloading ${srModelKey} ONNX weights...`,
            {
              downloadBytesLoaded: p.loadedBytes,
              downloadBytesTotal: p.totalBytes,
            }
          );
        },
        (tp) => {
          activeBackend = tp.backend;
          const pct = (tp.tileCurrent / tp.tileTotal) * 100;
          emit(
            'enhancing',
            pct,
            `Upscaling tile ${tp.tileCurrent} of ${tp.tileTotal} (${tp.backend.toUpperCase()})`,
            {
              activeBackend: tp.backend,
              tileCurrent: tp.tileCurrent,
              tileTotal: tp.tileTotal,
            }
          );
        }
      );

      activeBackend = srOut.backend;
      modelsUsed.push(
        srModelKey === 'realesrgan-x4plus'
          ? 'Real-ESRGAN x4plus (ONNX)'
          : `Real-ESRGAN ${srModelKey.replace('realesr-', '')} (ONNX)`
      );

      const scaleX = srOut.canvas.width / prevW;
      const scaleY = srOut.canvas.height / prevH;
      currentFaces = scaleFaces(currentFaces, scaleX, scaleY);

      releaseCanvas(workingCanvas);
      workingCanvas = srOut.canvas;
      emit('enhancing', 100, `AI super-resolution complete (${workingCanvas.width} × ${workingCanvas.height} px)`);
    } else {
      // Face-only mode: if source is significantly smaller than target, upscale canvas smoothly before GFPGAN
      const maxFaceTarget = Math.max(targetW, targetH);
      if (Math.max(workingCanvas.width, workingCanvas.height) < maxFaceTarget) {
        const upRatio = Math.min(2.5, maxFaceTarget / Math.max(workingCanvas.width, workingCanvas.height));
        const nw = Math.round(workingCanvas.width * upRatio);
        const nh = Math.round(workingCanvas.height * upRatio);
        const scaled = drawSteppedResize(workingCanvas, nw, nh);
        currentFaces = scaleFaces(currentFaces, nw / workingCanvas.width, nh / workingCanvas.height);
        releaseCanvas(workingCanvas);
        workingCanvas = scaled;
      }
      emit('enhancing', 100, 'Skipped full-image super-resolution (Face Enhancement mode)');
    }

    const intermediateWidth = workingCanvas.width;
    const intermediateHeight = workingCanvas.height;

    // 6. GFPGAN v1.4 Face Restoration (Mode B, D)
    let facesRestored = 0;
    if (shouldRunFace && currentFaces.length > 0) {
      try {
        const gfOut = await restoreDetectedFaces(
          workingCanvas,
          currentFaces,
          {
            strength: settings.faceRestorationStrength,
            colorCorrection: settings.colorCorrection,
            skinTexturePreservation: settings.skinTexturePreservation,
            preferredBackend: settings.preferredBackend,
          },
          signal,
          (p) => {
            const pct = p.totalBytes > 0 ? Math.min(100, (p.loadedBytes / p.totalBytes) * 100) : 100;
            emit(
              'loading-models',
              pct,
              p.fromCache
                ? 'Loaded GFPGAN v1.4 from cache'
                : 'Downloading GFPGAN v1.4 face restoration model (~162 MB)...',
              {
                downloadBytesLoaded: p.loadedBytes,
                downloadBytesTotal: p.totalBytes,
              }
            );
          },
          (fp) => {
            activeBackend = fp.backend;
            const pct = (fp.faceCurrent / fp.faceTotal) * 100;
            emit(
              'restoring-faces',
              pct,
              `Restoring face ${fp.faceCurrent} of ${fp.faceTotal} (GFPGAN v1.4)`,
              {
                activeBackend: fp.backend,
                faceCurrent: fp.faceCurrent,
                faceTotal: fp.faceTotal,
              }
            );
          }
        );

        facesRestored = gfOut.facesRestored;
        if (facesRestored > 0) {
          modelsUsed.push('GFPGAN v1.4 Face Restoration (ONNX)');
          if (!shouldRunFull) activeBackend = gfOut.backend;
        }
        emit('restoring-faces', 100, `Restored ${facesRestored} face${facesRestored === 1 ? '' : 's'} naturally`);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        const msg = err instanceof Error ? err.message : String(err);
        if (mode === 'face') {
          throw new Error(`GFPGAN face restoration failed: ${msg}`);
        }
        warnings.push(
          `GFPGAN face restoration could not finish (${msg}). Full-photo Real-ESRGAN result is preserved.`
        );
        emit('restoring-faces', 100, 'Face restoration skipped due to model/memory error');
      }
    }

    // 7. Fit / Fill / Smart Crop to MANDATORY EXACT OUTPUT RESOLUTION (default 2440 × 2578 px)
    emit('finalizing', 35, `Rendering exact ${targetW} × ${targetH} px output (${settings.fitMode})...`);
    enhancedCanvas = fitCanvasToExactResolution(
      workingCanvas,
      targetW,
      targetH,
      settings.fitMode,
      settings.padStyle,
      currentFaces
    );
    releaseCanvas(workingCanvas);
    workingCanvas = null;

    // 8. Controlled sharpening, micro-contrast detail, and color balance in Web Worker
    if (settings.sharpening > 0 || settings.detailEnhancement > 0 || settings.colorCorrection) {
      emit('finalizing', 75, 'Applying controlled sharpening and color matching...');
      await runWorkerFilter(
        enhancedCanvas,
        'postprocess',
        {
          sharpening: settings.sharpening,
          detailEnhancement: settings.detailEnhancement,
          colorCorrection: settings.colorCorrection,
        },
        signal
      );
    }

    // Hard guarantee check on final output resolution
    if (enhancedCanvas.width !== targetW || enhancedCanvas.height !== targetH) {
      const fixed = createCanvas(targetW, targetH);
      const fctx = fixed.getContext('2d');
      if (fctx) {
        fctx.imageSmoothingEnabled = true;
        fctx.imageSmoothingQuality = 'high';
        fctx.drawImage(enhancedCanvas, 0, 0, targetW, targetH);
      }
      releaseCanvas(enhancedCanvas);
      enhancedCanvas = fixed;
    }

    emit('finalizing', 100, `Final canvas locked at ${enhancedCanvas.width} × ${enhancedCanvas.height} px`);

    // 9. Build smooth comparison preview URL
    emit('preparing-download', 60, 'Generating high-clarity comparison preview...');
    const previewBlob = await createPreviewBlob(enhancedCanvas, 1600);
    const enhancedPreviewUrl = createPreviewObjectUrl(previewBlob);

    releaseCanvas(origCanvas);
    origCanvas = null;

    const elapsedMs = Math.round(performance.now() - startedAt);
    onProgress({
      stage: 'preparing-download',
      stageIndex: PIPELINE_STAGES.length - 1,
      totalStages: PIPELINE_STAGES.length,
      overallPercent: 100,
      stagePercent: 100,
      message: `Complete in ${(elapsedMs / 1000).toFixed(1)}s`,
      activeBackend,
    });

    return {
      originalObjectUrl: photo.objectUrl,
      enhancedPreviewUrl,
      enhancedCanvas,
      outputWidth: enhancedCanvas.width,
      outputHeight: enhancedCanvas.height,
      sourceWidth: photo.width,
      sourceHeight: photo.height,
      intermediateWidth,
      intermediateHeight,
      facesDetected: origFaces.length,
      facesRestored,
      faces: origFaces,
      analysis,
      activeBackend,
      modelsUsed,
      warnings,
      elapsedMs,
      modeUsed: mode,
    };
  } catch (err) {
    releaseCanvas(origCanvas);
    releaseCanvas(workingCanvas);
    releaseCanvas(enhancedCanvas);
    throw err;
  }
}
