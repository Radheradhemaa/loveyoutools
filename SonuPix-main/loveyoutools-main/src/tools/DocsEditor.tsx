import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  List,
  ListOrdered,
  CheckSquare,
  Indent,
  Outdent,
  Undo2,
  Redo2,
  Printer,
  Download,
  Upload,
  FileText,
  FileCode,
  FileDown,
  Search,
  Replace,
  Table as TableIcon,
  Link2,
  Unlink,
  Image as ImageIcon,
  Smile,
  PenTool,
  Superscript,
  Subscript,
  Highlighter,
  Palette,
  RemoveFormatting,
  Minus,
  Plus,
  ChevronDown,
  X,
  History,
  BarChart3,
  LayoutTemplate,
  Settings2,
  Maximize2,
  Minimize2,
  PanelLeft,
  Mic,
  MicOff,
  Volume2,
  Square,
  Quote,
  Code2,
  SeparatorHorizontal,
  CaseSensitive,
  ArrowUpDown,
  Filter,
  Ruler,
  SpellCheck,
  Trash2,
  ZoomIn,
  ZoomOut,
  Loader2,
  Check,
  AlertCircle,
} from 'lucide-react';
import {
  DEFAULT_DOC_SETTINGS,
  DEFAULT_WELCOME_HTML,
  FONT_FAMILIES,
  HIGHLIGHT_COLORS,
  MM_TO_PX,
  PAGE_SPECS,
  TEXT_COLORS,
  getPageDimsMm,
  type DocSettings,
  type DocSnapshot,
  type DocTemplate,
  type SavedDocument,
} from './docsEditor/types';
import {
  computeDocumentStats,
  countWordsFromHtml,
  extractOutlineFromRoot,
  sanitizeRichHtml,
  type OutlineItem,
} from './docsEditor/sanitize';
import { exportToDocx, importDocumentFile } from './docsEditor/docxImportExport';
import {
  SHARED_PROSE_RULES,
  exportToHtml,
  exportToMarkdown,
  exportToPdf,
  exportToRtf,
  exportToTxt,
  printDocument,
  triggerBlobDownload,
} from './docsEditor/exportUtils';
import {
  InsertImageModal,
  InsertLinkModal,
  PageSetupModal,
  SignaturePadModal,
  SnapshotsModal,
  StatsModal,
  SymbolsModal,
  TableGridPicker,
  TemplatesModal,
} from './docsEditor/modals';
import OutlineSidebar from './docsEditor/OutlineSidebar';

const STORAGE_DOCS_KEY = 'loveyoutools_docs_editor_docs_v1';
const STORAGE_SNAPS_KEY = 'loveyoutools_docs_editor_snaps_v1';
const STORAGE_ACTIVE_KEY = 'loveyoutools_docs_editor_active_v1';

type RibbonTab = 'home' | 'insert' | 'layout' | 'review';

function createDoc(title: string, html: string, settings?: DocSettings): SavedDocument {
  return {
    id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title,
    html,
    settings: settings ? { ...settings } : { ...DEFAULT_DOC_SETTINGS },
    updatedAt: Date.now(),
    wordCount: countWordsFromHtml(html),
  };
}

function loadInitialDocs(): SavedDocument[] {
  try {
    const raw = localStorage.getItem(STORAGE_DOCS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SavedDocument[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return [createDoc('Untitled Document', DEFAULT_WELCOME_HTML)];
}

function loadInitialSnapshots(): DocSnapshot[] {
  try {
    const raw = localStorage.getItem(STORAGE_SNAPS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DocSnapshot[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return [];
}

interface SpeechRecLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export default function DocsEditor() {
  const [docs, setDocs] = useState<SavedDocument[]>(loadInitialDocs);
  const [activeDocId, setActiveDocId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_ACTIVE_KEY);
      if (saved) return saved;
    } catch {
      // Ignore
    }
    return '';
  });

  const activeDoc = useMemo(() => {
    return docs.find((d) => d.id === activeDocId) || docs[0];
  }, [docs, activeDocId]);

  const [title, setTitle] = useState<string>(activeDoc.title);
  const [html, setHtml] = useState<string>(activeDoc.html);
  const [settings, setSettings] = useState<DocSettings>({ ...DEFAULT_DOC_SETTINGS, ...activeDoc.settings });
  const [snapshots, setSnapshots] = useState<DocSnapshot[]>(loadInitialSnapshots);

  // UI Chrome State
  const [ribbonTab, setRibbonTab] = useState<RibbonTab>('home');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showTextColor, setShowTextColor] = useState(false);
  const [showHighlight, setShowHighlight] = useState(false);
  const [showTablePicker, setShowTablePicker] = useState(false);
  const [showCaseMenu, setShowCaseMenu] = useState(false);
  const [showFindBar, setShowFindBar] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [findCaseSensitive, setFindCaseSensitive] = useState(false);
  const [findCount, setFindCount] = useState<number>(0);

  // Modals
  const [modal, setModal] = useState<
    null | 'pageSetup' | 'templates' | 'image' | 'link' | 'symbols' | 'signature' | 'snapshots' | 'stats'
  >(null);
  const [linkInitialText, setLinkInitialText] = useState('');

  // Status / Feedback
  const [savedLabel, setSavedLabel] = useState('Saved locally');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [exporting, setExporting] = useState<{ label: string; pct: number } | null>(null);
  const [selectedWordCount, setSelectedWordCount] = useState(0);
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [contentHeightPx, setContentHeightPx] = useState(600);

  // Contextual selections
  const [activeCell, setActiveCell] = useState<HTMLTableCellElement | null>(null);
  const [selectedImg, setSelectedImg] = useState<HTMLImageElement | null>(null);

  // Speech
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const recognitionRef = useRef<SpeechRecLike | null>(null);

  // Active formatting flags
  const [fmtState, setFmtState] = useState({
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    sup: false,
    sub: false,
    ul: false,
    ol: false,
    block: 'p',
  });

  const editorRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const hydratedDocIdRef = useRef<string>('');
  const saveTimerRef = useRef<number | null>(null);
  const scrollWrapRef = useRef<HTMLDivElement>(null);

  const flashNotice = useCallback((msg: string, type: 'ok' | 'err' = 'ok') => {
    setNotice({ type, msg });
    window.setTimeout(() => setNotice((cur) => (cur?.msg === msg ? null : cur)), 3200);
  }, []);

  // Ensure activeDocId points at an existing doc
  useEffect(() => {
    if (!docs.some((d) => d.id === activeDocId) && docs[0]) {
      setActiveDocId(docs[0].id);
    }
  }, [docs, activeDocId]);

  // Hydrate contentEditable only when switching documents
  useEffect(() => {
    if (!activeDoc || hydratedDocIdRef.current === activeDoc.id) return;
    hydratedDocIdRef.current = activeDoc.id;
    setTitle(activeDoc.title);
    setHtml(activeDoc.html);
    setSettings({ ...DEFAULT_DOC_SETTINGS, ...activeDoc.settings });
    setActiveCell(null);
    setSelectedImg(null);
    if (editorRef.current) {
      editorRef.current.innerHTML = sanitizeRichHtml(activeDoc.html || '<p><br></p>');
      setOutline(extractOutlineFromRoot(editorRef.current));
      setContentHeightPx(editorRef.current.scrollHeight);
    }
  }, [activeDoc]);

  // Persist snapshots
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SNAPS_KEY, JSON.stringify(snapshots.slice(0, 25)));
    } catch {
      // Ignore quota errors
    }
  }, [snapshots]);

  // Persist active doc ID
  useEffect(() => {
    if (!activeDocId) return;
    try {
      localStorage.setItem(STORAGE_ACTIVE_KEY, activeDocId);
    } catch {
      // Ignore
    }
  }, [activeDocId]);

  // Debounced auto-save to localStorage
  useEffect(() => {
    if (!activeDoc) return;
    setSavedLabel('Saving...');
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      const wc = countWordsFromHtml(html);
      setDocs((prev) => {
        const next = prev.map((d) =>
          d.id === activeDoc.id
            ? { ...d, title, html, settings, wordCount: wc, updatedAt: Date.now() }
            : d
        );
        try {
          localStorage.setItem(STORAGE_DOCS_KEY, JSON.stringify(next));
        } catch {
          // Ignore quota errors (e.g., very large embedded images)
        }
        return next;
      });
      setSavedLabel('Saved locally');
    }, 450);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [title, html, settings, activeDoc?.id]);

  // Close popovers on outside click
  useEffect(() => {
    const closeAll = () => {
      setShowExportMenu(false);
      setShowTextColor(false);
      setShowHighlight(false);
      setShowTablePicker(false);
      setShowCaseMenu(false);
    };
    window.addEventListener('mousedown', closeAll);
    return () => window.removeEventListener('mousedown', closeAll);
  }, []);

  // Measure content height for page-break guides
  const syncEditorMetrics = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    setHtml(el.innerHTML);
    setOutline(extractOutlineFromRoot(el));
    setContentHeightPx(el.scrollHeight);
  }, []);

  const saveSelection = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !editorRef.current) return;
    const range = sel.getRangeAt(0);
    if (editorRef.current.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  }, []);

  const restoreSelection = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  }, []);

  const refreshFormattingState = useCallback(() => {
    const el = editorRef.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0) return;
    if (!el.contains(sel.anchorNode)) return;

    saveSelection();
    const selText = sel.toString().trim();
    setSelectedWordCount(selText ? selText.split(/\s+/).filter(Boolean).length : 0);

    try {
      const rawBlock = (document.queryCommandValue('formatBlock') || 'p').toLowerCase().replace(/[<>]/g, '');
      setFmtState({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strike: document.queryCommandState('strikeThrough'),
        sup: document.queryCommandState('superscript'),
        sub: document.queryCommandState('subscript'),
        ul: document.queryCommandState('insertUnorderedList'),
        ol: document.queryCommandState('insertOrderedList'),
        block: /^h[1-6]|blockquote|pre$/.test(rawBlock) ? rawBlock : 'p',
      });
    } catch {
      // Ignore queryCommandState errors
    }

    // Detect active table cell
    let node: Node | null = sel.anchorNode;
    let foundCell: HTMLTableCellElement | null = null;
    while (node && node !== el) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const tag = (node as Element).tagName.toLowerCase();
        if (tag === 'td' || tag === 'th') {
          foundCell = node as HTMLTableCellElement;
          break;
        }
      }
      node = node.parentNode;
    }
    setActiveCell(foundCell);
  }, [saveSelection]);

  useEffect(() => {
    document.addEventListener('selectionchange', refreshFormattingState);
    return () => document.removeEventListener('selectionchange', refreshFormattingState);
  }, [refreshFormattingState]);

  const exec = useCallback(
    (command: string, value?: string) => {
      restoreSelection();
      document.execCommand(command, false, value);
      syncEditorMetrics();
      refreshFormattingState();
    },
    [restoreSelection, syncEditorMetrics, refreshFormattingState]
  );

  const insertHtmlAtCursor = useCallback(
    (snippet: string) => {
      restoreSelection();
      const ok = document.execCommand('insertHTML', false, snippet);
      if (!ok && editorRef.current) {
        editorRef.current.innerHTML += snippet;
      }
      syncEditorMetrics();
    },
    [restoreSelection, syncEditorMetrics]
  );

  // Page dimensions
  const pageDimsMm = useMemo(() => getPageDimsMm(settings), [settings]);
  const pageWidthPx = Math.round(pageDimsMm.widthMm * MM_TO_PX);
  const pageHeightPx = Math.round(pageDimsMm.heightMm * MM_TO_PX);
  const padTopPx = Math.round(settings.marginTopMm * MM_TO_PX);
  const padRightPx = Math.round(settings.marginRightMm * MM_TO_PX);
  const padBottomPx = Math.round(settings.marginBottomMm * MM_TO_PX);
  const padLeftPx = Math.round(settings.marginLeftMm * MM_TO_PX);

  const estimatedPages = Math.max(1, Math.ceil(contentHeightPx / Math.max(200, pageHeightPx)));
  const stats = useMemo(() => computeDocumentStats(html), [html]);

  // Apply font size to selection (precise pt sizing via span wrapping)
  const applyFontSizePt = (pt: number) => {
    const clamped = Math.max(7, Math.min(72, pt));
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && !sel.isCollapsed && editorRef.current?.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      const span = document.createElement('span');
      span.style.fontSize = `${clamped}pt`;
      try {
        range.surroundContents(span);
      } catch {
        const frag = range.extractContents();
        span.appendChild(frag);
        range.insertNode(span);
      }
      sel.removeAllRanges();
      const nextRange = document.createRange();
      nextRange.selectNodeContents(span);
      sel.addRange(nextRange);
      syncEditorMetrics();
    } else {
      setSettings((s) => ({ ...s, fontSizePt: clamped }));
    }
  };

  // Document management
  const handleNewDoc = () => {
    const doc = createDoc('Untitled Document', '<p><br></p>', settings);
    setDocs((prev) => [doc, ...prev]);
    hydratedDocIdRef.current = '';
    setActiveDocId(doc.id);
    flashNotice('Created new document.');
  };

  const handleDuplicateDoc = (id: string) => {
    const src = docs.find((d) => d.id === id);
    if (!src) return;
    const copy = createDoc(`${src.title} (Copy)`, src.html, src.settings);
    setDocs((prev) => [copy, ...prev]);
    hydratedDocIdRef.current = '';
    setActiveDocId(copy.id);
    flashNotice('Duplicated document.');
  };

  const handleDeleteDoc = (id: string) => {
    if (docs.length <= 1) return;
    setDocs((prev) => {
      const next = prev.filter((d) => d.id !== id);
      if (id === activeDocId && next[0]) {
        hydratedDocIdRef.current = '';
        setActiveDocId(next[0].id);
      }
      return next;
    });
    flashNotice('Deleted document.');
  };

  const handleApplyTemplate = (tpl: DocTemplate, mode: 'replace' | 'new') => {
    if (mode === 'new') {
      const doc = createDoc(tpl.title, tpl.html, settings);
      setDocs((prev) => [doc, ...prev]);
      hydratedDocIdRef.current = '';
      setActiveDocId(doc.id);
    } else {
      setTitle(tpl.title);
      setHtml(tpl.html);
      if (editorRef.current) {
        editorRef.current.innerHTML = tpl.html;
        setOutline(extractOutlineFromRoot(editorRef.current));
        setContentHeightPx(editorRef.current.scrollHeight);
      }
    }
    flashNotice(`Loaded "${tpl.name}" template.`);
  };

  // Import file (.docx, .html, .md, .txt, .rtf)
  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      setExporting({ label: `Importing ${file.name}...`, pct: 50 });
      const imported = await importDocumentFile(file);
      const doc = createDoc(imported.title, imported.html, settings);
      setDocs((prev) => [doc, ...prev]);
      hydratedDocIdRef.current = '';
      setActiveDocId(doc.id);
      flashNotice(`Imported "${file.name}" successfully.`);
    } catch {
      flashNotice('Could not import this file. Please try a valid .docx, .html, .md, or .txt file.', 'err');
    } finally {
      setExporting(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Exports
  const handleExport = async (format: 'docx' | 'pdf' | 'html' | 'md' | 'txt' | 'rtf') => {
    setShowExportMenu(false);
    try {
      if (format === 'docx') {
        setExporting({ label: 'Generating Word (.docx)...', pct: 45 });
        const blob = await exportToDocx(title, html, settings);
        const safe = (title || 'document').trim().replace(/[<>:"/\\|?*]+/g, '').replace(/\s+/g, '-');
        triggerBlobDownload(blob, `${safe || 'document'}.docx`);
        flashNotice('Downloaded Word (.docx) file.');
      } else if (format === 'pdf') {
        await exportToPdf(title, html, settings, (pct, label) => setExporting({ pct, label }));
        flashNotice('Downloaded PDF document.');
      } else if (format === 'html') {
        exportToHtml(title, html, settings);
        flashNotice('Downloaded HTML document.');
      } else if (format === 'md') {
        exportToMarkdown(title, html);
        flashNotice('Downloaded Markdown (.md) file.');
      } else if (format === 'txt') {
        exportToTxt(title, html);
        flashNotice('Downloaded plain text (.txt) file.');
      } else if (format === 'rtf') {
        exportToRtf(title, html);
        flashNotice('Downloaded RTF document.');
      }
    } catch {
      flashNotice(`Failed to export ${format.toUpperCase()}. Please try again.`, 'err');
    } finally {
      setExporting(null);
    }
  };

  // Table Actions
  const handleInsertTable = (rows: number, cols: number, withHeader: boolean) => {
    let t = '<table style="width:100%;border-collapse:collapse;margin:10px 0;">';
    if (withHeader) {
      t += '<thead><tr>';
      for (let c = 0; c < cols; c++) {
        t += `<th style="border:1px solid #cbd5e1;padding:7px;background:#f1f5f9;text-align:left;">Header ${c + 1}</th>`;
      }
      t += '</tr></thead>';
    }
    t += '<tbody>';
    const bodyRows = withHeader ? Math.max(1, rows - 1) : rows;
    for (let r = 0; r < bodyRows; r++) {
      t += '<tr>';
      for (let c = 0; c < cols; c++) {
        t += '<td style="border:1px solid #cbd5e1;padding:7px;">&nbsp;</td>';
      }
      t += '</tr>';
    }
    t += '</tbody></table><p><br></p>';
    insertHtmlAtCursor(t);
  };

  const mutateActiveTable = (
    op: 'addRowAbove' | 'addRowBelow' | 'addColLeft' | 'addColRight' | 'delRow' | 'delCol' | 'shadeCell' | 'delTable'
  ) => {
    if (!activeCell) return;
    const tr = activeCell.parentElement as HTMLTableRowElement | null;
    const table = activeCell.closest('table');
    if (!tr || !table) return;
    const colIdx = activeCell.cellIndex;

    if (op === 'delTable') {
      table.remove();
      setActiveCell(null);
    } else if (op === 'shadeCell') {
      const cur = activeCell.style.backgroundColor;
      activeCell.style.backgroundColor = cur && cur !== 'transparent' ? '' : '#eff6ff';
    } else if (op === 'addRowAbove' || op === 'addRowBelow') {
      const newRow = tr.cloneNode(true) as HTMLTableRowElement;
      Array.from(newRow.cells).forEach((c) => {
        c.innerHTML = '&nbsp;';
        if (c.tagName.toLowerCase() === 'th') {
          const td = document.createElement('td');
          td.style.cssText = c.style.cssText;
          td.style.background = '';
          td.innerHTML = '&nbsp;';
          c.replaceWith(td);
        }
      });
      if (op === 'addRowAbove') tr.parentNode?.insertBefore(newRow, tr);
      else tr.parentNode?.insertBefore(newRow, tr.nextSibling);
    } else if (op === 'delRow') {
      if (table.rows.length <= 1) {
        table.remove();
        setActiveCell(null);
      } else {
        tr.remove();
        setActiveCell(null);
      }
    } else if (op === 'addColLeft' || op === 'addColRight') {
      Array.from(table.rows).forEach((row) => {
        const refCell = row.cells[colIdx] || row.cells[row.cells.length - 1];
        const tag = refCell?.tagName.toLowerCase() === 'th' ? 'th' : 'td';
        const newCell = document.createElement(tag);
        newCell.style.cssText = refCell?.style.cssText || 'border:1px solid #cbd5e1;padding:7px;';
        newCell.innerHTML = tag === 'th' ? 'New' : '&nbsp;';
        if (op === 'addColLeft') row.insertBefore(newCell, refCell);
        else row.insertBefore(newCell, refCell?.nextSibling || null);
      });
    } else if (op === 'delCol') {
      if (tr.cells.length <= 1) {
        table.remove();
        setActiveCell(null);
      } else {
        Array.from(table.rows).forEach((row) => {
          if (row.cells[colIdx]) row.deleteCell(colIdx);
        });
        setActiveCell(null);
      }
    }
    syncEditorMetrics();
  };

  // Find & Replace
  useEffect(() => {
    if (!showFindBar || !findQuery) {
      setFindCount(0);
      return;
    }
    const text = editorRef.current?.innerText || '';
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, findCaseSensitive ? 'g' : 'gi');
    const matches = text.match(regex);
    setFindCount(matches ? matches.length : 0);
  }, [showFindBar, findQuery, findCaseSensitive, html]);

  const handleFindNext = () => {
    if (!findQuery) return;
    const win = window as unknown as {
      find?: (aString: string, aCaseSensitive?: boolean, aBackwards?: boolean, aWrapAround?: boolean) => boolean;
    };
    win.find?.(findQuery, findCaseSensitive, false, true);
  };

  const handleReplaceAll = () => {
    if (!findQuery || !editorRef.current) return;
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, findCaseSensitive ? 'g' : 'gi');
    let replaced = 0;

    const walker = document.createTreeWalker(editorRef.current, NodeFilter.SHOW_TEXT);
    const textNodes: Text[] = [];
    let current = walker.nextNode();
    while (current) {
      textNodes.push(current as Text);
      current = walker.nextNode();
    }
    textNodes.forEach((tn) => {
      const val = tn.nodeValue || '';
      if (regex.test(val)) {
        regex.lastIndex = 0;
        const hits = val.match(regex);
        replaced += hits ? hits.length : 0;
        tn.nodeValue = val.replace(regex, replaceQuery);
      }
    });
    syncEditorMetrics();
    flashNotice(`Replaced ${replaced} occurrence${replaced === 1 ? '' : 's'}.`);
  };

  // Text Case / Cleanup Transforms (applies to selection or whole doc)
  const applyTextTransform = (mode: 'upper' | 'lower' | 'title' | 'sentence' | 'spaces' | 'sort' | 'dedupe') => {
    setShowCaseMenu(false);
    const sel = window.getSelection();
    const hasSelection = sel && sel.rangeCount > 0 && !sel.isCollapsed && editorRef.current?.contains(sel.anchorNode);

    const transformString = (input: string) => {
      if (mode === 'upper') return input.toUpperCase();
      if (mode === 'lower') return input.toLowerCase();
      if (mode === 'title') {
        return input.replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
      }
      if (mode === 'sentence') {
        return input
          .toLowerCase()
          .replace(/(^\s*[a-z]|[.!?]\s+[a-z])/g, (m) => m.toUpperCase());
      }
      if (mode === 'spaces') return input.replace(/[ \t]{2,}/g, ' ').trim();
      if (mode === 'sort') return input.split('\n').sort((a, b) => a.localeCompare(b)).join('\n');
      if (mode === 'dedupe') return Array.from(new Set(input.split('\n').map((l) => l.trim()))).join('\n');
      return input;
    };

    if (hasSelection && sel) {
      const txt = sel.toString();
      exec('insertText', transformString(txt));
    } else if (editorRef.current) {
      const walker = document.createTreeWalker(editorRef.current, NodeFilter.SHOW_TEXT);
      let n = walker.nextNode();
      while (n) {
        if (n.nodeValue && n.nodeValue.trim()) {
          n.nodeValue = transformString(n.nodeValue);
        }
        n = walker.nextNode();
      }
      syncEditorMetrics();
    }
    flashNotice('Applied text formatting.');
  };

  // Voice Typing (Web Speech API)
  const toggleVoiceTyping = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      flashNotice('Voice typing is not supported in this browser (try Chrome or Edge).', 'err');
      return;
    }
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = 'en-US';
    rec.onresult = (e) => {
      let phrase = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) phrase += e.results[i][0].transcript + ' ';
      }
      if (phrase) {
        editorRef.current?.focus();
        document.execCommand('insertText', false, phrase);
        syncEditorMetrics();
      }
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);
    recognitionRef.current = rec;
    rec.start();
    setIsListening(true);
    flashNotice('Voice typing started — speak into your microphone.');
  };

  // Read Aloud (Speech Synthesis)
  const toggleReadAloud = () => {
    if (!('speechSynthesis' in window)) {
      flashNotice('Read aloud is not supported in this browser.', 'err');
      return;
    }
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    const text = editorRef.current?.innerText?.trim();
    if (!text) {
      flashNotice('Nothing to read aloud yet.', 'err');
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1;
    utter.onend = () => setIsSpeaking(false);
    utter.onerror = () => setIsSpeaking(false);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  // Cleanup speech on unmount
  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []);

  // Keyboard shortcuts inside Docs Editor
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'f') {
        e.preventDefault();
        setShowFindBar(true);
      } else if (k === 's') {
        e.preventDefault();
        flashNotice('Document saved locally.');
      } else if (k === 'p') {
        e.preventDefault();
        printDocument(title, html, settings);
      } else if (k === 'k') {
        e.preventDefault();
        saveSelection();
        setLinkInitialText(window.getSelection()?.toString() || '');
        setModal('link');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [title, html, settings, saveSelection, flashNotice]);

  // Snapshots
  const handleSaveSnapshot = (label: string) => {
    const snap: DocSnapshot = {
      id: `snap_${Date.now()}`,
      label,
      title,
      html,
      createdAt: Date.now(),
      wordCount: stats.words,
    };
    setSnapshots((prev) => [snap, ...prev].slice(0, 25));
    flashNotice(`Saved snapshot "${label}".`);
  };

  const handleRestoreSnapshot = (snap: DocSnapshot) => {
    setTitle(snap.title);
    setHtml(snap.html);
    if (editorRef.current) {
      editorRef.current.innerHTML = sanitizeRichHtml(snap.html);
      setOutline(extractOutlineFromRoot(editorRef.current));
      setContentHeightPx(editorRef.current.scrollHeight);
    }
    flashNotice(`Restored "${snap.label}".`);
  };

  // Click handler inside editor (select image for inline resize/align)
  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.tagName.toLowerCase() === 'img') {
      setSelectedImg(target as HTMLImageElement);
    } else {
      setSelectedImg(null);
    }
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      if (activeCell) {
        const table = activeCell.closest('table');
        const tr = activeCell.parentElement as HTMLTableRowElement | null;
        if (table && tr) {
          const cells = Array.from(table.querySelectorAll('th, td'));
          const idx = cells.indexOf(activeCell);
          const next = e.shiftKey ? cells[idx - 1] : cells[idx + 1];
          if (next) {
            const range = document.createRange();
            range.selectNodeContents(next);
            range.collapse(true);
            const sel = window.getSelection();
            sel?.removeAllRanges();
            sel?.addRange(range);
          }
        }
      } else {
        document.execCommand(e.shiftKey ? 'outdent' : 'indent', false);
        syncEditorMetrics();
      }
    }
  };

  // Handle pasted images directly from clipboard
  const handleEditorPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((i) => i.type.startsWith('image/'));
    if (imgItem) {
      const file = imgItem.getAsFile();
      if (!file) return;
      e.preventDefault();
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          insertHtmlAtCursor(`<img src="${reader.result}" alt="Pasted image" style="max-width:80%;height:auto;display:block;margin:8px auto;" />`);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleJumpToHeading = (index: number) => {
    const headings = editorRef.current?.querySelectorAll('h1, h2, h3, h4, h5, h6');
    const target = headings?.[index] as HTMLElement | undefined;
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const prevBg = target.style.backgroundColor;
      target.style.backgroundColor = '#fef08a';
      window.setTimeout(() => {
        target.style.backgroundColor = prevBg;
      }, 900);
    }
  };

  // Ruler ticks (every 10 mm)
  const rulerTicks = useMemo(() => {
    const total = Math.floor(pageDimsMm.widthMm / 10);
    return Array.from({ length: total + 1 }, (_, i) => i);
  }, [pageDimsMm.widthMm]);

  const pageBreakLines = useMemo(() => {
    const count = Math.max(0, estimatedPages - 1);
    return Array.from({ length: count }, (_, i) => (i + 1) * pageHeightPx);
  }, [estimatedPages, pageHeightPx]);

  return (
    <div
      className={`${
        fullscreen
          ? 'fixed inset-0 z-[90] bg-bg-secondary flex flex-col'
          : 'rounded-2xl border border-border bg-surface shadow-sm overflow-hidden flex flex-col'
      }`}
    >
      <style>{SHARED_PROSE_RULES}</style>

      {/* --------------------------- Top App Bar --------------------------- */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 border-b border-border bg-surface">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setSidebarOpen((s) => !s)}
            className="w-9 h-9 rounded-xl border border-border bg-bg-secondary/60 hover:border-accent flex items-center justify-center shrink-0"
            title="Toggle Sidebar (Docs, Outline, Blocks)"
            aria-label="Toggle sidebar"
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          <div className="min-w-0 flex-1 max-w-xs sm:max-w-sm">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              aria-label="Document title"
              placeholder="Untitled Document"
              className="w-full font-bold text-sm sm:text-base bg-transparent border border-transparent hover:border-border focus:border-accent focus:bg-bg-secondary/50 rounded-lg px-2 py-0.5 outline-none truncate"
            />
            <div className="flex items-center gap-2 px-2 text-[10px] text-text-muted">
              <span className="flex items-center gap-1">
                <Check className="w-3 h-3 text-emerald-600" /> {savedLabel}
              </span>
              <span>&bull;</span>
              <span>{PAGE_SPECS[settings.pageSize].shortLabel} {settings.orientation === 'landscape' ? 'Land.' : 'Port.'}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".docx,.html,.htm,.md,.markdown,.txt,.rtf"
            className="hidden"
            onChange={(e) => handleImportFile(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="h-8 px-2.5 rounded-lg border border-border bg-bg-secondary/60 hover:border-accent text-xs font-semibold flex items-center gap-1.5"
            title="Import .docx, .html, .md, .txt, or .rtf"
          >
            <Upload className="w-3.5 h-3.5 text-accent" />
            <span className="hidden sm:inline">Import</span>
          </button>

          <button
            type="button"
            onClick={() => setModal('templates')}
            className="h-8 px-2.5 rounded-lg border border-border bg-bg-secondary/60 hover:border-accent text-xs font-semibold flex items-center gap-1.5"
            title="Document Templates"
          >
            <LayoutTemplate className="w-3.5 h-3.5 text-accent" />
            <span className="hidden md:inline">Templates</span>
          </button>

          <button
            type="button"
            onClick={() => setModal('snapshots')}
            className="h-8 px-2.5 rounded-lg border border-border bg-bg-secondary/60 hover:border-accent text-xs font-semibold flex items-center gap-1.5"
            title="Version History Snapshots"
          >
            <History className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">History</span>
          </button>

          <button
            type="button"
            onClick={() => setModal('stats')}
            className="h-8 px-2.5 rounded-lg border border-border bg-bg-secondary/60 hover:border-accent text-xs font-semibold flex items-center gap-1.5"
            title="Word Count & Readability Stats"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Stats</span>
          </button>

          <button
            type="button"
            onClick={() => printDocument(title, html, settings)}
            className="h-8 px-2.5 rounded-lg border border-border bg-bg-secondary/60 hover:border-accent text-xs font-semibold flex items-center gap-1.5"
            title="Print (Ctrl+P)"
          >
            <Printer className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Print</span>
          </button>

          {/* Export Dropdown */}
          <div className="relative" onMouseDown={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setShowExportMenu((v) => !v)}
              className="h-8 px-3 rounded-lg bg-accent text-white text-xs font-bold flex items-center gap-1.5 hover:opacity-90"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
              <ChevronDown className="w-3 h-3" />
            </button>
            {showExportMenu && (
              <div className="absolute right-0 top-full mt-1.5 z-50 w-56 rounded-xl border border-border bg-surface shadow-xl py-1.5 text-xs">
                {[
                  { id: 'docx', label: 'Word Document (.docx)', sub: 'Editable Microsoft Word', icon: FileText },
                  { id: 'pdf', label: 'PDF Document (.pdf)', sub: 'Paginated print-ready', icon: FileDown },
                  { id: 'html', label: 'Web Page (.html)', sub: 'Standalone styled HTML', icon: FileCode },
                  { id: 'md', label: 'Markdown (.md)', sub: 'GitHub-flavored Markdown', icon: FileCode },
                  { id: 'rtf', label: 'Rich Text (.rtf)', sub: 'Legacy WordPad / Word', icon: FileText },
                  { id: 'txt', label: 'Plain Text (.txt)', sub: 'Clean unformatted text', icon: FileText },
                ].map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleExport(opt.id as 'docx' | 'pdf' | 'html' | 'md' | 'txt' | 'rtf')}
                      className="w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-bg-secondary transition-colors"
                    >
                      <Icon className="w-4 h-4 text-accent shrink-0" />
                      <div>
                        <div className="font-bold text-text-primary">{opt.label}</div>
                        <div className="text-[10px] text-text-muted">{opt.sub}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setFullscreen((f) => !f)}
            className="w-8 h-8 rounded-lg border border-border bg-bg-secondary/60 hover:border-accent flex items-center justify-center"
            title={fullscreen ? 'Exit Fullscreen' : 'Focus Fullscreen'}
            aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          >
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* ------------------------- Ribbon Tabs Row ------------------------- */}
      <div className="flex items-center justify-between gap-2 px-3 border-b border-border bg-bg-secondary/40 text-xs">
        <div className="flex items-center gap-1 overflow-x-auto">
          {(
            [
              ['home', 'Home'],
              ['insert', 'Insert'],
              ['layout', 'Page Layout'],
              ['review', 'Review & Voice'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setRibbonTab(id)}
              className={`px-3 py-2 font-bold border-b-2 whitespace-nowrap transition-colors ${
                ribbonTab === id
                  ? 'border-accent text-accent bg-surface/60'
                  : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowFindBar((v) => !v)}
          className={`px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1 shrink-0 ${
            showFindBar ? 'bg-accent text-white' : 'text-text-secondary hover:bg-surface'
          }`}
          title="Find & Replace (Ctrl+F)"
        >
          <Search className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Find</span>
        </button>
      </div>

      {/* ---------------------- Main Formatting Ribbon --------------------- */}
      <div className="px-2.5 py-2 border-b border-border bg-surface flex flex-wrap items-center gap-1.5 text-xs">
        {ribbonTab === 'home' && (
          <>
            {/* Undo / Redo */}
            <ToolbarBtn title="Undo (Ctrl+Z)" onClick={() => exec('undo')}>
              <Undo2 className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn title="Redo (Ctrl+Y)" onClick={() => exec('redo')}>
              <Redo2 className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <Divider />

            {/* Heading / Block style */}
            <select
              value={fmtState.block}
              onChange={(e) => exec('formatBlock', `<${e.target.value}>`)}
              aria-label="Text style"
              className="h-8 px-2 rounded-lg border border-border bg-bg-secondary/60 font-semibold text-xs"
            >
              <option value="p">Normal Text</option>
              <option value="h1">Heading 1</option>
              <option value="h2">Heading 2</option>
              <option value="h3">Heading 3</option>
              <option value="h4">Heading 4</option>
              <option value="blockquote">Quote</option>
              <option value="pre">Code Block</option>
            </select>

            {/* Font Family */}
            <select
              value={settings.fontFamily}
              onChange={(e) => {
                const fam = e.target.value;
                const sel = window.getSelection();
                if (sel && !sel.isCollapsed && editorRef.current?.contains(sel.anchorNode)) {
                  exec('fontName', fam);
                } else {
                  setSettings((s) => ({ ...s, fontFamily: fam }));
                }
              }}
              aria-label="Font family"
              className="h-8 px-2 rounded-lg border border-border bg-bg-secondary/60 font-medium text-xs max-w-[130px]"
            >
              {FONT_FAMILIES.map((f) => (
                <option key={f.label} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>

            {/* Font Size Stepper */}
            <div className="flex items-center border border-border rounded-lg overflow-hidden bg-bg-secondary/60">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFontSizePt(settings.fontSizePt - 1)}
                className="w-7 h-8 flex items-center justify-center hover:bg-surface"
                aria-label="Decrease font size"
              >
                <Minus className="w-3 h-3" />
              </button>
              <input
                type="number"
                min={7}
                max={72}
                value={settings.fontSizePt}
                onChange={(e) => applyFontSizePt(Number(e.target.value) || 11)}
                aria-label="Font size in pt"
                className="w-10 h-8 text-center font-mono font-bold bg-transparent outline-none"
              />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFontSizePt(settings.fontSizePt + 1)}
                className="w-7 h-8 flex items-center justify-center hover:bg-surface"
                aria-label="Increase font size"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
            <Divider />

            {/* Inline Styles */}
            <ToolbarBtn title="Bold (Ctrl+B)" active={fmtState.bold} onClick={() => exec('bold')}>
              <Bold className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn title="Italic (Ctrl+I)" active={fmtState.italic} onClick={() => exec('italic')}>
              <Italic className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn title="Underline (Ctrl+U)" active={fmtState.underline} onClick={() => exec('underline')}>
              <Underline className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn title="Strikethrough" active={fmtState.strike} onClick={() => exec('strikeThrough')}>
              <Strikethrough className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn title="Superscript" active={fmtState.sup} onClick={() => exec('superscript')}>
              <Superscript className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn title="Subscript" active={fmtState.sub} onClick={() => exec('subscript')}>
              <Subscript className="w-3.5 h-3.5" />
            </ToolbarBtn>

            {/* Text Color */}
            <div className="relative" onMouseDown={(e) => e.stopPropagation()}>
              <ToolbarBtn
                title="Text Color"
                onClick={() => {
                  saveSelection();
                  setShowHighlight(false);
                  setShowTextColor((v) => !v);
                }}
              >
                <Palette className="w-3.5 h-3.5" />
              </ToolbarBtn>
              {showTextColor && (
                <div className="absolute left-0 top-full mt-1.5 z-50 w-44 p-2 rounded-xl border border-border bg-surface shadow-xl">
                  <div className="text-[10px] font-bold text-text-muted mb-1.5">Text Color</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {TEXT_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => {
                          exec('foreColor', c);
                          setShowTextColor(false);
                        }}
                        className="w-8 h-6 rounded border border-black/15 hover:scale-105 transition-transform"
                        style={{ backgroundColor: c }}
                        aria-label={`Color ${c}`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Highlight */}
            <div className="relative" onMouseDown={(e) => e.stopPropagation()}>
              <ToolbarBtn
                title="Highlight Color"
                onClick={() => {
                  saveSelection();
                  setShowTextColor(false);
                  setShowHighlight((v) => !v);
                }}
              >
                <Highlighter className="w-3.5 h-3.5" />
              </ToolbarBtn>
              {showHighlight && (
                <div className="absolute left-0 top-full mt-1.5 z-50 w-44 p-2 rounded-xl border border-border bg-surface shadow-xl">
                  <div className="text-[10px] font-bold text-text-muted mb-1.5">Highlight</div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {HIGHLIGHT_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => {
                          exec('hiliteColor', c);
                          setShowHighlight(false);
                        }}
                        className="w-6 h-6 rounded border border-black/15 hover:scale-110 transition-transform"
                        style={{ backgroundColor: c }}
                        aria-label={`Highlight ${c}`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            <ToolbarBtn title="Clear Formatting" onClick={() => exec('removeFormat')}>
              <RemoveFormatting className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <Divider />

            {/* Alignment */}
            <ToolbarBtn title="Align Left" onClick={() => exec('justifyLeft')}>
              <AlignLeft className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn title="Align Center" onClick={() => exec('justifyCenter')}>
              <AlignCenter className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn title="Align Right" onClick={() => exec('justifyRight')}>
              <AlignRight className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn title="Justify" onClick={() => exec('justifyFull')}>
              <AlignJustify className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <Divider />

            {/* Lists & Indent */}
            <ToolbarBtn title="Bullet List" active={fmtState.ul} onClick={() => exec('insertUnorderedList')}>
              <List className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn title="Numbered List" active={fmtState.ol} onClick={() => exec('insertOrderedList')}>
              <ListOrdered className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn title="Outdent" onClick={() => exec('outdent')}>
              <Outdent className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn title="Indent" onClick={() => exec('indent')}>
              <Indent className="w-3.5 h-3.5" />
            </ToolbarBtn>

            {/* Line Spacing */}
            <select
              value={settings.lineHeight}
              onChange={(e) => setSettings((s) => ({ ...s, lineHeight: Number(e.target.value) }))}
              aria-label="Line spacing"
              className="h-8 px-1.5 rounded-lg border border-border bg-bg-secondary/60 text-xs font-semibold"
              title="Line Spacing"
            >
              {[1.15, 1.35, 1.5, 1.75, 2.0].map((lh) => (
                <option key={lh} value={lh}>
                  {lh}× Line
                </option>
              ))}
            </select>
          </>
        )}

        {ribbonTab === 'insert' && (
          <>
            <div className="relative" onMouseDown={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => {
                  saveSelection();
                  setShowTablePicker((v) => !v);
                }}
                className="h-8 px-2.5 rounded-lg border border-border bg-bg-secondary/60 hover:border-accent font-semibold flex items-center gap-1.5"
              >
                <TableIcon className="w-3.5 h-3.5 text-accent" /> Table
              </button>
              {showTablePicker && (
                <TableGridPicker onSelect={handleInsertTable} onClose={() => setShowTablePicker(false)} />
              )}
            </div>
            <ActionChip
              icon={ImageIcon}
              label="Image"
              onClick={() => {
                saveSelection();
                setModal('image');
              }}
            />
            <ActionChip
              icon={Link2}
              label="Link"
              onClick={() => {
                saveSelection();
                setLinkInitialText(window.getSelection()?.toString() || '');
                setModal('link');
              }}
            />
            <ActionChip icon={Unlink} label="Unlink" onClick={() => exec('unlink')} />
            <ActionChip
              icon={PenTool}
              label="Signature"
              onClick={() => {
                saveSelection();
                setModal('signature');
              }}
            />
            <ActionChip
              icon={Smile}
              label="Symbols"
              onClick={() => {
                saveSelection();
                setModal('symbols');
              }}
            />
            <ActionChip
              icon={CheckSquare}
              label="Checklist"
              onClick={() =>
                insertHtmlAtCursor('<ul><li>&#9744; Task 1</li><li>&#9744; Task 2</li></ul><p><br></p>')
              }
            />
            <ActionChip
              icon={Quote}
              label="Callout"
              onClick={() =>
                insertHtmlAtCursor(
                  '<blockquote style="border-left:4px solid #2563eb;background:#eff6ff;padding:10px 14px;color:#1e3a8a;margin:8px 0;"><strong>Key Point:</strong> Enter highlighted note here.</blockquote><p><br></p>'
                )
              }
            />
            <ActionChip
              icon={Code2}
              label="Code Block"
              onClick={() =>
                insertHtmlAtCursor(
                  '<pre style="background:#f8fafc;border:1px solid #cbd5e1;padding:10px;border-radius:6px;font-family:\'Courier New\',monospace;">// Code snippet</pre><p><br></p>'
                )
              }
            />
            <ActionChip icon={Minus} label="Divider" onClick={() => exec('insertHorizontalRule')} />
            <ActionChip
              icon={SeparatorHorizontal}
              label="Page Break"
              onClick={() => insertHtmlAtCursor('<hr class="doc-page-break" data-page-break="true" /><p><br></p>')}
            />
          </>
        )}

        {ribbonTab === 'layout' && (
          <>
            <select
              value={settings.pageSize}
              onChange={(e) => setSettings((s) => ({ ...s, pageSize: e.target.value as DocSettings['pageSize'] }))}
              className="h-8 px-2 rounded-lg border border-border bg-bg-secondary/60 font-semibold"
              aria-label="Paper size"
            >
              {Object.values(PAGE_SPECS).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() =>
                setSettings((s) => ({
                  ...s,
                  orientation: s.orientation === 'portrait' ? 'landscape' : 'portrait',
                }))
              }
              className="h-8 px-2.5 rounded-lg border border-border bg-bg-secondary/60 hover:border-accent font-semibold capitalize"
            >
              {settings.orientation}
            </button>
            <ActionChip icon={Settings2} label="Margins, Header & Watermark" onClick={() => setModal('pageSetup')} />
            <button
              type="button"
              onClick={() => setSettings((s) => ({ ...s, showRuler: !s.showRuler }))}
              className={`h-8 px-2.5 rounded-lg border font-semibold flex items-center gap-1.5 ${
                settings.showRuler ? 'bg-accent/10 border-accent text-accent' : 'bg-bg-secondary/60 border-border'
              }`}
            >
              <Ruler className="w-3.5 h-3.5" /> Ruler
            </button>
            <button
              type="button"
              onClick={() => setSettings((s) => ({ ...s, showPageNumbers: !s.showPageNumbers }))}
              className={`h-8 px-2.5 rounded-lg border font-semibold flex items-center gap-1.5 ${
                settings.showPageNumbers ? 'bg-accent/10 border-accent text-accent' : 'bg-bg-secondary/60 border-border'
              }`}
            >
              Page #
            </button>
          </>
        )}

        {ribbonTab === 'review' && (
          <>
            <button
              type="button"
              onClick={() => setSettings((s) => ({ ...s, spellcheck: !s.spellcheck }))}
              className={`h-8 px-2.5 rounded-lg border font-semibold flex items-center gap-1.5 ${
                settings.spellcheck ? 'bg-accent/10 border-accent text-accent' : 'bg-bg-secondary/60 border-border'
              }`}
            >
              <SpellCheck className="w-3.5 h-3.5" /> Spellcheck
            </button>
            <button
              type="button"
              onClick={toggleVoiceTyping}
              className={`h-8 px-2.5 rounded-lg border font-semibold flex items-center gap-1.5 ${
                isListening
                  ? 'bg-red-500 text-white border-red-500 animate-pulse'
                  : 'bg-bg-secondary/60 border-border hover:border-accent'
              }`}
            >
              {isListening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-accent" />}
              {isListening ? 'Stop Dictation' : 'Voice Typing'}
            </button>
            <button
              type="button"
              onClick={toggleReadAloud}
              className={`h-8 px-2.5 rounded-lg border font-semibold flex items-center gap-1.5 ${
                isSpeaking
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-bg-secondary/60 border-border hover:border-accent'
              }`}
            >
              {isSpeaking ? <Square className="w-3 h-3" /> : <Volume2 className="w-3.5 h-3.5 text-accent" />}
              {isSpeaking ? 'Stop Reading' : 'Read Aloud'}
            </button>

            <div className="relative" onMouseDown={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => setShowCaseMenu((v) => !v)}
                className="h-8 px-2.5 rounded-lg border border-border bg-bg-secondary/60 hover:border-accent font-semibold flex items-center gap-1.5"
              >
                <CaseSensitive className="w-3.5 h-3.5 text-accent" /> Case &amp; Cleanup <ChevronDown className="w-3 h-3" />
              </button>
              {showCaseMenu && (
                <div className="absolute left-0 top-full mt-1.5 z-50 w-48 rounded-xl border border-border bg-surface shadow-xl py-1 text-xs">
                  {[
                    ['upper', 'UPPERCASE'],
                    ['lower', 'lowercase'],
                    ['title', 'Title Case'],
                    ['sentence', 'Sentence case'],
                    ['spaces', 'Trim Extra Spaces'],
                    ['sort', 'Sort Lines A → Z'],
                    ['dedupe', 'Remove Duplicate Lines'],
                  ].map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() =>
                        applyTextTransform(id as 'upper' | 'lower' | 'title' | 'sentence' | 'spaces' | 'sort' | 'dedupe')
                      }
                      className="w-full px-3 py-1.5 text-left font-medium hover:bg-bg-secondary flex items-center gap-2"
                    >
                      {id === 'sort' && <ArrowUpDown className="w-3 h-3 text-text-muted" />}
                      {id === 'dedupe' && <Filter className="w-3 h-3 text-text-muted" />}
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <ActionChip icon={BarChart3} label="Readability Stats" onClick={() => setModal('stats')} />
          </>
        )}
      </div>

      {/* ---------------------- Find & Replace Bar ------------------------- */}
      {showFindBar && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-border bg-blue-500/5 text-xs">
          <div className="flex items-center gap-1.5 bg-surface border border-border rounded-lg px-2 h-8">
            <Search className="w-3.5 h-3.5 text-text-muted" />
            <input
              type="text"
              value={findQuery}
              onChange={(e) => setFindQuery(e.target.value)}
              placeholder="Find text..."
              className="w-32 sm:w-40 bg-transparent outline-none"
              autoFocus
              onKeyDown={(e) => e.key === 'Enter' && handleFindNext()}
            />
            {findQuery && (
              <span className="text-[10px] font-mono text-text-muted whitespace-nowrap">
                {findCount} {findCount === 1 ? 'hit' : 'hits'}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 bg-surface border border-border rounded-lg px-2 h-8">
            <Replace className="w-3.5 h-3.5 text-text-muted" />
            <input
              type="text"
              value={replaceQuery}
              onChange={(e) => setReplaceQuery(e.target.value)}
              placeholder="Replace with..."
              className="w-32 sm:w-40 bg-transparent outline-none"
            />
          </div>
          <label className="flex items-center gap-1 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={findCaseSensitive}
              onChange={(e) => setFindCaseSensitive(e.target.checked)}
              className="accent-accent"
            />
            Aa
          </label>
          <button
            type="button"
            onClick={handleFindNext}
            className="px-2.5 h-8 rounded-lg bg-surface border border-border font-semibold hover:border-accent"
          >
            Next
          </button>
          <button
            type="button"
            onClick={handleReplaceAll}
            className="px-2.5 h-8 rounded-lg bg-accent text-white font-bold"
          >
            Replace All
          </button>
          <button
            type="button"
            onClick={() => setShowFindBar(false)}
            className="ml-auto p-1 rounded hover:bg-surface"
            aria-label="Close find bar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ---------------- Contextual Table / Image Action Bar -------------- */}
      {(activeCell || selectedImg) && (
        <div className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 border-b border-border bg-amber-500/10 text-[11px]">
          {activeCell && (
            <>
              <span className="font-bold text-text-primary mr-1">Table Tools:</span>
              <SmallBtn onClick={() => mutateActiveTable('addRowAbove')}>+ Row Above</SmallBtn>
              <SmallBtn onClick={() => mutateActiveTable('addRowBelow')}>+ Row Below</SmallBtn>
              <SmallBtn onClick={() => mutateActiveTable('addColLeft')}>+ Col Left</SmallBtn>
              <SmallBtn onClick={() => mutateActiveTable('addColRight')}>+ Col Right</SmallBtn>
              <SmallBtn onClick={() => mutateActiveTable('shadeCell')}>Toggle Shade</SmallBtn>
              <SmallBtn onClick={() => mutateActiveTable('delRow')} danger>Del Row</SmallBtn>
              <SmallBtn onClick={() => mutateActiveTable('delCol')} danger>Del Col</SmallBtn>
              <SmallBtn onClick={() => mutateActiveTable('delTable')} danger>Del Table</SmallBtn>
            </>
          )}
          {selectedImg && (
            <>
              <span className="font-bold text-text-primary mr-1">Image Size:</span>
              {[25, 50, 75, 100].map((pct) => (
                <SmallBtn
                  key={pct}
                  onClick={() => {
                    selectedImg.style.width = `${pct}%`;
                    selectedImg.style.height = 'auto';
                    syncEditorMetrics();
                  }}
                >
                  {pct}%
                </SmallBtn>
              ))}
              <SmallBtn
                onClick={() => {
                  selectedImg.style.display = 'block';
                  selectedImg.style.margin = '8px auto 8px 0';
                  syncEditorMetrics();
                }}
              >
                Left
              </SmallBtn>
              <SmallBtn
                onClick={() => {
                  selectedImg.style.display = 'block';
                  selectedImg.style.margin = '8px auto';
                  syncEditorMetrics();
                }}
              >
                Center
              </SmallBtn>
              <SmallBtn
                onClick={() => {
                  selectedImg.style.display = 'block';
                  selectedImg.style.margin = '8px 0 8px auto';
                  syncEditorMetrics();
                }}
              >
                Right
              </SmallBtn>
              <SmallBtn
                danger
                onClick={() => {
                  selectedImg.remove();
                  setSelectedImg(null);
                  syncEditorMetrics();
                }}
              >
                <Trash2 className="w-3 h-3 inline mr-0.5" /> Remove
              </SmallBtn>
            </>
          )}
        </div>
      )}

      {/* ---------------------------- Notice Banner ------------------------ */}
      {notice && (
        <div
          className={`px-3 py-1.5 text-xs font-semibold flex items-center justify-between border-b border-border ${
            notice.type === 'err' ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'
          }`}
        >
          <span className="flex items-center gap-1.5">
            {notice.type === 'err' ? <AlertCircle className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
            {notice.msg}
          </span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss message">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ---------------------------- Workspace ---------------------------- */}
      <div className={`flex-1 flex flex-col lg:flex-row min-h-0 ${fullscreen ? 'overflow-hidden' : ''}`}>
        {sidebarOpen && (
          <OutlineSidebar
            docs={docs}
            activeDocId={activeDoc.id}
            outline={outline}
            onSwitchDoc={(id) => {
              hydratedDocIdRef.current = '';
              setActiveDocId(id);
            }}
            onNewDoc={handleNewDoc}
            onDuplicateDoc={handleDuplicateDoc}
            onDeleteDoc={handleDeleteDoc}
            onJumpToHeading={handleJumpToHeading}
            onInsertBlock={insertHtmlAtCursor}
            onOpenSignature={() => {
              saveSelection();
              setModal('signature');
            }}
            onClose={() => setSidebarOpen(false)}
          />
        )}

        {/* Scrollable Paper Area */}
        <div
          ref={scrollWrapRef}
          className={`flex-1 overflow-auto bg-slate-200/70 dark:bg-slate-900/60 p-3 sm:p-6 ${
            fullscreen ? 'h-full' : 'max-h-[820px] min-h-[540px]'
          }`}
        >
          <div
            className="mx-auto flex flex-col items-center origin-top transition-transform"
            style={{
              width: `${Math.round(pageWidthPx * settings.zoom)}px`,
            }}
          >
            <div
              style={{
                width: `${pageWidthPx}px`,
                transform: `scale(${settings.zoom})`,
                transformOrigin: 'top center',
              }}
            >
              {/* Dynamic Margin Ruler */}
              {settings.showRuler && (
                <div
                  className="h-5 mb-2 rounded bg-white/90 border border-slate-300 relative overflow-hidden select-none text-[9px] font-mono text-slate-500"
                  aria-hidden="true"
                >
                  <div
                    className="absolute inset-y-0 left-0 bg-slate-200/90 border-r border-blue-400"
                    style={{ width: `${padLeftPx}px` }}
                  />
                  <div
                    className="absolute inset-y-0 right-0 bg-slate-200/90 border-l border-blue-400"
                    style={{ width: `${padRightPx}px` }}
                  />
                  {rulerTicks.map((cm) => (
                    <div
                      key={cm}
                      className="absolute top-0 bottom-0 flex flex-col justify-between items-center"
                      style={{ left: `${cm * 10 * MM_TO_PX}px`, transform: 'translateX(-50%)' }}
                    >
                      <span className="leading-none pt-0.5">{cm > 0 && cm < pageDimsMm.widthMm / 10 ? cm : ''}</span>
                      <span className="w-px h-1.5 bg-slate-400" />
                    </div>
                  ))}
                </div>
              )}

              {/* The Editable Document Sheet */}
              <div
                className="relative shadow-xl rounded-xs border border-slate-300/90 overflow-hidden"
                style={{
                  width: `${pageWidthPx}px`,
                  minHeight: `${pageHeightPx}px`,
                  backgroundColor: settings.pageBg,
                }}
              >
                {/* Optional Watermark Overlay */}
                {settings.showWatermark && settings.watermarkText.trim() && (
                  <div className="pointer-events-none select-none absolute inset-0 flex items-center justify-center z-0 overflow-hidden">
                    <span
                      className="text-7xl font-black tracking-widest uppercase -rotate-35 whitespace-nowrap"
                      style={{ color: '#334155', opacity: settings.watermarkOpacity }}
                    >
                      {settings.watermarkText}
                    </span>
                  </div>
                )}

                {/* Visual Page-Break Guides */}
                {pageBreakLines.map((y, idx) => (
                  <div
                    key={y}
                    className="pointer-events-none select-none absolute left-0 right-0 z-20 flex items-center"
                    style={{ top: `${y}px` }}
                  >
                    <div className="flex-1 border-t border-dashed border-slate-400/80" />
                    <span className="px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-500 bg-white/90 border border-slate-300 rounded-full mx-2">
                      Page {idx + 2}
                    </span>
                    <div className="flex-1 border-t border-dashed border-slate-400/80" />
                  </div>
                ))}

                {/* Optional Header Strip */}
                {settings.showHeader && (
                  <div
                    className="relative z-10 text-center text-[11px] text-slate-500 border-b border-slate-200/80 truncate"
                    style={{
                      marginLeft: `${padLeftPx}px`,
                      marginRight: `${padRightPx}px`,
                      paddingTop: `${Math.max(12, Math.round(padTopPx * 0.35))}px`,
                      paddingBottom: '6px',
                    }}
                  >
                    {settings.headerText || 'Header (edit in Page Layout)'}
                  </div>
                )}

                {/* ContentEditable Surface */}
                <div
                  ref={editorRef}
                  contentEditable
                  suppressContentEditableWarning
                  spellCheck={settings.spellcheck}
                  onInput={syncEditorMetrics}
                  onClick={handleEditorClick}
                  onKeyDown={handleEditorKeyDown}
                  onPaste={handleEditorPaste}
                  onBlur={saveSelection}
                  className="docs-prose relative z-10 outline-none"
                  style={{
                    minHeight: `${pageHeightPx - (settings.showHeader ? 40 : 0) - (settings.showFooter || settings.showPageNumbers ? 40 : 0)}px`,
                    paddingTop: `${settings.showHeader ? 16 : padTopPx}px`,
                    paddingRight: `${padRightPx}px`,
                    paddingBottom: `${padBottomPx}px`,
                    paddingLeft: `${padLeftPx}px`,
                    fontFamily: settings.fontFamily,
                    fontSize: `${settings.fontSizePt}pt`,
                    lineHeight: settings.lineHeight,
                    color: '#111827',
                  }}
                />

                {/* Optional Footer / Page Number Bar */}
                {(settings.showFooter || settings.showPageNumbers) && (
                  <div
                    className="relative z-10 text-[11px] text-slate-500 border-t border-slate-200/80 flex items-center justify-between gap-2"
                    style={{
                      marginLeft: `${padLeftPx}px`,
                      marginRight: `${padRightPx}px`,
                      paddingTop: '6px',
                      paddingBottom: `${Math.max(12, Math.round(padBottomPx * 0.35))}px`,
                    }}
                  >
                    <span className="truncate">{settings.showFooter ? settings.footerText : ''}</span>
                    {settings.showPageNumbers && (
                      <span className="shrink-0 font-mono">
                        Page 1 of {estimatedPages}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* --------------------------- Status Bar ---------------------------- */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-t border-border bg-bg-secondary/60 text-[11px] text-text-muted">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            <strong className="text-text-primary">{stats.words.toLocaleString()}</strong> words
            {selectedWordCount > 0 && <span className="text-accent font-semibold"> ({selectedWordCount} selected)</span>}
          </span>
          <span className="hidden sm:inline">{stats.characters.toLocaleString()} chars</span>
          <span>~{estimatedPages} {estimatedPages === 1 ? 'page' : 'pages'}</span>
          <span className="hidden md:inline">{stats.readingTimeMin} min read</span>
          <button
            type="button"
            onClick={() => setModal('stats')}
            className="hidden lg:inline text-accent hover:underline font-semibold"
          >
            Readability: {stats.fleschScore}/100
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSettings((s) => ({ ...s, zoom: Math.max(0.5, Number((s.zoom - 0.1).toFixed(2))) }))}
            className="p-1 rounded hover:bg-surface"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={0.5}
            max={1.6}
            step={0.05}
            value={settings.zoom}
            onChange={(e) => setSettings((s) => ({ ...s, zoom: Number(e.target.value) }))}
            className="w-20 accent-accent"
            aria-label="Zoom level"
          />
          <button
            type="button"
            onClick={() => setSettings((s) => ({ ...s, zoom: Math.min(1.6, Number((s.zoom + 0.1).toFixed(2))) }))}
            className="p-1 rounded hover:bg-surface"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono font-bold text-text-primary w-10 text-right">
            {Math.round(settings.zoom * 100)}%
          </span>
        </div>
      </div>

      {/* ------------------------- Exporting Overlay ----------------------- */}
      {exporting && (
        <div className="fixed inset-0 z-[150] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-surface border border-border rounded-2xl p-5 w-full max-w-xs text-center shadow-2xl">
            <Loader2 className="w-7 h-7 animate-spin text-accent mx-auto mb-2.5" />
            <p className="font-bold text-sm text-text-primary mb-2">{exporting.label}</p>
            <div className="w-full h-2 rounded-full bg-bg-secondary overflow-hidden">
              <div
                className="h-full bg-accent transition-all duration-200"
                style={{ width: `${exporting.pct}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------ Modals ----------------------------- */}
      {modal === 'pageSetup' && (
        <PageSetupModal
          settings={settings}
          onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'templates' && (
        <TemplatesModal onSelect={handleApplyTemplate} onClose={() => setModal(null)} />
      )}
      {modal === 'image' && (
        <InsertImageModal
          onClose={() => setModal(null)}
          onInsert={({ src, alt, widthPct, align }) => {
            const margin =
              align === 'center' ? '8px auto' : align === 'right' ? '8px 0 8px auto' : '8px auto 8px 0';
            insertHtmlAtCursor(
              `<img src="${src}" alt="${alt.replace(/"/g, '&quot;')}" style="width:${widthPct}%;max-width:100%;height:auto;display:block;margin:${margin};" />`
            );
          }}
        />
      )}
      {modal === 'link' && (
        <InsertLinkModal
          initialText={linkInitialText}
          onClose={() => setModal(null)}
          onInsert={(text, url) => {
            const safeText = text.replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const safeUrl = url.replace(/"/g, '&quot;');
            insertHtmlAtCursor(
              `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;text-decoration:underline;">${safeText}</a>`
            );
          }}
        />
      )}
      {modal === 'symbols' && (
        <SymbolsModal
          onClose={() => setModal(null)}
          onInsert={(sym) => insertHtmlAtCursor(sym)}
        />
      )}
      {modal === 'signature' && (
        <SignaturePadModal
          onClose={() => setModal(null)}
          onInsert={(dataUrl) => {
            insertHtmlAtCursor(
              `<img src="${dataUrl}" alt="Signature" style="width:180px;max-width:45%;height:auto;display:block;margin:8px 0;" />`
            );
          }}
        />
      )}
      {modal === 'snapshots' && (
        <SnapshotsModal
          snapshots={snapshots}
          onSaveNew={handleSaveSnapshot}
          onRestore={handleRestoreSnapshot}
          onDelete={(id) => setSnapshots((prev) => prev.filter((s) => s.id !== id))}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'stats' && (
        <StatsModal stats={stats} estimatedPages={estimatedPages} onClose={() => setModal(null)} />
      )}
    </div>
  );
}

/* ----------------------------- Tiny Helpers ------------------------------ */

function ToolbarBtn({
  children,
  title,
  active,
  onClick,
}: {
  children: React.ReactNode;
  title: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`w-8 h-8 rounded-lg flex items-center justify-center border transition-colors ${
        active
          ? 'bg-accent text-white border-accent'
          : 'border-transparent hover:border-border hover:bg-bg-secondary text-text-primary'
      }`}
    >
      {children}
    </button>
  );
}

function ActionChip({
  icon: Icon,
  label,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="h-8 px-2.5 rounded-lg border border-border bg-bg-secondary/60 hover:border-accent font-semibold flex items-center gap-1.5"
    >
      <Icon className="w-3.5 h-3.5 text-accent" />
      <span>{label}</span>
    </button>
  );
}

function SmallBtn({
  children,
  onClick,
  danger,
}: {
  children: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`px-2 py-1 rounded border font-semibold transition-colors ${
        danger
          ? 'bg-surface border-red-200 text-red-600 hover:bg-red-50'
          : 'bg-surface border-border hover:border-accent'
      }`}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <span className="w-px h-5 bg-border mx-0.5 shrink-0" aria-hidden="true" />;
}
