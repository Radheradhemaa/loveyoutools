import { tools } from '../data/tools';

export type RecentToolItem = (typeof tools)[number];

const STORAGE_KEY = 'sonupix-recent-tools';
const EVENT_NAME = 'sonupix-recent-tools-updated';
const MAX_RECENT = 10;

export function getRecentToolIds(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const validIds = new Set(tools.map((t) => t.id));
    return parsed
      .filter((id): id is string => typeof id === 'string' && validIds.has(id))
      .slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

export function getRecentTools(): RecentToolItem[] {
  const ids = getRecentToolIds();
  const byId = new Map(tools.map((t) => [t.id, t]));
  return ids.map((id) => byId.get(id)).filter((t): t is RecentToolItem => Boolean(t));
}

export function recordRecentTool(toolId: string): void {
  if (!toolId) return;
  try {
    const prev = getRecentToolIds().filter((id) => id !== toolId);
    const next = [toolId, ...prev].slice(0, MAX_RECENT);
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
