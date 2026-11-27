import { ProcessingHistoryEntry, SavedLibraryPhoto, StudioProjectRecord } from '../types/studio';

const DB_NAME = 'photo_studio_idb';
const DB_VERSION = 1;
const STORE_PHOTOS = 'photos';
const STORE_PROJECTS = 'projects';
const STORE_HISTORY = 'history';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser context.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PHOTOS)) {
        db.createObjectStore(STORE_PHOTOS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_HISTORY)) {
        db.createObjectStore(STORE_HISTORY, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB operation failed'));
  });
}

export async function getAllLibraryPhotos(): Promise<SavedLibraryPhoto[]> {
  try {
    const rows = await withStore<SavedLibraryPhoto[]>(STORE_PHOTOS, 'readonly', (s) => s.getAll());
    return rows.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function saveLibraryPhoto(photo: SavedLibraryPhoto): Promise<void> {
  await withStore(STORE_PHOTOS, 'readwrite', (s) => s.put(photo));
}

export async function deleteLibraryPhoto(id: string): Promise<void> {
  await withStore(STORE_PHOTOS, 'readwrite', (s) => s.delete(id));
}

export async function getAllProjects(): Promise<StudioProjectRecord[]> {
  try {
    const rows = await withStore<StudioProjectRecord[]>(STORE_PROJECTS, 'readonly', (s) => s.getAll());
    return rows.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function saveProjectRecord(project: StudioProjectRecord): Promise<void> {
  await withStore(STORE_PROJECTS, 'readwrite', (s) => s.put(project));
}

export async function deleteProjectRecord(id: string): Promise<void> {
  await withStore(STORE_PROJECTS, 'readwrite', (s) => s.delete(id));
}

export async function getAllHistoryEntries(): Promise<ProcessingHistoryEntry[]> {
  try {
    const rows = await withStore<ProcessingHistoryEntry[]>(STORE_HISTORY, 'readonly', (s) => s.getAll());
    return rows.sort((a, b) => b.date - a.date);
  } catch {
    return [];
  }
}

export async function saveHistoryEntry(entry: ProcessingHistoryEntry): Promise<void> {
  await withStore(STORE_HISTORY, 'readwrite', (s) => s.put(entry));
}

export async function clearAllHistoryEntries(): Promise<void> {
  await withStore(STORE_HISTORY, 'readwrite', (s) => s.clear());
}

export async function clearAllLocalImageStores(): Promise<void> {
  await withStore(STORE_PHOTOS, 'readwrite', (s) => s.clear());
  await withStore(STORE_PROJECTS, 'readwrite', (s) => s.clear());
  await withStore(STORE_HISTORY, 'readwrite', (s) => s.clear());
}

export async function estimateStorageUsage(): Promise<{ usedBytes: number; quotaBytes: number }> {
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      return {
        usedBytes: est.usage ?? 0,
        quotaBytes: est.quota ?? 0,
      };
    }
  } catch {
    // ignore
  }
  return { usedBytes: 0, quotaBytes: 0 };
}
