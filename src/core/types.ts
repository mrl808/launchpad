import type { Instrument } from '../engine/protocol';
export type { Instrument };

/** Pozycja pada: strona 0.., wiersz 0–7 od góry, kolumna 0–7. */
export type PadKey = string;
export const padKey = (page: number, r: number, c: number): PadKey => `${page}-${r}-${c}`;
export const parseKey = (k: PadKey) => k.split('-').map(Number) as [number, number, number];
/** Komórka na siatce 9×9: rząd 0 to górne przyciski, kolumna 8 to prawe. */
export const cell = (row: number, col: number) => row * 9 + col;
export const padCell = (r: number, c: number) => cell(r + 1, c);

/** `bpm`: własne tempo nagrania; gdy jest podane, sampel dopasowuje się do tempa projektu bez zmiany wysokości. */
export type PadSound = { kind: 'sample'; id: string; loop?: number; wormhole?: number; bpm?: number } | { kind: 'synth'; inst: Instrument; note: number };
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
export interface LoopEvent { b: number; on: boolean; key?: PadKey; note?: number; inst?: Instrument; vel?: number }
export interface Loop { id: string; name: string; beats: number; events: LoopEvent[]; mute: boolean }
export interface SeqTrack { name: string; sound: PadSound; volume: number; channel: number }
/** Wzór to głośności kroków (0 = cisza). `order`: wzory grane kolejno w utworze. */
export interface Sequencer { tracks: SeqTrack[]; patterns: number[][][]; steps: number; swing: number; order: number[] }
export const LEVELS = [1, 0.6, 0.3];
export interface Channel { name: string; volume: number; mute: boolean; delay: number; reverb: number }
export interface MidiTrack { id: number; name: string; inst: Instrument | 'drum'; notes: { t: number; dur: number; note: number; vel: number }[] }

/** Wtyczka w projekcie. Bez ścieżki: projekt od kogoś nie może wskazać pliku do uruchomienia, liczy się `cid` z własnej listy. */
export interface Plugin { id: string; cid: string; name: string; kind: 'inst' | 'fx'; target: number | 'master'; state?: string }
/** Z cudzego pliku bierzemy tylko to, co ma właściwy kształt. */
export const cleanPlugins = (x: unknown): Plugin[] => (Array.isArray(x) ? x : []).flatMap((p): Plugin[] =>
  p && typeof p.id === 'string' && /^\w{1,40}$/.test(p.id) && typeof p.cid === 'string' && /^[0-9a-f]{32}$/i.test(p.cid)
    ? [{ id: p.id, cid: p.cid, name: String(p.name ?? '').slice(0, 100), kind: p.kind === 'inst' ? 'inst' : 'fx', target: [0, 1, 2, 3, 4, 5, 6, 7].includes(p.target) ? p.target : 'master', ...(typeof p.state === 'string' && { state: p.state }) }] : []).slice(0, 32);

export interface Project {
  id: string; title: string; author: string; source: 'own' | 'builtin' | 'unipack' | 'midi';
  bpm: number; pages: number; updated: number;
  pads: Record<PadKey, Pad>;
  song: SongEvent[]; backing: BackingNote[];
  leds: Record<PadKey, LedAnim[]>;
  loops: Loop[]; seq: Sequencer; channels: Channel[];
  samples: Record<string, string>;
  plugins?: Plugin[];
  midi?: { tracks: MidiTrack[]; play: number; level?: Level };
  /** Nagrana perkusja zamiast elektronicznej w podkładzie i na padach. */
  kit?: 'acoustic';
  /** Utwór pocięty automatycznie z nagrania `id`; pierwsza miara zaczyna się w `offset` sekund. */
  auto?: { id: string; level: Level; bpm: number; offset: number };
}
export type Level = 'easy' | 'medium' | 'hard';
export const uid = () => crypto.randomUUID().slice(0, 13).replace('-', '');

const DRUMS: [string, string][] = [['Kick', 'kick'], ['Snare', 'snare'], ['Clap', 'clap'], ['Hi-hat', 'hat'], ['Open hat', 'openhat'], ['Tom', 'tom'], ['Rim', 'rim'], ['Shaker', 'shaker']];
export const emptyPattern = () => Array.from({ length: 8 }, () => Array<number>(32).fill(0));
export function newProject(p: Partial<Project> = {}): Project {
  return {
    id: uid(), title: 'New project', author: '', source: 'own', bpm: 120, pages: 8, updated: Date.now(),
    pads: {}, song: [], backing: [], leds: {}, loops: [],
    seq: { tracks: DRUMS.map(([name, id]) => ({ name, sound: { kind: 'sample', id: 'kit:' + id }, volume: 0.8, channel: 6 })), patterns: Array.from({ length: 4 }, emptyPattern), steps: 16, swing: 0, order: [] },
    channels: Array.from({ length: 8 }, (_, i) => ({ name: ['Channel 1', 'Channel 2', 'Channel 3', 'Channel 4', 'Channel 5', 'Backing', 'Sequencer', 'Keys'][i], volume: 0.85, mute: false, delay: 0, reverb: i === 7 ? 0.15 : 0 })),
    samples: {}, ...p,
  };
}
/** Długość jednego przebiegu wzoru w sekundach. */
export const patternTime = (p: Project) => (p.seq.steps * 15) / p.bpm;
export const songLength = (p: Project) => Math.max(0, p.song.at(-1)?.t ?? 0, p.seq.order.length * patternTime(p), ...p.backing.slice(-50).map((n) => n.t + n.dur));
/** Projekty ze starszych wersji miały kroki tak/nie i nie miały kolejności wzorów. */
export function upgrade(p: Project): Project {
  p.seq.order ??= [];
  p.seq.patterns = p.seq.patterns.map((t) => t.map((r) => r.map(Number)));
  return p;
}
