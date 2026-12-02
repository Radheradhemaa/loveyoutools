import { FilesetResolver, ImageSegmenter } from "@mediapipe/tasks-vision";
import { decontaminateEdgeColors } from "./bgRemovalPipeline";
import type {
  WorkerInferRmbgMessage,
  WorkerPreloadMessage,
  WorkerRefineMessage,
} from "./bgRemovalWorker";
import type { ModnetInferMessage, ModnetPreloadMessage } from "./modnetWorker";

const MEDIAPIPE_WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm";
const MEDIAPIPE_SELFIE_MULTICLASS_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite";

let mpSegmenter: ImageSegmenter | null = null;
let mpLoadPromise: Promise<ImageSegmenter | null> | null = null;

let rmbgWorker: Worker | null = null;
let modnetWorker: Worker | null = null;
let jobCounter = 0;

interface PendingJob<T> {
  resolve: (value: T) => void;
  reject: (err: Error) => void;
}

const rmbgJobs = new Map<number, PendingJob<any>>();
const modnetJobs = new Map<number, PendingJob<any>>();

const isMobileDevice = () => {
  if (typeof window === "undefined") return false;
  return (
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent
    ) ||
    (navigator.maxTouchPoints > 0 && /Android/i.test(navigator.userAgent))
  );
};

function getRmbgWorker(): Worker {
  if (rmbgWorker) return rmbgWorker;
  const worker = new Worker(new URL("./bgRemovalWorker.ts", import.meta.url), {
    type: "module",
  });

  worker.onmessage = (event: MessageEvent<any>) => {
    const msg = event.data;
    if (!msg || typeof msg.id !== "number") return;

    const job = rmbgJobs.get(msg.id);
    if (!job) return;
    rmbgJobs.delete(msg.id);

    if (msg.type === "preloaded") {
      job.resolve(undefined);
    } else if (msg.type === "rmbgResult") {
      job.resolve({ width: msg.width, height: msg.height, buffer: msg.buffer as ArrayBuffer });
    } else if (msg.type === "result") {
      job.resolve(msg.fullBuffer as ArrayBuffer);
    } else if (msg.type === "error") {
      job.reject(new Error(msg.error || "RMBG worker error."));
    }
  };

  worker.onerror = (err) => {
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
  const worker = new Worker(new URL("./modnetWorker.ts", import.meta.url), {
    type: "module",
  });

  worker.onmessage = (event: MessageEvent<any>) => {
    const msg = event.data;
    if (!msg || typeof msg.id !== "number") return;

    const job = modnetJobs.get(msg.id);
    if (!job) return;
    modnetJobs.delete(msg.id);

    if (msg.type === "preloaded") {
      job.resolve(undefined);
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

/**
 * Loads MediaPipe Multiclass Selfie Segmenter (background, hair, body-skin, face-skin, clothes, others).
 * Returns null gracefully if CDN/WASM is unavailable.
 */
async function ensureMediaPipeLoaded(): Promise<ImageSegmenter | null> {
  if (mpSegmenter) return mpSegmenter;
  if (!mpLoadPromise) {
    mpLoadPromise = (async () => {
      try {
        const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
        const segmenter = await ImageSegmenter.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: MEDIAPIPE_SELFIE_MULTICLASS_URL,
            delegate: "CPU",
          },
          runningMode: "IMAGE",
          outputConfidenceMasks: true,
          outputCategoryMask: false,
        });
        mpSegmenter = segmenter;
        return segmenter;
      } catch (err) {
        console.warn("[MediaPipe] Multiclass segmenter unavailable, continuing without semantic prior:", err);
        mpLoadPromise = null;
        return null;
      }
    })();
  }
  return mpLoadPromise;
}

async function preloadRmbgWorker(forceWasm = false): Promise<void> {
  if (typeof Worker === "undefined") return;
  const worker = getRmbgWorker();
  const id = ++jobCounter;
  await new Promise<void>((resolve, reject) => {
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
  await new Promise<void>((resolve, reject) => {
    modnetJobs.set(id, { resolve, reject });
    const msg: ModnetPreloadMessage = {
      type: "preload",
      id,
      forceWasm,
    };
    worker.postMessage(msg);
  }).catch(() => undefined);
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
  await Promise.allSettled([
    preloadRmbgWorker(false),
    preloadModnetWorker(false),
    ensureMediaPipeLoaded(),
  ]);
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

/**
 * Loads an image input (URL, DataURL, File, or Blob) into a decoded HTMLImageElement.
 */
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

/**
 * Runs MediaPipe Selfie Multiclass segmentation to extract human semantic class confidences.
 */
async function runMediaPipeHumanInference(inferCanvas: HTMLCanvasElement, maxWaitMs = 2000) {
  const segmenter = await Promise.race([
    ensureMediaPipeLoaded(),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), maxWaitMs)),
  ]);
  if (!segmenter) return null;

  let result: ReturnType<ImageSegmenter["segment"]> | null = null;
  try {
    result = segmenter.segment(inferCanvas);
    const masks = result.confidenceMasks;
    if (!masks || masks.length < 5) return null;

    const mw = masks[0].width;
    const mh = masks[0].height;
    const empty = new Float32Array(mw * mh);

    const copyBuf = (idx: number): ArrayBuffer =>
      masks[idx]
        ? new Float32Array(masks[idx].getAsFloat32Array()).buffer
        : new Float32Array(empty).buffer;

    return {
      width: mw,
      height: mh,
      bg: copyBuf(0),
      hair: copyBuf(1),
      bodySkin: copyBuf(2),
      faceSkin: copyBuf(3),
      clothes: copyBuf(4),
      others: masks.length > 5 ? copyBuf(5) : new Float32Array(empty).buffer,
    };
  } catch (err) {
    console.warn("[MediaPipe] Segmentation pass skipped:", err);
    return null;
  } finally {
    if (result) {
      result.close();
    }
  }
}

/**
 * Removes image background in parallel across dedicated Workers without blocking the UI thread.
 * Runs RMBG-1.4, MODNet, and MediaPipe concurrently, then applies fast 3-channel RGB color-guided
 * matting and localized edge decontamination in the background Worker.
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
  onProgress("Analyzing Subject & Edges...");

  const {
    isolateMainSubject = true,
    objectStrictness = 82,
    removeBackgroundNoise = true,
    decontaminateHalos = true,
    backgroundColor,
  } = options;

  // Spin up both workers & MediaPipe concurrently with image decode
  const rWorker = getRmbgWorker();
  const mWorker = getModnetWorker();
  void ensureMediaPipeLoaded();

  const { img, revokeUrl } = await loadHtmlImage(imageInput);

  try {
    const mobile = isMobileDevice();
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    const maxSafeDim = mobile ? 1536 : 2048;
    const outScale = Math.min(1, maxSafeDim / Math.max(natW, natH));
    const w = Math.max(1, Math.round(natW * outScale));
    const h = Math.max(1, Math.round(natH * outScale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.imageSmoothingEnabled = outScale < 1;
    if (outScale < 1) ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, w, h);

    const drawToCanvas = (tw: number, th: number): HTMLCanvasElement => {
      if (tw === w && th === h) return canvas;
      const c = document.createElement("canvas");
      c.width = tw;
      c.height = th;
      const cCtx = c.getContext("2d", { willReadFrequently: true })!;
      cCtx.imageSmoothingEnabled = true;
      cCtx.imageSmoothingQuality = "high";
      cCtx.drawImage(canvas, 0, 0, tw, th);
      return c;
    };

    // Prepare exact model input buffers
    const rmbgW = 1024;
    const rmbgH = 1024;
    const rmbgCanvas = drawToCanvas(rmbgW, rmbgH);
    const rmbgBuffer = rmbgCanvas
      .getContext("2d", { willReadFrequently: true })!
      .getImageData(0, 0, rmbgW, rmbgH).data.buffer;

    let modW: number;
    let modH: number;
    if (w <= h) {
      modW = 512;
      modH = Math.min(768, Math.max(32, Math.round((h * 512) / w / 32) * 32));
    } else {
      modH = 512;
      modW = Math.min(768, Math.max(32, Math.round((w * 512) / h / 32) * 32));
    }
    const modnetCanvas = drawToCanvas(modW, modH);
    const modnetBuffer = modnetCanvas
      .getContext("2d", { willReadFrequently: true })!
      .getImageData(0, 0, modW, modH).data.buffer;

    const mpScale = Math.min(1, 384 / Math.max(w, h));
    const mpW = Math.max(1, Math.round(w * mpScale));
    const mpH = Math.max(1, Math.round(h * mpScale));
    const mpCanvas = drawToCanvas(mpW, mpH);

    // Launch RMBG-1.4, MODNet, and MediaPipe ALL simultaneously at t=0
    const rmbgJobId = ++jobCounter;
    const rmbgPromise = new Promise<{ width: number; height: number; buffer: ArrayBuffer } | null>(
      (resolve) => {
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
      }
    );

    const modnetJobId = ++jobCounter;
    const modnetPromise = new Promise<{ width: number; height: number; buffer: ArrayBuffer } | null>(
      (resolve) => {
        modnetJobs.set(modnetJobId, {
          resolve: (val) => resolve(val),
          reject: () => resolve(null),
        });
        const msg: ModnetInferMessage = {
          type: "infer",
          id: modnetJobId,
          modW,
          modH,
          modnetBuffer,
        };
        mWorker.postMessage(msg, [modnetBuffer]);
      }
    );

    // Extract work/full buffers & run MediaPipe while workers are actively computing
    const workMax = mobile ? 896 : 1024;
    const workScale = Math.min(1, workMax / Math.max(w, h));
    const workW = workScale >= 0.98 ? w : Math.max(1, Math.round(w * workScale));
    const workH = workScale >= 0.98 ? h : Math.max(1, Math.round(h * workScale));

    let workBuffer: ArrayBuffer | null = null;
    if (workW !== w || workH !== h) {
      const workCanvas = drawToCanvas(workW, workH);
      workBuffer = workCanvas
        .getContext("2d", { willReadFrequently: true })!
        .getImageData(0, 0, workW, workH).data.buffer;
    }

    const fullBuffer = ctx.getImageData(0, 0, w, h).data.buffer;
    const mpPromise = runMediaPipeHumanInference(mpCanvas, 2000);

    const [rmbgRes, modnetRes, mpMasks] = await Promise.all([
      rmbgPromise,
      modnetPromise,
      mpPromise,
    ]);

    if (!rmbgRes && !modnetRes) {
      throw new Error("AI foreground inference produced no output.");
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
      rmbgJobs.set(refineId, { resolve, reject });
      const msg: WorkerRefineMessage = {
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
        removeBackgroundNoise,
        decontaminateHalos,
      };
      rWorker.postMessage(msg, refineTransferables);
    });

    const outImageData = new ImageData(new Uint8ClampedArray(processedBuffer), w, h);
    ctx.putImageData(outImageData, 0, 0);

    onProgress("Finalizing Cutout...");
    const resolvedBgColor = backgroundColor || (forceWhiteBackground ? "#FFFFFF" : null);
    if (resolvedBgColor) {
      const bgCanvas = document.createElement("canvas");
      bgCanvas.width = w;
      bgCanvas.height = h;
      const bgCtx = bgCanvas.getContext("2d", { willReadFrequently: true })!;
      bgCtx.fillStyle = resolvedBgColor;
      bgCtx.fillRect(0, 0, w, h);
      bgCtx.drawImage(canvas, 0, 0);
      const solidBlob = await new Promise<Blob>((resolve, reject) => {
        bgCanvas.toBlob((b) => {
          if (b) resolve(b);
          else reject(new Error("Failed to encode cutout image."));
        }, "image/png");
      });
      console.log(`[SegPipeline] Completed in ${((Date.now() - startTime) / 1000).toFixed(2)}s (${w}x${h})`);
      return solidBlob;
    }

    const rawBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error("Failed to encode transparent PNG."));
      }, "image/png");
    });

    console.log(`[SegPipeline] Completed in ${((Date.now() - startTime) / 1000).toFixed(2)}s (${w}x${h})`);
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
