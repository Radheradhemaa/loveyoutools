import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useToolWindowMode } from '../contexts/FocusModeContext';
import PreviewZoomBar from '../components/tool-system/PreviewZoomBar';
import { usePinchZoom } from '../lib/usePinchZoom';
import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import {
  Upload,
  Plus,
  Trash2,
  Copy,
  RotateCw,
  FlipHorizontal,
  Sparkles,
  Scissors,
  Download,
  Printer,
  Grid,
  Magnet,
  Undo2,
  Redo2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Wand2,
  Type,
  Smile,
  Layers,
  Palette,
  SlidersHorizontal,
  Eraser,
  FileCode2,
  FileImage,
  FileText,
  RotateCcw,
} from 'lucide-react';
import { removeBackground } from '../lib/bgRemoval';
import {
  generateSampleStickers,
  removeSolidBackgroundLocal,
  renderEmojiSticker,
  renderTextSticker,
  trimTransparentCanvas,
} from './stickerSheet/bgRemove';
import InteractiveStickerCanvas from './stickerSheet/InteractiveStickerCanvas';
import PrintPreviewModal from './stickerSheet/PrintPreviewModal';
import {
  buildFreeformPages,
  canvasToBlob,
  computeArtDimsForSize,
  computeAutoPackPages,
  computeStickerPaddingMm,
  exportCutLinesSvg,
  mmToPx,
  renderStickerSheetToCanvas,
  triggerBlobDownload,
} from './stickerSheet/renderer';
import {
  BORDER_COLOR_SWATCHES,
  DEFAULT_STICKER_SETTINGS,
  PAPER_SPECS,
  QUICK_EMOJIS,
  resolvePaperSpec,
  SHAPE_OPTIONS,
  type PlacedSticker,
  type StickerItem,
  type StickerPaperId,
  type StickerShape,
  type StickerSheetBg,
  type StickerSheetSettings,
} from './stickerSheet/types';

function makeId(prefix = 'stk') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

function readDims(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 1, height: img.naturalHeight || 1 });
    img.onerror = () => resolve({ width: 1, height: 1 });
    img.src = src;
  });
}

type LeftTab = 'stickers' | 'style' | 'sheet';

export default function StickerSheetMaker() {
  const [items, setItems] = useState<StickerItem[]>([]);
  useToolWindowMode(items.length > 0);
  const [settings, setSettings] = useState<StickerSheetSettings>(DEFAULT_STICKER_SETTINGS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activePage, setActivePage] = useState(0);
  const [leftTab, setLeftTab] = useState<LeftTab>('stickers');
  const [previewZoom, setPreviewZoom] = useState(1);
  const stageViewportRef = useRef<HTMLDivElement>(null);

  usePinchZoom(stageViewportRef, {
    zoom: previewZoom,
    onZoomChange: setPreviewZoom,
    min: 0.1,
    max: 5,
    resetValue: 1,
    doubleTapZoom: 2,
  });

  // Undo / Redo history for items
  const [history, setHistory] = useState<StickerItem[][]>([[]]);
  const [historyIdx, setHistoryIdx] = useState(0);

  // BG Removal state
  const [bgTolerance, setBgTolerance] = useState(34);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);

  // Text & Emoji creator
  const [newText, setNewText] = useState('HELLO!');
  const [newTextColor, setNewTextColor] = useState('#FFFFFF');
  const [newTextBg, setNewTextBg] = useState('#E11D48');
  const [showTextCreator, setShowTextCreator] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  // Print preview modal
  const [printPages, setPrintPages] = useState<string[] | null>(null);

  // Status toast
  const [toast, setToast] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const flashToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2600);
  };

  const commitHistory = useCallback(
    (nextItems: StickerItem[]) => {
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIdx + 1);
        const updated = [...sliced, nextItems];
        return updated.length > 30 ? updated.slice(updated.length - 30) : updated;
      });
      setHistoryIdx((idx) => Math.min(29, idx + 1));
    },
    [historyIdx]
  );

  const undo = useCallback(() => {
    if (historyIdx <= 0) return;
    const prevIdx = historyIdx - 1;
    setHistoryIdx(prevIdx);
    setItems(history[prevIdx]);
  }, [history, historyIdx]);

  const redo = useCallback(() => {
    if (historyIdx >= history.length - 1) return;
    const nextIdx = historyIdx + 1;
    setHistoryIdx(nextIdx);
    setItems(history[nextIdx]);
  }, [history, historyIdx]);

  const paperSpec = useMemo(() => resolvePaperSpec(settings), [settings]);

  // Compute pages depending on layout mode
  const layoutResult = useMemo(() => {
    if (items.length === 0) {
      return { pages: [[]] as PlacedSticker[][], totalPlacements: 0, fillPercent: 0 };
    }
    if (settings.layoutMode === 'auto-pack') {
      return computeAutoPackPages(items, settings);
    }
    const pages = buildFreeformPages(items, settings);
    const usableArea = Math.max(1, (paperSpec.widthMm - settings.marginMm * 2) * (paperSpec.heightMm - settings.marginMm * 2));
    const usedArea = items.reduce((s, it) => s + it.wMm * it.hMm, 0);
    return {
      pages,
      totalPlacements: items.length,
      fillPercent: Math.min(100, Math.round((usedArea / (usableArea * pages.length)) * 100)),
    };
  }, [items, settings, paperSpec.heightMm, paperSpec.widthMm]);

  const pageCount = Math.max(1, layoutResult.pages.length);
  const safePageIdx = Math.max(0, Math.min(activePage, pageCount - 1));
  const currentPagePlacements = layoutResult.pages[safePageIdx] || [];
  const selectedItem = items.find((it) => it.id === selectedId) || null;

  useEffect(() => {
    if (activePage >= pageCount) {
      setActivePage(Math.max(0, pageCount - 1));
    }
  }, [activePage, pageCount]);

  // Keyboard shortcuts (Ctrl+Z, Ctrl+Y, Delete)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        setItems((prev) => {
          const next = prev.filter((it) => it.id !== selectedId);
          commitHistory(next);
          return next;
        });
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commitHistory, redo, selectedId, undo]);

  const createStickerFromData = useCallback(
    (
      name: string,
      dataUrl: string,
      width: number,
      height: number,
      kind: 'image' | 'text' | 'emoji',
      extra: Partial<StickerItem> = {},
      dropXmm?: number,
      dropYmm?: number,
      zBase = 1
    ): StickerItem => {
      const padMm = settings.borderWidthMm + (settings.cutLineEnabled ? settings.cutLineOffsetMm + 0.6 : 0);
      const tempItem: StickerItem = {
        id: makeId(),
        name,
        kind,
        src: dataUrl,
        originalSrc: dataUrl,
        naturalWidth: Math.max(1, width),
        naturalHeight: Math.max(1, height),
        bgRemoved: kind !== 'image',
        copies: 1,
        sizeMm: settings.defaultSizeMm,
        shape: 'sheet-default',
        borderWidthMm: null,
        borderColor: null,
        rotation: 0,
        flipX: false,
        xMm: 0,
        yMm: 0,
        wMm: 48,
        hMm: 48,
        pageIndex: safePageIdx,
        zIndex: zBase,
        ...extra,
      };
      const { artW, artH } = computeArtDimsForSize(tempItem, settings.defaultSizeMm);
      const wMm = artW + padMm * 2;
      const hMm = artH + padMm * 2;
      const xMm =
        dropXmm !== undefined
          ? Math.max(2, Math.min(paperSpec.widthMm - wMm - 2, dropXmm - wMm / 2))
          : Math.max(settings.marginMm, (paperSpec.widthMm - wMm) / 2);
      const yMm =
        dropYmm !== undefined
          ? Math.max(2, Math.min(paperSpec.heightMm - hMm - 2, dropYmm - hMm / 2))
          : Math.max(settings.marginMm, (paperSpec.heightMm - hMm) / 2);
      return {
        ...tempItem,
        wMm: Number(wMm.toFixed(1)),
        hMm: Number(hMm.toFixed(1)),
        xMm: Number(xMm.toFixed(1)),
        yMm: Number(yMm.toFixed(1)),
      };
    },
    [paperSpec.heightMm, paperSpec.widthMm, safePageIdx, settings]
  );

  const handleAddFiles = useCallback(
    async (files: FileList | File[], dropXmm?: number, dropYmm?: number) => {
      const valid = Array.from(files).filter((f) => f.type.startsWith('image/'));
      if (valid.length === 0) return;
      setBusyMsg(`Loading ${valid.length} image${valid.length > 1 ? 's' : ''}...`);
      try {
        const added: StickerItem[] = [];
        let maxZ = items.reduce((m, it) => Math.max(m, it.zIndex), 0);
        for (let i = 0; i < valid.length; i++) {
          const file = valid[i];
          const rawUrl = await readDataUrl(file);
          const trimmed = file.type === 'image/png' || file.type === 'image/webp'
            ? await trimTransparentCanvas(rawUrl)
            : { dataUrl: rawUrl, ...(await readDims(rawUrl)) };
          maxZ++;
          const offset = i * 6;
          added.push(
            createStickerFromData(
              file.name.replace(/\.[^.]+$/, '') || 'Sticker',
              trimmed.dataUrl,
              trimmed.width,
              trimmed.height,
              'image',
              {},
              dropXmm !== undefined ? dropXmm + offset : undefined,
              dropYmm !== undefined ? dropYmm + offset : undefined,
              maxZ
            )
          );
        }
        const next = [...items, ...added];
        setItems(next);
        commitHistory(next);
        setSelectedId(added[added.length - 1].id);
        flashToast(`Added ${added.length} sticker${added.length > 1 ? 's' : ''}`);
      } finally {
        setBusyMsg(null);
      }
    },
    [commitHistory, createStickerFromData, items]
  );

  const handleAddTextSticker = () => {
    const rendered = renderTextSticker(newText, newTextColor, newTextBg, '900');
    const maxZ = items.reduce((m, it) => Math.max(m, it.zIndex), 0) + 1;
    const item = createStickerFromData(
      newText.replace(/\n/g, ' ').slice(0, 20) || 'Text Sticker',
      rendered.dataUrl,
      rendered.width,
      rendered.height,
      'text',
      { text: newText, textColor: newTextColor, textBg: newTextBg, fontWeight: '900' },
      undefined,
      undefined,
      maxZ
    );
    const next = [...items, item];
    setItems(next);
    commitHistory(next);
    setSelectedId(item.id);
    setShowTextCreator(false);
    flashToast('Text sticker added');
  };

  const handleAddEmojiSticker = (emoji: string) => {
    const rendered = renderEmojiSticker(emoji);
    const maxZ = items.reduce((m, it) => Math.max(m, it.zIndex), 0) + 1;
    const item = createStickerFromData(
      `Emoji ${emoji}`,
      rendered.dataUrl,
      rendered.width,
      rendered.height,
      'emoji',
      {},
      undefined,
      undefined,
      maxZ
    );
    const next = [...items, item];
    setItems(next);
    commitHistory(next);
    setSelectedId(item.id);
    setShowEmojiPicker(false);
  };

  const handleLoadSamples = () => {
    const samples = generateSampleStickers();
    let maxZ = items.reduce((m, it) => Math.max(m, it.zIndex), 0);
    const added = samples.map((s) => {
      maxZ++;
      return createStickerFromData(
        s.name,
        s.dataUrl,
        s.width,
        s.height,
        s.kind,
        {
          copies: 2,
          text: s.text,
          textColor: s.textColor,
          textBg: s.textBg,
        },
        undefined,
        undefined,
        maxZ
      );
    });
    const next = [...items, ...added];
    setItems(next);
    commitHistory(next);
    setSelectedId(added[0].id);
    flashToast('Sample sticker pack loaded!');
  };

  const updateItem = useCallback(
    (id: string, patch: Partial<StickerItem>, commit = true) => {
      setItems((prev) => {
        const next = prev.map((it) => (it.id === id ? { ...it, ...patch } : it));
        if (commit) commitHistory(next);
        return next;
      });
    },
    [commitHistory]
  );

  const duplicateItem = (id: string) => {
    const target = items.find((it) => it.id === id);
    if (!target) return;
    const maxZ = items.reduce((m, it) => Math.max(m, it.zIndex), 0) + 1;
    const clone: StickerItem = {
      ...target,
      id: makeId(),
      xMm: Math.min(paperSpec.widthMm - target.wMm, target.xMm + 8),
      yMm: Math.min(paperSpec.heightMm - target.hMm, target.yMm + 8),
      zIndex: maxZ,
    };
    const next = [...items, clone];
    setItems(next);
    commitHistory(next);
    setSelectedId(clone.id);
  };

  const deleteItem = (id: string) => {
    const next = items.filter((it) => it.id !== id);
    setItems(next);
    commitHistory(next);
    if (selectedId === id) setSelectedId(null);
  };

  const moveLayer = (id: string, dir: 'front' | 'back') => {
    const maxZ = items.reduce((m, it) => Math.max(m, it.zIndex), 0);
    const minZ = items.reduce((m, it) => Math.min(m, it.zIndex), 1);
    updateItem(id, { zIndex: dir === 'front' ? maxZ + 1 : Math.max(0, minZ - 1) }, true);
  };

  const switchLayoutMode = (nextMode: 'auto-pack' | 'freeform') => {
    if (nextMode === settings.layoutMode) return;
    if (nextMode === 'freeform' && items.length > 0) {
      // Seed freeform positions from the current Auto-Pack positions cleanly (first copy per sticker)
      const packed = computeAutoPackPages(items, settings);
      const posMap = new Map<string, PlacedSticker>();
      packed.pages.forEach((pg) => {
        pg.forEach((p) => {
          if (!posMap.has(p.item.id)) posMap.set(p.item.id, p);
        });
      });
      const seeded = items.map((it) => {
        const found = posMap.get(it.id);
        if (!found) return it;
        return {
          ...it,
          xMm: Number(found.xMm.toFixed(1)),
          yMm: Number(found.yMm.toFixed(1)),
          wMm: Number(found.wMm.toFixed(1)),
          hMm: Number(found.hMm.toFixed(1)),
          pageIndex: found.pageIndex,
        };
      });
      setItems(seeded);
      commitHistory(seeded);
    }
    setSettings((s) => ({ ...s, layoutMode: nextMode }));
  };

  // Magic solid BG eraser (fast local edge flood-fill)
  const handleSolidBgErase = async (item: StickerItem) => {
    setBusyMsg('Erasing solid background...');
    try {
      const cleaned = await removeSolidBackgroundLocal(item.originalSrc, bgTolerance, false);
      const padMm = computeStickerPaddingMm(item, settings);
      const { artW, artH } = computeArtDimsForSize({ ...item, naturalWidth: cleaned.width, naturalHeight: cleaned.height }, item.sizeMm);
      updateItem(item.id, {
        src: cleaned.dataUrl,
        naturalWidth: cleaned.width,
        naturalHeight: cleaned.height,
        bgRemoved: true,
        wMm: Number((artW + padMm * 2).toFixed(1)),
        hMm: Number((artH + padMm * 2).toFixed(1)),
      });
      flashToast('Background removed!');
    } catch {
      flashToast('Could not erase background');
    } finally {
      setBusyMsg(null);
    }
  };

  // AI Background removal (uses app's multi-model removeBackground pipeline)
  const handleAiBgRemove = async (item: StickerItem) => {
    setBusyMsg('Removing background with AI...');
    try {
      const blob = await removeBackground(item.originalSrc, (msg) => setBusyMsg(msg), false);
      const blobUrl = URL.createObjectURL(blob);
      const trimmed = await trimTransparentCanvas(blobUrl);
      URL.revokeObjectURL(blobUrl);
      const padMm = computeStickerPaddingMm(item, settings);
      const { artW, artH } = computeArtDimsForSize({ ...item, naturalWidth: trimmed.width, naturalHeight: trimmed.height }, item.sizeMm);
      updateItem(item.id, {
        src: trimmed.dataUrl,
        naturalWidth: trimmed.width,
        naturalHeight: trimmed.height,
        bgRemoved: true,
        wMm: Number((artW + padMm * 2).toFixed(1)),
        hMm: Number((artH + padMm * 2).toFixed(1)),
      });
      flashToast('AI cutout ready!');
    } catch {
      // Fall back to local solid BG remover cleanly
      try {
        await handleSolidBgErase(item);
      } catch {
        flashToast('AI BG removal failed — try Solid Eraser');
      }
    } finally {
      setBusyMsg(null);
    }
  };

  const handleRestoreOriginal = async (item: StickerItem) => {
    const dims = await readDims(item.originalSrc);
    updateItem(item.id, {
      src: item.originalSrc,
      naturalWidth: dims.width,
      naturalHeight: dims.height,
      bgRemoved: false,
    });
    flashToast('Original restored');
  };

  const applySizeToAll = () => {
    const padMm = settings.borderWidthMm + (settings.cutLineEnabled ? settings.cutLineOffsetMm + 0.6 : 0);
    const next = items.map((it) => {
      const { artW, artH } = computeArtDimsForSize(it, settings.defaultSizeMm);
      return {
        ...it,
        sizeMm: settings.defaultSizeMm,
        wMm: Number((artW + padMm * 2).toFixed(1)),
        hMm: Number((artH + padMm * 2).toFixed(1)),
      };
    });
    setItems(next);
    commitHistory(next);
    flashToast(`All stickers set to ${settings.defaultSizeMm} mm`);
  };

  const handleAddFreeformPage = () => {
    if (!selectedItem) {
      flashToast('Select a sticker to move to a new page, or switch to Auto-Pack');
      return;
    }
    updateItem(selectedItem.id, { pageIndex: pageCount }, true);
    setActivePage(pageCount);
  };

  // Exports
  const handleExport = async (format: 'pdf' | 'png' | 'jpg' | 'svg' | 'print') => {
    if (items.length === 0) return;
    setExporting(format);
    try {
      const pages = layoutResult.pages.filter((pg) => pg.length > 0);
      if (pages.length === 0) return;

      if (format === 'svg') {
        if (pages.length === 1) {
          const svg = await exportCutLinesSvg(pages[0], paperSpec, settings);
          triggerBlobDownload(new Blob([svg], { type: 'image/svg+xml' }), 'sticker-sheet-cut-lines.svg');
        } else {
          const zip = new JSZip();
          for (let i = 0; i < pages.length; i++) {
            const svg = await exportCutLinesSvg(pages[i], paperSpec, settings);
            zip.file(`sticker-sheet-page-${i + 1}-cut-lines.svg`, svg);
          }
          triggerBlobDownload(await zip.generateAsync({ type: 'blob' }), 'sticker-sheet-cut-lines-svg.zip');
        }
        flashToast('Cut-lines SVG downloaded!');
        return;
      }

      if (format === 'print') {
        const urls: string[] = [];
        for (const pg of pages) {
          const c = await renderStickerSheetToCanvas(pg, paperSpec, settings, 200, {
            drawCutLine: settings.includeCutLinesInExport,
            drawShadow: settings.dropShadow,
          });
          urls.push(c.toDataURL('image/png'));
        }
        setPrintPages(urls);
        return;
      }

      const dpi = settings.dpi;
      if (format === 'pdf') {
        const pdf = new jsPDF({
          orientation: paperSpec.widthMm > paperSpec.heightMm ? 'landscape' : 'portrait',
          unit: 'mm',
          format: [paperSpec.widthMm, paperSpec.heightMm],
        });
        for (let i = 0; i < pages.length; i++) {
          if (i > 0) pdf.addPage([paperSpec.widthMm, paperSpec.heightMm], paperSpec.widthMm > paperSpec.heightMm ? 'landscape' : 'portrait');
          const canvas = await renderStickerSheetToCanvas(pages[i], paperSpec, settings, dpi, {
            forceTransparent: false,
            drawCutLine: settings.includeCutLinesInExport,
            drawShadow: settings.dropShadow,
          });
          const imgData = canvas.toDataURL('image/jpeg', 0.94);
          pdf.addImage(imgData, 'JPEG', 0, 0, paperSpec.widthMm, paperSpec.heightMm);
        }
        pdf.save(`sticker-sheet-${dpi}dpi.pdf`);
        flashToast('Print-ready PDF downloaded!');
        return;
      }

      const isPng = format === 'png';
      const mime = isPng ? 'image/png' : 'image/jpeg';
      const ext = isPng ? 'png' : 'jpg';

      if (pages.length === 1) {
        const canvas = await renderStickerSheetToCanvas(pages[0], paperSpec, settings, dpi, {
          forceTransparent: isPng && settings.sheetBg === 'transparent',
          drawCutLine: settings.includeCutLinesInExport,
          drawShadow: settings.dropShadow,
        });
        const blob = await canvasToBlob(canvas, mime, isPng ? undefined : 0.94);
        triggerBlobDownload(blob, `sticker-sheet-${dpi}dpi.${ext}`);
      } else {
        const zip = new JSZip();
        for (let i = 0; i < pages.length; i++) {
          const canvas = await renderStickerSheetToCanvas(pages[i], paperSpec, settings, dpi, {
            forceTransparent: isPng && settings.sheetBg === 'transparent',
            drawCutLine: settings.includeCutLinesInExport,
            drawShadow: settings.dropShadow,
          });
          const blob = await canvasToBlob(canvas, mime, isPng ? undefined : 0.94);
          zip.file(`sticker-sheet-page-${i + 1}-${dpi}dpi.${ext}`, blob);
        }
        triggerBlobDownload(await zip.generateAsync({ type: 'blob' }), `sticker-sheets-${dpi}dpi-${ext}.zip`);
      }
      flashToast(`${ext.toUpperCase()} exported!`);
    } catch {
      flashToast('Export failed — try 150 DPI for very large sheets');
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void handleAddFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Top Quick Status Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-xl">
          {toast}
        </div>
      )}

      {/* Empty State / Quick Start */}
      {items.length === 0 ? (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) void handleAddFiles(e.dataTransfer.files);
          }}
          className="rounded-xl border-2 border-dashed border-border bg-bg-secondary/40 p-4 sm:p-6 text-center space-y-3"
        >
          <div className="w-14 h-14 mx-auto rounded-2xl bg-accent/10 text-accent flex items-center justify-center">
            <Scissors className="w-7 h-7" />
          </div>
          <div className="max-w-lg mx-auto space-y-1.5">
            <h2 className="text-xl sm:text-2xl font-extrabold text-text-primary">
              Create Print-Ready Die-Cut Sticker Sheets
            </h2>
            <p className="text-xs sm:text-sm text-text-secondary">
              Upload transparent PNGs or photos, add die-cut white vinyl borders, kiss-cut dashed outlines, registration marks, and export 300 DPI PDF, transparent PNG, JPG, or Cricut/Silhouette SVG cut lines.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn bp px-5 py-2.5 text-sm gap-2"
            >
              <Upload className="w-4 h-4" /> Upload Images
            </button>
            <button
              type="button"
              onClick={handleLoadSamples}
              className="btn bs px-4 py-2.5 text-sm gap-2"
            >
              <Sparkles className="w-4 h-4 text-accent" /> Load Sample Pack
            </button>
            <button
              type="button"
              onClick={() => {
                handleAddEmojiSticker('🚀');
              }}
              className="btn bs px-4 py-2.5 text-sm gap-2"
            >
              <Smile className="w-4 h-4 text-amber-500" /> Start With Emoji
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-text-muted pt-1">
            <span>• A4 / US Letter / 4×6 / Custom</span>
            <span>• Auto-Pack & Freeform Drag</span>
            <span>• Magic & AI BG Removal</span>
            <span>• 300 DPI PDF + Cut-Lines SVG</span>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Top Action Toolbar */}
          <div className="bg-surface border border-border rounded-2xl p-2.5 sm:p-3 flex flex-wrap items-center justify-between gap-2 shadow-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Layout Mode Toggle */}
              <div className="inline-flex rounded-xl bg-bg-secondary p-0.5 border border-border">
                <button
                  type="button"
                  onClick={() => switchLayoutMode('auto-pack')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    settings.layoutMode === 'auto-pack'
                      ? 'bg-accent text-white shadow-xs'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  Auto-Pack
                </button>
                <button
                  type="button"
                  onClick={() => switchLayoutMode('freeform')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    settings.layoutMode === 'freeform'
                      ? 'bg-accent text-white shadow-xs'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  Freeform Drag
                </button>
              </div>

              <button
                type="button"
                onClick={undo}
                disabled={historyIdx <= 0}
                className="p-2 rounded-xl border border-border hover:bg-bg-secondary disabled:opacity-35"
                title="Undo (Ctrl+Z)"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={redo}
                disabled={historyIdx >= history.length - 1}
                className="p-2 rounded-xl border border-border hover:bg-bg-secondary disabled:opacity-35"
                title="Redo (Ctrl+Y)"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setSettings((s) => ({ ...s, showGrid: !s.showGrid }))}
                className={`p-2 rounded-xl border text-xs ${
                  settings.showGrid ? 'border-accent bg-accent/10 text-accent' : 'border-border text-text-secondary'
                }`}
                title="Toggle 10mm grid"
              >
                <Grid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSettings((s) => ({ ...s, snapToGrid: !s.snapToGrid }))}
                className={`p-2 rounded-xl border text-xs ${
                  settings.snapToGrid ? 'border-accent bg-accent/10 text-accent' : 'border-border text-text-secondary'
                }`}
                title="Toggle magnetic snap guides"
              >
                <Magnet className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Export Buttons */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={Boolean(exporting)}
                onClick={() => void handleExport('print')}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                {exporting === 'print' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
                Print
              </button>
              <button
                type="button"
                disabled={Boolean(exporting)}
                onClick={() => void handleExport('svg')}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
                title="Download Cricut / Silhouette vector cut lines SVG"
              >
                {exporting === 'svg' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileCode2 className="w-3.5 h-3.5" />}
                Cut SVG
              </button>
              <button
                type="button"
                disabled={Boolean(exporting)}
                onClick={() => void handleExport('jpg')}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                {exporting === 'jpg' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileImage className="w-3.5 h-3.5" />}
                JPG
              </button>
              <button
                type="button"
                disabled={Boolean(exporting)}
                onClick={() => void handleExport('png')}
                className="btn bs px-3 py-1.5 text-xs gap-1.5"
              >
                {exporting === 'png' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                PNG
              </button>
              <button
                type="button"
                disabled={Boolean(exporting)}
                onClick={() => void handleExport('pdf')}
                className="btn bp px-3.5 py-1.5 text-xs gap-1.5"
              >
                {exporting === 'pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
                PDF ({settings.dpi} DPI)
              </button>
            </div>
          </div>

          {/* Main Studio Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-start">
            {/* Right Sidebar Controls (Scrollable) */}
            <div className="lg:col-span-5 xl:col-span-4 bg-surface border border-border rounded-xl p-3 sm:p-4 space-y-3 shadow-xs order-2 lg:order-2 settings-scroll-pane">
              {/* Tabs */}
              <div className="grid grid-cols-3 gap-1 bg-bg-secondary p-1 rounded-xl border border-border">
                {(
                  [
                    { id: 'stickers', label: 'Stickers', icon: Layers },
                    { id: 'style', label: 'Style', icon: Palette },
                    { id: 'sheet', label: 'Sheet & Cut', icon: SlidersHorizontal },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setLeftTab(t.id)}
                      className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition-all ${
                        leftTab === t.id
                          ? 'bg-surface text-accent shadow-xs border border-border'
                          : 'text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" /> {t.label}
                    </button>
                  );
                })}
              </div>

              {/* TAB 1: STICKERS */}
              {leftTab === 'stickers' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="btn bp py-2 px-2 text-xs gap-1 justify-center"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Image
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowTextCreator((v) => !v);
                        setShowEmojiPicker(false);
                      }}
                      className="btn bs py-2 px-2 text-xs gap-1 justify-center"
                    >
                      <Type className="w-3.5 h-3.5" /> Text
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowEmojiPicker((v) => !v);
                        setShowTextCreator(false);
                      }}
                      className="btn bs py-2 px-2 text-xs gap-1 justify-center"
                    >
                      <Smile className="w-3.5 h-3.5" /> Emoji
                    </button>
                  </div>

                  {/* Text Sticker Creator */}
                  {showTextCreator && (
                    <div className="rounded-xl border border-accent/30 bg-accent/5 p-3 space-y-2.5">
                      <textarea
                        rows={2}
                        value={newText}
                        onChange={(e) => setNewText(e.target.value)}
                        placeholder="Sticker text (max 3 lines)"
                        className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-semibold focus:outline-none focus:border-accent"
                      />
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <label className="flex items-center gap-1.5 font-semibold">
                          Text
                          <input type="color" value={newTextColor} onChange={(e) => setNewTextColor(e.target.value)} className="w-6 h-6 rounded border border-border cursor-pointer" />
                        </label>
                        <label className="flex items-center gap-1.5 font-semibold">
                          Badge
                          <input type="color" value={newTextBg === 'transparent' ? '#E11D48' : newTextBg} onChange={(e) => setNewTextBg(e.target.value)} className="w-6 h-6 rounded border border-border cursor-pointer" />
                        </label>
                        <button
                          type="button"
                          onClick={handleAddTextSticker}
                          className="btn bp px-3 py-1.5 text-xs"
                        >
                          Add Badge
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Emoji Picker */}
                  {showEmojiPicker && (
                    <div className="rounded-xl border border-border bg-bg-secondary/60 p-2.5 grid grid-cols-8 gap-1">
                      {QUICK_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => handleAddEmojiSticker(em)}
                          className="text-xl p-1 rounded-lg hover:bg-surface hover:scale-110 transition-transform"
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Selected Sticker Inspector */}
                  {selectedItem && (
                    <div className="rounded-xl border border-accent/35 bg-accent/5 p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-text-primary truncate">
                          Selected: {selectedItem.name}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => duplicateItem(selectedItem.id)}
                            className="p-1.5 rounded-lg bg-surface border border-border hover:border-accent/60"
                            title="Duplicate"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteItem(selectedItem.id)}
                            className="p-1.5 rounded-lg bg-surface border border-border text-red-500 hover:bg-red-500/10"
                            title="Delete"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {/* BG Removal for Image Stickers */}
                      {selectedItem.kind === 'image' && (
                        <div className="space-y-1.5">
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              disabled={Boolean(busyMsg)}
                              onClick={() => void handleSolidBgErase(selectedItem)}
                              className="btn bs py-1.5 px-2 text-[11px] gap-1 justify-center"
                            >
                              <Eraser className="w-3 h-3" /> Solid BG Erase
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busyMsg)}
                              onClick={() => void handleAiBgRemove(selectedItem)}
                              className="btn bp py-1.5 px-2 text-[11px] gap-1 justify-center"
                            >
                              <Wand2 className="w-3 h-3" /> AI Remove BG
                            </button>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px] text-text-secondary">
                            <span>Tolerance: {bgTolerance}</span>
                            <input
                              type="range"
                              min={10}
                              max={90}
                              value={bgTolerance}
                              onChange={(e) => setBgTolerance(Number(e.target.value))}
                              className="w-28 accent-accent"
                            />
                            {selectedItem.bgRemoved && (
                              <button
                                type="button"
                                onClick={() => void handleRestoreOriginal(selectedItem)}
                                className="text-accent hover:underline font-semibold inline-flex items-center gap-0.5"
                              >
                                <RotateCcw className="w-2.5 h-2.5" /> Reset
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Copies & Size */}
                      <div className="grid grid-cols-2 gap-2">
                        {settings.layoutMode === 'auto-pack' && (
                          <div>
                            <div className="text-[10px] font-bold text-text-muted uppercase mb-1">Copies</div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => updateItem(selectedItem.id, { copies: Math.max(1, selectedItem.copies - 1) })}
                                className="w-7 h-7 rounded-lg bg-surface border border-border font-bold text-sm"
                              >
                                −
                              </button>
                              <span className="flex-1 text-center font-mono text-xs font-bold">{selectedItem.copies}</span>
                              <button
                                type="button"
                                onClick={() => updateItem(selectedItem.id, { copies: Math.min(40, selectedItem.copies + 1) })}
                                className="w-7 h-7 rounded-lg bg-surface border border-border font-bold text-sm"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        )}
                        <div className={settings.layoutMode === 'auto-pack' ? '' : 'col-span-2'}>
                          <div className="flex justify-between text-[10px] font-bold text-text-muted uppercase mb-1">
                            <span>Size</span>
                            <span>{Math.round(settings.layoutMode === 'auto-pack' ? selectedItem.sizeMm : selectedItem.wMm)} mm</span>
                          </div>
                          <input
                            type="range"
                            min={16}
                            max={130}
                            value={Math.round(settings.layoutMode === 'auto-pack' ? selectedItem.sizeMm : selectedItem.wMm)}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (settings.layoutMode === 'auto-pack') {
                                updateItem(selectedItem.id, { sizeMm: val }, false);
                              } else {
                                const ratio = selectedItem.wMm / Math.max(1, selectedItem.hMm);
                                updateItem(selectedItem.id, { wMm: val, hMm: Number((val / ratio).toFixed(1)) }, false);
                              }
                            }}
                            onMouseUp={() => commitHistory(items)}
                            className="w-full accent-accent"
                          />
                        </div>
                      </div>

                      {/* Rotation & Flip */}
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold text-text-secondary w-14">Rot: {selectedItem.rotation}°</span>
                        <input
                          type="range"
                          min={-180}
                          max={180}
                          value={selectedItem.rotation}
                          onChange={(e) => updateItem(selectedItem.id, { rotation: Number(e.target.value) }, false)}
                          className="flex-1 accent-accent"
                        />
                        <button
                          type="button"
                          onClick={() => updateItem(selectedItem.id, { flipX: !selectedItem.flipX })}
                          className={`p-1.5 rounded-lg border text-xs ${
                            selectedItem.flipX ? 'bg-accent text-white border-accent' : 'bg-surface border-border'
                          }`}
                          title="Flip horizontal"
                        >
                          <FlipHorizontal className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateItem(selectedItem.id, { rotation: ((selectedItem.rotation + 90 + 180) % 360) - 180 })}
                          className="p-1.5 rounded-lg bg-surface border border-border"
                          title="Rotate 90°"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Per-sticker Shape Override */}
                      <select
                        value={selectedItem.shape}
                        onChange={(e) => updateItem(selectedItem.id, { shape: e.target.value as StickerShape | 'sheet-default' })}
                        className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-semibold"
                      >
                        <option value="sheet-default">Shape: Match Sheet Default</option>
                        {SHAPE_OPTIONS.map((o) => (
                          <option key={o.id} value={o.id}>Shape: {o.label}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Sticker Tray List */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-text-muted">
                      <span>Sticker Library ({items.length})</span>
                      <button
                        type="button"
                        onClick={() => {
                          setItems([]);
                          commitHistory([]);
                          setSelectedId(null);
                        }}
                        className="text-red-500 hover:underline normal-case font-semibold"
                      >
                        Clear All
                      </button>
                    </div>
                    <div className="space-y-1.5 max-h-[260px] overflow-y-auto pr-0.5">
                      {items.map((it) => {
                        const isSel = selectedId === it.id;
                        return (
                          <div
                            key={it.id}
                            onClick={() => setSelectedId(it.id)}
                            className={`flex items-center gap-2.5 p-2 rounded-xl border cursor-pointer transition-all ${
                              isSel
                                ? 'border-accent bg-accent/10'
                                : 'border-border bg-bg-secondary/40 hover:border-accent/40'
                            }`}
                          >
                            <div className="w-10 h-10 rounded-lg bg-white border border-border p-1 shrink-0 flex items-center justify-center">
                              <img src={it.src} alt={it.name} className="max-w-full max-h-full object-contain" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-xs font-bold text-text-primary truncate">{it.name}</div>
                              <div className="text-[10px] text-text-muted">
                                {Math.round(it.sizeMm)}mm · {it.bgRemoved ? 'Cutout' : 'Original'}
                              </div>
                            </div>
                            {settings.layoutMode === 'auto-pack' && (
                              <span className="text-[11px] font-mono font-bold bg-surface border border-border px-2 py-0.5 rounded-lg">
                                ×{it.copies}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: STYLE */}
              {leftTab === 'style' && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-text-secondary">Sticker Cut Shape</label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {SHAPE_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSettings((s) => ({ ...s, defaultShape: opt.id }))}
                          className={`py-2 rounded-xl border text-xs font-bold transition-all ${
                            settings.defaultShape === opt.id
                              ? 'bg-accent text-white border-accent'
                              : 'bg-bg-secondary/50 border-border text-text-primary hover:border-accent/50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs font-bold mb-1">
                      <span className="text-text-secondary">Vinyl Border Width</span>
                      <span className="font-mono text-text-primary">{settings.borderWidthMm.toFixed(1)} mm</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={8}
                      step={0.5}
                      value={settings.borderWidthMm}
                      onChange={(e) => setSettings((s) => ({ ...s, borderWidthMm: Number(e.target.value) }))}
                      className="w-full accent-accent"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-text-secondary">Border Color</label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {BORDER_COLOR_SWATCHES.map((sw) => (
                        <button
                          key={sw.hex}
                          type="button"
                          title={sw.label}
                          onClick={() => setSettings((s) => ({ ...s, borderColor: sw.hex }))}
                          className={`w-7 h-7 rounded-full border-2 transition-transform ${
                            settings.borderColor.toUpperCase() === sw.hex
                              ? 'border-accent scale-110 ring-2 ring-accent/25'
                              : 'border-black/20'
                          }`}
                          style={{ backgroundColor: sw.hex }}
                        />
                      ))}
                      <input
                        type="color"
                        value={settings.borderColor}
                        onChange={(e) => setSettings((s) => ({ ...s, borderColor: e.target.value }))}
                        className="w-7 h-7 rounded-full border border-border cursor-pointer"
                        title="Custom border color"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs font-bold">
                      <span className="text-text-secondary">Default Sticker Size</span>
                      <span className="font-mono">{settings.defaultSizeMm} mm</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={20}
                        max={120}
                        value={settings.defaultSizeMm}
                        onChange={(e) => setSettings((s) => ({ ...s, defaultSizeMm: Number(e.target.value) }))}
                        className="flex-1 accent-accent"
                      />
                      <button
                        type="button"
                        onClick={applySizeToAll}
                        className="btn bs px-2.5 py-1 text-[11px]"
                      >
                        Apply All
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center justify-between p-2.5 rounded-xl border border-border bg-bg-secondary/40 text-xs font-bold cursor-pointer">
                    <span>Realistic Drop Shadow</span>
                    <input
                      type="checkbox"
                      checked={settings.dropShadow}
                      onChange={(e) => setSettings((s) => ({ ...s, dropShadow: e.target.checked }))}
                      className="w-4 h-4 accent-accent"
                    />
                  </label>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-text-secondary">Sheet Background</label>
                    <div className="grid grid-cols-5 gap-1">
                      {(['white', 'transparent', 'kraft', 'black', 'custom'] as StickerSheetBg[]).map((bg) => (
                        <button
                          key={bg}
                          type="button"
                          onClick={() => setSettings((s) => ({ ...s, sheetBg: bg }))}
                          className={`py-1.5 px-1 rounded-lg border text-[10px] font-bold capitalize ${
                            settings.sheetBg === bg
                              ? 'bg-accent text-white border-accent'
                              : 'bg-bg-secondary/50 border-border'
                          }`}
                        >
                          {bg === 'transparent' ? 'Transp.' : bg}
                        </button>
                      ))}
                    </div>
                    {settings.sheetBg === 'custom' && (
                      <input
                        type="color"
                        value={settings.sheetBgColor}
                        onChange={(e) => setSettings((s) => ({ ...s, sheetBgColor: e.target.value }))}
                        className="w-full h-8 rounded-lg border border-border cursor-pointer"
                      />
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: SHEET & CUT */}
              {leftTab === 'sheet' && (
                <div className="space-y-3.5">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-text-secondary">Paper Sheet Size</label>
                    <select
                      value={settings.paper}
                      onChange={(e) => setSettings((s) => ({ ...s, paper: e.target.value as StickerPaperId }))}
                      className="w-full rounded-xl border border-border bg-bg-secondary px-3 py-2 text-xs font-semibold"
                    >
                      {Object.values(PAPER_SPECS).map((p) => (
                        <option key={p.id} value={p.id}>{p.label}</option>
                      ))}
                      <option value="custom">Custom Size (mm)</option>
                    </select>
                    {settings.paper === 'custom' && (
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <label className="text-[11px] font-semibold">
                          Width (mm)
                          <input
                            type="number"
                            min={50}
                            max={600}
                            value={settings.customWidthMm}
                            onChange={(e) => setSettings((s) => ({ ...s, customWidthMm: Number(e.target.value) }))}
                            className="w-full mt-0.5 rounded-lg border border-border bg-surface px-2 py-1 text-xs"
                          />
                        </label>
                        <label className="text-[11px] font-semibold">
                          Height (mm)
                          <input
                            type="number"
                            min={50}
                            max={600}
                            value={settings.customHeightMm}
                            onChange={(e) => setSettings((s) => ({ ...s, customHeightMm: Number(e.target.value) }))}
                            className="w-full mt-0.5 rounded-lg border border-border bg-surface px-2 py-1 text-xs"
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex justify-between text-[11px] font-bold mb-1">
                        <span>Margin</span>
                        <span>{settings.marginMm}mm</span>
                      </div>
                      <input
                        type="range"
                        min={3}
                        max={25}
                        value={settings.marginMm}
                        onChange={(e) => setSettings((s) => ({ ...s, marginMm: Number(e.target.value) }))}
                        className="w-full accent-accent"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] font-bold mb-1">
                        <span>Spacing</span>
                        <span>{settings.gapMm}mm</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={20}
                        value={settings.gapMm}
                        onChange={(e) => setSettings((s) => ({ ...s, gapMm: Number(e.target.value) }))}
                        className="w-full accent-accent"
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-bg-secondary/40 p-3 space-y-2.5">
                    <label className="flex items-center justify-between text-xs font-bold cursor-pointer">
                      <span>Kiss-Cut Outline</span>
                      <input
                        type="checkbox"
                        checked={settings.cutLineEnabled}
                        onChange={(e) => setSettings((s) => ({ ...s, cutLineEnabled: e.target.checked }))}
                        className="w-4 h-4 accent-accent"
                      />
                    </label>
                    {settings.cutLineEnabled && (
                      <>
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <select
                            value={settings.cutLineStyle}
                            onChange={(e) => setSettings((s) => ({ ...s, cutLineStyle: e.target.value as 'dashed' | 'solid' }))}
                            className="rounded-lg border border-border bg-surface px-2 py-1.5 text-xs font-semibold"
                          >
                            <option value="dashed">Dashed Cut</option>
                            <option value="solid">Solid Cut</option>
                          </select>
                          <label className="flex items-center justify-between px-2 py-1 rounded-lg border border-border bg-surface font-semibold">
                            <span>Color</span>
                            <input
                              type="color"
                              value={settings.cutLineColor}
                              onChange={(e) => setSettings((s) => ({ ...s, cutLineColor: e.target.value }))}
                              className="w-5 h-5 rounded cursor-pointer"
                            />
                          </label>
                        </div>
                        <div>
                          <div className="flex justify-between text-[11px] font-bold mb-1">
                            <span>Cut Offset</span>
                            <span>{settings.cutLineOffsetMm.toFixed(1)}mm</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={4}
                            step={0.5}
                            value={settings.cutLineOffsetMm}
                            onChange={(e) => setSettings((s) => ({ ...s, cutLineOffsetMm: Number(e.target.value) }))}
                            className="w-full accent-accent"
                          />
                        </div>
                      </>
                    )}
                    <label className="flex items-center justify-between text-xs font-semibold cursor-pointer">
                      <span>Include Cut Lines in Export</span>
                      <input
                        type="checkbox"
                        checked={settings.includeCutLinesInExport}
                        onChange={(e) => setSettings((s) => ({ ...s, includeCutLinesInExport: e.target.checked }))}
                        className="w-4 h-4 accent-accent"
                      />
                    </label>
                  </div>

                  <label className="flex items-center justify-between p-2.5 rounded-xl border border-border bg-bg-secondary/40 text-xs font-bold cursor-pointer">
                    <span>Cricut / Silhouette Marks</span>
                    <input
                      type="checkbox"
                      checked={settings.cricutMarks}
                      onChange={(e) => setSettings((s) => ({ ...s, cricutMarks: e.target.checked }))}
                      className="w-4 h-4 accent-accent"
                    />
                  </label>

                  <div>
                    <label className="text-[11px] font-bold text-text-secondary">Optional Sheet Title / SKU</label>
                    <input
                      type="text"
                      value={settings.headerLabel}
                      onChange={(e) => setSettings((s) => ({ ...s, headerLabel: e.target.value }))}
                      placeholder="e.g. Summer Sticker Pack #04"
                      className="w-full mt-1 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-medium"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <label className="font-bold">
                      <span className="text-[11px] text-text-secondary block mb-1">Export Quality</span>
                      <select
                        value={settings.dpi}
                        onChange={(e) => setSettings((s) => ({ ...s, dpi: Number(e.target.value) as 300 | 150 }))}
                        className="w-full rounded-lg border border-border bg-surface px-2 py-1.5 font-semibold"
                      >
                        <option value={300}>300 DPI (Print)</option>
                        <option value={150}>150 DPI (Fast)</option>
                      </select>
                    </label>
                    <label className="font-bold">
                      <span className="text-[11px] text-text-secondary block mb-1">Pack Order</span>
                      <select
                        value={settings.packSort}
                        onChange={(e) => setSettings((s) => ({ ...s, packSort: e.target.value as 'largest-first' | 'upload-order' }))}
                        className="w-full rounded-lg border border-border bg-surface px-2 py-1.5 font-semibold"
                      >
                        <option value="largest-first">Best Fit</option>
                        <option value="upload-order">Upload Order</option>
                      </select>
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* Left Live Sheet Preview (Pinned) */}
            <div className="lg:col-span-7 xl:col-span-8 bg-surface border border-border rounded-xl p-3 sm:p-4 flex flex-col gap-2.5 shadow-xs order-1 lg:order-1 preview-sticky-pane">
              {/* Sheet Header Meta & Pagination */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-text-secondary">
                  <span className="font-bold text-text-primary">{paperSpec.shortLabel}</span>
                  <span>·</span>
                  <span className="font-mono">
                    {mmToPx(paperSpec.widthMm, settings.dpi)}×{mmToPx(paperSpec.heightMm, settings.dpi)} px
                  </span>
                  <span>·</span>
                  <span>{layoutResult.totalPlacements} stickers</span>
                  <span>·</span>
                  <span className="font-semibold text-accent">{layoutResult.fillPercent}% filled</span>
                </div>

                <div className="flex items-center gap-1.5">
                  {busyMsg && (
                    <span className="inline-flex items-center gap-1 text-accent font-semibold mr-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> {busyMsg}
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={safePageIdx <= 0}
                    onClick={() => setActivePage((p) => Math.max(0, p - 1))}
                    className="p-1.5 rounded-lg border border-border hover:bg-bg-secondary disabled:opacity-35"
                    aria-label="Previous sheet"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono font-bold px-1">
                    {safePageIdx + 1} / {pageCount}
                  </span>
                  <button
                    type="button"
                    disabled={safePageIdx >= pageCount - 1}
                    onClick={() => setActivePage((p) => Math.min(pageCount - 1, p + 1))}
                    className="p-1.5 rounded-lg border border-border hover:bg-bg-secondary disabled:opacity-35"
                    aria-label="Next sheet"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  {settings.layoutMode === 'freeform' && (
                    <button
                      type="button"
                      onClick={handleAddFreeformPage}
                      className="btn bs px-2 py-1 text-[11px]"
                      title="Move selected sticker to a new page"
                    >
                      + Page
                    </button>
                  )}
                </div>
              </div>

              <PreviewZoomBar zoom={previewZoom} onZoomChange={setPreviewZoom} />

              {/* Interactive Canvas Stage */}
              <div
                ref={stageViewportRef}
                className="flex-1 bg-bg-secondary/65 rounded-xl p-2 sm:p-3 flex items-start justify-center min-h-[260px] sm:min-h-[340px] overflow-auto"
                style={{ touchAction: 'pan-x pan-y pinch-zoom', WebkitOverflowScrolling: 'touch' }}
              >
                <div
                  className="transition-transform duration-150 w-full flex justify-center"
                  style={{ transform: `scale(${previewZoom})`, transformOrigin: 'top center' }}
                >
                  <InteractiveStickerCanvas
                    pageSpec={paperSpec}
                    placements={currentPagePlacements}
                    settings={settings}
                    selectedId={selectedId}
                    onSelect={setSelectedId}
                    onUpdateItem={updateItem}
                    onDuplicate={duplicateItem}
                    onDelete={deleteItem}
                    onLayerMove={moveLayer}
                    onDropFiles={(files, x, y) => void handleAddFiles(files, x, y)}
                  />
                </div>
              </div>

              <div className="text-[11px] text-text-muted text-center">
                {settings.layoutMode === 'freeform'
                  ? 'Drag stickers anywhere · Drag corner handle to resize · Drag top circle to rotate (Shift = 15° snap) · Drop files right onto the sheet'
                  : 'Click any sticker to adjust copies, size, shape, or remove background · Extra pages are created automatically when a sheet fills up'}
              </div>
            </div>
          </div>
        </div>
      )}

      {printPages && (
        <PrintPreviewModal
          pageDataUrls={printPages}
          paperSpec={paperSpec}
          onClose={() => setPrintPages(null)}
        />
      )}
    </div>
  );
}
