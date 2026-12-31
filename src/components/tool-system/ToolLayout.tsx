import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import Toolbar from './Toolbar';
import UploadBox from './UploadBox';
import PreviewPanel from './PreviewPanel';
import { useToolWindowMode } from '../../contexts/FocusModeContext';
import { consumeHandoffFiles } from '../../lib/fileHandoff';

export type ToolState = 'BEFORE' | 'DURING' | 'AFTER';

interface ToolLayoutProps {
  title: string;
  description: string;
  toolId: string;
  acceptedFileTypes?: string[];
  multiple?: boolean;
  children?: (props: {
    file: File | File[] | null;
    state: ToolState;
    onComplete: () => void;
    onReset: () => void;
  }) => React.ReactNode;
  renderPreview?: (file: File | File[] | null) => React.ReactNode;
  renderToolbar?: (props: { fileName: string; onBack: () => void; onComplete: () => void }) => React.ReactNode;
  renderAfter?: (props: { onDownload?: () => void; downloadUrl?: string; downloadFileName?: string; onReset: () => void }) => React.ReactNode;
  onDownload?: () => void;
  downloadUrl?: string;
  downloadFileName?: string;
  faq?: { q: string; a: string }[];
}

function RenderPropWrapper({ render, ...props }: any) {
  if (typeof render === 'function') {
    return <>{render(props)}</>;
  }
  return <>{render}</>;
}

export default function ToolLayout({
  toolId,
  acceptedFileTypes,
  multiple = false,
  children,
  renderPreview,
  renderToolbar,
  renderAfter,
  onDownload,
  downloadUrl,
  downloadFileName,
}: ToolLayoutProps) {
  const [state, setState] = useState<ToolState>('BEFORE');
  const [file, setFile] = useState<File | File[] | null>(null);
  useToolWindowMode(state === 'DURING');

  useEffect(() => {
    if (!toolId) return;
    let active = true;
    consumeHandoffFiles(toolId)
      .then((incoming) => {
        if (!active || !incoming || incoming.length === 0) return;
        setFile(multiple ? incoming : incoming[0]);
        setState('DURING');
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [toolId, multiple]);

  const handleUpload = (uploadedFile: File | File[]) => {
    setFile(uploadedFile);
    setState('DURING');
  };

  const handleComplete = () => {
    setState('AFTER');
    if (onDownload) {
      onDownload();
    }
  };

  const handleReset = () => {
    setFile(null);
    setState('BEFORE');
  };

  const fileName = Array.isArray(file) ? `${file.length} files` : file?.name || '';

  return (
    <div className="flex flex-col flex-1 w-full h-full min-h-0">
      <AnimatePresence mode="wait">
        {state === 'BEFORE' && (
          <motion.div
            key="before"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.15 }}
            className="max-w-3xl mx-auto px-1 sm:px-2 py-1.5 w-full"
          >
            <UploadBox
              onUpload={handleUpload}
              acceptedTypes={acceptedFileTypes}
              multiple={multiple}
            />
          </motion.div>
        )}

        {state === 'DURING' && (
          <motion.div
            key="during"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="w-full flex flex-col flex-1 lg:flex-none min-h-0 sm:min-h-[82dvh] lg:min-h-0 lg:h-[100dvh] lg:max-h-[100dvh] box-border bg-bg border-0 sm:border sm:border-border rounded-none sm:rounded-lg lg:overflow-hidden"
          >
            {renderToolbar ? (
              <RenderPropWrapper
                render={renderToolbar}
                fileName={fileName}
                onBack={handleReset}
                onComplete={handleComplete}
              />
            ) : (
              <Toolbar
                fileName={fileName}
                onBack={handleReset}
                onComplete={handleComplete}
              />
            )}
            <div className="flex-1 relative lg:overflow-hidden bg-bg-secondary/30 min-h-0 flex flex-col max-w-full">
              {children ? (
                <RenderPropWrapper
                  render={children}
                  file={file}
                  state={state}
                  onComplete={handleComplete}
                  onReset={handleReset}
                />
              ) : renderPreview ? (
                <RenderPropWrapper render={renderPreview} file={file} />
              ) : (
                <PreviewPanel file={file} />
              )}
            </div>
          </motion.div>
        )}

        {state === 'AFTER' && (
          <motion.div
            key="after"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            className="max-w-2xl mx-auto px-2 py-2 sm:py-3 w-full text-center"
          >
            {renderAfter ? (
              <RenderPropWrapper
                render={renderAfter}
                onDownload={onDownload}
                downloadUrl={downloadUrl}
                downloadFileName={downloadFileName}
                onReset={handleReset}
              />
            ) : (
              <div className="bg-surface border border-border rounded-xl p-4 sm:p-5 shadow-xs">
                <div className="w-10 h-10 bg-accent/10 text-accent rounded-full flex items-center justify-center mx-auto mb-2.5">
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <h2 className="text-base sm:text-lg font-bold text-text-primary mb-1">
                  Processing Complete
                </h2>
                <p className="text-xs text-text-muted mb-4">
                  Your file is ready for download.
                </p>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-2">
                  {downloadUrl ? (
                    <a
                      href={downloadUrl}
                      download={downloadFileName || 'download'}
                      className="btn bp px-5 py-2 rounded-lg text-sm font-semibold w-full sm:w-auto inline-flex items-center justify-center"
                    >
                      Download File
                    </a>
                  ) : (
                    <button
                      onClick={onDownload}
                      className="btn bp px-5 py-2 rounded-lg text-sm font-semibold w-full sm:w-auto"
                    >
                      Download File
                    </button>
                  )}
                  <button
                    onClick={handleReset}
                    className="btn bs px-5 py-2 rounded-lg text-sm font-semibold w-full sm:w-auto"
                  >
                    Edit Another
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
