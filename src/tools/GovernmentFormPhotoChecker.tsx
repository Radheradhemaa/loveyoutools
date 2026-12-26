import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useToolWindowMode } from '../contexts/FocusModeContext';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  PenTool,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_CUSTOM_DOC_RULE,
  DEFAULT_CUSTOM_PHOTO_RULE,
  DEFAULT_CUSTOM_SIGN_RULE,
  GOV_EXAM_PRESETS,
  type GovImageRule,
  type GovKind,
} from './govPhotoChecker/presets';
import {
  autoFixGovImage,
  validateGovImage,
  type BgFixMode,
  type CheckStatus,
  type DocFixMode,
  type ValidationReport,
} from './govPhotoChecker/validator';
import { preloadPassportSegmentation } from '../lib/passportBgRemoval';

interface UploadedInfo {
  file: File;
  url: string;
  img: HTMLImageElement;
}

interface FixedResult {
  file: File;
  url: string;
  width: number;
  height: number;
  kb: number;
  quality: number;
  bgReplaced: boolean;
  report: ValidationReport;
}

function loadImgFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image'));
    img.src = url;
  });
}

function triggerDownload(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const RELATED_LINKS = [
  { href: '/passport-photo-maker', label: 'Passport Photo Maker' },
  { href: '/photo-sign-resizer', label: 'Photo & Sign Resizer' },
  { href: '/image-compressor', label: 'Image Compressor' },
  { href: '/a4-photo-sheet-maker', label: 'A4 Photo Sheet Maker' },
];

export default function GovernmentFormPhotoChecker() {
  const [presetId, setPresetId] = useState<string>('ssc');
  const [kind, setKind] = useState<GovKind>('photo');
  const [customPhotoRule, setCustomPhotoRule] = useState<GovImageRule>(DEFAULT_CUSTOM_PHOTO_RULE);
  const [customSignRule, setCustomSignRule] = useState<GovImageRule>(DEFAULT_CUSTOM_SIGN_RULE);
  const [customDocRule, setCustomDocRule] = useState<GovImageRule>(DEFAULT_CUSTOM_DOC_RULE);
  const [uploaded, setUploaded] = useState<UploadedInfo | null>(null);
  useToolWindowMode(Boolean(uploaded));
  const [fixed, setFixed] = useState<FixedResult | null>(null);
  const [showFixedPreview, setShowFixedPreview] = useState(false);
  const [bgFixMode, setBgFixMode] = useState<BgFixMode>('white');
  const [docFixMode, setDocFixMode] = useState<DocFixMode>('color-clean');
  const [isDragging, setIsDragging] = useState(false);
  const [isFixing, setIsFixing] = useState(false);
  const [fixStatus, setFixStatus] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const uploadedUrlRef = useRef<string | null>(null);
  const fixedUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (uploadedUrlRef.current) URL.revokeObjectURL(uploadedUrlRef.current);
      if (fixedUrlRef.current) URL.revokeObjectURL(fixedUrlRef.current);
    };
  }, []);

  const isCustom = presetId === 'custom';
  const activePreset = useMemo(
    () => GOV_EXAM_PRESETS.find((p) => p.id === presetId) ?? null,
    [presetId]
  );

  const activeRule: GovImageRule = useMemo(() => {
    if (isCustom) {
      if (kind === 'photo') return customPhotoRule;
      if (kind === 'signature') return customSignRule;
      return customDocRule;
    }
    return activePreset ? activePreset[kind] : DEFAULT_CUSTOM_PHOTO_RULE;
  }, [isCustom, activePreset, kind, customPhotoRule, customSignRule, customDocRule]);

  // Pre-warm AI background removal gently for instant Photo Auto-Fix
  useEffect(() => {
    if (kind === 'photo') {
      void preloadPassportSegmentation();
    }
  }, [kind]);

  // Clear previous fixed preview when rule/kind/preset/mode changes
  useEffect(() => {
    if (fixedUrlRef.current) {
      URL.revokeObjectURL(fixedUrlRef.current);
      fixedUrlRef.current = null;
    }
    setFixed(null);
    setShowFixedPreview(false);
  }, [presetId, kind, customPhotoRule, customSignRule, customDocRule, bgFixMode, docFixMode]);

  const report = useMemo(() => {
    if (!uploaded) return null;
    return validateGovImage(uploaded.file, uploaded.img, activeRule, kind);
  }, [uploaded, activeRule, kind]);

  const displayReport = showFixedPreview && fixed ? fixed.report : report;

  const handleFile = useCallback(async (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please upload a valid JPG, PNG, or WebP image.');
      return;
    }
    setErrorMsg(null);
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImgFromUrl(url);
      if (uploadedUrlRef.current) URL.revokeObjectURL(uploadedUrlRef.current);
      if (fixedUrlRef.current) {
        URL.revokeObjectURL(fixedUrlRef.current);
        fixedUrlRef.current = null;
      }
      uploadedUrlRef.current = url;
      setFixed(null);
      setShowFixedPreview(false);
      setUploaded({ file, url, img });
    } catch {
      URL.revokeObjectURL(url);
      setErrorMsg('Could not read that image file. Please try another file.');
    }
  }, []);

  const handleReset = () => {
    if (uploadedUrlRef.current) URL.revokeObjectURL(uploadedUrlRef.current);
    if (fixedUrlRef.current) URL.revokeObjectURL(fixedUrlRef.current);
    uploadedUrlRef.current = null;
    fixedUrlRef.current = null;
    setUploaded(null);
    setFixed(null);
    setShowFixedPreview(false);
    setErrorMsg(null);
  };

  const handleAutoFix = async (downloadImmediately: boolean) => {
    if (!uploaded) return;
    setIsFixing(true);
    setFixStatus(
      kind === 'photo' && bgFixMode !== 'keep'
        ? bgFixMode === 'off-white'
          ? 'Applying plain off-white background...'
          : 'Applying plain white background...'
        : kind === 'signature'
          ? 'Whitening paper & sharpening ink...'
          : kind === 'document' && docFixMode === 'bw-scan'
            ? 'Converting to crisp B&W scan...'
            : kind === 'document' && docFixMode === 'color-clean'
              ? 'Brightening document paper & text...'
              : 'Optimizing dimensions & KB size...'
    );
    setErrorMsg(null);
    try {
      const slug = isCustom ? 'custom' : presetId;
      const result = await autoFixGovImage(uploaded.img, activeRule, kind, slug, {
        bgFixMode,
        docFixMode,
        onStatus: (msg) => setFixStatus(msg),
      });
      const nextUrl = URL.createObjectURL(result.blob);
      const fixedImg = await loadImgFromUrl(nextUrl);
      const reReport = validateGovImage(result.file, fixedImg, activeRule, kind);

      if (fixedUrlRef.current) URL.revokeObjectURL(fixedUrlRef.current);
      fixedUrlRef.current = nextUrl;

      setFixed({
        file: result.file,
        url: nextUrl,
        width: result.width,
        height: result.height,
        kb: result.kb,
        quality: result.quality,
        bgReplaced: result.bgReplaced,
        report: reReport,
      });
      setShowFixedPreview(true);
      if (downloadImmediately) {
        triggerDownload(result.file);
      }
    } catch {
      setErrorMsg('Auto-Fix failed to optimize this image. Please try another file.');
    } finally {
      setIsFixing(false);
      setFixStatus('');
    }
  };

  const updateCustomRule = (patch: Partial<GovImageRule>) => {
    const apply = (prev: GovImageRule): GovImageRule => {
      const next = { ...prev, ...patch };
      if (next.recommendedHeightPx > 0) {
        next.targetAspect = next.recommendedWidthPx / next.recommendedHeightPx;
        next.aspectLabel = `${next.recommendedWidthPx} × ${next.recommendedHeightPx} px`;
      }
      return next;
    };
    if (kind === 'photo') setCustomPhotoRule(apply);
    else if (kind === 'signature') setCustomSignRule(apply);
    else setCustomDocRule(apply);
  };

  const statusBadge = (status: CheckStatus) => {
    if (status === 'pass') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5 text-[11px] font-bold">
          <CheckCircle2 className="w-3.5 h-3.5" /> PASS
        </span>
      );
    }
    if (status === 'warn') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-2.5 py-0.5 text-[11px] font-bold">
          <AlertTriangle className="w-3.5 h-3.5" /> CHECK
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 text-red-700 dark:text-red-300 px-2.5 py-0.5 text-[11px] font-bold">
        <XCircle className="w-3.5 h-3.5" /> FAIL
      </span>
    );
  };

  const bannerTone = (status: CheckStatus) =>
    status === 'pass'
      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
      : status === 'warn'
        ? 'border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200'
        : 'border-red-500/30 bg-red-500/10 text-red-900 dark:text-red-200';

  return (
    <div className="space-y-4">
      {/* Privacy bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-xs sm:text-sm font-semibold text-emerald-900 dark:text-emerald-200">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>Instant Validation & Auto-Fix — converts photos to clean white / off-white background with no files stored.</span>
        </div>
        <span className="text-[11px] font-mono bg-surface/70 px-2.5 py-0.5 rounded-full border border-emerald-500/20">
          {activeRule.minKb}–{activeRule.maxKb} KB · {activeRule.recommendedWidthPx}×{activeRule.recommendedHeightPx} px
        </span>
      </div>

      {/* Portal Presets + Mode Tabs */}
      <div className="rounded-2xl border border-border bg-surface p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 bg-bg-secondary p-1 rounded-xl border border-border">
            <button
              type="button"
              onClick={() => setKind('photo')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
                kind === 'photo' ? 'bg-accent text-white shadow-xs' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" /> Photo Check
            </button>
            <button
              type="button"
              onClick={() => setKind('signature')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
                kind === 'signature' ? 'bg-accent text-white shadow-xs' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" /> Signature Check
            </button>
            <button
              type="button"
              onClick={() => setKind('document')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
                kind === 'document' ? 'bg-accent text-white shadow-xs' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <FileText className="w-3.5 h-3.5" /> Document Check
            </button>
          </div>

          {activePreset && (
            <span className="text-[11px] text-text-muted">
              <strong>{activePreset.authority}:</strong> {activePreset.note}
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {GOV_EXAM_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPresetId(p.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${
                presetId === p.id
                  ? 'bg-accent text-white border-accent'
                  : 'bg-bg-secondary border-border text-text-primary hover:border-accent/50'
              }`}
            >
              {p.shortName}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setPresetId('custom')}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border flex items-center gap-1 transition-all ${
              isCustom
                ? 'bg-accent text-white border-accent'
                : 'bg-bg-secondary border-border text-text-primary hover:border-accent/50'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" /> Custom Rules
          </button>
        </div>

        {/* Custom rule editor */}
        {isCustom && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-border">
            <label className="text-xs space-y-1">
              <span className="font-semibold text-text-secondary">Min KB</span>
              <input
                type="number"
                min={1}
                max={2000}
                value={activeRule.minKb}
                onChange={(e) => updateCustomRule({ minKb: Math.max(1, Number(e.target.value) || 1) })}
                className="w-full rounded-lg border border-border bg-bg-secondary px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="font-semibold text-text-secondary">Max KB</span>
              <input
                type="number"
                min={5}
                max={5000}
                value={activeRule.maxKb}
                onChange={(e) =>
                  updateCustomRule({ maxKb: Math.max(activeRule.minKb + 1, Number(e.target.value) || 50) })
                }
                className="w-full rounded-lg border border-border bg-bg-secondary px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="font-semibold text-text-secondary">Target Width (px)</span>
              <input
                type="number"
                min={60}
                max={3000}
                value={activeRule.recommendedWidthPx}
                onChange={(e) =>
                  updateCustomRule({ recommendedWidthPx: Math.max(60, Number(e.target.value) || 300) })
                }
                className="w-full rounded-lg border border-border bg-bg-secondary px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="font-semibold text-text-secondary">Target Height (px)</span>
              <input
                type="number"
                min={40}
                max={3000}
                value={activeRule.recommendedHeightPx}
                onChange={(e) =>
                  updateCustomRule({ recommendedHeightPx: Math.max(40, Number(e.target.value) || 300) })
                }
                className="w-full rounded-lg border border-border bg-bg-secondary px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Main Checker Area */}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {!uploaded ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFile(e.dataTransfer.files?.[0]);
          }}
          className={`rounded-2xl border-2 border-dashed p-10 text-center transition-all bg-surface cursor-pointer ${
            isDragging ? 'border-accent bg-accent/5' : 'border-border hover:border-accent/60'
          }`}
          onClick={() => inputRef.current?.click()}
        >
          <div className="mx-auto w-14 h-14 rounded-2xl bg-accent/10 text-accent flex items-center justify-center mb-3">
            <Upload className="w-7 h-7" />
          </div>
          <h2 className="text-base sm:text-lg font-bold text-text-primary">
            Upload your {kind === 'photo' ? 'Passport Photo' : kind === 'signature' ? 'Signature Scan' : 'Document Scan'} to Validate
          </h2>
          <p className="text-xs sm:text-sm text-text-muted mt-1 max-w-md mx-auto">
            Instantly checks format, KB size ({activeRule.minKb}–{activeRule.maxKb} KB), pixels ({kind === 'document' ? 'auto portrait/landscape' : `${activeRule.recommendedWidthPx}×${activeRule.recommendedHeightPx} px`}), aspect ratio, and {kind === 'photo' ? 'background cleanliness' : kind === 'signature' ? 'ink contrast' : 'document readability'}.
          </p>
          <button
            type="button"
            className="btn bp text-sm py-2.5 px-6 mt-4 gap-2"
            onClick={(e) => {
              e.stopPropagation();
              inputRef.current?.click();
            }}
          >
            <Upload className="w-4 h-4" /> Choose {kind === 'photo' ? 'Photo' : kind === 'signature' ? 'Signature' : 'Document'}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Preview & Auto-Fix Panel */}
          <div className="lg:col-span-5 rounded-2xl border border-border bg-surface p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowFixedPreview(false)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                    !showFixedPreview ? 'bg-accent text-white' : 'bg-bg-secondary text-text-secondary'
                  }`}
                >
                  Original
                </button>
                {fixed && (
                  <button
                    type="button"
                    onClick={() => setShowFixedPreview(true)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                      showFixedPreview ? 'bg-emerald-600 text-white' : 'bg-bg-secondary text-text-secondary'
                    }`}
                  >
                    Auto-Fixed
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  Change
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="text-xs font-semibold text-text-muted hover:text-text-primary flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" /> Reset
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-bg-secondary/70 p-4 flex items-center justify-center min-h-[240px]">
              <img
                src={showFixedPreview && fixed ? fixed.url : uploaded.url}
                alt={showFixedPreview ? 'Auto-fixed preview' : 'Uploaded preview'}
                className="max-h-[300px] w-auto max-w-full rounded-lg shadow-sm border border-border bg-white object-contain"
              />
            </div>

            {displayReport && (
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl bg-bg-secondary p-2.5 border border-border">
                  <div className="text-[10px] uppercase tracking-wider text-text-muted font-bold">File Size</div>
                  <div className="font-mono font-bold text-text-primary">{displayReport.fileKb.toFixed(1)} KB</div>
                </div>
                <div className="rounded-xl bg-bg-secondary p-2.5 border border-border">
                  <div className="text-[10px] uppercase tracking-wider text-text-muted font-bold">Dimensions</div>
                  <div className="font-mono font-bold text-text-primary">
                    {displayReport.widthPx} × {displayReport.heightPx} px
                  </div>
                </div>
                <div className="rounded-xl bg-bg-secondary p-2.5 border border-border">
                  <div className="text-[10px] uppercase tracking-wider text-text-muted font-bold">Format</div>
                  <div className="font-mono font-bold text-text-primary">{displayReport.formatLabel}</div>
                </div>
                <div className="rounded-xl bg-bg-secondary p-2.5 border border-border">
                  <div className="text-[10px] uppercase tracking-wider text-text-muted font-bold">Est. Print Size</div>
                  <div className="font-mono font-bold text-text-primary text-[11px]">{displayReport.estimatedPrintCm}</div>
                </div>
              </div>
            )}

            <div className="space-y-2.5 pt-1">
              {kind === 'photo' && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
                    Auto-Fix Background
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'white', label: 'Plain White', swatch: '#FFFFFF' },
                        { id: 'off-white', label: 'Off-White', swatch: '#F5F5F2' },
                        { id: 'keep', label: 'Keep Original', swatch: '' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setBgFixMode(opt.id)}
                        className={`px-2 py-1.5 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all ${
                          bgFixMode === opt.id
                            ? 'bg-accent text-white border-accent'
                            : 'bg-bg-secondary border-border text-text-primary hover:border-accent/50'
                        }`}
                      >
                        {opt.swatch && (
                          <span
                            className="w-3 h-3 rounded-full border border-black/25 shrink-0"
                            style={{ backgroundColor: opt.swatch }}
                          />
                        )}
                        <span className="truncate">{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {kind === 'document' && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
                    Auto-Fix Document Mode
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'color-clean', label: 'Color Clean' },
                        { id: 'bw-scan', label: 'B&W Scan' },
                        { id: 'keep', label: 'Keep Original' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDocFixMode(opt.id)}
                        className={`px-2 py-1.5 rounded-xl border text-[11px] font-semibold flex items-center justify-center transition-all ${
                          docFixMode === opt.id
                            ? 'bg-accent text-white border-accent'
                            : 'bg-bg-secondary border-border text-text-primary hover:border-accent/50'
                        }`}
                      >
                        <span className="truncate">{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={isFixing}
                onClick={() => handleAutoFix(true)}
                className="btn bp w-full py-2.5 text-sm gap-2 justify-center"
              >
                {isFixing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {isFixing ? fixStatus || 'Fixing...' : 'Auto-Fix & Download JPG'}
              </button>

              {fixed && (
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs space-y-1.5">
                  <div className="font-bold text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
                    <span>
                      Fixed Output Ready
                      {fixed.bgReplaced
                        ? kind === 'photo'
                          ? bgFixMode === 'off-white'
                            ? ' · Off-White BG'
                            : ' · White BG'
                          : kind === 'signature'
                            ? ' · Clean Paper'
                            : docFixMode === 'bw-scan'
                              ? ' · B&W Scan'
                              : ' · Color Clean'
                        : ''}
                    </span>
                    <span className="font-mono shrink-0">{fixed.quality}% JPG</span>
                  </div>
                  <div className="text-[11px] text-emerald-900/90 dark:text-emerald-100/80 font-mono">
                    {report?.fileKb.toFixed(1)} KB → {fixed.kb.toFixed(1)} KB · {fixed.width}×{fixed.height} px
                  </div>
                  <button
                    type="button"
                    onClick={() => triggerDownload(fixed.file)}
                    className="mt-1 inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:underline"
                  >
                    <Download className="w-3.5 h-3.5" /> Download {fixed.file.name} again
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Checklist Panel */}
          <div className="lg:col-span-7 space-y-3">
            {displayReport && (
              <>
                <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${bannerTone(displayReport.overallStatus)}`}>
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider opacity-80">
                      {showFixedPreview && fixed ? 'Auto-Fixed File Report' : `${activePreset?.shortName ?? 'Custom'} ${kind === 'photo' ? 'Photo' : kind === 'signature' ? 'Signature' : 'Document'} Report`}
                    </div>
                    <h3 className="text-lg font-extrabold mt-0.5">
                      {displayReport.overallStatus === 'pass'
                        ? 'Ready to Upload!'
                        : displayReport.overallStatus === 'warn'
                          ? 'Almost Ready — Check Highlighted Item'
                          : 'Not Compliant — Click Auto-Fix'}
                    </h3>
                  </div>
                  <div className="text-right">
                    <div className="text-2xl font-black font-mono leading-none">{displayReport.score}%</div>
                    <div className="text-[11px] font-semibold opacity-80">Compliance Score</div>
                  </div>
                </div>

                <div className="rounded-2xl border border-border bg-surface divide-y divide-border overflow-hidden shadow-xs">
                  {displayReport.checks.map((c) => (
                    <div key={c.id} className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-text-primary">{c.label}</span>
                          {statusBadge(c.status)}
                        </div>
                        <div className="text-xs text-text-secondary">
                          <span className="font-semibold">Required:</span> {c.expected}
                        </div>
                        <div className="text-[11px] text-text-muted">{c.tip}</div>
                      </div>
                      <div className="sm:text-right shrink-0">
                        <div className="text-xs font-mono font-bold text-text-primary bg-bg-secondary border border-border px-2.5 py-1 rounded-lg inline-block">
                          {c.actual}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {/* Quick cross-links */}
            <div className="rounded-2xl border border-border bg-surface p-4 space-y-2">
              <div className="text-xs font-bold text-text-secondary uppercase tracking-wider">Need further edits?</div>
              <div className="flex flex-wrap gap-2">
                {RELATED_LINKS.map((link) => (
                  <a
                    key={link.href}
                    href={link.href}
                    className="inline-flex items-center gap-1 rounded-xl border border-border bg-bg-secondary hover:border-accent/60 px-3 py-1.5 text-xs font-semibold text-text-primary transition-colors"
                  >
                    {link.label} <ArrowRight className="w-3 h-3 text-accent" />
                  </a>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
