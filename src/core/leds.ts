import type { LedAnim } from './types';

export const rgb = (hex: string) => parseInt(hex.slice(1), 16) || 0;
export const scale = (c: number, k: number) => (Math.round(((c >> 16) & 255) * k) << 16) | (Math.round(((c >> 8) & 255) * k) << 8) | Math.round((c & 255) * k);

interface Running { key: string; anim: LedAnim; start: number; i: number; round: number }

/**
 * Odtwarza animacje świateł z paczek oraz proste efekty po naciśnięciu.
 * Zasady jak w UniPadzie: światło należy do pada, który zapalił je ostatni, tylko on może je zgasić,
 * a zapalone zostaje także po końcu animacji.
 */
export class LedPlayer {
  private running: Running[] = [];
  private lit = new Map<number, { key: string; color: number }>();
  private ripples: { cell: number; color: number; start: number; kind: 'ripple' | 'cross' }[] = [];

  constructor(private onPage: (page: number) => void = () => {}) {}

  play(key: string, anim: LedAnim, now: number): void {
    this.advance(now);
    this.stop((r) => r.key === key);
    this.running.push({ key, anim, start: now, i: 0, round: 0 });
  }
  /** Puszczenie pada kończy tylko animacje „bez końca”. */
  release(key: string, now: number): void { this.advance(now); this.stop((r) => r.key === key && r.anim.loop === 0); }
  effect(cell: number, color: number, now: number, kind: 'ripple' | 'cross'): void { this.ripples.push({ cell, color, start: now, kind }); if (this.ripples.length > 12) this.ripples.shift(); }
  clear(): void { this.running = []; this.lit.clear(); this.ripples = []; }

  private stop(which: (r: Running) => boolean): void {
    const ended = this.running.filter(which);
    if (!ended.length) return;
    this.running = this.running.filter((r) => !ended.includes(r));
    for (const [c, l] of this.lit) if (ended.some((r) => r.key === l.key)) this.lit.delete(c);
  }
  /** Chwila następnego kroku; po ostatnim to koniec obiegu, a Infinity oznacza czekanie na puszczenie. */
  private due(r: Running): number {
    const s = r.anim.steps[r.i];
    // pętla bez czasu trwania świeci do puszczenia, bez kręcenia się w kółko
    if (!s && r.anim.loop === 0 && r.anim.length < 0.001) return Infinity;
    return r.start + r.round * r.anim.length + (s ? s.t : r.anim.length);
  }
  /** Wykonuje zaległe kroki wszystkich animacji w kolejności czasu. */
  advance(now: number): void {
    for (let guard = 0; guard < 20000; guard++) {
      let r: Running | undefined, at = Infinity;
      for (const x of this.running) { const d = this.due(x); if (d <= now && d < at) { r = x; at = d; } }
      if (!r) return;
      const s = r.anim.steps[r.i];
      if (!s) {
        r.round++; r.i = 0;
        if (r.anim.loop !== 0 && (r.round >= r.anim.loop || r.anim.length < 0.001)) this.running.splice(this.running.indexOf(r), 1);
        continue;
      }
      r.i++;
      if (s.page !== undefined) this.onPage(s.page);
      else if (s.color !== null) this.lit.set(s.cell, { key: r.key, color: rgb(s.color) });
      else if (this.lit.get(s.cell)?.key === r.key) this.lit.delete(s.cell);
    }
  }

  render(frame: Int32Array, now: number): void {
    this.advance(now);
    for (const [c, l] of this.lit) frame[c] = l.color;
    this.ripples = this.ripples.filter((p) => {
      const age = now - p.start;
      const rad = age * 18;
      if (rad > 9) return false;
      const pr = Math.floor(p.cell / 9), pc = p.cell % 9;
      for (let r = 1; r < 9; r++) for (let c = 0; c < 8; c++) {
        const d = p.kind === 'cross' ? (r === pr || c === pc ? Math.abs(r - pr) + Math.abs(c - pc) : 99) : Math.hypot(r - pr, c - pc);
        if (d > 0.5 && Math.abs(d - rad) < 0.75) frame[r * 9 + c] = scale(p.color, Math.max(0.35, 1 - rad / 9));
      }
      return true;
    });
  }
}
