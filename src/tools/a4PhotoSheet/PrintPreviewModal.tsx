import { useEffect, useState } from 'react';
import { Printer, X, Loader2, Download } from 'lucide-react';
import { getPageSizeMm } from './layout';
import { renderA4SheetToCanvas } from './renderer';
import type { SheetPhoto, SheetSettings } from './types';

interface PrintPreviewModalProps {
  photos: SheetPhoto[];
  settings: SheetSettings;
  onDownloadPdf: () => void;
  onClose: () => void;
}

export default function PrintPreviewModal({
  photos,
  settings,
  onDownloadPdf,
  onClose,
}: PrintPreviewModalProps) {
  const [renderedUrl, setRenderedUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [printing, setPrinting] = useState(false);

  const { widthMm: pageWidthMm, heightMm: pageHeightMm } = getPageSizeMm(settings.orientation);

  useEffect(() => {
    let active = true;
    const generate = async () => {
      setLoading(true);
      try {
        const canvas = await renderA4SheetToCanvas(photos, settings, { dpi: 150 });
        if (!active) return;
        setRenderedUrl(canvas.toDataURL('image/jpeg', 0.94));
        canvas.width = 0;
        canvas.height = 0;
      } finally {
        if (active) setLoading(false);
      }
    };
    void generate();
    return () => {
      active = false;
    };
  }, [photos, settings]);

  const handlePrint = async () => {
    setPrinting(true);
    try {
      const canvas = await renderA4SheetToCanvas(photos, settings, { dpi: settings.dpi });
      const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
      canvas.width = 0;
      canvas.height = 0;

      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      document.body.appendChild(iframe);

      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (!doc) {
        iframe.remove();
        return;
      }

      const pageOrientation = settings.orientation === 'landscape' ? 'landscape' : 'portrait';
      doc.open();
      doc.write(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>A4 Photo Sheet Print</title>
<style>
  @page { size: A4 ${pageOrientation}; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; background: #ffffff; }
  .sheet {
    width: ${pageWidthMm}mm;
    height: ${pageHeightMm}mm;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .sheet img { width: 100%; height: 100%; display: block; object-fit: fill; }
</style>
</head>
<body>
<div class="sheet"><img src="${dataUrl}" alt="A4 Photo Sheet" /></div>
</body>
</html>`);
      doc.close();

      const img = doc.querySelector('img');
      if (img && !img.complete) {
        await new Promise<void>((resolve) => {
          img.onload = () => resolve();
          img.onerror = () => resolve();
        });
      }

      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => iframe.remove(), 2000);
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="A4 Print Preview"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[92dvh] bg-surface border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-text-primary">A4 Print Preview</h2>
            <p className="text-[11px] text-text-muted">
              {settings.orientation === 'landscape' ? 'Landscape (297×210 mm)' : 'Portrait (210×297 mm)'} • {photos.length} {photos.length === 1 ? 'photo' : 'photos'} • {settings.dpi} DPI
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onDownloadPdf}
              className="btn bs text-xs py-1.5 px-3 gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> PDF
            </button>
            <button
              type="button"
              onClick={() => void handlePrint()}
              disabled={printing || loading}
              className="btn bp text-xs py-1.5 px-3.5 gap-1.5"
            >
              {printing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
              {printing ? 'Preparing...' : 'Print'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg bg-bg-secondary hover:bg-border flex items-center justify-center text-text-secondary cursor-pointer"
              aria-label="Close print preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-bg-secondary/80 p-3 sm:p-6 flex items-center justify-center">
          {loading || !renderedUrl ? (
            <div className="flex flex-col items-center justify-center gap-2 text-text-muted py-16">
              <Loader2 className="w-7 h-7 animate-spin text-accent" />
              <p className="text-xs font-medium">Rendering A4 preview...</p>
            </div>
          ) : (
            <div
              className="bg-white shadow-xl border border-gray-300 overflow-hidden"
              style={{
                width: settings.orientation === 'landscape' ? 'min(100%, 740px)' : 'min(100%, 500px)',
                aspectRatio: `${pageWidthMm} / ${pageHeightMm}`,
              }}
            >
              <img
                src={renderedUrl}
                alt="A4 Photo Sheet Preview"
                className="w-full h-full object-contain block"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
