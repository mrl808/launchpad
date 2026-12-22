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
        if (data.host === 'open') setTimeout(() => c.port1.postMessage(window.__broken ? { t: 'error', message: 'zła karta' } : { t: 'opened', rate: 48000, frames: data.frames, latency: 256 }), 30);
        if (data.host === 'close') c.port1.postMessage({ t: 'closed' });
      };
      window.__fault = () => c.port1.postMessage({ t: 'fault', message: 'RtApiAsio: the streaming device was disconnected or the sample rate changed, closing stream!' }); window.__connects = (window.__connects ?? 0) + 1;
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
  // zmiana w panelu sterownika przerywa dźwięk: program łączy się znowu i nie zmienia wyboru
  const opens = () => pg.evaluate(() => window.__host.filter((x) => x.host === 'open').length);
  let k = await opens(); await pg.evaluate(() => window.__fault()); await until(opens, k + 1, 'ponowne otwarcie'); await pg.getByText('znów jest połączona', { exact: false }).waitFor();
  assert.equal(await sys.inputValue(), 'asio'); assert.equal(await card.inputValue(), 'ASIO4ALL v2'); assert.equal(await dlg.locator('.issue').count(), 0);
  // karta nie działa wcale: druga próba w nowym procesie, potem dźwięk systemowy, ale wybór zostaje i da się ponowić
  const c0 = await pg.evaluate(() => window.__connects); await pg.evaluate(() => { window.__broken = true; window.__fault(); }); await dlg.locator('.issue').waitFor(); assert((await dlg.locator('.issue').innerText()).includes('zła karta'));
  // komunikat leży nad oknem ustawień: wygląda tak samo z oknem i bez niego (elementFromPoint pomija wszystko poza oknem)
  { const r = await pg.locator('.toasts .error').boundingBox(), look = async () => (await pg.screenshot({ clip: { x: r.x + 60, y: r.y + 8, width: r.width - 120, height: r.height - 12 } })).toString('base64'), a = await look();
    await dlg.evaluate((d) => { d.style.visibility = 'hidden'; }); const b = await look(); await dlg.evaluate((d) => { d.style.visibility = ''; }); assert(a === b, 'okno zasłania komunikat'); }
  assert.equal(await pg.evaluate(() => window.__connects), c0 + 1); assert.equal(await sys.inputValue(), 'asio'); if (OUT) await pg.screenshot({ path: `${OUT}/issue.png` });
  await pg.evaluate(() => { window.__broken = false; }); await btn('Spróbuj ponownie').click(); await until(() => dlg.locator('.issue').count(), 0); assert.equal(await opened(), 'asio|ASIO4ALL v2');
  // szybkie zmiany nie wchodzą sobie w drogę: wygrywa ostatnia
  for (const n of ['64', '128', '512']) await dlg.getByLabel('Bufor').first().selectOption(n); await pg.waitForTimeout(500); assert.equal(await pg.evaluate(() => window.__host.filter((x) => x.host === 'open').at(-1).frames), 512); assert.equal(await dlg.locator('.issue').count(), 0);
  // wiele zmian w panelu sterownika jedna po drugiej to nie awaria
  for (let i = 0; i < 6; i++) { await pg.waitForTimeout(2100); k = await opens(); await pg.evaluate(() => window.__fault()); await until(opens, k + 1, `zmiana ${i + 1}`); }
  assert.equal(await dlg.locator('.issue').count(), 0, 'częste zmiany uznane za awarię'); assert.equal(await opened(), 'asio|ASIO4ALL v2');
  // karta, która milknie zaraz po każdym otwarciu, w końcu ustępuje, a gdy się uspokoi, program sam do niej wraca
  const failing = async () => { for (let i = 0; i < 8 && !(await dlg.locator('.issue').count()); i++) { k = await opens(); await pg.evaluate(() => window.__fault()); for (let w = 0; w < 80 && (await opens()) === k && !(await dlg.locator('.issue').count()); w++) await pg.waitForTimeout(50); await pg.waitForTimeout(150); } };
  await failing();
  assert((await dlg.locator('.issue').innerText()).includes('zmieniły się jej ustawienia')); if (OUT) await pg.screenshot({ path: `${OUT}/stopped.png` });
  await dlg.locator('.issue').waitFor({ state: 'detached', timeout: 9000 }); assert.equal(await opened(), 'asio|ASIO4ALL v2');
  await failing();
  assert.equal(await dlg.locator('.issue').count(), 1, 'bez końca próbuje'); assert.equal(await sys.inputValue(), 'asio');
  await sys.selectOption('wasapi'); await until(opened, 'wasapi|Realtek Speakers');
  await dlg.getByLabel('Głośność główna').fill('0.3');
  // test Launchpada
  await btn('Sprawdź Launchpada').click(); await pg.waitForTimeout(2300);
  await pg.evaluate(() => { window.__host.length = 0; window.__midi(0x90, 0, 127); window.__midi(0x90, 0, 0); window.__midi(0x90, 0x77, 127); window.__midi(0xb0, 104, 127); });
  await dlg.getByText('Odebrane przyciski: 3 z 80').waitFor(); assert.equal(await pg.evaluate(() => window.__host.length), 0, 'w teście pady nie grają');
  if (OUT) { await dlg.locator('.test').scrollIntoViewIfNeeded(); await pg.screenshot({ path: `${OUT}/test.png` }); }
  // krzyżyk widać też na samym dole ustawień
  await dlg.evaluate((d) => { d.scrollTop = d.scrollHeight; }); await pg.waitForTimeout(100); if (OUT) await pg.screenshot({ path: `${OUT}/bottom.png` });
  assert(await dlg.getByRole('button', { name: 'Zamknij' }).evaluate((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), 'krzyżyk zniknął po przewinięciu');
  await btn('Zakończ test').click(); assert.equal(await dlg.locator('.test').count(), 0);
  await pg.keyboard.press('Escape');

  // po ponownym starcie zostaje wybór i głośność, a brak ASIO nie psuje poprzedniego wyjścia
  await pg.addInitScript(() => { window.__asio = false; }); await start(); await btn('Ustawienia').click();
  assert.equal(await sys.inputValue(), 'wasapi'); assert.equal(await dlg.getByLabel('Głośność główna').inputValue(), '0.3');
  await sys.selectOption('asio'); await pg.getByText('Nie znaleziono sterownika ASIO', { exact: false }).waitFor(); await until(() => sys.inputValue(), 'wasapi');
  // na Linuksie i Macu nie ma mowy o ASIO, a karta otwiera się tak samo
  for (const [platform, api, name] of [['linux', 'device', 'Wybrana karta'], ['darwin', 'core', 'Wybrana karta (Core Audio)']]) {
    const p2 = await (await br.newContext({ viewport: { width: 1360, height: 860 } })).newPage(); p2.setDefaultTimeout(6000);
    await p2.addInitScript((platform) => {
      localStorage.setItem('lang', 'pl'); window.__sinks = []; window.__opened = [];
      navigator.mediaDevices.enumerateDevices = async () => ['default', 'usb'].map((d) => ({ kind: 'audiooutput', deviceId: d, label: `Karta ${d}` }));
      const Real = AudioContext; window.AudioContext = class extends Real { constructor(o = {}) { const { sinkId, ...rest } = o; super(rest); if (sinkId) window.__sinks.push(sinkId); } };
      window.desktop = { native: true, platform, connect() { const c = new MessageChannel(); c.port1.onmessage = ({ data }) => {
        if (data.host === 'list') c.port1.postMessage({ t: 'devices', list: [{ api: 'core', name: 'Karta usb', inputs: 0 }] });
        if (data.host === 'open') { window.__opened.push(data.api); c.port1.postMessage({ t: 'opened', rate: 48000, frames: data.frames, latency: 256 }); }
        if (data.host === 'close') c.port1.postMessage({ t: 'closed' }); }; window.postMessage('engine-port', '*', [c.port2]); } };
    }, platform);
    await p2.goto('http://localhost:4173/'); await p2.locator('#splash').waitFor({ state: 'detached' }); await p2.getByRole('button', { name: 'Ustawienia', exact: true }).click();
    const s2 = p2.locator('dialog[open]').getByLabel('Graj przez');
    assert.deepEqual(await s2.locator('option').allTextContents(), ['Domyślna karta systemu', name]);
    await s2.selectOption(api); await p2.locator('dialog[open]').getByLabel('Karta dźwiękowa').waitFor(); await until(() => s2.inputValue(), api);
    assert.deepEqual(await p2.evaluate(() => [window.__sinks, window.__opened]), platform === 'linux' ? [['usb'], []] : [[], ['core']]);
    assert.equal(await p2.locator('dialog[open]').getByText('Bufor', { exact: true }).count(), platform === 'linux' ? 0 : 1);
  }
  assert.deepEqual(errs, []); console.log('SETTINGS OK'); await br.close();
})().catch((e) => { console.error(e); process.exit(1); });
