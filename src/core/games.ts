import { FLASH } from '../midi/launchpad';
import { cell, padCell } from './types';
import { A, Blocks, dim, G, Jumper, OFF, Pong, R, Snake, type Play } from './arcade';

/** Gry i pokazy świateł: czysta logika, bez zegara i dźwięku w środku. Kolory dobrane do diod czerwono-zielonych. */
export type GameId = 'memory' | 'catch' | 'lights' | 'jumper' | 'blocks' | 'pong' | 'snake';
/** kolejność na liście i w prawej kolumnie urządzenia */
export const GAME_ORDER: GameId[] = ['memory', 'catch', 'lights', 'jumper', 'blocks', 'pong', 'snake'];
export interface Game {
  score: number; over: boolean;
  press(r: number, c: number, now: number): void;
  release?(r: number, c: number): void;
  tick(now: number): void;
  draw(f: Int32Array, now: number): void;
  /** sekundy do końca albo null */
  left(now: number): number | null;
}

class Memory implements Game {
  score = 0; over = false;
  private order: number[] = [];
  private at = 0; private start: number; private show = true;
  private lit = { q: -1, until: 0 }; private played = -1;
  constructor(now: number, private play: Play, private rnd: () => number) { this.start = now + 0.6; this.order.push(this.pick()); }
  private pick() { return Math.floor(this.rnd() * 4); }
  private step() { return Math.max(0.28, 0.6 - this.order.length * 0.025); }
  left() { return null; }
  press(r: number, c: number, now: number) {
    if (this.over || this.show) return;
    const q = (r >> 2) * 2 + (c >> 2);
    this.lit = { q, until: now + 0.22 };
    if (q !== this.order[this.at]) { this.over = true; this.play(36); return; }
    this.play([60, 64, 67, 72][q]);
    if (++this.at < this.order.length) return;
    this.score = this.order.length; this.order.push(this.pick());
    this.at = 0; this.show = true; this.start = now + 0.8; this.played = -1;
  }
  tick(now: number) {
    if (this.over || !this.show || now < this.start) return;
    const i = Math.floor((now - this.start) / this.step());
    if (i >= this.order.length) { this.show = false; return; }
    if (i > this.played) { this.played = i; this.play([60, 64, 67, 72][this.order[i]]); }
  }
  draw(f: Int32Array, now: number) {
    const x = (now - this.start) / this.step(), i = Math.floor(x);
    const on = this.over ? this.order[this.at] : this.show ? (now >= this.start && x - i < 0.7 ? this.order[i] : -1) : this.lit.until > now ? this.lit.q : -1;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      if (r === 3 || r === 4 || c === 3 || c === 4) continue;
      const q = (r >> 2) * 2 + (c >> 2), col = [G, R, A, 0xffff00][q];
      f[padCell(r, c)] = q === on ? (this.over ? col | FLASH : col) : dim(col);
    }
  }
}
class Catch implements Game {
  score = 0; over = false;
  private at = -1; private bad = { i: -1, until: 0 }; private end = 0;
  constructor(_now: number, private play: Play, private rnd: () => number) { this.next(); }
  private next() { let k: number; do k = Math.floor(this.rnd() * 64); while (k === this.at); this.at = k; }
  /** zegar rusza od pierwszego trafienia */
  left(now: number) { return this.end ? Math.max(0, this.end - now) : 30; }
  press(r: number, c: number, now: number) {
    if (this.over) return;
    const k = r * 8 + c;
    if (k === this.at) { this.end ||= now + 30; this.score++; this.play(60 + [0, 2, 4, 7, 9][this.score % 5] + 12 * (this.score % 2)); this.next(); }
    else if (this.end) { this.score = Math.max(0, this.score - 1); this.bad = { i: k, until: now + 0.25 }; this.play(40); }
  }
  tick(now: number) { if (this.end && now >= this.end && !this.over) { this.over = true; this.play(48); } }
  draw(f: Int32Array, now: number) {
    if (this.over) { for (let i = 0; i < 64; i++) f[padCell(i >> 3, i & 7)] = i < Math.min(64, this.score) ? A : OFF; return; }
    f[padCell(this.at >> 3, this.at & 7)] = G;
    if (this.bad.until > now) f[padCell(this.bad.i >> 3, this.bad.i & 7)] = R;
  }
}
class LightsOut implements Game {
  score = 0; over = false;
  private on = new Set<number>(); private won = 0;
  constructor(_now: number, private play: Play, private rnd: () => number) { this.deal(); }
  left() { return null; }
  private flip(r: number, c: number) { for (const [y, x] of [[r, c], [r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) { if (y < 0 || y > 7 || x < 0 || x > 7) continue; const k = y * 8 + x; if (!this.on.delete(k)) this.on.add(k); } }
  /** układ powstaje z losowych naciśnięć, więc zawsze da się go rozwiązać */
  private deal() { this.on.clear(); const used = new Set<number>(); while (used.size < this.score + 2) used.add(Math.floor(this.rnd() * 64)); for (const k of used) this.flip(k >> 3, k & 7); }
  press(r: number, c: number, now: number) {
    if (this.won) return;
    this.flip(r, c); this.play(this.on.size ? 60 + (7 - r) : 84);
    if (!this.on.size) { this.score++; this.won = now + 0.9; }
  }
  tick(now: number) { if (this.won && now >= this.won) { this.won = 0; this.deal(); } }
  draw(f: Int32Array, now: number) {
    if (this.won) { const k = Math.floor((this.won - now) * 12); for (let i = 0; i < 64; i++) if (((i >> 3) + (i & 7) + k) % 3 === 0) f[padCell(i >> 3, i & 7)] = G; return; }
    for (const k of this.on) f[padCell(k >> 3, k & 7)] = A;
  }
}
export function newGame(id: GameId, now: number, play: Play, rnd: () => number = Math.random): Game {
  return new { memory: Memory, catch: Catch, lights: LightsOut, jumper: Jumper, blocks: Blocks, pong: Pong, snake: Snake }[id](now, play, rnd);
}

export const SHOWS = { waves: 'Waves', rain: 'Rain', sparkle: 'Sparkle', snake: 'Snake' } as const;
export type Show = keyof typeof SHOWS;
/** Pokaz świateł na całym urządzeniu, liczony wprost z czasu. */
export function drawShow(f: Int32Array, kind: Show, now: number): void {
  f.fill(0);
  const put = (r: number, c: number, col: number) => { if (r !== 0 || c !== 8) f[cell(r, c)] = col; };
  const wheel = [G, 0x80ff00, A, 0xff6000, R, 0xff6000, A, 0x80ff00];
  if (kind === 'snake') {
    const n = Math.floor(now * 14), at = (k: number) => { const i = ((k % 144) + 144) % 144, j = i < 72 ? i : 143 - i, r = Math.floor(j / 8); return [r, r % 2 ? 7 - (j % 8) : j % 8]; };
    for (let i = 13; i >= 0; i--) { const [r, c] = at(n - i); put(r, c, i < 2 ? R : i < 7 ? A : G); }
    return;
  }
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
    if (kind === 'waves') { const v = Math.sin(Math.hypot(r - 4, c - 4) * 1.1 - now * 2.6); if (v > -0.2) put(r, c, dim(wheel[Math.floor(now / 3) % 8], v > 0.5 ? 1 : 0.35)); }
    else if (kind === 'rain') { const d = (((now * (5 + (c * 7) % 4) + c * 5) % 14) - r); if (d >= 0 && d < 3) put(r, c, d < 1 ? G : dim(G)); }
    else { const s = Math.floor(now * 3 + ((r * 31 + c * 17) % 10) / 10), h = Math.abs(Math.sin((r * 12.98 + c * 78.23 + s * 37.7) * 43.758)) ; if (h > 0.82) put(r, c, wheel[Math.floor(h * 100) % 8]); }
  }
}
