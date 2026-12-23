import { tools } from '../data/tools';

export type ToolItem = (typeof tools)[number];

/**
 * Returns tools for a category (or 'all') sorted ranking-wise:
 * popular/flagship tools first, preserving curated order within each tier.
 */
export function getRankedTools(categoryId = 'all'): ToolItem[] {
  const pool = categoryId === 'all' ? tools : tools.filter((t) => t.c === categoryId);
  const indexed = pool.map((tool, index) => ({ tool, index }));
  indexed.sort((a, b) => {
    const aPop = (a.tool as { popular?: boolean }).popular ? 1 : 0;
    const bPop = (b.tool as { popular?: boolean }).popular ? 1 : 0;
    if (aPop !== bPop) return bPop - aPop;
    return a.index - b.index;
  });
  return indexed.map((entry) => entry.tool);
}

/**
 * Returns top trending tools (scoped to category if selected, falling back to top global trending if sparse).
 */
export function getTrendingTools(categoryId = 'all', limit = 8): ToolItem[] {
  const categoryPopular =
    categoryId === 'all'
      ? tools.filter((t) => (t as { popular?: boolean }).popular)
      : tools.filter((t) => t.c === categoryId && (t as { popular?: boolean }).popular);

  if (categoryId === 'all' || categoryPopular.length >= limit) {
    return categoryPopular.slice(0, limit);
  }

  const seen = new Set(categoryPopular.map((t) => t.id));
  const extra = tools.filter((t) => (t as { popular?: boolean }).popular && !seen.has(t.id));
  return [...categoryPopular, ...extra].slice(0, limit);
}
