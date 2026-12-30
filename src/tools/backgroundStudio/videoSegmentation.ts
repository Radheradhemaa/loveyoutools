import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import { installMediaPipeLogGuard, wrapMediaPipeModuleFactory } from '../../lib/mediapipeLogGuard';
import { hexToRgb } from './maskEngine';
import type { VideoAiConfig, VideoChromaConfig } from './types';

const MEDIAPIPE_WASM_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm';
const MEDIAPIPE_VIDEO_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite';

let videoSegmenter: ImageSegmenter | null = null;
let loadPromise: Promise<ImageSegmenter> | null = null;
let lastVideoTimestampMs = -1;

export interface VideoAiLoadStatus {
  stage: 'idle' | 'loading' | 'ready' | 'error';
  progress: number;
  message: string;
}

/**
 * Loads the real MediaPipe Selfie Multiclass segmenter in VIDEO running mode.
 * Reports genuine download/initialization progress and surfaces errors transparently.
 */
export async function loadVideoSegmenter(
  onStatus?: (status: VideoAiLoadStatus) => void
): Promise<ImageSegmenter> {
  if (videoSegmenter) {
    onStatus?.({ stage: 'ready', progress: 100, message: 'AI video model ready' });
    return videoSegmenter;
  }
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      onStatus?.({ stage: 'loading', progress: 18, message: 'Loading MediaPipe vision runtime...' });
      const { FilesetResolver, ImageSegmenter: MpImageSegmenter } = await import(
        '@mediapipe/tasks-vision'
      );

      installMediaPipeLogGuard();
      onStatus?.({ stage: 'loading', progress: 45, message: 'Initializing segmentation model...' });

      const options = {
        baseOptions: {
          modelAssetPath: MEDIAPIPE_VIDEO_MODEL_URL,
          delegate: 'GPU' as const,
        },
        runningMode: 'VIDEO' as const,
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      };

      const cpuOptions = {
        ...options,
        baseOptions: {
          modelAssetPath: MEDIAPIPE_VIDEO_MODEL_URL,
          delegate: 'CPU' as const,
        },
      };

      let segmenter: ImageSegmenter | null = null;

      // Try local Vite-bundled WASM first, then CDN resolver (CPU fallback for WebGL/GPU limits)
      try {
        const [{ default: ModuleFactory }, { default: mpWasmBinaryUrl }] = await Promise.all([
          import('@mediapipe/tasks-vision/vision_wasm_module_internal.js'),
          import('@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url'),
        ]);
        (self as unknown as { ModuleFactory?: unknown }).ModuleFactory =
          wrapMediaPipeModuleFactory(ModuleFactory);
        onStatus?.({ stage: 'loading', progress: 72, message: 'Downloading portrait model weights...' });
        try {
          segmenter = await MpImageSegmenter.createFromOptions(
            { wasmLoaderPath: '', wasmBinaryPath: mpWasmBinaryUrl },
            options
          );
        } catch {
          segmenter = await MpImageSegmenter.createFromOptions(
            { wasmLoaderPath: '', wasmBinaryPath: mpWasmBinaryUrl },
            cpuOptions
          );
        }
      } catch {
        onStatus?.({ stage: 'loading', progress: 72, message: 'Loading model fallback runtime...' });
        const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_CDN);
        try {
          segmenter = await MpImageSegmenter.createFromOptions(vision, options);
        } catch {
          segmenter = await MpImageSegmenter.createFromOptions(vision, cpuOptions);
        }
      }

      if (!segmenter) {
        throw new Error('Could not initialize video segmentation model.');
      }

      videoSegmenter = segmenter;
      lastVideoTimestampMs = -1;
      onStatus?.({ stage: 'ready', progress: 100, message: 'AI video model ready' });
      return segmenter;
    } catch (err) {
      loadPromise = null;
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to load AI video segmentation model. You can still use Green Screen chroma key.';
      onStatus?.({ stage: 'error', progress: 0, message: msg });
      throw err instanceof Error ? err : new Error(msg);
    }
  })();

  return loadPromise;
}

export function resetVideoSegmenterTimestamp(): void {
  lastVideoTimestampMs = -1;
}

export function isVideoSegmenterReady(): boolean {
  return Boolean(videoSegmenter);
}

/**
 * Computes a temporally smoothed foreground alpha mask (0..1) from a video frame.
 */
export function segmentVideoFrame(
  video: HTMLVideoElement,
  segCanvas: HTMLCanvasElement,
  aiConfig: VideoAiConfig,
  prevMask: Float32Array | null,
  prevW: number,
  prevH: number
): { mask: Float32Array; width: number; height: number } | null {
  if (!videoSegmenter || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return null;
  }

  const maxSide =
    aiConfig.quality === 'speed' ? 160 : aiConfig.quality === 'quality' ? 256 : 208;
  const aspect = video.videoWidth / Math.max(1, video.videoHeight);
  const w = aspect >= 1 ? maxSide : Math.max(32, Math.round(maxSide * aspect));
  const h = aspect >= 1 ? Math.max(32, Math.round(maxSide / aspect)) : maxSide;

  if (segCanvas.width !== w) segCanvas.width = w;
  if (segCanvas.height !== h) segCanvas.height = h;
  const sCtx = segCanvas.getContext('2d', { willReadFrequently: true });
  if (!sCtx) return null;

  sCtx.drawImage(video, 0, 0, w, h);

  const nowTs = Math.max(lastVideoTimestampMs + 1, Math.round(performance.now()));
  lastVideoTimestampMs = nowTs;

  let result: ReturnType<ImageSegmenter['segmentForVideo']> | null = null;
  try {
    result = videoSegmenter.segmentForVideo(segCanvas, nowTs);
    const masks = result?.confidenceMasks;
    if (!masks || masks.length < 1) return null;

    const bgMask = masks[0].getAsFloat32Array();
    const mw = masks[0].width;
    const mh = masks[0].height;
    const len = mw * mh;
    const curr = new Float32Array(len);

    // Combine background probability inverse with slight curve to crisp up hair/shoulder silhouettes
    const smoothFactor = Math.max(0, Math.min(0.88, aiConfig.temporalSmoothing / 100));
    const canBlend = Boolean(prevMask && prevW === mw && prevH === mh && smoothFactor > 0.02);

    for (let i = 0; i < len; i++) {
      let fg = 1 - bgMask[i];
      // Push confident foreground/background solidly while keeping semi-transparent anti-aliased edge
      if (fg <= 0.14) fg = 0;
      else if (fg >= 0.86) fg = 1;
      else fg = (fg - 0.14) / 0.72;

      if (canBlend && prevMask) {
        const prev = prevMask[i];
        // Motion-adaptive EMA: fast motion snaps quickly (less ghosting), steady areas smooth flicker
        const diff = Math.abs(fg - prev);
        const effSmooth = diff > 0.45 ? smoothFactor * 0.35 : smoothFactor;
        curr[i] = fg * (1 - effSmooth) + prev * effSmooth;
      } else {
        curr[i] = fg;
      }
    }

    return { mask: curr, width: mw, height: mh };
  } catch {
    return null;
  } finally {
    if (result && typeof result.close === 'function') {
      result.close();
    }
  }
}

/**
 * Broadcast-quality YCbCr Chroma Key + Spill Suppression + optional AI mask fusion.
 * Operates directly on RGBA ImageData in-place for high FPS on desktop and mobile.
 */
export function applyVideoKeyingToImageData(
  imgData: ImageData,
  chroma: VideoChromaConfig,
  aiMask: { mask: Float32Array; width: number; height: number } | null,
  expandOffset: number
): void {
  const data = imgData.data;
  const w = imgData.width;
  const h = imgData.height;

  const useChroma = chroma.enabled;
  const useAi = Boolean(aiMask && aiMask.mask.length > 0);

  if (!useChroma && !useAi) return;

  const [kr, kg, kb] = hexToRgb(chroma.keyColor);
  const kCb = -0.168736 * kr - 0.331264 * kg + 0.5 * kb + 128;
  const kCr = 0.5 * kr - 0.418688 * kg - 0.081312 * kb + 128;
  const tol = Math.max(4, chroma.tolerance * 1.15);
  const soft = Math.max(1, chroma.softness * 0.9);
  const spill = Math.max(0, Math.min(1, chroma.spill / 100));
  const isGreenKey = kg >= kr && kg >= kb;
  const isBlueKey = kb > kr && kb > kg;

  const maskData = aiMask?.mask ?? null;
  const mw = aiMask?.width ?? 0;
  const mh = aiMask?.height ?? 0;
  const bias = Math.max(-0.35, Math.min(0.35, expandOffset * 0.03));

  for (let y = 0; y < h; y++) {
    const my = useAi ? Math.min(mh - 1, Math.floor((y / h) * mh)) : 0;
    const mRow = my * mw;
    const pRow = y * w;

    for (let x = 0; x < w; x++) {
      const p = (pRow + x) * 4;
      let r = data[p];
      let g = data[p + 1];
      let b = data[p + 2];
      let alpha = 1;

      if (useChroma) {
        const cb = -0.168736 * r - 0.331264 * g + 0.5 * b + 128;
        const cr = 0.5 * r - 0.418688 * g - 0.081312 * b + 128;
        const dist = Math.hypot(cb - kCb, cr - kCr);

        if (dist <= tol) {
          alpha = 0;
        } else if (dist < tol + soft) {
          const t = (dist - tol) / soft;
          alpha = t * t * (3 - 2 * t);
        }

        // Spill suppression prevents green/blue color fringe on hair & clothing
        if (spill > 0 && alpha > 0) {
          if (isGreenKey) {
            const limit = Math.max(r, b) * (1.02 - spill * 0.14);
            if (g > limit) {
              const reduce = (g - limit) * spill;
              g = Math.max(0, Math.round(g - reduce));
            }
          } else if (isBlueKey) {
            const limit = Math.max(r, g) * (1.02 - spill * 0.14);
            if (b > limit) {
              const reduce = (b - limit) * spill;
              b = Math.max(0, Math.round(b - reduce));
            }
          }
          data[p] = r;
          data[p + 1] = g;
          data[p + 2] = b;
        }
      }

      if (useAi && maskData) {
        const mx = Math.min(mw - 1, Math.floor((x / w) * mw));
        let mVal = maskData[mRow + mx] + bias;
        if (mVal < 0) mVal = 0;
        else if (mVal > 1) mVal = 1;
        alpha = useChroma ? Math.min(alpha, mVal) : mVal;
      }

      data[p + 3] = Math.round(alpha * 255);
    }
  }
}

export function disposeVideoSegmenter(): void {
  if (videoSegmenter) {
    try {
      videoSegmenter.close();
    } catch {
      // ignore
    }
    videoSegmenter = null;
  }
  loadPromise = null;
  lastVideoTimestampMs = -1;
}
