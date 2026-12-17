import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  decodePDFRawStream,
} from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

export interface CachedEmbeddedImage {
  refTag: string;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  originalLength: number;
  hasSMask: boolean;
}

export interface RenderedPageData {
  canvas: HTMLCanvasElement;
  widthPt: number;
  heightPt: number;
}

export async function openPdfJsDocument(pdfData: Uint8Array): Promise<pdfjsLib.PDFDocumentProxy> {
  const loadingTask = pdfjsLib.getDocument({
    data: pdfData.slice(0),
    cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/standard_fonts/`,
    iccUrl: `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/iccs/`,
    wasmUrl: `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/wasm/`,
    useSystemFonts: true,
    useWorkerFetch: true,
  });
  return loadingTask.promise;
}

export async function canvasToJpegBytes(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array> {
  const q = Math.max(0.1, Math.min(0.95, quality));
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', q));
  if (!blob) throw new Error('Failed to encode compressed image.');
  return new Uint8Array(await blob.arrayBuffer());
}

export function createScaledCanvas(
  source: HTMLCanvasElement,
  scale: number,
  isGray: boolean
): HTMLCanvasElement {
  const clampedScale = Math.max(0.1, Math.min(1, scale));
  const w = Math.max(1, Math.round(source.width * clampedScale));
  const h = Math.max(1, Math.round(source.height * clampedScale));
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d', { willReadFrequently: isGray });
  if (!ctx) return source;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0, w, h);
  if (isGray) {
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      d[i] = lum;
      d[i + 1] = lum;
      d[i + 2] = lum;
    }
    ctx.putImageData(imgData, 0, 0);
  }
  return out;
}

async function decodeJpegBytesToCanvas(jpegBytes: Uint8Array, expectedW: number, expectedH: number): Promise<HTMLCanvasElement | null> {
  const blob = new Blob([jpegBytes as BlobPart], { type: 'image/jpeg' });
  try {
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(blob);
      try {
        const w = bitmap.width || expectedW;
        const h = bitmap.height || expectedH;
        if (w <= 0 || h <= 0) return null;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(bitmap, 0, 0, w, h);
        return canvas;
      } finally {
        bitmap.close();
      }
    }
  } catch {
    // Fallback to HTMLImageElement
  }

  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || expectedW;
        const h = img.naturalHeight || expectedH;
        if (w <= 0 || h <= 0) {
          resolve(null);
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

function unfilterPngPredictor(
  raw: Uint8Array,
  width: number,
  height: number,
  colors: number
): Uint8Array | null {
  const rowBytes = width * colors;
  const expectedStride = rowBytes + 1;
  if (raw.length < expectedStride * height) return null;

  const out = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y++) {
    const srcRow = y * expectedStride;
    const dstRow = y * rowBytes;
    const filter = raw[srcRow];
    for (let x = 0; x < rowBytes; x++) {
      const val = raw[srcRow + 1 + x];
      const left = x >= colors ? out[dstRow + x - colors] : 0;
      const up = y > 0 ? out[dstRow - rowBytes + x] : 0;
      const upLeft = y > 0 && x >= colors ? out[dstRow - rowBytes + x - colors] : 0;
      let recon = val;
      if (filter === 0) {
        recon = val;
      } else if (filter === 1) {
        recon = (val + left) & 0xff;
      } else if (filter === 2) {
        recon = (val + up) & 0xff;
      } else if (filter === 3) {
        recon = (val + ((left + up) >> 1)) & 0xff;
      } else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        const pr = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
        recon = (val + pr) & 0xff;
      } else {
        return null;
      }
      out[dstRow + x] = recon;
    }
  }
  return out;
}

function resolveColorSpaceChannels(
  dict: PDFDict,
  context: PDFDocument['context'],
  allowIcc: boolean
): number | null {
  const cs = dict.lookup(PDFName.of('ColorSpace'));
  if (cs === PDFName.of('DeviceRGB')) return 3;
  if (cs === PDFName.of('DeviceGray')) return 1;
  if (allowIcc && cs instanceof PDFArray && cs.size() >= 2) {
    const head = cs.lookup(0);
    if (head === PDFName.of('ICCBased')) {
      const profile = context.lookup(cs.get(1));
      if (profile instanceof PDFRawStream) {
        const nObj = profile.dict.lookup(PDFName.of('N'));
        if (nObj instanceof PDFNumber) {
          const n = nObj.asNumber();
          if (n === 3 || n === 1) return n;
        }
      }
    }
  }
  return null;
}

function resolveSingleFilterName(dict: PDFDict): PDFName | null {
  const f = dict.lookup(PDFName.of('Filter'));
  if (f instanceof PDFName) return f;
  if (f instanceof PDFArray && f.size() === 1) {
    const first = f.lookup(0);
    if (first instanceof PDFName) return first;
  }
  return null;
}

export async function extractCompressibleImages(pdfData: Uint8Array): Promise<CachedEmbeddedImage[]> {
  const pdfDoc = await PDFDocument.load(pdfData, { updateMetadata: false });
  const maskTargetRefs = new Set<string>();

  for (const [, obj] of pdfDoc.context.enumerateIndirectObjects()) {
    let dict: PDFDict | null = null;
    if (obj instanceof PDFRawStream) dict = obj.dict;
    else if (obj instanceof PDFDict) dict = obj;
    if (!dict) continue;

    const smask = dict.get(PDFName.of('SMask'));
    if (smask instanceof PDFRef) maskTargetRefs.add(smask.toString());
    const mask = dict.get(PDFName.of('Mask'));
    if (mask instanceof PDFRef) maskTargetRefs.add(mask.toString());
  }

  const extracted: CachedEmbeddedImage[] = [];

  for (const [ref, obj] of pdfDoc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const refTag = ref.toString();
    if (maskTargetRefs.has(refTag)) continue;

    const dict = obj.dict;
    if (dict.lookup(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;

    const imageMask = dict.lookup(PDFName.of('ImageMask'));
    if (imageMask === PDFBool.True) continue;
    if (dict.get(PDFName.of('Mask'))) continue;
    if (dict.get(PDFName.of('Decode'))) continue;

    const wObj = dict.lookup(PDFName.of('Width'));
    const hObj = dict.lookup(PDFName.of('Height'));
    if (!(wObj instanceof PDFNumber) || !(hObj instanceof PDFNumber)) continue;
    const width = wObj.asNumber();
    const height = hObj.asNumber();

    // Skip tiny spacer/icon images and already tiny payloads (< 4 KB)
    if (width <= 0 || height <= 0 || width * height < 1600 || obj.contents.length < 4096) {
      continue;
    }

    const filter = resolveSingleFilterName(dict);
    if (!filter) continue;

    const hasSMask = Boolean(dict.get(PDFName.of('SMask')));

    if (filter === PDFName.of('DCTDecode')) {
      const channels = resolveColorSpaceChannels(dict, pdfDoc.context, true);
      if (!channels) continue;
      const canvas = await decodeJpegBytesToCanvas(obj.contents, width, height);
      if (!canvas) continue;
      extracted.push({
        refTag,
        canvas,
        width: canvas.width,
        height: canvas.height,
        originalLength: obj.contents.length,
        hasSMask,
      });
    } else if (filter === PDFName.of('FlateDecode')) {
      const channels = resolveColorSpaceChannels(dict, pdfDoc.context, false);
      if (!channels) continue;

      const bpcObj = dict.lookup(PDFName.of('BitsPerComponent'));
      const bpc = bpcObj instanceof PDFNumber ? bpcObj.asNumber() : 8;
      if (bpc !== 8) continue;

      try {
        const decoded = decodePDFRawStream(obj).decode();
        let pixels: Uint8Array | null = null;

        const dpObj = dict.lookup(PDFName.of('DecodeParms'));
        const dpDict =
          dpObj instanceof PDFDict
            ? dpObj
            : dpObj instanceof PDFArray && dpObj.size() === 1 && dpObj.lookup(0) instanceof PDFDict
              ? (dpObj.lookup(0) as PDFDict)
              : null;

        const predObj = dpDict?.lookup(PDFName.of('Predictor'));
        const predictor = predObj instanceof PDFNumber ? predObj.asNumber() : 1;

        if (predictor <= 1) {
          if (decoded.length >= width * height * channels) {
            pixels = decoded;
          }
        } else if (predictor >= 10 && predictor <= 15) {
          const colorsObj = dpDict?.lookup(PDFName.of('Colors'));
          const colsObj = dpDict?.lookup(PDFName.of('Columns'));
          const predColors = colorsObj instanceof PDFNumber ? colorsObj.asNumber() : channels;
          const predCols = colsObj instanceof PDFNumber ? colsObj.asNumber() : width;
          if (predColors === channels && predCols === width) {
            pixels = unfilterPngPredictor(decoded, width, height, channels);
          }
        }

        if (!pixels || pixels.length < width * height * channels) continue;

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;

        const imgData = ctx.createImageData(width, height);
        const rgba = imgData.data;
        const total = width * height;
        if (channels === 3) {
          for (let i = 0, s = 0, d = 0; i < total; i++, s += 3, d += 4) {
            rgba[d] = pixels[s];
            rgba[d + 1] = pixels[s + 1];
            rgba[d + 2] = pixels[s + 2];
            rgba[d + 3] = 255;
          }
        } else {
          for (let i = 0, d = 0; i < total; i++, d += 4) {
            const g = pixels[i];
            rgba[d] = g;
            rgba[d + 1] = g;
            rgba[d + 2] = g;
            rgba[d + 3] = 255;
          }
        }
        ctx.putImageData(imgData, 0, 0);
        extracted.push({
          refTag,
          canvas,
          width,
          height,
          originalLength: obj.contents.length,
          hasSMask,
        });
      } catch {
        // Leave unsupported/exotic FlateDecode image streams completely untouched
      }
    }
  }

  return extracted;
}

export async function runLosslessOptimize(pdfData: Uint8Array, stripMeta: boolean): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(pdfData, { updateMetadata: false });
  if (stripMeta) {
    pdfDoc.setTitle('');
    pdfDoc.setAuthor('');
    pdfDoc.setSubject('');
    pdfDoc.setKeywords([]);
    pdfDoc.setProducer('');
    pdfDoc.setCreator('');
  } else {
    pdfDoc.setProducer('LoveYouTools PDF Compressor');
  }
  return await pdfDoc.save({ useObjectStreams: true });
}

export async function buildVectorPreservingPdf(
  pdfData: Uint8Array,
  cachedImages: CachedEmbeddedImage[],
  opts: {
    imageScale: number;
    imageQuality: number;
    grayscale: boolean;
    stripMetadata: boolean;
  }
): Promise<{ bytes: Uint8Array; replacedCount: number }> {
  const pdfDoc = await PDFDocument.load(pdfData, { updateMetadata: false });
  if (opts.stripMetadata) {
    pdfDoc.setTitle('');
    pdfDoc.setAuthor('');
    pdfDoc.setSubject('');
    pdfDoc.setKeywords([]);
    pdfDoc.setProducer('');
    pdfDoc.setCreator('');
  } else {
    pdfDoc.setProducer('LoveYouTools PDF Compressor');
  }

  const imageMap = new Map<string, CachedEmbeddedImage>();
  for (const item of cachedImages) {
    imageMap.set(item.refTag, item);
  }

  let replacedCount = 0;
  if (imageMap.size > 0) {
    for (const [ref, obj] of pdfDoc.context.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFRawStream)) continue;
      const cached = imageMap.get(ref.toString());
      if (!cached) continue;

      const effectiveScale = cached.hasSMask ? 1 : Math.min(1, Math.max(0.25, opts.imageScale));
      const encodedCanvas = createScaledCanvas(cached.canvas, effectiveScale, opts.grayscale);
      const jpgBytes = await canvasToJpegBytes(encodedCanvas, opts.imageQuality);

      // Only replace if compressed image actually saves bytes (or grayscale was requested)
      if (jpgBytes.length < cached.originalLength || opts.grayscale) {
        const newDict = pdfDoc.context.obj({
          Type: 'XObject',
          Subtype: 'Image',
          Width: encodedCanvas.width,
          Height: encodedCanvas.height,
          ColorSpace: 'DeviceRGB',
          BitsPerComponent: 8,
          Filter: 'DCTDecode',
          Length: jpgBytes.length,
        });

        const origSMask = obj.dict.get(PDFName.of('SMask'));
        if (origSMask) newDict.set(PDFName.of('SMask'), origSMask);

        const origInterpolate = obj.dict.get(PDFName.of('Interpolate'));
        if (origInterpolate) newDict.set(PDFName.of('Interpolate'), origInterpolate);

        pdfDoc.context.assign(ref, PDFRawStream.of(newDict, jpgBytes));
        replacedCount++;
      }
    }
  }

  const bytes = await pdfDoc.save({ useObjectStreams: true });
  return { bytes, replacedCount };
}

export async function renderPdfPagesHighFidelity(
  pdfData: Uint8Array,
  dpi: number,
  isGray: boolean,
  onProgress?: (msg: string) => void,
  isCancelled?: () => boolean
): Promise<RenderedPageData[]> {
  const proxy = await openPdfJsDocument(pdfData);
  const scale = dpi / 72;
  const pages: RenderedPageData[] = [];

  try {
    for (let i = 1; i <= proxy.numPages; i++) {
      if (isCancelled?.()) break;
      onProgress?.(`Rendering page ${i} of ${proxy.numPages} (${dpi} DPI)...`);
      const page = await proxy.getPage(i);
      const baseVp = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(vp.width));
      canvas.height = Math.max(1, Math.round(vp.height));
      const ctx = canvas.getContext('2d', { willReadFrequently: isGray });
      if (!ctx) continue;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvas,
        canvasContext: ctx,
        viewport: vp,
        annotationMode: pdfjsLib.AnnotationMode.ENABLE,
      }).promise;

      if (isGray) {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = imgData.data;
        for (let p = 0; p < d.length; p += 4) {
          const lum = Math.round(0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]);
          d[p] = lum;
          d[p + 1] = lum;
          d[p + 2] = lum;
        }
        ctx.putImageData(imgData, 0, 0);
      }

      pages.push({ canvas, widthPt: baseVp.width, heightPt: baseVp.height });
    }
  } finally {
    await proxy.destroy().catch(() => {});
  }

  return pages;
}

export async function assemblePdfFromJpegs(
  pages: { jpgBytes: Uint8Array; widthPt: number; heightPt: number }[],
  stripMetadata: boolean
): Promise<Uint8Array> {
  const outDoc = await PDFDocument.create();
  if (!stripMetadata) {
    outDoc.setProducer('LoveYouTools PDF Compressor');
  } else {
    outDoc.setTitle('');
    outDoc.setAuthor('');
    outDoc.setSubject('');
    outDoc.setKeywords([]);
    outDoc.setProducer('');
    outDoc.setCreator('');
  }
  for (const p of pages) {
    const img = await outDoc.embedJpg(p.jpgBytes);
    const page = outDoc.addPage([p.widthPt, p.heightPt]);
    page.drawImage(img, {
      x: 0,
      y: 0,
      width: p.widthPt,
      height: p.heightPt,
    });
  }
  return await outDoc.save({ useObjectStreams: true });
}
