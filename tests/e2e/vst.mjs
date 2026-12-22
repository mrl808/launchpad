// Wtyczki VST3 w prawdziwym programie (Windows, z kartą dźwiękową i co najmniej jednym instrumentem i efektem).
// Użycie: npm run build:electron && npm run build:vst && node tests/e2e/vst.mjs [instrument] [efekt] [dodatkowy katalog]
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert';
import electron from 'electron';
const [instName = '', fxName = '', folder = ''] = process.argv.slice(2), port = 9334, dir = mkdtempSync(path.join(tmpdir(), 'launchpad-vst-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// EXE=ścieżka: gotowy program zamiast źródeł
const exe = process.env.EXE, p = spawn(exe ?? electron, [...(exe ? [] : ['.']), `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`], { stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (log += d));
const end = (code) => { spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F']); process.exit(code); };
process.on('uncaughtException', async (e) => { await shot('blad').catch(() => {}); console.error(dir); console.error(e, log.slice(-3000)); end(1); });
setTimeout(() => { console.error('za długo', log.slice(-3000)); end(1); }, 110000).unref();
let page; for (let i = 0; i < 60 && !page; i++) { await wait(500); page = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((x) => x.url.startsWith('app://'))).catch(() => null); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map(); const errors = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) waiting.get(m.id)?.(m); else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); };
const cdp = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const run = async (f, ...a) => { const m = await cdp('Runtime.evaluate', { expression: `(${f})(...${JSON.stringify(a)})`, awaitPromise: true, returnByValue: true }); if (m.result?.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description); return m.result?.result?.value; };
const until = async (what, f, ...a) => { for (let i = 0; i < 300; i++) { const x = await run(f, ...a).catch(() => null); if (x) return x; await wait(100); } throw new Error(`nie doczekałem się: ${what}; ${await run(() => [document.querySelector('.toasts')?.innerText, ...[...document.querySelectorAll('.plugin')].map((x) => x.innerText), localStorage.getItem('settings').slice(0, 400)].join(' | '))}`); };
const click = (text, root = 'body') => until(`przycisk ${text}`, (text, root) => { const b = [...document.querySelectorAll(`${root} button`)].find((x) => x.innerText.trim() === text && !x.disabled); b?.click(); return !!b; }, text, root);
const toast = () => run(() => document.querySelector('.toasts')?.innerText);
const shot = async (name) => { const m = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(path.join(dir, `${name}.png`), Buffer.from(m.result.data, 'base64')); };
const pick = (label, name) => until(`${label}: ${name}`, (label, name) => { const s = document.querySelector(`select[aria-label="${label}"]`), o = s && [...s.options].find((x) => !x.disabled && x.text.startsWith(name)); if (!o) return false; s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); return o.text; }, label, name);
const ready = (name) => until(`${name} gotowa`, (name) => [...document.querySelectorAll('.plugin')].some((x) => x.innerText.includes(name.split(' (')[0]) && !x.querySelector('button').disabled), name);
const hit = (i) => run(async (i) => { const c = document.querySelectorAll('.cell')[i], o = { bubbles: true, pointerId: 1, isPrimary: true, button: 0, buttons: 1 }; c.dispatchEvent(new PointerEvent('pointerdown', o)); let peak = 0; for (let k = 0; k < 12; k++) { await new Promise((r) => setTimeout(r, 60)); peak = Math.max(peak, parseFloat(document.querySelector('.meter div').style.width)); } c.dispatchEvent(new PointerEvent('pointerup', o)); window.dispatchEvent(new PointerEvent('pointerup', o)); return peak; }, i);

await cdp('Runtime.enable');
await until('okno', () => document.querySelectorAll('.cell').length >= 80);
const card = await run(async () => {
  const port = await new Promise((r) => { addEventListener('message', (e) => { if (e.data === 'engine-port') r(e.ports[0]); }); window.desktop.connect(); });
  const list = await new Promise((r) => { port.onmessage = ({ data }) => { if (data.t === 'devices') r(data.list); }; port.postMessage({ host: 'list' }); });
  const d = list.find((x) => x.api === 'wasapi') ?? list[0];
  return { volume: 0.15, output: { api: d.api, name: d.name, frames: 512, queue: 3 } };
});
// program zapisuje ustawienia przy zamykaniu strony, więc nasze wchodzą dopiero przed startem następnej
if (folder) card.vst = { folders: [folder], list: [], scanned: false };
await cdp('Page.enable');
await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('lang', 'en'); localStorage.setItem('settings', ${JSON.stringify(JSON.stringify(card))});` });
await cdp('Page.reload'); console.log('karta', card.output.api); await wait(2500);
await click('Keys', '.views');
let t0 = Date.now(); await click('Find plugins');
const found = await until('wynik szukania', () => /found/.test(document.querySelector('.toasts')?.innerText ?? '') && document.querySelector('.toasts').innerText);
console.log(found, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
const inst = await pick('Add a plugin', instName); t0 = Date.now(); await ready(inst); console.log('instrument', inst, Date.now() - t0, 'ms');
await shot('keys'); await wait(3000);
let peak = 0; for (let i = 0; i < 8 && peak < 1; i++) peak = await hit(40 + i); console.log('dźwięk instrumentu', peak); assert(peak > 1);
await click('Mixer', '.views'); const fx = await pick('Add a plugin', fxName); await ready(fx); console.log('efekt', fx); await shot('mixer');
await click('Keys', '.views'); assert(await hit(42) > 1);
console.log('po efekcie gra;', await toast());
// proces dźwięku pada: program ma wrócić do karty i wczytać wtyczki z ich ustawieniami
spawnSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "ParentProcessId=${p.pid}" | Where-Object CommandLine -match 'node.mojom.NodeService' | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`]);
await wait(1500); console.log('po awarii:', await toast());
await ready(inst); await wait(3000); peak = await hit(42); console.log('dźwięk po awarii', peak); assert(peak > 1);
// eksport: pad z utworu gra wtyczką
await click('Pads', '.views'); await until('cicha edycja', () => { const x = document.querySelector('label.edit input'); if (x && !x.checked) x.click(); return x?.checked; });
const pads = await until('pady', async () => {
  let n = 0;
  for (const c of [...document.querySelectorAll('.cell')].filter((c) => /^Pad .*: /.test(c.getAttribute('aria-label')))) {
    c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, isPrimary: true, button: 0, buttons: 1 })); await new Promise((r) => setTimeout(r, 30));
    const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value.startsWith('syn:vst:')));
    if (!s) continue;
    s.value = [...s.options].find((o) => o.value.startsWith('syn:vst:')).value; s.dispatchEvent(new Event('change', { bubbles: true })); n++;
  }
  return n;
});
console.log('pady grające wtyczką:', pads); await shot('pads');
await run(() => { window.__files = []; const url = URL.createObjectURL; URL.createObjectURL = (b) => { window.__files.push(b); return url(b); }; HTMLAnchorElement.prototype.click = () => {}; });
const exported = await run(async () => {
  const until = async (f, n = 600) => { for (let i = 0; i < n; i++) { const x = f(); if (x) return x; await new Promise((r) => setTimeout(r, 100)); } return null; };
  const b = [...document.querySelectorAll('dialog[aria-labelledby=export-title] .kind')].find((x) => /wav/i.test(x.innerText)); b.click();
  const f = await until(() => window.__files.find((x) => x.type === 'audio/wav') ?? (/failed/.test(document.querySelector('.toasts').innerText) && 'blad'));
  if (!f || f === 'blad') return { error: document.querySelector('.toasts').innerText };
  const s = new Int16Array((await f.arrayBuffer()).slice(44)); let peak = 0; for (const x of s) peak = Math.max(peak, Math.abs(x)); return { sec: s.length / 2 / 44100, peak: peak / 32768 };
});
console.log('eksport', exported); assert(exported.peak > 0.05);
console.log('ustawienia zapisane:', await run(async () => { const db = await new Promise((r) => { const q = indexedDB.databases(); q.then((l) => { const o = indexedDB.open(l[0].name); o.onsuccess = () => r(o.result); }); }); const out = []; for (const s of db.objectStoreNames) { const all = await new Promise((r) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => r(q.result); }); for (const x of all) if (x?.plugins) out.push(x.plugins.map((p) => `${p.name} ${p.state?.length ?? 0}`)); } return out; }));
assert.deepEqual(errors, []); console.log('VST OK', dir); end(0);
