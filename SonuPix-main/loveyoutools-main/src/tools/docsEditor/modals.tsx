import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Check,
  Upload,
  Link2,
  RotateCcw,
  Trash2,
  History,
  BarChart3,
  LayoutTemplate,
  Settings2,
  PenTool,
  Smile,
  Clock,
  FileText,
  BookOpen,
} from 'lucide-react';
import {
  DOC_TEMPLATES,
  MARGIN_PRESETS,
  PAGE_BG_OPTIONS,
  PAGE_SPECS,
  type DocSettings,
  type DocSnapshot,
  type DocTemplate,
  type MarginPresetId,
  type PageNumPos,
  type PageOrientation,
  type PageSizeId,
} from './types';
import { type DocumentStats } from './sanitize';

function ModalShell({
  title,
  icon,
  onClose,
  maxWidth = 'max-w-lg',
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  onClose: () => void;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className={`w-full ${maxWidth} max-h-[88vh] flex flex-col bg-surface border border-border rounded-2xl shadow-2xl overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-bg-secondary/60">
          <div className="flex items-center gap-2 font-bold text-sm text-text-primary">
            {icon}
            <span>{title}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-surface border border-transparent hover:border-border transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
}

/* ------------------------------ Page Setup ------------------------------- */

export function PageSetupModal({
  settings,
  onChange,
  onClose,
}: {
  settings: DocSettings;
  onChange: (patch: Partial<DocSettings>) => void;
  onClose: () => void;
}) {
  const applyMarginPreset = (preset: MarginPresetId) => {
    if (preset === 'custom') {
      onChange({ marginPreset: 'custom' });
      return;
    }
    const p = MARGIN_PRESETS[preset];
    onChange({
      marginPreset: preset,
      marginTopMm: p.top,
      marginRightMm: p.right,
      marginBottomMm: p.bottom,
      marginLeftMm: p.left,
    });
  };

  return (
    <ModalShell
      title="Page Setup, Headers & Watermark"
      icon={<Settings2 className="w-4 h-4 text-accent" />}
      onClose={onClose}
      maxWidth="max-w-xl"
    >
      <div className="space-y-5 text-xs">
        {/* Paper Size & Orientation */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold text-text-secondary mb-1.5">Paper Size</label>
            <select
              value={settings.pageSize}
              onChange={(e) => onChange({ pageSize: e.target.value as PageSizeId })}
              className="w-full h-9 px-2.5 rounded-lg bg-bg-secondary border border-border font-medium"
            >
              {(Object.keys(PAGE_SPECS) as PageSizeId[]).map((id) => (
                <option key={id} value={id}>
                  {PAGE_SPECS[id].label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-text-secondary mb-1.5">Orientation</label>
            <div className="grid grid-cols-2 gap-2">
              {(['portrait', 'landscape'] as PageOrientation[]).map((o) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => onChange({ orientation: o })}
                  className={`h-9 rounded-lg border font-semibold capitalize transition-colors ${
                    settings.orientation === o
                      ? 'bg-accent text-white border-accent'
                      : 'bg-bg-secondary border-border hover:border-accent/50'
                  }`}
                >
                  {o}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Margins */}
        <div>
          <label className="block font-semibold text-text-secondary mb-1.5">Margins</label>
          <div className="flex flex-wrap gap-1.5 mb-2.5">
            {(Object.keys(MARGIN_PRESETS) as Exclude<MarginPresetId, 'custom'>[]).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => applyMarginPreset(id)}
                className={`px-2.5 py-1.5 rounded-lg border font-semibold transition-colors ${
                  settings.marginPreset === id
                    ? 'bg-accent text-white border-accent'
                    : 'bg-bg-secondary border-border hover:border-accent/50'
                }`}
              >
                {MARGIN_PRESETS[id].label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                ['marginTopMm', 'Top (mm)'],
                ['marginRightMm', 'Right (mm)'],
                ['marginBottomMm', 'Bottom (mm)'],
                ['marginLeftMm', 'Left (mm)'],
              ] as const
            ).map(([key, label]) => (
              <div key={key}>
                <span className="block text-[11px] text-text-muted mb-1">{label}</span>
                <input
                  type="number"
                  min={5}
                  max={60}
                  step={1}
                  value={settings[key]}
                  onChange={(e) =>
                    onChange({
                      marginPreset: 'custom',
                      [key]: Math.max(5, Math.min(60, Number(e.target.value) || 5)),
                    })
                  }
                  className="w-full h-8 px-2 rounded-lg bg-bg-secondary border border-border font-mono"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Page Color */}
        <div>
          <label className="block font-semibold text-text-secondary mb-1.5">Page Color</label>
          <div className="flex flex-wrap gap-2">
            {PAGE_BG_OPTIONS.map((bg) => (
              <button
                key={bg.value}
                type="button"
                onClick={() => onChange({ pageBg: bg.value })}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-medium ${
                  settings.pageBg === bg.value ? 'border-accent ring-1 ring-accent' : 'border-border'
                }`}
              >
                <span
                  className="w-4 h-4 rounded-full border border-black/15"
                  style={{ backgroundColor: bg.value }}
                />
                {bg.label}
              </button>
            ))}
          </div>
        </div>

        {/* Header & Footer */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border">
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={settings.showHeader}
                onChange={(e) => onChange({ showHeader: e.target.checked })}
                className="accent-accent"
              />
              Show Header
            </label>
            <input
              type="text"
              placeholder="e.g. Company Confidential"
              value={settings.headerText}
              onChange={(e) => onChange({ headerText: e.target.value, showHeader: true })}
              className="w-full h-8 px-2.5 rounded-lg bg-bg-secondary border border-border"
            />
          </div>
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={settings.showFooter}
                onChange={(e) => onChange({ showFooter: e.target.checked })}
                className="accent-accent"
              />
              Show Footer
            </label>
            <input
              type="text"
              placeholder="e.g. © 2026 My Organization"
              value={settings.footerText}
              onChange={(e) => onChange({ footerText: e.target.value, showFooter: true })}
              className="w-full h-8 px-2.5 rounded-lg bg-bg-secondary border border-border"
            />
          </div>
        </div>

        {/* Page Numbers */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
          <label className="flex items-center gap-2 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={settings.showPageNumbers}
              onChange={(e) => onChange({ showPageNumbers: e.target.checked })}
              className="accent-accent"
            />
            Show Page Numbers (PDF / DOCX)
          </label>
          <div className="flex items-center gap-1">
            {(['left', 'center', 'right'] as PageNumPos[]).map((pos) => (
              <button
                key={pos}
                type="button"
                onClick={() => onChange({ pageNumberPosition: pos })}
                className={`px-2.5 py-1 rounded border capitalize font-semibold ${
                  settings.pageNumberPosition === pos
                    ? 'bg-accent text-white border-accent'
                    : 'bg-bg-secondary border-border'
                }`}
              >
                {pos}
              </button>
            ))}
          </div>
        </div>

        {/* Watermark */}
        <div className="space-y-2 pt-2 border-t border-border">
          <label className="flex items-center gap-2 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={settings.showWatermark}
              onChange={(e) => onChange({ showWatermark: e.target.checked })}
              className="accent-accent"
            />
            Diagonal Watermark
          </label>
          {settings.showWatermark && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={settings.watermarkText}
                onChange={(e) => onChange({ watermarkText: e.target.value })}
                placeholder="DRAFT / CONFIDENTIAL"
                className="h-8 px-2.5 rounded-lg bg-bg-secondary border border-border"
              />
              <div>
                <div className="flex justify-between text-[11px] text-text-muted mb-1">
                  <span>Opacity</span>
                  <span className="font-mono">{Math.round(settings.watermarkOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.04}
                  max={0.28}
                  step={0.02}
                  value={settings.watermarkOpacity}
                  onChange={(e) => onChange({ watermarkOpacity: Number(e.target.value) })}
                  className="w-full accent-accent"
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end pt-2 border-t border-border">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-accent text-white font-bold hover:opacity-90 flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" /> Done
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

/* ------------------------------- Templates ------------------------------- */

export function TemplatesModal({
  onSelect,
  onClose,
}: {
  onSelect: (tpl: DocTemplate, mode: 'replace' | 'new') => void;
  onClose: () => void;
}) {
  return (
    <ModalShell
      title="Document Templates"
      icon={<LayoutTemplate className="w-4 h-4 text-accent" />}
      onClose={onClose}
      maxWidth="max-w-3xl"
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {DOC_TEMPLATES.map((tpl) => (
          <div
            key={tpl.id}
            className="flex flex-col justify-between p-3.5 rounded-xl border border-border bg-bg-secondary/40 hover:border-accent/60 transition-colors"
          >
            <div>
              <span className="inline-block px-2 py-0.5 rounded-full bg-accent/10 text-accent text-[10px] font-bold mb-2">
                {tpl.category}
              </span>
              <h4 className="font-bold text-sm text-text-primary mb-1">{tpl.name}</h4>
              <p className="text-xs text-text-muted leading-relaxed mb-3">{tpl.description}</p>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onSelect(tpl, 'new');
                  onClose();
                }}
                className="flex-1 py-1.5 rounded-lg bg-accent text-white text-xs font-bold hover:opacity-90"
              >
                New Doc
              </button>
              <button
                type="button"
                onClick={() => {
                  onSelect(tpl, 'replace');
                  onClose();
                }}
                className="px-2.5 py-1.5 rounded-lg bg-surface border border-border text-xs font-semibold hover:border-accent"
              >
                Replace
              </button>
            </div>
          </div>
        ))}
      </div>
    </ModalShell>
  );
}

/* ----------------------------- Insert Image ------------------------------ */

export function InsertImageModal({
  onInsert,
  onClose,
}: {
  onInsert: (opts: { src: string; alt: string; widthPct: number; align: 'left' | 'center' | 'right' }) => void;
  onClose: () => void;
}) {
  const [src, setSrc] = useState('');
  const [alt, setAlt] = useState('');
  const [widthPct, setWidthPct] = useState(65);
  const [align, setAlign] = useState<'left' | 'center' | 'right'>('center');
  const [error, setError] = useState<string | null>(null);

  const handleFile = (file: File | undefined) => {
    if (!file || !file.type.startsWith('image/')) {
      setError('Please pick a valid image file (PNG, JPG, WebP, GIF).');
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSrc(reader.result);
        if (!alt) setAlt(file.name.replace(/\.[^.]+$/, ''));
      }
    };
    reader.readAsDataURL(file);
  };

  const submit = () => {
    const clean = src.trim();
    if (!clean) {
      setError('Upload an image or paste a valid image URL.');
      return;
    }
    if (!/^(https?:|data:image\/)/i.test(clean)) {
      setError('URL must start with https:// or be an uploaded image.');
      return;
    }
    onInsert({ src: clean, alt: alt.trim() || 'Document image', widthPct, align });
    onClose();
  };

  return (
    <ModalShell title="Insert Image" icon={<Upload className="w-4 h-4 text-accent" />} onClose={onClose}>
      <div className="space-y-3 text-xs">
        <label className="flex flex-col items-center justify-center gap-1.5 border-2 border-dashed border-border hover:border-accent rounded-xl p-4 cursor-pointer bg-bg-secondary/40 transition-colors">
          <Upload className="w-5 h-5 text-accent" />
          <span className="font-semibold text-text-primary">Click to upload image from computer</span>
          <span className="text-[11px] text-text-muted">PNG, JPG, WebP, or GIF</span>
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
        </label>

        <div>
          <label className="block font-semibold text-text-secondary mb-1">Or paste Image URL</label>
          <input
            type="url"
            value={src.startsWith('data:') ? '' : src}
            placeholder="https://example.com/photo.jpg"
            onChange={(e) => {
              setError(null);
              setSrc(e.target.value);
            }}
            className="w-full h-9 px-2.5 rounded-lg bg-bg-secondary border border-border"
          />
        </div>

        {src && (
          <div className="p-2 rounded-lg bg-bg-secondary border border-border flex justify-center">
            <img src={src} alt={alt || 'Preview'} className="max-h-36 object-contain rounded" />
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold text-text-secondary mb-1">Alt Text</label>
            <input
              type="text"
              value={alt}
              onChange={(e) => setAlt(e.target.value)}
              placeholder="Image description"
              className="w-full h-8 px-2 rounded-lg bg-bg-secondary border border-border"
            />
          </div>
          <div>
            <label className="block font-semibold text-text-secondary mb-1">Width ({widthPct}%)</label>
            <input
              type="range"
              min={15}
              max={100}
              step={5}
              value={widthPct}
              onChange={(e) => setWidthPct(Number(e.target.value))}
              className="w-full accent-accent mt-2"
            />
          </div>
        </div>

        <div>
          <label className="block font-semibold text-text-secondary mb-1">Alignment</label>
          <div className="grid grid-cols-3 gap-2">
            {(['left', 'center', 'right'] as const).map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => setAlign(a)}
                className={`py-1.5 rounded-lg border font-semibold capitalize ${
                  align === a ? 'bg-accent text-white border-accent' : 'bg-bg-secondary border-border'
                }`}
              >
                {a}
              </button>
            ))}
          </div>
        </div>

        {error && <p className="text-red-500 font-medium">{error}</p>}

        <div className="flex justify-end gap-2 pt-2 border-t border-border">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg border border-border font-semibold">
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            className="px-4 py-1.5 rounded-lg bg-accent text-white font-bold hover:opacity-90"
          >
            Insert Image
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

/* ------------------------------ Insert Link ------------------------------ */

export function InsertLinkModal({
  initialText,
  onInsert,
  onClose,
}: {
  initialText: string;
  onInsert: (text: string, url: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(initialText);
  const [url, setUrl] = useState('https://');
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const cleanUrl = url.trim();
    if (!cleanUrl || !/^(https?:\/\/|mailto:)/i.test(cleanUrl)) {
      setError('Please enter a valid URL starting with https://, http://, or mailto:');
      return;
    }
    onInsert(text.trim() || cleanUrl, cleanUrl);
    onClose();
  };

  return (
    <ModalShell title="Insert Hyperlink" icon={<Link2 className="w-4 h-4 text-accent" />} onClose={onClose} maxWidth="max-w-md">
      <div className="space-y-3 text-xs">
        <div>
          <label className="block font-semibold text-text-secondary mb-1">Display Text</label>
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Link text"
            className="w-full h-9 px-2.5 rounded-lg bg-bg-secondary border border-border"
          />
        </div>
        <div>
          <label className="block font-semibold text-text-secondary mb-1">URL</label>
          <input
            type="url"
            value={url}
            onChange={(e) => {
              setError(null);
              setUrl(e.target.value);
            }}
            placeholder="https://example.com"
            className="w-full h-9 px-2.5 rounded-lg bg-bg-secondary border border-border"
            autoFocus
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
        </div>
        {error && <p className="text-red-500 font-medium">{error}</p>}
        <div className="flex justify-end gap-2 pt-2 border-t border-border">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg border border-border font-semibold">
            Cancel
          </button>
          <button type="button" onClick={submit} className="px-4 py-1.5 rounded-lg bg-accent text-white font-bold">
            Insert Link
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

/* ----------------------------- Signature Pad ----------------------------- */

export function SignaturePadModal({
  onInsert,
  onClose,
}: {
  onInsert: (dataUrl: string) => void;
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const [inkColor, setInkColor] = useState('#1e3a8a');
  const [inkWidth, setInkWidth] = useState(3);
  const [hasInk, setHasInk] = useState(false);

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * e.currentTarget.width,
      y: ((e.clientY - rect.top) / rect.height) * e.currentTarget.height,
    };
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const p = getPos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = inkWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    setHasInk(true);
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const p = getPos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };

  const onUp = () => {
    drawingRef.current = false;
  };

  const clear = () => {
    const c = canvasRef.current;
    if (!c) return;
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    setHasInk(false);
  };

  const save = () => {
    const c = canvasRef.current;
    if (!c || !hasInk) return;
    onInsert(c.toDataURL('image/png'));
    onClose();
  };

  return (
    <ModalShell title="Draw & Insert Signature" icon={<PenTool className="w-4 h-4 text-accent" />} onClose={onClose}>
      <div className="space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {['#111827', '#1e3a8a', '#0f766e', '#991b1b'].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setInkColor(c)}
                className={`w-6 h-6 rounded-full border-2 ${inkColor === c ? 'border-accent scale-110' : 'border-transparent'}`}
                style={{ backgroundColor: c }}
                aria-label={`Ink color ${c}`}
              />
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-text-muted">Pen:</span>
            {[2, 3, 5].map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setInkWidth(w)}
                className={`px-2 py-0.5 rounded border font-semibold ${
                  inkWidth === w ? 'bg-accent text-white border-accent' : 'bg-bg-secondary border-border'
                }`}
              >
                {w}px
              </button>
            ))}
          </div>
        </div>
        <div className="rounded-xl border-2 border-dashed border-border bg-white overflow-hidden">
          <canvas
            ref={canvasRef}
            width={560}
            height={180}
            className="w-full h-40 touch-none cursor-crosshair"
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          />
        </div>
        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            onClick={clear}
            className="px-3 py-1.5 rounded-lg border border-border font-semibold flex items-center gap-1 hover:border-accent"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Clear
          </button>
          <button
            type="button"
            disabled={!hasInk}
            onClick={save}
            className="px-4 py-1.5 rounded-lg bg-accent text-white font-bold disabled:opacity-40"
          >
            Insert Signature
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

/* --------------------------- Symbols & Emojis ---------------------------- */

const SYMBOL_GROUPS = [
  {
    label: 'Common Symbols & Legal',
    items: ['©', '®', '™', '§', '¶', '†', '‡', '•', '–', '—', '…', '°', '№', '✓', '✔', '✕', '★', '☆'],
  },
  {
    label: 'Currency & Math',
    items: ['₹', '$', '€', '£', '¥', '¢', '±', '×', '÷', '≠', '≈', '≤', '≥', '∞', '√', 'π', '∑', '½', '¼', '¾', '%'],
  },
  {
    label: 'Arrows & Marks',
    items: ['→', '←', '↑', '↓', '↔', '⇒', '⇔', '➜', '▸', '▪', '◆', '○', '●', '☐', '☑', '☒'],
  },
  {
    label: 'Document Emojis',
    items: ['📌', '📎', '✅', '⚠️', 'ℹ️', '💡', '🔥', '⭐', '📅', '🕒', '📞', '✉️', '🌐', '🏢', '👤', '📝'],
  },
];

export function SymbolsModal({
  onInsert,
  onClose,
}: {
  onInsert: (symbol: string) => void;
  onClose: () => void;
}) {
  return (
    <ModalShell title="Insert Symbol or Emoji" icon={<Smile className="w-4 h-4 text-accent" />} onClose={onClose} maxWidth="max-w-md">
      <div className="space-y-4 text-xs">
        {SYMBOL_GROUPS.map((g) => (
          <div key={g.label}>
            <h4 className="font-semibold text-text-secondary mb-1.5">{g.label}</h4>
            <div className="grid grid-cols-7 sm:grid-cols-9 gap-1.5">
              {g.items.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => {
                    onInsert(sym);
                    onClose();
                  }}
                  className="h-9 rounded-lg border border-border bg-bg-secondary/50 hover:bg-accent hover:text-white hover:border-accent text-base transition-colors flex items-center justify-center"
                >
                  {sym}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </ModalShell>
  );
}

/* ----------------------------- Version History --------------------------- */

export function SnapshotsModal({
  snapshots,
  onSaveNew,
  onRestore,
  onDelete,
  onClose,
}: {
  snapshots: DocSnapshot[];
  onSaveNew: (label: string) => void;
  onRestore: (snap: DocSnapshot) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [label, setLabel] = useState('');
  const handleSave = () => {
    onSaveNew(label.trim() || `Snapshot ${snapshots.length + 1}`);
    setLabel('');
  };
  return (
    <ModalShell title="Version Snapshots" icon={<History className="w-4 h-4 text-accent" />} onClose={onClose} maxWidth="max-w-md">
      <div className="space-y-4 text-xs">
        <div className="flex gap-2">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Label (e.g. Before final edits)"
            className="flex-1 h-9 px-2.5 rounded-lg bg-bg-secondary border border-border"
            onKeyDown={(e) => e.key === 'Enter' && handleSave()}
          />
          <button
            type="button"
            onClick={handleSave}
            className="px-3.5 h-9 rounded-lg bg-accent text-white font-bold whitespace-nowrap"
          >
            Save Version
          </button>
        </div>

        {snapshots.length === 0 ? (
          <p className="text-center text-text-muted py-6">
            No snapshots saved yet. Save a version before making major edits.
          </p>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {snapshots.map((snap) => (
              <div
                key={snap.id}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-border bg-bg-secondary/40"
              >
                <div className="min-w-0">
                  <p className="font-bold text-text-primary truncate">{snap.label}</p>
                  <p className="text-[11px] text-text-muted flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {new Date(snap.createdAt).toLocaleString()} &bull; {snap.wordCount} words
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onRestore(snap);
                      onClose();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-surface border border-border font-semibold hover:border-accent"
                  >
                    Restore
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(snap.id)}
                    className="p-1.5 rounded-lg text-text-muted hover:text-red-500 hover:bg-red-50"
                    aria-label="Delete snapshot"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalShell>
  );
}

/* ----------------------------- Document Stats ---------------------------- */

export function StatsModal({
  stats,
  estimatedPages,
  onClose,
}: {
  stats: DocumentStats;
  estimatedPages: number;
  onClose: () => void;
}) {
  return (
    <ModalShell title="Document Statistics & Readability" icon={<BarChart3 className="w-4 h-4 text-accent" />} onClose={onClose} maxWidth="max-w-md">
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {[
            { label: 'Words', value: stats.words.toLocaleString() },
            { label: 'Characters', value: stats.characters.toLocaleString() },
            { label: 'No Spaces', value: stats.charactersNoSpaces.toLocaleString() },
            { label: 'Paragraphs', value: stats.paragraphs.toLocaleString() },
            { label: 'Sentences', value: stats.sentences.toLocaleString() },
            { label: 'Est. Pages', value: String(estimatedPages) },
          ].map((item) => (
            <div key={item.label} className="p-2.5 rounded-xl bg-bg-secondary/60 border border-border">
              <div className="text-[11px] text-text-muted">{item.label}</div>
              <div className="text-lg font-extrabold text-text-primary mt-0.5">{item.value}</div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="p-3 rounded-xl bg-blue-500/5 border border-blue-500/20 flex items-center gap-2.5">
            <BookOpen className="w-4 h-4 text-blue-600 shrink-0" />
            <div>
              <div className="text-[11px] text-text-muted">Reading Time</div>
              <div className="font-bold text-text-primary">{stats.readingTimeMin} min</div>
            </div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/20 flex items-center gap-2.5">
            <FileText className="w-4 h-4 text-emerald-600 shrink-0" />
            <div>
              <div className="text-[11px] text-text-muted">Speaking Time</div>
              <div className="font-bold text-text-primary">{stats.speakingTimeMin} min</div>
            </div>
          </div>
        </div>

        <div className="p-3 rounded-xl bg-bg-secondary/60 border border-border">
          <div className="flex justify-between items-center mb-1.5">
            <span className="font-semibold text-text-secondary">Flesch Reading Ease</span>
            <span className="font-bold text-accent">{stats.fleschScore} / 100</span>
          </div>
          <div className="w-full h-2 rounded-full bg-border overflow-hidden mb-1">
            <div className="h-full bg-accent rounded-full transition-all" style={{ width: `${stats.fleschScore}%` }} />
          </div>
          <div className="text-[11px] text-text-muted">Level: {stats.readingLevel}</div>
        </div>

        {stats.topKeywords.length > 0 && (
          <div>
            <h4 className="font-semibold text-text-secondary mb-1.5">Top Keywords</h4>
            <div className="flex flex-wrap gap-1.5">
              {stats.topKeywords.map((kw) => (
                <span
                  key={kw.word}
                  className="px-2.5 py-1 rounded-full bg-bg-secondary border border-border font-medium"
                >
                  {kw.word} <span className="text-text-muted font-mono">({kw.count})</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
}

/* ----------------------------- Table Picker ------------------------------ */

export function TableGridPicker({
  onSelect,
  onClose,
}: {
  onSelect: (rows: number, cols: number, withHeader: boolean) => void;
  onClose: () => void;
}) {
  const [hoverR, setHoverR] = useState(3);
  const [hoverC, setHoverC] = useState(3);
  const [withHeader, setWithHeader] = useState(true);

  return (
    <div
      className="absolute left-0 top-full mt-1.5 z-50 w-56 p-3 rounded-xl bg-surface border border-border shadow-xl text-xs"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="font-bold text-text-primary">
          Insert Table: {hoverR} × {hoverC}
        </span>
        <button type="button" onClick={onClose} className="text-text-muted hover:text-text-primary" aria-label="Close table picker">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="grid grid-cols-8 gap-1 mb-2.5">
        {Array.from({ length: 6 }).map((_, r) =>
          Array.from({ length: 8 }).map((_, c) => {
            const active = r < hoverR && c < hoverC;
            return (
              <button
                key={`${r}-${c}`}
                type="button"
                onMouseEnter={() => {
                  setHoverR(r + 1);
                  setHoverC(c + 1);
                }}
                onClick={() => {
                  onSelect(r + 1, c + 1, withHeader);
                  onClose();
                }}
                className={`w-5 h-5 rounded-xs border transition-colors ${
                  active ? 'bg-accent/25 border-accent' : 'bg-bg-secondary border-border'
                }`}
                aria-label={`${r + 1} by ${c + 1} table`}
              />
            );
          })
        )}
      </div>
      <label className="flex items-center gap-1.5 cursor-pointer font-medium text-text-secondary">
        <input
          type="checkbox"
          checked={withHeader}
          onChange={(e) => setWithHeader(e.target.checked)}
          className="accent-accent"
        />
        Include shaded header row
      </label>
    </div>
  );
}
