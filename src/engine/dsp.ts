import { spare, zoneFor, type Zone } from './instruments';
import type { BuiltIn, EngineIn, EngineOut, Fx, Route, SampleSource, SynthSource, Trigger } from './protocol';

/**
 * Silnik dźwięku bez zależności od przeglądarki: wywołuje się tylko `process`.
 * Działa w AudioWorklet, w procesie ASIO i w testach.
 */
interface Buf { l: Float32Array; r: Float32Array; rate: number }
interface Patch { a: number; d: number; s: number; r: number; cut: number; env: number; gain: number; osc: 'sine' | 'saw' | 'square' | 'fm' | 'tri'; det: number; ratio: number; fm: number; uni?: number; res?: number; sub?: number; vib?: number }
/** Instrumenty z nagrań: głośność i czas wybrzmiewania po puszczeniu klawisza. */
const SAMPLED: Partial<Record<BuiltIn, { gain: number; r: number }>> = {
  piano: { gain: 1, r: 0.22 }, epiano: { gain: 1.3, r: 0.25 }, church: { gain: 1.3, r: 0.3 }, upright: { gain: 1.3, r: 0.12 },
  marimba: { gain: 1, r: 0.4 }, vibes: { gain: 0.9, r: 0.5 }, harp: { gain: 1, r: 0.8 },
};
const PATCH: Record<BuiltIn, Patch> = {
  piano: { a: 0.002, d: 1.4, s: 0, r: 0.18, cut: 1400, env: 5000, gain: 0.5, osc: 'tri', det: 1.0012, ratio: 1, fm: 0.9 },
  epiano: { a: 0.002, d: 1.8, s: 0, r: 0.25, cut: 9000, env: 0, gain: 0.42, osc: 'fm', det: 1, ratio: 1, fm: 1.6 },
  organ: { a: 0.01, d: 0.1, s: 0.9, r: 0.06, cut: 5000, env: 0, gain: 0.3, osc: 'sine', det: 2, ratio: 1, fm: 0 },
  strings: { a: 0.14, d: 0.4, s: 0.8, r: 0.4, cut: 2600, env: 900, gain: 0.3, osc: 'saw', det: 1.007, ratio: 1, fm: 0, uni: 6, res: 0.1, vib: 0.0025 },
  bass: { a: 0.003, d: 0.5, s: 0.5, r: 0.08, cut: 260, env: 1900, gain: 0.5, osc: 'saw', det: 1.003, ratio: 1, fm: 0, uni: 2, res: 0.35, sub: 0.7 },
  lead: { a: 0.005, d: 0.3, s: 0.6, r: 0.12, cut: 2200, env: 3000, gain: 0.32, osc: 'square', det: 1.005, ratio: 1, fm: 0, uni: 4, res: 0.3, sub: 0.25, vib: 0.002 },
  pluck: { a: 0.001, d: 0.45, s: 0, r: 0.2, cut: 500, env: 6500, gain: 0.45, osc: 'saw', det: 1.006, ratio: 1, fm: 0, uni: 4, res: 0.25 },
  bell: { a: 0.001, d: 2.2, s: 0, r: 0.6, cut: 12000, env: 0, gain: 0.3, osc: 'fm', det: 1, ratio: 3.5, fm: 1.8 },
  // tylko do czasu wczytania nagrań
  upright: { a: 0.003, d: 0.8, s: 0, r: 0.12, cut: 300, env: 1200, gain: 0.5, osc: 'tri', det: 1, ratio: 1, fm: 0.5 },
  church: { a: 0.03, d: 0.1, s: 0.9, r: 0.3, cut: 5000, env: 0, gain: 0.3, osc: 'sine', det: 2, ratio: 1, fm: 0 },
  marimba: { a: 0.001, d: 0.5, s: 0, r: 0.3, cut: 9000, env: 0, gain: 0.4, osc: 'fm', det: 1, ratio: 4, fm: 0.6 },
  vibes: { a: 0.001, d: 2.2, s: 0, r: 0.5, cut: 9000, env: 0, gain: 0.35, osc: 'fm', det: 1, ratio: 4, fm: 0.4 },
  harp: { a: 0.001, d: 1.2, s: 0, r: 0.6, cut: 700, env: 4000, gain: 0.45, osc: 'tri', det: 1.001, ratio: 1, fm: 0.4 },
};
const TAU = Math.PI * 2;
const MAX_VOICES = 96;

class Voice {
  active = true;
  releasing = false;
  killed = false;
  private age = 0;
  private env = 0;
  private rel = 1;
  private relStep = 0;
  // sample
  private pos = 0;
  private plays = 0;
  private lo = 0;
  private hi = 0;
  private step = 0;
  // synth
  private p1 = 0;
  private p2 = 0;
  private inc = 0;
  private f1 = 0;
  private f2 = 0;
  private patch: Patch | null = null;
  private durFrames = Infinity;
  /** nagranie nuty zamiast syntezy */
  private zone: Zone | null = null;
  private relTime: number;
  /** fazy i przyrosty kilku rozstrojonych generatorów */
  private uni: { p: number; k: number; l: number; r: number }[] = [];
  private flt = [0, 0, 0, 0];
  private lfo = 0;
  private gl: number;
  private gr: number;

  constructor(readonly trig: Trigger, private buf: Buf | null, private sr: number, zone: Zone | null = null) {
    this.relTime = trig.release;
    const angle = ((trig.pan + 1) * Math.PI) / 4;
    this.gl = trig.gain * Math.cos(angle) * Math.SQRT2;
    this.gr = trig.gain * Math.sin(angle) * Math.SQRT2;
    if (trig.src.kind === 'sample' && buf) {
      const s = trig.src;
      const n = buf.l.length;
      this.lo = Math.max(0, Math.floor(s.start * n));
      this.hi = Math.max(this.lo + 1, Math.min(n, Math.ceil(s.end * n)));
      this.step = (s.rate * buf.rate) / sr;
      this.pos = s.reverse ? this.hi - 1 : this.lo;
      this.plays = s.loop;
    } else if (trig.src.kind === 'synth') {
      const s = trig.src;
      const p = (this.patch = PATCH[s.inst as BuiltIn] ?? PATCH.piano), made = SAMPLED[s.inst as BuiltIn];
      this.relTime = p.r;
      this.inc = (440 * 2 ** ((s.note - 69) / 12)) / sr;
      if (s.dur !== undefined) this.durFrames = Math.max(1, Math.round(s.dur * sr));
      if (zone && buf && made) {
        this.zone = zone;
        this.relTime = made.r;
        this.gl *= made.gain; this.gr *= made.gain;
        this.hi = buf.l.length;
        this.step = (2 ** ((s.note - zone.n - (zone.c ?? 0) / 100) / 12) * buf.rate) / sr;
      } else for (let i = 0, n = p.uni ?? 0; i < n; i++) {
        // para o tej samej wysokości stoi po przeciwnych stronach, środek zostaje pewny
        const x = n > 1 ? (2 * i) / (n - 1) - 1 : 0, side = (i % 2 ? 1 : -1) * Math.min(0.8, n / 6);
        this.uni.push({ p: (i * 0.381966 + 0.13) % 1, k: p.det ** x, l: Math.sqrt((1 - side) / n), r: Math.sqrt((1 + side) / n) });
      }
    } else this.active = false;
  }

  release(seconds = this.relTime): void {
    const step = 1 / Math.max(1, seconds * this.sr);
    if (this.releasing && step <= this.relStep) return;
    this.releasing = true;
    this.relStep = step;
  }

  kill(): void { this.killed = true; this.release(0.004); }

  render(l: Float32Array, r: Float32Array, from: number, to: number): void {
    if (this.trig.src.kind === 'sample') this.sample(this.trig.src, l, r, from, to);
    else if (this.zone) this.recorded(this.zone, l, r, from, to);
    else if (this.uni.length) this.wide(l, r, from, to);
    else this.synth(this.trig.src, l, r, from, to);
  }

  private relGain(): number {
    if (!this.releasing) return 1;
    this.rel -= this.relStep;
    if (this.rel <= 0) { this.active = false; return 0; }
    return this.rel;
  }

  private sample(s: SampleSource, l: Float32Array, r: Float32Array, from: number, to: number): void {
    const { l: bl, r: br } = this.buf!;
    const attack = this.trig.attack * this.sr;
    const last = this.hi - 1;
    for (let i = from; i < to && this.active; i++) {
      const g = this.relGain() * (this.age < attack ? this.age / attack : 1);
      const k = Math.floor(this.pos);
      const f = this.pos - k;
      const k2 = k + 1 > last ? last : k + 1;
      l[i] += (bl[k] + (bl[k2] - bl[k]) * f) * g * this.gl;
      r[i] += (br[k] + (br[k2] - br[k]) * f) * g * this.gr;
      this.age++;
      this.pos += s.reverse ? -this.step : this.step;
      const over = s.reverse ? this.pos < this.lo : this.pos >= this.hi;
      if (over) {
        if (s.loop === 0 || --this.plays > 0) {
          const len = this.hi - this.lo;
          this.pos = this.lo + ((((this.pos - this.lo) % len) + len) % len);
        } else this.active = false;
      }
    }
  }

  private recorded(z: Zone, l: Float32Array, r: Float32Array, from: number, to: number): void {
    const { l: bl, r: br, rate } = this.buf!;
    const a = (z.a ?? 0) * (rate / 48000), b = (z.b ?? 0) * (rate / 48000), last = this.hi - 1;
    for (let i = from; i < to && this.active; i++) {
      if (this.age++ >= this.durFrames && !this.releasing) this.release();
      const g = this.relGain(), k = Math.floor(this.pos), f = this.pos - k;
      const k0 = k > 0 ? k - 1 : 0, k2 = k < last ? k + 1 : last, k3 = k + 2 < last ? k + 2 : last;
      l[i] += cubic(bl[k0], bl[k], bl[k2], bl[k3], f) * g * this.gl;
      r[i] += cubic(br[k0], br[k], br[k2], br[k3], f) * g * this.gr;
      this.pos += this.step;
      if (b > a && b < last) { while (this.pos >= b) this.pos -= b - a; }
      else if (this.pos > last) this.active = false;
    }
  }

  /** Kilka rozstrojonych generatorów w stereo i filtr z rezonansem. */
  private wide(l: Float32Array, r: Float32Array, from: number, to: number): void {
    const p = this.patch!, { sr, flt, uni } = this, saw = p.osc === 'saw';
    const aStep = 1 / (p.a * sr), decay = Math.exp(-4.5 / (p.d * sr)), k = 2 - 1.8 * (p.res ?? 0);
    let decaying = this.age * aStep >= 1, g = 0, a1 = 0, bend = 1;
    for (let i = from; i < to && this.active; i++) {
      if (this.age++ >= this.durFrames && !this.releasing) this.release();
      if (!decaying) { this.env += aStep; if (this.env >= 1) { this.env = 1; decaying = true; } }
      else this.env = p.s + (this.env - p.s) * decay;
      if (decaying && p.s === 0 && this.env < 0.0004) { this.active = false; break; }
      if (!g || this.age % 16 === 0) {
        g = Math.tan(Math.PI * Math.min(0.42, (p.cut + this.inc * sr * 0.5 + p.env * this.env * this.env) / sr));
        a1 = 1 / (1 + g * (g + k));
        // wibrato narasta dopiero w długich dźwiękach
        this.lfo = (this.age / sr) * 5.2;
        bend = 1 + (p.vib ?? 0) * Math.min(1, Math.max(0, this.age / sr - 0.25) * 2) * Math.sin(TAU * this.lfo);
      }
      let x = 0, y = 0;
      for (const u of uni) {
        const inc = this.inc * u.k * bend;
        u.p += inc; if (u.p >= 1) u.p -= 1;
        const w = saw ? blepSaw(u.p, inc) : blepSquare(u.p, inc);
        x += w * u.l; y += w * u.r;
      }
      if (p.sub) { this.p2 += this.inc * 0.5; if (this.p2 >= 1) this.p2 -= 1; const s = Math.sin(TAU * this.p2) * p.sub; x += s; y += s; }
      const e = this.relGain() * this.env * p.gain;
      l[i] += svf(x, flt, 0, g, k, a1, true) * e * this.gl;
      r[i] += svf(y, flt, 2, g, k, a1, true) * e * this.gr;
    }
  }

  private synth(_s: SynthSource, l: Float32Array, r: Float32Array, from: number, to: number): void {
    const p = this.patch!;
    const { sr } = this;
    const aStep = 1 / (p.a * sr);
    const decay = Math.exp(-4.5 / (p.d * sr));
    let decaying = this.age * aStep >= 1;
    for (let i = from; i < to && this.active; i++) {
      if (this.age++ >= this.durFrames && !this.releasing) this.release();
      if (!decaying) { this.env += aStep; if (this.env >= 1) { this.env = 1; decaying = true; } }
      else this.env = p.s + (this.env - p.s) * decay;
      if (decaying && p.s === 0 && this.env < 0.0004) { this.active = false; break; }
      const g = this.relGain() * this.env * p.gain;
      this.p1 += this.inc; if (this.p1 >= 1) this.p1 -= 1;
      const inc2 = this.inc * (p.osc === 'fm' ? p.ratio : p.det);
      this.p2 += inc2; if (this.p2 >= 1) this.p2 -= Math.floor(this.p2);
      let x: number;
      switch (p.osc) {
        case 'fm': x = Math.sin(TAU * this.p1 + Math.sin(TAU * this.p2) * p.fm * this.env); break;
        case 'sine': x = Math.sin(TAU * this.p1) + 0.5 * Math.sin(TAU * this.p2) + 0.25 * Math.sin(TAU * this.p1 * 3); break;
        case 'tri': x = Math.sin(TAU * this.p1 + Math.sin(TAU * this.p2) * p.fm * this.env) * 0.8 + (blepSaw(this.p1, this.inc) + blepSaw(this.p2, inc2)) * 0.25; break;
        case 'square': x = 0.5 * (blepSquare(this.p1, this.inc) + blepSquare(this.p2, inc2)); break;
        default: x = 0.5 * (blepSaw(this.p1, this.inc) + blepSaw(this.p2, inc2));
      }
      const c = Math.min(0.95, 1 - Math.exp((-TAU * Math.min(p.cut + p.env * this.env * this.env, sr * 0.45)) / sr));
      this.f1 += c * (x - this.f1);
      this.f2 += c * (this.f1 - this.f2);
      l[i] += this.f2 * g * this.gl;
      r[i] += this.f2 * g * this.gr;
    }
  }
}
/** Interpolacja Hermite'a: przy zmianie wysokości nie matowi góry tak jak liniowa. */
function cubic(a: number, b: number, c: number, d: number, f: number): number {
  const x = (c - a) / 2, y = a - 2.5 * b + 2 * c - d / 2, z = (d - a) / 2 + 1.5 * (b - c);
  return ((z * f + y) * f + x) * f + b;
}
function blep(t: number, dt: number): number {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}
const blepSaw = (t: number, dt: number) => 2 * t - 1 - blep(t, dt);
const blepSquare = (t: number, dt: number) => (t < 0.5 ? 1 : -1) + blep(t, dt) - blep((t + 0.5) % 1, dt);

class Comb {
  private b: Float32Array; private i = 0; private lp = 0;
  constructor(n: number) { this.b = new Float32Array(n); }
  run(x: number): number {
    const y = this.b[this.i];
    this.lp = y * 0.75 + this.lp * 0.25;
    this.b[this.i] = x + this.lp * 0.84 + 1e-20;
    if (++this.i === this.b.length) this.i = 0;
    return y;
  }
}
class Allpass {
  private b: Float32Array; private i = 0;
  constructor(n: number) { this.b = new Float32Array(n); }
  run(x: number): number {
    const b = this.b[this.i];
    this.b[this.i] = x + b * 0.5;
    if (++this.i === this.b.length) this.i = 0;
    return b - x;
  }
}
class Reverb {
  private c: Comb[]; private a: Allpass[];
  constructor(sr: number, spread: number) {
    const k = sr / 44100;
    this.c = [1116, 1188, 1277, 1356, 1422, 1491].map((n) => new Comb(Math.round((n + spread) * k)));
    this.a = [556, 441, 341].map((n) => new Allpass(Math.round((n + spread) * k)));
  }
  run(x: number): number {
    let y = 0;
    for (const c of this.c) y += c.run(x);
    for (const a of this.a) y = a.run(y);
    return y * 0.12;
  }
}

export const DEFAULT_FX: Fx = { volume: 0.8, filter: 0, reso: 0.2, delayTime: 0.375, delayFb: 0.35, stutter: 0, crush: 0 };
/** Nuta trzymana na wtyczce; `up` z `at` puszcza dokładnie tę, a nie następną o tym samym kluczu. */
interface Held { key: string; id: string; note: number; choke: number }
type Timed = { at: number; seq: number; msg: Trigger | { t: 'off'; key: string } | { t: 'up'; key: string; held: Held } };
/** Gospodarz wtyczek; ma go tylko proces dźwięku w programie. Bez niego nuty wtyczek gra zwykłe pianino. */
export interface PluginHost {
  ready(id: string): boolean;
  note(id: string, on: boolean, note: number, velocity: number, offset: number): void;
  /** Efekt zmienia bufory w miejscu, instrument je nadpisuje. `false`: nic nie zrobiła. */
  process(id: string, l: Float32Array, r: Float32Array, n: number, frame: number, bpm: number): boolean;
  reset(id: string): void;
}

export class Engine {
  frame = 0;
  private bufs = new Map<string, Buf>();
  private voices: Voice[] = [];
  private queue: Timed[] = [];
  private seq = 0;
  private ch = Array.from({ length: 8 }, () => ({ gain: 1, cur: 1, delay: 0, reverb: 0 }));
  private fx: Fx = { ...DEFAULT_FX };
  private vol = DEFAULT_FX.volume;
  /** osobna para na każdy kanał, bo efekty wtyczek potrzebują całego bloku */
  private bus: { l: Float32Array; r: Float32Array; used: boolean }[] = [];
  private pl = new Float32Array(0);
  private pr = new Float32Array(0);
  private plugins: Route[] = [];
  private bpm = 120;
  private held: Held[] = [];
  /** kanał ostatniej nuty każdego instrumentu z wtyczki */
  private out = new Map<string, number>();
  private dl: Float32Array; private dr: Float32Array; private di = 0;
  private sends: Float32Array[] = [];
  private rvL: Reverb; private rvR: Reverb;
  private filt = [0, 0, 0, 0];
  private st = { on: 0, len: 0, pos: 0, i: 0 };
  private hl: Float32Array; private hr: Float32Array;
  private hold = [0, 0, 0];
  private limit = 1;
  private recording = false;
  private recL: Float32Array[] = []; private recR: Float32Array[] = []; private recN = 0;
  private peak = 0;
  private lastReport = -1e9;

  constructor(readonly sr: number, private emit: (m: EngineOut) => void, private host: PluginHost | null = null) {
    this.dl = new Float32Array(sr * 2); this.dr = new Float32Array(sr * 2);
    this.hl = new Float32Array(sr * 2); this.hr = new Float32Array(sr * 2);
    this.rvL = new Reverb(sr, 0); this.rvR = new Reverb(sr, 23);
  }

  get time(): number { return this.frame / this.sr; }

  post(m: EngineIn): void {
    switch (m.t) {
      case 'load': this.bufs.set(m.id, { l: m.l, r: m.r ?? m.l, rate: m.rate }); break;
      case 'unload': this.bufs.delete(m.id); break;
      case 'trig': case 'off': {
        const at = m.at === undefined ? this.frame : Math.max(this.frame, Math.round(m.at * this.sr));
        this.enqueue(at, m);
        break;
      }
      case 'panic': {
        const keys = new Set<string>();
        for (const q of this.queue) keys.add(q.msg.key);
        this.queue = [];
        for (const v of this.voices) { keys.add(v.trig.key); v.kill(); }
        for (const h of this.held) { keys.add(h.key); this.host?.note(h.id, false, h.note, 0, 0); }
        this.held = [];
        for (const p of this.plugins) this.host?.reset(p.id);
        for (const key of keys) this.emit({ t: 'end', key });
        break;
      }
      case 'plugins': {
        const ids = new Set(m.list.map((p) => p.id));
        this.plugins = m.list; this.bpm = m.bpm;
        const gone = this.held.filter((h) => !ids.has(h.id));
        this.held = this.held.filter((h) => ids.has(h.id));
        for (const h of gone) this.finished(h.key);
        break;
      }
      case 'channel': { const c = this.ch[m.i]; if (c) { c.gain = m.gain; c.delay = m.delay; c.reverb = m.reverb; } break; }
      case 'fx': this.fx = m.fx; break;
      case 'rec': if (m.on) { this.recording = true; } else if (this.recording) { this.recording = false; this.flushRec(true); } break;
    }
  }

  private enqueue(at: number, msg: Timed['msg']): void {
    let i = this.queue.length;
    while (i > 0 && this.queue[i - 1].at > at) i--;
    this.queue.splice(i, 0, { at, seq: this.seq++, msg });
  }
  private letGo(pick: (h: Held) => boolean, offset: number): void {
    const gone = this.held.filter(pick);
    if (!gone.length) return;
    this.held = this.held.filter((h) => !gone.includes(h));
    for (const h of gone) {
      // ta sama nuta mogła być zagrana z drugiego pada i ma dalej trwać
      if (!this.held.some((x) => x.id === h.id && x.note === h.note)) this.host!.note(h.id, false, h.note, 0, offset);
      this.finished(h.key);
    }
  }

  private exec(m: Timed['msg'], offset: number): void {
    if (m.t === 'up') { this.letGo((h) => h === m.held, offset); return; }
    if (m.t === 'off') {
      this.letGo((h) => h.key === m.key, offset);
      for (const v of this.voices) if (v.trig.key === m.key && !v.releasing) v.release();
      return;
    }
    for (const v of this.voices) {
      if ((m.mono && v.trig.key === m.key) || (m.choke > 0 && v.trig.choke === m.choke && v.trig.key !== m.key)) v.kill();
    }
    this.letGo((h) => (m.mono && h.key === m.key) || (m.choke > 0 && h.choke === m.choke && h.key !== m.key), offset);
    if (m.src.kind === 'synth' && m.src.inst.startsWith('vst:')) {
      const id = m.src.inst.slice(4), note = Math.max(0, Math.min(127, Math.round(m.src.note)));
      if (this.plugins.some((p) => p.id === id && p.kind === 'inst') && this.host?.ready(id)) {
        const h = { key: m.key, id, note, choke: m.choke };
        if (this.held.some((x) => x.id === id && x.note === note)) this.host.note(id, false, note, 0, offset);
        this.host.note(id, true, note, Math.max(0.01, Math.min(1, m.gain)), offset);
        this.held.push(h); this.out.set(id, m.channel);
        if (m.src.dur !== undefined) this.enqueue(this.frame + offset + Math.max(1, Math.round(m.src.dur * this.sr)), { t: 'up', key: m.key, held: h });
        return;
      }
    }
    const z = m.src.kind === 'synth' ? zoneFor(m.src.inst, m.src.note) : null;
    const buf = (m.src.kind === 'sample' ? this.bufs.get(m.src.id) ?? this.bufs.get(spare(m.src.id)) : z && this.bufs.get(z.id)) ?? null;
    const v = new Voice(m, buf, this.sr, z?.zone);
    if (!v.active) { this.finished(m.key); return; }
    if (this.voices.length >= MAX_VOICES) { const old = this.voices.shift()!; this.finished(old.trig.key); }
    this.voices.push(v);
  }

  private finished(key: string): void {
    if (this.voices.some((v) => v.active && !v.killed && v.trig.key === key)) return;
    if (this.held.some((h) => h.key === key)) return;
    if (this.queue.some((q) => q.msg.t === 'trig' && q.msg.key === key)) return;
    this.emit({ t: 'end', key });
  }

  process(L: Float32Array, R: Float32Array, n = L.length): void {
    L.fill(0, 0, n); R.fill(0, 0, n);
    if (this.pl.length < n) {
      this.pl = new Float32Array(n); this.pr = new Float32Array(n);
      this.bus = Array.from({ length: 8 }, () => ({ l: new Float32Array(n), r: new Float32Array(n), used: false }));
      this.sends = Array.from({ length: 4 }, () => new Float32Array(n));
    }
    for (const s of this.sends) s.fill(0, 0, n);
    for (const b of this.bus) { b.l.fill(0, 0, n); b.r.fill(0, 0, n); b.used = false; }
    let from = 0;
    while (from < n) {
      while (this.queue.length && this.queue[0].at <= this.frame + from) this.exec(this.queue.shift()!.msg, from);
      const next = this.queue.length ? this.queue[0].at - this.frame : n;
      const to = Math.max(from + 1, Math.min(n, next));
      for (const v of this.voices) {
        const b = v.active && this.bus[v.trig.channel];
        if (b) { v.render(b.l, b.r, from, to); b.used = true; }
      }
      from = to;
    }
    const dead = this.voices.filter((v) => !v.active);
    if (dead.length) {
      this.voices = this.voices.filter((v) => v.active);
      for (const v of dead) this.finished(v.trig.key);
    }
    this.channels(L, R, n);
    this.master(L, R, n);
    this.frame += n;
    if (this.recording) {
      this.recL.push(L.slice(0, n)); this.recR.push(R.slice(0, n)); this.recN += n;
      if (this.recN > this.sr / 2) this.flushRec(false);
    }
    if (this.frame - this.lastReport >= this.sr / 50) {
      this.lastReport = this.frame;
      this.emit({ t: 'time', time: this.time, peak: this.peak, voices: this.voices.length + this.held.length });
      this.peak = 0;
    }
  }

  private channels(L: Float32Array, R: Float32Array, n: number): void {
    const [sdl, sdr, srl, srr] = this.sends, { host, bus, pl, pr } = this;
    if (host) for (const p of this.plugins) {
      if (p.kind !== 'inst') continue;
      pl.fill(0, 0, n); pr.fill(0, 0, n);
      if (!host.process(p.id, pl, pr, n, this.frame, this.bpm)) continue;
      const b = bus[this.out.get(p.id) ?? 7];
      if (!b) continue;
      for (let i = 0; i < n; i++) { b.l[i] += pl[i]; b.r[i] += pr[i]; }
      b.used = true;
    }
    for (let c = 0; c < 8; c++) {
      const ch = this.ch[c], b = bus[c];
      // efekt gra dalej po ostatnim dźwięku: pogłos i echo muszą wybrzmieć
      if (host) for (const p of this.plugins) if (p.kind === 'fx' && p.target === c && host.process(p.id, b.l, b.r, n, this.frame, this.bpm)) b.used = true;
      if (!b.used) { ch.cur = ch.gain; continue; }
      for (let i = 0; i < n; i++) {
        ch.cur += (ch.gain - ch.cur) * 0.004;
        const l = b.l[i] * ch.cur, r = b.r[i] * ch.cur;
        L[i] += l; R[i] += r;
        sdl[i] += l * ch.delay; sdr[i] += r * ch.delay;
        srl[i] += l * ch.reverb; srr[i] += r * ch.reverb;
      }
    }
  }

  private master(L: Float32Array, R: Float32Array, n: number): void {
    const { fx, sr, filt, st, hold } = this;
    const [sdl, sdr, srl, srr] = this.sends;
    const dn = Math.max(1, Math.min(this.dl.length - 1, Math.round(fx.delayTime * sr)));
    const size = this.dl.length;
    const lp = fx.filter < -0.02, hp = fx.filter > 0.02;
    const fc = lp ? 18000 * 2 ** (fx.filter * 7.5) : 20 * 2 ** (fx.filter * 9);
    const g = Math.tan(Math.PI * Math.min(0.45, fc / sr));
    const k = 2 - 1.7 * fx.reso;
    const a1 = 1 / (1 + g * (g + k));
    const wantSt = Math.min(this.hl.length, Math.round(fx.stutter * sr));
    if (wantSt > 0 && (!st.on || st.len !== wantSt)) { st.on = 1; st.len = wantSt; st.pos = 0; }
    else if (wantSt === 0) st.on = 0;
    const crushN = 1 + Math.round(fx.crush * 24);
    const levels = 2 ** (16 - fx.crush * 12);
    for (let i = 0; i < n; i++) {
      const rd = (this.di - dn + size) % size;
      const el = this.dl[rd], er = this.dr[rd];
      this.dl[this.di] = sdl[i] + er * fx.delayFb + 1e-20;
      this.dr[this.di] = sdr[i] + el * fx.delayFb + 1e-20;
      this.di = (this.di + 1) % size;
      let l = L[i] + el + this.rvL.run(srl[i] + el * 0.1);
      let r = R[i] + er + this.rvR.run(srr[i] + er * 0.1);
      // powtarzanie (stutter): pierwszy obieg nagrywa, kolejne odtwarzają
      if (st.on) {
        const p = st.pos % st.len;
        if (st.pos < st.len) { this.hl[p] = l; this.hr[p] = r; } else { l = this.hl[p]; r = this.hr[p]; }
        st.pos++;
      }
      if (fx.crush > 0) {
        if (hold[2]++ % crushN === 0) { hold[0] = Math.round(l * levels) / levels; hold[1] = Math.round(r * levels) / levels; }
        l = hold[0]; r = hold[1];
      }
      if (lp || hp) {
        l = svf(l, filt, 0, g, k, a1, lp); r = svf(r, filt, 2, g, k, a1, lp);
      }
      L[i] = l; R[i] = r;
    }
    if (this.host) for (const p of this.plugins) if (p.kind === 'fx' && p.target === 'master') this.host.process(p.id, L, R, n, this.frame, this.bpm);
    for (let i = 0; i < n; i++) {
      let l = L[i], r = R[i];
      this.vol += (fx.volume - this.vol) * 0.002;
      l *= this.vol; r *= this.vol;
      const pk = Math.max(Math.abs(l), Math.abs(r));
      const want = pk > 0.95 ? 0.95 / pk : 1;
      this.limit = want < this.limit ? want : this.limit + (want - this.limit) * 0.0002;
      L[i] = l * this.limit; R[i] = r * this.limit;
      if (pk > this.peak) this.peak = pk;
    }
  }

  private flushRec(done: boolean): void {
    const join = (parts: Float32Array[]) => { const o = new Float32Array(this.recN); let p = 0; for (const x of parts) { o.set(x, p); p += x.length; } return o; };
    this.emit({ t: 'rec', l: join(this.recL), r: join(this.recR), done });
    this.recL = []; this.recR = []; this.recN = 0;
  }
}
function svf(x: number, s: number[], o: number, g: number, k: number, a1: number, lp: boolean): number {
  const v3 = x - s[o + 1];
  const v1 = a1 * s[o] + a1 * g * v3;
  const v2 = s[o + 1] + g * v1;
  s[o] = 2 * v1 - s[o]; s[o + 1] = 2 * v2 - s[o + 1];
  return lp ? v2 : x - k * v1 - v2;
}
