import type { ExecutionBackend } from '../types';

export interface DeviceProfile {
  isMobile: boolean;
  deviceMemoryGb: number;
  hardwareConcurrency: number;
  isLowMemory: boolean;
}

export function detectDeviceProfile(): DeviceProfile {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const nav = navigator as Navigator & { deviceMemory?: number };
  const deviceMemoryGb = typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : isMobile ? 4 : 8;
  const hardwareConcurrency = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
  const isLowMemory = isMobile || deviceMemoryGb <= 4;
  return { isMobile, deviceMemoryGb, hardwareConcurrency, isLowMemory };
}

/**
 * Picks fast, OOM-safe tile & overlap dimensions for Real-ESRGAN ONNX inference.
 */
export function getSafeTileConfig(backend: ExecutionBackend): {
  tileSize: number;
  overlap: number;
  maxBaseDim: number;
} {
  const profile = detectDeviceProfile();
  if (backend === 'webgpu') {
    if (profile.isMobile) {
      return { tileSize: 96, overlap: 12, maxBaseDim: 960 };
    }
    return { tileSize: 160, overlap: 16, maxBaseDim: 1408 };
  }
  // WASM fallback: keep tiles smaller so each tile runs quickly without browser watchdog kills
  if (profile.isLowMemory) {
    return { tileSize: 64, overlap: 8, maxBaseDim: 680 };
  }
  return { tileSize: 96, overlap: 12, maxBaseDim: 896 };
}

export function releaseCanvas(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // Ignore release errors
  }
}

export class ObjectUrlTracker {
  private urls = new Set<string>();

  track(url: string): string {
    if (url && url.startsWith('blob:')) {
      this.urls.add(url);
    }
    return url;
  }

  revoke(url: string | null | undefined): void {
    if (!url || !url.startsWith('blob:')) return;
    if (this.urls.has(url)) {
      this.urls.delete(url);
    }
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore revoke errors
    }
  }

  revokeAll(): void {
    for (const url of this.urls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore revoke errors
      }
    }
    this.urls.clear();
  }
}

export function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Enhancement cancelled by user.', 'AbortError');
  }
}
