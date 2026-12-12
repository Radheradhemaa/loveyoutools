import path from "path";
import { AutoModel, AutoProcessor, RawImage, Tensor, env } from "@huggingface/transformers";
import { PNG } from "pngjs";

env.cacheDir = path.resolve(process.cwd(), "models_cache");
env.allowRemoteModels = true;

interface LoadedModel {
  model: Awaited<ReturnType<typeof AutoModel.from_pretrained>>;
  processor?: Awaited<ReturnType<typeof AutoProcessor.from_pretrained>>;
}

let modnetPromise: Promise<LoadedModel> | null = null;
let rmbgPromise: Promise<LoadedModel> | null = null;
let modnetWarmed = false;

export function getModnet(): Promise<LoadedModel> {
  if (!modnetPromise) {
    modnetPromise = (async () => {
      const model = await AutoModel.from_pretrained("Xenova/modnet", {
        dtype: "q8",
      });
      return { model };
    })().catch((err) => {
      modnetPromise = null;
      throw err;
    });
  }
  return modnetPromise;
}

export function getRmbg(): Promise<LoadedModel> {
  if (!rmbgPromise) {
    rmbgPromise = (async () => {
      const processorPromise = AutoProcessor.from_pretrained("briaai/RMBG-1.4");
      let model: Awaited<ReturnType<typeof AutoModel.from_pretrained>>;
      try {
        model = await AutoModel.from_pretrained("briaai/RMBG-1.4", { dtype: "q8" });
      } catch {
        model = await AutoModel.from_pretrained("briaai/RMBG-1.4", { dtype: "fp32" });
      }
      const processor = await processorPromise;
      return { model, processor };
    })().catch((err) => {
      rmbgPromise = null;
      throw err;
    });
  }
  return rmbgPromise;
}

/**
 * Pre-warms lightweight MODNet (q8) at startup / tool open so first cutout runs in ~150-350ms
 * without heavy RMBG-1.4 CPU/memory contention.
 */
export function warmupSegmentationModels(): void {
  if (modnetWarmed) return;
  void getModnet()
    .then(async ({ model }) => {
      if (modnetWarmed) return;
      const dummy = new Tensor("float32", new Float32Array(3 * 256 * 320), [1, 3, 320, 256]);
      await model({ input: dummy }).catch(() => null);
      modnetWarmed = true;
    })
    .catch((err) => {
      console.error("Segmentation warmup warning:", err);
    });
}

function decodePngBase64ToRawImage(base64Png: string): RawImage {
  const clean = base64Png.replace(/^data:image\/\w+;base64,/, "").trim();
  if (!clean) {
    throw new Error("Empty PNG image payload.");
  }
  const buf = Buffer.from(clean, "base64");
  if (buf.length < 8) {
    throw new Error("Invalid PNG image payload.");
  }
  const png = PNG.sync.read(buf);
  if (png.width <= 0 || png.height <= 0 || png.width > 4096 || png.height > 4096) {
    throw new Error("Image dimensions exceed supported bounds.");
  }
  return new RawImage(
    new Uint8ClampedArray(png.data),
    png.width,
    png.height,
    4
  ).rgb();
}

function decodeRawRgbaToRgbRawImage(
  rgbaBuffer: Buffer,
  width: number,
  height: number
): RawImage {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || width > 2048 || height > 2048) {
    throw new Error("Invalid raw image dimensions.");
  }
  const expected = width * height * 4;
  if (rgbaBuffer.length < expected) {
    throw new Error("Incomplete raw RGBA payload.");
  }
  const rgb = new Uint8ClampedArray(width * height * 3);
  for (let i = 0, j = 0, n = width * height; i < n; i++, j += 3) {
    const p = i * 4;
    rgb[j] = rgbaBuffer[p];
    rgb[j + 1] = rgbaBuffer[p + 1];
    rgb[j + 2] = rgbaBuffer[p + 2];
  }
  return new RawImage(rgb, width, height, 3);
}

function encodeMaskTensorToGrayscaleBytes(
  data: Float32Array,
  width: number,
  height: number,
  minMaxNormalize: boolean
): Buffer {
  let minVal = 0;
  let maxVal = 1;
  if (minMaxNormalize) {
    minVal = Infinity;
    maxVal = -Infinity;
    for (let i = 0; i < data.length; i++) {
      const v = data[i];
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }
  }
  const span = Math.max(1e-6, maxVal - minVal);
  const out = Buffer.allocUnsafe(width * height);
  for (let i = 0; i < width * height; i++) {
    const norm = Math.max(0, Math.min(1, (data[i] - minVal) / span));
    out[i] = Math.round(norm * 255);
  }
  return out;
}

function encodeMaskTensorToPng(
  data: Float32Array,
  width: number,
  height: number,
  minMaxNormalize: boolean
): Buffer {
  const gray = encodeMaskTensorToGrayscaleBytes(data, width, height, minMaxNormalize);
  const outPng = new PNG({ width, height, colorType: 6, inputHasAlpha: true });
  const dst = outPng.data;
  for (let i = 0; i < width * height; i++) {
    const byte = gray[i];
    const idx = i * 4;
    dst[idx] = byte;
    dst[idx + 1] = byte;
    dst[idx + 2] = byte;
    dst[idx + 3] = 255;
  }

  return PNG.sync.write(outPng, { deflateLevel: 1, filterType: 0 });
}

async function inferModnetFromRawImage(raw: RawImage): Promise<{
  data: Float32Array;
  width: number;
  height: number;
}> {
  const { model } = await getModnet();

  const maxDim = 352;
  const scale = Math.min(1, maxDim / Math.max(raw.width, raw.height));
  const iw = Math.max(160, Math.round((raw.width * scale) / 32) * 32);
  const ih = Math.max(160, Math.round((raw.height * scale) / 32) * 32);
  const resized = iw === raw.width && ih === raw.height ? raw : await raw.resize(iw, ih);

  const hw = iw * ih;
  const tensorData = new Float32Array(3 * hw);
  const src = resized.data;
  const normScale = 1 / 127.5;
  for (let i = 0; i < hw; i++) {
    const j = i * 3;
    tensorData[i] = src[j] * normScale - 1;
    tensorData[hw + i] = src[j + 1] * normScale - 1;
    tensorData[2 * hw + i] = src[j + 2] * normScale - 1;
  }

  const pixelValues = new Tensor("float32", tensorData, [1, 3, ih, iw]);
  const { output } = await model({ input: pixelValues });
  const [, , outH, outW] = output.dims as number[];
  modnetWarmed = true;
  return { data: output.data as Float32Array, width: outW, height: outH };
}

export async function runModnetMask(imagePngBase64: string): Promise<Buffer> {
  const raw = decodePngBase64ToRawImage(imagePngBase64);
  const { data, width, height } = await inferModnetFromRawImage(raw);
  return encodeMaskTensorToPng(data, width, height, false);
}

export async function runModnetRawMask(
  rgbaBuffer: Buffer,
  width: number,
  height: number
): Promise<{ maskBytes: Buffer; width: number; height: number }> {
  const raw = decodeRawRgbaToRgbRawImage(rgbaBuffer, width, height);
  const res = await inferModnetFromRawImage(raw);
  return {
    maskBytes: encodeMaskTensorToGrayscaleBytes(res.data, res.width, res.height, false),
    width: res.width,
    height: res.height,
  };
}

export async function runRmbgMask(imagePngBase64: string): Promise<Buffer> {
  const raw = decodePngBase64ToRawImage(imagePngBase64);
  const { model, processor } = await getRmbg();
  if (!processor) {
    throw new Error("RMBG-1.4 processor unavailable.");
  }
  const { pixel_values } = await processor(raw);
  const { output } = await model({ input: pixel_values });
  const [, , outH, outW] = output.dims as number[];
  return encodeMaskTensorToPng(output.data as Float32Array, outW, outH, true);
}

export async function runRmbgRawMask(
  rgbaBuffer: Buffer,
  width: number,
  height: number
): Promise<{ maskBytes: Buffer; width: number; height: number }> {
  const raw = decodeRawRgbaToRgbRawImage(rgbaBuffer, width, height);
  const { model, processor } = await getRmbg();
  if (!processor) {
    throw new Error("RMBG-1.4 processor unavailable.");
  }
  const { pixel_values } = await processor(raw);
  const { output } = await model({ input: pixel_values });
  const [, , outH, outW] = output.dims as number[];
  return {
    maskBytes: encodeMaskTensorToGrayscaleBytes(output.data as Float32Array, outW, outH, true),
    width: outW,
    height: outH,
  };
}
