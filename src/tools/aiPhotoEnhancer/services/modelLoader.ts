import * as ort from 'onnxruntime-web';
import {
  DEFAULT_REMOTE_MODEL_BASE,
  DEFAULT_WASM_BASE,
  MODEL_REGISTRY,
  type ExecutionBackend,
  type ModelId,
} from '../types';

const CACHE_NAME = 'ai-photo-enhancer-models-v1';
const CUSTOM_MODEL_BASE_KEY = 'ai_photo_enhancer_model_base_url';

let ortConfigured = false;
let webgpuSupportedCache: boolean | null = null;

interface LoadedSession {
  session: ort.InferenceSession;
  backend: 'webgpu' | 'wasm';
  modelId: ModelId;
}

const sessionCache = new Map<ModelId, LoadedSession>();

export function getConfiguredModelBaseUrl(): string {
  try {
    const custom = localStorage.getItem(CUSTOM_MODEL_BASE_KEY)?.trim();
    if (custom) return custom.replace(/\/+$/, '');
  } catch {
    // Ignore storage access errors
  }
  const envBase = (import.meta.env?.VITE_AI_MODEL_BASE_URL as string | undefined)?.trim();
  if (envBase) return envBase.replace(/\/+$/, '');
  return DEFAULT_REMOTE_MODEL_BASE;
}

export function setCustomModelBaseUrl(url: string): void {
  try {
    const trimmed = url.trim().replace(/\/+$/, '');
    if (!trimmed) {
      localStorage.removeItem(CUSTOM_MODEL_BASE_KEY);
    } else {
      localStorage.setItem(CUSTOM_MODEL_BASE_KEY, trimmed);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function resolveModelUrl(modelId: ModelId): string {
  const spec = MODEL_REGISTRY[modelId];
  // Prefer local bundled copy if no custom override is set
  let hasCustom = false;
  try {
    hasCustom = Boolean(localStorage.getItem(CUSTOM_MODEL_BASE_KEY)?.trim());
  } catch {
    hasCustom = false;
  }
  const hasEnv = Boolean((import.meta.env?.VITE_AI_MODEL_BASE_URL as string | undefined)?.trim());

  if (spec.localPath && !hasCustom && !hasEnv) {
    return spec.localPath;
  }
  return `${getConfiguredModelBaseUrl()}/${spec.filename}`;
}

function configureOrtEnvironment(): void {
  if (ortConfigured) return;
  ortConfigured = true;

  const envWasm = (import.meta.env?.VITE_ORT_WASM_BASE_URL as string | undefined)?.trim();
  ort.env.wasm.wasmPaths = envWasm || DEFAULT_WASM_BASE;
  ort.env.wasm.proxy = false;

  // Multi-threaded WASM requires crossOriginIsolated (COOP/COEP headers)
  const isolated = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 1;
  ort.env.wasm.numThreads = isolated ? Math.min(4, Math.max(1, cores - 1)) : 1;
  ort.env.wasm.simd = true;
}

export async function isWebGpuUsable(): Promise<boolean> {
  if (webgpuSupportedCache !== null) return webgpuSupportedCache;
  try {
    const nav = navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<{ requestDevice?: () => Promise<unknown> } | null> };
    };
    if (!nav || !nav.gpu || typeof nav.gpu.requestAdapter !== 'function') {
      webgpuSupportedCache = false;
      return false;
    }
    const adapter = await nav.gpu.requestAdapter();
    webgpuSupportedCache = Boolean(adapter);
    return webgpuSupportedCache;
  } catch {
    webgpuSupportedCache = false;
    return false;
  }
}

export interface ModelLoadProgress {
  loadedBytes: number;
  totalBytes: number;
  fromCache: boolean;
}

async function openModelCache(): Promise<Cache | null> {
  if (typeof caches === 'undefined') return null;
  try {
    return await caches.open(CACHE_NAME);
  } catch {
    return null;
  }
}

export async function getCachedModelIds(): Promise<ModelId[]> {
  const cache = await openModelCache();
  if (!cache) return [];
  const cached: ModelId[] = [];
  for (const id of Object.keys(MODEL_REGISTRY) as ModelId[]) {
    const url = resolveModelUrl(id);
    try {
      const match = await cache.match(url);
      if (match) cached.push(id);
    } catch {
      // Ignore individual cache lookup failures
    }
  }
  return cached;
}

export async function clearModelCache(): Promise<void> {
  await disposeAllSessions();
  if (typeof caches === 'undefined') return;
  try {
    await caches.delete(CACHE_NAME);
  } catch {
    // Ignore deletion errors
  }
}

async function fetchModelBytes(
  modelId: ModelId,
  signal: AbortSignal,
  onProgress?: (progress: ModelLoadProgress) => void
): Promise<Uint8Array> {
  const spec = MODEL_REGISTRY[modelId];
  const url = resolveModelUrl(modelId);
  const cache = await openModelCache();

  // Check browser Cache API first
  if (cache) {
    try {
      const cachedResp = await cache.match(url);
      if (cachedResp) {
        const buf = new Uint8Array(await cachedResp.arrayBuffer());
        if (buf.byteLength > 1000) {
          onProgress?.({ loadedBytes: buf.byteLength, totalBytes: buf.byteLength, fromCache: true });
          return buf;
        }
        await cache.delete(url);
      }
    } catch {
      // Proceed to network fetch
    }
  }

  // Fallback URL if bundled local file isn't reachable
  const candidateUrls = [url];
  if (spec.localPath && url === spec.localPath) {
    candidateUrls.push(`${DEFAULT_REMOTE_MODEL_BASE}/${spec.filename}`);
  }

  let lastErr: unknown = null;
  for (const targetUrl of candidateUrls) {
    if (signal.aborted) {
      throw new DOMException('Cancelled by user.', 'AbortError');
    }
    try {
      const res = await fetch(targetUrl, { signal, mode: 'cors' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText} while fetching ${spec.filename}`);
      }

      const contentLengthHeader = Number(res.headers.get('content-length') || '0');
      const totalBytes = contentLengthHeader > 0 ? contentLengthHeader : spec.bytes;

      let bytes: Uint8Array;
      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        let loaded = 0;

        while (true) {
          if (signal.aborted) {
            await reader.cancel().catch(() => {});
            throw new DOMException('Cancelled by user.', 'AbortError');
          }
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            loaded += value.byteLength;
            onProgress?.({ loadedBytes: loaded, totalBytes: Math.max(totalBytes, loaded), fromCache: false });
          }
        }

        bytes = new Uint8Array(loaded);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.byteLength;
        }
      } else {
        const arr = new Uint8Array(await res.arrayBuffer());
        bytes = arr;
        onProgress?.({ loadedBytes: bytes.byteLength, totalBytes: bytes.byteLength, fromCache: false });
      }

      if (bytes.byteLength < 1024) {
        throw new Error(`Downloaded file for ${spec.label} is unexpectedly small (${bytes.byteLength} bytes).`);
      }

      // Store in Cache API for instant repeat runs (skip failure if quota exceeded)
      if (cache) {
        try {
          const toCache = new Response(bytes.slice().buffer, {
            headers: {
              'Content-Type': 'application/octet-stream',
              'Content-Length': String(bytes.byteLength),
            },
          });
          await cache.put(url, toCache);
        } catch {
          // Storage quota exceeded or private browsing mode
        }
      }

      return bytes;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      lastErr = err;
    }
  }

  const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
  throw new Error(
    `Failed to load AI model "${spec.label}" (${spec.filename}). Check your internet connection or model URL setting. Details: ${msg}`
  );
}

/**
 * Lazily downloads, caches, and initializes an ONNX Runtime Web InferenceSession.
 * Prefers WebGPU acceleration and automatically falls back to WebAssembly (WASM).
 */
export async function loadModelSession(
  modelId: ModelId,
  preferredBackend: ExecutionBackend,
  signal: AbortSignal,
  onProgress?: (progress: ModelLoadProgress) => void
): Promise<LoadedSession> {
  configureOrtEnvironment();

  // Check if an existing session matches preference
  const existing = sessionCache.get(modelId);
  if (existing) {
    if (preferredBackend === 'auto' || existing.backend === preferredBackend) {
      onProgress?.({
        loadedBytes: MODEL_REGISTRY[modelId].bytes,
        totalBytes: MODEL_REGISTRY[modelId].bytes,
        fromCache: true,
      });
      return existing;
    }
    // User explicitly switched backend: dispose old session
    await disposeSession(modelId);
  }

  const modelBytes = await fetchModelBytes(modelId, signal, onProgress);

  if (signal.aborted) {
    throw new DOMException('Cancelled by user.', 'AbortError');
  }

  const canTryWebGpu = preferredBackend !== 'wasm' && (await isWebGpuUsable());
  const tryOrder: Array<'webgpu' | 'wasm'> =
    preferredBackend === 'wasm'
      ? ['wasm']
      : canTryWebGpu
        ? ['webgpu', 'wasm']
        : ['wasm'];

  let lastError: unknown = null;
  for (const backend of tryOrder) {
    try {
      const options: ort.InferenceSession.SessionOptions = {
        executionProviders: [backend],
        graphOptimizationLevel: 'all',
        enableCpuMemArena: backend === 'wasm',
        enableMemPattern: backend === 'wasm',
      };
      const session = await ort.InferenceSession.create(modelBytes, options);
      const loaded: LoadedSession = { session, backend, modelId };
      sessionCache.set(modelId, loaded);
      return loaded;
    } catch (err) {
      lastError = err;
      // Continue to WASM fallback if WebGPU fails during session compile
    }
  }

  const detail = lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(
    `Could not initialize ONNX runtime for "${MODEL_REGISTRY[modelId].label}" on this browser/device. ${detail}`
  );
}

export async function disposeSession(modelId: ModelId): Promise<void> {
  const entry = sessionCache.get(modelId);
  if (!entry) return;
  sessionCache.delete(modelId);
  try {
    await entry.session.release();
  } catch {
    // Ignore session release errors
  }
}

export async function disposeAllSessions(): Promise<void> {
  const ids = Array.from(sessionCache.keys());
  await Promise.all(ids.map((id) => disposeSession(id)));
}

export function getLoadedModelIds(): ModelId[] {
  return Array.from(sessionCache.keys());
}
