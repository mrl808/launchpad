const { chromium } = require('playwright'); const path = require('path'); const assert = require('assert');
const { zipSync, strToU8 } = require('fflate');
const S = require('os').tmpdir();
function wav(f) { const n = 9600, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(48000, 24); b.writeUInt32LE(96000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.sin(i * f * 6.283 / 48000) * 20000, 44 + i * 2); return new Uint8Array(b); }
(async () => {
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const pg = await br.newPage({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
  pg.setDefaultTimeout(8000); const errs = []; pg.on('pageerror', (e) => errs.push(e.stack)); pg.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await pg.addInitScript({ path: path.join(__dirname, 'mock-midi.js') });
  await pg.addInitScript(() => localStorage.setItem('lang', 'pl'));
  await pg.goto('http://localhost:4173/'); await pg.waitForTimeout(1200);
  const midi = (...m) => pg.evaluate((m) => window.__midi(...m), m);
  const sent = () => pg.evaluate(() => window.__sent.splice(0));
  const body = () => pg.locator('body').innerText();
  const init = await sent(); console.log('init', init.slice(0, 3), 'msgs', init.length);
  assert((await body()).includes('Launchpad Mini'));
  await midi(0x90, 112, 127); await pg.waitForTimeout(80);
  let s = await sent(); console.log('kick leds', s.length, s.slice(0, 3)); assert(s.some((m) => m[1] === 112 && m[2] === 60));
  await midi(0x90, 112, 0); await pg.waitForTimeout(900);
  // utwór demo z przycisku
  await midi(0xb0, 104, 127); await midi(0xb0, 104, 0); await pg.waitForTimeout(5000);
  s = await sent(); const rate = s.length / 5; console.log('listen msg/s', rate); assert(rate > 5 && rate < 420);
  assert(await pg.evaluate(() => parseFloat(document.querySelector('.meter div').style.width) > 0));
  await pg.screenshot({ path: S + '/pads.png' });
  await midi(0xb0, 107, 127); await midi(0xb0, 107, 0);
  // sekwencer
  await midi(0xb0, 109, 127); await midi(0xb0, 109, 0); await pg.getByRole('button', { name: 'Uruchom', exact: true }).click(); await pg.waitForTimeout(900);
  await pg.screenshot({ path: S + '/seq.png' });
  await midi(0xb0, 111, 127); await midi(0xb0, 111, 0); await pg.waitForTimeout(300); await pg.screenshot({ path: S + '/mixer.png' });
  await midi(0xb0, 107, 127); await midi(0xb0, 107, 0); await midi(0xb0, 108, 127); await midi(0xb0, 108, 0);
  // pętla: 1 takt
  await pg.getByRole('button', { name: 'Pętle, efekty' }).click(); await pg.getByLabel('Długość pętli').selectOption('1');
  await midi(0xb0, 105, 127); await midi(0xb0, 105, 0);
  for (let i = 0; i < 3; i++) { await midi(0x90, 112, 127); await pg.waitForTimeout(100); await midi(0x90, 112, 0); await pg.waitForTimeout(380); }
  await pg.waitForTimeout(900);
  assert.equal(await pg.locator('.loop').count(), 1); await sent(); await pg.waitForTimeout(1950);
  const hits = (await sent()).filter((m) => m[0] === 0x90 && m[1] === 112 && m[2] === 60).length; console.log('loop hits/bar', hits); assert(hits >= 2 && hits <= 4);
  await pg.screenshot({ path: S + '/loops.png' });
  await midi(0xb0, 107, 127); await midi(0xb0, 107, 0); await pg.waitForTimeout(900);
  // nauka: kotek, gramy to, co świeci na zielono
  await pg.getByRole('button', { name: /^Wlazł kotek/ }).click(); await pg.getByRole('button', { name: 'Ucz się grać' }).click();
  await pg.getByRole('button', { name: 'Graj utwór', exact: true }).click();
  const lit = {}; let played = 0, shot = false;
  for (let t = 0; t < 700 && played < 40; t++) {
    for (const m of await sent()) if (m[0] === 0x92) {} else if (m[0] === 0x90) lit[m[1]] = m[2];
    const k = Object.keys(lit).find((n) => lit[n] === 60 && n % 16 < 8);
    if (k) { if (!shot) { shot = true; await pg.screenshot({ path: S + '/practice.png' }); } await midi(0x90, +k, 127); await pg.waitForTimeout(40); await midi(0x90, +k, 0); played++; lit[k] = 0; }
    await pg.waitForTimeout(25);
  }
  await pg.waitForTimeout(1500);
  const foot = await pg.locator('.foot').innerText(); console.log('practice', played, foot.replace(/\n/g, ' ')); assert(/36\/36/.test(foot)); 
  // UniPack
  const zip = zipSync({ info: strToU8('title=Test Pack\nproducerName=Ktoś\nbuttonX=8\nbuttonY=8\nchain=2'), 'sounds/a.wav': wav(440), 'sounds/b.wav': wav(660), keySound: strToU8('1 1 1 a.wav\n1 1 2 b.wav 0\n2 1 1 b.wav'), 'keyLED/1 1 1 1': strToU8('on 4 4 auto 5\ndelay 300\noff 4 4'), autoPlay: strToU8('chain 1\non 1 1\ndelay 300\noff 1 1\non 1 2\ndelay 300\noff 1 2\nchain 2\ntouch 1 1') });
  await pg.locator('input[type=file][accept*=".zip"]').setInputFiles({ name: 'pack.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) });
  await pg.waitForTimeout(800); await sent(); assert.equal(await pg.getByLabel('Tytuł').inputValue(), 'Test Pack');
  await pg.getByRole('button', { name: 'Słuchaj' }).click(); await pg.getByRole('button', { name: 'Graj utwór', exact: true }).click(); await pg.waitForTimeout(200);
  s = await sent(); assert(s.some((m) => m[1] === 51 && m[2] === 15), JSON.stringify(s)); await pg.waitForTimeout(1500);
  s = await sent(); assert(s.some((m) => m[0] === 0x90 && m[1] === 24 && m[2] === 60), 'strona B');
  // pad: wgranie pliku, edycja, cofnij, zapis
  await midi(0x90, 35, 127); await midi(0x90, 35, 0); await pg.getByRole('button', { name: 'Pad', exact: true }).click();
  await pg.locator('aside.right input[type=file]').setInputFiles({ name: 'moje.wav', mimeType: 'audio/wav', buffer: Buffer.from(wav(300)) }); await pg.waitForTimeout(400);
  await pg.screenshot({ path: S + '/edit.png' });
  await pg.locator('aside.right label', { hasText: 'Tryb' }).locator('select').selectOption('loop'); await pg.getByRole('button', { name: 'Cofnij' }).click(); assert.equal(await pg.locator('aside.right label', { hasText: 'Tryb' }).locator('select').inputValue(), 'oneshot');
  await pg.waitForTimeout(900); await pg.reload(); await pg.waitForTimeout(1200);
  assert.equal(await pg.getByLabel('Tytuł').inputValue(), 'Test Pack'); await midi(0x90, 35, 127); await pg.waitForTimeout(60);
  // wav i eksport
  let dl = pg.waitForEvent('download'); await pg.getByRole('button', { name: 'Zapisz do pliku' }).click(); await pg.getByRole('button', { name: /Projekt \(/ }).click(); console.log((await dl).suggestedFilename());
  await pg.getByRole('button', { name: 'Nagraj do WAV' }).click(); await midi(0x90, 0, 127); await pg.waitForTimeout(700);
  dl = pg.waitForEvent('download'); await pg.getByRole('button', { name: /Zapisz WAV/ }).click(); const w = require('fs').readFileSync(await (await dl).path()); let mx = 0; for (let i = 44; i < w.length; i += 2) mx = Math.max(mx, Math.abs(w.readInt16LE(i))); console.log('wav', w.length, 'peak', mx); assert(mx > 3000);
  // kolejka
  await pg.getByRole('button', { name: 'Dodaj Test Pack do kolejki' }).click(); await pg.getByRole('button', { name: /Dodaj Wlazł kotek/ }).click(); await pg.getByRole('button', { name: /^Kolejka/ }).click(); await pg.getByRole('button', { name: 'Graj po kolei' }).click();
  await pg.waitForTimeout(3000); assert(/kotek/.test(await pg.getByLabel('Tytuł').inputValue()), 'kolejka'); await pg.screenshot({ path: S + '/queue.png' });
  await pg.setViewportSize({ width: 400, height: 850 }); await pg.waitForTimeout(300); console.log('overflow', await pg.evaluate(() => document.documentElement.scrollWidth));
  console.log('errors', errs); assert(!errs.length); await br.close(); console.log('OK');
})().catch((e) => { console.error(e); process.exit(1); });
