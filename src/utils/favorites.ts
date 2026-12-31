import { tools } from '../data/tools';

const STORAGE_KEY = 'lyt-favorites';
const EVENT_NAME = 'lyt-favorites-updated';
const VALID_IDS = new Set(tools.map((t) => t.id));

export function getFavoriteIds(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item === 'string' && VALID_IDS.has(item) && !seen.has(item)) {
        seen.add(item);
        out.push(item);
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function saveFavoriteIds(ids: string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
    window.dispatchEvent(new Event(EVENT_NAME));
  } catch {
    // Ignore storage restrictions
  }
}

export function toggleFavoriteId(toolId: string): { next: string[]; added: boolean } {
  if (!VALID_IDS.has(toolId)) return { next: getFavoriteIds(), added: false };
  const current = getFavoriteIds();
  const exists = current.includes(toolId);
  const next = exists ? current.filter((id) => id !== toolId) : [toolId, ...current];
  saveFavoriteIds(next);
  return { next, added: !exists };
}

export function clearFavorites(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new Event(EVENT_NAME));
  } catch {
    // Ignore storage restrictions
  }
}

export function subscribeFavorites(onChange: () => void): () => void {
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
