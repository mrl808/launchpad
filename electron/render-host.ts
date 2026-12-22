/** Eksport utworu z wtyczkami: osobny proces z ich własnymi kopiami, bez karty dźwiękowej. Rozmawia z nim `background.ts`. */
import type { MessagePortMain } from 'electron';
import { convert, type Job, type Reply } from '../src/core/convert';
import type { PluginSpec } from '../src/engine/protocol';
import { Plugins } from './vst';

const RATE = 44100, BLOCK = 512, WARM = 4; // s
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Wtyczki z nagraniami (np. pianina) doczytują je dopiero podczas grania, więc przed eksportem przez chwilę grają ciszę w zwykłym tempie. */
async function start(list: PluginSpec[]): Promise<Plugins> {
  let bad = '';
  const p = new Plugins((m) => { if (m.type === 'failed') bad ||= list.find((x) => x.id === m.id)?.name ?? m.id; }, true);
  p.set(list, RATE);
  for (const t = Date.now(); !p.settled; p.poll()) { if (Date.now() - t > 60000) throw new Error('A plugin is not responding'); await pause(20); }
  if (bad) throw new Error(`The plugin did not load: ${bad}`);
  const l = new Float32Array(BLOCK), r = new Float32Array(BLOCK), t0 = Date.now();
  for (let f = 0; f < WARM * RATE; f += BLOCK) {
    for (const id of p.ids) { l.fill(0); r.fill(0); p.process(id, l, r, BLOCK, f, 120); }
    const ahead = (f / RATE) * 1000 - (Date.now() - t0);
    if (ahead > 5) await pause(ahead);
  }
  return p;
}

process.parentPort.on('message', (e) => {
  const port: MessagePortMain = e.ports[0];
  const send = (m: Reply) => port.postMessage(m);
  let ready: Promise<Plugins> | null = null;
  port.on('message', ({ data }: { data: Job & { plugins: PluginSpec[] } }) => {
    void (async () => {
      try { send({ t: 'done', value: await convert(data, (x) => send({ t: 'progress', x }), await (ready ??= start(data.plugins))) }); }
      catch (err) { send({ t: 'error', message: err instanceof Error ? err.message : String(err) }); }
    })();
  });
  port.on('close', () => process.exit(0));
  port.start();
});
