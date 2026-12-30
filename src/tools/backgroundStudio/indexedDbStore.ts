import type { PhotoEditState, SavedUserBackground } from './types';

const DB_NAME = 'LoveYouBgStudioDB';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_BACKGROUNDS = 'backgrounds';
const STORE_META = 'meta';

const ACTIVE_PHOTO_KEY = 'active-photo-project';
const FAVORITES_KEY = 'favorite-bg-ids';

export interface StoredPhotoProject {
  id: string;
  fileName: string;
  width: number;
  height: number;
  originalBlob: Blob;
  maskBytes: Uint8ClampedArray | null;
  maskWidth: number;
  maskHeight: number;
  state: PhotoEditState;
  updatedAt: number;
}

function openStudioDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_BACKGROUNDS)) {
          db.createObjectStore(STORE_BACKGROUNDS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveActivePhotoProject(
  project: Omit<StoredPhotoProject, 'id' | 'updatedAt'>
): Promise<boolean> {
  const db = await openStudioDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      const store = tx.objectStore(STORE_PROJECTS);
      const record: StoredPhotoProject = {
        ...project,
        id: ACTIVE_PHOTO_KEY,
        updatedAt: Date.now(),
      };
      store.put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function loadActivePhotoProject(): Promise<StoredPhotoProject | null> {
  const db = await openStudioDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).get(ACTIVE_PHOTO_KEY);
      req.onsuccess = () => resolve((req.result as StoredPhotoProject) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function clearActivePhotoProject(): Promise<void> {
  const db = await openStudioDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).delete(ACTIVE_PHOTO_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveUserBackground(item: SavedUserBackground): Promise<boolean> {
  const db = await openStudioDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_BACKGROUNDS, 'readwrite');
      tx.objectStore(STORE_BACKGROUNDS).put(item);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function listUserBackgrounds(): Promise<SavedUserBackground[]> {
  const db = await openStudioDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_BACKGROUNDS, 'readonly');
      const req = tx.objectStore(STORE_BACKGROUNDS).getAll();
      req.onsuccess = () => {
        const list = (req.result as SavedUserBackground[]) || [];
        list.sort((a, b) => b.createdAt - a.createdAt);
        resolve(list);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function deleteUserBackground(id: string): Promise<boolean> {
  const db = await openStudioDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_BACKGROUNDS, 'readwrite');
      tx.objectStore(STORE_BACKGROUNDS).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function loadFavoriteBackgroundIds(): Promise<string[]> {
  const db = await openStudioDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get(FAVORITES_KEY);
      req.onsuccess = () => {
        const val = req.result as { key: string; ids: string[] } | undefined;
        resolve(Array.isArray(val?.ids) ? val.ids : []);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveFavoriteBackgroundIds(ids: string[]): Promise<void> {
  const db = await openStudioDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put({ key: FAVORITES_KEY, ids });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
