import * as ort from 'onnxruntime-web/webgpu';
import type { ExecutionBackend, FaceModelId } from '../types';
import { detectDeviceProfile, throwIfAborted } from '../utils/memoryManager';

const CACHE_NAME = 'loveyoutools-ai-enhancer-models-v1';

export interface ModelSpec {
  id: string;
  label: string;
  localUrl?: string;
  localParts?: string[];
  remoteUrl: string;
  approxBytes: number;
  license: string;
}

export const ENHANCER_MODELS: Record<'esrgan' | 'yunet' | FaceModelId, ModelSpec> = {
  esrgan: {
    id: 'realesr-general-x4v3',
    label: 'Real-ESRGAN x4v3 (Super-Resolution)',
    localUrl: '/models/enhancer/realesr-general-x4v3.onnx',
    remoteUrl: 'https://huggingface.co/CoderViking/realesr-general-x4v3-onnx/resolve/main/realesr-general-x4v3.onnx',
    approxBytes: 4_866_417,
    license: 'BSD-3-Clause',
  },
  yunet: {
    id: 'yunet-2023mar',
    label: 'YuNet Face & Landmark Detector',
    localUrl: '/models/enhancer/yunet_2023mar.onnx',
    remoteUrl: 'https://huggingface.co/cgb/photo-restore-onnx/resolve/main/yunet_2023mar.onnx',
    approxBytes: 232_589,
    license: 'MIT',
  },
  'restoreformer-int8': {
    id: 'restoreformer-pp-int8',
    label: 'RestoreFormer++ INT8 (Fast Face Restore)',
    localUrl: '/models/enhancer/restoreformer_pp_int8w.onnx',
    remoteUrl: 'https://huggingface.co/Saimon8420/restoreformer-pp-web/resolve/main/restoreformer_pp_int8w.onnx',
    approxBytes: 74_375_477,
    license: 'Apache-2.0',
  },
  'gfpgan-fp16': {
    id: 'gfpgan-v1.4-fp16',
    label: 'GFPGAN v1.4 FP16 (High Quality Face Restore)',
    localParts: [
      '/models/enhancer/gfpgan_v1.4_fp16.onnx.part0',
      '/models/enhancer/gfpgan_v1.4_fp16.onnx.part1',
      '/models/enhancer/gfpgan_v1.4_fp16.onnx.part2',
    ],
    remoteUrl: 'https://huggingface.co/cgb/photo-restore-onnx/resolve/main/gfpgan_v1.4_fp16.onnx',
    approxBytes: 170_298_336,
    license: 'Apache-2.0',
  },
};

export interface ModelLoadProgress {
  modelId: string;
  label: string;
  loadedBytes: number;
  totalBytes: number;
  fromCache: boolean;
}

let ortInitPromise: Promise<void> | null = null;
let ortMjsBlobUrl: string | null = null;
let webGpuSupportedCache: boolean | null = null;

// Lazily held sessions (never preload heavy face models simultaneously)
const sessionCache = new Map<string, { session: ort.InferenceSession; backend: ExecutionBackend }>();
const inFlightModelBytes = new Map<string, Promise<ArrayBuffer>>();
const inFlightSessions = new Map<string, Promise<{ session: ort.InferenceSession; backend: ExecutionBackend; spec: ModelSpec }>>();
// Strictly serialize all InferenceSession.create calls so ORT never hits "multiple calls to 'initWasm()'"
let sessionCreateQueue: Promise<unknown> = Promise.resolve();

function enqueueSessionCreate<T>(task: () => Promise<T>): Promise<T> {
  const run = sessionCreateQueue.then(task, task);
  sessionCreateQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function isValidWasmBinary(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 8) return false;
  const header = new Uint8Array(buf, 0, 4);
  return header[0] === 0x00 && header[1] === 0x61 && header[2] === 0x73 && header[3] === 0x6d;
}

const ORT_VERSION = '1.24.3';
const ORT_WASM_CDN_URLS = [
  `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/ort-wasm-simd-threaded.asyncify.wasm`,
  `https://unpkg.com/onnxruntime-web@${ORT_VERSION}/dist/ort-wasm-simd-threaded.asyncify.wasm`,
];
const ORT_MJS_CDN_URL = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/ort-wasm-simd-threaded.asyncify.mjs`;

async function probeStaticBinary(url: string, expectJs: boolean): Promise<boolean> {
  try {
    const head = await fetch(url, { method: 'HEAD', credentials: 'same-origin' });
    if (!head.ok) return false;
    const ct = (head.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) return false;
    if (expectJs) {
      return ct.includes('javascript') || ct.includes('ecmascript');
    }
    return true;
  } catch {
    return false;
  }
}

async function resolveOrtWasmUrl(localWasmUrl: string): Promise<string> {
  if (import.meta.env.PROD) {
    const ok = await probeStaticBinary(localWasmUrl, false);
    if (ok) return localWasmUrl;
    return ORT_WASM_CDN_URLS[0];
  }
  return localWasmUrl;
}

async function resolveOrtMjsUrl(mjsFallbackUrl: string): Promise<string> {
  // In production builds (Vercel), prefer the real static /ort/*.mjs file when served
  // with a JavaScript MIME type so no blob: URL is needed under strict browser/CSP policies.
  if (import.meta.env.PROD) {
    if (await probeStaticBinary(mjsFallbackUrl, true)) {
      return mjsFallbackUrl;
    }
  }

  // Load the tiny 48KB MJS glue via Vite ?raw -> Blob URL so Vite dev (and hosts returning
  // application/octet-stream for .mjs) never reject dynamic import().
  try {
    const mod = await import('onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?raw');
    const rawSource = typeof mod.default === 'string' ? mod.default : '';
    if (rawSource.length > 100) {
      const patchedSource = rawSource.replaceAll(
        'import.meta.url',
        JSON.stringify(mjsFallbackUrl)
      );
      ortMjsBlobUrl = URL.createObjectURL(
        new Blob([patchedSource], { type: 'text/javascript' })
      );
      return ortMjsBlobUrl;
    }
  } catch {
    // Fall through to same-origin / CDN fetch
  }

  for (const candidate of [mjsFallbackUrl, ORT_MJS_CDN_URL]) {
    try {
      const res = await fetch(candidate, {
        credentials: candidate.startsWith(window.location.origin) ? 'same-origin' : 'omit',
        cache: 'default',
      });
      if (res.ok) {
        const text = await res.text();
        if (text.length > 100 && !text.trimStart().startsWith('<')) {
          const patchedSource = text.replaceAll(
            'import.meta.url',
            JSON.stringify(candidate)
          );
          ortMjsBlobUrl = URL.createObjectURL(
            new Blob([patchedSource], { type: 'text/javascript' })
          );
          return ortMjsBlobUrl;
        }
      }
    } catch {
      // Try next candidate
    }
  }

  return ORT_MJS_CDN_URL;
}

export function configureOrtRuntime(): Promise<void> {
  if (ortInitPromise) return ortInitPromise;

  ortInitPromise = (async () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const localWasmUrl = `${origin}/ort/ort-wasm-simd-threaded.asyncify.wasm?v=${ORT_VERSION}`;
    const localMjsUrl = `${origin}/ort/ort-wasm-simd-threaded.asyncify.mjs?v=${ORT_VERSION}`;
    const [wasmUrl, mjsUrl] = await Promise.all([
      resolveOrtWasmUrl(localWasmUrl),
      resolveOrtMjsUrl(localMjsUrl),
    ]);

    ort.env.wasm.wasmPaths = {
      wasm: wasmUrl,
      mjs: mjsUrl,
    };
    const canThread = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
    ort.env.wasm.numThreads = canThread
      ? Math.min(4, Math.max(1, navigator.hardwareConcurrency || 2))
      : 1;
    // CRITICAL for Vercel / Vite production builds: keep proxy=false so ORT does NOT try to
    // spawn the code-split AiPhotoEnhancer chunk as an "ort-wasm-proxy-worker" (which crashes
    // inside the worker on DOM imports and permanently locks initWasm() as failed).
    // The pipeline already uses small tiled inference + yieldToMain() to keep the UI responsive.
    ort.env.wasm.proxy = false;
    ort.env.logLevel = 'error';
  })().catch((err) => {
    ortInitPromise = null;
    throw err;
  });

  return ortInitPromise;
}

export async function isWebGpuAvailable(): Promise<boolean> {
  if (webGpuSupportedCache !== null) return webGpuSupportedCache;
  try {
    const nav = navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown | null> };
    };
    if (!nav?.gpu || typeof nav.gpu.requestAdapter !== 'function') {
      webGpuSupportedCache = false;
      return false;
    }
    const adapter = await nav.gpu.requestAdapter();
    webGpuSupportedCache = Boolean(adapter);
  } catch {
    webGpuSupportedCache = false;
  }
  return webGpuSupportedCache;
}

async function readFromCache(url: string): Promise<ArrayBuffer | null> {
  try {
    if (typeof caches === 'undefined') return null;
    const cache = await caches.open(CACHE_NAME);
    const match = await cache.match(url);
    if (!match || !match.ok) return null;
    const buf = await match.arrayBuffer();
    if (buf.byteLength < 10_000 || isHtmlFallbackBuffer(buf)) {
      await cache.delete(url);
      return null;
    }
    return buf;
  } catch {
    return null;
  }
}

async function writeToCache(url: string, buffer: ArrayBuffer): Promise<void> {
  try {
    if (typeof caches === 'undefined') return;
    const cache = await caches.open(CACHE_NAME);
    const res = new Response(buffer, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(buffer.byteLength),
      },
    });
    await cache.put(url, res);
  } catch {
    // Ignore storage quota / private mode failures
  }
}

async function fetchWithProgress(
  url: string,
  approxBytes: number,
  modelId: string,
  label: string,
  onProgress?: (p: ModelLoadProgress) => void,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} while downloading ${label}`);
  }

  const headerLen = Number(response.headers.get('content-length') || 0);
  const totalBytes = headerLen > 0 ? headerLen : approxBytes;

  if (!response.body || typeof response.body.getReader !== 'function') {
    const buf = await response.arrayBuffer();
    onProgress?.({ modelId, label, loadedBytes: buf.byteLength, totalBytes: buf.byteLength, fromCache: false });
    return buf;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  let lastEmit = 0;

  while (true) {
    throwIfAborted(signal);
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      const now = performance.now();
      if (now - lastEmit > 80 || loaded >= totalBytes) {
        lastEmit = now;
        onProgress?.({
          modelId,
          label,
          loadedBytes: loaded,
          totalBytes: Math.max(totalBytes, loaded),
          fromCache: false,
        });
      }
    }
  }

  const combined = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined.buffer;
}

function isHtmlFallbackBuffer(buf: ArrayBuffer): boolean {
  const head = new TextDecoder().decode(new Uint8Array(buf.slice(0, 64))).trimStart().toLowerCase();
  return head.startsWith('<!doctype') || head.startsWith('<html');
}

async function fetchPartsWithProgress(
  parts: string[],
  approxBytes: number,
  modelId: string,
  label: string,
  onProgress?: (p: ModelLoadProgress) => void,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  const loadedPerPart = parts.map(() => 0);
  const approxPartBytes = Math.ceil(approxBytes / parts.length);
  let lastEmit = 0;

  const emitCombined = (force = false) => {
    const now = performance.now();
    const totalLoaded = loadedPerPart.reduce((sum, n) => sum + n, 0);
    if (force || now - lastEmit > 80 || totalLoaded >= approxBytes) {
      lastEmit = now;
      onProgress?.({
        modelId,
        label,
        loadedBytes: totalLoaded,
        totalBytes: Math.max(approxBytes, totalLoaded),
        fromCache: false,
      });
    }
  };

  const buffers = await Promise.all(
    parts.map(async (partUrl, idx) => {
      const partBuf = await fetchWithProgress(
        partUrl,
        approxPartBytes,
        modelId,
        label,
        (p) => {
          loadedPerPart[idx] = p.loadedBytes;
          emitCombined();
        },
        signal
      );
      if (partBuf.byteLength < 10_000 || isHtmlFallbackBuffer(partBuf)) {
        throw new Error(`Bundled model part ${partUrl} is unavailable.`);
      }
      loadedPerPart[idx] = partBuf.byteLength;
      emitCombined(true);
      return partBuf;
    })
  );

  const totalLength = buffers.reduce((sum, b) => sum + b.byteLength, 0);
  const combined = new Uint8Array(totalLength);
  let offset = 0;
  for (const buf of buffers) {
    combined.set(new Uint8Array(buf), offset);
    offset += buf.byteLength;
  }
  return combined.buffer;
}

async function fetchModelBytes(
  spec: ModelSpec,
  onProgress?: (p: ModelLoadProgress) => void,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  throwIfAborted(signal);

  // 1) Check persistent browser Cache API first for instant repeat runs
  const cachedRemote = await readFromCache(spec.remoteUrl);
  if (cachedRemote && cachedRemote.byteLength > 10_000) {
    onProgress?.({
      modelId: spec.id,
      label: spec.label,
      loadedBytes: cachedRemote.byteLength,
      totalBytes: cachedRemote.byteLength,
      fromCache: true,
    });
    return cachedRemote;
  }

  // 2) Try bundled local asset first (instant & zero external download)
  if (spec.localUrl) {
    try {
      const buf = await fetchWithProgress(
        spec.localUrl,
        spec.approxBytes,
        spec.id,
        spec.label,
        onProgress,
        signal
      );
      if (buf.byteLength > 10_000 && !isHtmlFallbackBuffer(buf)) {
        await writeToCache(spec.remoteUrl, buf);
        return buf;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      // Fall through to local parts / remote Hugging Face URL
    }
  }

  // 3) Try bundled multi-part local asset (kept < 100 MB per file for Git/hosting limits)
  if (spec.localParts && spec.localParts.length > 0) {
    try {
      const buf = await fetchPartsWithProgress(
        spec.localParts,
        spec.approxBytes,
        spec.id,
        spec.label,
        onProgress,
        signal
      );
      if (buf.byteLength > 10_000) {
        await writeToCache(spec.remoteUrl, buf);
        return buf;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      // Fall through to remote Hugging Face URL
    }
  }

  // 4) Fallback: download from verified Hugging Face URL & store in browser Cache API
  const buf = await fetchWithProgress(
    spec.remoteUrl,
    spec.approxBytes,
    spec.id,
    spec.label,
    onProgress,
    signal
  );
  if (buf.byteLength < 10_000) {
    throw new Error(`Downloaded model file for ${spec.label} appears incomplete.`);
  }
  await writeToCache(spec.remoteUrl, buf);
  return buf;
}

async function loadModelBytesDeduplicated(
  spec: ModelSpec,
  onProgress?: (p: ModelLoadProgress) => void,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  // Only share the in-flight promise when caller has no abort signal that could cancel another caller
  if (!signal && inFlightModelBytes.has(spec.id)) {
    return inFlightModelBytes.get(spec.id)!;
  }
  const promise = fetchModelBytes(spec, onProgress, signal).finally(() => {
    if (inFlightModelBytes.get(spec.id) === promise) {
      inFlightModelBytes.delete(spec.id);
    }
  });
  if (!signal) {
    inFlightModelBytes.set(spec.id, promise);
  }
  return promise;
}

export async function loadOnnxSession(
  key: 'esrgan' | 'yunet' | FaceModelId,
  options: {
    preferWebGpu?: boolean;
    forceWasm?: boolean;
    onProgress?: (p: ModelLoadProgress) => void;
    signal?: AbortSignal;
  } = {}
): Promise<{ session: ort.InferenceSession; backend: ExecutionBackend; spec: ModelSpec }> {
  await configureOrtRuntime();
  const spec = ENHANCER_MODELS[key];
  const existing = sessionCache.get(spec.id);
  if (existing && (!options.forceWasm || existing.backend === 'wasm')) {
    return { session: existing.session, backend: existing.backend, spec };
  }
  if (!options.forceWasm && !options.signal && inFlightSessions.has(spec.id)) {
    return inFlightSessions.get(spec.id)!;
  }
  if (existing && options.forceWasm && existing.backend === 'webgpu') {
    sessionCache.delete(spec.id);
    try {
      await existing.session.release();
    } catch {
      // Ignore release errors
    }
  }

  const work = (async () => {
    const buffer = await loadModelBytesDeduplicated(spec, options.onProgress, options.signal);
    throwIfAborted(options.signal);

    return enqueueSessionCreate(async () => {
      throwIfAborted(options.signal);

      // Re-check cache in case a queued call already created this exact session
      const cachedNow = sessionCache.get(spec.id);
      if (cachedNow && (!options.forceWasm || cachedNow.backend === 'wasm')) {
        return { session: cachedNow.session, backend: cachedNow.backend, spec };
      }

      const tryWebGpu =
        !options.forceWasm &&
        !detectDeviceProfile().isMobile &&
        !ort.env.wasm.proxy &&
        (options.preferWebGpu ?? true) &&
        (await isWebGpuAvailable());
      const bytes = new Uint8Array(buffer);

      if (tryWebGpu) {
        try {
          const session = await ort.InferenceSession.create(bytes, {
            executionProviders: ['webgpu'],
            graphOptimizationLevel: 'all',
            logSeverityLevel: 3, // Error+ only (suppresses harmless VerifyEachNodeIsAssignedToAnEp warnings)
          });
          sessionCache.set(spec.id, { session, backend: 'webgpu' });
          return { session, backend: 'webgpu' as ExecutionBackend, spec };
        } catch (gpuErr) {
          console.warn(`[AI Enhancer] WebGPU init failed for ${spec.id}, falling back to WASM:`, gpuErr);
        }
      }

      throwIfAborted(options.signal);

      const createWasmSession = async (modelBytes: Uint8Array = bytes) => {
        const session = await ort.InferenceSession.create(modelBytes, {
          executionProviders: ['wasm'],
          graphOptimizationLevel: 'all',
          logSeverityLevel: 3,
        });
        sessionCache.set(spec.id, { session, backend: 'wasm' });
        return { session, backend: 'wasm' as ExecutionBackend, spec };
      };

      const getRetryBytes = async (): Promise<Uint8Array> =>
        bytes.byteLength > 0
          ? bytes
          : new Uint8Array(
              await loadModelBytesDeduplicated(spec, options.onProgress, options.signal)
            );

      try {
        return await createWasmSession();
      } catch (wasmErr) {
        const firstMsg = wasmErr instanceof Error ? wasmErr.message : String(wasmErr);

        // Recover cleanly if another ORT call finished initWasm() concurrently
        if (/multiple calls to ['"]?initWasm/i.test(firstMsg)) {
          await new Promise((r) => setTimeout(r, 250));
          throwIfAborted(options.signal);
          try {
            return await createWasmSession(await getRetryBytes());
          } catch (retryInitErr) {
            if (retryInitErr instanceof DOMException && retryInitErr.name === 'AbortError') {
              throw retryInitErr;
            }
          }
        }

        // Recover if proxy worker fails to spawn in a restricted environment
        if (ort.env.wasm.proxy && /worker|proxy|script source|blob|import/i.test(firstMsg)) {
          try {
            ort.env.wasm.proxy = false;
            return await createWasmSession(await getRetryBytes());
          } catch (noProxyErr) {
            if (noProxyErr instanceof DOMException && noProxyErr.name === 'AbortError') {
              throw noProxyErr;
            }
          }
        }

        // Recover automatically if a browser had a stale/corrupt cached .wasm binary or missing local /ort/*.wasm
        if (
          /null function|signature mismatch|magic word|instantiate|wasm|fetch|backend|network|mime|404/i.test(
            firstMsg
          )
        ) {
          const origin = typeof window !== 'undefined' ? window.location.origin : '';
          const localWasmUrl = `${origin}/ort/ort-wasm-simd-threaded.asyncify.wasm?v=${ORT_VERSION}`;
          const candidates = [localWasmUrl, ...ORT_WASM_CDN_URLS];
          for (const wasmUrl of candidates) {
            try {
              const isSameOrigin = wasmUrl.startsWith(origin);
              const res = await fetch(wasmUrl, {
                credentials: isSameOrigin ? 'same-origin' : 'omit',
                cache: isSameOrigin ? 'reload' : 'default',
                signal: options.signal,
              });
              if (!res.ok) continue;
              const binary = await res.arrayBuffer();
              if (!isValidWasmBinary(binary)) continue;
              ort.env.wasm.wasmBinary = binary;
              ort.env.wasm.wasmPaths = {
                wasm: wasmUrl,
                mjs:
                  typeof ort.env.wasm.wasmPaths === 'object' && ort.env.wasm.wasmPaths?.mjs
                    ? ort.env.wasm.wasmPaths.mjs
                    : ORT_MJS_CDN_URL,
              };
              return await createWasmSession(await getRetryBytes());
            } catch (retryErr) {
              if (retryErr instanceof DOMException && retryErr.name === 'AbortError') throw retryErr;
              // Try next fallback URL
            }
          }
        }

        throw new Error(`Failed to initialize ${spec.label} on WebGPU/WASM: ${firstMsg}`);
      }
    });
  })();

  if (!options.forceWasm && !options.signal) {
    inFlightSessions.set(spec.id, work);
    void work.finally(() => {
      if (inFlightSessions.get(spec.id) === work) {
        inFlightSessions.delete(spec.id);
      }
    });
  }

  return work;
}

/**
 * Quietly caches raw model bytes (YuNet, Real-ESRGAN, and selected face model)
 * sequentially in the browser Cache API without calling initWasm() concurrently
 * or compiling heavy ONNX graphs on upload.
 */
export async function preloadEnhancerModels(faceModel: FaceModelId): Promise<void> {
  try {
    await configureOrtRuntime();
    const keys: Array<'yunet' | 'esrgan' | FaceModelId> = ['yunet', 'esrgan', faceModel];
    const isMobile = detectDeviceProfile().isMobile;
    for (const key of keys) {
      const spec = ENHANCER_MODELS[key];
      if (!spec || sessionCache.has(spec.id)) continue;
      // Avoid stalling mobile devices with surprise large remote model downloads while idle;
      // large remote models download on demand when the user taps Enhance.
      const hasLocalAsset = Boolean(spec.localUrl || (spec.localParts && spec.localParts.length > 0));
      if (isMobile && spec.approxBytes > 20 * 1024 * 1024 && !hasLocalAsset) continue;
      if (isMobile && (key === 'restoreformer-int8' || key === 'gfpgan-fp16')) continue;
      const cached = await readFromCache(spec.remoteUrl);
      if (!cached) {
        await loadModelBytesDeduplicated(spec).catch(() => {});
      }
    }
  } catch {
    // Non-fatal background warm-up
  }
}

export async function isModelCached(key: 'esrgan' | 'yunet' | FaceModelId): Promise<boolean> {
  const spec = ENHANCER_MODELS[key];
  if (sessionCache.has(spec.id)) return true;
  if (spec.localUrl || (spec.localParts && spec.localParts.length > 0)) return true;
  try {
    if (typeof caches === 'undefined') return false;
    const cache = await caches.open(CACHE_NAME);
    const match = await cache.match(spec.remoteUrl);
    return Boolean(match && match.ok);
  } catch {
    return false;
  }
}

export async function releaseFaceModelSessions(keepId?: string): Promise<void> {
  for (const id of ['restoreformer-pp-int8', 'gfpgan-v1.4-fp16']) {
    if (id === keepId) continue;
    const entry = sessionCache.get(id);
    if (entry) {
      sessionCache.delete(id);
      try {
        await entry.session.release();
      } catch {
        // Ignore release errors
      }
    }
  }
}

export async function clearEnhancerModelCache(): Promise<void> {
  for (const [, entry] of sessionCache) {
    try {
      await entry.session.release();
    } catch {
      // Ignore
    }
  }
  sessionCache.clear();
  try {
    if (typeof caches !== 'undefined') {
      await caches.delete(CACHE_NAME);
    }
  } catch {
    // Ignore
  }
}
