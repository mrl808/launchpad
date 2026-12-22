import workletUrl from './worklet.ts?worker&url';
import type { EngineIn, EngineOut, PluginEvent, PluginFile, PluginSpec } from './protocol';
import { KIT, renderDrum } from './drums';

/** Stan aktualizacji programu. `portable`: wersja, która nie zaktualizuje się sama i trzeba ją pobrać. */
export interface UpdateInfo { state: 'idle' | 'checking' | 'none' | 'available' | 'loading' | 'ready' | 'error'; version: string; next?: string; done?: number; portable: boolean }
/** `inputs`: liczba wejść nagrywania, które ma to samo urządzenie. */
/** Wyjście: `web` = domyślne systemu, dalej Windows (`asio`, `wasapi`), Linux (`device`: karta wybrana przez Chromium) i macOS (`core`). */
export type SoundApi = 'web' | 'asio' | 'wasapi' | 'core' | 'device';
export interface OutputDevice { api: SoundApi; name: string; inputs?: number }
/** `input`: pierwsze wejście do nagrywania (-1 = bez wejścia), `channels`: jedno albo dwa. */
export interface OutputConfig extends OutputDevice { frames: number; queue: number; input?: number; channels?: number }
export interface OutputInfo { api: string; name: string; rate: number; latencyMs: number }
export interface NativeStatus { t: 'opened'; rate: number; frames: number; latency: number }

declare global {
  interface Window { desktop?: { native: true; platform?: string; connect(): void; updates?: { check(): void; install(): void; listen(fn: (x: UpdateInfo) => void): void }; vst?: { scan(folders: string[]): Promise<{ list: PluginFile[]; bad: string[] }>; folder(): Promise<string | null>; render(on: boolean): void; died(fn: () => void): void } } }
}

/** Łączy interfejs z silnikiem, niezależnie od tego, gdzie on działa. */
export class EngineClient {
  onEnd: (key: string) => void = () => {};
  onRec: (l: Float32Array, r: Float32Array, done: boolean) => void = () => {};
  onNativeError: (msg: string) => void = () => {};
  onPlugin: (m: PluginEvent) => void = () => {};
  /** Proces dźwięku zginął; `id` to wtyczka, która się wtedy wczytywała. */
  onCrash: (id: string | null) => void = () => {};
  peak = 0;
  rate = 48000;
  info: OutputInfo | null = null;
  readonly hasNative = !!window.desktop?.native;
  readonly platform = window.desktop?.platform ?? 'win32';

  private ctx: AudioContext | null = null;
  private send: ((m: EngineIn) => void) | null = null;
  private port: MessagePort | null = null;
  private pending: { resolve(v: any): void; reject(e: Error): void; want: string } | null = null;
  private samples = new Map<string, { l: Float32Array; r: Float32Array | null; rate: number }>();
  private state = new Map<string, EngineIn>();
  private offset: number | null = null;
  private plugins: PluginSpec[] = [];
  private bpm = 120;
  private loading: string | null = null;

  /** Szacowany bieżący czas silnika (s). */
  now(): number { return this.offset === null ? 0 : performance.now() / 1000 + this.offset; }
  get ready(): boolean { return this.offset !== null; }

  post(m: EngineIn): void {
    if (m.t === 'channel') this.state.set('ch' + m.i, m);
    if (m.t === 'fx') this.state.set('fx', m);
    this.send?.(m);
  }
  load(id: string, l: Float32Array, r: Float32Array | null, rate: number): void {
    this.samples.set(id, { l, r, rate });
    this.send?.({ t: 'load', id, l, r, rate });
  }
  /** Wtyczki grają tylko w osobnym procesie dźwięku, czyli przez WASAPI albo ASIO. */
  setPlugins(list: PluginSpec[], bpm: number): void { this.plugins = list; this.bpm = bpm; this.sendPlugins(); }
  private sendPlugins(): void {
    if (!this.send || !this.port || this.ctx) return;
    this.port.postMessage({ host: 'plugins', list: this.plugins });
    this.send({ t: 'plugins', list: this.plugins.map(({ id, kind, target }) => ({ id, kind, target })), bpm: this.bpm });
  }
  openEditor(id: string): void { this.port?.postMessage({ host: 'editor', id }); }
  has(id: string): boolean { return this.samples.has(id); }
  get(id: string) { return this.samples.get(id); }
  unload(id: string): void { this.samples.delete(id); this.send?.({ t: 'unload', id }); }

  private receive(m: EngineOut): void {
    if (m.t === 'time') {
      const o = m.time - performance.now() / 1000;
      // opóźnione komunikaty tylko zaniżają wynik, więc w górę reagujemy szybciej
      if (this.offset === null || Math.abs(o - this.offset) > 0.25) this.offset = o;
      else this.offset += (o - this.offset) * (o > this.offset ? 0.3 : 0.01);
      this.peak = Math.max(m.peak, this.peak);
    } else if (m.t === 'end') this.onEnd(m.key);
    else this.onRec(m.l, m.r, m.done);
  }

  private attach(send: (m: EngineIn) => void): void {
    this.offset = null;
    if (!this.samples.has('kit:kick')) for (const d of KIT) this.samples.set('kit:' + d, { l: renderDrum(d, 48000), r: null, rate: 48000 });
    this.send = send;
    for (const [id, s] of this.samples) send({ t: 'load', id, ...s });
    for (const m of this.state.values()) send(m);
    this.sendPlugins();
  }

  async open(cfg: OutputConfig): Promise<OutputInfo> {
    await this.close();
    if (cfg.api === 'web' || cfg.api === 'device') {
      this.port?.postMessage({ host: 'plugins', list: [] });
      const sink = cfg.api === 'device' ? (await this.outputs()).find((d) => d.label === cfg.name) : null;
      if (sink === undefined) throw new Error('No sound card found');
      const ctx = new AudioContext({ latencyHint: 'interactive', ...(sink && { sinkId: sink.deviceId }) });
      await ctx.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(ctx, 'launchpad-engine', { numberOfInputs: 0, outputChannelCount: [2] });
      node.port.onmessage = (e) => this.receive(e.data);
      node.connect(ctx.destination);
      this.ctx = ctx;
      this.rate = ctx.sampleRate;
      this.attach((m) => node.port.postMessage(m));
      void ctx.resume();
      this.info = { api: cfg.api, name: cfg.name || 'System default output', rate: ctx.sampleRate, latencyMs: ((ctx.baseLatency || 0) + (ctx.outputLatency || 0)) * 1000 };
    } else {
      const s = await this.request<NativeStatus>({ host: 'open', api: cfg.api, name: cfg.name, frames: cfg.frames, queue: cfg.queue, input: cfg.input ?? -1, channels: cfg.channels ?? 1 }, 'opened');
      this.rate = s.rate;
      const port = this.port!;
      this.attach((m) => port.postMessage(m));
      this.info = { api: cfg.api, name: cfg.name, rate: s.rate, latencyMs: (s.latency / s.rate) * 1000 };
    }
    return this.info;
  }
  /** Nagranie z wejścia karty dźwiękowej, tego samego sterownika, który odtwarza. */
  async startInput(): Promise<void> { await this.request({ host: 'input', on: true }, 'input-on'); }
  async stopInput(): Promise<{ l: Float32Array; r: Float32Array | null; rate: number }> { return this.request({ host: 'input', on: false }, 'input'); }

  /** Przeglądarka wymaga kliknięcia, zanim zagra dźwięk. */
  resume(): void { if (this.ctx?.state === 'suspended') void this.ctx.resume(); }
  get suspended(): boolean { return this.ctx?.state === 'suspended'; }

  private async close(): Promise<void> {
    this.send = null; this.offset = null;
    if (this.ctx) { await this.ctx.close(); this.ctx = null; }
    if (this.port) await this.request({ host: 'close' }, 'closed').catch(() => {});
  }

  /** Porzuca proces dźwięku; następne połączenie dostanie nowy (stary kończy `main.ts`). */
  async restart(): Promise<void> {
    const old = this.port;
    if (!old) return;
    this.port = null; this.send = null; this.pending = null;
    old.onmessage = null; old.postMessage({ host: 'close' });
    await new Promise((ok) => setTimeout(ok, 200));
    old.close();
  }

  private async outputs(): Promise<MediaDeviceInfo[]> {
    return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput' && d.label && d.deviceId !== 'default');
  }
  async devices(): Promise<OutputDevice[]> {
    if (!this.hasNative) return [];
    if (this.platform === 'linux') return (await this.outputs()).map((d) => ({ api: 'device', name: d.label, inputs: 0 }));
    return (await this.request<{ list: OutputDevice[] }>({ host: 'list' }, 'devices')).list;
  }

  private async connect(): Promise<MessagePort> {
    if (this.port) return this.port;
    const port = await new Promise<MessagePort>((resolve, reject) => {
      const timer = setTimeout(() => { removeEventListener('message', on); reject(new Error('The audio process is not responding')); }, 8000);
      const on = (e: MessageEvent) => {
        if (e.source !== window || e.data !== 'engine-port') return;
        clearTimeout(timer); removeEventListener('message', on); resolve(e.ports[0]);
      };
      addEventListener('message', on);
      window.desktop!.connect();
    });
    port.onmessage = (e) => {
      const m = e.data;
      if (m.t === 'died') {
        this.port = null; this.send = null;
        this.onCrash(this.loading); this.loading = null;
        if (this.pending) { this.pending.reject(new Error('The driver closed the audio process')); this.pending = null; }
        else this.onNativeError('The audio driver stopped working');
      } else if (m.t === 'plugin') {
        if (m.type === 'loading') this.loading = m.id; else if (m.type === 'ready' || m.type === 'failed') this.loading = null;
        if (m.state) this.plugins = this.plugins.map((p) => (p.id === m.id && p.owner === m.owner ? { ...p, state: m.state } : p)); // dla nowego procesu
        this.onPlugin(m);
      } else if (m.t === 'fault') {
        // przy otwieraniu i zamykaniu to wiadomość o strumieniu, którego i tak już nie będzie
        if (this.pending && !this.pending.want.startsWith('input')) return;
        if (this.pending) { this.pending.reject(new Error(m.message)); this.pending = null; }
        this.onNativeError(m.message);
      } else if (m.t === 'error') {
        if (this.pending) { this.pending.reject(new Error(m.message)); this.pending = null; } else this.onNativeError(m.message);
      } else if (this.pending && m.t === this.pending.want) { this.pending.resolve(m); this.pending = null; }
      else if (m.t === 'time' || m.t === 'end' || m.t === 'rec') this.receive(m);
    };
    this.port = port;
    return port;
  }
  private async request<T>(msg: object, want: string): Promise<T> {
    const port = await this.connect();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => { this.pending = null; reject(new Error('The driver is not responding')); }, 15000);
      this.pending = { want, resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } };
      port.postMessage(msg);
    });
  }
}
