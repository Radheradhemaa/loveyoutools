import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas-pro';
import { extractPlainTextFromHtml, htmlToMarkdown, sanitizeRichHtml } from './sanitize';
import { type DocSettings, MM_TO_PX, getPageDimsMm } from './types';

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function safeFilename(title: string, ext: string): string {
  const base = (title || 'document')
    .trim()
    .replace(/[<>:"/\\|?*]+/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 60);
  return `${base || 'document'}.${ext}`;
}

export function buildDocumentCss(settings: DocSettings): string {
  return `
    font-family: ${settings.fontFamily};
    font-size: ${settings.fontSizePt}pt;
    line-height: ${settings.lineHeight};
    color: #111827;
    background: ${settings.pageBg};
    word-wrap: break-word;
    overflow-wrap: break-word;
  `;
}

export const SHARED_PROSE_RULES = `
  .docs-prose h1 { font-size: 20pt; font-weight: 700; line-height: 1.25; margin: 14pt 0 6pt; }
  .docs-prose h2 { font-size: 15.5pt; font-weight: 700; line-height: 1.3; margin: 12pt 0 5pt; }
  .docs-prose h3 { font-size: 13pt; font-weight: 600; line-height: 1.35; margin: 10pt 0 4pt; }
  .docs-prose h4 { font-size: 11.5pt; font-weight: 600; margin: 8pt 0 4pt; }
  .docs-prose p { margin: 0 0 8pt; }
  .docs-prose ul { list-style: disc; margin: 6pt 0 8pt 20pt; padding: 0; }
  .docs-prose ol { list-style: decimal; margin: 6pt 0 8pt 20pt; padding: 0; }
  .docs-prose li { margin: 2pt 0; }
  .docs-prose blockquote { border-left: 3pt solid #2563eb; background: #f1f5f9; padding: 8pt 12pt; margin: 8pt 0; color: #334155; font-style: italic; border-radius: 0 4pt 4pt 0; }
  .docs-prose pre { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 5pt; padding: 8pt 10pt; font-family: "Courier New", monospace; font-size: 9.5pt; white-space: pre-wrap; margin: 8pt 0; }
  .docs-prose code { font-family: "Courier New", monospace; background: #f1f5f9; padding: 1pt 3pt; border-radius: 2pt; font-size: 0.92em; }
  .docs-prose a { color: #2563eb; text-decoration: underline; }
  .docs-prose hr { border: none; border-top: 1px solid #cbd5e1; margin: 12pt 0; }
  .docs-prose hr.doc-page-break { border: none; border-top: 2px dashed #94a3b8; margin: 16pt 0; page-break-after: always; break-after: page; }
  .docs-prose table { width: 100%; border-collapse: collapse; margin: 8pt 0; }
  .docs-prose th, .docs-prose td { border: 1px solid #cbd5e1; padding: 6pt 8pt; vertical-align: top; }
  .docs-prose th { background: #f1f5f9; font-weight: 600; }
  .docs-prose img { max-width: 100%; height: auto; border-radius: 2pt; }
`;

/** Export high-resolution paginated PDF with crisp vector headers, footers, page numbers, and watermarks. */
export async function exportToPdf(
  title: string,
  html: string,
  settings: DocSettings,
  onProgress?: (pct: number, label: string) => void
): Promise<void> {
  const dims = getPageDimsMm(settings);
  const contentWidthMm = Math.max(40, dims.widthMm - settings.marginLeftMm - settings.marginRightMm);
  const contentHeightMm = Math.max(40, dims.heightMm - settings.marginTopMm - settings.marginBottomMm);
  const contentWidthPx = Math.round(contentWidthMm * MM_TO_PX);
  const contentHeightPx = Math.round(contentHeightMm * MM_TO_PX);

  onProgress?.(15, 'Preparing page layout...');

  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = `${contentWidthPx}px`;
  host.style.background = settings.pageBg;
  host.style.zIndex = '-1';

  const styleEl = document.createElement('style');
  styleEl.textContent = SHARED_PROSE_RULES;
  host.appendChild(styleEl);

  const inner = document.createElement('div');
  inner.className = 'docs-prose';
  inner.style.cssText = buildDocumentCss(settings);
  inner.style.padding = '0';
  inner.innerHTML = sanitizeRichHtml(html);

  // Replace explicit page breaks with spacer height so html2canvas slices cleanly
  inner.querySelectorAll('hr.doc-page-break, [data-page-break="true"]').forEach((pb) => {
    const marker = document.createElement('div');
    marker.className = 'docs-pb-marker';
    marker.style.height = '1px';
    marker.style.width = '100%';
    pb.replaceWith(marker);
  });

  host.appendChild(inner);
  document.body.appendChild(host);

  try {
    // Wait for images to finish decoding
    const imgs = Array.from(inner.querySelectorAll('img'));
    await Promise.all(
      imgs.map(
        (img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((res) => {
                img.onload = () => res();
                img.onerror = () => res();
              })
      )
    );

    onProgress?.(40, 'Rendering high-resolution pages...');
    const scale = 2;
    const canvas = await html2canvas(inner, {
      scale,
      useCORS: true,
      backgroundColor: settings.pageBg,
      windowWidth: contentWidthPx,
      logging: false,
    });

    // Compute smart slice boundaries using explicit page breaks + safe line breaks
    const innerTop = inner.getBoundingClientRect().top;
    const explicitBreakOffsets = Array.from(inner.querySelectorAll('.docs-pb-marker')).map((el) =>
      Math.round((el.getBoundingClientRect().top - innerTop) * scale)
    );

    const sliceHeightPx = contentHeightPx * scale;
    const slices: Array<{ sy: number; sh: number }> = [];
    let cursorY = 0;

    // Sample canvas pixels to avoid cutting through text lines when auto-paginating
    const ctx2d = canvas.getContext('2d');
    const bgMatch = settings.pageBg.replace('#', '');
    const bgR = parseInt(bgMatch.slice(0, 2) || 'ff', 16);
    const bgG = parseInt(bgMatch.slice(2, 4) || 'ff', 16);
    const bgB = parseInt(bgMatch.slice(4, 6) || 'ff', 16);

    const findCleanBreakY = (targetY: number, minY: number): number => {
      if (!ctx2d) return targetY;
      const maxLookback = Math.min(180 * scale, targetY - minY - 40);
      for (let y = targetY; y >= targetY - maxLookback; y -= 2) {
        if (y >= canvas.height) return canvas.height;
        const row = ctx2d.getImageData(0, y, canvas.width, 1).data;
        let ink = 0;
        for (let x = 0; x < canvas.width; x += 6) {
          const i = x * 4;
          const dist = Math.abs(row[i] - bgR) + Math.abs(row[i + 1] - bgG) + Math.abs(row[i + 2] - bgB);
          if (dist > 28) {
            ink++;
            if (ink > 2) break;
          }
        }
        if (ink <= 2) return y;
      }
      return targetY;
    };

    while (cursorY < canvas.height - 4) {
      const nextExplicit = explicitBreakOffsets.find((b) => b > cursorY + 20 && b <= cursorY + sliceHeightPx);
      let endY: number;
      if (nextExplicit !== undefined) {
        endY = nextExplicit;
      } else if (cursorY + sliceHeightPx >= canvas.height) {
        endY = canvas.height;
      } else {
        endY = findCleanBreakY(Math.floor(cursorY + sliceHeightPx), cursorY);
      }
      const sh = Math.max(1, endY - cursorY);
      slices.push({ sy: cursorY, sh });
      cursorY = endY;
    }

    if (slices.length === 0) slices.push({ sy: 0, sh: canvas.height });

    const pdf = new jsPDF({
      orientation: settings.orientation,
      unit: 'mm',
      format: [dims.widthMm, dims.heightMm],
      compress: true,
    });

    const totalPages = slices.length;
    for (let i = 0; i < totalPages; i++) {
      onProgress?.(55 + Math.round(((i + 1) / totalPages) * 40), `Building PDF page ${i + 1} of ${totalPages}...`);
      if (i > 0) pdf.addPage([dims.widthMm, dims.heightMm], settings.orientation);

      // Page background
      pdf.setFillColor(bgR, bgG, bgB);
      pdf.rect(0, 0, dims.widthMm, dims.heightMm, 'F');

      // Slice image
      const { sy, sh } = slices[i];
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = canvas.width;
      pageCanvas.height = sh;
      const pCtx = pageCanvas.getContext('2d');
      if (pCtx) {
        pCtx.fillStyle = settings.pageBg;
        pCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        pCtx.drawImage(canvas, 0, sy, canvas.width, sh, 0, 0, canvas.width, sh);
        const imgData = pageCanvas.toDataURL('image/jpeg', 0.94);
        const drawnHeightMm = (sh / (contentWidthPx * scale)) * contentWidthMm;
        pdf.addImage(imgData, 'JPEG', settings.marginLeftMm, settings.marginTopMm, contentWidthMm, drawnHeightMm);
      }

      // Vector Watermark
      if (settings.showWatermark && settings.watermarkText.trim()) {
        pdf.saveGraphicsState();
        pdf.setGState(new (pdf as unknown as { GState: new (opts: { opacity: number }) => unknown }).GState({
          opacity: Math.max(0.03, Math.min(0.4, settings.watermarkOpacity)),
        }));
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(54);
        pdf.setTextColor(71, 85, 105);
        pdf.text(settings.watermarkText.trim(), dims.widthMm / 2, dims.heightMm / 2, {
          align: 'center',
          angle: 42,
        });
        pdf.restoreGraphicsState();
      }

      // Vector Header
      if (settings.showHeader && settings.headerText.trim()) {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9);
        pdf.setTextColor(100, 116, 139);
        pdf.text(settings.headerText.trim(), dims.widthMm / 2, Math.max(8, settings.marginTopMm / 2), {
          align: 'center',
        });
      }

      // Vector Footer + Page Numbers
      const footerY = dims.heightMm - Math.max(7, settings.marginBottomMm / 2);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      pdf.setTextColor(100, 116, 139);

      if (settings.showFooter && settings.footerText.trim()) {
        pdf.text(settings.footerText.trim(), settings.marginLeftMm, footerY, { align: 'left' });
      }
      if (settings.showPageNumbers) {
        const pnText = `Page ${i + 1} of ${totalPages}`;
        const pnX =
          settings.pageNumberPosition === 'left'
            ? settings.marginLeftMm
            : settings.pageNumberPosition === 'right'
            ? dims.widthMm - settings.marginRightMm
            : dims.widthMm / 2;
        pdf.text(pnText, pnX, footerY, { align: settings.pageNumberPosition });
      }
    }

    onProgress?.(98, 'Finalizing PDF...');
    pdf.save(safeFilename(title, 'pdf'));
  } finally {
    host.remove();
  }
}

export function exportToHtml(title: string, html: string, settings: DocSettings) {
  const dims = getPageDimsMm(settings);
  const full = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${title || 'Document'}</title>
<style>
  @page { size: ${dims.widthMm}mm ${dims.heightMm}mm; margin: ${settings.marginTopMm}mm ${settings.marginRightMm}mm ${settings.marginBottomMm}mm ${settings.marginLeftMm}mm; }
  body { margin: 0; background: #e5e7eb; padding: 24px; font-family: ${settings.fontFamily}; }
  .paper { max-width: ${dims.widthMm}mm; min-height: ${dims.heightMm}mm; margin: 0 auto; background: ${settings.pageBg}; padding: ${settings.marginTopMm}mm ${settings.marginRightMm}mm ${settings.marginBottomMm}mm ${settings.marginLeftMm}mm; box-shadow: 0 4px 24px rgba(0,0,0,0.08); box-sizing: border-box; }
  ${SHARED_PROSE_RULES}
  @media print { body { background: none; padding: 0; } .paper { box-shadow: none; max-width: none; padding: 0; } }
</style>
</head>
<body>
  <article class="paper docs-prose" style="${buildDocumentCss(settings)}">
    ${sanitizeRichHtml(html)}
  </article>
</body>
</html>`;
  triggerBlobDownload(new Blob([full], { type: 'text/html;charset=utf-8' }), safeFilename(title, 'html'));
}

export function exportToMarkdown(title: string, html: string) {
  const md = htmlToMarkdown(html);
  triggerBlobDownload(new Blob([md], { type: 'text/markdown;charset=utf-8' }), safeFilename(title, 'md'));
}

export function exportToTxt(title: string, html: string) {
  const txt = extractPlainTextFromHtml(html);
  triggerBlobDownload(new Blob([txt], { type: 'text/plain;charset=utf-8' }), safeFilename(title, 'txt'));
}

export function exportToRtf(title: string, html: string) {
  const text = extractPlainTextFromHtml(html)
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\n/g, '\\par\n');
  const rtf = `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\fs22 ${text}}`;
  triggerBlobDownload(new Blob([rtf], { type: 'application/rtf' }), safeFilename(title, 'rtf'));
}

export function printDocument(title: string, html: string, settings: DocSettings) {
  const dims = getPageDimsMm(settings);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    return;
  }

  const watermarkHtml =
    settings.showWatermark && settings.watermarkText.trim()
      ? `<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:0;">
           <span style="font-size:68pt;font-weight:800;color:#475569;opacity:${settings.watermarkOpacity};transform:rotate(-38deg);letter-spacing:6px;white-space:nowrap;">${settings.watermarkText.replace(/</g, '&lt;')}</span>
         </div>`
      : '';

  const headerHtml =
    settings.showHeader && settings.headerText.trim()
      ? `<div style="text-align:center;font-size:9pt;color:#64748b;margin-bottom:10pt;border-bottom:1px solid #e2e8f0;padding-bottom:4pt;">${settings.headerText.replace(/</g, '&lt;')}</div>`
      : '';

  const footerHtml =
    settings.showFooter && settings.footerText.trim()
      ? `<div style="text-align:${settings.pageNumberPosition};font-size:9pt;color:#64748b;margin-top:12pt;border-top:1px solid #e2e8f0;padding-top:4pt;">${settings.footerText.replace(/</g, '&lt;')}</div>`
      : '';

  doc.open();
  doc.write(`<!doctype html><html><head><title>${title || 'Document'}</title>
    <style>
      @page { size: ${dims.widthMm}mm ${dims.heightMm}mm; margin: ${settings.marginTopMm}mm ${settings.marginRightMm}mm ${settings.marginBottomMm}mm ${settings.marginLeftMm}mm; }
      body { margin: 0; background: ${settings.pageBg}; }
      .wrap { position: relative; z-index: 1; }
      ${SHARED_PROSE_RULES}
    </style>
  </head><body>
    ${watermarkHtml}
    <div class="wrap docs-prose" style="${buildDocumentCss(settings)}">
      ${headerHtml}
      ${sanitizeRichHtml(html)}
      ${footerHtml}
    </div>
  </body></html>`);
  doc.close();

  window.setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    window.setTimeout(() => iframe.remove(), 1200);
  }, 250);
}
