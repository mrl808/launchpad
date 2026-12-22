import type { LedAnim, Project } from './types';
import { LedPlayer, rgb, scale } from './leds';
import { fromLights, newLights, preset, toLights, type Lights, type Preset } from './lights';
import { parseKey, padCell } from './types';

interface Host {
  readonly project: Project; readonly selected: string | null; readonly page: number;
  edit(fn: (p: Project) => void, undo?: boolean): void;
  engine: { now(): number };
}
/** Malowanie świateł pada: siatka pokazuje jedną klatkę, a naciśnięcie zapala albo gasi diodę. */
export class LightEditor {
  /** otwarta karta świateł */
  open = $state(false);
  mode = $state<'pick' | 'paint'>('pick');
  variant = $state(0);
  frame = $state(0);
  color = $state('#00ff00');
  playing = $state(false);
  private player = new LedPlayer();
  private until = 0;
  private erase = false;
  constructor(private app: Host) {}

  get list(): LedAnim[] { return this.app.selected ? this.app.project.leds[this.app.selected] ?? [] : []; }
  /** Puste światła też da się pokazać, ale zapisują się dopiero po pierwszej zmianie. */
  readonly data = $derived.by<Lights>(() => { const a = this.list[this.variant]; return a ? toLights(a) : newLights(); });
  get at(): number { return Math.min(this.frame, this.data.frames.length - 1); }

  /** Wybór innego pada zaczyna od jego pierwszej klatki. */
  reset(): void { this.variant = 0; this.frame = 0; this.stop(); }
  set(l: Lights, undo = true): void {
    const key = this.app.selected, v = this.variant;
    if (!key) return;
    // osobne przypisanie, bo `??=` zwraca surową tablicę i Svelte nie zauważyłby zmiany
    this.app.edit((p) => { p.leds[key] ??= []; p.leds[key][Math.min(v, p.leds[key].length)] = fromLights(l); }, undo);
  }
  change(fn: (l: Lights) => void, undo = true): void { const l = structuredClone($state.snapshot(this.data) as Lights); fn(l); this.set(l, undo); }

  paint(i: number, first = true): void {
    if (i === 8 || !this.app.selected) return;
    this.stop();
    const k = this.at, now = this.data.frames[k].cells[i];
    // jedno pociągnięcie albo maluje, albo gasi, zależnie od pierwszej diody
    if (first) this.erase = !this.color || now === this.color;
    const next = this.erase ? null : this.color;
    if (now !== next) this.change((l) => { l.frames[k].cells[i] = next; }, first);
  }
  usePreset(kind: Preset): void {
    const [, r, c] = parseKey(this.app.selected!);
    this.set(preset(kind, r, c, this.color || '#00ff00')); this.frame = 0; this.mode = 'paint'; this.play();
  }
  addFrame(): void { const k = this.at; this.change((l) => l.frames.splice(k + 1, 0, { ms: l.frames[k].ms || 200, cells: [...l.frames[k].cells] })); this.frame = k + 1; }
  removeFrame(): void { const k = this.at; this.change((l) => { if (l.frames.length > 1) l.frames.splice(k, 1); else l.frames[0].cells.fill(null); }); this.frame = Math.max(0, k - 1); }
  addVariant(): void { const v = this.list.length; if (!v) this.set(newLights()); this.variant = Math.max(1, v); this.frame = 0; this.set(newLights(), false); }
  removeAll(): void {
    const key = this.app.selected, v = this.variant;
    if (!key) return;
    this.app.edit((p) => { p.leds[key]?.splice(v, 1); if (!p.leds[key]?.length) delete p.leds[key]; });
    this.reset();
  }

  play(): void {
    const a = this.list[this.variant];
    if (!a) return;
    const now = this.app.engine.now();
    this.player.clear(); this.player.play('x', $state.snapshot(a) as LedAnim, now);
    this.until = now + Math.max(0.4, a.length * (a.loop || 2)) + 0.15; this.playing = true;
  }
  stop(): void { this.playing = false; this.player.clear(); }

  draw(f: Int32Array, now: number): void {
    const { selected, project, page } = this.app;
    if (this.playing) { if (now < this.until) return this.player.render(f, now); this.stop(); }
    if (this.mode === 'paint' && selected) { this.data.frames[this.at].cells.forEach((c, i) => { f[i] = c ? rgb(c) : 0; }); return; }
    // wybór pada: jasno świecą te, które mają już światła
    const keys = new Set([...Object.keys(project.pads), ...Object.keys(project.leds)]);
    for (const k of keys) { const [pg, r, c] = parseKey(k); if (pg === page) f[padCell(r, c)] = project.leds[k]?.length ? 0x00ff00 : project.pads[k]?.sounds.length ? scale(0xffb000, 0.3) : 0; }
  }
}
