import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Download,
  FileDiff,
  FileEdit,
  PenTool,
  RefreshCw,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import {
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
  StandardFonts,
  rgb,
} from 'pdf-lib';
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

export default function PdfFormSignCompareTools({ toolId }: { toolId: string }) {
  switch (toolId) {
    case 'pdf-form-filler':
      return <PdfFormFiller />;
    case 'pdf-signature-studio':
      return <PdfSignatureStudio />;
    case 'pdf-compare-tool':
      return <PdfCompareTool />;
    default:
      return <PdfFormFiller />;
  }
}

/* ============================================================================
 * 1. PDF FORM FILLER (Interactive AcroForm + Click-Anywhere Freehand Stamp)
 * ============================================================================ */
interface AcroFieldMeta {
  name: string;
  kind: 'text' | 'checkbox' | 'dropdown' | 'radio';
  options?: string[];
  value: string | boolean;
}

interface OverlayStamp {
  id: string;
  pageNum: number;
  xNorm: number; // 0..1
  yNorm: number; // 0..1 from top
  text: string;
  fontSize: number;
  color: string;
}

function PdfFormFiller() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);

  const [acroFields, setAcroFields] = useState<AcroFieldMeta[]>([]);
  const [stamps, setStamps] = useState<OverlayStamp[]>([]);
  const [clickStampMode, setClickStampMode] = useState<'text' | 'check' | 'cross' | 'date'>('text');
  const [stampInput, setStampInput] = useState('John Doe');
  const [stampSize, setStampSize] = useState(13);
  const [stampColor, setStampColor] = useState('#1d4ed8');
  const [flattenForm, setFlattenForm] = useState(true);

  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingEnc, setPendingEnc] = useState<{ file: File; buf: ArrayBuffer } | null>(null);
  const [unlockErr, setUnlockErr] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const proxyRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const pagePtsRef = useRef<{ w: number; h: number }>({ w: 595, h: 842 });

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
    setStamps([]);

    // Inspect AcroForm fields via pdf-lib
    try {
      const doc = await PDFDocument.load(bytes);
      const form = doc.getForm();
      const rawFields = form.getFields();
      const parsed: AcroFieldMeta[] = [];
      for (const fld of rawFields) {
        const name = fld.getName();
        if (fld instanceof PDFTextField) {
          parsed.push({ name, kind: 'text', value: fld.getText() || '' });
        } else if (fld instanceof PDFCheckBox) {
          parsed.push({ name, kind: 'checkbox', value: fld.isChecked() });
        } else if (fld instanceof PDFDropdown || fld instanceof PDFOptionList) {
          const sel = fld.getSelected();
          parsed.push({
            name,
            kind: 'dropdown',
            options: fld.getOptions(),
            value: sel[0] || fld.getOptions()[0] || '',
          });
        } else if (fld instanceof PDFRadioGroup) {
          parsed.push({
            name,
            kind: 'radio',
            options: fld.getOptions(),
            value: fld.getSelected() || fld.getOptions()[0] || '',
          });
        }
      }
      setAcroFields(parsed);
    } catch {
      setAcroFields([]);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      const proxy = proxyRef.current;
      if (!proxy || currentPage < 1 || currentPage > totalPages) return;
      const { canvas, widthPt, heightPt } = await renderProxyPageToCanvas(proxy, currentPage, 1.45);
      if (cancelled) return;
      baseCanvasRef.current = canvas;
      pagePtsRef.current = { w: widthPt, h: heightPt };
      drawPreview();
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [currentPage, totalPages, file]);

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

    const scale = out.width / Math.max(1, pagePtsRef.current.w);
    stamps
      .filter((s) => s.pageNum === currentPage)
      .forEach((s) => {
        ctx.save();
        ctx.fillStyle = s.color;
        ctx.font = `600 ${s.fontSize * scale}px Helvetica, Arial, sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.fillText(s.text, s.xNorm * out.width, s.yNorm * out.height);
        ctx.restore();
      });
  };

  useEffect(() => {
    drawPreview();
  });

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xNorm = Math.max(0.02, Math.min(0.95, (e.clientX - rect.left) / rect.width));
    const yNorm = Math.max(0.02, Math.min(0.97, (e.clientY - rect.top) / rect.height));
    const label =
      clickStampMode === 'check'
        ? '✓'
        : clickStampMode === 'cross'
          ? '✗'
          : clickStampMode === 'date'
            ? new Date().toLocaleDateString()
            : stampInput.trim() || 'Text';

    setStamps((prev) => [
      ...prev,
      {
        id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        pageNum: currentPage,
        xNorm,
        yNorm,
        text: label,
        fontSize: stampSize,
        color: stampColor,
      },
    ]);
  };

  const handleExport = async () => {
    if (!pdfBytes || !file) return;
    setProcessing(true);
    setError(null);
    try {
      const doc = await PDFDocument.load(pdfBytes);

      if (acroFields.length > 0) {
        const form = doc.getForm();
        for (const f of acroFields) {
          try {
            const fld = form.getField(f.name);
            if (fld instanceof PDFTextField) fld.setText(sanitizeWinAnsi(String(f.value)));
            else if (fld instanceof PDFCheckBox) {
              if (f.value) fld.check();
              else fld.uncheck();
            } else if (fld instanceof PDFDropdown || fld instanceof PDFOptionList) {
              if (f.value) fld.select(String(f.value));
            } else if (fld instanceof PDFRadioGroup) {
              if (f.value) fld.select(String(f.value));
            }
          } catch {
            // Skip malformed individual field safely
          }
        }
        if (flattenForm) {
          try {
            form.flatten();
          } catch {
            // Ignore if PDF has unsupported widget appearance
          }
        }
      }

      if (stamps.length > 0) {
        const font = await doc.embedFont(StandardFonts.HelveticaBold);
        const pages = doc.getPages();
        for (const s of stamps) {
          const page = pages[s.pageNum - 1];
          if (!page) continue;
          const { width, height } = page.getSize();
          const clean = sanitizeWinAnsi(s.text);
          const hex = s.color.replace('#', '').padEnd(6, '0');
          const num = parseInt(hex, 16);
          page.drawText(clean, {
            x: s.xNorm * width,
            y: height - s.yNorm * height - s.fontSize * 0.35,
            size: s.fontSize,
            font,
            color: rgb(((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255),
          });
        }
      }

      const outBytes = await doc.save();
      downloadBytesAsFile(outBytes, `${file.name.replace(/\.pdf$/i, '')}-filled.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save filled PDF.');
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
          title="Select or Drop a PDF Form to Fill"
          subtitle="Detects interactive PDF form fields (text boxes, checkboxes, dropdowns) AND supports click-anywhere text, date, and checkmark filling on flat forms"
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
          <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm lg:max-h-[680px] lg:overflow-y-auto order-2 lg:order-1">
            <h3 className="font-bold text-base flex items-center gap-2">
              <FileEdit className="w-4 h-4 text-accent" /> Form Filling Controls
            </h3>

            {acroFields.length > 0 && (
              <div className="rounded-xl border border-border bg-bg-secondary/35 p-3 space-y-2.5">
                <div className="text-xs font-bold text-accent">
                  Detected {acroFields.length} Interactive Form Field(s)
                </div>
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {acroFields.map((f, idx) => (
                    <div key={f.name} className="space-y-1">
                      <label className="text-[11px] font-semibold text-text-secondary block truncate">
                        {f.name}
                      </label>
                      {f.kind === 'checkbox' ? (
                        <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(f.value)}
                            onChange={(e) =>
                              setAcroFields((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, value: e.target.checked } : it))
                              )
                            }
                            className="accent-accent w-4 h-4"
                          />
                          <span>Checked</span>
                        </label>
                      ) : f.kind === 'dropdown' || f.kind === 'radio' ? (
                        <select
                          value={String(f.value)}
                          onChange={(e) =>
                            setAcroFields((prev) =>
                              prev.map((it, i) => (i === idx ? { ...it, value: e.target.value } : it))
                            )
                          }
                          className="fi w-full text-xs py-1"
                        >
                          {(f.options || []).map((op) => (
                            <option key={op} value={op}>
                              {op}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={String(f.value)}
                          onChange={(e) =>
                            setAcroFields((prev) =>
                              prev.map((it, i) => (i === idx ? { ...it, value: e.target.value } : it))
                            )
                          }
                          className="fi w-full text-xs py-1"
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Click-to-place text / check / date stamps */}
            <div className="rounded-xl border border-border bg-bg-secondary/35 p-3 space-y-2.5">
              <div className="text-xs font-bold">Click Anywhere on Page to Fill</div>
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { id: 'text', label: 'Text', icon: Type },
                  { id: 'check', label: 'Check', icon: Check },
                  { id: 'cross', label: 'Cross', icon: X },
                  { id: 'date', label: 'Date', icon: CheckSquare },
                ].map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setClickStampMode(m.id as 'text' | 'check' | 'cross' | 'date')}
                      className={`py-1.5 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1 ${
                        clickStampMode === m.id ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-surface'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" /> {m.label}
                    </button>
                  );
                })}
              </div>

              {clickStampMode === 'text' && (
                <input
                  type="text"
                  value={stampInput}
                  onChange={(e) => setStampInput(e.target.value)}
                  placeholder="Type text to stamp on click..."
                  className="fi w-full text-xs"
                />
              )}

              <div className="flex items-center justify-between gap-2">
                <div className="flex-1">
                  <label className="text-[11px] text-text-muted">Size ({stampSize}pt)</label>
                  <input
                    type="range"
                    min={9}
                    max={26}
                    value={stampSize}
                    onChange={(e) => setStampSize(Number(e.target.value))}
                    className="w-full accent-accent"
                  />
                </div>
                <input
                  type="color"
                  value={stampColor}
                  onChange={(e) => setStampColor(e.target.value)}
                  className="w-8 h-8 rounded border border-border cursor-pointer p-0"
                />
              </div>

              {stamps.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1 max-h-24 overflow-y-auto">
                  {stamps
                    .filter((s) => s.pageNum === currentPage)
                    .map((s) => (
                      <span
                        key={s.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface border border-border text-[11px]"
                      >
                        {s.text.slice(0, 14)}
                        <button
                          type="button"
                          onClick={() => setStamps((prev) => prev.filter((it) => it.id !== s.id))}
                          className="text-red-500"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                </div>
              )}
            </div>

            {acroFields.length > 0 && (
              <label className="flex items-center justify-between text-xs font-semibold p-2.5 rounded-xl border border-border bg-bg-secondary/40 cursor-pointer">
                <span>Flatten Form Fields (Lock Answers)</span>
                <input
                  type="checkbox"
                  checked={flattenForm}
                  onChange={(e) => setFlattenForm(e.target.checked)}
                  className="accent-accent w-4 h-4"
                />
              </label>
            )}

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-600 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button type="button" onClick={() => void handleExport()} disabled={processing} className="btn bp w-full gap-2 py-2.5">
              {processing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {processing ? 'Saving Filled PDF...' : 'Download Filled PDF'}
            </button>
          </div>

          <div className="lg:col-span-7 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm order-1 lg:order-2">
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
                  setStamps([]);
                  setAcroFields([]);
                }}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> New PDF
              </button>
            </div>
            <p className="text-[11px] text-text-muted">Click anywhere on the page below to stamp text, checkmarks, or today&apos;s date.</p>
            <div className="overflow-auto bg-bg-secondary/70 rounded-xl p-4 h-[480px] flex items-center justify-center">
              <canvas
                ref={previewCanvasRef}
                onClick={handleCanvasClick}
                className="max-w-full max-h-[450px] w-auto h-auto rounded shadow-xl bg-white cursor-crosshair"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 2. PDF SIGNATURE STUDIO (Draw / Type / Upload Stamp + Drag-to-Place)
 * ============================================================================ */
function PdfSignatureStudio() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);

  const [sigMode, setSigMode] = useState<'draw' | 'type' | 'upload'>('draw');
  const [penColor, setPenColor] = useState('#1e3a8a');
  const [penWidth, setPenWidth] = useState(3);
  const [typedSig, setTypedSig] = useState('A. Sharma');
  const [typedStyle, setTypedStyle] = useState('"Brush Script MT", "Segoe Script", cursive');
  const [signerCaption, setSignerCaption] = useState('');
  const [includeDateUnder, setIncludeDateUnder] = useState(false);

  const [sigDataUrl, setSigDataUrl] = useState<string | null>(null);
  const [sigPosX, setSigPosX] = useState(72); // %
  const [sigPosY, setSigPosY] = useState(82); // %
  const [sigWidthPct, setSigWidthPct] = useState(24); // % of page width
  const [applyAllPages, setApplyAllPages] = useState(false);

  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingEnc, setPendingEnc] = useState<{ file: File; buf: ArrayBuffer } | null>(null);
  const [unlockErr, setUnlockErr] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const drawCanvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const lastDrawPtRef = useRef<{ x: number; y: number } | null>(null);

  const proxyRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const sigImgRef = useRef<HTMLImageElement | null>(null);
  const draggingSigRef = useRef(false);

  useEffect(() => {
    return () => {
      void proxyRef.current?.destroy();
    };
  }, []);

  // Build typed signature PNG automatically
  useEffect(() => {
    if (sigMode !== 'type') return;
    const c = document.createElement('canvas');
    c.width = 520;
    c.height = 170;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = penColor;
    ctx.font = `italic 64px ${typedStyle}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(typedSig || 'Signature', c.width / 2, c.height / 2);
    setSigDataUrl(c.toDataURL('image/png'));
  }, [sigMode, typedSig, typedStyle, penColor]);

  useEffect(() => {
    if (!sigDataUrl) {
      sigImgRef.current = null;
      drawPreview();
      return;
    }
    const img = new Image();
    img.onload = () => {
      sigImgRef.current = img;
      drawPreview();
    };
    img.src = sigDataUrl;
  }, [sigDataUrl]);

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
      const { canvas } = await renderProxyPageToCanvas(proxy, currentPage, 1.45);
      if (cancelled) return;
      baseCanvasRef.current = canvas;
      drawPreview();
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [currentPage, totalPages, file]);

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

    const img = sigImgRef.current;
    if (!img) return;
    const drawW = (out.width * sigWidthPct) / 100;
    const drawH = drawW * (img.naturalHeight / Math.max(1, img.naturalWidth));
    const cx = (sigPosX / 100) * out.width;
    const cy = (sigPosY / 100) * out.height;

    ctx.drawImage(img, cx - drawW / 2, cy - drawH / 2, drawW, drawH);

    const captionLine = [signerCaption.trim(), includeDateUnder ? new Date().toLocaleDateString() : '']
      .filter(Boolean)
      .join(' • ');
    if (captionLine) {
      ctx.fillStyle = '#334155';
      ctx.font = `600 ${Math.max(10, out.width * 0.015)}px Helvetica, Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(captionLine, cx, cy + drawH / 2 + out.width * 0.022);
    }

    ctx.save();
    ctx.strokeStyle = 'rgba(232, 80, 26, 0.75)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cx - drawW / 2 - 4, cy - drawH / 2 - 4, drawW + 8, drawH + 8);
    ctx.restore();
  };

  useEffect(() => {
    drawPreview();
  });

  // Drawing pad pointer handlers
  const getPadPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * e.currentTarget.width,
      y: ((e.clientY - r.top) / r.height) * e.currentTarget.height,
    };
  };

  const handleUploadSig = (picked: File | undefined | null) => {
    if (!picked || !picked.type.startsWith('image/')) return;
    const url = URL.createObjectURL(picked);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        // Strip near-white background automatically
        const data = ctx.getImageData(0, 0, c.width, c.height);
        const d = data.data;
        for (let i = 0; i < d.length; i += 4) {
          if (Math.min(d[i], d[i + 1], d[i + 2]) > 220 && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) < 26) {
            d[i + 3] = 0;
          }
        }
        ctx.putImageData(data, 0, 0);
        setSigDataUrl(c.toDataURL('image/png'));
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handleExport = async () => {
    if (!pdfBytes || !file || !sigDataUrl) return;
    setProcessing(true);
    setError(null);
    try {
      const doc = await PDFDocument.load(pdfBytes);
      const pngBytes = await fetch(sigDataUrl).then((r) => r.arrayBuffer());
      const embSig = await doc.embedPng(pngBytes);
      const font = await doc.embedFont(StandardFonts.Helvetica);

      const pages = doc.getPages();
      const targetIndices = applyAllPages ? pages.map((_, i) => i) : [currentPage - 1];
      const captionLine = sanitizeWinAnsi(
        [signerCaption.trim(), includeDateUnder ? new Date().toLocaleDateString() : ''].filter(Boolean).join(' * ')
      );

      for (const idx of targetIndices) {
        const page = pages[idx];
        if (!page) continue;
        const { width, height } = page.getSize();
        const drawW = (width * sigWidthPct) / 100;
        const drawH = drawW * (embSig.height / Math.max(1, embSig.width));
        const cx = (sigPosX / 100) * width;
        const cy = height - (sigPosY / 100) * height;

        page.drawImage(embSig, {
          x: cx - drawW / 2,
          y: cy - drawH / 2,
          width: drawW,
          height: drawH,
        });

        if (captionLine) {
          const capSize = Math.max(8, width * 0.015);
          const capW = font.widthOfTextAtSize(captionLine, capSize);
          page.drawText(captionLine, {
            x: cx - capW / 2,
            y: cy - drawH / 2 - capSize * 1.25,
            size: capSize,
            font,
            color: rgb(0.2, 0.25, 0.32),
          });
        }
      }

      const outBytes = await doc.save();
      downloadBytesAsFile(outBytes, `${file.name.replace(/\.pdf$/i, '')}-signed.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sign PDF.');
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
          title="Select or Drop a PDF to Sign"
          subtitle="Draw your signature, type calligraphic text, or upload a stamp/signature image (auto removes white background) and drag it onto any page"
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
              <PenTool className="w-4 h-4 text-accent" /> Signature Studio
            </h3>

            <div className="grid grid-cols-3 gap-1.5">
              {[
                { id: 'draw', label: 'Draw' },
                { id: 'type', label: 'Type' },
                { id: 'upload', label: 'Upload' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSigMode(m.id as 'draw' | 'type' | 'upload')}
                  className={`py-2 rounded-xl border text-xs font-bold ${
                    sigMode === m.id ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary/40'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {sigMode === 'draw' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {['#0f172a', '#1e3a8a', '#dc2626'].map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setPenColor(c)}
                        style={{ backgroundColor: c }}
                        className={`w-6 h-6 rounded-full border ${
                          penColor === c ? 'ring-2 ring-accent border-white scale-110' : 'border-border'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span>Width</span>
                    <input
                      type="range"
                      min={1}
                      max={8}
                      value={penWidth}
                      onChange={(e) => setPenWidth(Number(e.target.value))}
                      className="w-20 accent-accent"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const c = drawCanvasRef.current;
                      c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
                      setSigDataUrl(null);
                    }}
                    className="text-xs font-bold text-red-500 hover:underline"
                  >
                    Clear
                  </button>
                </div>

                <canvas
                  ref={drawCanvasRef}
                  width={440}
                  height={160}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    drawingRef.current = true;
                    lastDrawPtRef.current = getPadPt(e);
                  }}
                  onPointerMove={(e) => {
                    if (!drawingRef.current || !lastDrawPtRef.current) return;
                    const pt = getPadPt(e);
                    const ctx = e.currentTarget.getContext('2d');
                    if (ctx) {
                      ctx.strokeStyle = penColor;
                      ctx.lineWidth = penWidth;
                      ctx.lineCap = 'round';
                      ctx.lineJoin = 'round';
                      ctx.beginPath();
                      ctx.moveTo(lastDrawPtRef.current.x, lastDrawPtRef.current.y);
                      ctx.lineTo(pt.x, pt.y);
                      ctx.stroke();
                    }
                    lastDrawPtRef.current = pt;
                  }}
                  onPointerUp={(e) => {
                    if (!drawingRef.current) return;
                    drawingRef.current = false;
                    lastDrawPtRef.current = null;
                    setSigDataUrl(e.currentTarget.toDataURL('image/png'));
                  }}
                  className="w-full h-36 bg-white border-2 border-dashed border-border rounded-xl cursor-crosshair touch-none"
                />
              </div>
            )}

            {sigMode === 'type' && (
              <div className="space-y-2.5">
                <input
                  type="text"
                  value={typedSig}
                  onChange={(e) => setTypedSig(e.target.value)}
                  placeholder="Type your signature..."
                  className="fi w-full text-sm font-semibold"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    { name: 'Script Classic', css: '"Brush Script MT", "Segoe Script", cursive' },
                    { name: 'Elegant Serif', css: 'Georgia, "Times New Roman", serif' },
                    { name: 'Clean Cursive', css: '"Comic Sans MS", cursive' },
                    { name: 'Formal Bold', css: 'Helvetica, Arial, sans-serif' },
                  ].map((st) => (
                    <button
                      key={st.name}
                      type="button"
                      onClick={() => setTypedStyle(st.css)}
                      className={`py-1.5 px-2 rounded-lg border text-xs ${
                        typedStyle === st.css ? 'border-accent bg-accent/10 text-accent font-bold' : 'border-border bg-bg-secondary'
                      }`}
                    >
                      {st.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {sigMode === 'upload' && (
              <label className="block border-2 border-dashed border-border hover:border-accent rounded-xl p-4 text-center cursor-pointer">
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    handleUploadSig(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                <Upload className="w-5 h-5 text-accent mx-auto mb-1" />
                <div className="text-xs font-bold">Upload Signature / Stamp PNG or JPG</div>
                <div className="text-[11px] text-text-muted">White paper background is stripped automatically</div>
              </label>
            )}

            <div className="space-y-2.5 pt-1 border-t border-border">
              <div>
                <label className="fl flex justify-between text-xs mb-1">
                  <span>Signature Width</span>
                  <span>{sigWidthPct}%</span>
                </label>
                <input
                  type="range"
                  min={10}
                  max={60}
                  value={sigWidthPct}
                  onChange={(e) => setSigWidthPct(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>

              <input
                type="text"
                value={signerCaption}
                onChange={(e) => setSignerCaption(e.target.value)}
                placeholder="Optional printed name below signature..."
                className="fi w-full text-xs"
              />

              <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                <span>Include Signing Date Stamp</span>
                <input
                  type="checkbox"
                  checked={includeDateUnder}
                  onChange={(e) => setIncludeDateUnder(e.target.checked)}
                  className="accent-accent w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                <span>Place on All {totalPages} Pages</span>
                <input
                  type="checkbox"
                  checked={applyAllPages}
                  onChange={(e) => setApplyAllPages(e.target.checked)}
                  className="accent-accent w-4 h-4"
                />
              </label>
            </div>

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-600 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              disabled={processing || !sigDataUrl}
              onClick={() => void handleExport()}
              className="btn bp w-full gap-2 py-2.5"
            >
              {processing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {processing ? 'Signing PDF...' : 'Download Signed PDF'}
            </button>
          </div>

          <div className="lg:col-span-7 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm order-1 lg:order-2">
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
                }}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> New PDF
              </button>
            </div>
            <p className="text-[11px] text-text-muted">Drag anywhere on the preview page to position your signature.</p>
            <div className="overflow-auto bg-bg-secondary/70 rounded-xl p-4 h-[480px] flex items-center justify-center">
              <canvas
                ref={previewCanvasRef}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  draggingSigRef.current = true;
                  const r = e.currentTarget.getBoundingClientRect();
                  setSigPosX(Math.round(Math.max(5, Math.min(95, ((e.clientX - r.left) / r.width) * 100))));
                  setSigPosY(Math.round(Math.max(5, Math.min(95, ((e.clientY - r.top) / r.height) * 100))));
                }}
                onPointerMove={(e) => {
                  if (!draggingSigRef.current) return;
                  const r = e.currentTarget.getBoundingClientRect();
                  setSigPosX(Math.round(Math.max(5, Math.min(95, ((e.clientX - r.left) / r.width) * 100))));
                  setSigPosY(Math.round(Math.max(5, Math.min(95, ((e.clientY - r.top) / r.height) * 100))));
                }}
                onPointerUp={() => {
                  draggingSigRef.current = false;
                }}
                className="max-w-full max-h-[450px] w-auto h-auto rounded shadow-xl bg-white cursor-grab active:cursor-grabbing touch-none"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 3. PDF COMPARE TOOL (Visual Pixel Diff + Side-by-Side + Text Line Diff)
 * ============================================================================ */
function PdfCompareTool() {
  const [fileA, setFileA] = useState<File | null>(null);
  const [fileB, setFileB] = useState<File | null>(null);
  const [pagesA, setPagesA] = useState(0);
  const [pagesB, setPagesB] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [viewMode, setViewMode] = useState<'diff-highlight' | 'side-by-side' | 'text-diff'>('diff-highlight');
  const [diffPct, setDiffPct] = useState(0);
  const [diffImageUrl, setDiffImageUrl] = useState('');
  const [imgAUrl, setImgAUrl] = useState('');
  const [imgBUrl, setImgBUrl] = useState('');
  const [textAdded, setTextAdded] = useState<string[]>([]);
  const [textRemoved, setTextRemoved] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [pendingSlot, setPendingSlot] = useState<{ slot: 'A' | 'B'; file: File; buf: ArrayBuffer } | null>(null);
  const [unlockErr, setUnlockErr] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const proxyARef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const proxyBRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);

  useEffect(() => {
    return () => {
      void proxyARef.current?.destroy();
      void proxyBRef.current?.destroy();
    };
  }, []);

  const loadSlot = async (slot: 'A' | 'B', f: File, bytes: Uint8Array) => {
    setError(null);
    const proxy = await openPdfProxy(bytes);
    if (slot === 'A') {
      await proxyARef.current?.destroy();
      proxyARef.current = proxy;
      setFileA(f);
      setPagesA(proxy.numPages);
    } else {
      await proxyBRef.current?.destroy();
      proxyBRef.current = proxy;
      setFileB(f);
      setPagesB(proxy.numPages);
    }
    setCurrentPage(1);
  };

  useEffect(() => {
    let cancelled = false;
    const compareActivePage = async () => {
      const pA = proxyARef.current;
      const pB = proxyBRef.current;
      if (!pA || !pB) return;

      const cA = currentPage <= pA.numPages ? (await renderProxyPageToCanvas(pA, currentPage, 1.3)).canvas : null;
      const cB = currentPage <= pB.numPages ? (await renderProxyPageToCanvas(pB, currentPage, 1.3)).canvas : null;
      if (cancelled) return;

      setImgAUrl(cA ? cA.toDataURL() : '');
      setImgBUrl(cB ? cB.toDataURL() : '');

      // Visual pixel diff highlight
      const w = Math.max(cA?.width || 1, cB?.width || 1);
      const h = Math.max(cA?.height || 1, cB?.height || 1);
      const diffCanvas = document.createElement('canvas');
      diffCanvas.width = w;
      diffCanvas.height = h;
      const dCtx = diffCanvas.getContext('2d');
      if (dCtx) {
        const tmpA = document.createElement('canvas');
        tmpA.width = w;
        tmpA.height = h;
        const ctxA = tmpA.getContext('2d')!;
        ctxA.fillStyle = '#ffffff';
        ctxA.fillRect(0, 0, w, h);
        if (cA) ctxA.drawImage(cA, 0, 0);

        const tmpB = document.createElement('canvas');
        tmpB.width = w;
        tmpB.height = h;
        const ctxB = tmpB.getContext('2d')!;
        ctxB.fillStyle = '#ffffff';
        ctxB.fillRect(0, 0, w, h);
        if (cB) ctxB.drawImage(cB, 0, 0);

        const dataA = ctxA.getImageData(0, 0, w, h).data;
        const dataB = ctxB.getImageData(0, 0, w, h).data;
        const outImg = dCtx.createImageData(w, h);
        const od = outImg.data;
        let diffPixels = 0;

        for (let i = 0; i < dataA.length; i += 4) {
          const dr = Math.abs(dataA[i] - dataB[i]);
          const dg = Math.abs(dataA[i + 1] - dataB[i + 1]);
          const db = Math.abs(dataA[i + 2] - dataB[i + 2]);
          if (dr + dg + db > 42) {
            diffPixels++;
            od[i] = 239;
            od[i + 1] = 68;
            od[i + 2] = 68;
            od[i + 3] = 255;
          } else {
            // Faded composite of Page B so user sees exact context around highlighted changes
            od[i] = Math.round(dataB[i] * 0.65 + 255 * 0.35);
            od[i + 1] = Math.round(dataB[i + 1] * 0.65 + 255 * 0.35);
            od[i + 2] = Math.round(dataB[i + 2] * 0.65 + 255 * 0.35);
            od[i + 3] = 255;
          }
        }
        dCtx.putImageData(outImg, 0, 0);
        setDiffImageUrl(diffCanvas.toDataURL());
        setDiffPct(((diffPixels / (w * h)) * 100));
      }

      // Text diff for active page
      const getLines = async (proxy: pdfjsLib.PDFDocumentProxy, pageN: number) => {
        if (pageN > proxy.numPages) return [];
        const pg = await proxy.getPage(pageN);
        const tc = await pg.getTextContent();
        return tc.items
          .map((it) => ('str' in it ? it.str.trim() : ''))
          .filter(Boolean);
      };
      const linesA = await getLines(pA, currentPage);
      const linesB = await getLines(pB, currentPage);
      if (cancelled) return;

      const setA = new Set(linesA);
      const setB = new Set(linesB);
      setTextRemoved(linesA.filter((l) => !setB.has(l)));
      setTextAdded(linesB.filter((l) => !setA.has(l)));
    };
    void compareActivePage();
    return () => {
      cancelled = true;
    };
  }, [fileA, fileB, currentPage]);

  const maxPages = Math.max(pagesA, pagesB, 1);

  return (
    <div className="space-y-4">
      <PdfUnlockModal
        open={Boolean(pendingSlot)}
        onClose={() => setPendingSlot(null)}
        error={unlockErr}
        unlocking={unlocking}
        onUnlock={async (pwd) => {
          if (!pendingSlot) return;
          setUnlocking(true);
          setUnlockErr(null);
          try {
            const { bytes } = await getDecryptedPdfBytes(pendingSlot.buf, pwd);
            const slot = pendingSlot.slot;
            const f = pendingSlot.file;
            setPendingSlot(null);
            await loadSlot(slot, f, bytes);
          } catch (err) {
            setUnlockErr(err instanceof Error ? err.message : 'Incorrect password.');
          } finally {
            setUnlocking(false);
          }
        }}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs font-bold">
            <span>Document A (Original)</span>
            {fileA && (
              <span className="text-text-muted truncate max-w-[180px]">
                {fileA.name} ({pagesA}p)
              </span>
            )}
          </div>
          <PdfDropZone
            compact
            title={fileA ? 'Replace Original PDF' : 'Drop Original PDF (A)'}
            subtitle="First version of your PDF document"
            buttonLabel={fileA ? 'Change PDF A' : 'Choose PDF A'}
            onFileSelected={(f) =>
              void preparePdfBufferWithPrompt(
                f,
                (pf, pb) => setPendingSlot({ slot: 'A', file: pf, buf: pb }),
                (rf, _rb, bytes) => void loadSlot('A', rf, bytes),
                setError
              )
            }
          />
        </div>

        <div className="bg-surface border border-border rounded-2xl p-4 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs font-bold">
            <span>Document B (Revised)</span>
            {fileB && (
              <span className="text-text-muted truncate max-w-[180px]">
                {fileB.name} ({pagesB}p)
              </span>
            )}
          </div>
          <PdfDropZone
            compact
            title={fileB ? 'Replace Revised PDF' : 'Drop Revised PDF (B)'}
            subtitle="Updated version to compare against PDF A"
            buttonLabel={fileB ? 'Change PDF B' : 'Choose PDF B'}
            onFileSelected={(f) =>
              void preparePdfBufferWithPrompt(
                f,
                (pf, pb) => setPendingSlot({ slot: 'B', file: pf, buf: pb }),
                (rf, _rb, bytes) => void loadSlot('B', rf, bytes),
                setError
              )
            }
          />
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {fileA && fileB && (
        <div className="bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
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
                Page {currentPage} / {maxPages}
              </span>
              <button
                type="button"
                disabled={currentPage >= maxPages}
                onClick={() => setCurrentPage((p) => Math.min(maxPages, p + 1))}
                className="p-1.5 rounded-lg border border-border bg-bg-secondary disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <span className="ml-2 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-bg-secondary border border-border">
                <FileDiff className="w-3 h-3 inline mr-1 text-accent" />
                Visual Diff: {diffPct.toFixed(2)}%
              </span>
            </div>

            <div className="inline-flex bg-bg-secondary border border-border rounded-xl p-0.5 text-xs font-bold">
              {[
                { id: 'diff-highlight', label: 'Visual Diff Overlay' },
                { id: 'side-by-side', label: 'Side by Side' },
                { id: 'text-diff', label: `Text Changes (${textAdded.length + textRemoved.length})` },
              ].map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setViewMode(v.id as 'diff-highlight' | 'side-by-side' | 'text-diff')}
                  className={`px-3 py-1 rounded-lg ${viewMode === v.id ? 'bg-accent text-white' : 'text-text-secondary'}`}
                >
                  {v.label}
                </button>
              ))}
            </div>
          </div>

          {viewMode === 'diff-highlight' && (
            <div className="bg-bg-secondary/70 rounded-xl p-4 flex justify-center overflow-auto max-h-[540px]">
              {diffImageUrl && <img src={diffImageUrl} alt="Visual PDF Diff" className="max-w-full max-h-[500px] rounded shadow-lg bg-white" />}
            </div>
          )}

          {viewMode === 'side-by-side' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-bg-secondary/70 rounded-xl p-4">
              <div className="space-y-1.5 text-center">
                <div className="text-xs font-bold text-text-secondary">Original (PDF A)</div>
                {imgAUrl ? (
                  <img src={imgAUrl} alt="PDF A" className="max-w-full mx-auto rounded shadow bg-white" />
                ) : (
                  <div className="p-8 text-xs text-text-muted">No page {currentPage} in Document A</div>
                )}
              </div>
              <div className="space-y-1.5 text-center">
                <div className="text-xs font-bold text-text-secondary">Revised (PDF B)</div>
                {imgBUrl ? (
                  <img src={imgBUrl} alt="PDF B" className="max-w-full mx-auto rounded shadow bg-white" />
                ) : (
                  <div className="p-8 text-xs text-text-muted">No page {currentPage} in Document B</div>
                )}
              </div>
            </div>
          )}

          {viewMode === 'text-diff' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-3.5 space-y-2">
                <div className="text-xs font-bold text-red-600">Removed / Changed in A ({textRemoved.length})</div>
                <div className="space-y-1 max-h-80 overflow-y-auto text-xs">
                  {textRemoved.length === 0 ? (
                    <span className="text-text-muted">No removed text lines on page {currentPage}.</span>
                  ) : (
                    textRemoved.map((l, idx) => (
                      <div key={idx} className="p-1.5 rounded bg-red-500/10 text-red-700 dark:text-red-300">
                        - {l}
                      </div>
                    ))
                  )}
                </div>
              </div>
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-2">
                <div className="text-xs font-bold text-emerald-600">Added / Modified in B ({textAdded.length})</div>
                <div className="space-y-1 max-h-80 overflow-y-auto text-xs">
                  {textAdded.length === 0 ? (
                    <span className="text-text-muted">No new text lines on page {currentPage}.</span>
                  ) : (
                    textAdded.map((l, idx) => (
                      <div key={idx} className="p-1.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                        + {l}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
