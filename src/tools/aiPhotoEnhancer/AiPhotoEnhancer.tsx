import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Lock,
  Settings2,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_REMOTE_MODEL_BASE,
  DEFAULT_SETTINGS,
  MODEL_REGISTRY,
  type EnhancementSettings,
  type ExecutionBackend,
  type ModelId,
  type ProcessingProgressState,
  type ProcessingResult,
  type UploadedPhotoMeta,
} from './types';
import ImageUploader from './components/ImageUploader';
import ComparisonSlider from './components/ComparisonSlider';
import EnhancementControls from './components/EnhancementControls';
import ProcessingProgress from './components/ProcessingProgress';
import DownloadPanel from './components/DownloadPanel';
import { loadImageOrientedCanvas } from './utils/canvasUtils';
import { formatBytes, validateImageDimensions, validateImageFile } from './utils/imageValidation';
import { checkBrowserCapabilities, MemoryManager, releaseCanvas } from './utils/memoryManager';
import {
  clearModelCache,
  getCachedModelIds,
  getConfiguredModelBaseUrl,
  isWebGpuUsable,
  setCustomModelBaseUrl,
} from './services/modelLoader';
import { runPhotoEnhancementPipeline, terminateEnhancementWorker } from './services/imageProcessor';

export default function AiPhotoEnhancer() {
  const memoryRef = useRef<MemoryManager>(new MemoryManager());
  const abortRef = useRef<AbortController | null>(null);
  const resultCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [photo, setPhoto] = useState<UploadedPhotoMeta | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [settings, setSettings] = useState<EnhancementSettings>(DEFAULT_SETTINGS);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState<ProcessingProgressState | null>(null);
  const [processError, setProcessError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessingResult | null>(null);

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [webGpuAvailable, setWebGpuAvailable] = useState<boolean | null>(null);
  const [cachedModels, setCachedModels] = useState<ModelId[]>([]);
  const [customModelUrl, setCustomModelUrl] = useState(() => getConfiguredModelBaseUrl());
  const [cacheNotice, setCacheNotice] = useState<string | null>(null);
  const caps = checkBrowserCapabilities();

  useEffect(() => {
    let active = true;
    void isWebGpuUsable().then((ok) => {
      if (active) setWebGpuAvailable(ok);
    });
    void getCachedModelIds().then((ids) => {
      if (active) setCachedModels(ids);
    });
    const mem = memoryRef.current;
    return () => {
      active = false;
      abortRef.current?.abort();
      terminateEnhancementWorker();
      releaseCanvas(resultCanvasRef.current);
      resultCanvasRef.current = null;
      mem.revokeAll();
    };
  }, []);

  const refreshCachedModels = useCallback(() => {
    void getCachedModelIds().then(setCachedModels);
  }, []);

  const clearCurrentResult = useCallback(() => {
    if (result?.enhancedPreviewUrl) {
      memoryRef.current.revokeObjectUrl(result.enhancedPreviewUrl);
    }
    releaseCanvas(resultCanvasRef.current);
    resultCanvasRef.current = null;
    setResult(null);
    setProcessError(null);
    setProgress(null);
  }, [result]);

  const handleSelectFile = useCallback(
    async (file: File) => {
      setUploadError(null);
      setProcessError(null);

      const fileCheck = await validateImageFile(file);
      if (!fileCheck.valid) {
        setUploadError(fileCheck.error || 'Unsupported or corrupted image.');
        return;
      }

      try {
        const loaded = await loadImageOrientedCanvas(file);
        const dimCheck = validateImageDimensions(loaded.width, loaded.height);
        releaseCanvas(loaded.canvas);

        if (!dimCheck.valid) {
          setUploadError(dimCheck.error || 'Invalid image dimensions.');
          return;
        }

        // Release previous image & result buffers cleanly
        clearCurrentResult();
        if (photo?.objectUrl) {
          memoryRef.current.revokeObjectUrl(photo.objectUrl);
        }

        const objectUrl = memoryRef.current.createObjectUrl(file);
        const warning = [fileCheck.warning, dimCheck.warning].filter(Boolean).join(' ') || undefined;

        setPhoto({
          file,
          objectUrl,
          name: file.name || 'photo.jpg',
          mimeType: fileCheck.detectedMime || file.type || 'image/jpeg',
          fileSizeBytes: file.size,
          width: loaded.width,
          height: loaded.height,
          orientationCorrected: loaded.orientationCorrected,
          warning,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not decode image file.';
        setUploadError(`Failed to open image: ${msg}`);
      }
    },
    [clearCurrentResult, photo]
  );

  const handleRemovePhoto = useCallback(() => {
    abortRef.current?.abort();
    clearCurrentResult();
    if (photo?.objectUrl) {
      memoryRef.current.revokeObjectUrl(photo.objectUrl);
    }
    setPhoto(null);
    setUploadError(null);
  }, [clearCurrentResult, photo]);

  const handleSettingsChange = useCallback((patch: Partial<EnhancementSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleCancel = useCallback(() => {
    abortRef.current?.abort();
    terminateEnhancementWorker();
    setIsProcessing(false);
    setProgress(null);
  }, []);

  const handleEnhance = useCallback(async () => {
    if (!photo || isProcessing) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    clearCurrentResult();
    setIsProcessing(true);
    setProcessError(null);

    try {
      const output = await runPhotoEnhancementPipeline(
        photo,
        settings,
        controller.signal,
        (state) => {
          if (!controller.signal.aborted) {
            setProgress(state);
          }
        },
        (blob) => memoryRef.current.createObjectUrl(blob)
      );

      if (controller.signal.aborted) {
        memoryRef.current.revokeObjectUrl(output.enhancedPreviewUrl);
        releaseCanvas(output.enhancedCanvas);
        return;
      }

      resultCanvasRef.current = output.enhancedCanvas;
      setResult(output);
      refreshCachedModels();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setProgress(null);
        return;
      }
      const message =
        err instanceof Error
          ? err.message
          : 'An unexpected error occurred during local ONNX processing.';
      setProcessError(message);
      setProgress(null);
    } finally {
      setIsProcessing(false);
      abortRef.current = null;
    }
  }, [clearCurrentResult, isProcessing, photo, refreshCachedModels, settings]);

  const handleSaveModelUrl = () => {
    setCustomModelBaseUrl(customModelUrl);
    setCacheNotice(
      customModelUrl.trim() && customModelUrl.trim() !== DEFAULT_REMOTE_MODEL_BASE
        ? 'Custom static model URL saved.'
        : 'Using default open-source ONNX model repository.'
    );
    window.setTimeout(() => setCacheNotice(null), 3000);
  };

  const handleClearCache = async () => {
    await clearModelCache();
    setCachedModels([]);
    setCacheNotice('Cached AI model weights cleared from this browser.');
    window.setTimeout(() => setCacheNotice(null), 3000);
  };

  return (
    <div className="bg-white text-slate-900 w-full">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
        {/* Clean Editorial Header */}
        <header className="space-y-3 max-w-3xl">
          <h1
            className="text-3xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-tight text-slate-900 leading-[1.12]"
            style={{ textWrap: 'balance' }}
          >
            AI Photo Enhancer
          </h1>
          <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
            Enhance blurry photos, restore faces and upscale images to professional high resolution.
          </p>
          <p className="text-xs sm:text-sm text-slate-500 flex items-center gap-2 pt-1">
            <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>
              Your photos are processed directly on your device. We do not upload or store your personal photographs on our servers.
            </span>
          </p>
        </header>

        {/* Main Studio Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Left / Center Stage */}
          <div className="lg:col-span-8 space-y-5 min-w-0">
            <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4 sm:p-6 space-y-4">
              <ImageUploader
                photo={photo}
                error={uploadError}
                isBusy={isProcessing}
                onSelectFile={(f) => void handleSelectFile(f)}
                onRemove={handleRemovePhoto}
              />

              {photo?.warning && (
                <div className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                  <span>{photo.warning}</span>
                </div>
              )}

              {photo && !isProcessing && (
                <ComparisonSlider
                  originalUrl={photo.objectUrl}
                  enhancedUrl={result?.enhancedPreviewUrl}
                  sourceWidth={photo.width}
                  sourceHeight={photo.height}
                  outputWidth={result?.outputWidth ?? settings.outputWidth}
                  outputHeight={result?.outputHeight ?? settings.outputHeight}
                  facesDetected={result?.facesDetected}
                  facesRestored={result?.facesRestored}
                />
              )}

              {(isProcessing || processError) && (
                <ProcessingProgress
                  progress={progress}
                  error={processError}
                  onCancel={handleCancel}
                  onRetry={() => void handleEnhance()}
                />
              )}
            </div>

            {/* Warnings from pipeline (e.g. 0 faces detected, memory pre-scale) */}
            {result && result.warnings.length > 0 && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 space-y-1">
                {result.warnings.map((w, i) => (
                  <p key={i} className="text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                    <span>{w}</span>
                  </p>
                ))}
              </div>
            )}

            {/* Download Panel */}
            {photo && result && !isProcessing && (
              <DownloadPanel
                photo={photo}
                result={result}
                jpgQuality={settings.jpgQuality}
                onJpgQualityChange={(q) => handleSettingsChange({ jpgQuality: q })}
                onResetAll={handleRemovePhoto}
              />
            )}

            {/* Compact Runtime & Open-Source Model Settings */}
            <section className="rounded-2xl border border-slate-200 bg-slate-50/60">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="w-full flex items-center justify-between gap-3 px-5 py-3.5 text-left text-sm font-semibold text-slate-800 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8501a] rounded-2xl"
              >
                <span className="flex items-center gap-2">
                  <Settings2 className="w-4 h-4 text-slate-500" />
                  Runtime, model cache &amp; licensing
                </span>
                {showAdvanced ? (
                  <ChevronUp className="w-4 h-4 text-slate-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500" />
                )}
              </button>

              {showAdvanced && (
                <div className="px-5 pb-5 pt-2 border-t border-slate-200 space-y-4 text-xs text-slate-600">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="backend-select" className="font-semibold text-slate-800 block">
                        Inference backend
                      </label>
                      <select
                        id="backend-select"
                        value={settings.preferredBackend}
                        disabled={isProcessing}
                        onChange={(e) =>
                          handleSettingsChange({ preferredBackend: e.target.value as ExecutionBackend })
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                      >
                        <option value="auto">
                          Auto ({webGpuAvailable ? 'WebGPU preferred, WASM fallback' : 'WebAssembly'})
                        </option>
                        <option value="webgpu" disabled={webGpuAvailable === false}>
                          WebGPU acceleration{webGpuAvailable === false ? ' (Unavailable on this browser)' : ''}
                        </option>
                        <option value="wasm">WebAssembly (Maximum compatibility)</option>
                      </select>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        WebGPU: {webGpuAvailable === null ? 'Checking…' : webGpuAvailable ? 'Available' : 'Unavailable'}
                        <span aria-hidden="true" className="mx-1.5">·</span>
                        WASM: {caps.hasWebAssembly ? 'Ready' : 'Unsupported'}
                        {caps.estimatedMemoryGb ? (
                          <>
                            <span aria-hidden="true" className="mx-1.5">·</span>
                            RAM hint: ~{caps.estimatedMemoryGb} GB
                          </>
                        ) : null}
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="model-base-url" className="font-semibold text-slate-800 block">
                        Static model assets URL (optional self-hosting)
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="model-base-url"
                          type="url"
                          value={customModelUrl}
                          onChange={(e) => setCustomModelUrl(e.target.value)}
                          placeholder={DEFAULT_REMOTE_MODEL_BASE}
                          className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 font-mono"
                        />
                        <button
                          type="button"
                          onClick={handleSaveModelUrl}
                          className="px-3 py-2 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 whitespace-nowrap"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Cached models list */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                    <div className="space-y-0.5">
                      <p className="font-semibold text-slate-800">
                        Browser model cache ({cachedModels.length} stored)
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {cachedModels.length > 0
                          ? cachedModels
                              .map((id) => `${MODEL_REGISTRY[id].label} (${formatBytes(MODEL_REGISTRY[id].bytes)})`)
                              .join(' · ')
                          : 'Models download lazily on first use and cache locally in your browser.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isProcessing || cachedModels.length === 0}
                      onClick={() => void handleClearCache()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50 font-semibold"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear cache
                    </button>
                  </div>

                  {cacheNotice && (
                    <p className="text-[11px] font-medium text-emerald-700">{cacheNotice}</p>
                  )}

                  {/* Honest Model Size & Licensing Notes */}
                  <p className="text-[11px] text-slate-500 leading-relaxed pt-2 border-t border-slate-200">
                    Runs locally with ONNX Runtime Web — zero external AI APIs, zero API keys, zero image uploads.
                    First-time model weights: YuNet Face Detector (228 KB, MIT, bundled locally), Real-ESRGAN General x4v3
                    (4.9 MB, BSD-3-Clause), Real-ESRGAN x4plus (33.7 MB, BSD-3-Clause), and GFPGAN v1.4 (170 MB, Apache-2.0
                    with upstream notices for StyleGAN2/DFDNet components).
                  </p>
                </div>
              )}
            </section>
          </div>

          {/* Right Sidebar Controls */}
          <aside className="lg:col-span-4 rounded-2xl bg-white border border-slate-200 shadow-sm p-5 sm:p-6 lg:sticky lg:top-20">
            <EnhancementControls
              settings={settings}
              onChange={handleSettingsChange}
              onEnhance={() => void handleEnhance()}
              disabled={isProcessing}
              hasPhoto={Boolean(photo)}
            />
          </aside>
        </div>

        {/* Concise Technical Overview (Clean Unboxed Grid) */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-8 border-t border-slate-200">
          <div className="space-y-1.5">
            <h2 className="text-sm font-semibold text-slate-900">Real-ESRGAN 4× Super-Resolution</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Tiled ONNX inference recovers fine textures, cleans JPEG artifacts, and sharpens blurry photographs without crashing mobile or desktop memory.
            </p>
          </div>
          <div className="space-y-1.5">
            <h2 className="text-sm font-semibold text-slate-900">Natural GFPGAN Face Restoration</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              YuNet detects 5 facial landmarks so each face is aligned cleanly to 512 × 512, restored with color matching and micro-texture preservation, then softly blended back.
            </p>
          </div>
          <div className="space-y-1.5">
            <h2 className="text-sm font-semibold text-slate-900">Exact 2440 × 2578 px Export</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Every JPG or lossless PNG export is verified to exact target dimensions using face-aware Smart Crop, centered Fill, or proportional Fit padding.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
