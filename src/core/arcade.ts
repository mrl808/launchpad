import { FLASH } from '../midi/launchpad';
import { padCell } from './types';
import type { Game } from './games';

/** Gry zręcznościowe 8×8. Czas płynie stałymi krokami, więc nierówne odświeżanie nie zmienia rozgrywki. */
export const G = 0x00ff00, R = 0xff0000, A = 0xffb000, OFF = 0;
export const dim = (c: number, k = 0.3) => (Math.round(((c >> 16) & 255) * k) << 16) | (Math.round(((c >> 8) & 255) * k) << 8);
const Y = 0xffff00, O = 0xff6000;
export type Play = (note: number) => void;
const DT = 1 / 60;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

abstract class Arcade implements Game {
  score = 0; over = false;
  protected t: number;
  /** trzymane pady (r * 8 + c) w kolejności naciśnięcia */
  protected held = new Set<number>();
  constructor(now: number, protected play: Play, protected rnd: () => number) { this.t = now; }
  left(_now: number): number | null { return null; }
  press(r: number, c: number, _now: number): void { if (this.over) return; this.held.delete(r * 8 + c); this.held.add(r * 8 + c); this.hit(r, c); }
  release(r: number, c: number): void { this.held.delete(r * 8 + c); }
  tick(now: number): void {
    if (now - this.t > 0.5) this.t = now - DT; // przerwa, np. inny widok: gra czeka
    while (!this.over && this.t + DT <= now) { this.t += DT; this.step(); }
  }
  /** kierunek z dwóch dolnych rzędów: lewa połowa -1, prawa 1; wygrywa ostatnio naciśnięty */
  protected dir(): number { let d = 0; for (const k of this.held) if (k >= 48) d = (k & 7) < 4 ? -1 : 1; return d; }
  protected end(): void { this.over = true; this.play(36); }
  protected abstract hit(r: number, c: number): void;
  protected abstract step(): void;
  abstract draw(f: Int32Array, now: number): void;
}
const put = (f: Int32Array, r: number, c: number, col: number) => { if (r >= 0 && r < 8 && c >= 0 && c < 8) f[padCell(r, c)] = col; };

// ── platformówka ───────────────────────────────────────────
/** # ziemia i schody, B cegła, ? moneta, M tarcza, u pusty blok, P rura, | maszt */
function buildLevel(): string[][] {
  const m = Array.from({ length: 8 }, () => Array<string>(158).fill(' '));
  const col = (c: number, h: number, ch: string) => { for (let k = 1; k <= h; k++) m[7 - k][c] = ch; };
  const row = (r: number, c: number, s: string) => { [...s].forEach((ch, i) => { m[r][c + i] = ch; }); };
  const gaps = [46, 47, 63, 64, 65, 116, 117];
  for (let c = 0; c < 158; c++) if (!gaps.includes(c)) m[7][c] = '#';
  row(3, 12, '?'); row(3, 16, 'BMB?B'); row(0, 18, '?');
  for (const [c, h] of [[24, 2], [31, 3], [38, 3], [126, 2], [135, 2]]) { col(c, h, 'P'); col(c + 1, h, 'P'); }
  row(3, 52, 'B?B'); row(0, 55, 'BBBBB'); row(3, 70, 'B?'); row(3, 76, '?  M  ?'); row(0, 79, '?'); row(3, 89, 'B'); row(0, 91, 'B??B');
  for (let k = 0; k < 4; k++) { col(98 + k, k + 1, '#'); col(104 + k, 4 - k, '#'); col(112 + k, k + 1, '#'); col(118 + k, 4 - k, '#'); }
  for (let k = 0; k < 6; k++) col(138 + k, Math.min(5, k + 1), '#');
  col(149, 7, '|');
  return m;
}
const FOES = [17, 28, 35, 36.5, 57, 58.5, 73, 74.5, 83, 84.5, 92, 93.5, 129, 130.5];
const POLE = 149, CHECKPOINT = 68, W = 0.8, ROUND_TIME = 150;
export class Jumper extends Arcade {
  /** publiczne tylko do testów */
  x = 2; y = 6; round = 1; lives = 3;
  private map = buildLevel();
  private vx = 0; private vy = 0; private cam = 0; private ground = 0; private jump = -1; private shield = false; private safe = 0;
  foes: { x: number; y: number; vy: number; d: number }[] = [];
  private pops: { r: number; c: number; until: number }[] = [];
  private dead = 0; private won = 0; private time = ROUND_TIME; private reached = 0;
  constructor(now: number, play: Play, rnd: () => number) { super(now, play, rnd); this.spawn(2); }
  left() { return Math.max(0, this.time); }
  private spawn(x: number) {
    this.x = x; this.y = 6; this.vx = this.vy = 0; this.cam = Math.max(0, x - 2); this.shield = false; this.jump = -1; this.dead = 0;
    this.foes = FOES.filter((f) => f > x + 4).map((f) => ({ x: f, y: 6, vy: 0, d: -1 }));
  }
  solid(r: number, c: number) { return c < 0 || (r >= 0 && r < 8 && '#B?MuP'.includes(this.map[r][c] ?? '#')); }
  private blocked(x: number, y: number) {
    for (let r = Math.floor(y + 1e-6); r <= Math.floor(y + 1 - 1e-6); r++) for (let c = Math.floor(x + 1e-6); c <= Math.floor(x + W - 1e-6); c++) if (this.solid(r, c)) return true;
    return false;
  }
  protected hit(r: number) { if (r < 6) this.jump = this.t + 0.12; }
  private bump(r: number, c: number) {
    const ch = this.map[r]?.[c];
    if (ch === '?' || ch === 'M') {
      this.map[r][c] = 'u';
      if (ch === 'M') { this.shield = true; this.score += 2; this.play(79); } else { this.score++; this.play(84); }
      this.pops.push({ r: r - 1, c, until: this.t + 0.25 });
    } else if (ch === 'B' && this.shield) { this.map[r][c] = ' '; this.play(45); } else this.play(48);
  }
  private die() { this.lives--; this.dead = this.t + 1.4; this.play(36); }
  protected step() {
    if (this.dead) { if (this.t >= this.dead) { if (this.lives <= 0) this.end(); else { this.time = ROUND_TIME; this.spawn(this.reached); } } return; }
    if (this.won) {
      // zjazd po maszcie, potem runda od nowa z szybszymi przeciwnikami
      this.y = Math.min(6, this.y + 5 * DT);
      if (this.t >= this.won) { this.won = 0; this.round++; this.reached = 0; this.map = buildLevel(); this.time = ROUND_TIME; this.spawn(2); }
      return;
    }
    if (!this.reached) this.reached = 2;
    if ((this.time -= DT) <= 0) return this.die();
    if (this.x >= CHECKPOINT) this.reached = CHECKPOINT;
    // ruch w bok; w powietrzu bez kierunku pęd zostaje
    const d = this.dir(), air = this.ground < this.t;
    if (d || !air) this.vx += clamp(d * 5.6 - this.vx, -34 * DT, 34 * DT);
    const nx = Math.max(this.cam, this.x + this.vx * DT);
    if (!this.blocked(nx, this.y)) this.x = nx;
    else { this.x = this.vx > 0 ? Math.ceil(this.x + W - 1e-6) - W : Math.floor(this.x + 1e-6); this.vx = 0; }
    // skok: wyższy, gdy pad trzymany
    if (this.jump >= this.t && this.ground >= this.t) { this.vy = -20.5; this.jump = this.ground = -1; this.play(67); }
    const up = [...this.held].some((k) => k < 48);
    this.vy = Math.min(18, this.vy + (this.vy < 0 && !up ? 110 : 49) * DT);
    const ny = this.y + this.vy * DT;
    if (!this.blocked(this.x, ny)) this.y = ny;
    else if (this.vy > 0) { this.y = Math.floor(ny + 1e-6); this.vy = 0; this.ground = this.t + 0.08; }
    else {
      const r = Math.floor(ny), mid = Math.floor(this.x + W / 2), c = this.solid(r, mid) ? mid : Math.floor(this.x + (this.solid(r, Math.floor(this.x)) ? 0 : W));
      this.y = r + 1; this.vy = 0; this.bump(r, c);
    }
    if (this.y > 8) return this.die();
    this.cam = clamp(Math.round(this.x) - 2, this.cam, 150);
    if (this.x + W / 2 >= POLE) { this.x = POLE - 0.4; this.score += 10 + (6 - Math.round(this.y)) + Math.floor(this.time / 10); this.won = this.t + 2.4; this.play(91); return; }
    this.stepFoes();
    this.pops = this.pops.filter((p) => p.until > this.t);
  }
  private stepFoes() {
    const v = Math.min(3.4, 1.5 + 0.4 * this.round);
    this.foes = this.foes.filter((e) => {
      if (e.x > this.cam + 9) return true;
      const nx = e.x + e.d * v * DT;
      if (this.blocked(nx, e.y)) e.d = -e.d; else e.x = nx;
      e.vy = Math.min(18, e.vy + 49 * DT);
      if (this.blocked(e.x, e.y + e.vy * DT)) { e.y = Math.floor(e.y + e.vy * DT + 1e-6); e.vy = 0; } else e.y += e.vy * DT;
      if (e.y > 8 || e.x < this.cam - 2) return false;
      if (this.dead || Math.abs(e.x - this.x) >= W || Math.abs(e.y - this.y) >= 0.9) return true;
      if (this.vy > 0 && this.y < e.y - 0.2) { this.vy = -12; this.score += 2; this.play(55); return false; }
      if (this.safe > this.t) return true;
      if (this.shield) { this.shield = false; this.safe = this.t + 1.5; this.play(43); } else this.die();
      return true;
    });
  }
  draw(f: Int32Array) {
    const cols: Record<string, number> = { '#': dim(A), B: dim(R, 0.6), '?': (this.t * 2) % 1 < 0.6 ? A : dim(A, 0.6), u: dim(A), P: dim(G), '|': dim(G, 0.6) };
    cols.M = cols['?'];
    if (this.dead && this.dead - this.t < 0.7) { for (let i = 0; i < this.lives; i++) put(f, 3, 2 + i * 2, G); return; }
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) { const col = cols[this.map[r][this.cam + c]]; if (col) put(f, r, c, col); }
    // flaga zjeżdża razem z bohaterem
    put(f, this.won ? Math.round(this.y) : 0, POLE - 1 - this.cam, R);
    for (const p of this.pops) put(f, p.r, p.c - this.cam, Y);
    for (const e of this.foes) put(f, Math.round(e.y), Math.round(e.x) - this.cam, R);
    if (this.dead || this.over) put(f, clamp(Math.round(this.y), 0, 7), Math.round(this.x) - this.cam, R | FLASH);
    else if (this.safe < this.t || (this.t * 10) % 1 < 0.5) put(f, clamp(Math.round(this.y), 0, 7), Math.round(this.x) - this.cam, this.shield ? Y : G);
  }
}

// ── spadające klocki ───────────────────────────────────────
const PIECES: [number, string[]][] = [[A, ['####']], [Y, ['##', '##']], [R, ['.#.', '###']], [G, ['.##', '##.']], [O, ['##.', '.##']], [G, ['#..', '###']], [R, ['..#', '###']]];
type Shape = boolean[][];
const turn = (s: Shape): Shape => s[0].map((_, c) => s.map((r) => r[c]).reverse());
export class Blocks extends Arcade {
  /** publiczne tylko do testów */
  board: number[][] = Array.from({ length: 8 }, () => Array<number>(8).fill(OFF));
  lines = 0;
  private bag: number[] = []; private shape: Shape = []; private color = OFF; private r = 0; private c = 0;
  private fall = 0; private slide = 0; private clear: { rows: number[]; until: number } | null = null;
  constructor(now: number, play: Play, rnd: () => number) { super(now, play, rnd); this.next(); }
  private pace() { return Math.max(0.16, 0.85 * 0.96 ** this.lines); }
  private next() {
    if (!this.bag.length) { this.bag = [0, 1, 2, 3, 4, 5, 6]; for (let i = 6; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]]; } }
    const [color, rows] = PIECES[this.bag.pop()!];
    this.color = color; this.shape = rows.map((x) => [...x].map((ch) => ch === '#'));
    this.r = 0; this.c = (8 - this.shape[0].length) >> 1; this.fall = this.t + this.pace();
    if (!this.fits(this.shape, 0, this.c)) this.end();
  }
  private fits(s: Shape, r: number, c: number) { return s.every((row, y) => row.every((on, x) => !on || (r + y < 8 && c + x >= 0 && c + x < 8 && !this.board[r + y][c + x]))); }
  private move(d: number) { if (this.fits(this.shape, this.r, this.c + d)) { this.c += d; this.play(60); } }
  private floor() { let r = this.r; while (this.fits(this.shape, r + 1, this.c)) r++; return r; }
  protected hit(r: number, c: number) {
    if (this.clear) return;
    if (r >= 6) { this.move(c < 4 ? -1 : 1); this.slide = this.t + 0.25; }
    else if (c < 4) {
      const s = turn(this.shape), w = this.shape[0].length, at = this.c + ((w - s[0].length) >> 1);
      // przy ścianie obrót odsuwa klocek
      for (const d of [0, -1, 1, -2, 2]) if (this.fits(s, this.r, at + d)) { this.shape = s; this.c = at + d; this.play(64); return; }
    } else { this.r = this.floor(); this.lock(); }
  }
  private lock() {
    this.shape.forEach((row, y) => row.forEach((on, x) => { if (on) this.board[this.r + y][this.c + x] = this.color; }));
    const rows = this.board.flatMap((row, r) => (row.every(Boolean) ? [r] : []));
    this.play(rows.length ? 72 + rows.length * 4 : 45);
    if (!rows.length) return this.next();
    this.lines += rows.length; this.score += [0, 1, 3, 5, 8][rows.length]; this.clear = { rows, until: this.t + 0.35 };
  }
  protected step() {
    if (this.clear) {
      if (this.t < this.clear.until) return;
      const { rows } = this.clear; this.clear = null;
      this.board = this.board.filter((_, r) => !rows.includes(r));
      while (this.board.length < 8) this.board.unshift(Array<number>(8).fill(OFF));
      return this.next();
    }
    const d = this.dir();
    if (d && this.t >= this.slide) { this.move(d); this.slide = this.t + 0.11; }
    if (this.t < this.fall) return;
    if (this.fits(this.shape, this.r + 1, this.c)) { this.r++; this.fall = this.t + this.pace(); } else this.lock();
  }
  draw(f: Int32Array) {
    const flash = this.clear && (this.t * 12) % 1 < 0.5 ? this.clear.rows : [];
    this.board.forEach((row, r) => row.forEach((col, c) => { if (col) put(f, r, c, this.over ? dim(R, 0.6) : flash.includes(r) ? Y : dim(col, 0.6)); }));
    if (this.clear) return;
    const g = this.floor();
    // słaby cień pokazuje, gdzie klocek spadnie
    for (const [r, col] of [[g, dim(this.color)], [this.r, this.over ? R | FLASH : this.color]]) this.shape.forEach((row, y) => row.forEach((on, x) => { if (on) put(f, r + y, this.c + x, col); }));
  }
}

// ── ping-pong ──────────────────────────────────────────────
const LOSE = 5;
export class Pong extends Arcade {
  /** publiczne tylko do testów: środek piłki, lewe krawędzie paletek (szerokość 2), punkty komputera */
  x = 4; y = 4; me = 3; ai = 3; lost = 0;
  private vx = 0; private vy = 0; private wait = 0; private aim = 3;
  constructor(now: number, play: Play, rnd: () => number) { super(now, play, rnd); this.serve(1, 0.8); }
  private serve(d: number, pause: number) { this.x = 4; this.y = 4; this.vy = d * Math.min(7.5, 4.2 + this.score * 0.15); this.vx = (this.rnd() - 0.5) * 5; this.wait = this.t + pause; }
  protected hit(_r: number, c: number) { this.aim = c < this.me + 0.5 ? c : c - 1; this.aim = clamp(this.aim, 0, 6); }
  private bounce(paddle: number, d: number) {
    const off = this.x - (paddle + 1);
    if (Math.abs(off) > 1.3) return;
    this.vy = d * Math.min(11, Math.abs(this.vy) * 1.05); this.vx = clamp(off * 4.5 + this.vx * 0.35 + (this.rnd() - 0.5), -7, 7);
    this.play(d < 0 ? 67 : 60);
  }
  protected step() {
    this.me += clamp(this.aim - this.me, -16 * DT, 16 * DT);
    if (this.t < this.wait) return;
    // komputer rusza się wolniej od piłki, ale z każdym punktem szybciej
    const goal = this.vy < 0 ? this.x - 1 : 3, v = Math.min(6, 2.6 + this.score * 0.2) * DT;
    this.ai = clamp(this.ai + clamp(goal - this.ai, -v, v), 0, 6);
    this.x += this.vx * DT;
    if (this.x < 0.5 || this.x > 7.5) { this.x = clamp(this.x, 0.5, 7.5); this.vx = -this.vx; this.play(55); }
    const y = this.y; this.y += this.vy * DT;
    if (y < 6.5 && this.y >= 6.5) this.bounce(this.me, -1);
    else if (y > 1.5 && this.y <= 1.5) this.bounce(this.ai, 1);
    if (this.y > 8) { this.lost++; this.play(40); if (this.lost >= LOSE) this.end(); else this.serve(-1, 1.3); }
    else if (this.y < 0) { this.score++; this.play(79); this.serve(1, 1.3); }
  }
  draw(f: Int32Array) {
    const me = Math.round(this.me), ai = Math.round(this.ai);
    for (const k of [0, 1]) { put(f, 7, me + k, G); put(f, 0, ai + k, R); }
    if (this.over || (this.t < this.wait && this.score + this.lost && this.wait - this.t > 0.4)) {
      for (let i = 0; i < this.lost; i++) put(f, 3, i, this.over ? R | FLASH : dim(R, 0.6));
      for (let i = 0; i < Math.min(8, this.score); i++) put(f, 4, i, dim(G, 0.6));
    } else put(f, clamp(Math.floor(this.y), 0, 7), clamp(Math.floor(this.x), 0, 7), A);
  }
}

// ── wąż ────────────────────────────────────────────────────
export class Snake extends Arcade {
  /** publiczne tylko do testów: pola od głowy */
  body = [[4, 3], [4, 2], [4, 1]]; food = -1;
  private d = [0, 1]; private turns: number[][] = []; private go: number;
  constructor(now: number, play: Play, rnd: () => number) { super(now, play, rnd); this.go = now + 0.8; this.feed(); }
  private feed() {
    const free = Array.from({ length: 64 }, (_, k) => k).filter((k) => !this.body.some(([r, c]) => r * 8 + c === k));
    this.food = free.length ? free[Math.floor(this.rnd() * free.length)] : -1;
  }
  /** wąż skręca w stronę naciśniętego pada, więc nie da się zawrócić w siebie */
  protected hit(r: number, c: number) {
    if (this.turns.length > 1) return;
    const d = this.turns.at(-1) ?? this.d, [hr, hc] = this.body[0], s = d[0] ? Math.sign(c - hc) : Math.sign(r - hr);
    if (s) this.turns.push(d[0] ? [0, s] : [s, 0]);
  }
  protected step() {
    if (this.t < this.go) return;
    this.go = this.t + Math.max(0.17, 0.42 - this.score * 0.01);
    this.d = this.turns.shift() ?? this.d;
    const r = (this.body[0][0] + this.d[0] + 8) & 7, c = (this.body[0][1] + this.d[1] + 8) & 7, ate = r * 8 + c === this.food;
    if (!ate) this.body.pop();
    if (this.body.some((b) => b[0] === r && b[1] === c)) return this.end();
    this.body.unshift([r, c]);
    if (!ate) return;
    this.score++; this.play(72 + [0, 2, 4, 7, 9][this.score % 5]); this.feed();
    if (this.food < 0) this.over = true;
  }
  draw(f: Int32Array) {
    if (this.food >= 0) put(f, this.food >> 3, this.food & 7, R);
    this.body.forEach(([r, c], i) => put(f, r, c, i ? (this.over ? dim(G) : dim(G, 0.6)) : this.over ? R | FLASH : A));
  }
}
