import { createCanvas } from '../utils/canvasUtils';

export interface ExportOptions {
  format: 'jpeg' | 'png';
  quality: number; // 0.7 - 1.0 for JPEG
  expectedWidth: number;
  expectedHeight: number;
  originalFileName: string;
}

function sanitizeBaseName(name: string): string {
  const base = (name || 'photo').replace(/\.[^.]+$/, '');
  const clean = base.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return clean || 'photo';
}

export async function encodeEnhancedBlob(
  sourceCanvas: HTMLCanvasElement,
  options: ExportOptions
): Promise<{ blob: Blob; filename: string; mimeType: string; width: number; height: number }> {
  let exportCanvas = sourceCanvas;
  let shouldRelease = false;

  // Final guard to guarantee exact output dimensions (e.g. 2440 × 2578 px)
  if (
    sourceCanvas.width !== options.expectedWidth ||
    sourceCanvas.height !== options.expectedHeight
  ) {
    exportCanvas = createCanvas(options.expectedWidth, options.expectedHeight);
    const ctx = exportCanvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize canvas for export.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceCanvas, 0, 0, options.expectedWidth, options.expectedHeight);
    shouldRelease = true;
  }

  const mimeType = options.format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const ext = options.format === 'jpeg' ? 'jpg' : 'png';
  const quality = options.format === 'jpeg' ? Math.max(0.7, Math.min(1, options.quality)) : undefined;

  try {
    const blob = await new Promise<Blob>((resolve, reject) => {
      exportCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error(`Failed to encode ${ext.toUpperCase()} export.`))),
        mimeType,
        quality
      );
    });

    const base = sanitizeBaseName(options.originalFileName);
    const filename = `${base}-enhanced-${exportCanvas.width}x${exportCanvas.height}.${ext}`;
    return {
      blob,
      filename,
      mimeType,
      width: exportCanvas.width,
      height: exportCanvas.height,
    };
  } finally {
    if (shouldRelease) {
      exportCanvas.width = 0;
      exportCanvas.height = 0;
    }
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Defer revoke slightly so mobile Safari/Chrome finish reading the download stream
  window.setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore cleanup errors
    }
  }, 4000);
}

export function downloadOriginalFile(file: File): void {
  triggerBlobDownload(file, file.name || 'original-photo');
}
