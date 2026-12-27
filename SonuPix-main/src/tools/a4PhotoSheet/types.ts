export type PageOrientation = 'portrait' | 'landscape';

export type ArrangeMode = 'smart-auto' | 'grid-fit';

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
  // Base orientation/crop edits (non-destructive)
  rotation: 0 | 90 | 180 | 270;
  flipX: boolean;
  flipY: boolean;
  crop: CropRect | null;
  // Inside-frame zoom & pan (1 = full photo visible, zero cutting)
  zoom: number; // 1..3
  offsetX: number; // -1..1
  offsetY: number; // -1..1
  // Free placement on the single A4 sheet (millimeters)
  xMm: number;
  yMm: number;
  wMm: number;
  hMm: number;
  // Free tilt angle in degrees (-180..180, layered on top of 90° steps)
  tiltDeg: number;
  // Visual stacking order
  zIndex: number;
  // Fit mode inside photo frame ('contain' guarantees zero cutting)
  fitMode: 'contain' | 'cover';
}

export interface SheetSettings {
  orientation: PageOrientation;
  arrangeMode: ArrangeMode;
  marginMm: number; // outer page margin (0..25mm)
  spacingMm: number; // gap between photos (0..18mm)
  borderEnabled: boolean;
  borderWidthPx: number; // 1..8 (visual px, scaled proportionally to DPI)
  borderColor: string;
  cutMarks: boolean;
  backgroundColor: string;
  dpi: PrintDpi;
  jpgQuality: number; // 0.7..1.0
  snapToGuides: boolean;
}

export interface SnapGuides {
  verticalCenter: boolean;
  horizontalCenter: boolean;
  marginLeft: boolean;
  marginRight: boolean;
  marginTop: boolean;
  marginBottom: boolean;
}

export const DEFAULT_SHEET_SETTINGS: SheetSettings = {
  orientation: 'portrait',
  arrangeMode: 'smart-auto',
  marginMm: 8,
  spacingMm: 4,
  borderEnabled: true,
  borderWidthPx: 1,
  borderColor: '#cbd5e1',
  cutMarks: false,
  backgroundColor: '#ffffff',
  dpi: 300,
  jpgQuality: 0.94,
  snapToGuides: true,
};
