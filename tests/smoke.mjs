// Próba gotowego programu (Windows, Linux, macOS): czy okno się rysuje i czy karta dźwiękowa odbiera dźwięk (Linux: Chromium, reszta: proces natywny).
// Użycie: node tests/smoke.mjs [--sound] [--no-sandbox] <plik programu>; --sound wymaga działającej karty.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const args = process.argv.slice(2), exe = args.pop(), port = 9333;
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let log = '', dead = null;
const p = spawn(path.resolve(exe), [`--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(path.join(tmpdir(), 'launchpad-'))}`, ...args.filter((a) => a === '--no-sandbox')], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (log += d));
p.on('exit', (code, signal) => (dead = `kod ${code}, sygnał ${signal}`)); p.on('error', (e) => (dead = String(e)));
const stop = () => { if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F']); else try { process.kill(-p.pid); } catch { /* już zamknięty */ } };
const fail = (why) => { console.error(`BŁĄD: ${why}\n${log.slice(-4000)}`); stop(); process.exit(1); };

let page;
for (let i = 0; i < 90 && !page; i++) {
  await wait(500);
  if (dead) fail(`program zamknął się sam: ${dead}`);
  page = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((x) => x.type === 'page' && x.url.startsWith('app://'))).catch(() => null);
}
if (!page) fail('okno się nie pokazało');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
const inPage = (f) => new Promise((resolve) => {
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === 1) resolve(m.error ? null : m.result.exceptionDetails ? fail(JSON.stringify(m.result.exceptionDetails)) : m.result.result.value); };
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `(${f})()`, awaitPromise: true, returnByValue: true } }));
});
setTimeout(() => fail('program nie odpowiada'), 60000).unref();
const probe = async () => {
  for (let i = 0; i < 100 && document.querySelectorAll('.cell').length < 80; i++) await new Promise((r) => setTimeout(r, 100));
  const late = (ms, v) => new Promise((r) => setTimeout(() => r(v), ms));
  const midi = await Promise.race([navigator.requestMIDIAccess({ sysex: true }).then(() => 'działa', (e) => String(e)), late(5000, 'brak odpowiedzi')]);
  if (window.desktop.platform === 'linux') {
    const cards = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default');
    let playing = false;
    if (cards.length) {
      const ctx = new AudioContext({ sinkId: cards[0].deviceId }), o = ctx.createOscillator();
      o.connect(ctx.destination); o.start(); await Promise.race([ctx.resume(), late(5000)]);
      for (let i = 0; i < 100 && !playing; i++) { await late(100); playing = ctx.getOutputTimestamp().contextTime > 0.3; }
      await ctx.close();
    }
    return { title: document.title, pads: document.querySelectorAll('.cell').length, midi, cards: { t: 'devices', list: cards.map((d) => d.label) }, playing };
  }
  const port = await new Promise((r) => { addEventListener('message', (e) => { if (e.data === 'engine-port') r(e.ports[0]); }); window.desktop.connect(); setTimeout(r, 8000); });
  if (!port) return { title: document.title, midi, cards: { t: 'brak procesu dźwięku' } };
  const ask = (m, want) => Promise.race([late(10000, { t: 'brak odpowiedzi', want }), new Promise((r) => { port.onmessage = ({ data }) => { if ([want, 'error', 'died'].includes(data.t)) r(data); }; port.postMessage(m); })]);
  const cards = await ask({ host: 'list' }, 'devices'), d = cards.list?.[0];
  const opened = d && await ask({ host: 'open', api: d.api, name: d.name, frames: 512, queue: 3 }, 'opened');
  // silnik przysyła czas tylko wtedy, gdy karta naprawdę odbiera dźwięk
  const playing = opened?.t === 'opened' && await Promise.race([new Promise((r) => { port.onmessage = ({ data }) => { if (data.t === 'time' && data.time > 0.3) r(true); }; }), late(12000, false)]);
  if (opened) await ask({ host: 'close' }, 'closed');
  return { title: document.title, pads: document.querySelectorAll('.cell').length, midi, cards, opened, playing };
};
// okno złapane w trakcie wczytywania gubi pierwsze pytanie
let got = await inPage(probe);
for (let i = 0; i < 5 && !got; i++) { await wait(1000); got = await inPage(probe); }
if (!got) fail('okno nie odpowiada na pytania');
console.log(JSON.stringify(got, null, 1));
if (got.title !== 'Launchpad Studio' || got.pads !== 80) fail('zła zawartość okna');
if (got.cards.t !== 'devices') fail('natywny dźwięk się nie wczytał');
if (got.opened && got.opened.t !== 'error' && !got.playing) fail('proces dźwięku padł albo stoi');
if (args.includes('--sound') && !got.playing) fail('karta dźwiękowa nie gra');
console.log(`PRÓBA OK, wersja ${version}`);
stop(); process.exit(0);
