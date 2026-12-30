import { useEffect, useState } from 'react';
import { Download, X, Lock, Unlock, AlertCircle, CheckCircle2, Square } from 'lucide-react';
import type { PhotoExportOptions, StudioMode, VideoExportOptions } from './types';
import { detectVideoExportCapabilities, type VideoExportProgress } from './videoExporter';
import { SliderRow, formatTimeSec } from './StudioControls';

interface ExportDialogProps {
  open: boolean;
  mode: StudioMode;
  naturalWidth: number;
  naturalHeight: number;
  hasPhoto: boolean;
  hasVideo: boolean;
  isExporting: boolean;
  videoProgress: VideoExportProgress | null;
  exportError: string | null;
  exportDoneMessage: string | null;
  onClose: () => void;
  onExportPhoto: (opts: PhotoExportOptions) => void;
  onExportVideo: (opts: VideoExportOptions) => void;
  onCancelVideoExport: () => void;
}

export default function ExportDialog({
  open,
  mode,
  naturalWidth,
  naturalHeight,
  hasPhoto,
  hasVideo,
  isExporting,
  videoProgress,
  exportError,
  exportDoneMessage,
  onClose,
  onExportPhoto,
  onExportVideo,
  onCancelVideoExport,
}: ExportDialogProps) {
  const [photoOpts, setPhotoOpts] = useState<PhotoExportOptions>({
    format: 'transparent-png',
    quality: 92,
    resolutionMode: 'original',
    customWidth: naturalWidth || 1200,
    customHeight: naturalHeight || 1600,
    lockAspect: true,
  });

  const [caps] = useState(() =>
    typeof window !== 'undefined'
      ? detectVideoExportCapabilities()
      : {
          supportsMediaRecorder: false,
          supportsWebCodecs: false,
          supportsMp4: false,
          supportsWebm: false,
          mp4Mime: null,
          webmMime: null,
          supports4k: false,
        }
  );

  const [videoOpts, setVideoOpts] = useState<VideoExportOptions>({
    format: caps.supportsMp4 ? 'mp4' : 'webm',
    resolution: 'original',
    fps: 30,
    quality: 'high',
    includeAudio: true,
  });

  useEffect(() => {
    if (open && naturalWidth > 0 && naturalHeight > 0) {
      setPhotoOpts((prev) => ({
        ...prev,
        customWidth: naturalWidth,
        customHeight: naturalHeight,
      }));
    }
  }, [open, naturalWidth, naturalHeight]);

  if (!open) return null;

  const aspect = naturalWidth > 0 && naturalHeight > 0 ? naturalWidth / naturalHeight : 1;

  const updateCustomWidth = (w: number) => {
    const cleanW = Math.max(64, Math.min(8000, Math.round(w) || 64));
    setPhotoOpts((prev) => ({
      ...prev,
      customWidth: cleanW,
      customHeight: prev.lockAspect ? Math.max(64, Math.round(cleanW / aspect)) : prev.customHeight,
    }));
  };

  const updateCustomHeight = (h: number) => {
    const cleanH = Math.max(64, Math.min(8000, Math.round(h) || 64));
    setPhotoOpts((prev) => ({
      ...prev,
      customHeight: cleanH,
      customWidth: prev.lockAspect ? Math.max(64, Math.round(cleanH * aspect)) : prev.customWidth,
    }));
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'photo' ? 'Export photo' : 'Export video'}
    >
      <div className="w-full max-w-md rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-stone-200 dark:border-stone-800">
          <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
            {mode === 'photo' ? 'Download Photo' : 'Export Video'}
          </h2>
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            className="p-1.5 rounded-lg text-stone-500 hover:text-stone-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-40 transition-colors"
            aria-label="Close export dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {mode === 'photo' ? (
            <>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                  File Format
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'transparent-png', label: 'Transparent PNG' },
                      { id: 'png', label: 'PNG' },
                      { id: 'jpg', label: 'JPG' },
                      { id: 'webp', label: 'WebP' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setPhotoOpts((p) => ({ ...p, format: f.id }))}
                      className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                        photoOpts.format === f.id
                          ? 'border-[#e8501a] bg-[#e8501a]/10 text-[#c94015] dark:text-[#ff7a45]'
                          : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {(photoOpts.format === 'jpg' || photoOpts.format === 'webp') && (
                <SliderRow
                  label="Quality"
                  value={photoOpts.quality}
                  min={20}
                  max={100}
                  unit="%"
                  onChange={(quality) => setPhotoOpts((p) => ({ ...p, quality }))}
                />
              )}

              <div className="space-y-2">
                <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                  Resolution
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPhotoOpts((p) => ({ ...p, resolutionMode: 'original' }))}
                    className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                      photoOpts.resolutionMode === 'original'
                        ? 'border-[#e8501a] bg-[#e8501a]/10 text-[#c94015] dark:text-[#ff7a45]'
                        : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300'
                    }`}
                  >
                    Original ({naturalWidth}×{naturalHeight})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPhotoOpts((p) => ({ ...p, resolutionMode: 'custom' }))}
                    className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                      photoOpts.resolutionMode === 'custom'
                        ? 'border-[#e8501a] bg-[#e8501a]/10 text-[#c94015] dark:text-[#ff7a45]'
                        : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300'
                    }`}
                  >
                    Custom Size
                  </button>
                </div>

                {photoOpts.resolutionMode === 'custom' && (
                  <div className="flex items-center gap-2 pt-1">
                    <div className="flex-1">
                      <label className="block text-[11px] text-stone-500 mb-1">Width (px)</label>
                      <input
                        type="number"
                        min={64}
                        max={8000}
                        value={photoOpts.customWidth}
                        onChange={(e) => updateCustomWidth(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 text-stone-900 dark:text-stone-100"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setPhotoOpts((p) => ({ ...p, lockAspect: !p.lockAspect }))}
                      className="mt-5 p-2 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
                      title={photoOpts.lockAspect ? 'Aspect ratio locked' : 'Aspect ratio unlocked'}
                    >
                      {photoOpts.lockAspect ? (
                        <Lock className="w-3.5 h-3.5 text-[#e8501a]" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <div className="flex-1">
                      <label className="block text-[11px] text-stone-500 mb-1">Height (px)</label>
                      <input
                        type="number"
                        min={64}
                        max={8000}
                        value={photoOpts.customHeight}
                        onChange={(e) => updateCustomHeight(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 text-stone-900 dark:text-stone-100"
                      />
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                  Format
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={!caps.supportsMp4 || isExporting}
                    onClick={() => setVideoOpts((p) => ({ ...p, format: 'mp4' }))}
                    className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                      videoOpts.format === 'mp4'
                        ? 'border-[#e8501a] bg-[#e8501a]/10 text-[#c94015] dark:text-[#ff7a45]'
                        : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300'
                    } disabled:opacity-40 disabled:cursor-not-allowed`}
                  >
                    MP4 {caps.supportsMp4 ? '' : '(Unavailable)'}
                  </button>
                  <button
                    type="button"
                    disabled={!caps.supportsWebm || isExporting}
                    onClick={() => setVideoOpts((p) => ({ ...p, format: 'webm' }))}
                    className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                      videoOpts.format === 'webm'
                        ? 'border-[#e8501a] bg-[#e8501a]/10 text-[#c94015] dark:text-[#ff7a45]'
                        : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300'
                    } disabled:opacity-40 disabled:cursor-not-allowed`}
                  >
                    WebM {caps.supportsWebm ? '' : '(Unavailable)'}
                  </button>
                </div>
                {!caps.supportsMp4 && caps.supportsWebm && (
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">
                    Native MP4 encoding is not exposed by this browser. WebM export is enabled for
                    full-quality local playback and download.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                  Resolution
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['original', '720p', '1080p', '4k'] as const).map((r) => {
                    const disabled = isExporting || (r === '4k' && !caps.supports4k);
                    return (
                      <button
                        key={r}
                        type="button"
                        disabled={disabled}
                        onClick={() => setVideoOpts((p) => ({ ...p, resolution: r }))}
                        className={`px-2 py-2 rounded-lg text-[11px] font-medium border transition-colors ${
                          videoOpts.resolution === r
                            ? 'border-[#e8501a] bg-[#e8501a]/10 text-[#c94015] dark:text-[#ff7a45]'
                            : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300'
                        } disabled:opacity-40 disabled:cursor-not-allowed`}
                      >
                        {r === 'original' ? 'Orig' : r.toUpperCase()}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                    Frame Rate
                  </label>
                  <select
                    disabled={isExporting}
                    value={videoOpts.fps}
                    onChange={(e) =>
                      setVideoOpts((p) => ({ ...p, fps: Number(e.target.value) as 24 | 30 | 60 }))
                    }
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 text-stone-900 dark:text-stone-100"
                  >
                    <option value={24}>24 FPS</option>
                    <option value={30}>30 FPS</option>
                    <option value={60}>60 FPS</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-stone-700 dark:text-stone-300">
                    Quality
                  </label>
                  <select
                    disabled={isExporting}
                    value={videoOpts.quality}
                    onChange={(e) =>
                      setVideoOpts((p) => ({
                        ...p,
                        quality: e.target.value as 'standard' | 'high' | 'ultra',
                      }))
                    }
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 text-stone-900 dark:text-stone-100"
                  >
                    <option value="standard">Standard</option>
                    <option value="high">High</option>
                    <option value="ultra">Ultra</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={isExporting}
                  checked={videoOpts.includeAudio}
                  onChange={(e) => setVideoOpts((p) => ({ ...p, includeAudio: e.target.checked }))}
                  className="rounded border-stone-300 accent-[#e8501a]"
                />
                Preserve original video audio track
              </label>

              {isExporting && videoProgress && (
                <div className="space-y-1.5 p-3 rounded-lg bg-stone-50 dark:bg-stone-800/80 border border-stone-200 dark:border-stone-700">
                  <div className="flex items-center justify-between text-xs font-medium text-stone-800 dark:text-stone-200">
                    <span>Encoding locally...</span>
                    <span className="font-mono tabular-nums">{videoProgress.percent}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-stone-200 dark:bg-stone-700 overflow-hidden">
                    <div
                      className="h-full bg-[#e8501a] transition-all duration-150"
                      style={{ width: `${videoProgress.percent}%` }}
                    />
                  </div>
                  <p className="font-mono text-[11px] tabular-nums text-stone-500 dark:text-stone-400">
                    {formatTimeSec(videoProgress.currentTimeSec)} /{' '}
                    {formatTimeSec(videoProgress.durationSec)} · Elapsed{' '}
                    {videoProgress.elapsedSec.toFixed(1)}s
                  </p>
                </div>
              )}
            </>
          )}

          {exportError && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{exportError}</span>
            </div>
          )}

          {exportDoneMessage && !exportError && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{exportDoneMessage}</span>
            </div>
          )}

          <p className="text-[11px] text-stone-500 dark:text-stone-400 leading-relaxed">
            Processed locally inside your browser. No files leave your device.
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-900/70">
          {isExporting && mode === 'video' ? (
            <button
              type="button"
              onClick={onCancelVideoExport}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors"
            >
              <Square className="w-3.5 h-3.5" />
              Cancel Export
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-xs font-medium text-stone-700 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800 transition-colors"
              >
                Close
              </button>
              <button
                type="button"
                disabled={isExporting || (mode === 'photo' ? !hasPhoto : !hasVideo)}
                onClick={() =>
                  mode === 'photo' ? onExportPhoto(photoOpts) : onExportVideo(videoOpts)
                }
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg text-xs font-semibold bg-[#e8501a] text-white hover:bg-[#c94015] disabled:opacity-45 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                {isExporting
                  ? 'Rendering...'
                  : mode === 'photo'
                    ? 'Download Photo'
                    : `Export ${videoOpts.format.toUpperCase()}`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
