/** Osobny wątek na długie obliczenia: analizę nagrań i eksport. Rozmawia z nim `background.ts`.
 *  Nie może importować plików `.svelte.ts` (także pośrednio): Vite nie kompiluje ich w wątkach. */
import { envelope, findTempo, type Envelope } from './analyze';
import { convert, type Job as Render, type Reply } from './convert';
import type { Buf } from './render';

export interface Analysis { env: Envelope; tempo: { bpm: number; offset: number } }
export type Job = { t: 'analyze'; buf: Buf } | Render;

const send = (m: Reply, give: Transferable[] = []) => postMessage(m, { transfer: give });

async function run(m: Job): Promise<void> {
  if (m.t === 'analyze') {
    const env = envelope(m.buf.l, m.buf.r, m.buf.rate);
    const value: Analysis = { env, tempo: findTempo(env) };
    return send({ t: 'done', value }, [env.hit, env.low, env.mid, env.high].map((x) => x.buffer));
  }
  const value = await convert(m, (x) => send({ t: 'progress', x }));
  send({ t: 'done', value }, value.map((x) => x.buffer));
}
onmessage = (e: MessageEvent<Job>) => { run(e.data).catch((err) => send({ t: 'error', message: err instanceof Error ? err.message : String(err) })); };
