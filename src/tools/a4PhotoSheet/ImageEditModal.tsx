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
  onSave: (updated: SheetPhoto) => void;
  onClose: () => void;
}

const ASPECT_OPTIONS: Array<{ id: string; label: string; value: number | undefined }> = [
  { id: 'free', label: 'Free', value: undefined },
  { id: 'passport', label: '35:45', value: 35 / 45 },
  { id: 'square', label: '1:1', value: 1 },
  { id: 'portrait-34', label: '3:4', value: 3 / 4 },
  { id: 'landscape-43', label: '4:3', value: 4 / 3 },
  { id: 'landscape-169', label: '16:9', value: 16 / 9 },
];

export default function ImageEditModal({ photo, onSave, onClose }: ImageEditModalProps) {
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(photo.rotation);
  const [flipX, setFlipX] = useState(photo.flipX);
  const [flipY, setFlipY] = useState(photo.flipY);
  const [zoom, setZoom] = useState(photo.zoom);
  const [offsetX, setOffsetX] = useState(photo.offsetX);
  const [offsetY, setOffsetY] = useState(photo.offsetY);
  const [aspect, setAspect] = useState<number | undefined>(undefined);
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
        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-text-primary flex items-center gap-2 truncate">
              <CropIcon className="w-4 h-4 text-accent shrink-0" />
              <span className="truncate">Crop, Rotate & Inner Zoom</span>
            </h2>
            <p className="text-[11px] text-text-muted truncate">{photo.name}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-bg-secondary hover:bg-border flex items-center justify-center text-text-secondary cursor-pointer shrink-0"
            aria-label="Close editor"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-8 bg-bg-secondary/70 p-3 sm:p-5 flex items-center justify-center min-h-[240px] max-h-[50dvh] lg:max-h-none overflow-auto">
            <ReactCrop
              crop={crop}
              onChange={(_, percentCrop) => setCrop(percentCrop)}
              aspect={aspect}
              className="max-h-full"
            >
              <img
                src={rotatedPreviewUrl}
                alt={photo.name}
                className="max-h-[44dvh] lg:max-h-[58dvh] w-auto object-contain rounded-lg shadow-sm"
                draggable={false}
              />
            </ReactCrop>
          </div>

          <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-border p-3.5 sm:p-4 space-y-4 bg-surface">
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-text-muted">Rotate & Flip</div>
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleRotate(-90)}
                  className="flex flex-col items-center justify-center gap-0.5 py-2 rounded-lg bg-bg-secondary hover:bg-border text-text-primary text-[10px] font-semibold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  -90°
                </button>
                <button
                  type="button"
                  onClick={() => handleRotate(90)}
                  className="flex flex-col items-center justify-center gap-0.5 py-2 rounded-lg bg-bg-secondary hover:bg-border text-text-primary text-[10px] font-semibold cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  +90°
                </button>
                <button
                  type="button"
                  onClick={() => setFlipX((v) => !v)}
                  className={`flex flex-col items-center justify-center gap-0.5 py-2 rounded-lg text-[10px] font-semibold cursor-pointer ${
                    flipX ? 'bg-accent text-white' : 'bg-bg-secondary hover:bg-border text-text-primary'
                  }`}
                >
                  <FlipHorizontal2 className="w-3.5 h-3.5" />
                  Flip H
                </button>
                <button
                  type="button"
                  onClick={() => setFlipY((v) => !v)}
                  className={`flex flex-col items-center justify-center gap-0.5 py-2 rounded-lg text-[10px] font-semibold cursor-pointer ${
                    flipY ? 'bg-accent text-white' : 'bg-bg-secondary hover:bg-border text-text-primary'
                  }`}
                >
                  <FlipVertical2 className="w-3.5 h-3.5" />
                  Flip V
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-text-muted">Optional Crop</span>
                {crop && (
                  <button
                    type="button"
                    onClick={() => setCrop(undefined)}
                    className="text-[11px] font-semibold text-accent hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ASPECT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectAspect(opt.value)}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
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

            <div className="space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-text-muted flex items-center gap-1">
                <ZoomIn className="w-3.5 h-3.5" /> Inner Zoom & Pan
              </div>
              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-text-secondary font-medium">Zoom inside frame</span>
                  <span className="font-mono font-bold text-text-primary">{Math.round(zoom * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-text-secondary">Pan X</span>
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
                    <span className="text-text-secondary">Pan Y</span>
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

            <button
              type="button"
              onClick={handleReset}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg border border-border text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-bg-secondary cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Reset Edits
            </button>
          </div>
        </div>

        <div className="px-4 py-2.5 border-t border-border flex items-center justify-end gap-2 shrink-0 bg-surface">
          <button type="button" onClick={onClose} className="btn bs text-xs py-1.5 px-3.5">
            Cancel
          </button>
          <button type="button" onClick={handleSave} className="btn bp text-xs py-1.5 px-4 gap-1.5">
            <Check className="w-3.5 h-3.5" /> Apply Changes
          </button>
        </div>
      </div>
    </div>
  );
}
