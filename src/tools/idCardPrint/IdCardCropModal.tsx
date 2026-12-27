import { useEffect, useRef, useState } from 'react';
import ReactCrop, { type Crop, type PixelCrop, centerCrop, makeAspectCrop } from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';
import {
  RotateCcw,
  RotateCw,
  FlipHorizontal2,
  X,
  Check,
  RefreshCw,
  Crop as CropIcon,
  Maximize2,
  ZoomIn,
  ZoomOut,
  Move,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Scissors,
} from 'lucide-react';
import { trimCardRegion } from './autoExtract';
import {
  CR80_HEIGHT_MM,
  CR80_WIDTH_MM,
  type CardSideImage,
  type CropRect,
  type FrameAdjustDefaults,
  type FrameFitMode,
} from './types';

const FALLBACK_FRAME_ADJUST: FrameAdjustDefaults = {
  fitMode: 'cover',
  zoom: 1,
  panX: 0,
  panY: 0,
  stretchX: 1,
  stretchY: 1,
};

interface IdCardCropModalProps {
  sideLabel: string;
  image: CardSideImage;
  initialTab?: 'crop' | 'frame';
  defaultFrameAdjust?: FrameAdjustDefaults;
  onSave: (updated: CardSideImage) => void;
  onClose: () => void;
}

const CARD_ASPECT = CR80_WIDTH_MM / CR80_HEIGHT_MM;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export default function IdCardCropModal({
  sideLabel,
  image,
  initialTab = 'frame',
  defaultFrameAdjust = FALLBACK_FRAME_ADJUST,
  onSave,
  onClose,
}: IdCardCropModalProps) {
  const [tab, setTab] = useState<'crop' | 'frame'>(initialTab);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(image.rotation);
  const [flipX, setFlipX] = useState(image.flipX);
  const [brightness, setBrightness] = useState(image.brightness);
  const [contrast, setContrast] = useState(image.contrast);
  const [lockRatio, setLockRatio] = useState(false);

  // Frame adjustment states
  const [fitMode, setFitMode] = useState<FrameFitMode>(image.fitMode ?? defaultFrameAdjust.fitMode);
  const [zoom, setZoom] = useState<number>(image.zoom ?? defaultFrameAdjust.zoom);
  const [panX, setPanX] = useState<number>(image.panX ?? defaultFrameAdjust.panX);
  const [panY, setPanY] = useState<number>(image.panY ?? defaultFrameAdjust.panY);
  const [stretchX, setStretchX] = useState<number>(image.stretchX ?? defaultFrameAdjust.stretchX);
  const [stretchY, setStretchY] = useState<number>(image.stretchY ?? defaultFrameAdjust.stretchY);

  const [crop, setCrop] = useState<Crop | undefined>(() =>
    image.crop
      ? {
          unit: '%',
          x: image.crop.x * 100,
          y: image.crop.y * 100,
          width: image.crop.w * 100,
          height: image.crop.h * 100,
        }
      : undefined
  );

  const [previewUrl, setPreviewUrl] = useState(image.src);
  const [previewDims, setPreviewDims] = useState({ w: image.naturalWidth, h: image.naturalHeight });
  const [croppedPreviewUrl, setCroppedPreviewUrl] = useState<string>(image.src);
  const [croppedDims, setCroppedDims] = useState({ w: image.naturalWidth, h: image.naturalHeight });

  const frameRef = useRef<HTMLDivElement>(null);
  const panDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
    frameW: number;
    frameH: number;
  } | null>(null);

  // Build rotated + flipped + brightness/contrast image for cropping tab
  useEffect(() => {
    let active = true;
    let url: string | null = null;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!active) return;
      const isQuarter = rotation === 90 || rotation === 270;
      const natW = img.naturalWidth || 1;
      const natH = img.naturalHeight || 1;
      const scale = Math.min(1, 1400 / Math.max(natW, natH));
      const dw = Math.max(1, Math.round(natW * scale));
      const dh = Math.max(1, Math.round(natH * scale));
      const cw = isQuarter ? dh : dw;
      const ch = isQuarter ? dw : dh;
      const c = document.createElement('canvas');
      c.width = cw;
      c.height = ch;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.filter = `brightness(${brightness}%) contrast(${contrast}%)`;
        ctx.translate(cw / 2, ch / 2);
        ctx.rotate((rotation * Math.PI) / 180);
        ctx.scale(flipX ? -1 : 1, 1);
        ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
      }
      c.toBlob(
        (blob) => {
          if (!active || !blob) return;
          url = URL.createObjectURL(blob);
          setPreviewUrl(url);
          setPreviewDims({ w: cw, h: ch });
        },
        'image/jpeg',
        0.92
      );
    };
    img.src = image.src;
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [image.src, rotation, flipX, brightness, contrast]);

  // Build cropped preview specifically for the live CR80 Frame tab
  useEffect(() => {
    let active = true;
    let url: string | null = null;
    if (!crop || crop.width <= 1 || crop.height <= 1) {
      setCroppedPreviewUrl(previewUrl);
      setCroppedDims(previewDims);
      return;
    }

    const img = new Image();
    img.onload = () => {
      if (!active) return;
      const w = img.naturalWidth || 1;
      const h = img.naturalHeight || 1;
      let cx = 0;
      let cy = 0;
      let cw = w;
      let ch = h;
      if (crop.unit === '%') {
        cx = clamp(crop.x / 100, 0, 0.98) * w;
        cy = clamp(crop.y / 100, 0, 0.98) * h;
        cw = Math.max(1, clamp(crop.width / 100, 0.02, 1) * w);
        ch = Math.max(1, clamp(crop.height / 100, 0.02, 1) * h);
      } else {
        const px = crop as PixelCrop;
        cx = clamp(px.x, 0, w - 1);
        cy = clamp(px.y, 0, h - 1);
        cw = Math.max(1, Math.min(w - cx, px.width));
        ch = Math.max(1, Math.min(h - cy, px.height));
      }
      const out = document.createElement('canvas');
      out.width = Math.round(cw);
      out.height = Math.round(ch);
      const ctx = out.getContext('2d');
      if (ctx) ctx.drawImage(img, cx, cy, cw, ch, 0, 0, out.width, out.height);
      out.toBlob(
        (blob) => {
          if (!active || !blob) return;
          url = URL.createObjectURL(blob);
          setCroppedPreviewUrl(url);
          setCroppedDims({ w: out.width, h: out.height });
        },
        'image/jpeg',
        0.92
      );
    };
    img.src = previewUrl;
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [previewUrl, previewDims, crop]);

  const handleSnapCardRatio = () => {
    setLockRatio(true);
    setCrop(
      centerCrop(
        makeAspectCrop({ unit: '%', width: 90 }, CARD_ASPECT, previewDims.w, previewDims.h),
        previewDims.w,
        previewDims.h
      )
    );
  };

  const handleAutoTrimBorders = () => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || 1;
      c.height = img.naturalHeight || 1;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0);
      const box = trimCardRegion(c, 0, 0, c.width, c.height);
      const ratio = box.w / Math.max(1, box.h);
      if (ratio >= 1.28 && ratio <= 1.92) {
        setFitMode('stretch');
        setZoom(defaultFrameAdjust.zoom);
        setPanX(defaultFrameAdjust.panX);
        setPanY(defaultFrameAdjust.panY);
        setStretchX(defaultFrameAdjust.stretchX);
        setStretchY(defaultFrameAdjust.stretchY);
      }
      setLockRatio(false);
      setCrop({
        unit: '%',
        x: (box.x / c.width) * 100,
        y: (box.y / c.height) * 100,
        width: (box.w / c.width) * 100,
        height: (box.h / c.height) * 100,
      });
    };
    img.src = previewUrl;
  };

  const handleFramePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = frameRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    panDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origPanX: panX,
      origPanY: panY,
      frameW: Math.max(1, rect.width),
      frameH: Math.max(1, rect.height),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleFramePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = panDragRef.current;
    if (!d || e.pointerId !== d.pointerId) return;
    const dxPct = ((e.clientX - d.startX) / d.frameW) * 100;
    const dyPct = ((e.clientY - d.startY) / d.frameH) * 100;
    setPanX(Number(clamp(d.origPanX + dxPct, -100, 100).toFixed(1)));
    setPanY(Number(clamp(d.origPanY + dyPct, -100, 100).toFixed(1)));
  };

  const handleFramePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = panDragRef.current;
    if (!d || e.pointerId !== d.pointerId) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    panDragRef.current = null;
  };

  const handleFrameWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.08 : -0.08;
    setZoom((z) => Number(clamp(z + step, 0.1, 5).toFixed(2)));
  };

  // Compute exact preview image size % inside CR80 frame matching renderer.ts 1:1
  const srcRatio = Math.max(0.05, croppedDims.w / Math.max(1, croppedDims.h));
  let baseWPct = 100;
  let baseHPct = 100;
  if (fitMode === 'stretch') {
    baseWPct = 100;
    baseHPct = 100;
  } else if (fitMode === 'contain') {
    if (srcRatio > CARD_ASPECT) {
      baseWPct = 100;
      baseHPct = (CARD_ASPECT / srcRatio) * 100;
    } else {
      baseHPct = 100;
      baseWPct = (srcRatio / CARD_ASPECT) * 100;
    }
  } else {
    // cover
    if (srcRatio > CARD_ASPECT) {
      baseHPct = 100;
      baseWPct = (srcRatio / CARD_ASPECT) * 100;
    } else {
      baseWPct = 100;
      baseHPct = (CARD_ASPECT / srcRatio) * 100;
    }
  }

  const handleSave = () => {
    let cropRect: CropRect | null = null;
    if (crop && crop.width > 1 && crop.height > 1) {
      if (crop.unit === '%') {
        cropRect = {
          x: clamp(crop.x / 100, 0, 0.98),
          y: clamp(crop.y / 100, 0, 0.98),
          w: clamp(crop.width / 100, 0.02, 1),
          h: clamp(crop.height / 100, 0.02, 1),
        };
      } else {
        const px = crop as PixelCrop;
        const w = Math.max(1, previewDims.w);
        const h = Math.max(1, previewDims.h);
        cropRect = {
          x: clamp(px.x / w, 0, 0.98),
          y: clamp(px.y / h, 0, 0.98),
          w: clamp(px.width / w, 0.02, 1),
          h: clamp(px.height / h, 0.02, 1),
        };
      }
      if (cropRect.x < 0.005 && cropRect.y < 0.005 && cropRect.w > 0.99 && cropRect.h > 0.99) {
        cropRect = null;
      }
    }

    onSave({
      ...image,
      rotation,
      flipX,
      brightness,
      contrast,
      crop: cropRect,
      fitMode,
      zoom,
      panX,
      panY,
      stretchX,
      stretchY,
    });
  };

  const resetAll = () => {
    setRotation(0);
    setFlipX(false);
    setBrightness(100);
    setContrast(100);
    setCrop(undefined);
    setFitMode(defaultFrameAdjust.fitMode);
    setZoom(defaultFrameAdjust.zoom);
    setPanX(defaultFrameAdjust.panX);
    setPanY(defaultFrameAdjust.panY);
    setStretchX(defaultFrameAdjust.stretchX);
    setStretchY(defaultFrameAdjust.stretchY);
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Adjust ${sideLabel}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[94dvh] bg-surface border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-6 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-text-primary flex items-center gap-2">
              <Maximize2 className="w-4 h-4 text-accent" /> Adjust {sideLabel} in Frame
            </h2>
            <p className="text-xs text-text-muted">Zoom, move, stretch to fit CR80 (85.6×54 mm), or crop edges</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg bg-bg-secondary border border-border p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setTab('frame')}
                className={`px-3 py-1 rounded-md font-bold flex items-center gap-1 transition-all ${
                  tab === 'frame' ? 'bg-accent text-white shadow-xs' : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <Move className="w-3.5 h-3.5" /> Fit & Zoom
              </button>
              <button
                type="button"
                onClick={() => setTab('crop')}
                className={`px-3 py-1 rounded-md font-bold flex items-center gap-1 transition-all ${
                  tab === 'crop' ? 'bg-accent text-white shadow-xs' : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <CropIcon className="w-3.5 h-3.5" /> Crop Edges
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-bg-secondary hover:bg-border flex items-center justify-center"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
          {/* Live Stage */}
          <div className="lg:col-span-7 bg-bg-secondary/75 p-4 sm:p-6 flex flex-col items-center justify-center gap-3 min-h-[280px]">
            {tab === 'frame' ? (
              <>
                <div
                  ref={frameRef}
                  onPointerDown={handleFramePointerDown}
                  onPointerMove={handleFramePointerMove}
                  onPointerUp={handleFramePointerUp}
                  onPointerCancel={handleFramePointerUp}
                  onWheel={handleFrameWheel}
                  className="relative w-full max-w-[460px] bg-white border-2 border-slate-900 rounded-xl overflow-hidden shadow-2xl cursor-grab active:cursor-grabbing select-none touch-none"
                  style={{ aspectRatio: `${CR80_WIDTH_MM} / ${CR80_HEIGHT_MM}` }}
                >
                  <img
                    src={croppedPreviewUrl}
                    alt={sideLabel}
                    draggable={false}
                    className="pointer-events-none max-w-none max-h-none absolute"
                    style={{
                      left: '50%',
                      top: '50%',
                      width: `${baseWPct * zoom * stretchX}%`,
                      height: `${baseHPct * zoom * stretchY}%`,
                      transform: `translate(calc(-50% + ${panX}%), calc(-50% + ${panY}%))`,
                    }}
                  />
                  {/* Subtle safe alignment crosshair */}
                  <div className="pointer-events-none absolute inset-0 border border-dashed border-sky-400/50 m-[4%] rounded-lg" />
                </div>
                <p className="text-[11px] text-text-muted text-center">
                  Drag inside the frame to move · Scroll mouse wheel to zoom in/out · Use <strong>Stretch</strong> to fill exact card edges
                </p>
              </>
            ) : (
              <ReactCrop
                crop={crop}
                onChange={(_, percent) => setCrop(percent)}
                aspect={lockRatio ? CARD_ASPECT : undefined}
              >
                <img
                  src={previewUrl}
                  alt={sideLabel}
                  className="max-h-[54dvh] w-auto object-contain rounded-lg"
                  draggable={false}
                />
              </ReactCrop>
            )}
          </div>

          {/* Right Controls */}
          <div className="lg:col-span-5 border-t lg:border-t-0 lg:border-l border-border p-4 sm:p-5 space-y-4">
            {/* Rotate & Flip */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => { setRotation((r) => ((r + 270) % 360) as 0 | 90 | 180 | 270); setCrop(undefined); }}
                className="py-2 rounded-xl bg-bg-secondary hover:bg-border text-xs font-semibold flex flex-col items-center gap-1"
              >
                <RotateCcw className="w-4 h-4" /> -90°
              </button>
              <button
                type="button"
                onClick={() => { setRotation((r) => ((r + 90) % 360) as 0 | 90 | 180 | 270); setCrop(undefined); }}
                className="py-2 rounded-xl bg-bg-secondary hover:bg-border text-xs font-semibold flex flex-col items-center gap-1"
              >
                <RotateCw className="w-4 h-4" /> +90°
              </button>
              <button
                type="button"
                onClick={() => setFlipX((v) => !v)}
                className={`py-2 rounded-xl text-xs font-semibold flex flex-col items-center gap-1 ${
                  flipX ? 'bg-accent text-white' : 'bg-bg-secondary hover:bg-border'
                }`}
              >
                <FlipHorizontal2 className="w-4 h-4" /> Flip
              </button>
            </div>

            {tab === 'frame' ? (
              <div className="space-y-3.5 text-xs">
                {/* Fit Mode: Fill / Fit / Stretch to Fit Frame */}
                <div className="space-y-1.5">
                  <label className="font-bold text-text-secondary">Frame Fit Mode</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'cover', label: 'Fill (Crop)' },
                        { id: 'contain', label: 'Fit Inside' },
                        { id: 'stretch', label: 'Stretch Fit' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setFitMode(m.id);
                          if (m.id === 'stretch') {
                            setZoom(defaultFrameAdjust.zoom);
                            setPanX(defaultFrameAdjust.panX);
                            setPanY(defaultFrameAdjust.panY);
                            setStretchX(defaultFrameAdjust.stretchX);
                            setStretchY(defaultFrameAdjust.stretchY);
                          }
                        }}
                        className={`py-2 rounded-xl border font-bold transition-all ${
                          fitMode === m.id
                            ? 'bg-accent text-white border-accent'
                            : 'bg-bg-secondary border-border hover:border-accent/50'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Zoom In / Out */}
                <div>
                  <div className="flex justify-between font-semibold mb-1">
                    <span className="text-text-secondary">Zoom In / Out</span>
                    <span className="font-mono font-bold">{Math.round(zoom * 100)}%</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Number(clamp(z - (z <= 0.5 ? 0.1 : 0.15), 0.1, 5).toFixed(2)))}
                      className="w-7 h-7 rounded-lg bg-bg-secondary border border-border flex items-center justify-center hover:border-accent"
                      aria-label="Zoom out"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="range"
                      min={0.1}
                      max={5}
                      step={0.02}
                      value={zoom}
                      onChange={(e) => setZoom(Number(e.target.value))}
                      className="flex-1 accent-[var(--color-accent)]"
                    />
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Number(clamp(z + (z < 0.5 ? 0.1 : 0.15), 0.1, 5).toFixed(2)))}
                      className="w-7 h-7 rounded-lg bg-bg-secondary border border-border flex items-center justify-center hover:border-accent"
                      aria-label="Zoom in"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Independent Stretch W / H */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex justify-between font-semibold mb-1">
                      <span className="text-text-secondary">Stretch W</span>
                      <span className="font-mono">{Math.round(stretchX * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={1.6}
                      step={0.01}
                      value={stretchX}
                      onChange={(e) => setStretchX(Number(e.target.value))}
                      className="w-full accent-[var(--color-accent)]"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between font-semibold mb-1">
                      <span className="text-text-secondary">Stretch H</span>
                      <span className="font-mono">{Math.round(stretchY * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={1.6}
                      step={0.01}
                      value={stretchY}
                      onChange={(e) => setStretchY(Number(e.target.value))}
                      className="w-full accent-[var(--color-accent)]"
                    />
                  </div>
                </div>

                {/* Position Move Arrows */}
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-bg-secondary/60 border border-border">
                  <span className="font-semibold text-text-secondary">
                    Move: <span className="font-mono text-text-primary">{Math.round(panX)}%, {Math.round(panY)}%</span>
                  </span>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => setPanX((v) => clamp(v - 2, -100, 100))} className="w-7 h-7 rounded bg-surface border border-border flex items-center justify-center hover:border-accent" title="Move left">
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => setPanX((v) => clamp(v + 2, -100, 100))} className="w-7 h-7 rounded bg-surface border border-border flex items-center justify-center hover:border-accent" title="Move right">
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => setPanY((v) => clamp(v - 2, -100, 100))} className="w-7 h-7 rounded bg-surface border border-border flex items-center justify-center hover:border-accent" title="Move up">
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => setPanY((v) => clamp(v + 2, -100, 100))} className="w-7 h-7 rounded bg-surface border border-border flex items-center justify-center hover:border-accent" title="Move down">
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => { setPanX(0); setPanY(0); }}
                      className="px-2 h-7 rounded bg-surface border border-border font-semibold hover:border-accent"
                    >
                      Center
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleAutoTrimBorders}
                  className="w-full py-2 rounded-xl bg-accent/10 text-accent border border-accent/30 hover:bg-accent/15 text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Scissors className="w-3.5 h-3.5" /> Auto-Trim White Borders
                </button>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleSnapCardRatio}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                      lockRatio ? 'bg-accent text-white border-accent' : 'bg-bg-secondary border-border'
                    }`}
                  >
                    Lock CR80 Ratio (85.6:54)
                  </button>
                  <button
                    type="button"
                    onClick={() => setLockRatio(false)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                      !lockRatio ? 'bg-accent text-white border-accent' : 'bg-bg-secondary border-border'
                    }`}
                  >
                    Free Crop
                  </button>
                </div>
              </div>
            )}

            {/* Brightness & Contrast */}
            <div className="space-y-2.5 pt-2 border-t border-border">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-semibold text-text-secondary">Brightness</span>
                  <span className="font-mono font-bold">{brightness}%</span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={140}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-semibold text-text-secondary">Contrast</span>
                  <span className="font-mono font-bold">{contrast}%</span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={150}
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={resetAll}
              className="w-full py-2 rounded-xl border border-border text-xs font-semibold text-text-secondary hover:bg-bg-secondary flex items-center justify-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Reset All Adjustments
            </button>
          </div>
        </div>

        <div className="px-4 sm:px-6 py-3 border-t border-border flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn bs text-sm py-2 px-4">Cancel</button>
          <button type="button" onClick={handleSave} className="btn bp text-sm py-2 px-5 gap-1.5">
            <Check className="w-4 h-4" /> Apply to Frame
          </button>
        </div>
      </div>
    </div>
  );
}
