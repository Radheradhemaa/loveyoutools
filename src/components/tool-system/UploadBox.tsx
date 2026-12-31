import React, { useRef, useState } from 'react';
import { Upload, File, X, AlertCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface UploadBoxProps {
  onUpload: (file: File | File[]) => void;
  acceptedTypes?: string[];
  multiple?: boolean;
}

export default function UploadBox({ onUpload, acceptedTypes, multiple = false }: UploadBoxProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    
    const selectedFiles = Array.from(files);
    
    // Basic validation
    if (acceptedTypes && acceptedTypes.length > 0) {
      const invalidFiles = selectedFiles.filter(file => {
        const dotIdx = file.name.lastIndexOf('.');
        const extension = dotIdx >= 0 ? `.${file.name.slice(dotIdx + 1).toLowerCase()}` : '';
        const mime = (file.type || '').toLowerCase();
        return !acceptedTypes.some(rawType => {
          const type = rawType.toLowerCase();
          if (type === extension) return true;
          if (type === mime) return true;
          if (type === 'image/jpeg' && (mime === 'image/jpg' || extension === '.jpg' || extension === '.jpeg' || extension === '.jfif')) return true;
          if (type === 'image/png' && extension === '.png') return true;
          if (type === 'image/webp' && extension === '.webp') return true;
          if (type === 'image/gif' && extension === '.gif') return true;

          // Fallback for empty file.type
          if (type === 'application/pdf' && extension === '.pdf') return true;

          if (type.endsWith('/*')) {
            const baseType = type.split('/')[0];
            if (mime.startsWith(`${baseType}/`)) return true;

            // Fallback for empty file.type
            if (baseType === 'image' && /^\.(jpg|jpeg|jfif|png|webp|gif|bmp|svg|avif|heic|heif)$/i.test(extension)) return true;
            if (baseType === 'video' && /^\.(mp4|webm|ogg|mov)$/i.test(extension)) return true;
            if (baseType === 'audio' && /^\.(mp3|wav|ogg|m4a)$/i.test(extension)) return true;
          }
          return false;
        });
      });
      
      if (invalidFiles.length > 0) {
        setError(`Invalid file type. Please upload: ${acceptedTypes.join(', ')}`);
        if (inputRef.current) {
          inputRef.current.value = '';
        }
        return;
      }
    }

    setError(null);
    onUpload(multiple ? selectedFiles : selectedFiles[0]);
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    handleFiles(e.dataTransfer.files);
  };

  const formatSupportedLabel = () => {
    if (!acceptedTypes || acceptedTypes.length === 0) return 'All files supported';
    const mapped = acceptedTypes.map((t) => {
      const lower = t.toLowerCase();
      if (lower === 'image/*') return 'Images (JPG, PNG, WebP)';
      if (lower === 'application/pdf' || lower === '.pdf') return 'PDF';
      if (lower === 'image/svg+xml' || lower === '.svg') return 'SVG';
      if (lower === 'image/jpeg') return 'JPG';
      if (lower === 'image/png') return 'PNG';
      if (lower === 'image/webp') return 'WebP';
      return t.replace(/^\./, '').toUpperCase();
    });
    return `Supports: ${Array.from(new Set(mapped)).join(', ')}`;
  };

  return (
    <div className="w-full max-w-lg mx-auto">
      <motion.div
        whileHover={{ scale: 1.005 }}
        whileTap={{ scale: 0.995 }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={(e) => {
          if (e.target !== inputRef.current) {
            inputRef.current?.click();
          }
        }}
        className={`
          relative group cursor-pointer
          border-2 border-dashed rounded-2xl px-4 py-5 sm:px-6 sm:py-6
          flex flex-col items-center justify-center text-center
          transition-all duration-300
          ${isDragging 
            ? 'border-accent bg-accent/5 scale-[1.01] shadow-lg shadow-accent/10' 
            : 'border-border bg-bg-secondary/35 hover:border-accent/60 hover:bg-bg-secondary/60'
          }
        `}
      >
        <input
          type="file"
          ref={inputRef}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => handleFiles(e.target.files)}
          className="hidden"
          accept={acceptedTypes?.join(',')}
          multiple={multiple}
        />

        <div className={`
          w-10 h-10 sm:w-11 sm:h-11 rounded-xl mb-2.5 flex items-center justify-center
          transition-transform duration-300 group-hover:scale-105
          ${isDragging ? 'bg-accent text-white' : 'bg-accent/10 text-accent'}
        `}>
          <Upload className="w-5 h-5" />
        </div>

        <h3 className="text-sm sm:text-base font-bold text-text-primary mb-0.5 tracking-tight">
          {isDragging ? 'Drop file here' : multiple ? 'Select or Drop Files' : 'Select or Drop File'}
        </h3>
        <p className="text-text-muted text-xs mb-3 leading-snug">
          <span className="hidden sm:inline">Drag & drop here or click to browse from your device</span>
          <span className="sm:hidden">Tap to choose from your device</span>
        </p>

        <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent group-hover:bg-accent-hover text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors">
          <Upload className="w-3.5 h-3.5 shrink-0" />
          {multiple ? 'Select Files' : 'Select File'}
        </span>

        <div className="mt-2.5 flex items-center gap-1.5 text-[11px] font-medium text-text-muted max-w-full">
          <File className="w-3 h-3 text-accent/80 shrink-0" />
          <span className="truncate">{formatSupportedLabel()}</span>
        </div>
      </motion.div>

      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="mt-3 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl flex items-center gap-2.5 text-red-600 dark:text-red-400"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <p className="text-xs sm:text-sm font-medium">{error}</p>
            <button onClick={() => setError(null)} className="ml-auto p-1 hover:bg-red-100 dark:hover:bg-red-800/30 rounded-lg">
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
