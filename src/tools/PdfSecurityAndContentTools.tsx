import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Edit3,
  EyeOff,
  Indent,
  ListPlus,
  Outdent,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { PDFDocument, PDFHexString, PDFName, PDFNumber, StandardFonts, rgb } from 'pdf-lib';
import {
  PdfDropZone,
  PdfUnlockModal,
  downloadBytesAsFile,
  openPdfProxy,
  preparePdfBufferWithPrompt,
  renderProxyPageToCanvas,
  sanitizeWinAnsi,
  pdfjsLib,
} from './pdfShared';
import { getDecryptedPdfBytes } from '../utils/pdfDecryption';

export default function PdfSecurityAndContentTools({ toolId }: { toolId: string }) {
  switch (toolId) {
    case 'pdf-redaction-tool':
      return <PdfRedactionTool />;
    case 'pdf-bookmark-generator':
      return <PdfBookmarkGenerator />;
    case 'pdf-to-editable-html':
      return <PdfToEditableHtml />;
    default:
      return <PdfRedactionTool />;
  }
}

/* ============================================================================
 * 1. PDF REDACTION TOOL (True Destructive Rasterized Redaction + Auto-Find)
 * ============================================================================ */
interface RedactionBox {
  id: string;
  pageNum: number;
  // Normalized 0..1 coordinates from top-left
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
}

function PdfRedactionTool() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [boxes, setBoxes] = useState<RedactionBox[]>([]);
  const [boxColor, setBoxColor] = useState('#000000');
  const [stampLabel, setStampLabel] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [stripMeta, setStripMeta] = useState(true);
  const [scanningText, setScanningText] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [pendingEnc, setPendingEnc] = useState<{ file: File; buf: ArrayBuffer } | null>(null);
  const [unlockErr, setUnlockErr] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const proxyRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const draftRectRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);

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
    setBoxes([]);
  };

  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      const proxy = proxyRef.current;
      if (!proxy || currentPage < 1 || currentPage > totalPages) return;
      const { canvas } = await renderProxyPageToCanvas(proxy, currentPage, 1.5);
      if (cancelled) return;
      baseCanvasRef.current = canvas;
      drawCanvas();
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [currentPage, totalPages, file]);

  const drawCanvas = () => {
    const base = baseCanvasRef.current;
    const out = previewCanvasRef.current;
    if (!base || !out) return;
    if (out.width !== base.width || out.height !== base.height) {
      out.width = base.width;
      out.height = base.height;
    }
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, out.width, out.height);
    ctx.drawImage(base, 0, 0);

    const pageBoxes = boxes.filter((b) => b.pageNum === currentPage);
    for (const b of pageBoxes) {
      const rx = b.x * out.width;
      const ry = b.y * out.height;
      const rw = b.w * out.width;
      const rh = b.h * out.height;
      ctx.save();
      ctx.fillStyle = boxColor;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.strokeRect(rx, ry, rw, rh);
      if (stampLabel.trim()) {
        ctx.fillStyle = boxColor === '#ffffff' ? '#000000' : '#ffffff';
        const fs = Math.max(9, Math.min(18, rh * 0.55));
        ctx.font = `700 ${fs}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(stampLabel.trim(), rx + rw / 2, ry + rh / 2, Math.max(10, rw - 6));
      }
      ctx.restore();
    }

    if (draftRectRef.current) {
      const r = draftRectRef.current;
      ctx.save();
      ctx.fillStyle = 'rgba(220, 38, 38, 0.35)';
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 2;
      ctx.fillRect(r.x * out.width, r.y * out.height, r.w * out.width, r.h * out.height);
      ctx.strokeRect(r.x * out.width, r.y * out.height, r.w * out.width, r.h * out.height);
      ctx.restore();
    }
  };

  useEffect(() => {
    drawCanvas();
  });

  const getNormPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNormPt(e);
    dragStartRef.current = pt;
    draftRectRef.current = { x: pt.x, y: pt.y, w: 0, h: 0 };
    drawCanvas();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragStartRef.current) return;
    const pt = getNormPt(e);
    const s = dragStartRef.current;
    draftRectRef.current = {
      x: Math.min(s.x, pt.x),
      y: Math.min(s.y, pt.y),
      w: Math.abs(pt.x - s.x),
      h: Math.abs(pt.y - s.y),
    };
    drawCanvas();
  };

  const handlePointerUp = () => {
    const dr = draftRectRef.current;
    if (dr && dr.w > 0.01 && dr.h > 0.008) {
      setBoxes((prev) => [
        ...prev,
        {
          id: `red_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          pageNum: currentPage,
          x: dr.x,
          y: dr.y,
          w: dr.w,
          h: dr.h,
        },
      ]);
    }
    dragStartRef.current = null;
    draftRectRef.current = null;
    drawCanvas();
  };

  const autoFindAndRedact = async (kind: 'custom' | 'email' | 'phone' | 'digits') => {
    const proxy = proxyRef.current;
    if (!proxy) return;
    if (kind === 'custom' && !searchTerm.trim()) return;

    setScanningText(true);
    setError(null);
    try {
      const added: RedactionBox[] = [];
      const regex =
        kind === 'email'
          ? /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/
          : kind === 'phone'
            ? /(?:\+?\d{1,3}[\s-]?)?\(?\d{3,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4}/
            : kind === 'digits'
              ? /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}(?:[\s-]?\d{4})?\b|\b[A-Z]{5}\d{4}[A-Z]\b/
              : new RegExp(searchTerm.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

      for (let p = 1; p <= proxy.numPages; p++) {
        const page = await proxy.getPage(p);
        const vp = page.getViewport({ scale: 1 });
        const tc = await page.getTextContent();
        for (const item of tc.items) {
          if (!('str' in item) || !item.str.trim()) continue;
          if (regex.test(item.str)) {
            const tx = item.transform;
            const xPt = tx[4];
            const yBaselinePt = tx[5];
            const hPt = Math.max(10, Math.abs(tx[3]) || item.height || 12);
            const wPt = Math.max(18, item.width || item.str.length * hPt * 0.55);

            // Convert PDF bottom-up coordinates to normalized top-down
            const topY = vp.height - (yBaselinePt + hPt * 0.95);
            added.push({
              id: `auto_${p}_${Math.random().toString(36).slice(2, 7)}`,
              pageNum: p,
              x: Math.max(0, (xPt - 2) / vp.width),
              y: Math.max(0, topY / vp.height),
              w: Math.min(1, (wPt + 4) / vp.width),
              h: Math.min(1, (hPt * 1.25) / vp.height),
              label: item.str.slice(0, 24),
            });
          }
        }
      }

      if (added.length === 0) {
        setError('No matching text found in PDF text layer (note: scanned images require drawing boxes manually).');
      } else {
        setBoxes((prev) => [...prev, ...added]);
      }
    } finally {
      setScanningText(false);
    }
  };

  const handlePermanentExport = async () => {
    if (!pdfBytes || !file || !proxyRef.current || boxes.length === 0) return;
    setProcessing(true);
    setError(null);
    try {
      const srcDoc = await PDFDocument.load(pdfBytes);
      const outDoc = await PDFDocument.create();
      const proxy = proxyRef.current;

      if (!stripMeta) {
        const t = srcDoc.getTitle();
        const a = srcDoc.getAuthor();
        if (t) outDoc.setTitle(t);
        if (a) outDoc.setAuthor(a);
      }

      for (let i = 0; i < proxy.numPages; i++) {
        const pNum = i + 1;
        const pageBoxes = boxes.filter((b) => b.pageNum === pNum);
        if (pageBoxes.length === 0) {
          const [copied] = await outDoc.copyPages(srcDoc, [i]);
          outDoc.addPage(copied);
          continue;
        }

        // True destructive redaction: rasterize redacted page cleanly so underlying text/vectors are permanently destroyed
        setStatusMsg(`Permanently flattening redacted page ${pNum}...`);
        const { canvas, widthPt, heightPt } = await renderProxyPageToCanvas(proxy, pNum, 2.5);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          for (const b of pageBoxes) {
            const rx = b.x * canvas.width;
            const ry = b.y * canvas.height;
            const rw = b.w * canvas.width;
            const rh = b.h * canvas.height;
            ctx.fillStyle = boxColor;
            ctx.fillRect(rx, ry, rw, rh);
            if (stampLabel.trim()) {
              ctx.fillStyle = boxColor === '#ffffff' ? '#000000' : '#ffffff';
              const fs = Math.max(12, Math.min(28, rh * 0.55));
              ctx.font = `700 ${fs}px sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(stampLabel.trim(), rx + rw / 2, ry + rh / 2, Math.max(10, rw - 8));
            }
          }
        }

        const pngBytes = await fetch(canvas.toDataURL('image/png')).then((r) => r.arrayBuffer());
        const embImg = await outDoc.embedPng(pngBytes);
        const outPage = outDoc.addPage([widthPt, heightPt]);
        outPage.drawImage(embImg, { x: 0, y: 0, width: widthPt, height: heightPt });
      }

      const outBytes = await outDoc.save();
      downloadBytesAsFile(outBytes, `${file.name.replace(/\.pdf$/i, '')}-redacted.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to permanently redact PDF.');
    } finally {
      setProcessing(false);
      setStatusMsg('');
    }
  };

  const pageBoxCount = boxes.filter((b) => b.pageNum === currentPage).length;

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
          title="Select or Drop a PDF to Permanently Redact Sensitive Info"
          subtitle="Draw black/white redaction boxes or auto-detect emails, phone numbers, IDs, and keywords — permanently flattened so hidden text cannot be copied"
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
              <EyeOff className="w-4 h-4 text-accent" /> Permanent Redaction Controls
            </h3>

            <div className="rounded-xl border border-border bg-bg-secondary/35 p-3 space-y-2.5">
              <div className="text-xs font-bold flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 text-accent" /> Auto-Find & Redact Across All Pages
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Type name, account #, or keyword..."
                  className="fi flex-1 text-xs"
                />
                <button
                  type="button"
                  disabled={scanningText || !searchTerm.trim()}
                  onClick={() => void autoFindAndRedact('custom')}
                  className="btn bp px-3 py-1.5 text-xs shrink-0"
                >
                  Redact Match
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => void autoFindAndRedact('email')} className="btn bs px-2.5 py-1 text-[11px]">
                  + All Emails
                </button>
                <button type="button" onClick={() => void autoFindAndRedact('phone')} className="btn bs px-2.5 py-1 text-[11px]">
                  + Phone #s
                </button>
                <button type="button" onClick={() => void autoFindAndRedact('digits')} className="btn bs px-2.5 py-1 text-[11px]">
                  + Card / ID #s
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="fl text-xs mb-1">Redaction Fill Color</label>
                <div className="flex items-center gap-2">
                  {[
                    { c: '#000000', label: 'Black' },
                    { c: '#ffffff', label: 'White' },
                    { c: '#1e293b', label: 'Slate' },
                  ].map((opt) => (
                    <button
                      key={opt.c}
                      type="button"
                      onClick={() => setBoxColor(opt.c)}
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold ${
                        boxColor === opt.c ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="fl text-xs mb-1">Optional Stamp Text</label>
                <input
                  type="text"
                  value={stampLabel}
                  onChange={(e) => setStampLabel(e.target.value)}
                  placeholder="e.g. REDACTED"
                  className="fi w-full text-xs"
                />
              </div>
            </div>

            <label className="flex items-center justify-between text-xs font-semibold p-2.5 rounded-xl border border-border bg-bg-secondary/40 cursor-pointer">
              <span>Strip Document Author & Metadata</span>
              <input
                type="checkbox"
                checked={stripMeta}
                onChange={(e) => setStripMeta(e.target.checked)}
                className="accent-accent w-4 h-4"
              />
            </label>

            <div className="flex items-center justify-between text-xs font-semibold pt-1">
              <span>Total Redaction Marks: {boxes.length} ({pageBoxCount} on this page)</span>
              {boxes.length > 0 && (
                <button type="button" onClick={() => setBoxes([])} className="text-red-500 hover:underline font-bold">
                  Clear All
                </button>
              )}
            </div>

            {pageBoxCount > 0 && (
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {boxes
                  .filter((b) => b.pageNum === currentPage)
                  .map((b, idx) => (
                    <span
                      key={b.id}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-bg-secondary border border-border text-[11px] font-medium"
                    >
                      {b.label ? `"${b.label}"` : `Box #${idx + 1}`}
                      <button
                        type="button"
                        onClick={() => setBoxes((prev) => prev.filter((it) => it.id !== b.id))}
                        className="text-red-500 hover:text-red-600"
                        aria-label="Delete redaction box"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-600 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              disabled={processing || boxes.length === 0}
              onClick={() => void handlePermanentExport()}
              className="btn bp w-full gap-2 py-2.5"
            >
              {processing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {processing ? statusMsg || 'Flattening Redactions...' : 'Apply Permanent Redaction & Download'}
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
                  setBoxes([]);
                }}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> New PDF
              </button>
            </div>

            <p className="text-[11px] text-text-muted">Drag rectangles directly over sensitive text or images to redact them permanently.</p>

            <div className="overflow-auto bg-bg-secondary/70 rounded-xl p-4 h-[460px] sm:h-[520px] flex items-center justify-center">
              <canvas
                ref={previewCanvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="max-w-full max-h-[480px] w-auto h-auto rounded shadow-xl bg-white cursor-crosshair touch-none"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 2. PDF BOOKMARK GENERATOR (Real PDF /Outlines Tree + Auto-Detect + TOC Page)
 * ============================================================================ */
interface BookmarkNode {
  id: string;
  title: string;
  pageNum: number;
  level: 1 | 2 | 3;
}

function PdfBookmarkGenerator() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [thumbUrl, setThumbUrl] = useState('');
  const [bookmarks, setBookmarks] = useState<BookmarkNode[]>([]);
  const [insertTocPage, setInsertTocPage] = useState(false);

  const [detecting, setDetecting] = useState(false);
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
    setBookmarks([{ id: 'bm_1', title: 'Document Start', pageNum: 1, level: 1 }]);
  };

  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      const proxy = proxyRef.current;
      if (!proxy || currentPage < 1 || currentPage > totalPages) return;
      const { canvas } = await renderProxyPageToCanvas(proxy, currentPage, 1.2);
      if (!cancelled) setThumbUrl(canvas.toDataURL());
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [currentPage, totalPages, file]);

  const autoDetectHeadings = async () => {
    const proxy = proxyRef.current;
    if (!proxy) return;
    setDetecting(true);
    setError(null);
    try {
      const candidates: { title: string; pageNum: number; size: number }[] = [];
      const allSizes: number[] = [];

      for (let p = 1; p <= proxy.numPages; p++) {
        const page = await proxy.getPage(p);
        const tc = await page.getTextContent();
        for (const item of tc.items) {
          if (!('str' in item)) continue;
          const str = item.str.trim();
          const h = Math.abs(item.transform?.[3] || item.height || 10);
          if (str.length >= 3) allSizes.push(h);
          if (str.length >= 3 && str.length <= 90 && !/^\d+$/.test(str)) {
            candidates.push({ title: str, pageNum: p, size: h });
          }
        }
      }

      allSizes.sort((a, b) => a - b);
      const medianSize = allSizes.length > 0 ? allSizes[Math.floor(allSizes.length / 2)] : 11;
      const detected: BookmarkNode[] = [];
      const seen = new Set<string>();

      for (const c of candidates) {
        if (c.size >= medianSize * 1.22) {
          const key = `${c.pageNum}:${c.title}`;
          if (seen.has(key)) continue;
          seen.add(key);
          detected.push({
            id: `bm_${detected.length}_${Math.random().toString(36).slice(2, 6)}`,
            title: c.title,
            pageNum: c.pageNum,
            level: c.size >= medianSize * 1.55 ? 1 : 2,
          });
          if (detected.length >= 60) break;
        }
      }

      if (detected.length === 0) {
        // Fallback: page-level chapter entries
        for (let p = 1; p <= Math.min(proxy.numPages, 25); p++) {
          detected.push({ id: `bm_p_${p}`, title: `Page ${p}`, pageNum: p, level: 1 });
        }
      }
      setBookmarks(detected);
    } finally {
      setDetecting(false);
    }
  };

  const handleExport = async () => {
    if (!pdfBytes || !file || bookmarks.length === 0) return;
    setProcessing(true);
    setError(null);
    try {
      const doc = await PDFDocument.load(pdfBytes);

      let pageOffset = 0;
      if (insertTocPage) {
        pageOffset = 1;
        const firstSize = doc.getPage(0).getSize();
        const tocPage = doc.insertPage(0, [firstSize.width, firstSize.height]);
        const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
        const fontReg = await doc.embedFont(StandardFonts.Helvetica);

        tocPage.drawText('Table of Contents', {
          x: 48,
          y: firstSize.height - 64,
          size: 20,
          font: fontBold,
          color: rgb(0.1, 0.12, 0.16),
        });

        let y = firstSize.height - 100;
        for (const bm of bookmarks) {
          if (y < 48) break;
          const indent = (bm.level - 1) * 18;
          const title = sanitizeWinAnsi(bm.title).slice(0, 70);
          const targetLabel = String(bm.pageNum + pageOffset);
          tocPage.drawText(title, {
            x: 48 + indent,
            y,
            size: bm.level === 1 ? 12 : 10.5,
            font: bm.level === 1 ? fontBold : fontReg,
            color: rgb(0.15, 0.2, 0.28),
          });
          const numW = fontReg.widthOfTextAtSize(targetLabel, 11);
          tocPage.drawText(targetLabel, {
            x: firstSize.width - 48 - numW,
            y,
            size: 11,
            font: fontReg,
            color: rgb(0.4, 0.45, 0.5),
          });
          y -= 20;
        }
      }

      // Build genuine PDF Outlines dictionary tree in Catalog
      const ctx = doc.context;
      const pages = doc.getPages();
      const outlinesRef = ctx.nextRef();

      interface TreeItem {
        node: BookmarkNode;
        ref: ReturnType<typeof ctx.nextRef>;
        children: TreeItem[];
      }

      const roots: TreeItem[] = [];
      let lastLvl1: TreeItem | null = null;
      let lastLvl2: TreeItem | null = null;

      for (const bm of bookmarks) {
        const ti: TreeItem = { node: bm, ref: ctx.nextRef(), children: [] };
        if (bm.level === 1 || !lastLvl1) {
          roots.push(ti);
          lastLvl1 = ti;
          lastLvl2 = null;
        } else if (bm.level === 2 || !lastLvl2) {
          lastLvl1.children.push(ti);
          lastLvl2 = ti;
        } else {
          lastLvl2.children.push(ti);
        }
      }

      const linkSiblingsAndWrite = (
        siblings: TreeItem[],
        parentRef: ReturnType<typeof ctx.nextRef>
      ) => {
        siblings.forEach((item, i) => {
          const targetIdx = Math.max(0, Math.min(pages.length - 1, item.node.pageNum - 1 + pageOffset));
          const pageRef = pages[targetIdx].ref;
          const destArray = ctx.obj([pageRef, PDFName.of('Fit')]);

          const dict = ctx.obj({
            Title: PDFHexString.fromText(item.node.title || 'Bookmark'),
            Parent: parentRef,
            Dest: destArray,
          });

          if (i > 0) dict.set(PDFName.of('Prev'), siblings[i - 1].ref);
          if (i < siblings.length - 1) dict.set(PDFName.of('Next'), siblings[i + 1].ref);
          if (item.children.length > 0) {
            dict.set(PDFName.of('First'), item.children[0].ref);
            dict.set(PDFName.of('Last'), item.children[item.children.length - 1].ref);
            dict.set(PDFName.of('Count'), PDFNumber.of(item.children.length));
            linkSiblingsAndWrite(item.children, item.ref);
          }
          ctx.assign(item.ref, dict);
        });
      };

      if (roots.length > 0) {
        linkSiblingsAndWrite(roots, outlinesRef);
        const outlinesDict = ctx.obj({
          Type: PDFName.of('Outlines'),
          First: roots[0].ref,
          Last: roots[roots.length - 1].ref,
          Count: PDFNumber.of(bookmarks.length),
        });
        ctx.assign(outlinesRef, outlinesDict);
        doc.catalog.set(PDFName.of('Outlines'), outlinesRef);
        doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
      }

      const outBytes = await doc.save();
      downloadBytesAsFile(outBytes, `${file.name.replace(/\.pdf$/i, '')}-bookmarked.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to embed PDF bookmarks.');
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
          title="Select or Drop a PDF to Generate Clickable Navigation Bookmarks"
          subtitle="Auto-detect headings or build nested chapter bookmarks that appear in every PDF reader's Table of Contents sidebar"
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
          <div className="lg:col-span-6 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm order-2 lg:order-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-base flex items-center gap-2">
                <Bookmark className="w-4 h-4 text-accent" /> Bookmarks ({bookmarks.length})
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={detecting}
                  onClick={() => void autoDetectHeadings()}
                  className="btn bs px-3 py-1.5 text-xs gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5 text-accent" />
                  {detecting ? 'Scanning...' : 'Auto-Detect'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setBookmarks((prev) => [
                      ...prev,
                      {
                        id: `bm_${Date.now()}`,
                        title: `Section ${prev.length + 1}`,
                        pageNum: currentPage,
                        level: 1,
                      },
                    ])
                  }
                  className="btn bp px-3 py-1.5 text-xs gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> Add @ P.{currentPage}
                </button>
              </div>
            </div>

            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {bookmarks.map((bm, idx) => (
                <div
                  key={bm.id}
                  style={{ marginLeft: `${(bm.level - 1) * 16}px` }}
                  className="flex items-center gap-1.5 p-2 rounded-xl border border-border bg-bg-secondary/35"
                >
                  <input
                    type="text"
                    value={bm.title}
                    onChange={(e) =>
                      setBookmarks((prev) => prev.map((it, i) => (i === idx ? { ...it, title: e.target.value } : it)))
                    }
                    className="fi flex-1 text-xs py-1 font-semibold"
                  />
                  <input
                    type="number"
                    min={1}
                    max={totalPages}
                    value={bm.pageNum}
                    onChange={(e) => {
                      const p = Math.max(1, Math.min(totalPages, Number(e.target.value)));
                      setBookmarks((prev) => prev.map((it, i) => (i === idx ? { ...it, pageNum: p } : it)));
                      setCurrentPage(p);
                    }}
                    title="Target Page"
                    className="fi w-14 text-xs py-1 text-center font-bold"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setBookmarks((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, level: Math.max(1, it.level - 1) as 1 | 2 | 3 } : it))
                      )
                    }
                    title="Outdent"
                    className="p-1 rounded hover:bg-surface"
                  >
                    <Outdent className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setBookmarks((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, level: Math.min(3, it.level + 1) as 1 | 2 | 3 } : it))
                      )
                    }
                    title="Indent"
                    className="p-1 rounded hover:bg-surface"
                  >
                    <Indent className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => {
                      const copy = [...bookmarks];
                      [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                      setBookmarks(copy);
                    }}
                    className="p-1 rounded hover:bg-surface disabled:opacity-30"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === bookmarks.length - 1}
                    onClick={() => {
                      const copy = [...bookmarks];
                      [copy[idx + 1], copy[idx]] = [copy[idx], copy[idx + 1]];
                      setBookmarks(copy);
                    }}
                    className="p-1 rounded hover:bg-surface disabled:opacity-30"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setBookmarks((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1 rounded text-red-500 hover:bg-red-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <label className="flex items-center justify-between text-xs font-semibold p-2.5 rounded-xl border border-border bg-bg-secondary/40 cursor-pointer">
              <span className="flex items-center gap-1.5">
                <ListPlus className="w-4 h-4 text-accent" /> Also Insert Printable Table of Contents Page #1
              </span>
              <input
                type="checkbox"
                checked={insertTocPage}
                onChange={(e) => setInsertTocPage(e.target.checked)}
                className="accent-accent w-4 h-4"
              />
            </label>

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-600 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              disabled={processing || bookmarks.length === 0}
              onClick={() => void handleExport()}
              className="btn bp w-full gap-2 py-2.5"
            >
              {processing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {processing ? 'Writing PDF Outlines...' : 'Download PDF with Bookmarks'}
            </button>
          </div>

          <div className="lg:col-span-6 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm order-1 lg:order-2">
            <div className="flex items-center justify-between pb-2 border-b border-border">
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
                  setBookmarks([]);
                }}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> New PDF
              </button>
            </div>
            <div className="overflow-auto bg-bg-secondary/70 rounded-xl p-4 h-[460px] flex items-center justify-center">
              {thumbUrl && <img src={thumbUrl} alt={`Page ${currentPage}`} className="max-w-full max-h-[430px] rounded shadow-xl bg-white" />}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 3. PDF TO EDITABLE HTML (Semantic Extraction + Live WYSIWYG + Source)
 * ============================================================================ */
function escapeHtmlStr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function PdfToEditableHtml() {
  const [file, setFile] = useState<File | null>(null);
  const [htmlBody, setHtmlBody] = useState('');
  const [viewTab, setViewTab] = useState<'visual' | 'source'>('visual');
  const [docTheme, setDocTheme] = useState<'light' | 'sepia' | 'dark'>('light');
  const [includePageImages, setIncludePageImages] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pendingEnc, setPendingEnc] = useState<{ file: File; buf: ArrayBuffer } | null>(null);
  const [unlockErr, setUnlockErr] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const lastReadyRef = useRef<{ f: File; bytes: Uint8Array } | null>(null);
  const visualEditorRef = useRef<HTMLDivElement>(null);

  const convertBytesToHtml = async (f: File, bytes: Uint8Array, embedSnapshots: boolean) => {
    setExtracting(true);
    setError(null);
    lastReadyRef.current = { f, bytes };
    try {
      const proxy = await openPdfProxy(bytes);
      const chunks: string[] = [];

      // Collect median font size for heading detection
      const sizes: number[] = [];
      const pageItems: {
        pageNum: number;
        lines: { text: string; size: number; y: number }[];
        snapshotUrl?: string;
      }[] = [];

      for (let p = 1; p <= proxy.numPages; p++) {
        const page = await proxy.getPage(p);
        const tc = await page.getTextContent();

        // Group runs sharing similar baseline Y into logical lines
        const lineMap = new Map<number, { parts: string[]; maxH: number }>();
        for (const item of tc.items) {
          if (!('str' in item) || !item.str.trim()) continue;
          const h = Math.abs(item.transform?.[3] || item.height || 11);
          sizes.push(h);
          const yBucket = Math.round((item.transform?.[5] || 0) / 3) * 3;
          const existing = lineMap.get(yBucket) || { parts: [], maxH: h };
          existing.parts.push(item.str);
          existing.maxH = Math.max(existing.maxH, h);
          lineMap.set(yBucket, existing);
        }

        const sortedLines = Array.from(lineMap.entries())
          .sort((a, b) => b[0] - a[0])
          .map(([y, v]) => ({ text: v.parts.join(' ').replace(/\s+/g, ' ').trim(), size: v.maxH, y }));

        let snapshotUrl: string | undefined;
        if (embedSnapshots) {
          const { canvas } = await renderProxyPageToCanvas(proxy, p, 1.2);
          snapshotUrl = canvas.toDataURL('image/jpeg', 0.85);
        }

        pageItems.push({ pageNum: p, lines: sortedLines, snapshotUrl });
      }

      sizes.sort((a, b) => a - b);
      const medianSize = sizes.length > 0 ? sizes[Math.floor(sizes.length / 2)] : 11;

      for (const pg of pageItems) {
        chunks.push(`<section class="pdf-page" data-page="${pg.pageNum}">`);
        chunks.push(`  <div class="page-badge">Page ${pg.pageNum}</div>`);
        let paraBuf: string[] = [];
        const flushPara = () => {
          if (paraBuf.length > 0) {
            chunks.push(`  <p>${paraBuf.join(' ')}</p>`);
            paraBuf = [];
          }
        };

        for (const line of pg.lines) {
          const safe = escapeHtmlStr(line.text);
          if (!safe) continue;
          if (line.size >= medianSize * 1.48 && safe.length < 120) {
            flushPara();
            chunks.push(`  <h1>${safe}</h1>`);
          } else if (line.size >= medianSize * 1.18 && safe.length < 140) {
            flushPara();
            chunks.push(`  <h2>${safe}</h2>`);
          } else if (/^[•\-*]\s+/.test(line.text)) {
            flushPara();
            chunks.push(`  <ul><li>${escapeHtmlStr(line.text.replace(/^[•\-*]\s+/, ''))}</li></ul>`);
          } else {
            paraBuf.push(safe);
            if (/[.!?]$/.test(line.text) && paraBuf.join(' ').length > 180) {
              flushPara();
            }
          }
        }
        flushPara();

        if (pg.snapshotUrl) {
          chunks.push(`  <figure><img src="${pg.snapshotUrl}" alt="Page ${pg.pageNum}" /></figure>`);
        }
        chunks.push(`</section>`);
      }

      await proxy.destroy();
      setFile(f);
      setHtmlBody(chunks.join('\n'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract editable HTML.');
    } finally {
      setExtracting(false);
    }
  };

  const buildFullHtmlDoc = () => {
    const bg = docTheme === 'dark' ? '#0f172a' : docTheme === 'sepia' ? '#fdf6e3' : '#ffffff';
    const fg = docTheme === 'dark' ? '#e2e8f0' : docTheme === 'sepia' ? '#3b2f2f' : '#1e293b';
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtmlStr(file?.name.replace(/\.pdf$/i, '') || 'Document')}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: ${bg}; color: ${fg}; line-height: 1.65; max-width: 860px; margin: 2rem auto; padding: 0 1.25rem; }
  .pdf-page { border-bottom: 1px solid rgba(148,163,184,0.3); padding-bottom: 1.5rem; margin-bottom: 2rem; }
  .page-badge { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; opacity: 0.55; margin-bottom: 0.75rem; }
  h1 { font-size: 1.75rem; margin: 1rem 0 0.5rem; line-height: 1.25; }
  h2 { font-size: 1.3rem; margin: 0.9rem 0 0.4rem; }
  p { margin: 0.6rem 0; }
  figure img { max-width: 100%; border-radius: 8px; margin-top: 1rem; }
</style>
</head>
<body>
${htmlBody}
</body>
</html>`;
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
            await convertBytesToHtml(pendingEnc.file, bytes, includePageImages);
          } catch (err) {
            setUnlockErr(err instanceof Error ? err.message : 'Incorrect password.');
          } finally {
            setUnlocking(false);
          }
        }}
      />

      {!file ? (
        <PdfDropZone
          title="Select or Drop a PDF to Convert to Editable HTML"
          subtitle="Extracts headings, paragraphs, lists, and optional page figures into clean HTML you can edit visually or in code view"
          onFileSelected={(f) =>
            void preparePdfBufferWithPrompt(
              f,
              (pf, pb) => setPendingEnc({ file: pf, buf: pb }),
              (rf, _rb, bytes) => void convertBytesToHtml(rf, bytes, includePageImages),
              setError
            )
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="bg-surface border border-border rounded-2xl p-3.5 sm:p-4 shadow-sm flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex bg-bg-secondary border border-border rounded-xl p-0.5 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setViewTab('visual')}
                  className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${
                    viewTab === 'visual' ? 'bg-accent text-white' : 'text-text-secondary'
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5" /> Visual Editor
                </button>
                <button
                  type="button"
                  onClick={() => setViewTab('source')}
                  className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${
                    viewTab === 'source' ? 'bg-accent text-white' : 'text-text-secondary'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" /> HTML Source
                </button>
              </div>

              <select
                value={docTheme}
                onChange={(e) => setDocTheme(e.target.value as 'light' | 'sepia' | 'dark')}
                className="fi text-xs py-1.5"
              >
                <option value="light">Light Theme</option>
                <option value="sepia">Sepia Reader</option>
                <option value="dark">Dark Mode</option>
              </select>

              <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={includePageImages}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setIncludePageImages(next);
                    if (lastReadyRef.current) {
                      void convertBytesToHtml(lastReadyRef.current.f, lastReadyRef.current.bytes, next);
                    }
                  }}
                  className="accent-accent w-4 h-4"
                />
                <span>Include Page Snapshots</span>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(buildFullHtmlDoc());
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" /> {copied ? 'Copied!' : 'Copy HTML'}
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadBytesAsFile(
                    new TextEncoder().encode(buildFullHtmlDoc()),
                    `${file.name.replace(/\.pdf$/i, '')}.html`,
                    'text/html;charset=utf-8'
                  )
                }
                className="btn bp px-3.5 py-1.5 text-xs gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Download .HTML
              </button>
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  setHtmlBody('');
                }}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> New PDF
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {extracting ? (
            <div className="bg-surface border border-border rounded-2xl p-12 text-center text-xs font-semibold flex flex-col items-center gap-2">
              <RefreshCw className="w-6 h-6 animate-spin text-accent" />
              Extracting semantic HTML...
            </div>
          ) : viewTab === 'visual' ? (
            <div
              className={`rounded-2xl border border-border p-5 sm:p-8 shadow-sm min-h-[460px] max-h-[600px] overflow-y-auto ${
                docTheme === 'dark'
                  ? 'bg-slate-900 text-slate-100'
                  : docTheme === 'sepia'
                    ? 'bg-[#fdf6e3] text-[#3b2f2f]'
                    : 'bg-white text-slate-800'
              }`}
            >
              <div
                ref={visualEditorRef}
                contentEditable
                suppressContentEditableWarning
                onInput={(e) => setHtmlBody(e.currentTarget.innerHTML)}
                dangerouslySetInnerHTML={{ __html: htmlBody }}
                className="prose prose-sm sm:prose-base max-w-none outline-none [&_h1]:text-2xl [&_h1]:font-bold [&_h2]:text-lg [&_h2]:font-bold [&_section]:border-b [&_section]:border-slate-300/40 [&_section]:pb-5 [&_section]:mb-5 [&_.page-badge]:text-[11px] [&_.page-badge]:font-bold [&_.page-badge]:opacity-50"
              />
            </div>
          ) : (
            <textarea
              value={htmlBody}
              onChange={(e) => setHtmlBody(e.target.value)}
              className="fi w-full font-mono text-xs min-h-[500px] p-4 leading-relaxed"
              spellCheck={false}
            />
          )}
        </div>
      )}
    </div>
  );
}
