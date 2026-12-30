import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  X,
  Check,
  Undo,
  Redo,
  RotateCcw,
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
  Scissors,
  Shirt,
  Palette,
  Printer,
  Download,
  FileText,
  Upload,
  FlipHorizontal2,
  ArrowRight,
  ArrowLeft,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Loader2,
  Square,
  ImageDown,
  RefreshCw,
} from 'lucide-react';
import {
  applyAcneHealAt,
  applyFaceCleanAt,
  applySkinGlowAt,
  applyFrequencySkinSmoothAt,
  applyDodgeBurnAt,
  applySharpenAt,
  applyCloneHealAt,
  applyEdgeSmoothAt,
  applyEdgeDehaloAt,
  applyMagicEraseFloodAt,
} from '../lib/touchupCanvas';
import {
  SUIT_CATALOG,
  compositeSubjectWithSuit,
  renderSuitLayerToCanvas,
  getSuitFrameBox,
  type SuitCategory,
  type SuitTransform,
  type ProcessedSuit,
} from '../lib/suitOverlay';
import AiScannerOverlay from './AiScannerOverlay';

export type StudioStep = 'touchup' | 'suit' | 'background' | 'print';

export type StudioToolId =
  | 'acne-remove'
  | 'face-clean'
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

export interface StudioPresetOption {
  id: string;
  name: string;
  width: number;
  height: number;
}

export interface StudioPaperOption {
  id: string;
  name: string;
  width: number;
  height: number;
}

export interface StudioColorOption {
  name: string;
  value: string;
}

export interface StudioPrintLayoutInfo {
  isSingle: boolean;
  sheetWidthMm: number;
  sheetHeightMm: number;
  photoWidthMm: number;
  photoHeightMm: number;
  gapMm: number;
  cols: number;
  rows: number;
  maxPhotos: number;
  photoCount: number;
  slots: Array<{ xMm: number; yMm: number }>;
  isValid: boolean;
}

type SuitDragHandleMode =
  | 'move'
  | 'scale-nw'
  | 'scale-ne'
  | 'scale-sw'
  | 'scale-se'
  | 'width-w'
  | 'width-e'
  | 'height-s'
  | 'rotate';

export interface TouchupStudioModalProps {
  mode?: 'passport' | 'touchup-only';
  isOpen: boolean;
  currentSrc: string;
  originalSrc: string;
  initialBgColor?: string;
  initialTool?: string;
  initialStep?: StudioStep;
  hasCutoutSubject?: boolean;
  onCommitTouchup?: (dataUrl: string) => void;
  onApply?: (dataUrl: string) => void;
  onClose: () => void;

  // Passport 4-step studio props (only required when mode === 'passport')
  presets?: StudioPresetOption[];
  selectedPreset?: StudioPresetOption;
  onSelectPreset?: (preset: StudioPresetOption) => void;

  colors?: StudioColorOption[];
  bgColor?: string;
  customColor?: string;
  customBgImage?: string | null;
  onSelectBgColor?: (value: string) => void;
  onChangeCustomColor?: (value: string) => void;
  onUploadCustomBg?: (dataUrl: string, img: HTMLImageElement) => void;
  onClearCustomBg?: () => void;
  onRerunBgRemoval?: () => void;
  isRemovingBg?: boolean;

  brightness?: number;
  contrast?: number;
  saturation?: number;
  onChangeBrightness?: (v: number) => void;
  onChangeContrast?: (v: number) => void;
  onChangeSaturation?: (v: number) => void;
  onResetAdjustments?: () => void;

  hasBorder?: boolean;
  borderThickness?: number;
  onToggleBorder?: (v: boolean) => void;
  onChangeBorderThickness?: (v: number) => void;

  dpi?: number;
  onChangeDpi?: (v: number) => void;

  suitCategory?: SuitCategory;
  onChangeSuitCategory?: (c: SuitCategory) => void;
  selectedSuitId?: string | null;
  onSelectSuit?: (id: string | null) => void;
  customSuitSrc?: string | null;
  onUploadCustomSuit?: (dataUrl: string) => void;
  processedSuit?: ProcessedSuit | null;
  isLoadingSuit?: boolean;
  suitThumbs?: Record<string, string>;
  suitTransform?: SuitTransform;
  onUpdateSuitTransform?: (updater: (prev: SuitTransform) => SuitTransform) => void;
  onAutoFitSuit?: () => void;
  onResetSuit?: () => void;
  onNudgeSuit?: (dx: number, dy: number) => void;
  suitEraseMaskRef?: React.MutableRefObject<HTMLCanvasElement | null>;
  suitMaskVersion?: number;
  canUndoSuitMask?: boolean;
  canRedoSuitMask?: boolean;
  onCommitSuitMask?: (dataUrl: string) => void;
  onUndoSuitMask?: () => void;
  onRedoSuitMask?: () => void;
  onResetSuitMask?: () => void;

  paperSizes?: StudioPaperOption[];
  paperSize?: StudioPaperOption;
  onSelectPaperSize?: (p: StudioPaperOption) => void;
  customPaper?: { width: number; height: number };
  onChangeCustomPaper?: (p: { width: number; height: number }) => void;
  customGrid?: { rows: number; cols: number };
  onChangeCustomGrid?: (g: { rows: number; cols: number }) => void;
  computePrintLayout?: (activePaper?: StudioPaperOption) => StudioPrintLayoutInfo;

  onDownloadSingle?: () => void;
  onDownloadSheet?: (format: 'jpg' | 'png') => void;
  onDownloadPdf?: () => void;
  onPrintSheet?: () => void;
  printError?: string | null;
  printNotice?: string | null;
  isProcessingExport?: boolean;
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

const STUDIO_STEPS: Array<{
  id: StudioStep;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'touchup', label: '1. Touchup', shortLabel: 'Touchup', icon: Scissors },
  { id: 'suit', label: '2. Suit', shortLabel: 'Suit', icon: Shirt },
  { id: 'background', label: '3. Background', shortLabel: 'BG & Color', icon: Palette },
  { id: 'print', label: '4. Print & Save', shortLabel: 'Print', icon: Printer },
];

const STUDIO_TOOLS: ToolMeta[] = [
  {
    id: 'erase',
    label: 'Precision Eraser',
    shortLabel: 'Erase',
    hint: 'Zoom up to 800% and drop brush to 2px to erase even tiny hairs, specks, or stray objects cleanly.',
    category: 'cutout',
    icon: Eraser,
    defaultSize: 22,
    defaultStrength: 100,
    usesSoftness: true,
    usesStrength: true,
  },
  {
    id: 'restore',
    label: 'Restore Brush (1:1)',
    shortLabel: 'Restore',
    hint: 'Paint back original unedited pixels 1:1 (perfect for ears, hair strands, glasses & collars).',
    category: 'cutout',
    icon: Paintbrush,
    defaultSize: 22,
    defaultStrength: 100,
    usesSoftness: true,
    usesStrength: true,
  },
  {
    id: 'magic-erase',
    label: 'Magic Eraser',
    shortLabel: 'Magic',
    hint: 'Tap any solid patch or stray object color to flood-erase similar connected pixels cleanly.',
    category: 'cutout',
    icon: Wand2,
    defaultSize: 20,
    defaultStrength: 100,
    usesTolerance: true,
  },
  {
    id: 'dehalo',
    label: 'Edge De-Halo',
    shortLabel: 'De-Halo',
    hint: 'Removes white or color fringe halos along cutout hair and shoulder edges.',
    category: 'cutout',
    icon: Crosshair,
    defaultSize: 24,
    defaultStrength: 78,
    usesStrength: true,
  },
  {
    id: 'edge-smooth',
    label: 'Edge Smooth (AA)',
    shortLabel: 'Edge AA',
    hint: 'Anti-aliases jagged cutout edges only—never blurs interior subject detail.',
    category: 'cutout',
    icon: Droplets,
    defaultSize: 20,
    defaultStrength: 65,
    usesStrength: true,
  },
  {
    id: 'acne-remove',
    label: 'Acne & Spot Heal',
    shortLabel: 'Acne',
    hint: 'Click or dab pimples, dust spots, moles, or blemishes to heal cleanly while keeping pores.',
    category: 'retouch',
    icon: CircleDot,
    defaultSize: 18,
    defaultStrength: 88,
    usesStrength: true,
  },
  {
    id: 'face-clean',
    label: 'Face Clean',
    shortLabel: 'Clean',
    hint: 'Brush over cheeks or forehead to smooth uneven skin cleanly while keeping eyes, brows & hair sharp.',
    category: 'retouch',
    icon: Droplets,
    defaultSize: 30,
    defaultStrength: 72,
    usesStrength: true,
  },
  {
    id: 'clone',
    label: 'Clone / Patch Stamp',
    shortLabel: 'Clone',
    hint: 'Alt+Click or tap "Pick Source" on clean background/skin, then paint to remove tiny objects.',
    category: 'retouch',
    icon: Copy,
    defaultSize: 22,
    defaultStrength: 90,
    usesStrength: true,
    usesClone: true,
  },
  {
    id: 'smooth',
    label: 'Skin Smooth',
    shortLabel: 'Skin',
    hint: 'Frequency-separation smooth evens tone while preserving natural pores & sharpness.',
    category: 'retouch',
    icon: Smile,
    defaultSize: 32,
    defaultStrength: 55,
    usesStrength: true,
  },
  {
    id: 'skin-glow',
    label: 'Skin Glow',
    shortLabel: 'Glow',
    hint: 'Adds subtle studio radiance without washing out facial sharpness.',
    category: 'retouch',
    icon: Sparkles,
    defaultSize: 38,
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
    defaultSize: 26,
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
    defaultSize: 24,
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
    defaultSize: 22,
    defaultStrength: 55,
    usesStrength: true,
  },
  {
    id: 'pan',
    label: 'Pan / Move',
    shortLabel: 'Pan',
    hint: 'Drag to move around the zoomed photo. Hold Spacebar from any tool to pan.',
    category: 'nav',
    icon: Hand,
    defaultSize: 24,
    defaultStrength: 100,
  },
];

const MICRO_BRUSH_PRESETS = [2, 5, 10, 20, 40, 80];

const BG_SWATCHES = [
  { id: 'checker', label: 'Transparent Grid', color: 'checker' },
  { id: '#0f172a', label: 'Dark (Spot White Specks)', color: '#0f172a' },
  { id: '#ffffff', label: 'White (Spot Dark Specks)', color: '#ffffff' },
  { id: '#0000ff', label: 'Passport Blue', color: '#0000ff' },
  { id: '#e6f0ff', label: 'Light Blue', color: '#e6f0ff' },
  { id: '#e5e7eb', label: 'Light Grey', color: '#e5e7eb' },
];

const DEFAULT_SUIT_SAFE: SuitTransform = {
  x: 0,
  y: 66,
  scale: 1.08,
  scaleX: 1,
  scaleY: 1,
  rotation: 0,
  flipX: false,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  hideOldClothes: true,
  neckCutOffset: 0,
};

const EMPTY_PRINT_LAYOUT: StudioPrintLayoutInfo = {
  isSingle: true,
  sheetWidthMm: 210,
  sheetHeightMm: 297,
  photoWidthMm: 35,
  photoHeightMm: 45,
  gapMm: 0,
  cols: 1,
  rows: 1,
  maxPhotos: 1,
  photoCount: 1,
  slots: [],
  isValid: false,
};

const mapInitialTool = (raw?: string): StudioToolId => {
  if (!raw) return 'erase';
  if (raw === 'retouch') return 'smooth';
  if (raw === 'magic') return 'magic-erase';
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
    if (!src) {
      reject(new Error('Empty image source'));
      return;
    }
    const img = new Image();
    const isInlineOrBlob = src.startsWith('data:') || src.startsWith('blob:');
    if (!isInlineOrBlob) {
      img.crossOrigin = 'anonymous';
    }
    img.decoding = 'async';
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(img);
    };
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(finish).catch(finish);
      } else {
        finish();
      }
    };
    img.onerror = (e) => {
      if (settled) return;
      settled = true;
      reject(e);
    };
    img.src = src;
    if (img.complete && img.naturalWidth > 0) {
      finish();
    }
  });

export default function TouchupStudioModal(props: TouchupStudioModalProps) {
  const {
    mode = 'passport',
    isOpen,
    currentSrc,
    originalSrc,
    initialBgColor,
    initialTool,
    initialStep = 'touchup',
    hasCutoutSubject = true,
    onCommitTouchup,
    onApply,
    onClose,
    presets = [],
    selectedPreset = { id: 'india', name: 'India (35x45 mm)', width: 35, height: 45 },
    onSelectPreset,
    colors = [],
    bgColor = 'transparent',
    customColor = '#ffffff',
    customBgImage = null,
    onSelectBgColor,
    onChangeCustomColor,
    onUploadCustomBg,
    onClearCustomBg,
    onRerunBgRemoval,
    isRemovingBg = false,
    brightness = 100,
    contrast = 100,
    saturation = 100,
    onChangeBrightness,
    onChangeContrast,
    onChangeSaturation,
    onResetAdjustments,
    hasBorder = true,
    borderThickness = 3,
    onToggleBorder,
    onChangeBorderThickness,
    dpi = 300,
    onChangeDpi,
    suitCategory = 'all',
    onChangeSuitCategory,
    selectedSuitId = null,
    onSelectSuit,
    customSuitSrc = null,
    onUploadCustomSuit,
    processedSuit = null,
    isLoadingSuit = false,
    suitThumbs = {},
    suitTransform = DEFAULT_SUIT_SAFE,
    onUpdateSuitTransform,
    onAutoFitSuit,
    onResetSuit,
    onNudgeSuit,
    suitEraseMaskRef,
    suitMaskVersion = 0,
    canUndoSuitMask = false,
    canRedoSuitMask = false,
    onCommitSuitMask,
    onUndoSuitMask,
    onRedoSuitMask,
    onResetSuitMask,
    paperSizes = [],
    paperSize = { id: 'a4', name: 'A4 (210 x 297 mm)', width: 210, height: 297 },
    onSelectPaperSize,
    customPaper = { width: 210, height: 297 },
    onChangeCustomPaper,
    customGrid = { rows: 2, cols: 6 },
    onChangeCustomGrid,
    computePrintLayout,
    onDownloadSingle,
    onDownloadSheet,
    onDownloadPdf,
    onPrintSheet,
    printError,
    printNotice,
    isProcessingExport = false,
  } = props;

  const isPassportMode = mode === 'passport';
  const viewportRef = useRef<HTMLDivElement>(null);
  const touchupStageRef = useRef<HTMLDivElement>(null);
  const workCanvasRef = useRef<HTMLCanvasElement>(null);
  const compositePreviewRef = useRef<HTMLCanvasElement>(null);
  const compositeStageRef = useRef<HTMLDivElement>(null);
  const sheetPreviewRef = useRef<HTMLCanvasElement>(null);
  const customBgImgElRef = useRef<HTMLImageElement | null>(null);
  const origCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedCurImgRef = useRef<{ img: HTMLImageElement; w: number; h: number } | null>(null);
  const initialImageDataRef = useRef<ImageData | null>(null);
  const customSuitInputRef = useRef<HTMLInputElement>(null);
  const customBgInputRef = useRef<HTMLInputElement>(null);

  const lastCommittedSrcRef = useRef<string | null>(null);
  const isDirtyTouchupRef = useRef(false);
  const loadedSessionRef = useRef(false);
  const allowReloadRef = useRef(false);
  const explicitRerunRef = useRef(false);
  const prevIsRemovingBgRef = useRef(isRemovingBg);
  const lastTouchTimeRef = useRef(0);
  const lastViewportSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });

  // Lossless Undo/Redo history stack (for Step 1 Touchup)
  const historyRef = useRef<ImageData[]>([]);
  const historyIdxRef = useRef(-1);
  const maxHistoryRef = useRef(8);
  const [historyMeta, setHistoryMeta] = useState({ idx: -1, len: 0 });

  // Active workflow step inside full-view window
  const [activeStep, setActiveStep] = useState<StudioStep>(isPassportMode ? initialStep : 'touchup');
  const [isSaving, setIsSaving] = useState(false);

  // Canvas & image loading state
  const [natSize, setNatSize] = useState<{ w: number; h: number } | null>(null);
  const [canvasSeedToken, setCanvasSeedToken] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [workVersion, setWorkVersion] = useState(0);

  // Touchup tool settings (supports micro 2px brush for tiny specks!)
  const [activeTool, setActiveTool] = useState<StudioToolId>(() => mapInitialTool(initialTool));
  const [brushSize, setBrushSize] = useState(20);
  const [brushSoftness, setBrushSoftness] = useState(30);
  const [brushStrength, setBrushStrength] = useState(100);
  const [magicTolerance, setMagicTolerance] = useState(24);
  const [cloneHeal, setCloneHeal] = useState(true);
  const [isPickingClone, setIsPickingClone] = useState(false);
  const [cloneSource, setCloneSource] = useState<{ x: number; y: number } | null>(null);
  const cloneOffsetRef = useRef<{ dx: number; dy: number } | null>(null);

  // Viewport zoom (mouse wheel & pinch controlled, starting cleanly fitted; scrollable when zoomed in)
  const [zoom, setZoom] = useState(1);
  const fitZoomRef = useRef(1);
  const zoomRef = useRef(1);
  const zoomScrollAnchorRef = useRef<{
    fx: number;
    fy: number;
    vx: number;
    vy: number;
    step: 'touchup' | 'preview';
  } | null>(null);
  const [fitCompositeSize, setFitCompositeSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  // Preview options
  const [touchupBackdrop, setTouchupBackdrop] = useState<string>(() => {
    const raw = initialBgColor || bgColor;
    if (raw && raw !== 'transparent' && raw !== 'custom-image') {
      return raw === 'custom' ? customColor : raw;
    }
    return 'checker';
  });
  const [showCompare, setShowCompare] = useState(false);
  const [isSpaceDown, setIsSpaceDown] = useState(false);
  const [showMobileOptions, setShowMobileOptions] = useState(false);
  const [isModified, setIsModified] = useState(false);
  const [cursorInfo, setCursorInfo] = useState<{
    x: number;
    y: number;
    imgX: number;
    imgY: number;
    isTouch: boolean;
  } | null>(null);

  // Interactive 1mm Hairline Suit Handler Show Box & Suit Erase/Restore Brush state
  const [showSuitBox, setShowSuitBox] = useState(true);
  const [showSuitGhostInTouchup, setShowSuitGhostInTouchup] = useState(true);
  const [suitToolMode, setSuitToolMode] = useState<'move' | 'erase' | 'restore'>('move');
  const [suitBrushSize, setSuitBrushSize] = useState(28);
  const [suitBrushSoftness, setSuitBrushSoftness] = useState(35);
  const [suitMaskTick, setSuitMaskTick] = useState(0);
  const isSuitMaskDrawingRef = useRef(false);
  const lastSuitMaskPosRef = useRef<{ x: number; y: number } | null>(null);
  const suitMaskModifiedRef = useRef(false);
  const [activeSuitDrag, setActiveSuitDrag] = useState<SuitDragHandleMode | null>(null);
  const [compositeBoxSize, setCompositeBoxSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [previewZoom, setPreviewZoom] = useState(1);
  const previewZoomRef = useRef(1);
  const previewPanStartRef = useRef<{ cx: number; cy: number; sl: number; st: number } | null>(null);
  const isPreviewPanningRef = useRef(false);
  const touchupSuitBackRef = useRef<HTMLCanvasElement | null>(null);
  const touchupSuitFrontRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    previewZoomRef.current = previewZoom;
  }, [previewZoom]);

  const suitDragRef = useRef<{
    mode: SuitDragHandleMode;
    startClientX: number;
    startClientY: number;
    frameW: number;
    frameH: number;
    anchorClientX: number;
    anchorClientY: number;
    startDist: number;
    startAngleDeg: number;
    initial: SuitTransform;
  } | null>(null);

  // Touchup pointer gesture refs
  const isDrawingRef = useRef(false);
  const isPanningRef = useRef(false);
  const panStartRef = useRef<{ cx: number; cy: number; sl: number; st: number } | null>(null);
  const lastImgPosRef = useRef<{ x: number; y: number } | null>(null);
  const lastStampPosRef = useRef<{ x: number; y: number } | null>(null);
  const strokeModifiedRef = useRef(false);
  const pinchRef = useRef<{
    active: boolean;
    dist: number;
    midX: number;
    midY: number;
    startZoom: number;
    startSL: number;
    startST: number;
  } | null>(null);

  const activeToolMeta = STUDIO_TOOLS.find((t) => t.id === activeTool) || STUDIO_TOOLS[0];
  const effectivePanMode = activeTool === 'pan' || isSpaceDown;

  // Measure fitted composite display size from viewport AND keep compositeBoxSize synced 1:1 with real layout pixels
  useEffect(() => {
    if (!isOpen || !isPassportMode || !natSize) return;
    const vp = viewportRef.current;
    if (!vp) return;
    const updateFit = () => {
      const vw = vp.clientWidth;
      const vh = vp.clientHeight;
      if (vw <= 0 || vh <= 0) return;
      const padX = vw < 640 ? 24 : 48;
      const padY = vh < 500 ? 24 : 48;
      const scale = clamp(Math.min((vw - padX) / natSize.w, (vh - padY) / natSize.h), 0.1, 4);
      setFitCompositeSize({
        w: Math.max(1, Math.round(natSize.w * scale)),
        h: Math.max(1, Math.round(natSize.h * scale)),
      });
    };
    updateFit();
    const ro = new ResizeObserver(updateFit);
    ro.observe(vp);
    window.addEventListener('resize', updateFit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateFit);
    };
  }, [isOpen, isPassportMode, natSize, activeStep]);

  useEffect(() => {
    if (!isOpen || !isPassportMode || (activeStep !== 'suit' && activeStep !== 'background')) return;
    const el = compositePreviewRef.current;
    if (!el) return;
    const updateSize = () => {
      const w = el.offsetWidth || el.clientWidth;
      const h = el.offsetHeight || el.clientHeight;
      if (w > 0 && h > 0) {
        setCompositeBoxSize({ w, h });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    window.addEventListener('resize', updateSize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, [isOpen, isPassportMode, activeStep, natSize, processedSuit, fitCompositeSize, previewZoom]);

  // Turn OFF the suit handler box when clicking anywhere outside the photo preview
  useEffect(() => {
    if (!isOpen || !isPassportMode || activeStep !== 'suit' || !showSuitBox) return;
    const handleOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-studio-suit-frame="true"]') || target.closest('[data-studio-suit-keep-open="true"]')) {
        return;
      }
      setShowSuitBox(false);
    };
    document.addEventListener('pointerdown', handleOutsidePointerDown, true);
    return () => document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
  }, [isOpen, isPassportMode, activeStep, showSuitBox]);

  // Cache custom background image for instant 60fps preview
  useEffect(() => {
    if (!customBgImage) {
      customBgImgElRef.current = null;
      return;
    }
    let cancelled = false;
    loadImage(customBgImage)
      .then((img) => {
        if (!cancelled) {
          customBgImgElRef.current = img;
          setWorkVersion((v) => v + 1);
        }
      })
      .catch(() => {
        if (!cancelled) customBgImgElRef.current = null;
      });
    return () => {
      cancelled = true;
    };
  }, [customBgImage]);

  // Flush dirty full-res touchup canvas cleanly into parent app state
  const commitTouchupIfDirty = useCallback(() => {
    const canvas = workCanvasRef.current;
    if (!canvas || !isDirtyTouchupRef.current) return null;
    const pngDataUrl = canvas.toDataURL('image/png', 1.0);
    lastCommittedSrcRef.current = pngDataUrl;
    isDirtyTouchupRef.current = false;
    onCommitTouchup?.(pngDataUrl);
    return pngDataUrl;
  }, [onCommitTouchup]);

  const handleStepChange = useCallback(
    (nextStep: StudioStep) => {
      if (!isPassportMode || nextStep === activeStep) return;
      if (activeStep === 'touchup' && isDirtyTouchupRef.current) {
        commitTouchupIfDirty();
      }
      setShowCompare(false);
      setIsPickingClone(false);
      if (nextStep !== 'suit') {
        setSuitToolMode('move');
      }
      if (viewportRef.current) {
        viewportRef.current.scrollLeft = 0;
        viewportRef.current.scrollTop = 0;
      }
      setActiveStep(nextStep);
    },
    [isPassportMode, activeStep, commitTouchupIfDirty]
  );

  const handleDoneAndClose = useCallback(() => {
    if (isSaving) return;
    if (!isPassportMode && onApply) {
      const canvas = workCanvasRef.current;
      if (canvas && !loadError) {
        setIsSaving(true);
        requestAnimationFrame(() => {
          try {
            const pngDataUrl = canvas.toDataURL('image/png', 1.0);
            onApply(pngDataUrl);
          } finally {
            setIsSaving(false);
          }
        });
        return;
      }
    }
    if (isDirtyTouchupRef.current) {
      setIsSaving(true);
      requestAnimationFrame(() => {
        try {
          commitTouchupIfDirty();
        } finally {
          setIsSaving(false);
          onClose();
        }
      });
      return;
    }
    onClose();
  }, [isSaving, isPassportMode, onApply, loadError, commitTouchupIfDirty, onClose]);

  const handleStandaloneDownloadPng = useCallback(() => {
    const canvas = workCanvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png', 1.0);
    const a = document.createElement('a');
    a.href = url;
    a.download = `touchup-cutout-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, []);

  const fitToViewport = useCallback((w: number, h: number) => {
    const vp = viewportRef.current;
    if (!vp || w <= 0 || h <= 0) return;
    const vw = vp.clientWidth || vp.getBoundingClientRect().width;
    const vh = vp.clientHeight || vp.getBoundingClientRect().height;
    const padX = vw < 640 ? 24 : 56;
    const padY = vh < 500 ? 24 : 56;
    const fitZ = clamp(Math.min((vw - padX) / w, (vh - padY) / h), 0.1, 3.5);
    fitZoomRef.current = fitZ;
    setZoom(fitZ);
    vp.scrollLeft = 0;
    vp.scrollTop = 0;
  }, []);

  // Allow one clean reload only when the user explicitly re-runs AI Cutout inside the studio
  useEffect(() => {
    const finishedBg = prevIsRemovingBgRef.current && !isRemovingBg;
    prevIsRemovingBgRef.current = isRemovingBg;
    if (
      finishedBg &&
      isOpen &&
      !isDirtyTouchupRef.current &&
      !isDrawingRef.current &&
      !strokeModifiedRef.current &&
      historyIdxRef.current <= 0
    ) {
      allowReloadRef.current = true;
    }
  }, [isOpen, isRemovingBg]);

  // Load current cutout image immediately (never block preview on large originalSrc)
  // Once a session has loaded onto the canvas, ignore silent background source swaps (e.g. Stage 2 refinement)
  // so touchup strokes are never wiped or refreshed mid-edit.
  useEffect(() => {
    if (!isOpen) return;
    if (lastCommittedSrcRef.current && currentSrc === lastCommittedSrcRef.current) return;

    const hasActiveEdits =
      isDirtyTouchupRef.current ||
      isDrawingRef.current ||
      strokeModifiedRef.current ||
      historyIdxRef.current > 0;

    if (loadedSessionRef.current) {
      if (explicitRerunRef.current) {
        explicitRerunRef.current = false;
        allowReloadRef.current = false;
      } else if (!allowReloadRef.current || hasActiveEdits) {
        return;
      } else {
        allowReloadRef.current = false;
      }
    }

    let cancelled = false;

    setIsLoading(true);
    setLoadError(null);
    setIsModified(false);
    isDirtyTouchupRef.current = false;
    setShowCompare(false);
    setCloneSource(null);
    cloneOffsetRef.current = null;
    setIsPickingClone(false);
    loadedCurImgRef.current = null;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    (async () => {
      try {
        const curImg = await loadImage(currentSrc);
        if (cancelled) return;

        const w = Math.max(1, curImg.naturalWidth || curImg.width);
        const h = Math.max(1, curImg.naturalHeight || curImg.height);

        // Seed origCanvas immediately with curImg so preview & tools work right away
        const origCanvas = document.createElement('canvas');
        origCanvas.width = w;
        origCanvas.height = h;
        const oCtx = origCanvas.getContext('2d');
        if (oCtx) {
          oCtx.imageSmoothingEnabled = true;
          oCtx.imageSmoothingQuality = 'high';
          oCtx.drawImage(curImg, 0, 0, w, h);
        }
        origCanvasRef.current = origCanvas;

        // Trigger DOM mount of <canvas ref={workCanvasRef} /> and guaranteed paint effect
        loadedCurImgRef.current = { img: curImg, w, h };
        setNatSize({ w, h });
        setCanvasSeedToken((t) => t + 1);

        // Load high-res originalSrc in background for Restore/Compare without delaying preview
        if (originalSrc && originalSrc !== currentSrc) {
          loadImage(originalSrc)
            .then((origImg) => {
              if (cancelled || !origCanvasRef.current) return;
              const target = origCanvasRef.current;
              const ctx = target.getContext('2d');
              if (ctx && target.width === w && target.height === h) {
                ctx.clearRect(0, 0, w, h);
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(origImg, 0, 0, w, h);
              }
            })
            .catch(() => {
              // Keep cutout fallback in origCanvasRef if originalSrc cannot be decoded
            });
        }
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
    };
  }, [isOpen, currentSrc, originalSrc]);

  // Guaranteed paint after <canvas ref={workCanvasRef} /> is mounted in the DOM
  useEffect(() => {
    if (!isOpen || !natSize) return;
    const loaded = loadedCurImgRef.current;
    if (!loaded) return;

    let cancelled = false;
    let rafId = 0;

    const paintWorkCanvas = () => {
      if (cancelled) return;
      const workCanvas = workCanvasRef.current;
      if (!workCanvas) {
        rafId = requestAnimationFrame(paintWorkCanvas);
        return;
      }

      const { img: curImg, w, h } = loaded;
      workCanvas.width = w;
      workCanvas.height = h;
      const wCtx = workCanvas.getContext('2d', { willReadFrequently: true });
      if (!wCtx) {
        setLoadError('Canvas 2D context is unavailable on this browser.');
        setIsLoading(false);
        return;
      }

      wCtx.clearRect(0, 0, w, h);
      wCtx.imageSmoothingEnabled = false;
      wCtx.drawImage(curImg, 0, 0, w, h);

      fitToViewport(w, h);
      setWorkVersion((v) => v + 1);
      setIsLoading(false);

      // Build initial undo snapshot safely right after preview is visible
      const pixels = w * h;
      maxHistoryRef.current = pixels > 6_000_000 ? 4 : pixels > 3_500_000 ? 6 : 10;
      try {
        const baseData = wCtx.getImageData(0, 0, w, h);
        initialImageDataRef.current = baseData;
        historyRef.current = [baseData];
        historyIdxRef.current = 0;
        setHistoryMeta({ idx: 0, len: 1 });
      } catch {
        initialImageDataRef.current = null;
        historyRef.current = [];
        historyIdxRef.current = -1;
        setHistoryMeta({ idx: -1, len: 0 });
      }

      loadedCurImgRef.current = null;
      loadedSessionRef.current = true;
      allowReloadRef.current = false;
      explicitRerunRef.current = false;
    };

    paintWorkCanvas();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [isOpen, natSize, canvasSeedToken, fitToViewport]);

  // Reset modal transient state cleanly on open/close
  useEffect(() => {
    if (isOpen) {
      setActiveStep(isPassportMode ? initialStep : 'touchup');
      setActiveTool(mapInitialTool(initialTool));
      const raw = initialBgColor || bgColor;
      setTouchupBackdrop(
        raw && raw !== 'transparent' && raw !== 'custom-image'
          ? raw === 'custom'
            ? customColor
            : raw
          : 'checker'
      );
      setShowSuitBox(true);
      setShowSuitGhostInTouchup(true);
      setPreviewZoom(1);
      if (viewportRef.current) {
        viewportRef.current.scrollLeft = 0;
        viewportRef.current.scrollTop = 0;
      }
      lastCommittedSrcRef.current = null;
      return;
    }
    historyRef.current = [];
    historyIdxRef.current = -1;
    initialImageDataRef.current = null;
    origCanvasRef.current = null;
    loadedCurImgRef.current = null;
    loadedSessionRef.current = false;
    allowReloadRef.current = false;
    explicitRerunRef.current = false;
    isDirtyTouchupRef.current = false;
    lastCommittedSrcRef.current = null;
  }, [isOpen]);

  // Refit touchup canvas on real viewport width changes (ignore mobile URL-bar height jitter)
  useEffect(() => {
    if (!isOpen || !natSize || activeStep !== 'touchup') return;
    const vp = viewportRef.current;
    if (vp) {
      lastViewportSizeRef.current = { w: vp.clientWidth, h: vp.clientHeight };
    }
    const onResize = () => {
      const curVp = viewportRef.current;
      if (!curVp) return;
      const w = curVp.clientWidth;
      const h = curVp.clientHeight;
      const prev = lastViewportSizeRef.current;
      lastViewportSizeRef.current = { w, h };
      const widthChanged = Math.abs(w - prev.w) > 4;
      const zoomedNearFit = Math.abs(zoomRef.current - fitZoomRef.current) < 0.08;
      if (!widthChanged && !zoomedNearFit) return;
      if (
        !widthChanged &&
        (isDrawingRef.current || strokeModifiedRef.current || isDirtyTouchupRef.current)
      ) {
        return;
      }
      fitToViewport(natSize.w, natSize.h);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [isOpen, natSize, activeStep, fitToViewport]);

  // Render live composite preview canvas for Steps 2 (Suit), 3 (Background), and source for 4 (Print)
  const renderLiveComposite = useCallback(() => {
    if (!isPassportMode) return;
    const workCanvas = workCanvasRef.current;
    const compCanvas = compositePreviewRef.current;
    if (!workCanvas || !compCanvas || workCanvas.width <= 0 || workCanvas.height <= 0) return;

    const w = workCanvas.width;
    const h = workCanvas.height;
    if (compCanvas.width !== w || compCanvas.height !== h) {
      compCanvas.width = w;
      compCanvas.height = h;
    }
    const ctx = compCanvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    ctx.clearRect(0, 0, w, h);

    if (bgColor === 'custom-image' && customBgImgElRef.current) {
      const bgImg = customBgImgElRef.current;
      const imgRatio = bgImg.width / Math.max(1, bgImg.height);
      const targetRatio = w / Math.max(1, h);
      let drawW = w;
      let drawH = h;
      let offX = 0;
      let offY = 0;
      if (imgRatio > targetRatio) {
        drawH = h;
        drawW = h * imgRatio;
        offX = (w - drawW) / 2;
      } else {
        drawW = w;
        drawH = w / imgRatio;
        offY = (h - drawH) / 2;
      }
      ctx.drawImage(bgImg, offX, offY, drawW, drawH);
    } else if (bgColor !== 'transparent') {
      ctx.fillStyle = bgColor === 'custom' ? customColor : bgColor;
      ctx.fillRect(0, 0, w, h);
    }

    const adjCanvas = document.createElement('canvas');
    adjCanvas.width = w;
    adjCanvas.height = h;
    const aCtx = adjCanvas.getContext('2d');
    if (aCtx) {
      aCtx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`;
      aCtx.drawImage(workCanvas, 0, 0);
      aCtx.filter = 'none';
    }

    compositeSubjectWithSuit(
      ctx,
      w,
      h,
      adjCanvas,
      processedSuit,
      suitTransform,
      hasCutoutSubject || isModified,
      suitEraseMaskRef?.current || null
    );
  }, [
    isPassportMode,
    bgColor,
    customColor,
    brightness,
    contrast,
    saturation,
    processedSuit,
    suitTransform,
    hasCutoutSubject,
    isModified,
    suitEraseMaskRef,
  ]);

  useEffect(() => {
    if (!isOpen || !isPassportMode || !natSize || isLoading) return;
    if (activeStep === 'suit' || activeStep === 'background' || activeStep === 'print') {
      renderLiveComposite();
      const el = compositePreviewRef.current;
      if (el) {
        const w = el.offsetWidth || el.clientWidth;
        const h = el.offsetHeight || el.clientHeight;
        if (w > 0 && h > 0) {
          setCompositeBoxSize({ w, h });
        }
      }
    }
  }, [
    isOpen,
    isPassportMode,
    natSize,
    isLoading,
    activeStep,
    workVersion,
    renderLiveComposite,
    bgColor,
    customColor,
    customBgImage,
    brightness,
    contrast,
    saturation,
    processedSuit,
    suitTransform,
    suitMaskVersion,
    suitMaskTick,
    hasBorder,
    borderThickness,
  ]);

  const printLayout = computePrintLayout ? computePrintLayout(paperSize) : EMPTY_PRINT_LAYOUT;

  useEffect(() => {
    if (!isOpen || !isPassportMode || activeStep !== 'print' || isLoading) return;
    renderLiveComposite();
    const srcCanvas = compositePreviewRef.current;
    const sheetCanvas = sheetPreviewRef.current;
    if (!srcCanvas || !sheetCanvas || srcCanvas.width <= 0 || !printLayout.isValid) return;

    if (printLayout.isSingle) {
      const maxDim = 900;
      const scale = Math.min(1, maxDim / Math.max(srcCanvas.width, srcCanvas.height));
      const sw = Math.max(1, Math.round(srcCanvas.width * scale));
      const sh = Math.max(1, Math.round(srcCanvas.height * scale));
      sheetCanvas.width = sw;
      sheetCanvas.height = sh;
      const ctx = sheetCanvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sw, sh);
      ctx.drawImage(srcCanvas, 0, 0, sw, sh);
      if (hasBorder) {
        const bp = Math.max(1, Math.round((borderThickness * sw) / 400));
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = bp;
        ctx.strokeRect(bp / 2, bp / 2, sw - bp, sh - bp);
      }
      return;
    }

    const maxSheetPx = 1000;
    const pxPerMm = Math.min(
      maxSheetPx / Math.max(1, printLayout.sheetWidthMm),
      maxSheetPx / Math.max(1, printLayout.sheetHeightMm)
    );
    const sw = Math.max(1, Math.round(printLayout.sheetWidthMm * pxPerMm));
    const sh = Math.max(1, Math.round(printLayout.sheetHeightMm * pxPerMm));
    sheetCanvas.width = sw;
    sheetCanvas.height = sh;

    const ctx = sheetCanvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sw, sh);

    const photoW = printLayout.photoWidthMm * pxPerMm;
    const photoH = printLayout.photoHeightMm * pxPerMm;
    const gapPx = printLayout.gapMm * pxPerMm;

    const srcRatio = srcCanvas.width / Math.max(1, srcCanvas.height);
    const dstRatio = photoW / Math.max(1, photoH);
    let sx = 0;
    let sy = 0;
    let sW = srcCanvas.width;
    let sH = srcCanvas.height;
    if (srcRatio > dstRatio) {
      sW = srcCanvas.height * dstRatio;
      sx = (srcCanvas.width - sW) / 2;
    } else if (srcRatio < dstRatio) {
      sH = srcCanvas.width / dstRatio;
      sy = (srcCanvas.height - sH) / 2;
    }

    for (const slot of printLayout.slots) {
      const dx = slot.xMm * pxPerMm;
      const dy = slot.yMm * pxPerMm;
      ctx.drawImage(srcCanvas, sx, sy, sW, sH, dx, dy, photoW, photoH);

      if (hasBorder) {
        const bp = Math.max(1, Math.round((borderThickness * photoW) / 400));
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = bp;
        ctx.strokeRect(dx + bp / 2, dy + bp / 2, photoW - bp, photoH - bp);
      }

      if (gapPx > 0.5) {
        ctx.strokeStyle = 'rgba(148,163,184,0.65)';
        ctx.lineWidth = 0.75;
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(dx - gapPx / 2, dy - gapPx / 2, photoW + gapPx, photoH + gapPx);
        ctx.setLineDash([]);
      }
    }
  }, [
    isOpen,
    isPassportMode,
    activeStep,
    isLoading,
    workVersion,
    renderLiveComposite,
    printLayout,
    hasBorder,
    borderThickness,
    bgColor,
    customColor,
    customBgImage,
    brightness,
    contrast,
    saturation,
    processedSuit,
    suitTransform,
  ]);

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
    isDirtyTouchupRef.current = true;
    setWorkVersion((v) => v + 1);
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
    isDirtyTouchupRef.current = true;
    setWorkVersion((v) => v + 1);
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
    isDirtyTouchupRef.current = true;
    setWorkVersion((v) => v + 1);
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

  const selectTool = useCallback(
    (id: StudioToolId) => {
      setActiveTool(id);
      const meta = STUDIO_TOOLS.find((t) => t.id === id);
      if (meta && id !== 'pan' && id !== 'magic-erase') {
        const minDim = natSize ? Math.min(natSize.w, natSize.h) : 800;
        const scaleFactor = clamp(minDim / 750, 0.5, 2.4);
        setBrushSize(Math.round(clamp(meta.defaultSize * scaleFactor, 2, 180)));
        setBrushStrength(meta.defaultStrength);
      }
      if (id !== 'clone') setIsPickingClone(false);
    },
    [natSize]
  );

  // Keyboard shortcuts
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (activeStep === 'touchup') {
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
          setBrushSize((s) => Math.max(2, Math.round(s - (s > 40 ? 6 : s > 10 ? 2 : 1))));
        } else if (e.key === ']') {
          setBrushSize((s) => Math.min(200, Math.round(s + (s >= 40 ? 6 : s >= 10 ? 2 : 1))));
        } else if (e.key === '0' && natSize) {
          fitToViewport(natSize.w, natSize.h);
        } else if (e.key === '1') {
          setZoom(1);
          if (viewportRef.current) {
            viewportRef.current.scrollLeft = 0;
            viewportRef.current.scrollTop = 0;
          }
        }
      }
      if (activeStep === 'suit' && selectedSuitId && processedSuit) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (e.shiftKey) onRedoSuitMask?.();
          else onUndoSuitMask?.();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
          e.preventDefault();
          onRedoSuitMask?.();
          return;
        }
        if (suitToolMode !== 'move') {
          if (e.key === '[') {
            setSuitBrushSize((s) => Math.max(4, Math.round(s - (s > 40 ? 6 : 2))));
          } else if (e.key === ']') {
            setSuitBrushSize((s) => Math.min(160, Math.round(s + (s >= 40 ? 6 : 2))));
          }
        }
      }
      if (e.key === 'Escape') {
        if (isPickingClone) {
          setIsPickingClone(false);
        } else if (suitToolMode !== 'move') {
          setSuitToolMode('move');
        } else if (!isDrawingRef.current && !suitDragRef.current) {
          handleDoneAndClose();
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
  }, [
    isOpen,
    activeStep,
    handleUndo,
    handleRedo,
    fitToViewport,
    natSize,
    isPickingClone,
    handleDoneAndClose,
    selectedSuitId,
    processedSuit,
    suitToolMode,
    onUndoSuitMask,
    onRedoSuitMask,
  ]);

  const clientToImagePos = useCallback((clientX: number, clientY: number) => {
    const canvas = workCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height,
    };
  }, []);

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
      const r = Math.max(0.85, radius);
      const alpha = clamp(strengthPct / 100, 0.05, 1);
      const soft = clamp(softnessPct, 0, 100) / 100;

      ctx.save();
      if (mode === 'erase') {
        ctx.globalCompositeOperation = 'destination-out';
        if (r <= 2 || (soft <= 0.03 && alpha >= 0.98)) {
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(0,0,0,${r <= 2 ? Math.max(0.75, alpha) : 1})`;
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
        const origCanvas = origCanvasRef.current;
        if (!origCanvas) {
          ctx.restore();
          return;
        }
        ctx.globalCompositeOperation = 'source-over';
        if (r <= 2 || (soft <= 0.03 && alpha >= 0.98)) {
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

  const applyRetouchDab = useCallback(
    (x: number, y: number): boolean => {
      const canvas = workCanvasRef.current;
      if (!canvas) return false;
      const radius = Math.max(1, brushSize / 2);

      switch (activeTool) {
        case 'acne-remove':
          return applyAcneHealAt(canvas, x, y, Math.max(3, radius), brushStrength);
        case 'face-clean':
          return applyFaceCleanAt(
            canvas,
            x,
            y,
            Math.max(4, radius),
            brushStrength,
            Math.max(0, 100 - brushSoftness)
          );
        case 'smooth':
          return applyFrequencySkinSmoothAt(canvas, x, y, Math.max(4, radius), brushStrength);
        case 'skin-glow':
          return applySkinGlowAt(canvas, x, y, Math.max(4, radius), brushStrength);
        case 'brighten':
          return applyDodgeBurnAt(canvas, x, y, Math.max(3, radius), brushStrength, 'brighten');
        case 'darken':
          return applyDodgeBurnAt(canvas, x, y, Math.max(3, radius), brushStrength, 'darken');
        case 'sharpen':
          return applySharpenAt(canvas, x, y, Math.max(3, radius), brushStrength);
        case 'dehalo':
          return applyEdgeDehaloAt(canvas, x, y, Math.max(3, radius), brushStrength);
        case 'edge-smooth':
          return applyEdgeSmoothAt(canvas, x, y, Math.max(3, radius), brushStrength);
        case 'clone': {
          if (!cloneSource) return false;
          if (!cloneOffsetRef.current) {
            cloneOffsetRef.current = { dx: cloneSource.x - x, dy: cloneSource.y - y };
          }
          return applyCloneHealAt(
            canvas,
            x + cloneOffsetRef.current.dx,
            y + cloneOffsetRef.current.dy,
            x,
            y,
            Math.max(3, radius),
            brushStrength,
            cloneHeal
          );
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

  // Keep mouse-pointer pixel locked in place when zooming inside scrollable viewport
  useEffect(() => {
    const anchor = zoomScrollAnchorRef.current;
    const vp = viewportRef.current;
    if (!anchor || !vp) return;
    zoomScrollAnchorRef.current = null;
    const stageEl = anchor.step === 'touchup' ? touchupStageRef.current : compositeStageRef.current;
    if (!stageEl) return;
    const vpRect = vp.getBoundingClientRect();
    const sRect = stageEl.getBoundingClientRect();
    vp.scrollLeft += sRect.left + anchor.fx * sRect.width - (vpRect.left + anchor.vx);
    vp.scrollTop += sRect.top + anchor.fy * sRect.height - (vpRect.top + anchor.vy);
  }, [zoom, previewZoom]);

  // Native non-passive wheel zoom so mouse scroll zooms smoothly IN & OUT around cursor on ALL steps
  useEffect(() => {
    if (!isOpen) return;
    const vp = viewportRef.current;
    if (!vp) return;
    const onNativeWheel = (e: WheelEvent) => {
      if (!natSize) return;
      e.preventDefault();
      e.stopPropagation();
      const vpRect = vp.getBoundingClientRect();
      const vx = e.clientX - vpRect.left;
      const vy = e.clientY - vpRect.top;
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;

      if (activeStep === 'touchup') {
        const curZ = zoomRef.current;
        const minZ = Math.min(fitZoomRef.current || 0.25, 0.25);
        const nextZ = clamp(curZ * factor, minZ, 8);
        if (Math.abs(nextZ - curZ) < 0.0001) return;
        const stageEl = touchupStageRef.current;
        if (stageEl) {
          const sRect = stageEl.getBoundingClientRect();
          zoomScrollAnchorRef.current = {
            fx: clamp((e.clientX - sRect.left) / Math.max(1, sRect.width), 0, 1),
            fy: clamp((e.clientY - sRect.top) / Math.max(1, sRect.height), 0, 1),
            vx,
            vy,
            step: 'touchup',
          };
        }
        setZoom(nextZ);
      } else {
        const curZ = previewZoomRef.current;
        const nextZ = clamp(curZ * factor, 0.5, 6);
        if (Math.abs(nextZ - curZ) < 0.0001) return;
        const stageEl = compositeStageRef.current;
        if (stageEl) {
          const sRect = stageEl.getBoundingClientRect();
          zoomScrollAnchorRef.current = {
            fx: clamp((e.clientX - sRect.left) / Math.max(1, sRect.width), 0, 1),
            fy: clamp((e.clientY - sRect.top) / Math.max(1, sRect.height), 0, 1),
            vx,
            vy,
            step: 'preview',
          };
        }
        setPreviewZoom(nextZ);
      }
    };
    vp.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onNativeWheel);
  }, [isOpen, natSize, activeStep]);

  // Render accurate non-destructive back collar + front suit layers in Touchup step so the selected suit stays cleanly visible around the subject
  useEffect(() => {
    if (!isOpen || !isPassportMode || activeStep !== 'touchup' || !natSize || !processedSuit || !showSuitGhostInTouchup) return;
    const backCanvas = touchupSuitBackRef.current;
    const frontCanvas = touchupSuitFrontRef.current;
    const w = natSize.w;
    const h = natSize.h;
    const mask = suitEraseMaskRef?.current || null;
    if (backCanvas) {
      if (backCanvas.width !== w || backCanvas.height !== h) {
        backCanvas.width = w;
        backCanvas.height = h;
      }
      renderSuitLayerToCanvas(backCanvas, processedSuit, suitTransform, 'back', mask);
    }
    if (frontCanvas) {
      if (frontCanvas.width !== w || frontCanvas.height !== h) {
        frontCanvas.width = w;
        frontCanvas.height = h;
      }
      renderSuitLayerToCanvas(frontCanvas, processedSuit, suitTransform, 'front', mask);
    }
  }, [
    isOpen,
    isPassportMode,
    activeStep,
    natSize,
    processedSuit,
    suitTransform,
    showSuitGhostInTouchup,
    suitEraseMaskRef,
    suitMaskVersion,
    suitMaskTick,
  ]);

  const updateCursorFromClient = (clientX: number, clientY: number, isTouch = false) => {
    const imgPos = clientToImagePos(clientX, clientY);
    setCursorInfo({
      x: clientX,
      y: clientY,
      imgX: imgPos ? imgPos.x : 0,
      imgY: imgPos ? imgPos.y : 0,
      isTouch,
    });
  };

  const finishStroke = useCallback(() => {
    if (isDrawingRef.current) {
      isDrawingRef.current = false;
      const canvas = workCanvasRef.current;
      if (canvas && strokeModifiedRef.current) {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) pushSnapshot(ctx.getImageData(0, 0, canvas.width, canvas.height));
      }
      strokeModifiedRef.current = false;
      lastImgPosRef.current = null;
      lastStampPosRef.current = null;
    }
    if (isPanningRef.current) {
      isPanningRef.current = false;
      panStartRef.current = null;
    }
  }, [pushSnapshot]);

  // ==================== SUIT ERASE / RESTORE MASK BRUSH (SUBJECT 100% PRESERVED) ====================
  const ensureSuitMaskCanvas = useCallback(() => {
    if (!suitEraseMaskRef || !natSize) return null;
    const w = natSize.w;
    const h = natSize.h;
    if (!suitEraseMaskRef.current) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      suitEraseMaskRef.current = c;
    } else if (suitEraseMaskRef.current.width !== w || suitEraseMaskRef.current.height !== h) {
      const prev = suitEraseMaskRef.current;
      const resized = document.createElement('canvas');
      resized.width = w;
      resized.height = h;
      const rCtx = resized.getContext('2d');
      rCtx?.drawImage(prev, 0, 0, w, h);
      suitEraseMaskRef.current = resized;
    }
    return suitEraseMaskRef.current;
  }, [suitEraseMaskRef, natSize]);

  const clientToCompositePos = useCallback((clientX: number, clientY: number) => {
    const canvas = compositePreviewRef.current;
    if (!canvas || !natSize) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * natSize.w,
      y: ((clientY - rect.top) / rect.height) * natSize.h,
      rect,
    };
  }, [natSize]);

  const stampSuitMaskDot = useCallback(
    (ctx: CanvasRenderingContext2D, x: number, y: number, mode: 'erase' | 'restore') => {
      const r = Math.max(2, suitBrushSize / 2);
      const innerR = r * clamp(1 - suitBrushSoftness / 100, 0.08, 0.98);
      ctx.save();
      // erase mode paints opaque white onto suitEraseMask (destination-out cuts ONLY the suit, preserving subject pixels)
      // restore mode removes from suitEraseMask so the suit reappears cleanly
      ctx.globalCompositeOperation = mode === 'erase' ? 'source-over' : 'destination-out';
      if (suitBrushSoftness <= 5) {
        ctx.fillStyle = 'rgba(255,255,255,1)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const g = ctx.createRadialGradient(x, y, innerR, x, y, r);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    },
    [suitBrushSize, suitBrushSoftness]
  );

  const handleSuitMaskPointerDown = useCallback(
    (clientX: number, clientY: number, isTouch = false) => {
      if (activeStep !== 'suit' || !processedSuit || suitToolMode === 'move' || !natSize) return;
      const pos = clientToCompositePos(clientX, clientY);
      if (!pos) return;
      if (pos.x < 0 || pos.y < 0 || pos.x > natSize.w || pos.y > natSize.h) return;
      const maskCanvas = ensureSuitMaskCanvas();
      const ctx = maskCanvas?.getContext('2d');
      if (!maskCanvas || !ctx) return;

      isSuitMaskDrawingRef.current = true;
      suitMaskModifiedRef.current = true;
      lastSuitMaskPosRef.current = { x: pos.x, y: pos.y };
      stampSuitMaskDot(ctx, pos.x, pos.y, suitToolMode);
      renderLiveComposite();
      setCursorInfo({
        x: clientX,
        y: clientY,
        imgX: pos.x,
        imgY: pos.y,
        isTouch,
      });
    },
    [activeStep, processedSuit, suitToolMode, natSize, clientToCompositePos, ensureSuitMaskCanvas, stampSuitMaskDot, renderLiveComposite]
  );

  const handleSuitMaskPointerMove = useCallback(
    (clientX: number, clientY: number, isTouch = false) => {
      if (activeStep !== 'suit' || suitToolMode === 'move' || !natSize) return;
      const pos = clientToCompositePos(clientX, clientY);
      setCursorInfo({
        x: clientX,
        y: clientY,
        imgX: pos ? pos.x : 0,
        imgY: pos ? pos.y : 0,
        isTouch,
      });
      if (!isSuitMaskDrawingRef.current || !pos) return;
      const maskCanvas = ensureSuitMaskCanvas();
      const ctx = maskCanvas?.getContext('2d');
      if (!maskCanvas || !ctx) return;
      const prev = lastSuitMaskPosRef.current || { x: pos.x, y: pos.y };
      const dist = Math.hypot(pos.x - prev.x, pos.y - prev.y);
      const step = Math.max(1, suitBrushSize * 0.16);
      const steps = Math.max(1, Math.ceil(dist / step));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        stampSuitMaskDot(ctx, prev.x + (pos.x - prev.x) * t, prev.y + (pos.y - prev.y) * t, suitToolMode);
      }
      lastSuitMaskPosRef.current = { x: pos.x, y: pos.y };
      suitMaskModifiedRef.current = true;
      renderLiveComposite();
    },
    [activeStep, suitToolMode, natSize, clientToCompositePos, ensureSuitMaskCanvas, suitBrushSize, stampSuitMaskDot, renderLiveComposite]
  );

  const finishSuitMaskStroke = useCallback(() => {
    if (!isSuitMaskDrawingRef.current) return;
    isSuitMaskDrawingRef.current = false;
    lastSuitMaskPosRef.current = null;
    if (suitMaskModifiedRef.current) {
      suitMaskModifiedRef.current = false;
      const maskCanvas = suitEraseMaskRef?.current;
      const dataUrl = maskCanvas ? maskCanvas.toDataURL('image/png') : '';
      setSuitMaskTick((v) => v + 1);
      onCommitSuitMask?.(dataUrl);
    }
  }, [suitEraseMaskRef, onCommitSuitMask]);

  const handleTouchupPointerDown = (clientX: number, clientY: number, altKey: boolean, button: number, isTouch = false) => {
    if (activeStep !== 'touchup' || isLoading || loadError || showCompare) return;
    if (effectivePanMode || button === 1) {
      const vp = viewportRef.current;
      if (vp) {
        isPanningRef.current = true;
        panStartRef.current = { cx: clientX, cy: clientY, sl: vp.scrollLeft, st: vp.scrollTop };
      }
      return;
    }
    const pos = clientToImagePos(clientX, clientY);
    const canvas = workCanvasRef.current;
    if (!pos || !canvas) return;
    if (pos.x < 0 || pos.y < 0 || pos.x > canvas.width || pos.y > canvas.height) return;

    if (activeTool === 'clone' && (altKey || isPickingClone)) {
      setCloneSource({ x: pos.x, y: pos.y });
      cloneOffsetRef.current = null;
      setIsPickingClone(false);
      return;
    }
    if (activeTool === 'clone' && !cloneSource) {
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
    updateCursorFromClient(clientX, clientY, isTouch);
    if (applyRetouchDab(pos.x, pos.y)) strokeModifiedRef.current = true;
  };

  const handleTouchupPointerMove = (clientX: number, clientY: number, isTouch = false) => {
    if (activeStep !== 'touchup') return;
    updateCursorFromClient(clientX, clientY, isTouch);

    if (isPanningRef.current && panStartRef.current) {
      const vp = viewportRef.current;
      if (vp) {
        vp.scrollLeft = panStartRef.current.sl - (clientX - panStartRef.current.cx);
        vp.scrollTop = panStartRef.current.st - (clientY - panStartRef.current.cy);
      }
      return;
    }

    if (!isDrawingRef.current || activeTool === 'magic-erase') return;
    const pos = clientToImagePos(clientX, clientY);
    if (!pos) return;
    const anchor = lastStampPosRef.current || lastImgPosRef.current || pos;
    const dist = Math.hypot(pos.x - anchor.x, pos.y - anchor.y);

    if (activeTool === 'erase' || activeTool === 'restore') {
      const step = Math.max(0.75, brushSize * (brushSoftness > 5 ? 0.14 : 0.2));
      const steps = Math.max(1, Math.ceil(dist / step));
      const ctx = workCanvasRef.current?.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        const effStrength = steps > 1 && brushStrength < 98 ? Math.max(8, brushStrength * 0.45) : brushStrength;
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          stampNativeBrushDot(
            ctx,
            anchor.x + (pos.x - anchor.x) * t,
            anchor.y + (pos.y - anchor.y) * t,
            Math.max(1, brushSize / 2),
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
        1.5,
        brushSize * (activeTool === 'acne-remove' ? 0.34 : activeTool === 'clone' ? 0.2 : 0.22)
      );
      if (dist >= minStep) {
        if (applyRetouchDab(pos.x, pos.y)) strokeModifiedRef.current = true;
        lastStampPosRef.current = pos;
      }
    }
    lastImgPosRef.current = pos;
  };

  const onTouchStart = (e: React.TouchEvent) => {
    lastTouchTimeRef.current = Date.now();
    if (e.touches.length === 2) {
      e.preventDefault();
      if (activeStep === 'touchup') {
        finishStroke();
      } else {
        finishSuitMaskStroke();
        isPreviewPanningRef.current = false;
        previewPanStartRef.current = null;
      }
      const [t0, t1] = [e.touches[0], e.touches[1]];
      const isTouchup = activeStep === 'touchup';
      const vp = viewportRef.current;
      pinchRef.current = {
        active: true,
        dist: Math.max(1, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY)),
        midX: (t0.clientX + t1.clientX) / 2,
        midY: (t0.clientY + t1.clientY) / 2,
        startZoom: isTouchup ? zoomRef.current : previewZoomRef.current,
        startSL: vp ? vp.scrollLeft : 0,
        startST: vp ? vp.scrollTop : 0,
      };
      return;
    }
    if (e.touches.length === 1 && !pinchRef.current?.active) {
      const t = e.touches[0];
      if (activeStep === 'touchup') {
        handleTouchupPointerDown(t.clientX, t.clientY, false, 0, true);
      } else if (activeStep === 'suit' && suitToolMode !== 'move' && processedSuit) {
        handleSuitMaskPointerDown(t.clientX, t.clientY, true);
      } else if (previewZoomRef.current > 1.02) {
        const target = e.target as HTMLElement | null;
        const vp = viewportRef.current;
        if (vp && !target?.closest('[data-studio-suit-box="true"]')) {
          isPreviewPanningRef.current = true;
          previewPanStartRef.current = {
            cx: t.clientX,
            cy: t.clientY,
            sl: vp.scrollLeft,
            st: vp.scrollTop,
          };
        }
      }
    }
  };

  const onTouchMove = (e: React.TouchEvent) => {
    lastTouchTimeRef.current = Date.now();
    if (e.touches.length === 2 && pinchRef.current?.active) {
      e.preventDefault();
      const [t0, t1] = [e.touches[0], e.touches[1]];
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const midX = (t0.clientX + t1.clientX) / 2;
      const midY = (t0.clientY + t1.clientY) / 2;
      const vp = viewportRef.current;
      if (activeStep === 'touchup') {
        const minZ = Math.min(fitZoomRef.current || 0.25, 0.25);
        const nextZ = clamp(pinchRef.current.startZoom * (dist / pinchRef.current.dist), minZ, 8);
        setZoom(nextZ);
      } else {
        const nextZ = clamp(pinchRef.current.startZoom * (dist / pinchRef.current.dist), 0.5, 6);
        setPreviewZoom(nextZ);
      }
      if (vp) {
        vp.scrollLeft = pinchRef.current.startSL - (midX - pinchRef.current.midX);
        vp.scrollTop = pinchRef.current.startST - (midY - pinchRef.current.midY);
      }
      return;
    }
    if (e.touches.length === 1 && !pinchRef.current?.active) {
      const t = e.touches[0];
      if (activeStep === 'touchup') {
        e.preventDefault();
        handleTouchupPointerMove(t.clientX, t.clientY, true);
      } else if (activeStep === 'suit' && suitToolMode !== 'move' && processedSuit) {
        e.preventDefault();
        handleSuitMaskPointerMove(t.clientX, t.clientY, true);
      } else if (isPreviewPanningRef.current && previewPanStartRef.current) {
        e.preventDefault();
        const vp = viewportRef.current;
        if (vp) {
          vp.scrollLeft = previewPanStartRef.current.sl - (t.clientX - previewPanStartRef.current.cx);
          vp.scrollTop = previewPanStartRef.current.st - (t.clientY - previewPanStartRef.current.cy);
        }
      }
    }
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    lastTouchTimeRef.current = Date.now();
    if (e.touches.length < 2 && pinchRef.current?.active) pinchRef.current = null;
    if (e.touches.length === 0) {
      if (activeStep === 'touchup') {
        finishStroke();
        setCursorInfo(null);
      } else if (activeStep === 'suit') {
        finishSuitMaskStroke();
        if (suitToolMode !== 'move') setCursorInfo(null);
      }
      isPreviewPanningRef.current = false;
      previewPanStartRef.current = null;
    }
  };

  // ==================== 1MM HAIRLINE SUIT HANDLER BOX DRAG LOGIC ====================
  const startSuitHandleDrag = useCallback(
    (e: React.PointerEvent, mode: SuitDragHandleMode) => {
      if (activeStep !== 'suit' || !processedSuit || !onUpdateSuitTransform) return;
      const stageEl = compositeStageRef.current;
      const canvasEl = compositePreviewRef.current;
      if (!stageEl || !canvasEl) return;
      e.preventDefault();
      e.stopPropagation();

      const rect = canvasEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const box = getSuitFrameBox(rect.width, rect.height, processedSuit, suitTransform);
      const anchorClientX = rect.left + box.anchorX;
      const anchorClientY = rect.top + box.anchorY;
      const startDist = Math.max(8, Math.hypot(e.clientX - anchorClientX, e.clientY - anchorClientY));
      const startAngleDeg = (Math.atan2(e.clientY - anchorClientY, e.clientX - anchorClientX) * 180) / Math.PI;

      suitDragRef.current = {
        mode,
        startClientX: e.clientX,
        startClientY: e.clientY,
        frameW: rect.width,
        frameH: rect.height,
        anchorClientX,
        anchorClientY,
        startDist,
        startAngleDeg,
        initial: { ...suitTransform },
      };
      setActiveSuitDrag(mode);

      const handleMove = (ev: PointerEvent) => {
        const drag = suitDragRef.current;
        if (!drag || !onUpdateSuitTransform) return;

        if (drag.mode === 'move') {
          const dxPct = ((ev.clientX - drag.startClientX) / drag.frameW) * 100;
          const dyPct = ((ev.clientY - drag.startClientY) / drag.frameH) * 100;
          onUpdateSuitTransform((prev) => ({
            ...prev,
            x: clamp(Math.round((drag.initial.x + dxPct) * 10) / 10, -45, 45),
            y: clamp(Math.round((drag.initial.y + dyPct) * 10) / 10, 25, 110),
          }));
          return;
        }

        if (drag.mode === 'rotate') {
          const curAngleDeg =
            (Math.atan2(ev.clientY - drag.anchorClientY, ev.clientX - drag.anchorClientX) * 180) / Math.PI;
          let delta = curAngleDeg - drag.startAngleDeg;
          if (delta > 180) delta -= 360;
          if (delta < -180) delta += 360;
          onUpdateSuitTransform((prev) => ({
            ...prev,
            rotation: clamp(Math.round((drag.initial.rotation + delta) * 10) / 10, -25, 25),
          }));
          return;
        }

        if (
          drag.mode === 'scale-nw' ||
          drag.mode === 'scale-ne' ||
          drag.mode === 'scale-sw' ||
          drag.mode === 'scale-se'
        ) {
          const dist = Math.max(8, Math.hypot(ev.clientX - drag.anchorClientX, ev.clientY - drag.anchorClientY));
          const ratio = dist / drag.startDist;
          onUpdateSuitTransform((prev) => ({
            ...prev,
            scale: clamp(Math.round(drag.initial.scale * ratio * 100) / 100, 0.45, 1.85),
          }));
          return;
        }

        // Convert pointer delta into suit local rotated coordinates for crisp W/E/S resizing
        const rad = (-drag.initial.rotation * Math.PI) / 180;
        const rawDx = ev.clientX - drag.startClientX;
        const rawDy = ev.clientY - drag.startClientY;
        const localDx = rawDx * Math.cos(rad) - rawDy * Math.sin(rad);
        const localDy = rawDx * Math.sin(rad) + rawDy * Math.cos(rad);
        const baseBox = getSuitFrameBox(drag.frameW, drag.frameH, processedSuit, {
          ...drag.initial,
          scaleX: 1,
          scaleY: 1,
        });

        if (drag.mode === 'width-e' || drag.mode === 'width-w') {
          const sign = drag.mode === 'width-e' ? 1 : -1;
          const nextScaleX = drag.initial.scaleX + (sign * localDx * 2) / Math.max(20, baseBox.width);
          onUpdateSuitTransform((prev) => ({
            ...prev,
            scaleX: clamp(Math.round(nextScaleX * 100) / 100, 0.7, 1.45),
          }));
        } else if (drag.mode === 'height-s') {
          const nextScaleY = drag.initial.scaleY + localDy / Math.max(20, baseBox.height * (1 - processedSuit.collarAnchorNormY));
          onUpdateSuitTransform((prev) => ({
            ...prev,
            scaleY: clamp(Math.round(nextScaleY * 100) / 100, 0.7, 1.5),
          }));
        }
      };

      const handleUp = () => {
        suitDragRef.current = null;
        setActiveSuitDrag(null);
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleUp);
        window.removeEventListener('pointercancel', handleUp);
      };

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleUp);
      window.addEventListener('pointercancel', handleUp);
    },
    [activeStep, processedSuit, onUpdateSuitTransform, suitTransform]
  );

  if (!isOpen) return null;

  const suitDisplayScale =
    activeStep === 'suit' && natSize && compositePreviewRef.current
      ? compositePreviewRef.current.getBoundingClientRect().width / Math.max(1, natSize.w)
      : zoom;
  const cursorDiameterPx =
    activeStep === 'suit' && suitToolMode !== 'move'
      ? Math.max(6, suitBrushSize * suitDisplayScale)
      : Math.max(6, brushSize * zoom);
  const showBrushRing =
    !isLoading &&
    !loadError &&
    cursorInfo !== null &&
    ((activeStep === 'touchup' && !effectivePanMode && !showCompare && activeTool !== 'magic-erase') ||
      (activeStep === 'suit' && suitToolMode !== 'move' && Boolean(processedSuit)));

  const cloneScreenPos = (() => {
    if (
      activeStep !== 'touchup' ||
      !cloneSource ||
      !workCanvasRef.current ||
      !viewportRef.current ||
      activeTool !== 'clone'
    ) {
      return null;
    }
    const cRect = workCanvasRef.current.getBoundingClientRect();
    const target =
      isDrawingRef.current && cloneOffsetRef.current && cursorInfo
        ? {
            x: cursorInfo.imgX + cloneOffsetRef.current.dx,
            y: cursorInfo.imgY + cloneOffsetRef.current.dy,
          }
        : cloneSource;
    return {
      x: cRect.left + (target.x / workCanvasRef.current.width) * cRect.width,
      y: cRect.top + (target.y / workCanvasRef.current.height) * cRect.height,
    };
  })();

  const touchupBgStyle: React.CSSProperties =
    touchupBackdrop === 'checker' ? CHECKER_STYLE : { backgroundColor: touchupBackdrop };

  const cutoutTools = STUDIO_TOOLS.filter((t) => t.category === 'cutout');
  const retouchTools = STUDIO_TOOLS.filter((t) => t.category === 'retouch');
  const filteredSuits =
    suitCategory === 'all' ? SUIT_CATALOG : SUIT_CATALOG.filter((s) => s.category === suitCategory);

  const stepIndex = STUDIO_STEPS.findIndex((s) => s.id === activeStep);
  const prevStep = stepIndex > 0 ? STUDIO_STEPS[stepIndex - 1] : null;
  const nextStep = stepIndex < STUDIO_STEPS.length - 1 ? STUDIO_STEPS[stepIndex + 1] : null;

  const triggerExportWithSync = (fn?: () => void) => {
    if (!fn) return;
    if (isDirtyTouchupRef.current) {
      commitTouchupIfDirty();
      setTimeout(fn, 220);
      return;
    }
    fn();
  };

  // Live 1mm hairline suit handler box geometry CLAMPED cleanly inside the photo preview bounds
  const rawSuitBox =
    isPassportMode &&
    activeStep === 'suit' &&
    suitToolMode === 'move' &&
    showSuitBox &&
    processedSuit &&
    compositeBoxSize.w > 0 &&
    compositeBoxSize.h > 0
      ? getSuitFrameBox(compositeBoxSize.w, compositeBoxSize.h, processedSuit, suitTransform)
      : null;

  const suitOverlayBox = (() => {
    if (!rawSuitBox) return null;
    const frameW = compositeBoxSize.w;
    const frameH = compositeBoxSize.h;
    // Generous inner margin so the 1mm hairline box and every drag handle stay visibly INSIDE the photo preview (never merged into the outer photo border or clipped)
    const pad = Math.min(14, Math.max(8, Math.round(Math.min(frameW, frameH) * 0.035)));
    const minBox = 36;
    const rad = (rawSuitBox.rotation * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const halfRotW = (rawSuitBox.width * cos + rawSuitBox.height * sin) / 2;
    const halfRotH = (rawSuitBox.width * sin + rawSuitBox.height * cos) / 2;

    const fitsInside =
      rawSuitBox.cx - halfRotW >= pad &&
      rawSuitBox.cx + halfRotW <= frameW - pad &&
      rawSuitBox.cy - halfRotH >= pad &&
      rawSuitBox.cy + halfRotH <= frameH - pad;

    if (fitsInside) {
      return {
        left: rawSuitBox.cx - rawSuitBox.width / 2,
        top: rawSuitBox.cy - rawSuitBox.height / 2,
        width: Math.max(minBox, rawSuitBox.width),
        height: Math.max(minBox, rawSuitBox.height),
        rotation: rawSuitBox.rotation,
        collarTopPct: clamp(processedSuit ? processedSuit.collarAnchorNormY * 100 : 12, 8, 84),
        collarLeftPct: 50,
      };
    }

    const rawLeft = rawSuitBox.cx - halfRotW;
    const rawTop = rawSuitBox.cy - halfRotH;
    const rawRight = rawSuitBox.cx + halfRotW;
    const rawBottom = rawSuitBox.cy + halfRotH;
    const left = clamp(rawLeft, pad, Math.max(pad, frameW - pad - minBox));
    const top = clamp(rawTop, pad, Math.max(pad, frameH - pad - minBox));
    const right = clamp(rawRight, Math.min(frameW - pad, left + minBox), frameW - pad);
    const bottom = clamp(rawBottom, Math.min(frameH - pad, top + minBox), frameH - pad);
    const width = Math.max(minBox, right - left);
    const height = Math.max(minBox, bottom - top);
    const collarLeftPct = clamp(((rawSuitBox.anchorX - left) / width) * 100, 10, 90);
    const collarTopPct = clamp(((rawSuitBox.anchorY - top) / height) * 100, 8, 84);

    return {
      left,
      top,
      width,
      height,
      rotation: 0,
      collarTopPct,
      collarLeftPct,
    };
  })();

  const suitHandleScale = 1;

  return (
    <div
      data-touchup-studio="true"
      data-touchup-keep-open="true"
      role="dialog"
      aria-modal="true"
      aria-label={isPassportMode ? 'Full-View Passport Studio' : 'Full-View Precision Touchup Studio'}
      className="fixed inset-0 z-[9999] bg-slate-950 text-slate-100 flex flex-col select-none overflow-hidden"
    >
      {/* Hidden reusable file inputs */}
      {isPassportMode && (
        <>
          <input
            ref={customSuitInputRef}
            type="file"
            accept="image/png,image/webp,image/jpeg"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file || !onUploadCustomSuit) return;
              const reader = new FileReader();
              reader.onload = (ev) => {
                const src = ev.target?.result as string;
                if (src) onUploadCustomSuit(src);
              };
              reader.readAsDataURL(file);
              e.target.value = '';
            }}
          />
          <input
            ref={customBgInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file || !onUploadCustomBg) return;
              const reader = new FileReader();
              reader.onload = (ev) => {
                const src = ev.target?.result as string;
                if (!src) return;
                const img = new Image();
                img.onload = () => onUploadCustomBg(src, img);
                img.src = src;
              };
              reader.readAsDataURL(file);
              e.target.value = '';
            }}
          />
        </>
      )}

      {/* ==================== TOP HEADER ==================== */}
      <header className="shrink-0 min-h-[54px] px-2.5 sm:px-4 py-1.5 bg-slate-900/95 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
        {/* Left: Close + Title */}
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <button
            type="button"
            onClick={isPassportMode ? handleDoneAndClose : onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            title={isPassportMode ? 'Save & Exit Full View (Esc)' : 'Close without applying (Esc)'}
            aria-label="Close Full-View Studio"
          >
            <X className="w-4 h-4" />
          </button>
          <div className={`${isPassportMode ? 'hidden xl:block' : 'block'} min-w-0`}>
            <h2 className="text-xs sm:text-sm font-bold text-white leading-tight truncate">
              {isPassportMode ? 'Passport Studio' : 'Precision Touchup Studio'}
            </h2>
            {natSize && (
              <p className="text-[10px] font-mono text-emerald-300 leading-tight">
                {natSize.w}×{natSize.h} px · Original
              </p>
            )}
          </div>
        </div>

        {/* Center: 4-Step Stepper (Passport Mode) OR Undo/Redo/Compare (Touchup-Only Mode) */}
        {isPassportMode ? (
          <nav
            aria-label="Studio workflow steps"
            className="flex items-center gap-1 bg-slate-950/80 border border-slate-800 rounded-xl p-1 overflow-x-auto max-w-full"
          >
            {STUDIO_STEPS.map((st, idx) => {
              const Icon = st.icon;
              const active = activeStep === st.id;
              const done = idx < stepIndex;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => handleStepChange(st.id)}
                  className={`flex items-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#F97316] text-white shadow-sm'
                      : done
                        ? 'bg-slate-800/80 text-emerald-300 hover:bg-slate-800'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">{st.label}</span>
                  <span className="sm:hidden">{st.shortLabel}</span>
                </button>
              );
            })}
          </nav>
        ) : (
          <div className="flex items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={historyMeta.idx <= 0}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-800/90 border border-slate-700 text-slate-100 hover:bg-slate-700 disabled:opacity-35 text-[11px] font-bold cursor-pointer transition-colors"
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
            >
              <Undo className="w-3.5 h-3.5 text-[#F97316]" />
              <span>Undo</span>
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={historyMeta.idx >= historyMeta.len - 1}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-800/90 border border-slate-700 text-slate-100 hover:bg-slate-700 disabled:opacity-35 text-[11px] font-bold cursor-pointer transition-colors"
              title="Redo (Ctrl+Y)"
              aria-label="Redo"
            >
              <Redo className="w-3.5 h-3.5 text-[#F97316]" />
              <span>Redo</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCompare((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                showCompare
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'bg-slate-800/80 text-slate-200 border-slate-700 hover:bg-slate-700'
              }`}
              title="Compare before vs after"
            >
              <Eye className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{showCompare ? 'Original' : 'Compare'}</span>
            </button>
            <button
              type="button"
              onClick={handleReset}
              disabled={!isModified}
              className="hidden sm:inline-flex p-1.5 rounded-lg bg-slate-800/80 border border-slate-700 text-slate-200 hover:bg-slate-700 disabled:opacity-35 cursor-pointer"
              title="Reset changes"
              aria-label="Reset changes"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Right Actions */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {isPassportMode ? (
            <>
              {(activeStep === 'touchup' || (activeStep === 'suit' && selectedSuitId && processedSuit)) && (
                <div className="flex items-center gap-1" data-studio-suit-keep-open="true">
                  <button
                    type="button"
                    onClick={() => {
                      if (activeStep === 'suit') onUndoSuitMask?.();
                      else handleUndo();
                    }}
                    disabled={activeStep === 'suit' ? !canUndoSuitMask : historyMeta.idx <= 0}
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-800/90 border border-slate-700 text-slate-100 hover:bg-slate-700 disabled:opacity-35 text-[11px] font-bold cursor-pointer transition-colors"
                    title={activeStep === 'suit' ? 'Undo suit erase/restore (Ctrl+Z)' : 'Undo touchup (Ctrl+Z)'}
                    aria-label="Undo"
                  >
                    <Undo className="w-3.5 h-3.5 text-[#F97316]" />
                    <span>Undo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (activeStep === 'suit') onRedoSuitMask?.();
                      else handleRedo();
                    }}
                    disabled={activeStep === 'suit' ? !canRedoSuitMask : historyMeta.idx >= historyMeta.len - 1}
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-800/90 border border-slate-700 text-slate-100 hover:bg-slate-700 disabled:opacity-35 text-[11px] font-bold cursor-pointer transition-colors"
                    title={activeStep === 'suit' ? 'Redo suit erase/restore (Ctrl+Y)' : 'Redo touchup (Ctrl+Y)'}
                    aria-label="Redo"
                  >
                    <Redo className="w-3.5 h-3.5 text-[#F97316]" />
                    <span>Redo</span>
                  </button>
                </div>
              )}
              {activeStep === 'touchup' && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowCompare((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                      showCompare
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-slate-800/80 text-slate-200 border-slate-700 hover:bg-slate-700'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{showCompare ? 'Original' : 'Compare'}</span>
                  </button>
                  {isPassportMode && selectedSuitId && processedSuit && (
                    <button
                      type="button"
                      onClick={() => setShowSuitGhostInTouchup((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                        showSuitGhostInTouchup
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                          : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:bg-slate-700'
                      }`}
                      title="Your selected suit is safely kept. Toggle live suit preview while touching up."
                    >
                      <Shirt className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">{showSuitGhostInTouchup ? 'Suit Kept' : 'Show Suit'}</span>
                    </button>
                  )}
                </>
              )}

              {prevStep && (
                <button
                  type="button"
                  onClick={() => handleStepChange(prevStep.id)}
                  className="hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
              )}

              {nextStep ? (
                <button
                  type="button"
                  onClick={() => handleStepChange(nextStep.id)}
                  disabled={isLoading || !!loadError}
                  className="px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold bg-[#F97316] hover:bg-[#EA580C] text-white flex items-center gap-1 shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  <span className="hidden sm:inline">Next: {nextStep.shortLabel}</span>
                  <span className="sm:hidden">Next</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleDoneAndClose}
                  disabled={isSaving}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1 shadow-sm cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'Saving…' : 'Done'}</span>
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleStandaloneDownloadPng}
                disabled={isLoading || !!loadError}
                className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 disabled:opacity-50 cursor-pointer"
                title="Download lossless PNG"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                <span>PNG</span>
              </button>
              <button
                type="button"
                onClick={handleDoneAndClose}
                disabled={isLoading || !!loadError || isSaving}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#F97316] hover:bg-[#EA580C] text-white flex items-center gap-1 shadow-sm disabled:opacity-50 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{isSaving ? 'Applying…' : 'Apply'}</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* ==================== MAIN STUDIO BODY ==================== */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* DESKTOP LEFT CONTROL DOCK */}
        <aside className="hidden lg:flex w-[274px] shrink-0 bg-slate-900 border-r border-slate-800 flex-col overflow-y-auto p-3 gap-3.5">
          {/* STEP 1: TOUCHUP PANEL */}
          {activeStep === 'touchup' && (
            <>
              <div>
                <div className="flex items-center justify-between px-1 mb-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Remove & Edge Precision
                  </span>
                  {isModified && (
                    <button
                      type="button"
                      onClick={handleReset}
                      className="text-[10px] font-semibold text-red-300 hover:text-red-200 flex items-center gap-0.5 cursor-pointer"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      Reset
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {cutoutTools.map((tool) => {
                    const Icon = tool.icon;
                    const active = activeTool === tool.id;
                    return (
                      <button
                        key={tool.id}
                        type="button"
                        onClick={() => selectTool(tool.id)}
                        className={`flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-lg text-[10px] font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#F97316]/15 border-[#F97316] text-orange-300'
                            : 'bg-slate-800/60 border-slate-800 text-slate-300 hover:bg-slate-800 hover:border-slate-700'
                        }`}
                        title={tool.hint}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span className="leading-tight text-center">{tool.shortLabel}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => selectTool('pan')}
                    className={`flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-lg text-[10px] font-semibold border transition-colors cursor-pointer ${
                      activeTool === 'pan'
                        ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                        : 'bg-slate-800/60 border-slate-800 text-slate-300 hover:bg-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <Hand className="w-3.5 h-3.5" />
                    <span className="leading-tight">Pan</span>
                  </button>
                </div>
              </div>

              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2 px-1">
                  Fine Retouch & Healing
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {retouchTools.map((tool) => {
                    const Icon = tool.icon;
                    const active = activeTool === tool.id;
                    return (
                      <button
                        key={tool.id}
                        type="button"
                        onClick={() => selectTool(tool.id)}
                        className={`flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-lg text-[10px] font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#F97316]/15 border-[#F97316] text-orange-300'
                            : 'bg-slate-800/60 border-slate-800 text-slate-300 hover:bg-slate-800 hover:border-slate-700'
                        }`}
                        title={tool.hint}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span className="leading-tight text-center">{tool.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-3">
                <div>
                  <div className="text-xs font-bold text-white">{activeToolMeta.label}</div>
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{activeToolMeta.hint}</p>
                </div>

                {activeTool !== 'pan' && activeTool !== 'magic-erase' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-300 font-medium">Brush Size</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setBrushSize((s) => Math.max(2, s - (s > 20 ? 5 : 1)))}
                          className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold leading-none cursor-pointer"
                          title="Decrease brush size ([)"
                        >
                          -
                        </button>
                        <span className="font-mono text-orange-300 min-w-[36px] text-center">{brushSize}px</span>
                        <button
                          type="button"
                          onClick={() => setBrushSize((s) => Math.min(200, s + (s >= 20 ? 5 : 1)))}
                          className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold leading-none cursor-pointer"
                          title="Increase brush size (])"
                        >
                          +
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={200}
                      value={brushSize}
                      onChange={(e) => setBrushSize(Number(e.target.value))}
                      className="w-full accent-[#F97316] cursor-pointer"
                    />
                    <div className="flex items-center justify-between gap-1">
                      {MICRO_BRUSH_PRESETS.map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setBrushSize(sz)}
                          className={`flex-1 py-0.5 rounded text-[9px] font-mono font-bold border cursor-pointer ${
                            brushSize === sz
                              ? 'bg-[#F97316] text-white border-[#F97316]'
                              : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-white'
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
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
                      min={2}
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
                      className={`w-full py-1.5 px-2.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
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
                        className="accent-[#F97316]"
                      />
                      Auto tone-match (Heal)
                    </label>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
                  Inspect Backdrop
                </div>
                <div className="flex flex-wrap gap-1.5 px-1">
                  {BG_SWATCHES.map((sw) => (
                    <button
                      key={sw.id}
                      type="button"
                      onClick={() => setTouchupBackdrop(sw.id)}
                      title={sw.label}
                      className={`w-7 h-7 rounded-md border-2 cursor-pointer ${
                        touchupBackdrop === sw.id ? 'border-[#F97316] scale-105' : 'border-slate-700 hover:border-slate-400'
                      }`}
                      style={sw.color === 'checker' ? CHECKER_STYLE : { backgroundColor: sw.color }}
                    />
                  ))}
                </div>
              </div>

              {isPassportMode && (
                <button
                  type="button"
                  onClick={handleDoneAndClose}
                  className="mt-auto w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
                >
                  Save & Return to Page
                </button>
              )}
            </>
          )}

          {/* STEP 2: SUIT & OUTFIT PANEL */}
          {isPassportMode && activeStep === 'suit' && (
            <div data-studio-suit-keep-open="true" className="contents">
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-lg p-0.5">
                  {(['all', 'men', 'women'] as SuitCategory[]).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => onChangeSuitCategory?.(cat)}
                      className={`px-2 py-1 rounded-md text-[10px] font-bold capitalize cursor-pointer ${
                        suitCategory === cat ? 'bg-[#F97316] text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => customSuitInputRef.current?.click()}
                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-bold text-slate-200 flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3 h-3 text-[#F97316]" />
                  Upload
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => onSelectSuit?.(null)}
                  className={`flex flex-col items-center justify-center p-1.5 rounded-lg border text-[10px] font-semibold h-[74px] cursor-pointer ${
                    !selectedSuitId
                      ? 'bg-[#F97316]/15 border-[#F97316] text-orange-300'
                      : 'bg-slate-800/60 border-slate-800 text-slate-400 hover:border-slate-600'
                  }`}
                >
                  <Trash2 className="w-4 h-4 mb-1" />
                  <span>None</span>
                </button>

                {customSuitSrc && (
                  <button
                    type="button"
                    onClick={() => onSelectSuit?.('custom')}
                    className={`flex flex-col items-center justify-between p-1 rounded-lg border text-[9px] font-semibold h-[74px] overflow-hidden cursor-pointer ${
                      selectedSuitId === 'custom'
                        ? 'bg-[#F97316]/15 border-[#F97316] text-orange-300'
                        : 'bg-slate-800/60 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <img src={customSuitSrc} alt="Custom suit" className="w-full h-11 object-contain" />
                    <span className="truncate w-full text-center">Custom</span>
                  </button>
                )}

                {filteredSuits.map((item) => {
                  const thumb = suitThumbs[item.id] || item.src;
                  const active = selectedSuitId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectSuit?.(item.id)}
                      className={`flex flex-col items-center justify-between p-1 rounded-lg border text-[9px] font-semibold h-[74px] overflow-hidden cursor-pointer ${
                        active
                          ? 'bg-[#F97316]/15 border-[#F97316] text-orange-300 ring-1 ring-[#F97316]/40'
                          : 'bg-slate-800/60 border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                      title={`${item.name} — ${item.subtitle}`}
                    >
                      <div className="w-full h-11 bg-white/95 rounded flex items-center justify-center overflow-hidden p-0.5">
                        <img src={thumb} alt={item.name} className="w-full h-full object-contain" />
                      </div>
                      <span className="truncate w-full text-center">{item.name}</span>
                    </button>
                  );
                })}
              </div>

              {selectedSuitId && (
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-bold text-white">Suit Fit & Handler</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setShowSuitBox((v) => !v)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                          showSuitBox
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                            : 'bg-slate-800 border-slate-700 text-slate-400'
                        }`}
                        title="Toggle 1mm hairline handler box"
                      >
                        {showSuitBox ? 'Box On' : 'Box Off'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onAutoFitSuit?.()}
                        className="px-2 py-0.5 rounded bg-[#F97316] hover:bg-[#EA580C] text-white text-[10px] font-bold cursor-pointer"
                      >
                        Auto Fit
                      </button>
                      <button
                        type="button"
                        onClick={() => onResetSuit?.()}
                        className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                        title="Reset suit position"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Quick Nudge D-Pad + Flip */}
                  <div className="flex items-center justify-between gap-2 bg-slate-900 border border-slate-800 rounded-lg p-1.5">
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => onNudgeSuit?.(-0.5, 0)} className="p-1 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer" title="Nudge Left"><ChevronLeft className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => onNudgeSuit?.(0, -0.5)} className="p-1 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer" title="Nudge Up"><ChevronUp className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => onNudgeSuit?.(0, 0.5)} className="p-1 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer" title="Nudge Down"><ChevronDown className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => onNudgeSuit?.(0.5, 0)} className="p-1 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer" title="Nudge Right"><ChevronRight className="w-3.5 h-3.5" /></button>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUpdateSuitTransform?.((p) => ({ ...p, flipX: !p.flipX }))}
                      className={`px-2 py-1 rounded text-[10px] font-bold flex items-center gap-1 border cursor-pointer ${
                        suitTransform.flipX
                          ? 'bg-[#F97316]/20 border-[#F97316] text-orange-300'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      <FlipHorizontal2 className="w-3 h-3" />
                      Flip
                    </button>
                  </div>

                  {[
                    { label: 'Scale', val: Math.round(suitTransform.scale * 100), min: 45, max: 185, suffix: '%', set: (v: number) => onUpdateSuitTransform?.((p) => ({ ...p, scale: v / 100 })) },
                    { label: 'Width', val: Math.round(suitTransform.scaleX * 100), min: 70, max: 145, suffix: '%', set: (v: number) => onUpdateSuitTransform?.((p) => ({ ...p, scaleX: v / 100 })) },
                    { label: 'Height', val: Math.round(suitTransform.scaleY * 100), min: 70, max: 150, suffix: '%', set: (v: number) => onUpdateSuitTransform?.((p) => ({ ...p, scaleY: v / 100 })) },
                    { label: 'Rotate', val: Math.round(suitTransform.rotation), min: -25, max: 25, suffix: '°', set: (v: number) => onUpdateSuitTransform?.((p) => ({ ...p, rotation: v })) },
                    { label: 'Neck Cut', val: Math.round(suitTransform.neckCutOffset), min: -15, max: 15, suffix: '%', set: (v: number) => onUpdateSuitTransform?.((p) => ({ ...p, neckCutOffset: v })) },
                    { label: 'Suit Light', val: Math.round(suitTransform.brightness), min: 60, max: 140, suffix: '%', set: (v: number) => onUpdateSuitTransform?.((p) => ({ ...p, brightness: v })) },
                    { label: 'Suit Contrast', val: Math.round(suitTransform.contrast), min: 60, max: 140, suffix: '%', set: (v: number) => onUpdateSuitTransform?.((p) => ({ ...p, contrast: v })) },
                  ].map((sl) => (
                    <div key={sl.label} className="space-y-0.5">
                      <div className="flex justify-between text-[10px]">
                        <span className="text-slate-300">{sl.label}</span>
                        <span className="font-mono text-orange-300">{sl.val}{sl.suffix}</span>
                      </div>
                      <input
                        type="range"
                        min={sl.min}
                        max={sl.max}
                        value={sl.val}
                        onChange={(e) => sl.set(Number(e.target.value))}
                        className="w-full accent-[#F97316] cursor-pointer"
                      />
                    </div>
                  ))}

                  <label className="flex items-center gap-2 text-[11px] text-slate-300 pt-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={suitTransform.hideOldClothes}
                      onChange={(e) => onUpdateSuitTransform?.((p) => ({ ...p, hideOldClothes: e.target.checked }))}
                      className="accent-[#F97316]"
                    />
                    Hide old shoulders/clothes
                  </label>

                  {/* Suit Erase & Restore Brush (preserves subject pixels 100%) */}
                  <div className="pt-2.5 border-t border-slate-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-white">Suit Erase & Adjust</span>
                      {canUndoSuitMask && onResetSuitMask && (
                        <button
                          type="button"
                          onClick={() => {
                            onResetSuitMask();
                            setSuitMaskTick((v) => v + 1);
                          }}
                          className="text-[10px] font-semibold text-red-300 hover:text-red-200 cursor-pointer"
                        >
                          Reset Mask
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        onClick={() => setSuitToolMode('move')}
                        className={`py-1.5 px-1 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer ${
                          suitToolMode === 'move'
                            ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                            : 'bg-slate-800/70 border-slate-700 text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        <Hand className="w-3 h-3" />
                        Move
                      </button>
                      <button
                        type="button"
                        onClick={() => setSuitToolMode('erase')}
                        className={`py-1.5 px-1 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer ${
                          suitToolMode === 'erase'
                            ? 'bg-[#F97316] border-[#F97316] text-white'
                            : 'bg-slate-800/70 border-slate-700 text-slate-300 hover:bg-slate-800'
                        }`}
                        title="Erase parts of the suit while preserving the subject photo"
                      >
                        <Eraser className="w-3 h-3" />
                        Erase
                      </button>
                      <button
                        type="button"
                        onClick={() => setSuitToolMode('restore')}
                        className={`py-1.5 px-1 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer ${
                          suitToolMode === 'restore'
                            ? 'bg-emerald-600 border-emerald-400 text-white'
                            : 'bg-slate-800/70 border-slate-700 text-slate-300 hover:bg-slate-800'
                        }`}
                        title="Restore erased parts of the suit"
                      >
                        <Paintbrush className="w-3 h-3" />
                        Restore
                      </button>
                    </div>

                    {suitToolMode !== 'move' && (
                      <div className="space-y-1.5 bg-slate-900/70 border border-slate-800 rounded-lg p-2">
                        <div className="space-y-0.5">
                          <div className="flex justify-between text-[10px]">
                            <span className="text-slate-300">Brush Size</span>
                            <span className="font-mono text-orange-300">{suitBrushSize}px</span>
                          </div>
                          <input
                            type="range"
                            min={4}
                            max={140}
                            value={suitBrushSize}
                            onChange={(e) => setSuitBrushSize(Number(e.target.value))}
                            className="w-full accent-[#F97316] cursor-pointer"
                          />
                          <div className="flex gap-1 pt-0.5">
                            {[10, 24, 42, 72].map((sz) => (
                              <button
                                key={sz}
                                type="button"
                                onClick={() => setSuitBrushSize(sz)}
                                className={`flex-1 py-0.5 rounded text-[9px] font-mono font-bold border cursor-pointer ${
                                  suitBrushSize === sz
                                    ? 'bg-[#F97316] text-white border-[#F97316]'
                                    : 'bg-slate-800 text-slate-300 border-slate-700'
                                }`}
                              >
                                {sz}px
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="space-y-0.5">
                          <div className="flex justify-between text-[10px]">
                            <span className="text-slate-300">Edge Softness</span>
                            <span className="font-mono text-slate-200">{suitBrushSoftness}%</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={suitBrushSoftness}
                            onChange={(e) => setSuitBrushSoftness(Number(e.target.value))}
                            className="w-full accent-[#F97316] cursor-pointer"
                          />
                        </div>
                        <p className="text-[10px] text-emerald-300/90 leading-snug">
                          Erasing removes only the suit — your subject photo stays preserved.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
              <p className="text-[10px] text-slate-500 px-1 leading-snug">
                {suitToolMode === 'move'
                  ? 'Drag inside the hairline box to move, corners to scale, sides for width, bottom for height, or inner top dot to tilt. Click outside the photo to hide the box.'
                  : 'Brush directly on the photo to erase or restore the suit cleanly while keeping the subject intact.'}
              </p>
            </div>
          )}

          {/* STEP 3: BACKGROUND, ADJUSTMENTS & BORDER PANEL */}
          {isPassportMode && activeStep === 'background' && (
            <>
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">Background</span>
                  {onRerunBgRemoval && (
                    <button
                      type="button"
                      onClick={() => {
                        explicitRerunRef.current = true;
                        allowReloadRef.current = true;
                        onRerunBgRemoval();
                      }}
                      disabled={isRemovingBg}
                      className="text-[10px] font-bold text-orange-300 hover:text-orange-200 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${isRemovingBg ? 'animate-spin' : ''}`} />
                      {isRemovingBg ? 'Removing…' : 'AI Cutout'}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {colors.map((c) => {
                    const active = bgColor === c.value;
                    return (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() => onSelectBgColor?.(c.value)}
                        title={c.name}
                        className={`h-9 rounded-lg border-2 flex items-center justify-center text-[9px] font-bold cursor-pointer ${
                          active ? 'border-[#F97316] ring-2 ring-[#F97316]/30 scale-[1.03]' : 'border-slate-700 hover:border-slate-400'
                        }`}
                        style={c.value === 'transparent' ? CHECKER_STYLE : { backgroundColor: c.value }}
                      >
                        {c.value === 'transparent' && (
                          <span className="bg-slate-950/70 text-white px-1 rounded text-[8px]">None</span>
                        )}
                      </button>
                    );
                  })}
                  <label
                    className={`h-9 rounded-lg border-2 cursor-pointer flex items-center justify-center relative overflow-hidden ${
                      bgColor === 'custom' ? 'border-[#F97316]' : 'border-slate-700 hover:border-slate-400'
                    }`}
                    style={{ backgroundColor: customColor }}
                  >
                    <input
                      type="color"
                      value={customColor}
                      onChange={(e) => {
                        onChangeCustomColor?.(e.target.value);
                        onSelectBgColor?.('custom');
                      }}
                      className="opacity-0 absolute inset-0 cursor-pointer"
                    />
                    <span className="text-[8px] font-bold bg-slate-950/70 text-white px-1 rounded">Pick</span>
                  </label>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => customBgInputRef.current?.click()}
                    className="flex-1 py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#F97316]" />
                    Custom BG Image
                  </button>
                  {customBgImage && (
                    <button
                      type="button"
                      onClick={() => onClearCustomBg?.()}
                      className="p-1.5 rounded-lg bg-red-950/60 border border-red-800 text-red-300 hover:bg-red-900/60 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">Photo Lighting</span>
                  <button type="button" onClick={() => onResetAdjustments?.()} className="text-[10px] font-semibold text-slate-400 hover:text-white cursor-pointer">
                    Reset
                  </button>
                </div>
                {[
                  { label: 'Brightness', val: brightness, min: 50, max: 150, set: onChangeBrightness },
                  { label: 'Contrast', val: contrast, min: 50, max: 150, set: onChangeContrast },
                  { label: 'Saturation', val: saturation, min: 0, max: 200, set: onChangeSaturation },
                ].map((sl) => (
                  <div key={sl.label} className="space-y-0.5">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-300">{sl.label}</span>
                      <span className="font-mono text-orange-300">{sl.val}%</span>
                    </div>
                    <input
                      type="range"
                      min={sl.min}
                      max={sl.max}
                      value={sl.val}
                      onChange={(e) => sl.set?.(Number(e.target.value))}
                      className="w-full accent-[#F97316] cursor-pointer"
                    />
                  </div>
                ))}
              </div>

              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-white block">Photo Size Preset</label>
                  <select
                    value={selectedPreset.id}
                    onChange={(e) => {
                      const p = presets.find((item) => item.id === e.target.value);
                      if (p) onSelectPreset?.(p);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-[#F97316]"
                  >
                    {presets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-center justify-between text-[11px] font-bold text-white cursor-pointer">
                  <span className="flex items-center gap-1.5">
                    <Square className="w-3.5 h-3.5 text-[#F97316]" />
                    Black Frame Border
                  </span>
                  <input type="checkbox" checked={hasBorder} onChange={(e) => onToggleBorder?.(e.target.checked)} className="accent-[#F97316]" />
                </label>
                {hasBorder && (
                  <div className="space-y-0.5">
                    <div className="flex justify-between text-[10px] text-slate-300">
                      <span>Border Thickness</span>
                      <span className="font-mono text-orange-300">{borderThickness} px</span>
                    </div>
                    <input type="range" min={1} max={10} value={borderThickness} onChange={(e) => onChangeBorderThickness?.(Number(e.target.value))} className="w-full accent-[#F97316] cursor-pointer" />
                  </div>
                )}

                <div className="space-y-1 pt-1 border-t border-slate-800">
                  <div className="text-[10px] font-bold text-slate-300">Output Resolution (DPI)</div>
                  <div className="grid grid-cols-3 gap-1">
                    {[150, 300, 600].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => onChangeDpi?.(d)}
                        className={`py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                          dpi === d ? 'bg-[#F97316] text-white border-[#F97316]' : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
                        }`}
                      >
                        {d} DPI
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* STEP 4: PRINT & EXPORT PANEL */}
          {isPassportMode && activeStep === 'print' && (
            <>
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2.5">
                <label className="text-xs font-bold text-white block">Paper / Sheet Size</label>
                <select
                  value={paperSize.id}
                  onChange={(e) => {
                    const p = paperSizes.find((item) => item.id === e.target.value);
                    if (p) onSelectPaperSize?.(p);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-[#F97316]"
                >
                  {paperSizes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>

                {paperSize.id === 'custom' && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] text-slate-400">Width (mm)</label>
                      <input type="number" min={30} max={600} value={customPaper.width} onChange={(e) => onChangeCustomPaper?.({ ...customPaper, width: Number(e.target.value) || 210 })} className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-white" />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-400">Height (mm)</label>
                      <input type="number" min={30} max={600} value={customPaper.height} onChange={(e) => onChangeCustomPaper?.({ ...customPaper, height: Number(e.target.value) || 297 })} className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-white" />
                    </div>
                  </div>
                )}

                {paperSize.id === 'custom-grid' && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] text-slate-400">Rows</label>
                      <input type="number" min={1} max={12} value={customGrid.rows} onChange={(e) => onChangeCustomGrid?.({ ...customGrid, rows: Number(e.target.value) || 1 })} className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-white" />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-400">Columns</label>
                      <input type="number" min={1} max={12} value={customGrid.cols} onChange={(e) => onChangeCustomGrid?.({ ...customGrid, cols: Number(e.target.value) || 1 })} className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-white" />
                    </div>
                  </div>
                )}

                <label className="flex items-center justify-between text-[11px] font-semibold text-slate-200 cursor-pointer pt-1">
                  <span>Black Frame Border</span>
                  <input type="checkbox" checked={hasBorder} onChange={(e) => onToggleBorder?.(e.target.checked)} className="accent-[#F97316]" />
                </label>

                <div className="grid grid-cols-3 gap-1">
                  {[150, 300, 600].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => onChangeDpi?.(d)}
                      className={`py-1 rounded text-[10px] font-bold border cursor-pointer ${
                        dpi === d ? 'bg-[#F97316] text-white border-[#F97316]' : 'bg-slate-900 text-slate-300 border-slate-700'
                      }`}
                    >
                      {d} DPI
                    </button>
                  ))}
                </div>

                {printLayout.isValid && (
                  <div className="text-[10px] font-mono text-emerald-300 bg-slate-900 rounded-lg px-2.5 py-1.5 border border-slate-800">
                    {printLayout.isSingle
                      ? `Single · ${Math.round(selectedPreset.width || 35)}×${Math.round(selectedPreset.height || 45)} mm · ${dpi} DPI`
                      : `${printLayout.photoCount} photos · ${Math.round(printLayout.sheetWidthMm)}×${Math.round(printLayout.sheetHeightMm)} mm · ${dpi} DPI`}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <button type="button" onClick={() => triggerExportWithSync(onPrintSheet)} disabled={isProcessingExport || !printLayout.isValid} className="w-full py-2.5 px-3 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50 cursor-pointer">
                  <Printer className="w-4 h-4" />
                  Print Sheet Now
                </button>
                <button type="button" onClick={() => triggerExportWithSync(onDownloadPdf)} disabled={isProcessingExport || !printLayout.isValid} className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer">
                  <FileText className="w-4 h-4" />
                  Download Print PDF
                </button>
                <div className="grid grid-cols-2 gap-1.5">
                  <button type="button" onClick={() => triggerExportWithSync(() => onDownloadSheet?.('jpg'))} disabled={isProcessingExport || !printLayout.isValid} className="py-2 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-white flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer">
                    <Download className="w-3.5 h-3.5 text-[#F97316]" />
                    Sheet JPG
                  </button>
                  <button type="button" onClick={() => triggerExportWithSync(() => onDownloadSheet?.('png'))} disabled={isProcessingExport || !printLayout.isValid} className="py-2 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-white flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer">
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                    Sheet PNG
                  </button>
                </div>
                <button type="button" onClick={() => triggerExportWithSync(onDownloadSingle)} disabled={isProcessingExport} className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer">
                  <ImageDown className="w-3.5 h-3.5 text-sky-400" />
                  Download Single Photo (PNG)
                </button>
                {printError && (
                  <p className="text-[11px] text-red-300 bg-red-950/60 border border-red-800 rounded-lg px-2.5 py-1.5">
                    {printError}
                  </p>
                )}
                {printNotice && (
                  <p className="text-[11px] text-emerald-300 bg-emerald-950/50 border border-emerald-800 rounded-lg px-2.5 py-1.5">
                    {printNotice}
                  </p>
                )}
              </div>
            </>
          )}
        </aside>

        {/* ==================== CENTER FULL-VIEW LIVE CANVAS ==================== */}
        <main
          ref={viewportRef}
          onMouseDown={(e) => {
            if (Date.now() - lastTouchTimeRef.current < 500) return;
            if (activeStep === 'touchup') {
              handleTouchupPointerDown(e.clientX, e.clientY, e.altKey, e.button, false);
              return;
            }
            if (activeStep === 'suit' && suitToolMode !== 'move' && processedSuit && e.button === 0) {
              handleSuitMaskPointerDown(e.clientX, e.clientY, false);
              return;
            }
            if (previewZoomRef.current > 1.02 && e.button === 0) {
              const target = e.target as HTMLElement | null;
              const vp = viewportRef.current;
              if (vp && !target?.closest('[data-studio-suit-box="true"]')) {
                isPreviewPanningRef.current = true;
                previewPanStartRef.current = {
                  cx: e.clientX,
                  cy: e.clientY,
                  sl: vp.scrollLeft,
                  st: vp.scrollTop,
                };
              }
            }
          }}
          onMouseMove={(e) => {
            if (Date.now() - lastTouchTimeRef.current < 500) return;
            if (activeStep === 'touchup') {
              handleTouchupPointerMove(e.clientX, e.clientY, false);
              return;
            }
            if (activeStep === 'suit' && suitToolMode !== 'move' && processedSuit) {
              handleSuitMaskPointerMove(e.clientX, e.clientY, false);
              return;
            }
            if (isPreviewPanningRef.current && previewPanStartRef.current) {
              const vp = viewportRef.current;
              if (vp) {
                vp.scrollLeft = previewPanStartRef.current.sl - (e.clientX - previewPanStartRef.current.cx);
                vp.scrollTop = previewPanStartRef.current.st - (e.clientY - previewPanStartRef.current.cy);
              }
            }
          }}
          onMouseUp={() => {
            if (Date.now() - lastTouchTimeRef.current < 500) return;
            finishStroke();
            finishSuitMaskStroke();
            isPreviewPanningRef.current = false;
            previewPanStartRef.current = null;
          }}
          onMouseLeave={() => {
            finishStroke();
            finishSuitMaskStroke();
            setCursorInfo(null);
            isPreviewPanningRef.current = false;
            previewPanStartRef.current = null;
          }}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onTouchCancel={onTouchEnd}
          className={`relative flex-1 min-h-0 overflow-auto bg-[radial-gradient(circle_at_center,#1e293b_0%,#020617_100%)] touch-none ${
            activeStep === 'touchup'
              ? effectivePanMode
                ? 'cursor-grab active:cursor-grabbing'
                : isPickingClone || activeTool === 'magic-erase'
                  ? 'cursor-crosshair'
                  : showCompare
                    ? 'cursor-default'
                    : 'cursor-none'
              : activeStep === 'suit' && suitToolMode !== 'move' && processedSuit
                ? 'cursor-none'
                : previewZoom > 1.02
                  ? 'cursor-grab active:cursor-grabbing'
                  : ''
          }`}
        >
          <div className="relative flex min-w-full min-h-full p-3 sm:p-6 box-border">
          {isLoading && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 text-slate-300 text-xs pointer-events-none">
              <Loader2 className="w-7 h-7 text-[#F97316] animate-spin" />
              <span>Loading photo preview…</span>
            </div>
          )}

          {loadError && (
            <div className="absolute inset-0 z-30 flex items-center justify-center p-4">
              <div className="max-w-xs text-center p-4 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs">
                {loadError}
              </div>
            </div>
          )}

          {/* STEP 1 STAGE: Full native-resolution editable canvas sized cleanly inside scrollable viewport */}
          {natSize && !loadError && (
            <div
              ref={touchupStageRef}
              className={`relative m-auto shrink-0 shadow-[0_24px_64px_rgba(0,0,0,0.65)] ring-1 ring-white/10 overflow-hidden ${
                activeStep === 'touchup' ? 'block' : 'hidden'
              }`}
              style={{
                width: Math.max(1, Math.round(natSize.w * zoom)),
                height: Math.max(1, Math.round(natSize.h * zoom)),
                opacity: isLoading ? 0 : 1,
                ...touchupBgStyle,
              }}
            >
              {/* Rear collar layer BEHIND the editable subject cutout */}
              {isPassportMode && selectedSuitId && processedSuit && showSuitGhostInTouchup && !showCompare && (
                <canvas
                  ref={touchupSuitBackRef}
                  width={natSize.w}
                  height={natSize.h}
                  className="pointer-events-none absolute inset-0 w-full h-full z-0"
                  style={{ imageRendering: zoom >= 2.2 ? 'pixelated' : 'auto' }}
                />
              )}
              <canvas
                ref={workCanvasRef}
                width={natSize.w}
                height={natSize.h}
                className="block w-full h-full relative z-10"
                style={{
                  imageRendering: zoom >= 2.2 ? 'pixelated' : 'auto',
                  display: showCompare ? 'none' : 'block',
                }}
              />
              {/* Front jacket/lapels layer IN FRONT of the subject cutout so suit stays cleanly intact while touching up */}
              {isPassportMode && selectedSuitId && processedSuit && showSuitGhostInTouchup && !showCompare && (
                <canvas
                  ref={touchupSuitFrontRef}
                  width={natSize.w}
                  height={natSize.h}
                  className="pointer-events-none absolute inset-0 w-full h-full z-20"
                  style={{ imageRendering: zoom >= 2.2 ? 'pixelated' : 'auto' }}
                />
              )}
              {showCompare && (
                <img
                  src={originalSrc || currentSrc}
                  alt="Original before touchup"
                  draggable={false}
                  className="block w-full h-full object-fill pointer-events-none"
                  style={{ imageRendering: zoom >= 2.2 ? 'pixelated' : 'auto' }}
                />
              )}
            </div>
          )}

          {/* STEP 2 & STEP 3 STAGE: Live Composite + Crisp 1mm Hairline Adjustable Suit Handler Box */}
          {isPassportMode && natSize && !loadError && (
            <div
              className={`m-auto shrink-0 items-center justify-center ${
                activeStep === 'suit' || activeStep === 'background' ? 'flex' : 'hidden'
              }`}
            >
              <div
                ref={compositeStageRef}
                data-studio-suit-frame="true"
                onClick={() => {
                  if (activeStep === 'suit' && selectedSuitId && !showSuitBox) {
                    setShowSuitBox(true);
                  }
                }}
                className="relative shrink-0 shadow-[0_24px_64px_rgba(0,0,0,0.65)] rounded-sm overflow-hidden"
                style={{
                  ...(bgColor === 'transparent' ? CHECKER_STYLE : undefined),
                  width: fitCompositeSize.w > 0 ? Math.max(1, Math.round(fitCompositeSize.w * previewZoom)) : undefined,
                  height: fitCompositeSize.h > 0 ? Math.max(1, Math.round(fitCompositeSize.h * previewZoom)) : undefined,
                }}
              >
                <canvas
                  ref={compositePreviewRef}
                  className="block w-full h-full rounded-sm"
                  style={{ imageRendering: previewZoom >= 2.2 ? 'pixelated' : 'auto' }}
                />

                {hasBorder && (
                  <div
                    className="pointer-events-none absolute inset-0 rounded-sm"
                    style={{
                      boxShadow: `inset 0 0 0 ${Math.max(1, borderThickness)}px #000000`,
                    }}
                  />
                )}

                {/* ====== CRISP 1mm HAIRLINE SUIT HANDLER SHOW BOX (STRICTLY INSIDE PHOTO PREVIEW) ====== */}
                {suitOverlayBox && (
                  <div
                    data-studio-suit-box="true"
                    className="absolute z-20 touch-none"
                    style={{
                      left: `${suitOverlayBox.left}px`,
                      top: `${suitOverlayBox.top}px`,
                      width: `${suitOverlayBox.width}px`,
                      height: `${suitOverlayBox.height}px`,
                      transform: `rotate(${suitOverlayBox.rotation}deg)`,
                      transformOrigin: 'center center',
                    }}
                  >
                    {/* Draggable interior + razor-thin 1mm hairline border (1px outer orange + subtle white inner line) */}
                    <div
                      onPointerDown={(e) => startSuitHandleDrag(e, 'move')}
                      className={`absolute inset-0 ${
                        activeSuitDrag === 'move' ? 'cursor-grabbing' : 'cursor-move'
                      }`}
                      style={{
                        border: '1px solid #F97316',
                        boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.65), 0 0 0 1px rgba(15,23,42,0.45)',
                      }}
                    />

                    {/* Subtle center vertical alignment hairline for easy collar centering */}
                    <div
                      className="pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2"
                      style={{ width: '1px', backgroundColor: 'rgba(249,115,22,0.35)' }}
                    />

                    {/* Collar anchor dot */}
                    {processedSuit && (
                      <div
                        className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border border-[#F97316] bg-white shadow-sm"
                        style={{
                          left: `${suitOverlayBox.collarLeftPct}%`,
                          top: `${suitOverlayBox.collarTopPct}%`,
                        }}
                      />
                    )}

                    {/* Top rotation handle cleanly INSIDE the box border so it never spills outside the photo */}
                    <button
                      type="button"
                      onPointerDown={(e) => startSuitHandleDrag(e, 'rotate')}
                      aria-label="Rotate suit"
                      title="Drag to tilt/rotate suit"
                      className="absolute top-1.5 left-1/2 -translate-x-1/2 w-6 h-6 flex items-center justify-center cursor-grab active:cursor-grabbing"
                      style={{ transform: `translateX(-50%) scale(${suitHandleScale})` }}
                    >
                      <span className="w-3.5 h-3.5 rounded-full bg-white/95 border-[1.5px] border-[#F97316] shadow flex items-center justify-center">
                        <span className="w-1 h-1 rounded-full bg-[#F97316]" />
                      </span>
                    </button>

                    {/* 4 Corner Scale Handles inset neatly inside photo preview bounds */}
                    {(
                      [
                        { mode: 'scale-nw', cls: 'top-0 left-0 cursor-nwse-resize', label: 'Scale top-left' },
                        { mode: 'scale-ne', cls: 'top-0 right-0 cursor-nesw-resize', label: 'Scale top-right' },
                        { mode: 'scale-sw', cls: 'bottom-0 left-0 cursor-nesw-resize', label: 'Scale bottom-left' },
                        { mode: 'scale-se', cls: 'bottom-0 right-0 cursor-nwse-resize', label: 'Scale bottom-right' },
                      ] as Array<{ mode: SuitDragHandleMode; cls: string; label: string }>
                    ).map((h) => (
                      <button
                        key={h.mode}
                        type="button"
                        onPointerDown={(e) => startSuitHandleDrag(e, h.mode)}
                        aria-label={h.label}
                        title="Drag corner to scale suit"
                        className={`absolute ${h.cls} w-5 h-5 flex items-center justify-center`}
                        style={{ transform: `scale(${suitHandleScale})` }}
                      >
                        <span className="w-2.5 h-2.5 bg-white border-[1.5px] border-[#F97316] rounded-[2px] shadow" />
                      </button>
                    ))}

                    {/* Left & Right Shoulder Width Handles flush inside border */}
                    <button
                      type="button"
                      onPointerDown={(e) => startSuitHandleDrag(e, 'width-w')}
                      aria-label="Adjust suit width left"
                      title="Drag to adjust shoulder width"
                      className="absolute top-1/2 left-0 w-5 h-7 flex items-center justify-center cursor-ew-resize"
                      style={{ transform: `translateY(-50%) scale(${suitHandleScale})` }}
                    >
                      <span className="w-1.5 h-5 bg-white border border-[#F97316] rounded-full shadow" />
                    </button>
                    <button
                      type="button"
                      onPointerDown={(e) => startSuitHandleDrag(e, 'width-e')}
                      aria-label="Adjust suit width right"
                      title="Drag to adjust shoulder width"
                      className="absolute top-1/2 right-0 w-5 h-7 flex items-center justify-center cursor-ew-resize"
                      style={{ transform: `translateY(-50%) scale(${suitHandleScale})` }}
                    >
                      <span className="w-1.5 h-5 bg-white border border-[#F97316] rounded-full shadow" />
                    </button>

                    {/* Bottom Torso Height Handle flush inside border */}
                    <button
                      type="button"
                      onPointerDown={(e) => startSuitHandleDrag(e, 'height-s')}
                      aria-label="Adjust suit height"
                      title="Drag to adjust suit height"
                      className="absolute bottom-0 left-1/2 w-7 h-5 flex items-center justify-center cursor-ns-resize"
                      style={{ transform: `translateX(-50%) scale(${suitHandleScale})` }}
                    >
                      <span className="w-5 h-1.5 bg-white border border-[#F97316] rounded-full shadow" />
                    </button>
                  </div>
                )}

                {isLoadingSuit && activeStep === 'suit' && (
                  <div className="absolute inset-0 bg-slate-950/35 flex items-center justify-center rounded-sm">
                    <Loader2 className="w-7 h-7 text-[#F97316] animate-spin" />
                  </div>
                )}
                {isRemovingBg && <AiScannerOverlay />}
              </div>

              {/* Live numeric transform readout while adjusting suit */}
              {activeStep === 'suit' && activeSuitDrag && (
                <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 z-30 px-2.5 py-1 rounded-full bg-slate-950/90 border border-[#F97316]/60 text-[10px] font-mono font-bold text-orange-200 whitespace-nowrap shadow-lg">
                  {activeSuitDrag === 'move'
                    ? `X ${suitTransform.x.toFixed(1)}% · Y ${suitTransform.y.toFixed(1)}%`
                    : activeSuitDrag === 'rotate'
                      ? `Tilt ${suitTransform.rotation.toFixed(1)}°`
                      : `Scale ${Math.round(suitTransform.scale * 100)}% · W ${Math.round(suitTransform.scaleX * 100)}% · H ${Math.round(suitTransform.scaleY * 100)}%`}
                </div>
              )}
            </div>
          )}

          {/* STEP 4 STAGE: Live Print Sheet Preview */}
          {isPassportMode && activeStep === 'print' && !loadError && (
            <div className="m-auto flex flex-col items-center justify-center gap-2 shrink-0">
              {printLayout.isValid ? (
                <div className="shrink-0">
                  <canvas
                    ref={sheetPreviewRef}
                    className="block shadow-[0_24px_64px_rgba(0,0,0,0.65)] rounded bg-white"
                    style={
                      previewZoom <= 1.01
                        ? {
                            maxWidth: 'calc(100vw - 32px)',
                            maxHeight: 'calc(100vh - 200px)',
                            width: 'auto',
                            height: 'auto',
                          }
                        : {
                            width: `${Math.round(Math.max(320, fitCompositeSize.w || 480) * previewZoom)}px`,
                            height: 'auto',
                            maxWidth: 'none',
                            maxHeight: 'none',
                          }
                    }
                  />
                </div>
              ) : (
                <div className="max-w-xs text-center p-4 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs">
                  Paper size is too small for even one photo at this preset size.
                </div>
              )}
              {printLayout.isValid && (
                <div className="text-[11px] font-mono text-slate-300 bg-slate-900/90 border border-slate-700 rounded-full px-3 py-1">
                  {printLayout.isSingle
                    ? `Single Passport Photo · ${dpi} DPI`
                    : `${paperSize.name} · ${printLayout.photoCount} Photos (${printLayout.cols}×${printLayout.rows}) · ${dpi} DPI`}
                </div>
              )}
            </div>
          )}

          {/* Touchup overlays */}
          {activeStep === 'touchup' && showCompare && (
            <div className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-[10000] px-3 py-1 rounded-full bg-amber-500 text-slate-950 text-[11px] font-bold shadow-lg">
              Viewing Original (Before)
            </div>
          )}
          {activeStep === 'touchup' && !showCompare && activeTool === 'clone' && (isPickingClone || !cloneSource) && (
            <div className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-[10000] px-3 py-1 rounded-full bg-emerald-500 text-slate-950 text-[11px] font-bold shadow-lg">
              Tap a clean area on the photo to set Clone source
            </div>
          )}

          </div>
          {cloneScreenPos && !showCompare && (
            <div
              className="pointer-events-none fixed z-[10000] -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-emerald-400 shadow-[0_0_0_1px_rgba(0,0,0,0.65)]"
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

          {showBrushRing && cursorInfo && (
            <div
              className={`pointer-events-none fixed z-[10001] -translate-x-1/2 -translate-y-1/2 rounded-full border shadow-[0_0_0_1px_rgba(15,23,42,0.85)] ${
                activeStep === 'suit' && suitToolMode === 'restore'
                  ? 'border-emerald-300'
                  : activeStep === 'suit' && suitToolMode === 'erase'
                    ? 'border-[#F97316]'
                    : 'border-white'
              }`}
              style={{
                left: cursorInfo.x,
                top: cursorInfo.y,
                width: cursorDiameterPx,
                height: cursorDiameterPx,
              }}
            >
              {activeStep === 'touchup' && activeToolMeta.usesSoftness && brushSoftness > 10 && (
                <div
                  className="absolute inset-0 m-auto rounded-full border border-dashed border-orange-300/75"
                  style={{
                    width: `${Math.max(10, 100 - brushSoftness)}%`,
                    height: `${Math.max(10, 100 - brushSoftness)}%`,
                  }}
                />
              )}
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-1 h-1 rounded-full bg-orange-400 shadow-[0_0_0_1px_rgba(0,0,0,0.7)]" />
              {cursorInfo.isTouch && (
                <div className="absolute -top-6 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-slate-950/90 border border-white/25 text-[9px] font-mono text-white whitespace-nowrap">
                  {activeStep === 'suit' ? `${suitBrushSize}px` : `${brushSize}px`}
                </div>
              )}
            </div>
          )}
        </main>

        {/* ==================== MOBILE BOTTOM CONTROLS ==================== */}
        <div className="lg:hidden shrink-0 bg-slate-900 border-t border-slate-800 max-h-[42vh] overflow-y-auto">
          {activeStep === 'touchup' && (
            <>
              {showMobileOptions && (
                <div className="px-3 py-2 border-b border-slate-800 space-y-2 bg-slate-950/60">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-white">{activeToolMeta.label}</span>
                    <div className="flex items-center gap-1">
                      {BG_SWATCHES.map((sw) => (
                        <button
                          key={sw.id}
                          type="button"
                          onClick={() => setTouchupBackdrop(sw.id)}
                          className={`w-5 h-5 rounded border cursor-pointer ${
                            touchupBackdrop === sw.id ? 'border-[#F97316] ring-1 ring-[#F97316]' : 'border-slate-600'
                          }`}
                          style={sw.color === 'checker' ? CHECKER_STYLE : { backgroundColor: sw.color }}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    {activeTool !== 'pan' && activeTool !== 'magic-erase' && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px] text-slate-300">
                          <span>Size</span>
                          <span className="font-mono text-orange-300">{brushSize}px</span>
                        </div>
                        <input type="range" min={2} max={200} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} className="w-full accent-[#F97316]" />
                      </div>
                    )}
                    {activeToolMeta.usesStrength && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px] text-slate-300">
                          <span>Strength</span>
                          <span className="font-mono">{brushStrength}%</span>
                        </div>
                        <input type="range" min={10} max={100} value={brushStrength} onChange={(e) => setBrushStrength(Number(e.target.value))} className="w-full accent-[#F97316]" />
                      </div>
                    )}
                    {activeToolMeta.usesSoftness && (
                      <div className="col-span-2">
                        <div className="flex justify-between text-[10px] text-slate-300">
                          <span>Softness</span>
                          <span className="font-mono">{brushSoftness}%</span>
                        </div>
                        <input type="range" min={0} max={100} value={brushSoftness} onChange={(e) => setBrushSoftness(Number(e.target.value))} className="w-full accent-[#F97316]" />
                      </div>
                    )}
                    {activeToolMeta.usesTolerance && (
                      <div className="col-span-2">
                        <div className="flex justify-between text-[10px] text-slate-300">
                          <span>Tolerance</span>
                          <span className="font-mono">{magicTolerance}</span>
                        </div>
                        <input type="range" min={2} max={80} value={magicTolerance} onChange={(e) => setMagicTolerance(Number(e.target.value))} className="w-full accent-[#F97316]" />
                      </div>
                    )}
                  </div>

                  {activeTool !== 'pan' && activeTool !== 'magic-erase' && (
                    <div className="flex items-center gap-1">
                      {MICRO_BRUSH_PRESETS.map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setBrushSize(sz)}
                          className={`flex-1 py-0.5 rounded text-[9px] font-mono font-bold border ${
                            brushSize === sz
                              ? 'bg-[#F97316] text-white border-[#F97316]'
                              : 'bg-slate-800 text-slate-300 border-slate-700'
                          }`}
                        >
                          {sz}px
                        </button>
                      ))}
                    </div>
                  )}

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
                        <input type="checkbox" checked={cloneHeal} onChange={(e) => setCloneHeal(e.target.checked)} className="accent-[#F97316]" />
                        Heal
                      </label>
                    </div>
                  )}
                </div>
              )}
              <div className="flex items-center gap-1.5 px-2 py-2 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setShowMobileOptions((v) => !v)}
                  className={`shrink-0 flex flex-col items-center gap-0.5 px-2.5 py-1.5 rounded-lg text-[10px] font-bold border cursor-pointer ${
                    showMobileOptions ? 'bg-slate-700 border-slate-500 text-white' : 'bg-slate-800 border-slate-700 text-slate-200'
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
                      className={`shrink-0 flex flex-col items-center gap-0.5 px-2.5 py-1.5 rounded-lg text-[10px] font-semibold border cursor-pointer ${
                        active ? 'bg-[#F97316]/20 border-[#F97316] text-orange-300' : 'bg-slate-800/70 border-slate-800 text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{tool.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {isPassportMode && activeStep === 'suit' && (
            <div data-studio-suit-keep-open="true" className="p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-lg p-0.5">
                  {(['all', 'men', 'women'] as SuitCategory[]).map((cat) => (
                    <button key={cat} type="button" onClick={() => onChangeSuitCategory?.(cat)} className={`px-2 py-1 rounded text-[10px] font-bold capitalize cursor-pointer ${suitCategory === cat ? 'bg-[#F97316] text-white' : 'text-slate-400'}`}>
                      {cat}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  {selectedSuitId && (
                    <>
                      <button type="button" onClick={() => setShowSuitBox((v) => !v)} className={`px-2 py-1 rounded text-[10px] font-bold border cursor-pointer ${showSuitBox ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300' : 'bg-slate-800 border-slate-700 text-slate-300'}`}>
                        {showSuitBox ? 'Box On' : 'Box Off'}
                      </button>
                      <button type="button" onClick={() => onAutoFitSuit?.()} className="px-2 py-1 rounded bg-[#F97316] text-white text-[10px] font-bold cursor-pointer">
                        Auto Fit
                      </button>
                    </>
                  )}
                  <button type="button" onClick={() => customSuitInputRef.current?.click()} className="px-2 py-1 rounded bg-slate-800 border border-slate-700 text-slate-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer">
                    <Upload className="w-3 h-3" />
                    Upload
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button type="button" onClick={() => onSelectSuit?.(null)} className={`shrink-0 w-14 h-16 rounded-lg border flex flex-col items-center justify-center text-[9px] font-semibold cursor-pointer ${!selectedSuitId ? 'bg-[#F97316]/20 border-[#F97316] text-orange-300' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>
                  <Trash2 className="w-3.5 h-3.5 mb-0.5" />
                  None
                </button>
                {filteredSuits.map((item) => (
                  <button key={item.id} type="button" onClick={() => onSelectSuit?.(item.id)} className={`shrink-0 w-14 h-16 p-1 rounded-lg border flex flex-col items-center justify-between text-[8px] cursor-pointer ${selectedSuitId === item.id ? 'bg-[#F97316]/20 border-[#F97316] text-orange-200' : 'bg-slate-800 border-slate-700 text-slate-300'}`}>
                    <div className="w-full h-10 bg-white rounded overflow-hidden flex items-center justify-center">
                      <img src={suitThumbs[item.id] || item.src} alt={item.name} className="w-full h-full object-contain" />
                    </div>
                    <span className="truncate w-full text-center">{item.name.split(' ')[0]}</span>
                  </button>
                ))}
              </div>
              {selectedSuitId && (
                <div className="space-y-1.5 pt-0.5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSuitToolMode('move')}
                      className={`flex-1 py-1 rounded text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer ${
                        suitToolMode === 'move'
                          ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      <Hand className="w-3 h-3" />
                      Move
                    </button>
                    <button
                      type="button"
                      onClick={() => setSuitToolMode('erase')}
                      className={`flex-1 py-1 rounded text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer ${
                        suitToolMode === 'erase'
                          ? 'bg-[#F97316] border-[#F97316] text-white'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      <Eraser className="w-3 h-3" />
                      Suit Erase
                    </button>
                    <button
                      type="button"
                      onClick={() => setSuitToolMode('restore')}
                      className={`flex-1 py-1 rounded text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer ${
                        suitToolMode === 'restore'
                          ? 'bg-emerald-600 border-emerald-400 text-white'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      <Paintbrush className="w-3 h-3" />
                      Restore
                    </button>
                  </div>

                  {suitToolMode !== 'move' ? (
                    <div className="grid grid-cols-2 gap-2 items-center bg-slate-950/70 border border-slate-800 rounded-lg px-2 py-1.5">
                      <div>
                        <div className="flex justify-between text-[9px] text-slate-300">
                          <span>Brush Size</span>
                          <span className="font-mono text-orange-300">{suitBrushSize}px</span>
                        </div>
                        <input
                          type="range"
                          min={4}
                          max={140}
                          value={suitBrushSize}
                          onChange={(e) => setSuitBrushSize(Number(e.target.value))}
                          className="w-full accent-[#F97316]"
                        />
                      </div>
                      <div className="flex items-center justify-end gap-1.5">
                        <span className="text-[9px] text-emerald-300 leading-tight">Subject preserved</span>
                        {canUndoSuitMask && onResetSuitMask && (
                          <button
                            type="button"
                            onClick={() => {
                              onResetSuitMask();
                              setSuitMaskTick((v) => v + 1);
                            }}
                            className="px-1.5 py-0.5 rounded bg-red-950/70 border border-red-800 text-[9px] font-bold text-red-200 cursor-pointer"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <div className="flex justify-between text-[9px] text-slate-300"><span>Scale</span><span>{Math.round(suitTransform.scale * 100)}%</span></div>
                        <input type="range" min={45} max={185} value={Math.round(suitTransform.scale * 100)} onChange={(e) => onUpdateSuitTransform?.((p) => ({ ...p, scale: Number(e.target.value) / 100 }))} className="w-full accent-[#F97316]" />
                      </div>
                      <div>
                        <div className="flex justify-between text-[9px] text-slate-300"><span>Width</span><span>{Math.round(suitTransform.scaleX * 100)}%</span></div>
                        <input type="range" min={70} max={145} value={Math.round(suitTransform.scaleX * 100)} onChange={(e) => onUpdateSuitTransform?.((p) => ({ ...p, scaleX: Number(e.target.value) / 100 }))} className="w-full accent-[#F97316]" />
                      </div>
                      <div>
                        <div className="flex justify-between text-[9px] text-slate-300"><span>Tilt</span><span>{Math.round(suitTransform.rotation)}°</span></div>
                        <input type="range" min={-25} max={25} value={Math.round(suitTransform.rotation)} onChange={(e) => onUpdateSuitTransform?.((p) => ({ ...p, rotation: Number(e.target.value) }))} className="w-full accent-[#F97316]" />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {isPassportMode && activeStep === 'background' && (
            <div className="p-2.5 space-y-2">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {colors.map((c) => (
                  <button key={c.value} type="button" onClick={() => onSelectBgColor?.(c.value)} className={`shrink-0 w-9 h-9 rounded-lg border-2 cursor-pointer ${bgColor === c.value ? 'border-[#F97316] scale-105' : 'border-slate-700'}`} style={c.value === 'transparent' ? CHECKER_STYLE : { backgroundColor: c.value }} title={c.name} />
                ))}
                <label className="shrink-0 w-9 h-9 rounded-lg border-2 border-slate-700 flex items-center justify-center relative overflow-hidden cursor-pointer" style={{ backgroundColor: customColor }}>
                  <input type="color" value={customColor} onChange={(e) => { onChangeCustomColor?.(e.target.value); onSelectBgColor?.('custom'); }} className="opacity-0 absolute inset-0" />
                  <span className="text-[8px] font-bold bg-slate-950/70 px-1 rounded text-white">Pick</span>
                </label>
                <button type="button" onClick={() => customBgInputRef.current?.click()} className="shrink-0 px-2.5 h-9 rounded-lg bg-slate-800 border border-slate-700 text-[10px] font-bold text-slate-200 flex items-center gap-1 cursor-pointer">
                  <Upload className="w-3 h-3 text-[#F97316]" />
                  BG
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <div className="flex justify-between text-[9px] text-slate-300"><span>Light</span><span>{brightness}%</span></div>
                  <input type="range" min={50} max={150} value={brightness} onChange={(e) => onChangeBrightness?.(Number(e.target.value))} className="w-full accent-[#F97316]" />
                </div>
                <div>
                  <div className="flex justify-between text-[9px] text-slate-300"><span>Contrast</span><span>{contrast}%</span></div>
                  <input type="range" min={50} max={150} value={contrast} onChange={(e) => onChangeContrast?.(Number(e.target.value))} className="w-full accent-[#F97316]" />
                </div>
                <label className="flex flex-col items-center justify-center text-[9px] text-slate-300">
                  <span>Border</span>
                  <input type="checkbox" checked={hasBorder} onChange={(e) => onToggleBorder?.(e.target.checked)} className="accent-[#F97316] mt-0.5" />
                </label>
              </div>
            </div>
          )}

          {isPassportMode && activeStep === 'print' && (
            <div className="p-2.5 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={paperSize.id}
                  onChange={(e) => {
                    const p = paperSizes.find((item) => item.id === e.target.value);
                    if (p) onSelectPaperSize?.(p);
                  }}
                  className="px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                >
                  {paperSizes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-3 gap-1">
                  {[150, 300, 600].map((d) => (
                    <button key={d} type="button" onClick={() => onChangeDpi?.(d)} className={`rounded text-[10px] font-bold border cursor-pointer ${dpi === d ? 'bg-[#F97316] text-white border-[#F97316]' : 'bg-slate-800 text-slate-300 border-slate-700'}`}>
                      {d}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button type="button" onClick={() => triggerExportWithSync(onPrintSheet)} className="py-2 rounded-lg bg-[#F97316] text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer">
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
                <button type="button" onClick={() => triggerExportWithSync(onDownloadPdf)} className="py-2 rounded-lg bg-indigo-600 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer">
                  <FileText className="w-3.5 h-3.5" />
                  PDF
                </button>
                <button type="button" onClick={() => triggerExportWithSync(() => onDownloadSheet?.('jpg'))} className="py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer">
                  <Download className="w-3.5 h-3.5" />
                  Sheet JPG
                </button>
                <button type="button" onClick={() => triggerExportWithSync(onDownloadSingle)} className="py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer">
                  <ImageDown className="w-3.5 h-3.5" />
                  Single PNG
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
