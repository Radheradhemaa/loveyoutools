import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { usePinchZoom } from '../lib/usePinchZoom';
import JSZip from 'jszip';
import {
  AlertTriangle,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Columns,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FileCheck,
  FileText,
  FileUp,
  FolderArchive,
  Italic,
  Layers,
  List,
  ListOrdered,
  Loader2,
  Maximize2,
  Move,
  PenTool,
  Plus,
  Printer,
  Redo2,
  RefreshCw,
  RotateCcw,
  Save,
  Sliders,
  Star,
  Table,
  Trash2,
  Type,
  Underline,
  Undo2,
  Upload,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  type BatchDocItem,
  type ComposedPreviewData,
  type ContentSourceKind,
  createDefaultStudioSettings,
  type FitMode,
  getTargetPageDimsMm,
  type LetterheadAsset,
  type LetterheadPageMode,
  type MarginsMm,
  PAGE_SIZES_MM,
  type PageSizeKey,
  type StudioHistorySnapshot,
  type StudioSettings,
} from './letterheadStudio/types';
import { loadAndAnalyzeLetterheadFile } from './letterheadStudio/detectLetterhead';
import {
  buildPreviewData,
  exportFinalLetterheadPdf,
  printPdfBlobDirectly,
} from './letterheadStudio/composePdf';
import {
  deleteLetterheadTemplate,
  getDefaultTemplateId,
  listLetterheadTemplates,
  saveLetterheadTemplate,
  setDefaultTemplateId,
} from './letterheadStudio/templateStore';

type StepTab = 'letterhead' | 'content' | 'settings' | 'export';

const MAX_FILE_BYTES = 35 * 1024 * 1024; // 35 MB safety cap

const SAMPLE_LETTER_HTML = `<h2>Proposal for Annual Maintenance &amp; Support</h2>
<p><strong>To:</strong> The Procurement Team<br><strong>Subject:</strong> Renewal of Service Level Agreement (FY 2026–27)</p>
<p>Dear Sir / Madam,</p>
<p>Thank you for your continued partnership over the past year. We are pleased to present our revised proposal for ongoing technical support, preventive maintenance, and priority assistance for your office infrastructure.</p>
<h3>Scope of Included Services</h3>
<ul>
  <li>Quarterly preventive health checks and firmware updates across all workstations.</li>
  <li>Priority remote helpdesk support (Monday to Saturday, 9:00 AM – 7:00 PM).</li>
  <li>On-site engineer dispatch within 24 working hours for critical issues.</li>
</ul>
<table>
  <thead>
    <tr><th>Service Tier</th><th>Response SLA</th><th>Annual Fee</th></tr>
  </thead>
  <tbody>
    <tr><td>Standard Care</td><td>Next Business Day</td><td>₹24,000</td></tr>
    <tr><td>Priority Care</td><td>Within 4 Hours</td><td>₹42,000</td></tr>
  </tbody>
</table>
<p>Please let us know if you would like to schedule a brief walkthrough or require any adjustments to the schedule above. We look forward to working together in the coming year.</p>
<p>Warm regards,</p>`;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2500);
}

function baseFileName(name: string): string {
  return name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 60) || 'document';
}

function SignaturePad({
  onSave,
  onClear,
}: {
  onSave: (dataUrl: string) => void;
  onClear: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * e.currentTarget.width,
      y: ((e.clientY - rect.top) / rect.height) * e.currentTarget.height,
    };
  };

  const handleDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawingRef.current = true;
    const { x, y } = getPos(e);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const handleMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getPos(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handleUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    onSave(canvas.toDataURL('image/png'));
  };

  const clear = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    onClear();
  };

  return (
    <div className="space-y-1.5">
      <div className="relative rounded-lg border border-border bg-white overflow-hidden">
        <canvas
          ref={canvasRef}
          width={320}
          height={96}
          onPointerDown={handleDown}
          onPointerMove={handleMove}
          onPointerUp={handleUp}
          onPointerCancel={handleUp}
          className="w-full h-20 cursor-crosshair touch-none block"
        />
        <span className="pointer-events-none absolute bottom-1 right-2 text-[10px] text-neutral-400">
          Draw signature
        </span>
      </div>
      <button
        type="button"
        onClick={clear}
        className="inline-flex items-center gap-1 text-[11px] font-medium text-text-muted hover:text-accent transition-colors"
      >
        <Eraser className="w-3 h-3" /> Clear drawing
      </button>
    </div>
  );
}

export default function SmartLetterheadStudio() {
  const [activeTab, setActiveTab] = useState<StepTab>('letterhead');
  const [letterhead, setLetterhead] = useState<LetterheadAsset | null>(null);
  const [savedTemplates, setSavedTemplates] = useState<LetterheadAsset[]>([]);
  const [defaultTemplateId, setDefaultIdState] = useState<string | null>(null);
  const [letterheadLoading, setLetterheadLoading] = useState(false);
  const [continuationLoading, setContinuationLoading] = useState(false);

  const [contentKind, setContentKind] = useState<ContentSourceKind>('text');
  const [textHtml, setTextHtml] = useState<string>(SAMPLE_LETTER_HTML);
  const [batchDocs, setBatchDocs] = useState<BatchDocItem[]>([]);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);

  const [settings, setSettings] = useState<StudioSettings>(() => createDefaultStudioSettings());
  const [history, setHistory] = useState<StudioHistorySnapshot[]>([]);
  const [future, setFuture] = useState<StudioHistorySnapshot[]>([]);

  const [previewData, setPreviewData] = useState<ComposedPreviewData | null>(null);
  const [isBuilding, setIsBuilding] = useState(false);
  const [buildStatus, setBuildStatus] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [exportBusy, setExportBusy] = useState<'pdf' | 'print' | 'docx' | 'zip' | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [currentPage, setCurrentPage] = useState(1);
  const [zoomPct, setZoomPct] = useState(85);
  const [compareMode, setCompareMode] = useState(false);
  const [showSigPad, setShowSigPad] = useState(false);

  const [lhDragOver, setLhDragOver] = useState(false);
  const [docDragOver, setDocDragOver] = useState(false);

  const lhInputRef = useRef<HTMLInputElement>(null);
  const contInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const sigInputRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const buildSeqRef = useRef(0);

  usePinchZoom(stageContainerRef, {
    zoom: zoomPct,
    onZoomChange: setZoomPct,
    min: 15,
    max: 400,
    precision: 1,
    resetValue: 85,
    doubleTapZoom: 170,
  });

  // Drag-to-reposition content overlay state
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    originOffsetXmm: number;
    originOffsetYmm: number;
    pxPerMm: number;
    snapshot: StudioHistorySnapshot;
  } | null>(null);

  const activeDoc = useMemo(
    () => batchDocs.find((d) => d.id === activeDocId) || null,
    [batchDocs, activeDocId]
  );

  const targetDimsMm = useMemo(() => getTargetPageDimsMm(settings), [settings]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  // Load saved IndexedDB templates + session default on mount
  useEffect(() => {
    let active = true;
    const defId = getDefaultTemplateId();
    setDefaultIdState(defId);
    listLetterheadTemplates().then((rows) => {
      if (!active) return;
      setSavedTemplates(rows);
      if (defId) {
        const match = rows.find((r) => r.id === defId);
        if (match) {
          setLetterhead(match);
          setSettings((prev) => ({
            ...prev,
            marginsMm: { ...match.detectedMarginsMm },
            imagePosition: match.imageFit || 'contain',
          }));
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Keep rich text editor synced when switching back to Text tab
  useEffect(() => {
    if (activeTab === 'content' && contentKind === 'text' && editorRef.current) {
      if (editorRef.current.innerHTML !== textHtml) {
        editorRef.current.innerHTML = textHtml;
      }
    }
  }, [activeTab, contentKind, textHtml]);

  const pushHistory = useCallback(
    (snap?: StudioHistorySnapshot) => {
      const s = snap || {
        marginsMm: { ...settings.marginsMm },
        offsetXmm: settings.offsetXmm,
        offsetYmm: settings.offsetYmm,
        scalePct: settings.scalePct,
      };
      setHistory((prev) => [...prev.slice(-24), s]);
      setFuture([]);
    },
    [settings.marginsMm, settings.offsetXmm, settings.offsetYmm, settings.scalePct]
  );

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setFuture((f) => [
        ...f,
        {
          marginsMm: { ...settings.marginsMm },
          offsetXmm: settings.offsetXmm,
          offsetYmm: settings.offsetYmm,
          scalePct: settings.scalePct,
        },
      ]);
      setSettings((curr) => ({
        ...curr,
        marginsMm: { ...last.marginsMm },
        offsetXmm: last.offsetXmm,
        offsetYmm: last.offsetYmm,
        scalePct: last.scalePct,
      }));
      return prev.slice(0, -1);
    });
  }, [settings.marginsMm, settings.offsetXmm, settings.offsetYmm, settings.scalePct]);

  const handleRedo = useCallback(() => {
    setFuture((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setHistory((h) => [
        ...h,
        {
          marginsMm: { ...settings.marginsMm },
          offsetXmm: settings.offsetXmm,
          offsetYmm: settings.offsetYmm,
          scalePct: settings.scalePct,
        },
      ]);
      setSettings((curr) => ({
        ...curr,
        marginsMm: { ...next.marginsMm },
        offsetXmm: next.offsetXmm,
        offsetYmm: next.offsetYmm,
        scalePct: next.scalePct,
      }));
      return prev.slice(0, -1);
    });
  }, [settings.marginsMm, settings.offsetXmm, settings.offsetYmm, settings.scalePct]);

  const handleResetPosition = useCallback(() => {
    pushHistory();
    setSettings((curr) => ({
      ...curr,
      offsetXmm: 0,
      offsetYmm: 0,
      scalePct: 100,
      marginsMm: letterhead ? { ...letterhead.detectedMarginsMm } : { top: 42, right: 16, bottom: 26, left: 16 },
    }));
    showToast('Position and margins reset.');
  }, [letterhead, pushHistory, showToast]);

  // Match page size preset when a letterhead is uploaded
  const applyLetterheadAsset = useCallback((asset: LetterheadAsset) => {
    setLetterhead(asset);
    setErrorMsg(null);
    const short = Math.min(asset.widthMm, asset.heightMm);
    const long = Math.max(asset.widthMm, asset.heightMm);
    const orientation = asset.widthMm > asset.heightMm ? 'landscape' : 'portrait';
    let pageSize: PageSizeKey = 'custom';
    for (const [k, v] of Object.entries(PAGE_SIZES_MM)) {
      if (Math.abs(short - v.w) < 6 && Math.abs(long - v.h) < 6) {
        pageSize = k as PageSizeKey;
        break;
      }
    }
    setSettings((prev) => ({
      ...prev,
      pageSize,
      customWidthMm: Math.round(asset.widthMm),
      customHeightMm: Math.round(asset.heightMm),
      orientation,
      marginsMm: { ...asset.detectedMarginsMm },
      offsetXmm: 0,
      offsetYmm: 0,
      scalePct: 100,
      imagePosition: asset.imageFit || prev.imagePosition,
      letterheadMode:
        asset.pageCount >= 2 && prev.letterheadMode === 'all-pages'
          ? 'different-subsequent'
          : prev.letterheadMode,
    }));
    setCurrentPage(1);
  }, []);

  const handleLetterheadFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      if (file.size > MAX_FILE_BYTES) {
        setErrorMsg('Letterhead file is too large (max 35 MB).');
        return;
      }
      setLetterheadLoading(true);
      setErrorMsg(null);
      try {
        const asset = await loadAndAnalyzeLetterheadFile(file);
        applyLetterheadAsset(asset);
        showToast(`Letterhead analyzed (${asset.detectionConfidence} confidence).`);
        setActiveTab('content');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load letterhead.');
      } finally {
        setLetterheadLoading(false);
        if (lhInputRef.current) lhInputRef.current.value = '';
      }
    },
    [applyLetterheadAsset, showToast]
  );

  const handleContinuationFile = useCallback(
    async (file: File | undefined) => {
      if (!file || !letterhead) return;
      if (file.size > MAX_FILE_BYTES) {
        setErrorMsg('Continuation letterhead file is too large (max 35 MB).');
        return;
      }
      setContinuationLoading(true);
      setErrorMsg(null);
      try {
        const cont = await loadAndAnalyzeLetterheadFile(file);
        setLetterhead((prev) =>
          prev
            ? {
                ...prev,
                continuationRawBytes: cont.rawBytes,
                continuationKind: cont.kind,
                continuationMimeType: cont.mimeType,
                continuationPreviewDataUrl: cont.previewDataUrl,
              }
            : prev
        );
        showToast(`Continuation template loaded: ${cont.name}`);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not load continuation page.');
      } finally {
        setContinuationLoading(false);
        if (contInputRef.current) contInputRef.current.value = '';
      }
    },
    [letterhead, showToast]
  );

  const handleSaveTemplate = async () => {
    if (!letterhead) return;
    const toSave: LetterheadAsset = { ...letterhead, imageFit: settings.imagePosition };
    await saveLetterheadTemplate(toSave);
    const updated = await listLetterheadTemplates();
    setSavedTemplates(updated);
    showToast('Template saved locally on this device.');
  };

  const handleDeleteTemplate = async (id: string) => {
    await deleteLetterheadTemplate(id);
    const updated = await listLetterheadTemplates();
    setSavedTemplates(updated);
    if (defaultTemplateId === id) setDefaultIdState(null);
    showToast('Saved template removed.');
  };

  const handleToggleDefaultTemplate = async (asset: LetterheadAsset) => {
    if (defaultTemplateId === asset.id) {
      setDefaultTemplateId(null);
      setDefaultIdState(null);
      showToast('Session default cleared.');
    } else {
      await saveLetterheadTemplate({ ...asset, imageFit: settings.imagePosition });
      setDefaultTemplateId(asset.id);
      setDefaultIdState(asset.id);
      const updated = await listLetterheadTemplates();
      setSavedTemplates(updated);
      showToast('Set as default letterhead for this session.');
    }
  };

  const handleContentFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;
      setErrorMsg(null);

      const added: BatchDocItem[] = [];
      for (const file of files) {
        const lower = file.name.toLowerCase();
        if (file.size > MAX_FILE_BYTES) {
          setErrorMsg(`${file.name} exceeds 35 MB limit.`);
          continue;
        }
        if (lower.endsWith('.docx')) {
          const buf = await file.arrayBuffer();
          added.push({
            id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: file.name,
            kind: 'docx',
            sizeBytes: file.size,
            buffer: buf,
            pageCount: 1,
            status: 'ready',
          });
        } else if (lower.endsWith('.pdf')) {
          const buf = await file.arrayBuffer();
          added.push({
            id: `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: file.name,
            kind: 'pdf',
            sizeBytes: file.size,
            buffer: buf,
            pageCount: 1,
            status: 'ready',
          });
        } else {
          setErrorMsg(`Unsupported content file "${file.name}". Please upload .docx or .pdf.`);
        }
      }

      if (added.length > 0) {
        setBatchDocs((prev) => [...prev, ...added]);
        const first = added[0];
        setActiveDocId(first.id);
        setContentKind(first.kind);
        setCurrentPage(1);
        showToast(
          added.length === 1
            ? `Loaded ${first.name}`
            : `Added ${added.length} documents to batch queue.`
        );
      }
      if (docInputRef.current) docInputRef.current.value = '';
    },
    [showToast]
  );

  // Debounced preview composition engine
  useEffect(() => {
    const seq = ++buildSeqRef.current;
    const timer = window.setTimeout(async () => {
      const hasDoc =
        (contentKind === 'docx' && activeDoc?.kind === 'docx' && activeDoc.buffer) ||
        (contentKind === 'pdf' && activeDoc?.kind === 'pdf' && activeDoc.buffer);
      if (contentKind !== 'text' && !hasDoc) {
        setPreviewData(null);
        setIsBuilding(false);
        return;
      }

      setIsBuilding(true);
      setBuildStatus('Composing live preview...');
      setErrorMsg(null);
      try {
        const result = await buildPreviewData({
          letterhead,
          contentKind,
          textHtml,
          docxBuffer: contentKind === 'docx' && activeDoc?.buffer ? activeDoc.buffer : null,
          docxFileName: activeDoc?.name || 'document.docx',
          pdfBuffer: contentKind === 'pdf' && activeDoc?.buffer ? activeDoc.buffer : null,
          settings,
          onProgress: (msg) => {
            if (buildSeqRef.current === seq) setBuildStatus(msg);
          },
        });
        if (buildSeqRef.current !== seq) return;
        setPreviewData(result);
        setCurrentPage((p) => Math.max(1, Math.min(p, result.pageCount)));
        if (activeDoc && activeDoc.pageCount !== result.pageCount) {
          setBatchDocs((prev) =>
            prev.map((d) =>
              d.id === activeDoc.id ? { ...d, pageCount: result.pageCount, status: 'done' } : d
            )
          );
        }
      } catch (err) {
        if (buildSeqRef.current !== seq) return;
        setErrorMsg(err instanceof Error ? err.message : 'Preview generation failed.');
      } finally {
        if (buildSeqRef.current === seq) {
          setIsBuilding(false);
          setBuildStatus('');
        }
      }
    }, contentKind === 'text' ? 320 : 180);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    letterhead,
    contentKind,
    textHtml,
    activeDoc?.id,
    activeDoc?.buffer,
    settings.fitMode,
    settings.pageSize,
    settings.customWidthMm,
    settings.customHeightMm,
    settings.orientation,
    settings.marginsMm.top,
    settings.marginsMm.right,
    settings.marginsMm.bottom,
    settings.marginsMm.left,
    settings.colorMode,
    settings.printQuality,
    settings.scalePct,
    settings.offsetXmm,
    settings.offsetYmm,
    settings.physicalPrintMode,
    settings.allowOverlap,
    settings.signatureDataUrl,
    settings.signatureName,
  ]);

  const handleFitZoom = useCallback(() => {
    const el = stageContainerRef.current;
    if (!el) return;
    const availW = Math.max(240, el.clientWidth - 36);
    const availH = Math.max(280, el.clientHeight - 52);
    const pageBaseW = targetDimsMm.w * 1.78;
    const pageBaseH = targetDimsMm.h * 1.78;
    const fitW = (availW / pageBaseW) * 100;
    const fitH = (availH / pageBaseH) * 100;
    const fit = Math.round(Math.max(45, Math.min(130, Math.min(fitW, fitH))));
    setZoomPct(fit);
  }, [targetDimsMm.w, targetDimsMm.h]);

  const handleDownloadPdf = useCallback(async () => {
    if (!previewData) return;
    setExportBusy('pdf');
    setErrorMsg(null);
    try {
      const blob = await exportFinalLetterheadPdf(
        {
          letterhead,
          contentKind,
          textHtml,
          docxBuffer: contentKind === 'docx' && activeDoc?.buffer ? activeDoc.buffer : null,
          docxFileName: activeDoc?.name || 'document.docx',
          pdfBuffer: contentKind === 'pdf' && activeDoc?.buffer ? activeDoc.buffer : null,
          settings,
        },
        previewData
      );
      const base =
        contentKind === 'text' ? 'letterhead-document' : baseFileName(activeDoc?.name || 'document');
      const suffix = settings.physicalPrintMode ? '-print-overlay' : '-letterhead';
      downloadBlob(blob, `${base}${suffix}.pdf`);
      showToast('Print-ready PDF downloaded.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setExportBusy(null);
    }
  }, [activeDoc, contentKind, letterhead, previewData, settings, showToast, textHtml]);

  const handlePrintDirect = useCallback(async () => {
    if (!previewData) return;
    setExportBusy('print');
    setErrorMsg(null);
    try {
      const blob = await exportFinalLetterheadPdf(
        {
          letterhead,
          contentKind,
          textHtml,
          docxBuffer: contentKind === 'docx' && activeDoc?.buffer ? activeDoc.buffer : null,
          docxFileName: activeDoc?.name || 'document.docx',
          pdfBuffer: contentKind === 'pdf' && activeDoc?.buffer ? activeDoc.buffer : null,
          settings,
        },
        previewData
      );
      printPdfBlobDirectly(blob);
      showToast('Opening print dialog...');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not prepare print document.');
    } finally {
      setExportBusy(null);
    }
  }, [activeDoc, contentKind, letterhead, previewData, settings, showToast, textHtml]);

  const handleDownloadOptimizedDocx = useCallback(() => {
    if (!previewData?.optimizedDocxBuffer) return;
    setExportBusy('docx');
    const blob = new Blob([previewData.optimizedDocxBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    downloadBlob(blob, `${baseFileName(activeDoc?.name || 'document')}-letterhead-ready.docx`);
    setExportBusy(null);
    showToast('Optimized editable Word (.docx) downloaded.');
  }, [activeDoc?.name, previewData?.optimizedDocxBuffer, showToast]);

  const handleExportBatchZip = useCallback(async () => {
    if (batchDocs.length < 2) return;
    setExportBusy('zip');
    setErrorMsg(null);
    try {
      const zip = new JSZip();
      for (let i = 0; i < batchDocs.length; i++) {
        const doc = batchDocs[i];
        setBuildStatus(`Batch exporting ${i + 1} of ${batchDocs.length}: ${doc.name}`);
        const data = await buildPreviewData({
          letterhead,
          contentKind: doc.kind,
          textHtml: '',
          docxBuffer: doc.kind === 'docx' ? doc.buffer || null : null,
          docxFileName: doc.name,
          pdfBuffer: doc.kind === 'pdf' ? doc.buffer || null : null,
          settings,
        });
        const pdfBlob = await exportFinalLetterheadPdf(
          {
            letterhead,
            contentKind: doc.kind,
            textHtml: '',
            docxBuffer: doc.kind === 'docx' ? doc.buffer || null : null,
            docxFileName: doc.name,
            pdfBuffer: doc.kind === 'pdf' ? doc.buffer || null : null,
            settings,
          },
          data
        );
        zip.file(`${baseFileName(doc.name)}-letterhead.pdf`, await pdfBlob.arrayBuffer());
      }
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(zipBlob, 'smart-letterhead-batch.zip');
      showToast(`Exported ${batchDocs.length} PDFs inside ZIP.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Batch ZIP export failed.');
    } finally {
      setExportBusy(null);
      setBuildStatus('');
    }
  }, [batchDocs, letterhead, settings, showToast]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        if (previewData) {
          e.preventDefault();
          void handlePrintDirect();
        }
        return;
      }

      if (isEditing) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoomPct((z) => Math.min(400, z + 10));
      } else if (e.key === '-') {
        e.preventDefault();
        setZoomPct((z) => Math.max(15, z - 10));
      } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        const step = e.shiftKey ? 2 : 0.5;
        setSettings((prev) => ({
          ...prev,
          offsetXmm:
            e.key === 'ArrowLeft'
              ? Math.round((prev.offsetXmm - step) * 2) / 2
              : e.key === 'ArrowRight'
                ? Math.round((prev.offsetXmm + step) * 2) / 2
                : prev.offsetXmm,
          offsetYmm:
            e.key === 'ArrowUp'
              ? Math.round((prev.offsetYmm - step) * 2) / 2
              : e.key === 'ArrowDown'
                ? Math.round((prev.offsetYmm + step) * 2) / 2
                : prev.offsetYmm,
        }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePrintDirect, handleRedo, handleUndo, previewData]);

  // Rich text editor command helper
  const runCmd = (cmd: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, value);
    if (editorRef.current) setTextHtml(editorRef.current.innerHTML);
  };

  const insertHtmlSnippet = (snippet: string) => {
    editorRef.current?.focus();
    document.execCommand('insertHTML', false, snippet);
    if (editorRef.current) setTextHtml(editorRef.current.innerHTML);
  };

  const updateMargin = (side: keyof MarginsMm, value: number) => {
    const clamped = Math.max(4, Math.min(side === 'top' ? 140 : side === 'bottom' ? 110 : 80, value));
    setSettings((prev) => ({
      ...prev,
      marginsMm: { ...prev.marginsMm, [side]: Math.round(clamped * 2) / 2 },
    }));
  };

  // Drag overlay handler
  const startOverlayDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.closest('[data-lh-page="true"]')?.getBoundingClientRect();
    if (!rect) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originOffsetXmm: settings.offsetXmm,
      originOffsetYmm: settings.offsetYmm,
      pxPerMm: rect.width / Math.max(1, targetDimsMm.w),
      snapshot: {
        marginsMm: { ...settings.marginsMm },
        offsetXmm: settings.offsetXmm,
        offsetYmm: settings.offsetYmm,
        scalePct: settings.scalePct,
      },
    };
  };

  const moveOverlayDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragStateRef.current;
    if (!d || !d.active) return;
    const dxMm = (e.clientX - d.startX) / d.pxPerMm;
    const dyMm = (e.clientY - d.startY) / d.pxPerMm;
    setSettings((prev) => ({
      ...prev,
      offsetXmm: Math.round((d.originOffsetXmm + dxMm) * 2) / 2,
      offsetYmm: Math.round((d.originOffsetYmm + dyMm) * 2) / 2,
    }));
  };

  const endOverlayDrag = () => {
    const d = dragStateRef.current;
    if (!d || !d.active) return;
    if (d.originOffsetXmm !== settings.offsetXmm || d.originOffsetYmm !== settings.offsetYmm) {
      pushHistory(d.snapshot);
    }
    dragStateRef.current = null;
  };

  // Preview geometry
  const pageDisplayWpx = Math.round(targetDimsMm.w * 1.78 * (zoomPct / 100));
  const pageAspectPct = (targetDimsMm.h / Math.max(1, targetDimsMm.w)) * 100;
  const totalPages = previewData?.pageCount || 1;
  const safePageIdx = Math.max(0, Math.min(totalPages - 1, currentPage - 1));

  const getBgUrlForPageIndex = (idx: number): string | null => {
    if (!letterhead) return null;
    if (settings.letterheadMode === 'first-page-only' && idx > 0) return null;
    if (settings.letterheadMode === 'different-subsequent' && idx > 0) {
      return letterhead.continuationPreviewDataUrl || letterhead.previewDataUrl;
    }
    return letterhead.previewDataUrl;
  };

  const activeBgUrl = getBgUrlForPageIndex(safePageIdx);
  const bgVisible =
    Boolean(activeBgUrl) && (!settings.physicalPrintMode || settings.showPhysicalReference);
  const bgOpacity = settings.physicalPrintMode ? 0.26 : 1;

  const mLeftPct = (settings.marginsMm.left / targetDimsMm.w) * 100;
  const mRightPct = (settings.marginsMm.right / targetDimsMm.w) * 100;
  const mTopPct = (settings.marginsMm.top / targetDimsMm.h) * 100;
  const mBottomPct = (settings.marginsMm.bottom / targetDimsMm.h) * 100;
  const offXPct = (settings.offsetXmm / targetDimsMm.w) * 100;
  const offYPct = (settings.offsetYmm / targetDimsMm.h) * 100;

  const stepItems: { id: StepTab; code: string; label: string; done: boolean }[] = [
    { id: 'letterhead', code: 'A', label: 'Letterhead', done: Boolean(letterhead || settings.physicalPrintMode) },
    {
      id: 'content',
      code: 'B',
      label: 'Content',
      done: contentKind === 'text' ? textHtml.replace(/<[^>]+>/g, '').trim().length > 0 : Boolean(activeDoc),
    },
    { id: 'settings', code: 'C', label: 'Auto Adjust', done: Boolean(previewData) },
    { id: 'export', code: 'D–E', label: 'Print & Export', done: false },
  ];

  const renderPageCanvas = (pageIdx: number, showLetterhead: boolean, interactive: boolean) => {
    const bgUrl = showLetterhead ? getBgUrlForPageIndex(pageIdx) : null;
    const isVisibleBg =
      Boolean(bgUrl) && (!settings.physicalPrintMode || settings.showPhysicalReference || !showLetterhead);
    const ov = previewData?.overlayPages[pageIdx] || null;
    const pdfThumb = previewData?.pdfSourceThumbnails[pageIdx] || null;

    return (
      <div
        data-lh-page="true"
        className="relative bg-white shadow-[0_8px_28px_rgba(15,23,42,0.12)] border border-border overflow-hidden select-none mx-auto"
        style={{
          width: interactive ? `${pageDisplayWpx}px` : '100%',
          paddingTop: `${pageAspectPct}%`,
        }}
      >
        {/* Letterhead Background Layer */}
        {isVisibleBg && bgUrl && (
          <img
            src={bgUrl}
            alt="Letterhead template"
            draggable={false}
            className={`absolute inset-0 w-full h-full pointer-events-none ${
              settings.imagePosition === 'cover' ? 'object-cover' : 'object-contain'
            } ${settings.colorMode === 'grayscale' ? 'grayscale' : ''}`}
            style={{ opacity: showLetterhead ? bgOpacity : 0 }}
          />
        )}

        {/* Faint Watermark */}
        {settings.watermarkText.trim() && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden">
            <span
              className="font-bold uppercase tracking-widest text-neutral-500/15 whitespace-nowrap"
              style={{
                fontSize: `${Math.max(16, Math.round(pageDisplayWpx * 0.085))}px`,
                transform: 'rotate(-32deg)',
              }}
            >
              {settings.watermarkText}
            </span>
          </div>
        )}

        {/* Safe Zone Guides (preview only) */}
        {interactive && settings.showSafeGuides && (
          <>
            <div
              className="absolute inset-x-0 top-0 pointer-events-none bg-amber-500/10 border-b border-dashed border-amber-600/50"
              style={{ height: `${mTopPct}%` }}
            />
            <div
              className="absolute inset-x-0 bottom-0 pointer-events-none bg-amber-500/10 border-t border-dashed border-amber-600/50"
              style={{ height: `${mBottomPct}%` }}
            />
            <div
              className="absolute pointer-events-none border border-dashed border-accent/60"
              style={{
                top: `${mTopPct}%`,
                bottom: `${mBottomPct}%`,
                left: `${mLeftPct}%`,
                right: `${mRightPct}%`,
              }}
            />
          </>
        )}

        {/* Content Overlay Layer (Draggable) */}
        {ov && ov.sourceKind === 'docx' && (
          <div
            onPointerDown={interactive ? startOverlayDrag : undefined}
            onPointerMove={interactive ? moveOverlayDrag : undefined}
            onPointerUp={interactive ? endOverlayDrag : undefined}
            onPointerCancel={interactive ? endOverlayDrag : undefined}
            className={`absolute inset-0 ${interactive ? 'cursor-grab active:cursor-grabbing touch-none' : 'pointer-events-none'}`}
            style={{
              transform: `translate(${offXPct}%, ${offYPct}%) scale(${settings.scalePct / 100})`,
              transformOrigin: 'center center',
            }}
          >
            <img
              src={ov.dataUrl}
              alt={`Document page ${pageIdx + 1}`}
              draggable={false}
              className={`w-full h-full object-contain pointer-events-none ${
                settings.colorMode === 'grayscale' ? 'grayscale' : ''
              }`}
            />
          </div>
        )}

        {((ov && ov.sourceKind === 'text') || pdfThumb) && (
          <div
            onPointerDown={interactive ? startOverlayDrag : undefined}
            onPointerMove={interactive ? moveOverlayDrag : undefined}
            onPointerUp={interactive ? endOverlayDrag : undefined}
            onPointerCancel={interactive ? endOverlayDrag : undefined}
            className={`absolute flex items-start justify-center ${
              interactive ? 'cursor-grab active:cursor-grabbing touch-none' : 'pointer-events-none'
            }`}
            style={{
              top: `${mTopPct}%`,
              bottom: `${mBottomPct}%`,
              left: `${mLeftPct}%`,
              right: `${mRightPct}%`,
              transform: `translate(${offXPct}%, ${offYPct}%) scale(${settings.scalePct / 100})`,
              transformOrigin: 'top center',
            }}
          >
            <img
              src={ov ? ov.dataUrl : pdfThumb!}
              alt={`Page ${pageIdx + 1} content`}
              draggable={false}
              className={`max-w-full max-h-full w-full h-full object-contain object-top pointer-events-none ${
                settings.colorMode === 'grayscale' ? 'grayscale' : ''
              }`}
            />
          </div>
        )}

        {/* Date stamp (Page 1) */}
        {pageIdx === 0 && settings.showDateStamp && settings.dateText.trim() && (
          <div
            className="absolute pointer-events-none text-neutral-700 font-medium"
            style={{
              top: `calc(${mTopPct}% + ${offYPct}% + 2px)`,
              right: `calc(${mRightPct}% - ${offXPct}%)`,
              fontSize: `${Math.max(8, Math.round(pageDisplayWpx * 0.017))}px`,
            }}
          >
            Date: {settings.dateText}
          </div>
        )}

        {/* Confidential Stamp */}
        {settings.confidentialStamp && (
          <div
            className={`absolute pointer-events-none border font-bold tracking-wider px-1.5 py-0.5 ${
              settings.colorMode === 'grayscale'
                ? 'border-neutral-600 text-neutral-600'
                : 'border-red-700 text-red-700'
            }`}
            style={{
              top: `${Math.max(2, mTopPct - 4)}%`,
              right: `${mRightPct}%`,
              fontSize: `${Math.max(7, Math.round(pageDisplayWpx * 0.015))}px`,
            }}
          >
            CONFIDENTIAL
          </div>
        )}

        {/* Signature Block (Last Page) */}
        {pageIdx === totalPages - 1 && (settings.signatureDataUrl || settings.signatureName.trim()) && (
          <div
            className="absolute pointer-events-none flex flex-col"
            style={{
              bottom: `calc(${mBottomPct}% - ${offYPct}% + 4px)`,
              left: settings.signatureAlign === 'left' ? `calc(${mLeftPct}% + ${offXPct}%)` : undefined,
              right: settings.signatureAlign === 'right' ? `calc(${mRightPct}% - ${offXPct}%)` : undefined,
              alignItems: settings.signatureAlign === 'left' ? 'flex-start' : 'flex-end',
            }}
          >
            {settings.signatureDataUrl && (
              <img
                src={settings.signatureDataUrl}
                alt="Signature"
                className="object-contain mb-0.5"
                style={{ maxHeight: `${Math.max(18, Math.round(pageDisplayWpx * 0.075))}px`, maxWidth: '120px' }}
              />
            )}
            {settings.signatureName && (
              <span
                className="font-semibold text-neutral-900 leading-tight"
                style={{ fontSize: `${Math.max(8, Math.round(pageDisplayWpx * 0.017))}px` }}
              >
                {settings.signatureName}
              </span>
            )}
            {settings.signatureTitle && (
              <span
                className="text-neutral-500 leading-tight"
                style={{ fontSize: `${Math.max(7, Math.round(pageDisplayWpx * 0.014))}px` }}
              >
                {settings.signatureTitle}
              </span>
            )}
          </div>
        )}

        {/* Page numbering */}
        {settings.showPageNumbers && (
          <div
            className="absolute inset-x-0 text-center pointer-events-none text-neutral-500"
            style={{
              bottom: `${Math.max(1, mBottomPct + 0.5)}%`,
              fontSize: `${Math.max(7, Math.round(pageDisplayWpx * 0.0145))}px`,
            }}
          >
            Page {pageIdx + 1} of {totalPages}
          </div>
        )}

        {/* Empty overlay cue */}
        {!ov && !pdfThumb && !isBuilding && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center pointer-events-none">
            <div className="max-w-xs rounded-lg bg-white/85 px-4 py-3 border border-border">
              <p className="text-xs font-medium text-text-primary">Add text, Word (.docx), or PDF content</p>
              <p className="text-[11px] text-text-muted mt-0.5">
                Content will align automatically inside the printable area.
              </p>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Guided Step Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-surface border border-border rounded-xl p-2 sm:px-3 sm:py-2">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {stepItems.map((step) => {
            const active = activeTab === step.id;
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => setActiveTab(step.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-accent text-white'
                    : 'text-text-secondary hover:bg-bg-secondary hover:text-text-primary'
                }`}
              >
                <span
                  className={`inline-flex items-center justify-center w-4 h-4 rounded-full text-[10px] font-bold ${
                    active
                      ? 'bg-white/25 text-white'
                      : step.done
                        ? 'bg-success/15 text-success'
                        : 'bg-bg-secondary text-text-muted'
                  }`}
                >
                  {step.done && !active ? '✓' : step.code}
                </span>
                {step.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 ml-auto">
          <button
            type="button"
            onClick={handleUndo}
            disabled={history.length === 0}
            title="Undo (Ctrl+Z)"
            className="p-1.5 rounded-lg border border-border text-text-secondary hover:bg-bg-secondary disabled:opacity-40 transition-colors"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={future.length === 0}
            title="Redo (Ctrl+Shift+Z)"
            className="p-1.5 rounded-lg border border-border text-text-secondary hover:bg-bg-secondary disabled:opacity-40 transition-colors"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handlePrintDirect}
            disabled={!previewData || exportBusy !== null}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-xs font-semibold text-text-primary hover:bg-bg-secondary disabled:opacity-45 transition-colors"
          >
            {exportBusy === 'print' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
            Print
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={!previewData || exportBusy !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold hover:opacity-90 disabled:opacity-45 transition-opacity"
          >
            {exportBusy === 'pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            Download PDF
          </button>
        </div>
      </div>

      {/* Inline error / toast feedback */}
      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
          <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="flex-1">{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-[11px] font-semibold underline">
            Dismiss
          </button>
        </div>
      )}
      {toastMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-success/30 bg-success/5 px-3.5 py-2 text-xs text-success font-medium">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Main 2-Pane Studio Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-[380px_minmax(0,1fr)] gap-3 items-start">
        {/* LEFT INSPECTOR (Steps A, B, C, E) */}
        <div className="bg-surface border border-border rounded-xl overflow-hidden flex flex-col">
          <div className="p-3 sm:p-3.5 space-y-3.5 max-h-[540px] overflow-y-auto">
            {/* TAB A: UPLOAD LETTERHEAD */}
            {activeTab === 'letterhead' && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-sm font-bold text-text-primary">A. Upload Letterhead</h2>
                  <p className="text-xs text-text-muted mt-0.5">
                    PDF, JPG, JPEG, or PNG. Logos, headers, footers, and borders are detected locally.
                  </p>
                </div>

                {/* Dropzone */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setLhDragOver(true);
                  }}
                  onDragLeave={() => setLhDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setLhDragOver(false);
                    void handleLetterheadFile(e.dataTransfer.files?.[0]);
                  }}
                  onClick={() => lhInputRef.current?.click()}
                  className={`rounded-xl border-2 border-dashed p-5 text-center cursor-pointer transition-colors ${
                    lhDragOver
                      ? 'border-accent bg-accent/5'
                      : 'border-border bg-bg-secondary/40 hover:border-accent/60'
                  }`}
                >
                  <input
                    ref={lhInputRef}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                    className="hidden"
                    onChange={(e) => void handleLetterheadFile(e.target.files?.[0])}
                  />
                  {letterheadLoading ? (
                    <div className="flex flex-col items-center gap-2 py-2">
                      <Loader2 className="w-6 h-6 text-accent animate-spin" />
                      <span className="text-xs font-medium text-text-primary">Analyzing letterhead layout...</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1.5">
                      <Upload className="w-6 h-6 text-accent" />
                      <p className="text-xs font-semibold text-text-primary">
                        {letterhead ? 'Replace letterhead template' : 'Drop letterhead PDF or image here'}
                      </p>
                      <p className="text-[11px] text-text-muted">Single-page or multi-page • Max 35 MB • 100% private</p>
                    </div>
                  )}
                </div>

                {/* Active letterhead summary */}
                {letterhead && (
                  <div className="rounded-xl border border-border bg-bg-secondary/30 p-3 space-y-2.5">
                    <div className="flex items-start gap-2.5">
                      <img
                        src={letterhead.previewDataUrl}
                        alt={letterhead.name}
                        className="w-12 h-16 rounded border border-border object-contain bg-white shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-text-primary truncate">{letterhead.name}</p>
                        <p className="text-[11px] text-text-muted tabular-nums mt-0.5">
                          {letterhead.kind.toUpperCase()} • {letterhead.pageCount} {letterhead.pageCount === 1 ? 'page' : 'pages'} •{' '}
                          {letterhead.widthMm}×{letterhead.heightMm} mm • {formatFileSize(letterhead.fileSizeBytes)}
                        </p>
                        <p
                          className={`text-[11px] font-medium mt-1 ${
                            letterhead.detectionConfidence === 'high'
                              ? 'text-success'
                              : letterhead.detectionConfidence === 'medium'
                                ? 'text-amber-600'
                                : 'text-red-600'
                          }`}
                        >
                          Detection confidence: {letterhead.detectionConfidence.toUpperCase()}
                        </p>
                      </div>
                    </div>

                    <p className="text-[11px] text-text-secondary leading-relaxed">{letterhead.detectionNote}</p>

                    <div className="grid grid-cols-2 gap-1.5 text-[11px] text-text-secondary pt-1 border-t border-border/60 tabular-nums">
                      <span>Header reserved: {letterhead.detectedMarginsMm.top} mm</span>
                      <span>Footer reserved: {letterhead.detectedMarginsMm.bottom} mm</span>
                      <span>Left safe: {letterhead.detectedMarginsMm.left} mm</span>
                      <span>Right safe: {letterhead.detectedMarginsMm.right} mm</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={handleSaveTemplate}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-surface text-[11px] font-semibold text-text-primary hover:bg-bg-secondary"
                      >
                        <Save className="w-3 h-3" /> Save Locally
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleDefaultTemplate(letterhead)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                          defaultTemplateId === letterhead.id
                            ? 'border-accent bg-accent/10 text-accent'
                            : 'border-border bg-surface text-text-primary hover:bg-bg-secondary'
                        }`}
                      >
                        <Star className="w-3 h-3" />
                        {defaultTemplateId === letterhead.id ? 'Session Default' : 'Set Default'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLetterhead(null);
                          showToast('Letterhead removed.');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-surface text-[11px] font-medium text-red-600 hover:bg-red-500/5 ml-auto"
                      >
                        <Trash2 className="w-3 h-3" /> Remove
                      </button>
                    </div>
                  </div>
                )}

                {/* Image positioning mode */}
                {letterhead?.kind === 'image' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-text-primary">Image Letterhead Fit</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['contain', 'cover'] as const).map((pos) => (
                        <button
                          key={pos}
                          type="button"
                          onClick={() => setSettings((prev) => ({ ...prev, imagePosition: pos }))}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold capitalize ${
                            settings.imagePosition === pos
                              ? 'border-accent bg-accent/10 text-accent'
                              : 'border-border bg-surface text-text-secondary hover:bg-bg-secondary'
                          }`}
                        >
                          {pos === 'contain' ? 'Fit Entire Page' : 'Fill / Bleed Edge'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Multi-page continuation template */}
                <div className="rounded-xl border border-border p-3 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-accent" />
                    <span className="text-xs font-semibold text-text-primary">Multi-Page Letterhead Mode</span>
                  </div>
                  <div className="space-y-1">
                    {(
                      [
                        { id: 'all-pages', label: 'Apply letterhead to every page' },
                        { id: 'first-page-only', label: 'First page only (blank continuation)' },
                        { id: 'different-subsequent', label: 'Different page 2+ continuation' },
                      ] as { id: LetterheadPageMode; label: string }[]
                    ).map((opt) => (
                      <label key={opt.id} className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
                        <input
                          type="radio"
                          name="lhMode"
                          checked={settings.letterheadMode === opt.id}
                          onChange={() => setSettings((prev) => ({ ...prev, letterheadMode: opt.id }))}
                          className="accent-[#e8501a]"
                        />
                        {opt.label}
                      </label>
                    ))}
                  </div>
                  {settings.letterheadMode === 'different-subsequent' && letterhead && (
                    <div className="pt-1.5 border-t border-border/60">
                      <input
                        ref={contInputRef}
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png"
                        className="hidden"
                        onChange={(e) => void handleContinuationFile(e.target.files?.[0])}
                      />
                      <button
                        type="button"
                        onClick={() => contInputRef.current?.click()}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-dashed border-border text-[11px] font-semibold text-text-primary hover:border-accent"
                      >
                        {continuationLoading ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Plus className="w-3 h-3" />
                        )}
                        {letterhead.continuationPreviewDataUrl
                          ? 'Replace page 2+ continuation file'
                          : 'Upload separate page 2+ file'}
                      </button>
                    </div>
                  )}
                </div>

                {/* Saved Local Templates */}
                {savedTemplates.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-text-primary">Saved Templates (This Device)</h3>
                    <div className="space-y-1.5">
                      {savedTemplates.map((tpl) => (
                        <div
                          key={tpl.id}
                          className={`flex items-center gap-2 rounded-lg border p-2 ${
                            letterhead?.id === tpl.id ? 'border-accent bg-accent/5' : 'border-border bg-bg-secondary/20'
                          }`}
                        >
                          <img
                            src={tpl.previewDataUrl}
                            alt={tpl.name}
                            className="w-8 h-11 rounded border border-border object-contain bg-white shrink-0"
                          />
                          <button
                            type="button"
                            onClick={() => applyLetterheadAsset(tpl)}
                            className="flex-1 min-w-0 text-left"
                          >
                            <p className="text-xs font-semibold text-text-primary truncate">{tpl.name}</p>
                            <p className="text-[10px] text-text-muted tabular-nums">
                              {tpl.widthMm}×{tpl.heightMm} mm {defaultTemplateId === tpl.id ? '• Default' : ''}
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTemplate(tpl.id)}
                            title="Delete template"
                            className="p-1 text-text-muted hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setActiveTab('content')}
                  className="w-full py-2 rounded-lg bg-accent text-white text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  Next: Add Document or Content →
                </button>
              </div>
            )}

            {/* TAB B: CONTENT INPUT */}
            {activeTab === 'content' && (
              <div className="space-y-3.5">
                <div>
                  <h2 className="text-sm font-bold text-text-primary">B. Add Document or Content</h2>
                  <p className="text-xs text-text-muted mt-0.5">
                    Type formatted text, upload Word (.docx), or upload vector PDF documents.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-bg-secondary">
                  {(
                    [
                      { id: 'text', label: 'Normal Text', Icon: Type },
                      { id: 'docx', label: 'Word .docx', Icon: FileText },
                      { id: 'pdf', label: 'PDF File', Icon: FileUp },
                    ] as const
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setContentKind(id);
                        setCurrentPage(1);
                      }}
                      className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md text-[11px] font-semibold transition-colors ${
                        contentKind === id
                          ? 'bg-surface text-text-primary shadow-sm'
                          : 'text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {label}
                    </button>
                  ))}
                </div>

                {contentKind === 'text' ? (
                  <div className="space-y-2">
                    {/* Formatting Toolbar */}
                    <div className="rounded-lg border border-border bg-bg-secondary/40 p-1.5 flex flex-wrap items-center gap-1">
                      <select
                        aria-label="Font family"
                        onChange={(e) => runCmd('fontName', e.target.value)}
                        defaultValue="Calibri"
                        className="h-7 px-1.5 rounded border border-border bg-surface text-[11px] text-text-primary"
                      >
                        <option value="Calibri">Calibri</option>
                        <option value="Arial">Arial</option>
                        <option value="Georgia">Georgia</option>
                        <option value="Times New Roman">Times</option>
                        <option value="Courier New">Mono</option>
                      </select>
                      <select
                        aria-label="Font size"
                        onChange={(e) => runCmd('fontSize', e.target.value)}
                        defaultValue="3"
                        className="h-7 px-1.5 rounded border border-border bg-surface text-[11px] text-text-primary"
                      >
                        <option value="1">9pt</option>
                        <option value="2">10pt</option>
                        <option value="3">11pt</option>
                        <option value="4">13pt</option>
                        <option value="5">16pt</option>
                        <option value="6">20pt</option>
                      </select>
                      <button type="button" onClick={() => runCmd('formatBlock', '<h2>')} className="px-1.5 h-7 rounded border border-border bg-surface text-[11px] font-bold hover:bg-bg-secondary" title="Heading">
                        H2
                      </button>
                      <button type="button" onClick={() => runCmd('formatBlock', '<p>')} className="px-1.5 h-7 rounded border border-border bg-surface text-[11px] hover:bg-bg-secondary" title="Paragraph">
                        P
                      </button>
                      <button type="button" onClick={() => runCmd('bold')} className="p-1.5 rounded hover:bg-bg-secondary" title="Bold">
                        <Bold className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => runCmd('italic')} className="p-1.5 rounded hover:bg-bg-secondary" title="Italic">
                        <Italic className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => runCmd('underline')} className="p-1.5 rounded hover:bg-bg-secondary" title="Underline">
                        <Underline className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => runCmd('justifyLeft')} className="p-1.5 rounded hover:bg-bg-secondary" title="Align Left">
                        <AlignLeft className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => runCmd('justifyCenter')} className="p-1.5 rounded hover:bg-bg-secondary" title="Center">
                        <AlignCenter className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => runCmd('justifyRight')} className="p-1.5 rounded hover:bg-bg-secondary" title="Align Right">
                        <AlignRight className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => runCmd('justifyFull')} className="p-1.5 rounded hover:bg-bg-secondary" title="Justify">
                        <AlignJustify className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => runCmd('insertUnorderedList')} className="p-1.5 rounded hover:bg-bg-secondary" title="Bullet list">
                        <List className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => runCmd('insertOrderedList')} className="p-1.5 rounded hover:bg-bg-secondary" title="Numbered list">
                        <ListOrdered className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          insertHtmlSnippet(
                            '<table><thead><tr><th>Item</th><th>Qty</th><th>Amount</th></tr></thead><tbody><tr><td>Description</td><td>1</td><td>0.00</td></tr></tbody></table><p></p>'
                          )
                        }
                        className="p-1.5 rounded hover:bg-bg-secondary"
                        title="Insert Table"
                      >
                        <Table className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => insertHtmlSnippet(`<p><strong>Date:</strong> ${settings.dateText}</p>`)}
                        className="p-1.5 rounded hover:bg-bg-secondary"
                        title="Insert Date"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          insertHtmlSnippet(
                            '<p><br>______________________<br><strong>Authorized Signatory</strong><br>Designation</p>'
                          )
                        }
                        className="p-1.5 rounded hover:bg-bg-secondary"
                        title="Insert Signature Line"
                      >
                        <PenTool className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* ContentEditable Surface */}
                    <div
                      ref={editorRef}
                      contentEditable
                      suppressContentEditableWarning
                      onInput={(e) => setTextHtml((e.currentTarget as HTMLDivElement).innerHTML)}
                      className="min-h-[270px] max-h-[380px] overflow-y-auto rounded-lg border border-border bg-white text-neutral-900 p-3 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-accent/30 [&_h2]:text-sm [&_h2]:font-bold [&_h2]:mb-1.5 [&_h3]:text-xs [&_h3]:font-bold [&_h3]:mt-2 [&_h3]:mb-1 [&_p]:mb-1.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_table]:w-full [&_table]:border-collapse [&_table]:my-2 [&_td]:border [&_td]:border-neutral-300 [&_td]:p-1 [&_th]:border [&_th]:border-neutral-300 [&_th]:bg-neutral-100 [&_th]:p-1"
                    />

                    <div className="flex items-center justify-between text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          setTextHtml(SAMPLE_LETTER_HTML);
                          if (editorRef.current) editorRef.current.innerHTML = SAMPLE_LETTER_HTML;
                        }}
                        className="font-medium text-accent hover:underline"
                      >
                        Load sample letter
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTextHtml('<p></p>');
                          if (editorRef.current) editorRef.current.innerHTML = '<p></p>';
                        }}
                        className="font-medium text-text-muted hover:text-red-600"
                      >
                        Clear text
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDocDragOver(true);
                      }}
                      onDragLeave={() => setDocDragOver(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDocDragOver(false);
                        void handleContentFiles(e.dataTransfer.files);
                      }}
                      onClick={() => docInputRef.current?.click()}
                      className={`rounded-xl border-2 border-dashed p-5 text-center cursor-pointer transition-colors ${
                        docDragOver
                          ? 'border-accent bg-accent/5'
                          : 'border-border bg-bg-secondary/40 hover:border-accent/60'
                      }`}
                    >
                      <input
                        ref={docInputRef}
                        type="file"
                        multiple
                        accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                        className="hidden"
                        onChange={(e) => e.target.files && void handleContentFiles(e.target.files)}
                      />
                      <FileUp className="w-6 h-6 text-accent mx-auto mb-1.5" />
                      <p className="text-xs font-semibold text-text-primary">
                        Upload {contentKind === 'docx' ? 'Word (.docx)' : 'PDF (.pdf)'} file(s)
                      </p>
                      <p className="text-[11px] text-text-muted mt-0.5">
                        {contentKind === 'pdf'
                          ? 'Vector text & graphics preserved directly via embedPages.'
                          : 'Formatting, tables & lists auto-adjusted to printable area.'}
                      </p>
                    </div>

                    {/* Batch Queue */}
                    {batchDocs.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-text-primary">
                            Uploaded Documents ({batchDocs.length})
                          </span>
                          {batchDocs.length > 1 && (
                            <button
                              type="button"
                              onClick={handleExportBatchZip}
                              disabled={exportBusy !== null}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:underline"
                            >
                              <FolderArchive className="w-3.5 h-3.5" /> Export All (ZIP)
                            </button>
                          )}
                        </div>
                        {batchDocs.map((doc) => (
                          <div
                            key={doc.id}
                            className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 ${
                              activeDocId === doc.id
                                ? 'border-accent bg-accent/5'
                                : 'border-border bg-bg-secondary/20'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setActiveDocId(doc.id);
                                setContentKind(doc.kind);
                                setCurrentPage(1);
                              }}
                              className="flex-1 min-w-0 text-left"
                            >
                              <p className="text-xs font-semibold text-text-primary truncate">{doc.name}</p>
                              <p className="text-[10px] text-text-muted tabular-nums">
                                {doc.kind.toUpperCase()} • {formatFileSize(doc.sizeBytes)}
                                {doc.status === 'done' ? ` • ${doc.pageCount} pg` : ''}
                              </p>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setBatchDocs((prev) => {
                                  const next = prev.filter((x) => x.id !== doc.id);
                                  if (activeDocId === doc.id) {
                                    setActiveDocId(next[0]?.id || null);
                                  }
                                  return next;
                                });
                              }}
                              className="p-1 text-text-muted hover:text-red-600"
                              title="Remove file"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className="w-full py-2 rounded-lg bg-accent text-white text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  Next: Auto Adjust &amp; Print Settings →
                </button>
              </div>
            )}

            {/* TAB C: AUTO ADJUST & PRINT SETTINGS */}
            {activeTab === 'settings' && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-sm font-bold text-text-primary">C. Auto Adjust Settings</h2>
                  <p className="text-xs text-text-muted mt-0.5">
                    Fine-tune safe margins, fit mode, page size, or enable physical pre-printed paper mode.
                  </p>
                </div>

                {/* Fit Mode */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-text-primary">Smart Fit Mode</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'standard', label: 'Standard' },
                        { id: 'smart', label: 'Smart Fit' },
                        { id: 'compact', label: 'Compact' },
                      ] as { id: FitMode; label: string }[]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSettings((prev) => ({ ...prev, fitMode: m.id }))}
                        className={`py-1.5 rounded-lg border text-xs font-semibold ${
                          settings.fitMode === m.id
                            ? 'border-accent bg-accent/10 text-accent'
                            : 'border-border bg-surface text-text-secondary hover:bg-bg-secondary'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Physical Letterhead Printing Mode */}
                <div className="rounded-xl border border-border bg-bg-secondary/30 p-3 space-y-2">
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.physicalPrintMode}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, physicalPrintMode: e.target.checked }))
                      }
                      className="mt-0.5 accent-[#e8501a]"
                    />
                    <div>
                      <span className="text-xs font-bold text-text-primary block">
                        Print on Existing Physical Letterhead
                      </span>
                      <span className="text-[11px] text-text-muted leading-snug block">
                        Omits the uploaded letterhead background from the exported PDF &amp; print output.
                      </span>
                    </div>
                  </label>
                  {settings.physicalPrintMode && (
                    <label className="flex items-center gap-2 text-[11px] text-text-secondary pl-5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settings.showPhysicalReference}
                        onChange={(e) =>
                          setSettings((prev) => ({ ...prev, showPhysicalReference: e.target.checked }))
                        }
                        className="accent-[#e8501a]"
                      />
                      Show faint alignment reference in preview only
                    </label>
                  )}
                </div>

                {/* Editable Safe Boundaries */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-text-primary">Safe Printable Margins (mm)</span>
                    <button
                      type="button"
                      onClick={handleResetPosition}
                      className="text-[11px] font-medium text-accent hover:underline"
                    >
                      Reset detected
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {(
                      [
                        { key: 'top', label: 'Header / Top' },
                        { key: 'bottom', label: 'Footer / Bottom' },
                        { key: 'left', label: 'Left Reserved' },
                        { key: 'right', label: 'Right Reserved' },
                      ] as { key: keyof MarginsMm; label: string }[]
                    ).map(({ key, label }) => (
                      <div key={key} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-text-secondary">{label}</span>
                          <span className="font-semibold text-text-primary tabular-nums">{settings.marginsMm[key]} mm</span>
                        </div>
                        <input
                          type="number"
                          min={4}
                          max={key === 'top' ? 140 : key === 'bottom' ? 110 : 80}
                          step={0.5}
                          value={settings.marginsMm[key]}
                          onChange={(e) => updateMargin(key, Number(e.target.value) || 0)}
                          className="w-full px-2 py-1 rounded border border-border bg-surface text-xs text-text-primary tabular-nums"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-3 pt-1">
                    <label className="flex items-center gap-1.5 text-[11px] text-text-secondary cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settings.showSafeGuides}
                        onChange={(e) => setSettings((prev) => ({ ...prev, showSafeGuides: e.target.checked }))}
                        className="accent-[#e8501a]"
                      />
                      Show safe guides
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] text-text-secondary cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settings.allowOverlap}
                        onChange={(e) => setSettings((prev) => ({ ...prev, allowOverlap: e.target.checked }))}
                        className="accent-[#e8501a]"
                      />
                      Allow header/footer overlap
                    </label>
                  </div>
                </div>

                {/* Calibration Offsets & Scale */}
                <div className="space-y-2 border-t border-border/60 pt-3">
                  <span className="text-xs font-semibold text-text-primary">Alignment &amp; Scale Calibration</span>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] text-text-muted block mb-0.5">Offset X (mm)</label>
                      <input
                        type="number"
                        step={0.5}
                        value={settings.offsetXmm}
                        onChange={(e) =>
                          setSettings((prev) => ({ ...prev, offsetXmm: Number(e.target.value) || 0 }))
                        }
                        className="w-full px-2 py-1 rounded border border-border bg-surface text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-text-muted block mb-0.5">Offset Y (mm)</label>
                      <input
                        type="number"
                        step={0.5}
                        value={settings.offsetYmm}
                        onChange={(e) =>
                          setSettings((prev) => ({ ...prev, offsetYmm: Number(e.target.value) || 0 }))
                        }
                        className="w-full px-2 py-1 rounded border border-border bg-surface text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-text-muted block mb-0.5">Scale (%)</label>
                      <input
                        type="number"
                        min={50}
                        max={130}
                        step={1}
                        value={settings.scalePct}
                        onChange={(e) =>
                          setSettings((prev) => ({
                            ...prev,
                            scalePct: Math.max(50, Math.min(130, Number(e.target.value) || 100)),
                          }))
                        }
                        className="w-full px-2 py-1 rounded border border-border bg-surface text-xs tabular-nums"
                      />
                    </div>
                  </div>
                </div>

                {/* Page Setup */}
                <div className="space-y-2 border-t border-border/60 pt-3">
                  <span className="text-xs font-semibold text-text-primary">Page &amp; Print Setup</span>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label="Page size"
                      value={settings.pageSize}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, pageSize: e.target.value as PageSizeKey }))
                      }
                      className="px-2 py-1.5 rounded-lg border border-border bg-surface text-xs text-text-primary"
                    >
                      <option value="a4">A4 (210 × 297 mm)</option>
                      <option value="a5">A5 (148 × 210 mm)</option>
                      <option value="letter">Letter (8.5 × 11 in)</option>
                      <option value="legal">Legal (8.5 × 14 in)</option>
                      <option value="custom">Custom (mm)</option>
                    </select>
                    <select
                      aria-label="Orientation"
                      value={settings.orientation}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          orientation: e.target.value as 'portrait' | 'landscape',
                        }))
                      }
                      className="px-2 py-1.5 rounded-lg border border-border bg-surface text-xs text-text-primary"
                    >
                      <option value="portrait">Portrait</option>
                      <option value="landscape">Landscape</option>
                    </select>
                  </div>
                  {settings.pageSize === 'custom' && (
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        min={80}
                        max={450}
                        value={settings.customWidthMm}
                        onChange={(e) =>
                          setSettings((prev) => ({ ...prev, customWidthMm: Number(e.target.value) || 210 }))
                        }
                        placeholder="Width mm"
                        className="px-2 py-1 rounded border border-border bg-surface text-xs tabular-nums"
                      />
                      <input
                        type="number"
                        min={80}
                        max={600}
                        value={settings.customHeightMm}
                        onChange={(e) =>
                          setSettings((prev) => ({ ...prev, customHeightMm: Number(e.target.value) || 297 }))
                        }
                        placeholder="Height mm"
                        className="px-2 py-1 rounded border border-border bg-surface text-xs tabular-nums"
                      />
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-1.5">
                    <select
                      aria-label="Color mode"
                      value={settings.colorMode}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          colorMode: e.target.value as 'color' | 'grayscale',
                        }))
                      }
                      className="px-2 py-1 rounded border border-border bg-surface text-[11px]"
                    >
                      <option value="color">Color</option>
                      <option value="grayscale">Grayscale</option>
                    </select>
                    <select
                      aria-label="Print quality"
                      value={settings.printQuality}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          printQuality: e.target.value as 'standard' | 'high',
                        }))
                      }
                      className="px-2 py-1 rounded border border-border bg-surface text-[11px]"
                    >
                      <option value="high">High DPI</option>
                      <option value="standard">Standard</option>
                    </select>
                    <select
                      aria-label="Duplex hint"
                      value={settings.duplexMode}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          duplexMode: e.target.value as 'single' | 'double',
                        }))
                      }
                      className="px-2 py-1 rounded border border-border bg-surface text-[11px]"
                    >
                      <option value="single">1-Sided</option>
                      <option value="double">2-Sided</option>
                    </select>
                  </div>
                </div>

                {/* Stamps, Date, Page Numbers & Signature */}
                <div className="space-y-2.5 border-t border-border/60 pt-3">
                  <span className="text-xs font-semibold text-text-primary">Document Extras</span>
                  <div className="flex flex-wrap gap-3 text-xs text-text-secondary">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settings.showPageNumbers}
                        onChange={(e) => setSettings((prev) => ({ ...prev, showPageNumbers: e.target.checked }))}
                        className="accent-[#e8501a]"
                      />
                      Page Numbers
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settings.showDateStamp}
                        onChange={(e) => setSettings((prev) => ({ ...prev, showDateStamp: e.target.checked }))}
                        className="accent-[#e8501a]"
                      />
                      Date Stamp
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settings.confidentialStamp}
                        onChange={(e) =>
                          setSettings((prev) => ({ ...prev, confidentialStamp: e.target.checked }))
                        }
                        className="accent-[#e8501a]"
                      />
                      Confidential Stamp
                    </label>
                  </div>

                  {settings.showDateStamp && (
                    <input
                      type="text"
                      value={settings.dateText}
                      onChange={(e) => setSettings((prev) => ({ ...prev, dateText: e.target.value }))}
                      placeholder="Date text"
                      className="w-full px-2.5 py-1.5 rounded border border-border bg-surface text-xs"
                    />
                  )}

                  <input
                    type="text"
                    value={settings.watermarkText}
                    onChange={(e) => setSettings((prev) => ({ ...prev, watermarkText: e.target.value }))}
                    placeholder="Optional watermark (e.g. DRAFT, COPY)"
                    className="w-full px-2.5 py-1.5 rounded border border-border bg-surface text-xs"
                  />

                  {/* Signature controls */}
                  <div className="rounded-lg border border-border p-2.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-text-primary">Signature Block (Last Page)</span>
                      <select
                        aria-label="Signature alignment"
                        value={settings.signatureAlign}
                        onChange={(e) =>
                          setSettings((prev) => ({
                            ...prev,
                            signatureAlign: e.target.value as 'left' | 'right',
                          }))
                        }
                        className="text-[10px] border border-border rounded px-1 py-0.5 bg-surface"
                      >
                        <option value="right">Right</option>
                        <option value="left">Left</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={settings.signatureName}
                        onChange={(e) => setSettings((prev) => ({ ...prev, signatureName: e.target.value }))}
                        placeholder="Signatory name"
                        className="px-2 py-1 rounded border border-border bg-surface text-xs"
                      />
                      <input
                        type="text"
                        value={settings.signatureTitle}
                        onChange={(e) => setSettings((prev) => ({ ...prev, signatureTitle: e.target.value }))}
                        placeholder="Title / Role"
                        className="px-2 py-1 rounded border border-border bg-surface text-xs"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <input
                        ref={sigInputRef}
                        type="file"
                        accept="image/png,image/jpeg"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = () => {
                            if (typeof reader.result === 'string') {
                              setSettings((prev) => ({ ...prev, signatureDataUrl: reader.result as string }));
                            }
                          };
                          reader.readAsDataURL(file);
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => sigInputRef.current?.click()}
                        className="px-2 py-1 rounded border border-border bg-surface text-[11px] font-medium hover:bg-bg-secondary"
                      >
                        Upload Image
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowSigPad((v) => !v)}
                        className="px-2 py-1 rounded border border-border bg-surface text-[11px] font-medium hover:bg-bg-secondary"
                      >
                        {showSigPad ? 'Hide Pad' : 'Draw Signature'}
                      </button>
                      {settings.signatureDataUrl && (
                        <button
                          type="button"
                          onClick={() => setSettings((prev) => ({ ...prev, signatureDataUrl: null }))}
                          className="px-2 py-1 text-[11px] font-medium text-red-600 hover:underline ml-auto"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                    {showSigPad && (
                      <SignaturePad
                        onSave={(url) => setSettings((prev) => ({ ...prev, signatureDataUrl: url }))}
                        onClear={() => setSettings((prev) => ({ ...prev, signatureDataUrl: null }))}
                      />
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB D-E: QUALITY CHECKS & EXPORT */}
            {activeTab === 'export' && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-sm font-bold text-text-primary">E. Print &amp; Download</h2>
                  <p className="text-xs text-text-muted mt-0.5">
                    Verify alignment checks below before printing or exporting.
                  </p>
                </div>

                {/* Quality Control List */}
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                    <FileCheck className="w-3.5 h-3.5 text-accent" /> Quality Checks
                  </h3>
                  {previewData ? (
                    <div className="space-y-1.5">
                      {previewData.qualityIssues.map((q, idx) => (
                        <div
                          key={idx}
                          className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[11px] ${
                            q.severity === 'error'
                              ? 'border-red-500/30 bg-red-500/5 text-red-700 dark:text-red-300'
                              : q.severity === 'warning'
                                ? 'border-amber-500/30 bg-amber-500/5 text-amber-800 dark:text-amber-300'
                                : 'border-success/25 bg-success/5 text-text-primary'
                          }`}
                        >
                          {q.severity === 'error' ? (
                            <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-600" />
                          ) : q.severity === 'warning' ? (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-success" />
                          )}
                          <div>
                            <p className="font-semibold">{q.title}</p>
                            <p className="text-text-secondary mt-0.5 leading-snug">{q.detail}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-text-muted">Upload content or enter text to run print checks.</p>
                  )}
                </div>

                {/* Export Buttons */}
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={handleDownloadPdf}
                    disabled={!previewData || exportBusy !== null}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-accent text-white text-xs font-bold hover:opacity-90 disabled:opacity-45 transition-opacity"
                  >
                    {exportBusy === 'pdf' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    {settings.physicalPrintMode
                      ? 'Download Background-Free Print PDF'
                      : 'Download Final Letterhead PDF'}
                  </button>

                  <button
                    type="button"
                    onClick={handlePrintDirect}
                    disabled={!previewData || exportBusy !== null}
                    className="w-full inline-flex items-center justify-center gap-2 py-2 rounded-xl border border-border bg-surface text-text-primary text-xs font-semibold hover:bg-bg-secondary disabled:opacity-45"
                  >
                    {exportBusy === 'print' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
                    Print Directly ({settings.duplexMode === 'double' ? '2-Sided Hint' : '1-Sided'})
                  </button>

                  {contentKind === 'docx' && previewData?.optimizedDocxBuffer && (
                    <button
                      type="button"
                      onClick={handleDownloadOptimizedDocx}
                      disabled={exportBusy !== null}
                      className="w-full inline-flex items-center justify-center gap-2 py-2 rounded-xl border border-border bg-surface text-text-primary text-xs font-semibold hover:bg-bg-secondary"
                    >
                      <FileText className="w-4 h-4 text-blue-600" />
                      Download Optimized Editable DOCX
                    </button>
                  )}

                  {batchDocs.length > 1 && (
                    <button
                      type="button"
                      onClick={handleExportBatchZip}
                      disabled={exportBusy !== null}
                      className="w-full inline-flex items-center justify-center gap-2 py-2 rounded-xl border border-border bg-surface text-text-primary text-xs font-semibold hover:bg-bg-secondary"
                    >
                      {exportBusy === 'zip' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderArchive className="w-4 h-4 text-accent" />}
                      Export Batch ZIP ({batchDocs.length} Files)
                    </button>
                  )}
                </div>

                {/* Keyboard shortcuts quick note */}
                <div className="rounded-lg border border-border/70 bg-bg-secondary/25 p-2.5 text-[11px] text-text-muted space-y-0.5">
                  <p className="font-semibold text-text-secondary">Shortcuts</p>
                  <p>Arrow keys: Nudge 0.5 mm (Shift: 2 mm) • +/−: Zoom</p>
                  <p>Ctrl+Z / Ctrl+Shift+Z: Undo / Redo • Ctrl+P: Print</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT LIVE PREVIEW STAGE */}
        <div className="bg-surface border border-border rounded-xl overflow-hidden flex flex-col min-w-0">
          {/* Preview Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 border-b border-border bg-bg-secondary/30">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
                className="p-1 rounded border border-border bg-surface disabled:opacity-35"
                title="Previous page"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="text-xs font-semibold text-text-primary tabular-nums px-1">
                {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages}
                className="p-1 rounded border border-border bg-surface disabled:opacity-35"
                title="Next page"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <span className="hidden sm:inline text-[11px] text-text-muted tabular-nums ml-2">
                {targetDimsMm.w}×{targetDimsMm.h} mm
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSettings((p) => ({ ...p, showSafeGuides: !p.showSafeGuides }))}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                  settings.showSafeGuides
                    ? 'border-accent/50 bg-accent/10 text-accent'
                    : 'border-border bg-surface text-text-secondary'
                }`}
                title="Toggle printable safe guides"
              >
                {settings.showSafeGuides ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                <span className="hidden sm:inline">Guides</span>
              </button>
              <button
                type="button"
                onClick={() => setCompareMode((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                  compareMode
                    ? 'border-accent/50 bg-accent/10 text-accent'
                    : 'border-border bg-surface text-text-secondary'
                }`}
                title="Compare before and after"
              >
                <Columns className="w-3 h-3" />
                <span className="hidden sm:inline">Compare</span>
              </button>
              <button
                type="button"
                onClick={handleResetPosition}
                className="p-1 rounded border border-border bg-surface text-text-secondary hover:text-text-primary"
                title="Reset content position"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <div className="flex items-center gap-1 ml-1">
                <button
                  type="button"
                  onClick={() => setZoomPct((z) => Math.max(15, z - 15))}
                  className="p-1 rounded border border-border bg-surface"
                  title="Zoom out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <input
                  type="range"
                  min={15}
                  max={400}
                  step={5}
                  value={Math.max(15, Math.min(400, zoomPct))}
                  onChange={(e) => setZoomPct(Number(e.target.value))}
                  aria-label="Letterhead preview zoom level"
                  className="preview-zoom-slider w-14 sm:w-20"
                />
                <span className="text-[11px] font-semibold text-text-primary tabular-nums w-9 text-center">
                  {zoomPct}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoomPct((z) => Math.min(400, z + 15))}
                  className="p-1 rounded border border-border bg-surface"
                  title="Zoom in"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleFitZoom}
                  className="p-1 rounded border border-border bg-surface"
                  title="Fit to screen"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Interactive Stage */}
          <div
            ref={stageContainerRef}
            className="relative bg-bg-secondary/60 overflow-auto p-2 sm:p-3.5 min-h-[260px] sm:min-h-[340px] max-h-[55dvh] sm:max-h-[470px]"
            style={{ touchAction: 'pan-x pan-y pinch-zoom', WebkitOverflowScrolling: 'touch' }}
          >
            {isBuilding && (
              <div className="sticky top-0 z-20 mb-3 flex items-center justify-center">
                <div className="inline-flex items-center gap-2 rounded-lg bg-surface border border-border px-3 py-1.5 shadow-sm text-xs font-medium text-text-primary">
                  <Loader2 className="w-3.5 h-3.5 text-accent animate-spin" />
                  <span>{buildStatus || 'Updating preview...'}</span>
                </div>
              </div>
            )}

            {compareMode ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-text-muted text-center">Before (Plain Content)</p>
                  {renderPageCanvas(safePageIdx, false, false)}
                </div>
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-accent text-center">
                    After ({settings.physicalPrintMode ? 'Physical Print Overlay' : 'On Letterhead'})
                  </p>
                  {renderPageCanvas(safePageIdx, true, false)}
                </div>
              </div>
            ) : (
              renderPageCanvas(safePageIdx, true, true)
            )}

            {/* Subtle Drag Hint */}
            <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-[10.5px] text-text-muted">
              <span className="inline-flex items-center gap-1">
                <Move className="w-3 h-3" /> Drag content on page to fine-tune position
              </span>
              <span className="tabular-nums">
                Offset: X {settings.offsetXmm} mm, Y {settings.offsetYmm} mm • Scale {settings.scalePct}%
              </span>
              {settings.physicalPrintMode && (
                <span className="font-semibold text-accent">
                  Physical mode: letterhead background excluded from PDF
                </span>
              )}
              {!bgVisible && letterhead && !settings.physicalPrintMode && (
                <span>Blank continuation page</span>
              )}
            </div>
          </div>

          {/* Page Thumbnails Strip */}
          {totalPages > 1 && (
            <div className="border-t border-border bg-surface px-2.5 py-1.5 flex items-center gap-1.5 overflow-x-auto">
              {Array.from({ length: totalPages }).map((_, idx) => {
                const bg = getBgUrlForPageIndex(idx);
                const ov = previewData?.overlayPages[idx]?.dataUrl || previewData?.pdfSourceThumbnails[idx];
                const selected = currentPage === idx + 1;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setCurrentPage(idx + 1)}
                    className={`relative shrink-0 w-10 h-14 rounded border bg-white overflow-hidden transition-all ${
                      selected ? 'border-accent ring-2 ring-accent/25' : 'border-border hover:border-accent/50'
                    }`}
                    title={`Go to page ${idx + 1}`}
                  >
                    {bg && !settings.physicalPrintMode && (
                      <img src={bg} alt="" className="absolute inset-0 w-full h-full object-contain opacity-90" />
                    )}
                    {ov && (
                      <img src={ov} alt="" className="absolute inset-1 w-[calc(100%-8px)] h-[calc(100%-8px)] object-contain" />
                    )}
                    <span className="absolute bottom-0 inset-x-0 bg-black/55 text-white text-[9px] font-bold leading-tight text-center tabular-nums">
                      {idx + 1}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Compact Quality & Quick Export Footer */}
          {previewData && (
            <div className="border-t border-border bg-bg-secondary/20 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {(() => {
                  const errors = previewData.qualityIssues.filter((i) => i.severity === 'error').length;
                  const warns = previewData.qualityIssues.filter((i) => i.severity === 'warning').length;
                  if (errors > 0) {
                    return (
                      <button
                        type="button"
                        onClick={() => setActiveTab('export')}
                        className="inline-flex items-center gap-1 font-semibold text-red-600 hover:underline"
                      >
                        <XCircle className="w-3.5 h-3.5" /> {errors} issue{errors > 1 ? 's' : ''} — Review
                      </button>
                    );
                  }
                  if (warns > 0) {
                    return (
                      <button
                        type="button"
                        onClick={() => setActiveTab('export')}
                        className="inline-flex items-center gap-1 font-semibold text-amber-700 hover:underline"
                      >
                        <AlertTriangle className="w-3.5 h-3.5" /> {warns} warning{warns > 1 ? 's' : ''} — Review
                      </button>
                    );
                  }
                  return (
                    <span className="inline-flex items-center gap-1 font-semibold text-success">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Ready to print
                    </span>
                  );
                })()}
                <span className="text-text-muted tabular-nums">
                  {previewData.pageCount} {previewData.pageCount === 1 ? 'page' : 'pages'}
                  {previewData.estimatedFontPt ? ` • ~${previewData.estimatedFontPt} pt` : ''}
                  {` • ${previewData.effectiveScalePct}% scale`}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {contentKind === 'docx' && previewData.optimizedDocxBuffer && (
                  <button
                    type="button"
                    onClick={handleDownloadOptimizedDocx}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-surface text-[11px] font-semibold text-text-primary hover:bg-bg-secondary"
                  >
                    <FileText className="w-3.5 h-3.5 text-blue-600" /> DOCX
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-surface text-[11px] font-semibold text-text-primary hover:bg-bg-secondary"
                >
                  <Sliders className="w-3 h-3" /> Adjust
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={exportBusy !== null}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-accent text-white text-[11px] font-semibold hover:opacity-90 disabled:opacity-45"
                >
                  <RefreshCw className={`w-3 h-3 ${exportBusy === 'pdf' ? 'animate-spin' : 'hidden'}`} />
                  Download PDF
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Related Tools Links */}
      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-text-secondary">
        <span className="font-semibold text-text-primary">Related document tools:</span>
        <Link to="/word-to-one-page" className="px-2.5 py-1 rounded-lg border border-border bg-surface hover:border-accent hover:text-accent transition-colors">
          Word to One Page
        </Link>
        <Link to="/word-to-pdf" className="px-2.5 py-1 rounded-lg border border-border bg-surface hover:border-accent hover:text-accent transition-colors">
          Word to PDF
        </Link>
        <Link to="/pdf-to-word" className="px-2.5 py-1 rounded-lg border border-border bg-surface hover:border-accent hover:text-accent transition-colors">
          PDF to Word
        </Link>
        <Link to="/docs-editor" className="px-2.5 py-1 rounded-lg border border-border bg-surface hover:border-accent hover:text-accent transition-colors">
          Docs &amp; Word Editor
        </Link>
      </div>
    </div>
  );
}
