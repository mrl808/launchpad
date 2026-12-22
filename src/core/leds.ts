import type { LedAnim } from './types';

export const rgb = (hex: string) => parseInt(hex.slice(1), 16) || 0;
export const scale = (c: number, k: number) => (Math.round(((c >> 16) & 255) * k) << 16) | (Math.round(((c >> 8) & 255) * k) << 8) | Math.round((c & 255) * k);

interface Running { key: string; anim: LedAnim; start: number; i: number; round: number; lit: Map<number, number>; until: number }

/** Odtwarza animacje świateł z paczek oraz proste efekty po naciśnięciu. */
export class LedPlayer {
  private running: Running[] = [];
  private ripples: { cell: number; color: number; start: number; kind: 'ripple' | 'cross' }[] = [];

  play(key: string, anim: LedAnim, now: number): void {
    this.running = this.running.filter((r) => r.key !== key);
    this.running.push({ key, anim, start: now, i: 0, round: 0, lit: new Map(), until: Infinity });
  }
  /** Puszczenie pada kończy tylko animacje „bez końca”. */
  release(key: string, now: number): void { for (const r of this.running) if (r.key === key && r.anim.loop === 0) r.until = now; }
  effect(cell: number, color: number, now: number, kind: 'ripple' | 'cross'): void { this.ripples.push({ cell, color, start: now, kind }); if (this.ripples.length > 12) this.ripples.shift(); }
  clear(): void { this.running = []; this.ripples = []; }

  render(frame: Int32Array, now: number): void {
    this.running = this.running.filter((r) => {
      if (now >= r.until) return false;
      for (let guard = 0; guard < 5000; guard++) {
        const t = now - r.start - r.round * r.anim.length;
        const s = r.anim.steps[r.i];
        if (s && s.t <= t) { if (s.color === null) r.lit.delete(s.cell); else r.lit.set(s.cell, rgb(s.color)); r.i++; }
        else if (!s && t >= r.anim.length) {
          if (r.anim.loop !== 0 && r.round + 1 >= r.anim.loop) return r.lit.size > 0 && t < r.anim.length + 0.15;
          r.round++; r.i = 0;
        } else break;
      }
      for (const [c, v] of r.lit) frame[c] = v;
      return true;
    });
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
