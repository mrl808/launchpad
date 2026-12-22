const { chromium } = require('playwright'); const assert = require('assert');
(async () => { const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const p = await b.newPage({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 }); p.setDefaultTimeout(6000);
await p.addInitScript({ path: __dirname + '/mock-midi.js' }); await p.addInitScript(() => localStorage.setItem('lang', 'pl')); await p.goto('http://localhost:4173'); await p.waitForTimeout(1000); const m = (...a) => p.evaluate((a) => window.__midi(...a), a);
await p.getByRole('button', { name: 'Nagraj utwór' }).click(); for (const n of [112, 113, 115]) { await m(0x90, n, 127); await p.waitForTimeout(250); await m(0x90, n, 0); }
await p.getByRole('button', { name: 'Zakończ utwór' }).click(); await p.evaluate(() => (window.__sent.length = 0)); await p.getByRole('button', { name: 'Graj utwór', exact: true }).click(); await p.waitForTimeout(500); await p.screenshot({ path: require('os').tmpdir() + '/final.png' }); await p.waitForTimeout(900);
const s = await p.evaluate(() => window.__sent);
// 0x92 to szybkie odświeżenie: po dwie diody na komunikat, od lewego górnego pada
const lit = new Set(); let i = 0;
for (const x of s) { if (x[0] !== 0x92) { i = 0; if (x[0] === 0x90 && x[2] === 60) lit.add(x[1]); continue; } for (const v of [x[1], x[2]]) { if (v === 60 && i < 64) lit.add((i >> 3) * 16 + (i & 7)); i++; } }
 for (const n of [112, 113, 115]) assert(lit.has(n), 'pad ' + n);
// strzałki chodzą po siatce, zakładki zmieniają widok, a wybór języka działa od razu i zostaje po odświeżeniu
const here = () => p.evaluate(() => document.activeElement.getAttribute('aria-label')); await p.locator('.cell').nth(16).focus(); assert.equal(await here(), 'Strona A'); await p.keyboard.press('ArrowLeft'); assert((await here()).startsWith('Pad 1, 8')); await p.keyboard.press('ArrowDown'); assert((await here()).startsWith('Pad 2, 8'));
await p.getByRole('button', { name: 'Mikser', exact: true }).first().click(); await p.getByRole('button', { name: 'Ustawienia' }).click(); await p.getByLabel('Language').selectOption('en'); await p.getByRole('heading', { name: 'Settings' }).waitFor(); await p.keyboard.press('Escape');
await p.getByRole('button', { name: 'Song list' }).click(); assert(!(await p.locator('aside.left').isVisible())); assert.equal(await p.evaluate(() => document.documentElement.lang), 'en');
const q = await b.newPage(); await q.goto('http://localhost:4173'); await q.locator('#splash').waitFor({ state: 'detached' }); await q.getByLabel('Title').waitFor(); assert.equal(await q.evaluate(() => document.documentElement.lang), 'en');
console.log('TAKE OK'); await b.close(); })().catch((e) => { console.error(e); process.exit(1); });
