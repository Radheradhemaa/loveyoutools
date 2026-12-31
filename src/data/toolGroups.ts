import { categories, tools } from './tools';

export type ToolItem = (typeof tools)[number];

export const TOOL_MAP = new Map<string, ToolItem>(tools.map((t) => [t.id, t]));
export const CATEGORY_NAME_MAP = new Map<string, string>(categories.map((c) => [c.id, c.name]));
export const CATEGORY_ID_SET = new Set<string>(categories.map((c) => c.id));

export const AI_TOOL_IDS = [
  'background-remover',
  'background-changer',
  'ai-photo-enhancer',
  'ai-text-humanizer',
  'smart-file-assistant',
  'image-to-text',
  'image-watermark-remover',
];

export const FINANCE_CALC_IDS = [
  'gst-calculator-india',
  'home-loan-emi-calculator',
  'loan-emi-calculator',
  'car-loan-emi-calculator',
  'personal-loan-emi-calculator',
  'fd-calculator',
  'rd-calculator',
  'ppf-calculator',
  'epf-calculator',
  'gratuity-calculator',
  'salary-calculator',
  'compound-interest-calculator',
  'gst-calculator',
  'discount-calculator',
  'profit-margin-calculator',
  'break-even-calculator',
];

export const HEALTH_CALC_IDS = [
  'bmi-calculator',
  'pregnancy-calculator',
  'due-date-calculator',
  'ovulation-calculator',
  'period-calculator',
  'pregnancy-weight-gain-calculator',
  'pregnancy-conception-calculator',
  'conception-calculator',
];

export const PRODUCTIVITY_TOOL_IDS = [
  'docs-editor',
  'resume-maker',
  'word-to-one-page',
  'smart-letterhead-studio',
  'pdf-invoice-generator',
  'visiting-card-designer',
  'id-card-maker',
  'calendar-maker',
  'school-admit-card-maker',
  'marriage-biodata-maker',
  'affidavit-draft-maker',
  'stamp-designer',
];

export const RECENTLY_ADDED_IDS = [
  'smart-letterhead-studio',
  'word-to-one-page',
  'government-form-photo-checker',
  'sticker-sheet-maker',
  'photo-mosaic-maker',
  'pdf-signature-studio',
  'pdf-form-filler',
  'pdf-redaction-tool',
];

export const QUICK_ACTION_IDS = [
  'jpg-to-pdf',
  'pdf-to-jpg',
  'image-compressor',
  'passport-photo-maker',
  'background-remover',
  'qr-code-generator',
  'government-form-photo-checker',
  'image-resizer',
];

export const POPULAR_SEARCH_SUGGESTIONS = [
  'JPG to PDF',
  'Passport Photo',
  'Merge PDF',
  'Image Compressor',
  'GST Calculator',
  'Background Remover',
];

export function getRealGroupTools(ids: string[]): ToolItem[] {
  return ids.map((id) => TOOL_MAP.get(id)).filter((t): t is ToolItem => Boolean(t));
}

export function getCategoryCount(categoryId: string): number {
  if (categoryId === 'all') return tools.length;
  return tools.filter((t) => t.c === categoryId).length;
}

export function getGroupCount(group: 'ai' | 'finance' | 'health' | 'productivity'): number {
  switch (group) {
    case 'ai':
      return getRealGroupTools(AI_TOOL_IDS).length;
    case 'finance':
      return getRealGroupTools(FINANCE_CALC_IDS).length;
    case 'health':
      return getRealGroupTools(HEALTH_CALC_IDS).length;
    case 'productivity':
      return getRealGroupTools(PRODUCTIVITY_TOOL_IDS).length;
  }
}

export function matchTools(query: string, list: ToolItem[] = tools): ToolItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  const words = q.split(/\s+/).filter(Boolean);
  return list
    .map((t) => {
      const name = t.n.toLowerCase();
      const desc = t.d.toLowerCase();
      const idText = t.id.replace(/-/g, ' ');
      const cat = (CATEGORY_NAME_MAP.get(t.c) || t.c).toLowerCase();
      const ok = words.every(
        (w) => name.includes(w) || desc.includes(w) || idText.includes(w) || cat.includes(w)
      );
      if (!ok) return null;
      let score = 0;
      if (name === q) score += 120;
      else if (idText === q) score += 100;
      else if (name.startsWith(q)) score += 70;
      else if (name.includes(q)) score += 45;
      else if (idText.includes(q)) score += 35;
      else if (cat.includes(q)) score += 20;
      if (t.popular) score += 8;
      return { t, score };
    })
    .filter((x): x is { t: ToolItem; score: number } => Boolean(x))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.t);
}
