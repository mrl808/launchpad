import { DEFAULT_FX, Engine, type PluginHost } from '../engine/dsp';
import type { EngineIn, EngineOut } from '../engine/protocol';
import type { Project } from './types';

export interface Buf { l: Float32Array; r: Float32Array | null; rate: number }
type Progress = (x: number) => void;

/** Liczy dźwięk tym samym silnikiem, ale tak szybko, jak pozwala komputer. Kończy się, gdy ucichnie pogłos.
 *  Zajmuje cały wątek, więc program woła to przez `background.ts`. */
export function renderAudio(p: Project, msgs: EngineIn[], bufs: Map<string, Buf>, o: { rate?: number; tail?: number; dry?: boolean; host?: PluginHost; progress?: Progress } = {}): { l: Float32Array[]; r: Float32Array[]; rate: number } {
  const rate = o.rate ?? 44100, block = 512;
  let voices = 0;
  const e = new Engine(rate, (m: EngineOut) => { if (m.t === 'time') voices = m.voices; }, o.host);
  const routes = o.host ? (p.plugins ?? []).filter((x) => x.kind === 'inst' || !o.dry).map(({ id, kind, target }) => ({ id, kind, target })) : [];
  for (const x of p.plugins ?? []) o.host?.reset(x.id); // echo i pogłos z poprzedniego pliku
  e.post({ t: 'plugins', list: routes, bpm: p.bpm });
  for (const [id, b] of bufs) e.post({ t: 'load', id, ...b });
  if (!o.dry) p.channels.forEach((c, i) => e.post({ t: 'channel', i, gain: c.mute ? 0 : c.volume, delay: c.delay, reverb: c.reverb }));
  e.post({ t: 'fx', fx: { ...DEFAULT_FX, volume: o.dry ? 1 : DEFAULT_FX.volume, delayTime: Math.min(1.9, 45 / p.bpm) } });
  const at = (m: EngineIn) => ('at' in m ? m.at ?? 0 : 0);
  const list = [...msgs].sort((a, b) => at(a) - at(b));
  const end = list.reduce((x, m) => Math.max(x, at(m)), 0), tail = o.tail ?? 4;
  const l: Float32Array[] = [], r: Float32Array[] = [];
  let i = 0, quiet = 0, since = performance.now();
  for (let t = 0; ; t += block / rate) {
    // dokładamy po trochu, żeby kolejka silnika była krótka
    while (i < list.length && at(list[i]) < t + 0.5) e.post(list[i++]);
    const a = new Float32Array(block), b = new Float32Array(block);
    e.process(a, b);
    l.push(a); r.push(b);
    let peak = 0;
    for (let k = 0; k < block; k++) peak = Math.max(peak, Math.abs(a[k]), Math.abs(b[k]));
    quiet = peak < 0.0005 ? quiet + block / rate : 0;
    if (t > end && ((quiet > 0.3 && !voices) || (t > end + tail && !voices) || t > end + 120)) break;
    if (performance.now() - since > 40) { o.progress?.(end ? Math.min(1, t / end) : 1); since = performance.now(); }
  }
  // końcowa cisza zostaje najwyżej na chwilę
  const extra = Math.max(0, Math.floor((quiet - 0.05) * rate / block));
  if (extra) { l.length -= Math.min(extra, l.length - 1); r.length = l.length; }
  return { l, r, rate };
}

export async function mp3(a: { l: Float32Array[]; r: Float32Array[]; rate: number }, progress?: Progress): Promise<Uint8Array<ArrayBuffer>[]> {
  // koder jest duży, więc ładuje się dopiero przy pierwszym użyciu
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const enc = new Mp3Encoder(2, a.rate, 192), out: Uint8Array<ArrayBuffer>[] = [];
  const total = a.l.reduce((s, x) => s + x.length, 0), size = 1152 * 20;
  let L = new Int16Array(size), R = new Int16Array(size), n = 0, done = 0, since = performance.now();
  const q = (x: number) => Math.max(-1, Math.min(1, x)) * 32767;
  const keep = (b: Uint8Array) => { if (b.length) out.push(new Uint8Array(b)); };
  for (let k = 0; k < a.l.length; k++) for (let i = 0; i < a.l[k].length; i++) {
    L[n] = q(a.l[k][i]); R[n] = q(a.r[k][i]);
    if (++n < size) continue;
    keep(enc.encodeBuffer(L, R)); done += n; n = 0;
    if (performance.now() - since > 40) { progress?.(done / total); since = performance.now(); }
  }
  if (n) keep(enc.encodeBuffer(L.subarray(0, n), R.subarray(0, n)));
  keep(enc.flush());
  return out;
}
