import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  EyeOff,
  Hand,
  MousePointer2,
  Redo2,
  RefreshCw,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PDFDocument } from 'pdf-lib';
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

interface RedactionBox {
  id: string;
  pageNum: number;
  // Normalized 0..1 visual page coordinates from top-left
  x: number;
  y: number;
  w: number;
  h: number;
  fillColor: string;
  label: string;
  source?: string; // e.g., matched text preview
}

type ToolMode = 'draw' | 'select' | 'pan';
type DetectKind = 'custom' | 'email' | 'phone' | 'id' | 'pan' | 'date' | 'url' | 'amount';

const FILL_PRESETS = [
  { hex: '#000000', label: 'Black' },
  { hex: '#1e293b', label: 'Slate' },
  { hex: '#ffffff', label: 'Whiteout' },
  { hex: '#7f1d1d', label: 'Crimson' },
];

const STAMP_PRESETS = ['', 'REDACTED', 'CONFIDENTIAL', 'PRIVATE', 'REMOVED'];

function makeId(prefix = 'red'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function buildPattern(kind: DetectKind, query: string, caseSensitive: boolean, wholeWord: boolean): RegExp | null {
  const flags = caseSensitive ? 'g' : 'gi';
  switch (kind) {
    case 'email':
      return /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
    case 'phone':
      return /(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{2,5}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{4,5}/g;
    case 'id':
      // Aadhaar (12 digits), Credit Card (13-19 digits), SSN (3-2-4)
      return /\b(?:\d{4}[\s-]\d{4}[\s-]\d{4}(?:[\s-]\d{4})?|\d{3}-\d{2}-\d{4}|\d{12,16})\b/g;
    case 'pan':
      // Indian PAN format ABCDE1234F
      return /\b[A-Z]{5}\d{4}[A-Z]\b/gi;
    case 'date':
      return /\b(?:\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{4}[\/.-]\d{1,2}[\/.-]\d{1,2})\b/g;
    case 'url':
      return /(?:https?:\/\/|www\.)[^\s]+/gi;
    case 'amount':
      return /(?:₹|Rs\.?|USD|\$|€|£)\s?\d[\d,]*(?:\.\d{1,2})?/gi;
    case 'custom': {
      const terms = query
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      if (terms.length === 0) return null;
      const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      const body = escaped.length === 1 ? escaped[0] : `(?:${escaped.join('|')})`;
      return new RegExp(wholeWord ? `\\b${body}\\b` : body, flags);
    }
  }
}

export default function PdfRedactionStudio() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [pageSizePt, setPageSizePt] = useState<{ w: number; h: number }>({ w: 595, h: 842 });
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});

  // View & Zoom
  const [zoom, setZoom] = useState(1);
  const [stageBox, setStageBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [pageRendering, setPageRendering] = useState(false);

  // Redaction state & history
  const [toolMode, setToolMode] = useState<ToolMode>('draw');
  const [boxes, setBoxes] = useState<RedactionBox[]>([]);
  const [past, setPast] = useState<RedactionBox[][]>([]);
  const [future, setFuture] = useState<RedactionBox[][]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftRect, setDraftRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  // Style defaults
  const [defaultColor, setDefaultColor] = useState('#000000');
  const [defaultLabel, setDefaultLabel] = useState('');

  // Auto-find options
  const [searchTerm, setSearchTerm] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [searchScope, setSearchScope] = useState<'all' | 'current'>('all');
  const [scanningText, setScanningText] = useState(false);

  // Sidebar tab
  const [sideTab, setSideTab] = useState<'redact' | 'marks' | 'export'>('redact');

  // Export options
  const [outputName, setOutputName] = useState('');
  const [flattenScope, setFlattenScope] = useState<'redacted' | 'all'>('redacted');
  const [exportDpi, setExportDpi] = useState<150 | 200 | 300>(200);
  const [exportFormat, setExportFormat] = useState<'png' | 'jpeg'>('png');
  const [stripMeta, setStripMeta] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Unlock modal
  const [pendingEnc, setPendingEnc] = useState<{ file: File; buf: ArrayBuffer } | null>(null);
  const [unlockErr, setUnlockErr] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const proxyRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const pageCanvasRef = useRef<HTMLCanvasElement>(null);
  const stageViewportRef = useRef<HTMLDivElement>(null);
  const pageWrapRef = useRef<HTMLDivElement>(null);

  const drawStartRef = useRef<{ x: number; y: number } | null>(null);
  const panStartRef = useRef<{ x: number; y: number; scrollL: number; scrollT: number } | null>(null);
  const editDragRef = useRef<{
    type: 'move' | 'resize';
    handle?: 'nw' | 'ne' | 'sw' | 'se';
    boxId: string;
    startX: number;
    startY: number;
    orig: RedactionBox;
    snapshot: RedactionBox[];
  } | null>(null);

  const showToast = (msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => {
      setStatusMsg((curr) => (curr === msg ? null : curr));
    }, 2800);
  };

  const commitBoxes = useCallback((updater: (prev: RedactionBox[]) => RedactionBox[]) => {
    setBoxes((prev) => {
      const next = updater(prev);
      setPast((p) => [...p.slice(-39), prev]);
      setFuture([]);
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const previous = p[p.length - 1];
      setFuture((f) => [boxes, ...f.slice(0, 39)]);
      setBoxes(previous);
      if (selectedId && !previous.some((b) => b.id === selectedId)) {
        setSelectedId(null);
      }
      return p.slice(0, -1);
    });
  }, [boxes, selectedId]);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setPast((p) => [...p.slice(-39), boxes]);
      setBoxes(next);
      return f.slice(1);
    });
  }, [boxes]);

  useEffect(() => {
    return () => {
      void proxyRef.current?.destroy();
    };
  }, []);

  // Measure viewport box for responsive fit scaling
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
  }, [file]);

  const openReadyPdf = async (f: File, bytes: Uint8Array) => {
    setError(null);
    setPageRendering(true);
    try {
      const proxy = await openPdfProxy(bytes);
      await proxyRef.current?.destroy();
      proxyRef.current = proxy;
      setFile(f);
      setPdfBytes(bytes);
      setTotalPages(proxy.numPages);
      setCurrentPage(1);
      setPageInput('1');
      setBoxes([]);
      setPast([]);
      setFuture([]);
      setSelectedId(null);
      setThumbnails({});
      setZoom(1);
      setToolMode('draw');
      setSideTab('redact');
      setOutputName(`${f.name.replace(/\.pdf$/i, '')}-redacted.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open PDF.');
    } finally {
      setPageRendering(false);
    }
  };

  // Render active page crisply at DPR-aware scale (and higher when zoomed)
  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      const proxy = proxyRef.current;
      if (!proxy || currentPage < 1 || currentPage > totalPages) return;
      setPageRendering(true);
      try {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const renderScale = clamp(1.5 * Math.min(2.2, zoom) * dpr, 1.4, 3.2);
        const { canvas, widthPt, heightPt } = await renderProxyPageToCanvas(proxy, currentPage, renderScale);
        if (cancelled) return;
        setPageSizePt({ w: widthPt, h: heightPt });
        const out = pageCanvasRef.current;
        if (out) {
          out.width = canvas.width;
          out.height = canvas.height;
          const ctx = out.getContext('2d');
          if (ctx) {
            ctx.clearRect(0, 0, out.width, out.height);
            ctx.drawImage(canvas, 0, 0);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to render PDF page.');
        }
      } finally {
        if (!cancelled) setPageRendering(false);
      }
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [currentPage, totalPages, file, zoom > 1.75]);

  // Lazy thumbnails
  useEffect(() => {
    let cancelled = false;
    const buildThumbs = async () => {
      const proxy = proxyRef.current;
      if (!proxy || totalPages <= 1) return;
      const limit = Math.min(totalPages, 30);
      for (let p = 1; p <= limit; p++) {
        if (cancelled) return;
        try {
          const { canvas } = await renderProxyPageToCanvas(proxy, p, 0.22);
          if (cancelled) return;
          const url = canvas.toDataURL('image/jpeg', 0.65);
          setThumbnails((prev) => (prev[p] ? prev : { ...prev, [p]: url }));
        } catch {
          // Ignore individual thumbnail error
        }
      }
    };
    void buildThumbs();
    return () => {
      cancelled = true;
    };
  }, [file, totalPages]);

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  // Ctrl + wheel zoom inside preview viewport
  useEffect(() => {
    const vp = stageViewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setZoom((z) => clamp(Number((z + (e.deltaY < 0 ? (z < 0.5 ? 0.1 : 0.2) : -(z <= 0.5 ? 0.1 : 0.2))).toFixed(2)), 0.1, 5));
      }
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, [file]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!file) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoom((z) => clamp(Number((z + (z < 0.5 ? 0.1 : 0.25)).toFixed(2)), 0.1, 5));
        return;
      }
      if (e.key === '-') {
        e.preventDefault();
        setZoom((z) => clamp(Number((z - (z <= 0.5 ? 0.1 : 0.25)).toFixed(2)), 0.1, 5));
        return;
      }
      if (e.key === 'Escape') {
        setSelectedId(null);
        return;
      }
      if (selectedId && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        commitBoxes((prev) => prev.filter((b) => b.id !== selectedId));
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [file, selectedId, handleUndo, handleRedo, commitBoxes]);

  const pageDisplaySize = useMemo(() => {
    const pw = Math.max(1, pageSizePt.w);
    const ph = Math.max(1, pageSizePt.h);
    if (stageBox.w <= 0 || stageBox.h <= 0) {
      return { w: Math.min(560, pw), h: Math.min(780, ph) };
    }
    const fitScale = Math.min(stageBox.w / pw, stageBox.h / ph);
    const finalScale = fitScale * zoom;
    return {
      w: Math.max(180, Math.round(pw * finalScale)),
      h: Math.max(220, Math.round(ph * finalScale)),
    };
  }, [pageSizePt.w, pageSizePt.h, stageBox.w, stageBox.h, zoom]);

  const pageBoxes = useMemo(
    () => boxes.filter((b) => b.pageNum === currentPage),
    [boxes, currentPage]
  );

  const selectedBox = useMemo(
    () => boxes.find((b) => b.id === selectedId) ?? null,
    [boxes, selectedId]
  );

  const getNormPtFromClient = (clientX: number, clientY: number) => {
    const wrap = pageWrapRef.current;
    if (!wrap) return { x: 0, y: 0 };
    const rect = wrap.getBoundingClientRect();
    return {
      x: clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1),
      y: clamp((clientY - rect.top) / Math.max(1, rect.height), 0, 1),
    };
  };

  // Page stage pointer handlers (for Draw and Pan)
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (toolMode === 'pan') {
      const vp = stageViewportRef.current;
      if (!vp) return;
      panStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        scrollL: vp.scrollLeft,
        scrollT: vp.scrollTop,
      };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      return;
    }

    if (toolMode === 'draw') {
      e.preventDefault();
      setSelectedId(null);
      const pt = getNormPtFromClient(e.clientX, e.clientY);
      drawStartRef.current = pt;
      setDraftRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    } else {
      setSelectedId(null);
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (panStartRef.current && stageViewportRef.current) {
      const vp = stageViewportRef.current;
      vp.scrollLeft = panStartRef.current.scrollL - (e.clientX - panStartRef.current.x);
      vp.scrollTop = panStartRef.current.scrollT - (e.clientY - panStartRef.current.y);
      return;
    }

    if (drawStartRef.current) {
      const pt = getNormPtFromClient(e.clientX, e.clientY);
      const s = drawStartRef.current;
      setDraftRect({
        x: Math.min(s.x, pt.x),
        y: Math.min(s.y, pt.y),
        w: Math.abs(pt.x - s.x),
        h: Math.abs(pt.y - s.y),
      });
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (panStartRef.current) {
      panStartRef.current = null;
      return;
    }
    if (drawStartRef.current && draftRect) {
      if (draftRect.w > 0.008 && draftRect.h > 0.006) {
        const newBox: RedactionBox = {
          id: makeId(),
          pageNum: currentPage,
          x: draftRect.x,
          y: draftRect.y,
          w: draftRect.w,
          h: draftRect.h,
          fillColor: defaultColor,
          label: defaultLabel.trim(),
        };
        commitBoxes((prev) => [...prev, newBox]);
        setSelectedId(newBox.id);
      }
      drawStartRef.current = null;
      setDraftRect(null);
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
    }
  };

  // Global move/resize listeners for existing boxes
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = editDragRef.current;
      const wrap = pageWrapRef.current;
      if (!d || !wrap) return;
      const rect = wrap.getBoundingClientRect();
      const dx = (e.clientX - d.startX) / Math.max(1, rect.width);
      const dy = (e.clientY - d.startY) / Math.max(1, rect.height);

      setBoxes((prev) =>
        prev.map((b) => {
          if (b.id !== d.boxId) return b;
          if (d.type === 'move') {
            return {
              ...b,
              x: clamp(d.orig.x + dx, 0, 1 - d.orig.w),
              y: clamp(d.orig.y + dy, 0, 1 - d.orig.h),
            };
          }
          // Resize
          let { x, y, w, h } = d.orig;
          if (d.handle === 'se') {
            w = clamp(d.orig.w + dx, 0.012, 1 - x);
            h = clamp(d.orig.h + dy, 0.01, 1 - y);
          } else if (d.handle === 'sw') {
            const nx = clamp(d.orig.x + dx, 0, d.orig.x + d.orig.w - 0.012);
            w = d.orig.w + (d.orig.x - nx);
            x = nx;
            h = clamp(d.orig.h + dy, 0.01, 1 - y);
          } else if (d.handle === 'ne') {
            w = clamp(d.orig.w + dx, 0.012, 1 - x);
            const ny = clamp(d.orig.y + dy, 0, d.orig.y + d.orig.h - 0.01);
            h = d.orig.h + (d.orig.y - ny);
            y = ny;
          } else if (d.handle === 'nw') {
            const nx = clamp(d.orig.x + dx, 0, d.orig.x + d.orig.w - 0.012);
            const ny = clamp(d.orig.y + dy, 0, d.orig.y + d.orig.h - 0.01);
            w = d.orig.w + (d.orig.x - nx);
            h = d.orig.h + (d.orig.y - ny);
            x = nx;
            y = ny;
          }
          return { ...b, x, y, w, h };
        })
      );
    };

    const onUp = () => {
      const d = editDragRef.current;
      if (!d) return;
      editDragRef.current = null;
      setPast((p) => [...p.slice(-39), d.snapshot]);
      setFuture([]);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  const startBoxEdit = (
    e: React.PointerEvent,
    box: RedactionBox,
    type: 'move' | 'resize',
    handle?: 'nw' | 'ne' | 'sw' | 'se'
  ) => {
    if (toolMode === 'pan') return;
    e.stopPropagation();
    setSelectedId(box.id);
    editDragRef.current = {
      type,
      handle,
      boxId: box.id,
      startX: e.clientX,
      startY: e.clientY,
      orig: { ...box },
      snapshot: boxes,
    };
  };

  // Advanced Auto-Find across single spans AND combined text fragments
  const autoFindAndRedact = async (kind: DetectKind) => {
    const proxy = proxyRef.current;
    if (!proxy) return;
    const regex = buildPattern(kind, searchTerm, caseSensitive, wholeWord);
    if (!regex) {
      setError('Enter one or more keywords (comma-separated) to search.');
      return;
    }

    setScanningText(true);
    setError(null);
    try {
      const added: RedactionBox[] = [];
      const pagesToScan =
        searchScope === 'current'
          ? [currentPage]
          : Array.from({ length: proxy.numPages }, (_, i) => i + 1);

      for (const p of pagesToScan) {
        const page = await proxy.getPage(p);
        const vp = page.getViewport({ scale: 1 });
        const tc = await page.getTextContent();

        // Use pdfjsUtil viewport transform for 100% /Rotate-accurate bounding boxes
        type SpanInfo = {
          str: string;
          x: number;
          y: number;
          w: number;
          h: number;
          baselineY: number;
        };
        const spans: SpanInfo[] = [];

        for (const item of tc.items) {
          if (!('str' in item) || !item.str) continue;
          const str = item.str;
          const m = item.transform;
          // Multiply page viewport transform by text item transform
          const [va, vb, vc, vd, ve, vf] = vp.transform;
          const tx = va * m[4] + vc * m[5] + ve;
          const ty = vb * m[4] + vd * m[5] + vf;
          const scaleY = Math.hypot(va * m[2] + vc * m[3], vb * m[2] + vd * m[3]);
          const hPt = Math.max(8, scaleY || Math.abs(item.height || 10) * vp.scale);
          const wPt = Math.max(2, (item.width || str.length * hPt * 0.5) * vp.scale);
          spans.push({
            str,
            x: tx,
            y: ty - hPt * 0.88,
            w: wPt,
            h: hPt * 1.18,
            baselineY: ty,
          });
        }

        // Check individual spans + sub-match proportional x/width slicing
        for (const s of spans) {
          if (!s.str.trim()) continue;
          regex.lastIndex = 0;
          let match: RegExpExecArray | null;
          while ((match = regex.exec(s.str)) !== null) {
            const matchedText = match[0];
            if (!matchedText.trim()) break;
            const startFrac = match.index / Math.max(1, s.str.length);
            const lenFrac = matchedText.length / Math.max(1, s.str.length);
            const mx = s.x + s.w * startFrac - 2;
            const mw = s.w * lenFrac + 4;
            const nx = clamp(mx / vp.width, 0, 1);
            const ny = clamp(s.y / vp.height, 0, 1);
            const nw = clamp(mw / vp.width, 0.012, 1 - nx);
            const nh = clamp(s.h / vp.height, 0.01, 1 - ny);

            // Deduplicate identical overlaps
            const duplicate = [...boxes, ...added].some(
              (b) =>
                b.pageNum === p &&
                Math.abs(b.x - nx) < 0.01 &&
                Math.abs(b.y - ny) < 0.01 &&
                Math.abs(b.w - nw) < 0.02
            );
            if (!duplicate) {
              added.push({
                id: makeId('auto'),
                pageNum: p,
                x: nx,
                y: ny,
                w: nw,
                h: nh,
                fillColor: defaultColor,
                label: defaultLabel.trim(),
                source: matchedText.slice(0, 26),
              });
            }
            if (!regex.global) break;
          }
        }
      }

      if (added.length === 0) {
        setError('No matches found in PDF text layer (scanned/image PDFs require drawing boxes manually).');
      } else {
        commitBoxes((prev) => [...prev, ...added]);
        showToast(`Added ${added.length} redaction box${added.length > 1 ? 'es' : ''}`);
        const firstPage = added[0].pageNum;
        if (firstPage !== currentPage) setCurrentPage(firstPage);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Auto-find scan failed.');
    } finally {
      setScanningText(false);
    }
  };

  const applyStyleToAll = () => {
    commitBoxes((prev) =>
      prev.map((b) => ({
        ...b,
        fillColor: defaultColor,
        label: defaultLabel.trim(),
      }))
    );
    showToast('Updated color & stamp on all boxes');
  };

  const handlePermanentExport = async () => {
    if (!pdfBytes || !file || !proxyRef.current) return;
    if (boxes.length === 0 && flattenScope === 'redacted') {
      setError('Add at least one redaction box or switch flatten mode to "All Pages".');
      return;
    }
    setProcessing(true);
    setError(null);
    try {
      const srcDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
      const outDoc = await PDFDocument.create();
      const proxy = proxyRef.current;

      if (!stripMeta) {
        const t = srcDoc.getTitle();
        const a = srcDoc.getAuthor();
        const s = srcDoc.getSubject();
        if (t) outDoc.setTitle(t);
        if (a) outDoc.setAuthor(a);
        if (s) outDoc.setSubject(s);
      } else {
        outDoc.setTitle('');
        outDoc.setAuthor('');
        outDoc.setSubject('');
        outDoc.setKeywords([]);
        outDoc.setProducer('');
        outDoc.setCreator('');
      }

      const dpiScale = exportDpi / 72;

      for (let i = 0; i < proxy.numPages; i++) {
        const pNum = i + 1;
        const pBoxes = boxes.filter((b) => b.pageNum === pNum);
        const shouldFlatten = flattenScope === 'all' || pBoxes.length > 0;

        if (!shouldFlatten) {
          const [copied] = await outDoc.copyPages(srcDoc, [i]);
          outDoc.addPage(copied);
          continue;
        }

        setStatusMsg(`Permanently redacting page ${pNum} / ${proxy.numPages}...`);
        const { canvas, widthPt, heightPt } = await renderProxyPageToCanvas(proxy, pNum, dpiScale);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          for (const b of pBoxes) {
            const rx = b.x * canvas.width;
            const ry = b.y * canvas.height;
            const rw = b.w * canvas.width;
            const rh = b.h * canvas.height;
            ctx.fillStyle = b.fillColor;
            ctx.fillRect(rx, ry, rw, rh);
            if (b.label.trim()) {
              ctx.fillStyle = b.fillColor.toLowerCase() === '#ffffff' ? '#000000' : '#ffffff';
              const fs = Math.max(10, Math.min(34, rh * 0.56));
              ctx.font = `700 ${fs}px Helvetica, Arial, sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(b.label.trim(), rx + rw / 2, ry + rh / 2, Math.max(8, rw - 8));
            }
          }
        }

        let embImg;
        if (exportFormat === 'jpeg') {
          const jpgBytes = await fetch(canvas.toDataURL('image/jpeg', 0.9)).then((r) => r.arrayBuffer());
          embImg = await outDoc.embedJpg(jpgBytes);
        } else {
          const pngBytes = await fetch(canvas.toDataURL('image/png')).then((r) => r.arrayBuffer());
          embImg = await outDoc.embedPng(pngBytes);
        }

        const outPage = outDoc.addPage([widthPt, heightPt]);
        outPage.drawImage(embImg, { x: 0, y: 0, width: widthPt, height: heightPt });
      }

      const outBytes = await outDoc.save();
      const finalName = (outputName.trim() || `${file.name.replace(/\.pdf$/i, '')}-redacted.pdf`).replace(
        /(\.pdf)?$/i,
        '.pdf'
      );
      downloadBytesAsFile(outBytes, finalName);
      showToast('Permanently redacted PDF downloaded!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export redacted PDF.');
    } finally {
      setProcessing(false);
    }
  };

  const pageBoxCount = pageBoxes.length;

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
            await openReadyPdf(f, bytes);
          } catch (err) {
            setUnlockErr(err instanceof Error ? err.message : 'Incorrect password.');
          } finally {
            setUnlocking(false);
          }
        }}
      />

      {!file ? (
        <div className="py-2 sm:py-4 space-y-4">
          <PdfDropZone
            title="Select or Drop a PDF to Permanently Redact"
            subtitle="Zoom in, draw or resize blackout/whiteout boxes, auto-find emails, phone numbers, Aadhaar/PAN IDs, dates & keywords — permanently flattened so hidden text can never be copied."
            buttonLabel="Choose PDF Document"
            onFileSelected={(f) =>
              void preparePdfBufferWithPrompt(
                f,
                (pf, pb) => setPendingEnc({ file: pf, buf: pb }),
                (rf, _rb, bytes) => void openReadyPdf(rf, bytes),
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
              { icon: ZoomIn, title: 'Crisp Zoom', desc: '50%–350% + pan mode' },
              { icon: Search, title: 'Auto-Detect', desc: 'Emails, IDs, PAN, phones' },
              { icon: Square, title: 'Editable Boxes', desc: 'Move, resize & restyle' },
              { icon: ShieldCheck, title: 'True Destruction', desc: 'Rasterized + strip metadata' },
            ].map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="rounded-xl border border-border bg-bg-secondary/35 p-2.5">
                  <Icon className="w-4 h-4 text-accent mx-auto mb-1" />
                  <div className="text-xs font-bold text-text-primary">{f.title}</div>
                  <div className="text-[11px] text-text-muted">{f.desc}</div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2 lg:flex-1 lg:min-h-0">
          {/* Compact Top Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 bg-bg-secondary/50 border border-border rounded-xl px-2 py-1.5 shrink-0">
            {/* Mode Switcher */}
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'draw', label: 'Draw Box', icon: Square },
                  { id: 'select', label: 'Select', icon: MousePointer2 },
                  { id: 'pan', label: 'Pan', icon: Hand },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                const active = toolMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setToolMode(m.id)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      active
                        ? 'border-accent bg-accent text-white'
                        : 'border-border bg-surface hover:bg-bg-secondary text-text-primary'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Undo/Redo, New PDF, Export */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={past.length === 0}
                onClick={handleUndo}
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
                className="p-1.5 rounded-lg border border-border bg-surface hover:bg-bg-secondary disabled:opacity-40 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={future.length === 0}
                onClick={handleRedo}
                title="Redo (Ctrl+Y)"
                aria-label="Redo"
                className="p-1.5 rounded-lg border border-border bg-surface hover:bg-bg-secondary disabled:opacity-40 cursor-pointer"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  void proxyRef.current?.destroy();
                  proxyRef.current = null;
                  setFile(null);
                  setPdfBytes(null);
                  setBoxes([]);
                  setPast([]);
                  setFuture([]);
                  setSelectedId(null);
                  setThumbnails({});
                  setError(null);
                }}
                className="px-2 py-1.5 rounded-lg border border-border bg-surface hover:bg-bg-secondary text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span className="hidden sm:inline">New PDF</span>
              </button>
              <button
                type="button"
                disabled={processing || (boxes.length === 0 && flattenScope === 'redacted')}
                onClick={() => void handlePermanentExport()}
                className="btn bp px-3 py-1.5 text-[11px] gap-1.5 disabled:opacity-45 cursor-pointer"
              >
                {processing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                <span>{processing ? 'Redacting...' : `Download (${boxes.length})`}</span>
              </button>
            </div>
          </div>

          {statusMsg && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 shrink-0 flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 shrink-0" />
              {statusMsg}
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs text-red-600 flex items-center gap-2 shrink-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="flex-1">{error}</span>
              <button type="button" onClick={() => setError(null)} className="cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Main Split Workspace */}
          <div className="flex flex-col lg:flex-row gap-2 lg:flex-1 lg:min-h-0">
            {/* LEFT: Zoomable Interactive Preview */}
            <div className="flex-1 min-w-0 flex flex-col bg-bg-secondary/60 border border-border rounded-xl overflow-hidden lg:min-h-0">
              {/* Page Nav & Zoom Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 bg-surface border-b border-border shrink-0">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => {
                      setCurrentPage((p) => Math.max(1, p - 1));
                      setSelectedId(null);
                    }}
                    className="p-1 rounded-md border border-border bg-bg-secondary disabled:opacity-40 cursor-pointer"
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const n = parseInt(pageInput, 10);
                      if (!Number.isNaN(n)) {
                        setCurrentPage(clamp(n, 1, totalPages));
                        setSelectedId(null);
                      }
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
                        if (!Number.isNaN(n)) setCurrentPage(clamp(n, 1, totalPages));
                        else setPageInput(String(currentPage));
                      }}
                      className="w-9 text-center py-0.5 rounded border border-border bg-bg text-xs font-bold"
                      aria-label="Page number"
                    />
                    <span className="text-text-muted">/ {totalPages}</span>
                  </form>
                  <button
                    type="button"
                    disabled={currentPage >= totalPages}
                    onClick={() => {
                      setCurrentPage((p) => Math.min(totalPages, p + 1));
                      setSelectedId(null);
                    }}
                    className="p-1 rounded-md border border-border bg-bg-secondary disabled:opacity-40 cursor-pointer"
                    aria-label="Next page"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Zoom Controls */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => clamp(Number((z - (z <= 0.5 ? 0.1 : 0.25)).toFixed(2)), 0.1, 5))}
                    className="p-1 rounded-md border border-border bg-bg-secondary hover:bg-surface cursor-pointer"
                    aria-label="Zoom out"
                    title="Zoom out (-)"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="range"
                    min={0.1}
                    max={5}
                    step={0.05}
                    value={zoom}
                    onChange={(e) => setZoom(Number(e.target.value))}
                    className="hidden sm:block w-20 accent-accent cursor-pointer"
                    aria-label="Zoom level"
                  />
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    className="px-1.5 py-0.5 rounded-md text-[11px] font-bold hover:bg-bg-secondary cursor-pointer min-w-[44px]"
                    title="Reset zoom to fit"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => clamp(Number((z + (z < 0.5 ? 0.1 : 0.25)).toFixed(2)), 0.1, 5))}
                    className="p-1 rounded-md border border-border bg-bg-secondary hover:bg-surface cursor-pointer"
                    aria-label="Zoom in"
                    title="Zoom in (+)"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Scrollable Canvas Viewport */}
              <div
                ref={stageViewportRef}
                className="flex-1 min-h-[380px] max-h-[64dvh] lg:max-h-none lg:min-h-0 overflow-auto flex p-3 relative"
              >
                <div
                  ref={pageWrapRef}
                  style={{
                    width: `${pageDisplaySize.w}px`,
                    height: `${pageDisplaySize.h}px`,
                  }}
                  onPointerDown={handleStagePointerDown}
                  onPointerMove={handleStagePointerMove}
                  onPointerUp={handleStagePointerUp}
                  onPointerCancel={handleStagePointerUp}
                  className={`m-auto relative shrink-0 bg-white shadow-lg rounded-xs select-none ${
                    toolMode === 'draw'
                      ? 'cursor-crosshair touch-none'
                      : toolMode === 'pan'
                        ? 'cursor-grab active:cursor-grabbing touch-none'
                        : 'cursor-default'
                  }`}
                >
                  <canvas ref={pageCanvasRef} className="w-full h-full block pointer-events-none" />

                  {pageRendering && (
                    <div className="absolute inset-0 bg-white/60 flex items-center justify-center pointer-events-none z-10">
                      <RefreshCw className="w-5 h-5 animate-spin text-accent" />
                    </div>
                  )}

                  {/* Draft Box While Drawing */}
                  {draftRect && (
                    <div
                      style={{
                        left: `${draftRect.x * 100}%`,
                        top: `${draftRect.y * 100}%`,
                        width: `${draftRect.w * 100}%`,
                        height: `${draftRect.h * 100}%`,
                      }}
                      className="absolute border-2 border-red-500 bg-red-500/30 pointer-events-none z-30"
                    />
                  )}

                  {/* Placed Redaction Boxes */}
                  {pageBoxes.map((b) => {
                    const isSelected = b.id === selectedId;
                    const textColor = b.fillColor.toLowerCase() === '#ffffff' ? '#000000' : '#ffffff';
                    return (
                      <div
                        key={b.id}
                        style={{
                          left: `${b.x * 100}%`,
                          top: `${b.y * 100}%`,
                          width: `${b.w * 100}%`,
                          height: `${b.h * 100}%`,
                          backgroundColor: b.fillColor,
                        }}
                        onPointerDown={(e) => startBoxEdit(e, b, 'move')}
                        className={`absolute flex items-center justify-center z-20 ${
                          toolMode === 'pan' ? 'pointer-events-none' : 'cursor-move touch-none'
                        } ${
                          isSelected
                            ? 'ring-2 ring-red-500 ring-offset-1'
                            : 'outline outline-1 outline-red-500/80'
                        }`}
                      >
                        {b.label && (
                          <span
                            style={{ color: textColor }}
                            className="text-[10px] sm:text-xs font-bold truncate px-1 pointer-events-none select-none"
                          >
                            {b.label}
                          </span>
                        )}

                        {isSelected && toolMode !== 'pan' && (
                          <>
                            <button
                              type="button"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                commitBoxes((prev) => prev.filter((it) => it.id !== b.id));
                                setSelectedId(null);
                              }}
                              title="Delete box"
                              className="absolute -top-6 right-0 bg-red-600 text-white rounded px-1 py-0.5 shadow cursor-pointer flex items-center gap-0.5 text-[10px] font-bold"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>

                            {(
                              [
                                { h: 'nw', cls: '-top-1.5 -left-1.5 cursor-nwse-resize' },
                                { h: 'ne', cls: '-top-1.5 -right-1.5 cursor-nesw-resize' },
                                { h: 'sw', cls: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
                                { h: 'se', cls: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
                              ] as const
                            ).map((c) => (
                              <div
                                key={c.h}
                                onPointerDown={(e) => startBoxEdit(e, b, 'resize', c.h)}
                                className={`absolute w-3 h-3 rounded-full bg-white border-2 border-red-600 shadow ${c.cls}`}
                              />
                            ))}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Multi-Page Thumbnails */}
              {totalPages > 1 && (
                <div className="flex items-center gap-1.5 px-2 py-1.5 bg-surface border-t border-border overflow-x-auto shrink-0">
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => {
                    const count = boxes.filter((b) => b.pageNum === p).length;
                    const active = p === currentPage;
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => {
                          setCurrentPage(p);
                          setSelectedId(null);
                        }}
                        className={`relative shrink-0 w-10 h-13 rounded-md border overflow-hidden bg-white cursor-pointer ${
                          active ? 'border-accent ring-2 ring-accent/30' : 'border-border hover:border-text-muted'
                        }`}
                        title={`Go to page ${p}`}
                      >
                        {thumbnails[p] ? (
                          <img src={thumbnails[p]} alt={`Page ${p}`} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-[10px] font-bold text-text-muted">{p}</span>
                        )}
                        <span className="absolute bottom-0 inset-x-0 bg-black/60 text-white text-[9px] font-bold text-center">
                          {p}
                        </span>
                        {count > 0 && (
                          <span className="absolute top-0.5 right-0.5 min-w-[14px] h-3.5 px-0.5 rounded-full bg-red-600 text-white text-[9px] font-bold flex items-center justify-center">
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* RIGHT: Compact Controls Sidebar */}
            <aside className="w-full lg:w-[300px] xl:w-[320px] shrink-0 bg-surface border border-border rounded-xl flex flex-col lg:min-h-0 overflow-hidden">
              <div className="grid grid-cols-3 border-b border-border bg-bg-secondary/35 shrink-0">
                {(
                  [
                    { id: 'redact', label: 'Find & Style' },
                    { id: 'marks', label: `Marks (${boxes.length})` },
                    { id: 'export', label: 'Export' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSideTab(t.id)}
                    className={`py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                      sideTab === t.id
                        ? 'border-accent text-accent bg-surface'
                        : 'border-transparent text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-3 settings-scroll-pane text-xs">
                {sideTab === 'redact' && (
                  <>
                    {/* Auto-Find Panel */}
                    <div className="rounded-xl border border-border bg-bg-secondary/30 p-2.5 space-y-2">
                      <div className="font-bold flex items-center justify-between gap-1">
                        <span className="flex items-center gap-1.5">
                          <Search className="w-3.5 h-3.5 text-accent" /> Auto-Find &amp; Redact
                        </span>
                        <select
                          value={searchScope}
                          onChange={(e) => setSearchScope(e.target.value as 'all' | 'current')}
                          className="text-[11px] border border-border rounded px-1 py-0.5 bg-surface font-semibold"
                        >
                          <option value="all">All Pages</option>
                          <option value="current">This Page</option>
                        </select>
                      </div>

                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={searchTerm}
                          onChange={(e) => setSearchTerm(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void autoFindAndRedact('custom');
                          }}
                          placeholder="Keywords (comma separated)..."
                          className="fi flex-1 text-xs"
                        />
                        <button
                          type="button"
                          disabled={scanningText || !searchTerm.trim()}
                          onClick={() => void autoFindAndRedact('custom')}
                          className="btn bp px-2.5 py-1.5 text-[11px] shrink-0 disabled:opacity-45 cursor-pointer"
                        >
                          Find
                        </button>
                      </div>

                      <div className="flex items-center gap-3 text-[11px] text-text-secondary">
                        <label className="inline-flex items-center gap-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={caseSensitive}
                            onChange={(e) => setCaseSensitive(e.target.checked)}
                            className="accent-accent w-3.5 h-3.5"
                          />
                          Match case
                        </label>
                        <label className="inline-flex items-center gap-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={wholeWord}
                            onChange={(e) => setWholeWord(e.target.checked)}
                            className="accent-accent w-3.5 h-3.5"
                          />
                          Whole word
                        </label>
                      </div>

                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {(
                          [
                            { id: 'email', label: 'Emails' },
                            { id: 'phone', label: 'Phones' },
                            { id: 'id', label: 'Aadhaar / Card / SSN' },
                            { id: 'pan', label: 'PAN ID' },
                            { id: 'date', label: 'Dates' },
                            { id: 'url', label: 'URLs' },
                            { id: 'amount', label: 'Amounts' },
                          ] as const
                        ).map((det) => (
                          <button
                            key={det.id}
                            type="button"
                            disabled={scanningText}
                            onClick={() => void autoFindAndRedact(det.id)}
                            className="px-2 py-1 rounded-md border border-border bg-surface hover:border-accent hover:text-accent text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                          >
                            + {det.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Box Style Defaults */}
                    <div className="space-y-2 pt-1 border-t border-border">
                      <div className="font-bold flex items-center gap-1.5">
                        <EyeOff className="w-3.5 h-3.5 text-accent" /> Redaction Box Style
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {FILL_PRESETS.map((opt) => (
                          <button
                            key={opt.hex}
                            type="button"
                            onClick={() => {
                              setDefaultColor(opt.hex);
                              if (selectedBox) {
                                commitBoxes((prev) =>
                                  prev.map((b) => (b.id === selectedBox.id ? { ...b, fillColor: opt.hex } : b))
                                );
                              }
                            }}
                            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                              (selectedBox?.fillColor ?? defaultColor) === opt.hex
                                ? 'border-accent bg-accent/10 text-accent'
                                : 'border-border bg-bg-secondary/40'
                            }`}
                          >
                            <span
                              className="w-3 h-3 rounded-sm border border-slate-400"
                              style={{ backgroundColor: opt.hex }}
                            />
                            {opt.label}
                          </button>
                        ))}
                        <input
                          type="color"
                          value={selectedBox?.fillColor ?? defaultColor}
                          onChange={(e) => {
                            const c = e.target.value;
                            setDefaultColor(c);
                            if (selectedBox) {
                              setBoxes((prev) =>
                                prev.map((b) => (b.id === selectedBox.id ? { ...b, fillColor: c } : b))
                              );
                            }
                          }}
                          title="Custom fill color"
                          className="w-6 h-6 rounded border border-border cursor-pointer p-0"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold block">Optional Stamp Text</label>
                        <input
                          type="text"
                          value={selectedBox ? selectedBox.label : defaultLabel}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDefaultLabel(val);
                            if (selectedBox) {
                              setBoxes((prev) =>
                                prev.map((b) => (b.id === selectedBox.id ? { ...b, label: val } : b))
                              );
                            }
                          }}
                          placeholder="e.g. REDACTED"
                          className="fi w-full text-xs"
                        />
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {STAMP_PRESETS.map((p) => (
                            <button
                              key={p || 'none'}
                              type="button"
                              onClick={() => {
                                setDefaultLabel(p);
                                if (selectedBox) {
                                  commitBoxes((prev) =>
                                    prev.map((b) => (b.id === selectedBox.id ? { ...b, label: p } : b))
                                  );
                                }
                              }}
                              className="px-1.5 py-0.5 rounded border border-border bg-bg-secondary/50 hover:bg-surface text-[10px] font-semibold cursor-pointer"
                            >
                              {p || 'None'}
                            </button>
                          ))}
                        </div>
                      </div>

                      {boxes.length > 0 && (
                        <button
                          type="button"
                          onClick={applyStyleToAll}
                          className="w-full py-1.5 rounded-lg border border-border bg-bg-secondary hover:bg-surface font-semibold text-[11px] cursor-pointer"
                        >
                          Apply Current Style to All {boxes.length} Boxes
                        </button>
                      )}
                    </div>
                  </>
                )}

                {sideTab === 'marks' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between font-bold">
                      <span>Page {currentPage}: {pageBoxCount} | Total: {boxes.length}</span>
                      {boxes.length > 0 && (
                        <div className="flex gap-2 text-[11px]">
                          {pageBoxCount > 0 && (
                            <button
                              type="button"
                              onClick={() => commitBoxes((prev) => prev.filter((b) => b.pageNum !== currentPage))}
                              className="text-amber-600 hover:underline cursor-pointer"
                            >
                              Clear Page
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              commitBoxes(() => []);
                              setSelectedId(null);
                            }}
                            className="text-red-600 hover:underline cursor-pointer"
                          >
                            Clear All
                          </button>
                        </div>
                      )}
                    </div>

                    {boxes.length === 0 ? (
                      <p className="text-[11px] text-text-muted text-center py-6 bg-bg-secondary/25 border border-dashed border-border rounded-xl px-3">
                        No redaction marks yet. Drag on the page in Draw Box mode or use Auto-Find.
                      </p>
                    ) : (
                      <div className="space-y-1 max-h-[360px] overflow-y-auto">
                        {boxes.map((b, idx) => (
                          <div
                            key={b.id}
                            onClick={() => {
                              setCurrentPage(b.pageNum);
                              setSelectedId(b.id);
                              setToolMode('select');
                            }}
                            className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border cursor-pointer ${
                              selectedId === b.id
                                ? 'border-accent bg-accent/10 font-semibold'
                                : 'border-border bg-bg-secondary/20 hover:bg-bg-secondary/50'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-3 h-3 rounded-sm border border-slate-400 shrink-0"
                                style={{ backgroundColor: b.fillColor }}
                              />
                              <span className="truncate">
                                P{b.pageNum} · {b.source ? `"${b.source}"` : b.label || `Box #${idx + 1}`}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                commitBoxes((prev) => prev.filter((it) => it.id !== b.id));
                                if (selectedId === b.id) setSelectedId(null);
                              }}
                              aria-label="Delete box"
                              className="text-text-muted hover:text-red-600 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {sideTab === 'export' && (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-border bg-bg-secondary/35 p-2.5 space-y-1">
                      <div className="flex justify-between">
                        <span className="text-text-muted">Total Redactions</span>
                        <span className="font-bold text-red-600">{boxes.length}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-text-muted">Affected Pages</span>
                        <span className="font-bold">
                          {boxes.length > 0
                            ? Array.from(new Set(boxes.map((b) => b.pageNum)))
                                .sort((a, b) => a - b)
                                .join(', ')
                            : 'None'}
                        </span>
                      </div>
                    </div>

                    <label className="block space-y-1">
                      <span className="font-semibold">Output Filename</span>
                      <input
                        type="text"
                        value={outputName}
                        onChange={(e) => setOutputName(e.target.value)}
                        className="fi w-full text-xs"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="font-semibold">Rasterization Scope</span>
                      <select
                        value={flattenScope}
                        onChange={(e) => setFlattenScope(e.target.value as 'redacted' | 'all')}
                        className="fi w-full text-xs py-1"
                      >
                        <option value="redacted">Redacted Pages Only (Fast &amp; Sharp)</option>
                        <option value="all">Flatten All Pages (Max Security)</option>
                      </select>
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <span className="font-semibold">Quality (DPI)</span>
                        <select
                          value={exportDpi}
                          onChange={(e) => setExportDpi(Number(e.target.value) as 150 | 200 | 300)}
                          className="fi w-full text-xs py-1"
                        >
                          <option value={150}>150 DPI (Small)</option>
                          <option value={200}>200 DPI (Balanced)</option>
                          <option value={300}>300 DPI (Print)</option>
                        </select>
                      </label>
                      <label className="block space-y-1">
                        <span className="font-semibold">Image Format</span>
                        <select
                          value={exportFormat}
                          onChange={(e) => setExportFormat(e.target.value as 'png' | 'jpeg')}
                          className="fi w-full text-xs py-1"
                        >
                          <option value="png">PNG (Lossless)</option>
                          <option value="jpeg">JPEG (Compact)</option>
                        </select>
                      </label>
                    </div>

                    <label className="flex items-start gap-2 p-2.5 rounded-xl border border-border bg-bg-secondary/30 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={stripMeta}
                        onChange={(e) => setStripMeta(e.target.checked)}
                        className="accent-accent w-4 h-4 mt-0.5 shrink-0"
                      />
                      <div>
                        <div className="font-bold">Strip Author, Title &amp; Metadata</div>
                        <div className="text-[11px] text-text-muted">Removes hidden creator/author/keyword fields.</div>
                      </div>
                    </label>

                    <button
                      type="button"
                      disabled={processing || (boxes.length === 0 && flattenScope === 'redacted')}
                      onClick={() => void handlePermanentExport()}
                      className="btn bp w-full py-2.5 gap-2 text-xs disabled:opacity-45 cursor-pointer"
                    >
                      {processing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                      {processing ? statusMsg || 'Flattening PDF...' : 'Apply Permanent Redaction'}
                    </button>

                    <p className="text-[10.5px] text-text-muted text-center">
                      Redacted areas are permanently burned into pixels so hidden text cannot be selected or copied.
                    </p>
                  </div>
                )}
              </div>
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}
