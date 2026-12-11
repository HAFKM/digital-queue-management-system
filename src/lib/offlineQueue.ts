import type { QueueSnapshot } from '../types';

export interface OfflineAction {
  id: string;
  endpoint: string;
  body: Record<string, unknown>;
  label: string;
  createdAt: string;
}

const DB_NAME = 'vitalqueue_offline_db';
const STORE_NAME = 'pending_actions';
const SNAPSHOT_KEY = 'vitalqueue_last_snapshot';
const LS_FALLBACK_KEY = 'vitalqueue_pending_actions_fallback';

function openDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function enqueueOfflineAction(
  endpoint: string,
  body: Record<string, unknown>,
  label: string
): Promise<OfflineAction> {
  const action: OfflineAction = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    endpoint,
    body,
    label,
    createdAt: new Date().toISOString(),
  };

  const db = await openDB();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(action);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return action;
    } catch {
      // fall through to localStorage
    }
  }

  const existing = getFallbackActions();
  existing.push(action);
  localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(existing));
  return action;
}

function getFallbackActions(): OfflineAction[] {
  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    return raw ? (JSON.parse(raw) as OfflineAction[]) : [];
  } catch {
    return [];
  }
}

export async function getPendingOfflineActions(): Promise<OfflineAction[]> {
  const db = await openDB();
  if (db) {
    try {
      const actions = await new Promise<OfflineAction[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve((req.result as OfflineAction[]) || []);
        req.onerror = () => reject(req.error);
      });
      return actions.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    } catch {
      // fall through
    }
  }
  return getFallbackActions();
}

export async function removeOfflineAction(id: string): Promise<void> {
  const db = await openDB();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return;
    } catch {
      // fall through
    }
  }
  const next = getFallbackActions().filter((a) => a.id !== id);
  localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(next));
}

export function saveCachedSnapshot(snapshot: QueueSnapshot): void {
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCachedSnapshot(): QueueSnapshot | null {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    return raw ? (JSON.parse(raw) as QueueSnapshot) : null;
  } catch {
    return null;
  }
}
