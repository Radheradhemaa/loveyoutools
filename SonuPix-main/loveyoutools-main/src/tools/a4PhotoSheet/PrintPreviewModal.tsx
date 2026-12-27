import { useEffect, useState } from 'react';
import { Printer, X, Loader2, Download } from 'lucide-react';
import { renderA4SheetToCanvas } from './renderer';
import type { ComputedSheetLayout, ExpandedSlotEntry, SheetSettings } from './types';

interface PrintPreviewModalProps {
  pages: ExpandedSlotEntry[][];
  layout: ComputedSheetLayout;
  settings: SheetSettings;
  onDownloadPdf: () => void;
  onClose: () => void;
}

export default function PrintPreviewModal({
  pages,
  layout,
  settings,
  onDownloadPdf,
  onClose,
}: PrintPreviewModalProps) {
  const [renderedUrls, setRenderedUrls] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    let active = true;
    const urls: string[] = [];

    const generate = async () => {
      setLoading(true);
      try {
        for (let i = 0; i < pages.length; i++) {
          const canvas = await renderA4SheetToCanvas(pages[i], layout, settings, {
            dpi: 150, // Fast, crisp screen preview
            pageIndex: i,
            totalPages: pages.length,
          });
          if (!active) return;
          urls.push(canvas.toDataURL('image/jpeg', 0.92));
        }
        if (active) setRenderedUrls(urls);
      } finally {
        if (active) setLoading(false);
      }
    };

    void generate();
    return () => {
      active = false;
    };
  }, [pages, layout, settings]);

  const handlePrint = async () => {
    setPrinting(true);
    try {
      const highResUrls: string[] = [];
      for (let i = 0; i < pages.length; i++) {
        const canvas = await renderA4SheetToCanvas(pages[i], layout, settings, {
          dpi: settings.dpi,
          pageIndex: i,
          totalPages: pages.length,
        });
        highResUrls.push(canvas.toDataURL('image/jpeg', 0.95));
      }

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
  html, body { width: 100%; background: #ffffff; }
  .sheet {
    width: ${layout.pageWidthMm}mm;
    height: ${layout.pageHeightMm}mm;
    page-break-after: always;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .sheet:last-child { page-break-after: auto; }
  .sheet img { width: 100%; height: 100%; display: block; object-fit: fill; }
</style>
</head>
<body>
${highResUrls.map((src, idx) => `<div class="sheet"><img src="${src}" alt="Page ${idx + 1}" /></div>`).join('')}
</body>
</html>`);
      doc.close();

      const imgs = Array.from(doc.querySelectorAll('img'));
      await Promise.all(
        imgs.map(
          (img) =>
            new Promise<void>((resolve) => {
              if (img.complete) return resolve();
              img.onload = () => resolve();
              img.onerror = () => resolve();
            })
        )
      );

      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => iframe.remove(), 2000);
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="A4 Print Preview"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl h-[92dvh] bg-surface border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-6 py-3 sm:py-4 border-b border-border flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-text-primary">Print Preview</h2>
            <p className="text-xs text-text-muted">
              A4 {settings.orientation === 'landscape' ? 'Landscape (297×210 mm)' : 'Portrait (210×297 mm)'} •{' '}
              {pages.length} {pages.length === 1 ? 'page' : 'pages'} • {settings.dpi} DPI output
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onDownloadPdf}
              className="btn bs text-xs sm:text-sm py-2 px-3.5 gap-1.5"
            >
              <Download className="w-4 h-4" /> PDF
            </button>
            <button
              type="button"
              onClick={() => void handlePrint()}
              disabled={printing || loading}
              className="btn bp text-xs sm:text-sm py-2 px-4 gap-1.5"
            >
              {printing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
              {printing ? 'Preparing...' : 'Print All'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-bg-secondary hover:bg-border flex items-center justify-center text-text-secondary"
              aria-label="Close print preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto bg-bg-secondary/80 p-4 sm:p-8 space-y-6">
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-text-muted">
              <Loader2 className="w-8 h-8 animate-spin text-accent" />
              <p className="text-sm font-medium">Rendering A4 print preview...</p>
            </div>
          ) : (
            renderedUrls.map((url, idx) => (
              <div key={idx} className="flex flex-col items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  Page {idx + 1} of {renderedUrls.length}
                </span>
                <div
                  className="bg-white shadow-xl border border-gray-300 overflow-hidden"
                  style={{
                    width: settings.orientation === 'landscape' ? 'min(100%, 780px)' : 'min(100%, 540px)',
                    aspectRatio: `${layout.pageWidthMm} / ${layout.pageHeightMm}`,
                  }}
                >
                  <img src={url} alt={`A4 Sheet Page ${idx + 1}`} className="w-full h-full object-contain block" />
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
