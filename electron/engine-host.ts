/** Osobny proces z natywnym wyjściem dźwięku (RtAudio: ASIO i WASAPI na Windowsie, Core Audio na Macu). */
import { Engine } from '../src/engine/dsp';
import type { MessagePortMain } from 'electron';
import { Plugins } from './vst';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { RtAudio } = require('audify');
const API: Record<string, number> = { asio: 6, wasapi: 7, dummy: 9, core: 1 };
// Bez Linuksa: audify zwalnia pamięć z błędnym rozmiarem (rt_callback), a Electron kończy za to proces. Kartę wybiera tam Chromium (`device`).
const SYSTEM: Partial<Record<string, string[]>> = { win32: ['asio', 'wasapi'], darwin: ['core'] };
const FLOAT32 = 0x10;

let port: MessagePortMain | null = null;
let rt: any = null;
let engine: Engine | null = null;
let generation = 0;
let faulted = 0;
/** nagranie z wejścia: kawałki przeplecione, `on` tylko w trakcie nagrywania */
const rec = { on: false, channels: 0, rate: 48000, parts: [] as Float32Array[], frames: 0 };
const REC_MAX = 600; // s
const send = (m: object) => port?.postMessage(m);
const plugins = new Plugins(send);
let rate = 0;
setInterval(() => plugins.poll(), 50).unref();
/** Grający strumień się przerwał. Raz na strumień i osobno od `error`, czyli odmowy wykonania polecenia. */
function fault(which: number, message: string): void {
  if (which !== generation || faulted === which) return;
  faulted = which;
  send({ t: 'fault', message });
}

function close(): void {
  generation++;
  engine = null;
  rec.on = false; rec.channels = 0; rec.parts = []; rec.frames = 0;
  if (!rt) return;
  try { if (rt.isStreamRunning()) rt.stop(); } catch { /* sterownik mógł już zniknąć */ }
  try { if (rt.isStreamOpen()) rt.closeStream(); } catch { /* jw. */ }
  rt = null;
}

function open(api: string, name: string, frames: number, queue: number, input: number, inChannels: number): void {
  close();
  const mine = ++generation;
  rt = new RtAudio(API[api]);
  const dev = rt.getDevices().find((d: any) => d.name === name && d.outputChannels > 0);
  if (!dev) throw new Error(`Device not found: ${name}`);
  rate = dev.preferredSampleRate || (dev.sampleRates.includes(48000) ? 48000 : dev.sampleRates[0]) || 48000;
  const channels = Math.min(2, dev.outputChannels);
  // wejście otwieramy tylko na życzenie i tylko, gdy karta je ma
  const ins = input >= 0 && input + inChannels <= dev.inputChannels ? inChannels : 0;
  let queued = 0;
  let pump = () => {};
  const size: number = rt.openStream(
    { deviceId: dev.id, nChannels: channels, firstChannel: 0 }, ins ? { deviceId: dev.id, nChannels: ins, firstChannel: input } : null, FLOAT32, rate, frames, 'Launchpad Studio',
    ins ? (b: Buffer) => {
      if (mine !== generation || !rec.on || rec.frames > REC_MAX * rate) return;
      const x = new Float32Array(b.byteLength / 4);
      new Uint8Array(x.buffer).set(b);
      rec.parts.push(x); rec.frames += x.length / ins;
    } : null,
    () => { if (mine === generation) { queued--; pump(); } },
    0x2,
    (type: number, message: string) => { if (type > 1) fault(mine, message); },
  );
  const eng = (engine = new Engine(rate, send, plugins));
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
  rec.channels = ins; rec.rate = rate;
  pump();
  rt.start();
  send({ t: 'opened', rate, frames: size, latency: size * queue + (rt.getStreamLatency() || size) });
}

/** Po zmianie w panelu sterownika RtAudio potrafi zamknąć strumień bez żadnego błędu i zostaje cisza. */
setInterval(() => {
  if (!rt || !engine) return;
  let ok = false;
  try { ok = rt.isStreamOpen() && rt.isStreamRunning(); } catch { /* sterownik zniknął */ }
  if (!ok) { fault(generation, 'The audio driver stopped working'); close(); }
}, 500).unref();

function input(on: boolean): void {
  if (on) {
    if (!rt || !rec.channels) throw new Error('The recording input is not available');
    rec.parts = []; rec.frames = 0; rec.on = true;
    send({ t: 'input-on' });
    return;
  }
  rec.on = false;
  const n = rec.frames, l = new Float32Array(n), r = rec.channels === 2 ? new Float32Array(n) : null;
  let o = 0;
  for (const x of rec.parts) for (let i = 0; i < x.length; i += rec.channels) { l[o] = x[i]; if (r) r[o] = x[i + 1]; o++; }
  rec.parts = []; rec.frames = 0;
  send({ t: 'input', l, r, rate: rec.rate });
}

function list(): { api: string; name: string; inputs: number }[] {
  const out: { api: string; name: string; inputs: number }[] = [];
  for (const api of SYSTEM[process.platform] ?? []) {
    try {
      const r = new RtAudio(API[api]);
      for (const d of r.getDevices()) if (d.outputChannels > 0) out.push({ api, name: d.name, inputs: d.inputChannels || 0 });
    } catch (e) { console.error(api, e); }
  }
  return out;
}

process.parentPort.on('message', (e) => {
  port = e.ports[0];
  port.on('message', ({ data }) => {
    try {
      if (data.host === 'list') { if (rt) close(); send({ t: 'devices', list: list() }); }
      else if (data.host === 'open') open(data.api, data.name, data.frames, data.queue, data.input ?? -1, data.channels ?? 1);
      else if (data.host === 'input') input(data.on);
      else if (data.host === 'close') { close(); send({ t: 'closed' }); }
      else if (data.host === 'plugins') plugins.set(data.list, rate);
      else if (data.host === 'editor') plugins.editor(data.id);
      else engine?.post(data);
    } catch (err) {
      if (data.host === 'open') close();
      send({ t: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  });
  port.start();
});
