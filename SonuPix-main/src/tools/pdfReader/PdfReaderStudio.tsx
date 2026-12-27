import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlignLeft,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Info,
  Maximize2,
  Minimize2,
  Moon,
  PanelLeft,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ScrollText,
  Search,
  Sun,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  PdfDropZone,
  PdfUnlockModal,
  downloadBytesAsFile,
  openPdfProxy,
  preparePdfBufferWithPrompt,
  renderProxyPageToCanvas,
  type pdfjsLib,
} from '../pdfShared';
import { getDecryptedPdfBytes } from '../../utils/pdfDecryption';

type ViewMode = 'single' | 'continuous';
type ReadingTheme = 'light' | 'sepia' | 'night';

interface DocInfo {
  title?: string;
  author?: string;
  subject?: string;
  creator?: string;
  producer?: string;
  pages: number;
  fileSizeBytes: number;
  widthPt: number;
  heightPt: number;
  wasEncrypted: boolean;
}

interface SearchHit {
  pageNum: number;
  snippet: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Lazy canvas renderer for a single page inside Continuous Scroll mode */
function ContinuousPdfPage({
  proxy,
  pageNum,
  widthPx,
  rotation,
  themeFilter,
  isHighlighted,
  onVisible,
}: {
  proxy: pdfjsLib.PDFDocumentProxy;
  pageNum: number;
  widthPx: number;
  rotation: number;
  themeFilter: string;
  isHighlighted: boolean;
  onVisible: (pageNum: number) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [inView, setInView] = useState(pageNum <= 2);
  const [aspect, setAspect] = useState(1.414);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setInView(true);
            if (entry.intersectionRatio >= 0.35) {
              onVisible(pageNum);
            }
          }
        }
      },
      { rootMargin: '240px 0px', threshold: [0.01, 0.35] }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [pageNum, onVisible]);

  useEffect(() => {
    if (!inView) return;
    let cancelled = false;
    const render = async () => {
      try {
        const page = await proxy.getPage(pageNum);
        const totalRot = ((page.rotate || 0) + rotation) % 360;
        const baseVp = page.getViewport({ scale: 1, rotation: totalRot });
        const pageAspect = baseVp.height / Math.max(1, baseVp.width);
        if (!cancelled) setAspect(pageAspect);

        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const targetScale = clamp((widthPx / Math.max(1, baseVp.width)) * dpr, 0.8, 3.2);
        const vp = page.getViewport({ scale: targetScale, rotation: totalRot });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        canvas.width = Math.max(1, Math.round(vp.width));
        canvas.height = Math.max(1, Math.round(vp.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
      } catch {
        // Ignore transient render cancellations
      }
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [proxy, pageNum, widthPx, rotation, inView]);

  return (
    <div
      ref={wrapRef}
      data-pdf-page={pageNum}
      style={{
        width: `${widthPx}px`,
        minHeight: `${Math.round(widthPx * aspect)}px`,
      }}
      className={`relative mx-auto shrink-0 bg-white shadow-md rounded-xs overflow-hidden ${
        isHighlighted ? 'ring-2 ring-accent' : ''
      }`}
    >
      <canvas
        ref={canvasRef}
        style={{ filter: themeFilter }}
        className="w-full h-auto block"
      />
      <span className="absolute bottom-1.5 right-2 px-1.5 py-0.5 rounded bg-black/55 text-white text-[10px] font-bold pointer-events-none">
        {pageNum}
      </span>
    </div>
  );
}

export default function PdfReaderStudio() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [proxyVersion, setProxyVersion] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [basePageSize, setBasePageSize] = useState<{ w: number; h: number }>({ w: 595, h: 842 });
  const [docInfo, setDocInfo] = useState<DocInfo | null>(null);

  // Reader settings
  const [viewMode, setViewMode] = useState<ViewMode>('continuous');
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0); // extra CW rotation 0/90/180/270
  const [theme, setTheme] = useState<ReadingTheme>('light');
  const [showThumbs, setShowThumbs] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [showTextPanel, setShowTextPanel] = useState(false);
  const [pageText, setPageText] = useState('');
  const [copiedText, setCopiedText] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Search state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [activeHitIdx, setActiveHitIdx] = useState(0);

  // Thumbnails cache
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});

  // Status / errors
  const [stageBox, setStageBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Password modal
  const [pendingEnc, setPendingEnc] = useState<{ file: File; buf: ArrayBuffer } | null>(null);
  const [unlockErr, setUnlockErr] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const proxyRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const singleCanvasRef = useRef<HTMLCanvasElement>(null);
  const stageViewportRef = useRef<HTMLDivElement>(null);
  const pushedHistoryRef = useRef(false);
  const builtThumbsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    return () => {
      void proxyRef.current?.destroy();
    };
  }, []);

  // History-aware fullscreen so mobile/browser Back exits fullscreen instead of closing the tool
  const openFullscreen = () => {
    setIsFullscreen(true);
    try {
      if (!pushedHistoryRef.current) {
        const nextState = {
          ...(window.history.state && typeof window.history.state === 'object'
            ? window.history.state
            : {}),
          pdfReaderFullscreen: true,
        };
        window.history.pushState(nextState, '');
        pushedHistoryRef.current = true;
      }
    } catch {
      // Ignore restricted history
    }
  };

  const closeFullscreen = useCallback(() => {
    if (pushedHistoryRef.current) {
      pushedHistoryRef.current = false;
      try {
        window.history.back();
      } catch {
        // Ignore
      }
    }
    setIsFullscreen(false);
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    const onPop = () => {
      pushedHistoryRef.current = false;
      setIsFullscreen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeFullscreen();
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
    };
  }, [isFullscreen, closeFullscreen]);

  // Measure reader stage
  useEffect(() => {
    if (!file) return;
    const el = stageViewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(0, Math.floor(rect.width - 24));
      const h = Math.max(0, Math.floor(rect.height - 24));
      setStageBox((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [file, isFullscreen, showThumbs, showTextPanel]);

  const openReadyPdf = async (f: File, bytes: Uint8Array, wasEncrypted = false, password?: string) => {
    setError(null);
    setRendering(true);
    try {
      // Pass password to pdfjs as well in case bytes remain encrypted
      const loadingTask = openPdfProxy(bytes);
      let proxy: pdfjsLib.PDFDocumentProxy;
      try {
        proxy = await loadingTask;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/password/i.test(msg)) {
          const buf = await f.arrayBuffer();
          setPendingEnc({ file: f, buf });
          setUnlockErr(password ? 'Incorrect password. Please try again.' : null);
          setRendering(false);
          return;
        }
        throw err;
      }

      await proxyRef.current?.destroy();
      proxyRef.current = proxy;
      setFile(f);
      setPdfBytes(bytes);
      setProxyVersion((v) => v + 1);
      setTotalPages(proxy.numPages);
      setCurrentPage(1);
      setPageInput('1');
      setZoom(1);
      setRotation(0);
      builtThumbsRef.current.clear();
      setThumbnails({});
      setSearchHits([]);
      setSearchQuery('');
      setPageText('');
      setShowThumbs(proxy.numPages > 1 && window.innerWidth >= 1024);

      const firstPage = await proxy.getPage(1);
      const vp = firstPage.getViewport({ scale: 1 });
      setBasePageSize({ w: vp.width, h: vp.height });

      const meta = await proxy.getMetadata().catch(() => null);
      const info = (meta?.info || {}) as Record<string, unknown>;
      setDocInfo({
        title: typeof info.Title === 'string' && info.Title.trim() ? info.Title : undefined,
        author: typeof info.Author === 'string' && info.Author.trim() ? info.Author : undefined,
        subject: typeof info.Subject === 'string' && info.Subject.trim() ? info.Subject : undefined,
        creator: typeof info.Creator === 'string' && info.Creator.trim() ? info.Creator : undefined,
        producer: typeof info.Producer === 'string' && info.Producer.trim() ? info.Producer : undefined,
        pages: proxy.numPages,
        fileSizeBytes: f.size,
        widthPt: Math.round(vp.width),
        heightPt: Math.round(vp.height),
        wasEncrypted,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open PDF document.');
    } finally {
      setRendering(false);
    }
  };

  // Single-page mode rendering
  useEffect(() => {
    if (viewMode !== 'single') return;
    let cancelled = false;
    const render = async () => {
      const proxy = proxyRef.current;
      if (!proxy || currentPage < 1 || currentPage > totalPages) return;
      setRendering(true);
      try {
        const page = await proxy.getPage(currentPage);
        const totalRot = ((page.rotate || 0) + rotation) % 360;
        const baseVp = page.getViewport({ scale: 1, rotation: totalRot });
        if (!cancelled) setBasePageSize({ w: baseVp.width, h: baseVp.height });

        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const fitScale =
          stageBox.w > 0 && stageBox.h > 0
            ? Math.min(stageBox.w / baseVp.width, stageBox.h / baseVp.height)
            : 1;
        const targetScale = clamp(fitScale * zoom * dpr, 0.75, 3.2);
        const vp = page.getViewport({ scale: targetScale, rotation: totalRot });

        const out = singleCanvasRef.current;
        if (!out || cancelled) return;
        out.width = Math.max(1, Math.round(vp.width));
        out.height = Math.max(1, Math.round(vp.height));
        const ctx = out.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, out.width, out.height);
        await page.render({ canvas: out, canvasContext: ctx, viewport: vp }).promise;
      } catch {
        // Ignore transient cancellation
      } finally {
        if (!cancelled) setRendering(false);
      }
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [viewMode, proxyVersion, currentPage, totalPages, rotation, zoom, stageBox.w, stageBox.h]);

  // Lazy thumbnails when sidebar open
  useEffect(() => {
    if (!showThumbs) return;
    let cancelled = false;
    const buildThumbs = async () => {
      const proxy = proxyRef.current;
      if (!proxy) return;
      const limit = Math.min(totalPages, 40);
      for (let p = 1; p <= limit; p++) {
        if (cancelled) return;
        if (builtThumbsRef.current.has(p)) continue;
        try {
          const { canvas } = await renderProxyPageToCanvas(proxy, p, 0.22);
          if (cancelled) return;
          builtThumbsRef.current.add(p);
          setThumbnails((prev) => (prev[p] ? prev : { ...prev, [p]: canvas.toDataURL('image/jpeg', 0.65) }));
        } catch {
          // Skip individual thumb error
        }
      }
    };
    void buildThumbs();
    return () => {
      cancelled = true;
    };
  }, [showThumbs, proxyVersion, totalPages]);

  // Extract current page text when text panel is open
  useEffect(() => {
    if (!showTextPanel) return;
    let cancelled = false;
    const extract = async () => {
      const proxy = proxyRef.current;
      if (!proxy) return;
      try {
        const page = await proxy.getPage(currentPage);
        const tc = await page.getTextContent();
        const text = tc.items
          .map((it) => ('str' in it ? it.str + (it.hasEOL ? '\n' : ' ') : ''))
          .join('')
          .replace(/[ \t]+\n/g, '\n')
          .trim();
        if (!cancelled) setPageText(text || 'No selectable text on this page (it may be a scanned image).');
      } catch {
        if (!cancelled) setPageText('Unable to extract text from this page.');
      }
    };
    void extract();
    return () => {
      cancelled = true;
    };
  }, [showTextPanel, proxyVersion, currentPage]);

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  // Ctrl+Wheel zoom
  useEffect(() => {
    const vp = stageViewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setZoom((z) => clamp(Number((z + (e.deltaY < 0 ? (z < 0.5 ? 0.1 : 0.15) : -(z <= 0.5 ? 0.1 : 0.15))).toFixed(2)), 0.1, 5));
      }
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, [file, isFullscreen]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!file) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        if (viewMode === 'single') {
          e.preventDefault();
          setCurrentPage((p) => Math.min(totalPages, p + 1));
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        if (viewMode === 'single') {
          e.preventDefault();
          setCurrentPage((p) => Math.max(1, p - 1));
        }
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoom((z) => clamp(Number((z + (z < 0.5 ? 0.1 : 0.2)).toFixed(2)), 0.1, 5));
      } else if (e.key === '-') {
        e.preventDefault();
        setZoom((z) => clamp(Number((z - (z <= 0.5 ? 0.1 : 0.2)).toFixed(2)), 0.1, 5));
      } else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) {
        setRotation((r) => (r + 90) % 360);
      } else if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey) {
        if (isFullscreen) closeFullscreen();
        else openFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [file, viewMode, totalPages, isFullscreen, closeFullscreen]);

  const jumpToPage = useCallback(
    (p: number) => {
      const target = clamp(p, 1, totalPages || 1);
      setCurrentPage(target);
      if (viewMode === 'continuous') {
        const el = stageViewportRef.current?.querySelector(`[data-pdf-page="${target}"]`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    },
    [totalPages, viewMode]
  );

  const runSearch = async (query: string) => {
    const clean = query.trim();
    const proxy = proxyRef.current;
    if (!clean || !proxy) {
      setSearchHits([]);
      return;
    }
    setSearching(true);
    try {
      const hits: SearchHit[] = [];
      const lower = clean.toLowerCase();
      for (let p = 1; p <= proxy.numPages; p++) {
        const page = await proxy.getPage(p);
        const tc = await page.getTextContent();
        const full = tc.items
          .map((it) => ('str' in it ? it.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ');
        const idx = full.toLowerCase().indexOf(lower);
        if (idx >= 0) {
          const start = Math.max(0, idx - 26);
          const end = Math.min(full.length, idx + clean.length + 34);
          hits.push({
            pageNum: p,
            snippet: `${start > 0 ? '...' : ''}${full.slice(start, end)}${end < full.length ? '...' : ''}`,
          });
        }
      }
      setSearchHits(hits);
      setActiveHitIdx(0);
      if (hits.length > 0) jumpToPage(hits[0].pageNum);
    } finally {
      setSearching(false);
    }
  };

  const singleDisplaySize = useMemo(() => {
    const pw = Math.max(1, basePageSize.w);
    const ph = Math.max(1, basePageSize.h);
    if (stageBox.w <= 0 || stageBox.h <= 0) return { w: Math.min(580, pw), h: Math.min(780, ph) };
    const fit = Math.min(stageBox.w / pw, stageBox.h / ph);
    return {
      w: Math.max(180, Math.round(pw * fit * zoom)),
      h: Math.max(200, Math.round(ph * fit * zoom)),
    };
  }, [basePageSize.w, basePageSize.h, stageBox.w, stageBox.h, zoom]);

  const continuousWidthPx = useMemo(() => {
    const base = stageBox.w > 0 ? Math.min(stageBox.w - 8, 860) : 640;
    return Math.max(220, Math.round(base * zoom));
  }, [stageBox.w, zoom]);

  const themeFilter =
    theme === 'sepia'
      ? 'sepia(0.38) contrast(0.95) brightness(0.98)'
      : theme === 'night'
        ? 'invert(0.92) hue-rotate(180deg)'
        : 'none';

  const stageBgClass =
    theme === 'night'
      ? 'bg-neutral-950'
      : theme === 'sepia'
        ? 'bg-[#e8dfc8]'
        : 'bg-bg-secondary/70';

  const handleCopyPageText = async () => {
    let text = pageText;
    if (!text && proxyRef.current) {
      try {
        const page = await proxyRef.current.getPage(currentPage);
        const tc = await page.getTextContent();
        text = tc.items.map((it) => ('str' in it ? it.str + (it.hasEOL ? '\n' : ' ') : '')).join('').trim();
      } catch {
        text = '';
      }
    }
    if (text) {
      await navigator.clipboard?.writeText(text).catch(() => {});
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 1800);
    }
  };

  const handleFitWidth = () => {
    if (viewMode === 'continuous') {
      setZoom(1);
    } else if (stageBox.w > 0) {
      const fitScale = Math.min(stageBox.w / basePageSize.w, stageBox.h / basePageSize.h);
      const widthScale = stageBox.w / basePageSize.w;
      setZoom(clamp(Number((widthScale / Math.max(0.01, fitScale)).toFixed(2)), 0.1, 5));
    }
  };

  const handleResetFile = () => {
    void proxyRef.current?.destroy();
    proxyRef.current = null;
    setFile(null);
    setPdfBytes(null);
    setTotalPages(0);
    setDocInfo(null);
    builtThumbsRef.current.clear();
    setThumbnails({});
    setSearchHits([]);
    setError(null);
    setIsFullscreen(false);
  };

  const readerWorkspace = file && (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-[120] bg-surface flex flex-col'
          : 'flex flex-col gap-1.5 lg:h-full lg:min-h-0'
      }
    >
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 bg-surface border border-border rounded-xl px-2 py-1.5 shrink-0">
        {/* Left: Back (in fullscreen), Sidebar toggle, Page nav */}
        <div className="flex items-center gap-1">
          {isFullscreen && (
            <button
              type="button"
              onClick={closeFullscreen}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-accent text-white text-xs font-bold cursor-pointer mr-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowThumbs((v) => !v)}
            title="Toggle page thumbnails"
            className={`p-1.5 rounded-lg border text-xs cursor-pointer ${
              showThumbs ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary'
            }`}
          >
            <PanelLeft className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => jumpToPage(currentPage - 1)}
            className="p-1.5 rounded-lg border border-border bg-bg-secondary disabled:opacity-40 cursor-pointer"
            aria-label="Previous page"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const n = parseInt(pageInput, 10);
              if (!Number.isNaN(n)) jumpToPage(n);
            }}
            className="inline-flex items-center gap-1 text-xs font-semibold"
          >
            <input
              type="text"
              inputMode="numeric"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={() => {
                const n = parseInt(pageInput, 10);
                if (!Number.isNaN(n)) jumpToPage(n);
                else setPageInput(String(currentPage));
              }}
              className="w-9 text-center py-0.5 rounded border border-border bg-bg text-xs font-bold"
              aria-label="Current page"
            />
            <span className="text-text-muted">/ {totalPages}</span>
          </form>
          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => jumpToPage(currentPage + 1)}
            className="p-1.5 rounded-lg border border-border bg-bg-secondary disabled:opacity-40 cursor-pointer"
            aria-label="Next page"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Center: Zoom & Rotate */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => clamp(Number((z - (z <= 0.5 ? 0.1 : 0.2)).toFixed(2)), 0.1, 5))}
            className="p-1.5 rounded-lg border border-border bg-bg-secondary cursor-pointer"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitWidth}
            title="Fit width / reset zoom"
            className="px-1.5 py-1 rounded-lg text-[11px] font-bold hover:bg-bg-secondary cursor-pointer min-w-[42px]"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => clamp(Number((z + (z < 0.5 ? 0.1 : 0.2)).toFixed(2)), 0.1, 5))}
            className="p-1.5 rounded-lg border border-border bg-bg-secondary cursor-pointer"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setRotation((r) => (r + 270) % 360)}
            title="Rotate left"
            className="hidden sm:inline-flex p-1.5 rounded-lg border border-border bg-bg-secondary cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            title="Rotate right"
            className="p-1.5 rounded-lg border border-border bg-bg-secondary cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right: Modes, Theme, Search, Text, Download, Fullscreen */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setViewMode((m) => (m === 'continuous' ? 'single' : 'continuous'))}
            title={viewMode === 'continuous' ? 'Switch to single page' : 'Switch to continuous scroll'}
            className="px-2 py-1.5 rounded-lg border border-border bg-bg-secondary text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <ScrollText className="w-3.5 h-3.5 text-accent" />
            <span className="hidden md:inline">{viewMode === 'continuous' ? 'Scroll' : 'Single'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setTheme((t) => (t === 'light' ? 'sepia' : t === 'sepia' ? 'night' : 'light'))
            }
            title={`Reading theme: ${theme} (click to cycle)`}
            className="p-1.5 rounded-lg border border-border bg-bg-secondary cursor-pointer"
          >
            {theme === 'night' ? (
              <Moon className="w-3.5 h-3.5 text-amber-400" />
            ) : theme === 'sepia' ? (
              <Sun className="w-3.5 h-3.5 text-amber-700" />
            ) : (
              <Sun className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            title="Search text (Ctrl+F)"
            className={`p-1.5 rounded-lg border cursor-pointer ${
              searchOpen ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowTextPanel((v) => !v)}
            title="Extract / copy page text"
            className={`p-1.5 rounded-lg border cursor-pointer ${
              showTextPanel ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary'
            }`}
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowInfo((v) => !v)}
            title="Document info"
            className={`hidden sm:inline-flex p-1.5 rounded-lg border cursor-pointer ${
              showInfo ? 'border-accent bg-accent/10 text-accent' : 'border-border bg-bg-secondary'
            }`}
          >
            <Info className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (pdfBytes) downloadBytesAsFile(pdfBytes, file.name);
            }}
            title="Download PDF"
            className="p-1.5 rounded-lg border border-border bg-bg-secondary cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => (isFullscreen ? closeFullscreen() : openFullscreen())}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen reading'}
            className="p-1.5 rounded-lg border border-border bg-bg-secondary cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          {!isFullscreen && (
            <button
              type="button"
              onClick={handleResetFile}
              className="px-2 py-1.5 rounded-lg border border-border bg-bg-secondary text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span className="hidden sm:inline">New PDF</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Search Bar */}
      {searchOpen && (
        <div className="flex flex-wrap items-center gap-2 bg-surface border border-border rounded-xl px-2.5 py-1.5 shrink-0 text-xs">
          <Search className="w-3.5 h-3.5 text-accent shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void runSearch(searchQuery);
            }}
            placeholder="Search text across all pages..."
            className="fi flex-1 min-w-[140px] text-xs py-1"
            autoFocus
          />
          <button
            type="button"
            disabled={searching || !searchQuery.trim()}
            onClick={() => void runSearch(searchQuery)}
            className="btn bp px-2.5 py-1 text-[11px] disabled:opacity-45 cursor-pointer"
          >
            {searching ? 'Searching...' : 'Find'}
          </button>
          {searchHits.length > 0 && (
            <div className="flex items-center gap-1">
              <span className="text-[11px] font-bold text-text-secondary">
                {activeHitIdx + 1}/{searchHits.length} (P{searchHits[activeHitIdx].pageNum})
              </span>
              <button
                type="button"
                onClick={() => {
                  const next = (activeHitIdx - 1 + searchHits.length) % searchHits.length;
                  setActiveHitIdx(next);
                  jumpToPage(searchHits[next].pageNum);
                }}
                className="p-1 rounded border border-border bg-bg-secondary cursor-pointer"
              >
                <ChevronLeft className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = (activeHitIdx + 1) % searchHits.length;
                  setActiveHitIdx(next);
                  jumpToPage(searchHits[next].pageNum);
                }}
                className="p-1 rounded border border-border bg-bg-secondary cursor-pointer"
              >
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setSearchHits([]);
            }}
            className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Document Info Banner */}
      {showInfo && docInfo && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-surface border border-border rounded-xl p-2.5 text-[11px] shrink-0">
          <div>
            <div className="text-text-muted">File</div>
            <div className="font-bold truncate" title={file.name}>{file.name}</div>
          </div>
          <div>
            <div className="text-text-muted">Size / Pages</div>
            <div className="font-bold">{formatBytes(docInfo.fileSizeBytes)} · {docInfo.pages}p</div>
          </div>
          <div>
            <div className="text-text-muted">Dimensions</div>
            <div className="font-bold">{docInfo.widthPt} × {docInfo.heightPt} pt</div>
          </div>
          <div>
            <div className="text-text-muted">Security / Author</div>
            <div className="font-bold truncate">
              {docInfo.wasEncrypted ? 'Unlocked · ' : ''}
              {docInfo.author || docInfo.title || 'Standard PDF'}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex flex-1 min-h-0 gap-2 relative overflow-hidden">
        {/* Thumbnails Sidebar */}
        {showThumbs && (
          <aside className="hidden sm:flex flex-col w-28 md:w-32 shrink-0 bg-surface border border-border rounded-xl overflow-y-auto p-2 gap-2">
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => {
              const hasHit = searchHits.some((h) => h.pageNum === p);
              const active = p === currentPage;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => jumpToPage(p)}
                  className={`relative w-full rounded-lg border overflow-hidden bg-white shrink-0 cursor-pointer transition-all ${
                    active ? 'border-accent ring-2 ring-accent/30' : 'border-border hover:border-text-muted'
                  }`}
                >
                  {thumbnails[p] ? (
                    <img src={thumbnails[p]} alt={`Page ${p}`} className="w-full h-auto block" />
                  ) : (
                    <div className="h-24 flex items-center justify-center text-[11px] font-bold text-text-muted">
                      {p}
                    </div>
                  )}
                  <span className="absolute bottom-0 inset-x-0 bg-black/60 text-white text-[10px] font-bold text-center">
                    {p}
                  </span>
                  {hasHit && (
                    <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-amber-400 border border-white" />
                  )}
                </button>
              );
            })}
          </aside>
        )}

        {/* PDF Canvas Viewport (100% Chrome/iframe-safe!) */}
        <div
          ref={stageViewportRef}
          className={`flex-1 min-w-0 min-h-[420px] ${
            isFullscreen ? 'h-full' : 'max-h-[74dvh] lg:max-h-none lg:min-h-0'
          } overflow-auto rounded-xl border border-border p-3 ${stageBgClass} flex flex-col gap-3`}
        >
          {viewMode === 'single' ? (
            <div
              style={{
                width: `${singleDisplaySize.w}px`,
                minHeight: `${singleDisplaySize.h}px`,
              }}
              className={`m-auto relative shrink-0 bg-white shadow-xl rounded-xs overflow-hidden ${
                searchHits.some((h) => h.pageNum === currentPage) ? 'ring-2 ring-accent' : ''
              }`}
            >
              <canvas
                ref={singleCanvasRef}
                style={{ filter: themeFilter }}
                className="w-full h-auto block"
              />
              {rendering && (
                <div className="absolute inset-0 bg-white/55 flex items-center justify-center pointer-events-none">
                  <RefreshCw className="w-5 h-5 animate-spin text-accent" />
                </div>
              )}
            </div>
          ) : (
            proxyRef.current &&
            Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
              <ContinuousPdfPage
                key={`${proxyVersion}_${p}`}
                proxy={proxyRef.current!}
                pageNum={p}
                widthPx={continuousWidthPx}
                rotation={rotation}
                themeFilter={themeFilter}
                isHighlighted={searchHits.some((h) => h.pageNum === p)}
                onVisible={(num) => setCurrentPage(num)}
              />
            ))
          )}
        </div>

        {/* Selectable / Copyable Text Drawer */}
        {showTextPanel && (
          <aside className="hidden md:flex flex-col w-64 lg:w-72 shrink-0 bg-surface border border-border rounded-xl p-2.5 gap-2 overflow-hidden">
            <div className="flex items-center justify-between gap-1 shrink-0">
              <span className="text-xs font-bold">Page {currentPage} Text</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleCopyPageText()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border bg-bg-secondary text-[11px] font-semibold cursor-pointer"
                >
                  {copiedText ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  {copiedText ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowTextPanel(false)}
                  className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <pre className="flex-1 overflow-y-auto text-[11px] leading-relaxed whitespace-pre-wrap font-sans text-text-secondary bg-bg-secondary/35 rounded-lg p-2 border border-border/60">
              {pageText}
            </pre>
          </aside>
        )}
      </div>

      {/* Mobile Bottom Text / Thumb Bar */}
      {showTextPanel && (
        <div className="md:hidden bg-surface border border-border rounded-xl p-2.5 space-y-1.5 shrink-0">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold">Page {currentPage} Text</span>
            <button
              type="button"
              onClick={() => void handleCopyPageText()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border bg-bg-secondary text-[11px] font-semibold cursor-pointer"
            >
              {copiedText ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
              {copiedText ? 'Copied' : 'Copy All'}
            </button>
          </div>
          <pre className="max-h-36 overflow-y-auto text-[11px] whitespace-pre-wrap font-sans text-text-secondary bg-bg-secondary/35 rounded-lg p-2">
            {pageText}
          </pre>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-2 lg:h-full lg:flex lg:flex-col lg:min-h-0">
      <PdfUnlockModal
        open={Boolean(pendingEnc)}
        onClose={() => setPendingEnc(null)}
        error={unlockErr}
        unlocking={unlocking}
        onUnlock={async (pwd) => {
          if (!pendingEnc) return;
          setUnlocking(true);
          setUnlockErr(null);
          try {
            const { bytes } = await getDecryptedPdfBytes(pendingEnc.buf, pwd);
            const f = pendingEnc.file;
            setPendingEnc(null);
            await openReadyPdf(f, bytes, true, pwd);
          } catch (err) {
            setUnlockErr(err instanceof Error ? err.message : 'Incorrect password. Please try again.');
          } finally {
            setUnlocking(false);
          }
        }}
      />

      {!file ? (
        <div className="py-2 sm:py-4 space-y-4">
          <PdfDropZone
            title="Select or Drop a PDF to Read Online"
            subtitle="Opens both normal & password-protected PDFs directly inside your browser — never blocked by Chrome, private & 100% client-side."
            buttonLabel="Open PDF File"
            onFileSelected={(f) =>
              void preparePdfBufferWithPrompt(
                f,
                (pf, pb) => setPendingEnc({ file: pf, buf: pb }),
                (rf, _rb, bytes, pwd) => void openReadyPdf(rf, bytes, Boolean(pwd), pwd),
                setError
              )
            }
          />
          {error && (
            <div className="max-w-lg mx-auto rounded-xl border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-600 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <div className="max-w-2xl mx-auto grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            {[
              { icon: FileText, title: 'No Chrome Block', desc: 'Native canvas PDF engine' },
              { icon: Search, title: 'Text Search', desc: 'Find words across all pages' },
              { icon: Moon, title: 'Night & Sepia', desc: 'Comfortable reading themes' },
              { icon: Maximize2, title: 'Zoom & Rotate', desc: 'Scroll or single-page view' },
            ].map((feat) => {
              const Icon = feat.icon;
              return (
                <div key={feat.title} className="rounded-xl border border-border bg-bg-secondary/35 p-2.5">
                  <Icon className="w-4 h-4 text-accent mx-auto mb-1" />
                  <div className="text-xs font-bold text-text-primary">{feat.title}</div>
                  <div className="text-[11px] text-text-muted">{feat.desc}</div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        readerWorkspace
      )}
    </div>
  );
}
