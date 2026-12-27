import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bold,
  ChevronLeft,
  ChevronRight,
  Download,
  Hash,
  Italic,
  RefreshCw,
  Square,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  PdfDropZone,
  PdfUnlockModal,
  downloadBytesAsFile,
  openPdfProxy,
  parsePageRange,
  preparePdfBufferWithPrompt,
  renderProxyPageToCanvas,
  sanitizeWinAnsi,
  pdfjsLib,
} from './pdfShared';
import { getDecryptedPdfBytes } from '../utils/pdfDecryption';

type AnchorPos = 'tl' | 'tc' | 'tr' | 'bl' | 'bc' | 'br';
type NumberFormat = 'n' | 'page-n' | 'page-n-of-t' | 'n-slash-t' | 'dash-n' | 'roman-lower' | 'roman-upper' | 'alpha' | 'custom';
type FontChoice = 'helvetica' | 'times' | 'courier';

function toRoman(num: number): string {
  if (num <= 0) return String(num);
  const vals: [number, string][] = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
    [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
    [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ];
  let rem = num;
  let out = '';
  for (const [v, sym] of vals) {
    while (rem >= v) {
      out += sym;
      rem -= v;
    }
  }
  return out;
}

function toAlpha(num: number): string {
  let n = Math.max(1, num);
  let out = '';
  while (n > 0) {
    n--;
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26);
  }
  return out;
}

function formatLabel(
  fmt: NumberFormat,
  customTpl: string,
  displayNum: number,
  displayTotal: number
): string {
  switch (fmt) {
    case 'n':
      return String(displayNum);
    case 'page-n':
      return `Page ${displayNum}`;
    case 'page-n-of-t':
      return `Page ${displayNum} of ${displayTotal}`;
    case 'n-slash-t':
      return `${displayNum} / ${displayTotal}`;
    case 'dash-n':
      return `- ${displayNum} -`;
    case 'roman-lower':
      return toRoman(displayNum).toLowerCase();
    case 'roman-upper':
      return toRoman(displayNum);
    case 'alpha':
      return toAlpha(displayNum);
    case 'custom': {
      const today = new Date().toLocaleDateString();
      return customTpl
        .replace(/\{n\}/gi, String(displayNum))
        .replace(/\{total\}/gi, String(displayTotal))
        .replace(/\{roman\}/g, toRoman(displayNum).toLowerCase())
        .replace(/\{ROMAN\}/g, toRoman(displayNum))
        .replace(/\{alpha\}/gi, toAlpha(displayNum))
        .replace(/\{date\}/gi, today);
    }
  }
}

function hexToRgb(hex: string) {
  const clean = hex.replace('#', '').padEnd(6, '0');
  const num = parseInt(clean.slice(0, 6), 16);
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

export default function PdfPageNumberDesigner() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1);

  // Numbering options
  const [position, setPosition] = useState<AnchorPos>('bc');
  const [mirrorFacing, setMirrorFacing] = useState(false);
  const [format, setFormat] = useState<NumberFormat>('page-n-of-t');
  const [customTpl, setCustomTpl] = useState('Page {n} / {total}');
  const [skipCoverCount, setSkipCoverCount] = useState(0);
  const [startNumber, setStartNumber] = useState(1);
  const [pageRangeStr, setPageRangeStr] = useState('');
  const [marginX, setMarginX] = useState(36);
  const [marginY, setMarginY] = useState(28);
  const [fontChoice, setFontChoice] = useState<FontChoice>('helvetica');
  const [bold, setBold] = useState(false);
  const [italic, setItalic] = useState(false);
  const [fontSize, setFontSize] = useState(12);
  const [color, setColor] = useState('#334155');
  const [pillBg, setPillBg] = useState(false);
  const [pillBgColor, setPillBgColor] = useState('#f1f5f9');

  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Encrypted prompt
  const [pendingEnc, setPendingEnc] = useState<{ file: File; buf: ArrayBuffer } | null>(null);
  const [unlockErr, setUnlockErr] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const proxyRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const pageSizePtsRef = useRef<{ w: number; h: number }>({ w: 595, h: 842 });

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
      const { canvas, widthPt, heightPt } = await renderProxyPageToCanvas(proxy, currentPage, 1.5);
      if (cancelled) return;
      baseCanvasRef.current = canvas;
      pageSizePtsRef.current = { w: widthPt, h: heightPt };
      drawPreview();
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [currentPage, totalPages, file]);

  const computePageNumberText = (pageNum: number) => {
    const selected = parsePageRange(pageRangeStr, totalPages);
    if (!selected.has(pageNum) || pageNum <= skipCoverCount) return null;
    const displayNum = startNumber + (pageNum - 1 - skipCoverCount);
    const displayTotal = startNumber + Math.max(0, totalPages - 1 - skipCoverCount);
    return formatLabel(format, customTpl, displayNum, displayTotal);
  };

  const resolveEffectiveAnchor = (pageNum: number): AnchorPos => {
    if (!mirrorFacing || pageNum % 2 === 1) return position;
    if (position === 'tl') return 'tr';
    if (position === 'tr') return 'tl';
    if (position === 'bl') return 'br';
    if (position === 'br') return 'bl';
    return position;
  };

  const drawPreview = () => {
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

    const text = computePageNumberText(currentPage);
    if (!text) return;

    const scale = out.width / Math.max(1, pageSizePtsRef.current.w);
    const pxSize = fontSize * scale;
    const mx = marginX * scale;
    const my = marginY * scale;
    const effPos = resolveEffectiveAnchor(currentPage);

    const cssFam =
      fontChoice === 'times'
        ? 'Georgia, "Times New Roman", serif'
        : fontChoice === 'courier'
          ? '"Courier New", monospace'
          : 'Helvetica, Arial, sans-serif';
    ctx.save();
    ctx.font = `${italic ? 'italic ' : ''}${bold ? '700 ' : '400 '}${pxSize}px ${cssFam}`;
    const textW = ctx.measureText(text).width;

    const isTop = effPos.startsWith('t');
    const isLeft = effPos.endsWith('l');
    const isRight = effPos.endsWith('r');

    const xCenter = isLeft ? mx + textW / 2 : isRight ? out.width - mx - textW / 2 : out.width / 2;
    const yCenter = isTop ? my + pxSize / 2 : out.height - my - pxSize / 2;

    if (pillBg) {
      const padX = pxSize * 0.65;
      const padY = pxSize * 0.32;
      ctx.fillStyle = pillBgColor;
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1, pxSize * 0.06);
      const rx = xCenter - textW / 2 - padX;
      const ry = yCenter - pxSize / 2 - padY;
      const rw = textW + padX * 2;
      const rh = pxSize + padY * 2;
      ctx.beginPath();
      ctx.roundRect(rx, ry, rw, rh, pxSize * 0.4);
      ctx.fill();
      ctx.stroke();
    }

    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, xCenter, yCenter);
    ctx.restore();
  };

  useEffect(() => {
    drawPreview();
  });

  const handleExport = async () => {
    if (!pdfBytes || !file) return;
    setProcessing(true);
    setError(null);
    try {
      const doc = await PDFDocument.load(pdfBytes);
      let stdFont = StandardFonts.Helvetica;
      if (fontChoice === 'times') {
        stdFont = bold && italic ? StandardFonts.TimesRomanBoldItalic : bold ? StandardFonts.TimesRomanBold : italic ? StandardFonts.TimesRomanItalic : StandardFonts.TimesRoman;
      } else if (fontChoice === 'courier') {
        stdFont = bold && italic ? StandardFonts.CourierBoldOblique : bold ? StandardFonts.CourierBold : italic ? StandardFonts.CourierOblique : StandardFonts.Courier;
      } else {
        stdFont = bold && italic ? StandardFonts.HelveticaBoldOblique : bold ? StandardFonts.HelveticaBold : italic ? StandardFonts.HelveticaOblique : StandardFonts.Helvetica;
      }
      const font = await doc.embedFont(stdFont);
      const { r, g, b } = hexToRgb(color);
      const { r: br, g: bg, b: bb } = hexToRgb(pillBgColor);
      const pages = doc.getPages();

      pages.forEach((page, idx) => {
        const pageNum = idx + 1;
        const rawLabel = computePageNumberText(pageNum);
        if (!rawLabel) return;
        const label = sanitizeWinAnsi(rawLabel);
        const { width, height } = page.getSize();
        const textW = font.widthOfTextAtSize(label, fontSize);
        const effPos = resolveEffectiveAnchor(pageNum);
        const isTop = effPos.startsWith('t');
        const isLeft = effPos.endsWith('l');
        const isRight = effPos.endsWith('r');

        const xCenter = isLeft ? marginX + textW / 2 : isRight ? width - marginX - textW / 2 : width / 2;
        const yCenter = isTop ? height - marginY - fontSize / 2 : marginY + fontSize / 2;

        if (pillBg) {
          const padX = fontSize * 0.65;
          const padY = fontSize * 0.32;
          page.drawRectangle({
            x: xCenter - textW / 2 - padX,
            y: yCenter - fontSize / 2 - padY,
            width: textW + padX * 2,
            height: fontSize + padY * 2,
            color: rgb(br, bg, bb),
            borderColor: rgb(r, g, b),
            borderWidth: Math.max(0.75, fontSize * 0.06),
          });
        }

        page.drawText(label, {
          x: xCenter - textW / 2,
          y: yCenter - fontSize * 0.35,
          size: fontSize,
          font,
          color: rgb(r, g, b),
        });
      });

      const out = await doc.save();
      downloadBytesAsFile(out, `${file.name.replace(/\.pdf$/i, '')}-numbered.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply page numbers.');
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
          title="Select or Drop a PDF to Design Page Numbers"
          subtitle="Customize numbering formats (1, Page 1 of N, Roman numerals, letters), mirror odd/even margins, skip covers, and preview live"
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
              <Hash className="w-4 h-4 text-accent" /> Page Number Designer
            </h3>

            <div>
              <label className="fl text-xs mb-1.5">Position on Page</label>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'tl', label: 'Top Left' },
                  { id: 'tc', label: 'Top Center' },
                  { id: 'tr', label: 'Top Right' },
                  { id: 'bl', label: 'Bottom Left' },
                  { id: 'bc', label: 'Bottom Center' },
                  { id: 'br', label: 'Bottom Right' },
                ].map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    onClick={() => setPosition(pos.id as AnchorPos)}
                    className={`py-2 px-2 rounded-xl border text-[11px] font-bold ${
                      position === pos.id ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary/40'
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
              <label className="flex items-center justify-between gap-2 text-xs font-semibold mt-2 p-2 rounded-xl border border-border bg-bg-secondary/35 cursor-pointer">
                <span>Mirror Odd / Even Pages (Book Facing)</span>
                <input
                  type="checkbox"
                  checked={mirrorFacing}
                  onChange={(e) => setMirrorFacing(e.target.checked)}
                  className="accent-accent w-4 h-4"
                />
              </label>
            </div>

            <div>
              <label className="fl text-xs mb-1">Number Format</label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as NumberFormat)}
                className="fi w-full text-xs font-medium"
              >
                <option value="n">1, 2, 3...</option>
                <option value="page-n">Page 1, Page 2...</option>
                <option value="page-n-of-t">Page 1 of {totalPages}</option>
                <option value="n-slash-t">1 / {totalPages}</option>
                <option value="dash-n">- 1 -</option>
                <option value="roman-lower">i, ii, iii, iv...</option>
                <option value="roman-upper">I, II, III, IV...</option>
                <option value="alpha">A, B, C, D...</option>
                <option value="custom">Custom Template</option>
              </select>
              {format === 'custom' && (
                <input
                  type="text"
                  value={customTpl}
                  onChange={(e) => setCustomTpl(e.target.value)}
                  placeholder="Page {n} of {total} • {date}"
                  className="fi w-full text-xs mt-2"
                />
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="fl text-[11px] mb-1">Skip Cover Pages</label>
                <input
                  type="number"
                  min={0}
                  max={Math.max(0, totalPages - 1)}
                  value={skipCoverCount}
                  onChange={(e) => setSkipCoverCount(Math.max(0, Number(e.target.value)))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
              <div>
                <label className="fl text-[11px] mb-1">Start At #</label>
                <input
                  type="number"
                  min={1}
                  value={startNumber}
                  onChange={(e) => setStartNumber(Math.max(1, Number(e.target.value)))}
                  className="fi w-full text-xs font-bold"
                />
              </div>
              <div>
                <label className="fl text-[11px] mb-1">Page Range</label>
                <input
                  type="text"
                  value={pageRangeStr}
                  onChange={(e) => setPageRangeStr(e.target.value)}
                  placeholder="All"
                  className="fi w-full text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-12 gap-2 items-end">
              <div className="col-span-6">
                <label className="fl text-[11px] mb-1">Font</label>
                <select
                  value={fontChoice}
                  onChange={(e) => setFontChoice(e.target.value as FontChoice)}
                  className="fi w-full text-xs"
                >
                  <option value="helvetica">Helvetica</option>
                  <option value="times">Times Roman</option>
                  <option value="courier">Courier</option>
                </select>
              </div>
              <div className="col-span-3">
                <button
                  type="button"
                  onClick={() => setBold((v) => !v)}
                  className={`w-full py-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1 ${
                    bold ? 'border-accent bg-accent/15 text-accent' : 'border-border bg-bg-secondary'
                  }`}
                >
                  <Bold className="w-3.5 h-3.5" /> B
                </button>
              </div>
              <div className="col-span-3">
                <button
                  type="button"
                  onClick={() => setItalic((v) => !v)}
                  className={`w-full py-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1 ${
                    italic ? 'border-accent bg-accent/15 text-accent' : 'border-border bg-bg-secondary'
                  }`}
                >
                  <Italic className="w-3.5 h-3.5" /> I
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="fl text-[11px] mb-1">Size ({fontSize}pt)</label>
                <input
                  type="range"
                  min={8}
                  max={32}
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
              <div>
                <label className="fl text-[11px] mb-1">Margin X ({marginX})</label>
                <input
                  type="range"
                  min={12}
                  max={100}
                  value={marginX}
                  onChange={(e) => setMarginX(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
              <div>
                <label className="fl text-[11px] mb-1">Margin Y ({marginY})</label>
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={marginY}
                  onChange={(e) => setMarginY(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold">Text Color</span>
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="w-7 h-7 rounded border border-border cursor-pointer p-0"
                />
              </div>
              <button
                type="button"
                onClick={() => setPillBg((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 ${
                  pillBg ? 'border-accent bg-accent/15 text-accent' : 'border-border bg-bg-secondary'
                }`}
              >
                <Square className="w-3.5 h-3.5" /> Badge Box
              </button>
              {pillBg && (
                <input
                  type="color"
                  value={pillBgColor}
                  onChange={(e) => setPillBgColor(e.target.value)}
                  className="w-7 h-7 rounded border border-border cursor-pointer p-0"
                />
              )}
            </div>

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-600 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button type="button" onClick={() => void handleExport()} disabled={processing} className="btn bp w-full gap-2 py-2.5">
              {processing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {processing ? 'Applying Numbers...' : 'Download Numbered PDF'}
            </button>
          </div>

          {/* Preview */}
          <div className="lg:col-span-7 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm order-1 lg:order-2">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border">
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
              <div className="flex items-center gap-2">
                <div className="flex items-center bg-bg-secondary border border-border rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.1, Math.round((z - (z <= 0.5 ? 0.1 : 0.2)) * 100) / 100))}
                    className="p-1.5 rounded hover:bg-surface"
                    aria-label="Zoom out"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 text-xs font-semibold">{Math.round(zoom * 100)}%</span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(5, Math.round((z + (z < 0.5 ? 0.1 : 0.2)) * 100) / 100))}
                    className="p-1.5 rounded hover:bg-surface"
                    aria-label="Zoom in"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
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
            </div>

            <div className="overflow-auto bg-bg-secondary/70 rounded-lg p-2 max-h-[calc(100dvh-9.5rem)] flex items-center justify-center">
              <div style={{ width: zoom === 1 ? '100%' : `${Math.round(zoom * 100)}%` }} className="flex justify-center">
                <canvas
                  ref={previewCanvasRef}
                  className="max-w-full max-h-[calc(100dvh-11rem)] w-auto h-auto rounded-lg shadow-lg bg-white"
                  style={zoom > 1 ? { maxHeight: 'none', width: '100%' } : undefined}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
