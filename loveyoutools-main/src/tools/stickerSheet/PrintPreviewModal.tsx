import { Printer, X } from 'lucide-react';
import type { PaperSpec } from './types';

interface PrintPreviewModalProps {
  pageDataUrls: string[];
  paperSpec: PaperSpec;
  onClose: () => void;
}

export default function PrintPreviewModal({
  pageDataUrls,
  paperSpec,
  onClose,
}: PrintPreviewModalProps) {
  const handlePrint = () => {
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) return;
    const pagesHtml = pageDataUrls
      .map(
        (src, i) =>
          `<div class="sheet"${i < pageDataUrls.length - 1 ? ' style="page-break-after: always;"' : ''}><img src="${src}" alt="Sticker sheet page ${i + 1}" /></div>`
      )
      .join('');
    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Sticker Sheet Print</title>
  <style>
    @page { size: ${paperSpec.widthMm}mm ${paperSpec.heightMm}mm; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: #fff; }
    .sheet { width: ${paperSpec.widthMm}mm; height: ${paperSpec.heightMm}mm; display: flex; align-items: center; justify-content: center; overflow: hidden; }
    .sheet img { width: 100%; height: 100%; object-fit: contain; display: block; }
  </style>
</head>
<body>${pagesHtml}</body>
</html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 300);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-surface border border-border rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-border flex items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-base text-text-primary">Print Preview</h3>
            <p className="text-xs text-text-secondary">
              {paperSpec.label} · {pageDataUrls.length} page{pageDataUrls.length === 1 ? '' : 's'} · Print at 100% (Actual Size)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={handlePrint} className="btn bp px-3.5 py-2 text-xs gap-1.5">
              <Printer className="w-3.5 h-3.5" /> Print Now
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close print preview"
              className="p-2 rounded-xl border border-border hover:bg-bg-secondary"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto bg-bg-secondary/70 p-4 sm:p-6 space-y-6">
          {pageDataUrls.map((src, i) => (
            <div key={i} className="flex flex-col items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
                Sheet {i + 1} of {pageDataUrls.length}
              </span>
              <img
                src={src}
                alt={`Sticker sheet page ${i + 1}`}
                className="max-w-full max-h-[65vh] w-auto rounded-lg shadow-xl border border-black/15 bg-white"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
