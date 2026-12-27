import { preloadAutoAlignDetector } from "./autoAlignCrop";
import {
  ensurePreloaded as ensureBgRemovalPreloaded,
  removeBackground as runStandaloneBgRemoval,
  type BgRemovalOptions,
} from "./bgRemoval";

let passportPreloadPromise: Promise<void> | null = null;

/**
 * Pre-warms the exact same off-thread workers, MediaPipe multiclass detector,
 * server MODNet warmup, and BlazeFace auto-aligner used by the standalone
 * AI Background Remover so Passport Photo Maker runs at full speed immediately.
 */
export function preloadPassportSegmentation(): Promise<void> {
  if (passportPreloadPromise) return passportPreloadPromise;
  passportPreloadPromise = (async () => {
    try {
      await Promise.allSettled([
        ensureBgRemovalPreloaded(),
        preloadAutoAlignDetector().catch(() => null),
      ]);
    } catch {
      // Non-fatal warmup error
    }
  })();
  return passportPreloadPromise;
}

export interface PassportBgRemovalExtras {
  onRefinedBlob?: (blob: Blob) => void;
}

/**
 * Delegates directly to the standalone high-speed 3-model AI Background Remover
 * pipeline (off-thread Web Workers, single-readback cap, fp32 MODNet @ 384px +
 * MediaPipe Stage 1 <1s, mobile EXIF & collapsed-mask rescue, cached solid-color
 * compositing, and silent Stage 2 RMBG-1.4 refinement via onRefinedBlob).
 */
export async function removePassportBackground(
  imageInput: string | File | Blob | HTMLCanvasElement,
  onProgress?: (status: string) => void,
  forceWhiteBackground = false,
  highPrecisionBoundary = false,
  options: BgRemovalOptions = {},
  extras: PassportBgRemovalExtras = {}
): Promise<Blob> {
  const mergedOptions: BgRemovalOptions = {
    ...options,
    onRefinedBlob: extras.onRefinedBlob ?? options.onRefinedBlob,
  };

  return await runStandaloneBgRemoval(
    imageInput,
    onProgress,
    forceWhiteBackground,
    highPrecisionBoundary,
    mergedOptions
  );
}
