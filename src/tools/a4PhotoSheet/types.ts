export type PageOrientation = 'portrait' | 'landscape';

export type LayoutPresetId =
  | 'auto'
  | '2'
  | '4'
  | '6'
  | '8'
  | '10'
  | 'passport-in'
  | 'passport-us';

export type FitMode = 'cover' | 'contain';

export type ExportFormat = 'pdf' | 'jpg' | 'png';

export type PrintDpi = 300 | 150;

export interface CropRect {
  x: number; // 0..1 of rotated image width
  y: number; // 0..1 of rotated image height
  w: number; // 0..1
  h: number; // 0..1
}

export interface SheetPhoto {
  id: string;
  name: string;
  src: string;
  naturalWidth: number;
  naturalHeight: number;
  rotation: 0 | 90 | 180 | 270;
  flipX: boolean;
  flipY: boolean;
  zoom: number; // 0.5..2.5
  offsetX: number; // -1..1
  offsetY: number; // -1..1
  crop: CropRect | null;
  copies: number; // 1..50
}

export interface SheetSettings {
  orientation: PageOrientation;
  layoutPreset: LayoutPresetId;
  marginMm: number; // outer page margin (0..30mm)
  spacingMm: number; // gap between images (0..20mm)
  borderEnabled: boolean;
  borderWidthPx: number; // 1..6 (visual px, scaled accurately at 300 DPI)
  borderColor: string;
  cutMarks: boolean;
  fitMode: FitMode;
  backgroundColor: string;
  dpi: PrintDpi;
  jpgQuality: number; // 0.7..1.0
  autoCenterGrid: boolean;
  showPageNumber: boolean;
}

export interface SlotRectMm {
  index: number;
  row: number;
  col: number;
  xMm: number;
  yMm: number;
  wMm: number;
  hMm: number;
}

export interface ComputedSheetLayout {
  pageWidthMm: number;
  pageHeightMm: number;
  cols: number;
  rows: number;
  capacity: number;
  slotWidthMm: number;
  slotHeightMm: number;
  isFixedPhysicalSize: boolean;
  label: string;
  slots: SlotRectMm[];
}

export interface ExpandedSlotEntry {
  photo: SheetPhoto;
  copyIndex: number;
  globalIndex: number;
}

export interface LayoutPresetOption {
  id: LayoutPresetId;
  label: string;
  shortLabel: string;
  badge?: string;
}

export const LAYOUT_PRESETS: LayoutPresetOption[] = [
  { id: 'auto', label: 'Auto Arrange', shortLabel: 'Auto', badge: 'Smart' },
  { id: '2', label: '2 Photos', shortLabel: '2' },
  { id: '4', label: '4 Photos', shortLabel: '4' },
  { id: '6', label: '6 Photos', shortLabel: '6' },
  { id: '8', label: '8 Photos', shortLabel: '8' },
  { id: '10', label: '10 Photos', shortLabel: '10' },
  { id: 'passport-in', label: 'Passport 35×45 mm', shortLabel: 'Passport', badge: '35×45' },
  { id: 'passport-us', label: 'US Passport 2×2 in', shortLabel: '2×2"', badge: '51×51' },
];

export const DEFAULT_SHEET_SETTINGS: SheetSettings = {
  orientation: 'portrait',
  layoutPreset: '4',
  marginMm: 8,
  spacingMm: 4,
  borderEnabled: true,
  borderWidthPx: 2,
  borderColor: '#000000',
  cutMarks: true,
  fitMode: 'cover',
  backgroundColor: '#ffffff',
  dpi: 300,
  jpgQuality: 0.94,
  autoCenterGrid: true,
  showPageNumber: false,
};
