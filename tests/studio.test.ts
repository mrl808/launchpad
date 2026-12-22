import { describe, expect, it } from 'vitest';
import { envelope, findBeats, findHits, findTempo } from '../src/core/analyze';
import { autoSong, cuts } from '../src/core/autosong';
import { importSong } from '../src/core/files';
import { drawShow, GAME_ORDER, newGame, SHOWS, type Show } from '../src/core/games';
import { Blocks, Jumper, Pong, Snake } from '../src/core/arcade';
import { fromLights, newLights, preset, PRESETS, toLights } from '../src/core/lights';
import { thin } from '../src/core/midi';
import { orderSteps, songMessages } from '../src/core/play';
import { grade, newScore, timing } from '../src/core/practice';
import { mp3, renderAudio } from '../src/core/render';
import { wav } from '../src/core/wav';
import { builtins } from '../src/core/songs';
import { stretch } from '../src/core/stretch';
import { fromNotes, toNotes } from '../src/core/timeline';
import { newPad, newProject, padCell, songLength, upgrade, type LedAnim } from '../src/core/types';
import { exportUnipack } from '../src/core/unipack';
import { identify, rankPort } from '../src/midi/launchpad';

const RATE = 22050;
/** Metronom z cichym tłem: uderzenia co `60/bpm` od `offset`. */
function clicks(bpm: number, offset: number, sec: number): Float32Array {
  const x = new Float32Array(sec * RATE);
  for (let k = 0, t = offset; t < sec; k++, t = offset + (k * 60) / bpm) for (let i = 0; i < 1500; i++) { const j = Math.round(t * RATE) + i; if (j < x.length) x[j] += Math.exp(-i / 250) * Math.sin(i * (k % 4 ? 0.9 : 0.05)) * 0.8; }
  return x;
}
describe('nagranie → utwór', () => {
  it.each([[120, 0.31], [97, 0.1], [140, 0.02]])('znajduje tempo %d', (bpm, offset) => {
    const r = findTempo(envelope(clicks(bpm, offset, 30), null, RATE));
    expect(r.bpm).toBeCloseTo(bpm, 0);
    const beat = 60 / bpm, d = Math.abs(r.offset - offset) % beat;
    expect(Math.min(d, beat - d)).toBeLessThan(0.03);
  });
  it('podąża za wykonawcą, który przyspiesza, a równe nagranie zostawia na siatce', () => {
    const at: number[] = [], x = new Float32Array(RATE * 60);
    for (let t = 0.4; t < 59.5; t += 60 / (108 + (t / 60) * 16)) { at.push(t); for (let i = 0; i < 1500; i++) x[Math.round(t * RATE) + i] += Math.exp(-i / 250) * Math.sin(i * (at.length % 4 ? 0.9 : 0.05)) * 0.8; }
    const e = envelope(x, null, RATE), tempo = findTempo(e), b = findBeats(e, tempo.bpm, tempo.offset);
    const off = at.map((t) => Math.min(...b.map((y) => Math.abs(y - t))));
    expect(off.filter((d) => d < 0.04).length / at.length).toBeGreaterThan(0.95);
    const g = findBeats(envelope(clicks(120, 0, 20), null, RATE), 120, 0);
    expect(Math.max(...g.slice(1).map((t, i) => Math.abs(t - g[i] - 0.5)))).toBeLessThan(1e-6);
  });
  it('trudność zmienia gęstość, a pady pokrywają całe nagranie', () => {
    const e = envelope(clicks(240, 0, 20), null, RATE), n = (level: 'easy' | 'medium' | 'hard') => cuts(e, 120, 0, level, 20).length;
    expect([n('easy'), n('medium')]).toEqual([20, 40]);
    expect(n('hard')).toBeGreaterThan(60);
    const p = newProject();
    autoSong(p, e, 20, { id: 's/x', level: 'medium', bpm: 120, offset: 0 });
    const pads = Object.values(p.pads);
    expect(pads).toHaveLength(40);
    expect(pads[0].start).toBe(0); expect(pads.at(-1)!.end).toBe(1);
    expect(new Set(pads.map((x) => x.color)).size).toBeGreaterThan(5);
    expect(p.song.filter((x) => x.type === 'on')).toHaveLength(40);
  });
  it('bardzo długie nagranie mieści się na ośmiu stronach', () => {
    const e = envelope(new Float32Array(RATE * 800), null, RATE);
    for (const l of ['easy', 'medium', 'hard'] as const) expect(cuts(e, 180, 0, l, 800).length).toBeLessThanOrEqual(512);
    const long = envelope(clicks(174, 0, 360), null, RATE), n = (['easy', 'medium', 'hard'] as const).map((l) => cuts(long, 87, 0, l, 360).length);
    expect(n[0]).toBeLessThan(n[1] * 0.6); expect(n[1]).toBeLessThan(n[2] * 0.6);
  });
  it('uderzenia', () => { const h = findHits(envelope(clicks(120, 0.5, 5), null, RATE)); expect(h.length).toBe(9); expect(h[0]).toBeCloseTo(0.5, 1); });
  it('prosta partia zostawia najwyższe dźwięki, reszta idzie do podkładu', () => {
    const r = thin([{ t: 0, note: 60 }, { t: 0, note: 67 }, { t: 0.2, note: 70 }, { t: 0.5, note: 62 }], 0.5);
    expect([r.play.map((n) => n.note), r.rest.map((n) => n.note)]).toEqual([[67, 62], [60, 70]]);
  });
  it('rozciąganie zmienia długość, a nie wysokość', () => {
    const x = Float32Array.from({ length: RATE }, (_, i) => Math.sin((i * 2 * Math.PI * 440) / RATE) * 0.5);
    const y = stretch(x, null, RATE, 0.8).l;
    expect(y.length).toBe(Math.round(RATE / 0.8));
    let z = 0; for (let i = 2001; i < 22001; i++) if (y[i - 1] < 0 && y[i] >= 0) z++;
    expect((z * RATE) / 20000).toBeCloseTo(440, -1);
  });
});

describe('światła', () => {
  it('klatki i zapis są równoważne', () => {
    const a: LedAnim = { loop: 2, length: 0.5, steps: [{ t: 0, cell: padCell(0, 0), color: '#ff0000' }, { t: 0.2, cell: padCell(0, 0), color: null }, { t: 0.2, cell: padCell(1, 1), color: '#00ff00' }, { t: 0.5, cell: padCell(1, 1), color: null }] };
    expect(fromLights(toLights(a))).toEqual(a);
    expect(toLights(a).frames.map((f) => f.ms)).toEqual([200, 300]);
    const s = newLights(); s.stay = true; s.frames[0].cells[20] = '#ff0000';
    expect(toLights(fromLights(s))).toEqual(s);
  });
  it('gotowe wzory coś pokazują i dają się zapisać', () => { for (const k of PRESETS) { const l = preset(k, 3, 4, '#00ff00'); expect(l.frames.some((f) => f.cells.some(Boolean)), k).toBe(true); expect(fromLights(l).length, k).toBeGreaterThan(0.2); } });
  it('pokazy mieszczą się w siatce i nie ruszają brakującego rogu', () => {
    for (const k of Object.keys(SHOWS) as Show[]) { const f = new Int32Array(81); let lit = 0; for (let t = 0; t < 8; t += 0.1) { drawShow(f, k, t); lit += f.filter(Boolean).length; expect(f[8]).toBe(0); } expect(lit, k).toBeGreaterThan(100); }
  });
});

describe('oś czasu', () => {
  it('nie zmienia wbudowanych utworów', () => {
    for (const p of builtins()) {
      const { notes, turns } = toNotes(p.song), back = fromNotes(notes, turns);
      const on = (s: typeof back) => s.filter((e) => e.type === 'on').map((e) => [e.t, e.page, e.r, e.c].join()).sort();
      expect(on(back), p.title).toEqual(on(p.song));
    }
  });
  it('dodaje zmianę strony przed nutą z innej strony', () => {
    const n = { end: 1, r: 0, c: 0, i: 0 };
    expect(fromNotes([{ ...n, t: 0.5, page: 0 }, { ...n, t: 2, end: 3, page: 2 }], []).map((e) => e.type + e.page)).toEqual(['page0', 'on0', 'off0', 'page2', 'on2', 'off2']);
  });
  it('ułożone wzory wydłużają utwór i grają po kolei', () => {
    const p = newProject({ bpm: 120 });
    p.seq.order = [0, 0, 1]; p.seq.patterns[0][0][0] = 1; p.seq.patterns[1][0][4] = 0.3;
    expect(songLength(p)).toBe(6);
    expect([...orderSteps(p, 0, 6)]).toHaveLength(48);
    expect([...orderSteps(p, 0, 1), ...orderSteps(p, 1, 6)]).toHaveLength(48);
    const m = songMessages(p, (s) => s.id, { pads: true, backing: true });
    expect(m.map((x) => x.t === 'trig' && [x.at, Math.round(x.gain * 100)])).toEqual([[0, 80], [2, 80], [4.5, 24]]);
  });
  it('stare projekty dostają głośności kroków', () => {
    const p = newProject(); (p.seq.patterns as unknown) = [[[true, false]]]; (p.seq as { order?: number[] }).order = undefined;
    expect(upgrade(p).seq).toMatchObject({ patterns: [[[1, 0]]], order: [] });
  });
});

describe('eksport', () => {
  const song = () => { const p = newProject({ title: 'A', bpm: 120 }); p.pads['0-0-0'] = newPad({ sounds: [{ kind: 'synth', inst: 'pluck', note: 60 }] }); p.pads['1-2-3'] = newPad({ sounds: [{ kind: 'synth', inst: 'bell', note: 72 }], mode: 'hold' }); p.song = [{ t: 0, type: 'on', page: 0, r: 0, c: 0 }, { t: 0.2, type: 'off', page: 0, r: 0, c: 0 }, { t: 1, type: 'page', page: 1, r: 0, c: 0 }, { t: 1, type: 'on', page: 1, r: 2, c: 3 }, { t: 1.5, type: 'off', page: 1, r: 2, c: 3 }]; p.leds['0-0-0'] = [fromLights(preset('Ripple', 0, 0, '#00ff00'))]; return p; };
  it('WAV i MP3', async () => {
    const p = song(), a = renderAudio(p, songMessages(p, (s) => s.id, { pads: true, backing: true }), new Map());
    const n = a.l.reduce((s, x) => s + x.length, 0);
    expect(n / a.rate).toBeGreaterThan(1.5); expect(n / a.rate).toBeLessThan(8);
    expect(a.l.some((b) => b.some((v) => Math.abs(v) > 0.05))).toBe(true);
    expect(wav(a.l, a.r, a.rate).length).toBe(44 + n * 4);
    const m = await mp3(a), size = m.reduce((s, x) => s + x.length, 0);
    expect(m[0][0]).toBe(0xff); expect(size).toBeGreaterThan((n / a.rate) * 20000);
  });
  it('UniPack wraca taki sam', async () => {
    const p = song();
    const { zip, warnings } = await exportUnipack(p, 'A', { original: async () => null, render: async () => new Uint8Array(100), backing: async () => new Uint8Array(200) });
    expect(warnings).toEqual([]);
    const { project: q, warnings: w } = await importSong('a.zip', zip);
    expect(w).toEqual([]);
    expect(q.title).toBe('A');
    expect(Object.keys(q.pads).sort()).toEqual(['0-0-0', '0-7-7', '1-2-3']);
    expect(q.song.filter((e) => e.type === 'on').map((e) => [e.t, e.page, e.r, e.c])).toEqual([[0, 0, 7, 7], [0, 0, 0, 0], [1, 1, 2, 3]]);
    expect(q.leds['0-0-0'][0].steps).toEqual(p.leds['0-0-0'][0].steps.map((s) => ({ ...s, t: expect.closeTo(s.t, 3) })));
  });
});

describe('nauka i gry', () => {
  it('ocena czasu', () => { expect([0.02, -0.1, -0.2, 0.3].map(grade)).toEqual(['perfect', 'good', 'early', 'late']); expect(timing(newScore(3))).toBeNull(); expect(timing({ ...newScore(2), perfect: 1, good: 1 })).toBe(85); });
  it('Memory: dobra kolejność daje punkt, zła kończy', () => {
    const g = newGame('memory', 0, () => {}, () => 0);
    for (let t = 0; t < 3; t += 0.05) g.tick(t);
    g.press(0, 0, 3); expect([g.score, g.over]).toEqual([1, false]);
    for (let t = 3; t < 8; t += 0.05) g.tick(t);
    g.press(7, 7, 8); expect(g.over).toBe(true);
  });
  it('Lights out: te same naciśnięcia rozwiązują układ', () => {
    let k = 0; const seq = [0, 0.5], g = newGame('lights', 0, () => {}, () => seq[k++ % 2]);
    g.press(0, 0, 1); expect(g.score).toBe(0); g.press(4, 0, 1); expect(g.score).toBe(1);
  });
  it('Skoczek: poziom da się przejść, a bez skoku traci się życia', () => {
    const g = new Jumper(0, () => {}, () => 0.5);
    g.press(7, 7, 0);
    let t = 0, jump = 0, far = 0;
    // prosty gracz: biegnie w prawo i skacze przed przeszkodą, dziurą albo wrogiem
    for (; t < 400 && g.round === 1 && !g.over; t += 1 / 60) {
      g.tick(t); far = Math.max(far, g.x);
      if (jump && t > jump) { g.release(0, 0); jump = 0; }
      const row = Math.round(g.y), ahead = Math.floor(g.x + 1.3);
      const danger = g.solid(row, ahead) || ![1, 2, 3, 4, 5, 6, 7].some((r) => r > row && g.solid(r, ahead)) || g.foes.some((e) => Math.abs(e.y - g.y) < 1 && e.x > g.x && e.x - g.x < 2);
      if (!jump && danger) { g.press(0, 0, t); jump = t + 0.42; }
    }
    expect(far).toBeGreaterThan(148); expect(g.round).toBe(2); expect(g.score).toBeGreaterThan(10);
    const idle = new Jumper(0, () => {}, () => 0.5); idle.press(7, 7, 0);
    for (let k = 0; k < 60 * 60 && !idle.over; k++) idle.tick(k / 60);
    expect(idle.over).toBe(true);
  });
  it('Klocki: pełny rząd znika i daje punkt', () => {
    const g = new Blocks(0, () => {}, () => 0.5);
    g.board[7].fill(1); g.board[7][0] = 0; g.board[6][3] = 1;
    // zrzut czegokolwiek nie zapełni kolumny 0, dopiero ręczne domknięcie
    g.board[7][0] = 1; g.press(0, 7, 0);
    for (let k = 0; k < 40; k++) g.tick(k / 60);
    expect(g.score).toBe(1); expect(g.board[7].every(Boolean)).toBe(false);
    for (let k = 40; k < 9000 && !g.over; k++) { g.tick(k / 60); if (k % 30 === 0) g.press(0, 7, k / 60); }
    expect(g.over).toBe(true);
  });
  it('Ping-pong: kto pilnuje piłki, wygrywa punkty, kto stoi, przegrywa', () => {
    let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const g = new Pong(0, () => {}, rnd), idle = new Pong(0, () => {}, rnd);
    for (let k = 0; k < 60 * 120; k++) { g.press(7, Math.floor(g.x), k / 60); g.tick(k / 60); }
    expect(g.score).toBeGreaterThan(g.lost);
    idle.press(7, 0, 0); for (let k = 0; k < 60 * 300 && !idle.over; k++) idle.tick(k / 60);
    expect(idle.over).toBe(true);
  });
  it('Wąż: skręca do pada, je i rośnie, ginie od ugryzienia', () => {
    const g = new Snake(0, () => {}, () => 0); // jedzenie w pierwszym wolnym polu
    expect(g.food).toBe(0);
    let k = 0; const run = (n: number) => { for (const end = k + n; k < end; k++) g.tick(k / 60); };
    g.press(0, 3, 0); run(60); expect(g.body[0][1]).toBe(3); expect(g.body[0][0]).toBeLessThan(4);
    while (g.body[0][0] !== 0) run(1);
    g.press(7, 0, 0); while (!g.score && k < 2000) run(1);
    expect(g.score).toBe(1); expect(g.body.length).toBe(4);
    g.body = [[4, 4], [3, 4], [5, 4], [4, 3], [4, 5], [0, 0]]; run(60);
    expect(g.over).toBe(true);
  });
  it('wszystkie gry rysują tylko pady siatki', () => {
    for (const id of GAME_ORDER) { let s = 7; const f = new Int32Array(81), g = newGame(id, 0, () => {}, () => (s = (s * 16807) % 2147483647) / 2147483647); for (let t = 0; t < 5; t += 0.1) { g.tick(t); g.draw(f, t); } expect(f.some(Boolean)).toBe(true); for (let i = 0; i < 81; i++) if (i < 9 || i % 9 === 8) expect(f[i]).toBe(0); }
  });
  it('Catch: zegar rusza od trafienia', () => {
    const g = newGame('catch', 0, () => {}, () => 0.5); expect(g.left(99)).toBe(30);
  });
});

it('Launchpad Pro: oba modele i właściwy port', () => {
  expect(identify('Launchpad Pro Standalone Port')?.model).toBe('Launchpad Pro');
  expect(identify('LPProMK3 MIDI')?.model).toBe('Launchpad Pro MK3');
  expect(rankPort('LPProMK3 MIDI')).toBeLessThan(rankPort('MIDIIN3 (LPProMK3 MIDI)'));
  expect(rankPort('Launchpad Pro Standalone Port')).toBeLessThan(rankPort('Launchpad Pro Live Port'));
});
