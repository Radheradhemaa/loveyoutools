import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  Maximize2,
  Printer,
  RefreshCw,
} from 'lucide-react';
import { PDFDocument, degrees, rgb } from 'pdf-lib';
import {
  PAPER_SIZES_PT,
  PdfDropZone,
  PdfUnlockModal,
  downloadBytesAsFile,
  openPdfProxy,
  parsePageRange,
  preparePdfBufferWithPrompt,
  renderProxyPageToCanvas,
  pdfjsLib,
} from './pdfShared';
import { getDecryptedPdfBytes } from '../utils/pdfDecryption';

export default function PdfBookletLayoutTools({ toolId }: { toolId: string }) {
  switch (toolId) {
    case 'pdf-booklet-maker':
      return <PdfBookletMaker />;
    case 'pdf-print-layout-optimizer':
      return <PdfPrintLayoutOptimizer />;
    case 'pdf-page-size-converter':
      return <PdfPageSizeConverter />;
    default:
      return <PdfBookletMaker />;
  }
}

/* ============================================================================
 * 1. PDF BOOKLET MAKER (Saddle-Stitch Print Imposition)
 * ============================================================================ */
function PdfBookletMaker() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [thumbs, setThumbs] = useState<Record<number, HTMLCanvasElement>>({});
  const [sheetIdx, setSheetIdx] = useState(0);

  const [paperId, setPaperId] = useState('a4');
  const [bindingDir, setBindingDir] = useState<'ltr' | 'rtl'>('ltr');
  const [duplexFlip, setDuplexFlip] = useState<'short-edge' | 'long-edge'>('short-edge');
  const [outerMargin, setOuterMargin] = useState(14);
  const [gutterMargin, setGutterMargin] = useState(16);
  const [showFoldMarks, setShowFoldMarks] = useState(true);

  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingEnc, setPendingEnc] = useState<{ file: File; buf: ArrayBuffer } | null>(null);
  const [unlockErr, setUnlockErr] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const proxyRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);

  useEffect(() => {
    return () => {
      void proxyRef.current?.destroy();
    };
  }, []);

  const openReadyPdf = async (f: File, bytes: Uint8Array) => {
    setError(null);
    const proxy = await openPdfProxy(bytes);
    await proxyRef.current?.destroy();
    proxyRef.current = proxy;
    setFile(f);
    setPdfBytes(bytes);
    setTotalPages(proxy.numPages);
    setSheetIdx(0);

    const rendered: Record<number, HTMLCanvasElement> = {};
    const limit = Math.min(proxy.numPages, 40);
    for (let p = 1; p <= limit; p++) {
      const { canvas } = await renderProxyPageToCanvas(proxy, p, 0.7);
      rendered[p] = canvas;
    }
    setThumbs(rendered);
  };

  // Compute saddle-stitch spreads: padded to multiple of 4
  const spreads = useMemo(() => {
    if (totalPages === 0) return [];
    const padded = Math.ceil(totalPages / 4) * 4;
    const sheetCount = padded / 4;
    const out: { sheet: number; side: 'Front' | 'Back'; leftPage: number | null; rightPage: number | null }[] = [];

    for (let s = 0; s < sheetCount; s++) {
      const frontA = padded - 2 * s;
      const frontB = 2 * s + 1;
      const backA = 2 * s + 2;
      const backB = padded - 2 * s - 1;

      const toVal = (p: number) => (p <= totalPages ? p : null);
      if (bindingDir === 'ltr') {
        out.push({ sheet: s + 1, side: 'Front', leftPage: toVal(frontA), rightPage: toVal(frontB) });
        out.push({ sheet: s + 1, side: 'Back', leftPage: toVal(backA), rightPage: toVal(backB) });
      } else {
        out.push({ sheet: s + 1, side: 'Front', leftPage: toVal(frontB), rightPage: toVal(frontA) });
        out.push({ sheet: s + 1, side: 'Back', leftPage: toVal(backB), rightPage: toVal(backA) });
      }
    }
    return out;
  }, [totalPages, bindingDir]);

  const activeSpread = spreads[sheetIdx] || null;

  const handleExport = async () => {
    if (!pdfBytes || !file || spreads.length === 0) return;
    setProcessing(true);
    setError(null);
    try {
      const srcDoc = await PDFDocument.load(pdfBytes);
      const outDoc = await PDFDocument.create();
      const spec = PAPER_SIZES_PT.find((p) => p.id === paperId) || PAPER_SIZES_PT[0];
      // Booklet uses Landscape orientation of target paper
      const sheetW = Math.max(spec.widthPt, spec.heightPt);
      const sheetH = Math.min(spec.widthPt, spec.heightPt);

      const embeddedPages = await outDoc.embedPages(srcDoc.getPages());
      const halfW = sheetW / 2;

      for (const sp of spreads) {
        const outPage = outDoc.addPage([sheetW, sheetH]);
        if (sp.side === 'Back' && duplexFlip === 'long-edge') {
          outPage.setRotation(degrees(180));
        }

        const slotW = halfW - outerMargin - gutterMargin;
        const slotH = sheetH - outerMargin * 2;

        const placeInSlot = (pageNum: number | null, slotX: number) => {
          if (!pageNum) return;
          const emb = embeddedPages[pageNum - 1];
          if (!emb) return;
          const scale = Math.min(slotW / emb.width, slotH / emb.height);
          const dw = emb.width * scale;
          const dh = emb.height * scale;
          const dx = slotX + (slotW - dw) / 2;
          const dy = outerMargin + (slotH - dh) / 2;
          outPage.drawPage(emb, { x: dx, y: dy, width: dw, height: dh });
        };

        placeInSlot(sp.leftPage, outerMargin);
        placeInSlot(sp.rightPage, halfW + gutterMargin);

        if (showFoldMarks) {
          outPage.drawLine({
            start: { x: halfW, y: 0 },
            end: { x: halfW, y: 14 },
            thickness: 0.75,
            color: rgb(0.45, 0.45, 0.45),
          });
          outPage.drawLine({
            start: { x: halfW, y: sheetH },
            end: { x: halfW, y: sheetH - 14 },
            thickness: 0.75,
            color: rgb(0.45, 0.45, 0.45),
          });
        }
      }

      const outBytes = await outDoc.save();
      downloadBytesAsFile(outBytes, `${file.name.replace(/\.pdf$/i, '')}-booklet.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate booklet PDF.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-4">
      <PdfUnlockModal
        open={Boolean(pendingEnc)}
        onClose={() => setPendingEnc(null)}
        error={unlockErr}
        unlocking={unlocking}
        onUnlock={async (pwd) => {
          if (!pendingEnc) return;
          setUnlocking(true);
          setUnlockErr(null);
          try {
            const { bytes } = await getDecryptedPdfBytes(pendingEnc.buf, pwd);
            setPendingEnc(null);
            await openReadyPdf(pendingEnc.file, bytes);
          } catch (err) {
            setUnlockErr(err instanceof Error ? err.message : 'Incorrect password.');
          } finally {
            setUnlocking(false);
          }
        }}
      />

      {!file ? (
        <PdfDropZone
          title="Select or Drop a PDF to Build a Print-Ready Booklet"
          subtitle="Automatically orders pages for double-sided saddle-stitch folding, pads blanks to multiples of 4, and previews every spread"
          onFileSelected={(f) =>
            void preparePdfBufferWithPrompt(
              f,
              (pf, pb) => setPendingEnc({ file: pf, buf: pb }),
              (rf, _rb, bytes) => void openReadyPdf(rf, bytes),
              setError
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm order-2 lg:order-1">
            <h3 className="font-bold text-base flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-accent" /> Booklet Imposition Settings
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="fl text-xs mb-1">Sheet Paper Size</label>
                <select value={paperId} onChange={(e) => setPaperId(e.target.value)} className="fi w-full text-xs">
                  {PAPER_SIZES_PT.filter((p) => ['a4', 'letter', 'legal', 'a3'].includes(p.id)).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="fl text-xs mb-1">Binding Direction</label>
                <select
                  value={bindingDir}
                  onChange={(e) => setBindingDir(e.target.value as 'ltr' | 'rtl')}
                  className="fi w-full text-xs"
                >
                  <option value="ltr">Left-to-Right (Standard)</option>
                  <option value="rtl">Right-to-Left (Manga / Arabic)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="fl text-xs mb-1">Double-Sided Printer Flip</label>
              <select
                value={duplexFlip}
                onChange={(e) => setDuplexFlip(e.target.value as 'short-edge' | 'long-edge')}
                className="fi w-full text-xs"
              >
                <option value="short-edge">Flip on Short Edge (Standard Landscape Booklet)</option>
                <option value="long-edge">Flip on Long Edge (Rotate Back 180°)</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="fl text-[11px] mb-1">Outer Margin ({outerMargin} pt)</label>
                <input
                  type="range"
                  min={0}
                  max={48}
                  value={outerMargin}
                  onChange={(e) => setOuterMargin(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
              <div>
                <label className="fl text-[11px] mb-1">Center Gutter ({gutterMargin} pt)</label>
                <input
                  type="range"
                  min={0}
                  max={60}
                  value={gutterMargin}
                  onChange={(e) => setGutterMargin(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
            </div>

            <label className="flex items-center justify-between gap-2 text-xs font-semibold p-2.5 rounded-xl border border-border bg-bg-secondary/40 cursor-pointer">
              <span>Add Center Fold & Spine Marks</span>
              <input
                type="checkbox"
                checked={showFoldMarks}
                onChange={(e) => setShowFoldMarks(e.target.checked)}
                className="accent-accent w-4 h-4"
              />
            </label>

            <div className="rounded-xl border border-border bg-bg-secondary/35 p-3 text-xs space-y-1">
              <div className="font-bold">Print Sheet Summary</div>
              <div className="text-text-secondary">
                {totalPages} source pages → {spreads.length / 2} physical duplex sheets ({spreads.length} PDF spreads).
                {Math.ceil(totalPages / 4) * 4 - totalPages > 0 &&
                  ` ${Math.ceil(totalPages / 4) * 4 - totalPages} blank filler page(s) added automatically.`}
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-600 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button type="button" onClick={() => void handleExport()} disabled={processing} className="btn bp w-full gap-2 py-2.5">
              {processing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {processing ? 'Building Booklet...' : 'Download Print Booklet PDF'}
            </button>
          </div>

          <div className="lg:col-span-7 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm order-1 lg:order-2">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={sheetIdx <= 0}
                  onClick={() => setSheetIdx((i) => Math.max(0, i - 1))}
                  className="p-1.5 rounded-lg border border-border bg-bg-secondary disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-bold px-2">
                  {activeSpread
                    ? `Sheet ${activeSpread.sheet} (${activeSpread.side}) • Spread ${sheetIdx + 1}/${spreads.length}`
                    : 'Preview'}
                </span>
                <button
                  type="button"
                  disabled={sheetIdx >= spreads.length - 1}
                  onClick={() => setSheetIdx((i) => Math.min(spreads.length - 1, i + 1))}
                  className="p-1.5 rounded-lg border border-border bg-bg-secondary disabled:opacity-40"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  setPdfBytes(null);
                }}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> New PDF
              </button>
            </div>

            {/* Spread Preview */}
            {activeSpread && (
              <div className="bg-bg-secondary/70 rounded-xl p-4 sm:p-6 flex items-center justify-center min-h-[380px]">
                <div className="w-full max-w-2xl aspect-[1.414/1] bg-white rounded-lg shadow-xl border border-border grid grid-cols-2 relative overflow-hidden p-3 gap-3">
                  {showFoldMarks && (
                    <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-px border-l border-dashed border-slate-400 pointer-events-none" />
                  )}
                  {[activeSpread.leftPage, activeSpread.rightPage].map((pNum, sIdx) => (
                    <div
                      key={sIdx}
                      className="border border-slate-200 rounded bg-slate-50 flex flex-col items-center justify-center overflow-hidden relative"
                    >
                      {pNum && thumbs[pNum] ? (
                        <img
                          src={thumbs[pNum].toDataURL()}
                          alt={`Page ${pNum}`}
                          className="max-w-full max-h-full object-contain"
                        />
                      ) : (
                        <span className="text-xs font-semibold text-slate-400">
                          {pNum ? `Page ${pNum}` : 'Blank Page'}
                        </span>
                      )}
                      <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[10px] font-bold">
                        {pNum ? `P.${pNum}` : 'Blank'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 2. PDF PRINT LAYOUT OPTIMIZER (N-Up 1, 2, 4, 6, 9 Pages per Sheet + Eco Mode)
 * ============================================================================ */
function PdfPrintLayoutOptimizer() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [thumbs, setThumbs] = useState<HTMLCanvasElement[]>([]);
  const [sheetIdx, setSheetIdx] = useState(0);

  const [nUp, setNUp] = useState<1 | 2 | 4 | 6 | 9>(4);
  const [paperId, setPaperId] = useState('a4');
  const [orientation, setOrientation] = useState<'auto' | 'portrait' | 'landscape'>('auto');
  const [sheetMargin, setSheetMargin] = useState(20);
  const [cellGap, setCellGap] = useState(10);
  const [drawBorders, setDrawBorders] = useState(true);
  const [ecoGrayscale, setEcoGrayscale] = useState(false);

  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingEnc, setPendingEnc] = useState<{ file: File; buf: ArrayBuffer } | null>(null);
  const [unlockErr, setUnlockErr] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const proxyRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);

  useEffect(() => {
    return () => {
      void proxyRef.current?.destroy();
    };
  }, []);

  const openReadyPdf = async (f: File, bytes: Uint8Array) => {
    setError(null);
    const proxy = await openPdfProxy(bytes);
    await proxyRef.current?.destroy();
    proxyRef.current = proxy;
    setFile(f);
    setPdfBytes(bytes);
    setTotalPages(proxy.numPages);
    setSheetIdx(0);

    const list: HTMLCanvasElement[] = [];
    const cap = Math.min(proxy.numPages, 36);
    for (let p = 1; p <= cap; p++) {
      const { canvas } = await renderProxyPageToCanvas(proxy, p, 0.75);
      list.push(canvas);
    }
    setThumbs(list);
  };

  const gridDims = useMemo(() => {
    if (nUp === 1) return { cols: 1, rows: 1, land: false };
    if (nUp === 2) return { cols: 2, rows: 1, land: true };
    if (nUp === 4) return { cols: 2, rows: 2, land: false };
    if (nUp === 6) return { cols: 3, rows: 2, land: true };
    return { cols: 3, rows: 3, land: false };
  }, [nUp]);

  const sheetCount = Math.max(1, Math.ceil(totalPages / nUp));
  const effectiveLand = orientation === 'auto' ? gridDims.land : orientation === 'landscape';

  const handleExport = async () => {
    if (!pdfBytes || !file) return;
    setProcessing(true);
    setError(null);
    try {
      const spec = PAPER_SIZES_PT.find((p) => p.id === paperId) || PAPER_SIZES_PT[0];
      const sheetW = effectiveLand ? Math.max(spec.widthPt, spec.heightPt) : Math.min(spec.widthPt, spec.heightPt);
      const sheetH = effectiveLand ? Math.min(spec.widthPt, spec.heightPt) : Math.max(spec.widthPt, spec.heightPt);

      const outDoc = await PDFDocument.create();
      const srcDoc = await PDFDocument.load(pdfBytes);
      const embeddedPages = ecoGrayscale ? [] : await outDoc.embedPages(srcDoc.getPages());

      const { cols, rows } = gridDims;
      const cellW = (sheetW - sheetMargin * 2 - cellGap * (cols - 1)) / cols;
      const cellH = (sheetH - sheetMargin * 2 - cellGap * (rows - 1)) / rows;

      for (let s = 0; s < sheetCount; s++) {
        const sheet = outDoc.addPage([sheetW, sheetH]);
        for (let slot = 0; slot < nUp; slot++) {
          const pageIndex = s * nUp + slot;
          if (pageIndex >= totalPages) break;

          const col = slot % cols;
          const row = Math.floor(slot / cols);
          const cellX = sheetMargin + col * (cellW + cellGap);
          // PDF y goes bottom-up
          const cellY = sheetH - sheetMargin - (row + 1) * cellH - row * cellGap;

          if (drawBorders) {
            sheet.drawRectangle({
              x: cellX,
              y: cellY,
              width: cellW,
              height: cellH,
              borderColor: rgb(0.75, 0.78, 0.82),
              borderWidth: 0.75,
            });
          }

          if (ecoGrayscale && proxyRef.current) {
            const { canvas } = await renderProxyPageToCanvas(proxyRef.current, pageIndex + 1, 1.8);
            const ctx = canvas.getContext('2d');
            if (ctx) {
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const d = imgData.data;
              for (let i = 0; i < d.length; i += 4) {
                // Grayscale + slight eco toner saver lift on dark areas
                let lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
                lum = Math.min(255, lum + (255 - lum) * 0.15);
                d[i] = lum;
                d[i + 1] = lum;
                d[i + 2] = lum;
              }
              ctx.putImageData(imgData, 0, 0);
            }
            const jpgBytes = await fetch(canvas.toDataURL('image/jpeg', 0.88)).then((r) => r.arrayBuffer());
            const img = await outDoc.embedJpg(jpgBytes);
            const scale = Math.min((cellW - 4) / img.width, (cellH - 4) / img.height);
            const dw = img.width * scale;
            const dh = img.height * scale;
            sheet.drawImage(img, {
              x: cellX + (cellW - dw) / 2,
              y: cellY + (cellH - dh) / 2,
              width: dw,
              height: dh,
            });
          } else {
            const emb = embeddedPages[pageIndex];
            const scale = Math.min((cellW - 4) / emb.width, (cellH - 4) / emb.height);
            const dw = emb.width * scale;
            const dh = emb.height * scale;
            sheet.drawPage(emb, {
              x: cellX + (cellW - dw) / 2,
              y: cellY + (cellH - dh) / 2,
              width: dw,
              height: dh,
            });
          }
        }
      }

      const outBytes = await outDoc.save();
      downloadBytesAsFile(outBytes, `${file.name.replace(/\.pdf$/i, '')}-${nUp}up-print.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to build print layout.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-4">
      <PdfUnlockModal
        open={Boolean(pendingEnc)}
        onClose={() => setPendingEnc(null)}
        error={unlockErr}
        unlocking={unlocking}
        onUnlock={async (pwd) => {
          if (!pendingEnc) return;
          setUnlocking(true);
          setUnlockErr(null);
          try {
            const { bytes } = await getDecryptedPdfBytes(pendingEnc.buf, pwd);
            setPendingEnc(null);
            await openReadyPdf(pendingEnc.file, bytes);
          } catch (err) {
            setUnlockErr(err instanceof Error ? err.message : 'Incorrect password.');
          } finally {
            setUnlocking(false);
          }
        }}
      />

      {!file ? (
        <PdfDropZone
          title="Select or Drop a PDF to Optimize Print Layout (N-Up)"
          subtitle="Combine 2, 4, 6, or 9 pages onto a single sheet with margins, borders, and eco ink-saver grayscale mode"
          onFileSelected={(f) =>
            void preparePdfBufferWithPrompt(
              f,
              (pf, pb) => setPendingEnc({ file: pf, buf: pb }),
              (rf, _rb, bytes) => void openReadyPdf(rf, bytes),
              setError
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm order-2 lg:order-1">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Printer className="w-4 h-4 text-accent" /> Print Sheet Setup
            </h3>

            <div>
              <label className="fl text-xs mb-1.5">Pages per Sheet (N-Up)</label>
              <div className="grid grid-cols-5 gap-1.5">
                {([1, 2, 4, 6, 9] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      setNUp(n);
                      setSheetIdx(0);
                    }}
                    className={`py-2 rounded-xl border text-xs font-bold ${
                      nUp === n ? 'border-accent bg-accent text-white' : 'border-border bg-bg-secondary/50'
                    }`}
                  >
                    {n}-Up
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="fl text-xs mb-1">Target Paper</label>
                <select value={paperId} onChange={(e) => setPaperId(e.target.value)} className="fi w-full text-xs">
                  {PAPER_SIZES_PT.filter((p) => ['a4', 'letter', 'legal', 'a3'].includes(p.id)).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="fl text-xs mb-1">Orientation</label>
                <select
                  value={orientation}
                  onChange={(e) => setOrientation(e.target.value as 'auto' | 'portrait' | 'landscape')}
                  className="fi w-full text-xs"
                >
                  <option value="auto">Auto Best Fit</option>
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="fl text-[11px] mb-1">Outer Margin ({sheetMargin}pt)</label>
                <input
                  type="range"
                  min={0}
                  max={50}
                  value={sheetMargin}
                  onChange={(e) => setSheetMargin(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
              <div>
                <label className="fl text-[11px] mb-1">Cell Gap ({cellGap}pt)</label>
                <input
                  type="range"
                  min={0}
                  max={36}
                  value={cellGap}
                  onChange={(e) => setCellGap(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="flex items-center justify-between text-xs font-semibold p-2.5 rounded-xl border border-border bg-bg-secondary/40 cursor-pointer">
                <span>Draw Thin Cell Borders</span>
                <input
                  type="checkbox"
                  checked={drawBorders}
                  onChange={(e) => setDrawBorders(e.target.checked)}
                  className="accent-accent w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between text-xs font-semibold p-2.5 rounded-xl border border-border bg-bg-secondary/40 cursor-pointer">
                <span>Eco Toner-Saver Grayscale Print</span>
                <input
                  type="checkbox"
                  checked={ecoGrayscale}
                  onChange={(e) => setEcoGrayscale(e.target.checked)}
                  className="accent-accent w-4 h-4"
                />
              </label>
            </div>

            <div className="rounded-xl border border-border bg-bg-secondary/35 p-3 text-xs text-text-secondary">
              {totalPages} pages arranged into <strong>{sheetCount}</strong> print sheet(s) ({Math.max(0, Math.round((1 - sheetCount / Math.max(1, totalPages)) * 100))}% paper saved).
            </div>

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-600 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button type="button" onClick={() => void handleExport()} disabled={processing} className="btn bp w-full gap-2 py-2.5">
              {processing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {processing ? 'Optimizing Print PDF...' : 'Download Print-Ready PDF'}
            </button>
          </div>

          <div className="lg:col-span-7 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm order-1 lg:order-2">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-border">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={sheetIdx <= 0}
                  onClick={() => setSheetIdx((i) => Math.max(0, i - 1))}
                  className="p-1.5 rounded-lg border border-border bg-bg-secondary disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-bold px-2">
                  Sheet {sheetIdx + 1} / {sheetCount}
                </span>
                <button
                  type="button"
                  disabled={sheetIdx >= sheetCount - 1}
                  onClick={() => setSheetIdx((i) => Math.min(sheetCount - 1, i + 1))}
                  className="p-1.5 rounded-lg border border-border bg-bg-secondary disabled:opacity-40"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  setPdfBytes(null);
                }}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> New PDF
              </button>
            </div>

            <div className="bg-bg-secondary/70 rounded-xl p-4 sm:p-6 flex items-center justify-center min-h-[420px]">
              <div
                style={{
                  aspectRatio: effectiveLand ? '1.414 / 1' : '1 / 1.414',
                  gridTemplateColumns: `repeat(${gridDims.cols}, minmax(0, 1fr))`,
                  gridTemplateRows: `repeat(${gridDims.rows}, minmax(0, 1fr))`,
                  gap: `${Math.max(2, Math.round(cellGap / 3))}px`,
                  padding: `${Math.max(4, Math.round(sheetMargin / 2))}px`,
                }}
                className={`w-full ${effectiveLand ? 'max-w-xl' : 'max-w-sm'} bg-white rounded-lg shadow-xl border border-border grid ${
                  ecoGrayscale ? 'grayscale opacity-90' : ''
                }`}
              >
                {Array.from({ length: nUp }, (_, slot) => {
                  const pageIndex = sheetIdx * nUp + slot;
                  const canvas = thumbs[pageIndex];
                  return (
                    <div
                      key={slot}
                      className={`flex items-center justify-center overflow-hidden bg-slate-50 relative ${
                        drawBorders ? 'border border-slate-300' : ''
                      }`}
                    >
                      {pageIndex < totalPages ? (
                        canvas ? (
                          <img src={canvas.toDataURL()} alt={`Page ${pageIndex + 1}`} className="max-w-full max-h-full object-contain" />
                        ) : (
                          <span className="text-[11px] font-bold text-slate-400">Page {pageIndex + 1}</span>
                        )
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 3. PDF PAGE SIZE CONVERTER (A4, Letter, Legal, A3, A5, Custom mm)
 * ============================================================================ */
function PdfPageSizeConverter() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageThumbUrl, setPageThumbUrl] = useState<string>('');
  const [origPts, setOrigPts] = useState<{ w: number; h: number }>({ w: 595, h: 842 });

  const [paperId, setPaperId] = useState('a4');
  const [customMmW, setCustomMmW] = useState(210);
  const [customMmH, setCustomMmH] = useState(297);
  const [orientation, setOrientation] = useState<'auto' | 'portrait' | 'landscape'>('auto');
  const [fitMode, setFitMode] = useState<'fit' | 'fill' | 'center'>('fit');
  const [marginPt, setMarginPt] = useState(0);
  const [pageRangeStr, setPageRangeStr] = useState('');

  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingEnc, setPendingEnc] = useState<{ file: File; buf: ArrayBuffer } | null>(null);
  const [unlockErr, setUnlockErr] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const proxyRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);

  useEffect(() => {
    return () => {
      void proxyRef.current?.destroy();
    };
  }, []);

  const openReadyPdf = async (f: File, bytes: Uint8Array) => {
    setError(null);
    const proxy = await openPdfProxy(bytes);
    await proxyRef.current?.destroy();
    proxyRef.current = proxy;
    setFile(f);
    setPdfBytes(bytes);
    setTotalPages(proxy.numPages);
    setCurrentPage(1);
  };

  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      const proxy = proxyRef.current;
      if (!proxy || currentPage < 1 || currentPage > totalPages) return;
      const { canvas, widthPt, heightPt } = await renderProxyPageToCanvas(proxy, currentPage, 1.1);
      if (cancelled) return;
      setPageThumbUrl(canvas.toDataURL());
      setOrigPts({ w: widthPt, h: heightPt });
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [currentPage, totalPages, file]);

  const targetDimsPt = useMemo(() => {
    let baseW = 595.28;
    let baseH = 841.89;
    if (paperId === 'custom') {
      baseW = (customMmW * 72) / 25.4;
      baseH = (customMmH * 72) / 25.4;
    } else {
      const found = PAPER_SIZES_PT.find((p) => p.id === paperId);
      if (found) {
        baseW = found.widthPt;
        baseH = found.heightPt;
      }
    }
    const isOrigLand = origPts.w > origPts.h;
    const wantLand = orientation === 'landscape' || (orientation === 'auto' && isOrigLand);
    return {
      w: wantLand ? Math.max(baseW, baseH) : Math.min(baseW, baseH),
      h: wantLand ? Math.min(baseW, baseH) : Math.max(baseW, baseH),
    };
  }, [paperId, customMmW, customMmH, orientation, origPts]);

  const handleExport = async () => {
    if (!pdfBytes || !file) return;
    setProcessing(true);
    setError(null);
    try {
      const srcDoc = await PDFDocument.load(pdfBytes);
      const outDoc = await PDFDocument.create();
      const srcPages = srcDoc.getPages();
      const selected = parsePageRange(pageRangeStr, srcPages.length);

      let baseW = 595.28;
      let baseH = 841.89;
      if (paperId === 'custom') {
        baseW = (customMmW * 72) / 25.4;
        baseH = (customMmH * 72) / 25.4;
      } else {
        const found = PAPER_SIZES_PT.find((p) => p.id === paperId);
        if (found) {
          baseW = found.widthPt;
          baseH = found.heightPt;
        }
      }

      for (let i = 0; i < srcPages.length; i++) {
        const pNum = i + 1;
        if (!selected.has(pNum)) {
          const [copied] = await outDoc.copyPages(srcDoc, [i]);
          outDoc.addPage(copied);
          continue;
        }

        const srcPage = srcPages[i];
        const { width: sw, height: sh } = srcPage.getSize();
        const wantLand = orientation === 'landscape' || (orientation === 'auto' && sw > sh);
        const tw = wantLand ? Math.max(baseW, baseH) : Math.min(baseW, baseH);
        const th = wantLand ? Math.min(baseW, baseH) : Math.max(baseW, baseH);

        const outPage = outDoc.addPage([tw, th]);
        const emb = await outDoc.embedPage(srcPage);
        const availW = Math.max(10, tw - marginPt * 2);
        const availH = Math.max(10, th - marginPt * 2);

        let scale = 1;
        if (fitMode === 'fit') scale = Math.min(availW / emb.width, availH / emb.height);
        else if (fitMode === 'fill') scale = Math.max(availW / emb.width, availH / emb.height);

        const dw = emb.width * scale;
        const dh = emb.height * scale;
        outPage.drawPage(emb, {
          x: (tw - dw) / 2,
          y: (th - dh) / 2,
          width: dw,
          height: dh,
        });
      }

      const outBytes = await outDoc.save();
      downloadBytesAsFile(outBytes, `${file.name.replace(/\.pdf$/i, '')}-${paperId}.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to convert page sizes.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-4">
      <PdfUnlockModal
        open={Boolean(pendingEnc)}
        onClose={() => setPendingEnc(null)}
        error={unlockErr}
        unlocking={unlocking}
        onUnlock={async (pwd) => {
          if (!pendingEnc) return;
          setUnlocking(true);
          setUnlockErr(null);
          try {
            const { bytes } = await getDecryptedPdfBytes(pendingEnc.buf, pwd);
            setPendingEnc(null);
            await openReadyPdf(pendingEnc.file, bytes);
          } catch (err) {
            setUnlockErr(err instanceof Error ? err.message : 'Incorrect password.');
          } finally {
            setUnlocking(false);
          }
        }}
      />

      {!file ? (
        <PdfDropZone
          title="Select or Drop a PDF to Convert Page Size"
          subtitle="Resize mixed PDF pages cleanly to A4, US Letter, Legal, A3, A5, or custom millimeter dimensions without losing vector clarity"
          onFileSelected={(f) =>
            void preparePdfBufferWithPrompt(
              f,
              (pf, pb) => setPendingEnc({ file: pf, buf: pb }),
              (rf, _rb, bytes) => void openReadyPdf(rf, bytes),
              setError
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm order-2 lg:order-1">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Maximize2 className="w-4 h-4 text-accent" /> Target Page Size
            </h3>

            <div>
              <label className="fl text-xs mb-1">Standard Paper Format</label>
              <select value={paperId} onChange={(e) => setPaperId(e.target.value)} className="fi w-full text-xs font-medium">
                {PAPER_SIZES_PT.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
                <option value="custom">Custom Size (mm)</option>
              </select>
            </div>

            {paperId === 'custom' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="fl text-xs mb-1">Width (mm)</label>
                  <input
                    type="number"
                    min={50}
                    max={1500}
                    value={customMmW}
                    onChange={(e) => setCustomMmW(Math.max(50, Number(e.target.value)))}
                    className="fi w-full text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="fl text-xs mb-1">Height (mm)</label>
                  <input
                    type="number"
                    min={50}
                    max={1500}
                    value={customMmH}
                    onChange={(e) => setCustomMmH(Math.max(50, Number(e.target.value)))}
                    className="fi w-full text-xs font-bold"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="fl text-xs mb-1">Orientation</label>
                <select
                  value={orientation}
                  onChange={(e) => setOrientation(e.target.value as 'auto' | 'portrait' | 'landscape')}
                  className="fi w-full text-xs"
                >
                  <option value="auto">Match Source Page</option>
                  <option value="portrait">Force Portrait</option>
                  <option value="landscape">Force Landscape</option>
                </select>
              </div>
              <div>
                <label className="fl text-xs mb-1">Scaling Mode</label>
                <select
                  value={fitMode}
                  onChange={(e) => setFitMode(e.target.value as 'fit' | 'fill' | 'center')}
                  className="fi w-full text-xs"
                >
                  <option value="fit">Fit Content Inside</option>
                  <option value="fill">Fill Page Edge-to-Edge</option>
                  <option value="center">Center Original (No Scale)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="fl text-[11px] mb-1">Margin ({marginPt}pt)</label>
                <input
                  type="range"
                  min={0}
                  max={72}
                  value={marginPt}
                  onChange={(e) => setMarginPt(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
              <div>
                <label className="fl text-[11px] mb-1">Apply to Pages</label>
                <input
                  type="text"
                  value={pageRangeStr}
                  onChange={(e) => setPageRangeStr(e.target.value)}
                  placeholder="All (or 1-3, 5)"
                  className="fi w-full text-xs"
                />
              </div>
            </div>

            <div className="rounded-xl border border-border bg-bg-secondary/35 p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-text-muted">Current Page Size:</span>
                <span className="font-bold">
                  {Math.round((origPts.w * 25.4) / 72)} × {Math.round((origPts.h * 25.4) / 72)} mm
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-muted">Converted Size:</span>
                <span className="font-bold text-accent">
                  {Math.round((targetDimsPt.w * 25.4) / 72)} × {Math.round((targetDimsPt.h * 25.4) / 72)} mm
                </span>
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-600 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button type="button" onClick={() => void handleExport()} disabled={processing} className="btn bp w-full gap-2 py-2.5">
              {processing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {processing ? 'Resizing PDF...' : 'Download Resized PDF'}
            </button>
          </div>

          <div className="lg:col-span-7 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm order-1 lg:order-2">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-border">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg border border-border bg-bg-secondary disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-bold px-2">
                  Page {currentPage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="p-1.5 rounded-lg border border-border bg-bg-secondary disabled:opacity-40"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  setPdfBytes(null);
                }}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> New PDF
              </button>
            </div>

            <div className="bg-bg-secondary/70 rounded-xl p-6 min-h-[420px] flex items-center justify-center">
              <div
                style={{
                  aspectRatio: `${targetDimsPt.w} / ${targetDimsPt.h}`,
                  padding: `${Math.round(marginPt / 4)}px`,
                }}
                className="w-full max-w-sm bg-white shadow-xl border border-border rounded flex items-center justify-center overflow-hidden"
              >
                {pageThumbUrl && (
                  <img
                    src={pageThumbUrl}
                    alt={`Page ${currentPage}`}
                    className={`w-full h-full ${fitMode === 'fill' ? 'object-cover' : fitMode === 'center' ? 'object-none' : 'object-contain'}`}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
