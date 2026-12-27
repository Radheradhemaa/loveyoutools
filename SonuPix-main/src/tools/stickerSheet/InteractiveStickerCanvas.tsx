import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, FlipHorizontal, RotateCw, Trash2, ArrowUp, ArrowDown, Upload } from 'lucide-react';
import {
  drawStickerUnit,
  getEffectiveBorderColor,
  getEffectiveBorderWidth,
  getEffectiveShape,
} from './renderer';
import {
  resolveSheetBgHex,
  type PaperSpec,
  type PlacedSticker,
  type StickerItem,
  type StickerSheetSettings,
} from './types';

interface InteractiveStickerCanvasProps {
  pageSpec: PaperSpec;
  placements: PlacedSticker[];
  settings: StickerSheetSettings;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onUpdateItem: (id: string, patch: Partial<StickerItem>, commitHistory?: boolean) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onLayerMove: (id: string, dir: 'front' | 'back') => void;
  onDropFiles: (files: FileList, xMm?: number, yMm?: number) => void;
}

const PREVIEW_PX_PER_MM = 3.2;

/**
 * Caches a single rendered sticker preview as an object URL so dragging/resizing/rotating
 * stays locked at 60fps even with dozens of die-cut vinyl stickers on the sheet.
 */
function CachedStickerArt({
  placement,
  settings,
}: {
  placement: PlacedSticker;
  settings: StickerSheetSettings;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const { item } = placement;
  const shape = getEffectiveShape(item, settings);
  const borderMm = getEffectiveBorderWidth(item, settings);
  const borderColor = getEffectiveBorderColor(item, settings);

  // Quantize w/h slightly so minor resize steps don't thrash silhouette generation
  const qW = Math.max(12, Math.round(placement.wMm / 2) * 2);
  const qH = Math.max(12, Math.round(placement.hMm / 2) * 2);

  useEffect(() => {
    let active = true;
    let objUrl: string | null = null;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!active) return;
      const pxW = Math.max(32, Math.round(qW * PREVIEW_PX_PER_MM));
      const pxH = Math.max(32, Math.round(qH * PREVIEW_PX_PER_MM));
      const padExtra = settings.dropShadow ? Math.round(PREVIEW_PX_PER_MM * 4) : 4;
      const canvas = document.createElement('canvas');
      canvas.width = pxW + padExtra * 2;
      canvas.height = pxH + padExtra * 2;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.translate(canvas.width / 2, canvas.height / 2);
      drawStickerUnit(ctx, img, item, pxW, pxH, PREVIEW_PX_PER_MM, settings, {
        drawCutLine: settings.cutLineEnabled,
        drawShadow: settings.dropShadow,
      });

      canvas.toBlob((blob) => {
        if (!active || !blob) return;
        objUrl = URL.createObjectURL(blob);
        setUrl(objUrl);
      }, 'image/png');
    };
    img.src = item.src;

    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [
    item.src,
    item.flipX,
    shape,
    borderMm,
    borderColor,
    qW,
    qH,
    settings.cutLineEnabled,
    settings.cutLineStyle,
    settings.cutLineColor,
    settings.cutLineOffsetMm,
    settings.dropShadow,
  ]);

  if (!url) {
    return (
      <img
        src={item.src}
        alt={item.name}
        draggable={false}
        className="w-full h-full object-contain opacity-60 pointer-events-none select-none"
      />
    );
  }

  return (
    <img
      src={url}
      alt={item.name}
      draggable={false}
      className="w-full h-full object-contain pointer-events-none select-none"
      style={{ transform: settings.dropShadow ? 'scale(1.06)' : undefined }}
    />
  );
}

interface DragSession {
  mode: 'move' | 'resize' | 'rotate';
  itemId: string;
  startX: number;
  startY: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
  origRot: number;
  centerClientX: number;
  centerClientY: number;
  startAngle: number;
}

export default function InteractiveStickerCanvas({
  pageSpec,
  placements,
  settings,
  selectedId,
  onSelect,
  onUpdateItem,
  onDuplicate,
  onDelete,
  onLayerMove,
  onDropFiles,
}: InteractiveStickerCanvasProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const [dragState, setDragState] = useState<DragSession | null>(null);
  const [snapGuideX, setSnapGuideX] = useState<number | null>(null);
  const [snapGuideY, setSnapGuideY] = useState<number | null>(null);
  const [isFileHover, setIsFileHover] = useState(false);

  const bgHex = resolveSheetBgHex(settings);
  const aspectRatio = `${pageSpec.widthMm} / ${pageSpec.heightMm}`;

  const getPxToMm = () => {
    const el = sheetRef.current;
    if (!el) return { x: 1, y: 1 };
    const rect = el.getBoundingClientRect();
    return {
      x: pageSpec.widthMm / Math.max(1, rect.width),
      y: pageSpec.heightMm / Math.max(1, rect.height),
    };
  };

  useEffect(() => {
    if (!dragState) return;

    const handleMove = (e: PointerEvent) => {
      const ratio = getPxToMm();
      const dxMm = (e.clientX - dragState.startX) * ratio.x;
      const dyMm = (e.clientY - dragState.startY) * ratio.y;

      if (dragState.mode === 'move') {
        let nx = dragState.origX + dxMm;
        let ny = dragState.origY + dyMm;
        let gx: number | null = null;
        let gy: number | null = null;

        if (settings.snapToGrid) {
          const cx = nx + dragState.origW / 2;
          const cy = ny + dragState.origH / 2;
          const sheetCx = pageSpec.widthMm / 2;
          const sheetCy = pageSpec.heightMm / 2;
          const snapThresh = 2.5;

          if (Math.abs(cx - sheetCx) < snapThresh) {
            nx = sheetCx - dragState.origW / 2;
            gx = 50;
          } else if (Math.abs(nx - settings.marginMm) < snapThresh) {
            nx = settings.marginMm;
            gx = (settings.marginMm / pageSpec.widthMm) * 100;
          } else if (Math.abs(nx + dragState.origW - (pageSpec.widthMm - settings.marginMm)) < snapThresh) {
            nx = pageSpec.widthMm - settings.marginMm - dragState.origW;
            gx = ((pageSpec.widthMm - settings.marginMm) / pageSpec.widthMm) * 100;
          }

          if (Math.abs(cy - sheetCy) < snapThresh) {
            ny = sheetCy - dragState.origH / 2;
            gy = 50;
          } else if (Math.abs(ny - settings.marginMm) < snapThresh) {
            ny = settings.marginMm;
            gy = (settings.marginMm / pageSpec.heightMm) * 100;
          } else if (Math.abs(ny + dragState.origH - (pageSpec.heightMm - settings.marginMm)) < snapThresh) {
            ny = pageSpec.heightMm - settings.marginMm - dragState.origH;
            gy = ((pageSpec.heightMm - settings.marginMm) / pageSpec.heightMm) * 100;
          }
        }

        nx = Math.max(-dragState.origW * 0.4, Math.min(pageSpec.widthMm - dragState.origW * 0.6, nx));
        ny = Math.max(-dragState.origH * 0.4, Math.min(pageSpec.heightMm - dragState.origH * 0.6, ny));
        setSnapGuideX(gx);
        setSnapGuideY(gy);
        onUpdateItem(dragState.itemId, { xMm: Number(nx.toFixed(1)), yMm: Number(ny.toFixed(1)) }, false);
      } else if (dragState.mode === 'resize') {
        const delta = Math.max(dxMm, dyMm);
        const aspect = dragState.origW / Math.max(1, dragState.origH);
        const nw = Math.max(14, Math.min(pageSpec.widthMm - 6, dragState.origW + delta));
        const nh = Math.max(14, nw / aspect);
        onUpdateItem(dragState.itemId, { wMm: Number(nw.toFixed(1)), hMm: Number(nh.toFixed(1)) }, false);
      } else if (dragState.mode === 'rotate') {
        const ang = (Math.atan2(e.clientY - dragState.centerClientY, e.clientX - dragState.centerClientX) * 180) / Math.PI;
        let deg = dragState.origRot + (ang - dragState.startAngle);
        while (deg > 180) deg -= 360;
        while (deg < -180) deg += 360;
        if (e.shiftKey || Math.abs(deg) < 4) deg = e.shiftKey ? Math.round(deg / 15) * 15 : 0;
        onUpdateItem(dragState.itemId, { rotation: Math.round(deg) }, false);
      }
    };

    const handleUp = () => {
      setSnapGuideX(null);
      setSnapGuideY(null);
      setDragState(null);
      onUpdateItem(dragState.itemId, {}, true);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [dragState, onUpdateItem, pageSpec.heightMm, pageSpec.widthMm, settings.marginMm, settings.snapToGrid]);

  const startMove = (e: React.PointerEvent, p: PlacedSticker) => {
    if (settings.layoutMode !== 'freeform') {
      onSelect(p.item.id);
      return;
    }
    e.stopPropagation();
    onSelect(p.item.id);
    setDragState({
      mode: 'move',
      itemId: p.item.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: p.item.xMm,
      origY: p.item.yMm,
      origW: p.item.wMm,
      origH: p.item.hMm,
      origRot: p.item.rotation,
      centerClientX: 0,
      centerClientY: 0,
      startAngle: 0,
    });
  };

  const startResize = (e: React.PointerEvent, p: PlacedSticker) => {
    e.stopPropagation();
    setDragState({
      mode: 'resize',
      itemId: p.item.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: p.item.xMm,
      origY: p.item.yMm,
      origW: p.item.wMm,
      origH: p.item.hMm,
      origRot: p.item.rotation,
      centerClientX: 0,
      centerClientY: 0,
      startAngle: 0,
    });
  };

  const startRotate = (e: React.PointerEvent, p: PlacedSticker) => {
    e.stopPropagation();
    const sheetEl = sheetRef.current;
    if (!sheetEl) return;
    const rect = sheetEl.getBoundingClientRect();
    const cx = rect.left + ((p.xMm + p.wMm / 2) / pageSpec.widthMm) * rect.width;
    const cy = rect.top + ((p.yMm + p.hMm / 2) / pageSpec.heightMm) * rect.height;
    const startAngle = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
    setDragState({
      mode: 'rotate',
      itemId: p.item.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: p.item.xMm,
      origY: p.item.yMm,
      origW: p.item.wMm,
      origH: p.item.hMm,
      origRot: p.item.rotation,
      centerClientX: cx,
      centerClientY: cy,
      startAngle,
    });
  };

  const checkerBg = useMemo(
    () => ({
      backgroundImage:
        'linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)',
      backgroundSize: '18px 18px',
      backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0px',
      backgroundColor: '#f8fafc',
    }),
    []
  );

  const selectedPlacement = placements.find((p) => p.item.id === selectedId) || null;

  return (
    <div
      className="relative w-full flex flex-col items-center justify-center"
      onDragOver={(e) => {
        e.preventDefault();
        setIsFileHover(true);
      }}
      onDragLeave={() => setIsFileHover(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsFileHover(false);
        if (e.dataTransfer.files?.length) {
          const rect = sheetRef.current?.getBoundingClientRect();
          if (rect && rect.width > 0) {
            const xMm = ((e.clientX - rect.left) / rect.width) * pageSpec.widthMm;
            const yMm = ((e.clientY - rect.top) / rect.height) * pageSpec.heightMm;
            onDropFiles(e.dataTransfer.files, xMm, yMm);
          } else {
            onDropFiles(e.dataTransfer.files);
          }
        }
      }}
    >
      {/* Quick floating bar for selected sticker in freeform mode */}
      {selectedPlacement && settings.layoutMode === 'freeform' && (
        <div className="mb-2 flex flex-wrap items-center gap-1 bg-surface border border-border rounded-xl px-2 py-1 shadow-sm text-xs">
          <span className="font-semibold text-text-secondary max-w-[110px] truncate px-1">
            {selectedPlacement.item.name}
          </span>
          <button
            type="button"
            onClick={() => onUpdateItem(selectedPlacement.item.id, { flipX: !selectedPlacement.item.flipX }, true)}
            className="p-1.5 rounded-lg hover:bg-bg-secondary text-text-primary"
            title="Flip horizontal"
          >
            <FlipHorizontal className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              onUpdateItem(
                selectedPlacement.item.id,
                { rotation: ((selectedPlacement.item.rotation + 15 + 180) % 360) - 180 },
                true
              )
            }
            className="p-1.5 rounded-lg hover:bg-bg-secondary text-text-primary"
            title="Rotate +15°"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onLayerMove(selectedPlacement.item.id, 'front')}
            className="p-1.5 rounded-lg hover:bg-bg-secondary text-text-primary"
            title="Bring forward"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onLayerMove(selectedPlacement.item.id, 'back')}
            className="p-1.5 rounded-lg hover:bg-bg-secondary text-text-primary"
            title="Send backward"
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDuplicate(selectedPlacement.item.id)}
            className="p-1.5 rounded-lg hover:bg-bg-secondary text-text-primary"
            title="Duplicate"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(selectedPlacement.item.id)}
            className="p-1.5 rounded-lg hover:bg-red-500/10 text-red-500"
            title="Delete"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Printable Sheet */}
      <div
        ref={sheetRef}
        onClick={() => onSelect(null)}
        style={{
          aspectRatio,
          width: '100%',
          maxWidth: pageSpec.orientation === 'landscape' ? '760px' : '540px',
          ...(bgHex ? { backgroundColor: bgHex } : checkerBg),
        }}
        className={`relative rounded-lg shadow-xl border overflow-hidden select-none touch-none transition-shadow ${
          isFileHover ? 'border-accent ring-4 ring-accent/25' : 'border-black/15'
        }`}
      >
        {/* Optional 10mm visual grid */}
        {settings.showGrid && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              backgroundImage:
                settings.sheetBg === 'black'
                  ? 'linear-gradient(to right, rgba(255,255,255,0.09) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.09) 1px, transparent 1px)'
                  : 'linear-gradient(to right, rgba(15,23,42,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(15,23,42,0.08) 1px, transparent 1px)',
              backgroundSize: `${(10 / pageSpec.widthMm) * 100}% ${(10 / pageSpec.heightMm) * 100}%`,
            }}
          />
        )}

        {/* Margin safe guide */}
        <div
          className="absolute pointer-events-none border border-dashed border-sky-400/40"
          style={{
            left: `${(settings.marginMm / pageSpec.widthMm) * 100}%`,
            top: `${(settings.marginMm / pageSpec.heightMm) * 100}%`,
            right: `${(settings.marginMm / pageSpec.widthMm) * 100}%`,
            bottom: `${(settings.marginMm / pageSpec.heightMm) * 100}%`,
          }}
        />

        {/* Registration marks for Cricut/Silhouette */}
        {settings.cricutMarks && (
          <div className="absolute inset-0 pointer-events-none">
            <div
              className="absolute border-t-2 border-l-2 border-slate-900"
              style={{ left: '2.4%', top: '1.7%', width: '4.5%', height: '3.4%' }}
            />
            <div
              className="absolute border-t-2 border-r-2 border-slate-900"
              style={{ right: '2.4%', top: '1.7%', width: '4.5%', height: '3.4%' }}
            />
            <div
              className="absolute border-b-2 border-l-2 border-slate-900"
              style={{ left: '2.4%', bottom: '1.7%', width: '4.5%', height: '3.4%' }}
            />
            <div
              className="absolute border-b-2 border-r-2 border-slate-900"
              style={{ right: '2.4%', bottom: '1.7%', width: '4.5%', height: '3.4%' }}
            />
            <div
              className="absolute bg-slate-900"
              style={{ left: '2.9%', top: '2.1%', width: '1.2%', aspectRatio: '1 / 1' }}
            />
          </div>
        )}

        {/* Optional sheet header label */}
        {settings.headerLabel.trim() && (
          <div
            className="absolute left-0 right-0 text-center font-bold tracking-wide pointer-events-none truncate px-4"
            style={{
              top: `${((settings.marginMm + (settings.cricutMarks ? 3.5 : 0)) / pageSpec.heightMm) * 100}%`,
              fontSize: 'clamp(9px, 1.8vw, 13px)',
              color: settings.sheetBg === 'black' ? 'rgba(255,255,255,0.75)' : '#475569',
            }}
          >
            {settings.headerLabel.trim()}
          </div>
        )}

        {/* Snap guides */}
        {snapGuideX !== null && (
          <div
            className="absolute top-0 bottom-0 w-px bg-pink-500/80 pointer-events-none z-40"
            style={{ left: `${snapGuideX}%` }}
          />
        )}
        {snapGuideY !== null && (
          <div
            className="absolute left-0 right-0 h-px bg-pink-500/80 pointer-events-none z-40"
            style={{ top: `${snapGuideY}%` }}
          />
        )}

        {/* Stickers */}
        {placements.map((p) => {
          const isSelected = selectedId === p.item.id;
          return (
            <div
              key={p.placementId}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(p.item.id);
              }}
              onPointerDown={(e) => startMove(e, p)}
              style={{
                left: `${(p.xMm / pageSpec.widthMm) * 100}%`,
                top: `${(p.yMm / pageSpec.heightMm) * 100}%`,
                width: `${(p.wMm / pageSpec.widthMm) * 100}%`,
                height: `${(p.hMm / pageSpec.heightMm) * 100}%`,
                transform: p.rotation ? `rotate(${p.rotation}deg)` : undefined,
                zIndex: isSelected ? 30 : p.item.zIndex || 1,
              }}
              className={`absolute flex items-center justify-center ${
                settings.layoutMode === 'freeform' ? 'cursor-move' : 'cursor-pointer'
              } ${
                isSelected
                  ? 'ring-2 ring-accent ring-offset-1 rounded-sm'
                  : 'hover:ring-1 hover:ring-accent/50 rounded-sm'
              }`}
            >
              <CachedStickerArt placement={p} settings={settings} />

              {/* Freeform Resize & Rotate Handles */}
              {isSelected && settings.layoutMode === 'freeform' && (
                <>
                  <button
                    type="button"
                    aria-label="Rotate sticker"
                    onPointerDown={(e) => startRotate(e, p)}
                    className="absolute -top-6 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-white border-2 border-accent shadow flex items-center justify-center cursor-grab active:cursor-grabbing"
                    title="Drag to rotate (Shift = 15° snap)"
                  >
                    <RotateCw className="w-2.5 h-2.5 text-accent" />
                  </button>
                  <button
                    type="button"
                    aria-label="Resize sticker"
                    onPointerDown={(e) => startResize(e, p)}
                    className="absolute -bottom-2 -right-2 w-4 h-4 rounded-sm bg-accent border-2 border-white shadow cursor-nwse-resize"
                    title="Drag to resize"
                  />
                </>
              )}
            </div>
          );
        })}

        {/* File drag hover indicator */}
        {isFileHover && (
          <div className="absolute inset-0 bg-accent/15 backdrop-blur-[1px] flex flex-col items-center justify-center z-50 pointer-events-none">
            <Upload className="w-8 h-8 text-accent mb-1" />
            <span className="text-sm font-bold text-accent">Drop images to add stickers</span>
          </div>
        )}
      </div>
    </div>
  );
}
