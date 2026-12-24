import type {
  DetectedFace,
  EnhancementResult,
  EnhancementSettings,
  ExecutionBackend,
  ProcessingProgressState,
  ProcessingStageId,
  ProcessingStageItem,
} from '../types';
import {
  analyzeImageQuality,
  applyEdgePreservingDenoiseAsync,
  applyPostEnhancementsAsync,
  isCanvasNearlyBlack,
  renderExactResolutionCanvas,
  resizeCanvasHighQuality,
} from '../utils/canvasUtils';
import { formatBytes } from '../utils/imageValidation';
import { releaseCanvas, throwIfAborted, yieldToMain } from '../utils/memoryManager';
import { runRealEsrganUpscale } from './aiUpscaler';
import { detectFacesYuNet } from './faceDetector';
import { restoreDetectedFaces } from './faceEnhancer';
import { canvasToBlobAsync } from './imageExporter';

const BASE_STAGES: Array<{ id: ProcessingStageId; label: string }> = [
  { id: 'loading-models', label: 'Loading AI models' },
  { id: 'analysing', label: 'Analysing photograph' },
  { id: 'detecting-faces', label: 'Detecting faces' },
  { id: 'denoising', label: 'Removing noise' },
  { id: 'enhancing', label: 'Enhancing image (Real-ESRGAN)' },
  { id: 'restoring-faces', label: 'Restoring facial details' },
  { id: 'generating-resolution', label: 'Generating final resolution' },
  { id: 'preparing-download', label: 'Preparing preview & download' },
];

export function createInitialProgressState(): ProcessingProgressState {
  return {
    isProcessing: false,
    stage: 'loading-models',
    stageLabel: 'Ready to enhance',
    progress: 0,
    detail: '',
    backend: 'uninitialized',
    elapsedMs: 0,
    stages: BASE_STAGES.map((s) => ({ ...s, status: 'pending' })),
    error: null,
    warnings: [],
  };
}

export async function runPhotoEnhancementPipeline(
  sourceCanvas: HTMLCanvasElement,
  settings: EnhancementSettings,
  options: {
    signal?: AbortSignal;
    onProgress: (state: ProcessingProgressState) => void;
  }
): Promise<EnhancementResult> {
  const startTime = performance.now();
  const warnings: string[] = [];
  const stages: ProcessingStageItem[] = BASE_STAGES.map((s) => ({ ...s, status: 'pending' }));
  let currentBackend: ExecutionBackend = 'uninitialized';
  let currentStage: ProcessingStageId = 'loading-models';
  let currentProgress = 0;

  const emit = (patch: Partial<ProcessingProgressState>) => {
    if (patch.stage) currentStage = patch.stage;
    if (typeof patch.progress === 'number') currentProgress = Math.max(0, Math.min(100, patch.progress));
    if (patch.backend) currentBackend = patch.backend;
    options.onProgress({
      isProcessing: true,
      stage: currentStage,
      stageLabel: patch.stageLabel || stages.find((s) => s.id === currentStage)?.label || '',
      progress: currentProgress,
      detail: patch.detail ?? '',
      backend: currentBackend,
      downloadBytesLoaded: patch.downloadBytesLoaded,
      downloadBytesTotal: patch.downloadBytesTotal,
      elapsedMs: performance.now() - startTime,
      stages: stages.map((s) => ({ ...s })),
      error: null,
      warnings: [...warnings],
    });
  };

  const setStageStatus = (
    id: ProcessingStageId,
    status: ProcessingStageItem['status'],
    detail?: string
  ) => {
    const item = stages.find((s) => s.id === id);
    if (item) {
      item.status = status;
      if (detail !== undefined) item.detail = detail;
    }
  };

  const shouldRunFullEnhance =
    settings.mode === 'both' || settings.mode === 'full' || settings.mode === 'upscale';
  const shouldRunSR =
    settings.mode === 'both' || settings.mode === 'upscale' || (settings.mode === 'full' && settings.fullEnhancement);
  const shouldRunFaceRestore =
    (settings.mode === 'both' || settings.mode === 'face') && settings.faceEnhancement;

  let workingCanvas: HTMLCanvasElement | null = null;
  let srModelUsed: string | null = null;
  let faceModelUsed: string | null = null;
  let faces: DetectedFace[] = [];
  let facesRestored = 0;

  try {
    // 1. Analysing photograph
    throwIfAborted(options.signal);
    setStageStatus('analysing', 'active');
    emit({
      stage: 'analysing',
      stageLabel: 'Analysing photograph',
      progress: 4,
      detail: `${sourceCanvas.width} × ${sourceCanvas.height} px source`,
    });
    await yieldToMain();
    const quality = analyzeImageQuality(sourceCanvas);
    setStageStatus(
      'analysing',
      'done',
      `Sharpness ${quality.sharpnessScore}/100 · Noise ${quality.noiseEstimate}/100`
    );

    // 2. Detecting faces (used for Smart Crop & Face Restoration)
    throwIfAborted(options.signal);
    if (shouldRunFaceRestore || settings.fitMode === 'smart-crop') {
      setStageStatus('detecting-faces', 'active');
      emit({
        stage: 'detecting-faces',
        stageLabel: 'Detecting faces',
        progress: 9,
        detail: 'Running local YuNet 5-landmark detector...',
      });
      try {
        const det = await detectFacesYuNet(sourceCanvas, {
          scoreThreshold: 0.6,
          signal: options.signal,
        });
        faces = det.faces;
        if (currentBackend === 'uninitialized') currentBackend = det.backend;
        setStageStatus(
          'detecting-faces',
          'done',
          faces.length > 0
            ? `${faces.length} face${faces.length === 1 ? '' : 's'} detected`
            : 'No visible faces detected'
        );
      } catch (detErr) {
        if (detErr instanceof DOMException && detErr.name === 'AbortError') throw detErr;
        const msg = detErr instanceof Error ? detErr.message : 'Face detection error';
        warnings.push(`Face detection unavailable (${msg}). Continuing with full-image enhancement.`);
        setStageStatus('detecting-faces', 'warning', 'Fallback to full-image framing');
      }
    } else {
      setStageStatus('detecting-faces', 'skipped', 'Not needed for selected mode');
    }

    // 3. Denoising pre-pass (only when needed, keeps edges crisp & fast)
    throwIfAborted(options.signal);
    workingCanvas = resizeCanvasHighQuality(sourceCanvas, sourceCanvas.width, sourceCanvas.height);

    const doDenoise =
      shouldRunFullEnhance &&
      settings.mode !== 'face' &&
      (settings.noiseReduction === 'high' ||
        settings.noiseReduction === 'medium' ||
        quality.isNoisy);

    if (doDenoise) {
      setStageStatus('denoising', 'active');
      emit({
        stage: 'denoising',
        stageLabel: 'Removing noise',
        progress: 14,
        detail: `Edge-preserving denoise (${settings.noiseReduction})`,
      });
      await yieldToMain();
      // For very large photos, denoise at <=1280px before SR to stay super fast
      if (Math.max(workingCanvas.width, workingCanvas.height) <= 1280) {
        await applyEdgePreservingDenoiseAsync(workingCanvas, settings.noiseReduction, options.signal);
        setStageStatus('denoising', 'done', `${settings.noiseReduction} noise reduction applied`);
      } else {
        setStageStatus('denoising', 'skipped', 'Skipped on very high-res input for speed');
      }
    } else {
      setStageStatus('denoising', 'skipped', 'Off for selected mode');
    }

    // 4. Real-ESRGAN Super-Resolution (tiled ONNX inference on WebGPU or WASM)
    throwIfAborted(options.signal);
    if (shouldRunSR) {
      setStageStatus('loading-models', 'active', 'Initializing Real-ESRGAN x4v3...');
      emit({
        stage: 'loading-models',
        stageLabel: 'Loading AI models',
        progress: 18,
        detail: 'Loading Real-ESRGAN x4v3 (local ONNX)...',
      });

      const srResult = await runRealEsrganUpscale(workingCanvas, {
        upscaleFactor: settings.upscaleFactor,
        signal: options.signal,
        onModelProgress: (mp) => {
          emit({
            stage: 'loading-models',
            stageLabel: 'Loading AI models',
            progress: 18 + Math.round((mp.loadedBytes / Math.max(1, mp.totalBytes)) * 6),
            detail: mp.fromCache
              ? `${mp.label} (cached)`
              : `Downloading ${mp.label}: ${formatBytes(mp.loadedBytes)} / ${formatBytes(mp.totalBytes)}`,
            downloadBytesLoaded: mp.loadedBytes,
            downloadBytesTotal: mp.totalBytes,
          });
        },
        onTileProgress: (completed, total, backend) => {
          setStageStatus('loading-models', 'done', `Ready (${backend.toUpperCase()})`);
          setStageStatus('enhancing', 'active', `Tile ${completed} / ${total}`);
          const pct = 24 + Math.round((completed / Math.max(1, total)) * 42);
          emit({
            stage: 'enhancing',
            stageLabel: 'Enhancing image (Real-ESRGAN)',
            progress: pct,
            detail: `Upscaling tile ${completed} of ${total} (${settings.upscaleFactor}× on ${backend.toUpperCase()})`,
            backend,
            downloadBytesLoaded: undefined,
            downloadBytesTotal: undefined,
          });
        },
      });

      releaseCanvas(workingCanvas);
      workingCanvas = srResult.canvas;
      srModelUsed = srResult.modelLabel;
      currentBackend = srResult.backend;
      setStageStatus('enhancing', 'done', `${srResult.backend.toUpperCase()} · ${workingCanvas.width}×${workingCanvas.height}`);
    } else {
      setStageStatus('loading-models', 'done', 'Face model loads on demand');
      setStageStatus('enhancing', 'skipped', 'Super-resolution off for Face-only mode');
    }

    // 5. Genuine Face Restoration (RestoreFormer++ INT8 or GFPGAN v1.4 FP16)
    throwIfAborted(options.signal);
    if (shouldRunFaceRestore && faces.length > 0 && settings.faceStrength > 0) {
      setStageStatus('restoring-faces', 'active', `Preparing ${faces.length} face(s)...`);
      emit({
        stage: 'restoring-faces',
        stageLabel: 'Restoring facial details',
        progress: 68,
        detail: `Loading ${settings.faceModel === 'gfpgan-fp16' ? 'GFPGAN v1.4' : 'RestoreFormer++'} model...`,
      });

      try {
        const faceRes = await restoreDetectedFaces(
          workingCanvas,
          faces,
          sourceCanvas.width,
          sourceCanvas.height,
          {
            modelId: settings.faceModel,
            strength: settings.faceStrength,
            preserveSkinTexture: settings.preserveSkinTexture,
            signal: options.signal,
            onModelProgress: (mp) => {
              emit({
                stage: 'restoring-faces',
                stageLabel: 'Restoring facial details',
                progress: 68 + Math.round((mp.loadedBytes / Math.max(1, mp.totalBytes)) * 12),
                detail: mp.fromCache
                  ? `${mp.label} (cached)`
                  : `Downloading ${mp.label}: ${formatBytes(mp.loadedBytes)} / ${formatBytes(mp.totalBytes)}`,
                downloadBytesLoaded: mp.loadedBytes,
                downloadBytesTotal: mp.totalBytes,
              });
            },
            onFaceProgress: (done, total, backend) => {
              emit({
                stage: 'restoring-faces',
                stageLabel: 'Restoring facial details',
                progress: 80 + Math.round((done / Math.max(1, total)) * 9),
                detail: `Restoring face ${done} of ${total} (${backend.toUpperCase()})`,
                backend,
                downloadBytesLoaded: undefined,
                downloadBytesTotal: undefined,
              });
            },
          }
        );

        facesRestored = faceRes.facesRestored;
        faceModelUsed = faceRes.modelLabel;
        currentBackend = faceRes.backend;
        setStageStatus(
          'restoring-faces',
          'done',
          `${facesRestored} face${facesRestored === 1 ? '' : 's'} restored`
        );
      } catch (faceErr) {
        if (faceErr instanceof DOMException && faceErr.name === 'AbortError') throw faceErr;
        const msg = faceErr instanceof Error ? faceErr.message : 'Face restoration error';
        if (!srModelUsed) {
          throw new Error(`Face restoration failed: ${msg}`);
        }
        warnings.push(
          `Face restoration model could not run (${msg}). Real-ESRGAN enhanced full image is preserved.`
        );
        setStageStatus('restoring-faces', 'warning', 'Unavailable — full-photo AI result kept');
      }
    } else if (shouldRunFaceRestore && faces.length === 0) {
      setStageStatus('restoring-faces', 'skipped', 'No face detected');
      if (settings.mode === 'face') {
        warnings.push('No visible face was detected in this photo. Output uses image fitting and sharpening only.');
      }
    } else {
      setStageStatus('restoring-faces', 'skipped', 'Face enhancement off');
    }

    // 6. Generate exact final output resolution (default 2440×2578 px)
    throwIfAborted(options.signal);
    setStageStatus('generating-resolution', 'active');
    emit({
      stage: 'generating-resolution',
      stageLabel: 'Generating final resolution',
      progress: 91,
      detail: `Fitting to exact ${settings.outputWidth} × ${settings.outputHeight} px (${settings.fitMode})...`,
    });
    await yieldToMain();

    const finalCanvas = renderExactResolutionCanvas(
      workingCanvas,
      settings.outputWidth,
      settings.outputHeight,
      settings.fitMode,
      faces
    );
    releaseCanvas(workingCanvas);
    workingCanvas = null;

    // 7. Apply controlled sharpening, detail enhancement & natural colour match at final resolution
    if (
      settings.sharpening > 0 ||
      settings.detailEnhancement > 0 ||
      settings.colorCorrection
    ) {
      await applyPostEnhancementsAsync(
        finalCanvas,
        {
          sharpening: settings.sharpening,
          detailEnhancement: settings.detailEnhancement,
          colorCorrection: settings.colorCorrection,
        },
        options.signal
      );
    }

    if (isCanvasNearlyBlack(finalCanvas) && !isCanvasNearlyBlack(sourceCanvas)) {
      releaseCanvas(finalCanvas);
      throw new Error('Output frame rendered blank on this device. Please try again with a smaller photo or 2× upscale.');
    }

    setStageStatus(
      'generating-resolution',
      'done',
      `Exact ${finalCanvas.width} × ${finalCanvas.height} px`
    );

    // 8. Build fast aligned before/after preview URLs (scaled to <=1220px for silky slider drag)
    throwIfAborted(options.signal);
    setStageStatus('preparing-download', 'active');
    emit({
      stage: 'preparing-download',
      stageLabel: 'Preparing preview & download',
      progress: 96,
      detail: 'Creating crisp comparison view...',
    });

    await yieldToMain();
    const previewMaxW = 1100;
    const previewScale = Math.min(1, previewMaxW / finalCanvas.width);
    const prevW = Math.max(1, Math.round(finalCanvas.width * previewScale));
    const prevH = Math.max(1, Math.round(finalCanvas.height * previewScale));

    const enhPreviewCanvas = resizeCanvasHighQuality(finalCanvas, prevW, prevH);
    const enhBlob = await canvasToBlobAsync(
      isCanvasNearlyBlack(enhPreviewCanvas) && !isCanvasNearlyBlack(sourceCanvas)
        ? finalCanvas
        : enhPreviewCanvas,
      'image/jpeg',
      0.92
    );
    releaseCanvas(enhPreviewCanvas);

    await yieldToMain();
    const origPreviewCanvas = renderExactResolutionCanvas(
      sourceCanvas,
      prevW,
      prevH,
      settings.fitMode,
      faces
    );
    const origBlob = await canvasToBlobAsync(origPreviewCanvas, 'image/jpeg', 0.92);
    releaseCanvas(origPreviewCanvas);

    const enhancedPreviewUrl = URL.createObjectURL(enhBlob);
    const originalAlignedUrl = URL.createObjectURL(origBlob);

    setStageStatus('preparing-download', 'done', 'Ready');
    const elapsedMs = performance.now() - startTime;

    emit({
      stage: 'preparing-download',
      stageLabel: 'Enhancement complete',
      progress: 100,
      detail: `${finalCanvas.width} × ${finalCanvas.height} px ready`,
      elapsedMs,
    });

    return {
      enhancedCanvas: finalCanvas,
      enhancedPreviewUrl,
      originalAlignedUrl,
      width: finalCanvas.width,
      height: finalCanvas.height,
      facesDetected: faces.length,
      facesRestored,
      backendUsed: currentBackend,
      srModelUsed,
      faceModelUsed,
      elapsedMs,
      warnings,
      quality,
    };
  } catch (err) {
    if (workingCanvas) {
      releaseCanvas(workingCanvas);
      workingCanvas = null;
    }
    throw err;
  }
}
