import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Upload,
  Image as ImageIcon,
  Download,
  RefreshCw,
  Lock,
  ChevronLeft,
  ChevronRight,
  Move,
  Layers,
  Sparkles,
  FileText,
  Trash2,
  CheckCircle2,
} from 'lucide-react';
import { PDFDocument, degrees } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import { checkIsPdfEncrypted, getDecryptedPdfBytes } from '../utils/pdfDecryption';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

type PageApplyMode = 'current' | 'first' | 'last' | 'all' | 'custom';
type InsertMode = 'overlay' | 'new-page-after' | 'new-page-before';

interface PlacementBox {
  xPct: number; // 0..1 from visual left
  yPct: number; // 0..1 from visual top
  wPct: number; // 0..1 of visual width
  hPct: number; // 0..1 of visual height
}

interface LoadedImageInfo {
  file: File;
  previewUrl: string;
  transparentPreviewUrl: string;
  pngBytes: Uint8Array;
  transparentPngBytes: Uint8Array;
  jpgBytes: Uint8Array | null;
  naturalWidth: number;
  naturalHeight: number;
}

async function prepareImageAssets(file: File): Promise<LoadedImageInfo> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode the selected image file.'));
      el.src = objectUrl;
    });

    const width = Math.max(1, img.naturalWidth || img.width);
    const height = Math.max(1, img.naturalHeight || img.height);

    // Draw through canvas so EXIF orientation, WebP, GIF, AVIF, BMP, SVG all decode accurately to crisp PNG
    const canvas = document.createElement('canvas');
    // Cap huge >4000px phone photos reasonably to avoid OOM while staying ultra sharp
    const maxDim = 2800;
    const downscale = Math.min(1, maxDim / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * downscale));
    canvas.height = Math.max(1, Math.round(height * downscale));

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!pngBlob) throw new Error('Failed to encode image.');
    const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
    const previewUrl = URL.createObjectURL(pngBlob);

    // Build optional transparent-background version (helpful for white-paper signatures/stamps)
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const px = imgData.data;
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i];
      const g = px[i + 1];
      const b = px[i + 2];
      const brightness = (r + g + b) / 3;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      if (brightness > 236 && maxC - minC < 20) {
        px[i + 3] = 0;
      } else if (brightness > 210 && maxC - minC < 22) {
        px[i + 3] = Math.round(((236 - brightness) / 26) * px[i + 3]);
      }
    }
    ctx.putImageData(imgData, 0, 0);
    const transBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    const transparentPngBytes = transBlob ? new Uint8Array(await transBlob.arrayBuffer()) : pngBytes;
    const transparentPreviewUrl = transBlob ? URL.createObjectURL(transBlob) : previewUrl;

    let jpgBytes: Uint8Array | null = null;
    if (
      file.type === 'image/jpeg' ||
      file.name.toLowerCase().endsWith('.jpg') ||
      file.name.toLowerCase().endsWith('.jpeg')
    ) {
      // Only reuse raw JPEG bytes if dimensions match; otherwise PNG preserves EXIF rotation cleanly
      if (downscale === 1) {
        jpgBytes = new Uint8Array(await file.arrayBuffer());
      }
    }

    return {
      file,
      previewUrl,
      transparentPreviewUrl,
      pngBytes,
      transparentPngBytes,
      jpgBytes,
      naturalWidth: canvas.width,
      naturalHeight: canvas.height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function parseCustomPages(inputStr: string, maxPages: number): number[] {
  if (!inputStr) return [];
  const pages = new Set<number>();
  inputStr.split(',').forEach((part) => {
    const trimmed = part.trim();
    if (!trimmed) return;
    const range = trimmed.split('-');
    if (range.length === 1) {
      const p = parseInt(range[0], 10);
      if (!isNaN(p) && p >= 1 && p <= maxPages) pages.add(p);
    } else if (range.length === 2) {
      const start = parseInt(range[0], 10);
      const end = parseInt(range[1], 10);
      if (!isNaN(start) && !isNaN(end)) {
        for (let i = Math.max(1, Math.min(start, end)); i <= Math.min(maxPages, Math.max(start, end)); i++) {
          pages.add(i);
        }
      }
    }
  });
  return Array.from(pages).sort((a, b) => a - b);
}

/**
 * Computes exact pdf-lib drawImage coordinates for an upright visual bounding box,
 * accounting for CropBox offsets and 0/90/180/270 page rotations.
 */
export function computePdfDrawParams(
  box: PlacementBox,
  cropBox: { x: number; y: number; width: number; height: number },
  rotationDeg: number
): { x: number; y: number; width: number; height: number; rotateDeg: number } {
  const { x: cx, y: cy, width: cw, height: ch } = cropBox;
  const rot = ((rotationDeg % 360) + 360) % 360;

  if (rot === 90) {
    return {
      x: cx + (box.yPct + box.hPct) * cw,
      y: cy + box.xPct * ch,
      width: box.wPct * ch,
      height: box.hPct * cw,
      rotateDeg: 90,
    };
  }
  if (rot === 180) {
    return {
      x: cx + (1 - box.xPct) * cw,
      y: cy + (box.yPct + box.hPct) * ch,
      width: box.wPct * cw,
      height: box.hPct * ch,
      rotateDeg: 180,
    };
  }
  if (rot === 270) {
    return {
      x: cx + (1 - (box.yPct + box.hPct)) * cw,
      y: cy + (1 - box.xPct) * ch,
      width: box.wPct * ch,
      height: box.hPct * cw,
      rotateDeg: 270,
    };
  }
  // 0 deg
  return {
    x: cx + box.xPct * cw,
    y: cy + (1 - box.yPct - box.hPct) * ch,
    width: box.wPct * cw,
    height: box.hPct * ch,
    rotateDeg: 0,
  };
}

export default function AddImageToPdfTool() {
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfDocProxy, setPdfDocProxy] = useState<any>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSizePt, setPageSizePt] = useState<{ width: number; height: number }>({ width: 595, height: 842 });

  const [isEncrypted, setIsEncrypted] = useState(false);
  const [documentPassword, setDocumentPassword] = useState('');

  const [imageInfo, setImageInfo] = useState<LoadedImageInfo | null>(null);
  const [insertMode, setInsertMode] = useState<InsertMode>('overlay');
  const [pageApplyMode, setPageApplyMode] = useState<PageApplyMode>('current');
  const [customPages, setCustomPages] = useState('1');
  const [opacity, setOpacity] = useState(100);
  const [removeWhiteBg, setRemoveWhiteBg] = useState(false);

  const [box, setBox] = useState<PlacementBox>({
    xPct: 0.65,
    yPct: 0.06,
    wPct: 0.28,
    hPct: 0.2,
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const [outputPdfBytes, setOutputPdfBytes] = useState<Uint8Array | null>(null);
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [outputProxy, setOutputProxy] = useState<any>(null);
  const [outputPage, setOutputPage] = useState(1);
  const [outputNumPages, setOutputNumPages] = useState(0);
  const [viewingOutput, setViewingOutput] = useState(false);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const outputCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const dragStateRef = useRef<{
    type: 'move' | 'resize';
    startClientX: number;
    startClientY: number;
    startBox: PlacementBox;
    stageW: number;
    stageH: number;
  } | null>(null);

  // Compute height percentage keeping exact image aspect ratio relative to PDF page aspect ratio
  const computeHeightPctForWidth = useCallback(
    (wPct: number, img: LoadedImageInfo, pg: { width: number; height: number }) => {
      const pageAspect = pg.width / Math.max(1, pg.height);
      const imgAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
      return (wPct * pageAspect) / Math.max(0.05, imgAspect);
    },
    []
  );

  // Recalculate box aspect ratio safely whenever page size or image changes
  const applySmartDefaultBox = useCallback(
    (img: LoadedImageInfo, pg: { width: number; height: number }) => {
      let wPct = 0.28;
      let hPct = computeHeightPctForWidth(wPct, img, pg);
      // Never let default placement cover more than 34% of page height
      if (hPct > 0.34) {
        const scale = 0.34 / hPct;
        wPct = Math.max(0.08, wPct * scale);
        hPct = 0.34;
      }
      setBox({
        xPct: Math.max(0.04, 1 - wPct - 0.05),
        yPct: 0.05,
        wPct,
        hPct,
      });
    },
    [computeHeightPctForWidth]
  );

  const loadPdfDocument = useCallback(
    async (rawBytes: Uint8Array, pwd: string) => {
      try {
        setError(null);
        const { bytes } = await getDecryptedPdfBytes(rawBytes, pwd);
        const loadingTask = pdfjsLib.getDocument({
          data: bytes.slice(0),
          cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/cmaps/`,
          cMapPacked: true,
        });
        const proxy = await loadingTask.promise;
        setPdfBytes(bytes);
        setPdfDocProxy(proxy);
        setNumPages(proxy.numPages);
        setCurrentPage(1);
        setIsEncrypted(false);
        setWarning(null);
        setOutputPdfBytes(null);
        setOutputUrl(null);
        setOutputProxy(null);
        setViewingOutput(false);

        const firstPage = await proxy.getPage(1);
        const vp = firstPage.getViewport({ scale: 1 });
        const pg = { width: vp.width, height: vp.height };
        setPageSizePt(pg);
        if (imageInfo) {
          applySmartDefaultBox(imageInfo, pg);
        }
      } catch (err: any) {
        const msg = err?.message || '';
        if (err?.name === 'PasswordException' || msg.toLowerCase().includes('password')) {
          setIsEncrypted(true);
          setWarning('This PDF is password protected. Enter the password below to load preview.');
          if (pwd) {
            setError('Incorrect password. Please try again.');
          }
        } else {
          setError('Could not load PDF file: ' + (msg || 'Invalid PDF.'));
        }
      }
    },
    [applySmartDefaultBox, imageInfo]
  );

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPdfFile(file);
    setError(null);
    setWarning(null);
    setOutputUrl(null);
    setOutputPdfBytes(null);
    setViewingOutput(false);

    const buf = await file.arrayBuffer();
    const u8 = new Uint8Array(buf);
    const encrypted = await checkIsPdfEncrypted(buf).catch(() => false);
    if (encrypted) {
      setIsEncrypted(true);
      setPdfBytes(u8);
      setPdfDocProxy(null);
      setWarning('This PDF is encrypted. Enter the document password to preview and add images.');
    } else {
      await loadPdfDocument(u8, '');
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      if (imageInfo) {
        URL.revokeObjectURL(imageInfo.previewUrl);
        if (imageInfo.transparentPreviewUrl !== imageInfo.previewUrl) {
          URL.revokeObjectURL(imageInfo.transparentPreviewUrl);
        }
      }
      const loaded = await prepareImageAssets(file);
      setImageInfo(loaded);
      applySmartDefaultBox(loaded, pageSizePt);
      setViewingOutput(false);
    } catch (err: any) {
      setError(err?.message || 'Failed to read the selected image.');
    }
  };

  // Render active input PDF page onto preview canvas
  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      if (!pdfDocProxy || !previewCanvasRef.current || viewingOutput) return;
      const page = await pdfDocProxy.getPage(currentPage);
      if (cancelled) return;
      const baseVp = page.getViewport({ scale: 1 });
      const pg = { width: baseVp.width, height: baseVp.height };
      setPageSizePt((prev) =>
        Math.abs(prev.width - pg.width) < 0.5 && Math.abs(prev.height - pg.height) < 0.5 ? prev : pg
      );

      const renderScale = Math.min(2.2, 920 / Math.max(baseVp.width, 1));
      const vp = page.getViewport({ scale: renderScale });
      const canvas = previewCanvasRef.current;
      if (!canvas) return;
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
    };
    render().catch((e) => console.error('Preview render error:', e));
    return () => {
      cancelled = true;
    };
  }, [pdfDocProxy, currentPage, viewingOutput]);

  // Render active output PDF page when viewing output
  useEffect(() => {
    let cancelled = false;
    const renderOut = async () => {
      if (!outputProxy || !outputCanvasRef.current || !viewingOutput) return;
      const page = await outputProxy.getPage(outputPage);
      if (cancelled) return;
      const baseVp = page.getViewport({ scale: 1 });
      const renderScale = Math.min(2.2, 920 / Math.max(baseVp.width, 1));
      const vp = page.getViewport({ scale: renderScale });
      const canvas = outputCanvasRef.current;
      if (!canvas) return;
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
    };
    renderOut().catch((e) => console.error('Output preview render error:', e));
    return () => {
      cancelled = true;
    };
  }, [outputProxy, outputPage, viewingOutput]);

  // Pointer drag & resize handlers on the preview stage
  const startPointerDrag = (e: React.PointerEvent, type: 'move' | 'resize') => {
    if (!stageRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = stageRef.current.getBoundingClientRect();
    dragStateRef.current = {
      type,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startBox: { ...box },
      stageW: Math.max(1, rect.width),
      stageH: Math.max(1, rect.height),
    };
  };

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds) return;
      const dxPct = (e.clientX - ds.startClientX) / ds.stageW;
      const dyPct = (e.clientY - ds.startClientY) / ds.stageH;

      if (ds.type === 'move') {
        const nextX = Math.max(0, Math.min(1 - ds.startBox.wPct, ds.startBox.xPct + dxPct));
        const nextY = Math.max(0, Math.min(1 - ds.startBox.hPct, ds.startBox.yPct + dyPct));
        setBox((prev) => ({ ...prev, xPct: nextX, yPct: nextY }));
      } else if (imageInfo) {
        const rawW = ds.startBox.wPct + dxPct;
        const maxW = Math.min(0.96, 1 - ds.startBox.xPct);
        let nextW = Math.max(0.06, Math.min(maxW, rawW));
        let nextH = computeHeightPctForWidth(nextW, imageInfo, pageSizePt);
        const maxH = 1 - ds.startBox.yPct;
        if (nextH > maxH) {
          const factor = maxH / nextH;
          nextW = Math.max(0.05, nextW * factor);
          nextH = maxH;
        }
        setBox((prev) => ({ ...prev, wPct: nextW, hPct: nextH }));
      }
    };

    const onPointerUp = () => {
      dragStateRef.current = null;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [imageInfo, pageSizePt, computeHeightPctForWidth]);

  const setPresetPosition = (preset: 'top-left' | 'top-right' | 'center' | 'bottom-left' | 'bottom-right') => {
    const pad = 0.04;
    if (preset === 'top-left') {
      setBox((b) => ({ ...b, xPct: pad, yPct: pad }));
    } else if (preset === 'top-right') {
      setBox((b) => ({ ...b, xPct: Math.max(0, 1 - b.wPct - pad), yPct: pad }));
    } else if (preset === 'center') {
      setBox((b) => ({ ...b, xPct: Math.max(0, (1 - b.wPct) / 2), yPct: Math.max(0, (1 - b.hPct) / 2) }));
    } else if (preset === 'bottom-left') {
      setBox((b) => ({ ...b, xPct: pad, yPct: Math.max(0, 1 - b.hPct - pad) }));
    } else {
      setBox((b) => ({ ...b, xPct: Math.max(0, 1 - b.wPct - pad), yPct: Math.max(0, 1 - b.hPct - pad) }));
    }
  };

  const handleWidthSliderChange = (pctInt: number) => {
    if (!imageInfo) return;
    let nextW = Math.max(0.05, Math.min(0.95, pctInt / 100));
    let nextH = computeHeightPctForWidth(nextW, imageInfo, pageSizePt);
    if (nextH > 0.95) {
      const f = 0.95 / nextH;
      nextW = Math.max(0.05, nextW * f);
      nextH = 0.95;
    }
    setBox((prev) => ({
      xPct: Math.max(0, Math.min(1 - nextW, prev.xPct)),
      yPct: Math.max(0, Math.min(1 - nextH, prev.yPct)),
      wPct: nextW,
      hPct: nextH,
    }));
  };

  const handleGeneratePdf = async () => {
    if (!pdfFile || !pdfBytes) {
      setError('Please upload a PDF file first.');
      return;
    }
    if (!imageInfo) {
      setError('Please select an image to add to the PDF.');
      return;
    }

    setLoading(true);
    setError(null);
    setWarning(null);

    try {
      const { bytes: decrypted } = await getDecryptedPdfBytes(pdfBytes, documentPassword);
      const pdfDoc = await PDFDocument.load(decrypted);

      const useJpg = !removeWhiteBg && imageInfo.jpgBytes !== null;
      const embeddedImage = useJpg
        ? await pdfDoc.embedJpg(imageInfo.jpgBytes!)
        : await pdfDoc.embedPng(removeWhiteBg ? imageInfo.transparentPngBytes : imageInfo.pngBytes);

      const totalPages = pdfDoc.getPageCount();
      const normalizedOpacity = Math.max(0.05, Math.min(1, opacity / 100));

      if (insertMode === 'overlay') {
        let targetIndices: number[] = [];
        if (pageApplyMode === 'current') {
          targetIndices = [Math.max(0, Math.min(totalPages - 1, currentPage - 1))];
        } else if (pageApplyMode === 'first') {
          targetIndices = [0];
        } else if (pageApplyMode === 'last') {
          targetIndices = [totalPages - 1];
        } else if (pageApplyMode === 'all') {
          targetIndices = Array.from({ length: totalPages }, (_, i) => i);
        } else {
          targetIndices = parseCustomPages(customPages, totalPages).map((p) => p - 1);
          if (targetIndices.length === 0) {
            throw new Error('Please enter valid page numbers (e.g. 1, 2-4).');
          }
        }

        const pages = pdfDoc.getPages();
        for (const pIdx of targetIndices) {
          const page = pages[pIdx];
          if (!page) continue;
          const cropBox = page.getCropBox();
          const rotationDeg = page.getRotation().angle;
          const draw = computePdfDrawParams(box, cropBox, rotationDeg);

          page.drawImage(embeddedImage, {
            x: draw.x,
            y: draw.y,
            width: draw.width,
            height: draw.height,
            rotate: degrees(draw.rotateDeg),
            opacity: normalizedOpacity,
          });
        }
      } else {
        // Insert image cleanly as its own dedicated PDF page so existing PDF pages stay 100% untouched
        const refPage = pdfDoc.getPage(Math.max(0, Math.min(totalPages - 1, currentPage - 1)));
        const refCrop = refPage.getCropBox();
        const refRot = ((refPage.getRotation().angle % 360) + 360) % 360;
        const pageW = refRot === 90 || refRot === 270 ? refCrop.height : refCrop.width;
        const pageH = refRot === 90 || refRot === 270 ? refCrop.width : refCrop.height;

        const margin = 36;
        const availW = Math.max(60, pageW - margin * 2);
        const availH = Math.max(60, pageH - margin * 2);
        const fit = Math.min(availW / imageInfo.naturalWidth, availH / imageInfo.naturalHeight);
        const drawW = imageInfo.naturalWidth * fit;
        const drawH = imageInfo.naturalHeight * fit;

        const insertIndex = insertMode === 'new-page-before' ? Math.max(0, currentPage - 1) : Math.min(totalPages, currentPage);
        const newPage = pdfDoc.insertPage(insertIndex, [pageW, pageH]);
        newPage.drawImage(embeddedImage, {
          x: (pageW - drawW) / 2,
          y: (pageH - drawH) / 2,
          width: drawW,
          height: drawH,
          opacity: normalizedOpacity,
        });
      }

      const finalBytes = await pdfDoc.save({ useObjectStreams: true });
      const blob = new Blob([finalBytes], { type: 'application/pdf' });
      if (outputUrl) URL.revokeObjectURL(outputUrl);
      const url = URL.createObjectURL(blob);

      setOutputPdfBytes(finalBytes);
      setOutputUrl(url);

      // Load output preview cleanly via pdfjs
      const outProxy = await pdfjsLib.getDocument({
        data: finalBytes.slice(0),
        cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/cmaps/`,
        cMapPacked: true,
      }).promise;
      setOutputProxy(outProxy);
      setOutputNumPages(outProxy.numPages);
      setOutputPage(
        insertMode === 'new-page-after'
          ? Math.min(outProxy.numPages, currentPage + 1)
          : Math.min(outProxy.numPages, currentPage)
      );
      setViewingOutput(true);
    } catch (err: any) {
      setError(err?.message || 'Failed to add image to PDF.');
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = () => {
    if (!outputUrl) return;
    const baseName = pdfFile?.name ? pdfFile.name.replace(/\.pdf$/i, '') : 'document';
    const a = document.createElement('a');
    a.href = outputUrl;
    a.download = `${baseName}_with_image.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const resetAll = () => {
    if (outputUrl) URL.revokeObjectURL(outputUrl);
    if (imageInfo) {
      URL.revokeObjectURL(imageInfo.previewUrl);
      if (imageInfo.transparentPreviewUrl !== imageInfo.previewUrl) {
        URL.revokeObjectURL(imageInfo.transparentPreviewUrl);
      }
    }
    setPdfFile(null);
    setPdfBytes(null);
    setPdfDocProxy(null);
    setNumPages(0);
    setCurrentPage(1);
    setIsEncrypted(false);
    setDocumentPassword('');
    setImageInfo(null);
    setOutputPdfBytes(null);
    setOutputUrl(null);
    setOutputProxy(null);
    setViewingOutput(false);
    setError(null);
    setWarning(null);
  };

  if (!pdfFile) {
    return (
      <div className="w-full max-w-lg mx-auto border-2 border-dashed border-border rounded-2xl px-4 py-5 sm:px-6 sm:py-6 text-center bg-bg-secondary/35 hover:border-accent/60 hover:bg-bg-secondary/60 transition-all cursor-pointer relative group">
        <input
          type="file"
          accept="application/pdf"
          onChange={handlePdfUpload}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
        <div className="flex flex-col items-center">
          <div className="w-10 h-10 sm:w-11 sm:h-11 bg-accent/10 text-accent rounded-xl mb-2.5 flex items-center justify-center transition-transform group-hover:scale-105">
            <Upload className="w-5 h-5" />
          </div>
          <p className="font-bold text-sm sm:text-base text-text-primary mb-0.5">Select or Drop PDF</p>
          <p className="text-text-muted text-xs mb-3">
            Place, resize, and preview your image directly on any PDF page
          </p>
          <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent group-hover:bg-accent-hover text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors">
            <Upload className="w-3.5 h-3.5 shrink-0" />
            Select PDF
          </span>
          <p className="mt-2.5 text-[11px] font-medium text-text-muted">Supports: PDF</p>
        </div>
      </div>
    );
  }

  const activeImagePreviewUrl = imageInfo
    ? removeWhiteBg
      ? imageInfo.transparentPreviewUrl
      : imageInfo.previewUrl
    : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-5">
      {/* Left Settings Panel */}
      <div className="bg-surface border border-border rounded-2xl p-3 sm:p-5 flex flex-col gap-3.5 sm:gap-5 order-2 lg:order-1 shadow-sm">
        <div className="flex items-center justify-between bg-bg-secondary rounded-xl px-3 py-2 sm:px-3.5 sm:py-2.5 border border-border">
          <div className="flex items-center gap-2 overflow-hidden min-w-0">
            <FileText className="w-4 h-4 text-accent shrink-0" />
            <span className="text-xs sm:text-sm font-semibold truncate">{pdfFile.name}</span>
          </div>
          <button
            onClick={resetAll}
            className="text-red-500 hover:bg-red-500/10 p-1.5 rounded-md transition-colors"
            title="Remove PDF"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>

        {isEncrypted && (
          <div className="p-4 bg-amber-500/10 border border-amber-500/20 rounded-xl space-y-2.5">
            <label className="text-xs font-bold text-amber-600 flex items-center gap-1.5">
              <Lock className="w-4 h-4" /> Document Password Required
            </label>
            <div className="flex gap-2">
              <input
                type="password"
                className="fi border-amber-500/40 flex-1"
                value={documentPassword}
                onChange={(e) => setDocumentPassword(e.target.value)}
                placeholder="Enter PDF password"
              />
              <button
                type="button"
                onClick={() => pdfBytes && loadPdfDocument(pdfBytes, documentPassword)}
                className="btn bp text-xs px-4"
              >
                Unlock
              </button>
            </div>
          </div>
        )}

        {/* Step 1: Select Image */}
        <div className="fg">
          <label className="fl flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <ImageIcon className="w-4 h-4 text-accent" /> Select Image (Photo, Logo, Signature)
            </span>
            {imageInfo && (
              <span className="text-[11px] text-emerald-600 font-semibold">
                {imageInfo.naturalWidth} × {imageInfo.naturalHeight}px
              </span>
            )}
          </label>
          <input
            type="file"
            accept="image/*"
            className="fi"
            onChange={handleImageUpload}
          />
          <p className="text-[11px] text-text-muted mt-1">
            Supports JPG, PNG, WebP, GIF, BMP, and SVG. Auto-sized so your PDF stays visible.
          </p>
        </div>

        {/* Placement Mode */}
        <div className="fg">
          <label className="fl flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-accent" /> How to Add Image
          </label>
          <select
            className="fi font-medium"
            value={insertMode}
            onChange={(e) => {
              setInsertMode(e.target.value as InsertMode);
              setViewingOutput(false);
            }}
          >
            <option value="overlay">Place on Existing PDF Page (Move & Resize on Preview)</option>
            <option value="new-page-after">Insert as a New Page (After Current Page)</option>
            <option value="new-page-before">Insert as a New Page (Before Current Page)</option>
          </select>
        </div>

        {insertMode === 'overlay' && imageInfo && (
          <>
            {/* Quick Position Presets */}
            <div className="fg">
              <label className="fl flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Move className="w-4 h-4 text-accent" /> Position on Page
                </span>
                <span className="text-[11px] text-text-muted">Or drag directly on preview</span>
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button type="button" onClick={() => setPresetPosition('top-left')} className="btn bs text-xs py-1.5">
                  Top Left
                </button>
                <button type="button" onClick={() => setPresetPosition('center')} className="btn bs text-xs py-1.5">
                  Center
                </button>
                <button type="button" onClick={() => setPresetPosition('top-right')} className="btn bs text-xs py-1.5">
                  Top Right
                </button>
                <button type="button" onClick={() => setPresetPosition('bottom-left')} className="btn bs text-xs py-1.5">
                  Bottom Left
                </button>
                <div />
                <button type="button" onClick={() => setPresetPosition('bottom-right')} className="btn bs text-xs py-1.5">
                  Bottom Right
                </button>
              </div>
            </div>

            {/* Image Width % Slider */}
            <div className="fg">
              <label className="fl flex items-center justify-between">
                <span>Image Size (Width)</span>
                <span className="text-xs font-bold text-accent">{Math.round(box.wPct * 100)}% of page</span>
              </label>
              <input
                type="range"
                min={5}
                max={95}
                value={Math.round(box.wPct * 100)}
                onChange={(e) => handleWidthSliderChange(Number(e.target.value))}
                className="w-full accent-accent cursor-pointer"
              />
            </div>

            {/* Which Pages */}
            <div className="fg">
              <label className="fl">Apply to Pages</label>
              <select
                className="fi font-medium"
                value={pageApplyMode}
                onChange={(e) => setPageApplyMode(e.target.value as PageApplyMode)}
              >
                <option value="current">Current Previewed Page (Page {currentPage})</option>
                <option value="first">First Page Only (Page 1)</option>
                <option value="last">Last Page Only (Page {numPages || 1})</option>
                <option value="all">All Pages ({numPages || 1} pages)</option>
                <option value="custom">Custom Page Numbers (e.g. 1, 3-5)</option>
              </select>
              {pageApplyMode === 'custom' && (
                <input
                  type="text"
                  className="fi mt-2"
                  value={customPages}
                  onChange={(e) => setCustomPages(e.target.value)}
                  placeholder="e.g., 1, 3-5"
                />
              )}
            </div>
          </>
        )}

        {/* Opacity & Transparent White Background (great for stamps & signatures) */}
        {imageInfo && (
          <div className="space-y-3 border-t border-border pt-4">
            <div className="fg">
              <label className="fl flex items-center justify-between">
                <span>Image Opacity</span>
                <span className="text-xs font-bold text-accent">{opacity}%</span>
              </label>
              <input
                type="range"
                min={10}
                max={100}
                value={opacity}
                onChange={(e) => setOpacity(Number(e.target.value))}
                className="w-full accent-accent cursor-pointer"
              />
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer text-xs font-medium text-text-primary select-none">
              <input
                type="checkbox"
                checked={removeWhiteBg}
                onChange={(e) => setRemoveWhiteBg(e.target.checked)}
                className="w-4 h-4 rounded accent-accent"
              />
              <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
              <span>Make white background transparent (ideal for signatures & stamps)</span>
            </label>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3 mt-auto pt-2">
          <button
            type="button"
            onClick={handleGeneratePdf}
            disabled={loading || !pdfDocProxy || !imageInfo}
            className="btn bp flex-1 gap-2"
          >
            {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
            {loading ? 'Applying Image...' : 'Add Image to PDF'}
          </button>
          {outputUrl && (
            <button type="button" onClick={handleDownload} className="btn bs flex-1 gap-2 border-emerald-500/40 text-emerald-700">
              <Download className="w-4 h-4" /> Download PDF
            </button>
          )}
        </div>
      </div>

      {/* Right Interactive Preview Panel */}
      <div className="bg-surface border border-border rounded-2xl p-3 sm:p-5 flex flex-col gap-3 sm:gap-4 order-1 lg:order-2 shadow-sm min-h-[240px] sm:min-h-[460px]">
        {error && (
          <div className="bg-red-500/10 border border-red-500/20 text-red-500 p-3.5 rounded-xl text-sm">
            {error}
          </div>
        )}
        {warning && (
          <div className="bg-amber-500/10 border border-amber-500/20 text-amber-600 p-3.5 rounded-xl text-sm">
            {warning}
          </div>
        )}

        {/* Preview Header + Output Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border">
          <div className="flex items-center gap-2">
            {outputPdfBytes && (
              <div className="inline-flex rounded-lg bg-bg-secondary p-1 border border-border">
                <button
                  type="button"
                  onClick={() => setViewingOutput(false)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                    !viewingOutput ? 'bg-surface text-text-primary shadow-sm' : 'text-text-muted'
                  }`}
                >
                  Edit Placement
                </button>
                <button
                  type="button"
                  onClick={() => setViewingOutput(true)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors flex items-center gap-1 ${
                    viewingOutput ? 'bg-surface text-emerald-600 shadow-sm' : 'text-text-muted'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Final PDF
                </button>
              </div>
            )}
            {!outputPdfBytes && (
              <span className="text-sm font-bold text-text-primary">
                Live Page Preview
              </span>
            )}
          </div>

          {/* Page Navigation */}
          {(viewingOutput ? outputNumPages : numPages) > 0 && (
            <div className="flex items-center gap-1.5 text-xs font-medium">
              <button
                type="button"
                onClick={() =>
                  viewingOutput
                    ? setOutputPage((p) => Math.max(1, p - 1))
                    : setCurrentPage((p) => Math.max(1, p - 1))
                }
                disabled={(viewingOutput ? outputPage : currentPage) <= 1}
                className="p-1.5 rounded-md border border-border hover:bg-bg-secondary disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2">
                Page {viewingOutput ? outputPage : currentPage} / {viewingOutput ? outputNumPages : numPages}
              </span>
              <button
                type="button"
                onClick={() =>
                  viewingOutput
                    ? setOutputPage((p) => Math.min(outputNumPages, p + 1))
                    : setCurrentPage((p) => Math.min(numPages, p + 1))
                }
                disabled={(viewingOutput ? outputPage : currentPage) >= (viewingOutput ? outputNumPages : numPages)}
                className="p-1.5 rounded-md border border-border hover:bg-bg-secondary disabled:opacity-40"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Canvas Stage */}
        <div className="flex-1 bg-bg-secondary rounded-xl p-2 sm:p-3 flex items-center justify-center overflow-auto min-h-[220px] sm:min-h-[380px]">
          {!pdfDocProxy ? (
            <div className="text-center text-text-muted text-sm py-12">
              {isEncrypted
                ? 'Enter the PDF password on the left to unlock and preview pages.'
                : 'Loading PDF preview...'}
            </div>
          ) : viewingOutput ? (
            <div className="relative shadow-lg border border-border bg-white max-w-full">
              <canvas ref={outputCanvasRef} className="block max-w-full h-auto" />
            </div>
          ) : (
            <div
              ref={stageRef}
              className="relative inline-block shadow-lg border border-border bg-white select-none max-w-full"
              style={{ touchAction: 'none' }}
            >
              <canvas ref={previewCanvasRef} className="block max-w-full h-auto pointer-events-none" />

              {/* Interactive Draggable/Resizable Image Overlay */}
              {insertMode === 'overlay' && activeImagePreviewUrl && (
                <div
                  onPointerDown={(e) => startPointerDrag(e, 'move')}
                  style={{
                    left: `${box.xPct * 100}%`,
                    top: `${box.yPct * 100}%`,
                    width: `${box.wPct * 100}%`,
                    height: `${box.hPct * 100}%`,
                    opacity: opacity / 100,
                  }}
                  className="absolute border-2 border-accent bg-accent/5 cursor-move group"
                  title="Drag to move image"
                >
                  <img
                    src={activeImagePreviewUrl}
                    alt="Overlay preview"
                    draggable={false}
                    className="w-full h-full object-fill pointer-events-none block"
                  />
                  {/* Bottom-Right Resize Handle */}
                  <div
                    onPointerDown={(e) => startPointerDrag(e, 'resize')}
                    title="Drag corner to resize"
                    className="absolute -bottom-2 -right-2 w-5 h-5 rounded-full bg-accent border-2 border-white shadow cursor-nwse-resize"
                  />
                </div>
              )}

              {insertMode !== 'overlay' && activeImagePreviewUrl && (
                <div className="absolute inset-x-3 bottom-3 bg-slate-900/85 text-white text-xs px-3 py-2 rounded-lg text-center pointer-events-none">
                  Image will be inserted on its own dedicated page{' '}
                  {insertMode === 'new-page-before' ? `before page ${currentPage}` : `after page ${currentPage}`}.
                </div>
              )}
            </div>
          )}
        </div>

        {outputUrl && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-3.5">
            <span className="text-xs font-semibold text-emerald-700">
              PDF updated cleanly — original PDF content and image are both preserved.
            </span>
            <button type="button" onClick={handleDownload} className="btn bp text-xs py-2 px-4 gap-1.5 shrink-0">
              <Download className="w-3.5 h-3.5" /> Download PDF
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
