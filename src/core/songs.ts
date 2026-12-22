/** Wbudowane utwory: kompozycje z domeny publicznej w prostym zapisie nutowym plus własne demo. */
import { arrange, hueColor } from './midi';
import { emptyPattern, newPad, newProject, padKey, type Instrument, type MidiTrack, type Project, type SongEvent } from './types';

const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export function pitch(s: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(s);
  if (!m) throw new Error('Zła nuta: ' + s);
  return STEP[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 1) * 12;
}
/** „E4:1.5 C4+E4:2 -:1”: nuta lub akord, dwukropek, długość w ćwierćnutach; „-” to pauza. */
export function notes(src: string, bpm: number, vel = 0.8): MidiTrack['notes'] {
  const q = 60 / bpm;
  let b = 0;
  const out: MidiTrack['notes'] = [];
  for (const w of src.trim().split(/[\s|]+/)) {
    const [n, d] = w.split(':');
    const len = d === undefined ? 1 : Number(d);
    if (n !== '-') for (const x of n.split('+')) out.push({ t: b * q, dur: len * q * 0.95, note: pitch(x), vel });
    b += len;
  }
  return out;
}
const rep = (s: string, n: number) => Array(n).fill(s).join(' ');
/** Walczyk: bas i dwa akordy. */
const waltz = (bass: string, chord: string) => `${bass} ${chord} ${chord}`;

function song(id: string, title: string, author: string, bpm: number, parts: [string, Instrument, string, number][]): Project {
  const tracks: MidiTrack[] = parts.map(([name, inst, src, vel], i) => ({ id: i, name, inst, notes: notes(src, bpm, vel) }));
  const p = newProject({ id: 'builtin-' + id, title, author, source: 'builtin', bpm, updated: 0, midi: { tracks, play: 0 } });
  p.channels[0].reverb = 0.15; p.channels[5].reverb = 0.15;
  arrange(p, 0);
  return p;
}

function prelude(): Project {
  const bars = `C4 E4 G4 C5 E5|C4 D4 A4 D5 F5|B3 D4 G4 D5 F5|C4 E4 G4 C5 E5|C4 E4 A4 E5 A5|C4 D4 F#4 A4 D5|B3 D4 G4 D5 G5|B3 C4 E4 G4 C5|A3 C4 E4 G4 C5|D3 A3 D4 F#4 C5|G3 B3 D4 G4 B4|G3 Bb3 E4 G4 C#5|F3 A3 D4 A4 D5|F3 Ab3 D4 F4 B4|E3 G3 C4 G4 C5|E3 F3 A3 C4 F4|D3 F3 A3 C4 F4|G2 D3 G3 B3 F4|C3 E3 G3 C4 E4|C3 G3 Bb3 C4 E4|F2 F3 A3 C4 E4|F#2 C3 A3 C4 Eb4|Ab2 F3 B3 C4 D4|G2 F3 G3 B3 D4|G2 E3 G3 C4 E4|G2 D3 G3 C4 F4|G2 D3 G3 B3 F4|G2 Eb3 A3 C4 F#4|G2 E3 G3 C4 G4|G2 D3 G3 C4 F4|G2 D3 G3 B3 F4|C2 C3 G3 Bb3 E4`.split('|');
  let right = '', left = '';
  for (const b of bars) {
    const [a, b2, c, d, e] = b.split(' ');
    right += rep(`-:0.5 ${[c, d, e, c, d, e].map((n) => n + ':0.25').join(' ')}`, 2) + ' ';
    left += rep(`${a}:0.25 ${b2}:1.75`, 2) + ' ';
  }
  const q = (s: string) => s.split(' ').map((n) => n + ':0.25').join(' ');
  right += `-:0.5 ${q('F3 A3 C4 F4 C4 A3 C4 A3 F3 A3 F3 D3 F3 D3')} -:0.5 ${q('G3 B3 D4 F4 D4 B3 D4 B3 G3 B3 D3 F3 E3 D3')} E4+G4+C5:4`;
  left += 'C2:0.25 C3:3.75 C2:0.25 B2:3.75 C2+C3:4';
  return song('preludium', 'Preludium C-dur BWV 846', 'J. S. Bach', 68, [['Prawa ręka', 'piano', right, 0.7], ['Lewa ręka', 'piano', left, 0.7]]);
}

function demo(): Project {
  const p = newProject({ id: 'builtin-neon', title: 'Neon (demo z pętlami)', author: 'Launchpad Studio', source: 'builtin', bpm: 124, updated: 0 });
  const chords = [['Am', 'A3 C4 E4 G4'], ['F', 'F3 A3 C4 E4'], ['C', 'C4 E4 G4 B4'], ['G', 'G3 B3 D4 A4']];
  const put = (r: number, c: number, pad: Parameters<typeof newPad>[0]) => { p.pads[padKey(0, r, c)] = newPad(pad); };
  // góra: melodia (pentatonika a-moll), niżej akordy po nucie, bas i perkusja
  const lead = 'A5 C6 D6 E6 G6 A6 C7 D7 A4 C5 D5 E5 G5 A5 C6 E6'.split(' ');
  lead.forEach((n, i) => put(Math.floor(i / 8), i % 8, { name: n, color: hueColor(190 + (i % 8) * 8), sounds: [{ kind: 'synth', inst: i < 8 ? 'bell' : 'pluck', note: pitch(n) }], channel: 0 }));
  chords.forEach(([name, ns], k) => ns.split(' ').forEach((n, i) => put(2 + (k >> 1), (k % 2) * 4 + i, { name: `${name} ${n}`, color: hueColor(280 + k * 18), sounds: [{ kind: 'synth', inst: 'strings', note: pitch(n) }], mode: 'hold', channel: 1 })));
  'A1 C2 D2 E2 F2 G2 A2 C3'.split(' ').forEach((n, i) => put(4, i, { name: 'Bas ' + n, color: '#ff8000', sounds: [{ kind: 'synth', inst: 'bass', note: pitch(n) }], mode: 'hold', channel: 2 }));
  const kit: [string, string, string][] = [['Stopa', 'kick', '#ff2020'], ['Werbel', 'snare', '#ffcc00'], ['Klask', 'clap', '#ffcc00'], ['Hat', 'hat', '#40ff40'], ['O.Hat', 'openhat', '#40ff40'], ['Tom', 'tom', '#ff8000'], ['Rim', 'rim', '#ffcc00'], ['Crash', 'crash', '#40ff40']];
  kit.forEach(([name, id, color], i) => put(7, i, { name, color, sounds: [{ kind: 'sample', id: 'kit:' + id }], channel: 3, choke: id.includes('hat') ? 1 : 0 }));
  [['808', '808', '#ff2020'], ['Kick', 'kick', '#ff2020'], ['Hat', 'hat', '#40ff40'], ['Clap', 'clap', '#ffcc00']].forEach(([name, f, color], i) =>
    put(6, i, { name, color, sounds: [{ kind: 'sample', id: `url:samples/default/${f}.mp3` }], channel: 3 }));
  ['A5 E5 C5 A4', 'A4 C5 E5 A5'].forEach((ns, i) => put(6, 4 + i, { name: i ? 'Akord ↑' : 'Akord ↓', color: '#c040ff', sounds: ns.split(' ').map((n) => ({ kind: 'synth', inst: 'epiano', note: pitch(n) })), channel: 0 }));
  p.channels = p.channels.map((c, i) => ({ ...c, name: ['Melodia', 'Akordy', 'Bas', 'Perkusja'][i] ?? c.name, delay: i === 0 ? 0.35 : c.delay, reverb: i < 2 ? 0.3 : c.reverb }));
  const pat = emptyPattern();
  const on = (r: number, s: string) => [...s].forEach((x, i) => { pat[r][i] = pat[r][i + 16] = x === 'x'; });
  on(0, 'x...x...x...x...'); on(2, '....x.......x...'); on(3, 'x.x.x.x.x.x.x.xx'); on(4, '..x...x...x...x.');
  p.seq.patterns[0] = pat;
  const p2 = emptyPattern();
  [[0, 'x.....x...x.....'], [1, '....x.......x..x'], [3, 'xxxxxxxxxxxxxxxx'], [6, '..x..x....x..x..']].forEach(([r, s]) => [...(s as string)].forEach((x, i) => { p2[r as number][i] = p2[r as number][i + 16] = x === 'x'; }));
  p.seq.patterns[1] = p2;

  // gotowy przebieg utworu, 16 taktów
  const q = 60 / p.bpm, ev: SongEvent[] = [{ t: 0, type: 'page', page: 0, r: 0, c: 0 }];
  const hit = (b: number, len: number, r: number, c: number) => ev.push({ t: b * q, type: 'on', page: 0, r, c }, { t: (b + len) * q - 0.01, type: 'off', page: 0, r, c });
  const bass = [0, 4, 1, 5];
  const tune = [[0, 11], [0.75, 13], [1.5, 12], [2.5, 11], [3, 10], [4, 9], [4.75, 11], [5.5, 10], [6.5, 9], [8, 12], [8.75, 13], [9.5, 14], [10.5, 13], [11, 12], [12, 11], [12.75, 10], [13.5, 11], [14.5, 9], [15, 8]];
  for (let bar = 0; bar < 16; bar++) {
    const k = bar % 4, b = bar * 4;
    for (let i = 0; i < 4; i++) hit(b, 4, 2 + (k >> 1), (k % 2) * 4 + i);
    if (bar >= 2) for (let i = 0; i < 4; i++) { hit(b + i, 0.2, 7, 0); hit(b + i + 0.5, 0.2, 7, 3); }
    if (bar >= 4) { for (let i = 0; i < 4; i++) hit(b + i + 0.5, 0.45, 4, bass[k]); hit(b + 1, 0.2, 7, 2); hit(b + 3, 0.2, 7, 2); }
    if (bar >= 12 && k === 0) hit(b, 0.5, 7, 7);
  }
  for (const start of [16, 32, 48]) for (const [b, n] of tune) { const i = start === 48 ? n - 8 : n; hit(start + b, 0.4, Math.floor(i / 8), i % 8); }
  p.song = ev.sort((a, b) => a.t - b.t || (a.type === 'off' ? -1 : 0) - (b.type === 'off' ? -1 : 0));
  return p;
}

export function builtins(): Project[] {
  const ode = 'E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4';
  const odeB = 'D4 D4 E4 C4 D4 E4:0.5 F4:0.5 E4 C4 D4 E4:0.5 F4:0.5 E4 D4 C4 D4 G3:2';
  const odeBass = 'C3+G3:4 G2+G3:4 A2+E3:4 G2+D3:4';
  const elA = 'E5:0.5 D#5:0.5 E5:0.5 D#5:0.5 E5:0.5 B4:0.5 D5:0.5 C5:0.5 A4:1 -:0.5 C4:0.5 E4:0.5 A4:0.5 B4:1 -:0.5 E4:0.5 G#4:0.5 B4:0.5 C5:1 -:0.5 E4:0.5';
  const elEnd = 'E5:0.5 D#5:0.5 E5:0.5 D#5:0.5 E5:0.5 B4:0.5 D5:0.5 C5:0.5 A4:1 -:0.5 C4:0.5 E4:0.5 A4:0.5 B4:1 -:0.5 E4:0.5 C5:0.5 B4:0.5 A4:1.5';
  const am = 'A2:0.5 E3:0.5 A3:0.5 -:1.5', e = 'E2:0.5 E3:0.5 G#3:0.5 -:1.5';
  const elL = `-:1 -:3 ${am} ${e} ${am} -:3 ${am} ${e} A2:0.5 E3:0.5 A3:0.5`;
  const elB = 'B4:0.5 C5:0.5 D5:0.5 E5:1.5 G4:0.5 F5:0.5 E5:0.5 D5:1.5 F4:0.5 E5:0.5 D5:0.5 C5:1.5 E4:0.5 D5:0.5 C5:0.5 B4:1 -:0.5 E4:0.5 E5:0.5 -:0.5 -:0.5 E5:0.5 E6:0.5 -:1 D#5:0.5 E5:0.5 -:1 D#5:0.5';
  const elBL = '-:1.5 C3:0.5 G3:0.5 C4:0.5 -:1.5 G2:0.5 G3:0.5 B3:0.5 -:1.5 A2:0.5 E3:0.5 A3:0.5 -:1.5 E2:0.5 E3:0.5 E4:0.5 -:1.5 -:5';
  const canon = 'D3+A3 A2+E3 B2+F#3 F#2+C#3 G2+D3 D2+A2 G2+D3 A2+E3'.split(' ').map((x) => x + ':2').join(' ');
  const canonM = [
    'F#5:2 E5:2 D5:2 C#5:2 B4:2 A4:2 B4:2 C#5:2',
    'D5:2 C#5:2 B4:2 A4:2 G4:2 F#4:2 G4:2 E4:2',
    'D4 F#4 A4 G4 F#4 D4 F#4 E4 D4 B3 D4 A4 G4 B4 A4 G4',
    'F#4 D4 E4 C#5 D5 F#5 A5 A4 B4 G4 A4 F#4 D4 D5 D5:1.5 C#5:0.5',
    'D5:0.5 C#5:0.5 D5:0.5 D4:0.5 C#4:0.5 A4:0.5 E4:0.5 F#4:0.5 D4:0.5 D5:0.5 C#5:0.5 B4:0.5 C#5:0.5 F#5:0.5 A5:0.5 B5:0.5 G5:0.5 F#5:0.5 E5:0.5 G5:0.5 F#5:0.5 E5:0.5 D5:0.5 C#5:0.5 B4:0.5 A4:0.5 G4:0.5 F#4:0.5 E4:0.5 G4:0.5 F#4:0.5 E4:0.5',
    'D5:4',
  ].join(' ');
  const jbV = 'D4 B4 A4 G4 D4:3 D4:0.5 D4:0.5 D4 B4 A4 G4 E4:4 E4 C5 B4 A4 F#4:4 D5 D5 C5 A4 B4:4 D4 B4 A4 G4 D4:4 D4 B4 A4 G4 E4:3 E4 E4 C5 B4 A4 D5 D5 D5 D5 E5 D5 C5 A4 G4:2 D5:2';
  const jbC = 'B4 B4 B4:2 B4 B4 B4:2 B4 D5 G4:1.5 A4:0.5 B4:4 C5 C5 C5:1.5 C5:0.5 C5 B4 B4 B4:0.5 B4:0.5';
  const jb = `${jbV} ${jbC} B4 A4 A4 B4 A4:2 D5:2 ${jbC} D5 D5 C5 A4 G4:4`;
  const oom = (b: string, c: string, n = 1) => rep(`${b} ${c} ${b} ${c}`, n);
  const G = 'B3+D4', C = 'C4+E4', D = 'C4+D4', A = 'C#4+G4';
  const jbL = [oom('G2', G, 3), oom('C3', C), oom('C3', C), oom('D3', D), oom('D3', D), oom('G2', G), oom('G2', G, 3), oom('C3', C), oom('C3', C), oom('D3', D), oom('D3', D), oom('G2', G)].join(' ');
  const jbCL = [oom('G2', G, 4), oom('C3', C), oom('G2', G)].join(' ');
  const jbAll = `${jbL} ${jbCL} ${oom('A2', A)} ${oom('D3', D)} ${jbCL} ${oom('D3', D)} G2+G3:4`;
  const wC = waltz('C3', 'E3+G3'), wG = waltz('G2', 'F3+B3'), wF = waltz('F2', 'A3+C4');
  const cicha = 'G4:1.5 A4:0.5 G4 E4:3 G4:1.5 A4:0.5 G4 E4:3 D5:2 D5 B4:3 C5:2 C5 G4:3 A4:2 A4 C5:1.5 B4:0.5 A4 G4:1.5 A4:0.5 G4 E4:3 A4:2 A4 C5:1.5 B4:0.5 A4 G4:1.5 A4:0.5 G4 E4:3 D5:2 D5 F5:1.5 D5:0.5 B4 C5:3 E5:3 C5 G4 E4 G4:1.5 F4:0.5 D4 C4:3 C4:3';
  const cichaL = [rep(wC, 4), rep(wG, 2), rep(wC, 2), rep(wF, 2), rep(wC, 2), rep(wF, 2), rep(wC, 2), rep(wG, 2), rep(wC, 3), wG, 'C3+E3+G3:6'].join(' ');
  const kor = 'E5 B4:0.5 C5:0.5 D5 C5:0.5 B4:0.5 A4 A4:0.5 C5:0.5 E5 D5:0.5 C5:0.5 B4:1.5 C5:0.5 D5 E5 C5 A4 A4:2';
  const korB = '-:0.5 D5 F5:0.5 A5 G5:0.5 F5:0.5 E5:1.5 C5:0.5 E5 D5:0.5 C5:0.5 B4 B4:0.5 C5:0.5 D5 E5 C5 A4 A4:2';
  const bs = (a: string, b: string) => rep(`${a}:0.5 ${b}:0.5`, 4);
  const korL = `${bs('E2', 'E3')} ${bs('A2', 'A3')} ${bs('E2', 'E3')} ${bs('A2', 'A3')}`;
  const korBL = `${bs('D3', 'D4')} ${bs('C3', 'C4')} ${bs('E2', 'E3')} ${bs('A2', 'A3')}`;
  const kot = 'G4 E4 E4 F4 D4 D4 C4:0.5 E4:0.5 G4:2';
  const kot2 = 'G4 E4 E4 F4 D4 D4 C4:0.5 E4:0.5 C4:2';
  const kotL = `${wC} ${wG} C3+E3+G3:3`;
  return [
    demo(),
    song('kotek', 'Wlazł kotek na płotek', 'melodia ludowa', 110, [['Melodia', 'epiano', `${kot} ${kot2} ${kot} ${kot2}`, 0.9], ['Akompaniament', 'pluck', rep(kotL, 4), 0.35]]),
    song('oda', 'Oda do radości', 'L. van Beethoven', 112, [
      ['Melodia', 'piano', `${ode} E4:1.5 D4:0.5 D4:2 ${ode} D4:1.5 C4:0.5 C4:2 ${odeB} ${ode} D4:1.5 C4:0.5 C4:2`, 0.9],
      ['Akompaniament', 'strings', `${odeBass} ${odeBass.replace(/G2\+D3:4$/, 'G2+D3:2 C3+G3:2')} G2+D3:4 G2+D3:4 G2+D3:4 A2+E3:2 G2+D3:2 ${odeBass.replace(/G2\+D3:4$/, 'G2+D3:2 C3+G3:2')}`, 0.6]]),
    song('cicha', 'Cicha noc', 'F. X. Gruber', 84, [['Melodia', 'bell', cicha, 0.9], ['Akompaniament', 'epiano', cichaL, 0.35]]),
    song('jingle', 'Jingle Bells', 'J. L. Pierpont', 176, [['Melodia', 'bell', jb, 0.9], ['Akompaniament', 'pluck', jbAll, 0.4]]),
    song('korobeiniki', 'Korobiejniki', 'melodia ludowa', 144, [['Melodia', 'lead', `${kor} ${korB} ${kor} ${korB}`, 0.8], ['Bas', 'bass', `${korL} ${korBL} ${korL} ${korBL}`, 0.6]]),
    song('eliza', 'Dla Elizy (temat)', 'L. van Beethoven', 132, [['Prawa ręka', 'piano', `${elA} ${elEnd} ${elB} ${elA} ${elEnd}`, 0.8], ['Lewa ręka', 'piano', `${elL} ${elBL} ${elL}`, 0.6]]),
    song('kanon', 'Kanon D-dur (fragmenty)', 'J. Pachelbel', 92, [['Melodia', 'strings', canonM, 0.9], ['Podstawa', 'epiano', `${rep(canon, 5)} D2+D3+A3:4`, 0.6]]),
    prelude(),
  ];
}
