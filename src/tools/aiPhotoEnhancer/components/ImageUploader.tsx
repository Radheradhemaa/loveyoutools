import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Upload, Image as ImageIcon, ClipboardPaste, Trash2, RefreshCw, AlertCircle } from 'lucide-react';
import type { UploadedPhotoMeta } from '../types';
import { formatBytes } from '../utils/imageValidation';

interface ImageUploaderProps {
  photo: UploadedPhotoMeta | null;
  error: string | null;
  isBusy: boolean;
  onSelectFile: (file: File) => void;
  onRemove: () => void;
}

export default function ImageUploader({
  photo,
  error,
  isBusy,
  onSelectFile,
  onRemove,
}: ImageUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = useCallback(
    (files: FileList | null) => {
      if (!files || files.length === 0) return;
      onSelectFile(files[0]);
      if (inputRef.current) inputRef.current.value = '';
    },
    [onSelectFile]
  );

  // Global clipboard paste support (Ctrl+V / Cmd+V)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isBusy) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            onSelectFile(blob);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [isBusy, onSelectFile]);

  const handlePasteButton = async () => {
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      inputRef.current?.click();
      return;
    }
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const ext = imgType.split('/')[1] || 'png';
          const file = new File([blob], `pasted-photo.${ext}`, { type: imgType });
          onSelectFile(file);
          return;
        }
      }
    } catch {
      // Clipboard API permission denied or unsupported — prompt file picker cleanly
      inputRef.current?.click();
    }
  };

  if (photo) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-slate-200">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 shrink-0">
            <img
              src={photo.objectUrl}
              alt={`Uploaded preview of ${photo.name}`}
              className="w-full h-full object-cover"
              referrerPolicy="no-referrer"
            />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 truncate max-w-[260px] sm:max-w-[360px]">
              {photo.name}
            </p>
            <p className="text-xs text-slate-500 tabular-nums font-mono">
              {photo.width} × {photo.height} px
              <span aria-hidden="true" className="mx-1.5">·</span>
              {formatBytes(photo.fileSizeBytes)}
              <span aria-hidden="true" className="mx-1.5">·</span>
              {photo.mimeType.replace('image/', '').toUpperCase()}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/jpg,image/png,image/webp"
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
            disabled={isBusy}
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8501a]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Replace
          </button>
          <button
            type="button"
            onClick={onRemove}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-600 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Remove
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload a photo by dragging and dropping or browsing files"
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        className={`relative rounded-2xl border-2 border-dashed px-6 py-14 sm:py-20 text-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8501a] focus-visible:ring-offset-2 ${
          isDragging
            ? 'border-[#e8501a] bg-orange-50/60'
            : 'border-slate-300 bg-slate-50/70 hover:border-slate-400 hover:bg-slate-50'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/jpg,image/png,image/webp"
          className="hidden"
          onChange={(e) => handleFiles(e.target.files)}
        />

        <div className="mx-auto w-14 h-14 rounded-2xl bg-white shadow-sm flex items-center justify-center text-[#e8501a] mb-5">
          {isDragging ? <ImageIcon className="w-7 h-7" /> : <Upload className="w-7 h-7" />}
        </div>

        <h2 className="text-lg sm:text-xl font-semibold text-slate-900 mb-2">
          Drop your photograph here
        </h2>
        <p className="text-sm text-slate-600 max-w-md mx-auto mb-6">
          Supports JPG, JPEG, PNG, and WEBP up to 35 MB. Files stay strictly on your device.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <span className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#e8501a] hover:bg-[#c94015] rounded-xl shadow-sm transition-colors whitespace-nowrap">
            <Upload className="w-4 h-4" />
            Browse files
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void handlePasteButton();
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8501a]"
          >
            <ClipboardPaste className="w-4 h-4" />
            Paste image
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
