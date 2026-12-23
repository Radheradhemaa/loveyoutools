import { useEffect, useMemo, useState } from 'react';
import ReactCrop, { type Crop, type PixelCrop, centerCrop, makeAspectCrop } from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';
import {
  RotateCcw,
  RotateCw,
  FlipHorizontal2,
  FlipVertical2,
  X,
  Check,
  RefreshCw,
  Crop as CropIcon,
  ZoomIn,
} from 'lucide-react';
import type { CropRect, SheetPhoto } from './types';

interface ImageEditModalProps {
  photo: SheetPhoto;
  defaultAspect?: number;
  onSave: (updated: SheetPhoto) => void;
  onClose: () => void;
}

const ASPECT_OPTIONS: Array<{ id: string; label: string; value: number | undefined }> = [
  { id: 'free', label: 'Free', value: undefined },
  { id: 'passport', label: '35:45 Passport', value: 35 / 45 },
  { id: 'square', label: '1:1 Square', value: 1 },
  { id: 'portrait-34', label: '3:4', value: 3 / 4 },
  { id: 'landscape-43', label: '4:3', value: 4 / 3 },
  { id: 'landscape-169', label: '16:9', value: 16 / 9 },
];

export default function ImageEditModal({ photo, defaultAspect, onSave, onClose }: ImageEditModalProps) {
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(photo.rotation);
  const [flipX, setFlipX] = useState(photo.flipX);
  const [flipY, setFlipY] = useState(photo.flipY);
  const [zoom, setZoom] = useState(photo.zoom);
  const [offsetX, setOffsetX] = useState(photo.offsetX);
  const [offsetY, setOffsetY] = useState(photo.offsetY);
  const [copies, setCopies] = useState(photo.copies);
  const [aspect, setAspect] = useState<number | undefined>(defaultAspect);
  const [crop, setCrop] = useState<Crop | undefined>(() =>
    photo.crop
      ? {
          unit: '%',
          x: photo.crop.x * 100,
          y: photo.crop.y * 100,
          width: photo.crop.w * 100,
          height: photo.crop.h * 100,
        }
      : undefined
  );
  const [rotatedPreviewUrl, setRotatedPreviewUrl] = useState<string>(photo.src);
  const [previewDims, setPreviewDims] = useState<{ w: number; h: number }>({
    w: photo.naturalWidth,
    h: photo.naturalHeight,
  });

  // Render rotated+flipped preview image so ReactCrop maps 1:1 to buildTransformedSourceCanvas
  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!active) return;
      const isQuarter = rotation === 90 || rotation === 270;
      const natW = img.naturalWidth || 1;
      const natH = img.naturalHeight || 1;
      const maxDim = 1200;
      const scale = Math.min(1, maxDim / Math.max(natW, natH));
      const dw = Math.max(1, Math.round(natW * scale));
      const dh = Math.max(1, Math.round(natH * scale));
      const cw = isQuarter ? dh : dw;
      const ch = isQuarter ? dw : dh;
      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.translate(cw / 2, ch / 2);
        ctx.rotate((rotation * Math.PI) / 180);
        ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
        ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
      }
      canvas.toBlob(
        (blob) => {
          if (!active || !blob) return;
          createdUrl = URL.createObjectURL(blob);
          setRotatedPreviewUrl(createdUrl);
          setPreviewDims({ w: cw, h: ch });
        },
        'image/jpeg',
        0.92
      );
    };
    img.src = photo.src;
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [photo.src, rotation, flipX, flipY]);

  const activeAspectId = useMemo(() => {
    if (aspect === undefined) return 'free';
    const found = ASPECT_OPTIONS.find((opt) => opt.value !== undefined && Math.abs(opt.value - aspect) < 0.01);
    return found?.id || 'custom';
  }, [aspect]);

  const handleSelectAspect = (nextAspect: number | undefined) => {
    setAspect(nextAspect);
    if (nextAspect !== undefined && previewDims.w > 0 && previewDims.h > 0) {
      const next = centerCrop(
        makeAspectCrop({ unit: '%', width: 85 }, nextAspect, previewDims.w, previewDims.h),
        previewDims.w,
        previewDims.h
      );
      setCrop(next);
    }
  };

  const handleRotate = (delta: 90 | -90) => {
    setRotation((prev) => (((prev + delta + 360) % 360) as 0 | 90 | 180 | 270));
    setCrop(undefined);
  };

  const handleReset = () => {
    setRotation(0);
    setFlipX(false);
    setFlipY(false);
    setZoom(1);
    setOffsetX(0);
    setOffsetY(0);
    setCrop(undefined);
    setAspect(undefined);
  };

  const handleSave = () => {
    let cropRect: CropRect | null = null;
    if (crop && crop.width > 1 && crop.height > 1) {
      if (crop.unit === '%') {
        cropRect = {
          x: Math.max(0, Math.min(0.98, crop.x / 100)),
          y: Math.max(0, Math.min(0.98, crop.y / 100)),
          w: Math.max(0.02, Math.min(1, crop.width / 100)),
          h: Math.max(0.02, Math.min(1, crop.height / 100)),
        };
      } else {
        const px = crop as PixelCrop;
        const w = Math.max(1, previewDims.w);
        const h = Math.max(1, previewDims.h);
        cropRect = {
          x: Math.max(0, Math.min(0.98, px.x / w)),
          y: Math.max(0, Math.min(0.98, px.y / h)),
          w: Math.max(0.02, Math.min(1, px.width / w)),
          h: Math.max(0.02, Math.min(1, px.height / h)),
        };
      }
      if (cropRect.x < 0.005 && cropRect.y < 0.005 && cropRect.w > 0.99 && cropRect.h > 0.99) {
        cropRect = null;
      }
    }

    onSave({
      ...photo,
      rotation,
      flipX,
      flipY,
      zoom,
      offsetX,
      offsetY,
      crop: cropRect,
      copies: Math.max(1, Math.min(50, Math.floor(copies || 1))),
    });
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Edit ${photo.name}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[94dvh] bg-surface border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-6 py-3 sm:py-4 border-b border-border flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-text-primary flex items-center gap-2 truncate">
              <CropIcon className="w-4 h-4 text-accent shrink-0" />
              <span className="truncate">Crop, Rotate & Resize</span>
            </h2>
            <p className="text-xs text-text-muted truncate">{photo.name}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-bg-secondary hover:bg-border flex items-center justify-center text-text-secondary transition-colors shrink-0"
            aria-label="Close editor"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-8 bg-bg-secondary/70 p-3 sm:p-5 flex items-center justify-center min-h-[260px] max-h-[55dvh] lg:max-h-none overflow-auto">
            <ReactCrop
              crop={crop}
              onChange={(_, percentCrop) => setCrop(percentCrop)}
              aspect={aspect}
              className="max-h-full"
            >
              <img
                src={rotatedPreviewUrl}
                alt={photo.name}
                className="max-h-[48dvh] lg:max-h-[60dvh] w-auto object-contain rounded-lg shadow-sm"
                draggable={false}
              />
            </ReactCrop>
          </div>

          <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-border p-4 sm:p-5 space-y-5 bg-surface">
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-text-muted">Rotate & Flip</div>
              <div className="grid grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => handleRotate(-90)}
                  className="flex flex-col items-center justify-center gap-1 py-2.5 rounded-xl bg-bg-secondary hover:bg-border text-text-primary text-[11px] font-semibold transition-colors"
                  title="Rotate 90° left"
                >
                  <RotateCcw className="w-4 h-4" />
                  -90°
                </button>
                <button
                  type="button"
                  onClick={() => handleRotate(90)}
                  className="flex flex-col items-center justify-center gap-1 py-2.5 rounded-xl bg-bg-secondary hover:bg-border text-text-primary text-[11px] font-semibold transition-colors"
                  title="Rotate 90° right"
                >
                  <RotateCw className="w-4 h-4" />
                  +90°
                </button>
                <button
                  type="button"
                  onClick={() => setFlipX((v) => !v)}
                  className={`flex flex-col items-center justify-center gap-1 py-2.5 rounded-xl text-[11px] font-semibold transition-colors ${
                    flipX ? 'bg-accent text-white' : 'bg-bg-secondary hover:bg-border text-text-primary'
                  }`}
                  title="Flip horizontal"
                >
                  <FlipHorizontal2 className="w-4 h-4" />
                  Flip H
                </button>
                <button
                  type="button"
                  onClick={() => setFlipY((v) => !v)}
                  className={`flex flex-col items-center justify-center gap-1 py-2.5 rounded-xl text-[11px] font-semibold transition-colors ${
                    flipY ? 'bg-accent text-white' : 'bg-bg-secondary hover:bg-border text-text-primary'
                  }`}
                  title="Flip vertical"
                >
                  <FlipVertical2 className="w-4 h-4" />
                  Flip V
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-text-muted">Crop Ratio</span>
                {crop && (
                  <button
                    type="button"
                    onClick={() => setCrop(undefined)}
                    className="text-[11px] font-semibold text-accent hover:underline"
                  >
                    Clear crop
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ASPECT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectAspect(opt.value)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      activeAspectId === opt.id
                        ? 'bg-accent text-white border-accent'
                        : 'bg-bg-secondary text-text-secondary border-border hover:border-accent/50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
                <ZoomIn className="w-3.5 h-3.5" /> Resize & Position in Slot
              </div>
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-text-secondary font-medium">Zoom / Scale</span>
                  <span className="font-mono font-bold text-text-primary">{Math.round(zoom * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.5}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-text-secondary">Shift X</span>
                    <span className="font-mono">{Math.round(offsetX * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={offsetX}
                    onChange={(e) => setOffsetX(Number(e.target.value))}
                    className="w-full accent-[var(--color-accent)]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-text-secondary">Shift Y</span>
                    <span className="font-mono">{Math.round(offsetY * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={offsetY}
                    onChange={(e) => setOffsetY(Number(e.target.value))}
                    className="w-full accent-[var(--color-accent)]"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="edit-photo-copies" className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  Copies on Sheet
                </label>
                <span className="text-xs font-mono text-text-secondary">1–50</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCopies((c) => Math.max(1, c - 1))}
                  className="w-9 h-9 rounded-lg bg-bg-secondary hover:bg-border font-bold text-text-primary"
                >
                  −
                </button>
                <input
                  id="edit-photo-copies"
                  type="number"
                  min={1}
                  max={50}
                  value={copies}
                  onChange={(e) => setCopies(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                  className="fi flex-1 text-center font-mono py-1.5"
                />
                <button
                  type="button"
                  onClick={() => setCopies((c) => Math.min(50, c + 1))}
                  className="w-9 h-9 rounded-lg bg-bg-secondary hover:bg-border font-bold text-text-primary"
                >
                  +
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={handleReset}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl border border-border text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-bg-secondary transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Reset All Edits
            </button>
          </div>
        </div>

        <div className="px-4 sm:px-6 py-3 border-t border-border flex items-center justify-end gap-2.5 shrink-0 bg-surface">
          <button type="button" onClick={onClose} className="btn bs text-sm py-2 px-4">
            Cancel
          </button>
          <button type="button" onClick={handleSave} className="btn bp text-sm py-2 px-5 gap-1.5">
            <Check className="w-4 h-4" /> Apply Changes
          </button>
        </div>
      </div>
    </div>
  );
}
