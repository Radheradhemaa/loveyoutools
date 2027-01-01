import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Columns,
  Download,
  FileDown,
  FileText,
  Loader2,
  Maximize2,
  RefreshCw,
  RotateCcw,
  Trash2,
  Type,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  DEFAULT_ONE_PAGE_SETTINGS,
  type CompressionMode,
  type MarginPreset,
  type OnePageConversionResult,
  type OnePageSettings,
  type OrientationOption,
  type PageSizeOption,
} from '../utils/wordToOnePage/types';
import {
  analyzeDocxBuffer,
  MAX_DOCX_SIZE_BYTES,
  twipsToMm,
} from '../utils/wordToOnePage/docxOptimizer';
import {
  autoFitDocxToOnePage,
  exportDocxBufferToPdf,
  renderDocxPreviewIntoContainer,
} from '../utils/wordToOnePage/docxRenderer';
import {
  analyzePdfBuffer,
  extractPdfStructuredLines,
  fitPdfToOnePageGrid,
  renderPdfPreviews,
  type PdfAnalysis,
  type PdfFitMode,
  type PdfGridResult,
  type PdfPagePreview,
} from '../utils/wordToOnePage/pdfOnePage';
import {
  convertPdfLinesToDocxBuffer,
  convertTextToDocxBuffer,
} from '../utils/wordToOnePage/textAndPdfToDocx';

type SourceKind = 'docx' | 'pdf' | 'text';
type EmptyTab = 'upload' | 'paste';
type PreviewTab = 'optimized' | 'original' | 'compare';

const MODE_OPTIONS: { id: CompressionMode; label: string; desc: string }[] = [
  {
    id: 'standard',
    label: 'Standard',
    desc: 'Preserves original fonts closely; trims extra spacing and optimizes margins.',
  },
  {
    id: 'smart',
    label: 'Smart Fit',
    desc: 'Balances spacing, margins, tables, images, and gradual font scaling for 1 page.',
  },
  {
    id: 'maximum',
    label: 'Maximum',
    desc: 'Strongest spacing, margin, image, and font compression down to your minimum limit.',
  },
];

const LINE_SPACING_PRESETS: { value: 'auto' | number; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 1.0, label: '1.0×' },
  { value: 1.05, label: '1.05×' },
  { value: 1.1, label: '1.1×' },
  { value: 1.15, label: '1.15×' },
  { value: 1.25, label: '1.25×' },
  { value: 1.35, label: '1.35×' },
  { value: 1.5, label: '1.5×' },
];

const RELATED_LINKS = [
  { to: '/word-to-pdf', label: 'Word to PDF' },
  { to: '/pdf-to-word', label: 'PDF to Word' },
  { to: '/compress-pdf', label: 'Compress PDF' },
  { to: '/docs-editor', label: 'Docs & Word Editor' },
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1800);
}

export default function WordToOnePage() {
  const [emptyTab, setEmptyTab] = useState<EmptyTab>('upload');
  const [sourceKind, setSourceKind] = useState<SourceKind | null>(null);
  const [sourceName, setSourceName] = useState('');
  const [sourceSizeBytes, setSourceSizeBytes] = useState(0);

  // Paste Text state
  const [pastedText, setPastedText] = useState('');
  const [pastedTitle, setPastedTitle] = useState('');

  // Shared DOCX/Text settings
  const [settings, setSettings] = useState<OnePageSettings>({ ...DEFAULT_ONE_PAGE_SETTINGS });

  // PDF-specific options
  const [pdfFitMode, setPdfFitMode] = useState<PdfFitMode>('grid');
  const [pdfGridCols, setPdfGridCols] = useState<'auto' | number>('auto');
  const [pdfGapMm, setPdfGapMm] = useState(4);
  const [pdfDrawBorders, setPdfDrawBorders] = useState(true);

  const [isDragging, setIsDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; status: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // DOCX/Text/PDF-Reflow result
  const [result, setResult] = useState<OnePageConversionResult | null>(null);
  // PDF Exact Grid Fit state
  const [pdfAnalysis, setPdfAnalysis] = useState<PdfAnalysis | null>(null);
  const [pdfGridResult, setPdfGridResult] = useState<PdfGridResult | null>(null);
  const [pdfOrigPreviews, setPdfOrigPreviews] = useState<PdfPagePreview[]>([]);
  const [pdfOptPreviews, setPdfOptPreviews] = useState<PdfPagePreview[]>([]);

  const [previewTab, setPreviewTab] = useState<PreviewTab>('optimized');
  const [zoom, setZoom] = useState(0.75);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<string | null>(null);
  const [warningAcknowledged, setWarningAcknowledged] = useState(false);
  const [originalPageW, setOriginalPageW] = useState(794);
  const [optimizedPageW, setOptimizedPageW] = useState(794);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const originalDocxBufferRef = useRef<ArrayBuffer | null>(null);
  const originalPdfBufferRef = useRef<ArrayBuffer | null>(null);
  const originalRawTextRef = useRef<string | null>(null);
  const optimizedHostRef = useRef<HTMLDivElement>(null);
  const originalHostRef = useRef<HTMLDivElement>(null);
  const previewViewportRef = useRef<HTMLDivElement>(null);
  const activeRunIdRef = useRef(0);
  const cancelTokenRef = useRef<{ cancelled: boolean }>({ cancelled: false });
  const settingsTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      cancelTokenRef.current.cancelled = true;
      activeRunIdRef.current += 1;
      if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
    };
  }, []);

  const isPdfGridActive = sourceKind === 'pdf' && pdfFitMode === 'grid';
  const hasLoadedOutput = Boolean(isPdfGridActive ? pdfGridResult : result);

  const computeAutoZoom = useCallback(
    (tab: PreviewTab, optW: number, origW: number) => {
      const vp = previewViewportRef.current;
      if (!vp) return;
      const avail = Math.max(240, vp.clientWidth - 40);
      const targetW = tab === 'compare' ? optW + origW + 24 : tab === 'original' ? origW : optW;
      const fitted = Math.max(0.35, Math.min(1.25, Math.round((avail / targetW) * 20) / 20));
      setZoom(fitted);
    },
    []
  );

  // Run DOCX/Text/Reflowed-PDF optimization
  const runDocxOptimization = useCallback(
    async (targetBuffer: ArrayBuffer, fileName: string, nextSettings: OnePageSettings) => {
      cancelTokenRef.current.cancelled = true;
      const token = { cancelled: false };
      cancelTokenRef.current = token;
      const runId = ++activeRunIdRef.current;

      setLoading(true);
      setError(null);
      setWarningAcknowledged(false);
      setProgress({ pct: 6, status: 'Inspecting document structure...' });

      try {
        const analysis = await analyzeDocxBuffer(targetBuffer, fileName);
        if (token.cancelled || activeRunIdRef.current !== runId) return;

        const converted = await autoFitDocxToOnePage(
          targetBuffer,
          analysis,
          nextSettings,
          (pct, status) => {
            if (!token.cancelled && activeRunIdRef.current === runId) {
              setProgress({ pct, status });
            }
          },
          token
        );

        if (token.cancelled || activeRunIdRef.current !== runId) return;
        setResult(converted);
        setProgress(null);
      } catch (err) {
        if (token.cancelled || activeRunIdRef.current !== runId) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Could not process this document. Please verify it is valid and unencrypted.'
        );
        setResult(null);
        setProgress(null);
      } finally {
        if (!token.cancelled && activeRunIdRef.current === runId) {
          setLoading(false);
        }
      }
    },
    []
  );

  // Run PDF Exact Grid Fit (vector N-up)
  const runPdfGridOptimization = useCallback(
    async (
      buf: ArrayBuffer,
      nextSettings: OnePageSettings,
      gridCols: 'auto' | number,
      gapMm: number,
      drawBorders: boolean,
      origPreviewsOverride?: PdfPagePreview[]
    ) => {
      cancelTokenRef.current.cancelled = true;
      const runId = ++activeRunIdRef.current;

      setLoading(true);
      setError(null);
      setWarningAcknowledged(false);
      setProgress({ pct: 20, status: 'Arranging PDF pages onto one sheet...' });

      try {
        const gridRes = await fitPdfToOnePageGrid(buf, {
          pageSize: nextSettings.pageSize,
          orientation: nextSettings.orientation,
          margins: nextSettings.margins,
          customMarginsMm: nextSettings.customMarginsMm,
          gridCols,
          gapMm,
          drawBorders,
        });

        if (activeRunIdRef.current !== runId) return;
        setProgress({ pct: 70, status: 'Rendering PDF previews...' });

        const optPrevs = await renderPdfPreviews(gridRes.outputBytes, 1, 900);
        if (activeRunIdRef.current !== runId) return;

        let origPrevs = origPreviewsOverride;
        if (!origPrevs || origPrevs.length === 0) {
          origPrevs = await renderPdfPreviews(buf, 6, 560);
        }
        if (activeRunIdRef.current !== runId) return;

        setPdfGridResult(gridRes);
        setPdfOptPreviews(optPrevs);
        setPdfOrigPreviews(origPrevs);
        setOptimizedPageW(Math.round((gridRes.targetWidthPt * 96) / 72));
        if (origPrevs[0]) {
          setOriginalPageW(Math.round((origPrevs[0].widthPt * 96) / 72));
        }
        setProgress(null);
      } catch (err) {
        if (activeRunIdRef.current !== runId) return;
        setError(
          err instanceof Error ? err.message : 'Unable to fit this PDF onto a single page.'
        );
        setPdfGridResult(null);
        setProgress(null);
      } finally {
        if (activeRunIdRef.current === runId) {
          setLoading(false);
        }
      }
    },
    []
  );

  // Run PDF Reflow to Editable Word (.docx) -> One Page
  const runPdfReflowOptimization = useCallback(
    async (buf: ArrayBuffer, fileName: string, nextSettings: OnePageSettings) => {
      cancelTokenRef.current.cancelled = true;
      const runId = ++activeRunIdRef.current;

      setLoading(true);
      setError(null);
      setWarningAcknowledged(false);
      setProgress({ pct: 12, status: 'Extracting text structure from PDF...' });

      try {
        const lines = await extractPdfStructuredLines(buf);
        if (activeRunIdRef.current !== runId) return;
        const docxBuf = await convertPdfLinesToDocxBuffer(
          lines,
          fileName.replace(/\.pdf$/i, '')
        );
        if (activeRunIdRef.current !== runId) return;
        originalDocxBufferRef.current = docxBuf;
        await runDocxOptimization(docxBuf, fileName.replace(/\.pdf$/i, '.docx'), nextSettings);
      } catch (err) {
        if (activeRunIdRef.current !== runId) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Could not extract editable text from this PDF. Try Exact Grid Fit mode instead.'
        );
        setResult(null);
        setLoading(false);
        setProgress(null);
      }
    },
    [runDocxOptimization]
  );

  // Render Shadow DOM previews for DOCX / Text / PDF-Reflow
  useEffect(() => {
    if (!result || isPdfGridActive) return;
    let active = true;

    const renderViews = async () => {
      if ((previewTab === 'optimized' || previewTab === 'compare') && optimizedHostRef.current) {
        try {
          const info = await renderDocxPreviewIntoContainer(
            result.optimizedBuffer,
            optimizedHostRef.current,
            { ignoreLastRenderedPageBreak: true }
          );
          if (active) setOptimizedPageW(info.pageWidthPx);
        } catch {
          // Handled during validation
        }
      }
      if ((previewTab === 'original' || previewTab === 'compare') && originalHostRef.current) {
        try {
          const info = await renderDocxPreviewIntoContainer(
            result.originalBuffer,
            originalHostRef.current,
            { ignoreLastRenderedPageBreak: false }
          );
          if (active) setOriginalPageW(info.pageWidthPx);
        } catch {
          // Ignore secondary preview error
        }
      }
    };

    void renderViews();
    return () => {
      active = false;
    };
  }, [result, previewTab, isPdfGridActive]);

  // Fit preview width when content or view changes
  useEffect(() => {
    if (!hasLoadedOutput) return;
    const t = window.setTimeout(() => {
      computeAutoZoom(previewTab, optimizedPageW, originalPageW);
    }, 60);
    return () => window.clearTimeout(t);
  }, [hasLoadedOutput, previewTab, optimizedPageW, originalPageW, computeAutoZoom]);

  const scheduleReoptimize = (
    nextSettings: OnePageSettings,
    nextPdfCols = pdfGridCols,
    nextGap = pdfGapMm,
    nextBorders = pdfDrawBorders,
    nextPdfMode = pdfFitMode
  ) => {
    if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
    settingsTimerRef.current = window.setTimeout(() => {
      if (sourceKind === 'pdf' && originalPdfBufferRef.current) {
        if (nextPdfMode === 'grid') {
          void runPdfGridOptimization(
            originalPdfBufferRef.current,
            nextSettings,
            nextPdfCols,
            nextGap,
            nextBorders,
            pdfOrigPreviews
          );
        } else if (originalDocxBufferRef.current) {
          void runDocxOptimization(
            originalDocxBufferRef.current,
            sourceName.replace(/\.pdf$/i, '.docx'),
            nextSettings
          );
        } else {
          void runPdfReflowOptimization(originalPdfBufferRef.current, sourceName, nextSettings);
        }
      } else if (originalDocxBufferRef.current) {
        void runDocxOptimization(originalDocxBufferRef.current, sourceName, nextSettings);
      }
    }, 220);
  };

  const updateSettings = (patch: Partial<OnePageSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      if (sourceKind) {
        scheduleReoptimize(next);
      }
      return next;
    });
  };

  const handlePdfModeSwitch = (mode: PdfFitMode) => {
    setPdfFitMode(mode);
    setWarningAcknowledged(false);
    if (!originalPdfBufferRef.current) return;
    if (mode === 'grid') {
      void runPdfGridOptimization(
        originalPdfBufferRef.current,
        settings,
        pdfGridCols,
        pdfGapMm,
        pdfDrawBorders,
        pdfOrigPreviews
      );
    } else {
      void runPdfReflowOptimization(originalPdfBufferRef.current, sourceName, settings);
    }
  };

  const handleLoadText = async (text: string, displayName: string, rawBytes?: number) => {
    const trimmed = text.trim();
    if (!trimmed) {
      setError('Please enter or upload some text content first.');
      return;
    }

    setError(null);
    setResult(null);
    setPdfGridResult(null);
    setPdfAnalysis(null);
    setPdfOrigPreviews([]);
    setPdfOptPreviews([]);
    originalPdfBufferRef.current = null;
    originalRawTextRef.current = text;
    setSourceKind('text');
    setSourceName(displayName);
    setSourceSizeBytes(rawBytes ?? new TextEncoder().encode(text).byteLength);
    setPreviewTab('optimized');
    setLoading(true);
    setProgress({ pct: 10, status: 'Converting text into structured document...' });

    try {
      const docxBuf = await convertTextToDocxBuffer(text, {
        title: displayName.replace(/\.(txt|md)$/i, ''),
      });
      originalDocxBufferRef.current = docxBuf;
      await runDocxOptimization(docxBuf, displayName.replace(/\.(txt|md)$/i, '.docx'), settings);
    } catch (err) {
      setLoading(false);
      setProgress(null);
      setError(err instanceof Error ? err.message : 'Unable to convert text into one page.');
    }
  };

  const handleSelectedFile = async (picked: File | null | undefined) => {
    if (!picked) return;
    const lower = picked.name.toLowerCase();

    if (picked.size === 0) {
      setError('The selected file is empty.');
      return;
    }
    if (picked.size > MAX_DOCX_SIZE_BYTES) {
      setError(
        `This file is ${formatFileSize(picked.size)}, which exceeds the 50 MB browser limit.`
      );
      return;
    }

    if (lower.endsWith('.doc')) {
      setError(
        'Legacy binary .doc files are not supported directly in the browser. Please save as .docx in Word, LibreOffice, or Google Docs.'
      );
      return;
    }

    setError(null);
    setResult(null);
    setPdfGridResult(null);
    setPdfAnalysis(null);
    setPdfOrigPreviews([]);
    setPdfOptPreviews([]);
    setPreviewTab('optimized');

    // Text files (.txt / .md)
    if (lower.endsWith('.txt') || lower.endsWith('.md')) {
      try {
        const text = await picked.text();
        setPastedText(text);
        setPastedTitle(picked.name.replace(/\.(txt|md)$/i, ''));
        await handleLoadText(text, picked.name, picked.size);
      } catch {
        setError('Could not read the selected text file.');
      }
      return;
    }

    // PDF files (.pdf)
    if (lower.endsWith('.pdf')) {
      originalDocxBufferRef.current = null;
      originalRawTextRef.current = null;
      setSourceKind('pdf');
      setSourceName(picked.name);
      setSourceSizeBytes(picked.size);
      setLoading(true);
      setProgress({ pct: 10, status: 'Analyzing PDF pages and text...' });

      try {
        const buf = await picked.arrayBuffer();
        const analysis = await analyzePdfBuffer(buf);
        originalPdfBufferRef.current = buf;
        setPdfAnalysis(analysis);
        setPdfFitMode('grid');
        await runPdfGridOptimization(buf, settings, pdfGridCols, pdfGapMm, pdfDrawBorders);
      } catch (err) {
        originalPdfBufferRef.current = null;
        setSourceKind(null);
        setSourceName('');
        setLoading(false);
        setProgress(null);
        setError(
          err instanceof Error
            ? err.message
            : 'Could not read this PDF. It may be encrypted or corrupted.'
        );
      }
      return;
    }

    // Word documents (.docx)
    if (lower.endsWith('.docx')) {
      originalPdfBufferRef.current = null;
      originalRawTextRef.current = null;
      setSourceKind('docx');
      setSourceName(picked.name);
      setSourceSizeBytes(picked.size);

      try {
        const buf = await picked.arrayBuffer();
        await analyzeDocxBuffer(buf, picked.name);
        originalDocxBufferRef.current = buf;
        await runDocxOptimization(buf, picked.name, settings);
      } catch (err) {
        originalDocxBufferRef.current = null;
        setSourceKind(null);
        setSourceName('');
        setLoading(false);
        setProgress(null);
        setError(
          err instanceof Error
            ? err.message
            : 'Could not read this .docx file. It may be corrupted or encrypted.'
        );
      }
      return;
    }

    setError('Please upload a .docx, .pdf, .txt, or .md file — or switch to the Paste Text tab.');
  };

  const handleResetSettings = () => {
    const defaults = { ...DEFAULT_ONE_PAGE_SETTINGS };
    setSettings(defaults);
    setPdfGridCols('auto');
    setPdfGapMm(4);
    setPdfDrawBorders(true);
    if (sourceKind === 'pdf' && originalPdfBufferRef.current) {
      if (pdfFitMode === 'grid') {
        void runPdfGridOptimization(
          originalPdfBufferRef.current,
          defaults,
          'auto',
          4,
          true,
          pdfOrigPreviews
        );
      } else if (originalDocxBufferRef.current) {
        void runDocxOptimization(
          originalDocxBufferRef.current,
          sourceName.replace(/\.pdf$/i, '.docx'),
          defaults
        );
      }
    } else if (originalDocxBufferRef.current) {
      void runDocxOptimization(originalDocxBufferRef.current, sourceName, defaults);
    }
  };

  const handleClear = (returnToPaste = false) => {
    cancelTokenRef.current.cancelled = true;
    activeRunIdRef.current += 1;
    if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
    originalDocxBufferRef.current = null;
    originalPdfBufferRef.current = null;
    if (!returnToPaste) {
      originalRawTextRef.current = null;
      setPastedText('');
      setPastedTitle('');
    }
    setSourceKind(null);
    setSourceName('');
    setSourceSizeBytes(0);
    setResult(null);
    setPdfAnalysis(null);
    setPdfGridResult(null);
    setPdfOrigPreviews([]);
    setPdfOptPreviews([]);
    setError(null);
    setLoading(false);
    setProgress(null);
    setExportingPdf(false);
    setPdfProgress(null);
    setWarningAcknowledged(false);
    setPreviewTab('optimized');
    setEmptyTab(returnToPaste ? 'paste' : 'upload');
  };

  const getBaseFileName = () =>
    (sourceName || 'document').replace(/\.(docx|pdf|txt|md)$/i, '') || 'document';

  const handleDownloadDocx = () => {
    if (result) {
      triggerBlobDownload(result.optimizedBlob, `${getBaseFileName()}-one-page.docx`);
    }
  };

  const handleDownloadOriginal = () => {
    if (sourceKind === 'docx' && originalDocxBufferRef.current) {
      triggerBlobDownload(
        new Blob([originalDocxBufferRef.current], {
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        }),
        sourceName || 'original.docx'
      );
    } else if (sourceKind === 'pdf' && originalPdfBufferRef.current) {
      triggerBlobDownload(
        new Blob([originalPdfBufferRef.current], { type: 'application/pdf' }),
        sourceName || 'original.pdf'
      );
    } else if (sourceKind === 'text' && originalRawTextRef.current !== null) {
      triggerBlobDownload(
        new Blob([originalRawTextRef.current], { type: 'text/plain;charset=utf-8' }),
        sourceName.endsWith('.txt') || sourceName.endsWith('.md')
          ? sourceName
          : `${getBaseFileName()}.txt`
      );
    }
  };

  const handleDownloadPdf = async () => {
    if (isPdfGridActive && pdfGridResult) {
      triggerBlobDownload(pdfGridResult.outputBlob, `${getBaseFileName()}-one-page.pdf`);
      return;
    }
    if (!result || exportingPdf) return;
    setExportingPdf(true);
    setPdfProgress('Preparing PDF...');
    setError(null);
    try {
      const pdfBlob = await exportDocxBufferToPdf(
        result.optimizedBuffer,
        result.optimizedAnalysis,
        `${getBaseFileName()} - One Page`,
        (_pct, status) => setPdfProgress(status)
      );
      triggerBlobDownload(pdfBlob, `${getBaseFileName()}-one-page.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate PDF from this document.');
    } finally {
      setExportingPdf(false);
      setPdfProgress(null);
    }
  };

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    void handleSelectedFile(dropped);
  };

  const loadSampleText = () => {
    const sample = `# Project Status Summary

EXECUTIVE OVERVIEW
This quarterly brief summarizes completed milestones, budget utilization, upcoming releases, and operational priorities across engineering, design, and support teams.

KEY DELIVERABLES
- Completed cloud infrastructure migration reducing average page response times by 34%.
- Launched updated mobile-first checkout flow with improved accessibility and keyboard navigation.
- Finalized Q3 vendor renewals within approved operating budget targets.
- Published refreshed onboarding guides and security compliance documentation for enterprise clients.

UPCOMING MILESTONES
- Week 1-2: Complete QA regression suite and load testing for release v4.2.
- Week 3-4: Roll out new analytics dashboards to pilot customers and gather feedback.
- Week 5-6: Conduct stakeholder review and lock Q4 hiring and capacity plan.

RISKS & MITIGATIONS
Several third-party integrations require version upgrades before year-end. Engineering has scheduled sandbox validation two weeks ahead of the deprecation window to prevent service disruption.

BUDGET NOTES
Total allocated spend for the quarter remains 6% under forecast due to automated resource scaling and consolidated tooling licenses. Remaining funds are earmarked for security audits and developer training.

NEXT STEPS
Department leads should submit final sign-off notes by Friday afternoon so leadership can approve the consolidated roadmap before Monday's planning session.`;
    setPastedTitle('Project Status Summary');
    setPastedText(sample);
  };

  const origPages = isPdfGridActive
    ? (pdfGridResult?.originalPageCount ?? pdfAnalysis?.pageCount ?? null)
    : (result?.originalVerification.pageCount ?? pdfAnalysis?.pageCount ?? null);
  const optPages = isPdfGridActive
    ? (pdfGridResult?.outputPageCount ?? null)
    : (result?.optimizedVerification.pageCount ?? null);
  const wordCount = isPdfGridActive
    ? (pdfAnalysis?.wordCount ?? 0)
    : (result?.originalAnalysis.words ?? 0);

  const fitsOnePage = isPdfGridActive
    ? pdfGridResult?.outputPageCount === 1
    : Boolean(result?.fitsOnePage);
  const activeWarning = isPdfGridActive ? pdfGridResult?.warning : result?.warnings[0] ?? null;
  const needsCautionPrompt =
    hasLoadedOutput &&
    !warningAcknowledged &&
    Boolean(isPdfGridActive ? pdfGridResult?.warning : result?.requiresTinyFontWarning || (result && !result.fitsOnePage));

  const pastedWordCount = pastedText.trim() ? pastedText.trim().split(/\s+/).filter(Boolean).length : 0;

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept=".docx,.pdf,.txt,.md,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf,text/plain"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          e.target.value = '';
          void handleSelectedFile(picked);
        }}
        className="hidden"
      />

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-800 dark:text-red-200"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
            <p className="leading-snug">{error}</p>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs font-semibold text-red-700 dark:text-red-300 hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {!sourceKind ? (
        <div className="py-2 sm:py-4 space-y-5">
          {/* Input Mode Switcher: Upload File (.docx / .pdf / .txt) vs Paste Text */}
          <div className="flex justify-center">
            <div
              className="inline-flex items-center p-1 rounded-xl bg-bg-secondary border border-border"
              role="tablist"
              aria-label="Choose input method"
            >
              <button
                type="button"
                role="tab"
                aria-selected={emptyTab === 'upload'}
                onClick={() => setEmptyTab('upload')}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                  emptyTab === 'upload'
                    ? 'bg-surface text-text-primary shadow-xs'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <Upload className="w-4 h-4" />
                Upload Word / PDF / Text
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={emptyTab === 'paste'}
                onClick={() => setEmptyTab('paste')}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                  emptyTab === 'paste'
                    ? 'bg-surface text-text-primary shadow-xs'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <Type className="w-4 h-4" />
                Paste Text
              </button>
            </div>
          </div>

          {emptyTab === 'upload' ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={onDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              aria-label="Upload a Word, PDF, or Text file"
              className={`max-w-2xl mx-auto rounded-2xl border-2 border-dashed px-6 py-10 sm:py-14 text-center transition-colors cursor-pointer ${
                isDragging
                  ? 'border-accent bg-accent/10'
                  : 'border-border bg-bg-secondary/35 hover:border-accent/60 hover:bg-bg-secondary/55'
              }`}
            >
              <div className="w-12 h-12 rounded-xl bg-accent/10 text-accent mx-auto flex items-center justify-center mb-4">
                <Upload className="w-6 h-6" />
              </div>
              <h2 className="text-lg sm:text-xl font-semibold text-text-primary mb-1.5">
                Drop a Word, PDF, or Text file here
              </h2>
              <p className="text-sm text-text-secondary max-w-md mx-auto mb-5">
                Fit multi-page <strong>.docx</strong>, <strong>.pdf</strong>, or{' '}
                <strong>.txt/.md</strong> documents onto a single clean page with live verification
                and editable downloads.
              </p>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
                className="btn bp"
              >
                <FileText className="w-4 h-4 mr-2" />
                Browse File
              </button>
              <p className="text-xs text-text-muted mt-4">
                Supports .docx, .pdf, .txt, .md (up to 50 MB) · 100% browser-local processing
              </p>
            </div>
          ) : (
            <div className="max-w-2xl mx-auto rounded-2xl border border-border bg-surface p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="w2op-text-title" className="text-xs font-semibold text-text-primary">
                  Document Title (optional)
                </label>
                <button
                  type="button"
                  onClick={loadSampleText}
                  className="text-xs font-medium text-accent hover:underline"
                >
                  Load sample text
                </button>
              </div>
              <input
                id="w2op-text-title"
                type="text"
                value={pastedTitle}
                onChange={(e) => setPastedTitle(e.target.value)}
                placeholder="e.g. Meeting Notes or Project Summary"
                className="w-full rounded-lg border border-border bg-bg-secondary px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/40"
              />
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="w2op-text-body" className="font-semibold text-text-primary">
                    Paste or type your text
                  </label>
                  <span className="text-text-muted tabular-nums">
                    {pastedWordCount.toLocaleString()} words · {pastedText.length.toLocaleString()}{' '}
                    chars
                  </span>
                </div>
                <textarea
                  id="w2op-text-body"
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  rows={10}
                  placeholder="Paste paragraphs, notes, resumes, or Markdown headings (# Title, - Bullet) here..."
                  className="w-full rounded-lg border border-border bg-bg-secondary p-3 text-sm text-text-primary leading-relaxed resize-y focus:outline-none focus:ring-2 focus:ring-accent/40"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setPastedText('');
                    setPastedTitle('');
                  }}
                  disabled={!pastedText && !pastedTitle}
                  className="px-3 py-2 rounded-lg text-xs font-medium text-text-secondary hover:text-text-primary hover:bg-bg-secondary disabled:opacity-40"
                >
                  Clear Text
                </button>
                <button
                  type="button"
                  disabled={!pastedText.trim()}
                  onClick={() => {
                    const safeTitle = (pastedTitle.trim() || 'one-page-text')
                      .replace(/[<>:"/\\|?*]+/g, '')
                      .slice(0, 60);
                    void handleLoadText(pastedText, `${safeTitle || 'one-page-text'}.txt`);
                  }}
                  className="btn bp"
                >
                  <FileText className="w-4 h-4 mr-2" />
                  Fit Text to One Page
                </button>
              </div>
            </div>
          )}

          {/* Format Capabilities Overview */}
          <div className="max-w-3xl mx-auto border-t border-border pt-5 grid grid-cols-1 sm:grid-cols-3 gap-5 text-sm">
            <div>
              <h3 className="font-semibold text-text-primary mb-1">Word (.docx)</h3>
              <p className="text-xs text-text-secondary leading-relaxed">
                Optimizes spacing, margins, tables, images, and fonts while keeping the downloaded
                Word file fully editable.
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-text-primary mb-1">PDF (.pdf)</h3>
              <p className="text-xs text-text-secondary leading-relaxed">
                Choose Exact Grid Fit to place all pages onto 1 crisp vector sheet, or Reflow to
                Word to edit and shrink extracted text.
              </p>
            </div>
            <div>
              <h3 className="font-semibold text-text-primary mb-1">Text (.txt / Paste)</h3>
              <p className="text-xs text-text-secondary leading-relaxed">
                Upload a text file or paste notes directly—detects headings and bullets, fits to 1
                page, and exports as DOCX or PDF.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Top Document Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-bg-secondary/35 px-3.5 py-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-accent/10 text-accent flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-text-primary truncate max-w-[260px] sm:max-w-[380px]">
                  {sourceName}
                </p>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-text-secondary tabular-nums">
                  <span className="uppercase">{sourceKind}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatFileSize(sourceSizeBytes)}</span>
                  {wordCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{wordCount.toLocaleString()} words</span>
                    </>
                  )}
                  {origPages !== null && optPages !== null && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-medium text-text-primary">
                        {origPages} {origPages === 1 ? 'page' : 'pages'}
                        <ArrowRight className="w-3 h-3 text-text-muted" />
                        <span
                          className={
                            fitsOnePage
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }
                        >
                          {optPages} {optPages === 1 ? 'page' : 'pages'}
                        </span>
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {sourceKind === 'text' && (
                <button
                  type="button"
                  onClick={() => handleClear(true)}
                  className="px-3 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-primary hover:bg-bg-secondary transition-colors whitespace-nowrap"
                >
                  Edit Text
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-primary hover:bg-bg-secondary transition-colors whitespace-nowrap"
              >
                Replace File
              </button>
              <button
                type="button"
                onClick={() => handleClear(false)}
                aria-label="Remove file"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-secondary hover:text-red-600 hover:border-red-300 dark:hover:border-red-800 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove
              </button>
            </div>
          </div>

          {/* Honest Verification Status / Warning Banner */}
          {hasLoadedOutput && !loading && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm ${
                fitsOnePage && !activeWarning
                  ? 'border-emerald-300 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                  : 'border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-100'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  {fitsOnePage && !activeWarning ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  )}
                  <div className="space-y-0.5">
                    <p className="font-semibold">
                      {isPdfGridActive && pdfGridResult
                        ? `Fitted ${pdfGridResult.originalPageCount} PDF ${pdfGridResult.originalPageCount === 1 ? 'page' : 'pages'} onto 1 vector page (${pdfGridResult.cols}×${pdfGridResult.rows} grid · ${pdfGridResult.targetPageSize} ${pdfGridResult.targetOrientation} · ${pdfGridResult.avgScalePct}% scale)`
                        : result?.fitsOnePage
                          ? result.requiresTinyFontWarning
                            ? `Fits on 1 verified page using compact text (~${result.summary.estimatedBodyFontPt} pt)`
                            : `Verified: complete document fits on 1 page (${result.summary.finalPageSize} ${result.summary.finalOrientation})`
                          : `Rendered output still takes ${result?.optimizedVerification.pageCount ?? '?'} pages — cannot fit on 1 page with current settings`}
                    </p>
                    {activeWarning && (
                      <p className="text-xs opacity-90 leading-relaxed">{activeWarning}</p>
                    )}
                  </div>
                </div>

                {needsCautionPrompt && (
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {!isPdfGridActive && result && !result.fitsOnePage && settings.mode !== 'maximum' && (
                      <button
                        type="button"
                        onClick={() => updateSettings({ mode: 'maximum' })}
                        className="px-2.5 py-1 rounded-md bg-amber-700 text-white text-xs font-medium hover:bg-amber-800 transition-colors whitespace-nowrap"
                      >
                        Try Maximum Fit
                      </button>
                    )}
                    {!fitsOnePage && settings.orientation !== 'landscape' && (
                      <button
                        type="button"
                        onClick={() => updateSettings({ orientation: 'landscape' })}
                        className="px-2.5 py-1 rounded-md border border-amber-400 dark:border-amber-700 bg-surface text-text-primary text-xs font-medium hover:bg-bg-secondary transition-colors whitespace-nowrap"
                      >
                        Try Landscape
                      </button>
                    )}
                    {!isPdfGridActive && result && !result.fitsOnePage && settings.minFontPt > 7 && (
                      <button
                        type="button"
                        onClick={() => updateSettings({ minFontPt: 7, mode: 'maximum' })}
                        className="px-2.5 py-1 rounded-md border border-amber-400 dark:border-amber-700 bg-surface text-text-primary text-xs font-medium hover:bg-bg-secondary transition-colors whitespace-nowrap"
                      >
                        Allow 7 pt Font
                      </button>
                    )}
                    {isPdfGridActive && pdfAnalysis?.hasExtractableText && (
                      <button
                        type="button"
                        onClick={() => handlePdfModeSwitch('reflow')}
                        className="px-2.5 py-1 rounded-md border border-amber-400 dark:border-amber-700 bg-surface text-text-primary text-xs font-medium hover:bg-bg-secondary transition-colors whitespace-nowrap"
                      >
                        Try Reflow to Word
                      </button>
                    )}
                    {activeWarning && fitsOnePage && (
                      <button
                        type="button"
                        onClick={() => setWarningAcknowledged(true)}
                        className="px-2.5 py-1 rounded-md border border-amber-400 dark:border-amber-700 bg-surface text-text-primary text-xs font-medium hover:bg-bg-secondary transition-colors whitespace-nowrap"
                      >
                        Continue Anyway
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Main 2-Column Workspace */}
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_316px] gap-4 items-start">
            {/* Left/Center Live Document Preview + Download Bar */}
            <div className="min-w-0 flex flex-col rounded-xl border border-border bg-surface overflow-hidden">
              {/* Preview Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-border bg-bg-secondary/35">
                <div
                  className="inline-flex items-center p-0.5 rounded-lg bg-bg-secondary border border-border"
                  role="tablist"
                  aria-label="Document preview mode"
                >
                  {(
                    [
                      { id: 'optimized', label: 'Optimized' },
                      { id: 'original', label: 'Original' },
                      { id: 'compare', label: 'Compare' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={previewTab === tab.id}
                      onClick={() => setPreviewTab(tab.id)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        previewTab === tab.id
                          ? 'bg-surface text-text-primary shadow-xs'
                          : 'text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {tab.id === 'compare' && <Columns className="w-3 h-3" />}
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 tabular-nums text-xs">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.3, Math.round((z - 0.1) * 10) / 10))}
                    aria-label="Zoom out preview"
                    className="p-1.5 rounded-md hover:bg-bg-secondary text-text-secondary hover:text-text-primary transition-colors"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono w-11 text-center text-text-primary">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(2, Math.round((z + 0.1) * 10) / 10))}
                    aria-label="Zoom in preview"
                    className="p-1.5 rounded-md hover:bg-bg-secondary text-text-secondary hover:text-text-primary transition-colors"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => computeAutoZoom(previewTab, optimizedPageW, originalPageW)}
                    aria-label="Fit preview width"
                    title="Fit width"
                    className="p-1.5 rounded-md hover:bg-bg-secondary text-text-secondary hover:text-text-primary transition-colors"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Scrollable Zoomable Document Viewport */}
              <div
                ref={previewViewportRef}
                className="relative h-[520px] sm:h-[620px] overflow-auto bg-[#ebe7df] dark:bg-[#14110e] custom-scrollbar p-3"
              >
                {loading && (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-surface/80 backdrop-blur-[2px] p-6 text-center">
                    <Loader2 className="w-7 h-7 animate-spin text-accent mb-3" />
                    <p className="text-sm font-semibold text-text-primary mb-1">
                      {progress?.status || 'Processing document...'}
                    </p>
                    <div className="w-56 max-w-full h-1.5 rounded-full bg-bg-secondary overflow-hidden mt-1">
                      <div
                        className="h-full bg-accent transition-all duration-200"
                        style={{ width: `${Math.max(8, progress?.pct ?? 10)}%` }}
                      />
                    </div>
                  </div>
                )}

                {isPdfGridActive && pdfGridResult ? (
                  <div
                    className="origin-top-left inline-flex items-start gap-6 p-3"
                    style={{
                      transform: `scale(${zoom})`,
                      transformOrigin: 'top left',
                      minWidth:
                        previewTab === 'compare'
                          ? `${originalPageW + optimizedPageW + 48}px`
                          : undefined,
                    }}
                  >
                    {(previewTab === 'original' || previewTab === 'compare') && (
                      <div className="flex flex-col items-center gap-4">
                        <div className="text-xs font-medium text-text-secondary tabular-nums">
                          Original · {pdfGridResult.originalPageCount}{' '}
                          {pdfGridResult.originalPageCount === 1 ? 'page' : 'pages'}
                        </div>
                        {pdfOrigPreviews.map((pg) => (
                          <img
                            key={pg.pageNumber}
                            src={pg.dataUrl}
                            alt={`Original PDF page ${pg.pageNumber}`}
                            style={{ width: originalPageW }}
                            className="bg-white shadow-md rounded-xs border border-black/10 block"
                          />
                        ))}
                        {pdfGridResult.originalPageCount > pdfOrigPreviews.length && (
                          <p className="text-xs text-text-muted tabular-nums">
                            Showing first {pdfOrigPreviews.length} of{' '}
                            {pdfGridResult.originalPageCount} source pages
                          </p>
                        )}
                      </div>
                    )}

                    {(previewTab === 'optimized' || previewTab === 'compare') && (
                      <div className="flex flex-col items-center gap-2">
                        <div className="text-xs font-medium text-text-secondary tabular-nums">
                          Optimized · 1 vector page ({pdfGridResult.cols}×{pdfGridResult.rows})
                        </div>
                        {pdfOptPreviews[0] && (
                          <img
                            src={pdfOptPreviews[0].dataUrl}
                            alt="Optimized 1-page PDF preview"
                            style={{ width: optimizedPageW }}
                            className="bg-white shadow-lg rounded-xs border border-black/10 block"
                          />
                        )}
                      </div>
                    )}
                  </div>
                ) : result ? (
                  <div
                    className="origin-top-left inline-flex items-start gap-6"
                    style={{
                      transform: `scale(${zoom})`,
                      transformOrigin: 'top left',
                      minWidth:
                        previewTab === 'compare'
                          ? `${originalPageW + optimizedPageW + 48}px`
                          : undefined,
                    }}
                  >
                    {(previewTab === 'original' || previewTab === 'compare') && (
                      <div className="flex flex-col items-center">
                        <div className="mb-1.5 text-xs font-medium text-text-secondary tabular-nums">
                          Original · {result.originalVerification.pageCount}{' '}
                          {result.originalVerification.pageCount === 1 ? 'page' : 'pages'}
                        </div>
                        <div ref={originalHostRef} />
                      </div>
                    )}

                    {(previewTab === 'optimized' || previewTab === 'compare') && (
                      <div className="flex flex-col items-center">
                        <div className="mb-1.5 text-xs font-medium text-text-secondary tabular-nums">
                          Optimized · {result.optimizedVerification.pageCount}{' '}
                          {result.optimizedVerification.pageCount === 1 ? 'page' : 'pages'}
                          {result.fitsOnePage ? ' (verified fit)' : ' (exceeds 1 page)'}
                        </div>
                        <div ref={optimizedHostRef} />
                      </div>
                    )}
                  </div>
                ) : null}
              </div>

              {/* Download Actions Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3 border-t border-border bg-bg-secondary/35">
                <div className="flex flex-wrap items-center gap-2">
                  {isPdfGridActive ? (
                    <>
                      <button
                        type="button"
                        disabled={!pdfGridResult || loading}
                        onClick={() => void handleDownloadPdf()}
                        className="btn bp text-xs sm:text-sm py-2 px-4"
                      >
                        <Download className="w-4 h-4 mr-1.5" />
                        Download 1-Page PDF
                      </button>
                      {pdfAnalysis?.hasExtractableText && (
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => handlePdfModeSwitch('reflow')}
                          className="btn bs text-xs sm:text-sm py-2 px-3.5 border border-border"
                        >
                          Convert to Editable DOCX
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={!result || loading}
                        onClick={handleDownloadDocx}
                        className="btn bp text-xs sm:text-sm py-2 px-4"
                      >
                        <Download className="w-4 h-4 mr-1.5" />
                        Download DOCX
                      </button>
                      <button
                        type="button"
                        disabled={!result || loading || exportingPdf}
                        onClick={() => void handleDownloadPdf()}
                        className="btn bs text-xs sm:text-sm py-2 px-3.5 border border-border"
                      >
                        {exportingPdf ? (
                          <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                        ) : (
                          <FileDown className="w-4 h-4 mr-1.5" />
                        )}
                        {exportingPdf ? pdfProgress || 'Building PDF...' : 'Download PDF'}
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    disabled={!hasLoadedOutput || loading}
                    onClick={handleDownloadOriginal}
                    className="px-3 py-2 rounded-lg text-xs font-medium text-text-secondary hover:text-text-primary hover:bg-bg-secondary transition-colors disabled:opacity-50"
                  >
                    Download Original
                  </button>
                </div>

                {hasLoadedOutput && (
                  <p className="text-[11px] text-text-muted tabular-nums">
                    Output:{' '}
                    {formatFileSize(
                      isPdfGridActive
                        ? (pdfGridResult?.outputBlob.size ?? 0)
                        : (result?.optimizedBlob.size ?? 0)
                    )}{' '}
                    · {isPdfGridActive ? 'Crisp vector PDF' : 'Editable in Word & LibreOffice'}
                  </p>
                )}
              </div>
            </div>

            {/* Right Settings & Diagnostics Sidebar */}
            <aside className="rounded-xl border border-border bg-surface p-4 space-y-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto custom-scrollbar">
              {/* PDF Mode Switcher */}
              {sourceKind === 'pdf' && (
                <div className="space-y-2">
                  <h2 className="text-xs font-semibold text-text-primary">PDF Fit Method</h2>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-bg-secondary border border-border">
                    <button
                      type="button"
                      onClick={() => handlePdfModeSwitch('grid')}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                        pdfFitMode === 'grid'
                          ? 'bg-surface text-text-primary shadow-xs'
                          : 'text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      Exact Grid Fit
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePdfModeSwitch('reflow')}
                      disabled={pdfAnalysis ? !pdfAnalysis.hasExtractableText : false}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
                        pdfFitMode === 'reflow'
                          ? 'bg-surface text-text-primary shadow-xs'
                          : 'text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      Reflow to Word
                    </button>
                  </div>
                  <p className="text-[11px] leading-relaxed text-text-muted">
                    {pdfFitMode === 'grid'
                      ? 'Keeps original layout, tables, scans, and graphics sharp on one vector PDF sheet.'
                      : 'Extracts text into an editable Word document and auto-fits spacing and font size.'}
                  </p>
                </div>
              )}

              {/* Compression Mode (for DOCX, Text, or PDF Reflow) */}
              {!isPdfGridActive && (
                <div className={`space-y-2 ${sourceKind === 'pdf' ? 'border-t border-border pt-4' : ''}`}>
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-text-primary">Compression Mode</h2>
                    <button
                      type="button"
                      onClick={handleResetSettings}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-text-secondary hover:text-accent transition-colors"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-bg-secondary border border-border">
                    {MODE_OPTIONS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateSettings({ mode: m.id })}
                        className={`py-1.5 px-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                          settings.mode === m.id
                            ? 'bg-surface text-text-primary shadow-xs'
                            : 'text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] leading-relaxed text-text-muted">
                    {MODE_OPTIONS.find((m) => m.id === settings.mode)?.desc}
                  </p>
                </div>
              )}

              <div className="border-t border-border pt-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold text-text-primary">Custom Settings</h2>
                  {isPdfGridActive && (
                    <button
                      type="button"
                      onClick={handleResetSettings}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-text-secondary hover:text-accent transition-colors"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset
                    </button>
                  )}
                </div>

                {isPdfGridActive ? (
                  <>
                    <div className="space-y-1">
                      <label htmlFor="w2op-pdf-cols" className="text-xs text-text-secondary block">
                        Pages Per Row
                      </label>
                      <select
                        id="w2op-pdf-cols"
                        value={pdfGridCols === 'auto' ? 'auto' : String(pdfGridCols)}
                        onChange={(e) => {
                          const v = e.target.value === 'auto' ? 'auto' : Number(e.target.value);
                          setPdfGridCols(v);
                          scheduleReoptimize(settings, v, pdfGapMm, pdfDrawBorders, pdfFitMode);
                        }}
                        className="w-full rounded-lg border border-border bg-bg-secondary px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/40"
                      >
                        <option value="auto">Auto (largest readable scale)</option>
                        <option value="1">1 column (stacked vertically)</option>
                        <option value="2">2 columns</option>
                        <option value="3">3 columns</option>
                        <option value="4">4 columns</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <label htmlFor="w2op-pdf-gap" className="text-text-secondary">
                          Gap Between Pages
                        </label>
                        <span className="font-mono tabular-nums font-medium text-text-primary">
                          {pdfGapMm} mm
                        </span>
                      </div>
                      <input
                        id="w2op-pdf-gap"
                        type="range"
                        min={0}
                        max={12}
                        step={1}
                        value={pdfGapMm}
                        onChange={(e) => {
                          const g = Number(e.target.value);
                          setPdfGapMm(g);
                          scheduleReoptimize(settings, pdfGridCols, g, pdfDrawBorders, pdfFitMode);
                        }}
                        className="w-full accent-[#F97316] cursor-pointer"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-xs text-text-primary cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pdfDrawBorders}
                        onChange={(e) => {
                          const b = e.target.checked;
                          setPdfDrawBorders(b);
                          scheduleReoptimize(settings, pdfGridCols, pdfGapMm, b, pdfFitMode);
                        }}
                        className="rounded border-border accent-[#F97316]"
                      />
                      Draw subtle border around each page
                    </label>
                  </>
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="w2op-min-font" className="text-text-secondary">
                        Minimum Font Size
                      </label>
                      <span className="font-mono tabular-nums font-medium text-text-primary">
                        {settings.minFontPt} pt
                      </span>
                    </div>
                    <input
                      id="w2op-min-font"
                      type="range"
                      min={7}
                      max={12}
                      step={0.5}
                      value={settings.minFontPt}
                      onChange={(e) => updateSettings({ minFontPt: Number(e.target.value) })}
                      className="w-full accent-[#F97316] cursor-pointer"
                    />
                    <div className="flex justify-between text-[10px] text-text-muted tabular-nums">
                      <span>7 pt</span>
                      <span>12 pt</span>
                    </div>
                  </div>
                )}

                {/* Shared Page Size & Orientation */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label htmlFor="w2op-page-size" className="text-xs text-text-secondary block">
                      Page Size
                    </label>
                    <select
                      id="w2op-page-size"
                      value={settings.pageSize}
                      onChange={(e) =>
                        updateSettings({ pageSize: e.target.value as PageSizeOption })
                      }
                      className="w-full rounded-lg border border-border bg-bg-secondary px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/40"
                    >
                      <option value="auto">Auto</option>
                      <option value="a4">A4</option>
                      <option value="letter">Letter</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="w2op-orientation" className="text-xs text-text-secondary block">
                      Orientation
                    </label>
                    <select
                      id="w2op-orientation"
                      value={settings.orientation}
                      onChange={(e) =>
                        updateSettings({ orientation: e.target.value as OrientationOption })
                      }
                      className="w-full rounded-lg border border-border bg-bg-secondary px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/40"
                    >
                      <option value="auto">Auto</option>
                      <option value="portrait">Portrait</option>
                      <option value="landscape">Landscape</option>
                    </select>
                  </div>
                </div>

                {/* Margins */}
                <div className="space-y-2">
                  <span className="text-xs text-text-secondary block">Margins</span>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-bg-secondary border border-border">
                    {(
                      [
                        { id: 'normal', label: 'Normal' },
                        { id: 'narrow', label: 'Narrow' },
                        { id: 'custom', label: 'Custom' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateSettings({ margins: m.id as MarginPreset })}
                        className={`py-1 rounded-md text-[11px] font-medium transition-colors ${
                          settings.margins === m.id
                            ? 'bg-surface text-text-primary shadow-xs'
                            : 'text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {settings.margins === 'custom' && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {(['top', 'right', 'bottom', 'left'] as const).map((side) => (
                        <label key={side} className="text-[11px] text-text-secondary space-y-0.5">
                          <span className="capitalize">{side} (mm)</span>
                          <input
                            type="number"
                            min={3}
                            max={40}
                            step={0.5}
                            value={settings.customMarginsMm[side]}
                            onChange={(e) => {
                              const val = Math.max(3, Math.min(40, Number(e.target.value) || 3));
                              updateSettings({
                                customMarginsMm: {
                                  ...settings.customMarginsMm,
                                  [side]: val,
                                },
                              });
                            }}
                            className="w-full rounded-md border border-border bg-bg-secondary px-2 py-1 text-xs text-text-primary tabular-nums focus:outline-none focus:ring-2 focus:ring-accent/40"
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                {!isPdfGridActive && (
                  <>
                    <div className="space-y-1">
                      <label htmlFor="w2op-line-spacing" className="text-xs text-text-secondary block">
                        Line Spacing
                      </label>
                      <select
                        id="w2op-line-spacing"
                        value={
                          settings.lineSpacing === 'auto' ? 'auto' : String(settings.lineSpacing)
                        }
                        onChange={(e) => {
                          const v = e.target.value;
                          updateSettings({ lineSpacing: v === 'auto' ? 'auto' : Number(v) });
                        }}
                        className="w-full rounded-lg border border-border bg-bg-secondary px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/40"
                      >
                        {LINE_SPACING_PRESETS.map((opt) => (
                          <option key={String(opt.value)} value={String(opt.value)}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-2 pt-1">
                      <label className="flex items-center gap-2 text-xs text-text-primary cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settings.preserveFont}
                          onChange={(e) => updateSettings({ preserveFont: e.target.checked })}
                          className="rounded border-border accent-[#F97316]"
                        />
                        Preserve original font
                      </label>
                      <label className="flex items-center gap-2 text-xs text-text-primary cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settings.preserveColors}
                          onChange={(e) => updateSettings({ preserveColors: e.target.checked })}
                          className="rounded border-border accent-[#F97316]"
                        />
                        Preserve original colors
                      </label>
                    </div>
                  </>
                )}

                <button
                  type="button"
                  disabled={!hasLoadedOutput || loading}
                  onClick={() => scheduleReoptimize(settings)}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-border bg-bg-secondary text-xs font-medium text-text-primary hover:bg-border transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Re-check Fit
                </button>
              </div>

              {/* Document Summary */}
              {isPdfGridActive && pdfGridResult ? (
                <div className="border-t border-border pt-4 space-y-2.5">
                  <h2 className="text-xs font-semibold text-text-primary">PDF Layout Summary</h2>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] tabular-nums">
                    <div>
                      <dt className="text-text-muted">Source Pages</dt>
                      <dd className="font-medium text-text-primary">
                        {pdfGridResult.originalPageCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Output Sheet</dt>
                      <dd className="font-medium text-text-primary">
                        1 {pdfGridResult.targetPageSize}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Grid Layout</dt>
                      <dd className="font-medium text-text-primary">
                        {pdfGridResult.cols} × {pdfGridResult.rows}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Scale Factor</dt>
                      <dd className="font-medium text-text-primary">
                        {pdfGridResult.avgScalePct}%
                      </dd>
                    </div>
                  </dl>
                </div>
              ) : result ? (
                <div className="border-t border-border pt-4 space-y-2.5">
                  <h2 className="text-xs font-semibold text-text-primary">Document Summary</h2>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] tabular-nums">
                    <div>
                      <dt className="text-text-muted">Paragraphs</dt>
                      <dd className="font-medium text-text-primary">
                        {result.originalAnalysis.paragraphs}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Tables / Images</dt>
                      <dd className="font-medium text-text-primary">
                        {result.originalAnalysis.tables} / {result.originalAnalysis.images}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Original Font</dt>
                      <dd className="font-medium text-text-primary">
                        {result.originalAnalysis.minFontPt}–{result.originalAnalysis.maxFontPt} pt
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Applied Scale</dt>
                      <dd className="font-medium text-text-primary">
                        {Math.round(result.summary.fontScaleApplied * 100)}%
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Original Margins</dt>
                      <dd className="font-medium text-text-primary">
                        {twipsToMm(result.originalAnalysis.margins.top)} mm
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Final Margins</dt>
                      <dd className="font-medium text-text-primary">
                        {result.summary.finalMarginsMm.top} mm
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Headers / Footers</dt>
                      <dd className="font-medium text-text-primary">
                        {result.originalAnalysis.headers} / {result.originalAnalysis.footers}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Links / Lists</dt>
                      <dd className="font-medium text-text-primary">
                        {result.originalAnalysis.hyperlinks} / {result.originalAnalysis.listItems}
                      </dd>
                    </div>
                  </dl>

                  {result.summary.stepsApplied.length > 0 && (
                    <div className="pt-2 space-y-1">
                      <p className="text-[11px] font-medium text-text-secondary">
                        Optimizations Applied ({result.attemptsRun}{' '}
                        {result.attemptsRun === 1 ? 'pass' : 'passes'})
                      </p>
                      <ul className="space-y-1 text-[11px] text-text-muted leading-snug list-disc pl-4">
                        {result.summary.stepsApplied.map((step, idx) => (
                          <li key={idx}>{step}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : null}

              {/* Related Document Tools */}
              <div className="border-t border-border pt-4 space-y-2">
                <h2 className="text-xs font-semibold text-text-primary">Related Tools</h2>
                <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs">
                  {RELATED_LINKS.map((item) => (
                    <Link
                      key={item.to}
                      to={item.to}
                      className="text-accent hover:underline whitespace-nowrap"
                    >
                      {item.label}
                    </Link>
                  ))}
                </div>
              </div>
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}
