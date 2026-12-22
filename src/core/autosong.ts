import { findBeats, type Envelope } from './analyze';
import { hueColor } from './midi';
import { newPad, padKey, type Level, type Project, type SongEvent } from './types';

const MAX = 512; // osiem stron, bo tyle mają przyciski A–H
/** Miejsca cięcia: prosty co dwa uderzenia, średni co jedno, trudny także na mocnych dźwiękach między nimi. */
export function cuts(e: Envelope, bpm: number, offset: number, level: Level, length: number): number[] {
  const { hit, hz } = e, beats = findBeats(e, bpm, offset).filter((t) => t < length - 0.05);
  let step = 1;
  while (beats.length / step > MAX - 2) step *= 2;
  if (level === 'easy') step *= 2;
  const main = beats.filter((_, i) => i % step === 0);
  if (!main.length || main[0] > 0.15) main.unshift(0); else main[0] = 0;
  if (level !== 'hard') return main;
  const near = (t: number) => { let m = 0; for (let k = Math.round((t - 0.03) * hz); k <= (t + 0.04) * hz; k++) m = Math.max(m, hit[k] ?? 0); return m; };
  const strong = main.map(near).sort((a, b) => a - b)[Math.floor(main.length / 2)] * 0.45;
  const extra: { t: number; s: number }[] = [];
  for (let i = 0; i + 1 < beats.length; i++) {
    const t = beats[i], beat = beats[i + 1] - t, half = near(t + beat / 2);
    // w długim utworze siatka pomija część uderzeń; wracają jako pierwsze
    if (i % step) extra.push({ t, s: near(t) + 10 });
    if (half > strong) extra.push({ t: t + beat / 2, s: half });
    // szesnastki tylko w wolniejszych utworach, żeby dało się to zagrać
    if (bpm < 125) for (const q of [0.25, 0.75]) { const s = near(t + beat * q); if (s > strong * 1.5) extra.push({ t: t + beat * q, s: s * 0.6 }); }
  }
  extra.sort((a, b) => b.s - a.s);
  return [...main, ...extra.slice(0, MAX - main.length).map((x) => x.t)].sort((a, b) => a - b);
}

/** Tnie nagranie na kolejne pady, nadaje kolory według barwy i układa z nich partię do grania. */
export function autoSong(p: Project, e: Envelope, length: number, auto: NonNullable<Project['auto']>): void {
  const at = cuts(e, auto.bpm, auto.offset, auto.level, length);
  p.auto = auto; p.bpm = Math.min(300, Math.max(30, Math.round(auto.bpm)));
  p.pads = {}; p.leds = {}; p.backing = []; p.seq.order = []; delete p.midi;
  const mean = (a: Float32Array, from: number, to: number) => { let s = 0, n = 0; for (let i = Math.floor(from * e.hz); i < Math.min(a.length, Math.max(from * e.hz + 1, to * e.hz)); i++) { s += a[i]; n++; } return n ? s / n : 0; };
  const tone = at.map((t, i) => { const to = Math.min(at[i + 1] ?? length, t + 0.25); const l = mean(e.low, t, to), m = mean(e.mid, t, to), h = mean(e.high, t, to) * 1.6; return { loud: l + m + h, x: (m * 0.5 + h) / (l + m + h || 1) }; });
  // barwę porównujemy z resztą utworu, żeby zawsze była pełna gama od czerwieni do zieleni
  const order = [...tone.keys()].sort((a, b) => tone[a].x - tone[b].x), rank = new Map(order.map((k, i) => [k, i / Math.max(1, at.length - 1)]));
  const song: SongEvent[] = [];
  let page = -1;
  at.forEach((t, i) => {
    const pg = i >> 6, k = i & 63, end = at[i + 1] ?? length;
    // trudny: na zmianę lewa i prawa ręka; prostszy: po kolei rzędami
    const c = auto.level === 'hard' ? (k % 2) * 4 + ((k >> 1) & 3) : k % 8, r = k >> 3;
    p.pads[padKey(pg, r, c)] = newPad({
      name: String(i + 1), color: hueColor(Math.round((rank.get(i) ?? 0) * 120), tone[i].loud < 0.01 ? 0.3 : 0.5),
      sounds: [{ kind: 'sample', id: auto.id }], start: t / length, end: Math.min(1, (end + 0.012) / length), choke: 1, release: 0.01, attack: 0.002,
    });
    if (pg !== page) { song.push({ t, type: 'page', page: pg, r: 0, c: 0 }); page = pg; }
    song.push({ t, type: 'on', page: pg, r, c }, { t: Math.max(t + 0.03, end - 0.03), type: 'off', page: pg, r, c });
  });
  p.song = song.sort((a, b) => a.t - b.t);
  p.pages = 8;
}
