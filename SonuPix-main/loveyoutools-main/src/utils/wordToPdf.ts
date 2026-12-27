import { renderAsync } from 'docx-preview';
import html2canvas from 'html2canvas-pro';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { encryptPdf } from './pdfDecryption';

export type WordToPdfDpi = '150' | '200' | '300';

export interface WordToPdfOptions {
  dpi: WordToPdfDpi;
  renderHeaders: boolean;
  renderFooters: boolean;
  password?: string;
  onProgress?: (pct: number, status: string) => void;
}

export interface WordToPdfPagePreview {
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  orientation: 'Portrait' | 'Landscape';
  dataUrl: string;
}

export interface WordToPdfStats {
  pages: number;
  tables: number;
  images: number;
  widthPt: number;
  heightPt: number;
  orientationSummary: string;
}

export interface WordToPdfResult {
  pdfBlob: Blob;
  pdfUrl: string;
  rawPdfBytes: Uint8Array;
  isPasswordProtected: boolean;
  fileName: string;
  pagePreviews: WordToPdfPagePreview[];
  stats: WordToPdfStats;
}

function uint8ToPdfBlob(bytes: Uint8Array): Blob {
  const buf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buf).set(bytes);
  return new Blob([buf], { type: 'application/pdf' });
}

export async function buildProtectedPdfBlob(
  rawPdfBytes: Uint8Array,
  password?: string
): Promise<{ blob: Blob; isProtected: boolean }> {
  const trimmed = password?.trim() ?? '';
  if (!trimmed) {
    return { blob: uint8ToPdfBlob(rawPdfBytes), isProtected: false };
  }
  const encryptedBytes = await encryptPdf(rawPdfBytes, trimmed);
  return { blob: uint8ToPdfBlob(encryptedBytes), isProtected: true };
}

function getDpiScale(dpi: WordToPdfDpi, cssW: number, cssH: number): number {
  const baseScale = dpi === '300' ? 3 : dpi === '200' ? 2.1 : 1.6;
  // Keep canvas safely below common browser 16MP / 4800px limits on oversized pages
  const maxDim = Math.max(cssW, cssH, 1);
  const maxAllowedScale = 4400 / maxDim;
  return Math.max(1, Math.min(baseScale, maxAllowedScale));
}

function isBlankPageSection(section: HTMLElement): boolean {
  const text = (section.innerText || section.textContent || '').replace(/\u00A0/g, ' ').trim();
  if (text.length > 0) return false;
  if (section.querySelector('img, svg, canvas, table, hr, video, object')) return false;
  return true;
}

async function waitForImages(container: HTMLElement): Promise<void> {
  const imgs = Array.from(container.querySelectorAll('img'));
  if (imgs.length === 0) return;
  await Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) {
            if (typeof img.decode === 'function') {
              img.decode().catch(() => {}).finally(resolve);
            } else {
              resolve();
            }
            return;
          }
          const timer = window.setTimeout(resolve, 3500);
          const done = () => {
            window.clearTimeout(timer);
            resolve();
          };
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
        })
    )
  );
}

function canvasToPngUint8Array(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode rendered page image.'));
        return;
      }
      blob
        .arrayBuffer()
        .then((buf) => resolve(new Uint8Array(buf)))
        .catch(reject);
    }, 'image/png');
  });
}

function buildPreviewDataUrl(canvas: HTMLCanvasElement): string {
  // Keep crisp high-DPI data URL for zoomed popup inspection
  const maxPreviewWidth = 1700;
  if (canvas.width <= maxPreviewWidth) {
    return canvas.toDataURL('image/png');
  }
  const ratio = maxPreviewWidth / canvas.width;
  const previewCanvas = document.createElement('canvas');
  previewCanvas.width = maxPreviewWidth;
  previewCanvas.height = Math.max(1, Math.round(canvas.height * ratio));
  const ctx = previewCanvas.getContext('2d');
  if (!ctx) return canvas.toDataURL('image/png');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, previewCanvas.width, previewCanvas.height);
  return previewCanvas.toDataURL('image/png');
}

export async function convertWordToPdf(
  file: File,
  options: WordToPdfOptions
): Promise<WordToPdfResult> {
  const { dpi, renderHeaders, renderFooters, onProgress } = options;

  onProgress?.(6, 'Reading Word document...');
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (bytes.length < 4) {
    throw new Error('The selected file is empty or corrupted.');
  }

  // Detect legacy binary .doc or OLE2 encrypted Word container (D0 CF 11 E0 A1 B1 1A E1)
  const isOle2 =
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1;

  if (isOle2) {
    const ext = file.name.toLowerCase().split('.').pop();
    if (ext === 'docx') {
      throw new Error(
        'This .docx file appears to be password-protected/encrypted. Please remove the password in Microsoft Word and save an unlocked .docx file.'
      );
    }
    throw new Error(
      'Legacy binary .doc files are not supported directly in-browser. Please open the file in Microsoft Word, LibreOffice, or Google Docs and Save As .docx for exact 1:1 conversion.'
    );
  }

  // Validate OOXML ZIP signature (PK..)
  const isZip =
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06));

  if (!isZip) {
    throw new Error('Invalid Word (.docx) file. Please upload a valid .docx document.');
  }

  onProgress?.(14, 'Validating Word package & embedded media...');
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('Could not open .docx archive. The file may be corrupted or encrypted.');
  }

  if (zip.file('EncryptedPackage')) {
    throw new Error(
      'This Word document is encrypted. Please unlock and save it without password protection before converting.'
    );
  }

  if (!zip.file('word/document.xml')) {
    throw new Error('This file does not contain a valid Word document body (word/document.xml).');
  }

  // Create an isolated offscreen host so Tailwind CSS & dark-mode theme rules cannot alter Word styles
  const host = document.createElement('div');
  host.id = 'word-to-pdf-render-host';
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = [
    'position: fixed',
    'left: -14000px',
    'top: 0',
    'width: 1400px',
    'background: #ffffff',
    'color: #000000',
    'font-family: Calibri, "Segoe UI", Arial, "Noto Sans", "Noto Sans Devanagari", sans-serif',
    'line-height: normal',
    'pointer-events: none',
    'z-index: -9999',
  ].join('; ');

  const styleContainer = document.createElement('div');
  const bodyContainer = document.createElement('div');
  const overrideStyle = document.createElement('style');
  overrideStyle.textContent = `
    #word-to-pdf-render-host .docx-wrapper {
      background: transparent !important;
      padding: 0 !important;
      margin: 0 !important;
      display: block !important;
    }
    #word-to-pdf-render-host section.docx {
      box-shadow: none !important;
      margin: 0 !important;
      background-color: #ffffff;
      color: #000000;
    }
    #word-to-pdf-render-host img {
      display: inline-block;
      max-width: none;
    }
  `;

  host.appendChild(styleContainer);
  host.appendChild(overrideStyle);
  host.appendChild(bodyContainer);
  document.body.appendChild(host);

  try {
    onProgress?.(26, 'Rendering exact Word pages, tables & fonts...');

    await renderAsync(buffer, bodyContainer, styleContainer, {
      className: 'docx',
      inWrapper: true,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreFonts: false,
      breakPages: true,
      ignoreLastRenderedPageBreak: false,
      experimental: true,
      trimXmlDeclaration: true,
      useBase64URL: true,
      renderHeaders,
      renderFooters,
      renderFootnotes: true,
      renderEndnotes: true,
      renderComments: false,
      renderChanges: false,
    });

    // Wait for web fonts, docx-preview post-render tab-stop timer (500ms), and inline images
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready.catch(() => {});
    }
    await waitForImages(bodyContainer);
    await new Promise((resolve) => window.setTimeout(resolve, 600));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    let sections = Array.from(bodyContainer.querySelectorAll('section.docx')) as HTMLElement[];
    if (sections.length === 0) {
      sections = [bodyContainer];
    }

    // Trim accidental trailing blank section caused by final paragraph break
    while (sections.length > 1 && isBlankPageSection(sections[sections.length - 1])) {
      sections.pop();
    }

    const totalTables = bodyContainer.querySelectorAll('table').length;
    const totalImages = bodyContainer.querySelectorAll('img, svg').length;

    const pdfDoc = await PDFDocument.create();
    pdfDoc.setTitle(file.name.replace(/\.docx?$/i, ''));
    pdfDoc.setCreator('LoveYouTools Word to PDF');

    const pagePreviews: WordToPdfPagePreview[] = [];
    const orientations = new Set<'Portrait' | 'Landscape'>();

    for (let i = 0; i < sections.length; i++) {
      const section = sections[i];
      const pct = Math.round(36 + ((i + 0.2) / sections.length) * 56);
      onProgress?.(pct, `Converting page ${i + 1} of ${sections.length} (${dpi} DPI)...`);

      const rect = section.getBoundingClientRect();
      const cssW = Math.max(1, section.offsetWidth || Math.round(rect.width) || 794);
      const cssH = Math.max(1, section.offsetHeight || Math.round(rect.height) || 1123);

      // Convert CSS pixels (96 DPI) to exact PDF points (72 DPI)
      const widthPt = Math.round(((cssW * 72) / 96) * 100) / 100;
      const heightPt = Math.round(((cssH * 72) / 96) * 100) / 100;
      const orientation: 'Portrait' | 'Landscape' = cssW > cssH ? 'Landscape' : 'Portrait';
      orientations.add(orientation);

      const scale = getDpiScale(dpi, cssW, cssH);

      const canvas = await html2canvas(section, {
        scale,
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#ffffff',
        logging: false,
        width: cssW,
        height: cssH,
        windowWidth: Math.max(1400, cssW + 120),
        windowHeight: Math.max(900, cssH + 120),
        imageTimeout: 6000,
      });

      const pngBytes = await canvasToPngUint8Array(canvas);
      const embeddedImage = await pdfDoc.embedPng(pngBytes);
      const pdfPage = pdfDoc.addPage([widthPt, heightPt]);
      pdfPage.drawImage(embeddedImage, {
        x: 0,
        y: 0,
        width: widthPt,
        height: heightPt,
      });

      pagePreviews.push({
        pageNumber: i + 1,
        widthPt,
        heightPt,
        orientation,
        dataUrl: buildPreviewDataUrl(canvas),
      });

      // Yield briefly to keep browser UI responsive on multi-page documents
      await new Promise((resolve) => window.setTimeout(resolve, 10));
    }

    onProgress?.(95, 'Assembling final PDF document...');
    const rawPdfBytes = await pdfDoc.save();
    const trimmedPassword = options.password?.trim() ?? '';
    let finalBytes: Uint8Array = rawPdfBytes;
    let isPasswordProtected = false;
    if (trimmedPassword) {
      onProgress?.(98, 'Encrypting PDF with password...');
      finalBytes = await encryptPdf(rawPdfBytes, trimmedPassword);
      isPasswordProtected = true;
    }

    const pdfBlob = uint8ToPdfBlob(finalBytes);
    const pdfUrl = URL.createObjectURL(pdfBlob);

    const baseName = file.name.replace(/\.docx?$/i, '') || 'document';
    const firstPage = pagePreviews[0];
    const orientationSummary =
      orientations.size > 1
        ? 'Mixed'
        : orientations.values().next().value || 'Portrait';

    onProgress?.(100, 'Done!');

    return {
      pdfBlob,
      pdfUrl,
      rawPdfBytes,
      isPasswordProtected,
      fileName: `${baseName}.pdf`,
      pagePreviews,
      stats: {
        pages: pagePreviews.length,
        tables: totalTables,
        images: totalImages,
        widthPt: firstPage?.widthPt ?? 595,
        heightPt: firstPage?.heightPt ?? 842,
        orientationSummary,
      },
    };
  } finally {
    host.remove();
  }
}
