import { renderAsync } from 'docx-preview';
import html2canvas from 'html2canvas-pro';
import * as pdfjsLib from 'pdfjs-dist';
import { degrees, PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import {
  analyzeDocxBuffer,
  optimizeDocxBuffer,
  mmToTwips,
} from '../../utils/wordToOnePage/docxOptimizer';
import type { OptimizationProfile } from '../../utils/wordToOnePage/types';
import {
  type ComposedPreviewData,
  type ContentSourceKind,
  type FitMode,
  getTargetPageDimsMm,
  type LetterheadAsset,
  MM_TO_PT,
  MM_TO_PX_96,
  type PdfCropBoxNorm,
  type QualityIssue,
  type RenderedOverlayPage,
  type StudioSettings,
} from './types';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

export interface BuildInput {
  letterhead: LetterheadAsset | null;
  contentKind: ContentSourceKind;
  textHtml: string;
  docxBuffer: ArrayBuffer | null;
  docxFileName: string;
  pdfBuffer: ArrayBuffer | null;
  settings: StudioSettings;
  onProgress?: (status: string) => void;
}

function getDocxProfileForLetterhead(fitMode: FitMode, targetMarginsMmTop: number): OptimizationProfile {
  if (fitMode === 'standard') {
    return {
      label: 'Letterhead Standard',
      level: 1,
      removePageBreaks: false,
      collapseEmptyParagraphs: 'none',
      paragraphSpacingScale: 1.0,
      paragraphAfterCapPt: 18,
      paragraphBeforeCapPt: 18,
      lineSpacingTarget: 1.18,
      marginTargetMm: targetMarginsMmTop,
      headerFooterMarginMm: 4,
      tableCellPadVTwips: 60,
      tableCellPadHTwips: 90,
      tableRowHeightScale: 1.0,
      imageScale: 1.0,
      imageMaxHeightRatio: 0.72,
      imageMaxWidthRatio: 0.98,
      fontScale: 1.0,
      minFontOverridePt: 8,
      indentScale: 1.0,
      forceLandscape: false,
      compactTables: false,
    };
  }
  if (fitMode === 'compact') {
    return {
      label: 'Letterhead Compact',
      level: 3,
      removePageBreaks: false,
      collapseEmptyParagraphs: 'consecutive',
      paragraphSpacingScale: 0.52,
      paragraphAfterCapPt: 4,
      paragraphBeforeCapPt: 4,
      lineSpacingTarget: 1.05,
      marginTargetMm: targetMarginsMmTop,
      headerFooterMarginMm: 3,
      tableCellPadVTwips: 32,
      tableCellPadHTwips: 55,
      tableRowHeightScale: 0.85,
      imageScale: 0.85,
      imageMaxHeightRatio: 0.55,
      imageMaxWidthRatio: 0.94,
      fontScale: 0.9,
      minFontOverridePt: 8,
      indentScale: 0.85,
      forceLandscape: false,
      compactTables: true,
    };
  }
  // Smart Fit
  return {
    label: 'Letterhead Smart Fit',
    level: 2,
    removePageBreaks: false,
    collapseEmptyParagraphs: 'consecutive',
    paragraphSpacingScale: 0.74,
    paragraphAfterCapPt: 6,
    paragraphBeforeCapPt: 6,
    lineSpacingTarget: 1.12,
    marginTargetMm: targetMarginsMmTop,
    headerFooterMarginMm: 3.5,
    tableCellPadVTwips: 44,
    tableCellPadHTwips: 72,
    tableRowHeightScale: 0.92,
    imageScale: 0.92,
    imageMaxHeightRatio: 0.65,
    imageMaxWidthRatio: 0.96,
    fontScale: 0.95,
    minFontOverridePt: 8.5,
    indentScale: 0.92,
    forceLandscape: false,
    compactTables: true,
  };
}

async function waitForImages(el: HTMLElement): Promise<void> {
  const imgs = Array.from(el.querySelectorAll('img'));
  await Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) return resolve();
          const t = window.setTimeout(resolve, 2500);
          img.addEventListener('load', () => { window.clearTimeout(t); resolve(); }, { once: true });
          img.addEventListener('error', () => { window.clearTimeout(t); resolve(); }, { once: true });
        })
    )
  );
}

function grayscaleCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext('2d');
  if (!ctx) return src;
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, out.width, out.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    d[i] = lum;
    d[i + 1] = lum;
    d[i + 2] = lum;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

export interface AutoTextFitResult {
  fontPt: number;
  lineHeight: number;
  paraSpacingPx: number;
  estimatedPages: number;
  reason: string;
}

/**
 * Measures the user's rich HTML inside the exact letterhead safe printable box
 * and picks the sharpest readable font size & line-height automatically:
 * - Short letters get comfortable executive sizing (11–11.2 pt).
 * - Letters slightly taller than 1 page scale smoothly down (down to 8.5 pt)
 *   to land neatly on 1 crisp page with zero header/footer overlap.
 * - Long multi-page documents stay comfortably readable (10 pt / 1.38).
 */
export async function measureOptimalTextFit(
  html: string,
  settings: StudioSettings
): Promise<AutoTextFitResult> {
  const target = getTargetPageDimsMm(settings);
  const usableWmm = Math.max(40, target.w - settings.marginsMm.left - settings.marginsMm.right);
  const usableHmm = Math.max(50, target.h - settings.marginsMm.top - settings.marginsMm.bottom);
  const usableWpx = Math.max(120, Math.round(usableWmm * MM_TO_PX_96));
  const sigReservePx = settings.signatureDataUrl || settings.signatureName ? 68 : 0;
  const effectiveHpx = Math.max(80, Math.round(usableHmm * MM_TO_PX_96) - sigReservePx - 10);
  const fontFamily = settings.textFontFamily || 'Calibri, "Segoe UI", Arial, sans-serif';

  const candidates: Array<{ fontPt: number; lineHeight: number; paraSpacingPx: number; cellPad: string }> = [
    { fontPt: 11.2, lineHeight: 1.5, paraSpacingPx: 9, cellPad: '6px 8px' },
    { fontPt: 10.5, lineHeight: 1.44, paraSpacingPx: 8, cellPad: '5px 8px' },
    { fontPt: 10.0, lineHeight: 1.38, paraSpacingPx: 7, cellPad: '5px 7px' },
    { fontPt: 9.4, lineHeight: 1.32, paraSpacingPx: 5, cellPad: '4px 6px' },
    { fontPt: 8.9, lineHeight: 1.27, paraSpacingPx: 4, cellPad: '3px 6px' },
    { fontPt: 8.5, lineHeight: 1.23, paraSpacingPx: 4, cellPad: '3px 5px' },
  ];

  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-16000px;top:0;width:${usableWpx}px;background:transparent;color:#18181b;font-family:${fontFamily};pointer-events:none;z-index:-9999;`;
  const style = document.createElement('style');
  const box = document.createElement('div');
  box.className = 'slh-rich';
  box.innerHTML = html || '<p></p>';
  host.appendChild(style);
  host.appendChild(box);
  document.body.appendChild(host);

  try {
    await waitForImages(box);
    const measureAt = (c: (typeof candidates)[number]) => {
      host.style.fontSize = `${c.fontPt.toFixed(2)}pt`;
      host.style.lineHeight = String(c.lineHeight);
      style.textContent = `
        .slh-rich * { box-sizing: border-box; }
        .slh-rich p { margin: 0 0 ${c.paraSpacingPx}px 0; }
        .slh-rich h1 { font-size: 1.55em; font-weight: 700; margin: 0 0 8px 0; line-height: 1.2; }
        .slh-rich h2 { font-size: 1.25em; font-weight: 700; margin: 10px 0 6px 0; line-height: 1.25; }
        .slh-rich h3 { font-size: 1.1em; font-weight: 700; margin: 8px 0 4px 0; }
        .slh-rich ul, .slh-rich ol { margin: 0 0 8px 0; padding-left: 22px; }
        .slh-rich li { margin: 0 0 3px 0; }
        .slh-rich table { width: 100%; border-collapse: collapse; margin: 6px 0 10px 0; font-size: 0.94em; }
        .slh-rich th, .slh-rich td { border: 1px solid #9ca3af; padding: ${c.cellPad}; text-align: left; }
        .slh-rich th { background: rgba(0,0,0,0.05); font-weight: 600; }
        .slh-rich img { max-width: 100%; height: auto; }
      `;
      return box.getBoundingClientRect().height;
    };

    const hDefault = measureAt(candidates[0]);
    if (hDefault <= effectiveHpx) {
      return {
        fontPt: candidates[0].fontPt,
        lineHeight: candidates[0].lineHeight,
        paraSpacingPx: candidates[0].paraSpacingPx,
        estimatedPages: 1,
        reason: `Fits cleanly on 1 page (${candidates[0].fontPt} pt).`,
      };
    }

    for (let i = 1; i < candidates.length; i++) {
      const h = measureAt(candidates[i]);
      if (h <= effectiveHpx) {
        return {
          fontPt: candidates[i].fontPt,
          lineHeight: candidates[i].lineHeight,
          paraSpacingPx: candidates[i].paraSpacingPx,
          estimatedPages: 1,
          reason: `Auto-adjusted to ${candidates[i].fontPt} pt so the full letter fits on 1 page.`,
        };
      }
    }

    const multi = candidates[2];
    const hMulti = measureAt(multi);
    return {
      fontPt: multi.fontPt,
      lineHeight: multi.lineHeight,
      paraSpacingPx: multi.paraSpacingPx,
      estimatedPages: Math.max(2, Math.ceil(hMulti / Math.max(1, effectiveHpx))),
      reason: `Multi-page content balanced at ${multi.fontPt} pt for clean readability.`,
    };
  } finally {
    host.remove();
  }
}

/**
 * Renders rich HTML text into multi-page transparent PNG overlays sized precisely
 * to the letterhead's safe printable box, avoiding splitting headings/paragraphs/rows awkwardly.
 */
async function renderRichTextOverlays(
  html: string,
  usableWpx: number,
  usableHpx: number,
  settings: StudioSettings
): Promise<RenderedOverlayPage[]> {
  const fontPt = Math.max(7.5, Math.min(20, settings.textFontSizePt || settings.autoTextFontPt || 10.5));
  const lineH = String(settings.textLineHeight || settings.autoTextLineHeight || 1.45);
  const paraMb = `${Math.max(2, Math.min(20, settings.textParaSpacingPx ?? 8))}px`;
  const fontFamily = settings.textFontFamily || 'Calibri, "Segoe UI", Arial, sans-serif';
  const textColor = settings.colorMode === 'grayscale' ? '#18181b' : settings.textColor || '#18181b';
  const textAlign = settings.textAlign || 'left';
  const isCompact = fontPt <= 9.4 || settings.textParaSpacingPx <= 5;
  const scale = settings.printQuality === 'high' ? 2 : 1.4;

  const host = document.createElement('div');
  host.style.cssText = [
    'position: fixed',
    'left: -16000px',
    'top: 0',
    `width: ${Math.max(120, Math.round(usableWpx))}px`,
    'background: transparent',
    `color: ${textColor}`,
    `font-family: ${fontFamily}`,
    `font-size: ${fontPt.toFixed(2)}pt`,
    `line-height: ${lineH}`,
    `text-align: ${textAlign}`,
    'pointer-events: none',
    'z-index: -9999',
  ].join('; ');

  const style = document.createElement('style');
  style.textContent = `
    .slh-rich * { box-sizing: border-box; }
    .slh-rich p { margin: 0 0 ${paraMb} 0; }
    .slh-rich h1 { font-size: 1.55em; font-weight: 700; margin: 0 0 8px 0; line-height: 1.2; }
    .slh-rich h2 { font-size: 1.25em; font-weight: 700; margin: 10px 0 6px 0; line-height: 1.25; }
    .slh-rich h3 { font-size: 1.1em; font-weight: 700; margin: 8px 0 4px 0; }
    .slh-rich ul, .slh-rich ol { margin: 0 0 8px 0; padding-left: 22px; }
    .slh-rich li { margin: 0 0 3px 0; }
    .slh-rich table { width: 100%; border-collapse: collapse; margin: 6px 0 10px 0; font-size: 0.94em; }
    .slh-rich th, .slh-rich td { border: 1px solid #9ca3af; padding: ${isCompact ? '4px 6px' : '6px 8px'}; text-align: left; }
    .slh-rich th { background: rgba(0,0,0,0.05); font-weight: 600; }
    .slh-rich img { max-width: 100%; height: auto; }
  `;

  const measureBox = document.createElement('div');
  measureBox.className = 'slh-rich';
  measureBox.innerHTML = html || '<p></p>';

  host.appendChild(style);
  host.appendChild(measureBox);
  document.body.appendChild(host);

  try {
    await waitForImages(measureBox);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    // Split top-level blocks into multi-page buckets strictly within usableHpx
    const blocks = Array.from(measureBox.childNodes).filter((node) => {
      if (node.nodeType === 1) return true;
      if (node.nodeType === 3 && (node.textContent || '').trim().length > 0) return true;
      return false;
    });

    const pages: Node[][] = [];
    let currentBucket: Node[] = [];
    let currentHeight = 0;

    // Reserve small breathing space if user enables signature/date on final page
    const sigReservePx = settings.signatureDataUrl || settings.signatureName ? 68 : 0;

    for (const node of blocks) {
      let h = 24;
      if (node.nodeType === 1) {
        const el = node as HTMLElement;
        const cs = window.getComputedStyle(el);
        const mt = parseFloat(cs.marginTop) || 0;
        const mb = parseFloat(cs.marginBottom) || 0;
        h = Math.max(12, el.getBoundingClientRect().height + mt + mb);
      } else {
        const wrap = document.createElement('p');
        wrap.textContent = node.textContent;
        measureBox.appendChild(wrap);
        h = Math.max(14, wrap.getBoundingClientRect().height + 8);
        measureBox.removeChild(wrap);
      }

      if (currentBucket.length > 0 && currentHeight + h > usableHpx - 6) {
        pages.push(currentBucket);
        currentBucket = [node];
        currentHeight = h;
      } else {
        currentBucket.push(node);
        currentHeight += h;
      }
    }

    if (currentBucket.length > 0) {
      pages.push(currentBucket);
    }
    if (pages.length === 0) {
      pages.push([]);
    }
    // Check if signature block pushes last page over usable height
    if (sigReservePx > 0 && currentHeight + sigReservePx > usableHpx && pages[pages.length - 1].length > 1) {
      const moved = pages[pages.length - 1].pop();
      if (moved) pages.push([moved]);
    }

    const overlays: RenderedOverlayPage[] = [];
    for (let i = 0; i < pages.length; i++) {
      const pageDiv = document.createElement('div');
      pageDiv.className = 'slh-rich';
      pageDiv.style.cssText = `width:${Math.round(usableWpx)}px; min-height:${Math.round(usableHpx)}px; background:transparent; padding:0; margin:0; position:relative;`;
      for (const node of pages[i]) {
        const cloned =
          node.nodeType === 3
            ? (() => {
                const p = document.createElement('p');
                p.textContent = node.textContent;
                return p;
              })()
            : node.cloneNode(true);
        pageDiv.appendChild(cloned);
      }

      host.innerHTML = '';
      host.appendChild(style);
      host.appendChild(pageDiv);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

      const rendered = await html2canvas(pageDiv, {
        scale,
        backgroundColor: null, // CRITICAL: transparent so vector letterhead stays crystal clear
        logging: false,
        useCORS: true,
        allowTaint: true,
        width: Math.max(1, Math.round(usableWpx)),
        height: Math.max(1, Math.round(usableHpx)),
      });

      const finalCanvas = settings.colorMode === 'grayscale' ? grayscaleCanvas(rendered) : rendered;
      overlays.push({
        pageNumber: i + 1,
        widthPx: Math.round(usableWpx),
        heightPx: Math.round(usableHpx),
        dataUrl: finalCanvas.toDataURL('image/png'),
        sourceKind: 'text',
      });
    }

    return overlays;
  } finally {
    host.remove();
  }
}

/**
 * Optimizes a DOCX to match the exact letterhead printable box and renders
 * transparent multi-page overlays via docx-preview.
 */
async function renderDocxOverlays(
  docxBuffer: ArrayBuffer,
  fileName: string,
  targetWmm: number,
  targetHmm: number,
  settings: StudioSettings
): Promise<{
  overlays: RenderedOverlayPage[];
  optimizedDocxBuffer: ArrayBuffer;
  estimatedFontPt: number;
  sourcePageCount: number;
}> {
  const analysis = await analyzeDocxBuffer(docxBuffer, fileName);
  const customSettings = {
    mode: settings.fitMode === 'compact' ? 'maximum' : settings.fitMode === 'smart' ? 'smart' : 'standard',
    minFontPt: settings.fitMode === 'compact' ? 8 : 9,
    pageSize: 'a4',
    orientation: targetWmm > targetHmm ? 'landscape' : 'portrait',
    margins: 'custom',
    customMarginsMm: { ...settings.marginsMm },
    lineSpacing: settings.fitMode === 'compact' ? 1.05 : settings.fitMode === 'smart' ? 1.12 : 'auto',
    preserveFont: true,
    preserveColors: settings.colorMode === 'color',
  } as const;

  const profile = getDocxProfileForLetterhead(settings.fitMode, settings.marginsMm.top);
  const opt = await optimizeDocxBuffer(docxBuffer, analysis, customSettings, profile);

  // Render optimized DOCX transparently via docx-preview so vector letterhead shows behind
  const pageWpx = Math.max(180, Math.round(targetWmm * MM_TO_PX_96));
  const pageHpx = Math.max(220, Math.round(targetHmm * MM_TO_PX_96));
  const host = document.createElement('div');
  host.id = `slh-docx-${Math.random().toString(36).slice(2, 8)}`;
  host.style.cssText = `position:fixed;left:-16000px;top:0;width:${pageWpx + 80}px;background:transparent;color:#000;pointer-events:none;z-index:-9999;`;

  const styleHost = document.createElement('div');
  const bodyHost = document.createElement('div');
  const transparentOverride = document.createElement('style');
  transparentOverride.textContent = `
    #${host.id} .docx-wrapper { background: transparent !important; padding: 0 !important; margin: 0 !important; display: block !important; }
    #${host.id} section.docx { background: transparent !important; box-shadow: none !important; margin: 0 !important; }
    #${host.id} table { border-collapse: collapse; }
    #${host.id} img { max-width: 100%; height: auto; }
  `;

  host.appendChild(styleHost);
  host.appendChild(transparentOverride);
  host.appendChild(bodyHost);
  document.body.appendChild(host);

  try {
    await renderAsync(opt.buffer.slice(0), bodyHost, styleHost, {
      className: 'docx',
      inWrapper: true,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreFonts: false,
      breakPages: true,
      ignoreLastRenderedPageBreak: true,
      experimental: true,
      trimXmlDeclaration: true,
      useBase64URL: true,
      renderHeaders: false,
      renderFooters: false,
      renderFootnotes: true,
      renderEndnotes: true,
      renderComments: false,
      renderChanges: false,
    });

    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready.catch(() => {});
    }
    await waitForImages(bodyHost);
    await new Promise((r) => window.setTimeout(r, 220));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    let sections = Array.from(bodyHost.querySelectorAll('section.docx')) as HTMLElement[];
    if (sections.length === 0) sections = [bodyHost];
    sections = sections.filter((s, idx) => {
      if (idx === 0) return true;
      const t = (s.innerText || s.textContent || '').replace(/\u00A0/g, ' ').trim();
      return t.length > 0 || s.querySelector('img, svg, table') !== null;
    });

    const scale = settings.printQuality === 'high' ? 2 : 1.4;
    const overlays: RenderedOverlayPage[] = [];

    for (let i = 0; i < sections.length; i++) {
      const sec = sections[i];
      const cssW = Math.max(1, sec.offsetWidth || pageWpx);
      const cssH = Math.max(1, sec.offsetHeight || pageHpx);

      const canvas = await html2canvas(sec, {
        scale: Math.max(1, Math.min(scale, 3600 / Math.max(cssW, cssH))),
        backgroundColor: null,
        logging: false,
        useCORS: true,
        allowTaint: true,
        width: cssW,
        height: cssH,
      });

      const finalCanvas = settings.colorMode === 'grayscale' ? grayscaleCanvas(canvas) : canvas;
      overlays.push({
        pageNumber: i + 1,
        widthPx: cssW,
        heightPx: cssH,
        dataUrl: finalCanvas.toDataURL('image/png'),
        sourceKind: 'docx',
      });
    }

    return {
      overlays,
      optimizedDocxBuffer: opt.buffer,
      estimatedFontPt: opt.summary.estimatedBodyFontPt,
      sourcePageCount: Math.max(1, sections.length),
    };
  } finally {
    host.remove();
  }
}

function detectCanvasInkBox(canvas: HTMLCanvasElement): PdfCropBoxNorm | null {
  const w = canvas.width;
  const h = canvas.height;
  if (w < 20 || h < 20) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const { data } = ctx.getImageData(0, 0, w, h);

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      const idx = rowOff + x * 4;
      const a = data[idx + 3];
      if (a < 18) continue;
      // Ignore near-pure white pixels if an opaque white box was drawn inside the PDF
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      if (r > 246 && g > 246 && b > 246) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }

  if (maxX <= minX + 10 || maxY <= minY + 10) return null;

  // Add subtle 1.8% breathing buffer around actual ink
  const padX = w * 0.018;
  const padY = h * 0.018;
  const x0 = Math.max(0, (minX - padX) / w);
  const y0 = Math.max(0, (minY - padY) / h);
  const x1 = Math.min(1, (maxX + padX) / w);
  const y1 = Math.min(1, (maxY + padY) / h);

  // Skip negligible trims (< 5% area saved)
  if ((x1 - x0) * (y1 - y0) > 0.94 || x1 - x0 < 0.25 || y1 - y0 < 0.25) {
    return null;
  }
  return { x0, y0, x1, y1 };
}

async function renderPdfContentThumbnails(
  buffer: ArrayBuffer,
  autoTrimMargins: boolean,
  maxPages = 16
): Promise<{
  thumbs: string[];
  pageCount: number;
  cropBox: PdfCropBoxNorm | null;
}> {
  const task = pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)) });
  const doc = await task.promise;
  try {
    const rawCanvases: HTMLCanvasElement[] = [];
    const count = Math.min(doc.numPages, maxPages);
    for (let p = 1; p <= count; p++) {
      const page = await doc.getPage(p);
      const baseVp = page.getViewport({ scale: 1 });
      const scale = Math.max(0.6, Math.min(1.6, 760 / Math.max(1, baseVp.width)));
      const vp = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(vp.width));
      canvas.height = Math.max(1, Math.round(vp.height));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp, canvas, background: 'rgba(0,0,0,0)' }).promise;
        rawCanvases.push(canvas);
      }
    }

    // Union ink bounding box across up to first 3 pages so trimming never clips content
    let unionCrop: PdfCropBoxNorm | null = null;
    if (autoTrimMargins && rawCanvases.length > 0) {
      for (let i = 0; i < Math.min(3, rawCanvases.length); i++) {
        const box = detectCanvasInkBox(rawCanvases[i]);
        if (!box) {
          unionCrop = null;
          break;
        }
        unionCrop = unionCrop
          ? {
              x0: Math.min(unionCrop.x0, box.x0),
              y0: Math.min(unionCrop.y0, box.y0),
              x1: Math.max(unionCrop.x1, box.x1),
              y1: Math.max(unionCrop.y1, box.y1),
            }
          : box;
      }
      if (unionCrop && (unionCrop.x1 - unionCrop.x0) * (unionCrop.y1 - unionCrop.y0) > 0.94) {
        unionCrop = null;
      }
    }

    const thumbs = rawCanvases.map((src) => {
      if (!unionCrop) return src.toDataURL('image/png');
      const sx = Math.floor(unionCrop.x0 * src.width);
      const sy = Math.floor(unionCrop.y0 * src.height);
      const sw = Math.max(20, Math.round((unionCrop.x1 - unionCrop.x0) * src.width));
      const sh = Math.max(20, Math.round((unionCrop.y1 - unionCrop.y0) * src.height));
      const cropped = document.createElement('canvas');
      cropped.width = sw;
      cropped.height = sh;
      const cCtx = cropped.getContext('2d');
      if (cCtx) {
        cCtx.clearRect(0, 0, sw, sh);
        cCtx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
      }
      return cropped.toDataURL('image/png');
    });

    return { thumbs, pageCount: doc.numPages, cropBox: unionCrop };
  } finally {
    await doc.destroy();
  }
}

export function runQualityChecks(
  letterhead: LetterheadAsset | null,
  settings: StudioSettings,
  pageCount: number,
  effectiveScalePct: number,
  estimatedFontPt: number | null,
  contentKind: ContentSourceKind
): QualityIssue[] {
  const issues: QualityIssue[] = [];
  const target = getTargetPageDimsMm(settings);

  if (!letterhead && !settings.physicalPrintMode) {
    issues.push({
      severity: 'warning',
      title: 'No letterhead uploaded',
      detail: 'Output pages will use a plain white background until you upload a letterhead template.',
    });
  } else if (letterhead && letterhead.detectionConfidence === 'low') {
    issues.push({
      severity: 'warning',
      title: 'Uncertain letterhead detection',
      detail: letterhead.detectionNote,
    });
  }

  if (letterhead && !settings.allowOverlap) {
    const effTop = settings.marginsMm.top + settings.offsetYmm;
    const effBottom = settings.marginsMm.bottom - settings.offsetYmm;
    if (effTop < letterhead.detectedMarginsMm.top - 2) {
      issues.push({
        severity: 'warning',
        title: 'Header / logo collision risk',
        detail: `Content starts at ${Math.round(effTop)} mm from top, above the detected header zone (${letterhead.detectedMarginsMm.top} mm).`,
      });
    }
    if (effBottom < letterhead.detectedMarginsMm.bottom - 2) {
      issues.push({
        severity: 'warning',
        title: 'Footer overlap risk',
        detail: `Bottom space (${Math.round(effBottom)} mm) enters the detected footer zone (${letterhead.detectedMarginsMm.bottom} mm).`,
      });
    }
  }

  if (settings.physicalPrintMode) {
    issues.push({
      severity: 'ok',
      title: 'Physical letterhead mode active',
      detail: 'The uploaded letterhead background will NOT be printed or exported in the final PDF.',
    });
  }

  if (estimatedFontPt !== null && estimatedFontPt < 8.5) {
    issues.push({
      severity: 'warning',
      title: 'Small text size',
      detail: `Estimated font size (~${estimatedFontPt} pt) is below 8.5 pt. Switch to Standard mode for larger text.`,
    });
  }

  if (effectiveScalePct < 70) {
    issues.push({
      severity: 'warning',
      title: 'Scaled significantly',
      detail: `Content is scaled to ${effectiveScalePct}% to fit safely inside the printable box.`,
    });
  }

  if (contentKind === 'docx') {
    issues.push({
      severity: 'ok',
      title: 'DOCX browser rendering note',
      detail: 'Preview uses browser-compatible DOCX layout; download the optimized .docx to fine-tune in Word if needed.',
    });
  }

  const printableW = target.w - settings.marginsMm.left - settings.marginsMm.right;
  const printableH = target.h - settings.marginsMm.top - settings.marginsMm.bottom;
  if (printableW < 60 || printableH < 80) {
    issues.push({
      severity: 'error',
      title: 'Printable area too narrow',
      detail: `Safe margins leave only ${Math.round(printableW)}×${Math.round(printableH)} mm. Reduce margins to fit content.`,
    });
  }

  if (!issues.some((i) => i.severity === 'error' || i.severity === 'warning')) {
    issues.push({
      severity: 'ok',
      title: 'Ready to print',
      detail: `${pageCount} ${pageCount === 1 ? 'page' : 'pages'} verified at ${target.w}×${target.h} mm (${settings.orientation}).`,
    });
  }

  return issues;
}

export async function buildPreviewData(input: BuildInput): Promise<ComposedPreviewData> {
  const target = getTargetPageDimsMm(input.settings);
  const usableWmm = Math.max(40, target.w - input.settings.marginsMm.left - input.settings.marginsMm.right);
  const usableHmm = Math.max(50, target.h - input.settings.marginsMm.top - input.settings.marginsMm.bottom);
  const usableWpx = usableWmm * MM_TO_PX_96;
  const usableHpx = usableHmm * MM_TO_PX_96;

  if (input.contentKind === 'pdf' && input.pdfBuffer) {
    input.onProgress?.('Analyzing & fitting PDF content inside letterhead...');
    const { thumbs, pageCount, cropBox } = await renderPdfContentThumbnails(
      input.pdfBuffer,
      Boolean(input.settings.autoTrimPdfMargins)
    );
    // Estimate scale of first PDF page (cropped to ink box if trimmed) inside printable box
    const srcDoc = await PDFDocument.load(input.pdfBuffer.slice(0), { ignoreEncryption: false });
    const first = srcDoc.getPage(0).getSize();
    const effWpt = cropBox ? Math.max(40, first.width * (cropBox.x1 - cropBox.x0)) : first.width;
    const effHpt = cropBox ? Math.max(40, first.height * (cropBox.y1 - cropBox.y0)) : first.height;
    const fitScale = Math.min(
      (usableWmm * MM_TO_PT) / Math.max(1, effWpt),
      (usableHmm * MM_TO_PT) / Math.max(1, effHpt)
    );
    const effScale = Math.round(fitScale * (input.settings.scalePct / 100) * 100);
    return {
      pageCount,
      sourcePageCount: pageCount,
      targetWidthMm: target.w,
      targetHeightMm: target.h,
      overlayPages: [],
      pdfSourceThumbnails: thumbs,
      pdfCropBoxNorm: cropBox,
      optimizedDocxBuffer: null,
      effectiveScalePct: effScale,
      estimatedFontPt: null,
      qualityIssues: runQualityChecks(input.letterhead, input.settings, pageCount, effScale, null, 'pdf'),
    };
  }

  if (input.contentKind === 'docx' && input.docxBuffer) {
    input.onProgress?.('Adjusting Word document to letterhead printable area...');
    const { overlays, optimizedDocxBuffer, estimatedFontPt, sourcePageCount } =
      await renderDocxOverlays(
        input.docxBuffer,
        input.docxFileName,
        target.w,
        target.h,
        input.settings
      );
    return {
      pageCount: overlays.length,
      sourcePageCount,
      targetWidthMm: target.w,
      targetHeightMm: target.h,
      overlayPages: overlays,
      pdfSourceThumbnails: [],
      optimizedDocxBuffer,
      effectiveScalePct: input.settings.scalePct,
      estimatedFontPt,
      qualityIssues: runQualityChecks(
        input.letterhead,
        input.settings,
        overlays.length,
        input.settings.scalePct,
        estimatedFontPt,
        'docx'
      ),
    };
  }

  // Normal rich text
  input.onProgress?.('Paginating text inside letterhead safe area...');
  const overlays = await renderRichTextOverlays(input.textHtml, usableWpx, usableHpx, input.settings);
  const estPt = Math.round((input.settings.textFontSizePt || input.settings.autoTextFontPt || 10.5) * 10) / 10;
  return {
    pageCount: overlays.length,
    sourcePageCount: overlays.length,
    targetWidthMm: target.w,
    targetHeightMm: target.h,
    overlayPages: overlays,
    pdfSourceThumbnails: [],
    pdfCropBoxNorm: null,
    optimizedDocxBuffer: null,
    effectiveScalePct: input.settings.scalePct,
    estimatedFontPt: estPt,
    qualityIssues: runQualityChecks(
      input.letterhead,
      input.settings,
      overlays.length,
      input.settings.scalePct,
      estPt,
      'text'
    ),
  };
}

async function dataUrlToBytes(dataUrl: string): Promise<Uint8Array> {
  const res = await fetch(dataUrl);
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

async function convertImageBytesGrayscalePng(bytes: ArrayBuffer, mimeType: string): Promise<Uint8Array> {
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed.'));
      el.src = url;
    });
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const gs = grayscaleCanvas(c);
    const outBlob = await new Promise<Blob>((resolve, reject) => {
      gs.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encode failed'))), 'image/png');
    });
    return new Uint8Array(await outBlob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Exports the final print-ready PDF using pdf-lib.
 * - Preserves VECTOR PDF letterheads AND VECTOR PDF content pages via embedPage/embedPages!
 * - In Physical Letterhead Printing Mode, completely omits the letterhead background!
 * - Adds optional page numbers, date stamp, signature, confidential mark, and watermark.
 */
export async function exportFinalLetterheadPdf(
  input: BuildInput,
  previewData: ComposedPreviewData
): Promise<Blob> {
  const { letterhead, settings } = input;
  const targetMm = getTargetPageDimsMm(settings);
  const pageWpt = targetMm.w * MM_TO_PT;
  const pageHpt = targetMm.h * MM_TO_PT;

  const outDoc = await PDFDocument.create();
  outDoc.setCreator('LoveYouTools Smart Letterhead Studio');
  const helv = await outDoc.embedFont(StandardFonts.Helvetica);
  const helvBold = await outDoc.embedFont(StandardFonts.HelveticaBold);

  // Pre-embed letterhead pages ONCE (vector when PDF!)
  const skipBg = settings.physicalPrintMode || !letterhead;
  let lhFirstPdfPage: Awaited<ReturnType<typeof outDoc.embedPage>> | null = null;
  let lhSecondPdfPage: Awaited<ReturnType<typeof outDoc.embedPage>> | null = null;
  let lhFirstImg: Awaited<ReturnType<typeof outDoc.embedPng>> | null = null;
  let lhSecondImg: Awaited<ReturnType<typeof outDoc.embedPng>> | null = null;

  if (!skipBg && letterhead) {
    if (letterhead.kind === 'pdf') {
      const lhSrc = await PDFDocument.load(letterhead.rawBytes.slice(0));
      lhFirstPdfPage = await outDoc.embedPage(lhSrc.getPage(0));
      if (settings.letterheadMode === 'different-subsequent' && lhSrc.getPageCount() >= 2) {
        lhSecondPdfPage = await outDoc.embedPage(lhSrc.getPage(1));
      }
    } else {
      const imgBytes =
        settings.colorMode === 'grayscale'
          ? await convertImageBytesGrayscalePng(letterhead.rawBytes, letterhead.mimeType)
          : new Uint8Array(letterhead.rawBytes.slice(0));
      lhFirstImg =
        settings.colorMode === 'grayscale' || letterhead.mimeType === 'image/png'
          ? await outDoc.embedPng(imgBytes)
          : await outDoc.embedJpg(imgBytes);
    }

    // Optional separately uploaded continuation template for page 2+
    if (
      settings.letterheadMode === 'different-subsequent' &&
      !lhSecondPdfPage &&
      letterhead.continuationRawBytes
    ) {
      if (letterhead.continuationKind === 'pdf') {
        const contSrc = await PDFDocument.load(letterhead.continuationRawBytes.slice(0));
        lhSecondPdfPage = await outDoc.embedPage(contSrc.getPage(0));
      } else {
        const mime = letterhead.continuationMimeType || 'image/png';
        const imgBytes =
          settings.colorMode === 'grayscale'
            ? await convertImageBytesGrayscalePng(letterhead.continuationRawBytes, mime)
            : new Uint8Array(letterhead.continuationRawBytes.slice(0));
        lhSecondImg =
          settings.colorMode === 'grayscale' || mime === 'image/png'
            ? await outDoc.embedPng(imgBytes)
            : await outDoc.embedJpg(imgBytes);
      }
    }
  }

  // Optional signature image
  let sigImg: Awaited<ReturnType<typeof outDoc.embedPng>> | null = null;
  if (settings.signatureDataUrl) {
    try {
      const sBytes = await dataUrlToBytes(settings.signatureDataUrl);
      sigImg = settings.signatureDataUrl.startsWith('data:image/jpeg')
        ? await outDoc.embedJpg(sBytes)
        : await outDoc.embedPng(sBytes);
    } catch {
      sigImg = null;
    }
  }

  // Prepare vector PDF source pages if contentKind === 'pdf' (with vector crop boundingBox when trimmed)
  let embeddedContentPdfPages: Awaited<ReturnType<typeof outDoc.embedPages>> = [];
  if (input.contentKind === 'pdf' && input.pdfBuffer) {
    const srcDoc = await PDFDocument.load(input.pdfBuffer.slice(0), { ignoreEncryption: false });
    const srcPages = srcDoc.getPages();
    const crop = settings.autoTrimPdfMargins ? previewData.pdfCropBoxNorm : null;
    if (crop) {
      const boxes = srcPages.map((p) => {
        const { width, height } = p.getSize();
        const left = Math.max(0, Math.min(width - 20, crop.x0 * width));
        const right = Math.max(left + 20, Math.min(width, crop.x1 * width));
        const top = Math.max(20, Math.min(height, (1 - crop.y0) * height));
        const bottom = Math.max(0, Math.min(top - 20, (1 - crop.y1) * height));
        return { left, bottom, right, top };
      });
      embeddedContentPdfPages = await outDoc.embedPages(srcPages, boxes);
    } else {
      embeddedContentPdfPages = await outDoc.embedPages(srcPages);
    }
  }

  const totalPages = Math.max(
    1,
    input.contentKind === 'pdf' ? embeddedContentPdfPages.length : previewData.overlayPages.length
  );

  const mLeftPt = settings.marginsMm.left * MM_TO_PT;
  const mRightPt = settings.marginsMm.right * MM_TO_PT;
  const mTopPt = settings.marginsMm.top * MM_TO_PT;
  const mBottomPt = settings.marginsMm.bottom * MM_TO_PT;
  const offsetXpt = settings.offsetXmm * MM_TO_PT;
  const offsetYpt = settings.offsetYmm * MM_TO_PT;
  const userScale = Math.max(0.5, Math.min(1.3, settings.scalePct / 100));

  const usableWpt = Math.max(40, pageWpt - mLeftPt - mRightPt);
  const usableHpt = Math.max(40, pageHpt - mTopPt - mBottomPt);

  const drawBgOnPage = (page: ReturnType<typeof outDoc.addPage>, pageIndex: number) => {
    if (skipBg) return;
    if (settings.letterheadMode === 'first-page-only' && pageIndex > 0) return;

    const useSecond = settings.letterheadMode === 'different-subsequent' && pageIndex > 0;
    const pdfBg = useSecond ? (lhSecondPdfPage || lhFirstPdfPage) : lhFirstPdfPage;
    const imgBg = useSecond ? (lhSecondImg || lhFirstImg) : lhFirstImg;

    if (pdfBg) {
      const s = Math.min(pageWpt / pdfBg.width, pageHpt / pdfBg.height);
      const dw = pdfBg.width * s;
      const dh = pdfBg.height * s;
      page.drawPage(pdfBg, { x: (pageWpt - dw) / 2, y: (pageHpt - dh) / 2, width: dw, height: dh });
    } else if (imgBg) {
      const fit = settings.imagePosition === 'cover' ? Math.max : Math.min;
      const s = fit(pageWpt / imgBg.width, pageHpt / imgBg.height);
      const dw = imgBg.width * s;
      const dh = imgBg.height * s;
      page.drawImage(imgBg, { x: (pageWpt - dw) / 2, y: (pageHpt - dh) / 2, width: dw, height: dh });
    }
  };

  for (let i = 0; i < totalPages; i++) {
    const page = outDoc.addPage([pageWpt, pageHpt]);
    drawBgOnPage(page, i);

    // Optional watermark behind content
    if (settings.watermarkText.trim()) {
      const wmText = settings.watermarkText.trim();
      const wmSize = 38;
      const tw = helvBold.widthOfTextAtSize(wmText, wmSize);
      page.drawText(wmText, {
        x: (pageWpt - tw * 0.72) / 2,
        y: pageHpt * 0.42,
        size: wmSize,
        font: helvBold,
        color: rgb(0.55, 0.55, 0.55),
        opacity: 0.14,
        rotate: degrees(32),
      });
    }

    // Draw document content
    if (input.contentKind === 'pdf' && embeddedContentPdfPages[i]) {
      const ep = embeddedContentPdfPages[i];
      const fitScale = Math.min(usableWpt / Math.max(1, ep.width), usableHpt / Math.max(1, ep.height));
      const finalScale = fitScale * userScale;
      const dw = ep.width * finalScale;
      const dh = ep.height * finalScale;
      const x = mLeftPt + (usableWpt - dw) / 2 + offsetXpt;
      const y = mBottomPt + usableHpt - dh - offsetYpt;
      page.drawPage(ep, { x, y, width: dw, height: dh });
    } else if (previewData.overlayPages[i]) {
      const ov = previewData.overlayPages[i];
      const ovBytes = await dataUrlToBytes(ov.dataUrl);
      const embedded = await outDoc.embedPng(ovBytes);
      if (ov.sourceKind === 'docx') {
        const dw = pageWpt * userScale;
        const dh = pageHpt * userScale;
        page.drawImage(embedded, {
          x: (pageWpt - dw) / 2 + offsetXpt,
          y: (pageHpt - dh) / 2 - offsetYpt,
          width: dw,
          height: dh,
        });
      } else {
        const dw = usableWpt * userScale;
        const dh = usableHpt * userScale;
        page.drawImage(embedded, {
          x: mLeftPt + (usableWpt - dw) / 2 + offsetXpt,
          y: mBottomPt + usableHpt - dh - offsetYpt,
          width: dw,
          height: dh,
        });
      }
    }

    // Date stamp on first page inside safe area
    if (i === 0 && settings.showDateStamp && settings.dateText.trim()) {
      const dt = `Date: ${settings.dateText.trim()}`;
      const dw = helv.widthOfTextAtSize(dt, 9.5);
      page.drawText(dt, {
        x: pageWpt - mRightPt - dw + offsetXpt,
        y: pageHpt - mTopPt - 10 - offsetYpt,
        size: 9.5,
        font: helv,
        color: rgb(0.22, 0.22, 0.22),
      });
    }

    // Signature block on final page inside safe bottom zone
    if (i === totalPages - 1 && (sigImg || settings.signatureName.trim())) {
      const blockW = 140;
      const sigX =
        settings.signatureAlign === 'left'
          ? mLeftPt + offsetXpt
          : pageWpt - mRightPt - blockW + offsetXpt;
      const baseY = mBottomPt + 10 - offsetYpt;
      if (sigImg) {
        const s = Math.min(120 / sigImg.width, 38 / sigImg.height);
        page.drawImage(sigImg, {
          x: sigX,
          y: baseY + (settings.signatureName ? 22 : 2),
          width: sigImg.width * s,
          height: sigImg.height * s,
        });
      }
      if (settings.signatureName.trim()) {
        page.drawText(settings.signatureName.trim(), {
          x: sigX,
          y: baseY + 10,
          size: 9.5,
          font: helvBold,
          color: rgb(0.15, 0.15, 0.15),
        });
      }
      if (settings.signatureTitle.trim()) {
        page.drawText(settings.signatureTitle.trim(), {
          x: sigX,
          y: baseY,
          size: 8,
          font: helv,
          color: rgb(0.38, 0.38, 0.38),
        });
      }
    }

    // Confidential stamp
    if (settings.confidentialStamp) {
      const label = 'CONFIDENTIAL';
      const lw = helvBold.widthOfTextAtSize(label, 9);
      const cx = pageWpt - mRightPt - lw - 12;
      const cy = pageHpt - Math.max(18, mTopPt - 18);
      page.drawRectangle({
        x: cx - 5,
        y: cy - 3,
        width: lw + 10,
        height: 14,
        borderColor: settings.colorMode === 'grayscale' ? rgb(0.35, 0.35, 0.35) : rgb(0.75, 0.15, 0.15),
        borderWidth: 1,
      });
      page.drawText(label, {
        x: cx,
        y: cy,
        size: 9,
        font: helvBold,
        color: settings.colorMode === 'grayscale' ? rgb(0.35, 0.35, 0.35) : rgb(0.75, 0.15, 0.15),
      });
    }

    // Page numbering tucked cleanly inside bottom safe margin
    if (settings.showPageNumbers) {
      const txt = `Page ${i + 1} of ${totalPages}`;
      const tw = helv.widthOfTextAtSize(txt, 8.5);
      page.drawText(txt, {
        x: (pageWpt - tw) / 2,
        y: Math.max(10, mBottomPt + 2),
        size: 8.5,
        font: helv,
        color: rgb(0.35, 0.35, 0.35),
      });
    }
  }

  const outBytes = await outDoc.save();
  const copy = new ArrayBuffer(outBytes.byteLength);
  new Uint8Array(copy).set(outBytes);
  void mmToTwips;
  return new Blob([copy], { type: 'application/pdf' });
}

export function printPdfBlobDirectly(pdfBlob: Blob): void {
  const url = URL.createObjectURL(pdfBlob);
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  iframe.src = url;
  document.body.appendChild(iframe);
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      // Fallback: prompt user to download PDF if browser blocks iframe print
    }
    window.setTimeout(() => {
      iframe.remove();
      URL.revokeObjectURL(url);
    }, 60_000);
  };
}
