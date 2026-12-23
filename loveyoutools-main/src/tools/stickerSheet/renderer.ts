import {
  resolvePaperSpec,
  resolveSheetBgHex,
  type PaperSpec,
  type PlacedSticker,
  type StickerItem,
  type StickerShape,
  type StickerSheetSettings,
} from './types';

export function mmToPx(mm: number, dpi: number): number {
  return Math.round((mm / 25.4) * dpi);
}

/** Draw a geometric sticker shape path inside (x, y, w, h) */
export function traceShapePath(
  ctx: CanvasRenderingContext2D,
  shape: Exclude<StickerShape, 'die-cut'>,
  x: number,
  y: number,
  w: number,
  h: number
) {
  ctx.beginPath();
  if (shape === 'square') {
    ctx.rect(x, y, w, h);
  } else if (shape === 'rounded') {
    const r = Math.min(w, h) * 0.16;
    ctx.roundRect(x, y, w, h, r);
  } else if (shape === 'circle') {
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (shape === 'heart') {
    const cx = x + w / 2;
    const topY = y + h * 0.28;
    const bottomY = y + h * 0.96;
    ctx.moveTo(cx, bottomY);
    ctx.bezierCurveTo(x - w * 0.05, y + h * 0.64, x - w * 0.02, y + h * 0.02, cx, topY);
    ctx.bezierCurveTo(x + w * 1.02, y + h * 0.02, x + w * 1.05, y + h * 0.64, cx, bottomY);
  } else if (shape === 'star') {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const outerRx = w * 0.5;
    const outerRy = h * 0.5;
    const innerRx = outerRx * 0.68;
    const innerRy = outerRy * 0.68;
    const points = 10;
    for (let i = 0; i < points * 2; i++) {
      const ang = (i * Math.PI) / points - Math.PI / 2;
      const rx = i % 2 === 0 ? outerRx : innerRx;
      const ry = i % 2 === 0 ? outerRy : innerRy;
      const px = cx + Math.cos(ang) * rx;
      const py = cy + Math.sin(ang) * ry;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  }
  ctx.closePath();
}

/** Generate SVG path attribute for geometric shapes (in mm) for Cricut/Silhouette export */
function shapeToSvgElement(
  shape: Exclude<StickerShape, 'die-cut'>,
  x: number,
  y: number,
  w: number,
  h: number,
  strokeColor: string,
  dashed: boolean
): string {
  const dashAttr = dashed ? ` stroke-dasharray="2.5 1.8"` : '';
  const common = `fill="none" stroke="${strokeColor}" stroke-width="0.35"${dashAttr}`;
  if (shape === 'square') {
    return `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" ${common} />`;
  }
  if (shape === 'rounded') {
    const r = Math.min(w, h) * 0.16;
    return `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${r.toFixed(2)}" ry="${r.toFixed(2)}" ${common} />`;
  }
  if (shape === 'circle') {
    return `<ellipse cx="${(x + w / 2).toFixed(2)}" cy="${(y + h / 2).toFixed(2)}" rx="${(w / 2).toFixed(2)}" ry="${(h / 2).toFixed(2)}" ${common} />`;
  }
  if (shape === 'heart') {
    const cx = x + w / 2;
    const topY = y + h * 0.28;
    const bottomY = y + h * 0.96;
    const d = `M ${cx.toFixed(2)} ${bottomY.toFixed(2)} C ${(x - w * 0.05).toFixed(2)} ${(y + h * 0.64).toFixed(2)}, ${(x - w * 0.02).toFixed(2)} ${(y + h * 0.02).toFixed(2)}, ${cx.toFixed(2)} ${topY.toFixed(2)} C ${(x + w * 1.02).toFixed(2)} ${(y + h * 0.02).toFixed(2)}, ${(x + w * 1.05).toFixed(2)} ${(y + h * 0.64).toFixed(2)}, ${cx.toFixed(2)} ${bottomY.toFixed(2)} Z`;
    return `<path d="${d}" ${common} />`;
  }
  const cx = x + w / 2;
  const cy = y + h / 2;
  const outerRx = w * 0.5;
  const outerRy = h * 0.5;
  const innerRx = outerRx * 0.68;
  const innerRy = outerRy * 0.68;
  const pts: string[] = [];
  for (let i = 0; i < 20; i++) {
    const ang = (i * Math.PI) / 10 - Math.PI / 2;
    const rx = i % 2 === 0 ? outerRx : innerRx;
    const ry = i % 2 === 0 ? outerRy : innerRy;
    pts.push(`${(cx + Math.cos(ang) * rx).toFixed(2)},${(cy + Math.sin(ang) * ry).toFixed(2)}`);
  }
  return `<polygon points="${pts.join(' ')}" ${common} />`;
}

export function getEffectiveShape(item: StickerItem, settings: StickerSheetSettings): StickerShape {
  return item.shape === 'sheet-default' ? settings.defaultShape : item.shape;
}

export function getEffectiveBorderWidth(item: StickerItem, settings: StickerSheetSettings): number {
  return item.borderWidthMm !== null ? item.borderWidthMm : settings.borderWidthMm;
}

export function getEffectiveBorderColor(item: StickerItem, settings: StickerSheetSettings): string {
  return item.borderColor !== null ? item.borderColor : settings.borderColor;
}

export function computeStickerPaddingMm(item: StickerItem, settings: StickerSheetSettings): number {
  const border = getEffectiveBorderWidth(item, settings);
  const cutOff = settings.cutLineEnabled ? settings.cutLineOffsetMm + 0.6 : 0;
  return border + cutOff;
}

export function computeArtDimsForSize(
  item: StickerItem,
  maxArtMm: number
): { artW: number; artH: number } {
  const nw = Math.max(1, item.naturalWidth);
  const nh = Math.max(1, item.naturalHeight);
  const aspect = nw / nh;
  if (aspect >= 1) {
    return { artW: maxArtMm, artH: maxArtMm / aspect };
  }
  return { artW: maxArtMm * aspect, artH: maxArtMm };
}

/** Shelf bin-packing that automatically generates extra pages when needed */
export function computeAutoPackPages(
  items: StickerItem[],
  settings: StickerSheetSettings
): { pages: PlacedSticker[][]; totalPlacements: number; fillPercent: number } {
  const spec = resolvePaperSpec(settings);
  const margin = Math.max(2, settings.marginMm);
  const headerSpace = settings.headerLabel.trim() ? 9 : 0;
  const topStart = margin + headerSpace + (settings.cricutMarks ? 4 : 0);
  const bottomLimit = spec.heightMm - margin - (settings.cricutMarks ? 4 : 0);
  const leftStart = margin + (settings.cricutMarks ? 4 : 0);
  const rightLimit = spec.widthMm - margin - (settings.cricutMarks ? 4 : 0);
  const usableW = Math.max(20, rightLimit - leftStart);
  const usableH = Math.max(20, bottomLimit - topStart);
  const gap = Math.max(0, settings.gapMm);

  interface Entry {
    item: StickerItem;
    copyIdx: number;
    wMm: number;
    hMm: number;
    padMm: number;
  }

  const entries: Entry[] = [];
  for (const item of items) {
    const copies = Math.max(1, Math.min(40, Math.round(item.copies || 1)));
    const padMm = computeStickerPaddingMm(item, settings);
    const maxArt = Math.max(10, Math.min(item.sizeMm || settings.defaultSizeMm, Math.min(usableW, usableH) - padMm * 2));
    const { artW, artH } = computeArtDimsForSize(item, maxArt);

    // Account for rotated bounding box roughly
    const rad = (Math.abs(item.rotation) * Math.PI) / 180;
    const rawW = artW + padMm * 2;
    const rawH = artH + padMm * 2;
    const boxW = Math.min(usableW, Math.abs(rawW * Math.cos(rad)) + Math.abs(rawH * Math.sin(rad)));
    const boxH = Math.min(usableH, Math.abs(rawW * Math.sin(rad)) + Math.abs(rawH * Math.cos(rad)));

    for (let c = 0; c < copies; c++) {
      entries.push({ item, copyIdx: c, wMm: boxW, hMm: boxH, padMm });
    }
  }

  if (settings.packSort === 'largest-first') {
    entries.sort((a, b) => b.hMm - a.hMm || b.wMm - a.wMm);
  }

  const pages: PlacedSticker[][] = [[]];
  let pageIdx = 0;
  let curX = leftStart;
  let curY = topStart;
  let rowH = 0;

  for (const e of entries) {
    if (curX + e.wMm > rightLimit + 0.01 && curX > leftStart) {
      // New row
      curX = leftStart;
      curY += rowH + gap;
      rowH = 0;
    }
    if (curY + e.hMm > bottomLimit + 0.01 && pages[pageIdx].length > 0) {
      // New page
      pageIdx++;
      pages.push([]);
      curX = leftStart;
      curY = topStart;
      rowH = 0;
    }

    pages[pageIdx].push({
      placementId: `${e.item.id}_c${e.copyIdx}`,
      item: e.item,
      pageIndex: pageIdx,
      xMm: curX,
      yMm: curY,
      wMm: e.wMm,
      hMm: e.hMm,
      padMm: e.padMm,
      rotation: e.item.rotation,
    });

    curX += e.wMm + gap;
    rowH = Math.max(rowH, e.hMm);
  }

  // Center rows horizontally within each page for balanced sheets
  for (const page of pages) {
    // Group by nearly identical yMm
    const rows: PlacedSticker[][] = [];
    for (const p of page) {
      const existing = rows.find((r) => Math.abs(r[0].yMm - p.yMm) < 0.5);
      if (existing) existing.push(p);
      else rows.push([p]);
    }
    for (const row of rows) {
      const rowRight = Math.max(...row.map((r) => r.xMm + r.wMm));
      const rowLeft = Math.min(...row.map((r) => r.xMm));
      const shift = Math.max(0, (usableW - (rowRight - rowLeft)) / 2);
      for (const r of row) r.xMm += shift;
    }
  }

  const pageArea = usableW * usableH;
  const totalStickerArea = entries.reduce((sum, e) => sum + e.wMm * e.hMm, 0);
  const fillPercent = pageArea > 0 ? Math.min(100, Math.round((totalStickerArea / (pageArea * pages.length)) * 100)) : 0;

  return { pages, totalPlacements: entries.length, fillPercent };
}

/** Convert freeform StickerItem[] into PlacedSticker[][] grouped by pageIndex */
export function buildFreeformPages(
  items: StickerItem[],
  settings: StickerSheetSettings
): PlacedSticker[][] {
  const maxPage = items.reduce((m, it) => Math.max(m, it.pageIndex || 0), 0);
  const pages: PlacedSticker[][] = Array.from({ length: maxPage + 1 }, () => []);
  const sorted = [...items].sort((a, b) => a.zIndex - b.zIndex);
  for (const item of sorted) {
    const padMm = computeStickerPaddingMm(item, settings);
    const pIdx = Math.max(0, Math.min(maxPage, item.pageIndex || 0));
    pages[pIdx].push({
      placementId: item.id,
      item,
      pageIndex: pIdx,
      xMm: item.xMm,
      yMm: item.yMm,
      wMm: item.wMm,
      hMm: item.hMm,
      padMm,
      rotation: item.rotation,
    });
  }
  return pages;
}

/** Builds a dilated silhouette canvas in solid color (ultra-smooth vinyl die-cut border) */
function drawSolidSilhouette(
  targetCtx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLCanvasElement,
  srcW: number,
  srcH: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  radiusPx: number,
  color: string
) {
  if (radiusPx <= 0.4) return;

  // Create tinted copy of source once
  const tint = document.createElement('canvas');
  const tw = Math.max(4, Math.ceil(dw));
  const th = Math.max(4, Math.ceil(dh));
  tint.width = tw;
  tint.height = th;
  const tCtx = tint.getContext('2d');
  if (!tCtx) return;

  tCtx.drawImage(source, 0, 0, srcW, srcH, 0, 0, tw, th);
  tCtx.globalCompositeOperation = 'source-in';
  tCtx.fillStyle = color;
  tCtx.fillRect(0, 0, tw, th);

  // Stamp around concentric rings so even thick borders have zero gaps
  const rings = radiusPx > 14 ? [0.35, 0.7, 1] : radiusPx > 6 ? [0.55, 1] : [1];
  for (const rf of rings) {
    const r = radiusPx * rf;
    const steps = Math.max(12, Math.min(36, Math.ceil((2 * Math.PI * r) / 3)));
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      targetCtx.drawImage(tint, dx + Math.cos(a) * r, dy + Math.sin(a) * r);
    }
  }
  targetCtx.drawImage(tint, dx, dy);
}

/** Draws a single rendered sticker (border + optional cut outline + artwork) centered at origin */
export function drawStickerUnit(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  item: StickerItem,
  wPx: number,
  hPx: number,
  pxPerMm: number,
  settings: StickerSheetSettings,
  options: { drawCutLine?: boolean; drawShadow?: boolean; cutOnly?: boolean } = {}
) {
  const shape = getEffectiveShape(item, settings);
  const borderMm = getEffectiveBorderWidth(item, settings);
  const borderColor = getEffectiveBorderColor(item, settings);
  const borderPx = borderMm * pxPerMm;
  const cutOffPx = settings.cutLineEnabled ? (settings.cutLineOffsetMm + 0.6) * pxPerMm : 0;
  const padPx = borderPx + cutOffPx;

  const innerW = Math.max(4, wPx - padPx * 2);
  const innerH = Math.max(4, hPx - padPx * 2);

  // Fit original image aspect ratio inside inner box
  const nw = Math.max(1, img.naturalWidth);
  const nh = Math.max(1, img.naturalHeight);
  const fit = Math.min(innerW / nw, innerH / nh);
  const artW = nw * fit;
  const artH = nh * fit;

  const drawCut = (options.drawCutLine ?? true) && settings.cutLineEnabled;
  const drawShadow = (options.drawShadow ?? settings.dropShadow) && !options.cutOnly;

  const cx = 0;
  const cy = 0;
  const artX = cx - artW / 2;
  const artY = cy - artH / 2;

  ctx.save();
  if (item.flipX && !options.cutOnly) {
    // Flip applies cleanly to art, let's handle around art center below
  }

  if (shape === 'die-cut') {
    const workCanvas = document.createElement('canvas');
    const padCanvas = Math.ceil(padPx + 10);
    const workW = Math.max(16, Math.ceil(artW + padCanvas * 2));
    const workH = Math.max(16, Math.ceil(artH + padCanvas * 2));
    // Cap silhouette work size for fast interactive previews on large stickers
    const workScale = Math.min(1, 760 / Math.max(workW, workH));
    workCanvas.width = Math.max(8, Math.round(workW * workScale));
    workCanvas.height = Math.max(8, Math.round(workH * workScale));
    const wCtx = workCanvas.getContext('2d');

    if (wCtx) {
      const sArtW = artW * workScale;
      const sArtH = artH * workScale;
      const sArtX = (workCanvas.width - sArtW) / 2;
      const sArtY = (workCanvas.height - sArtH) / 2;
      const sBorderPx = borderPx * workScale;
      const sCutPx = Math.max(1, (settings.cutLineOffsetMm * pxPerMm) * workScale);

      // Prepare flipped source if needed
      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = Math.max(4, Math.ceil(sArtW));
      srcCanvas.height = Math.max(4, Math.ceil(sArtH));
      const sCtx = srcCanvas.getContext('2d');
      if (sCtx) {
        if (item.flipX) {
          sCtx.translate(srcCanvas.width, 0);
          sCtx.scale(-1, 1);
        }
        sCtx.drawImage(img, 0, 0, srcCanvas.width, srcCanvas.height);
      }

      if (drawCut) {
        // Outer dashed kiss-cut ring silhouette
        const outerR = sBorderPx + sCutPx + Math.max(1.2, 0.25 * pxPerMm * workScale);
        const innerR = sBorderPx + sCutPx;
        const cutLayer = document.createElement('canvas');
        cutLayer.width = workCanvas.width;
        cutLayer.height = workCanvas.height;
        const clCtx = cutLayer.getContext('2d');
        if (clCtx) {
          drawSolidSilhouette(clCtx, srcCanvas, srcCanvas.width, srcCanvas.height, sArtX, sArtY, sArtW, sArtH, outerR, settings.cutLineColor);
          const erase = document.createElement('canvas');
          erase.width = workCanvas.width;
          erase.height = workCanvas.height;
          const eCtx = erase.getContext('2d');
          if (eCtx) {
            drawSolidSilhouette(eCtx, srcCanvas, srcCanvas.width, srcCanvas.height, sArtX, sArtY, sArtW, sArtH, innerR, '#000');
            clCtx.globalCompositeOperation = 'destination-out';
            clCtx.drawImage(erase, 0, 0);
          }
          // For dashed die-cut line, apply radial checkerboard/stripe mask for clean kiss-cut aesthetic
          if (settings.cutLineStyle === 'dashed') {
            clCtx.globalCompositeOperation = 'destination-in';
            const dashPeriod = Math.max(6, Math.round(4.2 * pxPerMm * workScale));
            const half = Math.max(3, Math.round(dashPeriod * 0.56));
            clCtx.fillStyle = '#000';
            for (let y = -workCanvas.height; y < workCanvas.height * 2; y += dashPeriod) {
              for (let x = -workCanvas.width; x < workCanvas.width * 2; x += dashPeriod) {
                clCtx.fillRect(x, y, half, dashPeriod);
              }
            }
          }
          ctx.drawImage(cutLayer, -workW / 2, -workH / 2, workW, workH);
        }
      }

      if (!options.cutOnly) {
        if (sBorderPx > 0.3 || drawShadow) {
          const borderLayer = document.createElement('canvas');
          borderLayer.width = workCanvas.width;
          borderLayer.height = workCanvas.height;
          const bCtx = borderLayer.getContext('2d');
          if (bCtx) {
            drawSolidSilhouette(
              bCtx,
              srcCanvas,
              srcCanvas.width,
              srcCanvas.height,
              sArtX,
              sArtY,
              sArtW,
              sArtH,
              Math.max(0.5, sBorderPx),
              borderColor
            );
            ctx.save();
            if (drawShadow) {
              ctx.shadowColor = 'rgba(15, 23, 42, 0.22)';
              ctx.shadowBlur = Math.max(4, pxPerMm * 2.2);
              ctx.shadowOffsetX = 0;
              ctx.shadowOffsetY = Math.max(1, pxPerMm * 0.7);
            }
            ctx.drawImage(borderLayer, -workW / 2, -workH / 2, workW, workH);
            ctx.restore();
          }
        }

        // Draw crisp full-res artwork on top
        ctx.save();
        if (item.flipX) {
          ctx.scale(-1, 1);
        }
        ctx.drawImage(img, artX, artY, artW, artH);
        ctx.restore();
      }
    }
  } else {
    // Geometric vector shapes: circle, rounded, square, heart, star
    const bw = artW + borderPx * 2;
    const bh = artH + borderPx * 2;
    const shapeW = shape === 'circle' || shape === 'star' || shape === 'heart' ? Math.max(bw, bh) : bw;
    const shapeH = shape === 'circle' || shape === 'star' || shape === 'heart' ? Math.max(bw, bh) : bh;
    const sx = -shapeW / 2;
    const sy = -shapeH / 2;

    if (!options.cutOnly) {
      ctx.save();
      if (drawShadow) {
        ctx.shadowColor = 'rgba(15, 23, 42, 0.20)';
        ctx.shadowBlur = Math.max(4, pxPerMm * 2);
        ctx.shadowOffsetY = Math.max(1, pxPerMm * 0.6);
      }
      traceShapePath(ctx, shape, sx, sy, shapeW, shapeH);
      ctx.fillStyle = borderColor;
      ctx.fill();
      ctx.restore();

      // Clip art inside slightly inset shape
      const inset = borderPx;
      const iw = Math.max(4, shapeW - inset * 2);
      const ih = Math.max(4, shapeH - inset * 2);
      ctx.save();
      traceShapePath(ctx, shape, -iw / 2, -ih / 2, iw, ih);
      ctx.clip();
      const coverScale = shape === 'square' || shape === 'rounded'
        ? Math.min(iw / nw, ih / nh)
        : Math.max(iw / nw, ih / nh);
      const dw = nw * coverScale;
      const dh = nh * coverScale;
      if (item.flipX) ctx.scale(-1, 1);
      ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();
    }

    if (drawCut) {
      const cutPad = settings.cutLineOffsetMm * pxPerMm;
      ctx.save();
      traceShapePath(ctx, shape, sx - cutPad, sy - cutPad, shapeW + cutPad * 2, shapeH + cutPad * 2);
      ctx.strokeStyle = settings.cutLineColor;
      ctx.lineWidth = Math.max(1, 0.35 * pxPerMm);
      if (settings.cutLineStyle === 'dashed') {
        ctx.setLineDash([Math.max(4, 2.2 * pxPerMm), Math.max(3, 1.5 * pxPerMm)]);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
}

/** Draws Cricut/Silhouette-style registration L-marks around the sheet corners */
function drawRegistrationMarks(
  ctx: CanvasRenderingContext2D,
  wPx: number,
  hPx: number,
  pxPerMm: number
) {
  const inset = Math.round(5 * pxPerMm);
  const arm = Math.round(10 * pxPerMm);
  const thick = Math.max(2, Math.round(0.9 * pxPerMm));
  ctx.save();
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = thick;
  ctx.lineCap = 'square';

  // Top-left
  ctx.beginPath();
  ctx.moveTo(inset, inset + arm);
  ctx.lineTo(inset, inset);
  ctx.lineTo(inset + arm, inset);
  ctx.stroke();
  // Top-right
  ctx.beginPath();
  ctx.moveTo(wPx - inset - arm, inset);
  ctx.lineTo(wPx - inset, inset);
  ctx.lineTo(wPx - inset, inset + arm);
  ctx.stroke();
  // Bottom-left
  ctx.beginPath();
  ctx.moveTo(inset, hPx - inset - arm);
  ctx.lineTo(inset, hPx - inset);
  ctx.lineTo(inset + arm, hPx - inset);
  ctx.stroke();
  // Bottom-right
  ctx.beginPath();
  ctx.moveTo(wPx - inset - arm, hPx - inset);
  ctx.lineTo(wPx - inset, hPx - inset);
  ctx.lineTo(wPx - inset, hPx - inset - arm);
  ctx.stroke();

  // Registration black square at top-left corner for optical scanners
  const sq = Math.max(4, Math.round(2.5 * pxPerMm));
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(inset + thick, inset + thick, sq, sq);
  ctx.restore();
}

/** Load and cache HTMLImageElements for a list of placements */
async function loadPlacementImages(placements: PlacedSticker[]): Promise<Map<string, HTMLImageElement>> {
  const map = new Map<string, HTMLImageElement>();
  const unique = new Map<string, string>();
  for (const p of placements) {
    if (!unique.has(p.item.src)) unique.set(p.item.src, p.item.src);
  }
  await Promise.all(
    Array.from(unique.entries()).map(
      ([src]) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            map.set(src, img);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = src;
        })
    )
  );
  return map;
}

/** Renders an entire sticker sheet page to an offscreen HTMLCanvasElement */
export async function renderStickerSheetToCanvas(
  placements: PlacedSticker[],
  pageSpec: PaperSpec,
  settings: StickerSheetSettings,
  dpi: number,
  options: {
    forceTransparent?: boolean;
    drawCutLine?: boolean;
    drawShadow?: boolean;
    cutOnly?: boolean;
    drawGrid?: boolean;
  } = {}
): Promise<HTMLCanvasElement> {
  const pxPerMm = dpi / 25.4;
  const widthPx = mmToPx(pageSpec.widthMm, dpi);
  const heightPx = mmToPx(pageSpec.heightMm, dpi);

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const bgHex = options.forceTransparent || options.cutOnly ? null : resolveSheetBgHex(settings);
  if (bgHex) {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, widthPx, heightPx);
  }

  if (options.drawGrid && !options.cutOnly) {
    ctx.save();
    ctx.strokeStyle = settings.sheetBg === 'black' ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)';
    ctx.lineWidth = 1;
    const step = 10 * pxPerMm;
    for (let x = 0; x <= widthPx; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, heightPx);
      ctx.stroke();
    }
    for (let y = 0; y <= heightPx; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(widthPx, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (settings.cricutMarks && !options.cutOnly) {
    drawRegistrationMarks(ctx, widthPx, heightPx, pxPerMm);
  }

  if (settings.headerLabel.trim() && !options.cutOnly) {
    ctx.save();
    ctx.fillStyle = settings.sheetBg === 'black' ? 'rgba(255,255,255,0.75)' : '#475569';
    ctx.font = `700 ${Math.round(3.6 * pxPerMm)}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(settings.headerLabel.trim(), widthPx / 2, (settings.marginMm + (settings.cricutMarks ? 3.5 : 0)) * pxPerMm);
    ctx.restore();
  }

  const images = await loadPlacementImages(placements);

  for (const p of placements) {
    const img = images.get(p.item.src);
    if (!img) continue;
    const centerX = (p.xMm + p.wMm / 2) * pxPerMm;
    const centerY = (p.yMm + p.hMm / 2) * pxPerMm;
    const wPx = p.wMm * pxPerMm;
    const hPx = p.hMm * pxPerMm;

    ctx.save();
    ctx.translate(centerX, centerY);
    if (p.rotation) {
      ctx.rotate((p.rotation * Math.PI) / 180);
    }
    drawStickerUnit(ctx, img, p.item, wPx, hPx, pxPerMm, settings, {
      drawCutLine: options.drawCutLine ?? settings.includeCutLinesInExport,
      drawShadow: options.drawShadow ?? settings.dropShadow,
      cutOnly: options.cutOnly,
    });
    ctx.restore();
  }

  return canvas;
}

/** Exports true millimeter-accurate SVG cut lines for Cricut Design Space / Silhouette Studio */
export async function exportCutLinesSvg(
  placements: PlacedSticker[],
  pageSpec: PaperSpec,
  settings: StickerSheetSettings
): Promise<string> {
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${pageSpec.widthMm}mm" height="${pageSpec.heightMm}mm" viewBox="0 0 ${pageSpec.widthMm} ${pageSpec.heightMm}">`
  );
  parts.push(`<title>Sticker Sheet Cut Lines</title>`);

  if (settings.cricutMarks) {
    const i = 5;
    const a = 10;
    const w = pageSpec.widthMm;
    const h = pageSpec.heightMm;
    parts.push(
      `<g stroke="#000000" stroke-width="0.6" fill="none">` +
        `<polyline points="${i},${i + a} ${i},${i} ${i + a},${i}"/>` +
        `<polyline points="${w - i - a},${i} ${w - i},${i} ${w - i},${i + a}"/>` +
        `<polyline points="${i},${h - i - a} ${i},${h - i} ${i + a},${h - i}"/>` +
        `<polyline points="${w - i - a},${h - i} ${w - i},${h - i} ${w - i},${h - i - a}"/>` +
      `</g>`
    );
  }

  const images = await loadPlacementImages(placements);
  const dashed = settings.cutLineStyle === 'dashed';
  const stroke = settings.cutLineColor || '#E11D48';

  for (const p of placements) {
    const img = images.get(p.item.src);
    if (!img) continue;
    const shape = getEffectiveShape(p.item, settings);
    const borderMm = getEffectiveBorderWidth(p.item, settings);
    const padMm = borderMm + (settings.cutLineEnabled ? settings.cutLineOffsetMm : 0);
    const cx = p.xMm + p.wMm / 2;
    const cy = p.yMm + p.hMm / 2;
    const innerW = Math.max(4, p.wMm - p.padMm * 2);
    const innerH = Math.max(4, p.hMm - p.padMm * 2);
    const fit = Math.min(innerW / Math.max(1, img.naturalWidth), innerH / Math.max(1, img.naturalHeight));
    const artW = img.naturalWidth * fit;
    const artH = img.naturalHeight * fit;
    const cutW = artW + padMm * 2;
    const cutH = artH + padMm * 2;

    const transform = p.rotation ? ` transform="rotate(${p.rotation.toFixed(2)} ${cx.toFixed(2)} ${cy.toFixed(2)})"` : '';
    parts.push(`<g${transform}>`);
    if (shape === 'die-cut') {
      // Output rounded contour envelope for die-cut plotter compatibility
      const r = Math.min(cutW, cutH) * 0.22;
      const dashAttr = dashed ? ` stroke-dasharray="2.5 1.8"` : '';
      parts.push(
        `<rect x="${(cx - cutW / 2).toFixed(2)}" y="${(cy - cutH / 2).toFixed(2)}" width="${cutW.toFixed(2)}" height="${cutH.toFixed(2)}" rx="${r.toFixed(2)}" ry="${r.toFixed(2)}" fill="none" stroke="${stroke}" stroke-width="0.35"${dashAttr} />`
      );
    } else {
      const side = shape === 'circle' || shape === 'star' || shape === 'heart' ? Math.max(cutW, cutH) : 0;
      const sw = side || cutW;
      const sh = side || cutH;
      parts.push(shapeToSvgElement(shape, cx - sw / 2, cy - sh / 2, sw, sh, stroke, dashed));
    }
    parts.push(`</g>`);
  }

  parts.push(`</svg>`);
  return parts.join('\n');
}

export function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to export image'));
      },
      mime,
      quality
    );
  });
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
