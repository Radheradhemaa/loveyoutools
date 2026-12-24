export interface ExportResult {
  blob: Blob;
  url: string;
  width: number;
  height: number;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
}

function buildFileName(originalName: string, suffix: string, ext: string): string {
  const cleanBase = (originalName || 'photo')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'photo';
  return `${cleanBase}_${suffix}.${ext}`;
}

export function canvasToBlobAsync(
  canvas: HTMLCanvasElement,
  mimeType: 'image/jpeg' | 'image/png',
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error(`Browser failed to encode ${mimeType}.`));
          return;
        }
        resolve(blob);
      },
      mimeType,
      mimeType === 'image/jpeg' ? quality : undefined
    );
  });
}

export async function exportEnhancedImage(
  canvas: HTMLCanvasElement,
  format: 'jpg' | 'png',
  originalName: string,
  expectedWidth: number,
  expectedHeight: number
): Promise<ExportResult> {
  if (canvas.width !== expectedWidth || canvas.height !== expectedHeight) {
    throw new Error(
      `Output resolution mismatch: expected ${expectedWidth}×${expectedHeight}, got ${canvas.width}×${canvas.height}.`
    );
  }

  const mimeType = format === 'jpg' ? 'image/jpeg' : 'image/png';
  const ext = format === 'jpg' ? 'jpg' : 'png';
  const blob = await canvasToBlobAsync(canvas, mimeType, format === 'jpg' ? 0.95 : 1);
  const url = URL.createObjectURL(blob);
  const fileName = buildFileName(
    originalName,
    `enhanced_${canvas.width}x${canvas.height}`,
    ext
  );

  return {
    blob,
    url,
    width: canvas.width,
    height: canvas.height,
    mimeType,
    fileName,
    sizeBytes: blob.size,
  };
}

export function triggerDownload(url: string, fileName: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
