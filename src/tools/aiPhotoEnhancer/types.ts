export type EnhancementMode = 'both' | 'full' | 'face' | 'upscale';

export type UpscaleFactor = 2 | 4;

export type UpscaleModelKey =
  | 'realesr-general-x4v3'
  | 'realesr-general-x4v3-dn50'
  | 'realesr-general-wdn-x4v3'
  | 'realesrgan-x4plus';

export type FitMode = 'smart-crop' | 'fill' | 'fit';

export type PadStyle = 'blur' | 'white' | 'black' | 'neutral';

export type NoiseReductionLevel = 'low' | 'medium' | 'high';

export type ExecutionBackend = 'webgpu' | 'wasm' | 'auto';

export type PipelineStageId =
  | 'loading-models'
  | 'analyzing'
  | 'detecting-faces'
  | 'denoising'
  | 'enhancing'
  | 'restoring-faces'
  | 'finalizing'
  | 'preparing-download';

export interface PipelineStageInfo {
  id: PipelineStageId;
  label: string;
  detail: string;
}

export const PIPELINE_STAGES: PipelineStageInfo[] = [
  { id: 'loading-models', label: 'Loading AI models', detail: 'Fetching ONNX weights into browser cache' },
  { id: 'analyzing', label: 'Analysing photograph', detail: 'Reading dimensions, sharpness, and noise level' },
  { id: 'detecting-faces', label: 'Detecting faces', detail: 'Running YuNet 5-point facial landmark detector' },
  { id: 'denoising', label: 'Removing noise', detail: 'Applying edge-preserving preprocessing filter' },
  { id: 'enhancing', label: 'Enhancing image', detail: 'Running Real-ESRGAN super-resolution tiles' },
  { id: 'restoring-faces', label: 'Restoring facial details', detail: 'Running GFPGAN v1.4 on aligned face crops' },
  { id: 'finalizing', label: 'Generating final resolution', detail: 'Fitting proportions and sharpening output' },
  { id: 'preparing-download', label: 'Preparing download', detail: 'Encoding lossless PNG and high-quality JPG' },
];

export interface EnhancementSettings {
  mode: EnhancementMode;
  upscaleFactor: UpscaleFactor;
  upscaleModel: UpscaleModelKey;
  faceEnhancement: boolean;
  fullEnhancement: boolean;
  noiseReduction: NoiseReductionLevel;
  sharpening: number; // 0-100
  faceRestorationStrength: number; // 0-100
  detailEnhancement: number; // 0-100
  colorCorrection: boolean;
  skinTexturePreservation: boolean;
  fitMode: FitMode;
  padStyle: PadStyle;
  outputWidth: number;
  outputHeight: number;
  jpgQuality: number; // 0.7 - 1.0
  preferredBackend: ExecutionBackend;
}

export const DEFAULT_OUTPUT_WIDTH = 2440;
export const DEFAULT_OUTPUT_HEIGHT = 2578;

export interface OutputPreset {
  id: string;
  label: string;
  width: number;
  height: number;
  note: string;
}

export const OUTPUT_PRESETS: OutputPreset[] = [
  { id: 'default-2440', label: '2440 × 2578 px', width: 2440, height: 2578, note: 'Mandatory default' },
  { id: 'hq-3050', label: '3050 × 3223 px', width: 3050, height: 3223, note: '1.25× print scale' },
  { id: 'ultra-3660', label: '3660 × 3867 px', width: 3660, height: 3867, note: '1.5× gallery scale' },
  { id: 'max-4880', label: '4880 × 5156 px', width: 4880, height: 5156, note: '2× poster scale' },
];

export const DEFAULT_SETTINGS: EnhancementSettings = {
  mode: 'both',
  upscaleFactor: 4,
  upscaleModel: 'realesr-general-x4v3',
  faceEnhancement: true,
  fullEnhancement: true,
  noiseReduction: 'medium',
  sharpening: 25,
  faceRestorationStrength: 68,
  detailEnhancement: 35,
  colorCorrection: true,
  skinTexturePreservation: true,
  fitMode: 'smart-crop',
  padStyle: 'blur',
  outputWidth: DEFAULT_OUTPUT_WIDTH,
  outputHeight: DEFAULT_OUTPUT_HEIGHT,
  jpgQuality: 0.95,
  preferredBackend: 'auto',
};

export interface FaceLandmark {
  x: number;
  y: number;
}

export interface DetectedFace {
  box: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  score: number;
  /** 5 landmarks: [rightEye, leftEye, noseTip, rightMouth, leftMouth] */
  landmarks: [FaceLandmark, FaceLandmark, FaceLandmark, FaceLandmark, FaceLandmark];
}

export interface ImageAnalysis {
  width: number;
  height: number;
  aspectRatio: number;
  megapixels: number;
  sharpnessScore: number; // relative Laplacian variance proxy
  noiseEstimate: number; // 0-100 estimate
  avgBrightness: number; // 0-255
  isLowRes: boolean;
  isBlurry: boolean;
  isNoisy: boolean;
}

export interface UploadedPhotoMeta {
  file: File;
  objectUrl: string;
  dataUrl?: string;
  name: string;
  mimeType: string;
  fileSizeBytes: number;
  width: number;
  height: number;
  orientationCorrected: boolean;
  warning?: string;
}

export interface ProcessingProgressState {
  stage: PipelineStageId;
  stageIndex: number;
  totalStages: number;
  overallPercent: number; // 0-100 strictly measurable
  stagePercent: number; // 0-100
  message: string;
  detail?: string;
  activeBackend?: 'webgpu' | 'wasm';
  downloadBytesLoaded?: number;
  downloadBytesTotal?: number;
  tileCurrent?: number;
  tileTotal?: number;
  faceCurrent?: number;
  faceTotal?: number;
}

export interface ProcessingResult {
  originalObjectUrl: string;
  enhancedPreviewUrl: string;
  enhancedCanvas: HTMLCanvasElement;
  outputWidth: number;
  outputHeight: number;
  sourceWidth: number;
  sourceHeight: number;
  intermediateWidth: number;
  intermediateHeight: number;
  facesDetected: number;
  facesRestored: number;
  faces: DetectedFace[];
  analysis: ImageAnalysis;
  activeBackend: 'webgpu' | 'wasm';
  modelsUsed: string[];
  warnings: string[];
  elapsedMs: number;
  modeUsed: EnhancementMode;
}

export type ModelId =
  | 'yunet'
  | 'realesr-general-x4v3'
  | 'realesr-general-x4v3-dn50'
  | 'realesr-general-wdn-x4v3'
  | 'realesrgan-x4plus'
  | 'gfpgan-1.4';

export interface ModelSpec {
  id: ModelId;
  label: string;
  filename: string;
  bytes: number;
  sha256: string;
  license: string;
  localPath?: string;
  description: string;
}

export const HF_MODEL_COMMIT = 'ec1d34d7c217d83d825ccaa653a17d6c0dd8339b';
export const DEFAULT_REMOTE_MODEL_BASE = `https://huggingface.co/openpixels-app/browser-models/resolve/${HF_MODEL_COMMIT}`;
export const DEFAULT_WASM_BASE = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.3/dist/';

export const MODEL_REGISTRY: Record<ModelId, ModelSpec> = {
  yunet: {
    id: 'yunet',
    label: 'YuNet Face Detector',
    filename: 'face_detection_yunet_2023mar.onnx',
    bytes: 232589,
    sha256: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
    license: 'MIT',
    localPath: '/models/face_detection_yunet_2023mar.onnx',
    description: '5-point facial landmark detector (bundled locally)',
  },
  'realesr-general-x4v3': {
    id: 'realesr-general-x4v3',
    label: 'Real-ESRGAN General x4v3 (Strong Denoise)',
    filename: 'realesr_general_x4v3.onnx',
    bytes: 4866422,
    sha256: '0e121299bf9b23a764d3f9e2120d0d0727d5ac5032e03a46cb78d28bcc7c6872',
    license: 'BSD-3-Clause',
    description: 'Fast 4× super-resolution ideal for compressed & noisy photos',
  },
  'realesr-general-x4v3-dn50': {
    id: 'realesr-general-x4v3-dn50',
    label: 'Real-ESRGAN General x4v3 (Balanced)',
    filename: 'realesr_general_x4v3_dn50.onnx',
    bytes: 4866422,
    sha256: 'b345bc59c38dbb78d871b5adf9519c475fe243c198f70cc9d0b97a464715d50b',
    license: 'BSD-3-Clause',
    description: '50/50 balanced denoise & detail retention for everyday photos',
  },
  'realesr-general-wdn-x4v3': {
    id: 'realesr-general-wdn-x4v3',
    label: 'Real-ESRGAN General x4v3 (Light Denoise)',
    filename: 'realesr_general_wdn_x4v3.onnx',
    bytes: 4866422,
    sha256: 'be536211515f088de05f1aa799a8079e92f49978b47aad6cec007f9fca62bb68',
    license: 'BSD-3-Clause',
    description: 'Preserves film grain & fine texture while sharpening 4×',
  },
  'realesrgan-x4plus': {
    id: 'realesrgan-x4plus',
    label: 'Real-ESRGAN x4plus (Maximum Detail)',
    filename: 'realesrgan_x4plus_w16.onnx',
    bytes: 33724311,
    sha256: '29fbb9bc95708f9f63966804a389be77fe060dbdda882402bd1592a10908d364',
    license: 'BSD-3-Clause',
    description: 'Heavy RRDBNet photographic super-resolution (best with WebGPU)',
  },
  'gfpgan-1.4': {
    id: 'gfpgan-1.4',
    label: 'GFPGAN v1.4 Face Restoration',
    filename: 'gfpgan_1.4_w16.onnx',
    bytes: 170305678,
    sha256: '008e67bccdcbdb611273f106dca6f88703cd02884b3ac35dbb8b3785c99a2831',
    license: 'Apache-2.0 (see upstream notices)',
    description: '512×512 aligned facial restoration (eyes, skin, brows, mouth)',
  },
};

export interface WorkerRequestMessage {
  id: number;
  type: 'denoise' | 'postprocess' | 'analyze' | 'color-match';
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
  refPixels?: Uint8ClampedArray;
  options?: {
    noiseReduction?: NoiseReductionLevel;
    sharpening?: number;
    detailEnhancement?: number;
    colorCorrection?: boolean;
    skinTexturePreservation?: boolean;
    strength?: number;
  };
}

export interface WorkerResponseMessage {
  id: number;
  ok: boolean;
  pixels?: Uint8ClampedArray;
  analysis?: ImageAnalysis;
  error?: string;
}
