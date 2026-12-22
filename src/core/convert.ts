/** Eksport utworu do pliku: ta sama praca w wątku okna (`worker.ts`) i w procesie z wtyczkami (`electron/render-host.ts`). */
import { bufferOf } from '../engine/instruments';
import type { PluginHost } from '../engine/dsp';
import type { EngineIn } from '../engine/protocol';
import { mp3, renderAudio, type Buf } from './render';
import type { Project } from './types';
import { wav } from './wav';

export interface RenderOptions { as: 'wav' | 'mp3'; tail?: number; dry?: boolean }
/** `bufs`: tylko nagrania, których druga strona jeszcze nie dostała. */
export interface Job { t: 'render'; p: Project; msgs: EngineIn[]; bufs: Map<string, Buf>; o: RenderOptions }
export type Reply = { t: 'progress'; x: number } | { t: 'done'; value: unknown } | { t: 'error'; message: string };

const known = new Map<string, Buf>();
export async function convert(m: Job, tell: (x: number) => void, host?: PluginHost): Promise<Uint8Array<ArrayBuffer>[]> {
  for (const [id, b] of m.bufs) known.set(id, b);
  const used = new Map<string, Buf>();
  for (const x of m.msgs) { const id = x.t === 'trig' && bufferOf(x), b = id && known.get(id); if (b) used.set(id, b); }
  const { as, tail, dry } = m.o, part = as === 'mp3' ? 0.6 : 1;
  const a = renderAudio(m.p, m.msgs, used, { tail, dry, host, progress: (x) => tell(x * part) });
  return as === 'wav' ? [wav(a.l, a.r, a.rate)] : await mp3(a, (x) => tell(part + x * (1 - part)));
}
