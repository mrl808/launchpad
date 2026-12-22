import type { Instrument } from '../engine/protocol';
export type { Instrument };

/** Pozycja pada: strona 0.., wiersz 0–7 od góry, kolumna 0–7. */
export type PadKey = string;
export const padKey = (page: number, r: number, c: number): PadKey => `${page}-${r}-${c}`;
export const parseKey = (k: PadKey) => k.split('-').map(Number) as [number, number, number];
/** Komórka na siatce 9×9: rząd 0 to górne przyciski, kolumna 8 to prawe. */
export const cell = (row: number, col: number) => row * 9 + col;
export const padCell = (r: number, c: number) => cell(r + 1, c);

export type PadSound = { kind: 'sample'; id: string; loop?: number; wormhole?: number } | { kind: 'synth'; inst: Instrument; note: number };
export type PadMode = 'oneshot' | 'loop' | 'hold';
export interface Pad {
  name: string; color: string; sounds: PadSound[]; mode: PadMode;
  volume: number; pan: number; pitch: number; start: number; end: number; reverse: boolean;
  attack: number; release: number; channel: number; choke: number;
  /** wyrównanie startu w ćwierćnutach, 0 = od razu */
  quant: number;
}
export const newPad = (p: Partial<Pad> = {}): Pad => ({
  name: '', color: '#ffb000', sounds: [], mode: 'oneshot', volume: 1, pan: 0, pitch: 0, start: 0, end: 1, reverse: false,
  attack: 0, release: 0.03, channel: 0, choke: 0, quant: 0, ...p,
});

export interface SongEvent { t: number; type: 'on' | 'off' | 'page'; page: number; r: number; c: number }
export interface BackingNote { t: number; dur: number; inst: Instrument | 'drum'; note: number; vel: number }
/** Krok z `page` zmienia stronę zamiast światła. */
export interface LedStep { t: number; cell: number; color: string | null; page?: number }
export interface LedAnim { loop: number; length: number; steps: LedStep[] }
export interface LoopEvent { b: number; on: boolean; key?: PadKey; note?: number; inst?: Instrument }
export interface Loop { id: string; name: string; beats: number; events: LoopEvent[]; mute: boolean }
export interface SeqTrack { name: string; sound: PadSound; volume: number; channel: number }
export interface Sequencer { tracks: SeqTrack[]; patterns: boolean[][][]; steps: number; swing: number }
export interface Channel { name: string; volume: number; mute: boolean; delay: number; reverb: number }
export interface MidiTrack { id: number; name: string; inst: Instrument | 'drum'; notes: { t: number; dur: number; note: number; vel: number }[] }

export interface Project {
  id: string; title: string; author: string; source: 'own' | 'builtin' | 'unipack' | 'midi';
  bpm: number; pages: number; updated: number;
  pads: Record<PadKey, Pad>;
  song: SongEvent[]; backing: BackingNote[];
  leds: Record<PadKey, LedAnim[]>;
  loops: Loop[]; seq: Sequencer; channels: Channel[];
  samples: Record<string, string>;
  midi?: { tracks: MidiTrack[]; play: number };
}
export const uid = () => crypto.randomUUID().slice(0, 13).replace('-', '');

const DRUMS: [string, string][] = [['Stopa', 'kick'], ['Werbel', 'snare'], ['Klask', 'clap'], ['Hi-hat', 'hat'], ['Otwarty hat', 'openhat'], ['Tom', 'tom'], ['Rim', 'rim'], ['Shaker', 'shaker']];
export const emptyPattern = () => Array.from({ length: 8 }, () => Array<boolean>(32).fill(false));
export function newProject(p: Partial<Project> = {}): Project {
  return {
    id: uid(), title: 'Nowy projekt', author: '', source: 'own', bpm: 120, pages: 8, updated: Date.now(),
    pads: {}, song: [], backing: [], leds: {}, loops: [],
    seq: { tracks: DRUMS.map(([name, id]) => ({ name, sound: { kind: 'sample', id: 'kit:' + id }, volume: 0.8, channel: 6 })), patterns: Array.from({ length: 4 }, emptyPattern), steps: 16, swing: 0 },
    channels: Array.from({ length: 8 }, (_, i) => ({ name: ['Kanał 1', 'Kanał 2', 'Kanał 3', 'Kanał 4', 'Kanał 5', 'Podkład', 'Sekwencer', 'Klawisze'][i], volume: 0.85, mute: false, delay: 0, reverb: i === 7 ? 0.15 : 0 })),
    samples: {}, ...p,
  };
}
export const songLength = (p: Project) => Math.max(0, p.song.at(-1)?.t ?? 0, ...p.backing.slice(-50).map((n) => n.t + n.dur));
