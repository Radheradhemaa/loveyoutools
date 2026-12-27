import { getPageSizeMm, mmToPx } from './layout';
import type { SheetPhoto, SheetSettings } from './types';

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
  full.width = 0;
  full.height = 0;
  return cropped;
}

/**
 * Renders the single customized A4 sheet directly from each photo's exact
 * millimeter position, width, height, tilt, z-index, zoom, pan, border, and cut marks.
 */
export async function renderA4SheetToCanvas(
  photos: SheetPhoto[],
  settings: SheetSettings,
  options: { dpi?: number } = {}
): Promise<HTMLCanvasElement> {
  const dpi = options.dpi ?? settings.dpi;
  const { widthMm: pageWidthMm, heightMm: pageHeightMm } = getPageSizeMm(settings.orientation);
  const canvas = document.createElement('canvas');
  canvas.width = mmToPx(pageWidthMm, dpi);
  canvas.height = mmToPx(pageHeightMm, dpi);

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Fill A4 sheet background
  ctx.fillStyle = settings.backgroundColor || '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Sort by visual stacking order so export matches live preview 1:1
  const ordered = [...photos].sort((a, b) => a.zIndex - b.zIndex);

  // Load & transform images in parallel
  const loaded = await Promise.all(
    ordered.map(async (photo) => {
      try {
        const img = await loadHtmlImage(photo.src);
        return { photo, srcCanvas: buildTransformedSourceCanvas(img, photo) };
      } catch {
        return { photo, srcCanvas: null };
      }
    })
  );

  // Scale border thickness proportionally to physical DPI (1 visual px at 96 DPI)
  const pxScale = dpi / 96;
  const borderPx = settings.borderEnabled ? Math.max(1, Math.round(settings.borderWidthPx * pxScale)) : 0;

  for (const { photo, srcCanvas } of loaded) {
    const x = mmToPx(photo.xMm, dpi);
    const y = mmToPx(photo.yMm, dpi);
    const w = mmToPx(photo.wMm, dpi);
    const h = mmToPx(photo.hMm, dpi);
    const cx = x + w / 2;
    const cy = y + h / 2;
    const tiltRad = ((photo.tiltDeg || 0) * Math.PI) / 180;

    ctx.save();
    ctx.translate(cx, cy);
    if (tiltRad !== 0) {
      ctx.rotate(tiltRad);
    }

    const localX = -w / 2;
    const localY = -h / 2;

    // Subtle white inner backdrop for transparent PNGs inside frame
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(localX, localY, w, h);

    if (srcCanvas && srcCanvas.width > 0 && srcCanvas.height > 0) {
      const innerX = localX + borderPx;
      const innerY = localY + borderPx;
      const innerW = Math.max(1, w - borderPx * 2);
      const innerH = Math.max(1, h - borderPx * 2);

      const srcRatio = srcCanvas.width / srcCanvas.height;
      const dstRatio = innerW / innerH;
      const zoom = Math.max(0.5, Math.min(3, photo.zoom || 1));

      let drawW: number;
      let drawH: number;
      if (photo.fitMode === 'cover') {
        if (srcRatio > dstRatio) {
          drawH = innerH * zoom;
          drawW = drawH * srcRatio;
        } else {
          drawW = innerW * zoom;
          drawH = drawW / srcRatio;
        }
      } else {
        // 'contain' — guarantees zero cutting when zoom === 1
        if (srcRatio > dstRatio) {
          drawW = innerW * zoom;
          drawH = drawW / srcRatio;
        } else {
          drawH = innerH * zoom;
          drawW = drawH * srcRatio;
        }
      }

      const maxShiftX = Math.max(Math.abs(drawW - innerW) / 2, innerW * 0.25);
      const maxShiftY = Math.max(Math.abs(drawH - innerH) / 2, innerH * 0.25);
      const shiftX = (photo.offsetX || 0) * maxShiftX;
      const shiftY = (photo.offsetY || 0) * maxShiftY;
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

    // Solid border frame (drawn strictly inside bounds so dimensions stay exact)
    if (borderPx > 0) {
      ctx.strokeStyle = settings.borderColor || '#cbd5e1';
      ctx.lineWidth = borderPx;
      ctx.strokeRect(
        localX + borderPx / 2,
        localY + borderPx / 2,
        w - borderPx,
        h - borderPx
      );
    }

    // Optional outer scissor cut marks for easy trimming
    if (settings.cutMarks) {
      const markLen = Math.max(6, Math.round(mmToPx(2.8, dpi)));
      const gap = Math.max(2, Math.round(mmToPx(0.9, dpi)));
      ctx.strokeStyle = '#9ca3af';
      ctx.lineWidth = Math.max(1, Math.round(0.75 * pxScale));
      ctx.beginPath();
      // Top-left
      ctx.moveTo(localX - gap - markLen, localY);
      ctx.lineTo(localX - gap, localY);
      ctx.moveTo(localX, localY - gap - markLen);
      ctx.lineTo(localX, localY - gap);
      // Top-right
      ctx.moveTo(localX + w + gap, localY);
      ctx.lineTo(localX + w + gap + markLen, localY);
      ctx.moveTo(localX + w, localY - gap - markLen);
      ctx.lineTo(localX + w, localY - gap);
      // Bottom-left
      ctx.moveTo(localX - gap - markLen, localY + h);
      ctx.lineTo(localX - gap, localY + h);
      ctx.moveTo(localX, localY + h + gap);
      ctx.lineTo(localX, localY + h + gap + markLen);
      // Bottom-right
      ctx.moveTo(localX + w + gap, localY + h);
      ctx.lineTo(localX + w + gap + markLen, localY + h);
      ctx.moveTo(localX + w, localY + h + gap);
      ctx.lineTo(localX + w, localY + h + gap + markLen);
      ctx.stroke();
    }

    ctx.restore();

    if (srcCanvas) {
      srcCanvas.width = 0;
      srcCanvas.height = 0;
    }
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
