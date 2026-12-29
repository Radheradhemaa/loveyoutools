import { useMemo, useRef, useState } from 'react';
import {
  Download,
  Printer,
  Upload,
  Eye,
  EyeOff,
  Plus,
  Copy,
  Trash2,
  AlignCenter,
  AlignLeft,
  AlignRight,
  RotateCcw,
  Calendar,
  Sparkles,
  Magnet,
  Grid,
  RefreshCw,
  Clipboard,
  Check,
  Lock,
  Unlock,
  Italic,
} from 'lucide-react';
import StudioShell from './studio-shared/StudioShell';
import { useUndoRedo } from './studio-shared/useUndoRedo';
import {
  canvasToBlob,
  downloadSvgElement,
  exportCanvasesToPdf,
  exportCardsToA4SheetPdf,
  exportSvgToRaster,
  printCanvasImages,
  readImageFileAsDataUrl,
  sanitizeFilename,
  svgElementToCanvas,
} from './studio-shared/exportEngine';
import {
  autoFitTextLayer,
  BORDER_STYLES,
  buildPresetConfig,
  createBaseLayer,
  FONT_OPTIONS,
  formatStampDate,
  ICON_OPTIONS,
  INITIAL_STAMP,
  INK_SWATCHES,
  isLowContrastOnWhite,
  normalizeLoadedStamp,
  STAMP_PRESETS,
  STAMP_SHAPES,
  STAMP_VIEWBOX,
  type BorderStyle,
  type DateFormatId,
  type DividerStyle,
  type StampConfig,
  type StampIcon,
  type StampShape,
  type StampTextLayer,
  type TextCaseMode,
} from './stamp/types';
import { renderStampArtwork, renderStampFilters } from './stamp/svgRender';

const STORAGE_KEY = 'lyt_stamp_designer_v2';

type LeftTab = 'presets' | 'text' | 'media';
type RightTab = 'adjust' | 'stamp' | 'export';

interface DragSession {
  id: string;
  startClientX: number;
  startClientY: number;
  svgScaleX: number;
  svgScaleY: number;
  origX: number;
  origY: number;
  origAngle: number;
  origRadius: number;
  isCurved: boolean;
  startCfg: StampConfig;
  didPushHistory: boolean;
}

function loadInitialStamp(): StampConfig {
  if (typeof window === 'undefined') return INITIAL_STAMP;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_STAMP;
    return normalizeLoadedStamp(JSON.parse(raw));
  } catch {
    return INITIAL_STAMP;
  }
}

export default function StampDesigner() {
  const initialStamp = useMemo(() => loadInitialStamp(), []);
  const {
    state: rawCfg,
    set: setCfg,
    undo,
    redo,
    reset,
    saveLocal,
    savedNotice,
    canUndo,
    canRedo,
  } = useUndoRedo<StampConfig>(initialStamp, { storageKey: STORAGE_KEY });

  const cfg = useMemo(() => normalizeLoadedStamp(rawCfg), [rawCfg]);

  const [leftTab, setLeftTab] = useState<LeftTab>('presets');
  const [rightTab, setRightTab] = useState<RightTab>('adjust');
  const [selectedId, setSelectedId] = useState<string>('center');
  const [zoom, setZoom] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copiedPng, setCopiedPng] = useState(false);
  const [sampleDocUrl, setSampleDocUrl] = useState<string>('');
  const [snapGuide, setSnapGuide] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const [isDragging, setIsDragging] = useState(false);

  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<DragSession | null>(null);

  const { w: vbW, h: vbH } = STAMP_VIEWBOX[cfg.shape];
  const cx = vbW / 2;
  const cy = vbH / 2;

  const selectedLayer = cfg.layers.find((l) => l.id === selectedId) || null;
  const lowContrast = isLowContrastOnWhite(cfg.inkColor);

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 2800);
  };

  const update = <K extends keyof StampConfig>(key: K, value: StampConfig[K], recordHistory = true) => {
    setCfg((prev) => ({ ...normalizeLoadedStamp(prev), [key]: value }), recordHistory);
  };

  const updateLayer = (id: string, patch: Partial<StampTextLayer>, recordHistory = true) => {
    setCfg(
      (prev) => {
        const cur = normalizeLoadedStamp(prev);
        return {
          ...cur,
          layers: cur.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)),
        };
      },
      recordHistory
    );
  };

  const handleShapeChange = (shape: StampShape) => {
    const vb = STAMP_VIEWBOX[shape];
    setCfg((prev) => {
      const cur = normalizeLoadedStamp(prev);
      const isRoundish = shape === 'circle' || shape === 'hexagon' || shape === 'octagon' || shape === 'starburst';
      const heightMm = cur.lockAspect ? Math.max(15, Math.round(cur.widthMm * (vb.h / vb.w))) : cur.heightMm;
      const nextLayers = cur.layers.map((l) => {
        if (l.id === 'top') {
          if (isRoundish) return { ...l, curveMode: 'curved' as const, arcRadius: 121, arcRadiusY: 0, x: 0, y: 0, maxArcDeg: 164 };
          if (shape === 'oval') return { ...l, curveMode: 'curved' as const, arcRadius: 158, arcRadiusY: 82, x: 0, y: 0, maxArcDeg: 154 };
          return { ...l, curveMode: 'straight' as const, x: 0, y: shape === 'square' ? -96 : shape === 'badge' ? -42 : -46, maxWidth: shape === 'square' ? 270 : 340 };
        }
        if (l.id === 'bottom') {
          if (isRoundish) return { ...l, curveMode: 'curved' as const, arcRadius: 132, arcRadiusY: 0, arcFlip: true, x: 0, y: 0, maxArcDeg: 152 };
          if (shape === 'oval') return { ...l, curveMode: 'curved' as const, arcRadius: 164, arcRadiusY: 92, arcFlip: true, x: 0, y: 0, maxArcDeg: 144 };
          return { ...l, curveMode: 'straight' as const, x: 0, y: shape === 'square' ? 100 : shape === 'badge' ? 48 : 66, maxWidth: shape === 'square' ? 270 : 340 };
        }
        return l;
      });
      return {
        ...cur,
        shape,
        heightMm,
        showCenterRing: isRoundish,
        showDividers: shape === 'rect' || shape === 'square' || shape === 'badge',
        layers: nextLayers,
      };
    });
  };

  const handleWidthMmChange = (nextW: number) => {
    const w = Math.max(15, Math.min(150, nextW));
    setCfg((prev) => {
      const cur = normalizeLoadedStamp(prev);
      const h = cur.lockAspect ? Math.max(15, Math.round(w * (vbH / vbW))) : cur.heightMm;
      return { ...cur, widthMm: w, heightMm: h };
    });
  };

  const handleHeightMmChange = (nextH: number) => {
    const h = Math.max(15, Math.min(150, nextH));
    setCfg((prev) => {
      const cur = normalizeLoadedStamp(prev);
      const w = cur.lockAspect ? Math.max(15, Math.round(h * (vbW / vbH))) : cur.widthMm;
      return { ...cur, widthMm: w, heightMm: h };
    });
  };

  const handleAddCustomLayer = () => {
    const id = `custom-${Date.now().toString(36)}`;
    const newLayer = createBaseLayer({
      id,
      label: `Text ${cfg.layers.filter((l) => l.isCustom).length + 1}`,
      text: 'NEW TEXT',
      isCustom: true,
      fontSize: 15,
      fontWeight: 700,
      letterSpacing: 1.2,
      x: 0,
      y: 44,
      maxWidth: 220,
    });
    setCfg((prev) => {
      const cur = normalizeLoadedStamp(prev);
      return { ...cur, layers: [...cur.layers, newLayer] };
    });
    setSelectedId(id);
    setLeftTab('text');
    setRightTab('adjust');
    flash('Added new editable text layer.');
  };

  const handleDuplicateLayer = (layer: StampTextLayer) => {
    const id = `custom-${Date.now().toString(36)}`;
    const copy: StampTextLayer = {
      ...layer,
      id,
      label: `${layer.label} Copy`,
      isCustom: true,
      y: Math.min(130, layer.y + 18),
    };
    setCfg((prev) => {
      const cur = normalizeLoadedStamp(prev);
      return { ...cur, layers: [...cur.layers, copy] };
    });
    setSelectedId(id);
  };

  const handleDeleteLayer = (id: string) => {
    setCfg((prev) => {
      const cur = normalizeLoadedStamp(prev);
      return { ...cur, layers: cur.layers.filter((l) => l.id !== id) };
    });
    if (selectedId === id) setSelectedId('center');
  };

  const handleAutoFitAll = () => {
    setCfg((prev) => {
      const cur = normalizeLoadedStamp(prev);
      return {
        ...cur,
        layers: cur.layers.map((l) => (l.visible ? autoFitTextLayer(l) : l)),
      };
    });
    flash('Smart Auto-Fit applied to all visible text.');
  };

  const handleAutoFitSelected = () => {
    if (!selectedLayer) return;
    updateLayer(selectedLayer.id, autoFitTextLayer(selectedLayer));
    flash(`Auto-fitted "${selectedLayer.label}".`);
  };

  const handleCenterSelected = () => {
    if (selectedId === 'logo') {
      update('logo', { ...cfg.logo, x: 0, y: 0 });
    } else if (selectedId === 'signature') {
      update('signature', { ...cfg.signature, x: 0, y: 0 });
    } else if (selectedId === 'ornaments') {
      update('ornaments', { ...cfg.ornaments, offsetX: 0, offsetY: 0 });
    } else if (selectedLayer) {
      updateLayer(selectedLayer.id, selectedLayer.curveMode === 'curved' ? { x: 0, y: 0, arcAngleDeg: 0 } : { x: 0, y: 0 });
    }
    flash('Centered selected element.');
  };

  const handleApplyTodayDate = (format: DateFormatId = cfg.dateFormat) => {
    const formatted = formatStampDate(format);
    setCfg((prev) => {
      const cur = normalizeLoadedStamp(prev);
      const hasDate = cur.layers.some((l) => l.id === 'date');
      return {
        ...cur,
        dateFormat: format,
        layers: hasDate
          ? cur.layers.map((l) => (l.id === 'date' ? { ...l, text: formatted, visible: true } : l))
          : [...cur.layers, createBaseLayer({ id: 'date', label: 'Date Line', text: formatted, fontSize: 15, y: 0 })],
      };
    });
    setSelectedId('date');
    flash(`Date set to ${formatted}.`);
  };

  const handleUploadMedia = async (file: File | undefined, target: 'logo' | 'signature' | 'sample') => {
    if (!file) return;
    try {
      const url = await readImageFileAsDataUrl(file, target === 'sample' ? 1200 : 600);
      if (target === 'sample') {
        setSampleDocUrl(url);
        flash('Sample document preview loaded.');
      } else if (target === 'logo') {
        update('logo', { ...cfg.logo, url, visible: true });
        setSelectedId('logo');
        setRightTab('adjust');
        flash('Logo added to stamp (ink tint enabled).');
      } else {
        update('signature', { ...cfg.signature, url, visible: true });
        setSelectedId('signature');
        setRightTab('adjust');
        flash('Signature loaded (white background auto-removed).');
      }
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Failed to load image.');
    }
  };

  // ==================== DIRECT ON-CANVAS DRAG WITH SMART SNAPPING ====================
  const handleStartDrag = (id: string, e: React.PointerEvent) => {
    const svg = svgRef.current;
    if (!svg) return;
    e.preventDefault();
    e.stopPropagation();

    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    setSelectedId(id);
    setRightTab('adjust');

    const layer = cfg.layers.find((l) => l.id === id);
    const origX =
      id === 'logo' ? cfg.logo.x : id === 'signature' ? cfg.signature.x : id === 'ornaments' ? cfg.ornaments.offsetX : layer?.x ?? 0;
    const origY =
      id === 'logo' ? cfg.logo.y : id === 'signature' ? cfg.signature.y : id === 'ornaments' ? cfg.ornaments.offsetY : layer?.y ?? 0;

    dragRef.current = {
      id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      svgScaleX: vbW / rect.width,
      svgScaleY: vbH / rect.height,
      origX,
      origY,
      origAngle: layer?.arcAngleDeg ?? 0,
      origRadius: layer?.arcRadius ?? 120,
      isCurved: Boolean(layer && layer.curveMode === 'curved'),
      startCfg: cfg,
      didPushHistory: false,
    };
    setIsDragging(true);

    const onMove = (ev: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dxSvg = (ev.clientX - drag.startClientX) * drag.svgScaleX;
      const dySvg = (ev.clientY - drag.startClientY) * drag.svgScaleY;
      const shouldPush = !drag.didPushHistory && Math.hypot(dxSvg, dySvg) > 1;
      if (shouldPush) drag.didPushHistory = true;

      if (drag.isCurved) {
        const layerCur = drag.startCfg.layers.find((l) => l.id === drag.id);
        const dirSign = layerCur?.arcFlip ? -1 : 1;
        let nextAngle = Math.round((drag.origAngle + dxSvg * 0.48 * dirSign) * 10) / 10;
        const nextRadius = Math.round(Math.max(40, Math.min(210, drag.origRadius + (layerCur?.arcFlip ? dySvg : -dySvg) * 0.7)));
        const snapA = drag.startCfg.snapToCenter && Math.abs(nextAngle) < 3.5;
        if (snapA) nextAngle = 0;
        setSnapGuide({ x: snapA, y: false });
        updateLayer(drag.id, { arcAngleDeg: Math.max(-180, Math.min(180, nextAngle)), arcRadius: nextRadius }, shouldPush);
        return;
      }

      let nx = Math.round(Math.max(-190, Math.min(190, drag.origX + dxSvg)));
      let ny = Math.round(Math.max(-150, Math.min(150, drag.origY + dySvg)));
      const snapX = drag.startCfg.snapToCenter && Math.abs(nx) <= 6;
      const snapY = drag.startCfg.snapToCenter && Math.abs(ny) <= 6;
      if (snapX) nx = 0;
      if (snapY) ny = 0;
      setSnapGuide({ x: snapX, y: snapY });

      if (drag.id === 'logo') {
        update('logo', { ...drag.startCfg.logo, x: nx, y: ny }, shouldPush);
      } else if (drag.id === 'signature') {
        update('signature', { ...drag.startCfg.signature, x: nx, y: ny }, shouldPush);
      } else if (drag.id === 'ornaments') {
        update('ornaments', { ...drag.startCfg.ornaments, offsetX: nx, offsetY: ny }, shouldPush);
      } else {
        updateLayer(drag.id, { x: nx, y: ny }, shouldPush);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      dragRef.current = null;
      setIsDragging(false);
      setSnapGuide({ x: false, y: false });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // ==================== EXPORT HANDLERS ====================
  const centerLabel = cfg.layers.find((l) => l.id === 'center')?.text || cfg.presetId;
  const filenameBase = sanitizeFilename(`${cfg.shape}-${centerLabel}`, 'custom-stamp');

  const handleExport = async (mode: 'svg' | 'png' | 'jpg' | 'pdf' | 'sheet-pdf' | 'print' | 'copy-png') => {
    if (!svgRef.current) return;
    setBusy(true);
    try {
      const pxW = vbW * cfg.exportScale;
      const pxH = vbH * cfg.exportScale;
      if (mode === 'svg') {
        downloadSvgElement(svgRef.current, `${filenameBase}.svg`);
        flash('Downloaded crisp vector SVG.');
      } else if (mode === 'png') {
        await exportSvgToRaster(svgRef.current, `${filenameBase}-transparent.png`, 'png', pxW, pxH, true);
        flash(`Downloaded transparent PNG (${pxW} × ${pxH} px).`);
      } else if (mode === 'copy-png') {
        const canvas = await svgElementToCanvas(svgRef.current, pxW, pxH);
        const blob = await canvasToBlob(canvas, 'image/png', 1);
        canvas.width = 0;
        canvas.height = 0;
        if (navigator.clipboard && 'ClipboardItem' in window) {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          setCopiedPng(true);
          window.setTimeout(() => setCopiedPng(false), 2000);
          flash('Copied transparent stamp PNG to clipboard.');
        } else {
          flash('Clipboard image copy is not supported in this browser.');
        }
      } else if (mode === 'jpg') {
        await exportSvgToRaster(svgRef.current, `${filenameBase}.jpg`, 'jpg', pxW, pxH, false);
        flash(`Downloaded JPG (${pxW} × ${pxH} px).`);
      } else if (mode === 'pdf') {
        const canvas = await svgElementToCanvas(svgRef.current, vbW * 5, vbH * 5, '#ffffff');
        await exportCanvasesToPdf([canvas], `${filenameBase}-${cfg.widthMm}x${cfg.heightMm}mm.pdf`, cfg.widthMm, cfg.heightMm);
        canvas.width = 0;
        canvas.height = 0;
        flash(`Downloaded exact ${cfg.widthMm} × ${cfg.heightMm} mm PDF.`);
      } else if (mode === 'sheet-pdf') {
        const canvas = await svgElementToCanvas(svgRef.current, vbW * 4, vbH * 4, '#ffffff');
        const copies = Array.from({ length: Math.max(1, Math.min(36, cfg.sheetCopies)) }, () => canvas);
        exportCardsToA4SheetPdf(copies, `${filenameBase}-a4-sheet.pdf`, cfg.widthMm, cfg.heightMm, {
          orientation: 'portrait',
          marginMm: 10,
          gapMm: 5,
          cropMarks: true,
        });
        canvas.width = 0;
        canvas.height = 0;
        flash(`Downloaded A4 sheet PDF with ${copies.length} copies.`);
      } else {
        const canvas = await svgElementToCanvas(svgRef.current, vbW * 4, vbH * 4, '#ffffff');
        printCanvasImages([canvas.toDataURL('image/png')], 'Stamp Print', `${cfg.widthMm}mm ${cfg.heightMm}mm`);
        canvas.width = 0;
        canvas.height = 0;
      }
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  };

  // ==================== LEFT PANEL ====================
  const leftPanel = (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-bg-secondary border border-border">
        {(
          [
            ['presets', 'Templates'],
            ['text', 'Text Layers'],
            ['media', 'Logo & Icons'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setLeftTab(id)}
            className={`py-1.5 px-1 rounded-md text-[10px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
              leftTab === id ? 'bg-surface text-accent shadow-xs' : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {leftTab === 'presets' && (
        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-bold text-text-secondary mb-1.5">Stamp Shape</label>
            <div className="grid grid-cols-2 gap-1.5">
              {STAMP_SHAPES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleShapeChange(s.id)}
                  className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold text-left truncate cursor-pointer ${
                    cfg.shape === s.id ? 'border-accent bg-accent/10 text-accent' : 'border-border hover:border-accent/40'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-border pt-2.5">
            <label className="block text-[11px] font-bold text-text-secondary mb-1.5">Quick Templates (13)</label>
            <div className="grid grid-cols-2 gap-1.5">
              {STAMP_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setCfg((prev) => buildPresetConfig(p.id, normalizeLoadedStamp(prev)));
                    setSelectedId(p.id === 'date' ? 'date' : 'center');
                    flash(`Applied "${p.label}" template.`);
                  }}
                  className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold text-left truncate cursor-pointer ${
                    cfg.presetId === p.id ? 'border-accent bg-accent/10 text-accent' : 'border-border hover:border-accent/40'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-border pt-2.5 space-y-1.5">
            <label className="block text-[11px] font-bold text-text-secondary">Smart Actions</label>
            <button
              type="button"
              onClick={handleAutoFitAll}
              className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg border border-accent/40 bg-accent/5 text-accent font-semibold text-[11px] hover:bg-accent/10 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" /> Smart Auto-Fit All Text
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => handleApplyTodayDate()}
                className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg border border-border bg-bg-secondary/40 text-[10px] font-semibold hover:border-accent/40 cursor-pointer"
              >
                <Calendar className="w-3 h-3" /> Today&apos;s Date
              </button>
              <button
                type="button"
                onClick={() => update('distressSeed', Math.floor(Math.random() * 999) + 1)}
                className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg border border-border bg-bg-secondary/40 text-[10px] font-semibold hover:border-accent/40 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> New Ink Grain
              </button>
            </div>
          </div>
        </div>
      )}

      {leftTab === 'text' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-text-secondary">Text Layers ({cfg.layers.length})</span>
            <button
              type="button"
              onClick={handleAddCustomLayer}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-accent text-white text-[10px] font-bold cursor-pointer hover:opacity-90"
            >
              <Plus className="w-3 h-3" /> Add Text
            </button>
          </div>

          <div className="space-y-1">
            {cfg.layers.map((layer) => {
              const isSel = selectedId === layer.id;
              return (
                <div
                  key={layer.id}
                  onClick={() => {
                    setSelectedId(layer.id);
                    setRightTab('adjust');
                  }}
                  className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border cursor-pointer transition-colors ${
                    isSel ? 'border-accent bg-accent/10' : 'border-border bg-bg-secondary/30 hover:border-accent/40'
                  }`}
                >
                  <button
                    type="button"
                    aria-label={layer.visible ? 'Hide layer' : 'Show layer'}
                    onClick={(e) => {
                      e.stopPropagation();
                      updateLayer(layer.id, { visible: !layer.visible });
                    }}
                    className="p-0.5 text-text-secondary hover:text-text-primary cursor-pointer shrink-0"
                  >
                    {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 opacity-45" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className={`text-[11px] font-bold truncate ${isSel ? 'text-accent' : 'text-text-primary'}`}>
                      {layer.label}
                    </div>
                    <div className="text-[10px] text-text-muted truncate">{layer.text || '(empty)'}</div>
                  </div>
                  <button
                    type="button"
                    title="Duplicate layer"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDuplicateLayer(layer);
                    }}
                    className="p-1 text-text-secondary hover:text-accent cursor-pointer shrink-0"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                  {layer.isCustom && (
                    <button
                      type="button"
                      title="Delete custom layer"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteLayer(layer.id);
                      }}
                      className="p-1 text-text-secondary hover:text-red-600 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {selectedLayer && (
            <div className="space-y-2 border-t border-border pt-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold text-text-primary truncate">
                  Edit: {selectedLayer.label}
                </label>
                <div className="flex items-center gap-1">
                  {(['upper', 'title', 'lower', 'none'] as TextCaseMode[]).map((cm) => (
                    <button
                      key={cm}
                      type="button"
                      title={cm === 'upper' ? 'Uppercase' : cm === 'title' ? 'Title Case' : cm === 'lower' ? 'Lowercase' : 'Original'}
                      onClick={() => updateLayer(selectedLayer.id, { textCase: cm })}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                        selectedLayer.textCase === cm
                          ? 'border-accent bg-accent/10 text-accent'
                          : 'border-border text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {cm === 'upper' ? 'AA' : cm === 'title' ? 'Aa' : cm === 'lower' ? 'aa' : 'Raw'}
                    </button>
                  ))}
                </div>
              </div>

              {selectedLayer.curveMode === 'curved' ? (
                <input
                  type="text"
                  value={selectedLayer.text}
                  onChange={(e) => updateLayer(selectedLayer.id, { text: e.target.value })}
                  placeholder="Enter curved text..."
                  className="w-full px-2.5 py-2 rounded-lg border border-border bg-bg-secondary/40 text-xs focus:outline-none focus:border-accent"
                />
              ) : (
                <textarea
                  rows={3}
                  value={selectedLayer.text}
                  onChange={(e) => updateLayer(selectedLayer.id, { text: e.target.value })}
                  placeholder="Type text (press Enter for multi-line)..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs resize-y focus:outline-none focus:border-accent"
                />
              )}

              {selectedLayer.id === 'date' && (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-1">
                    {(['dd-mmm-yyyy', 'dd/mm/yyyy', 'mm/dd/yyyy', 'yyyy-mm-dd'] as DateFormatId[]).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => handleApplyTodayDate(fmt)}
                        className={`px-1.5 py-1 rounded border text-[10px] font-semibold cursor-pointer ${
                          cfg.dateFormat === fmt ? 'border-accent bg-accent/10 text-accent' : 'border-border text-text-secondary'
                        }`}
                      >
                        {formatStampDate(fmt)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={handleAutoFitSelected}
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-accent/40 bg-accent/5 text-accent text-[11px] font-semibold hover:bg-accent/10 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> Auto-Fit This Text
              </button>
            </div>
          )}
        </div>
      )}

      {leftTab === 'media' && (
        <div className="space-y-3">
          {/* Logo */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-text-secondary">Center Logo</label>
              {cfg.logo.url && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId('logo');
                    setRightTab('adjust');
                  }}
                  className="text-[10px] font-bold text-accent hover:underline cursor-pointer"
                >
                  Adjust
                </button>
              )}
            </div>
            <label className="flex flex-col items-center justify-center gap-1 p-2.5 rounded-lg border border-dashed border-border hover:border-accent cursor-pointer text-[11px] font-semibold">
              <Upload className="w-4 h-4 text-accent" />
              <span>{cfg.logo.url ? 'Replace Logo Image' : 'Upload Logo (PNG / SVG / JPG)'}</span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUploadMedia(e.target.files?.[0], 'logo')} />
            </label>
            {cfg.logo.url && (
              <div className="flex items-center justify-between text-[10px]">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfg.logo.visible}
                    onChange={(e) => update('logo', { ...cfg.logo, visible: e.target.checked })}
                  />
                  <span>Visible</span>
                </label>
                <button
                  type="button"
                  onClick={() => update('logo', { ...cfg.logo, url: '' })}
                  className="text-red-600 hover:underline cursor-pointer"
                >
                  Remove Logo
                </button>
              </div>
            )}
          </div>

          {/* Signature */}
          <div className="space-y-1.5 border-t border-border pt-2.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-text-secondary">Signature Image</label>
              {cfg.signature.url && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId('signature');
                    setRightTab('adjust');
                  }}
                  className="text-[10px] font-bold text-accent hover:underline cursor-pointer"
                >
                  Adjust
                </button>
              )}
            </div>
            <label className="flex flex-col items-center justify-center gap-1 p-2.5 rounded-lg border border-dashed border-border hover:border-accent cursor-pointer text-[11px] font-semibold">
              <Upload className="w-4 h-4 text-accent" />
              <span>{cfg.signature.url ? 'Replace Signature' : 'Upload Signature Scan'}</span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUploadMedia(e.target.files?.[0], 'signature')} />
            </label>
            {cfg.signature.url && (
              <div className="flex items-center justify-between text-[10px]">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfg.signature.visible}
                    onChange={(e) => update('signature', { ...cfg.signature, visible: e.target.checked })}
                  />
                  <span>Visible</span>
                </label>
                <button
                  type="button"
                  onClick={() => update('signature', { ...cfg.signature, url: '' })}
                  className="text-red-600 hover:underline cursor-pointer"
                >
                  Remove Sign
                </button>
              </div>
            )}
          </div>

          {/* Ornaments quick select */}
          <div className="space-y-1.5 border-t border-border pt-2.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-text-secondary">Ornaments / Icons</label>
              <button
                type="button"
                onClick={() => {
                  setSelectedId('ornaments');
                  setRightTab('adjust');
                }}
                className="text-[10px] font-bold text-accent hover:underline cursor-pointer"
              >
                Position
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {ICON_OPTIONS.map((ic) => (
                <button
                  key={ic.id}
                  type="button"
                  onClick={() =>
                    update('ornaments', {
                      ...cfg.ornaments,
                      icon: ic.id as StampIcon,
                      visible: ic.id !== 'none',
                    })
                  }
                  className={`py-1.5 px-1 rounded-md border text-[10px] font-semibold cursor-pointer ${
                    cfg.ornaments.icon === ic.id
                      ? 'border-accent bg-accent/10 text-accent'
                      : 'border-border text-text-secondary hover:border-accent/40'
                  }`}
                >
                  {ic.label}
                </button>
              ))}
            </div>
          </div>

          {/* Sample doc overlay (preview only) */}
          <div className="space-y-1.5 border-t border-border pt-2.5">
            <label className="block text-[11px] font-bold text-text-secondary">Document Preview (Optional)</label>
            <label className="flex flex-col items-center justify-center gap-1 p-2 rounded-lg border border-dashed border-border hover:border-accent cursor-pointer text-[10px] font-semibold">
              <Upload className="w-3.5 h-3.5" />
              <span>{sampleDocUrl ? 'Change Sample Document' : 'Preview Stamp on Invoice/Page'}</span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUploadMedia(e.target.files?.[0], 'sample')} />
            </label>
            {sampleDocUrl && (
              <button
                type="button"
                onClick={() => setSampleDocUrl('')}
                className="text-[10px] text-red-600 hover:underline cursor-pointer"
              >
                Clear Document Backdrop
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );

  // ==================== RIGHT PANEL ====================
  const renderSlider = (
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    unit: string,
    onChange: (v: number) => void
  ) => (
    <div className="flex items-center gap-2">
      <span className="text-[10px] w-20 text-text-secondary shrink-0">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="flex-1 min-w-0 accent-accent cursor-pointer"
      />
      <span className="text-[10px] tabular-nums w-10 text-right text-text-primary shrink-0">
        {Number.isInteger(step) ? Math.round(value) : value.toFixed(1)}
        {unit}
      </span>
    </div>
  );

  const rightPanel = (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-bg-secondary border border-border">
        {(
          [
            ['adjust', 'Adjust'],
            ['stamp', 'Stamp'],
            ['export', 'Export'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setRightTab(id)}
            className={`py-1.5 px-1 rounded-md text-[10px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
              rightTab === id ? 'bg-surface text-accent shadow-xs' : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ADJUST TAB: CONTEXT-AWARE FOR SELECTED TEXT / LOGO / SIGNATURE / ORNAMENTS */}
      {rightTab === 'adjust' && (
        <div className="space-y-3">
          {/* Quick element selector */}
          <div className="space-y-1">
            <label className="block text-[10px] font-bold text-text-muted">Selected Element</label>
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="w-full px-2 py-1.5 rounded-lg border border-border bg-surface text-xs font-semibold"
            >
              {cfg.layers.map((l) => (
                <option key={l.id} value={l.id}>
                  Text: {l.label} {!l.visible ? '(hidden)' : ''}
                </option>
              ))}
              <option value="ornaments">Ornaments ({cfg.ornaments.icon})</option>
              {cfg.logo.url && <option value="logo">Center Logo</option>}
              {cfg.signature.url && <option value="signature">Signature Image</option>}
            </select>
          </div>

          {selectedLayer && (
            <div className="space-y-2.5 border-t border-border pt-2.5">
              {/* Quick Content Input right inside Adjust */}
              {selectedLayer.curveMode === 'curved' ? (
                <input
                  type="text"
                  value={selectedLayer.text}
                  onChange={(e) => updateLayer(selectedLayer.id, { text: e.target.value })}
                  className="w-full px-2 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs"
                />
              ) : (
                <textarea
                  rows={2}
                  value={selectedLayer.text}
                  onChange={(e) => updateLayer(selectedLayer.id, { text: e.target.value })}
                  className="w-full px-2 py-1 rounded-lg border border-border bg-bg-secondary/40 text-xs resize-y"
                />
              )}

              {/* Font + Weight + Style */}
              <select
                value={selectedLayer.fontFamily}
                onChange={(e) => updateLayer(selectedLayer.id, { fontFamily: e.target.value })}
                className="w-full px-2 py-1.5 rounded-lg border border-border bg-surface text-xs"
              >
                {FONT_OPTIONS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1.5">
                <select
                  value={selectedLayer.fontWeight}
                  onChange={(e) => updateLayer(selectedLayer.id, { fontWeight: Number(e.target.value) })}
                  className="flex-1 px-2 py-1 rounded-lg border border-border bg-surface text-[11px]"
                >
                  <option value={400}>Regular (400)</option>
                  <option value={600}>SemiBold (600)</option>
                  <option value={700}>Bold (700)</option>
                  <option value={800}>ExtraBold (800)</option>
                  <option value={900}>Black (900)</option>
                </select>
                <button
                  type="button"
                  title="Italic"
                  onClick={() => updateLayer(selectedLayer.id, { italic: !selectedLayer.italic })}
                  className={`p-1.5 rounded-lg border cursor-pointer ${
                    selectedLayer.italic ? 'border-accent bg-accent/10 text-accent' : 'border-border text-text-secondary'
                  }`}
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                {selectedLayer.curveMode === 'straight' && (
                  <div className="flex border border-border rounded-lg overflow-hidden">
                    {(['start', 'middle', 'end'] as const).map((al) => (
                      <button
                        key={al}
                        type="button"
                        onClick={() => updateLayer(selectedLayer.id, { align: al })}
                        className={`p-1.5 cursor-pointer ${
                          selectedLayer.align === al ? 'bg-accent/10 text-accent' : 'text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        {al === 'start' ? <AlignLeft className="w-3.5 h-3.5" /> : al === 'middle' ? <AlignCenter className="w-3.5 h-3.5" /> : <AlignRight className="w-3.5 h-3.5" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Straight vs Curved mode toggle */}
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-bg-secondary border border-border">
                <button
                  type="button"
                  onClick={() => updateLayer(selectedLayer.id, { curveMode: 'straight' })}
                  className={`py-1 rounded-md text-[10px] font-bold cursor-pointer ${
                    selectedLayer.curveMode === 'straight' ? 'bg-surface text-accent shadow-xs' : 'text-text-secondary'
                  }`}
                >
                  Straight Text
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateLayer(selectedLayer.id, {
                      curveMode: 'curved',
                      arcRadius: selectedLayer.arcRadius || 122,
                    })
                  }
                  className={`py-1 rounded-md text-[10px] font-bold cursor-pointer ${
                    selectedLayer.curveMode === 'curved' ? 'bg-surface text-accent shadow-xs' : 'text-text-secondary'
                  }`}
                >
                  Curved Arc
                </button>
              </div>

              <div className="space-y-1.5">
                {renderSlider('Size', selectedLayer.fontSize, 6, 64, 0.5, '', (v) => updateLayer(selectedLayer.id, { fontSize: v }))}
                {renderSlider('Spacing', selectedLayer.letterSpacing, -2, 12, 0.2, '', (v) => updateLayer(selectedLayer.id, { letterSpacing: v }))}
                {selectedLayer.curveMode === 'straight' && (
                  <>
                    {renderSlider('Stretch X', selectedLayer.scaleX, 50, 180, 1, '%', (v) => updateLayer(selectedLayer.id, { scaleX: v }))}
                    {renderSlider('Line Gap', selectedLayer.lineHeight, 0.8, 2.2, 0.05, 'x', (v) => updateLayer(selectedLayer.id, { lineHeight: v }))}
                  </>
                )}
                {selectedLayer.curveMode === 'curved' && (
                  <>
                    {renderSlider('Arc Radius', selectedLayer.arcRadius, 40, 210, 1, '', (v) => updateLayer(selectedLayer.id, { arcRadius: v }))}
                    {cfg.shape === 'oval' &&
                      renderSlider('Arc Height', selectedLayer.arcRadiusY || 82, 30, 140, 1, '', (v) =>
                        updateLayer(selectedLayer.id, { arcRadiusY: v })
                      )}
                    {renderSlider('Arc Angle', selectedLayer.arcAngleDeg, -180, 180, 1, '°', (v) =>
                      updateLayer(selectedLayer.id, { arcAngleDeg: v })
                    )}
                    <label className="flex items-center justify-between px-2 py-1 rounded-lg border border-border cursor-pointer text-[11px]">
                      <span>Bottom Upright Flip</span>
                      <input
                        type="checkbox"
                        checked={selectedLayer.arcFlip}
                        onChange={(e) => updateLayer(selectedLayer.id, { arcFlip: e.target.checked })}
                      />
                    </label>
                  </>
                )}
                {renderSlider('Offset X', selectedLayer.x, -190, 190, 1, '', (v) => updateLayer(selectedLayer.id, { x: v }))}
                {renderSlider('Offset Y', selectedLayer.y, -150, 150, 1, '', (v) => updateLayer(selectedLayer.id, { y: v }))}
                {renderSlider('Rotate', selectedLayer.rotation, -180, 180, 1, '°', (v) => updateLayer(selectedLayer.id, { rotation: v }))}
              </div>

              {/* Per-layer color override */}
              <div className="flex items-center justify-between gap-2 border border-border rounded-lg px-2 py-1.5">
                <label className="flex items-center gap-1.5 cursor-pointer text-[11px]">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedLayer.color)}
                    onChange={(e) => updateLayer(selectedLayer.id, { color: e.target.checked ? cfg.accentColor : '' })}
                  />
                  <span>Custom Color</span>
                </label>
                <input
                  type="color"
                  value={selectedLayer.color || cfg.inkColor}
                  onChange={(e) => updateLayer(selectedLayer.id, { color: e.target.value })}
                  className="w-7 h-5 cursor-pointer rounded"
                />
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={handleAutoFitSelected}
                  className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg border border-accent/40 bg-accent/5 text-accent text-[10px] font-bold cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" /> Auto-Fit
                </button>
                <button
                  type="button"
                  onClick={handleCenterSelected}
                  className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-[10px] font-bold cursor-pointer"
                >
                  <AlignCenter className="w-3 h-3" /> Center
                </button>
              </div>
            </div>
          )}

          {selectedId === 'logo' && cfg.logo.url && (
            <div className="space-y-2 border-t border-border pt-2.5">
              {renderSlider('Size', cfg.logo.size, 18, 220, 1, '', (v) => update('logo', { ...cfg.logo, size: v }))}
              {renderSlider('Offset X', cfg.logo.x, -160, 160, 1, '', (v) => update('logo', { ...cfg.logo, x: v }))}
              {renderSlider('Offset Y', cfg.logo.y, -140, 140, 1, '', (v) => update('logo', { ...cfg.logo, y: v }))}
              {renderSlider('Rotate', cfg.logo.rotation, -180, 180, 1, '°', (v) => update('logo', { ...cfg.logo, rotation: v }))}
              {renderSlider('Opacity', Math.round(cfg.logo.opacity * 100), 10, 100, 1, '%', (v) => update('logo', { ...cfg.logo, opacity: v / 100 }))}
              <label className="flex items-center gap-2 cursor-pointer text-[11px]">
                <input
                  type="checkbox"
                  checked={cfg.logo.tintWithInk}
                  onChange={(e) => update('logo', { ...cfg.logo, tintWithInk: e.target.checked })}
                />
                <span>Match stamp ink color (tint)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-[11px]">
                <input
                  type="checkbox"
                  checked={cfg.logo.removeWhiteBg}
                  onChange={(e) => update('logo', { ...cfg.logo, removeWhiteBg: e.target.checked })}
                />
                <span>Auto-remove white background</span>
              </label>
              <button
                type="button"
                onClick={handleCenterSelected}
                className="w-full py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-[11px] font-semibold cursor-pointer"
              >
                Center Logo
              </button>
            </div>
          )}

          {selectedId === 'signature' && cfg.signature.url && (
            <div className="space-y-2 border-t border-border pt-2.5">
              {renderSlider('Width', cfg.signature.size, 40, 320, 1, '', (v) => update('signature', { ...cfg.signature, size: v }))}
              {renderSlider('Offset X', cfg.signature.x, -160, 160, 1, '', (v) => update('signature', { ...cfg.signature, x: v }))}
              {renderSlider('Offset Y', cfg.signature.y, -130, 130, 1, '', (v) => update('signature', { ...cfg.signature, y: v }))}
              {renderSlider('Rotate', cfg.signature.rotation, -180, 180, 1, '°', (v) => update('signature', { ...cfg.signature, rotation: v }))}
              {renderSlider('Opacity', Math.round(cfg.signature.opacity * 100), 10, 100, 1, '%', (v) => update('signature', { ...cfg.signature, opacity: v / 100 }))}
              <label className="flex items-center gap-2 cursor-pointer text-[11px]">
                <input
                  type="checkbox"
                  checked={cfg.signature.tintWithInk}
                  onChange={(e) => update('signature', { ...cfg.signature, tintWithInk: e.target.checked })}
                />
                <span>Match stamp ink color</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-[11px]">
                <input
                  type="checkbox"
                  checked={cfg.signature.removeWhiteBg}
                  onChange={(e) => update('signature', { ...cfg.signature, removeWhiteBg: e.target.checked })}
                />
                <span>Remove white paper scan</span>
              </label>
              <button
                type="button"
                onClick={handleCenterSelected}
                className="w-full py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-[11px] font-semibold cursor-pointer"
              >
                Center Signature
              </button>
            </div>
          )}

          {selectedId === 'ornaments' && (
            <div className="space-y-2 border-t border-border pt-2.5">
              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-bg-secondary border border-border">
                {(['single', 'pair', 'four'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => update('ornaments', { ...cfg.ornaments, mode: m })}
                    className={`py-1 rounded-md text-[10px] font-bold capitalize cursor-pointer ${
                      cfg.ornaments.mode === m ? 'bg-surface text-accent shadow-xs' : 'text-text-secondary'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              {renderSlider('Size', cfg.ornaments.size, 6, 48, 1, '', (v) => update('ornaments', { ...cfg.ornaments, size: v }))}
              {cfg.ornaments.mode !== 'single' && (
                <>
                  {renderSlider('Spread X', cfg.ornaments.radiusX, 0, 185, 1, '', (v) => update('ornaments', { ...cfg.ornaments, radiusX: v }))}
                  {renderSlider('Spread Y', cfg.ornaments.radiusY, 0, 120, 1, '', (v) => update('ornaments', { ...cfg.ornaments, radiusY: v }))}
                </>
              )}
              {renderSlider('Offset X', cfg.ornaments.offsetX, -150, 150, 1, '', (v) => update('ornaments', { ...cfg.ornaments, offsetX: v }))}
              {renderSlider('Offset Y', cfg.ornaments.offsetY, -130, 130, 1, '', (v) => update('ornaments', { ...cfg.ornaments, offsetY: v }))}
              {renderSlider('Rotate', cfg.ornaments.rotation, -180, 180, 1, '°', (v) => update('ornaments', { ...cfg.ornaments, rotation: v }))}
              <label className="flex items-center justify-between border border-border rounded-lg px-2 py-1 text-[11px]">
                <span className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={Boolean(cfg.ornaments.color)}
                    onChange={(e) => update('ornaments', { ...cfg.ornaments, color: e.target.checked ? cfg.accentColor : '' })}
                  />
                  Custom Color
                </span>
                <input
                  type="color"
                  value={cfg.ornaments.color || cfg.inkColor}
                  onChange={(e) => update('ornaments', { ...cfg.ornaments, color: e.target.value })}
                  className="w-7 h-5 cursor-pointer"
                />
              </label>
            </div>
          )}
        </div>
      )}

      {/* STAMP TAB: FULL STAMP GEOMETRY, BORDER, INK & DISTRESS */}
      {rightTab === 'stamp' && (
        <div className="space-y-3">
          {/* Ink Color */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold text-text-secondary">Ink Color</label>
            <div className="grid grid-cols-4 gap-1.5">
              {INK_SWATCHES.map((sw) => (
                <button
                  key={sw.color}
                  type="button"
                  onClick={() => update('inkColor', sw.color)}
                  title={sw.name}
                  className={`h-7 rounded-lg border-2 cursor-pointer ${
                    cfg.inkColor.toLowerCase() === sw.color.toLowerCase()
                      ? 'border-accent ring-2 ring-accent/30'
                      : 'border-transparent'
                  }`}
                  style={{ background: sw.color }}
                />
              ))}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex items-center justify-between border border-border rounded-lg px-2 py-1">
                <span className="text-[10px]">Main Ink</span>
                <input
                  type="color"
                  value={cfg.inkColor}
                  onChange={(e) => update('inkColor', e.target.value)}
                  className="w-6 h-4 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between border border-border rounded-lg px-2 py-1">
                <span className="text-[10px] flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={cfg.useAccentColor}
                    onChange={(e) => update('useAccentColor', e.target.checked)}
                  />
                  2nd Ink
                </span>
                <input
                  type="color"
                  value={cfg.accentColor}
                  onChange={(e) => setCfg((p) => ({ ...normalizeLoadedStamp(p), accentColor: e.target.value, useAccentColor: true }))}
                  className="w-6 h-4 cursor-pointer"
                />
              </label>
            </div>
            {renderSlider('Opacity', Math.round(cfg.inkOpacity * 100), 20, 100, 1, '%', (v) => update('inkOpacity', v / 100))}
            {lowContrast && (
              <p className="text-[10px] text-amber-600 dark:text-amber-400 leading-snug">
                Selected ink color is very light and may be hard to see on white paper.
              </p>
            )}
          </div>

          {/* Whole Stamp Rotation */}
          <div className="space-y-1.5 border-t border-border pt-2.5">
            <label className="block text-[11px] font-bold text-text-secondary">Stamp Tilt / Rotation</label>
            {renderSlider('Angle', cfg.stampRotation, -45, 45, 1, '°', (v) => update('stampRotation', v))}
            <div className="grid grid-cols-5 gap-1">
              {[-15, -8, 0, 8, 15].map((deg) => (
                <button
                  key={deg}
                  type="button"
                  onClick={() => update('stampRotation', deg)}
                  className={`py-1 rounded border text-[10px] font-bold cursor-pointer ${
                    cfg.stampRotation === deg ? 'border-accent bg-accent/10 text-accent' : 'border-border text-text-secondary'
                  }`}
                >
                  {deg}°
                </button>
              ))}
            </div>
          </div>

          {/* Border Controls */}
          <div className="space-y-2 border-t border-border pt-2.5">
            <label className="block text-[11px] font-bold text-text-secondary">Border Style</label>
            <select
              value={cfg.borderStyle}
              onChange={(e) => update('borderStyle', e.target.value as BorderStyle)}
              className="w-full px-2 py-1.5 rounded-lg border border-border bg-surface text-xs"
            >
              {BORDER_STYLES.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
            {renderSlider('Outer Line', cfg.borderThickness, 1, 14, 0.5, '', (v) => update('borderThickness', v))}
            {(cfg.borderStyle === 'double' ||
              cfg.borderStyle === 'triple' ||
              cfg.borderStyle === 'thick-thin' ||
              cfg.borderStyle === 'thin-thick') && (
              <>
                {renderSlider('Inner Gap', cfg.innerBorderGap, 5, 36, 1, '', (v) => update('innerBorderGap', v))}
                {renderSlider('Inner Line', cfg.innerBorderThickness, 0.5, 8, 0.5, '', (v) => update('innerBorderThickness', v))}
              </>
            )}
            {(cfg.shape === 'rect' || cfg.shape === 'square') &&
              renderSlider('Corners', cfg.cornerRadius, 0, 60, 1, '', (v) => update('cornerRadius', v))}
            {cfg.shape === 'starburst' && (
              <>
                {renderSlider('Teeth', cfg.scallopCount, 12, 48, 2, '', (v) => update('scallopCount', v))}
                {renderSlider('Depth', cfg.scallopDepth, 3, 20, 1, '', (v) => update('scallopDepth', v))}
              </>
            )}
          </div>

          {/* Inner Ring & Dividers */}
          <div className="space-y-2 border-t border-border pt-2.5">
            <label className="flex items-center gap-2 cursor-pointer text-[11px] font-bold text-text-secondary">
              <input
                type="checkbox"
                checked={cfg.showCenterRing}
                onChange={(e) => update('showCenterRing', e.target.checked)}
              />
              <span>Inner Circle / Oval Ring</span>
            </label>
            {cfg.showCenterRing && (
              <>
                {renderSlider('Ring Size', cfg.centerRingRadius, 36, 140, 1, '', (v) => update('centerRingRadius', v))}
                {renderSlider('Ring Line', cfg.centerRingThickness, 0.8, 6, 0.2, '', (v) => update('centerRingThickness', v))}
              </>
            )}

            <label className="flex items-center gap-2 cursor-pointer text-[11px] font-bold text-text-secondary pt-1">
              <input
                type="checkbox"
                checked={cfg.showDividers}
                onChange={(e) => update('showDividers', e.target.checked)}
              />
              <span>Horizontal Divider Lines</span>
            </label>
            {cfg.showDividers && (
              <>
                <select
                  value={cfg.dividerStyle}
                  onChange={(e) => update('dividerStyle', e.target.value as DividerStyle)}
                  className="w-full px-2 py-1 rounded-lg border border-border bg-surface text-xs"
                >
                  <option value="solid">Solid Line</option>
                  <option value="double">Double Line</option>
                  <option value="dashed">Dashed Line</option>
                </select>
                {renderSlider('Line Thick', cfg.dividerThickness, 0.8, 6, 0.2, '', (v) => update('dividerThickness', v))}
                {renderSlider('Line Width', cfg.dividerWidthPct, 25, 92, 1, '%', (v) => update('dividerWidthPct', v))}
                {renderSlider('Top Y', cfg.dividerYTop, -110, 0, 1, '', (v) => update('dividerYTop', v))}
                {renderSlider('Bottom Y', cfg.dividerYBottom, 0, 110, 1, '', (v) => update('dividerYBottom', v))}
              </>
            )}
          </div>

          {/* Ink Distress Texture */}
          <div className="space-y-2 border-t border-border pt-2.5">
            <label className="flex items-center justify-between cursor-pointer text-[11px] font-bold text-text-secondary">
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={cfg.inkTexture}
                  onChange={(e) => update('inkTexture', e.target.checked)}
                />
                Realistic Ink Grain
              </span>
              {cfg.inkTexture && (
                <button
                  type="button"
                  onClick={() => update('distressSeed', Math.floor(Math.random() * 999) + 1)}
                  className="text-[10px] text-accent hover:underline cursor-pointer"
                >
                  Randomize
                </button>
              )}
            </label>
            {cfg.inkTexture &&
              renderSlider('Distress', cfg.distressIntensity, 0, 100, 1, '%', (v) => update('distressIntensity', v))}
          </div>

          {/* Exact Print Size (mm) */}
          <div className="space-y-2 border-t border-border pt-2.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-text-secondary">Print Size (mm)</label>
              <button
                type="button"
                onClick={() => update('lockAspect', !cfg.lockAspect)}
                className="inline-flex items-center gap-1 text-[10px] font-semibold text-accent cursor-pointer"
              >
                {cfg.lockAspect ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                {cfg.lockAspect ? 'Locked' : 'Free'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <label className="space-y-0.5">
                <span className="text-[10px] text-text-muted">Width (mm)</span>
                <input
                  type="number"
                  min={15}
                  max={150}
                  value={cfg.widthMm}
                  onChange={(e) => handleWidthMmChange(Number(e.target.value) || 45)}
                  className="w-full px-2 py-1 rounded-lg border border-border bg-bg-secondary/40 text-xs tabular-nums"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] text-text-muted">Height (mm)</span>
                <input
                  type="number"
                  min={15}
                  max={150}
                  value={cfg.heightMm}
                  onChange={(e) => handleHeightMmChange(Number(e.target.value) || 45)}
                  className="w-full px-2 py-1 rounded-lg border border-border bg-bg-secondary/40 text-xs tabular-nums"
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* EXPORT TAB */}
      {rightTab === 'export' && (
        <div className="space-y-2.5">
          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-text-secondary">PNG / JPG Quality</label>
            <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-bg-secondary border border-border">
              {([2, 4, 6] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => update('exportScale', sc)}
                  className={`py-1 rounded-md text-[10px] font-bold cursor-pointer ${
                    cfg.exportScale === sc ? 'bg-surface text-accent shadow-xs' : 'text-text-secondary'
                  }`}
                >
                  {sc === 2 ? '2x Web' : sc === 4 ? '4x HD' : '6x Ultra'}
                </button>
              ))}
            </div>
            <p className="text-[10px] text-text-muted tabular-nums">
              Output: {vbW * cfg.exportScale} × {vbH * cfg.exportScale} px
            </p>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => handleExport('png')}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-accent text-white font-bold text-xs cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" /> Transparent PNG
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => handleExport('copy-png')}
            className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 font-semibold text-[11px] cursor-pointer disabled:opacity-50"
          >
            {copiedPng ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Clipboard className="w-3.5 h-3.5" />}
            {copiedPng ? 'Copied PNG!' : 'Copy Stamp to Clipboard'}
          </button>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleExport('svg')}
              className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg border border-accent text-accent font-bold text-[11px] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Vector SVG
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleExport('jpg')}
              className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg border border-border bg-bg-secondary/40 font-semibold text-[11px] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> JPG
            </button>
          </div>

          <div className="border-t border-border pt-2.5 space-y-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleExport('pdf')}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-border bg-surface font-semibold text-[11px] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Exact PDF ({cfg.widthMm} × {cfg.heightMm} mm)
            </button>

            <div className="space-y-1.5">
              {renderSlider('A4 Copies', cfg.sheetCopies, 2, 24, 1, '', (v) => update('sheetCopies', v))}
              <button
                type="button"
                disabled={busy}
                onClick={() => handleExport('sheet-pdf')}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-border bg-surface font-semibold text-[11px] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> A4 Sheet PDF (Crop Marks)
              </button>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => handleExport('print')}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-border bg-surface font-semibold text-[11px] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print Stamp
            </button>
          </div>
        </div>
      )}
    </div>
  );

  // ==================== PREVIEW BACKDROP ====================
  const previewWrapStyle: React.CSSProperties = sampleDocUrl
    ? {
        backgroundImage: `url(${sampleDocUrl})`,
        backgroundSize: 'contain',
        backgroundRepeat: 'no-repeat',
        backgroundPosition: 'center',
        backgroundColor: '#f8fafc',
      }
    : cfg.previewBg === 'checker'
      ? {
          backgroundColor: '#ffffff',
          backgroundImage:
            'linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)',
          backgroundSize: '20px 20px',
          backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
        }
      : cfg.previewBg === 'paper'
        ? { backgroundColor: '#faf6ee' }
        : cfg.previewBg === 'dark'
          ? { backgroundColor: '#0f172a' }
          : { backgroundColor: '#ffffff' };

  const activeLabel =
    selectedId === 'logo'
      ? 'Center Logo'
      : selectedId === 'signature'
        ? 'Signature'
        : selectedId === 'ornaments'
          ? 'Ornaments'
          : selectedLayer?.label || 'Stamp';

  return (
    <div className="space-y-3">
      {notice && (
        <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
          {notice}
        </div>
      )}

      <StudioShell
        leftTitle="Stamp & Text"
        rightTitle="Adjust & Export"
        leftPanel={leftPanel}
        rightPanel={rightPanel}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onSave={saveLocal}
        savedNotice={savedNotice}
        onReset={() => {
          reset(INITIAL_STAMP);
          setSelectedId('center');
          flash('Reset stamp to default.');
        }}
        zoom={zoom}
        onZoomChange={setZoom}
        statusNote={`Tip: Click & drag any text, logo, or signature directly on the stamp to reposition (curved text slides along the arc). Print size: ${cfg.widthMm} × ${cfg.heightMm} mm.`}
        toolbarExtra={
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleAutoFitAll}
              title="Smart Auto-Fit all visible text"
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-accent/40 bg-accent/5 text-accent text-[11px] font-bold cursor-pointer hover:bg-accent/10 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Auto-Fit</span>
            </button>
            <button
              type="button"
              onClick={() => update('snapToCenter', !cfg.snapToCenter)}
              title="Toggle smart snap to center"
              className={`p-1.5 rounded-lg border cursor-pointer ${
                cfg.snapToCenter ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-surface text-text-secondary'
              }`}
            >
              <Magnet className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => update('showGuides', !cfg.showGuides)}
              title="Toggle alignment guides (hidden on export)"
              className={`p-1.5 rounded-lg border cursor-pointer ${
                cfg.showGuides ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-surface text-text-secondary'
              }`}
            >
              <Grid className="w-3.5 h-3.5" />
            </button>
          </div>
        }
        centerCanvas={
          <div className="w-full flex flex-col items-center gap-3">
            {/* Live Interactive Stage */}
            <div
              className="relative w-full max-w-[540px] min-h-[310px] sm:min-h-[380px] rounded-xl p-5 flex items-center justify-center border border-border overflow-hidden touch-none select-none"
              style={previewWrapStyle}
            >
              <div
                className="relative"
                style={{
                  transform: `scale(${zoom})`,
                  transformOrigin: 'center',
                  transition: isDragging ? 'none' : 'transform 120ms ease',
                }}
              >
                {/* PURE VECTOR EXPORT SVG (Zero guides or selection rings inside!) */}
                <svg
                  ref={svgRef}
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox={`0 0 ${vbW} ${vbH}`}
                  width={vbW}
                  height={vbH}
                  className="max-w-full h-auto block"
                  role="img"
                  aria-label="Custom stamp vector preview"
                >
                  {renderStampFilters(cfg)}
                  {renderStampArtwork(cfg, {
                    isInteractive: true,
                    onSelectDrag: handleStartDrag,
                  })}
                </svg>

                {/* NON-EXPORTING SMART GUIDE & SNAP OVERLAY */}
                {(cfg.showGuides || snapGuide.x || snapGuide.y) && (
                  <svg
                    viewBox={`0 0 ${vbW} ${vbH}`}
                    className="pointer-events-none absolute inset-0 w-full h-full"
                    aria-hidden="true"
                  >
                    {cfg.showGuides && (
                      <>
                        <line
                          x1={cx}
                          y1={10}
                          x2={cx}
                          y2={vbH - 10}
                          stroke={snapGuide.x ? '#f97316' : '#64748b'}
                          strokeWidth={snapGuide.x ? 1.5 : 0.8}
                          strokeDasharray={snapGuide.x ? undefined : '4 4'}
                          opacity={snapGuide.x ? 0.95 : 0.3}
                        />
                        <line
                          x1={10}
                          y1={cy}
                          x2={vbW - 10}
                          y2={cy}
                          stroke={snapGuide.y ? '#f97316' : '#64748b'}
                          strokeWidth={snapGuide.y ? 1.5 : 0.8}
                          strokeDasharray={snapGuide.y ? undefined : '4 4'}
                          opacity={snapGuide.y ? 0.95 : 0.3}
                        />
                      </>
                    )}
                    {!cfg.showGuides && snapGuide.x && (
                      <line x1={cx} y1={0} x2={cx} y2={vbH} stroke="#f97316" strokeWidth={1.5} opacity={0.95} />
                    )}
                    {!cfg.showGuides && snapGuide.y && (
                      <line x1={0} y1={cy} x2={vbW} y2={cy} stroke="#f97316" strokeWidth={1.5} opacity={0.95} />
                    )}
                  </svg>
                )}
              </div>
            </div>

            {/* Compact Context Bar below preview */}
            <div className="w-full max-w-[540px] flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-2 text-text-secondary">
                <span>
                  Editing: <strong className="text-text-primary">{activeLabel}</strong>
                </span>
                <button
                  type="button"
                  onClick={handleCenterSelected}
                  className="inline-flex items-center gap-1 text-accent hover:underline font-semibold cursor-pointer"
                >
                  <AlignCenter className="w-3 h-3" /> Center
                </button>
                <button
                  type="button"
                  onClick={() => reset(INITIAL_STAMP)}
                  className="inline-flex items-center gap-1 text-text-muted hover:text-text-primary cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> Reset
                </button>
              </div>

              <div className="flex items-center gap-1">
                {(['checker', 'white', 'paper', 'dark'] as const).map((bg) => (
                  <button
                    key={bg}
                    type="button"
                    onClick={() => {
                      setSampleDocUrl('');
                      update('previewBg', bg);
                    }}
                    className={`px-2 py-1 rounded border text-[10px] font-semibold capitalize cursor-pointer ${
                      !sampleDocUrl && cfg.previewBg === bg
                        ? 'border-accent bg-accent/10 text-accent'
                        : 'border-border bg-surface text-text-secondary'
                    }`}
                  >
                    {bg === 'checker' ? 'Grid' : bg}
                  </button>
                ))}
              </div>
            </div>
          </div>
        }
      />
    </div>
  );
}
