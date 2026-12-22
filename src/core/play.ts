import { kitId } from './midi';
import type { EngineIn, Trigger } from '../engine/protocol';
import { newPad, padKey, patternTime, type BackingNote, type Pad, type PadSound, type Project } from './types';

/** Zamiana zdarzeń projektu na polecenia silnika. Wspólna dla grania na żywo i eksportu do pliku. */
export type SoundId = (s: PadSound & { kind: 'sample' }) => string;
type Shape = Pick<Pad, 'volume' | 'pan' | 'pitch' | 'start' | 'end' | 'reverse' | 'attack' | 'release' | 'channel' | 'choke'>;
export function padTrigger(key: string, s: PadSound, p: Shape, loop: number, at: number | undefined, id: SoundId): Trigger {
  return {
    t: 'trig', key, at, gain: p.volume, pan: p.pan, channel: p.channel, choke: p.choke, attack: p.attack, release: p.release, mono: true,
    src: s.kind === 'sample' ? { kind: 'sample', id: id(s), start: p.start, end: p.end, rate: 2 ** (p.pitch / 12), reverse: p.reverse, loop } : { kind: 'synth', inst: s.inst, note: s.note + p.pitch },
  };
}
export const loopsOf = (pad: Pad, s: PadSound) => (pad.mode === 'loop' ? 0 : s.kind === 'sample' ? s.loop ?? 1 : 1);

export function backingTrigger(n: BackingNote, key: string, at: number, speed = 1, kit?: Project['kit']): Trigger {
  return {
    t: 'trig', key, at, gain: n.vel, pan: 0, channel: 5, choke: 0, attack: 0, release: 0.05, mono: false,
    src: n.inst === 'drum' ? { kind: 'sample', id: kitId(n.note, kit), start: 0, end: 1, rate: 1, reverse: false, loop: 1 } : { kind: 'synth', inst: n.inst, note: n.note, dur: n.dur / speed },
  };
}

/** Jeden krok sekwencera; `at` to czas kroku, a `long` jego długość w sekundach. */
export function stepTriggers(p: Project, pattern: number, i: number, at: number, long: number, id: SoundId): EngineIn[] {
  const out: EngineIn[] = [];
  p.seq.tracks.forEach((tr, k) => {
    const level = p.seq.patterns[pattern][k][i];
    if (!level) return;
    out.push(padTrigger(`seq:${k}`, tr.sound, { ...newPad(), volume: tr.volume * level, channel: tr.channel, choke: k === 3 || k === 4 ? 100 : 0 }, 1, at, id));
    if (tr.sound.kind === 'synth') out.push({ t: 'off', key: `seq:${k}`, at: at + long });
  });
  return out;
}
/** Kroki ułożonych wzorów w przedziale [from, to) sekund utworu. */
export function* orderSteps(p: Project, from: number, to: number): Generator<{ t: number; pattern: number; i: number }> {
  if (!p.seq.order.length) return;
  const step = 15 / p.bpm, n = p.seq.steps, total = n * p.seq.order.length;
  for (let s = Math.max(0, Math.ceil(from / step - 1e-6) - 1); s < total && s * step < to; s++) {
    const t = (s + (s % 2 ? p.seq.swing * 0.5 : 0)) * step;
    if (t >= from - 1e-9 && t < to - 1e-9) yield { t, pattern: p.seq.order[Math.floor(s / n)], i: s % n };
  }
}

/** Cały utwór jako lista poleceń z czasem od zera. */
export function songMessages(p: Project, id: SoundId, parts: { pads: boolean; backing: boolean }): EngineIn[] {
  const out: EngineIn[] = [];
  if (parts.backing) {
    p.backing.forEach((n, i) => out.push(backingTrigger(n, `song:${i % 512}`, n.t, 1, p.kit)));
    for (const s of orderSteps(p, 0, patternTime(p) * p.seq.order.length)) out.push(...stepTriggers(p, s.pattern, s.i, s.t, 15 / p.bpm, id));
  }
  if (parts.pads) {
    const cycle = new Map<string, number>(), looping = new Set<string>(), endless = new Set<string>();
    for (const e of p.song) {
      const key = padKey(e.page, e.r, e.c), pad = p.pads[key], voice = 'pad:' + key;
      if (e.type === 'page') { for (const k of cycle.keys()) if (k.startsWith(e.page + '-')) cycle.delete(k); continue; }
      if (!pad?.sounds.length) continue;
      if (e.type === 'off') { if (endless.delete(key) || pad.mode === 'hold') out.push({ t: 'off', key: voice, at: e.t }); continue; }
      if (pad.mode === 'loop' && looping.delete(key)) { out.push({ t: 'off', key: voice, at: e.t }); continue; }
      const n = cycle.get(key) ?? 0, s = pad.sounds[n % pad.sounds.length], loop = loopsOf(pad, s);
      cycle.set(key, n + 1);
      if (pad.mode === 'loop') looping.add(key);
      if (loop === 0 && pad.mode === 'oneshot') endless.add(key);
      out.push(padTrigger(voice, s, pad, loop, e.t, id));
      if (s.kind === 'synth' && pad.mode === 'oneshot') out.push({ t: 'off', key: voice, at: e.t + 0.35 });
    }
    // dźwięki bez końca muszą się kiedyś skończyć w pliku
    const last = p.song.at(-1)?.t ?? 0;
    for (const k of [...looping, ...endless]) out.push({ t: 'off', key: 'pad:' + k, at: last + 0.1 });
  }
  return out;
}
