import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileSignature,
  Lock,
  Minus,
  PenTool,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Stamp,
  Trash2,
  Type,
  Undo2,
  Unlock,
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
import SignatureCreatorModal, { type CreatedAssetResult } from './SignatureCreatorModal';
import {
  type ApplyScope,
  type CreatorTab,
  DATE_FORMATS,
  type DateFormatId,
  INK_PRESETS,
  type PlacedItem,
  type SavedSignatureAsset,
} from './types';
import {
  exportSignedPdf,
  formatDateValue,
  getSignatureCaptionLine,
  loadSavedSignatures,
  resolveTargetPages,
  saveSignaturesList,
} from './utils';

function makeId(prefix = 'it'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export default function PdfSignatureStudio() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [pageSizePt, setPageSizePt] = useState<{ w: number; h: number }>({ w: 595, h: 842 });
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});

  // Viewport & Zoom
  const [zoom, setZoom] = useState(1);
  const [stageBox, setStageBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [pageRendering, setPageRendering] = useState(false);

  // Items + Undo/Redo
  const [items, setItems] = useState<PlacedItem[]>([]);
  const [past, setPast] = useState<PlacedItem[][]>([]);
  const [future, setFuture] = useState<PlacedItem[][]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [snapGuide, setSnapGuide] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });

  // Saved library
  const [savedAssets, setSavedAssets] = useState<SavedSignatureAsset[]>(() => loadSavedSignatures());

  // Creator modal
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [creatorTab, setCreatorTab] = useState<CreatorTab>('draw');
  const [creatorAssetKind, setCreatorAssetKind] = useState<'signature' | 'initials' | 'stamp'>('signature');

  // Click-to-place tool mode for quick stamps
  const [placeMode, setPlaceMode] = useState<null | 'text' | 'date' | 'check' | 'cross'>(null);

  // Sidebar tab
  const [sideTab, setSideTab] = useState<'library' | 'inspector' | 'export'>('library');

  // Apply-to-pages helper
  const [applyScope, setApplyScope] = useState<ApplyScope>('all');
  const [rangeInput, setRangeInput] = useState('');

  // Export options
  const [outputName, setOutputName] = useState('');
  const [signerAuthor, setSignerAuthor] = useState('');
  const [addAuditPage, setAddAuditPage] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Password modal
  const [pendingEnc, setPendingEnc] = useState<{ file: File; buf: ArrayBuffer } | null>(null);
  const [unlockErr, setUnlockErr] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const proxyRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const pageCanvasRef = useRef<HTMLCanvasElement>(null);
  const stageViewportRef = useRef<HTMLDivElement>(null);
  const pageWrapRef = useRef<HTMLDivElement>(null);

  const dragRef = useRef<{
    type: 'move' | 'resize' | 'rotate';
    itemId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origWidthPct: number;
    origFontSizePt: number;
    origRotation: number;
    centerPxX: number;
    centerPxY: number;
    startAngle: number;
    cornerSignX: number;
    snapshot: PlacedItem[];
  } | null>(null);

  // Helper to commit history snapshot before mutation
  const commitItems = useCallback((updater: (prev: PlacedItem[]) => PlacedItem[]) => {
    setItems((prev) => {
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
      setFuture((f) => [items, ...f.slice(0, 39)]);
      setItems(previous);
      if (selectedId && !previous.some((it) => it.id === selectedId)) {
        setSelectedId(null);
      }
      return p.slice(0, -1);
    });
  }, [items, selectedId]);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setPast((p) => [...p.slice(-39), items]);
      setItems(next);
      return f.slice(1);
    });
  }, [items]);

  // Destroy PDF proxy on unmount
  useEffect(() => {
    return () => {
      void proxyRef.current?.destroy();
    };
  }, []);

  // Measure viewport box for crisp aspect-fit scaling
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

  const showToast = (msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => {
      setStatusMsg((curr) => (curr === msg ? null : curr));
    }, 2400);
  };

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
      setItems([]);
      setPast([]);
      setFuture([]);
      setSelectedId(null);
      setThumbnails({});
      setZoom(1);
      setSideTab('library');
      setPlaceMode(null);
      setOutputName(`${f.name.replace(/\.pdf$/i, '')}-signed.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open PDF.');
    } finally {
      setPageRendering(false);
    }
  };

  // Render active page at high resolution (sharp on Retina)
  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      const proxy = proxyRef.current;
      if (!proxy || currentPage < 1 || currentPage > totalPages) return;
      setPageRendering(true);
      try {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const { canvas, widthPt, heightPt } = await renderProxyPageToCanvas(proxy, currentPage, 1.6 * dpr);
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
  }, [currentPage, totalPages, file]);

  // Lazy-render thumbnails for multi-page PDFs (up to 30 pages)
  useEffect(() => {
    let cancelled = false;
    const genThumbs = async () => {
      const proxy = proxyRef.current;
      if (!proxy || totalPages <= 1) return;
      const limit = Math.min(totalPages, 30);
      for (let p = 1; p <= limit; p++) {
        if (cancelled) return;
        try {
          const { canvas } = await renderProxyPageToCanvas(proxy, p, 0.22);
          if (cancelled) return;
          const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
          setThumbnails((prev) => (prev[p] ? prev : { ...prev, [p]: dataUrl }));
        } catch {
          // Ignore individual thumbnail failure
        }
      }
    };
    void genThumbs();
    return () => {
      cancelled = true;
    };
  }, [file, totalPages]);

  // Sync page input field
  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  // Fit page neatly inside viewport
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

  const pageScalePtToPx = pageDisplaySize.w / Math.max(1, pageSizePt.w);

  const selectedItem = useMemo(
    () => items.find((it) => it.id === selectedId) ?? null,
    [items, selectedId]
  );

  // Switch inspector tab automatically when selecting an item
  const selectItem = (id: string | null, openInspector = true) => {
    setSelectedId(id);
    if (id && openInspector) {
      setSideTab('inspector');
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    if (!file || creatorOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (inInput) return;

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
      if (e.key === 'Escape') {
        setPlaceMode(null);
        setSelectedId(null);
        return;
      }
      if (!selectedId) return;
      const sel = items.find((it) => it.id === selectedId);
      if (!sel) return;

      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        const dup: PlacedItem = {
          ...sel,
          id: makeId(sel.kind),
          xPct: clamp(sel.xPct + 4, 5, 95),
          yPct: clamp(sel.yPct + 4, 5, 95),
          locked: false,
        };
        commitItems((prev) => [...prev, dup]);
        selectItem(dup.id, true);
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        commitItems((prev) => prev.filter((it) => it.id !== selectedId));
        setSelectedId(null);
        return;
      }

      if (sel.locked) return;
      const step = e.shiftKey ? 2 : 0.5;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        commitItems((prev) => prev.map((it) => (it.id === sel.id ? { ...it, xPct: clamp(it.xPct - step, 2, 98) } : it)));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        commitItems((prev) => prev.map((it) => (it.id === sel.id ? { ...it, xPct: clamp(it.xPct + step, 2, 98) } : it)));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        commitItems((prev) => prev.map((it) => (it.id === sel.id ? { ...it, yPct: clamp(it.yPct - step, 2, 98) } : it)));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        commitItems((prev) => prev.map((it) => (it.id === sel.id ? { ...it, yPct: clamp(it.yPct + step, 2, 98) } : it)));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [file, creatorOpen, selectedId, items, handleUndo, handleRedo, commitItems]);

  const placeAssetOnPage = (asset: {
    kind: 'signature' | 'initials' | 'stamp';
    dataUrl: string;
    width: number;
    height: number;
    label?: string;
  }) => {
    const aspect = asset.height / Math.max(1, asset.width);
    const defaultWidthPct = asset.kind === 'initials' ? 14 : asset.kind === 'stamp' ? 24 : 26;
    const samePageCount = items.filter((it) => it.pageNum === currentPage).length;
    const offset = (samePageCount % 4) * 3;
    const newItem: PlacedItem = {
      id: makeId(asset.kind),
      kind: asset.kind,
      pageNum: currentPage,
      xPct: asset.kind === 'stamp' ? 76 - offset : 70 - offset,
      yPct: asset.kind === 'stamp' ? 72 - offset : 82 - offset,
      widthPct: defaultWidthPct,
      aspect,
      rotation: asset.kind === 'stamp' ? -6 : 0,
      opacity: asset.kind === 'stamp' ? 0.9 : 1,
      dataUrl: asset.dataUrl,
      caption: '',
      includeDateUnder: false,
      dateFormat: 'DD/MM/YYYY',
      showLine: false,
      locked: false,
    };
    commitItems((prev) => [...prev, newItem]);
    selectItem(newItem.id, true);
    showToast(`${asset.kind.charAt(0).toUpperCase() + asset.kind.slice(1)} added — drag to move`);
  };

  const handleCreatorApply = (res: CreatedAssetResult) => {
    if (res.saveToLibrary) {
      const saved: SavedSignatureAsset = {
        id: makeId('lib'),
        label: res.label,
        kind: res.kind,
        dataUrl: res.dataUrl,
        width: res.width,
        height: res.height,
        createdAt: Date.now(),
      };
      setSavedAssets((prev) => {
        const next = [saved, ...prev.slice(0, 19)];
        saveSignaturesList(next);
        return next;
      });
    }
    placeAssetOnPage(res);
    setCreatorOpen(false);
  };

  const addQuickItemAt = (
    kind: 'text' | 'date' | 'check' | 'cross',
    xPct = 50,
    yPct = 78
  ) => {
    const newItem: PlacedItem = {
      id: makeId(kind),
      kind,
      pageNum: currentPage,
      xPct: clamp(xPct, 6, 94),
      yPct: clamp(yPct, 5, 95),
      widthPct: 20,
      aspect: 0.3,
      rotation: 0,
      opacity: 1,
      text: kind === 'text' ? 'Your Text' : kind === 'date' ? undefined : undefined,
      dateFormat: 'DD/MM/YYYY',
      fontSizePt: kind === 'check' ? 22 : kind === 'cross' ? 20 : 13,
      color: kind === 'check' ? '#047857' : kind === 'cross' ? '#dc2626' : '#0f172a',
      bold: kind === 'text',
      locked: false,
    };
    commitItems((prev) => [...prev, newItem]);
    selectItem(newItem.id, true);
    setPlaceMode(null);
  };

  const updateSelected = (patch: Partial<PlacedItem>, pushHistory = false) => {
    if (!selectedId) return;
    if (pushHistory) {
      commitItems((prev) => prev.map((it) => (it.id === selectedId ? { ...it, ...patch } : it)));
    } else {
      setItems((prev) => prev.map((it) => (it.id === selectedId ? { ...it, ...patch } : it)));
    }
  };

  const handleDuplicateSelected = () => {
    if (!selectedItem) return;
    const dup: PlacedItem = {
      ...selectedItem,
      id: makeId(selectedItem.kind),
      xPct: clamp(selectedItem.xPct + 4, 5, 95),
      yPct: clamp(selectedItem.yPct + 4, 5, 95),
      locked: false,
    };
    commitItems((prev) => [...prev, dup]);
    selectItem(dup.id, true);
    showToast('Duplicated item');
  };

  const handleDeleteItem = (id: string) => {
    commitItems((prev) => prev.filter((it) => it.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  const handleApplyToPages = () => {
    if (!selectedItem) return;
    const targetPages = resolveTargetPages(applyScope, currentPage, totalPages, rangeInput);
    const others = targetPages.filter((p) => p !== selectedItem.pageNum);
    if (others.length === 0) {
      showToast('Already on selected page(s)');
      return;
    }
    const copies: PlacedItem[] = others.map((pageNum) => ({
      ...selectedItem,
      id: makeId(selectedItem.kind),
      pageNum,
    }));
    commitItems((prev) => [...prev, ...copies]);
    showToast(`Copied to ${others.length} page${others.length > 1 ? 's' : ''}`);
  };

  const handleExport = async () => {
    if (!pdfBytes || !file) return;
    if (items.length === 0) {
      setError('Add at least one signature, stamp, date, or text item before downloading.');
      return;
    }
    setProcessing(true);
    setError(null);
    try {
      const signedBytes = await exportSignedPdf({
        pdfBytes,
        items,
        fileName: file.name,
        signerAuthor,
        addAuditPage,
      });
      const finalName = (outputName.trim() || `${file.name.replace(/\.pdf$/i, '')}-signed.pdf`).replace(
        /(\.pdf)?$/i,
        '.pdf'
      );
      downloadBytesAsFile(signedBytes, finalName);
      showToast('Signed PDF downloaded!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export signed PDF.');
    } finally {
      setProcessing(false);
    }
  };

  // Global pointer listeners for smooth drag / resize / rotate
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const d = dragRef.current;
      const wrap = pageWrapRef.current;
      if (!d || !wrap) return;
      const rect = wrap.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      if (d.type === 'move') {
        const dxPct = ((e.clientX - d.startX) / rect.width) * 100;
        const dyPct = ((e.clientY - d.startY) / rect.height) * 100;
        let nx = clamp(d.origX + dxPct, 2, 98);
        let ny = clamp(d.origY + dyPct, 2, 98);
        const snapX = Math.abs(nx - 50) < 1.3;
        const snapY = Math.abs(ny - 50) < 1.3;
        if (snapX) nx = 50;
        if (snapY) ny = 50;
        setSnapGuide({ x: snapX, y: snapY });
        setItems((prev) => prev.map((it) => (it.id === d.itemId ? { ...it, xPct: nx, yPct: ny } : it)));
        return;
      }

      if (d.type === 'resize') {
        const dxPx = (e.clientX - d.startX) * d.cornerSignX;
        const item = items.find((it) => it.id === d.itemId);
        if (!item) return;
        if (item.kind === 'signature' || item.kind === 'initials' || item.kind === 'stamp') {
          const deltaPct = (dxPx * 2 / rect.width) * 100;
          const nextW = clamp(d.origWidthPct + deltaPct, 5, 85);
          setItems((prev) => prev.map((it) => (it.id === d.itemId ? { ...it, widthPct: nextW } : it)));
        } else {
          const deltaPt = dxPx * 0.25;
          const nextFont = clamp(d.origFontSizePt + deltaPt, 8, 64);
          setItems((prev) => prev.map((it) => (it.id === d.itemId ? { ...it, fontSizePt: nextFont } : it)));
        }
        return;
      }

      if (d.type === 'rotate') {
        const curAngle = (Math.atan2(e.clientY - d.centerPxY, e.clientX - d.centerPxX) * 180) / Math.PI;
        let nextRot = d.origRotation + (curAngle - d.startAngle);
        // Gentle snap to 0, 90, -90
        if (Math.abs(nextRot) < 3) nextRot = 0;
        else if (Math.abs(nextRot - 90) < 3) nextRot = 90;
        else if (Math.abs(nextRot + 90) < 3) nextRot = -90;
        setItems((prev) =>
          prev.map((it) => (it.id === d.itemId ? { ...it, rotation: Math.round(nextRot) } : it))
        );
      }
    };

    const onPointerUp = () => {
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = null;
      setSnapGuide({ x: false, y: false });
      setPast((p) => [...p.slice(-39), d.snapshot]);
      setFuture([]);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [items]);

  const startItemDrag = (
    e: React.PointerEvent,
    item: PlacedItem,
    type: 'move' | 'resize' | 'rotate',
    cornerSignX = 1
  ) => {
    e.stopPropagation();
    selectItem(item.id, false);
    if (item.locked) return;
    const wrap = pageWrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const centerPxX = rect.left + (item.xPct / 100) * rect.width;
    const centerPxY = rect.top + (item.yPct / 100) * rect.height;
    const startAngle = (Math.atan2(e.clientY - centerPxY, e.clientX - centerPxX) * 180) / Math.PI;

    dragRef.current = {
      type,
      itemId: item.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: item.xPct,
      origY: item.yPct,
      origWidthPct: item.widthPct,
      origFontSizePt: item.fontSizePt ?? 13,
      origRotation: item.rotation,
      centerPxX,
      centerPxY,
      startAngle,
      cornerSignX,
      snapshot: items,
    };
  };

  const handlePageBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (placeMode && pageWrapRef.current) {
      const rect = pageWrapRef.current.getBoundingClientRect();
      const xPct = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
      const yPct = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
      addQuickItemAt(placeMode, xPct, yPct);
      return;
    }
    setSelectedId(null);
  };

  const openCreator = (kind: 'signature' | 'initials' | 'stamp', tab: CreatorTab) => {
    setCreatorAssetKind(kind);
    setCreatorTab(tab);
    setCreatorOpen(true);
  };

  const deleteSavedAsset = (id: string) => {
    setSavedAssets((prev) => {
      const next = prev.filter((it) => it.id !== id);
      saveSignaturesList(next);
      return next;
    });
  };

  const pageItems = items.filter((it) => it.pageNum === currentPage);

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

      <SignatureCreatorModal
        open={creatorOpen}
        initialTab={creatorTab}
        assetKind={creatorAssetKind}
        onClose={() => setCreatorOpen(false)}
        onApply={handleCreatorApply}
      />

      {!file ? (
        <div className="py-2 sm:py-4 space-y-4">
          <PdfDropZone
            title="Select or Drop a PDF to Sign"
            subtitle="Draw, type in script fonts, upload transparent signatures, add initials, official stamps, dates, text & checkmarks across multiple pages — 100% private in your browser."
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
              { icon: PenTool, title: 'Draw & Type', desc: 'Smooth ink + 8 script fonts' },
              { icon: Stamp, title: 'Rubber Stamps', desc: 'Approved, Paid, Round seals' },
              { icon: Calendar, title: 'Dates & Check', desc: 'Text, checkmarks & initials' },
              { icon: ShieldCheck, title: 'Multi-Page & Audit', desc: 'Copy across pages + SHA-256' },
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
        <div className="flex flex-col gap-2 lg:flex-1 lg:min-h-0">
          {/* Compact Top Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 bg-bg-secondary/50 border border-border rounded-xl px-2 py-1.5 shrink-0">
            {/* Quick-Add Buttons */}
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => openCreator('signature', 'draw')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-[11px] font-bold cursor-pointer"
              >
                <PenTool className="w-3.5 h-3.5" /> Signature
              </button>
              <button
                type="button"
                onClick={() => openCreator('initials', 'type')}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-border bg-surface hover:bg-bg-secondary text-text-primary text-[11px] font-semibold cursor-pointer"
              >
                <FileSignature className="w-3.5 h-3.5 text-accent" /> Initials
              </button>
              <button
                type="button"
                onClick={() => openCreator('stamp', 'stamp')}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-border bg-surface hover:bg-bg-secondary text-text-primary text-[11px] font-semibold cursor-pointer"
              >
                <Stamp className="w-3.5 h-3.5 text-emerald-600" /> Stamp
              </button>
              <button
                type="button"
                onClick={() => setPlaceMode((m) => (m === 'date' ? null : 'date'))}
                className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                  placeMode === 'date'
                    ? 'border-accent bg-accent/10 text-accent'
                    : 'border-border bg-surface hover:bg-bg-secondary text-text-primary'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" /> Date
              </button>
              <button
                type="button"
                onClick={() => setPlaceMode((m) => (m === 'text' ? null : 'text'))}
                className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                  placeMode === 'text'
                    ? 'border-accent bg-accent/10 text-accent'
                    : 'border-border bg-surface hover:bg-bg-secondary text-text-primary'
                }`}
              >
                <Type className="w-3.5 h-3.5" /> Text
              </button>
              <button
                type="button"
                onClick={() => setPlaceMode((m) => (m === 'check' ? null : 'check'))}
                title="Add checkmark"
                className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                  placeMode === 'check'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                    : 'border-border bg-surface hover:bg-bg-secondary text-emerald-700'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPlaceMode((m) => (m === 'cross' ? null : 'cross'))}
                title="Add cross mark"
                className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                  placeMode === 'cross'
                    ? 'border-red-600 bg-red-50 text-red-700'
                    : 'border-border bg-surface hover:bg-bg-secondary text-red-600'
                }`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Right controls: Undo/Redo, New, Download */}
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
                  setItems([]);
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
                disabled={processing || items.length === 0}
                onClick={() => void handleExport()}
                className="btn bp px-3 py-1.5 text-[11px] gap-1.5 disabled:opacity-45 cursor-pointer"
              >
                {processing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                <span>{processing ? 'Saving...' : `Download (${items.length})`}</span>
              </button>
            </div>
          </div>

          {/* Click-to-place hint banner */}
          {placeMode && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1 text-xs font-semibold text-accent shrink-0">
              <span>Click anywhere on the PDF page below to place {placeMode.toUpperCase()}.</span>
              <button
                type="button"
                onClick={() => setPlaceMode(null)}
                className="text-xs underline cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}

          {statusMsg && !placeMode && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 shrink-0">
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
            {/* LEFT: Interactive PDF Preview Stage */}
            <div className="flex-1 min-w-0 flex flex-col bg-bg-secondary/60 border border-border rounded-xl overflow-hidden lg:min-h-0">
              {/* Page Nav + Zoom Strip */}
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

                <span className="hidden sm:inline text-[11px] text-text-muted truncate max-w-[180px]" title={file.name}>
                  {file.name}
                </span>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => clamp(Number((z - 0.25).toFixed(2)), 0.5, 2.5))}
                    className="p-1 rounded-md border border-border bg-bg-secondary cursor-pointer"
                    aria-label="Zoom out"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    className="px-1.5 py-0.5 rounded-md text-[11px] font-bold hover:bg-bg-secondary cursor-pointer min-w-[42px]"
                    title="Reset zoom to fit"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => clamp(Number((z + 0.25).toFixed(2)), 0.5, 2.5))}
                    className="p-1 rounded-md border border-border bg-bg-secondary cursor-pointer"
                    aria-label="Zoom in"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Scrollable Interactive Canvas Viewport */}
              <div
                ref={stageViewportRef}
                className="flex-1 min-h-[380px] max-h-[64dvh] lg:max-h-none lg:min-h-0 overflow-auto flex p-3 relative"
                onClick={(e) => {
                  if (e.target === e.currentTarget) setSelectedId(null);
                }}
              >
                <div
                  ref={pageWrapRef}
                  onClick={handlePageBackdropClick}
                  style={{
                    width: `${pageDisplaySize.w}px`,
                    height: `${pageDisplaySize.h}px`,
                  }}
                  className={`m-auto relative shrink-0 bg-white shadow-lg rounded-xs select-none ${
                    placeMode ? 'cursor-crosshair' : 'cursor-default'
                  }`}
                >
                  <canvas
                    ref={pageCanvasRef}
                    className="w-full h-full block pointer-events-none"
                  />

                  {pageRendering && (
                    <div className="absolute inset-0 bg-white/60 flex items-center justify-center pointer-events-none">
                      <RefreshCw className="w-5 h-5 animate-spin text-accent" />
                    </div>
                  )}

                  {/* Center snap guides */}
                  {snapGuide.x && (
                    <div className="absolute top-0 bottom-0 left-1/2 -translate-x-px w-0.5 border-l border-dashed border-accent pointer-events-none z-10" />
                  )}
                  {snapGuide.y && (
                    <div className="absolute left-0 right-0 top-1/2 -translate-y-px h-0.5 border-t border-dashed border-accent pointer-events-none z-10" />
                  )}

                  {/* Interactive Overlay Items */}
                  {pageItems.map((item) => {
                    const isSelected = item.id === selectedId;
                    const isImg =
                      item.kind === 'signature' || item.kind === 'initials' || item.kind === 'stamp';
                    const captionLine = isImg ? getSignatureCaptionLine(item) : '';
                    const imgWidthPx = (pageDisplaySize.w * item.widthPct) / 100;
                    const imgHeightPx = imgWidthPx * (item.aspect || 0.35);
                    const fontPx = Math.max(8, (item.fontSizePt ?? 13) * pageScalePtToPx);

                    return (
                      <div
                        key={item.id}
                        style={{
                          left: `${item.xPct}%`,
                          top: `${item.yPct}%`,
                          transform: `translate(-50%, -50%) rotate(${item.rotation}deg)`,
                          opacity: item.opacity ?? 1,
                          zIndex: isSelected ? 30 : 20,
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          selectItem(item.id, true);
                        }}
                        onPointerDown={(e) => startItemDrag(e, item, 'move')}
                        className={`absolute touch-none group ${
                          item.locked ? 'cursor-not-allowed' : 'cursor-move'
                        } ${
                          isSelected
                            ? 'ring-2 ring-accent ring-offset-2 ring-offset-transparent rounded-xs'
                            : 'hover:ring-1 hover:ring-accent/50 rounded-xs'
                        }`}
                      >
                        {isImg && item.dataUrl && (
                          <div
                            style={{ width: `${imgWidthPx}px` }}
                            className="flex flex-col items-center pointer-events-none"
                          >
                            <img
                              src={item.dataUrl}
                              alt={item.kind}
                              draggable={false}
                              style={{
                                width: `${imgWidthPx}px`,
                                height: `${imgHeightPx}px`,
                              }}
                              className="block object-contain"
                            />
                            {item.showLine && (
                              <div className="w-[104%] border-b border-slate-600 mt-1" />
                            )}
                            {captionLine && (
                              <span
                                style={{
                                  fontSize: `${Math.max(8, Math.min(13, pageDisplaySize.w * 0.0155))}px`,
                                }}
                                className="text-slate-700 font-medium whitespace-nowrap leading-tight mt-0.5"
                              >
                                {captionLine}
                              </span>
                            )}
                          </div>
                        )}

                        {item.kind === 'check' && (
                          <svg
                            width={fontPx * 1.15}
                            height={fontPx * 1.15}
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke={item.color || '#047857'}
                            strokeWidth={3.2}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="pointer-events-none block"
                          >
                            <polyline points="4 12.5 9.5 18 20 6.5" />
                          </svg>
                        )}

                        {item.kind === 'cross' && (
                          <svg
                            width={fontPx * 1.05}
                            height={fontPx * 1.05}
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke={item.color || '#dc2626'}
                            strokeWidth={3.2}
                            strokeLinecap="round"
                            className="pointer-events-none block"
                          >
                            <line x1="5" y1="5" x2="19" y2="19" />
                            <line x1="19" y1="5" x2="5" y2="19" />
                          </svg>
                        )}

                        {(item.kind === 'text' || item.kind === 'date') && (
                          <span
                            style={{
                              fontSize: `${fontPx}px`,
                              color: item.color || '#0f172a',
                              fontWeight: item.bold ? 700 : 400,
                              fontFamily: 'Helvetica, Arial, sans-serif',
                            }}
                            className="whitespace-nowrap px-0.5 leading-none block pointer-events-none"
                          >
                            {item.kind === 'date'
                              ? formatDateValue(new Date(), item.dateFormat ?? 'DD/MM/YYYY')
                              : item.text || 'Text'}
                          </span>
                        )}

                        {/* Selection Handles */}
                        {isSelected && !item.locked && (
                          <>
                            {/* Inline Floating Quick Actions */}
                            <div
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => e.stopPropagation()}
                              className="absolute -top-9 left-1/2 -translate-x-1/2 flex items-center gap-0.5 bg-slate-900 text-white rounded-lg px-1 py-0.5 shadow-lg whitespace-nowrap"
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDuplicateSelected();
                                }}
                                title="Duplicate"
                                className="p-1 hover:bg-white/20 rounded cursor-pointer"
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  updateSelected({ locked: true }, true);
                                }}
                                title="Lock position"
                                className="p-1 hover:bg-white/20 rounded cursor-pointer"
                              >
                                <Lock className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteItem(item.id);
                                }}
                                title="Delete"
                                className="p-1 hover:bg-red-500 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>

                            {/* Corner Resize Handles */}
                            <div
                              onPointerDown={(e) => startItemDrag(e, item, 'resize', -1)}
                              className="absolute -top-1.5 -left-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-accent shadow cursor-nwse-resize"
                            />
                            <div
                              onPointerDown={(e) => startItemDrag(e, item, 'resize', 1)}
                              className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-accent shadow cursor-nesw-resize"
                            />
                            <div
                              onPointerDown={(e) => startItemDrag(e, item, 'resize', -1)}
                              className="absolute -bottom-1.5 -left-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-accent shadow cursor-nesw-resize"
                            />
                            <div
                              onPointerDown={(e) => startItemDrag(e, item, 'resize', 1)}
                              className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-white border-2 border-accent shadow cursor-nwse-resize"
                            />

                            {/* Bottom Rotation Knob */}
                            <div
                              onPointerDown={(e) => startItemDrag(e, item, 'rotate')}
                              title="Drag to rotate"
                              className="absolute -bottom-7 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-accent text-white flex items-center justify-center shadow cursor-grab active:cursor-grabbing"
                            >
                              <RotateCcw className="w-3 h-3" />
                            </div>
                          </>
                        )}

                        {isSelected && item.locked && (
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              updateSelected({ locked: false }, true);
                            }}
                            className="absolute -top-8 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 bg-slate-900 text-white text-[10px] font-bold px-2 py-0.5 rounded-lg shadow cursor-pointer"
                          >
                            <Unlock className="w-3 h-3" /> Unlock
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Compact Multi-Page Thumbnail Strip */}
              {totalPages > 1 && (
                <div className="flex items-center gap-1.5 px-2 py-1.5 bg-surface border-t border-border overflow-x-auto shrink-0">
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => {
                    const count = items.filter((it) => it.pageNum === p).length;
                    const active = p === currentPage;
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => {
                          setCurrentPage(p);
                          setSelectedId(null);
                        }}
                        className={`relative shrink-0 w-10 h-13 rounded-md border overflow-hidden bg-white transition-all cursor-pointer ${
                          active ? 'border-accent ring-2 ring-accent/30' : 'border-border hover:border-text-muted'
                        }`}
                        title={`Go to page ${p}`}
                      >
                        {thumbnails[p] ? (
                          <img src={thumbnails[p]} alt={`Page ${p}`} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-[10px] font-bold text-text-muted">{p}</span>
                        )}
                        <span className="absolute bottom-0 inset-x-0 bg-black/60 text-white text-[9px] font-bold leading-tight text-center">
                          {p}
                        </span>
                        {count > 0 && (
                          <span className="absolute top-0.5 right-0.5 min-w-[14px] h-3.5 px-0.5 rounded-full bg-accent text-white text-[9px] font-bold flex items-center justify-center">
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* RIGHT: Compact Library / Inspector / Export Panel */}
            <aside className="w-full lg:w-[295px] xl:w-[315px] shrink-0 bg-surface border border-border rounded-xl flex flex-col lg:sticky lg:top-[4.75rem] lg:max-h-[calc(100dvh-5.5rem)] lg:min-h-0 overflow-hidden">
              {/* Tabs */}
              <div className="grid grid-cols-3 border-b border-border bg-bg-secondary/35 shrink-0">
                {(
                  [
                    { id: 'library', label: 'Library' },
                    { id: 'inspector', label: 'Edit Item' },
                    { id: 'export', label: `Export (${items.length})` },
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

              <div className="flex-1 min-h-0 overflow-y-auto p-3 pb-8 space-y-3 custom-scrollbar">
                {/* LIBRARY TAB */}
                {sideTab === 'library' && (
                  <>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => openCreator('signature', 'draw')}
                        className="p-2 rounded-xl border border-border bg-bg-secondary/35 hover:border-accent text-xs font-bold flex flex-col items-center gap-1 cursor-pointer"
                      >
                        <PenTool className="w-4 h-4 text-accent" />
                        Draw Signature
                      </button>
                      <button
                        type="button"
                        onClick={() => openCreator('signature', 'type')}
                        className="p-2 rounded-xl border border-border bg-bg-secondary/35 hover:border-accent text-xs font-bold flex flex-col items-center gap-1 cursor-pointer"
                      >
                        <Type className="w-4 h-4 text-accent" />
                        Type Script
                      </button>
                      <button
                        type="button"
                        onClick={() => openCreator('signature', 'upload')}
                        className="p-2 rounded-xl border border-border bg-bg-secondary/35 hover:border-accent text-xs font-bold flex flex-col items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-4 h-4 text-accent" />
                        Upload Image
                      </button>
                      <button
                        type="button"
                        onClick={() => openCreator('stamp', 'stamp')}
                        className="p-2 rounded-xl border border-border bg-bg-secondary/35 hover:border-accent text-xs font-bold flex flex-col items-center gap-1 cursor-pointer"
                      >
                        <Stamp className="w-4 h-4 text-emerald-600" />
                        Create Stamp
                      </button>
                    </div>

                    {/* Saved Signatures */}
                    <div className="space-y-1.5 pt-1 border-t border-border">
                      <div className="flex items-center justify-between text-xs font-bold text-text-primary">
                        <span>Saved Signatures & Stamps</span>
                        <span className="text-[11px] text-text-muted">{savedAssets.length}</span>
                      </div>

                      {savedAssets.length === 0 ? (
                        <p className="text-[11px] text-text-muted bg-bg-secondary/30 border border-dashed border-border rounded-xl p-3 text-center">
                          Your created signatures, initials, and stamps will be saved here for 1-click reuse.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {savedAssets.map((asset) => (
                            <div
                              key={asset.id}
                              className="flex items-center gap-2 p-1.5 rounded-xl border border-border bg-bg-secondary/20 hover:border-accent group"
                            >
                              <button
                                type="button"
                                onClick={() => placeAssetOnPage(asset)}
                                className="flex-1 flex items-center gap-2 min-w-0 cursor-pointer text-left"
                                title="Click to place on current page"
                              >
                                <div className="w-16 h-9 rounded-lg bg-white border border-border/70 flex items-center justify-center p-1 shrink-0">
                                  <img
                                    src={asset.dataUrl}
                                    alt={asset.label}
                                    className="max-w-full max-h-full object-contain"
                                  />
                                </div>
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold truncate">{asset.label}</div>
                                  <div className="text-[10px] uppercase text-text-muted">{asset.kind}</div>
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteSavedAsset(asset.id)}
                                aria-label={`Delete saved ${asset.label}`}
                                className="p-1 text-text-muted hover:text-red-600 cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Quick Elements */}
                    <div className="space-y-1.5 pt-1 border-t border-border">
                      <div className="text-xs font-bold">Quick Form Marks</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => addQuickItemAt('date', 70, 88)}
                          className="px-2 py-1.5 rounded-lg border border-border bg-surface hover:bg-bg-secondary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Calendar className="w-3.5 h-3.5 text-accent" /> Today&apos;s Date
                        </button>
                        <button
                          type="button"
                          onClick={() => addQuickItemAt('text', 50, 72)}
                          className="px-2 py-1.5 rounded-lg border border-border bg-surface hover:bg-bg-secondary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Type className="w-3.5 h-3.5 text-accent" /> Custom Text
                        </button>
                        <button
                          type="button"
                          onClick={() => addQuickItemAt('check', 20, 50)}
                          className="px-2 py-1.5 rounded-lg border border-border bg-surface hover:bg-bg-secondary text-xs font-semibold inline-flex items-center gap-1.5 text-emerald-700 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" /> Checkmark
                        </button>
                        <button
                          type="button"
                          onClick={() => addQuickItemAt('cross', 20, 56)}
                          className="px-2 py-1.5 rounded-lg border border-border bg-surface hover:bg-bg-secondary text-xs font-semibold inline-flex items-center gap-1.5 text-red-600 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" /> Cross Mark
                        </button>
                      </div>
                    </div>

                    {/* Items placed list */}
                    {items.length > 0 && (
                      <div className="space-y-1.5 pt-1 border-t border-border">
                        <div className="text-xs font-bold">Placed Items ({items.length})</div>
                        <div className="space-y-1 max-h-40 overflow-y-auto">
                          {items.map((it) => (
                            <div
                              key={it.id}
                              onClick={() => {
                                setCurrentPage(it.pageNum);
                                selectItem(it.id, true);
                              }}
                              className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border text-xs cursor-pointer ${
                                selectedId === it.id
                                  ? 'border-accent bg-accent/10 text-accent font-semibold'
                                  : 'border-border bg-bg-secondary/20 hover:bg-bg-secondary/50'
                              }`}
                            >
                              <span className="truncate capitalize">
                                P{it.pageNum} · {it.kind}
                                {it.kind === 'text' && it.text ? `: ${it.text.slice(0, 12)}` : ''}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteItem(it.id);
                                }}
                                className="text-text-muted hover:text-red-600 cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}

                {/* INSPECTOR TAB */}
                {sideTab === 'inspector' && (
                  <>
                    {!selectedItem ? (
                      <p className="text-xs text-text-muted text-center py-6 bg-bg-secondary/25 border border-dashed border-border rounded-xl px-3">
                        Click any signature, stamp, text, or mark on the PDF page to resize, rotate, style, or copy it across pages.
                      </p>
                    ) : (
                      <div className="space-y-3 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-bold capitalize text-sm">
                            {selectedItem.kind} (Page {selectedItem.pageNum})
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={handleDuplicateSelected}
                              title="Duplicate"
                              className="p-1.5 rounded-lg border border-border bg-bg-secondary hover:bg-surface cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => updateSelected({ locked: !selectedItem.locked }, true)}
                              title={selectedItem.locked ? 'Unlock' : 'Lock'}
                              className="p-1.5 rounded-lg border border-border bg-bg-secondary hover:bg-surface cursor-pointer"
                            >
                              {selectedItem.locked ? (
                                <Unlock className="w-3.5 h-3.5" />
                              ) : (
                                <Lock className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(selectedItem.id)}
                              title="Delete"
                              className="p-1.5 rounded-lg border border-border bg-bg-secondary hover:bg-red-50 text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Image Item Specific Controls */}
                        {(selectedItem.kind === 'signature' ||
                          selectedItem.kind === 'initials' ||
                          selectedItem.kind === 'stamp') && (
                          <>
                            <div className="space-y-1">
                              <div className="flex justify-between font-semibold">
                                <span>Width</span>
                                <span>{Math.round(selectedItem.widthPct)}%</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateSelected({ widthPct: clamp(selectedItem.widthPct - 2, 5, 85) }, true)
                                  }
                                  className="p-1 rounded border border-border bg-bg-secondary cursor-pointer"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <input
                                  type="range"
                                  min={5}
                                  max={85}
                                  value={selectedItem.widthPct}
                                  onChange={(e) => updateSelected({ widthPct: Number(e.target.value) })}
                                  className="flex-1 accent-accent"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateSelected({ widthPct: clamp(selectedItem.widthPct + 2, 5, 85) }, true)
                                  }
                                  className="p-1 rounded border border-border bg-bg-secondary cursor-pointer"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>
                            </div>

                            <label className="block space-y-1">
                              <span className="font-semibold">Signer Name / Title (Below)</span>
                              <input
                                type="text"
                                value={selectedItem.caption || ''}
                                onChange={(e) => updateSelected({ caption: e.target.value })}
                                placeholder="e.g. Authorized Signatory"
                                className="fi w-full text-xs"
                              />
                            </label>

                            <label className="flex items-center justify-between font-semibold cursor-pointer">
                              <span>Show Baseline Under Signature</span>
                              <input
                                type="checkbox"
                                checked={Boolean(selectedItem.showLine)}
                                onChange={(e) => updateSelected({ showLine: e.target.checked }, true)}
                                className="accent-accent w-4 h-4"
                              />
                            </label>

                            <label className="flex items-center justify-between font-semibold cursor-pointer">
                              <span>Include Date Below</span>
                              <input
                                type="checkbox"
                                checked={Boolean(selectedItem.includeDateUnder)}
                                onChange={(e) => updateSelected({ includeDateUnder: e.target.checked }, true)}
                                className="accent-accent w-4 h-4"
                              />
                            </label>

                            {selectedItem.includeDateUnder && (
                              <select
                                value={selectedItem.dateFormat || 'DD/MM/YYYY'}
                                onChange={(e) =>
                                  updateSelected({ dateFormat: e.target.value as DateFormatId }, true)
                                }
                                className="fi w-full text-xs py-1"
                              >
                                {DATE_FORMATS.map((f) => (
                                  <option key={f.id} value={f.id}>
                                    {f.label} ({f.example})
                                  </option>
                                ))}
                              </select>
                            )}
                          </>
                        )}

                        {/* Text / Date Specific Controls */}
                        {selectedItem.kind === 'text' && (
                          <label className="block space-y-1">
                            <span className="font-semibold">Text Content</span>
                            <input
                              type="text"
                              value={selectedItem.text || ''}
                              onChange={(e) => updateSelected({ text: e.target.value })}
                              className="fi w-full text-xs"
                            />
                          </label>
                        )}

                        {selectedItem.kind === 'date' && (
                          <label className="block space-y-1">
                            <span className="font-semibold">Date Format</span>
                            <select
                              value={selectedItem.dateFormat || 'DD/MM/YYYY'}
                              onChange={(e) =>
                                updateSelected({ dateFormat: e.target.value as DateFormatId }, true)
                              }
                              className="fi w-full text-xs py-1"
                            >
                              {DATE_FORMATS.map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.label} ({f.example})
                                </option>
                              ))}
                            </select>
                          </label>
                        )}

                        {(selectedItem.kind === 'text' ||
                          selectedItem.kind === 'date' ||
                          selectedItem.kind === 'check' ||
                          selectedItem.kind === 'cross') && (
                          <>
                            <label className="block space-y-1">
                              <div className="flex justify-between font-semibold">
                                <span>Size</span>
                                <span>{Math.round(selectedItem.fontSizePt ?? 13)} pt</span>
                              </div>
                              <input
                                type="range"
                                min={8}
                                max={48}
                                value={selectedItem.fontSizePt ?? 13}
                                onChange={(e) => updateSelected({ fontSizePt: Number(e.target.value) })}
                                className="w-full accent-accent"
                              />
                            </label>

                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1">
                                {INK_PRESETS.map((c) => (
                                  <button
                                    key={c.hex}
                                    type="button"
                                    onClick={() => updateSelected({ color: c.hex }, true)}
                                    style={{ backgroundColor: c.hex }}
                                    className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                                      selectedItem.color === c.hex
                                        ? 'border-accent scale-110'
                                        : 'border-white shadow-xs'
                                    }`}
                                  />
                                ))}
                                <input
                                  type="color"
                                  value={selectedItem.color || '#0f172a'}
                                  onChange={(e) => updateSelected({ color: e.target.value })}
                                  className="w-5 h-5 rounded border border-border cursor-pointer p-0"
                                />
                              </div>

                              {(selectedItem.kind === 'text' || selectedItem.kind === 'date') && (
                                <label className="inline-flex items-center gap-1 font-semibold cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(selectedItem.bold)}
                                    onChange={(e) => updateSelected({ bold: e.target.checked }, true)}
                                    className="accent-accent w-3.5 h-3.5"
                                  />
                                  Bold
                                </label>
                              )}
                            </div>
                          </>
                        )}

                        {/* Rotation & Opacity */}
                        <label className="block space-y-1">
                          <div className="flex justify-between font-semibold">
                            <span>Rotation</span>
                            <button
                              type="button"
                              onClick={() => updateSelected({ rotation: 0 }, true)}
                              className="text-accent hover:underline cursor-pointer"
                            >
                              {selectedItem.rotation}° (Reset)
                            </button>
                          </div>
                          <input
                            type="range"
                            min={-45}
                            max={45}
                            value={selectedItem.rotation}
                            onChange={(e) => updateSelected({ rotation: Number(e.target.value) })}
                            className="w-full accent-accent"
                          />
                        </label>

                        <label className="block space-y-1">
                          <div className="flex justify-between font-semibold">
                            <span>Opacity</span>
                            <span>{Math.round((selectedItem.opacity ?? 1) * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min={20}
                            max={100}
                            value={Math.round((selectedItem.opacity ?? 1) * 100)}
                            onChange={(e) => updateSelected({ opacity: Number(e.target.value) / 100 })}
                            className="w-full accent-accent"
                          />
                        </label>

                        {/* Quick Alignment */}
                        <div className="space-y-1 pt-1 border-t border-border">
                          <span className="font-semibold block">Quick Align on Page</span>
                          <div className="grid grid-cols-6 gap-1">
                            {[
                              { label: 'Left', icon: AlignStartHorizontal, patch: { xPct: 20 } },
                              { label: 'Center X', icon: AlignCenterHorizontal, patch: { xPct: 50 } },
                              { label: 'Right', icon: AlignEndHorizontal, patch: { xPct: 80 } },
                              { label: 'Top', icon: AlignStartVertical, patch: { yPct: 12 } },
                              { label: 'Middle Y', icon: AlignCenterVertical, patch: { yPct: 50 } },
                              { label: 'Bottom', icon: AlignEndVertical, patch: { yPct: 88 } },
                            ].map((a) => {
                              const Icon = a.icon;
                              return (
                                <button
                                  key={a.label}
                                  type="button"
                                  title={a.label}
                                  onClick={() => updateSelected(a.patch, true)}
                                  className="p-1.5 rounded-lg border border-border bg-bg-secondary hover:bg-surface flex items-center justify-center cursor-pointer"
                                >
                                  <Icon className="w-3.5 h-3.5" />
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Copy to Multiple Pages */}
                        {totalPages > 1 && (
                          <div className="space-y-2 pt-2 border-t border-border">
                            <span className="font-bold block">Copy This Item to Pages</span>
                            <div className="flex gap-1.5">
                              <select
                                value={applyScope}
                                onChange={(e) => setApplyScope(e.target.value as ApplyScope)}
                                className="fi flex-1 text-xs py-1"
                              >
                                <option value="all">All {totalPages} Pages</option>
                                <option value="first">First Page</option>
                                <option value="last">Last Page</option>
                                <option value="range">Custom Range</option>
                              </select>
                              <button
                                type="button"
                                onClick={handleApplyToPages}
                                className="px-3 py-1 rounded-lg bg-accent hover:bg-accent-hover text-white font-bold text-xs cursor-pointer"
                              >
                                Copy
                              </button>
                            </div>
                            {applyScope === 'range' && (
                              <input
                                type="text"
                                value={rangeInput}
                                onChange={(e) => setRangeInput(e.target.value)}
                                placeholder="e.g. 1, 3-5"
                                className="fi w-full text-xs"
                              />
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}

                {/* EXPORT TAB */}
                {sideTab === 'export' && (
                  <div className="space-y-3 text-xs">
                    <div className="rounded-xl border border-border bg-bg-secondary/35 p-2.5 space-y-1">
                      <div className="flex justify-between">
                        <span className="text-text-muted">Pages in PDF</span>
                        <span className="font-bold">{totalPages}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-text-muted">Total Placed Items</span>
                        <span className="font-bold text-accent">{items.length}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-text-muted">Signed Pages</span>
                        <span className="font-bold">
                          {items.length > 0
                            ? Array.from(new Set(items.map((it) => it.pageNum)))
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
                      <span className="font-semibold">Signer / Author Metadata (Optional)</span>
                      <input
                        type="text"
                        value={signerAuthor}
                        onChange={(e) => setSignerAuthor(e.target.value)}
                        placeholder="e.g. Rahul Kumar"
                        className="fi w-full text-xs"
                      />
                    </label>

                    <label className="flex items-start gap-2 p-2.5 rounded-xl border border-border bg-bg-secondary/30 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={addAuditPage}
                        onChange={(e) => setAddAuditPage(e.target.checked)}
                        className="accent-accent w-4 h-4 mt-0.5 shrink-0"
                      />
                      <div>
                        <div className="font-bold text-text-primary">Attach Signing Summary Page</div>
                        <div className="text-[11px] text-text-muted">
                          Adds an audit page with date, signed pages log &amp; SHA-256 document hash.
                        </div>
                      </div>
                    </label>

                    {items.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          commitItems(() => []);
                          setSelectedId(null);
                          showToast('Cleared all placed items');
                        }}
                        className="w-full py-1.5 rounded-lg border border-red-200 bg-red-50/60 hover:bg-red-50 text-red-600 font-semibold text-xs cursor-pointer"
                      >
                        Clear All Placed Items
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={processing || items.length === 0}
                      onClick={() => void handleExport()}
                      className="btn bp w-full py-2.5 gap-2 text-xs disabled:opacity-45 cursor-pointer"
                    >
                      {processing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                      {processing ? 'Generating Signed PDF...' : 'Download Signed PDF'}
                    </button>

                    <p className="text-[10.5px] text-text-muted text-center">
                      100% client-side signing — your PDF never leaves your device.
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
