/**
 * Secure short-lived IndexedDB file handoff bridge for passing uploaded files
 * from Smart File Assistant to existing LoveYouTools tools without ever putting
 * file contents in URLs or transmitting anything to external servers.
 */

const DB_NAME = 'loveyoutools_sfa_handoff_v1';
const STORE_NAME = 'batches';
const DB_VERSION = 1;
const HANDOFF_TTL_MS = 15 * 60 * 1000; // 15 minutes
const PENDING_KEY_PREFIX = 'lyt_sfa_pending_';
const FALLBACK_KEY = 'lyt_sfa_last_handoff';

export interface StoredHandoffFile {
  name: string;
  type: string;
  lastModified: number;
  blob: Blob;
}

export interface HandoffBatchRecord {
  id: string;
  targetToolId: string;
  createdAt: number;
  files: StoredHandoffFile[];
}

export function sanitizeFileName(rawName: string, fallback = 'file'): string {
  const base = (rawName || fallback)
    .replace(/\\/g, '/')
    .split('/')
    .pop() || fallback;
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 140);
  return cleaned || fallback;
}

function generateToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sfa_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function openHandoffDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function closeSafely(db: IDBDatabase | null) {
  try {
    db?.close();
  } catch {
    // Ignore close errors
  }
}

export async function clearExpiredHandoffs(): Promise<void> {
  const db = await openHandoffDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      const now = Date.now();
      req.onsuccess = () => {
        const rows = (req.result || []) as HandoffBatchRecord[];
        for (const row of rows) {
          if (!row || now - row.createdAt > HANDOFF_TTL_MS) {
            store.delete(row.id);
          }
        }
      };
      tx.oncomplete = () => {
        closeSafely(db);
        resolve();
      };
      tx.onerror = () => {
        closeSafely(db);
        resolve();
      };
    } catch {
      closeSafely(db);
      resolve();
    }
  });
}

export async function saveHandoffFiles(
  targetToolId: string,
  files: File[]
): Promise<{ token: string | null; ok: boolean }> {
  if (!files || files.length === 0) return { token: null, ok: false };
  const normalizedId = targetToolId.toLowerCase();
  const token = generateToken();
  const record: HandoffBatchRecord = {
    id: token,
    targetToolId: normalizedId,
    createdAt: Date.now(),
    files: files.map((file) => ({
      name: sanitizeFileName(file.name, 'uploaded-file'),
      type: file.type || 'application/octet-stream',
      lastModified: file.lastModified || Date.now(),
      blob: file.slice(0, file.size, file.type || 'application/octet-stream'),
    })),
  };

  await clearExpiredHandoffs();

  const db = await openHandoffDb();
  if (!db) return { token: null, ok: false };

  const stored = await new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => {
        closeSafely(db);
        resolve(true);
      };
      tx.onerror = () => {
        closeSafely(db);
        resolve(false);
      };
    } catch {
      closeSafely(db);
      resolve(false);
    }
  });

  if (!stored) return { token: null, ok: false };

  try {
    sessionStorage.setItem(`${PENDING_KEY_PREFIX}${normalizedId}`, token);
    sessionStorage.setItem(
      FALLBACK_KEY,
      JSON.stringify({ token, targetToolId: normalizedId, createdAt: record.createdAt })
    );
  } catch {
    // URL query param fallback still works if sessionStorage is restricted
  }

  return { token, ok: true };
}

function getPendingTokenForTool(targetToolId: string): string | null {
  const normalizedId = targetToolId.toLowerCase();
  try {
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get('sfa');
    if (urlToken) return urlToken;
  } catch {
    // Ignore URL errors
  }

  try {
    const storedToken = sessionStorage.getItem(`${PENDING_KEY_PREFIX}${normalizedId}`);
    if (storedToken) return storedToken;
  } catch {
    // Ignore storage errors
  }

  return null;
}

async function readRecordByToken(token: string, removeAfterRead: boolean): Promise<HandoffBatchRecord | null> {
  const db = await openHandoffDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, removeAfterRead ? 'readwrite' : 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(token);
      let found: HandoffBatchRecord | null = null;
      req.onsuccess = () => {
        const rec = req.result as HandoffBatchRecord | undefined;
        if (rec && Date.now() - rec.createdAt <= HANDOFF_TTL_MS) {
          found = rec;
        }
        if (removeAfterRead) {
          store.delete(token);
        }
      };
      tx.oncomplete = () => {
        closeSafely(db);
        resolve(found);
      };
      tx.onerror = () => {
        closeSafely(db);
        resolve(null);
      };
    } catch {
      closeSafely(db);
      resolve(null);
    }
  });
}

function clearPendingPointer(targetToolId: string) {
  const normalizedId = targetToolId.toLowerCase();
  try {
    sessionStorage.removeItem(`${PENDING_KEY_PREFIX}${normalizedId}`);
  } catch {
    // Ignore storage errors
  }
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('sfa')) {
      url.searchParams.delete('sfa');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }
  } catch {
    // Ignore history API errors
  }
}

function hydrateFiles(record: HandoffBatchRecord): File[] {
  return record.files.map(
    (entry) =>
      new File([entry.blob], sanitizeFileName(entry.name), {
        type: entry.type || entry.blob.type || 'application/octet-stream',
        lastModified: entry.lastModified || Date.now(),
      })
  );
}

/**
 * Peeks at pending handoff files for a tool without deleting them.
 */
export async function peekHandoffFiles(targetToolId: string): Promise<File[] | null> {
  const token = getPendingTokenForTool(targetToolId);
  if (!token) return null;
  const record = await readRecordByToken(token, false);
  if (!record || record.targetToolId !== targetToolId.toLowerCase()) return null;
  return hydrateFiles(record);
}

/**
 * Consumes pending handoff files for a tool and removes the temporary IndexedDB record.
 */
export async function consumeHandoffFiles(targetToolId: string): Promise<File[] | null> {
  const normalizedId = targetToolId.toLowerCase();
  const token = getPendingTokenForTool(normalizedId);
  if (!token) return null;

  const record = await readRecordByToken(token, false);
  if (!record || record.targetToolId !== normalizedId) {
    return null;
  }

  await readRecordByToken(token, true);
  clearPendingPointer(normalizedId);
  return hydrateFiles(record);
}
