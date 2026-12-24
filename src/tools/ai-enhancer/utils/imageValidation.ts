import type { SourceImageInfo } from '../types';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const ALLOWED_EXTENSIONS = /\.(jpe?g|png|webp)$/i;

export const MAX_FILE_SIZE_BYTES = 35 * 1024 * 1024; // 35 MB
export const MAX_SAFE_DIMENSION = 8192;
export const WARN_LARGE_PIXELS = 16_000_000; // >16 MP

export interface ImageValidationResult {
  valid: boolean;
  error?: string;
  warning?: string;
}

export function validateImageFile(file: File): ImageValidationResult {
  const mime = (file.type || '').toLowerCase();
  const hasValidMime = ALLOWED_MIME_TYPES.has(mime);
  const hasValidExt = ALLOWED_EXTENSIONS.test(file.name || '');

  if (!hasValidMime && !hasValidExt) {
    return {
      valid: false,
      error: 'Unsupported format. Please upload a JPG, JPEG, PNG, or WEBP image.',
    };
  }

  if (file.size === 0) {
    return {
      valid: false,
      error: 'The selected file is empty or unreadable.',
    };
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      error: `Image is too large (${formatBytes(file.size)}). Maximum allowed size is ${formatBytes(MAX_FILE_SIZE_BYTES)}.`,
    };
  }

  return { valid: true };
}

/**
 * Decodes an image file strictly on-device while respecting EXIF orientation.
 */
export async function decodeImageFile(file: File): Promise<{
  canvas: HTMLCanvasElement;
  info: SourceImageInfo;
  warning?: string;
}> {
  const validation = validateImageFile(file);
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid image file.');
  }

  let width = 0;
  let height = 0;
  let warning: string | undefined;
  const objectUrl = URL.createObjectURL(file);
  const canvas = document.createElement('canvas');

  try {
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      });
      width = bitmap.width;
      height = bitmap.height;

      if (width <= 0 || height <= 0) {
        bitmap.close();
        throw new Error('Corrupted image: invalid dimensions.');
      }

      if (width > MAX_SAFE_DIMENSION || height > MAX_SAFE_DIMENSION) {
        const scale = MAX_SAFE_DIMENSION / Math.max(width, height);
        const tw = Math.max(1, Math.round(width * scale));
        const th = Math.max(1, Math.round(height * scale));
        canvas.width = tw;
        canvas.height = th;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          bitmap.close();
          throw new Error('Could not initialize 2D canvas context.');
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, tw, th);
        bitmap.close();
        warning = `Very large image (${width}×${height}) was pre-scaled to ${tw}×${th} to prevent browser memory issues.`;
        width = tw;
        height = th;
      } else {
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          bitmap.close();
          throw new Error('Could not initialize 2D canvas context.');
        }
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
      }
    } else {
      const img = await loadHtmlImage(objectUrl);
      width = img.naturalWidth;
      height = img.naturalHeight;
      if (width <= 0 || height <= 0) {
        throw new Error('Corrupted image: invalid dimensions.');
      }
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not initialize 2D canvas context.');
      ctx.drawImage(img, 0, 0);
    }
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    const msg = err instanceof Error ? err.message : 'Could not decode image file.';
    throw new Error(msg.includes('Corrupted') ? msg : 'Unable to read this image. The file may be corrupted or unsupported.');
  }

  if (width * height > WARN_LARGE_PIXELS && !warning) {
    warning = `High-resolution image (${width}×${height}). Tile-based processing will be used to protect device memory.`;
  }

  const info: SourceImageInfo = {
    file,
    objectUrl,
    width,
    height,
    fileSizeBytes: file.size,
    mimeType: file.type || 'image/jpeg',
    name: file.name || 'photo.jpg',
  };

  return { canvas, info, warning };
}

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image decoding failed.'));
    img.src = url;
  });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatElapsed(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}
