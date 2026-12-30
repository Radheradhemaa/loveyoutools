import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useToolWindowMode } from '../contexts/FocusModeContext';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  Maximize2,
  PenTool,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Unlock,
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
  BG_HEX_MAP,
  DEFAULT_PHOTO_FRAMING,
  autoFixGovImage,
  renderFramedImageToCanvas,
  validateGovImage,
  type BgFixMode,
  type CheckStatus,
  type DocFixMode,
  type OutputImageFormat,
  type PhotoFitMode,
  type PhotoFramingOptions,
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
  format: OutputImageFormat;
  report: ValidationReport;
}

type ManualRuleOverride = Partial<
  Pick<GovImageRule, 'minKb' | 'maxKb' | 'recommendedWidthPx' | 'recommendedHeightPx'>
>;

type PreviewTab = 'framed' | 'original' | 'fixed';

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

interface NumberFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  suffix?: string;
  onChange: (value: number) => void;
}

function NumberField({ label, value, min, max, suffix, onChange }: NumberFieldProps) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  const shown = focused ? draft : String(value);

  const commit = (raw: string) => {
    const parsed = Math.round(Number(raw));
    if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
      onChange(parsed);
    }
  };

  return (
    <label className="text-xs space-y-1 block">
      <span className="font-semibold text-text-secondary flex items-center justify-between gap-1">
        <span>{label}</span>
        {suffix && <span className="text-[10px] font-mono text-text-muted">{suffix}</span>}
      </span>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={shown}
        onFocus={() => {
          setDraft(String(value));
          setFocused(true);
        }}
        onChange={(e) => {
          const val = e.target.value;
          setDraft(val);
          commit(val);
        }}
        onBlur={() => {
          setFocused(false);
          const parsed = Math.round(Number(draft));
          if (!Number.isFinite(parsed)) return;
          const clamped = Math.max(min, Math.min(max, parsed));
          if (clamped !== value) onChange(clamped);
        }}
        className="w-full rounded-lg border border-border bg-bg-secondary px-2.5 py-1.5 font-mono text-xs text-text-primary focus:outline-none focus:border-accent"
      />
    </label>
  );
}

const RELATED_LINKS = [
  { href: '/passport-photo-maker', label: 'Passport Photo Maker' },
  { href: '/photo-sign-resizer', label: 'Photo & Sign Resizer' },
  { href: '/image-compressor', label: 'Image Compressor' },
  { href: '/a4-photo-sheet-maker', label: 'A4 Photo Sheet Maker' },
];

const FORMAT_LABELS: Record<OutputImageFormat, string> = {
  jpeg: 'JPG',
  png: 'PNG',
  webp: 'WebP',
};

export default function GovernmentFormPhotoChecker() {
  const [presetId, setPresetId] = useState<string>('ssc');
  const [kind, setKind] = useState<GovKind>('photo');
  const [customPhotoRule, setCustomPhotoRule] = useState<GovImageRule>(DEFAULT_CUSTOM_PHOTO_RULE);
  const [customSignRule, setCustomSignRule] = useState<GovImageRule>(DEFAULT_CUSTOM_SIGN_RULE);
  const [customDocRule, setCustomDocRule] = useState<GovImageRule>(DEFAULT_CUSTOM_DOC_RULE);
  const [manualOverride, setManualOverride] = useState<ManualRuleOverride | null>(null);
  const [showManualEditor, setShowManualEditor] = useState<boolean>(true);
  const [lockAspect, setLockAspect] = useState<boolean>(true);
  const [lockExactPixels, setLockExactPixels] = useState<boolean>(false);
  const [outputFormat, setOutputFormat] = useState<OutputImageFormat>('jpeg');
  const [framing, setFraming] = useState<PhotoFramingOptions>(() => ({ ...DEFAULT_PHOTO_FRAMING }));

  const [uploaded, setUploaded] = useState<UploadedInfo | null>(null);
  useToolWindowMode(Boolean(uploaded));
  const [fixed, setFixed] = useState<FixedResult | null>(null);
  const [previewTab, setPreviewTab] = useState<PreviewTab>('framed');
  const [bgFixMode, setBgFixMode] = useState<BgFixMode>('white');
  const [docFixMode, setDocFixMode] = useState<DocFixMode>('color-clean');
  const [isDragging, setIsDragging] = useState(false);
  const [isFixing, setIsFixing] = useState(false);
  const [fixStatus, setFixStatus] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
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

  const baseRule: GovImageRule = useMemo(() => {
    if (isCustom) {
      if (kind === 'photo') return customPhotoRule;
      if (kind === 'signature') return customSignRule;
      return customDocRule;
    }
    return activePreset ? activePreset[kind] : DEFAULT_CUSTOM_PHOTO_RULE;
  }, [isCustom, activePreset, kind, customPhotoRule, customSignRule, customDocRule]);

  const hasManualOverride = !isCustom && manualOverride !== null && Object.keys(manualOverride).length > 0;

  const activeRule: GovImageRule = useMemo(() => {
    const merged: GovImageRule = hasManualOverride ? { ...baseRule, ...manualOverride } : { ...baseRule };
    const safeMin = Math.max(1, merged.minKb);
    const safeMax = Math.max(safeMin + 1, merged.maxKb);
    merged.minKb = safeMin;
    merged.maxKb = safeMax;

    const dimsOverridden =
      hasManualOverride &&
      (manualOverride?.recommendedWidthPx !== undefined || manualOverride?.recommendedHeightPx !== undefined);

    if (merged.recommendedHeightPx > 0 && (isCustom || dimsOverridden)) {
      merged.targetAspect = merged.recommendedWidthPx / merged.recommendedHeightPx;
      merged.aspectLabel = `${merged.recommendedWidthPx} × ${merged.recommendedHeightPx} px`;
    }

    if (dimsOverridden) {
      merged.minWidthPx = Math.max(40, Math.round(merged.recommendedWidthPx * (lockExactPixels ? 0.98 : 0.95)));
      merged.maxWidthPx = Math.max(
        merged.recommendedWidthPx,
        Math.round(merged.recommendedWidthPx * (lockExactPixels ? 1.02 : 2.5))
      );
      merged.minHeightPx = Math.max(40, Math.round(merged.recommendedHeightPx * (lockExactPixels ? 0.98 : 0.95)));
      merged.maxHeightPx = Math.max(
        merged.recommendedHeightPx,
        Math.round(merged.recommendedHeightPx * (lockExactPixels ? 1.02 : 2.5))
      );
    }

    return merged;
  }, [baseRule, manualOverride, hasManualOverride, isCustom, lockExactPixels]);

  const formatWarning = useMemo(() => {
    if (isCustom) return null;
    if (!baseRule.allowedFormats.includes(outputFormat)) {
      const req = baseRule.allowedFormats.map((f) => FORMAT_LABELS[f]).join('/');
      return `${activePreset?.shortName ?? 'Portal'} normally requires ${req}.`;
    }
    return null;
  }, [isCustom, baseRule.allowedFormats, outputFormat, activePreset]);

  const lockedAspectRatio = useMemo(() => {
    const w = activeRule.recommendedWidthPx || 1;
    const h = activeRule.recommendedHeightPx || 1;
    return w / h;
  }, [activeRule.recommendedWidthPx, activeRule.recommendedHeightPx]);

  // Pre-warm AI background removal gently for instant Photo Auto-Fix
  useEffect(() => {
    if (kind === 'photo') {
      void preloadPassportSegmentation();
    }
  }, [kind]);

  // Clear previous fixed preview whenever rules, framing, format, or modes change
  useEffect(() => {
    if (fixedUrlRef.current) {
      URL.revokeObjectURL(fixedUrlRef.current);
      fixedUrlRef.current = null;
    }
    setFixed(null);
    setPreviewTab((prev) => (prev === 'fixed' ? 'framed' : prev));
  }, [
    presetId,
    kind,
    customPhotoRule,
    customSignRule,
    customDocRule,
    manualOverride,
    lockExactPixels,
    outputFormat,
    framing,
    bgFixMode,
    docFixMode,
  ]);

  const previewBgHex =
    kind === 'photo' && bgFixMode === 'off-white' ? BG_HEX_MAP['off-white'] : BG_HEX_MAP.white;

  // Render live framed preview canvas using the exact same framing math as export
  useEffect(() => {
    if (!uploaded || previewTab !== 'framed') return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;

    const targetW = Math.max(60, Math.round(activeRule.recommendedWidthPx));
    const targetH = Math.max(40, Math.round(activeRule.recommendedHeightPx));

    // Scale preview canvas up crisply for sharp display while keeping exact target aspect ratio
    const longSide = Math.max(targetW, targetH);
    const displayScale = longSide < 480 ? 480 / longSide : longSide > 900 ? 900 / longSide : 1;
    const canvasW = Math.max(60, Math.round(targetW * displayScale));
    const canvasH = Math.max(40, Math.round(targetH * displayScale));

    renderFramedImageToCanvas(canvas, uploaded.img, canvasW, canvasH, kind, previewBgHex, framing);
  }, [
    uploaded,
    previewTab,
    activeRule.recommendedWidthPx,
    activeRule.recommendedHeightPx,
    kind,
    previewBgHex,
    framing,
  ]);

  const report = useMemo(() => {
    if (!uploaded) return null;
    return validateGovImage(uploaded.file, uploaded.img, activeRule, kind);
  }, [uploaded, activeRule, kind]);

  const displayReport = previewTab === 'fixed' && fixed ? fixed.report : report;

  const isFramingModified =
    framing.fitMode !== DEFAULT_PHOTO_FRAMING.fitMode ||
    Math.abs(framing.zoom - DEFAULT_PHOTO_FRAMING.zoom) > 0.005 ||
    framing.offsetX !== 0 ||
    framing.offsetY !== 0;

  const handleSelectPreset = (nextId: string) => {
    setPresetId(nextId);
    setManualOverride(null);
    if (nextId === 'custom') {
      setShowManualEditor(true);
    }
  };

  const handleSelectKind = (nextKind: GovKind) => {
    setKind(nextKind);
    setManualOverride(null);
    setFraming({ ...DEFAULT_PHOTO_FRAMING });
  };

  const applyManualPatch = (patch: ManualRuleOverride) => {
    if (isCustom) {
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
    } else {
      setManualOverride((prev) => ({ ...(prev ?? {}), ...patch }));
    }
  };

  const handleWidthChange = (nextW: number) => {
    const safeW = Math.max(60, Math.min(4000, Math.round(nextW)));
    if (lockAspect) {
      const ratio = lockedAspectRatio > 0 ? lockedAspectRatio : 1;
      const nextH = Math.max(40, Math.min(4000, Math.round(safeW / ratio)));
      applyManualPatch({ recommendedWidthPx: safeW, recommendedHeightPx: nextH });
    } else {
      applyManualPatch({ recommendedWidthPx: safeW });
    }
  };

  const handleHeightChange = (nextH: number) => {
    const safeH = Math.max(40, Math.min(4000, Math.round(nextH)));
    if (lockAspect) {
      const ratio = lockedAspectRatio > 0 ? lockedAspectRatio : 1;
      const nextW = Math.max(60, Math.min(4000, Math.round(safeH * ratio)));
      applyManualPatch({ recommendedWidthPx: nextW, recommendedHeightPx: safeH });
    } else {
      applyManualPatch({ recommendedHeightPx: safeH });
    }
  };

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
      setFraming({ ...DEFAULT_PHOTO_FRAMING });
      setPreviewTab('framed');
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
    setFraming({ ...DEFAULT_PHOTO_FRAMING });
    setPreviewTab('framed');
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
        framing,
        lockExactPixels,
        outputFormat,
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
        format: result.format,
        report: reReport,
      });
      setPreviewTab('fixed');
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

  const extLabel = FORMAT_LABELS[outputFormat];

  return (
    <div className="space-y-4">
      {/* Privacy bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-xs sm:text-sm font-semibold text-emerald-900 dark:text-emerald-200">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>Instant Validation & Auto-Fix — converts photos to clean white / off-white background with no files stored.</span>
        </div>
        <span className="text-[11px] font-mono bg-surface/70 px-2.5 py-0.5 rounded-full border border-emerald-500/20">
          {activeRule.minKb}–{activeRule.maxKb} KB · {activeRule.recommendedWidthPx}×{activeRule.recommendedHeightPx} px · {extLabel}
        </span>
      </div>

      {/* Portal Presets + Mode Tabs + Manual Size & Dimensions */}
      <div className="rounded-2xl border border-border bg-surface p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 bg-bg-secondary p-1 rounded-xl border border-border">
            <button
              type="button"
              onClick={() => handleSelectKind('photo')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
                kind === 'photo' ? 'bg-accent text-white shadow-xs' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" /> Photo Check
            </button>
            <button
              type="button"
              onClick={() => handleSelectKind('signature')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
                kind === 'signature' ? 'bg-accent text-white shadow-xs' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" /> Signature Check
            </button>
            <button
              type="button"
              onClick={() => handleSelectKind('document')}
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
              onClick={() => handleSelectPreset(p.id)}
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
            onClick={() => handleSelectPreset('custom')}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border flex items-center gap-1 transition-all ${
              isCustom
                ? 'bg-accent text-white border-accent'
                : 'bg-bg-secondary border-border text-text-primary hover:border-accent/50'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" /> Custom Rules
          </button>
        </div>

        {/* Always-available manual File Size & Pixel Dimension editor */}
        <div className="pt-2.5 border-t border-border space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowManualEditor((prev) => !prev)}
              className="flex items-center gap-1.5 text-xs font-bold text-text-primary hover:text-accent transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-accent" />
              <span>Manual Size &amp; Pixel Dimensions</span>
              {hasManualOverride && (
                <span className="ml-1 rounded-full bg-accent/15 text-accent px-2 py-0.5 text-[10px] font-bold">
                  Edited
                </span>
              )}
              {showManualEditor ? (
                <ChevronUp className="w-3.5 h-3.5 text-text-muted" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-text-muted" />
              )}
            </button>

            <div className="flex items-center gap-3 text-[11px]">
              {hasManualOverride && (
                <button
                  type="button"
                  onClick={() => setManualOverride(null)}
                  className="inline-flex items-center gap-1 font-semibold text-accent hover:underline"
                >
                  <RotateCcw className="w-3 h-3" /> Reset Preset
                </button>
              )}
              <span className="text-text-muted font-mono hidden sm:inline">
                {activeRule.minKb}–{activeRule.maxKb} KB · {activeRule.recommendedWidthPx}×{activeRule.recommendedHeightPx} px
              </span>
            </div>
          </div>

          {showManualEditor && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 items-end">
                <NumberField
                  label="Min Size"
                  suffix="KB"
                  value={activeRule.minKb}
                  min={1}
                  max={2000}
                  onChange={(val) =>
                    applyManualPatch({
                      minKb: val,
                      ...(val >= activeRule.maxKb ? { maxKb: val + 5 } : {}),
                    })
                  }
                />
                <NumberField
                  label="Max Size"
                  suffix="KB"
                  value={activeRule.maxKb}
                  min={2}
                  max={5000}
                  onChange={(val) =>
                    applyManualPatch({
                      maxKb: Math.max(activeRule.minKb + 1, val),
                    })
                  }
                />
                <NumberField
                  label="Width"
                  suffix="px"
                  value={activeRule.recommendedWidthPx}
                  min={60}
                  max={4000}
                  onChange={handleWidthChange}
                />
                <NumberField
                  label="Height"
                  suffix="px"
                  value={activeRule.recommendedHeightPx}
                  min={40}
                  max={4000}
                  onChange={handleHeightChange}
                />
                <div className="col-span-2 sm:col-span-2 lg:col-span-1 space-y-1">
                  <span className="block text-xs font-semibold text-text-secondary">Format</span>
                  <div className="grid grid-cols-3 gap-1 bg-bg-secondary p-0.5 rounded-lg border border-border">
                    {(['jpeg', 'png', 'webp'] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setOutputFormat(fmt)}
                        className={`py-1 rounded-md text-[11px] font-bold transition-all ${
                          outputFormat === fmt
                            ? 'bg-accent text-white shadow-xs'
                            : 'text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        {FORMAT_LABELS[fmt]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                <button
                  type="button"
                  onClick={() => setLockAspect((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold transition-all ${
                    lockAspect
                      ? 'border-accent/40 bg-accent/10 text-accent'
                      : 'border-border bg-bg-secondary text-text-secondary'
                  }`}
                >
                  {lockAspect ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  {lockAspect ? 'Aspect Ratio Locked' : 'Free Width & Height'}
                </button>

                <label className="inline-flex items-center gap-2 cursor-pointer select-none font-semibold text-text-secondary">
                  <input
                    type="checkbox"
                    checked={lockExactPixels}
                    onChange={(e) => setLockExactPixels(e.target.checked)}
                    className="rounded border-border text-accent focus:ring-accent"
                  />
                  <span>Keep exact {activeRule.recommendedWidthPx}×{activeRule.recommendedHeightPx} px on export</span>
                </label>

                {formatWarning && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {formatWarning}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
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
            Instantly checks format, KB size ({activeRule.minKb}–{activeRule.maxKb} KB), pixels ({kind === 'document' && !lockExactPixels ? 'auto portrait/landscape' : `${activeRule.recommendedWidthPx}×${activeRule.recommendedHeightPx} px`}), aspect ratio, and {kind === 'photo' ? 'full-head framing & background cleanliness' : kind === 'signature' ? 'ink contrast' : 'document readability'}.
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
          {/* Preview, Head Framing & Auto-Fix Panel */}
          <div className="lg:col-span-6 rounded-2xl border border-border bg-surface p-4 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPreviewTab('framed')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                    previewTab === 'framed'
                      ? 'bg-accent text-white shadow-xs'
                      : 'bg-bg-secondary text-text-secondary hover:text-text-primary'
                  }`}
                >
                  Framed Preview
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('original')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                    previewTab === 'original'
                      ? 'bg-accent text-white shadow-xs'
                      : 'bg-bg-secondary text-text-secondary hover:text-text-primary'
                  }`}
                >
                  Original
                </button>
                {fixed && (
                  <button
                    type="button"
                    onClick={() => setPreviewTab('fixed')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                      previewTab === 'fixed'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-bg-secondary text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    Auto-Fixed
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2.5">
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

            {/* Live framed preview stage */}
            <div className="rounded-xl border border-border bg-bg-secondary/75 p-4 sm:p-5 flex flex-col items-center justify-center gap-2.5 min-h-[300px] sm:min-h-[350px]">
              {previewTab === 'framed' ? (
                <canvas
                  ref={previewCanvasRef}
                  aria-label="Live framed output preview"
                  className="max-h-[420px] max-w-full w-auto h-auto rounded-lg shadow-sm border border-black/15 dark:border-white/15 bg-white object-contain"
                />
              ) : (
                <img
                  src={previewTab === 'fixed' && fixed ? fixed.url : uploaded.url}
                  alt={previewTab === 'fixed' ? 'Auto-fixed preview' : 'Uploaded original preview'}
                  className="max-h-[420px] w-auto max-w-full rounded-lg shadow-sm border border-border bg-white object-contain"
                />
              )}

              <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-mono text-text-muted">
                {previewTab === 'framed' ? (
                  <>
                    <span className="px-2 py-0.5 rounded-full bg-surface border border-border text-text-secondary">
                      Frame {activeRule.recommendedWidthPx} × {activeRule.recommendedHeightPx} px
                    </span>
                    {kind === 'photo' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 font-sans font-semibold">
                        <Maximize2 className="w-3 h-3" />
                        {framing.fitMode === 'contain' ? 'Full Head Visible' : 'Fill Frame (Top-Anchored)'}
                      </span>
                    )}
                  </>
                ) : previewTab === 'fixed' && fixed ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300">
                    Export {fixed.width} × {fixed.height} px · {fixed.kb.toFixed(1)} KB · {FORMAT_LABELS[fixed.format]}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-surface border border-border text-text-secondary">
                    Original {uploaded.img.naturalWidth} × {uploaded.img.naturalHeight} px
                  </span>
                )}
              </div>
            </div>

            {/* Photo Head & Framing Controls */}
            {kind === 'photo' && (
              <div className="rounded-xl border border-border bg-bg-secondary/60 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
                    Head &amp; Photo Framing
                  </span>
                  {isFramingModified && (
                    <button
                      type="button"
                      onClick={() => setFraming({ ...DEFAULT_PHOTO_FRAMING })}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:underline"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset Framing
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'contain', label: 'Full Head Fit' },
                      { id: 'cover', label: 'Fill Frame' },
                    ] as const
                  ).map((mode: { id: PhotoFitMode; label: string }) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => {
                        setFraming((prev) => ({ ...prev, fitMode: mode.id, offsetX: 0, offsetY: 0 }));
                        if (previewTab !== 'framed') setPreviewTab('framed');
                      }}
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-all ${
                        framing.fitMode === mode.id
                          ? 'bg-accent text-white border-accent'
                          : 'bg-surface border-border text-text-primary hover:border-accent/50'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-0.5">
                  <label className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-text-secondary">
                      <span>Zoom</span>
                      <span className="font-mono text-text-primary">{Math.round(framing.zoom * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={2.2}
                      step={0.02}
                      value={framing.zoom}
                      onChange={(e) => {
                        const zoom = Number(e.target.value);
                        setFraming((prev) => ({ ...prev, zoom }));
                        if (previewTab !== 'framed') setPreviewTab('framed');
                      }}
                      className="w-full accent-accent"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-text-secondary">
                      <span>Up / Down</span>
                      <span className="font-mono text-text-primary">{framing.offsetY > 0 ? `+${framing.offsetY}` : framing.offsetY}%</span>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      step={1}
                      value={framing.offsetY}
                      onChange={(e) => {
                        const offsetY = Number(e.target.value);
                        setFraming((prev) => ({ ...prev, offsetY }));
                        if (previewTab !== 'framed') setPreviewTab('framed');
                      }}
                      className="w-full accent-accent"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-text-secondary">
                      <span>Left / Right</span>
                      <span className="font-mono text-text-primary">{framing.offsetX > 0 ? `+${framing.offsetX}` : framing.offsetX}%</span>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      step={1}
                      value={framing.offsetX}
                      onChange={(e) => {
                        const offsetX = Number(e.target.value);
                        setFraming((prev) => ({ ...prev, offsetX }));
                        if (previewTab !== 'framed') setPreviewTab('framed');
                      }}
                      className="w-full accent-accent"
                    />
                  </label>
                </div>
              </div>
            )}

            {displayReport && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="rounded-xl bg-bg-secondary p-2.5 border border-border">
                  <div className="text-[10px] uppercase tracking-wider text-text-muted font-bold">File Size</div>
                  <div className="font-mono font-bold text-text-primary">{displayReport.fileKb.toFixed(1)} KB</div>
                </div>
                <div className="rounded-xl bg-bg-secondary p-2.5 border border-border">
                  <div className="text-[10px] uppercase tracking-wider text-text-muted font-bold">Dimensions</div>
                  <div className="font-mono font-bold text-text-primary">
                    {displayReport.widthPx}×{displayReport.heightPx}
                  </div>
                </div>
                <div className="rounded-xl bg-bg-secondary p-2.5 border border-border">
                  <div className="text-[10px] uppercase tracking-wider text-text-muted font-bold">Format</div>
                  <div className="font-mono font-bold text-text-primary">{displayReport.formatLabel}</div>
                </div>
                <div className="rounded-xl bg-bg-secondary p-2.5 border border-border">
                  <div className="text-[10px] uppercase tracking-wider text-text-muted font-bold">Print Est.</div>
                  <div className="font-mono font-bold text-text-primary text-[11px] truncate">{displayReport.estimatedPrintCm}</div>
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

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={isFixing}
                  onClick={() => handleAutoFix(false)}
                  className="btn border border-border bg-bg-secondary hover:border-accent/60 text-text-primary sm:w-auto px-4 py-2.5 text-sm font-semibold rounded-xl gap-1.5 justify-center transition-all"
                >
                  {isFixing ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4 text-accent" />}
                  Preview Fixed
                </button>
                <button
                  type="button"
                  disabled={isFixing}
                  onClick={() => handleAutoFix(true)}
                  className="btn bp flex-1 py-2.5 text-sm gap-2 justify-center"
                >
                  {isFixing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  {isFixing ? fixStatus || 'Fixing...' : `Auto-Fix & Download ${extLabel}`}
                </button>
              </div>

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
                    <span className="font-mono shrink-0">
                      {fixed.format === 'png' ? 'Lossless PNG' : `${fixed.quality}% ${FORMAT_LABELS[fixed.format]}`}
                    </span>
                  </div>
                  <div className="text-[11px] text-emerald-900/90 dark:text-emerald-100/80 font-mono">
                    {report?.fileKb.toFixed(1)} KB → {fixed.kb.toFixed(1)} KB · {fixed.width}×{fixed.height} px
                  </div>
                  <button
                    type="button"
                    onClick={() => triggerDownload(fixed.file)}
                    className="mt-1 inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:underline"
                  >
                    <Download className="w-3.5 h-3.5" /> Download {fixed.file.name}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Checklist Panel */}
          <div className="lg:col-span-6 space-y-3">
            {displayReport && (
              <>
                <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${bannerTone(displayReport.overallStatus)}`}>
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider opacity-80">
                      {previewTab === 'fixed' && fixed
                        ? 'Auto-Fixed File Report'
                        : `${activePreset?.shortName ?? 'Custom'} ${kind === 'photo' ? 'Photo' : kind === 'signature' ? 'Signature' : 'Document'} Report`}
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
