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
      const [model, processor] = await Promise.all([
        AutoModel.from_pretrained("briaai/RMBG-1.4", { dtype: "fp32" }),
        AutoProcessor.from_pretrained("briaai/RMBG-1.4"),
      ]);
      return { model, processor };
    })().catch((err) => {
      rmbgPromise = null;
      throw err;
    });
  }
  return rmbgPromise;
}

/**
 * Pre-warms MODNet first (~300ms + 1 tiny inference pass) then RMBG-1.4 so the
 * first user photo cuts out under 1 second without cold-load latency.
 */
export function warmupSegmentationModels(): void {
  void getModnet()
    .then(async ({ model }) => {
      const dummy = new Tensor("float32", new Float32Array(3 * 160 * 160), [1, 3, 160, 160]);
      await model({ input: dummy }).catch(() => null);
      return getRmbg();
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

function encodeMaskTensorToPng(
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

  const outPng = new PNG({ width, height });
  const dst = outPng.data;
  for (let i = 0; i < width * height; i++) {
    const norm = Math.max(0, Math.min(1, (data[i] - minVal) / span));
    const byte = Math.round(norm * 255);
    const idx = i * 4;
    dst[idx] = byte;
    dst[idx + 1] = byte;
    dst[idx + 2] = byte;
    dst[idx + 3] = 255;
  }

  return PNG.sync.write(outPng);
}

export async function runModnetMask(imagePngBase64: string): Promise<Buffer> {
  const raw = decodePngBase64ToRawImage(imagePngBase64);
  const { model } = await getModnet();

  const maxDim = 384;
  const scale = Math.min(1, maxDim / Math.max(raw.width, raw.height));
  const iw = Math.max(160, Math.round((raw.width * scale) / 32) * 32);
  const ih = Math.max(160, Math.round((raw.height * scale) / 32) * 32);
  const resized = await raw.resize(iw, ih);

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
  return encodeMaskTensorToPng(output.data as Float32Array, outW, outH, false);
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
