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
let modnetLoadPromise: Promise<void> | null = null;
let gpuDisabled = false;
let webGpuSupportsF16 = false;
let modnetWarmed = false;
let reusableModnetInput: Float32Array | null = null;

export type ModnetWorkerRequest =
  | { type: "preload"; id: number; forceWasm?: boolean }
  | {
      type: "infer";
      id: number;
      bitmap?: ImageBitmap;
      rgbaBuffer?: ArrayBuffer;
      w: number;
      h: number;
    };

async function detectHardwareWebGpu(): Promise<"webgpu" | "wasm"> {
  if (gpuDisabled) return "wasm";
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

async function ensureModnetLoaded(forceWasm = false): Promise<void> {
  if (modnetModel && (!forceWasm || modnetDevice === "wasm")) return;
  if (forceWasm && modnetDevice !== "wasm") {
    modnetModel = null;
    modnetLoadPromise = null;
    modnetWarmed = false;
  }

  if (!modnetLoadPromise) {
    modnetLoadPromise = (async () => {
      const targetDevice = forceWasm ? "wasm" : await detectHardwareWebGpu();
      const targetDtype = targetDevice === "webgpu" && webGpuSupportsF16 ? "fp16" : "fp32";
      const sessionOptions = {
        graphOptimizationLevel: "all",
        enableCpuMemArena: true,
        enableMemPattern: true,
      };
      try {
        modnetModel = await AutoModel.from_pretrained(MODNET_MODEL_ID, {
          device: targetDevice,
          dtype: targetDtype,
          session_options: sessionOptions as any,
        });
        modnetDevice = targetDevice;
      } catch (err) {
        if (targetDevice !== "wasm") {
          gpuDisabled = true;
          modnetModel = await AutoModel.from_pretrained(MODNET_MODEL_ID, {
            device: "wasm",
            dtype: "fp32",
            session_options: sessionOptions as any,
          });
          modnetDevice = "wasm";
        } else {
          modnetLoadPromise = null;
          throw err;
        }
      }
    })();
  }

  return modnetLoadPromise;
}

async function warmupModnetSession(): Promise<void> {
  if (!modnetModel || modnetWarmed) return;
  try {
    const plane = 512 * 512;
    if (!reusableModnetInput || reusableModnetInput.length < 3 * plane) {
      reusableModnetInput = new Float32Array(3 * plane);
    }
    const inputName = modnetModel.sessions?.model?.inputNames?.[0] || "input";
    const dummyTensor = new Tensor(
      "float32",
      reusableModnetInput.subarray(0, 3 * plane),
      [1, 3, 512, 512]
    );
    await modnetModel({ [inputName]: dummyTensor });
    modnetWarmed = true;
  } catch {
    // Ignore warmup errors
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
  let maxVal = 0;
  for (let i = 0; i < data.length; i += 16) {
    const v = data[i];
    if (Number.isNaN(v)) return false;
    if (v > maxVal) maxVal = v;
  }
  return maxVal >= 0.01;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("MODNet WebGPU timeout")), ms);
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

async function runModnet(
  rgba: Uint8ClampedArray,
  mw: number,
  mh: number
): Promise<RawMatteResult> {
  const tensorInput = rgbaToPlanarTensor(rgba, mw, mh);

  const runOnce = async () => {
    const inputName = modnetModel.sessions?.model?.inputNames?.[0] || "input";
    const output = await modnetModel({ [inputName]: tensorInput });
    const outKey = modnetModel.sessions?.model?.outputNames?.[0] || Object.keys(output)[0];
    const tensor = output[outKey];
    const dims = tensor.dims as number[];
    const oh = dims[dims.length - 2];
    const ow = dims[dims.length - 1];
    return { width: ow, height: oh, data: new Float32Array(tensor.data as Float32Array) };
  };

  let res =
    modnetDevice === "webgpu"
      ? await withTimeout(runOnce(), 6000).catch(async () => {
          gpuDisabled = true;
          await ensureModnetLoaded(true);
          return runOnce();
        })
      : await runOnce();

  if (!validateTensorOutput(res.data) && modnetDevice === "webgpu") {
    gpuDisabled = true;
    await ensureModnetLoaded(true);
    res = await runOnce();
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
    await ensureModnetLoaded(Boolean(msg.forceWasm))
      .then(() => warmupModnetSession())
      .catch(() => undefined);
    workerScope.postMessage({ type: "preloaded", id: msg.id });
    return;
  }

  if (msg.type === "infer") {
    try {
      await ensureModnetLoaded();
      let rgba: Uint8ClampedArray;
      if (msg.bitmap) {
        try {
          rgba = extractRgbaFromBitmap(msg.bitmap, msg.w, msg.h);
        } finally {
          msg.bitmap.close();
        }
      } else if (msg.rgbaBuffer) {
        rgba = new Uint8ClampedArray(msg.rgbaBuffer);
      } else {
        throw new Error("Missing MODNet input");
      }

      const res = await runModnet(rgba, msg.w, msg.h);
      const buf = res.data.buffer;
      workerScope.postMessage(
        { type: "result", id: msg.id, width: res.width, height: res.height, buffer: buf },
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
