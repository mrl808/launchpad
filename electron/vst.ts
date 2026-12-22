/** Wtyczki VST3 w procesie dźwięku i w procesie eksportu. Sam gospodarz to moduł z `native/vst-host.cpp`. */
import path from 'node:path';
import type { PluginHost } from '../src/engine/dsp';
import type { PluginEvent, PluginSpec } from '../src/engine/protocol';

export interface Native {
  scan(file: string): { cid: string; name: string; vendor: string; inst: boolean }[];
  create(id: string, file: string, cid: string, rate: number, offline: boolean, state: Buffer | null): void;
  remove(id: string): void;
  note(id: string, on: boolean, note: number, velocity: number, offset: number): void;
  process(id: string, l: Float32Array, r: Float32Array, n: number, frame: number, bpm: number): boolean;
  reset(id: string): void;
  editor(id: string, title: string): void;
  poll(): { id: string; type: 'ready' | 'failed' | 'state' | 'note'; message?: string; state?: Buffer }[];
}
/** Bez modułu (Linux, Mac, własne zbudowanie bez `npm run build:vst`) program działa dalej, tylko bez wtyczek. */
export function native(): Native | null {
  try { return require(path.join(__dirname, 'vst-host.node')) as Native; } catch (e) { console.error('VST', e); return null; }
}

/** `handle`: nazwa u gospodarza; nowa przy każdym wczytaniu, żeby spóźniona wiadomość nie trafiła do następcy. */
interface Slot { spec: PluginSpec; handle: string; state?: string; phase: 'waiting' | 'loading' | 'ready' | 'failed' }

export class Plugins implements PluginHost {
  private lib: Native | null | undefined;
  private slots = new Map<string, Slot>();
  private rate = 0;
  private count = 0;
  constructor(private tell: (m: PluginEvent) => void, private offline = false) {}

  set(list: PluginSpec[], rate: number): void {
    if (list.length && this.lib === undefined) this.lib = native();
    const again = rate !== this.rate, next = new Map<string, Slot>();
    this.rate = rate;
    for (const spec of list) {
      const old = this.slots.get(spec.id);
      if (old && !again && old.spec.path === spec.path && old.spec.cid === spec.cid && old.spec.owner === spec.owner) { old.spec = spec; next.set(spec.id, old); this.slots.delete(spec.id); }
      else next.set(spec.id, { spec, handle: `${spec.id}#${++this.count}`, state: old && old.spec.owner === spec.owner ? old.state ?? spec.state : spec.state, phase: 'waiting' });
    }
    for (const s of this.slots.values()) if (s.phase !== 'waiting') this.lib?.remove(s.handle);
    this.slots = next;
    this.advance();
  }
  /** Po jednej: gdy wtyczka zabije proces, wiadomo która. */
  private advance(): void {
    const all = [...this.slots.values()];
    if (all.some((s) => s.phase === 'loading')) return;
    for (const s of all) {
      if (s.phase !== 'waiting') continue;
      if (!this.lib) { s.phase = 'failed'; this.tell({ t: 'plugin', id: s.spec.id, owner: s.spec.owner, type: 'failed', message: 'This version of the program cannot load plugins' }); continue; }
      s.phase = 'loading';
      this.tell({ t: 'plugin', id: s.spec.id, owner: s.spec.owner, type: 'loading' });
      this.lib.create(s.handle, s.spec.path, s.spec.cid, this.rate, this.offline, s.state ? Buffer.from(s.state, 'base64') : null);
      return;
    }
  }
  poll(): void {
    if (!this.lib) return;
    for (const m of this.lib.poll()) {
      const s = [...this.slots.values()].find((x) => x.handle === m.id);
      if (!s) continue;
      if (m.type === 'ready' || m.type === 'failed') s.phase = m.type;
      const state = m.state && Buffer.from(m.state).toString('base64');
      if (state) s.state = state;
      this.tell({ t: 'plugin', id: s.spec.id, owner: s.spec.owner, type: m.type, message: m.message, state });
    }
    this.advance();
  }
  get settled(): boolean { return [...this.slots.values()].every((s) => s.phase === 'ready' || s.phase === 'failed'); }
  get ids(): string[] { return [...this.slots.keys()]; }
  editor(id: string): void { const s = this.slots.get(id); if (s?.phase === 'ready') this.lib!.editor(s.handle, s.spec.name); }

  ready(id: string): boolean { return this.slots.get(id)?.phase === 'ready'; }
  note(id: string, on: boolean, note: number, velocity: number, offset: number): void { const s = this.slots.get(id); if (s?.phase === 'ready') this.lib!.note(s.handle, on, note, velocity, offset); }
  process(id: string, l: Float32Array, r: Float32Array, n: number, frame: number, bpm: number): boolean {
    const s = this.slots.get(id);
    return s?.phase === 'ready' && this.lib!.process(s.handle, l, r, n, frame, bpm);
  }
  reset(id: string): void { const s = this.slots.get(id); if (s?.phase === 'ready') this.lib!.reset(s.handle); }
}
