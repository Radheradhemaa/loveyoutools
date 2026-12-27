import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  X,
  Check,
  Undo,
  Redo,
  RotateCcw,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Hand,
  Eraser,
  Paintbrush,
  Wand2,
  Sparkles,
  Droplets,
  Sun,
  Moon,
  CircleDot,
  Smile,
  Crosshair,
  Eye,
  Copy,
  Zap,
  SlidersHorizontal,
} from 'lucide-react';
import {
  applyAcneHealAt,
  applySkinGlowAt,
  applyFrequencySkinSmoothAt,
  applyDodgeBurnAt,
  applySharpenAt,
  applyCloneHealAt,
  applyEdgeSmoothAt,
  applyEdgeDehaloAt,
  applyMagicEraseFloodAt,
} from '../lib/touchupCanvas';

export type StudioToolId =
  | 'acne-remove'
  | 'erase'
  | 'restore'
  | 'magic-erase'
  | 'clone'
  | 'smooth'
  | 'skin-glow'
  | 'brighten'
  | 'darken'
  | 'sharpen'
  | 'dehalo'
  | 'edge-smooth'
  | 'pan';

interface TouchupStudioModalProps {
  isOpen: boolean;
  currentSrc: string;
  originalSrc: string;
  initialBgColor?: string;
  initialTool?: string;
  onApply: (dataUrl: string) => void;
  onClose: () => void;
}

interface ToolMeta {
  id: StudioToolId;
  label: string;
  shortLabel: string;
  hint: string;
  category: 'cutout' | 'retouch' | 'nav';
  icon: React.FC<{ className?: string }>;
  defaultSize: number;
  defaultStrength: number;
  usesSoftness?: boolean;
  usesStrength?: boolean;
  usesTolerance?: boolean;
  usesClone?: boolean;
}

const STUDIO_TOOLS: ToolMeta[] = [
  {
    id: 'acne-remove',
    label: 'Acne & Blemish',
    shortLabel: 'Acne',
    hint: 'Click or dab on pimples, moles, or dark spots to heal cleanly while keeping skin pores.',
    category: 'retouch',
    icon: CircleDot,
    defaultSize: 22,
    defaultStrength: 88,
    usesStrength: true,
  },
  {
    id: 'erase',
    label: 'Eraser Brush',
    shortLabel: 'Erase',
    hint: 'Erase unwanted background bits with crisp native-resolution precision.',
    category: 'cutout',
    icon: Eraser,
    defaultSize: 28,
    defaultStrength: 100,
    usesSoftness: true,
    usesStrength: true,
  },
  {
    id: 'restore',
    label: 'Restore Brush',
    shortLabel: 'Restore',
    hint: 'Paint back original pixels 1:1 from the unedited photo (great for hair, ears & collars).',
    category: 'cutout',
    icon: Paintbrush,
    defaultSize: 28,
    defaultStrength: 100,
    usesSoftness: true,
    usesStrength: true,
  },
  {
    id: 'magic-erase',
    label: 'Magic Eraser',
    shortLabel: 'Magic',
    hint: 'Tap a solid background patch to flood-erase similar connected pixels.',
    category: 'cutout',
    icon: Wand2,
    defaultSize: 24,
    defaultStrength: 100,
    usesTolerance: true,
  },
  {
    id: 'clone',
    label: 'Clone / Heal',
    shortLabel: 'Clone',
    hint: 'Alt+Click or tap "Pick Source" on clean skin/fabric, then paint to patch flaws.',
    category: 'retouch',
    icon: Copy,
    defaultSize: 28,
    defaultStrength: 85,
    usesStrength: true,
    usesClone: true,
  },
  {
    id: 'smooth',
    label: 'Skin Smooth',
    shortLabel: 'Skin',
    hint: 'Frequency-separation smooth evens skin tone while preserving natural pores & sharpness.',
    category: 'retouch',
    icon: Smile,
    defaultSize: 36,
    defaultStrength: 55,
    usesStrength: true,
  },
  {
    id: 'skin-glow',
    label: 'Skin Glow',
    shortLabel: 'Glow',
    hint: 'Adds subtle natural studio radiance without washing out facial detail.',
    category: 'retouch',
    icon: Sparkles,
    defaultSize: 42,
    defaultStrength: 45,
    usesStrength: true,
  },
  {
    id: 'brighten',
    label: 'Brighten (Dodge)',
    shortLabel: 'Brighten',
    hint: 'Soften under-eye shadows or brighten eyes/teeth naturally.',
    category: 'retouch',
    icon: Sun,
    defaultSize: 30,
    defaultStrength: 40,
    usesStrength: true,
  },
  {
    id: 'darken',
    label: 'Darken (Burn)',
    shortLabel: 'Darken',
    hint: 'Deepen eyebrows, eyelashes, hair, or overly bright glare spots.',
    category: 'retouch',
    icon: Moon,
    defaultSize: 28,
    defaultStrength: 38,
    usesStrength: true,
  },
  {
    id: 'sharpen',
    label: 'Detail Sharpen',
    shortLabel: 'Sharpen',
    hint: 'Crisp unsharp boost for eyes, eyelashes, lips, glasses, and fine hair.',
    category: 'retouch',
    icon: Zap,
    defaultSize: 26,
    defaultStrength: 55,
    usesStrength: true,
  },
  {
    id: 'dehalo',
    label: 'Edge De-Halo',
    shortLabel: 'De-Halo',
    hint: 'Removes white or color fringe halos along cutout hair and shoulder borders.',
    category: 'cutout',
    icon: Crosshair,
    defaultSize: 28,
    defaultStrength: 75,
    usesStrength: true,
  },
  {
    id: 'edge-smooth',
    label: 'Edge Smooth',
    shortLabel: 'Edge AA',
    hint: 'Anti-aliases jagged cutout edges only—never blurs interior subject pixels.',
    category: 'cutout',
    icon: Droplets,
    defaultSize: 24,
    defaultStrength: 65,
    usesStrength: true,
  },
  {
    id: 'pan',
    label: 'Pan / Move',
    shortLabel: 'Pan',
    hint: 'Drag to move around the zoomed photo. Tip: hold Spacebar from any tool to pan.',
    category: 'nav',
    icon: Hand,
    defaultSize: 24,
    defaultStrength: 100,
  },
];

const BG_SWATCHES = [
  { id: 'checker', label: 'Transparent Grid', color: 'checker' },
  { id: '#ffffff', label: 'White', color: '#ffffff' },
  { id: '#0000ff', label: 'Blue', color: '#0000ff' },
  { id: '#e6f0ff', label: 'Light Blue', color: '#e6f0ff' },
  { id: '#7ec8e3', label: 'Sky Blue', color: '#7ec8e3' },
  { id: '#e5e7eb', label: 'Light Grey', color: '#e5e7eb' },
];

const mapInitialTool = (raw?: string): StudioToolId => {
  if (!raw) return 'erase';
  if (raw === 'retouch') return 'smooth';
  const match = STUDIO_TOOLS.find((t) => t.id === raw);
  return match ? match.id : 'erase';
};

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const CHECKER_STYLE: React.CSSProperties = {
  backgroundColor: '#f8fafc',
  backgroundImage:
    'linear-gradient(45deg, #cbd5e1 25%, transparent 25%), linear-gradient(-45deg, #cbd5e1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #cbd5e1 75%), linear-gradient(-45deg, transparent 75%, #cbd5e1 75%)',
  backgroundSize: '16px 16px',
  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
};

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });

export default function TouchupStudioModal({
  isOpen,
  currentSrc,
  originalSrc,
  initialBgColor,
  initialTool,
  onApply,
  onClose,
}: TouchupStudioModalProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const workCanvasRef = useRef<HTMLCanvasElement>(null);
  const origCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const origPatternRef = useRef<CanvasPattern | null>(null);
  const initialImageDataRef = useRef<ImageData | null>(null);

  // History stack of native ImageData snapshots (lossless)
  const historyRef = useRef<ImageData[]>([]);
  const historyIdxRef = useRef(-1);
  const maxHistoryRef = useRef(8);
  const [historyMeta, setHistoryMeta] = useState({ idx: -1, len: 0 });

  // Canvas state
  const [natSize, setNatSize] = useState<{ w: number; h: number } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Tool & brush settings
  const [activeTool, setActiveTool] = useState<StudioToolId>(() => mapInitialTool(initialTool));
  const [brushSize, setBrushSize] = useState(28);
  const [brushSoftness, setBrushSoftness] = useState(35);
  const [brushStrength, setBrushStrength] = useState(85);
  const [magicTolerance, setMagicTolerance] = useState(28);
  const [cloneHeal, setCloneHeal] = useState(true);
  const [isPickingClone, setIsPickingClone] = useState(false);
  const [cloneSource, setCloneSource] = useState<{ x: number; y: number } | null>(null);
  const cloneOffsetRef = useRef<{ dx: number; dy: number } | null>(null);

  // Viewport transform (zoom/pan)
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  useEffect(() => {
    panRef.current = pan;
  }, [pan]);

  // Preview options
  const [previewBg, setPreviewBg] = useState<string>(() => {
    if (initialBgColor && initialBgColor !== 'transparent' && initialBgColor !== 'custom-image') {
      return initialBgColor;
    }
    return 'checker';
  });
  const [showCompare, setShowCompare] = useState(false);
  const [isSpaceDown, setIsSpaceDown] = useState(false);
  const [showMobileOptions, setShowMobileOptions] = useState(false);
  const [isModified, setIsModified] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Cursor indicator in screen coordinates relative to viewport
  const [cursorInfo, setCursorInfo] = useState<{ x: number; y: number; imgX: number; imgY: number } | null>(null);

  // Pointer gesture refs
  const isDrawingRef = useRef(false);
  const isPanningRef = useRef(false);
  const panStartRef = useRef<{ cx: number; cy: number; px: number; py: number } | null>(null);
  const lastImgPosRef = useRef<{ x: number; y: number } | null>(null);
  const lastStampPosRef = useRef<{ x: number; y: number } | null>(null);
  const strokeModifiedRef = useRef(false);
  const preStrokeDataRef = useRef<ImageData | null>(null);

  // Multi-touch pinch zoom state
  const pinchRef = useRef<{
    active: boolean;
    dist: number;
    midX: number;
    midY: number;
    startZoom: number;
    startPan: { x: number; y: number };
  } | null>(null);

  const activeToolMeta = STUDIO_TOOLS.find((t) => t.id === activeTool) || STUDIO_TOOLS[0];
  const effectivePanMode = activeTool === 'pan' || isSpaceDown;

  const fitToViewport = useCallback((w: number, h: number) => {
    const vp = viewportRef.current;
    if (!vp || w <= 0 || h <= 0) return;
    const rect = vp.getBoundingClientRect();
    const padX = rect.width < 640 ? 24 : 56;
    const padY = rect.height < 500 ? 24 : 56;
    const fitZ = clamp(
      Math.min((rect.width - padX) / w, (rect.height - padY) / h),
      0.15,
      3.5
    );
    setZoom(fitZ);
    setPan({ x: 0, y: 0 });
  }, []);

  // Load images at EXACT FULL NATIVE RESOLUTION when modal opens
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    setIsLoading(true);
    setLoadError(null);
    setIsModified(false);
    setShowCompare(false);
    setCloneSource(null);
    cloneOffsetRef.current = null;
    setIsPickingClone(false);
    setActiveTool(mapInitialTool(initialTool));
    setPreviewBg(
      initialBgColor && initialBgColor !== 'transparent' && initialBgColor !== 'custom-image'
        ? initialBgColor
        : 'checker'
    );

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    (async () => {
      try {
        const [curImg, origImg] = await Promise.all([
          loadImage(currentSrc),
          originalSrc && originalSrc !== currentSrc ? loadImage(originalSrc) : Promise.resolve(null),
        ]);
        if (cancelled) return;

        const w = Math.max(1, curImg.naturalWidth || curImg.width);
        const h = Math.max(1, curImg.naturalHeight || curImg.height);

        // Build full native-res original reference canvas (for 1:1 Restore & Before/After compare)
        const origCanvas = document.createElement('canvas');
        origCanvas.width = w;
        origCanvas.height = h;
        const oCtx = origCanvas.getContext('2d');
        if (oCtx) {
          oCtx.imageSmoothingEnabled = true;
          oCtx.imageSmoothingQuality = 'high';
          oCtx.drawImage(origImg || curImg, 0, 0, w, h);
        }
        origCanvasRef.current = origCanvas;

        // Assign size so <canvas> is mounted at exact native pixels
        setNatSize({ w, h });

        // Next frame guarantees workCanvasRef is attached with exact width/height
        requestAnimationFrame(() => {
          if (cancelled) return;
          const workCanvas = workCanvasRef.current;
          if (!workCanvas) return;
          workCanvas.width = w;
          workCanvas.height = h;
          const wCtx = workCanvas.getContext('2d', { willReadFrequently: true });
          if (!wCtx) return;

          wCtx.clearRect(0, 0, w, h);
          wCtx.imageSmoothingEnabled = false; // 1:1 exact pixel copy, zero blur!
          wCtx.drawImage(curImg, 0, 0, w, h);

          origPatternRef.current = wCtx.createPattern(origCanvas, 'no-repeat');

          const pixels = w * h;
          maxHistoryRef.current = pixels > 3_500_000 ? 6 : 10;

          const baseData = wCtx.getImageData(0, 0, w, h);
          initialImageDataRef.current = baseData;
          historyRef.current = [baseData];
          historyIdxRef.current = 0;
          setHistoryMeta({ idx: 0, len: 1 });

          fitToViewport(w, h);
          setIsLoading(false);
        });
      } catch {
        if (!cancelled) {
          setLoadError('Could not load image at full resolution. Please close and try again.');
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      document.body.style.overflow = prevOverflow;
      historyRef.current = [];
      historyIdxRef.current = -1;
      initialImageDataRef.current = null;
      origCanvasRef.current = null;
      origPatternRef.current = null;
      preStrokeDataRef.current = null;
    };
  }, [isOpen, currentSrc, originalSrc, initialBgColor, initialTool, fitToViewport]);

  // Refit on window resize when user hasn't heavily zoomed
  useEffect(() => {
    if (!isOpen || !natSize) return;
    const onResize = () => {
      fitToViewport(natSize.w, natSize.h);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [isOpen, natSize, fitToViewport]);

  const pushSnapshot = useCallback((snapshot: ImageData) => {
    const idx = historyIdxRef.current;
    const next = historyRef.current.slice(0, idx + 1);
    next.push(snapshot);
    const limit = maxHistoryRef.current;
    if (next.length > limit) {
      next.splice(0, next.length - limit);
    }
    historyRef.current = next;
    historyIdxRef.current = next.length - 1;
    setHistoryMeta({ idx: historyIdxRef.current, len: next.length });
    setIsModified(true);
  }, []);

  const handleUndo = useCallback(() => {
    const canvas = workCanvasRef.current;
    if (!canvas || historyIdxRef.current <= 0) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const nextIdx = historyIdxRef.current - 1;
    historyIdxRef.current = nextIdx;
    ctx.putImageData(historyRef.current[nextIdx], 0, 0);
    setHistoryMeta({ idx: nextIdx, len: historyRef.current.length });
    setIsModified(nextIdx > 0);
  }, []);

  const handleRedo = useCallback(() => {
    const canvas = workCanvasRef.current;
    if (!canvas || historyIdxRef.current >= historyRef.current.length - 1) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const nextIdx = historyIdxRef.current + 1;
    historyIdxRef.current = nextIdx;
    ctx.putImageData(historyRef.current[nextIdx], 0, 0);
    setHistoryMeta({ idx: nextIdx, len: historyRef.current.length });
    setIsModified(nextIdx > 0);
  }, []);

  const handleReset = useCallback(() => {
    const canvas = workCanvasRef.current;
    const base = initialImageDataRef.current;
    if (!canvas || !base) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.putImageData(base, 0, 0);
    pushSnapshot(new ImageData(new Uint8ClampedArray(base.data), base.width, base.height));
  }, [pushSnapshot]);

  const handleApply = useCallback(() => {
    const canvas = workCanvasRef.current;
    if (!canvas || isSaving) return;
    setIsSaving(true);
    // Defer slightly so button shows busy state cleanly
    requestAnimationFrame(() => {
      try {
        const pngDataUrl = canvas.toDataURL('image/png', 1.0);
        onApply(pngDataUrl);
      } finally {
        setIsSaving(false);
      }
    });
  }, [isSaving, onApply]);

  const selectTool = useCallback((id: StudioToolId) => {
    setActiveTool(id);
    const meta = STUDIO_TOOLS.find((t) => t.id === id);
    if (meta && id !== 'pan' && id !== 'magic-erase') {
      // Scale sensible default brush relative to native image size
      const minDim = natSize ? Math.min(natSize.w, natSize.h) : 800;
      const scaleFactor = clamp(minDim / 700, 0.65, 2.8);
      setBrushSize(Math.round(clamp(meta.defaultSize * scaleFactor, 8, 180)));
      setBrushStrength(meta.defaultStrength);
    }
    if (id !== 'clone') {
      setIsPickingClone(false);
    }
  }, [natSize]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setIsSpaceDown(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (e.key === '[') {
        setBrushSize((s) => Math.max(4, Math.round(s - (s > 40 ? 6 : 3))));
      } else if (e.key === ']') {
        setBrushSize((s) => Math.min(200, Math.round(s + (s >= 40 ? 6 : 3))));
      } else if (e.key === '0' && natSize) {
        fitToViewport(natSize.w, natSize.h);
      } else if (e.key === '1') {
        setZoom(1);
        setPan({ x: 0, y: 0 });
      } else if (e.key === 'Escape') {
        if (isPickingClone) {
          setIsPickingClone(false);
        } else if (!isDrawingRef.current) {
          onClose();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setIsSpaceDown(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [isOpen, handleUndo, handleRedo, fitToViewport, natSize, isPickingClone, onClose]);

  // Convert client pointer to exact native canvas pixel coordinates
  const clientToImagePos = useCallback((clientX: number, clientY: number) => {
    const canvas = workCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = ((clientX - rect.left) / rect.width) * canvas.width;
    const y = ((clientY - rect.top) / rect.height) * canvas.height;
    return { x, y };
  }, []);

  // Native-res feathered erase / 1:1 restore stamp
  const stampNativeBrushDot = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      x: number,
      y: number,
      radius: number,
      mode: 'erase' | 'restore',
      softnessPct: number,
      strengthPct: number
    ) => {
      const r = Math.max(1.5, radius);
      const alpha = clamp(strengthPct / 100, 0.05, 1);
      const soft = clamp(softnessPct, 0, 100) / 100;

      ctx.save();
      if (mode === 'erase') {
        ctx.globalCompositeOperation = 'destination-out';
        if (soft <= 0.03 && alpha >= 0.98) {
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(0,0,0,1)';
          ctx.fill();
        } else {
          const innerR = Math.max(0, r * (1 - soft));
          const grad = ctx.createRadialGradient(x, y, innerR, x, y, r);
          grad.addColorStop(0, `rgba(0,0,0,${alpha})`);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // Restore: exact 1:1 native original pixels clipped with feathered mask
        const origCanvas = origCanvasRef.current;
        if (!origCanvas) {
          ctx.restore();
          return;
        }
        ctx.globalCompositeOperation = 'source-over';
        if (soft <= 0.03 && alpha >= 0.98) {
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(origCanvas, 0, 0);
        } else {
          const size = Math.ceil(r * 2 + 4);
          const off = document.createElement('canvas');
          off.width = size;
          off.height = size;
          const oCtx = off.getContext('2d');
          if (oCtx) {
            const sx = x - size / 2;
            const sy = y - size / 2;
            oCtx.drawImage(origCanvas, sx, sy, size, size, 0, 0, size, size);
            oCtx.globalCompositeOperation = 'destination-in';
            const innerR = Math.max(0, r * (1 - soft));
            const grad = oCtx.createRadialGradient(size / 2, size / 2, innerR, size / 2, size / 2, r);
            grad.addColorStop(0, `rgba(0,0,0,${alpha})`);
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            oCtx.fillStyle = grad;
            oCtx.fillRect(0, 0, size, size);
            ctx.drawImage(off, sx, sy);
          }
        }
      }
      ctx.restore();
    },
    []
  );

  // Apply one brush dab for pixel-level retouch tools
  const applyRetouchDab = useCallback(
    (x: number, y: number): boolean => {
      const canvas = workCanvasRef.current;
      if (!canvas) return false;
      const radius = Math.max(3, brushSize / 2);

      switch (activeTool) {
        case 'acne-remove':
          return applyAcneHealAt(canvas, x, y, radius, brushStrength);
        case 'smooth':
          return applyFrequencySkinSmoothAt(canvas, x, y, radius, brushStrength);
        case 'skin-glow':
          return applySkinGlowAt(canvas, x, y, radius, brushStrength);
        case 'brighten':
          return applyDodgeBurnAt(canvas, x, y, radius, brushStrength, 'brighten');
        case 'darken':
          return applyDodgeBurnAt(canvas, x, y, radius, brushStrength, 'darken');
        case 'sharpen':
          return applySharpenAt(canvas, x, y, radius, brushStrength);
        case 'dehalo':
          return applyEdgeDehaloAt(canvas, x, y, radius, brushStrength);
        case 'edge-smooth':
          return applyEdgeSmoothAt(canvas, x, y, radius, brushStrength);
        case 'clone': {
          if (!cloneSource) return false;
          if (!cloneOffsetRef.current) {
            cloneOffsetRef.current = { dx: cloneSource.x - x, dy: cloneSource.y - y };
          }
          const srcX = x + cloneOffsetRef.current.dx;
          const srcY = y + cloneOffsetRef.current.dy;
          return applyCloneHealAt(canvas, srcX, srcY, x, y, radius, brushStrength, cloneHeal);
        }
        case 'magic-erase':
          return applyMagicEraseFloodAt(canvas, x, y, magicTolerance);
        case 'erase':
        case 'restore': {
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return false;
          stampNativeBrushDot(ctx, x, y, radius, activeTool, brushSoftness, brushStrength);
          return true;
        }
        default:
          return false;
      }
    },
    [
      activeTool,
      brushSize,
      brushSoftness,
      brushStrength,
      cloneHeal,
      cloneSource,
      magicTolerance,
      stampNativeBrushDot,
    ]
  );

  // Wheel zoom anchored smoothly around the mouse cursor
  const handleWheel = (e: React.WheelEvent) => {
    if (!natSize) return;
    e.preventDefault();
    const vp = viewportRef.current;
    if (!vp) return;
    const rect = vp.getBoundingClientRect();
    const curZ = zoomRef.current;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const nextZ = clamp(curZ * factor, 0.15, 6);
    if (nextZ === curZ) return;

    const mx = e.clientX - (rect.left + rect.width / 2);
    const my = e.clientY - (rect.top + rect.height / 2);
    const ratio = nextZ / curZ;
    setPan((prev) => ({
      x: mx - (mx - prev.x) * ratio,
      y: my - (my - prev.y) * ratio,
    }));
    setZoom(nextZ);
  };

  const updateCursorFromClient = (clientX: number, clientY: number) => {
    const vp = viewportRef.current;
    if (!vp) return;
    const rect = vp.getBoundingClientRect();
    const imgPos = clientToImagePos(clientX, clientY);
    setCursorInfo({
      x: clientX - rect.left,
      y: clientY - rect.top,
      imgX: imgPos ? imgPos.x : 0,
      imgY: imgPos ? imgPos.y : 0,
    });
  };

  const finishStroke = useCallback(() => {
    if (isDrawingRef.current) {
      isDrawingRef.current = false;
      const canvas = workCanvasRef.current;
      if (canvas && strokeModifiedRef.current) {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          pushSnapshot(ctx.getImageData(0, 0, canvas.width, canvas.height));
        }
      }
      strokeModifiedRef.current = false;
      preStrokeDataRef.current = null;
      lastImgPosRef.current = null;
      lastStampPosRef.current = null;
    }
    if (isPanningRef.current) {
      isPanningRef.current = false;
      panStartRef.current = null;
    }
  }, [pushSnapshot]);

  const handlePointerDown = (clientX: number, clientY: number, altKey: boolean, button: number) => {
    if (isLoading || loadError || showCompare) return;

    // Middle-click, Spacebar, or Pan tool => Pan canvas
    if (effectivePanMode || button === 1) {
      isPanningRef.current = true;
      panStartRef.current = { cx: clientX, cy: clientY, px: panRef.current.x, py: panRef.current.y };
      return;
    }

    const pos = clientToImagePos(clientX, clientY);
    const canvas = workCanvasRef.current;
    if (!pos || !canvas) return;
    if (pos.x < 0 || pos.y < 0 || pos.x > canvas.width || pos.y > canvas.height) return;

    // Clone source pick (Alt+Click OR Pick Source button active)
    if (activeTool === 'clone' && (altKey || isPickingClone)) {
      setCloneSource({ x: pos.x, y: pos.y });
      cloneOffsetRef.current = null;
      setIsPickingClone(false);
      return;
    }

    if (activeTool === 'clone' && !cloneSource) {
      // Prompt user to tap source first gracefully by setting picking mode
      setIsPickingClone(true);
      return;
    }

    isDrawingRef.current = true;
    strokeModifiedRef.current = false;
    lastImgPosRef.current = pos;
    lastStampPosRef.current = pos;
    if (activeTool === 'clone' && cloneSource) {
      cloneOffsetRef.current = { dx: cloneSource.x - pos.x, dy: cloneSource.y - pos.y };
    }

    const modified = applyRetouchDab(pos.x, pos.y);
    if (modified) strokeModifiedRef.current = true;
  };

  const handlePointerMove = (clientX: number, clientY: number) => {
    updateCursorFromClient(clientX, clientY);

    if (isPanningRef.current && panStartRef.current) {
      const dx = clientX - panStartRef.current.cx;
      const dy = clientY - panStartRef.current.cy;
      setPan({ x: panStartRef.current.px + dx, y: panStartRef.current.py + dy });
      return;
    }

    if (!isDrawingRef.current || activeTool === 'magic-erase') return;
    const pos = clientToImagePos(clientX, clientY);
    if (!pos) return;

    const last = lastImgPosRef.current || pos;
    const anchor = lastStampPosRef.current || last;
    const dist = Math.hypot(pos.x - anchor.x, pos.y - anchor.y);

    if (activeTool === 'erase' || activeTool === 'restore') {
      const step = Math.max(1.5, brushSize * (brushSoftness > 5 ? 0.16 : 0.22));
      const steps = Math.max(1, Math.ceil(dist / step));
      const canvas = workCanvasRef.current;
      const ctx = canvas?.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        const effStrength = steps > 1 && brushStrength < 98 ? Math.max(8, brushStrength * 0.45) : brushStrength;
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          stampNativeBrushDot(
            ctx,
            anchor.x + (pos.x - anchor.x) * t,
            anchor.y + (pos.y - anchor.y) * t,
            brushSize / 2,
            activeTool,
            brushSoftness,
            effStrength
          );
        }
        strokeModifiedRef.current = true;
        lastStampPosRef.current = pos;
      }
    } else {
      const minStep = Math.max(
        2.5,
        brushSize * (activeTool === 'acne-remove' ? 0.36 : activeTool === 'clone' ? 0.22 : 0.24)
      );
      if (dist >= minStep) {
        const modified = applyRetouchDab(pos.x, pos.y);
        if (modified) strokeModifiedRef.current = true;
        lastStampPosRef.current = pos;
      }
    }
    lastImgPosRef.current = pos;
  };

  // Touch handlers (1 finger draw/pan, 2 fingers pinch-zoom + pan)
  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      e.preventDefault();
      finishStroke();
      const [t0, t1] = [e.touches[0], e.touches[1]];
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      pinchRef.current = {
        active: true,
        dist: Math.max(1, dist),
        midX: (t0.clientX + t1.clientX) / 2,
        midY: (t0.clientY + t1.clientY) / 2,
        startZoom: zoomRef.current,
        startPan: { ...panRef.current },
      };
      return;
    }
    if (e.touches.length === 1 && !pinchRef.current?.active) {
      const t = e.touches[0];
      updateCursorFromClient(t.clientX, t.clientY);
      handlePointerDown(t.clientX, t.clientY, false, 0);
    }
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchRef.current?.active) {
      e.preventDefault();
      const [t0, t1] = [e.touches[0], e.touches[1]];
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const midX = (t0.clientX + t1.clientX) / 2;
      const midY = (t0.clientY + t1.clientY) / 2;
      const scale = dist / pinchRef.current.dist;
      const nextZ = clamp(pinchRef.current.startZoom * scale, 0.15, 6);
      setZoom(nextZ);
      setPan({
        x: pinchRef.current.startPan.x + (midX - pinchRef.current.midX),
        y: pinchRef.current.startPan.y + (midY - pinchRef.current.midY),
      });
      return;
    }
    if (e.touches.length === 1 && !pinchRef.current?.active) {
      e.preventDefault();
      const t = e.touches[0];
      handlePointerMove(t.clientX, t.clientY);
    }
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length < 2 && pinchRef.current?.active) {
      pinchRef.current = null;
    }
    if (e.touches.length === 0) {
      finishStroke();
      setCursorInfo(null);
    }
  };

  if (!isOpen) return null;

  const cursorDiameterPx = Math.max(8, brushSize * zoom);
  const showBrushRing =
    !isLoading &&
    !loadError &&
    !effectivePanMode &&
    !showCompare &&
    activeTool !== 'magic-erase' &&
    cursorInfo !== null;

  const cloneScreenPos = (() => {
    if (!cloneSource || !workCanvasRef.current || !viewportRef.current || activeTool !== 'clone') {
      return null;
    }
    const cRect = workCanvasRef.current.getBoundingClientRect();
    const vRect = viewportRef.current.getBoundingClientRect();
    const target =
      isDrawingRef.current && cloneOffsetRef.current && cursorInfo
        ? {
            x: cursorInfo.imgX + cloneOffsetRef.current.dx,
            y: cursorInfo.imgY + cloneOffsetRef.current.dy,
          }
        : cloneSource;
    return {
      x: cRect.left - vRect.left + (target.x / workCanvasRef.current.width) * cRect.width,
      y: cRect.top - vRect.top + (target.y / workCanvasRef.current.height) * cRect.height,
    };
  })();

  const bgStyle: React.CSSProperties =
    previewBg === 'checker' ? CHECKER_STYLE : { backgroundColor: previewBg };

  const cutoutTools = STUDIO_TOOLS.filter((t) => t.category === 'cutout');
  const retouchTools = STUDIO_TOOLS.filter((t) => t.category === 'retouch');

  return (
    <div
      data-touchup-studio="true"
      data-touchup-keep-open="true"
      role="dialog"
      aria-modal="true"
      aria-label="Full-View Touchup Studio"
      className="fixed inset-0 z-[9999] bg-slate-950 text-slate-100 flex flex-col select-none overflow-hidden"
    >
      {/* Top Studio Header */}
      <header className="shrink-0 h-[52px] px-2.5 sm:px-4 bg-slate-900/95 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            title="Close (Esc)"
            aria-label="Close Touchup Studio"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-xs sm:text-sm font-bold text-white truncate">Touchup Studio</h2>
              {natSize && (
                <span className="hidden md:inline-flex items-center px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-mono text-emerald-300 shrink-0">
                  {natSize.w} × {natSize.h} px · Original
                </span>
              )}
            </div>
            <p className="hidden sm:block text-[10px] text-slate-400 truncate">
              Full native resolution · zero blur editing
            </p>
          </div>
        </div>

        {/* Center Undo/Redo/Compare */}
        <div className="flex items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={handleUndo}
            disabled={historyMeta.idx <= 0}
            className="p-1.5 rounded-lg bg-slate-800/80 border border-slate-700 text-slate-200 hover:bg-slate-700 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
          >
            <Undo className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={historyMeta.idx >= historyMeta.len - 1}
            className="p-1.5 rounded-lg bg-slate-800/80 border border-slate-700 text-slate-200 hover:bg-slate-700 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
          >
            <Redo className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleReset}
            disabled={!isModified}
            className="hidden sm:inline-flex p-1.5 rounded-lg bg-slate-800/80 border border-slate-700 text-slate-200 hover:bg-slate-700 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            title="Reset to start of studio session"
            aria-label="Reset changes"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowCompare((v) => !v)}
            className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1 transition-colors cursor-pointer ${
              showCompare
                ? 'bg-amber-500 text-slate-950 border-amber-400'
                : 'bg-slate-800/80 text-slate-200 border-slate-700 hover:bg-slate-700'
            }`}
            title="Compare original vs touched-up photo"
          >
            <Eye className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{showCompare ? 'Original' : 'Compare'}</span>
          </button>
        </div>

        {/* Right Cancel / Apply */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-700 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={isLoading || !!loadError || isSaving}
            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#F97316] hover:bg-[#EA580C] text-white flex items-center gap-1 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{isSaving ? 'Saving…' : 'Apply'}</span>
          </button>
        </div>
      </header>

      {/* Main Studio Body */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Desktop Left Tool Dock */}
        <aside className="hidden lg:flex w-[228px] shrink-0 bg-slate-900 border-r border-slate-800 flex-col overflow-y-auto p-3 gap-4">
          {/* Retouch Section */}
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2 px-1">
              Skin & Detail Retouch
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {retouchTools.map((tool) => {
                const Icon = tool.icon;
                const active = activeTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => selectTool(tool.id)}
                    className={`flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#F97316]/15 border-[#F97316] text-orange-300 shadow-inner'
                        : 'bg-slate-800/60 border-slate-800 text-slate-300 hover:bg-slate-800 hover:border-slate-700'
                    }`}
                    title={tool.hint}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="leading-tight text-center">{tool.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Cutout & Edge Section */}
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2 px-1">
              Cutout & Edge Tools
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {cutoutTools.map((tool) => {
                const Icon = tool.icon;
                const active = activeTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => selectTool(tool.id)}
                    className={`flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#F97316]/15 border-[#F97316] text-orange-300 shadow-inner'
                        : 'bg-slate-800/60 border-slate-800 text-slate-300 hover:bg-slate-800 hover:border-slate-700'
                    }`}
                    title={tool.hint}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="leading-tight text-center">{tool.shortLabel}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => selectTool('pan')}
                className={`flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                  activeTool === 'pan'
                    ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                    : 'bg-slate-800/60 border-slate-800 text-slate-300 hover:bg-slate-800 hover:border-slate-700'
                }`}
                title="Move / Pan canvas"
              >
                <Hand className="w-4 h-4" />
                <span className="leading-tight">Pan</span>
              </button>
            </div>
          </div>

          {/* Active Tool Settings */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-3">
            <div>
              <div className="text-xs font-bold text-white">{activeToolMeta.label}</div>
              <p className="text-[11px] text-slate-400 mt-1 leading-snug">{activeToolMeta.hint}</p>
            </div>

            {activeTool !== 'pan' && activeTool !== 'magic-erase' && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-300 font-medium">Brush Size</span>
                  <span className="font-mono text-orange-300">{brushSize} px</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={200}
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                  className="w-full accent-[#F97316] cursor-pointer"
                />
              </div>
            )}

            {activeToolMeta.usesSoftness && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-300 font-medium">Edge Softness</span>
                  <span className="font-mono text-slate-200">{brushSoftness}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={brushSoftness}
                  onChange={(e) => setBrushSoftness(Number(e.target.value))}
                  className="w-full accent-[#F97316] cursor-pointer"
                />
              </div>
            )}

            {activeToolMeta.usesStrength && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-300 font-medium">Strength</span>
                  <span className="font-mono text-slate-200">{brushStrength}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={brushStrength}
                  onChange={(e) => setBrushStrength(Number(e.target.value))}
                  className="w-full accent-[#F97316] cursor-pointer"
                />
              </div>
            )}

            {activeToolMeta.usesTolerance && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-300 font-medium">Color Tolerance</span>
                  <span className="font-mono text-slate-200">{magicTolerance}</span>
                </div>
                <input
                  type="range"
                  min={6}
                  max={80}
                  value={magicTolerance}
                  onChange={(e) => setMagicTolerance(Number(e.target.value))}
                  className="w-full accent-[#F97316] cursor-pointer"
                />
              </div>
            )}

            {activeToolMeta.usesClone && (
              <div className="space-y-2 pt-1 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsPickingClone((v) => !v)}
                  className={`w-full py-1.5 px-2.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                    isPickingClone
                      ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                      : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                  }`}
                >
                  {isPickingClone ? 'Tap Photo to Set Source…' : cloneSource ? 'Change Source Point' : 'Pick Source Point'}
                </button>
                <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cloneHeal}
                    onChange={(e) => setCloneHeal(e.target.checked)}
                    className="accent-[#F97316] rounded"
                  />
                  Auto tone-match (Heal)
                </label>
              </div>
            )}
          </div>

          {/* Preview Backdrop Swatches */}
          <div className="space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
              Preview Backdrop
            </div>
            <div className="flex flex-wrap gap-1.5 px-1">
              {BG_SWATCHES.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  onClick={() => setPreviewBg(sw.id)}
                  title={sw.label}
                  aria-label={sw.label}
                  className={`w-7 h-7 rounded-md border-2 transition-transform cursor-pointer ${
                    previewBg === sw.id ? 'border-[#F97316] scale-105' : 'border-slate-700 hover:border-slate-400'
                  }`}
                  style={sw.color === 'checker' ? CHECKER_STYLE : { backgroundColor: sw.color }}
                />
              ))}
            </div>
          </div>

          {/* Shortcuts Hint */}
          <div className="mt-auto text-[10px] text-slate-500 leading-relaxed px-1">
            Wheel: Zoom · Space+Drag: Pan · [ ] Brush · Ctrl+Z/Y Undo/Redo · 0 Fit · 1 100%
          </div>
        </aside>

        {/* Center High-Resolution Canvas Viewport */}
        <main
          ref={viewportRef}
          onWheel={handleWheel}
          onMouseDown={(e) => handlePointerDown(e.clientX, e.clientY, e.altKey, e.button)}
          onMouseMove={(e) => handlePointerMove(e.clientX, e.clientY)}
          onMouseUp={finishStroke}
          onMouseLeave={() => {
            finishStroke();
            setCursorInfo(null);
          }}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onTouchCancel={onTouchEnd}
          className={`relative flex-1 min-h-0 overflow-hidden touch-none flex items-center justify-center bg-[radial-gradient(circle_at_center,#1e293b_0%,#020617_100%)] ${
            effectivePanMode
              ? 'cursor-grab active:cursor-grabbing'
              : isPickingClone || activeTool === 'magic-erase'
                ? 'cursor-crosshair'
                : showCompare
                  ? 'cursor-default'
                  : 'cursor-none'
          }`}
        >
          {isLoading && (
            <div className="flex flex-col items-center gap-2 text-slate-300 text-xs">
              <div className="w-7 h-7 rounded-full border-2 border-slate-700 border-t-[#F97316] animate-spin" />
              <span>Loading original full-resolution image…</span>
            </div>
          )}

          {loadError && (
            <div className="max-w-xs text-center p-4 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs">
              {loadError}
            </div>
          )}

          {/* Transformed native-resolution stage */}
          {natSize && !loadError && (
            <div
              className="relative shadow-[0_24px_64px_rgba(0,0,0,0.65)] ring-1 ring-white/10 will-change-transform origin-center"
              style={{
                width: natSize.w,
                height: natSize.h,
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                opacity: isLoading ? 0 : 1,
                ...bgStyle,
              }}
            >
              {/* True native-resolution editable canvas */}
              <canvas
                ref={workCanvasRef}
                width={natSize.w}
                height={natSize.h}
                className="block w-full h-full"
                style={{
                  imageRendering: zoom >= 2.5 ? 'pixelated' : 'auto',
                  display: showCompare ? 'none' : 'block',
                }}
              />
              {/* Original Before/After comparison overlay */}
              {showCompare && (
                <img
                  src={originalSrc || currentSrc}
                  alt="Original before touchup"
                  draggable={false}
                  className="block w-full h-full object-fill pointer-events-none"
                  style={{ imageRendering: zoom >= 2.5 ? 'pixelated' : 'auto' }}
                />
              )}
            </div>
          )}

          {/* Status Banner Pills */}
          {showCompare && (
            <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-amber-500 text-slate-950 text-[11px] font-bold shadow-lg">
              Viewing Original (Before) — Click Compare to resume editing
            </div>
          )}
          {!showCompare && activeTool === 'clone' && (isPickingClone || !cloneSource) && (
            <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-emerald-500 text-slate-950 text-[11px] font-bold shadow-lg">
              Tap a clean area on the photo to set Clone source
            </div>
          )}

          {/* Live Clone Source Marker */}
          {cloneScreenPos && !showCompare && (
            <div
              className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-emerald-400 shadow-[0_0_0_1px_rgba(0,0,0,0.65)]"
              style={{
                left: cloneScreenPos.x,
                top: cloneScreenPos.y,
                width: Math.max(12, cursorDiameterPx * 0.8),
                height: Math.max(12, cursorDiameterPx * 0.8),
              }}
            >
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 flex items-center justify-center">
                <div className="w-full h-px bg-emerald-400" />
                <div className="h-full w-px bg-emerald-400 absolute" />
              </div>
            </div>
          )}

          {/* Live Zoom-Accurate Brush Cursor Ring */}
          {showBrushRing && cursorInfo && (
            <div
              className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white shadow-[0_0_0_1px_rgba(15,23,42,0.85)]"
              style={{
                left: cursorInfo.x,
                top: cursorInfo.y,
                width: cursorDiameterPx,
                height: cursorDiameterPx,
              }}
            >
              {activeToolMeta.usesSoftness && brushSoftness > 10 && (
                <div
                  className="absolute inset-0 m-auto rounded-full border border-dashed border-orange-300/75"
                  style={{
                    width: `${Math.max(10, 100 - brushSoftness)}%`,
                    height: `${Math.max(10, 100 - brushSoftness)}%`,
                  }}
                />
              )}
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-1 h-1 rounded-full bg-orange-400 shadow-[0_0_0_1px_rgba(0,0,0,0.7)]" />
            </div>
          )}

          {/* Floating Bottom Zoom Control Bar */}
          {natSize && !loadError && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 px-2 py-1 rounded-full bg-slate-900/90 border border-slate-700/80 shadow-xl backdrop-blur-sm">
              <button
                type="button"
                onClick={() => setZoom((z) => clamp(z / 1.25, 0.15, 6))}
                className="p-1 rounded-full hover:bg-slate-800 text-slate-200 cursor-pointer"
                title="Zoom Out"
                aria-label="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <input
                type="range"
                min={15}
                max={500}
                value={Math.round(zoom * 100)}
                onChange={(e) => setZoom(Number(e.target.value) / 100)}
                className="w-16 sm:w-24 accent-[#F97316] cursor-pointer"
                aria-label="Zoom percentage"
              />
              <span className="text-[11px] font-mono text-slate-200 min-w-[38px] text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => clamp(z * 1.25, 0.15, 6))}
                className="p-1 rounded-full hover:bg-slate-800 text-slate-200 cursor-pointer"
                title="Zoom In"
                aria-label="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <div className="w-px h-4 bg-slate-700 mx-0.5" />
              <button
                type="button"
                onClick={() => fitToViewport(natSize.w, natSize.h)}
                className="px-2 py-0.5 rounded-full text-[10px] font-bold hover:bg-slate-800 text-slate-200 cursor-pointer flex items-center gap-0.5"
                title="Fit to screen (0)"
              >
                <Maximize2 className="w-3 h-3" />
                <span>Fit</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
                className="px-2 py-0.5 rounded-full text-[10px] font-bold hover:bg-slate-800 text-slate-200 cursor-pointer"
                title="Actual 1:1 Pixels (1)"
              >
                100%
              </button>
            </div>
          )}
        </main>

        {/* Mobile Bottom Toolbar + Collapsible Brush Options */}
        <div className="lg:hidden shrink-0 bg-slate-900 border-t border-slate-800">
          {showMobileOptions && (
            <div className="px-3 py-2.5 border-b border-slate-800 space-y-2.5 bg-slate-950/60">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-white">{activeToolMeta.label}</span>
                <div className="flex items-center gap-1">
                  {BG_SWATCHES.map((sw) => (
                    <button
                      key={sw.id}
                      type="button"
                      onClick={() => setPreviewBg(sw.id)}
                      aria-label={sw.label}
                      className={`w-5 h-5 rounded border cursor-pointer ${
                        previewBg === sw.id ? 'border-[#F97316] ring-1 ring-[#F97316]' : 'border-slate-600'
                      }`}
                      style={sw.color === 'checker' ? CHECKER_STYLE : { backgroundColor: sw.color }}
                    />
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                {activeTool !== 'pan' && activeTool !== 'magic-erase' && (
                  <div className="space-y-0.5">
                    <div className="flex justify-between text-[10px] text-slate-300">
                      <span>Size</span>
                      <span className="font-mono text-orange-300">{brushSize}px</span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={200}
                      value={brushSize}
                      onChange={(e) => setBrushSize(Number(e.target.value))}
                      className="w-full accent-[#F97316]"
                    />
                  </div>
                )}
                {activeToolMeta.usesStrength && (
                  <div className="space-y-0.5">
                    <div className="flex justify-between text-[10px] text-slate-300">
                      <span>Strength</span>
                      <span className="font-mono">{brushStrength}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      value={brushStrength}
                      onChange={(e) => setBrushStrength(Number(e.target.value))}
                      className="w-full accent-[#F97316]"
                    />
                  </div>
                )}
                {activeToolMeta.usesSoftness && (
                  <div className="space-y-0.5 col-span-2">
                    <div className="flex justify-between text-[10px] text-slate-300">
                      <span>Softness</span>
                      <span className="font-mono">{brushSoftness}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={brushSoftness}
                      onChange={(e) => setBrushSoftness(Number(e.target.value))}
                      className="w-full accent-[#F97316]"
                    />
                  </div>
                )}
                {activeToolMeta.usesTolerance && (
                  <div className="space-y-0.5 col-span-2">
                    <div className="flex justify-between text-[10px] text-slate-300">
                      <span>Tolerance</span>
                      <span className="font-mono">{magicTolerance}</span>
                    </div>
                    <input
                      type="range"
                      min={6}
                      max={80}
                      value={magicTolerance}
                      onChange={(e) => setMagicTolerance(Number(e.target.value))}
                      className="w-full accent-[#F97316]"
                    />
                  </div>
                )}
              </div>

              {activeToolMeta.usesClone && (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsPickingClone((v) => !v)}
                    className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                      isPickingClone
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                        : 'bg-slate-800 text-slate-200 border-slate-700'
                    }`}
                  >
                    {isPickingClone ? 'Tap Photo…' : cloneSource ? 'Change Source' : 'Pick Source'}
                  </button>
                  <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
                    <input
                      type="checkbox"
                      checked={cloneHeal}
                      onChange={(e) => setCloneHeal(e.target.checked)}
                      className="accent-[#F97316]"
                    />
                    Heal
                  </label>
                </div>
              )}
            </div>
          )}

          {/* Compact mobile quick row: Brush Settings toggle + horizontally scrollable tools */}
          <div className="flex items-center gap-1.5 px-2 py-2 overflow-x-auto">
            <button
              type="button"
              onClick={() => setShowMobileOptions((v) => !v)}
              className={`shrink-0 flex flex-col items-center justify-center gap-0.5 px-2.5 py-1.5 rounded-lg text-[10px] font-bold border cursor-pointer ${
                showMobileOptions
                  ? 'bg-slate-700 border-slate-500 text-white'
                  : 'bg-slate-800 border-slate-700 text-slate-200'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4 text-[#F97316]" />
              <span>Options</span>
            </button>
            <div className="w-px h-7 bg-slate-700 shrink-0" />
            {STUDIO_TOOLS.map((tool) => {
              const Icon = tool.icon;
              const active = activeTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => selectTool(tool.id)}
                  className={`shrink-0 flex flex-col items-center justify-center gap-0.5 px-2.5 py-1.5 rounded-lg text-[10px] font-semibold border cursor-pointer ${
                    active
                      ? 'bg-[#F97316]/20 border-[#F97316] text-orange-300'
                      : 'bg-slate-800/70 border-slate-800 text-slate-300'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{tool.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
