export type StudioMode = 'photo' | 'video';

export type LeftToolTab =
  | 'upload'
  | 'remove-bg'
  | 'library'
  | 'my-bg'
  | 'colors'
  | 'gradients'
  | 'blur'
  | 'eraser'
  | 'brush'
  | 'restore'
  | 'settings';

export type RightPanelTab = 'background' | 'subject' | 'effects' | 'video';

export type BackgroundKind =
  | 'transparent'
  | 'color'
  | 'gradient'
  | 'image'
  | 'video'
  | 'blur-original';

export type BgCategoryId =
  | 'all'
  | 'favorites'
  | 'passport'
  | 'studio'
  | 'office'
  | 'nature'
  | 'wedding'
  | 'birthday'
  | 'festival'
  | 'travel'
  | 'beach'
  | 'mountains'
  | 'city'
  | 'abstract'
  | 'gradient'
  | 'social';

export type BackgroundLibraryItem = {
  id: string;
  name: string;
  category: Exclude<BgCategoryId, 'all' | 'favorites'>;
  url: string;
  tags: string[];
  /** Optional normalized source crop (0..1) to frame seamless backdrops cleanly */
  crop?: { x: number; y: number; w: number; h: number };
};

export interface SavedUserBackground {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  createdAt: number;
  width: number;
  height: number;
}

export interface GradientConfig {
  type: 'linear' | 'radial';
  angle: number; // 0..360
  color1: string;
  color2: string;
  color3: string;
  useThirdStop: boolean;
}

export interface BackgroundTransform {
  fit: 'cover' | 'contain' | 'stretch';
  scale: number; // 0.5..3
  x: number; // -100..100 (% of canvas)
  y: number; // -100..100 (% of canvas)
  rotation: number; // -180..180 deg
  blur: number; // 0..40 px
  opacity: number; // 0..100 %
  brightness: number; // 30..180 %
  contrast: number; // 50..180 %
}

export interface SubjectTransform {
  x: number; // -100..100 (% of canvas)
  y: number; // -100..100 (% of canvas)
  scale: number; // 0.2..3
  rotation: number; // -180..180 deg
  flipX: boolean;
  flipY: boolean;
  opacity: number; // 0..100 %
  brightness: number; // 50..160 %
  contrast: number; // 50..160 %
  saturation: number; // 0..200 %
  warmth: number; // -50..50
  edgeBlend: number; // 0..100 %
  colorMatch: number; // 0..100 %
}

export interface ShadowConfig {
  enabled: boolean;
  angle: number; // 0..360 deg
  distance: number; // 0..80 px
  blur: number; // 0..80 px
  opacity: number; // 0..100 %
  color: string;
}

export interface MaskRefineConfig {
  feather: number; // 0..20 px
  smooth: number; // 0..10
  expand: number; // -12..12 px (negative = contract, positive = expand)
  decontaminate: number; // 0..100 %
}

export interface BrushConfig {
  mode: 'none' | 'erase' | 'restore';
  size: number; // 4..180 px (in preview/canvas coords scaled proportionally)
  hardness: number; // 0..100 %
  opacity: number; // 5..100 %
}

export interface PhotoEditState {
  bgKind: BackgroundKind;
  solidColor: string;
  gradient: GradientConfig;
  bgImageId: string | null;
  bgImageUrl: string | null;
  bgImageCrop?: { x: number; y: number; w: number; h: number } | null;
  bgTransform: BackgroundTransform;
  subject: SubjectTransform;
  shadow: ShadowConfig;
  maskRefine: MaskRefineConfig;
  passportMode: boolean;
}

export interface VideoChromaConfig {
  enabled: boolean;
  keyColor: string;
  tolerance: number; // 5..95
  softness: number; // 0..60
  spill: number; // 0..100
}

export interface VideoAiConfig {
  enabled: boolean;
  quality: 'speed' | 'balanced' | 'quality';
  temporalSmoothing: number; // 0..90 (%)
}

export interface VideoEditState {
  bgKind: Exclude<BackgroundKind, 'transparent'>;
  solidColor: string;
  gradient: GradientConfig;
  bgImageUrl: string | null;
  bgImageCrop?: { x: number; y: number; w: number; h: number } | null;
  bgVideoUrl: string | null;
  bgTransform: BackgroundTransform;
  subject: SubjectTransform;
  shadow: ShadowConfig;
  chroma: VideoChromaConfig;
  ai: VideoAiConfig;
  maskRefine: { feather: number; expand: number };
}

export interface PhotoExportOptions {
  format: 'png' | 'transparent-png' | 'jpg' | 'webp';
  quality: number; // 10..100
  resolutionMode: 'original' | 'custom';
  customWidth: number;
  customHeight: number;
  lockAspect: boolean;
}

export interface VideoExportOptions {
  format: 'mp4' | 'webm';
  resolution: 'original' | '720p' | '1080p' | '4k';
  fps: 24 | 30 | 60;
  quality: 'standard' | 'high' | 'ultra';
  includeAudio: boolean;
}

export interface SavedPhotoProjectMeta {
  fileName: string;
  width: number;
  height: number;
  updatedAt: number;
  state: PhotoEditState;
}

export const DEFAULT_GRADIENT: GradientConfig = {
  type: 'linear',
  angle: 135,
  color1: '#0f172a',
  color2: '#2563eb',
  color3: '#38bdf8',
  useThirdStop: false,
};

export const DEFAULT_BG_TRANSFORM: BackgroundTransform = {
  fit: 'cover',
  scale: 1,
  x: 0,
  y: 0,
  rotation: 0,
  blur: 0,
  opacity: 100,
  brightness: 100,
  contrast: 100,
};

export const DEFAULT_SUBJECT_TRANSFORM: SubjectTransform = {
  x: 0,
  y: 0,
  scale: 1,
  rotation: 0,
  flipX: false,
  flipY: false,
  opacity: 100,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  warmth: 0,
  edgeBlend: 0,
  colorMatch: 0,
};

export const DEFAULT_SHADOW_CONFIG: ShadowConfig = {
  enabled: false,
  angle: 135,
  distance: 18,
  blur: 28,
  opacity: 40,
  color: '#0f172a',
};

export const DEFAULT_MASK_REFINE: MaskRefineConfig = {
  feather: 1,
  smooth: 1,
  expand: 0,
  decontaminate: 45,
};

export const DEFAULT_BRUSH_CONFIG: BrushConfig = {
  mode: 'none',
  size: 38,
  hardness: 45,
  opacity: 100,
};

export const DEFAULT_PHOTO_STATE: PhotoEditState = {
  bgKind: 'transparent',
  solidColor: '#ffffff',
  gradient: { ...DEFAULT_GRADIENT },
  bgImageId: null,
  bgImageUrl: null,
  bgImageCrop: null,
  bgTransform: { ...DEFAULT_BG_TRANSFORM },
  subject: { ...DEFAULT_SUBJECT_TRANSFORM },
  shadow: { ...DEFAULT_SHADOW_CONFIG },
  maskRefine: { ...DEFAULT_MASK_REFINE },
  passportMode: false,
};

export const DEFAULT_VIDEO_STATE: VideoEditState = {
  bgKind: 'image',
  solidColor: '#1e293b',
  gradient: {
    type: 'linear',
    angle: 135,
    color1: '#0f172a',
    color2: '#1e3a8a',
    color3: '#0ea5e9',
    useThirdStop: true,
  },
  bgImageUrl: null,
  bgImageCrop: null,
  bgVideoUrl: null,
  bgTransform: { ...DEFAULT_BG_TRANSFORM },
  subject: { ...DEFAULT_SUBJECT_TRANSFORM },
  shadow: { ...DEFAULT_SHADOW_CONFIG },
  chroma: {
    enabled: false,
    keyColor: '#00b140',
    tolerance: 38,
    softness: 18,
    spill: 60,
  },
  ai: {
    enabled: false,
    quality: 'balanced',
    temporalSmoothing: 55,
  },
  maskRefine: {
    feather: 1.5,
    expand: 0,
  },
};

export const SOLID_COLOR_SWATCHES: { color: string; label: string; group: string }[] = [
  { color: '#ffffff', label: 'White', group: 'Passport' },
  { color: '#dbeafe', label: 'Passport Ice Blue', group: 'Passport' },
  { color: '#93c5fd', label: 'Passport Light Blue', group: 'Passport' },
  { color: '#38bdf8', label: 'Passport Sky', group: 'Passport' },
  { color: '#2563eb', label: 'Royal Blue', group: 'Core' },
  { color: '#000000', label: 'Black', group: 'Core' },
  { color: '#1e293b', label: 'Charcoal', group: 'Core' },
  { color: '#64748b', label: 'Grey', group: 'Core' },
  { color: '#e2e8f0', label: 'Soft Grey', group: 'Core' },
  { color: '#dc2626', label: 'Red', group: 'Core' },
  { color: '#16a34a', label: 'Green', group: 'Core' },
  { color: '#eab308', label: 'Yellow', group: 'Core' },
  { color: '#f97316', label: 'Orange', group: 'Core' },
  { color: '#0d9488', label: 'Teal', group: 'Core' },
  { color: '#4f46e5', label: 'Indigo', group: 'Core' },
  { color: '#be185d', label: 'Berry', group: 'Core' },
  { color: '#fef3c7', label: 'Warm Cream', group: 'Pastel' },
  { color: '#fce7f3', label: 'Blush', group: 'Pastel' },
  { color: '#d1fae5', label: 'Mint', group: 'Pastel' },
  { color: '#ede9fe', label: 'Lavender', group: 'Pastel' },
];

export const GRADIENT_PRESETS: { id: string; label: string; gradient: GradientConfig }[] = [
  {
    id: 'studio-slate',
    label: 'Studio Slate',
    gradient: { type: 'radial', angle: 0, color1: '#475569', color2: '#0f172a', color3: '#020617', useThirdStop: false },
  },
  {
    id: 'ocean-depth',
    label: 'Ocean Depth',
    gradient: { type: 'linear', angle: 135, color1: '#0ea5e9', color2: '#1d4ed8', color3: '#1e1b4b', useThirdStop: true },
  },
  {
    id: 'sunset-amber',
    label: 'Sunset Amber',
    gradient: { type: 'linear', angle: 120, color1: '#fb7185', color2: '#f97316', color3: '#fde047', useThirdStop: true },
  },
  {
    id: 'emerald-glow',
    label: 'Emerald Glow',
    gradient: { type: 'linear', angle: 145, color1: '#059669', color2: '#0f766e', color3: '#0f172a', useThirdStop: true },
  },
  {
    id: 'soft-pearl',
    label: 'Soft Pearl',
    gradient: { type: 'radial', angle: 0, color1: '#ffffff', color2: '#e2e8f0', color3: '#cbd5e1', useThirdStop: true },
  },
  {
    id: 'royal-plum',
    label: 'Royal Plum',
    gradient: { type: 'linear', angle: 135, color1: '#312e81', color2: '#831843', color3: '#1e1b4b', useThirdStop: false },
  },
  {
    id: 'warm-sand',
    label: 'Warm Sand',
    gradient: { type: 'linear', angle: 160, color1: '#fef3c7', color2: '#fdba74', color3: '#d6d3d1', useThirdStop: true },
  },
  {
    id: 'sky-horizon',
    label: 'Sky Horizon',
    gradient: { type: 'linear', angle: 180, color1: '#38bdf8', color2: '#bae6fd', color3: '#f8fafc', useThirdStop: true },
  },
];
