import type { EngineIn, PluginSpec } from '../engine/protocol';
import type { Buf } from './render';
import type { Project } from './types';
import type { RenderOptions, Reply } from './convert';
import type { Analysis, Job } from './worker';

type Side = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror'>;
let died: (() => void) | null = null, listening = false;
/** Proces z wtyczkami udaje wątek. Port przychodzi z `main.ts` chwilę później, więc pierwsze zadanie na niego czeka. */
function pluginSide(plugins: PluginSpec[]): Side {
  let gone = false;
  if (!listening) { listening = true; window.desktop!.vst!.died(() => died?.()); }
  const port = new Promise<MessagePort>((ok) => {
    const on = (e: MessageEvent) => { if (e.source === window && e.data === 'render-port') { removeEventListener('message', on); ok(e.ports[0]); } };
    addEventListener('message', on);
    window.desktop!.vst!.render(true);
  });
  const side: Side = {
    onmessage: null, onerror: null,
    postMessage: (m: object) => void port.then((p) => { if (gone) return; p.onmessage = (e) => side.onmessage?.call(side as Worker, e); p.postMessage({ ...m, plugins }); }),
    terminate: () => { gone = true; window.desktop!.vst!.render(false); },
  };
  died = () => { if (!gone) side.onmessage?.call(side as Worker, new MessageEvent('message', { data: { t: 'error', message: 'A plugin stopped the export' } satisfies Reply })); };
  return side;
}

/** Wątek roboczy na jedno zadanie albo jeden eksport. `stop()` przerywa go od razu i zwalnia pamięć. */
export class Background {
  private worker: Side;
  private sent = new Set<string>();
  private fail: ((e: Error) => void) | null = null;
  private stopped = false;
  /** `plugins`: wtyczki do eksportu; bez nich wystarczy zwykły wątek. */
  constructor(plugins: PluginSpec[] = []) {
    this.worker = plugins.length ? pluginSide(plugins) : new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  }

  private ask<T>(job: Job, progress?: (x: number) => void): Promise<T> {
    if (this.stopped) return Promise.reject(new Error('Cancelled'));
    return new Promise<T>((ok, no) => {
      this.fail = no;
      this.worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (this.stopped) return; // odpowiedź mogła już być w drodze
        if (data.t === 'progress') progress?.(data.x);
        else if (data.t === 'done') ok(data.value as T);
        else no(new Error(data.message));
      };
      this.worker.onerror = (e) => { e.preventDefault(); no(new Error(e.message || 'Worker failed')); };
      this.worker.postMessage(job);
    });
  }
  analyze(buf: Buf): Promise<Analysis> { return this.ask({ t: 'analyze', buf: { l: buf.l, r: buf.r, rate: buf.rate } }); }
  /** Zadania idą po kolei. Każde nagranie jest kopiowane do wątku tylko raz, choćby grało na stu padach. */
  render(p: Project, msgs: EngineIn[], bufs: Map<string, Buf>, o: RenderOptions, progress?: (x: number) => void): Promise<Uint8Array<ArrayBuffer>[]> {
    const fresh = new Map([...bufs].filter(([id]) => !this.sent.has(id)));
    for (const id of fresh.keys()) this.sent.add(id);
    return this.ask({ t: 'render', p, msgs, bufs: fresh, o }, progress);
  }
  stop(): void { this.stopped = true; this.worker.terminate(); this.fail?.(new Error('Cancelled')); }
}

const done = new WeakMap<Float32Array, Promise<Analysis>>();
/** Analiza nagrania w tle. Wynik zostaje, dopóki nagranie jest w pamięci, więc zmiana trudności jest natychmiastowa. */
export function analyze(buf: Buf): Promise<Analysis> {
  let a = done.get(buf.l);
  if (!a) {
    const job = new Background();
    a = job.analyze(buf).finally(() => job.stop());
    a.catch(() => done.delete(buf.l));
    done.set(buf.l, a);
  }
  return a;
}
