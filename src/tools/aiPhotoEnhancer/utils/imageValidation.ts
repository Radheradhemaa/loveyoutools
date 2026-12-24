const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const ALLOWED_EXTENSIONS = /\.(jpe?g|png|webp)$/i;

export const MAX_FILE_SIZE_BYTES = 35 * 1024 * 1024; // 35 MB hard guard
export const WARN_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB warning
export const MAX_IMAGE_DIMENSION = 12000; // px hard guard
export const MIN_IMAGE_DIMENSION = 32; // px hard guard

export interface ValidationResult {
  valid: boolean;
  error?: string;
  warning?: string;
  detectedMime?: string;
}

/**
 * Inspects file magic bytes to guard against renamed/corrupted non-image files.
 */
async function sniffImageMime(file: File): Promise<string | null> {
  try {
    const header = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    if (header.length < 12) return null;

    // JPEG: FF D8 FF
    if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
      return 'image/jpeg';
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      header[0] === 0x89 &&
      header[1] === 0x50 &&
      header[2] === 0x4e &&
      header[3] === 0x47 &&
      header[4] === 0x0d &&
      header[5] === 0x0a &&
      header[6] === 0x1a &&
      header[7] === 0x0a
    ) {
      return 'image/png';
    }

    // WEBP: "RIFF"...."WEBP"
    const isRiff =
      header[0] === 0x52 &&
      header[1] === 0x49 &&
      header[2] === 0x46 &&
      header[3] === 0x46;
    const isWebp =
      header[8] === 0x57 &&
      header[9] === 0x45 &&
      header[10] === 0x42 &&
      header[11] === 0x50;
    if (isRiff && isWebp) {
      return 'image/webp';
    }

    return null;
  } catch {
    return null;
  }
}

export async function validateImageFile(file: File): Promise<ValidationResult> {
  if (!file) {
    return { valid: false, error: 'No image file was provided.' };
  }

  if (file.size === 0) {
    return { valid: false, error: 'The selected file is empty (0 bytes).' };
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `File is too large (${mb} MB). Maximum supported file size is 35 MB to protect browser memory.`,
    };
  }

  const mimeOk = ALLOWED_MIME_TYPES.has((file.type || '').toLowerCase());
  const extOk = ALLOWED_EXTENSIONS.test(file.name || '');

  const sniffed = await sniffImageMime(file);
  if (!sniffed) {
    if (!mimeOk && !extOk) {
      return {
        valid: false,
        error: 'Unsupported file format. Please upload a JPG, JPEG, PNG, or WEBP image.',
      };
    }
    return {
      valid: false,
      error: 'This file appears corrupted or is not a valid JPG, PNG, or WEBP image.',
    };
  }

  let warning: string | undefined;
  if (file.size > WARN_FILE_SIZE_BYTES) {
    warning = `Large file (${(file.size / (1024 * 1024)).toFixed(1)} MB) — processing may take longer on mobile devices.`;
  }

  return { valid: true, detectedMime: sniffed, warning };
}

export function validateImageDimensions(width: number, height: number): ValidationResult {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { valid: false, error: 'Image dimensions could not be decoded. The file may be corrupted.' };
  }

  if (width < MIN_IMAGE_DIMENSION || height < MIN_IMAGE_DIMENSION) {
    return {
      valid: false,
      error: `Image is too small (${width} × ${height} px). Minimum size is ${MIN_IMAGE_DIMENSION} × ${MIN_IMAGE_DIMENSION} px.`,
    };
  }

  if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
    return {
      valid: false,
      error: `Image resolution (${width} × ${height} px) exceeds the safe browser limit of ${MAX_IMAGE_DIMENSION} px per side.`,
    };
  }

  const megapixels = (width * height) / 1_000_000;
  let warning: string | undefined;
  if (megapixels > 18) {
    warning = `Very high-resolution source (${megapixels.toFixed(1)} MP). The tool will optimize tile sizing automatically to prevent browser memory crashes.`;
  }

  return { valid: true, warning };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
