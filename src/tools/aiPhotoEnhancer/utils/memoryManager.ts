/**
 * Tracks temporary object URLs and releases canvas buffers deterministically
 * to prevent memory growth across repeated enhancement runs on mobile and desktop.
 */
export class MemoryManager {
  private urls = new Set<string>();

  createObjectUrl(blob: Blob): string {
    const url = URL.createObjectURL(blob);
    this.urls.add(url);
    return url;
  }

  revokeObjectUrl(url: string | null | undefined): void {
    if (!url) return;
    if (this.urls.has(url)) {
      this.urls.delete(url);
    }
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore already-revoked URLs
    }
  }

  revokeAll(): void {
    for (const url of this.urls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore cleanup errors
      }
    }
    this.urls.clear();
  }
}

export function releaseCanvas(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // Ignore detached canvas cleanup errors
  }
}

/**
 * Estimates whether allocating an intermediate RGBA canvas of width × height
 * is safe for the current browser environment.
 */
export function getSafeMaxCanvasSide(): number {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const memGb = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : 4;
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');

  if (isMobile) {
    return memGb <= 3 ? 2560 : 3840;
  }
  if (memGb <= 2) return 3072;
  if (memGb <= 4) return 4096;
  return 5600;
}

export function getSafePreScaleLongEdge(
  srcWidth: number,
  srcHeight: number,
  scaleFactor: 2 | 4,
  targetOutWidth: number,
  targetOutHeight: number,
  isUpscaleOnlyMode: boolean
): { width: number; height: number; downscaledForMemory: boolean } {
  const maxCanvasSide = getSafeMaxCanvasSide();
  const maxInputForScale = Math.floor(maxCanvasSide / scaleFactor);

  // For full-image AI 2X/4X upscale mode, allow larger input up to memory budget
  const cap = isUpscaleOnlyMode
    ? maxInputForScale
    : Math.min(
        maxInputForScale,
        Math.max(512, Math.ceil((Math.max(targetOutWidth, targetOutHeight) * 1.15) / scaleFactor))
      );

  const longest = Math.max(srcWidth, srcHeight);
  if (longest <= cap) {
    return { width: srcWidth, height: srcHeight, downscaledForMemory: false };
  }

  const ratio = cap / longest;
  return {
    width: Math.max(32, Math.round(srcWidth * ratio)),
    height: Math.max(32, Math.round(srcHeight * ratio)),
    downscaledForMemory: true,
  };
}

export function checkBrowserCapabilities(): {
  hasWebGPU: boolean;
  hasWebAssembly: boolean;
  hasCrossOriginIsolation: boolean;
  hasCacheStorage: boolean;
  estimatedMemoryGb: number | null;
  isMobile: boolean;
} {
  const nav = navigator as Navigator & { gpu?: unknown; deviceMemory?: number };
  return {
    hasWebGPU: typeof nav !== 'undefined' && 'gpu' in nav && Boolean(nav.gpu),
    hasWebAssembly: typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function',
    hasCrossOriginIsolation: typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated,
    hasCacheStorage: typeof caches !== 'undefined',
    estimatedMemoryGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    isMobile: /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || ''),
  };
}
