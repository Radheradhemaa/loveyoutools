export interface DocumentStats {
  words: number;
  characters: number;
  charactersNoSpaces: number;
  sentences: number;
  paragraphs: number;
  readingTimeMin: number;
  speakingTimeMin: number;
  fleschScore: number;
  readingLevel: string;
  topKeywords: Array<{ word: string; count: number }>;
}

export interface OutlineItem {
  id: string;
  level: number;
  text: string;
  index: number;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'you', 'your', 'are', 'was',
  'were', 'have', 'has', 'had', 'not', 'but', 'from', 'they', 'their', 'will',
  'can', 'all', 'one', 'our', 'out', 'more', 'about', 'into', 'than', 'then',
  'also', 'some', 'when', 'what', 'which', 'who', 'been', 'being', 'there',
  'would', 'could', 'should', 'other', 'just', 'like', 'its', 'over', 'such',
]);

/** Strip dangerous tags, inline event handlers, and javascript: URLs while preserving rich doc markup. */
export function sanitizeRichHtml(rawHtml: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');
  const blockedTags = new Set([
    'script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button',
    'select', 'textarea', 'meta', 'link', 'base', 'noscript',
  ]);

  const walk = (node: Element) => {
    const children = Array.from(node.children);
    for (const child of children) {
      const tag = child.tagName.toLowerCase();
      if (blockedTags.has(tag)) {
        child.remove();
        continue;
      }
      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim();
        if (name.startsWith('on')) {
          child.removeAttribute(attr.name);
        } else if (
          (name === 'href' || name === 'src' || name === 'action') &&
          /^(javascript|vbscript):/i.test(val)
        ) {
          child.removeAttribute(attr.name);
        } else if (name === 'src' && /^data:(?!image\/(png|jpe?g|gif|webp|bmp|svg\+xml);)/i.test(val)) {
          child.removeAttribute(attr.name);
        }
      }
      walk(child);
    }
  };

  walk(doc.body);
  return doc.body.innerHTML;
}

export function extractPlainTextFromHtml(html: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const blocks = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'TR', 'BLOCKQUOTE', 'PRE']);
  const out: string[] = [];

  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out.push(node.textContent ?? '');
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (el.tagName === 'BR') {
      out.push('\n');
      return;
    }
    if (el.tagName === 'HR') {
      out.push('\n---\n');
      return;
    }
    if (el.tagName === 'LI') out.push('• ');
    for (const child of Array.from(el.childNodes)) {
      visit(child);
      if (el.tagName === 'TR' && (child.nodeName === 'TD' || child.nodeName === 'TH')) {
        out.push('\t');
      }
    }
    if (blocks.has(el.tagName)) out.push('\n');
  };

  visit(doc.body);
  return out
    .join('')
    .replace(/\u00a0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function countWordsFromHtml(html: string): number {
  const text = extractPlainTextFromHtml(html);
  if (!text) return 0;
  return text.split(/\s+/).filter(Boolean).length;
}

function countSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return 0;
  if (clean.length <= 3) return 1;
  const trimmed = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

export function computeDocumentStats(html: string): DocumentStats {
  const text = extractPlainTextFromHtml(html);
  const wordsArr = text ? text.split(/\s+/).filter(Boolean) : [];
  const words = wordsArr.length;
  const characters = text.length;
  const charactersNoSpaces = text.replace(/\s+/g, '').length;
  const sentences = text ? Math.max(1, (text.match(/[.!?]+(?:\s|$)/g) || []).length || (words > 0 ? 1 : 0)) : 0;
  const paragraphs = text
    ? text.split(/\n+/).map((p) => p.trim()).filter(Boolean).length
    : 0;

  const readingTimeMin = words === 0 ? 0 : Math.max(1, Math.ceil(words / 220));
  const speakingTimeMin = words === 0 ? 0 : Math.max(1, Math.ceil(words / 135));

  const syllables = wordsArr.reduce((sum, w) => sum + countSyllables(w), 0);
  const rawFlesch =
    words > 0 && sentences > 0
      ? 206.835 - 1.015 * (words / sentences) - 84.6 * (syllables / words)
      : 0;
  const fleschScore = words === 0 ? 0 : Math.max(0, Math.min(100, Math.round(rawFlesch)));

  let readingLevel = '—';
  if (words > 0) {
    if (fleschScore >= 80) readingLevel = 'Easy (Grade 6)';
    else if (fleschScore >= 65) readingLevel = 'Plain English';
    else if (fleschScore >= 50) readingLevel = 'Standard (High School)';
    else if (fleschScore >= 30) readingLevel = 'College Level';
    else readingLevel = 'Technical / Academic';
  }

  const freq = new Map<string, number>();
  for (const w of wordsArr) {
    const clean = w.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, '');
    if (clean.length < 3 || STOP_WORDS.has(clean) || /^\d+$/.test(clean)) continue;
    freq.set(clean, (freq.get(clean) || 0) + 1);
  }
  const topKeywords = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([word, count]) => ({ word, count }));

  return {
    words,
    characters,
    charactersNoSpaces,
    sentences,
    paragraphs,
    readingTimeMin,
    speakingTimeMin,
    fleschScore,
    readingLevel,
    topKeywords,
  };
}

export function extractOutlineFromRoot(root: HTMLElement | null): OutlineItem[] {
  if (!root) return [];
  const headings = Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6'));
  return headings
    .map((el, index) => ({
      id: el.id || `heading-${index}`,
      level: Number(el.tagName[1]) || 1,
      text: (el.textContent || '').trim() || '(Empty heading)',
      index,
    }))
    .filter((h) => h.text.length > 0);
}

/** Escape plain text safely for HTML insertion. */
export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Convert basic GitHub-flavored Markdown to clean rich HTML for document import. */
export function markdownToHtml(md: string): string {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inCode = false;
  let codeBuf: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let i = 0;

  const flushList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = null;
    }
  };

  const inline = (s: string): string => {
    let t = escapeHtml(s);
    t = t.replace(/`([^`]+)`/g, '<code style="background:#f1f5f9;padding:1px 4px;border-radius:3px;font-family:\'Courier New\',monospace;">$1</code>');
    t = t.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt, url) => {
      const safe = /^(https?:|data:image\/)/i.test(url.trim()) ? url.trim() : '';
      return safe ? `<img src="${safe}" alt="${alt}" style="max-width:100%;height:auto;" />` : '';
    });
    t = t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, text, url) => {
      const safe = /^(https?:|mailto:|#)/i.test(url.trim()) ? url.trim() : '#';
      return `<a href="${safe}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;text-decoration:underline;">${text}</a>`;
    });
    t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    t = t.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    t = t.replace(/~~([^~]+)~~/g, '<s>$1</s>');
    t = t.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    t = t.replace(/_([^_]+)_/g, '<em>$1</em>');
    return t;
  };

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim().startsWith('```')) {
      flushList();
      if (inCode) {
        out.push(`<pre style="background:#f8fafc;border:1px solid #e2e8f0;padding:10px 12px;border-radius:6px;font-family:'Courier New',monospace;font-size:9.5pt;white-space:pre-wrap;">${escapeHtml(codeBuf.join('\n'))}</pre>`);
        codeBuf = [];
        inCode = false;
      } else {
        inCode = true;
      }
      i++;
      continue;
    }

    if (inCode) {
      codeBuf.push(line);
      i++;
      continue;
    }

    if (/^\s*$/.test(line)) {
      flushList();
      i++;
      continue;
    }

    // Markdown table
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])) {
      flushList();
      const splitRow = (r: string) =>
        r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const headers = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(splitRow(lines[i]));
        i++;
      }
      out.push('<table style="width:100%;border-collapse:collapse;margin:10px 0;"><thead><tr>');
      headers.forEach((h) => out.push(`<th style="border:1px solid #cbd5e1;padding:7px;background:#f1f5f9;text-align:left;">${inline(h)}</th>`));
      out.push('</tr></thead><tbody>');
      rows.forEach((row) => {
        out.push('<tr>');
        headers.forEach((_, ci) => out.push(`<td style="border:1px solid #cbd5e1;padding:7px;">${inline(row[ci] || '')}</td>`));
        out.push('</tr>');
      });
      out.push('</tbody></table>');
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line.trim())) {
      flushList();
      out.push('<hr>');
      i++;
      continue;
    }

    const hMatch = line.match(/^(#{1,6})\s+(.*)$/);
    if (hMatch) {
      flushList();
      const lvl = hMatch[1].length;
      out.push(`<h${lvl}>${inline(hMatch[2])}</h${lvl}>`);
      i++;
      continue;
    }

    const bqMatch = line.match(/^>\s?(.*)$/);
    if (bqMatch) {
      flushList();
      out.push(`<blockquote style="border-left:4px solid #2563eb;background:#f8fafc;padding:8px 12px;margin:10px 0;">${inline(bqMatch[1])}</blockquote>`);
      i++;
      continue;
    }

    const ulMatch = line.match(/^\s*[-*+]\s+(.*)$/);
    if (ulMatch) {
      if (listType !== 'ul') {
        flushList();
        out.push('<ul>');
        listType = 'ul';
      }
      out.push(`<li>${inline(ulMatch[1])}</li>`);
      i++;
      continue;
    }

    const olMatch = line.match(/^\s*\d+\.\s+(.*)$/);
    if (olMatch) {
      if (listType !== 'ol') {
        flushList();
        out.push('<ol>');
        listType = 'ol';
      }
      out.push(`<li>${inline(olMatch[1])}</li>`);
      i++;
      continue;
    }

    flushList();
    out.push(`<p>${inline(line)}</p>`);
    i++;
  }

  flushList();
  if (inCode && codeBuf.length > 0) {
    out.push(`<pre>${escapeHtml(codeBuf.join('\n'))}</pre>`);
  }
  return out.join('\n') || '<p><br></p>';
}

/** Convert rich HTML document to clean GitHub-Flavored Markdown. */
export function htmlToMarkdown(html: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  const nodeToMd = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/\u00a0/g, ' ');
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const inner = () => Array.from(el.childNodes).map(nodeToMd).join('');

    switch (tag) {
      case 'h1': return `# ${inner().trim()}\n\n`;
      case 'h2': return `## ${inner().trim()}\n\n`;
      case 'h3': return `### ${inner().trim()}\n\n`;
      case 'h4': return `#### ${inner().trim()}\n\n`;
      case 'h5': return `##### ${inner().trim()}\n\n`;
      case 'h6': return `###### ${inner().trim()}\n\n`;
      case 'p': {
        const text = inner().trim();
        return text ? `${text}\n\n` : '';
      }
      case 'br': return '\n';
      case 'hr': return `---\n\n`;
      case 'strong':
      case 'b': {
        const v = inner();
        return v.trim() ? `**${v.trim()}**` : v;
      }
      case 'em':
      case 'i': {
        const v = inner();
        return v.trim() ? `*${v.trim()}*` : v;
      }
      case 's':
      case 'strike':
      case 'del': {
        const v = inner();
        return v.trim() ? `~~${v.trim()}~~` : v;
      }
      case 'code':
        if (el.parentElement?.tagName.toLowerCase() === 'pre') return el.textContent ?? '';
        return `\`${el.textContent ?? ''}\``;
      case 'pre':
        return `\`\`\`\n${(el.textContent ?? '').trim()}\n\`\`\`\n\n`;
      case 'a': {
        const href = el.getAttribute('href') || '';
        const text = inner().trim() || href;
        return href ? `[${text}](${href})` : text;
      }
      case 'img': {
        const src = el.getAttribute('src') || '';
        const alt = el.getAttribute('alt') || 'image';
        return src ? `![${alt}](${src})` : '';
      }
      case 'blockquote':
        return inner()
          .trim()
          .split('\n')
          .map((l) => `> ${l}`)
          .join('\n') + '\n\n';
      case 'ul':
        return Array.from(el.children)
          .filter((c) => c.tagName.toLowerCase() === 'li')
          .map((li) => `- ${Array.from(li.childNodes).map(nodeToMd).join('').trim()}`)
          .join('\n') + '\n\n';
      case 'ol':
        return Array.from(el.children)
          .filter((c) => c.tagName.toLowerCase() === 'li')
          .map((li, idx) => `${idx + 1}. ${Array.from(li.childNodes).map(nodeToMd).join('').trim()}`)
          .join('\n') + '\n\n';
      case 'table': {
        const rows = Array.from(el.querySelectorAll('tr'));
        if (rows.length === 0) return '';
        const matrix = rows.map((tr) =>
          Array.from(tr.querySelectorAll('th, td')).map((cell) =>
            Array.from(cell.childNodes).map(nodeToMd).join('').trim().replace(/\n+/g, ' ').replace(/\|/g, '\\|')
          )
        );
        const colCount = Math.max(...matrix.map((r) => r.length), 1);
        const padRow = (r: string[]) => Array.from({ length: colCount }, (_, i) => r[i] || '');
        const head = `| ${padRow(matrix[0]).join(' | ')} |`;
        const sep = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
        const body = matrix.slice(1).map((r) => `| ${padRow(r).join(' | ')} |`);
        return [head, sep, ...body].join('\n') + '\n\n';
      }
      default:
        return inner();
    }
  };

  return Array.from(doc.body.childNodes)
    .map(nodeToMd)
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
