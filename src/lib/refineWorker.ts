import {
  processMattePipeline,
  type HumanSemanticMasks,
  type RawMatteResult,
} from "./bgRemovalPipeline";

export interface RefineWorkerMessage {
  type: "refine";
  id: number;
  w: number;
  h: number;
  workW: number;
  workH: number;
  workBuffer: ArrayBuffer | null;
  fullBuffer: ArrayBuffer;
  rmbgRes: { width: number; height: number; buffer: ArrayBuffer } | null;
  modnetRes: { width: number; height: number; buffer: ArrayBuffer } | null;
  mpMasks: {
    width: number;
    height: number;
    bg: ArrayBuffer;
    hair: ArrayBuffer;
    bodySkin: ArrayBuffer;
    faceSkin: ArrayBuffer;
    clothes: ArrayBuffer;
    others: ArrayBuffer;
  } | null;
  objectStrictness: number;
  isolateMainSubject: boolean;
  severTouchingObjects?: boolean;
  removeBackgroundNoise: boolean;
  decontaminateHalos: boolean;
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<RefineWorkerMessage>) => void) | null;
  postMessage: (message: any, transfer?: Transferable[]) => void;
};

workerScope.onmessage = (event: MessageEvent<RefineWorkerMessage>) => {
  const msg = event.data;
  if (msg.type !== "refine") return;

  try {
    const fullPixels = new Uint8ClampedArray(msg.fullBuffer);
    const workPixels = msg.workBuffer ? new Uint8ClampedArray(msg.workBuffer) : fullPixels;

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

    const mpRes: HumanSemanticMasks | null = msg.mpMasks
      ? {
          width: msg.mpMasks.width,
          height: msg.mpMasks.height,
          bg: new Float32Array(msg.mpMasks.bg),
          hair: new Float32Array(msg.mpMasks.hair),
          bodySkin: new Float32Array(msg.mpMasks.bodySkin),
          faceSkin: new Float32Array(msg.mpMasks.faceSkin),
          clothes: new Float32Array(msg.mpMasks.clothes),
          others: new Float32Array(msg.mpMasks.others),
        }
      : null;

    processMattePipeline({
      w: msg.w,
      h: msg.h,
      workW: msg.workW,
      workH: msg.workH,
      workPixels,
      fullPixels,
      rmbgRes,
      modnetRes,
      mpRes,
      objectStrictness: msg.objectStrictness,
      isolateMainSubject: msg.isolateMainSubject,
      severTouchingObjects: msg.severTouchingObjects,
      removeBackgroundNoise: msg.removeBackgroundNoise,
      decontaminateHalos: msg.decontaminateHalos,
    });

    const outBuf = fullPixels.buffer;
    workerScope.postMessage({ type: "result", id: msg.id, fullBuffer: outBuf }, [outBuf]);
  } catch (err: any) {
    workerScope.postMessage({
      type: "error",
      id: msg.id,
      error: err?.message || String(err),
    });
  }
};
