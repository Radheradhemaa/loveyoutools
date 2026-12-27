import { mmToPx } from './layout';
import type { ComputedSheetLayout, ExpandedSlotEntry, SheetPhoto, SheetSettings } from './types';

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = src;
  });
}

function buildTransformedSourceCanvas(img: HTMLImageElement, photo: SheetPhoto): HTMLCanvasElement {
  const natW = img.naturalWidth || photo.naturalWidth || 1;
  const natH = img.naturalHeight || photo.naturalHeight || 1;
  const isQuarterTurn = photo.rotation === 90 || photo.rotation === 270;
  const rotW = isQuarterTurn ? natH : natW;
  const rotH = isQuarterTurn ? natW : natH;

  const full = document.createElement('canvas');
  full.width = rotW;
  full.height = rotH;
  const fctx = full.getContext('2d');
  if (!fctx) return full;

  fctx.imageSmoothingEnabled = true;
  fctx.imageSmoothingQuality = 'high';
  fctx.translate(rotW / 2, rotH / 2);
  fctx.rotate((photo.rotation * Math.PI) / 180);
  fctx.scale(photo.flipX ? -1 : 1, photo.flipY ? -1 : 1);
  fctx.drawImage(img, -natW / 2, -natH / 2, natW, natH);

  if (!photo.crop) return full;

  const cx = Math.max(0, Math.min(0.99, photo.crop.x));
  const cy = Math.max(0, Math.min(0.99, photo.crop.y));
  const cw = Math.max(0.02, Math.min(1 - cx, photo.crop.w));
  const ch = Math.max(0.02, Math.min(1 - cy, photo.crop.h));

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

export async function renderA4SheetToCanvas(
  entries: ExpandedSlotEntry[],
  layout: ComputedSheetLayout,
  settings: SheetSettings,
  options: { dpi?: number; pageIndex?: number; totalPages?: number } = {}
): Promise<HTMLCanvasElement> {
  const dpi = options.dpi ?? settings.dpi;
  const canvas = document.createElement('canvas');
  canvas.width = mmToPx(layout.pageWidthMm, dpi);
  canvas.height = mmToPx(layout.pageHeightMm, dpi);

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Fill sheet background
  ctx.fillStyle = settings.backgroundColor || '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Cache loaded + transformed images per photo id for speed
  const sourceCache = new Map<string, HTMLCanvasElement>();
  const uniquePhotos = new Map<string, SheetPhoto>();
  for (const entry of entries) {
    if (!uniquePhotos.has(entry.photo.id)) {
      uniquePhotos.set(entry.photo.id, entry.photo);
    }
  }

  await Promise.all(
    Array.from(uniquePhotos.values()).map(async (photo) => {
      try {
        const img = await loadHtmlImage(photo.src);
        sourceCache.set(photo.id, buildTransformedSourceCanvas(img, photo));
      } catch {
        // Ignore broken image gracefully
      }
    })
  );

  // Scale border thickness proportionally to physical DPI (1 visual px at 96 DPI)
  const pxScale = dpi / 96;
  const borderPx = settings.borderEnabled ? Math.max(1, Math.round(settings.borderWidthPx * pxScale)) : 0;

  for (let i = 0; i < layout.slots.length; i++) {
    const slot = layout.slots[i];
    const entry = entries[i];
    if (!entry) continue;

    const x = mmToPx(slot.xMm, dpi);
    const y = mmToPx(slot.yMm, dpi);
    const w = mmToPx(slot.wMm, dpi);
    const h = mmToPx(slot.hMm, dpi);

    // Subtle white inner backdrop for PNG transparency inside slot
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, w, h);

    const srcCanvas = sourceCache.get(entry.photo.id);
    if (srcCanvas && srcCanvas.width > 0 && srcCanvas.height > 0) {
      const innerX = x + borderPx;
      const innerY = y + borderPx;
      const innerW = Math.max(1, w - borderPx * 2);
      const innerH = Math.max(1, h - borderPx * 2);

      const srcRatio = srcCanvas.width / srcCanvas.height;
      const dstRatio = innerW / innerH;
      const zoom = Math.max(0.5, Math.min(2.5, entry.photo.zoom || 1));

      let drawW: number;
      let drawH: number;
      if (settings.fitMode === 'contain') {
        if (srcRatio > dstRatio) {
          drawW = innerW * zoom;
          drawH = drawW / srcRatio;
        } else {
          drawH = innerH * zoom;
          drawW = drawH * srcRatio;
        }
      } else {
        if (srcRatio > dstRatio) {
          drawH = innerH * zoom;
          drawW = drawH * srcRatio;
        } else {
          drawW = innerW * zoom;
          drawH = drawW / srcRatio;
        }
      }

      const maxShiftX = Math.abs(drawW - innerW) / 2;
      const maxShiftY = Math.abs(drawH - innerH) / 2;
      const shiftX = (entry.photo.offsetX || 0) * Math.max(maxShiftX, innerW * 0.15);
      const shiftY = (entry.photo.offsetY || 0) * Math.max(maxShiftY, innerH * 0.15);
      const dx = innerX + (innerW - drawW) / 2 + shiftX;
      const dy = innerY + (innerH - drawH) / 2 + shiftY;

      ctx.save();
      ctx.beginPath();
      ctx.rect(innerX, innerY, innerW, innerH);
      ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(srcCanvas, dx, dy, drawW, drawH);
      ctx.restore();
    }

    // Crisp solid border frame (drawn inside slot bounds so dimensions stay exact)
    if (borderPx > 0) {
      ctx.strokeStyle = settings.borderColor || '#000000';
      ctx.lineWidth = borderPx;
      ctx.strokeRect(
        x + borderPx / 2,
        y + borderPx / 2,
        w - borderPx,
        h - borderPx
      );
    }

    // Subtle outer scissor cut marks for easy trimming
    if (settings.cutMarks) {
      const markLen = Math.max(6, Math.round(mmToPx(2.8, dpi)));
      const gap = Math.max(2, Math.round(mmToPx(0.9, dpi)));
      ctx.save();
      ctx.strokeStyle = '#9ca3af';
      ctx.lineWidth = Math.max(1, Math.round(0.75 * pxScale));
      ctx.beginPath();
      // Top-left
      ctx.moveTo(x - gap - markLen, y);
      ctx.lineTo(x - gap, y);
      ctx.moveTo(x, y - gap - markLen);
      ctx.lineTo(x, y - gap);
      // Top-right
      ctx.moveTo(x + w + gap, y);
      ctx.lineTo(x + w + gap + markLen, y);
      ctx.moveTo(x + w, y - gap - markLen);
      ctx.lineTo(x + w, y - gap);
      // Bottom-left
      ctx.moveTo(x - gap - markLen, y + h);
      ctx.lineTo(x - gap, y + h);
      ctx.moveTo(x, y + h + gap);
      ctx.lineTo(x, y + h + gap + markLen);
      // Bottom-right
      ctx.moveTo(x + w + gap, y + h);
      ctx.lineTo(x + w + gap + markLen, y + h);
      ctx.moveTo(x + w, y + h + gap);
      ctx.lineTo(x + w, y + h + gap + markLen);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Optional footer page number (useful for multi-page printouts)
  if (settings.showPageNumber && (options.totalPages ?? 1) > 1) {
    const pageNum = (options.pageIndex ?? 0) + 1;
    const total = options.totalPages ?? 1;
    ctx.save();
    ctx.fillStyle = '#6b7280';
    ctx.font = `600 ${Math.round(mmToPx(2.8, dpi))}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`Page ${pageNum} of ${total}`, canvas.width / 2, canvas.height - mmToPx(2.2, dpi));
    ctx.restore();
  }

  return canvas;
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: 'image/jpeg' | 'image/png',
  quality = 0.94
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to export image'));
      },
      mimeType,
      mimeType === 'image/jpeg' ? quality : undefined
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
