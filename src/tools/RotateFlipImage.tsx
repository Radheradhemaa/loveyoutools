import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  RotateCcw,
  RotateCw,
  FlipHorizontal2,
  FlipVertical2,
  Download,
  RefreshCw,
  Grid,
  Eye,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Loader2,
  Crop,
  Maximize,
} from 'lucide-react';
import ToolLayout from '../components/tool-system/ToolLayout';
import Toolbar from '../components/tool-system/Toolbar';

type FramingMode = 'fit' | 'auto-crop';
type BgFillMode = 'transparent' | 'white' | 'black' | 'custom';
type ExportFormat = 'image/png' | 'image/jpeg' | 'image/webp';

interface TransformState {
  angle: number; // -180..180 degrees
  flipH: boolean;
  flipV: boolean;
  framing: FramingMode;
  bgMode: BgFillMode;
  customBg: string;
}

const DEFAULT_TRANSFORM: TransformState = {
  angle: 0,
  flipH: false,
  flipV: false,
  framing: 'fit',
  bgMode: 'transparent',
  customBg: '#ffffff',
};

interface ImageItem {
  id: string;
  file: File;
  previewUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  transform: TransformState;
}

function normalizeAngle(deg: number): number {
  let a = ((deg + 180) % 360 + 360) % 360 - 180;
  if (a === -180) a = 180;
  // Clean floating point noise like 90.0000001
  return Math.round(a * 10) / 10;
}

function computeTransformedDimensions(
  srcW: number,
  srcH: number,
  angleDeg: number,
  framing: FramingMode
): { outW: number; outH: number; isExactRightAngle: boolean } {
  if (srcW <= 0 || srcH <= 0) {
    return { outW: 1, outH: 1, isExactRightAngle: true };
  }

  const norm = ((angleDeg % 360) + 360) % 360;
  const eps = 0.001;
  if (Math.abs(norm) < eps || Math.abs(norm - 180) < eps || Math.abs(norm - 360) < eps) {
    return { outW: srcW, outH: srcH, isExactRightAngle: true };
  }
  if (Math.abs(norm - 90) < eps || Math.abs(norm - 270) < eps) {
    return { outW: srcH, outH: srcW, isExactRightAngle: true };
  }

  const rad = (angleDeg * Math.PI) / 180;
  const cosA = Math.abs(Math.cos(rad));
  const sinA = Math.abs(Math.sin(rad));

  if (framing === 'auto-crop') {
    const quarterTurns = Math.round(angleDeg / 90);
    const swapDims = Math.abs(quarterTurns) % 2 === 1;
    const baseW = swapDims ? srcH : srcW;
    const baseH = swapDims ? srcW : srcH;
    const deltaDeg = angleDeg - quarterTurns * 90;
    const deltaRad = (Math.abs(deltaDeg) * Math.PI) / 180;
    const cosD = Math.abs(Math.cos(deltaRad));
    const sinD = Math.abs(Math.sin(deltaRad));

    const scaleCrop = Math.min(
      baseW / Math.max(1e-6, baseW * cosD + baseH * sinD),
      baseH / Math.max(1e-6, baseW * sinD + baseH * cosD)
    );
    return {
      outW: Math.max(1, Math.round(baseW * scaleCrop)),
      outH: Math.max(1, Math.round(baseH * scaleCrop)),
      isExactRightAngle: false,
    };
  }

  return {
    outW: Math.max(1, Math.round(srcW * cosA + srcH * sinA)),
    outH: Math.max(1, Math.round(srcW * sinA + srcH * cosA)),
    isExactRightAngle: false,
  };
}

function renderRotatedToCanvas(
  img: HTMLImageElement | HTMLCanvasElement,
  srcW: number,
  srcH: number,
  targetCanvas: HTMLCanvasElement,
  t: TransformState,
  forceOpaqueBg: boolean,
  maxTargetDim?: number
): { outW: number; outH: number } {
  const { outW: fullW, outH: fullH, isExactRightAngle } = computeTransformedDimensions(
    srcW,
    srcH,
    t.angle,
    t.framing
  );

  let scale = 1;
  if (maxTargetDim && Math.max(fullW, fullH) > maxTargetDim) {
    scale = maxTargetDim / Math.max(fullW, fullH);
  }

  const canvasW = Math.max(1, Math.round(fullW * scale));
  const canvasH = Math.max(1, Math.round(fullH * scale));
  const drawW = srcW * scale;
  const drawH = srcH * scale;

  targetCanvas.width = canvasW;
  targetCanvas.height = canvasH;
  const ctx = targetCanvas.getContext('2d', { alpha: true });
  if (!ctx) return { outW: fullW, outH: fullH };

  ctx.clearRect(0, 0, canvasW, canvasH);

  // Fill background when needed (opaque format or non-transparent fill with oblique angle)
  const bgColor =
    t.bgMode === 'white'
      ? '#ffffff'
      : t.bgMode === 'black'
        ? '#000000'
        : t.bgMode === 'custom'
          ? t.customBg
          : null;

  if (bgColor) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvasW, canvasH);
  } else if (forceOpaqueBg) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvasW, canvasH);
  }

  ctx.save();
  // Disable smoothing for exact 90/180/270 integer native transforms to stay 100% bit-exact lossless
  if (isExactRightAngle && !maxTargetDim) {
    ctx.imageSmoothingEnabled = false;
  } else {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
  }

  ctx.translate(canvasW / 2, canvasH / 2);
  ctx.rotate((t.angle * Math.PI) / 180);
  ctx.scale(t.flipH ? -1 : 1, t.flipV ? -1 : 1);
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  return { outW: fullW, outH: fullH };
}

export default function RotateFlipImage() {
  const [items, setItems] = useState<ImageItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('image/png');
  const [showGrid, setShowGrid] = useState(true);
  const [isComparing, setIsComparing] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [isExporting, setIsExporting] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloadFileName, setDownloadFileName] = useState<string>('rotated-image.png');

  const itemsRef = useRef<ImageItem[]>([]);
  itemsRef.current = items;
  const loadedImgsRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const initialFileLoadedRef = useRef(false);
  const lastDownloadUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      itemsRef.current.forEach((it) => URL.revokeObjectURL(it.previewUrl));
      if (lastDownloadUrlRef.current) URL.revokeObjectURL(lastDownloadUrlRef.current);
    };
  }, []);

  const activeItem = items.find((it) => it.id === activeId) || items[0] || null;

  const addFiles = useCallback((files: File | File[], replace = false) => {
    const fileList = Array.isArray(files) ? files : [files];
    if (fileList.length === 0) return;

    const added: ImageItem[] = [];
    for (const file of fileList) {
      const id = `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 7)}`;
      const previewUrl = URL.createObjectURL(file);
      added.push({
        id,
        file,
        previewUrl,
        naturalWidth: 0,
        naturalHeight: 0,
        transform: { ...DEFAULT_TRANSFORM },
      });
    }

    if (replace) {
      itemsRef.current.forEach((it) => URL.revokeObjectURL(it.previewUrl));
      loadedImgsRef.current.clear();
      setItems(added);
      setActiveId(added[0]?.id || null);
    } else {
      setItems((prev) => {
        const next = [...prev, ...added];
        return next;
      });
      setActiveId((cur) => cur || added[0]?.id || null);
    }

    // Decode natural dimensions & cache HTMLImageElements
    added.forEach((item) => {
      const img = new Image();
      img.onload = () => {
        loadedImgsRef.current.set(item.id, img);
        setItems((prev) =>
          prev.map((p) =>
            p.id === item.id
              ? {
                  ...p,
                  naturalWidth: img.naturalWidth || img.width,
                  naturalHeight: img.naturalHeight || img.height,
                }
              : p
          )
        );
      };
      img.src = item.previewUrl;
    });
  }, []);

  const updateActiveTransform = (updater: (prev: TransformState) => TransformState) => {
    if (!activeItem) return;
    const targetId = activeItem.id;
    setItems((prev) =>
      prev.map((it) => (it.id === targetId ? { ...it, transform: updater(it.transform) } : it))
    );
  };

  // Live Real-Time Preview Render
  useEffect(() => {
    if (!activeItem || !previewCanvasRef.current) return;
    const img = loadedImgsRef.current.get(activeItem.id);
    if (!img || activeItem.naturalWidth <= 0) return;

    const effectiveTransform = isComparing ? DEFAULT_TRANSFORM : activeItem.transform;
    renderRotatedToCanvas(
      img,
      activeItem.naturalWidth,
      activeItem.naturalHeight,
      previewCanvasRef.current,
      effectiveTransform,
      false,
      1100
    );
  }, [
    activeItem?.id,
    activeItem?.naturalWidth,
    activeItem?.naturalHeight,
    activeItem?.transform,
    isComparing,
  ]);

  const exportSingleBlob = async (
    item: ImageItem,
    format: ExportFormat
  ): Promise<{ blob: Blob; filename: string } | null> => {
    let img = loadedImgsRef.current.get(item.id);
    if (!img) {
      img = await new Promise<HTMLImageElement | undefined>((resolve) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => resolve(undefined);
        el.src = item.previewUrl;
      });
      if (!img) return null;
      loadedImgsRef.current.set(item.id, img);
    }

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (srcW <= 0 || srcH <= 0) return null;

    // Auto-use PNG if user selects oblique fit with transparent background so transparency is preserved
    const needsAlpha =
      item.transform.bgMode === 'transparent' &&
      !computeTransformedDimensions(srcW, srcH, item.transform.angle, item.transform.framing)
        .isExactRightAngle;
    const actualFormat: ExportFormat = needsAlpha && format === 'image/jpeg' ? 'image/png' : format;

    const outCanvas = document.createElement('canvas');
    renderRotatedToCanvas(
      img,
      srcW,
      srcH,
      outCanvas,
      item.transform,
      actualFormat === 'image/jpeg'
    );

    const blob = await new Promise<Blob | null>((resolve) => {
      outCanvas.toBlob((b) => resolve(b), actualFormat, 1.0);
    });
    if (!blob) return null;

    const ext = actualFormat === 'image/png' ? 'png' : actualFormat === 'image/webp' ? 'webp' : 'jpg';
    const baseName = (item.file.name || 'image').replace(/\.[^/.]+$/, '');
    return { blob, filename: `${baseName}-rotated.${ext}` };
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleDownloadAll = async (): Promise<{ url: string; filename: string } | null> => {
    const currentItem = activeItem || itemsRef.current[0];
    if (!currentItem || isExporting) return null;
    setIsExporting(true);
    try {
      const res = await exportSingleBlob(currentItem, exportFormat);
      if (!res) return null;
      triggerDownload(res.blob, res.filename);
      const url = URL.createObjectURL(res.blob);
      return { url, filename: res.filename };
    } finally {
      setIsExporting(false);
    }
  };

  const handleFinishComplete = async (onComplete: () => void) => {
    const currentItem = activeItem || itemsRef.current[0];
    if (!currentItem) {
      onComplete();
      return;
    }
    setIsExporting(true);
    try {
      const res = await exportSingleBlob(currentItem, exportFormat);
      if (res) {
        const prev = lastDownloadUrlRef.current;
        const url = URL.createObjectURL(res.blob);
        lastDownloadUrlRef.current = url;
        setDownloadUrl(url);
        setDownloadFileName(res.filename);
        if (prev) setTimeout(() => URL.revokeObjectURL(prev), 1500);
      }
      onComplete();
    } finally {
      setIsExporting(false);
    }
  };

  const activeOutputDims = activeItem
    ? computeTransformedDimensions(
        activeItem.naturalWidth,
        activeItem.naturalHeight,
        activeItem.transform.angle,
        activeItem.transform.framing
      )
    : null;

  const isObliqueAngle = Boolean(activeOutputDims && !activeOutputDims.isExactRightAngle);

  const previewFrameStyle = (() => {
    if (!activeItem || !activeOutputDims || activeItem.naturalWidth <= 0) return undefined;
    const w = isComparing ? activeItem.naturalWidth : activeOutputDims.outW;
    const h = isComparing ? activeItem.naturalHeight : activeOutputDims.outH;
    const isDesktop = typeof window !== 'undefined' ? window.innerWidth >= 1024 : true;
    const maxW =
      typeof window !== 'undefined'
        ? isDesktop
          ? Math.max(300, Math.min(800, window.innerWidth - 420))
          : Math.max(240, window.innerWidth - 40)
        : 620;
    const maxH =
      typeof window !== 'undefined'
        ? isDesktop
          ? Math.max(260, Math.min(580, window.innerHeight * 0.64))
          : Math.max(190, Math.round(window.innerHeight * 0.34))
        : 420;
    const baseScale = Math.min(maxW / Math.max(1, w), maxH / Math.max(1, h));
    return {
      width: `${Math.max(40, Math.round(w * baseScale * zoom))}px`,
      height: `${Math.max(40, Math.round(h * baseScale * zoom))}px`,
    };
  })();

  const handleWheelZoom = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      setZoom((z) => Math.max(0.1, Math.min(5, Number((z + delta).toFixed(2)))));
    }
  };

  return (
    <ToolLayout
      title="Rotate & Flip Image"
      description="Live real-time image rotation, free straightening angle, horizontal/vertical flip, auto-crop framing, and lossless HD export."
      toolId="image-rotator-flipper"
      acceptedFileTypes={['image/*']}
      multiple={false}
      downloadUrl={downloadUrl || undefined}
      downloadFileName={downloadFileName}
      renderToolbar={({ fileName, onBack, onComplete }) => (
        <Toolbar
          fileName={fileName}
          onBack={onBack}
          onComplete={() => handleFinishComplete(onComplete)}
        />
      )}
    >
      {({ file, onReset }) => {
        useEffect(() => {
          if (!file) {
            itemsRef.current.forEach((it) => URL.revokeObjectURL(it.previewUrl));
            loadedImgsRef.current.clear();
            setItems([]);
            setActiveId(null);
            initialFileLoadedRef.current = false;
            return;
          }
          if (!initialFileLoadedRef.current) {
            addFiles(file, true);
            initialFileLoadedRef.current = true;
          }
        }, [file]);

        if (items.length === 0 || !activeItem) return null;

        const t = activeItem.transform;
        const hasChanges =
          t.angle !== 0 || t.flipH || t.flipV || t.framing !== 'fit' || t.bgMode !== 'transparent';

        return (
          <div className="flex flex-col lg:flex-row w-full lg:h-full bg-gray-50 lg:overflow-hidden">
            {/* --- LIVE PREVIEW WORKSPACE --- */}
            <main className="flex-1 min-h-[300px] lg:min-h-0 relative bg-[#e5e7eb] flex flex-col lg:h-full lg:overflow-hidden order-1 lg:order-1">
              {/* Top Floating Responsive Bar */}
              <div className="w-full px-2 sm:px-4 pt-2 pb-1 flex flex-wrap items-center justify-center gap-2 shrink-0 z-20">
                <div className="max-w-full flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 sm:gap-x-3 bg-white/95 backdrop-blur-sm px-3 py-1.5 rounded-2xl sm:rounded-full shadow-md border border-gray-200">
                  {/* Zoom Controls */}
                  <div className="flex items-center gap-1 sm:gap-2">
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.max(0.1, Number((z - (z <= 0.5 ? 0.1 : 0.15)).toFixed(2))))}
                      className="p-1 hover:bg-gray-100 rounded-full text-gray-600 transition-colors"
                      title="Zoom Out"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <input
                      type="range"
                      min="0.1"
                      max="5"
                      step="0.05"
                      value={zoom}
                      onChange={(e) => setZoom(parseFloat(e.target.value))}
                      className="w-20 sm:w-28 h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
                    />
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.min(5, Number((z + (z < 0.5 ? 0.1 : 0.15)).toFixed(2))))}
                      className="p-1 hover:bg-gray-100 rounded-full text-gray-600 transition-colors"
                      title="Zoom In"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                    <span className="text-[10px] font-bold w-9 text-center text-gray-500 tabular-nums">
                      {Math.round(zoom * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setZoom(1)}
                      className="p-1 hover:bg-gray-100 rounded-full text-gray-600 transition-colors"
                      title="Reset Zoom"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Quick Grid & Compare Original */}
                  <div className="flex items-center gap-1.5 pl-1 sm:pl-2 border-l border-gray-300">
                    <button
                      type="button"
                      onClick={() => setShowGrid((v) => !v)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 transition-colors ${
                        showGrid
                          ? 'bg-[#F97316]/10 text-[#F97316]'
                          : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                      }`}
                      title="Toggle alignment / horizon grid"
                    >
                      <Grid className="w-3 h-3" /> Grid
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsComparing((v) => !v)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 transition-colors ${
                        isComparing
                          ? 'bg-gray-900 text-white'
                          : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                      }`}
                      title="Compare Original vs Rotated/Flipped"
                    >
                      <Eye className="w-3 h-3" /> {isComparing ? 'Original' : 'Compare'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Live Canvas Area */}
              <div
                onWheel={handleWheelZoom}
                className="flex-1 w-full overflow-auto p-2 sm:p-3 min-h-0 flex items-start justify-center relative"
              >
                <div className="flex flex-col items-center justify-start mx-auto w-max min-w-full">
                  <div
                    className="relative shadow-2xl rounded-sm overflow-hidden border border-gray-300 transition-all duration-75"
                    style={{
                      ...previewFrameStyle,
                      backgroundImage:
                        'repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%)',
                      backgroundSize: '16px 16px',
                    }}
                  >
                    <canvas
                      ref={previewCanvasRef}
                      className="block w-full h-full object-contain"
                      style={{ imageRendering: 'auto' }}
                    />

                    {/* Straightening / Leveling Grid Overlay (never exported) */}
                    {showGrid && !isComparing && (
                      <div className="pointer-events-none absolute inset-0">
                        <div className="absolute inset-x-0 top-1/3 border-t border-white/60 shadow-[0_1px_2px_rgba(0,0,0,0.35)]" />
                        <div className="absolute inset-x-0 top-2/3 border-t border-white/60 shadow-[0_1px_2px_rgba(0,0,0,0.35)]" />
                        <div className="absolute inset-y-0 left-1/3 border-l border-white/60 shadow-[1px_0_2px_rgba(0,0,0,0.35)]" />
                        <div className="absolute inset-y-0 left-2/3 border-l border-white/60 shadow-[1px_0_2px_rgba(0,0,0,0.35)]" />
                        {isObliqueAngle && (
                          <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-[#F97316]/80" />
                        )}
                      </div>
                    )}

                    {/* Status Overlay Badge */}
                    <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 pointer-events-none">
                      {isComparing ? (
                        <span className="px-2.5 py-0.5 bg-black/75 text-white text-[10px] font-bold rounded-full backdrop-blur-xs uppercase tracking-wider">
                          Original
                        </span>
                      ) : (
                        <>
                          {t.angle !== 0 && (
                            <span className="px-2 py-0.5 bg-[#F97316]/90 text-white text-[10px] font-bold rounded-full shadow-xs tabular-nums">
                              {t.angle > 0 ? `+${t.angle}°` : `${t.angle}°`}
                            </span>
                          )}
                          {t.flipH && (
                            <span className="px-2 py-0.5 bg-gray-900/80 text-white text-[10px] font-bold rounded-full">
                              Flip H
                            </span>
                          )}
                          {t.flipV && (
                            <span className="px-2 py-0.5 bg-gray-900/80 text-white text-[10px] font-bold rounded-full">
                              Flip V
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Live Output Dimensions Readout */}
                  {activeOutputDims && activeItem.naturalWidth > 0 && (
                    <div className="mt-2.5 text-[11px] font-bold text-gray-600 bg-white/90 px-3 py-1 rounded-full border border-gray-200 shadow-xs tabular-nums">
                      Output Size: {activeOutputDims.outW} × {activeOutputDims.outH} px
                      {activeOutputDims.isExactRightAngle ? ' • Lossless Pixel Transform' : ''}
                    </div>
                  )}
                </div>
              </div>

            </main>

            {/* --- STUDIO CONTROLS SIDEBAR --- */}
            <aside className="w-full lg:w-[320px] xl:w-[340px] bg-white border-t lg:border-t-0 lg:border-l border-gray-200 flex flex-col h-auto lg:h-full z-10 shadow-lg order-2 lg:order-2 shrink-0 min-h-0 lg:overflow-hidden">
              <div className="p-4 border-b border-gray-100 bg-gray-50/60 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2 font-extrabold text-sm text-gray-900">
                  <RefreshCw className="w-4 h-4 text-[#F97316]" />
                  Rotate &amp; Flip Controls
                </div>
                {hasChanges && (
                  <button
                    type="button"
                    onClick={() => updateActiveTransform(() => ({ ...DEFAULT_TRANSFORM }))}
                    className="text-xs font-bold text-gray-500 hover:text-[#F97316] transition-colors"
                  >
                    Reset
                  </button>
                )}
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-4 pb-8 space-y-5">
                {/* 1. Quick 90° & 180° Rotate Buttons */}
                <div className="space-y-2">
                  <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                    Quick Rotate
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveTransform((prev) => ({
                          ...prev,
                          angle: normalizeAngle(prev.angle - 90),
                        }))
                      }
                      className="py-2.5 px-2 bg-gray-50 hover:bg-[#F97316]/10 hover:border-[#F97316]/40 border border-gray-200 rounded-xl font-bold text-xs text-gray-800 flex flex-col items-center gap-1 transition-all"
                    >
                      <RotateCcw className="w-4 h-4 text-[#F97316]" />
                      <span>Left 90°</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveTransform((prev) => ({
                          ...prev,
                          angle: normalizeAngle(prev.angle + 90),
                        }))
                      }
                      className="py-2.5 px-2 bg-gray-50 hover:bg-[#F97316]/10 hover:border-[#F97316]/40 border border-gray-200 rounded-xl font-bold text-xs text-gray-800 flex flex-col items-center gap-1 transition-all"
                    >
                      <RotateCw className="w-4 h-4 text-[#F97316]" />
                      <span>Right 90°</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveTransform((prev) => ({
                          ...prev,
                          angle: normalizeAngle(prev.angle + 180),
                        }))
                      }
                      className="py-2.5 px-2 bg-gray-50 hover:bg-[#F97316]/10 hover:border-[#F97316]/40 border border-gray-200 rounded-xl font-bold text-xs text-gray-800 flex flex-col items-center gap-1 transition-all"
                    >
                      <RefreshCw className="w-4 h-4 text-[#F97316]" />
                      <span>180°</span>
                    </button>
                  </div>
                </div>

                {/* 2. Flip Controls */}
                <div className="space-y-2">
                  <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                    Flip &amp; Mirror
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveTransform((prev) => ({ ...prev, flipH: !prev.flipH }))
                      }
                      className={`py-2.5 px-3 rounded-xl border font-bold text-xs flex items-center justify-center gap-2 transition-all ${
                        t.flipH
                          ? 'bg-[#F97316] text-white border-[#F97316] shadow-sm'
                          : 'bg-gray-50 text-gray-700 border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <FlipHorizontal2 className="w-4 h-4" /> Flip Horizontal
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveTransform((prev) => ({ ...prev, flipV: !prev.flipV }))
                      }
                      className={`py-2.5 px-3 rounded-xl border font-bold text-xs flex items-center justify-center gap-2 transition-all ${
                        t.flipV
                          ? 'bg-[#F97316] text-white border-[#F97316] shadow-sm'
                          : 'bg-gray-50 text-gray-700 border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <FlipVertical2 className="w-4 h-4" /> Flip Vertical
                    </button>
                  </div>
                </div>

                {/* 3. Live Custom Angle / Horizon Straighten */}
                <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-xl space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-gray-700 uppercase">
                      Free Angle / Straighten
                    </span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={-180}
                        max={180}
                        step={0.5}
                        value={t.angle}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (!Number.isNaN(val)) {
                            updateActiveTransform((prev) => ({
                              ...prev,
                              angle: Math.max(-180, Math.min(180, Math.round(val * 10) / 10)),
                            }));
                          }
                        }}
                        className="w-16 px-1.5 py-0.5 text-xs font-bold text-center border border-gray-300 rounded-md bg-white focus:outline-none focus:border-[#F97316] tabular-nums"
                      />
                      <span className="text-xs font-bold text-gray-500">°</span>
                    </div>
                  </div>

                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={0.5}
                    value={t.angle}
                    onChange={(e) =>
                      updateActiveTransform((prev) => ({
                        ...prev,
                        angle: Number(e.target.value),
                      }))
                    }
                    className="w-full h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
                  />

                  <div className="grid grid-cols-5 gap-1">
                    {[-5, -1, 0, 1, 5].map((step) => (
                      <button
                        key={step}
                        type="button"
                        onClick={() =>
                          updateActiveTransform((prev) => ({
                            ...prev,
                            angle: step === 0 ? 0 : normalizeAngle(prev.angle + step),
                          }))
                        }
                        className="py-1 bg-white border border-gray-200 hover:border-gray-300 rounded-md text-[10px] font-bold text-gray-700 transition-colors"
                      >
                        {step === 0 ? '0°' : step > 0 ? `+${step}°` : `${step}°`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 4. Smart Framing & Background for Custom Angles */}
                {isObliqueAngle && (
                  <div className="p-3.5 bg-orange-50/60 border border-orange-200/80 rounded-xl space-y-3 animate-in fade-in">
                    <div className="text-[11px] font-bold text-gray-700 uppercase">
                      Corner Framing Mode
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveTransform((prev) => ({ ...prev, framing: 'fit' }))
                        }
                        className={`py-2 px-2 rounded-lg text-[11px] font-bold border flex items-center justify-center gap-1 transition-all ${
                          t.framing === 'fit'
                            ? 'bg-[#F97316] text-white border-[#F97316]'
                            : 'bg-white text-gray-700 border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <Maximize className="w-3.5 h-3.5" /> Fit Full Image
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveTransform((prev) => ({ ...prev, framing: 'auto-crop' }))
                        }
                        className={`py-2 px-2 rounded-lg text-[11px] font-bold border flex items-center justify-center gap-1 transition-all ${
                          t.framing === 'auto-crop'
                            ? 'bg-[#F97316] text-white border-[#F97316]'
                            : 'bg-white text-gray-700 border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <Crop className="w-3.5 h-3.5" /> Auto-Crop Edge
                      </button>
                    </div>

                    {t.framing === 'fit' && (
                      <div className="space-y-1.5 pt-1 border-t border-orange-200/60">
                        <span className="text-[10px] font-bold text-gray-600 uppercase">
                          Corner Fill Background
                        </span>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                          {(
                            [
                              { id: 'transparent', label: 'Clear' },
                              { id: 'white', label: 'White' },
                              { id: 'black', label: 'Black' },
                              { id: 'custom', label: 'Color' },
                            ] as const
                          ).map((bgOpt) => (
                            <button
                              key={bgOpt.id}
                              type="button"
                              onClick={() =>
                                updateActiveTransform((prev) => ({ ...prev, bgMode: bgOpt.id }))
                              }
                              className={`py-1 px-1.5 rounded-md text-[10px] font-bold border transition-all ${
                                t.bgMode === bgOpt.id
                                  ? 'bg-gray-900 text-white border-gray-900'
                                  : 'bg-white text-gray-700 border-gray-200'
                              }`}
                            >
                              {bgOpt.label}
                            </button>
                          ))}
                        </div>
                        {t.bgMode === 'custom' && (
                          <div className="flex items-center gap-2 pt-1">
                            <input
                              type="color"
                              value={t.customBg}
                              onChange={(e) =>
                                updateActiveTransform((prev) => ({
                                  ...prev,
                                  customBg: e.target.value,
                                }))
                              }
                              className="w-8 h-7 rounded border border-gray-300 cursor-pointer"
                            />
                            <span className="text-xs font-mono text-gray-600">{t.customBg}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

              </div>

              {/* Sticky Ultra HD Export Footer */}
              <div className="p-3 sm:p-4 bg-white border-t border-gray-200 space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-gray-600 uppercase">Format</span>
                  <div className="grid grid-cols-3 gap-1 bg-gray-100 p-0.5 rounded-lg flex-1 max-w-[210px]">
                    {[
                      { label: 'PNG Lossless', value: 'image/png' as ExportFormat },
                      { label: 'JPG 100%', value: 'image/jpeg' as ExportFormat },
                      { label: 'WebP HD', value: 'image/webp' as ExportFormat },
                    ].map((fmt) => (
                      <button
                        key={fmt.value}
                        type="button"
                        onClick={() => setExportFormat(fmt.value)}
                        className={`py-1 px-1.5 rounded-md text-[10px] font-bold transition-all ${
                          exportFormat === fmt.value
                            ? 'bg-white text-gray-900 shadow-xs'
                            : 'text-gray-500 hover:text-gray-800'
                        }`}
                      >
                        {fmt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onReset}
                    className="px-3 py-2.5 rounded-xl font-bold text-xs text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadAll}
                    disabled={isExporting}
                    className="flex-1 py-2.5 px-4 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-xl font-bold text-xs sm:text-sm transition-colors flex items-center justify-center gap-2 shadow-md shadow-[#F97316]/20 disabled:opacity-50"
                  >
                    {isExporting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Exporting...
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4" /> Download HD Image
                      </>
                    )}
                  </button>
                </div>
              </div>
            </aside>
          </div>
        );
      }}
    </ToolLayout>
  );
}
