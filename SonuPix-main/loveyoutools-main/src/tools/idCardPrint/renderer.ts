import {
  CR80_HEIGHT_MM,
  CR80_RADIUS_MM,
  CR80_WIDTH_MM,
  PAPER_SPECS,
  type BoxOverrideMm,
  type CardSideImage,
  type IdCardPair,
  type IdCardPrintSettings,
  type VariantMeta,
} from './types';

const MM_PER_INCH = 25.4;

export function mmToPx(mm: number, dpi: number): number {
  return Math.max(1, Math.round((mm / MM_PER_INCH) * dpi));
}

export interface ExpandedCardInstance {
  cardId: string;
  cardLabel: string;
  copyIndex: number; // 0-based copy index for this card
  front: CardSideImage | null;
  back: CardSideImage | null;
}

export interface CardBoxMm {
  key: string; // `${pageIndex}:${slotIndex}:${side}`
  pairKey: string; // `${pageIndex}:${slotIndex}`
  pageIndex: number;
  slotIndex: number;
  cardId: string;
  cardLabel: string;
  copyIndex: number;
  side: 'front' | 'back';
  image: CardSideImage | null;
  baseXMm: number;
  baseYMm: number;
  baseWMm: number;
  baseHMm: number;
  xMm: number;
  yMm: number;
  wMm: number;
  hMm: number;
  dxMm: number;
  dyMm: number;
  scaleMult: number;
}

export interface FoldLineMm {
  pairKey: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ResolvedIdPage {
  pageIndex: number;
  pageWidthMm: number;
  pageHeightMm: number;
  cardWidthMm: number;
  cardHeightMm: number;
  boxes: CardBoxMm[];
  foldLinesMm: FoldLineMm[];
}

export interface ResolvedIdSheetPlan {
  pageWidthMm: number;
  pageHeightMm: number;
  pairsPerPage: number;
  totalInstances: number;
  pages: ResolvedIdPage[];
}

export function expandCardPairs(cards: IdCardPair[]): ExpandedCardInstance[] {
  const out: ExpandedCardInstance[] = [];
  for (const card of cards) {
    const count = Math.max(1, Math.min(5, Math.round(card.copies || 1)));
    for (let c = 0; c < count; c++) {
      out.push({
        cardId: card.id,
        cardLabel: card.label,
        copyIndex: c,
        front: card.front,
        back: card.back,
      });
    }
  }
  return out;
}

interface SlotGeometry {
  cardW: number;
  cardH: number;
  pairsPerPage: number;
  usedCols: number;
  usedRows: number;
  gap: number;
  labelExtra: number;
}

function computePageSlotGeometry(settings: IdCardPrintSettings): SlotGeometry {
  const paper = PAPER_SPECS[settings.paper];
  const scale = Math.max(0.85, Math.min(1.25, settings.scalePercent / 100));
  const rawCardW = CR80_WIDTH_MM * scale;
  const rawCardH = CR80_HEIGHT_MM * scale;
  const usableW = Math.max(30, paper.widthMm - settings.marginMm * 2);
  const usableH = Math.max(30, paper.heightMm - settings.marginMm * 2);
  const labelExtra = settings.showLabels ? 5 : 0;

  let cardW = rawCardW;
  let cardH = rawCardH;

  if (settings.arrangement === 'side-by-side' || settings.arrangement === 'fold-duplex') {
    const gap = settings.arrangement === 'fold-duplex' ? 0 : settings.pairGapMm;
    const neededW = cardW * 2 + gap;
    if (neededW > usableW) {
      const shrink = usableW / neededW;
      cardW *= shrink;
      cardH *= shrink;
    }
    const maxCols = Math.max(
      1,
      Math.floor((usableW + settings.rowGapMm) / (cardW * 2 + gap + settings.rowGapMm))
    );
    const maxRows = Math.max(
      1,
      Math.floor((usableH + settings.rowGapMm) / (cardH + labelExtra + settings.rowGapMm))
    );
    return {
      cardW,
      cardH,
      pairsPerPage: Math.max(1, maxCols * maxRows),
      usedCols: maxCols,
      usedRows: maxRows,
      gap,
      labelExtra,
    };
  }

  // Stacked (Top & Bottom)
  if (cardW > usableW) {
    const shrink = usableW / cardW;
    cardW *= shrink;
    cardH *= shrink;
  }
  const pairH = cardH * 2 + settings.pairGapMm + labelExtra * 2;
  if (pairH > usableH) {
    const shrink = Math.max(0.4, (usableH - settings.pairGapMm - labelExtra * 2) / (cardH * 2));
    cardW *= shrink;
    cardH *= shrink;
  }
  const finalPairW = cardW;
  const finalPairH = cardH * 2 + settings.pairGapMm + labelExtra * 2;
  const maxCols = Math.max(1, Math.floor((usableW + settings.rowGapMm) / (finalPairW + settings.rowGapMm)));
  const maxRows = Math.max(1, Math.floor((usableH + settings.rowGapMm) / (finalPairH + settings.rowGapMm)));

  return {
    cardW,
    cardH,
    pairsPerPage: Math.max(1, maxCols * maxRows),
    usedCols: maxCols,
    usedRows: maxRows,
    gap: settings.pairGapMm,
    labelExtra,
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function resolveIdCardPages(
  cards: IdCardPair[],
  settings: IdCardPrintSettings,
  overrides: Record<string, BoxOverrideMm>
): ResolvedIdSheetPlan {
  const paper = PAPER_SPECS[settings.paper];
  const instances = expandCardPairs(cards);
  const geom = computePageSlotGeometry(settings);
  const { cardW, cardH, pairsPerPage, gap, labelExtra } = geom;

  // Guarantee at least 1 placeholder slot on page 0 if list is empty
  const safeInstances: ExpandedCardInstance[] =
    instances.length > 0
      ? instances
      : [{ cardId: 'empty', cardLabel: 'Card 1', copyIndex: 0, front: null, back: null }];

  const totalPages = Math.max(1, Math.ceil(safeInstances.length / pairsPerPage));
  const pages: ResolvedIdPage[] = [];

  for (let p = 0; p < totalPages; p++) {
    const slice = safeInstances.slice(p * pairsPerPage, (p + 1) * pairsPerPage);
    const count = slice.length;
    const boxes: CardBoxMm[] = [];
    const foldLinesMm: FoldLineMm[] = [];

    if (settings.arrangement === 'side-by-side' || settings.arrangement === 'fold-duplex') {
      const pairW = cardW * 2 + gap;
      const cols = Math.min(count, geom.usedCols);
      const rows = Math.ceil(count / cols);
      const gridW = cols * pairW + (cols - 1) * settings.rowGapMm;
      const gridH = rows * (cardH + labelExtra) + (rows - 1) * settings.rowGapMm;
      const startX = (paper.widthMm - gridW) / 2;
      const startY = Math.max(settings.marginMm, (paper.heightMm - gridH) / 2);

      for (let i = 0; i < count; i++) {
        const inst = slice[i];
        const r = Math.floor(i / cols);
        const c = i % cols;
        const bx = startX + c * (pairW + settings.rowGapMm);
        const by = startY + r * (cardH + labelExtra + settings.rowGapMm) + labelExtra;
        const pairKey = `${p}:${i}`;

        const sides: Array<{ side: 'front' | 'back'; img: CardSideImage | null; ox: number }> = [
          { side: 'front', img: inst.front, ox: bx },
          { side: 'back', img: inst.back, ox: bx + cardW + gap },
        ];

        for (const s of sides) {
          const key = `${pairKey}:${s.side}`;
          const ov = overrides[key];
          const scaleMult = ov?.scale ? clamp(ov.scale, 0.7, 1.4) : 1;
          const wMm = cardW * scaleMult;
          const hMm = cardH * scaleMult;
          const dxMm = ov?.dxMm ?? 0;
          const dyMm = ov?.dyMm ?? 0;
          const xMm = clamp(s.ox + dxMm, 0, Math.max(0, paper.widthMm - wMm));
          const yMm = clamp(by + dyMm, 0, Math.max(0, paper.heightMm - hMm));

          boxes.push({
            key,
            pairKey,
            pageIndex: p,
            slotIndex: i,
            cardId: inst.cardId,
            cardLabel: inst.cardLabel,
            copyIndex: inst.copyIndex,
            side: s.side,
            image: s.img,
            baseXMm: s.ox,
            baseYMm: by,
            baseWMm: cardW,
            baseHMm: cardH,
            xMm,
            yMm,
            wMm,
            hMm,
            dxMm: xMm - s.ox,
            dyMm: yMm - by,
            scaleMult,
          });
        }

        if (settings.arrangement === 'fold-duplex') {
          const fBox = boxes[boxes.length - 2];
          const bBox = boxes[boxes.length - 1];
          // Draw fold line neatly between front and back when roughly adjacent
          if (Math.abs(fBox.yMm - bBox.yMm) < 6 && Math.abs(fBox.xMm + fBox.wMm - bBox.xMm) < 4) {
            const fx = (fBox.xMm + fBox.wMm + bBox.xMm) / 2;
            const fy1 = Math.min(fBox.yMm, bBox.yMm) - 3;
            const fy2 = Math.max(fBox.yMm + fBox.hMm, bBox.yMm + bBox.hMm) + 3;
            foldLinesMm.push({ pairKey, x1: fx, y1: fy1, x2: fx, y2: fy2 });
          }
        }
      }
    } else {
      // Stacked (Top & Bottom)
      const finalPairW = cardW;
      const finalPairH = cardH * 2 + gap + labelExtra * 2;
      const cols = Math.min(count, geom.usedCols);
      const rows = Math.ceil(count / cols);
      const gridW = cols * finalPairW + (cols - 1) * settings.rowGapMm;
      const gridH = rows * finalPairH + (rows - 1) * settings.rowGapMm;
      const startX = (paper.widthMm - gridW) / 2;
      const startY = Math.max(settings.marginMm, (paper.heightMm - gridH) / 2);

      for (let i = 0; i < count; i++) {
        const inst = slice[i];
        const r = Math.floor(i / cols);
        const c = i % cols;
        const bx = startX + c * (finalPairW + settings.rowGapMm);
        const by = startY + r * (finalPairH + settings.rowGapMm);
        const pairKey = `${p}:${i}`;

        const sides: Array<{ side: 'front' | 'back'; img: CardSideImage | null; oy: number }> = [
          { side: 'front', img: inst.front, oy: by + labelExtra },
          { side: 'back', img: inst.back, oy: by + labelExtra + cardH + gap + labelExtra },
        ];

        for (const s of sides) {
          const key = `${pairKey}:${s.side}`;
          const ov = overrides[key];
          const scaleMult = ov?.scale ? clamp(ov.scale, 0.7, 1.4) : 1;
          const wMm = cardW * scaleMult;
          const hMm = cardH * scaleMult;
          const dxMm = ov?.dxMm ?? 0;
          const dyMm = ov?.dyMm ?? 0;
          const xMm = clamp(bx + dxMm, 0, Math.max(0, paper.widthMm - wMm));
          const yMm = clamp(s.oy + dyMm, 0, Math.max(0, paper.heightMm - hMm));

          boxes.push({
            key,
            pairKey,
            pageIndex: p,
            slotIndex: i,
            cardId: inst.cardId,
            cardLabel: inst.cardLabel,
            copyIndex: inst.copyIndex,
            side: s.side,
            image: s.img,
            baseXMm: bx,
            baseYMm: s.oy,
            baseWMm: cardW,
            baseHMm: cardH,
            xMm,
            yMm,
            wMm,
            hMm,
            dxMm: xMm - bx,
            dyMm: yMm - s.oy,
            scaleMult,
          });
        }
      }
    }

    pages.push({
      pageIndex: p,
      pageWidthMm: paper.widthMm,
      pageHeightMm: paper.heightMm,
      cardWidthMm: cardW,
      cardHeightMm: cardH,
      boxes,
      foldLinesMm,
    });
  }

  return {
    pageWidthMm: paper.widthMm,
    pageHeightMm: paper.heightMm,
    pairsPerPage,
    totalInstances: safeInstances.length,
    pages,
  };
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

function buildTransformedSideCanvas(
  img: HTMLImageElement,
  side: CardSideImage,
  grayscale: boolean
): HTMLCanvasElement {
  const natW = img.naturalWidth || side.naturalWidth || 1;
  const natH = img.naturalHeight || side.naturalHeight || 1;
  const isQuarter = side.rotation === 90 || side.rotation === 270;
  const rotW = isQuarter ? natH : natW;
  const rotH = isQuarter ? natW : natH;

  const full = document.createElement('canvas');
  full.width = rotW;
  full.height = rotH;
  const fctx = full.getContext('2d');
  if (!fctx) return full;

  fctx.imageSmoothingEnabled = true;
  fctx.imageSmoothingQuality = 'high';
  fctx.filter = `brightness(${side.brightness}%) contrast(${side.contrast}%)${grayscale ? ' grayscale(100%)' : ''}`;
  fctx.translate(rotW / 2, rotH / 2);
  fctx.rotate((side.rotation * Math.PI) / 180);
  fctx.scale(side.flipX ? -1 : 1, 1);
  fctx.drawImage(img, -natW / 2, -natH / 2, natW, natH);
  fctx.filter = 'none';

  if (!side.crop) return full;

  const cx = Math.max(0, Math.min(0.98, side.crop.x));
  const cy = Math.max(0, Math.min(0.98, side.crop.y));
  const cw = Math.max(0.02, Math.min(1 - cx, side.crop.w));
  const ch = Math.max(0.02, Math.min(1 - cy, side.crop.h));
  const sx = Math.round(cx * rotW);
  const sy = Math.round(cy * rotH);
  const sw = Math.max(1, Math.round(cw * rotW));
  const sh = Math.max(1, Math.round(ch * rotH));

  const cropped = document.createElement('canvas');
  cropped.width = sw;
  cropped.height = sh;
  const cctx = cropped.getContext('2d');
  if (cctx) {
    cctx.imageSmoothingEnabled = true;
    cctx.imageSmoothingQuality = 'high';
    cctx.drawImage(full, sx, sy, sw, sh, 0, 0, sw, sh);
  }
  return cropped;
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export async function renderIdCardPageToCanvas(
  page: ResolvedIdPage,
  settings: IdCardPrintSettings,
  meta: VariantMeta,
  dpiOverride?: number
): Promise<HTMLCanvasElement> {
  const dpi = dpiOverride ?? settings.dpi;
  const canvas = document.createElement('canvas');
  canvas.width = mmToPx(page.pageWidthMm, dpi);
  canvas.height = mmToPx(page.pageHeightMm, dpi);

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Cache rendered transformed canvases per unique CardSideImage src+settings inside this page
  const imageCache = new Map<string, HTMLCanvasElement | null>();
  const getPrepared = async (sideImg: CardSideImage | null): Promise<HTMLCanvasElement | null> => {
    if (!sideImg) return null;
    const key = `${sideImg.src}|${sideImg.rotation}|${sideImg.flipX}|${sideImg.brightness}|${sideImg.contrast}|${
      sideImg.crop ? `${sideImg.crop.x.toFixed(4)},${sideImg.crop.y.toFixed(4)},${sideImg.crop.w.toFixed(4)},${sideImg.crop.h.toFixed(4)}` : 'full'
    }|${settings.grayscale}`;
    if (imageCache.has(key)) return imageCache.get(key) ?? null;
    try {
      const el = await loadImg(sideImg.src);
      const prepared = buildTransformedSideCanvas(el, sideImg, settings.grayscale);
      imageCache.set(key, prepared);
      return prepared;
    } catch {
      imageCache.set(key, null);
      return null;
    }
  };

  const pxScale = dpi / 96;
  const borderPx = settings.borderEnabled ? Math.max(1, Math.round(settings.borderWidthPx * pxScale)) : 0;

  for (const box of page.boxes) {
    const x = mmToPx(box.xMm, dpi);
    const y = mmToPx(box.yMm, dpi);
    const w = mmToPx(box.wMm, dpi);
    const h = mmToPx(box.hMm, dpi);
    const radiusPx = settings.roundedCorners
      ? mmToPx(CR80_RADIUS_MM * (settings.scalePercent / 100) * box.scaleMult, dpi)
      : 0;
    const srcCanvas = await getPrepared(box.image);

    if (settings.showLabels) {
      const labelText =
        box.cardLabel && box.cardLabel !== 'Card 1'
          ? `${box.cardLabel} · ${box.side === 'front' ? 'Front' : 'Back'}`
          : box.side === 'front'
            ? meta.frontLabel
            : meta.backLabel;
      ctx.save();
      ctx.fillStyle = '#4b5563';
      ctx.font = `700 ${Math.max(12, Math.round(mmToPx(2.8, dpi)))}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(labelText, x + w / 2, Math.max(mmToPx(2.8, dpi), y - mmToPx(1.2, dpi)));
      ctx.restore();
    }

    ctx.save();
    traceRoundedRect(ctx, x, y, w, h, radiusPx);
    ctx.fillStyle = srcCanvas ? '#ffffff' : '#f8fafc';
    ctx.fill();
    ctx.clip();

    if (srcCanvas && srcCanvas.width > 0 && srcCanvas.height > 0 && box.image) {
      const srcRatio = srcCanvas.width / srcCanvas.height;
      const dstRatio = w / h;
      const fitMode = box.image.fitMode ?? 'cover';
      const zoom = clamp(box.image.zoom ?? 1, 0.5, 3);
      const panX = clamp(box.image.panX ?? 0, -100, 100);
      const panY = clamp(box.image.panY ?? 0, -100, 100);
      const stretchX = clamp(box.image.stretchX ?? 1, 0.6, 1.6);
      const stretchY = clamp(box.image.stretchY ?? 1, 0.6, 1.6);

      let dw = w;
      let dh = h;
      if (fitMode === 'stretch') {
        dw = w;
        dh = h;
      } else if (fitMode === 'contain') {
        if (srcRatio > dstRatio) {
          dw = w;
          dh = dw / srcRatio;
        } else {
          dh = h;
          dw = dh * srcRatio;
        }
      } else {
        if (srcRatio > dstRatio) {
          dh = h;
          dw = dh * srcRatio;
        } else {
          dw = w;
          dh = dw / srcRatio;
        }
      }
      dw *= zoom * stretchX;
      dh *= zoom * stretchY;
      const drawX = x + (w - dw) / 2 + (panX / 100) * w;
      const drawY = y + (h - dh) / 2 + (panY / 100) * h;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(srcCanvas, drawX, drawY, dw, dh);
    } else {
      ctx.fillStyle = '#94a3b8';
      ctx.font = `600 ${Math.max(14, Math.round(mmToPx(3.6, dpi)))}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(box.side === 'front' ? meta.frontLabel : meta.backLabel, x + w / 2, y + h / 2);
    }
    ctx.restore();

    if (borderPx > 0) {
      ctx.save();
      traceRoundedRect(
        ctx,
        x + borderPx / 2,
        y + borderPx / 2,
        w - borderPx,
        h - borderPx,
        Math.max(0, radiusPx - borderPx / 2)
      );
      ctx.strokeStyle = settings.borderColor || '#000000';
      ctx.lineWidth = borderPx;
      ctx.stroke();
      ctx.restore();
    }

    if (settings.cutMarks) {
      const markLen = Math.max(6, Math.round(mmToPx(2.8, dpi)));
      const gap = Math.max(2, Math.round(mmToPx(0.9, dpi)));
      ctx.save();
      ctx.strokeStyle = '#9ca3af';
      ctx.lineWidth = Math.max(1, Math.round(0.75 * pxScale));
      ctx.beginPath();
      ctx.moveTo(x - gap - markLen, y); ctx.lineTo(x - gap, y);
      ctx.moveTo(x, y - gap - markLen); ctx.lineTo(x, y - gap);
      ctx.moveTo(x + w + gap, y); ctx.lineTo(x + w + gap + markLen, y);
      ctx.moveTo(x + w, y - gap - markLen); ctx.lineTo(x + w, y - gap);
      ctx.moveTo(x - gap - markLen, y + h); ctx.lineTo(x - gap, y + h);
      ctx.moveTo(x, y + h + gap); ctx.lineTo(x, y + h + gap + markLen);
      ctx.moveTo(x + w + gap, y + h); ctx.lineTo(x + w + gap + markLen, y + h);
      ctx.moveTo(x + w, y + h + gap); ctx.lineTo(x + w, y + h + gap + markLen);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Fold dashed lines for duplex fold layout
  if (page.foldLinesMm.length > 0) {
    ctx.save();
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = Math.max(1, Math.round(1 * pxScale));
    ctx.setLineDash([Math.round(mmToPx(2, dpi)), Math.round(mmToPx(1.5, dpi))]);
    for (const fl of page.foldLinesMm) {
      ctx.beginPath();
      ctx.moveTo(mmToPx(fl.x1, dpi), mmToPx(fl.y1, dpi));
      ctx.lineTo(mmToPx(fl.x2, dpi), mmToPx(fl.y2, dpi));
      ctx.stroke();
    }
    ctx.restore();
  }

  return canvas;
}
