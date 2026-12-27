import type {
  ComputedSheetLayout,
  ExpandedSlotEntry,
  PageOrientation,
  SheetPhoto,
  SheetSettings,
  SlotRectMm,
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

export function expandPhotosToEntries(photos: SheetPhoto[]): ExpandedSlotEntry[] {
  const entries: ExpandedSlotEntry[] = [];
  let globalIndex = 0;
  for (const photo of photos) {
    const count = Math.max(1, Math.min(50, Math.floor(photo.copies || 1)));
    for (let copyIndex = 0; copyIndex < count; copyIndex++) {
      entries.push({ photo, copyIndex, globalIndex });
      globalIndex++;
    }
  }
  return entries;
}

export function paginateEntries(
  entries: ExpandedSlotEntry[],
  capacity: number
): ExpandedSlotEntry[][] {
  const safeCap = Math.max(1, capacity);
  if (entries.length === 0) return [[]];
  const pages: ExpandedSlotEntry[][] = [];
  for (let i = 0; i < entries.length; i += safeCap) {
    pages.push(entries.slice(i, i + safeCap));
  }
  return pages;
}

function chooseAutoGrid(
  count: number,
  orientation: PageOrientation
): { cols: number; rows: number } {
  const n = Math.max(1, count);
  if (n === 1) return { cols: 1, rows: 1 };
  if (n === 2) return orientation === 'landscape' ? { cols: 2, rows: 1 } : { cols: 1, rows: 2 };
  if (n === 3) return orientation === 'landscape' ? { cols: 3, rows: 1 } : { cols: 1, rows: 3 };
  if (n === 4) return { cols: 2, rows: 2 };
  if (n <= 6) return orientation === 'landscape' ? { cols: 3, rows: 2 } : { cols: 2, rows: 3 };
  if (n <= 8) return orientation === 'landscape' ? { cols: 4, rows: 2 } : { cols: 2, rows: 4 };
  if (n === 9) return { cols: 3, rows: 3 };
  if (n <= 10) return orientation === 'landscape' ? { cols: 5, rows: 2 } : { cols: 2, rows: 5 };
  if (n <= 12) return orientation === 'landscape' ? { cols: 4, rows: 3 } : { cols: 3, rows: 4 };
  if (n <= 16) return { cols: 4, rows: 4 };
  if (n <= 20) return orientation === 'landscape' ? { cols: 5, rows: 4 } : { cols: 4, rows: 5 };
  if (n <= 25) return { cols: 5, rows: 5 };
  return orientation === 'landscape' ? { cols: 6, rows: 4 } : { cols: 4, rows: 6 };
}

function fixedGridForCount(
  preset: '2' | '4' | '6' | '8' | '10',
  orientation: PageOrientation
): { cols: number; rows: number } {
  const isLand = orientation === 'landscape';
  switch (preset) {
    case '2':
      return isLand ? { cols: 2, rows: 1 } : { cols: 1, rows: 2 };
    case '4':
      return { cols: 2, rows: 2 };
    case '6':
      return isLand ? { cols: 3, rows: 2 } : { cols: 2, rows: 3 };
    case '8':
      return isLand ? { cols: 4, rows: 2 } : { cols: 2, rows: 4 };
    case '10':
      return isLand ? { cols: 5, rows: 2 } : { cols: 2, rows: 5 };
  }
}

export function computeSheetLayout(
  settings: SheetSettings,
  totalPhotoEntries: number
): ComputedSheetLayout {
  const { widthMm: pageWidthMm, heightMm: pageHeightMm } = getPageSizeMm(settings.orientation);
  const marginMm = Math.max(0, Math.min(35, settings.marginMm));
  const spacingMm = Math.max(0, Math.min(20, settings.spacingMm));
  const usableW = Math.max(20, pageWidthMm - marginMm * 2);
  const usableH = Math.max(20, pageHeightMm - marginMm * 2);

  if (settings.layoutPreset === 'passport-in' || settings.layoutPreset === 'passport-us') {
    const slotWidthMm = settings.layoutPreset === 'passport-in' ? 35 : 50.8;
    const slotHeightMm = settings.layoutPreset === 'passport-in' ? 45 : 50.8;
    const cols = Math.max(1, Math.floor((usableW + spacingMm) / (slotWidthMm + spacingMm)));
    const rows = Math.max(1, Math.floor((usableH + spacingMm) / (slotHeightMm + spacingMm)));
    const gridW = cols * slotWidthMm + (cols - 1) * spacingMm;
    const gridH = rows * slotHeightMm + (rows - 1) * spacingMm;
    const startX = settings.autoCenterGrid ? (pageWidthMm - gridW) / 2 : marginMm;
    const startY = settings.autoCenterGrid ? (pageHeightMm - gridH) / 2 : marginMm;

    const slots: SlotRectMm[] = [];
    let index = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        slots.push({
          index,
          row: r,
          col: c,
          xMm: startX + c * (slotWidthMm + spacingMm),
          yMm: startY + r * (slotHeightMm + spacingMm),
          wMm: slotWidthMm,
          hMm: slotHeightMm,
        });
        index++;
      }
    }

    return {
      pageWidthMm,
      pageHeightMm,
      cols,
      rows,
      capacity: cols * rows,
      slotWidthMm,
      slotHeightMm,
      isFixedPhysicalSize: true,
      label:
        settings.layoutPreset === 'passport-in'
          ? `Passport 35×45 mm (${cols}×${rows} = ${cols * rows}/page)`
          : `US Passport 2×2 in (${cols}×${rows} = ${cols * rows}/page)`,
      slots,
    };
  }

  const grid =
    settings.layoutPreset === 'auto'
      ? chooseAutoGrid(totalPhotoEntries, settings.orientation)
      : fixedGridForCount(settings.layoutPreset, settings.orientation);

  const slotWidthMm = Math.max(5, (usableW - (grid.cols - 1) * spacingMm) / grid.cols);
  const slotHeightMm = Math.max(5, (usableH - (grid.rows - 1) * spacingMm) / grid.rows);

  const slots: SlotRectMm[] = [];
  let index = 0;
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      slots.push({
        index,
        row: r,
        col: c,
        xMm: marginMm + c * (slotWidthMm + spacingMm),
        yMm: marginMm + r * (slotHeightMm + spacingMm),
        wMm: slotWidthMm,
        hMm: slotHeightMm,
      });
      index++;
    }
  }

  return {
    pageWidthMm,
    pageHeightMm,
    cols: grid.cols,
    rows: grid.rows,
    capacity: grid.cols * grid.rows,
    slotWidthMm,
    slotHeightMm,
    isFixedPhysicalSize: false,
    label: `${grid.cols}×${grid.rows} Grid (${grid.cols * grid.rows}/page)`,
    slots,
  };
}
