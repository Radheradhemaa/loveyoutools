import { AutoModel, Tensor, env } from "@huggingface/transformers";
import type { RawMatteResult } from "./bgRemovalPipeline";

env.allowLocalModels = false;
env.allowRemoteModels = true;
env.useBrowserCache = true;

if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.proxy = false;
  const canThread = typeof self !== "undefined" && Boolean((self as any).crossOriginIsolated);
  const hwThreads = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4;
  env.backends.onnx.wasm.numThreads = canThread ? Math.min(4, hwThreads) : 1;
  env.backends.onnx.wasm.simd = true;
}

const MODNET_MODEL_ID = "Xenova/modnet";

let modnetModel: any = null;
let modnetDevice: "webgpu" | "wasm" = "wasm";
let modnetDtype: "fp16" | "fp32" = "fp32";
let modnetLoadPromise: Promise<void> | null = null;
let gpuDisabled = false;
let webGpuSupportsF16 = false;
let modnetWarmed = false;
let reusableModnetInput: Float32Array | null = null;

export type ModnetWorkerRequest =
  | { type: "preload"; id: number; forceWasm?: boolean; isMobile?: boolean }
  | {
      type: "infer";
      id: number;
      bitmap?: ImageBitmap;
      rgbaBuffer?: ArrayBuffer;
      w: number;
      h: number;
      isMobile?: boolean;
    };

async function detectHardwareWebGpu(isMobile = false): Promise<"webgpu" | "wasm"> {
  if (gpuDisabled || isMobile) return "wasm";
  try {
    const gpu = (self as any).navigator?.gpu;
    if (!gpu || typeof gpu.requestAdapter !== "function") return "wasm";
    const adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter || (adapter as any).isFallbackAdapter) return "wasm";
    webGpuSupportsF16 = Boolean(adapter.features?.has?.("shader-f16"));
    return "webgpu";
  } catch {
    return "wasm";
  }
}

async function ensureModnetLoaded(
  forceWasm = false,
  isMobile = false,
  forceFp32 = false
): Promise<void> {
  if (
    modnetModel &&
    (!forceWasm || modnetDevice === "wasm") &&
    (!forceFp32 || modnetDtype === "fp32")
  ) {
    return;
  }
  if ((forceWasm && modnetDevice !== "wasm") || (forceFp32 && modnetDtype !== "fp32")) {
    modnetModel = null;
    modnetLoadPromise = null;
    modnetWarmed = false;
  }

  if (!modnetLoadPromise) {
    modnetLoadPromise = (async () => {
      const targetDevice = forceWasm ? "wasm" : await detectHardwareWebGpu(isMobile);
      // Use fp32 on all CPU WASM sessions (matches Xenova/modnet config.json & server accuracy);
      // fp16 is only used on WebGPU hardware that explicitly reports shader-f16 support.
      const primaryDtype: "fp16" | "fp32" = forceFp32
        ? "fp32"
        : targetDevice === "webgpu"
          ? webGpuSupportsF16
            ? "fp16"
            : "fp32"
          : "fp32";
      const sessionOptions = {
        graphOptimizationLevel: "all",
        enableCpuMemArena: true,
        enableMemPattern: true,
      };
      try {
        modnetModel = await AutoModel.from_pretrained(MODNET_MODEL_ID, {
          device: targetDevice,
          dtype: primaryDtype,
          session_options: sessionOptions as any,
        });
        modnetDevice = targetDevice;
        modnetDtype = primaryDtype;
      } catch {
        if (targetDevice !== "wasm") {
          gpuDisabled = true;
        }
        try {
          modnetModel = await AutoModel.from_pretrained(MODNET_MODEL_ID, {
            device: "wasm",
            dtype: "fp32",
            session_options: sessionOptions as any,
          });
          modnetDevice = "wasm";
          modnetDtype = "fp32";
        } catch {
          try {
            modnetModel = await AutoModel.from_pretrained(MODNET_MODEL_ID, {
              device: "wasm",
              dtype: "fp16",
              session_options: sessionOptions as any,
            });
            modnetDevice = "wasm";
            modnetDtype = "fp16";
          } catch (finalErr) {
            modnetLoadPromise = null;
            throw finalErr;
          }
        }
      }
    })();
  }

  return modnetLoadPromise;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label = "timeout"): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

async function warmupModnetSession(isMobile = false): Promise<void> {
  if (!modnetModel || modnetWarmed) return;
  // Warm standard 3:4 portrait tensor shape so ONNX graph planner is compiled before user uploads
  const warmW = isMobile ? 288 : 320;
  const warmH = isMobile ? 384 : 416;
  try {
    const plane = warmW * warmH;
    if (!reusableModnetInput || reusableModnetInput.length < 3 * plane) {
      reusableModnetInput = new Float32Array(3 * plane);
    }
    const inputName = modnetModel.sessions?.model?.inputNames?.[0] || "input";
    const dummyTensor = new Tensor(
      "float32",
      reusableModnetInput.subarray(0, 3 * plane),
      [1, 3, warmH, warmW]
    );
    const warmTimeout = modnetDevice === "webgpu" ? 2600 : 12000;
    await withTimeout(modnetModel({ [inputName]: dummyTensor }), warmTimeout, "MODNet warmup timeout");
    modnetWarmed = true;
  } catch {
    if (modnetDevice === "webgpu") {
      gpuDisabled = true;
      await ensureModnetLoaded(true, isMobile).catch(() => undefined);
    }
  }
}

function rgbaToPlanarTensor(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): Tensor {
  const plane = width * height;
  const needed = 3 * plane;
  if (!reusableModnetInput || reusableModnetInput.length !== needed) {
    reusableModnetInput = new Float32Array(needed);
  }
  const data = reusableModnetInput;
  const plane2 = plane * 2;
  const scale = 1 / 127.5;
  for (let i = 0; i < plane; i++) {
    const p = i * 4;
    data[i] = rgba[p] * scale - 1.0;
    data[plane + i] = rgba[p + 1] * scale - 1.0;
    data[plane2 + i] = rgba[p + 2] * scale - 1.0;
  }
  return new Tensor("float32", data, [1, 3, height, width]);
}

function validateTensorOutput(data: Float32Array): boolean {
  let minVal = Infinity;
  let maxVal = -Infinity;
  for (let i = 0; i < data.length; i += 16) {
    const v = data[i];
    if (!Number.isFinite(v)) return false;
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  return maxVal >= 0.08 && maxVal - minVal >= 0.08;
}

async function runModnet(
  rgba: Uint8ClampedArray,
  mw: number,
  mh: number,
  isMobile = false
): Promise<RawMatteResult> {
  const runOnce = async () => {
    const tensorInput = rgbaToPlanarTensor(rgba, mw, mh);
    const inputName = modnetModel.sessions?.model?.inputNames?.[0] || "input";
    const output = await modnetModel({ [inputName]: tensorInput });
    const outKey = modnetModel.sessions?.model?.outputNames?.[0] || Object.keys(output)[0];
    const tensor = output[outKey];
    const dims = tensor.dims as number[];
    const oh = dims[dims.length - 2];
    const ow = dims[dims.length - 1];
    return { width: ow, height: oh, data: new Float32Array(tensor.data as Float32Array) };
  };

  const gpuTimeout = isMobile ? 1600 : 2600;
  let res =
    modnetDevice === "webgpu"
      ? await withTimeout(runOnce(), gpuTimeout, "MODNet WebGPU timeout").catch(async () => {
          gpuDisabled = true;
          await ensureModnetLoaded(true, isMobile, true);
          return runOnce();
        })
      : await runOnce();

  if (!validateTensorOutput(res.data)) {
    if (modnetDevice === "webgpu") {
      gpuDisabled = true;
      await ensureModnetLoaded(true, isMobile, true);
      res = await runOnce();
    } else if (modnetDtype !== "fp32") {
      await ensureModnetLoaded(true, isMobile, true);
      res = await runOnce();
    }
  }

  return res;
}

let offscreen: OffscreenCanvas | null = null;
let offCtx: OffscreenCanvasRenderingContext2D | null = null;

function extractRgbaFromBitmap(bitmap: ImageBitmap, w: number, h: number): Uint8ClampedArray {
  if (!offscreen) {
    offscreen = new OffscreenCanvas(w, h);
    offCtx = offscreen.getContext("2d", { willReadFrequently: true });
  } else if (offscreen.width !== w || offscreen.height !== h) {
    offscreen.width = w;
    offscreen.height = h;
  }
  if (!offCtx) throw new Error("OffscreenCanvas 2D unavailable");
  offCtx.clearRect(0, 0, w, h);
  offCtx.imageSmoothingEnabled = true;
  offCtx.imageSmoothingQuality = "high";
  offCtx.drawImage(bitmap, 0, 0, w, h);
  return offCtx.getImageData(0, 0, w, h).data;
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<ModnetWorkerRequest>) => void) | null;
  postMessage: (message: any, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event: MessageEvent<ModnetWorkerRequest>) => {
  const msg = event.data;

  if (msg.type === "preload") {
    await ensureModnetLoaded(Boolean(msg.forceWasm), Boolean(msg.isMobile))
      .then(() => warmupModnetSession(Boolean(msg.isMobile)))
      .catch(() => undefined);
    workerScope.postMessage({
      type: "preloaded",
      id: msg.id,
      device: modnetDevice,
      loaded: Boolean(modnetModel),
    });
    return;
  }

  if (msg.type === "infer") {
    try {
      const t0 = performance.now();
      await ensureModnetLoaded(false, Boolean(msg.isMobile));
      let rgba: Uint8ClampedArray;
      if (msg.rgbaBuffer) {
        if (msg.bitmap) {
          try {
            msg.bitmap.close();
          } catch {
            // ignore
          }
        }
        rgba = new Uint8ClampedArray(msg.rgbaBuffer);
      } else if (msg.bitmap) {
        try {
          rgba = extractRgbaFromBitmap(msg.bitmap, msg.w, msg.h);
        } finally {
          try {
            msg.bitmap.close();
          } catch {
            // ignore
          }
        }
      } else {
        throw new Error("Missing MODNet input");
      }

      const res = await runModnet(rgba, msg.w, msg.h, Boolean(msg.isMobile));
      const inferMs = Math.round(performance.now() - t0);
      const buf = res.data.buffer;
      workerScope.postMessage(
        {
          type: "result",
          id: msg.id,
          width: res.width,
          height: res.height,
          buffer: buf,
          device: modnetDevice,
          inferMs,
        },
        [buf]
      );
    } catch (err: any) {
      if (msg.bitmap) {
        try {
          msg.bitmap.close();
        } catch {
          // ignore
        }
      }
      workerScope.postMessage({
        type: "error",
        id: msg.id,
        error: err?.message || String(err),
      });
    }
  }
};
