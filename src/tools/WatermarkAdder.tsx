import React, { useEffect, useRef, useState } from 'react';
import {
  Bold,
  CheckCircle2,
  Copy,
  Download,
  FileArchive,
  FlipHorizontal,
  FlipVertical,
  Grid,
  Image as ImageIcon,
  ImagePlus,
  Italic,
  Layers,
  Move,
  Plus,
  RefreshCw,
  RotateCw,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import JSZip from 'jszip';

type WatermarkKind = 'text' | 'image';
type BlendMode = 'source-over' | 'multiply' | 'screen' | 'overlay' | 'soft-light';

interface BaseImageItem {
  id: string;
  file: File;
  url: string;
  img: HTMLImageElement;
}

interface WatermarkLayer {
  id: string;
  kind: WatermarkKind;
  name: string;
  // Normalized center coordinates (0..1) relative to target image
  x: number;
  y: number;
  rotation: number; // -180..180 deg
  opacity: number; // 0.05..1
  blendMode: BlendMode;
  tiled: boolean;
  tileGap: number; // 0.15..0.8 normalized spacing

  // Text properties
  text: string;
  fontFamily: string;
  fontSizePct: number; // % of image short edge (1..25)
  bold: boolean;
  italic: boolean;
  color: string;
  strokeWidth: number;
  strokeColor: string;
  shadowBlur: number;
  bgEnabled: boolean;
  bgColor: string;

  // Image / Logo properties
  logoUrl?: string;
  logoImg?: HTMLImageElement;
  cleanLogoImg?: HTMLCanvasElement;
  removeWhiteBg?: boolean;
  logoScalePct: number; // % of target image width (5..90)
  flipH: boolean;
  flipV: boolean;
}

function createTextLayer(overrides?: Partial<WatermarkLayer>): WatermarkLayer {
  return {
    id: `wm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    kind: 'text',
    name: 'Text Watermark',
    x: 0.5,
    y: 0.5,
    rotation: -25,
    opacity: 0.55,
    blendMode: 'source-over',
    tiled: false,
    tileGap: 0.34,
    text: '© Your Brand',
    fontFamily: '"Plus Jakarta Sans", Arial, sans-serif',
    fontSizePct: 6,
    bold: true,
    italic: false,
    color: '#ffffff',
    strokeWidth: 2,
    strokeColor: '#000000',
    shadowBlur: 6,
    bgEnabled: false,
    bgColor: '#000000',
    logoScalePct: 24,
    flipH: false,
    flipV: false,
    ...overrides,
  };
}

function buildWhiteRemovedCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.drawImage(img, 0, 0);
  const imgData = ctx.getImageData(0, 0, c.width, c.height);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const minC = Math.min(r, g, b);
    const maxC = Math.max(r, g, b);
    // Remove bright near-white pixels smoothly
    if (minC > 225 && maxC - minC < 28) {
      d[i + 3] = 0;
    } else if (minC > 195 && maxC - minC < 32) {
      const factor = (225 - minC) / 30;
      d[i + 3] = Math.round(d[i + 3] * Math.max(0, Math.min(1, factor)));
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return c;
}

function drawSingleWatermarkLayer(
  ctx: CanvasRenderingContext2D,
  layer: WatermarkLayer,
  imgW: number,
  imgH: number
): { cx: number; cy: number; w: number; h: number } {
  const shortEdge = Math.min(imgW, imgH);
  const rad = (layer.rotation * Math.PI) / 180;

  let boxW = 120;
  let boxH = 40;

  const drawContentAt = (px: number, py: number) => {
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rad);
    ctx.globalAlpha = layer.opacity;
    ctx.globalCompositeOperation = layer.blendMode;

    if (layer.kind === 'text') {
      const txt = layer.text || ' ';
      const fontPx = Math.max(12, Math.round((shortEdge * layer.fontSizePct) / 100));
      const fontStyle = `${layer.italic ? 'italic ' : ''}${layer.bold ? '700 ' : '500 '}${fontPx}px ${layer.fontFamily}`;
      ctx.font = fontStyle;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const metrics = ctx.measureText(txt);
      const padX = layer.bgEnabled ? fontPx * 0.45 : 0;
      const padY = layer.bgEnabled ? fontPx * 0.25 : 0;
      boxW = metrics.width + padX * 2;
      boxH = fontPx * 1.2 + padY * 2;

      if (layer.bgEnabled) {
        ctx.fillStyle = layer.bgColor;
        const rx = Math.min(14, boxH * 0.25);
        const bx = -boxW / 2;
        const by = -boxH / 2;
        ctx.beginPath();
        ctx.moveTo(bx + rx, by);
        ctx.lineTo(bx + boxW - rx, by);
        ctx.quadraticCurveTo(bx + boxW, by, bx + boxW, by + rx);
        ctx.lineTo(bx + boxW, by + boxH - rx);
        ctx.quadraticCurveTo(bx + boxW, by + boxH, bx + boxW - rx, by + boxH);
        ctx.lineTo(bx + rx, by + boxH);
        ctx.quadraticCurveTo(bx, by + boxH, bx, by + boxH - rx);
        ctx.lineTo(bx, by + rx);
        ctx.quadraticCurveTo(bx, by, bx + rx, by);
        ctx.closePath();
        ctx.fill();
      }

      if (layer.shadowBlur > 0) {
        ctx.shadowColor = 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = (layer.shadowBlur * shortEdge) / 800;
      }

      if (layer.strokeWidth > 0) {
        ctx.lineWidth = Math.max(1, (layer.strokeWidth * fontPx) / 28);
        ctx.lineJoin = 'round';
        ctx.strokeStyle = layer.strokeColor;
        ctx.strokeText(txt, 0, 0);
      }

      ctx.fillStyle = layer.color;
      ctx.fillText(txt, 0, 0);
    } else if (layer.kind === 'image' && layer.logoImg) {
      const source: CanvasImageSource =
        layer.removeWhiteBg && layer.cleanLogoImg ? layer.cleanLogoImg : layer.logoImg;
      const natW = layer.logoImg.naturalWidth || 1;
      const natH = layer.logoImg.naturalHeight || 1;
      boxW = Math.max(16, (imgW * layer.logoScalePct) / 100);
      boxH = Math.max(16, (boxW * natH) / natW);

      if (layer.flipH || layer.flipV) {
        ctx.scale(layer.flipH ? -1 : 1, layer.flipV ? -1 : 1);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, -boxW / 2, -boxH / 2, boxW, boxH);
    }

    ctx.restore();
  };

  const cx = layer.x * imgW;
  const cy = layer.y * imgH;

  if (layer.tiled) {
    const stepX = Math.max(60, imgW * layer.tileGap);
    const stepY = Math.max(60, imgH * layer.tileGap);
    for (let ty = -stepY * 0.5; ty <= imgH + stepY; ty += stepY) {
      const rowOffset = Math.round(ty / stepY) % 2 === 0 ? 0 : stepX * 0.5;
      for (let tx = -stepX * 0.5 + rowOffset; tx <= imgW + stepX; tx += stepX) {
        drawContentAt(tx, ty);
      }
    }
  } else {
    drawContentAt(cx, cy);
  }

  return { cx, cy, w: boxW, h: boxH };
}

export default function WatermarkAdder() {
  const [baseImages, setBaseImages] = useState<BaseImageItem[]>([]);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [layers, setLayers] = useState<WatermarkLayer[]>(() => [createTextLayer()]);
  const [selectedLayerId, setSelectedLayerId] = useState<string>(() => '');

  // Base image adjustments
  const [baseRotate, setBaseRotate] = useState(0);
  const [baseBrightness, setBaseBrightness] = useState(100);
  const [baseContrast, setBaseContrast] = useState(100);
  const [baseSaturation, setBaseSaturation] = useState(100);

  // Export settings
  const [exportFormat, setExportFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [jpegQuality, setJpegQuality] = useState(92);
  const [exporting, setExporting] = useState(false);
  const [isDraggingBase, setIsDraggingBase] = useState(false);

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const layerBoxesRef = useRef<Record<string, { cx: number; cy: number; w: number; h: number }>>({});
  const dragLayerRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    canvasW: number;
    canvasH: number;
  } | null>(null);

  const baseImagesRef = useRef<BaseImageItem[]>([]);
  baseImagesRef.current = baseImages;
  const layersRef = useRef<WatermarkLayer[]>([]);
  layersRef.current = layers;

  useEffect(() => {
    if (!selectedLayerId && layers.length > 0) {
      setSelectedLayerId(layers[0].id);
    }
  }, [layers, selectedLayerId]);

  useEffect(() => {
    return () => {
      baseImagesRef.current.forEach((b) => URL.revokeObjectURL(b.url));
      layersRef.current.forEach((l) => {
        if (l.logoUrl) URL.revokeObjectURL(l.logoUrl);
      });
    };
  }, []);

  const addBaseFiles = async (fileList: FileList | File[]) => {
    const valid = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (valid.length === 0) return;

    const loaded: BaseImageItem[] = [];
    for (const f of valid) {
      const url = URL.createObjectURL(f);
      const img = await new Promise<HTMLImageElement | null>((resolve) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => {
          URL.revokeObjectURL(url);
          resolve(null);
        };
        i.src = url;
      });
      if (img) {
        loaded.push({
          id: `base_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          file: f,
          url,
          img,
        });
      }
    }
    if (loaded.length > 0) {
      setBaseImages((prev) => [...prev, ...loaded]);
    }
  };

  const addLogoLayerFromFile = (file: File | undefined | null) => {
    if (!file || !file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const cleanCanvas = buildWhiteRemovedCanvas(img);
      const newLayer: WatermarkLayer = {
        ...createTextLayer({
          kind: 'image',
          name: file.name.replace(/\.[^.]+$/, '') || 'Logo Watermark',
          x: 0.82,
          y: 0.84,
          rotation: 0,
          opacity: 0.85,
          logoUrl: url,
          logoImg: img,
          cleanLogoImg: cleanCanvas,
          removeWhiteBg: false,
          logoScalePct: 22,
        }),
      };
      setLayers((prev) => [...prev, newLayer]);
      setSelectedLayerId(newLayer.id);
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  };

  const replaceSelectedLogoFile = (file: File | undefined | null) => {
    if (!file || !file.type.startsWith('image/')) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const cleanCanvas = buildWhiteRemovedCanvas(img);
      setLayers((prev) =>
        prev.map((l) => {
          if (l.id !== selectedLayerId) return l;
          if (l.logoUrl) URL.revokeObjectURL(l.logoUrl);
          return {
            ...l,
            kind: 'image',
            name: file.name.replace(/\.[^.]+$/, '') || 'Logo Watermark',
            logoUrl: url,
            logoImg: img,
            cleanLogoImg: cleanCanvas,
          };
        })
      );
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  };

  const renderCompositeToCanvas = (
    canvas: HTMLCanvasElement,
    base: BaseImageItem,
    maxLongEdge: number | null,
    showSelectionBox: boolean
  ) => {
    const rotOdd = baseRotate % 180 !== 0;
    const natW = rotOdd ? base.img.naturalHeight : base.img.naturalWidth;
    const natH = rotOdd ? base.img.naturalWidth : base.img.naturalHeight;

    let outW = natW;
    let outH = natH;
    if (maxLongEdge && Math.max(natW, natH) > maxLongEdge) {
      const ratio = maxLongEdge / Math.max(natW, natH);
      outW = Math.max(1, Math.round(natW * ratio));
      outH = Math.max(1, Math.round(natH * ratio));
    }

    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Draw base image with rotation & tone adjustments
    ctx.save();
    ctx.filter = `brightness(${baseBrightness}%) contrast(${baseContrast}%) saturate(${baseSaturation}%)`;
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate((baseRotate * Math.PI) / 180);
    const drawBaseW = rotOdd ? outH : outW;
    const drawBaseH = rotOdd ? outW : outH;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(base.img, -drawBaseW / 2, -drawBaseH / 2, drawBaseW, drawBaseH);
    ctx.restore();

    const nextBoxes: Record<string, { cx: number; cy: number; w: number; h: number }> = {};

    for (const layer of layers) {
      const box = drawSingleWatermarkLayer(ctx, layer, outW, outH);
      nextBoxes[layer.id] = box;

      if (showSelectionBox && layer.id === selectedLayerId && !layer.tiled) {
        ctx.save();
        ctx.translate(box.cx, box.cy);
        ctx.rotate((layer.rotation * Math.PI) / 180);
        const pad = Math.max(6, Math.round(Math.min(outW, outH) * 0.008));
        ctx.strokeStyle = '#e8501a';
        ctx.lineWidth = Math.max(2, Math.round(Math.min(outW, outH) / 360));
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(-box.w / 2 - pad, -box.h / 2 - pad, box.w + pad * 2, box.h + pad * 2);
        ctx.restore();
      }
    }

    if (showSelectionBox) {
      layerBoxesRef.current = nextBoxes;
    }
  };

  const activeBase = baseImages[activeImageIdx] || baseImages[0] || null;
  const activeLayer = layers.find((l) => l.id === selectedLayerId) || layers[0] || null;

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !activeBase) return;
    renderCompositeToCanvas(canvas, activeBase, 1100, true);
  });

  const updateActiveLayer = (updater: (l: WatermarkLayer) => WatermarkLayer) => {
    if (!activeLayer) return;
    setLayers((prev) => prev.map((l) => (l.id === activeLayer.id ? updater(l) : l)));
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const py = ((e.clientY - rect.top) / rect.height) * canvas.height;

    // Pick topmost hit non-tiled layer, or fall back to active layer
    let hitId = activeLayer?.id ?? '';
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      if (l.tiled) continue;
      const box = layerBoxesRef.current[l.id];
      if (!box) continue;
      const dist = Math.hypot(px - box.cx, py - box.cy);
      if (dist <= Math.max(40, Math.max(box.w, box.h) * 0.65)) {
        hitId = l.id;
        break;
      }
    }

    const chosen = layers.find((l) => l.id === hitId);
    if (!chosen || chosen.tiled) return;

    setSelectedLayerId(chosen.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    dragLayerRef.current = {
      id: chosen.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: chosen.x,
      origY: chosen.y,
      canvasW: rect.width,
      canvasH: rect.height,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragLayerRef.current;
    if (!drag) return;
    const dx = (e.clientX - drag.startClientX) / Math.max(100, drag.canvasW);
    const dy = (e.clientY - drag.startClientY) / Math.max(100, drag.canvasH);
    const nx = Math.max(0.02, Math.min(0.98, drag.origX + dx));
    const ny = Math.max(0.02, Math.min(0.98, drag.origY + dy));

    // Gentle magnetic snap near center (50%)
    const snappedX = Math.abs(nx - 0.5) < 0.015 ? 0.5 : nx;
    const snappedY = Math.abs(ny - 0.5) < 0.015 ? 0.5 : ny;

    setLayers((prev) =>
      prev.map((l) => (l.id === drag.id ? { ...l, x: snappedX, y: snappedY } : l))
    );
  };

  const handleCanvasPointerUp = () => {
    dragLayerRef.current = null;
  };

  const snapActiveToGrid = (gx: number, gy: number) => {
    updateActiveLayer((l) => ({ ...l, x: gx, y: gy, tiled: false }));
  };

  const duplicateActiveLayer = () => {
    if (!activeLayer) return;
    const copy: WatermarkLayer = {
      ...activeLayer,
      id: `wm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: `${activeLayer.name} Copy`,
      x: Math.min(0.9, activeLayer.x + 0.06),
      y: Math.min(0.9, activeLayer.y + 0.06),
      // Share loaded Image element without stealing logoUrl ownership on delete unless unique
      logoUrl: undefined,
    };
    setLayers((prev) => [...prev, copy]);
    setSelectedLayerId(copy.id);
  };

  const deleteLayer = (id: string) => {
    if (layers.length <= 1) return;
    const target = layers.find((l) => l.id === id);
    if (target?.logoUrl) URL.revokeObjectURL(target.logoUrl);
    const next = layers.filter((l) => l.id !== id);
    setLayers(next);
    if (selectedLayerId === id && next[0]) {
      setSelectedLayerId(next[0].id);
    }
  };

  const exportSingle = async (item: BaseImageItem) => {
    const outCanvas = document.createElement('canvas');
    renderCompositeToCanvas(outCanvas, item, null, false);
    const mime =
      exportFormat === 'jpeg'
        ? 'image/jpeg'
        : exportFormat === 'webp'
        ? 'image/webp'
        : 'image/png';
    const ext = exportFormat === 'jpeg' ? 'jpg' : exportFormat;
    const dataUrl = outCanvas.toDataURL(mime, jpegQuality / 100);
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${item.file.name.replace(/\.[^.]+$/, '')}-watermarked.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const exportAllZip = async () => {
    if (baseImages.length === 0) return;
    if (baseImages.length === 1) {
      await exportSingle(baseImages[0]);
      return;
    }
    setExporting(true);
    try {
      const zip = new JSZip();
      const mime =
        exportFormat === 'jpeg'
          ? 'image/jpeg'
          : exportFormat === 'webp'
          ? 'image/webp'
          : 'image/png';
      const ext = exportFormat === 'jpeg' ? 'jpg' : exportFormat;

      for (let i = 0; i < baseImages.length; i++) {
        const item = baseImages[i];
        const outCanvas = document.createElement('canvas');
        renderCompositeToCanvas(outCanvas, item, null, false);
        const dataUrl = outCanvas.toDataURL(mime, jpegQuality / 100);
        const base64 = dataUrl.split(',')[1];
        if (base64) {
          zip.file(
            `${item.file.name.replace(/\.[^.]+$/, '')}-watermarked.${ext}`,
            base64,
            { base64: true }
          );
        }
      }

      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `watermarked-images-${Date.now()}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {!activeBase ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingBase(true);
          }}
          onDragLeave={() => setIsDraggingBase(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingBase(false);
            void addBaseFiles(e.dataTransfer.files);
          }}
          className={`w-full max-w-xl mx-auto border-2 border-dashed rounded-2xl px-5 py-7 text-center transition-all cursor-pointer relative group ${
            isDraggingBase
              ? 'border-accent bg-accent/10'
              : 'border-border bg-bg-secondary/35 hover:border-accent/60 hover:bg-bg-secondary/60'
          }`}
        >
          <input
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => {
              if (e.target.files) void addBaseFiles(e.target.files);
              e.target.value = '';
            }}
            aria-label="Upload photos to watermark"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div className="flex flex-col items-center">
            <div className="w-11 h-11 bg-accent/10 text-accent rounded-xl mb-3 flex items-center justify-center group-hover:scale-105 transition-transform">
              <Layers className="w-5 h-5" />
            </div>
            <p className="font-bold text-base text-text-primary mb-1">
              Select or Drop Photo(s) to Watermark
            </p>
            <p className="text-text-muted text-xs mb-3.5">
              Add custom text watermarks, PNG/SVG logos, signatures, tiled patterns & batch export as ZIP
            </p>
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent group-hover:bg-accent-hover text-white text-sm font-semibold shadow-sm transition-colors">
              <Upload className="w-4 h-4" /> Select Image(s)
            </span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
          {/* Left Studio Controls */}
          <div className="lg:col-span-5 bg-surface border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm order-2 lg:order-1">
            {/* Add Watermark Layer Buttons */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm sm:text-base flex items-center gap-2">
                  <Layers className="w-4 h-4 text-accent" /> Watermark Layers ({layers.length})
                </h3>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const nl = createTextLayer({
                        name: `Text ${layers.filter((l) => l.kind === 'text').length + 1}`,
                        x: 0.5,
                        y: 0.85,
                        rotation: 0,
                      });
                      setLayers((prev) => [...prev, nl]);
                      setSelectedLayerId(nl.id);
                    }}
                    className="btn bs px-2.5 py-1 text-xs gap-1"
                  >
                    <Plus className="w-3 h-3" /> <Type className="w-3.5 h-3.5" /> Text
                  </button>
                  <label className="btn bp px-2.5 py-1 text-xs gap-1 cursor-pointer">
                    <Plus className="w-3 h-3" /> <ImageIcon className="w-3.5 h-3.5" /> Logo/Image
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        addLogoLayerFromFile(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>

              {/* Layer Pills */}
              <div className="flex flex-wrap gap-1.5">
                {layers.map((l) => (
                  <div
                    key={l.id}
                    onClick={() => setSelectedLayerId(l.id)}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer transition-all ${
                      activeLayer?.id === l.id
                        ? 'border-accent bg-accent/10 text-accent'
                        : 'border-border bg-bg-secondary/40 text-text-secondary'
                    }`}
                  >
                    {l.kind === 'text' ? <Type className="w-3 h-3" /> : <ImageIcon className="w-3 h-3" />}
                    <span className="max-w-[110px] truncate">
                      {l.kind === 'text' ? l.text || 'Text' : l.name}
                    </span>
                    {layers.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteLayer(l.id);
                        }}
                        aria-label="Delete layer"
                        className="hover:text-red-500 ml-0.5"
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Active Layer Editor */}
            {activeLayer && (
              <div className="rounded-xl border border-border bg-bg-secondary/35 p-3.5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-text-muted">
                    Editing: {activeLayer.kind === 'text' ? 'Text Layer' : 'Image / Logo Layer'}
                  </span>
                  <button
                    type="button"
                    onClick={duplicateActiveLayer}
                    className="text-xs font-semibold text-accent hover:underline flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" /> Duplicate
                  </button>
                </div>

                {activeLayer.kind === 'text' ? (
                  <>
                    <div className="fg">
                      <label className="fl text-xs">Watermark Text</label>
                      <input
                        type="text"
                        className="fi text-sm"
                        value={activeLayer.text}
                        onChange={(e) =>
                          updateActiveLayer((l) => ({ ...l, text: e.target.value }))
                        }
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <select
                        className="fi text-xs"
                        value={activeLayer.fontFamily}
                        onChange={(e) =>
                          updateActiveLayer((l) => ({ ...l, fontFamily: e.target.value }))
                        }
                      >
                        <option value='"Plus Jakarta Sans", Arial, sans-serif'>Modern Sans</option>
                        <option value='Georgia, "Times New Roman", serif'>Editorial Serif</option>
                        <option value='"JetBrains Mono", monospace'>Mono Code</option>
                        <option value='Impact, "Arial Black", sans-serif'>Bold Impact</option>
                        <option value='cursive'>Script Cursive</option>
                      </select>

                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => updateActiveLayer((l) => ({ ...l, bold: !l.bold }))}
                          className={`flex-1 rounded-lg border flex items-center justify-center ${
                            activeLayer.bold
                              ? 'bg-accent text-white border-accent'
                              : 'bg-surface border-border'
                          }`}
                          aria-label="Bold"
                        >
                          <Bold className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateActiveLayer((l) => ({ ...l, italic: !l.italic }))}
                          className={`flex-1 rounded-lg border flex items-center justify-center ${
                            activeLayer.italic
                              ? 'bg-accent text-white border-accent'
                              : 'bg-surface border-border'
                          }`}
                          aria-label="Italic"
                        >
                          <Italic className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="color"
                          aria-label="Text color"
                          value={activeLayer.color}
                          onChange={(e) =>
                            updateActiveLayer((l) => ({ ...l, color: e.target.value }))
                          }
                          className="w-9 h-9 rounded-lg border border-border cursor-pointer"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-semibold flex justify-between mb-0.5">
                          <span>Font Size</span>
                          <span>{activeLayer.fontSizePct}%</span>
                        </label>
                        <input
                          type="range"
                          min={2}
                          max={24}
                          step={0.5}
                          value={activeLayer.fontSizePct}
                          onChange={(e) =>
                            updateActiveLayer((l) => ({ ...l, fontSizePct: Number(e.target.value) }))
                          }
                          className="w-full accent-accent"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold flex justify-between mb-0.5">
                          <span>Outline</span>
                          <span>{activeLayer.strokeWidth}px</span>
                        </label>
                        <input
                          type="range"
                          min={0}
                          max={8}
                          value={activeLayer.strokeWidth}
                          onChange={(e) =>
                            updateActiveLayer((l) => ({ ...l, strokeWidth: Number(e.target.value) }))
                          }
                          className="w-full accent-accent"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={activeLayer.bgEnabled}
                          onChange={(e) =>
                            updateActiveLayer((l) => ({ ...l, bgEnabled: e.target.checked }))
                          }
                          className="accent-accent"
                        />
                        <span>Badge Box</span>
                      </label>
                      {activeLayer.bgEnabled && (
                        <input
                          type="color"
                          value={activeLayer.bgColor}
                          onChange={(e) =>
                            updateActiveLayer((l) => ({ ...l, bgColor: e.target.value }))
                          }
                          className="w-7 h-6 rounded border border-border cursor-pointer"
                        />
                      )}
                      {activeLayer.strokeWidth > 0 && (
                        <label className="flex items-center gap-1.5">
                          <span>Outline Color</span>
                          <input
                            type="color"
                            value={activeLayer.strokeColor}
                            onChange={(e) =>
                              updateActiveLayer((l) => ({ ...l, strokeColor: e.target.value }))
                            }
                            className="w-7 h-6 rounded border border-border cursor-pointer"
                          />
                        </label>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <label className="btn bs px-3 py-1.5 text-xs gap-1.5 cursor-pointer flex-1">
                        <ImagePlus className="w-3.5 h-3.5" /> Change Logo / Image
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            replaceSelectedLogoFile(e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => updateActiveLayer((l) => ({ ...l, flipH: !l.flipH }))}
                        className="btn bs p-1.5"
                        title="Flip Horizontal"
                      >
                        <FlipHorizontal className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateActiveLayer((l) => ({ ...l, flipV: !l.flipV }))}
                        className="btn bs p-1.5"
                        title="Flip Vertical"
                      >
                        <FlipVertical className="w-4 h-4" />
                      </button>
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold flex justify-between mb-0.5">
                        <span>Logo Size</span>
                        <span>{activeLayer.logoScalePct}% width</span>
                      </label>
                      <input
                        type="range"
                        min={5}
                        max={90}
                        value={activeLayer.logoScalePct}
                        onChange={(e) =>
                          updateActiveLayer((l) => ({ ...l, logoScalePct: Number(e.target.value) }))
                        }
                        className="w-full accent-accent"
                      />
                    </div>

                    <label className="flex items-center gap-2 p-2 rounded-lg border border-border bg-surface text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(activeLayer.removeWhiteBg)}
                        onChange={(e) =>
                          updateActiveLayer((l) => ({ ...l, removeWhiteBg: e.target.checked }))
                        }
                        className="accent-accent"
                      />
                      <span>Auto-Remove White Logo Background</span>
                    </label>
                  </>
                )}

                {/* Shared Transform, Opacity, Blend & Tiling Controls */}
                <div className="grid grid-cols-2 gap-3 pt-1 border-t border-border">
                  <div>
                    <label className="text-[11px] font-semibold flex justify-between mb-0.5">
                      <span>Opacity</span>
                      <span>{Math.round(activeLayer.opacity * 100)}%</span>
                    </label>
                    <input
                      type="range"
                      min={0.05}
                      max={1}
                      step={0.05}
                      value={activeLayer.opacity}
                      onChange={(e) =>
                        updateActiveLayer((l) => ({ ...l, opacity: Number(e.target.value) }))
                      }
                      className="w-full accent-accent"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold flex justify-between mb-0.5">
                      <span>Rotation</span>
                      <span>{activeLayer.rotation}°</span>
                    </label>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      value={activeLayer.rotation}
                      onChange={(e) =>
                        updateActiveLayer((l) => ({ ...l, rotation: Number(e.target.value) }))
                      }
                      className="w-full accent-accent"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 items-center">
                  <select
                    className="fi py-1.5 text-xs"
                    value={activeLayer.blendMode}
                    onChange={(e) =>
                      updateActiveLayer((l) => ({ ...l, blendMode: e.target.value as BlendMode }))
                    }
                  >
                    <option value="source-over">Blend: Normal</option>
                    <option value="multiply">Blend: Multiply</option>
                    <option value="screen">Blend: Screen</option>
                    <option value="overlay">Blend: Overlay</option>
                    <option value="soft-light">Blend: Soft Light</option>
                  </select>

                  <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeLayer.tiled}
                      onChange={(e) =>
                        updateActiveLayer((l) => ({ ...l, tiled: e.target.checked }))
                      }
                      className="accent-accent"
                    />
                    <Grid className="w-3.5 h-3.5 text-accent" />
                    <span>Tile Repeat</span>
                  </label>
                </div>

                {activeLayer.tiled ? (
                  <div>
                    <label className="text-[11px] font-semibold flex justify-between mb-0.5">
                      <span>Tile Pattern Spacing</span>
                      <span>{Math.round(activeLayer.tileGap * 100)}%</span>
                    </label>
                    <input
                      type="range"
                      min={0.14}
                      max={0.7}
                      step={0.02}
                      value={activeLayer.tileGap}
                      onChange={(e) =>
                        updateActiveLayer((l) => ({ ...l, tileGap: Number(e.target.value) }))
                      }
                      className="w-full accent-accent"
                    />
                  </div>
                ) : (
                  <div className="space-y-1">
                    <span className="text-[11px] font-semibold text-text-secondary">
                      Quick Position Snap (or drag on photo)
                    </span>
                    <div className="grid grid-cols-3 gap-1 w-32">
                      {[
                        [0.14, 0.14],
                        [0.5, 0.14],
                        [0.86, 0.14],
                        [0.14, 0.5],
                        [0.5, 0.5],
                        [0.86, 0.5],
                        [0.14, 0.86],
                        [0.5, 0.86],
                        [0.86, 0.86],
                      ].map(([gx, gy], idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => snapActiveToGrid(gx, gy)}
                          className={`h-5 rounded border text-[10px] ${
                            Math.abs(activeLayer.x - gx) < 0.05 && Math.abs(activeLayer.y - gy) < 0.05
                              ? 'bg-accent text-white border-accent'
                              : 'bg-surface border-border hover:border-accent'
                          }`}
                        >
                          •
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Base Photo Adjustments */}
            <details className="rounded-xl border border-border bg-bg-secondary/30 p-3">
              <summary className="text-xs font-bold cursor-pointer select-none">
                Base Image Adjustments (Rotate, Brightness, Contrast)
              </summary>
              <div className="pt-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setBaseRotate((r) => (r + 90) % 360)}
                    className="btn bs px-2.5 py-1 text-xs gap-1"
                  >
                    <RotateCw className="w-3.5 h-3.5" /> Rotate 90° ({baseRotate}°)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBaseRotate(0);
                      setBaseBrightness(100);
                      setBaseContrast(100);
                      setBaseSaturation(100);
                    }}
                    className="text-xs font-semibold text-accent hover:underline"
                  >
                    Reset Photo
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <span>Bright {baseBrightness}%</span>
                    <input
                      type="range"
                      min={50}
                      max={160}
                      value={baseBrightness}
                      onChange={(e) => setBaseBrightness(Number(e.target.value))}
                      className="w-full accent-accent"
                    />
                  </div>
                  <div>
                    <span>Contrast {baseContrast}%</span>
                    <input
                      type="range"
                      min={50}
                      max={160}
                      value={baseContrast}
                      onChange={(e) => setBaseContrast(Number(e.target.value))}
                      className="w-full accent-accent"
                    />
                  </div>
                  <div>
                    <span>Sat {baseSaturation}%</span>
                    <input
                      type="range"
                      min={0}
                      max={180}
                      value={baseSaturation}
                      onChange={(e) => setBaseSaturation(Number(e.target.value))}
                      className="w-full accent-accent"
                    />
                  </div>
                </div>
              </div>
            </details>

            {/* Export Controls */}
            <div className="space-y-2 pt-1">
              <div className="flex gap-2">
                <select
                  className="fi py-2 text-xs font-semibold"
                  value={exportFormat}
                  onChange={(e) => setExportFormat(e.target.value as 'png' | 'jpeg' | 'webp')}
                >
                  <option value="png">PNG (Lossless)</option>
                  <option value="jpeg">JPG ({jpegQuality}%)</option>
                  <option value="webp">WebP ({jpegQuality}%)</option>
                </select>
                {exportFormat !== 'png' && (
                  <input
                    type="range"
                    min={60}
                    max={100}
                    value={jpegQuality}
                    onChange={(e) => setJpegQuality(Number(e.target.value))}
                    className="flex-1 accent-accent"
                  />
                )}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void exportSingle(activeBase)}
                  className="btn bp flex-1 gap-1.5 text-xs sm:text-sm"
                >
                  <Download className="w-4 h-4" />
                  Download Current
                </button>
                {baseImages.length > 1 && (
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void exportAllZip()}
                    className="btn bs flex-1 gap-1.5 text-xs sm:text-sm"
                  >
                    {exporting ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <FileArchive className="w-4 h-4" />
                    )}
                    Download All ({baseImages.length}) ZIP
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right Live Interactive Canvas */}
          <div className="lg:col-span-7 bg-surface border border-border rounded-2xl p-4 sm:p-5 flex flex-col gap-3 shadow-sm order-1 lg:order-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-text-secondary flex items-center gap-1.5">
                <Move className="w-3.5 h-3.5 text-accent" />
                Drag text or logo directly on the image • {activeBase.img.naturalWidth} ×{' '}
                {activeBase.img.naturalHeight} px
              </span>

              <div className="flex items-center gap-2">
                <label className="btn bs px-3 py-1.5 text-xs gap-1 cursor-pointer">
                  <ImagePlus className="w-3.5 h-3.5" /> + Add Photo
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) void addBaseFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    baseImages.forEach((b) => URL.revokeObjectURL(b.url));
                    setBaseImages([]);
                    setActiveImageIdx(0);
                  }}
                  className="btn bs px-3 py-1.5 text-xs text-red-500 gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Clear
                </button>
              </div>
            </div>

            <div
              className="flex-1 flex items-center justify-center rounded-xl p-3 sm:p-4 min-h-[340px] border border-border overflow-hidden"
              style={{
                backgroundImage:
                  'linear-gradient(45deg, #e5e7eb 25%, transparent 25%), linear-gradient(-45deg, #e5e7eb 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e5e7eb 75%), linear-gradient(-45deg, transparent 75%, #e5e7eb 75%)',
                backgroundSize: '20px 20px',
                backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
              }}
            >
              <canvas
                ref={previewCanvasRef}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerCancel={handleCanvasPointerUp}
                className="max-w-full max-h-[540px] w-auto h-auto rounded shadow-xl cursor-move touch-none"
              />
            </div>

            {baseImages.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {baseImages.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveImageIdx(idx)}
                    className={`relative shrink-0 w-16 h-16 rounded-lg overflow-hidden border-2 transition-all ${
                      activeImageIdx === idx
                        ? 'border-accent ring-2 ring-accent/30'
                        : 'border-border opacity-75 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={item.url}
                      alt={item.file.name}
                      className="w-full h-full object-cover"
                    />
                    {activeImageIdx === idx && (
                      <CheckCircle2 className="w-4 h-4 text-accent bg-white rounded-full absolute bottom-1 right-1" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
