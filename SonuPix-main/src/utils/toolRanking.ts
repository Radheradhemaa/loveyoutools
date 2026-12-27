import { tools, type ToolDefinition } from '../data/tools';

export type ToolItem = ToolDefinition;

/**
 * Returns all image tools sorted with flagship/popular tools first,
 * preserving curated order within each tier.
 */
export function getRankedTools(): ToolItem[] {
  const indexed = tools.map((tool, index) => ({ tool, index }));
  indexed.sort((a, b) => {
    const aPop = a.tool.popular ? 1 : 0;
    const bPop = b.tool.popular ? 1 : 0;
    if (aPop !== bPop) return bPop - aPop;
    return a.index - b.index;
  });
  return indexed.map((entry) => entry.tool);
}

/**
 * Returns top popular image tools up to the requested limit.
 */
export function getTrendingTools(limit = 8): ToolItem[] {
  return tools.filter((t) => t.popular).slice(0, limit);
}
