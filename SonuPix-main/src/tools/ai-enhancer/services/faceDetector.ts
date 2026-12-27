import * as ort from 'onnxruntime-web/webgpu';
import type { DetectedFace, ExecutionBackend } from '../types';
import { loadOnnxSession } from './modelLoader';
import { releaseCanvas, throwIfAborted } from '../utils/memoryManager';

const INPUT_SIZE = 640;
const STRIDES = [8, 16, 32] as const;

function iou(a: DetectedFace, b: DetectedFace): number {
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

function nms(boxes: DetectedFace[], iouThreshold: number): DetectedFace[] {
  const sorted = [...boxes].sort((a, b) => b.score - a.score);
  const kept: DetectedFace[] = [];
  for (const cand of sorted) {
    let suppressed = false;
    for (const k of kept) {
      if (iou(cand, k) > iouThreshold) {
        suppressed = true;
        break;
      }
    }
    if (!suppressed) kept.push(cand);
  }
  return kept;
}

/**
 * Detects faces and 5 landmarks using the bundled YuNet ONNX model.
 * Landmarks order matches FFHQ 5-point alignment template:
 * [rightEye, leftEye, noseTip, rightMouth, leftMouth]
 */
export async function detectFacesYuNet(
  source: HTMLCanvasElement,
  options: {
    scoreThreshold?: number;
    nmsThreshold?: number;
    signal?: AbortSignal;
  } = {}
): Promise<{ faces: DetectedFace[]; backend: ExecutionBackend }> {
  const scoreThreshold = options.scoreThreshold ?? 0.62;
  const nmsThreshold = options.nmsThreshold ?? 0.35;
  throwIfAborted(options.signal);

  // YuNet is ultra-tiny (228 KB) — WASM runs in ~20-40ms with zero WebGPU overhead
  const { session, backend } = await loadOnnxSession('yunet', {
    preferWebGpu: false,
    signal: options.signal,
  });

  throwIfAborted(options.signal);

  const srcW = source.width;
  const srcH = source.height;
  const scale = Math.min(INPUT_SIZE / srcW, INPUT_SIZE / srcH);
  const drawW = Math.max(1, Math.round(srcW * scale));
  const drawH = Math.max(1, Math.round(srcH * scale));
  const padX = Math.floor((INPUT_SIZE - drawW) / 2);
  const padY = Math.floor((INPUT_SIZE - drawH) / 2);

  const prepCanvas = document.createElement('canvas');
  prepCanvas.width = INPUT_SIZE;
  prepCanvas.height = INPUT_SIZE;
  const ctx = prepCanvas.getContext('2d');
  if (!ctx) {
    releaseCanvas(prepCanvas);
    return { faces: [], backend };
  }
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, INPUT_SIZE, INPUT_SIZE);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, srcW, srcH, padX, padY, drawW, drawH);

  const pixels = ctx.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE).data;
  releaseCanvas(prepCanvas);

  // YuNet expects NCHW float32 BGR in [0, 255]
  const area = INPUT_SIZE * INPUT_SIZE;
  const inputData = new Float32Array(3 * area);
  for (let i = 0; i < area; i++) {
    const p = i * 4;
    inputData[i] = pixels[p + 2]; // B
    inputData[area + i] = pixels[p + 1]; // G
    inputData[area * 2 + i] = pixels[p]; // R
  }

  const inputTensor = new ort.Tensor('float32', inputData, [1, 3, INPUT_SIZE, INPUT_SIZE]);
  let outputs: Record<string, ort.Tensor>;
  try {
    outputs = await session.run({ [session.inputNames[0]]: inputTensor });
  } finally {
    inputTensor.dispose?.();
  }

  const candidates: DetectedFace[] = [];

  for (const stride of STRIDES) {
    const gridW = INPUT_SIZE / stride;
    const gridH = INPUT_SIZE / stride;
    const clsData = outputs[`cls_${stride}`]?.data as Float32Array | undefined;
    const objData = outputs[`obj_${stride}`]?.data as Float32Array | undefined;
    const bboxData = outputs[`bbox_${stride}`]?.data as Float32Array | undefined;
    const kpsData = outputs[`kps_${stride}`]?.data as Float32Array | undefined;
    if (!clsData || !objData || !bboxData || !kpsData) continue;

    for (let row = 0; row < gridH; row++) {
      for (let col = 0; col < gridW; col++) {
        const idx = row * gridW + col;
        const clsScore = Math.max(0, Math.min(1, clsData[idx]));
        const objScore = Math.max(0, Math.min(1, objData[idx]));
        const score = Math.sqrt(clsScore * objScore);
        if (score < scoreThreshold) continue;

        const bOff = idx * 4;
        const cx = (col + bboxData[bOff]) * stride;
        const cy = (row + bboxData[bOff + 1]) * stride;
        const bw = Math.exp(Math.min(10, bboxData[bOff + 2])) * stride;
        const bh = Math.exp(Math.min(10, bboxData[bOff + 3])) * stride;

        const x1 = (cx - bw * 0.5 - padX) / scale;
        const y1 = (cy - bh * 0.5 - padY) / scale;
        const w = bw / scale;
        const h = bh / scale;

        if (w < 18 || h < 18) continue;

        const landmarks: Array<{ x: number; y: number }> = [];
        const kOff = idx * 10;
        for (let k = 0; k < 5; k++) {
          const lx = ((col + kpsData[kOff + k * 2]) * stride - padX) / scale;
          const ly = ((row + kpsData[kOff + k * 2 + 1]) * stride - padY) / scale;
          landmarks.push({ x: lx, y: ly });
        }

        const clampedX = Math.max(0, x1);
        const clampedY = Math.max(0, y1);
        const clampedW = Math.min(srcW - clampedX, w - Math.max(0, -x1));
        const clampedH = Math.min(srcH - clampedY, h - Math.max(0, -y1));
        if (clampedW < 18 || clampedH < 18) continue;

        candidates.push({
          x: clampedX,
          y: clampedY,
          width: clampedW,
          height: clampedH,
          score,
          landmarks,
        });
      }
    }
  }

  // Dispose output tensors safely
  for (const key of Object.keys(outputs)) {
    outputs[key]?.dispose?.();
  }

  const faces = nms(candidates, nmsThreshold).slice(0, 12);
  return { faces, backend };
}
