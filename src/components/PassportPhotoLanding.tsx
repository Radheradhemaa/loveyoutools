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

interface SonuPixHeaderProps {
  mode: 'landing' | 'editor' | 'after';
  activeStep?: 1 | 2 | 3 | 4 | 5;
  onSelectStep?: (stepId: 1 | 2 | 3 | 4 | 5) => void;
  onTriggerUpload: () => void;
  onStartOver?: () => void;
}

export function SonuPixHeader({
  mode,
  activeStep = 1,
  onSelectStep,
  onTriggerUpload,
  onStartOver,
}: SonuPixHeaderProps) {
  const [copiedShare, setCopiedShare] = useState(false);

  const shareUrl =
    typeof window !== 'undefined'
      ? window.location.href
      : 'https://loveyoutools.in/passport-photo-maker';
  const shareText = 'Create studio passport photos online in seconds';
  const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(`${shareText} - ${shareUrl}`)}`;
  const facebookUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`;
  const xShareUrl = `https://twitter.com/intent/tweet?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`;

  const handleInstagramOrCopyShare = async () => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'SonuPix Passport Photo Maker',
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
      <div className="max-w-[1280px] mx-auto px-3 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
        {/* SonuPix Brand Logo */}
        <div className="flex items-center gap-3 shrink-0">
          {mode === 'editor' && onStartOver ? (
            <button
              type="button"
              onClick={onStartOver}
              className="inline-flex items-center gap-2 shrink-0 group focus:outline-none cursor-pointer"
              title="Back to Upload Screen"
              aria-label="SonuPix Upload Home"
            >
              <svg
                viewBox="0 0 40 32"
                className="w-8 h-7 shrink-0 transition-transform duration-200 group-hover:scale-105"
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
                <path
                  d="M23.2 14.3C22.6 13.1 21.3 12.4 19.6 12.4C17.4 12.4 15.9 13.5 15.9 15.1C15.9 16.7 17.3 17.3 19.7 17.8C22 18.3 23.6 19.1 23.6 21C23.6 23 21.8 24.3 19.3 24.3C17.2 24.3 15.6 23.4 14.9 21.9"
                  stroke="#0F172A"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
              </svg>
              <span className="text-[20px] sm:text-[23px] font-extrabold tracking-[-0.03em] leading-none">
                <span className="text-[#0F172A]">Sonu</span>
                <span className="text-[#F97316]">Pix</span>
              </span>
            </button>
          ) : (
            <Link
              to="/"
              className="inline-flex items-center gap-2 shrink-0 group focus:outline-none"
              aria-label="SonuPix Home"
            >
              <svg
                viewBox="0 0 40 32"
                className="w-8 h-7 shrink-0 transition-transform duration-200 group-hover:scale-105"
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
                <path
                  d="M23.2 14.3C22.6 13.1 21.3 12.4 19.6 12.4C17.4 12.4 15.9 13.5 15.9 15.1C15.9 16.7 17.3 17.3 19.7 17.8C22 18.3 23.6 19.1 23.6 21C23.6 23 21.8 24.3 19.3 24.3C17.2 24.3 15.6 23.4 14.9 21.9"
                  stroke="#0F172A"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
              </svg>
              <span className="text-[20px] sm:text-[23px] font-extrabold tracking-[-0.03em] leading-none">
                <span className="text-[#0F172A]">Sonu</span>
                <span className="text-[#F97316]">Pix</span>
              </span>
            </Link>
          )}
        </div>

        {/* Center 5-Step Progress Tabs on Desktop in Editor Mode */}
        {mode === 'editor' && onSelectStep && (
          <nav
            aria-label="Passport photo five quick steps"
            className="hidden lg:flex items-center gap-1 bg-slate-100/80 border border-slate-200/80 p-1 rounded-xl"
          >
            {STUDIO_STEPS.map((st) => {
              const isCurrent = activeStep === st.id;
              const isCompleted = activeStep > st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onSelectStep(st.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                    isCurrent
                      ? 'bg-white text-[#EA580C] shadow-xs border border-slate-200/80'
                      : isCompleted
                        ? 'text-slate-800 hover:bg-white/60'
                        : 'text-slate-500 hover:text-slate-800 hover:bg-white/50'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-md text-[10px] font-bold flex items-center justify-center shrink-0 ${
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
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {mode !== 'editor' ? (
            <div className="hidden min-[440px]:flex items-center gap-1.5 sm:gap-2">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Share on WhatsApp"
                title="Share on WhatsApp"
                className="w-9 h-9 rounded-lg bg-[#EAF9EE] hover:bg-[#D5F3DD] text-[#16A34A] flex items-center justify-center transition-colors"
              >
                <svg viewBox="0 0 24 24" className="w-[17px] h-[17px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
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
                className="w-9 h-9 rounded-lg bg-[#EDF3FF] hover:bg-[#DCE7FE] text-[#2563EB] flex items-center justify-center transition-colors"
              >
                <svg viewBox="0 0 24 24" className="w-[17px] h-[17px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
                </svg>
              </a>

              <a
                href={xShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Share on X"
                title="Share on X"
                className="w-9 h-9 rounded-lg bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0F172A] flex items-center justify-center transition-colors"
              >
                <svg viewBox="0 0 24 24" className="w-[15px] h-[15px]" fill="currentColor" aria-hidden="true">
                  <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                </svg>
              </a>

              <button
                type="button"
                onClick={() => void handleInstagramOrCopyShare()}
                aria-label={copiedShare ? 'Link copied' : 'Share or copy link'}
                title={copiedShare ? 'Link copied!' : 'Share or copy link'}
                className="w-9 h-9 rounded-lg bg-[#FDF2F8] hover:bg-[#FCE7F3] text-[#DB2777] flex items-center justify-center transition-colors cursor-pointer"
              >
                {copiedShare ? (
                  <Check className="w-[17px] h-[17px] text-[#16A34A]" />
                ) : (
                  <svg viewBox="0 0 24 24" className="w-[17px] h-[17px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                    <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
                  </svg>
                )}
              </button>

              <div className="w-px h-6 bg-slate-200 mx-1" aria-hidden="true" />
            </div>
          ) : (
            onStartOver && (
              <button
                type="button"
                onClick={onStartOver}
                className="inline-flex items-center justify-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold text-xs sm:text-sm px-3 py-2 rounded-lg transition-colors whitespace-nowrap cursor-pointer min-h-[38px]"
                title="Return to landing screen"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden sm:inline">Start Over</span>
                <span className="sm:hidden">Reset</span>
              </button>
            )
          )}

          <button
            type="button"
            onClick={onTriggerUpload}
            className="inline-flex items-center justify-center gap-2 bg-[#F97316] hover:bg-[#EA580C] active:bg-[#C2410C] text-white font-semibold text-xs sm:text-sm px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-lg shadow-xs transition-colors whitespace-nowrap cursor-pointer min-h-[38px] sm:min-h-[40px]"
          >
            <Upload className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" strokeWidth={2.2} />
            <span>{mode === 'editor' ? 'New Photo' : 'Upload Photo'}</span>
          </button>
        </div>
      </div>

      {/* Mobile & Tablet 5-Step Strip in Editor Mode */}
      {mode === 'editor' && onSelectStep && (
        <nav
          aria-label="Passport photo steps"
          className="lg:hidden border-t border-slate-100 bg-slate-50/80 px-3 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar"
        >
          {STUDIO_STEPS.map((st) => {
            const isCurrent = activeStep === st.id;
            const isCompleted = activeStep > st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => onSelectStep(st.id)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-all whitespace-nowrap flex items-center gap-1.5 shrink-0 cursor-pointer ${
                  isCurrent
                    ? 'bg-white text-[#EA580C] shadow-xs border border-[#F97316]/40'
                    : isCompleted
                      ? 'bg-white/80 text-slate-800 border border-slate-200/80'
                      : 'text-slate-500 border border-transparent hover:bg-white/60'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded text-[10px] font-bold flex items-center justify-center shrink-0 ${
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

      <SonuPixHeader
        mode="landing"
        onTriggerUpload={() => fileInputRef.current?.click()}
      />

      {/* Main Studio Two-Column Workspace */}
      <section className="flex-1 w-full">
        <div className="max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 lg:py-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-10 items-start">
            {/* Left Column: Headline + Photo Size Card */}
            <div className="lg:col-span-5 space-y-5 sm:space-y-6">
              <h1 className="text-[28px] sm:text-[34px] lg:text-[36px] font-extrabold text-[#0F172A] tracking-[-0.025em] leading-[1.15]">
                Studio passport photos
                <br />
                in five quick steps.
              </h1>

              <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <label htmlFor="passport-size-select" className="text-sm font-bold text-slate-900">
                    Photo Size
                  </label>
                  <span className="text-xs font-medium text-slate-500 tabular-nums">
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
                    className="w-full appearance-none bg-slate-50/70 hover:bg-slate-50 border border-slate-200 focus:border-[#F97316] focus:ring-2 focus:ring-[#F97316]/15 focus:bg-white rounded-xl pl-3.5 pr-10 py-2.5 text-sm font-medium text-slate-800 outline-none transition-all cursor-pointer min-h-[44px]"
                  >
                    {presets.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.landingLabel || preset.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="w-4 h-4 text-slate-500 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </div>

            {/* Right Column: Upload Dropzone Card + Try a Sample */}
            <div className="lg:col-span-7">
              <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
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
                  className={`border-[1.5px] border-dashed rounded-xl px-5 py-9 sm:py-11 flex flex-col items-center justify-center text-center transition-colors ${
                    isDragging
                      ? 'border-[#F97316] bg-orange-50/40'
                      : 'border-slate-300 bg-white hover:border-slate-400/80'
                  }`}
                >
                  <div className="w-11 h-11 rounded-xl bg-orange-50 text-[#F97316] flex items-center justify-center mb-3.5">
                    <Upload className="w-5 h-5" strokeWidth={2} />
                  </div>

                  <h2 className="text-[17px] sm:text-lg font-bold text-slate-900 mb-4 tracking-tight">
                    {isDragging ? 'Drop photo to open' : 'Upload portrait photo'}
                  </h2>

                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-2 bg-[#F97316] hover:bg-[#EA580C] active:bg-[#C2410C] text-white font-semibold text-sm px-4 py-2.5 rounded-lg shadow-xs transition-colors min-h-[42px] cursor-pointer whitespace-nowrap"
                    >
                      <Upload className="w-4 h-4 shrink-0" strokeWidth={2.2} />
                      <span>Choose Photo</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsCameraOpen(true)}
                      className="inline-flex items-center justify-center gap-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 hover:border-slate-300 font-semibold text-sm px-4 py-2.5 rounded-lg transition-colors min-h-[42px] cursor-pointer whitespace-nowrap"
                    >
                      <Camera className="w-4 h-4 shrink-0 text-slate-600" strokeWidth={2} />
                      <span>Camera</span>
                    </button>
                  </div>

                  {uploadError && (
                    <div className="mt-4 inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{uploadError}</span>
                    </div>
                  )}
                </div>

                {/* Hairline Divider */}
                <div className="border-t border-slate-100 my-5" />

                {/* Try a Sample */}
                <div>
                  <p className="text-xs font-semibold text-slate-600 mb-3">Try a sample</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {STUDIO_SAMPLES.map((sample) => (
                      <button
                        key={sample.id}
                        type="button"
                        disabled={loadingSampleId !== null}
                        onClick={() => void handleSelectSample(sample)}
                        className="group flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 bg-white hover:border-[#F97316]/60 hover:bg-orange-50/20 transition-all text-left disabled:opacity-60 cursor-pointer"
                      >
                        <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-100 shrink-0 border border-slate-200/80">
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
                          <div className="text-[11px] font-medium text-slate-500 mt-0.5 flex items-center gap-1">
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
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Capture portrait photo"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#F97316]" />
                <h3 className="text-sm font-bold text-slate-900">Take Portrait Photo</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCameraOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                aria-label="Close camera"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="relative aspect-square bg-slate-900 rounded-xl overflow-hidden flex items-center justify-center">
                {cameraError ? (
                  <div className="p-6 text-center space-y-3">
                    <AlertCircle className="w-8 h-8 text-orange-400 mx-auto" />
                    <p className="text-xs text-slate-200 leading-relaxed">{cameraError}</p>
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="inline-flex items-center gap-2 bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold px-4 py-2.5 rounded-lg cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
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
                        <Loader2 className="w-6 h-6 animate-spin text-[#F97316]" />
                        <span>Starting camera...</span>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="flex items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'))
                  }
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Flip</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload</span>
                  </button>

                  {!cameraError && (
                    <button
                      type="button"
                      disabled={isCameraStarting}
                      onClick={handleCaptureCameraFrame}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Capture Photo</span>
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
