import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bold,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  FileText,
  Grid,
  Image as ImageIcon,
  Italic,
  Layers,
  Lock,
  Move,
  RefreshCw,
  RotateCw,
  Square,
  Type,
  Unlock,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import { checkIsPdfEncrypted, getDecryptedPdfBytes } from '../utils/pdfDecryption';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

type WmMode = 'text' | 'image';
type LayoutMode = 'single' | 'tiled';
type PageScope = 'all' | 'first' | 'odd' | 'even' | 'custom';
type PdfFontChoice = 'helvetica' | 'times' | 'courier';

const TEXT_PRESETS = ['CONFIDENTIAL', 'DRAFT', 'DO NOT COPY', 'APPROVED', 'SAMPLE', 'TOP SECRET'];
const COLOR_SWATCHES = ['#dc2626', '#1e293b', '#2563eb', '#059669', '#d97706', '#7c3aed', '#ffffff'];

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').padEnd(6, '0');
  const num = parseInt(clean.slice(0, 6), 16);
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

function parseCustomPages(input: string, maxPages: number): Set<number> {
  const out = new Set<number>();
  const trimmed = input.trim();
  if (!trimmed) return out;
  trimmed.split(',').forEach((part) => {
    const seg = part.trim();
    if (!seg) return;
    if (seg.includes('-')) {
      const [aStr, bStr] = seg.split('-');
      const a = parseInt(aStr, 10);
      const b = parseInt(bStr, 10);
      if (!Number.isNaN(a) && !Number.isNaN(b)) {
        for (let i = Math.max(1, a); i <= Math.min(maxPages, b); i++) out.add(i);
      }
    } else {
      const p = parseInt(seg, 10);
      if (!Number.isNaN(p) && p >= 1 && p <= maxPages) out.add(p);
    }
  });
  return out;
}

function isPageIncluded(pageNum: number, totalPages: number, scope: PageScope, customStr: string): boolean {
  if (scope === 'all') return true;
  if (scope === 'first') return pageNum === 1;
  if (scope === 'odd') return pageNum % 2 === 1;
  if (scope === 'even') return pageNum % 2 === 0;
  const set = parseCustomPages(customStr, totalPages);
  return set.size === 0 ? true : set.has(pageNum);
}

function buildCleanLogoCanvas(img: HTMLImageElement, removeWhiteBg: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || 400;
  c.height = img.naturalHeight || 400;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.drawImage(img, 0, 0, c.width, c.height);
  if (!removeWhiteBg) return c;

  const imgData = ctx.getImageData(0, 0, c.width, c.height);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const minC = Math.min(r, g, b);
    const maxC = Math.max(r, g, b);
    if (minC > 224 && maxC - minC < 28) {
      d[i + 3] = 0;
    } else if (minC > 192 && maxC - minC < 32) {
      const factor = (224 - minC) / 32;
      d[i + 3] = Math.round(d[i + 3] * Math.max(0, Math.min(1, factor)));
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return c;
}

function resolveWatermarkTokens(rawText: string, pageNum: number, totalPages: number): string {
  const dateStr = new Date().toLocaleDateString();
  return rawText
    .replace(/\{\{\s*page\s*\}\}/gi, String(pageNum))
    .replace(/\{\{\s*total\s*\}\}/gi, String(totalPages))
    .replace(/\{\{\s*date\s*\}\}/gi, dateStr);
}

function selectStandardFont(family: PdfFontChoice, bold: boolean, italic: boolean): StandardFonts {
  if (family === 'times') {
    if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
    if (bold) return StandardFonts.TimesRomanBold;
    if (italic) return StandardFonts.TimesRomanItalic;
    return StandardFonts.TimesRoman;
  }
  if (family === 'courier') {
    if (bold && italic) return StandardFonts.CourierBoldOblique;
    if (bold) return StandardFonts.CourierBold;
    if (italic) return StandardFonts.CourierOblique;
    return StandardFonts.Courier;
  }
  if (bold && italic) return StandardFonts.HelveticaBoldOblique;
  if (bold) return StandardFonts.HelveticaBold;
  if (italic) return StandardFonts.HelveticaOblique;
  return StandardFonts.Helvetica;
}

function cssFontFamily(family: PdfFontChoice): string {
  if (family === 'times') return 'Georgia, "Times New Roman", Times, serif';
  if (family === 'courier') return '"Courier New", Courier, monospace';
  return 'Helvetica, Arial, sans-serif';
}

export default function PdfWatermarkTool() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfBuffer, setPdfBuffer] = useState<ArrayBuffer | null>(null);
  const [docPassword, setDocPassword] = useState('');
  const [totalPages, setTotalPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [pagePts, setPagePts] = useState<{ w: number; h: number }>({ w: 595, h: 842 });
  const [renderingPage, setRenderingPage] = useState(false);

  // Watermark settings
  const [wmMode, setWmMode] = useState<WmMode>('text');
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('single');
  const [posX, setPosX] = useState(50); // % 5..95
  const [posY, setPosY] = useState(50); // % 5..95 from top
  const [tileDensity, setTileDensity] = useState(3); // 2..6 cols
  const [tileStagger, setTileStagger] = useState(true);
  const [rotationDeg, setRotationDeg] = useState(-35); // CSS clockwise degrees
  const [opacityPct, setOpacityPct] = useState(32); // 5..100

  // Text settings
  const [text, setText] = useState('CONFIDENTIAL');
  const [fontFamily, setFontFamily] = useState<PdfFontChoice>('helvetica');
  const [bold, setBold] = useState(true);
  const [italic, setItalic] = useState(false);
  const [fontSizePt, setFontSizePt] = useState(44);
  const [textColor, setTextColor] = useState('#dc2626');
  const [stampBorder, setStampBorder] = useState(false);
  const [stampFill, setStampFill] = useState(false);
  const [stampBgColor, setStampBgColor] = useState('#ffffff');

  // Image watermark settings
  const [logoImg, setLogoImg] = useState<HTMLImageElement | null>(null);
  const [logoName, setLogoName] = useState('');
  const [logoScalePct, setLogoScalePct] = useState(32);
  const [removeWhiteBg, setRemoveWhiteBg] = useState(false);
  const [logoCanvas, setLogoCanvas] = useState<HTMLCanvasElement | null>(null);

  // Page selection
  const [pageScope, setPageScope] = useState<PageScope>('all');
  const [customRange, setCustomRange] = useState('1-3');

  // Processing & status
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [resultInfo, setResultInfo] = useState<{ url: string; name: string; size: number } | null>(null);

  // Encrypted PDF modal
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingBuf, setPendingBuf] = useState<ArrayBuffer | null>(null);
  const [modalPwd, setModalPwd] = useState('');
  const [showModalPwd, setShowModalPwd] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const pdfProxyRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const basePageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const draggingWmRef = useRef(false);
  const resultUrlRef = useRef<string | null>(null);
  resultUrlRef.current = resultInfo?.url ?? null;

  useEffect(() => {
    return () => {
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
      void pdfProxyRef.current?.destroy();
    };
  }, []);

  useEffect(() => {
    if (!logoImg) {
      setLogoCanvas(null);
      return;
    }
    setLogoCanvas(buildCleanLogoCanvas(logoImg, removeWhiteBg));
  }, [logoImg, removeWhiteBg]);

  // Render active PDF page via pdf.js whenever file or currentPage changes
  useEffect(() => {
    let cancelled = false;
    const renderActivePage = async () => {
      const proxy = pdfProxyRef.current;
      if (!proxy || currentPage < 1 || currentPage > totalPages) return;
      setRenderingPage(true);
      try {
        const page = await proxy.getPage(currentPage);
        if (cancelled) return;
        const baseVp = page.getViewport({ scale: 1 });
        setPagePts({ w: baseVp.width, h: baseVp.height });

        // Render crisp high-DPI bitmap (scale ~1.5..2.0 capped at ~1600px wide)
        const targetScale = Math.min(2.2, Math.max(1.2, 1100 / Math.max(300, baseVp.width)));
        const renderVp = page.getViewport({ scale: targetScale });

        const off = document.createElement('canvas');
        off.width = Math.max(1, Math.round(renderVp.width));
        off.height = Math.max(1, Math.round(renderVp.height));
        const ctx = off.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, off.width, off.height);
        await page.render({ canvas: off, canvasContext: ctx, viewport: renderVp }).promise;
        if (cancelled) return;

        basePageCanvasRef.current = off;
        drawPreviewComposite();
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not render PDF page preview.');
        }
      } finally {
        if (!cancelled) setRenderingPage(false);
      }
    };
    void renderActivePage();
    return () => {
      cancelled = true;
    };
  }, [currentPage, totalPages, file]);

  const drawSingleStampOnPreview = (
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    scalePxPerPt: number,
    canvasW: number
  ) => {
    const rad = (rotationDeg * Math.PI) / 180;
    const alpha = Math.max(0.05, Math.min(1, opacityPct / 100));

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rad);
    ctx.globalAlpha = alpha;

    if (wmMode === 'text') {
      const resolved = resolveWatermarkTokens(text || ' ', currentPage, totalPages);
      const lines = resolved.split(/\r?\n/);
      const fontPx = Math.max(8, fontSizePt * scalePxPerPt);
      const lineHeight = fontPx * 1.2;
      ctx.font = `${italic ? 'italic ' : ''}${bold ? '700 ' : '400 '}${fontPx}px ${cssFontFamily(fontFamily)}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      let maxW = 20;
      for (const line of lines) {
        maxW = Math.max(maxW, ctx.measureText(line || ' ').width);
      }
      const totalH = lines.length * lineHeight;

      if (stampBorder || stampFill) {
        const padX = fontPx * 0.45;
        const padY = fontPx * 0.25;
        const bx = -maxW / 2 - padX;
        const by = -totalH / 2 - padY;
        const bw = maxW + padX * 2;
        const bh = totalH + padY * 2;
        if (stampFill) {
          ctx.fillStyle = stampBgColor;
          ctx.fillRect(bx, by, bw, bh);
        }
        if (stampBorder) {
          ctx.strokeStyle = textColor;
          ctx.lineWidth = Math.max(1.5, fontPx * 0.07);
          ctx.strokeRect(bx, by, bw, bh);
        }
      }

      ctx.fillStyle = textColor;
      const startY = -((lines.length - 1) * lineHeight) / 2;
      lines.forEach((line, idx) => {
        ctx.fillText(line, 0, startY + idx * lineHeight);
      });
    } else if (logoCanvas) {
      const targetW = Math.max(16, (canvasW * logoScalePct) / 100);
      const targetH = targetW * (logoCanvas.height / Math.max(1, logoCanvas.width));
      ctx.drawImage(logoCanvas, -targetW / 2, -targetH / 2, targetW, targetH);
    }

    ctx.restore();
  };

  const drawPreviewComposite = () => {
    const base = basePageCanvasRef.current;
    const out = previewCanvasRef.current;
    if (!base || !out) return;

    if (out.width !== base.width || out.height !== base.height) {
      out.width = base.width;
      out.height = base.height;
    }

    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, out.width, out.height);
    ctx.drawImage(base, 0, 0);

    const included = isPageIncluded(currentPage, totalPages, pageScope, customRange);
    if (!included) return;

    const scalePxPerPt = out.width / Math.max(1, pagePts.w);

    if (layoutMode === 'tiled') {
      const cols = Math.max(2, tileDensity);
      const rows = Math.max(2, Math.round(cols * (out.height / Math.max(1, out.width))));
      const stepX = out.width / cols;
      const stepY = out.height / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const staggerOffset = tileStagger && r % 2 === 1 ? stepX * 0.5 : 0;
          const cx = ((c + 0.5) * stepX + staggerOffset) % (out.width + stepX * 0.5);
          const cy = (r + 0.5) * stepY;
          drawSingleStampOnPreview(ctx, cx, cy, scalePxPerPt, out.width);
        }
      }
    } else {
      const cx = (posX / 100) * out.width;
      const cy = (posY / 100) * out.height;
      drawSingleStampOnPreview(ctx, cx, cy, scalePxPerPt, out.width);

      // Subtle crosshair indicator for single stamp handle
      ctx.save();
      ctx.strokeStyle = 'rgba(232, 80, 26, 0.75)';
      ctx.lineWidth = Math.max(1.5, out.width / 500);
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(12, out.width * 0.02), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  };

  useEffect(() => {
    drawPreviewComposite();
  });

  const loadPdfDocument = async (targetFile: File, buf: ArrayBuffer, pwd?: string) => {
    setError(null);
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      setResultInfo(null);
    }
    try {
      const { bytes, workingPassword } = await getDecryptedPdfBytes(buf, pwd);
      const loadingTask = pdfjsLib.getDocument({
        data: bytes.slice(0),
        cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/cmaps/`,
        cMapPacked: true,
      });
      const proxy = await loadingTask.promise;
      await pdfProxyRef.current?.destroy();
      pdfProxyRef.current = proxy;

      setFile(targetFile);
      setPdfBuffer(buf);
      if (workingPassword !== undefined) setDocPassword(workingPassword);
      setTotalPages(proxy.numPages);
      setCurrentPage(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open PDF file.');
    }
  };

  const handleSelectedFile = async (picked: File | undefined | null) => {
    if (!picked) return;
    if (!picked.name.toLowerCase().endsWith('.pdf') && picked.type !== 'application/pdf') {
      setError('Please select a valid PDF document.');
      return;
    }
    const buf = await picked.arrayBuffer();
    const encrypted = await checkIsPdfEncrypted(buf).catch(() => false);
    if (encrypted) {
      setPendingFile(picked);
      setPendingBuf(buf);
      setModalPwd('');
      setModalError(null);
      setShowPwdModal(true);
      return;
    }
    await loadPdfDocument(picked, buf);
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingFile || !pendingBuf) return;
    if (!modalPwd.trim()) {
      setModalError('Enter PDF password.');
      return;
    }
    setUnlocking(true);
    try {
      await getDecryptedPdfBytes(pendingBuf, modalPwd);
      setShowPwdModal(false);
      await loadPdfDocument(pendingFile, pendingBuf, modalPwd);
      setPendingFile(null);
      setPendingBuf(null);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Incorrect password.');
    } finally {
      setUnlocking(false);
    }
  };

  const handleLogoUpload = (picked: File | undefined | null) => {
    if (!picked || !picked.type.startsWith('image/')) return;
    const url = URL.createObjectURL(picked);
    const img = new Image();
    img.onload = () => {
      setLogoImg(img);
      setLogoName(picked.name);
      setWmMode('image');
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handlePreviewPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (layoutMode !== 'single') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingWmRef.current = true;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Math.max(5, Math.min(95, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(5, Math.min(95, ((e.clientY - rect.top) / rect.height) * 100));
    setPosX(Math.round(xPct));
    setPosY(Math.round(yPct));
  };

  const handlePreviewPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingWmRef.current || layoutMode !== 'single') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Math.max(5, Math.min(95, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(5, Math.min(95, ((e.clientY - rect.top) / rect.height) * 100));
    setPosX(Math.round(xPct));
    setPosY(Math.round(yPct));
  };

  const handlePreviewPointerUp = () => {
    draggingWmRef.current = false;
  };

  const applyPdfWatermarkAndDownload = async () => {
    if (!file || !pdfBuffer) return;
    if (wmMode === 'image' && !logoCanvas) {
      setError('Please upload a logo/image watermark first or switch to Text Watermark.');
      return;
    }

    setProcessing(true);
    setError(null);
    setProgressText('Preparing watermark layers...');

    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      setResultInfo(null);
    }

    try {
      const { bytes } = await getDecryptedPdfBytes(pdfBuffer, docPassword);
      const pdfDoc = await PDFDocument.load(bytes);
      const pages = pdfDoc.getPages();
      const pageTotal = pages.length;

      const embeddedFont = await pdfDoc.embedFont(selectStandardFont(fontFamily, bold, italic));
      let embeddedImg: Awaited<ReturnType<PDFDocument['embedPng']>> | null = null;
      if (wmMode === 'image' && logoCanvas) {
        const pngDataUrl = logoCanvas.toDataURL('image/png');
        const pngBytes = await fetch(pngDataUrl).then((r) => r.arrayBuffer());
        embeddedImg = await pdfDoc.embedPng(pngBytes);
      }

      const alpha = Math.max(0.05, Math.min(1, opacityPct / 100));
      const { r: tr, g: tg, b: tb } = hexToRgb(textColor);
      const { r: br, g: bg, b: bb } = hexToRgb(stampBgColor);

      // CSS rotationDeg clockwise -> pdf-lib degrees counter-clockwise
      const pdfDeg = -rotationDeg;
      const rad = (pdfDeg * Math.PI) / 180;
      const cosR = Math.cos(rad);
      const sinR = Math.sin(rad);

      const rotateVec = (dx: number, dy: number) => ({
        rx: dx * cosR - dy * sinR,
        ry: dx * sinR + dy * cosR,
      });

      for (let i = 0; i < pageTotal; i++) {
        const pageNum = i + 1;
        if (!isPageIncluded(pageNum, pageTotal, pageScope, customRange)) continue;
        setProgressText(`Applying watermark to page ${pageNum} of ${pageTotal}...`);

        const page = pages[i];
        const { width, height } = page.getSize();

        const stampCenters: { cx: number; cy: number }[] = [];
        if (layoutMode === 'tiled') {
          const cols = Math.max(2, tileDensity);
          const rows = Math.max(2, Math.round(cols * (height / Math.max(1, width))));
          const stepX = width / cols;
          const stepY = height / rows;
          for (let row = 0; row < rows; row++) {
            for (let col = 0; col < cols; col++) {
              const stagger = tileStagger && row % 2 === 1 ? stepX * 0.5 : 0;
              const cx = ((col + 0.5) * stepX + stagger) % (width + stepX * 0.5);
              // PDF y is bottom-up
              const cy = height - (row + 0.5) * stepY;
              stampCenters.push({ cx, cy });
            }
          }
        } else {
          stampCenters.push({
            cx: (posX / 100) * width,
            cy: height - (posY / 100) * height,
          });
        }

        for (const { cx, cy } of stampCenters) {
          if (wmMode === 'text') {
            const resolved = resolveWatermarkTokens(text || ' ', pageNum, pageTotal);
            const lines = resolved.split(/\r?\n/);
            const lineHeight = fontSizePt * 1.2;
            let maxLineW = 20;
            for (const line of lines) {
              maxLineW = Math.max(maxLineW, embeddedFont.widthOfTextAtSize(line || ' ', fontSizePt));
            }
            const blockH = lines.length * lineHeight;

            if (stampBorder || stampFill) {
              const padX = fontSizePt * 0.45;
              const padY = fontSizePt * 0.25;
              const bw = maxLineW + padX * 2;
              const bh = blockH + padY * 2;
              const { rx, ry } = rotateVec(-bw / 2, -bh / 2);
              page.drawRectangle({
                x: cx + rx,
                y: cy + ry,
                width: bw,
                height: bh,
                rotate: degrees(pdfDeg),
                color: stampFill ? rgb(br, bg, bb) : undefined,
                opacity: stampFill ? alpha : undefined,
                borderColor: stampBorder ? rgb(tr, tg, tb) : undefined,
                borderWidth: stampBorder ? Math.max(1.2, fontSizePt * 0.06) : 0,
                borderOpacity: stampBorder ? alpha : undefined,
              });
            }

            // Center lines vertically around cy (in PDF Y-up coordinates, line 0 is top -> positive dy)
            lines.forEach((line, lIdx) => {
              const lineW = embeddedFont.widthOfTextAtSize(line || ' ', fontSizePt);
              const centerOffsetY = ((lines.length - 1) / 2 - lIdx) * lineHeight - fontSizePt * 0.32;
              const { rx, ry } = rotateVec(-lineW / 2, centerOffsetY);
              page.drawText(line, {
                x: cx + rx,
                y: cy + ry,
                size: fontSizePt,
                font: embeddedFont,
                color: rgb(tr, tg, tb),
                opacity: alpha,
                rotate: degrees(pdfDeg),
              });
            });
          } else if (embeddedImg) {
            const drawW = Math.max(16, (width * logoScalePct) / 100);
            const drawH = drawW * (embeddedImg.height / Math.max(1, embeddedImg.width));
            const { rx, ry } = rotateVec(-drawW / 2, -drawH / 2);
            page.drawImage(embeddedImg, {
              x: cx + rx,
              y: cy + ry,
              width: drawW,
              height: drawH,
              opacity: alpha,
              rotate: degrees(pdfDeg),
            });
          }
        }
      }

      setProgressText('Saving watermarked PDF...');
      const outBytes = await pdfDoc.save();
      const blob = new Blob([outBytes as BlobPart], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const outName = `${file.name.replace(/\.pdf$/i, '')}-watermarked.pdf`;

      setResultInfo({ url, name: outName, size: blob.size });
      const a = document.createElement('a');
      a.href = url;
      a.download = outName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply watermark to PDF.');
    } finally {
      setProcessing(false);
      setProgressText('');
    }
  };

  const currentPageActive = totalPages > 0 ? isPageIncluded(currentPage, totalPages, pageScope, customRange) : true;

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Password Unlock Modal */}
      {showPwdModal && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-surface border border-border rounded-2xl max-w-md w-full p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base flex items-center gap-2">
                <Lock className="w-4 h-4 text-accent" /> Password Protected PDF
              </h3>
              <button
                type="button"
                onClick={() => setShowPwdModal(false)}
                className="p-1.5 rounded-lg hover:bg-bg-secondary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-text-secondary">
              This PDF requires a password before previewing and watermarking.
            </p>
            <form onSubmit={(e) => void handleUnlock(e)} className="space-y-3">
              <div className="relative">
                <input
                  type={showModalPwd ? 'text' : 'password'}
                  value={modalPwd}
                  onChange={(e) => setModalPwd(e.target.value)}
                  placeholder="Enter PDF password"
                  className="fi w-full pr-10 text-sm"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => setShowModalPwd((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted"
                >
                  {showModalPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {modalError && <p className="text-xs text-red-500 font-medium">{modalError}</p>}
              <button type="submit" disabled={unlocking} className="btn bp w-full gap-2">
                <Unlock className="w-4 h-4" />
                {unlocking ? 'Unlocking...' : 'Unlock & Preview PDF'}
              </button>
            </form>
          </div>
        </div>
      )}

      {!file ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFile(false);
            void handleSelectedFile(e.dataTransfer.files?.[0]);
          }}
          className={`w-full max-w-lg mx-auto border-2 border-dashed rounded-2xl px-5 py-8 text-center transition-all cursor-pointer relative group ${
            isDraggingFile
              ? 'border-accent bg-accent/10'
              : 'border-border bg-bg-secondary/35 hover:border-accent/60 hover:bg-bg-secondary/60'
          }`}
        >
          <input
            type="file"
            accept=".pdf,application/pdf"
            onChange={(e) => {
              void handleSelectedFile(e.target.files?.[0]);
              e.target.value = '';
            }}
            aria-label="Upload PDF to add watermark"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div className="flex flex-col items-center">
            <div className="w-12 h-12 bg-accent/10 text-accent rounded-xl mb-3 flex items-center justify-center group-hover:scale-105 transition-transform">
              <FileText className="w-6 h-6" />
            </div>
            <p className="font-bold text-base text-text-primary mb-1">
              Select or Drop a PDF Document
            </p>
            <p className="text-text-muted text-xs mb-4">
              Add customizable text, stamps, or logo watermarks with live multi-page PDF preview, drag placement, tiling, and page range rules
            </p>
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent group-hover:bg-accent-hover text-white text-sm font-semibold shadow-sm transition-colors">
              <Upload className="w-4 h-4" /> Choose PDF File
            </span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
          {/* Left Settings Panel */}
          <div className="lg:col-span-5 bg-surface border border-border rounded-xl p-2.5 sm:p-3 space-y-2.5 shadow-sm lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto order-2 lg:order-1 settings-scroll-pane">
            {/* Mode Switch */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setWmMode('text')}
                className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                  wmMode === 'text'
                    ? 'border-accent bg-accent/10 text-accent'
                    : 'border-border bg-bg-secondary/40 text-text-primary'
                }`}
              >
                <Type className="w-4 h-4" /> Text Watermark
              </button>
              <button
                type="button"
                onClick={() => setWmMode('image')}
                className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                  wmMode === 'image'
                    ? 'border-accent bg-accent/10 text-accent'
                    : 'border-border bg-bg-secondary/40 text-text-primary'
                }`}
              >
                <ImageIcon className="w-4 h-4" /> Logo / Image
              </button>
            </div>

            {wmMode === 'text' ? (
              <div className="space-y-3 rounded-xl border border-border bg-bg-secondary/30 p-3">
                <div>
                  <label className="fl text-xs mb-1 flex justify-between">
                    <span>Watermark Text</span>
                    <span className="text-[10px] text-text-muted font-normal">Supports {'{{page}}'}, {'{{total}}'}, {'{{date}}'}</span>
                  </label>
                  <textarea
                    rows={2}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder="CONFIDENTIAL"
                    className="fi w-full text-sm font-semibold resize-y"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {TEXT_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setText(preset)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                          text === preset
                            ? 'border-accent bg-accent text-white'
                            : 'border-border bg-surface text-text-secondary hover:border-accent/50'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-12 gap-2 items-end">
                  <div className="col-span-6">
                    <label className="fl text-[11px] mb-1">Font</label>
                    <select
                      value={fontFamily}
                      onChange={(e) => setFontFamily(e.target.value as PdfFontChoice)}
                      className="fi w-full text-xs"
                    >
                      <option value="helvetica">Helvetica / Sans</option>
                      <option value="times">Times Roman / Serif</option>
                      <option value="courier">Courier / Mono</option>
                    </select>
                  </div>
                  <div className="col-span-3">
                    <button
                      type="button"
                      onClick={() => setBold((v) => !v)}
                      className={`w-full py-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1 ${
                        bold ? 'border-accent bg-accent/15 text-accent' : 'border-border bg-surface'
                      }`}
                    >
                      <Bold className="w-3.5 h-3.5" /> B
                    </button>
                  </div>
                  <div className="col-span-3">
                    <button
                      type="button"
                      onClick={() => setItalic((v) => !v)}
                      className={`w-full py-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1 ${
                        italic ? 'border-accent bg-accent/15 text-accent' : 'border-border bg-surface'
                      }`}
                    >
                      <Italic className="w-3.5 h-3.5" /> I
                    </button>
                  </div>
                </div>

                <div>
                  <label className="fl flex justify-between text-xs mb-1">
                    <span>Font Size</span>
                    <span>{fontSizePt} pt</span>
                  </label>
                  <input
                    type="range"
                    min={10}
                    max={130}
                    value={fontSizePt}
                    onChange={(e) => setFontSizePt(Number(e.target.value))}
                    className="w-full accent-accent"
                  />
                </div>

                <div>
                  <label className="fl text-xs mb-1.5">Color</label>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <input
                      type="color"
                      value={textColor}
                      onChange={(e) => setTextColor(e.target.value)}
                      className="w-8 h-8 rounded-lg border border-border cursor-pointer bg-transparent p-0"
                    />
                    {COLOR_SWATCHES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setTextColor(c)}
                        style={{ backgroundColor: c }}
                        aria-label={`Color ${c}`}
                        className={`w-6 h-6 rounded-full border ${
                          textColor.toLowerCase() === c ? 'ring-2 ring-accent border-white scale-110' : 'border-border'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setStampBorder((v) => !v)}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 ${
                      stampBorder ? 'border-accent bg-accent/15 text-accent' : 'border-border bg-surface'
                    }`}
                  >
                    <Square className="w-3.5 h-3.5" /> Stamp Border
                  </button>
                  <button
                    type="button"
                    onClick={() => setStampFill((v) => !v)}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 ${
                      stampFill ? 'border-accent bg-accent/15 text-accent' : 'border-border bg-surface'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" /> Badge Fill
                  </button>
                  {stampFill && (
                    <input
                      type="color"
                      value={stampBgColor}
                      onChange={(e) => setStampBgColor(e.target.value)}
                      title="Badge Fill Color"
                      className="w-7 h-7 rounded border border-border cursor-pointer p-0"
                    />
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-border bg-bg-secondary/30 p-3">
                <label className="block border-2 border-dashed border-border hover:border-accent/60 rounded-xl p-3 text-center cursor-pointer transition-colors">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      handleLogoUpload(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                  <div className="flex flex-col items-center gap-1">
                    <Upload className="w-5 h-5 text-accent" />
                    <span className="text-xs font-bold text-text-primary">
                      {logoName ? `Loaded: ${logoName}` : 'Upload Logo / Stamp / Signature'}
                    </span>
                    <span className="text-[11px] text-text-muted">PNG, JPG, WebP, or SVG</span>
                  </div>
                </label>

                {logoCanvas && (
                  <>
                    <div>
                      <label className="fl flex justify-between text-xs mb-1">
                        <span>Logo Width</span>
                        <span>{logoScalePct}% of page</span>
                      </label>
                      <input
                        type="range"
                        min={5}
                        max={90}
                        value={logoScalePct}
                        onChange={(e) => setLogoScalePct(Number(e.target.value))}
                        className="w-full accent-accent"
                      />
                    </div>
                    <label className="flex items-center justify-between gap-2 text-xs font-semibold cursor-pointer p-2 rounded-lg border border-border bg-surface">
                      <span>Remove White Background</span>
                      <input
                        type="checkbox"
                        checked={removeWhiteBg}
                        onChange={(e) => setRemoveWhiteBg(e.target.checked)}
                        className="accent-accent w-4 h-4"
                      />
                    </label>
                  </>
                )}
              </div>
            )}

            {/* Common Appearance Controls */}
            <div className="space-y-3 rounded-xl border border-border bg-bg-secondary/30 p-3">
              <div>
                <label className="fl flex justify-between text-xs mb-1">
                  <span>Opacity</span>
                  <span>{opacityPct}%</span>
                </label>
                <input
                  type="range"
                  min={5}
                  max={100}
                  value={opacityPct}
                  onChange={(e) => setOpacityPct(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs font-semibold mb-1">
                  <span className="flex items-center gap-1">
                    <RotateCw className="w-3.5 h-3.5 text-accent" /> Rotation
                  </span>
                  <span>{rotationDeg}°</span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  value={rotationDeg}
                  onChange={(e) => setRotationDeg(Number(e.target.value))}
                  className="w-full accent-accent"
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {[-45, -35, 0, 35, 45, 90].map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      onClick={() => setRotationDeg(deg)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                        rotationDeg === deg ? 'border-accent bg-accent text-white' : 'border-border bg-surface text-text-secondary'
                      }`}
                    >
                      {deg}°
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Layout & Placement */}
            <div className="space-y-3 rounded-xl border border-border bg-bg-secondary/30 p-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLayoutMode('single')}
                  className={`p-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 ${
                    layoutMode === 'single' ? 'border-accent bg-accent/15 text-accent' : 'border-border bg-surface'
                  }`}
                >
                  <Move className="w-3.5 h-3.5" /> Single Stamp
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode('tiled')}
                  className={`p-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 ${
                    layoutMode === 'tiled' ? 'border-accent bg-accent/15 text-accent' : 'border-border bg-surface'
                  }`}
                >
                  <Grid className="w-3.5 h-3.5" /> Tiled Grid
                </button>
              </div>

              {layoutMode === 'single' ? (
                <div className="space-y-2.5">
                  <div className="text-[11px] font-semibold text-text-secondary">Quick Anchor (or drag directly on PDF preview)</div>
                  <div className="grid grid-cols-3 gap-1.5 max-w-[180px] mx-auto">
                    {[
                      { label: 'TL', x: 18, y: 15 },
                      { label: 'TC', x: 50, y: 15 },
                      { label: 'TR', x: 82, y: 15 },
                      { label: 'ML', x: 18, y: 50 },
                      { label: 'Center', x: 50, y: 50 },
                      { label: 'MR', x: 82, y: 50 },
                      { label: 'BL', x: 18, y: 85 },
                      { label: 'BC', x: 50, y: 85 },
                      { label: 'BR', x: 82, y: 85 },
                    ].map((pt) => (
                      <button
                        key={pt.label}
                        type="button"
                        onClick={() => {
                          setPosX(pt.x);
                          setPosY(pt.y);
                        }}
                        className={`py-1 rounded border text-[10px] font-bold ${
                          posX === pt.x && posY === pt.y
                            ? 'border-accent bg-accent text-white'
                            : 'border-border bg-surface text-text-secondary hover:border-accent/60'
                        }`}
                      >
                        {pt.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="fl flex justify-between text-[11px] mb-0.5">
                        <span>X Offset</span>
                        <span>{posX}%</span>
                      </label>
                      <input
                        type="range"
                        min={5}
                        max={95}
                        value={posX}
                        onChange={(e) => setPosX(Number(e.target.value))}
                        className="w-full accent-accent"
                      />
                    </div>
                    <div>
                      <label className="fl flex justify-between text-[11px] mb-0.5">
                        <span>Y Offset</span>
                        <span>{posY}%</span>
                      </label>
                      <input
                        type="range"
                        min={5}
                        max={95}
                        value={posY}
                        onChange={(e) => setPosY(Number(e.target.value))}
                        className="w-full accent-accent"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div>
                    <label className="fl flex justify-between text-xs mb-1">
                      <span>Pattern Columns</span>
                      <span>{tileDensity} × auto</span>
                    </label>
                    <input
                      type="range"
                      min={2}
                      max={6}
                      value={tileDensity}
                      onChange={(e) => setTileDensity(Number(e.target.value))}
                      className="w-full accent-accent"
                    />
                  </div>
                  <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                    <span>Diagonal Checkerboard Offset</span>
                    <input
                      type="checkbox"
                      checked={tileStagger}
                      onChange={(e) => setTileStagger(e.target.checked)}
                      className="accent-accent w-4 h-4"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Page Scope */}
            <div className="space-y-2 rounded-xl border border-border bg-bg-secondary/30 p-3">
              <label className="fl text-xs">Target Pages ({totalPages} total)</label>
              <select
                value={pageScope}
                onChange={(e) => setPageScope(e.target.value as PageScope)}
                className="fi w-full text-xs font-medium"
              >
                <option value="all">All Pages (1 – {totalPages})</option>
                <option value="first">First Page Only</option>
                <option value="odd">Odd Pages Only (1, 3, 5...)</option>
                <option value="even">Even Pages Only (2, 4, 6...)</option>
                <option value="custom">Custom Page Range</option>
              </select>
              {pageScope === 'custom' && (
                <input
                  type="text"
                  value={customRange}
                  onChange={(e) => setCustomRange(e.target.value)}
                  placeholder="e.g., 1-3, 5"
                  className="fi w-full text-xs"
                />
              )}
            </div>

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-600 dark:text-red-400 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => void applyPdfWatermarkAndDownload()}
              disabled={processing}
              className="btn bp w-full gap-2 py-2.5"
            >
              {processing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {processing ? progressText || 'Processing...' : 'Download Watermarked PDF'}
            </button>

            {resultInfo && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div className="truncate font-semibold text-emerald-800 dark:text-emerald-300">
                    {resultInfo.name} ({(resultInfo.size / 1024).toFixed(0)} KB)
                  </div>
                </div>
                <a
                  href={resultInfo.url}
                  download={resultInfo.name}
                  className="underline font-bold text-emerald-700 dark:text-emerald-300 shrink-0"
                >
                  Save Again
                </a>
              </div>
            )}
          </div>

          {/* Right Live PDF Preview */}
          <div className="lg:col-span-7 bg-surface border border-border rounded-2xl p-4 sm:p-5 flex flex-col gap-3 shadow-sm order-1 lg:order-2">
            {/* Top Bar: Page controls & Zoom */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg border border-border bg-bg-secondary hover:bg-border disabled:opacity-40"
                  aria-label="Previous PDF page"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-bold px-2">
                  Page {currentPage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="p-1.5 rounded-lg border border-border bg-bg-secondary hover:bg-border disabled:opacity-40"
                  aria-label="Next PDF page"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <span
                  className={`ml-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    currentPageActive
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {currentPageActive ? 'Watermark Active' : 'Skipped by Page Rule'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center bg-bg-secondary border border-border rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => setPreviewZoom((z) => Math.max(0.1, Math.round((z - (z <= 0.5 ? 0.1 : 0.2)) * 100) / 100))}
                    className="p-1.5 rounded hover:bg-surface"
                    aria-label="Zoom out PDF preview"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 text-xs font-semibold">{Math.round(previewZoom * 100)}%</span>
                  <button
                    type="button"
                    onClick={() => setPreviewZoom((z) => Math.min(5, Math.round((z + (z < 0.5 ? 0.1 : 0.2)) * 100) / 100))}
                    className="p-1.5 rounded hover:bg-surface"
                    aria-label="Zoom in PDF preview"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    void pdfProxyRef.current?.destroy();
                    pdfProxyRef.current = null;
                    basePageCanvasRef.current = null;
                    setFile(null);
                    setPdfBuffer(null);
                    setTotalPages(0);
                    setError(null);
                    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
                    setResultInfo(null);
                  }}
                  className="btn bs px-3 py-1.5 text-xs gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> New PDF
                </button>
              </div>
            </div>

            {/* Canvas Preview Viewport */}
            <div className="relative overflow-auto bg-bg-secondary/70 rounded-xl p-3 sm:p-5 h-[460px] sm:h-[560px] flex items-center justify-center">
              {renderingPage && (
                <div className="absolute inset-0 z-10 bg-bg-secondary/60 backdrop-blur-[1px] flex items-center justify-center">
                  <div className="flex items-center gap-2 bg-surface border border-border px-3.5 py-2 rounded-xl text-xs font-semibold shadow">
                    <RefreshCw className="w-4 h-4 animate-spin text-accent" /> Rendering PDF page...
                  </div>
                </div>
              )}

              <div
                style={{
                  width: previewZoom === 1 ? '100%' : `${Math.round(previewZoom * 100)}%`,
                  maxWidth: previewZoom === 1 ? '100%' : 'none',
                }}
                className="flex justify-center"
              >
                <canvas
                  ref={previewCanvasRef}
                  onPointerDown={handlePreviewPointerDown}
                  onPointerMove={handlePreviewPointerMove}
                  onPointerUp={handlePreviewPointerUp}
                  onPointerCancel={handlePreviewPointerUp}
                  className={`max-w-full max-h-[calc(100dvh-11rem)] w-auto h-auto rounded-lg shadow-lg border border-border/60 bg-white touch-none ${
                    layoutMode === 'single' ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
                  }`}
                  style={previewZoom > 1 ? { maxHeight: 'none', width: '100%' } : undefined}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-muted">
              <span>
                Page size: {Math.round(pagePts.w)} × {Math.round(pagePts.h)} pt •{' '}
                {layoutMode === 'single' ? 'Drag anywhere on the preview page to reposition watermark' : 'Tiled pattern repeats cleanly across every selected page'}
              </span>
              {totalPages > 1 && (
                <div className="flex items-center gap-1 overflow-x-auto max-w-full">
                  {Array.from({ length: Math.min(totalPages, 12) }, (_, idx) => idx + 1).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setCurrentPage(p)}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                        currentPage === p
                          ? 'border-accent bg-accent text-white'
                          : 'border-border bg-bg-secondary text-text-secondary hover:border-accent/50'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                  {totalPages > 12 && <span className="px-1">...{totalPages}</span>}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
