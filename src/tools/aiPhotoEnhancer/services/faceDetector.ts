import * as ort from 'onnxruntime-web';
import type { DetectedFace, ExecutionBackend, FaceLandmark } from '../types';
import { loadModelSession, type ModelLoadProgress } from './modelLoader';

const YUNET_SIZE = 640;
const STRIDES = [8, 16, 32] as const;

function computeIoU(a: DetectedFace['box'], b: DetectedFace['box']): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const inter = interW * interH;
  if (inter <= 0) return 0;
  const areaA = a.width * a.height;
  const areaB = b.width * b.height;
  return inter / Math.max(1e-6, areaA + areaB - inter);
}

function runNms(faces: DetectedFace[], iouThreshold = 0.35): DetectedFace[] {
  const sorted = [...faces].sort((a, b) => b.score - a.score);
  const kept: DetectedFace[] = [];

  for (const candidate of sorted) {
    let suppressed = false;
    for (const prev of kept) {
      if (computeIoU(candidate.box, prev.box) > iouThreshold) {
        suppressed = true;
        break;
      }
    }
    if (!suppressed) kept.push(candidate);
  }
  return kept;
}

/**
 * Detects visible faces and 5 canonical landmarks using YuNet ONNX locally in the browser.
 * Input format: BGR float32 [0, 255], shape [1, 3, 640, 640].
 */
export async function detectFaces(
  canvas: HTMLCanvasElement,
  preferredBackend: ExecutionBackend,
  signal: AbortSignal,
  onModelProgress?: (p: ModelLoadProgress) => void,
  confThreshold = 0.62
): Promise<{ faces: DetectedFace[]; backend: 'webgpu' | 'wasm' }> {
  // Always keep YuNet on WASM if auto because WebGPU shader compile overhead exceeds 228KB inference time
  const yunetBackend: ExecutionBackend = preferredBackend === 'webgpu' ? 'webgpu' : 'wasm';
  const { session, backend } = await loadModelSession('yunet', yunetBackend, signal, onModelProgress);

  if (signal.aborted) {
    throw new DOMException('Cancelled by user.', 'AbortError');
  }

  const srcW = canvas.width;
  const srcH = canvas.height;

  // Letterbox source image cleanly onto 640×640 without distortion
  const scale = Math.min(YUNET_SIZE / srcW, YUNET_SIZE / srcH);
  const drawW = Math.max(1, Math.round(srcW * scale));
  const drawH = Math.max(1, Math.round(srcH * scale));
  const padX = Math.floor((YUNET_SIZE - drawW) * 0.5);
  const padY = Math.floor((YUNET_SIZE - drawH) * 0.5);

  const prep = document.createElement('canvas');
  prep.width = YUNET_SIZE;
  prep.height = YUNET_SIZE;
  const pctx = prep.getContext('2d', { willReadFrequently: true });
  if (!pctx) throw new Error('Canvas 2D context unavailable for face detection.');

  pctx.fillStyle = '#000000';
  pctx.fillRect(0, 0, YUNET_SIZE, YUNET_SIZE);
  pctx.imageSmoothingEnabled = true;
  pctx.imageSmoothingQuality = 'high';
  pctx.drawImage(canvas, 0, 0, srcW, srcH, padX, padY, drawW, drawH);

  const imgData = pctx.getImageData(0, 0, YUNET_SIZE, YUNET_SIZE).data;
  prep.width = 0;
  prep.height = 0;

  // Pack as BGR planar float32 [0..255]
  const plane = YUNET_SIZE * YUNET_SIZE;
  const inputData = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    const r = imgData[i * 4];
    const g = imgData[i * 4 + 1];
    const b = imgData[i * 4 + 2];
    inputData[i] = b;
    inputData[plane + i] = g;
    inputData[2 * plane + i] = r;
  }

  const inputName = session.inputNames[0] || 'input';
  const inputTensor = new ort.Tensor('float32', inputData, [1, 3, YUNET_SIZE, YUNET_SIZE]);
  let outputs: ort.InferenceSession.OnnxValueMapType;
  try {
    outputs = await session.run({ [inputName]: inputTensor });
  } finally {
    inputTensor.dispose?.();
  }

  const rawFaces: DetectedFace[] = [];

  for (const stride of STRIDES) {
    const cols = YUNET_SIZE / stride;
    const rows = YUNET_SIZE / stride;

    const clsTensor = outputs[`cls_${stride}`];
    const objTensor = outputs[`obj_${stride}`];
    const bboxTensor = outputs[`bbox_${stride}`];
    const kpsTensor = outputs[`kps_${stride}`];
    if (!clsTensor || !objTensor || !bboxTensor || !kpsTensor) continue;

    const clsData = clsTensor.data as Float32Array;
    const objData = objTensor.data as Float32Array;
    const bboxData = bboxTensor.data as Float32Array;
    const kpsData = kpsTensor.data as Float32Array;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const clsScore = Math.max(0, Math.min(1, clsData[idx]));
        const objScore = Math.max(0, Math.min(1, objData[idx]));
        const score = Math.sqrt(clsScore * objScore);
        if (score < confThreshold) continue;

        const cx = (c + bboxData[idx * 4 + 0]) * stride;
        const cy = (r + bboxData[idx * 4 + 1]) * stride;
        const bw = Math.exp(Math.min(10, bboxData[idx * 4 + 2])) * stride;
        const bh = Math.exp(Math.min(10, bboxData[idx * 4 + 3])) * stride;

        // Un-letterbox back to original image pixels
        const x1 = Math.max(0, (cx - bw * 0.5 - padX) / scale);
        const y1 = Math.max(0, (cy - bh * 0.5 - padY) / scale);
        const x2 = Math.min(srcW, (cx + bw * 0.5 - padX) / scale);
        const y2 = Math.min(srcH, (cy + bh * 0.5 - padY) / scale);
        const boxW = x2 - x1;
        const boxH = y2 - y1;
        if (boxW < 12 || boxH < 12) continue;

        const pts: FaceLandmark[] = [];
        for (let k = 0; k < 5; k++) {
          const lx = ((c + kpsData[idx * 10 + k * 2]) * stride - padX) / scale;
          const ly = ((r + kpsData[idx * 10 + k * 2 + 1]) * stride - padY) / scale;
          pts.push({ x: lx, y: ly });
        }

        rawFaces.push({
          box: { x: x1, y: y1, width: boxW, height: boxH },
          score,
          landmarks: pts as [FaceLandmark, FaceLandmark, FaceLandmark, FaceLandmark, FaceLandmark],
        });
      }
    }
  }

  for (const t of Object.values(outputs)) {
    t.dispose?.();
  }

  const kept = runNms(rawFaces, 0.35);
  // Sort largest / most prominent faces first
  kept.sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height);

  return { faces: kept.slice(0, 16), backend };
}

/**
 * Scales detected face boxes and landmarks uniformly when an image is resized
 * (avoids running face detection twice on the upscaled image).
 */
export function scaleFaces(
  faces: DetectedFace[],
  scaleX: number,
  scaleY: number
): DetectedFace[] {
  return faces.map((f) => ({
    score: f.score,
    box: {
      x: f.box.x * scaleX,
      y: f.box.y * scaleY,
      width: f.box.width * scaleX,
      height: f.box.height * scaleY,
    },
    landmarks: f.landmarks.map((p) => ({
      x: p.x * scaleX,
      y: p.y * scaleY,
    })) as [FaceLandmark, FaceLandmark, FaceLandmark, FaceLandmark, FaceLandmark],
  }));
}
