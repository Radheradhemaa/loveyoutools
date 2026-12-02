import { AutoModel, Tensor, env } from "@huggingface/transformers";

env.allowLocalModels = false;
env.allowRemoteModels = true;
env.useBrowserCache = true;

if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.proxy = false;
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.simd = true;
}

const MODNET_MODEL_ID = "Xenova/modnet";

let modnetModel: any = null;
let modnetDevice: "webgpu" | "wasm" = "wasm";
let modnetLoadPromise: Promise<void> | null = null;
let gpuDisabled = false;

export interface ModnetPreloadMessage {
  type: "preload";
  id: number;
  forceWasm?: boolean;
}

export interface ModnetInferMessage {
  type: "infer";
  id: number;
  modW: number;
  modH: number;
  modnetBuffer: ArrayBuffer;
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

async function ensureModnetLoaded(forceWasm = false): Promise<void> {
  if (modnetModel && (!forceWasm || modnetDevice === "wasm")) return;
  if (forceWasm && modnetDevice !== "wasm") {
    modnetModel = null;
    modnetLoadPromise = null;
  }

  if (!modnetLoadPromise) {
    modnetLoadPromise = (async () => {
      const targetDevice = forceWasm ? "wasm" : await detectHardwareWebGpu();
      try {
        // fp16 is 12.9MB (2x smaller download than fp32) with float32 output
        modnetModel = await AutoModel.from_pretrained(MODNET_MODEL_ID, {
          device: targetDevice,
          dtype: "fp16",
        });
        modnetDevice = targetDevice;
      } catch {
        if (targetDevice !== "wasm") {
          gpuDisabled = true;
        }
        try {
          modnetModel = await AutoModel.from_pretrained(MODNET_MODEL_ID, {
            device: "wasm",
            dtype: "fp16",
          });
          modnetDevice = "wasm";
        } catch {
          try {
            modnetModel = await AutoModel.from_pretrained(MODNET_MODEL_ID, {
              device: "wasm",
              dtype: "fp32",
            });
            modnetDevice = "wasm";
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

function validateTensorOutput(data: Float32Array): boolean {
  let maxVal = 0;
  for (let i = 0; i < data.length; i += 16) {
    const v = data[i];
    if (Number.isNaN(v)) return false;
    if (v > maxVal) maxVal = v;
  }
  return maxVal >= 0.01;
}

function rgbaToModnetTensor(rgba: Uint8ClampedArray, width: number, height: number): Tensor {
  const plane = width * height;
  const data = new Float32Array(3 * plane);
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

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<ModnetPreloadMessage | ModnetInferMessage>) => void) | null;
  postMessage: (message: any, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event: MessageEvent<ModnetPreloadMessage | ModnetInferMessage>) => {
  const msg = event.data;

  if (msg.type === "preload") {
    await ensureModnetLoaded(Boolean(msg.forceWasm)).catch(() => undefined);
    workerScope.postMessage({ type: "preloaded", id: msg.id });
    return;
  }

  if (msg.type === "infer") {
    try {
      await ensureModnetLoaded(false);
      const rgba = new Uint8ClampedArray(msg.modnetBuffer);
      const tensorInput = rgbaToModnetTensor(rgba, msg.modW, msg.modH);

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

      let res = await runOnce();
      if (!validateTensorOutput(res.data) && modnetDevice === "webgpu") {
        gpuDisabled = true;
        await ensureModnetLoaded(true);
        res = await runOnce();
      }

      const buf = res.data.buffer;
      workerScope.postMessage(
        { type: "result", id: msg.id, width: res.width, height: res.height, buffer: buf },
        [buf]
      );
    } catch (err: any) {
      workerScope.postMessage({
        type: "error",
        id: msg.id,
        error: err?.message || String(err),
      });
    }
  }
};
