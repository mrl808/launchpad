import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { importSong } from '../src/core/files';
import { LedPlayer } from '../src/core/leds';
import { practiceSteps } from '../src/core/practice';
import { cell, padCell } from '../src/core/types';
import { readUnipack } from '../src/core/unipack';

// Oczekiwania wzięte z zachowania aplikacji UniPad (kimjisub/unipad-android).
const pack = (files: Record<string, string | Uint8Array>, info = 'buttonX=8\nbuttonY=8\nchain=3') => {
  const e: Record<string, Uint8Array> = { info: strToU8(`title=T\n${info}`), keySound: strToU8(''), 'sounds/a.wav': new Uint8Array([1]), 'sounds/fx/B.wav': new Uint8Array([2]) };
  for (const [k, v] of Object.entries(files)) e[k] = typeof v === 'string' ? strToU8(v) : v;
  return readUnipack(e, 'x').project;
};
const song = (p: ReturnType<typeof pack>) => p.song.slice(1).map((e) => `${Math.round(e.t * 1000)} ${e.type} ${e.page}` + (e.type === 'page' ? '' : ` ${e.r}${e.c}`));

describe('keySound', () => {
  it('powtórzenia i zmiana strony', () => {
    const p = pack({ keySound: '1 1 1 a.wav 0\n1 1 2 a.wav 3\n1 1 3 a.wav -1\n1 1 4 a.wav 1 0\n1 1 5 a.wav 1 9\n1 1 6 a.wav 1 2 7 x' });
    expect([0, 1, 2, 3, 4, 5].map((c) => { const s = p.pads[`0-0-${c}`].sounds[0]; return s.kind === 'sample' && [s.loop, s.wormhole]; }))
      .toEqual([[0, undefined], [3, undefined], [undefined, undefined], [undefined, undefined], [undefined, 2], [undefined, 1]]);
  });
  it('ścieżki, pisownia Unicode i rozmiar siatki', () => {
    const p = pack({ keySound: '1 1 1 ./fx\\b.wav\n1 1 2 é.wav\n1 5 1 a.wav\n1 1 4 a.wav', 'sounds/e\u0301.wav': new Uint8Array([3]) }, 'buttonX=4\nbuttonY=3\nchain=1');
    expect(Object.keys(p.pads)).toEqual(['0-0-0', '0-0-1']);
  });
  it('UTF-16', () => {
    const s = '\ufeff1 1 1 a.wav', b = new Uint8Array(s.length * 2);
    [...s].forEach((c, i) => { b[i * 2] = c.charCodeAt(0) & 255; b[i * 2 + 1] = c.charCodeAt(0) >> 8; });
    expect(Object.keys(pack({ keySound: b }).pads)).toEqual(['0-0-0']);
  });
  it('koreańska paczka w CP949, także nazwy w archiwum', async () => {
    const name = [0xbc, 0xd2, 0xb8, 0xae]; // 소리
    const z = zipSync({ info: strToU8('title=T\nchain=1'), keySound: new Uint8Array([...strToU8('1 1 1 '), ...name, ...strToU8('.wav')]), 'sounds/QQQQ.wav': new Uint8Array([7]) });
    for (let i = 0; i < z.length - 3; i++) if (z[i] === 81 && z[i + 1] === 81 && z[i + 2] === 81 && z[i + 3] === 81) z.set(name, i);
    const { project, files } = await importSong('k.zip', z);
    expect(project.pads['0-0-0'].name).toBe('소리');
    expect([...files.values()]).toEqual([new Uint8Array([7])]);
  });
});

describe('autoPlay', () => {
  it('dźwięk zmienia stronę po 100 ms, a puszczenie trafia w naciśnięty pad', () => {
    const p = pack({ keySound: '1 1 1 a.wav 0 2', autoPlay: 'on 1 1\nd 50\nt 2 2\nd 100\noff 1 1\non 1 1' });
    expect(song(p)).toEqual(['0 on 0 00', '50 on 0 11', '50 off 0 11', '100 page 1', '150 off 0 00', '150 on 1 00']);
  });
  it('polecenie chain odwołuje zaległą zmianę strony, a kolejka zaczyna od nowa', () => {
    const p = pack({ keySound: '1 1 1 a.wav 1 2\n1 1 1 a.wav', autoPlay: 'o 1 1\nd 50\nc 1\no 1 1\nd 50\nc 3\nd 500' });
    expect(song(p)).toEqual(['0 on 0 00', '50 page 0', '50 on 0 00', '100 page 2', '600 page 2']);
    expect(practiceSteps(p.song).map((s) => !!s.reset)).toEqual([false, true]);
  });
  it('ujemne opóźnienie nie cofa zdarzeń', () => {
    expect(song(pack({ autoPlay: 't 1 1\nd 100\nd -60\nt 1 2\nd 100\nt 1 3' })).filter((x) => x.includes('on'))).toEqual(['0 on 0 00', '100 on 0 01', '140 on 0 02']);
  });
});

describe('światła', () => {
  const at = (p: LedPlayer, now: number, c: number) => { const f = new Int32Array(81); p.render(f, now); return f[c]; };
  const P = padCell(0, 0);
  it('bez „off” świeci dalej, a zgasić może tylko ten sam pad', () => {
    const { leds } = pack({ 'keyLED/1 1 1': 'o 1 1 FF0000', 'keyLED/1 1 2': 'f 1 1', 'keyLED/1 1 1 1 b': 'f 1 1' });
    const p = new LedPlayer();
    p.play('0-0-0', leds['0-0-0'][0], 0); expect(at(p, 5, P)).toBe(0xff0000);
    p.play('0-0-1', leds['0-0-1'][0], 6); expect(at(p, 7, P)).toBe(0xff0000);
    p.play('0-0-0', leds['0-0-0'][1], 8); expect(at(p, 9, P)).toBe(0);
  });
  it('pętla bez opóźnień świeci do puszczenia', () => {
    const { leds } = pack({ 'keyLED/1 1 1 0': 'o 1 1 FF0000\no 0 3 00FF00' });
    const p = new LedPlayer();
    p.play('0-0-0', leds['0-0-0'][0], 0);
    expect([at(p, 5, P), at(p, 5, cell(0, 2))]).toEqual([0xff0000, 0x00ff00]);
    p.release('0-0-0', 6); expect(at(p, 6, P)).toBe(0);
  });
  it('zmienia stronę w trakcie animacji', () => {
    const { leds } = pack({ 'keyLED/1 1 1': 'o 1 1 FF0000\nd 40\nc 2\nd 40\nf 1 1' });
    const pages: number[] = [], p = new LedPlayer((n) => pages.push(n));
    p.play('0-0-0', leds['0-0-0'][0], 0);
    at(p, 0.02, P); expect(pages).toEqual([]);
    at(p, 0.05, P); expect(pages).toEqual([1]);
    expect(at(p, 0.09, P)).toBe(0);
  });
});
