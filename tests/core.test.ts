import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { builtins, notes } from '../src/core/songs';
import { midiProject, parseMidi } from '../src/core/midi';
import { exportLpad, importSong } from '../src/core/files';
import { PALETTE } from '../src/core/palette';
import { cell, cleanPlugins, padCell } from '../src/core/types';
import { FLASH, identify, legacy, rankPort, toRedGreen } from '../src/midi/launchpad';
import { Engine, type PluginHost } from '../src/engine/dsp';
import { INSTRUMENTS, type EngineOut, type Route, type Trigger } from '../src/engine/protocol';
import { fileOf, spare, zoneFor, zoneIds } from '../src/engine/instruments';
import { existsSync } from 'node:fs';

describe('wbudowane utwory', () => {
  it('głosy mają równą długość i trafiają w istniejące pady', () => {
    for (const p of builtins()) {
      for (const e of p.song) if (e.type === 'on') expect(p.pads[`${e.page}-${e.r}-${e.c}`], p.title).toBeTruthy();
      if (!p.midi) continue;
      const ends = p.midi.tracks.map((t) => Math.max(...t.notes.map((n) => n.t + n.dur / 0.95)) * p.bpm / 60);
      expect(Math.abs(ends[0] - ends[1]), `${p.title}: ${ends}`).toBeLessThan(0.05);
    }
  });
  it('czyta zapis', () => expect(notes('C4 -:1 E4+G4:2', 60).map((n) => [n.t, n.note])).toEqual([[0, 60], [2, 64], [2, 67]]));
});

const smf = (body: number[], div = 96) => new Uint8Array([...strToU8('MThd'), 0, 0, 0, 6, 0, 0, 0, 1, div >> 8, div & 255, ...strToU8('MTrk'), 0, 0, 0, body.length, ...body]);
describe('MIDI', () => {
  const body = [0, 0xff, 0x51, 3, 0x0f, 0x42, 0x40, 0, 0x90, 60, 100, 96, 60, 0, 0, 64, 100, 0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, 96, 0x80, 64, 0, 0, 0xff, 0x2f, 0];
  it('zmiany tempa i running status', () => {
    const { tracks, bpm } = parseMidi(smf(body));
    expect(bpm).toBe(60);
    expect(tracks[0].notes.map((n) => [n.t, n.dur, n.note])).toEqual([[0, 1, 60], [1, 0.5, 64]]);
  });
  it('robi grywalny projekt', () => {
    const p = midiProject(smf(body), 'x.mid');
    expect(Object.keys(p.pads)).toHaveLength(2);
    expect(p.song.filter((e) => e.type === 'on')).toHaveLength(2);
  });
  it('odrzuca śmieci', () => expect(() => parseMidi(new Uint8Array(40))).toThrow());
});

describe('UniPack', () => {
  const zip = zipSync({
    'Song/info': strToU8('title=Test\r\nproducerName=Ja\r\nbuttonX=8\r\nbuttonY=8\r\nchain=2\r\n'),
    'Song/sounds/a b.wav': new Uint8Array([1]), 'Song/sounds/Loop.wav': new Uint8Array([2]),
    'Song/keySound': strToU8('1 1 2 a b.wav\n1 1 2 loop.wav 0 2\n1 9 9 a b.wav\n2 3 4 brak.wav\n2 8 8 a b.wav 3'),
    'Song/keyLED/1 1 2 1': strToU8('on 1 2 auto 5\nd 100\no 1 3 00FF00\non mc 9 a 21\noff 1 2'),
    'Song/autoPlay': strToU8('chain 1\non 1 2\ndelay 250\noff 1 2\nt 1 2\nd 100\nt 8 8'),
  });
  it('czyta dźwięki, światła i autoodtwarzanie', async () => {
    const { project: p, files, warnings } = await importSong('t.zip', zip);
    expect([p.title, p.author]).toEqual(['Test', 'Ja']);
    expect(files.size).toBe(2);
    expect(p.pads['0-0-1'].sounds).toMatchObject([{ id: `${p.id}/a b.wav` }, { loop: 0, wormhole: 1 }]);
    expect(p.pads['1-7-7'].sounds[0]).toMatchObject({ loop: 3 });
    expect(p.leds['0-0-1'][0].steps).toEqual([{ t: 0, cell: padCell(0, 1), color: '#ff0000' }, { t: 0.1, cell: padCell(0, 2), color: '#00ff00' }, { t: 0.1, cell: cell(1, 8), color: '#00ff00' }, { t: 0.1, cell: padCell(0, 1), color: null }]);
    const on = p.song.filter((e) => e.type === 'on');
    expect(on.map((e) => [e.t, e.page])).toEqual([[0, 0], [0.25, 0], [0.35, 1]]);
    expect(warnings.length).toBe(2);
  });
  it('własny format zachowuje projekt i sample', async () => {
    const { project, files } = await importSong('t.zip', zip);
    const back = await importSong('x.lpad', await exportLpad(project, files));
    expect(back.files).toEqual(files);
    expect({ ...back.project, id: 0, source: 0 }).toEqual({ ...project, id: 0, source: 0 });
  });
  it('paleta', () => { expect(PALETTE).toHaveLength(128); expect(PALETTE[127]).toBe('#4b1502'); expect(PALETTE[21]).toBe('#00ff00'); expect(PALETTE[72]).toBe('#ff0000'); });
});

describe('Launchpad', () => {
  const d = legacy('Mini');
  it('rozróżnia górny przycisk i prawy G mimo wspólnego numeru 104', () => {
    expect(d.input(new Uint8Array([0xb0, 104, 127]))).toEqual({ cell: cell(0, 0), on: true });
    expect(d.input(new Uint8Array([0x90, 104, 127]))).toEqual({ cell: cell(7, 8), on: true });
    expect(d.input(new Uint8Array([0x90, 0, 0]))).toEqual({ cell: cell(1, 0), on: false });
    expect(d.input(new Uint8Array([0x90, 9, 1]))).toBeNull();
  });
  it('koduje kolory czerwono-zielone i miganie', () => {
    const prev = new Int32Array(81), next = new Int32Array(81);
    next[cell(1, 0)] = 0xff0000; next[cell(8, 7)] = 0x00ff00; next[cell(0, 7)] = 0xff0000 | FLASH; next[cell(7, 8)] = 0x00ff00;
    expect(d.draw(prev, next, true)).toEqual([[0xb0, 111, 11], [0x90, 0, 15], [0x90, 104, 60], [0x90, 119, 60]]);
    expect(d.draw(prev, next, true)).toEqual([]);
  });
  it('duże zmiany wysyła trybem szybkim', () => {
    const next = new Int32Array(81).fill(0xff0000);
    const m = d.draw(new Int32Array(81), next, true);
    expect(m).toHaveLength(41);
    expect(m[0]).toEqual([0x92, 15, 15]);
  });
  it('kolory', () => { expect(toRedGreen(0x0000ff)[0]).toBe(0); expect(toRedGreen(0xffb000)).toEqual([3, 3]); expect(toRedGreen(0x330000)).toEqual([1, 0]); });
  it('rozpoznaje modele', () => {
    expect(identify('Launchpad Mini')?.rgb).toBe(false);
    expect(identify('Launchpad Mini 2')?.rgb).toBe(false);
    expect(identify('LPMiniMK3 MIDI')?.model).toBe('Launchpad Mini MK3');
    expect(identify('MIDI Keyboard')).toBeNull();
    expect(rankPort('MIDIOUT2 (LPMiniMK3 MIDI)')).toBeLessThan(rankPort('LPMiniMK3 MIDI'));
    const m = identify('LPMiniMK3 MIDI')!;
    expect(m.input(new Uint8Array([0x90, 81, 9]))).toEqual({ cell: cell(1, 0), on: true });
    expect(m.input(new Uint8Array([0xb0, 19, 9]))).toEqual({ cell: cell(8, 8), on: true });
  });
});

describe('silnik', () => {
  const trig = (o: Partial<Trigger>): Trigger => ({ t: 'trig', key: 'k', src: { kind: 'sample', id: 's', start: 0, end: 1, rate: 1, reverse: false, loop: 1 }, gain: 1, pan: 0, channel: 0, choke: 0, attack: 0, release: 0.01, mono: true, ...o });
  const make = () => {
    const out: EngineOut[] = [];
    const e = new Engine(48000, (m) => out.push(m));
    e.post({ t: 'fx', fx: { volume: 0.8, filter: 0, reso: 0, delayTime: 0.3, delayFb: 0, stutter: 0, crush: 0 } });
    e.post({ t: 'load', id: 's', rate: 48000, l: new Float32Array(1000).fill(0.5), r: null });
    const run = (n: number) => { const l = new Float32Array(n), r = new Float32Array(n); for (let i = 0; i < n; i += 128) e.process(l.subarray(i, Math.min(n, i + 128)), r.subarray(i, Math.min(n, i + 128))); return l; };
    return { e, out, run, ends: () => out.filter((m) => m.t === 'end') };
  };
  it('startuje z dokładnością do próbki i zgłasza koniec', () => {
    const { e, run, ends } = make();
    e.post(trig({ at: 300 / 48000 }));
    const l = run(2048);
    expect(l[299]).toBeCloseTo(0, 9); expect(l[300]).toBeCloseTo(0.4, 2); expect(l[1299]).toBeGreaterThan(0.3); expect(l[1300]).toBeCloseTo(0, 9);
    expect(ends()).toHaveLength(1);
  });
  it('pętla gra do puszczenia', () => {
    const { e, run, ends } = make();
    e.post(trig({ src: { kind: 'sample', id: 's', start: 0, end: 1, rate: 1, reverse: false, loop: 0 } }));
    expect(run(12800).at(-1)).toBeGreaterThan(0.3);
    e.post({ t: 'off', key: 'k' });
    expect(run(2048).at(-1)).toBeCloseTo(0, 9); expect(ends()).toHaveLength(1);
  });
  it('choke, retrigger i brak sampla', () => {
    const { e, run, ends } = make();
    e.post(trig({ key: 'a', choke: 1, src: { kind: 'synth', inst: 'organ', note: 60 } })); run(1280);
    e.post(trig({ key: 'b', choke: 1, src: { kind: 'sample', id: 'nie ma', start: 0, end: 1, rate: 1, reverse: false, loop: 1 } }));
    expect(run(2048).at(-1)).toBeCloseTo(0, 9);
    expect(ends().map((m) => m.t === 'end' && m.key)).toContain('b');
    expect(ends().map((m) => m.t === 'end' && m.key)).toContain('a');
  });
  it('wszystkie efekty i instrumenty dają skończony, ograniczony sygnał', () => {
    const { e, run } = make();
    e.post({ t: 'channel', i: 0, gain: 1, delay: 1, reverb: 1 });
    for (const inst of INSTRUMENTS) for (const note of [30, 60, 100]) e.post(trig({ key: inst + note, src: { kind: 'synth', inst, note } }));
    for (const filter of [-1, -0.4, 0.4, 1]) { e.post({ t: 'fx', fx: { volume: 1, filter, reso: 1, delayTime: 0.1, delayFb: 0.8, stutter: filter > 0.5 ? 0.1 : 0, crush: 0.5 } }); const l = run(12800); expect(l.every((x) => Number.isFinite(x) && Math.abs(x) <= 1)).toBe(true); expect(l.some((x) => Math.abs(x) > 1e-4)).toBe(true); }
  });
  it('nagrywa wynik', () => {
    const { e, run, out } = make();
    e.post({ t: 'rec', on: true }); run(30000 - (30000 % 128)); e.post({ t: 'rec', on: false });
    const rec = out.filter((m) => m.t === 'rec');
    expect(rec.reduce((s, m) => s + (m.t === 'rec' ? m.l.length : 0), 0)).toBe(29952);
    expect(rec.at(-1)).toMatchObject({ done: true });
  });
  it('nagrany instrument gra z najbliższej nuty, a pętla podtrzymuje dźwięk', () => {
    for (const i of INSTRUMENTS) for (const id of zoneIds(i)) expect(existsSync(`public/${fileOf(id)}`), id).toBe(true);
    const inst = INSTRUMENTS.find((i) => zoneFor(i, 60)?.zone.b)!, { id, zone } = zoneFor(inst, 60)!;
    const { e, run } = make();
    e.post({ t: 'load', id, rate: 48000, l: new Float32Array(zone.b! + 10).fill(0.5), r: null });
    e.post(trig({ src: { kind: 'synth', inst, note: 60 } }));
    expect(Math.abs(run(Math.ceil((zone.b! * 2) / 128) * 128).at(-1)!)).toBeGreaterThan(0.05);
    expect(spare('kit:ac-kick')).toBe('kit:kick');
  });
  describe('wtyczki', () => {
    const setup = (list: Route[], host = true) => {
      const log: string[] = [], out: EngineOut[] = [];
      let frame = 0;
      const fake: PluginHost = {
        ready: () => true, note: (id, on, note, _v, at) => log.push(`${id} ${on ? '+' : '-'}${note} ${frame + at}`), reset: () => {},
        process: (id, l, r) => { for (const b of [l, r]) for (let i = 0; i < b.length; i++) b[i] = id === 'syn' ? 0.25 : b[i] * 0.5; return true; },
      };
      const e = new Engine(48000, (m) => out.push(m), host ? fake : null);
      e.post({ t: 'fx', fx: { volume: 0.8, filter: 0, reso: 0, delayTime: 0.3, delayFb: 0, stutter: 0, crush: 0 } });
      e.post({ t: 'plugins', list, bpm: 120 });
      const run = (n: number) => { const l = new Float32Array(128), r = new Float32Array(128); for (const end = frame + n; frame < end; frame += 128) e.process(l, r); return l.at(-1)!; };
      return { e, log, run, ends: () => out.filter((m) => m.t === 'end').length };
    };
    const syn: Route = { id: 'syn', kind: 'inst', target: 0 }, note = (o: Partial<Trigger> = {}, n = 60) => trig({ src: { kind: 'synth', inst: 'vst:syn', note: n }, ...o });
    it('nuty trafiają w próbkę i kończą się raz', () => {
      const { e, log, run, ends } = setup([syn]);
      e.post(note({ at: 300 / 48000 })); e.post({ t: 'off', key: 'k', at: 1000 / 48000 }); run(2048);
      expect(log).toEqual(['syn +60 300', 'syn -60 1000']); expect(ends()).toBe(1);
    });
    it('długość nuty, choke i dwa pady na tej samej nucie', () => {
      const { e, log, run } = setup([syn]);
      e.post(trig({ src: { kind: 'synth', inst: 'vst:syn', note: 50, dur: 0.01 } })); run(1280);
      expect(log.splice(0)).toEqual(['syn +50 0', 'syn -50 480']);
      e.post(note({ key: 'a', choke: 1 })); e.post(note({ key: 'b', choke: 1 }, 64)); run(1280);
      expect(log.splice(0).map((x) => x.split(' ')[1])).toEqual(['+60', '-60', '+64']);
      e.post({ t: 'panic' }); expect(log.splice(0)).toHaveLength(1);
    });
    it('efekt działa na swoim kanale albo na całości', () => {
      const level = (list: Route[], channel = 0) => { const { e, run } = setup([syn, ...list]); e.post(note({ channel })); return Math.abs(run(4096)); };
      const dry = level([]);
      expect(dry).toBeGreaterThan(0.1);
      expect(level([{ id: 'fx', kind: 'fx', target: 0 }]) / dry).toBeCloseTo(0.5, 1);
      expect(level([{ id: 'fx', kind: 'fx', target: 0 }], 1) / dry).toBeCloseTo(1, 1);
      expect(level([{ id: 'fx', kind: 'fx', target: 'master' }], 1) / dry).toBeCloseTo(0.5, 1);
    });
    it('usunięta wtyczka puszcza nuty, a bez gospodarza gra pianino', () => {
      const a = setup([syn]); a.e.post(note()); a.run(128); a.e.post({ t: 'plugins', list: [], bpm: 120 }); expect(a.ends()).toBe(1);
      const b = setup([syn], false); b.e.post(note()); expect(Number.isFinite(b.run(1280))).toBe(true); expect(b.ends()).toBe(0);
    });
    it('z cudzego pliku bierze tylko poprawne wpisy', () => {
      const cid = 'A'.repeat(32);
      expect(cleanPlugins('x')).toEqual([]);
      expect(cleanPlugins([null, { id: '../x', cid }, { id: 'a', cid: 'zz' }, { id: 'a', cid, name: 'N', kind: 'inst', target: 99, path: 'C:/zle.vst3' }])).toEqual([{ id: 'a', cid, name: 'N', kind: 'inst', target: 'master' }]);
    });
  });
});
