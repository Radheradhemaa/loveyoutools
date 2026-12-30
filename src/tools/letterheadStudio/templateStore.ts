import type { LetterheadAsset } from './types';

const DB_NAME = 'loveyoutools_letterhead_studio';
const STORE_NAME = 'templates';
const DB_VERSION = 1;
const DEFAULT_KEY = 'smart_letterhead_default_id';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB unavailable'));
  });
}

export async function saveLetterheadTemplate(asset: LetterheadAsset): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({
        ...asset,
        savedAt: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Graceful fallback if IndexedDB is blocked in private browsing
  }
}

export async function listLetterheadTemplates(): Promise<LetterheadAsset[]> {
  try {
    const db = await openDb();
    const rows = await new Promise<LetterheadAsset[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as LetterheadAsset[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  } catch {
    return [];
  }
}

export async function deleteLetterheadTemplate(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    if (getDefaultTemplateId() === id) {
      setDefaultTemplateId(null);
    }
  } catch {
    // Ignore storage errors
  }
}

export function setDefaultTemplateId(id: string | null): void {
  try {
    if (id) {
      sessionStorage.setItem(DEFAULT_KEY, id);
    } else {
      sessionStorage.removeItem(DEFAULT_KEY);
    }
  } catch {
    // Ignore sessionStorage restrictions
  }
}

export function getDefaultTemplateId(): string | null {
  try {
    return sessionStorage.getItem(DEFAULT_KEY);
  } catch {
    return null;
  }
}
