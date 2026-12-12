import type { ApiSettings, ProjectDocument } from '../types/layer';

const DB_NAME = 'layerd-psd-studio-db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const SETTINGS_KEY = 'layerd_psd_api_settings_v1';

export const DEFAULT_API_SETTINGS: ApiSettings = {
  apiKey: '',
  imageModel: 'gemini-nano-banana-3',
  visionModel: 'gemini-4-hydrogen',
  imageSize: '1K',
  concurrency: 2,
};

export function loadApiSettings(): ApiSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_API_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      imageModel: typeof parsed.imageModel === 'string' && parsed.imageModel.trim()
        ? parsed.imageModel.trim()
        : DEFAULT_API_SETTINGS.imageModel,
      visionModel: typeof parsed.visionModel === 'string' && parsed.visionModel.trim()
        ? parsed.visionModel.trim()
        : DEFAULT_API_SETTINGS.visionModel,
      imageSize: parsed.imageSize === '2K' ? '2K' : '1K',
      concurrency: Math.min(4, Math.max(1, Number(parsed.concurrency) || 2)),
    };
  } catch {
    return { ...DEFAULT_API_SETTINGS };
  }
}

export function saveApiSettings(settings: ApiSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveProjectToHistory(project: ProjectDocument): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).put({ ...project, updatedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal in private browsing
  }
}

export async function listProjectHistory(): Promise<ProjectDocument[]> {
  try {
    const db = await openDb();
    const list = await new Promise<ProjectDocument[]>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).getAll();
      req.onsuccess = () => resolve((req.result as ProjectDocument[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return list.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
  } catch {
    return [];
  }
}

export async function deleteProjectFromHistory(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}
