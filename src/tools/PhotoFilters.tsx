import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Sparkles,
  Sliders,
  Palette,
  Download,
  RotateCcw,
  Eye,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Loader2,
  Upload,
  Check,
  Wand2,
} from 'lucide-react';
import ToolLayout from '../components/tool-system/ToolLayout';
import Toolbar from '../components/tool-system/Toolbar';
import { drawSteppedHighQuality } from '../lib/touchupCanvas';
import {
  PHOTO_FILTER_PRESETS,
  DEFAULT_PHOTO_FILTER_SETTINGS,
  processImageDataWithFilters,
  type PhotoFilterPresetId,
  type PhotoFilterSettings,
} from '../lib/photoFilterEngine';

type ActiveTab = 'filters' | 'beautify' | 'adjust';
type ExportFormat = 'image/png' | 'image/jpeg' | 'image/webp';

interface PresetThumb {
  id: PhotoFilterPresetId;
  url: string;
}

export default function PhotoFilters() {
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string>('photo');
  const [naturalDims, setNaturalDims] = useState<{ width: number; height: number } | null>(null);

  const [settings, setSettings] = useState<PhotoFilterSettings>(DEFAULT_PHOTO_FILTER_SETTINGS);
  const [activeTab, setActiveTab] = useState<ActiveTab>('filters');
  const [exportFormat, setExportFormat] = useState<ExportFormat>('image/png');
  const [zoom, setZoom] = useState(1);
  const [isComparing, setIsComparing] = useState(false);

  const [presetThumbs, setPresetThumbs] = useState<PresetThumb[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloadFileName, setDownloadFileName] = useState<string>('photo-ultra-hd.png');

  const sourceImgRef = useRef<HTMLImageElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewSourceDataRef = useRef<ImageData | null>(null);
  const originalPreviewDataRef = useRef<ImageData | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const changePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const activeUrlRef = useRef<string | null>(null);
  const lastDownloadUrlRef = useRef<string | null>(null);
  const renderJobRef = useRef<{ cancelled: boolean }>({ cancelled: false });

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      if (activeUrlRef.current) URL.revokeObjectURL(activeUrlRef.current);
      if (lastDownloadUrlRef.current) URL.revokeObjectURL(lastDownloadUrlRef.current);
    };
  }, []);

  const loadImageFile = useCallback((file: File) => {
    const prevUrl = activeUrlRef.current;
    const url = URL.createObjectURL(file);
    activeUrlRef.current = url;
    if (prevUrl) {
      setTimeout(() => URL.revokeObjectURL(prevUrl), 1000);
    }
    const baseName = (file.name || 'photo').replace(/\.[^/.]+$/, '');
    setImageName(baseName || 'photo');
    setImageSrc(url);
    setZoom(1);
    setIsComparing(false);
    setPresetThumbs([]);
  }, []);

  // Decode uploaded image & build fast high-DPI preview buffer + preset thumbnails
  useEffect(() => {
    if (!imageSrc) {
      sourceImgRef.current = null;
      previewSourceDataRef.current = null;
      originalPreviewDataRef.current = null;
      setNaturalDims(null);
      setPresetThumbs([]);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.onload = async () => {
      if (cancelled) return;
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (w <= 0 || h <= 0) return;

      sourceImgRef.current = img;
      setNaturalDims({ width: w, height: h });

      // High-detail interactive preview buffer (up to 1150px longest edge) via stepped downscaling
      const maxPreviewDim = 1150;
      const scale = Math.min(1, maxPreviewDim / Math.max(w, h));
      const pw = Math.max(1, Math.round(w * scale));
      const ph = Math.max(1, Math.round(h * scale));

      const offCanvas = document.createElement('canvas');
      drawSteppedHighQuality(img, offCanvas, pw, ph);
      const offCtx = offCanvas.getContext('2d', { willReadFrequently: true });
      if (!offCtx || cancelled) return;

      const imgData = offCtx.getImageData(0, 0, pw, ph);
      previewSourceDataRef.current = imgData;
      originalPreviewDataRef.current = new ImageData(
        new Uint8ClampedArray(imgData.data),
        pw,
        ph
      );

      // Paint initial preview immediately
      const displayCanvas = previewCanvasRef.current;
      if (displayCanvas) {
        displayCanvas.width = pw;
        displayCanvas.height = ph;
        const dCtx = displayCanvas.getContext('2d');
        dCtx?.putImageData(imgData, 0, 0);
      }

      // Generate live thumbnails for all curated filter presets (120px)
      const thumbScale = Math.min(1, 120 / Math.max(w, h));
      const tw = Math.max(24, Math.round(w * thumbScale));
      const th = Math.max(24, Math.round(h * thumbScale));
      const thumbSrcCanvas = document.createElement('canvas');
      drawSteppedHighQuality(img, thumbSrcCanvas, tw, th);
      const tCtx = thumbSrcCanvas.getContext('2d', { willReadFrequently: true });
      if (!tCtx || cancelled) return;
      const thumbSrcData = tCtx.getImageData(0, 0, tw, th);

      const generated: PresetThumb[] = [];
      for (const preset of PHOTO_FILTER_PRESETS) {
        if (cancelled) return;
        const outData = await processImageDataWithFilters(thumbSrcData, {
          ...DEFAULT_PHOTO_FILTER_SETTINGS,
          presetId: preset.id,
          presetIntensity: 100,
        });
        if (cancelled) return;
        tCtx.putImageData(outData, 0, 0);
        generated.push({ id: preset.id, url: thumbSrcCanvas.toDataURL('image/jpeg', 0.88) });
      }
      if (!cancelled) {
        setPresetThumbs(generated);
      }
    };
    img.src = imageSrc;

    return () => {
      cancelled = true;
    };
  }, [imageSrc]);

  // Live preview render pipeline whenever settings or compare mode change
  useEffect(() => {
    const srcData = previewSourceDataRef.current;
    const canvas = previewCanvasRef.current;
    if (!srcData || !canvas) return;

    if (isComparing && originalPreviewDataRef.current) {
      if (canvas.width !== srcData.width) canvas.width = srcData.width;
      if (canvas.height !== srcData.height) canvas.height = srcData.height;
      const ctx = canvas.getContext('2d');
      ctx?.putImageData(originalPreviewDataRef.current, 0, 0);
      return;
    }

    renderJobRef.current.cancelled = true;
    const job = { cancelled: false };
    renderJobRef.current = job;

    const timer = setTimeout(async () => {
      if (job.cancelled) return;
      const processed = await processImageDataWithFilters(srcData, settings, {
        asyncYield: false,
        signal: job,
      });
      if (job.cancelled || !previewCanvasRef.current) return;
      const target = previewCanvasRef.current;
      if (target.width !== processed.width) target.width = processed.width;
      if (target.height !== processed.height) target.height = processed.height;
      const ctx = target.getContext('2d');
      ctx?.putImageData(processed, 0, 0);
    }, 18);

    return () => {
      job.cancelled = true;
      clearTimeout(timer);
    };
  }, [settings, isComparing, naturalDims]);

  const renderUltraHdBlob = async (
    targetFormat: ExportFormat
  ): Promise<{ blob: Blob; filename: string } | null> => {
    const img = sourceImgRef.current;
    if (!img) return null;

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (natW <= 0 || natH <= 0) return null;

    // Preserve 100% native Ultra HD pixels (only clamp extreme >64MP browser allocation edge cases)
    const MAX_CANVAS_PIXELS = 64_000_000;
    const totalPixels = natW * natH;
    const ratio = totalPixels > MAX_CANVAS_PIXELS ? Math.sqrt(MAX_CANVAS_PIXELS / totalPixels) : 1;
    const outW = Math.max(1, Math.round(natW * ratio));
    const outH = Math.max(1, Math.round(natH * ratio));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const ctx = outCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (outFormatNeedsOpaqueBg(targetFormat)) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, outW, outH);
    }
    ctx.drawImage(img, 0, 0, outW, outH);

    const srcData = ctx.getImageData(0, 0, outW, outH);
    const shouldYield = outW * outH > 2_000_000;
    const processed = await processImageDataWithFilters(srcData, settings, {
      asyncYield: shouldYield,
      onProgress: (pct) => setExportProgress(pct),
    });
    ctx.putImageData(processed, 0, 0);

    const ext = targetFormat === 'image/png' ? 'png' : targetFormat === 'image/webp' ? 'webp' : 'jpg';
    const suffix = settings.isUltraHD ? 'ultra-hd' : 'hd';
    const filename = `${imageName}-${suffix}.${ext}`;

    const blob = await new Promise<Blob | null>((resolve) => {
      outCanvas.toBlob((b) => resolve(b), targetFormat, 1.0);
    });
    if (!blob) return null;
    return { blob, filename };
  };

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleDirectDownload = async () => {
    if (isExporting || !sourceImgRef.current) return;
    setIsExporting(true);
    setExportProgress(5);
    try {
      const result = await renderUltraHdBlob(exportFormat);
      if (!result) return;
      triggerBlobDownload(result.blob, result.filename);
    } finally {
      setIsExporting(false);
      setExportProgress(0);
    }
  };

  const handleFinishComplete = async (onComplete: () => void) => {
    if (isExporting || !sourceImgRef.current) {
      onComplete();
      return;
    }
    setIsExporting(true);
    setExportProgress(5);
    try {
      const result = await renderUltraHdBlob(exportFormat);
      if (result) {
        const prevUrl = lastDownloadUrlRef.current;
        const url = URL.createObjectURL(result.blob);
        lastDownloadUrlRef.current = url;
        setDownloadUrl(url);
        setDownloadFileName(result.filename);
        if (prevUrl) {
          setTimeout(() => URL.revokeObjectURL(prevUrl), 1500);
        }
      }
      onComplete();
    } finally {
      setIsExporting(false);
      setExportProgress(0);
    }
  };

  const applyAutoBeautify = () => {
    setSettings((prev) => ({
      ...prev,
      isUltraHD: true,
      skinSmooth: Math.max(prev.skinSmooth, 46),
      faceGlow: Math.max(prev.faceGlow, 34),
      toneBalance: Math.max(prev.toneBalance, 30),
      sharpness: Math.max(prev.sharpness, 24),
      shadows: prev.shadows === 0 ? 12 : prev.shadows,
    }));
  };

  const isBeautifyActive =
    settings.skinSmooth > 0 || settings.faceGlow > 0 || settings.toneBalance > 0;

  const hasAnyModification =
    settings.presetId !== 'none' ||
    settings.isUltraHD ||
    isBeautifyActive ||
    settings.sharpness !== 0 ||
    settings.clarity !== 0 ||
    settings.brightness !== 0 ||
    settings.contrast !== 0 ||
    settings.saturation !== 0 ||
    settings.vibrance !== 0 ||
    settings.warmth !== 0 ||
    settings.shadows !== 0 ||
    settings.highlights !== 0 ||
    settings.vignette !== 0;

  const resetAllSettings = () => {
    setSettings(DEFAULT_PHOTO_FILTER_SETTINGS);
  };

  const updateSetting = <K extends keyof PhotoFilterSettings>(
    key: K,
    val: PhotoFilterSettings[K]
  ) => {
    setSettings((prev) => ({ ...prev, [key]: val }));
  };

  const handlePreviewWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      setZoom((z) => Math.max(0.1, Math.min(5, Number((z + delta).toFixed(2)))));
    }
  };

  const previewDimsStyle = (() => {
    if (!naturalDims) return undefined;
    const isDesktop = typeof window !== 'undefined' ? window.innerWidth >= 1024 : true;
    const maxW =
      typeof window !== 'undefined'
        ? isDesktop
          ? Math.max(320, Math.min(820, window.innerWidth - 420))
          : Math.max(240, window.innerWidth - 40)
        : 640;
    const maxH =
      typeof window !== 'undefined'
        ? isDesktop
          ? Math.max(280, Math.min(600, window.innerHeight * 0.66))
          : Math.max(200, Math.round(window.innerHeight * 0.35))
        : 440;
    const baseScale = Math.min(maxW / naturalDims.width, maxH / naturalDims.height);
    const targetW = Math.max(40, Math.round(naturalDims.width * baseScale * zoom));
    const targetH = Math.max(40, Math.round(naturalDims.height * baseScale * zoom));
    return {
      width: `${targetW}px`,
      height: `${targetH}px`,
    };
  })();

  return (
    <ToolLayout
      title="Photo Filters & Beautify Studio"
      description="Apply studio-grade photo filters, AI skin beautification, and Ultra HD sharpening at full native resolution."
      toolId="photo-filters"
      acceptedFileTypes={['image/*']}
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
            setImageSrc(null);
            return;
          }
          const targetFile = Array.isArray(file) ? file[0] : file;
          if (targetFile) {
            loadImageFile(targetFile);
          }
        }, [file]);

        if (!imageSrc) return null;

        return (
          <div className="flex flex-col lg:flex-row w-full lg:h-full bg-gray-50 lg:overflow-hidden">
            {/* Hidden file input for changing photo inside studio */}
            <input
              ref={changePhotoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onClick={(e) => {
                (e.target as HTMLInputElement).value = '';
              }}
              onChange={(e) => {
                const nextFile = e.target.files?.[0];
                if (nextFile) loadImageFile(nextFile);
              }}
            />

            {/* --- LEFT / TOP PREVIEW WORKSPACE --- */}
            <main className="flex-1 min-h-[300px] lg:min-h-0 relative bg-[#e5e7eb] flex flex-col lg:h-full lg:overflow-hidden order-1 lg:order-1">
              {/* Top Floating Responsive Controls */}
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

                  {/* Compare Original & Quick Change Photo */}
                  <div className="flex items-center gap-1.5 pl-1 sm:pl-2 border-l border-gray-300">
                    <button
                      type="button"
                      onClick={() => setIsComparing((v) => !v)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 transition-colors select-none ${
                        isComparing
                          ? 'bg-gray-900 text-white'
                          : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                      }`}
                      title="Toggle Original vs Edited comparison"
                    >
                      <Eye className="w-3 h-3" /> {isComparing ? 'Original' : 'Compare'}
                    </button>

                    <button
                      type="button"
                      onClick={() => changePhotoInputRef.current?.click()}
                      className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-gray-100 hover:bg-gray-200 text-gray-700 flex items-center gap-1 transition-colors"
                      title="Upload another photo"
                    >
                      <Upload className="w-3 h-3" /> Change
                    </button>
                  </div>
                </div>
              </div>

              {/* Live Canvas Preview Area */}
              <div
                ref={scrollContainerRef}
                onWheel={handlePreviewWheel}
                className="flex-1 w-full overflow-auto p-2 sm:p-3 min-h-0 flex items-center justify-center relative"
              >
                <div className="min-h-full flex flex-col items-center justify-center m-auto w-max min-w-full">
                  <div
                    className="relative bg-white shadow-2xl rounded-sm overflow-hidden border border-gray-300 transition-opacity duration-150"
                    style={previewDimsStyle}
                  >
                    <canvas
                      ref={previewCanvasRef}
                      className="block w-full h-full object-contain"
                      style={{ imageRendering: 'auto' }}
                    />
                    {isComparing && (
                      <div className="absolute top-3 left-3 px-2.5 py-1 bg-black/75 text-white text-[10px] font-bold rounded-full backdrop-blur-xs uppercase tracking-wider">
                        Original Photo
                      </div>
                    )}
                    {!isComparing && settings.isUltraHD && (
                      <div className="absolute top-3 left-3 px-2.5 py-1 bg-[#F97316]/90 text-white text-[10px] font-bold rounded-full shadow-sm uppercase tracking-wider flex items-center gap-1">
                        <Sparkles className="w-3 h-3" /> Ultra HD
                      </div>
                    )}
                  </div>

                  {naturalDims && (
                    <div className="mt-2.5 text-[11px] font-bold text-gray-600 bg-white/85 px-3 py-1 rounded-full border border-gray-200 shadow-xs">
                      Native Quality: {naturalDims.width} × {naturalDims.height} px
                      {Math.max(naturalDims.width, naturalDims.height) >= 2160 ? ' • 4K/Ultra HD Ready' : ''}
                    </div>
                  )}
                </div>

                {isExporting && (
                  <div className="absolute inset-0 bg-black/45 backdrop-blur-xs z-40 flex items-center justify-center p-4">
                    <div className="bg-white rounded-xl p-4 shadow-xl border border-gray-200 max-w-xs w-full text-center space-y-2.5">
                      <Loader2 className="w-8 h-8 animate-spin text-[#F97316] mx-auto" />
                      <div className="text-sm font-extrabold text-gray-900">
                        Rendering Ultra HD Photo...
                      </div>
                      <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#F97316] transition-all duration-150"
                          style={{ width: `${Math.max(8, exportProgress)}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-gray-500">
                        Processing full {naturalDims ? `${naturalDims.width}×${naturalDims.height}` : ''} resolution
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </main>

            {/* --- RIGHT / BOTTOM STUDIO CONTROLS SIDEBAR --- */}
            <aside className="w-full lg:w-[320px] xl:w-[340px] bg-white border-t lg:border-t-0 lg:border-l border-gray-200 flex flex-col h-auto lg:h-full z-10 shadow-lg order-2 lg:order-2 shrink-0 min-h-0 lg:overflow-hidden">
              {/* Studio Tabs */}
              <div className="p-2.5 border-b border-gray-200 bg-gray-50/70 shrink-0">
                <div className="grid grid-cols-3 gap-1.5 bg-gray-200/70 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setActiveTab('filters')}
                    className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                      activeTab === 'filters'
                        ? 'bg-white text-[#F97316] shadow-xs'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    <Palette className="w-3.5 h-3.5" /> Filters
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('beautify')}
                    className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                      activeTab === 'beautify'
                        ? 'bg-white text-[#F97316] shadow-xs'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Beautify
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('adjust')}
                    className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                      activeTab === 'adjust'
                        ? 'bg-white text-[#F97316] shadow-xs'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    <Sliders className="w-3.5 h-3.5" /> Adjust
                  </button>
                </div>
              </div>

              {/* Scrollable Tab Body */}
              <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-4 pb-8 space-y-5">
                {/* Quick Ultra HD + Auto Beautify Banner (Always reachable) */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => updateSetting('isUltraHD', !settings.isUltraHD)}
                    className={`p-2.5 rounded-xl border text-left transition-all flex items-center justify-between ${
                      settings.isUltraHD
                        ? 'border-[#F97316] bg-[#F97316]/8 ring-1 ring-[#F97316]'
                        : 'border-gray-200 bg-gray-50 hover:border-gray-300'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-extrabold text-gray-900 flex items-center gap-1">
                        <Sparkles className={`w-3.5 h-3.5 ${settings.isUltraHD ? 'text-[#F97316]' : 'text-gray-500'}`} />
                        Ultra HD
                      </div>
                      <div className="text-[10px] text-gray-500">Crisp 4K Detail</div>
                    </div>
                    <div
                      className={`w-4 h-4 rounded-full flex items-center justify-center ${
                        settings.isUltraHD ? 'bg-[#F97316] text-white' : 'bg-gray-200'
                      }`}
                    >
                      {settings.isUltraHD && <Check className="w-2.5 h-2.5" />}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={applyAutoBeautify}
                    className={`p-2.5 rounded-xl border text-left transition-all flex items-center justify-between ${
                      isBeautifyActive
                        ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500'
                        : 'border-gray-200 bg-gray-50 hover:border-gray-300'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-extrabold text-gray-900 flex items-center gap-1">
                        <Wand2 className={`w-3.5 h-3.5 ${isBeautifyActive ? 'text-emerald-600' : 'text-gray-500'}`} />
                        Beautify
                      </div>
                      <div className="text-[10px] text-gray-500">Auto Portrait</div>
                    </div>
                    <div
                      className={`w-4 h-4 rounded-full flex items-center justify-center ${
                        isBeautifyActive ? 'bg-emerald-600 text-white' : 'bg-gray-200'
                      }`}
                    >
                      {isBeautifyActive && <Check className="w-2.5 h-2.5" />}
                    </div>
                  </button>
                </div>

                {/* TAB 1: STUDIO PRESET FILTERS */}
                {activeTab === 'filters' && (
                  <div className="space-y-4">
                    {settings.presetId !== 'none' && (
                      <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl space-y-1.5">
                        <div className="flex justify-between text-xs font-bold text-gray-700">
                          <span>Filter Strength</span>
                          <span className="text-[#F97316] tabular-nums">{settings.presetIntensity}%</span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="100"
                          value={settings.presetIntensity}
                          onChange={(e) => updateSetting('presetIntensity', Number(e.target.value))}
                          className="w-full h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-2.5">
                      {PHOTO_FILTER_PRESETS.map((preset) => {
                        const thumb = presetThumbs.find((t) => t.id === preset.id)?.url;
                        const active = settings.presetId === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => updateSetting('presetId', preset.id)}
                            className={`group rounded-xl overflow-hidden border text-center transition-all bg-white ${
                              active
                                ? 'border-[#F97316] ring-2 ring-[#F97316]/40 shadow-sm'
                                : 'border-gray-200 hover:border-gray-300'
                            }`}
                          >
                            <div className="aspect-square w-full bg-gray-100 relative overflow-hidden">
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={preset.name}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full animate-pulse bg-gray-200" />
                              )}
                              {preset.badge && (
                                <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded-md text-[8px] font-extrabold bg-black/65 text-white uppercase">
                                  {preset.badge}
                                </span>
                              )}
                            </div>
                            <div
                              className={`py-1.5 px-1 text-[10px] font-bold truncate ${
                                active ? 'text-[#F97316] bg-[#F97316]/5' : 'text-gray-700'
                              }`}
                            >
                              {preset.name}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* TAB 2: PORTRAIT BEAUTIFY & ULTRA HD CLARITY */}
                {activeTab === 'beautify' && (
                  <div className="space-y-4">
                    <div className="p-3.5 bg-orange-50/70 border border-orange-200/80 rounded-xl space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-xs font-extrabold text-gray-900">One-Tap Face Beautify</div>
                          <p className="text-[10px] text-gray-600 mt-0.5">
                            Smooths skin gently while keeping eyes, eyebrows, hair &amp; details razor sharp.
                          </p>
                        </div>
                      </div>
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={applyAutoBeautify}
                          className="flex-1 py-1.5 px-3 bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-bold rounded-lg transition-colors"
                        >
                          Auto Beautify
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSettings((prev) => ({
                              ...prev,
                              skinSmooth: 0,
                              faceGlow: 0,
                              toneBalance: 0,
                            }))
                          }
                          className="py-1.5 px-3 bg-white border border-gray-200 hover:bg-gray-100 text-gray-700 text-xs font-bold rounded-lg transition-colors"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    <SliderControl
                      label="Skin Smoothness"
                      value={settings.skinSmooth}
                      min={0}
                      max={100}
                      unit="%"
                      onChange={(v) => updateSetting('skinSmooth', v)}
                    />
                    <SliderControl
                      label="Face Glow / Brighten"
                      value={settings.faceGlow}
                      min={0}
                      max={100}
                      unit="%"
                      onChange={(v) => updateSetting('faceGlow', v)}
                    />
                    <SliderControl
                      label="Skin Tone Balance"
                      value={settings.toneBalance}
                      min={0}
                      max={100}
                      unit="%"
                      onChange={(v) => updateSetting('toneBalance', v)}
                    />

                    <div className="pt-3 border-t border-gray-200 space-y-4">
                      <div className="text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                        Ultra HD Detail &amp; Clarity
                      </div>
                      <SliderControl
                        label="HD Sharpness"
                        value={settings.sharpness}
                        min={0}
                        max={100}
                        unit="%"
                        onChange={(v) => updateSetting('sharpness', v)}
                      />
                      <SliderControl
                        label="Local Clarity"
                        value={settings.clarity}
                        min={0}
                        max={100}
                        unit="%"
                        onChange={(v) => updateSetting('clarity', v)}
                      />
                    </div>
                  </div>
                )}

                {/* TAB 3: MANUAL PRO COLOR & TONE ADJUSTMENTS */}
                {activeTab === 'adjust' && (
                  <div className="space-y-4">
                    <SliderControl
                      label="Brightness"
                      value={settings.brightness}
                      min={-50}
                      max={50}
                      onChange={(v) => updateSetting('brightness', v)}
                    />
                    <SliderControl
                      label="Contrast"
                      value={settings.contrast}
                      min={-50}
                      max={50}
                      onChange={(v) => updateSetting('contrast', v)}
                    />
                    <SliderControl
                      label="Saturation"
                      value={settings.saturation}
                      min={-100}
                      max={100}
                      onChange={(v) => updateSetting('saturation', v)}
                    />
                    <SliderControl
                      label="Vibrance (Skin-Safe)"
                      value={settings.vibrance}
                      min={-50}
                      max={100}
                      onChange={(v) => updateSetting('vibrance', v)}
                    />
                    <SliderControl
                      label="Warmth"
                      value={settings.warmth}
                      min={-50}
                      max={50}
                      onChange={(v) => updateSetting('warmth', v)}
                    />
                    <SliderControl
                      label="Shadows Lift"
                      value={settings.shadows}
                      min={-50}
                      max={100}
                      onChange={(v) => updateSetting('shadows', v)}
                    />
                    <SliderControl
                      label="Highlights"
                      value={settings.highlights}
                      min={-50}
                      max={50}
                      onChange={(v) => updateSetting('highlights', v)}
                    />
                    <SliderControl
                      label="Vignette"
                      value={settings.vignette}
                      min={0}
                      max={100}
                      unit="%"
                      onChange={(v) => updateSetting('vignette', v)}
                    />
                  </div>
                )}

                {hasAnyModification && (
                  <button
                    type="button"
                    onClick={resetAllSettings}
                    className="w-full py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl transition-colors flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset All Filters &amp; Edits
                  </button>
                )}
              </div>

              {/* Sticky Ultra HD Export Footer */}
              <div className="p-3 sm:p-4 bg-white border-t border-gray-200 space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-gray-600 uppercase">HD Format</span>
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
                    onClick={handleDirectDownload}
                    disabled={isExporting || !naturalDims}
                    className="flex-1 py-2.5 px-4 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-xl font-bold text-xs sm:text-sm transition-colors flex items-center justify-center gap-2 shadow-md shadow-[#F97316]/20 disabled:opacity-50"
                  >
                    {isExporting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Rendering Ultra HD...
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4" /> Download Ultra HD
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

function outFormatNeedsOpaqueBg(format: ExportFormat): boolean {
  return format === 'image/jpeg';
}

function SliderControl({
  label,
  value,
  min,
  max,
  unit = '',
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  onChange: (val: number) => void;
}) {
  const displayVal = value > 0 && min < 0 ? `+${value}` : `${value}`;
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-xs font-bold text-gray-700">
        <span>{label}</span>
        <span className="text-[#F97316] tabular-nums">
          {displayVal}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-[#F97316]"
      />
    </div>
  );
}
