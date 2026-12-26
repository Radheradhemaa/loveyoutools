import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Contrast,
  Download,
  Eye,
  EyeOff,
  FileText,
  Lock,
  RefreshCw,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { PDFDocument } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import { checkIsPdfEncrypted, getDecryptedPdfBytes } from '../utils/pdfDecryption';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

type GrayscaleMode = 'standard' | 'crisp-document' | 'bw-threshold';
type OutputCompression = 'jpg-90' | 'jpg-75' | 'png';

function applyGrayscaleToImageData(
  data: Uint8ClampedArray,
  mode: GrayscaleMode,
  contrastVal: number,
  brightnessVal: number,
  thresholdVal: number
) {
  for (let i = 0; i < data.length; i += 4) {
    // Rec.709 luminance
    let g = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];

    if (mode === 'crisp-document') {
      // Gently whiten near-white paper backgrounds & deepen dark ink
      g = (g - 128) * Math.max(1.25, contrastVal) + 128 + brightnessVal;
      if (g > 225) g = 255;
      else if (g < 35) g = Math.max(0, g * 0.75);
    } else {
      g = (g - 128) * contrastVal + 128 + brightnessVal;
    }

    g = Math.max(0, Math.min(255, g));
    if (mode === 'bw-threshold') {
      g = g >= thresholdVal ? 255 : 0;
    } else {
      g = Math.round(g);
    }

    data[i] = g;
    data[i + 1] = g;
    data[i + 2] = g;
  }
}

function parsePageSelection(input: string, maxPages: number): Set<number> {
  const out = new Set<number>();
  const trimmed = input.trim();
  if (!trimmed) {
    for (let i = 1; i <= maxPages; i++) out.add(i);
    return out;
  }
  trimmed.split(',').forEach((part) => {
    const seg = part.trim();
    if (!seg) return;
    if (seg.includes('-')) {
      const [aStr, bStr] = seg.split('-');
      const a = parseInt(aStr, 10);
      const b = parseInt(bStr, 10);
      if (!Number.isNaN(a) && !Number.isNaN(b)) {
        for (let i = Math.max(1, a); i <= Math.min(maxPages, b); i++) {
          out.add(i);
        }
      }
    } else {
      const p = parseInt(seg, 10);
      if (!Number.isNaN(p) && p >= 1 && p <= maxPages) {
        out.add(p);
      }
    }
  });
  return out;
}

export default function PdfGrayscaleConverter() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfBuffer, setPdfBuffer] = useState<ArrayBuffer | null>(null);
  const [docPassword, setDocPassword] = useState('');
  const [totalPages, setTotalPages] = useState(0);
  const [previewPage, setPreviewPage] = useState(1);

  const [mode, setMode] = useState<GrayscaleMode>('standard');
  const [dpi, setDpi] = useState<'150' | '200' | '300'>('200');
  const [compression, setCompression] = useState<OutputCompression>('jpg-90');
  const [contrastVal, setContrastVal] = useState(1.05);
  const [brightnessVal, setBrightnessVal] = useState(0);
  const [thresholdVal, setThresholdVal] = useState(145);
  const [pageRange, setPageRange] = useState('');

  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; status: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resultInfo, setResultInfo] = useState<{ url: string; size: number; name: string } | null>(
    null
  );
  const [isDragging, setIsDragging] = useState(false);

  // Encrypted PDF modal
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingBuf, setPendingBuf] = useState<ArrayBuffer | null>(null);
  const [modalPwd, setModalPwd] = useState('');
  const [showModalPwd, setShowModalPwd] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const previewOrigCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewGrayCanvasRef = useRef<HTMLCanvasElement>(null);
  const rawPreviewDataRef = useRef<ImageData | null>(null);
  const pdfProxyRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const resultUrlRef = useRef<string | null>(null);
  resultUrlRef.current = resultInfo?.url ?? null;

  useEffect(() => {
    return () => {
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
      void pdfProxyRef.current?.destroy();
    };
  }, []);

  const renderPagePreview = async (pageNum: number) => {
    const proxy = pdfProxyRef.current;
    const origCanvas = previewOrigCanvasRef.current;
    if (!proxy || !origCanvas) return;

    const page = await proxy.getPage(pageNum);
    const vp = page.getViewport({ scale: 1.15 });
    origCanvas.width = Math.max(1, Math.round(vp.width));
    origCanvas.height = Math.max(1, Math.round(vp.height));

    const ctx = origCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, origCanvas.width, origCanvas.height);
    await page.render({ canvas: origCanvas, canvasContext: ctx, viewport: vp }).promise;

    rawPreviewDataRef.current = ctx.getImageData(0, 0, origCanvas.width, origCanvas.height);
    updateGrayscalePreview();
  };

  const updateGrayscalePreview = () => {
    const src = rawPreviewDataRef.current;
    const grayCanvas = previewGrayCanvasRef.current;
    if (!src || !grayCanvas) return;

    grayCanvas.width = src.width;
    grayCanvas.height = src.height;
    const ctx = grayCanvas.getContext('2d');
    if (!ctx) return;

    const copy = new Uint8ClampedArray(src.data);
    applyGrayscaleToImageData(copy, mode, contrastVal, brightnessVal, thresholdVal);
    ctx.putImageData(new ImageData(copy, src.width, src.height), 0, 0);
  };

  useEffect(() => {
    updateGrayscalePreview();
  });

  useEffect(() => {
    if (pdfProxyRef.current && previewPage >= 1 && previewPage <= totalPages) {
      void renderPagePreview(previewPage);
    }
  }, [previewPage, totalPages]);

  const loadPdfDocument = async (targetFile: File, buf: ArrayBuffer, pwd?: string) => {
    setError(null);
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      setResultInfo(null);
    }
    try {
      const { bytes, workingPassword } = await getDecryptedPdfBytes(buf, pwd);
      const loadingTask = pdfjsLib.getDocument({
        data: bytes.slice(0),
        cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/cmaps/`,
        cMapPacked: true,
      });
      const proxy = await loadingTask.promise;
      await pdfProxyRef.current?.destroy();
      pdfProxyRef.current = proxy;

      setFile(targetFile);
      setPdfBuffer(buf);
      if (workingPassword !== undefined) setDocPassword(workingPassword);
      setTotalPages(proxy.numPages);
      setPreviewPage(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open PDF.');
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
    await loadPdfDocument(picked, buf);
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
      await loadPdfDocument(pendingFile, pendingBuf, modalPwd);
      setPendingFile(null);
      setPendingBuf(null);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Incorrect password.');
    } finally {
      setUnlocking(false);
    }
  };

  const handleConvertPdf = async () => {
    if (!file || !pdfBuffer || !pdfProxyRef.current) return;
    setLoading(true);
    setError(null);
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      setResultInfo(null);
    }

    try {
      const { bytes } = await getDecryptedPdfBytes(pdfBuffer, docPassword);
      const srcDoc = await PDFDocument.load(bytes);
      const outDoc = await PDFDocument.create();
      const proxy = pdfProxyRef.current;

      const selectedSet = parsePageSelection(pageRange, proxy.numPages);
      if (selectedSet.size === 0) {
        throw new Error('No valid pages matched the specified page range.');
      }

      const renderScale = dpi === '300' ? 3.125 : dpi === '200' ? 2.1 : 1.55;

      for (let p = 1; p <= proxy.numPages; p++) {
        setProgress({
          pct: Math.round((p / proxy.numPages) * 90),
          status: selectedSet.has(p)
            ? `Converting page ${p} of ${proxy.numPages} to grayscale...`
            : `Copying page ${p} of ${proxy.numPages}...`,
        });

        if (!selectedSet.has(p)) {
          const [copied] = await outDoc.copyPages(srcDoc, [p - 1]);
          outDoc.addPage(copied);
          continue;
        }

        const page = await proxy.getPage(p);
        const baseVp = page.getViewport({ scale: 1.0 });
        const hiresVp = page.getViewport({ scale: renderScale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(hiresVp.width));
        canvas.height = Math.max(1, Math.round(hiresVp.height));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) continue;

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport: hiresVp }).promise;

        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        applyGrayscaleToImageData(imgData.data, mode, contrastVal, brightnessVal, thresholdVal);
        ctx.putImageData(imgData, 0, 0);

        let embeddedImg;
        if (compression === 'png') {
          const pngUrl = canvas.toDataURL('image/png');
          embeddedImg = await outDoc.embedPng(pngUrl);
        } else {
          const q = compression === 'jpg-75' ? 0.75 : 0.9;
          const jpgUrl = canvas.toDataURL('image/jpeg', q);
          embeddedImg = await outDoc.embedJpg(jpgUrl);
        }

        const outPage = outDoc.addPage([baseVp.width, baseVp.height]);
        outPage.drawImage(embeddedImg, {
          x: 0,
          y: 0,
          width: baseVp.width,
          height: baseVp.height,
        });
      }

      setProgress({ pct: 96, status: 'Saving grayscale PDF...' });
      const outBytes = await outDoc.save({ useObjectStreams: true });
      const buf = new ArrayBuffer(outBytes.byteLength);
      new Uint8Array(buf).set(outBytes);
      const blob = new Blob([buf], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const outName = `${file.name.replace(/\.pdf$/i, '')}-grayscale.pdf`;

      setResultInfo({ url, size: blob.size, name: outName });
      setProgress({ pct: 100, status: 'Done!' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to convert PDF to grayscale.');
    } finally {
      setLoading(false);
    }
  };

  const resetAll = () => {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    setResultInfo(null);
    setFile(null);
    setPdfBuffer(null);
    setDocPassword('');
    setTotalPages(0);
    setError(null);
    setProgress(null);
    rawPreviewDataRef.current = null;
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
            aria-label="Upload PDF to convert to grayscale"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div className="flex flex-col items-center">
            <div className="w-11 h-11 bg-accent/10 text-accent rounded-xl mb-3 flex items-center justify-center group-hover:scale-105 transition-transform">
              <Contrast className="w-5 h-5" />
            </div>
            <p className="font-bold text-base text-text-primary mb-1">
              Select or Drop a PDF File
            </p>
            <p className="text-text-muted text-xs mb-3.5">
              Convert color PDFs to monochrome grayscale, crisp print-enhanced B&amp;W, or 1-bit scanned threshold with live preview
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
          {/* Left Settings */}
          <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm order-2 lg:order-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold text-base flex items-center gap-2">
                <Contrast className="w-4 h-4 text-accent" /> Grayscale Settings
              </h3>
              <button type="button" onClick={resetAll} className="btn bs px-2.5 py-1 text-xs">
                Start Over
              </button>
            </div>

            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-bg-secondary/50 border border-border text-xs">
              <FileText className="w-4 h-4 text-accent shrink-0" />
              <span className="font-medium truncate flex-1">{file.name}</span>
              <span className="text-text-muted shrink-0">
                {totalPages} pg • {(file.size / 1024).toFixed(0)} KB
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="fl">Grayscale Tone Mode</label>
              <select
                className="fi w-full text-xs font-medium"
                value={mode}
                onChange={(e) => setMode(e.target.value as GrayscaleMode)}
              >
                <option value="standard">Standard Grayscale (Natural Photographic Tones)</option>
                <option value="crisp-document">Crisp Document Print (Clean White Paper + Dark Ink)</option>
                <option value="bw-threshold">Pure Black &amp; White (1-Bit High Contrast Scan)</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="fl flex justify-between text-xs mb-1">
                  <span>Contrast</span>
                  <span>{contrastVal.toFixed(2)}×</span>
                </label>
                <input
                  type="range"
                  min={0.6}
                  max={2.2}
                  step={0.05}
                  value={contrastVal}
                  onChange={(e) => setContrastVal(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
              <div>
                <label className="fl flex justify-between text-xs mb-1">
                  <span>Brightness</span>
                  <span>{brightnessVal}</span>
                </label>
                <input
                  type="range"
                  min={-60}
                  max={60}
                  value={brightnessVal}
                  onChange={(e) => setBrightnessVal(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
            </div>

            {mode === 'bw-threshold' && (
              <div>
                <label className="fl flex justify-between text-xs mb-1">
                  <span>B&amp;W Threshold Cutoff</span>
                  <span>{thresholdVal}</span>
                </label>
                <input
                  type="range"
                  min={60}
                  max={220}
                  value={thresholdVal}
                  onChange={(e) => setThresholdVal(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="fg">
                <label className="fl text-xs">Resolution / DPI</label>
                <select
                  className="fi text-xs"
                  value={dpi}
                  onChange={(e) => setDpi(e.target.value as '150' | '200' | '300')}
                >
                  <option value="300">300 DPI Ultra HD</option>
                  <option value="200">200 DPI Sharp</option>
                  <option value="150">150 DPI Compact</option>
                </select>
              </div>
              <div className="fg">
                <label className="fl text-xs">Compression</label>
                <select
                  className="fi text-xs"
                  value={compression}
                  onChange={(e) => setCompression(e.target.value as OutputCompression)}
                >
                  <option value="jpg-90">High Quality JPG</option>
                  <option value="jpg-75">Small Size JPG</option>
                  <option value="png">Lossless PNG</option>
                </select>
              </div>
            </div>

            <div className="fg">
              <label className="fl text-xs">Pages to Convert (blank = all pages)</label>
              <input
                type="text"
                className="fi text-xs"
                value={pageRange}
                onChange={(e) => setPageRange(e.target.value)}
                placeholder="e.g., 1, 3-5 (empty = all pages)"
              />
            </div>

            {error && (
              <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/25 text-red-500 p-2.5 rounded-xl text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {loading && progress && (
              <div className="bg-bg-secondary/50 rounded-xl p-3 space-y-1.5">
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

            <button
              type="button"
              onClick={() => void handleConvertPdf()}
              disabled={loading}
              className="btn bp w-full gap-2"
            >
              {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Contrast className="w-4 h-4" />}
              {loading ? 'Converting to Grayscale...' : 'Convert PDF to Grayscale'}
            </button>

            {resultInfo && !loading && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    Grayscale PDF Ready ({(resultInfo.size / 1024).toFixed(0)} KB)
                  </span>
                </div>
                <a
                  href={resultInfo.url}
                  download={resultInfo.name}
                  className="btn bp w-full gap-2 text-xs"
                >
                  <Download className="w-4 h-4" /> Download {resultInfo.name}
                </a>
              </div>
            )}
          </div>

          {/* Right Live Before/After Preview */}
          <div className="lg:col-span-7 bg-surface border border-border rounded-2xl p-4 sm:p-5 flex flex-col gap-3 shadow-sm order-1 lg:order-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-text-secondary">
                Live Before / After Preview (Page {previewPage} of {totalPages})
              </span>
              {totalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={previewPage <= 1}
                    onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                    className="btn bs px-2.5 py-1 text-xs"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={previewPage >= totalPages}
                    onClick={() => setPreviewPage((p) => Math.min(totalPages, p + 1))}
                    className="btn bs px-2.5 py-1 text-xs"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1 min-h-0 bg-bg-secondary/60 rounded-lg p-2">
              <div className="flex flex-col items-center gap-1 min-h-0">
                <span className="text-[10px] font-semibold text-text-muted">Original Color</span>
                <canvas
                  ref={previewOrigCanvasRef}
                  className="max-w-full max-h-[calc(100dvh-11.5rem)] w-auto h-auto rounded border border-border bg-white shadow"
                />
              </div>
              <div className="flex flex-col items-center gap-1 min-h-0">
                <span className="text-[10px] font-semibold text-accent">Grayscale Output</span>
                <canvas
                  ref={previewGrayCanvasRef}
                  className="max-w-full max-h-[calc(100dvh-11.5rem)] w-auto h-auto rounded border border-accent/40 bg-white shadow"
                />
              </div>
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
