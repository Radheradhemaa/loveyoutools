import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Eraser,
  PenTool,
  Redo2,
  Stamp,
  Type,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import {
  type CreatorTab,
  DATE_FORMATS,
  type DateFormatId,
  INK_PRESETS,
  SCRIPT_FONTS,
  STAMP_PRESETS,
} from './types';
import {
  ensureSignatureFontsLoaded,
  generateStampPng,
  processUploadedSignature,
  renderTypedSignature,
  trimCanvasWhitespace,
} from './utils';

interface StrokePt {
  x: number;
  y: number;
  w: number;
}

interface StrokePath {
  color: string;
  points: StrokePt[];
}

export interface CreatedAssetResult {
  kind: 'signature' | 'initials' | 'stamp';
  label: string;
  dataUrl: string;
  width: number;
  height: number;
  saveToLibrary: boolean;
}

interface SignatureCreatorModalProps {
  open: boolean;
  initialTab?: CreatorTab;
  assetKind?: 'signature' | 'initials' | 'stamp';
  onClose: () => void;
  onApply: (asset: CreatedAssetResult) => void;
}

const PEN_WIDTHS = [
  { label: 'Fine', value: 3 },
  { label: 'Medium', value: 5.5 },
  { label: 'Bold', value: 9 },
];

export default function SignatureCreatorModal({
  open,
  initialTab = 'draw',
  assetKind = 'signature',
  onClose,
  onApply,
}: SignatureCreatorModalProps) {
  const [tab, setTab] = useState<CreatorTab>(initialTab);
  const [saveToLibrary, setSaveToLibrary] = useState(true);
  const [fontsReady, setFontsReady] = useState(false);

  // Draw state
  const [penColor, setPenColor] = useState('#1e3a8a');
  const [penWidth, setPenWidth] = useState(5.5);
  const [showGuide, setShowGuide] = useState(true);
  const [strokes, setStrokes] = useState<StrokePath[]>([]);
  const [redoStrokes, setRedoStrokes] = useState<StrokePath[]>([]);
  const drawCanvasRef = useRef<HTMLCanvasElement>(null);
  const activeStrokeRef = useRef<StrokePath | null>(null);
  const isDrawingRef = useRef(false);
  const lastTimeRef = useRef<number>(0);

  // Type state
  const [typedText, setTypedText] = useState(assetKind === 'initials' ? 'R.K.' : 'Rahul Kumar');
  const [selectedFontId, setSelectedFontId] = useState(SCRIPT_FONTS[0].id);
  const [typeColor, setTypeColor] = useState('#1e3a8a');
  const [typeItalic, setTypeItalic] = useState(false);
  const [typeUnderline, setTypeUnderline] = useState(false);

  // Upload state
  const [rawUploadImg, setRawUploadImg] = useState<HTMLImageElement | null>(null);
  const [uploadFileName, setUploadFileName] = useState('');
  const [removeBg, setRemoveBg] = useState(true);
  const [bgThreshold, setBgThreshold] = useState(58);
  const [inkContrast, setInkContrast] = useState(45);
  const [uploadRecolor, setUploadRecolor] = useState<'original' | string>('original');
  const [autoCropUpload, setAutoCropUpload] = useState(true);
  const [uploadPreview, setUploadPreview] = useState<{ dataUrl: string; width: number; height: number } | null>(null);
  const [uploadDragging, setUploadDragging] = useState(false);

  // Stamp state
  const [stampShape, setStampShape] = useState<'rect' | 'round'>('rect');
  const [stampTitle, setStampTitle] = useState('APPROVED');
  const [stampSubtitle, setStampSubtitle] = useState('');
  const [stampShowDate, setStampShowDate] = useState(true);
  const [stampDateFmt, setStampDateFmt] = useState<DateFormatId>('DD/MM/YYYY');
  const [stampColor, setStampColor] = useState('#047857');

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setTypedText(assetKind === 'initials' ? 'A.K.' : '');
    setStrokes([]);
    setRedoStrokes([]);
    setSaveToLibrary(true);
    void ensureSignatureFontsLoaded().then(() => setFontsReady(true));
  }, [open, initialTab, assetKind]);

  // Redraw smooth Bezier strokes on canvas
  const redrawCanvas = (list: StrokePath[], live?: StrokePath | null) => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const drawSingle = (path: StrokePath) => {
      const pts = path.points;
      if (pts.length === 0) return;
      ctx.save();
      ctx.fillStyle = path.color;
      ctx.strokeStyle = path.color;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, pts[0].w / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      for (let i = 1; i < pts.length; i++) {
        const p0 = pts[i - 1];
        const p1 = pts[i];
        const midX = (p0.x + p1.x) / 2;
        const midY = (p0.y + p1.y) / 2;
        ctx.lineWidth = (p0.w + p1.w) / 2;
        ctx.beginPath();
        if (i === 1) {
          ctx.moveTo(p0.x, p0.y);
        } else {
          const prev = pts[i - 2];
          ctx.moveTo((prev.x + p0.x) / 2, (prev.y + p0.y) / 2);
        }
        ctx.quadraticCurveTo(p0.x, p0.y, midX, midY);
        ctx.stroke();
      }
      ctx.restore();
    };

    for (const s of list) drawSingle(s);
    if (live) drawSingle(live);
  };

  useEffect(() => {
    if (open && tab === 'draw') {
      redrawCanvas(strokes);
    }
  }, [open, tab, strokes]);

  // Process uploaded image whenever cleanup controls change
  useEffect(() => {
    if (!rawUploadImg) {
      setUploadPreview(null);
      return;
    }
    const res = processUploadedSignature(rawUploadImg, {
      removeBg,
      threshold: bgThreshold,
      contrast: inkContrast,
      recolor: uploadRecolor,
      autoCrop: autoCropUpload,
    });
    setUploadPreview(res);
  }, [rawUploadImg, removeBg, bgThreshold, inkContrast, uploadRecolor, autoCropUpload]);

  if (!open) return null;

  const getPadPoint = (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const canvas = drawCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  const handlePadDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture failures
    }
    const pt = getPadPoint(e);
    lastTimeRef.current = performance.now();
    const stroke: StrokePath = {
      color: penColor,
      points: [{ x: pt.x, y: pt.y, w: penWidth }],
    };
    activeStrokeRef.current = stroke;
    isDrawingRef.current = true;
    setRedoStrokes([]);
    redrawCanvas(strokes, stroke);
  };

  const handlePadMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    const pt = getPadPoint(e);
    const pts = activeStrokeRef.current.points;
    const prev = pts[pts.length - 1];
    const now = performance.now();
    const dt = Math.max(4, now - lastTimeRef.current);
    const dist = Math.hypot(pt.x - prev.x, pt.y - prev.y);
    if (dist < 1.5) return;

    // Gentle velocity-based natural ink variation
    const speed = dist / dt; // px/ms
    const targetW = Math.max(penWidth * 0.62, Math.min(penWidth * 1.18, penWidth * (1.15 - speed * 0.35)));
    const smoothW = prev.w * 0.65 + targetW * 0.35;

    pts.push({ x: pt.x, y: pt.y, w: smoothW });
    lastTimeRef.current = now;
    redrawCanvas(strokes, activeStrokeRef.current);
  };

  const handlePadUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    try {
      if (drawCanvasRef.current?.hasPointerCapture(e.pointerId)) {
        drawCanvasRef.current.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    if (activeStrokeRef.current && activeStrokeRef.current.points.length > 0) {
      const committed = activeStrokeRef.current;
      activeStrokeRef.current = null;
      setStrokes((prev) => [...prev, committed]);
    }
  };

  const loadUploadFile = (file: File | undefined | null) => {
    if (!file || !file.type.startsWith('image/')) return;
    setUploadFileName(file.name.replace(/\.[^.]+$/, ''));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setRawUploadImg(img);
      URL.revokeObjectURL(url);
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  };

  const handleConfirm = () => {
    if (tab === 'draw') {
      const canvas = drawCanvasRef.current;
      if (!canvas || strokes.length === 0) return;
      const trimmed = trimCanvasWhitespace(canvas, 14);
      if (!trimmed) return;
      onApply({
        kind: assetKind === 'initials' ? 'initials' : 'signature',
        label: assetKind === 'initials' ? 'Drawn Initials' : 'Drawn Signature',
        dataUrl: trimmed.canvas.toDataURL('image/png'),
        width: trimmed.width,
        height: trimmed.height,
        saveToLibrary,
      });
      return;
    }

    if (tab === 'type') {
      const font = SCRIPT_FONTS.find((f) => f.id === selectedFontId) ?? SCRIPT_FONTS[0];
      const rendered = renderTypedSignature({
        text: typedText,
        fontFamily: font.family,
        fontWeight: font.weight,
        color: typeColor,
        italic: typeItalic,
        underline: typeUnderline,
      });
      if (!rendered) return;
      onApply({
        kind: assetKind === 'initials' ? 'initials' : 'signature',
        label: typedText.trim() || 'Typed Signature',
        dataUrl: rendered.dataUrl,
        width: rendered.width,
        height: rendered.height,
        saveToLibrary,
      });
      return;
    }

    if (tab === 'upload') {
      if (!uploadPreview) return;
      onApply({
        kind: assetKind === 'stamp' ? 'stamp' : assetKind === 'initials' ? 'initials' : 'signature',
        label: uploadFileName || 'Uploaded Signature',
        dataUrl: uploadPreview.dataUrl,
        width: uploadPreview.width,
        height: uploadPreview.height,
        saveToLibrary,
      });
      return;
    }

    // Stamp tab
    const stamp = generateStampPng({
      shape: stampShape,
      title: stampTitle,
      subtitle: stampSubtitle,
      showDate: stampShowDate,
      dateFormat: stampDateFmt,
      color: stampColor,
    });
    onApply({
      kind: 'stamp',
      label: `${stampTitle.trim() || 'APPROVED'} Stamp`,
      dataUrl: stamp.dataUrl,
      width: stamp.width,
      height: stamp.height,
      saveToLibrary,
    });
  };

  const canApply =
    tab === 'draw'
      ? strokes.length > 0
      : tab === 'type'
        ? typedText.trim().length > 0
        : tab === 'upload'
          ? Boolean(uploadPreview)
          : stampTitle.trim().length > 0;

  const stampLivePreview =
    tab === 'stamp'
      ? generateStampPng({
          shape: stampShape,
          title: stampTitle,
          subtitle: stampSubtitle,
          showDate: stampShowDate,
          dateFormat: stampDateFmt,
          color: stampColor,
        })
      : null;

  const activeFont = SCRIPT_FONTS.find((f) => f.id === selectedFontId) ?? SCRIPT_FONTS[0];

  const headingLabel =
    tab === 'stamp'
      ? 'Create Official Stamp'
      : assetKind === 'initials'
        ? 'Create Initials'
        : 'Create Signature';

  return (
    <div
      className="fixed inset-0 z-[130] bg-black/65 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={headingLabel}
      onClick={onClose}
    >
      <div
        className="bg-surface border border-border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border shrink-0">
          <h3 className="text-sm sm:text-base font-bold text-text-primary flex items-center gap-2">
            <PenTool className="w-4 h-4 text-accent" />
            {headingLabel}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close creator"
            className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-secondary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-4 gap-1 px-4 pt-3 shrink-0">
          {(
            [
              { id: 'draw', label: 'Draw', icon: PenTool },
              { id: 'type', label: 'Type', icon: Type },
              { id: 'upload', label: 'Upload', icon: Upload },
              { id: 'stamp', label: 'Stamp', icon: Stamp },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`py-2 px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? 'border-accent bg-accent/10 text-accent'
                    : 'border-border bg-bg-secondary/50 text-text-secondary hover:text-text-primary'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {tab === 'draw' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {INK_PRESETS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      title={c.label}
                      onClick={() => setPenColor(c.hex)}
                      style={{ backgroundColor: c.hex }}
                      className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform ${
                        penColor === c.hex ? 'border-accent scale-110 ring-2 ring-accent/30' : 'border-white shadow-xs'
                      }`}
                    />
                  ))}
                  <input
                    type="color"
                    value={penColor}
                    onChange={(e) => setPenColor(e.target.value)}
                    title="Custom ink color"
                    className="w-6 h-6 rounded-full border border-border cursor-pointer p-0 bg-transparent overflow-hidden"
                  />
                </div>

                <div className="flex items-center gap-1">
                  {PEN_WIDTHS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setPenWidth(p.value)}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                        penWidth === p.value
                          ? 'bg-accent text-white border-accent'
                          : 'bg-bg-secondary text-text-secondary border-border hover:text-text-primary'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative rounded-xl border-2 border-dashed border-slate-300 bg-white overflow-hidden">
                {showGuide && (
                  <div className="pointer-events-none absolute left-8 right-8 bottom-9 border-b border-slate-300 flex items-end">
                    <span className="text-[11px] text-slate-300 font-semibold mb-1 select-none">✕</span>
                  </div>
                )}
                <canvas
                  ref={drawCanvasRef}
                  width={900}
                  height={300}
                  onPointerDown={handlePadDown}
                  onPointerMove={handlePadMove}
                  onPointerUp={handlePadUp}
                  onPointerCancel={handlePadUp}
                  className="w-full h-44 sm:h-52 block touch-none cursor-crosshair"
                />
                {strokes.length === 0 && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                    Sign smoothly with mouse, trackpad, stylus, or finger
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={strokes.length === 0}
                    onClick={() => {
                      const last = strokes[strokes.length - 1];
                      setStrokes((prev) => prev.slice(0, -1));
                      if (last) setRedoStrokes((prev) => [...prev, last]);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-bg-secondary text-xs font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    <Undo2 className="w-3.5 h-3.5" /> Undo
                  </button>
                  <button
                    type="button"
                    disabled={redoStrokes.length === 0}
                    onClick={() => {
                      const next = redoStrokes[redoStrokes.length - 1];
                      setRedoStrokes((prev) => prev.slice(0, -1));
                      if (next) setStrokes((prev) => [...prev, next]);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-bg-secondary text-xs font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    <Redo2 className="w-3.5 h-3.5" /> Redo
                  </button>
                  <button
                    type="button"
                    disabled={strokes.length === 0}
                    onClick={() => {
                      setStrokes([]);
                      setRedoStrokes([]);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-bg-secondary text-xs font-semibold text-red-600 disabled:opacity-40 cursor-pointer"
                  >
                    <Eraser className="w-3.5 h-3.5" /> Clear
                  </button>
                </div>

                <label className="inline-flex items-center gap-1.5 text-xs text-text-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showGuide}
                    onChange={(e) => setShowGuide(e.target.checked)}
                    className="accent-accent w-3.5 h-3.5"
                  />
                  Guideline
                </label>
              </div>
            </div>
          )}

          {tab === 'type' && (
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={typedText}
                  onChange={(e) => setTypedText(e.target.value)}
                  placeholder={assetKind === 'initials' ? 'Type initials (e.g. R.K.)' : 'Type your full name...'}
                  className="fi flex-1 text-sm font-semibold"
                  autoFocus
                />
                <div className="flex items-center gap-1.5 shrink-0">
                  {INK_PRESETS.slice(0, 4).map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      title={c.label}
                      onClick={() => setTypeColor(c.hex)}
                      style={{ backgroundColor: c.hex }}
                      className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                        typeColor === c.hex ? 'border-accent scale-110' : 'border-white shadow-xs'
                      }`}
                    />
                  ))}
                  <input
                    type="color"
                    value={typeColor}
                    onChange={(e) => setTypeColor(e.target.value)}
                    className="w-6 h-6 rounded-full border border-border cursor-pointer p-0"
                  />
                </div>
              </div>

              {/* Live Large Preview */}
              <div className="rounded-xl border border-dashed border-slate-300 bg-white min-h-[108px] px-4 py-3 flex items-center justify-center overflow-hidden">
                <span
                  style={{
                    fontFamily: activeFont.family,
                    fontWeight: activeFont.weight ?? 400,
                    fontStyle: typeItalic ? 'italic' : 'normal',
                    color: typeColor,
                    textDecoration: typeUnderline ? 'underline' : 'none',
                    textUnderlineOffset: '6px',
                  }}
                  className="text-4xl sm:text-5xl text-center leading-tight break-words max-w-full"
                >
                  {typedText.trim() || 'Your Signature'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={typeItalic}
                      onChange={(e) => setTypeItalic(e.target.checked)}
                      className="accent-accent w-3.5 h-3.5"
                    />
                    Slant
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={typeUnderline}
                      onChange={(e) => setTypeUnderline(e.target.checked)}
                      className="accent-accent w-3.5 h-3.5"
                    />
                    Underline flourish
                  </label>
                </div>
                {!fontsReady && <span className="text-[11px] text-text-muted">Loading script fonts...</span>}
              </div>

              {/* Script font choices */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {SCRIPT_FONTS.map((f) => {
                  const selected = selectedFontId === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSelectedFontId(f.id)}
                      className={`p-2 rounded-xl border text-center bg-white transition-all cursor-pointer overflow-hidden ${
                        selected ? 'border-accent ring-2 ring-accent/25' : 'border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <div
                        style={{
                          fontFamily: f.family,
                          fontWeight: f.weight ?? 400,
                          color: typeColor,
                        }}
                        className="text-xl leading-none truncate py-1"
                      >
                        {typedText.trim().slice(0, 14) || 'Signature'}
                      </div>
                      <div className="text-[10px] font-semibold text-slate-500 mt-1 truncate">{f.label}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'upload' && (
            <div className="space-y-3">
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setUploadDragging(true);
                }}
                onDragLeave={() => setUploadDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setUploadDragging(false);
                  loadUploadFile(e.dataTransfer.files?.[0]);
                }}
                className={`block border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-colors ${
                  uploadDragging ? 'border-accent bg-accent/10' : 'border-border hover:border-accent/60 bg-bg-secondary/30'
                }`}
              >
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    loadUploadFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                <Upload className="w-5 h-5 text-accent mx-auto mb-1" />
                <div className="text-xs font-bold">
                  {rawUploadImg ? `Replace "${uploadFileName}"` : 'Upload Photo of Signature or Official Stamp'}
                </div>
                <div className="text-[11px] text-text-muted">PNG, JPG, WebP — phone photos supported</div>
              </label>

              {uploadPreview && (
                <>
                  <div
                    className="rounded-xl border border-border p-4 flex items-center justify-center min-h-[140px] max-h-[200px] overflow-hidden"
                    style={{
                      backgroundImage:
                        'linear-gradient(45deg, #e5e7eb 25%, transparent 25%), linear-gradient(-45deg, #e5e7eb 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e5e7eb 75%), linear-gradient(-45deg, transparent 75%, #e5e7eb 75%)',
                      backgroundSize: '16px 16px',
                      backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                      backgroundColor: '#ffffff',
                    }}
                  >
                    <img
                      src={uploadPreview.dataUrl}
                      alt="Processed signature preview"
                      className="max-h-[155px] max-w-full object-contain"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-bg-secondary/35 border border-border rounded-xl p-3 text-xs">
                    <label className="flex items-center justify-between font-semibold cursor-pointer">
                      <span>Remove Paper Background</span>
                      <input
                        type="checkbox"
                        checked={removeBg}
                        onChange={(e) => setRemoveBg(e.target.checked)}
                        className="accent-accent w-4 h-4"
                      />
                    </label>

                    <label className="flex items-center justify-between font-semibold cursor-pointer">
                      <span>Auto-Crop Empty Margins</span>
                      <input
                        type="checkbox"
                        checked={autoCropUpload}
                        onChange={(e) => setAutoCropUpload(e.target.checked)}
                        className="accent-accent w-4 h-4"
                      />
                    </label>

                    {removeBg && (
                      <>
                        <label className="space-y-1">
                          <div className="flex justify-between">
                            <span className="font-semibold">Background Cleanup</span>
                            <span className="text-text-muted">{bgThreshold}%</span>
                          </div>
                          <input
                            type="range"
                            min={10}
                            max={95}
                            value={bgThreshold}
                            onChange={(e) => setBgThreshold(Number(e.target.value))}
                            className="w-full accent-accent"
                          />
                        </label>

                        <label className="space-y-1">
                          <div className="flex justify-between">
                            <span className="font-semibold">Ink Contrast</span>
                            <span className="text-text-muted">{inkContrast}%</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={inkContrast}
                            onChange={(e) => setInkContrast(Number(e.target.value))}
                            className="w-full accent-accent"
                          />
                        </label>
                      </>
                    )}

                    <div className="sm:col-span-2 flex flex-wrap items-center gap-2 pt-0.5">
                      <span className="font-semibold">Ink Color:</span>
                      <button
                        type="button"
                        onClick={() => setUploadRecolor('original')}
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold cursor-pointer ${
                          uploadRecolor === 'original' ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-surface'
                        }`}
                      >
                        Original
                      </button>
                      {INK_PRESETS.slice(0, 4).map((c) => (
                        <button
                          key={c.hex}
                          type="button"
                          onClick={() => setUploadRecolor(c.hex)}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold cursor-pointer ${
                            uploadRecolor === c.hex ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-surface'
                          }`}
                        >
                          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.hex }} />
                          {c.label.split(' ')[0]}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'stamp' && (
            <div className="space-y-3">
              {/* Preset pills */}
              <div className="flex flex-wrap gap-1.5">
                {STAMP_PRESETS.map((p) => (
                  <button
                    key={p.title}
                    type="button"
                    onClick={() => {
                      setStampTitle(p.title);
                      setStampColor(p.color);
                    }}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      stampTitle.toUpperCase() === p.title
                        ? 'border-accent bg-accent/10 text-accent'
                        : 'border-border bg-bg-secondary hover:bg-surface'
                    }`}
                  >
                    {p.title}
                  </button>
                ))}
              </div>

              {/* Preview */}
              {stampLivePreview && (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-3 flex items-center justify-center min-h-[126px]">
                  <img
                    src={stampLivePreview.dataUrl}
                    alt="Stamp preview"
                    className={stampShape === 'round' ? 'h-28 w-28 object-contain' : 'max-h-24 max-w-full object-contain'}
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="font-semibold">Stamp Text</span>
                  <input
                    type="text"
                    value={stampTitle}
                    onChange={(e) => setStampTitle(e.target.value)}
                    placeholder="APPROVED"
                    className="fi w-full text-xs font-bold uppercase"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-semibold">Subtitle / Dept (Optional)</span>
                  <input
                    type="text"
                    value={stampSubtitle}
                    onChange={(e) => setStampSubtitle(e.target.value)}
                    placeholder="e.g. ACCOUNTS DEPT"
                    className="fi w-full text-xs"
                  />
                </label>

                <div className="flex items-center gap-2">
                  <span className="font-semibold">Shape:</span>
                  <button
                    type="button"
                    onClick={() => setStampShape('rect')}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      stampShape === 'rect' ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary'
                    }`}
                  >
                    Rectangle
                  </button>
                  <button
                    type="button"
                    onClick={() => setStampShape('round')}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      stampShape === 'round' ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary'
                    }`}
                  >
                    Round Seal
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="font-semibold">Color:</span>
                  {['#047857', '#1e3a8a', '#b91c1c', '#b45309', '#4338ca'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setStampColor(c)}
                      style={{ backgroundColor: c }}
                      className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                        stampColor === c ? 'border-slate-900 scale-110' : 'border-white shadow-xs'
                      }`}
                    />
                  ))}
                  <input
                    type="color"
                    value={stampColor}
                    onChange={(e) => setStampColor(e.target.value)}
                    className="w-6 h-6 rounded border border-border cursor-pointer p-0"
                  />
                </div>

                <label className="flex items-center justify-between font-semibold cursor-pointer">
                  <span>Include Today&apos;s Date</span>
                  <input
                    type="checkbox"
                    checked={stampShowDate}
                    onChange={(e) => setStampShowDate(e.target.checked)}
                    className="accent-accent w-4 h-4"
                  />
                </label>

                {stampShowDate && (
                  <select
                    value={stampDateFmt}
                    onChange={(e) => setStampDateFmt(e.target.value as DateFormatId)}
                    className="fi text-xs py-1"
                  >
                    {DATE_FORMATS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label} ({f.example})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-border bg-bg-secondary/25 shrink-0">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={saveToLibrary}
              onChange={(e) => setSaveToLibrary(e.target.checked)}
              className="accent-accent w-4 h-4"
            />
            Save for quick reuse
          </label>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-border bg-surface hover:bg-bg-secondary text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canApply}
              onClick={handleConfirm}
              className="btn bp px-4 py-2 text-xs gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              Place on PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
