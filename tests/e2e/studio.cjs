// Nowsze funkcje: nagranie → pady, światła, oś czasu, nauka fragmentu, eksport, gry. Zrzuty trafiają do katalogu z argumentu.
const { chromium } = require('playwright'); const path = require('path'); const assert = require('assert'); const fs = require('fs');
const { unzipSync, strFromU8 } = require('fflate');
const OUT = process.argv[2] ?? require('os').tmpdir(); fs.mkdirSync(OUT, { recursive: true });
/** 120 BPM: stopa i werbel na zmianę oraz cicha melodia, 16 s. */
function song() {
  const R = 44100, n = R * 16, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(R, 24); b.writeUInt32LE(R * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const t = i / R, k = Math.floor(t * 2), u = t - k / 2, d = Math.exp(-u * 18); const x = (k % 2 ? (Math.random() * 2 - 1) * d * 0.5 : Math.sin(6.283 * 60 * u) * d * 0.9) + Math.sin(6.283 * 220 * 2 ** ((k % 5) / 12 * 2) * t) * 0.12; b.writeInt16LE(Math.max(-1, Math.min(1, x)) * 32000, 44 + i * 2); }
  return b;
}
(async () => {
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await br.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 }), pg = await ctx.newPage();
  pg.setDefaultTimeout(8000); const errs = []; pg.on('pageerror', (e) => errs.push(e.stack)); pg.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await pg.addInitScript({ path: path.join(__dirname, 'mock-midi.js') }); await pg.addInitScript(() => localStorage.setItem('lang', 'pl'));
  await pg.goto('http://localhost:4173/'); await pg.waitForTimeout(900);
  const midi = (...m) => pg.evaluate((m) => window.__midi(...m), m), tap = async (n, s = 0x90) => { await midi(s, n, 127); await midi(s, n, 0); };
  const sent = () => pg.evaluate(() => window.__sent.splice(0)), wait = (ms) => pg.waitForTimeout(ms), shot = (n) => pg.screenshot({ path: `${OUT}/${n}.png` });
  const btn = (name, exact = true) => pg.getByRole('button', { name, exact }), side = pg.locator('aside.right'), view = (n) => pg.locator('.views button', { hasText: n }).click();
  const project = () => pg.evaluate(() => new Promise((ok) => { const r = indexedDB.open('launchpad-studio'); r.onsuccess = () => { const q = r.result.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => { ok(q.result.sort((a, b) => b.updated - a.updated)[0]); r.result.close(); }; }; }));
  const ons = (p) => p.song.filter((e) => e.type === 'on');

  /** Zapis projektu jest opóźniony, więc na wynik czekamy zamiast zgadywać czas. */
  const count = async (n, why) => { let k; for (let i = 0; i < 30; i++) { k = ons(await project()).length; if (k === n) return; await wait(100); } assert.equal(k, n, why); };

  // nagranie → utwór, trudność
  await pg.getByLabel('Trudność MP3 i MIDI').selectOption('easy');
  await pg.locator('input[type=file][accept*=".mp3"]').setInputFiles({ name: 'Moja piosenka.wav', mimeType: 'audio/wav', buffer: song() });
  await wait(2500); let p = await project(); console.log('auto', p.auto, ons(p).length, new Set(Object.values(p.pads).map((x) => x.color)).size);
  assert.equal(p.bpm, 120); assert.equal(ons(p).length, 16); await shot('auto-pads');
  await btn('Ucz się grać').click(); await btn('Średnio').click(); await wait(1100); p = await project(); assert.equal(ons(p).length, 32); assert(!p.pads['0-4-0'] && p.pads['0-3-7']);

  // nauka fragmentu bez czekania: nic nie gramy, więc nuty przepadają, a fragment się powtarza
  await pg.getByLabel('Powtarzaj fragment').check(); await pg.getByLabel('Do taktu', { exact: true }).fill('1'); await pg.getByLabel('Do taktu', { exact: true }).press('Enter');
  await pg.getByLabel('Czekaj na mnie').uncheck(); await btn('Graj utwór').click(); await wait(1000); await shot('learn'); await wait(1600);
  const pos = await pg.locator('.seek input').inputValue(); console.log('pozycja w pętli', pos); assert(+pos < 2.1);
  await tap(119, 0xb0); await btn('Wstrzymaj').click().catch(() => {});
  await pg.getByLabel('Czekaj na mnie').check(); await btn('Graj utwór').click(); await wait(300);
  const lit = {}; let n = 0; for (let i = 0; i < 160 && n < 5; i++) { for (const m of await sent()) if (m[0] === 0x90) lit[m[1]] = m[2]; const k = Object.keys(lit).find((x) => lit[x] === 60 && x % 16 < 8); if (k) { await tap(+k); lit[k] = 0; n++; } await wait(25); }
  await wait(200); console.log('trafienia', n, (await pg.locator('.foot').innerText()).replace(/\n/g, ' ')); assert(n >= 5); assert(await side.locator('tbody tr').count() >= 1); await shot('learn-score');
  await btn('Wstrzymaj').click(); await pg.getByLabel('Powtarzaj fragment').uncheck(); await btn('Słuchaj').click();

  // oś czasu: zaznacz pierwszą nutę, powiel, cofnij, usuń, przesuń
  await view('Utwór'); await wait(200); await shot('song');
  const c = await pg.locator('.line canvas').boundingBox(); const rows = 32, before = ons(await project()).length;
  await pg.mouse.click(c.x + 76 + 8, c.y + 26 + 6); assert.match(await side.innerText(), /Zaznaczone nuty: 1/);
  await btn('Powiel').click(); await count(before + 1);
  await pg.keyboard.press('Delete'); await wait(900); await count(before + 1, 'po kliknięciu przycisku klawisz nie działa na oś');
  await pg.locator('.line').focus(); await pg.keyboard.press('Delete'); await count(before);
  await pg.keyboard.press('Control+a'); await pg.keyboard.press('ArrowRight'); await wait(1100); p = await project(); assert(Math.abs(ons(p)[0].t - 0.125) < 0.02, String(ons(p)[0].t));
  await pg.keyboard.press('Control+z'); await pg.keyboard.press('Escape');
  await pg.mouse.move(c.x + 80, c.y + 32); await pg.mouse.down(); await pg.mouse.move(c.x + 150, c.y + 32, { steps: 5 }); await pg.mouse.up(); await wait(1100); p = await project(); console.log('przesunięta nuta', ons(p).map((e) => +e.t.toFixed(2)).slice(0, 5));
  // zakres na linijce
  await pg.mouse.move(c.x + 200, c.y + 8); await pg.mouse.down(); await pg.mouse.move(c.x + 500, c.y + 8, { steps: 5 }); await pg.mouse.up(); assert(await pg.getByLabel('Powtarzaj fragment').isChecked()); await shot('song-section'); await pg.getByLabel('Powtarzaj fragment').uncheck();
  // dogrywanie
  await btn('Dograj do utworu').click(); await wait(500); await tap(0); await wait(200); await btn('Zakończ utwór').first().click(); await count(before + 1, 'dogrywanie');
  // wzory: głośność kroku i układ
  await view('Sekwencer'); await btn('Cicho').click(); await tap(0); await tap(4); await wait(100); await shot('seq'); await btn('Ułóż wzory w utwór').click(); await btn('Dodaj wzór 1').click(); await btn('Dodaj wzór 1').click(); await btn('Dodaj wzór 2').click(); await wait(1100); p = await project();
  assert.deepEqual([p.seq.order, p.seq.patterns[0][0][0]], [[0, 0, 1], 0.3]); await shot('song-patterns');

  // światła
  await view('Pady'); await side.getByRole('button', { name: 'Światła' }).click(); await tap(0); await wait(100); await side.getByRole('button', { name: 'Fala' }).click(); await wait(250); await shot('lights'); await btn('Dodaj klatkę').click();
  await pg.getByRole('button', { name: 'Czerwony' }).click(); await sent(); await tap(119); await wait(120); let s = await sent(); assert(s.some((m) => m[1] === 119 && m[2] === 15), 'czerwona dioda ' + JSON.stringify(s));
  const cells = pg.locator('.body .cell'), a = await cells.nth(20 * 1).boundingBox(), z = await cells.nth(23).boundingBox(); await pg.mouse.move(a.x + 9, a.y + 9); await pg.mouse.down(); await pg.mouse.move(z.x + 9, z.y + 9, { steps: 12 }); await pg.mouse.up(); await wait(1100);
  p = await project(); const red = new Set(p.leds['0-0-0'][0].steps.filter((x) => x.color === '#ff0000').map((x) => x.cell)); console.log('czerwone', red.size); assert(red.size >= 4); await shot('lights-paint');
  await side.getByRole('button', { name: 'Pad', exact: true }).click(); await wait(100); await tap(1); await wait(200); await shot('pad');
  await pg.getByLabel('Dopasuj do tempa projektu').check(); await wait(700); assert(await pg.getByLabel('Tempo sampla').inputValue());

  // eksport liczy się w osobnym wątku: okno ani na chwilę nie staje, a przerwanie działa od razu i pozwala zacząć od nowa
  await pg.evaluate(() => { let last = performance.now(); window.__stuck = 0; setInterval(() => { const n = performance.now(); if (n - last > 30) window.__stuck += n - last; last = n; }, 5); });
  { let got = false; const seen = () => (got = true); pg.on('download', seen); await btn('Zapisz do pliku').click(); await pg.locator('dialog[open]').getByRole('button', { name: 'MP3' }).click(); await pg.getByText(/^Zapisuję/).waitFor(); await pg.locator('dialog[open]').getByRole('button', { name: 'Anuluj' }).click(); await wait(150);
    assert(!(await pg.getByText(/^Zapisuję/).count()), 'eksport trwa mimo anulowania'); await wait(1500); assert(!got, 'plik mimo anulowania'); assert(!/nie udał/i.test(await pg.locator('.toasts').innerText())); pg.off('download', seen); await pg.keyboard.press('Escape'); await wait(100); }
  await pg.evaluate(() => (window.__stuck = 0));
  const save = async (name, file) => { await btn('Zapisz do pliku').click(); await wait(150); if (name === 'MP3') await shot('export'); const d = pg.waitForEvent('download', { timeout: 60000 }), t = Date.now(); await pg.locator('dialog[open]').getByRole('button', { name }).click(); const x = await d; console.log(x.suggestedFilename(), Date.now() - t, 'ms'); assert(x.suggestedFilename().endsWith(file)); await wait(300); assert(!(await pg.locator('dialog[open]').count())); return fs.readFileSync(await x.path()); };
  assert((await save('MP3', '.mp3')).length > 100000); const stuck = await pg.evaluate(() => window.__stuck); console.log('zacięcia przy eksporcie', Math.round(stuck), 'ms'); assert(stuck < 450, 'eksport zacina okno');
  const w = await save('WAV', '.wav'); let mx = 0; for (let i = 44; i < w.length; i += 2) mx = Math.max(mx, Math.abs(w.readInt16LE(i))); assert(mx > 5000);
  // zapis kliknięty, zanim nagranie się wczyta, czeka na nie zamiast zapisać ciszę
  { const q = await ctx.newPage(); await q.addInitScript(() => { localStorage.setItem('lang', 'pl'); const d = BaseAudioContext.prototype.decodeAudioData; BaseAudioContext.prototype.decodeAudioData = async function (...a) { await new Promise((r) => setTimeout(r, 2500)); return d.apply(this, a); }; });
    await q.goto('http://localhost:4173/'); await q.locator('#splash').waitFor({ state: 'detached' }); await q.getByRole('button', { name: 'Zapisz do pliku', exact: true }).click(); assert(await q.getByText('Wczytuję dźwięki…').count(), 'nagranie wczytało się za szybko na tę próbę');
    const d = q.waitForEvent('download'); await q.locator('dialog[open]').getByRole('button', { name: 'WAV' }).click(); assert.equal(fs.statSync(await (await d).path()).size, w.length, 'zapis nie poczekał na nagranie'); await q.close(); }
  const u = unzipSync(await save('UniPack', '.zip')); console.log('unipack', Object.keys(u).length, strFromU8(u.info).split('\r\n').join(' ')); assert(u.keySound && u.autoPlay && Object.keys(u).some((k) => k.startsWith('keyLED/1 1 1'))); fs.writeFileSync(OUT + '/export.zip', Buffer.from(require('fflate').zipSync(u)));
  await pg.locator('input[type=file][accept*=".mp3"]').setInputFiles(OUT + '/export.zip'); await wait(1200); assert.match(await pg.locator('.toasts').innerText(), /Dodano/);

  // gry i pokaz
  await view('Gry'); await wait(300); await shot('games'); await side.getByRole('button', { name: 'Graj' }).nth(1).click(); await wait(200);
  for (let i = 0; i < 5; i++) { const g = await pg.evaluate(() => [...document.querySelectorAll('.body .cell')].findIndex((e) => /^rgb\(0, 255, 0/.test(e.style.backgroundColor) && !e.classList.contains('round'))); if (g >= 0) { const k = g >= 8 ? g + 1 : g; await tap((Math.floor(k / 9) - 1) * 16 + (k % 9)); } await wait(80); }
  console.log((await pg.locator('.foot').innerText()).replace(/\n/g, ' ')); assert.match(await pg.locator('.foot').innerText(), /Wynik: 5/);
  // zręcznościowe z prawej kolumny Launchpada; przytrzymany pad prowadzi skoczka, puszczony go zatrzymuje
  for (const [r, name] of [[3, 'jumper'], [4, 'blocks'], [5, 'pong'], [6, 'snake']]) {
    await tap(r * 16 + 8); await midi(0x90, 7 * 16 + 7, 127); await wait(1500); await midi(0x90, 7 * 16 + 7, 0);
    if (name === 'blocks') { await tap(7); await wait(200); }
    await shot('game-' + name); assert.match(await pg.locator('.foot').innerText(), /Wynik: \d/);
    const look = () => pg.evaluate(() => [...document.querySelectorAll('.body .cell')].map((e) => e.style.backgroundColor).join());
    if (name === 'jumper') { await wait(200); const a = await look(); let moved = false; await midi(0x90, 7 * 16 + 7, 127); for (let i = 0; i < 20 && !moved; i++) { await wait(50); moved = a !== await look(); } assert(moved, 'skoczek idzie'); await midi(0x90, 7 * 16 + 7, 0); }
  }
  await btn('Fale').click(); await wait(300); await shot('show'); await sent(); await wait(300); assert((await sent()).length > 3);
  await pg.setViewportSize({ width: 400, height: 850 }); await wait(200); console.log('szerokość', await pg.evaluate(() => document.documentElement.scrollWidth));
  console.log('errors', errs); assert(!errs.length); await br.close(); console.log('STUDIO OK');
})().catch((e) => { console.error(e); process.exit(1); });
