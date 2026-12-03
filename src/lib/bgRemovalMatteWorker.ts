import {
  processMattePipeline,
  type HumanSemanticMasks,
  type RawMatteResult,
} from "./bgRemovalPipeline";
import type { TransferableMpMasks } from "./bgRemovalWorker";

export type MatteWorkerRequest =
  | {
      type: "prepare_bitmap";
      id: number;
      w: number;
      h: number;
      workW: number;
      workH: number;
      bitmap: ImageBitmap;
    }
  | {
      type: "finalize_bitmap";
      id: number;
      rmbgRes: { width: number; height: number; buffer: ArrayBuffer } | null;
      modnetRes: { width: number; height: number; buffer: ArrayBuffer } | null;
      mpMasks: TransferableMpMasks | null;
      objectStrictness: number;
      isolateMainSubject: boolean;
      severTouchingObjects?: boolean;
      removeBackgroundNoise: boolean;
      decontaminateHalos: boolean;
      resolvedBgColor: string | null;
    }
  | { type: "cancel_job"; id: number };

interface PreparedMatteJob {
  w: number;
  h: number;
  workW: number;
  workH: number;
  fullPixels: Uint8ClampedArray;
  workPixels: Uint8ClampedArray;
}

const preparedJobs = new Map<number, PreparedMatteJob>();

let fullCanvas: OffscreenCanvas | null = null;
let fullCtx: OffscreenCanvasRenderingContext2D | null = null;
let workCanvas: OffscreenCanvas | null = null;
let workCtx: OffscreenCanvasRenderingContext2D | null = null;
let bgCanvas: OffscreenCanvas | null = null;
let bgCtx: OffscreenCanvasRenderingContext2D | null = null;

function ensureOffscreen(
  ref: OffscreenCanvas | null,
  ctxRef: OffscreenCanvasRenderingContext2D | null,
  w: number,
  h: number
): { canvas: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D } {
  let c = ref;
  let ctx = ctxRef;
  if (!c) {
    c = new OffscreenCanvas(w, h);
    ctx = c.getContext("2d", { willReadFrequently: true });
  } else if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  if (!ctx) throw new Error("OffscreenCanvas 2D context unavailable.");
  return { canvas: c, ctx };
}

function decodeMpMasks(mpMasks: TransferableMpMasks | null): HumanSemanticMasks | null {
  if (!mpMasks) return null;
  return {
    width: mpMasks.width,
    height: mpMasks.height,
    bg: new Float32Array(mpMasks.bg),
    hair: new Float32Array(mpMasks.hair),
    bodySkin: new Float32Array(mpMasks.bodySkin),
    faceSkin: new Float32Array(mpMasks.faceSkin),
    clothes: new Float32Array(mpMasks.clothes),
    others: new Float32Array(mpMasks.others),
  };
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<MatteWorkerRequest>) => void) | null;
  postMessage: (message: any, transfer?: Transferable[]) => void;
};

workerScope.onmessage = async (event: MessageEvent<MatteWorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === "cancel_job") {
    preparedJobs.delete(msg.id);
    return;
  }

  if (msg.type === "prepare_bitmap") {
    try {
      const fullObj = ensureOffscreen(fullCanvas, fullCtx, msg.w, msg.h);
      fullCanvas = fullObj.canvas;
      fullCtx = fullObj.ctx;
      fullCtx.clearRect(0, 0, msg.w, msg.h);
      fullCtx.imageSmoothingEnabled = true;
      fullCtx.imageSmoothingQuality = "high";
      fullCtx.drawImage(msg.bitmap, 0, 0, msg.w, msg.h);
      msg.bitmap.close();

      const fullPixels = fullCtx.getImageData(0, 0, msg.w, msg.h).data;

      let workPixels = fullPixels;
      if (msg.workW !== msg.w || msg.workH !== msg.h) {
        const workObj = ensureOffscreen(workCanvas, workCtx, msg.workW, msg.workH);
        workCanvas = workObj.canvas;
        workCtx = workObj.ctx;
        workCtx.clearRect(0, 0, msg.workW, msg.workH);
        workCtx.imageSmoothingEnabled = true;
        workCtx.imageSmoothingQuality = "high";
        workCtx.drawImage(fullCanvas, 0, 0, msg.workW, msg.workH);
        workPixels = workCtx.getImageData(0, 0, msg.workW, msg.workH).data;
      }

      preparedJobs.set(msg.id, {
        w: msg.w,
        h: msg.h,
        workW: msg.workW,
        workH: msg.workH,
        fullPixels,
        workPixels,
      });

      workerScope.postMessage({ type: "prepared", id: msg.id });
    } catch (err: any) {
      try {
        msg.bitmap.close();
      } catch {
        // ignore
      }
      preparedJobs.delete(msg.id);
      workerScope.postMessage({
        type: "error",
        id: msg.id,
        error: err?.message || String(err),
      });
    }
    return;
  }

  if (msg.type === "finalize_bitmap") {
    const job = preparedJobs.get(msg.id);
    preparedJobs.delete(msg.id);
    if (!job) {
      workerScope.postMessage({
        type: "error",
        id: msg.id,
        error: "Prepared matte buffer expired.",
      });
      return;
    }

    try {
      const rmbgRes: RawMatteResult | null = msg.rmbgRes
        ? {
            width: msg.rmbgRes.width,
            height: msg.rmbgRes.height,
            data: new Float32Array(msg.rmbgRes.buffer),
          }
        : null;

      const modnetRes: RawMatteResult | null = msg.modnetRes
        ? {
            width: msg.modnetRes.width,
            height: msg.modnetRes.height,
            data: new Float32Array(msg.modnetRes.buffer),
          }
        : null;

      if (!rmbgRes && !modnetRes) {
        throw new Error("AI foreground inference produced no output.");
      }

      processMattePipeline({
        w: job.w,
        h: job.h,
        workW: job.workW,
        workH: job.workH,
        workPixels: job.workPixels,
        fullPixels: job.fullPixels,
        rmbgRes,
        modnetRes,
        mpRes: decodeMpMasks(msg.mpMasks),
        objectStrictness: msg.objectStrictness,
        isolateMainSubject: msg.isolateMainSubject,
        severTouchingObjects: msg.severTouchingObjects,
        removeBackgroundNoise: msg.removeBackgroundNoise,
        decontaminateHalos: msg.decontaminateHalos,
      });

      const fullObj = ensureOffscreen(fullCanvas, fullCtx, job.w, job.h);
      fullCanvas = fullObj.canvas;
      fullCtx = fullObj.ctx;
      const outImgData = new ImageData(job.fullPixels as ImageDataArray, job.w, job.h);
      fullCtx.putImageData(outImgData, 0, 0);

      let targetCanvas = fullCanvas;
      if (msg.resolvedBgColor) {
        const bgObj = ensureOffscreen(bgCanvas, bgCtx, job.w, job.h);
        bgCanvas = bgObj.canvas;
        bgCtx = bgObj.ctx;
        bgCtx.fillStyle = msg.resolvedBgColor;
        bgCtx.fillRect(0, 0, job.w, job.h);
        bgCtx.drawImage(fullCanvas, 0, 0);
        targetCanvas = bgCanvas;
      }

      const blob = await targetCanvas
        .convertToBlob({ type: "image/webp", quality: 0.98 })
        .catch(() => targetCanvas.convertToBlob({ type: "image/png" }));
      workerScope.postMessage({ type: "result_blob", id: msg.id, blob });
    } catch (err: any) {
      workerScope.postMessage({
        type: "error",
        id: msg.id,
        error: err?.message || String(err),
      });
    }
  }
};
