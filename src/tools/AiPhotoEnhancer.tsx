import { useCallback, useEffect, useRef, useState } from 'react';
import { useToolWindowMode } from '../contexts/FocusModeContext';
import {
  DEFAULT_ENHANCEMENT_SETTINGS,
  type EnhancementResult,
  type EnhancementSettings,
  type ProcessingProgressState,
  type SourceImageInfo,
} from './ai-enhancer/types';
import { decodeImageFile, formatBytes } from './ai-enhancer/utils/imageValidation';
import { ObjectUrlTracker, releaseCanvas } from './ai-enhancer/utils/memoryManager';
import {
  createInitialProgressState,
  runPhotoEnhancementPipeline,
} from './ai-enhancer/services/imageProcessor';
import { clearEnhancerModelCache, preloadEnhancerModels } from './ai-enhancer/services/modelLoader';
import {
  exportEnhancedImage,
  triggerDownload,
  type ExportResult,
} from './ai-enhancer/services/imageExporter';
import ImageUploader from './ai-enhancer/components/ImageUploader';
import ComparisonSlider from './ai-enhancer/components/ComparisonSlider';
import EnhancementControls from './ai-enhancer/components/EnhancementControls';
import ProcessingProgress from './ai-enhancer/components/ProcessingProgress';
import DownloadPanel from './ai-enhancer/components/DownloadPanel';

export default function AiPhotoEnhancer() {
  const [sourceInfo, setSourceInfo] = useState<SourceImageInfo | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadWarning, setUploadWarning] = useState<string | null>(null);
  const [settings, setSettings] = useState<EnhancementSettings>(DEFAULT_ENHANCEMENT_SETTINGS);
  const [progressState, setProgressState] = useState<ProcessingProgressState>(
    createInitialProgressState
  );
  const [result, setResult] = useState<EnhancementResult | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [lastExport, setLastExport] = useState<ExportResult | null>(null);
  const [cacheClearedMsg, setCacheClearedMsg] = useState<string | null>(null);

  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const resultRef = useRef<EnhancementResult | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const urlTrackerRef = useRef(new ObjectUrlTracker());
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const previewPaneRef = useRef<HTMLDivElement>(null);
  const downloadPaneRef = useRef<HTMLDivElement>(null);
  const preloadedFaceModelRef = useRef<string | null>(null);

  resultRef.current = result;

  // Open full fresh window ONLY after the user selects an image (keeps file upload in right pane)
  useToolWindowMode(Boolean(sourceInfo));

  const scrollToPreview = useCallback(() => {
    requestAnimationFrame(() => {
      previewPaneRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, []);

  const scrollToDownload = useCallback(() => {
    requestAnimationFrame(() => {
      downloadPaneRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, []);

  // Warm bundled local AI models once per photo/model choice while idle (never re-trigger right after a result finishes)
  useEffect(() => {
    if (!sourceInfo || progressState.isProcessing || result) return;
    if (preloadedFaceModelRef.current === settings.faceModel) return;
    const timer = window.setTimeout(() => {
      preloadedFaceModelRef.current = settings.faceModel;
      void preloadEnhancerModels(settings.faceModel);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [sourceInfo, settings.faceModel, progressState.isProcessing, result]);

  // Cleanup all canvases and object URLs on unmount
  useEffect(() => {
    const tracker = urlTrackerRef.current;
    return () => {
      abortRef.current?.abort();
      releaseCanvas(sourceCanvasRef.current);
      sourceCanvasRef.current = null;
      releaseCanvas(resultRef.current?.enhancedCanvas);
      tracker.revokeAll();
    };
  }, []);

  const clearResult = useCallback(() => {
    setResult((prev) => {
      if (prev) {
        releaseCanvas(prev.enhancedCanvas);
        urlTrackerRef.current.revoke(prev.enhancedPreviewUrl);
        urlTrackerRef.current.revoke(prev.originalAlignedUrl);
      }
      return null;
    });
    setLastExport((prev) => {
      if (prev) urlTrackerRef.current.revoke(prev.url);
      return null;
    });
  }, []);

  const handleFileSelect = useCallback(
    async (file: File) => {
      abortRef.current?.abort();
      setUploadError(null);
      setUploadWarning(null);
      setCacheClearedMsg(null);

      try {
        const decoded = await decodeImageFile(file);
        clearResult();
        releaseCanvas(sourceCanvasRef.current);
        if (sourceInfo?.objectUrl) {
          urlTrackerRef.current.revoke(sourceInfo.objectUrl);
        }
        urlTrackerRef.current.track(decoded.info.objectUrl);
        sourceCanvasRef.current = decoded.canvas;
        setSourceInfo(decoded.info);
        if (decoded.warning) setUploadWarning(decoded.warning);
        setProgressState(createInitialProgressState());
        scrollToPreview();
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : 'Unable to load image.');
      }
    },
    [clearResult, scrollToPreview, sourceInfo?.objectUrl]
  );

  // Global clipboard paste support (Ctrl+V / Cmd+V)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            void handleFileSelect(blob);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleFileSelect]);

  const handleRemove = useCallback(() => {
    abortRef.current?.abort();
    clearResult();
    releaseCanvas(sourceCanvasRef.current);
    sourceCanvasRef.current = null;
    if (sourceInfo?.objectUrl) {
      urlTrackerRef.current.revoke(sourceInfo.objectUrl);
    }
    setSourceInfo(null);
    preloadedFaceModelRef.current = null;
    setUploadError(null);
    setUploadWarning(null);
    setProgressState(createInitialProgressState());
  }, [clearResult, sourceInfo?.objectUrl]);

  const handleEnhance = useCallback(async () => {
    const srcCanvas = sourceCanvasRef.current;
    if (!srcCanvas || !sourceInfo) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    clearResult();
    setCacheClearedMsg(null);
    setProgressState({
      ...createInitialProgressState(),
      isProcessing: true,
      stage: 'analysing',
      stageLabel: 'Starting local AI pipeline...',
      progress: 2,
    });
    scrollToPreview();

    try {
      const enhanced = await runPhotoEnhancementPipeline(srcCanvas, settings, {
        signal: controller.signal,
        onProgress: (nextState) => {
          setProgressState(nextState);
        },
      });
      urlTrackerRef.current.track(enhanced.enhancedPreviewUrl);
      urlTrackerRef.current.track(enhanced.originalAlignedUrl);
      setResult(enhanced);
      setProgressState((prev) => ({
        ...prev,
        isProcessing: false,
        progress: 100,
        stageLabel: 'Enhancement complete',
        elapsedMs: enhanced.elapsedMs,
        warnings: enhanced.warnings,
      }));
      scrollToPreview();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setProgressState({
          ...createInitialProgressState(),
          warnings: ['Processing was cancelled by user.'],
        });
        return;
      }
      const message =
        err instanceof Error
          ? err.message
          : 'An unexpected error occurred during local AI enhancement.';
      setProgressState((prev) => ({
        ...prev,
        isProcessing: false,
        error: message,
      }));
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  }, [clearResult, scrollToPreview, settings, sourceInfo]);

  const handleCancel = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleSettingsChange = useCallback((patch: Partial<EnhancementSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleExport = useCallback(
    async (format: 'jpg' | 'png') => {
      if (!result || !sourceInfo) return;
      setIsExporting(true);
      try {
        const exp = await exportEnhancedImage(
          result.enhancedCanvas,
          format,
          sourceInfo.name,
          result.width,
          result.height
        );
        setLastExport((prev) => {
          if (prev) urlTrackerRef.current.revoke(prev.url);
          return exp;
        });
        urlTrackerRef.current.track(exp.url);
        triggerDownload(exp.url, exp.fileName);
      } catch (err) {
        setProgressState((prev) => ({
          ...prev,
          error: err instanceof Error ? err.message : 'Export failed.',
        }));
      } finally {
        setIsExporting(false);
      }
    },
    [result, sourceInfo]
  );

  const handleDownloadOriginal = useCallback(() => {
    if (!sourceInfo) return;
    triggerDownload(sourceInfo.objectUrl, sourceInfo.name);
  }, [sourceInfo]);

  const handleDownloadAgain = useCallback(() => {
    if (!lastExport) return;
    triggerDownload(lastExport.url, lastExport.fileName);
  }, [lastExport]);

  const handleClearModelCache = useCallback(async () => {
    await clearEnhancerModelCache();
    setCacheClearedMsg('Cached AI model files cleared.');
    setTimeout(() => setCacheClearedMsg(null), 3500);
  }, []);

  return (
    <div className="w-full flex flex-col flex-1 lg:flex-none min-h-0 lg:h-[100dvh] lg:max-h-[100dvh] lg:overflow-hidden">
      {/* Hidden input for Replace button */}
      <input
        ref={replaceInputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        className="hidden"
        onClick={(e) => {
          (e.target as HTMLInputElement).value = '';
        }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileSelect(f);
        }}
      />

      {!sourceInfo ? (
        <ImageUploader
          onSelectFile={(file) => void handleFileSelect(file)}
          error={uploadError}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-2 p-1.5 sm:p-2 items-start lg:items-stretch flex-1 min-h-0 lg:h-full lg:overflow-hidden">
          {/* LEFT: Pinned Live Before/After Comparison Preview + Top Zoom Bar */}
          <div
            ref={previewPaneRef}
            className="order-1 lg:order-1 scroll-mt-11 preview-sticky-pane bg-surface border border-border rounded-xl p-2 flex flex-col gap-1.5 lg:min-h-0 lg:h-full lg:overflow-hidden shadow-xs"
          >
            {uploadWarning && (
              <div className="rounded-lg border border-amber-300/70 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200 shrink-0">
                {uploadWarning}
              </div>
            )}

            <ComparisonSlider
              originalUrl={result ? result.originalAlignedUrl : sourceInfo.objectUrl}
              enhancedUrl={result ? result.enhancedPreviewUrl : null}
              aspectWidth={result ? result.width : sourceInfo.width}
              aspectHeight={result ? result.height : sourceInfo.height}
              isProcessing={progressState.isProcessing}
              progress={progressState.progress}
              progressLabel={progressState.stageLabel}
              sourceLabel={`Original: ${sourceInfo.width} × ${sourceInfo.height} px · ${formatBytes(sourceInfo.fileSizeBytes)}`}
              outputLabel={
                result
                  ? `Export: ${result.width} × ${result.height} px (${settings.fitMode})`
                  : `Target: ${settings.outputWidth} × ${settings.outputHeight} px (${settings.fitMode})`
              }
              onReplace={() => replaceInputRef.current?.click()}
              onRemove={handleRemove}
              onJumpToDownload={result ? scrollToDownload : undefined}
            />
          </div>

          {/* RIGHT: Natural page scroll on mobile; independently scrollable pinned sidebar on desktop */}
          <aside className="order-2 lg:order-2 overflow-y-auto custom-scrollbar lg:h-full lg:max-h-full lg:min-h-0 bg-surface border border-border rounded-xl p-2.5 pb-8 space-y-2.5 shadow-xs">
            <ProcessingProgress
              state={progressState}
              onCancel={handleCancel}
              onRetry={() => void handleEnhance()}
            />

            {result && !progressState.isProcessing && (
              <div ref={downloadPaneRef} className="scroll-mt-3">
                <DownloadPanel
                  result={result}
                  sourceInfo={sourceInfo}
                  isExporting={isExporting}
                  lastExportLabel={lastExport?.fileName ?? null}
                  lastExportSizeBytes={lastExport?.sizeBytes ?? null}
                  onDownloadJpg={() => void handleExport('jpg')}
                  onDownloadPng={() => void handleExport('png')}
                  onDownloadOriginal={handleDownloadOriginal}
                  onDownloadAgain={handleDownloadAgain}
                />
              </div>
            )}

            <EnhancementControls
              settings={settings}
              onChange={handleSettingsChange}
              onEnhance={() => void handleEnhance()}
              onClearModelCache={() => void handleClearModelCache()}
              isProcessing={progressState.isProcessing}
              cacheClearedMsg={cacheClearedMsg}
              hasEnhancedResult={Boolean(result)}
            />
          </aside>
        </div>
      )}
    </div>
  );
}
