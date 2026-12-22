import type { EngineIn } from '../engine/protocol';
import type { Buf } from './render';
import type { Project } from './types';
import type { Analysis, Job, RenderOptions, Reply } from './worker';

/** Wątek roboczy na jedno zadanie albo jeden eksport. `stop()` przerywa go od razu i zwalnia pamięć. */
export class Background {
  private worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  private sent = new Set<string>();
  private fail: ((e: Error) => void) | null = null;
  private stopped = false;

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
