import React, { useState, useRef, useEffect } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  CheckCircle2,
  Download,
  Edit3,
  Italic,
  Maximize2,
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
  ExactDetectedTextRegion,
  ExactTextAnnotation,
  PdfToWordStats,
} from '../utils/pdfToWord';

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
  compactScale?: number;
}

function BlockRenderer({
  block,
  focusedId,
  onFocusBlock,
  onUpdateBlock,
  onInsertAfter,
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
    const justifyClass =
      img.alignment === 'center'
        ? 'justify-center'
        : img.alignment === 'right'
        ? 'justify-end'
        : 'justify-start';
    return (
      <div className={`py-1 flex ${justifyClass} relative group`}>
        <div className="relative inline-block rounded border border-transparent group-hover:border-slate-300 p-0.5 transition-colors">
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
          <button
            type="button"
            onClick={() => onUpdateBlock(img.id, () => null)}
            title="Remove image"
            className="opacity-0 group-hover:opacity-100 absolute top-1 right-1 bg-slate-900/80 hover:bg-red-600 text-white p-1 rounded shadow transition-opacity"
          >
            <Trash2 className="w-3 h-3" />
          </button>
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
  onUpdateAnnotations: (annotations: ExactTextAnnotation[]) => void;
}

function ExactSnapshotPageEditor({
  pg,
  totalPages,
  pageRenderWidthPx,
  onUpdateAnnotations,
}: ExactSnapshotPageEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const freeInputRef = useRef<HTMLInputElement>(null);
  const [measuredWidthPx, setMeasuredWidthPx] = useState(pageRenderWidthPx);
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [focusedRegionId, setFocusedRegionId] = useState<string | null>(null);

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
  const pxPerPt = measuredWidthPx / Math.max(1, pg.pageWidthPt);
  const pageRenderHeightPx = measuredWidthPx * (pg.pageHeightPt / Math.max(1, pg.pageWidthPt));

  // Identify custom free-placed annotations that are NOT mapped to a detected text region
  const regionMap = new Map<string, ExactTextAnnotation>();
  const customAnnotations: ExactTextAnnotation[] = [];

  for (const ann of annotations) {
    if (ann.id.startsWith('reg_')) {
      regionMap.set(ann.id.slice(4), ann);
    } else {
      customAnnotations.push(ann);
    }
  }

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
  };

  // Direct click on any blank/scanned area drops a cursor input directly where clicked
  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target !== containerRef.current) return;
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

  const updateAnn = (id: string, patch: Partial<ExactTextAnnotation>) => {
    onUpdateAnnotations(annotations.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  };

  const removeAnn = (id: string) => {
    onUpdateAnnotations(annotations.filter((a) => a.id !== id));
    if (selectedAnnId === id) setSelectedAnnId(null);
  };

  const selectedAnn = annotations.find((a) => a.id === selectedAnnId) || null;
  const activeCustomSelectedId = selectedAnnId && !selectedAnnId.startsWith('reg_') ? selectedAnnId : null;

  return (
    <div
      className="bg-white text-slate-900 border border-slate-300/90 rounded-xl shadow-sm p-2.5 sm:p-3.5 space-y-2 mx-auto"
      style={{ width: `${pageRenderWidthPx + 24}px`, minWidth: `${pageRenderWidthPx + 24}px` }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1.5 text-[11px] font-semibold text-slate-600">
        <span>
          Page {pg.pageNumber} of {totalPages} • Exact 1:1 Layout (Click anywhere on text to edit directly)
        </span>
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

      {/* Exact Page Canvas with Direct Cursor-Editable Inputs (Zero Box Overlap) */}
      <div
        ref={containerRef}
        onClick={handleCanvasClick}
        className="relative border border-slate-200 rounded-md overflow-hidden bg-white cursor-text"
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
              }}
              onFocus={() => {
                setSelectedAnnId(ann.id);
                setFocusedRegionId(null);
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

  return (
    <>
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
                    Direct Cursor Edit
                  </span>
                  {isDirty && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-amber-500/25">
                      <CheckCircle2 className="w-3 h-3" />
                      Modified
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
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
                  <span className="px-2 py-0.5 rounded-md bg-bg-secondary font-medium">{stats.images} Images</span>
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
                      onUpdateAnnotations={(nextAnnotations) => {
                        onChange({
                          pages: editableDoc.pages.map((p) =>
                            p.pageNumber === pg.pageNumber ? { ...p, textAnnotations: nextAnnotations } : p
                          ),
                        });
                      }}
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
    </>
  );
}
