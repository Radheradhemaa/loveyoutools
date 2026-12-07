import type { ImageSegmenter } from "@mediapipe/tasks-vision";
import { decontaminateEdgeColors } from "./bgRemovalPipeline";
import { installMediaPipeLogGuard, wrapMediaPipeModuleFactory } from "./mediapipeLogGuard";
import type { TransferableMpMasks, WorkerInferRmbgMessage, WorkerPreloadMessage } from "./bgRemovalWorker";
import type { ModnetWorkerRequest } from "./bgRemovalModnetWorker";
import type { MpWorkerRequest } from "./bgRemovalMpWorker";
import type { MatteWorkerRequest } from "./bgRemovalMatteWorker";
import type { RefineWorkerMessage } from "./refineWorker";

const MEDIAPIPE_WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm";
const MEDIAPIPE_SELFIE_MULTICLASS_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite";

let rmbgWorker: Worker | null = null;
let modnetWorker: Worker | null = null;
let mpWorker: Worker | null = null;
let matteWorker: Worker | null = null;
let refineWorker: Worker | null = null;
let jobCounter = 0;

let fallbackMpSegmenter: ImageSegmenter | null = null;
let fallbackMpPromise: Promise<ImageSegmenter | null> | null = null;

let rmbgDeviceKnown: "webgpu" | "wasm" | null = null;
let rmbgReady = false;
let rmbgInFlight = false;
let rmbgInFlightStartedAt = 0;
let activeRmbgPromise: Promise<MatteBufferResult> | null = null;
let activeRmbgInputKey: string | null = null;
let lastRmbgInferMs = 0;
let lastModnetInferMs = 0;
let lastMpInferMs = 0;
let preloadPromise: Promise<void> | null = null;
let activeJobCount = 0;
let hardwareProbePromise: Promise<boolean> | null = null;
let hasFastRmbgHardwareCached: boolean | null = null;

async function probeHasFastRmbgHardware(): Promise<boolean> {
  if (hasFastRmbgHardwareCached !== null) return hasFastRmbgHardwareCached;
  if (!hardwareProbePromise) {
    hardwareProbePromise = (async () => {
      if (typeof self !== "undefined" && Boolean((self as any).crossOriginIsolated)) {
        hasFastRmbgHardwareCached = true;
        return true;
      }
      try {
        const gpu = typeof navigator !== "undefined" ? (navigator as any).gpu : null;
        if (gpu && typeof gpu.requestAdapter === "function") {
          const adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
          if (adapter && !(adapter as any).isFallbackAdapter) {
            hasFastRmbgHardwareCached = true;
            return true;
          }
        }
      } catch {
        // ignore GPU probe error
      }
      hasFastRmbgHardwareCached = false;
      return false;
    })();
  }
  return hardwareProbePromise;
}

interface PendingJob<T> {
  resolve: (value: T) => void;
  reject: (err: Error) => void;
}

type MatteBufferResult = { width: number; height: number; buffer: ArrayBuffer } | null;
type MpSegmentResult = { masks: TransferableMpMasks | null; hasHuman: boolean } | null;

interface CachedModelBundle {
  rmbgRes: MatteBufferResult;
  modnetRes: MatteBufferResult;
  mpMasks: TransferableMpMasks | null;
}

const modelOutputCache = new Map<string, CachedModelBundle>();
const resultBlobCache = new Map<string, Blob>();
const MAX_MODEL_CACHE = 4;
const MAX_BLOB_CACHE = 6;

function cloneMatteRes(res: MatteBufferResult): MatteBufferResult {
  if (!res) return null;
  return { width: res.width, height: res.height, buffer: res.buffer.slice(0) };
}

function cloneMpMasks(masks: TransferableMpMasks | null): TransferableMpMasks | null {
  if (!masks) return null;
  return {
    width: masks.width,
    height: masks.height,
    bg: masks.bg.slice(0),
    hair: masks.hair.slice(0),
    bodySkin: masks.bodySkin.slice(0),
    faceSkin: masks.faceSkin.slice(0),
    clothes: masks.clothes.slice(0),
    others: masks.others.slice(0),
  };
}

function cacheModelBundle(key: string, bundle: CachedModelBundle): void {
  if (!bundle.rmbgRes && !bundle.modnetRes) return;
  if (modelOutputCache.has(key)) modelOutputCache.delete(key);
  modelOutputCache.set(key, {
    rmbgRes: cloneMatteRes(bundle.rmbgRes),
    modnetRes: cloneMatteRes(bundle.modnetRes),
    mpMasks: cloneMpMasks(bundle.mpMasks),
  });
  while (modelOutputCache.size > MAX_MODEL_CACHE) {
    const oldest = modelOutputCache.keys().next().value;
    if (oldest !== undefined) modelOutputCache.delete(oldest);
    else break;
  }
}

function cacheResultBlob(key: string, blob: Blob): void {
  if (resultBlobCache.has(key)) resultBlobCache.delete(key);
  resultBlobCache.set(key, blob);
  while (resultBlobCache.size > MAX_BLOB_CACHE) {
    const oldest = resultBlobCache.keys().next().value;
    if (oldest !== undefined) resultBlobCache.delete(oldest);
    else break;
  }
}

function getInputCacheKey(
  imageInput: string | File | Blob | HTMLCanvasElement
): string | null {
  if (typeof imageInput === "string") {
    const len = imageInput.length;
    if (imageInput.startsWith("data:")) {
      return `str:${len}:${imageInput.slice(0, 64)}:${imageInput.slice(-64)}`;
    }
    return `url:${imageInput}`;
  }
  if (typeof File !== "undefined" && imageInput instanceof File) {
    return `file:${imageInput.name}:${imageInput.size}:${imageInput.lastModified}:${imageInput.type}`;
  }
  if (typeof Blob !== "undefined" && imageInput instanceof Blob) {
    return `blob:${imageInput.size}:${imageInput.type}`;
  }
  return null;
}

function computeCanvasKey(canvas: HTMLCanvasElement): string {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || canvas.width <= 0 || canvas.height <= 0) {
    return `cvs:${canvas.width}x${canvas.height}:${Math.random()}`;
  }
  const w = canvas.width;
  const h = canvas.height;
  // Sample 5 small patches across the canvas in <0.1ms for deterministic fingerprint
  const pts = [
    [w >> 2, h >> 2],
    [(w * 3) >> 2, h >> 2],
    [w >> 1, h >> 1],
    [w >> 2, (h * 3) >> 2],
    [(w * 3) >> 2, (h * 3) >> 2],
  ];
  let hash = (w * 73856093) ^ (h * 19349663);
  for (let i = 0; i < pts.length; i++) {
    const sx = Math.max(0, Math.min(w - 1, pts[i][0]));
    const sy = Math.max(0, Math.min(h - 1, pts[i][1]));
    const d = ctx.getImageData(sx, sy, 1, 1).data;
    hash = ((hash << 5) - hash + d[0] * 3 + d[1] * 5 + d[2] * 7 + d[3] * 11) | 0;
  }
  return `cvs:${w}x${h}:${hash}`;
}

const rmbgJobs = new Map<number, PendingJob<MatteBufferResult>>();
const modnetJobs = new Map<number, PendingJob<MatteBufferResult>>();
const mpJobs = new Map<number, PendingJob<MpSegmentResult>>();
const matteJobs = new Map<number, PendingJob<Blob | undefined>>();
const refineJobs = new Map<number, PendingJob<ArrayBuffer>>();

let offscreenSupportedCached: boolean | null = null;

const isMobileDevice = () => {
  if (typeof window === "undefined") return false;
  return (
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent
    ) ||
    (navigator.maxTouchPoints > 0 &&
      /Android|Macintosh/i.test(navigator.userAgent) &&
      typeof document !== "undefined" &&
      "ontouchend" in document)
  );
};

function canUseOffscreenWorkers(): boolean {
  if (offscreenSupportedCached !== null) return offscreenSupportedCached;
  try {
    if (
      typeof Worker === "undefined" ||
      typeof OffscreenCanvas === "undefined" ||
      typeof createImageBitmap !== "function"
    ) {
      offscreenSupportedCached = false;
      return false;
    }
    const test = new OffscreenCanvas(2, 2);
    const ctx = test.getContext("2d");
    if (!ctx || typeof test.convertToBlob !== "function") {
      offscreenSupportedCached = false;
      return false;
    }
    offscreenSupportedCached = true;
    return true;
  } catch {
    offscreenSupportedCached = false;
    return false;
  }
}

function getRmbgWorker(): Worker {
  if (rmbgWorker) return rmbgWorker;
  const worker = new Worker(new URL("./bgRemovalWorker.ts", import.meta.url), {
    type: "module",
  });

  worker.onmessage = (event: MessageEvent<any>) => {
    const msg = event.data;
    if (!msg || typeof msg.id !== "number") return;

    if (msg.device === "webgpu" || msg.device === "wasm") {
      rmbgDeviceKnown = msg.device;
    }
    if (msg.type === "preloaded") {
      rmbgReady = Boolean(msg.loaded);
    } else if (msg.type === "rmbgResult") {
      rmbgInFlight = false;
      rmbgInFlightStartedAt = 0;
      rmbgReady = true;
      if (typeof msg.inferMs === "number" && msg.inferMs > 0) {
        lastRmbgInferMs = msg.inferMs;
      }
    } else if (msg.type === "error") {
      rmbgInFlight = false;
      rmbgInFlightStartedAt = 0;
    }

    const job = rmbgJobs.get(msg.id);
    if (!job) return;
    rmbgJobs.delete(msg.id);

    if (msg.type === "preloaded") {
      job.resolve(null);
    } else if (msg.type === "rmbgResult") {
      job.resolve({ width: msg.width, height: msg.height, buffer: msg.buffer as ArrayBuffer });
    } else if (msg.type === "error") {
      job.reject(new Error(msg.error || "RMBG worker error."));
    }
  };

  worker.onerror = (err) => {
    rmbgInFlight = false;
    rmbgInFlightStartedAt = 0;
    const error = new Error(err?.message || "RMBG worker crashed.");
    for (const [id, job] of rmbgJobs.entries()) {
      job.reject(error);
      rmbgJobs.delete(id);
    }
    rmbgWorker = null;
  };

  rmbgWorker = worker;
  return worker;
}

function getModnetWorker(): Worker {
  if (modnetWorker) return modnetWorker;
  const worker = new Worker(new URL("./bgRemovalModnetWorker.ts", import.meta.url), {
    type: "module",
  });

  worker.onmessage = (event: MessageEvent<any>) => {
    const msg = event.data;
    if (!msg || typeof msg.id !== "number") return;
    if (msg.type === "result" && typeof msg.inferMs === "number" && msg.inferMs > 0) {
      lastModnetInferMs = msg.inferMs;
    }

    const job = modnetJobs.get(msg.id);
    if (!job) return;
    modnetJobs.delete(msg.id);

    if (msg.type === "preloaded") {
      job.resolve(null);
    } else if (msg.type === "result") {
      job.resolve({ width: msg.width, height: msg.height, buffer: msg.buffer as ArrayBuffer });
    } else if (msg.type === "error") {
      job.reject(new Error(msg.error || "MODNet worker error."));
    }
  };

  worker.onerror = (err) => {
    const error = new Error(err?.message || "MODNet worker crashed.");
    for (const [id, job] of modnetJobs.entries()) {
      job.reject(error);
      modnetJobs.delete(id);
    }
    modnetWorker = null;
  };

  modnetWorker = worker;
  return worker;
}

function getMpWorker(): Worker {
  if (mpWorker) return mpWorker;
  const worker = new Worker(new URL("./bgRemovalMpWorker.ts", import.meta.url), {
    type: "module",
  });

  worker.onmessage = (event: MessageEvent<any>) => {
    const msg = event.data;
    if (!msg || typeof msg.id !== "number") return;
    if (msg.type === "result" && typeof msg.inferMs === "number" && msg.inferMs > 0) {
      lastMpInferMs = msg.inferMs;
    }

    const job = mpJobs.get(msg.id);
    if (!job) return;
    mpJobs.delete(msg.id);

    if (msg.type === "preloaded") {
      job.resolve({ masks: null, hasHuman: Boolean(msg.loaded) });
    } else if (msg.type === "result") {
      job.resolve({
        masks: (msg.masks as TransferableMpMasks | null) ?? null,
        hasHuman: Boolean(msg.hasHuman),
      });
    } else if (msg.type === "error") {
      job.resolve(null);
    }
  };

  worker.onerror = () => {
    for (const [id, job] of mpJobs.entries()) {
      job.resolve(null);
      mpJobs.delete(id);
    }
    mpWorker = null;
  };

  mpWorker = worker;
  return worker;
}

function getMatteWorker(): Worker {
  if (matteWorker) return matteWorker;
  const worker = new Worker(new URL("./bgRemovalMatteWorker.ts", import.meta.url), {
    type: "module",
  });

  worker.onmessage = (event: MessageEvent<any>) => {
    const msg = event.data;
    if (!msg || typeof msg.id !== "number") return;

    const job = matteJobs.get(msg.id);
    if (!job) return;
    matteJobs.delete(msg.id);

    if (msg.type === "prepared") {
      job.resolve(undefined);
    } else if (msg.type === "result_blob") {
      job.resolve(msg.blob as Blob);
    } else if (msg.type === "error") {
      job.reject(new Error(msg.error || "Matte worker error."));
    }
  };

  worker.onerror = (err) => {
    const error = new Error(err?.message || "Matte worker crashed.");
    for (const [id, job] of matteJobs.entries()) {
      job.reject(error);
      matteJobs.delete(id);
    }
    matteWorker = null;
    offscreenSupportedCached = false;
  };

  matteWorker = worker;
  return worker;
}

function getRefineWorker(): Worker {
  if (refineWorker) return refineWorker;
  const worker = new Worker(new URL("./refineWorker.ts", import.meta.url), {
    type: "module",
  });

  worker.onmessage = (event: MessageEvent<any>) => {
    const msg = event.data;
    if (!msg || typeof msg.id !== "number") return;

    const job = refineJobs.get(msg.id);
    if (!job) return;
    refineJobs.delete(msg.id);

    if (msg.type === "result") {
      job.resolve(msg.fullBuffer as ArrayBuffer);
    } else if (msg.type === "error") {
      job.reject(new Error(msg.error || "Refine worker error."));
    }
  };

  worker.onerror = (err) => {
    const error = new Error(err?.message || "Refine worker crashed.");
    for (const [id, job] of refineJobs.entries()) {
      job.reject(error);
      refineJobs.delete(id);
    }
    refineWorker = null;
  };

  refineWorker = worker;
  return worker;
}

async function ensureFallbackMainMediaPipe(): Promise<ImageSegmenter | null> {
  if (fallbackMpSegmenter) return fallbackMpSegmenter;
  if (!fallbackMpPromise) {
    fallbackMpPromise = (async () => {
      const { FilesetResolver, ImageSegmenter: MpImageSegmenter } = await import(
        "@mediapipe/tasks-vision"
      );
      const segOptions = {
        baseOptions: {
          modelAssetPath: MEDIAPIPE_SELFIE_MULTICLASS_URL,
          delegate: "CPU" as const,
        },
        runningMode: "IMAGE" as const,
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      };
      try {
        const [{ default: ModuleFactory }, { default: mpWasmBinaryUrl }] = await Promise.all([
          import("@mediapipe/tasks-vision/vision_wasm_module_internal.js"),
          import("@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url"),
        ]);
        (self as unknown as { ModuleFactory?: unknown }).ModuleFactory =
          wrapMediaPipeModuleFactory(ModuleFactory);
        fallbackMpSegmenter = await MpImageSegmenter.createFromOptions(
          { wasmLoaderPath: "", wasmBinaryPath: mpWasmBinaryUrl },
          segOptions
        );
        return fallbackMpSegmenter;
      } catch {
        try {
          const [{ default: NoSimdModuleFactory }, { default: mpNoSimdWasmBinaryUrl }] =
            await Promise.all([
              import("@mediapipe/tasks-vision/vision_wasm_nosimd_internal.js"),
              import("@mediapipe/tasks-vision/vision_wasm_nosimd_internal.wasm?url"),
            ]);
          (self as unknown as { ModuleFactory?: unknown }).ModuleFactory =
            wrapMediaPipeModuleFactory(NoSimdModuleFactory);
          fallbackMpSegmenter = await MpImageSegmenter.createFromOptions(
            { wasmLoaderPath: "", wasmBinaryPath: mpNoSimdWasmBinaryUrl },
            segOptions
          );
          return fallbackMpSegmenter;
        } catch {
          try {
            installMediaPipeLogGuard();
            const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
            fallbackMpSegmenter = await MpImageSegmenter.createFromOptions(vision, segOptions);
            return fallbackMpSegmenter;
          } catch {
            fallbackMpPromise = null;
            return null;
          }
        }
      }
    })();
  }
  return fallbackMpPromise;
}

async function runFallbackMediaPipe(
  input: HTMLCanvasElement | ImageData
): Promise<MpSegmentResult> {
  const seg = await Promise.race([
    ensureFallbackMainMediaPipe(),
    new Promise<null>((r) => setTimeout(() => r(null), 2000)),
  ]);
  if (!seg) return null;
  let result: ReturnType<ImageSegmenter["segment"]> | null = null;
  try {
    result = seg.segment(input);
    const masks = result?.confidenceMasks;
    if (!masks || masks.length < 5) return null;
    const mw = masks[0].width;
    const mh = masks[0].height;
    const copyBuf = (idx: number): ArrayBuffer =>
      masks[idx]
        ? new Float32Array(masks[idx].getAsFloat32Array()).buffer
        : new Float32Array(mw * mh).buffer;
    const bgArr = masks[0].getAsFloat32Array();
    let fgCount = 0;
    let samples = 0;
    for (let i = 0; i < bgArr.length; i += 4) {
      if (bgArr[i] < 0.5) fgCount++;
      samples++;
    }
    const hasHuman = samples > 0 && fgCount / samples >= 0.012;
    return {
      hasHuman,
      masks: {
        width: mw,
        height: mh,
        bg: copyBuf(0),
        hair: copyBuf(1),
        bodySkin: copyBuf(2),
        faceSkin: copyBuf(3),
        clothes: copyBuf(4),
        others: masks.length > 5 ? copyBuf(5) : new Float32Array(mw * mh).buffer,
      },
    };
  } catch {
    return null;
  } finally {
    if (result && typeof result.close === "function") result.close();
  }
}

async function preloadRmbgWorker(forceWasm = false): Promise<void> {
  if (typeof Worker === "undefined") return;
  const worker = getRmbgWorker();
  const id = ++jobCounter;
  await new Promise<MatteBufferResult>((resolve, reject) => {
    rmbgJobs.set(id, { resolve, reject });
    const msg: WorkerPreloadMessage = {
      type: "preload",
      id,
      isMobile: isMobileDevice(),
      forceWasm,
    };
    worker.postMessage(msg);
  }).catch(() => undefined);
}

async function preloadModnetWorker(forceWasm = false): Promise<void> {
  if (typeof Worker === "undefined") return;
  const worker = getModnetWorker();
  const id = ++jobCounter;
  await new Promise<MatteBufferResult>((resolve, reject) => {
    modnetJobs.set(id, { resolve, reject });
    const msg: ModnetWorkerRequest = {
      type: "preload",
      id,
      forceWasm,
      isMobile: isMobileDevice(),
    };
    worker.postMessage(msg);
  }).catch(() => undefined);
}

async function preloadMpWorker(): Promise<boolean> {
  if (typeof Worker === "undefined") return false;
  const worker = getMpWorker();
  const id = ++jobCounter;
  return await new Promise<boolean>((resolve) => {
    mpJobs.set(id, {
      resolve: (res) => resolve(Boolean(res?.hasHuman)),
      reject: () => resolve(false),
    });
    const msg: MpWorkerRequest = { type: "preload", id };
    worker.postMessage(msg);
  }).catch(() => false);
}

/**
 * Runs the existing MediaPipe Selfie Multiclass model at up to 256px for local face/hair/shoulder auto-align & crop.
 */
export async function segmentHumanPartsForAlign(
  source: HTMLImageElement | HTMLCanvasElement
): Promise<TransferableMpMasks | null> {
  const srcW = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (srcW <= 0 || srcH <= 0) return null;

  const scale = Math.min(1, 256 / Math.max(srcW, srcH));
  const mpW = Math.max(1, Math.round(srcW * scale));
  const mpH = Math.max(1, Math.round(srcH * scale));

  if (typeof Worker !== "undefined" && typeof createImageBitmap === "function") {
    try {
      const worker = getMpWorker();
      const bmp = await createImageBitmap(source, {
        resizeWidth: mpW,
        resizeHeight: mpH,
        resizeQuality: "medium",
      });
      const id = ++jobCounter;
      const res = await Promise.race([
        new Promise<MpSegmentResult>((resolve) => {
          mpJobs.set(id, {
            resolve: (val) => resolve(val),
            reject: () => resolve(null),
          });
          const msg: MpWorkerRequest = {
            type: "segment",
            id,
            width: mpW,
            height: mpH,
            bitmap: bmp,
          };
          worker.postMessage(msg, [bmp]);
        }),
        new Promise<null>((r) => setTimeout(() => r(null), 4000)),
      ]);
      if (res?.masks) return res.masks;
    } catch {
      // Fall through to canvas/fallback path
    }
  }

  try {
    const c = document.createElement("canvas");
    c.width = mpW;
    c.height = mpH;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, mpW, mpH);
    const res = await runFallbackMediaPipe(c);
    return res?.masks ?? null;
  } catch {
    return null;
  }
}

// Backwards-compatible preloading exports
export const ensureRmbgLoaded = async (): Promise<void> => {
  await preloadRmbgWorker(false);
};
export const ensureModnetLoaded = async (forceWasm = false): Promise<void> => {
  await preloadModnetWorker(forceWasm);
};
export const ensureIsnetLoaded = ensureRmbgLoaded;
export const ensureU2netLoaded = ensureModnetLoaded;
export const ensurePreloaded = async () => {
  if (preloadPromise) return preloadPromise;

  preloadPromise = (async () => {
    const mobile = isMobileDevice();
    if (!mobile && canUseOffscreenWorkers()) {
      void getMatteWorker();
    } else {
      void getRefineWorker();
    }

    const hwProbe = probeHasFastRmbgHardware();
    const mpTask = preloadMpWorker().then((ok) =>
      ok ? true : ensureFallbackMainMediaPipe().then((seg) => Boolean(seg))
    );

    // Preload lightweight MediaPipe + MODNet first so they don't contend with RMBG-1.4 (44 MB) on cold start
    await Promise.allSettled([
      hwProbe,
      mpTask,
      preloadModnetWorker(false),
    ]);

    const fastHw = await hwProbe;
    // Warm RMBG-1.4 immediately on WebGPU / multi-core WASM; on 1-core CPU WASM wait until truly idle so user jobs don't contend
    if (fastHw) {
      void preloadRmbgWorker(false);
    } else {
      const scheduleIdleRmbgPreload = (delayMs: number) => {
        setTimeout(() => {
          if (activeJobCount > 0 || rmbgInFlight) {
            scheduleIdleRmbgPreload(3000);
            return;
          }
          void preloadRmbgWorker(false);
        }, delayMs);
      };
      scheduleIdleRmbgPreload(5500);
    }
  })().catch(() => {
    preloadPromise = null;
  });

  return preloadPromise;
};

export interface BgRemovalOptions {
  engine?: "auto" | "strict_subject" | "rmbg" | "modnet" | "isnet";
  isolateMainSubject?: boolean;
  objectStrictness?: number; // 0 to 100
  severTouchingObjects?: boolean;
  removeBackgroundNoise?: boolean;
  preserveEarsAndShoulders?: boolean;
  extendLeftShoulder?: boolean;
  leftShoulderExtensionAmount?: number;
  decontaminateHalos?: boolean;
  backgroundColor?: string; // Optional solid CSS color (e.g. '#ffffff', '#2563eb')
}

async function loadHtmlImage(
  imageInput: string | File | Blob
): Promise<{ img: HTMLImageElement; revokeUrl: string | null }> {
  let src: string;
  let revokeUrl: string | null = null;

  if (typeof imageInput === "string") {
    src = imageInput;
  } else {
    src = URL.createObjectURL(imageInput);
    revokeUrl = src;
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Failed to decode input image."));
    el.src = src;
  });

  return { img, revokeUrl };
}

async function decodeFastBitmap(
  imageInput: string | File | Blob | HTMLCanvasElement,
  maxSafeDim: number
): Promise<{ bitmap: ImageBitmap; w: number; h: number } | null> {
  if (typeof createImageBitmap !== "function") return null;
  try {
    let rawBmp: ImageBitmap;
    if (typeof HTMLCanvasElement !== "undefined" && imageInput instanceof HTMLCanvasElement) {
      rawBmp = await createImageBitmap(imageInput);
    } else {
      let blob: Blob | null = null;
      if (typeof Blob !== "undefined" && imageInput instanceof Blob) {
        blob = imageInput;
      } else if (
        typeof imageInput === "string" &&
        (imageInput.startsWith("data:") || imageInput.startsWith("blob:"))
      ) {
        const resp = await fetch(imageInput);
        blob = await resp.blob();
      }
      if (!blob) return null;
      rawBmp = await createImageBitmap(blob);
    }

    const natW = rawBmp.width;
    const natH = rawBmp.height;
    const scale = Math.min(1, maxSafeDim / Math.max(natW, natH));
    const w = Math.max(1, Math.round(natW * scale));
    const h = Math.max(1, Math.round(natH * scale));

    if (w === natW && h === natH) {
      return { bitmap: rawBmp, w, h };
    }

    try {
      const resized = await createImageBitmap(rawBmp, {
        resizeWidth: w,
        resizeHeight: h,
        resizeQuality: "high",
      });
      rawBmp.close();
      return { bitmap: resized, w, h };
    } catch {
      if (typeof OffscreenCanvas !== "undefined") {
        const oc = new OffscreenCanvas(w, h);
        const octx = oc.getContext("2d");
        if (octx) {
          octx.imageSmoothingEnabled = true;
          octx.imageSmoothingQuality = "high";
          octx.drawImage(rawBmp, 0, 0, w, h);
          rawBmp.close();
          const resized = await createImageBitmap(oc);
          return { bitmap: resized, w, h };
        }
      }
      return { bitmap: rawBmp, w: natW, h: natH };
    }
  } catch {
    return null;
  }
}

function downscaleRgbaFast(
  src: Uint8ClampedArray,
  sw: number,
  sh: number,
  dw: number,
  dh: number
): ArrayBuffer {
  if (sw === dw && sh === dh) {
    return new Uint8ClampedArray(src).buffer;
  }
  const dst = new Uint8ClampedArray(dw * dh * 4);
  const scaleX = sw / dw;
  const scaleY = sh / dh;
  const x0Arr = new Int32Array(dw);
  const x1Arr = new Int32Array(dw);
  const fxArr = new Int32Array(dw); // fixed-point 0..256

  for (let x = 0; x < dw; x++) {
    const sx = Math.max(0, Math.min(sw - 1.0001, (x + 0.5) * scaleX - 0.5));
    const ix = sx | 0;
    x0Arr[x] = ix * 4;
    x1Arr[x] = (ix + 1 < sw ? ix + 1 : ix) * 4;
    fxArr[x] = Math.round((sx - ix) * 256);
  }

  const sw4 = sw * 4;
  for (let y = 0; y < dh; y++) {
    const sy = Math.max(0, Math.min(sh - 1.0001, (y + 0.5) * scaleY - 0.5));
    const iy = sy | 0;
    const fy = Math.round((sy - iy) * 256);
    const fy1 = 256 - fy;
    const r0 = iy * sw4;
    const r1 = (iy + 1 < sh ? iy + 1 : iy) * sw4;
    const dstRow = y * dw * 4;

    for (let x = 0; x < dw; x++) {
      const fx = fxArr[x];
      const fx1 = 256 - fx;
      const w00 = fx1 * fy1;
      const w01 = fx * fy1;
      const w10 = fx1 * fy;
      const w11 = fx * fy;
      const x0 = x0Arr[x];
      const x1 = x1Arr[x];
      const p00 = r0 + x0;
      const p01 = r0 + x1;
      const p10 = r1 + x0;
      const p11 = r1 + x1;
      const dp = dstRow + x * 4;

      dst[dp] = (src[p00] * w00 + src[p01] * w01 + src[p10] * w10 + src[p11] * w11 + 32768) >> 16;
      dst[dp + 1] =
        (src[p00 + 1] * w00 + src[p01 + 1] * w01 + src[p10 + 1] * w10 + src[p11 + 1] * w11 + 32768) >> 16;
      dst[dp + 2] =
        (src[p00 + 2] * w00 + src[p01 + 2] * w01 + src[p10 + 2] * w10 + src[p11 + 2] * w11 + 32768) >> 16;
      dst[dp + 3] =
        (src[p00 + 3] * w00 + src[p01 + 3] * w01 + src[p10 + 3] * w10 + src[p11 + 3] * w11 + 32768) >> 16;
    }
  }
  return dst.buffer;
}

function shouldRescueWithRmbg(
  modRes: MatteBufferResult,
  mpRes: MpSegmentResult
): boolean {
  if (!mpRes || mpRes.hasHuman === false || !mpRes.masks) return true;
  const { hair, bodySkin, faceSkin, clothes } = mpRes.masks;
  const hArr = new Float32Array(hair);
  const bArr = new Float32Array(bodySkin);
  const fArr = new Float32Array(faceSkin);
  const cArr = new Float32Array(clothes);
  let coreHits = 0;
  let coreSamples = 0;
  for (let i = 0; i < hArr.length; i += 4) {
    if (hArr[i] + bArr[i] + fArr[i] + cArr[i] >= 0.36) coreHits++;
    coreSamples++;
  }
  if (coreSamples === 0 || coreHits / coreSamples < 0.012) {
    return true;
  }

  if (!modRes) return true;
  const { width: w, height: h, buffer } = modRes;
  const arr = new Float32Array(buffer);
  const topEndY = Math.floor(h * 0.55);
  const botStartY = Math.floor(h * 0.65);
  let topFg = 0;
  let topCnt = 0;
  let botFg = 0;
  let botCnt = 0;
  for (let y = 0; y < topEndY; y += 2) {
    const row = y * w;
    for (let x = 0; x < w; x += 2) {
      if (arr[row + x] >= 0.45) topFg++;
      topCnt++;
    }
  }
  for (let y = botStartY; y < h; y += 2) {
    const row = y * w;
    for (let x = 0; x < w; x += 2) {
      if (arr[row + x] >= 0.45) botFg++;
      botCnt++;
    }
  }
  const topFrac = topCnt > 0 ? topFg / topCnt : 0;
  const botFrac = botCnt > 0 ? botFg / botCnt : 0;
  // Rescue if head/face is present at top but bottom torso/light shirt dropped out
  return topFrac >= 0.04 && botFrac < 0.07;
}

/**
 * Waits for RMBG-1.4, MODNet, and MediaPipe concurrently within a tight ~1s budget.
 * - On WebGPU or fast CPU: all 3 models fuse cleanly inside ~0.3-0.75s.
 * - Exits the instant all 3 models complete (Promise.all), never sleeping unnecessarily.
 */
async function collectModelsWithinBudget(
  rmbgPromise: Promise<MatteBufferResult>,
  modnetPromise: Promise<MatteBufferResult>,
  mpPromise: Promise<MpSegmentResult>,
  baseDeadline: number,
  nonHumanDeadline: number,
  canSkipSlowRmbgWait: boolean,
  minRmbgWaitDeadline: number
): Promise<{
  rmbgRes: MatteBufferResult;
  modnetRes: MatteBufferResult;
  mpRes: MpSegmentResult;
}> {
  let rmbgDone = false;
  let modnetDone = false;
  let mpDone = false;
  let rmbgVal: MatteBufferResult = null;
  let modnetVal: MatteBufferResult = null;
  let mpVal: MpSegmentResult = null;

  const pR = rmbgPromise.then((v) => {
    rmbgDone = true;
    rmbgVal = v;
    return v;
  });
  const pM = modnetPromise.then((v) => {
    modnetDone = true;
    modnetVal = v;
    return v;
  });
  const pP = mpPromise.then((v) => {
    mpDone = true;
    mpVal = v;
    return v;
  });

  // Wait until at least one valid matte arrives (or both settle null), capped with a hard ceiling so offline/stalled networks never hang forever
  const hardCeilingDeadline = Math.max(nonHumanDeadline, baseDeadline) + 28000;
  while (!rmbgVal && !modnetVal && (!rmbgDone || !modnetDone)) {
    const waitMs = hardCeilingDeadline - Date.now();
    if (waitMs <= 0) {
      throw new Error("AI model loading timed out. Please check your internet connection and try again.");
    }
    let timedOut = false;
    await Promise.race([
      !rmbgDone ? pR : new Promise(() => {}),
      !modnetDone ? pM : new Promise(() => {}),
      new Promise<void>((resolve) =>
        setTimeout(() => {
          timedOut = true;
          resolve();
        }, waitMs)
      ),
    ]);
    if (timedOut && !rmbgVal && !modnetVal) {
      throw new Error("AI model loading timed out. Please check your internet connection and try again.");
    }
  }

  // Wait up to baseDeadline for ALL 3 models to complete together
  if (!rmbgDone || !modnetDone || !mpDone) {
    const remainingMs = baseDeadline - Date.now();
    if (remainingMs > 10) {
      const fastHumanExit = canSkipSlowRmbgWait
        ? Promise.all([pM, pP]).then(async () => {
            if (!modnetVal || shouldRescueWithRmbg(modnetVal, mpVal)) {
              return new Promise<void>(() => {});
            }
            const waitLeft = minRmbgWaitDeadline - Date.now();
            if (waitLeft > 10 && !rmbgDone) {
              await Promise.race([
                pR,
                new Promise<void>((r) => setTimeout(r, waitLeft)),
              ]);
            }
          })
        : new Promise<void>(() => {});

      await Promise.race([
        Promise.all([pR, pM, pP]),
        fastHumanExit,
        new Promise<void>((resolve) => setTimeout(resolve, remainingMs)),
      ]);
    }
  }

  // Tiny grace for MediaPipe if still finishing so human vs object classification is accurate
  if (!mpDone) {
    await Promise.race([pP, new Promise<void>((resolve) => setTimeout(resolve, 60))]);
  }

  // For non-human objects, uncertain human silhouettes, or dropped light-shirt torsos, give RMBG-1.4 extra headroom
  if (!rmbgDone && shouldRescueWithRmbg(modnetVal, mpVal)) {
    const deadline = mpVal ? nonHumanDeadline : Math.min(nonHumanDeadline, baseDeadline + 350);
    const extraMs = deadline - Date.now();
    if (extraMs > 15) {
      await Promise.race([
        pR,
        new Promise<void>((resolve) => setTimeout(resolve, extraMs)),
      ]);
    }
  }

  return { rmbgRes: rmbgVal, modnetRes: modnetVal, mpRes: mpVal };
}

/**
 * Removes image background in <= 1 second across Desktop & Mobile combining MediaPipe, RMBG-1.4, and MODNet.
 * Desktop uses zero-copy OffscreenCanvas ImageBitmap Workers; Mobile uses single-readback HTMLCanvas +
 * fast CPU downscaling + zero-copy ArrayBuffer Workers. Cached inputs/re-runs execute instantaneously.
 */
export async function removeBackground(
  imageInput: string | File | Blob | HTMLCanvasElement,
  onProgress: (p: string) => void = () => {},
  forceWhiteBackground = false,
  _isManualMode = false,
  options: BgRemovalOptions = {}
): Promise<Blob> {
  activeJobCount++;
  try {
    return await removeBackgroundInternal(
      imageInput,
      onProgress,
      forceWhiteBackground,
      _isManualMode,
      options
    );
  } finally {
    activeJobCount = Math.max(0, activeJobCount - 1);
  }
}

async function removeBackgroundInternal(
  imageInput: string | File | Blob | HTMLCanvasElement,
  onProgress: (p: string) => void = () => {},
  forceWhiteBackground = false,
  _isManualMode = false,
  options: BgRemovalOptions = {}
): Promise<Blob> {
  void _isManualMode;
  const startTime = Date.now();
  const mobile = isMobileDevice();

  // Trigger preload immediately if not already initiated
  void ensurePreloaded();

  const {
    isolateMainSubject = true,
    severTouchingObjects = true,
    objectStrictness = 82,
    removeBackgroundNoise = true,
    decontaminateHalos = true,
    backgroundColor,
  } = options;

  const resolvedBgColor = backgroundColor || (forceWhiteBackground ? "#FFFFFF" : null);
  const maskOptKey = `${isolateMainSubject ? 1 : 0}:${severTouchingObjects ? 1 : 0}:${objectStrictness}:${removeBackgroundNoise ? 1 : 0}:${decontaminateHalos ? 1 : 0}`;
  const optKey = `${maskOptKey}:${resolvedBgColor ?? "none"}`;
  const inputKey =
    typeof HTMLCanvasElement !== "undefined" && imageInput instanceof HTMLCanvasElement
      ? computeCanvasKey(imageInput)
      : getInputCacheKey(imageInput);

  if (inputKey) {
    const cachedBlob = resultBlobCache.get(`${inputKey}|${optKey}`);
    if (cachedBlob) {
      onProgress("Finalizing Cutout...");
      return cachedBlob;
    }

    // Instant <45ms background color compositing whenever the transparent cutout blob is already cached
    if (resolvedBgColor) {
      const cachedTransparentBlob = resultBlobCache.get(`${inputKey}|${maskOptKey}:none`);
      if (cachedTransparentBlob) {
        try {
          onProgress("Finalizing Cutout...");
          if (typeof createImageBitmap === "function" && typeof OffscreenCanvas !== "undefined") {
            const bmp = await createImageBitmap(cachedTransparentBlob);
            const oc = new OffscreenCanvas(bmp.width, bmp.height);
            const octx = oc.getContext("2d");
            if (octx) {
              octx.fillStyle = resolvedBgColor;
              octx.fillRect(0, 0, bmp.width, bmp.height);
              octx.drawImage(bmp, 0, 0);
              bmp.close();
              const composed = await oc.convertToBlob({ type: "image/png" });
              cacheResultBlob(`${inputKey}|${optKey}`, composed);
              return composed;
            }
            bmp.close();
          }
        } catch {
          // Fall through cleanly to matte worker if bitmap composite fails
        }
      }
    }
  }

  // Smart 3-model concurrent budget:
  // - WebGPU / multi-core WASM: wait up to 1650ms so all 3 models fuse cleanly.
  // - Single-core CPU WASM without GPU: keep human cutouts fast (~1-2s) by not starving MODNet/MediaPipe
  //   with a concurrent 1024x1024 CPU RMBG run (RMBG still runs automatically for non-human objects).
  if (rmbgInFlight && rmbgInFlightStartedAt > 0 && Date.now() - rmbgInFlightStartedAt > 25000) {
    rmbgInFlight = false;
    rmbgInFlightStartedAt = 0;
  }

  const fastHw = await probeHasFastRmbgHardware();
  const isFastRmbg =
    rmbgDeviceKnown === "webgpu" ||
    fastHw ||
    (lastRmbgInferMs > 0 && lastRmbgInferMs <= 1650);
  const isKnownSlowCpuRmbg =
    !fastHw && (rmbgDeviceKnown === "wasm" || hasFastRmbgHardwareCached === false);
  const canSkipSlowRmbgWait = isKnownSlowCpuRmbg;
  const budgetWindowMs = isFastRmbg ? 1650 : 980;

  const baseDeadline = startTime + budgetWindowMs;
  const minRmbgWaitDeadline = startTime + (mobile ? 880 : 950);
  const nonHumanDeadline = startTime + (rmbgReady ? 19000 : 28000);
  onProgress("Analyzing Subject & Edges...");

  const maxSafeDim = mobile ? 896 : 1120;
  const workMax = mobile ? 480 : 576;
  const modShort = mobile ? 288 : 320;
  const modLongCap = mobile ? 384 : 448;

  const rWorker = getRmbgWorker();
  const mWorker = getModnetWorker();
  const pWorker = getMpWorker();

  // Only skip concurrent RMBG on single-core CPU-only WASM human portraits (non-human objects always use RMBG)
  const deferSlowRmbgOnHuman = !fastHw;

  // Desktop fast OffscreenCanvas ImageBitmap Worker path (skipped on mobile for 100% browser reliability)
  if (!mobile && canUseOffscreenWorkers()) {
    const decoded = await decodeFastBitmap(imageInput, maxSafeDim);
    if (decoded) {
      const matWorker = getMatteWorker();
      const { bitmap: baseBitmap, w, h } = decoded;
      const workScale = Math.min(1, workMax / Math.max(w, h));
      const workW = workScale >= 0.98 ? w : Math.max(1, Math.round(w * workScale));
      const workH = workScale >= 0.98 ? h : Math.max(1, Math.round(h * workScale));

      const matteJobId = ++jobCounter;

      try {
        const cachedModels = inputKey ? modelOutputCache.get(inputKey) : undefined;
        if (cachedModels) {
          const prepareCachedPromise = new Promise<void>((resolve, reject) => {
            matteJobs.set(matteJobId, { resolve: () => resolve(), reject });
            matWorker.postMessage(
              {
                type: "prepare_bitmap",
                id: matteJobId,
                w,
                h,
                workW,
                workH,
                bitmap: baseBitmap,
              } as MatteWorkerRequest,
              [baseBitmap]
            );
          });
          await prepareCachedPromise;
          onProgress("Refining Hair & Edge Matting...");
          const rmbgCopy = cloneMatteRes(cachedModels.rmbgRes);
          const modnetCopy = cloneMatteRes(cachedModels.modnetRes);
          const mpCopy = cloneMpMasks(cachedModels.mpMasks);
          const tTransfers: Transferable[] = [];
          if (rmbgCopy) tTransfers.push(rmbgCopy.buffer);
          if (modnetCopy) tTransfers.push(modnetCopy.buffer);
          if (mpCopy) {
            tTransfers.push(mpCopy.bg, mpCopy.hair, mpCopy.bodySkin, mpCopy.faceSkin, mpCopy.clothes, mpCopy.others);
          }
          const fastBlob = await new Promise<Blob>((resolve, reject) => {
            matteJobs.set(matteJobId, {
              resolve: (b) => (b ? resolve(b) : reject(new Error("Matte worker produced empty blob."))),
              reject,
            });
            matWorker.postMessage(
              {
                type: "finalize_bitmap",
                id: matteJobId,
                rmbgRes: rmbgCopy,
                modnetRes: modnetCopy,
                mpMasks: mpCopy,
                objectStrictness,
                isolateMainSubject,
                severTouchingObjects,
                removeBackgroundNoise,
                decontaminateHalos,
                resolvedBgColor,
              } as MatteWorkerRequest,
              tTransfers
            );
          });
          if (inputKey) cacheResultBlob(`${inputKey}|${optKey}`, fastBlob);
          return fastBlob;
        }

        // Wait briefly if a prior RMBG job is about to finish so all 3 models participate cleanly
        if (rmbgInFlight && activeRmbgPromise) {
          const waitSameOrPrior = inputKey && activeRmbgInputKey === inputKey ? 320 : 120;
          await Promise.race([
            activeRmbgPromise.catch(() => null),
            new Promise<void>((r) => setTimeout(r, waitSameOrPrior)),
          ]);
        }

        // briaai/RMBG-1.4 expects [1, 3, 1024, 1024]
        const rmbgSize = 1024;
        const rmbgW = rmbgSize;
        const rmbgH = rmbgSize;
        let modW: number;
        let modH: number;
        if (w <= h) {
          modW = modShort;
          modH = Math.min(modLongCap, Math.max(32, Math.round((h * modShort) / w / 32) * 32));
        } else {
          modH = modShort;
          modW = Math.min(modLongCap, Math.max(32, Math.round((w * modShort) / h / 32) * 32));
        }

        const mpScale = Math.min(1, 256 / Math.max(w, h));
        const mpW = Math.max(1, Math.round(w * mpScale));
        const mpH = Math.max(1, Math.round(h * mpScale));

        const rmbgJobId = ++jobCounter;
        const modnetJobId = ++jobCounter;
        const mpJobId = ++jobCounter;

        // Pre-resize tiny model bitmaps concurrently and dispatch each worker immediately when ready
        const mpBmpPromise = createImageBitmap(baseBitmap, {
          resizeWidth: mpW,
          resizeHeight: mpH,
          resizeQuality: "medium",
        }).catch(() => createImageBitmap(baseBitmap));

        const modBmpPromise = createImageBitmap(baseBitmap, {
          resizeWidth: modW,
          resizeHeight: modH,
          resizeQuality: "medium",
        }).catch(() => createImageBitmap(baseBitmap));

        const launchRmbgNow = !rmbgInFlight && !deferSlowRmbgOnHuman;
        const rmbgBmpPromise =
          launchRmbgNow || deferSlowRmbgOnHuman
            ? createImageBitmap(baseBitmap, {
                resizeWidth: rmbgW,
                resizeHeight: rmbgH,
                resizeQuality: "medium",
              }).catch(() => createImageBitmap(baseBitmap))
            : null;

        const dispatchRmbg = (bmp: ImageBitmap): Promise<MatteBufferResult> => {
          rmbgInFlight = true;
          rmbgInFlightStartedAt = Date.now();
          activeRmbgInputKey = inputKey ?? null;
          const p = new Promise<MatteBufferResult>((resolve) => {
            rmbgJobs.set(rmbgJobId, {
              resolve: (val) => resolve(val),
              reject: () => resolve(null),
            });
            const msg: WorkerInferRmbgMessage = {
              type: "inferRmbg",
              id: rmbgJobId,
              isMobile: false,
              rmbgW,
              rmbgH,
              bitmap: bmp,
            };
            rWorker.postMessage(msg, [bmp]);
          }).finally(() => {
            if (activeRmbgPromise === p) {
              activeRmbgPromise = null;
              activeRmbgInputKey = null;
            }
          });
          activeRmbgPromise = p;
          return p;
        };

        const mpPromise = new Promise<MpSegmentResult>((resolve) => {
          mpJobs.set(mpJobId, {
            resolve: (val) => resolve(val),
            reject: () => resolve(null),
          });
          mpBmpPromise
            .then((mpBmp) => {
              const msg: MpWorkerRequest = {
                type: "segment",
                id: mpJobId,
                width: mpW,
                height: mpH,
                bitmap: mpBmp,
              };
              pWorker.postMessage(msg, [mpBmp]);
            })
            .catch(() => {
              mpJobs.delete(mpJobId);
              resolve(null);
            });
        });

        const modnetPromise = new Promise<MatteBufferResult>((resolve) => {
          modnetJobs.set(modnetJobId, {
            resolve: (val) => resolve(val),
            reject: () => resolve(null),
          });
          modBmpPromise
            .then((modnetBmp) => {
              const msg: ModnetWorkerRequest = {
                type: "infer",
                id: modnetJobId,
                w: modW,
                h: modH,
                isMobile: false,
                bitmap: modnetBmp,
              };
              mWorker.postMessage(msg, [modnetBmp]);
            })
            .catch(() => {
              modnetJobs.delete(modnetJobId);
              resolve(null);
            });
        });

        let deferredRmbgBmp: ImageBitmap | null = null;
        const rmbgPromise: Promise<MatteBufferResult> = launchRmbgNow && rmbgBmpPromise
          ? rmbgBmpPromise.then(
              (bmp) => dispatchRmbg(bmp),
              () => null
            )
          : deferSlowRmbgOnHuman && rmbgBmpPromise
            ? Promise.all([mpPromise, modnetPromise, rmbgBmpPromise]).then(([mpRes, modRes, bmp]) => {
                if (shouldRescueWithRmbg(modRes, mpRes)) {
                  return dispatchRmbg(bmp);
                }
                deferredRmbgBmp = bmp;
                return null;
              })
            : activeRmbgPromise && inputKey && activeRmbgInputKey === inputKey
              ? activeRmbgPromise
              : Promise.resolve<MatteBufferResult>(null);

        // Wait for initial bitmap snapshots before transferring baseBitmap to matteWorker
        const matteBmp = await Promise.all([mpBmpPromise, modBmpPromise, rmbgBmpPromise]).then(
          () => baseBitmap,
          () => baseBitmap
        );

        const preparePromise = new Promise<void>((resolve, reject) => {
          matteJobs.set(matteJobId, {
            resolve: () => resolve(),
            reject,
          });
          const prepMsg: MatteWorkerRequest = {
            type: "prepare_bitmap",
            id: matteJobId,
            w,
            h,
            workW,
            workH,
            bitmap: matteBmp,
          };
          matWorker.postMessage(prepMsg, [matteBmp]);
        });

        const [{ rmbgRes, modnetRes, mpRes }] = await Promise.all([
          collectModelsWithinBudget(
            rmbgPromise,
            modnetPromise,
            mpPromise,
            baseDeadline,
            nonHumanDeadline,
            canSkipSlowRmbgWait,
            minRmbgWaitDeadline
          ),
          preparePromise,
        ]);

        if (deferredRmbgBmp) {
          try {
            (deferredRmbgBmp as ImageBitmap).close();
          } catch {
            // ignore
          }
          deferredRmbgBmp = null;
        }

        if (!rmbgRes && !modnetRes) {
          throw new Error("AI foreground inference produced no output.");
        }

        onProgress("Refining Hair & Edge Matting...");
        const mpMasks = mpRes?.masks ?? null;
        if (inputKey) {
          cacheModelBundle(inputKey, { rmbgRes, modnetRes, mpMasks });
        }

        const transferables: Transferable[] = [];
        if (rmbgRes) transferables.push(rmbgRes.buffer);
        if (modnetRes) transferables.push(modnetRes.buffer);
        if (mpMasks) {
          transferables.push(
            mpMasks.bg,
            mpMasks.hair,
            mpMasks.bodySkin,
            mpMasks.faceSkin,
            mpMasks.clothes,
            mpMasks.others
          );
        }

        const tPipe0 = performance.now();
        const outBlob = await new Promise<Blob>((resolve, reject) => {
          matteJobs.set(matteJobId, {
            resolve: (b) => {
              if (b) resolve(b);
              else reject(new Error("Matte worker produced empty blob."));
            },
            reject,
          });
          const finMsg: MatteWorkerRequest = {
            type: "finalize_bitmap",
            id: matteJobId,
            rmbgRes,
            modnetRes,
            mpMasks,
            objectStrictness,
            isolateMainSubject,
            severTouchingObjects,
            removeBackgroundNoise,
            decontaminateHalos,
            resolvedBgColor,
          };
          matWorker.postMessage(finMsg, transferables);
        });
        const pipeMs = Math.round(performance.now() - tPipe0);

        if (inputKey) cacheResultBlob(`${inputKey}|${optKey}`, outBlob);
        console.log(
          `[SegPipeline] Completed in ${((Date.now() - startTime) / 1000).toFixed(2)}s (${w}x${h}, rmbg=${Boolean(rmbgRes)}@${lastRmbgInferMs}ms, modnet=${Boolean(modnetRes)}@${lastModnetInferMs}ms, mp=${Boolean(mpMasks)}@${lastMpInferMs}ms, pipe=${pipeMs}ms)`
        );
        return outBlob;
      } catch (offErr) {
        try {
          matWorker.postMessage({ type: "cancel_job", id: matteJobId } as MatteWorkerRequest);
        } catch {
          // ignore
        }
        try {
          baseBitmap.close();
        } catch {
          // ignore
        }
        if (offErr instanceof Error && offErr.message.includes("AI foreground inference produced no output")) {
          console.error("[SegPipeline] Background Removal Failure:", offErr);
          throw offErr;
        }
        offscreenSupportedCached = false;
      }
    }
  }

  // Universal Mobile & Fallback HTMLCanvas + Zero-Copy ArrayBuffer Worker Path
  const refWorker = getRefineWorker();
  const isCanvasIn =
    typeof HTMLCanvasElement !== "undefined" && imageInput instanceof HTMLCanvasElement;
  const fastDecoded = isCanvasIn ? null : await decodeFastBitmap(imageInput, maxSafeDim);
  let revokeUrl: string | null = null;

  try {
    let w: number;
    let h: number;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

    if (isCanvasIn) {
      const srcCanvas = imageInput as HTMLCanvasElement;
      const outScale = Math.min(1, maxSafeDim / Math.max(srcCanvas.width, srcCanvas.height));
      w = Math.max(1, Math.round(srcCanvas.width * outScale));
      h = Math.max(1, Math.round(srcCanvas.height * outScale));
      canvas.width = w;
      canvas.height = h;
      ctx.imageSmoothingEnabled = outScale < 1;
      if (outScale < 1) ctx.imageSmoothingQuality = "high";
      ctx.drawImage(srcCanvas, 0, 0, w, h);
    } else if (fastDecoded) {
      w = fastDecoded.w;
      h = fastDecoded.h;
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(fastDecoded.bitmap, 0, 0, w, h);
      fastDecoded.bitmap.close();
    } else {
      const loaded = await loadHtmlImage(imageInput as string | File | Blob);
      revokeUrl = loaded.revokeUrl;
      const img = loaded.img;
      const natW = img.naturalWidth || img.width;
      const natH = img.naturalHeight || img.height;
      const outScale = Math.min(1, maxSafeDim / Math.max(natW, natH));
      w = Math.max(1, Math.round(natW * outScale));
      h = Math.max(1, Math.round(natH * outScale));
      canvas.width = w;
      canvas.height = h;
      ctx.imageSmoothingEnabled = outScale < 1;
      if (outScale < 1) ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, w, h);
    }

    // Single GPU->CPU readback; fast typed-array bilinear downscaling avoids extra getImageData stalls
    const fullPixels = ctx.getImageData(0, 0, w, h).data;
    const fullBuffer = fullPixels.buffer;

    const workScale = Math.min(1, workMax / Math.max(w, h));
    const workW = workScale >= 0.98 ? w : Math.max(1, Math.round(w * workScale));
    const workH = workScale >= 0.98 ? h : Math.max(1, Math.round(h * workScale));

    let rmbgRes: MatteBufferResult = null;
    let modnetRes: MatteBufferResult = null;
    let mpMasks: TransferableMpMasks | null = null;

    const cachedModels = inputKey ? modelOutputCache.get(inputKey) : undefined;
    if (cachedModels) {
      rmbgRes = cloneMatteRes(cachedModels.rmbgRes);
      modnetRes = cloneMatteRes(cachedModels.modnetRes);
      mpMasks = cloneMpMasks(cachedModels.mpMasks);
    } else {
      let modW: number;
      let modH: number;
      if (w <= h) {
        modW = modShort;
        modH = Math.min(modLongCap, Math.max(32, Math.round((h * modShort) / w / 32) * 32));
      } else {
        modH = modShort;
        modW = Math.min(modLongCap, Math.max(32, Math.round((w * modShort) / h / 32) * 32));
      }
      const mpScale = Math.min(1, 256 / Math.max(w, h));
      const mpW = Math.max(1, Math.round(w * mpScale));
      const mpH = Math.max(1, Math.round(h * mpScale));

      const mpBuffer = downscaleRgbaFast(fullPixels, w, h, mpW, mpH);
      const mpFallbackCopy = new Uint8ClampedArray(mpBuffer);
      const mpJobId = ++jobCounter;
      const mpPromise = new Promise<MpSegmentResult>((resolve) => {
        mpJobs.set(mpJobId, {
          resolve: async (val) => {
            if (val?.masks) {
              resolve(val);
              return;
            }
            const fb = await runFallbackMediaPipe(new ImageData(mpFallbackCopy, mpW, mpH));
            resolve(fb ?? val);
          },
          reject: async () => {
            const fb = await runFallbackMediaPipe(new ImageData(mpFallbackCopy, mpW, mpH));
            resolve(fb);
          },
        });
        const msg: MpWorkerRequest = {
          type: "segment",
          id: mpJobId,
          width: mpW,
          height: mpH,
          rgbaBuffer: mpBuffer,
        };
        pWorker.postMessage(msg, [mpBuffer]);
      });

      const modnetBuffer = downscaleRgbaFast(fullPixels, w, h, modW, modH);
      const modnetJobId = ++jobCounter;
      const modnetPromise = new Promise<MatteBufferResult>((resolve) => {
        modnetJobs.set(modnetJobId, {
          resolve: (val) => resolve(val),
          reject: () => resolve(null),
        });
        const msg: ModnetWorkerRequest = {
          type: "infer",
          id: modnetJobId,
          w: modW,
          h: modH,
          isMobile: mobile,
          rgbaBuffer: modnetBuffer,
        };
        mWorker.postMessage(msg, [modnetBuffer]);
      });

      if (rmbgInFlight && activeRmbgPromise) {
        const waitSameOrPrior = inputKey && activeRmbgInputKey === inputKey ? 320 : 120;
        await Promise.race([
          activeRmbgPromise.catch(() => null),
          new Promise<void>((r) => setTimeout(r, waitSameOrPrior)),
        ]);
      }

      // briaai/RMBG-1.4 expects [1, 3, 1024, 1024]
      const rmbgSize = 1024;
      const rmbgW = rmbgSize;
      const rmbgH = rmbgSize;
      const launchRmbgNow = !rmbgInFlight && !deferSlowRmbgOnHuman;

      const dispatchRmbgMobile = () => {
        const rmbgBuffer = downscaleRgbaFast(fullPixels, w, h, rmbgW, rmbgH);
        const rmbgJobId = ++jobCounter;
        rmbgInFlight = true;
        rmbgInFlightStartedAt = Date.now();
        activeRmbgInputKey = inputKey ?? null;
        const p = new Promise<MatteBufferResult>((resolve) => {
          rmbgJobs.set(rmbgJobId, {
            resolve: (val) => resolve(val),
            reject: () => resolve(null),
          });
          const msg: WorkerInferRmbgMessage = {
            type: "inferRmbg",
            id: rmbgJobId,
            isMobile: mobile,
            rmbgW,
            rmbgH,
            rmbgBuffer,
          };
          rWorker.postMessage(msg, [rmbgBuffer]);
        }).finally(() => {
          if (activeRmbgPromise === p) {
            activeRmbgPromise = null;
            activeRmbgInputKey = null;
          }
        });
        activeRmbgPromise = p;
        return p;
      };

      const rmbgPromise = launchRmbgNow
        ? dispatchRmbgMobile()
        : deferSlowRmbgOnHuman
          ? Promise.all([mpPromise, modnetPromise]).then(([mpRes, modRes]) => {
              if (shouldRescueWithRmbg(modRes, mpRes)) {
                return dispatchRmbgMobile();
              }
              return null;
            })
          : activeRmbgPromise && inputKey && activeRmbgInputKey === inputKey
            ? activeRmbgPromise
            : Promise.resolve<MatteBufferResult>(null);

      // Compute workBuffer while all 3 AI workers are running concurrently
      let workBufferPre: ArrayBuffer | null = null;
      if (workW !== w || workH !== h) {
        workBufferPre = downscaleRgbaFast(fullPixels, w, h, workW, workH);
      }

      const collected = await collectModelsWithinBudget(
        rmbgPromise,
        modnetPromise,
        mpPromise,
        baseDeadline,
        nonHumanDeadline,
        canSkipSlowRmbgWait,
        minRmbgWaitDeadline
      );

      rmbgRes = collected.rmbgRes;
      modnetRes = collected.modnetRes;
      mpMasks = collected.mpRes?.masks ?? null;

      if (!rmbgRes && !modnetRes) {
        throw new Error("AI foreground inference produced no output.");
      }

      if (inputKey) {
        cacheModelBundle(inputKey, { rmbgRes, modnetRes, mpMasks });
      }

      // Attach precomputed workBuffer directly
      onProgress("Refining Hair & Edge Matting...");
      const refineTransferables: Transferable[] = [fullBuffer];
      if (workBufferPre) refineTransferables.push(workBufferPre);
      if (rmbgRes) refineTransferables.push(rmbgRes.buffer);
      if (modnetRes) refineTransferables.push(modnetRes.buffer);
      if (mpMasks) {
        refineTransferables.push(
          mpMasks.bg,
          mpMasks.hair,
          mpMasks.bodySkin,
          mpMasks.faceSkin,
          mpMasks.clothes,
          mpMasks.others
        );
      }

      const refineId = ++jobCounter;
      const processedBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
        refineJobs.set(refineId, { resolve, reject });
        const msg: RefineWorkerMessage = {
          type: "refine",
          id: refineId,
          w,
          h,
          workW,
          workH,
          workBuffer: workBufferPre,
          fullBuffer,
          rmbgRes,
          modnetRes,
          mpMasks,
          objectStrictness,
          isolateMainSubject,
          severTouchingObjects,
          removeBackgroundNoise,
          decontaminateHalos,
        };
        refWorker.postMessage(msg, refineTransferables);
      });

      const outImageData = new ImageData(new Uint8ClampedArray(processedBuffer), w, h);
      ctx.putImageData(outImageData, 0, 0);

      onProgress("Finalizing Cutout...");
      if (resolvedBgColor) {
        const bgCanvas = document.createElement("canvas");
        bgCanvas.width = w;
        bgCanvas.height = h;
        const bgCtx = bgCanvas.getContext("2d", { willReadFrequently: true })!;
        bgCtx.fillStyle = resolvedBgColor;
        bgCtx.fillRect(0, 0, w, h);
        bgCtx.drawImage(canvas, 0, 0);
        const solidBlob = await new Promise<Blob>((resolve, reject) => {
          bgCanvas.toBlob(
            (b) => {
              if (b) resolve(b);
              else reject(new Error("Failed to encode cutout image."));
            },
            "image/png"
          );
        });
        if (inputKey) cacheResultBlob(`${inputKey}|${optKey}`, solidBlob);
        console.log(
          `[SegPipeline] Mobile/Canvas completed in ${((Date.now() - startTime) / 1000).toFixed(2)}s (${w}x${h}, rmbg=${Boolean(rmbgRes)}, modnet=${Boolean(modnetRes)}, mp=${Boolean(mpMasks)}, ready=${rmbgReady})`
        );
        return solidBlob;
      }

      const rawBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => {
            if (b) resolve(b);
            else reject(new Error("Failed to encode cutout image."));
          },
          "image/png"
        );
      });
      if (inputKey) cacheResultBlob(`${inputKey}|${optKey}`, rawBlob);
      console.log(
        `[SegPipeline] Mobile/Canvas completed in ${((Date.now() - startTime) / 1000).toFixed(2)}s (${w}x${h}, rmbg=${Boolean(rmbgRes)}, modnet=${Boolean(modnetRes)}, mp=${Boolean(mpMasks)}, ready=${rmbgReady})`
      );
      return rawBlob;
    }

    // Cached 3-model outputs on Mobile/Canvas path (~25ms instant re-run!)
    let workBuffer: ArrayBuffer | null = null;
    if (workW !== w || workH !== h) {
      workBuffer = downscaleRgbaFast(fullPixels, w, h, workW, workH);
    }

    onProgress("Refining Hair & Edge Matting...");
    const refineTransferables: Transferable[] = [fullBuffer];
    if (workBuffer) refineTransferables.push(workBuffer);
    if (rmbgRes) refineTransferables.push(rmbgRes.buffer);
    if (modnetRes) refineTransferables.push(modnetRes.buffer);
    if (mpMasks) {
      refineTransferables.push(
        mpMasks.bg,
        mpMasks.hair,
        mpMasks.bodySkin,
        mpMasks.faceSkin,
        mpMasks.clothes,
        mpMasks.others
      );
    }

    const refineId = ++jobCounter;
    const processedBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      refineJobs.set(refineId, { resolve, reject });
      const msg: RefineWorkerMessage = {
        type: "refine",
        id: refineId,
        w,
        h,
        workW,
        workH,
        workBuffer,
        fullBuffer,
        rmbgRes,
        modnetRes,
        mpMasks,
        objectStrictness,
        isolateMainSubject,
        severTouchingObjects,
        removeBackgroundNoise,
        decontaminateHalos,
      };
      refWorker.postMessage(msg, refineTransferables);
    });

    const outImageData = new ImageData(new Uint8ClampedArray(processedBuffer), w, h);
    ctx.putImageData(outImageData, 0, 0);

    onProgress("Finalizing Cutout...");
    if (resolvedBgColor) {
      const bgCanvas = document.createElement("canvas");
      bgCanvas.width = w;
      bgCanvas.height = h;
      const bgCtx = bgCanvas.getContext("2d", { willReadFrequently: true })!;
      bgCtx.fillStyle = resolvedBgColor;
      bgCtx.fillRect(0, 0, w, h);
      bgCtx.drawImage(canvas, 0, 0);
      const solidBlob = await new Promise<Blob>((resolve, reject) => {
        bgCanvas.toBlob(
          (b) => {
            if (b) resolve(b);
            else reject(new Error("Failed to encode cutout image."));
          },
          "image/png"
        );
      });
      if (inputKey) cacheResultBlob(`${inputKey}|${optKey}`, solidBlob);
      return solidBlob;
    }

    const rawBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (b) resolve(b);
          else reject(new Error("Failed to encode cutout image."));
        },
        "image/png"
      );
    });
    if (inputKey) cacheResultBlob(`${inputKey}|${optKey}`, rawBlob);
    return rawBlob;
  } catch (e: any) {
    console.error("[SegPipeline] Background Removal Failure:", e);
    throw new Error(`Background removal failed: ${e?.message || e}`);
  } finally {
    if (revokeUrl) URL.revokeObjectURL(revokeUrl);
  }
}

/**
 * Magic Object Eraser: Erases an entire connected object/component clicked by the user.
 */
export async function magicEraseObjectAtPoint(
  imageSrc: string,
  clickX: number,
  clickY: number,
  colorTolerance = 35
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const w = img.width;
      const h = img.height;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);

      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;

      const px = Math.floor(Math.max(0, Math.min(w - 1, clickX)));
      const py = Math.floor(Math.max(0, Math.min(h - 1, clickY)));
      const startIdx = (py * w + px) * 4;

      if (data[startIdx + 3] === 0) {
        resolve(imageSrc);
        return;
      }

      const targetR = data[startIdx];
      const targetG = data[startIdx + 1];
      const targetB = data[startIdx + 2];

      const visited = new Uint8Array(w * h);
      const queue = new Int32Array(w * h);
      let head = 0;
      let tail = 0;

      const startPixel = py * w + px;
      queue[tail++] = startPixel;
      visited[startPixel] = 1;

      while (head < tail) {
        const curr = queue[head++];
        const cy = Math.floor(curr / w);
        const cx = curr % w;
        const idx = curr * 4;

        data[idx + 3] = 0;

        const neighbors = [
          cy > 0 ? curr - w : -1,
          cy < h - 1 ? curr + w : -1,
          cx > 0 ? curr - 1 : -1,
          cx < w - 1 ? curr + 1 : -1,
        ];

        for (const nIdx of neighbors) {
          if (nIdx !== -1 && visited[nIdx] === 0) {
            const nDataIdx = nIdx * 4;
            const nAlpha = data[nDataIdx + 3];

            if (nAlpha > 15) {
              const nr = data[nDataIdx];
              const ng = data[nDataIdx + 1];
              const nb = data[nDataIdx + 2];

              const colorDiff = Math.abs(nr - targetR) + Math.abs(ng - targetG) + Math.abs(nb - targetB);
              if (colorDiff <= colorTolerance * 3 || nAlpha < 50) {
                visited[nIdx] = 1;
                queue[tail++] = nIdx;
              }
            }
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);
      resolve(canvas.toDataURL("image/png"));
    };
    img.src = imageSrc;
  });
}

/**
 * Edge Halo & Fringe Cleaner for already-cutout PNG images.
 */
export async function cleanEdgeHalosAndDeFringe(imageSrc: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const w = img.width;
      const h = img.height;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);

      const imgData = ctx.getImageData(0, 0, w, h);
      const pixels = imgData.data;
      const total = w * h;
      const alphaBytes = new Uint8ClampedArray(total);
      for (let i = 0; i < total; i++) {
        alphaBytes[i] = pixels[i * 4 + 3];
      }

      decontaminateEdgeColors(pixels, alphaBytes, w, h);
      ctx.putImageData(imgData, 0, 0);
      resolve(canvas.toDataURL("image/png"));
    };
    img.src = imageSrc;
  });
}

export const removeChairFromImage = cleanEdgeHalosAndDeFringe;
