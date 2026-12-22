/** Osobny proces z natywnym wyjściem dźwięku (ASIO / WASAPI przez RtAudio). */
import { Engine } from '../src/engine/dsp';
import type { MessagePortMain } from 'electron';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { RtAudio } = require('audify');
const API: Record<string, number> = { asio: 6, wasapi: 7, dummy: 9, alsa: 2 };
const FLOAT32 = 0x10;

let port: MessagePortMain | null = null;
let rt: any = null;
let engine: Engine | null = null;
let generation = 0;
const send = (m: object) => port?.postMessage(m);

function close(): void {
  generation++;
  engine = null;
  if (!rt) return;
  try { if (rt.isStreamRunning()) rt.stop(); } catch { /* sterownik mógł już zniknąć */ }
  try { if (rt.isStreamOpen()) rt.closeStream(); } catch { /* jw. */ }
  rt = null;
}

function open(api: string, name: string, frames: number, queue: number): void {
  close();
  const mine = ++generation;
  rt = new RtAudio(API[api]);
  const dev = rt.getDevices().find((d: any) => d.name === name && d.outputChannels > 0);
  if (!dev) throw new Error(`Nie znaleziono urządzenia „${name}”`);
  const rate = dev.preferredSampleRate || (dev.sampleRates.includes(48000) ? 48000 : dev.sampleRates[0]) || 48000;
  const channels = Math.min(2, dev.outputChannels);
  let queued = 0;
  let pump = () => {};
  const size: number = rt.openStream(
    { deviceId: dev.id, nChannels: channels, firstChannel: 0 }, null, FLOAT32, rate, frames, 'Launchpad Studio', null,
    () => { if (mine === generation) { queued--; pump(); } },
    0x2,
    (type: number, message: string) => { if (type > 1 && mine === generation) send({ t: 'error', message }); },
  );
  const eng = (engine = new Engine(rate, send));
  const L = new Float32Array(size), R = new Float32Array(size);
  const pcm = Buffer.alloc(size * channels * 4);
  const mix = new Float32Array(pcm.buffer, pcm.byteOffset, size * channels);
  pump = () => {
    while (queued < queue) {
      eng.process(L, R);
      for (let i = 0; i < size; i++) {
        if (channels === 2) { mix[2 * i] = L[i]; mix[2 * i + 1] = R[i]; } else mix[i] = (L[i] + R[i]) / 2;
      }
      rt.write(pcm);
      queued++;
    }
  };
  pump();
  rt.start();
  send({ t: 'opened', rate, frames: size, latency: size * queue + (rt.getStreamLatency() || size) });
}

function list(): { api: string; name: string }[] {
  const out: { api: string; name: string }[] = [];
  for (const api of process.platform === 'win32' ? ['asio', 'wasapi'] : ['alsa']) {
    try {
      const r = new RtAudio(API[api]);
      for (const d of r.getDevices()) if (d.outputChannels > 0) out.push({ api, name: d.name });
    } catch (e) { console.error(api, e); }
  }
  return out;
}

process.parentPort.on('message', (e) => {
  port = e.ports[0];
  port.on('message', ({ data }) => {
    try {
      if (data.host === 'list') { if (rt) close(); send({ t: 'devices', list: list() }); }
      else if (data.host === 'open') open(data.api, data.name, data.frames, data.queue);
      else if (data.host === 'close') { close(); send({ t: 'closed' }); }
      else engine?.post(data);
    } catch (err) {
      if (data.host === 'open') close();
      send({ t: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  });
  port.start();
});
