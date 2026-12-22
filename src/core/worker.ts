/** Osobny wątek na długie obliczenia: analizę nagrań i eksport. Rozmawia z nim `background.ts`.
 *  Nie może importować plików `.svelte.ts` (także pośrednio): Vite nie kompiluje ich w wątkach. */
import { envelope, findTempo, type Envelope } from './analyze';
import { mp3, renderAudio, type Buf } from './render';
import type { EngineIn } from '../engine/protocol';
import type { Project } from './types';
import { wav } from './wav';

export interface Analysis { env: Envelope; tempo: { bpm: number; offset: number } }
export interface RenderOptions { as: 'wav' | 'mp3'; tail?: number; dry?: boolean }
export type Job =
  | { t: 'analyze'; buf: Buf }
  /** `bufs`: tylko nagrania, których ten wątek jeszcze nie dostał. */
  | { t: 'render'; p: Project; msgs: EngineIn[]; bufs: Map<string, Buf>; o: RenderOptions };
export type Reply = { t: 'progress'; x: number } | { t: 'done'; value: unknown } | { t: 'error'; message: string };

const known = new Map<string, Buf>();
const send = (m: Reply, give: Transferable[] = []) => postMessage(m, { transfer: give });

async function run(m: Job): Promise<void> {
  if (m.t === 'analyze') {
    const env = envelope(m.buf.l, m.buf.r, m.buf.rate);
    const value: Analysis = { env, tempo: findTempo(env) };
    return send({ t: 'done', value }, [env.hit, env.low, env.mid, env.high].map((x) => x.buffer));
  }
  for (const [id, b] of m.bufs) known.set(id, b);
  const used = new Map<string, Buf>();
  for (const x of m.msgs) if (x.t === 'trig' && x.src.kind === 'sample') { const b = known.get(x.src.id); if (b) used.set(x.src.id, b); }
  const { as, tail, dry } = m.o, part = as === 'mp3' ? 0.6 : 1, tell = (x: number) => send({ t: 'progress', x });
  const a = renderAudio(m.p, m.msgs, used, { tail, dry, progress: (x) => tell(x * part) });
  const value = as === 'wav' ? [wav(a.l, a.r, a.rate)] : await mp3(a, (x) => tell(part + x * (1 - part)));
  send({ t: 'done', value }, value.map((x) => x.buffer));
}
onmessage = (e: MessageEvent<Job>) => { run(e.data).catch((err) => send({ t: 'error', message: err instanceof Error ? err.message : String(err) })); };
