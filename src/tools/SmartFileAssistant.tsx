import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Award,
  Bookmark,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Code2,
  CreditCard,
  Crop,
  Download,
  Droplet,
  ExternalLink,
  Eye,
  FileCheck,
  FileCode,
  Files,
  FileText,
  Film,
  FolderOpen,
  GitCompare,
  Hash,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Lock,
  Maximize2,
  Minimize2,
  Music,
  Palette,
  PenTool,
  Play,
  Printer,
  RefreshCw,
  RotateCw,
  ScanText,
  Scissors,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Table,
  Trash2,
  Type,
  Undo2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  detectUploadedFile,
  formatBytes,
  formatDuration,
  type DetectedFile,
  type FileCategory,
} from '../lib/fileDetection';
import { clearExpiredHandoffs, saveHandoffFiles } from '../lib/fileHandoff';
import {
  POPULAR_EMPTY_STATE_TOOLS,
  type SmartActionEntry,
} from '../data/smartToolRegistry';
import {
  getSuggestionsForFiles,
  type RankedAction,
  type SuggestionTab,
} from '../lib/smartSuggestions';
import {
  revokeProcessResultUrls,
  runInlineAction,
  type InlineProcessOptions,
  type InlineProcessResult,
  type ProcessResultOutput,
} from '../lib/inlineProcessor';

const ACCEPT_ATTR = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.bmp',
  '.svg',
  '.heic',
  '.heif',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.csv',
  '.ppt',
  '.pptx',
  '.txt',
  '.rtf',
  '.json',
  '.xml',
  '.zip',
  '.mp3',
  '.wav',
  '.ogg',
  '.mp4',
  '.mov',
  '.webm',
].join(',');

const SUPPORTED_GROUPS = [
  { label: 'Images', formats: 'JPG, JPEG, PNG, WEBP, GIF, BMP, SVG, HEIC/HEIF*' },
  { label: 'PDF', formats: 'PDF (structure, page count, text-layer & encryption check)' },
  { label: 'Documents', formats: 'DOC, DOCX, TXT, RTF' },
  { label: 'Spreadsheets & Data', formats: 'XLS, XLSX, CSV, JSON, XML' },
  { label: 'Presentations', formats: 'PPT, PPTX' },
  { label: 'Archives', formats: 'ZIP (safe entry inspection & extraction)' },
  { label: 'Audio', formats: 'MP3, WAV, OGG (local Web Audio decode)' },
  { label: 'Video', formats: 'MP4, MOV, WEBM (frame capture & decodable audio)' },
];

function renderActionIcon(key: SmartActionEntry['icon'], className = 'w-4 h-4') {
  switch (key) {
    case 'file-text':
      return <FileText className={className} />;
    case 'image':
      return <ImageIcon className={className} />;
    case 'minimize':
      return <Minimize2 className={className} />;
    case 'maximize':
      return <Maximize2 className={className} />;
    case 'crop':
      return <Crop className={className} />;
    case 'wand':
      return <Wand2 className={className} />;
    case 'layers':
      return <Layers className={className} />;
    case 'scissors':
      return <Scissors className={className} />;
    case 'rotate':
      return <RotateCw className={className} />;
    case 'lock':
      return <Lock className={className} />;
    case 'shield':
      return <ShieldCheck className={className} />;
    case 'eye':
      return <Eye className={className} />;
    case 'type':
      return <Type className={className} />;
    case 'palette':
      return <Palette className={className} />;
    case 'printer':
      return <Printer className={className} />;
    case 'archive':
      return <Archive className={className} />;
    case 'music':
      return <Music className={className} />;
    case 'film':
      return <Film className={className} />;
    case 'code':
      return <Code2 className={className} />;
    case 'table':
      return <Table className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'file-check':
      return <FileCheck className={className} />;
    case 'droplet':
      return <Droplet className={className} />;
    case 'stamp':
      return <Award className={className} />;
    case 'id-card':
      return <CreditCard className={className} />;
    case 'grid':
      return <LayoutGrid className={className} />;
    case 'diff':
      return <GitCompare className={className} />;
    case 'bookmark':
      return <Bookmark className={className} />;
    case 'hash':
      return <Hash className={className} />;
    case 'pen':
      return <PenTool className={className} />;
    case 'file-code':
      return <FileCode className={className} />;
    case 'trash':
      return <Trash2 className={className} />;
    case 'refresh':
      return <RefreshCw className={className} />;
    case 'scan':
      return <ScanText className={className} />;
    case 'badge':
      return <Award className={className} />;
    default:
      return <FileText className={className} />;
  }
}

function renderCategoryIcon(category: FileCategory, className = 'w-5 h-5') {
  switch (category) {
    case 'image':
      return <ImageIcon className={className} />;
    case 'pdf':
      return <FileText className={className} />;
    case 'audio':
      return <Music className={className} />;
    case 'video':
      return <Film className={className} />;
    case 'archive':
      return <Archive className={className} />;
    case 'data':
      return <Code2 className={className} />;
    case 'spreadsheet':
      return <Table className={className} />;
    default:
      return <FileText className={className} />;
  }
}

function buildMetaLine(file: DetectedFile): string {
  const parts: string[] = [file.formatLabel, formatBytes(file.size)];
  const m = file.metadata;
  if (m.width && m.height) parts.push(`${m.width}×${m.height} px`);
  if (typeof m.pageCount === 'number') parts.push(`${m.pageCount} page${m.pageCount === 1 ? '' : 's'}`);
  if (typeof m.durationSec === 'number') parts.push(formatDuration(m.durationSec));
  if (typeof m.rowCount === 'number') parts.push(`${m.rowCount} rows`);
  if (typeof m.wordCount === 'number') parts.push(`${m.wordCount} words`);
  if (typeof m.archiveEntryCount === 'number') {
    parts.push(`${m.archiveEntryCount} entr${m.archiveEntryCount === 1 ? 'y' : 'ies'}`);
  }
  if (m.hasTransparency) parts.push('Alpha');
  if (m.isEncrypted) parts.push('Encrypted');
  return parts.join(' · ');
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

interface RecentSessionEntry {
  id: string;
  name: string;
  formatLabel: string;
  size: number;
  addedAt: number;
  file: File;
}

export default function SmartFileAssistant() {
  const navigate = useNavigate();

  // Hidden upload inputs
  const browseInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const multiInputRef = useRef<HTMLInputElement>(null);

  // Files & selection state
  const [files, setFiles] = useState<DetectedFile[]>([]);
  const [originalFiles, setOriginalFiles] = useState<DetectedFile[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [recentSession, setRecentSession] = useState<RecentSessionEntry[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanLabel, setScanLabel] = useState('');
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [handoffBusyId, setHandoffBusyId] = useState<string | null>(null);

  // Filter / search / UI state
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<SuggestionTab>('all');
  const [showMoreTools, setShowMoreTools] = useState(false);
  const [activeModal, setActiveModal] = useState<'none' | 'how' | 'formats' | 'recent'>('none');

  // Inline processing state
  const [configAction, setConfigAction] = useState<RankedAction | null>(null);
  const [options, setOptions] = useState<InlineProcessOptions>({
    quality: 0.78,
    lockAspect: true,
    outputFormat: 'jpg',
    pdfScale: 1.8,
    pageRange: '1',
    rotateDegrees: 90,
    trimStartSec: 0,
    trimEndSec: 10,
    timestampSec: 0.5,
    pdfPageLayout: 'a4',
    selectedZipEntries: [],
  });
  const [processingState, setProcessingState] = useState<{
    active: boolean;
    label: string;
    stage: string;
    pct: number;
  }>({ active: false, label: '', stage: '', pct: 0 });
  const abortRef = useRef<AbortController | null>(null);
  const [result, setResult] = useState<InlineProcessResult | null>(null);
  const [lastActionLabel, setLastActionLabel] = useState('');

  // Track created preview URLs for cleanup on unmount
  const createdUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    clearExpiredHandoffs().catch(() => {});
    const urls = createdUrlsRef.current;
    return () => {
      abortRef.current?.abort();
      urls.forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // Ignore
        }
      });
    };
  }, []);

  useEffect(() => {
    return () => {
      revokeProcessResultUrls(result);
    };
  }, [result]);

  const selectedFiles = useMemo(
    () => files.filter((f) => selectedIds.has(f.id)),
    [files, selectedIds]
  );

  const suggestions = useMemo(
    () => getSuggestionsForFiles(selectedFiles, searchQuery),
    [selectedFiles, searchQuery]
  );

  const ingestFiles = useCallback(
    async (fileList: FileList | File[], mode: 'replace' | 'append' = 'append') => {
      const arr = Array.from(fileList || []).filter(Boolean);
      if (arr.length === 0) return;

      setGlobalError(null);
      setResult((prev) => {
        revokeProcessResultUrls(prev);
        return null;
      });
      setIsScanning(true);
      setScanLabel(`Inspecting ${arr.length} file${arr.length === 1 ? '' : 's'}...`);

      const detectedBatch: DetectedFile[] = [];
      for (let i = 0; i < arr.length; i++) {
        setScanLabel(`Verifying ${arr[i].name} (${i + 1}/${arr.length})...`);
        try {
          const item = await detectUploadedFile(arr[i], { source: 'upload' });
          if (item.previewUrl) createdUrlsRef.current.add(item.previewUrl);
          detectedBatch.push(item);
        } catch (err) {
          setGlobalError((err as Error).message || `Could not inspect ${arr[i].name}.`);
        }
      }

      setIsScanning(false);
      setScanLabel('');

      if (detectedBatch.length === 0) return;

      setFiles((prev) => {
        const next = mode === 'replace' ? detectedBatch : [...prev, ...detectedBatch];
        return next;
      });
      setOriginalFiles((prev) =>
        mode === 'replace' ? detectedBatch : [...prev, ...detectedBatch]
      );
      setSelectedIds((prev) => {
        const next = new Set(mode === 'replace' ? [] : prev);
        for (const item of detectedBatch) {
          if (item.supported) next.add(item.id);
        }
        return next;
      });
      setRecentSession((prev) => {
        const added: RecentSessionEntry[] = detectedBatch.map((d) => ({
          id: `${d.id}_recent`,
          name: d.name,
          formatLabel: d.formatLabel,
          size: d.size,
          addedAt: Date.now(),
          file: d.file,
        }));
        return [...added, ...prev].slice(0, 12);
      });
      setActiveTab('all');
    },
    []
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      if (e.dataTransfer?.files?.length) {
        void ingestFiles(e.dataTransfer.files, files.length === 0 ? 'replace' : 'append');
      }
    },
    [ingestFiles, files.length]
  );

  const handleClearAll = useCallback(() => {
    abortRef.current?.abort();
    setResult((prev) => {
      revokeProcessResultUrls(prev);
      return null;
    });
    for (const f of files) {
      if (f.previewUrl) {
        try {
          URL.revokeObjectURL(f.previewUrl);
          createdUrlsRef.current.delete(f.previewUrl);
        } catch {
          // Ignore
        }
      }
    }
    setFiles([]);
    setOriginalFiles([]);
    setSelectedIds(new Set());
    setSearchQuery('');
    setActiveTab('all');
    setGlobalError(null);
    setConfigAction(null);
  }, [files]);

  const handleRemoveFile = useCallback((id: string) => {
    setFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target?.previewUrl) {
        try {
          URL.revokeObjectURL(target.previewUrl);
          createdUrlsRef.current.delete(target.previewUrl);
        } catch {
          // Ignore
        }
      }
      return prev.filter((f) => f.id !== id);
    });
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const toggleSelectFile = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const selectAllSupported = useCallback(() => {
    setSelectedIds(new Set(files.filter((f) => f.supported).map((f) => f.id)));
  }, [files]);

  const executeInline = useCallback(
    async (action: RankedAction, overrideOpts?: InlineProcessOptions) => {
      if (!action.inlineActionId || selectedFiles.length === 0) return;
      const runOpts = overrideOpts || options;
      setConfigAction(null);
      setGlobalError(null);
      setLastActionLabel(action.label);
      setResult((prev) => {
        revokeProcessResultUrls(prev);
        return null;
      });

      const controller = new AbortController();
      abortRef.current = controller;
      setProcessingState({
        active: true,
        label: action.label,
        stage: 'Starting...',
        pct: 5,
      });

      try {
        const res = await runInlineAction(
          action.inlineActionId,
          selectedFiles.map((f) => f.file),
          runOpts,
          (pct, stage) => {
            setProcessingState({ active: true, label: action.label, stage, pct });
          },
          controller.signal
        );
        setResult(res);
      } catch (err) {
        if ((err as Error).name === 'AbortError') {
          setGlobalError('Processing cancelled.');
        } else {
          setGlobalError((err as Error).message || 'Could not process this file locally.');
        }
      } finally {
        setProcessingState({ active: false, label: '', stage: '', pct: 0 });
        abortRef.current = null;
      }
    },
    [selectedFiles, options]
  );

  const handleOpenExternalTool = useCallback(
    async (action: RankedAction) => {
      if (!action.toolId) return;
      if (selectedFiles.length === 0) {
        navigate(`/${action.toolId}`);
        return;
      }
      setHandoffBusyId(action.id);
      setGlobalError(null);
      try {
        const filesToSend = action.supportsMultiple
          ? selectedFiles.map((f) => f.file)
          : [selectedFiles[0].file];
        const { token, ok } = await saveHandoffFiles(action.toolId, filesToSend);
        if (ok && token) {
          navigate(`/${action.toolId}?sfa=${encodeURIComponent(token)}`);
        } else {
          navigate(`/${action.toolId}`);
        }
      } catch {
        navigate(`/${action.toolId}`);
      } finally {
        setHandoffBusyId(null);
      }
    },
    [selectedFiles, navigate]
  );

  const handleActionPrimaryClick = useCallback(
    (action: RankedAction) => {
      if (selectedFiles.length === 0) return;
      const primary = selectedFiles[0];

      if (action.inlineActionId) {
        if (action.needsConfig) {
          // Initialize sensible defaults from actual detected metadata
          const nextOpts: InlineProcessOptions = {
            ...options,
            quality: action.inlineActionId === 'image-compress' ? 0.72 : 0.86,
            outputFormat:
              action.inlineActionId === 'video-thumbnail'
                ? 'jpg'
                : primary.format === 'png'
                ? 'webp'
                : 'jpg',
            width: primary.metadata.width || 1200,
            height: primary.metadata.height || 1200,
            lockAspect: true,
            pageRange:
              primary.metadata.pageCount && primary.metadata.pageCount > 1
                ? `1-${Math.min(2, primary.metadata.pageCount)}`
                : '1',
            rotateDegrees: 90,
            trimStartSec: 0,
            trimEndSec: primary.metadata.durationSec
              ? Math.min(primary.metadata.durationSec, Math.max(1, Number(primary.metadata.durationSec.toFixed(1))))
              : 10,
            timestampSec: primary.metadata.durationSec
              ? Number(Math.min(1, primary.metadata.durationSec * 0.2).toFixed(1))
              : 0.5,
            selectedZipEntries: (primary.metadata.archiveEntries || [])
              .filter((e) => !e.dir && !e.suspicious)
              .map((e) => e.name),
          };
          setOptions(nextOpts);
          setConfigAction(action);
        } else {
          void executeInline(action);
        }
        return;
      }

      if (action.toolId) {
        void handleOpenExternalTool(action);
      }
    },
    [selectedFiles, options, executeInline, handleOpenExternalTool]
  );

  const handleContinueWithResult = useCallback(
    async (output: ProcessResultOutput) => {
      setResult((prev) => {
        revokeProcessResultUrls(prev);
        return null;
      });
      setIsScanning(true);
      setScanLabel(`Loading ${output.name} for next step...`);
      try {
        const nextDetected = await detectUploadedFile(output.file, {
          source: 'processed',
          originName: selectedFiles[0]?.name,
        });
        if (nextDetected.previewUrl) createdUrlsRef.current.add(nextDetected.previewUrl);
        setFiles([nextDetected]);
        setSelectedIds(new Set(nextDetected.supported ? [nextDetected.id] : []));
        setActiveTab('all');
        setSearchQuery('');
      } catch (err) {
        setGlobalError((err as Error).message || 'Could not load processed file.');
      } finally {
        setIsScanning(false);
        setScanLabel('');
      }
    },
    [selectedFiles]
  );

  const handleRestoreOriginal = useCallback(() => {
    if (originalFiles.length === 0) return;
    setResult((prev) => {
      revokeProcessResultUrls(prev);
      return null;
    });
    setFiles(originalFiles);
    setSelectedIds(new Set(originalFiles.filter((f) => f.supported).map((f) => f.id)));
    setActiveTab('all');
    setSearchQuery('');
  }, [originalFiles]);

  const handleDownloadAllOutputs = useCallback(async (outputs: ProcessResultOutput[]) => {
    if (outputs.length === 1) {
      triggerDownload(outputs[0].blob, outputs[0].name);
      return;
    }
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    for (const out of outputs) {
      zip.file(out.name, out.blob);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    triggerDownload(blob, `loveyoutools-results-${outputs.length}.zip`);
  }, []);

  const hasChainedFile = useMemo(
    () => files.some((f) => f.source === 'processed') && originalFiles.length > 0,
    [files, originalFiles]
  );

  const renderActionCard = (action: RankedAction, featured = false) => {
    const isBusy = handoffBusyId === action.id;
    const canRunInline = Boolean(action.inlineActionId);
    const hasDedicatedTool = Boolean(action.toolId);
    const tooltip = action.reason || action.description;

    return (
      <div
        key={`${featured ? 'rec' : action.section}-${action.id}`}
        title={tooltip}
        className={`group flex flex-col justify-between rounded-lg border bg-surface px-2.5 py-2 transition-colors duration-150 ${
          featured
            ? 'border-accent/40 bg-accent/[0.025] hover:border-accent'
            : 'border-border hover:border-accent/50'
        }`}
      >
        <button
          type="button"
          onClick={() => handleActionPrimaryClick(action)}
          disabled={isBusy}
          className="flex w-full items-center gap-2 text-left disabled:opacity-60"
        >
          <div
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors ${
              featured
                ? 'bg-accent/15 text-accent'
                : 'bg-bg-secondary text-ink group-hover:bg-accent/10 group-hover:text-accent'
            }`}
          >
            {renderActionIcon(action.icon, 'w-3.5 h-3.5')}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12px] font-semibold leading-tight text-ink group-hover:text-accent">
              {action.label}
            </p>
            <p className="mt-0.5 truncate text-[10.5px] capitalize text-ink-muted">
              {featured ? 'Recommended' : action.section}
            </p>
          </div>
        </button>

        <div className="mt-2 flex items-center gap-1 border-t border-border/50 pt-1.5">
          {canRunInline ? (
            <button
              type="button"
              onClick={() => handleActionPrimaryClick(action)}
              disabled={isBusy}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-accent px-1.5 py-1 text-[10.5px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              <Play className="h-2.5 w-2.5" />
              Run
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleOpenExternalTool(action)}
              disabled={isBusy}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-accent/10 px-1.5 py-1 text-[10.5px] font-semibold text-accent transition-colors hover:bg-accent hover:text-white disabled:opacity-60"
            >
              <span>{isBusy ? '…' : action.supportsPreload ? 'Preload' : 'Open'}</span>
              <ExternalLink className="h-2.5 w-2.5" />
            </button>
          )}
          {canRunInline && hasDedicatedTool && (
            <button
              type="button"
              onClick={() => void handleOpenExternalTool(action)}
              disabled={isBusy}
              title={`Open full ${action.label} tool`}
              aria-label={`Open full ${action.label} tool`}
              className="inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded border border-border bg-bg-secondary text-ink-muted transition-colors hover:border-accent/50 hover:text-accent disabled:opacity-60"
            >
              <ExternalLink className="h-2.5 w-2.5" />
            </button>
          )}
        </div>
      </div>
    );
  };

  const recommendedIdSet = useMemo(
    () => new Set(suggestions.recommended.map((a) => a.id)),
    [suggestions.recommended]
  );

  const allUniqueActions = useMemo(() => {
    const map = new Map<string, RankedAction>();
    for (const group of [
      suggestions.recommended,
      suggestions.convert,
      suggestions.edit,
      suggestions.optimize,
      suggestions.create,
      suggestions.more,
    ]) {
      for (const action of group) {
        if (!map.has(action.id)) map.set(action.id, action);
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const aRec = recommendedIdSet.has(a.id) ? 1 : 0;
      const bRec = recommendedIdSet.has(b.id) ? 1 : 0;
      if (aRec !== bRec) return bRec - aRec;
      return b.score - a.score;
    });
  }, [suggestions, recommendedIdSet]);

  const tabOptions: { id: SuggestionTab; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: allUniqueActions.length },
    { id: 'recommended', label: 'Recommended', count: suggestions.recommended.length },
    { id: 'convert', label: 'Convert', count: suggestions.convert.length },
    { id: 'edit', label: 'Edit', count: suggestions.edit.length },
    { id: 'optimize', label: 'Optimize', count: suggestions.optimize.length },
    { id: 'create', label: 'Create', count: suggestions.create.length },
    { id: 'more', label: 'More', count: suggestions.more.length },
  ];

  const activeActions = useMemo(() => {
    switch (activeTab) {
      case 'recommended':
        return suggestions.recommended;
      case 'convert':
        return suggestions.convert;
      case 'edit':
        return suggestions.edit;
      case 'optimize':
        return suggestions.optimize;
      case 'create':
        return suggestions.create;
      case 'more':
        return suggestions.more;
      default:
        return allUniqueActions;
    }
  }, [activeTab, allUniqueActions, suggestions]);

  return (
    <div className="min-h-screen bg-bg text-ink">
      {/* Hidden native file inputs */}
      <input
        ref={browseInputRef}
        type="file"
        accept={ACCEPT_ATTR}
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void ingestFiles(e.target.files, files.length === 0 ? 'replace' : 'append');
          e.target.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void ingestFiles(e.target.files, files.length === 0 ? 'replace' : 'append');
          e.target.value = '';
        }}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void ingestFiles(e.target.files, files.length === 0 ? 'replace' : 'append');
          e.target.value = '';
        }}
      />
      <input
        ref={multiInputRef}
        type="file"
        accept={ACCEPT_ATTR}
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void ingestFiles(e.target.files, 'append');
          e.target.value = '';
        }}
      />

      <div className="mx-auto max-w-[1440px] px-3 py-3 sm:px-5 lg:py-4">
        {/* Compact Header */}
        <header className="flex flex-col gap-2.5 border-b border-border pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <Link
              to="/"
              className="text-[11px] font-semibold uppercase tracking-wider text-accent hover:underline"
            >
              LoveYouTools
            </Link>
            <h1 className="text-lg font-bold tracking-tight text-ink sm:text-xl">
              Your Smart File Assistant
            </h1>
            <p className="hidden text-[13px] text-ink-muted md:block">
              Upload any file. Discover everything you can do with it.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveModal('how')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-[13px] font-medium text-ink transition-colors hover:border-accent/50"
            >
              <HelpCircle className="h-3.5 w-3.5 text-ink-muted" />
              How it works
            </button>
            <button
              type="button"
              onClick={() => setActiveModal('formats')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-[13px] font-medium text-ink transition-colors hover:border-accent/50"
            >
              <FolderOpen className="h-3.5 w-3.5 text-ink-muted" />
              Supported formats
            </button>
            <button
              type="button"
              onClick={() => setActiveModal('recent')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-[13px] font-medium text-ink transition-colors hover:border-accent/50"
            >
              <Clock className="h-3.5 w-3.5 text-ink-muted" />
              Recent ({recentSession.length})
            </button>
            {files.length > 0 && (
              <button
                type="button"
                onClick={handleClearAll}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-[13px] font-medium text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear all
              </button>
            )}
          </div>
        </header>

        {/* Global Error */}
        {globalError && (
          <div
            role="alert"
            className="mt-5 flex items-start justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-[13px] text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{globalError}</span>
            </div>
            <button
              type="button"
              onClick={() => setGlobalError(null)}
              className="rounded p-0.5 hover:bg-red-100 dark:hover:bg-red-900/40"
              aria-label="Dismiss error"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Active Processing View */}
        {processingState.active && (
          <section className="mt-8 rounded-2xl border border-border bg-surface p-8 text-center shadow-sm">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-accent/10 text-accent">
              <RefreshCw className="h-6 w-6 animate-spin" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-ink">{processingState.label}</h2>
            <p className="mt-1 text-[14px] text-ink-muted">{processingState.stage}</p>
            <div className="mx-auto mt-5 h-2 w-full max-w-md overflow-hidden rounded-full bg-bg-secondary">
              <div
                className="h-full rounded-full bg-accent transition-all duration-150"
                style={{ width: `${Math.max(4, Math.min(100, processingState.pct))}%` }}
              />
            </div>
            <p className="mt-2 font-mono text-[13px] tabular-nums text-ink-muted">
              {processingState.pct}%
            </p>
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="mt-5 inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-4 py-2 text-[13px] font-medium text-ink hover:bg-bg-secondary"
            >
              <X className="h-4 w-4" />
              Cancel
            </button>
          </section>
        )}

        {/* Results View */}
        {!processingState.active && result && (
          <section className="mt-8 rounded-2xl border border-border bg-surface p-6 shadow-sm sm:p-8">
            <div className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-ink">Your file is ready!</h2>
                  <p className="mt-0.5 text-[14px] text-ink-muted">
                    {lastActionLabel} · {result.summary}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadAllOutputs(result.outputs)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2.5 text-[14px] font-semibold text-white transition-opacity hover:opacity-90"
                >
                  <Download className="h-4 w-4" />
                  {result.outputs.length > 1 ? `Download All (${result.outputs.length} ZIP)` : 'Download File'}
                </button>
              </div>
            </div>

            {/* Honest Before / After Size Summary */}
            <div className="mt-5 grid grid-cols-2 gap-4 rounded-xl bg-bg-secondary p-4 sm:grid-cols-4">
              <div>
                <p className="text-[12px] text-ink-muted">Input Size</p>
                <p className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums text-ink">
                  {formatBytes(result.totalInputBytes)}
                </p>
              </div>
              <div>
                <p className="text-[12px] text-ink-muted">Output Size</p>
                <p className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums text-ink">
                  {formatBytes(result.totalOutputBytes)}
                </p>
              </div>
              <div>
                <p className="text-[12px] text-ink-muted">Change</p>
                <p className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums text-ink">
                  {result.totalInputBytes > 0
                    ? `${Math.round(((result.totalOutputBytes - result.totalInputBytes) / result.totalInputBytes) * 100)}%`
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-[12px] text-ink-muted">Time</p>
                <p className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums text-ink">
                  {(result.durationMs / 1000).toFixed(2)}s
                </p>
              </div>
            </div>

            {result.warnings.length > 0 && (
              <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-[13px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                {result.warnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
              </div>
            )}

            {/* Output Previews */}
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {result.outputs.slice(0, 12).map((out, idx) => (
                <div
                  key={`${out.name}-${idx}`}
                  className="flex flex-col overflow-hidden rounded-xl border border-border bg-bg"
                >
                  <div className="flex h-40 items-center justify-center overflow-hidden bg-bg-secondary p-2">
                    {out.previewKind === 'image' && out.previewUrl ? (
                      <img
                        src={out.previewUrl}
                        alt={out.name}
                        className="max-h-full max-w-full rounded object-contain"
                      />
                    ) : out.previewKind === 'audio' && out.previewUrl ? (
                      <audio controls src={out.previewUrl} className="w-full px-2" />
                    ) : out.previewKind === 'text' && out.textPreview ? (
                      <pre className="h-full w-full overflow-auto rounded bg-surface p-2 font-mono text-[11px] text-ink-muted">
                        {out.textPreview}
                      </pre>
                    ) : (
                      <div className="flex flex-col items-center gap-1 text-ink-muted">
                        <FileText className="h-8 w-8" />
                        <span className="text-[12px] uppercase">{out.mime.split('/').pop()}</span>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col justify-between p-3">
                    <div>
                      <p className="truncate text-[13px] font-medium text-ink" title={out.name}>
                        {out.name}
                      </p>
                      <p className="mt-0.5 font-mono text-[12px] tabular-nums text-ink-muted">
                        {formatBytes(out.sizeBytes)}
                      </p>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => triggerDownload(out.blob, out.name)}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[12px] font-medium text-ink hover:border-accent/50"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleContinueWithResult(out)}
                        className="inline-flex items-center justify-center gap-1 rounded-lg bg-accent/10 px-2.5 py-1.5 text-[12px] font-medium text-accent hover:bg-accent/20"
                      >
                        <span>Continue</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {result.outputs.length > 12 && (
              <p className="mt-3 text-[13px] text-ink-muted">
                Showing first 12 of {result.outputs.length} files. Use &ldquo;Download All&rdquo; to save every file in a single ZIP archive.
              </p>
            )}

            <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-border pt-5">
              {result.outputs[0] && (
                <button
                  type="button"
                  onClick={() => void handleContinueWithResult(result.outputs[0])}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-[13px] font-medium text-ink hover:border-accent/50"
                >
                  <ArrowRight className="h-4 w-4 text-accent" />
                  Continue Processing This File
                </button>
              )}
              {originalFiles.length > 0 && (
                <button
                  type="button"
                  onClick={handleRestoreOriginal}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-[13px] font-medium text-ink hover:bg-bg-secondary"
                >
                  <Undo2 className="h-4 w-4 text-ink-muted" />
                  Restore Original
                </button>
              )}
              <button
                type="button"
                onClick={handleClearAll}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-[13px] font-medium text-ink-muted hover:text-ink"
              >
                Process Another File
              </button>
            </div>
          </section>
        )}

        {/* Scanning Phase */}
        {isScanning && !processingState.active && (
          <section className="mt-8 rounded-2xl border border-border bg-surface p-10 text-center">
            <RefreshCw className="mx-auto h-7 w-7 animate-spin text-accent" />
            <h2 className="mt-3 text-base font-semibold text-ink">Inspecting file signature & metadata</h2>
            <p className="mt-1 text-[13px] text-ink-muted">{scanLabel}</p>
          </section>
        )}

        {/* Empty State Upload Zone */}
        {files.length === 0 && !isScanning && !processingState.active && !result && (
          <main className="mt-8 space-y-8">
            <section
              onDragEnter={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setIsDragging(false);
                }
              }}
              onDrop={handleDrop}
              className={`rounded-2xl border-2 border-dashed bg-surface px-6 py-14 text-center transition-colors duration-150 sm:py-16 ${
                isDragging ? 'border-accent bg-accent/5' : 'border-border'
              }`}
            >
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-accent/10 text-accent">
                <Upload className="h-7 w-7" />
              </div>
              <h2 className="mt-5 text-xl font-bold text-ink sm:text-2xl">
                Drop your files here
              </h2>
              <p className="mt-1.5 text-[15px] text-ink-muted">
                or browse your device
              </p>

              <div className="mx-auto mt-7 flex max-w-2xl flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => browseInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-[14px] font-semibold text-white transition-opacity hover:opacity-90"
                >
                  <Upload className="h-4 w-4" />
                  Browse Files
                </button>
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-bg-secondary px-4 py-2.5 text-[14px] font-medium text-ink transition-colors hover:border-accent/50"
                >
                  <Camera className="h-4 w-4" />
                  Open Camera
                </button>
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-bg-secondary px-4 py-2.5 text-[14px] font-medium text-ink transition-colors hover:border-accent/50"
                >
                  <ImageIcon className="h-4 w-4" />
                  Choose from Gallery
                </button>
                <button
                  type="button"
                  onClick={() => multiInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-bg-secondary px-4 py-2.5 text-[14px] font-medium text-ink transition-colors hover:border-accent/50"
                >
                  <Files className="h-4 w-4" />
                  Multiple File Upload
                </button>
              </div>

              <p className="mt-6 text-[12px] text-ink-muted">
                Images · PDF · Word · Excel · CSV · PowerPoint · TXT · JSON · XML · ZIP · MP3/WAV/OGG · MP4/MOV/WEBM
              </p>
              <p className="mt-1 text-[12px] text-ink-muted">
                Files stay inside your browser — magic-byte verification and processing run locally.
              </p>
            </section>

            {/* Popular Actions */}
            <section>
              <h2 className="text-[14px] font-semibold uppercase tracking-wide text-ink-muted">
                Popular actions
              </h2>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {POPULAR_EMPTY_STATE_TOOLS.map((item) => (
                  <Link
                    key={item.id}
                    to={`/${item.id}`}
                    className="group flex items-center justify-between rounded-xl border border-border bg-surface px-4 py-3.5 transition-colors hover:border-accent/50"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-semibold text-ink group-hover:text-accent">
                        {item.label}
                      </p>
                      <p className="truncate text-[12px] text-ink-muted">{item.description}</p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted group-hover:text-accent" />
                  </Link>
                ))}
              </div>
            </section>
          </main>
        )}

        {/* Active Smart File Dashboard */}
        {files.length > 0 && !isScanning && !processingState.active && !result && (
          <main
            className="mt-3 space-y-3"
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setIsDragging(false);
              }
            }}
            onDrop={handleDrop}
          >
            {/* Chained File Notice */}
            {hasChainedFile && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/30 bg-accent/5 px-3 py-1.5 text-[12px]">
                <span className="text-ink">
                  Continuing with processed file: <strong>{files[0].name}</strong>
                </span>
                <button
                  type="button"
                  onClick={handleRestoreOriginal}
                  className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
                >
                  <Undo2 className="h-3 w-3" />
                  Restore Original
                </button>
              </div>
            )}

            {/* Compact Uploaded Files Strip */}
            <section className="rounded-xl border border-border bg-surface p-2.5 sm:p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <h2 className="text-[13px] font-semibold text-ink">
                    Detected Files ({files.length})
                  </h2>
                  {suggestions.batchSummary ? (
                    <span className="text-[12px] text-ink-muted">
                      {suggestions.batchSummary.description} · {formatBytes(suggestions.batchSummary.totalSizeBytes)}
                    </span>
                  ) : (
                    <span className="text-[11.5px] text-ink-muted">
                      Verified locally via file signature
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {files.length > 1 && (
                    <button
                      type="button"
                      onClick={selectAllSupported}
                      className="rounded-md border border-border bg-bg-secondary px-2.5 py-1 text-[11.5px] font-medium text-ink hover:border-accent/50"
                    >
                      Select all
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => multiInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-[11.5px] font-medium text-ink hover:border-accent/50"
                  >
                    <Upload className="h-3 w-3" />
                    Add files
                  </button>
                </div>
              </div>

              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {files.map((item) => {
                  const isSelected = selectedIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      className={`relative flex items-center gap-2.5 rounded-lg border px-2.5 py-2 transition-colors ${
                        !item.supported
                          ? 'border-red-300 bg-red-50/40 dark:border-red-900/50 dark:bg-red-950/20'
                          : isSelected
                          ? 'border-accent bg-accent/[0.03]'
                          : 'border-border bg-bg'
                      }`}
                    >
                      {item.supported && files.length > 1 && (
                        <button
                          type="button"
                          onClick={() => toggleSelectFile(item.id)}
                          aria-label={isSelected ? `Deselect ${item.name}` : `Select ${item.name}`}
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                            isSelected
                              ? 'border-accent bg-accent text-white'
                              : 'border-border bg-surface'
                          }`}
                        >
                          {isSelected && <Check className="h-3 w-3" />}
                        </button>
                      )}

                      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-bg-secondary text-ink-muted">
                        {item.previewUrl ? (
                          <img
                            src={item.previewUrl}
                            alt={item.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          renderCategoryIcon(item.category, 'w-4 h-4')
                        )}
                      </div>

                      <div className="min-w-0 flex-1 pr-5">
                        <p className="truncate text-[12px] font-semibold text-ink" title={item.name}>
                          {item.name}
                        </p>
                        <p className="truncate font-mono text-[10.5px] text-ink-muted" title={buildMetaLine(item)}>
                          {buildMetaLine(item)}
                        </p>
                        {item.extensionMismatch && item.mismatchNote && (
                          <p className="mt-0.5 flex items-center gap-1 truncate text-[10.5px] text-amber-700 dark:text-amber-300" title={item.mismatchNote}>
                            <ShieldAlert className="h-3 w-3 shrink-0" />
                            <span className="truncate">{item.mismatchNote}</span>
                          </p>
                        )}
                        {item.error && (
                          <p className="mt-0.5 truncate text-[10.5px] text-red-600 dark:text-red-400" title={item.error}>
                            {item.error}
                          </p>
                        )}
                        {item.warning && !item.error && (
                          <p className="mt-0.5 truncate text-[10.5px] text-amber-700 dark:text-amber-300" title={item.warning}>
                            {item.warning}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveFile(item.id)}
                        aria-label={`Remove ${item.name}`}
                        className="absolute right-1.5 top-1.5 rounded p-0.5 text-ink-muted hover:bg-bg-secondary hover:text-ink"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Compact Search & Filter Bar */}
            {selectedFiles.length > 0 && (
              <>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="relative flex-1 sm:max-w-xs">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter actions..."
                      className="w-full rounded-lg border border-border bg-surface py-1.5 pl-8 pr-2.5 text-[12.5px] text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1 overflow-x-auto">
                    {tabOptions.map((tab) => {
                      if (tab.id !== 'all' && tab.count === 0) return null;
                      const active = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setActiveTab(tab.id)}
                          className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors ${
                            active
                              ? 'bg-accent text-white'
                              : 'border border-border bg-surface text-ink-muted hover:text-ink'
                          }`}
                        >
                          {tab.label}{' '}
                          <span className="font-mono text-[10.5px] opacity-80">{tab.count}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* No search results */}
                {activeActions.length === 0 ? (
                  <div className="rounded-xl border border-border bg-surface p-6 text-center">
                    <p className="text-[14px] font-medium text-ink">
                      No matching actions for &ldquo;{searchQuery}&rdquo;
                    </p>
                    <p className="mt-1 text-[12px] text-ink-muted">
                      Try compress, convert, PDF, resize, trim, or extract.
                    </p>
                  </div>
                ) : (
                  <section aria-label="Compatible file actions">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                      {activeActions.map((action) =>
                        renderActionCard(
                          action,
                          activeTab === 'recommended' || recommendedIdSet.has(action.id)
                        )
                      )}
                    </div>
                  </section>
                )}
              </>
            )}
          </main>
        )}
      </div>

      {/* Inline Configuration Modal */}
      {configAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setConfigAction(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-ink">{configAction.label}</h3>
                <p className="mt-0.5 text-[13px] text-ink-muted">{configAction.description}</p>
              </div>
              <button
                type="button"
                onClick={() => setConfigAction(null)}
                className="rounded-lg p-1 text-ink-muted hover:bg-bg-secondary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              {(configAction.inlineActionId === 'image-compress' ||
                configAction.inlineActionId === 'image-convert-jpg' ||
                configAction.inlineActionId === 'image-convert-webp') && (
                <>
                  {configAction.inlineActionId === 'image-compress' && (
                    <div>
                      <label className="text-[13px] font-medium text-ink">Output format</label>
                      <div className="mt-1.5 grid grid-cols-3 gap-2">
                        {(['jpg', 'webp', 'png'] as const).map((fmt) => (
                          <button
                            key={fmt}
                            type="button"
                            onClick={() => setOptions((o) => ({ ...o, outputFormat: fmt }))}
                            className={`rounded-lg border px-3 py-2 text-[13px] font-medium uppercase ${
                              options.outputFormat === fmt
                                ? 'border-accent bg-accent/10 text-accent'
                                : 'border-border bg-bg text-ink'
                            }`}
                          >
                            {fmt}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {options.outputFormat !== 'png' && (
                    <div>
                      <div className="flex items-center justify-between text-[13px]">
                        <label className="font-medium text-ink">Quality</label>
                        <span className="font-mono tabular-nums text-ink-muted">
                          {Math.round((options.quality ?? 0.78) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={15}
                        max={100}
                        step={1}
                        value={Math.round((options.quality ?? 0.78) * 100)}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, quality: Number(e.target.value) / 100 }))
                        }
                        className="mt-2 w-full accent-[#F97316]"
                      />
                    </div>
                  )}
                </>
              )}

              {configAction.inlineActionId === 'image-resize' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[13px] font-medium text-ink">Width (px)</label>
                      <input
                        type="number"
                        min={16}
                        max={12000}
                        value={options.width ?? ''}
                        onChange={(e) => {
                          const w = Number(e.target.value) || 0;
                          const origW = selectedFiles[0]?.metadata.width || 1;
                          const origH = selectedFiles[0]?.metadata.height || 1;
                          setOptions((o) => ({
                            ...o,
                            width: w,
                            height:
                              o.lockAspect && w > 0 ? Math.max(1, Math.round((origH / origW) * w)) : o.height,
                          }));
                        }}
                        className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2 font-mono text-[14px] text-ink"
                      />
                    </div>
                    <div>
                      <label className="text-[13px] font-medium text-ink">Height (px)</label>
                      <input
                        type="number"
                        min={16}
                        max={12000}
                        value={options.height ?? ''}
                        onChange={(e) => {
                          const h = Number(e.target.value) || 0;
                          const origW = selectedFiles[0]?.metadata.width || 1;
                          const origH = selectedFiles[0]?.metadata.height || 1;
                          setOptions((o) => ({
                            ...o,
                            height: h,
                            width:
                              o.lockAspect && h > 0 ? Math.max(1, Math.round((origW / origH) * h)) : o.width,
                          }));
                        }}
                        className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2 font-mono text-[14px] text-ink"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-[13px] text-ink">
                    <input
                      type="checkbox"
                      checked={options.lockAspect !== false}
                      onChange={(e) => setOptions((o) => ({ ...o, lockAspect: e.target.checked }))}
                      className="h-4 w-4 accent-[#F97316]"
                    />
                    Lock aspect ratio
                  </label>
                </>
              )}

              {(configAction.inlineActionId === 'pdf-to-jpg' ||
                configAction.inlineActionId === 'pdf-to-png') && (
                <div>
                  <div className="flex items-center justify-between text-[13px]">
                    <label className="font-medium text-ink">Render clarity (scale)</label>
                    <span className="font-mono tabular-nums text-ink-muted">
                      {(options.pdfScale ?? 1.8).toFixed(1)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={3}
                    step={0.2}
                    value={options.pdfScale ?? 1.8}
                    onChange={(e) => setOptions((o) => ({ ...o, pdfScale: Number(e.target.value) }))}
                    className="mt-2 w-full accent-[#F97316]"
                  />
                </div>
              )}

              {configAction.inlineActionId === 'pdf-split' && (
                <div>
                  <label className="text-[13px] font-medium text-ink">
                    Pages to extract (e.g. 1-3, 5)
                  </label>
                  <input
                    type="text"
                    value={options.pageRange ?? '1'}
                    onChange={(e) => setOptions((o) => ({ ...o, pageRange: e.target.value }))}
                    placeholder="1-3, 5"
                    className="mt-1.5 w-full rounded-lg border border-border bg-bg px-3 py-2 font-mono text-[14px] text-ink"
                  />
                  {selectedFiles[0]?.metadata.pageCount && (
                    <p className="mt-1 text-[12px] text-ink-muted">
                      Total pages detected: {selectedFiles[0].metadata.pageCount}
                    </p>
                  )}
                </div>
              )}

              {configAction.inlineActionId === 'pdf-rotate' && (
                <div className="grid grid-cols-3 gap-2">
                  {([90, 180, 270] as const).map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      onClick={() => setOptions((o) => ({ ...o, rotateDegrees: deg }))}
                      className={`rounded-lg border px-3 py-2 font-mono text-[14px] font-medium ${
                        options.rotateDegrees === deg
                          ? 'border-accent bg-accent/10 text-accent'
                          : 'border-border bg-bg text-ink'
                      }`}
                    >
                      {deg}°
                    </button>
                  ))}
                </div>
              )}

              {configAction.inlineActionId === 'audio-trim-wav' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[13px] font-medium text-ink">Start (sec)</label>
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      value={options.trimStartSec ?? 0}
                      onChange={(e) => setOptions((o) => ({ ...o, trimStartSec: Number(e.target.value) }))}
                      className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2 font-mono text-[14px] text-ink"
                    />
                  </div>
                  <div>
                    <label className="text-[13px] font-medium text-ink">End (sec)</label>
                    <input
                      type="number"
                      min={0.5}
                      step={0.5}
                      value={options.trimEndSec ?? 10}
                      onChange={(e) => setOptions((o) => ({ ...o, trimEndSec: Number(e.target.value) }))}
                      className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2 font-mono text-[14px] text-ink"
                    />
                  </div>
                </div>
              )}

              {configAction.inlineActionId === 'video-thumbnail' && (
                <div className="space-y-3">
                  <div>
                    <label className="text-[13px] font-medium text-ink">Timestamp (seconds)</label>
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      max={selectedFiles[0]?.metadata.durationSec || 9999}
                      value={options.timestampSec ?? 0.5}
                      onChange={(e) => setOptions((o) => ({ ...o, timestampSec: Number(e.target.value) }))}
                      className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2 font-mono text-[14px] text-ink"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(['jpg', 'png'] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setOptions((o) => ({ ...o, outputFormat: fmt }))}
                        className={`rounded-lg border px-3 py-2 text-[13px] font-medium uppercase ${
                          options.outputFormat === fmt
                            ? 'border-accent bg-accent/10 text-accent'
                            : 'border-border bg-bg text-ink'
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {configAction.inlineActionId === 'zip-extract-all' && (
                <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-lg border border-border bg-bg p-2">
                  {(selectedFiles[0]?.metadata.archiveEntries || []).filter((e) => !e.dir).length === 0 ? (
                    <p className="p-2 text-[12px] text-ink-muted">
                      Archive entries will be safely validated and extracted locally.
                    </p>
                  ) : (
                    (selectedFiles[0]?.metadata.archiveEntries || [])
                      .filter((e) => !e.dir)
                      .map((entry) => {
                        const checked = (options.selectedZipEntries || []).includes(entry.name);
                        return (
                          <label
                            key={entry.name}
                            className={`flex items-center justify-between gap-2 rounded px-2 py-1.5 text-[12px] ${
                              entry.suspicious ? 'opacity-50' : 'hover:bg-bg-secondary'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <input
                                type="checkbox"
                                disabled={entry.suspicious}
                                checked={checked}
                                onChange={(e) => {
                                  setOptions((o) => {
                                    const set = new Set(o.selectedZipEntries || []);
                                    if (e.target.checked) set.add(entry.name);
                                    else set.delete(entry.name);
                                    return { ...o, selectedZipEntries: Array.from(set) };
                                  });
                                }}
                                className="h-3.5 w-3.5 accent-[#F97316]"
                              />
                              <span className="truncate text-ink">{entry.name}</span>
                            </span>
                            <span className="shrink-0 font-mono text-[11px] text-ink-muted">
                              {entry.suspicious ? 'Blocked' : formatBytes(entry.size)}
                            </span>
                          </label>
                        );
                      })
                  )}
                </div>
              )}
            </div>

            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfigAction(null)}
                className="rounded-lg border border-border bg-surface px-4 py-2 text-[13px] font-medium text-ink hover:bg-bg-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void executeInline(configAction, options)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-[13px] font-semibold text-white hover:opacity-90"
              >
                <Play className="h-3.5 w-3.5" />
                Run Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* How It Works / Supported Formats / Recent Files Modal */}
      {activeModal !== 'none' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setActiveModal('none')}
        >
          <div
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-lg font-bold text-ink">
                {activeModal === 'how'
                  ? 'How Smart File Assistant works'
                  : activeModal === 'formats'
                  ? 'Supported formats'
                  : 'Recent session files'}
              </h3>
              <button
                type="button"
                onClick={() => setActiveModal('none')}
                className="rounded-lg p-1 text-ink-muted hover:bg-bg-secondary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {activeModal === 'how' && (
              <ol className="mt-4 space-y-3 text-[14px] leading-relaxed text-ink-muted">
                <li>
                  <strong className="text-ink">1. Upload or capture:</strong> Drop one or multiple files, browse your device, or capture a photo straight from your camera.
                </li>
                <li>
                  <strong className="text-ink">2. Real signature detection:</strong> File headers (magic bytes), archive entries, image dimensions, PDF page counts, and media metadata are verified locally — never by extension alone.
                </li>
                <li>
                  <strong className="text-ink">3. Process inline or open preloaded:</strong> Run common tasks directly here, or launch dedicated LoveYouTools editors with your file already loaded via short-lived browser IndexedDB handoff.
                </li>
                <li>
                  <strong className="text-ink">4. Keep chaining:</strong> Download results or pass any output straight into the next action while keeping your original file untouched.
                </li>
              </ol>
            )}

            {activeModal === 'formats' && (
              <div className="mt-4 space-y-3">
                {SUPPORTED_GROUPS.map((g) => (
                  <div key={g.label} className="rounded-xl border border-border bg-bg p-3">
                    <p className="text-[13px] font-semibold text-ink">{g.label}</p>
                    <p className="mt-0.5 text-[12px] text-ink-muted">{g.formats}</p>
                  </div>
                ))}
                <p className="text-[11px] text-ink-muted">
                  *HEIC/HEIF decoding depends on your browser and operating system codec support.
                </p>
              </div>
            )}

            {activeModal === 'recent' && (
              <div className="mt-4">
                {recentSession.length === 0 ? (
                  <p className="text-[14px] text-ink-muted">
                    Files uploaded during this browser session will appear here. Nothing is stored on any server.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {recentSession.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => {
                          setActiveModal('none');
                          void ingestFiles([entry.file], 'append');
                        }}
                        className="flex w-full items-center justify-between rounded-xl border border-border bg-bg px-3.5 py-2.5 text-left transition-colors hover:border-accent/50"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-ink">{entry.name}</p>
                          <p className="text-[12px] text-ink-muted">
                            {entry.formatLabel} · {formatBytes(entry.size)}
                          </p>
                        </div>
                        <span className="ml-3 shrink-0 text-[12px] font-medium text-accent">
                          Reload
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
