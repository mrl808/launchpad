/** Wspólny protokół silnika: ten sam dla AudioWorklet i dla procesu ASIO. */
export type BuiltIn = 'piano' | 'epiano' | 'organ' | 'strings' | 'bass' | 'lead' | 'pluck' | 'bell' | 'upright' | 'church' | 'marimba' | 'vibes' | 'harp';
/** `vst:` + identyfikator wtyczki w projekcie. */
export type Instrument = BuiltIn | `vst:${string}`;
/** Pierwsze osiem wybiera się bocznymi przyciskami urządzenia, więc nowe dochodzą na końcu. */
export const INSTRUMENTS: BuiltIn[] = ['piano', 'epiano', 'organ', 'strings', 'bass', 'lead', 'pluck', 'bell', 'upright', 'church', 'marimba', 'vibes', 'harp'];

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
/** Wtyczka w torze dźwięku. Efekt stoi na kanale 0–7 albo na końcu (`master`). */
export interface Route { id: string; kind: 'inst' | 'fx'; target: number | 'master' }
/** Wtyczka do wczytania. `owner`: projekt, `state`: jej ustawienia (base64). */
export interface PluginSpec extends Route { owner: string; name: string; path: string; cid: string; state?: string }
export interface PluginEvent { t: 'plugin'; id: string; owner: string; type: 'loading' | 'ready' | 'failed' | 'state' | 'note'; message?: string; state?: string }
/** Wtyczka znaleziona na tym komputerze. */
export interface PluginFile { path: string; cid: string; name: string; vendor: string; inst: boolean }
export type EngineIn =
  | { t: 'plugins'; list: Route[]; bpm: number }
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
