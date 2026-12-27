import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  File as FileIcon,
  FileText,
  Lock,
  Maximize2,
  RefreshCw,
  Settings,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  buildProtectedPdfBlob,
  convertWordToPdf,
  type WordToPdfDpi,
  type WordToPdfResult,
} from '../utils/wordToPdf';

export default function WordToPdfTool() {
  const [file, setFile] = useState<File | null>(null);
  const [dpi, setDpi] = useState<WordToPdfDpi>('300');
  const [renderHeaders, setRenderHeaders] = useState(true);
  const [renderFooters, setRenderFooters] = useState(true);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; status: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<WordToPdfResult | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Password protection state for downloaded PDF
  const [protectWithPassword, setProtectWithPassword] = useState(false);
  const [pdfPassword, setPdfPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  // Preview popup modal state
  const [showPopup, setShowPopup] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [activePage, setActivePage] = useState<number | 'all'>('all');

  const activeUrlRef = useRef<string | null>(null);
  const conversionRunIdRef = useRef(0);
  const popupScrollRef = useRef<HTMLDivElement>(null);
  const settingsPasswordInputRef = useRef<HTMLInputElement>(null);
  const popupPasswordInputRef = useRef<HTMLInputElement>(null);

  const revokeActiveUrl = () => {
    if (activeUrlRef.current) {
      URL.revokeObjectURL(activeUrlRef.current);
      activeUrlRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      conversionRunIdRef.current += 1;
      revokeActiveUrl();
    };
  }, []);

  useEffect(() => {
    if (!showPopup) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowPopup(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showPopup]);

  const resetAll = () => {
    conversionRunIdRef.current += 1;
    revokeActiveUrl();
    setFile(null);
    setResult(null);
    setError(null);
    setDownloadError(null);
    setProgress(null);
    setLoading(false);
    setDownloadingPdf(false);
    setProtectWithPassword(false);
    setPdfPassword('');
    setShowPassword(false);
    setShowPopup(false);
    setZoom(1);
    setActivePage('all');
  };

  const runConversion = async (
    targetFile: File,
    opts?: { dpi?: WordToPdfDpi; headers?: boolean; footers?: boolean }
  ) => {
    const runId = ++conversionRunIdRef.current;
    setLoading(true);
    setError(null);
    setDownloadError(null);
    setProgress({ pct: 4, status: 'Preparing Word document...' });
    revokeActiveUrl();
    setResult(null);

    try {
      const converted = await convertWordToPdf(targetFile, {
        dpi: opts?.dpi ?? dpi,
        renderHeaders: opts?.headers ?? renderHeaders,
        renderFooters: opts?.footers ?? renderFooters,
        password: protectWithPassword ? pdfPassword : undefined,
        onProgress: (pct, status) => {
          if (conversionRunIdRef.current === runId) {
            setProgress({ pct, status });
          }
        },
      });

      if (conversionRunIdRef.current !== runId) {
        URL.revokeObjectURL(converted.pdfUrl);
        return;
      }

      activeUrlRef.current = converted.pdfUrl;
      setResult(converted);
      setActivePage('all');
      setZoom(1);
      setShowPopup(true);
    } catch (err) {
      if (conversionRunIdRef.current !== runId) return;
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to convert this Word file. Please verify it is a valid .docx document.'
      );
    } finally {
      if (conversionRunIdRef.current === runId) {
        setLoading(false);
      }
    }
  };

  const handleSelectedFile = (picked: File | undefined | null) => {
    if (!picked) return;
    const lower = picked.name.toLowerCase();
    if (!lower.endsWith('.docx') && !lower.endsWith('.doc')) {
      setError('Please select a valid Word (.docx) file.');
      return;
    }
    setFile(picked);
    setError(null);
    void runConversion(picked);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    handleSelectedFile(picked);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const picked = e.dataTransfer.files?.[0];
    handleSelectedFile(picked);
  };

  const handleDownloadPdf = async () => {
    if (!result || downloadingPdf) return;
    setDownloadError(null);

    if (protectWithPassword && !pdfPassword.trim()) {
      setDownloadError('Please enter a password to protect the PDF, or uncheck Password Protection.');
      if (showPopup) {
        popupPasswordInputRef.current?.focus();
      } else {
        settingsPasswordInputRef.current?.focus();
      }
      return;
    }

    setDownloadingPdf(true);
    try {
      const { blob } = await buildProtectedPdfBlob(
        result.rawPdfBytes,
        protectWithPassword ? pdfPassword : undefined
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'Failed to apply password protection to the PDF.'
      );
    } finally {
      setDownloadingPdf(false);
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024 * 1024) {
      return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleFitWidth = () => {
    const el = popupScrollRef.current;
    if (!el || !result || result.pagePreviews.length === 0) {
      setZoom(1);
      return;
    }
    const available = Math.max(280, el.clientWidth - 48);
    const firstPage = result.pagePreviews[0];
    const basePx = Math.max(320, Math.round((firstPage.widthPt * 96) / 72));
    const fitted = Math.max(0.5, Math.min(2.5, Math.round((available / basePx) * 20) / 20));
    setZoom(fitted);
  };

  const visiblePreviews =
    result && activePage !== 'all'
      ? result.pagePreviews.filter((p) => p.pageNumber === activePage)
      : result?.pagePreviews ?? [];

  return (
    <div className="space-y-3.5 sm:space-y-6">
      {!file ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`w-full max-w-lg mx-auto border-2 border-dashed rounded-2xl px-4 py-5 sm:px-6 sm:py-6 text-center transition-all cursor-pointer relative group ${
            isDragging
              ? 'border-accent bg-accent/10'
              : 'border-border bg-bg-secondary/35 hover:border-accent/60 hover:bg-bg-secondary/60'
          }`}
        >
          <input
            type="file"
            accept=".docx,.doc,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword"
            onChange={handleFileInputChange}
            aria-label="Select Word document"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div className="flex flex-col items-center">
            <div className="w-10 h-10 sm:w-11 sm:h-11 bg-accent/10 text-accent rounded-xl mb-2.5 flex items-center justify-center transition-transform group-hover:scale-105">
              <Upload className="w-5 h-5" />
            </div>
            <p className="font-bold text-sm sm:text-base text-text-primary mb-0.5">
              Select or Drop Word File
            </p>
            <p className="text-text-muted text-xs mb-3">
              Drag & drop here or click to browse
            </p>
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent group-hover:bg-accent-hover text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors">
              <Upload className="w-3.5 h-3.5 shrink-0" />
              Select File
            </span>
            <p className="mt-2.5 text-[11px] font-medium text-text-muted">
              Supports: Word (.docx) — Exact 1:1 Layout, Tables, Images & Fonts
            </p>
          </div>
          {error && (
            <div className="mt-3 flex items-start gap-2 bg-red-500/10 border border-red-500/25 text-red-600 dark:text-red-400 p-2.5 rounded-xl text-xs text-left">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-5">
          {/* Left Settings */}
          <div className="bg-surface border border-border rounded-2xl p-3 sm:p-5 flex flex-col gap-3 sm:gap-4 order-2 lg:order-1 shadow-sm">
            <h3 className="font-bold text-base sm:text-lg mb-0.5 flex items-center gap-2">
              <Settings className="w-4 h-4 sm:w-5 sm:h-5 text-accent" /> Settings
            </h3>

            <div className="fg">
              <label htmlFor="word-to-pdf-dpi" className="fl flex items-center justify-between">
                <span>Rendering Quality / DPI</span>
                <span className="text-xs text-accent font-semibold">100% Client-Side</span>
              </label>
              <select
                id="word-to-pdf-dpi"
                className="fi font-medium"
                value={dpi}
                disabled={loading}
                onChange={(e) => setDpi(e.target.value as WordToPdfDpi)}
              >
                <option value="300">300 DPI Ultra HD (Exact 1:1 Print & Text Sharpness)</option>
                <option value="200">200 DPI High Quality (Crisp & Smaller File)</option>
                <option value="150">150 DPI Standard (Fastest Conversion)</option>
              </select>
              <p className="text-[11px] text-text-muted mt-1">
                Preserves exact Word page sizes, margins, portrait/landscape orientation, tables, borders, columns, Hindi/English fonts, logos, and signatures.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-border bg-bg-secondary/40 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={renderHeaders}
                  disabled={loading}
                  onChange={(e) => setRenderHeaders(e.target.checked)}
                  className="accent-accent w-4 h-4"
                />
                <span className="text-xs sm:text-sm font-medium text-text-primary">
                  Include Headers
                </span>
              </label>

              <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-border bg-bg-secondary/40 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={renderFooters}
                  disabled={loading}
                  onChange={(e) => setRenderFooters(e.target.checked)}
                  className="accent-accent w-4 h-4"
                />
                <span className="text-xs sm:text-sm font-medium text-text-primary">
                  Include Footers
                </span>
              </label>
            </div>

            {/* Password Protection Option */}
            <div className="rounded-xl border border-border bg-bg-secondary/40 p-3 space-y-2.5">
              <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                <span className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-text-primary">
                  <Lock className="w-4 h-4 text-accent shrink-0" />
                  Password Protect PDF
                </span>
                <input
                  type="checkbox"
                  checked={protectWithPassword}
                  disabled={loading}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setProtectWithPassword(checked);
                    setDownloadError(null);
                    if (checked) {
                      window.setTimeout(() => settingsPasswordInputRef.current?.focus(), 20);
                    }
                  }}
                  className="accent-accent w-4 h-4"
                />
              </label>

              {protectWithPassword && (
                <div className="space-y-1.5">
                  <div className="relative">
                    <input
                      ref={settingsPasswordInputRef}
                      type={showPassword ? 'text' : 'password'}
                      value={pdfPassword}
                      disabled={loading}
                      onChange={(e) => {
                        setPdfPassword(e.target.value);
                        if (downloadError) setDownloadError(null);
                      }}
                      placeholder="Enter password to lock PDF"
                      autoComplete="new-password"
                      className="fi w-full pr-10 text-xs sm:text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-text-muted hover:text-text-primary transition-colors"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-[11px] text-text-muted">
                    Encrypts your downloaded PDF with AES-256 security so it requires this password to open.
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void runConversion(file)}
              disabled={loading}
              className="btn bp w-full mt-1 gap-2"
            >
              {loading ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Settings className="w-4 h-4" />
              )}
              {loading ? 'Converting to PDF...' : 'Convert to PDF (.pdf)'}
            </button>
          </div>

          {/* Right Status & Actions */}
          <div className="bg-surface border border-border rounded-xl p-2 sm:p-3 flex flex-col gap-2 sm:gap-3 order-1 lg:order-2 shadow-sm min-h-0">
            {error && (
              <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/25 text-red-600 dark:text-red-400 p-3 rounded-xl text-xs sm:text-sm">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="bg-bg-secondary rounded-[14px] p-3.5 sm:p-5 space-y-2.5">
              <h3 className="font-bold text-sm sm:text-base flex items-center gap-2">
                <FileText className="w-4 h-4 sm:w-5 sm:h-5 text-accent" /> Selected Word File
              </h3>
              <div className="flex items-center justify-between bg-surface p-2.5 sm:p-3 rounded-lg border border-border gap-2">
                <div className="flex items-center gap-2 sm:gap-3 overflow-hidden min-w-0">
                  <FileIcon className="w-4 h-4 sm:w-5 sm:h-5 text-accent shrink-0" />
                  <span className="font-medium text-xs sm:text-sm truncate">{file.name}</span>
                  <span className="text-[11px] sm:text-xs text-text-muted shrink-0">
                    ({formatFileSize(file.size)})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={resetAll}
                  aria-label="Remove file"
                  className="text-red-500 hover:bg-red-500/10 p-1.5 rounded-md transition-colors shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {loading && progress && (
              <div className="bg-surface border border-border rounded-[14px] p-4 sm:p-5 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-text-primary">{progress.status}</span>
                  <span className="text-accent">{progress.pct}%</span>
                </div>
                <div className="w-full h-2 bg-bg-secondary rounded-full overflow-hidden">
                  <div
                    className="h-full bg-accent transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(4, progress.pct))}%` }}
                  />
                </div>
              </div>
            )}

            {result && !loading && (
              <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-[14px] p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-text-primary">
                      PDF Ready (.pdf)
                    </p>
                    <p className="text-xs text-text-secondary mt-0.5">
                      {result.stats.pages} {result.stats.pages === 1 ? 'page' : 'pages'} •{' '}
                      {result.stats.orientationSummary} • {result.stats.tables} tables •{' '}
                      {result.stats.images} images • {formatFileSize(result.pdfBlob.size)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPopup(true)}
                  className="btn bs px-3.5 py-2 text-xs sm:text-sm gap-1.5 shrink-0"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  Open Preview Popup
                </button>
              </div>
            )}

            {downloadError && (
              <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 p-3 rounded-xl text-xs sm:text-sm">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{downloadError}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-4 mt-auto">
              <button type="button" onClick={resetAll} className="btn bs flex-1">
                Start Over
              </button>
              {result && !loading && (
                <button
                  type="button"
                  onClick={() => void handleDownloadPdf()}
                  disabled={downloadingPdf}
                  className="btn bp flex-1 gap-2"
                >
                  {downloadingPdf ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : protectWithPassword ? (
                    <Lock className="w-4 h-4" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  {downloadingPdf
                    ? 'Encrypting PDF...'
                    : protectWithPassword
                    ? 'Download Protected PDF (.pdf)'
                    : 'Download PDF (.pdf)'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Exact 1:1 Zoomable & Scrollable PDF Preview Popup */}
      {showPopup && result && (
        <div
          className="fixed inset-0 z-[130] bg-black/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="word-to-pdf-preview-title"
          onClick={() => setShowPopup(false)}
        >
          <div
            className="bg-surface border border-border rounded-2xl shadow-2xl w-full max-w-6xl h-[92vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Popup Top Bar */}
            <div className="px-3 sm:px-5 py-2.5 sm:py-3 border-b border-border bg-surface flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <div className="min-w-0">
                <h3
                  id="word-to-pdf-preview-title"
                  className="text-sm sm:text-base font-bold text-text-primary truncate"
                >
                  PDF Document Preview — {result.fileName}
                </h3>
                <p className="text-[11px] text-text-muted">
                  {result.stats.pages} {result.stats.pages === 1 ? 'page' : 'pages'} • Exact 1:1 Word Layout • {formatFileSize(result.pdfBlob.size)}
                </p>
              </div>

              {/* Zoom & Page Controls */}
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {result.pagePreviews.length > 1 && (
                  <select
                    aria-label="Filter preview page"
                    value={activePage === 'all' ? 'all' : String(activePage)}
                    onChange={(e) =>
                      setActivePage(e.target.value === 'all' ? 'all' : Number(e.target.value))
                    }
                    className="fi py-1 px-2 text-xs font-medium"
                  >
                    <option value="all">All Pages ({result.pagePreviews.length})</option>
                    {result.pagePreviews.map((p) => (
                      <option key={p.pageNumber} value={String(p.pageNumber)}>
                        Page {p.pageNumber} ({p.orientation})
                      </option>
                    ))}
                  </select>
                )}

                <div className="flex items-center bg-bg-secondary border border-border rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.1, Math.round((z - (z <= 0.5 ? 0.1 : 0.15)) * 100) / 100))}
                    aria-label="Zoom out"
                    className="p-1.5 rounded-md hover:bg-surface text-text-primary transition-colors"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 text-xs font-semibold tabular-nums min-w-[46px] text-center">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(5, Math.round((z + (z < 0.5 ? 0.1 : 0.15)) * 100) / 100))}
                    aria-label="Zoom in"
                    className="p-1.5 rounded-md hover:bg-surface text-text-primary transition-colors"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleFitWidth}
                    className="px-2 py-1 text-[11px] font-semibold text-accent hover:bg-surface rounded-md transition-colors"
                  >
                    Fit
                  </button>
                </div>

                <button
                  type="button"
                  onClick={resetAll}
                  className="btn bs px-3 py-1.5 text-xs"
                >
                  Start Over
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadPdf()}
                  disabled={downloadingPdf}
                  className="btn bp px-3.5 py-1.5 text-xs gap-1.5"
                >
                  {downloadingPdf ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : protectWithPassword ? (
                    <Lock className="w-3.5 h-3.5" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  {downloadingPdf
                    ? 'Encrypting...'
                    : protectWithPassword
                    ? 'Download Protected PDF'
                    : 'Download PDF (.pdf)'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowPopup(false)}
                  aria-label="Close preview popup"
                  className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-secondary transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Password Protection Bar inside Preview Popup */}
            <div className="px-3 sm:px-5 py-2 border-b border-border bg-bg-secondary/50 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={protectWithPassword}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setProtectWithPassword(checked);
                    setDownloadError(null);
                    if (checked) {
                      window.setTimeout(() => popupPasswordInputRef.current?.focus(), 20);
                    }
                  }}
                  className="accent-accent w-4 h-4"
                />
                <Lock className="w-3.5 h-3.5 text-accent" />
                <span className="text-xs font-semibold text-text-primary">
                  Password Protect PDF Download
                </span>
              </label>

              {protectWithPassword ? (
                <div className="flex items-center gap-2 flex-1 max-w-sm">
                  <div className="relative flex-1">
                    <input
                      ref={popupPasswordInputRef}
                      type={showPassword ? 'text' : 'password'}
                      value={pdfPassword}
                      onChange={(e) => {
                        setPdfPassword(e.target.value);
                        if (downloadError) setDownloadError(null);
                      }}
                      placeholder="Enter password to lock PDF"
                      autoComplete="new-password"
                      className="fi w-full py-1.5 pl-3 pr-9 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-text-muted hover:text-text-primary"
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap hidden sm:inline">
                    {pdfPassword.trim() ? 'AES-256 Ready' : 'Password required'}
                  </span>
                </div>
              ) : (
                <span className="text-[11px] text-text-muted">
                  Optional: Enable to lock the downloaded PDF with a password
                </span>
              )}
            </div>

            {downloadError && (
              <div className="px-3 sm:px-5 py-2 bg-amber-500/10 border-b border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs flex items-center gap-2 shrink-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{downloadError}</span>
              </div>
            )}

            {/* Scrollable X/Y Page Viewport */}
            <div
              ref={popupScrollRef}
              className="flex-1 overflow-auto bg-bg-secondary/70 p-4 sm:p-6"
            >
              <div className="inline-flex flex-col items-center gap-6 min-w-full">
                {visiblePreviews.map((page) => {
                  const baseWidthPx = Math.max(320, Math.round((page.widthPt * 96) / 72));
                  const scaledWidthPx = Math.round(baseWidthPx * zoom);
                  return (
                    <div key={page.pageNumber} className="flex flex-col items-center gap-2">
                      <div className="text-[11px] font-semibold text-text-secondary bg-surface/90 border border-border px-2.5 py-0.5 rounded-full shadow-xs">
                        Page {page.pageNumber} of {result.stats.pages} • {page.orientation} (
                        {Math.round(page.widthPt)} × {Math.round(page.heightPt)} pt)
                      </div>
                      <div
                        className="bg-white shadow-xl border border-black/10 rounded-xs overflow-hidden"
                        style={{ width: `${scaledWidthPx}px` }}
                      >
                        <img
                          src={page.dataUrl}
                          alt={`PDF Page ${page.pageNumber}`}
                          className="w-full h-auto block select-none"
                          draggable={false}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
