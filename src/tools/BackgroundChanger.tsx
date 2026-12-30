import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Upload,
  Wand2,
  Image as ImageIcon,
  FolderHeart,
  Palette,
  Layers,
  Droplets,
  Eraser,
  Paintbrush,
  RotateCcw,
  Undo2,
  Redo2,
  Download,
  Eye,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Settings,
  Camera,
  Heart,
  Search,
  Trash2,
  Play,
  Pause,
  Volume2,
  VolumeX,
  FlipHorizontal2,
  FlipVertical2,
  Film,
  SlidersHorizontal,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  X,
  Loader2,
  Sun,
  Moon,
  Sparkles,
} from 'lucide-react';
import { ensurePreloaded, removeBackground } from '../lib/bgRemoval';
import {
  BACKGROUND_LIBRARY,
  BG_CATEGORIES,
  filterBackgroundLibrary,
} from './backgroundStudio/backgroundLibrary';
import {
  clearActivePhotoProject,
  deleteUserBackground,
  listUserBackgrounds,
  loadActivePhotoProject,
  loadFavoriteBackgroundIds,
  saveActivePhotoProject,
  saveFavoriteBackgroundIds,
  saveUserBackground,
} from './backgroundStudio/indexedDbStore';
import {
  buildCutoutCanvas,
  createFullOpaqueMask,
  drawGradientBackground,
  drawMediaBackground,
  drawSubjectWithShadow,
  extractAlphaMaskFromBlob,
  loadImageElement,
  paintMaskLine,
  renderPhotoComposite,
  sampleBackgroundTint,
  type MaskBuffer,
} from './backgroundStudio/maskEngine';
import {
  applyVideoKeyingToImageData,
  disposeVideoSegmenter,
  isVideoSegmenterReady,
  loadVideoSegmenter,
  resetVideoSegmenterTimestamp,
  segmentVideoFrame,
  type VideoAiLoadStatus,
} from './backgroundStudio/videoSegmentation';
import {
  exportCompositedVideo,
  type VideoExportProgress,
} from './backgroundStudio/videoExporter';
import CameraCaptureModal from './backgroundStudio/CameraCaptureModal';
import ExportDialog from './backgroundStudio/ExportDialog';
import PhotoSeoSection from './backgroundStudio/PhotoSeoSection';
import TouchupBeautyModal from './backgroundStudio/TouchupBeautyModal';
import { SectionGroup, SliderRow, formatTimeSec } from './backgroundStudio/StudioControls';
import {
  DEFAULT_BG_TRANSFORM,
  DEFAULT_BRUSH_CONFIG,
  DEFAULT_PHOTO_STATE,
  DEFAULT_SHADOW_CONFIG,
  DEFAULT_SUBJECT_TRANSFORM,
  DEFAULT_VIDEO_STATE,
  GRADIENT_PRESETS,
  SOLID_COLOR_SWATCHES,
  type BackgroundLibraryItem,
  type BgCategoryId,
  type BrushConfig,
  type LeftToolTab,
  type PhotoEditState,
  type PhotoExportOptions,
  type RightPanelTab,
  type SavedUserBackground,
  type StudioMode,
  type VideoEditState,
  type VideoExportOptions,
} from './backgroundStudio/types';

const MAX_PREVIEW_SIDE = 1280;
const MAX_HISTORY = 24;

const LEFT_NAV_ITEMS: { id: LeftToolTab; label: string; icon: typeof Upload }[] = [
  { id: 'upload', label: 'Upload', icon: Upload },
  { id: 'remove-bg', label: 'Remove BG', icon: Wand2 },
  { id: 'library', label: 'Library', icon: ImageIcon },
  { id: 'my-bg', label: 'My BG', icon: FolderHeart },
  { id: 'colors', label: 'Colors', icon: Palette },
  { id: 'gradients', label: 'Gradients', icon: Layers },
  { id: 'blur', label: 'Blur', icon: Droplets },
  { id: 'eraser', label: 'Eraser', icon: Eraser },
  { id: 'brush', label: 'Brush', icon: Paintbrush },
  { id: 'restore', label: 'Restore', icon: RotateCcw },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const CHECKER_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg, rgba(148,163,184,0.22) 25%, transparent 25%), linear-gradient(-45deg, rgba(148,163,184,0.22) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(148,163,184,0.22) 75%), linear-gradient(-45deg, transparent 75%, rgba(148,163,184,0.22) 75%)',
  backgroundSize: '18px 18px',
  backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0px',
};

function clonePhotoState(s: PhotoEditState): PhotoEditState {
  return {
    ...s,
    gradient: { ...s.gradient },
    bgTransform: { ...s.bgTransform },
    subject: { ...s.subject },
    shadow: { ...s.shadow },
    maskRefine: { ...s.maskRefine },
    bgImageCrop: s.bgImageCrop ? { ...s.bgImageCrop } : null,
  };
}

function downloadBlobFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export default function BackgroundChanger() {
  // Core studio mode & responsive panels
  const [mode, setMode] = useState<StudioMode>('photo');
  const [leftTab, setLeftTab] = useState<LeftToolTab>('upload');
  const [rightTab, setRightTab] = useState<RightPanelTab>('background');
  const [mobileSheet, setMobileSheet] = useState<'none' | 'left' | 'right'>('none');
  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );

  // Photo state + undo/redo stacks (stores edit state snapshots)
  const [photoState, setPhotoState] = useState<PhotoEditState>(() => clonePhotoState(DEFAULT_PHOTO_STATE));
  const [photoPast, setPhotoPast] = useState<PhotoEditState[]>([]);
  const [photoFuture, setPhotoFuture] = useState<PhotoEditState[]>([]);
  const [photoFileName, setPhotoFileName] = useState<string>('loveyou-studio');
  const [photoDims, setPhotoDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [hasPhoto, setHasPhoto] = useState(false);
  const [hasCutout, setHasCutout] = useState(false);
  const [photoVersion, setPhotoVersion] = useState(0); // bumps whenever mask/cutout pixels change
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);

  // Mask brush state
  const [brush, setBrush] = useState<BrushConfig>({ ...DEFAULT_BRUSH_CONFIG });
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);
  const [isPainting, setIsPainting] = useState(false);
  const [isDraggingSubject, setIsDraggingSubject] = useState(false);
  const [isDropHover, setIsDropHover] = useState(false);

  // Mask undo/redo buffers (separate lightweight snapshot stack)
  const maskUndoRef = useRef<Uint8ClampedArray[]>([]);
  const maskRedoRef = useRef<Uint8ClampedArray[]>([]);
  const [, setMaskStackTick] = useState(0);

  // AI Photo BG removal status
  const [aiPhotoBusy, setAiPhotoBusy] = useState(false);
  const [aiPhotoProgress, setAiPhotoProgress] = useState<string>('');
  const [aiPhotoPercent, setAiPhotoPercent] = useState<number>(0);
  const [aiPhotoError, setAiPhotoError] = useState<string | null>(null);

  // Zoom & Before/After Preview
  const [zoom, setZoom] = useState<number>(1);
  const [compareActive, setCompareActive] = useState(false);
  const [compareSplit, setCompareSplit] = useState(50);

  // Library, Favorites & IndexedDB Custom Backgrounds
  const [bgCategory, setBgCategory] = useState<BgCategoryId>('all');
  const [bgSearch, setBgSearch] = useState('');
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(() => new Set());
  const [userBackgrounds, setUserBackgrounds] = useState<SavedUserBackground[]>([]);
  const [savedProjectNotice, setSavedProjectNotice] = useState<string | null>(null);
  const [bgImageLoadedTick, setBgImageLoadedTick] = useState(0);

  // Video state
  const [videoState, setVideoState] = useState<VideoEditState>({
    ...DEFAULT_VIDEO_STATE,
    bgTransform: { ...DEFAULT_BG_TRANSFORM },
    subject: { ...DEFAULT_SUBJECT_TRANSFORM },
    shadow: { ...DEFAULT_SHADOW_CONFIG },
    chroma: { ...DEFAULT_VIDEO_STATE.chroma },
    ai: { ...DEFAULT_VIDEO_STATE.ai },
    gradient: { ...DEFAULT_VIDEO_STATE.gradient },
    maskRefine: { ...DEFAULT_VIDEO_STATE.maskRefine },
  });
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoFileName, setVideoFileName] = useState<string>('loveyou-video');
  const [videoDims, setVideoDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [videoCurrentTime, setVideoCurrentTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [videoVolume, setVideoVolume] = useState(1);
  const [videoMuted, setVideoMuted] = useState(false);
  const [videoSpeed, setVideoSpeed] = useState(1);
  const [videoAiStatus, setVideoAiStatus] = useState<VideoAiLoadStatus>({
    stage: 'idle',
    progress: 0,
    message: 'AI video segmentation not loaded yet.',
  });
  const [bgVideoTick, setBgVideoTick] = useState(0);

  // Export, Camera & Full View Touchup Modals
  const [exportOpen, setExportOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [touchupOpen, setTouchupOpen] = useState(false);
  const [touchupSourceCanvas, setTouchupSourceCanvas] = useState<HTMLCanvasElement | null>(null);
  const [touchupMaskSnapshot, setTouchupMaskSnapshot] = useState<MaskBuffer | null>(null);
  const [canvasFitSize, setCanvasFitSize] = useState<{ w: number; h: number }>({ w: 640, h: 480 });
  const [isExporting, setIsExporting] = useState(false);
  const [videoExportProgress, setVideoExportProgress] = useState<VideoExportProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportDoneMessage, setExportDoneMessage] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Mutable canvas & media refs (zero React re-renders per frame!)
  const canvasViewportRef = useRef<HTMLDivElement | null>(null);
  const mainPinchRef = useRef<{ startDist: number; startZoom: number } | null>(null);
  const origFullCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const origPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const origBlobRef = useRef<Blob | null>(null);
  const maskPreviewRef = useRef<MaskBuffer | null>(null);
  const bgImageElRef = useRef<HTMLImageElement | null>(null);
  const loadedBgUrlRef = useRef<string | null>(null);
  const photoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastPaintPtRef = useRef<{ x: number; y: number } | null>(null);
  const dragStartRef = useRef<{
    clientX: number;
    clientY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const dragCommittedRef = useRef(false);

  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const bgVideoElRef = useRef<HTMLVideoElement | null>(null);
  const videoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoWorkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoSegCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoPrevMaskRef = useRef<{ mask: Float32Array; width: number; height: number } | null>(
    null
  );
  const videoExportCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const bgImageInputRef = useRef<HTMLInputElement | null>(null);
  const bgVideoInputRef = useRef<HTMLInputElement | null>(null);
  const leftDrawerScrollRef = useRef<HTMLDivElement | null>(null);

  // Keep latest videoState & blob URLs accessible inside rAF / unmount cleanup cleanly
  const videoStateRef = useRef(videoState);
  useEffect(() => {
    videoStateRef.current = videoState;
  }, [videoState]);

  const photoPreviewUrlRef = useRef<string | null>(null);
  useEffect(() => {
    photoPreviewUrlRef.current = photoPreviewUrl;
  }, [photoPreviewUrl]);

  const videoUrlRef = useRef<string | null>(null);
  useEffect(() => {
    videoUrlRef.current = videoUrl;
  }, [videoUrl]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('lyt-dk', String(next));
    } catch {
      // ignore storage errors
    }
  };

  // Load IndexedDB favorites, custom backgrounds, and saved temporary photo project on mount
  useEffect(() => {
    let active = true;
    (async () => {
      const [favs, savedBgs, savedProj] = await Promise.all([
        loadFavoriteBackgroundIds(),
        listUserBackgrounds(),
        loadActivePhotoProject(),
      ]);
      if (!active) return;
      if (favs.length > 0) setFavoriteIds(new Set(favs));
      setUserBackgrounds(savedBgs);
      if (savedProj && savedProj.originalBlob) {
        setSavedProjectNotice(savedProj.fileName);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Cleanup object URLs & video segmenter on unmount
  useEffect(() => {
    return () => {
      if (photoPreviewUrlRef.current) URL.revokeObjectURL(photoPreviewUrlRef.current);
      if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
      if (videoStateRef.current.bgVideoUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(videoStateRef.current.bgVideoUrl);
      }
      exportAbortRef.current?.abort();
      disposeVideoSegmenter();
    };
  }, []);

  // Filtered library
  const filteredLibrary = useMemo(
    () => filterBackgroundLibrary(BACKGROUND_LIBRARY, bgCategory, bgSearch, favoriteIds),
    [bgCategory, bgSearch, favoriteIds]
  );

  // Sync background HTMLImageElement whenever photo or video background image URL changes
  const activeBgUrl = mode === 'photo' ? photoState.bgImageUrl : videoState.bgImageUrl;
  useEffect(() => {
    if (!activeBgUrl) {
      bgImageElRef.current = null;
      loadedBgUrlRef.current = null;
      return;
    }
    if (loadedBgUrlRef.current === activeBgUrl && bgImageElRef.current) return;
    let cancelled = false;
    loadImageElement(activeBgUrl)
      .then((img) => {
        if (cancelled) return;
        bgImageElRef.current = img;
        loadedBgUrlRef.current = activeBgUrl;
        setBgImageLoadedTick((t) => t + 1);
      })
      .catch(() => {
        if (!cancelled) {
          bgImageElRef.current = null;
          loadedBgUrlRef.current = null;
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeBgUrl]);

  // History helper for Photo Mode
  const commitPhotoState = useCallback(
    (updater: PhotoEditState | ((prev: PhotoEditState) => PhotoEditState), pushHistory = true) => {
      setPhotoState((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        if (pushHistory) {
          setPhotoPast((p) => [...p.slice(-(MAX_HISTORY - 1)), clonePhotoState(prev)]);
          setPhotoFuture([]);
        }
        return next;
      });
    },
    []
  );

  const pushPhotoSnapshotBeforeDrag = useCallback(() => {
    setPhotoPast((p) => [...p.slice(-(MAX_HISTORY - 1)), clonePhotoState(photoState)]);
    setPhotoFuture([]);
  }, [photoState]);

  const handleUndo = useCallback(() => {
    if (mode !== 'photo') return;
    if (brush.mode !== 'none' && maskUndoRef.current.length > 0 && maskPreviewRef.current) {
      const prevAlpha = maskUndoRef.current.pop();
      if (prevAlpha) {
        maskRedoRef.current.push(new Uint8ClampedArray(maskPreviewRef.current.alpha));
        maskPreviewRef.current.alpha.set(prevAlpha);
        setPhotoVersion((v) => v + 1);
        setMaskStackTick((t) => t + 1);
        return;
      }
    }
    if (photoPast.length === 0) return;
    const prev = photoPast[photoPast.length - 1];
    setPhotoPast((p) => p.slice(0, -1));
    setPhotoFuture((f) => [clonePhotoState(photoState), ...f]);
    setPhotoState(clonePhotoState(prev));
  }, [mode, brush.mode, photoPast, photoState]);

  const handleRedo = useCallback(() => {
    if (mode !== 'photo') return;
    if (brush.mode !== 'none' && maskRedoRef.current.length > 0 && maskPreviewRef.current) {
      const nextAlpha = maskRedoRef.current.pop();
      if (nextAlpha) {
        maskUndoRef.current.push(new Uint8ClampedArray(maskPreviewRef.current.alpha));
        maskPreviewRef.current.alpha.set(nextAlpha);
        setPhotoVersion((v) => v + 1);
        setMaskStackTick((t) => t + 1);
        return;
      }
    }
    if (photoFuture.length === 0) return;
    const next = photoFuture[0];
    setPhotoFuture((f) => f.slice(1));
    setPhotoPast((p) => [...p, clonePhotoState(photoState)]);
    setPhotoState(clonePhotoState(next));
  }, [mode, brush.mode, photoFuture, photoState]);

  // Persist current photo project lazily to IndexedDB
  const persistPhotoProject = useCallback(async () => {
    if (!origBlobRef.current || !hasPhoto || photoDims.w === 0) return;
    await saveActivePhotoProject({
      fileName: photoFileName,
      width: photoDims.w,
      height: photoDims.h,
      originalBlob: origBlobRef.current,
      maskBytes: maskPreviewRef.current ? new Uint8ClampedArray(maskPreviewRef.current.alpha) : null,
      maskWidth: maskPreviewRef.current?.width || 0,
      maskHeight: maskPreviewRef.current?.height || 0,
      state: photoState,
    });
  }, [hasPhoto, photoDims, photoFileName, photoState]);

  useEffect(() => {
    if (!hasPhoto) return;
    const timer = window.setTimeout(() => {
      void persistPhotoProject();
    }, 900);
    return () => window.clearTimeout(timer);
  }, [hasPhoto, photoState, photoVersion, persistPhotoProject]);

  // Render Photo Mode canvas whenever state, mask, or loaded bg image changes
  useEffect(() => {
    if (mode !== 'photo' || !hasPhoto) return;
    const canvas = photoCanvasRef.current;
    const origPreview = origPreviewCanvasRef.current;
    const mask = maskPreviewRef.current;
    if (!canvas || !origPreview || !mask) return;

    if (canvas.width !== origPreview.width) canvas.width = origPreview.width;
    if (canvas.height !== origPreview.height) canvas.height = origPreview.height;

    const tint = sampleBackgroundTint(photoState, bgImageElRef.current);
    const cutout = buildCutoutCanvas(
      origPreview,
      mask,
      photoState.maskRefine,
      photoState.subject.edgeBlend,
      photoState.subject.colorMatch,
      tint
    );
    renderPhotoComposite(canvas, origPreview, cutout, photoState, bgImageElRef.current);
  }, [mode, hasPhoto, photoState, photoVersion, bgImageLoadedTick]);

  // Compute exact fit dimensions inside center viewport so zoom works via real layout sizing
  const updateCanvasFitSize = useCallback(() => {
    const vp = canvasViewportRef.current;
    if (!vp) return;
    const natW = mode === 'photo' ? origPreviewCanvasRef.current?.width || photoDims.w : videoDims.w;
    const natH = mode === 'photo' ? origPreviewCanvasRef.current?.height || photoDims.h : videoDims.h;
    if (!natW || !natH) return;
    const padX = window.innerWidth >= 1024 ? 48 : 24;
    const padY = window.innerWidth >= 1024 ? 48 : 24;
    const availW = Math.max(160, vp.clientWidth - padX);
    const availH = Math.max(160, vp.clientHeight - padY);
    const ratio = Math.min(availW / natW, availH / natH);
    setCanvasFitSize({
      w: Math.max(80, Math.round(natW * ratio)),
      h: Math.max(80, Math.round(natH * ratio)),
    });
  }, [mode, photoDims.w, photoDims.h, videoDims.w, videoDims.h]);

  useEffect(() => {
    updateCanvasFitSize();
    const vp = canvasViewportRef.current;
    if (!vp) return;
    const ro = new ResizeObserver(updateCanvasFitSize);
    ro.observe(vp);
    return () => ro.disconnect();
  }, [updateCanvasFitSize, hasPhoto, videoUrl]);

  // Wheel zoom (Ctrl/Meta/Shift + wheel) inside preview area
  useEffect(() => {
    const vp = canvasViewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      if ((e.ctrlKey || e.metaKey || e.shiftKey) && ((mode === 'photo' && hasPhoto) || (mode === 'video' && videoUrl))) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.15 : -0.15;
        setZoom((z) => Math.max(0.25, Math.min(4, +(z + delta).toFixed(2))));
      }
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, [mode, hasPhoto, videoUrl]);

  const openFullViewTouchup = useCallback(() => {
    const prev = origPreviewCanvasRef.current;
    const mask = maskPreviewRef.current;
    if (!prev || !mask) return;
    const copyCanvas = document.createElement('canvas');
    copyCanvas.width = prev.width;
    copyCanvas.height = prev.height;
    const cCtx = copyCanvas.getContext('2d');
    if (cCtx) cCtx.drawImage(prev, 0, 0);
    setTouchupSourceCanvas(copyCanvas);
    setTouchupMaskSnapshot({
      width: mask.width,
      height: mask.height,
      alpha: new Uint8ClampedArray(mask.alpha),
    });
    setTouchupOpen(true);
  }, []);

  const handleApplyTouchup = useCallback(
    (editedCanvas: HTMLCanvasElement, editedMaskAlpha: Uint8ClampedArray) => {
      // Save previous mask to undo stack
      if (maskPreviewRef.current) {
        maskUndoRef.current = [
          ...maskUndoRef.current.slice(-(MAX_HISTORY - 1)),
          new Uint8ClampedArray(maskPreviewRef.current.alpha),
        ];
        maskRedoRef.current = [];
        setMaskStackTick((t) => t + 1);
      }

      // Replace preview canvas
      origPreviewCanvasRef.current = editedCanvas;

      // Sync edits into full-resolution canvas so downloads include acne/beauty edits
      if (origFullCanvasRef.current) {
        const fw = origFullCanvasRef.current.width;
        const fh = origFullCanvasRef.current.height;
        const fullCtx = origFullCanvasRef.current.getContext('2d');
        if (fullCtx && fw > 0 && fh > 0) {
          fullCtx.clearRect(0, 0, fw, fh);
          fullCtx.imageSmoothingEnabled = true;
          fullCtx.imageSmoothingQuality = 'high';
          fullCtx.drawImage(editedCanvas, 0, 0, fw, fh);
        }
      }

      // Replace mask buffer if dimensions match
      if (maskPreviewRef.current && editedMaskAlpha.length === maskPreviewRef.current.alpha.length) {
        maskPreviewRef.current.alpha.set(editedMaskAlpha);
      }

      setPhotoVersion((v) => v + 1);
      showToast('Touchup & beauty edits applied');
    },
    [showToast]
  );

  // Run real AI background removal (RMBG-1.4 + MODNet + MediaPipe)
  const runPhotoAutoRemoveBg = useCallback(
    async (sourceBlob?: Blob | File, previewW?: number, previewH?: number) => {
      const targetBlob = sourceBlob || origBlobRef.current;
      const pw = previewW || origPreviewCanvasRef.current?.width || 0;
      const ph = previewH || origPreviewCanvasRef.current?.height || 0;
      if (!targetBlob || pw <= 0 || ph <= 0) return;

      setAiPhotoBusy(true);
      setAiPhotoError(null);
      setAiPhotoPercent(12);
      setAiPhotoProgress('Initializing local AI segmentation models...');

      try {
        const resultBlob = await removeBackground(
          targetBlob,
          (progressText) => {
            setAiPhotoProgress(progressText);
            if (/analyz/i.test(progressText)) setAiPhotoPercent(35);
            else if (/model|load/i.test(progressText)) setAiPhotoPercent(55);
            else if (/hair|refin/i.test(progressText)) setAiPhotoPercent(78);
            else if (/final/i.test(progressText)) setAiPhotoPercent(94);
          },
          false,
          false,
          {
            isolateMainSubject: true,
            decontaminateHalos: true,
            onRefinedBlob: async (refinedBlob) => {
              try {
                const refinedMask = await extractAlphaMaskFromBlob(refinedBlob, pw, ph);
                maskPreviewRef.current = refinedMask;
                setPhotoVersion((v) => v + 1);
              } catch {
                // Keep initial mask cleanly
              }
            },
          }
        );

        const extractedMask = await extractAlphaMaskFromBlob(resultBlob, pw, ph);
        if (maskPreviewRef.current) {
          maskUndoRef.current = [
            ...maskUndoRef.current.slice(-(MAX_HISTORY - 1)),
            new Uint8ClampedArray(maskPreviewRef.current.alpha),
          ];
          maskRedoRef.current = [];
        }
        maskPreviewRef.current = extractedMask;
        setHasCutout(true);
        setAiPhotoPercent(100);
        setAiPhotoProgress('Subject isolated cleanly');
        setPhotoVersion((v) => v + 1);
        setMaskStackTick((t) => t + 1);
        showToast('Background removed locally in your browser.');
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Automatic segmentation could not complete. Use Eraser or Restore brush to edit manually.';
        setAiPhotoError(message);
        setAiPhotoPercent(0);
        setAiPhotoProgress('');
      } finally {
        setAiPhotoBusy(false);
      }
    },
    [showToast]
  );

  // Load a Photo file (JPG/PNG/WEBP) into full-res + preview canvases
  const loadPhotoFile = useCallback(
    async (file: File | Blob, displayName?: string, autoRemove = false) => {
      try {
        const url = URL.createObjectURL(file);
        const img = await loadImageElement(url);
        const natW = img.naturalWidth || img.width;
        const natH = img.naturalHeight || img.height;
        if (natW <= 0 || natH <= 0) {
          URL.revokeObjectURL(url);
          throw new Error('Selected image appears empty or invalid.');
        }

        // Full resolution canvas (clamped safely at 4096px max side for mobile RAM protection)
        const fullScale = Math.min(1, 4096 / Math.max(natW, natH));
        const fw = Math.max(1, Math.round(natW * fullScale));
        const fh = Math.max(1, Math.round(natH * fullScale));
        const fullCvs = document.createElement('canvas');
        fullCvs.width = fw;
        fullCvs.height = fh;
        fullCvs.getContext('2d')?.drawImage(img, 0, 0, fw, fh);
        origFullCanvasRef.current = fullCvs;

        // Preview working canvas
        const prevScale = Math.min(1, MAX_PREVIEW_SIDE / Math.max(fw, fh));
        const pw = Math.max(1, Math.round(fw * prevScale));
        const ph = Math.max(1, Math.round(fh * prevScale));
        const prevCvs = document.createElement('canvas');
        prevCvs.width = pw;
        prevCvs.height = ph;
        prevCvs.getContext('2d')?.drawImage(fullCvs, 0, 0, pw, ph);
        origPreviewCanvasRef.current = prevCvs;

        maskPreviewRef.current = createFullOpaqueMask(pw, ph);
        maskUndoRef.current = [];
        maskRedoRef.current = [];
        origBlobRef.current = file;

        if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
        setPhotoPreviewUrl(url);
        setPhotoFileName((displayName || (file instanceof File ? file.name : 'photo')).replace(/\.[^.]+$/, ''));
        setPhotoDims({ w: fw, h: fh });
        setHasPhoto(true);
        setHasCutout(false);
        setCompareActive(false);
        setZoom(1);
        setBrush((b) => ({ ...b, mode: 'none' }));
        setPhotoPast([]);
        setPhotoFuture([]);
        setPhotoState(clonePhotoState(DEFAULT_PHOTO_STATE));
        setPhotoVersion((v) => v + 1);
        setMode('photo');
        setSavedProjectNotice(null);

        if (autoRemove) {
          void runPhotoAutoRemoveBg(file, pw, ph);
        } else if (displayName) {
          showToast('Photo loaded — click Remove Background when needed.');
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to open this image file.');
      }
    },
    [photoPreviewUrl, runPhotoAutoRemoveBg, showToast]
  );

  // Restore saved IndexedDB project
  const restoreSavedPhotoProject = async () => {
    const proj = await loadActivePhotoProject();
    if (!proj) return;
    await loadPhotoFile(proj.originalBlob, proj.fileName, false);
    if (proj.maskBytes && proj.maskWidth > 0 && proj.maskHeight > 0 && origPreviewCanvasRef.current) {
      maskPreviewRef.current = {
        width: proj.maskWidth,
        height: proj.maskHeight,
        alpha: new Uint8ClampedArray(proj.maskBytes),
      };
      setHasCutout(true);
    }
    setPhotoState(clonePhotoState(proj.state));
    setPhotoVersion((v) => v + 1);
    setSavedProjectNotice(null);
    showToast('Restored your saved browser project.');
  };

  // Load a Video file (MP4/WebM/browser-supported)
  const loadVideoFile = useCallback(
    (file: File) => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      const nextUrl = URL.createObjectURL(file);
      setVideoUrl(nextUrl);
      setVideoFileName(file.name.replace(/\.[^.]+$/, '') || 'loveyou-video');
      setVideoPlaying(false);
      setVideoCurrentTime(0);
      setVideoDuration(0);
      videoPrevMaskRef.current = null;
      resetVideoSegmenterTimestamp();
      setMode('video');
      setRightTab('video');
      showToast(`Loaded video: ${file.name}`);
    },
    [videoUrl, showToast]
  );

  // Smart drag-and-drop file upload onto center workspace
  const handleWorkspaceDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDropHover(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (file.type.startsWith('video/')) {
      loadVideoFile(file);
    } else if (file.type.startsWith('image/')) {
      void loadPhotoFile(file, file.name, false);
    } else {
      showToast('Please drop a JPG, PNG, WebP photo or MP4, WebM video.');
    }
  };

  // Upload custom background image (saved in IndexedDB "My Backgrounds")
  const handleUploadCustomBg = async (file: File) => {
    try {
      const reader = new FileReader();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read background file.'));
        reader.readAsDataURL(file);
      });
      const img = await loadImageElement(dataUrl);
      const saved: SavedUserBackground = {
        id: `user-bg-${Date.now()}`,
        name: file.name.replace(/\.[^.]+$/, ''),
        mimeType: file.type,
        dataUrl,
        createdAt: Date.now(),
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
      };
      await saveUserBackground(saved);
      setUserBackgrounds((prev) => [saved, ...prev]);

      if (mode === 'photo') {
        commitPhotoState((prev) => ({
          ...prev,
          bgKind: 'image',
          bgImageId: saved.id,
          bgImageUrl: dataUrl,
          bgImageCrop: null,
        }));
      } else {
        setVideoState((prev) => ({
          ...prev,
          bgKind: 'image',
          bgImageUrl: dataUrl,
          bgImageCrop: null,
        }));
      }
      showToast('Background saved locally to My Backgrounds.');
    } catch {
      showToast('Could not save background image.');
    }
  };

  const handleUploadBgVideo = (file: File) => {
    if (videoState.bgVideoUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(videoState.bgVideoUrl);
    }
    const url = URL.createObjectURL(file);
    setVideoState((prev) => ({
      ...prev,
      bgKind: 'video',
      bgVideoUrl: url,
    }));
    setBgVideoTick((t) => t + 1);
    showToast(`Background video set: ${file.name}`);
  };

  const applyLibraryBackground = (item: BackgroundLibraryItem) => {
    if (mode === 'photo') {
      commitPhotoState((prev) => ({
        ...prev,
        bgKind: 'image',
        bgImageId: item.id,
        bgImageUrl: item.url,
        bgImageCrop: item.crop || null,
        bgTransform: { ...prev.bgTransform, blur: 0 },
      }));
    } else {
      setVideoState((prev) => ({
        ...prev,
        bgKind: 'image',
        bgImageUrl: item.url,
        bgImageCrop: item.crop || null,
      }));
    }
  };

  const toggleFavorite = async (id: string) => {
    const next = new Set(favoriteIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setFavoriteIds(next);
    await saveFavoriteBackgroundIds(Array.from(next));
  };

  const removeCustomBg = async (id: string) => {
    await deleteUserBackground(id);
    setUserBackgrounds((prev) => prev.filter((b) => b.id !== id));
    if (photoState.bgImageId === id) {
      commitPhotoState((prev) => ({
        ...prev,
        bgKind: 'transparent',
        bgImageId: null,
        bgImageUrl: null,
        bgImageCrop: null,
      }));
    }
  };

  // Switch active left tab & auto-select brush modes
  const handleSelectLeftTab = (tab: LeftToolTab) => {
    setLeftTab(tab);
    if (tab === 'eraser') setBrush((b) => ({ ...b, mode: 'erase' }));
    else if (tab === 'restore') setBrush((b) => ({ ...b, mode: 'restore' }));
    else if (tab !== 'brush') setBrush((b) => ({ ...b, mode: 'none' }));
    leftDrawerScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  };

  // Canvas pointer mapping (accounts for object-contain sizing inside canvas element)
  const getMaskCoordsFromPointer = (clientX: number, clientY: number) => {
    const canvas = photoCanvasRef.current;
    const mask = maskPreviewRef.current;
    if (!canvas || !mask) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = ((clientX - rect.left) / rect.width) * mask.width;
    const y = ((clientY - rect.top) / rect.height) * mask.height;
    return { x, y, viewX: clientX - rect.left, viewY: clientY - rect.top };
  };

  const handlePhotoPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!hasPhoto || compareActive) return;
    e.currentTarget.setPointerCapture(e.pointerId);

    if (brush.mode !== 'none' && maskPreviewRef.current) {
      const pt = getMaskCoordsFromPointer(e.clientX, e.clientY);
      if (!pt) return;
      maskUndoRef.current = [
        ...maskUndoRef.current.slice(-(MAX_HISTORY - 1)),
        new Uint8ClampedArray(maskPreviewRef.current.alpha),
      ];
      maskRedoRef.current = [];
      setMaskStackTick((t) => t + 1);
      lastPaintPtRef.current = { x: pt.x, y: pt.y };
      const scaleFactor =
        maskPreviewRef.current.width /
        Math.max(1, photoCanvasRef.current?.getBoundingClientRect().width || 1);
      paintMaskLine(maskPreviewRef.current, pt.x, pt.y, pt.x, pt.y, brush, scaleFactor);
      setIsPainting(true);
      setPhotoVersion((v) => v + 1);
      return;
    }

    // Otherwise drag to reposition subject smoothly
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      origX: photoState.subject.x,
      origY: photoState.subject.y,
    };
    dragCommittedRef.current = false;
    setIsDraggingSubject(true);
  };

  const handlePhotoPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = photoCanvasRef.current;
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      setCursorPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    }

    if (isPainting && brush.mode !== 'none' && maskPreviewRef.current && lastPaintPtRef.current) {
      const pt = getMaskCoordsFromPointer(e.clientX, e.clientY);
      if (!pt) return;
      const scaleFactor =
        maskPreviewRef.current.width /
        Math.max(1, photoCanvasRef.current?.getBoundingClientRect().width || 1);
      const changed = paintMaskLine(
        maskPreviewRef.current,
        lastPaintPtRef.current.x,
        lastPaintPtRef.current.y,
        pt.x,
        pt.y,
        brush,
        scaleFactor
      );
      lastPaintPtRef.current = { x: pt.x, y: pt.y };
      if (changed) setPhotoVersion((v) => v + 1);
      return;
    }

    if (isDraggingSubject && dragStartRef.current && canvas) {
      const rect = canvas.getBoundingClientRect();
      const dxPct = ((e.clientX - dragStartRef.current.clientX) / Math.max(1, rect.width)) * 100;
      const dyPct = ((e.clientY - dragStartRef.current.clientY) / Math.max(1, rect.height)) * 100;
      if (!dragCommittedRef.current && Math.hypot(dxPct, dyPct) > 0.35) {
        pushPhotoSnapshotBeforeDrag();
        dragCommittedRef.current = true;
      }
      setPhotoState((prev) => ({
        ...prev,
        subject: {
          ...prev.subject,
          x: Math.max(-100, Math.min(100, Math.round(dragStartRef.current!.origX + dxPct))),
          y: Math.max(-100, Math.min(100, Math.round(dragStartRef.current!.origY + dyPct))),
        },
      }));
    }
  };

  const handlePhotoPointerUp = () => {
    setIsPainting(false);
    setIsDraggingSubject(false);
    lastPaintPtRef.current = null;
    dragStartRef.current = null;
    dragCommittedRef.current = false;
  };

  // Real Video Mode frame renderer (shared by live canvas & export pipeline)
  const renderVideoCompositeFrame = useCallback((targetCanvas: HTMLCanvasElement) => {
    const video = videoElRef.current;
    if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) return;

    const st = videoStateRef.current;
    const w = targetCanvas.width;
    const h = targetCanvas.height;
    const ctx = targetCanvas.getContext('2d');
    if (!ctx) return;

    // 1. Background layer
    ctx.clearRect(0, 0, w, h);
    if (st.bgKind === 'color') {
      ctx.fillStyle = st.solidColor;
      ctx.fillRect(0, 0, w, h);
    } else if (st.bgKind === 'gradient') {
      drawGradientBackground(ctx, w, h, st.gradient, st.bgTransform.opacity / 100);
    } else if (st.bgKind === 'blur-original') {
      drawMediaBackground(ctx, video, w, h, {
        ...st.bgTransform,
        blur: Math.max(10, st.bgTransform.blur),
      });
    } else if (st.bgKind === 'image' && bgImageElRef.current) {
      drawMediaBackground(ctx, bgImageElRef.current, w, h, st.bgTransform, st.bgImageCrop);
    } else if (st.bgKind === 'video' && bgVideoElRef.current && bgVideoElRef.current.readyState >= 2) {
      drawMediaBackground(ctx, bgVideoElRef.current, w, h, st.bgTransform);
    } else {
      // Clean neutral backdrop before user chooses one
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);
    }

    // 2. Subject keying (Chroma Key and/or real MediaPipe AI segmentation)
    if (!videoWorkCanvasRef.current) {
      videoWorkCanvasRef.current = document.createElement('canvas');
    }
    const work = videoWorkCanvasRef.current;
    if (work.width !== w) work.width = w;
    if (work.height !== h) work.height = h;
    const wCtx = work.getContext('2d', { willReadFrequently: true });
    if (!wCtx) return;

    wCtx.clearRect(0, 0, w, h);
    wCtx.drawImage(video, 0, 0, w, h);

    if (st.chroma.enabled || st.ai.enabled) {
      let aiMaskResult: { mask: Float32Array; width: number; height: number } | null = null;
      if (st.ai.enabled && isVideoSegmenterReady()) {
        if (!videoSegCanvasRef.current) {
          videoSegCanvasRef.current = document.createElement('canvas');
        }
        const prev = videoPrevMaskRef.current;
        aiMaskResult = segmentVideoFrame(
          video,
          videoSegCanvasRef.current,
          st.ai,
          prev?.mask || null,
          prev?.width || 0,
          prev?.height || 0
        );
        if (aiMaskResult) {
          videoPrevMaskRef.current = aiMaskResult;
        }
      }

      const imgData = wCtx.getImageData(0, 0, w, h);
      applyVideoKeyingToImageData(
        imgData,
        st.chroma,
        aiMaskResult,
        st.maskRefine.expand
      );
      wCtx.putImageData(imgData, 0, 0);
    }

    // 3. Composite keyed subject + transform + shadow onto target canvas
    drawSubjectWithShadow(ctx, work, w, h, st.subject, st.shadow);
  }, []);

  // Video live rendering loop
  useEffect(() => {
    if (mode !== 'video' || !videoUrl) return;
    let raf = 0;
    const tick = () => {
      const cvs = videoCanvasRef.current;
      const vid = videoElRef.current;
      if (cvs && vid && vid.readyState >= 2) {
        // Keep preview canvas capped for smooth 30–60fps playback
        const vw = vid.videoWidth || 1280;
        const vh = vid.videoHeight || 720;
        const scale = Math.min(1, 960 / Math.max(vw, vh));
        const pw = Math.max(2, Math.round((vw * scale) / 2) * 2);
        const ph = Math.max(2, Math.round((vh * scale) / 2) * 2);
        if (cvs.width !== pw) cvs.width = pw;
        if (cvs.height !== ph) cvs.height = ph;
        renderVideoCompositeFrame(cvs);
      }
      if (videoPlaying) {
        raf = requestAnimationFrame(tick);
      }
    };
    tick();
    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
  }, [
    mode,
    videoUrl,
    videoPlaying,
    videoCurrentTime,
    videoState,
    bgImageLoadedTick,
    bgVideoTick,
    renderVideoCompositeFrame,
  ]);

  // Sync background video play/pause with foreground video
  useEffect(() => {
    const bgVid = bgVideoElRef.current;
    if (!bgVid || mode !== 'video') return;
    if (videoPlaying) {
      bgVid.play().catch(() => {});
    } else {
      bgVid.pause();
    }
  }, [videoPlaying, mode, videoState.bgVideoUrl]);

  // Toggle Video AI Segmentation (loads real MediaPipe VIDEO model)
  const toggleVideoAiSegmentation = async (enable: boolean) => {
    if (!enable) {
      setVideoState((prev) => ({ ...prev, ai: { ...prev.ai, enabled: false } }));
      videoPrevMaskRef.current = null;
      return;
    }
    try {
      await loadVideoSegmenter((status) => setVideoAiStatus(status));
      setVideoState((prev) => ({ ...prev, ai: { ...prev.ai, enabled: true } }));
      showToast('AI Video Segmentation enabled.');
    } catch {
      setVideoState((prev) => ({ ...prev, ai: { ...prev.ai, enabled: false } }));
    }
  };

  // Full-resolution Photo Export
  const handleExportPhoto = async (opts: PhotoExportOptions) => {
    if (!origFullCanvasRef.current || !maskPreviewRef.current) return;
    setIsExporting(true);
    setExportError(null);
    setExportDoneMessage(null);

    try {
      const fullSrc = origFullCanvasRef.current;
      const outW = opts.resolutionMode === 'custom' ? opts.customWidth : fullSrc.width;
      const outH = opts.resolutionMode === 'custom' ? opts.customHeight : fullSrc.height;

      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = outW;
      exportCanvas.height = outH;

      const tint = sampleBackgroundTint(photoState, bgImageElRef.current);
      const cutoutFull = buildCutoutCanvas(
        fullSrc,
        maskPreviewRef.current,
        photoState.maskRefine,
        photoState.subject.edgeBlend,
        photoState.subject.colorMatch,
        tint
      );

      const exportState: PhotoEditState =
        opts.format === 'transparent-png'
          ? { ...photoState, bgKind: 'transparent' }
          : opts.format === 'jpg' && photoState.bgKind === 'transparent'
            ? { ...photoState, bgKind: 'color', solidColor: '#ffffff' }
            : photoState;

      renderPhotoComposite(exportCanvas, fullSrc, cutoutFull, exportState, bgImageElRef.current);

      const mime =
        opts.format === 'jpg'
          ? 'image/jpeg'
          : opts.format === 'webp'
            ? 'image/webp'
            : 'image/png';
      const ext = opts.format === 'jpg' ? 'jpg' : opts.format === 'webp' ? 'webp' : 'png';
      const blob = await new Promise<Blob>((resolve, reject) => {
        exportCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Export failed to encode image.'))),
          mime,
          opts.format === 'png' || opts.format === 'transparent-png' ? 1 : opts.quality / 100
        );
      });

      downloadBlobFile(blob, `${photoFileName}-loveyou-bg.${ext}`);
      setExportDoneMessage(`Saved ${outW}×${outH} ${ext.toUpperCase()} (${(blob.size / 1024).toFixed(0)} KB).`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to export image.');
    } finally {
      setIsExporting(false);
    }
  };

  // Real Video Export
  const handleExportVideo = async (opts: VideoExportOptions) => {
    const vid = videoElRef.current;
    if (!vid || !videoUrl) return;
    if (!videoExportCanvasRef.current) {
      videoExportCanvasRef.current = document.createElement('canvas');
    }

    const controller = new AbortController();
    exportAbortRef.current = controller;
    setIsExporting(true);
    setExportError(null);
    setExportDoneMessage(null);
    setVideoExportProgress({ percent: 0, currentTimeSec: 0, durationSec: vid.duration || 0, elapsedSec: 0 });

    try {
      const result = await exportCompositedVideo({
        videoEl: vid,
        exportCanvas: videoExportCanvasRef.current,
        options: opts,
        renderFrame: renderVideoCompositeFrame,
        onProgress: (p) => setVideoExportProgress(p),
        signal: controller.signal,
      });

      downloadBlobFile(result.blob, `${videoFileName}-loveyou-bg.${result.extension}`);
      setExportDoneMessage(
        `Exported ${result.extension.toUpperCase()} (${(result.blob.size / (1024 * 1024)).toFixed(2)} MB).`
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setExportError(err instanceof Error ? err.message : 'Video export failed.');
      }
    } finally {
      setIsExporting(false);
      exportAbortRef.current = null;
    }
  };

  const handleReset = () => {
    if (mode === 'photo') {
      if (!hasPhoto) return;
      commitPhotoState(clonePhotoState(DEFAULT_PHOTO_STATE));
      setZoom(1);
      setCompareActive(false);
      setBrush({ ...DEFAULT_BRUSH_CONFIG });
      showToast('Photo adjustments reset.');
    } else {
      setVideoState({
        ...DEFAULT_VIDEO_STATE,
        bgTransform: { ...DEFAULT_BG_TRANSFORM },
        subject: { ...DEFAULT_SUBJECT_TRANSFORM },
        shadow: { ...DEFAULT_SHADOW_CONFIG },
        chroma: { ...DEFAULT_VIDEO_STATE.chroma },
        ai: { ...DEFAULT_VIDEO_STATE.ai, enabled: videoState.ai.enabled },
        gradient: { ...DEFAULT_VIDEO_STATE.gradient },
        maskRefine: { ...DEFAULT_VIDEO_STATE.maskRefine },
      });
      showToast('Video adjustments reset.');
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key === '[') {
        setBrush((b) => ({ ...b, size: Math.max(4, b.size - 6) }));
      } else if (e.key === ']') {
        setBrush((b) => ({ ...b, size: Math.min(180, b.size + 6) }));
      } else if (e.key === ' ' && mode === 'video' && videoElRef.current) {
        e.preventDefault();
        const vid = videoElRef.current;
        if (vid.paused) {
          vid.play().catch(() => {});
          setVideoPlaying(true);
        } else {
          vid.pause();
          setVideoPlaying(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRedo, handleUndo, mode]);

  const canUndo =
    mode === 'photo' &&
    (brush.mode !== 'none' ? maskUndoRef.current.length > 0 : photoPast.length > 0);
  const canRedo =
    mode === 'photo' &&
    (brush.mode !== 'none' ? maskRedoRef.current.length > 0 : photoFuture.length > 0);

  // Reusable left panel body (shared by desktop sidebar and mobile sheet)
  const renderLeftPanelBody = () => {
    switch (leftTab) {
      case 'upload':
        return (
          <div className="space-y-4">
            <SectionGroup title={mode === 'photo' ? 'Upload Photo' : 'Upload Video'}>
              <button
                type="button"
                onClick={() =>
                  mode === 'photo' ? photoInputRef.current?.click() : videoInputRef.current?.click()
                }
                className="w-full flex flex-col items-center justify-center gap-2 py-6 px-4 rounded-xl border border-dashed border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/40 hover:border-[#e8501a] hover:bg-[#e8501a]/5 transition-colors"
              >
                <Upload className="w-5 h-5 text-[#e8501a]" />
                <span className="text-xs font-semibold text-stone-800 dark:text-stone-200">
                  {mode === 'photo' ? 'Choose JPG, PNG or WebP' : 'Choose MP4 or WebM'}
                </span>
                <span className="text-[11px] text-stone-500 dark:text-stone-400">
                  or drag &amp; drop onto canvas
                </span>
              </button>

              {mode === 'photo' && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCameraOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Camera
                  </button>
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    Mobile Snap
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => bgImageInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
              >
                <FolderHeart className="w-3.5 h-3.5" />
                Upload Background Image
              </button>

              {mode === 'video' && (
                <button
                  type="button"
                  onClick={() => bgVideoInputRef.current?.click()}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                >
                  <Film className="w-3.5 h-3.5" />
                  Upload Background Video
                </button>
              )}
            </SectionGroup>

            {savedProjectNotice && mode === 'photo' && !hasPhoto && (
              <div className="p-3 rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/50 space-y-2">
                <p className="text-xs font-medium text-stone-800 dark:text-stone-200">
                  Saved project found: {savedProjectNotice}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void restoreSavedPhotoProject()}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#e8501a] text-white hover:bg-[#c94015]"
                  >
                    Resume
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await clearActivePhotoProject();
                      setSavedProjectNotice(null);
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-700"
                  >
                    Discard
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-start gap-2 text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                Your photos and videos are processed locally in your browser. Your private media is
                not uploaded to our servers.
              </span>
            </div>
          </div>
        );

      case 'remove-bg':
        if (mode === 'video') {
          return (
            <div className="space-y-4">
              <SectionGroup title="AI Video Background Removal">
                <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                  Uses the real MediaPipe Selfie Multiclass segmenter in VIDEO mode with temporal
                  smoothing to reduce flickering.
                </p>
                <button
                  type="button"
                  disabled={videoAiStatus.stage === 'loading'}
                  onClick={() => void toggleVideoAiSegmentation(!videoState.ai.enabled)}
                  className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold transition-colors ${
                    videoState.ai.enabled
                      ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900'
                      : 'bg-[#e8501a] text-white hover:bg-[#c94015]'
                  } disabled:opacity-60`}
                >
                  {videoAiStatus.stage === 'loading' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" />
                  )}
                  {videoAiStatus.stage === 'loading'
                    ? 'Loading Model...'
                    : videoState.ai.enabled
                      ? 'Disable AI Removal'
                      : 'Enable AI Removal'}
                </button>
                {videoAiStatus.stage === 'loading' && (
                  <div className="space-y-1">
                    <div className="w-full h-1.5 rounded-full bg-stone-200 dark:bg-stone-700 overflow-hidden">
                      <div
                        className="h-full bg-[#e8501a] transition-all"
                        style={{ width: `${videoAiStatus.progress}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-stone-500">{videoAiStatus.message}</p>
                  </div>
                )}
                {videoAiStatus.stage === 'error' && (
                  <p className="text-[11px] text-red-600 dark:text-red-400">{videoAiStatus.message}</p>
                )}
              </SectionGroup>

              <SectionGroup title="Green Screen / Chroma Key">
                <button
                  type="button"
                  onClick={() =>
                    setVideoState((prev) => ({
                      ...prev,
                      chroma: { ...prev.chroma, enabled: !prev.chroma.enabled },
                    }))
                  }
                  className={`w-full px-4 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    videoState.chroma.enabled
                      ? 'border-emerald-600 bg-emerald-600/10 text-emerald-700 dark:text-emerald-400'
                      : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200'
                  }`}
                >
                  Chroma Key: {videoState.chroma.enabled ? 'On' : 'Off'}
                </button>
                <div className="flex items-center gap-2">
                  {[
                    { color: '#00b140', label: 'Green' },
                    { color: '#0047bb', label: 'Blue' },
                  ].map((preset) => (
                    <button
                      key={preset.color}
                      type="button"
                      onClick={() =>
                        setVideoState((prev) => ({
                          ...prev,
                          chroma: { ...prev.chroma, enabled: true, keyColor: preset.color },
                        }))
                      }
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800"
                    >
                      <span
                        className="w-3 h-3 rounded-sm border border-black/20"
                        style={{ backgroundColor: preset.color }}
                      />
                      {preset.label}
                    </button>
                  ))}
                  <input
                    type="color"
                    value={videoState.chroma.keyColor}
                    onChange={(e) =>
                      setVideoState((prev) => ({
                        ...prev,
                        chroma: { ...prev.chroma, enabled: true, keyColor: e.target.value },
                      }))
                    }
                    className="w-9 h-8 rounded cursor-pointer border border-stone-200 dark:border-stone-700 bg-transparent"
                    title="Custom key color"
                  />
                </div>
              </SectionGroup>
            </div>
          );
        }

        return (
          <div className="space-y-4">
            <SectionGroup title="Automatic AI Removal">
              <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                Detects the main subject locally using RMBG-1.4, MODNet, and MediaPipe Selfie
                Multiclass while preserving face, hair, clothing, and shoulders.
              </p>
              <button
                type="button"
                disabled={!hasPhoto || aiPhotoBusy}
                onClick={() => void runPhotoAutoRemoveBg()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-[#e8501a] text-white hover:bg-[#c94015] disabled:opacity-45 transition-colors"
              >
                {aiPhotoBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5" />
                )}
                {aiPhotoBusy ? 'Removing Background...' : hasCutout ? 'Re-Run AI Removal' : 'Remove Background'}
              </button>

              {aiPhotoBusy && (
                <div className="space-y-1.5">
                  <div className="w-full h-1.5 rounded-full bg-stone-200 dark:bg-stone-700 overflow-hidden">
                    <div
                      className="h-full bg-[#e8501a] transition-all duration-300"
                      style={{ width: `${aiPhotoPercent}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">{aiPhotoProgress}</p>
                </div>
              )}

              {aiPhotoError && (
                <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 space-y-2">
                  <div className="flex items-start gap-2 text-[11px] text-amber-800 dark:text-amber-300">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{aiPhotoError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSelectLeftTab('eraser')}
                    className="text-[11px] font-semibold text-[#c94015] dark:text-[#ff7a45] underline"
                  >
                    Switch to Manual Eraser
                  </button>
                </div>
              )}
            </SectionGroup>

            <SectionGroup title="Quick Actions">
              <button
                type="button"
                disabled={!hasPhoto}
                onClick={() => commitPhotoState((p) => ({ ...p, bgKind: 'transparent' }))}
                className="w-full px-3 py-2 rounded-lg text-xs font-medium border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-45"
              >
                Transparent Cutout
              </button>
              <button
                type="button"
                disabled={!hasPhoto}
                onClick={() => {
                  if (!maskPreviewRef.current) return;
                  maskUndoRef.current.push(new Uint8ClampedArray(maskPreviewRef.current.alpha));
                  maskPreviewRef.current.alpha.fill(255);
                  setHasCutout(false);
                  setPhotoVersion((v) => v + 1);
                  showToast('Restored full original mask.');
                }}
                className="w-full px-3 py-2 rounded-lg text-xs font-medium border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-45"
              >
                Restore Full Original
              </button>
            </SectionGroup>
          </div>
        );

      case 'library':
        return (
          <div className="space-y-3 pb-4">
            <div className="sticky -top-4 z-10 -mx-4 px-4 pt-4 pb-2.5 bg-white dark:bg-[#1a1612] border-b border-stone-100 dark:border-stone-800/80 space-y-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={bgSearch}
                  onChange={(e) => setBgSearch(e.target.value)}
                  placeholder="Search backdrops..."
                  className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#e8501a]/40"
                />
              </div>

              <div className="flex flex-wrap gap-1 max-h-[84px] overflow-y-auto custom-scrollbar pr-0.5">
                {BG_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setBgCategory(cat.id)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                      bgCategory === cat.id
                        ? 'bg-[#e8501a] text-white'
                        : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredLibrary.length === 0 ? (
              <p className="text-xs text-stone-500 py-6 text-center">
                No backdrops match your filter.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {filteredLibrary.map((item) => {
                  const isFav = favoriteIds.has(item.id);
                  const active =
                    (mode === 'photo' ? photoState.bgImageUrl : videoState.bgImageUrl) === item.url;
                  return (
                    <div key={item.id} className="group relative rounded-lg overflow-hidden">
                      <button
                        type="button"
                        onClick={() => applyLibraryBackground(item)}
                        className={`block w-full aspect-[4/3] overflow-hidden rounded-lg border-2 transition-colors ${
                          active
                            ? 'border-[#e8501a]'
                            : 'border-transparent hover:border-stone-400 dark:hover:border-stone-500'
                        }`}
                        title={item.name}
                      >
                        <img
                          src={item.url}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleFavorite(item.id)}
                        aria-label={isFav ? `Remove ${item.name} from favorites` : `Favorite ${item.name}`}
                        className={`absolute top-1 right-1 p-1 rounded-md bg-black/50 transition-opacity ${
                          isFav ? 'opacity-100 text-rose-400' : 'opacity-0 group-hover:opacity-100 text-white'
                        }`}
                      >
                        <Heart className={`w-3 h-3 ${isFav ? 'fill-current' : ''}`} />
                      </button>
                      <p className="mt-1 text-[10px] font-medium text-stone-600 dark:text-stone-400 truncate">
                        {item.name}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );

      case 'my-bg':
        return (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => bgImageInputRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg text-xs font-semibold bg-[#e8501a] text-white hover:bg-[#c94015] transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              Add Custom Background
            </button>
            {userBackgrounds.length === 0 ? (
              <p className="text-xs text-stone-500 dark:text-stone-400 py-6 text-center leading-relaxed">
                Upload any image to save it locally in your browser for quick reuse.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {userBackgrounds.map((bg) => (
                  <div key={bg.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => {
                        if (mode === 'photo') {
                          commitPhotoState((p) => ({
                            ...p,
                            bgKind: 'image',
                            bgImageId: bg.id,
                            bgImageUrl: bg.dataUrl,
                            bgImageCrop: null,
                          }));
                        } else {
                          setVideoState((p) => ({
                            ...p,
                            bgKind: 'image',
                            bgImageUrl: bg.dataUrl,
                            bgImageCrop: null,
                          }));
                        }
                      }}
                      className="block w-full aspect-[4/3] overflow-hidden rounded-lg border border-stone-200 dark:border-stone-700 hover:border-[#e8501a]"
                    >
                      <img
                        src={bg.dataUrl}
                        alt={bg.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeCustomBg(bg.id)}
                      className="absolute top-1 right-1 p-1 rounded-md bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity"
                      title="Delete saved background"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                    <p className="mt-1 text-[10px] text-stone-600 dark:text-stone-400 truncate">
                      {bg.name}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        );

      case 'colors': {
        const currentColor = mode === 'photo' ? photoState.solidColor : videoState.solidColor;
        const setSolid = (hex: string) => {
          if (mode === 'photo') {
            commitPhotoState((p) => ({ ...p, bgKind: 'color', solidColor: hex }));
          } else {
            setVideoState((p) => ({ ...p, bgKind: 'color', solidColor: hex }));
          }
        };
        return (
          <div className="space-y-4">
            {mode === 'photo' && (
              <SectionGroup title="Transparent">
                <button
                  type="button"
                  onClick={() => commitPhotoState((p) => ({ ...p, bgKind: 'transparent' }))}
                  className={`w-full h-10 rounded-lg border text-xs font-medium text-stone-800 dark:text-stone-200 ${
                    photoState.bgKind === 'transparent'
                      ? 'border-[#e8501a] ring-1 ring-[#e8501a]'
                      : 'border-stone-300 dark:border-stone-700'
                  }`}
                  style={CHECKER_STYLE}
                >
                  No Background (Transparent)
                </button>
              </SectionGroup>
            )}

            <SectionGroup title="Custom Color">
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={currentColor}
                  onChange={(e) => setSolid(e.target.value)}
                  className="w-11 h-9 rounded-lg border border-stone-200 dark:border-stone-700 cursor-pointer bg-transparent"
                />
                <input
                  type="text"
                  value={currentColor}
                  onChange={(e) => {
                    if (/^#[0-9a-fA-F]{0,6}$/.test(e.target.value)) setSolid(e.target.value);
                  }}
                  className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 text-stone-900 dark:text-stone-100"
                />
              </div>
            </SectionGroup>

            <SectionGroup title="Passport & Studio Swatches">
              <div className="grid grid-cols-5 gap-2">
                {SOLID_COLOR_SWATCHES.map((sw) => (
                  <button
                    key={sw.color}
                    type="button"
                    onClick={() => setSolid(sw.color)}
                    title={sw.label}
                    className={`aspect-square rounded-lg border transition-transform hover:scale-105 ${
                      currentColor.toLowerCase() === sw.color.toLowerCase() &&
                      (mode === 'photo' ? photoState.bgKind === 'color' : videoState.bgKind === 'color')
                        ? 'border-[#e8501a] ring-2 ring-[#e8501a]/40'
                        : 'border-stone-300 dark:border-stone-600'
                    }`}
                    style={{ backgroundColor: sw.color }}
                  />
                ))}
              </div>
            </SectionGroup>
          </div>
        );
      }

      case 'gradients': {
        const g = mode === 'photo' ? photoState.gradient : videoState.gradient;
        const updateGrad = (patch: Partial<typeof g>) => {
          if (mode === 'photo') {
            commitPhotoState((p) => ({
              ...p,
              bgKind: 'gradient',
              gradient: { ...p.gradient, ...patch },
            }));
          } else {
            setVideoState((p) => ({
              ...p,
              bgKind: 'gradient',
              gradient: { ...p.gradient, ...patch },
            }));
          }
        };
        return (
          <div className="space-y-4">
            <SectionGroup title="Gradient Type">
              <div className="grid grid-cols-2 gap-2">
                {(['linear', 'radial'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => updateGrad({ type: t })}
                    className={`px-3 py-2 rounded-lg text-xs font-medium capitalize border transition-colors ${
                      g.type === t
                        ? 'border-[#e8501a] bg-[#e8501a]/10 text-[#c94015] dark:text-[#ff7a45]'
                        : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              {g.type === 'linear' && (
                <SliderRow
                  label="Angle"
                  value={g.angle}
                  min={0}
                  max={360}
                  unit="°"
                  onChange={(angle) => updateGrad({ angle })}
                />
              )}
              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1 text-[10px] text-stone-500">
                  Start
                  <input
                    type="color"
                    value={g.color1}
                    onChange={(e) => updateGrad({ color1: e.target.value })}
                    className="w-full h-8 rounded cursor-pointer border border-stone-200 dark:border-stone-700"
                  />
                </label>
                <label className="space-y-1 text-[10px] text-stone-500">
                  {g.useThirdStop ? 'Middle' : 'End'}
                  <input
                    type="color"
                    value={g.color2}
                    onChange={(e) => updateGrad({ color2: e.target.value })}
                    className="w-full h-8 rounded cursor-pointer border border-stone-200 dark:border-stone-700"
                  />
                </label>
                <label className="space-y-1 text-[10px] text-stone-500">
                  3rd Stop
                  <input
                    type="color"
                    disabled={!g.useThirdStop}
                    value={g.color3}
                    onChange={(e) => updateGrad({ color3: e.target.value })}
                    className="w-full h-8 rounded cursor-pointer border border-stone-200 dark:border-stone-700 disabled:opacity-40"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300">
                <input
                  type="checkbox"
                  checked={g.useThirdStop}
                  onChange={(e) => updateGrad({ useThirdStop: e.target.checked })}
                  className="accent-[#e8501a]"
                />
                Use 3-color gradient
              </label>
            </SectionGroup>

            <SectionGroup title="Presets">
              <div className="grid grid-cols-2 gap-2">
                {GRADIENT_PRESETS.map((preset) => {
                  const css =
                    preset.gradient.type === 'radial'
                      ? `radial-gradient(circle, ${preset.gradient.color1}, ${preset.gradient.color2}${preset.gradient.useThirdStop ? `, ${preset.gradient.color3}` : ''})`
                      : `linear-gradient(${preset.gradient.angle}deg, ${preset.gradient.color1}, ${preset.gradient.color2}${preset.gradient.useThirdStop ? `, ${preset.gradient.color3}` : ''})`;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => updateGrad(preset.gradient)}
                      className="text-left group"
                    >
                      <div
                        className="w-full aspect-[16/9] rounded-lg border border-stone-200 dark:border-stone-700 group-hover:border-[#e8501a] transition-colors"
                        style={{ background: css }}
                      />
                      <span className="block mt-1 text-[10px] font-medium text-stone-600 dark:text-stone-400">
                        {preset.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </SectionGroup>
          </div>
        );
      }

      case 'blur':
        return (
          <SectionGroup title="Blur Background">
            <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
              Apply smooth DSLR-style bokeh blur to the original background while keeping your
              subject crisp.
            </p>
            <button
              type="button"
              onClick={() => {
                if (mode === 'photo') {
                  commitPhotoState((p) => ({
                    ...p,
                    bgKind: 'blur-original',
                    bgTransform: { ...p.bgTransform, blur: Math.max(12, p.bgTransform.blur) },
                  }));
                } else {
                  setVideoState((p) => ({
                    ...p,
                    bgKind: 'blur-original',
                    bgTransform: { ...p.bgTransform, blur: Math.max(12, p.bgTransform.blur) },
                  }));
                }
              }}
              className="w-full px-3 py-2 rounded-lg text-xs font-semibold bg-[#e8501a] text-white hover:bg-[#c94015]"
            >
              Blur Original Background
            </button>
            <SliderRow
              label="Blur Strength"
              value={mode === 'photo' ? photoState.bgTransform.blur : videoState.bgTransform.blur}
              min={0}
              max={40}
              unit="px"
              onChange={(blur) => {
                if (mode === 'photo') {
                  setPhotoState((p) => ({ ...p, bgTransform: { ...p.bgTransform, blur } }));
                } else {
                  setVideoState((p) => ({ ...p, bgTransform: { ...p.bgTransform, blur } }));
                }
              }}
            />
          </SectionGroup>
        );

      case 'eraser':
      case 'brush':
      case 'restore':
        return (
          <div className="space-y-4">
            <SectionGroup title="Mask Brush Mode">
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'erase', label: 'Erase' },
                    { id: 'restore', label: 'Restore' },
                    { id: 'none', label: 'Move' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setBrush((b) => ({ ...b, mode: m.id }))}
                    className={`px-2 py-2 rounded-lg text-xs font-medium border transition-colors ${
                      brush.mode === m.id
                        ? 'border-[#e8501a] bg-[#e8501a]/10 text-[#c94015] dark:text-[#ff7a45]'
                        : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <SliderRow
                label="Brush Size"
                value={brush.size}
                min={4}
                max={180}
                unit="px"
                onChange={(size) => setBrush((b) => ({ ...b, size }))}
              />
              <SliderRow
                label="Hardness"
                value={brush.hardness}
                min={0}
                max={100}
                unit="%"
                onChange={(hardness) => setBrush((b) => ({ ...b, hardness }))}
              />
              <SliderRow
                label="Opacity"
                value={brush.opacity}
                min={5}
                max={100}
                unit="%"
                onChange={(opacity) => setBrush((b) => ({ ...b, opacity }))}
              />
              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                Tip: Paint directly on the photo canvas to hide or restore hair, shoulders, and
                edges. Use [ and ] keys to resize the brush.
              </p>
            </SectionGroup>

            <SectionGroup title="Edge Refinement">
              <SliderRow
                label="Feather"
                value={photoState.maskRefine.feather}
                min={0}
                max={20}
                step={0.5}
                unit="px"
                onChange={(feather) =>
                  setPhotoState((p) => ({ ...p, maskRefine: { ...p.maskRefine, feather } }))
                }
              />
              <SliderRow
                label="Smooth Edges"
                value={photoState.maskRefine.smooth}
                min={0}
                max={10}
                onChange={(smooth) =>
                  setPhotoState((p) => ({ ...p, maskRefine: { ...p.maskRefine, smooth } }))
                }
              />
              <SliderRow
                label="Expand / Contract"
                value={photoState.maskRefine.expand}
                min={-12}
                max={12}
                unit="px"
                onChange={(expand) =>
                  setPhotoState((p) => ({ ...p, maskRefine: { ...p.maskRefine, expand } }))
                }
              />
              <SliderRow
                label="Anti-Halo Cleanup"
                value={photoState.maskRefine.decontaminate}
                min={0}
                max={100}
                unit="%"
                onChange={(decontaminate) =>
                  setPhotoState((p) => ({ ...p, maskRefine: { ...p.maskRefine, decontaminate } }))
                }
              />
            </SectionGroup>
          </div>
        );

      case 'settings':
        return (
          <div className="space-y-4">
            <SectionGroup title="Passport Photo Background Mode">
              <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                Quick official backgrounds preserving original facial features and identity.
              </p>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { label: 'White', color: '#ffffff' },
                  { label: 'Light Blue', color: '#dbeafe' },
                  { label: 'Sky Blue', color: '#60a5fa' },
                ].map((opt) => (
                  <button
                    key={opt.color}
                    type="button"
                    onClick={() =>
                      commitPhotoState((p) => ({
                        ...p,
                        passportMode: true,
                        bgKind: 'color',
                        solidColor: opt.color,
                        shadow: { ...p.shadow, enabled: false },
                      }))
                    }
                    className="flex flex-col items-center gap-1 p-2 rounded-lg border border-stone-200 dark:border-stone-700 hover:border-[#e8501a]"
                  >
                    <span
                      className="w-7 h-7 rounded-md border border-stone-300"
                      style={{ backgroundColor: opt.color }}
                    />
                    <span className="text-[10px] font-medium text-stone-700 dark:text-stone-300">
                      {opt.label}
                    </span>
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300">
                <input
                  type="checkbox"
                  checked={photoState.passportMode}
                  onChange={(e) =>
                    commitPhotoState((p) => ({ ...p, passportMode: e.target.checked }))
                  }
                  className="accent-[#e8501a]"
                />
                Show Passport Framing Guides
              </label>
            </SectionGroup>

            <SectionGroup title="AI Model & Local Storage">
              <button
                type="button"
                onClick={() => {
                  void ensurePreloaded();
                  showToast('Preloading local segmentation models in background.');
                }}
                className="w-full px-3 py-2 rounded-lg text-xs font-medium border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                Preload Photo AI Models
              </button>
              <button
                type="button"
                onClick={async () => {
                  await clearActivePhotoProject();
                  setSavedProjectNotice(null);
                  showToast('Cleared saved browser draft.');
                }}
                className="w-full px-3 py-2 rounded-lg text-xs font-medium border border-stone-200 dark:border-stone-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
              >
                Clear Saved Project Cache
              </button>
            </SectionGroup>

            <SectionGroup title="Privacy">
              <p className="text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">
                Your photos and videos are processed locally in your browser. Your private media is
                not uploaded to our servers.
              </p>
            </SectionGroup>
          </div>
        );
    }
  };

  // Reusable right inspector panel body (always smoothly scrollable!)
  const renderRightPanelBody = () => {
    const isPhoto = mode === 'photo';
    const bgT = isPhoto ? photoState.bgTransform : videoState.bgTransform;
    const subj = isPhoto ? photoState.subject : videoState.subject;
    const shd = isPhoto ? photoState.shadow : videoState.shadow;

    const updateBgT = (patch: Partial<typeof bgT>) => {
      if (isPhoto) {
        setPhotoState((p) => ({ ...p, bgTransform: { ...p.bgTransform, ...patch } }));
      } else {
        setVideoState((p) => ({ ...p, bgTransform: { ...p.bgTransform, ...patch } }));
      }
    };

    const updateSubj = (patch: Partial<typeof subj>) => {
      if (isPhoto) {
        setPhotoState((p) => ({ ...p, subject: { ...p.subject, ...patch } }));
      } else {
        setVideoState((p) => ({ ...p, subject: { ...p.subject, ...patch } }));
      }
    };

    const updateShadow = (patch: Partial<typeof shd>) => {
      if (isPhoto) {
        setPhotoState((p) => ({ ...p, shadow: { ...p.shadow, ...patch } }));
      } else {
        setVideoState((p) => ({ ...p, shadow: { ...p.shadow, ...patch } }));
      }
    };

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-stone-100 dark:bg-stone-800/80">
          {(
            [
              { id: 'background', label: 'BG' },
              { id: 'subject', label: 'Subject' },
              { id: isPhoto ? 'effects' : 'video', label: isPhoto ? 'Shadow' : 'Keying' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setRightTab(t.id)}
              className={`px-2 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                rightTab === t.id
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                  : 'text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {rightTab === 'background' && (
          <SectionGroup
            title="Background Properties"
            action={
              <button
                type="button"
                onClick={() => updateBgT({ ...DEFAULT_BG_TRANSFORM })}
                className="text-[11px] font-medium text-[#e8501a] hover:underline"
              >
                Reset
              </button>
            }
          >
            <div className="grid grid-cols-3 gap-1">
              {(['cover', 'contain', 'stretch'] as const).map((fit) => (
                <button
                  key={fit}
                  type="button"
                  onClick={() => updateBgT({ fit })}
                  className={`px-2 py-1.5 rounded-md text-[11px] font-medium capitalize border transition-colors ${
                    bgT.fit === fit
                      ? 'border-[#e8501a] bg-[#e8501a]/10 text-[#c94015] dark:text-[#ff7a45]'
                      : 'border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300'
                  }`}
                >
                  {fit}
                </button>
              ))}
            </div>
            <SliderRow
              label="Scale / Zoom"
              value={Math.round(bgT.scale * 100)}
              min={50}
              max={300}
              unit="%"
              onChange={(v) => updateBgT({ scale: v / 100 })}
            />
            <SliderRow label="Position X" value={bgT.x} min={-100} max={100} unit="%" onChange={(x) => updateBgT({ x })} />
            <SliderRow label="Position Y" value={bgT.y} min={-100} max={100} unit="%" onChange={(y) => updateBgT({ y })} />
            <SliderRow label="Rotation" value={bgT.rotation} min={-180} max={180} unit="°" onChange={(rotation) => updateBgT({ rotation })} />
            <SliderRow label="Blur" value={bgT.blur} min={0} max={40} unit="px" onChange={(blur) => updateBgT({ blur })} />
            <SliderRow label="Opacity" value={bgT.opacity} min={0} max={100} unit="%" onChange={(opacity) => updateBgT({ opacity })} />
            <SliderRow label="Brightness" value={bgT.brightness} min={30} max={180} unit="%" onChange={(brightness) => updateBgT({ brightness })} />
            <SliderRow label="Contrast" value={bgT.contrast} min={50} max={180} unit="%" onChange={(contrast) => updateBgT({ contrast })} />
          </SectionGroup>
        )}

        {rightTab === 'subject' && (
          <>
            <SectionGroup
              title="Transform & Position"
              action={
                <button
                  type="button"
                  onClick={() => updateSubj({ ...DEFAULT_SUBJECT_TRANSFORM })}
                  className="text-[11px] font-medium text-[#e8501a] hover:underline"
                >
                  Center
                </button>
              }
            >
              <SliderRow label="Position X" value={subj.x} min={-100} max={100} unit="%" onChange={(x) => updateSubj({ x })} />
              <SliderRow label="Position Y" value={subj.y} min={-100} max={100} unit="%" onChange={(y) => updateSubj({ y })} />
              <SliderRow
                label="Scale"
                value={Math.round(subj.scale * 100)}
                min={20}
                max={300}
                unit="%"
                onChange={(v) => updateSubj({ scale: v / 100 })}
              />
              <SliderRow label="Rotation" value={subj.rotation} min={-180} max={180} unit="°" onChange={(rotation) => updateSubj({ rotation })} />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => updateSubj({ flipX: !subj.flipX })}
                  className={`inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium border ${
                    subj.flipX
                      ? 'border-[#e8501a] bg-[#e8501a]/10 text-[#c94015] dark:text-[#ff7a45]'
                      : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300'
                  }`}
                >
                  <FlipHorizontal2 className="w-3.5 h-3.5" />
                  Flip H
                </button>
                <button
                  type="button"
                  onClick={() => updateSubj({ flipY: !subj.flipY })}
                  className={`inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium border ${
                    subj.flipY
                      ? 'border-[#e8501a] bg-[#e8501a]/10 text-[#c94015] dark:text-[#ff7a45]'
                      : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300'
                  }`}
                >
                  <FlipVertical2 className="w-3.5 h-3.5" />
                  Flip V
                </button>
              </div>
              <SliderRow label="Opacity" value={subj.opacity} min={0} max={100} unit="%" onChange={(opacity) => updateSubj({ opacity })} />
            </SectionGroup>

            <SectionGroup title="Tone & Color Matching">
              <SliderRow label="Brightness" value={subj.brightness} min={50} max={160} unit="%" onChange={(brightness) => updateSubj({ brightness })} />
              <SliderRow label="Contrast" value={subj.contrast} min={50} max={160} unit="%" onChange={(contrast) => updateSubj({ contrast })} />
              <SliderRow label="Saturation" value={subj.saturation} min={0} max={200} unit="%" onChange={(saturation) => updateSubj({ saturation })} />
              <SliderRow label="Warmth" value={subj.warmth} min={-50} max={50} onChange={(warmth) => updateSubj({ warmth })} />
              {isPhoto && (
                <>
                  <SliderRow label="Color Match to BG" value={subj.colorMatch} min={0} max={100} unit="%" onChange={(colorMatch) => updateSubj({ colorMatch })} />
                  <SliderRow label="Edge Blending" value={subj.edgeBlend} min={0} max={100} unit="%" onChange={(edgeBlend) => updateSubj({ edgeBlend })} />
                </>
              )}
            </SectionGroup>
          </>
        )}

        {(rightTab === 'effects' || (isPhoto && rightTab === 'video')) && (
          <>
            <SectionGroup
              title="Natural Shadow"
              action={
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-stone-700 dark:text-stone-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shd.enabled}
                    onChange={(e) => updateShadow({ enabled: e.target.checked })}
                    className="accent-[#e8501a]"
                  />
                  On
                </label>
              }
            >
              <SliderRow label="Direction" value={shd.angle} min={0} max={360} unit="°" onChange={(angle) => updateShadow({ angle })} />
              <SliderRow label="Distance" value={shd.distance} min={0} max={80} unit="px" onChange={(distance) => updateShadow({ distance })} />
              <SliderRow label="Shadow Blur" value={shd.blur} min={0} max={80} unit="px" onChange={(blur) => updateShadow({ blur })} />
              <SliderRow label="Opacity" value={shd.opacity} min={0} max={100} unit="%" onChange={(opacity) => updateShadow({ opacity })} />
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-stone-700 dark:text-stone-300">Shadow Color</span>
                <input
                  type="color"
                  value={shd.color}
                  onChange={(e) => updateShadow({ color: e.target.value })}
                  className="w-9 h-7 rounded cursor-pointer border border-stone-200 dark:border-stone-700"
                />
              </div>
            </SectionGroup>

            <SectionGroup title="Mask Edge Controls">
              <SliderRow
                label="Feather"
                value={photoState.maskRefine.feather}
                min={0}
                max={20}
                step={0.5}
                unit="px"
                onChange={(feather) =>
                  setPhotoState((p) => ({ ...p, maskRefine: { ...p.maskRefine, feather } }))
                }
              />
              <SliderRow
                label="Smooth Edges"
                value={photoState.maskRefine.smooth}
                min={0}
                max={10}
                onChange={(smooth) =>
                  setPhotoState((p) => ({ ...p, maskRefine: { ...p.maskRefine, smooth } }))
                }
              />
              <SliderRow
                label="Expand / Contract"
                value={photoState.maskRefine.expand}
                min={-12}
                max={12}
                unit="px"
                onChange={(expand) =>
                  setPhotoState((p) => ({ ...p, maskRefine: { ...p.maskRefine, expand } }))
                }
              />
              <SliderRow
                label="Color Decontamination"
                value={photoState.maskRefine.decontaminate}
                min={0}
                max={100}
                unit="%"
                onChange={(decontaminate) =>
                  setPhotoState((p) => ({ ...p, maskRefine: { ...p.maskRefine, decontaminate } }))
                }
              />
            </SectionGroup>
          </>
        )}

        {!isPhoto && rightTab === 'video' && (
          <>
            <SectionGroup
              title="Green Screen / Chroma Key"
              action={
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={videoState.chroma.enabled}
                    onChange={(e) =>
                      setVideoState((p) => ({
                        ...p,
                        chroma: { ...p.chroma, enabled: e.target.checked },
                      }))
                    }
                    className="accent-[#e8501a]"
                  />
                  On
                </label>
              }
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-stone-700 dark:text-stone-300">Key Color</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setVideoState((p) => ({
                        ...p,
                        chroma: { ...p.chroma, enabled: true, keyColor: '#00b140' },
                      }))
                    }
                    className="w-6 h-6 rounded bg-[#00b140] border border-black/20"
                    title="Green Screen"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setVideoState((p) => ({
                        ...p,
                        chroma: { ...p.chroma, enabled: true, keyColor: '#0047bb' },
                      }))
                    }
                    className="w-6 h-6 rounded bg-[#0047bb] border border-black/20"
                    title="Blue Screen"
                  />
                  <input
                    type="color"
                    value={videoState.chroma.keyColor}
                    onChange={(e) =>
                      setVideoState((p) => ({
                        ...p,
                        chroma: { ...p.chroma, enabled: true, keyColor: e.target.value },
                      }))
                    }
                    className="w-8 h-6 rounded cursor-pointer border border-stone-200 dark:border-stone-700"
                  />
                </div>
              </div>
              <SliderRow
                label="Color Tolerance"
                value={videoState.chroma.tolerance}
                min={5}
                max={95}
                onChange={(tolerance) =>
                  setVideoState((p) => ({ ...p, chroma: { ...p.chroma, tolerance } }))
                }
              />
              <SliderRow
                label="Edge Softness"
                value={videoState.chroma.softness}
                min={0}
                max={60}
                onChange={(softness) =>
                  setVideoState((p) => ({ ...p, chroma: { ...p.chroma, softness } }))
                }
              />
              <SliderRow
                label="Spill Suppression"
                value={videoState.chroma.spill}
                min={0}
                max={100}
                unit="%"
                onChange={(spill) =>
                  setVideoState((p) => ({ ...p, chroma: { ...p.chroma, spill } }))
                }
              />
            </SectionGroup>

            <SectionGroup title="AI Person Segmentation">
              <button
                type="button"
                disabled={videoAiStatus.stage === 'loading'}
                onClick={() => void toggleVideoAiSegmentation(!videoState.ai.enabled)}
                className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  videoState.ai.enabled
                    ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900'
                    : 'bg-[#e8501a] text-white hover:bg-[#c94015]'
                }`}
              >
                {videoAiStatus.stage === 'loading' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5" />
                )}
                {videoState.ai.enabled ? 'AI Active (Turn Off)' : 'Enable AI Removal'}
              </button>
              <div className="grid grid-cols-3 gap-1">
                {(['speed', 'balanced', 'quality'] as const).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() =>
                      setVideoState((p) => ({ ...p, ai: { ...p.ai, quality: q } }))
                    }
                    className={`px-2 py-1.5 rounded-md text-[11px] font-medium capitalize border ${
                      videoState.ai.quality === q
                        ? 'border-[#e8501a] bg-[#e8501a]/10 text-[#c94015] dark:text-[#ff7a45]'
                        : 'border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
              <SliderRow
                label="Flicker Smoothing"
                value={videoState.ai.temporalSmoothing}
                min={0}
                max={90}
                unit="%"
                onChange={(temporalSmoothing) =>
                  setVideoState((p) => ({ ...p, ai: { ...p.ai, temporalSmoothing } }))
                }
              />
              <SliderRow
                label="Mask Expand / Shrink"
                value={videoState.maskRefine.expand}
                min={-10}
                max={10}
                onChange={(expand) =>
                  setVideoState((p) => ({ ...p, maskRefine: { ...p.maskRefine, expand } }))
                }
              />
            </SectionGroup>

            <SectionGroup
              title="Shadow"
              action={
                <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shd.enabled}
                    onChange={(e) => updateShadow({ enabled: e.target.checked })}
                    className="accent-[#e8501a]"
                  />
                  On
                </label>
              }
            >
              <SliderRow label="Shadow Blur" value={shd.blur} min={0} max={80} unit="px" onChange={(blur) => updateShadow({ blur })} />
              <SliderRow label="Opacity" value={shd.opacity} min={0} max={100} unit="%" onChange={(opacity) => updateShadow({ opacity })} />
            </SectionGroup>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f5f3ef] dark:bg-[#100d0a] text-stone-900 dark:text-stone-100">
      {/* Hidden file inputs */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void loadPhotoFile(file, file.name, false);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void loadPhotoFile(file, file.name, false);
          e.target.value = '';
        }}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,video/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) loadVideoFile(file);
          e.target.value = '';
        }}
      />
      <input
        ref={bgImageInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleUploadCustomBg(file);
          e.target.value = '';
        }}
      />
      <input
        ref={bgVideoInputRef}
        type="file"
        accept="video/mp4,video/webm,video/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleUploadBgVideo(file);
          e.target.value = '';
        }}
      />

      {/* Hidden video source elements for canvas compositing */}
      {videoUrl && (
        <video
          ref={videoElRef}
          src={videoUrl}
          playsInline
          muted={videoMuted}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            setVideoDuration(v.duration || 0);
            setVideoDims({ w: v.videoWidth || 0, h: v.videoHeight || 0 });
            v.volume = videoVolume;
            v.playbackRate = videoSpeed;
          }}
          onTimeUpdate={(e) => setVideoCurrentTime(e.currentTarget.currentTime)}
          onEnded={() => setVideoPlaying(false)}
          className="hidden"
        />
      )}
      {videoState.bgVideoUrl && (
        <video
          ref={bgVideoElRef}
          src={videoState.bgVideoUrl}
          playsInline
          loop
          muted
          onCanPlay={() => setBgVideoTick((t) => t + 1)}
          className="hidden"
        />
      )}

      {/* TOP TOOLBAR */}
      <header className="sticky top-0 z-40 h-14 flex items-center justify-between gap-2 sm:gap-4 px-3 sm:px-4 bg-white dark:bg-[#1a1612] border-b border-stone-200 dark:border-stone-800 shrink-0">
        {/* Brand */}
        <Link
          to="/"
          className="flex items-center gap-2 shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8501a] rounded-md"
        >
          <span className="w-7 h-7 rounded-lg bg-[#e8501a] text-white flex items-center justify-center font-bold text-xs">
            LY
          </span>
          <span className="hidden sm:inline text-sm font-bold tracking-tight text-stone-900 dark:text-stone-100">
            LoveYou Background Studio
          </span>
        </Link>

        {/* Mode switch */}
        <div className="flex items-center gap-1 p-1 rounded-lg bg-stone-100 dark:bg-stone-800 shrink-0">
          <button
            type="button"
            onClick={() => {
              setMode('photo');
              if (rightTab === 'video') setRightTab('background');
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'photo'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                : 'text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            Photo
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('video');
              setRightTab('video');
              setCompareActive(false);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'video'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                : 'text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            Video
          </button>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!canUndo}
            onClick={handleUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="hidden md:inline-flex p-2 rounded-lg text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-35 transition-colors"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={handleRedo}
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
            className="hidden md:inline-flex p-2 rounded-lg text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-35 transition-colors"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleReset}
            title="Reset edits"
            aria-label="Reset"
            className="hidden sm:inline-flex p-2 rounded-lg text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={mode === 'photo' ? !hasPhoto : !videoUrl}
            onClick={() => {
              if (mode === 'photo') {
                setCompareActive((c) => !c);
              } else if (videoElRef.current) {
                const v = videoElRef.current;
                if (v.paused) {
                  v.play().catch(() => {});
                  setVideoPlaying(true);
                } else {
                  v.pause();
                  setVideoPlaying(false);
                }
              }
            }}
            className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap disabled:opacity-40 ${
              compareActive && mode === 'photo'
                ? 'border-[#e8501a] bg-[#e8501a]/10 text-[#c94015] dark:text-[#ff7a45]'
                : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            {mode === 'photo' ? (compareActive ? 'Split View' : 'Preview') : 'Play'}
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle light or dark mode"
            className="p-2 rounded-lg text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setExportError(null);
              setExportDoneMessage(null);
              setExportOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg text-xs font-semibold bg-[#e8501a] text-white hover:bg-[#c94015] transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download</span>
          </button>
        </div>
      </header>

      {/* MAIN 3-COLUMN WORKSPACE (strictly viewport-locked on desktop, flexible on mobile) */}
      <div className="flex-1 lg:flex-none flex flex-col lg:flex-row lg:h-[calc(100dvh-3.5rem)] lg:max-h-[calc(100dvh-3.5rem)] lg:overflow-hidden min-h-0">
        {/* LEFT ICON RAIL + DRAWER (Desktop) */}
        <aside className="hidden lg:flex shrink-0 h-full max-h-full min-h-0 overflow-hidden border-r border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1a1612]">
          {/* Slim Icon Rail */}
          <nav
            className="w-[68px] h-full min-h-0 overflow-y-auto overscroll-contain custom-scrollbar flex flex-col items-center gap-0.5 py-2 pb-6 border-r border-stone-200/80 dark:border-stone-800"
            aria-label="Editor tools"
          >
            {LEFT_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = leftTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectLeftTab(item.id)}
                  className={`w-[58px] py-2 rounded-lg flex flex-col items-center gap-1 transition-colors shrink-0 ${
                    active
                      ? 'bg-[#e8501a]/10 text-[#c94015] dark:text-[#ff7a45]'
                      : 'text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-900 dark:hover:text-stone-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="text-[10px] font-medium leading-none">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Left Tool Content Drawer (Scrollable!) */}
          <div className="w-[268px] h-full max-h-full min-h-0 overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-stone-200/80 dark:border-stone-800 shrink-0">
              <h2 className="text-xs font-semibold text-stone-900 dark:text-stone-100 capitalize">
                {LEFT_NAV_ITEMS.find((i) => i.id === leftTab)?.label}
              </h2>
            </div>
            <div
              ref={leftDrawerScrollRef}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar p-4 pb-10"
            >
              {renderLeftPanelBody()}
            </div>
          </div>
        </aside>

        {/* CENTER EDITING CANVAS */}
        <main
          onDragOver={(e) => {
            e.preventDefault();
            setIsDropHover(true);
          }}
          onDragLeave={() => setIsDropHover(false)}
          onDrop={handleWorkspaceDrop}
          className={`flex-1 min-w-0 min-h-[60dvh] lg:min-h-0 lg:h-full lg:max-h-full flex flex-col bg-[#ebe8e1] dark:bg-[#0d0a08] relative overflow-hidden ${
            isDropHover ? 'ring-2 ring-inset ring-[#e8501a]' : ''
          }`}
        >
          {/* Floating Preview Actions (Top-right over preview area — stays fixed while zooming/scrolling!) */}
          {mode === 'photo' && hasPhoto && (
            <div className="absolute top-3 right-3 z-20 flex flex-wrap items-center justify-end gap-1.5">
              {!hasCutout && (
                <button
                  type="button"
                  disabled={aiPhotoBusy}
                  onClick={() => void runPhotoAutoRemoveBg()}
                  title="Remove background using local AI when you need it"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#e8501a] hover:bg-[#c94015] text-white border border-white/15 shadow-lg transition-colors disabled:opacity-50"
                >
                  {aiPhotoBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" />
                  )}
                  <span>{aiPhotoBusy ? 'Removing...' : 'Remove Background'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={openFullViewTouchup}
                title="Open Full View Touchup & Beauty Studio (Acne Remove, Face Clean, Beauty Glow)"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#18120e]/85 hover:bg-[#e8501a] text-white border border-white/15 shadow-lg backdrop-blur-sm transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Full View Touchup</span>
              </button>
            </div>
          )}

          {/* Canvas viewport (true layout zoom with m-auto so all 4 edges stay scrollable!) */}
          <div
            ref={canvasViewportRef}
            onTouchStart={(e) => {
              if (e.touches.length === 2) {
                const d = Math.hypot(
                  e.touches[0].clientX - e.touches[1].clientX,
                  e.touches[0].clientY - e.touches[1].clientY
                );
                mainPinchRef.current = { startDist: Math.max(10, d), startZoom: zoom };
              }
            }}
            onTouchMove={(e) => {
              if (e.touches.length === 2 && mainPinchRef.current) {
                const d = Math.hypot(
                  e.touches[0].clientX - e.touches[1].clientX,
                  e.touches[0].clientY - e.touches[1].clientY
                );
                const next = (mainPinchRef.current.startZoom * d) / mainPinchRef.current.startDist;
                setZoom(Math.max(0.25, Math.min(4, +next.toFixed(2))));
              }
            }}
            onTouchEnd={() => {
              mainPinchRef.current = null;
            }}
            className="flex-1 min-h-0 flex p-3 sm:p-6 overflow-auto overscroll-contain custom-scrollbar"
          >
            {mode === 'photo' ? (
              !hasPhoto ? (
                <div className="m-auto w-full max-w-lg rounded-2xl border border-dashed border-stone-300 dark:border-stone-700 bg-white/90 dark:bg-[#1a1612]/90 p-8 sm:p-10 text-center space-y-4">
                  <div className="w-12 h-12 rounded-xl bg-[#e8501a]/10 text-[#e8501a] flex items-center justify-center mx-auto">
                    <ImageIcon className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                      Drop your photo to begin
                    </h2>
                    <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400">
                      Remove, replace, and craft stunning photo and video backgrounds — 100% locally
                      in your browser.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg text-xs font-semibold bg-[#e8501a] text-white hover:bg-[#c94015] transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload Photo
                    </button>
                    <button
                      type="button"
                      onClick={() => setCameraOpen(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-medium border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-800 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-700 transition-colors"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Use Camera
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('video');
                        setRightTab('video');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-medium border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-800 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-700 transition-colors"
                    >
                      <Film className="w-3.5 h-3.5" />
                      Switch to Video
                    </button>
                  </div>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">
                    JPG, PNG, WebP · Private local processing
                  </p>
                </div>
              ) : (
                <div
                  className="relative m-auto shrink-0 shadow-xl rounded-lg overflow-hidden select-none touch-none"
                  style={{
                    ...CHECKER_STYLE,
                    width: Math.max(40, Math.round(canvasFitSize.w * zoom)),
                    height: Math.max(40, Math.round(canvasFitSize.h * zoom)),
                  }}
                >
                  <canvas
                    ref={photoCanvasRef}
                    onPointerDown={handlePhotoPointerDown}
                    onPointerMove={handlePhotoPointerMove}
                    onPointerUp={handlePhotoPointerUp}
                    onPointerCancel={handlePhotoPointerUp}
                    onPointerLeave={() => {
                      setCursorPos(null);
                      handlePhotoPointerUp();
                    }}
                    style={{
                      width: Math.max(40, Math.round(canvasFitSize.w * zoom)),
                      height: Math.max(40, Math.round(canvasFitSize.h * zoom)),
                    }}
                    className={`block ${
                      compareActive
                        ? 'cursor-default'
                        : brush.mode !== 'none'
                          ? 'cursor-none'
                          : isDraggingSubject
                            ? 'cursor-grabbing'
                            : 'cursor-grab'
                    }`}
                  />

                  {/* Before/After Original Split Overlay */}
                  {compareActive && photoPreviewUrl && (
                    <>
                      <img
                        src={photoPreviewUrl}
                        alt="Original photo before editing"
                        className="absolute inset-0 w-full h-full object-contain pointer-events-none"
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
                        aria-label="Before and after split slider"
                        className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
                      />
                    </>
                  )}

                  {/* Optional Passport Framing Guide */}
                  {photoState.passportMode && !compareActive && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="w-[46%] h-[58%] rounded-[999px] border border-dashed border-[#e8501a]/75 -mt-[8%]" />
                    </div>
                  )}

                  {/* Brush live cursor ring */}
                  {brush.mode !== 'none' && cursorPos && !compareActive && (
                    <div
                      className="pointer-events-none absolute rounded-full border border-white shadow-[0_0_0_1px_rgba(0,0,0,0.65)]"
                      style={{
                        width: brush.size,
                        height: brush.size,
                        left: cursorPos.x - brush.size / 2,
                        top: cursorPos.y - brush.size / 2,
                      }}
                    />
                  )}

                  {/* Real AI loading progress overlay */}
                  {aiPhotoBusy && (
                    <div className="absolute inset-0 bg-stone-950/60 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center gap-3">
                      <Loader2 className="w-7 h-7 text-[#ff7a45] animate-spin" />
                      <div className="w-48 max-w-full space-y-1.5">
                        <p className="text-xs font-semibold text-white">{aiPhotoProgress || 'Processing...'}</p>
                        <div className="w-full h-1.5 rounded-full bg-white/20 overflow-hidden">
                          <div
                            className="h-full bg-[#e8501a] transition-all duration-300"
                            style={{ width: `${aiPhotoPercent}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )
            ) : !videoUrl ? (
              <div className="m-auto w-full max-w-lg rounded-2xl border border-dashed border-stone-300 dark:border-stone-700 bg-white/90 dark:bg-[#1a1612]/90 p-8 sm:p-10 text-center space-y-4">
                <div className="w-12 h-12 rounded-xl bg-[#e8501a]/10 text-[#e8501a] flex items-center justify-center mx-auto">
                  <Film className="w-6 h-6" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                    Drop a video to swap its background
                  </h2>
                  <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400">
                    Supports Green Screen chroma key and real MediaPipe AI person segmentation with
                    audio-preserved MP4 or WebM export.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg text-xs font-semibold bg-[#e8501a] text-white hover:bg-[#c94015] transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload MP4 / WebM Video
                </button>
              </div>
            ) : (
              <div
                className="relative m-auto shrink-0 shadow-xl rounded-lg overflow-hidden bg-black"
                style={{
                  width: Math.max(40, Math.round(canvasFitSize.w * zoom)),
                  height: Math.max(40, Math.round(canvasFitSize.h * zoom)),
                }}
              >
                <canvas
                  ref={videoCanvasRef}
                  style={{
                    width: Math.max(40, Math.round(canvasFitSize.w * zoom)),
                    height: Math.max(40, Math.round(canvasFitSize.h * zoom)),
                  }}
                  className="block"
                />
              </div>
            )}
          </div>

          {/* BOTTOM STATUS / VIDEO TRANSPORT BAR */}
          <div className="px-3 sm:px-4 py-2 bg-white dark:bg-[#1a1612] border-t border-stone-200 dark:border-stone-800 shrink-0 space-y-2">
            {mode === 'video' && videoUrl && (
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const v = videoElRef.current;
                    if (!v) return;
                    if (v.paused) {
                      v.play().catch(() => {});
                      setVideoPlaying(true);
                    } else {
                      v.pause();
                      setVideoPlaying(false);
                    }
                  }}
                  className="p-2 rounded-lg bg-[#e8501a] text-white hover:bg-[#c94015] shrink-0"
                  aria-label={videoPlaying ? 'Pause video' : 'Play video'}
                >
                  {videoPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>

                <span className="font-mono text-[11px] tabular-nums text-stone-600 dark:text-stone-400 shrink-0">
                  {formatTimeSec(videoCurrentTime)} / {formatTimeSec(videoDuration)}
                </span>

                <input
                  type="range"
                  min={0}
                  max={Math.max(0.1, videoDuration)}
                  step={0.05}
                  value={videoCurrentTime}
                  onChange={(e) => {
                    const t = Number(e.target.value);
                    setVideoCurrentTime(t);
                    if (videoElRef.current) videoElRef.current.currentTime = t;
                  }}
                  aria-label="Video timeline seek"
                  className="flex-1 min-w-[100px] h-1.5 rounded-full accent-[#e8501a] cursor-pointer"
                />

                <select
                  value={videoSpeed}
                  onChange={(e) => {
                    const sp = Number(e.target.value);
                    setVideoSpeed(sp);
                    if (videoElRef.current) videoElRef.current.playbackRate = sp;
                  }}
                  aria-label="Playback speed"
                  className="px-1.5 py-1 text-[11px] font-mono rounded border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800"
                >
                  <option value={0.5}>0.5×</option>
                  <option value={1}>1×</option>
                  <option value={1.5}>1.5×</option>
                  <option value={2}>2×</option>
                </select>

                <button
                  type="button"
                  onClick={() => {
                    const next = !videoMuted;
                    setVideoMuted(next);
                    if (videoElRef.current) videoElRef.current.muted = next;
                  }}
                  aria-label={videoMuted ? 'Unmute video' : 'Mute video'}
                  className="p-1.5 rounded-lg text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  {videoMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>

                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={videoMuted ? 0 : videoVolume}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setVideoVolume(val);
                    setVideoMuted(val === 0);
                    if (videoElRef.current) {
                      videoElRef.current.volume = val;
                      videoElRef.current.muted = val === 0;
                    }
                  }}
                  aria-label="Volume"
                  className="w-16 hidden sm:block accent-[#e8501a] cursor-pointer"
                />
              </div>
            )}

            <div className="flex items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-stone-400">
              <div className="flex items-center gap-2 truncate">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="truncate">
                  {mode === 'photo' && photoDims.w > 0
                    ? `${photoDims.w}×${photoDims.h} px · Processed locally in browser`
                    : mode === 'video' && videoDims.w > 0
                      ? `${videoDims.w}×${videoDims.h} px · Processed locally in browser`
                      : 'Processed locally in your browser. Your media is never uploaded.'}
                </span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.2).toFixed(2)))}
                  aria-label="Zoom out"
                  className="p-1.5 rounded hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <input
                  type="range"
                  min={25}
                  max={400}
                  step={5}
                  value={Math.round(zoom * 100)}
                  onChange={(e) => setZoom(Number(e.target.value) / 100)}
                  aria-label="Zoom percentage"
                  className="hidden sm:block w-20 h-1.5 rounded-full accent-[#e8501a] cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  title="Reset zoom to fit (100%)"
                  className="font-mono tabular-nums w-11 text-center py-0.5 rounded hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(4, +(z + 0.2).toFixed(2)))}
                  aria-label="Zoom in"
                  className="p-1.5 rounded hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  aria-label="Fit to canvas"
                  className="p-1.5 rounded hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </main>

        {/* RIGHT INSPECTOR SIDEBAR (Desktop — smoothly scrollable!) */}
        <aside className="hidden lg:flex flex-col w-[284px] h-full max-h-full min-h-0 overflow-hidden shrink-0 border-l border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1a1612]">
          <div className="px-4 py-3 border-b border-stone-200/80 dark:border-stone-800 shrink-0">
            <h2 className="text-xs font-semibold text-stone-900 dark:text-stone-100">
              Inspector
            </h2>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar p-4 pb-10">
            {renderRightPanelBody()}
          </div>
        </aside>
      </div>

      {/* MOBILE BOTTOM TOOLBAR (strictly compact <15% viewport height) */}
      <div className="lg:hidden sticky bottom-0 z-30 flex items-center justify-around px-1 py-1.5 bg-white dark:bg-[#1a1612] border-t border-stone-200 dark:border-stone-800">
        {(
          [
            { id: 'upload', label: 'Upload', icon: Upload },
            { id: 'remove-bg', label: 'AI BG', icon: Wand2 },
            { id: 'library', label: 'Library', icon: ImageIcon },
            { id: 'colors', label: 'Colors', icon: Palette },
            { id: 'eraser', label: 'Brush', icon: Eraser },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = mobileSheet === 'left' && leftTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                handleSelectLeftTab(item.id);
                setMobileSheet(active ? 'none' : 'left');
              }}
              className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-medium ${
                active ? 'text-[#e8501a]' : 'text-stone-600 dark:text-stone-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileSheet(mobileSheet === 'right' ? 'none' : 'right')}
          className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-medium ${
            mobileSheet === 'right' ? 'text-[#e8501a]' : 'text-stone-600 dark:text-stone-400'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
          <span>Adjust</span>
        </button>
      </div>

      {/* MOBILE EXPANDABLE DRAWER SHEET */}
      {mobileSheet !== 'none' && (
        <div className="lg:hidden fixed inset-x-0 bottom-[52px] z-40 max-h-[58dvh] flex flex-col overflow-hidden rounded-t-2xl border-t border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1a1612] shadow-2xl">
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-stone-200 dark:border-stone-800 shrink-0">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
              {mobileSheet === 'left' ? (
                LEFT_NAV_ITEMS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectLeftTab(item.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                      leftTab === item.id
                        ? 'bg-[#e8501a] text-white'
                        : 'text-stone-600 dark:text-stone-300'
                    }`}
                  >
                    {item.label}
                  </button>
                ))
              ) : (
                <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                  Adjust Properties
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setMobileSheet('none')}
              className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 shrink-0"
              aria-label="Close panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar p-4 pb-8">
            {mobileSheet === 'left' ? renderLeftPanelBody() : renderRightPanelBody()}
          </div>
        </div>
      )}

      {/* SEO & FAQ Section below studio workspace */}
      <PhotoSeoSection />

      {/* Camera Capture Modal */}
      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(file) => void loadPhotoFile(file, file.name, false)}
      />

      {/* Full View Touchup & Beauty Studio Modal */}
      <TouchupBeautyModal
        open={touchupOpen}
        sourceCanvas={touchupSourceCanvas}
        maskBuffer={touchupMaskSnapshot}
        onClose={() => setTouchupOpen(false)}
        onApply={handleApplyTouchup}
      />

      {/* Export Dialog */}
      <ExportDialog
        open={exportOpen}
        mode={mode}
        naturalWidth={photoDims.w}
        naturalHeight={photoDims.h}
        hasPhoto={hasPhoto}
        hasVideo={Boolean(videoUrl)}
        isExporting={isExporting}
        videoProgress={videoExportProgress}
        exportError={exportError}
        exportDoneMessage={exportDoneMessage}
        onClose={() => {
          if (!isExporting) setExportOpen(false);
        }}
        onExportPhoto={(opts) => void handleExportPhoto(opts)}
        onExportVideo={(opts) => void handleExportVideo(opts)}
        onCancelVideoExport={() => exportAbortRef.current?.abort()}
      />

      {/* Transient Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-16 lg:bottom-5 left-1/2 -translate-x-1/2 z-[110] inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-xs font-medium shadow-lg whitespace-nowrap"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
