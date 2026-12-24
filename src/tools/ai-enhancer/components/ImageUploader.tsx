import React, { useRef, useState } from 'react';
import { Upload, ShieldCheck, ClipboardPaste, AlertCircle } from 'lucide-react';

interface ImageUploaderProps {
  onSelectFile: (file: File) => void;
  error: string | null;
  disabled?: boolean;
}

export default function ImageUploader({ onSelectFile, error, disabled }: ImageUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled) return;
    const file = e.dataTransfer?.files?.[0];
    if (file) onSelectFile(file);
  };

  const handlePasteClick = async () => {
    if (disabled || !navigator.clipboard?.read) return;
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const ext = imgType.includes('png') ? 'png' : imgType.includes('webp') ? 'webp' : 'jpg';
          onSelectFile(new File([blob], `pasted-photo.${ext}`, { type: imgType }));
          return;
        }
      }
    } catch {
      // Clipboard API requires permission or user can press Ctrl+V
    }
  };

  return (
    <div className="max-w-2xl mx-auto py-4 sm:py-6 px-2 space-y-4">
      <div className="text-center space-y-1.5">
        <h2 className="text-xl sm:text-2xl font-bold text-text-primary tracking-tight">
          AI Photo Enhancer
        </h2>
        <p className="text-xs sm:text-sm text-text-secondary max-w-lg mx-auto">
          Enhance blurry photos, restore faces and upscale images to professional high resolution.
        </p>
      </div>

      <div
        role="button"
        tabIndex={0}
        onClick={() => !disabled && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`relative rounded-2xl border-2 border-dashed p-6 sm:p-10 text-center transition-colors cursor-pointer ${
          isDragging
            ? 'border-accent bg-accent/10'
            : 'border-border bg-bg-secondary/40 hover:border-accent/60 hover:bg-bg-secondary/70'
        } ${disabled ? 'opacity-60 pointer-events-none' : ''}`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
          className="hidden"
          onClick={(e) => {
            (e.target as HTMLInputElement).value = '';
          }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onSelectFile(file);
          }}
        />

        <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-accent/10 text-accent flex items-center justify-center">
          <Upload className="w-7 h-7" />
        </div>
        <p className="text-sm sm:text-base font-bold text-text-primary mb-1">
          Drop your photo here or click to browse
        </p>
        <p className="text-xs text-text-muted mb-4">
          Supports JPG, JPEG, PNG, WEBP · Paste anytime with Ctrl+V · Output 2440 × 2578 px
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors">
            <Upload className="w-4 h-4" /> Browse Photo
          </span>
          {typeof navigator !== 'undefined' && typeof navigator.clipboard?.read === 'function' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void handlePasteClick();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-border bg-surface hover:bg-bg-secondary text-text-primary text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
            >
              <ClipboardPaste className="w-4 h-4" /> Paste Image
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
        {[
          { label: 'Real-ESRGAN 4×', sub: 'Local ONNX SR' },
          { label: 'Face Restore', sub: 'RestoreFormer++ / GFPGAN' },
          { label: '2440 × 2578 px', sub: 'Exact Export Size' },
          { label: 'WebGPU / WASM', sub: 'No API or Keys' },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-border bg-surface px-2.5 py-2 shadow-xs"
          >
            <p className="text-[11px] font-bold text-text-primary truncate">{item.label}</p>
            <p className="text-[10px] text-text-muted truncate">{item.sub}</p>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2 rounded-xl border border-border bg-surface/80 px-3.5 py-2.5 text-[11px] sm:text-xs text-text-secondary">
        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
        <span>
          Your photos are processed directly on your device. We do not upload or store your personal photographs on our servers.
        </span>
      </div>
    </div>
  );
}
