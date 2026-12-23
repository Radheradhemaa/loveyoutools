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
let serverBgAvailable: boolean | null = null;

function isJsonResponse(res: Response): boolean {
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  return ct.includes("application/json");
}

async function requestServerMatteRaw(
  endpoint: "/api/remove-bg/modnet" | "/api/remove-bg/rmbg",
  rgbaPixels: Uint8ClampedArray,
  width: number,
  height: number,
  timeoutMs: number
): Promise<MatteBufferResult> {
  if (serverBgAvailable === false) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const payload = new Uint8Array(
      rgbaPixels.buffer,
      rgbaPixels.byteOffset,
      rgbaPixels.byteLength
    );
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Width": String(width),
        "X-Height": String(height),
      },
      body: payload as unknown as BodyInit,
      signal: controller.signal,
    });
    if (!res.ok) {
      // Static hosts (e.g. Vercel without serverless /api/remove-bg) return 404/405/501
      if (res.status === 404 || res.status === 405 || res.status === 501) {
        serverBgAvailable = false;
      }
      return null;
    }

    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (ct.includes("text/html")) {
      serverBgAvailable = false;
      return null;
    }

    const mw = Number(res.headers.get("x-mask-width"));
    const mh = Number(res.headers.get("x-mask-height"));
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (
      !Number.isInteger(mw) ||
      !Number.isInteger(mh) ||
      mw <= 0 ||
      mh <= 0 ||
      bytes.length < mw * mh
    ) {
      return null;
    }
    serverBgAvailable = true;
    const data = new Float32Array(mw * mh);
    const inv255 = 1 / 255;
    for (let i = 0; i < data.length; i++) {
      data[i] = bytes[i] * inv255;
    }
    return { width: mw, height: mh, buffer: data.buffer };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractRgbaFromBitmapFast(
  bmp: ImageBitmap,
  w: number,
  h: number
): Uint8ClampedArray {
  if (typeof OffscreenCanvas !== "undefined") {
    const oc = new OffscreenCanvas(w, h);
    const octx = oc.getContext("2d", { willReadFrequently: true });
    if (octx) {
      octx.imageSmoothingEnabled = true;
      octx.imageSmoothingQuality = "high";
      octx.drawImage(bmp, 0, 0, w, h);
      return octx.getImageData(0, 0, w, h).data;
    }
  }
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas context unavailable.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h).data;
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
let webGpuProbePromise: Promise<boolean> | null = null;
function probeHardwareWebGpu(): Promise<boolean> {
  if (webGpuProbePromise) return webGpuProbePromise;
  webGpuProbePromise = (async () => {
    try {
      const gpu = typeof navigator !== "undefined" ? (navigator as any).gpu : null;
      if (!gpu || typeof gpu.requestAdapter !== "function") return false;
      const adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
      if (!adapter || (adapter as any).isFallbackAdapter) return false;
      return true;
    } catch {
      return false;
    }
  })();
  return webGpuProbePromise;
}

export const ensurePreloaded = async () => {
  if (preloadPromise) return preloadPromise;

  preloadPromise = (async () => {
    const mobile = isMobileDevice();
    if (!mobile && canUseOffscreenWorkers()) {
      void getMatteWorker();
    } else {
      void getRefineWorker();
    }

    const mpTask = preloadMpWorker().then((ok) =>
      ok ? true : ensureFallbackMainMediaPipe().then((seg) => Boolean(seg))
    );

    const serverProbeTask = (async () => {
      if (serverBgAvailable === false) return false;
      try {
        const res = await fetch("/api/remove-bg/warmup", { method: "POST" });
        const ok = res.ok && isJsonResponse(res);
        serverBgAvailable = ok;
        return ok;
      } catch {
        serverBgAvailable = false;
        return false;
      }
    })();

    // Pre-warm MediaPipe + probe backend API; on static/Vercel deployments without /api/remove-bg,
    // immediately preload local browser MODNet (fp32) & RMBG-1.4 workers so all 3 models run in-browser!
    await Promise.allSettled([
      mpTask,
      serverProbeTask.then((hasServerApi) => {
        if (!hasServerApi) {
          void preloadModnetWorker(false);
          if (!mobile) {
            // Warm RMBG-1.4 in background on desktop so non-human objects & Stage 2 refinement are instant
            setTimeout(() => {
              if (activeJobCount === 0 && !rmbgReady) {
                void preloadRmbgWorker(false);
              }
            }, 900);
          }
        }
      }),
      probeHardwareWebGpu().then((hasGpu) => {
        if (hasGpu && !mobile) {
          void preloadRmbgWorker(false);
        }
      }),
    ]);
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
  onRefinedBlob?: (blob: Blob) => void; // Optional silent Stage 2 3-model RMBG-1.4 precision upgrade callback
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
  maxSafeDim: number,
  skipBitmapResize = false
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
      try {
        // Respect phone camera EXIF orientation so portrait mobile photos are never rotated 90 deg
        rawBmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
      } catch {
        rawBmp = await createImageBitmap(blob);
      }
    }

    const natW = rawBmp.width;
    const natH = rawBmp.height;
    if (natW <= 0 || natH <= 0) {
      try {
        rawBmp.close();
      } catch {
        // ignore
      }
      return null;
    }
    const scale = Math.min(1, maxSafeDim / Math.max(natW, natH));
    const w = Math.max(1, Math.round(natW * scale));
    const h = Math.max(1, Math.round(natH * scale));

    if (w === natW && h === natH) {
      return { bitmap: rawBmp, w, h };
    }

    // On mobile WebKit/WebView, createImageBitmap(bmp, { resizeWidth, resizeHeight }) can mis-scale or corrupt pixels;
    // return target dims with full bitmap so HTMLCanvas drawImage handles high-quality downscaling reliably.
    if (skipBitmapResize) {
      return { bitmap: rawBmp, w, h };
    }

    try {
      const resized = await createImageBitmap(rawBmp, {
        resizeWidth: w,
        resizeHeight: h,
        resizeQuality: "high",
      });
      rawBmp.close();
      if (resized.width !== w || resized.height !== h) {
        return { bitmap: resized, w: resized.width, h: resized.height };
      }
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

function isMatteSubjectMissing(matte: MatteBufferResult): boolean {
  if (!matte || matte.width <= 0 || matte.height <= 0) return true;
  const arr = new Float32Array(matte.buffer);
  const len = arr.length;
  if (len === 0) return true;
  const step = Math.max(1, Math.floor(len / 2048));
  let samples = 0;
  let fgHits = 0;
  let minVal = Infinity;
  let maxVal = -Infinity;
  for (let i = 0; i < len; i += step) {
    const v = arr[i];
    if (!Number.isFinite(v)) return true;
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
    if (v >= 0.40) fgHits++;
    samples++;
  }
  return (
    samples === 0 ||
    maxVal < 0.25 ||
    maxVal - minVal < 0.08 ||
    fgHits / samples < 0.008
  );
}

function isRgbaBlank(pixels: Uint8ClampedArray): boolean {
  const len = pixels.length;
  if (len < 16) return true;
  const step = Math.max(4, Math.floor(len / 4 / 256) * 4);
  let nonZeroAlpha = 0;
  let minLum = 255;
  let maxLum = 0;
  for (let i = 0; i < len; i += step) {
    const a = pixels[i + 3];
    if (a > 8) {
      nonZeroAlpha++;
      const lum = (pixels[i] * 77 + pixels[i + 1] * 150 + pixels[i + 2] * 29) >> 8;
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;
    }
  }
  return nonZeroAlpha === 0 || maxLum === 0 || (maxLum - minLum < 2 && nonZeroAlpha < 4);
}

function shouldRescueWithRmbg(
  modRes: MatteBufferResult,
  mpRes: MpSegmentResult
): boolean {
  if (!modRes || isMatteSubjectMissing(modRes)) return true;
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
 * Fast sampled delta check (<0.5ms) verifying whether RMBG-1.4 meaningfully changes the
 * foreground boundary or removes residual background vs MODNet alone (avoids pointless UI flicker).
 */
function doesRmbgMeaningfullyImprove(
  modRes: MatteBufferResult,
  rmbgRes: MatteBufferResult
): boolean {
  if (!rmbgRes) return false;
  if (!modRes) return true;
  const mw = modRes.width;
  const mh = modRes.height;
  const rw = rmbgRes.width;
  const rh = rmbgRes.height;
  const mArr = new Float32Array(modRes.buffer);
  const rArr = new Float32Array(rmbgRes.buffer);

  const stepX = Math.max(1, Math.floor(mw / 48));
  const stepY = Math.max(1, Math.floor(mh / 48));
  let samples = 0;
  let strongDiff = 0;
  let boundaryDiff = 0;

  for (let y = 0; y < mh; y += stepY) {
    const ry = Math.min(rh - 1, Math.floor((y / mh) * rh));
    const mRow = y * mw;
    const rRow = ry * rw;
    for (let x = 0; x < mw; x += stepX) {
      const rx = Math.min(rw - 1, Math.floor((x / mw) * rw));
      const mv = mArr[mRow + x];
      const rv = rArr[rRow + rx];
      const d = Math.abs(rv - mv);
      samples++;
      if (d >= 0.25) strongDiff++;
      if ((mv >= 0.35) !== (rv >= 0.35) && d >= 0.18) boundaryDiff++;
    }
  }
  if (samples === 0) return false;
  return strongDiff / samples >= 0.004 || boundaryDiff / samples >= 0.003;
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

  // Wait until at least one valid matte arrives (or both settle null), allowing extra headroom for first-time
  // browser ONNX downloads on static/Vercel deployments where /api/remove-bg is unavailable.
  const hardCeilingExtraMs = serverBgAvailable === false ? 55000 : 28000;
  const hardCeilingDeadline = Math.max(nonHumanDeadline, baseDeadline) + hardCeilingExtraMs;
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
    await Promise.race([pP, new Promise<void>((resolve) => setTimeout(resolve, 100))]);
  }

  // For non-human objects, collapsed MODNet masks, or dropped light-shirt torsos, give RMBG-1.4 extra headroom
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
    onRefinedBlob,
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

  // Sub-second Stage 1 + 3-model RMBG-1.4 orchestration:
  // - MODNet (server q8, ~220-270ms) + MediaPipe (WASM worker, ~40-80ms) finish in parallel < 0.65s.
  // - If hardware WebGPU RMBG-1.4 is warm, all 3 models fuse directly inside Stage 1 (< 0.7s).
  // - On CPU-only servers, Stage 1 returns IMMEDIATELY (< 0.65s) with zero contention, and Stage 2
  //   silently fuses server RMBG-1.4 in background to upgrade edges/objects via onRefinedBlob.
  if (rmbgInFlight && rmbgInFlightStartedAt > 0 && Date.now() - rmbgInFlightStartedAt > 25000) {
    rmbgInFlight = false;
    rmbgInFlightStartedAt = 0;
  }

  const webGpuRmbgHot = !mobile && rmbgDeviceKnown === "webgpu" && rmbgReady;
  const canSkipSlowRmbgWait = true;
  const budgetWindowMs = webGpuRmbgHot ? 780 : serverBgAvailable === false ? 1500 : 720;
  const baseDeadline = startTime + budgetWindowMs;
  const minRmbgWaitDeadline = startTime + (webGpuRmbgHot ? 720 : 120);
  const nonHumanDeadline = startTime + (serverBgAvailable === false ? 25000 : 12000);
  onProgress(
    serverBgAvailable === false
      ? "Loading AI Models & Analyzing Subject..."
      : "Analyzing Subject & Edges..."
  );

  const maxSafeDim = mobile ? 896 : 1120;
  const workMax = mobile ? 448 : 512;
  const modMax = 384;
  const rmbgApiMax = 512;

  const pWorker = getMpWorker();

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

        const modScale = Math.min(1, modMax / Math.max(w, h));
        const modW = Math.max(32, Math.round((w * modScale) / 32) * 32 || 32);
        const modH = Math.max(32, Math.round((h * modScale) / 32) * 32 || 32);

        const rmbgScale = Math.min(1, rmbgApiMax / Math.max(w, h));
        const rmbgApiW = Math.max(1, Math.round(w * rmbgScale));
        const rmbgApiH = Math.max(1, Math.round(h * rmbgScale));

        const mpScale = Math.min(1, 256 / Math.max(w, h));
        const mpW = Math.max(1, Math.round(w * mpScale));
        const mpH = Math.max(1, Math.round(h * mpScale));

        const modnetJobId = ++jobCounter;
        const mpJobId = ++jobCounter;

        // Pre-resize tiny bitmaps concurrently before baseBitmap transfers to matteWorker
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

        const rmbgBmpPromise =
          rmbgApiW !== modW || rmbgApiH !== modH
            ? createImageBitmap(baseBitmap, {
                resizeWidth: rmbgApiW,
                resizeHeight: rmbgApiH,
                resizeQuality: "medium",
              }).catch(() => createImageBitmap(baseBitmap))
            : null;

        const mpPromise = new Promise<MpSegmentResult>((resolve) => {
          mpJobs.set(mpJobId, {
            resolve: async (val) => {
              if (val?.masks) {
                resolve(val);
                return;
              }
              try {
                const fbDecoded = await decodeFastBitmap(imageInput, 256);
                if (fbDecoded) {
                  const fbRgba = extractRgbaFromBitmapFast(fbDecoded.bitmap, fbDecoded.w, fbDecoded.h);
                  try {
                    fbDecoded.bitmap.close();
                  } catch {
                    // ignore
                  }
                  const fb = await runFallbackMediaPipe(
                    new ImageData(new Uint8ClampedArray(fbRgba), fbDecoded.w, fbDecoded.h)
                  );
                  resolve(fb ?? val);
                  return;
                }
              } catch {
                // ignore
              }
              resolve(val);
            },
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

        let modRgba: Uint8ClampedArray | null = null;
        const modRgbaReady = modBmpPromise
          .then((bmp) => {
            try {
              modRgba = extractRgbaFromBitmapFast(bmp, modW, modH);
              return modRgba;
            } finally {
              try {
                bmp.close();
              } catch {
                // ignore
              }
            }
          })
          .catch(() => null);

        let rmbgRgba: Uint8ClampedArray | null = null;
        const rmbgRgbaReady = rmbgBmpPromise
          ? rmbgBmpPromise
              .then((bmp) => {
                try {
                  rmbgRgba = extractRgbaFromBitmapFast(bmp, rmbgApiW, rmbgApiH);
                  return rmbgRgba;
                } finally {
                  try {
                    bmp.close();
                  } catch {
                    // ignore
                  }
                }
              })
              .catch(() => null)
          : modRgbaReady;

        const modnetPromise: Promise<MatteBufferResult> = modRgbaReady.then(async (rgba) => {
          if (!rgba) return null;
          const serverRes = await requestServerMatteRaw(
            "/api/remove-bg/modnet",
            rgba,
            modW,
            modH,
            5000
          );
          if (serverRes && !isMatteSubjectMissing(serverRes)) return serverRes;

          // Fallback to local MODNet worker (fp32 on WASM) using copied RGBA buffer
          const mWorker = getModnetWorker();
          const copyBuf = new Uint8ClampedArray(rgba).buffer;
          const localRes = await new Promise<MatteBufferResult>((resolve) => {
            modnetJobs.set(modnetJobId, {
              resolve: (val) => resolve(val),
              reject: () => resolve(null),
            });
            const msg: ModnetWorkerRequest = {
              type: "infer",
              id: modnetJobId,
              w: modW,
              h: modH,
              isMobile: false,
              rgbaBuffer: copyBuf,
            };
            mWorker.postMessage(msg, [copyBuf]);
          });
          if (localRes && !isMatteSubjectMissing(localRes)) return localRes;
          return serverRes ?? localRes;
        });

        const dispatchLocalRmbgFallback = (
          rgba: Uint8ClampedArray,
          rw: number,
          rh: number
        ): Promise<MatteBufferResult> => {
          const rWorker = getRmbgWorker();
          const localRmbgJobId = ++jobCounter;
          const copyBuf = new Uint8ClampedArray(rgba).buffer;
          rmbgInFlight = true;
          rmbgInFlightStartedAt = Date.now();
          activeRmbgInputKey = inputKey ?? null;
          const p = new Promise<MatteBufferResult>((resolve) => {
            rmbgJobs.set(localRmbgJobId, {
              resolve: (val) => resolve(val),
              reject: () => resolve(null),
            });
            const msg: WorkerInferRmbgMessage = {
              type: "inferRmbg",
              id: localRmbgJobId,
              isMobile: false,
              rmbgW: rw,
              rmbgH: rh,
              rmbgBuffer: copyBuf,
            };
            rWorker.postMessage(msg, [copyBuf]);
          }).finally(() => {
            if (activeRmbgPromise === p) {
              activeRmbgPromise = null;
              activeRmbgInputKey = null;
              rmbgInFlight = false;
              rmbgInFlightStartedAt = 0;
            }
          });
          activeRmbgPromise = p;
          return p;
        };

        // Fast parallel WebGPU RMBG-1.4 launch when hardware WebGPU is hot (all 3 models fuse inside < 0.78s).
        // On CPU-only servers, Stage 1 does NOT block on 4s server RMBG-1.4 — instead Stage 2 upgrades silently below.
        // On static/Vercel hosts without /api/remove-bg, trigger local browser RMBG-1.4 whenever MODNet fails,
        // subject collapses, torso drops, or MediaPipe detects a non-human object!
        const stage1RmbgPromise: Promise<MatteBufferResult> = webGpuRmbgHot
          ? rmbgRgbaReady.then(async (rRgba) => {
              const srcRgba = rRgba ?? rmbgRgba ?? modRgba;
              if (!srcRgba) return null;
              const rw = srcRgba === modRgba ? modW : rmbgApiW;
              const rh = srcRgba === modRgba ? modH : rmbgApiH;
              return await dispatchLocalRmbgFallback(srcRgba, rw, rh);
            })
          : Promise.all([modnetPromise, mpPromise, rmbgRgbaReady]).then(
              async ([modRes, mpRes, rRgba]) => {
                const needsRescue =
                  !modRes ||
                  isMatteSubjectMissing(modRes) ||
                  (serverBgAvailable === false && shouldRescueWithRmbg(modRes, mpRes));
                if (!needsRescue) return null;
                const srcRgba = rRgba ?? rmbgRgba ?? modRgba;
                if (!srcRgba) return null;
                const rw = srcRgba === modRgba ? modW : rmbgApiW;
                const rh = srcRgba === modRgba ? modH : rmbgApiH;
                const serverRmbg = await requestServerMatteRaw(
                  "/api/remove-bg/rmbg",
                  srcRgba,
                  rw,
                  rh,
                  14000
                );
                if (serverRmbg) return serverRmbg;
                return await dispatchLocalRmbgFallback(srcRgba, rw, rh);
              }
            );

        // Wait for tiny bitmap snapshots before transferring baseBitmap to matteWorker
        const matteBmp = await Promise.all([
          mpBmpPromise,
          modRgbaReady,
          rmbgRgbaReady,
        ]).then(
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
            stage1RmbgPromise,
            modnetPromise,
            mpPromise,
            baseDeadline,
            nonHumanDeadline,
            canSkipSlowRmbgWait,
            minRmbgWaitDeadline
          ),
          preparePromise,
        ]);

        if (!rmbgRes && !modnetRes) {
          throw new Error("AI foreground inference produced no output.");
        }

        onProgress("Refining Hair & Edge Matting...");
        const mpMasks = mpRes?.masks ?? null;
        const stage1Healthy =
          !isMatteSubjectMissing(rmbgRes) || !isMatteSubjectMissing(modnetRes);
        if (inputKey && stage1Healthy) {
          cacheModelBundle(inputKey, { rmbgRes, modnetRes, mpMasks });
        }

        // Snapshot copies ONLY if Stage 2 silent RMBG-1.4 refinement will run after Stage 1 returns
        const wantsStage2Rmbg =
          !rmbgRes &&
          Boolean(modnetRes) &&
          (typeof onRefinedBlob === "function" || shouldRescueWithRmbg(modnetRes, mpRes));
        const modCopyForStage2 = wantsStage2Rmbg ? cloneMatteRes(modnetRes) : null;
        const mpCopyForStage2 = wantsStage2Rmbg ? cloneMpMasks(mpMasks) : null;
        const rmbgSrcForStage2 = wantsStage2Rmbg
          ? rmbgRgba
            ? { rgba: new Uint8ClampedArray(rmbgRgba), rw: rmbgApiW, rh: rmbgApiH }
            : modRgba
              ? { rgba: new Uint8ClampedArray(modRgba), rw: modW, rh: modH }
              : null
          : null;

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

        if (inputKey && stage1Healthy) cacheResultBlob(`${inputKey}|${optKey}`, outBlob);
        console.log(
          `[SegPipeline] Stage 1 completed in ${((Date.now() - startTime) / 1000).toFixed(2)}s (${w}x${h}, rmbg=${Boolean(rmbgRes)}@${lastRmbgInferMs}ms, modnet=${Boolean(modnetRes)}@${lastModnetInferMs}ms, mp=${Boolean(mpMasks)}@${lastMpInferMs}ms, pipe=${pipeMs}ms)`
        );

        // Silent Stage 2: fuse RMBG-1.4 with MODNet + MediaPipe in background without blocking Stage 1.
        // Falls back to local browser RMBG-1.4 worker when /api/remove-bg/rmbg is unavailable (e.g. Vercel).
        if (wantsStage2Rmbg && rmbgSrcForStage2 && modCopyForStage2) {
          setTimeout(() => {
            void (async () => {
              try {
                let bgRmbg = await requestServerMatteRaw(
                  "/api/remove-bg/rmbg",
                  rmbgSrcForStage2.rgba,
                  rmbgSrcForStage2.rw,
                  rmbgSrcForStage2.rh,
                  18000
                );
                if (!bgRmbg && activeJobCount === 0) {
                  bgRmbg = await dispatchLocalRmbgFallback(
                    rmbgSrcForStage2.rgba,
                    rmbgSrcForStage2.rw,
                    rmbgSrcForStage2.rh
                  );
                }
                if (!bgRmbg) return;

                if (inputKey) {
                  cacheModelBundle(inputKey, {
                    rmbgRes: bgRmbg,
                    modnetRes: modCopyForStage2,
                    mpMasks: mpCopyForStage2,
                  });
                }

                if (!onRefinedBlob || !doesRmbgMeaningfullyImprove(modCopyForStage2, bgRmbg)) {
                  return;
                }

                const reDecoded = await decodeFastBitmap(imageInput, maxSafeDim);
                if (!reDecoded) return;
                const stage2JobId = ++jobCounter;
                const s2Worker = getMatteWorker();
                await new Promise<void>((res, rej) => {
                  matteJobs.set(stage2JobId, { resolve: () => res(), reject: rej });
                  s2Worker.postMessage(
                    {
                      type: "prepare_bitmap",
                      id: stage2JobId,
                      w: reDecoded.w,
                      h: reDecoded.h,
                      workW: Math.min(reDecoded.w, workW),
                      workH: Math.min(reDecoded.h, workH),
                      bitmap: reDecoded.bitmap,
                    } as MatteWorkerRequest,
                    [reDecoded.bitmap]
                  );
                });

                const rSend = cloneMatteRes(bgRmbg)!;
                const mSend = cloneMatteRes(modCopyForStage2)!;
                const pSend = cloneMpMasks(mpCopyForStage2);
                const s2Transfers: Transferable[] = [rSend.buffer, mSend.buffer];
                if (pSend) {
                  s2Transfers.push(pSend.bg, pSend.hair, pSend.bodySkin, pSend.faceSkin, pSend.clothes, pSend.others);
                }

                const refinedBlob = await new Promise<Blob>((res, rej) => {
                  matteJobs.set(stage2JobId, {
                    resolve: (b) => (b ? res(b) : rej(new Error("Empty Stage 2 blob"))),
                    reject: rej,
                  });
                  s2Worker.postMessage(
                    {
                      type: "finalize_bitmap",
                      id: stage2JobId,
                      rmbgRes: rSend,
                      modnetRes: mSend,
                      mpMasks: pSend,
                      objectStrictness,
                      isolateMainSubject,
                      severTouchingObjects,
                      removeBackgroundNoise,
                      decontaminateHalos,
                      resolvedBgColor,
                    } as MatteWorkerRequest,
                    s2Transfers
                  );
                });

                if (inputKey) cacheResultBlob(`${inputKey}|${optKey}`, refinedBlob);
                console.log(
                  `[SegPipeline] Stage 2 3-model RMBG-1.4 upgrade finished in ${((Date.now() - startTime) / 1000).toFixed(2)}s`
                );
                onRefinedBlob(refinedBlob);
              } catch {
                // Non-fatal background refinement failure; Stage 1 result remains active
              }
            })();
          }, 80);
        }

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
  // On mobile phones (iOS Safari, Android Chrome/WebViews), <img> handles EXIF orientation & color profiles
  // 100% reliably without blank/mis-rotated ImageBitmap drawImage bugs.
  const fastDecoded =
    isCanvasIn || mobile ? null : await decodeFastBitmap(imageInput, maxSafeDim, true);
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
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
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

    // Single GPU->CPU readback; verify canvas is not blank (guards mobile WebView bitmap/decode quirks)
    let fullPixels = ctx.getImageData(0, 0, w, h).data;
    if (!isCanvasIn && isRgbaBlank(fullPixels)) {
      const loaded = await loadHtmlImage(imageInput as string | File | Blob);
      if (revokeUrl) URL.revokeObjectURL(revokeUrl);
      revokeUrl = loaded.revokeUrl;
      const img = loaded.img;
      const natW = img.naturalWidth || img.width;
      const natH = img.naturalHeight || img.height;
      const outScale = Math.min(1, maxSafeDim / Math.max(natW, natH));
      w = Math.max(1, Math.round(natW * outScale));
      h = Math.max(1, Math.round(natH * outScale));
      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      fullPixels = ctx.getImageData(0, 0, w, h).data;
    }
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
      const modScale = Math.min(1, modMax / Math.max(w, h));
      const modW = Math.max(32, Math.round((w * modScale) / 32) * 32 || 32);
      const modH = Math.max(32, Math.round((h * modScale) / 32) * 32 || 32);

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
      const modnetBytes = new Uint8ClampedArray(modnetBuffer);
      const modnetJobId = ++jobCounter;
      const modnetPromise = (async (): Promise<MatteBufferResult> => {
        const serverMod = await requestServerMatteRaw(
          "/api/remove-bg/modnet",
          modnetBytes,
          modW,
          modH,
          5000
        );
        if (serverMod && !isMatteSubjectMissing(serverMod)) return serverMod;
        // Fallback to local MODNet worker using a copy so serverMod stays intact if local worker fails
        const localMod = await new Promise<MatteBufferResult>((resolve) => {
          const mWorker = getModnetWorker();
          const localCopy = new Uint8ClampedArray(modnetBytes).buffer;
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
            rgbaBuffer: localCopy,
          };
          mWorker.postMessage(msg, [localCopy]);
        });
        if (localMod && !isMatteSubjectMissing(localMod)) return localMod;
        return serverMod ?? localMod;
      })();

      const rmbgScale = Math.min(1, rmbgApiMax / Math.max(w, h));
      const rmbgApiW = Math.max(1, Math.round(w * rmbgScale));
      const rmbgApiH = Math.max(1, Math.round(h * rmbgScale));
      const rmbgApiBytes = new Uint8ClampedArray(downscaleRgbaFast(fullPixels, w, h, rmbgApiW, rmbgApiH));

      const dispatchRmbgMobile = (srcBuf: ArrayBuffer, rw: number, rh: number) => {
        const rWorker = getRmbgWorker();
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
            rmbgW: rw,
            rmbgH: rh,
            rmbgBuffer: srcBuf,
          };
          rWorker.postMessage(msg, [srcBuf]);
        }).finally(() => {
          if (activeRmbgPromise === p) {
            activeRmbgPromise = null;
            activeRmbgInputKey = null;
            rmbgInFlight = false;
            rmbgInFlightStartedAt = 0;
          }
        });
        activeRmbgPromise = p;
        return p;
      };

      const rmbgPromise = Promise.all([modnetPromise, mpPromise]).then(async ([modRes, mpRes]) => {
        // Rescue immediately with RMBG-1.4 when MODNet failed, subject collapsed, or on static/Vercel hosts
        // when MediaPipe indicates a non-human object / dropped torso; otherwise Stage 2 upgrades silently below.
        const needsRescue =
          !modRes ||
          isMatteSubjectMissing(modRes) ||
          (serverBgAvailable === false && shouldRescueWithRmbg(modRes, mpRes));
        if (!needsRescue) return null;
        const serverRmbg = await requestServerMatteRaw(
          "/api/remove-bg/rmbg",
          rmbgApiBytes,
          rmbgApiW,
          rmbgApiH,
          14000
        );
        if (serverRmbg) return serverRmbg;
        const workerCopy = new Uint8ClampedArray(rmbgApiBytes).buffer;
        return await dispatchRmbgMobile(workerCopy, rmbgApiW, rmbgApiH);
      });

      // Compute workBuffer while AI workers are running concurrently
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
      const mpRes = collected.mpRes;
      mpMasks = mpRes?.masks ?? null;

      if (!rmbgRes && !modnetRes) {
        throw new Error("AI foreground inference produced no output.");
      }

      const stage1Healthy =
        !isMatteSubjectMissing(rmbgRes) || !isMatteSubjectMissing(modnetRes);
      if (inputKey && stage1Healthy) {
        cacheModelBundle(inputKey, { rmbgRes, modnetRes, mpMasks });
      }

      // Snapshot copies ONLY if Stage 2 silent RMBG-1.4 refinement will run after Stage 1 returns
      const wantsStage2Rmbg =
        !rmbgRes &&
        Boolean(modnetRes) &&
        (typeof onRefinedBlob === "function" || shouldRescueWithRmbg(modnetRes, mpRes));
      const modCopyForStage2 = wantsStage2Rmbg ? cloneMatteRes(modnetRes) : null;
      const mpCopyForStage2 = wantsStage2Rmbg ? cloneMpMasks(mpMasks) : null;
      const fullCopyForStage2 =
        wantsStage2Rmbg && onRefinedBlob ? new Uint8ClampedArray(fullPixels) : null;
      const workCopyForStage2 =
        wantsStage2Rmbg && onRefinedBlob && workBufferPre
          ? new Uint8ClampedArray(workBufferPre)
          : null;
      const rmbgSrcForStage2 = wantsStage2Rmbg
        ? { rgba: new Uint8ClampedArray(rmbgApiBytes), rw: rmbgApiW, rh: rmbgApiH }
        : null;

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
      const backupFull = new Uint8ClampedArray(fullPixels);
      const backupWork = workBufferPre ? new Uint8ClampedArray(workBufferPre) : null;
      const backupRmbg = cloneMatteRes(rmbgRes);
      const backupMod = cloneMatteRes(modnetRes);
      const backupMp = cloneMpMasks(mpMasks);

      let processedBuffer: ArrayBuffer;
      try {
        processedBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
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
      } catch {
        // Fallback directly to main-thread pipeline if refineWorker fails on constrained mobile browsers
        const { processMattePipeline } = await import("./bgRemovalPipeline");
        processMattePipeline({
          w,
          h,
          workW,
          workH,
          workPixels: backupWork ?? backupFull,
          fullPixels: backupFull,
          rmbgRes: backupRmbg
            ? { width: backupRmbg.width, height: backupRmbg.height, data: new Float32Array(backupRmbg.buffer) }
            : null,
          modnetRes: backupMod
            ? { width: backupMod.width, height: backupMod.height, data: new Float32Array(backupMod.buffer) }
            : null,
          mpRes: backupMp
            ? {
                width: backupMp.width,
                height: backupMp.height,
                bg: new Float32Array(backupMp.bg),
                hair: new Float32Array(backupMp.hair),
                bodySkin: new Float32Array(backupMp.bodySkin),
                faceSkin: new Float32Array(backupMp.faceSkin),
                clothes: new Float32Array(backupMp.clothes),
                others: new Float32Array(backupMp.others),
              }
            : null,
          objectStrictness,
          isolateMainSubject,
          severTouchingObjects,
          removeBackgroundNoise,
          decontaminateHalos,
        });
        processedBuffer = backupFull.buffer;
      }

      const outImageData = new ImageData(new Uint8ClampedArray(processedBuffer), w, h);
      ctx.putImageData(outImageData, 0, 0);

      onProgress("Finalizing Cutout...");
      const encodeCanvasPng = (target: HTMLCanvasElement): Promise<Blob> =>
        new Promise<Blob>((resolve, reject) => {
          target.toBlob(
            (b) => {
              if (b) resolve(b);
              else reject(new Error("Failed to encode cutout image."));
            },
            "image/png"
          );
        });

      let stage1Blob: Blob;
      if (resolvedBgColor) {
        const bgCanvas = document.createElement("canvas");
        bgCanvas.width = w;
        bgCanvas.height = h;
        const bgCtx = bgCanvas.getContext("2d", { willReadFrequently: true })!;
        bgCtx.fillStyle = resolvedBgColor;
        bgCtx.fillRect(0, 0, w, h);
        bgCtx.drawImage(canvas, 0, 0);
        stage1Blob = await encodeCanvasPng(bgCanvas);
      } else {
        stage1Blob = await encodeCanvasPng(canvas);
      }

      if (inputKey && stage1Healthy) {
        cacheResultBlob(`${inputKey}|${optKey}`, stage1Blob);
      }
      console.log(
        `[SegPipeline] Mobile/Canvas Stage 1 completed in ${((Date.now() - startTime) / 1000).toFixed(2)}s (${w}x${h}, rmbg=${Boolean(rmbgRes)}, modnet=${Boolean(modnetRes)}, mp=${Boolean(mpMasks)}, stage2=${wantsStage2Rmbg})`
      );

      // Silent Stage 2 on Mobile: fuse RMBG-1.4 with MODNet + MediaPipe in background matching Desktop quality.
      // Falls back to local browser RMBG-1.4 worker when /api/remove-bg/rmbg is unavailable (e.g. Vercel).
      if (wantsStage2Rmbg && rmbgSrcForStage2 && modCopyForStage2) {
        setTimeout(() => {
          void (async () => {
            try {
              let bgRmbg = await requestServerMatteRaw(
                "/api/remove-bg/rmbg",
                rmbgSrcForStage2.rgba,
                rmbgSrcForStage2.rw,
                rmbgSrcForStage2.rh,
                18000
              );
              if (!bgRmbg && activeJobCount === 0) {
                const workerCopy = new Uint8ClampedArray(rmbgSrcForStage2.rgba).buffer;
                bgRmbg = await dispatchRmbgMobile(
                  workerCopy,
                  rmbgSrcForStage2.rw,
                  rmbgSrcForStage2.rh
                );
              }
              if (!bgRmbg) return;

              if (inputKey) {
                cacheModelBundle(inputKey, {
                  rmbgRes: bgRmbg,
                  modnetRes: modCopyForStage2,
                  mpMasks: mpCopyForStage2,
                });
              }

              if (
                !onRefinedBlob ||
                !fullCopyForStage2 ||
                !doesRmbgMeaningfullyImprove(modCopyForStage2, bgRmbg)
              ) {
                return;
              }

              const rSend = cloneMatteRes(bgRmbg)!;
              const mSend = cloneMatteRes(modCopyForStage2)!;
              const pSend = cloneMpMasks(mpCopyForStage2);
              const fBuf = fullCopyForStage2.buffer;
              const wBuf = workCopyForStage2 ? workCopyForStage2.buffer : null;
              const s2Transfers: Transferable[] = [fBuf, rSend.buffer, mSend.buffer];
              if (wBuf) s2Transfers.push(wBuf);
              if (pSend) {
                s2Transfers.push(
                  pSend.bg,
                  pSend.hair,
                  pSend.bodySkin,
                  pSend.faceSkin,
                  pSend.clothes,
                  pSend.others
                );
              }

              const s2Id = ++jobCounter;
              const s2Worker = getRefineWorker();
              const s2ProcessedBuf = await new Promise<ArrayBuffer>((res, rej) => {
                refineJobs.set(s2Id, { resolve: res, reject: rej });
                const s2Msg: RefineWorkerMessage = {
                  type: "refine",
                  id: s2Id,
                  w,
                  h,
                  workW,
                  workH,
                  workBuffer: wBuf,
                  fullBuffer: fBuf,
                  rmbgRes: rSend,
                  modnetRes: mSend,
                  mpMasks: pSend,
                  objectStrictness,
                  isolateMainSubject,
                  severTouchingObjects,
                  removeBackgroundNoise,
                  decontaminateHalos,
                };
                s2Worker.postMessage(s2Msg, s2Transfers);
              });

              const s2Canvas = document.createElement("canvas");
              s2Canvas.width = w;
              s2Canvas.height = h;
              const s2Ctx = s2Canvas.getContext("2d", { willReadFrequently: true });
              if (!s2Ctx) return;
              s2Ctx.putImageData(new ImageData(new Uint8ClampedArray(s2ProcessedBuf), w, h), 0, 0);

              let refinedBlob: Blob;
              if (resolvedBgColor) {
                const s2BgCanvas = document.createElement("canvas");
                s2BgCanvas.width = w;
                s2BgCanvas.height = h;
                const s2BgCtx = s2BgCanvas.getContext("2d", { willReadFrequently: true });
                if (!s2BgCtx) return;
                s2BgCtx.fillStyle = resolvedBgColor;
                s2BgCtx.fillRect(0, 0, w, h);
                s2BgCtx.drawImage(s2Canvas, 0, 0);
                refinedBlob = await encodeCanvasPng(s2BgCanvas);
              } else {
                refinedBlob = await encodeCanvasPng(s2Canvas);
              }

              if (inputKey) cacheResultBlob(`${inputKey}|${optKey}`, refinedBlob);
              console.log(
                `[SegPipeline] Mobile Stage 2 3-model RMBG-1.4 upgrade finished in ${((Date.now() - startTime) / 1000).toFixed(2)}s`
              );
              onRefinedBlob(refinedBlob);
            } catch {
              // Non-fatal background refinement failure; Stage 1 result remains active
            }
          })();
        }, 80);
      }

      return stage1Blob;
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
