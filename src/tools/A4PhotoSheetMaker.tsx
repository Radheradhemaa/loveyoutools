import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useToolWindowMode } from '../contexts/FocusModeContext';
import PreviewZoomBar from '../components/tool-system/PreviewZoomBar';
import { usePinchZoom } from '../lib/usePinchZoom';
import { jsPDF } from 'jspdf';
import {
  Upload,
  Trash2,
  RotateCw,
  RotateCcw,
  Crop,
  Printer,
  Download,
  Copy,
  LayoutGrid,
  SlidersHorizontal,
  Loader2,
  CheckCircle2,
  Plus,
  Image as ImageIcon,
  FileText,
  Sparkles,
  ZoomIn,
  ZoomOut,
  FlipHorizontal2,
  FlipVertical2,
  AlignCenterHorizontal,
  AlignCenterVertical,
  ArrowUpToLine,
  ArrowDownToLine,
  Maximize2,
  Move,
  RefreshCw,
} from 'lucide-react';
import {
  autoArrangePhotos,
  clampPhotoToPage,
  fitPhotoFrameToAspect,
  getEffectiveAspectRatio,
  getPageSizeMm,
  mmToPx,
  scalePhotoFrame,
} from './a4PhotoSheet/layout';
import {
  canvasToBlob,
  renderA4SheetToCanvas,
  triggerBlobDownload,
} from './a4PhotoSheet/renderer';
import ImageEditModal from './a4PhotoSheet/ImageEditModal';
import PrintPreviewModal from './a4PhotoSheet/PrintPreviewModal';
import {
  DEFAULT_SHEET_SETTINGS,
  type ArrangeMode,
  type ExportFormat,
  type PageOrientation,
  type SheetPhoto,
  type SheetSettings,
  type SnapGuides,
} from './a4PhotoSheet/types';

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

interface ActiveInteraction {
  type: 'move' | 'resize';
  photoId: string;
  corner?: ResizeCorner;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  sheetWidthPx: number;
  sheetHeightPx: number;
  originX: number;
  originY: number;
  originW: number;
  originH: number;
  aspectRatio: number;
}

const EMPTY_GUIDES: SnapGuides = {
  verticalCenter: false,
  horizontalCenter: false,
  marginLeft: false,
  marginRight: false,
  marginTop: false,
  marginBottom: false,
};

function createPhotoId() {
  return `p_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function readImageDimensions(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 1, height: img.naturalHeight || 1 });
    img.onerror = () => resolve({ width: 1, height: 1 });
    img.src = src;
  });
}

function buildInnerTransform(photo: SheetPhoto): string {
  const z = Math.max(0.5, Math.min(3, photo.zoom || 1));
  const maxShiftX = Math.max((z - 1) * 50, 25);
  const maxShiftY = Math.max((z - 1) * 50, 25);
  const tx = (photo.offsetX || 0) * maxShiftX;
  const ty = (photo.offsetY || 0) * maxShiftY;
  if (z === 1 && tx === 0 && ty === 0) return 'none';
  return `translate(${tx}%, ${ty}%) scale(${z})`;
}

function PhotoImage({ photo }: { photo: SheetPhoto }) {
  const [previewSrc, setPreviewSrc] = useState(photo.src);

  useEffect(() => {
    if (!photo.crop && photo.rotation === 0 && !photo.flipX && !photo.flipY) {
      setPreviewSrc(photo.src);
      return;
    }

    let active = true;
    let url: string | null = null;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!active) return;
      const natW = img.naturalWidth || photo.naturalWidth || 1;
      const natH = img.naturalHeight || photo.naturalHeight || 1;
      const isQuarter = photo.rotation === 90 || photo.rotation === 270;
      const rotW = isQuarter ? natH : natW;
      const rotH = isQuarter ? natW : natH;
      const maxDim = 900;
      const scale = Math.min(1, maxDim / Math.max(rotW, rotH));
      const fullW = Math.max(1, Math.round(rotW * scale));
      const fullH = Math.max(1, Math.round(rotH * scale));
      const drawW = Math.max(1, Math.round(natW * scale));
      const drawH = Math.max(1, Math.round(natH * scale));

      const full = document.createElement('canvas');
      full.width = fullW;
      full.height = fullH;
      const fctx = full.getContext('2d');
      if (fctx) {
        fctx.translate(fullW / 2, fullH / 2);
        fctx.rotate((photo.rotation * Math.PI) / 180);
        fctx.scale(photo.flipX ? -1 : 1, photo.flipY ? -1 : 1);
        fctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      }

      let outCanvas = full;
      if (photo.crop) {
        const sx = Math.round(photo.crop.x * fullW);
        const sy = Math.round(photo.crop.y * fullH);
        const sw = Math.max(1, Math.round(photo.crop.w * fullW));
        const sh = Math.max(1, Math.round(photo.crop.h * fullH));
        const cropped = document.createElement('canvas');
        cropped.width = sw;
        cropped.height = sh;
        const cctx = cropped.getContext('2d');
        if (cctx) {
          cctx.drawImage(full, sx, sy, sw, sh, 0, 0, sw, sh);
        }
        full.width = 0;
        full.height = 0;
        outCanvas = cropped;
      }

      outCanvas.toBlob(
        (blob) => {
          outCanvas.width = 0;
          outCanvas.height = 0;
          if (!active || !blob) return;
          url = URL.createObjectURL(blob);
          setPreviewSrc(url);
        },
        'image/jpeg',
        0.9
      );
    };
    img.src = photo.src;
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [photo.src, photo.rotation, photo.flipX, photo.flipY, photo.crop, photo.naturalWidth, photo.naturalHeight]);

  return (
    <img
      src={previewSrc}
      alt={photo.name}
      draggable={false}
      className={`w-full h-full pointer-events-none select-none block ${
        photo.fitMode === 'cover' ? 'object-cover' : 'object-contain'
      }`}
      style={{ transform: buildInnerTransform(photo) }}
    />
  );
}

export default function A4PhotoSheetMaker() {
  const [photos, setPhotos] = useState<SheetPhoto[]>([]);
  useToolWindowMode(photos.length > 0);
  const [settings, setSettings] = useState<SheetSettings>(DEFAULT_SHEET_SETTINGS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingPhotoId, setEditingPhotoId] = useState<string | null>(null);
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [isFileDragging, setIsFileDragging] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [guides, setGuides] = useState<SnapGuides>(EMPTY_GUIDES);
  const [isInteracting, setIsInteracting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const sheetViewportRef = useRef<HTMLDivElement>(null);
  const interactionRef = useRef<ActiveInteraction | null>(null);
  const photosRef = useRef<SheetPhoto[]>([]);
  const settingsRef = useRef<SheetSettings>(settings);

  photosRef.current = photos;
  settingsRef.current = settings;

  usePinchZoom(sheetViewportRef, {
    zoom: previewZoom,
    onZoomChange: setPreviewZoom,
    min: 0.1,
    max: 5,
    resetValue: 1,
    doubleTapZoom: 2,
  });

  const { widthMm: pageWidthMm, heightMm: pageHeightMm } = useMemo(
    () => getPageSizeMm(settings.orientation),
    [settings.orientation]
  );

  // Revoke unique blob URLs on unmount
  useEffect(() => {
    return () => {
      const seen = new Set<string>();
      for (const p of photosRef.current) {
        if (p.src.startsWith('blob:') && !seen.has(p.src)) {
          seen.add(p.src);
          URL.revokeObjectURL(p.src);
        }
      }
    };
  }, []);

  const flashStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? null : prev));
    }, 2600);
  }, []);

  const selectedPhoto = useMemo(
    () => (selectedId ? photos.find((p) => p.id === selectedId) || null : null),
    [selectedId, photos]
  );

  const editingPhoto = useMemo(
    () => (editingPhotoId ? photos.find((p) => p.id === editingPhotoId) || null : null),
    [editingPhotoId, photos]
  );

  const exportWidthPx = mmToPx(pageWidthMm, settings.dpi);
  const exportHeightPx = mmToPx(pageHeightMm, settings.dpi);

  // Add photos and automatically arrange ALL photos onto the single A4 sheet with zero cutting
  const addFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const validFiles = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
      if (validFiles.length === 0) return;

      const added: SheetPhoto[] = await Promise.all(
        validFiles.map(async (file, idx) => {
          const src = URL.createObjectURL(file);
          const dims = await readImageDimensions(src);
          return {
            id: createPhotoId(),
            name: file.name || `photo-${idx + 1}.jpg`,
            src,
            naturalWidth: dims.width,
            naturalHeight: dims.height,
            rotation: 0,
            flipX: false,
            flipY: false,
            crop: null,
            zoom: 1,
            offsetX: 0,
            offsetY: 0,
            xMm: 10,
            yMm: 10,
            wMm: 60,
            hMm: 60,
            tiltDeg: 0,
            zIndex: 1,
            fitMode: 'contain',
          };
        })
      );

      setPhotos((prev) => {
        const merged = [...prev, ...added];
        return autoArrangePhotos(merged, settingsRef.current, { resetTiltAndZoom: false });
      });
      setSelectedId(added[added.length - 1]?.id ?? null);
      flashStatus(`Added ${added.length} ${added.length === 1 ? 'photo' : 'photos'} — fitted on A4 sheet`);
    },
    [flashStatus]
  );

  // Global clipboard paste support (Ctrl+V / Cmd+V)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        void addFiles(files);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addFiles]);

  // Keyboard shortcuts (Delete/Backspace to remove selected, arrows to nudge position)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!selectedId || editingPhotoId || showPrintPreview) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const step = e.shiftKey ? 5 : 1; // mm
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        setPhotos((prev) =>
          prev.map((p) =>
            p.id === selectedId
              ? clampPhotoToPage({ ...p, xMm: p.xMm + dx, yMm: p.yMm + dy }, pageWidthMm, pageHeightMm)
              : p
          )
        );
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        setPhotos((prev) => {
          const target = prev.find((p) => p.id === selectedId);
          const remaining = prev.filter((p) => p.id !== selectedId);
          if (target?.src.startsWith('blob:') && !remaining.some((p) => p.src === target.src)) {
            URL.revokeObjectURL(target.src);
          }
          return remaining;
        });
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId, editingPhotoId, showPrintPreview, pageWidthMm, pageHeightMm]);

  const handleAutoArrange = useCallback(
    (nextSettings?: SheetSettings, resetTiltAndZoom = true) => {
      const cfg = nextSettings ?? settingsRef.current;
      setPhotos((prev) => autoArrangePhotos(prev, cfg, { resetTiltAndZoom }));
      if (!nextSettings) {
        flashStatus('All photos auto-arranged on A4 (no cutting)');
      }
    },
    [flashStatus]
  );

  const handleOrientationChange = (orientation: PageOrientation) => {
    const next = { ...settings, orientation };
    setSettings(next);
    setPhotos((prev) => autoArrangePhotos(prev, next, { resetTiltAndZoom: false }));
  };

  const handleArrangeModeChange = (arrangeMode: ArrangeMode) => {
    const next = { ...settings, arrangeMode };
    setSettings(next);
    setPhotos((prev) => autoArrangePhotos(prev, next, { resetTiltAndZoom: false }));
  };

  const handleMarginOrSpacingChange = (patch: Partial<Pick<SheetSettings, 'marginMm' | 'spacingMm'>>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    setPhotos((prev) => autoArrangePhotos(prev, next, { resetTiltAndZoom: false }));
  };

  const handleRemovePhoto = (id: string) => {
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      const remaining = prev.filter((p) => p.id !== id);
      if (target?.src.startsWith('blob:') && !remaining.some((p) => p.src === target.src)) {
        URL.revokeObjectURL(target.src);
      }
      return autoArrangePhotos(remaining, settingsRef.current, { resetTiltAndZoom: false });
    });
    if (selectedId === id) setSelectedId(null);
  };

  const handleDuplicatePhoto = (id: string) => {
    const newId = createPhotoId();
    setPhotos((prev) => {
      const source = prev.find((p) => p.id === id);
      if (!source) return prev;
      const copy: SheetPhoto = {
        ...source,
        id: newId,
        zIndex: prev.length + 1,
      };
      return autoArrangePhotos([...prev, copy], settingsRef.current, { resetTiltAndZoom: false });
    });
    setSelectedId(newId);
    flashStatus('Photo duplicated & arranged on sheet');
  };

  const handleClearAll = () => {
    const seen = new Set<string>();
    for (const p of photos) {
      if (p.src.startsWith('blob:') && !seen.has(p.src)) {
        seen.add(p.src);
        URL.revokeObjectURL(p.src);
      }
    }
    setPhotos([]);
    setSelectedId(null);
    setPreviewZoom(1);
  };

  const updatePhoto = useCallback((id: string, updater: (p: SheetPhoto) => SheetPhoto) => {
    setPhotos((prev) => prev.map((p) => (p.id === id ? updater(p) : p)));
  }, []);

  const handleRotateStep = (id: string, delta: 90 | -90) => {
    updatePhoto(id, (p) => {
      const nextRot = (((p.rotation + delta + 360) % 360) as 0 | 90 | 180 | 270);
      return fitPhotoFrameToAspect({ ...p, rotation: nextRot, crop: null }, pageWidthMm, pageHeightMm);
    });
  };

  const handleScaleFrame = (id: string, factor: number) => {
    updatePhoto(id, (p) => scalePhotoFrame(p, factor, pageWidthMm, pageHeightMm));
  };

  const handleWidthSlider = (id: string, targetWidthMm: number) => {
    updatePhoto(id, (p) => {
      const ratio = getEffectiveAspectRatio(p);
      let wMm = Math.max(14, Math.min(pageWidthMm, targetWidthMm));
      let hMm = wMm / ratio;
      if (hMm > pageHeightMm) {
        hMm = pageHeightMm;
        wMm = hMm * ratio;
      }
      const cx = p.xMm + p.wMm / 2;
      const cy = p.yMm + p.hMm / 2;
      return clampPhotoToPage(
        { ...p, xMm: cx - wMm / 2, yMm: cy - hMm / 2, wMm, hMm },
        pageWidthMm,
        pageHeightMm
      );
    });
  };

  const handleBringToFront = (id: string) => {
    setPhotos((prev) => {
      const maxZ = prev.reduce((m, p) => Math.max(m, p.zIndex), 0);
      return prev.map((p) => (p.id === id ? { ...p, zIndex: maxZ + 1 } : p));
    });
  };

  const handleSendToBack = (id: string) => {
    setPhotos((prev) => {
      const minZ = prev.reduce((m, p) => Math.min(m, p.zIndex), 1);
      return prev.map((p) => (p.id === id ? { ...p, zIndex: minZ - 1 } : p));
    });
  };

  const handleAlignPhoto = (id: string, edge: 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom') => {
    const m = settings.marginMm;
    updatePhoto(id, (p) => {
      let { xMm, yMm } = p;
      if (edge === 'left') xMm = m;
      if (edge === 'centerX') xMm = (pageWidthMm - p.wMm) / 2;
      if (edge === 'right') xMm = pageWidthMm - m - p.wMm;
      if (edge === 'top') yMm = m;
      if (edge === 'centerY') yMm = (pageHeightMm - p.hMm) / 2;
      if (edge === 'bottom') yMm = pageHeightMm - m - p.hMm;
      return clampPhotoToPage({ ...p, xMm, yMm }, pageWidthMm, pageHeightMm);
    });
  };

  // --- Direct Pointer Drag Movement & Aspect-Locked Corner Resize ---
  const startMove = (e: ReactPointerEvent<HTMLDivElement>, photo: SheetPhoto) => {
    e.stopPropagation();
    const sheetEl = sheetRef.current;
    if (!sheetEl) return;
    const rect = sheetEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    setSelectedId(photo.id);
    // Bring touched photo to top softly on drag start
    handleBringToFront(photo.id);

    interactionRef.current = {
      type: 'move',
      photoId: photo.id,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      sheetWidthPx: rect.width,
      sheetHeightPx: rect.height,
      originX: photo.xMm,
      originY: photo.yMm,
      originW: photo.wMm,
      originH: photo.hMm,
      aspectRatio: getEffectiveAspectRatio(photo),
    };
    setIsInteracting(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore WebView capture quirks
    }
  };

  const startResize = (e: ReactPointerEvent<HTMLButtonElement>, photo: SheetPhoto, corner: ResizeCorner) => {
    e.stopPropagation();
    e.preventDefault();
    const sheetEl = sheetRef.current;
    if (!sheetEl) return;
    const rect = sheetEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    interactionRef.current = {
      type: 'resize',
      photoId: photo.id,
      corner,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      sheetWidthPx: rect.width,
      sheetHeightPx: rect.height,
      originX: photo.xMm,
      originY: photo.yMm,
      originW: photo.wMm,
      originH: photo.hMm,
      aspectRatio: getEffectiveAspectRatio(photo),
    };
    setIsInteracting(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore WebView capture quirks
    }
  };

  const handleInteractionMove = (e: ReactPointerEvent<HTMLElement>) => {
    const it = interactionRef.current;
    if (!it || it.pointerId !== e.pointerId) return;
    e.preventDefault();

    const dxMm = ((e.clientX - it.startClientX) / it.sheetWidthPx) * pageWidthMm;
    const dyMm = ((e.clientY - it.startClientY) / it.sheetHeightPx) * pageHeightMm;

    if (it.type === 'move') {
      let nextX = it.originX + dxMm;
      let nextY = it.originY + dyMm;
      const nextGuides: SnapGuides = { ...EMPTY_GUIDES };

      if (settings.snapToGuides) {
        const snapThresh = 2.6; // mm
        const m = settings.marginMm;
        const centerX = (pageWidthMm - it.originW) / 2;
        const centerY = (pageHeightMm - it.originH) / 2;

        if (Math.abs(nextX - centerX) <= snapThresh) {
          nextX = centerX;
          nextGuides.verticalCenter = true;
        } else if (Math.abs(nextX - m) <= snapThresh) {
          nextX = m;
          nextGuides.marginLeft = true;
        } else if (Math.abs(nextX - (pageWidthMm - m - it.originW)) <= snapThresh) {
          nextX = pageWidthMm - m - it.originW;
          nextGuides.marginRight = true;
        }

        if (Math.abs(nextY - centerY) <= snapThresh) {
          nextY = centerY;
          nextGuides.horizontalCenter = true;
        } else if (Math.abs(nextY - m) <= snapThresh) {
          nextY = m;
          nextGuides.marginTop = true;
        } else if (Math.abs(nextY - (pageHeightMm - m - it.originH)) <= snapThresh) {
          nextY = pageHeightMm - m - it.originH;
          nextGuides.marginBottom = true;
        }
      }

      setGuides(nextGuides);
      setPhotos((prev) =>
        prev.map((p) =>
          p.id === it.photoId
            ? clampPhotoToPage({ ...p, xMm: nextX, yMm: nextY }, pageWidthMm, pageHeightMm)
            : p
        )
      );
      return;
    }

    // Aspect-ratio locked corner resize so photo NEVER cuts or distorts
    const corner = it.corner || 'se';
    const ratio = it.aspectRatio;
    const minW = ratio >= 1 ? 16 * ratio : 16;
    const xSign = corner === 'ne' || corner === 'se' ? 1 : -1;
    const ySign = corner === 'sw' || corner === 'se' ? 1 : -1;

    // Project pointer drag along width/height direction smoothly
    const candidateWFromX = it.originW + dxMm * xSign;
    const candidateWFromY = (it.originH + dyMm * ySign) * ratio;
    const rawW =
      Math.abs(dxMm) >= Math.abs(dyMm) * ratio ? candidateWFromX : candidateWFromY;

    let nextW = Math.max(minW, rawW);
    let nextH = nextW / ratio;

    // Anchor opposite corner strictly inside the A4 page
    const anchorRight = it.originX + it.originW;
    const anchorBottom = it.originY + it.originH;
    const maxW = xSign > 0 ? pageWidthMm - it.originX : anchorRight;
    const maxH = ySign > 0 ? pageHeightMm - it.originY : anchorBottom;

    if (nextW > maxW) {
      nextW = maxW;
      nextH = nextW / ratio;
    }
    if (nextH > maxH) {
      nextH = maxH;
      nextW = nextH * ratio;
    }

    const nextX = xSign > 0 ? it.originX : anchorRight - nextW;
    const nextY = ySign > 0 ? it.originY : anchorBottom - nextH;

    setPhotos((prev) =>
      prev.map((p) =>
        p.id === it.photoId
          ? clampPhotoToPage(
              { ...p, xMm: nextX, yMm: nextY, wMm: nextW, hMm: nextH, fitMode: 'contain' },
              pageWidthMm,
              pageHeightMm
            )
          : p
      )
    );
  };

  const endInteraction = () => {
    interactionRef.current = null;
    setIsInteracting(false);
    setGuides(EMPTY_GUIDES);
  };

  const handleDropZoneDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsFileDragging(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      void addFiles(e.dataTransfer.files);
    }
  };

  const handleExport = async (format: ExportFormat) => {
    if (photos.length === 0) {
      flashStatus('Upload at least one photo first');
      return;
    }

    setExportingFormat(format);
    try {
      const canvas = await renderA4SheetToCanvas(photos, settings, { dpi: settings.dpi });
      const timestamp = new Date().toISOString().slice(0, 10);

      if (format === 'pdf') {
        const pdf = new jsPDF({
          orientation: settings.orientation,
          unit: 'mm',
          format: 'a4',
          compress: true,
        });
        const dataUrl = canvas.toDataURL('image/jpeg', settings.jpgQuality);
        pdf.addImage(dataUrl, 'JPEG', 0, 0, pageWidthMm, pageHeightMm, undefined, 'FAST');
        pdf.save(`a4-photo-sheet-${settings.dpi}dpi-${timestamp}.pdf`);
        flashStatus(`Downloaded A4 PDF (${settings.dpi} DPI)`);
      } else {
        const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
        const ext = format === 'png' ? 'png' : 'jpg';
        const blob = await canvasToBlob(canvas, mimeType, settings.jpgQuality);
        triggerBlobDownload(blob, `a4-photo-sheet-${settings.dpi}dpi-${timestamp}.${ext}`);
        flashStatus(`Downloaded ${ext.toUpperCase()} (${exportWidthPx}×${exportHeightPx} px)`);
      }
      canvas.width = 0;
      canvas.height = 0;
    } catch (err) {
      console.error('Export failed:', err);
      flashStatus('Export failed. Try 150 DPI or fewer photos.');
    } finally {
      setExportingFormat(null);
    }
  };

  const sortedPhotos = useMemo(
    () => [...photos].sort((a, b) => a.zIndex - b.zIndex),
    [photos]
  );

  return (
    <div
      className="w-full flex flex-col flex-1 lg:min-h-0"
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
          setIsFileDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsFileDragging(false);
      }}
      onDrop={handleDropZoneDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void addFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {photos.length === 0 ? (
        <div
          className={`flex-1 flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 sm:p-10 m-2 transition-colors ${
            isFileDragging ? 'border-accent bg-accent/10' : 'border-border bg-bg-secondary/40'
          }`}
        >
          <div className="text-center max-w-md space-y-3">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-accent/10 text-accent flex items-center justify-center">
              <ImageIcon className="w-7 h-7" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-text-primary">
                A4 Photo Sheet Maker
              </h2>
              <p className="text-xs sm:text-sm text-text-secondary mt-1">
                Select or drop any number of photos — all photos auto-arrange onto one A4 page
                with zero cutting. Move, resize, rotate, and zoom every photo freely.
              </p>
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn bp py-2.5 px-6 text-sm gap-2"
              data-testid="a4-upload-btn"
            >
              <Upload className="w-4 h-4" /> Select Photos
            </button>
            <div className="flex flex-wrap justify-center gap-1.5 text-[11px] text-text-muted pt-1">
              <span className="px-2 py-0.5 rounded bg-surface border border-border">Single A4 Sheet</span>
              <span className="px-2 py-0.5 rounded bg-surface border border-border">Zero Cropping</span>
              <span className="px-2 py-0.5 rounded bg-surface border border-border">Drag & Zoom</span>
              <span className="px-2 py-0.5 rounded bg-surface border border-border">300 DPI PDF/JPG/PNG</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-2 p-1 sm:p-1.5 items-start lg:items-stretch flex-1 lg:min-h-0 lg:h-full">
          {/* LEFT / MAIN: Interactive Single A4 Page Preview */}
          <div className="order-1 lg:order-1 preview-sticky-pane bg-surface border border-border rounded-lg p-1.5 sm:p-2 flex flex-col gap-1.5 lg:min-h-0 lg:h-full shadow-xs">
            {/* Compact Top Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="btn bp text-xs py-1.5 px-2.5 gap-1"
                  data-testid="a4-upload-btn"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Photos
                </button>
                <button
                  type="button"
                  onClick={() => handleAutoArrange(undefined, true)}
                  className="btn bs text-xs py-1.5 px-2.5 gap-1"
                  title="Automatically arrange all photos on this A4 sheet with zero cutting"
                >
                  <Sparkles className="w-3.5 h-3.5 text-accent" /> Auto Arrange
                </button>
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-md bg-bg-secondary border border-border text-[11px] font-semibold text-text-secondary">
                  <LayoutGrid className="w-3 h-3 text-accent" />
                  {photos.length} {photos.length === 1 ? 'Photo' : 'Photos'} · A4
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowPrintPreview(true)}
                  className="btn bs text-xs py-1.5 px-2.5 gap-1"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Print</span>
                </button>
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="btn bs text-xs py-1.5 px-2 text-red-600 dark:text-red-400"
                  title="Clear all photos"
                  aria-label="Clear all photos"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {statusMessage && (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{statusMessage}</span>
              </div>
            )}

            {/* Sheet Zoom Bar */}
            <div className="shrink-0">
              <PreviewZoomBar zoom={previewZoom} onZoomChange={setPreviewZoom} min={0.1} max={5} step={0.25} />
            </div>

            {/* Interactive A4 Canvas Viewport */}
            <div
              ref={sheetViewportRef}
              className={`relative w-full flex-1 min-h-[240px] rounded-xl border ${
                isFileDragging ? 'border-accent border-dashed bg-accent/10' : 'border-border bg-[#eef2f6] dark:bg-bg-secondary/60'
              } overflow-auto flex items-start lg:items-center justify-center p-2 sm:p-3`}
              style={{ touchAction: 'pan-x pan-y pinch-zoom', WebkitOverflowScrolling: 'touch' }}
              onPointerDown={() => setSelectedId(null)}
            >
              <div
                className="flex justify-center items-start"
                style={
                  previewZoom !== 1
                    ? { transform: `scale(${previewZoom})`, transformOrigin: 'top center' }
                    : undefined
                }
              >
                {/* Live Proportional Single A4 Page */}
                <div
                  ref={sheetRef}
                  onPointerDown={(e) => {
                    if (e.target === e.currentTarget) setSelectedId(null);
                  }}
                  style={{
                    width:
                      settings.orientation === 'landscape'
                        ? 'min(90vw, 720px)'
                        : undefined,
                    height:
                      settings.orientation === 'portrait'
                        ? 'min(58dvh, 680px)'
                        : 'auto',
                    maxWidth: '100%',
                    aspectRatio: `${pageWidthMm} / ${pageHeightMm}`,
                    backgroundColor: settings.backgroundColor,
                  }}
                  className={`relative shadow-xl border border-gray-300 dark:border-gray-600 select-none shrink-0 ${
                    isInteracting ? 'touch-none' : 'touch-pan-y'
                  } lg:h-[min(calc(100dvh-13.5rem),760px)]`}
                >
                  {/* Subtle Margin Guide Outline when interacting */}
                  {isInteracting && settings.marginMm > 0 && (
                    <div
                      className="absolute pointer-events-none border border-dashed border-accent/40 z-30"
                      style={{
                        left: `${(settings.marginMm / pageWidthMm) * 100}%`,
                        top: `${(settings.marginMm / pageHeightMm) * 100}%`,
                        right: `${(settings.marginMm / pageWidthMm) * 100}%`,
                        bottom: `${(settings.marginMm / pageHeightMm) * 100}%`,
                      }}
                    />
                  )}

                  {/* Active Snap Guide Lines */}
                  {guides.verticalCenter && (
                    <div className="absolute top-0 bottom-0 left-1/2 -translate-x-px w-[1.5px] bg-accent/80 pointer-events-none z-40" />
                  )}
                  {guides.horizontalCenter && (
                    <div className="absolute left-0 right-0 top-1/2 -translate-y-px h-[1.5px] bg-accent/80 pointer-events-none z-40" />
                  )}
                  {guides.marginLeft && (
                    <div
                      className="absolute top-0 bottom-0 w-[1.5px] bg-emerald-500/80 pointer-events-none z-40"
                      style={{ left: `${(settings.marginMm / pageWidthMm) * 100}%` }}
                    />
                  )}
                  {guides.marginRight && (
                    <div
                      className="absolute top-0 bottom-0 w-[1.5px] bg-emerald-500/80 pointer-events-none z-40"
                      style={{ right: `${(settings.marginMm / pageWidthMm) * 100}%` }}
                    />
                  )}
                  {guides.marginTop && (
                    <div
                      className="absolute left-0 right-0 h-[1.5px] bg-emerald-500/80 pointer-events-none z-40"
                      style={{ top: `${(settings.marginMm / pageHeightMm) * 100}%` }}
                    />
                  )}
                  {guides.marginBottom && (
                    <div
                      className="absolute left-0 right-0 h-[1.5px] bg-emerald-500/80 pointer-events-none z-40"
                      style={{ bottom: `${(settings.marginMm / pageHeightMm) * 100}%` }}
                    />
                  )}

                  {/* Freely Movable & Resizable Photo Items */}
                  {sortedPhotos.map((photo) => {
                    const isSelected = photo.id === selectedId;
                    const leftPct = (photo.xMm / pageWidthMm) * 100;
                    const topPct = (photo.yMm / pageHeightMm) * 100;
                    const wPct = (photo.wMm / pageWidthMm) * 100;
                    const hPct = (photo.hMm / pageHeightMm) * 100;

                    return (
                      <div
                        key={photo.id}
                        onPointerDown={(e) => startMove(e, photo)}
                        onPointerMove={handleInteractionMove}
                        onPointerUp={endInteraction}
                        onPointerCancel={endInteraction}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setEditingPhotoId(photo.id);
                        }}
                        style={{
                          left: `${leftPct}%`,
                          top: `${topPct}%`,
                          width: `${wPct}%`,
                          height: `${hPct}%`,
                          zIndex: isSelected ? 25 : photo.zIndex,
                          transform: photo.tiltDeg ? `rotate(${photo.tiltDeg}deg)` : undefined,
                        }}
                        className={`absolute group ${
                          isSelected ? 'touch-none cursor-grabbing' : 'touch-pan-y cursor-grab'
                        }`}
                      >
                        {/* Inner photo frame (border + clipping + cut marks) */}
                        <div
                          className="w-full h-full overflow-hidden bg-white box-border relative"
                          style={{
                            border: settings.borderEnabled
                              ? `${settings.borderWidthPx}px solid ${settings.borderColor}`
                              : undefined,
                            outline: settings.cutMarks
                              ? '1px dashed rgba(156,163,175,0.75)'
                              : undefined,
                            outlineOffset: settings.cutMarks ? '2px' : undefined,
                          }}
                        >
                          <PhotoImage photo={photo} />
                        </div>

                        {/* Selection Ring & Aspect-Locked Corner Resize Handles */}
                        {isSelected && (
                          <>
                            <div className="absolute -inset-[2px] border-2 border-accent pointer-events-none rounded-[2px] shadow-xs" />
                            {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
                              const posClass =
                                corner === 'nw'
                                  ? '-top-2.5 -left-2.5 cursor-nwse-resize'
                                  : corner === 'ne'
                                    ? '-top-2.5 -right-2.5 cursor-nesw-resize'
                                    : corner === 'sw'
                                      ? '-bottom-2.5 -left-2.5 cursor-nesw-resize'
                                      : '-bottom-2.5 -right-2.5 cursor-nwse-resize';
                              return (
                                <button
                                  key={corner}
                                  type="button"
                                  aria-label={`Resize photo ${corner}`}
                                  onPointerDown={(e) => startResize(e, photo, corner)}
                                  onPointerMove={handleInteractionMove}
                                  onPointerUp={endInteraction}
                                  onPointerCancel={endInteraction}
                                  className={`absolute w-5 h-5 sm:w-4 sm:h-4 rounded-full bg-white border-2 border-accent shadow-md touch-none z-50 ${posClass}`}
                                />
                              );
                            })}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Selected Photo Quick Bar directly below A4 sheet (ideal for mobile & desktop) */}
            {selectedPhoto ? (
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg border border-accent/30 bg-accent/5 text-[11px]">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Move className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span className="font-semibold text-text-primary truncate max-w-[120px] sm:max-w-[180px]">
                    {selectedPhoto.name}
                  </span>
                  <span className="hidden sm:inline font-mono text-text-muted">
                    {Math.round(selectedPhoto.wMm)}×{Math.round(selectedPhoto.hMm)} mm
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleScaleFrame(selectedPhoto.id, 0.9)}
                    className="p-1.5 rounded-md bg-surface border border-border hover:border-accent text-text-primary cursor-pointer"
                    title="Smaller on sheet"
                    aria-label="Make photo smaller"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleScaleFrame(selectedPhoto.id, 1.12)}
                    className="p-1.5 rounded-md bg-surface border border-border hover:border-accent text-text-primary cursor-pointer"
                    title="Larger on sheet"
                    aria-label="Make photo larger"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRotateStep(selectedPhoto.id, 90)}
                    className="p-1.5 rounded-md bg-surface border border-border hover:border-accent text-text-primary cursor-pointer"
                    title="Rotate 90°"
                    aria-label="Rotate photo 90 degrees"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingPhotoId(selectedPhoto.id)}
                    className="p-1.5 rounded-md bg-surface border border-border hover:border-accent text-text-primary cursor-pointer"
                    title="Crop / Inner Zoom"
                    aria-label="Crop or zoom inside photo"
                  >
                    <Crop className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDuplicatePhoto(selectedPhoto.id)}
                    className="p-1.5 rounded-md bg-surface border border-border hover:border-accent text-text-primary cursor-pointer"
                    title="Duplicate photo"
                    aria-label="Duplicate photo"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemovePhoto(selectedPhoto.id)}
                    className="p-1.5 rounded-md bg-surface border border-border hover:border-red-500 text-red-600 cursor-pointer"
                    title="Delete photo"
                    aria-label="Delete photo"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <p className="shrink-0 text-[11px] text-text-muted text-center">
                Tap any photo to select · Drag to move anywhere · Pull corners to resize without cutting
              </p>
            )}
          </div>

          {/* RIGHT: Compact Scrollable Controls Sidebar */}
          <aside className="order-2 lg:order-2 overflow-y-auto custom-scrollbar lg:max-h-[calc(100dvh-1.5rem)] lg:sticky lg:top-3 pb-6 space-y-2.5">
            {/* Selected Photo Fine Customization */}
            {selectedPhoto && (
              <div className="bg-surface border border-accent/35 rounded-xl p-3 space-y-3 shadow-xs">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-border">
                  <span className="text-xs font-bold text-text-primary truncate">
                    Selected Photo
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      updatePhoto(selectedPhoto.id, (p) =>
                        fitPhotoFrameToAspect(
                          { ...p, tiltDeg: 0, zoom: 1, offsetX: 0, offsetY: 0, fitMode: 'contain' },
                          pageWidthMm,
                          pageHeightMm
                        )
                      );
                    }}
                    className="text-[10.5px] font-semibold text-accent hover:underline flex items-center gap-0.5 cursor-pointer shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" /> Reset
                  </button>
                </div>

                {/* Size on Sheet */}
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="font-semibold text-text-secondary">Photo Size (Width)</span>
                    <span className="font-mono font-bold text-text-primary">
                      {Math.round(selectedPhoto.wMm)}×{Math.round(selectedPhoto.hMm)} mm
                    </span>
                  </div>
                  <input
                    type="range"
                    min={16}
                    max={pageWidthMm}
                    step={1}
                    value={Math.round(selectedPhoto.wMm)}
                    onChange={(e) => handleWidthSlider(selectedPhoto.id, Number(e.target.value))}
                    className="w-full accent-[var(--color-accent)]"
                  />
                </div>

                {/* Tilt Angle */}
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="font-semibold text-text-secondary">Tilt / Angle</span>
                    <button
                      type="button"
                      onClick={() => updatePhoto(selectedPhoto.id, (p) => ({ ...p, tiltDeg: 0 }))}
                      className="font-mono font-bold text-text-primary hover:text-accent cursor-pointer"
                      title="Click to reset angle to 0°"
                    >
                      {selectedPhoto.tiltDeg}°
                    </button>
                  </div>
                  <input
                    type="range"
                    min={-45}
                    max={45}
                    step={1}
                    value={selectedPhoto.tiltDeg}
                    onChange={(e) =>
                      updatePhoto(selectedPhoto.id, (p) => ({ ...p, tiltDeg: Number(e.target.value) }))
                    }
                    className="w-full accent-[var(--color-accent)]"
                  />
                </div>

                {/* Inner Photo Zoom & Pan */}
                <div className="space-y-2 pt-1 border-t border-border/70">
                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="font-semibold text-text-secondary">Inner Photo Zoom</span>
                      <span className="font-mono font-bold text-text-primary">
                        {Math.round(selectedPhoto.zoom * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={3}
                      step={0.05}
                      value={selectedPhoto.zoom}
                      onChange={(e) =>
                        updatePhoto(selectedPhoto.id, (p) => {
                          const z = Number(e.target.value);
                          return {
                            ...p,
                            zoom: z,
                            offsetX: z === 1 ? 0 : p.offsetX,
                            offsetY: z === 1 ? 0 : p.offsetY,
                          };
                        })
                      }
                      className="w-full accent-[var(--color-accent)]"
                    />
                  </div>
                  {selectedPhoto.zoom > 1 && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <div className="flex justify-between text-[10px] mb-0.5 text-text-muted">
                          <span>Pan X</span>
                          <span className="font-mono">{Math.round(selectedPhoto.offsetX * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={-1}
                          max={1}
                          step={0.05}
                          value={selectedPhoto.offsetX}
                          onChange={(e) =>
                            updatePhoto(selectedPhoto.id, (p) => ({ ...p, offsetX: Number(e.target.value) }))
                          }
                          className="w-full accent-[var(--color-accent)]"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[10px] mb-0.5 text-text-muted">
                          <span>Pan Y</span>
                          <span className="font-mono">{Math.round(selectedPhoto.offsetY * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={-1}
                          max={1}
                          step={0.05}
                          value={selectedPhoto.offsetY}
                          onChange={(e) =>
                            updatePhoto(selectedPhoto.id, (p) => ({ ...p, offsetY: Number(e.target.value) }))
                          }
                          className="w-full accent-[var(--color-accent)]"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Quick Rotate & Flip */}
                <div className="grid grid-cols-4 gap-1">
                  <button
                    type="button"
                    onClick={() => handleRotateStep(selectedPhoto.id, -90)}
                    className="py-1.5 rounded-lg bg-bg-secondary hover:bg-border text-[10px] font-semibold flex flex-col items-center gap-0.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> -90°
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRotateStep(selectedPhoto.id, 90)}
                    className="py-1.5 rounded-lg bg-bg-secondary hover:bg-border text-[10px] font-semibold flex flex-col items-center gap-0.5 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" /> +90°
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePhoto(selectedPhoto.id, (p) => ({ ...p, flipX: !p.flipX }))}
                    className={`py-1.5 rounded-lg text-[10px] font-semibold flex flex-col items-center gap-0.5 cursor-pointer ${
                      selectedPhoto.flipX ? 'bg-accent text-white' : 'bg-bg-secondary hover:bg-border'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" /> Flip H
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePhoto(selectedPhoto.id, (p) => ({ ...p, flipY: !p.flipY }))}
                    className={`py-1.5 rounded-lg text-[10px] font-semibold flex flex-col items-center gap-0.5 cursor-pointer ${
                      selectedPhoto.flipY ? 'bg-accent text-white' : 'bg-bg-secondary hover:bg-border'
                    }`}
                  >
                    <FlipVertical2 className="w-3.5 h-3.5" /> Flip V
                  </button>
                </div>

                {/* Align & Layer Order */}
                <div className="grid grid-cols-4 gap-1">
                  <button
                    type="button"
                    onClick={() => handleAlignPhoto(selectedPhoto.id, 'centerX')}
                    className="py-1.5 rounded-lg bg-bg-secondary hover:bg-border text-[10px] font-semibold flex flex-col items-center gap-0.5 cursor-pointer"
                    title="Center horizontally"
                  >
                    <AlignCenterHorizontal className="w-3.5 h-3.5" /> Center X
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAlignPhoto(selectedPhoto.id, 'centerY')}
                    className="py-1.5 rounded-lg bg-bg-secondary hover:bg-border text-[10px] font-semibold flex flex-col items-center gap-0.5 cursor-pointer"
                    title="Center vertically"
                  >
                    <AlignCenterVertical className="w-3.5 h-3.5" /> Center Y
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBringToFront(selectedPhoto.id)}
                    className="py-1.5 rounded-lg bg-bg-secondary hover:bg-border text-[10px] font-semibold flex flex-col items-center gap-0.5 cursor-pointer"
                    title="Bring to front"
                  >
                    <ArrowUpToLine className="w-3.5 h-3.5" /> Front
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSendToBack(selectedPhoto.id)}
                    className="py-1.5 rounded-lg bg-bg-secondary hover:bg-border text-[10px] font-semibold flex flex-col items-center gap-0.5 cursor-pointer"
                    title="Send to back"
                  >
                    <ArrowDownToLine className="w-3.5 h-3.5" /> Back
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setEditingPhotoId(selectedPhoto.id)}
                  className="w-full py-1.5 rounded-lg border border-border bg-bg-secondary hover:border-accent text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" /> Optional Crop & Fine Edit
                </button>
              </div>
            )}

            {/* Sheet Layout & Style */}
            <div className="bg-surface border border-border rounded-xl p-3 space-y-3 shadow-xs">
              <div className="flex items-center gap-1.5 pb-1.5 border-b border-border">
                <SlidersHorizontal className="w-3.5 h-3.5 text-accent" />
                <h3 className="font-bold text-xs text-text-primary">A4 Sheet Settings</h3>
              </div>

              {/* Orientation */}
              <div className="grid grid-cols-2 gap-1.5">
                {(['portrait', 'landscape'] as const).map((orient) => (
                  <button
                    key={orient}
                    type="button"
                    onClick={() => handleOrientationChange(orient)}
                    className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold flex flex-col items-center cursor-pointer ${
                      settings.orientation === orient
                        ? 'bg-accent text-white border-accent'
                        : 'bg-bg-secondary text-text-secondary border-border hover:border-accent/50'
                    }`}
                  >
                    <span className="capitalize">{orient}</span>
                    <span
                      className={`text-[9.5px] font-mono ${
                        settings.orientation === orient ? 'text-white/85' : 'text-text-muted'
                      }`}
                    >
                      {orient === 'portrait' ? '210×297 mm' : '297×210 mm'}
                    </span>
                  </button>
                ))}
              </div>

              {/* Auto Arrange Mode */}
              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-text-secondary">Auto Arrange Style</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleArrangeModeChange('smart-auto')}
                    className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                      settings.arrangeMode === 'smart-auto'
                        ? 'bg-[#111827] text-white border-[#111827]'
                        : 'bg-bg-secondary text-text-primary border-border hover:border-accent/50'
                    }`}
                  >
                    Smart Fill
                  </button>
                  <button
                    type="button"
                    onClick={() => handleArrangeModeChange('grid-fit')}
                    className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                      settings.arrangeMode === 'grid-fit'
                        ? 'bg-[#111827] text-white border-[#111827]'
                        : 'bg-bg-secondary text-text-primary border-border hover:border-accent/50'
                    }`}
                  >
                    Uniform Grid
                  </button>
                </div>
              </div>

              {/* Margins & Gap */}
              <div className="space-y-2">
                <div>
                  <div className="flex justify-between text-[11px] mb-0.5">
                    <span className="font-medium text-text-secondary">Page Margin</span>
                    <span className="font-mono font-bold text-text-primary">{settings.marginMm} mm</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={25}
                    step={1}
                    value={settings.marginMm}
                    onChange={(e) => handleMarginOrSpacingChange({ marginMm: Number(e.target.value) })}
                    className="w-full accent-[var(--color-accent)]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-0.5">
                    <span className="font-medium text-text-secondary">Photo Gap</span>
                    <span className="font-mono font-bold text-text-primary">{settings.spacingMm} mm</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={18}
                    step={0.5}
                    value={settings.spacingMm}
                    onChange={(e) => handleMarginOrSpacingChange({ spacingMm: Number(e.target.value) })}
                    className="w-full accent-[var(--color-accent)]"
                  />
                </div>
              </div>

              {/* Border, Cut Marks, Snap, Background */}
              <div className="space-y-2 pt-1.5 border-t border-border">
                <div className="flex items-center justify-between">
                  <label htmlFor="toggle-a4-border" className="text-[11px] font-semibold text-text-secondary">
                    Photo Border
                  </label>
                  <input
                    id="toggle-a4-border"
                    type="checkbox"
                    checked={settings.borderEnabled}
                    onChange={(e) => setSettings((s) => ({ ...s, borderEnabled: e.target.checked }))}
                    className="w-4 h-4 accent-[var(--color-accent)]"
                  />
                </div>
                {settings.borderEnabled && (
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={1}
                      max={6}
                      step={1}
                      value={settings.borderWidthPx}
                      onChange={(e) => setSettings((s) => ({ ...s, borderWidthPx: Number(e.target.value) }))}
                      className="flex-1 accent-[var(--color-accent)]"
                    />
                    <span className="text-[10.5px] font-mono w-7 text-right">{settings.borderWidthPx}px</span>
                    <input
                      type="color"
                      value={settings.borderColor}
                      onChange={(e) => setSettings((s) => ({ ...s, borderColor: e.target.value }))}
                      className="w-7 h-6 rounded border border-border cursor-pointer bg-transparent"
                      aria-label="Border color"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <label htmlFor="toggle-a4-cut" className="text-[11px] font-semibold text-text-secondary">
                    Cut Marks
                  </label>
                  <input
                    id="toggle-a4-cut"
                    type="checkbox"
                    checked={settings.cutMarks}
                    onChange={(e) => setSettings((s) => ({ ...s, cutMarks: e.target.checked }))}
                    className="w-4 h-4 accent-[var(--color-accent)]"
                  />
                </div>

                <div className="flex items-center justify-between">
                  <label htmlFor="toggle-a4-snap" className="text-[11px] font-semibold text-text-secondary">
                    Snap Guides
                  </label>
                  <input
                    id="toggle-a4-snap"
                    type="checkbox"
                    checked={settings.snapToGuides}
                    onChange={(e) => setSettings((s) => ({ ...s, snapToGuides: e.target.checked }))}
                    className="w-4 h-4 accent-[var(--color-accent)]"
                  />
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-text-secondary">Background</span>
                  <div className="flex items-center gap-1">
                    {['#ffffff', '#f3f4f6', '#e0f2fe'].map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setSettings((s) => ({ ...s, backgroundColor: hex }))}
                        className={`w-5 h-5 rounded-full border cursor-pointer ${
                          settings.backgroundColor === hex ? 'ring-2 ring-accent border-accent' : 'border-gray-300'
                        }`}
                        style={{ backgroundColor: hex }}
                        aria-label={`Set sheet background ${hex}`}
                      />
                    ))}
                    <input
                      type="color"
                      value={settings.backgroundColor}
                      onChange={(e) => setSettings((s) => ({ ...s, backgroundColor: e.target.value }))}
                      className="w-6 h-5 rounded border border-border cursor-pointer bg-transparent"
                      aria-label="Custom sheet background"
                    />
                  </div>
                </div>
              </div>

              {/* Print Quality */}
              <div className="grid grid-cols-2 gap-1.5 pt-1.5 border-t border-border">
                {([300, 150] as const).map((dpi) => (
                  <button
                    key={dpi}
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, dpi }))}
                    className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      settings.dpi === dpi
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-bg-secondary text-text-secondary border-border hover:border-emerald-500/50'
                    }`}
                  >
                    {dpi} DPI {dpi === 300 ? '(HD)' : '(Fast)'}
                  </button>
                ))}
              </div>
            </div>

            {/* Compact Photos Tray */}
            <div className="bg-surface border border-border rounded-xl p-2.5 space-y-2 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-text-primary">
                  Photos ({photos.length})
                </span>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-[11px] font-semibold text-accent hover:underline flex items-center gap-0.5 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Add
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1.5 max-h-40 overflow-y-auto pr-0.5">
                {photos.map((photo) => {
                  const isSel = photo.id === selectedId;
                  return (
                    <button
                      key={photo.id}
                      type="button"
                      onClick={() => setSelectedId(photo.id)}
                      className={`relative aspect-square rounded-md overflow-hidden border bg-white cursor-pointer ${
                        isSel ? 'ring-2 ring-accent border-accent' : 'border-border hover:border-accent/50'
                      }`}
                      title={photo.name}
                    >
                      <PhotoImage photo={photo} />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Export / Download Card */}
            <div className="bg-surface border border-border rounded-xl p-3 space-y-2 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-text-primary">Download A4 Sheet</span>
                <span className="text-[10.5px] font-mono text-emerald-600 dark:text-emerald-400">
                  {exportWidthPx}×{exportHeightPx}
                </span>
              </div>

              <button
                type="button"
                disabled={exportingFormat !== null}
                onClick={() => void handleExport('pdf')}
                className="w-full btn bp py-2 text-xs gap-1.5"
                data-testid="a4-download-pdf"
              >
                {exportingFormat === 'pdf' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileText className="w-3.5 h-3.5" />
                )}
                Download PDF (A4)
              </button>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExport('jpg')}
                  className="btn bs py-1.5 text-xs gap-1"
                  data-testid="a4-download-jpg"
                >
                  {exportingFormat === 'jpg' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  JPG
                </button>
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExport('png')}
                  className="btn bs py-1.5 text-xs gap-1"
                  data-testid="a4-download-png"
                >
                  {exportingFormat === 'png' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  PNG
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowPrintPreview(true)}
                className="w-full py-2 rounded-lg bg-[#111827] hover:bg-black text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Print Preview
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Optional Crop / Rotate / Inner Zoom Modal */}
      {editingPhoto && (
        <ImageEditModal
          photo={editingPhoto}
          onSave={(updated) => {
            updatePhoto(updated.id, () =>
              fitPhotoFrameToAspect(updated, pageWidthMm, pageHeightMm)
            );
            setEditingPhotoId(null);
            flashStatus('Photo edits applied');
          }}
          onClose={() => setEditingPhotoId(null)}
        />
      )}

      {/* Single A4 Print Preview Modal */}
      {showPrintPreview && (
        <PrintPreviewModal
          photos={photos}
          settings={settings}
          onDownloadPdf={() => void handleExport('pdf')}
          onClose={() => setShowPrintPreview(false)}
        />
      )}
    </div>
  );
}
