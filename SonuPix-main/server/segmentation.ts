import fs from "fs";
import os from "os";
import path from "path";
import { AutoModel, AutoProcessor, RawImage, Tensor, env } from "@huggingface/transformers";
import { PNG } from "pngjs";

function resolveWritableCacheDir(): string {
  const localCache = path.resolve(process.cwd(), "models_cache");
  try {
    fs.mkdirSync(localCache, { recursive: true });
    fs.accessSync(localCache, fs.constants.W_OK);
    return localCache;
  } catch {
    if (fs.existsSync(localCache)) {
      // Existing pre-bundled read-only models_cache can still be read directly
      return localCache;
    }
    const tmpCache = path.join(os.tmpdir(), "models_cache");
    try {
      fs.mkdirSync(tmpCache, { recursive: true });
    } catch {
      // ignore
    }
    return tmpCache;
  }
}

env.cacheDir = resolveWritableCacheDir();
env.allowRemoteModels = true;

interface LoadedModel {
  model: Awaited<ReturnType<typeof AutoModel.from_pretrained>>;
  processor?: Awaited<ReturnType<typeof AutoProcessor.from_pretrained>>;
}

let modnetPromise: Promise<LoadedModel> | null = null;
let rmbgPromise: Promise<LoadedModel> | null = null;
let modnetWarmed = false;
let rmbgWarmed = false;
let activeModnetCount = 0;
let activeRmbgCount = 0;
let rmbgIdleTimer: ReturnType<typeof setTimeout> | null = null;
let reusableRmbgTensorBuf: Float32Array | null = null;
let reusableModnetTensorBuf: Float32Array | null = null;

const RMBG_DIM = 1024;
const MODNET_MAX_DIM = 384;
const ORT_INTRA_THREADS = Math.min(4, Math.max(1, os.cpus().length || 2));

function buildSessionOptions(): Record<string, unknown> {
  return {
    graphOptimizationLevel: "all",
    enableCpuMemArena: true,
    enableMemPattern: true,
    intraOpNumThreads: ORT_INTRA_THREADS,
    executionMode: "sequential",
  };
}

export function getModnet(): Promise<LoadedModel> {
  if (!modnetPromise) {
    modnetPromise = (async () => {
      const sessionOptions = buildSessionOptions();
      let model: Awaited<ReturnType<typeof AutoModel.from_pretrained>>;
      try {
        // config.json specifies fp32: int8 q8 drops subject coverage dramatically on portraits/objects
        model = await AutoModel.from_pretrained("Xenova/modnet", {
          dtype: "fp32",
          session_options: sessionOptions,
        });
      } catch {
        model = await AutoModel.from_pretrained("Xenova/modnet", {
          dtype: "q8",
          session_options: sessionOptions,
        });
      }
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
      let model: Awaited<ReturnType<typeof AutoModel.from_pretrained>>;
      const sessionOptions = buildSessionOptions();
      try {
        model = await AutoModel.from_pretrained("briaai/RMBG-1.4", {
          dtype: "q8",
          session_options: sessionOptions,
        });
      } catch {
        model = await AutoModel.from_pretrained("briaai/RMBG-1.4", {
          dtype: "fp32",
          session_options: sessionOptions,
        });
      }
      return { model };
    })().catch((err) => {
      rmbgPromise = null;
      throw err;
    });
  }
  return rmbgPromise;
}

function scheduleIdleRmbgWarmup(): void {
  if (rmbgWarmed || rmbgIdleTimer) return;
  rmbgIdleTimer = setTimeout(() => {
    rmbgIdleTimer = null;
    if (rmbgWarmed || activeModnetCount > 0 || activeRmbgCount > 0) {
      if (!rmbgWarmed) scheduleIdleRmbgWarmup();
      return;
    }
    void getRmbg()
      .then(() => {
        rmbgWarmed = true;
      })
      .catch((err) => {
        console.warn("RMBG-1.4 idle preload warning:", err);
      });
  }, 1200);
  if (typeof rmbgIdleTimer.unref === "function") {
    rmbgIdleTimer.unref();
  }
}

/**
 * Pre-warms MODNet (fp32, 320x384) immediately so Stage 1 runs in ~260ms with crisp hair/edge detail,
 * then preloads RMBG-1.4 (q8) while idle so Stage 2 3-model refinement starts with zero load delay.
 */
export function warmupSegmentationModels(): void {
  if (modnetWarmed) {
    scheduleIdleRmbgWarmup();
    return;
  }
  void getModnet()
    .then(async ({ model }) => {
      if (modnetWarmed) return;
      const dummy = new Tensor("float32", new Float32Array(3 * 320 * 384), [1, 3, 384, 320]);
      await model({ input: dummy }).catch(() => null);
      modnetWarmed = true;
      scheduleIdleRmbgWarmup();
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
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    width > 2048 ||
    height > 2048
  ) {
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

function buildRmbgTensorDirect(
  srcRgbOrRgba: ArrayLike<number>,
  sw: number,
  sh: number,
  channels: 3 | 4
): Tensor {
  const hw = RMBG_DIM * RMBG_DIM;
  const needed = 3 * hw;
  let out: Float32Array;
  if (activeRmbgCount <= 1) {
    if (!reusableRmbgTensorBuf || reusableRmbgTensorBuf.length !== needed) {
      reusableRmbgTensorBuf = new Float32Array(needed);
    }
    out = reusableRmbgTensorBuf;
  } else {
    out = new Float32Array(needed);
  }
  const hw2 = hw * 2;
  const inv255 = 1 / 255;

  if (sw === RMBG_DIM && sh === RMBG_DIM) {
    for (let i = 0; i < hw; i++) {
      const p = i * channels;
      out[i] = srcRgbOrRgba[p] * inv255 - 0.5;
      out[hw + i] = srcRgbOrRgba[p + 1] * inv255 - 0.5;
      out[hw2 + i] = srcRgbOrRgba[p + 2] * inv255 - 0.5;
    }
    return new Tensor("float32", out, [1, 3, RMBG_DIM, RMBG_DIM]);
  }

  // Fast bilinear resample directly into CHW float tensor (skips AutoProcessor & extra copies)
  const scaleX = sw / RMBG_DIM;
  const scaleY = sh / RMBG_DIM;
  const x0Arr = new Int32Array(RMBG_DIM);
  const x1Arr = new Int32Array(RMBG_DIM);
  const fxArr = new Float32Array(RMBG_DIM);
  for (let x = 0; x < RMBG_DIM; x++) {
    const sx = Math.max(0, Math.min(sw - 1.0001, (x + 0.5) * scaleX - 0.5));
    const ix = sx | 0;
    x0Arr[x] = ix * channels;
    x1Arr[x] = (ix + 1 < sw ? ix + 1 : ix) * channels;
    fxArr[x] = sx - ix;
  }

  const rowStride = sw * channels;
  for (let y = 0; y < RMBG_DIM; y++) {
    const sy = Math.max(0, Math.min(sh - 1.0001, (y + 0.5) * scaleY - 0.5));
    const iy = sy | 0;
    const fy = sy - iy;
    const fy1 = 1 - fy;
    const r0 = iy * rowStride;
    const r1 = (iy + 1 < sh ? iy + 1 : iy) * rowStride;
    const dstRow = y * RMBG_DIM;

    for (let x = 0; x < RMBG_DIM; x++) {
      const fx = fxArr[x];
      const fx1 = 1 - fx;
      const w00 = fx1 * fy1 * inv255;
      const w01 = fx * fy1 * inv255;
      const w10 = fx1 * fy * inv255;
      const w11 = fx * fy * inv255;
      const x0 = x0Arr[x];
      const x1 = x1Arr[x];
      const p00 = r0 + x0;
      const p01 = r0 + x1;
      const p10 = r1 + x0;
      const p11 = r1 + x1;
      const di = dstRow + x;

      out[di] = srcRgbOrRgba[p00] * w00 + srcRgbOrRgba[p01] * w01 + srcRgbOrRgba[p10] * w10 + srcRgbOrRgba[p11] * w11 - 0.5;
      out[hw + di] = srcRgbOrRgba[p00 + 1] * w00 + srcRgbOrRgba[p01 + 1] * w01 + srcRgbOrRgba[p10 + 1] * w10 + srcRgbOrRgba[p11 + 1] * w11 - 0.5;
      out[hw2 + di] = srcRgbOrRgba[p00 + 2] * w00 + srcRgbOrRgba[p01 + 2] * w01 + srcRgbOrRgba[p10 + 2] * w10 + srcRgbOrRgba[p11 + 2] * w11 - 0.5;
    }
  }
  return new Tensor("float32", out, [1, 3, RMBG_DIM, RMBG_DIM]);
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
      if (!Number.isFinite(v)) continue;
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }
    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
      minVal = 0;
      maxVal = 1;
    }
  }
  const span = Math.max(1e-6, maxVal - minVal);
  const invSpan = 255 / span;
  const out = Buffer.allocUnsafe(width * height);
  for (let i = 0; i < width * height; i++) {
    const raw = data[i];
    if (!Number.isFinite(raw)) {
      out[i] = 0;
      continue;
    }
    const val = (raw - minVal) * invSpan;
    out[i] = val <= 0 ? 0 : val >= 255 ? 255 : Math.round(val);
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
  activeModnetCount++;
  try {
    const { model } = await getModnet();

    const scale = Math.min(1, MODNET_MAX_DIM / Math.max(raw.width, raw.height));
    const iw = Math.max(160, Math.round((raw.width * scale) / 32) * 32);
    const ih = Math.max(160, Math.round((raw.height * scale) / 32) * 32);
    const resized = iw === raw.width && ih === raw.height ? raw : await raw.resize(iw, ih);

    const hw = iw * ih;
    const needed = 3 * hw;
    let tensorData: Float32Array;
    if (activeModnetCount <= 1) {
      if (!reusableModnetTensorBuf || reusableModnetTensorBuf.length !== needed) {
        reusableModnetTensorBuf = new Float32Array(needed);
      }
      tensorData = reusableModnetTensorBuf;
    } else {
      tensorData = new Float32Array(needed);
    }
    const hw2 = hw * 2;
    const src = resized.data;
    const normScale = 1 / 127.5;
    for (let i = 0; i < hw; i++) {
      const j = i * 3;
      tensorData[i] = src[j] * normScale - 1;
      tensorData[hw + i] = src[j + 1] * normScale - 1;
      tensorData[hw2 + i] = src[j + 2] * normScale - 1;
    }

    const pixelValues = new Tensor("float32", tensorData, [1, 3, ih, iw]);
    const { output } = await model({ input: pixelValues });
    const [, , outH, outW] = output.dims as number[];
    modnetWarmed = true;
    scheduleIdleRmbgWarmup();
    return { data: output.data as Float32Array, width: outW, height: outH };
  } finally {
    activeModnetCount = Math.max(0, activeModnetCount - 1);
  }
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
  activeRmbgCount++;
  try {
    const raw = decodePngBase64ToRawImage(imagePngBase64);
    const { model } = await getRmbg();
    const pixelValues = buildRmbgTensorDirect(raw.data, raw.width, raw.height, 3);
    const { output } = await model({ input: pixelValues });
    const [, , outH, outW] = output.dims as number[];
    rmbgWarmed = true;
    return encodeMaskTensorToPng(output.data as Float32Array, outW, outH, true);
  } finally {
    activeRmbgCount = Math.max(0, activeRmbgCount - 1);
  }
}

export async function runRmbgRawMask(
  rgbaBuffer: Buffer,
  width: number,
  height: number
): Promise<{ maskBytes: Buffer; width: number; height: number }> {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    width > 2048 ||
    height > 2048
  ) {
    throw new Error("Invalid raw image dimensions.");
  }
  const expected = width * height * 4;
  if (rgbaBuffer.length < expected) {
    throw new Error("Incomplete raw RGBA payload.");
  }
  activeRmbgCount++;
  try {
    const { model } = await getRmbg();
    const pixelValues = buildRmbgTensorDirect(rgbaBuffer, width, height, 4);
    const { output } = await model({ input: pixelValues });
    const [, , outH, outW] = output.dims as number[];
    rmbgWarmed = true;
    return {
      maskBytes: encodeMaskTensorToGrayscaleBytes(output.data as Float32Array, outW, outH, true),
      width: outW,
      height: outH,
    };
  } finally {
    activeRmbgCount = Math.max(0, activeRmbgCount - 1);
  }
}
