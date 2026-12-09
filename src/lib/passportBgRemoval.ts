import { preloadAutoAlignDetector } from "./autoAlignCrop";
import {
  removeBackground as runClientBgRemovalFallback,
  segmentHumanPartsForAlign,
  type BgRemovalOptions,
} from "./bgRemoval";
import {
  processMattePipeline,
  type HumanSemanticMasks,
  type RawMatteResult,
} from "./bgRemovalPipeline";

interface CachedPassportBundle {
  rmbgRes: RawMatteResult | null;
  modnetRes: RawMatteResult | null;
  mpRes: HumanSemanticMasks | null;
}

const passportModelCache = new Map<string, CachedPassportBundle>();
const passportBlobCache = new Map<string, Blob>();
const MAX_CACHE_ITEMS = 4;

let passportPreloadPromise: Promise<void> | null = null;

/**
 * Lightweight pre-warm specifically for Passport Photo Maker:
 * pings the backend health endpoint (which warms MODNet & RMBG-1.4 on the server),
 * warms local MediaPipe multiclass segmentation, and warms BlazeFace eye alignment.
 */
export function preloadPassportSegmentation(): Promise<void> {
  if (passportPreloadPromise) return passportPreloadPromise;
  passportPreloadPromise = (async () => {
    try {
      await Promise.allSettled([
        fetch("/api/remove-bg/warmup", { method: "POST" }).catch(() => null),
        preloadAutoAlignDetector().catch(() => null),
        (async () => {
          if (typeof document !== "undefined") {
            const tiny = document.createElement("canvas");
            tiny.width = 64;
            tiny.height = 64;
            await segmentHumanPartsForAlign(tiny).catch(() => null);
          }
        })(),
      ]);
    } catch {
      // Non-fatal warmup error
    }
  })();
  return passportPreloadPromise;
}

async function loadImageOrCanvas(
  input: string | File | Blob | HTMLCanvasElement
): Promise<{
  element: HTMLImageElement | HTMLCanvasElement;
  width: number;
  height: number;
  revokeUrl: string | null;
}> {
  if (typeof HTMLCanvasElement !== "undefined" && input instanceof HTMLCanvasElement) {
    return {
      element: input,
      width: input.width,
      height: input.height,
      revokeUrl: null,
    };
  }

  let src: string;
  let revokeUrl: string | null = null;
  if (typeof input === "string") {
    src = input;
  } else {
    src = URL.createObjectURL(input as Blob);
    revokeUrl = src;
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Failed to load cropped passport photo."));
    el.src = src;
  });

  return {
    element: img,
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    revokeUrl,
  };
}

function computeCanvasFingerprint(
  w: number,
  h: number,
  workW: number,
  workH: number,
  pixels: Uint8ClampedArray
): string {
  let hash = 2166136261;
  const step = Math.max(1, Math.floor(pixels.length / 4096));
  for (let i = 0; i < pixels.length; i += step) {
    hash ^= pixels[i];
    hash = Math.imul(hash, 16777619);
  }
  return `${w}x${h}:${workW}x${workH}:${hash >>> 0}`;
}

async function decodeMaskBlobToRawMatte(blob: Blob): Promise<RawMatteResult> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Failed to decode segmentation mask."));
      el.src = url;
    });
    const mw = img.naturalWidth || img.width;
    const mh = img.naturalHeight || img.height;
    const c = document.createElement("canvas");
    c.width = mw;
    c.height = mh;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("2D canvas unavailable for mask decode.");
    ctx.drawImage(img, 0, 0, mw, mh);
    const imgData = ctx.getImageData(0, 0, mw, mh).data;
    const data = new Float32Array(mw * mh);
    for (let i = 0; i < data.length; i++) {
      data[i] = imgData[i * 4] / 255;
    }
    return { width: mw, height: mh, data };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function requestServerMask(
  endpoint: "/api/remove-bg/modnet" | "/api/remove-bg/rmbg",
  imagePngBase64: string,
  timeoutMs: number
): Promise<RawMatteResult | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imagePngBase64 }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await decodeMaskBlobToRawMatte(blob);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function cacheBounded<V>(map: Map<string, V>, key: string, val: V): void {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  while (map.size > MAX_CACHE_ITEMS) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
    else break;
  }
}

async function renderMatteBlob(
  w: number,
  h: number,
  workW: number,
  workH: number,
  workPixels: Uint8ClampedArray,
  fullPixelsBase: Uint8ClampedArray,
  bundle: CachedPassportBundle,
  options: {
    isolateMainSubject: boolean;
    objectStrictness: number;
    severTouchingObjects: boolean;
    removeBackgroundNoise: boolean;
    decontaminateHalos: boolean;
    backgroundColor?: string;
  }
): Promise<Blob> {
  const fullCanvas = document.createElement("canvas");
  fullCanvas.width = w;
  fullCanvas.height = h;
  const fullCtx = fullCanvas.getContext("2d", { willReadFrequently: true });
  if (!fullCtx) throw new Error("Canvas context unavailable.");
  const fullImageData = fullCtx.createImageData(w, h);
  fullImageData.data.set(fullPixelsBase);

  processMattePipeline({
    w,
    h,
    workW,
    workH,
    workPixels,
    fullPixels: fullImageData.data,
    rmbgRes: bundle.rmbgRes,
    modnetRes: bundle.modnetRes,
    mpRes: bundle.mpRes,
    objectStrictness: options.objectStrictness,
    isolateMainSubject: options.isolateMainSubject,
    severTouchingObjects: options.severTouchingObjects,
    removeBackgroundNoise: options.removeBackgroundNoise,
    decontaminateHalos: options.decontaminateHalos,
  });

  fullCtx.putImageData(fullImageData, 0, 0);

  let outCanvas = fullCanvas;
  if (options.backgroundColor && options.backgroundColor !== "transparent") {
    const bgCanvas = document.createElement("canvas");
    bgCanvas.width = w;
    bgCanvas.height = h;
    const bgCtx = bgCanvas.getContext("2d");
    if (bgCtx) {
      bgCtx.fillStyle = options.backgroundColor;
      bgCtx.fillRect(0, 0, w, h);
      bgCtx.drawImage(fullCanvas, 0, 0);
      outCanvas = bgCanvas;
    }
  }

  return new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Failed to encode PNG output."))),
      "image/png"
    );
  });
}

export interface PassportBgRemovalExtras {
  onRefinedBlob?: (blob: Blob) => void;
}

/**
 * Sub-second background remover for Passport Photo Maker:
 * fires server MODNet, server RMBG-1.4, and local MediaPipe concurrently.
 * Delivers an instant high-precision cutout (<1s) using MODNet + MediaPipe (or all 3 if RMBG finishes within budget)
 * and silently upgrades & caches the full 3-model RMBG-1.4 refinement when it completes.
 */
export async function removePassportBackground(
  imageInput: string | File | Blob | HTMLCanvasElement,
  onProgress?: (status: string) => void,
  _forceWhiteBackground = false,
  _highPrecisionBoundary = false,
  options: BgRemovalOptions = {},
  extras: PassportBgRemovalExtras = {}
): Promise<Blob> {
  const {
    isolateMainSubject = true,
    objectStrictness = 85,
    severTouchingObjects = true,
    removeBackgroundNoise = true,
    decontaminateHalos = true,
    backgroundColor,
  } = options;

  const { element, width: w, height: h, revokeUrl } = await loadImageOrCanvas(imageInput);
  try {
    if (w <= 0 || h <= 0) {
      throw new Error("Invalid image dimensions.");
    }

    const fullCanvas = document.createElement("canvas");
    fullCanvas.width = w;
    fullCanvas.height = h;
    const fullCtx = fullCanvas.getContext("2d", { willReadFrequently: true });
    if (!fullCtx) throw new Error("Canvas context unavailable.");
    fullCtx.drawImage(element, 0, 0, w, h);
    const fullPixelsBase = new Uint8ClampedArray(fullCtx.getImageData(0, 0, w, h).data);

    const workScale = Math.min(1, 640 / Math.max(w, h));
    const workW = Math.max(1, Math.round(w * workScale));
    const workH = Math.max(1, Math.round(h * workScale));

    const workCanvas = document.createElement("canvas");
    workCanvas.width = workW;
    workCanvas.height = workH;
    const workCtx = workCanvas.getContext("2d", { willReadFrequently: true });
    if (!workCtx) throw new Error("Working canvas context unavailable.");
    workCtx.imageSmoothingEnabled = true;
    workCtx.imageSmoothingQuality = "high";
    workCtx.drawImage(element, 0, 0, workW, workH);
    const workPixels = workCtx.getImageData(0, 0, workW, workH).data;

    // Compact <= 448px PNG for ultra-fast API upload & server decode (MODNet runs at <=384px)
    const apiScale = Math.min(1, 448 / Math.max(w, h));
    const apiW = Math.max(1, Math.round(w * apiScale));
    const apiH = Math.max(1, Math.round(h * apiScale));
    const apiCanvas = document.createElement("canvas");
    apiCanvas.width = apiW;
    apiCanvas.height = apiH;
    const apiCtx = apiCanvas.getContext("2d");
    if (!apiCtx) throw new Error("API canvas context unavailable.");
    apiCtx.imageSmoothingEnabled = true;
    apiCtx.imageSmoothingQuality = "high";
    apiCtx.drawImage(element, 0, 0, apiW, apiH);
    const pngBase64 = apiCanvas.toDataURL("image/png");

    const fingerprint = computeCanvasFingerprint(w, h, workW, workH, workPixels);
    const pipelineOpts = {
      isolateMainSubject,
      objectStrictness,
      severTouchingObjects,
      removeBackgroundNoise,
      decontaminateHalos,
      backgroundColor,
    };
    const blobKey = `${fingerprint}:${isolateMainSubject}:${objectStrictness}:${severTouchingObjects}:${removeBackgroundNoise}:${decontaminateHalos}:${backgroundColor ?? "transparent"}`;

    const cachedBundle = passportModelCache.get(fingerprint);
    const cachedBlob = passportBlobCache.get(blobKey);
    if (cachedBlob && cachedBundle?.rmbgRes) {
      onProgress?.("Done");
      return cachedBlob;
    }

    let bundle = cachedBundle;
    if (!bundle) {
      onProgress?.("Removing background...");

      const modnetPromise = requestServerMask("/api/remove-bg/modnet", pngBase64, 6000);
      const rmbgPromise = requestServerMask("/api/remove-bg/rmbg", pngBase64, 25000);
      const mpPromise = segmentHumanPartsForAlign(workCanvas).catch(() => null);

      // Await fast MODNet + MediaPipe first (~250-400ms total)
      const [modnetRes, mpMasks] = await Promise.all([modnetPromise, mpPromise]);

      // Give RMBG-1.4 a tight 320ms window so total cutout stays strictly under 1 second
      let rmbgRes = await Promise.race([
        rmbgPromise,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 320)),
      ]);

      // If MODNet failed, fall back to waiting on RMBG-1.4 (or full local fallback)
      if (!modnetRes && !rmbgRes) {
        rmbgRes = await rmbgPromise;
        if (!rmbgRes) {
          onProgress?.("Switching to local fallback...");
          return await runClientBgRemovalFallback(
            imageInput,
            onProgress,
            _forceWhiteBackground,
            _highPrecisionBoundary,
            options
          );
        }
      }

      const mpRes: HumanSemanticMasks | null = mpMasks
        ? {
            width: mpMasks.width,
            height: mpMasks.height,
            bg: new Float32Array(mpMasks.bg),
            hair: new Float32Array(mpMasks.hair),
            bodySkin: new Float32Array(mpMasks.bodySkin),
            faceSkin: new Float32Array(mpMasks.faceSkin),
            clothes: new Float32Array(mpMasks.clothes),
            others: new Float32Array(mpMasks.others),
          }
        : null;

      bundle = { rmbgRes, modnetRes, mpRes };
      cacheBounded(passportModelCache, fingerprint, bundle);

      // If RMBG-1.4 is still running in the background, silently upgrade & cache when it lands
      if (!rmbgRes) {
        void rmbgPromise.then(async (lateRmbg) => {
          if (!lateRmbg) return;
          const upgradedBundle: CachedPassportBundle = {
            rmbgRes: lateRmbg,
            modnetRes,
            mpRes,
          };
          cacheBounded(passportModelCache, fingerprint, upgradedBundle);
          try {
            const upgradedBlob = await renderMatteBlob(
              w,
              h,
              workW,
              workH,
              workPixels,
              fullPixelsBase,
              upgradedBundle,
              pipelineOpts
            );
            cacheBounded(passportBlobCache, blobKey, upgradedBlob);
            extras.onRefinedBlob?.(upgradedBlob);
          } catch {
            // Ignore non-fatal background upgrade errors
          }
        });
      }
    }

    onProgress?.("Refining edges...");
    const blob = await renderMatteBlob(
      w,
      h,
      workW,
      workH,
      workPixels,
      fullPixelsBase,
      bundle,
      pipelineOpts
    );

    cacheBounded(passportBlobCache, blobKey, blob);
    onProgress?.("Done");
    return blob;
  } finally {
    if (revokeUrl) URL.revokeObjectURL(revokeUrl);
  }
}
