import React, { useRef, useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Upload,
  Camera,
  ChevronDown,
  Loader2,
  X,
  Check,
  AlertCircle,
  RefreshCw,
  RotateCcw,
  Home,
  ArrowLeft,
  Menu,
  Grid3X3,
  Image as ImageIcon,
  FileText,
} from 'lucide-react';
import studioSampleWomanUrl from '../assets/images/studio_sample_woman_1796736967347.jpg';
import studioSampleManUrl from '../assets/images/studio_sample_man_1796736968747.jpg';

export interface LandingPresetOption {
  id: string;
  name: string;
  landingLabel?: string;
  width: number;
  height: number;
}

export interface StudioStepMeta {
  id: 1 | 2 | 3 | 4 | 5;
  label: string;
  shortLabel: string;
}

export const STUDIO_STEPS: StudioStepMeta[] = [
  { id: 1, label: '1. Crop', shortLabel: 'Crop' },
  { id: 2, label: '2. Background', shortLabel: 'BG' },
  { id: 3, label: '3. Touchup', shortLabel: 'Touchup' },
  { id: 4, label: '4. Suit', shortLabel: 'Suit' },
  { id: 5, label: '5. Print', shortLabel: 'Print' },
];

interface StudioSampleItem {
  id: string;
  title: string;
  fileName: string;
  src: string;
}

const STUDIO_SAMPLES: StudioSampleItem[] = [
  {
    id: 'sample-1',
    title: 'Studio Sample 1',
    fileName: 'studio-sample-1.jpg',
    src: studioSampleWomanUrl,
  },
  {
    id: 'sample-2',
    title: 'Studio Sample 2',
    fileName: 'studio-sample-2.jpg',
    src: studioSampleManUrl,
  },
];

export function isSupportedPassportImageFile(file: File): boolean {
  if (file.type && file.type.toLowerCase().startsWith('image/')) return true;
  return /\.(jpg|jpeg|jfif|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name);
}

interface LoveyoutoolsHeaderProps {
  mode: 'landing' | 'editor' | 'after';
  activeStep?: 1 | 2 | 3 | 4 | 5;
  onSelectStep?: (stepId: 1 | 2 | 3 | 4 | 5) => void;
  onTriggerUpload: () => void;
  onStartOver?: () => void;
}

export function LoveyoutoolsHeader({
  mode,
  activeStep = 1,
  onSelectStep,
  onTriggerUpload,
  onStartOver,
}: LoveyoutoolsHeaderProps) {
  const [copiedShare, setCopiedShare] = useState(false);
  const [isNavOpen, setIsNavOpen] = useState(false);
  const navMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isNavOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (navMenuRef.current && !navMenuRef.current.contains(event.target as Node)) {
        setIsNavOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isNavOpen]);

  const shareUrl =
    typeof window !== 'undefined'
      ? window.location.href
      : 'https://loveyoutools.in/passport-photo-maker';
  const shareText = 'Create studio passport photos online in seconds on Loveyoutools';
  const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(`${shareText} - ${shareUrl}`)}`;
  const facebookUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`;
  const xShareUrl = `https://twitter.com/intent/tweet?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`;

  const handleInstagramOrCopyShare = async () => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'Loveyoutools Passport Photo Maker',
          text: shareText,
          url: shareUrl,
        });
        return;
      }
    } catch {
      // Fallback to clipboard copy
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      // Ignore clipboard restriction
    }
  };

  return (
    <header className="sticky top-0 z-40 bg-white border-b border-slate-200/90">
      <div className="max-w-[1200px] mx-auto px-2.5 sm:px-5 h-12 sm:h-[52px] flex items-center justify-between gap-2">
        {/* Left: Back to Home + Brand + Menu */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <Link
            to="/"
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 hover:bg-slate-100 text-slate-700 hover:text-[#0F172A] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            title="Back to Loveyoutools Homepage"
            aria-label="Back to Homepage"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="hidden sm:inline">Home</span>
          </Link>

          <Link
            to="/"
            className="inline-flex items-center gap-1.5 shrink-0 group focus:outline-none"
            aria-label="Loveyoutools Home"
          >
            <svg
              viewBox="0 0 40 32"
              className="w-7 h-6 shrink-0 transition-transform duration-200 group-hover:scale-105"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M12.5 3.5H23.5L26 7H32.5C34.7091 7 36.5 8.79086 36.5 11V24.5C36.5 26.7091 34.7091 28.5 32.5 28.5H7.5C5.29086 28.5 3.5 26.7091 3.5 24.5V11C3.5 8.79086 5.29086 7 7.5 7H10L12.5 3.5Z"
                stroke="#0F172A"
                strokeWidth="2.8"
                strokeLinejoin="round"
              />
              <circle cx="20" cy="17.5" r="5.2" stroke="#F97316" strokeWidth="2.8" />
            </svg>
            <span className="text-[17px] sm:text-[19px] font-extrabold tracking-[-0.03em] leading-none">
              <span className="text-[#0F172A]">Loveyou</span>
              <span className="text-[#F97316]">tools</span>
            </span>
          </Link>

          {/* Compact Navigation Menu Dropdown */}
          <div className="relative" ref={navMenuRef}>
            <button
              type="button"
              onClick={() => setIsNavOpen((prev) => !prev)}
              aria-expanded={isNavOpen}
              aria-label="Open navigation menu"
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Menu className="w-3.5 h-3.5 text-slate-600 shrink-0" />
              <span className="hidden md:inline">Menu</span>
              <ChevronDown className={`w-3 h-3 text-slate-400 transition-transform ${isNavOpen ? 'rotate-180' : ''}`} />
            </button>

            {isNavOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-52 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-50">
                <Link
                  to="/"
                  onClick={() => setIsNavOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-orange-50/70 hover:text-[#EA580C] transition-colors"
                >
                  <Home className="w-3.5 h-3.5 text-[#F97316]" />
                  <span>Go to Homepage</span>
                </Link>
                <Link
                  to="/?c=all"
                  onClick={() => setIsNavOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  <Grid3X3 className="w-3.5 h-3.5 text-slate-500" />
                  <span>All Loveyoutools</span>
                </Link>
                <Link
                  to="/image-tools"
                  onClick={() => setIsNavOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-slate-500" />
                  <span>Image Tools</span>
                </Link>
                <Link
                  to="/pdf-tools"
                  onClick={() => setIsNavOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-500" />
                  <span>PDF Tools</span>
                </Link>
                {mode === 'editor' && onStartOver && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsNavOpen(false);
                      onStartOver();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 border-t border-slate-100 mt-1 pt-2 text-left cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                    <span>Passport Start Screen</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Center 5-Step Progress Tabs on Desktop in Editor Mode */}
        {mode === 'editor' && onSelectStep && (
          <nav
            aria-label="Passport photo five quick steps"
            className="hidden lg:flex items-center gap-0.5 bg-slate-100/80 border border-slate-200/80 p-0.5 rounded-lg"
          >
            {STUDIO_STEPS.map((st) => {
              const isCurrent = activeStep === st.id;
              const isCompleted = activeStep > st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onSelectStep(st.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all whitespace-nowrap flex items-center gap-1 cursor-pointer ${
                    isCurrent
                      ? 'bg-white text-[#EA580C] shadow-xs border border-slate-200/80'
                      : isCompleted
                        ? 'text-slate-800 hover:bg-white/60'
                        : 'text-slate-500 hover:text-slate-800 hover:bg-white/50'
                  }`}
                >
                  <span
                    className={`w-3.5 h-3.5 rounded text-[9px] font-bold flex items-center justify-center shrink-0 ${
                      isCurrent
                        ? 'bg-[#F97316] text-white'
                        : isCompleted
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-slate-200/80 text-slate-600'
                    }`}
                  >
                    {isCompleted ? <Check className="w-2.5 h-2.5" strokeWidth={3} /> : st.id}
                  </span>
                  <span>{st.shortLabel}</span>
                </button>
              );
            })}
          </nav>
        )}

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          {mode !== 'editor' ? (
            <div className="hidden min-[460px]:flex items-center gap-1">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Share on WhatsApp"
                title="Share on WhatsApp"
                className="w-8 h-8 rounded-lg bg-[#EAF9EE] hover:bg-[#D5F3DD] text-[#16A34A] flex items-center justify-center transition-colors"
              >
                <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21" />
                  <path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" />
                </svg>
              </a>

              <a
                href={facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Share on Facebook"
                title="Share on Facebook"
                className="w-8 h-8 rounded-lg bg-[#EDF3FF] hover:bg-[#DCE7FE] text-[#2563EB] flex items-center justify-center transition-colors"
              >
                <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
                </svg>
              </a>

              <a
                href={xShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Share on X"
                title="Share on X"
                className="w-8 h-8 rounded-lg bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0F172A] flex items-center justify-center transition-colors"
              >
                <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="currentColor" aria-hidden="true">
                  <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                </svg>
              </a>

              <button
                type="button"
                onClick={() => void handleInstagramOrCopyShare()}
                aria-label={copiedShare ? 'Link copied' : 'Share or copy link'}
                title={copiedShare ? 'Link copied!' : 'Share or copy link'}
                className="w-8 h-8 rounded-lg bg-[#FDF2F8] hover:bg-[#FCE7F3] text-[#DB2777] flex items-center justify-center transition-colors cursor-pointer"
              >
                {copiedShare ? (
                  <Check className="w-4 h-4 text-[#16A34A]" />
                ) : (
                  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                    <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
                  </svg>
                )}
              </button>

              <div className="w-px h-5 bg-slate-200 mx-0.5" aria-hidden="true" />
            </div>
          ) : (
            onStartOver && (
              <button
                type="button"
                onClick={onStartOver}
                className="inline-flex items-center justify-center gap-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold text-xs px-2.5 py-1.5 rounded-lg transition-colors whitespace-nowrap cursor-pointer min-h-[34px]"
                title="Return to upload screen"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            )
          )}

          <button
            type="button"
            onClick={onTriggerUpload}
            className="inline-flex items-center justify-center gap-1.5 bg-[#F97316] hover:bg-[#EA580C] active:bg-[#C2410C] text-white font-semibold text-xs px-3 py-1.5 rounded-lg shadow-xs transition-colors whitespace-nowrap cursor-pointer min-h-[34px]"
          >
            <Upload className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
            <span>{mode === 'editor' ? 'New Photo' : 'Upload Photo'}</span>
          </button>
        </div>
      </div>

      {/* Mobile & Tablet 5-Step Strip in Editor Mode */}
      {mode === 'editor' && onSelectStep && (
        <nav
          aria-label="Passport photo steps"
          className="lg:hidden border-t border-slate-100 bg-slate-50/80 px-2.5 py-1.5 flex items-center gap-1 overflow-x-auto no-scrollbar"
        >
          {STUDIO_STEPS.map((st) => {
            const isCurrent = activeStep === st.id;
            const isCompleted = activeStep > st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => onSelectStep(st.id)}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-all whitespace-nowrap flex items-center gap-1 shrink-0 cursor-pointer ${
                  isCurrent
                    ? 'bg-white text-[#EA580C] shadow-xs border border-[#F97316]/40'
                    : isCompleted
                      ? 'bg-white/80 text-slate-800 border border-slate-200/80'
                      : 'text-slate-500 border border-transparent hover:bg-white/60'
                }`}
              >
                <span
                  className={`w-3.5 h-3.5 rounded text-[9px] font-bold flex items-center justify-center shrink-0 ${
                    isCurrent
                      ? 'bg-[#F97316] text-white'
                      : isCompleted
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {isCompleted ? <Check className="w-2.5 h-2.5" strokeWidth={3} /> : st.id}
                </span>
                <span>{st.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      )}
    </header>
  );
}

interface PassportPhotoLandingProps {
  presets: LandingPresetOption[];
  selectedPreset: LandingPresetOption;
  onSelectPreset: (preset: LandingPresetOption) => void;
  onUploadFile: (file: File) => void;
}

export default function PassportPhotoLanding({
  presets,
  selectedPreset,
  onSelectPreset,
  onUploadFile,
}: PassportPhotoLandingProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [loadingSampleId, setLoadingSampleId] = useState<string | null>(null);

  // Interactive Webcam Modal State
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isCameraStarting, setIsCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCameraStream = useCallback(
    async (mode: 'user' | 'environment') => {
      stopCameraStream();
      setCameraError(null);
      setIsCameraStarting(true);

      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        setIsCameraStarting(false);
        setCameraError('Live webcam preview is not supported in this browser. Use device camera upload below.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: mode,
            width: { ideal: 1280 },
            height: { ideal: 1280 },
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch {
        setCameraError(
          'Camera access was blocked or unavailable. You can still take/select a photo using your device camera below.'
        );
      } finally {
        setIsCameraStarting(false);
      }
    },
    [stopCameraStream]
  );

  useEffect(() => {
    if (isCameraOpen) {
      void startCameraStream(facingMode);
    } else {
      stopCameraStream();
    }
    return () => {
      stopCameraStream();
    };
  }, [isCameraOpen, facingMode, startCameraStream, stopCameraStream]);

  const handlePickedFile = (file: File | null | undefined) => {
    if (!file) return;
    if (!isSupportedPassportImageFile(file)) {
      setUploadError('Please select a valid portrait image (JPG, PNG, or WebP).');
      return;
    }
    setUploadError(null);
    onUploadFile(file);
  };

  const handleCaptureCameraFrame = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (facingMode === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const capturedFile = new File([blob], `camera-passport-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        stopCameraStream();
        setIsCameraOpen(false);
        handlePickedFile(capturedFile);
      },
      'image/jpeg',
      0.95
    );
  };

  const handleSelectSample = async (sample: StudioSampleItem) => {
    if (loadingSampleId) return;
    setUploadError(null);
    setLoadingSampleId(sample.id);
    try {
      const response = await fetch(sample.src);
      if (!response.ok) throw new Error('Failed to load sample portrait');
      const blob = await response.blob();
      const file = new File([blob], sample.fileName, {
        type: blob.type || 'image/jpeg',
      });
      onUploadFile(file);
    } catch {
      setUploadError('Could not load the sample portrait. Please upload a photo from your device.');
    } finally {
      setLoadingSampleId(null);
    }
  };

  const dimensionLabel =
    selectedPreset.id === 'free'
      ? 'Free aspect'
      : selectedPreset.id === 'usa'
        ? '51 × 51 mm (2×2 in)'
        : `${selectedPreset.width} × ${selectedPreset.height} mm`;

  return (
    <div className="bg-[#F8FAFC] text-[#0F172A] min-h-[100dvh] flex flex-col">
      {/* Hidden File & Device Camera Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handlePickedFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="user"
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          if (picked) {
            stopCameraStream();
            setIsCameraOpen(false);
            handlePickedFile(picked);
          }
          e.target.value = '';
        }}
      />

      <LoveyoutoolsHeader
        mode="landing"
        onTriggerUpload={() => fileInputRef.current?.click()}
      />

      {/* Compact Studio Two-Column Workspace */}
      <section className="flex-1 w-full">
        <div className="max-w-[1040px] mx-auto px-3 sm:px-5 py-4 sm:py-6 lg:py-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
            {/* Left Column: Compact Headline + Photo Size Card */}
            <div className="lg:col-span-5 space-y-3.5">
              <h1 className="text-2xl sm:text-[28px] font-extrabold text-[#0F172A] tracking-[-0.025em] leading-[1.15]">
                Studio passport photos
                <br />
                in five quick steps.
              </h1>

              <div className="bg-white border border-slate-200/90 rounded-xl p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label htmlFor="passport-size-select" className="text-xs sm:text-sm font-bold text-slate-900">
                    Photo Size
                  </label>
                  <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                    {dimensionLabel}
                  </span>
                </div>

                <div className="relative">
                  <select
                    id="passport-size-select"
                    value={selectedPreset.id}
                    onChange={(e) => {
                      const nextPreset = presets.find((p) => p.id === e.target.value);
                      if (nextPreset) onSelectPreset(nextPreset);
                    }}
                    className="w-full appearance-none bg-slate-50/70 hover:bg-slate-50 border border-slate-200 focus:border-[#F97316] focus:ring-2 focus:ring-[#F97316]/15 focus:bg-white rounded-lg pl-3 pr-9 py-2 text-xs sm:text-sm font-medium text-slate-800 outline-none transition-all cursor-pointer min-h-[38px]"
                  >
                    {presets.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.landingLabel || preset.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="w-4 h-4 text-slate-500 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </div>

            {/* Right Column: Compact Upload Dropzone Card + Try a Sample */}
            <div className="lg:col-span-7">
              <div className="bg-white border border-slate-200/90 rounded-xl p-3.5 sm:p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                {/* Dashed Dropzone */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    handlePickedFile(e.dataTransfer.files?.[0]);
                  }}
                  className={`border-[1.5px] border-dashed rounded-lg px-4 py-5 sm:py-6 flex flex-col items-center justify-center text-center transition-colors ${
                    isDragging
                      ? 'border-[#F97316] bg-orange-50/40'
                      : 'border-slate-300 bg-white hover:border-slate-400/80'
                  }`}
                >
                  <div className="w-9 h-9 rounded-lg bg-orange-50 text-[#F97316] flex items-center justify-center mb-2.5">
                    <Upload className="w-4 h-4" strokeWidth={2} />
                  </div>

                  <h2 className="text-[15px] sm:text-base font-bold text-slate-900 mb-3 tracking-tight">
                    {isDragging ? 'Drop photo to open' : 'Upload portrait photo'}
                  </h2>

                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-1.5 bg-[#F97316] hover:bg-[#EA580C] active:bg-[#C2410C] text-white font-semibold text-xs sm:text-sm px-3.5 py-2 rounded-lg shadow-xs transition-colors min-h-[36px] cursor-pointer whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
                      <span>Choose Photo</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsCameraOpen(true)}
                      className="inline-flex items-center justify-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 hover:border-slate-300 font-semibold text-xs sm:text-sm px-3.5 py-2 rounded-lg transition-colors min-h-[36px] cursor-pointer whitespace-nowrap"
                    >
                      <Camera className="w-3.5 h-3.5 shrink-0 text-slate-600" strokeWidth={2} />
                      <span>Camera</span>
                    </button>
                  </div>

                  {uploadError && (
                    <div className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{uploadError}</span>
                    </div>
                  )}
                </div>

                {/* Hairline Divider */}
                <div className="border-t border-slate-100 my-3.5" />

                {/* Try a Sample */}
                <div>
                  <p className="text-[11px] font-semibold text-slate-600 mb-2">Try a sample</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {STUDIO_SAMPLES.map((sample) => (
                      <button
                        key={sample.id}
                        type="button"
                        disabled={loadingSampleId !== null}
                        onClick={() => void handleSelectSample(sample)}
                        className="group flex items-center gap-2.5 p-2 rounded-lg border border-slate-200 bg-white hover:border-[#F97316]/60 hover:bg-orange-50/20 transition-all text-left disabled:opacity-60 cursor-pointer"
                      >
                        <div className="w-10 h-10 rounded-md overflow-hidden bg-slate-100 shrink-0 border border-slate-200/80">
                          <img
                            src={sample.src}
                            alt={sample.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover object-top"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-slate-900 group-hover:text-[#EA580C] transition-colors truncate">
                            {sample.title}
                          </div>
                          <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1">
                            {loadingSampleId === sample.id ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin text-[#F97316]" />
                                <span>Opening...</span>
                              </>
                            ) : (
                              <span>Open →</span>
                            )}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Live Camera Capture Modal */}
      {isCameraOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3"
          role="dialog"
          aria-modal="true"
          aria-label="Capture portrait photo"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-sm overflow-hidden shadow-2xl">
            <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#F97316]" />
                <h3 className="text-xs sm:text-sm font-bold text-slate-900">Take Portrait Photo</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCameraOpen(false)}
                className="p-1 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                aria-label="Close camera"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 space-y-3">
              <div className="relative aspect-square bg-slate-900 rounded-lg overflow-hidden flex items-center justify-center">
                {cameraError ? (
                  <div className="p-5 text-center space-y-2.5">
                    <AlertCircle className="w-7 h-7 text-orange-400 mx-auto" />
                    <p className="text-xs text-slate-200 leading-relaxed">{cameraError}</p>
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold px-3.5 py-2 rounded-lg cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Open Device Camera</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className={`w-full h-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''}`}
                    />
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="w-[54%] h-[68%] rounded-full border border-dashed border-white/60 shadow-[0_0_0_9999px_rgba(15,23,42,0.22)]" />
                    </div>
                    {isCameraStarting && (
                      <div className="absolute inset-0 bg-slate-900/75 flex flex-col items-center justify-center gap-2 text-white text-xs">
                        <Loader2 className="w-5 h-5 animate-spin text-[#F97316]" />
                        <span>Starting camera...</span>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'))
                  }
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Flip</span>
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload</span>
                  </button>

                  {!cameraError && (
                    <button
                      type="button"
                      disabled={isCameraStarting}
                      onClick={handleCaptureCameraFrame}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Capture</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
