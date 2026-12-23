import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Download,
  RefreshCw,
  Trash2,
  ZoomIn,
  ZoomOut,
  ImagePlus,
  Target,
  Sliders,
  CheckCircle2,
  Sparkles,
  Upload,
} from 'lucide-react';
import JSZip from 'jszip';
import ToolLayout from '../components/tool-system/ToolLayout';
import RelatedTools from '../components/tool-system/RelatedTools';

type CompressionMode = 'quality' | 'target-kb';

interface ImageSettings {
  mode: CompressionMode;
  quality: number;
  targetKB: number;
  format: string;
}

interface ImageItem {
  id: string;
  file: File;
  originalUrl: string;
  originalWidth: number;
  originalHeight: number;
  hasAlpha: boolean;

  settings: ImageSettings;

  finalBlob: Blob | null;
  finalUrl: string | null;
  outputWidth: number;
  outputHeight: number;
  achievedQuality: number | null;
  effectiveFormat: string;
  targetStatus: 'idle' | 'hit' | 'already-under' | 'closest';
  isProcessing: boolean;
}

const TARGET_KB_PRESETS = [20, 50, 100, 200, 500];

const suggestTargetKB = (fileSizeBytes: number): number => {
  const origKB = fileSizeBytes / 1024;
  if (origKB <= 25) return Math.max(10, Math.round(origKB * 0.8));
  if (origKB <= 80) return 30;
  if (origKB <= 180) return 50;
  if (origKB <= 500) return 100;
  return 200;
};

const defaultSettings = (file: File): ImageSettings => ({
  mode: 'quality',
  quality: 0.82,
  targetKB: suggestTargetKB(file.size),
  format: file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg',
});

const formatKB = (bytes: number): string => {
  const kb = bytes / 1024;
  if (kb < 10) return `${kb.toFixed(2)} KB`;
  if (kb < 100) return `${kb.toFixed(1)} KB`;
  return `${Math.round(kb * 10) / 10} KB`;
};

const formatBytes = (bytes: number, decimals = 2): string => {
  if (!+bytes) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
};

const formatLabel = (mime: string): string => {
  if (mime === 'image/png') return 'PNG';
  if (mime === 'image/webp') return 'WEBP';
  return 'JPG';
};

const detectImageTransparency = (img: HTMLImageElement, fileType: string, fileName: string): boolean => {
  const mightHaveAlpha =
    fileType === 'image/png' ||
    fileType === 'image/webp' ||
    fileType === 'image/gif' ||
    fileType === 'image/svg+xml' ||
    /\.(png|webp|gif|svg)$/i.test(fileName);
  if (!mightHaveAlpha || img.width === 0 || img.height === 0) return false;

  const probeW = Math.min(160, img.width);
  const probeH = Math.min(160, img.height);
  const probeCanvas = document.createElement('canvas');
  probeCanvas.width = probeW;
  probeCanvas.height = probeH;
  const ctx = probeCanvas.getContext('2d');
  if (!ctx) return false;

  ctx.drawImage(img, 0, 0, probeW, probeH);
  const data = ctx.getImageData(0, 0, probeW, probeH).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 250) return true;
  }
  return false;
};

const renderScaledCanvas = (
  img: HTMLImageElement,
  scale: number,
  fillWhiteBg: boolean
): HTMLCanvasElement => {
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));

  // Multi-step progressive downscale preserves edge crispness and fine detail
  let source: CanvasImageSource = img;
  let curW = img.width;
  let curH = img.height;

  while (curW * 0.5 > targetW && curH * 0.5 > targetH) {
    const stepW = Math.max(targetW, Math.round(curW * 0.5));
    const stepH = Math.max(targetH, Math.round(curH * 0.5));
    const stepCanvas = document.createElement('canvas');
    stepCanvas.width = stepW;
    stepCanvas.height = stepH;
    const stepCtx = stepCanvas.getContext('2d');
    if (stepCtx) {
      stepCtx.imageSmoothingEnabled = true;
      stepCtx.imageSmoothingQuality = 'high';
      stepCtx.drawImage(source, 0, 0, stepW, stepH);
    }
    source = stepCanvas;
    curW = stepW;
    curH = stepH;
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = targetW;
  outCanvas.height = targetH;
  const outCtx = outCanvas.getContext('2d');
  if (outCtx) {
    if (fillWhiteBg) {
      outCtx.fillStyle = '#ffffff';
      outCtx.fillRect(0, 0, targetW, targetH);
    }
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(source, 0, 0, targetW, targetH);
  }
  return outCanvas;
};

const canvasToBlob = (
  canvas: HTMLCanvasElement,
  format: string,
  quality: number
): Promise<Blob | null> =>
  new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), format, quality);
  });

interface CompressionResult {
  blob: Blob | null;
  outputWidth: number;
  outputHeight: number;
  achievedQuality: number | null;
  effectiveFormat: string;
  targetStatus: 'idle' | 'hit' | 'already-under' | 'closest';
}

const compressImageElement = async (
  img: HTMLImageElement,
  settings: ImageSettings,
  originalSizeBytes: number,
  hasAlpha: boolean,
  isCancelled?: () => boolean
): Promise<CompressionResult> => {
  if (img.width === 0 || img.height === 0) {
    return {
      blob: null,
      outputWidth: 0,
      outputHeight: 0,
      achievedQuality: null,
      effectiveFormat: settings.format,
      targetStatus: 'idle',
    };
  }

  if (settings.mode === 'quality') {
    const fillWhite = settings.format === 'image/jpeg' && hasAlpha;
    const canvas = renderScaledCanvas(img, 1, fillWhite);
    const blob = await canvasToBlob(canvas, settings.format, settings.quality);
    return {
      blob,
      outputWidth: img.width,
      outputHeight: img.height,
      achievedQuality: settings.format === 'image/png' ? 1 : settings.quality,
      effectiveFormat: settings.format,
      targetStatus: 'idle',
    };
  }

  // Target KB mode: maintain maximum visual quality first (full-res binary search, then crisp multi-step downscale only if needed)
  const targetBytes = Math.max(2048, Math.round((settings.targetKB || 50) * 1024));
  let encodeFormat = settings.format;

  // If user kept PNG, test lossless PNG first; if it exceeds targetKB, switch encode format to WebP (if alpha) or JPEG
  if (encodeFormat === 'image/png') {
    const pngCanvas = renderScaledCanvas(img, 1, false);
    const pngBlob = await canvasToBlob(pngCanvas, 'image/png', 1);
    if (isCancelled?.()) {
      return {
        blob: null,
        outputWidth: img.width,
        outputHeight: img.height,
        achievedQuality: null,
        effectiveFormat: encodeFormat,
        targetStatus: 'idle',
      };
    }
    if (pngBlob && pngBlob.size <= targetBytes) {
      return {
        blob: pngBlob,
        outputWidth: img.width,
        outputHeight: img.height,
        achievedQuality: 1,
        effectiveFormat: 'image/png',
        targetStatus: originalSizeBytes <= targetBytes ? 'already-under' : 'hit',
      };
    }
    encodeFormat = hasAlpha ? 'image/webp' : 'image/jpeg';
  }

  const fillWhite = encodeFormat === 'image/jpeg' && hasAlpha;
  const fullCanvas = renderScaledCanvas(img, 1, fillWhite);

  // Stage A: Test highest quality at full 100% resolution
  const highBlob = await canvasToBlob(fullCanvas, encodeFormat, 0.96);
  if (isCancelled?.()) {
    return {
      blob: null,
      outputWidth: img.width,
      outputHeight: img.height,
      achievedQuality: null,
      effectiveFormat: encodeFormat,
      targetStatus: 'idle',
    };
  }

  if (highBlob && highBlob.size <= targetBytes) {
    const maxBlob = await canvasToBlob(fullCanvas, encodeFormat, 0.99);
    if (maxBlob && maxBlob.size <= targetBytes) {
      return {
        blob: maxBlob,
        outputWidth: img.width,
        outputHeight: img.height,
        achievedQuality: 0.99,
        effectiveFormat: encodeFormat,
        targetStatus: originalSizeBytes <= targetBytes ? 'already-under' : 'hit',
      };
    }
    return {
      blob: highBlob,
      outputWidth: img.width,
      outputHeight: img.height,
      achievedQuality: 0.96,
      effectiveFormat: encodeFormat,
      targetStatus: originalSizeBytes <= targetBytes ? 'already-under' : 'hit',
    };
  }

  // Binary search quality inside high-fidelity zone [0.52, 0.96] at full resolution
  let bestFullBlob: Blob | null = null;
  let bestFullQ = 0.52;
  let low = 0.52;
  let high = 0.96;

  for (let i = 0; i < 8; i++) {
    if (isCancelled?.()) {
      return {
        blob: null,
        outputWidth: img.width,
        outputHeight: img.height,
        achievedQuality: null,
        effectiveFormat: encodeFormat,
        targetStatus: 'idle',
      };
    }
    const mid = (low + high) / 2;
    const probe = await canvasToBlob(fullCanvas, encodeFormat, mid);
    if (!probe) break;
    if (probe.size <= targetBytes) {
      bestFullBlob = probe;
      bestFullQ = mid;
      low = mid;
    } else {
      high = mid;
    }
  }

  if (bestFullBlob) {
    return {
      blob: bestFullBlob,
      outputWidth: img.width,
      outputHeight: img.height,
      achievedQuality: bestFullQ,
      effectiveFormat: encodeFormat,
      targetStatus: 'hit',
    };
  }

  // Stage B: Full-res quality floor (0.52) is still above target.
  // Downscale smoothly while preserving quality >= 0.58 instead of causing blocky low-quality artifacts.
  const floorBlob = await canvasToBlob(fullCanvas, encodeFormat, 0.52);
  const refSize = floorBlob ? floorBlob.size : targetBytes * 2;
  let scale = Math.min(0.92, Math.max(0.18, Math.sqrt(targetBytes / refSize) * 0.92));

  let closestBlob: Blob | null = floorBlob;
  let closestW = img.width;
  let closestH = img.height;
  let closestQ = 0.52;

  for (let attempt = 0; attempt < 5; attempt++) {
    if (isCancelled?.()) {
      return {
        blob: null,
        outputWidth: img.width,
        outputHeight: img.height,
        achievedQuality: null,
        effectiveFormat: encodeFormat,
        targetStatus: 'idle',
      };
    }

    const scaledCanvas = renderScaledCanvas(img, scale, fillWhite);
    const probeMid = await canvasToBlob(scaledCanvas, encodeFormat, 0.74);

    if (probeMid && probeMid.size <= targetBytes) {
      let bestScaledBlob: Blob = probeMid;
      let bestScaledQ = 0.74;
      let qLow = 0.74;
      let qHigh = 0.95;

      for (let j = 0; j < 6; j++) {
        if (isCancelled?.()) break;
        const qMid = (qLow + qHigh) / 2;
        const b = await canvasToBlob(scaledCanvas, encodeFormat, qMid);
        if (!b) break;
        if (b.size <= targetBytes) {
          bestScaledBlob = b;
          bestScaledQ = qMid;
          qLow = qMid;
        } else {
          qHigh = qMid;
        }
      }

      return {
        blob: bestScaledBlob,
        outputWidth: scaledCanvas.width,
        outputHeight: scaledCanvas.height,
        achievedQuality: bestScaledQ,
        effectiveFormat: encodeFormat,
        targetStatus: 'hit',
      };
    }

    const probeMin = await canvasToBlob(scaledCanvas, encodeFormat, 0.56);
    if (probeMin && probeMin.size <= targetBytes) {
      let bestScaledBlob: Blob = probeMin;
      let bestScaledQ = 0.56;
      let qLow = 0.56;
      let qHigh = 0.74;

      for (let j = 0; j < 6; j++) {
        if (isCancelled?.()) break;
        const qMid = (qLow + qHigh) / 2;
        const b = await canvasToBlob(scaledCanvas, encodeFormat, qMid);
        if (!b) break;
        if (b.size <= targetBytes) {
          bestScaledBlob = b;
          bestScaledQ = qMid;
          qLow = qMid;
        } else {
          qHigh = qMid;
        }
      }

      return {
        blob: bestScaledBlob,
        outputWidth: scaledCanvas.width,
        outputHeight: scaledCanvas.height,
        achievedQuality: bestScaledQ,
        effectiveFormat: encodeFormat,
        targetStatus: 'hit',
      };
    }

    if (probeMin && (!closestBlob || probeMin.size < closestBlob.size)) {
      closestBlob = probeMin;
      closestW = scaledCanvas.width;
      closestH = scaledCanvas.height;
      closestQ = 0.56;
    }

    const currentSize = probeMin ? probeMin.size : refSize;
    scale = Math.max(0.08, scale * Math.sqrt(targetBytes / currentSize) * 0.9);
  }

  // Last-resort quality pass on smallest scale if target is extremely small (e.g. 5 KB)
  const finalCanvas = renderScaledCanvas(img, scale, fillWhite);
  for (const q of [0.45, 0.35, 0.25]) {
    const b = await canvasToBlob(finalCanvas, encodeFormat, q);
    if (b && (!closestBlob || b.size < closestBlob.size)) {
      closestBlob = b;
      closestW = finalCanvas.width;
      closestH = finalCanvas.height;
      closestQ = q;
    }
    if (b && b.size <= targetBytes) {
      return {
        blob: b,
        outputWidth: finalCanvas.width,
        outputHeight: finalCanvas.height,
        achievedQuality: q,
        effectiveFormat: encodeFormat,
        targetStatus: 'hit',
      };
    }
  }

  return {
    blob: closestBlob,
    outputWidth: closestW,
    outputHeight: closestH,
    achievedQuality: closestQ,
    effectiveFormat: encodeFormat,
    targetStatus: 'closest',
  };
};

interface WorkspaceProps {
  file: File | File[] | null;
  onReset: () => void;
  imagesRef: React.MutableRefObject<ImageItem[]>;
}

function ImageCompressorWorkspace({ file, onReset, imagesRef }: WorkspaceProps) {
  const [images, setImages] = useState<ImageItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isProcessingBatch, setIsProcessingBatch] = useState(false);

  const getInitialZoom = () => (typeof window !== 'undefined' && window.innerWidth < 1024 ? 1 : 0.75);
  const zoomStateRef = useRef({ zoom: getInitialZoom(), panX: 0, panY: 0 });
  const [zoomParams, setZoomParams] = useState(zoomStateRef.current);

  const previewContainerRef = useRef<HTMLDivElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const addMoreInputRef = useRef<HTMLInputElement>(null);
  const isDragging = useRef(false);
  const dragStart = useRef({ x: 0, y: 0 });
  const latestImagesRef = useRef<ImageItem[]>([]);

  useEffect(() => {
    latestImagesRef.current = images;
    imagesRef.current = images;
  }, [images, imagesRef]);

  // Clean up all object URLs when workspace unmounts (Back / Reset / Edit Another)
  useEffect(() => {
    return () => {
      latestImagesRef.current.forEach((img) => {
        URL.revokeObjectURL(img.originalUrl);
        if (img.finalUrl) URL.revokeObjectURL(img.finalUrl);
      });
      imagesRef.current = [];
    };
  }, [imagesRef]);

  const resetZoom = useCallback(() => {
    const next = { zoom: getInitialZoom(), panX: 0, panY: 0 };
    zoomStateRef.current = next;
    setZoomParams(next);
  }, []);

  const buildImageItems = useCallback(async (input: File | File[], createdUrls: string[]): Promise<ImageItem[]> => {
    const selectedFiles = Array.isArray(input) ? input : [input];
    const items: ImageItem[] = [];

    for (const f of selectedFiles) {
      const isImage = f.type.startsWith('image/') || /\.(jpg|jpeg|jfif|png|webp|gif|bmp|svg|avif)$/i.test(f.name);
      if (!isImage) continue;

      const originalUrl = URL.createObjectURL(f);
      createdUrls.push(originalUrl);

      const meta = await new Promise<{ width: number; height: number; hasAlpha: boolean }>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const hasAlpha = detectImageTransparency(img, f.type, f.name);
          resolve({ width: img.width, height: img.height, hasAlpha });
        };
        img.onerror = () => resolve({ width: 0, height: 0, hasAlpha: false });
        img.src = originalUrl;
      });

      const settings = defaultSettings(f);
      items.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        file: f,
        originalUrl,
        originalWidth: meta.width,
        originalHeight: meta.height,
        hasAlpha: meta.hasAlpha,
        settings,
        finalBlob: null,
        finalUrl: null,
        outputWidth: meta.width,
        outputHeight: meta.height,
        achievedQuality: null,
        effectiveFormat: settings.format,
        targetStatus: 'idle',
        isProcessing: false,
      });
    }

    return items;
  }, []);

  // Always reset previous photos and load the newly selected photo(s) when `file` prop changes
  useEffect(() => {
    if (!file) {
      setImages((prev) => {
        prev.forEach((img) => {
          URL.revokeObjectURL(img.originalUrl);
          if (img.finalUrl) URL.revokeObjectURL(img.finalUrl);
        });
        return [];
      });
      setCurrentIndex(0);
      return;
    }

    let cancelled = false;
    const createdUrls: string[] = [];

    const loadSelected = async () => {
      const newItems = await buildImageItems(file, createdUrls);
      if (cancelled) {
        createdUrls.forEach((u) => URL.revokeObjectURL(u));
        return;
      }

      setImages((prev) => {
        prev.forEach((img) => {
          URL.revokeObjectURL(img.originalUrl);
          if (img.finalUrl) URL.revokeObjectURL(img.finalUrl);
        });
        return newItems;
      });
      setCurrentIndex(0);
      resetZoom();
    };

    void loadSelected();

    return () => {
      cancelled = true;
    };
  }, [file, buildImageItems, resetZoom]);

  const handleReplaceFiles = async (selected: File[]) => {
    if (selected.length === 0) return;
    const createdUrls: string[] = [];
    const newItems = await buildImageItems(selected, createdUrls);
    if (newItems.length === 0) {
      createdUrls.forEach((u) => URL.revokeObjectURL(u));
      return;
    }
    setImages((prev) => {
      prev.forEach((img) => {
        URL.revokeObjectURL(img.originalUrl);
        if (img.finalUrl) URL.revokeObjectURL(img.finalUrl);
      });
      return newItems;
    });
    setCurrentIndex(0);
    resetZoom();
  };

  const handleAppendFiles = async (selected: File[]) => {
    if (selected.length === 0) return;
    const createdUrls: string[] = [];
    const newItems = await buildImageItems(selected, createdUrls);
    if (newItems.length === 0) {
      createdUrls.forEach((u) => URL.revokeObjectURL(u));
      return;
    }
    setImages((prev) => {
      const nextIndex = prev.length;
      setCurrentIndex(nextIndex);
      return [...prev, ...newItems];
    });
    resetZoom();
  };

  const adjustZoom = useCallback((delta: number, isDelta = false, cursorX?: number, cursorY?: number) => {
    const { zoom: prevZoom, panX: prevPanX, panY: prevPanY } = zoomStateRef.current;

    let newZoom = isDelta ? prevZoom + delta : delta;
    newZoom = Math.max(0.1, Math.min(5, newZoom));

    if (newZoom === prevZoom) return;

    let newPanX = prevPanX;
    let newPanY = prevPanY;

    if (cursorX !== undefined && cursorY !== undefined) {
      const container = previewContainerRef.current;
      if (container) {
        const rect = container.getBoundingClientRect();
        const rx = cursorX - rect.left - rect.width / 2;
        const ry = cursorY - rect.top - rect.height / 2;
        const ratio = newZoom / prevZoom;
        newPanX = rx - (rx - prevPanX) * ratio;
        newPanY = ry - (ry - prevPanY) * ratio;
      }
    } else {
      const ratio = newZoom / prevZoom;
      newPanX = prevPanX * ratio;
      newPanY = prevPanY * ratio;
    }

    zoomStateRef.current = { zoom: newZoom, panX: newPanX, panY: newPanY };
    setZoomParams(zoomStateRef.current);
  }, []);

  const handleZoomIn = useCallback(() => adjustZoom(0.25, true), [adjustZoom]);
  const handleZoomOut = useCallback(() => adjustZoom(-0.25, true), [adjustZoom]);

  useEffect(() => {
    const container = previewContainerRef.current;
    if (!container) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.25 : -0.25;
      adjustZoom(delta, true, e.clientX, e.clientY);
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      container.removeEventListener('wheel', handleWheel);
    };
  }, [adjustZoom]);

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    isDragging.current = true;
    dragStart.current = { x: e.clientX - zoomStateRef.current.panX, y: e.clientY - zoomStateRef.current.panY };
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDragging.current) return;
    zoomStateRef.current = {
      ...zoomStateRef.current,
      panX: e.clientX - dragStart.current.x,
      panY: e.clientY - dragStart.current.y,
    };
    setZoomParams(zoomStateRef.current);
  }, []);

  const handlePointerUp = useCallback((e: React.PointerEvent) => {
    isDragging.current = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
  }, []);

  const removeImage = (index: number) => {
    setImages((prev) => {
      const target = prev[index];
      if (target) {
        URL.revokeObjectURL(target.originalUrl);
        if (target.finalUrl) URL.revokeObjectURL(target.finalUrl);
      }
      const nextImages = prev.filter((_, i) => i !== index);
      if (nextImages.length === 0) {
        onReset();
      } else if (currentIndex >= nextImages.length) {
        setCurrentIndex(nextImages.length - 1);
      }
      return nextImages;
    });
  };

  const currentImage = images[currentIndex];

  const updateSettings = (updates: Partial<ImageSettings>) => {
    if (!currentImage) return;
    setImages((prev) =>
      prev.map((img, i) =>
        i === currentIndex ? { ...img, settings: { ...img.settings, ...updates } } : img
      )
    );
  };

  const applyToAll = () => {
    if (!currentImage) return;
    setImages((prev) =>
      prev.map((img, i) => {
        if (i === currentIndex) return img;
        if (img.finalUrl) URL.revokeObjectURL(img.finalUrl);
        return {
          ...img,
          settings: { ...currentImage.settings },
          finalBlob: null,
          finalUrl: null,
        };
      })
    );
  };

  // Process active image when its settings or image ID change
  useEffect(() => {
    if (!currentImage) return;

    let isCancelled = false;
    const activeId = currentImage.id;
    const activeUrl = currentImage.originalUrl;
    const activeSize = currentImage.file.size;
    const activeAlpha = currentImage.hasAlpha;
    const activeSettings = currentImage.settings;

    const processImage = async () => {
      setImages((prev) => prev.map((img) => (img.id === activeId ? { ...img, isProcessing: true } : img)));

      const img = new Image();
      img.src = activeUrl;

      await new Promise((resolve) => {
        img.onload = resolve;
        img.onerror = resolve;
      });

      if (isCancelled) return;

      const result = await compressImageElement(
        img,
        activeSettings,
        activeSize,
        activeAlpha,
        () => isCancelled
      );

      if (isCancelled) return;

      setImages((prev) =>
        prev.map((image) => {
          if (image.id !== activeId) return image;
          if (image.finalUrl) URL.revokeObjectURL(image.finalUrl);
          return {
            ...image,
            finalBlob: result.blob,
            finalUrl: result.blob ? URL.createObjectURL(result.blob) : null,
            outputWidth: result.outputWidth || image.originalWidth,
            outputHeight: result.outputHeight || image.originalHeight,
            achievedQuality: result.achievedQuality,
            effectiveFormat: result.effectiveFormat,
            targetStatus: result.targetStatus,
            isProcessing: false,
          };
        })
      );
    };

    const timeoutId = setTimeout(() => {
      void processImage();
    }, 220);

    return () => {
      isCancelled = true;
      clearTimeout(timeoutId);
    };
  }, [
    currentImage?.id,
    currentImage?.originalUrl,
    currentImage?.settings,
    currentImage?.file.size,
    currentImage?.hasAlpha,
  ]);

  const downloadAll = async () => {
    const currentList = latestImagesRef.current;
    if (currentList.length === 0) return;
    setIsProcessingBatch(true);

    const processedImages = await Promise.all(
      currentList.map(async (imgItem) => {
        if (imgItem.finalBlob && !imgItem.isProcessing) return imgItem;

        return new Promise<ImageItem>((resolve) => {
          const image = new Image();
          image.src = imgItem.originalUrl;
          image.onload = async () => {
            const result = await compressImageElement(
              image,
              imgItem.settings,
              imgItem.file.size,
              imgItem.hasAlpha
            );
            resolve({
              ...imgItem,
              finalBlob: result.blob,
              finalUrl: result.blob ? URL.createObjectURL(result.blob) : null,
              effectiveFormat: result.effectiveFormat,
            });
          };
          image.onerror = () => resolve(imgItem);
        });
      })
    );

    if (processedImages.length === 1) {
      const img = processedImages[0];
      if (img.finalBlob) {
        const dlUrl = URL.createObjectURL(img.finalBlob);
        const a = document.createElement('a');
        a.href = dlUrl;
        const format = img.effectiveFormat || img.settings.format || 'image/jpeg';
        const ext = format.split('/')[1] || 'jpeg';
        const name = (img.file.name || 'image').replace(/\.[^/.]+$/, '') || 'image';
        a.download = `compressed_${name}.${ext}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
      }
    } else {
      const zip = new JSZip();
      for (let i = 0; i < processedImages.length; i++) {
        const img = processedImages[i];
        if (img.finalBlob) {
          const format = img.effectiveFormat || img.settings.format || 'image/jpeg';
          const ext = format.split('/')[1] || 'jpeg';
          const name = (img.file.name || 'image').replace(/\.[^/.]+$/, '') || 'image';
          zip.file(`compressed_${i + 1}_${name}.${ext}`, img.finalBlob);
        }
      }
      const content = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(content);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'compressed_images.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    setIsProcessingBatch(false);
  };

  if (!currentImage) return null;

  const isTargetMode = currentImage.settings.mode === 'target-kb';
  const compressedBytes = currentImage.finalBlob?.size ?? null;
  const originalBytes = currentImage.file.size;
  const savingsPct =
    compressedBytes !== null && originalBytes > 0
      ? Math.round((1 - compressedBytes / originalBytes) * 100)
      : null;

  const wasAutoResized =
    currentImage.outputWidth > 0 &&
    (currentImage.outputWidth !== currentImage.originalWidth ||
      currentImage.outputHeight !== currentImage.originalHeight);

  const targetMet =
    !isTargetMode ||
    currentImage.targetStatus === 'hit' ||
    currentImage.targetStatus === 'already-under';

  return (
    <div className="w-full min-h-full lg:h-full flex flex-col lg:flex-row lg:overflow-hidden bg-bg-primary">
      {/* Hidden file inputs for Replace & Add More */}
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          void handleReplaceFiles(files);
        }}
      />
      <input
        ref={addMoreInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          void handleAppendFiles(files);
        }}
      />

      {/* Left Preview */}
      <main className="flex-1 lg:flex-[3] bg-[#f5f5f5] flex flex-col overflow-hidden relative min-h-[42vh] lg:min-h-0">
        <div className="p-2.5 sm:p-3.5 bg-surface border-b border-border flex flex-wrap justify-between items-center gap-2 z-10 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
            <div className="bg-bg-secondary/70 px-2.5 sm:px-3 py-1.5 rounded-lg text-[10px] sm:text-[11px] font-bold border border-border flex items-center gap-2 max-w-full">
              <span className="truncate max-w-[110px] sm:max-w-[180px] text-text-primary" title={currentImage.file.name}>
                {currentImage.file.name}
              </span>
              <span className="text-text-muted">|</span>
              <span className="text-text-secondary tabular-nums whitespace-nowrap">
                {currentImage.outputWidth || currentImage.originalWidth}×{currentImage.outputHeight || currentImage.originalHeight}
              </span>
              <span className="text-text-muted hidden sm:inline">|</span>
              <span className="text-text-muted tabular-nums hidden sm:inline whitespace-nowrap">
                Original: {formatKB(originalBytes)}
              </span>
            </div>

            {/* Live Highlighted KB Pill */}
            <div
              className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-black tracking-tight border flex items-center gap-1.5 shadow-sm transition-all tabular-nums ${
                currentImage.isProcessing
                  ? 'bg-amber-50 border-amber-300 text-amber-800 animate-pulse'
                  : targetMet
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-800 ring-2 ring-emerald-500/20'
                    : 'bg-amber-50 border-amber-400 text-amber-900 ring-2 ring-amber-500/20'
              }`}
              aria-live="polite"
            >
              <span className="uppercase text-[9px] font-extrabold opacity-75">
                {currentImage.isProcessing ? 'Compressing' : 'Live Size'}
              </span>
              <span className="text-xs sm:text-sm font-black">
                {compressedBytes !== null ? formatKB(compressedBytes) : '...'}
              </span>
              {savingsPct !== null && !currentImage.isProcessing && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                    savingsPct >= 0 ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-white'
                  }`}
                >
                  {savingsPct >= 0 ? `-${savingsPct}%` : `+${Math.abs(savingsPct)}%`}
                </span>
              )}
              {isTargetMode && !currentImage.isProcessing && (
                <span className="hidden md:inline-flex items-center gap-0.5 text-[10px] font-bold">
                  <CheckCircle2 className="w-3 h-3" />
                  Target {currentImage.settings.targetKB} KB
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => replaceInputRef.current?.click()}
              className="px-2.5 py-1.5 rounded-lg bg-bg-secondary hover:bg-border text-text-primary border border-border text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Select a new photo (resets current photo)"
            >
              <Upload className="w-3.5 h-3.5 text-accent" />
              <span>New Photo</span>
            </button>
            <button
              type="button"
              onClick={() => onReset()}
              className="bg-surface p-2 rounded-lg hover:bg-bg-secondary shadow-sm border border-border text-red-500 transition-all hover:scale-105 cursor-pointer"
              title="Clear and go back"
              aria-label="Clear images"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div
          ref={previewContainerRef}
          className="flex-1 relative overflow-hidden p-4 lg:p-8 touch-none"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          {currentImage.isProcessing ? (
            <div className="absolute inset-0 flex items-center justify-center bg-bg-primary/50 backdrop-blur-sm z-20">
              <div className="bg-surface border border-border px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2.5">
                <RefreshCw className="w-4 h-4 animate-spin text-accent" />
                <span className="text-xs font-bold text-text-primary">
                  {isTargetMode
                    ? `Optimizing to ${currentImage.settings.targetKB} KB...`
                    : 'Compressing...'}
                </span>
              </div>
            </div>
          ) : null}

          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            {(currentImage.finalUrl || currentImage.originalUrl) && (
              <img
                key={currentImage.id}
                src={currentImage.finalUrl || currentImage.originalUrl}
                alt="Preview"
                draggable={false}
                className="max-w-[calc(100%-2rem)] max-h-[calc(100%-2rem)] object-contain shadow-[0_0_40px_rgba(0,0,0,0.1)] rounded-xl border border-border/50 pointer-events-auto cursor-grab active:cursor-grabbing bg-transparent"
                style={{
                  transform: `translate(${zoomParams.panX}px, ${zoomParams.panY}px) scale(${zoomParams.zoom})`,
                  transformOrigin: 'center center',
                  willChange: 'transform',
                }}
              />
            )}
          </div>
        </div>

        {/* Image Carousel (supports single + batch) */}
        <div className="px-3 py-2.5 bg-surface border-t border-border flex gap-2.5 overflow-x-auto shrink-0 shadow-sm items-center">
          {images.map((img, idx) => (
            <div
              key={img.id}
              role="button"
              tabIndex={0}
              onClick={() => setCurrentIndex(idx)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setCurrentIndex(idx);
                }
              }}
              className={`relative flex-shrink-0 w-14 h-14 rounded-xl overflow-hidden border-2 transition-all duration-200 cursor-pointer group ${
                currentIndex === idx
                  ? 'border-accent scale-105 shadow-md'
                  : 'border-border/60 opacity-70 hover:opacity-100 hover:border-border'
              }`}
            >
              <img src={img.finalUrl || img.originalUrl} alt={`Thumb ${idx + 1}`} className="w-full h-full object-cover" />
              <div className="absolute top-0.5 left-0.5 bg-black/65 text-white text-[8px] font-black px-1 py-0.5 rounded">
                {img.finalBlob ? formatKB(img.finalBlob.size) : formatKB(img.file.size)}
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  removeImage(idx);
                }}
                className="absolute bottom-0.5 right-0.5 bg-red-500 text-white p-1 rounded-md opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                aria-label={`Remove image ${idx + 1}`}
              >
                <Trash2 className="w-2.5 h-2.5" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => addMoreInputRef.current?.click()}
            className="flex-shrink-0 w-14 h-14 rounded-xl border-2 border-dashed border-border flex flex-col items-center justify-center gap-0.5 text-text-muted hover:border-accent hover:text-accent transition-all cursor-pointer bg-surface/30 hover:bg-accent/5"
            title="Add more photos to batch"
          >
            <ImagePlus className="w-4 h-4" />
            <span className="text-[8px] font-black uppercase">Add</span>
          </button>
        </div>
      </main>

      {/* Right Controls (Sidebar) */}
      <aside className="w-full lg:w-[320px] xl:w-[340px] shrink-0 bg-surface border-t lg:border-t-0 lg:border-l border-border flex flex-col shadow-sm overflow-hidden h-auto lg:h-full">
        <div className="p-4 sm:p-5 space-y-5 overflow-y-auto scrollbar-hide flex-1">
          {/* Live Highlighted File Size Comparison Card */}
          <div
            className={`rounded-2xl p-3.5 border transition-all ${
              currentImage.isProcessing
                ? 'bg-amber-50/80 border-amber-300'
                : targetMet
                  ? 'bg-emerald-50/80 border-emerald-300 shadow-[0_4px_18px_rgba(16,185,129,0.12)]'
                  : 'bg-amber-50/80 border-amber-300'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-600 flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                Live Output Size
              </span>
              {savingsPct !== null && !currentImage.isProcessing && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black tabular-nums ${
                    savingsPct >= 0 ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-white'
                  }`}
                >
                  {savingsPct >= 0 ? `${savingsPct}% Smaller` : `+${Math.abs(savingsPct)}%`}
                </span>
              )}
            </div>

            <div className="flex items-baseline justify-between gap-2">
              <div>
                <div className="text-2xl font-black tracking-tight text-emerald-700 tabular-nums leading-none">
                  {currentImage.isProcessing
                    ? '...'
                    : compressedBytes !== null
                      ? formatKB(compressedBytes)
                      : '...'}
                </div>
                <div className="text-[10px] font-semibold text-slate-500 mt-1 tabular-nums">
                  {compressedBytes !== null ? formatBytes(compressedBytes) : 'Calculating...'}
                  {' • '}
                  {formatLabel(currentImage.effectiveFormat)}
                  {currentImage.achievedQuality !== null && ` • ${Math.round(currentImage.achievedQuality * 100)}% Quality`}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-bold uppercase text-slate-400">Original</div>
                <div className="text-xs font-bold text-slate-700 tabular-nums">
                  {formatKB(originalBytes)}
                </div>
              </div>
            </div>

            {wasAutoResized && (
              <div className="mt-2 pt-2 border-t border-emerald-200/70 text-[10px] font-semibold text-emerald-800">
                Smart-resized to {currentImage.outputWidth}×{currentImage.outputHeight}px to keep photo crisp under {currentImage.settings.targetKB} KB
              </div>
            )}
          </div>

          {/* Compression Mode Switch: Target KB vs Quality % */}
          <div className="space-y-4 pt-1 border-t border-border">
            <div className="pt-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-text-muted mb-2 block">
                Compression Mode
              </label>
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-bg-secondary rounded-xl border border-border">
                <button
                  type="button"
                  onClick={() => updateSettings({ mode: 'target-kb' })}
                  className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    isTargetMode
                      ? 'bg-surface text-accent shadow-sm ring-1 ring-border'
                      : 'text-text-muted hover:text-text-primary'
                  }`}
                >
                  <Target className="w-3.5 h-3.5" />
                  <span>Target KB</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({ mode: 'quality' })}
                  className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    !isTargetMode
                      ? 'bg-surface text-accent shadow-sm ring-1 ring-border'
                      : 'text-text-muted hover:text-text-primary'
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Quality %</span>
                </button>
              </div>
            </div>

            {isTargetMode ? (
              <div className="space-y-3 animate-in fade-in">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="target-kb-input"
                      className="text-[10px] font-black uppercase tracking-widest text-text-muted"
                    >
                      Target Size (KB)
                    </label>
                    <span className="text-[10px] font-bold text-emerald-700">
                      Quality Preserved
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id="target-kb-input"
                      type="number"
                      min={5}
                      max={10000}
                      step={5}
                      value={currentImage.settings.targetKB || ''}
                      onChange={(e) => {
                        const raw = Number(e.target.value);
                        if (!Number.isNaN(raw)) {
                          updateSettings({ targetKB: Math.max(5, Math.min(10000, raw)) });
                        }
                      }}
                      className="fi flex-1 text-sm font-black py-2 px-3 rounded-xl border-border bg-bg-secondary tabular-nums"
                      placeholder="e.g. 100"
                    />
                    <span className="px-3 py-2 rounded-xl bg-bg-secondary border border-border text-xs font-black text-text-secondary">
                      KB
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-5 gap-1">
                  {TARGET_KB_PRESETS.map((kb) => (
                    <button
                      key={kb}
                      type="button"
                      onClick={() => updateSettings({ mode: 'target-kb', targetKB: kb })}
                      className={`py-1.5 rounded-lg text-[10px] font-black border transition-all tabular-nums cursor-pointer ${
                        currentImage.settings.targetKB === kb
                          ? 'bg-accent text-white border-accent shadow-xs'
                          : 'bg-bg-secondary text-text-secondary border-border hover:border-accent/50'
                      }`}
                    >
                      {kb}KB
                    </button>
                  ))}
                </div>

                {currentImage.settings.format === 'image/png' &&
                  currentImage.effectiveFormat !== 'image/png' && (
                    <p className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-snug">
                      Auto-using {formatLabel(currentImage.effectiveFormat)} so your photo reaches {currentImage.settings.targetKB} KB cleanly without losing sharpness.
                    </p>
                  )}
              </div>
            ) : (
              <div className="space-y-2 animate-in fade-in">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-black uppercase tracking-widest text-text-muted">
                    Quality: {Math.round(currentImage.settings.quality * 100)}%
                  </label>
                  <button
                    type="button"
                    onClick={() => updateSettings({ mode: 'target-kb' })}
                    className="text-[10px] font-bold text-accent hover:underline cursor-pointer"
                  >
                    Need exact KB?
                  </button>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="1"
                  step="0.02"
                  value={currentImage.settings.quality}
                  onChange={(e) => updateSettings({ quality: Number(e.target.value) })}
                  className="w-full accent-accent"
                />
                <div className="flex justify-between text-[10px] font-bold text-text-muted">
                  <span>Smaller KB</span>
                  <span>Best Quality</span>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-text-muted block">
                Format
              </label>
              <select
                value={currentImage.settings.format}
                onChange={(e) => updateSettings({ format: e.target.value })}
                className="fi text-sm py-2 rounded-xl border-border bg-bg-secondary"
              >
                <option value="image/jpeg">JPG (Best for Photos & Target KB)</option>
                <option value="image/webp">WEBP (Small Size + Transparency)</option>
                <option value="image/png">PNG (Lossless)</option>
              </select>
            </div>
          </div>

          {/* Zoom Preview */}
          <div className="space-y-2.5 pt-4 border-t border-border">
            <div className="flex items-center justify-between">
              <label className="text-[10px] font-black uppercase tracking-widest text-text-muted">
                Zoom Preview
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleZoomOut}
                  className="p-1.5 rounded-lg bg-bg-secondary hover:bg-border text-text-muted transition-colors cursor-pointer"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-[10px] font-black w-10 text-center tabular-nums">
                  {Math.round(zoomParams.zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  className="p-1.5 rounded-lg bg-bg-secondary hover:bg-border text-text-muted transition-colors cursor-pointer"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <input
              type="range"
              min="0.1"
              max="5"
              step="0.25"
              value={zoomParams.zoom}
              onChange={(e) => adjustZoom(Number(e.target.value), false)}
              className="w-full accent-accent h-1.5"
            />
          </div>

          <RelatedTools currentToolId="image-compressor" />

          <div className="pt-4 border-t border-border space-y-2.5">
            {images.length > 1 && (
              <button
                type="button"
                onClick={applyToAll}
                className="w-full py-3 rounded-xl bg-bg-secondary hover:bg-border text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer"
              >
                Apply Settings to All ({images.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => void downloadAll()}
              disabled={isProcessingBatch || currentImage.isProcessing}
              className="btn bp w-full py-3.5 rounded-xl gap-2 shadow-lg shadow-accent/20 text-xs font-black uppercase tracking-widest disabled:opacity-50 cursor-pointer"
            >
              {isProcessingBatch ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {images.length > 1
                ? `Download All (${images.length})`
                : `Download Image (${compressedBytes !== null ? formatKB(compressedBytes) : ''})`}
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}

export default function ImageCompressor() {
  const imagesRef = useRef<ImageItem[]>([]);

  const faq = [
    {
      q: 'How does Target KB keep photo quality crisp?',
      a: 'We binary-search the highest possible encoding quality at full resolution first, and only apply smooth multi-step resizing if a tiny KB limit cannot be reached at 100% dimensions.',
    },
    {
      q: 'What image formats are supported?',
      a: 'We support JPG, PNG, WEBP, GIF, BMP, and SVG with automatic conversion when needed to reach exact KB targets.',
    },
    {
      q: 'Does it support bulk editing?',
      a: 'Yes! You can upload multiple images, choose a Quality % or Target KB, and apply settings to all images at once.',
    },
    {
      q: 'Is it safe to upload my photos?',
      a: 'Your photos never leave your browser. All compression happens locally on your device for complete privacy.',
    },
  ];

  const handleToolbarDownload = async () => {
    const currentList = [...imagesRef.current];
    if (currentList.length === 0) return;

    const processedImages = await Promise.all(
      currentList.map(async (imgItem) => {
        if (imgItem.finalBlob && !imgItem.isProcessing) return imgItem;
        return new Promise<ImageItem>((resolve) => {
          const tempUrl = URL.createObjectURL(imgItem.file);
          const image = new Image();
          image.src = tempUrl;
          image.onload = async () => {
            const result = await compressImageElement(
              image,
              imgItem.settings,
              imgItem.file.size,
              imgItem.hasAlpha
            );
            URL.revokeObjectURL(tempUrl);
            resolve({
              ...imgItem,
              finalBlob: result.blob,
              effectiveFormat: result.effectiveFormat,
            });
          };
          image.onerror = () => {
            URL.revokeObjectURL(tempUrl);
            resolve(imgItem);
          };
        });
      })
    );

    if (processedImages.length === 1) {
      const img = processedImages[0];
      if (img.finalBlob) {
        const dlUrl = URL.createObjectURL(img.finalBlob);
        const a = document.createElement('a');
        a.href = dlUrl;
        const format = img.effectiveFormat || img.settings.format || 'image/jpeg';
        const ext = format.split('/')[1] || 'jpeg';
        const name = (img.file.name || 'image').replace(/\.[^/.]+$/, '') || 'image';
        a.download = `compressed_${name}.${ext}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
      }
    } else {
      const zip = new JSZip();
      for (let i = 0; i < processedImages.length; i++) {
        const img = processedImages[i];
        if (img.finalBlob) {
          const format = img.effectiveFormat || img.settings.format || 'image/jpeg';
          const ext = format.split('/')[1] || 'jpeg';
          const name = (img.file.name || 'image').replace(/\.[^/.]+$/, '') || 'image';
          zip.file(`compressed_${i + 1}_${name}.${ext}`, img.finalBlob);
        }
      }
      const content = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(content);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'compressed_images.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };

  return (
    <ToolLayout
      title="Image Compressor"
      description="Compress images to an exact Target KB or custom quality with live size preview."
      toolId="image-compressor"
      acceptedFileTypes={['image/*']}
      multiple={true}
      faq={faq}
      onDownload={handleToolbarDownload}
    >
      {({ file, onReset }) => (
        <ImageCompressorWorkspace file={file} onReset={onReset} imagesRef={imagesRef} />
      )}
    </ToolLayout>
  );
}
