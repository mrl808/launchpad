/** Wspólny protokół silnika: ten sam dla AudioWorklet i dla procesu ASIO. */
export type Instrument = 'piano' | 'epiano' | 'organ' | 'strings' | 'bass' | 'lead' | 'pluck' | 'bell';
export const INSTRUMENTS: Instrument[] = ['piano', 'epiano', 'organ', 'strings', 'bass', 'lead', 'pluck', 'bell'];

export interface SampleSource {
  kind: 'sample'; id: string;
  start: number; end: number; // 0..1
  rate: number; reverse: boolean;
  /** liczba odtworzeń, 0 = bez końca */
  loop: number;
}
export interface SynthSource { kind: 'synth'; inst: Instrument; note: number; dur?: number }

export interface Trigger {
  t: 'trig'; key: string; src: SampleSource | SynthSource;
  gain: number; pan: number; channel: number; choke: number;
  attack: number; release: number;
  /** false: nie ucinaj poprzedniego głosu o tym samym kluczu */
  mono: boolean;
  /** czas silnika w sekundach; brak = natychmiast */
  at?: number;
}
export interface Fx { volume: number; filter: number; reso: number; delayTime: number; delayFb: number; stutter: number; crush: number }
export type EngineIn =
  | { t: 'load'; id: string; rate: number; l: Float32Array; r: Float32Array | null }
  | { t: 'unload'; id: string }
  | Trigger
  | { t: 'off'; key: string; at?: number }
  | { t: 'panic' }
  | { t: 'channel'; i: number; gain: number; delay: number; reverb: number }
  | { t: 'fx'; fx: Fx }
  | { t: 'rec'; on: boolean };
export type EngineOut =
  | { t: 'time'; time: number; peak: number; voices: number }
  | { t: 'end'; key: string }
  | { t: 'rec'; l: Float32Array; r: Float32Array; done: boolean };
