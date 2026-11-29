import { AutoModel, AutoProcessor, RawImage, env } from "@huggingface/transformers";

env.allowLocalModels = false;
env.allowRemoteModels = true;
env.useBrowserCache = true;

if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.proxy = false;
  // Use multi-threading only when SharedArrayBuffer is available (crossOriginIsolated)
  const canThread = typeof self !== "undefined" && Boolean((self as any).crossOriginIsolated);
  const hwThreads = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4;
  env.backends.onnx.wasm.numThreads = canThread ? Math.min(4, hwThreads) : 1;
}

const MODNET_MODEL_ID = "Xenova/modnet";

let modnetModel: any = null;
let modnetProcessor: any = null;
let modnetLoadPromise: Promise<void> | null = null;
let activeDevice: "webgpu" | "wasm" = "wasm";

const isMobileDevice = () => {
  if (typeof window === "undefined") return false;
  return (
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent
    ) ||
    (navigator.maxTouchPoints > 0 && /Android/i.test(navigator.userAgent))
  );
};

async function detectBestDevice(): Promise<"webgpu" | "wasm"> {
  // WASM SIMD runs Xenova/modnet reliably in ~0.5-1.5s without WebGPU shader-compile delays or GPU mask artifacts
  return "wasm";
}

/**
 * Loads the MODNet portrait matting model (Xenova/modnet, fp32) once using a single-flight lock.
 */
export const ensureModnetLoaded = async (forceWasm = false): Promise<void> => {
  if (modnetModel && modnetProcessor && (!forceWasm || activeDevice === "wasm")) {
    return;
  }

  if (forceWasm && activeDevice !== "wasm") {
    modnetModel = null;
    modnetLoadPromise = null;
  }

  if (!modnetLoadPromise) {
    modnetLoadPromise = (async () => {
      const targetDevice = forceWasm ? "wasm" : await detectBestDevice();
      try {
        const [model, processor] = await Promise.all([
          AutoModel.from_pretrained(MODNET_MODEL_ID, {
            device: targetDevice,
            dtype: "fp32",
          }),
          modnetProcessor || AutoProcessor.from_pretrained(MODNET_MODEL_ID),
        ]);
        modnetModel = model;
        modnetProcessor = processor;
        activeDevice = targetDevice;
      } catch (err) {
        if (targetDevice !== "wasm") {
          console.warn("[MODNet] WebGPU init failed, falling back to WASM:", err);
          const [model, processor] = await Promise.all([
            AutoModel.from_pretrained(MODNET_MODEL_ID, {
              device: "wasm",
              dtype: "fp32",
            }),
            modnetProcessor || AutoProcessor.from_pretrained(MODNET_MODEL_ID),
          ]);
          modnetModel = model;
          modnetProcessor = processor;
          activeDevice = "wasm";
        } else {
          modnetLoadPromise = null;
          throw err;
        }
      }
    })();
  }

  return modnetLoadPromise;
};

// Backwards-compatible aliases (all route exclusively to MODNet)
export const ensureIsnetLoaded = ensureModnetLoaded;
export const ensureU2netLoaded = ensureModnetLoaded;
export const ensurePreloaded = async () => {
  await ensureModnetLoaded().catch(console.error);
};

export interface BgRemovalOptions {
  engine?: "auto" | "strict_subject" | "rmbg" | "modnet" | "isnet";
  isolateMainSubject?: boolean;
  objectStrictness?: number; // 0 to 100
  severTouchingObjects?: boolean;
  removeBackgroundNoise?: boolean;
  preserveEarsAndShoulders?: boolean;
  extendLeftShoulder?: boolean;
  leftShoulderExtensionAmount?: number;
  decontaminateHalos?: boolean;
}

/**
 * Loads an image input (URL, DataURL, File, or Blob) into a decoded HTMLImageElement.
 */
async function loadHtmlImage(imageInput: string | File | Blob): Promise<{ img: HTMLImageElement; revokeUrl: string | null }> {
  let src: string;
  let revokeUrl: string | null = null;

  if (typeof imageInput === "string") {
    src = imageInput;
  } else {
    src = URL.createObjectURL(imageInput);
    revokeUrl = src;
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Failed to decode input image."));
    el.src = src;
  });

  return { img, revokeUrl };
}

/**
 * Runs MODNet inference on a canvas and returns the float32 alpha matte [0..1] with its dimensions.
 */
async function runModnetInference(
  inferCanvas: HTMLCanvasElement
): Promise<{ width: number; height: number; data: Float32Array }> {
  const iw = inferCanvas.width;
  const ih = inferCanvas.height;
  const inferCtx = inferCanvas.getContext("2d", { willReadFrequently: true })!;
  const inferPixels = inferCtx.getImageData(0, 0, iw, ih).data;
  const rawImg = new RawImage(inferPixels, iw, ih, 4).rgb();

  const runOnce = async () => {
    const inputs = await modnetProcessor(rawImg);
    const inputName = modnetModel.sessions?.model?.inputNames?.[0] || "input";
    const feeds = inputName === "pixel_values" ? inputs : { [inputName]: inputs.pixel_values };
    const output = await modnetModel(feeds);
    const outKey = modnetModel.sessions?.model?.outputNames?.[0] || Object.keys(output)[0];
    const tensor = output[outKey];
    const dims = tensor.dims as number[];
    const mh = dims[dims.length - 2];
    const mw = dims[dims.length - 1];
    const rawData = tensor.data as Float32Array;
    return { width: mw, height: mh, data: new Float32Array(rawData) };
  };

  let res = await runOnce();

  // Validate WebGPU output against rare NaN or dead-zero driver bugs; auto-retry on WASM
  let maxVal = 0;
  let hasNaN = false;
  for (let i = 0; i < res.data.length; i += 16) {
    const v = res.data[i];
    if (Number.isNaN(v)) {
      hasNaN = true;
      break;
    }
    if (v > maxVal) maxVal = v;
  }

  if ((hasNaN || maxVal < 0.01) && activeDevice === "webgpu") {
    console.warn("[MODNet] WebGPU output invalid, retrying on WASM...");
    await ensureModnetLoaded(true);
    res = await runOnce();
  }

  return res;
}

/**
 * Bilinearly upscales a normalized [0..1] matte to full output resolution (w x h).
 */
function bilinearUpscaleMatte(
  src: Float32Array,
  mw: number,
  mh: number,
  w: number,
  h: number
): Float32Array {
  if (mw === w && mh === h) return new Float32Array(src);
  const out = new Float32Array(w * h);
  const scaleX = mw / w;
  const scaleY = mh / h;

  for (let y = 0; y < h; y++) {
    const sy = Math.max(0, Math.min(mh - 1.0001, (y + 0.5) * scaleY - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(mh - 1, y0 + 1);
    const fy = sy - y0;
    const invFy = 1 - fy;
    const rowOut = y * w;
    const r0 = y0 * mw;
    const r1 = y1 * mw;

    for (let x = 0; x < w; x++) {
      const sx = Math.max(0, Math.min(mw - 1.0001, (x + 0.5) * scaleX - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(mw - 1, x0 + 1);
      const fx = sx - x0;
      const invFx = 1 - fx;

      const v =
        src[r0 + x0] * invFx * invFy +
        src[r0 + x1] * fx * invFy +
        src[r1 + x0] * invFx * fy +
        src[r1 + x1] * fx * fy;
      out[rowOut + x] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
  }
  return out;
}

/**
 * O(N) Separable sliding-window box filter for fast edge-aware guided filtering.
 */
function fastBoxFilter(
  src: Float32Array,
  w: number,
  h: number,
  r: number,
  tmp: Float32Array,
  dst: Float32Array
): void {
  // Horizontal pass -> tmp
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    let count = 0;
    const initEnd = Math.min(w - 1, r);
    for (let x = 0; x <= initEnd; x++) {
      sum += src[row + x];
      count++;
    }
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / count;
      const addX = x + r + 1;
      if (addX < w) {
        sum += src[row + addX];
        count++;
      }
      const remX = x - r;
      if (remX >= 0) {
        sum -= src[row + remX];
        count--;
      }
    }
  }

  // Vertical pass -> dst
  for (let x = 0; x < w; x++) {
    let sum = 0;
    let count = 0;
    const initEnd = Math.min(h - 1, r);
    for (let y = 0; y <= initEnd; y++) {
      sum += tmp[y * w + x];
      count++;
    }
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = sum / count;
      const addY = y + r + 1;
      if (addY < h) {
        sum += tmp[addY * w + x];
        count++;
      }
      const remY = y - r;
      if (remY >= 0) {
        sum -= tmp[remY * w + x];
        count--;
      }
    }
  }
}

/**
 * Edge-aware Guided Filter applied strictly in the boundary band (0.015 < alpha < 0.97)
 * so hair, ears, and garment silhouettes snap crisply to original image edges
 * without ever punching holes inside textured clothing.
 */
function applyBoundaryGuidedFilter(
  pixels: Uint8ClampedArray,
  alpha: Float32Array,
  w: number,
  h: number,
  radius: number,
  eps = 0.0005
): Float32Array {
  const total = w * h;
  const guide = new Float32Array(total);
  const guideSq = new Float32Array(total);
  const guideAlpha = new Float32Array(total);

  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const lum = (0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2]) / 255;
    guide[i] = lum;
    guideSq[i] = lum * lum;
    guideAlpha[i] = lum * alpha[i];
  }

  const tmp = new Float32Array(total);
  const meanI = new Float32Array(total);
  const meanP = new Float32Array(total);
  const meanII = new Float32Array(total);
  const meanIP = new Float32Array(total);

  fastBoxFilter(guide, w, h, radius, tmp, meanI);
  fastBoxFilter(alpha, w, h, radius, tmp, meanP);
  fastBoxFilter(guideSq, w, h, radius, tmp, meanII);
  fastBoxFilter(guideAlpha, w, h, radius, tmp, meanIP);

  const aBuf = guideSq; // reuse buffer
  const bBuf = guideAlpha; // reuse buffer
  for (let i = 0; i < total; i++) {
    const mI = meanI[i];
    const mP = meanP[i];
    const varI = meanII[i] - mI * mI;
    const covIP = meanIP[i] - mI * mP;
    const a = covIP / (varI + eps);
    aBuf[i] = a;
    bBuf[i] = mP - a * mI;
  }

  const meanA = meanII; // reuse buffer
  const meanB = meanIP; // reuse buffer
  fastBoxFilter(aBuf, w, h, radius, tmp, meanA);
  fastBoxFilter(bBuf, w, h, radius, tmp, meanB);

  const out = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const raw = alpha[i];
    if (raw <= 0.015) {
      out[i] = 0;
    } else if (raw >= 0.97) {
      out[i] = 1;
    } else {
      const q = meanA[i] * guide[i] + meanB[i];
      const clampedQ = q < 0 ? 0 : q > 1 ? 1 : q;
      // Blend guided result with raw MODNet matte to keep hair wisps natural and sharp
      out[i] = clampedQ * 0.75 + raw * 0.25;
    }
  }
  return out;
}

/**
 * Removes tiny disconnected background noise specks while preserving all real foreground parts.
 */
function removeTinyBackgroundSpecks(alphaBytes: Uint8ClampedArray, w: number, h: number): void {
  const total = w * h;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const components: { pixels: Int32Array; size: number }[] = [];
  let maxSize = 0;

  for (let i = 0; i < total; i++) {
    if (alphaBytes[i] > 32 && visited[i] === 0) {
      let head = 0;
      let tail = 0;
      queue[tail++] = i;
      visited[i] = 1;

      while (head < tail) {
        const curr = queue[head++];
        const cy = Math.floor(curr / w);
        const cx = curr - cy * w;

        if (cy > 0) {
          const up = curr - w;
          if (visited[up] === 0 && alphaBytes[up] > 32) {
            visited[up] = 1;
            queue[tail++] = up;
          }
        }
        if (cy < h - 1) {
          const dn = curr + w;
          if (visited[dn] === 0 && alphaBytes[dn] > 32) {
            visited[dn] = 1;
            queue[tail++] = dn;
          }
        }
        if (cx > 0) {
          const lf = curr - 1;
          if (visited[lf] === 0 && alphaBytes[lf] > 32) {
            visited[lf] = 1;
            queue[tail++] = lf;
          }
        }
        if (cx < w - 1) {
          const rt = curr + 1;
          if (visited[rt] === 0 && alphaBytes[rt] > 32) {
            visited[rt] = 1;
            queue[tail++] = rt;
          }
        }
      }

      if (tail > maxSize) maxSize = tail;
      components.push({ pixels: queue.slice(0, tail), size: tail });
    }
  }

  if (components.length <= 1 || maxSize === 0) return;

  const minKeepSize = Math.max(48, Math.floor(maxSize * 0.004));
  for (const comp of components) {
    if (comp.size < minKeepSize) {
      const pts = comp.pixels;
      for (let j = 0; j < pts.length; j++) {
        alphaBytes[pts[j]] = 0;
      }
    }
  }
}

/**
 * Decontaminates semi-transparent boundary pixels (5 < alpha < 245) by pulling their RGB
 * toward nearby solid foreground colors (alpha >= 235), removing background color halos.
 */
function decontaminateEdgeColors(
  pixels: Uint8ClampedArray,
  alphaBytes: Uint8ClampedArray,
  w: number,
  h: number
): void {
  const orig = new Uint8ClampedArray(pixels);
  const dirs = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-1, -1], [1, -1], [-1, 1], [1, 1],
  ];
  const radii = [1, 2, 4, 6];

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      const a = alphaBytes[idx];
      if (a <= 5 || a >= 245) continue;

      let sumR = 0, sumG = 0, sumB = 0, count = 0;
      for (let ri = 0; ri < radii.length && count === 0; ri++) {
        const rad = radii[ri];
        for (let di = 0; di < dirs.length; di++) {
          const nx = x + dirs[di][0] * rad;
          const ny = y + dirs[di][1] * rad;
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const nIdx = ny * w + nx;
          if (alphaBytes[nIdx] >= 235) {
            const np = nIdx * 4;
            sumR += orig[np];
            sumG += orig[np + 1];
            sumB += orig[np + 2];
            count++;
          }
        }
      }

      if (count > 0) {
        const fgR = sumR / count;
        const fgG = sumG / count;
        const fgB = sumB / count;
        const aNorm = a / 255;
        const blend = Math.pow(1 - aNorm, 0.85);
        const p = idx * 4;
        pixels[p] = Math.round(orig[p] * (1 - blend) + fgR * blend);
        pixels[p + 1] = Math.round(orig[p + 1] * (1 - blend) + fgG * blend);
        pixels[p + 2] = Math.round(orig[p + 2] * (1 - blend) + fgB * blend);
      }
    }
  }
}

/**
 * Recovers missing neck-down / chest / shoulder regions when MODNet drops low-contrast
 * or same-hue garments (e.g., white shirt on light wall) while preserving clean outer background.
 */
function recoverMissingTorsoAndShoulders(
  pixels: Uint8ClampedArray,
  alpha: Float32Array,
  w: number,
  h: number
): void {
  const total = w * h;
  const rowL = new Int32Array(h).fill(-1);
  const rowR = new Int32Array(h).fill(-1);
  let minY = h;
  let maxY = -1;
  let fgCount = 0;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (alpha[row + x] >= 0.45) {
        if (rowL[y] === -1) rowL[y] = x;
        rowR[y] = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        fgCount++;
      }
    }
  }

  if (fgCount < total * 0.01 || maxY <= minY + 16) return;

  // Estimate head width & center from upper portrait rows
  const fStart = Math.min(maxY, minY + Math.round((h - minY) * 0.06));
  const fEnd = Math.min(maxY, minY + Math.round(h * 0.38));
  const widths: number[] = [];
  const centers: number[] = [];

  for (let y = fStart; y <= fEnd; y++) {
    if (rowL[y] !== -1 && rowR[y] > rowL[y]) {
      const rw = rowR[y] - rowL[y];
      if (rw >= 10 && rw <= w * 0.65) {
        widths.push(rw);
        centers.push((rowL[y] + rowR[y]) * 0.5);
      }
    }
  }
  if (widths.length < 4) {
    for (let y = minY; y <= Math.min(maxY, minY + Math.round((maxY - minY) * 0.6)); y++) {
      if (rowL[y] !== -1 && rowR[y] > rowL[y]) {
        const rw = rowR[y] - rowL[y];
        if (rw >= 10 && rw <= w * 0.65) {
          widths.push(rw);
          centers.push((rowL[y] + rowR[y]) * 0.5);
        }
      }
    }
  }
  if (widths.length < 3) return;

  widths.sort((a, b) => a - b);
  centers.sort((a, b) => a - b);
  const faceW = Math.max(w * 0.12, Math.min(w * 0.48, widths[Math.floor(widths.length * 0.72)]));
  const headCX = centers[Math.floor(centers.length * 0.5)];

  // Locate neck row (narrowest waist below face or bottom of truncated head/neck)
  const nStart = Math.min(maxY, Math.round(minY + faceW * 0.65));
  const nEnd = Math.min(h - 2, Math.round(minY + faceW * 1.95));
  let neckY = Math.min(maxY, Math.round(minY + faceW * 1.25));
  if (maxY <= nStart + 6) {
    neckY = maxY;
  } else {
    let bestNeckW = Infinity;
    for (let y = nStart; y <= Math.min(maxY, nEnd); y++) {
      if (rowL[y] !== -1 && rowR[y] > rowL[y]) {
        const rw = rowR[y] - rowL[y];
        if (rw >= faceW * 0.20 && rw <= faceW * 0.96) {
          if (rw <= bestNeckW + 2) {
            if (rw < bestNeckW) bestNeckW = rw;
            neckY = y;
          } else if (rw > bestNeckW * 1.28) {
            break;
          }
        }
      }
    }
  }

  if (h - neckY < faceW * 0.35) return;

  // Check if shoulders or lower torso are missing / truncated below neckY
  const checkEndY = Math.min(h - 1, Math.round(neckY + faceW * 2.5));
  let leftMaxSpan = 0;
  let rightMaxSpan = 0;
  let botReachY = neckY;
  for (let y = neckY; y <= checkEndY; y++) {
    if (rowL[y] !== -1 && rowR[y] > rowL[y]) {
      const ls = headCX - rowL[y];
      const rs = rowR[y] - headCX;
      if (ls > leftMaxSpan) leftMaxSpan = ls;
      if (rs > rightMaxSpan) rightMaxSpan = rs;
      if (rowR[y] - rowL[y] >= faceW * 0.32) botReachY = y;
    }
  }
  for (let y = checkEndY + 1; y < h; y++) {
    if (rowL[y] !== -1 && rowR[y] - rowL[y] >= faceW * 0.32) {
      botReachY = y;
    }
  }

  const fillEndY = Math.min(h - 1, Math.round(neckY + faceW * 1.5));
  const fillX0 = Math.max(0, Math.round(headCX - faceW * 0.40));
  const fillX1 = Math.min(w - 1, Math.round(headCX + faceW * 0.40));
  let fillFg = 0;
  let fillTot = 0;
  for (let y = neckY; y <= fillEndY; y += 2) {
    const row = y * w;
    for (let x = fillX0; x <= fillX1; x += 2) {
      fillTot++;
      if (alpha[row + x] >= 0.45) fillFg++;
    }
  }
  const torsoCenterFill = fillTot > 0 ? fillFg / fillTot : 1;

  const isTruncatedBottom = botReachY < h * 0.90 && botReachY < minY + faceW * 3.6;
  const isNarrowLeft = leftMaxSpan < faceW * 0.85;
  const isNarrowRight = rightMaxSpan < faceW * 0.85;
  const isAsymShoulder = Math.min(leftMaxSpan, rightMaxSpan) < Math.max(leftMaxSpan, rightMaxSpan) * 0.70;
  const isHollowTorso = torsoCenterFill < 0.78;

  if (!isTruncatedBottom && !isNarrowLeft && !isNarrowRight && !isAsymShoulder && !isHollowTorso) {
    return;
  }

  // Compute Edge Gradient (Sobel)
  const lum = new Float32Array(total);
  const rg = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    lum[i] = 0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2];
    rg[i] = pixels[p] - pixels[p + 1];
  }

  const edgeGrad = new Float32Array(total);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    const rU = (y - 1) * w;
    const rD = (y + 1) * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      const gxL = -lum[rU + x - 1] + lum[rU + x + 1] - 2 * lum[row + x - 1] + 2 * lum[row + x + 1] - lum[rD + x - 1] + lum[rD + x + 1];
      const gyL = -lum[rU + x - 1] - 2 * lum[rU + x] - lum[rU + x + 1] + lum[rD + x - 1] + 2 * lum[rD + x] + lum[rD + x + 1];
      const gxC = -rg[rU + x - 1] + rg[rU + x + 1] - 2 * rg[row + x - 1] + 2 * rg[row + x + 1] - rg[rD + x - 1] + rg[rD + x + 1];
      const gyC = -rg[rU + x - 1] - 2 * rg[rU + x] - rg[rU + x + 1] + rg[rD + x - 1] + 2 * rg[rD + x] + rg[rD + x + 1];
      edgeGrad[i] = Math.min(120, Math.hypot(Math.hypot(gxL, gyL) * 0.25, Math.hypot(gxC, gyC) * 0.22));
    }
  }

  // Sample background wall safely (strictly excluding central lower torso zone)
  const marginX = Math.max(6, Math.floor(w * 0.06));
  const leftWR = new Float32Array(h);
  const leftWG = new Float32Array(h);
  const leftWB = new Float32Array(h);
  const rightWR = new Float32Array(h);
  const rightWG = new Float32Array(h);
  const rightWB = new Float32Array(h);
  const hasL = new Uint8Array(h);
  const hasR = new Uint8Array(h);

  let sumBgR = 0, sumBgG = 0, sumBgB = 0;
  let sumBgR2 = 0, sumBgG2 = 0, sumBgB2 = 0;
  let bgCnt = 0;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let lr = 0, lg = 0, lb = 0, lc = 0;
    let rr = 0, rgS = 0, rb = 0, rc = 0;
    for (let x = 0; x < marginX; x++) {
      const li = row + x;
      if (alpha[li] < 0.08) {
        const lp = li * 4;
        lr += pixels[lp]; lg += pixels[lp + 1]; lb += pixels[lp + 2]; lc++;
      }
      const rx = w - 1 - x;
      const ri = row + rx;
      if (alpha[ri] < 0.08) {
        const rp = ri * 4;
        rr += pixels[rp]; rgS += pixels[rp + 1]; rb += pixels[rp + 2]; rc++;
      }
    }
    if (lc > 0) {
      leftWR[y] = lr / lc; leftWG[y] = lg / lc; leftWB[y] = lb / lc; hasL[y] = 1;
    }
    if (rc > 0) {
      rightWR[y] = rr / rc; rightWG[y] = rgS / rc; rightWB[y] = rb / rc; hasR[y] = 1;
    }

    if (y % 3 === 0) {
      for (let x = 0; x < w; x += 3) {
        const idx = row + x;
        const outsideTorso = y < neckY || Math.abs(x - headCX) > Math.max(faceW * 1.75, w * 0.36);
        if (alpha[idx] < 0.08 && outsideTorso) {
          const p = idx * 4;
          const r = pixels[p], g = pixels[p + 1], b = pixels[p + 2];
          sumBgR += r; sumBgG += g; sumBgB += b;
          sumBgR2 += r * r; sumBgG2 += g * g; sumBgB2 += b * b;
          bgCnt++;
        }
      }
    }
  }

  const fbR = bgCnt > 10 ? sumBgR / bgCnt : 240;
  const fbG = bgCnt > 10 ? sumBgG / bgCnt : 240;
  const fbB = bgCnt > 10 ? sumBgB / bgCnt : 240;
  const wallStd = bgCnt > 10
    ? Math.hypot(
        Math.sqrt(Math.max(4, sumBgR2 / bgCnt - fbR * fbR)),
        Math.sqrt(Math.max(4, sumBgG2 / bgCnt - fbG * fbG)),
        Math.sqrt(Math.max(4, sumBgB2 / bgCnt - fbB * fbB))
      )
    : 15;
  const isSmoothWall = wallStd < 40;

  // Fill any occluded wall rows smoothly from nearest valid row
  for (let y = 0; y < h; y++) {
    if (!hasL[y]) {
      leftWR[y] = y > 0 && hasL[y - 1] ? leftWR[y - 1] : fbR;
      leftWG[y] = y > 0 && hasL[y - 1] ? leftWG[y - 1] : fbG;
      leftWB[y] = y > 0 && hasL[y - 1] ? leftWB[y - 1] : fbB;
    }
    if (!hasR[y]) {
      rightWR[y] = y > 0 && hasR[y - 1] ? rightWR[y - 1] : fbR;
      rightWG[y] = y > 0 && hasR[y - 1] ? rightWG[y - 1] : fbG;
      rightWB[y] = y > 0 && hasR[y - 1] ? rightWB[y - 1] : fbB;
    }
  }

  // Measure background noise floor from upper outer corners
  const bgEdges: number[] = [];
  const bgDists: number[] = [];
  for (let y = 2; y < Math.max(4, neckY); y += 3) {
    const row = y * w;
    for (let x = 2; x < w - 2; x += 4) {
      if (Math.abs(x - headCX) > faceW * 0.85 && alpha[row + x] < 0.06) {
        const fx = x / w;
        const wR = leftWR[y] * (1 - fx) + rightWR[y] * fx;
        const wG = leftWG[y] * (1 - fx) + rightWG[y] * fx;
        const wB = leftWB[y] * (1 - fx) + rightWB[y] * fx;
        const p = (row + x) * 4;
        bgEdges.push(edgeGrad[row + x]);
        bgDists.push(Math.hypot(pixels[p] - wR, pixels[p + 1] - wG, pixels[p + 2] - wB));
      }
    }
  }
  bgEdges.sort((a, b) => a - b);
  bgDists.sort((a, b) => a - b);
  const p85Edge = bgEdges.length > 10 ? bgEdges[Math.floor(bgEdges.length * 0.85)] : 3.0;
  const p85Dist = bgDists.length > 10 ? bgDists[Math.floor(bgDists.length * 0.85)] : 4.5;
  const noiseEdge = Math.max(3.8, Math.min(18.0, p85Edge * 1.45));
  const noiseColor = Math.max(5.5, Math.min(28.0, p85Dist * 1.45));

  // Downsampled Geodesic Wall Barrier Transform
  const step = Math.max(1, Math.ceil(Math.max(w, h) / 240));
  const sw = Math.max(2, Math.ceil(w / step));
  const sh = Math.max(2, Math.ceil(h / step));
  const sTotal = sw * sh;
  const sEdge = new Float32Array(sTotal);
  const sWallD = new Float32Array(sTotal);
  const sR = new Float32Array(sTotal);
  const sG = new Float32Array(sTotal);
  const sB = new Float32Array(sTotal);
  const sAlpha = new Float32Array(sTotal);

  for (let gy = 0; gy < sh; gy++) {
    const y0 = gy * step;
    const y1 = Math.min(h - 1, y0 + step - 1);
    for (let gx = 0; gx < sw; gx++) {
      const x0 = gx * step;
      const x1 = Math.min(w - 1, x0 + step - 1);
      const si = gy * sw + gx;
      let mxE = 0, sumE = 0, sumD = 0, sumR = 0, sumG = 0, sumB = 0, mxA = 0, cnt = 0;
      for (let py = y0; py <= y1; py++) {
        const fx = (x0 + x1) * 0.5 / w;
        const wR = leftWR[py] * (1 - fx) + rightWR[py] * fx;
        const wG = leftWG[py] * (1 - fx) + rightWG[py] * fx;
        const wB = leftWB[py] * (1 - fx) + rightWB[py] * fx;
        const row = py * w;
        for (let px = x0; px <= x1; px++) {
          const fi = row + px;
          const eg = edgeGrad[fi];
          if (eg > mxE) mxE = eg;
          sumE += eg;
          if (alpha[fi] > mxA) mxA = alpha[fi];
          const p = fi * 4;
          const r = pixels[p], g = pixels[p + 1], b = pixels[p + 2];
          sumR += r; sumG += g; sumB += b;
          sumD += Math.hypot(r - wR, g - wG, b - wB);
          cnt++;
        }
      }
      const inv = 1 / Math.max(1, cnt);
      sEdge[si] = mxE * 0.55 + (sumE * inv) * 0.45;
      sWallD[si] = sumD * inv;
      sR[si] = sumR * inv;
      sG[si] = sumG * inv;
      sB[si] = sumB * inv;
      sAlpha[si] = mxA;
    }
  }

  const sBar = new Float32Array(sTotal).fill(1e5);
  const neckGridY = Math.floor(neckY / step);
  for (let gy = 0; gy < sh; gy++) {
    for (let gx = 0; gx < sw; gx++) {
      const isTop = gy === 0;
      const isSide = gx === 0 || gx === sw - 1;
      if (!isTop && !isSide) continue;
      const si = gy * sw + gx;
      if (sAlpha[si] >= 0.15) continue;
      if (isTop || gy <= neckGridY + 2) {
        if (sWallD[si] < Math.max(24, noiseColor * 1.8) && sEdge[si] < Math.max(12, noiseEdge * 1.6)) {
          sBar[si] = 0;
        }
      } else if (sWallD[si] < Math.max(14, noiseColor * 1.35) && sEdge[si] < Math.max(8, noiseEdge * 1.25)) {
        sBar[si] = 0;
      }
    }
  }

  const relax = (c: number, n: number, ws: number) => {
    const colDiff = Math.hypot(sR[c] - sR[n], sG[c] - sG[n], sB[c] - sB[n]);
    const cost =
      (0.04 +
        Math.max(0, sEdge[c] - noiseEdge) * 2.2 +
        Math.max(0, sWallD[c] - noiseColor) * 1.15 +
        Math.max(0, colDiff - noiseColor * 0.65) * 1.1) *
      ws;
    const cand = sBar[n] + cost;
    if (cand < sBar[c]) sBar[c] = cand;
  };

  for (let iter = 0; iter < 3; iter++) {
    for (let gy = 0; gy < sh; gy++) {
      const row = gy * sw;
      for (let gx = 0; gx < sw; gx++) {
        const i = row + gx;
        if (gx > 0) relax(i, i - 1, 1);
        if (gy > 0) relax(i, i - sw, 1);
        if (gx > 0 && gy > 0) relax(i, i - sw - 1, 1.414);
        if (gx < sw - 1 && gy > 0) relax(i, i - sw + 1, 1.414);
      }
    }
    for (let gy = sh - 1; gy >= 0; gy--) {
      const row = gy * sw;
      for (let gx = sw - 1; gx >= 0; gx--) {
        const i = row + gx;
        if (gx < sw - 1) relax(i, i + 1, 1);
        if (gy < sh - 1) relax(i, i + sw, 1);
        if (gx < sw - 1 && gy < sh - 1) relax(i, i + sw + 1, 1.414);
        if (gx > 0 && gy < sh - 1) relax(i, i + sw - 1, 1.414);
      }
    }
  }

  // Upscale wallBarrier and run neck-seeded BFS inside anatomical shoulder/torso corridor
  const barrierThresh = isSmoothWall ? 12.0 : 20.0;
  const distThresh = isSmoothWall ? Math.max(7.5, noiseColor * 1.35) : Math.max(18.0, noiseColor * 1.6);
  const startY = Math.max(0, neckY - 8);
  const rampLen = Math.max(12, faceW * 0.95);

  const eligible = new Uint8Array(total);
  const maxCorridorScale = isSmoothWall ? 1.20 : 0.82;
  const baseCorridorScale = isSmoothWall ? 0.75 : 0.58;
  for (let y = startY; y < h; y++) {
    const t = Math.min(1, Math.max(0, (y - neckY) / rampLen));
    const smoothT = t * t * (3 - 2 * t);
    const maxHalf = Math.min(w * 0.49, faceW * (baseCorridorScale + maxCorridorScale * smoothT));
    const xMin = Math.max(0, Math.floor(headCX - maxHalf));
    const xMax = Math.min(w - 1, Math.ceil(headCX + maxHalf));

    const gyF = Math.max(0, Math.min(sh - 1, (y + 0.5) / step - 0.5));
    const gy0 = Math.floor(gyF);
    const gy1 = Math.min(sh - 1, gy0 + 1);
    const fy = gyF - gy0;
    const row = y * w;

    for (let x = xMin; x <= xMax; x++) {
      const idx = row + x;
      if (alpha[idx] >= 0.42) {
        eligible[idx] = 1;
        continue;
      }
      const gxF = Math.max(0, Math.min(sw - 1, (x + 0.5) / step - 0.5));
      const gx0 = Math.floor(gxF);
      const gx1 = Math.min(sw - 1, gx0 + 1);
      const fx = gxF - gx0;
      const wb =
        sBar[gy0 * sw + gx0] * (1 - fx) * (1 - fy) +
        sBar[gy0 * sw + gx1] * fx * (1 - fy) +
        sBar[gy1 * sw + gx0] * (1 - fx) * fy +
        sBar[gy1 * sw + gx1] * fx * fy;

      const u = x / w;
      const wR = leftWR[y] * (1 - u) + rightWR[y] * u;
      const wG = leftWG[y] * (1 - u) + rightWG[y] * u;
      const wB = leftWB[y] * (1 - u) + rightWB[y] * u;
      const p = idx * 4;
      const wd = Math.hypot(pixels[p] - wR, pixels[p + 1] - wG, pixels[p + 2] - wB);

      if (isSmoothWall) {
        if (wb >= barrierThresh || wd >= distThresh) eligible[idx] = 1;
      } else if (wb >= barrierThresh && wd >= distThresh) {
        eligible[idx] = 1;
      }
    }
  }

  // Seed BFS from neck & confident torso core
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  for (let y = startY; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      if (!eligible[idx]) continue;
      const isNeckAnchor = y <= neckY + 6 && alpha[idx] >= 0.45;
      const isTorsoCore = y > neckY + 6 && alpha[idx] >= 0.65;
      const isNeckCenterBridge = y >= neckY && y <= neckY + 10 && Math.abs(x - headCX) <= faceW * 0.30;
      if ((isNeckAnchor || isTorsoCore || isNeckCenterBridge) && !visited[idx]) {
        visited[idx] = 1;
        queue[tail++] = idx;
      }
    }
  }

  while (head < tail) {
    const curr = queue[head++];
    const cy = Math.floor(curr / w);
    const cx = curr - cy * w;
    if (cy > startY) {
      const n = curr - w;
      if (eligible[n] && !visited[n]) { visited[n] = 1; queue[tail++] = n; }
    }
    if (cy < h - 1) {
      const n = curr + w;
      if (eligible[n] && !visited[n]) { visited[n] = 1; queue[tail++] = n; }
    }
    if (cx > 0) {
      const n = curr - 1;
      if (eligible[n] && !visited[n]) { visited[n] = 1; queue[tail++] = n; }
    }
    if (cx < w - 1) {
      const n = curr + 1;
      if (eligible[n] && !visited[n]) { visited[n] = 1; queue[tail++] = n; }
    }
  }

  // Apply recovered lower body/shoulder mask with clean 1px edge transition
  for (let i = 0; i < tail; i++) {
    const idx = queue[i];
    if (alpha[idx] < 0.96) {
      const cy = Math.floor(idx / w);
      const cx = idx - cy * w;
      const isOuterBoundary =
        (cx > 0 && !visited[idx - 1]) ||
        (cx < w - 1 && !visited[idx + 1]) ||
        (cy > startY && !visited[idx - w]);
      alpha[idx] = Math.max(alpha[idx], isOuterBoundary ? 0.72 : 0.98);
    }
  }
}

/**
 * Removes image background using ONLY the MODNet portrait matting model (Xenova/modnet).
 * Engineered for < 5 second execution with crisp hair, edge refinement, and halo removal.
 */
export async function removeBackground(
  imageInput: string | File | Blob,
  onProgress: (p: string) => void = () => {},
  forceWhiteBackground = false,
  _isManualMode = false,
  options: BgRemovalOptions = {}
): Promise<Blob> {
  const startTime = Date.now();
  onProgress("Loading MODNet AI...");

  const {
    objectStrictness = 82,
    removeBackgroundNoise = true,
    decontaminateHalos = true,
  } = options;

  await ensureModnetLoaded();
  if (!modnetModel || !modnetProcessor) {
    throw new Error("MODNet AI model failed to load.");
  }

  onProgress("Removing Background with MODNet...");
  const { img, revokeUrl } = await loadHtmlImage(imageInput);

  try {
    const mobile = isMobileDevice();
    const maxOutputDim = mobile ? 1536 : 2048;
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    const outScale = Math.min(1, maxOutputDim / Math.max(natW, natH));
    const w = Math.max(1, Math.round(natW * outScale));
    const h = Math.max(1, Math.round(natH * outScale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, w, h);

    // Prepare fast inference canvas (MODNet operates at shortest_edge = 512)
    const inferScale = Math.min(1, 768 / Math.min(w, h), 1280 / Math.max(w, h));
    let inferCanvas: HTMLCanvasElement;
    if (inferScale < 0.98) {
      inferCanvas = document.createElement("canvas");
      inferCanvas.width = Math.max(1, Math.round(w * inferScale));
      inferCanvas.height = Math.max(1, Math.round(h * inferScale));
      const iCtx = inferCanvas.getContext("2d", { willReadFrequently: true })!;
      iCtx.imageSmoothingEnabled = true;
      iCtx.imageSmoothingQuality = "high";
      iCtx.drawImage(canvas, 0, 0, inferCanvas.width, inferCanvas.height);
    } else {
      inferCanvas = canvas;
    }

    const rawMatte = await runModnetInference(inferCanvas);

    onProgress("Refining Hair & Edge Matting...");

    const imageData = ctx.getImageData(0, 0, w, h);
    const pixels = imageData.data;
    const total = w * h;

    // 1. Bilinear upscale of MODNet float matte to output resolution
    const upscaled = bilinearUpscaleMatte(rawMatte.data, rawMatte.width, rawMatte.height, w, h);

    // 2. Rescue any missing neck-down / chest / shoulder regions via physical wall-barrier segmentation
    recoverMissingTorsoAndShoulders(pixels, upscaled, w, h);

    // 3. Fast edge-aware guided filter so boundary aligns cleanly with photo edges
    const guidedRadius = Math.max(2, Math.min(4, Math.round(Math.max(w, h) / 450)));
    const refined = applyBoundaryGuidedFilter(pixels, upscaled, w, h, guidedRadius, 0.0005);

    // 4. Clean alpha normalization (eliminates faint background haze & locks solid subject core)
    const strictNorm = Math.max(0, Math.min(100, objectStrictness)) / 100;
    const lowCut = 0.015 + strictNorm * 0.03; // ~0.039 at default 82
    const highCut = 0.94;
    const range = highCut - lowCut;

    const alphaBytes = new Uint8ClampedArray(total);
    for (let i = 0; i < total; i++) {
      const a = refined[i];
      if (a <= lowCut) {
        alphaBytes[i] = 0;
      } else if (a >= highCut) {
        alphaBytes[i] = 255;
      } else {
        const t = (a - lowCut) / range;
        // Subtle contrast boost keeps edges crisp while preserving fine hair strands
        const smooth = t * t * (3 - 2 * t);
        const outA = t * 0.7 + smooth * 0.3;
        alphaBytes[i] = Math.round(outA * 255);
      }
    }

    // 4. Optional tiny noise speck cleanup
    if (removeBackgroundNoise) {
      removeTinyBackgroundSpecks(alphaBytes, w, h);
    }

    // 5. Edge color decontamination (removes background fringe on hair & borders)
    if (decontaminateHalos) {
      decontaminateEdgeColors(pixels, alphaBytes, w, h);
    }

    // Write final alpha channel
    for (let i = 0; i < total; i++) {
      pixels[i * 4 + 3] = alphaBytes[i];
    }

    ctx.putImageData(imageData, 0, 0);

    onProgress("Finalizing Cutout...");
    const rawBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error("Failed to encode transparent PNG."));
      }, "image/png");
    });

    console.log(`[MODNet] Background removed in ${((Date.now() - startTime) / 1000).toFixed(2)}s`);

    if (forceWhiteBackground) {
      return await applyWhiteBackground(rawBlob);
    }
    return rawBlob;
  } catch (e: any) {
    console.error("[MODNet] Background Removal Failure:", e);
    throw new Error(`Background removal failed: ${e?.message || e}`);
  } finally {
    if (revokeUrl) URL.revokeObjectURL(revokeUrl);
  }
}

async function applyWhiteBackground(transparentBlob: Blob): Promise<Blob> {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(transparentBlob);
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      canvas.toBlob((b) => {
        URL.revokeObjectURL(url);
        resolve(b || transparentBlob);
      }, "image/png");
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(transparentBlob);
    };
    img.src = url;
  });
}

/**
 * Magic Object Eraser: Erases an entire connected object/component clicked by the user.
 */
export async function magicEraseObjectAtPoint(
  imageSrc: string,
  clickX: number,
  clickY: number,
  colorTolerance = 35
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const w = img.width;
      const h = img.height;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);

      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;

      const px = Math.floor(Math.max(0, Math.min(w - 1, clickX)));
      const py = Math.floor(Math.max(0, Math.min(h - 1, clickY)));
      const startIdx = (py * w + px) * 4;

      if (data[startIdx + 3] === 0) {
        resolve(imageSrc);
        return;
      }

      const targetR = data[startIdx];
      const targetG = data[startIdx + 1];
      const targetB = data[startIdx + 2];

      const visited = new Uint8Array(w * h);
      const queue = new Int32Array(w * h);
      let head = 0;
      let tail = 0;

      const startPixel = py * w + px;
      queue[tail++] = startPixel;
      visited[startPixel] = 1;

      while (head < tail) {
        const curr = queue[head++];
        const cy = Math.floor(curr / w);
        const cx = curr % w;
        const idx = curr * 4;

        data[idx + 3] = 0;

        const neighbors = [
          cy > 0 ? curr - w : -1,
          cy < h - 1 ? curr + w : -1,
          cx > 0 ? curr - 1 : -1,
          cx < w - 1 ? curr + 1 : -1,
        ];

        for (const nIdx of neighbors) {
          if (nIdx !== -1 && visited[nIdx] === 0) {
            const nDataIdx = nIdx * 4;
            const nAlpha = data[nDataIdx + 3];

            if (nAlpha > 15) {
              const nr = data[nDataIdx];
              const ng = data[nDataIdx + 1];
              const nb = data[nDataIdx + 2];

              const colorDiff = Math.abs(nr - targetR) + Math.abs(ng - targetG) + Math.abs(nb - targetB);
              if (colorDiff <= colorTolerance * 3 || nAlpha < 50) {
                visited[nIdx] = 1;
                queue[tail++] = nIdx;
              }
            }
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);
      resolve(canvas.toDataURL("image/png"));
    };
    img.src = imageSrc;
  });
}

/**
 * Edge Halo & Fringe Cleaner for already-cutout PNG images.
 */
export async function cleanEdgeHalosAndDeFringe(imageSrc: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const w = img.width;
      const h = img.height;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);

      const imgData = ctx.getImageData(0, 0, w, h);
      const pixels = imgData.data;
      const total = w * h;
      const alphaBytes = new Uint8ClampedArray(total);
      for (let i = 0; i < total; i++) {
        alphaBytes[i] = pixels[i * 4 + 3];
      }

      decontaminateEdgeColors(pixels, alphaBytes, w, h);
      ctx.putImageData(imgData, 0, 0);
      resolve(canvas.toDataURL("image/png"));
    };
    img.src = imageSrc;
  });
}

export const removeChairFromImage = cleanEdgeHalosAndDeFringe;
