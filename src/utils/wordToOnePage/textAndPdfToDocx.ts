import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
} from 'docx';

export interface TextToDocxOptions {
  title?: string;
  baseFontPt?: number;
  fontFamily?: string;
}

const BULLET_PREFIX_RE = /^(?:[-*•●▪◦]|\d+[.)])\s+/;

function isLikelyHeading(line: string, nextLine: string | undefined): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 78) return false;
  if (trimmed.startsWith('#')) return true;
  if (BULLET_PREFIX_RE.test(trimmed)) return false;
  // Short standalone title line with no ending period followed by content
  if (
    !trimmed.endsWith('.') &&
    !trimmed.endsWith(',') &&
    !trimmed.endsWith(';') &&
    trimmed.split(/\s+/).length <= 8 &&
    trimmed === trimmed.toUpperCase() &&
    /[A-Z]/.test(trimmed)
  ) {
    return true;
  }
  if (trimmed.endsWith(':') && trimmed.length <= 56 && nextLine && nextLine.trim().length > 0) {
    return true;
  }
  return false;
}

/**
 * Converts plain text / Markdown / pasted content into a clean editable Word (.docx) ArrayBuffer,
 * preserving paragraphs, headings, bullets, and blank line breaks so it feeds directly into
 * the real OOXML one-page optimizer.
 */
export async function convertTextToDocxBuffer(
  rawText: string,
  options?: TextToDocxOptions
): Promise<ArrayBuffer> {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized.trim()) {
    throw new Error('Please enter or upload some text before converting.');
  }

  const baseFontPt = Math.max(8, Math.min(16, options?.baseFontPt ?? 11));
  const baseHalfPt = Math.round(baseFontPt * 2);
  const fontFamily = options?.fontFamily || 'Calibri';

  const lines = normalized.split('\n');
  const children: Paragraph[] = [];

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      // Preserve single paragraph gap cleanly
      if (children.length > 0) {
        children.push(
          new Paragraph({
            spacing: { before: 0, after: 80, line: 276 },
            children: [],
          })
        );
      }
      continue;
    }

    // Markdown heading syntax (#, ##, ###)
    const mdHeading = trimmed.match(/^(#{1,3})\s+(.*)$/);
    if (mdHeading) {
      const level = mdHeading[1].length;
      const headingSize = level === 1 ? baseHalfPt + 12 : level === 2 ? baseHalfPt + 6 : baseHalfPt + 3;
      children.push(
        new Paragraph({
          heading:
            level === 1
              ? HeadingLevel.HEADING_1
              : level === 2
                ? HeadingLevel.HEADING_2
                : HeadingLevel.HEADING_3,
          spacing: { before: 140, after: 90, line: 260 },
          children: [
            new TextRun({
              text: mdHeading[2].trim(),
              bold: true,
              size: headingSize,
              font: fontFamily,
            }),
          ],
        })
      );
      continue;
    }

    // Bullet / numbered list item
    const bulletMatch = trimmed.match(/^([-*•●▪◦])\s+(.*)$/);
    if (bulletMatch) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { before: 20, after: 60, line: 276 },
          children: [
            new TextRun({
              text: bulletMatch[2],
              size: baseHalfPt,
              font: fontFamily,
            }),
          ],
        })
      );
      continue;
    }

    // Standalone heading heuristic
    if (isLikelyHeading(trimmed, lines[i + 1])) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 120, after: 70, line: 260 },
          children: [
            new TextRun({
              text: trimmed,
              bold: true,
              size: baseHalfPt + 4,
              font: fontFamily,
            }),
          ],
        })
      );
      continue;
    }

    children.push(
      new Paragraph({
        spacing: { before: 0, after: 100, line: 288 },
        children: [
          new TextRun({
            text: rawLine.trimEnd(),
            size: baseHalfPt,
            font: fontFamily,
          }),
        ],
      })
    );
  }

  if (children.length === 0) {
    throw new Error('The text content appears to be empty.');
  }

  const doc = new Document({
    title: options?.title || 'One Page Document',
    creator: 'LoveYouTools Word to One Page',
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1080,
              right: 1080,
              bottom: 1080,
              left: 1080,
            },
          },
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  return blob.arrayBuffer();
}

export interface PdfExtractedLine {
  text: string;
  fontSizePt: number;
  isBold: boolean;
  gapBeforePt: number;
}

/**
 * Converts structured text lines extracted from a PDF into an editable Word (.docx) ArrayBuffer,
 * keeping headings, font size hierarchy, and paragraph breaks intact.
 */
export async function convertPdfLinesToDocxBuffer(
  pages: PdfExtractedLine[][],
  title = 'PDF One Page Document'
): Promise<ArrayBuffer> {
  const children: Paragraph[] = [];

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const lines = pages[pIdx];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const text = line.text.trim();
      if (!text) continue;

      const pt = Math.max(8, Math.min(32, line.fontSizePt || 11));
      const sizeHalfPt = Math.round(pt * 2);
      const beforeTwips = Math.min(320, Math.max(0, Math.round(line.gapBeforePt * 14)));
      const bulletMatch = text.match(/^([-*•●▪◦])\s+(.*)$/);

      if (bulletMatch) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { before: Math.min(80, beforeTwips), after: 55, line: 276 },
            children: [
              new TextRun({
                text: bulletMatch[2],
                size: sizeHalfPt,
                bold: line.isBold,
                font: 'Calibri',
              }),
            ],
          })
        );
      } else {
        children.push(
          new Paragraph({
            spacing: { before: beforeTwips, after: 75, line: 276 },
            children: [
              new TextRun({
                text,
                size: sizeHalfPt,
                bold: line.isBold,
                font: 'Calibri',
              }),
            ],
          })
        );
      }
    }

    // Small subtle spacer between source PDF pages so reflow stays structured
    if (pIdx < pages.length - 1 && lines.length > 0) {
      children.push(
        new Paragraph({
          spacing: { before: 40, after: 80, line: 240 },
          children: [],
        })
      );
    }
  }

  if (children.length === 0) {
    throw new Error(
      'No selectable text was found in this PDF (it may be a scanned image PDF). Switch to Exact Grid Fit mode to fit all pages cleanly onto one vector PDF page.'
    );
  }

  const doc = new Document({
    title,
    creator: 'LoveYouTools Word to One Page',
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1080,
              right: 1080,
              bottom: 1080,
              left: 1080,
            },
          },
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  return blob.arrayBuffer();
}
