import React, { useState, useRef, useEffect } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  CheckCircle2,
  Crop,
  Download,
  Edit3,
  ImagePlus,
  Italic,
  Maximize2,
  PenTool,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  EditableAlign,
  EditableDividerBlock,
  EditableImageBlock,
  EditableParagraphBlock,
  EditableTableBlock,
  EditableWordBlock,
  EditableWordDocument,
  EditableWordPage,
  ExactDetectedImageRegion,
  ExactDetectedTextRegion,
  ExactImageAnnotation,
  ExactTextAnnotation,
  PdfToWordStats,
} from '../utils/pdfToWord';
import SignaturePadModal, {
  cropRegionFromDataUrl,
  fileToPngAsset,
  type PngAsset,
} from './SignaturePadModal';

interface EditableWordPreviewProps {
  editableDoc: EditableWordDocument;
  stats: PdfToWordStats;
  isDirty: boolean;
  openPopupSignal?: number;
  onChange: (nextDoc: EditableWordDocument) => void;
  onReset: () => void;
  onDownload?: () => void;
  onStartOver?: () => void;
  isDownloading?: boolean;
}

function updateBlockInTree(
  blocks: EditableWordBlock[],
  targetId: string,
  updater: (b: EditableWordBlock) => EditableWordBlock | null
): EditableWordBlock[] {
  const out: EditableWordBlock[] = [];
  for (const b of blocks) {
    if (b.id === targetId) {
      const updated = updater(b);
      if (updated) out.push(updated);
      continue;
    }
    if (b.kind === 'table') {
      out.push({
        ...b,
        rows: b.rows.map((r) => ({
          ...r,
          cells: r.cells.map((c) => ({
            ...c,
            blocks: updateBlockInTree(c.blocks, targetId, updater),
          })),
        })),
      });
    } else {
      out.push(b);
    }
  }
  return out;
}

function insertBlockAfterInTree(
  blocks: EditableWordBlock[],
  afterId: string,
  newBlock: EditableWordBlock
): EditableWordBlock[] {
  const out: EditableWordBlock[] = [];
  for (const b of blocks) {
    if (b.kind === 'table') {
      out.push({
        ...b,
        rows: b.rows.map((r) => ({
          ...r,
          cells: r.cells.map((c) => ({
            ...c,
            blocks: insertBlockAfterInTree(c.blocks, afterId, newBlock),
          })),
        })),
      });
    } else {
      out.push(b);
    }
    if (b.id === afterId) {
      out.push(newBlock);
    }
  }
  return out;
}

interface AutoTextareaProps {
  value: string;
  onChange: (val: string) => void;
  onFocus: () => void;
  className?: string;
  style?: React.CSSProperties;
  placeholder?: string;
}

function AutoResizeTextarea({
  value,
  onChange,
  onFocus,
  className = '',
  style,
  placeholder,
}: AutoTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);

  const syncHeight = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextH = `${Math.max(22, el.scrollHeight)}px`;
    if (el.style.height !== nextH) {
      el.style.height = nextH;
    }
  };

  useEffect(() => {
    syncHeight();
  }, [value, style?.fontSize]);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let rafId = 0;
    const ro = new ResizeObserver(() => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        syncHeight();
      });
    });
    ro.observe(el);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      onFocus={onFocus}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      spellCheck={false}
      style={style}
      className={`w-full resize-none overflow-hidden bg-transparent border border-transparent hover:border-blue-300/80 focus:border-blue-500 focus:bg-blue-50/35 focus:outline-none rounded px-1 py-0.5 transition-colors leading-snug ${className}`}
    />
  );
}

interface BlockRendererProps {
  block: EditableWordBlock;
  focusedId: string | null;
  onFocusBlock: (id: string) => void;
  onUpdateBlock: (id: string, updater: (b: EditableWordBlock) => EditableWordBlock | null) => void;
  onInsertAfter: (afterId: string) => void;
  onReplaceImageBlock?: (blockId: string) => void;
  onDrawSignForBlock?: (blockId: string) => void;
  compactScale?: number;
}

function BlockRenderer({
  block,
  focusedId,
  onFocusBlock,
  onUpdateBlock,
  onInsertAfter,
  onReplaceImageBlock,
  onDrawSignForBlock,
  compactScale = 1,
}: BlockRendererProps) {
  if (block.kind === 'paragraph') {
    const p = block as EditableParagraphBlock;
    const isFocused = focusedId === p.id;
    const combinedText = p.spans.map((s) => s.text).join('');
    const primarySpan = p.spans.find((s) => s.text.trim().length > 0) || p.spans[0];
    const baseSizePt = primarySpan?.fontSize || 10.5;
    const displayFontPx = Math.max(10, Math.min(34, Math.round(baseSizePt * 1.15 * compactScale)));
    const isBold = Boolean(p.headingLevel) || Boolean(primarySpan?.bold);
    const isItalic = Boolean(primarySpan?.italic);
    const textColor =
      primarySpan?.colorHex && primarySpan.colorHex.toUpperCase() !== 'FFFFFF'
        ? `#${primarySpan.colorHex}`
        : '#0F172A';

    const handleTextChange = (nextText: string) => {
      onUpdateBlock(p.id, (prev) => {
        if (prev.kind !== 'paragraph') return prev;
        const base = prev.spans.find((s) => s.text.trim().length > 0) || prev.spans[0] || {
          id: `${p.id}_s0`,
          text: '',
          bold: false,
          italic: false,
          mono: false,
          fontSize: 10.5,
        };
        return {
          ...prev,
          spans: [{ ...base, text: nextText }],
        };
      });
    };

    const toggleStyle = (field: 'bold' | 'italic') => {
      onUpdateBlock(p.id, (prev) => {
        if (prev.kind !== 'paragraph') return prev;
        const curVal = prev.spans.some((s) => s[field]);
        return {
          ...prev,
          headingLevel: field === 'bold' && curVal ? undefined : prev.headingLevel,
          spans: prev.spans.map((s) => ({ ...s, [field]: !curVal })),
        };
      });
    };

    const setAlignment = (align: EditableAlign) => {
      onUpdateBlock(p.id, (prev) => {
        if (prev.kind !== 'paragraph') return prev;
        return { ...prev, alignment: align };
      });
    };

    return (
      <div
        className="relative group"
        style={{
          marginLeft: p.indentLeftPt ? `${Math.min(72, Math.round(p.indentLeftPt * 0.65 * compactScale))}px` : undefined,
          borderBottom: p.bottomBorderColor ? `1.5px solid #${p.bottomBorderColor}` : undefined,
          paddingBottom: p.bottomBorderColor ? '2px' : undefined,
        }}
      >
        {isFocused && (
          <div className="flex items-center gap-0.5 mb-1 px-1.5 py-0.5 rounded-md bg-slate-800 text-white text-[11px] w-fit shadow-md z-10">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                toggleStyle('bold');
              }}
              title="Toggle Bold"
              className={`p-1 rounded hover:bg-slate-700 ${isBold ? 'bg-blue-600 text-white' : ''}`}
            >
              <Bold className="w-3 h-3" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                toggleStyle('italic');
              }}
              title="Toggle Italic"
              className={`p-1 rounded hover:bg-slate-700 ${isItalic ? 'bg-blue-600 text-white' : ''}`}
            >
              <Italic className="w-3 h-3" />
            </button>
            <span className="w-px h-3.5 bg-slate-600 mx-0.5" />
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setAlignment('left');
              }}
              title="Align Left"
              className={`p-1 rounded hover:bg-slate-700 ${p.alignment === 'left' ? 'bg-blue-600' : ''}`}
            >
              <AlignLeft className="w-3 h-3" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setAlignment('center');
              }}
              title="Align Center"
              className={`p-1 rounded hover:bg-slate-700 ${p.alignment === 'center' ? 'bg-blue-600' : ''}`}
            >
              <AlignCenter className="w-3 h-3" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setAlignment('right');
              }}
              title="Align Right"
              className={`p-1 rounded hover:bg-slate-700 ${p.alignment === 'right' ? 'bg-blue-600' : ''}`}
            >
              <AlignRight className="w-3 h-3" />
            </button>
            <span className="w-px h-3.5 bg-slate-600 mx-0.5" />
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onInsertAfter(p.id);
              }}
              title="Add line below"
              className="p-1 rounded hover:bg-slate-700"
            >
              <Plus className="w-3 h-3" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onUpdateBlock(p.id, () => null);
              }}
              title="Delete block"
              className="p-1 rounded hover:bg-red-600 text-red-300 hover:text-white"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        )}

        <AutoResizeTextarea
          value={combinedText}
          onFocus={() => onFocusBlock(p.id)}
          onChange={handleTextChange}
          placeholder="Click to type..."
          style={{
            fontSize: `${displayFontPx}px`,
            fontWeight: isBold ? 700 : 400,
            fontStyle: isItalic ? 'italic' : 'normal',
            fontFamily: primarySpan?.mono ? 'ui-monospace, SFMono-Regular, monospace' : 'inherit',
            textAlign: p.alignment,
            color: textColor,
          }}
        />
      </div>
    );
  }

  if (block.kind === 'divider') {
    const div = block as EditableDividerBlock;
    return (
      <div className="py-1 flex items-center gap-2 group">
        <hr
          className="flex-1 border-0"
          style={{
            borderTop: `1.5px ${div.dashed ? 'dashed' : 'solid'} #${div.colorHex || '94A3B8'}`,
          }}
        />
      </div>
    );
  }

  if (block.kind === 'image') {
    const img = block as EditableImageBlock;
    const isFocused = focusedId === img.id;
    const justifyClass =
      img.alignment === 'center'
        ? 'justify-center'
        : img.alignment === 'right'
        ? 'justify-end'
        : 'justify-start';

    const scaleImage = (factor: number) => {
      onUpdateBlock(img.id, (prev) => {
        if (prev.kind !== 'image') return prev;
        const nextW = Math.max(24, Math.min(720, Math.round(prev.widthPx * factor)));
        const ratio = prev.heightPx / Math.max(1, prev.widthPx);
        return {
          ...prev,
          widthPx: nextW,
          heightPx: Math.max(16, Math.round(nextW * ratio)),
        };
      });
    };

    const setImgAlign = (alignment: EditableAlign) => {
      onUpdateBlock(img.id, (prev) => (prev.kind === 'image' ? { ...prev, alignment } : prev));
    };

    return (
      <div className="py-1 space-y-1">
        {isFocused && (
          <div className={`flex ${justifyClass}`}>
            <div className="flex flex-wrap items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-slate-800 text-white text-[11px] w-fit shadow-md z-10">
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  scaleImage(0.85);
                }}
                title="Smaller image"
                className="px-1.5 py-0.5 rounded hover:bg-slate-700 font-bold cursor-pointer"
              >
                -
              </button>
              <span className="text-[10px] text-slate-300 px-1">{Math.round(img.widthPx)}px</span>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  scaleImage(1.18);
                }}
                title="Larger image"
                className="px-1.5 py-0.5 rounded hover:bg-slate-700 font-bold cursor-pointer"
              >
                +
              </button>
              <span className="w-px h-3.5 bg-slate-600 mx-0.5" />
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setImgAlign('left');
                }}
                title="Align Left"
                className={`p-1 rounded hover:bg-slate-700 cursor-pointer ${img.alignment === 'left' ? 'bg-blue-600' : ''}`}
              >
                <AlignLeft className="w-3 h-3" />
              </button>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setImgAlign('center');
                }}
                title="Align Center"
                className={`p-1 rounded hover:bg-slate-700 cursor-pointer ${img.alignment === 'center' ? 'bg-blue-600' : ''}`}
              >
                <AlignCenter className="w-3 h-3" />
              </button>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setImgAlign('right');
                }}
                title="Align Right"
                className={`p-1 rounded hover:bg-slate-700 cursor-pointer ${img.alignment === 'right' ? 'bg-blue-600' : ''}`}
              >
                <AlignRight className="w-3 h-3" />
              </button>
              <span className="w-px h-3.5 bg-slate-600 mx-0.5" />
              {onReplaceImageBlock && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onReplaceImageBlock(img.id);
                  }}
                  title="Replace image / logo"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-slate-700 cursor-pointer"
                >
                  <ImagePlus className="w-3 h-3" />
                  Replace
                </button>
              )}
              {onDrawSignForBlock && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onDrawSignForBlock(img.id);
                  }}
                  title="Replace with drawn signature"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-slate-700 cursor-pointer"
                >
                  <PenTool className="w-3 h-3" />
                  Sign
                </button>
              )}
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onUpdateBlock(img.id, () => null);
                }}
                title="Remove image"
                className="p-1 rounded hover:bg-red-600 text-red-300 hover:text-white cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}
        <div className={`flex ${justifyClass} relative group`}>
          <div
            onClick={() => onFocusBlock(img.id)}
            title="Click to resize, align, replace, or remove"
            className={`relative inline-block rounded border p-0.5 transition-colors cursor-pointer ${
              isFocused ? 'border-blue-500 ring-2 ring-blue-500/25' : 'border-transparent group-hover:border-slate-300'
            }`}
          >
            <img
              src={img.previewDataUrl}
              alt="Extracted document graphic"
              style={{
                maxWidth: '100%',
                width: `${Math.max(24, Math.round(img.widthPx * 0.85 * compactScale))}px`,
                height: 'auto',
              }}
              className="object-contain rounded-xs block"
            />
          </div>
        </div>
      </div>
    );
  }

  if (block.kind === 'table') {
    const tbl = block as EditableTableBlock;
    const total = Math.max(1, tbl.columnWidthsTwips.reduce((s, w) => s + w, 0));

    return (
      <div className="my-1.5 overflow-x-auto">
        <table className="w-full border-collapse table-fixed">
          <colgroup>
            {tbl.columnWidthsTwips.map((w, i) => (
              <col key={i} style={{ width: `${((w / total) * 100).toFixed(2)}%` }} />
            ))}
          </colgroup>
          <tbody>
            {tbl.rows.map((row) => (
              <tr key={row.id}>
                {row.cells.map((cell) => {
                  const showBorder = (!cell.noBorders && !tbl.borderless) || Boolean(cell.borderColor);
                  const borderCss = showBorder
                    ? `1px ${cell.borderStyle === 'dashed' ? 'dashed' : 'solid'} #${cell.borderColor || 'CBD5E1'}`
                    : '1px dotted rgba(148, 163, 184, 0.25)';

                  return (
                    <td
                      key={cell.id}
                      style={{
                        border: borderCss,
                        backgroundColor: cell.backgroundFill ? `#${cell.backgroundFill}` : undefined,
                        verticalAlign: cell.verticalAlign === 'center' ? 'middle' : cell.verticalAlign === 'bottom' ? 'bottom' : 'top',
                        padding: tbl.isLayoutColumns ? '4px 6px' : '5px 7px',
                      }}
                    >
                      <div className="space-y-0.5">
                        {cell.blocks.map((childBlock) => (
                          <BlockRenderer
                            key={childBlock.id}
                            block={childBlock}
                            focusedId={focusedId}
                            onFocusBlock={onFocusBlock}
                            onUpdateBlock={onUpdateBlock}
                            onInsertAfter={onInsertAfter}
                            onReplaceImageBlock={onReplaceImageBlock}
                            onDrawSignForBlock={onDrawSignForBlock}
                            compactScale={compactScale}
                          />
                        ))}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return null;
}

interface ExactSnapshotPageEditorProps {
  pg: EditableWordPage;
  totalPages: number;
  pageRenderWidthPx: number;
  activeTool: 'edit' | 'crop_area';
  onFinishCropTool: () => void;
  onUpdateAnnotations: (annotations: ExactTextAnnotation[]) => void;
  onUpdateImageAnnotations: (imageAnnotations: ExactImageAnnotation[]) => void;
  onReplaceExactImage: (target: { pageNumber: number; regionId?: string; imgAnnId?: string }) => void;
  onDrawSignExactImage: (target: { pageNumber: number; regionId?: string; imgAnnId?: string }) => void;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const b64 = dataUrl.split(',')[1] || '';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function ExactSnapshotPageEditor({
  pg,
  totalPages,
  pageRenderWidthPx,
  activeTool,
  onFinishCropTool,
  onUpdateAnnotations,
  onUpdateImageAnnotations,
  onReplaceExactImage,
  onDrawSignExactImage,
}: ExactSnapshotPageEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const freeInputRef = useRef<HTMLInputElement>(null);
  const [measuredWidthPx, setMeasuredWidthPx] = useState(pageRenderWidthPx);
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [focusedRegionId, setFocusedRegionId] = useState<string | null>(null);
  const [selectedImgId, setSelectedImgId] = useState<string | null>(null);

  // Drag-select area state (for cropping/editing any logo or signature on scanned PDFs)
  const [cropRect, setCropRect] = useState<{ startX: number; startY: number; curX: number; curY: number } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      setMeasuredWidthPx(pageRenderWidthPx);
      return;
    }
    let rafId = 0;
    const updateWidth = () => {
      const nextW = Math.round(el.getBoundingClientRect().width);
      if (nextW > 0) {
        setMeasuredWidthPx((prev) => (prev === nextW ? prev : nextW));
      }
    };
    updateWidth();
    const ro = new ResizeObserver(() => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        updateWidth();
      });
    });
    ro.observe(el);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [pageRenderWidthPx]);

  const annotations = pg.textAnnotations || [];
  const detectedRegions = pg.detectedTextRegions || [];
  const detectedImages = pg.detectedImageRegions || [];
  const imageAnns = pg.imageAnnotations || [];

  const pxPerPt = measuredWidthPx / Math.max(1, pg.pageWidthPt);
  const pageRenderHeightPx = measuredWidthPx * (pg.pageHeightPt / Math.max(1, pg.pageWidthPt));

  // Separate text overrides vs custom free text
  const regionMap = new Map<string, ExactTextAnnotation>();
  const customAnnotations: ExactTextAnnotation[] = [];
  for (const ann of annotations) {
    if (ann.id.startsWith('reg_')) {
      regionMap.set(ann.id.slice(4), ann);
    } else {
      customAnnotations.push(ann);
    }
  }

  // Separate detected image overrides vs custom/cropped image annotations
  const imgRegionMap = new Map<string, ExactImageAnnotation>();
  const customImageAnns: ExactImageAnnotation[] = [];
  for (const im of imageAnns) {
    if (im.id.startsWith('imgreg_')) {
      imgRegionMap.set(im.id.slice(7), im);
    } else {
      customImageAnns.push(im);
    }
  }

  const ensureDetectedImageOverride = (reg: ExactDetectedImageRegion): ExactImageAnnotation => {
    const existing = imgRegionMap.get(reg.id);
    if (existing) return existing;
    return {
      id: `imgreg_${reg.id}`,
      xPct: reg.xPct,
      yPct: reg.yPct,
      wPct: reg.wPct,
      hPct: reg.hPct,
      origXPct: reg.xPct,
      origYPct: reg.yPct,
      origWPct: reg.wPct,
      origHPct: reg.hPct,
      origBgHex: reg.bgHex || 'FFFFFF',
      imageDataUrl: reg.previewDataUrl,
      pngBytes: dataUrlToBytes(reg.previewDataUrl),
      maskOriginal: true,
      label: reg.label,
    };
  };

  const upsertImgAnnotation = (nextAnn: ExactImageAnnotation) => {
    const exists = imageAnns.some((a) => a.id === nextAnn.id);
    onUpdateImageAnnotations(
      exists ? imageAnns.map((a) => (a.id === nextAnn.id ? nextAnn : a)) : [...imageAnns, nextAnn]
    );
  };

  const startMoveOrResizeImg = (
    e: React.PointerEvent,
    mode: 'move' | 'resize_se' | 'resize_e' | 'resize_s',
    baseAnn: ExactImageAnnotation,
    isUntouchedDetected: boolean
  ) => {
    e.stopPropagation();
    e.preventDefault();
    setSelectedAnnId(null);
    setFocusedRegionId(null);
    setSelectedImgId(baseAnn.id);

    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const origX = baseAnn.xPct;
    const origY = baseAnn.yPct;
    const origW = baseAnn.wPct;
    const origH = baseAnn.hPct;
    const aspectRatioPct = origH / Math.max(0.5, origW);
    let movedEnough = false;

    const onPointerMove = (ev: PointerEvent) => {
      const dxPx = ev.clientX - startClientX;
      const dyPx = ev.clientY - startClientY;
      if (!movedEnough && Math.hypot(dxPx, dyPx) < 2.5) return;
      movedEnough = true;

      const dxPct = (dxPx / rect.width) * 100;
      const dyPct = (dyPx / rect.height) * 100;

      let nextX = origX;
      let nextY = origY;
      let nextW = origW;
      let nextH = origH;

      if (mode === 'move') {
        nextX = Math.max(0, Math.min(100 - origW, origX + dxPct));
        nextY = Math.max(0, Math.min(100 - origH, origY + dyPct));
      } else if (mode === 'resize_se') {
        nextW = Math.max(2, Math.min(100 - origX, origW + dxPct));
        nextH = Math.max(1.5, Math.min(100 - origY, nextW * aspectRatioPct));
        if (origY + nextH > 100) {
          nextH = 100 - origY;
          nextW = nextH / Math.max(0.1, aspectRatioPct);
        }
      } else if (mode === 'resize_e') {
        nextW = Math.max(2, Math.min(100 - origX, origW + dxPct));
      } else if (mode === 'resize_s') {
        nextH = Math.max(1.5, Math.min(100 - origY, origH + dyPct));
      }

      const updated: ExactImageAnnotation = {
        ...baseAnn,
        xPct: nextX,
        yPct: nextY,
        wPct: nextW,
        hPct: nextH,
      };
      upsertImgAnnotation(updated);
    };

    const onPointerUp = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      if (!movedEnough && isUntouchedDetected) {
        // Selected cleanly without dirtying the document yet
        setSelectedImgId(baseAnn.id);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  const handleRegionChange = (reg: ExactDetectedTextRegion, nextText: string) => {
    const annId = `reg_${reg.id}`;
    const existingIdx = annotations.findIndex((a) => a.id === annId);

    // If user restores exact original text, remove override cleanly so original crisp glyph renders
    if (nextText === reg.text) {
      if (existingIdx !== -1) {
        onUpdateAnnotations(annotations.filter((a) => a.id !== annId));
      }
      return;
    }

    const updatedAnn: ExactTextAnnotation =
      existingIdx !== -1
        ? { ...annotations[existingIdx], text: nextText }
        : {
            id: annId,
            xPct: reg.xPct,
            yPct: reg.yPct,
            wPct: reg.wPct,
            hPct: reg.hPct,
            text: nextText,
            fontSizePt: reg.fontSizePt,
            bold: reg.bold,
            italic: reg.italic,
            colorHex: reg.colorHex && reg.colorHex !== 'FFFFFF' ? reg.colorHex : '0F172A',
            bgHex: reg.bgHex || 'FFFFFF',
            align: 'left',
          };

    if (existingIdx !== -1) {
      onUpdateAnnotations(annotations.map((a, idx) => (idx === existingIdx ? updatedAnn : a)));
    } else {
      onUpdateAnnotations([...annotations, updatedAnn]);
    }
    setSelectedAnnId(annId);
    setSelectedImgId(null);
  };

  // Direct click on any blank/scanned area drops a cursor input directly where clicked
  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (activeTool === 'crop_area') return;
    if (e.target !== containerRef.current) return;
    setSelectedImgId(null);
    const rect = containerRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const clickXPct = Math.max(0, Math.min(90, ((e.clientX - rect.left) / rect.width) * 100));
    const clickYPct = Math.max(0, Math.min(96, ((e.clientY - rect.top) / rect.height) * 100));
    const newId = `free_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

    const newAnn: ExactTextAnnotation = {
      id: newId,
      xPct: clickXPct,
      yPct: Math.max(0, clickYPct - 0.8),
      wPct: 24,
      hPct: 2.0,
      text: '',
      fontSizePt: 10.5,
      bold: false,
      italic: false,
      colorHex: '0F172A',
      bgHex: 'FFFFFF',
      align: 'left',
    };
    onUpdateAnnotations([...annotations, newAnn]);
    setSelectedAnnId(newId);
    setFocusedRegionId(null);
    window.setTimeout(() => freeInputRef.current?.focus(), 20);
  };

  const handleCropOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool !== 'crop_area' || !containerRef.current) return;
    e.preventDefault();
    const rect = containerRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const xPct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
    setCropRect({ startX: xPct, startY: yPct, curX: xPct, curY: yPct });

    const onMove = (ev: PointerEvent) => {
      const nx = Math.max(0, Math.min(100, ((ev.clientX - rect.left) / rect.width) * 100));
      const ny = Math.max(0, Math.min(100, ((ev.clientY - rect.top) / rect.height) * 100));
      setCropRect((prev) => (prev ? { ...prev, curX: nx, curY: ny } : null));
    };

    const onUp = async (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const endX = Math.max(0, Math.min(100, ((ev.clientX - rect.left) / rect.width) * 100));
      const endY = Math.max(0, Math.min(100, ((ev.clientY - rect.top) / rect.height) * 100));
      const rx = Math.min(xPct, endX);
      const ry = Math.min(yPct, endY);
      const rw = Math.abs(endX - xPct);
      const rh = Math.abs(endY - yPct);
      setCropRect(null);

      if (rw >= 2 && rh >= 1.5 && pg.snapshotDataUrl) {
        const asset = await cropRegionFromDataUrl(pg.snapshotDataUrl, rx, ry, rw, rh);
        if (asset) {
          const newId = `imgfree_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
          const newImgAnn: ExactImageAnnotation = {
            id: newId,
            xPct: rx,
            yPct: ry,
            wPct: rw,
            hPct: rh,
            origXPct: rx,
            origYPct: ry,
            origWPct: rw,
            origHPct: rh,
            origBgHex: asset.edgeBgHex || 'FFFFFF',
            imageDataUrl: asset.dataUrl,
            pngBytes: asset.pngBytes,
            maskOriginal: true,
            label: 'Selected Logo / Sign',
          };
          onUpdateImageAnnotations([...imageAnns, newImgAnn]);
          setSelectedImgId(newId);
          setSelectedAnnId(null);
        }
      }
      onFinishCropTool();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const updateAnn = (id: string, patch: Partial<ExactTextAnnotation>) => {
    onUpdateAnnotations(annotations.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  };

  const removeAnn = (id: string) => {
    onUpdateAnnotations(annotations.filter((a) => a.id !== id));
    if (selectedAnnId === id) setSelectedAnnId(null);
  };

  const selectedAnn = annotations.find((a) => a.id === selectedAnnId) || null;
  const activeCustomSelectedId = selectedAnnId && !selectedAnnId.startsWith('reg_') ? selectedAnnId : null;

  // Determine currently selected image (either existing override, custom image, or untouched detected region)
  let selectedImgContext: { ann: ExactImageAnnotation; isDetected: boolean; hasOverride: boolean } | null = null;
  if (selectedImgId) {
    const existingAnn = imageAnns.find((a) => a.id === selectedImgId);
    if (existingAnn) {
      selectedImgContext = {
        ann: existingAnn,
        isDetected: existingAnn.id.startsWith('imgreg_'),
        hasOverride: true,
      };
    } else if (selectedImgId.startsWith('imgreg_')) {
      const reg = detectedImages.find((r) => r.id === selectedImgId.slice(7));
      if (reg) {
        selectedImgContext = {
          ann: ensureDetectedImageOverride(reg),
          isDetected: true,
          hasOverride: false,
        };
      }
    }
  }

  return (
    <div
      className="bg-white text-slate-900 border border-slate-300/90 rounded-xl shadow-sm p-2.5 sm:p-3.5 space-y-2 mx-auto"
      style={{ width: `${pageRenderWidthPx + 24}px`, minWidth: `${pageRenderWidthPx + 24}px` }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1.5 text-[11px] font-semibold text-slate-600">
        <span>
          Page {pg.pageNumber} of {totalPages} • Click text to type, or click any logo/image/sign to move, resize, replace, or delete
        </span>

        {selectedImgContext && (
          <div className="flex flex-wrap items-center gap-1 bg-slate-900 text-white px-2 py-1 rounded-md">
            <span className="text-[10px] text-blue-300 font-semibold px-1">
              {selectedImgContext.ann.label || 'Image / Sign'}
            </span>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                const id = selectedImgContext!.ann.id;
                onReplaceExactImage(
                  id.startsWith('imgreg_')
                    ? { pageNumber: pg.pageNumber, regionId: id.slice(7) }
                    : { pageNumber: pg.pageNumber, imgAnnId: id }
                );
              }}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-700 hover:bg-blue-600 text-white cursor-pointer"
              title="Replace with another image or logo"
            >
              <ImagePlus className="w-3 h-3" />
              Replace
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                const id = selectedImgContext!.ann.id;
                onDrawSignExactImage(
                  id.startsWith('imgreg_')
                    ? { pageNumber: pg.pageNumber, regionId: id.slice(7) }
                    : { pageNumber: pg.pageNumber, imgAnnId: id }
                );
              }}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-700 hover:bg-blue-600 text-white cursor-pointer"
              title="Draw a new signature here"
            >
              <PenTool className="w-3 h-3" />
              Draw Sign
            </button>
            {selectedImgContext.ann.origWPct && (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  const base = selectedImgContext!.ann;
                  upsertImgAnnotation({
                    ...base,
                    maskOriginal: base.maskOriginal === false ? true : false,
                  });
                }}
                className={`px-1.5 py-0.5 rounded cursor-pointer ${
                  selectedImgContext.ann.maskOriginal !== false
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-700 text-slate-200'
                }`}
                title="Hide or show original PDF graphic underneath"
              >
                {selectedImgContext.ann.maskOriginal !== false ? 'Mask Orig: On' : 'Mask Orig: Off'}
              </button>
            )}
            {selectedImgContext.isDetected && selectedImgContext.hasOverride && (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onUpdateImageAnnotations(imageAnns.filter((a) => a.id !== selectedImgContext!.ann.id));
                }}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-white cursor-pointer"
                title="Revert to original PDF graphic"
              >
                <RotateCcw className="w-3 h-3" />
                Revert
              </button>
            )}
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                const base = selectedImgContext!.ann;
                if (base.origWPct) {
                  upsertImgAnnotation({ ...base, hidden: true, maskOriginal: true });
                } else {
                  onUpdateImageAnnotations(imageAnns.filter((a) => a.id !== base.id));
                }
                setSelectedImgId(null);
              }}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-red-600 hover:bg-red-500 text-white cursor-pointer"
              title="Delete / erase this logo, image, or signature"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        )}

        {selectedAnn && (
          <div className="flex flex-wrap items-center gap-1 bg-slate-900 text-white px-2 py-1 rounded-md">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                updateAnn(selectedAnn.id, { fontSizePt: Math.max(5.5, selectedAnn.fontSizePt - 1) });
              }}
              className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 font-bold cursor-pointer"
              title="Smaller font"
            >
              A-
            </button>
            <span className="text-[10px] text-slate-300 px-1">{Math.round(selectedAnn.fontSizePt)}pt</span>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                updateAnn(selectedAnn.id, { fontSizePt: Math.min(48, selectedAnn.fontSizePt + 1) });
              }}
              className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 font-bold cursor-pointer"
              title="Larger font"
            >
              A+
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                updateAnn(selectedAnn.id, { bold: !selectedAnn.bold });
              }}
              className={`p-1 rounded cursor-pointer ${selectedAnn.bold ? 'bg-blue-600' : 'bg-slate-700 hover:bg-slate-600'}`}
              title="Bold"
            >
              <Bold className="w-3 h-3" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                updateAnn(selectedAnn.id, { italic: !selectedAnn.italic });
              }}
              className={`p-1 rounded cursor-pointer ${selectedAnn.italic ? 'bg-blue-600' : 'bg-slate-700 hover:bg-slate-600'}`}
              title="Italic"
            >
              <Italic className="w-3 h-3" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                updateAnn(selectedAnn.id, { bgHex: selectedAnn.bgHex ? undefined : 'FFFFFF' });
              }}
              className={`px-1.5 py-0.5 rounded cursor-pointer ${
                selectedAnn.bgHex ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-200'
              }`}
              title="Toggle white background behind edited line"
            >
              {selectedAnn.bgHex ? 'Mask: On' : 'Mask: Clear'}
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                removeAnn(selectedAnn.id);
              }}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-red-600 hover:bg-red-500 text-white cursor-pointer"
              title="Revert/Remove edit"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {/* Exact Page Canvas with Direct Cursor-Editable Inputs + Movable/Resizable Logos & Signatures */}
      <div
        ref={containerRef}
        onClick={handleCanvasClick}
        className="relative border border-slate-200 rounded-md overflow-hidden bg-white cursor-text select-none"
        style={{
          width: `${pageRenderWidthPx}px`,
          height: `${pageRenderHeightPx}px`,
        }}
      >
        {pg.snapshotDataUrl ? (
          <img
            src={pg.snapshotDataUrl}
            alt={`Page ${pg.pageNumber}`}
            className="w-full h-full object-contain block pointer-events-none select-none"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
            Page preview unavailable
          </div>
        )}

        {/* Background masks erasing original positions of moved, resized, replaced, or deleted logos/signs */}
        {imageAnns.map((im) => {
          if (im.maskOriginal === false || !im.origWPct || !im.origHPct) return null;
          return (
            <div
              key={`mask_${im.id}`}
              className="absolute pointer-events-none z-[4]"
              style={{
                left: `${Math.max(0, (im.origXPct ?? 0) - 0.15)}%`,
                top: `${Math.max(0, (im.origYPct ?? 0) - 0.15)}%`,
                width: `${im.origWPct + 0.3}%`,
                height: `${im.origHPct + 0.3}%`,
                backgroundColor: `#${(im.origBgHex || 'FFFFFF').replace('#', '')}`,
              }}
            />
          );
        })}

        {/* Detected PDF Images, Logos, Seals, QR Codes & Signatures */}
        {detectedImages.map((reg) => {
          const override = imgRegionMap.get(reg.id);
          if (override?.hidden) return null;
          const base = override || ensureDetectedImageOverride(reg);
          const isSelected = selectedImgId === base.id;
          const isModified = Boolean(override);

          return (
            <div
              key={reg.id}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedImgId(base.id);
                setSelectedAnnId(null);
                setFocusedRegionId(null);
              }}
              onPointerDown={(e) => startMoveOrResizeImg(e, 'move', base, !isModified)}
              title={`${reg.label} — Drag to move, or use handles & toolbar to resize, replace, or delete`}
              style={{
                left: `${base.xPct}%`,
                top: `${base.yPct}%`,
                width: `${base.wPct}%`,
                height: `${base.hPct}%`,
              }}
              className={`absolute cursor-move transition-shadow ${
                isSelected
                  ? 'z-30 ring-2 ring-blue-600 shadow-sm'
                  : isModified
                  ? 'z-20 hover:ring-1 hover:ring-blue-500'
                  : 'z-[6] hover:outline hover:outline-1 hover:outline-dashed hover:outline-blue-500/80'
              }`}
            >
              {isModified && override && (
                <img
                  src={override.imageDataUrl}
                  alt={reg.label}
                  className="w-full h-full object-fill pointer-events-none select-none block"
                />
              )}
              {isSelected && (
                <>
                  <div
                    onPointerDown={(e) => startMoveOrResizeImg(e, 'resize_se', base, !isModified)}
                    title="Drag to resize proportionally"
                    className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 bg-blue-600 border-2 border-white rounded-xs shadow cursor-nwse-resize z-40"
                  />
                  <div
                    onPointerDown={(e) => startMoveOrResizeImg(e, 'resize_e', base, !isModified)}
                    title="Drag to adjust width"
                    className="absolute top-1/2 -right-1 -translate-y-1/2 w-2 h-4 bg-blue-600 border border-white rounded-xs cursor-ew-resize z-40"
                  />
                  <div
                    onPointerDown={(e) => startMoveOrResizeImg(e, 'resize_s', base, !isModified)}
                    title="Drag to adjust height"
                    className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-4 h-2 bg-blue-600 border border-white rounded-xs cursor-ns-resize z-40"
                  />
                </>
              )}
            </div>
          );
        })}

        {/* Custom Added / Drawn / Cropped Images, Logos & Signatures */}
        {customImageAnns.map((im) => {
          if (im.hidden) return null;
          const isSelected = selectedImgId === im.id;
          return (
            <div
              key={im.id}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedImgId(im.id);
                setSelectedAnnId(null);
                setFocusedRegionId(null);
              }}
              onPointerDown={(e) => startMoveOrResizeImg(e, 'move', im, false)}
              title={`${im.label || 'Image / Signature'} — Drag to move or resize`}
              style={{
                left: `${im.xPct}%`,
                top: `${im.yPct}%`,
                width: `${im.wPct}%`,
                height: `${im.hPct}%`,
              }}
              className={`absolute cursor-move z-30 ${
                isSelected ? 'ring-2 ring-blue-600 shadow-sm' : 'hover:ring-1 hover:ring-blue-500/80'
              }`}
            >
              <img
                src={im.imageDataUrl}
                alt={im.label || 'Inserted graphic'}
                className="w-full h-full object-fill pointer-events-none select-none block"
              />
              {isSelected && (
                <>
                  <div
                    onPointerDown={(e) => startMoveOrResizeImg(e, 'resize_se', im, false)}
                    title="Drag to resize proportionally"
                    className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 bg-blue-600 border-2 border-white rounded-xs shadow cursor-nwse-resize z-40"
                  />
                  <div
                    onPointerDown={(e) => startMoveOrResizeImg(e, 'resize_e', im, false)}
                    title="Drag to adjust width"
                    className="absolute top-1/2 -right-1 -translate-y-1/2 w-2 h-4 bg-blue-600 border border-white rounded-xs cursor-ew-resize z-40"
                  />
                  <div
                    onPointerDown={(e) => startMoveOrResizeImg(e, 'resize_s', im, false)}
                    title="Drag to adjust height"
                    className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-4 h-2 bg-blue-600 border border-white rounded-xs cursor-ns-resize z-40"
                  />
                </>
              )}
            </div>
          );
        })}

        {/* Direct inline cursor inputs mapped tightly to every detected PDF text line */}
        {detectedRegions.map((reg) => {
          const overrideAnn = regionMap.get(reg.id);
          const isModified = Boolean(overrideAnn && overrideAnn.text !== reg.text);
          const isFocused = focusedRegionId === reg.id;
          const activeValue = overrideAnn ? overrideAnn.text : reg.text;

          const boxHeightPx = Math.max(6, (reg.hPct / 100) * pageRenderHeightPx);
          const targetFontPx = (overrideAnn?.fontSizePt ?? reg.fontSizePt) * pxPerPt;
          const clampedFontPx = Math.max(6, Math.min(targetFontPx, boxHeightPx * 0.94));
          const isBold = overrideAnn ? overrideAnn.bold : reg.bold;
          const isItalic = overrideAnn ? overrideAnn.italic : reg.italic;
          const fgHex = overrideAnn?.colorHex || reg.colorHex || '0F172A';
          const bgHex = overrideAnn ? overrideAnn.bgHex : reg.bgHex || 'FFFFFF';

          const showCoveredText = isModified || isFocused;

          return (
            <input
              key={reg.id}
              type="text"
              value={activeValue}
              spellCheck={false}
              onClick={(e) => e.stopPropagation()}
              onFocus={() => {
                setFocusedRegionId(reg.id);
                setSelectedAnnId(overrideAnn ? overrideAnn.id : null);
                setSelectedImgId(null);
              }}
              onBlur={() => {
                setFocusedRegionId((cur) => (cur === reg.id ? null : cur));
              }}
              onChange={(e) => handleRegionChange(reg, e.target.value)}
              style={{
                left: `${reg.xPct}%`,
                top: `${reg.yPct}%`,
                width: `${Math.max(4, reg.wPct + 1.5)}%`,
                height: `${reg.hPct}%`,
                fontSize: `${clampedFontPx}px`,
                lineHeight: 1,
                fontWeight: isBold ? 700 : 400,
                fontStyle: isItalic ? 'italic' : 'normal',
                color: showCoveredText
                  ? `#${fgHex === 'FFFFFF' && (!bgHex || bgHex === 'FFFFFF') ? '0F172A' : fgHex}`
                  : 'transparent',
                backgroundColor: showCoveredText && bgHex ? `#${bgHex}` : 'transparent',
                caretColor: '#2563EB',
                padding: 0,
                margin: 0,
                border: 0,
              }}
              className={`absolute outline-none transition-colors selection:bg-blue-500/25 ${
                isFocused
                  ? 'z-20 ring-1 ring-blue-500/80 rounded-[1px]'
                  : isModified
                  ? 'z-10'
                  : 'z-10 hover:bg-blue-500/8'
              }`}
            />
          );
        })}

        {/* Free-placed cursor inputs (when clicking empty space or scanned PDFs) */}
        {customAnnotations.map((ann) => {
          const isSelected = activeCustomSelectedId === ann.id;
          const fontPx = Math.max(7, ann.fontSizePt * pxPerPt);
          return (
            <input
              key={ann.id}
              ref={isSelected ? freeInputRef : undefined}
              type="text"
              value={ann.text}
              placeholder="Type text..."
              spellCheck={false}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedAnnId(ann.id);
                setSelectedImgId(null);
              }}
              onFocus={() => {
                setSelectedAnnId(ann.id);
                setFocusedRegionId(null);
                setSelectedImgId(null);
              }}
              onBlur={() => {
                if (!ann.text.trim()) {
                  removeAnn(ann.id);
                }
              }}
              onChange={(e) => updateAnn(ann.id, { text: e.target.value })}
              style={{
                left: `${ann.xPct}%`,
                top: `${ann.yPct}%`,
                width: `${ann.wPct}%`,
                height: `${Math.max(2.0, ann.hPct)}%`,
                fontSize: `${fontPx}px`,
                lineHeight: 1,
                fontWeight: ann.bold ? 700 : 400,
                fontStyle: ann.italic ? 'italic' : 'normal',
                color: `#${ann.colorHex || '0F172A'}`,
                backgroundColor: ann.bgHex ? `#${ann.bgHex}` : 'transparent',
                caretColor: '#2563EB',
                padding: 0,
                margin: 0,
                border: 0,
              }}
              className={`absolute z-20 outline-none ${
                isSelected ? 'ring-1 ring-blue-500 rounded-[1px]' : ''
              }`}
            />
          );
        })}

        {/* Interactive drag-crop overlay for selecting any logo, stamp, or signature on scanned PDFs */}
        {activeTool === 'crop_area' && (
          <div
            onPointerDown={handleCropOverlayPointerDown}
            className="absolute inset-0 z-40 cursor-crosshair bg-blue-500/5"
            title="Drag a box over any logo, photo, stamp, or signature to make it editable"
          >
            {cropRect && (
              <div
                className="absolute border-2 border-dashed border-blue-600 bg-blue-500/15 pointer-events-none"
                style={{
                  left: `${Math.min(cropRect.startX, cropRect.curX)}%`,
                  top: `${Math.min(cropRect.startY, cropRect.curY)}%`,
                  width: `${Math.abs(cropRect.curX - cropRect.startX)}%`,
                  height: `${Math.abs(cropRect.curY - cropRect.startY)}%`,
                }}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function EditableWordPreview({
  editableDoc,
  stats,
  isDirty,
  openPopupSignal = 0,
  onChange,
  onReset,
  onDownload,
  onStartOver,
  isDownloading = false,
}: EditableWordPreviewProps) {
  const [selectedPageIdx, setSelectedPageIdx] = useState<number>(0); // 0-based index, -1 = All pages
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [isPopupOpen, setIsPopupOpen] = useState(false);
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [exactTool, setExactTool] = useState<'edit' | 'crop_area'>('edit');
  const [sigPadTarget, setSigPadTarget] = useState<{
    kind: 'exact_add' | 'exact_replace' | 'block_add' | 'block_replace';
    pageNumber: number;
    regionId?: string;
    imgAnnId?: string;
    blockId?: string;
  } | null>(null);
  const imageFileInputRef = useRef<HTMLInputElement>(null);
  const pendingImagePickRef = useRef<{
    kind: 'exact_add' | 'exact_replace' | 'block_add' | 'block_replace';
    pageNumber: number;
    regionId?: string;
    imgAnnId?: string;
    blockId?: string;
  } | null>(null);
  const popupScrollRef = useRef<HTMLDivElement>(null);
  const [popupViewportW, setPopupViewportW] = useState<number>(780);

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !isPopupOpen || !popupScrollRef.current) return;
    const el = popupScrollRef.current;
    let rafId = 0;
    const updateWidth = () => {
      // Measure outer border-box width so scrollbar appearance/disappearance never causes a resize loop
      const nextW = Math.round(el.getBoundingClientRect().width);
      if (nextW > 0) {
        setPopupViewportW((prev) => (Math.abs(prev - nextW) >= 2 ? nextW : prev));
      }
    };
    updateWidth();
    const ro = new ResizeObserver(() => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        updateWidth();
      });
    });
    ro.observe(el);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [isPopupOpen]);

  // Auto-open spacious Popup Window whenever a new converted document finishes loading
  useEffect(() => {
    if (openPopupSignal > 0) {
      setIsPopupOpen(true);
      setZoomPct(100);
      setSelectedPageIdx(0);
      setExactTool('edit');
    }
  }, [openPopupSignal]);

  useEffect(() => {
    if (selectedPageIdx >= editableDoc.pages.length) {
      setSelectedPageIdx(0);
    }
  }, [editableDoc.pages.length, selectedPageIdx]);

  useEffect(() => {
    if (!isPopupOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsPopupOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPopupOpen]);

  const handleUpdateBlock = (
    pageNumber: number,
    blockId: string,
    updater: (b: EditableWordBlock) => EditableWordBlock | null
  ) => {
    const nextPages: EditableWordPage[] = editableDoc.pages.map((pg) => {
      if (pg.pageNumber !== pageNumber) return pg;
      return {
        ...pg,
        blocks: updateBlockInTree(pg.blocks, blockId, updater),
      };
    });
    onChange({ pages: nextPages });
  };

  const handleInsertAfter = (pageNumber: number, afterId: string) => {
    const newPara: EditableParagraphBlock = {
      id: `user_p_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      kind: 'paragraph',
      alignment: 'left',
      spaceBeforeTwips: 20,
      spaceAfterTwips: 50,
      spans: [
        {
          id: `user_sp_${Date.now()}`,
          text: '',
          bold: false,
          italic: false,
          mono: false,
          fontSize: 10.5,
        },
      ],
    };
    const nextPages = editableDoc.pages.map((pg) => {
      if (pg.pageNumber !== pageNumber) return pg;
      return {
        ...pg,
        blocks: insertBlockAfterInTree(pg.blocks, afterId, newPara),
      };
    });
    onChange({ pages: nextPages });
    setFocusedId(newPara.id);
  };

  const visiblePages =
    selectedPageIdx === -1
      ? editableDoc.pages
      : editableDoc.pages[selectedPageIdx]
      ? [editableDoc.pages[selectedPageIdx]]
      : editableDoc.pages;

  const zoomOut = () => setZoomPct((z) => Math.max(50, z - 25));
  const zoomIn = () => setZoomPct((z) => Math.min(250, z + 25));
  const resetZoom = () => setZoomPct(100);

  const basePageWidthPx = Math.min(780, Math.max(250, popupViewportW - 72));
  const scaledPageWidthPx = Math.round(basePageWidthPx * (zoomPct / 100));

  const activePage = visiblePages[0] || editableDoc.pages[0];
  const isActivePageExact = Boolean(activePage?.isExactSnapshot);

  const applyAssetToTarget = (
    target: {
      kind: 'exact_add' | 'exact_replace' | 'block_add' | 'block_replace';
      pageNumber: number;
      regionId?: string;
      imgAnnId?: string;
      blockId?: string;
    },
    asset: PngAsset,
    defaultLabel: string
  ) => {
    const nextPages = editableDoc.pages.map((pg) => {
      if (pg.pageNumber !== target.pageNumber) return pg;

      if (target.kind === 'exact_add') {
        const aspect = asset.height / Math.max(1, asset.width);
        let wPct = aspect < 0.55 ? 24 : 20;
        let hPct = wPct * aspect * (pg.pageWidthPt / Math.max(1, pg.pageHeightPt));
        if (hPct > 35) {
          const k = 35 / hPct;
          hPct *= k;
          wPct *= k;
        }
        const newAnn: ExactImageAnnotation = {
          id: `imgfree_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          xPct: Math.max(4, Math.min(92 - wPct, 50 - wPct / 2)),
          yPct: Math.max(4, Math.min(92 - hPct, 50 - hPct / 2)),
          wPct,
          hPct,
          imageDataUrl: asset.dataUrl,
          pngBytes: asset.pngBytes,
          label: defaultLabel,
        };
        return {
          ...pg,
          imageAnnotations: [...(pg.imageAnnotations || []), newAnn],
        };
      }

      if (target.kind === 'exact_replace') {
        const currentAnns = pg.imageAnnotations || [];
        if (target.regionId) {
          const annId = `imgreg_${target.regionId}`;
          const existing = currentAnns.find((a) => a.id === annId);
          const reg = pg.detectedImageRegions?.find((r) => r.id === target.regionId);
          const boxX = existing?.xPct ?? reg?.xPct ?? 10;
          const boxY = existing?.yPct ?? reg?.yPct ?? 10;
          const boxW = existing?.wPct ?? reg?.wPct ?? 20;
          const boxH = existing?.hPct ?? reg?.hPct ?? 10;
          const boxWPt = (boxW / 100) * pg.pageWidthPt;
          const boxHPt = (boxH / 100) * pg.pageHeightPt;
          const scaleFit = Math.min(Math.max(boxWPt, 40) / asset.width, Math.max(boxHPt, 24) / asset.height);
          const newW = Math.max(3, Math.min(96 - boxX, ((asset.width * scaleFit) / pg.pageWidthPt) * 100));
          const newH = Math.max(2, Math.min(96 - boxY, ((asset.height * scaleFit) / pg.pageHeightPt) * 100));

          const replacement: ExactImageAnnotation = {
            id: annId,
            xPct: boxX,
            yPct: boxY,
            wPct: newW,
            hPct: newH,
            origXPct: existing?.origXPct ?? reg?.xPct ?? boxX,
            origYPct: existing?.origYPct ?? reg?.yPct ?? boxY,
            origWPct: existing?.origWPct ?? reg?.wPct ?? boxW,
            origHPct: existing?.origHPct ?? reg?.hPct ?? boxH,
            origBgHex: existing?.origBgHex ?? reg?.bgHex ?? 'FFFFFF',
            imageDataUrl: asset.dataUrl,
            pngBytes: asset.pngBytes,
            hidden: false,
            maskOriginal: true,
            label: defaultLabel,
          };
          return {
            ...pg,
            imageAnnotations: existing
              ? currentAnns.map((a) => (a.id === annId ? replacement : a))
              : [...currentAnns, replacement],
          };
        }

        if (target.imgAnnId) {
          return {
            ...pg,
            imageAnnotations: currentAnns.map((a) => {
              if (a.id !== target.imgAnnId) return a;
              const boxWPt = (a.wPct / 100) * pg.pageWidthPt;
              const boxHPt = (a.hPct / 100) * pg.pageHeightPt;
              const scaleFit = Math.min(Math.max(boxWPt, 40) / asset.width, Math.max(boxHPt, 24) / asset.height);
              return {
                ...a,
                wPct: Math.max(3, Math.min(96 - a.xPct, ((asset.width * scaleFit) / pg.pageWidthPt) * 100)),
                hPct: Math.max(2, Math.min(96 - a.yPct, ((asset.height * scaleFit) / pg.pageHeightPt) * 100)),
                imageDataUrl: asset.dataUrl,
                pngBytes: asset.pngBytes,
                hidden: false,
                label: defaultLabel,
              };
            }),
          };
        }
      }

      if (target.kind === 'block_add') {
        const wPx = Math.max(48, Math.min(340, asset.width));
        const hPx = Math.max(24, Math.round(wPx * (asset.height / Math.max(1, asset.width))));
        const newImgBlock: EditableImageBlock = {
          id: `user_img_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          kind: 'image',
          pngBytes: asset.pngBytes,
          previewDataUrl: asset.dataUrl,
          widthPx: wPx,
          heightPx: hPx,
          alignment: 'left',
        };
        return {
          ...pg,
          blocks: [...pg.blocks, newImgBlock],
        };
      }

      if (target.kind === 'block_replace' && target.blockId) {
        return {
          ...pg,
          blocks: updateBlockInTree(pg.blocks, target.blockId, (prev) => {
            if (prev.kind !== 'image') return prev;
            const nextH = Math.max(20, Math.round(prev.widthPx * (asset.height / Math.max(1, asset.width))));
            return {
              ...prev,
              pngBytes: asset.pngBytes,
              previewDataUrl: asset.dataUrl,
              heightPx: nextH,
            };
          }),
        };
      }

      return pg;
    });

    onChange({ pages: nextPages });
  };

  const triggerImageUpload = (target: {
    kind: 'exact_add' | 'exact_replace' | 'block_add' | 'block_replace';
    pageNumber: number;
    regionId?: string;
    imgAnnId?: string;
    blockId?: string;
  }) => {
    pendingImagePickRef.current = target;
    if (imageFileInputRef.current) {
      imageFileInputRef.current.value = '';
      imageFileInputRef.current.click();
    }
  };

  const handleImageFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = pendingImagePickRef.current;
    pendingImagePickRef.current = null;
    if (!file || !target) return;
    try {
      const asset = await fileToPngAsset(file);
      applyAssetToTarget(target, asset, 'Image / Logo');
    } catch {
      // ignore invalid image file
    }
  };

  return (
    <>
      <input
        ref={imageFileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        onChange={handleImageFileSelected}
        className="hidden"
      />

      {/* Compact Ready Bar (no small inline preview — opens in popup window for full viewing & editing) */}
      <div className="bg-surface border border-border rounded-[14px] px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 font-bold text-sm text-text-primary">
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            Word Document Ready (.docx)
          </span>
          <span className="px-2 py-0.5 rounded-md bg-bg-secondary text-[11px] font-medium text-text-secondary">
            {stats.pages} {stats.pages === 1 ? 'Page' : 'Pages'}
          </span>
          {isDirty && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-amber-500/25">
              Edited
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setIsPopupOpen(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-accent/12 hover:bg-accent/20 text-accent border border-accent/25 transition-colors cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" />
          Open Editor Popup
        </button>
      </div>

      {/* Word Document Ready Popup Window */}
      {isPopupOpen && (
        <div
          className="fixed inset-0 z-[115] bg-black/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label="Word Document Ready Editor"
          onClick={() => setIsPopupOpen(false)}
        >
          <div
            className="bg-surface border border-border rounded-2xl shadow-2xl w-full max-w-6xl h-[92vh] p-3.5 sm:p-5 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-col h-full min-h-0 gap-3">
              {/* Header Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-bold text-sm sm:text-base text-text-primary">
                    Word Document Ready (.docx)
                  </h4>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25">
                    <Edit3 className="w-3 h-3" />
                    Text, Logo & Sign Editable
                  </span>
                  {isDirty && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-amber-500/25">
                      <CheckCircle2 className="w-3 h-3" />
                      Modified
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {/* Add Logo/Image, Draw Signature & Area Select Controls */}
                  {activePage && (
                    <div className="inline-flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          triggerImageUpload({
                            kind: isActivePageExact ? 'exact_add' : 'block_add',
                            pageNumber: activePage.pageNumber,
                          })
                        }
                        title="Add or upload a logo, photo, or image"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-border bg-bg-secondary hover:bg-surface text-text-primary transition-colors cursor-pointer"
                      >
                        <ImagePlus className="w-3.5 h-3.5 text-accent" />
                        Add Image / Logo
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSigPadTarget({
                            kind: isActivePageExact ? 'exact_add' : 'block_add',
                            pageNumber: activePage.pageNumber,
                          })
                        }
                        title="Draw a new signature or stamp"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-border bg-bg-secondary hover:bg-surface text-text-primary transition-colors cursor-pointer"
                      >
                        <PenTool className="w-3.5 h-3.5 text-accent" />
                        Draw Sign
                      </button>
                      {isActivePageExact && (
                        <button
                          type="button"
                          onClick={() => setExactTool((t) => (t === 'crop_area' ? 'edit' : 'crop_area'))}
                          title="Drag a box over any logo, photo, stamp, or signature (great for scanned PDFs)"
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                            exactTool === 'crop_area'
                              ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                              : 'border-border bg-bg-secondary hover:bg-surface text-text-primary'
                          }`}
                        >
                          <Crop className="w-3.5 h-3.5" />
                          {exactTool === 'crop_area' ? 'Drag Box on Page...' : 'Select Area / Sign'}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Zoom Controls */}
                  <div className="inline-flex items-center rounded-lg border border-border bg-bg-secondary overflow-hidden">
                    <button
                      type="button"
                      onClick={zoomOut}
                      disabled={zoomPct <= 50}
                      title="Zoom Out"
                      className="p-1.5 hover:bg-surface disabled:opacity-40 text-text-primary cursor-pointer"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={resetZoom}
                      title="Reset Zoom to 100%"
                      className="px-2 py-1 text-xs font-semibold text-text-primary hover:bg-surface min-w-[46px] text-center cursor-pointer"
                    >
                      {zoomPct}%
                    </button>
                    <button
                      type="button"
                      onClick={zoomIn}
                      disabled={zoomPct >= 250}
                      title="Zoom In"
                      className="p-1.5 hover:bg-surface disabled:opacity-40 text-text-primary cursor-pointer"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {isDirty && (
                    <button
                      type="button"
                      onClick={onReset}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border border-border bg-bg-secondary hover:bg-surface text-text-primary transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset Edits
                    </button>
                  )}

                  {onStartOver && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsPopupOpen(false);
                        onStartOver();
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-border bg-bg-secondary hover:bg-surface text-text-primary transition-colors cursor-pointer"
                    >
                      Start Over
                    </button>
                  )}

                  {onDownload && (
                    <button
                      type="button"
                      onClick={onDownload}
                      disabled={isDownloading}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-accent hover:bg-accent-hover text-white shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {isDownloading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                      {isDownloading ? 'Saving .docx...' : isDirty ? 'Download Edited Word (.docx)' : 'Download Editable Word (.docx)'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setIsPopupOpen(false)}
                    aria-label="Close document preview popup"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-border bg-bg-secondary hover:bg-surface text-text-primary transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Close
                  </button>
                </div>
              </div>

              {/* Stats + Page Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <span className="px-2 py-0.5 rounded-md bg-bg-secondary font-medium">{stats.pages} Pages</span>
                  <span className="px-2 py-0.5 rounded-md bg-bg-secondary font-medium">{stats.paragraphs} Lines</span>
                  <span className="px-2 py-0.5 rounded-md bg-bg-secondary font-medium">{stats.tables} Tables</span>
                  <span className="px-2 py-0.5 rounded-md bg-bg-secondary font-medium">{stats.images} Images / Logos</span>
                  {stats.ocrPages > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 font-medium">
                      {stats.ocrPages} OCR Pages
                    </span>
                  )}
                </div>

                {editableDoc.pages.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1">
                    {editableDoc.pages.map((pg, idx) => (
                      <button
                        key={pg.pageNumber}
                        type="button"
                        onClick={() => setSelectedPageIdx(idx)}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                          selectedPageIdx === idx
                            ? 'bg-accent text-white shadow-xs'
                            : 'bg-bg-secondary text-text-secondary hover:text-text-primary border border-border'
                        }`}
                      >
                        Page {pg.pageNumber}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setSelectedPageIdx(-1)}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                        selectedPageIdx === -1
                          ? 'bg-accent text-white shadow-xs'
                          : 'bg-bg-secondary text-text-secondary hover:text-text-primary border border-border'
                      }`}
                    >
                      All
                    </button>
                  </div>
                )}
              </div>

              {/* Scrollable Document Viewport (Horizontal & Vertical Scroll at Any Zoom) */}
              <div
                ref={popupScrollRef}
                className="overflow-auto rounded-xl border border-border bg-bg-secondary/50 p-2.5 sm:p-4 space-y-4 flex-1 min-h-0"
              >
                {visiblePages.map((pg) =>
                  pg.isExactSnapshot ? (
                    <ExactSnapshotPageEditor
                      key={pg.pageNumber}
                      pg={pg}
                      totalPages={editableDoc.pages.length}
                      pageRenderWidthPx={scaledPageWidthPx}
                      activeTool={exactTool}
                      onFinishCropTool={() => setExactTool('edit')}
                      onUpdateAnnotations={(nextAnnotations) => {
                        onChange({
                          pages: editableDoc.pages.map((p) =>
                            p.pageNumber === pg.pageNumber ? { ...p, textAnnotations: nextAnnotations } : p
                          ),
                        });
                      }}
                      onUpdateImageAnnotations={(nextImageAnns) => {
                        onChange({
                          pages: editableDoc.pages.map((p) =>
                            p.pageNumber === pg.pageNumber ? { ...p, imageAnnotations: nextImageAnns } : p
                          ),
                        });
                      }}
                      onReplaceExactImage={(target) =>
                        triggerImageUpload({
                          kind: 'exact_replace',
                          ...target,
                        })
                      }
                      onDrawSignExactImage={(target) =>
                        setSigPadTarget({
                          kind: 'exact_replace',
                          ...target,
                        })
                      }
                    />
                  ) : (
                    <div
                      key={pg.pageNumber}
                      className="bg-white text-slate-900 border border-slate-300/90 rounded-xl shadow-sm p-3 sm:p-5 space-y-1.5 mx-auto"
                      style={{ width: `${scaledPageWidthPx + 32}px`, minWidth: `${scaledPageWidthPx + 32}px` }}
                    >
                      <div className="flex items-center justify-between border-b border-slate-200 pb-1.5 mb-2 text-[11px] font-semibold text-slate-500">
                        <span>
                          Page {pg.pageNumber} of {editableDoc.pages.length}
                          {pg.isOcrPage ? ' • OCR Editable' : ' • Structured Editable Layout'}
                        </span>
                        <span>
                          {Math.round(pg.pageWidthPt)} × {Math.round(pg.pageHeightPt)} pt
                        </span>
                      </div>

                      {pg.blocks.length === 0 ? (
                        <p className="text-xs text-slate-400 italic py-4 text-center">
                          (No editable blocks remaining on this page)
                        </p>
                      ) : (
                        pg.blocks.map((block) => (
                          <BlockRenderer
                            key={block.id}
                            block={block}
                            focusedId={focusedId}
                            onFocusBlock={setFocusedId}
                            onUpdateBlock={(id, updater) => handleUpdateBlock(pg.pageNumber, id, updater)}
                            onInsertAfter={(afterId) => handleInsertAfter(pg.pageNumber, afterId)}
                            onReplaceImageBlock={(blockId) =>
                              triggerImageUpload({
                                kind: 'block_replace',
                                pageNumber: pg.pageNumber,
                                blockId,
                              })
                            }
                            onDrawSignForBlock={(blockId) =>
                              setSigPadTarget({
                                kind: 'block_replace',
                                pageNumber: pg.pageNumber,
                                blockId,
                              })
                            }
                            compactScale={1.05 * (zoomPct / 100)}
                          />
                        ))
                      )}
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <SignaturePadModal
        isOpen={Boolean(sigPadTarget)}
        title={sigPadTarget?.kind === 'exact_replace' || sigPadTarget?.kind === 'block_replace' ? 'Replace with Drawn Signature' : 'Draw Signature / Stamp'}
        onClose={() => setSigPadTarget(null)}
        onConfirm={(asset) => {
          if (sigPadTarget) {
            applyAssetToTarget(sigPadTarget, asset, 'Drawn Signature');
          }
          setSigPadTarget(null);
        }}
      />
    </>
  );
}
