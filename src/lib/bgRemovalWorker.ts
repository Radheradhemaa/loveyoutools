import { AutoModel, Tensor, env } from "@huggingface/transformers";
import {
  processMattePipeline,
  type HumanSemanticMasks,
  type RawMatteResult,
} from "./bgRemovalPipeline";

env.allowLocalModels = false;
env.allowRemoteModels = true;
env.useBrowserCache = true;

if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.proxy = false;
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.simd = true;
}

const RMBG_MODEL_ID = "briaai/RMBG-1.4";

let rmbgModel: any = null;
let rmbgDevice: "webgpu" | "wasm" = "wasm";
let rmbgLoadPromise: Promise<void> | null = null;
let gpuDisabled = false;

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
  rmbgBuffer: ArrayBuffer;
}

export interface WorkerRefineMessage {
  type: "refine";
  id: number;
  w: number;
  h: number;
  workW: number;
  workH: number;
  workBuffer: ArrayBuffer | null;
  fullBuffer: ArrayBuffer;
  rmbgRes: { width: number; height: number; buffer: ArrayBuffer } | null;
  modnetRes: { width: number; height: number; buffer: ArrayBuffer } | null;
  mpMasks: {
    width: number;
    height: number;
    bg: ArrayBuffer;
    hair: ArrayBuffer;
    bodySkin: ArrayBuffer;
    faceSkin: ArrayBuffer;
    clothes: ArrayBuffer;
    others: ArrayBuffer;
  } | null;
  objectStrictness: number;
  isolateMainSubject: boolean;
  removeBackgroundNoise: boolean;
  decontaminateHalos: boolean;
}

async function detectHardwareWebGpu(): Promise<"webgpu" | "wasm"> {
  if (gpuDisabled) return "wasm";
  try {
    const gpu = (self as any).navigator?.gpu;
    if (!gpu || typeof gpu.requestAdapter !== "function") return "wasm";
    const adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter || (adapter as any).isFallbackAdapter) return "wasm";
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
  }

  if (!rmbgLoadPromise) {
    rmbgLoadPromise = (async () => {
      const targetDevice = forceWasm ? "wasm" : await detectHardwareWebGpu();
      // Never pull 176MB fp32 when fp16 (88MB) or q8 (44MB) works cleanly
      const primaryDtype = targetDevice === "webgpu" ? "fp16" : isMobile ? "q8" : "fp16";
      try {
        rmbgModel = await AutoModel.from_pretrained(RMBG_MODEL_ID, {
          device: targetDevice,
          dtype: primaryDtype,
        });
        rmbgDevice = targetDevice;
      } catch (primaryErr) {
        if (targetDevice !== "wasm") {
          console.warn("[Worker RMBG] WebGPU load failed, falling back to WASM:", primaryErr);
          gpuDisabled = true;
          try {
            rmbgModel = await AutoModel.from_pretrained(RMBG_MODEL_ID, {
              device: "wasm",
              dtype: isMobile ? "q8" : "fp16",
            });
            rmbgDevice = "wasm";
          } catch {
            rmbgModel = await AutoModel.from_pretrained(RMBG_MODEL_ID, {
              device: "wasm",
              dtype: "q8",
            });
            rmbgDevice = "wasm";
          }
        } else if (primaryDtype !== "q8") {
          rmbgModel = await AutoModel.from_pretrained(RMBG_MODEL_ID, {
            device: "wasm",
            dtype: "q8",
          });
          rmbgDevice = "wasm";
        } else {
          rmbgLoadPromise = null;
          throw primaryErr;
        }
      }
    })();
  }

  return rmbgLoadPromise;
}

function rgbaToRmbgTensor(rgba: Uint8ClampedArray, width: number, height: number): Tensor {
  const plane = width * height;
  const data = new Float32Array(3 * plane);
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
  let maxVal = 0;
  for (let i = 0; i < data.length; i += 16) {
    const v = data[i];
    if (Number.isNaN(v)) return false;
    if (v > maxVal) maxVal = v;
  }
  return maxVal >= 0.01;
}

async function runRmbgDirect(
  rgba: Uint8ClampedArray,
  mw: number,
  mh: number,
  isMobile: boolean
): Promise<RawMatteResult> {
  const tensorInput = rgbaToRmbgTensor(rgba, mw, mh);

  const runOnce = async () => {
    const inputName = rmbgModel.sessions?.model?.inputNames?.[0] || "input";
    const output = await rmbgModel({ [inputName]: tensorInput });
    const outKey = rmbgModel.sessions?.model?.outputNames?.[0] || Object.keys(output)[0];
    const tensor = output[outKey];
    const dims = tensor.dims as number[];
    const oh = dims[dims.length - 2];
    const ow = dims[dims.length - 1];
    return { width: ow, height: oh, data: tensor.data as Float32Array };
  };

  let res = await runOnce();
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
  onmessage: (
    (event: MessageEvent<WorkerPreloadMessage | WorkerInferRmbgMessage | WorkerRefineMessage>) => void
  ) | null;
  postMessage: (message: any, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (
  event: MessageEvent<WorkerPreloadMessage | WorkerInferRmbgMessage | WorkerRefineMessage>
) => {
  const msg = event.data;

  if (msg.type === "preload") {
    await ensureRmbgLoaded(msg.isMobile, Boolean(msg.forceWasm)).catch(() => undefined);
    workerScope.postMessage({ type: "preloaded", id: msg.id });
    return;
  }

  if (msg.type === "inferRmbg") {
    try {
      await ensureRmbgLoaded(msg.isMobile, false);
      const rgba = new Uint8ClampedArray(msg.rmbgBuffer);
      const res = await runRmbgDirect(rgba, msg.rmbgW, msg.rmbgH, msg.isMobile);
      const buf = res.data.buffer;
      workerScope.postMessage(
        { type: "rmbgResult", id: msg.id, width: res.width, height: res.height, buffer: buf },
        [buf]
      );
    } catch (err: any) {
      workerScope.postMessage({
        type: "error",
        id: msg.id,
        error: err?.message || String(err),
      });
    }
    return;
  }

  if (msg.type === "refine") {
    try {
      const fullPixels = new Uint8ClampedArray(msg.fullBuffer);
      const workPixels = msg.workBuffer ? new Uint8ClampedArray(msg.workBuffer) : fullPixels;

      const rmbgRes: RawMatteResult | null = msg.rmbgRes
        ? {
            width: msg.rmbgRes.width,
            height: msg.rmbgRes.height,
            data: new Float32Array(msg.rmbgRes.buffer),
          }
        : null;

      const modnetRes: RawMatteResult | null = msg.modnetRes
        ? {
            width: msg.modnetRes.width,
            height: msg.modnetRes.height,
            data: new Float32Array(msg.modnetRes.buffer),
          }
        : null;

      const mpRes: HumanSemanticMasks | null = msg.mpMasks
        ? {
            width: msg.mpMasks.width,
            height: msg.mpMasks.height,
            bg: new Float32Array(msg.mpMasks.bg),
            hair: new Float32Array(msg.mpMasks.hair),
            bodySkin: new Float32Array(msg.mpMasks.bodySkin),
            faceSkin: new Float32Array(msg.mpMasks.faceSkin),
            clothes: new Float32Array(msg.mpMasks.clothes),
            others: new Float32Array(msg.mpMasks.others),
          }
        : null;

      processMattePipeline({
        w: msg.w,
        h: msg.h,
        workW: msg.workW,
        workH: msg.workH,
        workPixels,
        fullPixels,
        rmbgRes,
        modnetRes,
        mpRes,
        objectStrictness: msg.objectStrictness,
        isolateMainSubject: msg.isolateMainSubject,
        removeBackgroundNoise: msg.removeBackgroundNoise,
        decontaminateHalos: msg.decontaminateHalos,
      });

      const outBuf = fullPixels.buffer;
      workerScope.postMessage({ type: "result", id: msg.id, fullBuffer: outBuf }, [outBuf]);
    } catch (err: any) {
      workerScope.postMessage({
        type: "error",
        id: msg.id,
        error: err?.message || String(err),
      });
    }
  }
};
