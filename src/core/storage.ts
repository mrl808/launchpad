import type { Project } from './types';
export interface SetlistItem { id: string; project: string }
export interface Settings { output: { api: 'web' | 'asio' | 'wasapi'; name: string; frames: number; queue: number }; setlist: SetlistItem[]; current: string; midiOut: string; effect: 'ripple' | 'cross' | 'none' }
export const DEFAULT_SETTINGS: Settings = { output: { api: 'web', name: '', frames: 128, queue: 2 }, setlist: [], current: '', midiOut: '', effect: 'ripple' };

const db = new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('launchpad-studio', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('projects', { keyPath: 'id' }); r.result.createObjectStore('samples'); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function run<T>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  const d = await db;
  return new Promise((ok, no) => {
    const t = d.transaction(stores, mode);
    const r = fn(t);
    t.oncomplete = () => ok(r?.result as T);
    t.onerror = t.onabort = () => no(t.error ?? new Error('Błąd zapisu'));
  });
}
export const store = {
  projects: () => run<Project[]>(['projects'], 'readonly', (t) => t.objectStore('projects').getAll()),
  save: (p: Project) => run(['projects'], 'readwrite', (t) => { t.objectStore('projects').put(p); }),
  saveAll: (p: Project, files: Map<string, Uint8Array>) => run(['projects', 'samples'], 'readwrite', (t) => {
    t.objectStore('projects').put(p);
    for (const [id, b] of files) t.objectStore('samples').put(b, id);
  }),
  sample: (id: string) => run<Uint8Array | undefined>(['samples'], 'readonly', (t) => t.objectStore('samples').get(id)),
  putSample: (id: string, b: Uint8Array) => run(['samples'], 'readwrite', (t) => { t.objectStore('samples').put(b, id); }),
  /** `keep`: sample używane też przez inne projekty (kopie). */
  remove: (p: Project, keep: Set<string>) => run(['projects', 'samples'], 'readwrite', (t) => {
    t.objectStore('projects').delete(p.id);
    for (const id of Object.keys(p.samples)) if (!keep.has(id)) t.objectStore('samples').delete(id);
  }),
  settings(): Settings { try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('settings') ?? '{}') }; } catch { return { ...DEFAULT_SETTINGS }; } },
  saveSettings(s: Settings): void { localStorage.setItem('settings', JSON.stringify(s)); },
};
