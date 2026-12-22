const Module = require('module'); const { EventEmitter } = require('events'); const assert = require('assert');
let alive = true, cb, inCb, inParams, writes = 0, peak = 0, closed = 0; 
class RtAudio { getDevices() { return [{ id: 7, name: 'Fake ASIO', outputChannels: 8, inputChannels: 4, sampleRates: [44100, 48000], preferredSampleRate: 48000 }]; } openStream(o, i, f, r, n, s, ic, oc) { assert.equal(o.deviceId, 7); this.n = n; cb = oc; inParams = i; inCb = ic; return n; } write(b) { assert.equal(b.length, this.n * 8); writes++; for (let i = 0; i < b.length; i += 4) peak = Math.max(peak, Math.abs(b.readFloatLE(i))); } start() {} stop() {} closeStream() { closed++; } isStreamOpen() { return alive; } isStreamRunning() { return true; } getStreamLatency() { return 256; } }
const load = Module._load; Module._load = (n, ...a) => (n === 'audify' ? { RtAudio } : load(n, ...a));
process.parentPort = new EventEmitter(); require('../../dist-electron/engine-host.cjs');
const port = new EventEmitter(); const out = []; port.postMessage = (m) => out.push(m); port.start = () => {}; process.parentPort.emit('message', { ports: [port] });
const say = (data) => port.emit('message', { data });
say({ host: 'open', api: 'asio', name: 'Brak', frames: 128, queue: 2 }); assert.equal(out.pop().t, 'error');
say({ host: 'open', api: 'asio', name: 'Fake ASIO', frames: 128, queue: 2 }); console.log(out.at(-1)); assert.equal(writes, 2);
say({ t: 'trig', key: 'k', src: { kind: 'synth', inst: 'organ', note: 60 }, gain: 1, pan: 0, channel: 0, choke: 0, attack: 0, release: 0.1, mono: true });
for (let i = 0; i < 100; i++) cb(); assert.equal(writes, 102); assert(peak > 0.05); assert.equal(inParams, null); say({ host: 'input', on: true }); assert.equal(out.pop().t, 'error');
say({ host: 'close' }); assert.equal(closed, 2); cb(); assert.equal(writes, 102);
// nagranie z wejść 3 i 4: tylko to, co przyszło między startem a końcem
say({ host: 'open', api: 'asio', name: 'Fake ASIO', frames: 128, queue: 2, input: 2, channels: 2 }); assert.deepEqual(inParams, { deviceId: 7, nChannels: 2, firstChannel: 2 });
const chunk = (v) => { const f = new Float32Array(256); for (let i = 0; i < 256; i += 2) { f[i] = v; f[i + 1] = -v; } return Buffer.from(f.buffer); };
inCb(chunk(0.9)); say({ host: 'input', on: true }); assert.equal(out.pop().t, 'input-on'); inCb(chunk(0.25)); inCb(chunk(0.5)); say({ host: 'input', on: false }); const got = out.pop(); inCb(chunk(0.9));
assert.equal(got.l.length, 256); assert.deepEqual([got.l[0], got.r[0], got.l[200]], [0.25, -0.25, 0.5]); say({ host: 'list' }); say({ host: 'close' });
// sterownik zamyka strumień po cichu (zmiana w jego panelu): interfejs musi się o tym dowiedzieć, i to raz
say({ host: 'open', api: 'asio', name: 'Fake ASIO', frames: 128, queue: 2 }); out.length = 0; alive = false;
setTimeout(() => { assert.deepEqual(out.filter((m) => m.t === 'fault').map((m) => m.message), ['The audio driver stopped working']); console.log('HOST OK peak', peak.toFixed(2)); process.exit(0); }, 1300);
