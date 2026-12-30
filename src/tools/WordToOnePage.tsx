import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Columns,
  Download,
  FileDown,
  FileText,
  Loader2,
  Maximize2,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  DEFAULT_ONE_PAGE_SETTINGS,
  type CompressionMode,
  type MarginPreset,
  type OnePageConversionResult,
  type OnePageSettings,
  type OrientationOption,
  type PageSizeOption,
} from '../utils/wordToOnePage/types';
import {
  analyzeDocxBuffer,
  MAX_DOCX_SIZE_BYTES,
  twipsToMm,
} from '../utils/wordToOnePage/docxOptimizer';
import {
  autoFitDocxToOnePage,
  exportDocxBufferToPdf,
  renderDocxPreviewIntoContainer,
} from '../utils/wordToOnePage/docxRenderer';

type PreviewTab = 'optimized' | 'original' | 'compare';

const MODE_OPTIONS: { id: CompressionMode; label: string; desc: string }[] = [
  {
    id: 'standard',
    label: 'Standard',
    desc: 'Preserves original fonts closely; trims extra spacing and optimizes margins.',
  },
  {
    id: 'smart',
    label: 'Smart Fit',
    desc: 'Balances spacing, margins, tables, images, and gradual font scaling for 1 page.',
  },
  {
    id: 'maximum',
    label: 'Maximum',
    desc: 'Strongest spacing, margin, image, and font compression down to your minimum limit.',
  },
];

const LINE_SPACING_PRESETS: { value: 'auto' | number; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 1.0, label: '1.0×' },
  { value: 1.05, label: '1.05×' },
  { value: 1.1, label: '1.1×' },
  { value: 1.15, label: '1.15×' },
  { value: 1.25, label: '1.25×' },
  { value: 1.35, label: '1.35×' },
  { value: 1.5, label: '1.5×' },
];

const RELATED_LINKS = [
  { to: '/word-to-pdf', label: 'Word to PDF' },
  { to: '/pdf-to-word', label: 'PDF to Word' },
  { to: '/compress-pdf', label: 'Compress PDF' },
  { to: '/docs-editor', label: 'Docs & Word Editor' },
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1800);
}

export default function WordToOnePage() {
  const [file, setFile] = useState<File | null>(null);
  const [settings, setSettings] = useState<OnePageSettings>({ ...DEFAULT_ONE_PAGE_SETTINGS });
  const [isDragging, setIsDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; status: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OnePageConversionResult | null>(null);
  const [previewTab, setPreviewTab] = useState<PreviewTab>('optimized');
  const [zoom, setZoom] = useState(0.75);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<string | null>(null);
  const [warningAcknowledged, setWarningAcknowledged] = useState(false);
  const [originalPageW, setOriginalPageW] = useState(794);
  const [optimizedPageW, setOptimizedPageW] = useState(794);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const originalBufferRef = useRef<ArrayBuffer | null>(null);
  const originalFileRef = useRef<File | null>(null);
  const optimizedHostRef = useRef<HTMLDivElement>(null);
  const originalHostRef = useRef<HTMLDivElement>(null);
  const previewViewportRef = useRef<HTMLDivElement>(null);
  const activeRunIdRef = useRef(0);
  const cancelTokenRef = useRef<{ cancelled: boolean }>({ cancelled: false });
  const objectUrlsRef = useRef<string[]>([]);

  const cleanupUrls = useCallback(() => {
    for (const url of objectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    objectUrlsRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      cancelTokenRef.current.cancelled = true;
      activeRunIdRef.current += 1;
      cleanupUrls();
    };
  }, [cleanupUrls]);

  const computeAutoZoom = useCallback(
    (tab: PreviewTab, optW: number, origW: number) => {
      const vp = previewViewportRef.current;
      if (!vp) return;
      const avail = Math.max(240, vp.clientWidth - 40);
      const targetW = tab === 'compare' ? optW + origW + 24 : tab === 'original' ? origW : optW;
      const fitted = Math.max(0.35, Math.min(1.25, Math.round((avail / targetW) * 20) / 20));
      setZoom(fitted);
    },
    []
  );

  // Run optimization + real rendered verification
  const runOptimization = useCallback(
    async (targetBuffer: ArrayBuffer, fileName: string, nextSettings: OnePageSettings) => {
      cancelTokenRef.current.cancelled = true;
      const token = { cancelled: false };
      cancelTokenRef.current = token;
      const runId = ++activeRunIdRef.current;

      setLoading(true);
      setError(null);
      setWarningAcknowledged(false);
      setProgress({ pct: 5, status: 'Inspecting document structure...' });

      try {
        const analysis = await analyzeDocxBuffer(targetBuffer, fileName);
        if (token.cancelled || activeRunIdRef.current !== runId) return;

        const converted = await autoFitDocxToOnePage(
          targetBuffer,
          analysis,
          nextSettings,
          (pct, status) => {
            if (!token.cancelled && activeRunIdRef.current === runId) {
              setProgress({ pct, status });
            }
          },
          token
        );

        if (token.cancelled || activeRunIdRef.current !== runId) return;
        setResult(converted);
        setProgress(null);
      } catch (err) {
        if (token.cancelled || activeRunIdRef.current !== runId) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Could not process this Word document. Please ensure it is a valid, unencrypted .docx file.'
        );
        setResult(null);
        setProgress(null);
      } finally {
        if (!token.cancelled && activeRunIdRef.current === runId) {
          setLoading(false);
        }
      }
    },
    []
  );

  // Render Shadow DOM previews whenever result or previewTab changes
  useEffect(() => {
    if (!result) return;
    let active = true;

    const renderViews = async () => {
      if ((previewTab === 'optimized' || previewTab === 'compare') && optimizedHostRef.current) {
        try {
          const info = await renderDocxPreviewIntoContainer(
            result.optimizedBuffer,
            optimizedHostRef.current,
            { ignoreLastRenderedPageBreak: true }
          );
          if (active) setOptimizedPageW(info.pageWidthPx);
        } catch {
          // Preview errors are surfaced through main validation if corrupted
        }
      }
      if ((previewTab === 'original' || previewTab === 'compare') && originalHostRef.current) {
        try {
          const info = await renderDocxPreviewIntoContainer(
            result.originalBuffer,
            originalHostRef.current,
            { ignoreLastRenderedPageBreak: false }
          );
          if (active) setOriginalPageW(info.pageWidthPx);
        } catch {
          // Ignore secondary preview error
        }
      }
    };

    void renderViews();
    return () => {
      active = false;
    };
  }, [result, previewTab]);

  // Fit preview cleanly to available container width when first loaded or switching view mode
  useEffect(() => {
    if (!result) return;
    const t = window.setTimeout(() => {
      computeAutoZoom(previewTab, optimizedPageW, originalPageW);
    }, 60);
    return () => window.clearTimeout(t);
  }, [result, previewTab, optimizedPageW, originalPageW, computeAutoZoom]);

  const handleSelectedFile = async (picked: File | null | undefined) => {
    if (!picked) return;
    const lower = picked.name.toLowerCase();
    if (!lower.endsWith('.docx')) {
      if (lower.endsWith('.doc')) {
        setError(
          'Legacy .doc files are not supported directly in the browser. Please open the file in Microsoft Word, LibreOffice, or Google Docs and Save As .docx.'
        );
      } else {
        setError('Please select a valid Microsoft Word (.docx) document.');
      }
      return;
    }
    if (picked.size === 0) {
      setError('The selected file is empty.');
      return;
    }
    if (picked.size > MAX_DOCX_SIZE_BYTES) {
      setError(
        `This file is ${formatFileSize(picked.size)}, which exceeds the 50 MB browser limit. Please compress embedded images first.`
      );
      return;
    }

    cleanupUrls();
    setError(null);
    setResult(null);
    setPreviewTab('optimized');
    setFile(picked);
    originalFileRef.current = picked;

    try {
      const buf = await picked.arrayBuffer();
      // Early validation before storing
      await analyzeDocxBuffer(buf, picked.name);
      originalBufferRef.current = buf;
      await runOptimization(buf, picked.name, settings);
    } catch (err) {
      originalBufferRef.current = null;
      setFile(null);
      originalFileRef.current = null;
      setLoading(false);
      setProgress(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Could not read this .docx file. It may be corrupted or encrypted.'
      );
    }
  };

  // Re-run optimization when settings change after a file is loaded (debounced cleanly)
  const settingsTimerRef = useRef<number | null>(null);
  const updateSettings = (patch: Partial<OnePageSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      if (originalBufferRef.current && originalFileRef.current) {
        if (settingsTimerRef.current) {
          window.clearTimeout(settingsTimerRef.current);
        }
        const buf = originalBufferRef.current;
        const name = originalFileRef.current.name;
        settingsTimerRef.current = window.setTimeout(() => {
          void runOptimization(buf, name, next);
        }, 220);
      }
      return next;
    });
  };

  const handleResetSettings = () => {
    const defaults = { ...DEFAULT_ONE_PAGE_SETTINGS };
    setSettings(defaults);
    if (originalBufferRef.current && originalFileRef.current) {
      void runOptimization(originalBufferRef.current, originalFileRef.current.name, defaults);
    }
  };

  const handleClearFile = () => {
    cancelTokenRef.current.cancelled = true;
    activeRunIdRef.current += 1;
    if (settingsTimerRef.current) {
      window.clearTimeout(settingsTimerRef.current);
    }
    cleanupUrls();
    originalBufferRef.current = null;
    originalFileRef.current = null;
    setFile(null);
    setResult(null);
    setError(null);
    setLoading(false);
    setProgress(null);
    setExportingPdf(false);
    setPdfProgress(null);
    setWarningAcknowledged(false);
    setPreviewTab('optimized');
  };

  const getBaseFileName = () => (file?.name || 'document.docx').replace(/\.docx$/i, '');

  const handleDownloadDocx = () => {
    if (!result) return;
    triggerBlobDownload(result.optimizedBlob, `${getBaseFileName()}-one-page.docx`);
  };

  const handleDownloadOriginal = () => {
    if (!result || !file) return;
    const origBlob = new Blob([result.originalBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    triggerBlobDownload(origBlob, file.name);
  };

  const handleDownloadPdf = async () => {
    if (!result || exportingPdf) return;
    setExportingPdf(true);
    setPdfProgress('Preparing PDF...');
    setError(null);
    try {
      const pdfBlob = await exportDocxBufferToPdf(
        result.optimizedBuffer,
        result.optimizedAnalysis,
        `${getBaseFileName()} - One Page`,
        (_pct, status) => setPdfProgress(status)
      );
      triggerBlobDownload(pdfBlob, `${getBaseFileName()}-one-page.pdf`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to generate PDF from this document.'
      );
    } finally {
      setExportingPdf(false);
      setPdfProgress(null);
    }
  };

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    void handleSelectedFile(dropped);
  };

  const origPages = result?.originalVerification.pageCount ?? null;
  const optPages = result?.optimizedVerification.pageCount ?? null;
  const needsCautionPrompt =
    Boolean(result) &&
    !warningAcknowledged &&
    Boolean(result?.requiresTinyFontWarning || (result && !result.fitsOnePage));

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          e.target.value = '';
          void handleSelectedFile(picked);
        }}
        className="hidden"
      />

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-800 dark:text-red-200"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
            <p className="leading-snug">{error}</p>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs font-semibold text-red-700 dark:text-red-300 hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {!file ? (
        <div className="py-2 sm:py-4 space-y-6">
          {/* Upload Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={onDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            aria-label="Upload a Microsoft Word DOCX document"
            className={`max-w-2xl mx-auto rounded-2xl border-2 border-dashed px-6 py-10 sm:py-14 text-center transition-colors cursor-pointer ${
              isDragging
                ? 'border-accent bg-accent/10'
                : 'border-border bg-bg-secondary/35 hover:border-accent/60 hover:bg-bg-secondary/55'
            }`}
          >
            <div className="w-12 h-12 rounded-xl bg-accent/10 text-accent mx-auto flex items-center justify-center mb-4">
              <Upload className="w-6 h-6" />
            </div>
            <h2 className="text-lg sm:text-xl font-semibold text-text-primary mb-1.5">
              Drop your Word (.docx) document here
            </h2>
            <p className="text-sm text-text-secondary max-w-md mx-auto mb-5">
              Automatically adjust spacing, margins, tables, images, and font size to fit a 2-page
              or multi-page Word document onto one editable page.
            </p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
              className="btn bp"
            >
              <FileText className="w-4 h-4 mr-2" />
              Browse DOCX File
            </button>
            <p className="text-xs text-text-muted mt-4">
              Supports .docx up to 50 MB · Processed locally in your browser · Keeps Word editable
            </p>
          </div>

          {/* Concise Optimization Pipeline Overview */}
          <div className="max-w-3xl mx-auto border-t border-border pt-5 grid grid-cols-1 sm:grid-cols-3 gap-5 text-sm">
            <div>
              <h3 className="font-semibold text-text-primary mb-1">1. Structure Analysis</h3>
              <p className="text-xs text-text-secondary leading-relaxed">
                Reads paragraphs, fonts, line spacing, margins, tables, images, headers, footers,
                and explicit page breaks directly from the .docx XML.
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-text-primary mb-1">2. Smart Auto-Fit</h3>
              <p className="text-xs text-text-secondary leading-relaxed">
                Tightens spacing first, then margins, tables, and oversized images before gradually
                scaling font sizes to preserve readability.
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-text-primary mb-1">3. Verified One-Page Check</h3>
              <p className="text-xs text-text-secondary leading-relaxed">
                Re-renders the modified file and measures real page height so it only reports
                one page when all content actually fits.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Top Document Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-bg-secondary/35 px-3.5 py-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-accent/10 text-accent flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-text-primary truncate max-w-[260px] sm:max-w-[380px]">
                  {file.name}
                </p>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-text-secondary tabular-nums">
                  <span>{formatFileSize(file.size)}</span>
                  {result && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {result.originalAnalysis.words.toLocaleString()} words
                      </span>
                      {origPages !== null && optPages !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-medium text-text-primary">
                            {origPages} {origPages === 1 ? 'page' : 'pages'}
                            <ArrowRight className="w-3 h-3 text-text-muted" />
                            <span
                              className={
                                result.fitsOnePage
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }
                            >
                              {optPages} {optPages === 1 ? 'page' : 'pages'}
                            </span>
                          </span>
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-primary hover:bg-bg-secondary transition-colors whitespace-nowrap"
              >
                Replace File
              </button>
              <button
                type="button"
                onClick={handleClearFile}
                aria-label="Remove file"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-secondary hover:text-red-600 hover:border-red-300 dark:hover:border-red-800 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove
              </button>
            </div>
          </div>

          {/* Honest Verification Status / Warning Banner */}
          {result && !loading && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm ${
                result.fitsOnePage && !result.requiresTinyFontWarning
                  ? 'border-emerald-300 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                  : 'border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-100'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  {result.fitsOnePage && !result.requiresTinyFontWarning ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  )}
                  <div className="space-y-0.5">
                    <p className="font-semibold">
                      {result.fitsOnePage
                        ? result.requiresTinyFontWarning
                          ? `Fits on 1 verified page using compact text (~${result.summary.estimatedBodyFontPt} pt)`
                          : `Verified: complete document fits on 1 page (${result.summary.finalPageSize} ${result.summary.finalOrientation})`
                        : `Rendered output still takes ${result.optimizedVerification.pageCount} pages — cannot fit on 1 page with current settings`}
                    </p>
                    {result.warnings.length > 0 && (
                      <p className="text-xs opacity-90 leading-relaxed">{result.warnings[0]}</p>
                    )}
                  </div>
                </div>

                {needsCautionPrompt && (
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {!result.fitsOnePage && settings.mode !== 'maximum' && (
                      <button
                        type="button"
                        onClick={() => updateSettings({ mode: 'maximum' })}
                        className="px-2.5 py-1 rounded-md bg-amber-700 text-white text-xs font-medium hover:bg-amber-800 transition-colors whitespace-nowrap"
                      >
                        Try Maximum Fit
                      </button>
                    )}
                    {!result.fitsOnePage && settings.orientation !== 'landscape' && (
                      <button
                        type="button"
                        onClick={() => updateSettings({ orientation: 'landscape' })}
                        className="px-2.5 py-1 rounded-md border border-amber-400 dark:border-amber-700 bg-surface text-text-primary text-xs font-medium hover:bg-bg-secondary transition-colors whitespace-nowrap"
                      >
                        Try Landscape
                      </button>
                    )}
                    {!result.fitsOnePage && settings.minFontPt > 7 && (
                      <button
                        type="button"
                        onClick={() => updateSettings({ minFontPt: 7, mode: 'maximum' })}
                        className="px-2.5 py-1 rounded-md border border-amber-400 dark:border-amber-700 bg-surface text-text-primary text-xs font-medium hover:bg-bg-secondary transition-colors whitespace-nowrap"
                      >
                        Allow 7 pt Font
                      </button>
                    )}
                    {result.fitsOnePage && result.requiresTinyFontWarning && (
                      <button
                        type="button"
                        onClick={() => setWarningAcknowledged(true)}
                        className="px-2.5 py-1 rounded-md border border-amber-400 dark:border-amber-700 bg-surface text-text-primary text-xs font-medium hover:bg-bg-secondary transition-colors whitespace-nowrap"
                      >
                        Continue Anyway
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Main 2-Column Workspace */}
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_316px] gap-4 items-start">
            {/* Left/Center Live Document Preview + Download Bar */}
            <div className="min-w-0 flex flex-col rounded-xl border border-border bg-surface overflow-hidden">
              {/* Preview Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-border bg-bg-secondary/35">
                <div
                  className="inline-flex items-center p-0.5 rounded-lg bg-bg-secondary border border-border"
                  role="tablist"
                  aria-label="Document preview mode"
                >
                  {(
                    [
                      { id: 'optimized', label: 'Optimized' },
                      { id: 'original', label: 'Original' },
                      { id: 'compare', label: 'Compare' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={previewTab === tab.id}
                      onClick={() => setPreviewTab(tab.id)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        previewTab === tab.id
                          ? 'bg-surface text-text-primary shadow-xs'
                          : 'text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {tab.id === 'compare' && <Columns className="w-3 h-3" />}
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 tabular-nums text-xs">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.3, Math.round((z - 0.1) * 10) / 10))}
                    aria-label="Zoom out preview"
                    className="p-1.5 rounded-md hover:bg-bg-secondary text-text-secondary hover:text-text-primary transition-colors"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono w-11 text-center text-text-primary">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(2, Math.round((z + 0.1) * 10) / 10))}
                    aria-label="Zoom in preview"
                    className="p-1.5 rounded-md hover:bg-bg-secondary text-text-secondary hover:text-text-primary transition-colors"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => computeAutoZoom(previewTab, optimizedPageW, originalPageW)}
                    aria-label="Fit preview width"
                    title="Fit width"
                    className="p-1.5 rounded-md hover:bg-bg-secondary text-text-secondary hover:text-text-primary transition-colors"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Scrollable Zoomable Document Viewport */}
              <div
                ref={previewViewportRef}
                className="relative h-[520px] sm:h-[620px] overflow-auto bg-[#ebe7df] dark:bg-[#14110e] custom-scrollbar p-3"
              >
                {loading && (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-surface/80 backdrop-blur-[2px] p-6 text-center">
                    <Loader2 className="w-7 h-7 animate-spin text-accent mb-3" />
                    <p className="text-sm font-semibold text-text-primary mb-1">
                      {progress?.status || 'Optimizing document...'}
                    </p>
                    <div className="w-56 max-w-full h-1.5 rounded-full bg-bg-secondary overflow-hidden mt-1">
                      <div
                        className="h-full bg-accent transition-all duration-200"
                        style={{ width: `${Math.max(8, progress?.pct ?? 10)}%` }}
                      />
                    </div>
                  </div>
                )}

                {result && (
                  <div
                    className="origin-top-left inline-flex items-start gap-6"
                    style={{
                      transform: `scale(${zoom})`,
                      transformOrigin: 'top left',
                      minWidth:
                        previewTab === 'compare'
                          ? `${originalPageW + optimizedPageW + 48}px`
                          : undefined,
                    }}
                  >
                    {(previewTab === 'original' || previewTab === 'compare') && (
                      <div className="flex flex-col items-center">
                        <div className="mb-1.5 text-xs font-medium text-text-secondary tabular-nums">
                          Original · {result.originalVerification.pageCount}{' '}
                          {result.originalVerification.pageCount === 1 ? 'page' : 'pages'}
                        </div>
                        <div ref={originalHostRef} />
                      </div>
                    )}

                    {(previewTab === 'optimized' || previewTab === 'compare') && (
                      <div className="flex flex-col items-center">
                        <div className="mb-1.5 text-xs font-medium text-text-secondary tabular-nums">
                          Optimized · {result.optimizedVerification.pageCount}{' '}
                          {result.optimizedVerification.pageCount === 1 ? 'page' : 'pages'}
                          {result.fitsOnePage ? ' (verified fit)' : ' (exceeds 1 page)'}
                        </div>
                        <div ref={optimizedHostRef} />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Download Actions Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3 border-t border-border bg-bg-secondary/35">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!result || loading}
                    onClick={handleDownloadDocx}
                    className="btn bp text-xs sm:text-sm py-2 px-4"
                  >
                    <Download className="w-4 h-4 mr-1.5" />
                    Download DOCX
                  </button>
                  <button
                    type="button"
                    disabled={!result || loading || exportingPdf}
                    onClick={() => void handleDownloadPdf()}
                    className="btn bs text-xs sm:text-sm py-2 px-3.5 border border-border"
                  >
                    {exportingPdf ? (
                      <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                    ) : (
                      <FileDown className="w-4 h-4 mr-1.5" />
                    )}
                    {exportingPdf ? pdfProgress || 'Building PDF...' : 'Download PDF'}
                  </button>
                  <button
                    type="button"
                    disabled={!result || loading}
                    onClick={handleDownloadOriginal}
                    className="px-3 py-2 rounded-lg text-xs font-medium text-text-secondary hover:text-text-primary hover:bg-bg-secondary transition-colors disabled:opacity-50"
                  >
                    Download Original
                  </button>
                </div>

                {result && (
                  <p className="text-[11px] text-text-muted tabular-nums">
                    Output: {formatFileSize(result.optimizedBlob.size)} · Editable in Word &amp; LibreOffice
                  </p>
                )}
              </div>
            </div>

            {/* Right Settings & Diagnostics Sidebar */}
            <aside className="rounded-xl border border-border bg-surface p-4 space-y-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto custom-scrollbar">
              {/* Compression Mode */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold text-text-primary">Compression Mode</h2>
                  <button
                    type="button"
                    onClick={handleResetSettings}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-text-secondary hover:text-accent transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-bg-secondary border border-border">
                  {MODE_OPTIONS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => updateSettings({ mode: m.id })}
                      className={`py-1.5 px-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                        settings.mode === m.id
                          ? 'bg-surface text-text-primary shadow-xs'
                          : 'text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] leading-relaxed text-text-muted">
                  {MODE_OPTIONS.find((m) => m.id === settings.mode)?.desc}
                </p>
              </div>

              <div className="border-t border-border pt-4 space-y-3.5">
                <h2 className="text-xs font-semibold text-text-primary">Custom Settings</h2>

                {/* Minimum Font Size */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="w2op-min-font" className="text-text-secondary">
                      Minimum Font Size
                    </label>
                    <span className="font-mono tabular-nums font-medium text-text-primary">
                      {settings.minFontPt} pt
                    </span>
                  </div>
                  <input
                    id="w2op-min-font"
                    type="range"
                    min={7}
                    max={12}
                    step={0.5}
                    value={settings.minFontPt}
                    onChange={(e) => updateSettings({ minFontPt: Number(e.target.value) })}
                    className="w-full accent-[#e8501a] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-text-muted tabular-nums">
                    <span>7 pt</span>
                    <span>12 pt</span>
                  </div>
                </div>

                {/* Page Size & Orientation */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label htmlFor="w2op-page-size" className="text-xs text-text-secondary block">
                      Page Size
                    </label>
                    <select
                      id="w2op-page-size"
                      value={settings.pageSize}
                      onChange={(e) =>
                        updateSettings({ pageSize: e.target.value as PageSizeOption })
                      }
                      className="w-full rounded-lg border border-border bg-bg-secondary px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/40"
                    >
                      <option value="auto">Auto</option>
                      <option value="a4">A4</option>
                      <option value="letter">Letter</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="w2op-orientation" className="text-xs text-text-secondary block">
                      Orientation
                    </label>
                    <select
                      id="w2op-orientation"
                      value={settings.orientation}
                      onChange={(e) =>
                        updateSettings({ orientation: e.target.value as OrientationOption })
                      }
                      className="w-full rounded-lg border border-border bg-bg-secondary px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/40"
                    >
                      <option value="auto">Auto</option>
                      <option value="portrait">Portrait</option>
                      <option value="landscape">Landscape</option>
                    </select>
                  </div>
                </div>

                {/* Margins */}
                <div className="space-y-2">
                  <span className="text-xs text-text-secondary block">Margins</span>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-bg-secondary border border-border">
                    {(
                      [
                        { id: 'normal', label: 'Normal' },
                        { id: 'narrow', label: 'Narrow' },
                        { id: 'custom', label: 'Custom' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateSettings({ margins: m.id as MarginPreset })}
                        className={`py-1 rounded-md text-[11px] font-medium transition-colors ${
                          settings.margins === m.id
                            ? 'bg-surface text-text-primary shadow-xs'
                            : 'text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {settings.margins === 'custom' && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {(['top', 'right', 'bottom', 'left'] as const).map((side) => (
                        <label key={side} className="text-[11px] text-text-secondary space-y-0.5">
                          <span className="capitalize">{side} (mm)</span>
                          <input
                            type="number"
                            min={3}
                            max={40}
                            step={0.5}
                            value={settings.customMarginsMm[side]}
                            onChange={(e) => {
                              const val = Math.max(3, Math.min(40, Number(e.target.value) || 3));
                              updateSettings({
                                customMarginsMm: {
                                  ...settings.customMarginsMm,
                                  [side]: val,
                                },
                              });
                            }}
                            className="w-full rounded-md border border-border bg-bg-secondary px-2 py-1 text-xs text-text-primary tabular-nums focus:outline-none focus:ring-2 focus:ring-accent/40"
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                {/* Line Spacing */}
                <div className="space-y-1">
                  <label htmlFor="w2op-line-spacing" className="text-xs text-text-secondary block">
                    Line Spacing
                  </label>
                  <select
                    id="w2op-line-spacing"
                    value={settings.lineSpacing === 'auto' ? 'auto' : String(settings.lineSpacing)}
                    onChange={(e) => {
                      const v = e.target.value;
                      updateSettings({ lineSpacing: v === 'auto' ? 'auto' : Number(v) });
                    }}
                    className="w-full rounded-lg border border-border bg-bg-secondary px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/40"
                  >
                    {LINE_SPACING_PRESETS.map((opt) => (
                      <option key={String(opt.value)} value={String(opt.value)}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Checkboxes */}
                <div className="space-y-2 pt-1">
                  <label className="flex items-center gap-2 text-xs text-text-primary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.preserveFont}
                      onChange={(e) => updateSettings({ preserveFont: e.target.checked })}
                      className="rounded border-border accent-[#e8501a]"
                    />
                    Preserve original font
                  </label>
                  <label className="flex items-center gap-2 text-xs text-text-primary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.preserveColors}
                      onChange={(e) => updateSettings({ preserveColors: e.target.checked })}
                      className="rounded border-border accent-[#e8501a]"
                    />
                    Preserve original colors
                  </label>
                </div>

                <button
                  type="button"
                  disabled={!result || loading}
                  onClick={() => {
                    if (originalBufferRef.current && originalFileRef.current) {
                      void runOptimization(
                        originalBufferRef.current,
                        originalFileRef.current.name,
                        settings
                      );
                    }
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-border bg-bg-secondary text-xs font-medium text-text-primary hover:bg-border transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Re-check Fit
                </button>
              </div>

              {/* Document Analysis & Changes Applied */}
              {result && (
                <div className="border-t border-border pt-4 space-y-2.5">
                  <h2 className="text-xs font-semibold text-text-primary">Document Summary</h2>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] tabular-nums">
                    <div>
                      <dt className="text-text-muted">Paragraphs</dt>
                      <dd className="font-medium text-text-primary">
                        {result.originalAnalysis.paragraphs}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Tables / Images</dt>
                      <dd className="font-medium text-text-primary">
                        {result.originalAnalysis.tables} / {result.originalAnalysis.images}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Original Font</dt>
                      <dd className="font-medium text-text-primary">
                        {result.originalAnalysis.minFontPt}–{result.originalAnalysis.maxFontPt} pt
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Applied Scale</dt>
                      <dd className="font-medium text-text-primary">
                        {Math.round(result.summary.fontScaleApplied * 100)}%
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Original Margins</dt>
                      <dd className="font-medium text-text-primary">
                        {twipsToMm(result.originalAnalysis.margins.top)} mm
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Final Margins</dt>
                      <dd className="font-medium text-text-primary">
                        {result.summary.finalMarginsMm.top} mm
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Headers / Footers</dt>
                      <dd className="font-medium text-text-primary">
                        {result.originalAnalysis.headers} / {result.originalAnalysis.footers}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Links / Lists</dt>
                      <dd className="font-medium text-text-primary">
                        {result.originalAnalysis.hyperlinks} / {result.originalAnalysis.listItems}
                      </dd>
                    </div>
                  </dl>

                  {result.summary.stepsApplied.length > 0 && (
                    <div className="pt-2 space-y-1">
                      <p className="text-[11px] font-medium text-text-secondary">
                        Optimizations Applied ({result.attemptsRun}{' '}
                        {result.attemptsRun === 1 ? 'pass' : 'passes'})
                      </p>
                      <ul className="space-y-1 text-[11px] text-text-muted leading-snug list-disc pl-4">
                        {result.summary.stepsApplied.map((step, idx) => (
                          <li key={idx}>{step}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Related Document Tools */}
              <div className="border-t border-border pt-4 space-y-2">
                <h2 className="text-xs font-semibold text-text-primary">Related Tools</h2>
                <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs">
                  {RELATED_LINKS.map((item) => (
                    <Link
                      key={item.to}
                      to={item.to}
                      className="text-accent hover:underline whitespace-nowrap"
                    >
                      {item.label}
                    </Link>
                  ))}
                </div>
              </div>
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}
