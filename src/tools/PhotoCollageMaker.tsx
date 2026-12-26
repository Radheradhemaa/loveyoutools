import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useToolWindowMode } from '../contexts/FocusModeContext';
import PreviewZoomBar from '../components/tool-system/PreviewZoomBar';
import {
  ArrowLeftRight,
  Download,
  FlipHorizontal,
  Grid,
  ImagePlus,
  LayoutGrid,
  RotateCw,
  SlidersHorizontal,
  Trash2,
  Type,
  Upload,
  ZoomIn,
} from 'lucide-react';

interface CollagePhoto {
  id: string;
  name: string;
  url: string;
  img: HTMLImageElement;
  zoom: number;
  panX: number; // -1 to 1
  panY: number; // -1 to 1
  rotate: number; // 0, 90, 180, 270
  flipH: boolean;
}

interface CellRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface CollageTemplate {
  id: string;
  name: string;
  slots: number;
  cells: CellRect[];
}

const TEMPLATES: CollageTemplate[] = [
  { id: '2-h', name: '2 Side-by-Side', slots: 2, cells: [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 }] },
  { id: '2-v', name: '2 Stacked', slots: 2, cells: [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 1, h: 0.5 }] },
  { id: '2-asym', name: '2 Hero 65/35', slots: 2, cells: [{ x: 0, y: 0, w: 0.65, h: 1 }, { x: 0.65, y: 0, w: 0.35, h: 1 }] },
  { id: '3-t2b', name: '1 Top + 2 Bottom', slots: 3, cells: [{ x: 0, y: 0, w: 1, h: 0.52 }, { x: 0, y: 0.52, w: 0.5, h: 0.48 }, { x: 0.5, y: 0.52, w: 0.5, h: 0.48 }] },
  { id: '3-l2r', name: '1 Left + 2 Right', slots: 3, cells: [{ x: 0, y: 0, w: 0.55, h: 1 }, { x: 0.55, y: 0, w: 0.45, h: 0.5 }, { x: 0.55, y: 0.5, w: 0.45, h: 0.5 }] },
  { id: '3-cols', name: '3 Vertical Columns', slots: 3, cells: [{ x: 0, y: 0, w: 1 / 3, h: 1 }, { x: 1 / 3, y: 0, w: 1 / 3, h: 1 }, { x: 2 / 3, y: 0, w: 1 / 3, h: 1 }] },
  { id: '3-rows', name: '3 Horizontal Strips', slots: 3, cells: [{ x: 0, y: 0, w: 1, h: 1 / 3 }, { x: 0, y: 1 / 3, w: 1, h: 1 / 3 }, { x: 0, y: 2 / 3, w: 1, h: 1 / 3 }] },
  { id: '4-grid', name: '2×2 Classic Grid', slots: 4, cells: [{ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0, w: 0.5, h: 0.5 }, { x: 0, y: 0.5, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }] },
  { id: '4-l3r', name: '1 Hero + 3 Side', slots: 4, cells: [{ x: 0, y: 0, w: 0.62, h: 1 }, { x: 0.62, y: 0, w: 0.38, h: 1 / 3 }, { x: 0.62, y: 1 / 3, w: 0.38, h: 1 / 3 }, { x: 0.62, y: 2 / 3, w: 0.38, h: 1 / 3 }] },
  { id: '4-t3b', name: '1 Top + 3 Bottom', slots: 4, cells: [{ x: 0, y: 0, w: 1, h: 0.58 }, { x: 0, y: 0.58, w: 1 / 3, h: 0.42 }, { x: 1 / 3, y: 0.58, w: 1 / 3, h: 0.42 }, { x: 2 / 3, y: 0.58, w: 1 / 3, h: 0.42 }] },
  { id: '4-strips', name: '4 Photo Strips', slots: 4, cells: [{ x: 0, y: 0, w: 0.25, h: 1 }, { x: 0.25, y: 0, w: 0.25, h: 1 }, { x: 0.5, y: 0, w: 0.25, h: 1 }, { x: 0.75, y: 0, w: 0.25, h: 1 }] },
  { id: '5-mix', name: '5 Mosaic', slots: 5, cells: [{ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0, w: 0.5, h: 0.5 }, { x: 0, y: 0.5, w: 1 / 3, h: 0.5 }, { x: 1 / 3, y: 0.5, w: 1 / 3, h: 0.5 }, { x: 2 / 3, y: 0.5, w: 1 / 3, h: 0.5 }] },
  { id: '6-grid', name: '3×2 Gallery', slots: 6, cells: [
    { x: 0, y: 0, w: 1 / 3, h: 0.5 }, { x: 1 / 3, y: 0, w: 1 / 3, h: 0.5 }, { x: 2 / 3, y: 0, w: 1 / 3, h: 0.5 },
    { x: 0, y: 0.5, w: 1 / 3, h: 0.5 }, { x: 1 / 3, y: 0.5, w: 1 / 3, h: 0.5 }, { x: 2 / 3, y: 0.5, w: 1 / 3, h: 0.5 },
  ] },
  { id: '6-vert', name: '2×3 Portrait Grid', slots: 6, cells: [
    { x: 0, y: 0, w: 0.5, h: 1 / 3 }, { x: 0.5, y: 0, w: 0.5, h: 1 / 3 },
    { x: 0, y: 1 / 3, w: 0.5, h: 1 / 3 }, { x: 0.5, y: 1 / 3, w: 0.5, h: 1 / 3 },
    { x: 0, y: 2 / 3, w: 0.5, h: 1 / 3 }, { x: 0.5, y: 2 / 3, w: 0.5, h: 1 / 3 },
  ] },
  { id: '9-grid', name: '3×3 Instagram Grid', slots: 9, cells: Array.from({ length: 9 }, (_, i) => ({ x: (i % 3) / 3, y: Math.floor(i / 3) / 3, w: 1 / 3, h: 1 / 3 })) },
];

const ASPECT_PRESETS = [
  { id: '1:1', label: '1:1 Square', w: 1, h: 1 },
  { id: '4:5', label: '4:5 Portrait', w: 4, h: 5 },
  { id: '9:16', label: '9:16 Story', w: 9, h: 16 },
  { id: '16:9', label: '16:9 Wide', w: 16, h: 9 },
  { id: '4:3', label: '4:3 Classic', w: 4, h: 3 },
  { id: '3:4', label: '3:4 Poster', w: 3, h: 4 },
];

const BG_PRESETS = [
  { id: '#ffffff', label: 'Pure White', type: 'solid' as const, value: '#ffffff' },
  { id: '#111827', label: 'Midnight', type: 'solid' as const, value: '#111827' },
  { id: '#fdf2f8', label: 'Blush', type: 'solid' as const, value: '#fdf2f8' },
  { id: '#fef3c7', label: 'Warm Cream', type: 'solid' as const, value: '#fef3c7' },
  { id: 'grad-sunset', label: 'Sunset', type: 'gradient' as const, from: '#ff7e5f', to: '#feb47b' },
  { id: 'grad-ocean', label: 'Ocean', type: 'gradient' as const, from: '#2b5876', to: '#4e4376' },
  { id: 'grad-mint', label: 'Mint', type: 'gradient' as const, from: '#a8ff78', to: '#78ffd6' },
];

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function loadImageFile(file: File): Promise<CollagePhoto> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        name: file.name,
        url,
        img,
        zoom: 1,
        panX: 0,
        panY: 0,
        rotate: 0,
        flipH: false,
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Failed to load ${file.name}`));
    };
    img.src = url;
  });
}

export default function PhotoCollageMaker() {
  const [photos, setPhotos] = useState<CollagePhoto[]>([]);
  useToolWindowMode(photos.length > 0);
  const [templateId, setTemplateId] = useState<string>('4-grid');
  const [aspectId, setAspectId] = useState<string>('1:1');
  const [padding, setPadding] = useState(28);
  const [gap, setGap] = useState(18);
  const [cornerRadius, setCornerRadius] = useState(18);
  const [bgPresetId, setBgPresetId] = useState('#ffffff');
  const [customBg, setCustomBg] = useState('#ffffff');
  const [cellShadow, setCellShadow] = useState(12);
  const [cellBorderWidth, setCellBorderWidth] = useState(0);
  const [cellBorderColor, setCellBorderColor] = useState('#ffffff');

  // Optional caption overlay
  const [caption, setCaption] = useState('');
  const [captionColor, setCaptionColor] = useState('#111827');
  const [captionSize, setCaptionSize] = useState(44);
  const [captionPosition, setCaptionPosition] = useState<'bottom' | 'top'>('bottom');

  const [selectedCell, setSelectedCell] = useState<number>(0);
  const [swapSourceCell, setSwapSourceCell] = useState<number | null>(null);
  const [exportFormat, setExportFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [previewZoom, setPreviewZoom] = useState(1);

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const cellBoxesRef = useRef<{ x: number; y: number; w: number; h: number }[]>([]);
  const dragPanRef = useRef<{
    cellIdx: number;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
    cellW: number;
    cellH: number;
  } | null>(null);

  const photosRef = useRef<CollagePhoto[]>([]);
  photosRef.current = photos;

  useEffect(() => {
    return () => {
      photosRef.current.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, []);

  const activeTemplate = useMemo(
    () => TEMPLATES.find((t) => t.id === templateId) || TEMPLATES[0],
    [templateId]
  );

  const activeAspect = useMemo(
    () => ASPECT_PRESETS.find((a) => a.id === aspectId) || ASPECT_PRESETS[0],
    [aspectId]
  );

  const addFiles = async (fileList: FileList | File[]) => {
    const valid = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (valid.length === 0) return;
    const loaded: CollagePhoto[] = [];
    for (const f of valid) {
      try {
        loaded.push(await loadImageFile(f));
      } catch {
        // Ignore broken image
      }
    }
    if (loaded.length === 0) return;

    setPhotos((prev) => {
      const next = [...prev, ...loaded];
      // Auto-pick best matching template if first batch upload
      if (prev.length === 0) {
        const count = next.length;
        const match =
          TEMPLATES.find((t) => t.slots === count) ||
          TEMPLATES.find((t) => t.slots >= count) ||
          TEMPLATES[TEMPLATES.length - 1];
        if (match) setTemplateId(match.id);
      }
      return next;
    });
  };

  const renderCollageToCanvas = (
    canvas: HTMLCanvasElement,
    targetLongEdge: number,
    highlightCell?: number | null
  ) => {
    const { w: arW, h: arH } = activeAspect;
    const width = arW >= arH ? targetLongEdge : Math.round((targetLongEdge * arW) / arH);
    const height = arH >= arW ? targetLongEdge : Math.round((targetLongEdge * arH) / arW);

    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const scaleFactor = targetLongEdge / 1200;
    const padPx = padding * scaleFactor;
    const gapPx = gap * scaleFactor;
    const radPx = cornerRadius * scaleFactor;
    const borderPx = cellBorderWidth * scaleFactor;
    const shadowPx = cellShadow * scaleFactor;

    // Background
    const preset = BG_PRESETS.find((b) => b.id === bgPresetId);
    if (preset && preset.type === 'gradient') {
      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, preset.from);
      grad.addColorStop(1, preset.to);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = customBg;
    }
    ctx.fillRect(0, 0, width, height);

    const trimmedCaption = caption.trim();
    const captionReserve = trimmedCaption ? Math.round((captionSize + 38) * scaleFactor) : 0;

    const gridX = padPx;
    const gridY = padPx + (trimmedCaption && captionPosition === 'top' ? captionReserve : 0);
    const gridW = Math.max(40, width - padPx * 2);
    const gridH = Math.max(40, height - padPx * 2 - captionReserve);

    const boxes: { x: number; y: number; w: number; h: number }[] = [];

    activeTemplate.cells.forEach((cell, idx) => {
      const cx = gridX + cell.x * gridW + gapPx / 2;
      const cy = gridY + cell.y * gridH + gapPx / 2;
      const cw = Math.max(12, cell.w * gridW - gapPx);
      const ch = Math.max(12, cell.h * gridH - gapPx);
      boxes.push({ x: cx, y: cy, w: cw, h: ch });

      const photo = photos[idx];

      // Optional drop shadow under cell
      if (shadowPx > 0) {
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.22)';
        ctx.shadowBlur = shadowPx * 1.6;
        ctx.shadowOffsetY = shadowPx * 0.4;
        drawRoundedRectPath(ctx, cx, cy, cw, ch, radPx);
        ctx.fillStyle = photo ? '#ffffff' : 'rgba(128,128,128,0.12)';
        ctx.fill();
        ctx.restore();
      }

      ctx.save();
      drawRoundedRectPath(ctx, cx, cy, cw, ch, radPx);
      ctx.clip();

      if (photo) {
        const img = photo.img;
        const rotRad = (photo.rotate * Math.PI) / 180;
        const rotated = photo.rotate % 180 !== 0;
        const naturalW = rotated ? img.naturalHeight : img.naturalWidth;
        const naturalH = rotated ? img.naturalWidth : img.naturalHeight;

        const baseScale = Math.max(cw / naturalW, ch / naturalH);
        const drawScale = baseScale * photo.zoom;

        const drawnW = naturalW * drawScale;
        const drawnH = naturalH * drawScale;
        const maxPanX = Math.max(0, (drawnW - cw) / 2);
        const maxPanY = Math.max(0, (drawnH - ch) / 2);

        const centerX = cx + cw / 2 + photo.panX * maxPanX;
        const centerY = cy + ch / 2 + photo.panY * maxPanY;

        ctx.translate(centerX, centerY);
        if (photo.flipH) ctx.scale(-1, 1);
        ctx.rotate(rotRad);

        const rawDrawW = img.naturalWidth * drawScale;
        const rawDrawH = img.naturalHeight * drawScale;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, -rawDrawW / 2, -rawDrawH / 2, rawDrawW, rawDrawH);
      } else {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.18)';
        ctx.fillRect(cx, cy, cw, ch);
        ctx.fillStyle = 'rgba(100, 116, 139, 0.8)';
        ctx.font = `600 ${Math.max(14, Math.round(22 * scaleFactor))}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`Slot ${idx + 1}`, cx + cw / 2, cy + ch / 2);
      }
      ctx.restore();

      if (borderPx > 0) {
        ctx.save();
        drawRoundedRectPath(ctx, cx, cy, cw, ch, radPx);
        ctx.lineWidth = borderPx;
        ctx.strokeStyle = cellBorderColor;
        ctx.stroke();
        ctx.restore();
      }

      if (highlightCell === idx) {
        ctx.save();
        drawRoundedRectPath(ctx, cx, cy, cw, ch, radPx);
        ctx.lineWidth = Math.max(3, 4 * scaleFactor);
        ctx.strokeStyle = '#e8501a';
        ctx.stroke();
        ctx.restore();
      }
    });

    if (highlightCell !== undefined) {
      cellBoxesRef.current = boxes;
    }

    if (trimmedCaption) {
      ctx.save();
      ctx.fillStyle = captionColor;
      ctx.font = `700 ${Math.round(captionSize * scaleFactor)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const capY =
        captionPosition === 'top'
          ? padPx + captionReserve / 2
          : height - padPx - captionReserve / 2;
      ctx.fillText(trimmedCaption, width / 2, capY, width - padPx * 2);
      ctx.restore();
    }
  };

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    renderCollageToCanvas(canvas, 960, selectedCell);
  });

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;

    const hitIdx = cellBoxesRef.current.findIndex(
      (b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h
    );
    if (hitIdx === -1) return;

    if (swapSourceCell !== null && swapSourceCell !== hitIdx) {
      setPhotos((prev) => {
        const copy = [...prev];
        const a = copy[swapSourceCell];
        const b = copy[hitIdx];
        if (a || b) {
          copy[swapSourceCell] = b;
          copy[hitIdx] = a;
        }
        return copy.filter(Boolean);
      });
      setSwapSourceCell(null);
      setSelectedCell(hitIdx);
      return;
    }

    setSelectedCell(hitIdx);
    const photo = photos[hitIdx];
    if (photo) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const box = cellBoxesRef.current[hitIdx];
      dragPanRef.current = {
        cellIdx: hitIdx,
        startX: e.clientX,
        startY: e.clientY,
        origPanX: photo.panX,
        origPanY: photo.panY,
        cellW: box.w,
        cellH: box.h,
      };
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragPanRef.current;
    if (!drag) return;
    const dx = ((e.clientX - drag.startX) / Math.max(80, drag.cellW)) * 2;
    const dy = ((e.clientY - drag.startY) / Math.max(80, drag.cellH)) * 2;
    setPhotos((prev) =>
      prev.map((p, idx) =>
        idx === drag.cellIdx
          ? {
              ...p,
              panX: Math.max(-1, Math.min(1, drag.origPanX + dx)),
              panY: Math.max(-1, Math.min(1, drag.origPanY + dy)),
            }
          : p
      )
    );
  };

  const handleCanvasPointerUp = () => {
    dragPanRef.current = null;
  };

  const updateSelectedPhoto = (updater: (p: CollagePhoto) => CollagePhoto) => {
    setPhotos((prev) =>
      prev.map((p, i) => (i === selectedCell ? updater(p) : p))
    );
  };

  const removeSelectedPhoto = () => {
    const target = photos[selectedCell];
    if (!target) return;
    URL.revokeObjectURL(target.url);
    setPhotos((prev) => prev.filter((_, i) => i !== selectedCell));
    setSelectedCell(0);
  };

  const handleExport = () => {
    const exportCanvas = document.createElement('canvas');
    renderCollageToCanvas(exportCanvas, 2400, null);
    const mime =
      exportFormat === 'jpeg'
        ? 'image/jpeg'
        : exportFormat === 'webp'
        ? 'image/webp'
        : 'image/png';
    const dataUrl = exportCanvas.toDataURL(mime, 0.95);
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `photo-collage-${Date.now()}.${exportFormat === 'jpeg' ? 'jpg' : exportFormat}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const activePhoto = photos[selectedCell];

  return (
    <div className="space-y-3 sm:space-y-4">
      {photos.length === 0 ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingOver(true);
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingOver(false);
            void addFiles(e.dataTransfer.files);
          }}
          className={`w-full max-w-xl mx-auto border-2 border-dashed rounded-2xl px-5 py-7 text-center transition-all cursor-pointer relative group ${
            isDraggingOver
              ? 'border-accent bg-accent/10'
              : 'border-border bg-bg-secondary/35 hover:border-accent/60 hover:bg-bg-secondary/60'
          }`}
        >
          <input
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => {
              if (e.target.files) void addFiles(e.target.files);
              e.target.value = '';
            }}
            aria-label="Upload photos for collage"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div className="flex flex-col items-center">
            <div className="w-11 h-11 bg-accent/10 text-accent rounded-xl mb-3 flex items-center justify-center group-hover:scale-105 transition-transform">
              <LayoutGrid className="w-5 h-5" />
            </div>
            <p className="font-bold text-base text-text-primary mb-1">
              Select or Drop Multiple Photos
            </p>
            <p className="text-text-muted text-xs mb-3.5">
              Upload 2 to 9+ photos to build custom grid collages with drag-to-pan, aspect ratios & borders
            </p>
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent group-hover:bg-accent-hover text-white text-sm font-semibold shadow-sm transition-colors">
              <Upload className="w-4 h-4" /> Select Photos
            </span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-start">
          {/* Right Controls Sidebar (Scrollable) */}
          <div className="lg:col-span-5 xl:col-span-4 bg-surface border border-border rounded-xl p-3 sm:p-4 space-y-3 shadow-sm order-2 lg:order-2 settings-scroll-pane">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold text-base flex items-center gap-2">
                <Grid className="w-4 h-4 text-accent" /> Layout & Style
              </h3>
              <label className="btn bs px-3 py-1.5 text-xs gap-1.5 cursor-pointer relative overflow-hidden">
                <ImagePlus className="w-3.5 h-3.5" /> Add Photos
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) void addFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            {/* Templates Grid */}
            <div className="space-y-1.5">
              <label className="fl">Collage Template ({activeTemplate.slots} Slots)</label>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 max-h-44 overflow-y-auto p-1">
                {TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setTemplateId(tpl.id)}
                    title={tpl.name}
                    className={`p-1.5 rounded-xl border transition-all flex flex-col items-center gap-1 ${
                      templateId === tpl.id
                        ? 'border-accent bg-accent/10 ring-1 ring-accent'
                        : 'border-border bg-bg-secondary/40 hover:border-accent/50'
                    }`}
                  >
                    <svg viewBox="0 0 40 40" className="w-8 h-8">
                      {tpl.cells.map((c, ci) => (
                        <rect
                          key={ci}
                          x={c.x * 36 + 2.5}
                          y={c.y * 36 + 2.5}
                          width={Math.max(2, c.w * 36 - 2)}
                          height={Math.max(2, c.h * 36 - 2)}
                          rx="1.5"
                          fill="currentColor"
                          className={templateId === tpl.id ? 'text-accent' : 'text-text-muted'}
                        />
                      ))}
                    </svg>
                    <span className="text-[10px] font-medium truncate w-full text-center">
                      {tpl.slots}P
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Aspect Ratio */}
            <div className="space-y-1.5">
              <label className="fl">Canvas Aspect Ratio</label>
              <div className="grid grid-cols-3 gap-1.5">
                {ASPECT_PRESETS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setAspectId(a.id)}
                    className={`px-2 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      aspectId === a.id
                        ? 'bg-accent text-white border-accent'
                        : 'bg-bg-secondary/50 text-text-primary border-border hover:border-accent/50'
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Spacing Sliders */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="fl flex justify-between text-xs mb-1">
                  <span>Padding</span>
                  <span>{padding}px</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={80}
                  value={padding}
                  onChange={(e) => setPadding(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
              <div>
                <label className="fl flex justify-between text-xs mb-1">
                  <span>Inner Gap</span>
                  <span>{gap}px</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={60}
                  value={gap}
                  onChange={(e) => setGap(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
              <div>
                <label className="fl flex justify-between text-xs mb-1">
                  <span>Corners</span>
                  <span>{cornerRadius}px</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={56}
                  value={cornerRadius}
                  onChange={(e) => setCornerRadius(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
              <div>
                <label className="fl flex justify-between text-xs mb-1">
                  <span>Shadow</span>
                  <span>{cellShadow}</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={36}
                  value={cellShadow}
                  onChange={(e) => setCellShadow(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>
            </div>

            {/* Background & Border */}
            <div className="space-y-2">
              <label className="fl">Background & Cell Frame</label>
              <div className="flex flex-wrap items-center gap-2">
                {BG_PRESETS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    title={b.label}
                    onClick={() => {
                      setBgPresetId(b.id);
                      if (b.type === 'solid') setCustomBg(b.value);
                    }}
                    className={`w-7 h-7 rounded-full border-2 transition-transform ${
                      bgPresetId === b.id ? 'border-accent scale-110' : 'border-border'
                    }`}
                    style={
                      b.type === 'gradient'
                        ? { background: `linear-gradient(135deg, ${b.from}, ${b.to})` }
                        : { backgroundColor: b.value }
                    }
                  />
                ))}
                <input
                  type="color"
                  aria-label="Custom background color"
                  value={customBg}
                  onChange={(e) => {
                    setCustomBg(e.target.value);
                    setBgPresetId('custom');
                  }}
                  className="w-7 h-7 rounded-full cursor-pointer border border-border p-0 bg-transparent"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <div>
                  <label className="text-[11px] font-semibold text-text-secondary flex justify-between">
                    <span>Cell Border</span>
                    <span>{cellBorderWidth}px</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={18}
                    value={cellBorderWidth}
                    onChange={(e) => setCellBorderWidth(Number(e.target.value))}
                    className="w-full accent-accent"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-text-secondary">Border Color</span>
                  <input
                    type="color"
                    value={cellBorderColor}
                    onChange={(e) => setCellBorderColor(e.target.value)}
                    className="w-8 h-7 rounded border border-border cursor-pointer"
                  />
                </div>
              </div>
            </div>

            {/* Caption Overlay */}
            <div className="rounded-xl border border-border bg-bg-secondary/40 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-text-primary">
                <Type className="w-3.5 h-3.5 text-accent" /> Optional Title / Caption
              </div>
              <input
                type="text"
                className="fi w-full text-xs"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="e.g., Summer Memories 2026"
              />
              {caption.trim() && (
                <div className="flex items-center gap-2">
                  <select
                    className="fi py-1 px-2 text-xs"
                    value={captionPosition}
                    onChange={(e) => setCaptionPosition(e.target.value as 'top' | 'bottom')}
                  >
                    <option value="bottom">Bottom</option>
                    <option value="top">Top</option>
                  </select>
                  <input
                    type="range"
                    min={22}
                    max={88}
                    value={captionSize}
                    onChange={(e) => setCaptionSize(Number(e.target.value))}
                    className="flex-1 accent-accent"
                  />
                  <input
                    type="color"
                    value={captionColor}
                    onChange={(e) => setCaptionColor(e.target.value)}
                    className="w-7 h-7 rounded border border-border cursor-pointer"
                  />
                </div>
              )}
            </div>

            {/* Export Controls */}
            <div className="flex items-center gap-2 pt-1">
              <select
                className="fi py-2 text-xs font-semibold"
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value as 'png' | 'jpeg' | 'webp')}
              >
                <option value="png">PNG (Lossless)</option>
                <option value="jpeg">JPG (High Quality)</option>
                <option value="webp">WebP (Modern)</option>
              </select>
              <button type="button" onClick={handleExport} className="btn bp flex-1 gap-2">
                <Download className="w-4 h-4" /> Download 2400px
              </button>
            </div>
          </div>

          {/* Left Interactive Canvas + Selected Cell Controls (Pinned) */}
          <div className="lg:col-span-7 xl:col-span-8 bg-surface border border-border rounded-xl p-3 flex flex-col gap-2.5 shadow-sm order-1 lg:order-1 preview-sticky-pane">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-text-secondary flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-accent" />
                Click any slot to select, drag inside slot to pan
              </span>
              <button
                type="button"
                onClick={() => {
                  photos.forEach((p) => URL.revokeObjectURL(p.url));
                  setPhotos([]);
                }}
                className="btn bs px-3 py-1.5 text-xs text-red-500"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear All
              </button>
            </div>

            <PreviewZoomBar zoom={previewZoom} onZoomChange={setPreviewZoom} />

            <div className="flex-1 flex items-start justify-center bg-bg-secondary/60 rounded-xl p-3 min-h-[300px] overflow-auto">
              <div
                className="flex justify-center transition-transform duration-150"
                style={{ transform: `scale(${previewZoom})`, transformOrigin: 'top center' }}
              >
                <canvas
                  ref={previewCanvasRef}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerCancel={handleCanvasPointerUp}
                  className="max-w-full max-h-[55vh] w-auto h-auto rounded-lg shadow-lg cursor-grab active:cursor-grabbing touch-none"
                />
              </div>
            </div>

            {/* Selected Slot Controls */}
            <div className="bg-bg-secondary/50 border border-border rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5">
              <span className="text-xs font-bold text-text-primary">
                Slot {selectedCell + 1} {activePhoto ? `(${activePhoto.name})` : '(Empty)'}
              </span>
              {activePhoto ? (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <ZoomIn className="w-3.5 h-3.5 text-text-muted" />
                    <input
                      type="range"
                      min={1}
                      max={2.6}
                      step={0.05}
                      value={activePhoto.zoom}
                      onChange={(e) =>
                        updateSelectedPhoto((p) => ({ ...p, zoom: Number(e.target.value) }))
                      }
                      className="w-24 accent-accent"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateSelectedPhoto((p) => ({ ...p, rotate: (p.rotate + 90) % 360 }))
                    }
                    className="btn bs px-2.5 py-1 text-xs gap-1"
                  >
                    <RotateCw className="w-3.5 h-3.5" /> Rotate
                  </button>
                  <button
                    type="button"
                    onClick={() => updateSelectedPhoto((p) => ({ ...p, flipH: !p.flipH }))}
                    className="btn bs px-2.5 py-1 text-xs gap-1"
                  >
                    <FlipHorizontal className="w-3.5 h-3.5" /> Flip
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSwapSourceCell((prev) => (prev === selectedCell ? null : selectedCell))
                    }
                    className={`btn px-2.5 py-1 text-xs gap-1 ${
                      swapSourceCell === selectedCell ? 'bp' : 'bs'
                    }`}
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    {swapSourceCell === selectedCell ? 'Tap Target Slot' : 'Swap'}
                  </button>
                  <button
                    type="button"
                    onClick={removeSelectedPhoto}
                    className="btn bs px-2.5 py-1 text-xs text-red-500 gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                </div>
              ) : (
                <span className="text-xs text-text-muted">Upload more photos to fill this slot</span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
