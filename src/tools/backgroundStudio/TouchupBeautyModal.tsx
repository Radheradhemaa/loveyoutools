import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Eraser,
  Eye,
  Hand,
  Maximize2,
  Paintbrush,
  Redo2,
  RotateCcw,
  Sparkles,
  Sun,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
  CircleDot,
  Droplets,
  Smile,
  Focus,
} from 'lucide-react';
import {
  BEAUTY_PRESETS,
  DEFAULT_BEAUTY_SETTINGS,
  applyDarkCircleDab,
  applySharpenDab,
  applySkinSmoothDab,
  applyWhitenDab,
  healBlemishSpot,
  renderBeautyFace,
  type BeautySettings,
  type TouchupToolId,
} from './beautyEngine';
import { paintMaskLine, type MaskBuffer } from './maskEngine';
import { SectionGroup, SliderRow } from './StudioControls';

interface TouchupBeautyModalProps {
  open: boolean;
  sourceCanvas: HTMLCanvasElement | null;
  maskBuffer: MaskBuffer | null;
  onClose: () => void;
  onApply: (editedCanvas: HTMLCanvasElement, editedMaskAlpha: Uint8ClampedArray) => void;
}

const MAX_HISTORY = 16;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 6;

const CHECKER_BG: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg, rgba(148,163,184,0.22) 25%, transparent 25%), linear-gradient(-45deg, rgba(148,163,184,0.22) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(148,163,184,0.22) 75%), linear-gradient(-45deg, transparent 75%, rgba(148,163,184,0.22) 75%)',
  backgroundSize: '18px 18px',
  backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0px',
};

const TOOL_LIST: {
  id: TouchupToolId;
  label: string;
  short: string;
  hint: string;
  icon: typeof Sparkles;
}[] = [
  {
    id: 'spot-heal',
    label: 'Acne Remove',
    short: 'Acne',
    hint: 'Click or dab on pimples, acne, or dark spots to heal them seamlessly.',
    icon: CircleDot,
  },
  {
    id: 'face-clean',
    label: 'Face Clean',
    short: 'Clean',
    hint: 'Brush over cheeks or forehead to smooth skin while keeping edges sharp.',
    icon: Droplets,
  },
  {
    id: 'dark-circle',
    label: 'Dark Circles',
    short: 'Eyes',
    hint: 'Gently brush under eyes to brighten tired shadows naturally.',
    icon: Sun,
  },
  {
    id: 'whiten',
    label: 'Whiten',
    short: 'Whiten',
    hint: 'Brush softly over teeth or eye whites to reduce yellow tint and brighten.',
    icon: Smile,
  },
  {
    id: 'sharpen',
    label: 'Sharp Eyes',
    short: 'Sharp',
    hint: 'Brush over eyes, eyebrows, or hair to boost crispness and detail.',
    icon: Focus,
  },
  {
    id: 'mask-erase',
    label: 'Erase BG',
    short: 'Erase',
    hint: 'Erase leftover background pixels right around hair and shoulders.',
    icon: Eraser,
  },
  {
    id: 'mask-restore',
    label: 'Restore FG',
    short: 'Restore',
    hint: 'Paint back any missing subject edges or fine hair strands.',
    icon: Paintbrush,
  },
  {
    id: 'pan',
    label: 'Pan / Move',
    short: 'Pan',
    hint: 'Drag to move around while zoomed in.',
    icon: Hand,
  },
];

interface HistorySnap {
  pixels: Uint8ClampedArray;
  mask: Uint8ClampedArray;
}

export default function TouchupBeautyModal({
  open,
  sourceCanvas,
  maskBuffer,
  onClose,
  onApply,
}: TouchupBeautyModalProps) {
  const [tool, setTool] = useState<TouchupToolId>('spot-heal');
  const [brushSize, setBrushSize] = useState(26);
  const [strength, setStrength] = useState(72);
  const [hardness, setHardness] = useState(45);
  const [beauty, setBeauty] = useState<BeautySettings>({ ...DEFAULT_BEAUTY_SETTINGS });
  const [zoom, setZoom] = useState(1);
  const [showOriginal, setShowOriginal] = useState(false);
  const [compareSplit, setCompareSplit] = useState(50);
  const [splitMode, setSplitMode] = useState(false);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);
  const [fitSize, setFitSize] = useState<{ w: number; h: number }>({ w: 640, h: 480 });
  const [imgDims, setImgDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [origPreviewUrl, setOrigPreviewUrl] = useState<string | null>(null);
  const [historyTick, setHistoryTick] = useState(0);
  const [editTick, setEditTick] = useState(0);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Working pixel & mask buffers (never re-allocated per React render!)
  const origPixelsRef = useRef<Uint8ClampedArray | null>(null);
  const workImageRef = useRef<ImageData | null>(null);
  const beautyCacheRef = useRef<ImageData | null>(null);
  const strokeSnapRef = useRef<Uint8ClampedArray | null>(null);
  const workMaskRef = useRef<MaskBuffer | null>(null);
  const origMaskRef = useRef<Uint8ClampedArray | null>(null);

  const undoStackRef = useRef<HistorySnap[]>([]);
  const redoStackRef = useRef<HistorySnap[]>([]);
  const isDrawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const panStartRef = useRef<{
    clientX: number;
    clientY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const pinchRef = useRef<{ startDist: number; startZoom: number } | null>(null);
  const zoomRef = useRef(1);
  const wheelAnchorRef = useRef<{
    normX: number;
    normY: number;
    pointerX: number;
    pointerY: number;
  } | null>(null);

  // Recompute fit size to fill the modal viewport generously
  const updateFitSize = useCallback(() => {
    const vp = viewportRef.current;
    const iw = imgDims.w || sourceCanvas?.width || 1;
    const ih = imgDims.h || sourceCanvas?.height || 1;
    if (!vp) return;
    const pad = 32;
    const availW = Math.max(180, vp.clientWidth - pad);
    const availH = Math.max(180, vp.clientHeight - pad);
    const ratio = Math.min(availW / iw, availH / ih);
    setFitSize({
      w: Math.max(80, Math.round(iw * ratio)),
      h: Math.max(80, Math.round(ih * ratio)),
    });
  }, [imgDims.w, imgDims.h, sourceCanvas]);

  // Initialize pixel & mask buffers whenever modal opens
  useEffect(() => {
    if (!open || !sourceCanvas) return;

    const w = sourceCanvas.width;
    const h = sourceCanvas.height;
    const srcCtx = sourceCanvas.getContext('2d');
    if (!srcCtx || w <= 0 || h <= 0) return;

    const raw = srcCtx.getImageData(0, 0, w, h);
    origPixelsRef.current = new Uint8ClampedArray(raw.data);
    workImageRef.current = new ImageData(new Uint8ClampedArray(raw.data), w, h);
    beautyCacheRef.current = new ImageData(new Uint8ClampedArray(raw.data), w, h);

    const alphaCopy =
      maskBuffer && maskBuffer.width === w && maskBuffer.height === h
        ? new Uint8ClampedArray(maskBuffer.alpha)
        : new Uint8ClampedArray(w * h).fill(255);
    origMaskRef.current = new Uint8ClampedArray(alphaCopy);
    workMaskRef.current = { width: w, height: h, alpha: alphaCopy };

    undoStackRef.current = [];
    redoStackRef.current = [];
    setHistoryTick(0);
    setImgDims({ w, h });
    setBeauty({ ...DEFAULT_BEAUTY_SETTINGS });
    setTool('spot-heal');
    setZoom(1);
    setShowOriginal(false);
    setSplitMode(false);
    setEditTick((t) => t + 1);

    // Build original composite data URL for Before/After split overlay
    const previewCvs = document.createElement('canvas');
    previewCvs.width = w;
    previewCvs.height = h;
    const pCtx = previewCvs.getContext('2d');
    if (pCtx) {
      const origImg = new ImageData(new Uint8ClampedArray(raw.data), w, h);
      for (let i = 0; i < w * h; i++) {
        origImg.data[i * 4 + 3] = Math.round((origImg.data[i * 4 + 3] * alphaCopy[i]) / 255);
      }
      pCtx.putImageData(origImg, 0, 0);
      setOrigPreviewUrl(previewCvs.toDataURL('image/png'));
    }

    return () => {
      setOrigPreviewUrl(null);
    };
  }, [open, sourceCanvas, maskBuffer]);

  // Keep fitSize synced with viewport size
  useEffect(() => {
    if (!open) return;
    updateFitSize();
    const vp = viewportRef.current;
    if (!vp) return;
    const ro = new ResizeObserver(updateFitSize);
    ro.observe(vp);
    return () => ro.disconnect();
  }, [open, updateFitSize]);

  // Draw final beautified + masked ImageData to the visible display canvas
  const paintDisplayCanvas = useCallback(
    (imgData: ImageData, useOriginal = false) => {
      const canvas = displayCanvasRef.current;
      const mask = workMaskRef.current;
      if (!canvas || !mask) return;
      if (canvas.width !== imgData.width) canvas.width = imgData.width;
      if (canvas.height !== imgData.height) canvas.height = imgData.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const out = new ImageData(new Uint8ClampedArray(imgData.data), imgData.width, imgData.height);
      const activeAlpha = useOriginal && origMaskRef.current ? origMaskRef.current : mask.alpha;
      const total = imgData.width * imgData.height;
      for (let i = 0; i < total; i++) {
        out.data[i * 4 + 3] = Math.round((out.data[i * 4 + 3] * activeAlpha[i]) / 255);
      }
      ctx.putImageData(out, 0, 0);
    },
    []
  );

  // Recompute global Beauty Face pass cleanly when sliders or brush edits change
  useEffect(() => {
    if (!open || !workImageRef.current || !origPixelsRef.current) return;

    if (showOriginal) {
      const orig = new ImageData(
        new Uint8ClampedArray(origPixelsRef.current),
        workImageRef.current.width,
        workImageRef.current.height
      );
      paintDisplayCanvas(orig, true);
      return;
    }

    const timer = window.setTimeout(() => {
      if (!workImageRef.current) return;
      const rendered = renderBeautyFace(workImageRef.current, beauty);
      beautyCacheRef.current = rendered;
      paintDisplayCanvas(rendered, false);
    }, 35);

    return () => window.clearTimeout(timer);
  }, [open, beauty, editTick, showOriginal, paintDisplayCanvas]);

  // Sync zoomRef and keep cursor position anchored after wheel zoom
  useEffect(() => {
    zoomRef.current = zoom;
    const anchor = wheelAnchorRef.current;
    const vp = viewportRef.current;
    const canvasEl = displayCanvasRef.current;
    if (!anchor || !vp || !canvasEl) return;
    wheelAnchorRef.current = null;
    const vpRect = vp.getBoundingClientRect();
    const cRect = canvasEl.getBoundingClientRect();
    const targetX = cRect.left + anchor.normX * cRect.width - vpRect.left;
    const targetY = cRect.top + anchor.normY * cRect.height - vpRect.top;
    vp.scrollLeft += targetX - anchor.pointerX;
    vp.scrollTop += targetY - anchor.pointerY;
  }, [zoom]);

  // Direct mouse wheel zoom (up to 600%) inside viewport
  useEffect(() => {
    if (!open) return;
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      const rawFactor = e.ctrlKey
        ? Math.exp(-e.deltaY * 0.01)
        : e.deltaY < 0
          ? 1.12
          : 1 / 1.12;
      const factor = Math.max(0.75, Math.min(1.35, rawFactor));
      const curr = zoomRef.current;
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, +(curr * factor).toFixed(2)));
      if (next === curr) return;

      const canvasEl = displayCanvasRef.current;
      if (canvasEl) {
        const cRect = canvasEl.getBoundingClientRect();
        const normX = cRect.width > 0 ? (e.clientX - cRect.left) / cRect.width : -1;
        const normY = cRect.height > 0 ? (e.clientY - cRect.top) / cRect.height : -1;
        if (normX >= 0 && normX <= 1 && normY >= 0 && normY <= 1) {
          const vpRect = vp.getBoundingClientRect();
          wheelAnchorRef.current = {
            normX,
            normY,
            pointerX: e.clientX - vpRect.left,
            pointerY: e.clientY - vpRect.top,
          };
        }
      }
      zoomRef.current = next;
      setZoom(next);
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, [open]);

  const pushUndo = useCallback(() => {
    if (!workImageRef.current || !workMaskRef.current) return;
    undoStackRef.current = [
      ...undoStackRef.current.slice(-(MAX_HISTORY - 1)),
      {
        pixels: new Uint8ClampedArray(workImageRef.current.data),
        mask: new Uint8ClampedArray(workMaskRef.current.alpha),
      },
    ];
    redoStackRef.current = [];
    setHistoryTick((t) => t + 1);
  }, []);

  const handleUndo = useCallback(() => {
    if (undoStackRef.current.length === 0 || !workImageRef.current || !workMaskRef.current) return;
    const prev = undoStackRef.current.pop()!;
    redoStackRef.current.push({
      pixels: new Uint8ClampedArray(workImageRef.current.data),
      mask: new Uint8ClampedArray(workMaskRef.current.alpha),
    });
    workImageRef.current.data.set(prev.pixels);
    workMaskRef.current.alpha.set(prev.mask);
    setHistoryTick((t) => t + 1);
    setEditTick((t) => t + 1);
  }, []);

  const handleRedo = useCallback(() => {
    if (redoStackRef.current.length === 0 || !workImageRef.current || !workMaskRef.current) return;
    const next = redoStackRef.current.pop()!;
    undoStackRef.current.push({
      pixels: new Uint8ClampedArray(workImageRef.current.data),
      mask: new Uint8ClampedArray(workMaskRef.current.alpha),
    });
    workImageRef.current.data.set(next.pixels);
    workMaskRef.current.alpha.set(next.mask);
    setHistoryTick((t) => t + 1);
    setEditTick((t) => t + 1);
  }, []);

  const handleResetAll = () => {
    if (!origPixelsRef.current || !origMaskRef.current || !workImageRef.current || !workMaskRef.current)
      return;
    pushUndo();
    workImageRef.current.data.set(origPixelsRef.current);
    workMaskRef.current.alpha.set(origMaskRef.current);
    setBeauty({ ...DEFAULT_BEAUTY_SETTINGS });
    setEditTick((t) => t + 1);
  };

  const getCanvasPoint = (clientX: number, clientY: number) => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = ((clientX - rect.left) / rect.width) * canvas.width;
    const y = ((clientY - rect.top) / rect.height) * canvas.height;
    const pxRadius = Math.max(3, (brushSize / 2) * (canvas.width / rect.width));
    return { x, y, pxRadius, viewX: clientX - rect.left, viewY: clientY - rect.top };
  };

  const applyStrokeSegment = (x0: number, y0: number, x1: number, y1: number, pxRadius: number) => {
    const work = workImageRef.current;
    const mask = workMaskRef.current;
    if (!work || !mask) return;
    const str = strength / 100;
    const hard = hardness / 100;

    if (tool === 'mask-erase' || tool === 'mask-restore') {
      paintMaskLine(
        mask,
        x0,
        y0,
        x1,
        y1,
        {
          mode: tool === 'mask-erase' ? 'erase' : 'restore',
          size: pxRadius * 2,
          hardness,
          opacity: strength,
        },
        1
      );
      if (beautyCacheRef.current) paintDisplayCanvas(beautyCacheRef.current, false);
      return;
    }

    const snap = strokeSnapRef.current || work.data;
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const step = Math.max(2, pxRadius * 0.35);
    const steps = Math.max(1, Math.ceil(dist / step));

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const sx = x0 + (x1 - x0) * t;
      const sy = y0 + (y1 - y0) * t;

      if (tool === 'spot-heal') {
        healBlemishSpot(work, sx, sy, pxRadius, Math.max(0.45, str));
      } else if (tool === 'face-clean') {
        applySkinSmoothDab(work, snap, sx, sy, pxRadius, str, hard);
      } else if (tool === 'dark-circle') {
        applyDarkCircleDab(work, snap, sx, sy, pxRadius, str);
      } else if (tool === 'whiten') {
        applyWhitenDab(work, snap, sx, sy, pxRadius, str);
      } else if (tool === 'sharpen') {
        applySharpenDab(work, snap, sx, sy, pxRadius, str);
      }
    }

    // Immediate crisp feedback on display canvas during painting
    paintDisplayCanvas(work, false);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (showOriginal || splitMode) return;
    if (tool === 'pan') {
      const vp = viewportRef.current;
      if (!vp) return;
      panStartRef.current = {
        clientX: e.clientX,
        clientY: e.clientY,
        scrollLeft: vp.scrollLeft,
        scrollTop: vp.scrollTop,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    const pt = getCanvasPoint(e.clientX, e.clientY);
    if (!pt || !workImageRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pushUndo();
    strokeSnapRef.current = new Uint8ClampedArray(workImageRef.current.data);
    isDrawingRef.current = true;
    lastPtRef.current = { x: pt.x, y: pt.y };
    applyStrokeSegment(pt.x, pt.y, pt.x, pt.y, pt.pxRadius);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = displayCanvasRef.current;
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      setCursorPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    }

    if (tool === 'pan' && panStartRef.current && viewportRef.current) {
      viewportRef.current.scrollLeft =
        panStartRef.current.scrollLeft - (e.clientX - panStartRef.current.clientX);
      viewportRef.current.scrollTop =
        panStartRef.current.scrollTop - (e.clientY - panStartRef.current.clientY);
      return;
    }

    if (!isDrawingRef.current || !lastPtRef.current) return;
    const pt = getCanvasPoint(e.clientX, e.clientY);
    if (!pt) return;
    // Spot heal works best on dab/short stroke
    if (tool === 'spot-heal') {
      const moved = Math.hypot(pt.x - lastPtRef.current.x, pt.y - lastPtRef.current.y);
      if (moved < pt.pxRadius * 0.45) return;
    }
    applyStrokeSegment(lastPtRef.current.x, lastPtRef.current.y, pt.x, pt.y, pt.pxRadius);
    lastPtRef.current = { x: pt.x, y: pt.y };
  };

  const handlePointerUp = () => {
    panStartRef.current = null;
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastPtRef.current = null;
    strokeSnapRef.current = null;
    // Re-apply active beauty sliders smoothly over updated brush edits
    setEditTick((t) => t + 1);
  };

  // Mobile two-finger pinch zoom
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const d = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      pinchRef.current = { startDist: Math.max(10, d), startZoom: zoom };
    }
  };
  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchRef.current) {
      const d = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const nextZoom = (pinchRef.current.startZoom * d) / pinchRef.current.startDist;
      setZoom(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, +nextZoom.toFixed(2))));
    }
  };
  const handleTouchEnd = () => {
    pinchRef.current = null;
  };

  const handleApplyAndClose = () => {
    if (!workImageRef.current || !workMaskRef.current) {
      onClose();
      return;
    }
    const finalData = renderBeautyFace(workImageRef.current, beauty);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = finalData.width;
    outCanvas.height = finalData.height;
    const ctx = outCanvas.getContext('2d');
    if (ctx) {
      ctx.putImageData(finalData, 0, 0);
    }
    onApply(outCanvas, new Uint8ClampedArray(workMaskRef.current.alpha));
    onClose();
  };

  if (!open || !sourceCanvas) return null;

  const activeToolObj = TOOL_LIST.find((t) => t.id === tool) || TOOL_LIST[0];
  const displayW = Math.max(40, Math.round(fitSize.w * zoom));
  const displayH = Math.max(40, Math.round(fitSize.h * zoom));
  const hasUndo = undoStackRef.current.length > 0 && historyTick >= 0;
  const hasRedo = redoStackRef.current.length > 0 && historyTick >= 0;

  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col bg-stone-950 text-stone-100"
      role="dialog"
      aria-modal="true"
      aria-label="Full View Touchup and Beauty Studio"
    >
      {/* Top Bar */}
      <header className="h-14 px-3 sm:px-4 flex items-center justify-between gap-2 bg-[#1a1612] border-b border-stone-800 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-[#FB923C] shrink-0" />
          <h2 className="text-xs sm:text-sm font-semibold truncate">
            Full View Touchup &amp; Beauty
          </h2>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleUndo}
            disabled={!hasUndo}
            aria-label="Undo touchup"
            className="p-2 rounded-lg text-stone-300 hover:bg-stone-800 disabled:opacity-35"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={!hasRedo}
            aria-label="Redo touchup"
            className="p-2 rounded-lg text-stone-300 hover:bg-stone-800 disabled:opacity-35"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleResetAll}
            aria-label="Reset touchup edits"
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-stone-300 hover:bg-stone-800"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>

          <button
            type="button"
            onClick={() => {
              setSplitMode((s) => !s);
              setShowOriginal(false);
            }}
            className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              splitMode
                ? 'border-[#F97316] bg-[#F97316]/15 text-[#FDBA74]'
                : 'border-stone-700 text-stone-300 hover:bg-stone-800'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            Compare
          </button>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-stone-300 hover:bg-stone-800"
          >
            <X className="w-4 h-4" />
            <span className="hidden sm:inline">Cancel</span>
          </button>

          <button
            type="button"
            onClick={handleApplyAndClose}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#F97316] text-white hover:bg-[#EA580C] transition-colors"
          >
            <Check className="w-3.5 h-3.5" />
            Apply
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Desktop Left Tool Rail */}
        <nav
          className="hidden lg:flex w-[76px] shrink-0 flex-col items-center gap-1 py-2 overflow-y-auto custom-scrollbar bg-[#1a1612] border-r border-stone-800"
          aria-label="Touchup tools"
        >
          {TOOL_LIST.map((item) => {
            const Icon = item.icon;
            const active = tool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTool(item.id);
                  setSplitMode(false);
                }}
                title={item.label}
                className={`w-[64px] py-2 rounded-lg flex flex-col items-center gap-1 transition-colors shrink-0 ${
                  active
                    ? 'bg-[#F97316]/15 text-[#FB923C]'
                    : 'text-stone-400 hover:bg-stone-800 hover:text-stone-100'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[10px] font-medium leading-none">{item.short}</span>
              </button>
            );
          })}
        </nav>

        {/* Center Full View Canvas Viewport */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#0d0a08] overflow-hidden relative">
          {/* Mobile Horizontal Tool Strip */}
          <div className="lg:hidden flex items-center gap-1 px-2 py-1.5 overflow-x-auto no-scrollbar bg-[#1a1612] border-b border-stone-800 shrink-0">
            {TOOL_LIST.map((item) => {
              const Icon = item.icon;
              const active = tool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTool(item.id);
                    setSplitMode(false);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#F97316] text-white'
                      : 'bg-stone-800/80 text-stone-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.short}
                </button>
              );
            })}
          </div>

          {/* Scrollable Zoomable Viewport */}
          <div
            ref={viewportRef}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className="flex-1 min-h-0 flex overflow-auto overscroll-contain custom-scrollbar p-4"
          >
            <div
              className="relative m-auto shrink-0 rounded-lg overflow-hidden shadow-2xl select-none touch-none"
              style={{ ...CHECKER_BG, width: displayW, height: displayH }}
            >
              <canvas
                ref={displayCanvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onPointerLeave={() => {
                  setCursorPos(null);
                  handlePointerUp();
                }}
                style={{ width: displayW, height: displayH }}
                className={`block ${
                  splitMode || showOriginal
                    ? 'cursor-default'
                    : tool === 'pan'
                      ? 'cursor-grab active:cursor-grabbing'
                      : 'cursor-none'
                }`}
              />

              {/* Split Before/After Comparison Overlay */}
              {splitMode && origPreviewUrl && (
                <>
                  <img
                    src={origPreviewUrl}
                    alt="Original before touchup"
                    className="absolute inset-0 w-full h-full object-fill pointer-events-none"
                    style={{ clipPath: `inset(0 ${100 - compareSplit}% 0 0)` }}
                  />
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-white shadow pointer-events-none"
                    style={{ left: `${compareSplit}%` }}
                  />
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={compareSplit}
                    onChange={(e) => setCompareSplit(Number(e.target.value))}
                    aria-label="Before and after touchup split slider"
                    className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
                  />
                  <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/65 text-[10px] font-medium text-white pointer-events-none">
                    Before
                  </span>
                  <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-black/65 text-[10px] font-medium text-white pointer-events-none">
                    After
                  </span>
                </>
              )}

              {/* Live brush cursor ring */}
              {tool !== 'pan' && !splitMode && !showOriginal && cursorPos && (
                <div
                  className={`pointer-events-none absolute rounded-full border shadow-[0_0_0_1px_rgba(0,0,0,0.75)] ${
                    tool === 'spot-heal' ? 'border-[#FB923C]' : 'border-white'
                  }`}
                  style={{
                    width: brushSize,
                    height: brushSize,
                    left: cursorPos.x - brushSize / 2,
                    top: cursorPos.y - brushSize / 2,
                  }}
                />
              )}
            </div>
          </div>

          {/* Floating Bottom Zoom + Hold Before Bar */}
          <div className="px-3 py-2 bg-[#1a1612] border-t border-stone-800 flex items-center justify-between gap-2 text-[11px] shrink-0">
            <span className="hidden sm:inline text-stone-400 truncate">
              {activeToolObj.hint}
            </span>

            <div className="flex items-center gap-1 ml-auto shrink-0">
              <button
                type="button"
                onPointerDown={() => setShowOriginal(true)}
                onPointerUp={() => setShowOriginal(false)}
                onPointerLeave={() => setShowOriginal(false)}
                className="px-2 py-1 rounded bg-stone-800 hover:bg-stone-700 text-stone-200 font-medium mr-1"
              >
                Hold Original
              </button>
              <button
                type="button"
                onClick={() =>
                  setZoom((z) => Math.max(MIN_ZOOM, +(z - (z > 2 ? 0.5 : 0.25)).toFixed(2)))
                }
                disabled={zoom <= MIN_ZOOM}
                aria-label="Zoom out"
                className="p-1.5 rounded hover:bg-stone-800 text-stone-200 disabled:opacity-35"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <input
                type="range"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={0.05}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                aria-label="Zoom level slider"
                className="hidden sm:block w-24 accent-[#F97316] cursor-pointer"
              />
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="font-mono tabular-nums w-12 text-center py-1 rounded hover:bg-stone-800 text-stone-200"
                title="Click to reset zoom to fit"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() =>
                  setZoom((z) => Math.min(MAX_ZOOM, +(z + (z >= 2 ? 0.5 : 0.25)).toFixed(2)))
                }
                disabled={zoom >= MAX_ZOOM}
                aria-label="Zoom in"
                className="p-1.5 rounded hover:bg-stone-800 text-stone-200 disabled:opacity-35"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                aria-label="Fit to screen"
                className="p-1.5 rounded hover:bg-stone-800 text-stone-200"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Right Controls Sidebar (Brush + Auto Beauty Face) */}
        <aside className="w-full lg:w-[276px] max-h-[34dvh] lg:max-h-full lg:h-full min-h-0 shrink-0 flex flex-col overflow-hidden bg-[#1a1612] border-t lg:border-t-0 lg:border-l border-stone-800">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar p-4 pb-8 space-y-4">
            {tool !== 'pan' && (
              <SectionGroup title={`${activeToolObj.label} Brush`}>
                <SliderRow
                  label="Brush Size"
                  value={brushSize}
                  min={6}
                  max={110}
                  unit="px"
                  onChange={setBrushSize}
                />
                <SliderRow
                  label="Strength"
                  value={strength}
                  min={10}
                  max={100}
                  unit="%"
                  onChange={setStrength}
                />
                {(tool === 'face-clean' || tool === 'mask-erase' || tool === 'mask-restore') && (
                  <SliderRow
                    label="Hardness"
                    value={hardness}
                    min={0}
                    max={100}
                    unit="%"
                    onChange={setHardness}
                  />
                )}
              </SectionGroup>
            )}

            <SectionGroup title="Beauty Face Presets">
              <div className="grid grid-cols-2 gap-1.5">
                {BEAUTY_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setBeauty({ ...p.settings })}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-stone-800 hover:bg-stone-700 text-stone-200 transition-colors"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </SectionGroup>

            <SectionGroup title="Auto Face Retouch">
              <SliderRow
                label="Skin Smooth"
                value={beauty.skinSmooth}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => setBeauty((b) => ({ ...b, skinSmooth: v }))}
              />
              <SliderRow
                label="Face Brighten"
                value={beauty.brighten}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => setBeauty((b) => ({ ...b, brighten: v }))}
              />
              <SliderRow
                label="Beauty Glow"
                value={beauty.glow}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => setBeauty((b) => ({ ...b, glow: v }))}
              />
              <SliderRow
                label="Rosy Tone"
                value={beauty.rosyTone}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => setBeauty((b) => ({ ...b, rosyTone: v }))}
              />
              <SliderRow
                label="Warmth"
                value={beauty.warmth}
                min={-50}
                max={50}
                onChange={(v) => setBeauty((b) => ({ ...b, warmth: v }))}
              />
              <SliderRow
                label="Clarity / Sharp"
                value={beauty.clarity}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => setBeauty((b) => ({ ...b, clarity: v }))}
              />
            </SectionGroup>

            <p className="text-[11px] leading-relaxed text-stone-400">
              Tip: Use <strong className="text-stone-200">mouse scroll wheel</strong> (or pinch on
              mobile) to zoom up to 600% for crisp acne and edge retouching.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
