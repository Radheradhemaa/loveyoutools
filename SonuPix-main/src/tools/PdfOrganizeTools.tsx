import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  CheckCircle2,
  CopyPlus,
  Download,
  FileArchive,
  GripVertical,
  Image as ImageIcon,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Scissors,
  Trash2,
  Undo2,
} from 'lucide-react';
import { PDFDocument, degrees } from 'pdf-lib';
import JSZip from 'jszip';
import {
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

export default function PdfOrganizeTools({ toolId }: { toolId: string }) {
  switch (toolId) {
    case 'pdf-page-reorder-studio':
      return <PdfPageReorderStudio />;
    case 'pdf-blank-page-remover':
      return <PdfBlankPageRemover />;
    case 'pdf-to-long-image':
      return <PdfToLongImage />;
    default:
      return <PdfPageReorderStudio />;
  }
}

/* ============================================================================
 * 1. PDF PAGE REORDER STUDIO (Drag-and-Drop Visual Grid + Rotate/Duplicate/Delete)
 * ============================================================================ */
interface StudioPageItem {
  uid: string;
  origIndex: number; // 0-based
  origPageNum: number; // 1-based
  rotation: number; // 0, 90, 180, 270 added
  thumbUrl: string;
}

function PdfPageReorderStudio() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [items, setItems] = useState<StudioPageItem[]>([]);
  const [history, setHistory] = useState<StudioPageItem[][]>([]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [gridCols, setGridCols] = useState<3 | 4 | 5>(4);
  const [loadingThumbs, setLoadingThumbs] = useState(false);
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

  const pushState = (next: StudioPageItem[]) => {
    setHistory((h) => [...h.slice(-15), items]);
    setItems(next);
  };

  const openReadyPdf = async (f: File, bytes: Uint8Array) => {
    setError(null);
    setLoadingThumbs(true);
    try {
      const proxy = await openPdfProxy(bytes);
      await proxyRef.current?.destroy();
      proxyRef.current = proxy;
      setFile(f);
      setPdfBytes(bytes);
      setHistory([]);

      const built: StudioPageItem[] = [];
      for (let p = 1; p <= proxy.numPages; p++) {
        const { canvas } = await renderProxyPageToCanvas(proxy, p, 0.7);
        built.push({
          uid: `p_${p}_${Math.random().toString(36).slice(2, 7)}`,
          origIndex: p - 1,
          origPageNum: p,
          rotation: 0,
          thumbUrl: canvas.toDataURL('image/jpeg', 0.85),
        });
      }
      setItems(built);
    } finally {
      setLoadingThumbs(false);
    }
  };

  const moveItem = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return;
    const copy = [...items];
    const [moved] = copy.splice(from, 1);
    copy.splice(to, 0, moved);
    pushState(copy);
  };

  const handleExport = async () => {
    if (!pdfBytes || !file || items.length === 0) return;
    setProcessing(true);
    setError(null);
    try {
      const srcDoc = await PDFDocument.load(pdfBytes);
      const outDoc = await PDFDocument.create();
      for (const item of items) {
        const [copied] = await outDoc.copyPages(srcDoc, [item.origIndex]);
        if (item.rotation !== 0) {
          const curRot = copied.getRotation().angle;
          copied.setRotation(degrees((curRot + item.rotation) % 360));
        }
        outDoc.addPage(copied);
      }
      const outBytes = await outDoc.save();
      downloadBytesAsFile(outBytes, `${file.name.replace(/\.pdf$/i, '')}-reordered.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save reordered PDF.');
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
          title="Select or Drop a PDF to Reorder, Rotate & Organize Pages"
          subtitle="Drag and drop page thumbnails, rotate 90°, duplicate, delete, reverse order, or split odd/even pages cleanly"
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
        <div className="space-y-4">
          {/* Toolbar */}
          <div className="bg-surface border border-border rounded-2xl p-3.5 sm:p-4 shadow-sm flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={history.length === 0}
                onClick={() => {
                  const prev = history[history.length - 1];
                  if (prev) {
                    setItems(prev);
                    setHistory((h) => h.slice(0, -1));
                  }
                }}
                className="btn bs px-3 py-1.5 text-xs gap-1.5 disabled:opacity-40"
              >
                <Undo2 className="w-3.5 h-3.5" /> Undo
              </button>
              <button
                type="button"
                onClick={() => pushState([...items].reverse())}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                <ArrowUpDown className="w-3.5 h-3.5" /> Reverse All
              </button>
              <button
                type="button"
                onClick={() => {
                  const odds = items.filter((_, i) => i % 2 === 0);
                  const evens = items.filter((_, i) => i % 2 === 1);
                  pushState([...odds, ...evens]);
                }}
                className="btn bs px-3 py-1.5 text-xs"
              >
                Odd → Even
              </button>
              <div className="inline-flex bg-bg-secondary border border-border rounded-lg p-0.5 text-[11px] font-bold">
                {([3, 4, 5] as const).map((cols) => (
                  <button
                    key={cols}
                    type="button"
                    onClick={() => setGridCols(cols)}
                    className={`px-2 py-1 rounded ${gridCols === cols ? 'bg-surface text-accent' : 'text-text-muted'}`}
                  >
                    {cols} Cols
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  setPdfBytes(null);
                  setItems([]);
                }}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> New PDF
              </button>
              <button
                type="button"
                disabled={processing || items.length === 0}
                onClick={() => void handleExport()}
                className="btn bp px-4 py-2 text-xs gap-1.5"
              >
                {processing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                Save {items.length}-Page PDF
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loadingThumbs ? (
            <div className="bg-surface border border-border rounded-2xl p-12 text-center text-xs font-semibold text-text-secondary flex flex-col items-center gap-2">
              <RefreshCw className="w-6 h-6 animate-spin text-accent" />
              Rendering page thumbnails...
            </div>
          ) : (
            <div
              className={`grid gap-3.5 ${
                gridCols === 3
                  ? 'grid-cols-2 sm:grid-cols-3'
                  : gridCols === 5
                    ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
                    : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'
              }`}
            >
              {items.map((item, idx) => (
                <div
                  key={item.uid}
                  draggable
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOverIdx(idx);
                  }}
                  onDragLeave={() => setOverIdx(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIdx !== null && dragIdx !== idx) moveItem(dragIdx, idx);
                    setDragIdx(null);
                    setOverIdx(null);
                  }}
                  onDragEnd={() => {
                    setDragIdx(null);
                    setOverIdx(null);
                  }}
                  className={`bg-surface border rounded-2xl p-2.5 shadow-sm transition-all flex flex-col gap-2 cursor-grab active:cursor-grabbing ${
                    overIdx === idx ? 'border-accent ring-2 ring-accent/30 scale-[1.02]' : 'border-border'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-bold">
                    <span className="flex items-center gap-1 text-text-secondary">
                      <GripVertical className="w-3.5 h-3.5 text-text-muted" /> #{idx + 1}
                    </span>
                    <span className="text-[10px] text-text-muted">Orig P.{item.origPageNum}</span>
                  </div>

                  <div className="bg-bg-secondary/60 rounded-xl aspect-[3/4] flex items-center justify-center overflow-hidden p-1.5">
                    <img
                      src={item.thumbUrl}
                      alt={`Page ${item.origPageNum}`}
                      style={{ transform: `rotate(${item.rotation}deg)` }}
                      className="max-w-full max-h-full object-contain transition-transform duration-200 rounded shadow-xs bg-white"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-1 pt-1 border-t border-border">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveItem(idx, idx - 1)}
                      title="Move Left"
                      className="p-1.5 rounded-lg hover:bg-bg-secondary disabled:opacity-30"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        pushState(
                          items.map((it, i) => (i === idx ? { ...it, rotation: (it.rotation + 270) % 360 } : it))
                        )
                      }
                      title="Rotate Left 90°"
                      className="p-1.5 rounded-lg hover:bg-bg-secondary"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        pushState(
                          items.map((it, i) => (i === idx ? { ...it, rotation: (it.rotation + 90) % 360 } : it))
                        )
                      }
                      title="Rotate Right 90°"
                      className="p-1.5 rounded-lg hover:bg-bg-secondary"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const clone: StudioPageItem = {
                          ...item,
                          uid: `dup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                        };
                        const copy = [...items];
                        copy.splice(idx + 1, 0, clone);
                        pushState(copy);
                      }}
                      title="Duplicate Page"
                      className="p-1.5 rounded-lg hover:bg-bg-secondary"
                    >
                      <CopyPlus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={items.length <= 1}
                      onClick={() => pushState(items.filter((_, i) => i !== idx))}
                      title="Delete Page"
                      className="p-1.5 rounded-lg hover:bg-red-500/10 text-red-500 disabled:opacity-30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === items.length - 1}
                      onClick={() => moveItem(idx, idx + 1)}
                      title="Move Right"
                      className="p-1.5 rounded-lg hover:bg-bg-secondary disabled:opacity-30"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 2. PDF BLANK PAGE REMOVER (Pixel Ink + Text Heuristic Detector)
 * ============================================================================ */
interface BlankScanPage {
  pageNum: number;
  thumbUrl: string;
  inkPct: number; // % non-white pixels inside content region
  textChars: number;
  markedForRemoval: boolean;
}

function PdfBlankPageRemover() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [scanned, setScanned] = useState<BlankScanPage[]>([]);
  const [inkThresholdPct, setInkThresholdPct] = useState(0.4); // pages with <= 0.4% ink flagged blank
  const [ignoreMargins, setIgnoreMargins] = useState(true);
  const [scanning, setScanning] = useState(false);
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

  const runScan = async (proxy: pdfjsLib.PDFDocumentProxy, cropMargins: boolean, thresh: number) => {
    setScanning(true);
    try {
      const results: BlankScanPage[] = [];
      for (let p = 1; p <= proxy.numPages; p++) {
        const page = await proxy.getPage(p);
        const textContent = await page.getTextContent();
        const textChars = textContent.items
          .map((it) => ('str' in it ? it.str.trim() : ''))
          .join('').length;

        const { canvas } = await renderProxyPageToCanvas(proxy, p, 0.6);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        let inkPct = 0;
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          const x0 = cropMargins ? Math.round(w * 0.08) : 0;
          const x1 = cropMargins ? Math.round(w * 0.92) : w;
          const y0 = cropMargins ? Math.round(h * 0.08) : 0;
          const y1 = cropMargins ? Math.round(h * 0.92) : h;
          const img = ctx.getImageData(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0)).data;
          let dark = 0;
          const totalPx = img.length / 4;
          for (let i = 0; i < img.length; i += 4) {
            if (img[i] < 242 || img[i + 1] < 242 || img[i + 2] < 242) {
              dark++;
            }
          }
          inkPct = totalPx > 0 ? (dark / totalPx) * 100 : 0;
        }

        const isBlank = inkPct <= thresh;
        results.push({
          pageNum: p,
          thumbUrl: canvas.toDataURL('image/jpeg', 0.8),
          inkPct,
          textChars,
          markedForRemoval: isBlank,
        });
      }
      setScanned(results);
    } finally {
      setScanning(false);
    }
  };

  const openReadyPdf = async (f: File, bytes: Uint8Array) => {
    setError(null);
    const proxy = await openPdfProxy(bytes);
    await proxyRef.current?.destroy();
    proxyRef.current = proxy;
    setFile(f);
    setPdfBytes(bytes);
    await runScan(proxy, ignoreMargins, inkThresholdPct);
  };

  const blankCount = scanned.filter((s) => s.markedForRemoval).length;
  const keepCount = scanned.length - blankCount;

  const handleExport = async () => {
    if (!pdfBytes || !file || keepCount === 0) return;
    setProcessing(true);
    setError(null);
    try {
      const srcDoc = await PDFDocument.load(pdfBytes);
      const outDoc = await PDFDocument.create();
      const keepIndices = scanned.filter((s) => !s.markedForRemoval).map((s) => s.pageNum - 1);
      const copied = await outDoc.copyPages(srcDoc, keepIndices);
      copied.forEach((p) => outDoc.addPage(p));
      const outBytes = await outDoc.save();
      downloadBytesAsFile(outBytes, `${file.name.replace(/\.pdf$/i, '')}-no-blanks.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove blank pages.');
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
          title="Select or Drop a PDF to Detect & Remove Blank Pages"
          subtitle="Scans pixel ink coverage and text layers across every page, auto-flags empty/scanner-blank sheets, and lets you confirm before saving"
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
        <div className="space-y-4">
          <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <label className="fl text-[11px] mb-1">
                  Ink Threshold: ≤ {inkThresholdPct.toFixed(2)}% marked blank
                </label>
                <input
                  type="range"
                  min={0.05}
                  max={2.5}
                  step={0.05}
                  value={inkThresholdPct}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    setInkThresholdPct(val);
                    setScanned((prev) => prev.map((p) => ({ ...p, markedForRemoval: p.inkPct <= val })));
                  }}
                  className="w-44 accent-accent"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={ignoreMargins}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIgnoreMargins(checked);
                    if (proxyRef.current) void runScan(proxyRef.current, checked, inkThresholdPct);
                  }}
                  className="accent-accent w-4 h-4"
                />
                <span>Ignore Edge Headers/Page #s</span>
              </label>

              <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-bg-secondary border border-border">
                Removing {blankCount} • Keeping {keepCount}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  setPdfBytes(null);
                  setScanned([]);
                }}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> New PDF
              </button>
              <button
                type="button"
                disabled={processing || keepCount === 0}
                onClick={() => void handleExport()}
                className="btn bp px-4 py-2 text-xs gap-1.5"
              >
                {processing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Scissors className="w-3.5 h-3.5" />}
                Export Cleaned PDF ({keepCount}p)
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {scanning ? (
            <div className="bg-surface border border-border rounded-2xl p-12 text-center text-xs font-semibold text-text-secondary flex flex-col items-center gap-2">
              <RefreshCw className="w-6 h-6 animate-spin text-accent" />
              Analyzing pages for ink coverage...
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
              {scanned.map((p) => (
                <button
                  key={p.pageNum}
                  type="button"
                  onClick={() =>
                    setScanned((prev) =>
                      prev.map((it) =>
                        it.pageNum === p.pageNum ? { ...it, markedForRemoval: !it.markedForRemoval } : it
                      )
                    )
                  }
                  className={`text-left bg-surface border rounded-2xl p-2.5 transition-all flex flex-col gap-2 ${
                    p.markedForRemoval
                      ? 'border-red-500 bg-red-500/5 opacity-80'
                      : 'border-emerald-500/40 hover:border-accent'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-bold">
                    <span>Page {p.pageNum}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        p.markedForRemoval ? 'bg-red-500 text-white' : 'bg-emerald-500/15 text-emerald-600'
                      }`}
                    >
                      {p.markedForRemoval ? 'Blank (Drop)' : 'Keep'}
                    </span>
                  </div>
                  <div className="bg-bg-secondary/60 rounded-xl aspect-[3/4] flex items-center justify-center overflow-hidden p-1 relative">
                    <img src={p.thumbUrl} alt={`Page ${p.pageNum}`} className="max-w-full max-h-full object-contain bg-white rounded" />
                  </div>
                  <div className="text-[10px] text-text-muted flex justify-between">
                    <span>Ink: {p.inkPct.toFixed(2)}%</span>
                    <span>{p.textChars} chars</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 3. PDF TO LONG IMAGE (Vertical / Horizontal Stitch + ZIP Chunk Safe)
 * ============================================================================ */
function PdfToLongImage() {
  const [file, setFile] = useState<File | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [direction, setDirection] = useState<'vertical' | 'horizontal'>('vertical');
  const [targetWidth, setTargetWidth] = useState(1100);
  const [gapPx, setGapPx] = useState(16);
  const [bgColor, setBgColor] = useState('#e2e8f0');
  const [dividerLine, setDividerLine] = useState(true);
  const [format, setFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [pageRangeStr, setPageRangeStr] = useState('');

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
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

  const buildPreviewStrip = async (proxy: pdfjsLib.PDFDocumentProxy) => {
    const cap = Math.min(proxy.numPages, 6);
    const canvases: HTMLCanvasElement[] = [];
    for (let p = 1; p <= cap; p++) {
      const { canvas } = await renderProxyPageToCanvas(proxy, p, 0.75);
      canvases.push(canvas);
    }
    const maxW = Math.max(...canvases.map((c) => c.width));
    const totalH = canvases.reduce((s, c) => s + c.height, 0) + gapPx * Math.max(0, canvases.length - 1);
    const out = document.createElement('canvas');
    out.width = maxW;
    out.height = totalH;
    const ctx = out.getContext('2d');
    if (ctx) {
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, out.width, out.height);
      let y = 0;
      canvases.forEach((c) => {
        ctx.drawImage(c, (maxW - c.width) / 2, y);
        y += c.height + gapPx;
      });
    }
    setPreviewUrl(out.toDataURL('image/jpeg', 0.85));
  };

  const openReadyPdf = async (f: File, bytes: Uint8Array) => {
    setError(null);
    const proxy = await openPdfProxy(bytes);
    await proxyRef.current?.destroy();
    proxyRef.current = proxy;
    setFile(f);
    setTotalPages(proxy.numPages);
    await buildPreviewStrip(proxy);
  };

  const selectedCount = useMemo(() => {
    if (totalPages === 0) return 0;
    return parsePageRange(pageRangeStr, totalPages).size;
  }, [pageRangeStr, totalPages]);

  const handleExport = async () => {
    const proxy = proxyRef.current;
    if (!proxy || !file) return;
    setGenerating(true);
    setError(null);
    try {
      const selected = Array.from(parsePageRange(pageRangeStr, proxy.numPages)).sort((a, b) => a - b);
      if (selected.length === 0) {
        setError('No valid pages matched the page range.');
        return;
      }

      const rendered: HTMLCanvasElement[] = [];
      for (let i = 0; i < selected.length; i++) {
        setProgressMsg(`Rendering page ${i + 1} of ${selected.length}...`);
        const page = await proxy.getPage(selected[i]);
        const baseVp = page.getViewport({ scale: 1 });
        const scale = targetWidth / Math.max(100, baseVp.width);
        const vp = page.getViewport({ scale });
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(vp.width));
        c.height = Math.max(1, Math.round(vp.height));
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, c.width, c.height);
          await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
        }
        rendered.push(c);
      }

      const mime = format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
      const ext = format === 'jpeg' ? 'jpg' : format;

      // Chunk cleanly if vertical/horizontal strip exceeds browser 14,500px safe canvas cap
      const MAX_DIM = 14500;
      const chunks: HTMLCanvasElement[][] = [];
      let curChunk: HTMLCanvasElement[] = [];
      let curSpan = 0;

      for (const c of rendered) {
        const dim = direction === 'vertical' ? c.height : c.width;
        if (curChunk.length > 0 && curSpan + dim + gapPx > MAX_DIM) {
          chunks.push(curChunk);
          curChunk = [c];
          curSpan = dim;
        } else {
          curSpan += (curChunk.length > 0 ? gapPx : 0) + dim;
          curChunk.push(c);
        }
      }
      if (curChunk.length > 0) chunks.push(curChunk);

      const stitchChunk = (list: HTMLCanvasElement[]) => {
        const out = document.createElement('canvas');
        if (direction === 'vertical') {
          out.width = Math.max(...list.map((c) => c.width));
          out.height = list.reduce((s, c) => s + c.height, 0) + gapPx * Math.max(0, list.length - 1);
        } else {
          out.height = Math.max(...list.map((c) => c.height));
          out.width = list.reduce((s, c) => s + c.width, 0) + gapPx * Math.max(0, list.length - 1);
        }
        const ctx = out.getContext('2d');
        if (!ctx) return out;
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, out.width, out.height);

        let cursor = 0;
        list.forEach((c, idx) => {
          if (direction === 'vertical') {
            ctx.drawImage(c, (out.width - c.width) / 2, cursor);
            if (dividerLine && idx < list.length - 1 && gapPx === 0) {
              ctx.fillStyle = '#cbd5e1';
              ctx.fillRect(0, cursor + c.height - 1, out.width, 2);
            }
            cursor += c.height + gapPx;
          } else {
            ctx.drawImage(c, cursor, (out.height - c.height) / 2);
            cursor += c.width + gapPx;
          }
        });
        return out;
      };

      if (chunks.length === 1) {
        setProgressMsg('Encoding long image...');
        const stitched = stitchChunk(chunks[0]);
        const blob: Blob | null = await new Promise((res) => stitched.toBlob(res, mime, 0.94));
        if (blob) downloadBytesAsFile(blob, `${file.name.replace(/\.pdf$/i, '')}-long.${ext}`, mime);
      } else {
        setProgressMsg(`Bundling ${chunks.length} long-image parts into ZIP...`);
        const zip = new JSZip();
        for (let ci = 0; ci < chunks.length; ci++) {
          const stitched = stitchChunk(chunks[ci]);
          const blob: Blob | null = await new Promise((res) => stitched.toBlob(res, mime, 0.92));
          if (blob) zip.file(`part-${ci + 1}.${ext}`, blob);
        }
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        downloadBytesAsFile(zipBlob, `${file.name.replace(/\.pdf$/i, '')}-long-images.zip`, 'application/zip');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to stitch PDF pages.');
    } finally {
      setGenerating(false);
      setProgressMsg('');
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
          title="Select or Drop a PDF to Combine into a Long Image"
          subtitle="Stitch PDF pages seamlessly vertically or horizontally into PNG, JPG, or WebP with custom width, gap spacing, and page range"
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
              <ImageIcon className="w-4 h-4 text-accent" /> Long Image Settings
            </h3>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDirection('vertical')}
                className={`py-2 rounded-xl border text-xs font-bold ${
                  direction === 'vertical' ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary/40'
                }`}
              >
                Vertical Scroll Strip
              </button>
              <button
                type="button"
                onClick={() => setDirection('horizontal')}
                className={`py-2 rounded-xl border text-xs font-bold ${
                  direction === 'horizontal' ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary/40'
                }`}
              >
                Horizontal Strip
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="fl text-xs mb-1">Page Width (px)</label>
                <select
                  value={targetWidth}
                  onChange={(e) => setTargetWidth(Number(e.target.value))}
                  className="fi w-full text-xs"
                >
                  <option value={800}>800 px (Compact Mobile)</option>
                  <option value={1100}>1100 px (Standard Crisp)</option>
                  <option value={1500}>1500 px (High Resolution)</option>
                  <option value={2000}>2000 px (Ultra HD)</option>
                </select>
              </div>
              <div>
                <label className="fl text-xs mb-1">Output Format</label>
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value as 'png' | 'jpeg' | 'webp')}
                  className="fi w-full text-xs"
                >
                  <option value="png">PNG (Lossless Sharp)</option>
                  <option value="jpeg">JPG (Compact Share)</option>
                  <option value="webp">WebP (Modern Web)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="fl text-[11px] mb-1">Gap Spacing ({gapPx}px)</label>
                <input
                  type="range"
                  min={0}
                  max={48}
                  value={gapPx}
                  onChange={(e) => setGapPx(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
              <div>
                <label className="fl text-[11px] mb-1">Page Range ({selectedCount}/{totalPages})</label>
                <input
                  type="text"
                  value={pageRangeStr}
                  onChange={(e) => setPageRangeStr(e.target.value)}
                  placeholder="All (or 1-5)"
                  className="fi w-full text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={dividerLine}
                  onChange={(e) => setDividerLine(e.target.checked)}
                  className="accent-accent w-4 h-4"
                />
                <span>Page Divider Line (when Gap=0)</span>
              </label>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold">Gap Color</span>
                <input
                  type="color"
                  value={bgColor}
                  onChange={(e) => setBgColor(e.target.value)}
                  className="w-7 h-7 rounded border border-border cursor-pointer p-0"
                />
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-600 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              disabled={generating}
              onClick={() => void handleExport()}
              className="btn bp w-full gap-2 py-2.5"
            >
              {generating ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : totalPages > 12 ? (
                <FileArchive className="w-4 h-4" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {generating ? progressMsg || 'Stitching...' : `Download Long ${format.toUpperCase()}`}
            </button>
          </div>

          <div className="lg:col-span-7 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm order-1 lg:order-2">
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <span className="text-xs font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Strip Preview ({Math.min(totalPages, 6)} of {totalPages} pages shown)
              </span>
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  setPreviewUrl(null);
                }}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> New PDF
              </button>
            </div>

            <div className="overflow-y-auto bg-bg-secondary/70 rounded-lg p-2 max-h-[calc(100dvh-10rem)] flex justify-center">
              {previewUrl && (
                <img src={previewUrl} alt="Stitched PDF preview" className="max-w-sm w-full h-auto rounded shadow-md" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
