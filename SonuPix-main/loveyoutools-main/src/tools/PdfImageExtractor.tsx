import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckSquare,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  Image as ImageIcon,
  Lock,
  Maximize2,
  RefreshCw,
  Square,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import JSZip from 'jszip';
import { checkIsPdfEncrypted, getDecryptedPdfBytes } from '../utils/pdfDecryption';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

interface ExtractedImageItem {
  id: string;
  pageNumber: number;
  indexOnPage: number;
  width: number;
  height: number;
  dataUrl: string;
  sourceKind: 'embedded' | 'page-snapshot';
}

function imageObjToDataUrl(imgObj: unknown): { url: string; width: number; height: number } | null {
  if (!imgObj || typeof imgObj !== 'object') return null;

  // Case 1: ImageBitmap / HTMLImageElement / HTMLCanvasElement
  if (
    (typeof ImageBitmap !== 'undefined' && imgObj instanceof ImageBitmap) ||
    imgObj instanceof HTMLImageElement ||
    imgObj instanceof HTMLCanvasElement
  ) {
    const w =
      imgObj instanceof HTMLImageElement
        ? imgObj.naturalWidth
        : imgObj.width;
    const h =
      imgObj instanceof HTMLImageElement
        ? imgObj.naturalHeight
        : imgObj.height;
    if (w < 1 || h < 1) return null;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(imgObj as CanvasImageSource, 0, 0);
    return { url: c.toDataURL('image/png'), width: w, height: h };
  }

  // Case 2: PDF.js raw image buffer object { width, height, data, kind }
  const rec = imgObj as {
    width?: number;
    height?: number;
    data?: Uint8Array | Uint8ClampedArray;
    kind?: number;
    bitmap?: ImageBitmap;
  };

  if (rec.bitmap && typeof ImageBitmap !== 'undefined' && rec.bitmap instanceof ImageBitmap) {
    return imageObjToDataUrl(rec.bitmap);
  }

  const w = rec.width ?? 0;
  const h = rec.height ?? 0;
  const raw = rec.data;
  if (w < 1 || h < 1 || !raw) return null;

  const rgba = new Uint8ClampedArray(w * h * 4);
  const pixelCount = w * h;

  if (raw.length === pixelCount * 4) {
    rgba.set(raw);
  } else if (raw.length === pixelCount * 3) {
    for (let i = 0, j = 0; i < pixelCount; i++, j += 3) {
      const p = i * 4;
      rgba[p] = raw[j];
      rgba[p + 1] = raw[j + 1];
      rgba[p + 2] = raw[j + 2];
      rgba[p + 3] = 255;
    }
  } else if (raw.length === pixelCount) {
    // Grayscale 8-bit
    for (let i = 0; i < pixelCount; i++) {
      const p = i * 4;
      rgba[p] = raw[i];
      rgba[p + 1] = raw[i];
      rgba[p + 2] = raw[i];
      rgba[p + 3] = 255;
    }
  } else {
    // 1-bit packed mask
    const bytesPerRow = Math.ceil(w / 8);
    if (raw.length >= bytesPerRow * h) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const byteVal = raw[y * bytesPerRow + (x >> 3)];
          const bit = (byteVal >> (7 - (x & 7))) & 1;
          const p = (y * w + x) * 4;
          const v = bit ? 0 : 255;
          rgba[p] = v;
          rgba[p + 1] = v;
          rgba[p + 2] = v;
          rgba[p + 3] = bit ? 255 : 0;
        }
      }
    } else {
      return null;
    }
  }

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.putImageData(new ImageData(rgba, w, h), 0, 0);
  return { url: c.toDataURL('image/png'), width: w, height: h };
}

function resolvePdfJsObj(pool: { has?: (k: string) => boolean; get: (k: string, cb?: (v: unknown) => void) => unknown }, name: string): Promise<unknown> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(null), 1500);
    try {
      if (pool.has && pool.has(name)) {
        const val = pool.get(name);
        window.clearTimeout(timer);
        resolve(val);
        return;
      }
      pool.get(name, (val) => {
        window.clearTimeout(timer);
        resolve(val);
      });
    } catch {
      window.clearTimeout(timer);
      resolve(null);
    }
  });
}

export default function PdfImageExtractor() {
  const [file, setFile] = useState<File | null>(null);
  const [images, setImages] = useState<ExtractedImageItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [minDimension, setMinDimension] = useState<number>(24);
  const [includePageSnapshots, setIncludePageSnapshots] = useState(false);
  const [exportFormat, setExportFormat] = useState<'png' | 'jpeg'>('png');
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; status: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lightboxItem, setLightboxItem] = useState<ExtractedImageItem | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Encrypted PDF prompt
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingBuf, setPendingBuf] = useState<ArrayBuffer | null>(null);
  const [modalPwd, setModalPwd] = useState('');
  const [showModalPwd, setShowModalPwd] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const lastBufferRef = useRef<{ file: File; buf: ArrayBuffer; pwd?: string } | null>(null);

  const extractFromBuffer = async (
    targetFile: File,
    buf: ArrayBuffer,
    pwd?: string,
    snapshotsEnabled = includePageSnapshots
  ) => {
    setLoading(true);
    setError(null);
    setImages([]);
    setSelectedIds(new Set());
    setProgress({ pct: 5, status: 'Inspecting PDF pages...' });

    try {
      const { bytes } = await getDecryptedPdfBytes(buf, pwd);
      lastBufferRef.current = { file: targetFile, buf, pwd };
      setFile(targetFile);

      const loadingTask = pdfjsLib.getDocument({
        data: bytes.slice(0),
        cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/cmaps/`,
        cMapPacked: true,
      });
      const pdf = await loadingTask.promise;
      const totalPages = pdf.numPages;
      const extracted: ExtractedImageItem[] = [];
      const seenHashes = new Set<string>();

      for (let p = 1; p <= totalPages; p++) {
        setProgress({
          pct: Math.round(10 + (p / totalPages) * 85),
          status: `Scanning page ${p} of ${totalPages} for embedded images...`,
        });

        const page = await pdf.getPage(p);
        // Trigger render to a tiny/normal canvas first so PDF.js populates page.objs reliably
        const vp = page.getViewport({ scale: snapshotsEnabled ? 2.2 : 0.5 });
        const scratchCanvas = document.createElement('canvas');
        scratchCanvas.width = Math.max(1, Math.round(vp.width));
        scratchCanvas.height = Math.max(1, Math.round(vp.height));
        const sCtx = scratchCanvas.getContext('2d');
        if (sCtx) {
          if (snapshotsEnabled) {
            sCtx.fillStyle = '#ffffff';
            sCtx.fillRect(0, 0, scratchCanvas.width, scratchCanvas.height);
          }
          await page.render({ canvas: scratchCanvas, canvasContext: sCtx, viewport: vp }).promise;
        }

        const opList = await page.getOperatorList();
        const OPS = pdfjsLib.OPS;
        let idxOnPage = 0;

        for (let i = 0; i < opList.fnArray.length; i++) {
          const fn = opList.fnArray[i];
          const args = opList.argsArray[i];

          let converted: { url: string; width: number; height: number } | null = null;

          if (fn === OPS.paintImageXObject || fn === OPS.paintImageMaskXObject) {
            const objName = args?.[0];
            if (typeof objName === 'string') {
              let obj = await resolvePdfJsObj(page.objs, objName);
              if (!obj && objName.startsWith('g_')) {
                obj = await resolvePdfJsObj(page.commonObjs, objName);
              }
              converted = imageObjToDataUrl(obj);
            }
          } else if (fn === OPS.paintInlineImageXObject) {
            converted = imageObjToDataUrl(args?.[0]);
          }

          if (converted) {
            const sig = `${converted.width}x${converted.height}_${converted.url.slice(0, 120)}_${converted.url.length}`;
            if (!seenHashes.has(sig)) {
              seenHashes.add(sig);
              idxOnPage++;
              extracted.push({
                id: `p${p}_i${idxOnPage}_${Math.random().toString(36).slice(2, 6)}`,
                pageNumber: p,
                indexOnPage: idxOnPage,
                width: converted.width,
                height: converted.height,
                dataUrl: converted.url,
                sourceKind: 'embedded',
              });
            }
          }
        }

        if (snapshotsEnabled) {
          extracted.push({
            id: `p${p}_snap_${Math.random().toString(36).slice(2, 6)}`,
            pageNumber: p,
            indexOnPage: 0,
            width: scratchCanvas.width,
            height: scratchCanvas.height,
            dataUrl: scratchCanvas.toDataURL('image/png'),
            sourceKind: 'page-snapshot',
          });
        }
      }

      setImages(extracted);
      setSelectedIds(new Set(extracted.map((item) => item.id)));
      setProgress({ pct: 100, status: 'Extraction complete!' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract images from PDF.');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectedFile = async (picked: File | undefined | null) => {
    if (!picked) return;
    if (!picked.name.toLowerCase().endsWith('.pdf') && picked.type !== 'application/pdf') {
      setError('Please select a valid PDF file.');
      return;
    }
    const buf = await picked.arrayBuffer();
    const encrypted = await checkIsPdfEncrypted(buf).catch(() => false);
    if (encrypted) {
      setPendingFile(picked);
      setPendingBuf(buf);
      setModalPwd('');
      setModalError(null);
      setShowPwdModal(true);
      return;
    }
    await extractFromBuffer(picked, buf);
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingFile || !pendingBuf) return;
    if (!modalPwd.trim()) {
      setModalError('Enter PDF password.');
      return;
    }
    setUnlocking(true);
    try {
      await getDecryptedPdfBytes(pendingBuf, modalPwd);
      setShowPwdModal(false);
      await extractFromBuffer(pendingFile, pendingBuf, modalPwd);
      setPendingFile(null);
      setPendingBuf(null);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Incorrect password.');
    } finally {
      setUnlocking(false);
    }
  };

  const filteredImages = useMemo(
    () =>
      images.filter(
        (img) => img.width >= minDimension && img.height >= minDimension
      ),
    [images, minDimension]
  );

  const convertDataUrlForDownload = async (
    pngUrl: string,
    fmt: 'png' | 'jpeg'
  ): Promise<string> => {
    if (fmt === 'png') return pngUrl;
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const ctx = c.getContext('2d');
        if (!ctx) {
          resolve(pngUrl);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0);
        resolve(c.toDataURL('image/jpeg', 0.94));
      };
      img.src = pngUrl;
    });
  };

  const downloadSingle = async (item: ExtractedImageItem) => {
    const outUrl = await convertDataUrlForDownload(item.dataUrl, exportFormat);
    const ext = exportFormat === 'jpeg' ? 'jpg' : 'png';
    const a = document.createElement('a');
    a.href = outUrl;
    a.download =
      item.sourceKind === 'page-snapshot'
        ? `page_${item.pageNumber}_snapshot.${ext}`
        : `page_${item.pageNumber}_image_${item.indexOnPage}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const downloadSelectedAsZip = async () => {
    const targets = filteredImages.filter((item) => selectedIds.has(item.id));
    if (targets.length === 0) return;
    const zip = new JSZip();
    const ext = exportFormat === 'jpeg' ? 'jpg' : 'png';

    for (const item of targets) {
      const outUrl = await convertDataUrlForDownload(item.dataUrl, exportFormat);
      const base64 = outUrl.split(',')[1];
      if (!base64) continue;
      const name =
        item.sourceKind === 'page-snapshot'
          ? `page_${item.pageNumber}_snapshot.${ext}`
          : `page_${item.pageNumber}_image_${item.indexOnPage}.${ext}`;
      zip.file(name, base64, { base64: true });
    }

    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(file?.name || 'pdf').replace(/\.pdf$/i, '')}-images.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {!file ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            void handleSelectedFile(e.dataTransfer.files?.[0]);
          }}
          className={`w-full max-w-lg mx-auto border-2 border-dashed rounded-2xl px-5 py-7 text-center transition-all cursor-pointer relative group ${
            isDragging
              ? 'border-accent bg-accent/10'
              : 'border-border bg-bg-secondary/35 hover:border-accent/60 hover:bg-bg-secondary/60'
          }`}
        >
          <input
            type="file"
            accept=".pdf,application/pdf"
            onChange={(e) => {
              void handleSelectedFile(e.target.files?.[0]);
              e.target.value = '';
            }}
            aria-label="Upload PDF to extract images"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div className="flex flex-col items-center">
            <div className="w-11 h-11 bg-accent/10 text-accent rounded-xl mb-3 flex items-center justify-center group-hover:scale-105 transition-transform">
              <ImageIcon className="w-5 h-5" />
            </div>
            <p className="font-bold text-base text-text-primary mb-1">
              Select or Drop a PDF File
            </p>
            <p className="text-text-muted text-xs mb-3.5">
              Extract all embedded photos, logos, signatures, and graphics at native pixel resolution
            </p>
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent group-hover:bg-accent-hover text-white text-sm font-semibold shadow-sm transition-colors">
              <Upload className="w-4 h-4" /> Select PDF
            </span>
          </div>
          {error && (
            <div className="mt-3 flex items-start gap-2 bg-red-500/10 border border-red-500/25 text-red-500 p-2.5 rounded-xl text-xs text-left">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-surface border border-border rounded-2xl p-4 sm:p-6 space-y-4 shadow-sm">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-border">
            <div>
              <h3 className="font-bold text-sm sm:text-base truncate">{file.name}</h3>
              <p className="text-xs text-text-muted">
                {filteredImages.length} images shown ({images.length} total found)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                className="fi py-1.5 px-2.5 text-xs font-medium"
                value={minDimension}
                onChange={(e) => setMinDimension(Number(e.target.value))}
              >
                <option value={1}>All Sizes</option>
                <option value={24}>Skip Tiny Icons (&ge; 24px)</option>
                <option value={100}>Medium &amp; Photos (&ge; 100px)</option>
                <option value={240}>Large Photos Only (&ge; 240px)</option>
              </select>

              <select
                className="fi py-1.5 px-2.5 text-xs font-medium"
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value as 'png' | 'jpeg')}
              >
                <option value="png">PNG (Lossless)</option>
                <option value="jpeg">JPG</option>
              </select>

              <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={includePageSnapshots}
                  disabled={loading}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setIncludePageSnapshots(next);
                    if (lastBufferRef.current) {
                      void extractFromBuffer(
                        lastBufferRef.current.file,
                        lastBufferRef.current.buf,
                        lastBufferRef.current.pwd,
                        next
                      );
                    }
                  }}
                  className="accent-accent"
                />
                <span>Include Full-Page Snapshots</span>
              </label>

              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  setImages([]);
                  setError(null);
                }}
                className="btn bs px-3 py-1.5 text-xs"
              >
                Start Over
              </button>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/25 text-red-500 p-3 rounded-xl text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {loading && progress && (
            <div className="bg-bg-secondary/50 rounded-xl p-4 space-y-2">
              <div className="flex justify-between text-xs font-semibold">
                <span>{progress.status}</span>
                <span className="text-accent">{progress.pct}%</span>
              </div>
              <div className="w-full h-2 bg-bg-secondary rounded-full overflow-hidden">
                <div
                  className="h-full bg-accent transition-all duration-300"
                  style={{ width: `${progress.pct}%` }}
                />
              </div>
            </div>
          )}

          {!loading && filteredImages.length === 0 && (
            <div className="text-center py-10 space-y-3">
              <p className="text-sm font-semibold text-text-secondary">
                No raster images matched the current size filter.
              </p>
              <p className="text-xs text-text-muted max-w-md mx-auto">
                If logos or diagrams in this PDF are vector artwork, enable &ldquo;Include Full-Page Snapshots&rdquo; above or lower the minimum pixel filter.
              </p>
            </div>
          )}

          {!loading && filteredImages.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set(filteredImages.map((i) => i.id)))}
                    className="btn bs px-2.5 py-1 text-xs gap-1"
                  >
                    <CheckSquare className="w-3.5 h-3.5" /> Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="btn bs px-2.5 py-1 text-xs gap-1"
                  >
                    <Square className="w-3.5 h-3.5" /> Deselect All
                  </button>
                </div>
                <button
                  type="button"
                  disabled={filteredImages.every((i) => !selectedIds.has(i.id))}
                  onClick={() => void downloadSelectedAsZip()}
                  className="btn bp px-4 py-2 text-xs gap-1.5"
                >
                  <FileArchive className="w-4 h-4" />
                  Download Selected as ZIP ({filteredImages.filter((i) => selectedIds.has(i.id)).length})
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {filteredImages.map((item) => {
                  const checked = selectedIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      className={`rounded-xl border p-2.5 flex flex-col gap-2 transition-all ${
                        checked
                          ? 'border-accent bg-accent/5'
                          : 'border-border bg-bg-secondary/30'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-semibold">
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(item.id)) next.delete(item.id);
                                else next.add(item.id);
                                return next;
                              })
                            }
                            className="accent-accent"
                          />
                          <span>
                            Pg {item.pageNumber}
                            {item.sourceKind === 'page-snapshot' ? ' (Snap)' : ''}
                          </span>
                        </label>
                        <span className="text-text-muted">
                          {item.width}×{item.height}
                        </span>
                      </div>

                      <div
                        onClick={() => setLightboxItem(item)}
                        className="relative h-32 rounded-lg border border-border overflow-hidden flex items-center justify-center cursor-pointer group"
                        style={{
                          backgroundImage:
                            'linear-gradient(45deg, #e5e7eb 25%, transparent 25%), linear-gradient(-45deg, #e5e7eb 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e5e7eb 75%), linear-gradient(-45deg, transparent 75%, #e5e7eb 75%)',
                          backgroundSize: '16px 16px',
                          backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                        }}
                      >
                        <img
                          src={item.dataUrl}
                          alt={`Page ${item.pageNumber} extracted`}
                          className="max-w-full max-h-full object-contain"
                        />
                        <span className="absolute top-1.5 right-1.5 p-1 rounded bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                          <Maximize2 className="w-3 h-3" />
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => void downloadSingle(item)}
                        className="btn bs py-1.5 text-xs gap-1 w-full"
                      >
                        <Download className="w-3.5 h-3.5" /> Download {exportFormat.toUpperCase()}
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Lightbox Modal */}
      {lightboxItem && (
        <div
          className="fixed inset-0 z-[130] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxItem(null)}
        >
          <div
            className="bg-surface border border-border rounded-2xl max-w-4xl max-h-[90vh] w-full flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-border flex items-center justify-between">
              <span className="text-sm font-bold">
                Page {lightboxItem.pageNumber} • {lightboxItem.width} × {lightboxItem.height} px
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void downloadSingle(lightboxItem)}
                  className="btn bp px-3 py-1.5 text-xs gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxItem(null)}
                  className="p-1.5 text-text-muted hover:text-text-primary"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-6 bg-bg-secondary/60 flex items-center justify-center">
              <img
                src={lightboxItem.dataUrl}
                alt="Extracted full size"
                className="max-w-full max-h-[75vh] object-contain rounded shadow-lg"
              />
            </div>
          </div>
        </div>
      )}

      {/* Encrypted PDF Unlock Modal */}
      {showPwdModal && (
        <div
          className="fixed inset-0 z-[130] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !unlocking && setShowPwdModal(false)}
        >
          <div
            className="bg-surface border border-border rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Lock className="w-5 h-5 text-amber-600" />
                <h3 className="font-bold text-base">Encrypted PDF Password</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPwdModal(false)}
                className="p-1 text-text-muted hover:text-text-primary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleUnlock(e)} className="space-y-3">
              <div className="relative">
                <input
                  type={showModalPwd ? 'text' : 'password'}
                  value={modalPwd}
                  onChange={(e) => setModalPwd(e.target.value)}
                  placeholder="Enter PDF password"
                  className="fi w-full pr-10"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => setShowModalPwd((p) => !p)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted"
                >
                  {showModalPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {modalError && <p className="text-xs text-red-500">{modalError}</p>}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowPwdModal(false)} className="btn bs px-4 py-2 text-xs">
                  Cancel
                </button>
                <button type="submit" disabled={unlocking} className="btn bp px-4 py-2 text-xs gap-1.5">
                  {unlocking ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Unlock className="w-3.5 h-3.5" />}
                  Unlock PDF
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
