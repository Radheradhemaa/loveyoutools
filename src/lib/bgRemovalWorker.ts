import { AutoModel, Tensor, env } from "@huggingface/transformers";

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

const RMBG_MODEL_ID = "briaai/RMBG-1.4";

export interface TransferableMpMasks {
  width: number;
  height: number;
  bg: ArrayBuffer;
  hair: ArrayBuffer;
  bodySkin: ArrayBuffer;
  faceSkin: ArrayBuffer;
  clothes: ArrayBuffer;
  others: ArrayBuffer;
}

export interface WorkerPreloadMessage {
  type: "preload";
  id: number;
  isMobile: boolean;
  forceWasm?: boolean;
}

export interface WorkerInferRmbgMessage {
  type: "inferRmbg";
  id: number;
  isMobile: boolean;
  rmbgW: number;
  rmbgH: number;
  bitmap?: ImageBitmap;
  rmbgBuffer?: ArrayBuffer;
}

let rmbgModel: any = null;
let rmbgDevice: "webgpu" | "wasm" = "wasm";
let rmbgLoadPromise: Promise<void> | null = null;
let gpuDisabled = false;
let webGpuSupportsF16 = false;
let rmbgWarmed = false;
let rmbgRequires1024 = true;
let reusableRmbgInput: Float32Array | null = null;

let offscreen: OffscreenCanvas | null = null;
let offCtx: OffscreenCanvasRenderingContext2D | null = null;

async function detectHardwareWebGpu(isMobile: boolean): Promise<"webgpu" | "wasm"> {
  if (gpuDisabled) return "wasm";
  try {
    const gpu = (self as any).navigator?.gpu;
    if (!gpu || typeof gpu.requestAdapter !== "function") return "wasm";
    const adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter || (adapter as any).isFallbackAdapter) return "wasm";
    webGpuSupportsF16 = Boolean(adapter.features?.has?.("shader-f16"));
    if (isMobile && !webGpuSupportsF16) return "wasm";
    return "webgpu";
  } catch {
    return "wasm";
  }
}

async function ensureRmbgLoaded(isMobile: boolean, forceWasm = false): Promise<void> {
  if (rmbgModel && (!forceWasm || rmbgDevice === "wasm")) return;
  if (forceWasm && rmbgDevice !== "wasm") {
    rmbgModel = null;
    rmbgLoadPromise = null;
    rmbgWarmed = false;
  }

  if (!rmbgLoadPromise) {
    rmbgLoadPromise = (async () => {
      const targetDevice = forceWasm ? "wasm" : await detectHardwareWebGpu(isMobile);
      const primaryDtype =
        targetDevice === "webgpu" ? (webGpuSupportsF16 ? "fp16" : "fp32") : "q8";
      const sessionOptions = {
        graphOptimizationLevel: "all",
        enableCpuMemArena: true,
        enableMemPattern: true,
      };

      try {
        rmbgModel = await AutoModel.from_pretrained(RMBG_MODEL_ID, {
          device: targetDevice,
          dtype: primaryDtype,
          session_options: sessionOptions as any,
        });
        rmbgDevice = targetDevice;
      } catch (primaryErr) {
        if (targetDevice !== "wasm") {
          console.warn("[Worker RMBG] WebGPU load failed, falling back to WASM q8:", primaryErr);
          gpuDisabled = true;
          try {
            rmbgModel = await AutoModel.from_pretrained(RMBG_MODEL_ID, {
              device: "wasm",
              dtype: "q8",
              session_options: sessionOptions as any,
            });
            rmbgDevice = "wasm";
          } catch (wasmErr) {
            rmbgLoadPromise = null;
            throw wasmErr;
          }
        } else {
          rmbgLoadPromise = null;
          throw primaryErr;
        }
      }
    })();
  }

  return rmbgLoadPromise;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label = "RMBG timeout"): Promise<T> {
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

async function warmupRmbgSession(isMobile: boolean): Promise<void> {
  // Pre-compile WebGPU pipeline shaders only; skip heavy dummy run on CPU WASM
  if (!rmbgModel || rmbgWarmed || rmbgDevice !== "webgpu") return;
  try {
    const plane = 1024 * 1024;
    if (!reusableRmbgInput || reusableRmbgInput.length !== 3 * plane) {
      reusableRmbgInput = new Float32Array(3 * plane);
    }
    const inputName = rmbgModel.sessions?.model?.inputNames?.[0] || "input";
    const dummyTensor = new Tensor("float32", reusableRmbgInput, [1, 3, 1024, 1024]);
    await withTimeout(
      rmbgModel({ [inputName]: dummyTensor }),
      isMobile ? 3500 : 2200,
      "RMBG WebGPU warmup timeout"
    );
    rmbgWarmed = true;
  } catch {
    gpuDisabled = true;
    await ensureRmbgLoaded(isMobile, true).catch(() => undefined);
  }
}

function rgbaToRmbgTensor(rgba: Uint8ClampedArray, width: number, height: number): Tensor {
  const plane = width * height;
  const needed = 3 * plane;
  if (!reusableRmbgInput || reusableRmbgInput.length !== needed) {
    reusableRmbgInput = new Float32Array(needed);
  }
  const data = reusableRmbgInput;
  const plane2 = plane * 2;
  const inv255 = 1 / 255;
  for (let i = 0; i < plane; i++) {
    const p = i * 4;
    data[i] = rgba[p] * inv255 - 0.5;
    data[plane + i] = rgba[p + 1] * inv255 - 0.5;
    data[plane2 + i] = rgba[p + 2] * inv255 - 0.5;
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

function resizeRgbaBilinear(
  src: Uint8ClampedArray,
  sw: number,
  sh: number,
  dw: number,
  dh: number
): Uint8ClampedArray {
  if (sw === dw && sh === dh) return src;
  const dst = new Uint8ClampedArray(dw * dh * 4);
  const scaleX = sw / dw;
  const scaleY = sh / dh;
  const x0Arr = new Int32Array(dw);
  const x1Arr = new Int32Array(dw);
  const fxArr = new Int32Array(dw);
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
      const p00 = r0 + x0Arr[x];
      const p01 = r0 + x1Arr[x];
      const p10 = r1 + x0Arr[x];
      const p11 = r1 + x1Arr[x];
      const dp = dstRow + x * 4;
      dst[dp] = (src[p00] * w00 + src[p01] * w01 + src[p10] * w10 + src[p11] * w11 + 32768) >> 16;
      dst[dp + 1] = (src[p00 + 1] * w00 + src[p01 + 1] * w01 + src[p10 + 1] * w10 + src[p11 + 1] * w11 + 32768) >> 16;
      dst[dp + 2] = (src[p00 + 2] * w00 + src[p01 + 2] * w01 + src[p10 + 2] * w10 + src[p11 + 2] * w11 + 32768) >> 16;
      dst[dp + 3] = (src[p00 + 3] * w00 + src[p01 + 3] * w01 + src[p10 + 3] * w10 + src[p11 + 3] * w11 + 32768) >> 16;
    }
  }
  return dst;
}

async function runRmbgDirect(
  rgba: Uint8ClampedArray,
  mw: number,
  mh: number,
  isMobile: boolean
): Promise<{ width: number; height: number; data: Float32Array }> {
  let targetW = rmbgRequires1024 ? 1024 : mw;
  let targetH = rmbgRequires1024 ? 1024 : mh;
  let targetRgba =
    targetW === mw && targetH === mh ? rgba : resizeRgbaBilinear(rgba, mw, mh, targetW, targetH);

  const runWithTensor = async (buf: Uint8ClampedArray, tw: number, th: number) => {
    const tensorInput = rgbaToRmbgTensor(buf, tw, th);
    const inputName = rmbgModel.sessions?.model?.inputNames?.[0] || "input";
    const output = await rmbgModel({ [inputName]: tensorInput });
    const outKey = rmbgModel.sessions?.model?.outputNames?.[0] || Object.keys(output)[0];
    const tensor = output[outKey];
    const dims = tensor.dims as number[];
    const oh = dims[dims.length - 2];
    const ow = dims[dims.length - 1];
    return { width: ow, height: oh, data: tensor.data as Float32Array };
  };

  const runOnce = async () => {
    try {
      return await runWithTensor(targetRgba, targetW, targetH);
    } catch (shapeErr) {
      if (targetW !== 1024 || targetH !== 1024) {
        rmbgRequires1024 = true;
        targetW = 1024;
        targetH = 1024;
        targetRgba = resizeRgbaBilinear(rgba, mw, mh, 1024, 1024);
        return await runWithTensor(targetRgba, 1024, 1024);
      }
      throw shapeErr;
    }
  };

  const gpuTimeout = isMobile ? 1500 : 2400;
  let res =
    rmbgDevice === "webgpu"
      ? await withTimeout(runOnce(), gpuTimeout, "RMBG WebGPU timeout").catch(async () => {
          gpuDisabled = true;
          await ensureRmbgLoaded(isMobile, true);
          return runOnce();
        })
      : await runOnce();

  if (!validateTensorOutput(res.data) && rmbgDevice === "webgpu") {
    gpuDisabled = true;
    await ensureRmbgLoaded(isMobile, true);
    res = await runOnce();
  }

  const rawData = res.data;
  const out = new Float32Array(rawData.length);
  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < rawData.length; i++) {
    const v = rawData[i];
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  if (Number.isFinite(minV) && Number.isFinite(maxV) && maxV - minV > 0.25 && maxV > 0.35) {
    const useMinMax = maxV < 0.88 || minV > 0.08;
    const invSpan = 1 / (maxV - minV);
    for (let i = 0; i < rawData.length; i++) {
      const v = useMinMax ? (rawData[i] - minV) * invSpan : rawData[i];
      out[i] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
  } else {
    for (let i = 0; i < rawData.length; i++) {
      const v = rawData[i];
      out[i] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
  }

  return { width: res.width, height: res.height, data: out };
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerPreloadMessage | WorkerInferRmbgMessage>) => void) | null;
  postMessage: (message: any, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (
  event: MessageEvent<WorkerPreloadMessage | WorkerInferRmbgMessage>
) => {
  const msg = event.data;

  if (msg.type === "preload") {
    await ensureRmbgLoaded(msg.isMobile, Boolean(msg.forceWasm))
      .then(() => warmupRmbgSession(msg.isMobile))
      .catch(() => undefined);
    workerScope.postMessage({
      type: "preloaded",
      id: msg.id,
      device: rmbgDevice,
      loaded: Boolean(rmbgModel),
    });
    return;
  }

  if (msg.type === "inferRmbg") {
    try {
      const t0 = performance.now();
      await ensureRmbgLoaded(msg.isMobile, false);
      let rgba: Uint8ClampedArray;
      if (msg.rmbgBuffer) {
        if (msg.bitmap) {
          try {
            msg.bitmap.close();
          } catch {
            // ignore
          }
        }
        rgba = new Uint8ClampedArray(msg.rmbgBuffer);
      } else if (msg.bitmap) {
        try {
          rgba = extractRgbaFromBitmap(msg.bitmap, msg.rmbgW, msg.rmbgH);
        } finally {
          try {
            msg.bitmap.close();
          } catch {
            // ignore
          }
        }
      } else {
        throw new Error("Missing RMBG input buffer");
      }

      const res = await runRmbgDirect(rgba, msg.rmbgW, msg.rmbgH, msg.isMobile);
      const inferMs = Math.round(performance.now() - t0);
      const buf = res.data.buffer;
      workerScope.postMessage(
        {
          type: "rmbgResult",
          id: msg.id,
          width: res.width,
          height: res.height,
          buffer: buf,
          device: rmbgDevice,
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
