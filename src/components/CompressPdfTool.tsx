import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Upload,
  FileText,
  Download,
  RefreshCw,
  Lock,
  Unlock,
  Trash2,
  Eye,
  EyeOff,
  X,
  AlertCircle,
  Sliders,
  Target,
  Sparkles,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Gauge,
  ShieldCheck,
} from 'lucide-react';
import { PDFDocument } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import { checkIsPdfEncrypted, getDecryptedPdfBytes } from '../utils/pdfDecryption';
import {
  CachedEmbeddedImage,
  RenderedPageData,
  assemblePdfFromJpegs,
  buildVectorPreservingPdf,
  canvasToJpegBytes,
  extractCompressibleImages,
  openPdfJsDocument,
  renderPdfPagesHighFidelity,
  runLosslessOptimize,
} from '../utils/pdfCompressionEngine';

type CompressMode = 'target-kb' | 'manual' | 'lossless';

interface CompressionResult {
  bytes: Uint8Array;
  url: string;
  appliedDpi: number | null;
  appliedQuality: number | null;
  appliedImageScale: number | null;
  method: 'lossless' | 'vector-images' | 'recompressed' | 'original';
}

function formatKb(bytes: number): string {
  const kb = bytes / 1024;
  if (kb >= 1024) {
    return `${kb.toFixed(0)} KB (${(kb / 1024).toFixed(2)} MB)`;
  }
  return `${kb.toFixed(1)} KB`;
}

export default function CompressPdfTool() {
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [rawBytes, setRawBytes] = useState<Uint8Array | null>(null);
  const [decryptedBytes, setDecryptedBytes] = useState<Uint8Array | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [embeddedImageCount, setEmbeddedImageCount] = useState<number | null>(null);

  // Password modal state
  const [passwordPrompt, setPasswordPrompt] = useState<{ file: File; bytes: Uint8Array } | null>(null);
  const [modalPassword, setModalPassword] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalChecking, setModalChecking] = useState(false);
  const [showModalPassword, setShowModalPassword] = useState(false);
  const modalPasswordInputRef = useRef<HTMLInputElement | null>(null);

  // Compression settings
  const [mode, setMode] = useState<CompressMode>('target-kb');
  const [targetKb, setTargetKb] = useState<number>(200);
  const [targetKbInput, setTargetKbInput] = useState<string>('200');
  const [manualQuality, setManualQuality] = useState<number>(78);
  const [manualDpi, setManualDpi] = useState<number>(150);
  const [preserveVectorText, setPreserveVectorText] = useState<boolean>(true);
  const [strictVectorOnly, setStrictVectorOnly] = useState<boolean>(false);
  const [grayscale, setGrayscale] = useState<boolean>(false);
  const [stripMetadata, setStripMetadata] = useState<boolean>(true);

  // Live compression output & preview state
  const [compressing, setCompressing] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [result, setResult] = useState<CompressionResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [origProxy, setOrigProxy] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [previewProxy, setPreviewProxy] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [previewSource, setPreviewSource] = useState<'compressed' | 'original'>('compressed');
  const [previewPage, setPreviewPage] = useState(1);
  const [previewTotalPages, setPreviewTotalPages] = useState(0);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const pageRenderCacheRef = useRef<Map<string, RenderedPageData[]>>(new Map());
  const embeddedImagesCacheRef = useRef<CachedEmbeddedImage[] | null>(null);
  const runIdRef = useRef(0);
  const outputUrlRef = useRef<string | null>(null);

  const originalBytesLen = rawBytes?.length ?? pdfFile?.size ?? 0;
  const originalKb = Math.max(1, Math.round((originalBytesLen / 1024) * 10) / 10);
  const sliderMaxKb = Math.max(50, Math.ceil(originalKb));
  const sliderMinKb = Math.min(25, Math.max(10, Math.floor(originalKb * 0.15)));

  // Cleanup URLs and proxies on unmount
  useEffect(() => {
    return () => {
      runIdRef.current++;
      try {
        renderTaskRef.current?.cancel();
      } catch {
        // ignore
      }
      if (outputUrlRef.current) URL.revokeObjectURL(outputUrlRef.current);
    };
  }, []);

  useEffect(() => {
    if (passwordPrompt) {
      const t = window.setTimeout(() => modalPasswordInputRef.current?.focus(), 40);
      return () => window.clearTimeout(t);
    }
  }, [passwordPrompt]);

  const getEmbeddedImages = useCallback(async (pdfData: Uint8Array): Promise<CachedEmbeddedImage[]> => {
    if (embeddedImagesCacheRef.current !== null) {
      return embeddedImagesCacheRef.current;
    }
    const imgs = await extractCompressibleImages(pdfData);
    embeddedImagesCacheRef.current = imgs;
    setEmbeddedImageCount(imgs.length);
    return imgs;
  }, []);

  const getRenderedPagesForDpi = useCallback(
    async (pdfData: Uint8Array, dpi: number, isGray: boolean, runId: number): Promise<RenderedPageData[]> => {
      const cacheKey = `${dpi}_${isGray ? 'gray' : 'rgb'}`;
      const cached = pageRenderCacheRef.current.get(cacheKey);
      if (cached) return cached;

      const pages = await renderPdfPagesHighFidelity(
        pdfData,
        dpi,
        isGray,
        (msg) => {
          if (runId === runIdRef.current) setProgressText(msg);
        },
        () => runId !== runIdRef.current
      );

      if (runId === runIdRef.current && pages.length > 0) {
        if (pageRenderCacheRef.current.size > 6) {
          const firstKey = pageRenderCacheRef.current.keys().next().value;
          if (firstKey) pageRenderCacheRef.current.delete(firstKey);
        }
        pageRenderCacheRef.current.set(cacheKey, pages);
      }
      return pages;
    },
    []
  );

  const runCompression = useCallback(async () => {
    if (!decryptedBytes) return;
    const runId = ++runIdRef.current;
    setCompressing(true);
    setError(null);
    setProgressText('Analyzing PDF structure...');

    try {
      let finalBytes: Uint8Array = decryptedBytes;
      let appliedDpi: number | null = null;
      let appliedQuality: number | null = null;
      let appliedImageScale: number | null = null;
      let method: CompressionResult['method'] = 'lossless';

      if (mode === 'lossless') {
        const optimized = await runLosslessOptimize(decryptedBytes, stripMetadata);
        if (runId !== runIdRef.current) return;
        if (optimized.length <= decryptedBytes.length) {
          finalBytes = optimized;
          method = 'lossless';
        } else {
          finalBytes = decryptedBytes;
          method = 'original';
        }
      } else if (mode === 'manual') {
        const q = Math.max(0.15, Math.min(0.95, manualQuality / 100));
        const embeddedImages = preserveVectorText ? await getEmbeddedImages(decryptedBytes) : [];
        if (runId !== runIdRef.current) return;

        if (preserveVectorText && embeddedImages.length > 0) {
          setProgressText('Compressing embedded images (keeping 100% vector text)...');
          const imgScale = Math.min(1, Math.max(0.3, manualDpi / 200));
          const { bytes } = await buildVectorPreservingPdf(decryptedBytes, embeddedImages, {
            imageScale: imgScale,
            imageQuality: q,
            grayscale,
            stripMetadata,
          });
          if (runId !== runIdRef.current) return;
          if (bytes.length <= decryptedBytes.length || grayscale) {
            finalBytes = bytes;
            appliedQuality = manualQuality;
            appliedImageScale = Math.round(imgScale * 100);
            method = 'vector-images';
          } else {
            finalBytes = decryptedBytes;
            method = 'original';
          }
        } else if (preserveVectorText && embeddedImages.length === 0) {
          // Pure vector PDF with vector preservation enabled: optimize losslessly so zero text is degraded
          const lossless = await runLosslessOptimize(decryptedBytes, stripMetadata);
          if (runId !== runIdRef.current) return;
          finalBytes = lossless.length <= decryptedBytes.length ? lossless : decryptedBytes;
          method = lossless.length <= decryptedBytes.length ? 'lossless' : 'original';
        } else {
          const rendered = await getRenderedPagesForDpi(decryptedBytes, manualDpi, grayscale, runId);
          if (runId !== runIdRef.current) return;

          setProgressText('Packaging compressed PDF...');
          const jpegs = await Promise.all(
            rendered.map(async (rp) => ({
              jpgBytes: await canvasToJpegBytes(rp.canvas, q),
              widthPt: rp.widthPt,
              heightPt: rp.heightPt,
            }))
          );
          if (runId !== runIdRef.current) return;

          finalBytes = await assemblePdfFromJpegs(jpegs, stripMetadata);
          appliedDpi = manualDpi;
          appliedQuality = manualQuality;
          method = 'recompressed';
        }
      } else {
        // Target KB mode — Quality-First Hierarchy:
        // 1) Lossless Vector  2) Vector-Preserving Embedded Image Optimization  3) High-Fidelity Page Render
        const targetBytes = Math.max(5 * 1024, Math.round(targetKb * 1024));

        const losslessBytes = await runLosslessOptimize(decryptedBytes, stripMetadata);
        if (runId !== runIdRef.current) return;

        const bestLossless = losslessBytes.length <= decryptedBytes.length ? losslessBytes : decryptedBytes;
        if (!grayscale && bestLossless.length <= targetBytes) {
          finalBytes = bestLossless;
          method = losslessBytes.length <= decryptedBytes.length ? 'lossless' : 'original';
        } else {
          // Step 2: Try Vector-Preserving Image Compression across progressively tighter tiers
          setProgressText('Optimizing embedded images while keeping crisp vector text...');
          const embeddedImages = await getEmbeddedImages(decryptedBytes);
          if (runId !== runIdRef.current) return;

          let bestVectorCandidate: {
            bytes: Uint8Array;
            quality: number;
            scale: number;
          } | null = null;

          if (embeddedImages.length > 0) {
            const vectorTiers = [
              { scale: 1.0, quality: 0.88 },
              { scale: 1.0, quality: 0.74 },
              { scale: 0.85, quality: 0.66 },
              { scale: 0.7, quality: 0.56 },
              { scale: 0.55, quality: 0.46 },
              { scale: 0.42, quality: 0.36 },
            ];

            for (const tier of vectorTiers) {
              if (runId !== runIdRef.current) return;
              const { bytes } = await buildVectorPreservingPdf(decryptedBytes, embeddedImages, {
                imageScale: tier.scale,
                imageQuality: tier.quality,
                grayscale,
                stripMetadata,
              });
              if (runId !== runIdRef.current) return;

              if (!bestVectorCandidate || bytes.length < bestVectorCandidate.bytes.length) {
                bestVectorCandidate = {
                  bytes,
                  quality: Math.round(tier.quality * 100),
                  scale: Math.round(tier.scale * 100),
                };
              }
              if (bytes.length <= targetBytes) {
                break;
              }
            }
          }

          if (bestVectorCandidate && (bestVectorCandidate.bytes.length <= targetBytes || strictVectorOnly)) {
            finalBytes = bestVectorCandidate.bytes;
            appliedQuality = bestVectorCandidate.quality;
            appliedImageScale = bestVectorCandidate.scale;
            method = 'vector-images';
          } else if (strictVectorOnly) {
            finalBytes = bestLossless;
            method = losslessBytes.length <= decryptedBytes.length ? 'lossless' : 'original';
          } else {
            // Step 3: High-Fidelity Page Optimization fallback (with complete font/CMap/ICC/WASM support)
            const dpiTiers = [190, 155, 125, 100, 82, 68, 54];
            let bestCandidate: {
              bytes: Uint8Array;
              dpi: number;
              quality: number;
            } | null = null;

            for (const dpi of dpiTiers) {
              if (runId !== runIdRef.current) return;
              const rendered = await getRenderedPagesForDpi(decryptedBytes, dpi, grayscale, runId);
              if (runId !== runIdRef.current || rendered.length === 0) return;

              const overheadEst = 1400 + rendered.length * 650;
              const jpegBudget = Math.max(2048, targetBytes - overheadEst);

              const evalQuality = async (q: number) => {
                const jpegs = await Promise.all(
                  rendered.map(async (rp) => ({
                    jpgBytes: await canvasToJpegBytes(rp.canvas, q),
                    widthPt: rp.widthPt,
                    heightPt: rp.heightPt,
                  }))
                );
                const totalJpgBytes = jpegs.reduce((s, item) => s + item.jpgBytes.length, 0);
                return { jpegs, totalJpgBytes };
              };

              setProgressText(`Fitting under ${targetKb} KB (${dpi} DPI)...`);
              // Keep quality floor at 0.28 on higher DPIs so text never smears or vanishes
              const minQFloor = dpi >= 100 ? 0.3 : 0.2;
              const minCheck = await evalQuality(minQFloor);
              if (runId !== runIdRef.current) return;

              if (minCheck.totalJpgBytes > jpegBudget) {
                if (dpi === dpiTiers[dpiTiers.length - 1]) {
                  const tinyCheck = await evalQuality(0.14);
                  const assembled = await assemblePdfFromJpegs(tinyCheck.jpegs, stripMetadata);
                  bestCandidate = { bytes: assembled, dpi, quality: 14 };
                }
                continue;
              }

              let low = minQFloor;
              let high = 0.92;
              let bestQ = minQFloor;
              let bestJpegs = minCheck.jpegs;

              for (let iter = 0; iter < 6; iter++) {
                if (runId !== runIdRef.current) return;
                const mid = (low + high) / 2;
                const probe = await evalQuality(mid);
                if (probe.totalJpgBytes <= jpegBudget) {
                  bestQ = mid;
                  bestJpegs = probe.jpegs;
                  low = mid;
                } else {
                  high = mid;
                }
              }

              let assembled = await assemblePdfFromJpegs(bestJpegs, stripMetadata);
              if (assembled.length > targetBytes && bestQ > 0.16) {
                const adjustedQ = Math.max(0.14, bestQ * 0.88);
                const probe2 = await evalQuality(adjustedQ);
                const assembled2 = await assemblePdfFromJpegs(probe2.jpegs, stripMetadata);
                if (assembled2.length <= assembled.length) {
                  assembled = assembled2;
                  bestQ = adjustedQ;
                }
              }

              bestCandidate = {
                bytes: assembled,
                dpi,
                quality: Math.round(bestQ * 100),
              };
              break;
            }

            if (bestCandidate) {
              // Prefer vector-images if it came out smaller than rasterized fallback
              if (bestVectorCandidate && bestVectorCandidate.bytes.length <= bestCandidate.bytes.length) {
                finalBytes = bestVectorCandidate.bytes;
                appliedQuality = bestVectorCandidate.quality;
                appliedImageScale = bestVectorCandidate.scale;
                method = 'vector-images';
              } else {
                finalBytes = bestCandidate.bytes;
                appliedDpi = bestCandidate.dpi;
                appliedQuality = bestCandidate.quality;
                method = 'recompressed';
              }
            }
          }
        }
      }

      if (runId !== runIdRef.current) return;

      const blob = new Blob([finalBytes as BlobPart], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      if (outputUrlRef.current) {
        URL.revokeObjectURL(outputUrlRef.current);
      }
      outputUrlRef.current = url;

      setResult({
        bytes: finalBytes,
        url,
        appliedDpi,
        appliedQuality,
        appliedImageScale,
        method,
      });

      setProgressText('Updating live preview...');
      const outProxy = await openPdfJsDocument(finalBytes);

      if (runId !== runIdRef.current) {
        await outProxy.destroy().catch(() => {});
        return;
      }

      setPreviewProxy((prev) => {
        if (prev && typeof prev.destroy === 'function') {
          prev.destroy().catch(() => {});
        }
        return outProxy;
      });
      setPreviewTotalPages(outProxy.numPages);
      setPreviewPage((p) => Math.max(1, Math.min(outProxy.numPages, p)));
    } catch (err: any) {
      if (runId === runIdRef.current) {
        setError(err?.message || 'Failed to compress PDF.');
      }
    } finally {
      if (runId === runIdRef.current) {
        setCompressing(false);
        setProgressText(null);
      }
    }
  }, [
    decryptedBytes,
    mode,
    targetKb,
    manualQuality,
    manualDpi,
    preserveVectorText,
    strictVectorOnly,
    grayscale,
    stripMetadata,
    getEmbeddedImages,
    getRenderedPagesForDpi,
  ]);

  // Live KB adjustment: automatically re-compress cleanly (debounced) whenever settings change
  useEffect(() => {
    if (!decryptedBytes) return;
    const timer = window.setTimeout(() => {
      void runCompression();
    }, 240);
    return () => window.clearTimeout(timer);
  }, [
    decryptedBytes,
    mode,
    targetKb,
    manualQuality,
    manualDpi,
    preserveVectorText,
    strictVectorOnly,
    grayscale,
    stripMetadata,
    runCompression,
  ]);

  // Render active preview page onto canvas safely with RenderTask cancellation & crisp HiDPI scaling
  useEffect(() => {
    const activeDoc = previewSource === 'original' ? origProxy : previewProxy;
    if (!activeDoc || !previewCanvasRef.current) return;

    let cancelled = false;
    const render = async () => {
      try {
        renderTaskRef.current?.cancel();
      } catch {
        // ignore
      }
      renderTaskRef.current = null;

      const safePage = Math.max(1, Math.min(activeDoc.numPages, previewPage));
      const page = await activeDoc.getPage(safePage);
      if (cancelled) return;

      const baseVp = page.getViewport({ scale: 1 });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetCssWidth = Math.min(720, Math.max(460, baseVp.width * 1.15));
      const cssScale = targetCssWidth / Math.max(1, baseVp.width);
      const vp = page.getViewport({ scale: cssScale * dpr });

      const canvas = previewCanvasRef.current;
      if (!canvas || cancelled) return;
      canvas.width = Math.max(1, Math.round(vp.width));
      canvas.height = Math.max(1, Math.round(vp.height));
      canvas.style.width = `${Math.round(vp.width / dpr)}px`;
      canvas.style.maxWidth = '100%';
      canvas.style.height = 'auto';

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const task = page.render({
        canvas,
        canvasContext: ctx,
        viewport: vp,
        annotationMode: pdfjsLib.AnnotationMode.ENABLE,
      });
      renderTaskRef.current = task;
      await task.promise;
    };

    render().catch((e) => {
      if (e?.name !== 'RenderingCancelledException') {
        console.error('Compressed preview render error:', e);
      }
    });

    return () => {
      cancelled = true;
      try {
        renderTaskRef.current?.cancel();
      } catch {
        // ignore
      }
    };
  }, [previewProxy, origProxy, previewSource, previewPage]);

  const initUnlockedPdf = async (file: File, origBytes: Uint8Array, cleanBytes: Uint8Array) => {
    pageRenderCacheRef.current.clear();
    embeddedImagesCacheRef.current = null;
    setEmbeddedImageCount(null);
    setPdfFile(file);
    setRawBytes(origBytes);
    setDecryptedBytes(cleanBytes);
    setPreviewPage(1);
    setPreviewSource('compressed');
    setError(null);

    try {
      const proxy = await openPdfJsDocument(cleanBytes);
      setOrigProxy((prev) => {
        if (prev && typeof prev.destroy === 'function') prev.destroy().catch(() => {});
        return proxy;
      });
      setNumPages(proxy.numPages);
    } catch {
      try {
        const doc = await PDFDocument.load(cleanBytes);
        setNumPages(doc.getPageCount());
      } catch {
        setNumPages(0);
      }
    }

    const origKbRounded = Math.max(10, Math.round(origBytes.length / 1024));
    // Quality-preserving default target (~70% of original size) so crisp vector quality is kept automatically
    const suggested = Math.max(25, Math.min(origKbRounded, Math.round(origKbRounded * 0.7)));
    setTargetKb(suggested);
    setTargetKbInput(String(suggested));
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);

    const buf = await file.arrayBuffer();
    const u8 = new Uint8Array(buf);
    const encrypted = await checkIsPdfEncrypted(buf).catch(() => false);

    if (encrypted) {
      try {
        const { bytes } = await getDecryptedPdfBytes(u8, '');
        await initUnlockedPdf(file, u8, bytes);
      } catch {
        setModalPassword('');
        setModalError(null);
        setShowModalPassword(false);
        setPasswordPrompt({ file, bytes: u8 });
      }
      return;
    }

    try {
      const { bytes } = await getDecryptedPdfBytes(u8, '');
      await initUnlockedPdf(file, u8, bytes);
    } catch (err: any) {
      const msg = err?.message || '';
      if (msg.toLowerCase().includes('password')) {
        setModalPassword('');
        setModalError(null);
        setShowModalPassword(false);
        setPasswordPrompt({ file, bytes: u8 });
      } else {
        setError('Could not read PDF file: ' + (msg || 'Invalid PDF.'));
      }
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordPrompt) return;
    const rawPwd = modalPassword;
    const trimmed = rawPwd.trim();
    if (!rawPwd && !trimmed) {
      setModalError('Please enter the PDF password.');
      modalPasswordInputRef.current?.focus();
      return;
    }

    setModalChecking(true);
    setModalError(null);
    try {
      const candidates = rawPwd === trimmed ? [rawPwd] : [rawPwd, trimmed];
      let unlocked: Uint8Array | null = null;
      for (const c of candidates) {
        if (!c) continue;
        try {
          const res = await getDecryptedPdfBytes(passwordPrompt.bytes, c);
          unlocked = res.bytes;
          break;
        } catch {
          // continue
        }
      }
      if (!unlocked) {
        setModalError('Incorrect password. Please check Caps Lock and try again.');
        modalPasswordInputRef.current?.focus();
        modalPasswordInputRef.current?.select();
        return;
      }
      const f = passwordPrompt.file;
      const orig = passwordPrompt.bytes;
      setPasswordPrompt(null);
      setModalPassword('');
      setShowModalPassword(false);
      await initUnlockedPdf(f, orig, unlocked);
    } finally {
      setModalChecking(false);
    }
  };

  const resetAll = () => {
    runIdRef.current++;
    try {
      renderTaskRef.current?.cancel();
    } catch {
      // ignore
    }
    pageRenderCacheRef.current.clear();
    embeddedImagesCacheRef.current = null;
    setEmbeddedImageCount(null);
    if (outputUrlRef.current) {
      URL.revokeObjectURL(outputUrlRef.current);
      outputUrlRef.current = null;
    }
    setPdfFile(null);
    setRawBytes(null);
    setDecryptedBytes(null);
    setNumPages(0);
    setResult(null);
    setOrigProxy((prev) => {
      if (prev && typeof prev.destroy === 'function') prev.destroy().catch(() => {});
      return null;
    });
    setPreviewProxy((prev) => {
      if (prev && typeof prev.destroy === 'function') prev.destroy().catch(() => {});
      return null;
    });
    setPreviewPage(1);
    setPreviewTotalPages(0);
    setError(null);
    setProgressText(null);
    setCompressing(false);
  };

  const handleDownload = () => {
    if (!result?.url) return;
    const baseName = pdfFile?.name ? pdfFile.name.replace(/\.pdf$/i, '') : 'compressed';
    const a = document.createElement('a');
    a.href = result.url;
    a.download = `${baseName}_compressed_${Math.round(result.bytes.length / 1024)}KB.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const applyTargetKbValue = (nextKb: number) => {
    const clamped = Math.max(5, Math.min(50000, Math.round(nextKb)));
    setTargetKb(clamped);
    setTargetKbInput(String(clamped));
  };

  const passwordModal = passwordPrompt ? (
    <div
      className="fixed inset-0 z-[120] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="compress-pdf-password-title"
      onClick={() => !modalChecking && setPasswordPrompt(null)}
    >
      <div
        className="bg-surface border border-border rounded-2xl shadow-2xl w-full max-w-md p-5 sm:p-6 space-y-4 text-left"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 id="compress-pdf-password-title" className="text-base sm:text-lg font-bold text-text-primary leading-tight">
                Password Required
              </h3>
              <p className="text-xs text-text-muted mt-0.5">
                This PDF is encrypted. Enter its password to unlock and compress it.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !modalChecking && setPasswordPrompt(null)}
            disabled={modalChecking}
            aria-label="Close password popup"
            className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-secondary"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-bg-secondary border border-border text-xs text-text-secondary min-w-0">
          <FileText className="w-4 h-4 text-accent shrink-0" />
          <span className="font-medium truncate">{passwordPrompt.file.name}</span>
        </div>

        <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
          <div className="relative">
            <input
              ref={modalPasswordInputRef}
              type={showModalPassword ? 'text' : 'password'}
              value={modalPassword}
              onChange={(e) => {
                setModalPassword(e.target.value);
                if (modalError) setModalError(null);
              }}
              placeholder="Enter PDF password"
              autoComplete="off"
              className={`fi w-full pr-10 ${modalError ? 'border-red-500' : ''}`}
              disabled={modalChecking}
            />
            <button
              type="button"
              onClick={() => setShowModalPassword((v) => !v)}
              aria-label={showModalPassword ? 'Hide password' : 'Show password'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-text-muted hover:text-text-primary"
            >
              {showModalPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {modalError && (
            <div className="flex items-start gap-2 p-2.5 rounded-xl bg-red-500/10 border border-red-500/25 text-red-600 text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{modalError}</span>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => !modalChecking && setPasswordPrompt(null)}
              disabled={modalChecking}
              className="btn bs px-4 py-2 text-xs sm:text-sm"
            >
              Cancel
            </button>
            <button type="submit" disabled={modalChecking} className="btn bp px-5 py-2 text-xs sm:text-sm gap-1.5">
              {modalChecking ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Unlock className="w-3.5 h-3.5" />}
              {modalChecking ? 'Unlocking...' : 'Unlock PDF'}
            </button>
          </div>
        </form>
      </div>
    </div>
  ) : null;

  if (!pdfFile) {
    return (
      <>
        <div className="w-full max-w-lg mx-auto border-2 border-dashed border-border rounded-2xl px-4 py-5 sm:px-6 sm:py-6 text-center bg-bg-secondary/35 hover:border-accent/60 hover:bg-bg-secondary/60 transition-all cursor-pointer relative group">
          <input
            type="file"
            accept="application/pdf"
            onChange={handleFileUpload}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div className="flex flex-col items-center">
            <div className="w-10 h-10 sm:w-11 sm:h-11 bg-accent/10 text-accent rounded-xl mb-2.5 flex items-center justify-center transition-transform group-hover:scale-105">
              <Upload className="w-5 h-5" />
            </div>
            <p className="font-bold text-sm sm:text-base text-text-primary mb-0.5">Select or Drop PDF to Compress</p>
            <p className="text-text-muted text-xs mb-3">
              Preserves sharp vector text & quality while hitting your Target Size in KB
            </p>
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent group-hover:bg-accent-hover text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors">
              <Upload className="w-3.5 h-3.5 shrink-0" />
              Select PDF
            </span>
            <p className="mt-2.5 text-[11px] font-medium text-text-muted">Supports: PDF (including password-protected)</p>
          </div>
        </div>
        {passwordModal}
      </>
    );
  }

  const outBytesLen = result?.bytes.length ?? 0;
  const outKb = outBytesLen / 1024;
  const savedPct =
    originalBytesLen > 0 && outBytesLen > 0
      ? Math.round(((originalBytesLen - outBytesLen) / originalBytesLen) * 1000) / 10
      : 0;
  const isTargetMet = mode === 'target-kb' && outBytesLen > 0 && outKb <= targetKb + 0.5;
  const isVectorSafe =
    result?.method === 'lossless' || result?.method === 'original' || result?.method === 'vector-images';

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-5">
        {/* Left Controls Panel */}
        <div className="bg-surface border border-border rounded-2xl p-3 sm:p-5 flex flex-col gap-4 order-2 lg:order-1 shadow-sm">
          {/* File Header */}
          <div className="flex items-center justify-between bg-bg-secondary rounded-xl px-3 py-2 sm:px-3.5 sm:py-2.5 border border-border">
            <div className="flex items-center gap-2 overflow-hidden min-w-0">
              <FileText className="w-4 h-4 text-accent shrink-0" />
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-semibold truncate">{pdfFile.name}</p>
                <p className="text-[11px] text-text-muted">
                  Original: <strong className="text-text-primary">{formatKb(originalBytesLen)}</strong>
                  {numPages > 0 ? ` • ${numPages} ${numPages === 1 ? 'page' : 'pages'}` : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={resetAll}
              className="text-red-500 hover:bg-red-500/10 p-1.5 rounded-md transition-colors shrink-0"
              title="Remove PDF"
              aria-label="Remove PDF"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          {/* Live KB Comparison Card */}
          <div className="rounded-xl border border-border bg-bg-secondary/50 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-text-secondary flex items-center gap-1.5">
                <Gauge className="w-4 h-4 text-accent" /> Live Output Size
              </span>
              {compressing ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent">
                  <RefreshCw className="w-3 h-3 animate-spin" /> Calculating...
                </span>
              ) : result ? (
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                    savedPct > 0
                      ? 'bg-emerald-500/15 text-emerald-700'
                      : 'bg-bg-secondary text-text-secondary'
                  }`}
                >
                  {savedPct > 0 ? `-${savedPct}% smaller` : 'Optimized'}
                </span>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="bg-surface border border-border rounded-lg px-3 py-2">
                <p className="text-[10px] uppercase tracking-wider text-text-muted font-semibold">Original</p>
                <p className="text-sm font-bold text-text-primary">{formatKb(originalBytesLen)}</p>
              </div>
              <div className="bg-surface border border-accent/30 rounded-lg px-3 py-2">
                <p className="text-[10px] uppercase tracking-wider text-accent font-semibold">Compressed (Live)</p>
                <p className="text-sm font-extrabold text-accent">{result ? formatKb(outBytesLen) : '—'}</p>
              </div>
            </div>

            {result && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-muted pt-0.5">
                <span className="inline-flex items-center gap-1">
                  {isVectorSafe && <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                  {result.method === 'lossless' || result.method === 'original'
                    ? '100% crisp vector text & original quality preserved'
                    : result.method === 'vector-images'
                      ? `100% crisp vector text preserved • images ${result.appliedQuality}% (${result.appliedImageScale}% res)`
                      : `High-fidelity render at ${result.appliedDpi} DPI • ${result.appliedQuality}% quality`}
                </span>
                {mode === 'target-kb' && (
                  <span className={`font-bold ${isTargetMet ? 'text-emerald-600' : 'text-amber-600'}`}>
                    {isTargetMet ? `Under ${targetKb} KB ✓` : `Closest to ${targetKb} KB`}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Mode Selector Tabs */}
          <div className="grid grid-cols-3 gap-1.5 bg-bg-secondary p-1 rounded-xl border border-border">
            <button
              type="button"
              onClick={() => setMode('target-kb')}
              className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                mode === 'target-kb'
                  ? 'bg-surface text-accent shadow-sm border border-border/60'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <Target className="w-3.5 h-3.5 shrink-0" /> Target KB
            </button>
            <button
              type="button"
              onClick={() => setMode('manual')}
              className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                mode === 'manual'
                  ? 'bg-surface text-accent shadow-sm border border-border/60'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <Sliders className="w-3.5 h-3.5 shrink-0" /> Live Sliders
            </button>
            <button
              type="button"
              onClick={() => setMode('lossless')}
              className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                mode === 'lossless'
                  ? 'bg-surface text-accent shadow-sm border border-border/60'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" /> Lossless
            </button>
          </div>

          {/* Mode 1: Target Size in KB + Live Adjustment */}
          {mode === 'target-kb' && (
            <div className="space-y-3.5 border border-border rounded-xl p-3.5 bg-bg-secondary/25">
              <div className="fg">
                <label className="fl flex items-center justify-between">
                  <span>Set Target File Size (KB)</span>
                  <span className="text-xs font-bold text-accent">{targetKb} KB</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={5}
                    max={50000}
                    value={targetKbInput}
                    onChange={(e) => {
                      const valStr = e.target.value;
                      setTargetKbInput(valStr);
                      const parsed = parseFloat(valStr);
                      if (!isNaN(parsed) && parsed >= 5) {
                        setTargetKb(Math.min(50000, Math.round(parsed)));
                      }
                    }}
                    onBlur={() => {
                      const parsed = parseFloat(targetKbInput);
                      if (isNaN(parsed) || parsed < 5) {
                        setTargetKbInput(String(targetKb));
                      }
                    }}
                    className="fi flex-1 font-bold"
                    placeholder="e.g. 200"
                  />
                  <span className="text-xs font-bold text-text-secondary px-2.5 py-2 bg-surface border border-border rounded-lg">
                    KB
                  </span>
                </div>
              </div>

              {/* Live Target KB Slider */}
              <div className="fg">
                <label className="fl flex items-center justify-between text-[11px]">
                  <span>Live KB Slider Adjustment</span>
                  <span className="text-text-muted">
                    {sliderMinKb} KB – {sliderMaxKb} KB
                  </span>
                </label>
                <input
                  type="range"
                  min={sliderMinKb}
                  max={sliderMaxKb}
                  step={Math.max(1, Math.round((sliderMaxKb - sliderMinKb) / 100))}
                  value={Math.max(sliderMinKb, Math.min(sliderMaxKb, targetKb))}
                  onChange={(e) => applyTargetKbValue(Number(e.target.value))}
                  className="w-full accent-accent cursor-pointer"
                />
              </div>

              {/* Quick Portal Presets */}
              <div className="fg">
                <label className="fl text-[11px] text-text-muted">Quick KB Presets</label>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  {[50, 100, 200, 300, 500, 1024].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => applyTargetKbValue(preset)}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition-colors ${
                        targetKb === preset
                          ? 'bg-accent text-white border-accent'
                          : 'bg-surface border-border text-text-secondary hover:border-accent/50'
                      }`}
                    >
                      {preset === 1024 ? '1 MB' : `${preset} KB`}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Mode 2: Manual Live Quality & Resolution Sliders */}
          {mode === 'manual' && (
            <div className="space-y-3.5 border border-border rounded-xl p-3.5 bg-bg-secondary/25">
              <div className="fg">
                <label className="fl flex items-center justify-between">
                  <span>Compression Quality (Live KB)</span>
                  <span className="text-xs font-bold text-accent">{manualQuality}%</span>
                </label>
                <input
                  type="range"
                  min={15}
                  max={95}
                  step={1}
                  value={manualQuality}
                  onChange={(e) => setManualQuality(Number(e.target.value))}
                  className="w-full accent-accent cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-text-muted">
                  <span>Smaller KB (15%)</span>
                  <span>Balanced (75%)</span>
                  <span>Max Sharpness (95%)</span>
                </div>
              </div>

              <div className="fg">
                <label className="fl flex items-center justify-between">
                  <span>{preserveVectorText ? 'Embedded Image Resolution' : 'Page Resolution (DPI)'}</span>
                  <span className="text-xs font-bold text-accent">{manualDpi} DPI</span>
                </label>
                <input
                  type="range"
                  min={72}
                  max={220}
                  step={5}
                  value={manualDpi}
                  onChange={(e) => setManualDpi(Number(e.target.value))}
                  className="w-full accent-accent cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-text-muted">
                  <span>72 DPI (Compact)</span>
                  <span>150 DPI (Clear)</span>
                  <span>220 DPI (HD Print)</span>
                </div>
              </div>

              <label className="flex items-start gap-2.5 cursor-pointer text-xs font-medium text-text-primary select-none pt-1">
                <input
                  type="checkbox"
                  checked={preserveVectorText}
                  onChange={(e) => setPreserveVectorText(e.target.checked)}
                  className="w-4 h-4 mt-0.5 rounded accent-accent"
                />
                <span>
                  Keep text 100% crisp vector (compresses embedded photos only
                  {embeddedImageCount === 0 ? ' — this PDF is pure vector, uncheck to re-render pages smaller' : ''})
                </span>
              </label>
            </div>
          )}

          {/* Mode 3: Lossless info */}
          {mode === 'lossless' && (
            <div className="rounded-xl border border-border bg-bg-secondary/25 p-3.5 text-xs text-text-secondary">
              Optimizes PDF object tables, streams, and metadata without converting text or vector graphics to images.
              Best when you want 100% selectable text and zero visual change.
            </div>
          )}

          {/* Extra Space-Saving & Quality Guard Options */}
          <div className="space-y-2.5 pt-1">
            {mode === 'target-kb' && (
              <label className="flex items-start gap-2.5 cursor-pointer text-xs font-medium text-text-primary select-none">
                <input
                  type="checkbox"
                  checked={strictVectorOnly}
                  onChange={(e) => setStrictVectorOnly(e.target.checked)}
                  className="w-4 h-4 mt-0.5 rounded accent-accent"
                />
                <span>Strict Vector Quality Lock (never rasterize text, even if larger than Target KB)</span>
              </label>
            )}
            {mode !== 'lossless' && (
              <label className="flex items-center gap-2.5 cursor-pointer text-xs font-medium text-text-primary select-none">
                <input
                  type="checkbox"
                  checked={grayscale}
                  onChange={(e) => setGrayscale(e.target.checked)}
                  className="w-4 h-4 rounded accent-accent"
                />
                <span>Convert images/pages to Grayscale (extra KB savings for forms & scans)</span>
              </label>
            )}
            <label className="flex items-center gap-2.5 cursor-pointer text-xs font-medium text-text-primary select-none">
              <input
                type="checkbox"
                checked={stripMetadata}
                onChange={(e) => setStripMetadata(e.target.checked)}
                className="w-4 h-4 rounded accent-accent"
              />
              <span>Strip hidden document metadata for extra KB savings</span>
            </label>
          </div>

          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-2.5 mt-auto pt-2">
            <button
              type="button"
              onClick={() => void runCompression()}
              disabled={compressing || !decryptedBytes}
              className="btn bs flex-1 gap-2"
            >
              <RefreshCw className={`w-4 h-4 ${compressing ? 'animate-spin' : ''}`} />
              {compressing ? 'Optimizing...' : 'Re-Compress'}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              disabled={!result || compressing}
              className="btn bp flex-1 gap-2"
            >
              <Download className="w-4 h-4" />
              {result ? `Download (${Math.round(outKb)} KB)` : 'Download PDF'}
            </button>
          </div>
        </div>

        {/* Right Live Compressed PDF Preview */}
        <div className="bg-surface border border-border rounded-2xl p-3 sm:p-5 flex flex-col gap-3 order-1 lg:order-2 shadow-sm min-h-[280px] sm:min-h-[460px]">
          {error && (
            <div className="bg-red-500/10 border border-red-500/20 text-red-500 p-3 rounded-xl text-xs sm:text-sm">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border">
            <div className="flex items-center gap-2">
              <CheckCircle2 className={`w-4 h-4 ${result && !compressing ? 'text-emerald-600' : 'text-text-muted'}`} />
              <span className="text-xs sm:text-sm font-bold text-text-primary">
                {previewSource === 'original' ? 'Original Input Preview' : 'Compressed Output Preview'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {origProxy && previewProxy && (
                <div className="inline-flex rounded-lg border border-border bg-bg-secondary p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setPreviewSource('compressed')}
                    className={`px-2.5 py-1 rounded-md transition-colors ${
                      previewSource === 'compressed' ? 'bg-surface text-accent shadow-xs' : 'text-text-secondary'
                    }`}
                  >
                    Compressed
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewSource('original')}
                    className={`px-2.5 py-1 rounded-md transition-colors ${
                      previewSource === 'original' ? 'bg-surface text-accent shadow-xs' : 'text-text-secondary'
                    }`}
                  >
                    Original
                  </button>
                </div>
              )}

              {previewTotalPages > 0 && (
                <div className="flex items-center gap-1.5 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                    disabled={previewPage <= 1}
                    className="p-1.5 rounded-md border border-border hover:bg-bg-secondary disabled:opacity-40"
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2">
                    Page {previewPage} / {previewTotalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewPage((p) => Math.min(previewTotalPages, p + 1))}
                    disabled={previewPage >= previewTotalPages}
                    className="p-1.5 rounded-md border border-border hover:bg-bg-secondary disabled:opacity-40"
                    aria-label="Next page"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="relative flex-1 bg-bg-secondary rounded-xl p-2 sm:p-3 flex items-center justify-center overflow-auto min-h-[240px] sm:min-h-[380px] max-h-[64vh] border border-border/60">
            {compressing && (
              <div className="absolute inset-0 z-20 bg-surface/75 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 p-4 text-center">
                <RefreshCw className="w-6 h-6 text-accent animate-spin" />
                <p className="text-xs font-bold text-text-primary">{progressText || 'Compressing PDF...'}</p>
              </div>
            )}

            {(previewSource === 'original' ? origProxy : previewProxy) ? (
              <div className="shadow-lg border border-border bg-white max-w-full">
                <canvas ref={previewCanvasRef} className="block max-w-full h-auto" />
              </div>
            ) : (
              <div className="text-center text-text-muted text-xs sm:text-sm py-12">
                {compressing ? 'Preparing compressed preview...' : 'Compressed PDF preview will appear here.'}
              </div>
            )}
          </div>

          {result && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-3">
              <div className="text-xs text-emerald-800 dark:text-emerald-300 font-medium">
                Ready: <strong>{formatKb(outBytesLen)}</strong>
                {savedPct > 0 ? ` (${savedPct}% reduced from ${formatKb(originalBytesLen)})` : ''}
              </div>
              <button
                type="button"
                onClick={handleDownload}
                disabled={compressing}
                className="btn bp text-xs py-2 px-4 gap-1.5 shrink-0"
              >
                <Download className="w-3.5 h-3.5" /> Download Compressed PDF
              </button>
            </div>
          )}
        </div>
      </div>
      {passwordModal}
    </>
  );
}
