import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import {
  Upload,
  Trash2,
  RotateCw,
  Crop,
  Printer,
  Download,
  ChevronLeft,
  ChevronRight,
  Copy,
  GripVertical,
  LayoutGrid,
  SlidersHorizontal,
  Loader2,
  CheckCircle2,
  Plus,
  Image as ImageIcon,
  FileText,
  Sparkles,
} from 'lucide-react';
import {
  computeSheetLayout,
  expandPhotosToEntries,
  mmToPx,
  paginateEntries,
} from './a4PhotoSheet/layout';
import {
  canvasToBlob,
  renderA4SheetToCanvas,
  triggerBlobDownload,
} from './a4PhotoSheet/renderer';
import ImageEditModal from './a4PhotoSheet/ImageEditModal';
import PrintPreviewModal from './a4PhotoSheet/PrintPreviewModal';
import {
  DEFAULT_SHEET_SETTINGS,
  LAYOUT_PRESETS,
  type ExportFormat,
  type SheetPhoto,
  type SheetSettings,
} from './a4PhotoSheet/types';

function createPhotoId() {
  return `p_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function readImageDimensions(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 1, height: img.naturalHeight || 1 });
    img.onerror = () => resolve({ width: 1, height: 1 });
    img.src = src;
  });
}

function buildCssTransform(photo: SheetPhoto): string {
  const parts: string[] = [];
  if (photo.offsetX || photo.offsetY) {
    parts.push(`translate(${photo.offsetX * 15}%, ${photo.offsetY * 15}%)`);
  }
  if (photo.zoom && photo.zoom !== 1) {
    parts.push(`scale(${photo.zoom})`);
  }
  return parts.join(' ') || 'none';
}

function SlotThumbnail({
  photo,
  fitMode,
}: {
  photo: SheetPhoto;
  fitMode: 'cover' | 'contain';
}) {
  const [previewSrc, setPreviewSrc] = useState(photo.src);

  useEffect(() => {
    // Fast path when uncropped & unrotated & unflipped
    if (!photo.crop && photo.rotation === 0 && !photo.flipX && !photo.flipY) {
      setPreviewSrc(photo.src);
      return;
    }

    let active = true;
    let url: string | null = null;
    const img = new Image();
    img.onload = () => {
      if (!active) return;
      const natW = img.naturalWidth || photo.naturalWidth || 1;
      const natH = img.naturalHeight || photo.naturalHeight || 1;
      const isQuarter = photo.rotation === 90 || photo.rotation === 270;
      const rotW = isQuarter ? natH : natW;
      const rotH = isQuarter ? natW : natH;
      const maxDim = 900;
      const scale = Math.min(1, maxDim / Math.max(rotW, rotH));
      const fullW = Math.max(1, Math.round(rotW * scale));
      const fullH = Math.max(1, Math.round(rotH * scale));
      const drawW = Math.max(1, Math.round(natW * scale));
      const drawH = Math.max(1, Math.round(natH * scale));

      const full = document.createElement('canvas');
      full.width = fullW;
      full.height = fullH;
      const fctx = full.getContext('2d');
      if (fctx) {
        fctx.translate(fullW / 2, fullH / 2);
        fctx.rotate((photo.rotation * Math.PI) / 180);
        fctx.scale(photo.flipX ? -1 : 1, photo.flipY ? -1 : 1);
        fctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      }

      let outCanvas = full;
      if (photo.crop) {
        const sx = Math.round(photo.crop.x * fullW);
        const sy = Math.round(photo.crop.y * fullH);
        const sw = Math.max(1, Math.round(photo.crop.w * fullW));
        const sh = Math.max(1, Math.round(photo.crop.h * fullH));
        const cropped = document.createElement('canvas');
        cropped.width = sw;
        cropped.height = sh;
        const cctx = cropped.getContext('2d');
        if (cctx) {
          cctx.drawImage(full, sx, sy, sw, sh, 0, 0, sw, sh);
        }
        outCanvas = cropped;
      }

      outCanvas.toBlob(
        (blob) => {
          if (!active || !blob) return;
          url = URL.createObjectURL(blob);
          setPreviewSrc(url);
        },
        'image/jpeg',
        0.88
      );
    };
    img.src = photo.src;
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [photo.src, photo.rotation, photo.flipX, photo.flipY, photo.crop, photo.naturalWidth, photo.naturalHeight]);

  return (
    <img
      src={previewSrc}
      alt={photo.name}
      draggable={false}
      className={`w-full h-full pointer-events-none select-none ${
        fitMode === 'contain' ? 'object-contain' : 'object-cover'
      }`}
      style={{ transform: buildCssTransform(photo) }}
    />
  );
}

export default function A4PhotoSheetMaker() {
  const [photos, setPhotos] = useState<SheetPhoto[]>([]);
  const [settings, setSettings] = useState<SheetSettings>(DEFAULT_SHEET_SETTINGS);
  const [activePage, setActivePage] = useState(0);
  const [editingPhotoId, setEditingPhotoId] = useState<string | null>(null);
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [isFileDragging, setIsFileDragging] = useState(false);
  const [dragPhotoId, setDragPhotoId] = useState<string | null>(null);
  const [dragOverPhotoId, setDragOverPhotoId] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const photosRef = useRef<SheetPhoto[]>([]);
  photosRef.current = photos;

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
      for (const p of photosRef.current) {
        if (p.src.startsWith('blob:')) URL.revokeObjectURL(p.src);
      }
    };
  }, []);

  const flashStatus = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  const expandedEntries = useMemo(() => expandPhotosToEntries(photos), [photos]);
  const layout = useMemo(
    () => computeSheetLayout(settings, expandedEntries.length),
    [settings, expandedEntries.length]
  );
  const pages = useMemo(
    () => paginateEntries(expandedEntries, layout.capacity),
    [expandedEntries, layout.capacity]
  );

  // Keep active page in bounds when layout or photos change
  useEffect(() => {
    if (activePage >= pages.length) {
      setActivePage(Math.max(0, pages.length - 1));
    }
  }, [activePage, pages.length]);

  const currentPageEntries = pages[activePage] || [];
  const editingPhoto = useMemo(
    () => (editingPhotoId ? photos.find((p) => p.id === editingPhotoId) || null : null),
    [editingPhotoId, photos]
  );

  const exportWidthPx = mmToPx(layout.pageWidthMm, settings.dpi);
  const exportHeightPx = mmToPx(layout.pageHeightMm, settings.dpi);

  const addFiles = async (fileList: FileList | File[]) => {
    const validFiles = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (validFiles.length === 0) return;

    const added: SheetPhoto[] = await Promise.all(
      validFiles.map(async (file) => {
        const src = URL.createObjectURL(file);
        const dims = await readImageDimensions(src);
        return {
          id: createPhotoId(),
          name: file.name || 'photo.jpg',
          src,
          naturalWidth: dims.width,
          naturalHeight: dims.height,
          rotation: 0,
          flipX: false,
          flipY: false,
          zoom: 1,
          offsetX: 0,
          offsetY: 0,
          crop: null,
          copies: 1,
        };
      })
    );

    setPhotos((prev) => [...prev, ...added]);
    flashStatus(`Added ${added.length} ${added.length === 1 ? 'image' : 'images'}`);
  };

  const handleRemovePhoto = (id: string) => {
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target?.src.startsWith('blob:')) URL.revokeObjectURL(target.src);
      return prev.filter((p) => p.id !== id);
    });
  };

  const handleClearAll = () => {
    for (const p of photos) {
      if (p.src.startsWith('blob:')) URL.revokeObjectURL(p.src);
    }
    setPhotos([]);
    setActivePage(0);
  };

  const handleQuickRotate = (id: string) => {
    setPhotos((prev) =>
      prev.map((p) =>
        p.id === id
          ? { ...p, rotation: (((p.rotation + 90) % 360) as 0 | 90 | 180 | 270), crop: null }
          : p
      )
    );
  };

  const handleUpdateCopies = (id: string, deltaOrExact: number, exact = false) => {
    setPhotos((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        const next = exact ? deltaOrExact : p.copies + deltaOrExact;
        return { ...p, copies: Math.max(1, Math.min(50, Math.floor(next || 1))) };
      })
    );
  };

  const handleFillPageWithPhoto = (id: string) => {
    setPhotos((prev) =>
      prev.map((p) => (p.id === id ? { ...p, copies: Math.max(1, Math.min(50, layout.capacity)) } : p))
    );
    flashStatus(`Set ${layout.capacity} copies to fill one A4 sheet`);
  };

  const reorderPhotos = (sourceId: string, targetId: string) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    setPhotos((prev) => {
      const srcIdx = prev.findIndex((p) => p.id === sourceId);
      const dstIdx = prev.findIndex((p) => p.id === targetId);
      if (srcIdx < 0 || dstIdx < 0) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(srcIdx, 1);
      copy.splice(dstIdx, 0, moved);
      return copy;
    });
  };

  const handleDropZoneDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsFileDragging(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      void addFiles(e.dataTransfer.files);
    }
  };

  const handleExport = async (format: ExportFormat, onlyCurrentPage = false) => {
    if (expandedEntries.length === 0) {
      flashStatus('Upload at least one image first');
      return;
    }

    setExportingFormat(format);
    try {
      const targetPages = onlyCurrentPage ? [pages[activePage]] : pages;
      const timestamp = new Date().toISOString().slice(0, 10);

      if (format === 'pdf') {
        const pdf = new jsPDF({
          orientation: settings.orientation,
          unit: 'mm',
          format: 'a4',
          compress: true,
        });

        for (let i = 0; i < targetPages.length; i++) {
          const canvas = await renderA4SheetToCanvas(targetPages[i], layout, settings, {
            dpi: settings.dpi,
            pageIndex: onlyCurrentPage ? activePage : i,
            totalPages: pages.length,
          });
          const dataUrl = canvas.toDataURL('image/jpeg', settings.jpgQuality);
          if (i > 0) pdf.addPage('a4', settings.orientation);
          pdf.addImage(dataUrl, 'JPEG', 0, 0, layout.pageWidthMm, layout.pageHeightMm, undefined, 'FAST');
        }

        pdf.save(`a4-photo-sheet-${settings.dpi}dpi-${timestamp}.pdf`);
        flashStatus(`Downloaded ${targetPages.length}-page ${settings.dpi} DPI PDF`);
        return;
      }

      const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
      const ext = format === 'png' ? 'png' : 'jpg';

      if (targetPages.length === 1) {
        const canvas = await renderA4SheetToCanvas(targetPages[0], layout, settings, {
          dpi: settings.dpi,
          pageIndex: activePage,
          totalPages: pages.length,
        });
        const blob = await canvasToBlob(canvas, mimeType, settings.jpgQuality);
        triggerBlobDownload(
          blob,
          `a4-photo-sheet-page-${activePage + 1}-${settings.dpi}dpi.${ext}`
        );
        flashStatus(`Downloaded ${ext.toUpperCase()} at ${exportWidthPx}×${exportHeightPx} px`);
        return;
      }

      // Multiple pages -> bundle cleanly into ZIP
      const zip = new JSZip();
      for (let i = 0; i < targetPages.length; i++) {
        const canvas = await renderA4SheetToCanvas(targetPages[i], layout, settings, {
          dpi: settings.dpi,
          pageIndex: i,
          totalPages: pages.length,
        });
        const blob = await canvasToBlob(canvas, mimeType, settings.jpgQuality);
        zip.file(`a4-photo-sheet-page-${i + 1}.${ext}`, blob);
      }
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      triggerBlobDownload(zipBlob, `a4-photo-sheets-${targetPages.length}pages-${settings.dpi}dpi.zip`);
      flashStatus(`Downloaded ${targetPages.length} ${ext.toUpperCase()} pages in ZIP`);
    } catch (err) {
      console.error('Export failed:', err);
      flashStatus('Export failed. Try fewer high-res images or 150 DPI.');
    } finally {
      setExportingFormat(null);
    }
  };

  const defaultCropAspect =
    settings.layoutPreset === 'passport-in'
      ? 35 / 45
      : settings.layoutPreset === 'passport-us'
        ? 1
        : undefined;

  return (
    <div
      className="space-y-4 sm:space-y-5"
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
          setIsFileDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsFileDragging(false);
      }}
      onDrop={handleDropZoneDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void addFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-bg-secondary/60 border border-border rounded-xl p-2.5 sm:p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn bp text-xs sm:text-sm py-2 px-3.5 gap-1.5"
            data-testid="a4-upload-btn"
          >
            <Upload className="w-4 h-4" /> Add Photos
          </button>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface border border-border text-[11px] sm:text-xs font-semibold text-text-secondary">
            <LayoutGrid className="w-3.5 h-3.5 text-accent" />
            {layout.label}
          </span>
          <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-surface border border-border text-xs font-mono font-semibold text-text-secondary">
            {exportWidthPx}×{exportHeightPx} px ({settings.dpi} DPI)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {photos.length > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              className="btn bs text-xs py-2 px-3 gap-1 text-red-600 dark:text-red-400"
            >
              <Trash2 className="w-3.5 h-3.5" /> Clear
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowPrintPreview(true)}
            disabled={expandedEntries.length === 0}
            className="btn bs text-xs sm:text-sm py-2 px-3 gap-1.5"
          >
            <Printer className="w-4 h-4" /> Print Preview
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-success/10 border border-success/20 text-success text-xs sm:text-sm font-medium">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
        {/* Left/Main Preview Canvas */}
        <div className="lg:col-span-8 space-y-4 min-w-0">
          {/* A4 Live Sheet Area */}
          <div
            className={`relative rounded-2xl border-2 border-dashed transition-colors p-3 sm:p-6 flex flex-col items-center justify-center min-h-[380px] ${
              isFileDragging
                ? 'border-accent bg-accent/10'
                : 'border-border bg-bg-secondary/50'
            }`}
          >
            {photos.length === 0 ? (
              <div className="text-center py-10 px-4 max-w-md space-y-4">
                <div className="w-16 h-16 mx-auto rounded-2xl bg-accent/10 text-accent flex items-center justify-center">
                  <ImageIcon className="w-8 h-8" />
                </div>
                <div>
                  <h2 className="text-lg sm:text-xl font-bold text-text-primary mb-1">
                    Upload Multiple Photos for Your A4 Sheet
                  </h2>
                  <p className="text-xs sm:text-sm text-text-secondary">
                    Drag & drop images here or click below. Auto-arrange in 2, 4, 6, 8, 10, or exact
                    35×45 mm passport layouts across multiple 300 DPI A4 pages.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="btn bp py-2.5 px-6 gap-2"
                >
                  <Plus className="w-4 h-4" /> Select Images
                </button>
                <div className="flex flex-wrap justify-center gap-2 text-[11px] text-text-muted pt-1">
                  <span className="px-2.5 py-1 rounded-full bg-surface border border-border">Portrait & Landscape</span>
                  <span className="px-2.5 py-1 rounded-full bg-surface border border-border">300 DPI Print Ready</span>
                  <span className="px-2.5 py-1 rounded-full bg-surface border border-border">PDF / JPG / PNG</span>
                </div>
              </div>
            ) : (
              <>
                {/* Live Proportional A4 Paper */}
                <div
                  className="relative shadow-2xl border border-gray-300 dark:border-gray-600 transition-all duration-200 overflow-hidden mx-auto"
                  style={{
                    width:
                      settings.orientation === 'landscape'
                        ? 'min(100%, 720px)'
                        : 'min(100%, 500px)',
                    aspectRatio: `${layout.pageWidthMm} / ${layout.pageHeightMm}`,
                    backgroundColor: settings.backgroundColor,
                  }}
                >
                  {layout.slots.map((slot, idx) => {
                    const entry = currentPageEntries[idx];
                    const leftPct = (slot.xMm / layout.pageWidthMm) * 100;
                    const topPct = (slot.yMm / layout.pageHeightMm) * 100;
                    const wPct = (slot.wMm / layout.pageWidthMm) * 100;
                    const hPct = (slot.hMm / layout.pageHeightMm) * 100;
                    const isDragTarget = entry && dragOverPhotoId === entry.photo.id;

                    return (
                      <div
                        key={slot.index}
                        draggable={Boolean(entry)}
                        onDragStart={(e) => {
                          if (!entry) return;
                          setDragPhotoId(entry.photo.id);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragOver={(e) => {
                          if (!entry || !dragPhotoId) return;
                          e.preventDefault();
                          setDragOverPhotoId(entry.photo.id);
                        }}
                        onDragLeave={() => setDragOverPhotoId(null)}
                        onDrop={(e) => {
                          if (e.dataTransfer?.files?.length) return;
                          e.preventDefault();
                          e.stopPropagation();
                          if (entry && dragPhotoId) {
                            reorderPhotos(dragPhotoId, entry.photo.id);
                          }
                          setDragPhotoId(null);
                          setDragOverPhotoId(null);
                        }}
                        onDragEnd={() => {
                          setDragPhotoId(null);
                          setDragOverPhotoId(null);
                        }}
                        style={{
                          left: `${leftPct}%`,
                          top: `${topPct}%`,
                          width: `${wPct}%`,
                          height: `${hPct}%`,
                          border: settings.borderEnabled
                            ? `${settings.borderWidthPx}px solid ${settings.borderColor}`
                            : undefined,
                          outline: settings.cutMarks ? '1px dashed rgba(156,163,175,0.65)' : undefined,
                          outlineOffset: settings.cutMarks ? '2px' : undefined,
                        }}
                        className={`group absolute overflow-hidden bg-white box-border transition-shadow ${
                          entry ? 'cursor-grab active:cursor-grabbing' : 'bg-gray-50/70'
                        } ${isDragTarget ? 'ring-2 ring-accent ring-offset-1 z-20' : ''}`}
                      >
                        {entry ? (
                          <>
                            <SlotThumbnail photo={entry.photo} fitMode={settings.fitMode} />

                            {/* Hover/Tap quick actions */}
                            <div className="absolute inset-x-0 bottom-0 p-1 flex items-center justify-center gap-1 bg-black/55 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingPhotoId(entry.photo.id);
                                }}
                                className="w-7 h-7 rounded-md bg-white/95 text-gray-900 hover:bg-accent hover:text-white flex items-center justify-center transition-colors"
                                title="Crop / Rotate / Resize"
                                aria-label="Crop, rotate, or resize photo"
                              >
                                <Crop className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleQuickRotate(entry.photo.id);
                                }}
                                className="w-7 h-7 rounded-md bg-white/95 text-gray-900 hover:bg-accent hover:text-white flex items-center justify-center transition-colors"
                                title="Rotate 90°"
                                aria-label="Rotate photo 90 degrees"
                              >
                                <RotateCw className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRemovePhoto(entry.photo.id);
                                }}
                                className="w-7 h-7 rounded-md bg-white/95 text-red-600 hover:bg-red-600 hover:text-white flex items-center justify-center transition-colors"
                                title="Remove photo"
                                aria-label="Remove photo"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="w-full h-full flex flex-col items-center justify-center text-gray-300 hover:text-accent hover:bg-accent/5 transition-colors text-[10px] font-medium gap-0.5"
                            title="Add photo to sheet"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">{idx + 1}</span>
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {settings.showPageNumber && pages.length > 1 && (
                    <div className="absolute bottom-1 inset-x-0 text-center text-[10px] font-semibold text-gray-500 pointer-events-none">
                      Page {activePage + 1} of {pages.length}
                    </div>
                  )}
                </div>

                {/* Pagination Bar */}
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={activePage === 0}
                    onClick={() => setActivePage((p) => Math.max(0, p - 1))}
                    className="btn bs text-xs py-1.5 px-3 gap-1"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" /> Prev
                  </button>
                  <div className="flex flex-wrap items-center justify-center gap-1">
                    {pages.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setActivePage(idx)}
                        className={`min-w-[32px] h-8 px-2 rounded-lg text-xs font-bold transition-colors ${
                          idx === activePage
                            ? 'bg-accent text-white shadow-xs'
                            : 'bg-surface border border-border text-text-secondary hover:border-accent/50'
                        }`}
                      >
                        {idx + 1}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={activePage >= pages.length - 1}
                    onClick={() => setActivePage((p) => Math.min(pages.length - 1, p + 1))}
                    className="btn bs text-xs py-1.5 px-3 gap-1"
                  >
                    Next <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="mt-2 text-[11px] text-text-muted text-center">
                  {expandedEntries.length} total photo {expandedEntries.length === 1 ? 'slot' : 'slots'} across{' '}
                  <strong>{pages.length}</strong> A4 {pages.length === 1 ? 'page' : 'pages'} • Drag photos to reorder
                </p>
              </>
            )}
          </div>

          {/* Photo Tray (Multi-Image Management + Drag Reorder + Copies) */}
          {photos.length > 0 && (
            <div className="bg-surface border border-border rounded-2xl p-3 sm:p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-text-primary flex items-center gap-2">
                  Uploaded Photos ({photos.length})
                  <span className="text-xs font-normal text-text-muted">• Drag to arrange order</span>
                </h3>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-xs font-bold text-accent hover:underline flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add more
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {photos.map((photo, index) => (
                  <div
                    key={photo.id}
                    draggable
                    onDragStart={() => setDragPhotoId(photo.id)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverPhotoId(photo.id);
                    }}
                    onDragLeave={() => setDragOverPhotoId(null)}
                    onDrop={(e) => {
                      if (e.dataTransfer?.files?.length) return;
                      e.preventDefault();
                      e.stopPropagation();
                      if (dragPhotoId) reorderPhotos(dragPhotoId, photo.id);
                      setDragPhotoId(null);
                      setDragOverPhotoId(null);
                    }}
                    onDragEnd={() => {
                      setDragPhotoId(null);
                      setDragOverPhotoId(null);
                    }}
                    className={`flex items-center gap-2.5 p-2 rounded-xl border bg-bg-secondary/40 transition-colors cursor-grab active:cursor-grabbing ${
                      dragOverPhotoId === photo.id ? 'border-accent bg-accent/10' : 'border-border'
                    }`}
                  >
                    <GripVertical className="w-4 h-4 text-text-muted shrink-0" />
                    <div className="w-12 h-12 rounded-lg overflow-hidden bg-white border border-border shrink-0">
                      <SlotThumbnail photo={photo} fitMode="cover" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold text-text-primary truncate">
                        {index + 1}. {photo.name}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <div className="inline-flex items-center rounded-md border border-border bg-surface overflow-hidden">
                          <button
                            type="button"
                            onClick={() => handleUpdateCopies(photo.id, -1)}
                            className="px-1.5 py-0.5 text-xs font-bold hover:bg-bg-secondary"
                            aria-label="Decrease copies"
                          >
                            −
                          </button>
                          <span className="px-1.5 text-[11px] font-mono font-bold text-text-primary">
                            ×{photo.copies}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleUpdateCopies(photo.id, 1)}
                            className="px-1.5 py-0.5 text-xs font-bold hover:bg-bg-secondary"
                            aria-label="Increase copies"
                          >
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleFillPageWithPhoto(photo.id)}
                          className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-accent/10 text-accent hover:bg-accent/20 inline-flex items-center gap-0.5"
                          title={`Repeat ${layout.capacity} times to fill one A4 page`}
                        >
                          <Copy className="w-2.5 h-2.5" /> Fill ({layout.capacity})
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditingPhotoId(photo.id)}
                        className="w-8 h-8 rounded-lg bg-surface border border-border hover:border-accent hover:text-accent flex items-center justify-center transition-colors"
                        title="Crop, Rotate & Resize"
                        aria-label={`Edit ${photo.name}`}
                      >
                        <Crop className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemovePhoto(photo.id)}
                        className="w-8 h-8 rounded-lg bg-surface border border-border hover:border-red-500 hover:text-red-500 flex items-center justify-center transition-colors"
                        title="Delete"
                        aria-label={`Remove ${photo.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Settings & Export Sidebar */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-surface border border-border rounded-2xl p-4 space-y-5">
            <div className="flex items-center gap-2 pb-2.5 border-b border-border">
              <SlidersHorizontal className="w-4 h-4 text-accent" />
              <h3 className="font-bold text-sm text-text-primary">Sheet Layout & Settings</h3>
            </div>

            {/* Orientation */}
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-wider text-text-muted">
                A4 Page Orientation
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['portrait', 'landscape'] as const).map((orient) => (
                  <button
                    key={orient}
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, orientation: orient }))}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-all flex flex-col items-center gap-0.5 ${
                      settings.orientation === orient
                        ? 'bg-accent text-white border-accent shadow-xs'
                        : 'bg-bg-secondary text-text-secondary border-border hover:border-accent/50'
                    }`}
                  >
                    <span className="capitalize">{orient}</span>
                    <span className={`text-[10px] font-mono ${settings.orientation === orient ? 'text-white/85' : 'text-text-muted'}`}>
                      {orient === 'portrait' ? '210×297 mm' : '297×210 mm'}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Layout Presets */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  Photos Per Page
                </label>
                {settings.layoutPreset === 'auto' && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-accent">
                    <Sparkles className="w-3 h-3" /> Auto Fit
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {LAYOUT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, layoutPreset: preset.id }))}
                    className={`py-2 px-2.5 rounded-xl border text-xs font-semibold transition-colors flex items-center justify-between gap-1 ${
                      settings.layoutPreset === preset.id
                        ? 'bg-[#111827] text-white border-[#111827]'
                        : 'bg-bg-secondary text-text-primary border-border hover:border-accent/50'
                    }`}
                  >
                    <span className="truncate">{preset.label}</span>
                    {preset.badge && (
                      <span
                        className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${
                          settings.layoutPreset === preset.id
                            ? 'bg-white/20 text-white'
                            : 'bg-accent/10 text-accent'
                        }`}
                      >
                        {preset.badge}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-text-muted">
                Slot size: <strong className="font-mono text-text-secondary">{layout.slotWidthMm.toFixed(1)}×{layout.slotHeightMm.toFixed(1)} mm</strong> ({layout.capacity}/page)
              </p>
            </div>

            {/* Image Fit Mode */}
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-wider text-text-muted">
                Image Fit Mode
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSettings((s) => ({ ...s, fitMode: 'cover' }))}
                  className={`py-2 rounded-xl border text-xs font-semibold transition-colors ${
                    settings.fitMode === 'cover'
                      ? 'bg-accent text-white border-accent'
                      : 'bg-bg-secondary text-text-secondary border-border hover:border-accent/50'
                  }`}
                >
                  Fill (Crop)
                </button>
                <button
                  type="button"
                  onClick={() => setSettings((s) => ({ ...s, fitMode: 'contain' }))}
                  className={`py-2 rounded-xl border text-xs font-semibold transition-colors ${
                    settings.fitMode === 'contain'
                      ? 'bg-accent text-white border-accent'
                      : 'bg-bg-secondary text-text-secondary border-border hover:border-accent/50'
                  }`}
                >
                  Fit Entire Photo
                </button>
              </div>
            </div>

            {/* Spacing & Margins */}
            <div className="space-y-3">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-semibold text-text-secondary">Page Margin</span>
                  <span className="font-mono font-bold text-text-primary">{settings.marginMm} mm</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={25}
                  step={1}
                  value={settings.marginMm}
                  onChange={(e) => setSettings((s) => ({ ...s, marginMm: Number(e.target.value) }))}
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-semibold text-text-secondary">Spacing Between Photos</span>
                  <span className="font-mono font-bold text-text-primary">{settings.spacingMm} mm</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={18}
                  step={0.5}
                  value={settings.spacingMm}
                  onChange={(e) => setSettings((s) => ({ ...s, spacingMm: Number(e.target.value) }))}
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>
            </div>

            {/* Border Toggle & Thickness */}
            <div className="space-y-3 pt-2 border-t border-border">
              <div className="flex items-center justify-between">
                <label htmlFor="toggle-border" className="text-xs font-bold text-text-primary">
                  Photo Border Frame
                </label>
                <button
                  id="toggle-border"
                  type="button"
                  role="switch"
                  aria-checked={settings.borderEnabled}
                  onClick={() => setSettings((s) => ({ ...s, borderEnabled: !s.borderEnabled }))}
                  className={`w-11 h-6 rounded-full transition-colors p-0.5 ${
                    settings.borderEnabled ? 'bg-accent' : 'bg-border'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                      settings.borderEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {settings.borderEnabled && (
                <div className="flex items-center gap-3">
                  <div className="flex-1">
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-text-secondary font-medium">Thickness</span>
                      <span className="font-mono font-bold">{settings.borderWidthPx}px</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={6}
                      step={1}
                      value={settings.borderWidthPx}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, borderWidthPx: Number(e.target.value) }))
                      }
                      className="w-full accent-[var(--color-accent)]"
                    />
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <span className="text-[10px] text-text-muted">Color</span>
                    <input
                      type="color"
                      value={settings.borderColor}
                      onChange={(e) => setSettings((s) => ({ ...s, borderColor: e.target.value }))}
                      className="w-9 h-8 rounded-lg border border-border cursor-pointer bg-transparent p-0.5"
                      aria-label="Border color"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between">
                <label htmlFor="toggle-cutmarks" className="text-xs font-semibold text-text-secondary">
                  Scissor Cut Marks
                </label>
                <input
                  id="toggle-cutmarks"
                  type="checkbox"
                  checked={settings.cutMarks}
                  onChange={(e) => setSettings((s) => ({ ...s, cutMarks: e.target.checked }))}
                  className="w-4 h-4 accent-[var(--color-accent)]"
                />
              </div>

              <div className="flex items-center justify-between">
                <label htmlFor="toggle-pagenum" className="text-xs font-semibold text-text-secondary">
                  Show Page Numbers
                </label>
                <input
                  id="toggle-pagenum"
                  type="checkbox"
                  checked={settings.showPageNumber}
                  onChange={(e) => setSettings((s) => ({ ...s, showPageNumber: e.target.checked }))}
                  className="w-4 h-4 accent-[var(--color-accent)]"
                />
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text-secondary">Sheet Background</span>
                <div className="flex items-center gap-1.5">
                  {['#ffffff', '#f3f4f6', '#e0f2fe'].map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setSettings((s) => ({ ...s, backgroundColor: hex }))}
                      className={`w-6 h-6 rounded-full border ${
                        settings.backgroundColor === hex ? 'ring-2 ring-accent border-accent' : 'border-gray-300'
                      }`}
                      style={{ backgroundColor: hex }}
                      aria-label={`Set background ${hex}`}
                    />
                  ))}
                  <input
                    type="color"
                    value={settings.backgroundColor}
                    onChange={(e) => setSettings((s) => ({ ...s, backgroundColor: e.target.value }))}
                    className="w-7 h-6 rounded border border-border cursor-pointer bg-transparent"
                    aria-label="Custom background color"
                  />
                </div>
              </div>
            </div>

            {/* Print Quality (DPI) */}
            <div className="space-y-2 pt-2 border-t border-border">
              <label className="text-xs font-bold uppercase tracking-wider text-text-muted">
                Export Print Quality
              </label>
              <div className="grid grid-cols-2 gap-2">
                {([300, 150] as const).map((dpi) => (
                  <button
                    key={dpi}
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, dpi }))}
                    className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-colors ${
                      settings.dpi === dpi
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-bg-secondary text-text-secondary border-border hover:border-emerald-500/50'
                    }`}
                  >
                    {dpi} DPI {dpi === 300 ? '(HD Print)' : '(Fast)'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Export Card */}
          <div className="bg-surface border border-border rounded-2xl p-4 space-y-2.5">
            <h3 className="font-bold text-sm text-text-primary flex items-center justify-between">
              <span>Download {pages.length > 1 ? `All ${pages.length} Pages` : 'A4 Sheet'}</span>
              <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                {settings.dpi} DPI
              </span>
            </h3>

            <button
              type="button"
              disabled={expandedEntries.length === 0 || exportingFormat !== null}
              onClick={() => void handleExport('pdf', false)}
              className="w-full btn bp py-2.5 text-sm gap-2"
              data-testid="a4-download-pdf"
            >
              {exportingFormat === 'pdf' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              Download PDF {pages.length > 1 ? `(${pages.length} Pages)` : '(A4)'}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={expandedEntries.length === 0 || exportingFormat !== null}
                onClick={() => void handleExport('jpg', false)}
                className="btn bs py-2 text-xs sm:text-sm gap-1.5"
                data-testid="a4-download-jpg"
              >
                {exportingFormat === 'jpg' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                JPG {pages.length > 1 ? '(ZIP)' : ''}
              </button>
              <button
                type="button"
                disabled={expandedEntries.length === 0 || exportingFormat !== null}
                onClick={() => void handleExport('png', false)}
                className="btn bs py-2 text-xs sm:text-sm gap-1.5"
                data-testid="a4-download-png"
              >
                {exportingFormat === 'png' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                PNG {pages.length > 1 ? '(ZIP)' : ''}
              </button>
            </div>

            {pages.length > 1 && (
              <div className="pt-1 flex items-center justify-center gap-3 text-[11px]">
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExport('jpg', true)}
                  className="text-accent font-semibold hover:underline"
                >
                  Page {activePage + 1} JPG
                </button>
                <span className="text-text-muted">•</span>
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExport('png', true)}
                  className="text-accent font-semibold hover:underline"
                >
                  Page {activePage + 1} PNG
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={expandedEntries.length === 0}
              onClick={() => setShowPrintPreview(true)}
              className="w-full py-2.5 rounded-xl bg-[#111827] hover:bg-black text-white text-xs sm:text-sm font-semibold disabled:opacity-50 flex items-center justify-center gap-2 transition-colors"
            >
              <Printer className="w-4 h-4" /> Open Print Preview
            </button>
          </div>
        </div>
      </div>

      {/* Crop / Rotate / Resize Modal */}
      {editingPhoto && (
        <ImageEditModal
          photo={editingPhoto}
          defaultAspect={defaultCropAspect}
          onSave={(updated) => {
            setPhotos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
            setEditingPhotoId(null);
            flashStatus('Photo edits applied');
          }}
          onClose={() => setEditingPhotoId(null)}
        />
      )}

      {/* Multi-Page Print Preview Modal */}
      {showPrintPreview && (
        <PrintPreviewModal
          pages={pages}
          layout={layout}
          settings={settings}
          onDownloadPdf={() => void handleExport('pdf', false)}
          onClose={() => setShowPrintPreview(false)}
        />
      )}
    </div>
  );
}
