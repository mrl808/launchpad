// Ustawienia: wybór karty, głośność, test dźwięku, test Launchpada i ponowne łączenie. Proces ASIO i MIDI są udawane.
const { chromium } = require('playwright'); const assert = require('assert'); const path = require('path');
const OUT = process.argv[2];
(async () => {
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const pg = await (await br.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 })).newPage(); pg.setDefaultTimeout(6000);
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  await pg.addInitScript({ path: path.join(__dirname, 'mock-midi.js') });
  await pg.addInitScript(() => {
    localStorage.setItem('lang', 'pl');
    // Launchpad pojawia się dopiero po „podłączeniu”, a system tego nie zgłasza
    const real = navigator.requestMIDIAccess.bind(navigator); window.__plugged = false;
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: async () => (window.__plugged ? real() : { inputs: new Map(), outputs: new Map(), onstatechange: null }) });
    window.__host = []; window.__asio = true;
    window.desktop = { native: true, connect() {
      const c = new MessageChannel(); let time = 0;
      setInterval(() => c.port1.postMessage({ t: 'time', time: (time += 0.02), peak: 0, voices: 0 }), 20);
      c.port1.onmessage = ({ data }) => {
        if (data.host || data.t === 'trig') window.__host.push(data);
        if (data.host === 'list') c.port1.postMessage({ t: 'devices', list: [...(window.__asio ? [{ api: 'asio', name: 'Focusrite USB ASIO', inputs: 2 }, { api: 'asio', name: 'ASIO4ALL v2', inputs: 0 }] : []), { api: 'wasapi', name: 'Realtek Speakers', inputs: 0 }] });
        if (data.host === 'open') c.port1.postMessage({ t: 'opened', rate: 48000, frames: data.frames, latency: 256 });
        if (data.host === 'close') c.port1.postMessage({ t: 'closed' });
      };
      window.postMessage('engine-port', '*', [c.port2]);
    } };
  });
  const start = async () => { await pg.goto('http://localhost:4173/'); await pg.locator('#splash').waitFor({ state: 'detached' }); };
  const btn = (name) => pg.getByRole('button', { name, exact: true }), dlg = pg.locator('dialog[open]');
  const opened = () => pg.evaluate(() => { const o = window.__host.filter((x) => x.host === 'open').at(-1); return o && `${o.api}|${o.name}`; });
  const until = async (f, want, why) => { let v; for (let i = 0; i < 40; i++) { v = await f(); if (v === want) return; await pg.waitForTimeout(100); } assert.equal(v, want, why); };

  await start();
  // ekran główny: przycisk widać tylko bez Launchpada
  await btn('Połącz Launchpada ponownie').click(); await pg.getByText('Nie znaleziono Launchpada', { exact: false }).waitFor();
  if (OUT) await pg.screenshot({ path: `${OUT}/lost.png` });
  await pg.evaluate(() => { window.__plugged = true; }); await btn('Połącz Launchpada ponownie').click();
  await pg.getByText('Połączono:', { exact: false }).waitFor(); assert.equal(await btn('Połącz Launchpada ponownie').count(), 0);

  await btn('Ustawienia').click();
  // karta dźwiękowa
  const sys = dlg.getByLabel('Graj przez'), card = dlg.getByLabel('Karta dźwiękowa');
  assert.equal(await sys.inputValue(), 'web'); assert.equal(await card.count(), 0);
  await sys.selectOption('asio'); await until(opened, 'asio|Focusrite USB ASIO', 'pierwszy sterownik bez dodatkowych kliknięć');
  await card.selectOption('ASIO4ALL v2'); await until(opened, 'asio|ASIO4ALL v2');
  await btn('Sprawdź dźwięk').click(); await until(() => pg.evaluate(() => window.__host.filter((x) => x.t === 'trig' && x.key.startsWith('test')).length), 3, 'trzy dźwięki testu');
  if (OUT) await pg.screenshot({ path: `${OUT}/sound.png` });
  await sys.selectOption('wasapi'); await until(opened, 'wasapi|Realtek Speakers');
  await dlg.getByLabel('Głośność główna').fill('0.3');
  // test Launchpada
  await btn('Sprawdź Launchpada').click(); await pg.waitForTimeout(2300);
  await pg.evaluate(() => { window.__host.length = 0; window.__midi(0x90, 0, 127); window.__midi(0x90, 0, 0); window.__midi(0x90, 0x77, 127); window.__midi(0xb0, 104, 127); });
  await dlg.getByText('Odebrane przyciski: 3 z 80').waitFor(); assert.equal(await pg.evaluate(() => window.__host.length), 0, 'w teście pady nie grają');
  if (OUT) { await dlg.locator('.test').scrollIntoViewIfNeeded(); await pg.screenshot({ path: `${OUT}/test.png` }); }
  await btn('Zakończ test').click(); assert.equal(await dlg.locator('.test').count(), 0);
  await pg.keyboard.press('Escape');

  // po ponownym starcie zostaje wybór i głośność, a brak ASIO nie psuje poprzedniego wyjścia
  await pg.addInitScript(() => { window.__asio = false; }); await start(); await btn('Ustawienia').click();
  assert.equal(await sys.inputValue(), 'wasapi'); assert.equal(await dlg.getByLabel('Głośność główna').inputValue(), '0.3');
  await sys.selectOption('asio'); await pg.getByText('Nie znaleziono sterownika ASIO', { exact: false }).waitFor(); await until(() => sys.inputValue(), 'wasapi');
  assert.deepEqual(errs, []); console.log('SETTINGS OK'); await br.close();
})().catch((e) => { console.error(e); process.exit(1); });
