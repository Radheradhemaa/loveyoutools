import { tools } from '../data/tools';

export type RecentToolItem = (typeof tools)[number];

export interface RecentToolEntry {
  id: string;
  name: string;
  lastAccessed: number;
}

export interface RecentToolWithMeta {
  tool: RecentToolItem;
  lastAccessed: number;
}

const STORAGE_KEY = 'lyt-recent-tools';
const EVENT_NAME = 'lyt-recent-tools-updated';
const MAX_RECENT = 10;

const VALID_TOOL_MAP = new Map(tools.map((t) => [t.id, t]));

export function getRecentToolEntries(): RecentToolEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const results: RecentToolEntry[] = [];
    for (const item of parsed) {
      if (typeof item === 'string') {
        const tool = VALID_TOOL_MAP.get(item);
        if (tool && !seen.has(tool.id)) {
          seen.add(tool.id);
          results.push({ id: tool.id, name: tool.n, lastAccessed: Date.now() });
        }
      } else if (item && typeof item === 'object' && 'id' in item) {
        const entry = item as Partial<RecentToolEntry>;
        if (typeof entry.id === 'string') {
          const tool = VALID_TOOL_MAP.get(entry.id);
          if (tool && !seen.has(tool.id)) {
            seen.add(tool.id);
            results.push({
              id: tool.id,
              name: typeof entry.name === 'string' && entry.name.trim() ? entry.name : tool.n,
              lastAccessed:
                typeof entry.lastAccessed === 'number' && Number.isFinite(entry.lastAccessed)
                  ? entry.lastAccessed
                  : Date.now(),
            });
          }
        }
      }
      if (results.length >= MAX_RECENT) break;
    }
    return results;
  } catch {
    return [];
  }
}

export function getRecentToolIds(): string[] {
  return getRecentToolEntries().map((e) => e.id);
}

export function getRecentTools(): RecentToolItem[] {
  return getRecentToolEntries()
    .map((e) => VALID_TOOL_MAP.get(e.id))
    .filter((t): t is RecentToolItem => Boolean(t));
}

export function getRecentToolsWithMeta(): RecentToolWithMeta[] {
  return getRecentToolEntries()
    .map((e) => {
      const tool = VALID_TOOL_MAP.get(e.id);
      return tool ? { tool, lastAccessed: e.lastAccessed } : null;
    })
    .filter((x): x is RecentToolWithMeta => Boolean(x));
}

export function recordRecentTool(toolId: string): void {
  if (!toolId) return;
  const tool = VALID_TOOL_MAP.get(toolId);
  if (!tool) return;
  try {
    const prev = getRecentToolEntries().filter((entry) => entry.id !== toolId);
    const next: RecentToolEntry[] = [
      { id: tool.id, name: tool.n, lastAccessed: Date.now() },
      ...prev,
    ].slice(0, MAX_RECENT);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(EVENT_NAME));
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

export function clearRecentTools(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new Event(EVENT_NAME));
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

export function subscribeRecentTools(onChange: () => void): () => void {
  const handleStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) onChange();
  };
  window.addEventListener(EVENT_NAME, onChange);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(EVENT_NAME, onChange);
    window.removeEventListener('storage', handleStorage);
  };
}

export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  try {
    return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return 'Earlier';
  }
}
