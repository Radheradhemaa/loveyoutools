import type { VideoExportOptions } from './types';

export interface VideoExportCapabilities {
  supportsMediaRecorder: boolean;
  supportsWebCodecs: boolean;
  supportsMp4: boolean;
  supportsWebm: boolean;
  mp4Mime: string | null;
  webmMime: string | null;
  supports4k: boolean;
}

const MP4_MIMES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1.4d002a,mp4a.40.2',
  'video/mp4;codecs=avc1',
  'video/mp4',
];

const WEBM_MIMES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

export function detectVideoExportCapabilities(): VideoExportCapabilities {
  const supportsMediaRecorder = typeof MediaRecorder !== 'undefined';
  const supportsWebCodecs = typeof (window as unknown as { VideoEncoder?: unknown }).VideoEncoder === 'function';

  let mp4Mime: string | null = null;
  let webmMime: string | null = null;

  if (supportsMediaRecorder && typeof MediaRecorder.isTypeSupported === 'function') {
    mp4Mime = MP4_MIMES.find((m) => MediaRecorder.isTypeSupported(m)) || null;
    webmMime = WEBM_MIMES.find((m) => MediaRecorder.isTypeSupported(m)) || null;
  }

  const deviceMem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
  const supports4k =
    (supportsWebCodecs || Boolean(mp4Mime || webmMime)) &&
    (deviceMem === undefined || deviceMem >= 4);

  return {
    supportsMediaRecorder,
    supportsWebCodecs,
    supportsMp4: Boolean(mp4Mime),
    supportsWebm: Boolean(webmMime),
    mp4Mime,
    webmMime,
    supports4k,
  };
}

export function resolveExportDimensions(
  srcW: number,
  srcH: number,
  preset: VideoExportOptions['resolution']
): { width: number; height: number } {
  const safeW = Math.max(2, srcW);
  const safeH = Math.max(2, srcH);
  const aspect = safeW / safeH;

  let maxHeight = safeH;
  if (preset === '720p') maxHeight = 720;
  else if (preset === '1080p') maxHeight = 1080;
  else if (preset === '4k') maxHeight = 2160;

  let h = preset === 'original' ? safeH : Math.min(maxHeight, safeH >= maxHeight ? maxHeight : maxHeight);
  let w = Math.round(h * aspect);

  // Clamp very tall portrait outputs so encoders never reject odd/oversized heights
  if (preset !== 'original' && safeW < safeH) {
    const targetShort = preset === '720p' ? 720 : preset === '1080p' ? 1080 : 2160;
    w = targetShort;
    h = Math.round(w / aspect);
  }

  // Video codecs require even pixel dimensions
  w = Math.max(2, Math.round(w / 2) * 2);
  h = Math.max(2, Math.round(h / 2) * 2);
  return { width: w, height: h };
}

function getBitrateBps(width: number, height: number, quality: VideoExportOptions['quality']): number {
  const pixels = width * height;
  const base =
    pixels >= 3840 * 2160
      ? 20_000_000
      : pixels >= 1920 * 1080
        ? 8_000_000
        : pixels >= 1280 * 720
          ? 4_500_000
          : 2_500_000;
  if (quality === 'ultra') return Math.round(base * 1.65);
  if (quality === 'high') return Math.round(base * 1.2);
  return base;
}

export interface VideoExportProgress {
  percent: number;
  currentTimeSec: number;
  durationSec: number;
  elapsedSec: number;
}

export interface RunVideoExportParams {
  videoEl: HTMLVideoElement;
  exportCanvas: HTMLCanvasElement;
  options: VideoExportOptions;
  renderFrame: (targetCanvas: HTMLCanvasElement) => void;
  onProgress: (p: VideoExportProgress) => void;
  signal: AbortSignal;
}

/**
 * Exports composited video with audio preservation using real MediaRecorder streaming.
 * Uses the exact requested MIME (MP4 when natively supported by browser, WebM otherwise).
 * Never loads the whole video into RAM — streams encoded chunks progressively into a final Blob.
 */
export async function exportCompositedVideo({
  videoEl,
  exportCanvas,
  options,
  renderFrame,
  onProgress,
  signal,
}: RunVideoExportParams): Promise<{ blob: Blob; mimeType: string; extension: 'mp4' | 'webm' }> {
  const caps = detectVideoExportCapabilities();
  if (!caps.supportsMediaRecorder) {
    throw new Error('This browser does not support in-browser video recording export.');
  }

  let chosenMime: string | null = null;
  let extension: 'mp4' | 'webm' = options.format;

  if (options.format === 'mp4') {
    if (caps.mp4Mime) {
      chosenMime = caps.mp4Mime;
      extension = 'mp4';
    } else {
      throw new Error(
        'Native MP4 export is not supported in this browser. Please select WebM export instead.'
      );
    }
  } else {
    chosenMime = caps.webmMime;
    extension = 'webm';
    if (!chosenMime) {
      throw new Error('WebM video export is not supported in this browser.');
    }
  }

  const duration = Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : 0;
  if (duration <= 0) {
    throw new Error('Video duration could not be determined. Please wait for the video to finish loading.');
  }

  const { width, height } = resolveExportDimensions(
    videoEl.videoWidth || 1280,
    videoEl.videoHeight || 720,
    options.resolution
  );
  exportCanvas.width = width;
  exportCanvas.height = height;

  const prevTime = videoEl.currentTime;
  const prevMuted = videoEl.muted;
  const prevVolume = videoEl.volume;
  const prevRate = videoEl.playbackRate;
  const prevLoop = videoEl.loop;

  const startedAt = performance.now();

  // Prepare canvas + optional audio stream
  const canvasStream = exportCanvas.captureStream(options.fps);
  const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

  let audioCtx: AudioContext | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  if (options.includeAudio) {
    try {
      const elWithCapture = videoEl as HTMLVideoElement & {
        captureStream?: () => MediaStream;
        mozCaptureStream?: () => MediaStream;
      };
      const rawStream = elWithCapture.captureStream?.() || elWithCapture.mozCaptureStream?.();
      const rawAudioTracks = rawStream?.getAudioTracks() || [];
      if (rawAudioTracks.length > 0) {
        combinedTracks.push(...rawAudioTracks);
      } else if (typeof AudioContext !== 'undefined') {
        audioCtx = new AudioContext();
        audioDest = audioCtx.createMediaStreamDestination();
        const sourceNode = audioCtx.createMediaElementSource(videoEl);
        sourceNode.connect(audioDest);
        sourceNode.connect(audioCtx.destination);
        audioDest.stream.getAudioTracks().forEach((t) => combinedTracks.push(t));
      }
    } catch {
      // Proceed silently with video-only if browser prevents capturing audio tracks
    }
  }

  const finalStream = new MediaStream(combinedTracks);
  const videoBitsPerSecond = getBitrateBps(width, height, options.quality);

  const chunks: Blob[] = [];
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(finalStream, {
      mimeType: chosenMime,
      videoBitsPerSecond,
    });
  } catch {
    recorder = new MediaRecorder(finalStream, { mimeType: chosenMime });
  }

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  let rafId = 0;

  try {
    videoEl.pause();
    videoEl.loop = false;
    videoEl.playbackRate = 1;
    videoEl.muted = !options.includeAudio;
    videoEl.currentTime = 0;

    await new Promise<void>((resolve) => {
      const onSeeked = () => {
        videoEl.removeEventListener('seeked', onSeeked);
        resolve();
      };
      videoEl.addEventListener('seeked', onSeeked);
      setTimeout(() => {
        videoEl.removeEventListener('seeked', onSeeked);
        resolve();
      }, 600);
    });

    // Draw initial frame before starting recorder
    renderFrame(exportCanvas);

    const stopPromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        if (signal.aborted) {
          reject(new Error('Export cancelled.'));
          return;
        }
        resolve(new Blob(chunks, { type: chosenMime || (extension === 'mp4' ? 'video/mp4' : 'video/webm') }));
      };
      recorder.onerror = () => reject(new Error('Video encoder encountered an error during export.'));
    });

    const onAbort = () => {
      try {
        videoEl.pause();
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // ignore
      }
    };
    signal.addEventListener('abort', onAbort, { once: true });

    recorder.start(250);
    await videoEl.play();

    const loopRender = () => {
      if (signal.aborted) return;
      renderFrame(exportCanvas);
      const current = Math.min(duration, videoEl.currentTime || 0);
      const elapsed = (performance.now() - startedAt) / 1000;
      onProgress({
        percent: Math.min(99, Math.round((current / duration) * 100)),
        currentTimeSec: current,
        durationSec: duration,
        elapsedSec: elapsed,
      });

      if (videoEl.ended || current >= duration - 0.04) {
        renderFrame(exportCanvas);
        onProgress({
          percent: 100,
          currentTimeSec: duration,
          durationSec: duration,
          elapsedSec: elapsed,
        });
        setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop();
        }, 120);
        return;
      }

      rafId = requestAnimationFrame(loopRender);
    };

    rafId = requestAnimationFrame(loopRender);
    const blob = await stopPromise;
    signal.removeEventListener('abort', onAbort);

    if (blob.size < 256) {
      throw new Error('Export produced an empty video file. Try switching resolution or format.');
    }

    return { blob, mimeType: chosenMime, extension };
  } finally {
    if (rafId) cancelAnimationFrame(rafId);
    try {
      videoEl.pause();
      videoEl.loop = prevLoop;
      videoEl.playbackRate = prevRate;
      videoEl.muted = prevMuted;
      videoEl.volume = prevVolume;
      videoEl.currentTime = Math.min(duration, Math.max(0, prevTime));
    } catch {
      // ignore restore errors
    }
    canvasStream.getTracks().forEach((t) => t.stop());
    if (audioCtx) {
      audioCtx.close().catch(() => {});
    }
  }
}
