import type {
  PageOrientation,
  SheetPhoto,
  SheetSettings,
} from './types';

export const A4_SHORT_MM = 210;
export const A4_LONG_MM = 297;
export const MM_PER_INCH = 25.4;

export function getPageSizeMm(orientation: PageOrientation): { widthMm: number; heightMm: number } {
  return orientation === 'landscape'
    ? { widthMm: A4_LONG_MM, heightMm: A4_SHORT_MM }
    : { widthMm: A4_SHORT_MM, heightMm: A4_LONG_MM };
}

export function mmToPx(mm: number, dpi: number): number {
  return Math.max(1, Math.round((mm / MM_PER_INCH) * dpi));
}

/**
 * Computes the true displayed aspect ratio (width / height) of a photo
 * after accounting for 90° rotation and any user-applied crop rectangle.
 */
export function getEffectiveAspectRatio(photo: Pick<SheetPhoto, 'naturalWidth' | 'naturalHeight' | 'rotation' | 'crop'>): number {
  const natW = Math.max(1, photo.naturalWidth || 1);
  const natH = Math.max(1, photo.naturalHeight || 1);
  const isQuarter = photo.rotation === 90 || photo.rotation === 270;
  let effW = isQuarter ? natH : natW;
  let effH = isQuarter ? natW : natH;
  if (photo.crop) {
    effW *= Math.max(0.02, photo.crop.w);
    effH *= Math.max(0.02, photo.crop.h);
  }
  const ratio = effW / Math.max(1, effH);
  return Math.max(0.15, Math.min(6.5, ratio));
}

/**
 * Smart aspect-ratio row packer for a single A4 page.
 * Evaluates balanced row partitions for ANY photo count (1..N) and selects the
 * arrangement that maximizes total photo area while guaranteeing ZERO cropping.
 */
function packSmartRows(
  ratios: number[],
  usableW: number,
  usableH: number,
  gap: number
): Array<{ x: number; y: number; w: number; h: number }> {
  const n = ratios.length;
  if (n === 0) return [];
  if (n === 1) {
    const r = ratios[0];
    let w = usableW;
    let h = w / r;
    if (h > usableH) {
      h = usableH;
      w = h * r;
    }
    return [{ x: (usableW - w) / 2, y: (usableH - h) / 2, w, h }];
  }

  // Helper: given a partition of consecutive photos into rows, compute exact layout & filled area
  const evaluateRows = (rows: number[][]) => {
    const rowCount = rows.length;
    const totalRowGap = Math.max(0, (rowCount - 1) * gap);
    const maxRowHeightBudget = Math.max(4, usableH - totalRowGap);

    // Height each row would naturally have if stretched edge-to-edge across usableW
    const rawRowHeights = rows.map((row) => {
      const sumRatios = row.reduce((acc, idx) => acc + ratios[idx], 0);
      const availW = Math.max(4, usableW - Math.max(0, row.length - 1) * gap);
      return availW / Math.max(0.1, sumRatios);
    });

    const rawTotalH = rawRowHeights.reduce((a, b) => a + b, 0);
    const scale = rawTotalH > maxRowHeightBudget ? maxRowHeightBudget / rawTotalH : 1;

    const scaledRowHeights = rawRowHeights.map((h) => Math.max(2, h * scale));
    const totalBlockH = scaledRowHeights.reduce((a, b) => a + b, 0) + totalRowGap;
    const startY = Math.max(0, (usableH - totalBlockH) / 2);

    const rects: Array<{ x: number; y: number; w: number; h: number }> = new Array(n);
    let totalArea = 0;
    let cursorY = startY;

    for (let r = 0; r < rowCount; r++) {
      const row = rows[r];
      const rh = scaledRowHeights[r];
      const rowContentW =
        row.reduce((acc, idx) => acc + rh * ratios[idx], 0) +
        Math.max(0, row.length - 1) * gap;
      let cursorX = Math.max(0, (usableW - rowContentW) / 2);

      for (const idx of row) {
        const rw = rh * ratios[idx];
        rects[idx] = { x: cursorX, y: cursorY, w: rw, h: rh };
        totalArea += rw * rh;
        cursorX += rw + gap;
      }
      cursorY += rh + gap;
    }

    // Penalize wildly uneven row heights slightly so layout looks visually harmonious
    const minRh = Math.min(...scaledRowHeights);
    const maxRh = Math.max(...scaledRowHeights);
    const balanceFactor = 0.86 + 0.14 * (minRh / Math.max(0.01, maxRh));

    return { rects, score: totalArea * balanceFactor };
  };

  let best: { rects: Array<{ x: number; y: number; w: number; h: number }>; score: number } | null = null;

  // Test all reasonable row counts (1..n), distributing photos by balanced aspect-ratio sums
  const totalRatio = ratios.reduce((a, b) => a + b, 0);
  const maxRowsToTry = Math.min(n, Math.max(12, Math.ceil(Math.sqrt(n) * 2.5)));

  for (let rowCount = 1; rowCount <= maxRowsToTry; rowCount++) {
    const targetPerRow = totalRatio / rowCount;
    const rows: number[][] = [];
    let currentRow: number[] = [];
    let currentSum = 0;

    for (let i = 0; i < n; i++) {
      const remainingItems = n - i;
      const remainingRows = rowCount - rows.length;
      const mustStartNew =
        currentRow.length > 0 &&
        remainingRows > 1 &&
        (currentSum + ratios[i] * 0.5 > targetPerRow || remainingItems <= remainingRows - 1);

      if (mustStartNew) {
        rows.push(currentRow);
        currentRow = [i];
        currentSum = ratios[i];
      } else {
        currentRow.push(i);
        currentSum += ratios[i];
      }
    }
    if (currentRow.length > 0) rows.push(currentRow);

    const candidate = evaluateRows(rows);
    if (!best || candidate.score > best.score) {
      best = candidate;
    }
  }

  // Also test clean equal-count row partitions (e.g., 2+2, 3+3, 4+4)
  for (let rowCount = 1; rowCount <= maxRowsToTry; rowCount++) {
    const rows: number[][] = [];
    let idx = 0;
    for (let r = 0; r < rowCount; r++) {
      const countInRow = Math.ceil((n - idx) / (rowCount - r));
      if (countInRow <= 0) break;
      const row: number[] = [];
      for (let k = 0; k < countInRow && idx < n; k++) {
        row.push(idx++);
      }
      rows.push(row);
    }
    const candidate = evaluateRows(rows);
    if (!best || candidate.score > best.score) {
      best = candidate;
    }
  }

  return best ? best.rects : [];
}

/**
 * Uniform grid packer where each cell matches the photo's exact aspect ratio
 * fitted cleanly inside the grid cell (zero cutting, neat uniform rows & columns).
 */
function packUniformGrid(
  ratios: number[],
  usableW: number,
  usableH: number,
  gap: number
): Array<{ x: number; y: number; w: number; h: number }> {
  const n = ratios.length;
  if (n === 0) return [];

  let bestCols = 1;
  let bestRows = n;
  let bestArea = -1;

  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const cellW = (usableW - Math.max(0, cols - 1) * gap) / cols;
    const cellH = (usableH - Math.max(0, rows - 1) * gap) / rows;
    if (cellW <= 2 || cellH <= 2) continue;

    let area = 0;
    for (let i = 0; i < n; i++) {
      const r = ratios[i];
      let w = cellW;
      let h = w / r;
      if (h > cellH) {
        h = cellH;
        w = h * r;
      }
      area += w * h;
    }

    if (area > bestArea) {
      bestArea = area;
      bestCols = cols;
      bestRows = rows;
    }
  }

  const cellW = Math.max(4, (usableW - Math.max(0, bestCols - 1) * gap) / bestCols);
  const cellH = Math.max(4, (usableH - Math.max(0, bestRows - 1) * gap) / bestRows);

  const rects: Array<{ x: number; y: number; w: number; h: number }> = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / bestCols);
    const col = i % bestCols;
    const itemsInThisRow = row === bestRows - 1 ? n - row * bestCols : bestCols;
    const rowTotalW = itemsInThisRow * cellW + Math.max(0, itemsInThisRow - 1) * gap;
    const rowOffsetX = Math.max(0, (usableW - rowTotalW) / 2);

    const cellX = rowOffsetX + col * (cellW + gap);
    const cellY = row * (cellH + gap);

    // Shrink photo frame strictly to its natural aspect ratio so ZERO cutting or dead border occurs
    const r = ratios[i];
    let w = cellW;
    let h = w / r;
    if (h > cellH) {
      h = cellH;
      w = h * r;
    }

    rects.push({
      x: cellX + (cellW - w) / 2,
      y: cellY + (cellH - h) / 2,
      w,
      h,
    });
  }

  // Vertically center the grid block inside usableH
  const totalGridH = bestRows * cellH + Math.max(0, bestRows - 1) * gap;
  const shiftY = Math.max(0, (usableH - totalGridH) / 2);
  return rects.map((rc) => ({ ...rc, y: rc.y + shiftY }));
}

/**
 * Automatically arranges ALL uploaded photos onto ONE single A4 page with ZERO cropping.
 * Preserves each photo's exact aspect ratio, resets inner zoom/offset to prevent clipping,
 * and ensures every photo sits safely inside the page margins.
 */
export function autoArrangePhotos(
  photos: SheetPhoto[],
  settings: SheetSettings,
  options: { resetTiltAndZoom?: boolean } = {}
): SheetPhoto[] {
  if (photos.length === 0) return [];
  const { widthMm: pageW, heightMm: pageH } = getPageSizeMm(settings.orientation);
  const margin = Math.max(0, Math.min(25, settings.marginMm));
  const gap = Math.max(0, Math.min(18, settings.spacingMm));
  const usableW = Math.max(20, pageW - margin * 2);
  const usableH = Math.max(20, pageH - margin * 2);

  const ratios = photos.map((p) => getEffectiveAspectRatio(p));
  const rects =
    settings.arrangeMode === 'grid-fit'
      ? packUniformGrid(ratios, usableW, usableH, gap)
      : packSmartRows(ratios, usableW, usableH, gap);

  return photos.map((photo, idx) => {
    const rc = rects[idx] || { x: 0, y: 0, w: usableW, h: usableH };
    return {
      ...photo,
      xMm: margin + rc.x,
      yMm: margin + rc.y,
      wMm: Math.max(6, rc.w),
      hMm: Math.max(6, rc.h),
      tiltDeg: options.resetTiltAndZoom ? 0 : photo.tiltDeg,
      zoom: options.resetTiltAndZoom ? 1 : photo.zoom,
      offsetX: options.resetTiltAndZoom ? 0 : photo.offsetX,
      offsetY: options.resetTiltAndZoom ? 0 : photo.offsetY,
      fitMode: 'contain',
      zIndex: idx + 1,
    };
  });
}

/**
 * Re-sizes a photo frame to match its exact current aspect ratio (after rotation/crop)
 * while keeping its center point intact and keeping it safely inside the A4 page.
 */
export function fitPhotoFrameToAspect(
  photo: SheetPhoto,
  pageW: number,
  pageH: number
): SheetPhoto {
  const ratio = getEffectiveAspectRatio(photo);
  const centerX = photo.xMm + photo.wMm / 2;
  const centerY = photo.yMm + photo.hMm / 2;
  const currentArea = Math.max(100, photo.wMm * photo.hMm);

  let nextW = Math.sqrt(currentArea * ratio);
  let nextH = nextW / ratio;

  const maxW = pageW * 0.96;
  const maxH = pageH * 0.96;
  if (nextW > maxW) {
    nextW = maxW;
    nextH = nextW / ratio;
  }
  if (nextH > maxH) {
    nextH = maxH;
    nextW = nextH * ratio;
  }

  return clampPhotoToPage(
    {
      ...photo,
      xMm: centerX - nextW / 2,
      yMm: centerY - nextH / 2,
      wMm: nextW,
      hMm: nextH,
      fitMode: 'contain',
    },
    pageW,
    pageH
  );
}

/**
 * Keeps at least the photo's entire rectangle cleanly within or near the A4 page
 * so users never lose a photo off-screen.
 */
export function clampPhotoToPage(
  photo: SheetPhoto,
  pageW: number,
  pageH: number
): SheetPhoto {
  const wMm = Math.max(12, Math.min(pageW, photo.wMm));
  const hMm = Math.max(12, Math.min(pageH, photo.hMm));
  const xMm = Math.max(0, Math.min(pageW - wMm, photo.xMm));
  const yMm = Math.max(0, Math.min(pageH - hMm, photo.yMm));
  return { ...photo, xMm, yMm, wMm, hMm };
}

/**
 * Scales a photo's physical size on the A4 sheet around its center point,
 * strictly preserving aspect ratio so zero cutting occurs.
 */
export function scalePhotoFrame(
  photo: SheetPhoto,
  scaleFactor: number,
  pageW: number,
  pageH: number
): SheetPhoto {
  const ratio = getEffectiveAspectRatio(photo);
  const centerX = photo.xMm + photo.wMm / 2;
  const centerY = photo.yMm + photo.hMm / 2;

  const minDimMm = 14;
  let nextW = photo.wMm * scaleFactor;
  let nextH = nextW / ratio;

  if (nextW < minDimMm || nextH < minDimMm) {
    if (ratio >= 1) {
      nextH = minDimMm;
      nextW = nextH * ratio;
    } else {
      nextW = minDimMm;
      nextH = nextW / ratio;
    }
  }

  if (nextW > pageW) {
    nextW = pageW;
    nextH = nextW / ratio;
  }
  if (nextH > pageH) {
    nextH = pageH;
    nextW = nextH * ratio;
  }

  return clampPhotoToPage(
    {
      ...photo,
      xMm: centerX - nextW / 2,
      yMm: centerY - nextH / 2,
      wMm: nextW,
      hMm: nextH,
    },
    pageW,
    pageH
  );
}
