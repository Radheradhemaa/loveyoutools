import JSZip from 'jszip';
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  LineRuleType,
  Packer,
  PageBreak,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
  convertMillimetersToTwip,
} from 'docx';
import { escapeHtml, markdownToHtml, sanitizeRichHtml } from './sanitize';
import { type DocSettings, FONT_FAMILIES, getPageDimsMm } from './types';

function normalizeHex(color: string | undefined | null): string | undefined {
  if (!color) return undefined;
  const c = color.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(c)) return c.slice(1).toUpperCase();
  if (/^#[0-9a-f]{3}$/.test(c)) {
    return `${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`.toUpperCase();
  }
  const rgb = c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (rgb) {
    return [rgb[1], rgb[2], rgb[3]]
      .map((n) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  }
  return undefined;
}

function parseFontSizePt(val: string | undefined | null): number | undefined {
  if (!val) return undefined;
  const s = val.trim().toLowerCase();
  const pt = s.match(/^([\d.]+)pt$/);
  if (pt) return Number(pt[1]);
  const px = s.match(/^([\d.]+)px$/);
  if (px) return Math.round(Number(px[1]) * 0.75 * 2) / 2;
  return undefined;
}

function mapDocxFontName(cssFamily: string | undefined | null, fallback: string): string {
  if (!cssFamily) return fallback;
  const lower = cssFamily.toLowerCase();
  const found = FONT_FAMILIES.find(
    (f) => lower.includes(f.label.toLowerCase()) || lower.includes(f.docx.toLowerCase())
  );
  if (found) return found.docx;
  const first = cssFamily.split(',')[0].replace(/['"]/g, '').trim();
  return first || fallback;
}

function mapAlignment(align: string | undefined | null) {
  switch ((align || '').trim().toLowerCase()) {
    case 'center': return AlignmentType.CENTER;
    case 'right': return AlignmentType.RIGHT;
    case 'justify': return AlignmentType.JUSTIFIED;
    default: return AlignmentType.LEFT;
  }
}

async function dataUrlOrUrlToPngBytes(
  src: string,
  targetMaxPx = 560
): Promise<{ data: Uint8Array; width: number; height: number } | null> {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('image load failed'));
      img.src = src;
    });
    const natW = img.naturalWidth || 200;
    const natH = img.naturalHeight || 120;
    const scale = Math.min(1, targetMaxPx / Math.max(natW, natH));
    const width = Math.max(16, Math.round(natW * scale));
    const height = Math.max(16, Math.round(natH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = natW;
    canvas.height = natH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    if (!blob) return null;
    const buf = await blob.arrayBuffer();
    return { data: new Uint8Array(buf), width, height };
  } catch {
    return null;
  }
}

interface InlineStyleState {
  bold?: boolean;
  italics?: boolean;
  underline?: boolean;
  strike?: boolean;
  superScript?: boolean;
  subScript?: boolean;
  color?: string;
  shading?: string;
  font?: string;
  sizeHalfPt?: number;
  link?: string;
}

type DocxParagraphChild = TextRun | ExternalHyperlink | ImageRun | PageBreak;

async function collectInlineRuns(
  node: Node,
  style: InlineStyleState,
  defaultFont: string,
  defaultSizePt: number,
  out: DocxParagraphChild[]
): Promise<void> {
  if (node.nodeType === Node.TEXT_NODE) {
    const txt = (node.textContent ?? '').replace(/\u00a0/g, ' ');
    if (!txt) return;
    const run = new TextRun({
      text: txt,
      bold: style.bold,
      italics: style.italics,
      underline: style.underline ? { type: UnderlineType.SINGLE } : undefined,
      strike: style.strike,
      superScript: style.superScript,
      subScript: style.subScript,
      color: style.color,
      shading: style.shading
        ? { type: ShadingType.CLEAR, fill: style.shading }
        : undefined,
      font: style.font || defaultFont,
      size: style.sizeHalfPt ?? Math.round(defaultSizePt * 2),
    });
    if (style.link) {
      out.push(new ExternalHyperlink({ link: style.link, children: [run] }));
    } else {
      out.push(run);
    }
    return;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (tag === 'br') {
    out.push(new TextRun({ text: '', break: 1 }));
    return;
  }

  if (tag === 'img') {
    const src = el.getAttribute('src') || '';
    if (!src) return;
    const maxW = el.style.width?.endsWith('%')
      ? Math.max(120, Math.round((parseFloat(el.style.width) / 100) * 560))
      : 480;
    const converted = await dataUrlOrUrlToPngBytes(src, maxW);
    if (converted) {
      out.push(
        new ImageRun({
          type: 'png',
          data: converted.data,
          transformation: { width: converted.width, height: converted.height },
        })
      );
    }
    return;
  }

  const next: InlineStyleState = { ...style };
  if (tag === 'strong' || tag === 'b') next.bold = true;
  if (tag === 'em' || tag === 'i') next.italics = true;
  if (tag === 'u') next.underline = true;
  if (tag === 's' || tag === 'strike' || tag === 'del') next.strike = true;
  if (tag === 'sup') next.superScript = true;
  if (tag === 'sub') next.subScript = true;
  if (tag === 'code') {
    next.font = 'Courier New';
    next.shading = next.shading || 'F1F5F9';
    next.sizeHalfPt = next.sizeHalfPt ?? Math.round(Math.max(9, defaultSizePt - 1) * 2);
  }
  if (tag === 'a') {
    const href = el.getAttribute('href') || '';
    if (/^(https?:|mailto:)/i.test(href)) {
      next.link = href;
      next.color = next.color || '2563EB';
      next.underline = true;
    }
  }
  if (tag === 'mark') next.shading = 'FEF08A';

  if (el.style.fontWeight === 'bold' || Number(el.style.fontWeight) >= 600) next.bold = true;
  if (el.style.fontStyle === 'italic') next.italics = true;
  if (el.style.textDecoration?.includes('underline')) next.underline = true;
  if (el.style.textDecoration?.includes('line-through')) next.strike = true;
  const cHex = normalizeHex(el.style.color);
  if (cHex) next.color = cHex;
  const bgHex = normalizeHex(el.style.backgroundColor);
  if (bgHex && bgHex !== 'FFFFFF') next.shading = bgHex;
  if (el.style.fontFamily) next.font = mapDocxFontName(el.style.fontFamily, defaultFont);
  const pt = parseFontSizePt(el.style.fontSize);
  if (pt) next.sizeHalfPt = Math.round(pt * 2);

  for (const child of Array.from(el.childNodes)) {
    await collectInlineRuns(child, next, defaultFont, defaultSizePt, out);
  }
}

const HEADING_MAP: Record<string, (typeof HeadingLevel)[keyof typeof HeadingLevel]> = {
  h1: HeadingLevel.HEADING_1,
  h2: HeadingLevel.HEADING_2,
  h3: HeadingLevel.HEADING_3,
  h4: HeadingLevel.HEADING_4,
  h5: HeadingLevel.HEADING_5,
  h6: HeadingLevel.HEADING_6,
};

const HEADING_SIZES_PT: Record<string, number> = {
  h1: 20,
  h2: 16,
  h3: 13.5,
  h4: 12,
  h5: 11,
  h6: 10.5,
};

/** Generate a real Microsoft Word (.docx) Blob from the editor HTML & page settings. */
export async function exportToDocx(
  title: string,
  html: string,
  settings: DocSettings
): Promise<Blob> {
  const parser = new DOMParser();
  const parsed = parser.parseFromString(sanitizeRichHtml(html), 'text/html');
  const defaultFont = mapDocxFontName(settings.fontFamily, 'Calibri');
  const defaultSizePt = settings.fontSizePt || 11;
  const lineSpacingVal = Math.round((settings.lineHeight || 1.5) * 240);

  const blocks: Array<Paragraph | Table> = [];

  const convertBlock = async (el: Element): Promise<void> => {
    const tag = el.tagName.toLowerCase();
    const htmlEl = el as HTMLElement;

    if (htmlEl.dataset?.pageBreak === 'true' || htmlEl.classList?.contains('doc-page-break')) {
      blocks.push(new Paragraph({ children: [new PageBreak()] }));
      return;
    }

    if (tag === 'hr') {
      blocks.push(
        new Paragraph({
          spacing: { before: 120, after: 120 },
          border: { bottom: { color: 'CBD5E1', space: 1, style: BorderStyle.SINGLE, size: 6 } },
        })
      );
      return;
    }

    if (HEADING_MAP[tag]) {
      const sizePt = HEADING_SIZES_PT[tag] || 14;
      const runs: DocxParagraphChild[] = [];
      await collectInlineRuns(
        el,
        {
          bold: true,
          color: normalizeHex(htmlEl.style.color) || '0F172A',
          font: mapDocxFontName(htmlEl.style.fontFamily, defaultFont),
          sizeHalfPt: Math.round((parseFontSizePt(htmlEl.style.fontSize) || sizePt) * 2),
        },
        defaultFont,
        sizePt,
        runs
      );
      blocks.push(
        new Paragraph({
          heading: HEADING_MAP[tag],
          alignment: mapAlignment(htmlEl.style.textAlign),
          spacing: { before: tag === 'h1' ? 160 : 140, after: 80, line: lineSpacingVal, lineRule: LineRuleType.AUTO },
          children: runs.length ? runs : [new TextRun({ text: '' })],
        })
      );
      return;
    }

    if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(el.children).filter((c) => c.tagName.toLowerCase() === 'li');
      for (const li of items) {
        const runs: DocxParagraphChild[] = [];
        await collectInlineRuns(li, {}, defaultFont, defaultSizePt, runs);
        blocks.push(
          new Paragraph({
            numbering: { reference: tag === 'ol' ? 'doc-numbered' : 'doc-bullets', level: 0 },
            alignment: mapAlignment((li as HTMLElement).style.textAlign),
            spacing: { after: 60, line: lineSpacingVal, lineRule: LineRuleType.AUTO },
            children: runs.length ? runs : [new TextRun({ text: '' })],
          })
        );
      }
      return;
    }

    if (tag === 'blockquote') {
      const runs: DocxParagraphChild[] = [];
      await collectInlineRuns(
        el,
        { italics: true, color: normalizeHex(htmlEl.style.color) || '334155' },
        defaultFont,
        defaultSizePt,
        runs
      );
      blocks.push(
        new Paragraph({
          alignment: mapAlignment(htmlEl.style.textAlign),
          indent: { left: 480, right: 240 },
          spacing: { before: 100, after: 100, line: lineSpacingVal, lineRule: LineRuleType.AUTO },
          border: { left: { color: '2563EB', space: 10, style: BorderStyle.SINGLE, size: 18 } },
          shading: {
            type: ShadingType.CLEAR,
            fill: normalizeHex(htmlEl.style.backgroundColor) || 'F1F5F9',
          },
          children: runs.length ? runs : [new TextRun({ text: '' })],
        })
      );
      return;
    }

    if (tag === 'pre') {
      const lines = (el.textContent || '').split('\n');
      for (const line of lines) {
        blocks.push(
          new Paragraph({
            spacing: { before: 0, after: 20 },
            shading: { type: ShadingType.CLEAR, fill: 'F8FAFC' },
            border: { left: { color: 'CBD5E1', space: 6, style: BorderStyle.SINGLE, size: 8 } },
            children: [new TextRun({ text: line || ' ', font: 'Courier New', size: 19 })],
          })
        );
      }
      return;
    }

    if (tag === 'table') {
      const trs = Array.from(el.querySelectorAll('tr'));
      if (trs.length === 0) return;
      const docxRows: TableRow[] = [];
      for (const tr of trs) {
        const cellEls = Array.from(tr.querySelectorAll('th, td'));
        const cells: TableCell[] = [];
        for (const cell of cellEls) {
          const cellHtml = cell as HTMLElement;
          const isTh = cell.tagName.toLowerCase() === 'th';
          const colSpan = Number(cell.getAttribute('colspan')) || 1;
          const runs: DocxParagraphChild[] = [];
          await collectInlineRuns(cell, isTh ? { bold: true } : {}, defaultFont, defaultSizePt, runs);
          const bgFill = normalizeHex(cellHtml.style.backgroundColor) || (isTh ? 'F1F5F9' : undefined);
          cells.push(
            new TableCell({
              columnSpan: colSpan > 1 ? colSpan : undefined,
              shading: bgFill ? { type: ShadingType.CLEAR, fill: bgFill } : undefined,
              margins: { top: 80, bottom: 80, left: 110, right: 110 },
              borders: {
                top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
              },
              children: [
                new Paragraph({
                  alignment: mapAlignment(cellHtml.style.textAlign),
                  children: runs.length ? runs : [new TextRun({ text: '' })],
                }),
              ],
            })
          );
        }
        docxRows.push(new TableRow({ children: cells }));
      }
      blocks.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: docxRows,
        })
      );
      blocks.push(new Paragraph({ spacing: { after: 80 } }));
      return;
    }

    if (tag === 'div' && Array.from(el.children).some((c) => /^(h[1-6]|p|ul|ol|table|blockquote|pre|hr|div)$/i.test(c.tagName))) {
      for (const child of Array.from(el.children)) {
        await convertBlock(child);
      }
      return;
    }

    const runs: DocxParagraphChild[] = [];
    await collectInlineRuns(el, {}, defaultFont, defaultSizePt, runs);
    blocks.push(
      new Paragraph({
        alignment: mapAlignment(htmlEl.style.textAlign),
        spacing: { after: 100, line: lineSpacingVal, lineRule: LineRuleType.AUTO },
        children: runs.length ? runs : [new TextRun({ text: '' })],
      })
    );
  };

  for (const child of Array.from(parsed.body.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const txt = (child.textContent ?? '').trim();
      if (txt) {
        blocks.push(
          new Paragraph({
            spacing: { after: 100, line: lineSpacingVal, lineRule: LineRuleType.AUTO },
            children: [new TextRun({ text: txt, font: defaultFont, size: Math.round(defaultSizePt * 2) })],
          })
        );
      }
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      await convertBlock(child as Element);
    }
  }

  if (blocks.length === 0) blocks.push(new Paragraph({ children: [new TextRun({ text: '' })] }));

  const dims = getPageDimsMm(settings);
  const headerObj =
    settings.showHeader && settings.headerText.trim()
      ? new Header({
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [new TextRun({ text: settings.headerText.trim(), size: 18, color: '64748B', font: defaultFont })],
            }),
          ],
        })
      : undefined;

  const footerChildren: TextRun[] = [];
  if (settings.showFooter && settings.footerText.trim()) {
    footerChildren.push(
      new TextRun({ text: settings.footerText.trim() + (settings.showPageNumbers ? '   •   ' : ''), size: 18, color: '64748B', font: defaultFont })
    );
  }
  if (settings.showPageNumbers) {
    footerChildren.push(new TextRun({ text: 'Page ', size: 18, color: '64748B', font: defaultFont }));
    footerChildren.push(new TextRun({ children: [PageNumber.CURRENT], size: 18, color: '64748B', font: defaultFont }));
    footerChildren.push(new TextRun({ text: ' of ', size: 18, color: '64748B', font: defaultFont }));
    footerChildren.push(new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 18, color: '64748B', font: defaultFont }));
  }
  const footerObj =
    footerChildren.length > 0
      ? new Footer({
          children: [
            new Paragraph({
              alignment: mapAlignment(settings.pageNumberPosition),
              children: footerChildren,
            }),
          ],
        })
      : undefined;

  const doc = new Document({
    title: title || 'Document',
    numbering: {
      config: [
        {
          reference: 'doc-bullets',
          levels: [
            {
              level: 0,
              format: LevelFormat.BULLET,
              text: '•',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 720, hanging: 360 } } },
            },
          ],
        },
        {
          reference: 'doc-numbered',
          levels: [
            {
              level: 0,
              format: LevelFormat.DECIMAL,
              text: '%1.',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 720, hanging: 360 } } },
            },
          ],
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: convertMillimetersToTwip(dims.widthMm),
              height: convertMillimetersToTwip(dims.heightMm),
              orientation: settings.orientation === 'landscape' ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
            },
            margin: {
              top: convertMillimetersToTwip(settings.marginTopMm),
              right: convertMillimetersToTwip(settings.marginRightMm),
              bottom: convertMillimetersToTwip(settings.marginBottomMm),
              left: convertMillimetersToTwip(settings.marginLeftMm),
            },
          },
        },
        headers: headerObj ? { default: headerObj } : undefined,
        footers: footerObj ? { default: footerObj } : undefined,
        children: blocks,
      },
    ],
  });

  return Packer.toBlob(doc);
}

/* -------------------------------------------------------------------------- */
/*                     OOXML .DOCX -> Editable Rich HTML                      */
/* -------------------------------------------------------------------------- */

function getXmlChildrenByLocalName(parent: Element, localName: string): Element[] {
  return Array.from(parent.children).filter((c) => c.localName === localName);
}

function getXmlChild(parent: Element, localName: string): Element | null {
  return getXmlChildrenByLocalName(parent, localName)[0] ?? null;
}

function getAttr(el: Element, localName: string): string | null {
  for (const attr of Array.from(el.attributes)) {
    if (attr.localName === localName) return attr.value;
  }
  return null;
}

function mimeFromExt(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() || '';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'svg') return 'image/svg+xml';
  if (ext === 'bmp') return 'image/bmp';
  return 'image/png';
}

async function parseDocxToHtml(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buf);
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('Invalid .docx archive (missing word/document.xml).');

  const docXmlText = await docFile.async('text');
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(docXmlText, 'application/xml');
  const body = Array.from(xmlDoc.getElementsByTagName('*')).find((el) => el.localName === 'body');
  if (!body) throw new Error('Could not find document body.');

  // Load relationships for hyperlinks & embedded images
  const rels = new Map<string, { target: string; type: string; mode: string }>();
  const relsFile = zip.file('word/_rels/document.xml.rels');
  if (relsFile) {
    const relsDoc = parser.parseFromString(await relsFile.async('text'), 'application/xml');
    for (const rel of Array.from(relsDoc.getElementsByTagName('*')).filter((e) => e.localName === 'Relationship')) {
      const id = rel.getAttribute('Id') || '';
      const target = rel.getAttribute('Target') || '';
      const type = rel.getAttribute('Type') || '';
      const mode = rel.getAttribute('TargetMode') || '';
      if (id) rels.set(id, { target, type, mode });
    }
  }

  // Load numbering definitions to distinguish bullet vs ordered lists
  const numFormats = new Map<string, 'ul' | 'ol'>();
  const numFile = zip.file('word/numbering.xml');
  if (numFile) {
    const numDoc = parser.parseFromString(await numFile.async('text'), 'application/xml');
    const abstractFmt = new Map<string, 'ul' | 'ol'>();
    for (const abs of Array.from(numDoc.getElementsByTagName('*')).filter((e) => e.localName === 'abstractNum')) {
      const absId = getAttr(abs, 'abstractNumId') || '';
      const lvl = getXmlChild(abs, 'lvl');
      const numFmtEl = lvl ? getXmlChild(lvl, 'numFmt') : null;
      const fmtVal = numFmtEl ? getAttr(numFmtEl, 'val') : '';
      abstractFmt.set(absId, fmtVal === 'bullet' ? 'ul' : 'ol');
    }
    for (const num of Array.from(numDoc.getElementsByTagName('*')).filter((e) => e.localName === 'num')) {
      const numId = getAttr(num, 'numId') || '';
      const absRef = getXmlChild(num, 'abstractNumId');
      const absId = absRef ? getAttr(absRef, 'val') || '' : '';
      if (numId && abstractFmt.has(absId)) numFormats.set(numId, abstractFmt.get(absId)!);
    }
  }

  // Cache media data URLs
  const imageDataCache = new Map<string, string>();
  const resolveImageDataUrl = async (rId: string): Promise<string | null> => {
    const rel = rels.get(rId);
    if (!rel || !rel.target) return null;
    if (imageDataCache.has(rId)) return imageDataCache.get(rId)!;
    const normalizedPath = rel.target.startsWith('/')
      ? rel.target.slice(1)
      : `word/${rel.target.replace(/^\.\//, '')}`;
    const media = zip.file(normalizedPath);
    if (!media) return null;
    const b64 = await media.async('base64');
    const dataUrl = `data:${mimeFromExt(normalizedPath)};base64,${b64}`;
    imageDataCache.set(rId, dataUrl);
    return dataUrl;
  };

  const renderRun = async (r: Element): Promise<string> => {
    const rPr = getXmlChild(r, 'rPr');
    let bold = false;
    let italic = false;
    let underline = false;
    let strike = false;
    let color = '';
    let highlight = '';
    let font = '';
    let sizePt = 0;
    let vertAlign = '';

    if (rPr) {
      const bEl = getXmlChild(rPr, 'b');
      if (bEl && getAttr(bEl, 'val') !== '0' && getAttr(bEl, 'val') !== 'false') bold = true;
      const iEl = getXmlChild(rPr, 'i');
      if (iEl && getAttr(iEl, 'val') !== '0' && getAttr(iEl, 'val') !== 'false') italic = true;
      const uEl = getXmlChild(rPr, 'u');
      if (uEl && getAttr(uEl, 'val') !== 'none') underline = true;
      const sEl = getXmlChild(rPr, 'strike');
      if (sEl && getAttr(sEl, 'val') !== '0') strike = true;
      const cEl = getXmlChild(rPr, 'color');
      const cVal = cEl ? getAttr(cEl, 'val') : null;
      if (cVal && /^[0-9a-f]{6}$/i.test(cVal)) color = `#${cVal}`;
      const hlEl = getXmlChild(rPr, 'highlight');
      const hlVal = hlEl ? getAttr(hlEl, 'val') : null;
      if (hlVal) {
        const hlMap: Record<string, string> = {
          yellow: '#fef08a', green: '#bbf7d0', cyan: '#a5f3fc',
          magenta: '#fbcfe8', red: '#fecaca', blue: '#bfdbfe', lightGray: '#e5e7eb',
        };
        highlight = hlMap[hlVal] || '';
      }
      const rFonts = getXmlChild(rPr, 'rFonts');
      font = rFonts ? getAttr(rFonts, 'ascii') || '' : '';
      const szEl = getXmlChild(rPr, 'sz');
      const szVal = szEl ? Number(getAttr(szEl, 'val')) : 0;
      if (szVal > 0) sizePt = szVal / 2;
      const vaEl = getXmlChild(rPr, 'vertAlign');
      vertAlign = vaEl ? getAttr(vaEl, 'val') || '' : '';
    }

    let inner = '';
    for (const child of Array.from(r.children)) {
      if (child.localName === 't') {
        inner += escapeHtml(child.textContent || '');
      } else if (child.localName === 'tab') {
        inner += '&nbsp;&nbsp;&nbsp;&nbsp;';
      } else if (child.localName === 'br') {
        const brType = getAttr(child, 'type');
        inner += brType === 'page'
          ? '<hr class="doc-page-break" data-page-break="true" />'
          : '<br>';
      } else if (child.localName === 'drawing' || child.localName === 'pict') {
        const blip = Array.from(child.getElementsByTagName('*')).find((e) => e.localName === 'blip');
        const rEmbed = blip ? getAttr(blip, 'embed') : null;
        if (rEmbed) {
          const dataUrl = await resolveImageDataUrl(rEmbed);
          if (dataUrl) {
            inner += `<img src="${dataUrl}" alt="Embedded image" style="max-width:100%;height:auto;margin:6px 0;" />`;
          }
        }
      }
    }
    if (!inner) return '';

    const styles: string[] = [];
    if (color) styles.push(`color:${color}`);
    if (highlight) styles.push(`background-color:${highlight}`);
    if (font) styles.push(`font-family:'${font}',sans-serif`);
    if (sizePt) styles.push(`font-size:${sizePt}pt`);

    let html = styles.length ? `<span style="${styles.join(';')}">${inner}</span>` : inner;
    if (bold) html = `<strong>${html}</strong>`;
    if (italic) html = `<em>${html}</em>`;
    if (underline) html = `<u>${html}</u>`;
    if (strike) html = `<s>${html}</s>`;
    if (vertAlign === 'superscript') html = `<sup>${html}</sup>`;
    if (vertAlign === 'subscript') html = `<sub>${html}</sub>`;
    return html;
  };

  const renderParagraph = async (p: Element): Promise<{ html: string; listType: 'ul' | 'ol' | null }> => {
    const pPr = getXmlChild(p, 'pPr');
    let tag = 'p';
    let align = '';
    let listType: 'ul' | 'ol' | null = null;

    if (pPr) {
      const pStyle = getXmlChild(pPr, 'pStyle');
      const sVal = (pStyle ? getAttr(pStyle, 'val') : '') || '';
      const hMatch = sVal.match(/^Heading([1-6])$/i) || sVal.match(/^heading\s*([1-6])$/i);
      if (hMatch) tag = `h${hMatch[1]}`;
      else if (/^Title$/i.test(sVal)) tag = 'h1';
      else if (/^Subtitle$/i.test(sVal)) tag = 'h3';

      const jc = getXmlChild(pPr, 'jc');
      const jcVal = jc ? getAttr(jc, 'val') || '' : '';
      if (jcVal === 'both' || jcVal === 'distribute') align = 'justify';
      else if (jcVal === 'center' || jcVal === 'right') align = jcVal;

      const numPr = getXmlChild(pPr, 'numPr');
      if (numPr) {
        const numIdEl = getXmlChild(numPr, 'numId');
        const numId = numIdEl ? getAttr(numIdEl, 'val') || '' : '';
        listType = numFormats.get(numId) || 'ul';
      }
    }

    let content = '';
    for (const child of Array.from(p.children)) {
      if (child.localName === 'r') {
        content += await renderRun(child);
      } else if (child.localName === 'hyperlink') {
        const rId = getAttr(child, 'id') || '';
        const rel = rels.get(rId);
        let linkInner = '';
        for (const hr of getXmlChildrenByLocalName(child, 'r')) linkInner += await renderRun(hr);
        const safeHref = rel && /^(https?:|mailto:)/i.test(rel.target) ? rel.target : '#';
        content += `<a href="${safeHref}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;text-decoration:underline;">${linkInner}</a>`;
      }
    }

    if (listType) {
      return { html: `<li>${content || '<br>'}</li>`, listType };
    }
    const styleAttr = align ? ` style="text-align:${align};"` : '';
    return { html: `<${tag}${styleAttr}>${content || '<br>'}</${tag}>`, listType: null };
  };

  const parts: string[] = [];
  let openList: 'ul' | 'ol' | null = null;
  const closeList = () => {
    if (openList) {
      parts.push(`</${openList}>`);
      openList = null;
    }
  };

  for (const child of Array.from(body.children)) {
    if (child.localName === 'p') {
      const rendered = await renderParagraph(child);
      if (rendered.listType) {
        if (openList !== rendered.listType) {
          closeList();
          parts.push(`<${rendered.listType}>`);
          openList = rendered.listType;
        }
        parts.push(rendered.html);
      } else {
        closeList();
        parts.push(rendered.html);
      }
    } else if (child.localName === 'tbl') {
      closeList();
      const rows = getXmlChildrenByLocalName(child, 'tr');
      let tableHtml = '<table style="width:100%;border-collapse:collapse;margin:10px 0;"><tbody>';
      for (let ri = 0; ri < rows.length; ri++) {
        tableHtml += '<tr>';
        for (const tc of getXmlChildrenByLocalName(rows[ri], 'tc')) {
          const tcPr = getXmlChild(tc, 'tcPr');
          const shd = tcPr ? getXmlChild(tcPr, 'shd') : null;
          const fill = shd ? getAttr(shd, 'fill') : null;
          const bgStyle = fill && fill !== 'auto' && /^[0-9a-f]{6}$/i.test(fill)
            ? `background:#${fill};`
            : ri === 0 ? 'background:#f8fafc;' : '';
          const gridSpanEl = tcPr ? getXmlChild(tcPr, 'gridSpan') : null;
          const span = gridSpanEl ? Number(getAttr(gridSpanEl, 'val')) || 1 : 1;
          const spanAttr = span > 1 ? ` colspan="${span}"` : '';
          let cellContent = '';
          for (const cp of getXmlChildrenByLocalName(tc, 'p')) {
            const rp = await renderParagraph(cp);
            cellContent += rp.html.replace(/^<p>/, '').replace(/<\/p>$/, '') + ' ';
          }
          const cellTag = ri === 0 ? 'th' : 'td';
          tableHtml += `<${cellTag}${spanAttr} style="border:1px solid #cbd5e1;padding:7px;${bgStyle}text-align:left;">${cellContent.trim() || '<br>'}</${cellTag}>`;
        }
        tableHtml += '</tr>';
      }
      tableHtml += '</tbody></table>';
      parts.push(tableHtml);
    }
  }
  closeList();

  return sanitizeRichHtml(parts.join('\n') || '<p><br></p>');
}

/** Import .docx, .html, .htm, .md, .txt, or .rtf into clean editable HTML. */
export async function importDocumentFile(file: File): Promise<{ title: string; html: string }> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const baseTitle = file.name.replace(/\.[^.]+$/, '') || 'Imported Document';

  if (ext === 'docx') {
    const html = await parseDocxToHtml(file);
    return { title: baseTitle, html };
  }

  const text = await file.text();

  if (ext === 'html' || ext === 'htm') {
    return { title: baseTitle, html: sanitizeRichHtml(text) || '<p><br></p>' };
  }

  if (ext === 'md' || ext === 'markdown') {
    return { title: baseTitle, html: markdownToHtml(text) };
  }

  if (ext === 'rtf') {
    // Strip RTF control groups while preserving paragraphs & basic line breaks
    const stripped = text
      .replace(/\\par[d]?/g, '\n')
      .replace(/\\tab/g, '\t')
      .replace(/\\'([0-9a-f]{2})/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\[a-z]+-?\d* ?/gi, '')
      .replace(/[{}]/g, '')
      .trim();
    const html = stripped
      .split(/\n{2,}/)
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
      .join('\n');
    return { title: baseTitle, html: html || '<p><br></p>' };
  }

  // Plain text
  const html = text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>') || '<br>'}</p>`)
    .join('\n');
  return { title: baseTitle, html: html || '<p><br></p>' };
}
