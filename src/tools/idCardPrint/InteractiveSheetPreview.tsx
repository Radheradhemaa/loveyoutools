import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Crop,
  Grid,
  Magnet,
  Maximize2,
  Move,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CR80_HEIGHT_MM,
  CR80_RADIUS_MM,
  CR80_WIDTH_MM,
  type BoxOverrideMm,
  type CardSideImage,
  type DragAdjustMode,
  type FrameFitMode,
  type IdCardPrintSettings,
  type VariantMeta,
} from './types';
import type { CardBoxMm, ResolvedIdPage } from './renderer';

interface InteractiveSheetPreviewProps {
  page: ResolvedIdPage;
  settings: IdCardPrintSettings;
  meta: VariantMeta;
  selectedKey: string | null;
  hasAnyOverride: boolean;
  onSelectBox: (key: string | null) => void;
  onChangeOverrides: (updater: (prev: Record<string, BoxOverrideMm>) => Record<string, BoxOverrideMm>) => void;
  onResetAllOverrides: () => void;
  onToggleDragMode: (mode: DragAdjustMode) => void;
  onToggleSnap: (snap: boolean) => void;
  onDropFileOnBox: (cardId: string, side: 'front' | 'back', file: File) => void;
  onCropBox: (cardId: string, side: 'front' | 'back', tab?: 'crop' | 'frame') => void;
  onUpdateCardImage: (cardId: string, side: 'front' | 'back', patch: Partial<CardSideImage>) => void;
}

interface ActiveDragState {
  kind: 'move' | 'resize' | 'pan-inside';
  pointerId: number;
  startX: number;
  startY: number;
  sheetW: number;
  sheetH: number;
  frameW: number;
  frameH: number;
  initialPanX: number;
  initialPanY: number;
  primaryKey: string;
  targetKeys: string[];
  initialDxByKey: Record<string, number>;
  initialDyByKey: Record<string, number>;
  initialScaleByKey: Record<string, number>;
  initialBoxesByKey: Record<string, CardBoxMm>;
}

const SNAP_THRESHOLD_MM = 2.4;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function CardPreviewImg({
  image,
  alt,
  grayscale,
}: {
  image: CardSideImage;
  alt: string;
  grayscale: boolean;
}) {
  const [prepared, setPrepared] = useState<{ url: string; w: number; h: number } | null>(null);

  useEffect(() => {
    const needsCanvas = Boolean(image.crop) || image.rotation !== 0 || image.flipX;
    if (!needsCanvas) {
      setPrepared(null);
      return;
    }
    let active = true;
    let objectUrl: string | null = null;
    const crop = image.crop;
    const el = new Image();
    el.onload = () => {
      if (!active) return;
      const natW = el.naturalWidth || image.naturalWidth || 1;
      const natH = el.naturalHeight || image.naturalHeight || 1;
      const isQuarter = image.rotation === 90 || image.rotation === 270;
      const rotW = isQuarter ? natH : natW;
      const rotH = isQuarter ? natW : natH;

      const sx = crop ? clamp(crop.x, 0, 0.98) * rotW : 0;
      const sy = crop ? clamp(crop.y, 0, 0.98) * rotH : 0;
      const sw = crop ? Math.max(1, clamp(crop.w, 0.02, 1) * rotW) : rotW;
      const sh = crop ? Math.max(1, clamp(crop.h, 0.02, 1) * rotH) : rotH;

      const maxEdge = 720;
      const scale = Math.min(1, maxEdge / Math.max(sw, sh));
      const dw = Math.max(1, Math.round(sw * scale));
      const dh = Math.max(1, Math.round(sh * scale));

      const full = document.createElement('canvas');
      full.width = rotW;
      full.height = rotH;
      const fctx = full.getContext('2d');
      if (!fctx) return;
      fctx.translate(rotW / 2, rotH / 2);
      fctx.rotate((image.rotation * Math.PI) / 180);
      fctx.scale(image.flipX ? -1 : 1, 1);
      fctx.drawImage(el, -natW / 2, -natH / 2, natW, natH);

      const out = document.createElement('canvas');
      out.width = dw;
      out.height = dh;
      const octx = out.getContext('2d');
      if (!octx) return;
      octx.drawImage(full, sx, sy, sw, sh, 0, 0, dw, dh);
      out.toBlob(
        (blob) => {
          if (!active || !blob) return;
          objectUrl = URL.createObjectURL(blob);
          setPrepared({ url: objectUrl, w: dw, h: dh });
        },
        'image/jpeg',
        0.9
      );
    };
    el.src = image.src;
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [image.src, image.crop, image.rotation, image.flipX, image.naturalWidth, image.naturalHeight]);

  const filter = `brightness(${image.brightness}%) contrast(${image.contrast}%)${
    grayscale ? ' grayscale(100%)' : ''
  }`;
  const fitMode = image.fitMode ?? 'cover';
  const zoom = clamp(image.zoom ?? 1, 0.5, 3);
  const panX = clamp(image.panX ?? 0, -100, 100);
  const panY = clamp(image.panY ?? 0, -100, 100);
  const stretchX = clamp(image.stretchX ?? 1, 0.6, 1.6);
  const stretchY = clamp(image.stretchY ?? 1, 0.6, 1.6);

  const srcW = prepared ? prepared.w : image.naturalWidth || 1;
  const srcH = prepared ? prepared.h : image.naturalHeight || 1;
  const srcRatio = Math.max(0.05, srcW / Math.max(1, srcH));
  const dstRatio = CR80_WIDTH_MM / CR80_HEIGHT_MM;

  let baseWPct = 100;
  let baseHPct = 100;
  if (fitMode === 'stretch') {
    baseWPct = 100;
    baseHPct = 100;
  } else if (fitMode === 'contain') {
    if (srcRatio > dstRatio) {
      baseWPct = 100;
      baseHPct = (dstRatio / srcRatio) * 100;
    } else {
      baseHPct = 100;
      baseWPct = (srcRatio / dstRatio) * 100;
    }
  } else {
    if (srcRatio > dstRatio) {
      baseHPct = 100;
      baseWPct = (srcRatio / dstRatio) * 100;
    } else {
      baseWPct = 100;
      baseHPct = (dstRatio / srcRatio) * 100;
    }
  }

  return (
    <img
      src={prepared ? prepared.url : image.src}
      alt={alt}
      draggable={false}
      className="absolute max-w-none max-h-none pointer-events-none select-none"
      style={{
        left: '50%',
        top: '50%',
        width: `${baseWPct * zoom * stretchX}%`,
        height: `${baseHPct * zoom * stretchY}%`,
        transform: `translate(calc(-50% + ${panX}%), calc(-50% + ${panY}%))`,
        filter,
      }}
    />
  );
}

export default function InteractiveSheetPreview({
  page,
  settings,
  meta,
  selectedKey,
  hasAnyOverride,
  onSelectBox,
  onChangeOverrides,
  onResetAllOverrides,
  onToggleDragMode,
  onToggleSnap,
  onDropFileOnBox,
  onCropBox,
  onUpdateCardImage,
}: InteractiveSheetPreviewProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<ActiveDragState | null>(null);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [guideXMm, setGuideXMm] = useState<number | null>(null);
  const [guideYMm, setGuideYMm] = useState<number | null>(null);
  const [fileDropKey, setFileDropKey] = useState<string | null>(null);
  const [adjustInside, setAdjustInside] = useState(false);

  const selectedBox = useMemo(
    () => page.boxes.find((b) => b.key === selectedKey) ?? null,
    [page.boxes, selectedKey]
  );

  const handleBoxPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, box: CardBoxMm, kind: 'move' | 'resize') => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.stopPropagation();
      const sheet = sheetRef.current;
      if (!sheet) return;
      const rect = sheet.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      onSelectBox(box.key);

      const usePanInside = kind === 'move' && adjustInside && Boolean(box.image) && box.cardId !== 'empty';
      const boxRect = (e.currentTarget as HTMLElement).getBoundingClientRect();

      const moveAsPair = !usePanInside && kind === 'move' && settings.dragMode === 'pair';
      const targets = moveAsPair
        ? page.boxes.filter((b) => b.pairKey === box.pairKey)
        : [box];

      const initialDxByKey: Record<string, number> = {};
      const initialDyByKey: Record<string, number> = {};
      const initialScaleByKey: Record<string, number> = {};
      const initialBoxesByKey: Record<string, CardBoxMm> = {};

      for (const t of targets) {
        initialDxByKey[t.key] = t.dxMm;
        initialDyByKey[t.key] = t.dyMm;
        initialScaleByKey[t.key] = t.scaleMult;
        initialBoxesByKey[t.key] = t;
      }

      dragRef.current = {
        kind: usePanInside ? 'pan-inside' : kind,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        sheetW: rect.width,
        sheetH: rect.height,
        frameW: Math.max(1, boxRect.width),
        frameH: Math.max(1, boxRect.height),
        initialPanX: box.image?.panX ?? 0,
        initialPanY: box.image?.panY ?? 0,
        primaryKey: box.key,
        targetKeys: targets.map((t) => t.key),
        initialDxByKey,
        initialDyByKey,
        initialScaleByKey,
        initialBoxesByKey,
      };
      setDraggingKey(box.key);
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    },
    [adjustInside, onSelectBox, page.boxes, settings.dragMode]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const drag = dragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;

      const deltaXMm = ((e.clientX - drag.startX) / drag.sheetW) * page.pageWidthMm;
      const deltaYMm = ((e.clientY - drag.startY) / drag.sheetH) * page.pageHeightMm;

      if (drag.kind === 'pan-inside') {
        const primary = drag.initialBoxesByKey[drag.primaryKey];
        const dxPct = ((e.clientX - drag.startX) / drag.frameW) * 100;
        const dyPct = ((e.clientY - drag.startY) / drag.frameH) * 100;
        onUpdateCardImage(primary.cardId, primary.side, {
          panX: Number(clamp(drag.initialPanX + dxPct, -100, 100).toFixed(1)),
          panY: Number(clamp(drag.initialPanY + dyPct, -100, 100).toFixed(1)),
        });
        return;
      }

      if (drag.kind === 'resize') {
        const primary = drag.initialBoxesByKey[drag.primaryKey];
        const initScale = drag.initialScaleByKey[drag.primaryKey] ?? 1;
        const deltaRatio = (deltaXMm + deltaYMm * (primary.baseWMm / Math.max(1, primary.baseHMm))) / Math.max(1, primary.baseWMm * 2);
        const nextScale = clamp(initScale + deltaRatio * 1.6, 0.7, 1.4);

        onChangeOverrides((prev) => ({
          ...prev,
          [drag.primaryKey]: {
            dxMm: prev[drag.primaryKey]?.dxMm ?? primary.dxMm,
            dyMm: prev[drag.primaryKey]?.dyMm ?? primary.dyMm,
            scale: Number(nextScale.toFixed(3)),
          },
        }));
        return;
      }

      // Compute group bounding box for clamping & magnetic snapping
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const k of drag.targetKeys) {
        const b = drag.initialBoxesByKey[k];
        if (b.xMm < minX) minX = b.xMm;
        if (b.yMm < minY) minY = b.yMm;
        if (b.xMm + b.wMm > maxX) maxX = b.xMm + b.wMm;
        if (b.yMm + b.hMm > maxY) maxY = b.yMm + b.hMm;
      }

      let clampedDx = clamp(deltaXMm, -minX, page.pageWidthMm - maxX);
      let clampedDy = clamp(deltaYMm, -minY, page.pageHeightMm - maxY);

      let nextGuideX: number | null = null;
      let nextGuideY: number | null = null;

      if (settings.snapToGuides) {
        const grpCenterX = (minX + maxX) / 2 + clampedDx;
        const grpCenterY = (minY + maxY) / 2 + clampedDy;
        const sheetCenterX = page.pageWidthMm / 2;
        const sheetCenterY = page.pageHeightMm / 2;

        // Collect X & Y snap targets: sheet center + page margin + non-dragged sibling edges
        const xTargets: Array<{ value: number; kind: 'center' | 'edge' }> = [
          { value: sheetCenterX, kind: 'center' },
        ];
        const yTargets: Array<{ value: number; kind: 'center' | 'edge' }> = [
          { value: sheetCenterY, kind: 'center' },
        ];
        const targetSet = new Set(drag.targetKeys);
        for (const other of page.boxes) {
          if (targetSet.has(other.key)) continue;
          xTargets.push({ value: other.xMm, kind: 'edge' });
          xTargets.push({ value: other.xMm + other.wMm, kind: 'edge' });
          yTargets.push({ value: other.yMm, kind: 'edge' });
          yTargets.push({ value: other.yMm + other.hMm, kind: 'edge' });
        }

        // Check center snap first
        let bestXDiff = SNAP_THRESHOLD_MM;
        for (const t of xTargets) {
          if (t.kind === 'center') {
            const diff = t.value - grpCenterX;
            if (Math.abs(diff) < Math.abs(bestXDiff)) {
              bestXDiff = diff;
              nextGuideX = t.value;
            }
          } else {
            const diffLeft = t.value - (minX + clampedDx);
            if (Math.abs(diffLeft) < Math.abs(bestXDiff)) {
              bestXDiff = diffLeft;
              nextGuideX = t.value;
            }
            const diffRight = t.value - (maxX + clampedDx);
            if (Math.abs(diffRight) < Math.abs(bestXDiff)) {
              bestXDiff = diffRight;
              nextGuideX = t.value;
            }
          }
        }
        if (nextGuideX !== null) clampedDx += bestXDiff;

        let bestYDiff = SNAP_THRESHOLD_MM;
        for (const t of yTargets) {
          if (t.kind === 'center') {
            const diff = t.value - grpCenterY;
            if (Math.abs(diff) < Math.abs(bestYDiff)) {
              bestYDiff = diff;
              nextGuideY = t.value;
            }
          } else {
            const diffTop = t.value - (minY + clampedDy);
            if (Math.abs(diffTop) < Math.abs(bestYDiff)) {
              bestYDiff = diffTop;
              nextGuideY = t.value;
            }
            const diffBottom = t.value - (maxY + clampedDy);
            if (Math.abs(diffBottom) < Math.abs(bestYDiff)) {
              bestYDiff = diffBottom;
              nextGuideY = t.value;
            }
          }
        }
        if (nextGuideY !== null) clampedDy += bestYDiff;

        clampedDx = clamp(clampedDx, -minX, page.pageWidthMm - maxX);
        clampedDy = clamp(clampedDy, -minY, page.pageHeightMm - maxY);
      }

      setGuideXMm(nextGuideX);
      setGuideYMm(nextGuideY);

      onChangeOverrides((prev) => {
        const next = { ...prev };
        for (const k of drag.targetKeys) {
          next[k] = {
            ...next[k],
            dxMm: Number(((drag.initialDxByKey[k] ?? 0) + clampedDx).toFixed(2)),
            dyMm: Number(((drag.initialDyByKey[k] ?? 0) + clampedDy).toFixed(2)),
            scale: drag.initialScaleByKey[k] ?? 1,
          };
        }
        return next;
      });
    },
    [onChangeOverrides, onUpdateCardImage, page.boxes, page.pageHeightMm, page.pageWidthMm, settings.snapToGuides]
  );

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if already released
    }
    dragRef.current = null;
    setDraggingKey(null);
    setGuideXMm(null);
    setGuideYMm(null);
  }, []);

  const nudgeSelected = (dx: number, dy: number) => {
    if (!selectedBox) return;
    const targets =
      settings.dragMode === 'pair'
        ? page.boxes.filter((b) => b.pairKey === selectedBox.pairKey)
        : [selectedBox];
    onChangeOverrides((prev) => {
      const next = { ...prev };
      for (const b of targets) {
        next[b.key] = {
          dxMm: Number((b.dxMm + dx).toFixed(2)),
          dyMm: Number((b.dyMm + dy).toFixed(2)),
          scale: b.scaleMult,
        };
      }
      return next;
    });
  };

  const resetSelected = () => {
    if (!selectedBox) return;
    const targets =
      settings.dragMode === 'pair'
        ? page.boxes.filter((b) => b.pairKey === selectedBox.pairKey)
        : [selectedBox];
    onChangeOverrides((prev) => {
      const next = { ...prev };
      for (const b of targets) delete next[b.key];
      return next;
    });
  };

  const adjustSelectedScale = (delta: number) => {
    if (!selectedBox) return;
    const nextScale = Number(clamp(selectedBox.scaleMult + delta, 0.7, 1.4).toFixed(2));
    onChangeOverrides((prev) => ({
      ...prev,
      [selectedBox.key]: {
        dxMm: selectedBox.dxMm,
        dyMm: selectedBox.dyMm,
        scale: nextScale,
      },
    }));
  };

  const pctX = (mm: number) => `${(mm / page.pageWidthMm) * 100}%`;
  const pctY = (mm: number) => `${(mm / page.pageHeightMm) * 100}%`;

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5">
      {/* Compact Interactive Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] sm:text-[11px]">
        <div className="flex flex-wrap items-center gap-1">
          <div className="inline-flex rounded-md border border-border bg-bg-secondary p-0.5">
            <button
              type="button"
              onClick={() => {
                setAdjustInside(false);
                onToggleDragMode('pair');
              }}
              className={`px-2 py-0.5 rounded font-semibold flex items-center gap-1 transition-all ${
                !adjustInside && settings.dragMode === 'pair'
                  ? 'bg-accent text-white shadow-xs'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <Move className="w-3 h-3" /> Pair
            </button>
            <button
              type="button"
              onClick={() => {
                setAdjustInside(false);
                onToggleDragMode('individual');
              }}
              className={`px-2 py-0.5 rounded font-semibold flex items-center gap-1 transition-all ${
                !adjustInside && settings.dragMode === 'individual'
                  ? 'bg-accent text-white shadow-xs'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              Single
            </button>
            <button
              type="button"
              onClick={() => setAdjustInside(true)}
              className={`px-2 py-0.5 rounded font-semibold flex items-center gap-1 transition-all ${
                adjustInside
                  ? 'bg-accent text-white shadow-xs'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
              title="Drag inside any card frame to pan and scroll to zoom"
            >
              <Maximize2 className="w-3 h-3" /> Adjust Img
            </button>
          </div>

          <button
            type="button"
            onClick={() => onToggleSnap(!settings.snapToGuides)}
            className={`px-2 py-0.5 rounded-md border font-semibold flex items-center gap-1 transition-all ${
              settings.snapToGuides
                ? 'border-accent/40 bg-accent/10 text-accent'
                : 'border-border bg-bg-secondary text-text-secondary'
            }`}
          >
            <Magnet className="w-3 h-3" /> Snap
          </button>
        </div>

        {hasAnyOverride && (
          <button
            type="button"
            onClick={onResetAllOverrides}
            className="px-2 py-0.5 rounded-md border border-border bg-bg-secondary hover:border-accent/50 font-semibold text-text-primary flex items-center gap-1"
          >
            <Grid className="w-3 h-3 text-accent" /> Auto-Grid
          </button>
        )}
      </div>

      {/* Selected Card Micro-Control Bar */}
      {selectedBox && (
        <div className="rounded-lg border border-accent/25 bg-accent/5 px-2 py-1.5 text-[10px] space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-bold text-text-primary truncate">
                {selectedBox.cardLabel} · {selectedBox.side === 'front' ? 'Front' : 'Back'}
              </span>
              <span className="font-mono text-text-muted hidden sm:inline">
                {adjustInside
                  ? `Pan ${Math.round(selectedBox.image?.panX ?? 0)}%,${Math.round(selectedBox.image?.panY ?? 0)}% · Zoom ${Math.round((selectedBox.image?.zoom ?? 1) * 100)}%`
                  : `X:${selectedBox.xMm.toFixed(1)} Y:${selectedBox.yMm.toFixed(1)}mm · ${selectedBox.wMm.toFixed(1)}×${selectedBox.hMm.toFixed(1)}mm`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {selectedBox.image && selectedBox.cardId !== 'empty' && (
                <>
                  {(['cover', 'contain', 'stretch'] as FrameFitMode[]).map((fm) => {
                    const active = (selectedBox.image?.fitMode ?? 'cover') === fm;
                    const label = fm === 'cover' ? 'Fill' : fm === 'contain' ? 'Fit' : 'Stretch';
                    return (
                      <button
                        key={fm}
                        type="button"
                        onClick={() =>
                          onUpdateCardImage(
                            selectedBox.cardId,
                            selectedBox.side,
                            fm === 'stretch'
                              ? {
                                  fitMode: 'stretch',
                                  zoom: meta.defaultFrameAdjust[selectedBox.side].zoom,
                                  panX: meta.defaultFrameAdjust[selectedBox.side].panX,
                                  panY: meta.defaultFrameAdjust[selectedBox.side].panY,
                                  stretchX: meta.defaultFrameAdjust[selectedBox.side].stretchX,
                                  stretchY: meta.defaultFrameAdjust[selectedBox.side].stretchY,
                                }
                              : { fitMode: fm }
                          )
                        }
                        className={`px-2 h-6 rounded border font-bold ${
                          active ? 'bg-accent text-white border-accent' : 'bg-surface border-border hover:border-accent'
                        }`}
                        title={fm === 'stretch' ? 'Stretch image to exact CR80 frame' : fm === 'contain' ? 'Fit full image inside frame' : 'Fill frame edge to edge'}
                      >
                        {label}
                      </button>
                    );
                  })}

                  <span className="mx-0.5 h-4 w-px bg-border" />

                  <button
                    type="button"
                    onClick={() =>
                      onUpdateCardImage(selectedBox.cardId, selectedBox.side, {
                        zoom: Number(clamp((selectedBox.image?.zoom ?? 1) - 0.1, 0.5, 3).toFixed(2)),
                      })
                    }
                    className="w-6 h-6 rounded bg-surface border border-border flex items-center justify-center hover:border-accent"
                    title="Zoom image out"
                  >
                    <ZoomOut className="w-3 h-3" />
                  </button>
                  <span className="font-mono font-bold px-0.5">
                    {Math.round((selectedBox.image.zoom ?? 1) * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateCardImage(selectedBox.cardId, selectedBox.side, {
                        zoom: Number(clamp((selectedBox.image?.zoom ?? 1) + 0.1, 0.5, 3).toFixed(2)),
                      })
                    }
                    className="w-6 h-6 rounded bg-surface border border-border flex items-center justify-center hover:border-accent"
                    title="Zoom image in"
                  >
                    <ZoomIn className="w-3 h-3" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-accent/15">
            <div className="flex items-center gap-1">
              <span className="text-[10px] font-semibold text-text-muted mr-0.5">
                {adjustInside ? 'Move Img:' : 'Move Card:'}
              </span>
              <button
                type="button"
                onClick={() =>
                  adjustInside && selectedBox.image
                    ? onUpdateCardImage(selectedBox.cardId, selectedBox.side, { panX: clamp((selectedBox.image.panX ?? 0) - 2, -100, 100) })
                    : nudgeSelected(-1, 0)
                }
                className="w-6 h-6 rounded bg-surface border border-border flex items-center justify-center hover:border-accent"
                title="Move left"
              >
                <ArrowLeft className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() =>
                  adjustInside && selectedBox.image
                    ? onUpdateCardImage(selectedBox.cardId, selectedBox.side, { panX: clamp((selectedBox.image.panX ?? 0) + 2, -100, 100) })
                    : nudgeSelected(1, 0)
                }
                className="w-6 h-6 rounded bg-surface border border-border flex items-center justify-center hover:border-accent"
                title="Move right"
              >
                <ArrowRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() =>
                  adjustInside && selectedBox.image
                    ? onUpdateCardImage(selectedBox.cardId, selectedBox.side, { panY: clamp((selectedBox.image.panY ?? 0) - 2, -100, 100) })
                    : nudgeSelected(0, -1)
                }
                className="w-6 h-6 rounded bg-surface border border-border flex items-center justify-center hover:border-accent"
                title="Move up"
              >
                <ArrowUp className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() =>
                  adjustInside && selectedBox.image
                    ? onUpdateCardImage(selectedBox.cardId, selectedBox.side, { panY: clamp((selectedBox.image.panY ?? 0) + 2, -100, 100) })
                    : nudgeSelected(0, 1)
                }
                className="w-6 h-6 rounded bg-surface border border-border flex items-center justify-center hover:border-accent"
                title="Move down"
              >
                <ArrowDown className="w-3 h-3" />
              </button>

              {!adjustInside && (
                <>
                  <span className="mx-1 h-4 w-px bg-border" />
                  <span className="text-[10px] font-semibold text-text-muted">Frame:</span>
                  <button type="button" onClick={() => adjustSelectedScale(-0.05)} className="px-1.5 h-6 rounded bg-surface border border-border font-bold hover:border-accent" title="Shrink card 5%">
                    −
                  </button>
                  <span className="font-mono font-bold px-0.5">{Math.round(selectedBox.scaleMult * 100)}%</span>
                  <button type="button" onClick={() => adjustSelectedScale(0.05)} className="px-1.5 h-6 rounded bg-surface border border-border font-bold hover:border-accent" title="Grow card 5%">
                    +
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-1">
              {selectedBox.image && selectedBox.cardId !== 'empty' && (
                <>
                  <button
                    type="button"
                    onClick={() => onCropBox(selectedBox.cardId, selectedBox.side, 'frame')}
                    className="px-2 h-6 rounded bg-surface border border-border font-semibold flex items-center gap-1 hover:border-accent"
                    title="Zoom, move & stretch in frame"
                  >
                    <Maximize2 className="w-3 h-3" /> Fit & Stretch
                  </button>
                  <button
                    type="button"
                    onClick={() => onCropBox(selectedBox.cardId, selectedBox.side, 'crop')}
                    className="px-2 h-6 rounded bg-surface border border-border font-semibold flex items-center gap-1 hover:border-accent"
                    title="Crop card edges"
                  >
                    <Crop className="w-3 h-3" /> Crop
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  if (adjustInside && selectedBox.image) {
                    onUpdateCardImage(selectedBox.cardId, selectedBox.side, {
                      zoom: meta.defaultFrameAdjust[selectedBox.side].zoom,
                      panX: meta.defaultFrameAdjust[selectedBox.side].panX,
                      panY: meta.defaultFrameAdjust[selectedBox.side].panY,
                      stretchX: meta.defaultFrameAdjust[selectedBox.side].stretchX,
                      stretchY: meta.defaultFrameAdjust[selectedBox.side].stretchY,
                      fitMode: meta.defaultFrameAdjust[selectedBox.side].fitMode,
                    });
                  } else {
                    resetSelected();
                  }
                }}
                className="px-2 h-6 rounded bg-surface border border-border font-semibold flex items-center gap-1 hover:border-accent"
                title={adjustInside ? 'Reset image fit inside frame' : 'Reset card position & size'}
              >
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Interactive Paper Sheet */}
      <div className="flex-1 min-h-0 rounded-lg bg-bg-secondary/70 border border-border p-1.5 sm:p-2 flex items-center justify-center overflow-hidden">
        <div
          ref={sheetRef}
          className="relative bg-white shadow-lg border border-gray-300 select-none overflow-hidden max-w-full max-h-full"
          style={{
            aspectRatio: `${page.pageWidthMm} / ${page.pageHeightMm}`,
            height: page.pageWidthMm > page.pageHeightMm ? 'auto' : '100%',
            width: page.pageWidthMm > page.pageHeightMm ? '100%' : 'auto',
            backgroundImage: draggingKey
              ? 'linear-gradient(to right, rgba(99,102,241,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(99,102,241,0.08) 1px, transparent 1px)'
              : undefined,
            backgroundSize: draggingKey ? '8% 8%' : undefined,
          }}
          onPointerDown={() => onSelectBox(null)}
        >
          {/* Active Snap Guide Lines */}
          {guideXMm !== null && (
            <div
              className="pointer-events-none absolute top-0 bottom-0 z-30 border-l border-dashed border-accent"
              style={{ left: pctX(guideXMm) }}
            />
          )}
          {guideYMm !== null && (
            <div
              className="pointer-events-none absolute left-0 right-0 z-30 border-t border-dashed border-accent"
              style={{ top: pctY(guideYMm) }}
            />
          )}

          {/* Duplex Fold Dashed Lines */}
          {page.foldLinesMm.map((fl) => (
            <div
              key={fl.pairKey}
              className="pointer-events-none absolute z-20 border-l-2 border-dashed border-red-500/80"
              style={{
                left: pctX(fl.x1),
                top: pctY(fl.y1),
                height: pctY(fl.y2 - fl.y1),
              }}
            />
          ))}

          {/* Interactive Draggable Card Boxes */}
          {page.boxes.map((box) => {
            const isSelected = box.key === selectedKey;
            const isPairPeerSelected =
              !isSelected &&
              settings.dragMode === 'pair' &&
              selectedBox !== null &&
              selectedBox.pairKey === box.pairKey;
            const isDraggingThis = draggingKey === box.key;
            const isFileOver = fileDropKey === box.key;
            const radiusPct = settings.roundedCorners
              ? `${((CR80_RADIUS_MM * (settings.scalePercent / 100) * box.scaleMult) / box.wMm) * 100}% / ${((CR80_RADIUS_MM * (settings.scalePercent / 100) * box.scaleMult) / box.hMm) * 100}%`
              : '0px';
            const sideText =
              box.cardLabel && box.cardLabel !== 'Card 1'
                ? `${box.cardLabel} · ${box.side === 'front' ? 'Front' : 'Back'}`
                : box.side === 'front'
                  ? meta.frontLabel
                  : meta.backLabel;

            return (
              <div
                key={box.key}
                className={`absolute z-10 group cursor-grab active:cursor-grabbing ${
                  isDraggingThis ? 'z-40' : isSelected ? 'z-30' : ''
                }`}
                style={{
                  left: pctX(box.xMm),
                  top: pctY(box.yMm),
                  width: pctX(box.wMm),
                  height: pctY(box.hMm),
                  touchAction: 'none',
                }}
                onPointerDown={(e) => handleBoxPointerDown(e, box, 'move')}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onWheel={(e) => {
                  if (!adjustInside || !box.image || box.cardId === 'empty') return;
                  e.preventDefault();
                  e.stopPropagation();
                  const delta = e.deltaY < 0 ? 0.08 : -0.08;
                  const nextZoom = Math.max(0.5, Math.min(3, Number(((box.image.zoom ?? 1) + delta).toFixed(2))));
                  onUpdateCardImage(box.cardId, box.side, { zoom: nextZoom });
                  if (selectedKey !== box.key) onSelectBox(box.key);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setFileDropKey(box.key);
                }}
                onDragLeave={() => setFileDropKey((cur) => (cur === box.key ? null : cur))}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setFileDropKey(null);
                  const file = e.dataTransfer.files?.[0];
                  if (file && box.cardId !== 'empty') {
                    onDropFileOnBox(box.cardId, box.side, file);
                  }
                }}
              >
                {/* Optional label floating above card */}
                {settings.showLabels && (
                  <div
                    className="pointer-events-none absolute left-0 right-0 text-center font-bold text-gray-600 truncate"
                    style={{
                      bottom: '102%',
                      fontSize: 'clamp(7px, 1.1vw, 10px)',
                    }}
                  >
                    {sideText}
                  </div>
                )}

                {/* Scissor Cut Marks around box */}
                {settings.cutMarks && (
                  <>
                    <div className="pointer-events-none absolute -top-1.5 left-0 w-px h-1 bg-gray-400" />
                    <div className="pointer-events-none absolute top-0 -left-1.5 h-px w-1 bg-gray-400" />
                    <div className="pointer-events-none absolute -top-1.5 right-0 w-px h-1 bg-gray-400" />
                    <div className="pointer-events-none absolute top-0 -right-1.5 h-px w-1 bg-gray-400" />
                    <div className="pointer-events-none absolute -bottom-1.5 left-0 w-px h-1 bg-gray-400" />
                    <div className="pointer-events-none absolute bottom-0 -left-1.5 h-px w-1 bg-gray-400" />
                    <div className="pointer-events-none absolute -bottom-1.5 right-0 w-px h-1 bg-gray-400" />
                    <div className="pointer-events-none absolute bottom-0 -right-1.5 h-px w-1 bg-gray-400" />
                  </>
                )}

                {/* Card Visual Frame */}
                <div
                  className={`relative w-full h-full overflow-hidden flex items-center justify-center transition-shadow ${
                    box.image ? 'bg-white' : 'bg-slate-50'
                  } ${
                    isFileOver
                      ? 'ring-2 ring-accent ring-offset-1'
                      : isSelected
                        ? 'ring-2 ring-accent shadow-lg'
                        : isPairPeerSelected
                          ? 'ring-1 ring-accent/60'
                          : 'hover:ring-1 hover:ring-accent/40'
                  }`}
                  style={{
                    borderRadius: radiusPct,
                    border: settings.borderEnabled
                      ? `${Math.max(1, Math.round(settings.borderWidthPx * 0.75))}px solid ${settings.borderColor || '#000000'}`
                      : undefined,
                  }}
                >
                  {box.image ? (
                    <CardPreviewImg
                      image={box.image}
                      alt={sideText}
                      grayscale={settings.grayscale}
                    />
                  ) : (
                    <div className="text-center px-1 pointer-events-none">
                      <div className="text-[9px] sm:text-[10px] font-bold text-slate-400 leading-tight">
                        {sideText}
                      </div>
                      <div className="text-[8px] text-slate-300 mt-0.5 hidden sm:block">Drop image</div>
                    </div>
                  )}

                  {/* Quick drag pill on hover */}
                  <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute top-1 left-1 rounded bg-black/60 text-white px-1 py-0.5 text-[8px] font-semibold">
                    {adjustInside && box.image ? 'Pan Img' : 'Drag'}
                  </div>
                </div>

                {/* Corner Resize Handle on selected box */}
                {isSelected && (
                  <div
                    role="slider"
                    aria-label="Resize card"
                    aria-valuenow={Math.round(box.scaleMult * 100)}
                    tabIndex={0}
                    className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-accent border-2 border-white shadow cursor-nwse-resize z-40"
                    style={{ touchAction: 'none' }}
                    onPointerDown={(e) => handleBoxPointerDown(e, box, 'resize')}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      <p className="text-[10px] text-text-muted text-center">
        Drag cards to move · click a card to resize/crop · toggle <strong>Adjust Img</strong> to pan or zoom inside frame.
      </p>
    </div>
  );
}
