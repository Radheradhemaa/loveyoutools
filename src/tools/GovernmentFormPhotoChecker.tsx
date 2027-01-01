import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useToolWindowMode } from '../contexts/FocusModeContext';
import PreviewZoomBar from '../components/tool-system/PreviewZoomBar';
import { usePinchZoom } from '../lib/usePinchZoom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  Move,
  PenTool,
  RefreshCw,
  RotateCcw,
  ScanFace,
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
  type PhotoFramingOptions,
  type ValidationReport,
} from './govPhotoChecker/validator';
import {
  detectAutoAlignAndCrop,
  preloadAutoAlignDetector,
  renderAlignedCanvas,
} from '../lib/autoAlignCrop';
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
        className="w-full rounded-lg border border-border bg-bg-secondary px-2 py-1.5 font-mono text-[16px] sm:text-xs text-text-primary focus:outline-none focus:border-accent"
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
  const [isAligning, setIsAligning] = useState(false);
  const [alignMessage, setAlignMessage] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null);
  const [showPassportGuide, setShowPassportGuide] = useState(false);
  const [isPanning, setIsPanning] = useState(false);

  const [uploaded, setUploaded] = useState<UploadedInfo | null>(null);
  useToolWindowMode(Boolean(uploaded));
  const [fixed, setFixed] = useState<FixedResult | null>(null);
  const [previewTab, setPreviewTab] = useState<PreviewTab>('framed');
  const [imgViewZoom, setImgViewZoom] = useState<number>(1);
  const [bgFixMode, setBgFixMode] = useState<BgFixMode>('white');
  const [docFixMode, setDocFixMode] = useState<DocFixMode>('color-clean');
  const [isDragging, setIsDragging] = useState(false);
  const [isFixing, setIsFixing] = useState(false);
  const [fixStatus, setFixStatus] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const imgViewStageRef = useRef<HTMLDivElement>(null);
  const uploadedUrlRef = useRef<string | null>(null);
  const fixedUrlRef = useRef<string | null>(null);

  usePinchZoom(imgViewStageRef, {
    zoom: imgViewZoom,
    onZoomChange: setImgViewZoom,
    min: 0.5,
    max: 6,
    resetValue: 1,
    doubleTapZoom: 2,
    enabled: Boolean(uploaded) && (previewTab !== 'framed' || kind !== 'photo'),
  });
  const alignedCacheRef = useRef<{
    img: HTMLImageElement;
    angleDeg: number;
    canvas: HTMLCanvasElement;
  } | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragStateRef = useRef<{
    startX: number;
    startY: number;
    startOffsetX: number;
    startOffsetY: number;
    rectW: number;
    rectH: number;
  } | null>(null);
  const pinchStateRef = useRef<{
    startDist: number;
    startZoom: number;
    startAngleDeg: number;
    startRotDeg: number;
    twistUnlocked: boolean;
  } | null>(null);
  const framingRef = useRef<PhotoFramingOptions>(framing);
  useEffect(() => {
    framingRef.current = framing;
  }, [framing]);
  const uploadSessionRef = useRef(0);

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

  // Pre-warm AI background removal & face alignment gently for instant Photo tools
  useEffect(() => {
    if (kind === 'photo') {
      void preloadPassportSegmentation();
      void preloadAutoAlignDetector();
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

  // Render live framed preview canvas using the exact same framing & rotation math as export
  useEffect(() => {
    if (!uploaded || previewTab !== 'framed') return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;

    const targetW = Math.max(60, Math.round(activeRule.recommendedWidthPx));
    const targetH = Math.max(40, Math.round(activeRule.recommendedHeightPx));

    // Scale preview canvas up crisply for sharp display while keeping exact target aspect ratio
    const longSide = Math.max(targetW, targetH);
    const displayScale = longSide < 520 ? 520 / longSide : longSide > 900 ? 900 / longSide : 1;
    const canvasW = Math.max(60, Math.round(targetW * displayScale));
    const canvasH = Math.max(40, Math.round(targetH * displayScale));

    const rotDeg = kind === 'photo' ? (framing.rotationDeg ?? 0) : 0;
    let source: HTMLImageElement | HTMLCanvasElement = uploaded.img;
    if (kind === 'photo' && Math.abs(rotDeg) >= 0.15) {
      const cached = alignedCacheRef.current;
      if (cached && cached.img === uploaded.img && Math.abs(cached.angleDeg - rotDeg) < 0.05) {
        source = cached.canvas;
      } else {
        const aligned = renderAlignedCanvas(uploaded.img, rotDeg, 1600);
        alignedCacheRef.current = { img: uploaded.img, angleDeg: rotDeg, canvas: aligned };
        source = aligned;
      }
    }

    renderFramedImageToCanvas(canvas, source, canvasW, canvasH, kind, previewBgHex, framing);
  }, [
    uploaded,
    previewTab,
    activeRule.recommendedWidthPx,
    activeRule.recommendedHeightPx,
    kind,
    previewBgHex,
    framing,
  ]);

  // Native non-passive wheel listener for smooth mouse-wheel zoom on the live photo canvas
  useEffect(() => {
    if (!uploaded || kind !== 'photo' || previewTab !== 'framed') return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.08 : 1 / 1.08;
      setFraming((prev) => ({
        ...prev,
        zoom: Math.max(0.35, Math.min(6, Math.round(prev.zoom * factor * 100) / 100)),
      }));
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [uploaded, kind, previewTab]);

  const report = useMemo(() => {
    if (!uploaded) return null;
    return validateGovImage(uploaded.file, uploaded.img, activeRule, kind);
  }, [uploaded, activeRule, kind]);

  const displayReport = previewTab === 'fixed' && fixed ? fixed.report : report;

  const isFramingModified =
    Math.abs(framing.zoom - DEFAULT_PHOTO_FRAMING.zoom) > 0.005 ||
    Math.abs(framing.offsetX) > 0.2 ||
    Math.abs(framing.offsetY) > 0.2 ||
    Math.abs(framing.rotationDeg ?? 0) >= 0.1;

  const handleAutoFaceAlign = useCallback(async () => {
    if (!uploaded || kind !== 'photo') return;
    const session = uploadSessionRef.current;
    setIsAligning(true);
    setAlignMessage(null);
    setPreviewTab('framed');
    try {
      const targetW = Math.max(60, Math.round(activeRule.recommendedWidthPx));
      const targetH = Math.max(40, Math.round(activeRule.recommendedHeightPx));
      const targetAspect = targetW / targetH;
      const result = await detectAutoAlignAndCrop(uploaded.img, targetAspect);
      if (uploadSessionRef.current !== session) return;

      const rotDeg = Math.max(-20, Math.min(20, result.angleDeg));
      const natW = uploaded.img.naturalWidth || 1;
      const natH = uploaded.img.naturalHeight || 1;
      const crop = result.cropPercent;
      const cwPx = Math.max(1, (crop.width / 100) * natW);
      const chPx = Math.max(1, (crop.height / 100) * natH);
      const cxPct = (crop.x + crop.width * 0.5) / 100;
      const cyPct = (crop.y + crop.height * 0.5) / 100;

      const baseScale = Math.min(targetW / natW, targetH / natH);
      const cropScale = Math.max(targetW / cwPx, targetH / chPx);
      const nextZoom = Math.max(0.35, Math.min(6, Math.round((cropScale / baseScale) * 100) / 100));
      const dw = natW * baseScale * nextZoom;
      const dh = natH * baseScale * nextZoom;
      const nextOffsetX = Math.max(-200, Math.min(200, Math.round((((0.5 - cxPct) * dw) / targetW) * 1000) / 10));
      const nextOffsetY = Math.max(-200, Math.min(200, Math.round((((0.5 - cyPct) * dh) / targetH) * 1000) / 10));

      // Cache aligned canvas immediately for zero-lag preview
      if (Math.abs(rotDeg) >= 0.15) {
        alignedCacheRef.current = {
          img: uploaded.img,
          angleDeg: rotDeg,
          canvas: renderAlignedCanvas(uploaded.img, rotDeg, 1600),
        };
      }

      setFraming({
        fitMode: 'contain',
        zoom: nextZoom,
        offsetX: nextOffsetX,
        offsetY: nextOffsetY,
        rotationDeg: rotDeg,
      });

      const foundFace = result.eyesDetected || result.confidence >= 0.6;
      setAlignMessage({
        text: foundFace
          ? result.label
          : 'No clear face found — centered frame. Adjust zoom or drag manually.',
        tone: foundFace ? 'ok' : 'warn',
      });
    } catch {
      if (uploadSessionRef.current === session) {
        setAlignMessage({
          text: 'Could not auto-detect face — adjust zoom & position manually.',
          tone: 'warn',
        });
      }
    } finally {
      if (uploadSessionRef.current === session) {
        setIsAligning(false);
      }
    }
  }, [uploaded, kind, activeRule.recommendedWidthPx, activeRule.recommendedHeightPx]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (kind !== 'photo' || previewTab !== 'framed' || !uploaded) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const pointers = Array.from(activePointersRef.current.values());
    if (pointers.length === 1) {
      const rect = canvas.getBoundingClientRect();
      dragStateRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        startOffsetX: framingRef.current.offsetX,
        startOffsetY: framingRef.current.offsetY,
        rectW: Math.max(1, rect.width),
        rectH: Math.max(1, rect.height),
      };
      pinchStateRef.current = null;
      setIsPanning(true);
    } else if (pointers.length >= 2) {
      const dx = pointers[1].x - pointers[0].x;
      const dy = pointers[1].y - pointers[0].y;
      const dist = Math.hypot(dx, dy);
      const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
      pinchStateRef.current = {
        startDist: Math.max(1, dist),
        startZoom: framingRef.current.zoom,
        startAngleDeg: angleDeg,
        startRotDeg: framingRef.current.rotationDeg ?? 0,
        twistUnlocked: false,
      };
      dragStateRef.current = null;
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const pointers = Array.from(activePointersRef.current.values());
    if (pointers.length >= 2 && pinchStateRef.current) {
      const dx = pointers[1].x - pointers[0].x;
      const dy = pointers[1].y - pointers[0].y;
      const dist = Math.hypot(dx, dy);
      const nextZoom = Math.max(
        0.35,
        Math.min(6, Math.round((pinchStateRef.current.startZoom * (dist / pinchStateRef.current.startDist)) * 100) / 100)
      );

      // Two-finger twist rotation with a gentle deadzone so normal pinching stays level
      const curAngle = (Math.atan2(dy, dx) * 180) / Math.PI;
      let deltaAngle = curAngle - pinchStateRef.current.startAngleDeg;
      if (deltaAngle > 180) deltaAngle -= 360;
      if (deltaAngle < -180) deltaAngle += 360;
      if (!pinchStateRef.current.twistUnlocked && Math.abs(deltaAngle) >= 3) {
        pinchStateRef.current.twistUnlocked = true;
      }
      const nextRot = pinchStateRef.current.twistUnlocked
        ? Math.max(-20, Math.min(20, Math.round((pinchStateRef.current.startRotDeg + deltaAngle) * 10) / 10))
        : (framingRef.current.rotationDeg ?? 0);

      setFraming((prev) => ({ ...prev, zoom: nextZoom, rotationDeg: nextRot }));
      return;
    }

    if (dragStateRef.current) {
      const dxPct = ((e.clientX - dragStateRef.current.startX) / dragStateRef.current.rectW) * 100;
      const dyPct = ((e.clientY - dragStateRef.current.startY) / dragStateRef.current.rectH) * 100;
      const nextOffsetX = Math.max(-200, Math.min(200, Math.round((dragStateRef.current.startOffsetX + dxPct) * 10) / 10));
      const nextOffsetY = Math.max(-200, Math.min(200, Math.round((dragStateRef.current.startOffsetY + dyPct) * 10) / 10));
      setFraming((prev) => ({ ...prev, offsetX: nextOffsetX, offsetY: nextOffsetY }));
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchStateRef.current = null;
    }
    if (activePointersRef.current.size === 0) {
      dragStateRef.current = null;
      setIsPanning(false);
    }
  };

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
    setAlignMessage(null);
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
      uploadSessionRef.current += 1;
      alignedCacheRef.current = null;
      uploadedUrlRef.current = url;
      setFixed(null);
      setFraming({ ...DEFAULT_PHOTO_FRAMING });
      setImgViewZoom(1);
      setAlignMessage(null);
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
    uploadSessionRef.current += 1;
    alignedCacheRef.current = null;
    uploadedUrlRef.current = null;
    fixedUrlRef.current = null;
    setUploaded(null);
    setFixed(null);
    setFraming({ ...DEFAULT_PHOTO_FRAMING });
    setImgViewZoom(1);
    setAlignMessage(null);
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

  const jumpToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-2 sm:space-y-2.5 max-w-full min-w-0">
      {/* Compact sticky navigation bar shown while a photo is loaded (focus mode) so all sections stay reachable on mobile */}
      {uploaded && (
        <div className="sticky top-0 z-30 -mx-1.5 px-2 sm:mx-0 sm:px-3 py-1.5 bg-surface/95 backdrop-blur-md border-b border-border flex items-center justify-between gap-2 shadow-xs">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[11.5px] sm:text-xs font-extrabold text-text-primary truncate">
              Form Checker
            </span>
            {displayReport && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-black font-mono shrink-0 ${
                  displayReport.overallStatus === 'pass'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : displayReport.overallStatus === 'warn'
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'bg-red-500/15 text-red-700 dark:text-red-300'
                }`}
              >
                {displayReport.score}%
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => jumpToSection('gov-rules-panel')}
              className="px-2 py-1 rounded-md text-[10.5px] font-bold bg-bg-secondary border border-border text-text-secondary hover:text-accent cursor-pointer"
            >
              Rules
            </button>
            <button
              type="button"
              onClick={() => jumpToSection('gov-preview-panel')}
              className="px-2 py-1 rounded-md text-[10.5px] font-bold bg-bg-secondary border border-border text-text-secondary hover:text-accent cursor-pointer"
            >
              Preview
            </button>
            <button
              type="button"
              onClick={() => jumpToSection('gov-report-panel')}
              className="px-2 py-1 rounded-md text-[10.5px] font-bold bg-accent/10 border border-accent/30 text-accent cursor-pointer"
            >
              Report
            </button>
            <button
              type="button"
              onClick={handleReset}
              aria-label="Close and upload new image"
              className="px-2 py-1 rounded-md text-[10.5px] font-bold text-text-muted hover:text-text-primary hover:bg-bg-secondary cursor-pointer"
            >
              New
            </button>
          </div>
        </div>
      )}

      {/* Privacy bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-emerald-900 dark:text-emerald-200">
        <div className="flex items-center gap-1.5 min-w-0">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="leading-snug">Instant local check &amp; Auto-Fix — no files stored.</span>
        </div>
        <span className="text-[10px] sm:text-[10.5px] font-mono bg-surface/80 px-2 py-0.5 rounded-full border border-emerald-500/20 whitespace-nowrap">
          {activeRule.minKb}–{activeRule.maxKb} KB · {activeRule.recommendedWidthPx}×{activeRule.recommendedHeightPx} px · {extLabel}
        </span>
      </div>

      {/* Portal Presets + Mode Tabs + Manual Size & Dimensions */}
      <div id="gov-rules-panel" className="scroll-mt-14 rounded-xl border border-border bg-surface p-2 sm:p-3 space-y-2 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1 bg-bg-secondary p-0.5 rounded-lg border border-border max-w-full overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => handleSelectKind('photo')}
              className={`px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition-all ${
                kind === 'photo' ? 'bg-accent text-white shadow-xs' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <ImageIcon className="w-3 h-3" /> Photo
            </button>
            <button
              type="button"
              onClick={() => handleSelectKind('signature')}
              className={`px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition-all ${
                kind === 'signature' ? 'bg-accent text-white shadow-xs' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <PenTool className="w-3 h-3" /> Signature
            </button>
            <button
              type="button"
              onClick={() => handleSelectKind('document')}
              className={`px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition-all ${
                kind === 'document' ? 'bg-accent text-white shadow-xs' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <FileText className="w-3 h-3" /> Document
            </button>
          </div>

          {activePreset && (
            <span className="text-[10.5px] sm:text-[11px] text-text-muted leading-snug max-w-full sm:max-w-[55%]">
              <strong>{activePreset.authority}:</strong> {activePreset.note}
            </span>
          )}
        </div>

        <div className="flex flex-nowrap sm:flex-wrap gap-1.5 overflow-x-auto no-scrollbar pb-0.5 -mx-0.5 px-0.5">
          {GOV_EXAM_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handleSelectPreset(p.id)}
              className={`shrink-0 whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-all ${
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
            className={`shrink-0 whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-semibold border flex items-center gap-1 transition-all ${
              isCustom
                ? 'bg-accent text-white border-accent'
                : 'bg-bg-secondary border-border text-text-primary hover:border-accent/50'
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" /> Custom
          </button>
        </div>

        {/* Always-available manual File Size & Pixel Dimension editor */}
        <div className="pt-2 border-t border-border space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowManualEditor((prev) => !prev)}
              className="flex items-center gap-1.5 text-[11.5px] font-bold text-text-primary hover:text-accent transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-accent" />
              <span>Manual Size &amp; Pixel Dimensions</span>
              {hasManualOverride && (
                <span className="ml-0.5 rounded-full bg-accent/15 text-accent px-1.5 py-0.5 text-[10px] font-bold">
                  Edited
                </span>
              )}
              {showManualEditor ? (
                <ChevronUp className="w-3.5 h-3.5 text-text-muted" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-text-muted" />
              )}
            </button>

            <div className="flex items-center gap-2.5 text-[11px]">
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
            <div className="space-y-2">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 items-end">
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
          className={`rounded-xl border-2 border-dashed p-6 sm:p-7 text-center transition-all bg-surface cursor-pointer ${
            isDragging ? 'border-accent bg-accent/5' : 'border-border hover:border-accent/60'
          }`}
          onClick={() => inputRef.current?.click()}
        >
          <div className="mx-auto w-11 h-11 rounded-xl bg-accent/10 text-accent flex items-center justify-center mb-2">
            <Upload className="w-5 h-5" />
          </div>
          <h2 className="text-base sm:text-lg font-bold text-text-primary">
            Upload your {kind === 'photo' ? 'Passport Photo' : kind === 'signature' ? 'Signature Scan' : 'Document Scan'} to Validate
          </h2>
          <p className="text-xs sm:text-sm text-text-muted mt-1 max-w-md mx-auto">
            Instantly checks format, KB size ({activeRule.minKb}–{activeRule.maxKb} KB), pixels ({kind === 'document' && !lockExactPixels ? 'auto portrait/landscape' : `${activeRule.recommendedWidthPx}×${activeRule.recommendedHeightPx} px`}), aspect ratio, and {kind === 'photo' ? 'auto face alignment & background cleanliness' : kind === 'signature' ? 'ink contrast' : 'document readability'}.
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 sm:gap-3 items-start min-w-0">
          {/* Compact Preview, Direct Touch/Mouse Adjustment & Auto-Fix Panel */}
          <div id="gov-preview-panel" className="scroll-mt-14 lg:col-span-5 rounded-xl border border-border bg-surface p-2 sm:p-3 space-y-2 shadow-xs min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => { setPreviewTab('framed'); setImgViewZoom(1); }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                    previewTab === 'framed'
                      ? 'bg-accent text-white shadow-xs'
                      : 'bg-bg-secondary text-text-secondary hover:text-text-primary'
                  }`}
                >
                  Preview
                </button>
                <button
                  type="button"
                  onClick={() => { setPreviewTab('original'); setImgViewZoom(1); }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-all ${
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
                    onClick={() => { setPreviewTab('fixed'); setImgViewZoom(1); }}
                    className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                      previewTab === 'fixed'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-bg-secondary text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    Auto-Fixed
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="text-[11px] font-semibold text-accent hover:underline"
                >
                  Change
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="text-[11px] font-semibold text-text-muted hover:text-text-primary flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" /> Reset
                </button>
              </div>
            </div>

            {/* Compact direct mouse / touch interactive preview stage with pinch & manual zoom on ALL tabs */}
            <div className="rounded-xl border border-border bg-bg-secondary/75 p-2 flex flex-col items-center justify-center gap-2 min-w-0">
              {previewTab === 'framed' && kind === 'photo' ? (
                <div
                  className="relative inline-flex max-w-full items-center justify-center select-none"
                  data-pinch-zoom-owner="true"
                >
                  <canvas
                    ref={previewCanvasRef}
                    aria-label="Live passport preview canvas"
                    onPointerDown={handleCanvasPointerDown}
                    onPointerMove={handleCanvasPointerMove}
                    onPointerUp={handleCanvasPointerUp}
                    onPointerCancel={handleCanvasPointerUp}
                    className={`max-h-[260px] sm:max-h-[330px] max-w-full w-auto h-auto rounded-lg shadow-sm border border-black/15 dark:border-white/15 bg-white object-contain ${
                      isPanning ? 'cursor-grabbing touch-none' : 'cursor-grab touch-none'
                    }`}
                  />
                  {showPassportGuide && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-lg overflow-hidden"
                    >
                      <div className="w-full h-full relative">
                        <div className="absolute left-1/2 top-[11%] -translate-x-1/2 w-[56%] h-[62%] rounded-[999px] border-2 border-dashed border-sky-500/80 shadow-[0_0_0_999px_rgba(15,23,42,0.12)]" />
                        <div className="absolute inset-x-0 top-[39%] border-t border-dashed border-emerald-500/80" />
                        <div className="absolute inset-y-0 left-1/2 border-l border-dashed border-sky-500/50" />
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div
                  ref={imgViewStageRef}
                  className="w-full max-h-[280px] sm:max-h-[340px] overflow-auto rounded-lg bg-surface/60 border border-border/70 p-1.5 custom-scrollbar"
                  style={{ touchAction: 'pan-x pan-y pinch-zoom', WebkitOverflowScrolling: 'touch' }}
                >
                  <div className={`min-w-full min-h-full flex items-center justify-center ${imgViewZoom <= 1 ? 'w-full' : 'w-max mx-auto'}`}>
                    {previewTab === 'framed' ? (
                      <canvas
                        ref={previewCanvasRef}
                        aria-label={`Live ${kind} preview canvas`}
                        style={{
                          width: imgViewZoom === 1 ? 'auto' : `${Math.round(Math.min(540, Math.max(260, activeRule.recommendedWidthPx)) * imgViewZoom)}px`,
                          maxWidth: imgViewZoom <= 1 ? '100%' : 'none',
                          maxHeight: imgViewZoom <= 1 ? '250px' : 'none',
                        }}
                        className="w-auto h-auto rounded-md shadow-sm border border-black/15 dark:border-white/15 bg-white object-contain"
                      />
                    ) : (
                      <img
                        src={previewTab === 'fixed' && fixed ? fixed.url : uploaded.url}
                        alt={previewTab === 'fixed' ? 'Auto-fixed preview' : 'Uploaded original preview'}
                        style={{
                          width: imgViewZoom === 1 ? 'auto' : `${Math.round(320 * imgViewZoom)}px`,
                          maxWidth: imgViewZoom <= 1 ? '100%' : 'none',
                          maxHeight: imgViewZoom <= 1 ? '250px' : 'none',
                        }}
                        className="w-auto rounded-md shadow-sm border border-border bg-white object-contain"
                      />
                    )}
                  </div>
                </div>
              )}

              {/* Docked universal PreviewZoomBar for hand zoom + pinch hint */}
              {previewTab === 'framed' && kind === 'photo' ? (
                <PreviewZoomBar
                  zoom={framing.zoom}
                  onZoomChange={(nextZoom) =>
                    setFraming((prev) => ({
                      ...prev,
                      zoom: Math.max(0.35, Math.min(6, nextZoom)),
                    }))
                  }
                  min={0.35}
                  max={6}
                  step={0.1}
                  resetValue={1}
                />
              ) : (
                <PreviewZoomBar
                  zoom={imgViewZoom}
                  onZoomChange={setImgViewZoom}
                  min={0.5}
                  max={6}
                  step={0.25}
                  resetValue={1}
                />
              )}

              <div className="flex flex-wrap items-center justify-center gap-1.5 text-[10.5px] font-mono text-text-muted">
                {previewTab === 'framed' ? (
                  <>
                    <span className="px-1.5 py-0.5 rounded bg-surface border border-border text-text-secondary">
                      {activeRule.recommendedWidthPx}×{activeRule.recommendedHeightPx} px
                    </span>
                    {kind === 'photo' ? (
                      <span className="inline-flex items-center gap-1 font-sans text-text-muted">
                        <Move className="w-3 h-3" /> Drag photo · Pinch/twist to zoom
                      </span>
                    ) : (
                      <span className="font-sans text-text-muted">
                        Pinch or slide to zoom in/out
                      </span>
                    )}
                  </>
                ) : previewTab === 'fixed' && fixed ? (
                  <span className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300">
                    {fixed.width}×{fixed.height} px · {fixed.kb.toFixed(1)} KB · {FORMAT_LABELS[fixed.format]}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-surface border border-border text-text-secondary">
                    Original {uploaded.img.naturalWidth}×{uploaded.img.naturalHeight} px
                  </span>
                )}
              </div>
            </div>

            {/* Compact Auto Face Align & Hand/Mouse Action Bar */}
            {kind === 'photo' && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isAligning}
                    onClick={handleAutoFaceAlign}
                    className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent hover:bg-accent/90 disabled:opacity-70 text-white px-2.5 py-1.5 text-[11.5px] font-bold shadow-xs transition-all"
                  >
                    {isAligning ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ScanFace className="w-3.5 h-3.5" />
                    )}
                    {isAligning ? 'Aligning...' : 'Auto Face Align'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowPassportGuide((prev) => !prev);
                      if (previewTab !== 'framed') setPreviewTab('framed');
                    }}
                    title="Toggle passport guide"
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-all ${
                      showPassportGuide
                        ? 'border-accent/50 bg-accent/10 text-accent'
                        : 'border-border bg-bg-secondary text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFraming((prev) => ({ ...prev, offsetX: 0, offsetY: 0 }));
                      if (previewTab !== 'framed') setPreviewTab('framed');
                    }}
                    title="Center photo"
                    className="inline-flex items-center rounded-lg border border-border bg-bg-secondary hover:border-accent/50 p-1.5 text-text-secondary hover:text-text-primary transition-all"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                  </button>

                  {isFramingModified && (
                    <button
                      type="button"
                      onClick={() => {
                        setFraming({ ...DEFAULT_PHOTO_FRAMING });
                        setAlignMessage(null);
                        if (previewTab !== 'framed') setPreviewTab('framed');
                      }}
                      title="Reset alignment & zoom"
                      className="inline-flex items-center rounded-lg border border-border bg-bg-secondary hover:border-accent/50 p-1.5 text-accent transition-all"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {alignMessage && (
                  <div
                    className={`rounded-lg border px-2 py-1 text-[11px] font-semibold flex items-center gap-1.5 ${
                      alignMessage.tone === 'ok'
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                        : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                    }`}
                  >
                    {alignMessage.tone === 'ok' ? (
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                    )}
                    <span className="truncate">{alignMessage.text}</span>
                  </div>
                )}
              </div>
            )}

            {displayReport && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px]">
                <div className="rounded-lg bg-bg-secondary px-2 py-1.5 border border-border min-w-0">
                  <div className="text-[9.5px] uppercase tracking-wider text-text-muted font-bold">Size</div>
                  <div className="font-mono font-bold text-text-primary whitespace-nowrap">{displayReport.fileKb.toFixed(1)} KB</div>
                </div>
                <div className="rounded-lg bg-bg-secondary px-2 py-1.5 border border-border min-w-0">
                  <div className="text-[9.5px] uppercase tracking-wider text-text-muted font-bold">Pixels</div>
                  <div className="font-mono font-bold text-text-primary whitespace-nowrap">
                    {displayReport.widthPx}×{displayReport.heightPx}
                  </div>
                </div>
                <div className="rounded-lg bg-bg-secondary px-2 py-1.5 border border-border min-w-0">
                  <div className="text-[9.5px] uppercase tracking-wider text-text-muted font-bold">Format</div>
                  <div className="font-mono font-bold text-text-primary whitespace-nowrap">{displayReport.formatLabel}</div>
                </div>
                <div className="rounded-lg bg-bg-secondary px-2 py-1.5 border border-border min-w-0">
                  <div className="text-[9.5px] uppercase tracking-wider text-text-muted font-bold">Print</div>
                  <div className="font-mono font-bold text-text-primary text-[10.5px] whitespace-nowrap">{displayReport.estimatedPrintCm}</div>
                </div>
              </div>
            )}

            <div className="space-y-2">
              {kind === 'photo' && (
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'white', label: 'White BG', swatch: '#FFFFFF' },
                      { id: 'off-white', label: 'Off-White', swatch: '#F5F5F2' },
                      { id: 'keep', label: 'Keep BG', swatch: '' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setBgFixMode(opt.id)}
                      className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all ${
                        bgFixMode === opt.id
                          ? 'bg-accent text-white border-accent'
                          : 'bg-bg-secondary border-border text-text-primary hover:border-accent/50'
                      }`}
                    >
                      {opt.swatch && (
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-black/25 shrink-0"
                          style={{ backgroundColor: opt.swatch }}
                        />
                      )}
                      <span className="truncate">{opt.label}</span>
                    </button>
                  ))}
                </div>
              )}

              {kind === 'document' && (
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
                      className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center transition-all ${
                        docFixMode === opt.id
                          ? 'bg-accent text-white border-accent'
                          : 'bg-bg-secondary border-border text-text-primary hover:border-accent/50'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap sm:flex-nowrap gap-1.5">
                <button
                  type="button"
                  disabled={isFixing}
                  onClick={() => handleAutoFix(false)}
                  className="btn border border-border bg-bg-secondary hover:border-accent/60 text-text-primary px-3 py-2 text-xs font-semibold rounded-xl gap-1 justify-center transition-all shrink-0"
                >
                  {isFixing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5 text-accent" />}
                  Preview
                </button>
                <button
                  type="button"
                  disabled={isFixing}
                  onClick={() => handleAutoFix(true)}
                  className="btn bp flex-1 min-w-[160px] py-2 text-xs sm:text-sm gap-1.5 justify-center text-center leading-tight"
                >
                  {isFixing ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <Sparkles className="w-3.5 h-3.5 shrink-0" />}
                  <span className="break-words">{isFixing ? fixStatus || 'Fixing...' : `Auto-Fix & Download ${extLabel}`}</span>
                </button>
              </div>

              {fixed && (
                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-bold text-emerald-800 dark:text-emerald-200">
                      Ready · {fixed.format === 'png' ? 'PNG' : `${fixed.quality}% ${FORMAT_LABELS[fixed.format]}`}
                    </span>
                    <span className="ml-1.5 font-mono text-emerald-900/85 dark:text-emerald-100/80">
                      {fixed.kb.toFixed(1)} KB · {fixed.width}×{fixed.height}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => triggerDownload(fixed.file)}
                    className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-300 hover:underline shrink-0"
                  >
                    <Download className="w-3 h-3" /> Save again
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Checklist Panel */}
          <div id="gov-report-panel" className="scroll-mt-14 lg:col-span-7 space-y-2.5 min-w-0">
            {displayReport && (
              <>
                <div className={`rounded-xl border px-3 sm:px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${bannerTone(displayReport.overallStatus)}`}>
                  <div className="min-w-0">
                    <div className="text-[10px] sm:text-[10.5px] font-bold uppercase tracking-wider opacity-80">
                      {previewTab === 'fixed' && fixed
                        ? 'Auto-Fixed File Report'
                        : `${activePreset?.shortName ?? 'Custom'} ${kind === 'photo' ? 'Photo' : kind === 'signature' ? 'Signature' : 'Document'} Report`}
                    </div>
                    <h3 className="text-sm sm:text-base font-extrabold leading-tight">
                      {displayReport.overallStatus === 'pass'
                        ? 'Ready to Upload!'
                        : displayReport.overallStatus === 'warn'
                          ? 'Almost Ready — Check Highlighted Item'
                          : 'Not Compliant — Click Auto-Fix'}
                    </h3>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xl font-black font-mono leading-none">{displayReport.score}%</div>
                    <div className="text-[10px] font-semibold opacity-80">Score</div>
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-surface divide-y divide-border overflow-hidden shadow-xs">
                  {displayReport.checks.map((c) => (
                    <div key={c.id} className="px-2.5 sm:px-3 py-2 sm:py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                          <span className="text-xs sm:text-sm font-bold text-text-primary">{c.label}</span>
                          {statusBadge(c.status)}
                        </div>
                        <div className="text-[10.5px] sm:text-[11px] text-text-secondary break-words leading-snug">
                          <span className="font-semibold">Req:</span> {c.expected} · <span className="text-text-muted">{c.tip}</span>
                        </div>
                      </div>
                      <div className="sm:text-right shrink-0">
                        <div className="text-[10.5px] sm:text-[11px] font-mono font-bold text-text-primary bg-bg-secondary border border-border px-2 py-0.5 rounded-md inline-block max-w-full break-all">
                          {c.actual}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {/* Quick cross-links */}
            <div className="rounded-xl border border-border bg-surface px-2.5 sm:px-3 py-2.5 flex flex-wrap items-center gap-2">
              <span className="text-[10.5px] font-bold text-text-secondary uppercase tracking-wider shrink-0">More tools:</span>
              <div className="flex flex-wrap gap-1.5">
                {RELATED_LINKS.map((link) => (
                  <Link
                    key={link.href}
                    to={link.href}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-bg-secondary hover:border-accent/60 px-2.5 py-1 text-[11px] font-semibold text-text-primary transition-colors"
                  >
                    {link.label} <ArrowRight className="w-3 h-3 text-accent" />
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
