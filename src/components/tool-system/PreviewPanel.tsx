import { useState, useEffect, useRef, useCallback } from 'react';
import { FileText, FileCode } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import PreviewZoomBar from './PreviewZoomBar';
import { usePinchZoom } from '../../lib/usePinchZoom';

interface PreviewPanelProps {
  file: File | File[] | null;
  type?: 'image' | 'pdf' | 'doc';
}

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 5;

export default function PreviewPanel({ file, type }: PreviewPanelProps) {
  const [zoom, setZoom] = useState(1);
  const [isFitToScreen, setIsFitToScreen] = useState(true);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!file || Array.isArray(file)) {
      setPreviewUrl(null);
      return;
    }

    const url = URL.createObjectURL(file);
    setPreviewUrl(url);

    return () => URL.revokeObjectURL(url);
  }, [file]);

  const detectedType =
    type ||
    (file && !Array.isArray(file)
      ? file.type.startsWith('image/')
        ? 'image'
        : file.type === 'application/pdf'
          ? 'pdf'
          : 'doc'
      : 'doc');

  const handleZoomChange = useCallback((nextZoom: number) => {
    setIsFitToScreen(false);
    setZoom(Math.round(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom)) * 100) / 100);
  }, []);

  const handleFit = useCallback(() => {
    setIsFitToScreen(true);
    setZoom(1);
    if (containerRef.current) {
      containerRef.current.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    }
  }, []);

  usePinchZoom(containerRef, {
    zoom,
    onZoomChange: handleZoomChange,
    min: MIN_ZOOM,
    max: MAX_ZOOM,
    resetValue: 1,
    doubleTapZoom: 2,
  });

  if (!file) return null;

  return (
    <div className="w-full h-full min-h-[220px] flex flex-col relative bg-bg-secondary/30 max-w-full overflow-hidden">
      <div
        ref={containerRef}
        className="flex-1 min-h-0 overflow-auto p-2 sm:p-3 custom-scrollbar"
        style={{ touchAction: 'pan-x pan-y pinch-zoom', WebkitOverflowScrolling: 'touch' }}
      >
        <div
          className={`min-w-full min-h-full flex flex-col items-center justify-center ${
            isFitToScreen ? 'w-full' : 'w-max mx-auto'
          }`}
        >
          <AnimatePresence mode="wait">
            {detectedType === 'image' && previewUrl && (
              <motion.div
                key="image-preview"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.15 }}
                className="relative shadow-lg rounded-xl overflow-hidden bg-white flex items-center justify-center shrink-0"
                style={{
                  width: isFitToScreen ? 'auto' : `${Math.round(Math.min(820, window.innerWidth * 0.92) * zoom)}px`,
                  maxWidth: isFitToScreen ? '100%' : 'none',
                  maxHeight: isFitToScreen ? 'min(62dvh, 720px)' : 'none',
                }}
              >
                <img
                  src={previewUrl}
                  alt="Preview"
                  className="block object-contain w-full h-full max-w-full max-h-[62dvh]"
                  style={isFitToScreen ? undefined : { maxHeight: 'none' }}
                  referrerPolicy="no-referrer"
                />
              </motion.div>
            )}

            {detectedType === 'pdf' && previewUrl && (
              <motion.div
                key="pdf-preview"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.15 }}
                className="bg-white shadow-lg rounded-xl overflow-hidden border border-border shrink-0"
                style={{
                  width: isFitToScreen ? 'min(94vw, 820px)' : `${Math.round(Math.min(820, window.innerWidth * 0.94) * zoom)}px`,
                  height: isFitToScreen ? 'min(62dvh, 960px)' : `${Math.round(Math.min(960, window.innerHeight * 0.7) * zoom)}px`,
                  maxWidth: isFitToScreen ? '100%' : 'none',
                }}
              >
                <iframe
                  src={`${previewUrl}#toolbar=0&navpanes=0&scrollbar=1`}
                  className="w-full h-full border-0"
                  title="PDF Preview"
                />
              </motion.div>
            )}

            {detectedType === 'doc' && (
              <motion.div
                key="doc-preview"
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.15 }}
                className="bg-white shadow-md rounded-xl p-4 sm:p-7 overflow-y-auto border border-border shrink-0"
                style={{
                  width: isFitToScreen ? 'min(94vw, 720px)' : `${Math.round(Math.min(720, window.innerWidth * 0.94) * zoom)}px`,
                  maxWidth: isFitToScreen ? '100%' : 'none',
                }}
              >
                <div className="prose prose-sm sm:prose-slate max-w-none">
                  <div className="flex items-center gap-3 mb-4 pb-3 border-b border-border">
                    <div className="w-10 h-10 bg-accent/10 text-accent rounded-xl flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm sm:text-base font-bold text-text-primary m-0 truncate">
                        {Array.isArray(file) ? file[0]?.name || 'File' : file.name}
                      </h2>
                      <p className="text-text-muted m-0 text-xs">
                        {Array.isArray(file)
                          ? file[0]
                            ? `${(file[0].size / 1024).toFixed(1)} KB • ${file[0].type}`
                            : ''
                          : `${(file.size / 1024).toFixed(1)} KB • ${file.type}`}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="h-3 bg-bg-secondary rounded-full w-3/4" />
                    <div className="h-3 bg-bg-secondary rounded-full w-full" />
                    <div className="h-3 bg-bg-secondary rounded-full w-5/6" />
                    <div className="h-3 bg-bg-secondary rounded-full w-2/3" />
                  </div>

                  <div className="mt-6 p-4 border-2 border-dashed border-border rounded-xl text-center">
                    <FileCode className="w-8 h-8 text-accent/30 mx-auto mb-1.5" />
                    <p className="text-xs text-text-muted font-medium">
                      Document content preview is ready for processing.
                    </p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Non-overlapping docked mobile-friendly Zoom Bar (10% – 500% + pinch support) */}
      <div className="shrink-0 flex items-center justify-center px-2 py-1.5 border-t border-border/80 bg-surface/95 backdrop-blur-sm">
        <PreviewZoomBar
          zoom={zoom}
          onZoomChange={handleZoomChange}
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          step={0.25}
          resetValue={1}
          onFit={handleFit}
        />
      </div>
    </div>
  );
}
