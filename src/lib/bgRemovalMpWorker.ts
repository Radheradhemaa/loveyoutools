import { ImageSegmenter } from "@mediapipe/tasks-vision";
import mpWasmBinaryUrl from "@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url";
import ModuleFactory from "@mediapipe/tasks-vision/vision_wasm_module_internal.js";
import mpNoSimdWasmBinaryUrl from "@mediapipe/tasks-vision/vision_wasm_nosimd_internal.wasm?url";
import NoSimdModuleFactory from "@mediapipe/tasks-vision/vision_wasm_nosimd_internal.js";
import type { TransferableMpMasks } from "./bgRemovalWorker";
import { installMediaPipeLogGuard, wrapMediaPipeModuleFactory } from "./mediapipeLogGuard";

installMediaPipeLogGuard();

const MEDIAPIPE_SELFIE_MULTICLASS_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite";

export type MpWorkerRequest =
  | { type: "preload"; id: number }
  | {
      type: "segment";
      id: number;
      bitmap?: ImageBitmap;
      rgbaBuffer?: ArrayBuffer;
      width: number;
      height: number;
    };

let segmenter: ImageSegmenter | null = null;
let loadPromise: Promise<ImageSegmenter | null> | null = null;
let offscreen: OffscreenCanvas | null = null;
let offCtx: OffscreenCanvasRenderingContext2D | null = null;

async function ensureSegmenterLoaded(): Promise<ImageSegmenter | null> {
  if (segmenter) return segmenter;
  if (typeof OffscreenCanvas === "undefined") {
    return null;
  }
  if (!loadPromise) {
    loadPromise = (async () => {
      const workerCanvas = new OffscreenCanvas(1, 1);
      try {
        (self as unknown as { ModuleFactory?: unknown }).ModuleFactory =
          wrapMediaPipeModuleFactory(ModuleFactory);
        segmenter = await ImageSegmenter.createFromOptions(
          {
            wasmLoaderPath: "",
            wasmBinaryPath: mpWasmBinaryUrl,
          },
          {
            baseOptions: {
              modelAssetPath: MEDIAPIPE_SELFIE_MULTICLASS_URL,
              delegate: "CPU",
            },
            runningMode: "IMAGE",
            outputConfidenceMasks: true,
            outputCategoryMask: false,
            canvas: workerCanvas,
          } as any
        );
        return segmenter;
      } catch (simdErr) {
        try {
          (self as unknown as { ModuleFactory?: unknown }).ModuleFactory =
            wrapMediaPipeModuleFactory(NoSimdModuleFactory);
          segmenter = await ImageSegmenter.createFromOptions(
            {
              wasmLoaderPath: "",
              wasmBinaryPath: mpNoSimdWasmBinaryUrl,
            },
            {
              baseOptions: {
                modelAssetPath: MEDIAPIPE_SELFIE_MULTICLASS_URL,
                delegate: "CPU",
              },
              runningMode: "IMAGE",
              outputConfidenceMasks: true,
              outputCategoryMask: false,
              canvas: workerCanvas,
            } as any
          );
          return segmenter;
        } catch (nosimdErr) {
          console.warn(
            "[MediaPipe Worker] Multiclass segmenter unavailable:",
            simdErr,
            nosimdErr
          );
          loadPromise = null;
          return null;
        }
      }
    })();
  }
  return loadPromise;
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<MpWorkerRequest>) => void) | null;
  postMessage: (message: any, transfer?: Transferable[]) => void;
};

async function warmupMpSegmenter(seg: ImageSegmenter | null): Promise<void> {
  if (!seg) return;
  try {
    const dummy = new ImageData(64, 64);
    const res = seg.segment(dummy);
    if (res && typeof res.close === "function") res.close();
  } catch {
    // ignore warmup failure
  }
}

function closeBitmap(bitmap?: ImageBitmap) {
  if (!bitmap) return;
  try {
    bitmap.close();
  } catch {
    // ignore
  }
}

workerScope.onmessage = async (event: MessageEvent<MpWorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === "preload") {
    const seg = await ensureSegmenterLoaded();
    await warmupMpSegmenter(seg);
    workerScope.postMessage({ type: "preloaded", id: msg.id, loaded: Boolean(seg) });
    return;
  }

  if (msg.type === "segment") {
    try {
      const seg = await ensureSegmenterLoaded();
      if (!seg) {
        closeBitmap(msg.bitmap);
        workerScope.postMessage({ type: "result", id: msg.id, masks: null, hasHuman: false });
        return;
      }

      const w = msg.width;
      const h = msg.height;
      let imgData: ImageData;

      if (msg.rgbaBuffer) {
        closeBitmap(msg.bitmap);
        imgData = new ImageData(new Uint8ClampedArray(msg.rgbaBuffer), w, h);
      } else if (msg.bitmap) {
        if (!offscreen) {
          offscreen = new OffscreenCanvas(w, h);
          offCtx = offscreen.getContext("2d", { willReadFrequently: true });
        } else if (offscreen.width !== w || offscreen.height !== h) {
          offscreen.width = w;
          offscreen.height = h;
        }

        if (!offCtx) {
          closeBitmap(msg.bitmap);
          workerScope.postMessage({ type: "result", id: msg.id, masks: null, hasHuman: false });
          return;
        }

        offCtx.clearRect(0, 0, w, h);
        offCtx.imageSmoothingEnabled = true;
        offCtx.imageSmoothingQuality = "high";
        offCtx.drawImage(msg.bitmap, 0, 0, w, h);
        closeBitmap(msg.bitmap);
        imgData = offCtx.getImageData(0, 0, w, h);
      } else {
        workerScope.postMessage({ type: "result", id: msg.id, masks: null, hasHuman: false });
        return;
      }

      const t0 = performance.now();
      const result = seg.segment(imgData);
      try {
        const masks = result?.confidenceMasks;
        if (!masks || masks.length < 5) {
          workerScope.postMessage({ type: "result", id: msg.id, masks: null, hasHuman: false });
          return;
        }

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

        const payload: TransferableMpMasks = {
          width: mw,
          height: mh,
          bg: copyBuf(0),
          hair: copyBuf(1),
          bodySkin: copyBuf(2),
          faceSkin: copyBuf(3),
          clothes: copyBuf(4),
          others: masks.length > 5 ? copyBuf(5) : new Float32Array(mw * mh).buffer,
        };
        const inferMs = Math.round(performance.now() - t0);

        workerScope.postMessage({ type: "result", id: msg.id, masks: payload, hasHuman, inferMs }, [
          payload.bg,
          payload.hair,
          payload.bodySkin,
          payload.faceSkin,
          payload.clothes,
          payload.others,
        ]);
      } finally {
        if (result && typeof result.close === "function") {
          result.close();
        }
      }
    } catch {
      closeBitmap(msg.bitmap);
      workerScope.postMessage({ type: "result", id: msg.id, masks: null, hasHuman: false });
    }
  }
};
