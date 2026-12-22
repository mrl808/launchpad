import type { SoundApi } from '../engine/client';
import { DEFAULT_FX } from '../engine/dsp';
import { upgrade, type Level, type Project } from './types';
import type { PluginFile } from '../engine/protocol';
import type { GameId, Show } from './games';
import type { Result } from './practice';
export interface SetlistItem { id: string; project: string }
export type Skin = 'glass' | 'matte' | 'flat';
export interface Settings { skin: Skin; padSize: number; keyLabels: boolean; volume: number; output: { api: SoundApi; name: string; frames: number; queue: number; input: number; inputs: number }; setlist: SetlistItem[]; current: string; midiOut: string; effect: 'ripple' | 'cross' | 'none'; midiIn: string; idle: Show | 'none'; level: Level; wait: boolean; results: Record<string, Result[]>; best: Partial<Record<GameId, number>>; updates: boolean; vst: { folders: string[]; list: PluginFile[]; scanned: boolean } }
export const DEFAULT_SETTINGS: Settings = { skin: 'matte', padSize: 1, keyLabels: false, volume: DEFAULT_FX.volume, output: { api: 'web', name: '', frames: 128, queue: 2, input: -1, inputs: 1 }, setlist: [], current: '', midiOut: '', effect: 'ripple', midiIn: 'all', idle: 'none', level: 'medium', wait: true, results: {}, best: {}, updates: true, vst: { folders: [], list: [], scanned: false } };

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
    t.onerror = t.onabort = () => no(t.error ?? new Error('Write error'));
  });
}
export const store = {
  projects: async () => (await run<Project[]>(['projects'], 'readonly', (t) => t.objectStore('projects').getAll())).map(upgrade),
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
  settings(): Settings { try { const s = JSON.parse(localStorage.getItem('settings') ?? '{}'); return { ...DEFAULT_SETTINGS, ...s, output: { ...DEFAULT_SETTINGS.output, ...s.output } }; } catch { return structuredClone(DEFAULT_SETTINGS); } },
  saveSettings(s: Settings): void { localStorage.setItem('settings', JSON.stringify(s)); },
};
