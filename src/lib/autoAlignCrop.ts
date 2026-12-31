import type { FaceDetector } from "@mediapipe/tasks-vision";
import type { Crop as CropType } from "react-image-crop";
import { segmentHumanPartsForAlign } from "./bgRemoval";
import { installMediaPipeLogGuard, wrapMediaPipeModuleFactory } from "./mediapipeLogGuard";

const MEDIAPIPE_WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm";
const BLAZEFACE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";

let faceDetectorInstance: FaceDetector | null = null;
let faceDetectorPromise: Promise<FaceDetector | null> | null = null;

async function ensureFaceDetector(): Promise<FaceDetector | null> {
  if (faceDetectorInstance) return faceDetectorInstance;
  if (!faceDetectorPromise) {
    faceDetectorPromise = (async () => {
      try {
        const { FilesetResolver, FaceDetector: MpFaceDetector } = await import(
          "@mediapipe/tasks-vision"
        );
        const opts = {
          baseOptions: {
            modelAssetPath: BLAZEFACE_MODEL_URL,
            delegate: "CPU" as const,
          },
          runningMode: "IMAGE" as const,
          minDetectionConfidence: 0.42,
        };
        try {
          const [{ default: ModuleFactory }, { default: mpWasmBinaryUrl }] = await Promise.all([
            import("@mediapipe/tasks-vision/vision_wasm_module_internal.js"),
            import("@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url"),
          ]);
          (self as unknown as { ModuleFactory?: unknown }).ModuleFactory =
            wrapMediaPipeModuleFactory(ModuleFactory);
          faceDetectorInstance = await MpFaceDetector.createFromOptions(
            { wasmLoaderPath: "", wasmBinaryPath: mpWasmBinaryUrl },
            opts
          );
          return faceDetectorInstance;
        } catch {
          installMediaPipeLogGuard();
          const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
          faceDetectorInstance = await MpFaceDetector.createFromOptions(vision, opts);
          return faceDetectorInstance;
        }
      } catch {
        faceDetectorPromise = null;
        return null;
      }
    })();
  }
  return faceDetectorPromise;
}

export function preloadAutoAlignDetector(): Promise<FaceDetector | null> {
  return ensureFaceDetector();
}

export interface AutoAlignCropResult {
  angleDeg: number; // Rotation to apply around center to make eyes horizontally level (-20..20)
  cropPercent: CropType; // Percentage crop { unit: '%', x, y, width, height } on the aligned image
  eyesDetected: boolean;
  confidence: number;
  label: string;
}

/**
 * Renders an image rotated around its center by `angleDeg` with seamless edge-clamped border padding
 * so straightened photos never exhibit dark/black corner triangles.
 */
export function renderAlignedCanvas(
  source: HTMLImageElement | HTMLCanvasElement,
  angleDeg: number,
  maxDim = 2000
): HTMLCanvasElement {
  const natW = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const natH = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  const scale = Math.min(1, maxDim / Math.max(1, natW, natH));
  const w = Math.max(1, Math.round(natW * scale));
  const h = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  if (Math.abs(angleDeg) < 0.15) {
    ctx.drawImage(source, 0, 0, w, h);
    return canvas;
  }

  const rad = (angleDeg * Math.PI) / 180;
  const padX = Math.max(8, Math.round(w * 0.35));
  const padY = Math.max(8, Math.round(h * 0.35));

  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(rad);

  const topH = Math.max(1, Math.min(natH, Math.round(natH * 0.25)));
  const botStartY = Math.max(0, Math.round(natH * 0.75));
  const botH = Math.max(1, natH - botStartY);
  const leftW = Math.max(1, Math.min(natW, Math.round(natW * 0.25)));
  const rightStartX = Math.max(0, Math.round(natW * 0.75));
  const rightW = Math.max(1, natW - rightStartX);

  // Draw mirrored edge strips around the photo so tiny corner rotations never reveal black voids
  // Top strip
  ctx.save();
  ctx.scale(1, -1);
  ctx.drawImage(source, 0, 0, natW, topH, -w / 2, h / 2, w, padY);
  ctx.restore();
  // Bottom strip
  ctx.save();
  ctx.scale(1, -1);
  ctx.drawImage(source, 0, botStartY, natW, botH, -w / 2, -h / 2 - padY, w, padY);
  ctx.restore();
  // Left strip
  ctx.save();
  ctx.scale(-1, 1);
  ctx.drawImage(source, 0, 0, leftW, natH, w / 2, -h / 2, padX, h);
  ctx.restore();
  // Right strip
  ctx.save();
  ctx.scale(-1, 1);
  ctx.drawImage(source, rightStartX, 0, rightW, natH, -w / 2 - padX, -h / 2, padX, h);
  ctx.restore();

  // Sharp primary photo
  ctx.drawImage(source, -w / 2, -h / 2, w, h);
  ctx.restore();

  return canvas;
}

export interface DetectedFaceLandmarks {
  boxNorm: { minX: number; maxX: number; topY: number; botY: number };
  eyeLeftNorm: { x: number; y: number } | null;
  eyeRightNorm: { x: number; y: number } | null;
  eyeMidNorm: { x: number; y: number } | null;
  noseNorm: { x: number; y: number } | null;
  mouthNorm: { x: number; y: number } | null;
  eyeTiltFixDeg: number | null;
}

/**
 * Two-pass MediaPipe FaceDetector helper: runs pass 1 on 512px preview, then zooms into the
 * padded face ROI when the face is small so eye/nose/mouth keypoints reach sub-degree precision.
 */
export async function detectFaceBoxAndKeypoints(
  source: HTMLImageElement | HTMLCanvasElement
): Promise<DetectedFaceLandmarks | null> {
  const natW = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const natH = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (natW < 16 || natH < 16) return null;

  const detector = await Promise.race([
    ensureFaceDetector(),
    new Promise<null>((r) => setTimeout(() => r(null), 4500)),
  ]);
  if (!detector) return null;

  const detScale = Math.min(1, 512 / Math.max(natW, natH));
  const dw = Math.max(16, Math.round(natW * detScale));
  const dh = Math.max(16, Math.round(natH * detScale));
  const detCanvas = document.createElement("canvas");
  detCanvas.width = dw;
  detCanvas.height = dh;
  const dCtx = detCanvas.getContext("2d", { willReadFrequently: true });
  if (!dCtx) return null;
  dCtx.drawImage(source, 0, 0, dw, dh);

  let fdResult;
  try {
    fdResult = detector.detect(detCanvas);
  } catch {
    return null;
  }

  if (!fdResult?.detections || fdResult.detections.length === 0) return null;

  let bestDet = fdResult.detections[0];
  let bestArea = 0;
  for (const det of fdResult.detections) {
    const bb = det.boundingBox;
    if (bb) {
      const area = bb.width * bb.height;
      if (area > bestArea) {
        bestArea = area;
        bestDet = det;
      }
    }
  }
  if (!bestDet.boundingBox) return null;

  const bb = bestDet.boundingBox;
  let boxNorm = {
    minX: Math.max(0, bb.originX / dw),
    maxX: Math.min(1, (bb.originX + bb.width) / dw),
    topY: Math.max(0, bb.originY / dh),
    botY: Math.min(1, (bb.originY + bb.height) / dh),
  };

  let bestKps = bestDet.keypoints ? bestDet.keypoints.map((k) => ({ x: k.x, y: k.y })) : [];

  // Second zoomed-in pass around face ROI when face occupies <62% of preview height
  const faceW = (boxNorm.maxX - boxNorm.minX) * natW;
  const faceH = (boxNorm.botY - boxNorm.topY) * natH;
  if (bb.height < dh * 0.62 && faceW >= 24 && faceH >= 24) {
    const padX = faceW * 0.45;
    const padY = faceH * 0.45;
    const sx = Math.max(0, Math.floor(boxNorm.minX * natW - padX));
    const sy = Math.max(0, Math.floor(boxNorm.topY * natH - padY));
    const sw = Math.min(natW - sx, Math.ceil(faceW + padX * 2));
    const sh = Math.min(natH - sy, Math.ceil(faceH + padY * 2));

    if (sw >= 32 && sh >= 32) {
      const roiScale = Math.min(1, 384 / Math.max(sw, sh));
      const rw = Math.max(32, Math.round(sw * roiScale));
      const rh = Math.max(32, Math.round(sh * roiScale));
      const roiCanvas = document.createElement("canvas");
      roiCanvas.width = rw;
      roiCanvas.height = rh;
      const rCtx = roiCanvas.getContext("2d", { willReadFrequently: true });
      if (rCtx) {
        rCtx.drawImage(source, sx, sy, sw, sh, 0, 0, rw, rh);
        try {
          const roiRes = detector.detect(roiCanvas);
          if (roiRes?.detections && roiRes.detections.length > 0) {
            let rBest = roiRes.detections[0];
            let rArea = 0;
            for (const d of roiRes.detections) {
              if (d.boundingBox) {
                const a = d.boundingBox.width * d.boundingBox.height;
                if (a > rArea) {
                  rArea = a;
                  rBest = d;
                }
              }
            }
            if (rBest.boundingBox && rBest.keypoints && rBest.keypoints.length >= 2) {
              const rb = rBest.boundingBox;
              boxNorm = {
                minX: Math.max(0, (sx + (rb.originX / rw) * sw) / natW),
                maxX: Math.min(1, (sx + ((rb.originX + rb.width) / rw) * sw) / natW),
                topY: Math.max(0, (sy + (rb.originY / rh) * sh) / natH),
                botY: Math.min(1, (sy + ((rb.originY + rb.height) / rh) * sh) / natH),
              };
              bestKps = rBest.keypoints.map((k) => ({
                x: (sx + k.x * sw) / natW,
                y: (sy + k.y * sh) / natH,
              }));
            }
          }
        } catch {
          // Keep pass-1 keypoints
        }
      }
    }
  }

  let eyeLeftNorm: { x: number; y: number } | null = null;
  let eyeRightNorm: { x: number; y: number } | null = null;
  let eyeMidNorm: { x: number; y: number } | null = null;
  let eyeTiltFixDeg: number | null = null;

  const noseNorm = bestKps.length >= 3 ? bestKps[2] : null;
  const mouthNorm = bestKps.length >= 4 ? bestKps[3] : null;

  if (bestKps.length >= 2) {
    const k0 = bestKps[0];
    const k1 = bestKps[1];
    const leftK = k0.x <= k1.x ? k0 : k1;
    const rightK = k0.x <= k1.x ? k1 : k0;
    const dxPx = (rightK.x - leftK.x) * natW;
    const dyPx = (rightK.y - leftK.y) * natH;
    const boxWPx = Math.max(1, (boxNorm.maxX - boxNorm.minX) * natW);
    const boxHPx = Math.max(1, (boxNorm.maxY - boxNorm.minY) * natH);
    const boxRatio = boxHPx / boxWPx;

    // Require clear horizontal eye separation and a sane frontal face box ratio
    if (dxPx >= Math.max(natW * 0.035, boxWPx * 0.22) && boxRatio >= 0.45 && boxRatio <= 1.9) {
      eyeLeftNorm = leftK;
      eyeRightNorm = rightK;
      eyeMidNorm = {
        x: (leftK.x + rightK.x) * 0.5,
        y: (leftK.y + rightK.y) * 0.5,
      };
      const rawTilt = (Math.atan2(dyPx, dxPx) * 180) / Math.PI;
      const fixDeg = -rawTilt;

      // Cross-check roll with the vertical facial midline (eyeMid -> mouth or nose)
      // so slight side-pose yaw or noisy keypoints never twist an upright photo crooked.
      let midlineAgrees = true;
      const lowerRef = mouthNorm || noseNorm;
      if (lowerRef && eyeMidNorm) {
        const mdx = (lowerRef.x - eyeMidNorm.x) * natW;
        const mdy = (lowerRef.y - eyeMidNorm.y) * natH;
        const mDist = Math.hypot(mdx, mdy);
        if (mDist >= boxHPx * 0.16 && mdy > 0) {
          // For an upright face tilted clockwise by +rawTilt, the vector down from eyes to mouth
          // tilts counter-clockwise from +Y, i.e., atan2(-mdx, mdy) ≈ rawTilt.
          const midlineTilt = (Math.atan2(-mdx, mdy) * 180) / Math.PI;
          const diff = Math.abs(midlineTilt - rawTilt);
          if (diff > 14) {
            midlineAgrees = false;
          }
          // If eyes say tilted notably but the facial midline is nearly dead-vertical (< 1.5°),
          // prefer keeping the photo upright rather than skewing it.
          if (Math.abs(rawTilt) >= 2.5 && Math.abs(midlineTilt) < 1.5) {
            midlineAgrees = false;
          }
        }
      }

      if (Math.abs(fixDeg) < 1.5 || !midlineAgrees) {
        eyeTiltFixDeg = 0;
      } else if (Math.abs(fixDeg) <= 15) {
        eyeTiltFixDeg = Math.round(fixDeg * 10) / 10;
      } else {
        // Extreme detected angles on short-range BlazeFace are frequently false/sideways reads;
        // keep original orientation rather than crossing the photo.
        eyeTiltFixDeg = 0;
      }
    }
  }

  return {
    boxNorm,
    eyeLeftNorm,
    eyeRightNorm,
    eyeMidNorm,
    noseNorm,
    mouthNorm,
    eyeTiltFixDeg,
  };
}

function estimateFallbackYCbCrFace(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): { minX: number; maxX: number; topY: number; botY: number; angleDeg: number } | null {
  const data = ctx.getImageData(0, 0, w, h).data;
  let minX = w;
  let maxX = -1;
  let topY = h;
  let botY = -1;
  let count = 0;

  for (let y = Math.floor(h * 0.04); y < Math.floor(h * 0.80); y++) {
    const row = y * w * 4;
    for (let x = Math.floor(w * 0.08); x < Math.floor(w * 0.92); x++) {
      const p = row + x * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      if (r > 60 && g > 40 && b > 20 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173 && r > g && r > b) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < topY) topY = y;
        if (y > botY) botY = y;
        count++;
      }
    }
  }

  if (count < Math.max(40, w * h * 0.015) || maxX <= minX || botY <= topY) {
    return null;
  }

  // Never rotate images based on raw YCbCr skin blobs (wall/neck/hands easily create false skew).
  return { minX, maxX, topY, botY, angleDeg: 0 };
}

function clampAspectCropPx(
  desiredCx: number,
  desiredTop: number,
  desiredW: number,
  desiredH: number,
  imgW: number,
  imgH: number,
  targetAspect?: number
): { x: number; y: number; width: number; height: number } {
  const safeCx = Math.max(0, Math.min(imgW, desiredCx));
  let w = Math.max(imgW * 0.22, desiredW);
  let h = Math.max(imgH * 0.22, desiredH);

  if (targetAspect && targetAspect > 0) {
    w = h * targetAspect;
    if (w > imgW) {
      w = imgW;
      h = w / targetAspect;
    }
    if (h > imgH) {
      h = imgH;
      w = h * targetAspect;
    }
  } else {
    w = Math.min(imgW, w);
    h = Math.min(imgH, h);
  }

  // Enforce exact equal left and right margins around safeCx instead of clamping against one edge.
  const maxHalfW = Math.min(safeCx, imgW - safeCx);
  const maxSymW = maxHalfW * 2;
  if (w > maxSymW && maxSymW >= imgW * 0.28) {
    w = maxSymW;
    if (targetAspect && targetAspect > 0) {
      h = w / targetAspect;
      if (h > imgH) {
        h = imgH;
        w = h * targetAspect;
      }
    }
  }

  const x =
    w <= maxSymW + 0.001
      ? safeCx - w * 0.5
      : Math.max(0, Math.min(imgW - w, safeCx - w * 0.5));
  const y = Math.max(0, Math.min(imgH - h, desiredTop));
  return { x, y, width: w, height: h };
}

/**
 * 100% client-side Auto Align & Crop for passport & portrait photos.
 * Uses two-pass MediaPipe FaceDetector eye/nose/mouth keypoints + MediaPipe Selfie Multiclass masks
 * (with YCbCr skin/moment fallback) to compute exact 0.1-degree horizontal eye-level alignment
 * and biometric passport framing.
 */
export async function detectAutoAlignAndCrop(
  source: HTMLImageElement | HTMLCanvasElement,
  targetAspect?: number
): Promise<AutoAlignCropResult> {
  const natW = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const natH = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;

  const fallbackResult = (): AutoAlignCropResult => {
    const aspect = targetAspect && targetAspect > 0 ? targetAspect : 35 / 45;
    let w = natW * 0.84;
    let h = w / aspect;
    if (h > natH * 0.88) {
      h = natH * 0.88;
      w = h * aspect;
    }
    const px = clampAspectCropPx(natW * 0.5, natH * 0.06, w, h, natW, natH, aspect);
    return {
      angleDeg: 0,
      cropPercent: {
        unit: "%",
        x: (px.x / natW) * 100,
        y: (px.y / natH) * 100,
        width: (px.width / natW) * 100,
        height: (px.height / natH) * 100,
      },
      eyesDetected: false,
      confidence: 0.3,
      label: "Centered Frame",
    };
  };

  if (natW < 16 || natH < 16) return fallbackResult();

  const detScale = Math.min(1, 384 / Math.max(natW, natH));
  const dw = Math.max(16, Math.round(natW * detScale));
  const dh = Math.max(16, Math.round(natH * detScale));
  const detCanvas = document.createElement("canvas");
  detCanvas.width = dw;
  detCanvas.height = dh;
  const dCtx = detCanvas.getContext("2d", { willReadFrequently: true });
  if (!dCtx) return fallbackResult();
  dCtx.drawImage(source, 0, 0, dw, dh);

  const [mpMasks, fdLandmarks] = await Promise.all([
    segmentHumanPartsForAlign(detCanvas),
    detectFaceBoxAndKeypoints(source),
  ]);

  let angleDeg = 0;
  let eyesDetected = false;
  let eyeMidNorm: { x: number; y: number } | null = null;
  let mouthNorm: { x: number; y: number } | null = null;
  let fdBoxNorm: { minX: number; maxX: number; topY: number; botY: number } | null = null;

  // 1. Sub-degree eye-line alignment from two-pass BlazeFace keypoints
  if (fdLandmarks) {
    fdBoxNorm = fdLandmarks.boxNorm;
    eyeMidNorm = fdLandmarks.eyeMidNorm;
    mouthNorm = fdLandmarks.mouthNorm;
    if (eyeMidNorm && fdLandmarks.eyeTiltFixDeg !== null) {
      eyesDetected = true;
      if (Math.abs(fdLandmarks.eyeTiltFixDeg) >= 1.5) {
        angleDeg = fdLandmarks.eyeTiltFixDeg;
      } else {
        angleDeg = 0;
      }
    }
  }

  // 2. Semantic face/hair/shoulder bounds from MediaPipe Selfie Multiclass
  let hairTopNorm: number | null = null;
  let hairTopXNorm: number | null = null;
  let faceCenterXNorm: number | null = null;
  let faceTopNorm: number | null = null;
  let faceBotNorm: number | null = null;
  let faceLeftNorm: number | null = null;
  let faceRightNorm: number | null = null;
  let shLeftNorm: number | null = null;
  let shRightNorm: number | null = null;

  if (mpMasks) {
    const mw = mpMasks.width;
    const mh = mpMasks.height;
    const fArr = new Float32Array(mpMasks.faceSkin);
    const hArr = new Float32Array(mpMasks.hair);
    const cArr = new Float32Array(mpMasks.clothes);
    const bArr = new Float32Array(mpMasks.bodySkin);

    let fMinX = mw, fMaxX = -1, fTop = mh, fBot = -1, fCnt = 0;
    let sumX = 0;

    for (let y = 0; y < mh; y++) {
      const row = y * mw;
      for (let x = 0; x < mw; x++) {
        if (fArr[row + x] >= 0.30) {
          if (x < fMinX) fMinX = x;
          if (x > fMaxX) fMaxX = x;
          if (y < fTop) fTop = y;
          if (y > fBot) fBot = y;
          sumX += x;
          fCnt++;
        }
      }
    }

    if (fCnt >= Math.max(10, mw * mh * 0.0025) && fMaxX > fMinX && fBot > fTop) {
      faceLeftNorm = fMinX / mw;
      faceRightNorm = (fMaxX + 1) / mw;
      faceTopNorm = fTop / mh;
      faceBotNorm = (fBot + 1) / mh;
      faceCenterXNorm = sumX / fCnt / mw;

      // Skin-mask PCA moment is intentionally NOT used for rotation because neck/ear/lighting
      // asymmetry frequently tilts upright passport photos artificially.

      // Hair crown top: scan upward from faceTop stopping if there's a vertical gap with no hair
      // so dark background objects near y=0 never artificially expand head height.
      const hScanL = Math.max(0, Math.floor(fMinX - (fMaxX - fMinX) * 0.30));
      const hScanR = Math.min(mw - 1, Math.ceil(fMaxX + (fMaxX - fMinX) * 0.30));
      let hTop = fTop;
      let hTopXSum = (fMinX + fMaxX) * 0.5;
      let hTopXCnt = 1;
      let gapRows = 0;
      const maxGapRows = Math.max(3, Math.round(mh * 0.025));
      for (let y = Math.min(mh - 1, fTop + Math.round((fBot - fTop) * 0.15)); y >= 0; y--) {
        const row = y * mw;
        let rowSumX = 0;
        let rowCnt = 0;
        for (let x = hScanL; x <= hScanR; x++) {
          if (hArr[row + x] >= 0.30) {
            rowSumX += x;
            rowCnt++;
          }
        }
        if (rowCnt > 0) {
          hTop = y;
          hTopXSum = rowSumX;
          hTopXCnt = rowCnt;
          gapRows = 0;
        } else if (y < fTop) {
          gapRows++;
          if (gapRows >= maxGapRows) break;
        }
      }
      if (hTop < fBot) {
        hairTopNorm = hTop / mh;
        hairTopXNorm = (hTopXSum / hTopXCnt) / mw;
      }

      // Shoulder width envelope just below chin
      const shTop = Math.min(mh - 1, fBot);
      const shBot = Math.min(mh - 1, fBot + Math.round((fBot - fTop) * 0.75));
      let sMinX = mw, sMaxX = -1;
      for (let y = shTop; y <= shBot; y++) {
        const row = y * mw;
        for (let x = 0; x < mw; x++) {
          if (cArr[row + x] >= 0.42 || bArr[row + x] >= 0.48) {
            if (x < sMinX) sMinX = x;
            if (x > sMaxX) sMaxX = x;
          }
        }
      }
      if (sMaxX > sMinX) {
        shLeftNorm = sMinX / mw;
        shRightNorm = (sMaxX + 1) / mw;
      }
    }
  }

  // 3. YCbCr skin fallback if neither MediaPipe model returned face bounds (framing only — no rotation)
  if (faceCenterXNorm === null && !fdBoxNorm) {
    const fb = estimateFallbackYCbCrFace(dCtx, dw, dh);
    if (!fb) return fallbackResult();
    faceLeftNorm = fb.minX / dw;
    faceRightNorm = (fb.maxX + 1) / dw;
    faceTopNorm = fb.topY / dh;
    faceBotNorm = (fb.botY + 1) / dh;
    faceCenterXNorm = (faceLeftNorm + faceRightNorm) * 0.5;
  }

  const useLeft = faceLeftNorm ?? fdBoxNorm?.minX ?? 0.3;
  const useRight = faceRightNorm ?? fdBoxNorm?.maxX ?? 0.7;
  const useTop = faceTopNorm ?? fdBoxNorm?.topY ?? 0.2;
  const useBot = faceBotNorm ?? fdBoxNorm?.botY ?? 0.6;
  const rawFaceH = Math.max(0.08, useBot - useTop);

  // Guard crown height for bald/short-haired subjects where hair mask stops near forehead
  const anatomicalCrown =
    eyeMidNorm && mouthNorm && mouthNorm.y > eyeMidNorm.y
      ? Math.max(0, eyeMidNorm.y - 1.32 * (mouthNorm.y - eyeMidNorm.y))
      : Math.max(0, useTop - rawFaceH * 0.24);
  const rawHeadTop =
    hairTopNorm !== null && hairTopNorm < useTop - rawFaceH * 0.04
      ? Math.min(hairTopNorm, useTop)
      : Math.min(hairTopNorm ?? useTop, anatomicalCrown);

  const anatomicalChin =
    eyeMidNorm && mouthNorm && mouthNorm.y > eyeMidNorm.y
      ? Math.min(0.98, mouthNorm.y + 0.68 * (mouthNorm.y - eyeMidNorm.y))
      : useBot;
  const rawChinBot = Math.max(
    useBot,
    fdBoxNorm ? fdBoxNorm.botY : 0,
    Math.min(anatomicalChin, useBot + rawFaceH * 0.16)
  );

  // Center strictly using symmetric anchors (eye midpoint, face box edges, and unclipped shoulders)
  // rather than nose/mouth perspective so left and right border margins stay equal.
  const rawEyeY = eyeMidNorm ? eyeMidNorm.y : useTop + rawFaceH * 0.36;
  const rawFaceMidX = (useLeft + useRight) * 0.5;
  const rawEyeMidX = eyeMidNorm ? eyeMidNorm.x : null;

  // Map landmark and boundary points into the aligned (rotated by angleDeg around center) frame
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const mapPt = (nx: number, ny: number) => {
    const dx = nx * natW - natW * 0.5;
    const dy = ny * natH - natH * 0.5;
    return {
      x: natW * 0.5 + dx * cos - dy * sin,
      y: natH * 0.5 + dx * sin + dy * cos,
    };
  };

  const pFaceL = mapPt(useLeft, useTop + rawFaceH * 0.5);
  const pFaceR = mapPt(useRight, useTop + rawFaceH * 0.5);
  const faceMidX = (pFaceL.x + pFaceR.x) * 0.5;
  const faceSpanPx = Math.max(1, Math.abs(pFaceR.x - pFaceL.x));
  const pEyeMid = rawEyeMidX !== null ? mapPt(rawEyeMidX, rawEyeY) : null;

  let shMidX: number | null = null;
  let alignedShWidthPx: number | null = null;
  if (shLeftNorm !== null && shRightNorm !== null) {
    const shYNorm = Math.min(0.99, useBot + rawFaceH * 0.35);
    const pShL = mapPt(shLeftNorm, shYNorm);
    const pShR = mapPt(shRightNorm, shYNorm);
    alignedShWidthPx = Math.abs(pShR.x - pShL.x);
    const bothShouldersUnclipped = shLeftNorm > 0.02 && shRightNorm < 0.98;
    const refHeadX = pEyeMid ? pEyeMid.x : faceMidX;
    if (bothShouldersUnclipped && Math.abs((pShL.x + pShR.x) * 0.5 - refHeadX) <= faceSpanPx * 0.35) {
      shMidX = (pShL.x + pShR.x) * 0.5;
    }
  }

  let symmetricCx: number;
  if (pEyeMid && shMidX !== null) {
    symmetricCx = pEyeMid.x * 0.40 + faceMidX * 0.25 + shMidX * 0.35;
  } else if (pEyeMid) {
    symmetricCx = pEyeMid.x * 0.60 + faceMidX * 0.40;
  } else if (shMidX !== null) {
    symmetricCx = faceMidX * 0.60 + shMidX * 0.40;
  } else {
    symmetricCx = faceCenterXNorm !== null ? mapPt(faceCenterXNorm, rawEyeY).x : faceMidX;
  }

  // On already-centered portraits (within 2.5% of image center), snap to exact 50%
  // so both crop-to-subject AND photo-to-crop left/right margins match pixel-for-pixel.
  if (Math.abs(symmetricCx - natW * 0.5) <= natW * 0.025) {
    symmetricCx = natW * 0.5;
  }

  const crownAnchorX = hairTopXNorm ?? rawFaceMidX;
  const pHeadTop = mapPt(crownAnchorX, rawHeadTop);
  const pChin = mapPt(rawFaceMidX, rawChinBot);
  const pCenter = { x: symmetricCx, y: mapPt(rawFaceMidX, rawEyeY).y };

  const headHeightPx = Math.max(
    natH * 0.14,
    Math.abs(pChin.y - pHeadTop.y),
    (pChin.y - pCenter.y) * 1.85
  );

  // Biometric passport standard framing: head ~57% of frame height, ~10% headroom above hair crown
  let desiredH = headHeightPx / 0.57;
  const aspect = targetAspect && targetAspect > 0 ? targetAspect : natW / natH;
  let desiredW = desiredH * aspect;

  // Symmetric shoulder envelope guard: ensure equal comfortable margin on both left and right
  if (alignedShWidthPx !== null && alignedShWidthPx > desiredW * 0.90) {
    const maxSymW = Math.min(symmetricCx, natW - symmetricCx) * 2;
    const targetShW = alignedShWidthPx * 1.12; // ~6% breathing room on left & right equally
    const expandedW = Math.min(maxSymW >= natW * 0.28 ? maxSymW : natW, Math.max(desiredW, Math.min(desiredW * 1.18, targetShW)));
    const expandedH = expandedW / aspect;
    if (expandedH <= natH) {
      desiredW = expandedW;
      desiredH = expandedH;
    }
  }

  const desiredTop = pHeadTop.y - desiredH * 0.10;
  let pxCrop = clampAspectCropPx(symmetricCx, desiredTop, desiredW, desiredH, natW, natH, aspect);

  // If symmetric width clamping reduced height, re-evaluate top headroom cleanly for the final height
  if (Math.abs(pxCrop.height - desiredH) > 1) {
    const adjustedTop = pHeadTop.y - pxCrop.height * 0.10;
    pxCrop = {
      ...pxCrop,
      y: Math.max(0, Math.min(natH - pxCrop.height, adjustedTop)),
    };
  }

  const cropPercent: CropType = {
    unit: "%",
    x: Math.max(0, Math.min(99, (pxCrop.x / natW) * 100)),
    y: Math.max(0, Math.min(99, (pxCrop.y / natH) * 100)),
    width: Math.max(1, Math.min(100, (pxCrop.width / natW) * 100)),
    height: Math.max(1, Math.min(100, (pxCrop.height / natH) * 100)),
  };

  const label =
    Math.abs(angleDeg) >= 0.2
      ? `Aligned ${angleDeg > 0 ? "+" : ""}${angleDeg.toFixed(1)}° & Framed`
      : "Face Centered & Framed";

  return {
    angleDeg,
    cropPercent,
    eyesDetected,
    confidence: eyesDetected ? 0.97 : mpMasks ? 0.86 : 0.65,
    label,
  };
}
