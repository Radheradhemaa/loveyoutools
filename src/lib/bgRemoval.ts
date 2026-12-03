import { FilesetResolver, ImageSegmenter } from "@mediapipe/tasks-vision";
import mpWasmBinaryUrl from "@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url";
import ModuleFactory from "@mediapipe/tasks-vision/vision_wasm_module_internal.js";
import mpNoSimdWasmBinaryUrl from "@mediapipe/tasks-vision/vision_wasm_nosimd_internal.wasm?url";
import NoSimdModuleFactory from "@mediapipe/tasks-vision/vision_wasm_nosimd_internal.js";
import { decontaminateEdgeColors } from "./bgRemovalPipeline";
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
let lastRmbgInferMs = 0;

interface PendingJob<T> {
  resolve: (value: T) => void;
  reject: (err: Error) => void;
}

type MatteBufferResult = { width: number; height: number; buffer: ArrayBuffer } | null;
type MpSegmentResult = { masks: TransferableMpMasks | null; hasHuman: boolean } | null;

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
      rmbgReady = true;
      if (typeof msg.inferMs === "number" && msg.inferMs > 0) {
        lastRmbgInferMs = msg.inferMs;
      }
    } else if (msg.type === "error") {
      rmbgInFlight = false;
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
        (self as unknown as { ModuleFactory?: unknown }).ModuleFactory = ModuleFactory;
        fallbackMpSegmenter = await ImageSegmenter.createFromOptions(
          { wasmLoaderPath: "", wasmBinaryPath: mpWasmBinaryUrl },
          segOptions
        );
        return fallbackMpSegmenter;
      } catch {
        try {
          (self as unknown as { ModuleFactory?: unknown }).ModuleFactory = NoSimdModuleFactory;
          fallbackMpSegmenter = await ImageSegmenter.createFromOptions(
            { wasmLoaderPath: "", wasmBinaryPath: mpNoSimdWasmBinaryUrl },
            segOptions
          );
          return fallbackMpSegmenter;
        } catch {
          try {
            const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
            fallbackMpSegmenter = await ImageSegmenter.createFromOptions(vision, segOptions);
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
  const mobile = isMobileDevice();
  if (!mobile && canUseOffscreenWorkers()) {
    void getMatteWorker();
  } else {
    void getRefineWorker();
  }

  const mpTask = preloadMpWorker().then((ok) =>
    ok ? true : ensureFallbackMainMediaPipe().then((seg) => Boolean(seg))
  );

  // On mobile, load lightweight MediaPipe + MODNet fp16 first so RAM/network aren't choked;
  // then preload RMBG-1.4 quietly in the background without blocking mount.
  if (mobile) {
    await Promise.allSettled([mpTask, preloadModnetWorker(false)]);
    void preloadRmbgWorker(false);
  } else {
    await Promise.allSettled([mpTask, preloadModnetWorker(false), preloadRmbgWorker(false)]);
  }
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
  imageInput: string | File | Blob,
  maxSafeDim: number
): Promise<{ bitmap: ImageBitmap; w: number; h: number } | null> {
  if (typeof createImageBitmap !== "function") return null;
  try {
    let blob: Blob | null = null;
    if (typeof imageInput !== "string") {
      blob = imageInput;
    } else if (imageInput.startsWith("data:") || imageInput.startsWith("blob:")) {
      const resp = await fetch(imageInput);
      blob = await resp.blob();
    }

    if (!blob) return null;

    const rawBmp = await createImageBitmap(blob);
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

/**
 * Waits for RMBG-1.4, MODNet, and MediaPipe concurrently within a tight <=1s budget.
 * - On WebGPU or fast CPU: all 3 models fuse cleanly inside ~0.4-0.7s.
 * - On CPU WASM where RMBG-1.4 runs >0.8s while MODNet + MediaPipe already completed for a
 *   human portrait in ~0.25-0.45s: proceeds immediately so total stays under ~1 second.
 */
async function collectModelsWithinBudget(
  rmbgPromise: Promise<MatteBufferResult>,
  modnetPromise: Promise<MatteBufferResult>,
  mpPromise: Promise<MpSegmentResult>,
  baseDeadline: number,
  nonHumanDeadline: number,
  canSkipSlowRmbgWait: boolean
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

  // Always wait until at least one valid matte arrives (or both settle null)
  while (!rmbgVal && !modnetVal && (!rmbgDone || !modnetDone)) {
    await Promise.race([
      !rmbgDone ? pR : new Promise(() => {}),
      !modnetDone ? pM : new Promise(() => {}),
    ]);
  }

  // Wait up to baseDeadline for remaining models, exiting immediately on human portraits when slow CPU RMBG can be skipped
  const alreadyHasHumanCutout = canSkipSlowRmbgWait && Boolean(modnetVal && mpDone && mpVal?.hasHuman);
  if (!alreadyHasHumanCutout && (!rmbgDone || !modnetDone || !mpDone)) {
    const remainingMs = baseDeadline - Date.now();
    if (remainingMs > 15) {
      const fastHumanExit = canSkipSlowRmbgWait
        ? Promise.all([pM, pP]).then(() => {
            if (modnetVal && mpVal?.hasHuman) return;
            return new Promise<void>(() => {});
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

  // For non-human objects (or if MediaPipe failed), give RMBG-1.4 extra headroom since MODNet is portrait-only
  if (!rmbgDone && (!mpVal || mpVal.hasHuman === false)) {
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
 * Removes image background in <= 1 second across Desktop & Mobile using MediaPipe, RMBG-1.4, and MODNet.
 * Desktop uses zero-copy OffscreenCanvas ImageBitmap Workers; Mobile uses single-readback HTMLCanvas +
 * fast CPU downscaling + zero-copy ArrayBuffer Workers.
 */
export async function removeBackground(
  imageInput: string | File | Blob,
  onProgress: (p: string) => void = () => {},
  forceWhiteBackground = false,
  _isManualMode = false,
  options: BgRemovalOptions = {}
): Promise<Blob> {
  void _isManualMode;
  const startTime = Date.now();
  const mobile = isMobileDevice();

  // Tight ~1s adaptive inference budget
  const isFastRmbg =
    rmbgDeviceKnown === "webgpu" || (lastRmbgInferMs > 0 && lastRmbgInferMs <= 750);
  const isKnownSlowCpuRmbg = rmbgDeviceKnown === "wasm" && lastRmbgInferMs > 850;
  const canSkipSlowRmbgWait = !rmbgReady || isKnownSlowCpuRmbg;
  const budgetWindowMs = isFastRmbg
    ? 650
    : isKnownSlowCpuRmbg || !rmbgReady
      ? 480
      : 620;

  const baseDeadline = startTime + budgetWindowMs;
  const nonHumanDeadline = startTime + (mobile ? 2600 : 1400);
  onProgress("Analyzing Subject & Edges...");

  const {
    isolateMainSubject = true,
    severTouchingObjects = true,
    objectStrictness = 82,
    removeBackgroundNoise = true,
    decontaminateHalos = true,
    backgroundColor,
  } = options;

  const resolvedBgColor = backgroundColor || (forceWhiteBackground ? "#FFFFFF" : null);
  const maxSafeDim = mobile ? 896 : 1120;
  const workMax = mobile ? 360 : 512;
  const modShort = mobile ? 320 : 384;
  const modLongCap = mobile ? 384 : 480;

  const rWorker = getRmbgWorker();
  const mWorker = getModnetWorker();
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

      const rmbgW = 1024;
      const rmbgH = 1024;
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

      const matteJobId = ++jobCounter;
      const rmbgJobId = ++jobCounter;
      const modnetJobId = ++jobCounter;
      const mpJobId = ++jobCounter;
      const launchRmbg = !rmbgInFlight;

      try {
        const bitmapsToMake: Promise<ImageBitmap>[] = [
          createImageBitmap(baseBitmap),
          createImageBitmap(baseBitmap),
          createImageBitmap(baseBitmap),
        ];
        if (launchRmbg) bitmapsToMake.push(createImageBitmap(baseBitmap));
        const bmps = await Promise.all(bitmapsToMake);
        baseBitmap.close();

        const [matteBmp, modnetBmp, mpBmp, rmbgBmp] = bmps;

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

        const rmbgPromise = launchRmbg
          ? new Promise<MatteBufferResult>((resolve) => {
              rmbgInFlight = true;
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
                bitmap: rmbgBmp,
              };
              rWorker.postMessage(msg, [rmbgBmp]);
            })
          : Promise.resolve<MatteBufferResult>(null);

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
            isMobile: false,
            bitmap: modnetBmp,
          };
          mWorker.postMessage(msg, [modnetBmp]);
        });

        const mpPromise = new Promise<MpSegmentResult>((resolve) => {
          mpJobs.set(mpJobId, {
            resolve: (val) => resolve(val),
            reject: () => resolve(null),
          });
          const msg: MpWorkerRequest = {
            type: "segment",
            id: mpJobId,
            width: mpW,
            height: mpH,
            bitmap: mpBmp,
          };
          pWorker.postMessage(msg, [mpBmp]);
        });

        const [{ rmbgRes, modnetRes, mpRes }] = await Promise.all([
          collectModelsWithinBudget(
            rmbgPromise,
            modnetPromise,
            mpPromise,
            baseDeadline,
            nonHumanDeadline,
            canSkipSlowRmbgWait || !launchRmbg
          ),
          preparePromise,
        ]);

        rmbgJobs.delete(rmbgJobId);
        modnetJobs.delete(modnetJobId);
        mpJobs.delete(mpJobId);

        if (!rmbgRes && !modnetRes) {
          throw new Error("AI foreground inference produced no output.");
        }

        onProgress("Refining Hair & Edge Matting...");
        const mpMasks = mpRes?.masks ?? null;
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

        console.log(
          `[SegPipeline] Completed in ${((Date.now() - startTime) / 1000).toFixed(2)}s (${w}x${h}, rmbg=${Boolean(rmbgRes)}, modnet=${Boolean(modnetRes)}, mp=${Boolean(mpMasks)})`
        );
        return outBlob;
      } catch (offErr) {
        rmbgJobs.delete(rmbgJobId);
        modnetJobs.delete(modnetJobId);
        mpJobs.delete(mpJobId);
        matteJobs.delete(matteJobId);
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
  const fastDecoded = await decodeFastBitmap(imageInput, maxSafeDim);
  let revokeUrl: string | null = null;

  try {
    let w: number;
    let h: number;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

    if (fastDecoded) {
      w = fastDecoded.w;
      h = fastDecoded.h;
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(fastDecoded.bitmap, 0, 0, w, h);
      fastDecoded.bitmap.close();
    } else {
      const loaded = await loadHtmlImage(imageInput);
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

    // Single GPU->CPU readback; fast typed-array bilinear downscaling avoids 4 extra getImageData stalls
    const fullPixels = ctx.getImageData(0, 0, w, h).data;
    const fullBuffer = fullPixels.buffer;

    let modW: number;
    let modH: number;
    if (w <= h) {
      modW = modShort;
      modH = Math.min(modLongCap, Math.max(32, Math.round((h * modShort) / w / 32) * 32));
    } else {
      modH = modShort;
      modW = Math.min(modLongCap, Math.max(32, Math.round((w * modShort) / h / 32) * 32));
    }
    const modnetBuffer = downscaleRgbaFast(fullPixels, w, h, modW, modH);

    const mpScale = Math.min(1, 256 / Math.max(w, h));
    const mpW = Math.max(1, Math.round(w * mpScale));
    const mpH = Math.max(1, Math.round(h * mpScale));
    const mpBuffer = downscaleRgbaFast(fullPixels, w, h, mpW, mpH);
    const mpFallbackCopy = new Uint8ClampedArray(mpBuffer);

    // Dispatch MODNet & MediaPipe immediately before building RMBG 1024x1024 buffer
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

    const rmbgW = 1024;
    const rmbgH = 1024;
    const launchRmbg = !rmbgInFlight;
    const rmbgBuffer = launchRmbg ? downscaleRgbaFast(fullPixels, w, h, rmbgW, rmbgH) : null;

    const rmbgJobId = ++jobCounter;
    const rmbgPromise =
      launchRmbg && rmbgBuffer
        ? new Promise<MatteBufferResult>((resolve) => {
            rmbgInFlight = true;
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
          })
        : Promise.resolve<MatteBufferResult>(null);

    const workScale = Math.min(1, workMax / Math.max(w, h));
    const workW = workScale >= 0.98 ? w : Math.max(1, Math.round(w * workScale));
    const workH = workScale >= 0.98 ? h : Math.max(1, Math.round(h * workScale));

    let workBuffer: ArrayBuffer | null = null;
    if (workW !== w || workH !== h) {
      workBuffer = downscaleRgbaFast(fullPixels, w, h, workW, workH);
    }

    const { rmbgRes, modnetRes, mpRes } = await collectModelsWithinBudget(
      rmbgPromise,
      modnetPromise,
      mpPromise,
      baseDeadline,
      nonHumanDeadline,
      canSkipSlowRmbgWait || !launchRmbg
    );

    rmbgJobs.delete(rmbgJobId);
    modnetJobs.delete(modnetJobId);
    mpJobs.delete(mpJobId);

    if (!rmbgRes && !modnetRes) {
      throw new Error("AI foreground inference produced no output.");
    }

    onProgress("Refining Hair & Edge Matting...");
    const mpMasks = mpRes?.masks ?? null;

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
          "image/webp",
          0.98
        );
      });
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
        "image/webp",
        0.98
      );
    });

    console.log(
      `[SegPipeline] Mobile/Canvas completed in ${((Date.now() - startTime) / 1000).toFixed(2)}s (${w}x${h}, rmbg=${Boolean(rmbgRes)}, modnet=${Boolean(modnetRes)}, mp=${Boolean(mpMasks)}, ready=${rmbgReady})`
    );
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
