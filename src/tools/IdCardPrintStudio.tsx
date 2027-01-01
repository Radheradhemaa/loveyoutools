import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useToolWindowMode } from '../contexts/FocusModeContext';
import PreviewZoomBar from '../components/tool-system/PreviewZoomBar';
import { usePinchZoom } from '../lib/usePinchZoom';
import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Columns,
  Copy,
  Crop,
  Download,
  FileDown,
  FileText,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Maximize2,
  Plus,
  Printer,
  RotateCw,
  Scissors,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CR80_HEIGHT_MM,
  CR80_WIDTH_MM,
  DEFAULT_ID_SETTINGS,
  PAPER_SPECS,
  VARIANT_META,
  type ArrangementMode,
  type BoxOverrideMm,
  type CardSideImage,
  type IdCardPair,
  type IdCardPrintSettings,
  type IdCardVariant,
  type PaperPresetId,
} from './idCardPrint/types';
import { renderIdCardPageToCanvas, resolveIdCardPages } from './idCardPrint/renderer';
import {
  extractFromPdfPages,
  extractFrontBackFromCanvas,
  loadImageFileToCanvas,
  renderPdfFileToCanvases,
  type CropCanvasResult,
  type ExtractedCardSides,
} from './idCardPrint/autoExtract';
import IdCardCropModal from './idCardPrint/IdCardCropModal';
import InteractiveSheetPreview, { CardPreviewImg } from './idCardPrint/InteractiveSheetPreview';

interface IdCardPrintStudioProps {
  variant: IdCardVariant;
}

type SideKey = 'front' | 'back';

function createCardId(): string {
  return `card-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function makeEmptyCard(index: number): IdCardPair {
  return {
    id: createCardId(),
    label: `Card ${index}`,
    front: null,
    back: null,
    copies: 1,
  };
}

function loadImageDimensions(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 1, height: img.naturalHeight || 1 });
    img.onerror = () => reject(new Error('Could not read image'));
    img.src = src;
  });
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const ARRANGEMENTS: Array<{ id: ArrangementMode; label: string; desc: string }> = [
  { id: 'side-by-side', label: 'Side by Side', desc: 'Front left, Back right' },
  { id: 'stacked', label: 'Top & Bottom', desc: 'Front above Back' },
  { id: 'fold-duplex', label: 'Duplex Fold', desc: 'Fold line between sides' },
];

export default function IdCardPrintStudio({ variant }: IdCardPrintStudioProps) {
  const meta = VARIANT_META[variant];
  const [cards, setCards] = useState<IdCardPair[]>(() => [makeEmptyCard(1)]);
  useToolWindowMode(cards.some((c) => Boolean(c.front || c.back)));
  const [activeCardId, setActiveCardId] = useState<string>(() => '');
  const [settings, setSettings] = useState<IdCardPrintSettings>(() => ({
    ...DEFAULT_ID_SETTINGS,
    arrangement: meta.defaultArrangement,
  }));
  const [overrides, setOverrides] = useState<Record<string, BoxOverrideMm>>({});
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [selectedBoxKey, setSelectedBoxKey] = useState<string | null>(null);
  const [editingTarget, setEditingTarget] = useState<{
    cardId: string;
    side: SideKey;
    tab?: 'crop' | 'frame';
  } | null>(null);
  const [dragOverSide, setDragOverSide] = useState<SideKey | null>(null);
  const [dragOverAuto, setDragOverAuto] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [pdfPasswordPrompt, setPdfPasswordPrompt] = useState<{
    file: File;
    cardId: string;
    preferredSide?: SideKey;
    error?: string;
  } | null>(null);
  const [pdfPasswordInput, setPdfPasswordInput] = useState('');
  const [exporting, setExporting] = useState<'pdf' | 'jpg' | 'png' | 'print' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [printPageUrls, setPrintPageUrls] = useState<string[]>([]);
  const [previewZoom, setPreviewZoom] = useState(1);

  const frontInputRef = useRef<HTMLInputElement>(null);
  const backInputRef = useRef<HTMLInputElement>(null);
  const autoImportInputRef = useRef<HTMLInputElement>(null);
  const batchInputRef = useRef<HTMLInputElement>(null);
  const ownedUrlsRef = useRef<Set<string>>(new Set());
  const printUrlsRef = useRef<string[]>([]);
  const sheetViewportRef = useRef<HTMLDivElement>(null);

  usePinchZoom(sheetViewportRef, {
    zoom: previewZoom,
    onZoomChange: setPreviewZoom,
    min: 0.1,
    max: 5,
    resetValue: 1,
    doubleTapZoom: 2,
  });

  // Ensure activeCardId always points to an existing card
  const resolvedActiveCard = useMemo(
    () => cards.find((c) => c.id === activeCardId) ?? cards[0],
    [cards, activeCardId]
  );

  // Sync variant defaults if prop switches without remount
  useEffect(() => {
    setSettings((prev) => ({ ...prev, arrangement: meta.defaultArrangement }));
    setOverrides({});
  }, [meta.defaultArrangement]);

  // Revoke all owned ObjectURLs on unmount
  useEffect(() => {
    const owned = ownedUrlsRef.current;
    return () => {
      owned.forEach((url) => URL.revokeObjectURL(url));
      owned.clear();
      printUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      printUrlsRef.current = [];
    };
  }, []);

  const plan = useMemo(
    () => resolveIdCardPages(cards, settings, overrides),
    [cards, settings, overrides]
  );
  const paperSpec = PAPER_SPECS[settings.paper];
  const safePageIndex = Math.min(currentPageIndex, Math.max(0, plan.pages.length - 1));
  const activePage = plan.pages[safePageIndex] ?? plan.pages[0];
  const hasAnyImage = useMemo(() => cards.some((c) => Boolean(c.front || c.back)), [cards]);
  const hasAnyOverride = useMemo(() => Object.keys(overrides).length > 0, [overrides]);
  const prevHasAnyImageRef = useRef(false);

  // When transitioning from empty upload view into live sheet preview, reset zoom & scroll to top
  useEffect(() => {
    if (hasAnyImage && !prevHasAnyImageRef.current) {
      setSelectedBoxKey(null);
      setCurrentPageIndex(0);
      setPreviewZoom(1);
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    prevHasAnyImageRef.current = hasAnyImage;
  }, [hasAnyImage]);

  useEffect(() => {
    if (currentPageIndex > plan.pages.length - 1) {
      setCurrentPageIndex(Math.max(0, plan.pages.length - 1));
    }
  }, [currentPageIndex, plan.pages.length]);

  const registerUrl = (url: string) => {
    ownedUrlsRef.current.add(url);
  };

  const maybeRevokeUrl = useCallback((url: string | undefined | null, nextCards: IdCardPair[]) => {
    if (!url) return;
    const stillUsed = nextCards.some((c) => c.front?.src === url || c.back?.src === url);
    if (!stillUsed && ownedUrlsRef.current.has(url)) {
      URL.revokeObjectURL(url);
      ownedUrlsRef.current.delete(url);
    }
  }, []);

  const flashNotice = (msg: string) => {
    setInfoNotice(msg);
    window.setTimeout(() => setInfoNotice((cur) => (cur === msg ? null : cur)), 3200);
  };

  const isPdfFile = (file: File) =>
    file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

  const blobToCardSide = useCallback(
    (res: CropCanvasResult, name: string, side: SideKey): CardSideImage => {
      const objectUrl = URL.createObjectURL(res.blob);
      registerUrl(objectUrl);
      const def = meta.defaultFrameAdjust[side];
      return {
        src: objectUrl,
        name,
        naturalWidth: res.width,
        naturalHeight: res.height,
        rotation: 0,
        flipX: false,
        crop: res.crop,
        brightness: 100,
        contrast: 100,
        fitMode: variant === 'aadhaar' ? def.fitMode : res.recommendedFitMode,
        zoom: def.zoom,
        panX: def.panX,
        panY: def.panY,
        stretchX: def.stretchX,
        stretchY: def.stretchY,
      };
    },
    [meta.defaultFrameAdjust, variant]
  );

  const readFileAsCardSide = async (file: File, side: SideKey): Promise<CardSideImage> => {
    const objectUrl = URL.createObjectURL(file);
    try {
      const { width, height } = await loadImageDimensions(objectUrl);
      registerUrl(objectUrl);
      const def = meta.defaultFrameAdjust[side];
      return {
        src: objectUrl,
        name: file.name,
        naturalWidth: width,
        naturalHeight: height,
        rotation: 0,
        flipX: false,
        crop: null,
        brightness: 100,
        contrast: 100,
        fitMode: def.fitMode,
        zoom: def.zoom,
        panX: def.panX,
        panY: def.panY,
        stretchX: def.stretchX,
        stretchY: def.stretchY,
      };
    } catch (err) {
      URL.revokeObjectURL(objectUrl);
      throw err;
    }
  };

  const applyExtractedSides = useCallback(
    (
      cardId: string,
      extracted: ExtractedCardSides,
      preferredSide: SideKey | undefined,
      baseName: string
    ) => {
      if (extracted.back) {
        const frontItem = blobToCardSide(extracted.front, `${baseName} (Front)`, 'front');
        const backItem = blobToCardSide(extracted.back, `${baseName} (Back)`, 'back');
        setCards((prev) => {
          const oldCard = prev.find((c) => c.id === cardId);
          const next = prev.map((c) =>
            c.id === cardId ? { ...c, front: frontItem, back: backItem } : c
          );
          maybeRevokeUrl(oldCard?.front?.src, next);
          maybeRevokeUrl(oldCard?.back?.src, next);
          return next;
        });
      } else {
        const targetSide: SideKey = preferredSide ?? 'front';
        const singleItem = blobToCardSide(extracted.front, baseName, targetSide);
        setCards((prev) => {
          const oldCard = prev.find((c) => c.id === cardId);
          const oldUrl = oldCard ? oldCard[targetSide]?.src : null;
          const next = prev.map((c) =>
            c.id === cardId ? { ...c, [targetSide]: singleItem } : c
          );
          maybeRevokeUrl(oldUrl, next);
          return next;
        });
      }
      flashNotice(extracted.message);
    },
    [blobToCardSide, maybeRevokeUrl]
  );

  const handleSmartImportFile = useCallback(
    async (
      cardId: string,
      file: File | null | undefined,
      preferredSide?: SideKey,
      password?: string
    ) => {
      if (!file) return;
      const pdf = isPdfFile(file);
      if (!pdf && !file.type.startsWith('image/')) {
        setErrorMsg('Please upload a valid PDF, JPG, PNG, or WebP file.');
        return;
      }

      setErrorMsg(null);
      setIsExtracting(true);
      try {
        if (pdf) {
          const outcome = await renderPdfFileToCanvases(file, password);
          if (outcome.status === 'needs-password') {
            setPdfPasswordInput('');
            setPdfPasswordPrompt({ file, cardId, preferredSide });
            return;
          }
          if (outcome.status === 'wrong-password') {
            setPdfPasswordPrompt({
              file,
              cardId,
              preferredSide,
              error: 'Incorrect password. Please check and try again.',
            });
            return;
          }
          if (outcome.status === 'error' || !outcome.pages || outcome.pages.length === 0) {
            setErrorMsg(outcome.error ?? 'Could not decode this PDF file.');
            return;
          }
          setPdfPasswordPrompt(null);
          setPdfPasswordInput('');
          const extracted = await extractFromPdfPages(outcome.pages, variant);
          applyExtractedSides(cardId, extracted, preferredSide, file.name.replace(/\.pdf$/i, ''));
          return;
        }

        // Image file (JPG/PNG/WebP): auto-detect dual e-Aadhaar/side-by-side/stacked or trim single card
        const canvas = await loadImageFileToCanvas(file);
        const extracted = await extractFrontBackFromCanvas(canvas, variant);
        applyExtractedSides(cardId, extracted, preferredSide, file.name);
      } catch {
        setErrorMsg(
          pdf
            ? 'Could not process this PDF. Try entering its password or converting it to JPG.'
            : 'Could not load that image. Please try a different photo or scan.'
        );
      } finally {
        setIsExtracting(false);
      }
    },
    [applyExtractedSides, variant]
  );

  // Allow Ctrl+V / Cmd+V pasting of a card screenshot directly into the tool
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/') || item.type === 'application/pdf') {
          const file = item.getAsFile();
          if (file && resolvedActiveCard) {
            e.preventDefault();
            void handleSmartImportFile(resolvedActiveCard.id, file);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleSmartImportFile, resolvedActiveCard]);

  const handleManualSplit = async (
    cardId: string,
    sourceSide: SideKey,
    mode: 'e-aadhaar' | 'side-by-side' | 'stacked'
  ) => {
    const card = cards.find((c) => c.id === cardId);
    const img = card?.[sourceSide];
    if (!img) return;
    setErrorMsg(null);
    setIsExtracting(true);
    try {
      const resp = await fetch(img.src);
      const blob = await resp.blob();
      const file = new File([blob], img.name || 'card.jpg', { type: blob.type || 'image/jpeg' });
      const canvas = await loadImageFileToCanvas(file);
      const extracted = await extractFrontBackFromCanvas(canvas, variant, mode);
      applyExtractedSides(cardId, extracted, 'front', img.name || 'Card');
    } catch {
      setErrorMsg('Could not split this image automatically. Use the Crop tool to frame each side manually.');
    } finally {
      setIsExtracting(false);
    }
  };

  const handleUpdateCardImage = useCallback(
    (cardId: string, side: SideKey, patch: Partial<CardSideImage>) => {
      setCards((prev) =>
        prev.map((c) => {
          if (c.id !== cardId || !c[side]) return c;
          return {
            ...c,
            [side]: { ...c[side]!, ...patch },
          };
        })
      );
    },
    []
  );

  const handleSubmitPdfPassword = async () => {
    if (!pdfPasswordPrompt) return;
    const pwd = pdfPasswordInput.trim();
    if (!pwd) {
      setPdfPasswordPrompt((cur) =>
        cur ? { ...cur, error: 'Please enter the PDF password.' } : null
      );
      return;
    }
    await handleSmartImportFile(
      pdfPasswordPrompt.cardId,
      pdfPasswordPrompt.file,
      pdfPasswordPrompt.preferredSide,
      pwd
    );
  };

  // Batch upload: auto-pairs multiple image files AND auto-splits PDFs into Front/Back cards
  const handleBatchUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const allFiles = Array.from(fileList).filter((f) => isPdfFile(f) || f.type.startsWith('image/'));
    if (allFiles.length === 0) {
      setErrorMsg('No valid PDF or image files selected for batch upload.');
      return;
    }
    setErrorMsg(null);
    setIsExtracting(true);
    try {
      const pdfFiles = allFiles.filter(isPdfFile);
      const imgFiles = allFiles.filter((f) => !isPdfFile(f));
      const createdCards: IdCardPair[] = [];
      let protectedPdfQueued: File | null = null;

      for (const pdfFile of pdfFiles) {
        const outcome = await renderPdfFileToCanvases(pdfFile);
        if (outcome.status === 'needs-password' || outcome.status === 'wrong-password') {
          if (!protectedPdfQueued) protectedPdfQueued = pdfFile;
          continue;
        }
        if (outcome.status === 'ok' && outcome.pages?.length) {
          const extracted = await extractFromPdfPages(outcome.pages, variant);
          const baseName = pdfFile.name.replace(/\.pdf$/i, '');
          createdCards.push({
            id: createCardId(),
            label: baseName.slice(0, 18) || 'PDF Card',
            front: blobToCardSide(extracted.front, `${baseName} (Front)`, 'front'),
            back: extracted.back ? blobToCardSide(extracted.back, `${baseName} (Back)`, 'back') : null,
            copies: 1,
          });
        }
      }

      if (imgFiles.length > 0) {
        const singleItems: CardSideImage[] = [];
        for (const f of imgFiles) {
          const canvas = await loadImageFileToCanvas(f);
          const extracted = await extractFrontBackFromCanvas(canvas, variant);
          if (extracted.back) {
            createdCards.push({
              id: createCardId(),
              label: f.name.replace(/\.[^.]+$/, '').slice(0, 18) || 'Dual Card',
              front: blobToCardSide(extracted.front, `${f.name} (Front)`, 'front'),
              back: blobToCardSide(extracted.back, `${f.name} (Back)`, 'back'),
              copies: 1,
            });
          } else {
            singleItems.push(await readFileAsCardSide(f, singleItems.length % 2 === 0 ? 'front' : 'back'));
          }
        }
        for (let i = 0; i < singleItems.length; i += 2) {
          createdCards.push({
            id: createCardId(),
            label: `Card ${createdCards.length + 1}`,
            front: singleItems[i] ?? null,
            back: singleItems[i + 1] ?? null,
            copies: 1,
          });
        }
      }

      if (createdCards.length > 0) {
        setCards((prev) => {
          const base = prev.length === 1 && !prev[0].front && !prev[0].back ? [] : [...prev];
          let nextNum = base.length + 1;
          const labeled = createdCards.map((c) =>
            /^Card \d+$/.test(c.label) ? { ...c, label: `Card ${nextNum++}` } : c
          );
          const merged = [...base, ...labeled];
          if (base.length === 0 && labeled[0]) setActiveCardId(labeled[0].id);
          return merged;
        });
        flashNotice(
          `Added ${createdCards.length} card${createdCards.length === 1 ? '' : 's'} with automatic Front/Back detection.`
        );
      }

      if (protectedPdfQueued) {
        const targetId = resolvedActiveCard?.id ?? cards[0]?.id ?? '';
        setPdfPasswordInput('');
        setPdfPasswordPrompt({ file: protectedPdfQueued, cardId: targetId });
      }
    } catch {
      setErrorMsg('Some batch files could not be read. Please try PDF, JPG, or PNG files.');
    } finally {
      setIsExtracting(false);
    }
  };

  const handleAddCard = () => {
    const newCard = makeEmptyCard(cards.length + 1);
    setCards((prev) => [...prev, newCard]);
    setActiveCardId(newCard.id);
    flashNotice(`Added ${newCard.label}. Upload its Front and Back sides.`);
  };

  const handleDuplicateCard = (card: IdCardPair) => {
    const copy: IdCardPair = {
      ...card,
      id: createCardId(),
      label: `${card.label} Copy`,
      copies: 1,
    };
    setCards((prev) => [...prev, copy]);
    setActiveCardId(copy.id);
  };

  const handleRemoveCard = (cardId: string) => {
    setCards((prev) => {
      if (prev.length <= 1) {
        const old = prev[0];
        const cleared = [{ ...makeEmptyCard(1), id: old.id }];
        maybeRevokeUrl(old.front?.src, cleared);
        maybeRevokeUrl(old.back?.src, cleared);
        return cleared;
      }
      const removed = prev.find((c) => c.id === cardId);
      const next = prev.filter((c) => c.id !== cardId);
      maybeRevokeUrl(removed?.front?.src, next);
      maybeRevokeUrl(removed?.back?.src, next);
      return next;
    });
    setSelectedBoxKey(null);
  };

  const handleRemoveSide = (cardId: string, side: SideKey) => {
    setCards((prev) => {
      const oldCard = prev.find((c) => c.id === cardId);
      const oldUrl = oldCard?.[side]?.src;
      const next = prev.map((c) => (c.id === cardId ? { ...c, [side]: null } : c));
      maybeRevokeUrl(oldUrl, next);
      return next;
    });
  };

  const handleRotateSide = (cardId: string, side: SideKey) => {
    setCards((prev) =>
      prev.map((c) => {
        if (c.id !== cardId || !c[side]) return c;
        const img = c[side]!;
        return {
          ...c,
          [side]: { ...img, rotation: ((img.rotation + 90) % 360) as 0 | 90 | 180 | 270, crop: null },
        };
      })
    );
  };

  const handleSwapSides = (cardId: string) => {
    setCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, front: c.back, back: c.front } : c))
    );
  };

  const updateCardMeta = (cardId: string, patch: Partial<Pick<IdCardPair, 'label' | 'copies'>>) => {
    setCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, ...patch } : c)));
  };

  const updateSetting = <K extends keyof IdCardPrintSettings>(key: K, value: IdCardPrintSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    // Clear manual drag offsets only when switching sheet geometry so cards stay cleanly on-page
    if (key === 'paper' || key === 'arrangement') {
      setOverrides({});
      setSelectedBoxKey(null);
    }
  };

  const handleExport = async (format: 'pdf' | 'jpg' | 'png') => {
    if (!hasAnyImage) {
      setErrorMsg('Upload at least one card image before exporting.');
      return;
    }
    setErrorMsg(null);
    setExporting(format);
    try {
      const stamp = `${meta.filenamePrefix}-${settings.paper}-${settings.dpi}dpi`;

      if (format === 'pdf') {
        const pdf = new jsPDF({
          orientation: paperSpec.orientation,
          unit: 'mm',
          format: paperSpec.jsPdfFormat,
          compress: true,
        });
        for (let i = 0; i < plan.pages.length; i++) {
          if (i > 0) pdf.addPage(paperSpec.jsPdfFormat, paperSpec.orientation);
          const canvas = await renderIdCardPageToCanvas(plan.pages[i], settings, meta, settings.dpi);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
          pdf.addImage(dataUrl, 'JPEG', 0, 0, paperSpec.widthMm, paperSpec.heightMm, undefined, 'FAST');
        }
        pdf.save(`${stamp}.pdf`);
      } else if (plan.pages.length === 1) {
        const canvas = await renderIdCardPageToCanvas(plan.pages[0], settings, meta, settings.dpi);
        const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
        const blob = await new Promise<Blob | null>((res) =>
          canvas.toBlob(res, mime, format === 'jpg' ? 0.95 : undefined)
        );
        if (blob) downloadBlob(blob, `${stamp}.${format}`);
      } else {
        const zip = new JSZip();
        const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
        for (let i = 0; i < plan.pages.length; i++) {
          const canvas = await renderIdCardPageToCanvas(plan.pages[i], settings, meta, settings.dpi);
          const blob = await new Promise<Blob | null>((res) =>
            canvas.toBlob(res, mime, format === 'jpg' ? 0.95 : undefined)
          );
          if (blob) zip.file(`${stamp}-page-${i + 1}.${format}`, blob);
        }
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        downloadBlob(zipBlob, `${stamp}-${plan.pages.length}-pages.zip`);
      }
    } catch {
      setErrorMsg('Export failed. Try lowering DPI to 150 or re-uploading your card images.');
    } finally {
      setExporting(null);
    }
  };

  const handleOpenPrintPreview = async () => {
    if (!hasAnyImage) {
      setErrorMsg('Upload at least one card side before opening Print Preview.');
      return;
    }
    setErrorMsg(null);
    setExporting('print');
    try {
      const nextUrls: string[] = [];
      for (let i = 0; i < plan.pages.length; i++) {
        const canvas = await renderIdCardPageToCanvas(plan.pages[i], settings, meta, settings.dpi);
        const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.94));
        if (blob) nextUrls.push(URL.createObjectURL(blob));
      }
      printUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      printUrlsRef.current = nextUrls;
      setPrintPageUrls(nextUrls);
      setShowPrintModal(true);
    } catch {
      setErrorMsg('Could not prepare Print Preview.');
    } finally {
      setExporting(null);
    }
  };

  const handleExecutePrint = () => {
    if (printPageUrls.length === 0) return;
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      iframe.remove();
      return;
    }

    const pagesHtml = printPageUrls
      .map(
        (url, idx) =>
          `<div class="sheet-page"><img src="${url}" alt="${meta.title} page ${idx + 1}" /></div>`
      )
      .join('');

    doc.open();
    doc.write(`<!doctype html>
<html>
<head>
<title>${meta.title}</title>
<style>
  @page { size: ${paperSpec.widthMm}mm ${paperSpec.heightMm}mm; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { background: #fff; }
  .sheet-page { width: ${paperSpec.widthMm}mm; height: ${paperSpec.heightMm}mm; page-break-after: always; }
  .sheet-page:last-child { page-break-after: auto; }
  img { width: ${paperSpec.widthMm}mm; height: ${paperSpec.heightMm}mm; display: block; object-fit: contain; }
</style>
</head>
<body>${pagesHtml}</body>
</html>`);
    doc.close();

    const imgs = Array.from(doc.querySelectorAll('img'));
    let pending = imgs.length;
    const done = () => {
      if (--pending <= 0) {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        window.setTimeout(() => iframe.remove(), 1200);
      }
    };
    if (pending === 0) {
      iframe.remove();
      return;
    }
    imgs.forEach((im) => {
      if (im.complete) done();
      else {
        im.onload = done;
        im.onerror = done;
      }
    });
  };

  const renderUploadCard = (card: IdCardPair, side: SideKey) => {
    const img = card[side];
    const label = side === 'front' ? meta.frontLabel : meta.backLabel;
    const inputRef = side === 'front' ? frontInputRef : backInputRef;
    const isOver = dragOverSide === side;

    return (
      <div
        className={`rounded-lg border transition-all overflow-hidden bg-surface ${
          isOver
            ? 'border-accent bg-accent/5 ring-1 ring-accent'
            : img
              ? 'border-border'
              : 'border-dashed border-border hover:border-accent/60'
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOverSide(side);
        }}
        onDragLeave={() => setDragOverSide((cur) => (cur === side ? null : cur))}
        onDrop={(e) => {
          e.preventDefault();
          setDragOverSide(null);
          void handleSmartImportFile(card.id, e.dataTransfer.files?.[0], side);
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf,image/*"
          className="hidden"
          onChange={(e) => {
            void handleSmartImportFile(card.id, e.target.files?.[0], side);
            e.target.value = '';
          }}
        />
        <div className="px-2 py-1 border-b border-border flex items-center justify-between bg-bg-secondary/50">
          <span className="text-[10px] font-bold text-text-primary truncate">{label}</span>
          {img && (
            <span className="text-[9px] font-mono text-text-muted shrink-0 ml-1">
              {img.naturalWidth}×{img.naturalHeight}
            </span>
          )}
        </div>

        {img ? (
          <div className="p-1.5 space-y-1.5">
            <div className="relative aspect-[85.6/54] rounded-md overflow-hidden bg-white border border-border">
              <CardPreviewImg
                image={img}
                alt={label}
                grayscale={settings.grayscale}
              />
            </div>
            <div className="grid grid-cols-5 gap-0.5">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="py-1 rounded bg-bg-secondary hover:bg-border flex items-center justify-center"
                title="Replace PDF or image"
              >
                <Upload className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setEditingTarget({ cardId: card.id, side, tab: 'frame' })}
                className="py-1 rounded bg-accent/15 hover:bg-accent/25 text-accent flex items-center justify-center"
                title="Zoom, Move & Stretch inside frame"
              >
                <Maximize2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setEditingTarget({ cardId: card.id, side, tab: 'crop' })}
                className="py-1 rounded bg-bg-secondary hover:bg-border flex items-center justify-center"
                title="Crop edges & enhance"
              >
                <Crop className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => handleRotateSide(card.id, side)}
                className="py-1 rounded bg-bg-secondary hover:bg-border flex items-center justify-center"
                title="Rotate 90°"
              >
                <RotateCw className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => handleRemoveSide(card.id, side)}
                className="py-1 rounded bg-red-500/10 hover:bg-red-500/20 text-red-600 flex items-center justify-center"
                title="Remove"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="w-full py-3.5 px-2 flex flex-col items-center justify-center gap-1 text-center hover:bg-bg-secondary/40 transition-colors"
          >
            <div className="w-7 h-7 rounded-lg bg-accent/10 text-accent flex items-center justify-center">
              <ImageIcon className="w-3.5 h-3.5" />
            </div>
            <span className="text-[10px] font-bold text-text-primary">
              + {side === 'front' ? 'Front' : 'Back'}
            </span>
          </button>
        )}
      </div>
    );
  };

  const editingCard = editingTarget ? cards.find((c) => c.id === editingTarget.cardId) : null;
  const editingImage = editingCard && editingTarget ? editingCard[editingTarget.side] : null;

  return (
    <div className={hasAnyImage ? 'flex-1 min-h-0 flex flex-col gap-1.5' : 'space-y-2.5'}>
      {/* Hidden shared file inputs (always mounted so empty & editing states both work) */}
      <input
        ref={batchInputRef}
        type="file"
        accept=".pdf,application/pdf,image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleBatchUpload(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={autoImportInputRef}
        type="file"
        accept=".pdf,application/pdf,image/*"
        className="hidden"
        onChange={(e) => {
          void handleSmartImportFile(resolvedActiveCard.id, e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {errorMsg && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-[11px] font-semibold text-red-700 dark:text-red-300 flex items-center justify-between gap-2 shrink-0">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} aria-label="Dismiss error">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {infoNotice && (
        <div className="rounded-lg border border-accent/30 bg-accent/10 px-3 py-1 text-[11px] font-semibold text-accent shrink-0">
          {infoNotice}
        </div>
      )}

      {!hasAnyImage ? (
        /* SIMPLE ONE-STEP UPLOAD SCREEN: upload PDF/JPG/PNG -> directly opens live sheet preview */
        <div className="max-w-lg mx-auto py-3 sm:py-6 space-y-2.5">
          {/* Keep front/back hidden inputs mounted for empty-state secondary buttons */}
          <input
            ref={frontInputRef}
            type="file"
            accept=".pdf,application/pdf,image/*"
            className="hidden"
            onChange={(e) => {
              void handleSmartImportFile(resolvedActiveCard.id, e.target.files?.[0], 'front');
              e.target.value = '';
            }}
          />
          <input
            ref={backInputRef}
            type="file"
            accept=".pdf,application/pdf,image/*"
            className="hidden"
            onChange={(e) => {
              void handleSmartImportFile(resolvedActiveCard.id, e.target.files?.[0], 'back');
              e.target.value = '';
            }}
          />

          <button
            type="button"
            disabled={isExtracting}
            onClick={() => autoImportInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverAuto(true);
            }}
            onDragLeave={() => setDragOverAuto(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOverAuto(false);
              void handleSmartImportFile(resolvedActiveCard.id, e.dataTransfer.files?.[0]);
            }}
            className={`w-full rounded-xl border-2 border-dashed px-4 py-8 sm:py-10 flex flex-col items-center justify-center text-center gap-2.5 transition-all cursor-pointer ${
              dragOverAuto
                ? 'border-accent bg-accent/10 scale-[1.01]'
                : 'border-accent/40 bg-accent/5 hover:border-accent hover:bg-accent/10'
            } disabled:opacity-70`}
          >
            <div className="w-12 h-12 rounded-xl bg-accent text-white flex items-center justify-center shadow-sm">
              {isExtracting ? (
                <Loader2 className="w-6 h-6 animate-spin" />
              ) : (
                <Upload className="w-6 h-6" />
              )}
            </div>
            <div className="space-y-1">
              <div className="text-sm sm:text-base font-bold text-text-primary">
                {isExtracting
                  ? 'Setting Front & Back on live sheet...'
                  : `Upload ${meta.shortName} PDF, JPG or PNG`}
              </div>
              <p className="text-[11px] sm:text-xs text-text-secondary max-w-sm mx-auto leading-snug">
                Front &amp; Back auto-set directly inside the live sheet preview.
                <br className="hidden sm:inline" /> Password-protected e-Aadhaar PDFs &amp; Ctrl+V paste supported.
              </p>
            </div>
            <span className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-accent text-white px-4 py-2 text-xs font-semibold shadow-xs">
              <FileText className="w-3.5 h-3.5" /> Select PDF / Photo
            </span>
          </button>

          {/* Compact secondary options for separate front/back photos */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={isExtracting}
              onClick={() => frontInputRef.current?.click()}
              className="h-9 rounded-lg border border-border bg-bg-secondary hover:border-accent/50 text-[11px] font-semibold text-text-primary flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <ImageIcon className="w-3.5 h-3.5 text-accent" /> Upload Front
            </button>
            <button
              type="button"
              disabled={isExtracting}
              onClick={() => backInputRef.current?.click()}
              className="h-9 rounded-lg border border-border bg-bg-secondary hover:border-accent/50 text-[11px] font-semibold text-text-primary flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <ImageIcon className="w-3.5 h-3.5 text-accent" /> Upload Back
            </button>
          </div>

          <div className="flex items-center justify-center gap-2 text-[10px] sm:text-[11px] text-text-muted pt-0.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>100% On-Device · Exact CR80 {CR80_WIDTH_MM}×{CR80_HEIGHT_MM} mm</span>
          </div>
        </div>
      ) : (
        /* DIRECT LIVE SHEET PREVIEW + COMPACT SCROLLABLE SETTINGS BAR */
        <div className="flex-1 min-h-0 lg:h-full flex flex-col lg:flex-row gap-2 items-stretch">
          {/* Left: Pinned Live Sheet Preview + Compact Export Bar */}
          <div className="lg:flex-1 lg:min-w-0 flex flex-col gap-1.5 min-h-0 order-1">
            <div className="rounded-lg border border-border bg-surface p-1.5 sm:p-2 flex flex-col gap-1.5 flex-1 min-h-0">
              <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-xs font-bold text-text-primary flex items-center gap-1.5 whitespace-nowrap">
                    <Scissors className="w-3.5 h-3.5 text-accent" /> Live Sheet Preview
                  </h2>
                  <span className="text-[10px] font-mono text-text-muted truncate">
                    {paperSpec.shortLabel} · {plan.pages.length}pg · {plan.totalInstances} pair{plan.totalInstances === 1 ? '' : 's'} · {settings.dpi}dpi
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {plan.pages.length > 1 && (
                    <div className="flex items-center gap-1 rounded-md border border-border bg-bg-secondary px-1.5 py-0.5 text-[10px] font-semibold">
                      <button
                        type="button"
                        disabled={safePageIndex === 0}
                        onClick={() => { setCurrentPageIndex((p) => Math.max(0, p - 1)); setSelectedBoxKey(null); }}
                        className="p-0.5 disabled:opacity-30"
                        aria-label="Previous sheet"
                      >
                        <ChevronLeft className="w-3 h-3" />
                      </button>
                      <span className="font-mono">
                        {safePageIndex + 1}/{plan.pages.length}
                      </span>
                      <button
                        type="button"
                        disabled={safePageIndex >= plan.pages.length - 1}
                        onClick={() => { setCurrentPageIndex((p) => Math.min(plan.pages.length - 1, p + 1)); setSelectedBoxKey(null); }}
                        className="p-0.5 disabled:opacity-30"
                        aria-label="Next sheet"
                      >
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={isExtracting}
                    onClick={() => autoImportInputRef.current?.click()}
                    className="h-6 px-2 rounded-md border border-accent/35 bg-accent/10 hover:bg-accent/15 text-accent text-[10px] font-semibold flex items-center gap-1 whitespace-nowrap"
                    title="Upload a new PDF or JPG to replace active card"
                  >
                    {isExtracting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                    Replace File
                  </button>
                </div>
              </div>

              <PreviewZoomBar zoom={previewZoom} onZoomChange={setPreviewZoom} />

              <div
                ref={sheetViewportRef}
                className="overflow-auto flex-1 min-h-0 max-h-[50dvh] lg:max-h-none rounded-lg flex flex-col"
                style={{ touchAction: 'pan-x pan-y pinch-zoom', WebkitOverflowScrolling: 'touch' }}
              >
                <div
                  className="transition-transform duration-150 flex-1 min-h-0 flex flex-col"
                  style={{ transform: `scale(${previewZoom})`, transformOrigin: 'top center' }}
                >
                  <InteractiveSheetPreview
                    page={activePage}
                    settings={settings}
                    meta={meta}
                    selectedKey={selectedBoxKey}
                    hasAnyOverride={hasAnyOverride}
                    onSelectBox={setSelectedBoxKey}
                    onChangeOverrides={setOverrides}
                    onResetAllOverrides={() => { setOverrides({}); setSelectedBoxKey(null); }}
                    onToggleDragMode={(mode) => updateSetting('dragMode', mode)}
                    onToggleSnap={(snap) => updateSetting('snapToGuides', snap)}
                    onDropFileOnBox={(cardId, side, file) => void handleSmartImportFile(cardId, file, side)}
                    onCropBox={(cardId, side, tab) => setEditingTarget({ cardId, side, tab: tab ?? 'frame' })}
                    onUpdateCardImage={handleUpdateCardImage}
                  />
                </div>
              </div>

              {/* Compact 4-button Export Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 shrink-0 pt-0.5">
                <button
                  type="button"
                  disabled={exporting !== null}
                  onClick={() => handleExport('pdf')}
                  className="btn bp h-8.5 px-2 text-[11px] sm:text-xs gap-1 justify-center whitespace-nowrap"
                >
                  {exporting === 'pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />}
                  {plan.pages.length > 1 ? `PDF(${plan.pages.length})` : 'PDF'}
                </button>
                <button
                  type="button"
                  disabled={exporting !== null}
                  onClick={() => handleExport('jpg')}
                  className="btn bs h-8.5 px-2 text-[11px] sm:text-xs gap-1 justify-center whitespace-nowrap"
                >
                  {exporting === 'jpg' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  {plan.pages.length > 1 ? 'JPG ZIP' : 'JPG'}
                </button>
                <button
                  type="button"
                  disabled={exporting !== null}
                  onClick={() => handleExport('png')}
                  className="btn bs h-8.5 px-2 text-[11px] sm:text-xs gap-1 justify-center whitespace-nowrap"
                >
                  {exporting === 'png' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  {plan.pages.length > 1 ? 'PNG ZIP' : 'PNG'}
                </button>
                <button
                  type="button"
                  disabled={exporting !== null}
                  onClick={handleOpenPrintPreview}
                  className="btn bs h-8.5 px-2 text-[11px] sm:text-xs gap-1 justify-center border-accent/40 text-accent whitespace-nowrap"
                >
                  {exporting === 'print' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
                  Print
                </button>
              </div>
            </div>
          </div>

          {/* Right: Compact Scrollable Controls */}
          <div className="lg:w-[292px] xl:w-[308px] shrink-0 space-y-2 order-2 settings-scroll-pane pr-0.5">
            {/* Active Card & Front/Back Manager */}
            <div className="rounded-lg border border-border bg-surface p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-1.5">
                <h2 className="text-[11px] font-bold text-text-primary flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5 text-accent" /> Cards ({cards.length})
                </h2>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleAddCard}
                    className="px-2 py-1 rounded-md bg-accent text-white hover:opacity-95 text-[10px] font-semibold flex items-center gap-0.5"
                  >
                    <Plus className="w-3 h-3" /> Add
                  </button>
                </div>
              </div>

              {/* Card selector tabs (shown cleanly when > 1 card) */}
              {cards.length > 1 && (
                <div className="flex gap-1 overflow-x-auto pb-0.5">
                  {cards.map((card, idx) => {
                    const isActive = card.id === resolvedActiveCard.id;
                    const filledCount = (card.front ? 1 : 0) + (card.back ? 1 : 0);
                    return (
                      <button
                        key={card.id}
                        type="button"
                        onClick={() => setActiveCardId(card.id)}
                        className={`shrink-0 px-2 py-1 rounded-md border text-[10px] font-semibold flex items-center gap-1 transition-all ${
                          isActive
                            ? 'bg-accent text-white border-accent'
                            : 'bg-bg-secondary border-border text-text-primary hover:border-accent/50'
                        }`}
                      >
                        <span className="max-w-[82px] truncate">{card.label || `Card ${idx + 1}`}</span>
                        <span
                          className={`text-[9px] font-mono px-1 rounded-full ${
                            isActive ? 'bg-white/25 text-white' : 'bg-surface text-text-muted'
                          }`}
                        >
                          {filledCount}/2{card.copies > 1 ? `×${card.copies}` : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {resolvedActiveCard && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    {renderUploadCard(resolvedActiveCard, 'front')}
                    {renderUploadCard(resolvedActiveCard, 'back')}
                  </div>

                  {/* Manual Auto-Split helper if a single combined image was uploaded */}
                  {(resolvedActiveCard.front || resolvedActiveCard.back) &&
                    !(resolvedActiveCard.front && resolvedActiveCard.back) && (
                      <div className="rounded-md border border-border bg-bg-secondary/50 px-2 py-1.5 flex flex-wrap items-center gap-1 text-[10px]">
                        <span className="font-bold text-text-secondary flex items-center gap-1 mr-0.5">
                          <Columns className="w-3 h-3 text-accent" /> Split:
                        </span>
                        {(
                          [
                            { id: 'e-aadhaar', label: 'e-Aadhaar' },
                            { id: 'side-by-side', label: 'Side-by-Side' },
                            { id: 'stacked', label: 'Top/Bottom' },
                          ] as const
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            disabled={isExtracting}
                            onClick={() =>
                              void handleManualSplit(
                                resolvedActiveCard.id,
                                resolvedActiveCard.front ? 'front' : 'back',
                                m.id
                              )
                            }
                            className="px-1.5 py-0.5 rounded border border-border bg-surface hover:border-accent font-semibold text-text-primary disabled:opacity-50"
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    )}

                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={resolvedActiveCard.label}
                      onChange={(e) => updateCardMeta(resolvedActiveCard.id, { label: e.target.value })}
                      placeholder="Card name"
                      className="flex-1 min-w-0 rounded-md border border-border bg-bg-secondary px-2 py-1 text-[11px] font-semibold"
                    />
                    <div className="flex items-center gap-0.5 shrink-0">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => updateCardMeta(resolvedActiveCard.id, { copies: n })}
                          className={`w-5.5 h-5.5 rounded text-[10px] font-bold border ${
                            resolvedActiveCard.copies === n
                              ? 'bg-accent text-white border-accent'
                              : 'bg-bg-secondary border-border hover:border-accent/50'
                          }`}
                          title={`${n} cop${n === 1 ? 'y' : 'ies'}`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[10px] pt-0.5 border-t border-border">
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleSwapSides(resolvedActiveCard.id)}
                        className="font-semibold text-accent hover:underline flex items-center gap-1"
                      >
                        <ArrowLeftRight className="w-3 h-3" /> Swap F/B
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDuplicateCard(resolvedActiveCard)}
                        className="font-semibold text-text-secondary hover:text-text-primary flex items-center gap-1"
                      >
                        <Copy className="w-3 h-3" /> Duplicate
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveCard(resolvedActiveCard.id)}
                      className="font-semibold text-red-600 hover:underline flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" /> {cards.length > 1 ? 'Delete' : 'Clear'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Compact Paper & Layout Settings */}
            <div className="rounded-lg border border-border bg-surface p-2.5 space-y-2.5">
              <h2 className="text-[11px] font-bold text-text-primary flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-accent" /> Paper &amp; Layout
              </h2>

              <div className="grid grid-cols-2 gap-1.5">
                {(Object.keys(PAPER_SPECS) as PaperPresetId[]).map((pid) => (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => updateSetting('paper', pid)}
                    className={`px-2 py-1.5 rounded-md border text-[11px] font-semibold text-left transition-all ${
                      settings.paper === pid
                        ? 'bg-accent text-white border-accent'
                        : 'bg-bg-secondary border-border text-text-primary hover:border-accent/50'
                    }`}
                  >
                    <div className="leading-tight">{PAPER_SPECS[pid].shortLabel}</div>
                    <div
                      className={`text-[9px] font-mono ${
                        settings.paper === pid ? 'text-white/80' : 'text-text-muted'
                      }`}
                    >
                      {PAPER_SPECS[pid].widthMm}×{PAPER_SPECS[pid].heightMm}mm
                    </div>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-1">
                {ARRANGEMENTS.map((arr) => (
                  <button
                    key={arr.id}
                    type="button"
                    onClick={() => updateSetting('arrangement', arr.id)}
                    className={`px-1.5 py-1.5 rounded-md border text-center transition-all ${
                      settings.arrangement === arr.id
                        ? 'bg-accent text-white border-accent'
                        : 'bg-bg-secondary border-border text-text-primary hover:border-accent/50'
                    }`}
                    title={arr.desc}
                  >
                    <div className="text-[10px] font-bold leading-tight">{arr.label}</div>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-x-2.5 gap-y-1.5">
                <div>
                  <div className="flex justify-between text-[10px] mb-0.5">
                    <span className="font-semibold text-text-secondary">Scale</span>
                    <span className="font-mono font-bold text-text-primary">{settings.scalePercent}%</span>
                  </div>
                  <input
                    type="range"
                    min={90}
                    max={125}
                    value={settings.scalePercent}
                    onChange={(e) => updateSetting('scalePercent', Number(e.target.value))}
                    className="w-full h-1.5 accent-[var(--color-accent)]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[10px] mb-0.5">
                    <span className="font-semibold text-text-secondary">Margin</span>
                    <span className="font-mono font-bold text-text-primary">{settings.marginMm}mm</span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={25}
                    value={settings.marginMm}
                    onChange={(e) => updateSetting('marginMm', Number(e.target.value))}
                    className="w-full h-1.5 accent-[var(--color-accent)]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[10px] mb-0.5">
                    <span className="font-semibold text-text-secondary">Pair Gap</span>
                    <span className="font-mono">
                      {settings.arrangement === 'fold-duplex' ? '0mm' : `${settings.pairGapMm}mm`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={25}
                    disabled={settings.arrangement === 'fold-duplex'}
                    value={settings.pairGapMm}
                    onChange={(e) => updateSetting('pairGapMm', Number(e.target.value))}
                    className="w-full h-1.5 accent-[var(--color-accent)] disabled:opacity-40"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[10px] mb-0.5">
                    <span className="font-semibold text-text-secondary">Row Gap</span>
                    <span className="font-mono">{settings.rowGapMm}mm</span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={25}
                    value={settings.rowGapMm}
                    onChange={(e) => updateSetting('rowGapMm', Number(e.target.value))}
                    className="w-full h-1.5 accent-[var(--color-accent)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-1.5 border-t border-border">
                {[
                  { key: 'borderEnabled' as const, label: 'Border' },
                  { key: 'roundedCorners' as const, label: 'Rounded CR80' },
                  { key: 'cutMarks' as const, label: 'Cut Marks' },
                  { key: 'showLabels' as const, label: 'Card Labels' },
                  { key: 'grayscale' as const, label: 'B&W Copy' },
                ].map((t) => (
                  <label
                    key={t.key}
                    className="flex items-center justify-between gap-1.5 rounded-md border border-border bg-bg-secondary/50 px-2 py-1 text-[10px] font-semibold cursor-pointer"
                  >
                    <span className="text-text-primary truncate">{t.label}</span>
                    <input
                      type="checkbox"
                      checked={settings[t.key]}
                      onChange={(e) => updateSetting(t.key, e.target.checked)}
                      className="w-3.5 h-3.5 accent-[var(--color-accent)] shrink-0"
                    />
                  </label>
                ))}

                <div className="flex items-center justify-between gap-1 rounded-md border border-border bg-bg-secondary/50 px-2 py-1 text-[10px] font-semibold">
                  <span className="text-text-primary">DPI</span>
                  <div className="flex gap-0.5">
                    {([300, 150] as const).map((dpi) => (
                      <button
                        key={dpi}
                        type="button"
                        onClick={() => updateSetting('dpi', dpi)}
                        className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold ${
                          settings.dpi === dpi ? 'bg-accent text-white' : 'bg-surface border border-border'
                        }`}
                      >
                        {dpi}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {settings.borderEnabled && (
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold text-text-secondary">
                    <span>Color</span>
                    <input
                      type="color"
                      value={settings.borderColor}
                      onChange={(e) => updateSetting('borderColor', e.target.value)}
                      className="w-6 h-6 rounded cursor-pointer border border-border bg-transparent"
                    />
                  </div>
                  <div className="flex items-center gap-1 text-[10px]">
                    <span className="font-semibold text-text-secondary">Width</span>
                    {[1, 2, 3, 4].map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => updateSetting('borderWidthPx', w)}
                        className={`w-5.5 h-5.5 rounded text-[10px] font-bold border ${
                          settings.borderWidthPx === w
                            ? 'bg-accent text-white border-accent'
                            : 'bg-bg-secondary border-border'
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <p className="text-[10px] text-text-muted leading-snug pt-1 border-t border-border">
                Print at <strong>100% Actual Size</strong> (turn off Fit to Page) for exact CR80 ({activePage.cardWidthMm.toFixed(1)}×{activePage.cardHeightMm.toFixed(1)} mm) output.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Frame Fit / Zoom / Stretch & Crop Modal */}
      {editingTarget && editingImage && (
        <IdCardCropModal
          sideLabel={editingTarget.side === 'front' ? meta.frontLabel : meta.backLabel}
          image={editingImage}
          initialTab={editingTarget.tab ?? 'frame'}
          defaultFrameAdjust={meta.defaultFrameAdjust[editingTarget.side]}
          onClose={() => setEditingTarget(null)}
          onSave={(updated) => {
            setCards((prev) =>
              prev.map((c) =>
                c.id === editingTarget.cardId ? { ...c, [editingTarget.side]: updated } : c
              )
            );
            setEditingTarget(null);
          }}
        />
      )}

      {/* Password-Protected PDF Unlock Modal (e-Aadhaar) */}
      {pdfPasswordPrompt && (
        <div
          className="fixed inset-0 z-[110] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Unlock Password-Protected PDF"
          onClick={() => {
            if (!isExtracting) setPdfPasswordPrompt(null);
          }}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-surface border border-border shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-accent/15 text-accent flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-text-primary">Unlock Protected PDF</h3>
                  <p className="text-[11px] text-text-muted truncate max-w-[200px]">
                    {pdfPasswordPrompt.file.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPdfPasswordPrompt(null)}
                className="w-8 h-8 rounded-full bg-bg-secondary hover:bg-border flex items-center justify-center"
                aria-label="Close password dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-bg-secondary/70 border border-border p-3 text-[11px] text-text-secondary leading-relaxed">
              <strong>e-Aadhaar tip:</strong> Enter the <strong>first 4 letters</strong> of your name in <strong>CAPITAL</strong> + your <strong>Birth Year</strong> (for example: <code className="font-mono font-bold text-text-primary">ANIT1990</code>). Decoded 100% inside your browser.
            </div>

            {pdfPasswordPrompt.error && (
              <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-3 py-2 text-[11px] font-semibold text-red-600">
                {pdfPasswordPrompt.error}
              </div>
            )}

            <input
              type="password"
              value={pdfPasswordInput}
              onChange={(e) => setPdfPasswordInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSubmitPdfPassword();
              }}
              placeholder="Enter PDF password"
              autoFocus
              className="w-full rounded-xl border border-border bg-bg-secondary px-3 py-2.5 text-sm font-mono font-semibold text-text-primary focus:outline-none focus:border-accent"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isExtracting}
                onClick={() => setPdfPasswordPrompt(null)}
                className="btn bs text-xs py-2 px-4"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isExtracting}
                onClick={() => void handleSubmitPdfPassword()}
                className="btn bp text-xs py-2 px-4 gap-1.5"
              >
                {isExtracting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                Unlock & Auto-Place
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Print Preview Modal (supports multi-page batches) */}
      {showPrintModal && printPageUrls.length > 0 && (
        <div
          className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3"
          role="dialog"
          aria-modal="true"
          aria-label="Print Preview"
          onClick={() => setShowPrintModal(false)}
        >
          <div
            className="w-full max-w-4xl max-h-[92dvh] bg-surface border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3 border-b border-border flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-text-primary flex items-center gap-2">
                  <Printer className="w-4 h-4 text-accent" /> Print Preview ({paperSpec.shortLabel} · {printPageUrls.length} sheet{printPageUrls.length === 1 ? '' : 's'})
                </h3>
                <p className="text-xs text-text-muted">Set printer scale to 100% (Actual Size) for exact CR80 output</p>
              </div>
              <button
                type="button"
                onClick={() => setShowPrintModal(false)}
                className="w-9 h-9 rounded-full bg-bg-secondary hover:bg-border flex items-center justify-center"
                aria-label="Close print preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-auto bg-bg-secondary p-2.5 sm:p-4 space-y-3 flex flex-col items-center">
              {printPageUrls.map((url, idx) => (
                <div key={idx} className="space-y-1.5 flex flex-col items-center">
                  {printPageUrls.length > 1 && (
                    <span className="text-[11px] font-mono font-bold text-text-muted">
                      Sheet {idx + 1} of {printPageUrls.length}
                    </span>
                  )}
                  <img
                    src={url}
                    alt={`Print preview sheet ${idx + 1}`}
                    className="max-h-[58dvh] w-auto max-w-full bg-white shadow-xl rounded-xs border border-border"
                  />
                </div>
              ))}
            </div>
            <div className="px-5 py-3 border-t border-border flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setShowPrintModal(false)} className="btn bs text-sm py-2 px-4">
                Close
              </button>
              <button type="button" onClick={() => handleExport('pdf')} className="btn bs text-sm py-2 px-4 gap-1.5">
                <FileDown className="w-4 h-4" /> Save PDF
              </button>
              <button type="button" onClick={handleExecutePrint} className="btn bp text-sm py-2 px-5 gap-1.5">
                <Printer className="w-4 h-4" /> Print All ({printPageUrls.length})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
