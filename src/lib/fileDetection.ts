/**
 * Real reusable File Detection Engine for Smart File Assistant.
 * Inspects file signature / magic bytes, actual file structure (ZIP entries, PDF header,
 * JSON/XML parsing, image alpha/dimensions, audio/video metadata) rather than trusting
 * file extensions alone.
 */

export type FileCategory =
  | 'image'
  | 'pdf'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'data'
  | 'archive'
  | 'audio'
  | 'video'
  | 'unsupported';

export type DetectedFormat =
  | 'jpg'
  | 'png'
  | 'webp'
  | 'gif'
  | 'bmp'
  | 'svg'
  | 'heic'
  | 'pdf'
  | 'doc'
  | 'docx'
  | 'xls'
  | 'xlsx'
  | 'csv'
  | 'ppt'
  | 'pptx'
  | 'txt'
  | 'rtf'
  | 'json'
  | 'xml'
  | 'zip'
  | 'mp3'
  | 'wav'
  | 'ogg'
  | 'mp4'
  | 'mov'
  | 'webm'
  | 'unknown';

export interface ArchiveEntryInfo {
  name: string;
  size: number;
  dir: boolean;
  suspicious: boolean;
}

export interface DetectedFileMetadata {
  // Image
  width?: number;
  height?: number;
  aspectRatio?: string;
  hasTransparency?: boolean;
  colorMode?: string;
  // PDF
  pageCount?: number;
  pageWidthPt?: number;
  pageHeightPt?: number;
  pageWidthMm?: number;
  pageHeightMm?: number;
  isEncrypted?: boolean;
  hasText?: boolean;
  pdfTitle?: string;
  pdfAuthor?: string;
  // Audio / Video
  durationSec?: number;
  sampleRate?: number;
  channels?: number;
  frameRate?: number;
  codecPlayable?: boolean;
  // Document / Data
  lineCount?: number;
  wordCount?: number;
  rowCount?: number;
  columnCount?: number;
  jsonKeys?: number;
  jsonType?: string;
  textPreview?: string;
  docxImages?: number;
  // Archive
  archiveEntryCount?: number;
  archiveUncompressedSize?: number;
  archiveEntries?: ArchiveEntryInfo[];
  hasSuspiciousEntries?: boolean;
}

export interface DetectedFile {
  id: string;
  file: File;
  name: string;
  extension: string;
  declaredMime: string;
  format: DetectedFormat;
  formatLabel: string;
  category: FileCategory;
  size: number;
  detectedBy: 'magic-bytes' | 'structure' | 'content-parse' | 'extension-fallback';
  signatureHex: string;
  extensionMismatch: boolean;
  mismatchNote?: string;
  supported: boolean;
  previewUrl?: string;
  metadata: DetectedFileMetadata;
  error?: string;
  warning?: string;
  detectedAt: number;
  source: 'upload' | 'processed';
  originName?: string;
}

export const MAX_FILE_SIZE_BYTES: Record<FileCategory, number> = {
  image: 50 * 1024 * 1024,
  pdf: 100 * 1024 * 1024,
  document: 50 * 1024 * 1024,
  spreadsheet: 30 * 1024 * 1024,
  presentation: 60 * 1024 * 1024,
  data: 25 * 1024 * 1024,
  archive: 100 * 1024 * 1024,
  audio: 100 * 1024 * 1024,
  video: 250 * 1024 * 1024,
  unsupported: 50 * 1024 * 1024,
};

export const SUPPORTED_EXTENSIONS = new Set([
  'jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg', 'heic', 'heif',
  'pdf',
  'doc', 'docx', 'xls', 'xlsx', 'csv', 'ppt', 'pptx', 'txt', 'rtf', 'json', 'xml',
  'zip',
  'mp3', 'wav', 'ogg',
  'mp4', 'mov', 'webm',
]);

export const FORMAT_LABELS: Record<DetectedFormat, string> = {
  jpg: 'JPEG Image',
  png: 'PNG Image',
  webp: 'WebP Image',
  gif: 'GIF Image',
  bmp: 'BMP Image',
  svg: 'SVG Vector Image',
  heic: 'HEIC / HEIF Image',
  pdf: 'PDF Document',
  doc: 'Word Document (DOC)',
  docx: 'Word Document (DOCX)',
  xls: 'Excel Workbook (XLS)',
  xlsx: 'Excel Workbook (XLSX)',
  csv: 'CSV Spreadsheet',
  ppt: 'PowerPoint Presentation (PPT)',
  pptx: 'PowerPoint Presentation (PPTX)',
  txt: 'Plain Text Document',
  rtf: 'Rich Text Document (RTF)',
  json: 'JSON Data File',
  xml: 'XML Document',
  zip: 'ZIP Archive',
  mp3: 'MP3 Audio',
  wav: 'WAV Audio',
  ogg: 'OGG Audio',
  mp4: 'MP4 Video',
  mov: 'QuickTime Video (MOV)',
  webm: 'WebM Video',
  unknown: 'Unrecognized Format',
};

const DANGEROUS_EXT_REGEX = /\.(exe|dll|bat|cmd|ps1|vbs|vbe|scr|msi|com|sh|php|jsp|asp|aspx|jar|hta)$/i;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${idx === 0 ? Math.round(val) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function getAspectRatioLabel(w: number, h: number): string {
  if (!w || !h) return '—';
  const d = gcd(w, h);
  const rw = Math.round(w / d);
  const rh = Math.round(h / d);
  if (rw <= 25 && rh <= 25) return `${rw}:${rh}`;
  return `${(w / h).toFixed(2)}:1`;
}

function getExtension(name: string): string {
  const parts = (name || '').toLowerCase().split('.');
  return parts.length > 1 ? parts.pop() || '' : '';
}

function extToCanonicalFormat(ext: string): DetectedFormat {
  if (ext === 'jpeg' || ext === 'jpg') return 'jpg';
  if (ext === 'heif' || ext === 'heic') return 'heic';
  const valid: DetectedFormat[] = [
    'png', 'webp', 'gif', 'bmp', 'svg', 'pdf', 'doc', 'docx',
    'xls', 'xlsx', 'csv', 'ppt', 'pptx', 'txt', 'rtf', 'json',
    'xml', 'zip', 'mp3', 'wav', 'ogg', 'mp4', 'mov', 'webm',
  ];
  return valid.includes(ext as DetectedFormat) ? (ext as DetectedFormat) : 'unknown';
}

export function getCategoryForFormat(format: DetectedFormat): FileCategory {
  switch (format) {
    case 'jpg':
    case 'png':
    case 'webp':
    case 'gif':
    case 'bmp':
    case 'svg':
    case 'heic':
      return 'image';
    case 'pdf':
      return 'pdf';
    case 'doc':
    case 'docx':
    case 'txt':
    case 'rtf':
      return 'document';
    case 'xls':
    case 'xlsx':
    case 'csv':
      return 'spreadsheet';
    case 'ppt':
    case 'pptx':
      return 'presentation';
    case 'json':
    case 'xml':
      return 'data';
    case 'zip':
      return 'archive';
    case 'mp3':
    case 'wav':
    case 'ogg':
      return 'audio';
    case 'mp4':
    case 'mov':
    case 'webm':
      return 'video';
    default:
      return 'unsupported';
  }
}

function bytesToAscii(bytes: Uint8Array, start = 0, len = bytes.length): string {
  let out = '';
  const end = Math.min(bytes.length, start + len);
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array, maxLen = 8): string {
  return Array.from(bytes.slice(0, maxLen))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(' ');
}

function isLikelyPrintableText(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return true;
  let suspicious = 0;
  const sampleLen = Math.min(bytes.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i];
    if (b === 0) return false; // NUL byte => binary file
    if (b < 0x09 || (b > 0x0d && b < 0x20)) suspicious++;
  }
  return suspicious / sampleLen < 0.03;
}

function startsWithBytes(bytes: Uint8Array, sig: number[]): boolean {
  if (bytes.length < sig.length) return false;
  for (let i = 0; i < sig.length; i++) {
    if (bytes[i] !== sig[i]) return false;
  }
  return true;
}

function looksLikeCsv(text: string): boolean {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 8);
  if (lines.length < 2) return false;
  const delimiters = [',', ';', '\t'];
  for (const delim of delimiters) {
    const counts = lines.map((line) => line.split(delim).length);
    if (counts[0] >= 2 && counts.every((c) => Math.abs(c - counts[0]) <= 1)) {
      return true;
    }
  }
  return false;
}

async function inspectZipOfficeFormat(file: File): Promise<{
  format: DetectedFormat;
  metadata: DetectedFileMetadata;
}> {
  const JSZip = (await import('jszip')).default;
  const buf = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buf);
  const names = Object.keys(zip.files);

  if (names.some((n) => n.startsWith('word/document.xml'))) {
    const imgCount = names.filter((n) => /^word\/media\//i.test(n)).length;
    return { format: 'docx', metadata: { docxImages: imgCount, archiveEntryCount: names.length } };
  }
  if (names.some((n) => n.startsWith('xl/workbook.xml'))) {
    return { format: 'xlsx', metadata: { archiveEntryCount: names.length } };
  }
  if (names.some((n) => n.startsWith('ppt/presentation.xml'))) {
    return { format: 'pptx', metadata: { archiveEntryCount: names.length } };
  }

  let totalSize = 0;
  let hasSuspicious = false;
  const entries: ArchiveEntryInfo[] = [];

  for (const name of names) {
    const obj = zip.files[name];
    // Access internal uncompressed size safely if available
    const meta = (obj as unknown as { _data?: { uncompressedSize?: number } })._data;
    const size = typeof meta?.uncompressedSize === 'number' ? meta.uncompressedSize : 0;
    totalSize += size;
    const isSuspicious =
      DANGEROUS_EXT_REGEX.test(name) ||
      name.includes('../') ||
      name.includes('..\\') ||
      name.startsWith('/');
    if (isSuspicious) hasSuspicious = true;
    if (entries.length < 100) {
      entries.push({ name, size, dir: obj.dir, suspicious: isSuspicious });
    }
  }

  return {
    format: 'zip',
    metadata: {
      archiveEntryCount: names.filter((n) => !zip.files[n].dir).length,
      archiveUncompressedSize: totalSize,
      archiveEntries: entries,
      hasSuspiciousEntries: hasSuspicious,
    },
  };
}

async function detectImageMetadata(file: File, format: DetectedFormat): Promise<{
  metadata: DetectedFileMetadata;
  previewUrl?: string;
  warning?: string;
}> {
  const url = URL.createObjectURL(file);
  if (format === 'heic') {
    // Test whether this browser can decode HEIC natively
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        resolve({
          previewUrl: url,
          metadata: {
            width: img.naturalWidth,
            height: img.naturalHeight,
            aspectRatio: getAspectRatioLabel(img.naturalWidth, img.naturalHeight),
            colorMode: 'HEIF / RGB',
          },
        });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve({
          metadata: { colorMode: 'HEIC / HEIF' },
          warning:
            'Your current browser cannot natively decode HEIC/HEIF images. Safari on macOS/iOS supports HEIC natively; on Chrome/Android, convert the file to JPG or PNG first.',
        });
      };
      img.src = url;
    });
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      let hasTransparency = false;
      let colorMode = format === 'svg' ? 'Vector (SVG)' : 'RGB';

      if (format === 'png' || format === 'webp' || format === 'gif' || format === 'svg') {
        try {
          const sampleSize = 64;
          const canvas = document.createElement('canvas');
          canvas.width = sampleSize;
          canvas.height = sampleSize;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
            const data = ctx.getImageData(0, 0, sampleSize, sampleSize).data;
            for (let i = 3; i < data.length; i += 4) {
              if (data[i] < 250) {
                hasTransparency = true;
                break;
              }
            }
            colorMode = hasTransparency ? 'RGBA (with transparency)' : format === 'svg' ? 'Vector (SVG)' : 'RGB';
          }
        } catch {
          // Ignore tainted canvas errors
        }
      }

      resolve({
        previewUrl: url,
        metadata: {
          width: w,
          height: h,
          aspectRatio: getAspectRatioLabel(w, h),
          hasTransparency,
          colorMode,
        },
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({
        metadata: {},
        warning: 'Image header matched, but the image could not be rendered. It may be corrupted.',
      });
    };
    img.src = url;
  });
}

async function detectPdfMetadata(file: File): Promise<{
  metadata: DetectedFileMetadata;
  previewUrl?: string;
  warning?: string;
}> {
  const buf = await file.arrayBuffer();
  let isEncrypted = false;
  let pageCount: number | undefined;
  let pageWidthPt: number | undefined;
  let pageHeightPt: number | undefined;
  let hasText: boolean | undefined;
  let pdfTitle: string | undefined;
  let pdfAuthor: string | undefined;
  let previewUrl: string | undefined;
  let warning: string | undefined;

  // Quick encryption flag check in raw bytes
  const rawHead = bytesToAscii(new Uint8Array(buf.slice(0, Math.min(buf.byteLength, 200000))));
  if (/\/Encrypt\b/.test(rawHead)) {
    isEncrypted = true;
  }

  try {
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
    const task = pdfjsLib.getDocument({
      data: buf.slice(0),
      cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/cmaps/`,
      cMapPacked: true,
    });
    const pdf = await task.promise;
    pageCount = pdf.numPages;

    const firstPage = await pdf.getPage(1);
    const vp = firstPage.getViewport({ scale: 1 });
    pageWidthPt = Math.round(vp.width);
    pageHeightPt = Math.round(vp.height);

    // Text availability check on page 1
    try {
      const tc = await firstPage.getTextContent();
      hasText = tc.items.some((it) => 'str' in it && it.str.trim().length > 0);
    } catch {
      hasText = undefined;
    }

    // Metadata
    try {
      const meta = await pdf.getMetadata();
      const info = meta.info as Record<string, unknown> | undefined;
      if (info?.Title && typeof info.Title === 'string') pdfTitle = info.Title;
      if (info?.Author && typeof info.Author === 'string') pdfAuthor = info.Author;
    } catch {
      // Ignore metadata errors
    }

    // First-page thumbnail
    try {
      const maxThumbW = 320;
      const scale = Math.min(1, maxThumbW / Math.max(1, vp.width));
      const tvp = firstPage.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(tvp.width));
      canvas.height = Math.max(1, Math.round(tvp.height));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await firstPage.render({ canvasContext: ctx, viewport: tvp, canvas }).promise;
        previewUrl = canvas.toDataURL('image/jpeg', 0.82);
      }
    } catch {
      // Thumbnail failure is non-fatal
    }

    await pdf.destroy();
  } catch (err: unknown) {
    const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
    if (/Password/i.test(msg)) {
      isEncrypted = true;
      warning = 'This PDF is password-protected. Unlock it with its password in a PDF tool before converting or editing.';
    } else if (!warning) {
      warning = 'Could not read all PDF internals. The file may be damaged or use an unsupported encryption scheme.';
    }
  }

  return {
    metadata: {
      pageCount,
      pageWidthPt,
      pageHeightPt,
      pageWidthMm: pageWidthPt ? Math.round((pageWidthPt / 72) * 25.4) : undefined,
      pageHeightMm: pageHeightPt ? Math.round((pageHeightPt / 72) * 25.4) : undefined,
      isEncrypted,
      hasText,
      pdfTitle,
      pdfAuthor,
    },
    previewUrl,
    warning,
  };
}

function detectAudioMetadata(file: File): Promise<{
  metadata: DetectedFileMetadata;
  warning?: string;
}> {
  const url = URL.createObjectURL(file);
  return new Promise((resolve) => {
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    const timer = window.setTimeout(() => {
      URL.revokeObjectURL(url);
      resolve({ metadata: { codecPlayable: false } });
    }, 4500);

    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const durationSec = Number.isFinite(audio.duration) ? audio.duration : undefined;
      URL.revokeObjectURL(url);
      resolve({
        metadata: {
          durationSec,
          codecPlayable: true,
        },
      });
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve({
        metadata: { codecPlayable: false },
        warning: 'Browser could not decode this audio codec directly for preview.',
      });
    };
    audio.src = url;
  });
}

function detectVideoMetadata(file: File): Promise<{
  metadata: DetectedFileMetadata;
  previewUrl?: string;
  warning?: string;
}> {
  const url = URL.createObjectURL(file);
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let finished = false;
    const finish = (res: { metadata: DetectedFileMetadata; previewUrl?: string; warning?: string }) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      video.src = '';
      URL.revokeObjectURL(url);
      resolve(res);
    };

    const timer = window.setTimeout(() => {
      finish({ metadata: { codecPlayable: false }, warning: 'Video metadata preview timed out.' });
    }, 5500);

    video.onloadedmetadata = () => {
      const durationSec = Number.isFinite(video.duration) ? video.duration : undefined;
      const width = video.videoWidth || undefined;
      const height = video.videoHeight || undefined;

      if (!width || !height) {
        finish({
          metadata: { durationSec, codecPlayable: false },
          warning: 'This video codec cannot be decoded visually by your browser.',
        });
        return;
      }

      const captureTime = durationSec && durationSec > 0.5 ? Math.min(0.5, durationSec * 0.1) : 0;
      const grab = () => {
        let previewUrl: string | undefined;
        try {
          const maxW = 360;
          const scale = Math.min(1, maxW / width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(width * scale));
          canvas.height = Math.max(1, Math.round(height * scale));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            previewUrl = canvas.toDataURL('image/jpeg', 0.8);
          }
        } catch {
          // Non-fatal
        }
        finish({
          previewUrl,
          metadata: {
            durationSec,
            width,
            height,
            aspectRatio: getAspectRatioLabel(width, height),
            codecPlayable: true,
          },
        });
      };

      video.onseeked = grab;
      video.onerror = grab;
      try {
        video.currentTime = captureTime;
      } catch {
        grab();
      }
    };

    video.onerror = () => {
      finish({
        metadata: { codecPlayable: false },
        warning: 'Browser could not decode this video format/codec for preview.',
      });
    };
    video.src = url;
  });
}

async function detectTextOrDataMetadata(
  file: File,
  format: DetectedFormat
): Promise<{ metadata: DetectedFileMetadata; warning?: string }> {
  const MAX_READ = 2 * 1024 * 1024;
  const text = await file.slice(0, MAX_READ).text();
  const lines = text.split(/\r?\n/);
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const preview = text.slice(0, 1200);
  const metadata: DetectedFileMetadata = {
    lineCount: lines.length,
    wordCount: words,
    textPreview: preview,
  };
  let warning: string | undefined;

  if (format === 'json') {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        metadata.jsonType = 'Array';
        metadata.rowCount = parsed.length;
        if (parsed[0] && typeof parsed[0] === 'object' && !Array.isArray(parsed[0])) {
          metadata.jsonKeys = Object.keys(parsed[0]).length;
        }
      } else if (parsed && typeof parsed === 'object') {
        metadata.jsonType = 'Object';
        metadata.jsonKeys = Object.keys(parsed).length;
      } else {
        metadata.jsonType = typeof parsed;
      }
    } catch {
      warning = 'File has a JSON extension/syntax but contains invalid JSON.';
    }
  } else if (format === 'csv') {
    const nonEmpty = lines.filter((l) => l.trim().length > 0);
    metadata.rowCount = Math.max(0, nonEmpty.length - 1);
    const first = nonEmpty[0] || '';
    const delim = first.includes('\t') ? '\t' : first.includes(';') && !first.includes(',') ? ';' : ',';
    metadata.columnCount = first ? first.split(delim).length : 0;
  }

  return { metadata, warning };
}

/**
 * Main entry point: genuinely inspects a File's magic bytes, internal structure,
 * and media/document properties.
 */
export async function detectUploadedFile(
  file: File,
  options?: { source?: 'upload' | 'processed'; originName?: string }
): Promise<DetectedFile> {
  const id = `f_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const ext = getExtension(file.name);
  const extFormat = extToCanonicalFormat(ext);
  const headerBuf = await file.slice(0, 4096).arrayBuffer();
  const header = new Uint8Array(headerBuf);
  const signatureHex = bytesToHex(header, 8);

  let format: DetectedFormat = 'unknown';
  let detectedBy: DetectedFile['detectedBy'] = 'extension-fallback';
  let metadata: DetectedFileMetadata = {};
  let previewUrl: string | undefined;
  let warning: string | undefined;

  // 1. Magic byte signature inspection
  if (startsWithBytes(header, [0xff, 0xd8, 0xff])) {
    format = 'jpg';
    detectedBy = 'magic-bytes';
  } else if (startsWithBytes(header, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    format = 'png';
    detectedBy = 'magic-bytes';
  } else if (bytesToAscii(header, 0, 6) === 'GIF87a' || bytesToAscii(header, 0, 6) === 'GIF89a') {
    format = 'gif';
    detectedBy = 'magic-bytes';
  } else if (bytesToAscii(header, 0, 4) === 'RIFF' && bytesToAscii(header, 8, 4) === 'WEBP') {
    format = 'webp';
    detectedBy = 'magic-bytes';
  } else if (bytesToAscii(header, 0, 2) === 'BM') {
    format = 'bmp';
    detectedBy = 'magic-bytes';
  } else if (bytesToAscii(header, 0, 5) === '%PDF-') {
    format = 'pdf';
    detectedBy = 'magic-bytes';
  } else if (bytesToAscii(header, 0, 4) === 'RIFF' && bytesToAscii(header, 8, 4) === 'WAVE') {
    format = 'wav';
    detectedBy = 'magic-bytes';
  } else if (bytesToAscii(header, 0, 4) === 'OggS') {
    format = 'ogg';
    detectedBy = 'magic-bytes';
  } else if (
    bytesToAscii(header, 0, 3) === 'ID3' ||
    (header.length >= 2 && header[0] === 0xff && (header[1] & 0xe0) === 0xe0 && (header[1] & 0x06) !== 0)
  ) {
    format = 'mp3';
    detectedBy = 'magic-bytes';
  } else if (startsWithBytes(header, [0x1a, 0x45, 0xdf, 0xa3])) {
    const headAscii = bytesToAscii(header, 0, 64).toLowerCase();
    if (headAscii.includes('webm') || ext === 'webm') {
      format = 'webm';
      detectedBy = 'magic-bytes';
    }
  } else if (bytesToAscii(header, 4, 4) === 'ftyp') {
    const brand = bytesToAscii(header, 8, 4).toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) {
      format = 'heic';
      detectedBy = 'magic-bytes';
    } else if (brand === 'qt  ') {
      format = 'mov';
      detectedBy = 'magic-bytes';
    } else {
      format = 'mp4';
      detectedBy = 'magic-bytes';
    }
  } else if (startsWithBytes(header, [0x50, 0x4b, 0x03, 0x04]) || startsWithBytes(header, [0x50, 0x4b, 0x05, 0x06])) {
    // ZIP container — inspect internal entries to identify DOCX / XLSX / PPTX vs plain ZIP
    detectedBy = 'structure';
    try {
      const zipInfo = await inspectZipOfficeFormat(file);
      format = zipInfo.format;
      metadata = { ...metadata, ...zipInfo.metadata };
      if (metadata.hasSuspiciousEntries) {
        warning = 'This archive contains script or executable entries. Only extract safe document/media files you trust.';
      }
    } catch {
      format = 'zip';
      warning = 'ZIP archive header detected, but its directory could not be read. It may be corrupted or encrypted.';
    }
  } else if (startsWithBytes(header, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    // Legacy Office OLE2 compound binary container
    detectedBy = 'magic-bytes';
    if (ext === 'xls') format = 'xls';
    else if (ext === 'ppt') format = 'ppt';
    else format = 'doc';
  } else if (isLikelyPrintableText(header)) {
    // Text-based formats inspected by actual structure
    const headText = bytesToAscii(header, 0, Math.min(header.length, 4096)).trimStart();
    if (headText.startsWith('{\\rtf')) {
      format = 'rtf';
      detectedBy = 'magic-bytes';
    } else if (/<svg[\s>]/i.test(headText)) {
      format = 'svg';
      detectedBy = 'structure';
    } else if ((headText.startsWith('{') || headText.startsWith('[')) && (ext === 'json' || file.type.includes('json'))) {
      format = 'json';
      detectedBy = 'content-parse';
    } else if (headText.startsWith('<?xml') || (ext === 'xml' && headText.startsWith('<'))) {
      format = 'xml';
      detectedBy = 'structure';
    } else if (ext === 'json') {
      try {
        const fullTxt = await file.slice(0, 1024 * 1024).text();
        JSON.parse(fullTxt);
        format = 'json';
        detectedBy = 'content-parse';
      } catch {
        format = 'txt';
        detectedBy = 'content-parse';
        warning = 'This file ends in .json but is not valid JSON syntax.';
      }
    } else if (ext === 'csv' || (ext === 'txt' && looksLikeCsv(headText))) {
      format = ext === 'csv' ? 'csv' : 'txt';
      detectedBy = 'content-parse';
    } else if (ext === 'svg' || ext === 'xml' || ext === 'txt' || ext === 'rtf') {
      format = extFormat;
      detectedBy = 'content-parse';
    } else if (file.type.startsWith('text/')) {
      format = 'txt';
      detectedBy = 'content-parse';
    } else if (looksLikeCsv(headText)) {
      format = 'csv';
      detectedBy = 'content-parse';
    }
  }

  // Fallback for recognized extensions only if file is genuinely empty or not flagged binary
  if (format === 'unknown' && extFormat !== 'unknown' && file.size === 0) {
    format = extFormat;
    detectedBy = 'extension-fallback';
    warning = 'This file is empty (0 bytes).';
  }

  // Check executable / disguised extension mismatch
  let extensionMismatch = false;
  let mismatchNote: string | undefined;
  if (extFormat !== 'unknown' && format !== 'unknown' && extFormat !== format) {
    // Allow minor container equivalence like mp4 vs mov
    const isMinorVideo = (extFormat === 'mp4' && format === 'mov') || (extFormat === 'mov' && format === 'mp4');
    if (!isMinorVideo) {
      extensionMismatch = true;
      mismatchNote = `Extension says .${ext.toUpperCase()}, but actual file signature is ${FORMAT_LABELS[format]}.`;
    }
  } else if (extFormat !== 'unknown' && format === 'unknown' && file.size > 0) {
    extensionMismatch = true;
    mismatchNote = `Extension says .${ext.toUpperCase()}, but file signature does not match any supported format.`;
  }

  const category = getCategoryForFormat(format);
  const supported = format !== 'unknown' && category !== 'unsupported';

  // Size limit validation
  const limit = MAX_FILE_SIZE_BYTES[category];
  let error: string | undefined;
  if (!supported) {
    error = extensionMismatch && mismatchNote
      ? mismatchNote
      : `Unsupported file type${ext ? ` (.${ext})` : ''}. Upload a supported image, PDF, document, spreadsheet, data, archive, audio, or video file.`;
  } else if (file.size > limit) {
    error = `This file (${formatBytes(file.size)}) exceeds the ${formatBytes(limit)} safe browser limit for ${category} files.`;
  } else if (file.size === 0) {
    error = 'This file is empty (0 bytes) and cannot be processed.';
  }

  // Extract genuine category metadata when supported & within limit
  if (supported && !error) {
    if (category === 'image') {
      const info = await detectImageMetadata(file, format);
      metadata = { ...metadata, ...info.metadata };
      previewUrl = info.previewUrl;
      if (info.warning) warning = warning || info.warning;
    } else if (format === 'pdf') {
      const info = await detectPdfMetadata(file);
      metadata = { ...metadata, ...info.metadata };
      previewUrl = info.previewUrl;
      if (info.warning) warning = warning || info.warning;
    } else if (category === 'audio') {
      const info = await detectAudioMetadata(file);
      metadata = { ...metadata, ...info.metadata };
      if (info.warning) warning = warning || info.warning;
    } else if (category === 'video') {
      const info = await detectVideoMetadata(file);
      metadata = { ...metadata, ...info.metadata };
      previewUrl = info.previewUrl;
      if (info.warning) warning = warning || info.warning;
    } else if (['txt', 'rtf', 'csv', 'json', 'xml'].includes(format)) {
      const info = await detectTextOrDataMetadata(file, format);
      metadata = { ...metadata, ...info.metadata };
      if (info.warning) warning = warning || info.warning;
    }
  }

  return {
    id,
    file,
    name: file.name,
    extension: ext,
    declaredMime: file.type || 'unknown',
    format,
    formatLabel: FORMAT_LABELS[format],
    category,
    size: file.size,
    detectedBy,
    signatureHex,
    extensionMismatch,
    mismatchNote,
    supported: supported && !error,
    previewUrl,
    metadata,
    error,
    warning,
    detectedAt: Date.now(),
    source: options?.source || 'upload',
    originName: options?.originName,
  };
}
