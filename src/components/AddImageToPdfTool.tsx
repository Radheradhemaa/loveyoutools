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
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  RotateCcw,
  Plus,
  Copy,
  Check,
  PenTool,
  ArrowUp,
  ArrowDown,
  X,
  Unlock,
  Eye,
  EyeOff,
  AlertCircle,
} from 'lucide-react';
import { PDFDocument, PDFImage, degrees } from 'pdf-lib';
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
  assetKey: string;
  fileName: string;
  previewUrl: string;
  transparentPreviewUrl: string;
  pngBytes: Uint8Array;
  transparentPngBytes: Uint8Array;
  jpgBytes: Uint8Array | null;
  naturalWidth: number;
  naturalHeight: number;
}

interface ImageLayer {
  id: string;
  name: string;
  kind: 'image' | 'signature';
  imageInfo: LoadedImageInfo;
  insertMode: InsertMode;
  pageApplyMode: PageApplyMode;
  targetPage: number;
  customPages: string;
  box: PlacementBox;
  opacity: number;
  removeWhiteBg: boolean;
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
      assetKey: `asset_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      fileName: file.name,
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

function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function doesLayerApplyToPage(layer: ImageLayer, pageNum: number, totalPages: number): boolean {
  if (layer.insertMode !== 'overlay') return false;
  if (layer.pageApplyMode === 'current') return layer.targetPage === pageNum;
  if (layer.pageApplyMode === 'first') return pageNum === 1;
  if (layer.pageApplyMode === 'last') return pageNum === Math.max(1, totalPages);
  if (layer.pageApplyMode === 'all') return true;
  return parseCustomPages(layer.customPages, totalPages).includes(pageNum);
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
  const [passwordPrompt, setPasswordPrompt] = useState<{
    file: File;
    rawBytes: Uint8Array;
  } | null>(null);
  const [modalPassword, setModalPassword] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalChecking, setModalChecking] = useState(false);
  const [showModalPassword, setShowModalPassword] = useState(false);
  const modalPasswordInputRef = useRef<HTMLInputElement | null>(null);

  const [layers, setLayers] = useState<ImageLayer[]>([]);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);

  // Draw signature modal state
  const [showSignPad, setShowSignPad] = useState(false);
  const [signColor, setSignColor] = useState('#0f172a');
  const [signStrokeWidth, setSignStrokeWidth] = useState(3.5);
  const [signHasInk, setSignHasInk] = useState(false);
  const signCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const signDrawingRef = useRef(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const [outputPdfBytes, setOutputPdfBytes] = useState<Uint8Array | null>(null);
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [outputProxy, setOutputProxy] = useState<any>(null);
  const [outputPage, setOutputPage] = useState(1);
  const [outputNumPages, setOutputNumPages] = useState(0);
  const [outputPageSizePt, setOutputPageSizePt] = useState<{ width: number; height: number }>({ width: 595, height: 842 });
  const [viewingOutput, setViewingOutput] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({ width: 520, height: 460 });

  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const outputCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const previewRenderTaskRef = useRef<any>(null);
  const outputRenderTaskRef = useRef<any>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const suppressNextStageClickRef = useRef(false);

  const dragStateRef = useRef<{
    layerId: string;
    type: 'move' | 'resize';
    startClientX: number;
    startClientY: number;
    startBox: PlacementBox;
    imageInfo: LoadedImageInfo;
    stageW: number;
    stageH: number;
  } | null>(null);

  const selectedLayer = layers.find((l) => l.id === selectedLayerId) ?? null;

  // Compute height percentage keeping exact image aspect ratio relative to PDF page aspect ratio
  const computeHeightPctForWidth = useCallback(
    (wPct: number, img: LoadedImageInfo, pg: { width: number; height: number }) => {
      const pageAspect = pg.width / Math.max(1, pg.height);
      const imgAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
      return (wPct * pageAspect) / Math.max(0.05, imgAspect);
    },
    []
  );

  // Compute a clean non-overlapping smart default box staggered by existing item count
  const computeSmartDefaultBox = useCallback(
    (img: LoadedImageInfo, pg: { width: number; height: number }, existingIndex: number, isSignature = false): PlacementBox => {
      let wPct = isSignature ? 0.26 : 0.28;
      let hPct = computeHeightPctForWidth(wPct, img, pg);
      if (hPct > 0.32) {
        const scale = 0.32 / hPct;
        wPct = Math.max(0.08, wPct * scale);
        hPct = 0.32;
      }

      // Cycle corners/positions so multiple added images don't cover each other directly
      const slot = existingIndex % 4;
      let xPct = Math.max(0.04, 1 - wPct - 0.05);
      let yPct = 0.05;

      if (isSignature && existingIndex === 0) {
        yPct = Math.max(0.04, 1 - hPct - 0.06);
      } else if (slot === 1) {
        xPct = Math.max(0.04, 1 - wPct - 0.05);
        yPct = Math.max(0.04, 1 - hPct - 0.06);
      } else if (slot === 2) {
        xPct = 0.05;
        yPct = 0.05;
      } else if (slot === 3) {
        xPct = 0.05;
        yPct = Math.max(0.04, 1 - hPct - 0.06);
      }

      return { xPct, yPct, wPct, hPct };
    },
    [computeHeightPctForWidth]
  );

  const revokeUnusedAssets = useCallback((removedAssets: LoadedImageInfo[], remainingLayers: ImageLayer[]) => {
    const stillUsedKeys = new Set(remainingLayers.map((l) => l.imageInfo.assetKey));
    const revokedKeys = new Set<string>();
    for (const asset of removedAssets) {
      if (stillUsedKeys.has(asset.assetKey) || revokedKeys.has(asset.assetKey)) continue;
      revokedKeys.add(asset.assetKey);
      URL.revokeObjectURL(asset.previewUrl);
      if (asset.transparentPreviewUrl !== asset.previewUrl) {
        URL.revokeObjectURL(asset.transparentPreviewUrl);
      }
    }
  }, []);

  useEffect(() => {
    if (passwordPrompt) {
      const t = window.setTimeout(() => {
        modalPasswordInputRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(t);
    }
  }, [passwordPrompt]);

  const tryOpenPdfQuick = useCallback(async (rawBytes: Uint8Array, pwd?: string): Promise<{ ok: boolean; needsPassword: boolean }> => {
    let loadingTask: any = null;
    try {
      loadingTask = pdfjsLib.getDocument({
        data: rawBytes.slice(0),
        password: pwd || undefined,
        cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/cmaps/`,
        cMapPacked: true,
      });
      const proxy = await loadingTask.promise;
      await proxy.destroy();
      return { ok: true, needsPassword: false };
    } catch (err: any) {
      const msg = typeof err === 'string' ? err : (err?.message || '');
      if (err?.name === 'PasswordException' || msg.toLowerCase().includes('password')) {
        return { ok: false, needsPassword: true };
      }
      try {
        const encrypted = await checkIsPdfEncrypted(rawBytes);
        if (!encrypted) return { ok: true, needsPassword: false };
        if (pwd !== undefined) {
          await getDecryptedPdfBytes(rawBytes, pwd);
          return { ok: true, needsPassword: false };
        }
        return { ok: false, needsPassword: true };
      } catch {
        return { ok: false, needsPassword: true };
      }
    } finally {
      try {
        await loadingTask?.destroy();
      } catch {
        // ignore cleanup errors
      }
    }
  }, []);

  const loadPdfDocument = useCallback(
    async (rawBytes: Uint8Array, pwd: string, pendingFile?: File) => {
      try {
        setError(null);
        const { bytes, workingPassword } = await getDecryptedPdfBytes(rawBytes, pwd);
        const loadingTask = pdfjsLib.getDocument({
          data: bytes.slice(0),
          cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/cmaps/`,
          cMapPacked: true,
        });
        const proxy = await loadingTask.promise;
        if (pendingFile) {
          setPdfFile(pendingFile);
        }
        if (workingPassword !== undefined) {
          setDocumentPassword(workingPassword);
        }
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
      } catch (err: any) {
        const msg = err?.message || '';
        if (err?.name === 'PasswordException' || msg.toLowerCase().includes('password')) {
          if (pendingFile) {
            setModalPassword('');
            setModalError(pwd ? 'Incorrect password. Please try again.' : null);
            setShowModalPassword(false);
            setPasswordPrompt({ file: pendingFile, rawBytes });
          } else {
            setIsEncrypted(true);
            setWarning('This PDF is password protected. Enter the password to unlock preview.');
            if (pwd) {
              setError('Incorrect password. Please try again.');
            }
          }
        } else {
          setError('Could not load PDF file: ' + (msg || 'Invalid PDF.'));
        }
      }
    },
    []
  );

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    setWarning(null);

    const buf = await file.arrayBuffer();
    const u8 = new Uint8Array(buf);
    const flaggedEncrypted = await checkIsPdfEncrypted(buf).catch(() => false);
    const quickCheck = await tryOpenPdfQuick(u8);

    if (flaggedEncrypted || quickCheck.needsPassword) {
      if (quickCheck.needsPassword) {
        setModalPassword('');
        setModalError(null);
        setShowModalPassword(false);
        setPasswordPrompt({ file, rawBytes: u8 });
        return;
      }

      // Owner/restrictions-only encryption: try empty password silently first
      try {
        const { bytes: decrypted } = await getDecryptedPdfBytes(u8, '');
        setPdfFile(file);
        setOutputUrl(null);
        setOutputPdfBytes(null);
        setViewingOutput(false);
        await loadPdfDocument(decrypted, '', file);
        return;
      } catch {
        setModalPassword('');
        setModalError(null);
        setShowModalPassword(false);
        setPasswordPrompt({ file, rawBytes: u8 });
        return;
      }
    }

    setPdfFile(file);
    setOutputUrl(null);
    setOutputPdfBytes(null);
    setViewingOutput(false);
    await loadPdfDocument(u8, '', file);
  };

  const handlePasswordModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordPrompt) return;

    const rawPwd = modalPassword;
    const trimmedPwd = rawPwd.trim();
    if (!rawPwd && !trimmedPwd) {
      setModalError('Please enter the PDF password.');
      modalPasswordInputRef.current?.focus();
      return;
    }

    setModalChecking(true);
    setModalError(null);

    try {
      const candidates = rawPwd === trimmedPwd ? [rawPwd] : [rawPwd, trimmedPwd];
      let unlockedBytes: Uint8Array | null = null;
      let matchedPwd = '';

      for (const candidate of candidates) {
        if (!candidate) continue;
        try {
          const { bytes } = await getDecryptedPdfBytes(passwordPrompt.rawBytes, candidate);
          unlockedBytes = bytes;
          matchedPwd = candidate;
          break;
        } catch {
          // Try next candidate
        }
      }

      if (!unlockedBytes) {
        setModalError('Incorrect password. Please check Caps Lock and try again.');
        modalPasswordInputRef.current?.focus();
        modalPasswordInputRef.current?.select();
        return;
      }

      const activeFile = passwordPrompt.file;
      setPasswordPrompt(null);
      setModalPassword('');
      setModalError(null);
      setShowModalPassword(false);
      setDocumentPassword(matchedPwd);
      setPdfFile(activeFile);
      setOutputUrl(null);
      setOutputPdfBytes(null);
      setViewingOutput(false);
      await loadPdfDocument(unlockedBytes, matchedPwd, activeFile);
    } finally {
      setModalChecking(false);
    }
  };

  const handlePasswordModalCancel = () => {
    if (modalChecking) return;
    setPasswordPrompt(null);
    setModalPassword('');
    setModalError(null);
    setShowModalPassword(false);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    setError(null);
    try {
      const addedLayers: ImageLayer[] = [];
      const baseCount = layers.length;
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const loaded = await prepareImageAssets(file);
        const defaultBox = computeSmartDefaultBox(loaded, pageSizePt, baseCount + i, false);
        addedLayers.push({
          id: createId('layer'),
          name: file.name,
          kind: 'image',
          imageInfo: loaded,
          insertMode: 'overlay',
          pageApplyMode: 'current',
          targetPage: currentPage,
          customPages: String(currentPage),
          box: defaultBox,
          opacity: 100,
          removeWhiteBg: false,
        });
      }
      if (addedLayers.length > 0) {
        setLayers((prev) => [...prev, ...addedLayers]);
        setSelectedLayerId(addedLayers[addedLayers.length - 1].id);
        setViewingOutput(false);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to read one or more selected images.');
    }
  };

  const clampZoom = useCallback((val: number) => {
    return Math.round(Math.max(0.25, Math.min(3.0, val)) * 100) / 100;
  }, []);

  const activePagePt = viewingOutput ? outputPageSizePt : pageSizePt;
  const baseFitWidth = Math.max(220, containerSize.width - 28);
  const displayWidth = Math.max(110, Math.round(baseFitWidth * zoom));
  const displayHeight = Math.max(
    110,
    Math.round(displayWidth * (activePagePt.height / Math.max(1, activePagePt.width)))
  );

  // Track preview viewport size for accurate Fit Width / Fit Page & zoomed dimensions
  useEffect(() => {
    const el = previewContainerRef.current;
    if (!el || !pdfFile) return;

    const updateSize = () => {
      setContainerSize((prev) => {
        const w = Math.max(240, el.clientWidth);
        const h = Math.max(240, el.clientHeight);
        if (Math.abs(prev.width - w) < 2 && Math.abs(prev.height - h) < 2) return prev;
        return { width: w, height: h };
      });
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pdfFile, pdfDocProxy]);

  // Ctrl/Cmd + Wheel (and trackpad pinch) zoom inside preview area
  useEffect(() => {
    const el = previewContainerRef.current;
    if (!el || !pdfDocProxy) return;

    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      setZoom((prev) => clampZoom(prev * factor));
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [pdfDocProxy, clampZoom]);

  const handleFitWidth = () => setZoom(1);

  const handleFitPage = () => {
    const availW = Math.max(220, containerSize.width - 28);
    const availH = Math.max(220, containerSize.height - 28);
    const heightAtFitW = availW * (activePagePt.height / Math.max(1, activePagePt.width));
    const fitPageZoom = Math.min(1, availH / Math.max(1, heightAtFitW));
    setZoom(clampZoom(fitPageZoom));
  };

  // Render active input PDF page onto preview canvas (flicker-free & sharp at any zoom)
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const render = async () => {
        if (!pdfDocProxy || !previewCanvasRef.current || viewingOutput) return;
        const page = await pdfDocProxy.getPage(currentPage);
        if (cancelled) return;
        const baseVp = page.getViewport({ scale: 1 });
        const pg = { width: baseVp.width, height: baseVp.height };
        setPageSizePt((prev) =>
          Math.abs(prev.width - pg.width) < 0.5 && Math.abs(prev.height - pg.height) < 0.5 ? prev : pg
        );

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetBackingW = Math.min(2600, Math.max(720, Math.round(displayWidth * dpr)));
        const renderScale = targetBackingW / Math.max(baseVp.width, 1);
        const vp = page.getViewport({ scale: renderScale });

        const offscreen = document.createElement('canvas');
        offscreen.width = Math.max(1, Math.round(vp.width));
        offscreen.height = Math.max(1, Math.round(vp.height));
        const offCtx = offscreen.getContext('2d');
        if (!offCtx) return;
        offCtx.fillStyle = '#ffffff';
        offCtx.fillRect(0, 0, offscreen.width, offscreen.height);

        if (previewRenderTaskRef.current) {
          try {
            previewRenderTaskRef.current.cancel();
          } catch {
            // ignore cancellation error
          }
        }
        const task = page.render({ canvas: offscreen, canvasContext: offCtx, viewport: vp });
        previewRenderTaskRef.current = task;
        await task.promise;
        if (cancelled) {
          offscreen.width = 0;
          offscreen.height = 0;
          return;
        }

        const canvas = previewCanvasRef.current;
        if (canvas) {
          canvas.width = offscreen.width;
          canvas.height = offscreen.height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(offscreen, 0, 0);
          }
        }
        offscreen.width = 0;
        offscreen.height = 0;
      };
      render().catch((e) => {
        if (e?.name !== 'RenderingCancelledException') {
          console.error('Preview render error:', e);
        }
      });
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (previewRenderTaskRef.current) {
        try {
          previewRenderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDocProxy, currentPage, viewingOutput, displayWidth]);

  // Render active output PDF page when viewing output (flicker-free & sharp at any zoom)
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const renderOut = async () => {
        if (!outputProxy || !outputCanvasRef.current || !viewingOutput) return;
        const page = await outputProxy.getPage(outputPage);
        if (cancelled) return;
        const baseVp = page.getViewport({ scale: 1 });
        const pg = { width: baseVp.width, height: baseVp.height };
        setOutputPageSizePt((prev) =>
          Math.abs(prev.width - pg.width) < 0.5 && Math.abs(prev.height - pg.height) < 0.5 ? prev : pg
        );

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetBackingW = Math.min(2600, Math.max(720, Math.round(displayWidth * dpr)));
        const renderScale = targetBackingW / Math.max(baseVp.width, 1);
        const vp = page.getViewport({ scale: renderScale });

        const offscreen = document.createElement('canvas');
        offscreen.width = Math.max(1, Math.round(vp.width));
        offscreen.height = Math.max(1, Math.round(vp.height));
        const offCtx = offscreen.getContext('2d');
        if (!offCtx) return;
        offCtx.fillStyle = '#ffffff';
        offCtx.fillRect(0, 0, offscreen.width, offscreen.height);

        if (outputRenderTaskRef.current) {
          try {
            outputRenderTaskRef.current.cancel();
          } catch {
            // ignore
          }
        }
        const task = page.render({ canvas: offscreen, canvasContext: offCtx, viewport: vp });
        outputRenderTaskRef.current = task;
        await task.promise;
        if (cancelled) {
          offscreen.width = 0;
          offscreen.height = 0;
          return;
        }

        const canvas = outputCanvasRef.current;
        if (canvas) {
          canvas.width = offscreen.width;
          canvas.height = offscreen.height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(offscreen, 0, 0);
          }
        }
        offscreen.width = 0;
        offscreen.height = 0;
      };
      renderOut().catch((e) => {
        if (e?.name !== 'RenderingCancelledException') {
          console.error('Output preview render error:', e);
        }
      });
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (outputRenderTaskRef.current) {
        try {
          outputRenderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [outputProxy, outputPage, viewingOutput, displayWidth]);

  // Signature pad helpers
  const clearSignPad = () => {
    const c = signCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, c.width, c.height);
    setSignHasInk(false);
  };

  const handleSignPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = signCanvasRef.current;
    if (!c) return;
    e.preventDefault();
    c.setPointerCapture(e.pointerId);
    const rect = c.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * c.width;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * c.height;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = signColor;
    ctx.lineWidth = signStrokeWidth * 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.01, y + 0.01);
    ctx.stroke();
    signDrawingRef.current = true;
    setSignHasInk(true);
  };

  const handleSignPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!signDrawingRef.current || !signCanvasRef.current) return;
    const c = signCanvasRef.current;
    const rect = c.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * c.width;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * c.height;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handleSignPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (signDrawingRef.current && signCanvasRef.current) {
      try {
        signCanvasRef.current.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    signDrawingRef.current = false;
  };

  const commitDrawnSignature = async () => {
    const c = signCanvasRef.current;
    if (!c || !signHasInk) return;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const { width, height } = c;
    const imgData = ctx.getImageData(0, 0, width, height);
    const px = imgData.data;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (px[(y * width + x) * 4 + 3] > 10) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX <= minX || maxY <= minY) return;
    const pad = 12;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(width - sx, maxX - minX + pad * 2);
    const sh = Math.min(height - sy, maxY - minY + pad * 2);

    const trimmed = document.createElement('canvas');
    trimmed.width = Math.max(1, sw);
    trimmed.height = Math.max(1, sh);
    const tCtx = trimmed.getContext('2d');
    if (!tCtx) return;
    tCtx.drawImage(c, sx, sy, sw, sh, 0, 0, sw, sh);

    const pngBlob = await new Promise<Blob | null>((resolve) => trimmed.toBlob(resolve, 'image/png'));
    if (!pngBlob) return;
    const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
    const previewUrl = URL.createObjectURL(pngBlob);

    const loaded: LoadedImageInfo = {
      assetKey: createId('sign_asset'),
      fileName: `Signature ${layers.filter((l) => l.kind === 'signature').length + 1}`,
      previewUrl,
      transparentPreviewUrl: previewUrl,
      pngBytes,
      transparentPngBytes: pngBytes,
      jpgBytes: null,
      naturalWidth: trimmed.width,
      naturalHeight: trimmed.height,
    };

    const defaultBox = computeSmartDefaultBox(loaded, pageSizePt, layers.length, true);
    const newLayer: ImageLayer = {
      id: createId('layer'),
      name: loaded.fileName,
      kind: 'signature',
      imageInfo: loaded,
      insertMode: 'overlay',
      pageApplyMode: 'current',
      targetPage: currentPage,
      customPages: String(currentPage),
      box: defaultBox,
      opacity: 100,
      removeWhiteBg: false,
    };

    setLayers((prev) => [...prev, newLayer]);
    setSelectedLayerId(newLayer.id);
    setViewingOutput(false);
    setShowSignPad(false);
    setSignHasInk(false);
  };

  // Layer management helpers
  const updateLayer = useCallback((id: string, updater: (layer: ImageLayer) => ImageLayer) => {
    setLayers((prev) => prev.map((l) => (l.id === id ? updater(l) : l)));
  }, []);

  const selectLayerAndJumpToPage = (layer: ImageLayer) => {
    setSelectedLayerId(layer.id);
    setViewingOutput(false);
    if (layer.pageApplyMode === 'current' && layer.targetPage >= 1 && layer.targetPage <= Math.max(1, numPages)) {
      setCurrentPage(layer.targetPage);
    } else if (layer.pageApplyMode === 'first') {
      setCurrentPage(1);
    } else if (layer.pageApplyMode === 'last' && numPages > 0) {
      setCurrentPage(numPages);
    }
  };

  const duplicateLayer = (layer: ImageLayer) => {
    const offset = 0.04;
    const nextX = layer.box.xPct + offset + layer.box.wPct <= 1 ? layer.box.xPct + offset : Math.max(0.02, layer.box.xPct - offset);
    const nextY = layer.box.yPct + offset + layer.box.hPct <= 1 ? layer.box.yPct + offset : Math.max(0.02, layer.box.yPct - offset);
    const copy: ImageLayer = {
      ...layer,
      id: createId('layer'),
      name: `${layer.name} (Copy)`,
      targetPage: currentPage,
      box: { ...layer.box, xPct: nextX, yPct: nextY },
    };
    setLayers((prev) => [...prev, copy]);
    setSelectedLayerId(copy.id);
    setViewingOutput(false);
  };

  const moveLayerOrder = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= layers.length) return;
    setLayers((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const removeLayer = (id: string) => {
    const target = layers.find((l) => l.id === id);
    const remaining = layers.filter((l) => l.id !== id);
    setLayers(remaining);
    if (target) {
      revokeUnusedAssets([target.imageInfo], remaining);
    }
    if (selectedLayerId === id) {
      setSelectedLayerId(null);
    }
  };

  // Pointer drag & resize handlers on the preview stage
  const startPointerDrag = (e: React.PointerEvent, layer: ImageLayer, type: 'move' | 'resize') => {
    if (!stageRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    suppressNextStageClickRef.current = true;
    setSelectedLayerId(layer.id);
    const rect = stageRef.current.getBoundingClientRect();
    dragStateRef.current = {
      layerId: layer.id,
      type,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startBox: { ...layer.box },
      imageInfo: layer.imageInfo,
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
        updateLayer(ds.layerId, (l) => ({
          ...l,
          box: { ...l.box, xPct: nextX, yPct: nextY },
        }));
      } else {
        const rawW = ds.startBox.wPct + dxPct;
        const maxW = Math.min(0.96, 1 - ds.startBox.xPct);
        let nextW = Math.max(0.05, Math.min(maxW, rawW));
        let nextH = computeHeightPctForWidth(nextW, ds.imageInfo, pageSizePt);
        const maxH = 1 - ds.startBox.yPct;
        if (nextH > maxH) {
          const factor = maxH / nextH;
          nextW = Math.max(0.04, nextW * factor);
          nextH = maxH;
        }
        updateLayer(ds.layerId, (l) => ({
          ...l,
          box: { ...l.box, wPct: nextW, hPct: nextH },
        }));
      }
    };

    const onPointerUp = () => {
      if (dragStateRef.current) {
        dragStateRef.current = null;
        window.setTimeout(() => {
          suppressNextStageClickRef.current = false;
        }, 60);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [pageSizePt, computeHeightPctForWidth, updateLayer]);

  const setPresetPosition = (preset: 'top-left' | 'top-right' | 'center' | 'bottom-left' | 'bottom-right') => {
    if (!selectedLayer) return;
    const pad = 0.04;
    updateLayer(selectedLayer.id, (l) => {
      const b = l.box;
      if (preset === 'top-left') return { ...l, box: { ...b, xPct: pad, yPct: pad } };
      if (preset === 'top-right') return { ...l, box: { ...b, xPct: Math.max(0, 1 - b.wPct - pad), yPct: pad } };
      if (preset === 'center') {
        return { ...l, box: { ...b, xPct: Math.max(0, (1 - b.wPct) / 2), yPct: Math.max(0, (1 - b.hPct) / 2) } };
      }
      if (preset === 'bottom-left') return { ...l, box: { ...b, xPct: pad, yPct: Math.max(0, 1 - b.hPct - pad) } };
      return { ...l, box: { ...b, xPct: Math.max(0, 1 - b.wPct - pad), yPct: Math.max(0, 1 - b.hPct - pad) } };
    });
  };

  const handleWidthSliderChange = (pctInt: number) => {
    if (!selectedLayer) return;
    let nextW = Math.max(0.05, Math.min(0.95, pctInt / 100));
    let nextH = computeHeightPctForWidth(nextW, selectedLayer.imageInfo, pageSizePt);
    if (nextH > 0.95) {
      const f = 0.95 / nextH;
      nextW = Math.max(0.05, nextW * f);
      nextH = 0.95;
    }
    updateLayer(selectedLayer.id, (l) => ({
      ...l,
      box: {
        xPct: Math.max(0, Math.min(1 - nextW, l.box.xPct)),
        yPct: Math.max(0, Math.min(1 - nextH, l.box.yPct)),
        wPct: nextW,
        hPct: nextH,
      },
    }));
  };

  const handleGeneratePdf = async () => {
    if (!pdfFile || !pdfBytes) {
      setError('Please upload a PDF file first.');
      return;
    }
    if (layers.length === 0) {
      setError('Please add at least one image or signature to the PDF.');
      return;
    }

    setLoading(true);
    setError(null);
    setWarning(null);

    try {
      const { bytes: decrypted } = await getDecryptedPdfBytes(pdfBytes, documentPassword);
      const pdfDoc = await PDFDocument.load(decrypted);
      const origTotalPages = pdfDoc.getPageCount();

      // Cache embedded images by assetKey + transparency flag to keep file size small
      const embeddedCache = new Map<string, PDFImage>();
      const getEmbedded = async (layer: ImageLayer): Promise<PDFImage> => {
        const useJpg = !layer.removeWhiteBg && layer.imageInfo.jpgBytes !== null;
        const cacheKey = `${layer.imageInfo.assetKey}_${layer.removeWhiteBg ? 'trans' : useJpg ? 'jpg' : 'png'}`;
        const cached = embeddedCache.get(cacheKey);
        if (cached) return cached;

        const embedded = useJpg
          ? await pdfDoc.embedJpg(layer.imageInfo.jpgBytes!)
          : await pdfDoc.embedPng(
              layer.removeWhiteBg ? layer.imageInfo.transparentPngBytes : layer.imageInfo.pngBytes
            );
        embeddedCache.set(cacheKey, embedded);
        return embedded;
      };

      // Pass 1: Draw all overlay layers onto the original pages in exact stacking order
      const origPages = pdfDoc.getPages();
      for (const layer of layers) {
        if (layer.insertMode !== 'overlay') continue;
        const embeddedImage = await getEmbedded(layer);
        const normalizedOpacity = Math.max(0.05, Math.min(1, layer.opacity / 100));

        let targetIndices: number[] = [];
        if (layer.pageApplyMode === 'current') {
          targetIndices = [Math.max(0, Math.min(origTotalPages - 1, layer.targetPage - 1))];
        } else if (layer.pageApplyMode === 'first') {
          targetIndices = [0];
        } else if (layer.pageApplyMode === 'last') {
          targetIndices = [origTotalPages - 1];
        } else if (layer.pageApplyMode === 'all') {
          targetIndices = Array.from({ length: origTotalPages }, (_, i) => i);
        } else {
          targetIndices = parseCustomPages(layer.customPages, origTotalPages).map((p) => p - 1);
          if (targetIndices.length === 0) {
            throw new Error(`Invalid custom page numbers for "${layer.name}" (e.g. 1, 2-4).`);
          }
        }

        for (const pIdx of targetIndices) {
          const page = origPages[pIdx];
          if (!page) continue;
          const cropBox = page.getCropBox();
          const rotationDeg = page.getRotation().angle;
          const draw = computePdfDrawParams(layer.box, cropBox, rotationDeg);

          page.drawImage(embeddedImage, {
            x: draw.x,
            y: draw.y,
            width: draw.width,
            height: draw.height,
            rotate: degrees(draw.rotateDeg),
            opacity: normalizedOpacity,
          });
        }
      }

      // Pass 2: Insert dedicated new-page layers while tracking shifted page indices
      const indexMap = Array.from({ length: origTotalPages }, (_, i) => i);
      let firstInsertedOutputPage: number | null = null;
      for (const layer of layers) {
        if (layer.insertMode === 'overlay') continue;
        const embeddedImage = await getEmbedded(layer);
        const normalizedOpacity = Math.max(0.05, Math.min(1, layer.opacity / 100));

        const origIdx = Math.max(0, Math.min(origTotalPages - 1, layer.targetPage - 1));
        const liveRefIdx = indexMap[origIdx];
        const refPage = pdfDoc.getPage(liveRefIdx);
        const refCrop = refPage.getCropBox();
        const refRot = ((refPage.getRotation().angle % 360) + 360) % 360;
        const pageW = refRot === 90 || refRot === 270 ? refCrop.height : refCrop.width;
        const pageH = refRot === 90 || refRot === 270 ? refCrop.width : refCrop.height;

        const margin = 36;
        const availW = Math.max(60, pageW - margin * 2);
        const availH = Math.max(60, pageH - margin * 2);
        const fit = Math.min(availW / layer.imageInfo.naturalWidth, availH / layer.imageInfo.naturalHeight);
        const drawW = layer.imageInfo.naturalWidth * fit;
        const drawH = layer.imageInfo.naturalHeight * fit;

        const insertIdx = layer.insertMode === 'new-page-before' ? liveRefIdx : liveRefIdx + 1;
        const newPage = pdfDoc.insertPage(insertIdx, [pageW, pageH]);
        newPage.drawImage(embeddedImage, {
          x: (pageW - drawW) / 2,
          y: (pageH - drawH) / 2,
          width: drawW,
          height: drawH,
          opacity: normalizedOpacity,
        });

        for (let k = 0; k < indexMap.length; k++) {
          if (indexMap[k] >= insertIdx) indexMap[k] += 1;
        }
        if (firstInsertedOutputPage === null) {
          firstInsertedOutputPage = insertIdx + 1;
        }
      }

      const finalBytes = await pdfDoc.save({ useObjectStreams: true });
      const blob = new Blob([finalBytes as BlobPart], { type: 'application/pdf' });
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
      const defaultOutPage = firstInsertedOutputPage ?? Math.min(outProxy.numPages, currentPage);
      setOutputPage(Math.max(1, Math.min(outProxy.numPages, defaultOutPage)));
      setViewingOutput(true);
    } catch (err: any) {
      setError(err?.message || 'Failed to add images to PDF.');
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = () => {
    if (!outputUrl) return;
    const baseName = pdfFile?.name ? pdfFile.name.replace(/\.pdf$/i, '') : 'document';
    const a = document.createElement('a');
    a.href = outputUrl;
    a.download = `${baseName}_with_images.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const resetAll = () => {
    if (outputUrl) URL.revokeObjectURL(outputUrl);
    revokeUnusedAssets(
      layers.map((l) => l.imageInfo),
      []
    );
    setPdfFile(null);
    setPdfBytes(null);
    setPdfDocProxy(null);
    setNumPages(0);
    setCurrentPage(1);
    setIsEncrypted(false);
    setDocumentPassword('');
    setPasswordPrompt(null);
    setModalPassword('');
    setModalError(null);
    setShowModalPassword(false);
    setLayers([]);
    setSelectedLayerId(null);
    setShowSignPad(false);
    setOutputPdfBytes(null);
    setOutputUrl(null);
    setOutputProxy(null);
    setViewingOutput(false);
    setZoom(1);
    setError(null);
    setWarning(null);
  };

  const visibleOverlayLayers = layers.filter((l) => doesLayerApplyToPage(l, currentPage, numPages));
  const currentNewPageLayers = layers.filter((l) => l.insertMode !== 'overlay' && l.targetPage === currentPage);

  const passwordModal = passwordPrompt ? (
    <div
      className="fixed inset-0 z-[120] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-img-pdf-password-modal-title"
      onClick={handlePasswordModalCancel}
    >
      <div
        className="bg-surface border border-border rounded-2xl shadow-2xl w-full max-w-md p-5 sm:p-6 space-y-4 text-left"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 id="add-img-pdf-password-modal-title" className="text-base sm:text-lg font-bold text-text-primary leading-tight">
                Password Required
              </h3>
              <p className="text-xs text-text-muted mt-0.5">
                This PDF is password protected. Enter its password to unlock it.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handlePasswordModalCancel}
            disabled={modalChecking}
            aria-label="Close password popup"
            className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-secondary transition-colors shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-bg-secondary border border-border text-xs text-text-secondary min-w-0">
          <FileText className="w-4 h-4 text-accent shrink-0" />
          <span className="font-medium truncate">{passwordPrompt.file.name}</span>
        </div>

        <form onSubmit={handlePasswordModalSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="add-img-pdf-password-input" className="fl block mb-1.5">
              PDF Password
            </label>
            <div className="relative">
              <input
                id="add-img-pdf-password-input"
                ref={modalPasswordInputRef}
                type={showModalPassword ? 'text' : 'password'}
                value={modalPassword}
                onChange={(e) => {
                  setModalPassword(e.target.value);
                  if (modalError) setModalError(null);
                }}
                placeholder="Enter document password"
                autoComplete="off"
                className={`fi w-full pr-10 ${modalError ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20' : ''}`}
                disabled={modalChecking}
              />
              <button
                type="button"
                onClick={() => setShowModalPassword((prev) => !prev)}
                aria-label={showModalPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-text-muted hover:text-text-primary transition-colors"
              >
                {showModalPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {modalError && (
            <div className="flex items-start gap-2 p-2.5 rounded-xl bg-red-500/10 border border-red-500/25 text-red-600 dark:text-red-400 text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{modalError}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={handlePasswordModalCancel}
              disabled={modalChecking}
              className="btn bs px-4 py-2 text-xs sm:text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={modalChecking}
              className="btn bp px-5 py-2 text-xs sm:text-sm gap-1.5"
            >
              {modalChecking ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Unlock className="w-3.5 h-3.5" />}
              {modalChecking ? 'Unlocking...' : 'Unlock PDF'}
            </button>
          </div>
        </form>
      </div>
    </div>
  ) : null;

  if (!pdfFile) {
    return (
      <>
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
        {passwordModal}
      </>
    );
  }

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-5">
      {/* Left Settings & Multi-Image Manager Panel */}
      <div className="bg-surface border border-border rounded-2xl p-3 sm:p-5 flex flex-col gap-3.5 sm:gap-4 order-2 lg:order-1 shadow-sm">
        <div className="flex items-center justify-between bg-bg-secondary rounded-xl px-3 py-2 sm:px-3.5 sm:py-2.5 border border-border">
          <div className="flex items-center gap-2 overflow-hidden min-w-0">
            <FileText className="w-4 h-4 text-accent shrink-0" />
            <span className="text-xs sm:text-sm font-semibold truncate">{pdfFile.name}</span>
          </div>
          <button
            type="button"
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

        {/* Step 1: Add Multiple Photos / Signatures / Stamps */}
        <div className="fg">
          <label className="fl flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <ImageIcon className="w-4 h-4 text-accent" /> Add Photos, Logos & Signatures
            </span>
            {layers.length > 0 && (
              <span className="text-[11px] font-bold text-accent">
                {layers.length} {layers.length === 1 ? 'item' : 'items'} added
              </span>
            )}
          </label>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleImageUpload}
          />
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              className="btn bp text-xs py-2.5 gap-1.5 justify-center"
            >
              <Plus className="w-4 h-4 shrink-0" />
              {layers.length === 0 ? 'Add Image(s)' : 'Add Another Image'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowSignPad((v) => !v);
                setSignHasInk(false);
              }}
              className={`btn bs text-xs py-2.5 gap-1.5 justify-center ${showSignPad ? 'border-accent text-accent bg-accent/5' : ''}`}
            >
              <PenTool className="w-3.5 h-3.5 shrink-0" />
              Draw Signature
            </button>
          </div>
          <p className="text-[11px] text-text-muted mt-1.5">
            Upload one or multiple photos, stamps, or signs. Click the empty PDF area to set an item, then add more!
          </p>
        </div>

        {/* Inline Signature Drawing Pad */}
        {showSignPad && (
          <div className="rounded-xl border border-accent/40 bg-bg-secondary/60 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-text-primary flex items-center gap-1.5">
                <PenTool className="w-3.5 h-3.5 text-accent" /> Draw Your Signature
              </span>
              <button
                type="button"
                onClick={() => setShowSignPad(false)}
                className="p-1 rounded-md hover:bg-surface text-text-muted"
                aria-label="Close signature pad"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5">
                <span className="text-text-muted font-medium">Ink:</span>
                {[
                  { label: 'Black', hex: '#0f172a' },
                  { label: 'Blue', hex: '#1d4ed8' },
                  { label: 'Red', hex: '#dc2626' },
                ].map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => setSignColor(c.hex)}
                    className={`w-5 h-5 rounded-full border-2 transition-transform ${
                      signColor === c.hex ? 'border-accent scale-110' : 'border-white shadow-sm'
                    }`}
                    style={{ backgroundColor: c.hex }}
                    title={c.label}
                    aria-label={`${c.label} ink`}
                  />
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-text-muted font-medium">Width:</span>
                <input
                  type="range"
                  min={1.5}
                  max={7}
                  step={0.5}
                  value={signStrokeWidth}
                  onChange={(e) => setSignStrokeWidth(Number(e.target.value))}
                  className="w-20 accent-accent cursor-pointer"
                />
              </div>
            </div>
            <canvas
              ref={signCanvasRef}
              width={640}
              height={220}
              onPointerDown={handleSignPointerDown}
              onPointerMove={handleSignPointerMove}
              onPointerUp={handleSignPointerUp}
              onPointerCancel={handleSignPointerUp}
              style={{ touchAction: 'none' }}
              className="w-full h-32 bg-white border border-border rounded-lg cursor-crosshair"
            />
            <div className="flex items-center justify-between gap-2">
              <button type="button" onClick={clearSignPad} className="btn bs text-xs py-1.5 px-3">
                Clear
              </button>
              <button
                type="button"
                onClick={commitDrawnSignature}
                disabled={!signHasInk}
                className="btn bp text-xs py-1.5 px-4 gap-1"
              >
                <Check className="w-3.5 h-3.5" /> Add Signature to PDF
              </button>
            </div>
          </div>
        )}

        {/* Added Images & Signatures Queue / Layer Manager */}
        {layers.length > 0 && (
          <div className="space-y-2 border-t border-border pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-text-primary flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-accent" /> Added Images ({layers.length})
              </span>
              {selectedLayer && (
                <button
                  type="button"
                  onClick={() => setSelectedLayerId(null)}
                  className="text-[11px] font-semibold text-emerald-600 hover:bg-emerald-500/10 px-2 py-1 rounded-md flex items-center gap-1 transition-colors"
                >
                  <Check className="w-3 h-3" /> Set Active
                </button>
              )}
            </div>

            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
              {layers.map((layer, idx) => {
                const isSelected = layer.id === selectedLayerId;
                const thumbUrl = layer.removeWhiteBg
                  ? layer.imageInfo.transparentPreviewUrl
                  : layer.imageInfo.previewUrl;
                const pageBadge =
                  layer.insertMode === 'new-page-before'
                    ? `New page before p.${layer.targetPage}`
                    : layer.insertMode === 'new-page-after'
                    ? `New page after p.${layer.targetPage}`
                    : layer.pageApplyMode === 'all'
                    ? 'All pages'
                    : layer.pageApplyMode === 'first'
                    ? 'Page 1'
                    : layer.pageApplyMode === 'last'
                    ? `Page ${numPages || 1}`
                    : layer.pageApplyMode === 'custom'
                    ? `Pages ${layer.customPages || '?'}`
                    : `Page ${layer.targetPage}`;

                return (
                  <div
                    key={layer.id}
                    onClick={() => selectLayerAndJumpToPage(layer)}
                    className={`flex items-center gap-2.5 p-2 rounded-xl border cursor-pointer transition-all ${
                      isSelected
                        ? 'border-accent bg-accent/5 ring-1 ring-accent/30'
                        : 'border-border bg-bg-secondary/50 hover:bg-bg-secondary'
                    }`}
                  >
                    <img
                      src={thumbUrl}
                      alt={layer.name}
                      className="w-10 h-10 rounded-lg object-contain bg-white border border-border shrink-0 p-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-text-primary truncate">{layer.name}</span>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                            isSelected ? 'bg-accent text-white' : 'bg-emerald-500/15 text-emerald-700'
                          }`}
                        >
                          {isSelected ? 'Editing' : 'Set'}
                        </span>
                      </div>
                      <p className="text-[11px] text-text-muted truncate">{pageBadge}</p>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => moveLayerOrder(idx, -1)}
                        disabled={idx === 0}
                        className="p-1 rounded hover:bg-surface disabled:opacity-30 text-text-secondary"
                        title="Move backward"
                        aria-label="Move layer backward"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveLayerOrder(idx, 1)}
                        disabled={idx === layers.length - 1}
                        className="p-1 rounded hover:bg-surface disabled:opacity-30 text-text-secondary"
                        title="Move forward"
                        aria-label="Move layer forward"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => duplicateLayer(layer)}
                        className="p-1 rounded hover:bg-surface text-text-secondary"
                        title="Duplicate image"
                        aria-label="Duplicate image"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeLayer(layer.id)}
                        className="p-1 rounded hover:bg-red-500/10 text-red-500"
                        title="Remove image"
                        aria-label="Remove image"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Selected Layer Inspector */}
        {selectedLayer ? (
          <div className="space-y-3.5 border border-accent/25 bg-bg-secondary/35 rounded-xl p-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-border">
              <div className="min-w-0">
                <p className="text-xs font-bold text-text-primary truncate">Editing: {selectedLayer.name}</p>
                <p className="text-[11px] text-text-muted">
                  {selectedLayer.imageInfo.naturalWidth} × {selectedLayer.imageInfo.naturalHeight}px
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLayerId(null)}
                className="btn bs text-xs py-1 px-2.5 gap-1 border-emerald-500/40 text-emerald-700 shrink-0"
              >
                <Check className="w-3.5 h-3.5" /> Set & Done
              </button>
            </div>

            {/* Placement Mode */}
            <div className="fg">
              <label className="fl flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-accent" /> How to Add This Item
              </label>
              <select
                className="fi font-medium"
                value={selectedLayer.insertMode}
                onChange={(e) => {
                  const val = e.target.value as InsertMode;
                  updateLayer(selectedLayer.id, (l) => ({ ...l, insertMode: val }));
                  setViewingOutput(false);
                }}
              >
                <option value="overlay">Place on Existing PDF Page (Move & Resize on Preview)</option>
                <option value="new-page-after">Insert as a New Page (After Page {selectedLayer.targetPage})</option>
                <option value="new-page-before">Insert as a New Page (Before Page {selectedLayer.targetPage})</option>
              </select>
            </div>

            {selectedLayer.insertMode === 'overlay' && (
              <>
                {/* Quick Position Presets */}
                <div className="fg">
                  <label className="fl flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Move className="w-4 h-4 text-accent" /> Position on Page
                    </span>
                    <span className="text-[11px] text-text-muted">Or drag on preview</span>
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
                    <span className="text-xs font-bold text-accent">{Math.round(selectedLayer.box.wPct * 100)}% of page</span>
                  </label>
                  <input
                    type="range"
                    min={5}
                    max={95}
                    value={Math.round(selectedLayer.box.wPct * 100)}
                    onChange={(e) => handleWidthSliderChange(Number(e.target.value))}
                    className="w-full accent-accent cursor-pointer"
                  />
                </div>

                {/* Which Pages */}
                <div className="fg">
                  <label className="fl flex items-center justify-between">
                    <span>Apply to Pages</span>
                    {selectedLayer.pageApplyMode === 'current' && selectedLayer.targetPage !== currentPage && (
                      <button
                        type="button"
                        onClick={() => updateLayer(selectedLayer.id, (l) => ({ ...l, targetPage: currentPage }))}
                        className="text-[11px] text-accent font-semibold hover:underline"
                      >
                        Move to Page {currentPage}
                      </button>
                    )}
                  </label>
                  <select
                    className="fi font-medium"
                    value={selectedLayer.pageApplyMode}
                    onChange={(e) => {
                      const mode = e.target.value as PageApplyMode;
                      updateLayer(selectedLayer.id, (l) => ({
                        ...l,
                        pageApplyMode: mode,
                        targetPage: mode === 'current' ? currentPage : l.targetPage,
                      }));
                    }}
                  >
                    <option value="current">Selected Page Only (Page {selectedLayer.targetPage})</option>
                    <option value="first">First Page Only (Page 1)</option>
                    <option value="last">Last Page Only (Page {numPages || 1})</option>
                    <option value="all">All Pages ({numPages || 1} pages)</option>
                    <option value="custom">Custom Page Numbers (e.g. 1, 3-5)</option>
                  </select>
                  {selectedLayer.pageApplyMode === 'custom' && (
                    <input
                      type="text"
                      className="fi mt-2"
                      value={selectedLayer.customPages}
                      onChange={(e) => updateLayer(selectedLayer.id, (l) => ({ ...l, customPages: e.target.value }))}
                      placeholder="e.g., 1, 3-5"
                    />
                  )}
                </div>
              </>
            )}

            {/* Opacity & Transparent White Background */}
            <div className="space-y-3 border-t border-border pt-3">
              <div className="fg">
                <label className="fl flex items-center justify-between">
                  <span>Opacity</span>
                  <span className="text-xs font-bold text-accent">{selectedLayer.opacity}%</span>
                </label>
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={selectedLayer.opacity}
                  onChange={(e) => updateLayer(selectedLayer.id, (l) => ({ ...l, opacity: Number(e.target.value) }))}
                  className="w-full accent-accent cursor-pointer"
                />
              </div>

              {selectedLayer.kind !== 'signature' && (
                <label className="flex items-center gap-2.5 cursor-pointer text-xs font-medium text-text-primary select-none">
                  <input
                    type="checkbox"
                    checked={selectedLayer.removeWhiteBg}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, (l) => ({ ...l, removeWhiteBg: e.target.checked }))
                    }
                    className="w-4 h-4 rounded accent-accent"
                  />
                  <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>Make white background transparent (ideal for signatures & stamps)</span>
                </label>
              )}
            </div>
          </div>
        ) : layers.length > 0 ? (
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3 py-2.5 text-xs text-emerald-800 flex items-center justify-between gap-2">
            <span>All items are set! Click any item above or on the PDF page to adjust, or add another image.</span>
          </div>
        ) : null}

        <div className="flex flex-col sm:flex-row gap-3 mt-auto pt-2">
          <button
            type="button"
            onClick={handleGeneratePdf}
            disabled={loading || !pdfDocProxy || layers.length === 0}
            className="btn bp flex-1 gap-2"
          >
            {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
            {loading
              ? 'Applying to PDF...'
              : layers.length > 1
              ? `Apply ${layers.length} Items to PDF`
              : 'Add Image to PDF'}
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

        {/* Preview Zoom Bar */}
        {pdfDocProxy && (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-bg-secondary/70 border border-border rounded-xl px-2.5 py-1.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setZoom((z) => clampZoom(z - 0.25))}
                disabled={zoom <= 0.25}
                className="p-1.5 rounded-lg border border-border bg-surface hover:bg-bg-secondary disabled:opacity-40 transition-colors"
                title="Zoom out"
                aria-label="Zoom out preview"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>

              <select
                aria-label="Preview zoom level"
                value={String(Math.round(zoom * 100))}
                onChange={(e) => setZoom(clampZoom(Number(e.target.value) / 100))}
                className="bg-surface border border-border rounded-lg px-2 py-1 text-xs font-bold text-text-primary cursor-pointer"
              >
                {![25, 50, 75, 100, 125, 150, 200, 250, 300].includes(Math.round(zoom * 100)) && (
                  <option value={String(Math.round(zoom * 100))}>{Math.round(zoom * 100)}%</option>
                )}
                {[25, 50, 75, 100, 125, 150, 200, 250, 300].map((pct) => (
                  <option key={pct} value={String(pct)}>
                    {pct}%
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setZoom((z) => clampZoom(z + 0.25))}
                disabled={zoom >= 3.0}
                className="p-1.5 rounded-lg border border-border bg-surface hover:bg-bg-secondary disabled:opacity-40 transition-colors"
                title="Zoom in"
                aria-label="Zoom in preview"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="hidden sm:flex items-center gap-2 flex-1 max-w-[160px] mx-1">
              <input
                type="range"
                aria-label="Preview zoom slider"
                min={25}
                max={300}
                step={5}
                value={Math.round(zoom * 100)}
                onChange={(e) => setZoom(clampZoom(Number(e.target.value) / 100))}
                className="w-full accent-accent cursor-pointer"
              />
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleFitWidth}
                className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                  Math.abs(zoom - 1) < 0.01
                    ? 'bg-accent/10 border-accent/40 text-accent'
                    : 'bg-surface border-border text-text-secondary hover:bg-bg-secondary'
                }`}
                title="Fit page width (100%)"
              >
                <Maximize2 className="w-3 h-3" />
                Fit Width
              </button>
              <button
                type="button"
                onClick={handleFitPage}
                className="px-2 py-1 rounded-lg border border-border bg-surface hover:bg-bg-secondary text-[11px] font-semibold text-text-secondary flex items-center gap-1 transition-colors"
                title="Fit entire page in view"
              >
                <Minimize2 className="w-3 h-3" />
                Fit Page
              </button>
              {Math.abs(zoom - 1) >= 0.01 && (
                <button
                  type="button"
                  onClick={handleFitWidth}
                  className="p-1.5 rounded-lg border border-border bg-surface hover:bg-bg-secondary text-text-secondary transition-colors"
                  title="Reset zoom to 100%"
                  aria-label="Reset zoom"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Canvas Stage */}
        <div
          ref={previewContainerRef}
          onClick={(e) => {
            if (suppressNextStageClickRef.current) return;
            if (!viewingOutput && e.target === previewContainerRef.current) {
              setSelectedLayerId(null);
            }
          }}
          className="flex-1 bg-bg-secondary rounded-xl p-2 sm:p-3 flex overflow-auto min-h-[260px] sm:min-h-[420px] max-h-[65vh] border border-border/60"
        >
          {!pdfDocProxy ? (
            <div className="m-auto text-center text-text-muted text-sm py-12">
              {isEncrypted
                ? 'Enter the PDF password on the left to unlock and preview pages.'
                : 'Loading PDF preview...'}
            </div>
          ) : viewingOutput ? (
            <div
              className="relative m-auto shrink-0 shadow-lg border border-border bg-white"
              style={{ width: `${displayWidth}px`, height: `${displayHeight}px` }}
            >
              <canvas ref={outputCanvasRef} className="block w-full h-full pointer-events-none" />
            </div>
          ) : (
            <div
              ref={stageRef}
              onClick={(e) => {
                if (suppressNextStageClickRef.current) return;
                if (e.target === stageRef.current) {
                  setSelectedLayerId(null);
                }
              }}
              className="relative m-auto shrink-0 shadow-lg border border-border bg-white select-none"
              style={{ width: `${displayWidth}px`, height: `${displayHeight}px` }}
            >
              <canvas ref={previewCanvasRef} className="block w-full h-full pointer-events-none" />

              {/* Multiple Interactive Draggable/Resizable Image & Signature Overlays */}
              {visibleOverlayLayers.map((layer) => {
                const isSelected = layer.id === selectedLayerId;
                const previewSrc = layer.removeWhiteBg
                  ? layer.imageInfo.transparentPreviewUrl
                  : layer.imageInfo.previewUrl;

                return (
                  <div
                    key={layer.id}
                    onPointerDown={(e) => startPointerDrag(e, layer, 'move')}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!suppressNextStageClickRef.current) {
                        setSelectedLayerId(layer.id);
                      }
                    }}
                    style={{
                      left: `${layer.box.xPct * 100}%`,
                      top: `${layer.box.yPct * 100}%`,
                      width: `${layer.box.wPct * 100}%`,
                      height: `${layer.box.hPct * 100}%`,
                      opacity: layer.opacity / 100,
                      touchAction: 'none',
                    }}
                    className={`absolute cursor-move group transition-shadow ${
                      isSelected
                        ? 'border-2 border-accent bg-accent/5 z-20 shadow-sm'
                        : 'border border-dashed border-transparent hover:border-accent/60 z-10'
                    }`}
                    title={isSelected ? 'Drag to move, or click outside on PDF to set' : `Click to edit ${layer.name}`}
                  >
                    <img
                      src={previewSrc}
                      alt={layer.name}
                      draggable={false}
                      className="w-full h-full object-fill pointer-events-none block"
                    />
                    {isSelected && (
                      <div
                        onPointerDown={(e) => startPointerDrag(e, layer, 'resize')}
                        style={{ touchAction: 'none' }}
                        title="Drag corner to resize"
                        className="absolute -bottom-2.5 -right-2.5 w-5 h-5 rounded-full bg-accent border-2 border-white shadow cursor-nwse-resize"
                      />
                    )}
                  </div>
                );
              })}

              {currentNewPageLayers.length > 0 && (
                <div className="absolute inset-x-3 bottom-3 bg-slate-900/85 text-white text-xs px-3 py-2 rounded-lg text-center pointer-events-none z-30">
                  {currentNewPageLayers.length} {currentNewPageLayers.length === 1 ? 'image' : 'images'} will be
                  inserted on {currentNewPageLayers.length === 1 ? 'a dedicated page' : 'dedicated pages'} around page{' '}
                  {currentPage}.
                </div>
              )}
            </div>
          )}
        </div>

        {!viewingOutput && pdfDocProxy && layers.length > 0 && (
          <div className="flex items-center justify-between gap-2 text-[11px] text-text-muted px-1">
            <span>
              {selectedLayer
                ? `Editing "${selectedLayer.name}" — drag to move, corner to resize, or click outside on page to set.`
                : 'Click any image on the page to move/resize it, or add more photos & signatures.'}
            </span>
            {selectedLayer && (
              <button
                type="button"
                onClick={() => setSelectedLayerId(null)}
                className="text-emerald-600 font-semibold hover:underline shrink-0"
              >
                Set Image
              </button>
            )}
          </div>
        )}

        {outputUrl && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-3.5">
            <span className="text-xs font-semibold text-emerald-700">
              PDF updated cleanly — all {layers.length} {layers.length === 1 ? 'item' : 'items'} and original PDF pages are preserved.
            </span>
            <button type="button" onClick={handleDownload} className="btn bp text-xs py-2 px-4 gap-1.5 shrink-0">
              <Download className="w-3.5 h-3.5" /> Download PDF
            </button>
          </div>
        )}
      </div>
      </div>
      {passwordModal}
    </>
  );
}
