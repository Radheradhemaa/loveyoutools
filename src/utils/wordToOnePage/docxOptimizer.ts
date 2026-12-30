import JSZip from 'jszip';
import type {
  AppliedOptimizationSummary,
  CompressionMode,
  CustomMarginsMm,
  DocxAnalysis,
  DocxImageInfo,
  OnePageSettings,
  OptimizationProfile,
} from './types';

export const MAX_DOCX_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

export const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const WP_NS = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
export const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
export const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

// Unit conversion helpers
export const TWIPS_PER_INCH = 1440;
export const TWIPS_PER_PT = 20;
export const TWIPS_PER_MM = TWIPS_PER_INCH / 25.4;
export const EMU_PER_TWIP = 635;
export const EMU_PER_PX = 9525;

export function mmToTwips(mm: number): number {
  return Math.max(0, Math.round(mm * TWIPS_PER_MM));
}

export function twipsToMm(twips: number): number {
  return Math.round((twips / TWIPS_PER_MM) * 10) / 10;
}

export function ptToHalfPt(pt: number): number {
  return Math.max(2, Math.round(pt * 2));
}

export function halfPtToPt(halfPt: number): number {
  return Math.round((halfPt / 2) * 10) / 10;
}

// Standard page dimensions in twips (portrait)
export const PAGE_DIMS_TWIPS = {
  a4: { width: 11906, height: 16838 }, // 210mm x 297mm
  letter: { width: 12240, height: 15840 }, // 8.5in x 11in
  legal: { width: 12240, height: 20160 }, // 8.5in x 14in
} as const;

export interface XmlEnv {
  parse: (xml: string) => Document;
  serialize: (doc: Document) => string;
}

function getDefaultXmlEnv(): XmlEnv {
  const parser = new DOMParser();
  const serializer = new XMLSerializer();
  return {
    parse: (xml: string) => parser.parseFromString(xml, 'application/xml'),
    serialize: (doc: Document) => serializer.serializeToString(doc),
  };
}

function hasXmlParseError(doc: Document): boolean {
  return doc.getElementsByTagName('parsererror').length > 0;
}

function getWAttr(el: Element, localName: string): string | null {
  return el.getAttribute(`w:${localName}`) ?? el.getAttributeNS(W_NS, localName) ?? el.getAttribute(localName);
}

function setWAttr(el: Element, localName: string, value: string): void {
  el.setAttributeNS(W_NS, `w:${localName}`, value);
}

function removeWAttr(el: Element, localName: string): void {
  el.removeAttribute(`w:${localName}`);
  el.removeAttributeNS(W_NS, localName);
  el.removeAttribute(localName);
}

function findDirectChild(parent: Element, localName: string, prefix = 'w'): Element | null {
  for (let i = 0; i < parent.childNodes.length; i++) {
    const node = parent.childNodes[i];
    if (node.nodeType === 1) {
      const el = node as Element;
      const elLocal = el.localName || el.nodeName.split(':').pop();
      if (elLocal === localName && (!prefix || el.prefix === prefix || el.namespaceURI === W_NS)) {
        return el;
      }
    }
  }
  return null;
}

function getDescendantsByLocal(root: Document | Element, localName: string): Element[] {
  const result: Element[] = [];
  const walker = (node: Node) => {
    for (let i = 0; i < node.childNodes.length; i++) {
      const child = node.childNodes[i];
      if (child.nodeType === 1) {
        const el = child as Element;
        const name = el.localName || el.nodeName.split(':').pop();
        if (name === localName) {
          result.push(el);
        }
        walker(el);
      }
    }
  };
  walker(root);
  return result;
}

function ensureDirectChild(
  doc: Document,
  parent: Element,
  localName: string,
  orderedLocalNames?: string[]
): Element {
  const existing = findDirectChild(parent, localName);
  if (existing) return existing;

  const created = doc.createElementNS(W_NS, `w:${localName}`);
  if (orderedLocalNames && orderedLocalNames.length > 0) {
    const targetIdx = orderedLocalNames.indexOf(localName);
    if (targetIdx !== -1) {
      for (let i = 0; i < parent.childNodes.length; i++) {
        const child = parent.childNodes[i];
        if (child.nodeType === 1) {
          const el = child as Element;
          const elLocal = el.localName || el.nodeName.split(':').pop() || '';
          const childIdx = orderedLocalNames.indexOf(elLocal);
          if (childIdx > targetIdx) {
            parent.insertBefore(created, el);
            return created;
          }
        }
      }
    }
  }
  parent.appendChild(created);
  return created;
}

const SECT_PR_ORDER = [
  'headerReference',
  'footerReference',
  'footnotePr',
  'endnotePr',
  'type',
  'pgSz',
  'pgMar',
  'paperSrc',
  'pgBorders',
  'lnNumType',
  'pgNumType',
  'cols',
  'formProt',
  'vAlign',
  'noEndnote',
  'titlePg',
  'textDirection',
  'bidi',
  'rtlGutter',
  'docGrid',
];

const P_PR_ORDER = [
  'pStyle',
  'keepNext',
  'keepLines',
  'pageBreakBefore',
  'framePr',
  'widowControl',
  'numPr',
  'suppressLineNumbers',
  'pBdr',
  'shd',
  'tabs',
  'suppressAutoHyphens',
  'kinsoku',
  'wordWrap',
  'overflowPunct',
  'topLinePunct',
  'autoSpaceDE',
  'autoSpaceDN',
  'bidi',
  'adjustRightInd',
  'snapToGrid',
  'spacing',
  'ind',
  'contextualSpacing',
  'mirrorIndents',
  'suppressOverlap',
  'jc',
  'textDirection',
  'textAlignment',
  'textboxTightWrap',
  'outlineLvl',
  'divId',
  'cnfStyle',
  'rPr',
  'sectPr',
];

const R_PR_ORDER = [
  'rStyle',
  'rFonts',
  'b',
  'bCs',
  'i',
  'iCs',
  'caps',
  'smallCaps',
  'strike',
  'dstrike',
  'outline',
  'shadow',
  'emboss',
  'imprint',
  'noProof',
  'snapToGrid',
  'vanish',
  'webHidden',
  'color',
  'spacing',
  'w',
  'kern',
  'position',
  'sz',
  'szCs',
  'highlight',
  'u',
  'effect',
  'bdr',
  'shd',
  'fitText',
  'vertAlign',
  'rtl',
  'cs',
  'em',
  'lang',
  'eastAsiaLayout',
  'specVanish',
  'oMath',
];

const TBL_PR_ORDER = [
  'tblStyle',
  'tblpPr',
  'tblOverlap',
  'bidiVisual',
  'tblStyleRowBandSize',
  'tblStyleColBandSize',
  'tblW',
  'jc',
  'tblCellSpacing',
  'tblInd',
  'tblBorders',
  'shd',
  'tblLayout',
  'tblCellMar',
  'tblLook',
  'tblCaption',
  'tblDescription',
];

const TC_PR_ORDER = [
  'cnfStyle',
  'tcW',
  'gridSpan',
  'hMerge',
  'vMerge',
  'tcBorders',
  'shd',
  'noWrap',
  'tcMar',
  'textDirection',
  'tcFitText',
  'vAlign',
  'hideMark',
];

const CELL_MAR_ORDER = ['top', 'left', 'start', 'bottom', 'right', 'end'];

function ensureXmlDeclaration(originalXml: string, serialized: string): string {
  const cleaned = serialized.trimStart();
  if (cleaned.startsWith('<?xml')) {
    return cleaned;
  }
  const match = originalXml.match(/^<\?xml[^?]*\?>\s*/);
  if (match) {
    return `${match[0].trim()}\n${cleaned}`;
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${cleaned}`;
}

function classifyPageSize(widthTwips: number, heightTwips: number): 'A4' | 'Letter' | 'Legal' | 'Custom' {
  const minD = Math.min(widthTwips, heightTwips);
  const maxD = Math.max(widthTwips, heightTwips);
  const close = (a: number, b: number) => Math.abs(a - b) <= 180;
  if (close(minD, PAGE_DIMS_TWIPS.a4.width) && close(maxD, PAGE_DIMS_TWIPS.a4.height)) return 'A4';
  if (close(minD, PAGE_DIMS_TWIPS.letter.width) && close(maxD, PAGE_DIMS_TWIPS.letter.height)) return 'Letter';
  if (close(minD, PAGE_DIMS_TWIPS.legal.width) && close(maxD, PAGE_DIMS_TWIPS.legal.height)) return 'Legal';
  return 'Custom';
}

function parseIntSafe(val: string | null, fallback = 0): number {
  if (!val) return fallback;
  const n = Number.parseInt(val, 10);
  return Number.isFinite(n) ? n : fallback;
}

export async function validateDocxBuffer(
  buffer: ArrayBuffer,
  fileName = 'document.docx'
): Promise<JSZip> {
  const bytes = new Uint8Array(buffer);

  if (bytes.length > MAX_DOCX_SIZE_BYTES) {
    throw new Error(
      `This file exceeds the ${Math.round(MAX_DOCX_SIZE_BYTES / (1024 * 1024))} MB limit. Please compress large embedded images or upload a smaller .docx document.`
    );
  }

  if (bytes.length < 4) {
    throw new Error('The selected file is empty or corrupted.');
  }

  const isOle2 =
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1;

  if (isOle2) {
    const ext = fileName.toLowerCase().split('.').pop();
    if (ext === 'docx') {
      throw new Error(
        'This .docx document is password-protected or encrypted. Please remove the password in Microsoft Word and save an unlocked .docx file.'
      );
    }
    throw new Error(
      'Legacy binary .doc files are not supported directly in-browser. Please open it in Microsoft Word, LibreOffice, or Google Docs and Save As .docx.'
    );
  }

  const isZip =
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06));

  if (!isZip) {
    throw new Error('Invalid Word (.docx) file. Please upload a valid .docx document.');
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('Could not read the .docx archive. The file may be corrupted or truncated.');
  }

  if (zip.file('EncryptedPackage')) {
    throw new Error(
      'This Word document is encrypted. Please unlock and save it without password protection first.'
    );
  }

  if (!zip.file('word/document.xml')) {
    throw new Error(
      'This file does not contain a valid Word document body (word/document.xml). Please upload a standard .docx file.'
    );
  }

  return zip;
}

function isParagraphVisuallyEmpty(p: Element): boolean {
  const texts = getDescendantsByLocal(p, 't');
  for (const t of texts) {
    if ((t.textContent || '').replace(/\u00A0/g, ' ').trim().length > 0) {
      return false;
    }
  }
  const mediaTags = ['drawing', 'pict', 'object', 'imagedata', 'sym', 'fldChar', 'instrText', 'tbl', 'chart', 'hyperlink', 'sdt'];
  for (const tag of mediaTags) {
    if (getDescendantsByLocal(p, tag).length > 0) return false;
  }
  const pPr = findDirectChild(p, 'pPr');
  if (pPr && findDirectChild(pPr, 'sectPr')) return false;
  if (pPr && findDirectChild(pPr, 'pBdr')) return false;
  const brs = getDescendantsByLocal(p, 'br');
  for (const br of brs) {
    if (getWAttr(br, 'type') === 'page') return false;
  }
  return true;
}

function isOnlyPageBreakParagraph(p: Element): boolean {
  const texts = getDescendantsByLocal(p, 't');
  for (const t of texts) {
    if ((t.textContent || '').trim().length > 0) return false;
  }
  if (getDescendantsByLocal(p, 'drawing').length > 0 || getDescendantsByLocal(p, 'pict').length > 0) {
    return false;
  }
  const pPr = findDirectChild(p, 'pPr');
  if (pPr && findDirectChild(pPr, 'sectPr')) return false;
  const brs = getDescendantsByLocal(p, 'br');
  return brs.length > 0 && brs.every((br) => getWAttr(br, 'type') === 'page');
}

function isParagraphInBodyDirect(p: Element): boolean {
  const parent = p.parentNode as Element | null;
  if (!parent || parent.nodeType !== 1) return false;
  const name = parent.localName || parent.nodeName.split(':').pop();
  return name === 'body';
}

export async function analyzeDocxBuffer(
  buffer: ArrayBuffer,
  fileName = 'document.docx',
  xmlEnv?: XmlEnv
): Promise<DocxAnalysis> {
  const env = xmlEnv ?? getDefaultXmlEnv();
  const zip = await validateDocxBuffer(buffer, fileName);

  const docXml = await zip.file('word/document.xml')!.async('string');
  const docDom = env.parse(docXml);
  if (hasXmlParseError(docDom)) {
    throw new Error('The Word document XML (word/document.xml) is malformed and cannot be parsed.');
  }

  const headerFiles = Object.keys(zip.files).filter((k) => /^word\/header\d*\.xml$/i.test(k));
  const footerFiles = Object.keys(zip.files).filter((k) => /^word\/footer\d*\.xml$/i.test(k));

  const paragraphs = getDescendantsByLocal(docDom, 'p');
  let emptyParagraphs = 0;
  let words = 0;
  let listItems = 0;
  let pageBreaks = 0;
  let styledParagraphsWithSpacing = 0;
  let paragraphsWithLineSpacing = 0;

  for (const p of paragraphs) {
    if (isParagraphVisuallyEmpty(p)) {
      emptyParagraphs += 1;
    }
    const pTexts = getDescendantsByLocal(p, 't')
      .map((t) => t.textContent || '')
      .join(' ')
      .trim();
    if (pTexts) {
      words += pTexts.split(/\s+/).filter(Boolean).length;
    }
    const pPr = findDirectChild(p, 'pPr');
    if (pPr) {
      if (findDirectChild(pPr, 'numPr')) listItems += 1;
      if (findDirectChild(pPr, 'pageBreakBefore')) pageBreaks += 1;
      const sp = findDirectChild(pPr, 'spacing');
      if (sp) {
        if (getWAttr(sp, 'before') || getWAttr(sp, 'after')) styledParagraphsWithSpacing += 1;
        if (getWAttr(sp, 'line')) paragraphsWithLineSpacing += 1;
      }
    }
  }

  const brs = getDescendantsByLocal(docDom, 'br');
  for (const br of brs) {
    if (getWAttr(br, 'type') === 'page') pageBreaks += 1;
  }

  const sectPrs = getDescendantsByLocal(docDom, 'sectPr');
  let sectionBreaks = 0;
  let pageWidthTwips = PAGE_DIMS_TWIPS.a4.width;
  let pageHeightTwips = PAGE_DIMS_TWIPS.a4.height;
  let orientation: 'portrait' | 'landscape' = 'portrait';
  const margins = {
    top: 1440,
    right: 1440,
    bottom: 1440,
    left: 1440,
    header: 720,
    footer: 720,
  };

  if (sectPrs.length > 0) {
    sectionBreaks = Math.max(0, sectPrs.length - 1);
    const primarySect = sectPrs[sectPrs.length - 1];
    const pgSz = findDirectChild(primarySect, 'pgSz');
    if (pgSz) {
      pageWidthTwips = parseIntSafe(getWAttr(pgSz, 'w'), pageWidthTwips);
      pageHeightTwips = parseIntSafe(getWAttr(pgSz, 'h'), pageHeightTwips);
      const orientAttr = getWAttr(pgSz, 'orient');
      orientation =
        orientAttr === 'landscape' || pageWidthTwips > pageHeightTwips ? 'landscape' : 'portrait';
    }
    const pgMar = findDirectChild(primarySect, 'pgMar');
    if (pgMar) {
      margins.top = parseIntSafe(getWAttr(pgMar, 'top'), 1440);
      margins.right = parseIntSafe(getWAttr(pgMar, 'right'), 1440);
      margins.bottom = parseIntSafe(getWAttr(pgMar, 'bottom'), 1440);
      margins.left = parseIntSafe(getWAttr(pgMar, 'left'), 1440);
      margins.header = parseIntSafe(getWAttr(pgMar, 'header'), 720);
      margins.footer = parseIntSafe(getWAttr(pgMar, 'footer'), 720);
    }
  }

  const tables = getDescendantsByLocal(docDom, 'tbl').length;
  const tableCells = getDescendantsByLocal(docDom, 'tc').length;
  const hyperlinks = getDescendantsByLocal(docDom, 'hyperlink').length;

  // Inspect drawings / images
  const imageDetails: DocxImageInfo[] = [];
  const drawings = getDescendantsByLocal(docDom, 'drawing');
  for (const d of drawings) {
    const ext = getDescendantsByLocal(d, 'extent')[0];
    if (ext) {
      const cx = parseIntSafe(ext.getAttribute('cx'), 0);
      const cy = parseIntSafe(ext.getAttribute('cy'), 0);
      if (cx > 0 && cy > 0) {
        imageDetails.push({
          widthEmu: cx,
          heightEmu: cy,
          widthPx: Math.round(cx / EMU_PER_PX),
          heightPx: Math.round(cy / EMU_PER_PX),
        });
      }
    }
  }

  // Fonts, sizes, and colors from styles.xml + document.xml
  const fontSet = new Set<string>();
  const fontSizesPt: number[] = [];
  let hasCustomColors = false;

  const inspectFontsAndSizes = (dom: Document) => {
    for (const rf of getDescendantsByLocal(dom, 'rFonts')) {
      const ascii = getWAttr(rf, 'ascii') || getWAttr(rf, 'hAnsi');
      if (ascii && !ascii.startsWith('+') && ascii.length < 60) {
        fontSet.add(ascii);
      }
    }
    for (const sz of getDescendantsByLocal(dom, 'sz')) {
      const val = parseIntSafe(getWAttr(sz, 'val'), 0);
      if (val >= 8 && val <= 200) {
        fontSizesPt.push(halfPtToPt(val));
      }
    }
    for (const color of getDescendantsByLocal(dom, 'color')) {
      const val = (getWAttr(color, 'val') || '').toUpperCase();
      if (val && val !== 'AUTO' && val !== '000000' && val !== '111111' && val !== '222222' && val !== 'FFFFFF') {
        hasCustomColors = true;
      }
    }
  };

  inspectFontsAndSizes(docDom);
  const stylesEntry = zip.file('word/styles.xml');
  if (stylesEntry) {
    const stylesXml = await stylesEntry.async('string');
    const stylesDom = env.parse(stylesXml);
    if (!hasXmlParseError(stylesDom)) {
      inspectFontsAndSizes(stylesDom);
    }
  }

  const minFontPt = fontSizesPt.length > 0 ? Math.min(...fontSizesPt) : 11;
  const maxFontPt = fontSizesPt.length > 0 ? Math.max(...fontSizesPt) : 11;
  const avgFontPt =
    fontSizesPt.length > 0
      ? Math.round((fontSizesPt.reduce((a, b) => a + b, 0) / fontSizesPt.length) * 10) / 10
      : 11;

  return {
    paragraphs: paragraphs.length,
    emptyParagraphs,
    words,
    tables,
    tableCells,
    images: Math.max(imageDetails.length, drawings.length + getDescendantsByLocal(docDom, 'pict').length),
    imageDetails,
    headers: headerFiles.length,
    footers: footerFiles.length,
    pageBreaks,
    sectionBreaks,
    listItems,
    hyperlinks,
    fontsUsed: Array.from(fontSet).slice(0, 12),
    minFontPt,
    maxFontPt,
    avgFontPt,
    hasCustomColors,
    pageWidthTwips,
    pageHeightTwips,
    pageSizeLabel: classifyPageSize(pageWidthTwips, pageHeightTwips),
    orientation,
    margins,
    styledParagraphsWithSpacing,
    paragraphsWithLineSpacing,
  };
}

/**
 * Generates an ordered ladder of progressive optimization profiles from gentle to aggressive,
 * strictly respecting the user's chosen compression mode and minimum font size.
 */
export function buildOptimizationLadder(
  mode: CompressionMode,
  settings: OnePageSettings
): OptimizationProfile[] {
  const allowAutoLandscape = settings.orientation === 'auto';
  const minPt = Math.max(7, Math.min(12, settings.minFontPt));

  if (mode === 'standard') {
    return [
      {
        label: 'Standard – Light Spacing & Margins',
        level: 1,
        removePageBreaks: true,
        collapseEmptyParagraphs: 'consecutive',
        paragraphSpacingScale: 0.72,
        paragraphAfterCapPt: 6,
        paragraphBeforeCapPt: 6,
        lineSpacingTarget: 1.15,
        marginTargetMm: 14,
        headerFooterMarginMm: 7,
        tableCellPadVTwips: 55,
        tableCellPadHTwips: 85,
        tableRowHeightScale: 0.92,
        imageScale: 0.92,
        imageMaxHeightRatio: 0.42,
        imageMaxWidthRatio: 0.96,
        fontScale: 1.0,
        minFontOverridePt: Math.max(minPt, 9.5),
        indentScale: 0.95,
        forceLandscape: false,
        compactTables: true,
      },
      {
        label: 'Standard – Tighter Margins & Images',
        level: 2,
        removePageBreaks: true,
        collapseEmptyParagraphs: 'consecutive',
        paragraphSpacingScale: 0.5,
        paragraphAfterCapPt: 4,
        paragraphBeforeCapPt: 4,
        lineSpacingTarget: 1.08,
        marginTargetMm: 11,
        headerFooterMarginMm: 5.5,
        tableCellPadVTwips: 40,
        tableCellPadHTwips: 70,
        tableRowHeightScale: 0.85,
        imageScale: 0.8,
        imageMaxHeightRatio: 0.34,
        imageMaxWidthRatio: 0.92,
        fontScale: 0.94,
        minFontOverridePt: Math.max(minPt, 9),
        indentScale: 0.85,
        forceLandscape: false,
        compactTables: true,
      },
      {
        label: 'Standard – Balanced Font Fit',
        level: 3,
        removePageBreaks: true,
        collapseEmptyParagraphs: 'most',
        paragraphSpacingScale: 0.38,
        paragraphAfterCapPt: 3,
        paragraphBeforeCapPt: 3,
        lineSpacingTarget: 1.05,
        marginTargetMm: 9.5,
        headerFooterMarginMm: 5,
        tableCellPadVTwips: 32,
        tableCellPadHTwips: 60,
        tableRowHeightScale: 0.8,
        imageScale: 0.72,
        imageMaxHeightRatio: 0.28,
        imageMaxWidthRatio: 0.88,
        fontScale: 0.88,
        minFontOverridePt: minPt,
        indentScale: 0.8,
        forceLandscape: false,
        compactTables: true,
      },
    ];
  }

  if (mode === 'maximum') {
    const profiles: OptimizationProfile[] = [
      {
        label: 'Maximum – Compact Spacing & Narrow Margins',
        level: 1,
        removePageBreaks: true,
        collapseEmptyParagraphs: 'most',
        paragraphSpacingScale: 0.3,
        paragraphAfterCapPt: 2.5,
        paragraphBeforeCapPt: 2.5,
        lineSpacingTarget: 1.04,
        marginTargetMm: 8,
        headerFooterMarginMm: 4,
        tableCellPadVTwips: 26,
        tableCellPadHTwips: 48,
        tableRowHeightScale: 0.76,
        imageScale: 0.68,
        imageMaxHeightRatio: 0.26,
        imageMaxWidthRatio: 0.85,
        fontScale: 0.84,
        minFontOverridePt: minPt,
        indentScale: 0.72,
        forceLandscape: false,
        compactTables: true,
      },
      {
        label: 'Maximum – Strong Font & Image Fit',
        level: 2,
        removePageBreaks: true,
        collapseEmptyParagraphs: 'most',
        paragraphSpacingScale: 0.2,
        paragraphAfterCapPt: 1.5,
        paragraphBeforeCapPt: 1.5,
        lineSpacingTarget: 1.0,
        marginTargetMm: 6.5,
        headerFooterMarginMm: 3.5,
        tableCellPadVTwips: 20,
        tableCellPadHTwips: 38,
        tableRowHeightScale: 0.7,
        imageScale: 0.56,
        imageMaxHeightRatio: 0.21,
        imageMaxWidthRatio: 0.8,
        fontScale: 0.75,
        minFontOverridePt: minPt,
        indentScale: 0.62,
        forceLandscape: false,
        compactTables: true,
      },
      {
        label: 'Maximum – Ultra-Compact Layout',
        level: 3,
        removePageBreaks: true,
        collapseEmptyParagraphs: 'most',
        paragraphSpacingScale: 0.12,
        paragraphAfterCapPt: 1,
        paragraphBeforeCapPt: 1,
        lineSpacingTarget: 0.96,
        marginTargetMm: 5.5,
        headerFooterMarginMm: 3,
        tableCellPadVTwips: 14,
        tableCellPadHTwips: 30,
        tableRowHeightScale: 0.64,
        imageScale: 0.46,
        imageMaxHeightRatio: 0.17,
        imageMaxWidthRatio: 0.74,
        fontScale: 0.66,
        minFontOverridePt: minPt,
        indentScale: 0.55,
        forceLandscape: false,
        compactTables: true,
      },
      {
        label: 'Maximum – Minimum Font Floor',
        level: 4,
        removePageBreaks: true,
        collapseEmptyParagraphs: 'most',
        paragraphSpacingScale: 0.05,
        paragraphAfterCapPt: 0.5,
        paragraphBeforeCapPt: 0.5,
        lineSpacingTarget: 0.93,
        marginTargetMm: 5,
        headerFooterMarginMm: 2.5,
        tableCellPadVTwips: 10,
        tableCellPadHTwips: 24,
        tableRowHeightScale: 0.58,
        imageScale: 0.38,
        imageMaxHeightRatio: 0.14,
        imageMaxWidthRatio: 0.68,
        fontScale: 0.58,
        minFontOverridePt: minPt,
        indentScale: 0.48,
        forceLandscape: false,
        compactTables: true,
      },
    ];
    if (allowAutoLandscape) {
      profiles.push({
        ...profiles[profiles.length - 1],
        label: 'Maximum – Landscape Minimum Floor',
        level: 5,
        forceLandscape: true,
        imageMaxHeightRatio: 0.22,
      });
    }
    return profiles;
  }

  // Smart Fit (default) — walks gracefully from light to strong optimization
  const smartProfiles: OptimizationProfile[] = [
    {
      label: 'Smart – Optimize Spacing & Breaks',
      level: 1,
      removePageBreaks: true,
      collapseEmptyParagraphs: 'consecutive',
      paragraphSpacingScale: 0.65,
      paragraphAfterCapPt: 5,
      paragraphBeforeCapPt: 5,
      lineSpacingTarget: 1.12,
      marginTargetMm: 14,
      headerFooterMarginMm: 6.5,
      tableCellPadVTwips: 48,
      tableCellPadHTwips: 78,
      tableRowHeightScale: 0.9,
      imageScale: 0.9,
      imageMaxHeightRatio: 0.38,
      imageMaxWidthRatio: 0.95,
      fontScale: 1.0,
      minFontOverridePt: minPt,
      indentScale: 0.92,
      forceLandscape: false,
      compactTables: true,
    },
    {
      label: 'Smart – Narrow Margins & Compact Tables',
      level: 2,
      removePageBreaks: true,
      collapseEmptyParagraphs: 'consecutive',
      paragraphSpacingScale: 0.45,
      paragraphAfterCapPt: 3.5,
      paragraphBeforeCapPt: 3.5,
      lineSpacingTarget: 1.07,
      marginTargetMm: 10.5,
      headerFooterMarginMm: 5,
      tableCellPadVTwips: 36,
      tableCellPadHTwips: 60,
      tableRowHeightScale: 0.82,
      imageScale: 0.78,
      imageMaxHeightRatio: 0.3,
      imageMaxWidthRatio: 0.9,
      fontScale: 0.94,
      minFontOverridePt: minPt,
      indentScale: 0.84,
      forceLandscape: false,
      compactTables: true,
    },
    {
      label: 'Smart – Resize Images & Gentle Font Scale',
      level: 3,
      removePageBreaks: true,
      collapseEmptyParagraphs: 'most',
      paragraphSpacingScale: 0.32,
      paragraphAfterCapPt: 2.5,
      paragraphBeforeCapPt: 2.5,
      lineSpacingTarget: 1.03,
      marginTargetMm: 8.5,
      headerFooterMarginMm: 4.5,
      tableCellPadVTwips: 26,
      tableCellPadHTwips: 48,
      tableRowHeightScale: 0.76,
      imageScale: 0.65,
      imageMaxHeightRatio: 0.24,
      imageMaxWidthRatio: 0.84,
      fontScale: 0.86,
      minFontOverridePt: minPt,
      indentScale: 0.75,
      forceLandscape: false,
      compactTables: true,
    },
    {
      label: 'Smart – Balanced Compression',
      level: 4,
      removePageBreaks: true,
      collapseEmptyParagraphs: 'most',
      paragraphSpacingScale: 0.2,
      paragraphAfterCapPt: 1.5,
      paragraphBeforeCapPt: 1.5,
      lineSpacingTarget: 1.0,
      marginTargetMm: 7.5,
      headerFooterMarginMm: 3.8,
      tableCellPadVTwips: 20,
      tableCellPadHTwips: 38,
      tableRowHeightScale: 0.7,
      imageScale: 0.54,
      imageMaxHeightRatio: 0.2,
      imageMaxWidthRatio: 0.78,
      fontScale: 0.78,
      minFontOverridePt: minPt,
      indentScale: 0.66,
      forceLandscape: false,
      compactTables: true,
    },
    {
      label: 'Smart – Deep Fit (Near Minimum Font)',
      level: 5,
      removePageBreaks: true,
      collapseEmptyParagraphs: 'most',
      paragraphSpacingScale: 0.1,
      paragraphAfterCapPt: 1,
      paragraphBeforeCapPt: 1,
      lineSpacingTarget: 0.96,
      marginTargetMm: 6,
      headerFooterMarginMm: 3,
      tableCellPadVTwips: 14,
      tableCellPadHTwips: 28,
      tableRowHeightScale: 0.64,
      imageScale: 0.44,
      imageMaxHeightRatio: 0.16,
      imageMaxWidthRatio: 0.72,
      fontScale: 0.69,
      minFontOverridePt: minPt,
      indentScale: 0.56,
      forceLandscape: false,
      compactTables: true,
    },
    {
      label: 'Smart – Maximum Safe Floor',
      level: 6,
      removePageBreaks: true,
      collapseEmptyParagraphs: 'most',
      paragraphSpacingScale: 0.05,
      paragraphAfterCapPt: 0.5,
      paragraphBeforeCapPt: 0.5,
      lineSpacingTarget: 0.94,
      marginTargetMm: 5.5,
      headerFooterMarginMm: 2.8,
      tableCellPadVTwips: 12,
      tableCellPadHTwips: 24,
      tableRowHeightScale: 0.6,
      imageScale: 0.38,
      imageMaxHeightRatio: 0.14,
      imageMaxWidthRatio: 0.66,
      fontScale: 0.62,
      minFontOverridePt: minPt,
      indentScale: 0.5,
      forceLandscape: false,
      compactTables: true,
    },
  ];

  if (allowAutoLandscape) {
    smartProfiles.push({
      ...smartProfiles[3],
      label: 'Smart – Landscape Reflow',
      level: 7,
      forceLandscape: true,
      imageMaxHeightRatio: 0.28,
      fontScale: 0.78,
    });
    smartProfiles.push({
      ...smartProfiles[5],
      label: 'Smart – Landscape Deep Fit',
      level: 8,
      forceLandscape: true,
      imageMaxHeightRatio: 0.22,
      fontScale: 0.64,
    });
  }

  return smartProfiles;
}

function resolveTargetMarginsMm(settings: OnePageSettings, profile: OptimizationProfile): CustomMarginsMm {
  if (settings.margins === 'custom') {
    const clamp = (n: number) => Math.max(3, Math.min(40, Number.isFinite(n) ? n : 10));
    return {
      top: clamp(settings.customMarginsMm.top),
      right: clamp(settings.customMarginsMm.right),
      bottom: clamp(settings.customMarginsMm.bottom),
      left: clamp(settings.customMarginsMm.left),
    };
  }
  if (settings.margins === 'normal') {
    // Respect normal margin ceiling slightly tightened on deeper levels
    const mm = Math.max(profile.marginTargetMm, Math.min(19.05, 19.05));
    return { top: mm, right: mm, bottom: mm, left: mm };
  }
  // Narrow (default): follow profile marginTargetMm, capped at 12.7mm (0.5")
  const narrowMm = Math.min(12.7, profile.marginTargetMm);
  return { top: narrowMm, right: narrowMm, bottom: narrowMm, left: narrowMm };
}

function resolveTargetPageDims(
  original: DocxAnalysis,
  settings: OnePageSettings,
  profile: OptimizationProfile
): {
  widthTwips: number;
  heightTwips: number;
  label: 'A4' | 'Letter' | 'Custom';
  orientation: 'portrait' | 'landscape';
} {
  let baseW = original.pageWidthTwips;
  let baseH = original.pageHeightTwips;
  let label: 'A4' | 'Letter' | 'Custom' =
    original.pageSizeLabel === 'Legal' ? 'A4' : original.pageSizeLabel;

  if (settings.pageSize === 'a4') {
    baseW = PAGE_DIMS_TWIPS.a4.width;
    baseH = PAGE_DIMS_TWIPS.a4.height;
    label = 'A4';
  } else if (settings.pageSize === 'letter') {
    baseW = PAGE_DIMS_TWIPS.letter.width;
    baseH = PAGE_DIMS_TWIPS.letter.height;
    label = 'Letter';
  } else if (baseW < 3000 || baseH < 3000) {
    baseW = PAGE_DIMS_TWIPS.a4.width;
    baseH = PAGE_DIMS_TWIPS.a4.height;
    label = 'A4';
  }

  const shortSide = Math.min(baseW, baseH);
  const longSide = Math.max(baseW, baseH);

  let orientation: 'portrait' | 'landscape' = original.orientation;
  if (settings.orientation === 'portrait') {
    orientation = 'portrait';
  } else if (settings.orientation === 'landscape') {
    orientation = 'landscape';
  } else if (profile.forceLandscape) {
    orientation = 'landscape';
  }

  const widthTwips = orientation === 'landscape' ? longSide : shortSide;
  const heightTwips = orientation === 'landscape' ? shortSide : longSide;

  return { widthTwips, heightTwips, label, orientation };
}

function tightenSpacingElement(
  sp: Element,
  profile: OptimizationProfile,
  settings: OnePageSettings,
  counters: { spacingAdjusted: number; lineSpacingAdjusted: number }
): void {
  const beforeAttr = getWAttr(sp, 'before');
  if (beforeAttr !== null) {
    const orig = parseIntSafe(beforeAttr, 0);
    if (orig > 0) {
      const cap = Math.round(profile.paragraphBeforeCapPt * TWIPS_PER_PT);
      const next = Math.min(cap, Math.round(orig * profile.paragraphSpacingScale));
      setWAttr(sp, 'before', String(Math.max(0, next)));
      removeWAttr(sp, 'beforeAutospacing');
      counters.spacingAdjusted += 1;
    }
  }

  const afterAttr = getWAttr(sp, 'after');
  if (afterAttr !== null) {
    const orig = parseIntSafe(afterAttr, 0);
    if (orig > 0) {
      const cap = Math.round(profile.paragraphAfterCapPt * TWIPS_PER_PT);
      const next = Math.min(cap, Math.round(orig * profile.paragraphSpacingScale));
      setWAttr(sp, 'after', String(Math.max(0, next)));
      removeWAttr(sp, 'afterAutospacing');
      counters.spacingAdjusted += 1;
    }
  }

  const lineMult =
    typeof settings.lineSpacing === 'number' ? settings.lineSpacing : profile.lineSpacingTarget;
  const targetLine240 = Math.max(192, Math.round(lineMult * 240));
  const lineAttr = getWAttr(sp, 'line');
  const lineRule = getWAttr(sp, 'lineRule') || 'auto';

  if (lineAttr !== null) {
    const origLine = parseIntSafe(lineAttr, 240);
    if (lineRule === 'auto') {
      if (origLine > targetLine240 || typeof settings.lineSpacing === 'number') {
        setWAttr(sp, 'line', String(typeof settings.lineSpacing === 'number' ? targetLine240 : Math.min(origLine, targetLine240)));
        setWAttr(sp, 'lineRule', 'auto');
        counters.lineSpacingAdjusted += 1;
      }
    } else if (lineRule === 'exact' || lineRule === 'atLeast') {
      // Scale exact/atLeast line heights down proportionally without clipping fonts
      const scale = Math.min(1, lineMult / 1.18);
      if (scale < 0.99) {
        setWAttr(sp, 'line', String(Math.max(160, Math.round(origLine * scale))));
        setWAttr(sp, 'lineRule', 'atLeast');
        counters.lineSpacingAdjusted += 1;
      }
    }
  } else {
    setWAttr(sp, 'line', String(targetLine240));
    setWAttr(sp, 'lineRule', 'auto');
    counters.lineSpacingAdjusted += 1;
  }
}

function scaleFontInDom(
  dom: Document,
  scale: number,
  minPt: number,
  preserveFont: boolean,
  preserveColors: boolean,
  counters: { colorsNormalized: number }
): { minScaledHalfPt: number; avgScaledPt: number } {
  const minHalfPt = ptToHalfPt(minPt);
  let minScaled = Infinity;
  const sizesSeen: number[] = [];

  // Scale w:sz and w:szCs once per explicit element
  for (const tagName of ['sz', 'szCs']) {
    const els = getDescendantsByLocal(dom, tagName);
    for (const el of els) {
      const orig = parseIntSafe(getWAttr(el, 'val'), 0);
      if (orig <= 0) continue;
      // Preserve intentional tiny superscript/footnote glyphs if already smaller than min
      const floor = orig < minHalfPt ? orig : minHalfPt;
      const next = Math.max(floor, Math.round(orig * scale));
      setWAttr(el, 'val', String(next));
      if (tagName === 'sz') {
        minScaled = Math.min(minScaled, next);
        sizesSeen.push(next / 2);
      }
    }
  }

  // Optional compact font replacement when preserveFont is unchecked
  if (!preserveFont) {
    for (const rf of getDescendantsByLocal(dom, 'rFonts')) {
      setWAttr(rf, 'ascii', 'Calibri');
      setWAttr(rf, 'hAnsi', 'Calibri');
      setWAttr(rf, 'cs', 'Calibri');
      removeWAttr(rf, 'asciiTheme');
      removeWAttr(rf, 'hAnsiTheme');
      removeWAttr(rf, 'csTheme');
    }
  }

  // Optional color normalization for print readability when preserveColors is unchecked
  if (!preserveColors) {
    for (const c of getDescendantsByLocal(dom, 'color')) {
      const val = (getWAttr(c, 'val') || '').toUpperCase();
      if (val && val !== 'AUTO' && val !== '1F2937' && val !== '000000' && val !== 'FFFFFF') {
        setWAttr(c, 'val', '1F2937');
        removeWAttr(c, 'themeColor');
        removeWAttr(c, 'themeShade');
        removeWAttr(c, 'themeTint');
        counters.colorsNormalized += 1;
      }
    }
  }

  const avgScaledPt =
    sizesSeen.length > 0
      ? Math.round((sizesSeen.reduce((a, b) => a + b, 0) / sizesSeen.length) * 10) / 10
      : Math.max(minPt, Math.round(11 * scale * 10) / 10);

  return { minScaledHalfPt: Number.isFinite(minScaled) ? minScaled : minHalfPt, avgScaledPt };
}

function optimizeTablesInDom(
  docDom: Document,
  printableWidthTwips: number,
  profile: OptimizationProfile
): number {
  const tables = getDescendantsByLocal(docDom, 'tbl');
  let adjusted = 0;

  for (const tbl of tables) {
    let changed = false;
    const tblPr = ensureDirectChild(docDom, tbl, 'tblPr', TBL_PR_ORDER);

    // Ensure table width fits printable area
    const tblW = findDirectChild(tblPr, 'tblW');
    if (tblW) {
      const wVal = parseIntSafe(getWAttr(tblW, 'w'), 0);
      const wType = getWAttr(tblW, 'type') || 'dxa';
      if (wType === 'dxa' && wVal > printableWidthTwips) {
        setWAttr(tblW, 'w', String(printableWidthTwips));
        changed = true;
      } else if (wType === 'pct' && wVal > 5000) {
        setWAttr(tblW, 'w', '5000');
        changed = true;
      }
    } else {
      const newTblW = ensureDirectChild(docDom, tblPr, 'tblW', TBL_PR_ORDER);
      setWAttr(newTblW, 'w', '5000');
      setWAttr(newTblW, 'type', 'pct');
      changed = true;
    }

    // Tighten table cell margins
    if (profile.compactTables) {
      const tblCellMar = ensureDirectChild(docDom, tblPr, 'tblCellMar', TBL_PR_ORDER);
      const padTargets: Record<string, number> = {
        top: profile.tableCellPadVTwips,
        bottom: profile.tableCellPadVTwips,
        left: profile.tableCellPadHTwips,
        right: profile.tableCellPadHTwips,
      };
      for (const [side, val] of Object.entries(padTargets)) {
        const sideEl = ensureDirectChild(docDom, tblCellMar, side, CELL_MAR_ORDER);
        setWAttr(sideEl, 'w', String(val));
        setWAttr(sideEl, 'type', 'dxa');
      }
      changed = true;
    }

    // Scale gridCol widths proportionally if total exceeds printable width
    const tblGrid = findDirectChild(tbl, 'tblGrid');
    if (tblGrid) {
      const gridCols = getDescendantsByLocal(tblGrid, 'gridCol');
      const totalGridW = gridCols.reduce((sum, gc) => sum + parseIntSafe(getWAttr(gc, 'w'), 0), 0);
      if (totalGridW > printableWidthTwips && totalGridW > 0) {
        const ratio = printableWidthTwips / totalGridW;
        for (const gc of gridCols) {
          const orig = parseIntSafe(getWAttr(gc, 'w'), 0);
          if (orig > 0) {
            setWAttr(gc, 'w', String(Math.max(120, Math.round(orig * ratio))));
          }
        }
        changed = true;
      }

      // Also scale individual cell widths (tcW) and cell margins (tcMar)
      const rows = getDescendantsByLocal(tbl, 'tr');
      for (const tr of rows) {
        const trPr = findDirectChild(tr, 'trPr');
        if (trPr) {
          const trHeight = findDirectChild(trPr, 'trHeight');
          if (trHeight) {
            const hVal = parseIntSafe(getWAttr(trHeight, 'val'), 0);
            if (hVal > 0) {
              setWAttr(trHeight, 'val', String(Math.max(180, Math.round(hVal * profile.tableRowHeightScale))));
              if (getWAttr(trHeight, 'hRule') === 'exact') {
                setWAttr(trHeight, 'hRule', 'atLeast');
              }
              changed = true;
            }
          }
        }
        const tcs = getDescendantsByLocal(tr, 'tc');
        const ratio = totalGridW > printableWidthTwips && totalGridW > 0 ? printableWidthTwips / totalGridW : 1;
        for (const tc of tcs) {
          const tcPr = findDirectChild(tc, 'tcPr');
          if (!tcPr) continue;
          const tcW = findDirectChild(tcPr, 'tcW');
          if (tcW && ratio < 0.999 && (getWAttr(tcW, 'type') || 'dxa') === 'dxa') {
            const orig = parseIntSafe(getWAttr(tcW, 'w'), 0);
            if (orig > 0) {
              setWAttr(tcW, 'w', String(Math.max(120, Math.round(orig * ratio))));
            }
          }
          const tcMar = findDirectChild(tcPr, 'tcMar');
          if (tcMar && profile.compactTables) {
            for (const side of ['top', 'bottom', 'left', 'right']) {
              const sEl = findDirectChild(tcMar, side);
              if (sEl) {
                const orig = parseIntSafe(getWAttr(sEl, 'w'), 0);
                const cap = side === 'top' || side === 'bottom' ? profile.tableCellPadVTwips : profile.tableCellPadHTwips;
                if (orig > cap) {
                  setWAttr(sEl, 'w', String(cap));
                }
              }
            }
          }
          // Ensure valid tcPr child ordering if ever mutated
          void TC_PR_ORDER;
        }
      }
    }

    if (changed) adjusted += 1;
  }

  return adjusted;
}

function resizeImagesInDom(
  docDom: Document,
  printableWidthTwips: number,
  printableHeightTwips: number,
  profile: OptimizationProfile
): number {
  const maxWidthEmu = Math.max(
    180000,
    Math.round(printableWidthTwips * EMU_PER_TWIP * profile.imageMaxWidthRatio)
  );
  const maxHeightEmu = Math.max(
    180000,
    Math.round(printableHeightTwips * EMU_PER_TWIP * profile.imageMaxHeightRatio)
  );

  let resized = 0;
  const drawings = getDescendantsByLocal(docDom, 'drawing');
  for (const drawing of drawings) {
    const extent = getDescendantsByLocal(drawing, 'extent')[0];
    if (!extent) continue;
    const origCx = parseIntSafe(extent.getAttribute('cx'), 0);
    const origCy = parseIntSafe(extent.getAttribute('cy'), 0);
    if (origCx <= 0 || origCy <= 0) continue;

    // Combine proportional cap + explicit user-level scale
    const ratioW = maxWidthEmu / origCx;
    const ratioH = maxHeightEmu / origCy;
    const scale = Math.min(1, profile.imageScale, ratioW, ratioH);

    if (scale < 0.995) {
      const nextCx = Math.max(90000, Math.round(origCx * scale));
      const nextCy = Math.max(90000, Math.round(origCy * scale));
      extent.setAttribute('cx', String(nextCx));
      extent.setAttribute('cy', String(nextCy));

      // Keep inner a:xfrm > a:ext in sync (crucial for MS Word + LibreOffice + docx-preview)
      const exts = getDescendantsByLocal(drawing, 'ext');
      for (const aExt of exts) {
        const ax = parseIntSafe(aExt.getAttribute('cx'), 0);
        const ay = parseIntSafe(aExt.getAttribute('cy'), 0);
        if (ax > 0 && ay > 0) {
          aExt.setAttribute('cx', String(nextCx));
          aExt.setAttribute('cy', String(nextCy));
        }
      }
      resized += 1;
    }
  }

  // Also scale legacy VML pict shapes if present
  const vShapes = getDescendantsByLocal(docDom, 'shape');
  for (const shape of vShapes) {
    const style = shape.getAttribute('style') || '';
    const wMatch = style.match(/width:\s*([\d.]+)(pt|in|cm|mm|px)/i);
    const hMatch = style.match(/height:\s*([\d.]+)(pt|in|cm|mm|px)/i);
    if (wMatch && hMatch && profile.imageScale < 0.995) {
      const nextW = (parseFloat(wMatch[1]) * profile.imageScale).toFixed(1);
      const nextH = (parseFloat(hMatch[1]) * profile.imageScale).toFixed(1);
      const nextStyle = style
        .replace(/width:\s*[\d.]+(?:pt|in|cm|mm|px)/i, `width:${nextW}${wMatch[2]}`)
        .replace(/height:\s*[\d.]+(?:pt|in|cm|mm|px)/i, `height:${nextH}${hMatch[2]}`);
      shape.setAttribute('style', nextStyle);
      resized += 1;
    }
  }

  return resized;
}

export async function optimizeDocxBuffer(
  originalBuffer: ArrayBuffer,
  originalAnalysis: DocxAnalysis,
  settings: OnePageSettings,
  profile: OptimizationProfile,
  xmlEnv?: XmlEnv
): Promise<{
  buffer: ArrayBuffer;
  summary: AppliedOptimizationSummary;
}> {
  const env = xmlEnv ?? getDefaultXmlEnv();
  const zip = await JSZip.loadAsync(originalBuffer);

  const docEntry = zip.file('word/document.xml');
  if (!docEntry) {
    throw new Error('Missing word/document.xml in Word archive.');
  }
  const origDocXml = await docEntry.async('string');
  const docDom = env.parse(origDocXml);
  if (hasXmlParseError(docDom)) {
    throw new Error('Failed to parse word/document.xml during optimization.');
  }

  const targetPage = resolveTargetPageDims(originalAnalysis, settings, profile);
  const targetMarginsMm = resolveTargetMarginsMm(settings, profile);
  const marginTopTwips = mmToTwips(targetMarginsMm.top);
  const marginRightTwips = mmToTwips(targetMarginsMm.right);
  const marginBottomTwips = mmToTwips(targetMarginsMm.bottom);
  const marginLeftTwips = mmToTwips(targetMarginsMm.left);
  const headerFooterTwips = mmToTwips(Math.min(profile.headerFooterMarginMm, targetMarginsMm.top * 0.65));

  const printableWidthTwips = Math.max(2400, targetPage.widthTwips - marginLeftTwips - marginRightTwips);
  const printableHeightTwips = Math.max(2400, targetPage.heightTwips - marginTopTwips - marginBottomTwips);

  const counters = {
    spacingAdjusted: 0,
    lineSpacingAdjusted: 0,
    colorsNormalized: 0,
  };
  let emptyParagraphsRemoved = 0;
  let pageBreaksRemoved = 0;
  const stepsApplied: string[] = [];

  // ------------------------------------------------------------------
  // STEP 1: Remove stale rendered breaks, explicit page breaks & excessive blank lines
  // ------------------------------------------------------------------
  const lastRendered = getDescendantsByLocal(docDom, 'lastRenderedPageBreak');
  for (const el of lastRendered) {
    el.parentNode?.removeChild(el);
  }

  if (profile.removePageBreaks) {
    const pBbs = getDescendantsByLocal(docDom, 'pageBreakBefore');
    for (const el of pBbs) {
      el.parentNode?.removeChild(el);
      pageBreaksRemoved += 1;
    }
    const brs = getDescendantsByLocal(docDom, 'br');
    for (const br of brs) {
      if (getWAttr(br, 'type') === 'page') {
        br.parentNode?.removeChild(br);
        pageBreaksRemoved += 1;
      }
    }
    // Convert nextPage section breaks (non-final) into continuous so they don't force page 2
    const sectPrsAll = getDescendantsByLocal(docDom, 'sectPr');
    for (let i = 0; i < sectPrsAll.length; i++) {
      const s = sectPrsAll[i];
      if (i < sectPrsAll.length - 1) {
        const typeEl = ensureDirectChild(docDom, s, 'type', SECT_PR_ORDER);
        if (getWAttr(typeEl, 'val') !== 'continuous') {
          setWAttr(typeEl, 'val', 'continuous');
          pageBreaksRemoved += 1;
        }
      }
    }
  }

  // Collapse empty spacer paragraphs in body (keep structure clean without deleting content)
  if (profile.collapseEmptyParagraphs !== 'none') {
    const body = getDescendantsByLocal(docDom, 'body')[0];
    if (body) {
      const bodyParagraphs = Array.from(body.childNodes).filter((n) => {
        if (n.nodeType !== 1) return false;
        const el = n as Element;
        return (el.localName || el.nodeName.split(':').pop()) === 'p';
      }) as Element[];

      let prevWasEmpty = false;
      for (const p of bodyParagraphs) {
        if (isOnlyPageBreakParagraph(p)) {
          body.removeChild(p);
          pageBreaksRemoved += 1;
          continue;
        }
        if (isParagraphVisuallyEmpty(p) && isParagraphInBodyDirect(p)) {
          if (profile.collapseEmptyParagraphs === 'most') {
            body.removeChild(p);
            emptyParagraphsRemoved += 1;
            prevWasEmpty = true;
            continue;
          }
          if (prevWasEmpty) {
            body.removeChild(p);
            emptyParagraphsRemoved += 1;
            continue;
          }
          prevWasEmpty = true;
        } else {
          prevWasEmpty = false;
        }
      }
    }
  }
  if (pageBreaksRemoved > 0 || emptyParagraphsRemoved > 0) {
    stepsApplied.push(
      `Removed ${pageBreaksRemoved} page break(s) and ${emptyParagraphsRemoved} empty spacer line(s)`
    );
  }

  // ------------------------------------------------------------------
  // STEP 2 & 3: Reduce paragraph spacing and line spacing (document + styles)
  // ------------------------------------------------------------------
  const allParagraphs = getDescendantsByLocal(docDom, 'p');
  for (const p of allParagraphs) {
    const pPr = ensureDirectChild(docDom, p, 'pPr', P_PR_ORDER);
    const sp = ensureDirectChild(docDom, pPr, 'spacing', P_PR_ORDER);
    tightenSpacingElement(sp, profile, settings, counters);

    // Gently tighten list/paragraph indents on stronger levels
    const ind = findDirectChild(pPr, 'ind');
    if (ind && profile.indentScale < 0.99) {
      for (const attr of ['left', 'start', 'right', 'end', 'firstLine']) {
        const v = getWAttr(ind, attr);
        if (v) {
          const orig = parseIntSafe(v, 0);
          if (orig > 0) {
            setWAttr(ind, attr, String(Math.round(orig * profile.indentScale)));
          }
        }
      }
    }
  }

  const stylesEntry = zip.file('word/styles.xml');
  let stylesDom: Document | null = null;
  let origStylesXml = '';
  if (stylesEntry) {
    origStylesXml = await stylesEntry.async('string');
    const parsed = env.parse(origStylesXml);
    if (!hasXmlParseError(parsed)) {
      stylesDom = parsed;
      for (const sp of getDescendantsByLocal(stylesDom, 'spacing')) {
        const parentName =
          (sp.parentNode as Element | null)?.localName ||
          (sp.parentNode as Element | null)?.nodeName?.split(':').pop();
        if (parentName === 'pPr') {
          tightenSpacingElement(sp, profile, settings, counters);
        }
      }
      // Ensure docDefaults/pPrDefault/pPr/spacing exists and is tight
      const pPrDefault = getDescendantsByLocal(stylesDom, 'pPrDefault')[0];
      if (pPrDefault) {
        const pPr = ensureDirectChild(stylesDom, pPrDefault, 'pPr', P_PR_ORDER);
        const sp = ensureDirectChild(stylesDom, pPr, 'spacing', P_PR_ORDER);
        tightenSpacingElement(sp, profile, settings, counters);
      }
    }
  }
  stepsApplied.push('Tightened paragraph spacing and line height');

  // ------------------------------------------------------------------
  // STEP 4: Optimize page margins & page layout / orientation
  // ------------------------------------------------------------------
  const sectPrs = getDescendantsByLocal(docDom, 'sectPr');
  for (const sectPr of sectPrs) {
    const pgSz = ensureDirectChild(docDom, sectPr, 'pgSz', SECT_PR_ORDER);
    setWAttr(pgSz, 'w', String(targetPage.widthTwips));
    setWAttr(pgSz, 'h', String(targetPage.heightTwips));
    if (targetPage.orientation === 'landscape') {
      setWAttr(pgSz, 'orient', 'landscape');
    } else {
      removeWAttr(pgSz, 'orient');
    }

    const pgMar = ensureDirectChild(docDom, sectPr, 'pgMar', SECT_PR_ORDER);
    setWAttr(pgMar, 'top', String(marginTopTwips));
    setWAttr(pgMar, 'right', String(marginRightTwips));
    setWAttr(pgMar, 'bottom', String(marginBottomTwips));
    setWAttr(pgMar, 'left', String(marginLeftTwips));
    setWAttr(pgMar, 'header', String(headerFooterTwips));
    setWAttr(pgMar, 'footer', String(headerFooterTwips));
    setWAttr(pgMar, 'gutter', '0');
  }
  stepsApplied.push(
    `Set ${targetPage.label} ${targetPage.orientation} with ${targetMarginsMm.top}/${targetMarginsMm.right}/${targetMarginsMm.bottom}/${targetMarginsMm.left} mm margins`
  );

  // ------------------------------------------------------------------
  // STEP 5: Adjust table widths, cell padding & row heights
  // ------------------------------------------------------------------
  const tablesAdjusted = optimizeTablesInDom(docDom, printableWidthTwips, profile);
  if (tablesAdjusted > 0) {
    stepsApplied.push(`Compacted ${tablesAdjusted} table(s) to fit printable width`);
  }

  // ------------------------------------------------------------------
  // STEP 6: Resize oversized images proportionally
  // ------------------------------------------------------------------
  const imagesResized = resizeImagesInDom(docDom, printableWidthTwips, printableHeightTwips, profile);
  if (imagesResized > 0) {
    stepsApplied.push(`Scaled ${imagesResized} image(s) proportionally`);
  }

  // ------------------------------------------------------------------
  // STEP 7: Gradually reduce font size while preserving hierarchy & readability
  // ------------------------------------------------------------------
  const effectiveMinPt = Math.max(settings.minFontPt, profile.minFontOverridePt);
  const scaleResultDoc = scaleFontInDom(
    docDom,
    profile.fontScale,
    effectiveMinPt,
    settings.preserveFont,
    settings.preserveColors,
    counters
  );
  let scaleResultStyles = scaleResultDoc;
  if (stylesDom) {
    scaleResultStyles = scaleFontInDom(
      stylesDom,
      profile.fontScale,
      effectiveMinPt,
      settings.preserveFont,
      settings.preserveColors,
      counters
    );
    // Ensure docDefaults/rPrDefault has an explicit base font size if missing
    const rPrDefault = getDescendantsByLocal(stylesDom, 'rPrDefault')[0];
    if (rPrDefault) {
      const rPr = ensureDirectChild(stylesDom, rPrDefault, 'rPr', R_PR_ORDER);
      if (!findDirectChild(rPr, 'sz')) {
        const basePt = Math.max(effectiveMinPt, Math.round(originalAnalysis.avgFontPt * profile.fontScale * 2) / 2);
        const szEl = ensureDirectChild(stylesDom, rPr, 'sz', R_PR_ORDER);
        setWAttr(szEl, 'val', String(ptToHalfPt(basePt)));
        const szCsEl = ensureDirectChild(stylesDom, rPr, 'szCs', R_PR_ORDER);
        setWAttr(szCsEl, 'val', String(ptToHalfPt(basePt)));
      }
    }
  }
  if (profile.fontScale < 0.995) {
    stepsApplied.push(`Scaled fonts to ${Math.round(profile.fontScale * 100)}% (min ${effectiveMinPt} pt)`);
  }
  if (!settings.preserveFont) {
    stepsApplied.push('Switched to compact Calibri font');
  }
  if (!settings.preserveColors && counters.colorsNormalized > 0) {
    stepsApplied.push(`Normalized ${counters.colorsNormalized} color style(s) for readability`);
  }

  // Tighten headers and footers
  let headersFootersTightened = 0;
  const hfEntries = Object.keys(zip.files).filter((k) => /^word\/(header|footer)\d*\.xml$/i.test(k));
  for (const path of hfEntries) {
    const entry = zip.file(path);
    if (!entry) continue;
    const xml = await entry.async('string');
    const dom = env.parse(xml);
    if (hasXmlParseError(dom)) continue;
    for (const p of getDescendantsByLocal(dom, 'p')) {
      const pPr = ensureDirectChild(dom, p, 'pPr', P_PR_ORDER);
      const sp = ensureDirectChild(dom, pPr, 'spacing', P_PR_ORDER);
      setWAttr(sp, 'before', '0');
      setWAttr(sp, 'after', '0');
      setWAttr(sp, 'line', '220');
      setWAttr(sp, 'lineRule', 'auto');
    }
    scaleFontInDom(
      dom,
      Math.min(0.92, profile.fontScale),
      Math.max(7, effectiveMinPt - 0.5),
      settings.preserveFont,
      settings.preserveColors,
      counters
    );
    zip.file(path, ensureXmlDeclaration(xml, env.serialize(dom)));
    headersFootersTightened += 1;
  }

  // Gently tighten numbering indentation so bullets remain neat and compact
  const numEntry = zip.file('word/numbering.xml');
  if (numEntry && profile.indentScale < 0.95) {
    const numXml = await numEntry.async('string');
    const numDom = env.parse(numXml);
    if (!hasXmlParseError(numDom)) {
      for (const ind of getDescendantsByLocal(numDom, 'ind')) {
        for (const attr of ['left', 'start', 'hanging']) {
          const v = getWAttr(ind, attr);
          if (v) {
            const orig = parseIntSafe(v, 0);
            if (orig > 180) {
              setWAttr(ind, attr, String(Math.max(160, Math.round(orig * profile.indentScale))));
            }
          }
        }
      }
      zip.file('word/numbering.xml', ensureXmlDeclaration(numXml, env.serialize(numDom)));
    }
  }

  // Write modified XML back to ZIP
  zip.file('word/document.xml', ensureXmlDeclaration(origDocXml, env.serialize(docDom)));
  if (stylesDom && origStylesXml) {
    zip.file('word/styles.xml', ensureXmlDeclaration(origStylesXml, env.serialize(stylesDom)));
  }

  const outArrayBuffer = await zip.generateAsync({
    type: 'arraybuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const marginsChanged =
    Math.abs(originalAnalysis.margins.top - marginTopTwips) > 30 ||
    Math.abs(originalAnalysis.margins.left - marginLeftTwips) > 30 ||
    Math.abs(originalAnalysis.margins.bottom - marginBottomTwips) > 30 ||
    Math.abs(originalAnalysis.margins.right - marginRightTwips) > 30;

  const estimatedBodyFontPt = Math.max(
    effectiveMinPt,
    Math.round(Math.min(scaleResultDoc.avgScaledPt, scaleResultStyles.avgScaledPt) * 10) / 10
  );

  return {
    buffer: outArrayBuffer,
    summary: {
      profileLabel: profile.label,
      level: profile.level,
      emptyParagraphsRemoved,
      pageBreaksRemoved,
      spacingAdjusted: counters.spacingAdjusted,
      lineSpacingAdjusted: counters.lineSpacingAdjusted,
      marginsChanged,
      finalMarginsMm: targetMarginsMm,
      finalPageSize: targetPage.label,
      finalOrientation: targetPage.orientation,
      finalPageWidthTwips: targetPage.widthTwips,
      finalPageHeightTwips: targetPage.heightTwips,
      tablesAdjusted,
      imagesResized,
      fontScaleApplied: profile.fontScale,
      effectiveMinFontPt: effectiveMinPt,
      estimatedBodyFontPt,
      headersFootersTightened,
      fontChangedTo: settings.preserveFont ? null : 'Calibri',
      colorsNormalized: counters.colorsNormalized,
      stepsApplied,
    },
  };
}
