import React, { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { Download, ImageDown, Layout, Loader2, X, Scissors, Wand2, ArrowRight, ArrowLeft, Sparkles, Printer, Check, ZoomIn, ZoomOut, Maximize2, Undo, Redo, RefreshCw, Upload, FileText, Shirt, RotateCw, RotateCcw, FlipHorizontal2, Move, Eye, EyeOff, ChevronUp, ChevronDown, ChevronLeft, ChevronRight, Eraser, Paintbrush, Droplets, Sun, Grid, Gauge, Square, CircleDot, Smile } from 'lucide-react';
import jsPDF from 'jspdf';
import ReactCrop, { type Crop as CropType, centerCrop, makeAspectCrop, PixelCrop } from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';
import PassportPhotoLanding, { LoveyoutoolsHeader, PassportSocialShareIcons, isSupportedPassportImageFile } from '../components/PassportPhotoLanding';
import AiScannerOverlay from '../components/AiScannerOverlay';
import TouchupStudioModal from '../components/TouchupStudioModal';
import { removePassportBackground, preloadPassportSegmentation } from '../lib/passportBgRemoval';
import { consumeHandoffFiles } from '../lib/fileHandoff';
import { detectAutoAlignAndCrop, renderAlignedCanvas } from '../lib/autoAlignCrop';
import { drawSteppedHighQuality, applyAcneHealAt, applyFaceCleanAt, applySkinGlowAt, applyFrequencySkinSmoothAt } from '../lib/touchupCanvas';
import {
  SUIT_CATALOG,
  DEFAULT_SUIT_TRANSFORM,
  loadProcessedSuit,
  detectAutoSuitPlacement,
  analyzeSubjectSuitLandmarks,
  compositeSubjectWithSuit,
  renderSuitLayerToCanvas,
  getSuitFrameBox,
  type SuitCategory,
  type SuitTransform,
  type ProcessedSuit,
  type SubjectSuitLandmarks,
} from '../lib/suitOverlay';

// --- Configuration ---
const PRESETS = [
  { id: 'free', name: 'Free Crop', landingLabel: 'Free Crop — Custom Aspect Ratio', width: 0, height: 0 },
  { id: 'india', name: 'India (35x45 mm)', landingLabel: 'India — Passport / Visa (35×45 mm)', width: 35, height: 45 },
  { id: 'usa', name: 'USA (2x2 inch)', landingLabel: 'USA — Passport / Visa (2×2 inch)', width: 51, height: 51 },
  { id: 'uk', name: 'UK (35x45 mm)', landingLabel: 'UK — Passport (35×45 mm)', width: 35, height: 45 },
  { id: 'europe', name: 'Europe (35x45 mm)', landingLabel: 'Europe / Schengen — Visa (35×45 mm)', width: 35, height: 45 },
  { id: 'singapore', name: 'Singapore (35x45 mm)', landingLabel: 'Singapore — Passport / ID (35×45 mm)', width: 35, height: 45 },
  { id: 'australia', name: 'Australia (35x45 mm)', landingLabel: 'Australia — Passport (35×45 mm)', width: 35, height: 45 },
];

const PAPER_SIZES = [
  { id: 'single', name: 'Single Photo', width: 0, height: 0 },
  { id: 'a4', name: 'A4 (210 x 297 mm)', width: 210, height: 297 },
  { id: 'a5', name: 'A5 / Half A4 (210 x 148 mm)', width: 210, height: 148 },
  { id: '4x6', name: '4 x 6 inch', width: 101.6, height: 152.4 },
  { id: '5x7', name: '5 x 7 inch', width: 127, height: 177.8 },
  { id: 'custom', name: 'Custom Size', width: 210, height: 297 },
  { id: 'custom-grid', name: 'Custom Grid (A4)', width: 210, height: 297 },
];

const COLORS = [
  { name: 'Transparent', value: 'transparent' },
  { name: 'Pure White', value: '#ffffff' },
  { name: 'Blue', value: '#0000ff' },
  { name: 'Navy Blue', value: '#1e3a8a' },
  { name: 'Light Blue', value: '#E6F0FF' },
  { name: 'Light Grey', value: '#eeeeee' },
  { name: 'Red', value: '#dc2626' }
];

type Step = 'crop' | 'edit' | 'print';

export default function PassportPhotoMaker() {
  const [editorState, setEditorState] = useState<'BEFORE' | 'DURING' | 'AFTER'>('BEFORE');
  const [activeFileName, setActiveFileName] = useState<string>('portrait.jpg');
  const headerFileInputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>('crop');
  const [activeEditTool, setActiveEditTool] = useState<'background' | 'touchup' | 'clothes' | null>(null);
  
  // Preload lightweight AI assets quietly after mount without blocking initial interaction
  useEffect(() => {
    const timer = setTimeout(() => {
      preloadPassportSegmentation().catch(console.error);
    }, 250);
    return () => clearTimeout(timer);
  }, []);
  
  // Image States
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [isPreparingImage, setIsPreparingImage] = useState(false);
  const [imageLoadError, setImageLoadError] = useState<string | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const uploadSessionRef = useRef(0);
  const [croppedImageSrc, setCroppedImageSrc] = useState<string | null>(null);
  const [bgRemovedImageSrc, setBgRemovedImageSrc] = useState<string | null>(null);
  const [finalImageSrc, setFinalImageSrc] = useState<string | null>(null);
  const [isProcessingFilters, setIsProcessingFilters] = useState(false);
  const [printImageElement, setPrintImageElement] = useState<HTMLImageElement | null>(null);
  const [directPrintTileSrc, setDirectPrintTileSrc] = useState<string | null>(null);
  const directPrintTileKeyRef = useRef<string>('');
  const directPrintTileImgRef = useRef<HTMLImageElement | null>(null);
  const lastDirectPrintBlobUrlRef = useRef<string | null>(null);
  
  // Crop & Auto Align States
  const [crop, setCrop] = useState<CropType>();
  const [completedCrop, setCompletedCrop] = useState<PixelCrop>();
  const [completedPercentCrop, setCompletedPercentCrop] = useState<CropType>();
  const [cropNaturalDims, setCropNaturalDims] = useState<{ width: number; height: number } | null>(null);
  const [imgDimensions, setImgDimensions] = useState<{ width: number; height: number } | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const rawCropImageRef = useRef<HTMLImageElement | null>(null);
  const rawCropUrlRef = useRef<string | null>(null);
  const alignedBlobUrlRef = useRef<string | null>(null);
  const pendingAlignedCropRef = useRef<CropType | null>(null);
  const hasAutoAlignedUploadRef = useRef(false);
  const [alignAngle, setAlignAngle] = useState(0);
  const [isAutoAligning, setIsAutoAligning] = useState(false);
  const [zoom, setZoom] = useState(1); // Default 100% Fit to viewport on mobile & desktop
  
  // Settings States
  const [selectedPreset, setSelectedPreset] = useState(PRESETS[1]); // Default 35x45
  const [bgColor, setBgColor] = useState('transparent');
  const [customColor, setCustomColor] = useState('#ffffff');
  const [customBgImage, setCustomBgImage] = useState<string | null>(null);
  const customBgImgRef = useRef<HTMLImageElement | null>(null);
  const bgUploadInputRef = useRef<HTMLInputElement>(null);
  const [dpi, setDpi] = useState(300);
  
  // Adjustments & Shoulder Extensions
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const sharpness = 0;
  const smoothness = 0;
  const edgeSoftness = 0;
  const beautyFace = 0;
  const isUltraHD = false;
  
  // Frame Border Controls (Crisp Solid Black #000000, default 3px)
  const [borderThickness, setBorderThickness] = useState(3);

  // Formal Suit / Outfit Overlay States
  const [suitCategory, setSuitCategory] = useState<SuitCategory>('all');
  const [selectedSuitId, setSelectedSuitId] = useState<string | null>(null);
  const [customSuitSrc, setCustomSuitSrc] = useState<string | null>(null);
  const suitUploadInputRef = useRef<HTMLInputElement>(null);
  const [processedSuit, setProcessedSuit] = useState<ProcessedSuit | null>(null);
  const [isLoadingSuit, setIsLoadingSuit] = useState(false);
  const [suitThumbs, setSuitThumbs] = useState<Record<string, string>>({});
  const [suitTransform, setSuitTransform] = useState<SuitTransform>(DEFAULT_SUIT_TRANSFORM);
  const [showSuitHandles, setShowSuitHandles] = useState(true);
  const [isDraggingSuit, setIsDraggingSuit] = useState(false);
  const hasAutoFittedSuitRef = useRef(false);
  const suitLandmarksRef = useRef<SubjectSuitLandmarks | null>(null);
  const suitLandmarksPromiseRef = useRef<Promise<SubjectSuitLandmarks | null> | null>(null);

  // Fast Two-Stage Composite Refs (instant 60fps suit adjustment + background switch)
  const refinedSubjectCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const compositeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const editLiveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const editFrameRef = useRef<HTMLDivElement | null>(null);
  const lastFinalBlobUrlRef = useRef<string | null>(null);
  const [subjectVersion, setSubjectVersion] = useState(0);

  type SuitDragMode =
    | 'move'
    | 'scale-nw'
    | 'scale-ne'
    | 'scale-sw'
    | 'scale-se'
    | 'width-w'
    | 'width-e'
    | 'height-s'
    | 'rotate';

  const suitDragRef = useRef<{
    mode: SuitDragMode;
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
  
  // Debounced Adjustments for Performance
  const [appliedAdjustments, setAppliedAdjustments] = useState({
    brightness: 100,
    contrast: 100,
    saturation: 100,
    sharpness: 0,
    smoothness: 0,
    edgeSoftness: 0,
    beautyFace: 0,
    isUltraHD: false,
    borderThickness: 3,
  });

  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedAdjustments({
        brightness,
        contrast,
        saturation,
        sharpness,
        smoothness,
        edgeSoftness,
        beautyFace,
        isUltraHD,
        borderThickness,
      });
    }, 150); // 150ms debounce
    return () => clearTimeout(timer);
  }, [brightness, contrast, saturation, sharpness, smoothness, edgeSoftness, beautyFace, isUltraHD, borderThickness]);
  
  // History for Undo/Redo (Photo Cutout & Suit Touchup Mask)
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const historyRef = useRef<string[]>([]);
  const historyIndexRef = useRef<number>(-1);
  historyRef.current = history;
  historyIndexRef.current = historyIndex;
  const [touchupTarget, setTouchupTarget] = useState<'photo' | 'suit'>('photo');
  const [showSuitInTouchup, setShowSuitInTouchup] = useState(true);
  const [suitMaskHistory, setSuitMaskHistory] = useState<string[]>(['']);
  const [suitMaskHistoryIndex, setSuitMaskHistoryIndex] = useState(0);
  const [suitMaskVersion, setSuitMaskVersion] = useState(0);
  const suitEraseMaskRef = useRef<HTMLCanvasElement | null>(null);
  const touchupSuitBackRef = useRef<HTMLCanvasElement | null>(null);
  const touchupSuitFrontRef = useRef<HTMLCanvasElement | null>(null);

  const addToHistory = (src: string) => {
    const newHistory = historyRef.current.slice(0, historyIndexRef.current + 1);
    newHistory.push(src);
    if (newHistory.length > 20) newHistory.shift(); // Limit history size
    historyRef.current = newHistory;
    historyIndexRef.current = newHistory.length - 1;
    setHistory(newHistory);
    setHistoryIndex(newHistory.length - 1);
  };

  const addToSuitMaskHistory = (dataUrl: string) => {
    const next = suitMaskHistory.slice(0, suitMaskHistoryIndex + 1);
    next.push(dataUrl);
    if (next.length > 21) next.shift();
    setSuitMaskHistory(next);
    setSuitMaskHistoryIndex(next.length - 1);
  };

  const clearSuitEraseMask = () => {
    if (suitEraseMaskRef.current) {
      const mCtx = suitEraseMaskRef.current.getContext('2d');
      mCtx?.clearRect(0, 0, suitEraseMaskRef.current.width, suitEraseMaskRef.current.height);
      suitEraseMaskRef.current = null;
    }
    setSuitMaskHistory(['']);
    setSuitMaskHistoryIndex(0);
    setSuitMaskVersion((v) => v + 1);
  };

  const restoreSuitMaskFromDataUrl = (dataUrl: string) => {
    if (!dataUrl) {
      if (suitEraseMaskRef.current) {
        const mCtx = suitEraseMaskRef.current.getContext('2d');
        mCtx?.clearRect(0, 0, suitEraseMaskRef.current.width, suitEraseMaskRef.current.height);
      }
      setSuitMaskVersion((v) => v + 1);
      syncTouchupSuitOverlays();
      return;
    }

    const img = new Image();
    img.onload = () => {
      const targetW = workCanvasRef.current?.width || canvasDims?.width || img.naturalWidth || img.width;
      const targetH = workCanvasRef.current?.height || canvasDims?.height || img.naturalHeight || img.height;
      if (!suitEraseMaskRef.current) {
        suitEraseMaskRef.current = document.createElement('canvas');
      }
      suitEraseMaskRef.current.width = targetW;
      suitEraseMaskRef.current.height = targetH;
      const mCtx = suitEraseMaskRef.current.getContext('2d');
      if (mCtx) {
        mCtx.clearRect(0, 0, targetW, targetH);
        mCtx.drawImage(img, 0, 0, targetW, targetH);
      }
      setSuitMaskVersion((v) => v + 1);
      syncTouchupSuitOverlays();
    };
    img.src = dataUrl;
  };

  const updateCanvasFromSrc = (src: string | null) => {
    const workCanvas = workCanvasRef.current;
    if (!workCanvas || !croppedImageSrc) return;
    const ctx = workCanvas.getContext('2d');
    if (!ctx) return;
    const img = new Image();
    img.onload = () => {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, workCanvas.width, workCanvas.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, workCanvas.width, workCanvas.height);
      ctx.restore();
      syncDisplayCanvas(workCanvas.width, workCanvas.height);
    };
    img.src = src || croppedImageSrc;
  };

  const undo = () => {
    if (isManualMode && touchupTarget === 'suit' && processedSuit) {
      if (suitMaskHistoryIndex > 0) {
        const prevIndex = suitMaskHistoryIndex - 1;
        setSuitMaskHistoryIndex(prevIndex);
        restoreSuitMaskFromDataUrl(suitMaskHistory[prevIndex] || '');
      }
      return;
    }
    if (historyIndex > 0) {
      const prevIndex = historyIndex - 1;
      setHistoryIndex(prevIndex);
      const prevSrc = history[prevIndex];
      isDrawingUpdateRef.current = false;
      // If we're back to the first item, it's the original cropped image
      setBgRemovedImageSrc(prevIndex === 0 ? null : prevSrc);
      updateCanvasFromSrc(prevSrc);
      // Clear final image to force re-render of adjustments
      setFinalImageSrc(null);
    }
  };

  const redo = () => {
    if (isManualMode && touchupTarget === 'suit' && processedSuit) {
      if (suitMaskHistoryIndex < suitMaskHistory.length - 1) {
        const nextIndex = suitMaskHistoryIndex + 1;
        setSuitMaskHistoryIndex(nextIndex);
        restoreSuitMaskFromDataUrl(suitMaskHistory[nextIndex] || '');
      }
      return;
    }
    if (historyIndex < history.length - 1) {
      const nextIndex = historyIndex + 1;
      setHistoryIndex(nextIndex);
      const nextSrc = history[nextIndex];
      isDrawingUpdateRef.current = false;
      setBgRemovedImageSrc(nextSrc);
      updateCanvasFromSrc(nextSrc);
      // Clear final image to force re-render of adjustments
      setFinalImageSrc(null);
    }
  };
  
  // Print States
  const [paperSize, setPaperSize] = useState(PAPER_SIZES[1]); // Default A4
  const [customPaper, setCustomPaper] = useState({ width: 210, height: 297 });
  const [customGrid, setCustomGrid] = useState({ rows: 2, cols: 6 });
  const [hasBorder, setHasBorder] = useState(true);
  const hasCutLines = true;
  const printOrientation = 'vertical';
  const [printError, setPrintError] = useState<string | null>(null);
  const [printNotice, setPrintNotice] = useState<string | null>(null);
  const printPreviewAreaRef = useRef<HTMLDivElement | null>(null);
  const [previewViewport, setPreviewViewport] = useState<{ width: number; height: number }>({ width: 760, height: 560 });
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const pendingZoomScrollRef = useRef<{
    prevZoom: number;
    nextZoom: number;
    offsetX: number;
    offsetY: number;
    prevScrollLeft: number;
    prevScrollTop: number;
    prevScrollW: number;
    prevScrollH: number;
  } | null>(null);
  const pinchStateRef = useRef<{
    active: boolean;
    startDist: number;
    startZoom: number;
    lastMidX: number;
    lastMidY: number;
    cooldownUntil: number;
  }>({
    active: false,
    startDist: 0,
    startZoom: 1,
    lastMidX: 0,
    lastMidY: 0,
    cooldownUntil: 0,
  });

  const applyZoom = (targetZoom: number, focalClientX?: number, focalClientY?: number) => {
    const nextZoom = Math.max(0.2, Math.min(5, Math.round(targetZoom * 100) / 100));
    const prevZoom = zoomRef.current;
    if (Math.abs(nextZoom - prevZoom) < 0.005) return;

    const el = printPreviewAreaRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const offsetX = focalClientX !== undefined ? focalClientX - rect.left : rect.width / 2;
      const offsetY = focalClientY !== undefined ? focalClientY - rect.top : rect.height / 2;
      pendingZoomScrollRef.current = {
        prevZoom,
        nextZoom,
        offsetX,
        offsetY,
        prevScrollLeft: el.scrollLeft,
        prevScrollTop: el.scrollTop,
        prevScrollW: el.scrollWidth,
        prevScrollH: el.scrollHeight,
      };
    }
    zoomRef.current = nextZoom;
    setZoom(nextZoom);
  };

  const centerPreviewOnCrop = useCallback((cropPct: CropType) => {
    const xRatio = Math.max(0.05, Math.min(0.95, (cropPct.x + cropPct.width * 0.5) / 100));
    const yRatio = Math.max(0.05, Math.min(0.95, (cropPct.y + cropPct.height * 0.5) / 100));
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const el = printPreviewAreaRef.current;
        if (!el) return;
        const targetX = el.scrollWidth * xRatio - el.clientWidth / 2;
        const targetY = el.scrollHeight * yRatio - el.clientHeight / 2;
        el.scrollLeft = Math.max(0, Math.min(Math.max(0, el.scrollWidth - el.clientWidth), targetX));
        el.scrollTop = Math.max(0, Math.min(Math.max(0, el.scrollHeight - el.clientHeight), targetY));
      });
    });
  }, []);

  useLayoutEffect(() => {
    const el = printPreviewAreaRef.current;
    const p = pendingZoomScrollRef.current;
    if (!p) return;
    pendingZoomScrollRef.current = null;
    if (!el) return;
    const ratio = p.nextZoom / Math.max(0.01, p.prevZoom);
    const prevCenterX = p.prevScrollW / 2;
    const prevCenterY = p.prevScrollH / 2;
    const nextCenterX = el.scrollWidth / 2;
    const nextCenterY = el.scrollHeight / 2;
    const relFromCenterX = p.prevScrollLeft + p.offsetX - prevCenterX;
    const relFromCenterY = p.prevScrollTop + p.offsetY - prevCenterY;
    el.scrollLeft = Math.max(0, nextCenterX + relFromCenterX * ratio - p.offsetX);
    el.scrollTop = Math.max(0, nextCenterY + relFromCenterY * ratio - p.offsetY);
  }, [zoom]);

  useEffect(() => {
    const el = printPreviewAreaRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setPreviewViewport({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [editorState, step, imageSrc]);

  // Smartphone 2-finger pinch-to-zoom & pan + Desktop Ctrl/Trackpad wheel zoom + Space/Middle-drag pan + +/- shortcuts
  useEffect(() => {
    const el = printPreviewAreaRef.current;
    if (!el) return;

    let spaceDown = false;
    let panDrag: { startX: number; startY: number; scrollLeft: number; scrollTop: number } | null = null;

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        e.preventDefault();
        const factor = Math.exp(-e.deltaY * 0.0045);
        applyZoom(zoomRef.current * factor, e.clientX, e.clientY);
      }
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        if (e.cancelable) e.preventDefault();
        // Cancel any active single-finger crop drag or pointer gesture before pinching
        if (e.target && typeof PointerEvent !== 'undefined') {
          try {
            e.target.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, cancelable: true }));
          } catch {
            // ignore
          }
        }
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(12, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        const midX = (t0.clientX + t1.clientX) / 2;
        const midY = (t0.clientY + t1.clientY) / 2;
        pinchStateRef.current = {
          active: true,
          startDist: dist,
          startZoom: zoomRef.current,
          lastMidX: midX,
          lastMidY: midY,
          cooldownUntil: Date.now() + 200,
        };
        // Cancel any active single-finger brush stroke immediately when pinching
        setIsDrawing(false);
        lastPosRef.current = null;
        lastPixelStampPosRef.current = null;
        didTouchupModifyRef.current = false;
        setTouchupCursor(null);
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length >= 2 && pinchStateRef.current.active) {
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(12, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        const midX = (t0.clientX + t1.clientX) / 2;
        const midY = (t0.clientY + t1.clientY) / 2;

        const targetZoom = pinchStateRef.current.startZoom * (dist / pinchStateRef.current.startDist);
        if (Math.abs(targetZoom - zoomRef.current) >= 0.008) {
          applyZoom(targetZoom, midX, midY);
        } else {
          el.scrollLeft -= midX - pinchStateRef.current.lastMidX;
          el.scrollTop -= midY - pinchStateRef.current.lastMidY;
        }
        pinchStateRef.current.lastMidX = midX;
        pinchStateRef.current.lastMidY = midY;
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (pinchStateRef.current.active && e.touches.length < 2) {
        pinchStateRef.current.active = false;
        pinchStateRef.current.cooldownUntil = Date.now() + 140;
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (e.button === 1 || (e.button === 0 && spaceDown)) {
        e.preventDefault();
        panDrag = {
          startX: e.clientX,
          startY: e.clientY,
          scrollLeft: el.scrollLeft,
          scrollTop: el.scrollTop,
        };
      }
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (!panDrag) return;
      e.preventDefault();
      el.scrollLeft = panDrag.scrollLeft - (e.clientX - panDrag.startX);
      el.scrollTop = panDrag.scrollTop - (e.clientY - panDrag.startY);
    };

    const handleMouseUp = () => {
      panDrag = null;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        spaceDown = true;
      } else if ((e.key === '=' || e.key === '+') && !e.shiftKey) {
        e.preventDefault();
        const cur = zoomRef.current;
        applyZoom(cur + (cur >= 1.5 ? 0.25 : 0.15));
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        const cur = zoomRef.current;
        applyZoom(cur - (cur > 1.5 ? 0.25 : 0.15));
      } else if (e.key === '0' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        applyZoom(1);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceDown = false;
        panDrag = null;
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    el.addEventListener('touchstart', handleTouchStart, { passive: false, capture: true });
    el.addEventListener('touchmove', handleTouchMove, { passive: false, capture: true });
    el.addEventListener('touchend', handleTouchEnd, { passive: true, capture: true });
    el.addEventListener('touchcancel', handleTouchEnd, { passive: true, capture: true });
    el.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    return () => {
      el.removeEventListener('wheel', handleWheel);
      el.removeEventListener('touchstart', handleTouchStart, true);
      el.removeEventListener('touchmove', handleTouchMove, true);
      el.removeEventListener('touchend', handleTouchEnd, true);
      el.removeEventListener('touchcancel', handleTouchEnd, true);
      el.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [editorState, step, imageSrc]);

  useEffect(() => {
    return () => {
      document.getElementById('passport-direct-print-sheet')?.remove();
      document.getElementById('passport-direct-print-style')?.remove();
    };
  }, []);
  
  // Processing State
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingError, setProcessingError] = useState<string | null>(null);
  const [statusText, setStatusText] = useState('');

  // Manual Touchup State
  type TouchupToolId = 'erase' | 'restore' | 'magic-erase' | 'smooth' | 'dehalo' | 'retouch' | 'acne-remove' | 'face-clean' | 'skin-glow';
  const [isManualMode, setIsManualMode] = useState(false);
  const [touchupTool, setTouchupTool] = useState<TouchupToolId>('erase');
  const [brushMode, setBrushMode] = useState<'erase' | 'restore'>('erase');
  const [brushSize, setBrushSize] = useState(25);
  const [brushSoftness, setBrushSoftness] = useState(35);
  const [brushOpacity, setBrushOpacity] = useState(100);
  const [magicTolerance, setMagicTolerance] = useState(28);
  const [showTouchupChecker, setShowTouchupChecker] = useState(false);
  const [isDrawing, setIsDrawing] = useState(false);
  const touchupCanvasRef = useRef<HTMLCanvasElement>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const origImgRef = useRef<HTMLImageElement | null>(null);
  const origDisplayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const originalPatternRef = useRef<CanvasPattern | null>(null);
  const displayRestorePatternRef = useRef<CanvasPattern | null>(null);
  const lastPosRef = useRef<{x: number, y: number} | null>(null);
  const lastPixelStampPosRef = useRef<{x: number, y: number} | null>(null);
  const didTouchupModifyRef = useRef(false);
  const softStampCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingUpdateRef = useRef(false);
  const [canvasDims, setCanvasDims] = useState<{ width: number; height: number } | null>(null);
  const [isPreviewLightingOpen, setIsPreviewLightingOpen] = useState(false);
  const [lightingPopoverTarget, setLightingPopoverTarget] = useState<'photo' | 'suit'>('photo');
  const [isPreviewDpiOpen, setIsPreviewDpiOpen] = useState(false);
  const [isPreviewBorderOpen, setIsPreviewBorderOpen] = useState(false);
  const [isPreviewTouchupOpen, setIsPreviewTouchupOpen] = useState(false);
  const [isFullTouchupOpen, setIsFullTouchupOpen] = useState(false);
  const isFullTouchupOpenRef = useRef(false);
  isFullTouchupOpenRef.current = isFullTouchupOpen;
  const isManualModeRef = useRef(false);
  isManualModeRef.current = isManualMode;
  const isDrawingRef = useRef(false);
  isDrawingRef.current = isDrawing;
  const [fullTouchupInitialStep, setFullTouchupInitialStep] = useState<'touchup' | 'suit' | 'background' | 'print'>('touchup');
  const [sheetDownloadFormat, setSheetDownloadFormat] = useState<'jpg' | 'png'>('jpg');
  const [isSheetDownloadMenuOpen, setIsSheetDownloadMenuOpen] = useState(false);

  useEffect(() => {
    if (!showSuitHandles || !selectedSuitId || isManualMode || step !== 'edit') return;
    const handleOutsideSuitPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-suit-box]') || target.closest('[data-suit-keep-open]')) return;
      setShowSuitHandles(false);
    };
    document.addEventListener('pointerdown', handleOutsideSuitPointerDown, true);
    return () => document.removeEventListener('pointerdown', handleOutsideSuitPointerDown, true);
  }, [showSuitHandles, selectedSuitId, isManualMode, step]);

  useEffect(() => {
    if (!isPreviewLightingOpen) return;
    if (step !== 'edit') {
      setIsPreviewLightingOpen(false);
      return;
    }
    const handleOutsideLightingPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || target.closest('[data-lighting-popover]')) return;
      setIsPreviewLightingOpen(false);
    };
    document.addEventListener('pointerdown', handleOutsideLightingPointerDown, true);
    return () => document.removeEventListener('pointerdown', handleOutsideLightingPointerDown, true);
  }, [isPreviewLightingOpen, step]);

  useEffect(() => {
    if (!isPreviewDpiOpen) return;
    if (step === 'crop') {
      setIsPreviewDpiOpen(false);
      return;
    }
    const handleOutsideDpiPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || target.closest('[data-dpi-popover]')) return;
      setIsPreviewDpiOpen(false);
    };
    document.addEventListener('pointerdown', handleOutsideDpiPointerDown, true);
    return () => document.removeEventListener('pointerdown', handleOutsideDpiPointerDown, true);
  }, [isPreviewDpiOpen, step]);

  useEffect(() => {
    if (!isPreviewBorderOpen) return;
    if (step === 'crop') {
      setIsPreviewBorderOpen(false);
      return;
    }
    const handleOutsideBorderPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || target.closest('[data-border-popover]')) return;
      setIsPreviewBorderOpen(false);
    };
    document.addEventListener('pointerdown', handleOutsideBorderPointerDown, true);
    return () => document.removeEventListener('pointerdown', handleOutsideBorderPointerDown, true);
  }, [isPreviewBorderOpen, step]);

  useEffect(() => {
    if (!isPreviewTouchupOpen) return;
    if (step !== 'edit') {
      setIsPreviewTouchupOpen(false);
      return;
    }
    const handleOutsideTouchupPopoverPointerDown = (e: PointerEvent) => {
      if (isDrawing) return;
      const target = e.target as HTMLElement | null;
      if (
        !target ||
        target.closest('[data-touchup-popover]') ||
        target.closest('[data-touchup-preview]') ||
        target.closest('[data-touchup-keep-open]')
      ) {
        return;
      }
      setIsPreviewTouchupOpen(false);
    };
    document.addEventListener('pointerdown', handleOutsideTouchupPopoverPointerDown, true);
    return () => document.removeEventListener('pointerdown', handleOutsideTouchupPopoverPointerDown, true);
  }, [isPreviewTouchupOpen, step, isDrawing]);

  useEffect(() => {
    if (!isSheetDownloadMenuOpen) return;
    if (step === 'crop') {
      setIsSheetDownloadMenuOpen(false);
      return;
    }
    const handleOutsideSheetDownloadPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || target.closest('[data-sheet-download-popover]')) return;
      setIsSheetDownloadMenuOpen(false);
    };
    document.addEventListener('pointerdown', handleOutsideSheetDownloadPointerDown, true);
    return () => document.removeEventListener('pointerdown', handleOutsideSheetDownloadPointerDown, true);
  }, [isSheetDownloadMenuOpen, step]);

  useEffect(() => {
    if (!selectedSuitId && lightingPopoverTarget === 'suit') {
      setLightingPopoverTarget('photo');
    }
  }, [selectedSuitId, lightingPopoverTarget]);

  const getFitCropImgDims = useCallback((natW: number, natH: number) => {
    const isNarrow = previewViewport.width < 640 || (typeof window !== 'undefined' && window.innerWidth < 768);
    const padX = isNarrow ? 16 : 28;
    const padY = isNarrow ? 16 : 28;
    const availW = Math.min(isNarrow ? 250 : 340, Math.max(140, (previewViewport.width || 260) - padX));
    const availH = Math.min(isNarrow ? 200 : 270, Math.max(140, (previewViewport.height || 210) - padY));
    const fitScale = Math.min(availW / Math.max(1, natW), availH / Math.max(1, natH));
    return {
      baseW: Math.max(56, Math.round(natW * fitScale)),
      baseH: Math.max(56, Math.round(natH * fitScale)),
      availW,
      availH,
    };
  }, [previewViewport.width, previewViewport.height]);

  const getManualCanvasCssDims = (dims: { width: number; height: number } | null) => {
    const isNarrow = previewViewport.width < 640 || (typeof window !== 'undefined' && window.innerWidth < 768);
    const padX = isNarrow ? 16 : 28;
    const padY = isNarrow ? 16 : 28;
    const availW = Math.min(isNarrow ? 240 : 340, Math.max(140, (previewViewport.width || (isNarrow ? 260 : 380)) - padX));
    const availH = Math.min(isNarrow ? 200 : 270, Math.max(140, (previewViewport.height || (isNarrow ? 200 : 280)) - padY));
    const presetRatio = selectedPreset.id !== 'free'
      ? selectedPreset.width / selectedPreset.height
      : (dims ? dims.width / dims.height : (completedCrop && completedCrop.height ? completedCrop.width / completedCrop.height : 35 / 45));
    const clampedBaseH = Math.min(availH, Math.round(availW / Math.max(0.2, presetRatio)));
    const frameH = Math.max(56, Math.round(clampedBaseH * zoom));
    const frameW = Math.max(56, Math.round(frameH * presetRatio));

    let canvasCssW = frameW;
    let canvasCssH = frameH;
    if (dims && dims.width > 0 && dims.height > 0) {
      const fitScale = Math.min(frameW / dims.width, frameH / dims.height);
      canvasCssW = Math.max(1, Math.round(dims.width * fitScale));
      canvasCssH = Math.max(1, Math.round(dims.height * fitScale));
    }
    return { frameW, frameH, canvasCssW, canvasCssH };
  };

  const syncTouchupSuitOverlays = (targetW?: number, targetH?: number) => {
    const displayCanvas = touchupCanvasRef.current;
    const w = targetW || displayCanvas?.width || 0;
    const h = targetH || displayCanvas?.height || 0;
    if (w <= 0 || h <= 0) return;

    const backCanvas = touchupSuitBackRef.current;
    const frontCanvas = touchupSuitFrontRef.current;
    const shouldShow = Boolean(processedSuit && showSuitInTouchup);

    if (backCanvas) {
      if (backCanvas.width !== w) backCanvas.width = w;
      if (backCanvas.height !== h) backCanvas.height = h;
      if (shouldShow && bgRemovedImageSrc && processedSuit?.backCanvas) {
        renderSuitLayerToCanvas(backCanvas, processedSuit, suitTransform, 'back', suitEraseMaskRef.current);
      } else {
        backCanvas.getContext('2d')?.clearRect(0, 0, w, h);
      }
    }

    if (frontCanvas) {
      if (frontCanvas.width !== w) frontCanvas.width = w;
      if (frontCanvas.height !== h) frontCanvas.height = h;
      if (shouldShow && processedSuit) {
        renderSuitLayerToCanvas(frontCanvas, processedSuit, suitTransform, 'front', suitEraseMaskRef.current);
      } else {
        frontCanvas.getContext('2d')?.clearRect(0, 0, w, h);
      }
    }
  };

  const syncDisplayCanvas = (nativeW?: number, nativeH?: number) => {
    const displayCanvas = touchupCanvasRef.current;
    const workCanvas = workCanvasRef.current;
    if (!displayCanvas || !workCanvas || workCanvas.width === 0 || workCanvas.height === 0) return;

    const dims = nativeW && nativeH ? { width: nativeW, height: nativeH } : { width: workCanvas.width, height: workCanvas.height };
    const { canvasCssW, canvasCssH } = getManualCanvasCssDims(dims);
    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 3) : 1;
    const targetW = Math.max(1, Math.round(canvasCssW * dpr));
    const targetH = Math.max(1, Math.round(canvasCssH * dpr));

    drawSteppedHighQuality(workCanvas, displayCanvas, targetW, targetH);
    syncTouchupSuitOverlays(targetW, targetH);

    if (origImgRef.current && (origImgRef.current.naturalWidth || origImgRef.current.width) > 0) {
      if (!origDisplayCanvasRef.current) {
        origDisplayCanvasRef.current = document.createElement('canvas');
      }
      drawSteppedHighQuality(origImgRef.current, origDisplayCanvasRef.current, targetW, targetH);
      const dCtx = displayCanvas.getContext('2d');
      if (dCtx) {
        displayRestorePatternRef.current = dCtx.createPattern(origDisplayCanvasRef.current, 'no-repeat');
      }
    }
  };

  // Round Brush Cursor State for Desktop & Smart Phone Android
  const [touchupCursor, setTouchupCursor] = useState<{ x: number; y: number; isTouch: boolean } | null>(null);
  const cursorFadeTimerRef = useRef<any>(null);

  useEffect(() => {
    if (!isManualMode || step !== 'edit') return;
    const handleOutsideTouchupPointerDown = (e: PointerEvent) => {
      if (isDrawing) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest('[data-touchup-preview]') ||
        target.closest('[data-touchup-keep-open]') ||
        target.closest('[data-touchup-studio]')
      ) return;
      setIsManualMode(false);
      setTouchupCursor(null);
      if (touchupTarget === 'suit') {
        setTouchupTarget('photo');
        setActiveEditTool('clothes');
      }
    };
    document.addEventListener('pointerdown', handleOutsideTouchupPointerDown, true);
    return () => document.removeEventListener('pointerdown', handleOutsideTouchupPointerDown, true);
  }, [isManualMode, step, isDrawing, touchupTarget]);

  const updateTouchupCursor = (e: React.MouseEvent | React.TouchEvent, isTouch = false) => {
    if (cursorFadeTimerRef.current) clearTimeout(cursorFadeTimerRef.current);
    let clientX: number, clientY: number;
    if ('touches' in e) {
      const touch = e.touches[0] || e.changedTouches[0];
      if (!touch) return;
      clientX = touch.clientX;
      clientY = touch.clientY;
    } else {
      clientX = (e as React.MouseEvent).clientX;
      clientY = (e as React.MouseEvent).clientY;
    }
    setTouchupCursor({ x: clientX, y: clientY, isTouch });
  };

  const getBrushRenderedDiameter = () => {
    const canvas = touchupCanvasRef.current;
    const nativeW = workCanvasRef.current?.width || canvasDims?.width || canvas?.width || 1;
    if (!canvas) return Math.max(12, brushSize);
    const rect = canvas.getBoundingClientRect();
    const scale = rect.width / nativeW;
    return Math.max(8, Math.round(brushSize * scale));
  };

  // --- Manual Touchup Logic ---
  useEffect(() => {
    if (isManualMode && step === 'edit') {
      if (isDrawingUpdateRef.current) {
        isDrawingUpdateRef.current = false;
        return;
      }
      
      let isMounted = true;
      const initCanvas = async () => {
        const displayCanvas = touchupCanvasRef.current;
        if (!displayCanvas || !croppedImageSrc) return;

        const origImg = new Image();
        await new Promise((resolve) => {
          origImg.onload = resolve;
          origImg.onerror = resolve; // Continue even on error to avoid hanging
          origImg.src = croppedImageSrc;
        });

        if (!isMounted) return;
        if (!origImg.complete || origImg.naturalWidth === 0) return;

        const natW = origImg.naturalWidth || origImg.width;
        const natH = origImg.naturalHeight || origImg.height;
        origImgRef.current = origImg;

        if (!workCanvasRef.current) {
          workCanvasRef.current = document.createElement('canvas');
        }
        const workCanvas = workCanvasRef.current;
        workCanvas.width = natW;
        workCanvas.height = natH;
        const workCtx = workCanvas.getContext('2d');
        if (!workCtx) return;

        setCanvasDims({ width: natW, height: natH });
        originalPatternRef.current = workCtx.createPattern(origImg, 'no-repeat');

        const currentImgSrc = bgRemovedImageSrc || croppedImageSrc;
        const currentImg = new Image();
        await new Promise((resolve) => {
          currentImg.onload = resolve;
          currentImg.onerror = resolve;
          currentImg.src = currentImgSrc;
        });

        if (!isMounted) return;
        if (!currentImg.complete || currentImg.naturalWidth === 0) return;
        
        workCtx.save();
        workCtx.globalCompositeOperation = 'source-over';
        workCtx.clearRect(0, 0, natW, natH);
        workCtx.imageSmoothingEnabled = true;
        workCtx.imageSmoothingQuality = 'high';
        workCtx.drawImage(currentImg, 0, 0, natW, natH);
        workCtx.restore();

        syncDisplayCanvas(natW, natH);
      };
      initCanvas();
      return () => { isMounted = false; };
    }
  }, [isManualMode, step, bgRemovedImageSrc]); // Now depends on bgRemovedImageSrc to update when AI finishes

  // Keep visible HiDPI canvas razor-sharp when zooming or changing preset in manual mode (debounced on zoom for 60fps pinch/slider)
  const prevManualZoomRef = useRef(zoom);
  useEffect(() => {
    if (!(isManualMode && step === 'edit' && workCanvasRef.current && workCanvasRef.current.width > 0)) return;
    const zoomOnlyChange = prevManualZoomRef.current !== zoom;
    prevManualZoomRef.current = zoom;
    if (!zoomOnlyChange) {
      syncDisplayCanvas();
      return;
    }
    const timer = setTimeout(() => {
      if (isManualMode && step === 'edit' && workCanvasRef.current && workCanvasRef.current.width > 0) {
        syncDisplayCanvas();
      }
    }, 75);
    return () => clearTimeout(timer);
  }, [zoom, selectedPreset, isManualMode, step]);

  // Keep live suit layers synced in Manual Touchup whenever suit, transform, mask, or visibility changes
  useEffect(() => {
    if (isManualMode && step === 'edit') {
      syncTouchupSuitOverlays();
    }
  }, [isManualMode, step, processedSuit, suitTransform, suitMaskVersion, bgRemovedImageSrc, showSuitInTouchup]);

  const getCoordinates = (e: React.MouseEvent | React.TouchEvent) => {
    const canvas = touchupCanvasRef.current;
    const workCanvas = workCanvasRef.current;
    if (!canvas || !workCanvas || workCanvas.width === 0 || workCanvas.height === 0) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const scaleX = workCanvas.width / rect.width;
    const scaleY = workCanvas.height / rect.height;
    
    let clientX: number, clientY: number;
    if ('touches' in e) {
      const touch = e.touches[0] || e.changedTouches[0];
      if (!touch) return null;
      clientX = touch.clientX;
      clientY = touch.clientY;
    } else {
      clientX = (e as React.MouseEvent).clientX;
      clientY = (e as React.MouseEvent).clientY;
    }

    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY
    };
  };

  const stampSoftBrushDot = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    mode: 'erase' | 'restore',
    pattern: CanvasPattern | null,
    sourceEl: HTMLImageElement | HTMLCanvasElement | null,
    softnessPct: number,
    opacityPct: number
  ) => {
    const r = Math.max(1, radius);
    const alpha = Math.max(0.05, Math.min(1, opacityPct / 100));
    const soft = Math.max(0, Math.min(100, softnessPct)) / 100;

    if (soft <= 0.02 && alpha >= 0.99) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      if (mode === 'erase') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = 'rgba(0,0,0,1)';
        ctx.fill();
      } else if (pattern) {
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = pattern;
        ctx.fill();
      }
      return;
    }

    const innerR = Math.max(0, r * (1 - soft));

    if (mode === 'erase') {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      const grad = ctx.createRadialGradient(x, y, innerR, x, y, r);
      grad.addColorStop(0, `rgba(0,0,0,${alpha})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    // Soft / partial opacity Restore using offscreen stamp canvas
    if (!sourceEl) {
      if (pattern) {
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = pattern;
        ctx.fill();
        ctx.restore();
      }
      return;
    }

    const stampSize = Math.max(4, Math.ceil(r * 2) + 2);
    if (!softStampCanvasRef.current) {
      softStampCanvasRef.current = document.createElement('canvas');
    }
    const stamp = softStampCanvasRef.current;
    if (stamp.width !== stampSize) stamp.width = stampSize;
    if (stamp.height !== stampSize) stamp.height = stampSize;
    const sCtx = stamp.getContext('2d');
    if (!sCtx) return;

    const srcW = sourceEl instanceof HTMLImageElement ? (sourceEl.naturalWidth || sourceEl.width) : sourceEl.width;
    const srcH = sourceEl instanceof HTMLImageElement ? (sourceEl.naturalHeight || sourceEl.height) : sourceEl.height;
    const dstW = ctx.canvas.width;
    const dstH = ctx.canvas.height;
    if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) return;

    const half = stampSize / 2;
    const sx = ((x - half) / dstW) * srcW;
    const sy = ((y - half) / dstH) * srcH;
    const sw = (stampSize / dstW) * srcW;
    const sh = (stampSize / dstH) * srcH;

    sCtx.save();
    sCtx.globalCompositeOperation = 'source-over';
    sCtx.clearRect(0, 0, stampSize, stampSize);
    sCtx.drawImage(sourceEl, sx, sy, sw, sh, 0, 0, stampSize, stampSize);
    sCtx.globalCompositeOperation = 'destination-in';
    const grad = sCtx.createRadialGradient(half, half, innerR, half, half, r);
    grad.addColorStop(0, `rgba(0,0,0,${alpha})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, stampSize, stampSize);
    sCtx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(stamp, x - half, y - half);
    ctx.restore();
  };

  const paintBrushSegment = (
    ctx: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    lineW: number,
    mode: 'erase' | 'restore',
    pattern: CanvasPattern | null,
    sourceEl: HTMLImageElement | HTMLCanvasElement | null = null,
    softnessPct = 0,
    opacityPct = 100
  ) => {
    const r = Math.max(1, lineW / 2);
    if (softnessPct <= 2 && opacityPct >= 99) {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.lineWidth = lineW;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (mode === 'erase') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
        ctx.stroke();
      } else if (pattern) {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = pattern;
        ctx.stroke();
      }
      return;
    }

    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    const step = Math.max(1.5, r * 0.28);
    const steps = Math.max(1, Math.ceil(dist / step));
    // Scale per-stamp opacity slightly so overlapping stamps do not overshoot abruptly
    const effectiveOpacity = opacityPct < 99 ? Math.max(8, opacityPct * 0.42) : 100;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      stampSoftBrushDot(
        ctx,
        x1 + dx * t,
        y1 + dy * t,
        r,
        mode,
        pattern,
        sourceEl,
        softnessPct,
        effectiveOpacity
      );
    }
  };

  const applyMagicEraseAt = (workCanvas: HTMLCanvasElement, px: number, py: number, tolerance: number): boolean => {
    const w = workCanvas.width;
    const h = workCanvas.height;
    const sx = Math.max(0, Math.min(w - 1, Math.round(px)));
    const sy = Math.max(0, Math.min(h - 1, Math.round(py)));
    const ctx = workCanvas.getContext('2d');
    if (!ctx) return false;

    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const seedIdx = (sy * w + sx) * 4;
    if (data[seedIdx + 3] < 12) return false;

    const sr = data[seedIdx];
    const sg = data[seedIdx + 1];
    const sb = data[seedIdx + 2];
    const maxDist = Math.max(10, tolerance * 2.75);
    const softDist = maxDist * 0.72;
    const maxDistSq = maxDist * maxDist;

    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;
    const startCell = sy * w + sx;
    queue[tail++] = startCell;
    visited[startCell] = 1;

    let modified = 0;
    while (head < tail) {
      const cell = queue[head++];
      const idx = cell * 4;
      const a = data[idx + 3];
      if (a < 8) continue;

      const dr = data[idx] - sr;
      const dg = data[idx + 1] - sg;
      const db = data[idx + 2] - sb;
      const distSq = dr * dr + dg * dg + db * db;
      if (distSq > maxDistSq) continue;

      const dist = Math.sqrt(distSq);
      if (dist <= softDist) {
        data[idx + 3] = 0;
      } else {
        const keepFactor = (dist - softDist) / Math.max(1e-3, maxDist - softDist);
        data[idx + 3] = Math.min(a, Math.round(a * keepFactor * 0.65));
      }
      modified++;

      const cx = cell % w;
      const cy = (cell - cx) / w;
      if (cx > 0 && !visited[cell - 1]) { visited[cell - 1] = 1; queue[tail++] = cell - 1; }
      if (cx < w - 1 && !visited[cell + 1]) { visited[cell + 1] = 1; queue[tail++] = cell + 1; }
      if (cy > 0 && !visited[cell - w]) { visited[cell - w] = 1; queue[tail++] = cell - w; }
      if (cy < h - 1 && !visited[cell + w]) { visited[cell + w] = 1; queue[tail++] = cell + w; }
    }

    if (modified > 0) {
      ctx.putImageData(imgData, 0, 0);
      return true;
    }
    return false;
  };

  const applyPixelTouchupAt = (
    workCanvas: HTMLCanvasElement,
    cx: number,
    cy: number,
    radius: number,
    strengthPct: number,
    tool: 'smooth' | 'dehalo' | 'retouch'
  ): boolean => {
    const ctx = workCanvas.getContext('2d');
    if (!ctx) return false;
    const w = workCanvas.width;
    const h = workCanvas.height;
    const pad = tool === 'dehalo' ? 8 : 5;
    const r = Math.max(3, radius);
    const x0 = Math.max(0, Math.floor(cx - r - pad));
    const y0 = Math.max(0, Math.floor(cy - r - pad));
    const x1 = Math.min(w, Math.ceil(cx + r + pad));
    const y1 = Math.min(h, Math.ceil(cy + r + pad));
    const pw = x1 - x0;
    const ph = y1 - y0;
    if (pw < 3 || ph < 3) return false;

    const imgData = ctx.getImageData(x0, y0, pw, ph);
    const src = imgData.data;
    const out = new Uint8ClampedArray(src);
    const strength = Math.max(0.15, Math.min(1, strengthPct / 100));
    const rSq = r * r;
    let changed = false;

    for (let py = 1; py < ph - 1; py++) {
      const gy = y0 + py;
      const dy = gy - cy;
      for (let px = 1; px < pw - 1; px++) {
        const gx = x0 + px;
        const dx = gx - cx;
        const dSq = dx * dx + dy * dy;
        if (dSq > rSq) continue;

        const falloff = 1 - Math.sqrt(dSq) / r;
        const brushW = Math.min(1, falloff * 1.45) * strength;
        const idx = (py * pw + px) * 4;
        const a = src[idx + 3];

        if (tool === 'smooth') {
          // Only smooth boundary pixels near transparency transitions
          let minA = a;
          let maxA = a;
          let sumA = 0;
          let sumR = 0;
          let sumG = 0;
          let sumB = 0;
          let fgW = 0;
          let kW = 0;
          for (let ky = -1; ky <= 1; ky++) {
            for (let kx = -1; kx <= 1; kx++) {
              const weight = kx === 0 && ky === 0 ? 4 : (kx === 0 || ky === 0 ? 2 : 1);
              const nIdx = ((py + ky) * pw + (px + kx)) * 4;
              const na = src[nIdx + 3];
              if (na < minA) minA = na;
              if (na > maxA) maxA = na;
              sumA += na * weight;
              kW += weight;
              if (na > 20) {
                const cw = weight * (na / 255);
                sumR += src[nIdx] * cw;
                sumG += src[nIdx + 1] * cw;
                sumB += src[nIdx + 2] * cw;
                fgW += cw;
              }
            }
          }
          if (maxA - minA < 14 && (a === 0 || a === 255)) continue;

          const avgA = sumA / kW;
          const nextA = Math.round(a + (avgA - a) * brushW * 0.72);
          out[idx + 3] = nextA;
          if (fgW > 0 && a > 0 && a < 245) {
            out[idx] = Math.round(src[idx] + (sumR / fgW - src[idx]) * brushW * 0.5);
            out[idx + 1] = Math.round(src[idx + 1] + (sumG / fgW - src[idx + 1]) * brushW * 0.5);
            out[idx + 2] = Math.round(src[idx + 2] + (sumB / fgW - src[idx + 2]) * brushW * 0.5);
          }
          changed = true;
        } else if (tool === 'dehalo') {
          if (a === 0) continue;
          // Check if pixel is within 4px of transparency
          let nearBg = a < 248;
          if (!nearBg) {
            for (let oy = -3; oy <= 3 && !nearBg; oy += 3) {
              for (let ox = -3; ox <= 3; ox += 3) {
                const ny = Math.max(0, Math.min(ph - 1, py + oy));
                const nx = Math.max(0, Math.min(pw - 1, px + ox));
                if (src[(ny * pw + nx) * 4 + 3] < 40) {
                  nearBg = true;
                  break;
                }
              }
            }
          }
          if (!nearBg) continue;

          // Sample deepest clean interior foreground pixels nearby
          let bestR = 0;
          let bestG = 0;
          let bestB = 0;
          let bestCount = 0;
          for (let oy = -6; oy <= 6; oy += 2) {
            const ny = py + oy;
            if (ny < 0 || ny >= ph) continue;
            for (let ox = -6; ox <= 6; ox += 2) {
              const nx = px + ox;
              if (nx < 0 || nx >= pw) continue;
              const nIdx = (ny * pw + nx) * 4;
              if (src[nIdx + 3] >= 248) {
                // Verify neighbor itself is interior (not touching bg)
                const iy0 = Math.max(0, ny - 2);
                const iy1 = Math.min(ph - 1, ny + 2);
                const ix0 = Math.max(0, nx - 2);
                const ix1 = Math.min(pw - 1, nx + 2);
                if (
                  src[(iy0 * pw + nx) * 4 + 3] >= 230 &&
                  src[(iy1 * pw + nx) * 4 + 3] >= 230 &&
                  src[(ny * pw + ix0) * 4 + 3] >= 230 &&
                  src[(ny * pw + ix1) * 4 + 3] >= 230
                ) {
                  bestR += src[nIdx];
                  bestG += src[nIdx + 1];
                  bestB += src[nIdx + 2];
                  bestCount++;
                }
              }
            }
          }
          if (bestCount > 0) {
            const targetR = bestR / bestCount;
            const targetG = bestG / bestCount;
            const targetB = bestB / bestCount;
            const blend = brushW * (a < 230 ? 0.85 : 0.65);
            out[idx] = Math.round(src[idx] + (targetR - src[idx]) * blend);
            out[idx + 1] = Math.round(src[idx + 1] + (targetG - src[idx + 1]) * blend);
            out[idx + 2] = Math.round(src[idx + 2] + (targetB - src[idx + 2]) * blend);
            if (a < 18 && strength > 0.65) {
              out[idx + 3] = Math.round(a * (1 - 0.5 * brushW));
            }
            changed = true;
          }
        } else if (tool === 'retouch') {
          if (a < 200) continue;
          const cr = src[idx];
          const cg = src[idx + 1];
          const cb = src[idx + 2];
          let sumR = 0;
          let sumG = 0;
          let sumB = 0;
          let wSum = 0;
          for (let oy = -3; oy <= 3; oy++) {
            const ny = py + oy;
            if (ny < 0 || ny >= ph) continue;
            for (let ox = -3; ox <= 3; ox++) {
              const nx = px + ox;
              if (nx < 0 || nx >= pw) continue;
              const nIdx = (ny * pw + nx) * 4;
              if (src[nIdx + 3] < 200) continue;
              const colorDiff =
                Math.abs(src[nIdx] - cr) +
                Math.abs(src[nIdx + 1] - cg) +
                Math.abs(src[nIdx + 2] - cb);
              // Edge-preserving threshold so eyes/brows/collar edges stay crisp
              if (colorDiff > 72) continue;
              const spatialW = ox === 0 && oy === 0 ? 1.5 : 1 / (1 + (ox * ox + oy * oy) * 0.2);
              const rangeW = 1 - colorDiff / 80;
              const weight = spatialW * rangeW;
              sumR += src[nIdx] * weight;
              sumG += src[nIdx + 1] * weight;
              sumB += src[nIdx + 2] * weight;
              wSum += weight;
            }
          }
          if (wSum > 0) {
            const blend = brushW * 0.68;
            out[idx] = Math.round(cr + (sumR / wSum - cr) * blend);
            out[idx + 1] = Math.round(cg + (sumG / wSum - cg) * blend);
            out[idx + 2] = Math.round(cb + (sumB / wSum - cb) * blend);
            changed = true;
          }
        }
      }
    }

    if (changed) {
      imgData.data.set(out);
      ctx.putImageData(imgData, x0, y0);
    }
    return changed;
  };

  const syncFastWorkToDisplay = (workCanvas: HTMLCanvasElement, displayCanvas: HTMLCanvasElement) => {
    if (workCanvas.width <= 0 || workCanvas.height <= 0 || displayCanvas.width <= 0 || displayCanvas.height <= 0) return;
    drawSteppedHighQuality(workCanvas, displayCanvas, displayCanvas.width, displayCanvas.height);
  };

  const ensureSuitEraseMask = (width: number, height: number): HTMLCanvasElement => {
    if (!suitEraseMaskRef.current) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      suitEraseMaskRef.current = c;
      return c;
    }
    const existing = suitEraseMaskRef.current;
    if (existing.width !== width || existing.height !== height) {
      const resized = document.createElement('canvas');
      resized.width = width;
      resized.height = height;
      const rCtx = resized.getContext('2d');
      if (rCtx && existing.width > 0 && existing.height > 0) {
        rCtx.drawImage(existing, 0, 0, width, height);
      }
      suitEraseMaskRef.current = resized;
      return resized;
    }
    return existing;
  };

  const paintSuitMaskDot = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    mode: 'erase' | 'restore',
    softnessPct = 0,
    opacityPct = 100
  ) => {
    const r = Math.max(1, radius);
    const alpha = Math.max(0.05, Math.min(1, opacityPct / 100));
    const soft = Math.max(0, Math.min(100, softnessPct)) / 100;
    ctx.save();
    ctx.globalCompositeOperation = mode === 'erase' ? 'source-over' : 'destination-out';
    if (soft <= 0.02 && alpha >= 0.99) {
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
    ctx.restore();
  };

  const paintSuitMaskSegment = (
    ctx: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    lineW: number,
    mode: 'erase' | 'restore',
    softnessPct = 0,
    opacityPct = 100
  ) => {
    const r = Math.max(1, lineW / 2);
    if (softnessPct <= 2 && opacityPct >= 99) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.lineWidth = lineW;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalCompositeOperation = mode === 'erase' ? 'source-over' : 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
      ctx.stroke();
      ctx.restore();
      return;
    }

    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    const step = Math.max(1.5, r * 0.28);
    const steps = Math.max(1, Math.ceil(dist / step));
    const effectiveOpacity = opacityPct < 99 ? Math.max(10, opacityPct * 0.45) : 100;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      paintSuitMaskDot(
        ctx,
        x1 + dx * t,
        y1 + dy * t,
        r,
        mode,
        softnessPct,
        effectiveOpacity
      );
    }
  };

  const startDrawing = (e: React.MouseEvent | React.TouchEvent) => {
    if ('touches' in e && (e.touches.length >= 2 || pinchStateRef.current.active || Date.now() < pinchStateRef.current.cooldownUntil)) {
      return;
    }
    if (e.cancelable) e.preventDefault();
    updateTouchupCursor(e, 'touches' in e);
    const pos = getCoordinates(e);
    if (!pos || !workCanvasRef.current || !touchupCanvasRef.current) return;
    setIsDrawing(true);
    lastPosRef.current = pos;
    lastPixelStampPosRef.current = pos;
    didTouchupModifyRef.current = false;

    const workCanvas = workCanvasRef.current;
    const displayCanvas = touchupCanvasRef.current;
    if (touchupTarget === 'suit' && processedSuit) {
      const suitMode: 'erase' | 'restore' = touchupTool === 'restore' ? 'restore' : 'erase';
      const maskCanvas = ensureSuitEraseMask(workCanvas.width, workCanvas.height);
      const maskCtx = maskCanvas.getContext('2d');
      if (maskCtx) {
        paintSuitMaskDot(maskCtx, pos.x, pos.y, brushSize / 2, suitMode, brushSoftness, brushOpacity);
        didTouchupModifyRef.current = true;
      }
      syncTouchupSuitOverlays();
      return;
    }

    if (touchupTool === 'magic-erase') {
      const modified = applyMagicEraseAt(workCanvas, pos.x, pos.y, magicTolerance);
      if (modified) {
        didTouchupModifyRef.current = true;
        syncFastWorkToDisplay(workCanvas, displayCanvas);
      }
      return;
    }

    if (touchupTool === 'acne-remove') {
      const modified = applyAcneHealAt(workCanvas, pos.x, pos.y, brushSize / 2, brushOpacity);
      if (modified) {
        didTouchupModifyRef.current = true;
        syncFastWorkToDisplay(workCanvas, displayCanvas);
      }
      return;
    }

    if (touchupTool === 'face-clean') {
      const modified = applyFaceCleanAt(
        workCanvas,
        pos.x,
        pos.y,
        brushSize / 2,
        brushOpacity,
        Math.max(0, 100 - brushSoftness)
      );
      if (modified) {
        didTouchupModifyRef.current = true;
        syncFastWorkToDisplay(workCanvas, displayCanvas);
      }
      return;
    }

    if (touchupTool === 'skin-glow') {
      const modified = applySkinGlowAt(workCanvas, pos.x, pos.y, brushSize / 2, brushOpacity);
      if (modified) {
        didTouchupModifyRef.current = true;
        syncFastWorkToDisplay(workCanvas, displayCanvas);
      }
      return;
    }

    if (touchupTool === 'smooth' || touchupTool === 'dehalo' || touchupTool === 'retouch') {
      const modified =
        touchupTool === 'retouch'
          ? applyFrequencySkinSmoothAt(workCanvas, pos.x, pos.y, brushSize / 2, brushOpacity)
          : applyPixelTouchupAt(workCanvas, pos.x, pos.y, brushSize / 2, brushOpacity, touchupTool);
      if (modified) {
        didTouchupModifyRef.current = true;
        syncFastWorkToDisplay(workCanvas, displayCanvas);
      }
      return;
    }

    const activeBrushMode: 'erase' | 'restore' = touchupTool === 'restore' ? 'restore' : 'erase';
    const workCtx = workCanvas.getContext('2d');
    const displayCtx = displayCanvas.getContext('2d');
    didTouchupModifyRef.current = true;

    if (workCtx) {
      stampSoftBrushDot(
        workCtx,
        pos.x,
        pos.y,
        brushSize / 2,
        activeBrushMode,
        originalPatternRef.current,
        origImgRef.current,
        brushSoftness,
        brushOpacity
      );
    }
    if (displayCtx && workCanvas.width > 0 && workCanvas.height > 0) {
      const dxScale = displayCanvas.width / workCanvas.width;
      const dyScale = displayCanvas.height / workCanvas.height;
      stampSoftBrushDot(
        displayCtx,
        pos.x * dxScale,
        pos.y * dyScale,
        (brushSize / 2) * dxScale,
        activeBrushMode,
        displayRestorePatternRef.current,
        origDisplayCanvasRef.current,
        brushSoftness,
        brushOpacity
      );
    }
  };

  const draw = (e: React.MouseEvent | React.TouchEvent) => {
    if ('touches' in e && (e.touches.length >= 2 || pinchStateRef.current.active || Date.now() < pinchStateRef.current.cooldownUntil)) {
      return;
    }
    if (e.cancelable) e.preventDefault();
    updateTouchupCursor(e, 'touches' in e);
    if (!isDrawing || !lastPosRef.current || !workCanvasRef.current || !touchupCanvasRef.current) return;
    if (touchupTool === 'magic-erase' && touchupTarget === 'photo') return;

    const currentPos = getCoordinates(e);
    if (!currentPos) return;

    const workCanvas = workCanvasRef.current;
    const displayCanvas = touchupCanvasRef.current;

    if (touchupTarget === 'suit' && processedSuit) {
      const suitMode: 'erase' | 'restore' = touchupTool === 'restore' ? 'restore' : 'erase';
      const maskCanvas = ensureSuitEraseMask(workCanvas.width, workCanvas.height);
      const maskCtx = maskCanvas.getContext('2d');
      if (maskCtx) {
        paintSuitMaskSegment(
          maskCtx,
          lastPosRef.current.x,
          lastPosRef.current.y,
          currentPos.x,
          currentPos.y,
          brushSize,
          suitMode,
          brushSoftness,
          brushOpacity
        );
        didTouchupModifyRef.current = true;
      }
      lastPosRef.current = currentPos;
      syncTouchupSuitOverlays();
      return;
    }

    if (
      touchupTool === 'smooth' ||
      touchupTool === 'dehalo' ||
      touchupTool === 'retouch' ||
      touchupTool === 'acne-remove' ||
      touchupTool === 'face-clean' ||
      touchupTool === 'skin-glow'
    ) {
      const anchor = lastPixelStampPosRef.current || lastPosRef.current;
      const dist = Math.hypot(currentPos.x - anchor.x, currentPos.y - anchor.y);
      const minStep = Math.max(3, brushSize * (touchupTool === 'acne-remove' ? 0.36 : 0.24));
      if (dist >= minStep) {
        const modified =
          touchupTool === 'acne-remove'
            ? applyAcneHealAt(workCanvas, currentPos.x, currentPos.y, brushSize / 2, brushOpacity)
            : touchupTool === 'face-clean'
              ? applyFaceCleanAt(
                  workCanvas,
                  currentPos.x,
                  currentPos.y,
                  brushSize / 2,
                  brushOpacity,
                  Math.max(0, 100 - brushSoftness)
                )
              : touchupTool === 'skin-glow'
                ? applySkinGlowAt(workCanvas, currentPos.x, currentPos.y, brushSize / 2, brushOpacity)
                : touchupTool === 'retouch'
                  ? applyFrequencySkinSmoothAt(workCanvas, currentPos.x, currentPos.y, brushSize / 2, brushOpacity)
                  : applyPixelTouchupAt(
                      workCanvas,
                      currentPos.x,
                      currentPos.y,
                      brushSize / 2,
                      brushOpacity,
                      touchupTool
                    );
        if (modified) {
          didTouchupModifyRef.current = true;
          syncFastWorkToDisplay(workCanvas, displayCanvas);
        }
        lastPixelStampPosRef.current = currentPos;
      }
      lastPosRef.current = currentPos;
      return;
    }

    const activeBrushMode: 'erase' | 'restore' = touchupTool === 'restore' ? 'restore' : 'erase';
    const workCtx = workCanvas.getContext('2d');
    const displayCtx = displayCanvas.getContext('2d');
    didTouchupModifyRef.current = true;

    if (workCtx) {
      paintBrushSegment(
        workCtx,
        lastPosRef.current.x,
        lastPosRef.current.y,
        currentPos.x,
        currentPos.y,
        brushSize,
        activeBrushMode,
        originalPatternRef.current,
        origImgRef.current,
        brushSoftness,
        brushOpacity
      );
    }
    if (displayCtx && workCanvas.width > 0 && workCanvas.height > 0) {
      const dxScale = displayCanvas.width / workCanvas.width;
      const dyScale = displayCanvas.height / workCanvas.height;
      paintBrushSegment(
        displayCtx,
        lastPosRef.current.x * dxScale,
        lastPosRef.current.y * dyScale,
        currentPos.x * dxScale,
        currentPos.y * dyScale,
        Math.max(1, brushSize * dxScale),
        activeBrushMode,
        displayRestorePatternRef.current,
        origDisplayCanvasRef.current,
        brushSoftness,
        brushOpacity
      );
    }
    lastPosRef.current = currentPos;
  };

  const stopDrawing = () => {
    if (isDrawing && workCanvasRef.current) {
      setIsDrawing(false);
      lastPosRef.current = null;
      lastPixelStampPosRef.current = null;
      if (didTouchupModifyRef.current) {
        didTouchupModifyRef.current = false;
        if (touchupTarget === 'suit' && processedSuit) {
          const maskUrl = suitEraseMaskRef.current ? suitEraseMaskRef.current.toDataURL('image/png') : '';
          addToSuitMaskHistory(maskUrl);
          setSuitMaskVersion((v) => v + 1);
          syncTouchupSuitOverlays();
        } else {
          const result = workCanvasRef.current.toDataURL('image/png', 1.0);
          isDrawingUpdateRef.current = true;
          setBgRemovedImageSrc(result);
          addToHistory(result);
          syncDisplayCanvas();
        }
      }
    }
    if (cursorFadeTimerRef.current) clearTimeout(cursorFadeTimerRef.current);
    cursorFadeTimerRef.current = setTimeout(() => {
      setTouchupCursor(null);
    }, 450);
  };

  // --- 1. Load Image, Auto Align & Initialize Crop ---
  const applyCropValues = useCallback((nextCrop: CropType, width: number, height: number) => {
    setCrop(nextCrop);
    setCompletedPercentCrop(nextCrop);
    setCompletedCrop({
      unit: 'px',
      x: (nextCrop.x * width) / 100,
      y: (nextCrop.y * height) / 100,
      width: (nextCrop.width * width) / 100,
      height: (nextCrop.height * height) / 100,
    });
  }, []);

  const applyTiltAngle = useCallback(async (nextAngle: number, customCropPercent?: CropType) => {
    const clamped = Math.max(-20, Math.min(20, Math.round(nextAngle * 10) / 10));
    setAlignAngle(clamped);

    const rawImg = rawCropImageRef.current || imgRef.current;
    const rawUrl = rawCropUrlRef.current;
    if (!rawImg || !rawUrl) return;

    if (Math.abs(clamped) < 0.15) {
      if (alignedBlobUrlRef.current) {
        const staleUrl = alignedBlobUrlRef.current;
        alignedBlobUrlRef.current = null;
        setTimeout(() => URL.revokeObjectURL(staleUrl), 1500);
      }
      if (imageSrc === rawUrl) {
        if (customCropPercent && imgRef.current) {
          applyCropValues(customCropPercent, imgRef.current.width || imgRef.current.naturalWidth, imgRef.current.height || imgRef.current.naturalHeight);
        }
        return;
      }
      pendingAlignedCropRef.current = customCropPercent ?? completedPercentCrop ?? null;
      setImageSrc(rawUrl);
      return;
    }

    const sessionToken = uploadSessionRef.current;
    const alignedCanvas = renderAlignedCanvas(rawImg, clamped, 2000);
    const blob = await new Promise<Blob | null>((resolve) =>
      alignedCanvas.toBlob(resolve, 'image/jpeg', 0.94)
    );
    if (!blob || uploadSessionRef.current !== sessionToken) return;

    const nextUrl = URL.createObjectURL(blob);
    if (alignedBlobUrlRef.current) {
      const staleUrl = alignedBlobUrlRef.current;
      setTimeout(() => URL.revokeObjectURL(staleUrl), 1500);
    }
    alignedBlobUrlRef.current = nextUrl;
    pendingAlignedCropRef.current = customCropPercent ?? completedPercentCrop ?? null;
    setImageSrc(nextUrl);
  }, [applyCropValues, completedPercentCrop, imageSrc]);

  const handleAutoAlignAndCrop = useCallback(async (sourceOverride?: HTMLImageElement) => {
    const rawCandidate = rawCropImageRef.current;
    const sourceImg =
      rawCandidate && rawCandidate.complete && rawCandidate.naturalWidth > 0
        ? rawCandidate
        : sourceOverride && sourceOverride.naturalWidth > 0
          ? sourceOverride
          : imgRef.current;
    if (!sourceImg || !sourceImg.naturalWidth) return;

    const sessionToken = uploadSessionRef.current;
    setIsAutoAligning(true);
    try {
      const targetAspect = selectedPreset.id !== 'free' ? selectedPreset.width / selectedPreset.height : undefined;
      const result = await detectAutoAlignAndCrop(sourceImg, targetAspect);
      if (uploadSessionRef.current !== sessionToken) return;

      // Smart zoom so the auto-aligned passport frame fills the mobile & desktop viewport cleanly
      const natW = sourceImg.naturalWidth || sourceImg.width;
      const natH = sourceImg.naturalHeight || sourceImg.height;
      const { baseW, baseH, availW, availH } = getFitCropImgDims(natW, natH);
      const cropCssW = Math.max(16, (baseW * result.cropPercent.width) / 100);
      const cropCssH = Math.max(16, (baseH * result.cropPercent.height) / 100);
      const idealZoom = Math.min((availW * 0.78) / cropCssW, (availH * 0.78) / cropCssH);
      const targetZoom = Math.max(1, Math.min(2.15, Math.round(idealZoom * 20) / 20));
      zoomRef.current = targetZoom;
      setZoom(targetZoom);

      await applyTiltAngle(result.angleDeg, result.cropPercent);
      if (Math.abs(result.angleDeg) < 0.15) {
        centerPreviewOnCrop(result.cropPercent);
      }
    } catch (err) {
      console.error('Auto align failed:', err);
    } finally {
      if (uploadSessionRef.current === sessionToken) {
        setIsAutoAligning(false);
      }
    }
  }, [applyTiltAngle, centerPreviewOnCrop, getFitCropImgDims, selectedPreset]);

  const onImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const el = e.currentTarget;
    const width = el.width || el.naturalWidth || 400;
    const height = el.height || el.naturalHeight || 400;
    if (!el.naturalWidth || !el.naturalHeight) {
      setImageLoadError('Could not read image dimensions. Please choose another JPG, PNG, or WebP photo.');
      return;
    }
    setImageLoadError(null);
    setCropNaturalDims({ width: el.naturalWidth, height: el.naturalHeight });
    setImgDimensions({ width, height });

    // Preserve an immutable DETACHED copy of the original unrotated image so updating
    // imageSrc to an aligned blob URL never mutates rawCropImageRef.current in place.
    if (!rawCropImageRef.current && rawCropUrlRef.current) {
      const rawSnapshot = new Image();
      rawSnapshot.src = rawCropUrlRef.current;
      rawCropImageRef.current = rawSnapshot;
    }

    if (pendingAlignedCropRef.current) {
      const pending = pendingAlignedCropRef.current;
      pendingAlignedCropRef.current = null;
      applyCropValues(pending, width, height);
      centerPreviewOnCrop(pending);
      return;
    }

    if (hasAutoAlignedUploadRef.current && completedPercentCrop && completedPercentCrop.width > 0 && completedPercentCrop.height > 0) {
      applyCropValues(completedPercentCrop, width, height);
      return;
    }

    const aspect = selectedPreset.id !== 'free' ? selectedPreset.width / selectedPreset.height : undefined;
    let initialCrop: CropType;
    if (aspect) {
      initialCrop = centerCrop(
        makeAspectCrop({ unit: '%', width: 80 }, aspect, width, height),
        width,
        height
      );
    } else {
      initialCrop = centerCrop(
        { unit: '%', width: 80, height: 80, x: 10, y: 10 },
        width,
        height
      );
    }
    applyCropValues(initialCrop, width, height);

    if (!hasAutoAlignedUploadRef.current) {
      hasAutoAlignedUploadRef.current = true;
      void handleAutoAlignAndCrop(el);
    }
  };

  // Update crop aspect ratio when preset changes (preserve auto-align framing)
  const prevPresetIdRef = useRef(selectedPreset.id);
  useEffect(() => {
    if (prevPresetIdRef.current === selectedPreset.id) return;
    prevPresetIdRef.current = selectedPreset.id;
    if (!imgRef.current) return;
    if (hasAutoAlignedUploadRef.current) {
      void handleAutoAlignAndCrop();
      return;
    }
    if (selectedPreset.id !== 'free') {
      const { width, height } = imgRef.current;
      const aspect = selectedPreset.width / selectedPreset.height;
      const newCrop = centerCrop(
        makeAspectCrop({ unit: '%', width: 80 }, aspect, width, height),
        width,
        height
      );
      applyCropValues(newCrop, width, height);
    }
  }, [selectedPreset, applyCropValues, handleAutoAlignAndCrop]);

  // Keep pixel completedCrop synchronized whenever zoom or preview dimensions resize the cropper image
  useEffect(() => {
    if (step !== 'crop' || !imgRef.current || !completedPercentCrop) return;
    const w = imgRef.current.width;
    const h = imgRef.current.height;
    if (w > 0 && h > 0) {
      setCompletedCrop({
        unit: 'px',
        x: (completedPercentCrop.x * w) / 100,
        y: (completedPercentCrop.y * h) / 100,
        width: (completedPercentCrop.width * w) / 100,
        height: (completedPercentCrop.height * h) / 100,
      });
    }
  }, [zoom, previewViewport.width, previewViewport.height, cropNaturalDims, completedPercentCrop, step]);

  // --- 2. Handle Crop Completion ---
  const handleCropComplete = (nextStudioStep: 2 | 3 | 4 | 5 = 2) => {
    if (!completedPercentCrop || !imgRef.current) return;

    const canvas = document.createElement('canvas');
    const naturalWidth = imgRef.current.naturalWidth;
    const naturalHeight = imgRef.current.naturalHeight;
    
    // Use percentage crop for maximum precision against the natural dimensions
    const cropX = (completedPercentCrop.x * naturalWidth) / 100;
    const cropY = (completedPercentCrop.y * naturalHeight) / 100;
    const cropWidth = (completedPercentCrop.width * naturalWidth) / 100;
    const cropHeight = (completedPercentCrop.height * naturalHeight) / 100;

    // Crisp >650 DPI passport output while keeping background removal strictly under 1 second
    const MAX_CROP_DIM = 1200;
    const rawCropW = Math.max(1, Math.round(cropWidth));
    const rawCropH = Math.max(1, Math.round(cropHeight));
    let targetWidth = rawCropW;
    let targetHeight = rawCropH;
    
    if (targetWidth > targetHeight) {
      if (targetWidth > MAX_CROP_DIM) {
        targetHeight = Math.round((targetHeight * MAX_CROP_DIM) / targetWidth);
        targetWidth = MAX_CROP_DIM;
      }
    } else {
      if (targetHeight > MAX_CROP_DIM) {
        targetWidth = Math.round((targetWidth * MAX_CROP_DIM) / targetHeight);
        targetHeight = MAX_CROP_DIM;
      }
    }

    canvas.width = targetWidth;
    canvas.height = targetHeight;
    
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    if (rawCropW > targetWidth * 2 && rawCropH > targetHeight * 2) {
      // Extract full-res crop first, then progressively downscale to preserve crisp studio micro-detail
      const rawCanvas = document.createElement('canvas');
      rawCanvas.width = rawCropW;
      rawCanvas.height = rawCropH;
      const rawCtx = rawCanvas.getContext('2d', { alpha: true });
      if (rawCtx) {
        rawCtx.imageSmoothingEnabled = true;
        rawCtx.imageSmoothingQuality = 'high';
        rawCtx.drawImage(imgRef.current, cropX, cropY, cropWidth, cropHeight, 0, 0, rawCropW, rawCropH);
        drawSteppedHighQuality(rawCanvas, canvas, targetWidth, targetHeight);
      } else {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(imgRef.current, cropX, cropY, cropWidth, cropHeight, 0, 0, targetWidth, targetHeight);
      }
    } else {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        imgRef.current,
        cropX,
        cropY,
        cropWidth,
        cropHeight,
        0,
        0,
        targetWidth,
        targetHeight
      );
    }

    setCanvasDims({ width: targetWidth, height: targetHeight });
    setBgRemovedImageSrc(null);
    setFinalImageSrc(null);
    historyRef.current = [];
    historyIndexRef.current = -1;
    setHistory([]);
    setHistoryIndex(-1);
    clearSuitEraseMask();
    setTouchupTarget('photo');
    setIsManualMode(nextStudioStep === 3);
    setActiveEditTool(
      nextStudioStep === 4 ? 'clothes' : nextStudioStep === 3 ? 'touchup' : 'background'
    );
    setStep(nextStudioStep === 5 ? 'print' : 'edit');
    setZoom(1);

    // Start 3-model AI background removal FIRST so MediaPipe & main thread have zero contention during Stage 1
    const landmarkSessionToken = uploadSessionRef.current;
    suitLandmarksRef.current = null;
    const bgRemovalPromise = removeBackgroundFromSrc(canvas);

    // Run anatomical suit landmark scan right after Stage 1 cutout finishes (before the user picks a suit)
    const landmarksPromise = bgRemovalPromise
      .catch(() => null)
      .then(() => {
        if (uploadSessionRef.current !== landmarkSessionToken) return null;
        return analyzeSubjectSuitLandmarks(canvas)
          .then((lm) => {
            if (uploadSessionRef.current === landmarkSessionToken && lm) {
              suitLandmarksRef.current = lm;
            }
            return lm;
          })
          .catch(() => null);
      });
    suitLandmarksPromiseRef.current = landmarksPromise;

    // Defer full-crop PNG encoding slightly so it doesn't compete with Stage 1 bitmap/worker dispatch
    setTimeout(() => {
      canvas.toBlob((blob) => {
        if (!blob || uploadSessionRef.current !== landmarkSessionToken) return;
        const croppedUrl = URL.createObjectURL(blob);
        setCroppedImageSrc(croppedUrl);
        if (historyRef.current.length === 0) {
          historyRef.current = [croppedUrl];
          historyIndexRef.current = 0;
          setHistory([croppedUrl]);
          setHistoryIndex(0);
        } else {
          const next = [croppedUrl, ...historyRef.current];
          const nextIdx = historyIndexRef.current + 1;
          historyRef.current = next;
          historyIndexRef.current = nextIdx;
          setHistory(next);
          setHistoryIndex(nextIdx);
        }
      }, 'image/png');
    }, 0);
  };

  const removeBackgroundFromSrc = async (src: string | HTMLCanvasElement) => {
    const sessionToken = uploadSessionRef.current;
    // Pure transparent removal first: do not pre-apply or carry over any background color
    setBgColor('transparent');
    setCustomBgImage(null);
    customBgImgRef.current = null;
    setIsProcessing(true);
    setProcessingError(null);
    setIsManualMode(false);
    setStatusText('Processing...');
    
    try {
      const rawBlob = await removePassportBackground(
        src,
        (status) => {
          if (uploadSessionRef.current === sessionToken) {
            setStatusText(status);
          }
        },
        false, // forceWhiteBackground
        false, // highPrecisionBoundary
        {
          engine: 'strict_subject',
          isolateMainSubject: true,
          removeBackgroundNoise: true,
          severTouchingObjects: true,
          objectStrictness: 85,
          preserveEarsAndShoulders: true,
          extendLeftShoulder: true,
          decontaminateHalos: true,
        },
        {
          onRefinedBlob: (refinedBlob) => {
            if (uploadSessionRef.current !== sessionToken) return;
            if (
              isFullTouchupOpenRef.current ||
              isManualModeRef.current ||
              isDrawingRef.current ||
              didTouchupModifyRef.current ||
              historyRef.current.length > 2 ||
              historyIndexRef.current > 1
            ) {
              return;
            }
            const refinedUrl = URL.createObjectURL(refinedBlob);
            setBgRemovedImageSrc(refinedUrl);
            if (historyRef.current.length === 2 && historyIndexRef.current === 1) {
              const nextHistory = [historyRef.current[0], refinedUrl];
              historyRef.current = nextHistory;
              setHistory(nextHistory);
            }
          },
        }
      );

      if (uploadSessionRef.current !== sessionToken) return;
      const url = URL.createObjectURL(rawBlob);
      setBgRemovedImageSrc(url);
      addToHistory(url);

    } catch (error) {
      if (uploadSessionRef.current !== sessionToken) return;
      console.error("BG Removal Error:", error);
      let errorMessage = error instanceof Error ? error.message : "AI background removal failed.";
      if (errorMessage.includes('Failed to fetch')) {
        errorMessage = "Network Error: Failed to download AI models. Please check your internet connection and try again.";
      } else if (errorMessage.includes('Resource') && errorMessage.includes('not found')) {
        errorMessage = "AI Model Error: Could not load background removal models. Please refresh and try again.";
      } else if (errorMessage.includes('processing failed')) {
        errorMessage = "AI Processing Error: Background removal failed. Please try again.";
      }
      setProcessingError(errorMessage);
    } finally {
      if (uploadSessionRef.current === sessionToken) {
        setIsProcessing(false);
        setStatusText(''); // Clear status text on completion or error
      }
    }
  };

  const handleResetCutout = () => {
    setBgRemovedImageSrc(null);
    if (croppedImageSrc) {
      addToHistory(croppedImageSrc);
      updateCanvasFromSrc(croppedImageSrc);
    }
  };

  // --- 3. Background Removal ---
  const resizeImage = (src: string, maxDim: number): Promise<Blob> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > maxDim) {
            height *= maxDim / width;
            width = maxDim;
          }
        } else {
          if (height > maxDim) {
            width *= maxDim / height;
            height = maxDim;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(new Blob());
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob((blob) => {
          resolve(blob || new Blob());
        }, 'image/jpeg', 0.8);
      };
      img.onerror = () => resolve(new Blob());
      img.src = src;
    });
  };

  const removeBackground = async () => {
    if (!croppedImageSrc) return;
    await removeBackgroundFromSrc(croppedImageSrc);
  };

  // --- Suit Thumbnail Preloading & Selection Loader ---
  useEffect(() => {
    if (step !== 'edit') return;
    let cancelled = false;
    SUIT_CATALOG.forEach((item) => {
      if (suitThumbs[item.id]) return;
      loadProcessedSuit(item.id, item.src, item.isChromaKey, item.hollowDarkCollar)
        .then((res) => {
          if (cancelled) return;
          setSuitThumbs((prev) => (prev[item.id] ? prev : { ...prev, [item.id]: res.thumbDataUrl }));
        })
        .catch(() => {
          // Ignore thumbnail preload error; fallback displays catalog src
        });
    });
    return () => {
      cancelled = true;
    };
  }, [step]);

  useEffect(() => {
    clearSuitEraseMask();
    setTouchupTarget('photo');
    if (!selectedSuitId) {
      setProcessedSuit(null);
      setIsLoadingSuit(false);
      hasAutoFittedSuitRef.current = false;
      return;
    }

    let cancelled = false;
    setIsLoadingSuit(true);

    const catalogItem = SUIT_CATALOG.find((s) => s.id === selectedSuitId);
    const src = selectedSuitId === 'custom' ? customSuitSrc : catalogItem?.src;
    const forceKey = selectedSuitId === 'custom' ? undefined : catalogItem?.isChromaKey;

    if (!src) {
      setProcessedSuit(null);
      setIsLoadingSuit(false);
      return;
    }

    loadProcessedSuit(selectedSuitId, src, forceKey, catalogItem?.hollowDarkCollar)
      .then(async (loaded) => {
        if (cancelled) return;
        setProcessedSuit(loaded);
        setIsLoadingSuit(false);
        setShowSuitHandles(true);
        if (!hasAutoFittedSuitRef.current) {
          hasAutoFittedSuitRef.current = true;
          let landmarks = suitLandmarksRef.current;
          if (!landmarks && suitLandmarksPromiseRef.current) {
            landmarks = await suitLandmarksPromiseRef.current;
            if (cancelled) return;
          } else if (!landmarks && refinedSubjectCanvasRef.current) {
            landmarks = await analyzeSubjectSuitLandmarks(refinedSubjectCanvasRef.current).catch(() => null);
            if (cancelled) return;
            if (landmarks) suitLandmarksRef.current = landmarks;
          }
          const autoFit = detectAutoSuitPlacement(refinedSubjectCanvasRef.current, loaded, landmarks);
          setSuitTransform((prev) => ({
            ...prev,
            ...autoFit,
          }));
        }
      })
      .catch((err) => {
        console.error('Failed to process suit overlay:', err);
        if (!cancelled) {
          setIsLoadingSuit(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedSuitId, customSuitSrc]);

  const handleAutoFitSuit = async () => {
    if (!processedSuit) return;
    let landmarks = suitLandmarksRef.current;
    if (!landmarks && suitLandmarksPromiseRef.current) {
      landmarks = await suitLandmarksPromiseRef.current;
    }
    if (!landmarks && (refinedSubjectCanvasRef.current || origImgRef.current)) {
      const source = refinedSubjectCanvasRef.current || origImgRef.current;
      if (source) {
        landmarks = await analyzeSubjectSuitLandmarks(source).catch(() => null);
        if (landmarks) suitLandmarksRef.current = landmarks;
      }
    }
    const autoFit = detectAutoSuitPlacement(refinedSubjectCanvasRef.current, processedSuit, landmarks);
    setSuitTransform((prev) => ({
      ...prev,
      ...autoFit,
      flipX: false,
      neckCutOffset: 0,
    }));
  };

  const handleResetSuitAdjustments = () => {
    setSuitTransform({ ...DEFAULT_SUIT_TRANSFORM });
  };

  const openSuitEraseTouchup = (mode: 'erase' | 'restore' = 'erase') => {
    if (!selectedSuitId) return;
    setTouchupTarget('suit');
    setShowSuitInTouchup(true);
    setTouchupTool(mode);
    setBrushMode(mode);
    setActiveEditTool('touchup');
    setIsManualMode(true);
  };

  const nudgeSuit = (dx: number, dy: number) => {
    setSuitTransform((prev) => ({
      ...prev,
      x: Math.max(-45, Math.min(45, Math.round((prev.x + dx) * 10) / 10)),
      y: Math.max(25, Math.min(110, Math.round((prev.y + dy) * 10) / 10)),
    }));
  };

  const startSuitDrag = (
    e: React.PointerEvent,
    mode: SuitDragMode,
    frameW: number,
    frameH: number,
    canvasCssW: number = frameW,
    canvasCssH: number = frameH
  ) => {
    if (!processedSuit || !editFrameRef.current) return;
    if (!e.isPrimary || pinchStateRef.current.active || Date.now() < pinchStateRef.current.cooldownUntil) return;
    e.preventDefault();
    e.stopPropagation();

    const rect = editFrameRef.current.getBoundingClientRect();
    const box = getSuitFrameBox(canvasCssW, canvasCssH, processedSuit, suitTransform);
    const scaleCssX = rect.width / Math.max(1, frameW);
    const scaleCssY = rect.height / Math.max(1, frameH);
    const offsetCssX = ((frameW - canvasCssW) * 0.5) * scaleCssX;
    const offsetCssY = ((frameH - canvasCssH) * 0.5) * scaleCssY;
    const canvasClientW = Math.max(1, canvasCssW * scaleCssX);
    const canvasClientH = Math.max(1, canvasCssH * scaleCssY);
    const anchorClientX = rect.left + offsetCssX + box.anchorX * scaleCssX;
    const anchorClientY = rect.top + offsetCssY + box.anchorY * scaleCssY;

    const dx = e.clientX - anchorClientX;
    const dy = e.clientY - anchorClientY;
    const startDist = Math.max(16, Math.hypot(dx, dy));
    const startAngleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;

    suitDragRef.current = {
      mode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      frameW: canvasClientW,
      frameH: canvasClientH,
      anchorClientX,
      anchorClientY,
      startDist,
      startAngleDeg,
      initial: { ...suitTransform },
    };
    setIsDraggingSuit(true);
  };

  useEffect(() => {
    if (!isDraggingSuit) return;

    const handlePointerMove = (e: PointerEvent) => {
      const drag = suitDragRef.current;
      if (!drag) return;
      e.preventDefault();

      const dxPx = e.clientX - drag.startClientX;
      const dyPx = e.clientY - drag.startClientY;

      if (drag.mode === 'move') {
        let nextX = drag.initial.x + (dxPx / Math.max(1, drag.frameW)) * 100;
        if (Math.abs(nextX) < 0.9) nextX = 0; // Soft magnetic center snap
        const nextY = drag.initial.y + (dyPx / Math.max(1, drag.frameH)) * 100;
        setSuitTransform((prev) => ({
          ...prev,
          x: Math.max(-45, Math.min(45, Math.round(nextX * 10) / 10)),
          y: Math.max(25, Math.min(110, Math.round(nextY * 10) / 10)),
        }));
      } else if (
        drag.mode === 'scale-nw' ||
        drag.mode === 'scale-ne' ||
        drag.mode === 'scale-sw' ||
        drag.mode === 'scale-se'
      ) {
        const curDist = Math.max(16, Math.hypot(e.clientX - drag.anchorClientX, e.clientY - drag.anchorClientY));
        const ratio = curDist / drag.startDist;
        const nextScale = Math.max(0.45, Math.min(1.85, Math.round(drag.initial.scale * ratio * 100) / 100));
        setSuitTransform((prev) => ({ ...prev, scale: nextScale }));
      } else if (drag.mode === 'width-w' || drag.mode === 'width-e') {
        const rad = (-drag.initial.rotation * Math.PI) / 180;
        const localDx = dxPx * Math.cos(rad) - dyPx * Math.sin(rad);
        const signedDx = drag.mode === 'width-e' ? localDx : -localDx;
        const deltaRatio = (signedDx * 2) / Math.max(40, drag.frameW * drag.initial.scale);
        const nextScaleX = Math.max(0.7, Math.min(1.45, Math.round((drag.initial.scaleX + deltaRatio) * 100) / 100));
        setSuitTransform((prev) => ({ ...prev, scaleX: nextScaleX }));
      } else if (drag.mode === 'height-s') {
        const rad = (-drag.initial.rotation * Math.PI) / 180;
        const localDy = dxPx * Math.sin(rad) + dyPx * Math.cos(rad);
        const deltaRatio = localDy / Math.max(40, drag.frameH * 0.55);
        const nextScaleY = Math.max(0.7, Math.min(1.5, Math.round((drag.initial.scaleY + deltaRatio) * 100) / 100));
        setSuitTransform((prev) => ({ ...prev, scaleY: nextScaleY }));
      } else if (drag.mode === 'rotate') {
        const curAngle = (Math.atan2(e.clientY - drag.anchorClientY, e.clientX - drag.anchorClientX) * 180) / Math.PI;
        let diff = curAngle - drag.startAngleDeg;
        while (diff > 180) diff -= 360;
        while (diff < -180) diff += 360;
        let nextRot = drag.initial.rotation + diff;
        if (Math.abs(nextRot) < 1.2) nextRot = 0; // Magnetic snap to 0°
        nextRot = Math.max(-25, Math.min(25, Math.round(nextRot * 2) / 2));
        setSuitTransform((prev) => ({ ...prev, rotation: nextRot }));
      }
    };

    const handlePointerUp = () => {
      suitDragRef.current = null;
      setIsDraggingSuit(false);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: false });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [isDraggingSuit]);

  // --- 4A. Stage 1: Subject Adjustments, Skin Smoothing & Sharpness (Cached Canvas) ---
  useEffect(() => {
    if (isManualMode) return;
    const sourceImage = bgRemovedImageSrc || croppedImageSrc;
    if (!sourceImage) {
      refinedSubjectCanvasRef.current = null;
      setFinalImageSrc(null);
      return;
    }

    let isMounted = true;
    const img = new Image();
    img.onload = () => {
      if (!isMounted) return;
      setIsProcessingFilters(true);

      requestAnimationFrame(() => {
        if (!isMounted) return;

        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = img.width;
        tempCanvas.height = img.height;
        const tempCtx = tempCanvas.getContext('2d', { alpha: true });
        if (!tempCtx) {
          setIsProcessingFilters(false);
          return;
        }

        const b = appliedAdjustments.brightness;
        let c = appliedAdjustments.contrast;
        let s = appliedAdjustments.saturation;

        if (appliedAdjustments.isUltraHD) {
          c += 15;
          s += 20;
        }

        let filterString = `brightness(${b}%) contrast(${c}%) saturate(${s}%)`;
        if (appliedAdjustments.edgeSoftness > 0) {
          const edgeBlur = appliedAdjustments.edgeSoftness / 50;
          filterString += ` drop-shadow(0 0 ${edgeBlur}px rgba(0,0,0,0.15)) blur(${edgeBlur / 2}px)`;
        }

        tempCtx.filter = filterString;
        tempCtx.imageSmoothingEnabled = true;
        tempCtx.imageSmoothingQuality = 'high';
        tempCtx.drawImage(img, 0, 0);
        tempCtx.filter = 'none';

        const finalSharpness = appliedAdjustments.isUltraHD ? (appliedAdjustments.sharpness + 60) : appliedAdjustments.sharpness;
        const smoothnessVal = appliedAdjustments.smoothness;
        const beautyVal = appliedAdjustments.beautyFace;

        if (finalSharpness > 0 || smoothnessVal > 0 || beautyVal > 0) {
          const sw = tempCanvas.width;
          const sh = tempCanvas.height;
          const imageData = tempCtx.getImageData(0, 0, sw, sh);
          const pixels = new Uint32Array(imageData.data.buffer);
          const output = tempCtx.createImageData(sw, sh);
          const dst = new Uint32Array(output.data.buffer);

          const isSkinColor = (r: number, g: number, b: number) => {
            if (r < 60 || g < 40 || b < 20) return false;
            if (r <= g || r <= b) return false;
            if (r - g < 8) return false;
            const max = Math.max(r, g, b);
            const min = Math.min(r, g, b);
            if (max - min < 15) return false;
            return Math.abs(r - g) > 8;
          };

          const amount = finalSharpness / 100;
          const a = amount;
          const b_val = 1 + 4 * a;

          for (let y = 0; y < sh; y++) {
            const offset = y * sw;
            for (let x = 0; x < sw; x++) {
              const i = offset + x;
              const p = pixels[i];
              const alpha = (p >> 24) & 0xff;

              if (alpha === 0) continue;

              if (x === 0 || x === sw - 1 || y === 0 || y === sh - 1) {
                dst[i] = p;
                continue;
              }

              const r_orig = p & 0xff;
              const g_orig = (p >> 8) & 0xff;
              const b_orig = (p >> 16) & 0xff;

              let finalR = r_orig;
              let finalG = g_orig;
              let finalB = b_orig;

              // 1. Smart Bilateral Skin Smoothing & Beautification
              const isSkin = isSkinColor(r_orig, g_orig, b_orig);
              if ((smoothnessVal > 0 || beautyVal > 0) && isSkin && x > 1 && x < sw - 2 && y > 1 && y < sh - 2) {
                let sumR = 0, sumG = 0, sumB = 0, totalWeight = 0;
                const maxStrength = Math.max(smoothnessVal, beautyVal);
                const colorThreshold = 35 + (100 - maxStrength) * 0.45;

                for (let dy = -2; dy <= 2; dy++) {
                  const ny = y + dy;
                  const rowOffset = ny * sw;
                  for (let dx = -2; dx <= 2; dx++) {
                    const nx = x + dx;
                    const np = pixels[rowOffset + nx];
                    const nAlpha = (np >> 24) & 0xff;
                    if (nAlpha === 0) continue;

                    const nr = np & 0xff;
                    const ng = (np >> 8) & 0xff;
                    const nb = (np >> 16) & 0xff;

                    const dist = Math.abs(nr - r_orig) + Math.abs(ng - g_orig) + Math.abs(nb - b_orig);
                    if (dist < colorThreshold) {
                      const spatialDistSq = dy * dy + dx * dx;
                      const weight = 1.0 / (1.0 + spatialDistSq * 0.25);
                      sumR += nr * weight;
                      sumG += ng * weight;
                      sumB += nb * weight;
                      totalWeight += weight;
                    }
                  }
                }

                if (totalWeight > 0) {
                  const smoothedR = sumR / totalWeight;
                  const smoothedG = sumG / totalWeight;
                  const smoothedB = sumB / totalWeight;

                  const blend = maxStrength / 100;
                  finalR = (r_orig * (1 - blend) + smoothedR * blend) | 0;
                  finalG = (g_orig * (1 - blend) + smoothedG * blend) | 0;
                  finalB = (b_orig * (1 - blend) + smoothedB * blend) | 0;
                }

                if (beautyVal > 0) {
                  const beautyFactor = beautyVal / 100;
                  finalR = Math.min(255, finalR * (1.0 + 0.08 * beautyFactor)) | 0;
                  finalG = Math.min(255, finalG * (1.0 + 0.05 * beautyFactor)) | 0;
                  finalB = Math.min(255, finalB * (1.0 + 0.03 * beautyFactor)) | 0;
                }
              }

              // 2. High-precision Laplacian Sharpening (tapered off on boundary pixels to keep cutout edges smooth)
              const edgeTaper = alpha <= 165 ? 0 : alpha >= 245 ? 1 : (alpha - 165) / 80;
              if (finalSharpness > 0 && edgeTaper > 0) {
                const iUp = i - sw;
                const iDown = i + sw;
                const iLeft = i - 1;
                const iRight = i + 1;

                const pUp = pixels[iUp];
                const pDown = pixels[iDown];
                const pLeft = pixels[iLeft];
                const pRight = pixels[iRight];

                const getR = (px: number) => ((px >> 24) & 0xff) === 0 ? r_orig : (px & 0xff);
                const getG = (px: number) => ((px >> 24) & 0xff) === 0 ? g_orig : ((px >> 8) & 0xff);
                const getB = (px: number) => ((px >> 24) & 0xff) === 0 ? b_orig : ((px >> 16) & 0xff);

                const r_sharp = (finalR * b_val - (getR(pUp) + getR(pDown) + getR(pLeft) + getR(pRight)) * a);
                const g_sharp = (finalG * b_val - (getG(pUp) + getG(pDown) + getG(pLeft) + getG(pRight)) * a);
                const b_sharp = (finalB * b_val - (getB(pUp) + getB(pDown) + getB(pLeft) + getB(pRight)) * a);

                const fR = r_sharp < 0 ? 0 : r_sharp > 255 ? 255 : (r_sharp | 0);
                const fG = g_sharp < 0 ? 0 : g_sharp > 255 ? 255 : (g_sharp | 0);
                const fB = b_sharp < 0 ? 0 : b_sharp > 255 ? 255 : (b_sharp | 0);

                const skinWeight = (isSkin ? 0.15 : 1.0) * edgeTaper;
                finalR = (finalR * (1 - skinWeight) + fR * skinWeight) | 0;
                finalG = (finalG * (1 - skinWeight) + fG * skinWeight) | 0;
                finalB = (finalB * (1 - skinWeight) + fB * skinWeight) | 0;
              }

              const finalAlpha = alpha <= 2 ? 0 : alpha;
              dst[i] = finalR | (finalG << 8) | (finalB << 16) | (finalAlpha << 24);
            }
          }
          tempCtx.putImageData(output, 0, 0);
        }

        if (isMounted) {
          refinedSubjectCanvasRef.current = tempCanvas;
          setSubjectVersion((v) => v + 1);
          setIsProcessingFilters(false);
        }
      });
    };
    img.onerror = () => {
      if (isMounted) setFinalImageSrc(sourceImage);
      setIsProcessingFilters(false);
    };
    img.src = sourceImage;
    return () => {
      isMounted = false;
    };
  }, [croppedImageSrc, bgRemovedImageSrc, appliedAdjustments, isManualMode]);

  // --- 4B. Stage 2: Instant Real-Time Compositing (Background + Suit + Subject + Border) ---
  useEffect(() => {
    if (isManualMode) return;
    const subjectCanvas = refinedSubjectCanvasRef.current;
    if (!subjectCanvas) return;

    let isMounted = true;
    const canvas = compositeCanvasRef.current || document.createElement('canvas');
    compositeCanvasRef.current = canvas;
    canvas.width = subjectCanvas.width;
    canvas.height = subjectCanvas.height;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // 1. Background
    if (bgColor === 'custom-image' && customBgImgRef.current) {
      const bgImg = customBgImgRef.current;
      const imgRatio = bgImg.width / Math.max(1, bgImg.height);
      const targetRatio = canvas.width / Math.max(1, canvas.height);
      let drawW = canvas.width, drawH = canvas.height, offsetX = 0, offsetY = 0;
      if (imgRatio > targetRatio) {
        drawH = canvas.height;
        drawW = canvas.height * imgRatio;
        offsetX = (canvas.width - drawW) / 2;
      } else {
        drawW = canvas.width;
        drawH = canvas.width / imgRatio;
        offsetY = (canvas.height - drawH) / 2;
      }
      ctx.drawImage(bgImg, offsetX, offsetY, drawW, drawH);
    } else if (bgColor !== 'transparent') {
      ctx.fillStyle = bgColor === 'custom' ? customColor : bgColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    // 2. Subject + Formal Suit (rear collar behind neck + optional old-shoulder mask + front tailored suit + manual suit touchup mask)
    compositeSubjectWithSuit(
      ctx,
      canvas.width,
      canvas.height,
      subjectCanvas,
      processedSuit,
      suitTransform,
      Boolean(bgRemovedImageSrc),
      suitEraseMaskRef.current
    );

    // 3. Keep Stage 2 composite canvas borderless so stepped DPI exports never blur the crisp #000000 frame
    // (Live Edit & Manual Touchup previews render the crisp #000000 frame overlay at exact CSS pixels,
    //  and single/sheet/PDF exports draw exact integer #000000 borders after final scaling.)

    // 4. Blit immediately to live Edit preview canvas for smooth 60fps suit adjustment
    const liveCanvas = editLiveCanvasRef.current;
    if (liveCanvas) {
      if (liveCanvas.width !== canvas.width || liveCanvas.height !== canvas.height) {
        liveCanvas.width = canvas.width;
        liveCanvas.height = canvas.height;
      }
      const liveCtx = liveCanvas.getContext('2d');
      if (liveCtx) {
        liveCtx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
        liveCtx.drawImage(canvas, 0, 0);
      }
    }

    // 5. Bake full-resolution PNG blob for Print / PDF / JPG / Single export (debounced while actively dragging)
    const blobDelay = isDraggingSuit ? 120 : 0;
    const blobTimer = setTimeout(() => {
      if (!isMounted) return;
      canvas.toBlob((blob) => {
        if (blob && isMounted) {
          const url = URL.createObjectURL(blob);
          const prevUrl = lastFinalBlobUrlRef.current;
          lastFinalBlobUrlRef.current = url;
          setFinalImageSrc(url);
          if (prevUrl) {
            setTimeout(() => URL.revokeObjectURL(prevUrl), 1500);
          }
        }
      }, 'image/png');
    }, blobDelay);

    return () => {
      isMounted = false;
      clearTimeout(blobTimer);
    };
  }, [
    subjectVersion,
    bgColor,
    customColor,
    customBgImage,
    processedSuit,
    suitTransform,
    suitMaskVersion,
    bgRemovedImageSrc,
    isManualMode,
    isDraggingSuit,
    step,
  ]);

  useEffect(() => {
    if (!finalImageSrc) {
      setPrintImageElement(null);
      directPrintTileKeyRef.current = '';
      directPrintTileImgRef.current = null;
      if (lastDirectPrintBlobUrlRef.current) {
        URL.revokeObjectURL(lastDirectPrintBlobUrlRef.current);
        lastDirectPrintBlobUrlRef.current = null;
      }
      setDirectPrintTileSrc(null);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      setPrintImageElement(img);
    };
    img.src = finalImageSrc;

    return () => {
      cancelled = true;
    };
  }, [finalImageSrc]);

  // --- Physical DPI & Exact Print Layout Helpers ---
  const dataURLtoBytes = (dataurl: string): { bytes: Uint8Array; mime: string } => {
    if (!dataurl || typeof dataurl !== 'string') return { bytes: new Uint8Array(0), mime: 'image/png' };
    const arr = dataurl.split(',');
    if (arr.length < 2) return { bytes: new Uint8Array(0), mime: 'image/png' };
    const mime = arr[0].match(/:(.*?);/)?.[1] || 'image/png';
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    return { bytes: u8arr, mime };
  };

  const injectJpegDpiBytes = (bytes: Uint8Array, targetDpi: number): Uint8Array => {
    const safeDpi = Math.max(72, Math.min(2400, Math.round(targetDpi)));
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;

    // Check existing JFIF APP0 marker right after SOI
    if (
      bytes.length >= 18 &&
      bytes[2] === 0xff &&
      bytes[3] === 0xe0 &&
      bytes[6] === 0x4a && // 'J'
      bytes[7] === 0x46 && // 'F'
      bytes[8] === 0x49 && // 'I'
      bytes[9] === 0x46 && // 'F'
      bytes[10] === 0x00
    ) {
      const patched = new Uint8Array(bytes);
      patched[13] = 1; // units = pixels per inch
      patched[14] = (safeDpi >> 8) & 0xff;
      patched[15] = safeDpi & 0xff;
      patched[16] = (safeDpi >> 8) & 0xff;
      patched[17] = safeDpi & 0xff;
      return patched;
    }

    // Splice fresh JFIF APP0 segment after SOI (0xFF 0xD8)
    const app0 = new Uint8Array([
      0xff, 0xe0, 0x00, 0x10,
      0x4a, 0x46, 0x49, 0x46, 0x00,
      0x01, 0x01,
      0x01,
      (safeDpi >> 8) & 0xff, safeDpi & 0xff,
      (safeDpi >> 8) & 0xff, safeDpi & 0xff,
      0x00, 0x00,
    ]);
    const out = new Uint8Array(bytes.length + app0.length);
    out.set(bytes.slice(0, 2), 0);
    out.set(app0, 2);
    out.set(bytes.slice(2), 2 + app0.length);
    return out;
  };

  const crc32 = (data: Uint8Array): number => {
    let c = 0xffffffff;
    for (let i = 0; i < data.length; i++) {
      c ^= data[i];
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
    }
    return (c ^ 0xffffffff) >>> 0;
  };

  const injectPngDpiBytes = (bytes: Uint8Array, targetDpi: number): Uint8Array => {
    const safeDpi = Math.max(72, Math.min(2400, Math.round(targetDpi)));
    // Verify PNG signature + IHDR chunk minimum size (8 + 25 = 33)
    if (
      bytes.length < 33 ||
      bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47
    ) {
      return bytes;
    }
    const ihdrLength = ((bytes[8] << 24) | (bytes[9] << 16) | (bytes[10] << 8) | bytes[11]) >>> 0;
    const insertPos = 8 + 4 + 4 + ihdrLength + 4;
    if (insertPos > bytes.length) return bytes;

    const ppm = Math.round(safeDpi / 0.0254);
    const chunk = new Uint8Array(21);
    // Chunk length = 9
    chunk[0] = 0; chunk[1] = 0; chunk[2] = 0; chunk[3] = 9;
    // Type = 'pHYs'
    chunk[4] = 0x70; chunk[5] = 0x48; chunk[6] = 0x59; chunk[7] = 0x73;
    // Pixels per unit X (big-endian uint32)
    chunk[8] = (ppm >>> 24) & 0xff;
    chunk[9] = (ppm >>> 16) & 0xff;
    chunk[10] = (ppm >>> 8) & 0xff;
    chunk[11] = ppm & 0xff;
    // Pixels per unit Y (big-endian uint32)
    chunk[12] = (ppm >>> 24) & 0xff;
    chunk[13] = (ppm >>> 16) & 0xff;
    chunk[14] = (ppm >>> 8) & 0xff;
    chunk[15] = ppm & 0xff;
    // Unit specifier = 1 (meter)
    chunk[16] = 1;

    const crc = crc32(chunk.slice(4, 17));
    chunk[17] = (crc >>> 24) & 0xff;
    chunk[18] = (crc >>> 16) & 0xff;
    chunk[19] = (crc >>> 8) & 0xff;
    chunk[20] = crc & 0xff;

    const out = new Uint8Array(bytes.length + chunk.length);
    out.set(bytes.slice(0, insertPos), 0);
    out.set(chunk, insertPos);
    out.set(bytes.slice(insertPos), insertPos + chunk.length);
    return out;
  };

  const computePrintLayout = (activePaper = paperSize) => {
    const targetPreset = selectedPreset.id === 'free' ? PRESETS[1] : selectedPreset;
    const isHorizontal = false;
    const baseW = isHorizontal ? targetPreset.height : targetPreset.width;
    const baseH = isHorizontal ? targetPreset.width : targetPreset.height;

    const buildRowWiseTopAlignedSlots = (
      rowCounts: number[],
      maxCols: number,
      maxRows: number,
      sheetWidthMm: number,
      sheetHeightMm: number,
      photoWidthMm: number,
      photoHeightMm: number,
      gapMm: number,
      preferredTopMm = 4
    ) => {
      const maxPhotos = Math.max(0, maxCols * maxRows);
      const activeRows = rowCounts
        .slice(0, maxRows)
        .map((n) => Math.max(0, Math.min(maxCols, Math.round(n))))
        .filter((n) => n > 0);

      const photoCount = activeRows.reduce((sum, n) => sum + n, 0);
      if (photoCount === 0 || maxCols <= 0 || maxRows <= 0) {
        return {
          slots: [] as Array<{ xMm: number; yMm: number }>,
          startXMm: 0,
          startYMm: 0,
          usedCols: 0,
          usedRows: 0,
          usedBottomMm: 0,
          maxPhotos,
          photoCount: 0,
        };
      }

      const usedRows = activeRows.length;
      const usedCols = Math.max(...activeRows);
      const widestRowW = usedCols * photoWidthMm + Math.max(0, usedCols - 1) * gapMm;
      const activeGridH = usedRows * photoHeightMm + Math.max(0, usedRows - 1) * gapMm;
      // Strictly anchored to TOP area of page (never centered vertically),
      // with every row horizontally centered across the sheet width (never stuck on left or right side).
      const startXMm = (sheetWidthMm - widestRowW) / 2;
      const slackY = Math.max(0, sheetHeightMm - activeGridH);
      const startYMm = Math.min(preferredTopMm, slackY / 2);

      const slots: Array<{ xMm: number; yMm: number }> = [];
      activeRows.forEach((rowLen, r) => {
        const rowW = rowLen * photoWidthMm + Math.max(0, rowLen - 1) * gapMm;
        const rowStartX = (sheetWidthMm - rowW) / 2;
        const yMm = startYMm + r * (photoHeightMm + gapMm);
        for (let c = 0; c < rowLen; c++) {
          slots.push({
            xMm: rowStartX + c * (photoWidthMm + gapMm),
            yMm,
          });
        }
      });

      const usedBottomMm = startYMm + activeGridH;
      return { slots, startXMm, startYMm, usedCols, usedRows, usedBottomMm, maxPhotos, photoCount };
    };

    const buildTopAlignedSlots = (
      cols: number,
      rows: number,
      requestedCount: number,
      sheetWidthMm: number,
      sheetHeightMm: number,
      photoWidthMm: number,
      photoHeightMm: number,
      gapMm: number,
      preferredTopMm = 4
    ) => {
      const maxPhotos = Math.max(0, cols * rows);
      const count = Math.max(0, Math.min(maxPhotos, requestedCount));
      const rowCounts: number[] = [];
      let remaining = count;
      for (let r = 0; r < rows && remaining > 0; r++) {
        const take = Math.min(cols, remaining);
        rowCounts.push(take);
        remaining -= take;
      }
      return buildRowWiseTopAlignedSlots(
        rowCounts,
        cols,
        rows,
        sheetWidthMm,
        sheetHeightMm,
        photoWidthMm,
        photoHeightMm,
        gapMm,
        preferredTopMm
      );
    };

    if (activePaper.id === 'single') {
      return {
        isSingle: true,
        sheetWidthMm: baseW,
        sheetHeightMm: baseH,
        photoWidthMm: baseW,
        photoHeightMm: baseH,
        origPhotoWidthMm: targetPreset.width,
        origPhotoHeightMm: targetPreset.height,
        gapMm: 0,
        cols: 1,
        rows: 1,
        maxPhotos: 1,
        photoCount: 1,
        startXMm: 0,
        startYMm: 0,
        usedBottomMm: baseH,
        slots: [{ xMm: 0, yMm: 0 }],
        isHorizontal,
        isScaledDown: false,
        isValid: true,
      };
    }

    let sheetWidthMm = activePaper.id === 'custom' ? Math.max(10, Number(customPaper.width) || 0) : activePaper.width;
    let sheetHeightMm = activePaper.id === 'custom' ? Math.max(10, Number(customPaper.height) || 0) : activePaper.height;

    if (activePaper.id === 'a5') {
      // A5 = Half A4 (210 x 148 mm) -> fixed 2 rows x 6 photos (6 + 6 = 12), top-aligned
      sheetWidthMm = 210;
      sheetHeightMm = 148;
      const cols = 6;
      const rows = 2;
      const gapMm = 1.2;
      const outerMarginX = 2.4;
      const outerMarginY = 4;
      const maxFitW = (sheetWidthMm - 2 * outerMarginX - (cols - 1) * gapMm) / cols;
      const maxFitH = (sheetHeightMm - 2 * outerMarginY - (rows - 1) * gapMm) / rows;
      const scale = Math.min(1, maxFitW / baseW, maxFitH / baseH);
      const photoWidthMm = baseW * scale;
      const photoHeightMm = baseH * scale;
      const origPhotoWidthMm = targetPreset.width * scale;
      const origPhotoHeightMm = targetPreset.height * scale;
      const placed = buildTopAlignedSlots(
        cols,
        rows,
        cols * rows,
        sheetWidthMm,
        sheetHeightMm,
        photoWidthMm,
        photoHeightMm,
        gapMm,
        outerMarginY
      );
      return {
        isSingle: false,
        sheetWidthMm,
        sheetHeightMm,
        photoWidthMm,
        photoHeightMm,
        origPhotoWidthMm,
        origPhotoHeightMm,
        gapMm,
        cols,
        rows,
        maxPhotos: placed.maxPhotos,
        photoCount: placed.photoCount,
        startXMm: placed.startXMm,
        startYMm: placed.startYMm,
        usedBottomMm: placed.usedBottomMm,
        slots: placed.slots,
        isHorizontal,
        isScaledDown: scale < 0.999,
        isValid: photoWidthMm > 0 && photoHeightMm > 0 && placed.photoCount > 0,
      };
    }

    if (activePaper.id === 'custom-grid') {
      // Anchor Custom Grid on A4 sheet (210 x 297 mm) strictly at the TOP area to avoid paper waste
      sheetWidthMm = 210;
      sheetHeightMm = 297;
      const cols = Math.max(0, Math.min(20, Math.round(customGrid.cols)));
      const rows = Math.max(0, Math.min(20, Math.round(customGrid.rows)));
      if (cols === 0 || rows === 0) {
        return {
          isSingle: false,
          sheetWidthMm,
          sheetHeightMm,
          photoWidthMm: 0,
          photoHeightMm: 0,
          origPhotoWidthMm: 0,
          origPhotoHeightMm: 0,
          gapMm: 1.5,
          cols,
          rows,
          maxPhotos: 0,
          photoCount: 0,
          startXMm: 4,
          startYMm: 4,
          usedBottomMm: 4,
          slots: [],
          isHorizontal,
          isScaledDown: false,
          isValid: false,
        };
      }
      const gapMm = 1.5;
      const padX = 4;
      const padY = 4;
      const maxFitW = (sheetWidthMm - 2 * padX - (cols - 1) * gapMm) / cols;
      const maxFitH = (sheetHeightMm - 2 * padY - (rows - 1) * gapMm) / rows;
      const scale = Math.min(1, maxFitW / baseW, maxFitH / baseH);
      const photoWidthMm = baseW * scale;
      const photoHeightMm = baseH * scale;
      const origPhotoWidthMm = targetPreset.width * scale;
      const origPhotoHeightMm = targetPreset.height * scale;
      const placed = buildTopAlignedSlots(
        cols,
        rows,
        cols * rows,
        sheetWidthMm,
        sheetHeightMm,
        photoWidthMm,
        photoHeightMm,
        gapMm,
        padY
      );
      return {
        isSingle: false,
        sheetWidthMm,
        sheetHeightMm,
        photoWidthMm,
        photoHeightMm,
        origPhotoWidthMm,
        origPhotoHeightMm,
        gapMm,
        cols,
        rows,
        maxPhotos: placed.maxPhotos,
        photoCount: placed.photoCount,
        startXMm: placed.startXMm,
        startYMm: placed.startYMm,
        usedBottomMm: placed.usedBottomMm,
        slots: placed.slots,
        isHorizontal,
        isScaledDown: scale < 0.999,
        isValid: photoWidthMm > 0 && photoHeightMm > 0 && placed.photoCount > 0,
      };
    }

    // Standard sheets (A4, 4x6, 5x7, Custom Size): exact true physical passport dimensions,
    // strictly starting from the TOP area of the page in both vertical and horizontal orientations
    const gapMm = 2;
    const edgePadMm = 3;
    const usableW = Math.max(0, sheetWidthMm - 2 * edgePadMm);
    const usableH = Math.max(0, sheetHeightMm - 2 * edgePadMm);
    let cols = Math.max(0, Math.floor((usableW + gapMm + 0.001) / (baseW + gapMm)));
    let rows = Math.max(0, Math.floor((usableH + gapMm + 0.001) / (baseH + gapMm)));

    if (cols === 0 && sheetWidthMm >= baseW + 2) {
      cols = Math.max(0, Math.floor((sheetWidthMm - 2 + gapMm + 0.001) / (baseW + gapMm)));
    }
    if (rows === 0 && sheetHeightMm >= baseH + 2) {
      rows = Math.max(0, Math.floor((sheetHeightMm - 2 + gapMm + 0.001) / (baseH + gapMm)));
    }

    const maxPhotos = cols * rows;
    const placed = buildTopAlignedSlots(
      cols,
      rows,
      maxPhotos,
      sheetWidthMm,
      sheetHeightMm,
      baseW,
      baseH,
      gapMm,
      4
    );

    return {
      isSingle: false,
      sheetWidthMm,
      sheetHeightMm,
      photoWidthMm: baseW,
      photoHeightMm: baseH,
      origPhotoWidthMm: targetPreset.width,
      origPhotoHeightMm: targetPreset.height,
      gapMm,
      cols,
      rows,
      maxPhotos: placed.maxPhotos,
      photoCount: placed.photoCount,
      startXMm: placed.startXMm,
      startYMm: placed.startYMm,
      usedBottomMm: placed.usedBottomMm,
      slots: placed.slots,
      isHorizontal,
      isScaledDown: false,
      isValid: cols > 0 && rows > 0 && placed.photoCount > 0,
    };
  };

  const getExportFrameBorderPx = (targetWidthPx: number, thicknessPx: number) =>
    Math.max(1, Math.round(thicknessPx * Math.max(1, targetWidthPx / 280)));

  const drawSolidFrameBorder = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    borderPx: number,
  ) => {
    const t = Math.max(1, Math.min(Math.floor(Math.min(width, height) / 4), Math.round(borderPx)));
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, t);
    ctx.fillRect(0, height - t, width, t);
    ctx.fillRect(0, t, t, Math.max(0, height - 2 * t));
    ctx.fillRect(width - t, t, t, Math.max(0, height - 2 * t));
    ctx.restore();
  };

  const createHdTileCanvas = (
    origPhotoWidthMm: number,
    origPhotoHeightMm: number,
    isHorizontal: boolean,
    targetDpi: number,
    fillWhiteBg = false,
    sourceElOverride?: HTMLCanvasElement | HTMLImageElement | null
  ): HTMLCanvasElement | null => {
    const srcEl = sourceElOverride || printImageElement;
    if (!srcEl) return null;

    const srcW = srcEl instanceof HTMLImageElement ? (srcEl.naturalWidth || srcEl.width) : srcEl.width;
    const srcH = srcEl instanceof HTMLImageElement ? (srcEl.naturalHeight || srcEl.height) : srcEl.height;
    if (srcW <= 0 || srcH <= 0) return null;

    const effectiveTileDpi = Math.max(72, Math.round(targetDpi));
    const origWPx = Math.max(1, Math.round((origPhotoWidthMm / 25.4) * effectiveTileDpi));
    const origHPx = Math.max(1, Math.round((origPhotoHeightMm / 25.4) * effectiveTileDpi));

    // Render upright tile at exact selected DPI using stepped high-quality resampling (zero single-pass blur)
    const uprightCanvas = document.createElement('canvas');
    drawSteppedHighQuality(srcEl, uprightCanvas, origWPx, origHPx);

    let finalTile = uprightCanvas;
    if (fillWhiteBg) {
      const solidCanvas = document.createElement('canvas');
      solidCanvas.width = origWPx;
      solidCanvas.height = origHPx;
      const sCtx = solidCanvas.getContext('2d');
      if (sCtx) {
        sCtx.fillStyle = '#ffffff';
        sCtx.fillRect(0, 0, origWPx, origHPx);
        sCtx.drawImage(uprightCanvas, 0, 0);
        finalTile = solidCanvas;
      }
    }

    if (hasBorder) {
      const borderCtx = finalTile.getContext('2d');
      if (borderCtx) {
        drawSolidFrameBorder(
          borderCtx,
          finalTile.width,
          finalTile.height,
          getExportFrameBorderPx(finalTile.width, borderThickness),
        );
      }
    }

    if (!isHorizontal) {
      return finalTile;
    }

    // Exact 90° pixel-to-pixel clockwise rotation (no odd-dimension 0.5px center-offset blur)
    const rotCanvas = document.createElement('canvas');
    rotCanvas.width = finalTile.height;
    rotCanvas.height = finalTile.width;
    const rCtx = rotCanvas.getContext('2d');
    if (!rCtx) return null;
    if (fillWhiteBg) {
      rCtx.fillStyle = '#ffffff';
      rCtx.fillRect(0, 0, rotCanvas.width, rotCanvas.height);
    }
    rCtx.imageSmoothingEnabled = false;
    rCtx.translate(rotCanvas.width, 0);
    rCtx.rotate(Math.PI / 2);
    rCtx.drawImage(finalTile, 0, 0);
    return rotCanvas;
  };

  const createTileDataUrl = (
    _photoWidthMm: number,
    _photoHeightMm: number,
    origPhotoWidthMm: number,
    origPhotoHeightMm: number,
    isHorizontal: boolean
  ): string | null => {
    // Produce lossless PNG strictly at the user-selected DPI
    const selectedDpi = Math.max(72, Math.round(dpi));
    const tileCanvas = createHdTileCanvas(
      origPhotoWidthMm,
      origPhotoHeightMm,
      isHorizontal,
      selectedDpi,
      bgColor !== 'transparent'
    );
    if (!tileCanvas) return null;
    return tileCanvas.toDataURL('image/png');
  };

  const currentDirectPrintKey = `${finalImageSrc || ''}|${dpi}|${paperSize.id}|${customPaper.width}x${customPaper.height}|${customGrid.cols}x${customGrid.rows}|${selectedPreset.id}|${printOrientation}|${bgColor}|${hasBorder}|${borderThickness}`;

  useEffect(() => {
    if (step !== 'print' || !printImageElement || !finalImageSrc) return;
    const layout = computePrintLayout();
    if (!layout.isValid) return;

    let cancelled = false;
    const key = currentDirectPrintKey;
    const selectedDpi = Math.max(72, Math.round(dpi));
    const tileCanvas = createHdTileCanvas(
      layout.origPhotoWidthMm,
      layout.origPhotoHeightMm,
      layout.isHorizontal,
      selectedDpi,
      bgColor !== 'transparent'
    );
    if (!tileCanvas) return;

    tileCanvas.toBlob((blob) => {
      if (!blob || cancelled) return;
      const tileUrl = URL.createObjectURL(blob);
      const preImg = new Image();
      preImg.onload = () => {
        if (cancelled) {
          URL.revokeObjectURL(tileUrl);
          return;
        }
        const prevUrl = lastDirectPrintBlobUrlRef.current;
        lastDirectPrintBlobUrlRef.current = tileUrl;
        directPrintTileImgRef.current = preImg;
        directPrintTileKeyRef.current = key;
        setDirectPrintTileSrc(tileUrl);
        if (prevUrl && prevUrl !== tileUrl) {
          setTimeout(() => URL.revokeObjectURL(prevUrl), 1500);
        }
      };
      preImg.onerror = () => {
        URL.revokeObjectURL(tileUrl);
      };
      preImg.src = tileUrl;
    }, 'image/png');

    return () => {
      cancelled = true;
    };
  }, [step, printImageElement, currentDirectPrintKey]);

  const getLatestExportSourceElement = (): HTMLCanvasElement | HTMLImageElement | null => {
    // Determine the freshest source canvas/image so downloading during Manual Touchup
    // or right after adjusting a suit always includes the latest touchup + suit + suit mask
    if (isManualMode && workCanvasRef.current && workCanvasRef.current.width > 0) {
      const work = workCanvasRef.current;
      const subj = document.createElement('canvas');
      subj.width = work.width;
      subj.height = work.height;
      const sCtx = subj.getContext('2d');
      if (sCtx) {
        sCtx.filter = `brightness(${brightness}%) contrast(${contrast + (isUltraHD ? 15 : 0)}%) saturate(${saturation + (isUltraHD ? 20 : 0)}%)`;
        sCtx.drawImage(work, 0, 0);
      }

      const comp = document.createElement('canvas');
      comp.width = work.width;
      comp.height = work.height;
      const cCtx = comp.getContext('2d', { alpha: true });
      if (cCtx) {
        if (bgColor === 'custom-image' && customBgImgRef.current) {
          const bgImg = customBgImgRef.current;
          const imgRatio = bgImg.width / Math.max(1, bgImg.height);
          const targetRatio = comp.width / Math.max(1, comp.height);
          let drawW = comp.width, drawH = comp.height, offsetX = 0, offsetY = 0;
          if (imgRatio > targetRatio) {
            drawH = comp.height;
            drawW = comp.height * imgRatio;
            offsetX = (comp.width - drawW) / 2;
          } else {
            drawW = comp.width;
            drawH = comp.width / imgRatio;
            offsetY = (comp.height - drawH) / 2;
          }
          cCtx.drawImage(bgImg, offsetX, offsetY, drawW, drawH);
        } else if (bgColor !== 'transparent') {
          cCtx.fillStyle = bgColor === 'custom' ? customColor : bgColor;
          cCtx.fillRect(0, 0, comp.width, comp.height);
        }

        compositeSubjectWithSuit(
          cCtx,
          comp.width,
          comp.height,
          subj,
          processedSuit,
          suitTransform,
          Boolean(bgRemovedImageSrc),
          suitEraseMaskRef.current
        );

        return comp;
      }
    }
    if (compositeCanvasRef.current && compositeCanvasRef.current.width > 0) {
      return compositeCanvasRef.current;
    }
    if (printImageElement) {
      return printImageElement;
    }
    return null;
  };

  const handleDownloadSinglePhoto = () => {
    setPrintError(null);
    const sourceEl = getLatestExportSourceElement();
    if (!sourceEl) return;

    const exportDpi = Math.max(72, Math.round(dpi));
    const outCanvas = document.createElement('canvas');
    if (selectedPreset.id !== 'free') {
      const photoWidth = Math.max(1, Math.round((selectedPreset.width / 25.4) * exportDpi));
      const photoHeight = Math.max(1, Math.round((selectedPreset.height / 25.4) * exportDpi));
      drawSteppedHighQuality(sourceEl, outCanvas, photoWidth, photoHeight);
    } else if (sourceEl instanceof HTMLCanvasElement) {
      outCanvas.width = sourceEl.width;
      outCanvas.height = sourceEl.height;
      const copyCtx = outCanvas.getContext('2d');
      if (copyCtx) {
        copyCtx.drawImage(sourceEl, 0, 0);
      }
    } else {
      const srcW = sourceEl.naturalWidth || sourceEl.width;
      const srcH = sourceEl.naturalHeight || sourceEl.height;
      drawSteppedHighQuality(sourceEl, outCanvas, srcW, srcH);
    }

    if (hasBorder) {
      const outCtx = outCanvas.getContext('2d');
      if (outCtx) {
        drawSolidFrameBorder(
          outCtx,
          outCanvas.width,
          outCanvas.height,
          getExportFrameBorderPx(outCanvas.width, borderThickness),
        );
      }
    }

    const rawPngUrl = outCanvas.toDataURL('image/png');

    const { bytes, mime } = dataURLtoBytes(rawPngUrl);
    const dpiBytes = mime === 'image/png' ? injectPngDpiBytes(bytes, exportDpi) : bytes;
    const blob = new Blob([dpiBytes as BlobPart], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `passport-photo-${exportDpi}dpi-${Date.now()}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const renderSheetCanvas = (activePaper = paperSize) => {
    const sourceEl = getLatestExportSourceElement();
    if (!sourceEl) return null;
    const layout = computePrintLayout(activePaper);
    if (!layout.isValid) {
      setPrintError('Paper size is too small for even one photo at this preset size.');
      return null;
    }
    setPrintError(null);

    // Honor exact user-selected DPI while staying safely within browser canvas limits on giant custom sheets
    const desiredDpi = Math.max(72, Math.round(dpi));
    const rawW = (layout.sheetWidthMm / 25.4) * desiredDpi;
    const rawH = (layout.sheetHeightMm / 25.4) * desiredDpi;
    const MAX_SHEET_PIXELS = 36_000_000;
    const effectiveDpi =
      rawW * rawH > MAX_SHEET_PIXELS
        ? Math.max(72, Math.floor(desiredDpi * Math.sqrt(MAX_SHEET_PIXELS / (rawW * rawH))))
        : desiredDpi;

    const mmToPx = (mm: number) => (mm / 25.4) * effectiveDpi;
    const sheetWidth = Math.max(1, Math.round(mmToPx(layout.sheetWidthMm)));
    const sheetHeight = Math.max(1, Math.round(mmToPx(layout.sheetHeightMm)));
    const photoWidth = Math.max(1, Math.round(mmToPx(layout.photoWidthMm)));
    const photoHeight = Math.max(1, Math.round(mmToPx(layout.photoHeightMm)));
    const gapPx = mmToPx(layout.gapMm);

    // Build ONE stepped-high-quality master tile at exact selected DPI and stamp it pixel-aligned onto every slot
    const masterTile = createHdTileCanvas(
      layout.origPhotoWidthMm,
      layout.origPhotoHeightMm,
      layout.isHorizontal,
      effectiveDpi,
      true,
      sourceEl
    );
    if (!masterTile) return null;

    const canvas = document.createElement('canvas');
    canvas.width = sheetWidth;
    canvas.height = sheetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sheetWidth, sheetHeight);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    for (const slot of layout.slots) {
      const x = Math.round(mmToPx(slot.xMm));
      const y = Math.round(mmToPx(slot.yMm));
      ctx.drawImage(masterTile, x, y, photoWidth, photoHeight);

      if (hasCutLines) {
        ctx.strokeStyle = '#9ca3af';
        ctx.lineWidth = Math.max(1, Math.round(effectiveDpi / 180));
        const dashLen = Math.max(6, Math.round(effectiveDpi / 16));
        ctx.setLineDash([dashLen, dashLen]);
        ctx.strokeRect(
          x - gapPx / 2,
          y - gapPx / 2,
          photoWidth + gapPx,
          photoHeight + gapPx
        );
        ctx.setLineDash([]);
      }
    }

    return { canvas, layout, effectiveDpi };
  };

  // --- 5. Generate Print Sheet Layout (PNG or JPG with embedded physical DPI) ---
  const handleDownloadSheet = (format: 'png' | 'jpg') => {
    const targetPaper = paperSize.id === 'single' ? PAPER_SIZES[1] : paperSize;
    const rendered = renderSheetCanvas(targetPaper);
    if (!rendered) return;

    setSheetDownloadFormat(format);
    setIsSheetDownloadMenuOpen(false);

    const mime = format === 'png' ? 'image/png' : 'image/jpeg';
    const dataUrl = format === 'png'
      ? rendered.canvas.toDataURL('image/png')
      : rendered.canvas.toDataURL('image/jpeg', 1.0);
    const { bytes } = dataURLtoBytes(dataUrl);
    const dpiBytes = format === 'png'
      ? injectPngDpiBytes(bytes, rendered.effectiveDpi)
      : injectJpegDpiBytes(bytes, rendered.effectiveDpi);
    const blob = new Blob([dpiBytes as BlobPart], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `passport-sheet-${targetPaper.id}-${rendered.effectiveDpi}dpi.${format}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownload = (formatOverride?: 'png' | 'jpg') => {
    if (formatOverride) {
      handleDownloadSheet(formatOverride);
      return;
    }
    if (!finalImageSrc && !getLatestExportSourceElement()) return;
    if (paperSize.id === 'single') {
      handleDownloadSinglePhoto();
      return;
    }
    handleDownloadSheet(sheetDownloadFormat);
  };

  // --- 6. Exact-Size Lossless Vector PDF Download at Selected DPI ---
  const handleDownloadPdf = () => {
    if (!finalImageSrc || !printImageElement) return;
    const layout = computePrintLayout();
    if (!layout.isValid) {
      setPrintError('Paper size is too small for even one photo at this preset size.');
      return;
    }
    setPrintError(null);

    const selectedDpi = Math.max(72, Math.round(dpi));
    // Lossless PNG tile at exact selected DPI, embedded ONCE via shared jsPDF alias
    const tileDataUrl = createTileDataUrl(
      layout.photoWidthMm,
      layout.photoHeightMm,
      layout.origPhotoWidthMm,
      layout.origPhotoHeightMm,
      layout.isHorizontal
    );
    if (!tileDataUrl) return;

    // For single photo PDF, place at exact mm size centered at the TOP of A4 to avoid paper waste
    const pageW = layout.isSingle ? 210 : layout.sheetWidthMm;
    const pageH = layout.isSingle ? 297 : layout.sheetHeightMm;

    const pdf = new jsPDF({
      orientation: pageW >= pageH ? 'landscape' : 'portrait',
      unit: 'mm',
      format: [pageW, pageH],
      compress: true,
    });

    const pdfSlots = layout.isSingle
      ? [{ xMm: (pageW - layout.photoWidthMm) / 2, yMm: 5 }]
      : layout.slots;

    const origWPx = Math.max(1, Math.round((layout.origPhotoWidthMm / 25.4) * selectedDpi));
    const frameMm = hasBorder
      ? (getExportFrameBorderPx(origWPx, borderThickness) / selectedDpi) * 25.4
      : 0;

    for (const slot of pdfSlots) {
      const x = slot.xMm;
      const y = slot.yMm;
      pdf.addImage(
        tileDataUrl,
        'PNG',
        x,
        y,
        layout.photoWidthMm,
        layout.photoHeightMm,
        'passport-hd-tile',
        'NONE'
      );

      if (hasBorder && frameMm > 0) {
        pdf.setDrawColor(0, 0, 0);
        pdf.setLineDashPattern([], 0);
        pdf.setLineWidth(frameMm);
        pdf.rect(
          x + frameMm / 2,
          y + frameMm / 2,
          Math.max(0.1, layout.photoWidthMm - frameMm),
          Math.max(0.1, layout.photoHeightMm - frameMm)
        );
      }

      if (hasCutLines && !layout.isSingle) {
        pdf.setDrawColor(160, 160, 160);
        pdf.setLineWidth(0.2);
        pdf.setLineDashPattern([1.5, 1.5], 0);
        pdf.rect(
          x - layout.gapMm / 2,
          y - layout.gapMm / 2,
          layout.photoWidthMm + layout.gapMm,
          layout.photoHeightMm + layout.gapMm
        );
      }
    }

    pdf.save(`passport-print-${paperSize.id}-${selectedDpi}dpi-${Math.round(layout.photoWidthMm)}x${Math.round(layout.photoHeightMm)}mm.pdf`);
  };

  // --- 7. Direct Browser Print (Native Lossless Exact-DPI <img> + Vector Cut Lines + Sandbox PDF Fallback) ---
  const handlePrintSheet = () => {
    if (!finalImageSrc || !printImageElement) {
      setPrintError('Photo is still preparing. Please wait a moment and try Print again.');
      return;
    }
    const layout = computePrintLayout();
    if (!layout.isValid) {
      setPrintError('Paper size is too small for even one photo at this preset size.');
      return;
    }
    setPrintError(null);
    setPrintNotice(null);

    // For single photo, print on A4 at exact physical mm so printer never enlarges it to full page
    const pageW = layout.isSingle ? 210 : layout.sheetWidthMm;
    const pageH = layout.isSingle ? 297 : layout.sheetHeightMm;

    // Use pre-decoded lossless PNG tile generated at the exact selected DPI so Direct Print
    // matches the chosen DPI cleanly with zero <canvas> print blur
    let printImgSrc: string | null =
      directPrintTileSrc && directPrintTileKeyRef.current === currentDirectPrintKey
        ? directPrintTileSrc
        : null;
    if (!printImgSrc) {
      printImgSrc = createTileDataUrl(
        layout.photoWidthMm,
        layout.photoHeightMm,
        layout.origPhotoWidthMm,
        layout.origPhotoHeightMm,
        layout.isHorizontal
      );
    }
    if (!printImgSrc) return;

    const printSlots = layout.isSingle
      ? [{ xMm: (pageW - layout.photoWidthMm) / 2, yMm: 5 }]
      : layout.slots;

    document.getElementById('passport-direct-print-sheet')?.remove();
    document.getElementById('passport-direct-print-style')?.remove();

    const styleEl = document.createElement('style');
    styleEl.id = 'passport-direct-print-style';
    styleEl.textContent = `
      @page {
        size: ${pageW}mm ${pageH}mm;
        margin: 0;
      }
      #passport-direct-print-sheet {
        display: none;
      }
      @media print {
        * {
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        html, body {
          margin: 0 !important;
          padding: 0 !important;
          width: ${pageW}mm !important;
          height: ${pageH}mm !important;
          background: #ffffff !important;
          overflow: hidden !important;
        }
        body > *:not(#passport-direct-print-sheet) {
          display: none !important;
        }
        #passport-direct-print-sheet {
          display: block !important;
          position: fixed !important;
          top: 0 !important;
          left: 0 !important;
          width: ${pageW}mm !important;
          height: ${pageH}mm !important;
          margin: 0 !important;
          padding: 0 !important;
          background: #ffffff !important;
          overflow: hidden !important;
          page-break-after: avoid !important;
          break-after: avoid !important;
        }
        #passport-direct-print-sheet img {
          display: block !important;
          max-width: none !important;
          max-height: none !important;
          image-rendering: auto !important;
        }
      }
    `;

    const container = document.createElement('div');
    container.id = 'passport-direct-print-sheet';

    for (const slot of printSlots) {
      const photoImg = document.createElement('img');
      photoImg.src = printImgSrc;
      photoImg.alt = '';
      photoImg.style.position = 'absolute';
      photoImg.style.left = `${slot.xMm}mm`;
      photoImg.style.top = `${slot.yMm}mm`;
      photoImg.style.width = `${layout.photoWidthMm}mm`;
      photoImg.style.height = `${layout.photoHeightMm}mm`;
      photoImg.style.objectFit = 'fill';
      photoImg.style.margin = '0';
      photoImg.style.padding = '0';
      photoImg.style.border = '0';
      container.appendChild(photoImg);

      if (hasCutLines && !layout.isSingle) {
        const cutBox = document.createElement('div');
        cutBox.style.position = 'absolute';
        cutBox.style.left = `${slot.xMm - layout.gapMm / 2}mm`;
        cutBox.style.top = `${slot.yMm - layout.gapMm / 2}mm`;
        cutBox.style.width = `${layout.photoWidthMm + layout.gapMm}mm`;
        cutBox.style.height = `${layout.photoHeightMm + layout.gapMm}mm`;
        cutBox.style.border = '0.2mm dashed #9ca3af';
        cutBox.style.boxSizing = 'border-box';
        cutBox.style.pointerEvents = 'none';
        container.appendChild(cutBox);
      }
    }

    document.head.appendChild(styleEl);
    document.body.appendChild(container);

    const cleanup = () => {
      container.remove();
      styleEl.remove();
    };

    let printDialogOpened = false;
    const onBeforePrint = () => {
      printDialogOpened = true;
    };
    window.addEventListener('beforeprint', onBeforePrint, { once: true });
    window.addEventListener('afterprint', cleanup, { once: true });

    // Call synchronously inside user click to preserve browser user activation gesture
    const t0 = performance.now();
    try {
      window.print();
    } catch {
      // Fall through to PDF fallback check below
    }
    const elapsedMs = performance.now() - t0;

    setTimeout(() => {
      window.removeEventListener('beforeprint', onBeforePrint);
      if (!printDialogOpened && elapsedMs < 80) {
        cleanup();
        handleDownloadPdf();
        setPrintNotice(
          'Your browser preview blocked the native print popup, so an exact-size printable PDF was downloaded instead. Open the PDF and print at 100% / Actual Size.'
        );
      }
    }, 350);

    setTimeout(cleanup, 60000);
  };

  // --- Render Helpers ---
  const renderPrintPreview = () => {
    if (!finalImageSrc) return null;
    const layout = computePrintLayout();

    const availW = Math.min(380, Math.max(190, previewViewport.width - 36));
    const availH = Math.min(270, Math.max(160, previewViewport.height - 76));

    if (layout.isSingle) {
      const targetPreset = selectedPreset.id === 'free' ? PRESETS[1] : selectedPreset;
      const singleBaseH = Math.min(availH, 250);
      return (
        <div className="p-2 flex flex-col items-center">
          <div className="mb-2.5 text-[11px] font-bold text-gray-600 bg-white/90 px-3 py-1 rounded-full border border-gray-200 shadow-xs">
            Single Photo • {selectedPreset.id === 'free' ? 'Custom Crop' : `${targetPreset.width} × ${targetPreset.height} mm`} • {dpi} DPI
          </div>
          <div className="relative inline-block mx-auto shadow-2xl bg-white">
            <img
              src={finalImageSrc}
              alt="Single Print"
              className="object-contain block"
              style={{
                height: `${Math.round(singleBaseH * zoom)}px`,
                width: 'auto',
                maxWidth: 'none',
                imageRendering: 'auto',
              }}
            />
            {hasBorder && (
              <div
                className="pointer-events-none absolute inset-0"
                style={{ border: `${borderThickness}px solid #000000` }}
              />
            )}
          </div>
        </div>
      );
    }

    if (!layout.isValid) {
      return (
        <div className="p-6 text-center text-red-600 bg-red-50 border border-red-200 rounded-xl font-bold text-sm max-w-md mx-auto">
          Paper size ({layout.sheetWidthMm} × {layout.sheetHeightMm} mm) is too small for even one {layout.photoWidthMm.toFixed(1)} × {layout.photoHeightMm.toFixed(1)} mm photo.
        </div>
      );
    }

    // Responsive aspect-exact fit inside the live preview viewport (scales every paper sheet cleanly without CSS zoom bugs)
    const fitScale = Math.min(availW / layout.sheetWidthMm, availH / layout.sheetHeightMm);
    const baseSheetPxW = Math.max(120, Math.round(layout.sheetWidthMm * fitScale));
    const baseSheetPxH = Math.max(96, Math.round(layout.sheetHeightMm * fitScale));
    const sheetPxW = Math.max(80, Math.round(baseSheetPxW * zoom));
    const sheetPxH = Math.max(64, Math.round(baseSheetPxH * zoom));
    const unusedBottomMm = Math.max(0, layout.sheetHeightMm - layout.usedBottomMm);
    const showSavedPaperGuide = unusedBottomMm >= 18;

    return (
      <div className="p-2 flex flex-col items-center">
        <div className="mb-2.5 flex items-center gap-2 text-[11px] font-bold text-gray-700 bg-white/90 px-3 py-1 rounded-full border border-gray-200 shadow-xs">
          <span>{paperSize.name}</span>
          <span className="text-gray-300">•</span>
          <span className="text-[#e8501a]">
            {layout.photoCount} {layout.photoCount === 1 ? 'Photo' : 'Photos'}
          </span>
          <span className="text-gray-300">•</span>
          <span className="text-gray-500">{layout.sheetWidthMm} × {layout.sheetHeightMm} mm</span>
        </div>

        <div
          className="bg-white shadow-2xl relative mx-auto border border-gray-300 overflow-hidden shrink-0"
          style={{
            width: `${sheetPxW}px`,
            height: `${sheetPxH}px`,
          }}
        >
          {layout.slots.map((slot, idx) => (
            <div
              key={idx}
              className="absolute flex items-center justify-center overflow-visible"
              style={{
                left: `${(slot.xMm / layout.sheetWidthMm) * 100}%`,
                top: `${(slot.yMm / layout.sheetHeightMm) * 100}%`,
                width: `${(layout.photoWidthMm / layout.sheetWidthMm) * 100}%`,
                height: `${(layout.photoHeightMm / layout.sheetHeightMm) * 100}%`,
              }}
            >
              {hasCutLines && (
                <div
                  className="absolute border border-dashed border-gray-400 pointer-events-none"
                  style={{
                    left: `-${((layout.gapMm / 2) / layout.photoWidthMm) * 100}%`,
                    top: `-${((layout.gapMm / 2) / layout.photoHeightMm) * 100}%`,
                    width: `${((layout.photoWidthMm + layout.gapMm) / layout.photoWidthMm) * 100}%`,
                    height: `${((layout.photoHeightMm + layout.gapMm) / layout.photoHeightMm) * 100}%`,
                    zIndex: 10,
                  }}
                />
              )}
              <img
                src={finalImageSrc}
                alt="Copy"
                className="shadow-xs absolute block"
                style={{
                  imageRendering: 'auto',
                  width: layout.isHorizontal ? `${(layout.origPhotoWidthMm / layout.photoWidthMm) * 100}%` : '100%',
                  height: layout.isHorizontal ? `${(layout.origPhotoHeightMm / layout.photoHeightMm) * 100}%` : '100%',
                  top: '50%',
                  left: '50%',
                  transform: layout.isHorizontal ? 'translate(-50%, -50%) rotate(90deg)' : 'translate(-50%, -50%)',
                  objectFit: 'fill',
                }}
              />
              {hasBorder && (
                <div
                  className="pointer-events-none absolute inset-0 z-[5]"
                  style={{
                    border: `${Math.max(
                      1,
                      Math.round(
                        (borderThickness * (sheetPxW / Math.max(1, layout.sheetWidthMm)) * layout.origPhotoWidthMm) / 280,
                      ),
                    )}px solid #000000`,
                  }}
                />
              )}
            </div>
          ))}

          {/* Visual-only reusable paper area cue (not printed) */}
          {showSavedPaperGuide && (
            <div
              className="absolute inset-x-0 bottom-0 pointer-events-none flex items-center justify-center border-t border-dashed border-emerald-400/70 bg-emerald-50/25"
              style={{
                top: `${Math.min(96, ((layout.usedBottomMm + Math.max(1.5, layout.gapMm)) / layout.sheetHeightMm) * 100)}%`,
              }}
            >
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700/80 bg-white/85 px-2.5 py-0.5 rounded-full border border-emerald-200">
                Reusable Blank Paper ({Math.round(unusedBottomMm)} mm saved)
              </span>
            </div>
          )}
        </div>

        <div className="mt-2.5 text-[11px] text-gray-600 font-bold uppercase tracking-wider text-center">
          Photo: {layout.photoWidthMm.toFixed(1)} × {layout.photoHeightMm.toFixed(1)} mm • Top Area Print
        </div>
      </div>
    );
  };

  const handleSelectedFile = useCallback((selectedFile: File | null) => {
    uploadSessionRef.current += 1;
    const sessionToken = uploadSessionRef.current;

    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
    if (alignedBlobUrlRef.current) {
      URL.revokeObjectURL(alignedBlobUrlRef.current);
      alignedBlobUrlRef.current = null;
    }
    rawCropImageRef.current = null;
    rawCropUrlRef.current = null;
    pendingAlignedCropRef.current = null;
    hasAutoAlignedUploadRef.current = false;

    // Reset all states immediately for new upload or reset
    setImageSrc(null);
    setImageLoadError(null);
    setAlignAngle(0);
    setIsAutoAligning(false);
    setCroppedImageSrc(null);
    setBgRemovedImageSrc(null);
    setFinalImageSrc(null);
    setIsProcessing(false);
    setProcessingError(null);
    setStatusText('');
    setCrop(undefined);
    setCompletedCrop(undefined);
    setCompletedPercentCrop(undefined);
    setCropNaturalDims(null);
    setImgDimensions(null);
    setCanvasDims(null);
    setBgColor('transparent');
    setCustomBgImage(null);
    customBgImgRef.current = null;
    setSelectedSuitId(null);
    setProcessedSuit(null);
    setSuitTransform(DEFAULT_SUIT_TRANSFORM);
    hasAutoFittedSuitRef.current = false;
    suitLandmarksRef.current = null;
    suitLandmarksPromiseRef.current = null;
    refinedSubjectCanvasRef.current = null;
    clearSuitEraseMask();
    setTouchupTarget('photo');
    setTouchupTool('erase');
    setBrushMode('erase');
    setShowTouchupChecker(false);
    setShowSuitInTouchup(true);
    setIsManualMode(false);
    setSubjectVersion(0);
    setHistory([]);
    setHistoryIndex(-1);
    setActiveEditTool(null);
    setStep('crop');
    setZoom(1);

    if (!selectedFile) {
      setIsPreparingImage(false);
      return;
    }

    setIsPreparingImage(true);

    const prepare = async () => {
      const MAX_UPLOAD_DIM = 2000;
      let nextUrl: string | null = null;

      if (typeof createImageBitmap === 'function') {
        try {
          const bmp = await createImageBitmap(selectedFile);
          if (uploadSessionRef.current !== sessionToken) {
            bmp.close();
            return;
          }
          const maxSide = Math.max(bmp.width, bmp.height);
          if (maxSide > MAX_UPLOAD_DIM) {
            const scale = MAX_UPLOAD_DIM / maxSide;
            const targetW = Math.max(1, Math.round(bmp.width * scale));
            const targetH = Math.max(1, Math.round(bmp.height * scale));
            const canvas = document.createElement('canvas');
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.imageSmoothingEnabled = true;
              ctx.imageSmoothingQuality = 'high';
              ctx.drawImage(bmp, 0, 0, targetW, targetH);
              bmp.close();
              const outMime = selectedFile.type === 'image/png' ? 'image/png' : 'image/jpeg';
              const resizedBlob = await new Promise<Blob | null>((resolve) =>
                canvas.toBlob(resolve, outMime, 0.94)
              );
              if (uploadSessionRef.current !== sessionToken) return;
              if (resizedBlob) {
                nextUrl = URL.createObjectURL(resizedBlob);
              }
            } else {
              bmp.close();
            }
          } else {
            bmp.close();
          }
        } catch {
          // Fallback cleanly to direct object URL; <img> onError handles truly invalid/unsupported files
        }
      }

      if (uploadSessionRef.current !== sessionToken) return;
      if (!nextUrl) {
        nextUrl = URL.createObjectURL(selectedFile);
      }
      activeObjectUrlRef.current = nextUrl;
      rawCropUrlRef.current = nextUrl;
      // Pre-decode an immutable detached original image strictly from rawUrl so Auto Align
      // and Reset Tilt always reference the untouched original photo.
      const detachedOrig = new Image();
      detachedOrig.decoding = 'async';
      detachedOrig.src = nextUrl;
      rawCropImageRef.current = detachedOrig;
      setImageSrc(nextUrl);
      setIsPreparingImage(false);
    };

    void prepare();
  }, []);

  useEffect(() => {
    return () => {
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }
      if (alignedBlobUrlRef.current) {
        URL.revokeObjectURL(alignedBlobUrlRef.current);
        alignedBlobUrlRef.current = null;
      }
    };
  }, []);

  const handleLandingUploadFile = useCallback(
    (uploadedFile: File) => {
      setActiveFileName(uploadedFile.name || 'portrait.jpg');
      setEditorState('DURING');
      handleSelectedFile(uploadedFile);
    },
    [handleSelectedFile]
  );

  useEffect(() => {
    let active = true;
    consumeHandoffFiles('passport-photo-maker')
      .then((incoming) => {
        if (!active || !incoming || incoming.length === 0) return;
        handleLandingUploadFile(incoming[0]);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [handleLandingUploadFile]);

  const onReset = useCallback(() => {
    handleSelectedFile(null);
    setActiveFileName('');
    setEditorState('BEFORE');
  }, [handleSelectedFile]);

  const activeStudioStep: 1 | 2 | 3 | 4 | 5 =
    step === 'crop'
      ? 1
      : step === 'print'
        ? 5
        : activeEditTool === 'clothes'
          ? 4
          : activeEditTool === 'touchup'
            ? 3
            : 2;

  const selectStudioStep = (target: 1 | 2 | 3 | 4 | 5) => {
    if (target === 1) {
      if (isManualMode) setIsManualMode(false);
      setZoom(1);
      setStep('crop');
      return;
    }

    if (step === 'crop' && !croppedImageSrc) {
      if (completedPercentCrop && imgRef.current) {
        handleCropComplete(target);
      }
      return;
    }

    if (target === 5) {
      if (isManualMode) setIsManualMode(false);
      setZoom(1);
      setStep('print');
      return;
    }

    setStep('edit');
    setZoom(1);
    if (target === 2) {
      setIsManualMode(false);
      setActiveEditTool('background');
    } else if (target === 3) {
      setActiveEditTool('touchup');
      setIsManualMode(true);
    } else if (target === 4) {
      setIsManualMode(false);
      setActiveEditTool('clothes');
    }
  };

  const handleStudioBack = () => {
    if (activeStudioStep === 1) {
      onReset();
    } else if (activeStudioStep === 2) {
      if (isManualMode) setIsManualMode(false);
      setZoom(1);
      setStep('crop');
    } else if (activeStudioStep === 3) {
      setIsManualMode(false);
      setActiveEditTool('background');
    } else if (activeStudioStep === 4) {
      setActiveEditTool('touchup');
      setIsManualMode(true);
    } else {
      setIsManualMode(false);
      setZoom(1);
      setActiveEditTool('clothes');
      setStep('edit');
    }
  };

  const handleStudioNext = () => {
    if (activeStudioStep === 1) {
      handleCropComplete(2);
    } else if (activeStudioStep === 2) {
      setActiveEditTool('touchup');
      setIsManualMode(true);
    } else if (activeStudioStep === 3) {
      setIsManualMode(false);
      setActiveEditTool('clothes');
    } else if (activeStudioStep === 4) {
      setIsManualMode(false);
      setZoom(1);
      setStep('print');
    } else {
      handleDownload();
      setEditorState('AFTER');
    }
  };

  const isStudioNextDisabled =
    activeStudioStep === 1
      ? !completedCrop?.width || !completedCrop?.height
      : activeStudioStep === 5
        ? !finalImageSrc || !printImageElement
        : isProcessing;

  const studioNextTitle =
    activeStudioStep === 1
      ? 'Next: Background'
      : activeStudioStep === 2
        ? 'Next: Touchup'
        : activeStudioStep === 3
          ? 'Next: Suit'
          : activeStudioStep === 4
            ? 'Next: Print'
            : paperSize.id === 'single'
              ? 'Download single PNG'
              : `Download sheet ${sheetDownloadFormat.toUpperCase()} with physical DPI metadata`;

  if (editorState === 'BEFORE') {
    return (
      <PassportPhotoLanding
        presets={PRESETS}
        selectedPreset={selectedPreset}
        onSelectPreset={(preset) => {
          const matched = PRESETS.find((p) => p.id === preset.id);
          if (matched) setSelectedPreset(matched);
        }}
        onUploadFile={handleLandingUploadFile}
      />
    );
  }

  const hiddenHeaderFileInput = (
    <input
      ref={headerFileInputRef}
      type="file"
      accept="image/*"
      className="hidden"
      onChange={(e) => {
        const picked = e.target.files?.[0];
        if (picked && isSupportedPassportImageFile(picked)) {
          handleLandingUploadFile(picked);
        }
        e.target.value = '';
      }}
    />
  );

  if (editorState === 'AFTER') {
    return (
      <div className="min-h-[100dvh] bg-[#F8FAFC] text-[#0F172A] flex flex-col">
        {hiddenHeaderFileInput}
        <LoveyoutoolsHeader
          mode="after"
          onTriggerUpload={() => headerFileInputRef.current?.click()}
          onStartOver={onReset}
        />
        <main className="flex-1 max-w-[780px] w-full mx-auto px-3 sm:px-5 py-5 sm:py-8">
          <div className="bg-white border border-slate-200/90 rounded-xl p-5 sm:p-7 shadow-xs text-center">
            <div className="w-11 h-11 sm:w-12 sm:h-12 bg-orange-50 text-[#F97316] rounded-full flex items-center justify-center mx-auto mb-3">
              <Check className="w-5 h-5 sm:w-6 sm:h-6" strokeWidth={2.5} />
            </div>
            <h1 className="text-lg sm:text-2xl font-extrabold text-[#0F172A] tracking-tight mb-1.5">
              Your Passport Photo Is Ready
            </h1>
            <p className="text-xs text-slate-600 mb-4">
              {selectedPreset.landingLabel || selectedPreset.name} • {paperSize.name} • {dpi} DPI
            </p>

            {finalImageSrc && (
              <div className="mb-4 flex justify-center">
                <div className="p-2.5 bg-[#F1F5F9] border border-slate-200 rounded-lg inline-flex items-center justify-center">
                  <div className="relative inline-block shadow-sm bg-white overflow-hidden">
                    <img
                      src={finalImageSrc}
                      alt="Passport output preview"
                      className="max-h-48 w-auto block"
                    />
                    {hasBorder && (
                      <div
                        className="pointer-events-none absolute inset-0"
                        style={{ border: `${borderThickness}px solid #000000` }}
                      />
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => handleDownloadSheet('jpg')}
                className="inline-flex items-center justify-center gap-1.5 bg-[#F97316] hover:bg-[#EA580C] text-white font-semibold px-4 py-2 rounded-lg text-xs sm:text-sm shadow-xs w-full sm:w-auto cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download Sheet JPG</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadSheet('png')}
                className="inline-flex items-center justify-center gap-1.5 bg-[#0F172A] hover:bg-slate-800 text-white font-semibold px-4 py-2 rounded-lg text-xs sm:text-sm shadow-xs w-full sm:w-auto cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download Sheet PNG</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadSinglePhoto}
                className="inline-flex items-center justify-center bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 font-semibold h-9 w-9 rounded-lg shadow-xs shrink-0 cursor-pointer"
                title="Download Single Photo (PNG)"
                aria-label="Download Single Photo (PNG)"
              >
                <ImageDown className="w-4 h-4 text-[#F97316]" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditorState('DURING');
                  setStep('print');
                  setIsManualMode(false);
                }}
                className="inline-flex items-center justify-center gap-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 font-semibold px-4 py-2 rounded-lg text-xs sm:text-sm w-full sm:w-auto cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Print Options</span>
              </button>
              <button
                type="button"
                onClick={onReset}
                className="inline-flex items-center justify-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold px-4 py-2 rounded-lg text-xs sm:text-sm w-full sm:w-auto cursor-pointer"
              >
                <span>Create Another Photo</span>
              </button>
            </div>

            <div className="mt-5 pt-4 border-t border-slate-100 flex sm:hidden items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600">Share this tool</span>
              <PassportSocialShareIcons />
            </div>
          </div>
        </main>
      </div>
    );
  }

  const renderLightingPopoverCard = () => (
    <div
      data-lighting-popover="true"
      className="bg-slate-50/70 lg:bg-white border border-slate-200/90 rounded-xl lg:shadow-[0_8px_24px_rgba(15,23,42,0.08)] p-2.5 sm:p-3 space-y-2.5 text-left"
    >
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/70 lg:border-slate-100">
        <span className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
          <Sun className="w-3.5 h-3.5 text-[#F97316]" />
          Lighting Adjustment
        </span>
        <div className="flex items-center gap-1">
          {(!selectedSuitId || lightingPopoverTarget === 'photo') && (
            <button
              type="button"
              onClick={() => {
                setBrightness(102);
                setContrast(108);
                setSaturation(108);
              }}
              className="px-1.5 py-0.5 text-[10px] font-semibold text-[#EA580C] bg-orange-50 hover:bg-orange-100 rounded transition-colors cursor-pointer"
              title="Apply balanced studio lighting"
            >
              Auto
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (selectedSuitId && lightingPopoverTarget === 'suit') {
                setSuitTransform((prev) => ({
                  ...prev,
                  brightness: 100,
                  contrast: 100,
                  saturation: 100,
                }));
              } else {
                setBrightness(100);
                setContrast(100);
                setSaturation(100);
              }
            }}
            className="px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={() => setIsPreviewLightingOpen(false)}
            className="p-0.5 text-slate-400 hover:text-slate-700 rounded transition-colors cursor-pointer"
            aria-label="Close Lighting Adjustment"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {selectedSuitId && (
        <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-100 rounded-lg border border-slate-200/70">
          <button
            type="button"
            onClick={() => setLightingPopoverTarget('photo')}
            className={`py-1 text-[11px] font-semibold rounded-md transition-all cursor-pointer ${
              lightingPopoverTarget === 'photo'
                ? 'bg-white text-[#EA580C] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Photo Lighting
          </button>
          <button
            type="button"
            onClick={() => setLightingPopoverTarget('suit')}
            className={`py-1 text-[11px] font-semibold rounded-md transition-all cursor-pointer ${
              lightingPopoverTarget === 'suit'
                ? 'bg-white text-[#EA580C] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Suit Lighting
          </button>
        </div>
      )}

      {selectedSuitId && lightingPopoverTarget === 'suit' ? (
        <div className="space-y-2">
          <div>
            <div className="flex justify-between text-[11px] font-semibold text-slate-700 mb-0.5">
              <span>Suit Brightness</span>
              <span className="tabular-nums text-[#EA580C]">{suitTransform.brightness}%</span>
            </div>
            <input
              type="range"
              min="60"
              max="140"
              value={suitTransform.brightness}
              onChange={(e) =>
                setSuitTransform((prev) => ({ ...prev, brightness: Number(e.target.value) }))
              }
              className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] font-semibold text-slate-700 mb-0.5">
              <span>Suit Contrast</span>
              <span className="tabular-nums text-[#EA580C]">{suitTransform.contrast}%</span>
            </div>
            <input
              type="range"
              min="60"
              max="140"
              value={suitTransform.contrast}
              onChange={(e) =>
                setSuitTransform((prev) => ({ ...prev, contrast: Number(e.target.value) }))
              }
              className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] font-semibold text-slate-700 mb-0.5">
              <span>Suit Saturation</span>
              <span className="tabular-nums text-[#EA580C]">{suitTransform.saturation}%</span>
            </div>
            <input
              type="range"
              min="50"
              max="150"
              value={suitTransform.saturation}
              onChange={(e) =>
                setSuitTransform((prev) => ({ ...prev, saturation: Number(e.target.value) }))
              }
              className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div>
            <div className="flex justify-between text-[11px] font-semibold text-slate-700 mb-0.5">
              <span>Brightness</span>
              <span className="tabular-nums text-[#EA580C]">{brightness}%</span>
            </div>
            <input
              type="range"
              min="50"
              max="150"
              value={brightness}
              onChange={(e) => setBrightness(Number(e.target.value))}
              className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] font-semibold text-slate-700 mb-0.5">
              <span>Contrast</span>
              <span className="tabular-nums text-[#EA580C]">{contrast}%</span>
            </div>
            <input
              type="range"
              min="50"
              max="150"
              value={contrast}
              onChange={(e) => setContrast(Number(e.target.value))}
              className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] font-semibold text-slate-700 mb-0.5">
              <span>Saturation</span>
              <span className="tabular-nums text-[#EA580C]">{saturation}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="200"
              value={saturation}
              onChange={(e) => setSaturation(Number(e.target.value))}
              className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
            />
          </div>
        </div>
      )}
    </div>
  );

  const renderDpiPopoverCard = () => (
    <div
      data-dpi-popover="true"
      className="bg-slate-50/70 lg:bg-white border border-slate-200/90 rounded-xl lg:shadow-[0_8px_24px_rgba(15,23,42,0.08)] p-2.5 sm:p-3 space-y-2.5 text-left"
    >
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/70 lg:border-slate-100">
        <span className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
          <Gauge className="w-3.5 h-3.5 text-[#F97316]" />
          Print Resolution (DPI)
        </span>
        <div className="flex items-center gap-1">
          {dpi !== 300 && (
            <button
              type="button"
              onClick={() => setDpi(300)}
              className="px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
            >
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsPreviewDpiOpen(false)}
            className="p-0.5 text-slate-400 hover:text-slate-700 rounded transition-colors cursor-pointer"
            aria-label="Close DPI Settings"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex justify-between text-[11px] font-semibold text-slate-700">
          <span>Resolution</span>
          <span className="tabular-nums text-[#EA580C]">{dpi} DPI</span>
        </div>
        <input
          type="range"
          min="150"
          max="600"
          step="1"
          value={dpi}
          onChange={(e) => setDpi(Number(e.target.value))}
          className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
          aria-label="Print Resolution Slider"
        />
        <div className="grid grid-cols-4 gap-1">
          {[150, 300, 450, 600].map((presetDpi) => (
            <button
              key={presetDpi}
              type="button"
              onClick={() => setDpi(presetDpi)}
              className={`py-1 px-1 rounded text-[11px] font-semibold border transition-all tabular-nums cursor-pointer ${
                dpi === presetDpi
                  ? 'bg-[#F97316] text-white border-[#F97316] shadow-xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
              }`}
            >
              {presetDpi}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  const renderBorderPopoverCard = () => (
    <div
      data-border-popover="true"
      className="bg-slate-50/70 lg:bg-white border border-slate-200/90 rounded-xl lg:shadow-[0_8px_24px_rgba(15,23,42,0.08)] p-2.5 sm:p-3 space-y-2.5 text-left"
    >
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/70 lg:border-slate-100">
        <span className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
          <span className="inline-block w-3.5 h-3.5 border-[2.5px] border-black bg-white shrink-0" aria-hidden="true" />
          Photo Frame (#000000)
        </span>
        <button
          type="button"
          onClick={() => setIsPreviewBorderOpen(false)}
          className="p-0.5 text-slate-400 hover:text-slate-700 rounded transition-colors cursor-pointer"
          aria-label="Close Photo Frame Settings"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <label className="flex items-center justify-between p-2 bg-white lg:bg-slate-50 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-100/70 transition-colors">
        <span className="text-[11px] font-semibold text-slate-700">Solid Black Frame</span>
        <input
          type="checkbox"
          checked={hasBorder}
          onChange={(e) => setHasBorder(e.target.checked)}
          className="accent-[#000000] w-3.5 h-3.5"
        />
      </label>

      {hasBorder && (
        <div className="space-y-2">
          <div className="flex justify-between text-[11px] font-semibold text-slate-700">
            <span>Frame Thickness</span>
            <span className="tabular-nums text-[#0F172A] font-bold">{borderThickness}px</span>
          </div>
          <input
            type="range"
            min={1}
            max={6}
            step={1}
            value={borderThickness}
            onChange={(e) => setBorderThickness(Number(e.target.value))}
            aria-label="Frame thickness in pixels"
            className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#0F172A]"
          />
          <div className="grid grid-cols-6 gap-1">
            {[1, 2, 3, 4, 5, 6].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => setBorderThickness(val)}
                className={`py-1 px-0.5 rounded text-[11px] font-semibold border transition-all tabular-nums cursor-pointer ${
                  borderThickness === val
                    ? 'bg-[#0F172A] text-white border-[#0F172A] shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                }`}
              >
                {val}px
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  const renderTouchupPopoverCard = () => (
    <div
      data-touchup-popover="true"
      data-touchup-keep-open="true"
      className="bg-slate-50/70 lg:bg-white border border-slate-200/90 rounded-xl lg:shadow-[0_8px_24px_rgba(15,23,42,0.08)] p-2.5 sm:p-3 space-y-2.5 text-left"
    >
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/70 lg:border-slate-100">
        <span className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
          <Scissors className="w-3.5 h-3.5 text-[#F97316]" />
          Manual Touchup
        </span>
        <div className="flex items-center gap-1">
          {(bgRemovedImageSrc || croppedImageSrc) && (
            <button
              type="button"
              onClick={() => {
                setIsDrawing(false);
                setTouchupCursor(null);
                setFullTouchupInitialStep('touchup');
                setIsFullTouchupOpen(true);
              }}
              className="px-1.5 py-1 rounded border border-[#F97316]/40 bg-orange-50 text-[#EA580C] hover:bg-[#F97316] hover:text-white transition-colors flex items-center gap-1 text-[10px] font-bold cursor-pointer"
              title="Open Full-View Touchup Studio (Original full resolution)"
              aria-label="Open Full-View Touchup Studio"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Full View</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowTouchupChecker((v) => !v)}
            className={`p-1 rounded border transition-colors cursor-pointer ${
              showTouchupChecker
                ? 'bg-[#F97316] text-white border-[#F97316]'
                : 'bg-white text-slate-600 border-slate-200 hover:border-[#F97316] hover:text-[#EA580C]'
            }`}
            title="Toggle transparent grid edges"
            aria-label="Toggle Transparent Grid Edges"
          >
            <Grid className="w-3.5 h-3.5" />
          </button>
          {bgRemovedImageSrc && (
            <button
              type="button"
              onClick={handleResetCutout}
              className="p-1 rounded bg-white border border-slate-200 text-slate-600 hover:text-red-600 hover:border-red-200 transition-colors cursor-pointer"
              title="Restore original cutout"
              aria-label="Restore Original Cutout"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsPreviewTouchupOpen(false)}
            className="p-0.5 text-slate-400 hover:text-slate-700 rounded transition-colors cursor-pointer"
            aria-label="Close Manual Touchup"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {processedSuit && (
        <div className="p-2 bg-white lg:bg-slate-50 rounded-lg border border-slate-200 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-500 uppercase">Target</span>
            <div className="flex items-center gap-1.5">
              {suitMaskHistoryIndex > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    clearSuitEraseMask();
                    setTimeout(() => syncTouchupSuitOverlays(), 0);
                  }}
                  className="text-[10px] font-bold text-red-600 hover:underline cursor-pointer"
                >
                  Reset Suit
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowSuitInTouchup((v) => !v)}
                className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-white border border-slate-200 text-slate-700 hover:border-[#F97316] flex items-center gap-1 cursor-pointer"
              >
                {showSuitInTouchup ? <Eye className="w-3 h-3 text-[#F97316]" /> : <EyeOff className="w-3 h-3 text-slate-400" />}
                {showSuitInTouchup ? 'Suit On' : 'Suit Off'}
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-200/70 rounded-md">
            <button
              type="button"
              onClick={() => setTouchupTarget('photo')}
              className={`py-1 px-2 text-[11px] font-semibold rounded transition-all cursor-pointer ${
                touchupTarget === 'photo'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Photo / Neck
            </button>
            <button
              type="button"
              onClick={() => {
                setTouchupTarget('suit');
                setShowSuitInTouchup(true);
                if (touchupTool !== 'erase' && touchupTool !== 'restore') {
                  setTouchupTool('erase');
                  setBrushMode('erase');
                }
              }}
              className={`py-1 px-2 text-[11px] font-semibold rounded transition-all flex items-center justify-center gap-1 cursor-pointer ${
                touchupTarget === 'suit'
                  ? 'bg-white text-[#EA580C] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Shirt className="w-3 h-3" /> Suit Layer
            </button>
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-slate-600">Tools</span>
          <span className="font-bold text-[#EA580C]">
            {touchupTool === 'erase' && 'Erase'}
            {touchupTool === 'restore' && 'Restore'}
            {touchupTool === 'magic-erase' && 'Magic Erase'}
            {touchupTool === 'smooth' && 'Edge Smooth'}
            {touchupTool === 'dehalo' && 'Edge Clean'}
            {touchupTool === 'retouch' && 'Skin Smooth'}
            {touchupTool === 'acne-remove' && 'Acne Remove'}
            {touchupTool === 'face-clean' && 'Face Clean'}
            {touchupTool === 'skin-glow' && 'Skin Glow'}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'erase', label: 'Erase', shortLabel: 'Erase', icon: Eraser, desc: 'Erase background or stray cloth edges', suitSupported: true },
              { id: 'restore', label: 'Restore', shortLabel: 'Restore', icon: Paintbrush, desc: 'Paint back original photo details', suitSupported: true },
              { id: 'magic-erase', label: 'Magic Erase', shortLabel: 'Magic', icon: Wand2, desc: 'Tap matching background area to erase', suitSupported: false },
              { id: 'smooth', label: 'Edge Smooth', shortLabel: 'Smooth', icon: Droplets, desc: 'Soften rough shoulder or hair edges', suitSupported: false },
              { id: 'dehalo', label: 'Edge Clean', shortLabel: 'Edge Clean', icon: Sparkles, desc: 'Clean background colour leak on borders', suitSupported: false },
              { id: 'acne-remove', label: 'Acne Remove', shortLabel: 'Acne', icon: CircleDot, desc: 'Tap or brush acne/pimples — matches face skin perfectly', suitSupported: false },
              { id: 'face-clean', label: 'Face Clean', shortLabel: 'Face Clean', icon: Droplets, desc: 'Brush cheeks or forehead to smooth uneven skin while keeping eyes, brows & hair sharp', suitSupported: false },
              { id: 'retouch', label: 'Skin Smooth', shortLabel: 'Skin', icon: Sun, desc: 'Gently smooth skin texture & glare', suitSupported: false },
              { id: 'skin-glow', label: 'Skin Glow', shortLabel: 'Glow', icon: Smile, desc: 'Even dark under-eye shadows & skin tone naturally', suitSupported: false },
            ] as const
          ).map((tool) => {
            const Icon = tool.icon;
            const isActive = touchupTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => {
                  setActiveEditTool('touchup');
                  setIsManualMode(true);
                  setTouchupTool(tool.id);
                  if (tool.id === 'restore') setBrushMode('restore');
                  else if (tool.id === 'erase') setBrushMode('erase');
                  if (!tool.suitSupported && touchupTarget === 'suit') {
                    setTouchupTarget('photo');
                  }
                  setIsPreviewTouchupOpen(false);
                }}
                className={`py-1.5 px-1 rounded-lg border flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                  isActive
                    ? 'bg-orange-50 border-[#F97316] text-[#EA580C] shadow-xs'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
                title={`${tool.label} — ${tool.desc}`}
                aria-label={tool.label}
                aria-pressed={isActive}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="text-[9px] font-semibold leading-none">{tool.shortLabel}</span>
              </button>
            );
          })}
        </div>
        <p className="text-[10px] text-slate-500 leading-snug">
          {touchupTool === 'erase' && (touchupTarget === 'suit' ? 'Brush over suit collar/edges so hair or beard stays visible.' : 'Brush to erase unwanted background or stray shoulder edges.')}
          {touchupTool === 'restore' && (touchupTarget === 'suit' ? 'Brush to bring back erased parts of the formal suit.' : 'Brush to bring back missing hair, ears, or original shirt areas.')}
          {touchupTool === 'magic-erase' && 'Tap any leftover background spot to erase matching colour.'}
          {touchupTool === 'smooth' && 'Brush along jagged hair or shoulder edges to smooth them.'}
          {touchupTool === 'dehalo' && 'Brush over white/colour fringe along hair and shirt borders.'}
          {touchupTool === 'acne-remove' && 'Tap or brush directly on pimples, acne, or dark spots to remove & match surrounding face skin.'}
          {touchupTool === 'face-clean' && 'Brush over cheeks or forehead to smooth uneven skin cleanly while keeping eyes, brows & hair sharp.'}
          {touchupTool === 'retouch' && 'Brush gently over skin spots or shine while preserving detail.'}
          {touchupTool === 'skin-glow' && 'Brush over under-eye shadows or uneven patches to brighten & match natural skin.'}
        </p>
      </div>

      {touchupTool === 'magic-erase' ? (
        <div className="space-y-1.5 pt-1 border-t border-slate-200/70 lg:border-slate-100">
          <div className="flex justify-between text-[11px] font-semibold text-slate-700">
            <span>Colour Tolerance</span>
            <span className="text-[#EA580C] tabular-nums">{magicTolerance}</span>
          </div>
          <input
            type="range"
            min="5"
            max="75"
            value={magicTolerance}
            onChange={(e) => setMagicTolerance(Number(e.target.value))}
            className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
          />
          <div className="grid grid-cols-3 gap-1">
            {[
              { label: 'Gentle (15)', val: 15 },
              { label: 'Normal (28)', val: 28 },
              { label: 'Wide (48)', val: 48 },
            ].map((p) => (
              <button
                key={p.val}
                type="button"
                onClick={() => setMagicTolerance(p.val)}
                className={`py-1 px-1 text-[10px] font-semibold rounded-md border transition-all cursor-pointer ${
                  magicTolerance === p.val
                    ? 'bg-[#F97316] text-white border-[#F97316]'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-2 pt-1 border-t border-slate-200/70 lg:border-slate-100">
          {(touchupTool === 'erase' || touchupTool === 'restore') && touchupTarget === 'photo' && (
            <div>
              <div className="flex justify-between text-[11px] font-semibold text-slate-700 mb-0.5">
                <span>Brush Softness (Feather)</span>
                <span className="text-[#EA580C] tabular-nums">{brushSoftness}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                value={brushSoftness}
                onChange={(e) => setBrushSoftness(Number(e.target.value))}
                className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
              />
            </div>
          )}
          <div>
            <div className="flex justify-between text-[11px] font-semibold text-slate-700 mb-0.5">
              <span>{touchupTool === 'erase' || touchupTool === 'restore' ? 'Opacity' : 'Strength'}</span>
              <span className="text-[#EA580C] tabular-nums">{brushOpacity}%</span>
            </div>
            <input
              type="range"
              min="15"
              max="100"
              value={brushOpacity}
              onChange={(e) => setBrushOpacity(Number(e.target.value))}
              className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
            />
          </div>
        </div>
      )}
    </div>
  );

  const previewSettingsPanel =
    step === 'edit' && isPreviewTouchupOpen
      ? renderTouchupPopoverCard()
      : step === 'edit' && isPreviewLightingOpen
        ? renderLightingPopoverCard()
        : (step === 'edit' || step === 'print') && isPreviewDpiOpen
          ? renderDpiPopoverCard()
          : (step === 'edit' || step === 'print') && isPreviewBorderOpen
            ? renderBorderPopoverCard()
            : null;

  return (
    <div className="min-h-[100dvh] bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      {hiddenHeaderFileInput}
      <LoveyoutoolsHeader
        mode="editor"
        activeStep={activeStudioStep}
        onSelectStep={selectStudioStep}
        onTriggerUpload={() => headerFileInputRef.current?.click()}
        onStartOver={onReset}
      />
      <div className="flex-1 max-w-[1360px] w-full mx-auto px-2.5 sm:px-5 py-2.5 sm:py-3.5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-start">
            
            {/* --- LEFT COLUMN: COMPACT STUDIO CONTROLS CARD --- */}
            <aside className="lg:col-span-4 order-2 lg:order-1 bg-white border border-slate-200/90 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col lg:sticky lg:top-[64px] lg:max-h-[calc(100dvh-76px)] overflow-hidden">
              
              {/* Controls Card Header */}
              <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0 bg-white">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-orange-50 text-[#F97316] text-[11px] font-bold shrink-0">
                      {activeStudioStep}
                    </span>
                    <h2 className="text-xs sm:text-sm font-bold text-[#0F172A] truncate">
                      {activeStudioStep === 1 && 'Crop & Auto Align'}
                      {activeStudioStep === 2 && 'Studio Background'}
                      {activeStudioStep === 3 && 'Manual Touchup'}
                      {activeStudioStep === 4 && 'Formal Suit'}
                      {activeStudioStep === 5 && 'Print & Export'}
                    </h2>
                  </div>
                  {activeFileName && (
                    <p className="text-[10px] text-slate-500 truncate pl-6.5">
                      {activeFileName}
                    </p>
                  )}
                </div>

                {step === 'edit' ? (
                  <div className="flex items-center gap-1 shrink-0" data-touchup-keep-open="true">
                    <button
                      type="button"
                      onClick={undo}
                      disabled={
                        isManualMode && touchupTarget === 'suit' && processedSuit
                          ? suitMaskHistoryIndex <= 0
                          : historyIndex <= 0
                      }
                      className="p-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-md border border-slate-200 disabled:opacity-40 transition-colors cursor-pointer"
                      title={isManualMode && touchupTarget === 'suit' && processedSuit ? 'Undo Suit Touchup' : 'Undo'}
                    >
                      <Undo className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={redo}
                      disabled={
                        isManualMode && touchupTarget === 'suit' && processedSuit
                          ? suitMaskHistoryIndex >= suitMaskHistory.length - 1
                          : historyIndex >= history.length - 1
                      }
                      className="p-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-md border border-slate-200 disabled:opacity-40 transition-colors cursor-pointer"
                      title={isManualMode && touchupTarget === 'suit' && processedSuit ? 'Redo Suit Touchup' : 'Redo'}
                    >
                      <Redo className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <span className="text-[11px] font-semibold text-slate-500 tabular-nums shrink-0">
                    {selectedPreset.id === 'free'
                      ? 'Free Crop'
                      : `${selectedPreset.width} × ${selectedPreset.height} mm`}
                  </span>
                )}
              </div>

              {/* Scrollable Controls Body */}
              <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-3.5 pb-8 space-y-3 custom-scrollbar">
                
                {/* STEP 1: CROP & ALIGN */}
                {step === 'crop' && (
                  <div className="space-y-3">
                    <p className="bg-slate-50 border border-slate-200/80 text-slate-600 p-2.5 rounded-lg text-[11px] leading-snug">
                      Drag corners to refine framing, pinch or scroll to zoom, or tap Auto Align above.
                    </p>
                  </div>
                )}

                {/* STEP 2: STUDIO BACKGROUND */}
                {step === 'edit' && (activeEditTool === 'background' || activeEditTool === null) && (
                  <div className="space-y-3">
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={removeBackground}
                        disabled={isProcessing}
                        className="flex-1 py-2 px-2.5 bg-[#0F172A] hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-60 shadow-xs cursor-pointer"
                      >
                        {isProcessing ? (
                          <span>{statusText || 'Processing...'}</span>
                        ) : (
                          <>
                            <Sparkles className="w-3.5 h-3.5 text-[#F97316]" />
                            <span>AI Auto Remove</span>
                          </>
                        )}
                      </button>
                      {bgRemovedImageSrc && (
                        <button
                          type="button"
                          onClick={handleResetCutout}
                          className="py-2 px-2.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1 cursor-pointer"
                          title="Restore Original Photo"
                        >
                          <Undo className="w-3.5 h-3.5 text-slate-500" />
                          <span>Original</span>
                        </button>
                      )}
                      <button
                        type="button"
                        data-touchup-popover="true"
                        data-touchup-keep-open="true"
                        onClick={() => {
                          setActiveEditTool('touchup');
                          setIsManualMode(true);
                          setIsPreviewTouchupOpen(true);
                        }}
                        className="py-2 px-2.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                        title="Open Manual Touchup tools"
                      >
                        <Scissors className="w-3.5 h-3.5" />
                        <span>Touchup</span>
                      </button>
                    </div>

                    <div>
                      <h3 className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                        <Wand2 className="w-3 h-3" /> Background Colour
                      </h3>
                      <div className="grid grid-cols-5 gap-1.5">
                        {COLORS.map((color) => (
                          <button
                            key={color.name}
                            type="button"
                            onClick={() => setBgColor(color.value)}
                            className={`h-8 rounded-lg border-2 transition-all flex items-center justify-center cursor-pointer ${
                              bgColor === color.value
                                ? 'border-[#F97316] scale-105 shadow-sm'
                                : 'border-slate-200 hover:border-slate-300'
                            }`}
                            style={{
                              background:
                                color.value === 'transparent'
                                  ? 'repeating-conic-gradient(#e2e8f0 0% 25%, transparent 0% 50%) 50% / 8px 8px'
                                  : color.value,
                            }}
                            title={color.name}
                          >
                            {bgColor === color.value &&
                              color.value !== '#ffffff' &&
                              color.value !== '#eeeeee' &&
                              color.value !== '#E6F0FF' &&
                              color.value !== 'transparent' && (
                                <Check className="w-3.5 h-3.5 text-white" />
                              )}
                            {bgColor === color.value &&
                              (color.value === '#ffffff' ||
                                color.value === '#eeeeee' ||
                                color.value === '#E6F0FF' ||
                                color.value === 'transparent') && (
                                <Check className="w-3.5 h-3.5 text-slate-900" />
                              )}
                          </button>
                        ))}
                        <div
                          className={`relative h-8 rounded-lg border-2 overflow-hidden transition-all ${
                            bgColor === 'custom'
                              ? 'border-[#F97316] scale-105 shadow-sm'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <input
                            type="color"
                            value={customColor}
                            onChange={(e) => {
                              setCustomColor(e.target.value);
                              setBgColor('custom');
                            }}
                            className="absolute -top-2 -left-2 w-14 h-14 cursor-pointer"
                            title="Custom Color"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (customBgImage) setBgColor('custom-image');
                            else bgUploadInputRef.current?.click();
                          }}
                          className={`h-8 rounded-lg border-2 transition-all flex items-center justify-center overflow-hidden cursor-pointer ${
                            bgColor === 'custom-image'
                              ? 'border-[#F97316] scale-105 shadow-sm'
                              : 'border-dashed border-slate-300 hover:border-[#F97316] bg-slate-50'
                          }`}
                          style={
                            customBgImage
                              ? {
                                  backgroundImage: `url(${customBgImage})`,
                                  backgroundSize: 'cover',
                                  backgroundPosition: 'center',
                                }
                              : undefined
                          }
                          title="Custom Background Image"
                        >
                          {!customBgImage && <Upload className="w-3.5 h-3.5 text-slate-600" />}
                        </button>
                      </div>
                    </div>

                    <input
                      ref={bgUploadInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = (ev) => {
                          const src = ev.target?.result as string;
                          const img = new Image();
                          img.onload = () => {
                            customBgImgRef.current = img;
                            setCustomBgImage(src);
                            setBgColor('custom-image');
                          };
                          img.src = src;
                        };
                        reader.readAsDataURL(file);
                        e.target.value = '';
                      }}
                    />

                    {bgColor === 'custom-image' && (
                      <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => bgUploadInputRef.current?.click()}
                          className="text-xs font-semibold text-slate-700 hover:text-[#EA580C] flex items-center gap-1.5 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" /> {customBgImage ? 'Change BG Image' : 'Upload BG Image'}
                        </button>
                        {customBgImage && (
                          <button
                            type="button"
                            onClick={() => {
                              setCustomBgImage(null);
                              customBgImgRef.current = null;
                              setBgColor('transparent');
                            }}
                            className="text-[11px] font-semibold text-red-600 hover:underline cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* STEP 3: MANUAL TOUCHUP (BRUSH SIZE ONLY BELOW PREVIEW) */}
                {step === 'edit' && activeEditTool === 'touchup' && (
                  <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 space-y-2" data-touchup-keep-open="true">
                    {/* Visual Round Brush Preview + Size */}
                    <div className="flex items-center gap-2.5 p-1.5 bg-white rounded-lg border border-slate-200 shadow-xs">
                      <div className="w-9 h-9 rounded-md bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0 relative overflow-hidden" title="Live Round Brush Preview">
                        <div
                          className="rounded-full border-2 border-white shadow-sm ring-1 ring-black/40 transition-all duration-75 flex items-center justify-center"
                          style={{
                            width: `${Math.min(32, Math.max(8, brushSize * 0.34))}px`,
                            height: `${Math.min(32, Math.max(8, brushSize * 0.34))}px`,
                            backgroundColor:
                              touchupTool === 'restore'
                                ? 'rgba(59, 130, 246, 0.45)'
                                : touchupTool === 'smooth'
                                  ? 'rgba(139, 92, 246, 0.45)'
                                  : touchupTool === 'dehalo'
                                    ? 'rgba(16, 185, 129, 0.45)'
                                    : touchupTool === 'retouch'
                                      ? 'rgba(245, 158, 11, 0.45)'
                                      : touchupTool === 'acne-remove'
                                        ? 'rgba(244, 63, 94, 0.45)'
                                        : touchupTool === 'face-clean'
                                          ? 'rgba(14, 165, 233, 0.45)'
                                          : touchupTool === 'skin-glow'
                                            ? 'rgba(234, 179, 8, 0.45)'
                                            : 'rgba(239, 68, 68, 0.45)',
                          }}
                        >
                          <div className="w-1 h-1 rounded-full bg-white shadow-xs" />
                        </div>
                      </div>
                      <div className="flex-1 space-y-0.5">
                        <div className="flex justify-between text-[11px] text-slate-700">
                          <span className="font-semibold">Brush Size</span>
                          <span className="font-bold text-[#EA580C] tabular-nums">{brushSize}px</span>
                        </div>
                        <input
                          type="range"
                          min="5"
                          max="100"
                          value={brushSize}
                          onChange={(e) => {
                            setIsManualMode(true);
                            setBrushSize(Number(e.target.value));
                          }}
                          className="w-full accent-[#F97316] cursor-pointer"
                          aria-label="Brush Size"
                        />
                      </div>
                    </div>

                    {/* Quick Size Presets */}
                    <div className="flex items-center gap-1">
                      {[10, 20, 35, 50, 75].map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => {
                            setIsManualMode(true);
                            setBrushSize(val);
                          }}
                          className={`flex-1 py-1 px-1 text-[10px] font-semibold rounded border transition-all text-center tabular-nums cursor-pointer ${
                            brushSize === val
                              ? 'bg-[#F97316] text-white border-[#F97316] shadow-xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {val}px
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                    {/* STEP 4: FORMAL SUIT / OUTFIT */}
                    {step === 'edit' && activeEditTool === 'clothes' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-[11px] font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1">
                          <Shirt className="w-3 h-3" /> Suit Gallery
                        </h3>
                        <div className="flex items-center gap-2">
                          {(bgRemovedImageSrc || croppedImageSrc) && (
                            <button
                              type="button"
                              onClick={() => {
                                setIsDrawing(false);
                                setTouchupCursor(null);
                                setFullTouchupInitialStep('suit');
                                setIsFullTouchupOpen(true);
                              }}
                              className="px-1.5 py-0.5 rounded border border-[#F97316]/40 bg-orange-50 text-[#EA580C] hover:bg-[#F97316] hover:text-white transition-colors flex items-center gap-1 text-[10px] font-bold cursor-pointer"
                              title="Adjust suit in full-view studio with 1mm hairline handler box"
                            >
                              <Maximize2 className="w-2.5 h-2.5" />
                              <span>Full View</span>
                            </button>
                          )}
                          {selectedSuitId && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedSuitId(null);
                                setProcessedSuit(null);
                              }}
                              className="text-[11px] text-red-600 font-semibold hover:underline cursor-pointer"
                            >
                              Remove Suit
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Category Tabs */}
                      <div className="grid grid-cols-3 gap-1 p-0.5 bg-slate-100 rounded-lg border border-slate-200/70">
                        {(
                          [
                            { id: 'all', label: 'All' },
                            { id: 'men', label: 'Men' },
                            { id: 'women', label: 'Women' },
                          ] as { id: SuitCategory; label: string }[]
                        ).map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setSuitCategory(cat.id)}
                            className={`py-1 text-[11px] font-semibold rounded-md transition-all cursor-pointer ${
                              suitCategory === cat.id
                                ? 'bg-white text-[#EA580C] shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {cat.label}
                          </button>
                        ))}
                      </div>

                      {/* Suit Gallery Grid */}
                      <div className="grid grid-cols-3 gap-1.5 max-h-[252px] overflow-y-auto pr-0.5" data-suit-keep-open="true">
                        {/* None Option */}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSuitId(null);
                            setProcessedSuit(null);
                          }}
                          className={`p-1.5 rounded-lg border-2 flex flex-col items-center justify-center gap-1 transition-all h-20 cursor-pointer ${
                            selectedSuitId === null
                              ? 'border-[#F97316] bg-orange-50/50 shadow-xs'
                              : 'border-slate-200 hover:border-slate-300 bg-slate-50'
                          }`}
                        >
                          <X className="w-4 h-4 text-slate-500" />
                          <span className="text-[10px] font-semibold text-slate-700">No Suit</span>
                        </button>

                        {SUIT_CATALOG.filter((s) => suitCategory === 'all' || s.category === suitCategory).map((suit) => (
                          <button
                            key={suit.id}
                            type="button"
                            onClick={() => {
                              if (isManualMode) setIsManualMode(false);
                              setSelectedSuitId(suit.id);
                              setShowSuitHandles(true);
                            }}
                            className={`p-1 rounded-lg border-2 flex flex-col items-center justify-between transition-all h-20 overflow-hidden cursor-pointer ${
                              selectedSuitId === suit.id
                                ? 'border-[#F97316] bg-orange-50/50 shadow-xs'
                                : 'border-slate-200 hover:border-slate-300 bg-slate-50'
                            }`}
                            title={`${suit.name} (${suit.subtitle})`}
                          >
                            <div className="w-full h-12 flex items-center justify-center overflow-hidden">
                              {suitThumbs[suit.id] ? (
                                <img
                                  src={suitThumbs[suit.id]}
                                  alt={suit.name}
                                  className="max-w-full max-h-full object-contain"
                                />
                              ) : (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
                              )}
                            </div>
                            <span className="text-[9px] font-semibold text-slate-800 leading-tight text-center truncate w-full">
                              {suit.name}
                            </span>
                          </button>
                        ))}

                        {/* Custom PNG / Suit Upload */}
                        <button
                          type="button"
                          onClick={() => suitUploadInputRef.current?.click()}
                          className={`p-1.5 rounded-lg border-2 border-dashed flex flex-col items-center justify-center gap-1 transition-all h-20 cursor-pointer ${
                            selectedSuitId === 'custom'
                              ? 'border-[#F97316] bg-orange-50/50'
                              : 'border-slate-300 hover:border-[#F97316] bg-slate-50'
                          }`}
                          title="Upload custom transparent PNG suit"
                        >
                          <Upload className="w-3.5 h-3.5 text-slate-600" />
                          <span className="text-[10px] font-semibold text-slate-700 text-center leading-tight">
                            Custom PNG
                          </span>
                        </button>
                      </div>

                      <input
                        ref={suitUploadInputRef}
                        type="file"
                        accept="image/png,image/webp,image/jpeg"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = (ev) => {
                            const src = ev.target?.result as string;
                            if (src) {
                              if (isManualMode) setIsManualMode(false);
                              setCustomSuitSrc(src);
                              setSelectedSuitId('custom');
                              setShowSuitHandles(true);
                            }
                          };
                          reader.readAsDataURL(file);
                          e.target.value = '';
                        }}
                      />

                      {/* Full Precision Suit Adjustment Controls */}
                      {selectedSuitId && (
                        <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2" data-suit-keep-open="true">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold text-slate-600 uppercase flex items-center gap-1">
                              <Move className="w-3 h-3 text-[#F97316]" /> Adjust Suit Fit
                            </span>
                            {isLoadingSuit && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F97316]" />}
                          </div>

                          {/* Quick Action Row */}
                          <div className="grid grid-cols-4 gap-1">
                            <button
                              type="button"
                              onClick={() => void handleAutoFitSuit()}
                              className="py-1 px-1 bg-[#F97316] text-white rounded-md text-[10px] font-semibold hover:bg-[#EA580C] transition-colors flex items-center justify-center gap-1 cursor-pointer"
                              title="Automatically align suit collar to neck and shoulders"
                            >
                              <Sparkles className="w-3 h-3" /> Auto
                            </button>
                            <button
                              type="button"
                              onClick={() => setSuitTransform((prev) => ({ ...prev, flipX: !prev.flipX }))}
                              className={`py-1 px-1 rounded-md text-[10px] font-semibold border transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                                suitTransform.flipX
                                  ? 'bg-[#0F172A] text-white border-[#0F172A]'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                              title="Flip suit horizontally"
                            >
                              <FlipHorizontal2 className="w-3 h-3" /> Flip
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowSuitHandles((v) => !v)}
                              className={`py-1 px-1 rounded-md text-[10px] font-semibold border transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                                showSuitHandles
                                  ? 'bg-white text-[#EA580C] border-[#F97316]/40'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                              title="Toggle interactive drag/resize handles on photo"
                            >
                              {showSuitHandles ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />} Box
                            </button>
                            <button
                              type="button"
                              onClick={handleResetSuitAdjustments}
                              className="py-1 px-1 bg-white text-slate-700 border border-slate-200 rounded-md text-[10px] font-semibold hover:bg-slate-100 transition-colors cursor-pointer"
                              title="Reset suit position and size"
                            >
                              Reset
                            </button>
                          </div>

                          {/* Erase / Restore Suit Collar & Edges (Neck stays visible underneath) */}
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              data-touchup-keep-open="true"
                              onClick={() => openSuitEraseTouchup('erase')}
                              className="flex-1 py-1.5 px-2 bg-white hover:bg-orange-50/60 text-slate-900 hover:text-[#EA580C] border border-slate-200 hover:border-[#F97316] rounded-md text-[11px] font-semibold transition-all flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                              title="Erase parts of the suit collar or edges so subject's neck shows cleanly"
                            >
                              <Eraser className="w-3.5 h-3.5 text-[#F97316]" /> Erase Suit (Show Neck)
                            </button>
                            {suitMaskHistoryIndex > 0 && (
                              <button
                                type="button"
                                onClick={clearSuitEraseMask}
                                className="py-1.5 px-2 bg-white text-red-600 border border-red-200 hover:bg-red-50 rounded-md text-[10px] font-semibold transition-colors shrink-0 cursor-pointer"
                                title="Restore all erased suit areas"
                              >
                                Clear Mask
                              </button>
                            )}
                          </div>

                          {/* Precision Nudge Pad */}
                          <div className="flex items-center justify-between gap-2 p-1.5 bg-white rounded-md border border-slate-200">
                            <span className="text-[10px] font-bold text-slate-500 uppercase">Fine Nudge</span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => nudgeSuit(-0.5, 0)}
                                className="p-1 bg-slate-100 hover:bg-slate-200 rounded text-slate-700 cursor-pointer"
                                title="Move Left"
                              >
                                <ChevronLeft className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => nudgeSuit(0, -0.5)}
                                className="p-1 bg-slate-100 hover:bg-slate-200 rounded text-slate-700 cursor-pointer"
                                title="Move Up"
                              >
                                <ChevronUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setSuitTransform((prev) => ({ ...prev, x: 0 }))}
                                className="px-1.5 py-0.5 bg-slate-100 hover:bg-slate-200 rounded text-[9px] font-bold text-slate-700 cursor-pointer"
                                title="Center Horizontally"
                              >
                                Ctr
                              </button>
                              <button
                                type="button"
                                onClick={() => nudgeSuit(0, 0.5)}
                                className="p-1 bg-slate-100 hover:bg-slate-200 rounded text-slate-700 cursor-pointer"
                                title="Move Down"
                              >
                                <ChevronDown className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => nudgeSuit(0.5, 0)}
                                className="p-1 bg-slate-100 hover:bg-slate-200 rounded text-slate-700 cursor-pointer"
                                title="Move Right"
                              >
                                <ChevronRight className="w-3 h-3" />
                              </button>
                            </div>
                          </div>

                          {/* Position, Scale, Shoulder Width, Height, Rotation Sliders */}
                          <div className="space-y-1.5">
                            <div>
                              <div className="flex justify-between text-[11px] font-semibold text-slate-700 mb-0.5">
                                <span>Left / Right (X)</span>
                                <span className="tabular-nums text-[#EA580C]">{suitTransform.x > 0 ? `+${suitTransform.x.toFixed(1)}` : suitTransform.x.toFixed(1)}%</span>
                              </div>
                              <input
                                type="range"
                                min="-40"
                                max="40"
                                step="0.5"
                                value={suitTransform.x}
                                onChange={(e) => setSuitTransform((prev) => ({ ...prev, x: Number(e.target.value) }))}
                                className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
                              />
                            </div>

                            <div>
                              <div className="flex justify-between text-[11px] font-semibold text-slate-700 mb-0.5">
                                <span>Up / Down (Collar Y)</span>
                                <span className="tabular-nums text-[#EA580C]">{suitTransform.y.toFixed(1)}%</span>
                              </div>
                              <input
                                type="range"
                                min="30"
                                max="105"
                                step="0.5"
                                value={suitTransform.y}
                                onChange={(e) => setSuitTransform((prev) => ({ ...prev, y: Number(e.target.value) }))}
                                className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
                              />
                            </div>

                            <div>
                              <div className="flex justify-between text-[11px] font-semibold text-slate-700 mb-0.5">
                                <span>Overall Size</span>
                                <span className="tabular-nums text-[#EA580C]">{Math.round(suitTransform.scale * 100)}%</span>
                              </div>
                              <input
                                type="range"
                                min="0.45"
                                max="1.80"
                                step="0.01"
                                value={suitTransform.scale}
                                onChange={(e) => setSuitTransform((prev) => ({ ...prev, scale: Number(e.target.value) }))}
                                className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
                              />
                            </div>

                            <div>
                              <div className="flex justify-between text-[11px] font-semibold text-slate-700 mb-0.5">
                                <span>Shoulder Width</span>
                                <span className="tabular-nums text-[#EA580C]">{Math.round(suitTransform.scaleX * 100)}%</span>
                              </div>
                              <input
                                type="range"
                                min="0.70"
                                max="1.45"
                                step="0.01"
                                value={suitTransform.scaleX}
                                onChange={(e) => setSuitTransform((prev) => ({ ...prev, scaleX: Number(e.target.value) }))}
                                className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
                              />
                            </div>

                            <div>
                              <div className="flex justify-between text-[11px] font-semibold text-slate-700 mb-0.5">
                                <span>Torso Height</span>
                                <span className="tabular-nums text-[#EA580C]">{Math.round(suitTransform.scaleY * 100)}%</span>
                              </div>
                              <input
                                type="range"
                                min="0.70"
                                max="1.50"
                                step="0.01"
                                value={suitTransform.scaleY}
                                onChange={(e) => setSuitTransform((prev) => ({ ...prev, scaleY: Number(e.target.value) }))}
                                className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
                              />
                            </div>

                            <div>
                              <div className="flex justify-between text-[11px] font-semibold text-slate-700 mb-0.5">
                                <span>Tilt / Rotation</span>
                                <span className="tabular-nums text-[#EA580C]">{suitTransform.rotation > 0 ? `+${suitTransform.rotation}` : suitTransform.rotation}°</span>
                              </div>
                              <input
                                type="range"
                                min="-25"
                                max="25"
                                step="0.5"
                                value={suitTransform.rotation}
                                onChange={(e) => setSuitTransform((prev) => ({ ...prev, rotation: Number(e.target.value) }))}
                                className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
                              />
                            </div>
                          </div>

                          {/* Clean Old Shoulders (when BG removed) */}
                          {bgRemovedImageSrc && (
                            <div className="pt-2 border-t border-slate-200 space-y-2">
                              <label className="flex items-center justify-between cursor-pointer">
                                <span className="text-[11px] font-semibold text-slate-700">Hide Old Shoulders</span>
                                <input
                                  type="checkbox"
                                  checked={suitTransform.hideOldClothes}
                                  onChange={(e) =>
                                    setSuitTransform((prev) => ({ ...prev, hideOldClothes: e.target.checked }))
                                  }
                                  className="accent-[#F97316] w-4 h-4"
                                />
                              </label>
                              {suitTransform.hideOldClothes && (
                                <div>
                                  <div className="flex justify-between text-[10px] font-semibold text-slate-600 mb-0.5">
                                    <span>Collar Trim Line</span>
                                    <span className="tabular-nums">{suitTransform.neckCutOffset > 0 ? `+${suitTransform.neckCutOffset}` : suitTransform.neckCutOffset}%</span>
                                  </div>
                                  <input
                                    type="range"
                                    min="-12"
                                    max="12"
                                    step="0.5"
                                    value={suitTransform.neckCutOffset}
                                    onChange={(e) =>
                                      setSuitTransform((prev) => ({ ...prev, neckCutOffset: Number(e.target.value) }))
                                    }
                                    className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
                                  />
                                </div>
                              )}
                            </div>
                          )}

                          {/* Suit Lighting Match */}
                          <div className="pt-2 border-t border-slate-200 space-y-2">
                            <span className="text-[10px] font-bold text-slate-500 uppercase block">Match Suit Lighting</span>
                            <div>
                              <div className="flex justify-between text-[10px] font-semibold text-slate-600 mb-0.5">
                                <span>Brightness</span>
                                <span className="tabular-nums">{suitTransform.brightness}%</span>
                              </div>
                              <input
                                type="range"
                                min="60"
                                max="140"
                                value={suitTransform.brightness}
                                onChange={(e) => setSuitTransform((prev) => ({ ...prev, brightness: Number(e.target.value) }))}
                                className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
                              />
                            </div>
                            <div>
                              <div className="flex justify-between text-[10px] font-semibold text-slate-600 mb-0.5">
                                <span>Contrast</span>
                                <span className="tabular-nums">{suitTransform.contrast}%</span>
                              </div>
                              <input
                                type="range"
                                min="60"
                                max="140"
                                value={suitTransform.contrast}
                                onChange={(e) => setSuitTransform((prev) => ({ ...prev, contrast: Number(e.target.value) }))}
                                className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
                              />
                            </div>
                            <div>
                              <div className="flex justify-between text-[10px] font-semibold text-slate-600 mb-0.5">
                                <span>Saturation</span>
                                <span className="tabular-nums">{suitTransform.saturation}%</span>
                              </div>
                              <input
                                type="range"
                                min="50"
                                max="150"
                                value={suitTransform.saturation}
                                onChange={(e) => setSuitTransform((prev) => ({ ...prev, saturation: Number(e.target.value) }))}
                                className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
                              />
                            </div>
                          </div>

                          <p className="text-[10px] text-slate-500 leading-snug">
                            Tip: Drag directly on the photo to move the suit, use corner handles to resize, side handles for shoulder width, or top handle to tilt.
                          </p>
                        </div>
                      )}

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDownloadSheet('png')}
                          disabled={isProcessing}
                          className="flex-1 py-1.5 px-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg font-semibold text-[11px] transition-colors flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
                          title="Download printable sheet as PNG"
                        >
                          <Download className="w-3.5 h-3.5 text-[#F97316]" />
                          <span>Sheet PNG</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadSheet('jpg')}
                          disabled={isProcessing}
                          className="flex-1 py-1.5 px-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg font-semibold text-[11px] transition-colors flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
                          title="Download printable sheet as JPG"
                        >
                          <Download className="w-3.5 h-3.5 text-[#F97316]" />
                          <span>Sheet JPG</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleDownloadSinglePhoto}
                          disabled={isProcessing}
                          className="w-8 h-8 shrink-0 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg transition-colors flex items-center justify-center disabled:opacity-50 cursor-pointer"
                          title="Download Single Photo (PNG)"
                          aria-label="Download Single Photo (PNG)"
                        >
                          <ImageDown className="w-4 h-4 text-[#F97316]" />
                        </button>
                      </div>
                    </div>
                    )}

                {/* STEP 5: PRINT & EXPORT */}
                {step === 'print' && (
                  <div className="space-y-3">
                    <div>
                      <h3 className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5 flex items-center gap-1">
                        <Layout className="w-3 h-3" /> Paper Sheet Size
                      </h3>
                      <div className="grid grid-cols-2 gap-1.5">
                        {PAPER_SIZES.map((paper) => (
                          <button
                            key={paper.id}
                            type="button"
                            onClick={() => {
                              setPaperSize(paper);
                              setPrintError(null);
                              setPrintNotice(null);
                            }}
                            className={`p-2 rounded-lg border text-left transition-all cursor-pointer ${
                              paperSize.id === paper.id
                                ? 'border-[#F97316] bg-orange-50/50 ring-1 ring-[#F97316]'
                                : 'border-slate-200 hover:border-slate-300 bg-white'
                            }`}
                          >
                            <div className="font-semibold text-[11px] text-slate-900 leading-tight">{paper.name}</div>
                          </button>
                        ))}
                      </div>

                      {paperSize.id === 'custom' && (
                        <div className="grid grid-cols-2 gap-2 mt-2 p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                          <div>
                            <label className="text-[10px] font-bold text-slate-500 uppercase">Width (mm)</label>
                            <input
                              type="number"
                              min="20"
                              value={customPaper.width}
                              onChange={(e) => {
                                setPrintError(null);
                                setCustomPaper({ ...customPaper, width: Math.max(10, Number(e.target.value)) });
                              }}
                              className="w-full p-1.5 mt-0.5 rounded-md border border-slate-300 bg-white text-xs focus:outline-none focus:border-[#F97316]"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-slate-500 uppercase">Height (mm)</label>
                            <input
                              type="number"
                              min="20"
                              value={customPaper.height}
                              onChange={(e) => {
                                setPrintError(null);
                                setCustomPaper({ ...customPaper, height: Math.max(10, Number(e.target.value)) });
                              }}
                              className="w-full p-1.5 mt-0.5 rounded-md border border-slate-300 bg-white text-xs focus:outline-none focus:border-[#F97316]"
                            />
                          </div>
                        </div>
                      )}

                      {paperSize.id === 'custom-grid' && (
                        <div className="grid grid-cols-2 gap-2 mt-2 p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                          <div>
                            <label className="text-[10px] font-bold text-slate-500 uppercase">Photos per Row</label>
                            <input
                              type="number"
                              min="0"
                              max="20"
                              value={customGrid.cols}
                              onChange={(e) => {
                                setPrintError(null);
                                const raw = e.target.value;
                                if (raw === '') {
                                  setCustomGrid((prev) => ({ ...prev, cols: 0 }));
                                  return;
                                }
                                const parsed = Number(raw);
                                if (!Number.isNaN(parsed)) {
                                  setCustomGrid((prev) => ({ ...prev, cols: Math.max(0, Math.min(20, Math.floor(parsed))) }));
                                }
                              }}
                              className="w-full p-1.5 mt-0.5 rounded-md border border-slate-300 bg-white text-xs focus:outline-none focus:border-[#F97316]"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-slate-500 uppercase">Number of Rows</label>
                            <input
                              type="number"
                              min="0"
                              max="20"
                              value={customGrid.rows}
                              onChange={(e) => {
                                setPrintError(null);
                                const raw = e.target.value;
                                if (raw === '') {
                                  setCustomGrid((prev) => ({ ...prev, rows: 0 }));
                                  return;
                                }
                                const parsed = Number(raw);
                                if (!Number.isNaN(parsed)) {
                                  setCustomGrid((prev) => ({ ...prev, rows: Math.max(0, Math.min(20, Math.floor(parsed))) }));
                                }
                              }}
                              className="w-full p-1.5 mt-0.5 rounded-md border border-slate-300 bg-white text-xs focus:outline-none focus:border-[#F97316]"
                            />
                          </div>
                        </div>
                      )}

                      {(() => {
                        const layout = computePrintLayout();
                        return (
                          <div className="mt-2 p-2 bg-orange-50/60 border border-[#F97316]/25 rounded-lg space-y-0.5">
                            <div className="flex justify-between text-[11px] font-semibold text-slate-800">
                              <span>Sheet: {layout.isSingle ? 'A4 Print / Exact Photo' : `${layout.sheetWidthMm} × ${layout.sheetHeightMm} mm`}</span>
                              <span className="text-[#EA580C]">
                                {layout.photoCount} {layout.photoCount === 1 ? 'photo' : 'photos'}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-600 font-medium">
                              Photo: <strong className="text-slate-900">{layout.photoWidthMm.toFixed(1)} × {layout.photoHeightMm.toFixed(1)} mm</strong> ({dpi} DPI) • Use Actual Size / 100%
                            </div>
                          </div>
                        );
                      })()}

                      {printError && (
                        <div className="mt-2 p-2 bg-red-50 border border-red-200 rounded-lg text-xs font-semibold text-red-600">
                          {printError}
                        </div>
                      )}

                      {printNotice && (
                        <div className="mt-2 p-2 bg-blue-50 border border-blue-200 rounded-lg text-xs font-medium text-blue-800">
                          {printNotice}
                        </div>
                      )}
                    </div>

                    {/* Direct Print / Export Actions inside Step 5 */}
                    <div className="pt-2.5 border-t border-slate-100 space-y-1.5">
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={handlePrintSheet}
                          disabled={!finalImageSrc || !printImageElement}
                          className="py-2 px-2.5 bg-[#0F172A] hover:bg-slate-800 text-white rounded-lg font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                          title="Print sheet at exact millimeter size"
                        >
                          <Printer className="w-3.5 h-3.5" /> Print Sheet
                        </button>
                        <button
                          type="button"
                          onClick={handleDownloadPdf}
                          disabled={!finalImageSrc || !printImageElement}
                          className="py-2 px-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 rounded-lg font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                          title="Download exact-size printable PDF"
                        >
                          <FileText className="w-3.5 h-3.5 text-[#F97316]" /> Download PDF
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDownloadSheet('png')}
                          disabled={!finalImageSrc || !printImageElement}
                          className="flex-1 py-1.5 px-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg font-semibold text-xs transition-colors flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
                          title="Download sheet as lossless PNG (with exact DPI)"
                        >
                          <Download className="w-3.5 h-3.5 text-[#F97316]" />
                          <span>Sheet PNG</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadSheet('jpg')}
                          disabled={!finalImageSrc || !printImageElement}
                          className="flex-1 py-1.5 px-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg font-semibold text-xs transition-colors flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
                          title="Download sheet as high-res JPG (with exact DPI)"
                        >
                          <Download className="w-3.5 h-3.5 text-[#F97316]" />
                          <span>Sheet JPG</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleDownloadSinglePhoto}
                          disabled={!finalImageSrc || !printImageElement}
                          className="w-8 h-8 shrink-0 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg transition-colors flex items-center justify-center disabled:opacity-50 cursor-pointer"
                          title="Download Single Photo (PNG)"
                          aria-label="Download Single Photo (PNG)"
                        >
                          <ImageDown className="w-4 h-4 text-[#F97316]" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </aside>

            {/* --- RIGHT COLUMN: STUDIO PREVIEW CARD + RIGHT-SIDE SETTINGS PANEL ON DESKTOP --- */}
            <div className="lg:col-span-8 order-1 lg:order-2 flex flex-col lg:flex-row items-stretch lg:items-start lg:justify-start gap-3 min-w-0">
            <main className="w-full max-w-[560px] mx-auto lg:mx-0 lg:flex-1 min-w-0 bg-white border border-slate-200/90 rounded-xl p-2 sm:p-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col">
              
              {/* Top Preview Controls Bar (Row 1: Zoom + Print/Download Sheet right beside Zoom; Row 2: Contextual Tools) */}
              <div className="relative pb-2 mb-2 border-b border-slate-100 flex flex-col gap-1.5 shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-1.5 min-w-0">
                  <div className="flex flex-wrap min-[380px]:flex-nowrap items-center gap-1 sm:gap-1.5 min-w-0">
                    <div className="flex items-center gap-0.5 bg-slate-50 border border-slate-200/80 px-1 py-0.5 rounded-lg shrink-0" data-touchup-keep-open="true">
                      <button
                        type="button"
                        onClick={() => applyZoom(zoom - (zoom > 1.5 ? 0.25 : 0.15))}
                        disabled={zoom <= 0.21}
                        className="w-6 h-6 sm:w-[24px] sm:h-[26px] flex items-center justify-center hover:bg-slate-200/70 rounded text-slate-700 transition-colors disabled:opacity-35 touch-manipulation cursor-pointer"
                        title="Zoom Out (-)"
                        aria-label="Zoom Out"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>

                      <input
                        type="range"
                        min="0.2"
                        max="5"
                        step="0.05"
                        value={zoom}
                        onChange={(e) => applyZoom(parseFloat(e.target.value))}
                        className="w-12 sm:w-20 lg:w-14 xl:w-20 h-4 bg-transparent rounded-lg appearance-none cursor-pointer accent-[#F97316] touch-none [&::-webkit-slider-runnable-track]:h-1.5 [&::-webkit-slider-runnable-track]:rounded-lg [&::-webkit-slider-runnable-track]:bg-slate-200 [&::-webkit-slider-thumb]:-mt-1"
                        aria-label="Zoom Level"
                      />

                      <button
                        type="button"
                        onClick={() => applyZoom(zoom + (zoom >= 1.5 ? 0.25 : 0.15))}
                        disabled={zoom >= 4.99}
                        className="w-6 h-6 sm:w-[24px] sm:h-[26px] flex items-center justify-center hover:bg-slate-200/70 rounded text-slate-700 transition-colors disabled:opacity-35 touch-manipulation cursor-pointer"
                        title="Zoom In (+)"
                        aria-label="Zoom In"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>

                      <div className="w-px h-3.5 bg-slate-300 mx-0.5" />

                      <button
                        type="button"
                        onClick={() => applyZoom(1)}
                        className="text-[10px] sm:text-[11px] font-semibold px-1 py-0.5 rounded hover:bg-slate-200/70 text-slate-700 tabular-nums transition-colors touch-manipulation cursor-pointer"
                        title="Click to reset zoom to 100% Fit (Ctrl+Scroll or 2-finger pinch also works)"
                      >
                        {Math.round(zoom * 100)}%
                      </button>

                      <button
                        type="button"
                        onClick={() => applyZoom(1)}
                        className="hidden xl:flex w-[24px] h-[26px] items-center justify-center hover:bg-slate-200/70 rounded text-slate-600 transition-colors touch-manipulation cursor-pointer"
                        title="Fit Preview (100%)"
                        aria-label="Fit Preview"
                      >
                        <Maximize2 className="w-3 h-3" />
                      </button>
                    </div>

                    {(step === 'edit' || step === 'print') && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={handlePrintSheet}
                          disabled={!finalImageSrc || !printImageElement || isProcessing}
                          className="h-7 sm:h-[28px] px-1.5 sm:px-2 rounded-md text-[10.5px] sm:text-[11px] font-semibold bg-[#0F172A] hover:bg-slate-800 text-white border border-[#0F172A] flex items-center justify-center gap-1 transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                          title="Print sheet at exact millimeter size"
                          aria-label="Print Sheet"
                        >
                          <Printer className="w-3.5 h-3.5 shrink-0" />
                          <span>Print<span className="hidden min-[420px]:inline"> Sheet</span></span>
                        </button>

                        <div className="relative" data-sheet-download-popover="true">
                          <button
                            type="button"
                            onClick={() => setIsSheetDownloadMenuOpen((prev) => !prev)}
                            disabled={isProcessing || isPreparingImage || (!croppedImageSrc && !finalImageSrc && !printImageElement)}
                            className={`h-7 sm:h-[28px] px-1.5 sm:px-2 rounded-md text-[10.5px] sm:text-[11px] font-semibold border flex items-center justify-center gap-1 transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${
                              isSheetDownloadMenuOpen
                                ? 'bg-orange-50 text-[#EA580C] border-[#F97316]'
                                : 'bg-white hover:bg-slate-50 text-slate-800 border-slate-200'
                            }`}
                            title="Download Printable Sheet (PNG or JPG)"
                            aria-label="Download Sheet PNG or JPG"
                            aria-expanded={isSheetDownloadMenuOpen}
                          >
                            <Download className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                            <span><span className="hidden min-[420px]:inline">Download </span>Sheet</span>
                            <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
                          </button>

                          {isSheetDownloadMenuOpen && (
                            <div className="absolute right-0 sm:left-0 sm:right-auto top-full mt-1.5 w-44 bg-white border border-slate-200 rounded-lg shadow-lg p-1 z-40">
                              <button
                                type="button"
                                onClick={() => handleDownloadSheet('png')}
                                className="w-full px-2.5 py-1.5 rounded-md text-left text-xs font-semibold text-slate-800 hover:bg-orange-50 hover:text-[#EA580C] flex items-center justify-between transition-colors cursor-pointer"
                              >
                                <span className="flex items-center gap-1.5">
                                  <Download className="w-3.5 h-3.5 text-[#F97316]" />
                                  Sheet PNG
                                </span>
                                <span className="text-[10px] font-medium text-slate-400">Lossless</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadSheet('jpg')}
                                className="w-full px-2.5 py-1.5 rounded-md text-left text-xs font-semibold text-slate-800 hover:bg-orange-50 hover:text-[#EA580C] flex items-center justify-between transition-colors cursor-pointer"
                              >
                                <span className="flex items-center gap-1.5">
                                  <Download className="w-3.5 h-3.5 text-[#F97316]" />
                                  Sheet JPG
                                </span>
                                <span className="text-[10px] font-medium text-slate-400">{dpi} DPI</span>
                              </button>
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={handleDownloadSinglePhoto}
                          disabled={isProcessing || isPreparingImage || (!croppedImageSrc && !finalImageSrc && !printImageElement)}
                          className="h-7 w-7 sm:h-[28px] sm:w-[28px] rounded-md bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 flex items-center justify-center transition-colors shrink-0 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                          title="Download Single Photo (PNG)"
                          aria-label="Download Single Photo (PNG)"
                        >
                          <ImageDown className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                        </button>
                      </div>
                    )}

                    {step === 'crop' && imageSrc && !isPreparingImage && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={isAutoAligning}
                          onClick={() => void handleAutoAlignAndCrop()}
                          className="px-2 py-1 bg-orange-50 hover:bg-orange-100 disabled:opacity-50 text-[#EA580C] border border-[#F97316]/25 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          title="Auto align eye tilt and frame passport crop"
                        >
                          {isAutoAligning ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                          <span>Auto Align</span>
                        </button>
                        {Math.abs(alignAngle) >= 0.15 && (
                          <button
                            type="button"
                            onClick={() => {
                              void applyTiltAngle(0);
                            }}
                            className="p-1 hover:bg-slate-100 rounded-md border border-slate-200 text-slate-600 transition-colors cursor-pointer"
                            title="Reset tilt to 0°"
                            aria-label="Reset Tilt"
                          >
                            <RotateCcw className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {step === 'crop' && (
                    <span className="text-[11px] font-medium text-slate-500 hidden sm:inline tabular-nums whitespace-nowrap shrink-0">
                      {selectedPreset.id === 'free'
                        ? 'Free Ratio'
                        : `${selectedPreset.width} × ${selectedPreset.height} mm`}
                    </span>
                  )}
                </div>

                {(step === 'edit' || step === 'print') && (
                  <div className="w-full min-w-0 flex flex-wrap items-center justify-between gap-1 sm:gap-1.5">
                    <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
                      {step === 'edit' && (
                        <>
                          <button
                            type="button"
                            data-touchup-popover="true"
                            data-touchup-keep-open="true"
                            onClick={() => {
                              setIsPreviewLightingOpen(false);
                              setIsPreviewDpiOpen(false);
                              setIsPreviewBorderOpen(false);
                              setIsPreviewTouchupOpen((open) => {
                                const next = !open;
                                if (next) {
                                  setActiveEditTool('touchup');
                                  setIsManualMode(true);
                                }
                                return next;
                              });
                            }}
                            className={`h-7 sm:h-auto px-2 py-1 rounded-md text-[11px] font-semibold border flex items-center justify-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              isPreviewTouchupOpen || isManualMode || activeEditTool === 'touchup'
                                ? 'bg-orange-50 text-[#EA580C] border-[#F97316]/40 shadow-xs'
                                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                            title="Manual Touchup Tools"
                            aria-label="Manual Touchup Tools"
                            aria-expanded={isPreviewTouchupOpen}
                          >
                            <Scissors className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                            <span>Touchup</span>
                          </button>

                          {(bgRemovedImageSrc || croppedImageSrc) && (
                            <button
                              type="button"
                              data-touchup-keep-open="true"
                              onClick={() => {
                                setIsDrawing(false);
                                setTouchupCursor(null);
                                setFullTouchupInitialStep('touchup');
                                setIsFullTouchupOpen(true);
                              }}
                              className="h-7 sm:h-auto px-1.5 py-1 rounded-md text-[11px] font-semibold border border-[#F97316]/35 bg-orange-50/70 hover:bg-[#F97316] text-[#EA580C] hover:text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                              title="Open Full-View Touchup Studio"
                              aria-label="Open Full-View Touchup Studio"
                            >
                              <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                            </button>
                          )}

                          <button
                            type="button"
                            data-lighting-popover="true"
                            onClick={() => {
                              setIsPreviewTouchupOpen(false);
                              setIsPreviewDpiOpen(false);
                              setIsPreviewBorderOpen(false);
                              setIsPreviewLightingOpen((open) => {
                                const next = !open;
                                if (next) {
                                  setLightingPopoverTarget(
                                    selectedSuitId && activeEditTool === 'clothes' ? 'suit' : 'photo',
                                  );
                                }
                                return next;
                              });
                            }}
                            className={`h-7 sm:h-auto px-2 py-1 rounded-md text-[11px] font-semibold border flex items-center justify-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              isPreviewLightingOpen ||
                              brightness !== 100 ||
                              contrast !== 100 ||
                              saturation !== 100 ||
                              (selectedSuitId &&
                                (suitTransform.brightness !== 100 ||
                                  suitTransform.contrast !== 100 ||
                                  suitTransform.saturation !== 100))
                                ? 'bg-orange-50 text-[#EA580C] border-[#F97316]/40 shadow-xs'
                                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                            title="Adjust Photo & Suit Lighting"
                            aria-label="Lighting Adjustment"
                            aria-expanded={isPreviewLightingOpen}
                          >
                            <Sun className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                            <span>Lighting</span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        data-dpi-popover="true"
                        onClick={() => {
                          setIsPreviewTouchupOpen(false);
                          setIsPreviewLightingOpen(false);
                          setIsPreviewBorderOpen(false);
                          setIsPreviewDpiOpen((open) => !open);
                        }}
                        className={`h-7 sm:h-auto px-2 py-1 rounded-md text-[11px] font-semibold border flex items-center justify-center gap-1 transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                          isPreviewDpiOpen || dpi !== 300
                            ? 'bg-orange-50 text-[#EA580C] border-[#F97316]/40 shadow-xs'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                        title="Adjust Print Resolution (DPI)"
                        aria-label="Print Resolution (DPI)"
                        aria-expanded={isPreviewDpiOpen}
                      >
                        <Gauge className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                        <span>{dpi} DPI</span>
                      </button>

                      <button
                        type="button"
                        data-border-popover="true"
                        onClick={() => {
                          setIsPreviewTouchupOpen(false);
                          setIsPreviewLightingOpen(false);
                          setIsPreviewDpiOpen(false);
                          setIsPreviewBorderOpen((open) => !open);
                        }}
                        className={`h-7 sm:h-auto px-2 py-1 rounded-md text-[11px] font-semibold border flex items-center justify-center gap-1 transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                          isPreviewBorderOpen || hasBorder
                            ? 'bg-orange-50 text-[#EA580C] border-[#F97316]/40 shadow-xs'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                        title="Toggle & Adjust Black Frame Border (1px–6px)"
                        aria-label="Photo Frame"
                        aria-expanded={isPreviewBorderOpen}
                      >
                        <Square className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                        <span>Frame {hasBorder ? `${borderThickness}px` : 'Off'}</span>
                      </button>

                      {step === 'edit' && selectedSuitId && !isManualMode && (
                        <div className="flex items-center gap-1" data-suit-keep-open="true">
                          <button
                            type="button"
                            onClick={() => void handleAutoFitSuit()}
                            className="h-7 sm:h-auto px-2 py-1 bg-orange-50 hover:bg-orange-100 text-[#EA580C] border border-[#F97316]/25 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            title="Auto-align suit to neck and shoulders"
                          >
                            <Sparkles className="w-3 h-3" /> Auto-Fit
                          </button>
                          <button
                            type="button"
                            data-touchup-keep-open="true"
                            onClick={() => openSuitEraseTouchup('erase')}
                            className="h-7 sm:h-auto px-2 py-1 bg-slate-100 hover:bg-orange-50 hover:text-[#EA580C] text-slate-800 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            title="Erase suit collar/edges while keeping subject neck visible"
                          >
                            <Eraser className="w-3 h-3" /> Erase Suit
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowSuitHandles((v) => !v)}
                            className={`h-7 sm:h-auto px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              showSuitHandles
                                ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                                : 'bg-[#F97316] hover:bg-[#EA580C] text-white shadow-xs'
                            }`}
                            title="Show or hide suit adjustment handles"
                          >
                            {showSuitHandles ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                            {showSuitHandles ? 'Hide Box' : 'Show Box'}
                          </button>
                        </div>
                      )}

                      {step === 'edit' && isManualMode && touchupTarget === 'suit' && processedSuit && (
                        <div className="flex items-center gap-1">
                          <span className="px-2 py-0.5 bg-orange-50 text-[#EA580C] border border-[#F97316]/25 rounded-md text-[10px] font-semibold whitespace-nowrap">
                            Suit Erase Mode (Neck Protected)
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setTouchupTarget('photo');
                              setTouchupCursor(null);
                              setActiveEditTool('clothes');
                              setIsManualMode(false);
                            }}
                            className="px-2 py-0.5 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-md text-[10px] font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Check className="w-3 h-3" /> Done
                          </button>
                        </div>
                      )}
                    </div>

                    <span className="text-[11px] font-medium text-slate-500 hidden sm:inline tabular-nums whitespace-nowrap shrink-0 ml-auto">
                      {selectedPreset.id === 'free'
                        ? 'Free Ratio'
                        : `${selectedPreset.width} × ${selectedPreset.height} mm`}
                    </span>
                  </div>
                )}
              </div>

              {/* Preview Stage with Left Back Button and Right Next Button */}
              <div className="flex items-stretch gap-1.5 sm:gap-2 flex-1">
                <button
                  type="button"
                  onClick={handleStudioBack}
                  className="self-center flex flex-col items-center justify-center gap-0.5 w-10 sm:w-[54px] py-2.5 sm:py-3 px-1 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 hover:border-slate-300 text-slate-700 hover:text-[#0F172A] transition-all shrink-0 cursor-pointer shadow-xs"
                  title={activeStudioStep === 1 ? 'Cancel and return to upload' : 'Go to previous step'}
                  aria-label={activeStudioStep === 1 ? 'Cancel' : 'Back'}
                >
                  <ArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                  <span className="text-[10px] font-bold leading-tight whitespace-nowrap">
                    {activeStudioStep === 1 ? 'Cancel' : 'Back'}
                  </span>
                </button>

                {/* Neutral Slate Studio Stage (supports 2-finger pinch/pan & Ctrl+wheel zoom) */}
                <div
                  ref={printPreviewAreaRef}
                  onDoubleClick={(e) => {
                    if (isManualMode) return;
                    const target = e.target as HTMLElement | null;
                    if (target?.closest('.ReactCrop__drag-handle') || target?.closest('[data-suit-handle]')) return;
                    applyZoom(zoom > 1.35 ? 1 : 2, e.clientX, e.clientY);
                  }}
                  style={{ touchAction: isManualMode ? 'none' : 'pan-x pan-y' }}
                  className="flex-1 min-w-0 h-[27dvh] min-h-[190px] max-h-[250px] sm:h-[290px] sm:max-h-[310px] lg:h-[325px] lg:min-h-[300px] lg:max-h-[340px] overflow-auto p-2 sm:p-3 bg-[#F1F5F9] border border-slate-200/80 rounded-lg overscroll-contain"
                >
                  <div className="min-h-full flex items-center justify-center m-auto w-max min-w-full">
                  
                  {step === 'crop' && isPreparingImage && (
                    <div className="flex flex-col items-center justify-center p-6 text-center text-slate-600 gap-3">
                      <Loader2 className="w-8 h-8 animate-spin text-[#F97316]" />
                      <span className="text-xs sm:text-sm font-semibold">Preparing image...</span>
                    </div>
                  )}

                  {step === 'crop' && !isPreparingImage && imageLoadError && (
                    <div className="bg-white border border-red-200 rounded-2xl p-5 sm:p-6 max-w-sm text-center shadow-sm space-y-3">
                      <div className="w-10 h-10 rounded-full bg-red-50 text-red-500 flex items-center justify-center mx-auto">
                        <X className="w-5 h-5" />
                      </div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">Unable to Open Image</h3>
                      <p className="text-xs text-slate-600">{imageLoadError}</p>
                      <button
                        type="button"
                        onClick={onReset}
                        className="px-4 py-2 bg-[#F97316] text-white rounded-xl text-xs font-semibold hover:bg-[#EA580C] transition-colors cursor-pointer"
                      >
                        Choose Another Photo
                      </button>
                    </div>
                  )}

                  {step === 'crop' && !isPreparingImage && !imageLoadError && imageSrc && (() => {
                    const natW = cropNaturalDims?.width || imgRef.current?.naturalWidth || 400;
                    const natH = cropNaturalDims?.height || imgRef.current?.naturalHeight || 500;
                    const { baseW, baseH } = getFitCropImgDims(natW, natH);
                    const dispW = Math.max(40, Math.round(baseW * zoom));
                    const dispH = Math.max(40, Math.round(baseH * zoom));
                    return (
                      <ReactCrop
                        crop={crop}
                        onChange={(_, percentCrop) => setCrop(percentCrop)}
                        onComplete={(c, pc) => {
                          setCompletedCrop(c);
                          setCompletedPercentCrop(pc);
                        }}
                        aspect={selectedPreset.id !== 'free' ? selectedPreset.width / selectedPreset.height : undefined}
                        className="shadow-lg rounded-sm bg-white border border-slate-300 shrink-0"
                      >
                        <img
                          ref={imgRef}
                          src={imageSrc}
                          alt="Upload"
                          decoding="async"
                          onLoad={onImageLoad}
                          onError={() => {
                            setImageLoadError('This image format could not be decoded by your browser. Please select a standard JPG, PNG, or WebP photo.');
                          }}
                          style={{
                            width: `${dispW}px`,
                            height: `${dispH}px`,
                            maxWidth: 'none',
                            maxHeight: 'none',
                            display: 'block',
                            imageRendering: 'auto',
                            boxShadow: '0 16px 36px -12px rgba(15, 23, 42, 0.25)',
                          }}
                        />
                      </ReactCrop>
                    );
                  })()}

                  {step === 'edit' && (() => {
                    const { frameW, frameH, canvasCssW, canvasCssH } = getManualCanvasCssDims(canvasDims);
                    const suitBox = !isManualMode && processedSuit ? getSuitFrameBox(canvasCssW, canvasCssH, processedSuit, suitTransform) : null;
                    const visibleSuitBox = (() => {
                      if (!suitBox) return null;
                      const rotPad = Math.min(20, Math.abs(suitBox.rotation) * 0.7);
                      const padX = Math.min(Math.floor(canvasCssW * 0.12), 10 + rotPad);
                      const padTop = Math.min(Math.floor(canvasCssH * 0.12), 10 + rotPad);
                      const padBot = Math.min(Math.floor(canvasCssH * 0.12), 10 + rotPad);
                      const minSpan = 44;

                      const rawLeft = suitBox.cx - suitBox.width / 2;
                      const rawRight = suitBox.cx + suitBox.width / 2;
                      const rawTop = suitBox.cy - suitBox.height / 2;
                      const rawBottom = suitBox.cy + suitBox.height / 2;

                      const left = Math.max(padX, Math.min(canvasCssW - padX - minSpan, rawLeft));
                      const right = Math.min(canvasCssW - padX, Math.max(left + minSpan, rawRight));
                      const top = Math.max(padTop, Math.min(canvasCssH - padBot - minSpan, rawTop));
                      const bottom = Math.min(canvasCssH - padBot, Math.max(top + minSpan, rawBottom));

                      const width = Math.max(minSpan, right - left);
                      const height = Math.max(minSpan, bottom - top);
                      const cx = left + width / 2;
                      const cy = top + height / 2;
                      const pivotLeftPct = Math.max(4, Math.min(96, ((suitBox.anchorX - left) / width) * 100));
                      const pivotTopPct = Math.max(4, Math.min(96, ((suitBox.anchorY - top) / height) * 100));
                      const rotateInsideTop = top < 34;

                      return {
                        cx,
                        cy,
                        width,
                        height,
                        rotation: suitBox.rotation,
                        pivotLeftPct,
                        pivotTopPct,
                        rotateInsideTop,
                      };
                    })();

                    return (
                    <div
                      ref={editFrameRef}
                      data-touchup-preview="true"
                      className={`relative shadow-lg ${hasBorder ? 'rounded-none' : 'rounded-sm'} overflow-hidden flex items-center justify-center shrink-0 select-none`}
                      style={{
                        width: `${frameW}px`,
                        height: `${frameH}px`,
                        boxShadow: '0 16px 36px -12px rgba(15, 23, 42, 0.25)',
                      }}
                    >
                      <div
                        className={`relative ${hasBorder ? 'rounded-none' : 'rounded-sm'} overflow-hidden flex items-center justify-center shrink-0`}
                        style={{
                          width: `${canvasCssW}px`,
                          height: `${canvasCssH}px`,
                          backgroundColor:
                            (isManualMode && showTouchupChecker) || bgColor === 'transparent' || bgColor === 'custom-image'
                              ? 'transparent'
                              : bgColor === 'custom'
                                ? customColor
                                : bgColor,
                          backgroundImage:
                            (isManualMode && showTouchupChecker) || bgColor === 'transparent'
                              ? 'repeating-conic-gradient(#cbd5e1 0% 25%, #ffffff 0% 50%) 50% / 10px 10px'
                              : 'none',
                        }}
                      >
                      {isManualMode ? (
                        <div
                          className="flex items-center justify-center w-full h-full relative"
                          onMouseEnter={(e) => updateTouchupCursor(e, false)}
                          onMouseMove={(e) => updateTouchupCursor(e, false)}
                          onMouseLeave={() => setTouchupCursor(null)}
                        >
                          {!showTouchupChecker && bgColor === 'custom-image' && customBgImage && (
                            <img src={customBgImage} alt="" className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none" />
                          )}
                          <div
                            className="relative shrink-0"
                            style={{
                              width: `${canvasCssW}px`,
                              height: `${canvasCssH}px`,
                            }}
                          >
                            {/* Rear Suit Collar Layer (behind subject cutout) */}
                            <canvas
                              ref={touchupSuitBackRef}
                              className="absolute inset-0 z-[5] block pointer-events-none select-none"
                              style={{
                                width: `${canvasCssW}px`,
                                height: `${canvasCssH}px`,
                                imageRendering: 'auto',
                              }}
                            />
                            {/* Interactive Subject Touchup Canvas */}
                            <canvas
                              ref={touchupCanvasRef}
                              onMouseDown={(e) => { updateTouchupCursor(e, false); startDrawing(e); }}
                              onMouseMove={(e) => { updateTouchupCursor(e, false); draw(e); }}
                              onMouseUp={stopDrawing}
                              onMouseLeave={() => { setTouchupCursor(null); stopDrawing(); }}
                              onTouchStart={(e) => { updateTouchupCursor(e, true); startDrawing(e); }}
                              onTouchMove={(e) => { updateTouchupCursor(e, true); draw(e); }}
                              onTouchEnd={stopDrawing}
                              className="relative z-10 block cursor-none touch-none select-none"
                              style={{
                                width: `${canvasCssW}px`,
                                height: `${canvasCssH}px`,
                                filter: `brightness(${brightness}%) contrast(${contrast + (isUltraHD ? 15 : 0)}%) saturate(${saturation + (isUltraHD ? 20 : 0)}%)`,
                                backgroundColor: 'transparent',
                                imageRendering: 'auto',
                              }}
                            />
                            {/* Front Tailored Suit Layer (live over subject, supports suit erase/restore) */}
                            <canvas
                              ref={touchupSuitFrontRef}
                              className="absolute inset-0 z-20 block pointer-events-none select-none"
                              style={{
                                width: `${canvasCssW}px`,
                                height: `${canvasCssH}px`,
                                imageRendering: 'auto',
                              }}
                            />
                          </div>
                        </div>
                      ) : (
                        <>
                          <canvas
                            ref={editLiveCanvasRef}
                            className={`w-full h-full object-contain block transition-opacity duration-200 ${isProcessingFilters ? 'opacity-50' : 'opacity-100'}`}
                            style={{ imageRendering: 'auto' }}
                          />
                          {isProcessing && <AiScannerOverlay statusText={statusText} />}
                        </>
                      )}

                      {/* Interactive Direct-Manipulation Suit Handles (Strictly bounded inside visible photo preview) */}
                      {!isManualMode && visibleSuitBox && showSuitHandles && !isProcessing && !isProcessingFilters && (
                            <>
                              {/* Magnetic Center Snap Guide Line while dragging */}
                              {isDraggingSuit && Math.abs(suitTransform.x) < 0.1 && (
                                <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[1.5px] bg-[#F97316]/80 pointer-events-none z-20" />
                              )}

                              <div
                                data-suit-box="true"
                                onPointerDown={(e) => startSuitDrag(e, 'move', frameW, frameH, canvasCssW, canvasCssH)}
                                className="absolute z-20 cursor-move touch-none"
                                style={{
                                  left: `${visibleSuitBox.cx}px`,
                                  top: `${visibleSuitBox.cy}px`,
                                  width: `${visibleSuitBox.width}px`,
                                  height: `${visibleSuitBox.height}px`,
                                  transform: `translate(-50%, -50%) rotate(${visibleSuitBox.rotation}deg)`,
                                }}
                                title="Drag to reposition suit"
                              >
                                {/* Selection Outline */}
                                <div className="absolute inset-0 border-[1.5px] border-dashed border-[#F97316]/95 shadow-[0_0_0_1px_rgba(255,255,255,0.75)] pointer-events-none" />

                                {/* Collar Pivot Marker */}
                                <div
                                  className="absolute -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-[#F97316] border-2 border-white shadow-sm pointer-events-none"
                                  style={{
                                    left: `${visibleSuitBox.pivotLeftPct}%`,
                                    top: `${visibleSuitBox.pivotTopPct}%`,
                                  }}
                                />

                                {/* Top Rotation Handle (flips inside if suit reaches top edge) */}
                                <div
                                  data-suit-handle="true"
                                  onPointerDown={(e) => startSuitDrag(e, 'rotate', frameW, frameH, canvasCssW, canvasCssH)}
                                  className={`absolute left-1/2 -translate-x-1/2 flex flex-col items-center cursor-grab active:cursor-grabbing touch-none ${
                                    visibleSuitBox.rotateInsideTop ? 'top-1.5' : '-top-7'
                                  }`}
                                  title="Drag to tilt / rotate suit"
                                >
                                  <div className="w-5 h-5 rounded-full bg-white border-2 border-[#F97316] shadow-md flex items-center justify-center text-[#F97316] hover:scale-110 transition-transform">
                                    <RotateCw className="w-2.5 h-2.5" />
                                  </div>
                                  {!visibleSuitBox.rotateInsideTop && <div className="w-0.5 h-2 bg-[#F97316]" />}
                                </div>

                                {/* 4 Corner Uniform Scale Handles */}
                                <div
                                  data-suit-handle="true"
                                  onPointerDown={(e) => startSuitDrag(e, 'scale-nw', frameW, frameH, canvasCssW, canvasCssH)}
                                  className="absolute -top-1.5 -left-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-[#F97316] shadow-md cursor-nwse-resize hover:scale-125 transition-transform touch-none"
                                  title="Resize suit"
                                />
                                <div
                                  data-suit-handle="true"
                                  onPointerDown={(e) => startSuitDrag(e, 'scale-ne', frameW, frameH, canvasCssW, canvasCssH)}
                                  className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-[#F97316] shadow-md cursor-nesw-resize hover:scale-125 transition-transform touch-none"
                                  title="Resize suit"
                                />
                                <div
                                  data-suit-handle="true"
                                  onPointerDown={(e) => startSuitDrag(e, 'scale-sw', frameW, frameH, canvasCssW, canvasCssH)}
                                  className="absolute -bottom-1.5 -left-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-[#F97316] shadow-md cursor-nesw-resize hover:scale-125 transition-transform touch-none"
                                  title="Resize suit"
                                />
                                <div
                                  data-suit-handle="true"
                                  onPointerDown={(e) => startSuitDrag(e, 'scale-se', frameW, frameH, canvasCssW, canvasCssH)}
                                  className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-[#F97316] shadow-md cursor-nwse-resize hover:scale-125 transition-transform touch-none"
                                  title="Resize suit"
                                />

                                {/* Left & Right Shoulder Width Handles */}
                                <div
                                  data-suit-handle="true"
                                  onPointerDown={(e) => startSuitDrag(e, 'width-w', frameW, frameH, canvasCssW, canvasCssH)}
                                  className="absolute top-[42%] -left-1.5 -translate-y-1/2 w-3 h-5 rounded-full bg-[#F97316] border-2 border-white shadow-md cursor-ew-resize hover:scale-110 transition-transform touch-none"
                                  title="Adjust shoulder width"
                                />
                                <div
                                  data-suit-handle="true"
                                  onPointerDown={(e) => startSuitDrag(e, 'width-e', frameW, frameH, canvasCssW, canvasCssH)}
                                  className="absolute top-[42%] -right-1.5 -translate-y-1/2 w-3 h-5 rounded-full bg-[#F97316] border-2 border-white shadow-md cursor-ew-resize hover:scale-110 transition-transform touch-none"
                                  title="Adjust shoulder width"
                                />

                                {/* Bottom Torso Height Handle */}
                                <div
                                  data-suit-handle="true"
                                  onPointerDown={(e) => startSuitDrag(e, 'height-s', frameW, frameH, canvasCssW, canvasCssH)}
                                  className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-6 h-2.5 rounded-full bg-[#F97316] border-2 border-white shadow-md cursor-ns-resize hover:scale-110 transition-transform touch-none"
                                  title="Adjust torso height"
                                />
                              </div>
                            </>
                          )}

                        {/* Crisp Solid Black (#000000) Frame Overlay for Live Edit Preview & Manual Touchup */}
                        {hasBorder && (
                          <div
                            data-passport-frame-overlay="true"
                            className="pointer-events-none absolute inset-0 z-30"
                            style={{ border: `${borderThickness}px solid #000000` }}
                          />
                        )}
                      </div>

                      {processingError && (
                        <div className="absolute inset-0 bg-slate-950/50 flex flex-col items-center justify-center z-50 text-white p-2 sm:p-4 backdrop-blur-sm">
                          <div className="bg-slate-900 px-4 py-4 sm:px-6 sm:py-5 rounded-2xl shadow-2xl flex flex-col items-center text-center border border-red-500/30 w-full max-w-[260px] sm:max-w-sm">
                            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-red-500/15 flex items-center justify-center mb-2">
                              <X className="w-4 h-4 sm:w-5 sm:h-5 text-red-400" />
                            </div>
                            <h3 className="text-xs sm:text-base font-bold mb-1">Processing Failed</h3>
                            <p className="text-[11px] sm:text-xs text-slate-300 mb-3 leading-snug">{processingError}</p>
                            <div className="flex flex-col gap-1.5 w-full">
                              <button
                                type="button"
                                onClick={() => croppedImageSrc && removeBackgroundFromSrc(croppedImageSrc)}
                                className="w-full py-2 bg-[#F97316] text-white rounded-xl font-semibold text-xs hover:bg-[#EA580C] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <RefreshCw className="w-3.5 h-3.5" /> Try Again
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setProcessingError(null);
                                  setStep('crop');
                                }}
                                className="w-full py-1.5 bg-white/10 text-slate-200 rounded-lg font-semibold text-[11px] hover:bg-white/20 transition-colors cursor-pointer"
                              >
                                Back to Crop
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                    );
                  })()}

                  {step === 'print' && renderPrintPreview()}

                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleStudioNext}
                  disabled={isStudioNextDisabled}
                  className="self-center flex flex-col items-center justify-center gap-0.5 w-10 sm:w-[54px] py-2.5 sm:py-3 px-1 rounded-xl bg-[#F97316] hover:bg-[#EA580C] active:bg-[#C2410C] text-white transition-all shrink-0 cursor-pointer shadow-sm disabled:opacity-45 disabled:cursor-not-allowed"
                  title={studioNextTitle}
                  aria-label={studioNextTitle}
                >
                  {activeStudioStep === 5 ? (
                    <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                  ) : (
                    <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                  )}
                  <span className="text-[10px] font-bold leading-tight whitespace-nowrap">
                    {activeStudioStep === 5 ? (paperSize.id === 'single' ? 'Save' : 'Export') : 'Next'}
                  </span>
                </button>
              </div>

              {/* Round Shape Brush / Magic Target Cursor Overlay for Desktop & Mobile Touch (fixed viewport, unaffected by zoom/scroll) */}
              {step === 'edit' && isManualMode && touchupCursor && (
                touchupTool === 'magic-erase' && touchupTarget === 'photo' ? (
                  <div
                    className="pointer-events-none fixed z-50 w-6 h-6 -translate-x-1/2 -translate-y-1/2 select-none"
                    style={{
                      left: `${touchupCursor.x}px`,
                      top: `${touchupCursor.y}px`,
                    }}
                  >
                    <div className="absolute inset-0 rounded-full border-2 border-[#F97316] shadow-[0_0_0_1px_rgba(255,255,255,0.95)]" />
                    <div className="absolute top-1/2 left-0 right-0 h-0.5 -translate-y-1/2 bg-[#F97316]" />
                    <div className="absolute left-1/2 top-0 bottom-0 w-0.5 -translate-x-1/2 bg-[#F97316]" />
                  </div>
                ) : (
                  <div
                    className="pointer-events-none fixed z-50 rounded-full -translate-x-1/2 -translate-y-1/2 select-none transition-transform duration-75"
                    style={{
                      left: `${touchupCursor.x}px`,
                      top: `${touchupCursor.y}px`,
                      width: `${getBrushRenderedDiameter()}px`,
                      height: `${getBrushRenderedDiameter()}px`,
                      border: '2px solid rgba(255, 255, 255, 0.95)',
                      boxShadow: '0 0 0 1px rgba(0, 0, 0, 0.8), 0 0 12px rgba(0, 0, 0, 0.4)',
                      backgroundColor:
                        touchupTarget === 'suit' && processedSuit
                          ? touchupTool !== 'restore'
                            ? 'rgba(249, 115, 22, 0.38)'
                            : 'rgba(16, 185, 129, 0.38)'
                          : touchupTool === 'restore'
                            ? 'rgba(59, 130, 246, 0.35)'
                            : touchupTool === 'smooth'
                              ? 'rgba(139, 92, 246, 0.35)'
                              : touchupTool === 'dehalo'
                                ? 'rgba(16, 185, 129, 0.35)'
                                : touchupTool === 'retouch'
                                  ? 'rgba(245, 158, 11, 0.35)'
                                  : touchupTool === 'acne-remove'
                                    ? 'rgba(244, 63, 94, 0.35)'
                                    : touchupTool === 'face-clean'
                                      ? 'rgba(14, 165, 233, 0.35)'
                                      : touchupTool === 'skin-glow'
                                        ? 'rgba(234, 179, 8, 0.35)'
                                        : 'rgba(239, 68, 68, 0.35)',
                    }}
                  >
                    <div className="absolute inset-0 m-auto w-1.5 h-1.5 rounded-full bg-white shadow-xs ring-1 ring-black/70" />
                    {touchupCursor.isTouch && (
                      <>
                        <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 w-0.5 h-2.5 bg-white shadow-xs ring-1 ring-black/60" />
                        <div className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 w-0.5 h-2.5 bg-white shadow-xs ring-1 ring-black/60" />
                        <div className="absolute -left-2.5 top-1/2 -translate-y-1/2 w-2.5 h-0.5 bg-white shadow-xs ring-1 ring-black/60" />
                        <div className="absolute -right-2.5 top-1/2 -translate-y-1/2 w-2.5 h-0.5 bg-white shadow-xs ring-1 ring-black/60" />
                        <div className="absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 bg-black/85 text-white text-[9px] font-bold rounded-full shadow-md whitespace-nowrap border border-white/30 backdrop-blur-xs">
                          {brushSize}px
                        </div>
                      </>
                    )}
                  </div>
                )
              )}

              {/* Mobile & Tablet Inline Settings Window (cleanly below photo preview so preview is never covered) */}
              {previewSettingsPanel && (
                <div className="lg:hidden mt-2.5 pt-2.5 border-t border-slate-100">
                  {previewSettingsPanel}
                </div>
              )}

            </main>

            {/* Desktop Right-Side Settings Window (opens neatly to the right of the photo preview) */}
            {previewSettingsPanel && (
              <div className="hidden lg:block lg:w-[256px] xl:w-[276px] shrink-0">
                {previewSettingsPanel}
              </div>
            )}
            </div>

          </div>

          {/* Mobile Share Bar */}
          <div className="mt-3 sm:hidden bg-white border border-slate-200/90 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <span className="text-xs font-semibold text-slate-700">Share this tool</span>
            <PassportSocialShareIcons />
          </div>
      </div>

      {isFullTouchupOpen && (bgRemovedImageSrc || croppedImageSrc) && (
        <TouchupStudioModal
          mode="passport"
          isOpen={isFullTouchupOpen}
          currentSrc={bgRemovedImageSrc || croppedImageSrc || ''}
          originalSrc={croppedImageSrc || bgRemovedImageSrc || ''}
          initialBgColor={bgColor === 'custom' ? customColor : bgColor}
          initialTool={touchupTool}
          initialStep={fullTouchupInitialStep}
          hasCutoutSubject={Boolean(bgRemovedImageSrc)}
          onClose={() => setIsFullTouchupOpen(false)}
          onCommitTouchup={(dataUrl) => {
            isDrawingUpdateRef.current = false;
            setBgRemovedImageSrc(dataUrl);
            addToHistory(dataUrl);
            updateCanvasFromSrc(dataUrl);
          }}
          onApply={(dataUrl) => {
            isDrawingUpdateRef.current = false;
            setBgRemovedImageSrc(dataUrl);
            addToHistory(dataUrl);
            updateCanvasFromSrc(dataUrl);
            setIsFullTouchupOpen(false);
          }}
          presets={PRESETS.filter((p) => p.id !== 'free')}
          selectedPreset={selectedPreset.id === 'free' ? PRESETS[1] : selectedPreset}
          onSelectPreset={(preset) => {
            const matched = PRESETS.find((p) => p.id === preset.id);
            if (matched) setSelectedPreset(matched);
          }}
          colors={COLORS}
          bgColor={bgColor}
          customColor={customColor}
          customBgImage={customBgImage}
          onSelectBgColor={(val) => setBgColor(val)}
          onChangeCustomColor={(val) => {
            setCustomColor(val);
            setBgColor('custom');
          }}
          onUploadCustomBg={(dataUrl, img) => {
            customBgImgRef.current = img;
            setCustomBgImage(dataUrl);
            setBgColor('custom-image');
          }}
          onClearCustomBg={() => {
            customBgImgRef.current = null;
            setCustomBgImage(null);
            if (bgColor === 'custom-image') setBgColor('#ffffff');
          }}
          onRerunBgRemoval={() => {
            if (croppedImageSrc) {
              removeBackgroundFromSrc(croppedImageSrc);
            }
          }}
          isRemovingBg={isProcessing}
          brightness={brightness}
          contrast={contrast}
          saturation={saturation}
          onChangeBrightness={(v) => setBrightness(v)}
          onChangeContrast={(v) => setContrast(v)}
          onChangeSaturation={(v) => setSaturation(v)}
          onResetAdjustments={() => {
            setBrightness(100);
            setContrast(100);
            setSaturation(100);
            setAppliedAdjustments((prev) => ({
              ...prev,
              brightness: 100,
              contrast: 100,
              saturation: 100,
            }));
          }}
          hasBorder={hasBorder}
          borderThickness={borderThickness}
          onToggleBorder={(v) => setHasBorder(v)}
          onChangeBorderThickness={(v) => setBorderThickness(v)}
          dpi={dpi}
          onChangeDpi={(v) => setDpi(v)}
          suitCategory={suitCategory}
          onChangeSuitCategory={(c) => setSuitCategory(c)}
          selectedSuitId={selectedSuitId}
          onSelectSuit={(id) => {
            if (id === selectedSuitId) {
              if (id) setShowSuitHandles(true);
              return;
            }
            setSelectedSuitId(id);
            hasAutoFittedSuitRef.current = false;
            clearSuitEraseMask();
            if (id) {
              setShowSuitHandles(true);
            } else {
              setProcessedSuit(null);
            }
          }}
          customSuitSrc={customSuitSrc}
          onUploadCustomSuit={(dataUrl) => {
            setCustomSuitSrc(dataUrl);
            setSelectedSuitId('custom');
            hasAutoFittedSuitRef.current = false;
            clearSuitEraseMask();
            setShowSuitHandles(true);
          }}
          processedSuit={processedSuit}
          isLoadingSuit={isLoadingSuit}
          suitThumbs={suitThumbs}
          suitTransform={suitTransform}
          onUpdateSuitTransform={(updater) => setSuitTransform(updater)}
          onAutoFitSuit={() => {
            handleAutoFitSuit();
          }}
          onResetSuit={() => {
            handleResetSuitAdjustments();
          }}
          onNudgeSuit={(dx, dy) => {
            nudgeSuit(dx, dy);
          }}
          suitEraseMaskRef={suitEraseMaskRef}
          suitMaskVersion={suitMaskVersion}
          canUndoSuitMask={suitMaskHistoryIndex > 0}
          canRedoSuitMask={suitMaskHistoryIndex < suitMaskHistory.length - 1}
          onCommitSuitMask={(maskUrl) => {
            addToSuitMaskHistory(maskUrl);
            setSuitMaskVersion((v) => v + 1);
            syncTouchupSuitOverlays();
          }}
          onUndoSuitMask={() => {
            if (suitMaskHistoryIndex > 0) {
              const prevIndex = suitMaskHistoryIndex - 1;
              setSuitMaskHistoryIndex(prevIndex);
              restoreSuitMaskFromDataUrl(suitMaskHistory[prevIndex] || '');
            }
          }}
          onRedoSuitMask={() => {
            if (suitMaskHistoryIndex < suitMaskHistory.length - 1) {
              const nextIndex = suitMaskHistoryIndex + 1;
              setSuitMaskHistoryIndex(nextIndex);
              restoreSuitMaskFromDataUrl(suitMaskHistory[nextIndex] || '');
            }
          }}
          onResetSuitMask={() => {
            clearSuitEraseMask();
            syncTouchupSuitOverlays();
          }}
          paperSizes={PAPER_SIZES}
          paperSize={paperSize}
          onSelectPaperSize={(p) => {
            const matched = PAPER_SIZES.find((item) => item.id === p.id);
            if (matched) setPaperSize(matched);
          }}
          customPaper={customPaper}
          onChangeCustomPaper={(p) => setCustomPaper(p)}
          customGrid={customGrid}
          onChangeCustomGrid={(g) => setCustomGrid(g)}
          computePrintLayout={(activePaper) => {
            const target = activePaper
              ? PAPER_SIZES.find((item) => item.id === activePaper.id) || paperSize
              : paperSize;
            return computePrintLayout(target);
          }}
          onDownloadSingle={handleDownloadSinglePhoto}
          onDownloadSheet={handleDownloadSheet}
          onDownloadPdf={handleDownloadPdf}
          onPrintSheet={handlePrintSheet}
          printError={printError}
          printNotice={printNotice}
          isProcessingExport={isProcessingFilters}
        />
      )}
    </div>
  );
}
