export type EnhancementMode = 'both' | 'full' | 'face' | 'upscale';
export type UpscaleFactor = 2 | 4;
export type NoiseReductionLevel = 'low' | 'medium' | 'high';
export type FitMode = 'smart-crop' | 'fill' | 'fit';
export type FaceModelId = 'restoreformer-int8' | 'gfpgan-fp16';
export type ExecutionBackend = 'webgpu' | 'wasm' | 'uninitialized';

export interface EnhancementSettings {
  mode: EnhancementMode;
  upscaleFactor: UpscaleFactor;
  faceEnhancement: boolean;
  fullEnhancement: boolean;
  noiseReduction: NoiseReductionLevel;
  sharpening: number; // 0-100
  faceStrength: number; // 0-100
  detailEnhancement: number; // 0-100
  colorCorrection: boolean;
  preserveSkinTexture: boolean;
  fitMode: FitMode;
  faceModel: FaceModelId;
  outputWidth: number;
  outputHeight: number;
}

export const DEFAULT_OUTPUT_WIDTH = 2440;
export const DEFAULT_OUTPUT_HEIGHT = 2578;

export const DEFAULT_ENHANCEMENT_SETTINGS: EnhancementSettings = {
  mode: 'both',
  upscaleFactor: 4,
  faceEnhancement: true,
  fullEnhancement: true,
  noiseReduction: 'medium',
  sharpening: 35,
  faceStrength: 75,
  detailEnhancement: 40,
  colorCorrection: true,
  preserveSkinTexture: true,
  fitMode: 'smart-crop',
  faceModel: 'restoreformer-int8',
  outputWidth: DEFAULT_OUTPUT_WIDTH,
  outputHeight: DEFAULT_OUTPUT_HEIGHT,
};

export interface SourceImageInfo {
  file: File;
  objectUrl: string;
  width: number;
  height: number;
  fileSizeBytes: number;
  mimeType: string;
  name: string;
}

export interface DetectedFace {
  /** Bounding box in source image pixel coordinates */
  x: number;
  y: number;
  width: number;
  height: number;
  score: number;
  /** 5 landmarks: [rightEye, leftEye, noseTip, rightMouth, leftMouth] in source image pixels */
  landmarks: Array<{ x: number; y: number }>;
}

export interface QualityMetrics {
  sharpnessScore: number; // 0-100 normalized variance of Laplacian
  noiseEstimate: number; // 0-100
  meanBrightness: number; // 0-255
  isLowRes: boolean;
  isBlurry: boolean;
  isNoisy: boolean;
}

export type ProcessingStageId =
  | 'loading-models'
  | 'analysing'
  | 'detecting-faces'
  | 'denoising'
  | 'enhancing'
  | 'restoring-faces'
  | 'generating-resolution'
  | 'preparing-download';

export interface ProcessingStageItem {
  id: ProcessingStageId;
  label: string;
  status: 'pending' | 'active' | 'done' | 'skipped' | 'warning';
  detail?: string;
}

export interface ProcessingProgressState {
  isProcessing: boolean;
  stage: ProcessingStageId;
  stageLabel: string;
  progress: number; // 0-100 measurable
  detail: string;
  backend: ExecutionBackend;
  downloadBytesLoaded?: number;
  downloadBytesTotal?: number;
  elapsedMs: number;
  stages: ProcessingStageItem[];
  error: string | null;
  warnings: string[];
}

export interface EnhancementResult {
  enhancedCanvas: HTMLCanvasElement;
  enhancedPreviewUrl: string;
  originalAlignedUrl: string;
  width: number;
  height: number;
  facesDetected: number;
  facesRestored: number;
  backendUsed: ExecutionBackend;
  srModelUsed: string | null;
  faceModelUsed: string | null;
  elapsedMs: number;
  warnings: string[];
  quality: QualityMetrics;
}

export interface OutputPreset {
  id: string;
  label: string;
  width: number;
  height: number;
}

export const OUTPUT_PRESETS: OutputPreset[] = [
  { id: 'standard', label: '2440 × 2578 (Default)', width: 2440, height: 2578 },
  { id: 'print-hd', label: '2800 × 2960 (HD+)', width: 2800, height: 2960 },
  { id: 'ultra', label: '3200 × 3380 (Ultra)', width: 3200, height: 3380 },
  { id: '4k-portrait', label: '3600 × 3804 (4K Print)', width: 3600, height: 3804 },
];
