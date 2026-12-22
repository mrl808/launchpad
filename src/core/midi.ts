import { ACOUSTIC } from '../engine/instruments';
import { newPad, newProject, padKey, type BackingNote, type Instrument, type Level, type MidiTrack, type Project, type SongEvent } from './types';

/** Parser Standard MIDI File (format 0 i 1). */
export function parseMidi(data: Uint8Array): { tracks: MidiTrack[]; bpm: number; title: string } {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tag = (o: number) => String.fromCharCode(...data.subarray(o, o + 4));
  let p = 0;
  if (tag(0) === 'RIFF') p = 20;
  if (data.length < p + 14 || tag(p) !== 'MThd') throw new Error('This is not a MIDI file');
  const division = v.getUint16(p + 12);
  p += 8 + v.getUint32(p + 4);
  type Raw = { tick: number; track: number; order: number } & ({ k: 'tempo'; us: number } | { k: 'on' | 'off'; ch: number; note: number; vel: number } | { k: 'prog'; ch: number; prog: number });
  const raw: Raw[] = [];
  const names: string[] = [];
  let track = 0, order = 0;
  while (p + 8 <= data.length) {
    const len = v.getUint32(p + 4);
    const isTrack = tag(p) === 'MTrk';
    p += 8;
    const end = Math.min(data.length, p + len);
    if (isTrack) {
      let tick = 0, status = 0;
      const varint = () => { let x = 0, b: number; do { b = data[p++] ?? 0; x = (x << 7) | (b & 127); } while (b & 128 && p < end); return x; };
      while (p < end) {
        tick += varint();
        if (data[p] & 128) status = data[p++];
        const base = { tick, track, order: order++ };
        if (status === 0xff) {
          const type = data[p++];
          const n = varint();
          if (type === 0x51 && n === 3) raw.push({ ...base, k: 'tempo', us: (data[p] << 16) | (data[p + 1] << 8) | data[p + 2] });
          if (type === 3) names[track] ??= new TextDecoder().decode(data.subarray(p, p + n)).trim();
          p += n;
          if (type === 0x2f) break;
        } else if (status === 0xf0 || status === 0xf7) p += varint();
        else {
          const cmd = status >> 4, ch = status & 15;
          const a = data[p++];
          const b = cmd === 12 || cmd === 13 ? 0 : data[p++];
          if (cmd === 9 && b > 0) raw.push({ ...base, k: 'on', ch, note: a, vel: b });
          else if (cmd === 8 || cmd === 9) raw.push({ ...base, k: 'off', ch, note: a, vel: 0 });
          else if (cmd === 12) raw.push({ ...base, k: 'prog', ch, prog: a });
          else if (cmd < 8) throw new Error('Damaged MIDI file');
        }
      }
      track++;
    }
    p = end;
  }
  raw.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const smpte = division & 0x8000;
  const perTick = (us: number) => smpte ? 1 / ((256 - (division >> 8)) * (division & 255)) : us / 1e6 / division;
  let sec = 0, last = 0, us = 500000, firstTempo = 0;
  const prog = Array<number>(16).fill(0);
  const tracks = new Map<string, MidiTrack>();
  const held = new Map<string, { t: number; vel: number; tr: MidiTrack }[]>();
  for (const e of raw) {
    sec += (e.tick - last) * perTick(us);
    last = e.tick;
    if (e.k === 'tempo') { us = e.us; firstTempo ||= us; }
    else if (e.k === 'prog') prog[e.ch] = e.prog;
    else {
      const hk = `${e.track}/${e.ch}/${e.note}`;
      if (e.k === 'on') {
        const inst = e.ch === 9 ? 'drum' : gm(prog[e.ch]);
        const tk = `${e.track}/${e.ch}/${inst}`;
        let tr = tracks.get(tk);
        if (!tr) tracks.set(tk, (tr = { id: tracks.size, name: names[e.track] || `Track ${tracks.size + 1}`, inst, notes: [] }));
        const list = held.get(hk) ?? [];
        list.push({ t: sec, vel: e.vel / 127, tr });
        held.set(hk, list);
      } else {
        const h = held.get(hk)?.shift();
        if (h) h.tr.notes.push({ t: h.t, dur: Math.max(0.05, sec - h.t), note: e.note, vel: h.vel });
      }
    }
  }
  for (const [k, list] of held) for (const h of list) h.tr.notes.push({ t: h.t, dur: 0.5, note: +k.split('/')[2], vel: h.vel });
  const out = [...tracks.values()].filter((t) => t.notes.length);
  for (const t of out) t.notes.sort((a, b) => a.t - b.t || a.note - b.note);
  if (!out.length) throw new Error('The MIDI file contains no notes');
  return { tracks: out, bpm: Math.round(6e7 / (firstTempo || 500000)), title: names[0] || '' };
}

export function gm(p: number): Instrument {
  if (p < 4 || p === 6 || p === 7) return 'piano';
  if (p < 8) return 'epiano';
  if (p === 11) return 'vibes';
  if (p === 12 || p === 13) return 'marimba';
  if (p < 16) return 'bell';
  if (p === 19) return 'church';
  if (p < 24) return 'organ';
  if (p === 32) return 'upright';
  if (p < 32) return 'pluck';
  if (p < 40) return 'bass';
  if (p < 45) return 'strings';
  if (p === 46) return 'harp';
  if (p < 48) return 'pluck';
  if (p < 56) return 'strings';
  if (p < 88) return 'lead';
  if (p < 96) return 'strings';
  if (p < 104) return 'bell';
  return 'pluck';
}
export function drumFor(note: number): string {
  if (note <= 36) return 'kick';
  if (note === 37) return 'rim';
  if (note === 39) return 'clap';
  if (note === 38 || note === 40) return 'snare';
  if (note === 42 || note === 44) return 'hat';
  if (note === 46) return 'openhat';
  if ([41, 43, 45, 47, 48, 50].includes(note)) return 'tom';
  if ([49, 51, 52, 53, 55, 57, 59].includes(note)) return 'crash';
  if (note === 56) return 'cowbell';
  return 'shaker';
}
export const kitId = (note: number, kit: Project['kit']): string => (kit ? ACOUSTIC : 'kit:') + drumFor(note);

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n: number) => NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
export const hueColor = (h: number, l = 0.55): string => {
  const f = (n: number) => { const k = (n + h / 30) % 12; const a = 0.95 * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
};

/** Domyślnie gramy melodię: wysoka, w miarę jednogłosowa i mająca dość nut. */
export function pickMelody(tracks: MidiTrack[]): number {
  const most = Math.max(...tracks.map((t) => t.notes.length));
  let best = tracks[0].id, score = -Infinity;
  for (const t of tracks) {
    if (t.inst === 'drum') continue;
    const avg = t.notes.reduce((s, n) => s + n.note, 0) / t.notes.length;
    const starts = new Set(t.notes.map((n) => Math.round(n.t * 25))).size;
    const s = avg + 30 * (starts / t.notes.length) + 25 * Math.min(1, (t.notes.length / most) * 2);
    if (s > score) { score = s; best = t.id; }
  }
  return best;
}

/** Prostsza partia: po jednym, najwyższym dźwięku naraz i nie gęściej niż co `gap` sekund. Reszta trafia do podkładu. */
export function thin<T extends { t: number; note: number }>(notes: T[], gap: number): { play: T[]; rest: T[] } {
  const play: T[] = [], rest: T[] = [];
  for (let i = 0, last = -Infinity; i < notes.length;) {
    let j = i;
    while (j < notes.length && notes[j].t - notes[i].t < 0.03) j++;
    const group = notes.slice(i, j), top = group.reduce((a, b) => (b.note > a.note ? b : a));
    const take = top.t - last >= gap - 0.03;
    if (take) { play.push(top); last = top.t; }
    rest.push(...group.filter((n) => !take || n !== top));
    i = j;
  }
  return { play, rest };
}

/** Rozkłada wybraną ścieżkę na pady; pozostałe grają jako podkład. */
export function arrange(p: Project, play: number, level: Level = p.midi!.level ?? 'hard'): void {
  const midi = p.midi!;
  midi.play = play; midi.level = level;
  const source = midi.tracks.find((t) => t.id === play)!;
  const split = level === 'hard' ? { play: source.notes, rest: [] } : thin(source.notes, (level === 'easy' ? 60 : 30) / p.bpm);
  const tr = { ...source, notes: split.play };
  const pitches = [...new Set(tr.notes.map((n) => n.note))].sort((a, b) => a - b);
  p.pads = {}; p.leds = {};
  // najniższy dźwięk w lewym dolnym rogu; mało dźwięków układamy na środku
  const rows = Math.ceil(Math.min(64, pitches.length) / 8);
  const base = Math.floor((8 - rows) / 2);
  const pos = new Map<number, [number, number, number]>();
  pitches.forEach((n, i) => {
    const k = i % 64;
    const at: [number, number, number] = [Math.floor(i / 64), 7 - base - Math.floor(k / 8), k % 8];
    pos.set(n, at);
    const drum = tr.inst === 'drum';
    p.pads[padKey(...at)] = newPad({
      name: drum ? drumFor(n) : noteName(n), color: hueColor(((n % 12) * 30 + 20) % 360),
      sounds: [drum ? { kind: 'sample', id: kitId(n, p.kit) } : { kind: 'synth', inst: tr.inst as Instrument, note: n }],
      mode: drum ? 'oneshot' : 'hold',
    });
  });
  p.pages = Math.max(8, Math.ceil(pitches.length / 64));
  const song: SongEvent[] = [];
  let page = -1;
  const lastOn = new Map<number, number>();
  for (const n of tr.notes) {
    const [pg, r, c] = pos.get(n.note)!;
    if (lastOn.get(n.note) === n.t) continue;
    lastOn.set(n.note, n.t);
    if (pg !== page) { song.push({ t: n.t, type: 'page', page: pg, r: 0, c: 0 }); page = pg; }
    song.push({ t: n.t, type: 'on', page: pg, r, c }, { t: n.t + n.dur * 0.97, type: 'off', page: pg, r, c });
  }
  const rank = { page: 1, off: 0, on: 2 };
  p.song = song.sort((a, b) => a.t - b.t || rank[a.type] - rank[b.type]);
  p.backing = [{ ...source, notes: split.rest }, ...midi.tracks.filter((t) => t.id !== play)]
    .flatMap((t) => t.notes.map((n): BackingNote => ({ ...n, inst: t.inst })))
    .sort((a, b) => a.t - b.t);
}

export function midiProject(data: Uint8Array, fileName: string, level: Level = 'hard'): Project {
  const { tracks, bpm, title } = parseMidi(data);
  const p = newProject({ title: fileName.replace(/\.midi?$/i, '') || title, source: 'midi', bpm: Math.min(300, Math.max(30, bpm)), midi: { tracks, play: 0 }, kit: 'acoustic' });
  arrange(p, pickMelody(tracks), level);
  return p;
}
